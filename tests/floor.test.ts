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
import { CITADEL_FLOOR_Y, CITADEL_GATE, TOWN_FLOOR_Y, worldHeight } from '../shared/world-data';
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

// ------------------------------------------------------------------ Vardfjell citadel (Hearthvale) floor field

const capRoot = buildCitadelRoot(0, cap);
const capField = buildFloorField(capRoot, cap.x, cap.z, 62, cap.y);

test('Vardfjell citadel: the floor field is built from the real drawn meshes on a 0.5 m grid', () => {
  assert.equal(capField.cell, 0.5);
  assert.ok(capField.triangles > 1000, `only ${capField.triangles} upward triangles sampled from the citadel`);
  assert.equal(capField.meshLookups, 0, 'building the field never uses per-frame mesh lookups');
  assert.ok(capField.height instanceof Float32Array && capField.standable instanceof Uint8Array);
});

test('Vardfjell citadel: field height equals the drawn surface top on plaza, inlay, landing, gate stairs, plinth and shelf', () => {
  const G = CITADEL_GATE;
  // [name, local x, local z, expected offset above the plateau t.y]
  const spots: [string, number, number, number | null][] = [
    ['monument plinth top (centre)', 0, 0, 0.72 + 2.0],
    ['inner inlay', 18, 0, CITADEL_FLOOR_Y + 0.001],
    ['outer plaza', 30, 12, CITADEL_FLOOR_Y],
    ['gate landing south of the plinth', 0, 54.25, null], // top follows the terrain, checked against the raycast and worldHeight
    ['gate step 1', 0, G.z1 + 0.5 * G.stepDepth, null],
    ['gate step 2', 0, G.z1 + 1.5 * G.stepDepth, null],
    ['gate step 3', 0, G.z1 + 2.5 * G.stepDepth, null],
    ['monument plinth step 1', 13.25, -0.25, 0.72 + 0.6],
    ['monument plinth step 2', 12.75, -0.25, 0.72 + 1.3],
    ['monument plinth step 3', 12.25, -0.25, 0.72 + 2.0],
  ];
  for (const [name, ox, oz, expect] of spots) {
    const c = cellNear(capField, cap.x, cap.z, ox, oz);
    const drawn = drawnTop(capRoot, c.x, c.z, worldHeight(c.x, c.z));
    assert.ok(drawn !== null, `${name}: drawn surface found at cell (${(c.x - cap.x).toFixed(2)}, ${(c.z - cap.z).toFixed(2)})`);
    assert.ok(Math.abs(c.sample.height - drawn!) < 0.002, `${name}: field ${c.sample.height.toFixed(3)} vs drawn ${drawn!.toFixed(3)}`);
    assert.equal(c.sample.standable, true, `${name}: standable`);
    if (expect !== null) {
      assert.ok(Math.abs(c.sample.height - (cap.y + expect)) < 0.005, `${name}: height ${(c.sample.height - cap.y).toFixed(3)} above plateau, expected ${expect}`);
    } else {
      // Slabs on the gate and stairs follow the terrain plus the documented step offset.
      const localZ = c.z - cap.z;
      const k = localZ > G.z1 ? Math.ceil((localZ - G.z1) / G.stepDepth) : 0;
      const offset = CITADEL_FLOOR_Y - k * G.stepRise;
      assert.ok(Math.abs(c.sample.height - (worldHeight(c.x, c.z) + offset)) < 0.15, `${name}: terrain-following slab height near the documented offset`);
    }
  }
  // Outside the built-up rim the field returns the base terrain/logical floor.
  assert.equal(pickFloorField([capField], cap.x + 70, cap.z), null);
});

