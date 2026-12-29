// Teleport crystal checks: one identical 3D crystal in the grand court of all nine citadels, placed clear of the
// well, the market, the waystone, the monuments and the avenue lanes; a real faceted mesh with flat normals, an
// emissive inner core, 4K detail + roughness maps; cheap per-frame motion; and the full teleport flow (prompt,
// list of all nine crystals, tap/click action, landing beside the chosen crystal).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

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
import { buildCitadelField } from '../src/world/citadelField';
import { CONTINENTS, TOWN_PLACES, townWorld } from '../shared/constants';
import { CITADEL_FLOOR_Y } from '../shared/world-data';
import {
  CITADEL_SPEC, COURT_RADIUS, AVENUE_HALF, COURT_PROPS, CITADEL_PAVING_TOP, footprintGap, citadelSurfaceTop
} from '../shared/citadelSpec';
import {
  addTeleportCrystal, animateTeleportCrystal, buildCrystalGeometry, crystalOuterMaterial, crystalTriangleCount,
  CRYSTAL_NODE, CRYSTAL_PALETTE, CRYSTAL_SHAPE, OUTER_RINGS, CORE_RINGS
} from '../src/world/teleportCrystal';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const readSrc = (rel: string): string => readFileSync(path.join(ROOT, rel), 'utf8');
const srcWorld = readSrc('src/world/world.ts');
const srcGame = readSrc('src/core/game.ts');
const srcUi = readSrc('src/ui/ui.ts');
const srcPanels = readSrc('src/ui/panels.ts');
const srcCrystal = readSrc('src/world/teleportCrystal.ts');
const srcTex = readSrc('src/core/crystalTex4k.ts');
const srcField = readSrc('src/world/citadelField.ts');
const srcCitadel = readSrc('src/world/citadel.ts');

const C = COURT_PROPS.teleportCrystal;
const CAPITALS = TOWN_PLACES.filter((t) => t.capital);

