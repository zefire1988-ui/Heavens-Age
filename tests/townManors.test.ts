// Vardfjell (first citadel) manors: placement rules, walkable field blocking, flush ground, shared materials and cost.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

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
import { ROLE_BUILDINGS } from '../src/world/citadelLayout';
import { buildManor } from '../src/world/townManors';
import {
  CITADEL_SPEC, COURT_PROPS, ROLE_DOOR, TERRACES as SPEC_TERRACES, MANORS, manorFootprint, manorContains,
  roleFootprint, footprintGap, type ManorSpec
} from '../shared/citadelSpec';
import { buildCitadelField } from '../src/world/citadelField';

const place = TOWN_PLACES.find((p) => p.id === 'hearthvale')!;
const pos = townWorld(place.ox, place.oz, 0);
const t = { id: place.id, name: place.name, continent: 0, capital: true, x: pos.x, y: place.y, z: pos.z, desc: '' } as any;

function buildCapital(id: number) {
  const p = TOWN_PLACES.find((q) => q.capital && q.continent === id) ?? place;
  const w = townWorld(p.ox, p.oz, 0);
  const town = { id: p.id, name: p.name, continent: id, capital: true, x: w.x, y: p.y, z: w.z, desc: '' } as any;
  const root = new THREE.Group(); root.position.set(town.x, town.y, town.z);
  buildCitadel(root, town, CONTINENTS[id], { helpers: makeHelpers(), spin: [], npcs: [], ownedTownId: null, owner: null, event: null } as any);
  root.updateMatrixWorld(true);
  const field = buildCitadelField({ x: town.x, z: town.z, y: town.y, manors: id === 0 });
  return { root, town, field };
}

type Rect = { x0: number; x1: number; z0: number; z1: number };
const rect = (x0: number, x1: number, z0: number, z1: number): Rect => ({ x0, x1, z0, z1 });
const hits = (a: Rect, b: Rect, pad = 0): boolean => a.x0 - pad < b.x1 && a.x1 + pad > b.x0 && a.z0 - pad < b.z1 && a.z1 + pad > b.z0;
const hitsCircle = (a: Rect, cx: number, cz: number, r: number): boolean => {
  const x = Math.max(a.x0, Math.min(cx, a.x1)), z = Math.max(a.z0, Math.min(cz, a.z1));
  return Math.hypot(x - cx, z - cz) < r;
};

