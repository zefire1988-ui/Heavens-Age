// Gate base checks: every gate on every capital citadel must stand solidly on the ground on both faces,
// from the floor up to the arch on both sides of the passage, with a clear archway centre and a continuous
// passage floor. The geometry is built by the real citadel builder and measured with raycasts in citadel space.
import test from 'node:test';
import assert from 'node:assert/strict';

const ctx2d: any = new Proxy({}, {
  get: (_t, k) => {
    if (k === 'createImageData') return (w: number, h: number) => ({ data: new Uint8ClampedArray((w || 1) * (h || 1) * 4) });
    if (k === 'getImageData') return (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray((w || 1) * (h || 1) * 4) });
    if (k === 'createRadialGradient' || k === 'createLinearGradient' || k === 'createPattern') return () => ({ addColorStop: () => {} });
    if (k === 'measureText') return () => ({ width: 0 });
    return () => {};
  },
  set: () => true
});
(globalThis as any).document = {
  createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => ctx2d }),
  createElementNS: () => ({ style: {}, addEventListener: () => {} })
};

import * as THREE from 'three';
import { buildCitadel } from '../src/world/citadel';
import { makeHelpers } from '../src/world/buildings';
import { CONTINENTS, TOWN_PLACES, townWorld } from '../shared/constants';
import { CITADEL_SPEC } from '../shared/citadelSpec';
import { worldHeight } from '../shared/world-data';

const FLOOR = CITADEL_SPEC.floorY;
const R = CITADEL_SPEC.wallCenter;
const D = CITADEL_SPEC.wallThickness;
const PASSAGE_HALF = CITADEL_SPEC.gateOpeningHalf;

interface Tri { a: THREE.Vector3; b: THREE.Vector3; c: THREE.Vector3; n: THREE.Vector3; }
interface Hit { dist: number; y: number; facing: boolean; }

/** South gate opening half-widths per continent id 0..8, matching the buildGate options in citadel.ts
 *  (Aetheris 4.3, Qasr Aman pishtaq 4.7; every other south gate uses the default 4.2). Side gates: 4.2. */
const SOUTH_OPENING_HALF = [4.2, 4.2, 4.2, 4.2, 4.2, 4.2, 4.2, 4.7, 4.3];

const DIRS = [
  { id: 'south', dx: 0, dz: 1 },
  { id: 'north', dx: 0, dz: -1 },
  { id: 'east', dx: 1, dz: 0 },
  { id: 'west', dx: -1, dz: 0 }
] as const;

/** Builds the capital citadel of continent `cid` and returns its triangles in citadel-local space
 *  (origin = town centre, y = 0 at the plateau, so the citadel floor top sits at FLOOR). */
function buildCitadelTris(cid: number): { tris: Tri[]; t: { x: number; y: number; z: number } } {
  const place = TOWN_PLACES.filter((p) => p.capital)[cid];
  const pos = townWorld(place.ox, place.oz, place.continent);
  const t = { id: place.id, name: place.name, continent: cid, capital: true, x: pos.x, y: place.y, z: pos.z, desc: '' } as any;
  const root = new THREE.Group();
  root.position.set(t.x, t.y, t.z);
  const ctx: any = { helpers: makeHelpers(), spin: [], npcs: [], ownedTownId: null, owner: null, event: null, conifer: () => {} };
  buildCitadel(root, t, CONTINENTS[cid], ctx);
  root.updateMatrixWorld(true);
  const tris: Tri[] = [];
  const origin = new THREE.Vector3(t.x, t.y, t.z);
  root.traverse((o: any) => {
    if (!o.isMesh || !o.geometry) return;
    const geo = o.geometry as THREE.BufferGeometry;
    const p = geo.attributes.position;
    if (!p) return;
    const idx = geo.index;
    const get = (i: number): THREE.Vector3 => new THREE.Vector3().fromBufferAttribute(p as any, i).applyMatrix4(o.matrixWorld).sub(origin);
    const n = idx ? idx.count : p.count;
    for (let i = 0; i < n; i += 3) {
      const ia = idx ? idx.getX(i) : i, ib = idx ? idx.getX(i + 1) : i + 1, ic = idx ? idx.getX(i + 2) : i + 2;
      const a = get(ia), b = get(ib), c = get(ic);
      const nrm = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
      if (!Number.isFinite(nrm.x)) continue;
      tris.push({ a, b, c, n: nrm });
    }
  });
  return { tris, t };
}