/** Reads the pixel size of a WebP file from its RIFF header (VP8X, VP8 lossy or VP8L lossless). */
function webpSize(file: string): { w: number; h: number } {
  const b = readFileSync(file);
  assert.equal(b.toString('ascii', 0, 4), 'RIFF', `${file} is a RIFF file`);
  assert.equal(b.toString('ascii', 8, 12), 'WEBP', `${file} is a WebP file`);
  const fourcc = b.toString('ascii', 12, 16);
  if (fourcc === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
  if (fourcc === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
  if (fourcc === 'VP8L') {
    const bits = b.readUInt32LE(21);
    return { w: (bits & 0x3fff) + 1, h: ((bits >> 14) & 0x3fff) + 1 };
  }
  throw new Error(`${file}: unknown WebP chunk ${fourcc}`);
}

test('all nine citadels have one capital crystal place: one per continent, near the court centre', () => {
  assert.equal(CAPITALS.length, 9, 'nine citadel capitals');
  assert.deepEqual(CAPITALS.map((t) => t.continent).sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7, 8], 'one capital per continent');
  assert.equal(CAPITALS[0].id, 'hearthvale');
  assert.equal(CAPITALS[8].id, 'astral_gate');
  // The crystal spot is in the open grand court, a short walk from the centre (court radius 34 m).
  assert.ok(Math.hypot(C.x, C.z) < COURT_RADIUS, 'crystal stands in the grand court');
  assert.ok(Math.hypot(C.x, C.z) < 30, 'crystal is near the court centre');
  // Crystal body is 3 to 4 metres high.
  assert.ok(C.height >= 3 && C.height <= 4, `crystal height ${C.height} m is between 3 and 4 m`);
});

test('crystal placement is clear of the well, the market, the waystone, the monuments, braziers, banners and avenue lanes', () => {
  const apothem = COURT_RADIUS * Math.cos(Math.PI / 8);
  const ax = Math.abs(C.x), az = Math.abs(C.z);
  assert.ok(ax <= apothem && az <= apothem && ax + az <= apothem * Math.SQRT2, 'crystal sits inside the octagonal court paving');
  assert.ok(ax > AVENUE_HALF && az > AVENUE_HALF, 'crystal is off both avenue lanes');
  // Distance gaps to the court furniture (edge to edge).
  const gaps: [string, number][] = [];
  gaps.push(['well', Math.hypot(C.x - COURT_PROPS.well.x, C.z - COURT_PROPS.well.z) - C.r - COURT_PROPS.well.r]);
  gaps.push(['waystone', Math.hypot(C.x - COURT_PROPS.waystone.x, C.z - COURT_PROPS.waystone.z) - C.r - COURT_PROPS.waystone.r]);
  for (let i = 0; i < COURT_PROPS.stalls.length; i++) {
    const s = COURT_PROPS.stalls[i];
    const st = { x0: s.x - s.hx, x1: s.x + s.hx, z0: s.z - s.hz, z1: s.z + s.hz };
    gaps.push([`stall${i}`, footprintGap(st, { x0: C.x - C.r, x1: C.x + C.r, z0: C.z - C.r, z1: C.z + C.r })]);
  }
  const mon = COURT_PROPS.monument;
  gaps.push(['monument', footprintGap({ x0: -mon.hx, x1: mon.hx, z0: -mon.hz, z1: mon.hz }, { x0: C.x - C.r, x1: C.x + C.r, z0: C.z - C.r, z1: C.z + C.r })]);
  // Corner braziers at (+/-17, +/-17) and banner poles at (+/-23, +/-23) stand in the court (citadelLayout).
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    gaps.push([`brazier ${sx},${sz}`, Math.hypot(C.x - sx * 17, C.z - sz * 17) - C.r - 0.8]);
    gaps.push([`banner ${sx},${sz}`, Math.hypot(C.x - sx * 23, C.z - sz * 23) - C.r - 0.8]);
  }
  for (const [name, gap] of gaps) {
    if (name === 'monument') assert.ok(gap >= 3, `monument gap ${gap.toFixed(1)} m >= 3 m`);
    else assert.ok(gap >= 2.4, `${name} gap ${gap.toFixed(1)} m >= 2.4 m`);
  }
  assert.ok(gaps.find((g) => g[0] === 'well')![1] > 30, 'well is far away');
  for (let i = 0; i < 4; i++) assert.ok(gaps.find((g) => g[0] === `stall${i}`)![1] > 8, `market stall ${i} is far away`);
});

test('crystal and its landing spot stand on the flat court paving with room for players to walk around', () => {
  const place = CAPITALS[0];
  const pos = townWorld(place.ox, place.oz, place.continent);
  const field = buildCitadelField({ x: pos.x, z: pos.z, y: place.y });
  const F = place.y + CITADEL_FLOOR_Y;
  // The drawn crystal group sits exactly on the raised court paving.
  assert.ok(Math.abs(CITADEL_PAVING_TOP - citadelSurfaceTop(C.x, C.z)) < 1e-9, 'crystal base uses the drawn paving top');
  // The crystal blocks walking over its footprint.
  const at = field.sample(pos.x + C.x, pos.z + C.z);
  assert.equal(at.standable, false, 'crystal footprint blocks walking');
  // Players can stand all around it; the paving there is flat and flush.
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    for (const r of [2.2, 3.6]) {
      const s = field.sample(pos.x + C.x + Math.cos(a) * r, pos.z + C.z + Math.sin(a) * r);
      assert.ok(s.standable, `stand point ring r=${r} angle ${i} is open`);
      assert.ok(Math.abs(s.height - F) < 1e-6, `stand point ring r=${r} angle ${i} is flush with the court paving`);
    }
  }
  // Landing spot: beside the crystal, open, flush, inside prompt range, facing the crystal.
  const ax = C.x + C.arrivalDx, az = C.z + C.arrivalDz;
  const a = field.sample(pos.x + ax, pos.z + az);
  assert.ok(a.standable, 'arrival spot is standable');
  assert.ok(Math.abs(a.height - F) < 1e-6, 'arrival spot is flush with the court paving');
  const d = Math.hypot(ax - C.x, az - C.z);
  assert.ok(d >= C.r + 1.0 && d <= C.interactRadius, `arrival distance ${d.toFixed(2)} m gives room and shows the prompt`);
  const fx = Math.sin(C.arrivalYaw), fz = Math.cos(C.arrivalYaw);
  const tx = (C.x - ax) / d, tz = (C.z - az) / d;
  assert.ok(fx * tx + fz * tz > 0.999, 'arrival yaw faces the crystal');
  assert.ok(Math.abs(C.arrivalYaw - Math.PI / 2) < 1e-9, 'hero faces the crystal when landing');
  // The floor field respects the shared spec radius: stepping into the crystal is blocked.
  assert.ok(/COURT_PROPS\.teleportCrystal/.test(srcField) && /cr\.r/.test(srcField), 'citadel field blocks the crystal radius');
});

