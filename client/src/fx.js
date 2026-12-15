// Small CPU particle system for explosions, smoke and debris (render only, never feeds back into the sim).
import * as THREE from 'three/webgpu';

const CAP = 700;
export function createFx(scene) {
  const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.5, 0), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, depthWrite: false }), CAP);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3), 3);
  mesh.frustumCulled = false; mesh.count = 0; mesh.renderOrder = 3; scene.add(mesh);
  const P = []; // live particles
  let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const obj = new THREE.Object3D(), col = new THREE.Color();
  const FIRE0 = new THREE.Color(0xffd27a), FIRE1 = new THREE.Color(0xc2491d), SMOKE0 = new THREE.Color(0x5a5550), SMOKE1 = new THREE.Color(0x24262a), DEBRIS = new THREE.Color(0x3b362f);
  function add(p) { if (P.length < CAP) P.push(p); }
  return {
    // size: ~0.5 small unit, 1 vehicle, 2.5 building
    explode(x, y, z, size = 1) {
      const nf = Math.round(6 + size * 6), ns = Math.round(4 + size * 5), nd = Math.round(3 + size * 4);
      for (let i = 0; i < nf; i++) add({ x, y: y + 0.3, z, vx: (rnd() - 0.5) * 2.5 * size, vy: 1 + rnd() * 2.5 * size, vz: (rnd() - 0.5) * 2.5 * size, g: -1.5, life: 0, max: 0.5 + rnd() * 0.5, s0: 0.5 * size, s1: 1.6 * size, c0: FIRE0, c1: FIRE1 });
      for (let i = 0; i < ns; i++) add({ x, y: y + 0.5, z, vx: (rnd() - 0.5) * 1.4 * size, vy: 0.8 + rnd() * 1.6, vz: (rnd() - 0.5) * 1.4 * size, g: 0.2, life: 0, max: 1.4 + rnd() * 1.4, s0: 0.6 * size, s1: 1.6 * size, c0: SMOKE0, c1: SMOKE1 });
      for (let i = 0; i < nd; i++) add({ x, y: y + 0.5, z, vx: (rnd() - 0.5) * 6 * size, vy: 3 + rnd() * 4 * size, vz: (rnd() - 0.5) * 6 * size, g: -14, life: 0, max: 0.8 + rnd() * 0.5, s0: 0.22 + rnd() * 0.2, s1: 0.1, c0: DEBRIS, c1: DEBRIS, ground: true });
    },
    // lingering smoke for a burning ruin
    smoke(x, y, z, size = 1) { add({ x: x + (rnd() - 0.5) * size, y, z: z + (rnd() - 0.5) * size, vx: (rnd() - 0.5) * 0.3, vy: 1 + rnd(), vz: (rnd() - 0.5) * 0.3, g: 0.1, life: 0, max: 2 + rnd() * 1.5, s0: 0.5 * size, s1: 2 * size, c0: SMOKE0, c1: SMOKE1 }); },
    update(dt, groundY) {
      let n = 0;
      for (let i = P.length - 1; i >= 0; i--) {
        const p = P[i]; p.life += dt; if (p.life >= p.max) { P.splice(i, 1); continue; }
        p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        if (p.ground) { const gy = groundY(p.x, p.z); if (p.y < gy) { p.y = gy; p.vy = 0; p.vx *= 0.8; p.vz *= 0.8; } }
      }
      for (const p of P) {
        const k = p.life / p.max, s = p.s0 + (p.s1 - p.s0) * k;
        obj.position.set(p.x, p.y, p.z); obj.scale.setScalar(Math.max(s, 0.02)); obj.updateMatrix(); mesh.setMatrixAt(n, obj.matrix);
        col.copy(p.c0).lerp(p.c1, k); mesh.setColorAt(n, col); n++;
      }
      mesh.count = n; mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    },
  };
}
