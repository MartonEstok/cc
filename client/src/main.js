import * as THREE from 'three/webgpu';
import { determinismCheck, loadSim } from './sim.js';
import * as audio from './audio.js';
import { showMenu, showSummary } from './menu.js';
import { createFx } from './fx.js';
import { GEO, MATERIAL, KIND_COUNT } from './models.js';
import { createNuke } from './nuke/index.js';
import { isOnline, startOnline } from './net/index.js';

const params = new URLSearchParams(location.search);
const SAVE_KEY = 'ironveil.save';
const LOADING = params.has('load');
let SAVED = null;
if (LOADING) { try { SAVED = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch (e) { SAVED = null; } }
// Online 1v1: the lobby resolves when both players are ready (or when a reloaded tab rejoins its match)
const NET = isOnline() ? await startOnline(import.meta.env.BASE_URL + 'sim.wasm') : null;
if (!SAVED && !NET && !params.has('diff') && !params.has('nuke')) { showMenu(); await new Promise(() => {}); } // nothing runs until the player starts a match from the menu
document.body.classList.add('playing');
const DIFF = SAVED ? SAVED.diff : Math.min(2, Math.max(0, Number(params.get('diff'))));
const SEED = NET ? NET.seed : SAVED ? SAVED.seed : (Number(params.get('seed')) || 1234);
const hud = document.getElementById('hud');
const head = [];
const fpsLines = [];
const render = () => { hud.textContent = head.join('\n') + '\n' + fpsLines.join('\n'); };
const say = (t) => { head.push(t); render(); };
const canvas = document.getElementById('c');
const WASM = import.meta.env.BASE_URL + 'sim.wasm';

say('Ironveil M0: device check + terrain/camera scene');
say('UA: ' + navigator.userAgent);
say('navigator.gpu: ' + (navigator.gpu ? 'yes' : 'NO'));
try {
  const r = await determinismCheck(WASM);
  say(`Determinism: ${r.ok ? 'PASS' : 'FAIL'} hash=${r.hash}`);
} catch (e) { say('Determinism check error: ' + e.message); }

const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, forceWebGL: new URLSearchParams(location.search).has('gl') }); // ?gl forces the WebGL2 fallback
await renderer.init();
say('Renderer backend: ' + (renderer.backend?.isWebGPUBackend ? 'WebGPU' : 'WebGL2 fallback'));
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;

// ---- Terrain comes from the simulation (single source of truth); the renderer only colours it ----
const MAP = 256;
const OFF = (MAP - 1) / 2; // tile (x, y) maps to world (x - OFF, y - OFF)
const sim = await loadSim(WASM);
sim.sim_init_skirmish(SEED, 0);
if (NET) NET.attach(sim); // lockstep + own-side view (commands go to both players; see net/index.js)
// Save/load: the sim is deterministic, so a save is just seed + difficulty + the command log. Loading replays it.
const cmdLog = [];
for (const k of Object.keys(sim)) {
  if (!k.startsWith('sim_command_') || typeof sim[k] !== 'function') continue;
  const f = sim[k]; sim[k] = (...a) => { cmdLog.push([k, ...a]); return f(...a); };
}
const hts = new Int32Array(sim.memory.buffer, sim.sim_heights(), MAP * MAP).slice(); // 1/1000 tile
function height(x, y) { // bilinear, tile coords, world units
  x = Math.min(Math.max(x, 0), MAP - 1.001); y = Math.min(Math.max(y, 0), MAP - 1.001);
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const h = (i, j) => hts[j * MAP + i] / 1000;
  return h(xi, yi) * (1 - fx) * (1 - fy) + h(xi + 1, yi) * fx * (1 - fy) + h(xi, yi + 1) * (1 - fx) * fy + h(xi + 1, yi + 1) * fx * fy;
}
function vn(x, y) { let h = (x * 374761393 + y * 668265263) ^ 0x5bd1e995; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
const SEG = MAP - 1;
const geo = new THREE.PlaneGeometry(SEG, SEG, SEG, SEG);
geo.rotateX(-Math.PI / 2);
const pos = geo.attributes.position;
const colors = new Float32Array(pos.count * 3);
const c = new THREE.Color();
for (let i = 0; i < pos.count; i++) {
  const h = hts[i] / 1000;
  pos.setY(i, h);
  const n = vn(i % MAP, Math.floor(i / MAP)) * 0.08;
  if (h < 0) c.setRGB(0.10, 0.22, 0.30);
  else if (h < 0.8) c.setRGB(0.55 + n, 0.50 + n, 0.36);
  else if (h < 9) c.setRGB(0.26 + n, 0.38 + n, 0.20);
  else if (h < 16) c.setRGB(0.36 + n, 0.33 + n, 0.28);
  else c.setRGB(0.80, 0.80, 0.82);
  colors.set([c.r, c.g, c.b], i * 3);
}
geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
geo.computeVertexNormals();
const baseColors = colors.slice(), baseColors0 = baseColors; // terrain colours without ore tint
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fb4c8);
scene.fog = new THREE.Fog(0x9fb4c8, 220, 520);
const terrain = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
terrain.receiveShadow = true;
scene.add(terrain);
const water = new THREE.Mesh(new THREE.PlaneGeometry(MAP * 3, MAP * 3), new THREE.MeshStandardMaterial({ color: 0x25536b, roughness: 0.2, metalness: 0.1, transparent: true, opacity: 0.85 }));
water.rotation.x = -Math.PI / 2; water.position.y = -0.2; scene.add(water);
scene.add(new THREE.HemisphereLight(0xdfe9f5, 0x4a4036, 1.1));
const sun = new THREE.DirectionalLight(0xfff1dc, 2.6);
sun.position.set(90, 140, 60); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 90, bottom: -90, near: 10, far: 400 });
scene.add(sun); scene.add(sun.target);