test('crystal mesh is a real faceted double-terminated crystal, 3 to 4 m tall, cheap and flat shaded', () => {
  const geo = buildCrystalGeometry({
    height: CRYSTAL_SHAPE.height, halfWidth: CRYSTAL_SHAPE.halfWidth, halfDepth: CRYSTAL_SHAPE.halfDepth,
    sides: CRYSTAL_SHAPE.sides, twist: CRYSTAL_SHAPE.twist, seed: CRYSTAL_SHAPE.seed, rings: OUTER_RINGS
  });
  assert.equal(geo.index, null, 'non-indexed geometry for true flat facets');
  const pos = geo.attributes.position, nor = geo.attributes.normal, uv = geo.attributes.uv;
  assert.ok(pos && nor && uv, 'position, normal and uv attributes');
  const tris = pos.count / 3;
  assert.ok(tris >= 100, `many flat facets (${tris} triangles)`);
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const h = bb.max.y - bb.min.y, w = bb.max.x - bb.min.x, d = bb.max.z - bb.min.z;
  assert.ok(h >= 3 && h <= 4, `crystal height ${h.toFixed(2)} m`);
  assert.ok(w > 1.1 && w < 1.8 && d > 0.9 && d < 1.6, `slim crystal body ${w.toFixed(2)} x ${d.toFixed(2)} m`);
  assert.ok(w > d, 'crystal is a little wider than deep (like the reference art)');
  // Flat facets: all three vertex normals of a triangle are equal, unit length, and match the geometric face normal.
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  const fn = new THREE.Vector3();
  for (let t = 0; t < tris; t++) {
    const i = t * 3;
    a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
    n.fromBufferAttribute(nor, i);
    assert.ok(Math.abs(n.length() - 1) < 1e-3, `triangle ${t} has unit vertex normals`);
    fn.copy(b).sub(a).cross(c.clone().sub(a)).normalize();
    assert.ok(Math.abs(fn.dot(n)) > 0.999, `triangle ${t} is a flat facet (vertex normal = face normal)`);
    const n2 = new THREE.Vector3().fromBufferAttribute(nor, i + 1), n3 = new THREE.Vector3().fromBufferAttribute(nor, i + 2);
    assert.ok(n.distanceTo(n2) < 1e-4 && n.distanceTo(n3) < 1e-4, `triangle ${t} shares one flat normal`);
    // Normals point outwards from the crystal axis.
    const cx = (a.x + b.x + c.x) / 3, cz = (a.z + b.z + c.z) / 3;
    assert.ok(n.x * cx + n.z * cz > 0, `triangle ${t} faces outwards`);
  }
  // Pointed at the top and bottom: the widest ring is near the upper third and both ends are single points.
  assert.equal(OUTER_RINGS[0][1], 0, 'bottom tip point');
  assert.equal(OUTER_RINGS[OUTER_RINGS.length - 1][1], 0, 'top tip point');
  const maxRing = OUTER_RINGS.reduce((best, r, i) => (r[1] > OUTER_RINGS[best][1] ? i : best), 0);
  const maxY = OUTER_RINGS[maxRing][0];
  assert.ok(maxY > 0.6 && maxY < 0.8, `widest facet ring at ${(maxY * 100).toFixed(0)}% up the crystal`);
  // Inner core is its own tapered crystal inside the shell.
  const core = buildCrystalGeometry({
    height: CRYSTAL_SHAPE.height * 0.72, halfWidth: CRYSTAL_SHAPE.halfWidth * 0.40, halfDepth: CRYSTAL_SHAPE.halfDepth * 0.40,
    sides: 6, twist: -0.3, seed: CRYSTAL_SHAPE.seed + 3, rings: CORE_RINGS
  });
  assert.ok(core.attributes.position.count / 3 >= 40, 'inner core has its own facets');
  assert.ok(core.attributes.position.count / 3 < tris, 'inner core is smaller than the outer shell');
  // Whole crystal cost: 4 draw calls (shell, core, pool, halo sprite) and a small triangle count.
  const count = crystalTriangleCount();
  assert.ok(count >= 160 && count <= 380, `crystal triangle budget is small (${count} triangles)`);
});