/** Everything in Vardfjell a manor must stay clear of, as footprints in citadel-local coordinates. */
function reserved(): { rects: { r: Rect; name: string }[]; circles: { x: number; z: number; r: number; name: string }[] } {
  const rects: { r: Rect; name: string }[] = [];
  const circles: { x: number; z: number; r: number; name: string }[] = [];
  // Avenue carriageways with kerbs and lamp lines.
  rects.push({ r: rect(-13.6, 13.6, -245, 245), name: 'north-south avenue' });
  rects.push({ r: rect(-245, 245, -13.6, 13.6), name: 'east-west avenue' });
  // Grand court and the four open plazas.
  circles.push({ x: 0, z: 0, r: 35, name: 'grand court' });
  for (const p of [{ x: 110, z: -100, r: 12 }, { x: 86, z: 68, r: 13 }, { x: -85, z: 100, r: 15 }, { x: -85, z: -58, r: 13 }]) circles.push({ ...p, name: 'plaza' });
  // Role buildings and the walking path from each doorway to its avenue.
  for (const d of ROLE_BUILDINGS) {
    rects.push({ r: roleFootprint(d), name: `role building ${d.type}` });
    const swap = Math.abs(Math.abs(d.ry) - Math.PI / 2) < 1e-6;
    const hz = (swap ? d.w : d.d) / 2;
    const nx = Math.sin(d.ry), nz = Math.cos(d.ry);
    const dx = d.x + nx * (hz + 0.2), dz = d.z + nz * (hz + 0.2);
    const ex = d.x + nx * (hz + 24), ez = d.z + nz * (hz + 24);
    rects.push({ r: rect(Math.min(dx, ex) - 3, Math.max(dx, ex) + 3, Math.min(dz, ez) - 3, Math.max(dz, ez) + 3), name: `door path ${d.type}` });
  }
  // Keep, chapel, landmark, owned guildhouse site.
  const keep = CITADEL_SPEC.keep, chapel = CITADEL_SPEC.chapel, lm = CITADEL_SPEC.landmark;
  rects.push({ r: rect(keep.x - 9.5, keep.x + 9.5, keep.z - 8, keep.z + 8), name: 'keep' });
  rects.push({ r: rect(chapel.x - 7.5, chapel.x + 7.5, chapel.z - 8.5, chapel.z + 8.5), name: 'chapel' });
  rects.push({ r: rect(lm.x - 9, lm.x + 9, lm.z - 9, lm.z + 9), name: 'landmark plaza' });
  rects.push({ r: rect(-50, -26, 137, 163), name: 'owned guildhouse site' });
  // Terraces with their halls and stairs, training yard, outer bailey, garden, service quarter.
  const g = SPEC_TERRACES.guild, tl = SPEC_TERRACES.templeLow;
  rects.push({ r: rect(g.x0, g.x1, g.z0, g.z1), name: 'guild terrace' });
  rects.push({ r: rect(tl.x0, tl.x1, tl.z0, tl.z1), name: 'temple terrace' });
  const Y = CITADEL_SPEC.trainingYard, B = CITADEL_SPEC.outerBailey, G = CITADEL_SPEC.garden;
  rects.push({ r: rect(Y.x0, Y.x1, Y.z0, Y.z1), name: 'training yard' });
  rects.push({ r: rect(B.x0, B.x1, B.z0, B.z1), name: 'outer bailey' });
  rects.push({ r: rect(G.x0, G.x1, G.z0, G.z1), name: 'garden' });
  rects.push({ r: rect(70, 130, 114, 134), name: 'service quarter' });
  // Gatehouses and their inner approach.
  rects.push({ r: rect(-22, 22, 232, 250), name: 'north gate' });
  rects.push({ r: rect(-22, 22, -252, -232), name: 'south gate' });
  rects.push({ r: rect(232, 250, -22, 22), name: 'east gate' });
  rects.push({ r: rect(-250, -232, -22, 22), name: 'west gate' });
  // Avenue street furniture: statues, braziers, banners, lanterns, benches and planters.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    rects.push({ r: rect(sx * 15 - 1.6, sx * 15 + 1.6, sz * 45 - 1.6, sz * 45 + 1.6), name: 'avenue statue' });
    rects.push({ r: rect(sx * 17 - 1.4, sx * 17 + 1.4, sz * 17 - 1.4, sz * 17 + 1.4), name: 'court brazier' });
    rects.push({ r: rect(sx * 23 - 1.8, sx * 23 + 1.8, sz * 23 - 1.8, sz * 23 + 1.8), name: 'court banner' });
  }
  for (const sx of [-1, 1]) for (const z of [86, 186]) {
    rects.push({ r: rect(sx * 12.9 - 1.5, sx * 12.9 + 1.5, z - 1.5, z + 1.5), name: 'avenue lantern' });
    rects.push({ r: rect(sx * 12.9 - 1.5, sx * 12.9 + 1.5, -z - 1.5, -z + 1.5), name: 'avenue lantern' });
  }
  for (const sz of [-1, 1]) for (const x of [86, 186]) {
    rects.push({ r: rect(x - 1.5, x + 1.5, sz * 12.9 - 1.5, sz * 12.9 + 1.5), name: 'avenue lantern' });
    rects.push({ r: rect(-x - 1.5, -x + 1.5, sz * 12.9 - 1.5, sz * 12.9 + 1.5), name: 'avenue lantern' });
  }
  for (const sx of [-1, 1]) for (const z of [62, 158]) rects.push({ r: rect(sx * 15.2 - 1.5, sx * 15.2 + 1.5, z - 1.4, z + 1.4), name: 'avenue bench' });
  for (const sz of [-1, 1]) for (const x of [62, 158]) rects.push({ r: rect(x - 1.4, x + 1.4, sz * 15.2 - 1.5, sz * 15.2 + 1.5), name: 'avenue bench' });
  for (const [px, pz, alongZ] of [[-150, -75, false], [-118, -118, true], [134, -104, false], [196, 30, true], [-150, 160, false], [-60, 162, true]] as [number, number, boolean][]) {
    const hx = alongZ ? 0.8 : 4.5, hz = alongZ ? 4.5 : 0.8;
    rects.push({ r: rect(px - hx, px + hx, pz - hz, pz + hz), name: 'planter' });
  }
  // Teleport crystal, stalls, well, waystone and the central monument (inside the court circle, listed for clarity).
  const cr = COURT_PROPS.teleportCrystal;
  circles.push({ x: cr.x, z: cr.z, r: cr.r + 2, name: 'teleport crystal' });
  return { rects, circles };
}

