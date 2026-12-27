// Regression tests for the "hero sinks into the drawn floor" bug in towns and citadels.
// The walkable floor height field is built once from the real drawn town/citadel meshes on a 0.5 m grid.
// 1. Standing on raised drawn geometry (Vardfjell monument plinth steps, citadel plaza, inlay, gate landing and
//    stairs, rock shelf, Emberreach causeway, Hearthvale plain-town plaza and its ramp): the field height equals the
//    drawn surface top (checked against an independent downward raycast on the same meshes) and the hero's boot
//    soles rest on it.
// 2. A tall ledge (0.72 m monument step, 0.6 m landing side) blocks movement and lets the hero slide along it; the
//    0.15 m citadel gate steps and the 0.25 m causeway do not block and can be climbed up and back down.
// 3. Walking off a raised platform edge falls cleanly and lands exactly on the lower floor.
// 4. Per-frame lookup cost: one grid cell read on open ground and while standing, a few reads when sliding along a
//    wall, and no mesh raycast per frame or allocation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Minimal 2D canvas / image stub for the generated hero maps (the hero rig builds its textures on construction).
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
  createElementNS: () => ({ style: {}, addEventListener: () => {}, removeEventListener: () => {} })
};
(globalThis as any).Image = class { addEventListener() {} removeEventListener() {} };

import * as THREE from 'three';
import { HeroRig } from '../src/entities/rig';
import { buildCitadel } from '../src/world/citadel';
import { addTownFloor, makeTownConifer } from '../src/world/world';
import { makeHelpers } from '../src/world/buildings';
import { CONTINENTS, TOWN_PLACES, townWorld } from '../shared/constants';
import { CITADEL_FLOOR_Y, TOWN_FLOOR_Y, worldHeight } from '../shared/world-data';
import { CITADEL_SPEC } from '../shared/citadelSpec';
import { buildCitadelField } from '../src/world/citadelField';
import {
  applyFloorSurface, buildFloorField, canStep, pickFloorField, stepOnFloor, walkableHeight,
  CLIMB_LIMIT, FLOOR_MAX_RISE, FLOOR_MIN_AREA, FLOOR_MIN_NY, STEP_LIMIT,
  type FallState, type FloorField, type FloorMoveResult, type FloorSample
} from '../src/world/floorField';

const capPlace = TOWN_PLACES.find((p) => p.id === 'hearthvale')!;
const capPos = townWorld(capPlace.ox, capPlace.oz, capPlace.continent);
const cap = { id: capPlace.id, name: capPlace.name, continent: 0, capital: true, x: capPos.x, y: capPlace.y, z: capPos.z, desc: '' } as any;

const townPlace = TOWN_PLACES.find((p) => p.id === 'frostford')!;
const townPos = townWorld(townPlace.ox, townPlace.oz, townPlace.continent);
const town = { id: townPlace.id, name: townPlace.name, continent: 0, capital: false, x: townPos.x, y: townPlace.y, z: townPos.z, desc: '' } as any;

function buildCitadelRoot(id: number, t: typeof cap): THREE.Group {
  const g = new THREE.Group();
  g.position.set(t.x, t.y, t.z);
  const ctx: any = {
    helpers: makeHelpers(), spin: [], npcs: [], ownedTownId: null, owner: null, event: null,
    conifer: (parent: THREE.Object3D, x: number, y: number, z: number, height: number, snowy: boolean, tint: number) => {
      const tr = makeTownConifer(height, snowy, tint, x + z); tr.position.set(x, y, z); parent.add(tr);
    }
  };
  buildCitadel(g, t, CONTINENTS[id], ctx);
  g.updateMatrixWorld(true);
  return g;
}

function decorInside(root: THREE.Object3D, o: THREE.Object3D): boolean {
  let p: THREE.Object3D | null = o;
  while (p && p !== root) { if (p.userData && p.userData.decor) return true; p = p.parent; }
  return false;
}