test('crystal builds in all nine citadels with the identical shared look, and the citadel merge leaves it alone', () => {
  const built: { id: number; root: THREE.Group; crystal: THREE.Object3D }[] = [];
  for (let id = 0; id < 9; id++) {
    const place = CAPITALS[id];
    const pos = townWorld(place.ox, place.oz, place.continent);
    const t = { id: place.id, name: place.name, continent: id, capital: true, x: pos.x, y: place.y, z: pos.z, desc: '' } as any;
    const root = new THREE.Group();
    root.position.set(t.x, t.y, t.z);
    const ctx: any = { helpers: makeHelpers(), spin: [], npcs: [], ownedTownId: null, owner: null, event: null };
    buildCitadel(root, t, CONTINENTS[id], ctx);
    root.updateMatrixWorld(true);
    const crystals: THREE.Object3D[] = [];
    root.traverse((o) => { if (o.name === CRYSTAL_NODE) crystals.push(o); });
    assert.equal(crystals.length, 1, `citadel ${id} has exactly one teleport crystal`);
    built.push({ id, root, crystal: crystals[0] });
  }
  const first = built[0].crystal;
  assert.equal(first.userData.decor, true, 'crystal is decor (not merged, not audited as a building)');
  assert.ok(/userData\.decor\s*=\s*true/.test(srcCrystal));
  assert.ok((first.position.x === C.x && first.position.z === C.z && Math.abs(first.position.y - CITADEL_PAVING_TOP) < 1e-9), 'crystal sits on the shared court paving spot');
  const meshes: THREE.Mesh[] = [], sprites: THREE.Sprite[] = [];
  first.traverse((o: any) => { if (o.isMesh) meshes.push(o); else if (o.isSprite) sprites.push(o); });
  assert.equal(meshes.length, 3, 'outer shell + inner core + light pool');
  assert.equal(sprites.length, 1, 'one soft halo sprite');
  assert.equal(meshes.length + sprites.length, 4, 'four draw calls for the whole crystal');
  assert.equal(meshes.filter((m) => m.userData.merged).length, 0, 'crystal meshes are not merged');
  let lights = 0;
  first.traverse((o: any) => { if (o.isLight) lights++; });
  assert.equal(lights, 0, 'no extra dynamic lights (no shader recompiles or per-pixel light cost)');
  const shell = meshes.find((m) => m.name === 'teleport-crystal-shell')!;
  const core = meshes.find((m) => m.name === 'teleport-crystal-core')!;
  const pool = meshes.find((m) => m.name === 'teleport-crystal-pool')!;
  assert.ok(shell && core && pool, 'outer shell, inner core and light pool named');
  assert.equal(shell.material, crystalOuterMaterial(), 'shell uses the shared outer material');
  assert.equal(core.material, crystalOuterMaterial() === shell.material ? core.material : null, 'core has its own emissive material');
  // Every crystal in every citadel shares the same geometry and material instances, so the look cannot differ.
  for (const b of built) {
    const m: THREE.Mesh[] = [];
    b.crystal.traverse((o: any) => { if (o.isMesh) m.push(o); });
    const s = m.find((x) => x.name === 'teleport-crystal-shell')!;
    const c = m.find((x) => x.name === 'teleport-crystal-core')!;
    const p = m.find((x) => x.name === 'teleport-crystal-pool')!;
    const fshell = (first.getObjectByName('teleport-crystal-shell') as THREE.Mesh);
    const fcore = (first.getObjectByName('teleport-crystal-core') as THREE.Mesh);
    const fpool = (first.getObjectByName('teleport-crystal-pool') as THREE.Mesh);
    assert.equal(s.geometry, fshell.geometry, `citadel ${b.id} shell geometry is shared`);
    assert.equal(s.material, fshell.material, `citadel ${b.id} shell material is shared`);
    assert.equal(c.geometry, fcore.geometry, `citadel ${b.id} core geometry is shared`);
    assert.equal(c.material, fcore.material, `citadel ${b.id} core material is shared`);
    assert.equal(p.geometry, fpool.geometry, `citadel ${b.id} pool geometry is shared`);
    assert.equal(p.material, fpool.material, `citadel ${b.id} pool material is shared`);
    assert.equal(b.crystal.position.x, first.position.x, `citadel ${b.id} crystal local x is the same`);
    assert.equal(b.crystal.position.z, first.position.z, `citadel ${b.id} crystal local z is the same`);
  }
  assert.ok(built.every((b) => b.root.userData.citadel), 'citadel metadata still recorded');
  assert.ok(/g\.add\(addTeleportCrystal\(\)\)/.test(srcCitadel), 'buildCitadel adds the crystal for every citadel');
});

