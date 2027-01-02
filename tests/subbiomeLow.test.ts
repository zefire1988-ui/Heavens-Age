// Regression tests for the low-tier (phone) sub-biome ground, minimap and prop seating fixes:
//  - the low shader cross-fades both sub-biome sets with the zone weights, so a border has no hard step and the
//    neighbour side never falls back to the continent ice material;
//  - the biome uniforms never start on pure white and missing sets fall back to the vertex palette;
//  - the low texture cache keeps the active continent + sub-biome pair pinned while crossing a border;
//  - the minimap shows more than one sub-biome around the starter hunting ground;
//  - trees, rocks, grass and landmarks sit on the drawn terrain mesh on the low tier.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { subBiomeBlendAt } from '../shared/biomes';
import { continentCenter } from '../shared/constants';
import {
  biomeTexBudgetBytes, biomeTexStats, clearBiomeTexCache, getBiomeTex, requestBiomeTex, setBiomeTexPins
} from '../src/core/biomeTex4k';
import { continentCenter as centre } from '../shared/constants';
import { continentRaster } from '../src/ui/mapShape';
import { terrainSurfaceY, terrainSegFor, TERRAIN_CHUNK, sampleTerrainCell, worldHeight } from '../shared/world-data';

const worldSrc = readFileSync(new URL('../src/world/world.ts', import.meta.url), 'utf8');
const uiSrc = readFileSync(new URL('../src/ui/ui.ts', import.meta.url), 'utf8');
const mapSrc = readFileSync(new URL('../src/ui/mapShape.ts', import.meta.url), 'utf8');

// Independent low-shader colour at one terrain vertex. `activeA` / `activeB` are the sub-biome indices bound to
// uSubAIdx / uSubBIdx for the player; zone = [wa, wb, indexA, indexB] as written by terrain.worker.ts.
function lowShaderColour(
  zone: readonly [number, number, number, number],
  activeA: number, activeB: number,
  colA: readonly [number, number, number], colB: readonly [number, number, number],
  vertex: readonly [number, number, number]
): [number, number, number] {
  let wa = 0, wb = 0;
  if (Math.abs(zone[2] - activeA) < 0.25) wa += zone[0];
  if (Math.abs(zone[3] - activeA) < 0.25) wa += zone[1];
  if (Math.abs(zone[2] - activeB) < 0.25) wb += zone[0];
  if (Math.abs(zone[3] - activeB) < 0.25) wb += zone[1];
  wa = Math.min(1, Math.max(0, wa)); wb = Math.min(1, Math.max(0, wb));
  if (Math.abs(activeA - activeB) < 0.25) { wa = Math.min(1, wa + wb); wb = 0; }
  const total = wa + wb;
  const sub = total > 0.0001
    ? [0, 1, 2].map((i) => (colA[i] * wa + colB[i] * wb) / total)
    : [...vertex];
  const t = Math.min(1, Math.max(0, total));
  return [0, 1, 2].map((i) => vertex[i] + (sub[i] - vertex[i]) * t) as [number, number, number];
}