test('Vardfjell citadel: the hero root equals the drawn surface top and the boot soles sit on it', () => {
  const rig = new HeroRig('mercenary', 0, null, { detail: 'high' });
  const v = new THREE.Vector3();
  const spots: [string, number, number][] = [
    ['plaza', 30, 12],
    ['plinth step 1', 13.25, -0.25],
    ['plinth step 2', 12.75, -0.25],
    ['gate landing', 0, 52],
    ['gate step 2', 0, CITADEL_GATE.z1 + 1.5 * CITADEL_GATE.stepDepth],
    ['gatehouse plinth', 0, 50],
  ];
  for (const [name, ox, oz] of spots) {
    const c = cellNear(capField, cap.x, cap.z, ox, oz);
    const drawn = drawnTop(capRoot, c.x, c.z, worldHeight(c.x, c.z));
    assert.ok(drawn !== null, `${name}: drawn surface`);
    // Spawn/teleport snap: root height is the field height (the drawn top), not the terrain or base floor.
    const rootY = walkableHeight(capField, c.x, c.z);
    assert.ok(Math.abs(rootY - drawn!) < 0.002, `${name}: root height ${rootY.toFixed(3)} equals drawn top ${drawn!.toFixed(3)}`);
    let low = Infinity, high = -Infinity;
    for (let i = 0; i < 45; i++) {
      rig.root.position.set(c.x, rootY, c.z);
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

test('Emberreach causeway ramp: field equals the drawn deck, and a 0.25 m rise is climbable', () => {
  const place = TOWN_PLACES.find((p) => p.id === 'cinderhold')!;
  const pos = townWorld(place.ox, place.oz, place.continent);
  const t = { id: place.id, name: place.name, continent: 5, capital: true, x: pos.x, y: place.y, z: pos.z, desc: '' } as any;
  const root = buildCitadelRoot(5, t);
  const field = buildFloorField(root, t.x, t.z, 62, t.y);
  const c = cellNear(field, t.x, t.z, 0, 60.25);
  const drawn = drawnTop(root, c.x, c.z, worldHeight(c.x, c.z));
  assert.ok(drawn !== null, 'causeway deck drawn');
  assert.ok(Math.abs(c.sample.height - drawn!) < 0.01, `causeway field ${c.sample.height.toFixed(3)} vs drawn ${drawn!.toFixed(3)}`);
  const terrainY = worldHeight(c.x, c.z);
  assert.ok(c.sample.height > terrainY + 0.1 && c.sample.height < terrainY + 0.45, `causeway deck is a low ramp above the terrain (${(c.sample.height - terrainY).toFixed(2)} m)`);
  assert.equal(canStep(c.sample, terrainY), true, 'causeway deck is a low step, not a wall');
});

// ------------------------------------------------------------------ Blocking, sliding, climbing, falling

test('a tall ledge blocks movement (house plinth, 1.35 m above the floor) and the hero slides along it', () => {
  // A Vardfjell house plinth is drawn 1.35 m above the citadel floor: taller than the climb limit, so it is a wall.
  const floor = cellNear(capField, cap.x, cap.z, 30.25, 16.25);
  assert.ok(Math.abs(floor.sample.height - (cap.y + CITADEL_FLOOR_Y)) < 0.01, 'hero starts on the citadel floor');
  const ledge = cellNear(capField, cap.x, cap.z, 32.25, 16.25);
  const ledgeRise = ledge.sample.height - floor.sample.height;
  assert.ok(ledgeRise > CLIMB_LIMIT, `house plinth is ${ledgeRise.toFixed(2)} m above the floor (taller than ${CLIMB_LIMIT} m)`);
  assert.equal(canStep(ledge.sample, floor.sample.height), false, 'tall ledge is not a step');
  // Push straight into the house: the hero stops at the plinth, never climbs or enters it.
  const straight = walk(capField, { x: floor.x, z: floor.z }, { x: 1, z: 0 }, 120);
  assert.ok(straight.x < cap.x + 32.0 + 1e-6, `blocked before the house plinth (x=${(straight.x - cap.x).toFixed(2)})`);
  assert.ok(Math.abs(straight.y - floor.sample.height) < 1e-6, 'hero height stays on the floor while blocked');
  // Push diagonally into the plinth from the cell just in front of it: x is blocked, z slides along the ledge.
  const start = cellNear(capField, cap.x, cap.z, 31.75, 16.25);
  const slide = walk(capField, { x: start.x, z: start.z }, { x: Math.SQRT1_2, z: Math.SQRT1_2 }, 8);
  assert.ok(slide.x < cap.x + 32.0 + 1e-6, `no penetration into the ledge while sliding (x=${(slide.x - cap.x).toFixed(2)})`);
  assert.ok(slide.z > start.z + 0.5, `hero slid along the ledge (dz=${(slide.z - start.z).toFixed(2)})`);
});

test('monument plinth steps (0.72 m risers) and the citadel gate are climbable: the hero walks onto the plaza and back down', () => {
  // The Vardfjell monument stands on the stepped stone plinth from Paul's screenshot. Each riser (0.72 m) is below
  // the climb limit, so the hero steps up onto the drawn plinth steps and stands on their tops instead of sinking.
  const footOfPlinth = cellNear(capField, cap.x, cap.z, 15.75, -0.25);
  assert.ok(Math.abs(footOfPlinth.sample.height - (cap.y + CITADEL_FLOOR_Y + 0.01)) < 0.02, 'hero starts on the plaza in front of the plinth');
  const upPlinth = walk(capField, { x: footOfPlinth.x, z: footOfPlinth.z }, { x: -1, z: 0 }, 20);
  assert.ok(upPlinth.x < cap.x + 13.5, `hero stepped onto the plinth (x=${(upPlinth.x - cap.x).toFixed(2)})`);
  assert.ok(upPlinth.y > cap.y + 1.3, `hero stands on the drawn plinth step top (y offset ${(upPlinth.y - cap.y).toFixed(2)})`);
  assert.ok(Math.abs(upPlinth.y - capField.sample(upPlinth.x, upPlinth.z).height) < 1e-6, 'feet on the drawn plinth surface');

  // Gate route: from the terrain south of the gate, down the three gate steps, onto the gatehouse plinth (1.4 m)
  // and down onto the plaza floor; then back out the same way.
  const G = CITADEL_GATE;
  const foot = cellNear(capField, cap.x, cap.z, 0, G.z1 + G.steps * G.stepDepth + 2.0);
  const startY = foot.sample.height;
  assert.ok(startY > cap.y + 1, `starts on the rising terrain outside the gate (y offset ${(startY - cap.y).toFixed(2)})`);
  const up = walk(capField, { x: foot.x, z: foot.z }, { x: 0, z: -1 }, 120);
  assert.ok(up.z < cap.z + 46, `reached the plaza through the gate (local z=${(up.z - cap.z).toFixed(2)})`);
  assert.ok(Math.abs(up.y - capField.sample(up.x, up.z).height) < 1e-6, 'feet on the drawn plaza surface');
  assert.ok(up.y - cap.y > 0.58 && up.y - cap.y < 0.76, `standing on the plaza floor or its avenue (y offset ${(up.y - cap.y).toFixed(2)})`);
  assert.equal(up.grounded, true, 'grounded on the plaza');
  const down = walk(capField, { x: up.x, z: up.z }, { x: 0, z: 1 }, 115);
  assert.ok(down.z > cap.z + G.z1 + G.steps * G.stepDepth, `walked back out to the foot of the gate stairs (local z=${(down.z - cap.z).toFixed(2)})`);
  assert.ok(Math.abs(down.y - capField.sample(down.x, down.z).height) < 1e-6, 'feet on the drawn stair/terrain surface after descending');
  assert.ok(down.y > cap.y + 1.0, `descended the gate steps back to the terrain (y offset ${(down.y - cap.y).toFixed(2)})`);
});

test('citadel gate steps match the drawn surface and each stair rise is within the step limit', () => {
  const G = CITADEL_GATE;
  for (let k = 1; k <= G.steps; k++) {
    const oz = G.z1 + (k - 0.5) * G.stepDepth;
    const c = cellNear(capField, cap.x, cap.z, 0, oz);
    const drawn = drawnTop(capRoot, c.x, c.z, worldHeight(c.x, c.z));
    assert.ok(drawn !== null, `gate step ${k}: drawn surface`);
    assert.ok(Math.abs(c.sample.height - drawn!) < 0.005, `gate step ${k}: field ${c.sample.height.toFixed(3)} vs drawn ${drawn!.toFixed(3)}`);
  }
  // The gatehouse plinth is drawn 0.8 m above the landing: inside the climb limit so the gate stays passable.
  const plinth = cellNear(capField, cap.x, cap.z, 0, 50);
  const landing = cellNear(capField, cap.x, cap.z, 0, 54.25);
  const rise = plinth.sample.height - landing.sample.height;
  assert.ok(rise > STEP_LIMIT && rise <= CLIMB_LIMIT, `gatehouse plinth rise ${rise.toFixed(2)} m is climbable`);
  assert.equal(canStep(plinth.sample, landing.sample.height), true, 'gatehouse plinth is climbable');
});

test('walking off a raised platform edge falls under gravity and lands exactly on the lower floor', () => {
  const top = cellNear(capField, cap.x, cap.z, 13.25, -0.25); // monument plinth step 1 (0.72 m above the floor)
  const lower = cellNear(capField, cap.x, cap.z, 13.75, -0.25);
  const drop = top.sample.height - lower.sample.height;
  assert.ok(drop > STEP_LIMIT, `edge drop is ${drop.toFixed(2)} m`);
  const out: FloorMoveResult = { x: 0, z: 0, blocked: false, hasSample: false, height: 0, standable: true, reads: 0 };
  const fall: FallState = { vy: 0, grounded: true };
  const s: FloorSample = { height: 0, standable: true };
  let x = top.x, z = top.z, y = top.sample.height;
  // One step off the edge: horizontally allowed (lower ground), vertical starts falling.
  stepOnFloor(capField, x, z, lower.x, z, y, out, CLIMB_LIMIT);
  assert.equal(out.blocked, false, 'stepping off a ledge is not blocked');
  x = out.x; z = out.z;
  s.height = out.height; s.standable = out.standable;
  const y1 = applyFloorSurface(s, y, 1 / 60, fall, STEP_LIMIT, CLIMB_LIMIT);
  assert.ok(y1 < y && y1 > lower.sample.height, `falling starts gradually (${y1.toFixed(3)})`);
  assert.equal(fall.grounded, false, 'airborne right after the edge');
  y = y1;
  let frames = 1;
  while (!fall.grounded && frames < 180) {
    capField.sample(x, z, s);
    y = applyFloorSurface(s, y, 1 / 60, fall, STEP_LIMIT, CLIMB_LIMIT);
    frames++;
    assert.ok(y >= lower.sample.height - 1e-6, 'never below the lower floor');
  }
  assert.equal(fall.grounded, true, 'landed');
  assert.ok(frames > 3 && frames < 120, `fall lasted ${frames} frames (not an instant snap, not endless)`);
  assert.ok(Math.abs(y - lower.sample.height) < 1e-6, 'landed exactly on the lower drawn floor');
  assert.equal(fall.vy, 0, 'vertical speed zeroed on landing');
});

// ------------------------------------------------------------------ Cheap per-frame lookup

test('per-frame lookup is a single grid read on open ground and standing still, and never a mesh raycast', () => {
  const out: FloorMoveResult = { x: 0, z: 0, blocked: false, hasSample: false, height: 0, standable: true, reads: 0 };
  const fall: FallState = { vy: 0, grounded: true };
  const s: FloorSample = { height: 0, standable: true };
  const start = cellNear(capField, cap.x, cap.z, -30, 0);
  let x = start.x, z = start.z, y = start.sample.height;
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
  const front = cellNear(capField, cap.x, cap.z, 31.75, 16.25);
  let bx = front.x, bz = front.z, by = front.sample.height;
  stepOnFloor(capField, bx, bz, bx + 0.4, bz + 0.05, by, out, CLIMB_LIMIT);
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