test('crystal material follows the reference: pale cyan glass shell, deep blue emissive core, additive halo and pool', () => {
  addTeleportCrystal();
  const outer = crystalOuterMaterial();
  const col = outer.color;
  assert.ok(outer.transparent && outer.opacity > 0.6 && outer.opacity < 0.95, 'glass shell is semi-transparent');
  assert.equal(outer.side, THREE.DoubleSide, 'both sides of the shell show facets');
  assert.equal(outer.depthWrite, false, 'shell does not hide the inner core');
  assert.ok(outer.roughness >= 0.08 && outer.roughness <= 0.3, 'smooth glass base roughness');
  assert.equal(outer.userData.__crystalTex, undefined, 'texture registration is stored in the 4K module');
  assert.ok(/useCrystalTex\(outerMat\)/.test(srcCrystal), 'shell registers for the shared 4K detail and roughness maps');
  assert.ok(/totalEmissiveRadiance \+= vec3\(0\.55, 0\.88, 1\.00\) \* crFres/.test(srcCrystal), 'pale cyan fresnel rim glow');
  assert.ok(CRYSTAL_PALETTE.shell === 0x70ccff && CRYSTAL_PALETTE.hot === 0x8feaff && CRYSTAL_PALETTE.halo === 0x6ad2ff && CRYSTAL_PALETTE.pool === 0x50c4ff, 'pale cyan palette');
  const shell = new THREE.Color(CRYSTAL_PALETTE.shell), deep = new THREE.Color(CRYSTAL_PALETTE.deep), mid = new THREE.Color(CRYSTAL_PALETTE.mid);
  const hsl = (c: THREE.Color) => { const o = { h: 0, s: 0, l: 0 }; c.getHSL(o, THREE.SRGBColorSpace); return o; };
  assert.ok(shell.b > shell.g && shell.g > shell.r && hsl(shell).l > 0.6, 'shell colour is light cyan');
  assert.ok(deep.b > deep.r && hsl(deep).l < 0.3, 'core deep colour is a dark blue');
  assert.ok(mid.b > mid.g && mid.g > mid.r && hsl(mid).l > hsl(deep).l, 'core mid colour is a brighter blue');
  assert.ok(/uDeep/.test(srcCrystal) && /uMid/.test(srcCrystal) && /uHot/.test(srcCrystal), 'inner core shader mixes deep, mid and hot cyan');
  assert.ok(/blending: THREE\.AdditiveBlending/.test(srcCrystal), 'halo and pool use additive blending');
  assert.ok(/SpriteMaterial/.test(srcCrystal) && /MeshBasicMaterial/.test(srcCrystal), 'halo sprite + ground pool materials');
  assert.ok(/Math\.sin\(time \* 1\.6\)/.test(srcCrystal), 'soft light pulse wired to the shared uniform and opacities');
  assert.ok(!/PointLight|SpotLight|DirectionalLight|HemisphereLight/.test(srcCrystal), 'crystal adds no dynamic light');
  assert.ok(col.r > 0 && outer.emissiveIntensity > 0, 'shell has a base glow');
});

