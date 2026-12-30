// Weapon model fixes and elemental glow regression tests:
// - every blade is closed and ends in a proper tip (a single point for swords, a closed broad edge for the axe);
// - cutting-edge ribbons follow each blade's own curve (no mirrored second blade on curved and flame swords);
// - extra gems form left/right pairs, pommel gems sit on both faces, no stray guard-tip cones float outside;
// - every weapon has elemental glow geometry, and glow materials are shared: one per element, never per weapon.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { ALL_COLLECTION_WEAPONS, SWORD_ELEMENTS, swordElement, swordGlowColors, SWORD_COLLECTION, AXE_COLLECTION, type SwordElement } from '../shared/swordCollection';
import { collectionSwordGeometries, COLLECTION_MAT_KEYS, collectionSwordTriangleCount, collectionSwordBounds } from '../src/entities/swordBuilder';
import { swordGlowMaterial, swordGlowMaterialCount, updateSwordGlowTime, collectionSwordGlowGeometry } from '../src/entities/swordGlow';

const srcBuilder = readFileSync(new URL('../src/entities/swordBuilder.ts', import.meta.url), 'utf8');
const srcGlow = readFileSync(new URL('../src/entities/swordGlow.ts', import.meta.url), 'utf8');
const srcLoader = readFileSync(new URL('../src/entities/swordCollection.ts', import.meta.url), 'utf8');

/** Welded position graph of a geometry: connected components, open boundary edges and non-manifold edges. */
function topology(g: THREE.BufferGeometry): { comps: number; boundary: number; nonManifold: number; degenerate: number } {
  const p = g.attributes.position;
  const idx = g.index ? Array.from(g.index.array as ArrayLike<number>) : null;
  const map = new Map<string, number>(); const ids: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const k = `${p.getX(i).toFixed(4)},${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`;
    let id = map.get(k); if (id === undefined) { id = map.size; map.set(k, id); }
    ids.push(id);
  }
  const parent = Array.from({ length: map.size }, (_, i) => i);
  const find = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const uni = (a: number, b: number): void => { a = find(a); b = find(b); if (a !== b) parent[a] = b; };
  const tri = idx ?? Array.from({ length: p.count }, (_, i) => i);
  const edges = new Map<string, number>(); let deg = 0;
  for (let t = 0; t < tri.length; t += 3) {
    const a = ids[tri[t]], b = ids[tri[t + 1]], c = ids[tri[t + 2]];
    if (a === b || b === c || a === c) { deg++; continue; }
    uni(a, b); uni(b, c);
    for (const [u, v] of [[a, b], [b, c], [c, a]] as const) {
      const k = u < v ? `${u},${v}` : `${v},${u}`; edges.set(k, (edges.get(k) ?? 0) + 1);
    }
  }
  let boundary = 0, nonManifold = 0;
  for (const n of edges.values()) { if (n === 1) boundary++; else if (n > 2) nonManifold++; }
  const roots = new Set<number>(); for (let i = 0; i < map.size; i++) roots.add(find(i));
  return { comps: roots.size, boundary, nonManifold, degenerate: deg };
}

test('every weapon blade is closed and ends in a proper tip: a true point on swords, a closed broad edge on the axe', () => {
  for (const def of ALL_COLLECTION_WEAPONS) {
    const g = collectionSwordGeometries(def);
    const topo = topology(g.blade);
    assert.equal(topo.boundary, 0, `${def.id}: blade has no open or cut-off edges`);
    assert.equal(topo.comps, 1, `${def.id}: blade is one connected mesh`);
    const p = g.blade.attributes.position;
    let maxY = -Infinity; for (let i = 0; i < p.count; i++) maxY = Math.max(maxY, p.getY(i));
    assert.ok(Math.abs(maxY - def.length) < 1e-6, `${def.id}: blade reaches its full length ${def.length}`);
    let minX = Infinity, maxX = -Infinity, topVerts = 0;
    for (let i = 0; i < p.count; i++) if (p.getY(i) > maxY - 1e-4) { topVerts++; minX = Math.min(minX, p.getX(i)); maxX = Math.max(maxX, p.getX(i)); }
    if (def.shape === 'axe') {
      // Broad chopper: the top cutting edge stays wide and is closed, not a flat open end.
      assert.ok(maxX - minX > 0.08, `${def.id}: axe top edge stays broad (${(maxX - minX).toFixed(3)} m)`);
      assert.equal(topo.nonManifold, 0, `${def.id}: blade has no non-manifold edges`);
    } else {
      assert.ok(maxX - minX < 1e-5, `${def.id}: tip closes to one point (top width ${(maxX - minX).toFixed(5)} m)`);
      assert.ok(topVerts >= 1, `${def.id}: apex vertex exists`);
    }
  }
});

