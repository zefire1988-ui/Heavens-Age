// Regression tests for the tier a modern Android phone actually picks (medium, the non-low shader path):
//  - a touch phone with 8 cores and 8 GB of RAM picks medium; the load decision picks medium too;
//  - the terrain fragment stage stays inside the 16 texture units WebGL guarantees (the old medium/high
//    program used 17 active samplers, failed to link, and left the ground invisible under the water plane);
//  - the non-low albedo path never starts from the continent ice set: it cross-fades both sub-biome sets over
//    the vertex palette, and a missing set or third zone falls back to the palette, not to biome_0 ice;
//  - the medium texture tier is phone-safe (512 px, 3 sets, ~8 MB) and builds quickly;
//  - trees, rocks and grass sit on the drawn medium terrain grid (seg 16) in Paul's spot and all Vardfjell
//    sub-biomes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { subBiomeBlendAt } from '../shared/biomes';
import { continentCenter, type QualityName } from '../shared/constants';
import { pickQualityFromHints, resolveQualityOnLoad, type DeviceHints } from '../shared/quality';
import { BIOME_TEX_TIERS, biomeTexBudgetBytes, biomeTexSetBytes } from '../shared/biomeLook';
import {
  biomeTexStats, clearBiomeTexCache, requestBiomeTex, setBiomeTexPins
} from '../src/core/biomeTex4k';
import { TERRAIN_CHUNK, sampleTerrainCell, terrainSegFor, terrainSurfaceY, worldHeight } from '../shared/world-data';

const worldSrc = readFileSync(new URL('../src/world/world.ts', import.meta.url), 'utf8');

// A modern Android phone in Chrome: touch, 390x844 CSS px, 3x DPR, 8 cores, 8 GB, Adreno 740.
const androidPhone = (over: Partial<DeviceHints> = {}): DeviceHints => ({
  touch: true, dpr: 3, shortSide: 390, cores: 8, memoryGB: 8, gpu: 'adreno (tm) 740', ...over
});

// Independent model of the non-low (medium/high) albedo path in world.ts. Zone = [wa, wb, indexA, indexB]
// as written by terrain.worker.ts; the sets bound to uSubAIdx / uSubBIdx are activeA / activeB.
function highPathAlbedo(
  zone: readonly [number, number, number, number],
  activeA: number, activeB: number,
  colA: readonly [number, number, number], colB: readonly [number, number, number],
  vertex: readonly [number, number, number], contLum: number
): [number, number, number] {
  let wa = 0, wb = 0;
  if (Math.abs(zone[2] - activeA) < 0.25) wa += zone[0];
  if (Math.abs(zone[3] - activeA) < 0.25) wa += zone[1];
  if (Math.abs(zone[2] - activeB) < 0.25) wb += zone[0];
  if (Math.abs(zone[3] - activeB) < 0.25) wb += zone[1];
  wa = Math.min(1, Math.max(0, wa)); wb = Math.min(1, Math.max(0, wb));
  if (Math.abs(activeA - activeB) < 0.25) { wa = Math.min(1, wa + wb); wb = 0; }
  const wSum = wa + wb, wMix = Math.min(1, Math.max(0, wSum));
  const sub = wSum > 0.0001
    ? [0, 1, 2].map((i) => (colA[i] * wa + colB[i] * wb) / wSum)
    : [...vertex];
  const pal = 0.9; // 0.55 + 0.6 * wDet with wDet about 0.58
  const k = Math.min(1.35, Math.max(0.65, 0.6 + 1.4 * contLum));
  const base = [0, 1, 2].map((i) => vertex[i] * pal * k);
  return [0, 1, 2].map((i) => base[i] + (sub[i] - base[i]) * wMix) as [number, number, number];
}

test('a modern Android phone picks the medium tier, not low', () => {
  const tier = pickQualityFromHints(androidPhone());
  assert.equal(tier, 'medium', '8-core / 8 GB Android phone (Adreno 740) picks medium');
  assert.equal(pickQualityFromHints(androidPhone({ gpu: 'mali-g715' })), 'medium', 'modern Mali phone picks medium');
  assert.equal(pickQualityFromHints(androidPhone({ gpu: 'adreno (tm) 750' })), 'medium', 'newer Adreno phone picks medium');
  // Older or smaller phones still drop to low.
  assert.equal(pickQualityFromHints(androidPhone({ cores: 4 })), 'low', '4-core phone picks low');
  assert.equal(pickQualityFromHints(androidPhone({ memoryGB: 2 })), 'low', '2 GB phone picks low');
  assert.equal(pickQualityFromHints(androidPhone({ gpu: 'mali-400 mp' })), 'low', 'old Mali-400 phone picks low');
  assert.equal(pickQualityFromHints(androidPhone({ gpu: 'adreno (tm) 505' })), 'low', 'old Adreno 505 phone picks low');
  // Load decision without a forced perf query or a locked saved choice picks medium.
  assert.equal(resolveQualityOnLoad({ search: '', hints: androidPhone() }), 'medium', 'phone load picks medium');
  assert.equal(resolveQualityOnLoad({ search: '', hints: androidPhone(), saved: 'high', locked: false }), 'medium',
    'an unlocked old save does not override the phone pick');
  assert.equal(resolveQualityOnLoad({ search: '?perf=high', hints: androidPhone() }), 'high', '?perf still forces a tier');
});