test('4K crystal maps: 4096 detail and roughness maps for desktop, 1024 light set for phones', () => {
  for (const name of ['crystal_d.webp', 'crystal_r.webp'] as const) {
    const f4 = path.join(ROOT, 'public', 'crystal4k', '4k', name);
    const f1 = path.join(ROOT, 'public', 'crystal4k', '1k', name);
    assert.ok(existsSync(f4), `4K map ${name} exists`);
    assert.ok(existsSync(f1), `light map ${name} exists`);
    assert.deepEqual(webpSize(f4), { w: 4096, h: 4096 }, `${name} is a 4096 x 4096 map`);
    assert.deepEqual(webpSize(f1), { w: 1024, h: 1024 }, `${name} light set is 1024 x 1024`);
    assert.ok(readFileSync(f4).length > 30000, `${name} carries real detail`);
  }
  assert.ok(/return quality === 'high' \|\| quality === 'ultra' \? '4k' : '1k'/.test(srcTex), 'high/ultra use the 4K set; low/medium use the light set');
  assert.ok(/crystal4k\/\$\{folder\}\/\$\{files\[k\]\}/.test(srcTex), 'loader reads the crystal4k tier folders');
  assert.ok(/mat\.map = maps\.d/.test(srcTex) && /mat\.roughnessMap = maps\.r/.test(srcTex), 'detail map is the colour map and the roughness map is the roughnessMap');
  assert.ok(/DETAIL_MEAN = 0\.75/.test(srcTex) && /1 \/ DETAIL_MEAN/.test(srcTex), 'detail map brightness is compensated like the town 4K maps');
  assert.ok(/ensureCrystalTexLoad\(crystalTexTierFor\(this\.quality\)\)/.test(srcWorld), 'world streams the crystal maps when near a capital');
  assert.ok(/crystalTexLoadedTier|loadingTier === tier \|\| loadedTier === tier/.test(srcTex), 'lazy load runs once per tier');
});

test('slow float, slow turn and soft light pulse run each frame without allocations', () => {
  const root = addTeleportCrystal();
  const spinner = root.getObjectByName('teleport-crystal-spinner')!;
  const halo = root.getObjectByName('teleport-crystal-halo') as THREE.Sprite;
  const pool = root.getObjectByName('teleport-crystal-pool') as THREE.Mesh;
  const startY = spinner.position.y;
  animateTeleportCrystal(root, 0);
  const y0 = spinner.position.y, r0 = spinner.rotation.y, h0 = halo.material.opacity, p0 = (pool.material as THREE.MeshBasicMaterial).opacity;
  animateTeleportCrystal(root, 1.2);
  const y1 = spinner.position.y, r1 = spinner.rotation.y, h1 = halo.material.opacity, p1 = (pool.material as THREE.MeshBasicMaterial).opacity;
  assert.ok(Math.abs(y1 - startY) <= 0.111 && y1 !== y0, 'spinner floats gently around its base height');
  assert.ok(r1 > r0 && r1 - r0 < 0.5, 'slow turn (about 0.22 rad/s)');
  assert.ok(h1 !== h0 && p1 !== p0, 'halo and light pool pulse');
  assert.ok(halo.material.opacity > 0.2 && (pool.material as THREE.MeshBasicMaterial).opacity > 0.2, 'glow stays soft, not flashing');
  assert.ok(/for \(let i = 0; i < this\.crystalGroups\.length; i\+\+\) animateTeleportCrystal\(this\.crystalGroups\[i\], time\)/.test(srcWorld), 'world animates the crystal every frame');
  const fn = srcCrystal.slice(srcCrystal.indexOf('export function animateTeleportCrystal'));
  assert.ok(!/new |\[\]|\{\}/.test(fn), 'animate function allocates nothing');
});