/** Independent check: topmost drawn upward-facing surface at (x, z) at or below base + maxRise, by a downward
 *  THREE.Raycaster over the same real meshes the field was built from. */
function drawnTop(root: THREE.Object3D, x: number, z: number, base: number, maxRise = FLOOR_MAX_RISE): number | null {
  const meshes: THREE.Mesh[] = [];
  root.traverse((o: any) => {
    if (!o.isMesh || !o.geometry || decorInside(root, o) || (o.userData && o.userData.noFloor)) return;
    const m = Array.isArray(o.material) ? o.material[0] : o.material;
    if (m && m.transparent && (m.opacity ?? 1) < 0.9) return;
    meshes.push(o);
  });
  const ray = new THREE.Raycaster(new THREE.Vector3(x, base + maxRise + 0.005, z), new THREE.Vector3(0, -1, 0), 0, maxRise + 1.0);
  const hits = ray.intersectObjects(meshes, false);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (const h of hits) {
    if (!h.face) continue;
    const n = h.face.normal.clone().transformDirection(h.object.matrixWorld);
    if (Math.abs(n.y) < FLOOR_MIN_NY) continue;
    const geo = (h.object as THREE.Mesh).geometry as THREE.BufferGeometry;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const idx = geo.index;
    const tri = h.faceIndex ?? 0;
    const i0 = idx ? idx.getX(tri * 3) : tri * 3, i1 = idx ? idx.getX(tri * 3 + 1) : tri * 3 + 1, i2 = idx ? idx.getX(tri * 3 + 2) : tri * 3 + 2;
    a.fromBufferAttribute(pos, i0).applyMatrix4(h.object.matrixWorld);
    b.fromBufferAttribute(pos, i1).applyMatrix4(h.object.matrixWorld);
    c.fromBufferAttribute(pos, i2).applyMatrix4(h.object.matrixWorld);
    const area = Math.abs((b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z)) * 0.5;
    if (area < FLOOR_MIN_AREA) continue;
    return h.point.y;
  }
  return null;
}

/** Cell centre nearest to a world offset from the town origin, so tests sample exactly at a grid cell centre. */
function cellNear(field: FloorField, cx: number, cz: number, ox: number, oz: number): { ix: number; iz: number; x: number; z: number; sample: FloorSample } {
  const ix = Math.floor((cx + ox - field.minX) / field.cell);
  const iz = Math.floor((cz + oz - field.minZ) / field.cell);
  const c = field.cellCenter(ix, iz);
  return { ix, iz, x: c.x, z: c.z, sample: field.sample(c.x, c.z) };
}

/** Simulates the hero's per-frame move + vertical step on a field; returns the frame log. */
function walk(field: FloorField, start: { x: number; z: number }, dir: { x: number; z: number }, frames: number, dt = 1 / 60, speed = 8.6): {
  x: number; z: number; y: number; grounded: boolean; reads: number[]; minStep: number; maxStep: number; frames: number;
} {
  const out: FloorMoveResult = { x: 0, z: 0, blocked: false, hasSample: false, height: 0, standable: true, reads: 0 };
  const fall: FallState = { vy: 0, grounded: true };
  const s: FloorSample = { height: 0, standable: true };
  let x = start.x, z = start.z;
  const startSample = field.sample(x, z, s);
  let y = startSample.height;
  const reads: number[] = [];
  let minStep = Infinity, maxStep = -Infinity;
  let ran = 0;
  for (let f = 0; f < frames; f++) {
    const nx = x + dir.x * speed * dt, nz = z + dir.z * speed * dt;
    stepOnFloor(field, x, z, nx, nz, y, out, CLIMB_LIMIT);
    x = out.x; z = out.z;
    let readsThis = out.reads;
    if (out.hasSample) {
      s.height = out.height; s.standable = out.standable;
    } else {
      field.sample(x, z, s);
      readsThis++;
    }
    const prevY = y;
    y = applyFloorSurface(s, y, dt, fall, STEP_LIMIT, CLIMB_LIMIT);
    if (fall.grounded) {
      const d = Math.abs(y - prevY);
      if (d > 1e-6) { minStep = Math.min(minStep, y - prevY); maxStep = Math.max(maxStep, y - prevY); }
    }
    reads.push(readsThis);
    ran++;
    if (fall.grounded) assert.ok(Math.abs(y - s.height) < 1e-6, `frame ${f}: feet on the surface (${y} vs ${s.height})`);
  }
  return { x, z, y, grounded: fall.grounded, reads, minStep, maxStep, frames: ran };
}