test('manors spec: 28 houses of both kinds, inside the walls, off each other, off every road and town landmark', () => {
  assert.ok(MANORS.length >= 24 && MANORS.length <= 32, `manor count ${MANORS.length}`);
  const kinds = new Set(MANORS.map((m) => m.kind));
  assert.ok(kinds.has('medieval') && kinds.has('gothic'), 'both medieval and Gothic manors exist');
  for (const k of ['medieval', 'gothic'] as const) assert.ok(MANORS.filter((m) => m.kind === k).length >= 10, `at least 10 ${k} manors`);
  const res = reserved();
  const inner = CITADEL_SPEC.innerHalf;
  for (let i = 0; i < MANORS.length; i++) {
    const m = MANORS[i];
    // Orientations are neat: each door faces an avenue (ry is a multiple of pi/2) and the house sits within the walls.
    assert.ok(Math.abs(m.ry / (Math.PI / 2) - Math.round(m.ry / (Math.PI / 2))) < 1e-9, `manor ${i}: ry faces an avenue`);
    const f = manorFootprint(m);
    assert.ok(f.x0 >= -inner + 6 && f.x1 <= inner - 6 && f.z0 >= -inner + 6 && f.z1 <= inner - 6, `manor ${i} (${m.x},${m.z}) inside the walls`);
    assert.ok(m.w >= 10 && m.w <= 16 && m.d >= 8 && m.d <= 12, `manor ${i}: modest footprint ${m.w}x${m.d}`);
    for (const r of res.rects) assert.ok(!hits(f, r.r), `manor ${i} (${m.kind} at ${m.x},${m.z}) overlaps ${r.name}`);
    for (const c of res.circles) assert.ok(!hitsCircle(f, c.x, c.z, c.r), `manor ${i} (${m.kind} at ${m.x},${m.z}) overlaps ${c.name}`);
    // The door faces the avenue: the point 2.5 m in front of the facade sits on the house's lane side, away from town centre.
    const nx = Math.sin(m.ry), nz = Math.cos(m.ry);
    const frontX = m.x + nx * (m.d / 2 + 2.5), frontZ = m.z + nz * (m.d / 2 + 2.5);
    const toLane = Math.abs(nx) > 0.5 ? Math.abs(frontX) < Math.abs(m.x) : Math.abs(frontZ) < Math.abs(m.z);
    assert.ok(toLane, `manor ${i} door faces the avenue`);
    // Spacing: >= 3 m between any two manors.
    for (let j = i + 1; j < MANORS.length; j++) {
      assert.ok(footprintGap(f, manorFootprint(MANORS[j])) >= 3, `manor ${i} and ${j} are at least 3 m apart`);
    }
  }
});

