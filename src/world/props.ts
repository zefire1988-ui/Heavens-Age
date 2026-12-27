// Merged town and citadel props (crates, barrels, fences). One mesh per town keeps the draw call count low.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const caches = new Map<number, THREE.BufferGeometry>();

/** Merged wood prop cluster in town-local coordinates, standing on a floor at height `base` above the town plateau. */
export function woodPropGeo(base = 0.6, outsideLanes = false): THREE.BufferGeometry {
  const key = outsideLanes ? base + 1000 : base;
  const hit = caches.get(key);
  if (hit) return hit;
  const gs: THREE.BufferGeometry[] = [];
  const crate = (x: number, z: number, s: number, ry: number): void => {
    const b = new THREE.BoxGeometry(s, s, s); b.rotateY(ry); b.translate(x, base + s * 0.5, z); gs.push(b);
  };
  const barrel = (x: number, z: number, s: number): void => {
    const c = new THREE.CylinderGeometry(0.52 * s, 0.46 * s, 1.32 * s, 12, 1); c.translate(x, base + 0.66 * s, z); gs.push(c);
    // Raised stave bands near the top and bottom.
    for (const yy of [0.22, 1.1]) {
      const h = new THREE.CylinderGeometry(0.54 * s, 0.54 * s, 0.1 * s, 12, 1); h.translate(x, base + yy * s, z); gs.push(h);
    }
  };
  if (outsideLanes) {
    // Capital court diagonals: crates, barrels and fences sit at |x|, |z| > 13, off the avenue lanes.
    crate(30.0, 29.0, 1.35, 0.35); crate(31.6, 30.2, 0.95, -0.4); crate(30.4, 30.4, 0.8, 0.8); crate(-30.0, 29.0, 1.2, 0.15);
    barrel(32.2, 27.2, 1.0); barrel(-32.0, 30.2, 0.95); barrel(-29.4, 28.0, 1.05); barrel(29.2, -29.4, 1.0);
    const fence = (x0: number, x1: number, z: number): void => {
      const n = Math.round((x1 - x0) / 2);
      for (let i = 0; i <= n; i++) { const p = new THREE.BoxGeometry(0.24, 1.4, 0.24); p.translate(x0 + i * 2, base + 0.7, z); gs.push(p); }
      for (const yy of [0.5, 1.02]) { const r = new THREE.BoxGeometry(x1 - x0 + 0.3, 0.14, 0.1); r.translate((x0 + x1) / 2, base + yy, z); gs.push(r); }
    };
    fence(-34, -26, 32); fence(-34, -26, -32); fence(26, 34, -32);
  } else {
    crate(19.5, 9.5, 1.35, 0.35); crate(21.1, 10.7, 0.95, -0.4); crate(19.9, 10.9, 0.8, 0.8); crate(-19.5, 9.5, 1.2, 0.15);
    barrel(21.4, 8.4, 1.0); barrel(-21.4, 10.6, 0.95); barrel(17.8, 11.2, 1.05);
    const fence = (x0: number, x1: number, z: number): void => {
      const n = Math.round((x1 - x0) / 2);
      for (let i = 0; i <= n; i++) { const p = new THREE.BoxGeometry(0.24, 1.4, 0.24); p.translate(x0 + i * 2, base + 0.7, z); gs.push(p); }
      for (const yy of [0.5, 1.02]) { const r = new THREE.BoxGeometry(x1 - x0 + 0.3, 0.14, 0.1); r.translate((x0 + x1) / 2, base + yy, z); gs.push(r); }
    };
    fence(-25, -17, -13); fence(17, 25, -13);
  }
  const geo = mergeGeometries(gs, false)!;
  for (const g of gs) g.dispose();
  caches.set(key, geo);
  return geo;
}
