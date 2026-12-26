// Walkable-layout checks for the expanded citadel: four gates, both wide avenues, the octagonal court,
// the terraces and every walk-in role building, simulated on the real drawn floor field.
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
import { makeTownConifer } from '../src/world/world';
import { makeHelpers } from '../src/world/buildings';
import { CONTINENTS, TOWN_PLACES, townWorld } from '../shared/constants';
import { CITADEL_FLOOR_Y } from '../shared/world-data';
import { ROLE_BUILDINGS, TERRACES } from '../src/world/citadelLayout';
import {
  applyFloorSurface, buildFloorField, stepOnFloor, CLIMB_LIMIT, STEP_LIMIT,
  type FallState, type FloorField, type FloorMoveResult, type FloorSample
} from '../src/world/floorField';

const place = TOWN_PLACES.find((p) => p.id === 'hearthvale')!;
const pos = townWorld(place.ox, place.oz, 0);
const t = { id: place.id, name: place.name, continent: 0, capital: true, x: pos.x, y: place.y, z: pos.z, desc: '' } as any;

const root = new THREE.Group();
root.position.set(t.x, t.y, t.z);
const ctx: any = {
  helpers: makeHelpers(), spin: [], npcs: [], ownedTownId: null, owner: null, event: null,
  conifer: (parent: THREE.Object3D, x: number, y: number, z: number, height: number, snowy: boolean, tint: number) => {
    const tr = makeTownConifer(height, snowy, tint, x + z); tr.position.set(x, y, z); parent.add(tr);
  }
};
buildCitadel(root, t, CONTINENTS[0], ctx);
root.updateMatrixWorld(true);
const field: FloorField = buildFloorField(root, t.x, t.z, 62, t.y);
const npcs: any[] = ctx.npcs;

/** Walks the hero from local (sx, sz) toward local (tx, tz); returns the final local position and height. */
function walkTo(sx: number, sz: number, tx: number, tz: number, frames = 900, tol = 0.35): { x: number; z: number; y: number; rem: number } {
  const out: FloorMoveResult = { x: 0, z: 0, blocked: false, hasSample: false, height: 0, standable: true, reads: 0 };
  const fall: FallState = { vy: 0, grounded: true };
  const s: FloorSample = { height: 0, standable: true };
  let x = t.x + sx, z = t.z + sz;
  field.sample(x, z, s);
  let y = s.height;
  for (let f = 0; f < frames; f++) {
    const dx = (t.x + tx) - x, dz = (t.z + tz) - z, dl = Math.hypot(dx, dz);
    if (dl < tol) break;
    const sp = Math.min(8.6 / 60, dl);
    const nx = x + dx / dl * sp, nz = z + dz / dl * sp;
    stepOnFloor(field, x, z, nx, nz, y, out, CLIMB_LIMIT);
    x = out.x; z = out.z;
    if (out.hasSample) { s.height = out.height; s.standable = out.standable; } else field.sample(x, z, s);
    y = applyFloorSurface(s, y, 1 / 60, fall, STEP_LIMIT, CLIMB_LIMIT);
  }
  return { x: x - t.x, z: z - t.z, y: y - t.y, rem: Math.hypot((t.x + tx) - x, (t.z + tz) - z) };
}

test('citadel layout: north, east and west gates are open and walkable in and out', () => {
  for (const [a, b] of [[[0, -44], [0, -62]], [[44, 0], [62, 0]], [[-44, 0], [-62, 0]], [[0, -62], [0, -38]], [[62, 0], [38, 0]], [[-62, 0], [-38, 0]]]) {
    const r = walkTo(a[0], a[1], b[0], b[1], 1000);
    assert.ok(r.rem < 0.5, `gate route to (${b[0]}, ${b[1]}) reaches the end (remaining ${r.rem.toFixed(2)} m)`);
  }
});

