// Carpet strike: bombers fly the run, bombs fall and burst one after another along the sim's bomb line.
// Like the nuke, everything is a pure function of the sim's strike record and time; nothing feeds back.
import * as THREE from 'three/webgpu';
import { attribute, float, length, mx_fractal_noise_float, positionLocal, smoothstep, uniform, vec3, vec4 } from 'three/tsl';
import { TICK } from './effect.js';

const TAU = Math.PI * 2;
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export const AIR = { alt: 26, fall: 1.3, speed: 13.5 }; // 13.5 tiles/s = sim bomb spacing 1.8 tiles per 2 ticks // bomber altitude, bomb fall time (s), bomber ground speed (tiles/s)

function bomberGeometry() {
  const parts = [];
  const add = (g, x, y, z, rx = 0, ry = 0, rz = 0) => { g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1))); parts.push(g.index ? g.toNonIndexed() : g); };
  add(new THREE.CylinderGeometry(0.32, 0.22, 5.2, 10), 0, 0, 0, Math.PI / 2); // fuselage along +z
  add(new THREE.ConeGeometry(0.32, 1.0, 10), 0, 0, 3.1, Math.PI / 2);
  const wing = new THREE.BufferGeometry();
  // swept wing: a flat triangle-ish plate
  const w = [0, 0, 1.2, 4.2, 0, -1.4, 4.2, 0, -2.2, 0, 0, -0.6, -4.2, 0, -1.4, -4.2, 0, -2.2];
  const idx = [0, 1, 2, 0, 2, 3, 0, 5, 4, 0, 3, 5];
  const pos = []; for (const i of idx) pos.push(w[i * 3], w[i * 3 + 1], w[i * 3 + 2]);
  wing.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); wing.computeVertexNormals();
  parts.push(wing);
  add(new THREE.BoxGeometry(0.08, 1.2, 0.9), 0, 0.6, -2.3);
  add(new THREE.BoxGeometry(2.2, 0.06, 0.6), 0, 0.1, -2.4);
  for (const x of [-1.6, 1.6]) add(new THREE.CylinderGeometry(0.16, 0.16, 1.0, 8), x, -0.18, -0.6, Math.PI / 2);
  for (const p of parts) { p.deleteAttribute('uv'); if (!p.attributes.normal) p.computeVertexNormals(); }
  const merged = new THREE.BufferGeometry();
  let n = 0; for (const p of parts) n += p.attributes.position.count;
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3); let o = 0;
  for (const p of parts) { P.set(p.attributes.position.array, o * 3); N.set(p.attributes.normal.array, o * 3); o += p.attributes.position.count; }
  merged.setAttribute('position', new THREE.BufferAttribute(P, 3)); merged.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  return merged;
}