// ---- Skirmish: player (amber, west) vs scripted opponent (teal, east), all state lives in the Wasm sim ----
const CAP = 900;
const buf = new Float32Array(CAP * 2), prev = new Float32Array(CAP * 2);
const ST = 7; // ints per entity in the sim's meta buffer
const meta = new Int32Array(CAP * ST);
let N = 0;
function readState() {
  const n = sim.sim_count();
  if (n > N) { // new entities: start their interpolation at their current position
    sim.positions(buf); for (let i = N; i < n; i++) { prev[i * 2] = buf[i * 2]; prev[i * 2 + 1] = buf[i * 2 + 1]; }
  }
  N = n; sim.positions(buf);
  meta.set(new Int32Array(sim.memory.buffer, sim.sim_meta(), N * ST));
}
readState(); prev.set(buf);
// One instanced mesh per (faction, kind): faction look is baked into the geometry (see models.js)
const KCAP = Array.from({ length: KIND_COUNT }, (_, k) => [200, 200, 200, 30, 30, 60, 40, 30, 40, 10, 10, 200, 100, 100, 20][k] ?? 20);
const bucket = [0, 1].map((f) => GEO[f].map((g, k) => { const m = new THREE.InstancedMesh(g, MATERIAL(), KCAP[k]); m.castShadow = true; m.frustumCulled = false; m.count = 0; scene.add(m); return m; }));
if (sim.view) bucket.reverse(); // online as the east side: own units (shown as team 0) keep their real faction's look
const IS_STRUCT = (k) => (k >= 3 && k !== 5 && k < 11) || k === 14 || k === 9 || k === 10 || k === 16 || k === 17;
const AIR_ALT = (k) => (k === 18 ? 5 : k === 19 ? 8 : 0); // flyers are drawn above the ground
const KIND_NAME = ['Rifleman', 'Rocketeer', 'Tank', 'Refinery', 'Factory', 'Harvester', 'Power plant', 'Barracks', 'Turret'];
const ring = new THREE.InstancedMesh(new THREE.RingGeometry(0.55, 0.7, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: 0.9 }), 300);
ring.frustumCulled = false; ring.renderOrder = 5; ring.count = 0; scene.add(ring);
const heading = new Float32Array(CAP);
const TEAM_FLAG = 0xd9822b;
const selected = new Set();
const dummy = new THREE.Object3D();
const TICK_MS = 1000 / 15;
let simAcc = 0, lastT = performance.now();
const cmdTick = () => sim.sim_tick() + 1;
const isArmy = (i) => (meta[i * ST + 1] <= 2 || (meta[i * ST + 1] >= 11 && meta[i * ST + 1] <= 13) || (meta[i * ST + 1] >= 18 && meta[i * ST + 1] <= 20)) && meta[i * ST + 3];

const AI_LEVEL = DIFF;
sim.sim_set_ai(1, AI_LEVEL); // built-in deterministic AI (normal) plays the teal base
if (SAVED) { // replay the saved match headlessly up to the saved tick
  for (const [k, ...a] of SAVED.log) sim[k](...a);
  let left = SAVED.tick; while (left > 0) { const n = Math.min(left, 400); sim.sim_step(n); left -= n; }
  }
// Player controls: produce buttons, select army, tap ground to attack-move
const btns = document.getElementById('btns'), stats = document.getElementById('stats');
{ const bar = document.getElementById('bar'), t = document.createElement('button'); t.id = 'tgl'; t.textContent = '▾'; bar.appendChild(t);
  t.addEventListener('click', () => { bar.classList.toggle('min'); t.textContent = bar.classList.contains('min') ? '▴' : '▾'; }); }
