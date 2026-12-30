// Regression tests for the nine redesigned continent citadels (see ART_DIRECTION.md).
// 1. Each continent has its own original design record (name, tradition, shape, landmark, colour set) and the built
//    citadel reports that record.
// 2. The static citadel pieces are merged per material: a few dozen meshes and glow sprites instead of >1000, with a
//    merged triangle budget that stays phone-friendly.
// 3. Every citadel stays a working city: all service NPCs, the daily quest NPC, the holiday handler, the owner banner,
//    the waypoint, the market stalls and the spinning landmarks are still created on the citadel floor.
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
import { buildCitadel, CITADEL_DESIGNS, CITADEL_STYLES } from '../src/world/citadel';
import { CONTINENTS } from '../shared/constants';
import { makeHelpers } from '../src/world/buildings';

function build(id: number, extra: { owner?: any; event?: any } = {}) {
  const g = new THREE.Group();
  const t = { id: 'test_cap_' + id, name: 'Testhold', continent: id, capital: true, x: 0, y: 0, z: 0, desc: '' } as any;
  const ctx: any = { helpers: makeHelpers(), spin: [], npcs: [], ownedTownId: null, owner: extra.owner ?? null, event: extra.event ?? null };
  buildCitadel(g, t, CONTINENTS[id], ctx);
  return { g, ctx };
}

test('nine distinct citadel designs: name, tradition, shape, landmark and colour set differ per continent', () => {
  assert.equal(CITADEL_DESIGNS.length, 9);
  assert.equal(CITADEL_STYLES.length, 9);
  for (const key of ['citadel', 'epithet', 'tradition', 'shape', 'landmark'] as const) {
    const vals = CITADEL_DESIGNS.map((d) => d[key]);
    assert.equal(new Set(vals).size, 9, `duplicate ${key} across citadels`);
    for (const v of vals) assert.ok(v.length > 4, `empty ${key}`);
  }
  const sets = CITADEL_DESIGNS.map((d) => d.colours.join('|'));
  assert.equal(new Set(sets).size, 9, 'two citadels share the same colour set');
  for (const d of CITADEL_DESIGNS) assert.ok(d.colours.length >= 4, `${d.citadel} has too few colours`);
  assert.equal(new Set(CITADEL_STYLES.map((s) => s.wall + ':' + s.roof + ':' + s.tower)).size, 9, 'two citadels share wall/roof/tower style');
});

test('every citadel is merged to a few dozen draw buckets and a cheap sprite count, and reports its design', () => {
  for (let id = 0; id < 9; id++) {
    const { g } = build(id);
    const info = g.userData.citadel;
    assert.equal(info.id, id);
    assert.equal(info.name, CITADEL_DESIGNS[id].citadel);
    assert.equal(info.landmark, CITADEL_DESIGNS[id].landmark);
    assert.ok(info.sourceMeshes >= 900, `continent ${id}: only ${info.sourceMeshes} source pieces`);
    let meshes = 0, sprites = 0, visibleTris = 0;
    g.traverse((o: any) => {
      if (o.isSprite) sprites++;
      else if (o.isMesh) {
        meshes++;
        const geo = o.geometry;
        const n = geo.index ? geo.index.count : geo.attributes.position.count;
        visibleTris += n / 3;
      }
    });
    // Vardfjell (id 0) also carries the 28 manors and the 4-mesh blue magnolia hero tree in the peg square.
    const meshCap = id === 0 ? 134 : 130;
    assert.ok(meshes <= meshCap, `continent ${id}: ${meshes} meshes after merge (expected <= ${meshCap})`);
    assert.ok(sprites <= 34, `continent ${id}: ${sprites} glow sprites (expected <= 34)`);
    // Vardfjell (id 0) carries the manors and the blue magnolia tree; the other eight citadels keep the 95k cap.
    const triCap = id === 0 ? 180000 : 95000;
    assert.ok(visibleTris < triCap, `continent ${id}: ${Math.round(visibleTris)} triangles in the citadel (expected < ${triCap})`);
    assert.ok(info.drawBuckets <= 80, `continent ${id}: ${info.drawBuckets} draw buckets`);
    let lamps = 0;
    g.traverse((o: any) => { if (o.userData && o.userData.lanternMerged) lamps++; });
    assert.ok(lamps >= 14, `continent ${id}: only ${lamps} lantern/brazier positions`);
  }
});

test('every citadel is still a working city: NPCs, daily quest, holiday handler, owner banner, waypoint and spin objects', () => {
  for (let id = 0; id < 9; id++) {
    const { g, ctx } = build(id, { owner: { guildName: 'Test Guild', tax: 3 }, event: { id: 'winter', name: 'Winter Festival', icon: 'snow', palette: [0x66aaff, 0xffffff, 0x224466] } });
    const types = new Set(ctx.npcs.map((n: any) => n.type));
    for (const t of ['job', 'forge', 'bank', 'guild', 'arena', 'healer', 'quest', 'daily', 'holiday', 'stones', 'equipment', 'mailbox']) {
      assert.ok(types.has(t), `continent ${id}: no ${t} NPC`);
    }
    assert.ok(ctx.npcs.length >= 13, `continent ${id}: only ${ctx.npcs.length} NPCs`);
    assert.ok(ctx.npcs.filter((n: any) => n.type === 'quest').length >= 2, `continent ${id}: quest giver missing`);
    for (const n of ctx.npcs) {
      const dx = n.x, dz = n.z;
      assert.ok(Math.abs(dx) < 244.4 && Math.abs(dz) < 244.4, `continent ${id}: NPC ${n.id} is outside the 500 m walls (${dx.toFixed(1)}, ${dz.toFixed(1)})`);
      // the citadel root is placed on the floor (t.y + CITADEL_FLOOR_Y 0.6); NPC groups stand 0.9 above that floor
      assert.ok(Math.abs(n.y - 0.9) < 0.01 && Math.abs(n.group.position.y - 0.9) < 0.01, `continent ${id}: NPC ${n.id} is not on the citadel floor`);
    }
    // owner banner group (with its two text sprites) and the holiday decoration group survive the merge
    const ownerGroup = g.children.find((o: any) => o.userData.decor && Math.abs(o.position.z + 30) < 0.01 && Math.abs(o.position.y - 0.8) < 0.01);
    assert.ok(ownerGroup, `continent ${id}: owner banner group missing`);
    const texts = ownerGroup.children.filter((o: any) => o.isSprite && o.position.y > 12);
    assert.equal(texts.length, 1, `continent ${id}: owner banner text sprite missing`);
    const eventGroup = g.children.find((o: any) => o.userData.decor && o.position.length() < 0.01);
    assert.ok(eventGroup && eventGroup.children.length > 0, `continent ${id}: holiday decor group missing`);
    // the working NPCs only push groups that are attached to the citadel root through the decor parents
    for (const n of ctx.npcs) assert.ok(n.group && n.group.parent === g, `continent ${id}: NPC ${n.id} group is not attached to the citadel`);
  }
});

test('Aetheris (Astral Gate) has the animated floating rings and the Emberreach causeway is not a spin object', () => {
  const a = build(8);
  assert.ok(a.ctx.spin.length >= 6, `Astral Gate spin items: ${a.ctx.spin.length}`);
  for (const s of a.ctx.spin) { let p: any = s.obj; while (p && p !== a.g) p = p.parent; assert.ok(p === a.g, 'spin object must hang under the citadel root'); }
  const e = build(5);
  assert.ok(e.ctx.spin.length <= 2, `Emberreach should have few moving parts, got ${e.ctx.spin.length}`);
});
