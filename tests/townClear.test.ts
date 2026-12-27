// Regression tests for:
// - new hero first view: clear south gate avenue and a camera that never has the central monument between it and the hero
//   (checked in all nine citadels);
// - respawn / fast-travel arrival: first standable spot on the drawn floor that is not inside a building;
// - service NPC feet: seated on the drawn floor height field (not floating 0.29-0.52 m above it).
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
  createElementNS: () => ({ style: {}, addEventListener: () => {}, removeEventListener: () => {} })
};
(globalThis as any).Image = class { addEventListener() {} removeEventListener() {} };

import * as THREE from 'three';
import { buildCitadel } from '../src/world/citadel';
import { makeTownConifer } from '../src/world/world';
import { makeHelpers } from '../src/world/buildings';
import { NPC_MODEL_FEET_Y, seatNpcsOnFloor } from '../src/world/floorField';
import { buildCitadelField } from '../src/world/citadelField';
import { CITADEL_SPEC } from '../shared/citadelSpec';
import { collectCamBlockers, pickTownArrival, cameraBoomClear } from '../src/world/townClear';
import { anyBlockerContains } from '../shared/cameraBlock';
import { CONTINENTS, TOWN_PLACES, townWorld, continentCenter } from '../shared/constants';
import { newSave } from '../src/systems/save';

interface BuiltCitadel {
  t: any; root: THREE.Group; field: ReturnType<typeof buildCitadelField>;
  blockers: ReturnType<typeof collectCamBlockers>; ctx: any;
}

function buildCapital(id: number): BuiltCitadel {
  const place = TOWN_PLACES.find((p) => p.continent === id && p.capital)!;
  const pos = townWorld(place.ox, place.oz, place.continent);
  const t = { id: place.id, name: place.name, continent: id, capital: true, x: pos.x, y: place.y, z: pos.z, desc: '' } as any;
  const root = new THREE.Group(); root.position.set(t.x, t.y, t.z);
  const ctx: any = {
    helpers: makeHelpers(), spin: [], npcs: [], ownedTownId: null, owner: null, event: null,
    conifer: (parent: THREE.Object3D, x: number, y: number, z: number, height: number, snowy: boolean, tint: number) => {
      const tr = makeTownConifer(height, snowy, tint, x + z); tr.position.set(x, y, z); parent.add(tr);
    }
  };
  buildCitadel(root, t, CONTINENTS[id], ctx);
  root.updateMatrixWorld(true);
  const field = buildCitadelField({ x: t.x, z: t.z, y: t.y });
  const blockers = collectCamBlockers(root);
  return { t, root, field, blockers, ctx };
}

const built = Array.from({ length: 9 }, (_, id) => buildCapital(id));

test('new hero spawn: hero faces south down the avenue to the open gate, camera boom clear and monument behind camera', () => {
  const save = newSave('NewHero');
  const c0 = continentCenter(0);
  assert.equal(save.pos.x, c0.x + TOWN_PLACES[0].ox);
  assert.equal(save.pos.z, c0.z + TOWN_PLACES[0].oz + CITADEL_SPEC.spawnLocalZ);
  assert.equal(save.pos.yaw, 0);
  for (const { t, field, blockers, root } of built) {
    const x = t.x, z = t.z + CITADEL_SPEC.spawnLocalZ;
    const s = field.sample(x, z);
    assert.equal(s.standable, true, `${t.id}: spawn cell is standable`);
    const y = s.height;
    assert.ok(!anyBlockerContains(blockers, x, y + 0.5, z) && !anyBlockerContains(blockers, x, y + 1.4, z), `${t.id}: hero spawn is not inside a wall`);
    const spot = { x, y, z };
    // Facing south (yaw 0): hero forward is (sin yaw, cos yaw) = +z, straight down the avenue to the south gate at local z 247 and the road.
    const fwd = { x: Math.sin(save.pos.yaw), z: Math.cos(save.pos.yaw) };
    assert.ok(fwd.z > 0.99 && Math.abs(fwd.x) < 1e-6, `${t.id}: hero faces the south gate`);
    assert.ok(cameraBoomClear(spot, blockers, 0, 0.32, 10.5), `${t.id}: camera boom from spawn is clear`);
    const cp = Math.cos(0.32), sp = Math.sin(0.32);
    const camX = x, camZ = z - cp * 10.5, camY = y + 2.05 + sp * 10.5;
    assert.ok(!anyBlockerContains(blockers, camX, camY, camZ), `${t.id}: camera sits in the open`);
    // The central monument is at local (0, 0), far behind the spawn (z = 200); the camera is north of the hero and
    // the open south gate (z = 247) lies straight ahead.
    assert.ok(camZ > t.z + 150 && z > camZ, `${t.id}: camera sits north of the hero on the south avenue (cam z ${(camZ - t.z).toFixed(1)})`);
    assert.ok(z < t.z + CITADEL_SPEC.half, `${t.id}: hero spawns inside the walls`);
    void root;
  }
});