test('citadel layout: wide south-north and west-east avenues meet at the octagonal court', () => {
  const sn = walkTo(0, 34, 0, -44, 1400);
  assert.ok(sn.rem < 0.5, 'south to north avenue is clear');
  const we = walkTo(-44, 0, 44, 0, 1400);
  assert.ok(we.rem < 0.5, 'west to east avenue is clear');
  const court = walkTo(0, 34, 0, 18, 500);
  assert.ok(court.rem < 0.5, 'south avenue reaches the court');
  for (const [ox, oz] of [[0, 18], [0, 34], [14, 0], [-14, 0]]) {
    const s: FloorSample = { height: 0, standable: true };
    field.sample(t.x + ox, t.z + oz, s);
    assert.ok(Math.abs(s.height - (t.y + CITADEL_FLOOR_Y)) < 0.01, `avenue/court cell (${ox}, ${oz}) is at floor height`);
    assert.equal(s.standable, true);
  }
});

test('citadel layout: terraces are climbable by stairs and the wing halls block entry', () => {
  const g = walkTo(35, -24, 35, -31, 900);
  assert.ok(g.rem < 0.5 && Math.abs(g.y - TERRACES.guild.top) < 0.01, `guild terrace reached (${g.y.toFixed(2)})`);
  const lo = walkTo(-30, -24, -30, -36, 900);
  assert.ok(lo.rem < 0.5 && Math.abs(lo.y - TERRACES.templeLow.top) < 0.01, `temple lower terrace reached (${lo.y.toFixed(2)})`);
  const hi = walkTo(-30.8, -38, -38, -38, 900);
  assert.ok(hi.rem < 0.5 && Math.abs(hi.y - TERRACES.templeHigh.top) < 0.01, `temple upper terrace reached (${hi.y.toFixed(2)})`);
  // Pushing into the guild wing hall stops on the terrace: the hall footing blocks.
  const into = walkTo(35, -30, 35, -38, 600);
  assert.ok(into.z > -32 && Math.abs(into.y - TERRACES.guild.top) < 0.01, 'wing hall footing blocks the hero');
});

test('citadel layout: every role building has an open doorway, a walkable interior and its NPC within talk range', () => {
  assert.equal(ROLE_BUILDINGS.length, 13);
  for (let di = 0; di < ROLE_BUILDINGS.length; di++) {
    const def = ROLE_BUILDINGS[di];
    const cs = Math.cos(def.ry), sn = Math.sin(def.ry);
    const loc = (lx: number, lz: number) => ({ x: def.x + lx * cs + lz * sn, z: def.z - lx * sn + lz * cs });
    const a = loc(0, def.d / 2 + 2.2), b = loc(0, def.type === 'guild' ? 2.6 : 1.95);
    const r = walkTo(a.x, a.z, b.x, b.z, 700, 0.3);
    assert.ok(r.rem < 0.5, `${def.type}: hero reaches inside the doorway (remaining ${r.rem.toFixed(2)} m)`);
    assert.ok(Math.abs(r.y - (CITADEL_FLOOR_Y + 0.05)) < 0.01, `${def.type}: hero stands on the interior floor (${r.y.toFixed(2)})`);
    const npc = npcs[di];
    assert.ok(npc && npc.type === def.type, `${def.type}: NPC is placed`);
    const dist = Math.hypot((t.x + r.x) - npc.x, (t.z + r.z) - npc.z);
    assert.ok(dist < 3.6, `${def.type}: NPC is within talk range (${dist.toFixed(2)} m)`);
  }
});

test('citadel layout: the old merchant house plinth still blocks where the floor test expects it', () => {
  const s: FloorSample = { height: 0, standable: true };
  field.sample(t.x + 30.25, t.z + 16.25, s);
  assert.ok(Math.abs(s.height - (t.y + CITADEL_FLOOR_Y)) < 0.01, 'west of the plinth is citadel floor');
  field.sample(t.x + 32.25, t.z + 16.25, s);
  assert.ok(s.height - (t.y + CITADEL_FLOOR_Y) > CLIMB_LIMIT, 'plinth blocks at (32.25, 16.25)');
});