// ---- i18n: Hungarian and English ----
const STR = {
  en: { refinery: 'Refinery', tUnits: 'Units', tBuild: 'Build', tOrders: 'Orders', tMore: 'More', airfield: 'Airfield', gunship: 'Gunship', striker: 'Striker', flak: 'Flak tank', save: 'Save', saved: 'Saved', rifleman: 'Rifleman', scout: 'Scout', artillery: 'Artillery', heavy: 'Heavy tank', techlab: 'Tech lab', rocketeer: 'Rocketeer', tank: 'Tank', harvester: 'Harvester', barracks: 'Barracks', power: 'Power plant', turret: 'Turret', sell: 'Sell', repair: 'Repair', hold: 'Hold position', aggr: 'Aggressive', army: 'Select army', clear: 'Clear', rally: 'Rally point', box: 'Box select', sound: 'Sound', place: 'Place', cancel: 'Cancel', credits: 'Credits', enemy: 'Enemy', pw: 'Power', low: 'LOW', queue: 'Queue', sel: 'Selected', hintPlace: 'Tap the ground to position, then Place. ', hintSell: 'Tap a building to sell. ', hintRepair: 'Tap a damaged building to toggle repair. ', hintRally: 'Tap the ground to set the rally point. ', win: 'VICTORY: the enemy factory was destroyed', lose: 'DEFEAT: your factory was destroyed', info: 'Info' },
  hu: { refinery: 'Finomító', tUnits: 'Egységek', tBuild: 'Építés', tOrders: 'Parancsok', tMore: 'Egyebek', airfield: 'Repülőtér', gunship: 'Harci helikopter', striker: 'Csapásmérő', flak: 'Légvédelmi tank', save: 'Mentés', saved: 'Mentve', rifleman: 'Puskás', scout: 'Felderítő', artillery: 'Tüzérség', heavy: 'Nehéz harckocsi', techlab: 'Fejlesztőlabor', rocketeer: 'Rakétás', tank: 'Harckocsi', harvester: 'Ércszállító', barracks: 'Laktanya', power: 'Erőmű', turret: 'Lövegtorony', sell: 'Eladás', repair: 'Javítás', hold: 'Helyben marad', aggr: 'Támadó', army: 'Sereg kijelölése', clear: 'Törlés', rally: 'Gyülekezőhely', box: 'Dobozos kijelölés', sound: 'Hang', place: 'Lerak', cancel: 'Mégse', credits: 'Kredit', enemy: 'Ellenfél', pw: 'Áram', low: 'KEVÉS', queue: 'Sor', sel: 'Kijelölt', hintPlace: 'Koppints a földre a helyhez, majd Lerak. ', hintSell: 'Koppints egy épületre az eladáshoz. ', hintRepair: 'Koppints egy sérült épületre a javítás ki-be kapcsolásához. ', hintRally: 'Koppints a földre a gyülekezőhelyhez. ', win: 'GYŐZELEM: az ellenség gyára megsemmisült', lose: 'VERESÉG: a gyárad megsemmisült', info: 'Infó' },
};
let lang = localStorage.getItem('ironveil.lang') || ((navigator.language || 'en').toLowerCase().startsWith('hu') ? 'hu' : 'en');
const tr = (k) => STR[lang][k];
const btnDefs = [];
const REQ = { rifleman: [7], rocketeer: [7], tank: [4], scout: [4], artillery: [4, 14], heavy: [4, 14], harvester: [4], barracks: [6], power: [4], turret: [7], techlab: [7], airfield: [14], refinery: [6], gunship: [17], striker: [17], flak: [7] }; // required structure kind per button
function addBtn(key, cost, fn) { const b = document.createElement('button'); b.addEventListener('click', () => { audio.initAudio(); audio.click(); fn(); }); btns.appendChild(b); btnDefs.push({ b, key, cost }); }
function relabel() { for (const d of btnDefs) d.b.textContent = tr(d.key) + (d.cost ? ' ' + d.cost : ''); document.documentElement.lang = lang; }
addBtn('rifleman', 100, () => sim.sim_command_produce(cmdTick(), 0, 0));
addBtn('rocketeer', 200, () => sim.sim_command_produce(cmdTick(), 0, 1));
addBtn('tank', 700, () => sim.sim_command_produce(cmdTick(), 0, 2));
addBtn('scout', 250, () => sim.sim_command_produce(cmdTick(), 0, 11));
addBtn('artillery', 900, () => sim.sim_command_produce(cmdTick(), 0, 12));
addBtn('heavy', 1400, () => sim.sim_command_produce(cmdTick(), 0, 13));
addBtn('flak', 600, () => sim.sim_command_produce(cmdTick(), 0, 20));
addBtn('gunship', 1000, () => sim.sim_command_produce(cmdTick(), 0, 18));
addBtn('striker', 1200, () => sim.sim_command_produce(cmdTick(), 0, 19));
addBtn('harvester', 800, () => sim.sim_command_produce(cmdTick(), 0, 5));
addBtn('barracks', 500, () => startPlace(7));
addBtn('power', 600, () => startPlace(6));
addBtn('turret', 400, () => startPlace(8));
addBtn('techlab', 900, () => startPlace(14));
addBtn('airfield', 1200, () => startPlace(17));
addBtn('refinery', 1500, () => startPlace(3));
addBtn('sell', 0, () => { sellMode = !sellMode; repairMode = false; placing = null; });
addBtn('repair', 0, () => { repairMode = !repairMode; sellMode = false; placing = null; });
addBtn('army', 0, () => { selected.clear(); for (let i = 0; i < N; i++) if (meta[i * ST] === 0 && isArmy(i)) selected.add(i); });
addBtn('clear', 0, () => selected.clear());
addBtn('hold', 0, () => { for (const i of selected) sim.sim_command_stance(cmdTick(), i, 1); });
addBtn('aggr', 0, () => { for (const i of selected) sim.sim_command_stance(cmdTick(), i, 0); });
addBtn('rally', 0, () => { rallyMode = !rallyMode; sellMode = false; placing = null; });
addBtn('box', 0, () => { boxMode = !boxMode; boxBtnState(); });
const sndBtn = document.createElement('button'); sndBtn.addEventListener('click', () => { audio.initAudio(); audio.setMuted(!audio.isMuted()); sndBtn.style.opacity = audio.isMuted() ? 0.5 : 1; }); btns.appendChild(sndBtn);
function saveGame() { if (outcome || NET) return; matchStats.ticks = sim.sim_tick(); try { localStorage.setItem(SAVE_KEY, JSON.stringify({ v: 1, seed: SEED, diff: DIFF, tick: sim.sim_tick(), log: cmdLog, stats: matchStats, at: Date.now() })); return true; } catch (e) { return false; } }
const saveBtn = document.createElement('button'); saveBtn.addEventListener('click', () => { audio.initAudio(); audio.click(); saveBtn.textContent = (saveGame() ? '✓ ' : '✗ ') + tr('saved'); setTimeout(() => { saveBtn.textContent = tr('save'); }, 1200); }); btns.appendChild(saveBtn);
let boxMode = false;
function boxBtnState() { const d = btnDefs.find((x) => x.key === 'box'); d.b.style.background = boxMode ? '#8fd3c4' : ''; }
const langBtn = document.createElement('button'); langBtn.addEventListener('click', () => { lang = lang === 'hu' ? 'en' : 'hu'; localStorage.setItem('ironveil.lang', lang); relabel(); relabelConfirm(); langBtn.textContent = lang === 'hu' ? 'EN' : 'HU'; }); btns.appendChild(langBtn); langBtn.textContent = lang === 'hu' ? 'EN' : 'HU';
const infoBtn = document.createElement('button'); infoBtn.addEventListener('click', () => { hud.style.display = hud.style.display === 'block' ? 'none' : 'block'; }); btns.appendChild(infoBtn);
// Command bar tabs: Units / Build / Orders / More (keeps the bar small on an iPad)
const TAB_OF = { rifleman: 0, rocketeer: 0, tank: 0, scout: 0, artillery: 0, heavy: 0, flak: 0, gunship: 0, striker: 0, harvester: 0, barracks: 1, power: 1, turret: 1, techlab: 1, airfield: 1, refinery: 1, sell: 1, repair: 1, army: 2, clear: 2, hold: 2, aggr: 2, rally: 2, box: 2 };
const tabEls = [], tabKeys = ['tUnits', 'tBuild', 'tOrders', 'tMore'];
let curTab = 0;
const tabRow = document.createElement('div'); tabRow.style.cssText = 'display:flex;gap:6px;padding-right:44px';
const tabOf = new Map(); for (const d of btnDefs) tabOf.set(d.b, TAB_OF[d.key] ?? 3); for (const b of [sndBtn, saveBtn, langBtn, infoBtn]) tabOf.set(b, 3);
function showTab(n) { curTab = n; for (const [b, t] of tabOf) b.style.display = t === n ? '' : 'none'; tabEls.forEach((e, i) => { e.style.background = i === n ? '#8fd3c4' : '#ece8dc'; }); }
tabKeys.forEach((k, i) => { const e = document.createElement('button'); e.style.cssText = 'margin:0;padding:8px 12px;font-size:14px;border:0;border-radius:8px;color:#1c232b;touch-action:manipulation'; e.addEventListener('click', () => { audio.click(); showTab(i); }); tabRow.appendChild(e); tabEls.push(e); });
btns.parentNode.insertBefore(tabRow, btns);
const relabelTabs = () => tabKeys.forEach((k, i) => { tabEls[i].textContent = tr(k); });
const origRelabel = relabel;
// Placement (tap to move the ghost, confirm with the green button) and sell mode
const FOOT = { 3: 3, 6: 3, 7: 3, 8: 1, 9: 3, 10: 3, 14: 3, 16: 3, 17: 3 };
let placing = null, ghost = null, sellMode = false, rallyMode = false, repairMode = false;
const ghostMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0x55ff77, transparent: true, opacity: 0.45 }));
ghostMesh.visible = false; scene.add(ghostMesh);
const confirmBar = document.createElement('div'); confirmBar.style.cssText = 'display:none;gap:6px'; confirmBar.style.flexWrap = 'wrap';
btns.parentNode.insertBefore(confirmBar, btns);
const confirmDefs = [];
function addConfirm(key, fn) { const b = document.createElement('button'); confirmDefs.push({ b, key }); b.style.cssText = 'padding:12px 16px;font-size:16px;margin:0 6px 0 0'; b.addEventListener('click', fn); confirmBar.appendChild(b); return b; }
const okBtn = addConfirm('place', () => { if (placing !== null && ghost && sim.sim_can_place(0, placing, ghost[0], ghost[1])) { sim.sim_command_build(cmdTick(), 0, placing, ghost[0], ghost[1]); placing = null; ghost = null; ghostMesh.visible = false; confirmBar.style.display = 'none'; } });
addConfirm('cancel', () => { placing = null; ghost = null; ghostMesh.visible = false; confirmBar.style.display = 'none'; });
function relabelConfirm() { relabelTabs(); saveBtn.textContent = tr('save'); sndBtn.textContent = '🔊 ' + tr('sound'); for (const d of confirmDefs) d.b.textContent = tr(d.key); infoBtn.textContent = tr('info'); }
relabel(); relabelConfirm(); showTab(0);
function startPlace(kind) { placing = kind; sellMode = false; ghost = null; ghostMesh.visible = false; confirmBar.style.display = 'flex'; }
function setGhost(tx, ty) {
  ghost = [Math.round(tx), Math.round(ty)];
  const f = FOOT[placing], ok = sim.sim_can_place(0, placing, ghost[0], ghost[1]);
  ghostMesh.material.color.set(ok ? 0x55ff77 : 0xff5555);
  ghostMesh.scale.set(f, 2, f);
  ghostMesh.position.set(ghost[0] - OFF, Math.max(height(ghost[0], ghost[1]), 0) + 1, ghost[1] - OFF);
  ghostMesh.visible = true;
}
const pv = new THREE.Vector3();
function selectInBox(r) { // select own non-structure units whose screen position is inside the rectangle
  selected.clear();
  for (let i = 0; i < N; i++) {
    if (meta[i * ST] !== 0 || !meta[i * ST + 3] || IS_STRUCT(meta[i * ST + 1])) continue;
    pv.set(buf[i * 2] - OFF, Math.max(height(buf[i * 2], buf[i * 2 + 1]), 0) + 0.8, buf[i * 2 + 1] - OFF).project(cam);
    const sx = (pv.x * 0.5 + 0.5) * innerWidth, sy = (-pv.y * 0.5 + 0.5) * innerHeight;
    if (pv.z < 1 && sx >= r.x0 && sx <= r.x1 && sy >= r.y0 && sy <= r.y1) selected.add(i);
  }
}
// Order pings: a ring that shrinks and disappears
const PING_MAX = 16, pings = [];
const pingMesh = new THREE.InstancedMesh(new THREE.RingGeometry(0.6, 0.8, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xe8e2c8, side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthTest: false }), PING_MAX);
pingMesh.frustumCulled = false; pingMesh.renderOrder = 6; pingMesh.count = 0; scene.add(pingMesh);
function addPing(tx, ty) { pings.push({ x: tx, y: ty, t: 0 }); if (pings.length > PING_MAX) pings.shift(); }
function updatePings(dt) {
  const pd2 = new THREE.Object3D(); let n = 0;
  for (let i = pings.length - 1; i >= 0; i--) { pings[i].t += dt / 1000; if (pings[i].t > 0.7) pings.splice(i, 1); }
  for (const p of pings) { const k = 2.2 - 1.6 * (p.t / 0.7); pd2.position.set(p.x - OFF, Math.max(height(p.x, p.y), 0) + 0.15, p.y - OFF); pd2.scale.set(k, 1, k); pd2.updateMatrix(); pingMesh.setMatrixAt(n++, pd2.matrix); }
  pingMesh.count = n; pingMesh.instanceMatrix.needsUpdate = true;
}
function orderSelected(tx, ty) {
  addPing(tx, ty);
  let k = 0;
  for (const i of selected) {
    if (!meta[i * ST + 3]) { selected.delete(i); continue; }
    sim.sim_command_attack_move(cmdTick(), i, tx + ((k % 5) - 2) * 2, ty + (((k / 5) | 0) % 5 - 2) * 2); k++;
  }
}
const ray = new THREE.Raycaster();
function tapAt(clientX, clientY) {
  ray.setFromCamera(new THREE.Vector2((clientX / innerWidth) * 2 - 1, -(clientY / innerHeight) * 2 + 1), cam);
  const hit = ray.intersectObject(terrain)[0]; if (!hit) return;
  const tx = hit.point.x + OFF, ty = hit.point.z + OFF;
  if (nuke.onTap(tx, ty)) return; // strike targeting
  if (placing !== null) { setGhost(tx, ty); return; }
  if (rallyMode) { sim.sim_command_rally(cmdTick(), 0, Math.round(tx), Math.round(ty)); rallyMode = false; return; }
  if (repairMode) { // toggle repair on the nearest own structure
    let bi = -1, bd2 = 2.5;
    for (let i = 0; i < N; i++) { if (meta[i * ST] !== 0 || !meta[i * ST + 3] || !IS_STRUCT(meta[i * ST + 1])) continue; const d = Math.hypot(buf[i * 2] - tx, buf[i * 2 + 1] - ty); if (d < bd2) { bd2 = d; bi = i; } }
    if (bi >= 0) sim.sim_command_repair(cmdTick(), bi);
    return;
  }
  if (sellMode) { // sell the nearest own structure within 2.5 tiles
    let bi = -1, bd2 = 2.5;
    for (let i = 0; i < N; i++) { if (meta[i * ST] !== 0 || !meta[i * ST + 3] || !IS_STRUCT(meta[i * ST + 1])) continue; const d = Math.hypot(buf[i * 2] - tx, buf[i * 2 + 1] - ty); if (d < bd2) { bd2 = d; bi = i; } }
    if (bi >= 0) { sim.sim_command_sell(cmdTick(), bi); sellMode = false; }
    return;
  }
  let best = -1, bd = 2.5; // select own non-structure unit within 2.5 tiles of the tap
  for (let i = 0; i < N; i++) {
    if (meta[i * ST] !== 0 || !meta[i * ST + 3] || IS_STRUCT(meta[i * ST + 1])) continue;
    const d = Math.hypot(buf[i * 2] - tx, buf[i * 2 + 1] - ty); if (d < bd) { bd = d; best = i; }
  }
  if (best >= 0) { selected.has(best) ? selected.delete(best) : selected.add(best); }
  else if (selected.size) orderSelected(Math.round(tx), Math.round(ty));
}
// Projectiles come straight from the sim (bullets, shells, rockets): one small instanced mesh
const PCAP = 1024;
const pinst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.22, 0.22, 0.7), new THREE.MeshBasicMaterial(), PCAP);
pinst.frustumCulled = false; scene.add(pinst);
const PCOL = [new THREE.Color(0xfff3b0), new THREE.Color(0xffb347), new THREE.Color(0xff6a3d)];
const pd = new THREE.Object3D();
function drawProjectiles() {
  const n = Math.min(sim.sim_proj_count(), PCAP);
  const v = new Int32Array(sim.memory.buffer, sim.sim_proj(), n * 3);
  for (let k = 0; k < n; k++) {
    const x = v[k * 3] / 65536, z = v[k * 3 + 1] / 65536;
    pd.position.set(x - OFF, Math.max(height(x, z), 0) + 1.2, z - OFF);
    pd.rotation.y = 0; pd.updateMatrix(); pinst.setMatrixAt(k, pd.matrix); pinst.setColorAt(k, PCOL[v[k * 3 + 2]]);
  }
  pinst.count = n; pinst.instanceMatrix.needsUpdate = true; if (pinst.instanceColor) pinst.instanceColor.needsUpdate = true;
}
const flag = new THREE.Group();
flag.add(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.4, 6), new THREE.MeshStandardMaterial({ color: 0xdddddd })));
const cloth = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.55, 0.05), new THREE.MeshStandardMaterial({ color: TEAM_FLAG })); cloth.position.set(0.45, 1.9, 0); flag.add(cloth);
flag.visible = false; scene.add(flag);
function updateFlag() { const r = sim.sim_rally(0); if (r < 0) { flag.visible = false; return; } const x = Math.floor(r / 1000), y = r % 1000; flag.visible = true; flag.position.set(x - OFF, Math.max(height(x, y), 0) + 1.2, y - OFF); }
// Health bars (billboards facing the camera heading) for damaged or selected entities
const HB_CAP = 400;
const hbBack = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 0.3), new THREE.MeshBasicMaterial({ color: 0x1b1f23, depthTest: false, transparent: true, opacity: 0.8, side: THREE.DoubleSide }), HB_CAP);
const hbFill = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 0.2), new THREE.MeshBasicMaterial({ depthTest: false, side: THREE.DoubleSide }), HB_CAP);
for (const m of [hbBack, hbFill]) { m.frustumCulled = false; m.renderOrder = 7; m.count = 0; scene.add(m); }
const HB_OK = new THREE.Color(0x6fbf5a), HB_MID = new THREE.Color(0xe0a030), HB_LOW = new THREE.Color(0xd04a35);
const hbObj = new THREE.Object3D(), hbCol = new THREE.Color();
let hbN = 0;
function pushBar(x, y, z, w, pct) {
  if (hbN >= HB_CAP) return;
  hbObj.position.set(x, y, z); hbObj.rotation.set(0, yaw, 0); hbObj.scale.set(w, 1, 1); hbObj.updateMatrix(); hbBack.setMatrixAt(hbN, hbObj.matrix);
  const f = Math.max(pct, 1) / 100; hbObj.scale.set(w * f, 1, 1); hbObj.translateX(-w * (1 - f) / 2); hbObj.position.y += 0.001; hbObj.updateMatrix(); hbFill.setMatrixAt(hbN, hbObj.matrix);
  hbFill.setColorAt(hbN, pct > 60 ? HB_OK : pct > 30 ? HB_MID : HB_LOW); hbN++;
}
const BAR_H = [1.7, 1.9, 2.0, 3.6, 4.0, 2.2, 3.4, 3.6, 2.4, 4, 4, 1.5, 2.4, 2.4, 3.8];
// Sound effects from sim events (positional volume falls off with distance from the camera focus)
const matchStats = Object.assign({ ticks: 0, killed: 0, lost: 0, built: 0, earned: 0 }, SAVED && SAVED.stats);
let lastCredits = sim.sim_credits(0);
const fx = createFx(scene);
const ghosts = []; // collapsing wrecks: models that sink and tilt before disappearing
BAR_H[17] = 3; BAR_H[18] = 1.8; BAR_H[19] = 1.4; BAR_H[20] = 2;
const COLLAPSE = (k) => (IS_STRUCT(k) ? 1.8 : 0.9);
function deathFx(i) {
  const o = i * ST, kind = meta[o + 1], x = buf[i * 2], z = buf[i * 2 + 1];
  const seen = meta[o] === 0 || sim_fogAt(x, z) === 2;
  if (!seen) return;
  const gy = Math.max(height(x, z), 0);
  fx.explode(x - OFF, gy + AIR_ALT(kind), z - OFF, IS_STRUCT(kind) ? 2.4 : kind === 0 || kind === 1 ? 0.45 : 1);
  if (IS_STRUCT(kind) || [2, 5, 11, 12, 13, 20].includes(kind)) ghosts.push({ kind, team: meta[o], x, z, t: 0, tilt: (Math.random() - 0.5) * 0.5, yaw: heading[i], ruin: IS_STRUCT(kind) ? 6 : 0, smokeT: 0 });
}
function sim_fogAt(x, z) { return new Uint8Array(sim.memory.buffer, sim.sim_fog(0), MAP * MAP)[((z | 0) * MAP) + (x | 0)]; }
const wasAlive = new Uint8Array(CAP), lastHp = new Int16Array(CAP), prevCount = { n: N };
function sfxEvents() {
  const near = (i) => Math.max(0, 1 - Math.hypot(buf[i * 2] - target.x, buf[i * 2 + 1] - target.z) / (dist * 1.8 + 20));
  let hit = false;
  for (let i = 0; i < N; i++) {
    const o = i * ST, f = meta[o + 4];
    if (f >= 0) { const w = meta[o + 1] === 2 || meta[o + 1] === 8 ? 1 : meta[o + 1] === 1 ? 2 : 0; audio.shot(w, near(i)); }
    if (i < prevCount.n && wasAlive[i] && !meta[o + 3] && !IS_STRUCT(meta[o + 1])) { if (meta[o] === 1) matchStats.killed++; else matchStats.lost++; }
    if (i < prevCount.n && wasAlive[i] && !meta[o + 3]) deathFx(i);
    if (i < prevCount.n && wasAlive[i] && !meta[o + 3]) audio.boom(IS_STRUCT(meta[o + 1]) ? 2 : 0.6, near(i));
    if (meta[o] === 0 && IS_STRUCT(meta[o + 1]) && i < prevCount.n && meta[o + 2] < lastHp[i] - 1 && meta[o + 3]) hit = true;
    wasAlive[i] = meta[o + 3]; lastHp[i] = meta[o + 2];
  }
  if (hit) audio.alert();
  if (N > prevCount.n) { for (let i = prevCount.n; i < N; i++) if (meta[i * ST] === 0) { audio.chime(); if (IS_STRUCT(meta[i * ST + 1])) matchStats.built++; } }
  const cr = sim.sim_credits(0); if (cr > lastCredits) matchStats.earned += cr - lastCredits; lastCredits = cr;
  prevCount.n = N;
}
// Minimap (tap to move the camera)
const mm = document.getElementById('mm'), mmc = mm.getContext('2d');
const mmBase = document.createElement('canvas'); mmBase.width = mmBase.height = MAP;
{ const g = mmBase.getContext('2d'), im = g.createImageData(MAP, MAP);
  for (let i = 0; i < MAP * MAP; i++) { const r = baseColors0[i * 3], gg = baseColors0[i * 3 + 1], b = baseColors0[i * 3 + 2]; im.data.set([r * 255, gg * 255, b * 255, 255], i * 4); }
  g.putImageData(im, 0, 0); }