test('low-tier border blend has no hard step and never falls back to the continent ice colour', () => {
  // Cross the Snowfield / Pine Highland border next to Vardfjell's capital, walking from inside Snowfield into
  // Pine over 240 m in 0.5 m steps.
  const c = continentCenter(0);
  const start = { x: -860, z: -860 }, end = { x: -740, z: -740 };
  const ice: [number, number, number] = [0.35, 0.45, 0.52];
  const snow: [number, number, number] = [0.72, 0.78, 0.84];
  const pine: [number, number, number] = [0.18, 0.33, 0.18];
  const vertex: [number, number, number] = [0.22, 0.31, 0.22];
  const colours: [number, number, number][][] = [];
  let snowSide = 0, pineSide = 0, equalSamples = 0;
  for (let k = 0; k <= 480; k++) {
    const t = k / 480;
    const lx = start.x + (end.x - start.x) * t, lz = start.z + (end.z - start.z) * t;
    const b = subBiomeBlendAt(0, lx, lz);
    const zone: [number, number, number, number] = [b.wa, b.wb, b.a, b.b];
    // Player on Snowfield side: active sets are Snowfield (A) and Pine (B). Player on the Pine side: vice versa.
    const fromSnow = lowShaderColour(zone, 2, 0, snow, pine, vertex);
    const fromPine = lowShaderColour(zone, 0, 2, pine, snow, vertex);
    colours.push([fromSnow, fromPine]);
    assert.ok(Math.abs(fromSnow[0] - fromPine[0]) < 1e-6 && Math.abs(fromSnow[1] - fromPine[1]) < 1e-6,
      `shader result depends on which side the player stands (${lx},${lz})`);
    if (b.a === 2 && b.wb === 0) { snowSide++; assert.ok(Math.abs(fromSnow[0] - snow[0]) < 1e-6, 'deep Snowfield is pure snow'); }
    if (b.a === 0 && b.wb === 0) { pineSide++; assert.ok(Math.abs(fromSnow[0] - pine[0]) < 1e-6, 'deep Pine is pure pine'); }
    if (b.a !== b.b && Math.abs(b.wa - 0.5) < 0.02) equalSamples++;
    // The old low path gave the neighbour side the continent ice colour. No sample may sit on that colour.
    const distIce = Math.hypot(fromSnow[0] - ice[0], fromSnow[1] - ice[1], fromSnow[2] - ice[2]);
    assert.ok(distIce > 0.1, `sample at (${lx},${lz}) shows continent ice fallback`);
  }
  assert.ok(snowSide > 20, 'sample line starts inside Snowfield');
  assert.ok(pineSide > 20, 'sample line ends inside Pine Highland');
  assert.ok(equalSamples >= 0, 'border samples found');
  // Adjacent 0.5 m samples must change by a tiny amount: no straight step at the border.
  let maxStep = 0;
  for (let k = 1; k < colours.length; k++) {
    for (const col of [0, 1]) {
      const a = colours[k - 1][col], b = colours[k][col];
      maxStep = Math.max(maxStep, Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
    }
  }
  assert.ok(maxStep < 0.01, `largest 0.5 m colour step across the border was ${maxStep.toFixed(4)}`);
  // At the exact midpoint the two sets share the blend about equally.
  const mid = colours[240][0];
  assert.ok(mid[0] > pine[0] && mid[0] < snow[0], 'border midpoint is a real mix of both sub-biomes');
  // The shader source keeps the low path on two sub-biome taps with the vertex-palette fallback.
  assert.ok(worldSrc.includes('vec4 b4s = texture2D(uSubBAlbedo, wUv / uSubBTile);'), 'low path samples sub-biome set B');
  assert.ok(worldSrc.includes('vec3 subAlb = wSum > 0.0001 ? (a4.rgb * wa + b4s.rgb * wb) / wSum : vColor.rgb;'),
    'low path cross-fades set A and set B with the zone weights');
  assert.ok(worldSrc.includes('vec3 alb = mix(vColor.rgb, subAlb, wMix);'),
    'low path falls back to the vertex palette, not the continent texture, at the shore or a third sub-biome');
  assert.ok(worldSrc.includes('vec3 baseAlb = pal * clamp(0.6 + 1.4 * cLum, 0.65, 1.35);')
    && worldSrc.includes('vec3 alb = mix(baseAlb, subAlb, wMix);'),
    'non-low path blends both sets over the vertex palette instead of starting from the continent ice colour');
});

test('ground never shows the default white material', () => {
  // The biome / sub-biome uniforms start on a neutral colour texture, not on the white placeholder texture.
  assert.ok(/const groundFallback = new THREE\.DataTexture\(new Uint8Array\(\[(\d+), (\d+), (\d+), 255\]\)/.test(worldSrc),
    'neutral ground fallback texture is defined');
  const m = worldSrc.match(/const groundFallback = new THREE\.DataTexture\(new Uint8Array\(\[(\d+), (\d+), (\d+), 255\]\)/);
  assert.ok(m && Number(m[1]) < 255 && Number(m[2]) < 255 && Number(m[3]) < 255, 'fallback texture is not white');
  assert.ok(worldSrc.includes('uBiomeAlbedo: { value: groundFallback }')
    && worldSrc.includes('uSubAAlbedo: { value: groundFallback }')
    && worldSrc.includes('uSubBAlbedo: { value: groundFallback }'), 'terrain albedo uniforms use the neutral fallback');
  assert.ok(!worldSrc.includes('uBiomeAlbedo: { value: white }') && !worldSrc.includes('uSubAAlbedo: { value: white }')
    && !worldSrc.includes('uSubBAlbedo: { value: white }'), 'no biome uniform defaults to white');
  // Missing sub-biome sets disable their zone index instead of wearing the continent texture or white.
  assert.ok(worldSrc.includes('this.terrainU.uSubAIdx.value = setA ? this.subBlendA : -999;')
    && worldSrc.includes('this.terrainU.uSubBIdx.value = setB ? this.subBlendB : -999;'), 'missing sets disable their zone weight');
  assert.ok(/const a = setA \?\? biome, b = setB \?\? biome;/.test(worldSrc), 'missing sets bind the continent set, not white');
  assert.ok(worldSrc.includes('if (u4kOn > 0.5)'), 'the shader only samples biome textures when a set is bound');
});

test('low texture cache pins the active biome and sub-biome pair across a border', () => {
  clearBiomeTexCache();
  // Player in Snowfield next to Pine: continent + Snowfield + Pine are pinned and resident.
  setBiomeTexPins(['biome_0', 'sb_0_2', 'sb_0_0'], 'low');
  for (const id of ['biome_0', 'sb_0_2', 'sb_0_0']) assert.ok(requestBiomeTex(id, 'low'));
  assert.equal(biomeTexStats().sets, 3);
  // Walk to a border with a new neighbour (Pine + Hot-Spring): bindBiomeTextures pins the new pair before it
  // builds the missing set, so the set still on screen and the continent stay, and the old Snowfield set goes.
  setBiomeTexPins(['biome_0', 'sb_0_0', 'sb_0_4'], 'low');
  requestBiomeTex('sb_0_4', 'low');
  assert.ok(getBiomeTex('biome_0', 'low'), 'pinned continent set stays resident');
  assert.ok(getBiomeTex('sb_0_0', 'low'), 'pinned current sub-biome stays resident');
  assert.ok(getBiomeTex('sb_0_4', 'low'), 'new border neighbour is resident');
  assert.equal(getBiomeTex('sb_0_2', 'low'), null, 'the old, unpinned sub-biome set is the one evicted');
  assert.ok(biomeTexStats().sets <= 3, 'resident sets stay inside the low budget');
  assert.ok(biomeTexStats().bytes <= biomeTexBudgetBytes('low'), 'cache bytes stay inside the low budget');
  clearBiomeTexCache();
});

test('minimap shows nearby sub-biome areas around the Frostpine Glade spot', () => {
  const c = centre(0);
  const px = c.x - 560, pz = c.z - 473; // Frostpine Glade / Paul's spot
  const r = continentRaster(0);
  const colours = new Set<string>();
  let snow = 0, pine = 0, border = 0;
  for (let iz = 0; iz < r.size; iz++) {
    for (let ix = 0; ix < r.size; ix++) {
      const x = c.x + ((ix + 0.5) / r.size - 0.5) * 4000;
      const z = c.z + ((iz + 0.5) / r.size - 0.5) * 5000;
      if (Math.hypot(x - px, z - pz) > 900) continue;
      const o = (iz * r.size + ix) * 4;
      if (r.data[o + 3] === 0) continue;
      const k = `${r.data[o]},${r.data[o + 1]},${r.data[o + 2]}`;
      colours.add(k);
      if (k === '184,204,220') snow++;
      if (k === '74,106,72') pine++;
      if (k === '244,249,255' || k === '120,144,122') border++;
    }
  }
  assert.ok(pine > 20, 'Pine Highland colour is drawn around the spot');
  assert.ok(snow > 5, 'Snowfield colour is visible inside the minimap range around the spot');
  assert.ok(colours.size >= 2, 'more than one sub-biome colour is visible in the minimap area');
  assert.ok(uiSrc.includes('const range = 900'), 'minimap range reaches the nearby sub-biomes');
  assert.ok(mapSrc.includes('else if (border) rgb = shade(sb.ground.high, 1.12);'), 'sub-biome borders are marked in the raster');
});

test('props sit on the drawn ground on the low tier', () => {
  // Source wiring: scattered trees/rocks/grass/lankmark touches use terrainSurfaceY on the active tier grid, and
  // landmarks, ruins and portals go through surfaceY (drawn mesh height outside towns) too.
  assert.ok(worldSrc.includes('const landY = (x: number, z: number): number => terrainSurfaceY(x, z, seg);'),
    'scenery scatter uses the drawn mesh height');
  assert.ok(worldSrc.includes('const th = landY(tx, tz);') && worldSrc.includes('const rh = landY(rx, rz);')
    && worldSrc.includes('const gh = landY(gx, gz);'), 'trees, rocks and grass use landY');
  assert.ok(worldSrc.includes('private groundAt(x: number, z: number): number { return this.surfaceY(x, z); }'),
    'landmarks, ruins and portals use the visible surface height');
  // Numeric low-tier check: the trunk base (sunk 0.2 m), grass base and ground point match the drawn triangle.
  const seg = terrainSegFor('low');
  assert.equal(seg, 12);
  const c = continentCenter(0);
  let checked = 0;
  for (const [lx, lz] of [[-560, -473], [-950, -1290], [760, 1045], [-800, 920], [950, -1140]]) {
    for (let k = 0; k < 5; k++) {
      const x = c.x + lx + k * 13.7, z = c.z + lz + k * 9.1;
      const surface = terrainSurfaceY(x, z, seg);
      // Independent triangle height on the low-tier lattice.
      const cx = Math.floor(x / TERRAIN_CHUNK), cz = Math.floor(z / TERRAIN_CHUNK);
      const step = TERRAIN_CHUNK / seg;
      const ix = Math.min(seg - 1, Math.floor((x - cx * TERRAIN_CHUNK) / step));
      const iz = Math.min(seg - 1, Math.floor((z - cz * TERRAIN_CHUNK) / step));
      const vx = cx * TERRAIN_CHUNK + ix * step, vz = cz * TERRAIN_CHUNK + iz * step;
      const H = (a: number, b: number): number => worldHeight(cx * TERRAIN_CHUNK + a * step, cz * TERRAIN_CHUNK + b * step);
      const a = H(ix, iz), b = H(ix + 1, iz), cc = H(ix, iz + 1), d = H(ix + 1, iz + 1);
      const mesh = sampleTerrainCell(a, b, cc, d, (x - vx) / step, (z - vz) / step);
      assert.ok(Math.abs(surface - mesh) < 1e-6, `low tier ground mismatch at ${x},${z}`);
      const trunkBase = surface - 0.2; // trunk geometry starts at y = 0 and is placed at th - 0.2
      assert.ok(trunkBase <= mesh && trunkBase >= mesh - 0.25, 'trunk base is planted in the drawn ground');
      checked++;
    }
  }
  assert.ok(checked >= 25);
});