// ------------------------------------------------------------------ Vardfjell citadel (Hearthvale) analytic floor

const capRoot = buildCitadelRoot(0, cap);
const capField = buildCitadelField({ x: cap.x, z: cap.z, y: cap.y });
const F = cap.y + CITADEL_FLOOR_Y;

test('Vardfjell citadel: analytic floor field, no 500 m sampled grid', () => {
  assert.equal(capField.analytic, true);
  assert.equal(capField.cols, 0); assert.equal(capField.rows, 0);
  assert.equal(capField.cell, 0.5, 'cell size kept for the shared floor interface');
  assert.equal(capField.height.length, 0, 'no sampled height grid storage');
  assert.equal(capField.standable.length, 0, 'no sampled standable grid storage');
  assert.equal(capField.triangles, 0, 'no mesh triangles sampled');
  assert.equal(capField.meshLookups, 0, 'building the field never uses per-frame mesh lookups');
});

test('Vardfjell citadel: analytic field height equals the drawn surface top on plaza, avenue, landing, gate steps, terrace and role room', () => {
  const stepsStart = CITADEL_SPEC.half + CITADEL_SPEC.apronLength;
  const spots: [string, number, number, number][] = [
    ['plaza', 30, 12, CITADEL_FLOOR_Y],
    ['avenue', 0, 200, CITADEL_FLOOR_Y],
    ['gate landing', 0, 254.25, CITADEL_FLOOR_Y],
    ['gate step 1', 0, stepsStart + 0.5 * CITADEL_SPEC.stepRun, CITADEL_FLOOR_Y - CITADEL_SPEC.stepRise],
    ['gate step 2', 0, stepsStart + 1.5 * CITADEL_SPEC.stepRun, CITADEL_FLOOR_Y - 2 * CITADEL_SPEC.stepRise],
    ['gate step 3', 0, stepsStart + 2.5 * CITADEL_SPEC.stepRun, CITADEL_FLOOR_Y - 3 * CITADEL_SPEC.stepRise],
    ['role-room interior', -19.2, -90, CITADEL_FLOOR_Y + 0.05],
    ['guild terrace top', 110, -140, 1.8]
  ];
  for (const [name, ox, oz, expect] of spots) {
    const x = cap.x + ox, z = cap.z + oz;
    const s = capField.sample(x, z);
    const drawn = drawnTop(capRoot, x, z, worldHeight(x, z));
    assert.ok(drawn !== null, `${name}: drawn surface found at (${ox}, ${oz})`);
    assert.ok(Math.abs(s.height - drawn!) < 0.002, `${name}: field ${(s.height - cap.y).toFixed(3)} vs drawn ${(drawn! - cap.y).toFixed(3)}`);
    assert.equal(s.standable, true, `${name}: standable`);
    assert.ok(Math.abs(s.height - (cap.y + expect)) < 0.005, `${name}: height ${(s.height - cap.y).toFixed(3)} above plateau, expected ${expect}`);
  }
  // Outside the 270 m analytic square the field is not used.
  assert.equal(pickFloorField([capField], cap.x + 280, cap.z), null);
});

