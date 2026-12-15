// CPU-fed instanced billboard particles: one draw call per system.
// The effect code writes every particle each frame as a pure function of time, so the system keeps no state
// between frames; smoke systems are depth-sorted back to front on the CPU for correct alpha blending.
import * as THREE from 'three/webgpu';
import { float, instancedDynamicBufferAttribute, mix, texture, uv, vec2, vec4 } from 'three/tsl';

const STRIDE = 13; // x y z size rot r g b a er eg eb frame

export class Particles {
  /** @param {{cap:number, map:THREE.Texture, additive?:boolean, atlas?:boolean}} o */
  constructor(o) {
    this.cap = o.cap; this.additive = !!o.additive;
    this.stage = new Float32Array(o.cap * STRIDE);
    this.key = new Float32Array(o.cap); this.order = new Uint32Array(o.cap);
    this.n = 0;
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(o.cap * 3), 3);
    this.aSR = new THREE.InstancedBufferAttribute(new Float32Array(o.cap * 2), 2);
    this.aCol = new THREE.InstancedBufferAttribute(new Float32Array(o.cap * 4), 4);
    this.aEmi = new THREE.InstancedBufferAttribute(new Float32Array(o.cap * 4), 4);
    for (const a of [this.aPos, this.aSR, this.aCol, this.aEmi]) a.setUsage(THREE.DynamicDrawUsage);
    const pos = instancedDynamicBufferAttribute(this.aPos), sr = instancedDynamicBufferAttribute(this.aSR);
    const col = instancedDynamicBufferAttribute(this.aCol), emi = instancedDynamicBufferAttribute(this.aEmi);
    const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false });
    m.positionNode = pos; m.scaleNode = sr.x; m.rotationNode = sr.y;
    if (o.atlas) {
      const fr = emi.w;
      const cell = vec2(fr.mod(2), fr.div(2).floor()).mul(0.5);
      const t = texture(o.map, uv().mul(0.49).add(cell).add(0.005));
      const d = t.r, light = t.g, det = t.b;
      const shade = mix(float(0.38), float(1.15), light).mul(det.mul(0.25).add(0.85));
      const rgb = col.rgb.mul(shade).add(emi.rgb.mul(d).mul(float(1).sub(light.mul(0.45))));
      m.colorNode = vec4(rgb, d.mul(col.a).clamp(0, 1));
    } else {
      const g = texture(o.map, uv()).r;
      m.colorNode = vec4(col.rgb.mul(g).mul(col.a), g.mul(col.a).clamp(0, 1));
    }
    if (this.additive) { m.blending = THREE.AdditiveBlending; m.fog = false; }
    this.material = m;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m);
    this.mesh.frustumCulled = false; this.mesh.count = 0;
    this.mesh.renderOrder = this.additive ? 12 : 10;
  }
  begin() { this.n = 0; }
  /** Adds one particle; returns false when the system is full. */
  push(x, y, z, size, rot, r, g, b, a, er = 0, eg = 0, eb = 0, frame = 0) {
    if (this.n >= this.cap || a <= 0.002 || size <= 0) return false;
    const s = this.stage, o = this.n * STRIDE;
    s[o] = x; s[o + 1] = y; s[o + 2] = z; s[o + 3] = size; s[o + 4] = rot;
    s[o + 5] = r; s[o + 6] = g; s[o + 7] = b; s[o + 8] = a; s[o + 9] = er; s[o + 10] = eg; s[o + 11] = eb; s[o + 12] = frame;
    this.n++; return true;
  }
  /** Writes staged particles to the GPU buffers; sorts back to front unless additive. */
  end(camera) {
    const n = this.n, s = this.stage, ord = this.order;
    for (let i = 0; i < n; i++) ord[i] = i;
    if (!this.additive && n > 1) {
      const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z, k = this.key;
      for (let i = 0; i < n; i++) { const o = i * STRIDE, dx = s[o] - cx, dy = s[o + 1] - cy, dz = s[o + 2] - cz; k[i] = dx * dx + dy * dy + dz * dz; }
      const sub = ord.subarray(0, n); sub.sort((a, b) => k[b] - k[a]);
    }
    const P = this.aPos.array, SR = this.aSR.array, C = this.aCol.array, E = this.aEmi.array;
    for (let j = 0; j < n; j++) {
      const o = ord[j] * STRIDE;
      P[j * 3] = s[o]; P[j * 3 + 1] = s[o + 1]; P[j * 3 + 2] = s[o + 2];
      SR[j * 2] = s[o + 3]; SR[j * 2 + 1] = s[o + 4];
      C[j * 4] = s[o + 5]; C[j * 4 + 1] = s[o + 6]; C[j * 4 + 2] = s[o + 7]; C[j * 4 + 3] = s[o + 8];
      E[j * 4] = s[o + 9]; E[j * 4 + 1] = s[o + 10]; E[j * 4 + 2] = s[o + 11]; E[j * 4 + 3] = s[o + 12];
    }
    for (const a of [this.aPos, this.aSR, this.aCol, this.aEmi]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
  }
  dispose() { this.mesh.geometry.dispose(); this.material.dispose(); }
}
