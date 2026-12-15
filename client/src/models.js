// Procedural model kit: units and buildings built from primitives, with per-faction palettes baked into vertex colours.
// Faction 0 = Meridian Accord (light, angular, high-tech). Faction 1 = Karsk Pact (dark, bulky, industrial).
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const PAL = [
  { hull: 0xd8dde3, dark: 0x59636e, trim: 0x9aa5b1, glass: 0x7fb8c9, accent: 0xd9822b },
  { hull: 0x5d6650, dark: 0x2f3329, trim: 0x8a5a3c, glass: 0x9aa08a, accent: 0x3f9a98 },
];

class Kit {
  constructor() { this.parts = []; }
  add(geo, x, y, z, color, rx = 0, ry = 0, rz = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.deleteAttribute('uv');
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
    g.applyMatrix4(m);
    const c = new THREE.Color(color), n = g.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.parts.push(g); return this;
  }
  box(w, h, d, x, y, z, color, ry = 0) { return this.add(new THREE.BoxGeometry(w, h, d), x, y, z, color, 0, ry, 0); }
  cyl(rt, rb, h, x, y, z, color, rx = 0, rz = 0, seg = 10) { return this.add(new THREE.CylinderGeometry(rt, rb, h, seg), x, y, z, color, rx, 0, rz); }
  sph(r, x, y, z, color) { return this.add(new THREE.SphereGeometry(r, 10, 8), x, y, z, color); }
  geometry() { return mergeGeometries(this.parts); }
}