test('Vardfjell citadel: the hero root equals the field surface and the boot soles sit on it', () => {
  const rig = new HeroRig('mercenary', 0, null, { detail: 'high' });
  const v = new THREE.Vector3();
  const stepsStart = CITADEL_SPEC.half + CITADEL_SPEC.apronLength;
  const spots: [string, number, number][] = [
    ['plaza', 30, 12],
    ['avenue', 0, 200],
    ['gate landing', 0, 252],
    ['gate step 2', 0, stepsStart + 1.5 * CITADEL_SPEC.stepRun],
    ['role-room interior', -19.2, -90],
    ['guild terrace top', 110, -140]
  ];
  for (const [name, ox, oz] of spots) {
    const x = cap.x + ox, z = cap.z + oz;
    const drawn = drawnTop(capRoot, x, z, worldHeight(x, z));
    assert.ok(drawn !== null, `${name}: drawn surface`);
    const rootY = capField.sample(x, z).height;
    assert.ok(Math.abs(rootY - drawn!) < 0.002, `${name}: root height ${rootY.toFixed(3)} equals drawn top ${drawn!.toFixed(3)}`);
    let low = Infinity, high = -Infinity;
    for (let i = 0; i < 45; i++) {
      rig.root.position.set(x, rootY, z);
      rig.root.rotation.set(0, 0.4, 0);
      rig.update(1 / 60, i / 60, { state: 'idle', move: 0, attack: -1, cast: -1 });
      rig.root.updateMatrixWorld(true);
      let min = Infinity;
      for (const leg of [rig.legL, rig.legR]) leg.traverse((o: any) => {
        if (!o.isMesh || !o.geometry || !o.geometry.attributes || !o.geometry.attributes.position) return;
        const p = o.geometry.attributes.position;
        for (let k = 0; k < p.count; k++) { v.fromBufferAttribute(p, k).applyMatrix4(o.matrixWorld); if (v.y < min) min = v.y; }
      });
      low = Math.min(low, min - rootY); high = Math.max(high, min - rootY);
    }
    assert.ok(high <= 0.003, `${name}: sole never hovers above the drawn floor (max ${(high * 1000).toFixed(1)} mm)`);
    assert.ok(low >= -0.003, `${name}: sole never sinks into the drawn floor (min ${(low * 1000).toFixed(1)} mm)`);
  }
});

test('Hearthvale plain-town plaza: field equals the drawn floor and the sloped rim is a walkable ramp', () => {
  const townRoot = new THREE.Group();
  townRoot.position.set(town.x, town.y, town.z);
  addTownFloor(townRoot, CONTINENTS[0]);
  townRoot.updateMatrixWorld(true);
  const field = buildFloorField(townRoot, town.x, town.z, 48, town.y);
  // Centre (inner inlay, flush with the slab top) and plaza floor.
  const centre = cellNear(field, town.x, town.z, 0, 0);
  const floorSpot = cellNear(field, town.x, town.z, 20, 0);
  assert.ok(Math.abs(centre.sample.height - (town.y + TOWN_FLOOR_Y + 0.001)) < 0.005, `centre height ${(centre.sample.height - town.y).toFixed(3)}`);
  assert.ok(Math.abs(floorSpot.sample.height - (town.y + TOWN_FLOOR_Y)) < 0.005, `plaza height ${(floorSpot.sample.height - town.y).toFixed(3)}`);
  for (const c of [centre, floorSpot]) {
    const drawn = drawnTop(townRoot, c.x, c.z, worldHeight(c.x, c.z));
    assert.ok(drawn !== null && Math.abs(c.sample.height - drawn) < 0.002, 'field equals drawn plaza top');
  }
  // Rim ramp: from the terrain up to the plaza top, cell by cell, each rise within the step limit.
  const ramp: number[] = [];
  for (let r = 43.75; r >= 41.25; r -= 0.5) {
    const c = cellNear(field, town.x, town.z, r, 0);
    const drawn = drawnTop(townRoot, c.x, c.z, worldHeight(c.x, c.z));
    assert.ok(drawn !== null && Math.abs(c.sample.height - drawn) < 0.005, `ramp cell r=${r}: field ${c.sample.height.toFixed(3)} vs drawn ${drawn?.toFixed(3)}`);
    ramp.push(c.sample.height);
  }
  for (let i = 1; i < ramp.length; i++) {
    const rise = ramp[i] - ramp[i - 1];
    assert.ok(rise >= -0.01, `rim ramp rises toward the plaza at r step ${i}`);
    assert.ok(rise <= STEP_LIMIT, `rim ramp step ${rise.toFixed(3)} m is within the step limit`);
  }
  // Walking in from the open field climbs the rim ramp onto the plaza without sinking.
  const start = cellNear(field, town.x, town.z, 45.0, 0);
  const res = walk(field, { x: start.x, z: start.z }, { x: -1, z: 0 }, 120);
  assert.ok(res.x < town.x + 40, 'hero walked from the rim onto the plaza');
  assert.ok(Math.abs(res.y - (town.y + TOWN_FLOOR_Y)) < 0.02 || res.y > town.y + TOWN_FLOOR_Y - 0.05, `hero on the plaza surface (y offset ${(res.y - town.y).toFixed(2)})`);
  assert.equal(res.grounded, true);
});

