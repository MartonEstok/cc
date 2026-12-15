import * as THREE from 'three/webgpu';
import { determinismCheck, loadSim } from './sim.js';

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

const renderer = new THREE.WebGPURenderer({ canvas, antialias: true });
await renderer.init();
say('Renderer backend: ' + (renderer.backend?.isWebGPUBackend ? 'WebGPU' : 'WebGL2 fallback'));
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;

// ---- Terrain comes from the simulation (single source of truth); the renderer only colours it ----
const MAP = 256;
const OFF = (MAP - 1) / 2; // tile (x, y) maps to world (x - OFF, y - OFF)
const sim = await loadSim(WASM);
sim.sim_init_battle(1234, 0, 150);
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

// ---- Two armies driven by the Wasm simulation (amber west vs teal east) ----
const N = sim.sim_count();
const buf = new Float32Array(N * 2), prev = new Float32Array(N * 2);
sim.positions(buf); prev.set(buf);
const meta = new Int32Array(N * 5);
function readMeta() { meta.set(new Int32Array(sim.memory.buffer, sim.sim_meta(), N * 5)); }
readMeta();
const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.35 }), N);
inst.castShadow = true; inst.frustumCulled = false;
const TEAM = [new THREE.Color(0xd9822b), new THREE.Color(0x3f9a98)];
const KIND_SCALE = [[0.9, 1.4, 0.9], [1.0, 1.5, 1.0], [2.0, 1.1, 3.2]]; // rifleman, rocketeer, tank
for (let i = 0; i < N; i++) inst.setColorAt(i, TEAM[meta[i * 5]]);
scene.add(inst);
const dummy = new THREE.Object3D();
const TICK_MS = 1000 / 15;
let simAcc = 0, lastT = performance.now();
function order() { // both armies attack-move towards the other side
  const t = sim.sim_tick() + 1;
  for (let i = 0; i < N; i++) sim.sim_command_attack_move(t, i, meta[i * 5] === 0 ? 200 : 55, 88 + (i % 24) * 3);
}
order();
addEventListener('keydown', (e) => { if (e.key === ' ') order(); });
// Tracers: short-lived lines for shots fired (render only)
const MAXT = 400;
const tpos = new Float32Array(MAXT * 6), tlife = new Float32Array(MAXT);
const tgeo = new THREE.BufferGeometry();
tgeo.setAttribute('position', new THREE.BufferAttribute(tpos, 3));
const tracers = new THREE.LineSegments(tgeo, new THREE.LineBasicMaterial({ color: 0xffe9a8 }));
tracers.frustumCulled = false; scene.add(tracers);
let tnext = 0;
const wp = (i, y) => [buf[i * 2] - OFF, Math.max(height(buf[i * 2], buf[i * 2 + 1]), 0) + y, buf[i * 2 + 1] - OFF];
function addTracers() {
  for (let i = 0; i < N; i++) {
    const t = meta[i * 5 + 4];
    if (t < 0) continue;
    const a = wp(i, 1), b = wp(t, 0.8), k = tnext++ % MAXT;
    tpos.set([...a, ...b], k * 6); tlife[k] = 0.12;
  }
}
let kills = [0, 0];

// ---- RTS camera: mouse (left-drag pan, right-drag rotate, wheel zoom) and touch (1-finger pan, 2-finger pinch/rotate) ----
const cam = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 1, 900);
const target = new THREE.Vector3(MAP / 2, 0, MAP / 2); // in tile coords
let yaw = 0.6, pitch = 0.95, dist = 120;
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
canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, btn: e.button }); });
canvas.addEventListener('pointerup', (e) => { ptrs.delete(e.pointerId); lastPinch = lastAngle = null; });
canvas.addEventListener('pointercancel', (e) => { ptrs.delete(e.pointerId); lastPinch = lastAngle = null; });
canvas.addEventListener('pointermove', (e) => {
  const p = ptrs.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  if (ptrs.size === 1) {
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
say('Drag: pan. Right-drag or shift-drag: rotate. Wheel / pinch: zoom. Space: re-issue attack orders.');

let frames = 0, last = performance.now(), start = last;
renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min(now - lastT, 250);
  simAcc += dt; lastT = now;
  while (simAcc >= TICK_MS) { prev.set(buf); sim.sim_step(1); sim.positions(buf); readMeta(); addTracers(); simAcc -= TICK_MS; }
  const a = simAcc / TICK_MS;
  let alive = [0, 0];
  for (let i = 0; i < N; i++) {
    const team = meta[i * 5], kind = meta[i * 5 + 1], ok = meta[i * 5 + 3];
    if (!ok) { dummy.scale.set(0, 0, 0); dummy.updateMatrix(); inst.setMatrixAt(i, dummy.matrix); continue; }
    alive[team]++;
    const x = prev[i * 2] + (buf[i * 2] - prev[i * 2]) * a, z = prev[i * 2 + 1] + (buf[i * 2 + 1] - prev[i * 2 + 1]) * a;
    const dx = buf[i * 2] - prev[i * 2], dz = buf[i * 2 + 1] - prev[i * 2 + 1];
    const sc = KIND_SCALE[kind];
    dummy.scale.set(sc[0], sc[1], sc[2]);
    dummy.position.set(x - OFF, Math.max(height(x, z), 0) + sc[1] / 2, z - OFF);
    if (dx || dz) dummy.rotation.y = Math.atan2(dx, dz);
    dummy.updateMatrix(); inst.setMatrixAt(i, dummy.matrix);
  }
  inst.instanceMatrix.needsUpdate = true;
  kills = alive;
  for (let k = 0; k < MAXT; k++) { if (tlife[k] > 0) { tlife[k] -= dt / 1000; if (tlife[k] <= 0) tpos.fill(0, k * 6, k * 6 + 6); } }
  tgeo.attributes.position.needsUpdate = true;
  updateCam();
  renderer.render(scene, cam);
  frames++;
  if (now - last >= 5000) {
    fpsLines.push(`t=${Math.round((now - start) / 1000)}s fps=${((frames * 1000) / (now - last)).toFixed(1)} tick ${sim.sim_tick()} alive amber ${kills[0]} / teal ${kills[1]}`);
    if (fpsLines.length > 24) fpsLines.shift();
    render(); frames = 0; last = now;
  }
});
