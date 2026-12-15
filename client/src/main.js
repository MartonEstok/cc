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

// ---- Procedural terrain (render-only; floats are fine here) ----
const MAP = 256; // sim map is 256x256 tiles
function hash2(x, y) { let h = (x * 374761393 + y * 668265263) ^ 0x5bd1e995; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function height(x, y) {
  let h = 0, amp = 1, f = 0.012, tot = 0;
  for (let o = 0; o < 5; o++) { h += vnoise(x * f + 17, y * f + 91) * amp; tot += amp; amp *= 0.5; f *= 2; }
  return Math.pow(h / tot, 1.6) * 28 - 4;
}
const SEG = 255;
const geo = new THREE.PlaneGeometry(MAP, MAP, SEG, SEG);
geo.rotateX(-Math.PI / 2);
const pos = geo.attributes.position;
const colors = new Float32Array(pos.count * 3);
const c = new THREE.Color();
for (let i = 0; i < pos.count; i++) {
  const x = pos.getX(i) + MAP / 2, z = pos.getZ(i) + MAP / 2;
  const h = height(x, z);
  pos.setY(i, h);
  const n = vnoise(x * 0.3, z * 0.3) * 0.12;
  if (h < 0) c.setRGB(0.10, 0.22, 0.30);
  else if (h < 0.8) c.setRGB(0.55 + n, 0.50 + n, 0.36);        // shore sand
  else if (h < 9) c.setRGB(0.26 + n, 0.38 + n, 0.20);          // grass
  else if (h < 16) c.setRGB(0.36 + n, 0.33 + n, 0.28);         // rock
  else c.setRGB(0.80, 0.80, 0.82);                              // snow caps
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

// ---- Units driven by the Wasm simulation ----
const N = 500;
const sim = await loadSim(WASM);
sim.sim_init(1234, 0, N);
const buf = new Float32Array(N * 2), prev = new Float32Array(N * 2);
sim.positions(buf); prev.set(buf);
const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.4, 0.9, 2.2), new THREE.MeshStandardMaterial({ color: 0xc9c2b0, roughness: 0.5, metalness: 0.35 }), N);
inst.castShadow = true; inst.frustumCulled = false;
scene.add(inst);
const dummy = new THREE.Object3D();
const TICK_MS = 1000 / 15;
let simAcc = 0, lastT = performance.now();
function order() { // order every unit to a random point; commands are scheduled for the next tick
  const t = sim.sim_tick() + 1;
  for (let i = 0; i < N; i++) sim.sim_command_move(t, i, Math.floor(Math.random() * 250 + 3) << 16, Math.floor(Math.random() * 250 + 3) << 16);
}
order(); setInterval(order, 20000);
addEventListener('keydown', (e) => { if (e.key === ' ') order(); });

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
  cam.position.set(target.x - MAP / 2 + off.x, target.y + off.y, target.z - MAP / 2 + off.z);
  cam.lookAt(target.x - MAP / 2, target.y, target.z - MAP / 2);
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
say('Drag: pan. Right-drag or shift-drag: rotate. Wheel / pinch: zoom. Space: new orders.');

let frames = 0, last = performance.now(), start = last;
renderer.setAnimationLoop(() => {
  const now = performance.now();
  simAcc += Math.min(now - lastT, 250); lastT = now;
  while (simAcc >= TICK_MS) { prev.set(buf); sim.sim_step(1); sim.positions(buf); simAcc -= TICK_MS; }
  const a = simAcc / TICK_MS;
  for (let i = 0; i < N; i++) {
    const x = prev[i * 2] + (buf[i * 2] - prev[i * 2]) * a, z = prev[i * 2 + 1] + (buf[i * 2 + 1] - prev[i * 2 + 1]) * a;
    const dx = buf[i * 2] - prev[i * 2], dz = buf[i * 2 + 1] - prev[i * 2 + 1];
    dummy.position.set(x - MAP / 2, Math.max(height(x, z), 0) + 0.5, z - MAP / 2);
    if (dx || dz) dummy.rotation.y = Math.atan2(dx, dz);
    dummy.updateMatrix(); inst.setMatrixAt(i, dummy.matrix);
  }
  inst.instanceMatrix.needsUpdate = true;
  updateCam();
  renderer.render(scene, cam);
  frames++;
  if (now - last >= 5000) {
    fpsLines.push(`t=${Math.round((now - start) / 1000)}s fps=${((frames * 1000) / (now - last)).toFixed(1)} (${N} sim units, tick ${sim.sim_tick()})`);
    if (fpsLines.length > 24) fpsLines.shift();
    render(); frames = 0; last = now;
  }
});