test('Vardfjell build: manors are flush on the floor, block walking, and keep the avenue lanes, role doors and court open', () => {
  const { root, town, field } = buildCapital(0);
  const props = root.userData.groundProps as { name: string; gap: number; x: number; z: number }[];
  const med = props.filter((p) => p.name === 'manor-medieval'), got = props.filter((p) => p.name === 'manor-gothic');
  assert.equal(med.length, MANORS.filter((m) => m.kind === 'medieval').length, 'all medieval manors audited');
  assert.equal(got.length, MANORS.filter((m) => m.kind === 'gothic').length, 'all Gothic manors audited');
  for (const p of [...med, ...got]) assert.ok(Math.abs(p.gap) <= 0.002, `manor at (${p.x.toFixed(1)},${p.z.toFixed(1)}) flush: gap ${(p.gap * 1000).toFixed(1)} mm`);
  const floor = town.y + CITADEL_FLOOR_Y;
  const out = { height: 0, standable: true };
  for (const m of MANORS) {
    // The whole footprint blocks walking at house height.
    field.sample(town.x + m.x, town.z + m.z, out);
    assert.equal(out.standable, false, `manor at (${m.x},${m.z}) blocks the hero`);
    assert.ok(out.height >= floor + 6, 'blocked at wall height');
    field.sample(town.x + m.x + Math.cos(m.ry) * (m.w / 2 - 0.4), town.z + m.z - Math.sin(m.ry) * (m.w / 2 - 0.4), out);
    assert.equal(out.standable, false, 'manor edge inside the footprint blocks');
    // 2.5 m in front of the door is open floor: the lane-side strip stays walkable.
    field.sample(town.x + m.x + Math.sin(m.ry) * (m.d / 2 + 2.5), town.z + m.z + Math.cos(m.ry) * (m.d / 2 + 2.5), out);
    assert.ok(out.standable && Math.abs(out.height - floor) < 1e-6, 'walkable strip in front of the manor');
  }
  // Avenue lanes stay open from the court to the walls on both axes at 5 m either side of the centre line.
  for (const s of [-5, 0, 5]) {
    for (let d = 40; d <= 230; d += 10) {
      for (const [x, z] of [[s, d], [s, -d], [d, s], [-d, s]]) {
        field.sample(town.x + x, town.z + z, out);
        assert.ok(out.standable && Math.abs(out.height - floor) <= 0.002, `avenue lane open at (${x},${z})`);
      }
    }
  }
  // Every role building doorway is still open: the cell just inside the 2.0 m doorway is walkable.
  for (const def of ROLE_BUILDINGS) {
    for (const m of MANORS) assert.ok(!manorContains(m, def.x, def.z, Math.max(def.w, def.d) / 2), `${def.type} is clear of manors`);
    const x = def.x + Math.sin(def.ry) * (def.d / 2 - ROLE_DOOR.wall - 0.2), z = def.z + Math.cos(def.ry) * (def.d / 2 - ROLE_DOOR.wall - 0.2);
    field.sample(town.x + x, town.z + z, out);
    assert.ok(out.standable, `${def.type} doorway path open`);
  }
});

test('manors only in Vardfjell: the other eight citadels are unchanged and still under their triangle cap', () => {
  for (const id of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const { root } = buildCapital(id);
    const props = root.userData.groundProps as { name: string }[];
    assert.equal(props.filter((p) => p.name.startsWith('manor-')).length, 0, `citadel ${id} has no manors`);
    let tris = 0;
    root.traverse((o: any) => { if (o.isMesh) { const g = o.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3; } });
    assert.ok(tris < 95000, `citadel ${id} keeps its triangle budget (${Math.round(tris)})`);
  }
});

