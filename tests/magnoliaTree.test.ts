// Vardfjell peg-square hero tree: placement in citadel 0 only, exact yard-centre, footprint block and budget.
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

import * as THREE from 'three';
import { buildCitadel } from '../src/world/citadel';
import { makeHelpers } from '../src/world/buildings';
import { CONTINENTS, TOWN_PLACES, townWorld } from '../shared/constants';
import { CITADEL_FLOOR_Y } from '../shared/world-data';
import { CITADEL_SPEC, CITADEL_PAVING_TOP, TRAINING_YARD_CENTER, MAGNOLIA_PLANTER_RADIUS } from '../shared/citadelSpec';
import { buildCitadelField } from '../src/world/citadelField';

const place = TOWN_PLACES.find((p) => p.id === 'hearthvale')!;
const pos = townWorld(place.ox, place.oz, 0);
const t = { id: place.id, name: place.name, continent: 0, capital: true, x: pos.x, y: place.y, z: pos.z, desc: '' } as any;

function buildCitadelAt(id: number) {
  const root = new THREE.Group();
  root.position.set(t.x, t.y, t.z);
  const ctx: any = { helpers: makeHelpers(), spin: [], npcs: [], ownedTownId: null, owner: null, event: null };
  buildCitadel(root, t, CONTINENTS[id], ctx);
  root.updateMatrixWorld(true);
  return root;
}

const root0 = buildCitadelAt(0);
const Y = CITADEL_SPEC.trainingYard;
const cx = (Y.x0 + Y.x1) / 2, cz = (Y.z0 + Y.z1) / 2;
const tree = root0.getObjectByName('magnolia-tree') as THREE.Group | undefined;

test('blue magnolia tree sits in Vardfjell citadel 0 only, centred exactly on the training yard bounds', () => {
  assert.ok(tree, 'the first citadel has the magnolia tree');
  assert.equal(cx, 158); assert.equal(cz, -68);
  assert.equal(TRAINING_YARD_CENTER.x, cx); assert.equal(TRAINING_YARD_CENTER.z, cz);
  assert.equal(tree!.position.x, cx, 'tree x is the exact middle of the training yard x bounds');
  assert.equal(tree!.position.z, cz, 'tree z is the exact middle of the training yard z bounds');
  assert.equal(tree!.position.x, (Y.x0 + Y.x1) / 2);
  assert.equal(tree!.position.z, (Y.z0 + Y.z1) / 2);
  assert.equal(tree!.position.y, CITADEL_PAVING_TOP, 'tree sits on the sand pad surface');
  assert.equal(tree!.userData.decor, true, 'decor group is left on its own (not folded into the citadel merge)');
  // Every other citadel (id 1..8) has no magnolia tree.
  for (let id = 1; id < 9; id++) {
    const r = buildCitadelAt(id);
    assert.equal(r.getObjectByName('magnolia-tree'), undefined, `citadel ${id} must not have the magnolia tree`);
  }
});

test('tree planter and trunk footprint block the floor field in citadel 0 only; the rest of the yard stays walkable', () => {
  const field = buildCitadelField({ x: t.x, z: t.z, y: t.y, manors: true });
  const F = t.y + CITADEL_FLOOR_Y;
  const centre = field.sample(t.x + cx, t.z + cz);
  assert.equal(centre.standable, false, 'tree centre blocks walking through the trunk');
  for (const [ox, oz] of [[0, 0], [0.8, 0], [-2.5, 0], [0, 4.0], [4.2, 4.2]]) {
    const s = field.sample(t.x + cx + ox, t.z + cz + oz);
    assert.equal(s.standable, false, `planter footprint blocks at offset (${ox}, ${oz})`);
  }
  // Just outside the outer ring radius and across the rest of the peg square is open floor.
  const out = field.sample(t.x + cx + MAGNOLIA_PLANTER_RADIUS + 0.4, t.z + cz);
  assert.equal(out.standable, true, 'paving just outside the ring is walkable');
  assert.ok(Math.abs(out.height - F) < 1e-6);
  for (const [ox, oz] of [[cx - 18, cz], [cx + 18, cz - 8], [cx + 10, cz + 16], [Y.x0 + 3, Y.z0 + 3], [Y.x1 - 3, Y.z1 - 3]]) {
    const s = field.sample(t.x + ox, t.z + oz);
    assert.ok(s.standable && Math.abs(s.height - F) < 1e-6, `rest of the peg square stays walkable at (${ox}, ${oz})`);
  }
  // Other citadels (manors false) keep the same yard centre open: no footprint block outside citadel 0.
  const other = buildCitadelField({ x: t.x, z: t.z, y: t.y });
  const s = other.sample(t.x + cx, t.z + cz);
  assert.ok(s.standable && Math.abs(s.height - F) < 1e-6, 'citadel 0 block does not leak into other citadels');
});

