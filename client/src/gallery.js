// Dev page: every procedural model for both factions in a grid (rows: faction, columns: kind id).
import * as THREE from 'three/webgpu';
import { GEO, MATERIAL, KIND_COUNT } from './models.js';
const renderer = new THREE.WebGPURenderer({ canvas: document.getElementById('c'), antialias: true });
await renderer.init(); renderer.setSize(innerWidth, innerHeight);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x3a444d);
scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.4));
const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(20, 40, 25); scene.add(sun);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 40), new THREE.MeshStandardMaterial({ color: 0x59634f })); floor.rotation.x = -Math.PI / 2; scene.add(floor);
const cols = 7, rows = 3;
for (let f = 0; f < 2; f++) for (let k = 0; k < KIND_COUNT; k++) {
  const m = new THREE.Mesh(GEO[f][k], MATERIAL()); const c = k % cols, r = Math.floor(k / cols);
  m.position.set((c - (cols - 1) / 2) * 5, 0, (f * 3 + r - 2.5) * 6.5); m.rotation.y = 0.6; scene.add(m);
}
const cam = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 1, 300); cam.position.set(0, 40, 46); cam.lookAt(0, 0, 0);
renderer.setAnimationLoop(() => renderer.render(scene, cam));
