// One strategic strike, rendered as a pure function of time: given the sim's strike record and the current
// (interpolated) sim time, every part of the effect is recomputed from scratch, so replays, late joiners
// and scrubbing all show the same thing. Nothing here feeds back into the simulation.
//
// Stages (t = seconds since impact): countdown marker and silo steam (t < liftoff), missile with exhaust and
// contrail, flash (t = 0), fireball with heat haze, condensation shell and air shock, ground shock ring and
// base surge, rising stem and toroidal cap, debris and embers, scorch and glowing crater, fallout zone, ash.
import * as THREE from 'three/webgpu';
import {
  abs, atan, float, length, mix, mx_fractal_noise_float, mx_fractal_noise_vec3, mx_noise_float, normalView, normalWorld,
  positionLocal, positionViewDirection, screenUV, smoothstep, uniform, vec2, vec3, vec4, viewportSharedTexture, instancedDynamicBufferAttribute,
} from 'three/tsl';

const TAU = Math.PI * 2;
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export const TICK = 15;
export const LOOK = {
  burstHeight: 3.2, // airburst height above ground (world units = tiles)
  fireRadius: 6.5,
  capHeight: 54, // final height of the cap centre above the burst point
  soundSpeed: 30, // world units per second (shake and boom arrival)
  life: 140, // seconds after impact until the cloud is gone
};

/** Missile position on its ballistic arc at progress u (0 = silo, 1 = burst point). */
export function missilePath(S, u, out) {
  const g = u * u * (3 - 2 * u);
  out.x = S.from.x + (S.to.x - S.from.x) * g;
  out.z = S.from.z + (S.to.z - S.from.z) * g;
  out.y = S.from.y + (S.to.y + LOOK.burstHeight - S.from.y) * u + S.apex * Math.pow(Math.max(0, Math.sin(Math.PI * u)), 0.8);
  return out;
}

export class NukeEffect {
  /**
   * @param ctx {scene, groundY(wx,wz), tex:{puff,glow}, quality:{n, distortion}, sunDir, consts:{kill, blast, shock, zone, zoneTicks}}
   * @param rec strike record in world units: {team, phase, from:{x,y,z}, to:{x,y,z}, launch, liftoff, impact, icptFire, icptAt, icpt:{x,y,z}|null, seed}
   */
  constructor(ctx, rec, systems) {
    this.ctx = ctx; this.rec = rec; this.sys = systems; // shared particle systems (smoke sorted, glow additive)
    const q = ctx.quality.n;
    const R = rng(rec.seed ^ 0x9e3779b9);
    this.apex = 0;
    const dx = rec.to.x - rec.from.x, dz = rec.to.z - rec.from.z;
    rec.apex = clamp(Math.hypot(dx, dz) * 0.55, 60, 150);
    this.windA = R() * TAU; this.wind = [Math.cos(this.windA) * 0.45, Math.sin(this.windA) * 0.45];
    this.group = new THREE.Group(); ctx.scene.add(this.group);
    const C = rec.to;
    // ---- per-particle constants (seeded) ----
    const mk = (n, f) => Array.from({ length: Math.max(1, Math.round(n * q)) }, () => f(R));
    this.cap = mk(520, (r) => ({ th: r() * TAU, ph: r() * TAU, rho: Math.sqrt(0.12 + 0.88 * r()), s: r(), fr: (r() * 4) | 0, rot: r() * TAU }));
    this.dome = mk(150, (r) => { const a = r() * TAU, u = r(), v = r(); return { a, rr: Math.sqrt(u), h: Math.sqrt(v), s: r(), fr: (r() * 4) | 0, rot: r() * TAU }; });
    this.stem = mk(230, (r) => ({ s0: r(), th: r() * TAU, rf: Math.sqrt(r()), s: r(), fr: (r() * 4) | 0, rot: r() * TAU }));
    this.skirt = mk(330, (r) => ({ th: r() * TAU, f: 0.5 + 0.75 * Math.pow(r(), 0.7), h: r(), s: r(), fr: (r() * 4) | 0, rot: r() * TAU }));
    this.trail = mk(240, (r) => ({ j: [r() - 0.5, r() - 0.5, r() - 0.5], s: r(), fr: (r() * 4) | 0, rot: r() * TAU }));
    this.plume = mk(110, (r) => ({ tb: r() * 3.2, th: r() * TAU, v: 3 + r() * 9, up: r(), s: r(), fr: (r() * 4) | 0, rot: r() * TAU }));
    this.steam = mk(26, (r) => ({ tb: r(), x: (r() - 0.5) * 2, z: (r() - 0.5) * 2, s: r(), fr: (r() * 4) | 0 }));
    this.embers = mk(140, (r) => { const a = r() * TAU, el = 0.35 + r() * 1.0, sp = 14 + r() * 34; return { vx: Math.cos(a) * Math.cos(el) * sp, vy: Math.sin(el) * sp, vz: Math.sin(a) * Math.cos(el) * sp, life: 1.2 + r() * 3.5, s: r() }; });
    this.ash = mk(150, (r) => ({ x: (r() - 0.5) * 2, z: (r() - 0.5) * 2, ph: r(), s: r(), fr: (r() * 4) | 0 }));
    this.hazeP = mk(36, (r) => ({ a: r() * TAU, rr: Math.sqrt(r()), s: r() }));
    this.icptSmoke = mk(40, (r) => ({ d: [r() - 0.5, r() - 0.5, r() - 0.5], s: r(), fr: (r() * 4) | 0, rot: r() * TAU }));
    this.icptTrail = mk(40, (r) => ({ s: r(), fr: (r() * 4) | 0 }));

    this.buildMissile();
    this.buildFireball(R);
    this.buildShells();
    this.buildDecal();
    this.buildDebris(R, Math.round(300 * q));
    this.tmp = new THREE.Vector3(); this.tmp2 = new THREE.Vector3();
    this.out = { flash: 0, light: 0, lightColor: new THREE.Color(), lightPos: new THREE.Vector3(), bloom: 0, t: -1e9, dead: false, missile: null };
  }