const mmFog = document.createElement('canvas'); mmFog.width = mmFog.height = MAP;
const fogData = new ImageData(MAP, MAP);
function fogImg(f) { for (let i = 0; i < MAP * MAP; i++) { fogData.data[i * 4 + 3] = f[i] === 2 ? 0 : f[i] === 1 ? 110 : 235; } return fogData; }
function drawMinimap() {
  const k = mm.width / MAP; mmc.drawImage(mmBase, 0, 0, mm.width, mm.height);
  const fogMM = new Uint8Array(sim.memory.buffer, sim.sim_fog(0), MAP * MAP);
  mmFog.getContext('2d').putImageData(fogImg(fogMM), 0, 0); mmc.drawImage(mmFog, 0, 0, mm.width, mm.height);
  for (let i = 0; i < N; i++) {
    if (!meta[i * ST + 3]) continue;
    if (meta[i * ST] === 1 && fogMM[((buf[i * 2 + 1] | 0) * MAP) + (buf[i * 2] | 0)] !== 2) continue;
    mmc.fillStyle = meta[i * ST] === 0 ? '#d9822b' : '#3f9a98';
    const big = IS_STRUCT(meta[i * ST + 1]); const sz = big ? 5 : 2.5;
    mmc.fillRect(buf[i * 2] * k - sz / 2, buf[i * 2 + 1] * k - sz / 2, sz, sz);
  }
  mmc.strokeStyle = '#fff'; mmc.lineWidth = 1.5; const vw = dist * 0.9 * k; mmc.strokeRect(target.x * k - vw / 2, target.z * k - vw / 2, vw, vw);
  nuke.drawMinimap(mmc, k);
}
mm.addEventListener('pointerdown', (e) => { const r = mm.getBoundingClientRect(); target.x = (e.clientX - r.left) / r.width * MAP; target.z = (e.clientY - r.top) / r.height * MAP; e.stopPropagation(); });
// Ore + fog overlay on terrain vertex colours (refreshed twice a second)
const oreColor = new THREE.Color(0xe0b13a);
function refreshOre() { // terrain colours = base + ore tint, darkened by fog of war (0 unexplored, 1 explored, 2 visible)
  const ore = new Int32Array(sim.memory.buffer, sim.sim_ore(), MAP * MAP);
  const fog = new Uint8Array(sim.memory.buffer, sim.sim_fog(0), MAP * MAP);
  for (let i = 0; i < MAP * MAP; i++) {
    const k = ore[i] > 0 && fog[i] > 0 ? Math.min(0.35 + ore[i] / 1200, 0.85) : 0;
    const f = fog[i] === 2 ? 1 : fog[i] === 1 ? 0.55 : 0.14;
    colors[i * 3] = (baseColors[i * 3] + (oreColor.r - baseColors[i * 3]) * k) * f;
    colors[i * 3 + 1] = (baseColors[i * 3 + 1] + (oreColor.g - baseColors[i * 3 + 1]) * k) * f;
    colors[i * 3 + 2] = (baseColors[i * 3 + 2] + (oreColor.b - baseColors[i * 3 + 2]) * k) * f;
  }
  geo.attributes.color.needsUpdate = true;
}
refreshOre();
let outcome = '';