test('magnolia tree is phone-friendly: 4 shared materials/meshes, merged blossoms, baked vertex colour, 4K town maps', () => {
  const meshes: THREE.Mesh[] = [];
  let lights = 0;
  tree!.traverse((o: any) => { if (o.isMesh) meshes.push(o); if (o.isLight) lights++; });
  assert.equal(lights, 0, 'no new real-time lights');
  assert.equal(meshes.length, 4, 'four meshes (bark, stone planter, soil, merged blossoms)');
  const mats = new Set(meshes.map((m) => m.material));
  assert.equal(mats.size, 4, 'four shared materials, no per-flower material');
  const byName = (n: string): THREE.Mesh => meshes.find((m) => m.name === n)!;
  const bark = byName('magnolia-bark'), stone = byName('magnolia-planter-stone');
  const soil = byName('magnolia-planter-soil'), bloom = byName('magnolia-blossoms');
  assert.equal((bark.material as any).userData.__townTex, 'wood', 'bark uses the shared 4K wood map');
  assert.equal((stone.material as any).userData.__townTex, 'stone', 'ring planter and pebbles use the shared 4K stone map');
  assert.equal((soil.material as any).userData.__townTex, 'paving', 'soil uses the shared 4K paving map');
  const bm = bloom.material as THREE.MeshStandardMaterial;
  assert.equal(bm.vertexColors, true, 'blossom colour is baked in vertex colour');
  assert.equal(bm.map, null, 'no per-flower texture');
  assert.ok(bloom.geometry.getAttribute('color'), 'blossom mesh carries baked vertex colours');
  for (const m of meshes) {
    assert.ok(m.geometry.index, `${m.name}: indexed merged geometry`);
    assert.equal(m.userData.noCamBlock, true, `${m.name}: tree does not clamp the hero orbit camera`);
    m.geometry.computeBoundingBox();
  }
  // Crown reads as a landmark: wider than the yard centre and well above the 0.9 m peg fence.
  bloom.geometry.computeBoundingBox();
  const bb = bloom.geometry.boundingBox!;
  // Tall, full landmark: ~16.5 m tall, ~25 m canopy; it still clears the yard edges (24 m from the centre).
  assert.ok(bb.max.y > 14, `tall crown well above the fence (top ${bb.max.y.toFixed(1)} m)`);
  assert.ok(bb.max.x - bb.min.x > 20 && bb.max.z - bb.min.z > 20, 'wide canopy, much wider than the yard centre');
  assert.ok(Math.max(bb.max.x, -bb.min.x, bb.max.z, -bb.min.z) < 14, 'canopy stays inside the 60 x 48 m peg square');
  assert.ok(bb.min.y < 0.5, 'fallen petals lie on the soil and paving');
  const stats = tree!.userData.magnolia;
  assert.ok(stats.blossoms >= 650, `dense blossom canopy (${stats.blossoms})`);
  assert.ok(stats.buds >= 60, `many buds (${stats.buds})`);
  assert.ok(stats.petals >= 300, `abundant fallen petals (${stats.petals})`);
  assert.equal(stats.drawCalls, 4);
  assert.ok(stats.triangles < 75000, `triangle budget stays mobile-safe (${stats.triangles})`);
  assert.ok(stats.triangles > 20000, `tree has real detail (${stats.triangles})`);
  console.log(`magnolia tree: ${stats.triangles} tris, ${stats.drawCalls} draw calls, ${stats.blossoms} blossoms, ${stats.buds} buds, ${stats.petals} fallen petals`);
});