// kind ids: 0 rifleman, 1 rocketeer, 2 tank, 3 refinery, 4 factory, 5 harvester, 6 power plant, 7 barracks, 8 turret
function build(kind, f) {
  const p = PAL[f], k = new Kit(), mer = f === 0;
  switch (kind) {
    case 0: // rifleman
      k.cyl(0.22, 0.26, 0.7, 0, 0.45, 0, p.hull).sph(0.17, 0, 0.95, 0.02, mer ? p.glass : p.dark).box(0.08, 0.08, 0.7, 0.2, 0.65, 0.3, p.dark).box(0.36, 0.1, 0.12, 0, 0.7, -0.2, p.accent);
      if (!mer) k.cyl(0.2, 0.2, 0.08, 0, 1.08, 0.02, p.dark); break;
    case 1: // rocketeer
      k.cyl(0.24, 0.28, 0.75, 0, 0.47, 0, p.hull).sph(0.17, 0, 1.0, 0, p.dark).cyl(0.1, 0.1, 0.95, 0.28, 0.95, 0.1, p.dark, Math.PI / 2).box(0.34, 0.1, 0.14, 0, 0.75, -0.22, p.accent);
      if (mer) k.cyl(0.04, 0.04, 0.5, -0.2, 1.35, -0.1, p.trim); break;
    case 2: // tank
      if (mer) {
        k.box(1.5, 0.35, 2.4, 0, 0.45, 0, p.hull).box(1.1, 0.25, 1.4, 0, 0.78, -0.1, p.trim).box(0.5, 0.3, 0.9, 0, 1.05, -0.15, p.hull)
         .cyl(0.06, 0.06, 1.6, -0.18, 1.08, 1.0, p.dark, Math.PI / 2).cyl(0.06, 0.06, 1.6, 0.18, 1.08, 1.0, p.dark, Math.PI / 2)
         .box(0.35, 0.5, 2.6, -0.95, 0.3, 0, p.dark).box(0.35, 0.5, 2.6, 0.95, 0.3, 0, p.dark).box(0.9, 0.08, 0.5, 0, 1.25, -0.4, p.accent);
      } else {
        k.box(1.7, 0.55, 2.3, 0, 0.6, 0, p.hull).box(1.3, 0.5, 1.2, 0, 1.1, -0.15, p.hull).cyl(0.1, 0.12, 1.9, 0, 1.15, 1.2, p.dark, Math.PI / 2)
         .box(0.4, 0.75, 2.5, -1.0, 0.4, 0, p.dark).box(0.4, 0.75, 2.5, 1.0, 0.4, 0, p.dark).box(1.0, 0.1, 0.3, 0, 0.9, -1.1, p.trim).box(0.5, 0.1, 0.5, 0.4, 1.4, -0.4, p.accent).cyl(0.06, 0.06, 0.5, -0.55, 1.5, -0.7, p.dark);
      } break;
    case 3: // refinery
      if (mer) { k.box(2.6, 1.0, 2.6, 0, 0.5, 0, p.hull).cyl(0.7, 0.7, 1.6, -0.6, 1.8, -0.4, p.trim, 0, 0, 16).sph(0.7, -0.6, 2.6, p.glass).cyl(0.25, 0.25, 1.2, 0.8, 1.6, 0.6, p.dark).box(2.7, 0.15, 0.4, 0, 1.05, 1.3, p.accent); }
      else { k.box(2.7, 1.2, 2.7, 0, 0.6, 0, p.hull).cyl(0.65, 0.65, 2.0, -0.7, 2.2, -0.5, p.trim, 0, 0, 12).cyl(0.65, 0.65, 2.0, 0.6, 2.2, -0.5, p.trim, 0, 0, 12).cyl(0.18, 0.2, 2.6, 0.9, 2.5, 0.9, p.dark).box(2.8, 0.2, 0.3, 0, 1.25, 1.35, p.accent); } break;
    case 4: // factory
      if (mer) { k.box(2.8, 1.3, 2.8, 0, 0.65, 0, p.hull).box(2.9, 0.2, 2.9, 0, 1.4, 0, p.trim).box(1.4, 0.9, 0.4, 0, 0.45, 1.5, p.dark).box(0.3, 1.6, 0.3, 1.2, 2.2, -1.0, p.trim).box(1.0, 0.2, 1.0, 0, 1.65, 0, p.accent); }
      else { k.box(2.8, 1.6, 2.8, 0, 0.8, 0, p.hull); for (let i = -1; i <= 1; i++) k.box(0.8, 0.6, 2.8, i * 0.95, 1.75, 0, i % 2 ? p.trim : p.hull); k.cyl(0.3, 0.35, 2.4, -1.0, 2.8, -1.0, p.dark).cyl(0.3, 0.35, 2.0, 0.0, 2.6, -1.1, p.dark).box(1.6, 1.0, 0.3, 0, 0.5, 1.5, p.dark).box(0.9, 0.12, 0.9, 0.8, 2.15, 0.9, p.accent); } break;
    case 5: // harvester
      k.box(1.5, 0.5, 2.6, 0, 0.55, 0, p.hull).box(1.3, 0.9, 1.4, 0, 1.15, -0.5, p.trim).box(0.9, 0.5, 0.6, 0, 1.1, 0.95, p.glass).cyl(0.45, 0.45, 1.5, 0, 0.55, 1.5, p.dark, 0, Math.PI / 2, 14).box(0.35, 0.1, 1.0, 0, 1.65, -0.5, p.accent)
       .box(0.3, 0.45, 2.8, -0.85, 0.3, 0, p.dark).box(0.3, 0.45, 2.8, 0.85, 0.3, 0, p.dark); break;
    case 6: // power plant
      if (mer) { k.box(2.6, 0.6, 2.6, 0, 0.3, 0, p.hull); for (let i = -1; i <= 1; i++) k.box(0.7, 0.1, 2.0, i * 0.85, 1.1, 0, p.glass, 0).box(0.1, 0.8, 0.1, i * 0.85, 0.75, 0, p.dark); k.box(0.5, 1.2, 0.5, 0, 1.3, -1.0, p.trim).box(0.8, 0.12, 0.3, 0, 0.65, 1.2, p.accent); }
      else { k.box(2.8, 0.7, 2.8, 0, 0.35, 0, p.hull).cyl(0.5, 0.9, 2.6, -0.7, 1.9, -0.5, p.trim, 0, 0, 14).cyl(0.5, 0.9, 2.2, 0.8, 1.7, 0.2, p.trim, 0, 0, 14).box(1.0, 0.12, 0.4, 0, 0.75, 1.2, p.accent).cyl(0.15, 0.15, 1.4, 1.1, 1.4, -1.0, p.dark); } break;
    case 7: // barracks
      if (mer) { k.box(2.8, 1.1, 2.4, 0, 0.55, 0, p.hull).box(2.9, 0.2, 2.5, 0, 1.2, 0, p.trim).box(0.8, 0.8, 0.3, 0, 0.4, 1.25, p.dark).cyl(0.05, 0.05, 1.6, 1.2, 2.0, 1.0, p.trim).box(0.5, 0.3, 0.05, 1.45, 2.6, 1.0, p.accent); }
      else { k.box(2.8, 1.3, 2.4, 0, 0.65, 0, p.hull).box(2.9, 0.25, 2.5, 0, 1.4, 0, p.trim, 0).box(0.9, 0.9, 0.3, 0, 0.45, 1.25, p.dark).box(0.6, 0.4, 0.6, -1.0, 1.7, -0.7, p.dark).cyl(0.05, 0.05, 1.5, 1.2, 2.0, 1.0, p.dark).box(0.5, 0.3, 0.05, 1.45, 2.6, 1.0, p.accent); } break;
    case 9: // missile silo: armoured pad, raised collar around the launch well (doors are animated in nuke/index.js), control bunker, vents
      k.box(3.0, 0.5, 3.0, 0, 0.25, 0, p.dark).box(2.3, 0.35, 2.3, 0, 0.6, 0, p.hull).box(1.9, 0.06, 1.9, 0, 0.79, 0, 0x101112)
       .box(0.7, 0.9, 0.9, 1.15, 0.75, 1.05, p.trim).box(0.5, 0.25, 0.5, -1.15, 0.62, -1.15, p.trim).cyl(0.12, 0.12, 0.7, -1.2, 1.0, 1.2, p.dark)
       .box(0.08, 0.06, 2.3, -1.18, 0.8, 0, p.accent).box(0.08, 0.06, 2.3, 1.18, 0.8, 0, p.accent).box(0.15, 0.8, 0.15, 1.2, 0.9, -1.2, p.dark);
      break;
    case 10: // interceptor site: pad, tilted launcher with four tubes, radar mast
      k.box(2.8, 0.35, 2.8, 0, 0.17, 0, p.dark).box(1.4, 0.45, 1.4, -0.2, 0.55, 0.3, p.hull);
      for (let i = 0; i < 4; i++) k.cyl(0.17, 0.17, 1.6, -0.55 + (i % 2) * 0.4, 1.25 + Math.floor(i / 2) * 0.32, 0.3, p.trim, -0.95, 0, 10);
      k.cyl(0.06, 0.08, 1.6, 0.95, 1.1, -0.9, p.dark).cyl(0.45, 0.05, 0.12, 0.95, 1.95, -0.9, p.hull, 1.1, 0, 14).box(0.6, 0.1, 0.2, -0.2, 0.83, 1.05, p.accent);
      break;
    case 15: // reserved placeholder (no unit uses it yet)
      k.box(0.5, 0.5, 0.5, 0, 0.25, 0, p.dark); break;
    case 16: // strike uplink: bunker, big tilted dish on a pedestal, antenna mast
      k.box(2.8, 0.6, 2.6, 0, 0.3, 0, p.dark).box(1.6, 0.7, 1.2, -0.5, 0.95, 0.6, p.hull).cyl(0.25, 0.35, 1.0, 0.6, 1.1, -0.5, p.trim)
       .cyl(1.05, 0.25, 0.35, 0.6, 1.85, -0.5, p.hull, 0.7, 0, 18).cyl(0.04, 0.04, 0.9, 0.6, 2.2, -0.2, p.dark, 0.7)
       .cyl(0.05, 0.05, 2.2, -1.1, 1.7, -0.9, p.dark).box(1.2, 0.12, 0.25, -0.5, 1.35, 1.25, p.accent);
      break;
    case 11: // scout buggy
      if (mer) k.box(1.0, 0.3, 1.8, 0, 0.45, 0, p.hull).box(0.7, 0.25, 0.8, 0, 0.7, -0.2, p.glass).cyl(0.04, 0.04, 0.9, 0.3, 1.0, -0.6, p.trim).box(0.8, 0.08, 0.3, 0, 0.62, 0.7, p.accent);
      else k.box(1.1, 0.3, 1.9, 0, 0.45, 0, p.hull).box(1.0, 0.05, 0.9, 0, 0.9, -0.2, p.dark).cyl(0.04, 0.04, 0.5, 0.45, 0.65, -0.2, p.dark).cyl(0.04, 0.04, 0.5, -0.45, 0.65, -0.2, p.dark).cyl(0.05, 0.05, 0.9, 0, 0.8, 0.5, p.trim, Math.PI / 2).box(0.5, 0.08, 0.3, 0, 0.64, -0.8, p.accent);
      for (const [x, z] of [[-0.6, 0.65], [0.6, 0.65], [-0.6, -0.65], [0.6, -0.65]]) k.cyl(0.28, 0.28, 0.22, x, 0.28, z, p.dark, 0, Math.PI / 2, 12);
      break;
    case 12: // artillery
      if (mer) k.box(1.4, 0.35, 2.6, 0, 0.45, 0, p.hull).box(1.0, 0.3, 1.0, 0, 0.8, -0.4, p.trim).cyl(0.07, 0.09, 2.8, 0, 1.4, 0.6, p.dark, Math.PI / 2 - 0.5).box(0.35, 0.5, 2.8, -0.85, 0.3, 0, p.dark).box(0.35, 0.5, 2.8, 0.85, 0.3, 0, p.dark).box(0.8, 0.08, 0.4, 0, 1.0, -1.0, p.accent);
      else k.box(1.7, 0.5, 2.6, 0, 0.55, 0, p.hull).box(1.2, 0.5, 1.2, 0, 1.0, -0.4, p.hull).cyl(0.14, 0.17, 2.4, 0, 1.4, 0.7, p.dark, Math.PI / 2 - 0.55).box(0.4, 0.7, 2.7, -1.0, 0.4, 0, p.dark).box(0.4, 0.7, 2.7, 1.0, 0.4, 0, p.dark).box(0.9, 0.1, 0.3, 0, 1.3, -1.1, p.accent).cyl(0.08, 0.08, 0.6, 0.5, 1.5, -0.9, p.trim);
      break;
    case 13: // heavy tank
      if (mer) k.box(1.8, 0.45, 2.8, 0, 0.5, 0, p.hull).box(1.4, 0.3, 1.7, 0, 0.92, -0.1, p.trim).box(0.9, 0.35, 1.1, 0, 1.25, -0.1, p.hull).cyl(0.07, 0.07, 2.0, -0.28, 1.25, 1.2, p.dark, Math.PI / 2).cyl(0.07, 0.07, 2.0, 0.28, 1.25, 1.2, p.dark, Math.PI / 2).box(0.4, 0.55, 3.0, -1.1, 0.3, 0, p.dark).box(0.4, 0.55, 3.0, 1.1, 0.3, 0, p.dark).box(1.1, 0.1, 0.5, 0, 1.5, -0.6, p.accent);
      else k.box(2.1, 0.75, 2.8, 0, 0.7, 0, p.hull).box(1.6, 0.6, 1.5, 0, 1.35, -0.1, p.hull).cyl(0.14, 0.17, 2.3, 0, 1.4, 1.4, p.dark, Math.PI / 2).box(0.5, 0.9, 3.0, -1.2, 0.5, 0, p.dark).box(0.5, 0.9, 3.0, 1.2, 0.5, 0, p.dark).box(1.2, 0.12, 0.4, 0, 1.0, -1.35, p.trim).box(0.6, 0.12, 0.6, 0.5, 1.72, -0.5, p.accent).cyl(0.08, 0.08, 0.6, -0.6, 1.9, -0.8, p.dark);
      break;
    case 14: // tech lab
      if (mer) k.box(2.6, 1.0, 2.6, 0, 0.5, 0, p.hull).cyl(0.9, 0.9, 0.12, 0, 1.55, 0, p.trim, 0.45, 0, 16).cyl(0.05, 0.05, 1.0, 0, 1.2, 0, p.dark).sph(0.2, 0, 1.75, 0, p.accent).box(1.2, 0.8, 0.3, 0, 0.4, 1.35, p.dark);
      else k.box(2.7, 1.2, 2.7, 0, 0.6, 0, p.hull).cyl(0.4, 0.4, 1.8, -0.8, 1.8, -0.6, p.trim, 0, 0, 10).cyl(0.22, 0.25, 2.4, 0.9, 2.2, -0.9, p.dark).box(1.3, 0.8, 0.3, 0, 0.4, 1.4, p.dark).box(0.9, 0.12, 0.9, 0.5, 1.3, 0.6, p.accent);
      break;
    case 17: // airfield: runway pad, hangar, control tower
      k.box(3.2, 0.12, 3.2, 0, 0.06, 0, p.dark).box(0.25, 0.02, 2.6, 0, 0.14, 0, p.accent).box(1.2, 0.9, 1.1, -0.9, 0.55, -0.9, p.hull).cyl(0.55, 0.55, 1.1, -0.9, 0.9, -0.9, p.trim, 0, Math.PI / 2, 12).cyl(0.12, 0.14, 1.6, 1.1, 0.9, -1.0, p.trim).box(0.5, 0.3, 0.5, 1.1, 1.8, -1.0, mer ? p.glass : p.dark);
      break;
    case 18: // gunship: body, tail boom, rotor, skids, weapon pods
      k.box(0.7, 0.6, 1.4, 0, 0.5, 0, p.hull).sph(0.38, 0, 0.55, 0.65, mer ? p.glass : p.dark).box(0.18, 0.2, 1.5, 0, 0.62, -1.3, p.hull).box(0.05, 0.5, 0.25, 0, 0.85, -2.0, p.dark).cyl(0.06, 0.06, 0.25, 0, 0.9, 0, p.dark)
       .box(3.6, 0.04, 0.16, 0, 1.05, 0, p.dark).box(0.16, 0.04, 3.6, 0, 1.06, 0, p.dark).box(0.1, 0.1, 1.3, -0.45, 0.12, 0, p.trim).box(0.1, 0.1, 1.3, 0.45, 0.12, 0, p.trim)
       .cyl(0.09, 0.09, 0.9, -0.55, 0.4, 0.3, p.accent, Math.PI / 2).cyl(0.09, 0.09, 0.9, 0.55, 0.4, 0.3, p.accent, Math.PI / 2);
      if (!mer) k.box(0.9, 0.16, 0.9, 0, 0.9, -0.1, p.trim);
      break;
    case 19: // striker: fuselage, swept wings, tail fins
      k.cyl(0.2, 0.3, 2.6, 0, 0.5, 0, p.hull, Math.PI / 2).cyl(0.01, 0.2, 0.9, 0, 0.5, 1.7, p.dark, Math.PI / 2).sph(0.2, 0, 0.7, 0.5, mer ? p.glass : p.dark)
       .box(2.8, 0.06, 1.0, 0, 0.45, -0.3, mer ? p.trim : p.dark, 0).box(0.06, 0.6, 0.6, 0, 0.9, -1.1, p.accent).box(1.2, 0.05, 0.5, 0, 0.5, -1.2, p.trim).cyl(0.14, 0.18, 0.4, 0, 0.5, -1.45, p.dark, Math.PI / 2)
       .box(0.14, 0.14, 0.6, -0.8, 0.3, -0.2, p.accent).box(0.14, 0.14, 0.6, 0.8, 0.3, -0.2, p.accent);
      break;
    case 20: // flak tank: hull, turret, twin raised barrels, radar
      if (mer) k.box(1.2, 0.4, 2.0, 0, 0.4, 0, p.hull).box(0.9, 0.35, 0.9, 0, 0.78, -0.1, p.trim).cyl(0.05, 0.05, 1.3, -0.2, 1.15, 0.5, p.dark, 1.0).cyl(0.05, 0.05, 1.3, 0.2, 1.15, 0.5, p.dark, 1.0).cyl(0.3, 0.3, 0.05, 0, 1.2, -0.5, p.glass, 0.6, 0, 12);
      else k.box(1.5, 0.55, 2.2, 0, 0.5, 0, p.hull).box(1.0, 0.5, 1.0, 0, 1.05, -0.1, p.hull).cyl(0.08, 0.08, 1.4, -0.28, 1.5, 0.45, p.dark, 1.0).cyl(0.08, 0.08, 1.4, 0.28, 1.5, 0.45, p.dark, 1.0).box(0.6, 0.06, 0.4, 0, 1.4, -0.6, p.accent).box(0.4, 0.5, 0.12, 0, 1.4, -0.7, p.trim);
      break;
    default: // 8 turret
      if (mer) k.cyl(0.4, 0.5, 0.4, 0, 0.2, 0, p.dark).box(0.6, 0.5, 0.7, 0, 0.65, 0, p.hull).cyl(0.05, 0.05, 1.0, -0.12, 0.7, 0.7, p.trim, Math.PI / 2).cyl(0.05, 0.05, 1.0, 0.12, 0.7, 0.7, p.trim, Math.PI / 2).box(0.5, 0.08, 0.2, 0, 0.95, -0.2, p.accent);
      else k.box(1.0, 0.5, 1.0, 0, 0.25, 0, p.dark).cyl(0.35, 0.4, 0.5, 0, 0.75, 0, p.hull, 0, 0, 8).cyl(0.09, 0.11, 1.2, 0, 0.8, 0.8, p.trim, Math.PI / 2).box(0.5, 0.08, 0.2, 0, 1.05, -0.2, p.accent);
  }
  return k.geometry();
}

export const KIND_COUNT = 21; // keep equal to the number of entries in sim data.rs UNITS
export const GEO = [0, 1].map((f) => Array.from({ length: KIND_COUNT }, (_, kind) => build(kind, f)));
export const MATERIAL = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.3 });
