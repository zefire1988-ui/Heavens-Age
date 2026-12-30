// Town 4K look regression tests:
// 1. No tree grows inside any citadel or on the ground around its walls: no conifer in any holiday event, no town
//    conifer builder, and the scenery tree scatter excludes the whole capital plateau (wilderness trees stay).
// 2. The citadel build is stable (same piece, bucket and triangle counts on a second build) and stays inside the
//    phone-friendly mesh, sprite and triangle budgets.
// 3. Every citadel surface is registered for the 4K town maps (stone, paving, roof, wood, plaster, metal, cloth);
//    the shared map set is applied to materials without cloning, and the tier picks 4K on desktop high/ultra and
//    the 1024 light set on low/medium (phones).
// 4. The committed texture files exist at 4096 px (4K set) and 1024 px (light set) inside a small byte budget.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

// Minimal 2D canvas stub for the built-in fallback maps and generated banner/sign maps.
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
(globalThis as any).document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => ctx2d }), createElementNS: () => ({ style: {}, addEventListener: () => {}, removeEventListener: () => {} }) };

import * as THREE from 'three';
import { buildCitadel } from '../src/world/citadel';
import { CONTINENTS } from '../shared/constants';
import { TOWN_FLATS, CAPITAL_PLATEAU } from '../shared/world-data';
import { inTownTreeClear, TOWN_TREE_CLEAR_RADIUS } from '../src/core/spawnRules';
import { applyTownTexMaps, townTexTierFor, TOWN_TEX_NAMES, useTownTex, type TownTexMaps } from '../src/core/townTex4k';
import { makeHelpers } from '../src/world/buildings';

const WINTER = { id: 'winter', name: 'Winter Holidays', icon: 'snow', palette: [0xeaf6ff, 0xffd75a, 0xb83a2a] };

function build(id: number, extra: { owner?: any; event?: any } = {}) {
  const g = new THREE.Group();
  const t = { id: 'test_cap_' + id, name: 'Testhold', continent: id, capital: true, x: 0, y: 0, z: 0, desc: '' } as any;
  const ctx: any = { helpers: makeHelpers(), spin: [], npcs: [], ownedTownId: null, owner: extra.owner ?? null, event: extra.event ?? null };
  buildCitadel(g, t, CONTINENTS[id], ctx);
  g.updateMatrixWorld(true);
  return { g, ctx };
}