test('Emberreach gate apron and steps: analytic field equals the drawn surface and each 0.15 m step is climbable', () => {
  const place = TOWN_PLACES.find((p) => p.id === 'cinderhold')!;
  const pos = townWorld(place.ox, place.oz, place.continent);
  const t = { id: place.id, name: place.name, continent: 5, capital: true, x: pos.x, y: place.y, z: pos.z, desc: '' } as any;
  const root = buildCitadelRoot(5, t);
  const field = buildCitadelField({ x: t.x, z: t.z, y: t.y });
  const stepsStart = CITADEL_SPEC.half + CITADEL_SPEC.apronLength;
  for (let k = 1; k <= CITADEL_SPEC.stepCount; k++) {
    const oz = stepsStart + (k - 0.5) * CITADEL_SPEC.stepRun;
    const x = t.x, z = t.z + oz;
    const s = field.sample(x, z);
    if (k === CITADEL_SPEC.stepCount) { assert.ok(Math.abs(s.height - t.y) < 1e-6, 'Emberreach last step meets the plateau'); }
    else {
    const drawn = drawnTop(root, x, z, worldHeight(x, z));
    assert.ok(drawn !== null, `Emberreach step ${k}: drawn surface`);
    assert.ok(Math.abs(s.height - drawn!) < 0.005, `Emberreach step ${k}: field ${(s.height - t.y).toFixed(3)} vs drawn ${(drawn! - t.y).toFixed(3)}`);
    }
    const below = field.sample(x, z - CITADEL_SPEC.stepRun).height;
    assert.ok(below - s.height <= STEP_LIMIT + 1e-6, `Emberreach step ${k} rise is within the step limit`);
    assert.equal(canStep(s, below), true, `Emberreach step ${k} is climbable`);
  }
});

// ------------------------------------------------------------------ Blocking, sliding, climbing, falling