export class CarpetEffect {
  /** rec: strike record (world units) plus bombs: [{x, y, z, tick}] */
  constructor(ctx, rec, sys) {
    this.ctx = ctx; this.rec = rec; this.sys = sys;
    const R = rng(rec.seed ^ 0x51ed270b);
    const b0 = rec.bombs[0], b1 = rec.bombs[rec.bombs.length - 1];
    const dx = b1.x - b0.x, dz = b1.z - b0.z, L = Math.hypot(dx, dz) || 1;
    this.dir = new THREE.Vector3(dx / L, 0, dz / L);
    this.group = new THREE.Group(); ctx.scene.add(this.group);
    const mat = new THREE.MeshStandardMaterial({ color: 0x4b5157, roughness: 0.55, metalness: 0.45 });
    const geo = bomberGeometry();
    this.bombers = [[0, 0], [-5, -4.5], [5, -4.5]].map(([side, back]) => { const m = new THREE.Mesh(geo, mat); m.visible = false; this.group.add(m); return { m, side, back, bob: R() * TAU }; });
    const bm = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.14, 0.14, 0.8, 6).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2a2c2e, roughness: 0.6 }), rec.bombs.length);
    bm.frustumCulled = false; bm.count = 0; this.bombMesh = bm; this.group.add(bm);
    this.dm = new THREE.Object3D();
    const q = ctx.quality.n;
    this.puffs = rec.bombs.map(() => Array.from({ length: Math.max(4, Math.round(11 * q)) }, () => ({ d: [R() - 0.5, R(), R() - 0.5], s: R(), fr: (R() * 4) | 0, rot: R() * TAU })));
    this.sparks = rec.bombs.map(() => Array.from({ length: Math.max(4, Math.round(12 * q)) }, () => { const a = R() * TAU, el = 0.5 + R() * 0.9, sp = 6 + R() * 12; return { vx: Math.cos(a) * Math.cos(el) * sp, vy: Math.sin(el) * sp, vz: Math.sin(a) * Math.cos(el) * sp, life: 0.6 + R() * 1.2 }; }));
    this.buildDecals();
    this.out = { flash: 0, light: 0, lightColor: new THREE.Color(), lightPos: new THREE.Vector3(), bloom: 0, t: -1e9, dead: false, shakeAt: [] };
  }

  /** One merged terrain-hugging decal per bomb (scorch + marker), each vertex knows its bomb's impact time. */
  buildDecals() {
    const S = 4, seg = 8, rec = this.rec, gR = this.ctx.groundRaw;
    const pos = [], aT = [], aC = [], idx = [];
    rec.bombs.forEach((b, k) => {
      const base = pos.length / 3, cx = Math.round(b.x - 0.5) + 0.5, cz = Math.round(b.z - 0.5) + 0.5; // align to terrain vertices
      for (let j = 0; j <= seg; j++) for (let i = 0; i <= seg; i++) {
        const x = cx - S + (i / seg) * 2 * S, z = cz - S + (j / seg) * 2 * S;
        pos.push(x, gR(x, z) + 0.12, z); aT.push(b.tick / TICK); aC.push(x - b.x, z - b.z);
      }
      for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) { const a = base + j * (seg + 1) + i; idx.push(a, a + seg + 1, a + 1, a + 1, a + seg + 1, a + seg + 2); }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aT', new THREE.Float32BufferAttribute(aT, 1)); g.setAttribute('aC', new THREE.Float32BufferAttribute(aC, 2)); g.setIndex(idx); g.computeVertexNormals();
    const uNow = uniform(0), uMark = uniform(0);
    const c = attribute('aC', 'vec2'), r = length(c), t = uNow.sub(attribute('aT', 'float'));
    const n = mx_fractal_noise_float(vec3(c.mul(0.6), attribute('aT', 'float')), 3, 2, 0.5);
    const scorch = float(1).sub(smoothstep(1.2, 3.2, r.add(n.mul(1.5)))).mul(smoothstep(0.0, 0.15, t)).mul(0.85);
    const dark = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    dark.colorNode = vec4(vec3(0.03, 0.028, 0.025), scorch);
    const ring = float(1).sub(smoothstep(0.0, 0.25, r.sub(1.6).abs()));
    const ember = float(1).sub(smoothstep(0.3, 1.6, r.add(n))).mul(smoothstep(0.0, 0.1, t)).mul(t.div(-4.0).exp());
    const glow = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    glow.colorNode = vec4(vec3(1.3, 0.12, 0.05).mul(ring).mul(uMark).mul(smoothstep(0.0, -0.05, t)).add(vec3(1.8, 0.5, 0.08).mul(ember)), 1); glow.fog = false;
    this.decal = { md: new THREE.Mesh(g, dark), mg: new THREE.Mesh(g, glow), uNow, uMark };
    for (const m of [this.decal.md, this.decal.mg]) { m.renderOrder = 2; this.group.add(m); }
  }

  bomberPos(sec, b, out) {
    // Lead bomber is above bomb k's release point at (impact_k - fall); it flies straight along the run.
    const rec = this.rec, d = this.dir, b0 = rec.bombs[0];
    const t0 = rec.bombs[0].tick / TICK - AIR.fall; // release time of the first bomb
    const along = (sec - t0) * AIR.speed - AIR.fall * AIR.speed * 0; // distance past the first release point
    const rx = b0.x - d.x * AIR.speed * AIR.fall, rz = b0.z - d.z * AIR.speed * AIR.fall;
    out.set(rx + d.x * along + (-d.z) * b.side + d.x * b.back, b0.y + AIR.alt + Math.sin(sec * 0.9 + b.bob) * 0.3, rz + d.z * along + d.x * b.side + d.z * b.back);
    return out;
  }

  update(tick, camera, clock) {
    const rec = this.rec, o = this.out, sec = tick / TICK, smoke = this.sys.smoke, glow = this.sys.glow;
    const first = rec.bombs[0].tick, last = rec.bombs[rec.bombs.length - 1].tick;
    const tFirst = (tick - first) / TICK, tLast = (tick - last) / TICK;
    o.t = tFirst; o.flash = 0; o.light = 0; o.bloom = 0; o.shakeAt.length = 0;
    const aborted = rec.phase === 5;
    this.decal.uNow.value = sec;
    this.decal.uMark.value = !aborted && tFirst < 0 && tick >= rec.launch ? 0.55 + 0.45 * Math.sin(clock * 8) : 0;
    this.decal.mg.visible = !aborted && tLast < 12; this.decal.md.visible = !aborted && tFirst >= 0;
    // Bombers: visible from 8 s before the first release until well past the run.
    const P = new THREE.Vector3();
    const showB = !aborted && tick >= rec.liftoff - 0 && tLast < 9;
    for (const b of this.bombers) {
      b.m.visible = showB;
      if (!showB) continue;
      this.bomberPos(sec, b, P); b.m.position.copy(P);
      b.m.lookAt(P.x + this.dir.x, P.y, P.z + this.dir.z); b.m.rotateZ(Math.sin(sec * 0.7 + b.bob) * 0.04);
      // engine glow and faint contrails
      for (const s of [-1.6, 1.6]) {
        const ex = P.x - this.dir.x * 1.2 + (-this.dir.z) * s, ez = P.z - this.dir.z * 1.2 + this.dir.x * s;
        glow.push(ex, P.y - 0.2, ez, 0.9, 0, 1, 0.55, 0.25, 0.6);
        for (let k = 1; k <= 12; k++) smoke.push(ex - this.dir.x * k * 1.1, P.y - 0.2, ez - this.dir.z * k * 1.1, 0.6 + k * 0.12, k, 0.92, 0.92, 0.94, 0.16 * (1 - k / 13), 0, 0, 0, k & 3);
      }
    }
    // Bombs falling, then bursts
    let nb = 0;
    rec.bombs.forEach((b, k) => {
      const tb = (tick - b.tick) / TICK;
      if (aborted) return;
      if (tb < 0 && tb > -AIR.fall) { // falling: from the release point under the lead bomber to the impact point
        const u = 1 + tb / AIR.fall;
        const sx = b.x - this.dir.x * AIR.speed * AIR.fall, sz = b.z - this.dir.z * AIR.speed * AIR.fall;
        const x = sx + (b.x - sx) * u, z = sz + (b.z - sz) * u, y = b.y + AIR.alt * (1 - u * u) - 0.6;
        this.dm.position.set(x, y, z); this.dm.lookAt(b.x, b.y, b.z); this.dm.updateMatrix(); this.bombMesh.setMatrixAt(nb++, this.dm.matrix);
      }
      if (tb < 0 || tb > 30) return;
      if (tb < 0.35) { glow.push(b.x, b.y + 1, b.z, 6 + 14 * tb, 0, 1, 0.8, 0.5, 1.4 * Math.exp(-tb / 0.08)); o.flash = Math.max(o.flash, 0.05 * Math.exp(-tb / 0.1)); }
      if (tb < 0.9) { const s = 1 - tb / 0.9; glow.push(b.x, b.y + 1.2 + tb * 2, b.z, 3.5 + tb * 3, 0, 1, 0.45, 0.1, 0.9 * s * s); }
      if (tb < 0.6 && 200 * Math.exp(-tb / 0.12) > o.light) { o.light = 120 * Math.exp(-tb / 0.15); o.lightColor.setRGB(1, 0.6, 0.3); o.lightPos.set(b.x, b.y + 2, b.z); }
      o.bloom = Math.max(o.bloom, 0.8 * Math.exp(-tb / 0.3));
      if (tb < 0.1) o.shakeAt.push(b);
      for (const p of this.puffs[k]) {
        const grow = 1 - Math.exp(-tb / 1.2);
        const x = b.x + p.d[0] * 4 * grow + 0.3 * tb, z = b.z + p.d[2] * 4 * grow + 0.2 * tb;
        const y = Math.max(this.ctx.groundY(x, z), b.y) + 0.8 + p.d[1] * 3.5 * grow + tb * 0.18;
        const hot = Math.exp(-tb / 0.35), a = 0.75 * Math.min(1, tb * 8) * (1 - sm(10, 30, tb));
        const sh = 0.28 + 0.2 * p.d[1];
        smoke.push(x, y, z, 1.4 + 3.8 * grow + tb * 0.08, p.rot + tb * 0.05, sh, sh * 0.95, sh * 0.9, a, 2.4 * hot, 0.9 * hot, 0.15 * hot, p.fr);
      }
      if (tb < 2) for (const e of this.sparks[k]) {
        if (tb > e.life) continue;
        const y = b.y + 0.5 + e.vy * tb - 10 * tb * tb; if (y < b.y) continue;
        glow.push(b.x + e.vx * tb, y, b.z + e.vz * tb, 0.25, 0, 1, 0.55, 0.15, 1.2 * (1 - tb / e.life));
      }
    });
    this.bombMesh.count = nb; this.bombMesh.instanceMatrix.needsUpdate = true;
    o.dead = tLast > 32;
    return o;
  }
  retire() { for (const b of this.bombers) b.m.visible = false; this.bombMesh.count = 0; this.decal.mg.visible = false; this.decal.md.visible = this.rec.phase !== 5; this.retired = true; }
  dispose() { this.ctx.scene.remove(this.group); }
}
