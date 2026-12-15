// Procedural textures for the strike effect (no image files).
import * as THREE from 'three/webgpu';

function hash(x, y, s) {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, s, oct = 5) {
  let v = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { v += a * vnoise(x * f, y * f, s + i * 17); f *= 2.03; a *= 0.5; }
  return v / (1 - Math.pow(0.5, oct));
}

/**
 * 2x2 atlas of billowy smoke puffs (128 px each). R = density, G = self-shadowed light term
 * (lit from the top, darker where more smoke lies above), B = small-scale detail.
 */
export function puffAtlas() {
  const S = 128, N = S * 2, data = new Uint8Array(N * N * 4);
  for (let v = 0; v < 4; v++) {
    const ox = (v % 2) * S, oy = Math.floor(v / 2) * S;
    const dens = new Float32Array(S * S);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const x = (i + 0.5) / S * 2 - 1, y = (j + 0.5) / S * 2 - 1;
      const r = Math.hypot(x, y);
      const n = fbm(x * 2.2 + v * 7.1, y * 2.2 - v * 3.3, 11 + v, 5);
      const lobes = fbm(x * 1.1 + v * 3, y * 1.1, 91 + v, 3);
      const edge = 1 - smooth(0.45, 1.0, r + (n - 0.5) * 0.75 + (lobes - 0.5) * 0.35);
      const win = 1 - smooth(0.78, 0.97, Math.max(Math.abs(x), Math.abs(y))); // never touch the quad border
      dens[j * S + i] = Math.max(0, edge) * (0.55 + 0.45 * n) * win;
    }
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      // Light: march toward the top (higher j) and accumulate density above this texel.
      let occ = 0;
      for (let k = 1; k <= 10; k++) { const jj = Math.min(S - 1, j + k * 4), ii = Math.min(S - 1, i + k); occ += dens[jj * S + ii]; }
      const light = Math.exp(-occ * 0.42);
      const d = dens[j * S + i];
      const det = fbm(i / S * 9, j / S * 9, 300 + v, 3);
      const o = ((oy + j) * N + ox + i) * 4;
      data[o] = Math.min(255, d * 255); data[o + 1] = Math.min(255, light * 255); data[o + 2] = det * 255; data[o + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.colorSpace = THREE.NoColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Soft round glow (R channel) for additive sparks, exhaust and flashes. */
export function glowTexture() {
  const S = 64, data = new Uint8Array(S * S * 4);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const x = (i + 0.5) / S * 2 - 1, y = (j + 0.5) / S * 2 - 1, r = Math.hypot(x, y);
    const g = Math.max(0, 1 - r); const v = Math.pow(g, 2.2) * 0.75 + Math.exp(-r * r * 30) * 0.25;
    const o = (j * S + i) * 4; data[o] = data[o + 1] = data[o + 2] = Math.min(255, v * 255); data[o + 3] = 255;
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.colorSpace = THREE.NoColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

function smooth(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