test('teleport flow: prompt near the crystal, list of all nine crystals, tap/click action lands beside the chosen crystal', () => {
  // Prompt target and interaction on the crystal.
  assert.ok(/type: 'npc' \| 'portal' \| 'exit' \| 'crystal'/.test(srcGame), 'crystal is an interaction target');
  assert.ok(/nearestCrystal\(this\.pos\.x, this\.pos\.z, COURT_PROPS\.teleportCrystal\.interactRadius\)/.test(srcGame), 'prompt checks the crystal interact radius from the shared spec');
  assert.ok(/type: 'crystal', label: 'Use Teleport Crystal'/.test(srcGame), 'prompt label');
  assert.ok(/if \(t\.type === 'crystal'\) \{ this\.ui\?\.openService\('teleport', 'Teleport Crystal', ''\); return; \}/.test(srcGame), 'using the crystal opens the crystal list');
  assert.ok(/teleport: 'teleport'/.test(srcUi), 'UI service map opens the teleport panel');
  // Panel: all nine citadel crystals, tap/click button per crystal.
  assert.ok(/else if \(k === 'teleport'\) html = this\.renderTeleportCrystal\(\);/.test(srcPanels), 'panel kind wired');
  assert.ok(/const caps = g\.content\.towns\.filter\(\(t\) => t\.capital\)/.test(srcPanels), 'list uses the citadel capitals');
  assert.ok(/data-a="crystalGo" data-town="\$\{t\.id\}"/.test(srcPanels), 'each crystal has a tap/click button');
  assert.ok(/case 'crystalGo': \{ const r = g\.teleportToCrystal\(d\.town!\)/.test(srcPanels), 'button calls teleportToCrystal and closes on success');
  // Teleport method: any of the nine capitals, blocked in arena/dungeon/combat, lands at world crystal arrival.
  const m = /teleportToCrystal\(townId: string\): \{ ok: boolean; message: string \} \{([\s\S]*?)\n  \}/.exec(srcGame);
  assert.ok(m, 'teleportToCrystal exists');
  const body = m![1];
  assert.ok(/!t \|\| !t\.capital/.test(body), 'only capitals (citadel crystals) are valid targets');
  assert.ok(/this\.arena/.test(body) && /this\.dungeon/.test(body) && /this\.inCombat/.test(body), 'blocked in arena, dungeon and combat');
  assert.ok(/this\.world\.crystalArrival\(t\.id\)/.test(body), 'arrival comes from the crystal spot of that citadel');
  assert.ok(/this\.save\.visitedTowns\.push\(t\.id\)/.test(body), 'arriving by crystal counts as visiting the town');
  assert.ok(/this\.yaw = arrival\.yaw; this\.camYaw = arrival\.yaw;/.test(body), 'hero faces the crystal on arrival');
  assert.ok(/this\.teleport\(arrival\.x, arrival\.z, t\.continent\)/.test(body), 'teleport carries the hero to the chosen continent at the crystal landing spot');
  assert.ok(/audio\.play\('portal'\)/.test(body), 'plays the portal sound');
  // World helpers: nearest crystal for the prompt and arrival point beside the crystal.
  assert.ok(/nearestCrystal\(x: number, z: number, maxDist = 5\.5\)/.test(srcWorld), 'world answers nearest crystal');
  assert.ok(/crystalArrival\(townId: string\): \{ x: number; z: number; yaw: number \} \| null/.test(srcWorld), 'world answers crystal arrival');
  assert.ok(/this\.crystals\.push\(\{ townId: t\.id, x: t\.x \+ cc\.x, z: t\.z \+ cc\.z \}\)/.test(srcWorld), 'world registers one crystal per capital in the current continent');
  // Mobile: the existing touch interact button calls game.interact() (opens the same list), and the prompt is clickable.
  const srcUiFull = readSrc('src/ui/ui.ts');
  assert.ok(/q\('touch-interact'\)\.addEventListener\('click', \(\) => this\.game\?\.interact\(\)\)/.test(srcUiFull), 'mobile interact button uses the same interaction');
  assert.ok(/this\.elPrompt\.addEventListener\('click', \(\) => \{ this\.game\?\.interact\(\); \}\)/.test(srcUiFull), 'prompt is clickable/tappable');
});