test('manor look and cost: Gothic is taller than medieval, and both reuse the citadel materials and merge buckets', () => {
  const { root } = buildCapital(0);
  const info = root.userData.citadel;
  // Same draw buckets, mesh count and sprites as before the manors: no new material, light or sprite was added.
  assert.equal(info.drawBuckets, 31, 'draw buckets unchanged (manors fold into the existing material buckets)');
  let meshes = 0, sprites = 0, tris = 0, treeMeshes = 0;
  // Materials of the merged static meshes only (decor groups, NPCs and sprites add their own separate materials).
  const mergedMats = new Set<string>();
  root.traverse((o: any) => {
    if (o.isSprite) sprites++;
    else if (o.isMesh) {
      let inTree = false;
      for (let p = o; p; p = p.parent) if (p.name === 'magnolia-tree') { inTree = true; break; }
      if (inTree) { treeMeshes++; return; } // the peg-square blue magnolia decor group is counted separately below
      meshes++; if (o.userData.merged) mergedMats.add(o.material.uuid);
      const g = o.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
    }
  });
  assert.equal(meshes, 127, 'citadel mesh count outside the tree decor group is unchanged after the merge');
  assert.equal(treeMeshes, 4, 'the peg-square blue magnolia tree adds its own 4-mesh decor group');
  assert.equal(sprites, 15, 'no new glow sprites');
  assert.ok(tris < 140000, `Vardfjell triangles outside the tree ${Math.round(tris)} stay under the 140k cap`);
  // The merged static citadel uses exactly the same 31 material buckets as before: the manors add no material at all.
  assert.equal(mergedMats.size, info.drawBuckets, 'one material per merged bucket, unchanged');
  // The manor pieces reuse the town-4K registered materials (plaster wall, dressed stone, slate roof, timber, door...).
  let textured = 0;
  root.traverse((o: any) => {
    if (o.isMesh && o.userData.merged && o.material.userData && o.material.userData.__townTex) textured++;
  });
  assert.ok(textured >= 8, `town-4K textured merged buckets in use (${textured})`);
});

test('manor geometry: medieval stone-and-timber and taller Gothic stone with spires and pinnacles', () => {
  const src = readFileSync(new URL('../src/world/townManors.ts', import.meta.url), 'utf8');
  for (const k of ['pointed', 'buttress', 'pinnacle', 'fl', 'timber-framed', 'roseWindow', 'gothicWindow']) assert.ok(src.includes(k), `builder includes ${k}`);
  const H = makeHelpers();
  const mat = (col: number) => H.mat('t' + col, col);
  const M: any = {
    house: { wall: mat(1), timber: mat(2), door: mat(3) }, stone: mat(4), roof: mat(5), glass: mat(6),
    iron: mat(7), trim: mat(8), dark: mat(9), timber: mat(2), door: mat(3), snow: mat(10)
  };
  const root = new THREE.Group();
  const measure = (kind: 'medieval' | 'gothic') => {
    const g = buildManor(H, M, root, { kind, x: 0, z: 0, w: 13, d: 10, ry: 0 } as ManorSpec);
    let minY = Infinity, maxY = -Infinity, n = 0;
    g.updateMatrixWorld(true);
    g.traverse((o: any) => {
      if (!o.isMesh || o.geometry.type !== 'BoxGeometry') return;
      n++;
      const p = o.geometry.attributes.position;
      // Box corners in world space (braces use small tilts; use the real matrix so the bounds are exact).
      const v = new THREE.Vector3();
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
        if (v.y < minY) minY = v.y; if (v.y > maxY) maxY = v.y;
      }
    });
    return { minY, maxY, meshes: n };
  };
  const med = measure('medieval'), got = measure('gothic');
  // Group local y 0 is the citadel floor (CITADEL_FLOOR_Y); measure heights above that floor.
  const medH = med.maxY - CITADEL_FLOOR_Y, gotH = got.maxY - CITADEL_FLOOR_Y;
  assert.ok(Math.abs(med.minY - CITADEL_FLOOR_Y) < 0.01, `medieval manor base sits on the floor (min y ${(med.minY - CITADEL_FLOOR_Y).toFixed(3)})`);
  assert.ok(Math.abs(got.minY - CITADEL_FLOOR_Y) < 0.01, `Gothic manor base sits on the floor (min y ${(got.minY - CITADEL_FLOOR_Y).toFixed(3)})`);
  assert.ok(medH > 8, `medieval manor height ${medH.toFixed(1)} m`);
  assert.ok(gotH > 13, `Gothic manor height ${gotH.toFixed(1)} m`);
  assert.ok(gotH > medH + 2, 'Gothic manor rises above the medieval one for the skyline');
  assert.ok(med.meshes > 60 && got.meshes > 70, `both manors carry real detail (${med.meshes} and ${got.meshes} pieces)`);
});