  // ---------------------------------------------------------------- builders
  buildMissile() {
    const g = new THREE.Group();
    const white = new THREE.MeshStandardMaterial({ color: 0xd9d6cf, roughness: 0.45, metalness: 0.2 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2a2b2e, roughness: 0.6, metalness: 0.3 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.36, 3.6, 16), white); body.position.y = 1.8;
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.34, 1.3, 16), white); nose.position.y = 4.25;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.345, 0.345, 0.25, 16), dark); band.position.y = 3.2;
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.34, 0.35, 12), dark); nozzle.position.y = -0.12;
    g.add(body, nose, band, nozzle);
    for (let i = 0; i < 4; i++) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.7, 0.55), dark); const a = i * Math.PI / 2; f.position.set(Math.cos(a) * 0.45, 0.45, Math.sin(a) * 0.45); f.rotation.y = -a; g.add(f); }
    g.visible = false; this.missile = g; this.group.add(g);
    // Interceptor: small dart
    const ig = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 1.6, 8), white); ig.visible = false; this.icptMesh = ig; this.group.add(ig);
  }

  buildFireball(R) {
    const uT = uniform(0), uSeed = uniform(R() * 50), uSun = uniform(this.ctx.sunDir.clone());
    const hi = this.ctx.quality.n >= 0.9, lo = this.ctx.quality.n < 0.5; // noise octaves scale with the quality tier (fill-rate on iPad)
    const pl = positionLocal;
    const flow = vec3(0, uT.mul(-0.22), 0);
    const disp = mx_fractal_noise_float(pl.mul(1.4).add(flow).add(vec3(uSeed, 0, 0)), 3, 2.0, 0.5);
    const m = new THREE.MeshBasicNodeMaterial();
    m.positionNode = pl.mul(float(1).add(disp.mul(0.16)));
    const q = pl.mul(1.8).add(flow.mul(1.6)).add(vec3(uSeed, uSeed.mul(0.31), 0));
    const w = mx_fractal_noise_vec3(q.mul(0.8), hi ? 3 : 2, 2.0, 0.5);
    const n = mx_fractal_noise_float(q.add(w.mul(1.1)), hi ? 5 : lo ? 3 : 4, 2.1, 0.55);
    const fres = float(1).sub(normalView.dot(positionViewDirection).abs().clamp(0, 1));
    // Temperature: white hot first, cooling to orange and deep red; limbs are cooler (optically thin).
    const base = uT.div(-0.8).exp().mul(1.3).add(uT.div(-6.5).exp().mul(0.62)).add(0.05);
    const h = base.add(n.mul(0.55)).sub(fres.mul(fres).mul(0.55));
    let col = mix(vec3(0.03, 0.025, 0.022), vec3(0.5, 0.05, 0.012), smoothstep(0.0, 0.28, h));
    col = mix(col, vec3(2.2, 0.55, 0.07), smoothstep(0.28, 0.55, h));
    col = mix(col, vec3(4.5, 2.4, 0.75), smoothstep(0.55, 0.82, h));
    col = mix(col, vec3(10, 9, 8), smoothstep(0.86, 1.15, h));
    // Soot: a dark, sun-lit smoke skin creeps over the cooling ball.
    const n2 = mx_fractal_noise_float(q.mul(0.7).add(vec3(3.1, uT.mul(-0.1), 1.7)), hi ? 4 : 2, 2.0, 0.5);
    const sootAmt = smoothstep(0.15, 0.5, n2.add(uT.mul(0.045)).sub(0.12)).mul(smoothstep(2.0, 9.0, uT));
    const lit = normalWorld.dot(uSun).mul(0.5).add(0.5);
    const smoke = vec3(0.30, 0.25, 0.22).mul(lit.mul(0.9).add(0.25));
    col = mix(col, smoke, sootAmt.clamp(0, 0.92));
    // Burn-away: the ball dissolves into the cloud; edges of the dissolve glow.
    const keep = float(1).sub(smoothstep(9.0, 20.0, uT));
    const cut = keep.mul(1.15).sub(n.mul(0.5).add(0.5));
    col = col.add(vec3(1.8, 0.5, 0.08).mul(smoothstep(0.12, 0.0, cut)).mul(smoothstep(0.0, 0.03, cut)).mul(keep));
    m.colorNode = col;
    m.opacityNode = smoothstep(0.0, 0.02, cut);
    m.alphaTest = 0.5;
    const seg = this.ctx.quality.n >= 0.9 ? [72, 54] : [40, 30];
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, seg[0], seg[1]), m);
    mesh.visible = false; mesh.renderOrder = 4;
    this.fire = { mesh, uT }; this.group.add(mesh);
  }

  buildShells() {
    // Condensation shell (brief white veil riding the shock in humid air).
    const uEnv = uniform(0), uT = uniform(0);
    const fres = float(1).sub(normalView.dot(positionViewDirection).abs().clamp(0, 1));
    const n = smoothstep(-0.15, 0.35, mx_fractal_noise_float(positionLocal.mul(3.5).add(vec3(0, uT, 0)), 4, 2, 0.5));
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.FrontSide });
    m.colorNode = vec4(vec3(0.92, 0.93, 0.95), fres.pow(1.6).mul(n).mul(uEnv).clamp(0, 1));
    const cond = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), m); cond.visible = false; cond.renderOrder = 13;
    this.cond = { mesh: cond, uEnv, uT }; this.group.add(cond);
    if (!this.ctx.quality.distortion) return;
    // Air shock: refracts what is behind it, strongest at the rim.
    const uS = uniform(0);
    const f2 = float(1).sub(normalView.dot(positionViewDirection).abs().clamp(0, 1));
    const band = f2.pow(3.0).mul(uS);
    const dm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    dm.colorNode = vec4(viewportSharedTexture(screenUV.add(normalView.xy.mul(band).mul(-0.045))).rgb, smoothstep(0.0, 0.15, band));
    const shock = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), dm); shock.visible = false; shock.renderOrder = 14;
    // Heat haze around and above the fireball.
    const uH = uniform(0), uHT = uniform(0);
    const hn = mx_noise_float(positionLocal.mul(4.0).add(vec3(0, uHT.mul(-1.6), 0)));
    const hn2 = mx_noise_float(positionLocal.mul(4.0).add(vec3(5.2, uHT.mul(-1.3), 1.3)));
    const f3 = normalView.dot(positionViewDirection).abs().clamp(0, 1);
    const hb = smoothstep(0.0, 0.5, f3).mul(uH);
    const hm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    hm.colorNode = vec4(viewportSharedTexture(screenUV.add(vec2(hn, hn2).mul(hb).mul(0.012))).rgb, smoothstep(0.0, 0.2, hb));
    const haze = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), hm); haze.visible = false; haze.renderOrder = 15;
    this.shock = { mesh: shock, uS }; this.haze = { mesh: haze, uH, uHT };
    this.group.add(shock, haze);
  }

  buildDecal() {
    const { consts } = this.ctx; const C = this.rec.to;
    const RG = Math.ceil(consts.blast * 2.3);
    const geo = new THREE.PlaneGeometry(2 * RG, 2 * RG, 2 * RG, 2 * RG); geo.rotateX(-Math.PI / 2);
    const ox = C.x + 0.5, oz = C.z + 0.5; // align vertices with terrain vertices (tile centres are integers in world space)
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, this.ctx.groundRaw(ox + p.getX(i), oz + p.getZ(i)) + 0.1);
    geo.computeBoundingSphere();
    const uT = uniform(-100), uMark = uniform(0), uZoneEnd = uniform(45), uClock = uniform(0), uSeed = uniform((this.rec.seed % 1000) / 37);
    const xz = positionLocal.xz.add(vec2(0.5, 0.5));
    const r = length(xz);
    const ang = atan(xz.y, xz.x);
    const n = mx_fractal_noise_float(vec3(xz.mul(0.16), uSeed), 4, 2, 0.5);
    const rays = mx_noise_float(vec3(ang.mul(7.0), uSeed, 0)).mul(0.5).add(0.5);
    const after = smoothstep(0.0, 0.05, uT);
    // Dark layer: charred core, lighter flash-burn out to the blast edge, radial streaks.
    const K = float(consts.kill), B = float(consts.blast), Z = float(consts.zone), S = float(consts.shock);
    const scorchR = K.mul(1.9).mul(smoothstep(0.0, 1.4, uT));
    const char = float(1).sub(smoothstep(scorchR.mul(0.5), scorchR.mul(1.1), r.add(n.mul(4.0)))).mul(0.9);
    const burnR = S.mul(uT).min(B.mul(1.25));
    const burn = float(1).sub(smoothstep(burnR.mul(0.75), burnR, r.add(n.mul(5.0)).sub(rays.mul(3.0)))).mul(0.42);
    const dark = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const ashTone = mix(vec3(0.025, 0.022, 0.02), vec3(0.16, 0.15, 0.14), smoothstep(0.1, 0.5, n.add(rays.mul(0.3))).mul(0.6));
    dark.colorNode = vec4(ashTone, char.max(burn).mul(after));
    // Glow layer (additive): target marker, ground shock ring, molten crater, fallout zone.
    const ring = (rad, w) => float(1).sub(smoothstep(0.0, w, abs(r.sub(rad))));
    const cross = float(1).sub(smoothstep(0.0, 0.2, abs(xz.x))).max(float(1).sub(smoothstep(0.0, 0.2, abs(xz.y)))).mul(float(1).sub(smoothstep(K.mul(0.7), K.mul(0.8), r)));
    const marker = ring(B, 0.35).add(ring(K, 0.28).mul(0.8)).add(cross.mul(0.7)).mul(uMark);
    const markerCol = vec3(1.3, 0.12, 0.05).mul(marker);
    const rs = S.mul(uT);
    const sb = r.sub(rs).div(1.4);
    const shockBand = sb.mul(sb).negate().exp().mul(float(1).sub(smoothstep(0.2, 4.0, uT))).mul(n.mul(0.6).add(0.7)).mul(after);
    const crack = float(1).sub(abs(mx_noise_float(vec3(xz.mul(0.9), uSeed.add(4.0)))).clamp(0, 1)).pow(9.0);
    const glowEnv = smoothstep(0.0, 0.4, uT).mul(uT.div(-7.0).exp().mul(1.5).add(uT.div(-60.0).exp().mul(0.22)));
    const lava = float(1).sub(smoothstep(K.mul(0.35), K.mul(1.2), r.add(n.mul(2.0)))).mul(crack.mul(1.1).add(0.12)).mul(glowEnv);
    const radEnv = smoothstep(1.5, 6.0, uT).mul(float(1).sub(smoothstep(uZoneEnd.sub(6.0), uZoneEnd, uT)));
    const zoneIn = float(1).sub(smoothstep(Z.mul(0.82), Z, r.add(n.mul(0.8))));
    const pulse = uClock.mul(2.2).add(r.mul(0.5)).sin().mul(0.25).add(0.75);
    const rad = zoneIn.mul(n.mul(0.5).add(0.6)).mul(0.16).mul(pulse).add(ring(Z, 0.6).mul(0.32)).mul(radEnv);
    const glowCol = markerCol.add(vec3(1.25, 0.95, 0.65).mul(shockBand)).add(vec3(1.9, 0.48, 0.08).mul(lava)).add(vec3(0.34, 0.85, 0.16).mul(rad));
    const glow = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    glow.colorNode = vec4(glowCol, 1); glow.fog = false;
    const md = new THREE.Mesh(geo, dark), mg = new THREE.Mesh(geo, glow);
    for (const mm of [md, mg]) { mm.position.set(ox, 0, oz); mm.renderOrder = 2; mm.frustumCulled = true; }
    this.decal = { md, mg, uT, uMark, uZoneEnd, uClock }; this.group.add(md, mg);
  }

  buildDebris(R, n) {
    const geo = new THREE.IcosahedronGeometry(0.32, 0);
    const heat = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); heat.setUsage(THREE.DynamicDrawUsage);
    const m = new THREE.MeshStandardNodeMaterial({ color: 0x3b3632, roughness: 0.9, metalness: 0.05 });
    m.emissiveNode = instancedDynamicBufferAttribute(heat);
    const mesh = new THREE.InstancedMesh(geo, m, n); mesh.frustumCulled = false; mesh.count = 0; mesh.visible = false;
    this.debris = { mesh, heat, parts: Array.from({ length: n }, () => {
      const a = R() * TAU, el = 0.3 + R() * 1.0, sp = 6 + R() * 17, r0 = R() * 5;
      return { x0: Math.cos(a) * r0, z0: Math.sin(a) * r0, vx: Math.cos(a) * Math.cos(el) * sp, vy: Math.sin(el) * sp, vz: Math.sin(a) * Math.cos(el) * sp,
        ax: new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).normalize(), spin: 2 + R() * 10, sc: 0.4 + R() * 1.1, cool: 0.8 + R() * 2.5 };
    }) };
    this.dm = new THREE.Object3D();
    this.group.add(mesh);
  }

  // ---------------------------------------------------------------- per frame
  /** @param tick interpolated sim tick, @param camera, @param clock real seconds (only for marker pulse/haze shimmer) */
  update(tick, camera, clock) {
    const rec = this.rec, o = this.out, C = rec.to, { consts } = this.ctx;
    const t = (tick - rec.impact) / TICK; // seconds since impact
    const tl = (tick - rec.liftoff) / TICK; // since liftoff
    const tp = (tick - rec.launch) / TICK; // since countdown start
    const F = (rec.impact - rec.liftoff) / TICK;
    const intercepted = rec.icptAt > 0;
    const ti = intercepted ? (tick - rec.icptAt) / TICK : -1e9;
    const blasts = !intercepted && rec.phase !== 5;
    o.t = t; o.flash = 0; o.light = 0; o.bloom = 0; o.missile = null;
    const smoke = this.sys.smoke, glow = this.sys.glow;
    const B = this.burst || (this.burst = new THREE.Vector3(C.x, C.y + LOOK.burstHeight, C.z));

    // Target marker: pulses faster as impact nears; stays until the blast.
    const pre = blasts && t < 0 && rec.phase !== 5;
    const urgency = clamp(1 - (-t) / 30, 0, 1);
    this.decal.uMark.value = pre ? (0.45 + 0.55 * (0.5 + 0.5 * Math.sin(clock * (3 + urgency * 9)))) * (0.6 + 0.4 * urgency) : 0;
    this.decal.uT.value = blasts ? t : -100; this.decal.uClock.value = clock; this.decal.uZoneEnd.value = consts.zoneTicks / TICK;
    this.decal.mg.visible = pre || (blasts && t >= 0 && t < consts.zoneTicks / TICK + 1);
    this.decal.md.visible = blasts && t >= 0;

    // Silo steam during the countdown, then the launch plume.
    if (tp >= 0 && tl < 0 && rec.silo >= 0) {
      for (const p of this.steam) {
        const age = ((tp * 0.35 + p.tb) % 1) * 2.8; const a = 0.3 * Math.sin(Math.PI * age / 2.8) * sm(0, 2, tp);
        smoke.push(rec.from.x + p.x, rec.from.y + 0.6 + age * 1.6, rec.from.z + p.z, 0.8 + age * 0.9, p.s * TAU, 0.9, 0.9, 0.92, a, 0, 0, 0, p.fr);
      }
    }
    if (tl >= 0 && tl < 40) {
      for (const p of this.plume) {
        const age = tl - p.tb; if (age < 0) continue;
        const k = 1.1, d = p.v * (1 - Math.exp(-age * k)) / k;
        const x = rec.from.x + Math.cos(p.th) * d, z = rec.from.z + Math.sin(p.th) * d;
        const y = Math.max(this.ctx.groundY(x, z), rec.from.y) + 0.6 + p.up * 2 + age * 0.35;
        const a = 0.62 * Math.exp(-age / 12) * Math.min(1, age * 5);
        const hot = Math.exp(-age / 0.5) * (1 - p.tb / 3.2);
        smoke.push(x, y, z, 1.6 + 5.5 * (1 - Math.exp(-age / 3)), p.rot + age * 0.1 * (p.s - 0.5), 0.78, 0.76, 0.74, a, 2.2 * hot, 0.9 * hot, 0.2 * hot, p.fr);
      }
    }

    // Missile and contrail.
    const P = this.tmp;
    const uEnd = intercepted ? (rec.icptAt - rec.liftoff) / (rec.impact - rec.liftoff) : 1;
    const flying = tl >= 0 && (intercepted ? ti < 0 : t < 0) && rec.phase !== 5;
    if (flying) {
      const u = clamp(tl / F, 0, 1);
      missilePath(rec, u, P); missilePath(rec, Math.min(1, u + 0.002), this.tmp2);
      const dir = this.tmp2.sub(P).normalize();
      this.missile.position.copy(P); this.missile.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, dir);
      this.missile.visible = true;
      const flick = 0.85 + 0.15 * Math.sin(clock * 53) * Math.sin(clock * 31);
      for (let k = 0; k < 3; k++) glow.push(P.x - dir.x * (0.4 + k * 0.9), P.y - dir.y * (0.4 + k * 0.9), P.z - dir.z * (0.4 + k * 0.9), (3.2 - k * 0.8) * flick, 0, 1.0, 0.75 - k * 0.15, 0.4 - k * 0.1, 1.0 - k * 0.25);
      o.missile = P.clone(); o.light = 14; o.lightColor.setRGB(1, 0.6, 0.3); o.lightPos.copy(P);
    } else this.missile.visible = false;
    if (tl >= 0 && rec.phase !== 5) {
      const NT = this.trail.length;
      for (let i = 0; i < NT; i++) {
        const ui = (i + 0.5) / NT * uEnd, age = tl - ui * F; if (age < 0) break;
        const p = this.trail[i];
        missilePath(rec, ui, P);
        const spread = 1 - Math.exp(-age / 3);
        const x = P.x + p.j[0] * 3 * spread + this.wind[0] * age, y = P.y + p.j[1] * 2 * spread - age * 0.05, z = P.z + p.j[2] * 3 * spread + this.wind[1] * age;
        const low = Math.exp(-ui * 12); // thick near the silo
        const a = (0.42 + 0.3 * low) * Math.exp(-age / (14 + 10 * low)) * Math.min(1, age * 10);
        const hot = Math.exp(-age / 0.25);
        smoke.push(x, y, z, 0.9 + (3.2 + 3 * low) * spread + age * 0.06, p.rot, 0.86, 0.86, 0.87, a, 2.5 * hot, 1.2 * hot, 0.4 * hot, p.fr);
      }
    }

    // Interception: interceptor climbs to meet the warhead; small airburst, no fireball.
    if (intercepted) this.updateIntercept(tick, rec, smoke, glow, o, clock); else this.icptMesh.visible = false;

    if (!blasts || t < 0) { this.hideBlast(); return o; }

    // ---------------- blast ----------------
    const fr = LOOK.fireRadius * (1 - Math.exp(-t / 0.22)) * (1 + 0.28 * sm(0, 12, t));
    const rise = LOOK.capHeight * (1 - Math.exp(-Math.max(0, t - 0.6) / 8.5));
    const Hc = B.y + rise;
    const fireOn = t < 21;
    this.fire.mesh.visible = fireOn;
    if (fireOn) { this.fire.mesh.position.set(B.x, Hc, B.z); this.fire.mesh.scale.set(fr, fr * 0.94, fr); this.fire.uT.value = t; }
    // Flash and light
    o.flash = t < 2 ? Math.exp(-t / 0.11) * 0.97 + 0.18 * Math.exp(-t / 0.7) : 0;
    o.light = 900 * Math.exp(-t / 0.15) + 170 * Math.exp(-t / 3) + 22 * Math.exp(-t / 16);
    const temp = Math.exp(-t / 2.5);
    o.lightColor.setRGB(1, 0.42 + 0.5 * temp, 0.12 + 0.75 * Math.exp(-t / 0.6));
    o.lightPos.set(B.x, Hc + fr * 0.2, B.z);
    o.bloom = 2.2 * Math.exp(-t / 0.35) + 0.6 * Math.exp(-t / 6);
    if (t < 0.7) glow.push(B.x, B.y, B.z, 40 + 140 * t, 0, 1, 0.97, 0.9, 1.6 * Math.exp(-t / 0.18));
    if (fireOn) glow.push(B.x, Hc, B.z, fr * 4.2, 0, 1.0, 0.45, 0.12, 0.38 * Math.exp(-t / 4) * (1 - sm(12, 21, t)));

    // Condensation shell and air shock
    const shockR = consts.shock * t;
    const ce = sm(0.12, 0.45, t) * (1 - sm(0.9, 2.4, t)) * 0.3;
    this.cond.mesh.visible = ce > 0.002;
    if (this.cond.mesh.visible) { this.cond.mesh.position.copy(B); this.cond.mesh.scale.setScalar(shockR * 1.04 + 2); this.cond.uEnv.value = ce; this.cond.uT.value = t; }
    if (this.shock) {
      const se = (1 - sm(0.3, 4.5, t)) * sm(0, 0.08, t);
      this.shock.mesh.visible = se > 0.01; this.shock.mesh.position.copy(B); this.shock.mesh.scale.setScalar(shockR + 0.5); this.shock.uS.value = se;
      const he = sm(0, 0.5, t) * (1 - sm(14, 24, t));
      this.haze.mesh.visible = he > 0.01; this.haze.mesh.position.set(B.x, Hc + fr * 0.35, B.z); this.haze.mesh.scale.set(fr * 1.5, fr * 1.9, fr * 1.5); this.haze.uH.value = he; this.haze.uHT.value = clock;
    }

    // Cloud: toroidal cap, dome filler, stem, base surge
    const sun = this.ctx.sunDir;
    const Rm = 0.5 * fr + 10.5 * (1 - Math.exp(-t / 9));
    const rt = 0.55 * fr + 5.5 * (1 - Math.exp(-t / 10)) + t * 0.02;
    const roll = 0.95 * 14 * (1 - Math.exp(-t / 14)) + 0.07 * t;
    const appear = sm(0.5, 2.2, t), fade = 1 - sm(70, LOOK.life, t);
    const albedo = [mix1(0.50, 0.70, sm(4, 30, t)), mix1(0.40, 0.68, sm(4, 30, t)), mix1(0.33, 0.66, sm(4, 30, t))];
    const fireGlow = 3.2 * Math.exp(-t / 3.5) + 0.5 * Math.exp(-t / 14);
    const drift = (y) => Math.max(0, t - 8) * (0.25 + 0.75 * clamp(y / Math.max(Hc, 1), 0, 1.2));
    const light = (nx, ny, nz, depth) => { const d = Math.max(0, nx * sun.x + ny * sun.y + nz * sun.z); return (0.52 + 0.14 * ny + 0.72 * d) * (0.68 + 0.32 * depth); };
    const pushCloud = (x, y, z, nx, ny, nz, depth, size, rot, a, fr4, gd) => {
      const L = light(nx, ny, nz, depth), wd = drift(y);
      const g = fireGlow * Math.exp(-gd / (fr * 0.9 + 2));
      smoke.push(x + this.wind[0] * wd, y, z + this.wind[1] * wd, size, rot, albedo[0] * L, albedo[1] * L, albedo[2] * L, a, 1.0 * g, 0.32 * g, 0.07 * g, fr4);
    };
    if (appear > 0 && fade > 0) {
      for (const p of this.cap) {
        const ph = p.ph - roll;
        const cr = Math.cos(ph), sr = Math.sin(ph);
        const hr = Rm + rt * p.rho * cr, y = Hc + rt * p.rho * sr * 0.82;
        const ct = Math.cos(p.th), st = Math.sin(p.th);
        const x = B.x + hr * ct, z = B.z + hr * st;
        const nx = cr * ct, nz = cr * st, ny = sr;
        const gd = Math.hypot(hr - 0, y - Hc) - fr * 0.4;
        pushCloud(x, y, z, nx, ny, nz, p.rho, rt * (0.75 + 0.55 * p.s) * (1 + t * 0.004), p.rot + t * 0.04 * (p.s - 0.5), 0.9 * appear * fade, p.fr, Math.max(0, gd));
      }
      for (const p of this.dome) {
        const rr = (Rm + rt * 0.6) * p.rr, y = Hc + rt * 0.15 + rt * 1.05 * p.h * Math.sqrt(Math.max(0, 1 - p.rr * p.rr));
        const x = B.x + rr * Math.cos(p.a), z = B.z + rr * Math.sin(p.a);
        const nx = Math.cos(p.a) * p.rr, nz = Math.sin(p.a) * p.rr, ny = 0.6 + 0.4 * p.h;
        pushCloud(x, y, z, nx, ny, nz, 0.6 + 0.4 * p.h, rt * (0.85 + 0.5 * p.s), p.rot, 0.85 * appear * fade, p.fr, Math.max(0, Math.hypot(rr, y - Hc) - fr * 0.4));
      }
      const top = Hc - rt * 0.55;
      const grow = Math.max(0, (t - 0.8) * 26);
      for (const p of this.stem) {
        const s = (p.s0 + t * 0.045) % 1;
        const y0 = C.y + s * (top - C.y);
        if (y0 - C.y > grow) continue;
        const yr = y0 - C.y;
        const rs = 1.7 + 3.4 * Math.exp(-yr / 2.4) + 3.0 * sm(top - C.y - 9, top - C.y, yr);
        const th = p.th + t * 0.28 * (1 - s);
        const x = B.x + Math.cos(th) * rs * p.rf, z = B.z + Math.sin(th) * rs * p.rf;
        const a = 0.75 * Math.pow(Math.sin(Math.PI * s), 0.6) * sm(0.8, 3, t) * fade * (1 - sm(50, 110, t) * (1 - s));
        const dust = 1 - sm(0, 14, yr);
        const L = light(Math.cos(th), 0.1, Math.sin(th), 0.5 + 0.5 * p.rf);
        const wd = drift(y0);
        const g = fireGlow * Math.exp(-Math.max(0, Hc - y0 - fr * 0.6) / 6);
        smoke.push(x + this.wind[0] * wd, y0, z + this.wind[1] * wd, 2.4 + rs * 0.75, p.rot + t * 0.05, mix1(albedo[0], 0.5, dust) * L, mix1(albedo[1], 0.42, dust) * L, mix1(albedo[2], 0.33, dust) * L, a, g, 0.3 * g, 0.06 * g, p.fr);
      }
    }
    // Base surge: a dust ring pushed out by the ground shock, then slowly settling.
    const Rd = 30 * (1 - Math.exp(-t / 2.4));
    const surgeA = sm(0.05, 0.5, t) * (1 - sm(18, 55, t));
    if (surgeA > 0) for (const p of this.skirt) {
      const rr = Rd * p.f;
      const x = B.x + Math.cos(p.th) * rr + this.wind[0] * Math.max(0, t - 4) * 0.5, z = B.z + Math.sin(p.th) * rr + this.wind[1] * Math.max(0, t - 4) * 0.5;
      const size = 2.4 + 5.2 * (1 - Math.exp(-t / 3)) * (0.6 + 0.8 * p.s) + t * 0.03;
      const y = this.ctx.groundY(x, z) + size * 0.36 + p.h * (1.0 + 3.0 * (1 - Math.exp(-t / 2))) + Math.max(0, t - 12) * 0.04; // keep the card above the ground
      const L = light(Math.cos(p.th) * 0.6, 0.6, Math.sin(p.th) * 0.6, 0.7 + 0.3 * p.h);
      const g = fireGlow * 0.25 * Math.exp(-rr / 8);
      smoke.push(x, y, z, size, p.rot + t * 0.02, 0.6 * L, 0.52 * L, 0.42 * L, 0.4 * surgeA, g, g * 0.35, g * 0.08, p.fr);
    }
    // Ash fall
    const ashA = sm(6, 14, t) * (1 - sm(60, 100, t));
    if (ashA > 0) for (const p of this.ash) {
      const h = Hc * 0.85 * (1 - ((p.ph + t * 0.018) % 1));
      const x = B.x + p.x * 36 + this.wind[0] * (t - 6) * 0.6, z = B.z + p.z * 36 + this.wind[1] * (t - 6) * 0.6;
      smoke.push(x + Math.sin(t * 0.7 + p.s * 9) * 0.8, C.y + 0.5 + h, z, 0.18 + p.s * 0.22, p.s * TAU + t, 0.2, 0.19, 0.18, 0.5 * ashA, 0, 0, 0, p.fr);
    }
    // Embers
    if (t < 6) for (const p of this.embers) {
      if (t > p.life) continue;
      const x = B.x + p.vx * t, y = B.y + p.vy * t - 11 * t * t, z = B.z + p.vz * t;
      if (y < this.ctx.groundY(x, z)) continue;
      const k = 1 - t / p.life;
      glow.push(x, y, z, 0.22 + 0.3 * p.s, 0, 1.0, 0.38 + 0.3 * k, 0.08, 1.1 * k * k);
    }
    // Fallout haze (faint green, ground level)
    const zoneEnd = consts.zoneTicks / TICK, rz = sm(2, 6, t) * (1 - sm(zoneEnd - 6, zoneEnd, t));
    if (rz > 0) for (const p of this.hazeP) {
      const rr = consts.zone * 0.85 * p.rr, x = B.x + Math.cos(p.a) * rr, z = B.z + Math.sin(p.a) * rr;
      glow.push(x, this.ctx.groundY(x, z) + 1.2 + p.s, z, 5 + 5 * p.s, 0, 0.3, 0.8, 0.15, 0.05 * rz * (0.7 + 0.3 * Math.sin(clock * 1.5 + p.s * 9)));
    }
    this.updateDebris(t, B);
    o.dead = t > LOOK.life && t > zoneEnd;
    return o;
  }

  updateIntercept(tick, rec, smoke, glow, o, clock) {
    const tf = (tick - rec.icptFire) / TICK, span = (rec.icptAt - rec.icptFire) / TICK, ti = tf - span;
    const uI = (rec.icptAt - rec.liftoff) / (rec.impact - rec.liftoff);
    const Pi = missilePath(rec, uI, new THREE.Vector3());
    const S = rec.icpt;
    const pos = (k, out) => out.set(S.x + (Pi.x - S.x) * k, S.y + 1 + (Pi.y - S.y - 1) * k * k * 0.3 + (Pi.y - S.y) * 0.7 * Math.sin(k * Math.PI / 2), S.z + (Pi.z - S.z) * k);
    if (tf >= 0 && ti < 0) {
      const k = tf / span, P = pos(k, this.tmp), Q = pos(Math.min(1, k + 0.01), this.tmp2);
      this.icptMesh.visible = true; this.icptMesh.position.copy(P); this.icptMesh.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, Q.clone().sub(P).normalize());
      glow.push(P.x, P.y, P.z, 1.8, 0, 1, 0.8, 0.5, 1);
    } else this.icptMesh.visible = false;
    if (tf >= 0) {
      const NT = this.icptTrail.length;
      for (let i = 0; i < NT; i++) {
        const k = (i + 0.5) / NT, age = tf - k * span; if (age < 0) break;
        const P = pos(k, this.tmp);
        smoke.push(P.x + this.wind[0] * age, P.y, P.z + this.wind[1] * age, 0.7 + 1.6 * (1 - Math.exp(-age / 2)), 0, 0.85, 0.85, 0.86, 0.45 * Math.exp(-age / 9), 0, 0, 0, this.icptTrail[i].fr);
      }
    }
    if (ti >= 0 && ti < 30) {
      if (ti < 0.5) glow.push(Pi.x, Pi.y, Pi.z, 10 + 40 * ti, 0, 1, 0.85, 0.6, 1.5 * Math.exp(-ti / 0.12));
      o.flash = ti < 1 ? 0.25 * Math.exp(-ti / 0.1) : 0;
      if (ti < 3) { o.light = 120 * Math.exp(-ti / 0.3); o.lightColor.setRGB(1, 0.7, 0.4); o.lightPos.copy(Pi); }
      for (const p of this.icptSmoke) {
        const d = 4 * (1 - Math.exp(-ti / 0.6));
        const hot = Math.exp(-ti / 0.4);
        smoke.push(Pi.x + p.d[0] * d * 2 + this.wind[0] * ti, Pi.y + p.d[1] * d - ti * 0.1, Pi.z + p.d[2] * d * 2 + this.wind[1] * ti, 1.5 + 3 * (1 - Math.exp(-ti / 2)), p.rot, 0.35, 0.33, 0.32, 0.7 * Math.exp(-ti / 12), 2.5 * hot, 1.0 * hot, 0.2 * hot, p.fr);
      }
      for (let i = 0; i < 40 && ti < 4; i++) {
        const e = this.embers[i]; if (!e) break;
        const x = Pi.x + e.vx * 0.3 * ti, y = Pi.y + e.vy * 0.2 * ti - 9 * ti * ti, z = Pi.z + e.vz * 0.3 * ti;
        if (y < this.ctx.groundY(x, z)) continue;
        glow.push(x, y, z, 0.3, 0, 1, 0.6, 0.2, 1.2 * (1 - ti / 4));
      }
    }
  }

  updateDebris(t, B) {
    const D = this.debris, m = D.mesh, dm = this.dm, H = D.heat.array;
    if (t > 45) { m.visible = false; return; }
    let n = 0;
    for (const p of D.parts) {
      // Ballistic flight; once it reaches the ground it stays where it landed (solved analytically, so it is still a pure function of t).
      const g = 22, y0 = B.y - 1.5;
      const disc = p.vy * p.vy + 2 * g * 1.5;
      const tland = (p.vy + Math.sqrt(disc)) / g;
      const tt = Math.min(t, tland);
      const x = B.x + p.x0 + p.vx * tt, z = B.z + p.z0 + p.vz * tt;
      let y = y0 + 1.5 + p.vy * tt - 0.5 * g * tt * tt;
      const gy = this.ctx.groundY(x, z) + 0.15;
      if (t >= tland || y < gy) y = Math.max(gy, Math.min(y, gy + 0.2));
      dm.position.set(x, y, z);
      dm.quaternion.setFromAxisAngle(p.ax, p.spin * tt);
      const s = p.sc * (1 - sm(30, 45, t)); dm.scale.setScalar(s);
      dm.updateMatrix(); m.setMatrixAt(n, dm.matrix);
      const h = Math.exp(-t / p.cool);
      H[n * 3] = 2.2 * h; H[n * 3 + 1] = 0.6 * h * h; H[n * 3 + 2] = 0.08 * h * h * h;
      n++;
    }
    m.count = n; m.visible = true; m.instanceMatrix.needsUpdate = true; D.heat.needsUpdate = true;
  }

  hideBlast() {
    this.fire.mesh.visible = false; this.cond.mesh.visible = false; this.debris.mesh.visible = false;
    if (this.shock) { this.shock.mesh.visible = false; this.haze.mesh.visible = false; }
  }

  /** Keep only the scorch decal (the ground stays burnt for the rest of the match). */
  retire() {
    this.hideBlast(); this.missile.visible = false; this.icptMesh.visible = false;
    this.decal.mg.visible = false; this.decal.md.visible = this.rec.phase !== 5 && !(this.rec.icptAt > 0);
    this.retired = true;
  }
  dispose() { this.ctx.scene.remove(this.group); this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }
}
function mix1(a, b, k) { return a + (b - a) * k; }