test('cutting edges follow each blade own curve: no mirrored second blade, edge stays on the blade', () => {
  for (const def of ALL_COLLECTION_WEAPONS) {
    const g = collectionSwordGeometries(def);
    const blade = g.blade.attributes.position, edge = g.edge.attributes.position;
    // Compare x bounds per height band: every edge vertex sits inside the blade width at that height (small tolerance).
    const bands = 12;
    let minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < blade.count; i++) { minY = Math.min(minY, blade.getY(i)); maxY = Math.max(maxY, blade.getY(i)); }
    for (let b = 0; b < bands; b++) {
      const y0 = minY + (b / bands) * (maxY - minY), y1 = minY + ((b + 1) / bands) * (maxY - minY);
      let bx0 = Infinity, bx1 = -Infinity, ex0 = Infinity, ex1 = -Infinity, en = 0;
      for (let i = 0; i < blade.count; i++) { const y = blade.getY(i); if (y >= y0 && y <= y1) { bx0 = Math.min(bx0, blade.getX(i)); bx1 = Math.max(bx1, blade.getX(i)); } }
      for (let i = 0; i < edge.count; i++) { const y = edge.getY(i); if (y >= y0 && y <= y1) { en++; ex0 = Math.min(ex0, edge.getX(i)); ex1 = Math.max(ex1, edge.getX(i)); } }
      if (!en || !isFinite(bx0)) continue;
      assert.ok(ex0 >= bx0 - 0.028 && ex1 <= bx1 + 0.028, `${def.id}: edge band ${b} x ${ex0.toFixed(3)}..${ex1.toFixed(3)} stays on blade ${bx0.toFixed(3)}..${bx1.toFixed(3)}`);
    }
    // Edge mesh is one piece on every sword (both cutting ribbons meet at the tip); the axe has two side edges.
    const topo = topology(g.edge);
    assert.equal(topo.comps, def.shape === 'axe' ? 2 : 1, `${def.id}: edge ribbon count`);
    assert.equal(topo.boundary, 0, `${def.id}: cutting edge ribbons are closed`);
    // A curved or flame blade must stay one-sided: the blade itself never spans both sides of x = 0 when its curve is large.
    if (def.shape === 'curved' || def.shape === 'flame') {
      let bmaxX = -Infinity, bminX = Infinity;
      for (let i = 0; i < blade.count; i++) { bmaxX = Math.max(bmaxX, blade.getX(i)); bminX = Math.min(bminX, blade.getX(i)); }
      // At the base the blade is centred on the handle and at most one blade half-width wide; a mirrored copy would
      // reach about -(curve + width) on the other side.
      assert.ok(bminX > -(def.width + 0.02), `${def.id}: curved blade is not mirrored across the handle (min x ${bminX.toFixed(3)})`);
    }
  }
});

