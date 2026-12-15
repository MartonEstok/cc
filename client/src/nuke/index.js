// Strike system: reads strike records from the sim every frame and drives effects, warnings, audio,
// launch controls, post-processing (bloom only while an effect is live) and camera shake.
import * as THREE from 'three/webgpu';
import { length, mx_noise_float, pass, screenUV, smoothstep, uniform, vec2, vec3 } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { NukeEffect, missilePath, LOOK, TICK } from './effect.js';
import { Particles } from './particles.js';
import { puffAtlas, glowTexture } from './tex.js';
import * as sfx from './sfx.js';
import { CarpetEffect } from './carpet.js';

const SILO = 9, INTERCEPTOR = 10, UPLINK = 16, REC = 17;
const STR = {
  en: { enemyPrep: '⚠ ENEMY LAUNCH SEQUENCE · liftoff in', ownPrep: 'LAUNCH SEQUENCE · liftoff in', enemyFlight: '⚠ STRATEGIC LAUNCH DETECTED · impact in', ownFlight: 'MISSILE AWAY · impact in', icpt: 'MISSILE INTERCEPTED', abort: 'LAUNCH ABORTED', silo: 'Missile silo', abm: 'Interceptor', launch: 'LAUNCH', pick: 'Pick a target: tap the ground, then Fire.', fire: 'Fire', cancel: 'Cancel', charging: 'Silo', ready: 'Silo READY', enemySilo: 'Enemy silo', test: '☢ Test strike', uplink: 'Strike uplink', air: 'AIR STRIKE', airPrep: '⚠ AIR STRIKE CALLED IN · bombers in', airOwnPrep: 'AIR STRIKE CALLED IN · bombers in', airInbound: '⚠ BOMBERS INBOUND', airOwn: 'BOMBERS ON THE RUN', upCharging: 'Uplink', upReady: 'Uplink READY', enemyUp: 'Enemy uplink', testAir: '✈ Test air strike', pickAir: 'Pick a target: tap the ground, then Fire. Bombers fly in from your uplink.' },
  hu: { enemyPrep: '⚠ ELLENSÉGES INDÍTÁSI VISSZASZÁMLÁLÁS · kilövés', ownPrep: 'INDÍTÁSI VISSZASZÁMLÁLÁS · kilövés', enemyFlight: '⚠ STRATÉGIAI RAKÉTAINDÍTÁS ÉSZLELVE · becsapódás', ownFlight: 'RAKÉTA ELINDÍTVA · becsapódás', icpt: 'RAKÉTA ELFOGVA', abort: 'INDÍTÁS MEGSZAKADT', silo: 'Rakétasiló', abm: 'Elfogó állás', launch: 'INDÍTÁS', pick: 'Válassz célt: koppints a földre, majd Tűz.', fire: 'Tűz', cancel: 'Mégse', charging: 'Siló', ready: 'Siló KÉSZ', enemySilo: 'Ellenséges siló', test: '☢ Próbacsapás', uplink: 'Légicsapás-irányító', air: 'LÉGICSAPÁS', airPrep: '⚠ LÉGICSAPÁST KÉRTEK · a bombázók', airOwnPrep: 'LÉGICSAPÁS ELRENDELVE · a bombázók', airInbound: '⚠ BOMBÁZÓK ÉRKEZNEK', airOwn: 'BOMBÁZÓK A CÉL FELETT', upCharging: 'Irányító', upReady: 'Irányító KÉSZ', enemyUp: 'Ellenséges irányító', testAir: '✈ Próba-légicsapás', pickAir: 'Válassz célt: koppints a földre, majd Tűz. A bombázók az irányító felől érkeznek.' },
};
const mmss = (s) => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function pickQuality(renderer) {
  const p = new URLSearchParams(location.search).get('q');
  const webgpu = !!renderer.backend?.isWebGPUBackend;
  const tier = p === 'low' || p === 'med' || p === 'high' ? p : webgpu ? 'high' : 'low';
  const q = new URLSearchParams(location.search);
  return { tier, webgpu, n: tier === 'high' ? 1 : tier === 'med' ? 0.65 : 0.38, distortion: tier === 'high' && !q.has('nodist'), bloom: tier === 'high' && !q.has('nobloom') };
}