// ---- RTS camera: mouse (left-drag pan, right-drag rotate, wheel zoom) and touch (1-finger pan, 2-finger pinch/rotate) ----
const cam = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 1, 900);
const target = new THREE.Vector3(48, 0, 130); // in tile coords
let yaw = 0.6, pitch = 0.95, dist = 60;
for (let i = 0; i < N; i++) if (meta[i * ST] === 0 && meta[i * ST + 1] === 4) { target.x = buf[i * 2]; target.z = buf[i * 2 + 1]; break; } // start on the player's factory
function updateCam() {
  target.x = Math.min(Math.max(target.x, 0), MAP); target.z = Math.min(Math.max(target.z, 0), MAP);
  target.y = Math.max(height(target.x, target.z), 0);
  dist = Math.min(Math.max(dist, 25), 260);
  pitch = Math.min(Math.max(pitch, 0.35), 1.35);
  const off = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(dist);
  cam.position.set(target.x - OFF + off.x, target.y + off.y, target.z - OFF + off.z);
  cam.lookAt(target.x - OFF, target.y, target.z - OFF);
}
function pan(dx, dy) {
  const k = dist * 0.0016;
  target.x += (-Math.cos(yaw) * dx + Math.sin(yaw) * dy) * k;
  target.z += (Math.sin(yaw) * dx + Math.cos(yaw) * dy) * k;
}
const ptrs = new Map();
let lastPinch = null, lastAngle = null;
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
let downInfo = null, boxRect = null;
const boxEl = document.createElement('div'); boxEl.style.cssText = 'position:fixed;border:2px solid #f4f1de;background:#f4f1de22;display:none;pointer-events:none'; document.body.appendChild(boxEl);
canvas.addEventListener('pointerdown', (e) => { audio.initAudio(); canvas.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, btn: e.button }); downInfo = ptrs.size === 1 ? { x: e.clientX, y: e.clientY, t: performance.now(), btn: e.button } : null; });
canvas.addEventListener('pointerup', (e) => {
  if (boxRect) { if (boxRect.x1 - boxRect.x0 > 8 || boxRect.y1 - boxRect.y0 > 8) selectInBox(boxRect); boxRect = null; boxEl.style.display = 'none'; downInfo = null; ptrs.delete(e.pointerId); return; }
  if (downInfo && ptrs.size === 1 && downInfo.btn === 0 && Math.hypot(e.clientX - downInfo.x, e.clientY - downInfo.y) < 8 && performance.now() - downInfo.t < 400) tapAt(e.clientX, e.clientY);
  downInfo = null; ptrs.delete(e.pointerId); lastPinch = lastAngle = null;
});
canvas.addEventListener('pointercancel', (e) => { ptrs.delete(e.pointerId); lastPinch = lastAngle = null; });
canvas.addEventListener('pointermove', (e) => {
  const p = ptrs.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  if (ptrs.size === 1 && downInfo && (boxMode || e.ctrlKey) && p.btn !== 2) {
    boxRect = { x0: Math.min(downInfo.x, e.clientX), y0: Math.min(downInfo.y, e.clientY), x1: Math.max(downInfo.x, e.clientX), y1: Math.max(downInfo.y, e.clientY) };
    Object.assign(boxEl.style, { display: 'block', left: boxRect.x0 + 'px', top: boxRect.y0 + 'px', width: boxRect.x1 - boxRect.x0 + 'px', height: boxRect.y1 - boxRect.y0 + 'px' });
  } else if (ptrs.size === 1) {
    if (p.btn === 2 || e.shiftKey) { yaw -= dx * 0.006; pitch += dy * 0.004; } else pan(dx, dy);
  }
  p.x = e.clientX; p.y = e.clientY;
  if (ptrs.size === 2) {
    const [a, b] = [...ptrs.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y), ang = Math.atan2(b.y - a.y, b.x - a.x);
    if (lastPinch) { dist *= lastPinch / d; yaw -= ang - lastAngle; }
    lastPinch = d; lastAngle = ang;
  }
});
canvas.addEventListener('wheel', (e) => { e.preventDefault(); dist *= Math.exp(e.deltaY * 0.001); }, { passive: false });
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); });
say('Drag: pan. Right-drag or shift-drag: rotate. Wheel / pinch: zoom. Tap a unit to select, tap ground to attack-move. Buttons build units.');
// Strategic strike: visuals, warnings, launch controls (all state comes from the sim). Debug: ?nuke adds a test button, ?nuke=now fires at once.
const nuke = await createNuke({ renderer, scene, cam, sim, height, OFF, MAP, sunDir: sun.position, lang: () => lang, target, cmdTick, startPlace,
  bar: document.getElementById('bar'), ents: { count: () => N, meta, buf, ST },
  setView: (x, z, d, p) => { target.x = x; target.z = z; dist = d; pitch = p; } });