test('the terrain fragment stage stays inside 16 texture units on every tier', () => {
  // The old medium/high program sampled 4 detail albedo + 4 detail normal + 6 biome/sub-biome maps, plus the
  // material normal map, the sun shadow map and the environment map: 17 active samplers. WebGL guarantees only
  // 16 fragment texture units (MAX_TEXTURE_IMAGE_UNITS = 16 on Android GPUs and ANGLE), so the program failed
  // to link and the terrain was not drawn at all on medium/high.
  const start = worldSrc.indexOf('this.terrainMat.onBeforeCompile = ');
  const end = worldSrc.indexOf("this.terrainMat.customProgramCacheKey", start);
  assert.ok(start > 0 && end > start, 'terrain material shader block found');
  const block = worldSrc.slice(start, end);
  const sampled = new Set([...block.matchAll(/texture2D\((u[A-Za-z0-9]+)/g)].map((m) => m[1]));
  const listed = [...sampled].sort();
  // 4 detail albedo + 1 shared detail normal + 3 albedo + 3 normal of the biome sets.
  assert.deepEqual(listed, [
    'uBiomeAlbedo', 'uBiomeNormal', 'uNDetail', 'uSubAAlbedo', 'uSubANormal', 'uSubBAlbedo', 'uSubBNormal',
    'uTGrass', 'uTRock', 'uTSnow', 'uTSoil'
  ], `terrain samples only the expected 11 custom maps, got ${listed.join(', ')}`);
  for (const gone of ['uNGrass', 'uNSoil', 'uNRock', 'uNSnow']) {
    assert.ok(!worldSrc.includes(gone), `${gone} four-tap detail normal sampler removed`);
  }
  // Fixed overhead from three.js for this material: normalMap (terrainNormal), the sun shadow map, the env map.
  const FIXED_OVERHEAD = 3;
  assert.ok(sampled.size + FIXED_OVERHEAD <= 16,
    `terrain fragment sampler count ${sampled.size} + ${FIXED_OVERHEAD} must stay within 16 texture units`);
  assert.ok(worldSrc.includes("uNDetail: { value: flatN }"), 'single detail normal uniform exists');
  assert.ok(worldSrc.includes("set('uNDetail', pick('terrain_rock', 'n')"), 'detail normal is bound from the world maps');
  assert.ok(worldSrc.includes("'terrain-splat-v4'"), 'program cache key bumped so stale programs are not reused');
});

test('non-low shader path: borders blend and a sub-biome never falls back to continent ice', () => {
  // Real medium-tier textures: continent biome_0 is the icy blue set, Pine Highland (sb_0_0) is green,
  // Snowfield (sb_0_2) is white-blue.
  clearBiomeTexCache();
  const meanOf = (id: string): [number, number, number] => {
    const set = requestBiomeTex(id, 'medium')!;
    const d = set.albedo.image.data as Uint8Array;
    let r = 0, g = 0, b = 0; const n = d.length / 4, step = Math.max(1, Math.floor(n / 4000)); let c = 0;
    for (let i = 0; i < n; i += step) { r += d[i * 4]; g += d[i * 4 + 1]; b += d[i * 4 + 2]; c++; }
    return [r / c / 255, g / c / 255, b / c / 255];
  };
  const ice = meanOf('biome_0');
  const pine = meanOf('sb_0_0');
  const snow = meanOf('sb_0_2');
  assert.ok(ice[2] > ice[0] && ice[2] > ice[1], 'continent Vardfjell set is icy blue');
  assert.ok(pine[1] > pine[0] && pine[1] > pine[2], 'Pine Highland set is green');
  assert.ok(snow[0] > 0.5 && snow[1] > 0.55 && snow[2] > 0.6, 'Snowfield set is pale snow');
  const dist = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  clearBiomeTexCache();

  // Walk across the Snowfield / Pine Highland border next to Paul's spot (240 m, 0.5 m steps).
  const vertex: [number, number, number] = [0.2, 0.3, 0.22];
  const contLum = ice[0] * 0.3333 + ice[1] * 0.3333 + ice[2] * 0.3333;
  const colours: [number, number, number][][] = [];
  let snowSide = 0, pineSide = 0, blended = 0;
  for (let k = 0; k <= 480; k++) {
    const t = k / 480;
    const lx = -860 + 120 * t, lz = -860 + 120 * t;
    const b = subBiomeBlendAt(0, lx, lz);
    const zone: [number, number, number, number] = [b.wa, b.wb, b.a, b.b];
    const fromSnow = highPathAlbedo(zone, 2, 0, snow, pine, vertex, contLum);
    const fromPine = highPathAlbedo(zone, 0, 2, pine, snow, vertex, contLum);
    colours.push([fromSnow, fromPine]);
    // The result must not depend on which side of the border the player stands.
    assert.ok(dist(fromSnow, fromPine) < 1e-6, `shader result depends on player side at (${lx},${lz})`);
    // Inside the blend band the colour is exactly the convex mix of the two sub-biome sets (wa + wb = 1):
    // the continent ice set contributes no colour at all.
    const wSnow = b.a === 2 ? b.wa : b.wb;
    const expected: [number, number, number] = [0, 1, 2].map((i) => snow[i] * wSnow + pine[i] * (1 - wSnow)) as [number, number, number];
    assert.ok(dist(fromSnow, expected) < 1e-6, `sample at (${lx},${lz}) is not the mix of its two sub-biome sets`);
    if (wSnow > 0.05 && wSnow < 0.95) blended++;
    if (b.a === 2 && b.wb === 0) { snowSide++; assert.ok(dist(fromSnow, snow) < 1e-6, 'deep Snowfield shows its own set'); }
    if (b.a === 0 && b.wb === 0) { pineSide++; assert.ok(dist(fromSnow, pine) < 1e-6, 'deep Pine Highland shows its own set'); }
  }
  assert.ok(snowSide > 20 && pineSide > 20, 'line starts in Snowfield and ends in Pine Highland');
  assert.ok(blended > 20, 'the line crosses a real soft blend band');
  // No straight step: adjacent 0.5 m samples change only a little.
  let maxStep = 0;
  for (let k = 1; k < colours.length; k++) {
    for (const col of [0, 1]) {
      const a = colours[k - 1][col], b = colours[k][col];
      maxStep = Math.max(maxStep, Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
    }
  }
  assert.ok(maxStep < 0.01, `largest 0.5 m colour step on the medium path was ${maxStep.toFixed(4)}`);
  const mid = colours[240][0];
  assert.ok(dist(mid, snow) > 0.05 && dist(mid, pine) > 0.05, 'border midpoint is a mix of both sub-biomes');

  // Missing sets (uSubAIdx / uSubBIdx = -999, as bindBiomeTextures sets until a build arrives): every sample
  // falls back to the vertex palette modulated by the continent luminance detail, never to ice.
  const baseOnly = highPathAlbedo([1, 0, 0, 2], -999, -999, snow, pine, vertex, contLum);
  const k = Math.min(1.35, Math.max(0.65, 0.6 + 1.4 * contLum));
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(baseOnly[i] - vertex[i] * 0.9 * k) < 1e-9, 'missing sets use the vertex palette');
  assert.ok(dist(baseOnly, ice) > 0.1, 'missing sets never show continent ice');
  // One set missing (A unbound, only Snowfield set B bound as index 2): the bound set still draws in its own
  // zone, and the other zone falls back to the palette, never to continent ice.
  const snowSideOnlyB = highPathAlbedo([1, 0, 2, 0], -999, 2, ice, snow, vertex, contLum);
  assert.ok(dist(snowSideOnlyB, snow) < 1e-6, 'the bound neighbour set still draws in its own zone');
  const pineSideOnlyB = highPathAlbedo([1, 0, 0, 2], -999, 2, ice, snow, vertex, contLum);
  assert.ok(dist(pineSideOnlyB, ice) > 0.1, 'the unbound side falls back to the palette, not to ice');
  assert.ok(dist(pineSideOnlyB, baseOnly) < 1e-6, 'the unbound side uses the same palette fallback as a full miss');

  // Shader source keeps the palette base and the cross-fade, and does not start albedo from the continent set.
  assert.ok(worldSrc.includes('vec3 pal = vColor.rgb * (0.55 + 0.6 * wDet);'), 'full path palette base');
  assert.ok(worldSrc.includes('vec3 baseAlb = pal * clamp(0.6 + 1.4 * cLum, 0.65, 1.35);'), 'continent set is a luminance detail layer only');
  assert.ok(worldSrc.includes('vec3 alb = mix(baseAlb, subAlb, wMix);'), 'full path cross-fades sub-biome sets over the palette');
  assert.ok(worldSrc.includes('vec3 alb = mix(vColor.rgb, subAlb, wMix);'), 'phone sub-biome path cross-fades over the palette');
  assert.ok(!worldSrc.includes('vec3 alb = b4.rgb;'), 'continent ice texture is never the albedo base');
});

test('medium texture tier is phone-safe: 512 px, 3 sets, about 8 MB, fast worker build', () => {
  const t = BIOME_TEX_TIERS.medium;
  assert.equal(t.size, 512, 'medium uses 512 px sets on phones');
  assert.equal(t.maxSets, 3, 'continent + current and neighbour sub-biome sets');
  assert.ok(t.anisotropy <= 4, 'medium anisotropy stays capped at 4');
  assert.ok(biomeTexSetBytes(t.size) * t.maxSets <= 9 * 1024 * 1024, 'medium cache budget stays around 8 MB');
  assert.equal(t.maxSets * biomeTexSetBytes(t.size), biomeTexBudgetBytes('medium'), 'budget helper matches the tier');
  clearBiomeTexCache();
  setBiomeTexPins(['biome_0', 'sb_0_0', 'sb_0_2'], 'medium');
  const t0 = performance.now();
  for (const id of ['biome_0', 'sb_0_0', 'sb_0_2']) assert.ok(requestBiomeTex(id, 'medium'));
  const ms = performance.now() - t0;
  const st = biomeTexStats();
  assert.equal(st.sets, 3, 'three sets resident');
  assert.ok(st.bytes <= biomeTexBudgetBytes('medium'), 'resident bytes within the medium budget');
  // Loose sanity bound on this machine; the real phone measurement is reported with the PR.
  assert.ok(ms < 3000, `three medium sets built in ${Math.round(ms)} ms (was several seconds per 1024 px set)`);
  assert.equal(requestBiomeTex('biome_0', 'medium')!.albedo.image.width, 512, 'built albedo takes the capped size');
  assert.equal(requestBiomeTex('biome_0', 'medium')!.albedo.anisotropy, t.anisotropy, 'built albedo takes the tier anisotropy');
  clearBiomeTexCache();
});

test('props sit on the drawn ground on the medium tier (seg 16) in Paul\'s spot and every Vardfjell sub-biome', () => {
  // The medium tier is the grid a modern phone builds; trees and rocks must use the same seg for seating.
  const seg = terrainSegFor('medium');
  assert.equal(seg, 16, 'medium terrain grid is 16 segments per 200 m chunk');
  assert.ok(worldSrc.includes('const landY = (x: number, z: number): number => terrainSurfaceY(x, z, seg);'),
    'scenery scatter uses the drawn mesh height on the active tier grid');
  const c = continentCenter(0);
  // Zone centres for Vardfjell: Pine Highland (capital HG), Snowfield, Frozen River Bank, Rocky Scree,
  // Hot-Spring Hollow, plus Paul's spot south of Hearthvale.
  const local: [number, number][] = [
    [-560, -473], [-520, -320], [-950, -1290], [760, 1045], [950, -1140], [-800, 920], [100, 220]
  ];
  let checked = 0;
  for (const [lx, lz] of local) {
    for (let k = 0; k < 6; k++) {
      const x = c.x + lx + k * 17.3, z = c.z + lz - k * 11.9;
      const surface = terrainSurfaceY(x, z, seg);
      const cx = Math.floor(x / TERRAIN_CHUNK), cz = Math.floor(z / TERRAIN_CHUNK);
      const step = TERRAIN_CHUNK / seg;
      const ix = Math.min(seg - 1, Math.floor((x - cx * TERRAIN_CHUNK) / step));
      const iz = Math.min(seg - 1, Math.floor((z - cz * TERRAIN_CHUNK) / step));
      const vx = cx * TERRAIN_CHUNK + ix * step, vz = cz * TERRAIN_CHUNK + iz * step;
      const H = (a: number, b: number): number => worldHeight(cx * TERRAIN_CHUNK + a * step, cz * TERRAIN_CHUNK + b * step);
      const a = H(ix, iz), b = H(ix + 1, iz), cc = H(ix, iz + 1), d = H(ix + 1, iz + 1);
      const mesh = sampleTerrainCell(a, b, cc, d, (x - vx) / step, (z - vz) / step);
      assert.ok(Math.abs(surface - mesh) < 1e-6, `medium tier ground mismatch at ${x},${z}`);
      // Trunk base sits 0.2 m into the drawn ground: planted, never floating or fully buried.
      const trunkBase = surface - 0.2;
      assert.ok(trunkBase <= mesh + 1e-9 && trunkBase >= mesh - 0.25, `trunk base planted at ${x},${z}`);
      checked++;
    }
  }
  assert.ok(checked >= 40, 'checked Paul\'s spot and all five Vardfjell sub-biomes');
});

// Keep the exported type import used when strict unused checks run.
const _q: QualityName = 'medium';
void _q;