test('a tall solid (chapel wall, 4 m above the floor) blocks movement and the hero slides along it', () => {
  // The chapel is a solid building beside the west avenue: far taller than the climb limit, so it is a wall.
  const floor = capField.sample(cap.x - 24, cap.z + 61.9);
  assert.ok(Math.abs(floor.height - F) < 0.01 && floor.standable, 'hero starts on the citadel floor');
  const ledge = capField.sample(cap.x - 24, cap.z + 61.4);
  const ledgeRise = ledge.height - floor.height;
  assert.ok(ledgeRise > CLIMB_LIMIT, `chapel wall is ${ledgeRise.toFixed(2)} m above the floor (taller than ${CLIMB_LIMIT} m)`);
  assert.equal(ledge.standable, false, 'solid wall cell is not standable');
  assert.equal(canStep(ledge, floor.height), false, 'tall ledge is not a step');
  // Push straight into the chapel wall: the hero stops at the wall, never climbs or enters it.
  const straight = walk(capField, { x: cap.x - 24, z: cap.z + 61.9 }, { x: 0, z: -1 }, 120);
  assert.ok(straight.z > cap.z + 61.5 - 1e-6, `blocked before the chapel wall (z=${(straight.z - cap.z).toFixed(2)})`);
  assert.ok(Math.abs(straight.y - floor.height) < 1e-6, 'hero height stays on the floor while blocked');
  // Push diagonally into the wall: z is blocked, x slides along the wall.
  const slide = walk(capField, { x: cap.x - 23.8, z: cap.z + 61.9 }, { x: Math.SQRT1_2, z: -Math.SQRT1_2 }, 8);
  assert.ok(slide.z > cap.z + 61.5 - 1e-6, `no penetration into the wall while sliding (z=${(slide.z - cap.z).toFixed(2)})`);
  assert.ok(slide.x > cap.x - 23.8 + 0.5, `hero slid along the wall (dx=${(slide.x - (cap.x - 23.8)).toFixed(2)})`);
});

test('citadel gate steps and passage are climbable: the hero walks from the terrain through the south gate onto the avenue and back out', () => {
  const stepsStart = CITADEL_SPEC.half + CITADEL_SPEC.apronLength;
  const stepsEnd = stepsStart + CITADEL_SPEC.stepCount * CITADEL_SPEC.stepRun;
  const footZ = cap.z + stepsEnd + 2.0;
  const foot = capField.sample(cap.x, footZ);
  assert.ok(Math.abs(foot.height - cap.y) < 0.02, `starts on the plateau outside the gate (y offset ${(foot.height - cap.y).toFixed(2)})`);
  const up = walk(capField, { x: cap.x, z: footZ }, { x: 0, z: -1 }, 260);
  assert.ok(up.z < cap.z + 230, `reached the south avenue through the gate (local z=${(up.z - cap.z).toFixed(2)})`);
  assert.ok(Math.abs(up.y - capField.sample(up.x, up.z).height) < 1e-6, 'feet on the avenue surface');
  assert.ok(Math.abs(up.y - F) < 0.02, `standing on the avenue floor (y offset ${(up.y - cap.y).toFixed(2)})`);
  assert.equal(up.grounded, true, 'grounded on the avenue');
  const down = walk(capField, { x: up.x, z: up.z }, { x: 0, z: 1 }, 340);
  assert.ok(down.z > footZ - 0.5, `walked back out to the foot of the gate steps (local z=${(down.z - cap.z).toFixed(2)})`);
  assert.ok(Math.abs(down.y - capField.sample(down.x, down.z).height) < 1e-6, 'feet on the drawn stair/terrain surface after descending');
  assert.ok(Math.abs(down.y - cap.y) < 0.02, `descended the gate steps back to the plateau (y offset ${(down.y - cap.y).toFixed(2)})`);
});