say('Strike effects quality: ' + nuke.quality.tier + ' (?q=low|med|high)');

let frames = 0, last = performance.now(), start = last, oreT = 0, mmT = 0;
renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min(now - lastT, 250);
  simAcc += dt; lastT = now;
  while (simAcc >= TICK_MS) { prev.set(buf.subarray(0, N * 2)); if (sim.sim_step(1) === 0) { simAcc = 0; break; } // 0: online, waiting for the opponent's commands
    readState(); sfxEvents(); simAcc -= TICK_MS; if (sim.sim_tick() % 150 === 0) saveGame(); }
  const a = simAcc / TICK_MS;
  const fogNow = new Uint8Array(sim.memory.buffer, sim.sim_fog(0), MAP * MAP);
  const factories = [0, 0];
  const cnt = [new Int32Array(KIND_COUNT), new Int32Array(KIND_COUNT)];
  let rings = 0; hbN = 0;
  for (let i = 0; i < N; i++) {
    const team = meta[i * ST], kind = meta[i * ST + 1], ok = meta[i * ST + 3];
    if (!ok) continue;
    if (kind === 4 && meta[i * ST + 6] === 100) factories[team]++;
    if (team === 1 && fogNow[((buf[i * 2 + 1] | 0) * MAP) + (buf[i * 2] | 0)] !== 2) continue; // enemies only drawn while visible
    const x = prev[i * 2] + (buf[i * 2] - prev[i * 2]) * a, z = prev[i * 2 + 1] + (buf[i * 2 + 1] - prev[i * 2 + 1]) * a;
    const dx = buf[i * 2] - prev[i * 2], dz = buf[i * 2 + 1] - prev[i * 2 + 1];
    if (dx || dz) heading[i] = Math.atan2(dx, dz);
    const bp = meta[i * ST + 6] / 100; // construction progress for structures
    const gy = Math.max(height(x, z), 0);
    dummy.scale.set(1, IS_STRUCT(kind) ? 0.2 + 0.8 * bp : 1, 1);
    dummy.position.set(x - OFF, gy + AIR_ALT(kind), z - OFF);
    dummy.rotation.y = IS_STRUCT(kind) ? 0 : heading[i];
    dummy.updateMatrix();
    const m = bucket[team][kind], c = cnt[team][kind]++;
    if (c < KCAP[kind]) m.setMatrixAt(c, dummy.matrix);
    if ((selected.has(i) || meta[i * ST + 2] < 100) && meta[i * ST + 6] === 100) pushBar(x - OFF, gy + AIR_ALT(kind) + (BAR_H[kind] ?? 3), z - OFF, IS_STRUCT(kind) ? 2.6 : 1.3, meta[i * ST + 2]);
    if (selected.has(i) && rings < 300) {
      const r = IS_STRUCT(kind) ? 2.2 : kind === 2 || kind === 5 ? 1.5 : 0.8;
      dummy.scale.set(r, 1, r); dummy.position.y = gy + 0.08; dummy.rotation.y = 0; dummy.updateMatrix(); ring.setMatrixAt(rings++, dummy.matrix);
    }
  }
  for (let gi = ghosts.length - 1; gi >= 0; gi--) {
    const g = ghosts[gi]; g.t += dt / 1000; const dur = COLLAPSE(g.kind);
    if (g.t < dur) {
      const k = g.t / dur, gy = Math.max(height(g.x, g.z), 0);
      dummy.scale.set(1 + 0.15 * k, Math.max(1 - 0.85 * k, 0.05), 1 + 0.15 * k); dummy.position.set(g.x - OFF, gy - (IS_STRUCT(g.kind) ? 1.2 : 0.3) * k, g.z - OFF);
      dummy.rotation.set(g.tilt * k, g.yaw, g.tilt * 0.6 * k); dummy.updateMatrix();
      const m = bucket[g.team][g.kind], c = cnt[g.team][g.kind]++; if (c < KCAP[g.kind]) m.setMatrixAt(c, dummy.matrix);
      dummy.rotation.set(0, 0, 0);
      if (IS_STRUCT(g.kind) && Math.random() < 0.5) fx.explode(g.x - OFF + (Math.random() - 0.5) * 2, gy + 0.5 + Math.random() * 1.5, g.z - OFF + (Math.random() - 0.5) * 2, 0.6);
    } else if (g.ruin > 0 && g.t < dur + g.ruin) {
      g.smokeT += dt / 1000; if (g.smokeT > 0.2) { g.smokeT = 0; fx.smoke(g.x - OFF, Math.max(height(g.x, g.z), 0) + 0.3, g.z - OFF, 1.5); }
    } else ghosts.splice(gi, 1);
  }
  fx.update(Math.min(dt, 100) / 1000, (x, z) => Math.max(height(x + OFF, z + OFF), 0));
  for (let t = 0; t < 2; t++) for (let k = 0; k < KIND_COUNT; k++) { const m = bucket[t][k]; m.count = Math.min(cnt[t][k], KCAP[k]); m.instanceMatrix.needsUpdate = true; }
  ring.count = rings; ring.instanceMatrix.needsUpdate = true;
  hbBack.count = hbFill.count = hbN; hbBack.instanceMatrix.needsUpdate = true; hbFill.instanceMatrix.needsUpdate = true; if (hbFill.instanceColor) hbFill.instanceColor.needsUpdate = true;
  updatePings(dt);
  if (!outcome && sim.sim_tick() > 30) { if (!factories[1]) outcome = 'win'; else if (!factories[0]) outcome = 'lose'; if (outcome) { localStorage.removeItem(SAVE_KEY); matchStats.ticks = sim.sim_tick(); setTimeout(() => (NET ? NET.end(outcome === 'win') : showSummary(outcome === 'win', matchStats, SEED, DIFF)), 1800); } }
  for (const d of btnDefs) { if (!(d.key in REQ)) continue; const locked = !REQ[d.key].every((k) => sim.sim_has_structure(0, k)); d.b.style.opacity = locked ? 0.4 : (d.cost > sim.sim_credits(0) ? 0.7 : 1); }
  const pw = sim.sim_power(0), gen = Math.floor(pw / 10000), use = pw % 10000;
  const q = sim.sim_queue(0);
  stats.textContent = `${tr('credits')} ${sim.sim_credits(0)}   ${tr('enemy')} ${sim.sim_credits(1)}   ${tr('pw')} ${use}/${gen}${use > gen ? ' ' + tr('low') : ''}\n${placing !== null ? tr('hintPlace') : ''}${sellMode ? tr('hintSell') : ''}${rallyMode ? tr('hintRally') : ''}${repairMode ? tr('hintRepair') : ''}${tr('queue')} ${Math.floor(q / 1000)}${q ? ' (' + (q % 1000) + '%)' : ''}   ${tr('sel')} ${selected.size}\n${outcome ? tr(outcome) : ''}`;
  drawProjectiles();
  updateFlag();
  if (now - oreT > 500) { refreshOre(); oreT = now; }
  if (now - mmT > 250) { drawMinimap(); mmT = now; }
  updateCam();
  nuke.render(sim.sim_tick() - 1 + a, now); // renders the scene (bloom and camera shake while a strike plays)
  frames++;
  if (now - last >= 5000) {
    fpsLines.push(`t=${Math.round((now - start) / 1000)}s fps=${((frames * 1000) / (now - last)).toFixed(1)} tick ${sim.sim_tick()} entities ${N}`);
    if (fpsLines.length > 6) fpsLines.shift();
    render(); frames = 0; last = now;
  }
});
