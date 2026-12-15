import * as THREE from 'three/webgpu';
import { determinismCheck } from './sim.js';

const hud = document.getElementById('hud');
const log = [];
const say = (t) => { log.push(t); hud.textContent = log.join('\n'); };
const canvas = document.getElementById('c');

say('Ironveil M0 device check');
say('UA: ' + navigator.userAgent);
say('navigator.gpu: ' + (navigator.gpu ? 'yes' : 'NO (WebGL2 fallback)'));

// 1) Determinism: Wasm hash must equal the native Rust golden hash on every browser.
try {
  const r = await determinismCheck(import.meta.env.BASE_URL + 'sim.wasm');
  say(`Determinism: ${r.ok ? 'PASS' : 'FAIL'} hash=${r.hash}`);
} catch (e) { say('Determinism check error: ' + e.message); }

// 2) Renderer + stress scene (instanced boxes, moving), logs fps over time for thermal throttling.
const renderer = new THREE.WebGPURenderer({ canvas, antialias: true });
await renderer.init();
const backend = renderer.backend?.isWebGPUBackend ? 'WebGPU' : 'WebGL2 fallback';
say('Renderer backend: ' + backend);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x20252b);
const cam = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 500);
cam.position.set(0, 60, 80); cam.lookAt(0, 0, 0);
scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.2));
const sun = new THREE.DirectionalLight(0xffffff, 2.5);
sun.position.set(40, 80, 30); scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: 0x4a5a3c, roughness: 1 }));
ground.rotation.x = -Math.PI / 2; scene.add(ground);

const N = 2000;
const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.2, 0.8, 2), new THREE.MeshStandardMaterial({ color: 0xb9b2a2, roughness: 0.6, metalness: 0.3 }), N);
scene.add(inst);
const m = new THREE.Object3D();
function frame(t) {
  for (let i = 0; i < N; i++) {
    const a = i * 0.37 + t * 0.0004 * (1 + (i % 5) * 0.1);
    const r = 5 + (i % 90) * 0.9;
    m.position.set(Math.cos(a) * r, 0.5, Math.sin(a) * r);
    m.rotation.y = -a;
    m.updateMatrix();
    inst.setMatrixAt(i, m.matrix);
  }
  inst.instanceMatrix.needsUpdate = true;
}

let frames = 0, last = performance.now(), start = last, minute = 0;
renderer.setAnimationLoop((t) => {
  frame(t);
  renderer.render(scene, cam);
  frames++;
  const now = performance.now();
  if (now - last >= 5000) {
    const fps = (frames * 1000) / (now - last);
    const mins = Math.floor((now - start) / 60000);
    if (mins !== minute || frames) {
      say(`t=${Math.round((now - start) / 1000)}s fps=${fps.toFixed(1)} (${N} instances)`);
      if (log.length > 40) log.splice(6, 1);
    }
    minute = mins; frames = 0; last = now;
  }
});
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); });
say('Leave this running 10 minutes: if fps drops over time the iPad is throttling.');