export async function createNuke(o) {
  const { renderer, scene, cam, sim, height, OFF, MAP, ents } = o;
  const tr = (k) => STR[o.lang() === 'hu' ? 'hu' : 'en'][k];
  const quality = pickQuality(renderer);
  const groundRaw = (wx, wz) => Math.max(height(wx + OFF, wz + OFF), -0.2);
  const groundY = (wx, wz) => Math.max(height(wx + OFF, wz + OFF), 0);
  const fx = (raw) => raw / 65536;
  const consts = { kill: fx(sim.sim_strike_const(0)), blast: fx(sim.sim_strike_const(1)), shock: fx(sim.sim_strike_const(2)) * TICK, zone: fx(sim.sim_strike_const(3)), zoneTicks: sim.sim_strike_const(4) };
  const tex = { puff: puffAtlas(), glow: glowTexture() };
  const sunDir = o.sunDir.clone().normalize();
  const ctx = { scene, groundY, groundRaw, tex, quality, sunDir, consts };
  // Shared particle systems: one sorted smoke system and one additive glow system for all strikes.
  const sys = {
    smoke: new Particles({ cap: Math.round(2200 * Math.max(quality.n, 0.5)), map: tex.puff, atlas: true }),
    glow: new Particles({ cap: 700, map: tex.glow, additive: true }),
  };
  scene.add(sys.smoke.mesh, sys.glow.mesh);
  const light = new THREE.PointLight(0xffffff, 0, 0, 1.15); light.position.set(0, -50, 0); scene.add(light); // always present: no shader recompiles when it turns on

  // ---- post-processing (bloom) only while an effect needs it ----
  let post = null, bloomNode = null;
  const dist = { shock: uniform(new THREE.Vector4()), haze: uniform(new THREE.Vector4()), aspect: uniform(1), time: uniform(0) };
  if (quality.bloom) {
    try {
      post = new THREE.PostProcessing(renderer);
      const sp = pass(scene, cam); const tex = sp.getTextureNode('output');
      // Screen-space distortion: a refracting ring for the air shock and a shimmering patch of heat haze.
      const asp = vec2(dist.aspect, 1), uv = screenUV;
      const d = uv.sub(dist.shock.xy).mul(asp), L = length(d);
      const band = L.sub(dist.shock.z).div(0.03); const ring = band.mul(band).negate().exp().mul(dist.shock.w);
      const off1 = d.div(L.max(0.0001)).div(asp).mul(ring).mul(-0.018);
      const dh = uv.sub(dist.haze.xy).mul(asp);
      const hm = smoothstep(dist.haze.z, dist.haze.z.mul(0.35), length(dh)).mul(dist.haze.w);
      const nq = vec3(uv.mul(vec2(dist.aspect.mul(28), 28)), dist.time.mul(1.7));
      const off2 = vec2(mx_noise_float(nq), mx_noise_float(nq.add(vec3(7.3, 1.1, 0)))).mul(hm).mul(0.006);
      const col = quality.distortion ? tex.sample(uv.add(off1).add(off2)) : tex;
      bloomNode = bloom(col, 0, 0.55, 0.92);
      post.outputNode = col.add(bloomNode);
    } catch (e) { console.warn('bloom unavailable', e); post = null; }
  }

  // ---- DOM: flash, vignette, banner, edge arrow, controls ----
  const css = (el, s) => { el.style.cssText = s; return el; };
  const flashEl = css(document.createElement('div'), 'position:fixed;inset:0;background:#fffaf0;opacity:0;pointer-events:none;z-index:20');
  const vignette = css(document.createElement('div'), 'position:fixed;inset:0;pointer-events:none;z-index:19;opacity:0;background:radial-gradient(ellipse at center, transparent 55%, rgba(210,30,10,0.55) 100%)');
  const banner = css(document.createElement('div'), 'position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:21;padding:10px 18px;border-radius:10px;background:#140606e0;color:#ffd9cf;font:600 17px/1.3 -apple-system,system-ui,sans-serif;letter-spacing:.04em;display:none;text-align:center;border:2px solid #e0301e;white-space:nowrap');
  const arrow = css(document.createElement('div'), 'position:fixed;width:0;height:0;border-left:14px solid transparent;border-right:14px solid transparent;border-bottom:26px solid #e0301e;z-index:21;display:none;pointer-events:none');
  document.body.append(flashEl, vignette, banner, arrow);
  const panel = css(document.createElement('div'), 'display:flex;flex-wrap:wrap;gap:6px;align-items:center');
  const info = css(document.createElement('div'), 'font:13px/1.3 ui-monospace,Menlo,monospace;width:100%');
  const mkBtn = (fn) => { const b = document.createElement('button'); b.style.cssText = 'margin:0;padding:10px 12px;font-size:15px;touch-action:manipulation'; b.addEventListener('click', () => { sfx.ensureAudio(); fn(); }); panel.appendChild(b); return b; };
  const siloBtn = mkBtn(() => o.startPlace(SILO));
  const abmBtn = mkBtn(() => o.startPlace(INTERCEPTOR));
  const upBtn = mkBtn(() => o.startPlace(UPLINK));
  const launchBtn = mkBtn(() => { armed = readySilo; targeting = true; pick = null; });
  const airBtn = mkBtn(() => { armed = readyUp; targeting = true; pick = null; });
  for (const b of [launchBtn, airBtn]) { b.style.background = '#e0301e'; b.style.color = '#fff'; b.style.fontWeight = '700'; }
  const fireBtn = mkBtn(() => { if (pick && armed >= 0) { sim.sim_command_launch(o.cmdTick(), armed, pick[0], pick[1]); targeting = false; pick = null; armed = -1; } });
  const cancelBtn = mkBtn(() => { targeting = false; pick = null; });
  const params = new URLSearchParams(location.search);
  const debug = params.has('nuke');
  const testBtn = debug ? mkBtn(() => testStrike()) : null;
  const testAirBtn = debug ? mkBtn(() => testAir()) : null;
  panel.appendChild(info);
  o.bar.insertBefore(panel, o.bar.firstChild);
  let targeting = false, pick = null, readySilo = -1, readyUp = -1, armed = -1;
  const pickMarker = new THREE.Mesh(new THREE.RingGeometry(consts.blast - 0.4, consts.blast, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff4a2a, transparent: true, opacity: 0.8, depthTest: false }));
  pickMarker.visible = false; pickMarker.renderOrder = 30; scene.add(pickMarker);

  function testStrike(tx = Math.round(o.target.x), ty = Math.round(o.target.z), prep = 45, flight = 150) {
    sim.sim_command_debug_strike(o.cmdTick(), 1, tx, ty, prep, flight);
    o.setView(tx, ty, 175, 0.36);
  }
  function testAir(tx = Math.round(o.target.x), ty = Math.round(o.target.z), prep = 45, flight = 90) {
    sim.sim_command_debug_carpet(o.cmdTick(), 1, tx, ty, prep, flight);
    o.setView(tx, ty, 95, 0.55);
  }
  addEventListener('keydown', (e) => { if (debug && (e.key === 'n' || e.key === 'N')) testStrike(); if (debug && (e.key === 'b' || e.key === 'B')) testAir(); });
  if (params.get('nuke') === 'air') queueMicrotask(() => testAir(Math.round(o.target.x) + 28, Math.round(o.target.z), 30, 75));
  if (params.get('nuke') === 'now') queueMicrotask(() => testStrike(Math.round(o.target.x) + 30, Math.round(o.target.z), 30, 120));

  // ---- silo doors (animated; the static silo body comes from models.js) ----
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x8b8d8a, roughness: 0.7, metalness: 0.4 });
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff2a10 });
  const silos = new Map();
  function siloDoors(i) {
    let s = silos.get(i);
    if (!s) {
      const g = new THREE.Group();
      const a = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.14, 1.8), doorMat), b = a.clone();
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), beaconMat); beacon.position.set(1.2, 1.05, -1.2);
      g.add(a, b, beacon); scene.add(g); s = { g, a, b, beacon }; silos.set(i, s);
    }
    return s;
  }

  const effects = new Map(); // strike index -> {fx, rec, flags}
  const recs = [];
  let lastFlash = 0;
  function readStrikes() {
    const n = sim.sim_strike_count();
    const v = new Int32Array(sim.memory.buffer, sim.sim_strikes(), n * REC);
    recs.length = 0;
    for (let k = 0; k < n; k++) {
      const b = k * REC, tile = (x, y) => [x / 65536, y / 65536];
      const [ftx, fty] = tile(v[b + 2], v[b + 3]), [ttx, tty] = tile(v[b + 4], v[b + 5]), [itx, ity] = tile(v[b + 11], v[b + 12]);
      const w = (tx, ty, dy = 0) => ({ x: tx - OFF, y: groundY(tx - OFF, ty - OFF) + dy, z: ty - OFF, tx, ty });
      recs.push({ k, team: v[b], phase: v[b + 1], from: w(ftx, fty, 0.4), to: w(ttx, tty), launch: v[b + 6], liftoff: v[b + 7], impact: v[b + 8], icptFire: v[b + 9], icptAt: v[b + 10], icpt: v[b + 11] || v[b + 12] ? w(itx, ity) : null, seed: v[b + 13] >>> 0, silo: v[b + 14], front: v[b + 15] / 65536, kind: v[b + 16] });
    }
  }

  // Pre-warm: build one effect far away, show every part once and compile all pipelines up front.
  async function prewarm() {
    const fake = { k: -1, team: 1, phase: 2, from: { x: 0, y: 0, z: 0 }, to: { x: 0, y: -400, z: 0 }, launch: 0, liftoff: 30, impact: 330, icptFire: 0, icptAt: 0, icpt: null, seed: 1, silo: -1 };
    const e = new NukeEffect(ctx, fake, sys);
    sys.smoke.begin(); sys.glow.begin();
    e.update(fake.impact + 3 * TICK, cam, 0);
    e.missile.visible = true; e.icptMesh.visible = true; e.decal.mg.visible = true; e.decal.md.visible = true;
    e.cond.mesh.visible = true;
    sys.smoke.end(cam); sys.glow.end(cam);
    try { await renderer.compileAsync(scene, cam); } catch (err) { console.warn('prewarm', err); }
    if (post) { try { bloomNode.strength.value = 0.01; post.render(); } catch (err) { console.warn('post prewarm', err); post = null; } }
    e.dispose();
    sys.smoke.begin(); sys.smoke.end(cam); sys.glow.begin(); sys.glow.end(cam);
  }
  await prewarm();

  let shake = 0, lastPip = -1, bannerHold = { text: '', until: 0 };
  const proj = new THREE.Vector3();

  function update(tick, nowMs) {
    const clock = nowMs / 1000;
    readStrikes();
    sys.smoke.begin(); sys.glow.begin();
    let flash = 0, li = 0, bl = 0; const lc = new THREE.Color(), lp = new THREE.Vector3();
    let warn = null; shake = 0; let geiger = 0; let bestShock = null, bestHaze = null;
    const focus = { x: o.target.x - OFF, z: o.target.z - OFF };
    for (const r of recs) {
      let e = effects.get(r.k);
      if (!e) {
        if (r.phase === 5 && tick > r.liftoff) continue; // aborted before we saw it
        const ageS = (tick - r.launch) / TICK;
        if (r.kind === 1) {
          const nb = sim.sim_strike_bomb_count(r.k), bv = new Int32Array(sim.memory.buffer, sim.sim_strike_bombs(r.k), nb * 3);
          r.bombs = []; for (let i = 0; i < nb; i++) { const x = bv[i * 3] / 65536 - OFF, z = bv[i * 3 + 1] / 65536 - OFF; r.bombs.push({ x, z, y: groundY(x, z), tick: bv[i * 3 + 2] }); }
        }
        e = { fx: r.kind === 1 ? new CarpetEffect(ctx, r, sys) : new NukeEffect(ctx, r, sys), flags: { siren: ageS > 2, roar: tick > r.liftoff + 15, blast: tick > r.impact + 30, icpt: r.icptAt > 0 && tick > r.icptAt + 15, done: false } };
        effects.set(r.k, e);
      }
      Object.assign(e.fx.rec, { phase: r.phase, icptFire: r.icptFire, icptAt: r.icptAt, icpt: r.icpt });
      if (e.fx.retired) continue;
      const hold = window.__nukeHold; // debug: pin the effect at a fixed time (seconds after impact)
      const tk = typeof hold === 'number' ? r.impact + hold * TICK : tick;
      const out = e.fx.update(tk, cam, clock);
      if (out.dead) { e.fx.retire(); continue; }
      flash = Math.max(flash, out.flash);
      if (out.light > li) { li = out.light; lc.copy(out.lightColor); lp.copy(out.lightPos); }
      bl = Math.max(bl, out.bloom);
      if (out.shock && out.shock.s > (bestShock?.s ?? 0.01)) bestShock = out.shock;
      if (out.haze && out.haze.s > (bestHaze?.s ?? 0.01)) bestHaze = out.haze;
      const t = out.t, dist = Math.hypot(r.to.x - focus.x, r.to.z - focus.z);
      const own = r.team === 0;
      if (r.kind === 1) { // carpet strike: warnings, drone, per-bomb sound and shake
        if (r.phase === 0) warn = { text: `${tr(own ? 'airOwnPrep' : 'airPrep')} ${mmss((r.impact - tick) / TICK)}`, urgent: !own, r };
        else if (r.phase === 1 || r.phase === 2) warn = { text: tr(own ? 'airOwn' : 'airInbound') + (r.phase === 1 ? ' ' + mmss((r.impact - tick) / TICK) : ''), urgent: !own, r };
        if (!e.flags.siren && r.phase <= 1) { e.flags.siren = true; if (!own) sfx.pip(true); }
        if (!e.flags.roar && tick >= r.impact - 6 * TICK && r.phase !== 5) { e.flags.roar = true; sfx.bombers(dist); }
        for (const b of out.shakeAt) {
          if (b.heard) continue; b.heard = true;
          const d = Math.hypot(b.x - focus.x, b.z - focus.z); sfx.bomb(d);
        }
        if (t >= 0 && t < 6) shake = Math.max(shake, 0.35 * Math.max(0, 1 - dist / 120) * (t < 2.5 ? 1 : Math.exp(-(t - 2.5) * 2)));
        continue;
      }
      // warnings (all players see every strike)
      if (r.phase === 0) warn = { text: `${tr(own ? 'ownPrep' : 'enemyPrep')} ${mmss((r.liftoff - tick) / TICK)}`, urgent: !own, r };
      else if (r.phase === 1 && !(r.icptAt > 0 && tick >= r.icptAt)) warn = { text: `${tr(own ? 'ownFlight' : 'enemyFlight')} ${mmss((r.impact - tick) / TICK)}`, urgent: !own || (r.impact - tick) < 10 * TICK, r };
      if (r.phase === 4 && tick - r.icptAt < 5 * TICK) warn = { text: tr('icpt'), r: null };
      if (r.phase === 5 && !e.flags.done) { e.flags.done = true; bannerHold = { text: tr('abort'), until: clock + 4 }; }
      // audio
      if (!e.flags.siren && r.phase <= 1) { e.flags.siren = true; sfx.siren(own ? 0.2 : 0.35); }
      if (!e.flags.roar && tick >= r.liftoff && r.phase !== 5) { e.flags.roar = true; sfx.launchRoar(Math.hypot(r.from.x - focus.x, r.from.z - focus.z)); }
      if (r.phase === 1 && !(r.icptAt > 0)) { const left = Math.ceil((r.impact - tick) / TICK); if (left <= 10 && left !== lastPip && left > 0) { lastPip = left; sfx.pip(left <= 3); } }
      if (!e.flags.blast && r.phase >= 2 && r.phase <= 3 && t >= 0) { e.flags.blast = true; sfx.blast(dist, dist / LOOK.soundSpeed); }
      if (!e.flags.icpt && r.icptAt > 0 && tick >= r.icptAt) { e.flags.icpt = true; sfx.smallBlast(dist); }
      // camera shake: brief ground tremor at the flash, then the shock front arriving at the camera focus
      if (t >= 0 && t < 12 && r.phase >= 2 && r.phase <= 3) {
        const ta = dist / LOOK.soundSpeed, near = Math.max(0.12, 1 - dist / 260);
        shake = Math.max(shake, 0.25 * near * Math.exp(-t / 0.4), t >= ta ? 1.6 * near * Math.exp(-(t - ta) * 2.2) : 0);
      }
      if (t >= 0 && t < consts.zoneTicks / TICK) geiger = Math.max(geiger, Math.max(0, 1 - Math.hypot(r.to.x - focus.x, r.to.z - focus.z) / (consts.zone * 1.6)));
    }
    sys.smoke.end(cam); sys.glow.end(cam);
    light.intensity = li; if (li > 0) { light.color.copy(lc); light.position.copy(lp); }
    if (bloomNode) bloomNode.strength.value = Math.min(2.5, bl);
    dist.aspect.value = innerWidth / innerHeight; dist.time.value = clock;
    toScreen(bestShock, dist.shock.value); toScreen(bestHaze, dist.haze.value);
    usePost = !!post && (bl > 0.02 || dist.shock.value.w > 0 || dist.haze.value.w > 0);
    flashEl.style.opacity = Math.min(1, flash).toFixed(3);
    sfx.geiger(geiger);
    // banner, vignette, edge arrow
    if (warn) {
      banner.style.display = 'block'; banner.textContent = warn.text;
      const pulse = warn.urgent ? 0.5 + 0.5 * Math.sin(clock * 6) : 0.3;
      banner.style.borderColor = warn.urgent ? `rgba(224,48,30,${0.5 + 0.5 * pulse})` : '#d9822b';
      vignette.style.opacity = warn.urgent ? (0.35 + 0.45 * pulse).toFixed(3) : '0';
      if (warn.r) edgeArrow(warn.r.to); else arrow.style.display = 'none';
    } else if (bannerHold.until > clock) { banner.style.display = 'block'; banner.textContent = bannerHold.text; vignette.style.opacity = 0; arrow.style.display = 'none'; }
    else { banner.style.display = 'none'; vignette.style.opacity = 0; arrow.style.display = 'none'; }
    updateSilos(tick, clock);
    updatePanel();
  }

  // World sphere (centre, radius) -> screen uv centre, radius in uv-height units; strength 0 when behind the camera.
  const sv = new THREE.Vector3(), up = new THREE.Vector3();
  function toScreen(src, out) {
    if (!src) { out.set(0, 0, 0, 0); return; }
    sv.copy(src.pos).project(cam);
    if (sv.z > 1) { out.set(0, 0, 0, 0); return; }
    up.setFromMatrixColumn(cam.matrixWorld, 1).multiplyScalar(src.r).add(src.pos).project(cam);
    const r = Math.abs(up.y - sv.y) * 0.5 + Math.abs(up.x - sv.x) * 0.5 * (innerWidth / innerHeight);
    out.set(sv.x * 0.5 + 0.5, 0.5 - sv.y * 0.5, r, src.s); // screenUV has its origin at the top left
  }

  function edgeArrow(p) {
    proj.set(p.x, p.y + 2, p.z).project(cam);
    const behind = proj.z > 1;
    let x = proj.x, y = proj.y; if (behind) { x = -x; y = -y; }
    if (!behind && Math.abs(x) < 0.92 && Math.abs(y) < 0.92) { arrow.style.display = 'none'; return; }
    const m = Math.max(Math.abs(x), Math.abs(y)) || 1; x /= m; y /= m;
    const sx = (x * 0.5 + 0.5) * innerWidth, sy = (-y * 0.5 + 0.5) * innerHeight;
    const cx = Math.min(innerWidth - 30, Math.max(30, sx)), cy = Math.min(innerHeight - 30, Math.max(70, sy));
    const ang = Math.atan2(x, y);
    Object.assign(arrow.style, { display: 'block', left: cx - 14 + 'px', top: cy - 13 + 'px', transform: `rotate(${ang}rad)` });
  }

  function updateSilos(tick, clock) {
    const n = ents.count(), M = ents.meta, ST = ents.ST, buf = ents.buf;
    const seen = new Set();
    for (let i = 0; i < n; i++) {
      if (M[i * ST + 1] !== SILO || !M[i * ST + 3]) continue;
      seen.add(i);
      const s = siloDoors(i), x = buf[i * 2] - OFF, z = buf[i * 2 + 1] - OFF, y = groundY(x, z);
      const built = M[i * ST + 6] / 100;
      let open = 0;
      for (const r of recs) if (r.silo === i && r.phase <= 3) open = Math.max(open, sm(0, 3, (tick - r.launch) / TICK) * (1 - sm(4, 8, (tick - r.liftoff) / TICK)));
      s.g.position.set(x, y + 0.2 + 0.8 * built, z); s.g.visible = built >= 1;
      s.a.position.set(-0.45 - open * 0.95, 0.62, 0); s.b.position.set(0.45 + open * 0.95, 0.62, 0);
      const charged = sim.sim_silo_charge(i) >= sim.sim_charge_ticks();
      s.beacon.visible = charged ? Math.sin(clock * 5) > 0 : open > 0 && Math.sin(clock * 12) > 0;
    }
    for (const [i, s] of silos) if (!seen.has(i)) { scene.remove(s.g); silos.delete(i); }
  }

  function updatePanel() {
    const n = ents.count(), M = ents.meta, ST = ents.ST;
    let best = -1, bestC = -1, enemyC = -1, ub = -1, ubC = -1, enemyU = -1;
    const full = sim.sim_charge_ticks(), ufull = sim.sim_charge_need(UPLINK);
    for (let i = 0; i < n; i++) {
      const kind = M[i * ST + 1];
      if ((kind !== SILO && kind !== UPLINK) || !M[i * ST + 3] || M[i * ST + 6] < 100) continue;
      const c = sim.sim_silo_charge(i), mine = M[i * ST] === 0;
      if (kind === SILO) { if (mine) { if (c > bestC) { bestC = c; best = i; } } else enemyC = Math.max(enemyC, c); }
      else if (mine) { if (c > ubC) { ubC = c; ub = i; } } else enemyU = Math.max(enemyU, c);
    }
    readySilo = bestC >= full ? best : -1;
    readyUp = ubC >= ufull ? ub : -1;
    if (armed >= 0 && armed !== readySilo && armed !== readyUp) { targeting = false; armed = -1; }
    const armedKind = armed >= 0 ? M[armed * ST + 1] : -1;
    siloBtn.textContent = `${tr('silo')} 5000`; abmBtn.textContent = `${tr('abm')} 1500`;
    siloBtn.style.opacity = sim.sim_has_structure && !sim.sim_has_structure(0, 4) ? 0.4 : 1;
    launchBtn.textContent = '☢ ' + tr('launch'); launchBtn.style.display = readySilo >= 0 && !targeting ? '' : 'none';
    upBtn.textContent = `${tr('uplink')} 2500`; airBtn.textContent = '✈ ' + tr('air'); airBtn.style.display = readyUp >= 0 && !targeting ? '' : 'none';
    if (testAirBtn) testAirBtn.textContent = tr('testAir');
    fireBtn.textContent = tr('fire'); cancelBtn.textContent = tr('cancel');
    fireBtn.style.display = cancelBtn.style.display = targeting ? '' : 'none';
    fireBtn.style.opacity = pick ? 1 : 0.4;
    if (testBtn) testBtn.textContent = tr('test');
    const lines = [];
    if (targeting) lines.push(tr(armedKind === UPLINK ? 'pickAir' : 'pick'));
    if (bestC >= 0) lines.push(bestC >= full ? tr('ready') : `${tr('charging')} ${Math.floor(bestC * 100 / full)}% (${mmss((full - bestC) / TICK)})`);
    if (enemyC >= 0) lines.push(`${tr('enemySilo')} ${Math.floor(enemyC * 100 / full)}%`);
    if (ubC >= 0) lines.push(ubC >= ufull ? tr('upReady') : `${tr('upCharging')} ${Math.floor(ubC * 100 / ufull)}% (${mmss((ufull - ubC) / TICK)})`);
    if (enemyU >= 0) lines.push(`${tr('enemyUp')} ${Math.floor(enemyU * 100 / ufull)}%`);
    info.textContent = lines.join('   ');
    info.style.display = lines.length ? '' : 'none';
    pickMarker.visible = targeting && !!pick;
    const sc = armedKind === UPLINK ? 0.45 : 1; pickMarker.scale.set(sc, 1, sc);
    if (pick) pickMarker.position.set(pick[0] - OFF, groundY(pick[0] - OFF, pick[1] - OFF) + 0.3, pick[1] - OFF);
  }

  let usePost = false;
  const savedPos = new THREE.Vector3(), savedQ = new THREE.Quaternion();
  return {
    quality,
    /** Call once per frame instead of renderer.render(scene, cam). `tick` = interpolated sim tick. */
    render(tick, nowMs) {
      update(tick, nowMs);
      const amp = shake;
      if (amp > 0.002) {
        savedPos.copy(cam.position); savedQ.copy(cam.quaternion);
        const c = nowMs / 1000;
        cam.position.x += amp * (Math.sin(c * 47) * 0.6 + Math.sin(c * 23.3) * 0.4);
        cam.position.y += amp * (Math.sin(c * 41 + 1) * 0.6 + Math.sin(c * 17.7) * 0.4);
        cam.position.z += amp * (Math.sin(c * 37 + 2) * 0.6 + Math.sin(c * 29.1) * 0.4);
        cam.rotateZ(amp * 0.012 * Math.sin(c * 31));
        cam.updateMatrixWorld();
      }
      if (usePost) post.render(); else renderer.render(scene, cam);
      if (amp > 0.002) { cam.position.copy(savedPos); cam.quaternion.copy(savedQ); cam.updateMatrixWorld(); }
    },
    /** Ground tap while targeting: returns true when consumed. */
    onTap(tx, ty) {
      if (!targeting) return false;
      pick = [Math.round(tx), Math.round(ty)]; return true;
    },
    drawMinimap(g, k) {
      const now = performance.now() / 1000, tick = sim.sim_tick();
      for (const r of recs) {
        if (r.kind === 1) {
          const fx = effects.get(r.k)?.fx; if (!fx || r.phase >= 3) continue;
          const bs = fx.rec.bombs, a = bs[0], z = bs[bs.length - 1];
          g.strokeStyle = 'rgba(255,90,40,0.9)'; g.lineWidth = 3;
          g.beginPath(); g.moveTo((a.x + OFF) * k, (a.z + OFF) * k); g.lineTo((z.x + OFF) * k, (z.z + OFF) * k); g.stroke();
          continue;
        }
        if (r.phase >= 4) continue;
        const live = r.phase <= 1 || (r.phase <= 3 && tick - r.impact < consts.zoneTicks);
        if (!live) continue;
        const pulse = 0.5 + 0.5 * Math.sin(now * 8);
        g.strokeStyle = r.phase <= 1 ? `rgba(255,60,30,${0.5 + 0.5 * pulse})` : 'rgba(120,230,60,0.8)';
        g.lineWidth = 2;
        g.beginPath(); g.arc(r.to.tx * k, r.to.ty * k, (r.phase <= 1 ? consts.blast : consts.zone) * k * (r.phase <= 1 ? 1 + 0.25 * pulse : 1), 0, Math.PI * 2); g.stroke();
        if (r.phase === 1) {
          const u = Math.min(1, Math.max(0, (tick - r.liftoff) / (r.impact - r.liftoff)));
          const p = missilePath(r, u, new THREE.Vector3());
          g.fillStyle = '#fff'; g.fillRect((p.x + OFF) * k - 2, (p.z + OFF) * k - 2, 4, 4);
        }
      }
    },
    test: testStrike,
  };
}