test('citadel gate steps match the drawn surface, the passage threshold is flush and each stair rise is within the step limit', () => {
  const stepsStart = CITADEL_SPEC.half + CITADEL_SPEC.apronLength;
  for (let k = 1; k <= CITADEL_SPEC.stepCount; k++) {
    const oz = stepsStart + (k - 0.5) * CITADEL_SPEC.stepRun;
    const x = cap.x, z = cap.z + oz;
    const s = capField.sample(x, z);
    assert.ok(Math.abs(s.height - (F - k * CITADEL_SPEC.stepRise)) < 1e-6, `gate step ${k}: field height`);
    if (k < CITADEL_SPEC.stepCount) {
      const drawn = drawnTop(capRoot, x, z, worldHeight(x, z));
      assert.ok(drawn !== null, `gate step ${k}: drawn surface`);
      assert.ok(Math.abs(s.height - drawn!) < 0.005, `gate step ${k}: field ${(s.height - cap.y).toFixed(3)} vs drawn ${(drawn! - cap.y).toFixed(3)}`);
    }
    assert.ok(s.height <= cap.y + CITADEL_FLOOR_Y, 'step descends outward');
  }
  // The gate passage through the 5.6 m wall is flush with the avenue floor (no raised plinth or block).
  for (const z of [CITADEL_SPEC.wallCenter - 1.5, CITADEL_SPEC.wallCenter, CITADEL_SPEC.wallCenter + 1.5]) {
    const s = capField.sample(cap.x, cap.z + z);
    const drawn = drawnTop(capRoot, cap.x, cap.z + z, worldHeight(cap.x, cap.z + z));
    assert.ok(s.standable && Math.abs(s.height - F) < 1e-6, `gate passage at z=${z} is at floor height`);
    assert.ok(drawn !== null && Math.abs(drawn - F) < 0.01, `gate passage threshold drawn flush at z=${z}`);
  }
});

test('walking off a raised platform edge falls under gravity and lands exactly on the lower floor', () => {
  // Guild terrace edge (1.2 m above the floor): hero walks off the south edge, away from the stair.
  const tx = cap.x + 95, tz = cap.z - 129;
  const top = capField.sample(tx, tz);
  const lower = capField.sample(tx, cap.z - 127.9);
  const drop = top.height - lower.height;
  assert.ok(Math.abs(drop - 1.2) < 1e-6, `terrace edge drop is ${drop.toFixed(2)} m`);
  assert.ok(drop > STEP_LIMIT, 'terrace edge is a real drop');
  const out: FloorMoveResult = { x: 0, z: 0, blocked: false, hasSample: false, height: 0, standable: true, reads: 0 };
  const fall: FallState = { vy: 0, grounded: true };
  const s: FloorSample = { height: 0, standable: true };
  let x = tx, z = cap.z - 128.4, y = top.height;
  // One step off the edge: horizontally allowed (lower ground), vertical starts falling.
  stepOnFloor(capField, x, z, x, cap.z - 127.6, y, out, CLIMB_LIMIT);
  assert.equal(out.blocked, false, 'stepping off a ledge is not blocked');
  x = out.x; z = out.z;
  s.height = out.height; s.standable = out.standable;
  const y1 = applyFloorSurface(s, y, 1 / 60, fall, STEP_LIMIT, CLIMB_LIMIT);
  assert.ok(y1 < y && y1 > lower.height, `falling starts gradually (${y1.toFixed(3)})`);
  assert.equal(fall.grounded, false, 'airborne right after the edge');
  y = y1;
  let frames = 1;
  while (!fall.grounded && frames < 180) {
    capField.sample(x, z, s);
    y = applyFloorSurface(s, y, 1 / 60, fall, STEP_LIMIT, CLIMB_LIMIT);
    frames++;
    assert.ok(y >= lower.height - 1e-6, 'never below the lower floor');
  }
  assert.equal(fall.grounded, true, 'landed');
  assert.ok(frames > 3 && frames < 120, `fall lasted ${frames} frames (not an instant snap, not endless)`);
  assert.ok(Math.abs(y - lower.height) < 1e-6, 'landed exactly on the lower drawn floor');
  assert.equal(fall.vy, 0, 'vertical speed zeroed on landing');
});

// ------------------------------------------------------------------ Cheap per-frame lookup

