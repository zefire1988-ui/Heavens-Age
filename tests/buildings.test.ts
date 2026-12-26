// Regression tests for the town and citadel look.
// 1. Every building material (walls, gables, roofs, plinths, timber frames, doors, windows of houses and monuments)
//    must carry a colour map and a normal map. The citadel builders run for real here, with a tiny canvas stub so
//    the built-in fallback maps can be drawn, and the audit rejects any colour-only building material that was not
//    explicitly marked as decorative (metal trim, glass, embers, cloth, NPCs).
// 2. No lamp mesh (the glowing core) may be bigger than its iron frame, and no glow sprite may be a giant disc.
import test from 'node:test';
import assert from 'node:assert/strict';

// Minimal 2D canvas stub for the built-in fallback maps (worldTex.fallbackMaps) and the radial glow texture.
const ctx2d: any = new Proxy({}, {
  get: (_t, k) => {
    if (k === 'createImageData') return (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) });
    if (k === 'getImageData') return (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) });
    if (k === 'createRadialGradient' || k === 'createLinearGradient' || k === 'createPattern') return () => ({ addColorStop: () => {} });
    if (k === 'measureText') return () => ({ width: 0 });
    return () => {};
  },
  set: () => true
});
(globalThis as any).document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => ctx2d }), createElementNS: () => ({ style: {}, addEventListener: () => {}, removeEventListener: () => {} }) };

import * as THREE from 'three';
import { buildCitadel } from '../src/world/citadel';
import { CONTINENTS } from '../shared/constants';
import { makeHelpers, makeBuildingMats, buildHouse, addLantern, auditBuildingMaterials, auditLanterns, auditGlows } from '../src/world/buildings';

function citadel(id: number): THREE.Group {
  const g = new THREE.Group();
  const t = { id: 'test_cap_' + id, name: 'Testhold', continent: id, capital: true, x: 0, y: 0, z: 0, desc: '' } as any;
  const c = CONTINENTS[id];
  buildCitadel(g, t, c, { helpers: makeHelpers(), spin: [], npcs: [], ownedTownId: null, owner: null, event: null });
  return g;
}

test('every citadel building material has a colour map and a normal map on every continent', () => {
  for (let id = 0; id < 9; id++) {
    const g = citadel(id);
    const a = auditBuildingMaterials(g);
    assert.deepEqual(a.issues, [], `continent ${id}: ${a.issues.join('; ')}`);
    assert.equal(a.unregistered, 0, `continent ${id} has ${a.unregistered} meshes with a colour-only, unmarked material`);
    assert.ok(a.textured >= 80, `continent ${id}: only ${a.textured} textured building meshes`);
    const kinds = new Set(a.rows.filter((r) => r.kind).map((r) => r.kind!.split(':')[0]));
    for (const k of ['wall', 'cliff', 'roof', 'wood']) assert.ok(kinds.has(k), `continent ${id}: no textured ${k} material`);
    for (const r of a.rows) if (r.kind) assert.ok(r.map && r.normalMap, `continent ${id}: ${r.key} lacks a map`);
  }
});

test('Vardfjell citadel: the great hall, houses, gables, windows and trim are all textured or explicitly plain', () => {
  const a = auditBuildingMaterials(citadel(0));
  const byKind = (k: string): number => a.rows.filter((r) => r.kind === k).reduce((n, r) => n + r.meshes, 0);
  assert.ok(byKind('wall') >= 25, `wall meshes: ${byKind('wall')}`);
  assert.ok(byKind('roof') >= 20, `roof meshes: ${byKind('roof')}`);
  assert.ok(byKind('wood') >= 60, `timber meshes: ${byKind('wood')}`);
  assert.ok(byKind('cliff') >= 60, `stone meshes: ${byKind('cliff')}`);
  // The old plain brown pillar material (0x8a5a32) must not be left untextured anywhere.
  const pillars = a.rows.filter((r) => r.colour === '#8a5a32');
  assert.ok(pillars.length === 0 || pillars.every((r) => r.kind === 'wood'), 'plain pillar box found');
});

test('town houses use the same textured building set', () => {
  const H = makeHelpers();
  const g = new THREE.Group();
  const mats = makeBuildingMats(H, 'town_test', { wall: 0x8a7458, stone: 0x5a6674, roof: 0x5a3a2a, glassGlow: 0xffd58a });
  for (const roofKind of ['gable', 'dome', 'spire', 'flat'] as const) buildHouse(g, H, mats, { w: 12, d: 9, h: 6, roofKind });
  const a = auditBuildingMaterials(g);
  assert.deepEqual(a.issues, []);
  assert.ok(a.textured >= 80, `textured town meshes: ${a.textured}`);
});

test('no lantern or brazier mesh is bigger than its iron frame, in every citadel', () => {
  for (let id = 0; id < 9; id++) {
    const g = citadel(id);
    const r = auditLanterns(g);
    assert.deepEqual(r.issues, [], `continent ${id}: ${r.issues.join('; ')}`);
    assert.ok(r.count >= 14, `continent ${id}: only ${r.count} lanterns/braziers found`);
  }
});

test('lantern audit rejects an oversized core and a giant glow', () => {
  const H = makeHelpers();
  const g = new THREE.Group();
  const l = addLantern(g, H, 0, 0, 0, 1, 0xffc878);
  assert.deepEqual(auditLanterns(g).issues, [], 'a normal lantern passes');
  // Blow the core up to twice the frame size: the audit must report it.
  const core = l.children.find((c) => c.userData.lampPart === 'core') as THREE.Mesh;
  core.scale.set(6, 6, 6);
  const bad = auditLanterns(g);
  assert.equal(bad.count, 1);
  assert.ok(bad.issues.some((s) => s.includes('bigger than its frame')), bad.issues.join('; '));
  // And a huge glow sprite is reported too.
  const g2 = new THREE.Group();
  const l2 = addLantern(g2, H, 0, 0, 0, 1, 0xffc878);
  (l2.children.find((c) => (c as THREE.Sprite).isSprite) as THREE.Sprite).scale.set(20, 20, 1);
  assert.ok(auditLanterns(g2).issues.some((s) => s.includes('glow sprite')), 'giant glow is reported');
});

test('no giant glow discs are left in the citadels', () => {
  for (let id = 0; id < 9; id++) {
    const g = citadel(id);
    const r = auditGlows(g, 8);
    assert.deepEqual(r.issues, [], `continent ${id}: ${r.issues.join('; ')}`);
  }
});