test('respawn and fast-travel arrival point is on the drawn floor and not inside a wall in all nine citadels', () => {
  for (const { t, field, blockers } of built) {
    const spot = pickTownArrival(t.x, t.z, t.y, field, blockers);
    assert.ok(spot, `${t.id}: a clear arrival point exists`);
    const s = field.sample(spot!.x, spot!.z);
    assert.equal(s.standable, true, `${t.id}: arrival cell is standable`);
    assert.ok(Math.abs(spot!.y - s.height) < 1e-6, `${t.id}: arrival y is the drawn floor height`);
    assert.ok(!anyBlockerContains(blockers, spot!.x, spot!.y + 0.5, spot!.z) && !anyBlockerContains(blockers, spot!.x, spot!.y + 1.4, spot!.z), `${t.id}: arrival is not inside a wall`);
  }
  // Solid wall geometry is still registered as a camera blocker (a point inside the 500 m curtain wall is blocked).
  const sun = built[3];
  const s = sun.field.sample(sun.t.x + 60, sun.t.z + 247);
  assert.ok(anyBlockerContains(sun.blockers, sun.t.x + 60, s.height + 0.9, sun.t.z + 247), 'curtain wall blocks the camera');
});

test('service NPC feet sit on the drawn floor in all nine citadels', () => {
  for (const { t, root, field, ctx } of built) {
    const before = field.sample(ctx.npcs[0].x, ctx.npcs[0].z).height;
    seatNpcsOnFloor(ctx.npcs, [field], () => 0);
    root.updateMatrixWorld(true);
    for (const n of ctx.npcs as any[]) {
      const s = field.sample(n.x, n.z);
      // The human figure hangs its feet at -NPC_MODEL_FEET_Y inside the NPC group (seating lifts the group by +NPC_MODEL_FEET_Y).
      const feetWorld = root.position.y + n.group.position.y - NPC_MODEL_FEET_Y;
      assert.ok(Math.abs(feetWorld - s.height) < 1e-4, `${t.id} ${n.id}: feet at ${feetWorld.toFixed(3)} vs drawn floor ${s.height.toFixed(3)}`);
      assert.ok(Math.abs(n.y - s.height) < 1e-4, `${t.id} ${n.id}: reported y matches the drawn floor`);
      // The human figure hangs its feet plane at local -NPC_MODEL_FEET_Y inside the NPC group, and every part of
      // the body rests on or above that plane (bind pose; small props may sit 1 cm under in their rest pose).
      const rig = n.rig;
      assert.ok(rig, `${t.id} ${n.id}: human NPC rig missing`);
      assert.ok(Math.abs(rig.group.position.y + NPC_MODEL_FEET_Y) < 1e-6, `${t.id} ${n.id}: feet plane is off the seating offset`);
      let lowest = 1e9;
      for (const m of rig.meshes as THREE.SkinnedMesh[]) {
        m.geometry.computeBoundingBox();
        lowest = Math.min(lowest, m.geometry.boundingBox!.min.y);
      }
      assert.ok(lowest >= -0.012 && lowest <= 0.02, `${t.id} ${n.id}: figure lowest point ${lowest.toFixed(3)} m vs feet plane`);
      void before;
    }
  }
});