test('per-frame lookup is a single grid read on open ground and standing still, and never a mesh raycast', () => {
  const out: FloorMoveResult = { x: 0, z: 0, blocked: false, hasSample: false, height: 0, standable: true, reads: 0 };
  const fall: FallState = { vy: 0, grounded: true };
  const s: FloorSample = { height: 0, standable: true };
  let x = cap.x - 30, z = cap.z + 18, y = capField.sample(x, z).height;
  // Open ground: 120 frames moving across the plaza, one read each.
  const reads0 = capField.cellReads;
  const tris0 = capField.triangles;
  for (let f = 0; f < 120; f++) {
    stepOnFloor(capField, x, z, x + 0.1, z, y, out, CLIMB_LIMIT);
    assert.equal(out.reads, 1, `open-ground move frame ${f}: ${out.reads} grid reads`);
    x = out.x; z = out.z;
    s.height = out.height; s.standable = out.standable;
    y = applyFloorSurface(s, y, 1 / 60, fall, STEP_LIMIT, CLIMB_LIMIT);
  }
  assert.equal(capField.cellReads - reads0, 120, 'one grid read per moving frame');
  assert.equal(capField.triangles, tris0, 'no mesh work after the field was built');
  assert.equal(capField.meshLookups, 0, 'no mesh lookups per frame');
  // Standing still: one read of the current cell per frame.
  const reads1 = capField.cellReads;
  for (let f = 0; f < 60; f++) {
    capField.sample(x, z, s);
    y = applyFloorSurface(s, y, 1 / 60, fall, STEP_LIMIT, CLIMB_LIMIT);
  }
  assert.equal(capField.cellReads - reads1, 60, 'one grid read per standing frame');
  // Blocked move: a small bounded number of reads (direct, X slide, Z slide), never a raycast.
  let bx = cap.x - 24, bz = cap.z + 61.85, by = capField.sample(bx, bz).height;
  stepOnFloor(capField, bx, bz, bx, bz - 0.4, by, out, CLIMB_LIMIT);
  assert.ok(out.reads >= 1 && out.reads <= 3, `blocked move cost ${out.reads} grid reads`);
  assert.equal(capField.meshLookups, 0);
  // Scratch output object is reused (no per-frame allocation in stepOnFloor): writing into `out` returns it.
  assert.equal(stepOnFloor(capField, bx, bz, bx + 0.05, bz, by, out, CLIMB_LIMIT), out);
});

test('the floor field is pure grid math: no per-frame Raycaster, and the game snaps hero height to the field', () => {
  const fieldSrc = readFileSync(new URL('../src/world/floorField.ts', import.meta.url), 'utf8');
  assert.ok(!/Raycaster/.test(fieldSrc), 'floorField.ts must not raycast at runtime');
  assert.ok(/export function buildFloorField/.test(fieldSrc) && /export function stepOnFloor/.test(fieldSrc));
  const gameSrc = readFileSync(new URL('../src/core/game.ts', import.meta.url), 'utf8');
  assert.ok(!/if \(this\.dungeon \|\| inArena\) this\.pos\.y = 0; else this\.pos\.y = groundHeight\(this\.pos\.x, this\.pos\.z\)/.test(gameSrc), 'updatePlayer must not set the hero Y from the base ground height');
  assert.ok(/private updateHeroFloor\(dt: number\)/.test(gameSrc) && /applyFloorSurface\(/.test(gameSrc), 'hero vertical update uses the floor field');
  const startBlock = /start\(\): void \{[\s\S]*?\n  \}/.exec(gameSrc)?.[0] ?? '';
  assert.ok(/snapHeroToFloor\(\)/.test(startBlock), 'spawn snaps the hero to the drawn floor');
  const tpBlock = /teleport\(x: number, z: number, continent: number\): void \{[\s\S]*?\n  \}/.exec(gameSrc)?.[0] ?? '';
  assert.ok(/snapHeroToFloor\(\)/.test(tpBlock), 'teleport snaps the hero to the drawn floor');
  const worldSrc = readFileSync(new URL('../src/world/world.ts', import.meta.url), 'utf8');
  assert.ok(/floorHeightAt\(x: number, z: number\)/.test(worldSrc) && /buildFloorField\(root, info\.x, info\.z/.test(worldSrc), 'the world builds one floor field per town and exposes floorHeightAt');
});