test('no citadel has a tree: no conifer in any holiday event, no town conifer builder', () => {
  for (let id = 0; id < 9; id++) {
    for (const event of [WINTER, { id: 'newyear', name: 'New Year', icon: 'x', palette: [0xffd75a, 0xffffff] }]) {
      const { g } = build(id, { event });
      let conifers = 0;
      g.traverse((o: any) => { if (o.userData && o.userData.conifer) conifers++; });
      assert.equal(conifers, 0, `continent ${id} event ${event.id}: a town conifer is still built`);
      const ev = g.children.find((o: any) => o.userData.decor && o.position.length() < 0.01) as THREE.Group;
      assert.ok(ev && ev.children.length > 0, `continent ${id} event ${event.id}: holiday group missing`);
      // The winter centrepiece is a crystal and lantern piece, not a tree.
      const lanterns = ev.children.filter((o: any) => o.userData.lantern) as THREE.Group[];
      assert.ok(lanterns.length >= 8, `continent ${id} event ${event.id}: festival lantern posts missing`);
    }
  }
  const citadelSrc = readFileSync(new URL('../src/world/citadel.ts', import.meta.url), 'utf8');
  assert.ok(!/ctx\.conifer/.test(citadelSrc), 'citadel still builds a festival conifer');
  assert.ok(!/festival tree/i.test(citadelSrc), 'citadel still mentions a festival tree');
  const worldSrc = readFileSync(new URL('../src/world/world.ts', import.meta.url), 'utf8');
  assert.ok(!/makeTownConifer/.test(worldSrc), 'town conifer builder is still in world.ts');
  assert.ok(!/conifer:\s*\(parent/.test(worldSrc), 'world still passes a conifer builder to the citadel');
  assert.ok(/inTownTreeClear\(tx, tz\)/.test(worldSrc), 'tree scatter must use the town tree keep-out check');
});

test('tree keep-out covers every citadel square and its whole plateau; wilderness trees stay outside', () => {
  const capitals = TOWN_FLATS.filter((t) => t.capital);
  assert.equal(capitals.length, 9, 'expected nine capital citadels');
  for (const t of capitals) {
    // Inside the 500 m square, its walls, the gate aprons and the whole outer plateau ring: no trees.
    for (const [lx, lz] of [[0, 0], [0, 246], [250, 0], [250, 250], [-250, 250], [0, 300], [0, t.r1 - 0.5], [t.r1 - 0.5, 0]] as [number, number][]) {
      assert.equal(inTownTreeClear(t.x + lx, t.z + lz), true, `${t.id}: tree allowed at local (${lx}, ${lz})`);
    }
    // Wilderness beyond the plateau rim: trees are allowed again.
    const out = t.r1 + 1;
    assert.equal(inTownTreeClear(t.x + out, t.z), false, `${t.id}: tree blocked in the wilderness at ${out} m`);
    assert.equal(inTownTreeClear(t.x, t.z - out), false, `${t.id}: tree blocked in the wilderness at ${out} m`);
  }
  // The plateau rim is well outside the wall corners (250, 250 -> 353.6 m) and covers the wall view.
  assert.ok(CAPITAL_PLATEAU.r1 > Math.hypot(250, 250) + 60, 'capital plateau must clear the wall view');
  // Small towns keep their 90 m ring (unchanged).
  const small = TOWN_FLATS.filter((t) => !t.capital);
  assert.ok(small.length > 0, 'expected small towns');
  for (const t of small.slice(0, 3)) {
    assert.equal(inTownTreeClear(t.x + TOWN_TREE_CLEAR_RADIUS - 1, t.z), true);
    assert.equal(inTownTreeClear(t.x + TOWN_TREE_CLEAR_RADIUS + 1, t.z), false);
  }
});

test('citadel build is stable and stays inside the phone-friendly mesh, sprite and triangle budgets', () => {
  for (let id = 0; id < 9; id++) {
    // Static citadel budget (the same count as citadel.test): no holiday decor or owner banner.
    const base = build(id);
    ints_ok: {
      let meshes = 0, sprites = 0, tris = 0;
      base.g.traverse((o: any) => {
        if (o.isSprite) sprites++;
        else if (o.isMesh) { meshes++; const geo = o.geometry; tris += (geo.index ? geo.index.count : geo.attributes.position.count) / 3; }
      });
      // Vardfjell (id 0) also carries the 28 manors and the 4-mesh blue magnolia hero tree in the peg square.
      assert.ok(meshes <= (id === 0 ? 134 : 130), `continent ${id}: ${meshes} meshes after merge`);
      assert.ok(sprites <= 34, `continent ${id}: ${sprites} glow sprites`);
      // Vardfjell (id 0) carries the manors and the magnolia tree; the other eight citadels keep the 95k cap.
      assert.ok(tris < (id === 0 ? 215000 : 95000), `continent ${id}: ${Math.round(tris)} triangles`);
      assert.ok(base.g.userData.citadel.drawBuckets <= 80, `continent ${id}: ${base.g.userData.citadel.drawBuckets} draw buckets`);
      break ints_ok;
    }
    // A second identical build (with the winter event and an owner banner) must give the same result.
    const opts = { event: WINTER, owner: { guildName: 'Test Guild', tax: 3 } };
    const a = build(id, opts), b = build(id, opts);
    assert.deepEqual(b.g.userData.citadel, a.g.userData.citadel, `continent ${id}: citadel stats changed between builds`);
    const snapshot = (g: THREE.Group) => {
      let meshes = 0, sprites = 0, tris = 0; const keys: string[] = [];
      g.traverse((o: any) => {
        if (o.isSprite) sprites++;
        else if (o.isMesh) {
          meshes++;
          const geo = o.geometry; tris += (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
          if (o.userData.merged) keys.push(`${o.material.uuid}:${o.userData.mergedCount}`);
        }
      });
      return { meshes, sprites, tris: Math.round(tris), source: keys.length };
    };
    const sa = snapshot(a.g), sb = snapshot(b.g);
    assert.deepEqual(sb, sa, `continent ${id}: mesh/sprite/triangle counts changed between builds`);
  }
});

test('every citadel surface carries the 4K town map set and the maps are shared, not cloned, per material', () => {
  const { g } = build(0, { event: WINTER });
  const kinds = new Set<string>();
  g.traverse((o: any) => { if (o.isMesh && o.material && o.material.userData) kinds.add(o.material.userData.__townTex || o.material.userData.__bld || ''); });
  for (const n of TOWN_TEX_NAMES) assert.ok(kinds.has(n), `Vardfjell citadel has no surface registered for the ${n} town map`);
  for (const n of ['stone', 'paving', 'roof', 'wood', 'plaster', 'metal']) assert.ok(kinds.has(n), `missing ${n}`);
  assert.equal(townTexTierFor('high'), '4k');
  assert.equal(townTexTierFor('ultra'), '4k');
  assert.equal(townTexTierFor('medium'), '1k');
  assert.equal(townTexTierFor('low'), '1k');

  const mk = (): THREE.Texture => { const t = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1); t.needsUpdate = true; return t; };
  const maps: TownTexMaps = { d: mk(), n: mk(), r: mk() };
  const a = new THREE.MeshStandardMaterial({ color: 0x808080 });
  const b = new THREE.MeshStandardMaterial({ color: 0x808080 });
  const use = (mat: THREE.MeshStandardMaterial, opts = {}) => applyTownTexMaps({ mat, name: 'stone', normalScale: 1, keepColour: false, repeat: 4, ...opts }, maps);
  useTownTex(a, 'stone'); use(a);
  use(b); // second material gets the very same texture objects: one GPU copy per map for the whole citadel
  assert.equal(a.map, maps.d); assert.equal(a.normalMap, maps.n); assert.equal(a.roughnessMap, maps.r);
  assert.equal(b.map, maps.d); assert.equal(b.normalMap, maps.n); assert.equal(b.roughnessMap, maps.r);
  assert.equal(a.userData.__townTex, 'stone');
  const base = new THREE.MeshStandardMaterial({ color: 0x808080 }).color.r;
  assert.ok(Math.abs(a.color.r - base / 0.75) < 1e-6, 'a material without a world map gets the 1/0.75 detail compensation once');
  const once = a.color.r;
  use(a);
  assert.equal(a.color.r, once, 'detail compensation is applied only once');
  // A banner keeps its own emblem colour map: only the cloth normal and roughness are added.
  const banner = new THREE.MeshPhysicalMaterial({ map: mk() });
  const own = banner.map;
  applyTownTexMaps({ mat: banner, name: 'cloth', normalScale: 0.9, keepColour: true, repeat: 1 }, maps);
  assert.equal(banner.map, own, 'banner colour map must stay');
  assert.equal(banner.normalMap, maps.n);
  assert.equal(banner.roughnessMap, maps.r);
});

function webpSize(file: string): { w: number; h: number } {
  const b = readFileSync(file);
  if (b.toString('ascii', 12, 16) === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
  if (b.toString('ascii', 12, 16) === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
  throw new Error(`unexpected WebP header in ${file}`);
}

test('town 4K maps are committed at 4096 px (light set 1024/512 px) and stay inside a mobile-safe byte budget', () => {
  const root = path.resolve(new URL('../public/town4k', import.meta.url).pathname);
  let total4k = 0, total1k = 0;
  for (const name of TOWN_TEX_NAMES) {
    for (const k of ['d', 'n', 'r']) {
      const f4 = path.join(root, '4k', `${name}_${k}.webp`);
      const f1 = path.join(root, '1k', `${name}_${k}.webp`);
      const s4 = webpSize(f4), s1 = webpSize(f1);
      assert.deepEqual(s4, { w: 4096, h: 4096 }, `${name}_${k}: 4K map is not 4096 px`);
      const lightSide = name === 'cloth' ? 512 : 1024;
      assert.deepEqual(s1, { w: lightSide, h: lightSide }, `${name}_${k}: light map is not ${lightSide} px`);
      total4k += statSync(f4).size; total1k += statSync(f1).size;
    }
  }
  assert.ok(total4k <= 8 * 1024 * 1024, `desktop 4K set is ${(total4k / 1048576).toFixed(2)} MB (limit 8 MB)`);
  assert.ok(total1k <= 1.5 * 1024 * 1024, `phone light set is ${(total1k / 1048576).toFixed(2)} MB (limit 1.5 MB)`);
});