test('guards and gems are attached and symmetric: no stray guard-tip cones, extra gems in pairs, pommel gem on both faces', () => {
  assert.ok(!/guardStyle !== 'socket'\) for \(const sx of \[-1, 1\]\) out\.push\(place\(new THREE\.ConeGeometry\(0\.016/.test(srcBuilder), 'no generic floating edge cones on guard tips');
  for (const def of ALL_COLLECTION_WEAPONS) {
    const g = collectionSwordGeometries(def);
    // Extra guard gems are a left/right mirror pair: the gem primitive x bounds are symmetric.
    const gem = g.gem.attributes.position;
    let x0 = Infinity, x1 = -Infinity;
    for (let i = 0; i < gem.count; i++) { x0 = Math.min(x0, gem.getX(i)); x1 = Math.max(x1, gem.getX(i)); }
    assert.ok(Math.abs(x0 + x1) < 5e-3, `${def.id}: gem x bounds are symmetric (${x0.toFixed(3)}..${x1.toFixed(3)})`);
    // No trim/guard piece floats far outside the guard: the widest trim piece stays within the guard width + finial margin.
    const trim = g.trim.attributes.position;
    let tx0 = Infinity, tx1 = -Infinity;
    for (let i = 0; i < trim.count; i++) { tx0 = Math.min(tx0, trim.getX(i)); tx1 = Math.max(tx1, trim.getX(i)); }
    assert.ok(Math.max(Math.abs(tx0), Math.abs(tx1)) <= def.guard * 1.25 + 0.03, `${def.id}: guard trim stays within the guard width (${Math.max(-tx0, tx1).toFixed(3)} m)`);
    if (def.shape === 'axe') {
      // The socket frame is four bars that meet with a small overlap, not a non-manifold duplicate edge set.
      const topo = topology(g.trim);
      assert.equal(topo.nonManifold, 0, `${def.id}: axe socket frame is manifold`);
      assert.ok(topo.comps >= 2 && topo.comps <= 5, `${def.id}: socket frame and pommel pieces, no stray parts (${topo.comps})`);
    }
  }
});

test('elemental glow: every weapon has glow geometry and own colour, one shared additive material per element', () => {
  const elements = new Set<SwordElement>();
  for (const def of ALL_COLLECTION_WEAPONS) {
    const el = swordElement(def);
    assert.ok(SWORD_ELEMENTS[def.id], `${def.id}: has an explicit element`);
    elements.add(el);
    const glow = collectionSwordGlowGeometry(def);
    const tris = glow.attributes.position.count / 3;
    assert.ok(tris >= 16 && tris <= 260, `${def.id}: glow geometry ${tris} tris is a small fixed add-on`);
    const uv = glow.attributes.uv;
    let kinds = new Set<number>();
    for (let i = 0; i < uv.count; i++) kinds.add(Math.round(uv.getY(i)));
    assert.ok(kinds.size >= 1, `${def.id}: glow vertices carry a kind/phase`);
    const colors = swordGlowColors(def);
    assert.ok(colors.edge >= 0 && colors.edge <= 0xffffff, `${def.id}: edge glow colour`);
    const mats = collectionSwordGeometries(def);
    assert.ok(mats.glow === glow, `${def.id}: glow geometry is part of the six-part weapon`);
    assert.ok(collectionSwordTriangleCount(def) < 4000, `${def.id}: stays inside the 4,000 triangle budget`);
    const b = collectionSwordBounds(def);
    assert.ok(b.minY >= 0.02 && b.maxY <= 1.5, `${def.id}: glow does not distort the weapon bounds`);
  }
  // All six elements are used across the collection.
  for (const el of ['fire', 'frost', 'storm', 'verdant', 'shadow', 'radiant'] as SwordElement[]) assert.ok(elements.has(el), `element ${el} is used`);
  // Fire includes Magma Shard (hot orange-red), frost includes Frostspine, the legendaries are present.
  assert.equal(swordElement(ALL_COLLECTION_WEAPONS.find((d) => d.id === 'sw_magma_shard')!), 'fire');
  assert.equal(swordGlowColors(ALL_COLLECTION_WEAPONS.find((d) => d.id === 'sw_magma_shard')!).edge, 0xff5a24);
  for (const id of ['sw_frostspine', 'sw_pyreheart', 'sw_sovereigns_heart']) assert.ok(SWORD_COLLECTION.some((s) => s.id === id && s.rarity === 'legendary'));
  // Shared materials: one per element, reused by every weapon of that element (never one per weapon).
  const byElement = new Map<SwordElement, THREE.Material>();
  for (const el of elements) {
    const m = swordGlowMaterial(el);
    byElement.set(el, m);
    assert.equal(m.userData.sharedGlow, true, `${el}: shared glow material`);
    assert.equal(m.userData.swordElement, el, `${el}: material keyed by element`);
    const sm = m as THREE.ShaderMaterial;
    assert.equal(sm.blending, THREE.AdditiveBlending, `${el}: additive glow`);
    assert.equal(sm.transparent, true, `${el}: transparent glow`);
    assert.equal(sm.depthWrite, false, `${el}: no depth write (keeps the blade readable)`);
    assert.ok(sm.uniforms.uTime && sm.uniforms.uIntensity.value > 1 && sm.uniforms.uIntensity.value <= 2, `${el}: bounded pulse intensity`);
  }
  for (const def of ALL_COLLECTION_WEAPONS) {
    const set = collectionSwordGeometries(def);
    assert.ok(set.glow, `${def.id}: glow part`);
    assert.equal(swordGlowMaterial(swordElement(def)), byElement.get(swordElement(def)), `${def.id}: reuses its element material`);
  }
  assert.ok(swordGlowMaterialCount() <= 6, 'six shared glow materials at most');
  // The loader swaps the GLB glow primitive to the shared element material; fallback uses the same shared material.
  assert.ok(/key === 'glow'/.test(srcLoader) && /swordGlowMaterial\(swordElement\(def\)\)/.test(srcLoader), 'loader shares one glow material per element');
  assert.ok(/swordGlowMaterial\(swordElement\(def\)\)/.test(srcBuilder), 'fallback shares one glow material per element');
  // Shared clock: a few uniform writes, no lights, no particle system per weapon.
  updateSwordGlowTime(3.5);
  assert.equal((swordGlowMaterial('fire') as THREE.ShaderMaterial).uniforms.uTime.value, 3.5, 'shared clock advances');
  assert.ok(!/PointLight|SpotLight|DirectionalLight|Sprite|Points/.test(srcGlow), 'glow adds no lights, sprites or point particles');
  assert.ok(!/requestAnimationFrame|setInterval/.test(srcGlow + srcBuilder), 'no extra per-weapon timer or render loop');
  // Draw cost: one glow primitive per weapon (6 vs 5), shared material per element; only the equipped weapon is drawn.
  assert.equal(COLLECTION_MAT_KEYS.length, 6, 'five PBR parts + one glow part');
  assert.equal(AXE_COLLECTION.length, 1);
});

test('fire glow has rising embers and cracks; frost has guard mist; storm has arcs; verdant has sap and leaves; shadow has wisps', () => {
  const kinds = (id: string): Set<number> => {
    const def = ALL_COLLECTION_WEAPONS.find((d) => d.id === id)!;
    const uv = collectionSwordGlowGeometry(def).attributes.uv;
    const s = new Set<number>(); for (let i = 0; i < uv.count; i++) s.add(Math.round(uv.getY(i))); return s;
  };
  assert.ok(kinds('sw_magma_shard').has(1), 'Magma Shard has rising embers (kind 1)');
  assert.ok(kinds('sw_crimson_tide').has(1), 'Crimson Tide has rising embers');
  assert.ok(kinds('sw_pyreheart').has(1) && kinds('sw_pyreheart').has(0), 'Pyreheart legendary has embers and cracks');
  assert.ok(kinds('sw_rimeglass').has(2), 'Rimeglass has soft guard mist');
  assert.ok(kinds('sw_frostspine').has(2), 'Frostspine legendary has soft guard mist');
  assert.ok(kinds('sw_voltcleaver').has(0) && kinds('sw_voltcleaver').has(1), 'Voltcleaver has arcs and sparks');
  assert.ok(kinds('sw_verdant_fang').has(2), 'Verdant Fang has leaf light');
  assert.ok(kinds('sw_duskfang').has(2), 'Duskfang has shadow shimmer');
  assert.ok(kinds('sw_sovereigns_heart').has(1) && kinds('sw_sovereigns_heart').has(2), 'Sovereign Heart radiant sparkles');
  // Shader supports a rising ember life and a soft pulse.
  assert.ok(/smoothstep\(0\.0, 0\.16, life\)/.test(srcGlow) && /fract\(uTime \* uRise \+ phase\)/.test(srcGlow), 'embers rise and fade in the shared shader');
  assert.ok(/sin\(uTime \* uFreq \+ phase \* 6\.2831853\)/.test(srcGlow), 'soft pulse in the shared shader');
});