/** Nearest triangle hit by the ray o + t*d with 0.01 < t < maxDist. */
function raycast(tris: Tri[], o: THREE.Vector3, d: THREE.Vector3, maxDist: number): Hit | null {
  let best: Hit | null = null;
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), pv = new THREE.Vector3(), tv = new THREE.Vector3(), qv = new THREE.Vector3();
  for (const tr of tris) {
    e1.subVectors(tr.b, tr.a); e2.subVectors(tr.c, tr.a); pv.crossVectors(d, e2);
    const det = e1.dot(pv);
    if (Math.abs(det) < 1e-9) continue;
    const inv = 1 / det;
    tv.subVectors(o, tr.a);
    const u = tv.dot(pv) * inv;
    if (u < -1e-6 || u > 1 + 1e-6) continue;
    qv.crossVectors(tv, e1);
    const v = d.dot(qv) * inv;
    if (v < -1e-6 || u + v > 1 + 1e-6) continue;
    const dist = e2.dot(qv) * inv;
    if (dist > 0.01 && dist < maxDist && (!best || dist < best.dist)) {
      best = { dist, y: o.y + d.y * dist, facing: tr.n.dot(d) < 0 };
    }
  }
  return best;
}

for (let cid = 0; cid < 9; cid++) {
  test(`gate base: all four gates of ${CONTINENTS[cid].name} stand solidly on the ground, keep the archway open and have a continuous floor`, () => {
    const { tris, t } = buildCitadelTris(cid);
    const name = CONTINENTS[cid].name;
    for (const gd of DIRS) {
      const o = new THREE.Vector3(gd.dx * R, 0, gd.dz * R);
      const out = new THREE.Vector3(gd.dx, 0, gd.dz);
      const tang = new THREE.Vector3(-gd.dz, 0, gd.dx);
      const openHalf = gd.id === 'south' ? SOUTH_OPENING_HALF[cid] : PASSAGE_HALF;
      const reach = D / 2 + 3; // start 3 m clear of the wall face

      // 1. Solid geometry from the floor up to the arch on both sides of the passage, on both faces:
      //    a horizontal ray just outside the passage opening must hit a front-facing wall face, not pass through.
      for (const side of [-1, 1]) {
        for (const off of [0.3, 0.9, 1.8]) {
          const tx = openHalf + off;
          for (const h of [0.3, 0.8, 1.5, 2.2, 3, 4.5, 6]) {
            for (const fromInside of [true, false]) {
              const start = o.clone().addScaledVector(tang, side * tx).addScaledVector(out, fromInside ? -reach : reach);
              start.y = FLOOR + h;
              const dir = fromInside ? out.clone() : out.clone().negate();
              const hit = raycast(tris, start, dir, reach + D / 2 + 1);
              assert.ok(
                hit && hit.facing,
                `${name} ${gd.id} gate, ${fromInside ? 'inside' : 'outside'} face, x=${(side * tx).toFixed(2)} m, height ${h} m: must hit a front-facing wall face (no open bay under the pier)`
              );
            }
          }
        }
      }

      // 2. No gate or curtain-wall base hangs in the air: every sampled column below the floor reaches the ground.
      for (const side of [-1, 1]) {
        for (const off of [0.25, 0.8, 1.6, 2.4]) {
          for (const along of [-2.6, -1.3, 0, 1.3, 2.6]) {
            const start = o.clone().addScaledVector(tang, side * (openHalf + off)).addScaledVector(out, along);
            const ground = worldHeight(t.x + start.x, t.z + start.z) - t.y;
            start.y = ground + 0.01;
            const hit = raycast(tris, start, new THREE.Vector3(0, -1, 0), 3.5);
            assert.ok(hit, `${name} ${gd.id} gate column x=${(side * (openHalf + off)).toFixed(2)} m, z=${along} m: base must run solid below ground level`);
          }
        }
      }

      // 3. The archway centre stays open through the passage (no slab, wall or see-through block in the arch).
      for (const tx of [-3.5, -2.5, -1, 0, 1, 2.5, 3.5]) {
        for (const h of [0.2, 0.6, 1, 2, 3, 4, 5, 5.5]) {
          for (const fromInside of [true, false]) {
            const start = o.clone().addScaledVector(tang, tx).addScaledVector(out, fromInside ? -(D / 2 + 1) : D / 2 + 1);
            start.y = FLOOR + h;
            const dir = fromInside ? out.clone() : out.clone().negate();
            const hit = raycast(tris, start, dir, D + 2);
            assert.ok(!hit, `${name} ${gd.id} gate: archway centre must stay open at x=${tx} m, height ${h} m`);
          }
        }
      }

      // 4. The passage floor is continuous and flush with the citadel floor from inside the gate to the outer apron.
      for (const tx of [-3, 0, 3]) {
        for (let along = -(D / 2 + 1); along <= D / 2 + CITADEL_SPEC.apronLength - 0.5; along += 1) {
          const start = o.clone().addScaledVector(tang, tx).addScaledVector(out, along);
          start.y = FLOOR + 1.0;
          const hit = raycast(tris, start, new THREE.Vector3(0, -1, 0), 4.0);
          assert.ok(hit, `${name} ${gd.id} gate: passage floor must exist at x=${tx} m, z=${along} m`);
          assert.ok(Math.abs(hit.y - FLOOR) <= 0.02, `${name} ${gd.id} gate: passage floor at x=${tx} m, z=${along} m must be flush with the citadel floor (got ${hit.y.toFixed(3)} vs ${FLOOR})`);
        }
      }
    }
  });
}
