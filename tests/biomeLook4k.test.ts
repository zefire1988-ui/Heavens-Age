// Regression tests for the 4K biome and sub-biome look pass: every biome and sub-biome resolves its own material
// set, the splat and zone weights blend smoothly at borders, the 4K town and crystal sets are unchanged, the lazy
// build and cache budget work, phone tiers cap texture size, and the terrain/props/weather wiring is in place.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  CONTINENT_LOOKS, SUB_BIOME_LOOKS, BIOME_TEX_TIERS, materialSpecFor, continentLookFor, subBiomeLookFor,
  biomeTexTierFor, biomeTexBudgetBytes, type BiomeMaterialSpec
} from '../shared/biomeLook';
import { SUB_BIOMES, subBiomeIndexIn, subBiomeBlendAt, SUB_BIOME_BLEND_METRES } from '../shared/biomes';
import { CONTINENTS, QUALITY_PRESETS, type QualityName } from '../shared/constants';
import {
  generateBiomeMaps, requestBiomeTex, getBiomeTex, clearBiomeTexCache, biomeTexStats, biomeTexSizeFor,
  biomeTexTierFor as texTierFor
} from '../src/core/biomeTex4k';

const readSrc = (rel: string): string => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const worldSrc = readSrc('src/world/world.ts');
const workerSrc = readSrc('src/world/terrain.worker.ts');
const texSrc = readSrc('src/core/biomeTex4k.ts');

function digest(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

test('every continent biome and every sub-biome resolves its own material recipe', () => {
  assert.equal(CONTINENT_LOOKS.length, 9, 'nine continent look sets');
  assert.equal(SUB_BIOME_LOOKS.length, 45, '45 sub-biome look sets');
  const all: BiomeMaterialSpec[] = [...CONTINENT_LOOKS, ...SUB_BIOME_LOOKS];
  const ids = new Set(all.map((l) => l.id));
  assert.equal(ids.size, 54, 'all 54 material ids are unique');
  const patterns = new Set(all.map((l) => l.pattern));
  assert.equal(patterns.size, 54, 'every continent and sub-biome has its own pattern');
  for (const c of CONTINENTS) {
    const look = continentLookFor(c.id);
    assert.equal(look.id, `biome_${c.id}`);
    assert.ok(look.tagline.length > 10 && look.touch.kind !== 'none', `${c.name}: look set has a tagline and landmark touch`);
    assert.ok(materialSpecFor(look.id) === look, `${c.name}: material resolves by id`);
    // The sky, sun, fog and water light is its own set.
    assert.ok(look.sky.sunI > 0 && look.sky.ambI > 0 && look.sky.fogDensity > 0, `${c.name}: sun, ambient and fog strength are set`);
    assert.notEqual(look.sky.waterDeep, look.sky.waterShallow, `${c.name}: water has a deep-to-shallow tint`);
    assert.notEqual(look.sky.top, look.sky.horizon, `${c.name}: sky has a zenith-to-horizon gradient`);
  }
  // All nine sky/light sets differ from each other.
  const skies = new Set(CONTINENT_LOOKS.map((l) => [l.sky.top, l.sky.horizon, l.sky.sun, l.sky.sunI, l.sky.ambI, l.sky.fog, l.sky.fogDensity, l.sky.waterDeep, l.sky.waterShallow].join('|')));
  assert.equal(skies.size, 9, 'all nine biome lighting sets are distinct');
  for (const sb of SUB_BIOMES) {
    const look = subBiomeLookFor(sb.id);
    assert.ok(look, `${sb.id}: look set exists`);
    assert.equal(look!.name, sb.name, `${sb.id}: name unchanged`);
    assert.equal(look!.habitat, sb.habitat, `${sb.id}: habitat unchanged`);
    assert.deepEqual(look!.splat, sb.splat, `${sb.id}: splat mix unchanged`);
    assert.ok(materialSpecFor(sb.id) === look, `${sb.id}: material resolves by id`);
    assert.ok(look!.landmark !== null, `${sb.id}: has a landmark touch`);
    assert.ok(look!.weather.type.length > 2 && look!.localLight.fogDensity > 0, `${sb.id}: weather and light defined`);
  }
  // Every continent and every sub-biome generates real, distinct maps (small 64 px check keeps the test fast).
  const sigs = new Set<string>();
  for (const spec of all) {
    assert.ok(spec.base >= 0 && spec.dark >= 0 && spec.light >= 0 && spec.rock >= 0 && spec.accent >= 0 && spec.tile >= 8, `${spec.id}: palette and tile set`);
    assert.ok(spec.rough > 0 && spec.rough <= 1 && spec.normal >= 0.4 && spec.normal <= 2.2 && spec.metallic >= 0 && spec.metallic <= 1, `${spec.id}: material values in range`);
    const maps = generateBiomeMaps(spec, 64);
    assert.equal(maps.albedo.length, 64 * 64 * 4, `${spec.id}: albedo RGBA size`);
    assert.equal(maps.normal.length, 64 * 64 * 4, `${spec.id}: normal RGBA size`);
    let sum = 0, min = 255, max = 0, alphaMin = 255, alphaMax = 0;
    for (let i = 0; i < maps.albedo.length; i += 4) {
      const l = (maps.albedo[i] + maps.albedo[i + 1] + maps.albedo[i + 2]) / 3;
      sum += l; min = Math.min(min, l); max = Math.max(max, l);
      alphaMin = Math.min(alphaMin, maps.albedo[i + 3]); alphaMax = Math.max(alphaMax, maps.albedo[i + 3]);
    }
    const mean = sum / (maps.albedo.length / 4);
    assert.ok(mean > 25 && mean < 230, `${spec.id}: albedo has readable brightness (${mean.toFixed(1)})`);
    assert.ok(max - min > 4, `${spec.id}: albedo has texture detail`);
    assert.ok(alphaMin >= 0 && alphaMax <= 255 && alphaMax - alphaMin > 0, `${spec.id}: roughness varies in the albedo alpha channel`);
    let badNormal = 0;
    for (let i = 0; i < maps.normal.length; i += 4) {
      const nx = maps.normal[i] / 127.5 - 1, ny = maps.normal[i + 1] / 127.5 - 1, nz = maps.normal[i + 2] / 127.5 - 1;
      if (Math.abs(Math.hypot(nx, ny, nz) - 1) > 0.08) badNormal++;
    }
    assert.equal(badNormal, 0, `${spec.id}: normals are unit length`);
    sigs.add(`${digest(maps.albedo)}:${digest(maps.normal)}`);
  }
  assert.equal(sigs.size, 54, 'all 54 generated material sets are distinct');
});

test('splat and zone weights blend smoothly across sub-biome borders and fade at the shoreline', () => {
  assert.ok(SUB_BIOME_BLEND_METRES >= 40, 'the blend band is wide enough to hide a seam');
  // Walk a line across each continent and find real sub-biome borders.
  let borders = 0;
  for (let c = 0; c < 9; c++) {
    for (const lz of [0, 400, -600]) {
      let prev = -1, maxStep = 0;
      for (let lx = -1800; lx <= 1800; lx += 10) {
        const idx = subBiomeIndexIn(c, lx, lz);
        const b = subBiomeBlendAt(c, lx, lz);
        const sum = b.wa + b.wb;
        assert.ok(Math.abs(sum - 1) < 1e-9, 'blend weights sum to 1');
        assert.ok(b.wa >= 0.5 - 1e-9 && b.wb <= 0.5 + 1e-9 && b.wa <= 1 + 1e-9, 'primary weight is dominant');
        if (b.a !== idx) assert.fail('blend primary must match subBiomeIndexIn');
        if (prev >= 0) maxStep = Math.max(maxStep, Math.abs(b.wa - prev));
        prev = b.wa;
        if (idx !== (b.b) && b.wb > 0.15) borders++;
      }
      assert.ok(maxStep <= 0.26, `continent ${c} z=${lz}: zone weight changes smoothly (max ${maxStep.toFixed(2)} per 10 m)`);
    }
  }
  assert.ok(borders > 20, `found ${borders} border samples with a soft blend weight`);
  // Exactly on a border the two neighbours share the weight about equally.
  let closestGap = Infinity, sample: ReturnType<typeof subBiomeBlendAt> | null = null;
  for (let lx = -1700; lx <= 1700; lx += 5) for (let lz = -2200; lz <= 2200; lz += 40) {
    const i0 = subBiomeIndexIn(0, lx, lz);
    const i1 = subBiomeIndexIn(0, lx + 5, lz);
    if (i0 === i1) continue;
    const b = subBiomeBlendAt(0, lx + 2.5, lz);
    const gap = Math.abs(b.wa - 0.5) * 2;
    if (gap < closestGap) { closestGap = gap; sample = b; }
  }
  assert.ok(sample && closestGap < 0.2, `found a border sample close to equal weight (${closestGap.toFixed(2)})`);
  assert.ok(Math.abs((sample!.wa + sample!.wb) - 1) < 1e-9);
  // The worker writes the soft weights and the shoreline fade into aZone, and the terrain shader reads them.
  assert.ok(workerSrc.includes('subBiomeBlendAt') && workerSrc.includes('zones') && workerSrc.includes('shore'), 'worker writes soft zone weights');
  assert.ok(/smooth\(0, 28, land\)/.test(workerSrc), 'sub-biome material fades into the continent shore within 28 m of the water line');
  assert.ok(/zones\[vi \* 4\] = blend\.wa \* shore/.test(workerSrc), 'shore fade multiplies the sub-biome weight');
  assert.ok(workerSrc.includes('spB') && workerSrc.includes('const k = 0.78'), 'splat mix blends the two nearest sub-biome splats');
  assert.ok(worldSrc.includes("geo.setAttribute('aZone'") && worldSrc.includes('aSplat'), 'terrain geometry carries both splat and zone weights');
  assert.ok(/attribute vec4 aZone/.test(worldSrc) && /vZone\.x/.test(worldSrc) && /vZone\.z - uSubAIdx/.test(worldSrc), 'terrain shader blends by zone weights');
  assert.ok(/vec3 subAlb = wSum > 0\.0001 \? \(a4\.rgb \* wa \+ b4s\.rgb \* wb\) \/ wSum : vColor\.rgb;/.test(worldSrc)
    && /vec3 alb = mix\(baseAlb, subAlb, wMix\);/.test(worldSrc), 'shader cross-fades sub-biome albedo over the vertex palette');
  assert.ok(/mix\(mapN, nA, clamp\(g4kWa/.test(worldSrc) && /mix\(mapN, nB, clamp\(g4kWb/.test(worldSrc), 'shader cross-fades sub-biome normals');
  assert.ok(/uBiomeAlbedo/.test(worldSrc) && /uSubAAlbedo/.test(worldSrc) && /uSubBAlbedo/.test(worldSrc), 'terrain draws the 4K biome and sub-biome materials');
});

test('the 4K town and crystal material sets are unchanged', () => {
  const h = (rel: string): string => createHash('sha256').update(readFileSync(new URL('../' + rel, import.meta.url))).digest('hex');
  assert.equal(h('src/core/townTex4k.ts'), 'ffbba2986735b9f4fd76e265b55add0986ce90e38c0d747ad66c669bb37ca759', 'townTex4k.ts unchanged');
  assert.equal(h('src/core/crystalTex4k.ts'), 'fb6303239e7153dfbc9496bd160686a9d525399f7199f5919f71f440f70dccf2', 'crystalTex4k.ts unchanged');
  // The world still loads them the same way (near a capital) and never blocks the biome sets on them.
  assert.ok(worldSrc.includes('ensureTownTexLoad(townTexTierFor(this.quality))'), 'town 4K loading unchanged');
  assert.ok(worldSrc.includes('ensureCrystalTexLoad(crystalTexTierFor(this.quality))'), 'crystal 4K loading unchanged');
});

test('lazy build and cache reuse: sets build on request, repeat lookups reuse the same textures, old sets are evicted', () => {
  clearBiomeTexCache();
  const q: QualityName = 'low';
  assert.equal(getBiomeTex('biome_0', q), null, 'nothing is built before it is needed');
  assert.equal(biomeTexStats().sets, 0);
  const a = requestBiomeTex('biome_0', q);
  assert.ok(a && a.size === 512, 'first request builds the capped 512 px set for low');
  assert.equal(a!.albedo.image.width, 512);
  assert.equal(a!.albedo.image.height, 512);
  assert.equal(a!.normal.image.width, 512);
  assert.equal(a!.albedo.generateMipmaps, true);
  assert.equal(a!.albedo.minFilter, 1008, 'trilinear mipmap filter');
  assert.equal(a!.albedo.anisotropy, BIOME_TEX_TIERS.low.anisotropy);
  assert.equal(a!.albedo.wrapS, 1000, 'repeat wrapping');
  assert.equal(biomeTexStats().built, 1);
  const again = requestBiomeTex('biome_0', q);
  assert.equal(again, a, 'cache hit returns the same set');
  assert.equal(again!.albedo, a!.albedo, 'textures are shared, not rebuilt');
  assert.equal(biomeTexStats().hits, 1);
  assert.equal(biomeTexStats().built, 1, 'no second build on a cache hit');
  // Fill past the tier budget: old sets must be disposed and the count capped.
  const ids = ['sb_0_0', 'sb_0_1', 'sb_1_0', 'sb_2_0'];
  for (const id of ids) requestBiomeTex(id, q);
  const st = biomeTexStats();
  assert.ok(st.sets <= BIOME_TEX_TIERS.low.maxSets, `resident sets ${st.sets} within budget ${BIOME_TEX_TIERS.low.maxSets}`);
  assert.ok(st.bytes <= biomeTexBudgetBytes(q), `cache bytes ${st.bytes} within budget ${biomeTexBudgetBytes(q)}`);
  assert.ok(st.evictions >= 2, 'old sets were evicted');
  assert.equal(getBiomeTex('biome_0', q), null, 'the oldest set was the one evicted');
  // The latest set is still cached, and a tier change drops the old tier.
  assert.ok(getBiomeTex('sb_2_0', q));
  const med = requestBiomeTex('sb_0_0', 'medium');
  assert.ok(med && med.size === BIOME_TEX_TIERS.medium.size, 'medium tier builds its own capped phone-safe set');
  assert.equal(med!.size, 512, 'medium tier caps at 512 px so a phone builds three sets quickly');
  assert.equal(getBiomeTex('sb_2_0', q), null, 'old tier sets are dropped when the tier changes');
  clearBiomeTexCache();
  assert.equal(biomeTexStats().sets, 0);
  assert.equal(biomeTexStats().bytes, 0);
});

test('phone quality tiers cap texture size, anisotropy and cache budget', () => {
  // Quality tiers map straight from the shared presets.
  for (const q of Object.keys(QUALITY_PRESETS) as QualityName[]) {
    assert.equal(biomeTexTierFor(q), BIOME_TEX_TIERS[q]);
    assert.equal(texTierFor(q), BIOME_TEX_TIERS[q]);
    assert.equal(biomeTexSizeFor(q), BIOME_TEX_TIERS[q].size);
  }
  assert.ok(BIOME_TEX_TIERS.low.size <= 512, 'low tier caps at 512 px');
  assert.ok(BIOME_TEX_TIERS.medium.size <= 512, 'medium (phone default) caps at 512 px so three sets build fast on a phone core');
  assert.ok(BIOME_TEX_TIERS.high.size <= 2048, 'high tier caps at 2048 px');
  assert.ok(BIOME_TEX_TIERS.ultra.size <= 4096, 'ultra tier caps at 4096 px');
  assert.ok(BIOME_TEX_TIERS.low.size <= BIOME_TEX_TIERS.medium.size && BIOME_TEX_TIERS.medium.size < BIOME_TEX_TIERS.high.size && BIOME_TEX_TIERS.high.size < BIOME_TEX_TIERS.ultra.size, 'phone tiers stay at 512 px, desktop tiers rise');
  assert.ok(BIOME_TEX_TIERS.low.anisotropy <= 2 && BIOME_TEX_TIERS.medium.anisotropy <= 4 && BIOME_TEX_TIERS.high.anisotropy >= 8, 'anisotropy is capped by tier');
  assert.ok(BIOME_TEX_TIERS.low.maxSets <= 3 && BIOME_TEX_TIERS.medium.maxSets <= 3 && BIOME_TEX_TIERS.ultra.maxSets <= 2, 'phones hold few sets, ultra holds fewer large sets');
  assert.ok(biomeTexBudgetBytes('low') <= biomeTexBudgetBytes('medium') && biomeTexBudgetBytes('medium') < biomeTexBudgetBytes('high'), 'cache budget grows with the tier');
  // Built textures really take the capped size and anisotropy.
  clearBiomeTexCache();
  const low = requestBiomeTex('biome_0', 'low')!;
  assert.equal(low.albedo.image.width, BIOME_TEX_TIERS.low.size);
  assert.equal(low.albedo.anisotropy, BIOME_TEX_TIERS.low.anisotropy);
  const high = requestBiomeTex('biome_0', 'high')!;
  assert.equal(high.albedo.image.width, BIOME_TEX_TIERS.high.size);
  assert.equal(high.albedo.anisotropy, BIOME_TEX_TIERS.high.anisotropy);
  clearBiomeTexCache();
  // Low tier skips the world detail/normal taps in the shader (fast phone path).
  assert.ok(/uLow < 0\.5/.test(worldSrc) && /uLow\.value = q === 'low' \? 1 : 0/.test(worldSrc), 'low tier keeps the cheap shader path');
  assert.ok(/if \(this\.terrainU\.uLow\) this\.terrainU\.uLow\.value = q === 'low' \? 1 : 0;/.test(worldSrc));
  assert.ok(/u4kOn/.test(texSrc) || /u4kOn/.test(worldSrc));
});

test('wiring: lazy worker build, prop reuse, weather/light and landmark touches are connected', () => {
  // Background build path and synchronous fallback both exist; the world binds cached sets and asks for missing ones.
  assert.ok(texSrc.includes('prefetchBiomeTex') && texSrc.includes('new Worker(new URL(\'./biomeTex.worker.ts\'') , 'biome sets build lazily in a worker');
  assert.ok(readSrc('src/core/biomeTex.worker.ts').includes('generateBiomeMaps'), 'worker generates the maps off the main thread');
  assert.ok(worldSrc.includes('prefetchBiomeTex') && worldSrc.includes('getBiomeTex') && worldSrc.includes('bindBiomeTextures'), 'world binds cached sets and requests missing ones');
  assert.ok(/this\.sceneryKey = '';/.test(worldSrc.slice(worldSrc.indexOf('private updateSubBiome'), worldSrc.indexOf('private applySubBiomeWeather'))), 'scenery re-scatters for the new sub-biome look');
  // Props and trees share the 4K maps (no new materials, no new draw calls).
  assert.ok(worldSrc.includes('applyPropLook') && /p\.trunk/.test(worldSrc) && /p\.rock/.test(worldSrc) && /p\.grass/.test(worldSrc), 'prop and tree materials take the 4K maps');
  assert.ok(worldSrc.includes('__biomeTex'), 'the old 512 world maps never overwrite the 4K prop maps');
  assert.ok(readSrc('src/core/worldTex.ts').includes('__biomeTex'), 'worldTex respects the biome map lock');
  // Weather type and local light follow the sub-biome without rebuilding geometry.
  assert.ok(worldSrc.includes('applySubBiomeWeather') && /weatherMat\.blending = blending/.test(worldSrc), 'sub-biome weather updates the particle material');
  assert.ok(/this\.sun\.color\.lerp\(this\.subSunTint/.test(worldSrc) && /this\.subFogTint/.test(worldSrc), 'sub-biome light tints the sun and fog');
  assert.ok(worldSrc.includes('continentLookFor') && /const s = look\.sky;/.test(worldSrc), 'continent lighting uses the biome look set');
  // Landmark touches are drawn through the existing instanced meshes.
  for (const kind of ['steamVent', 'glowCap', 'iceShard', 'crystalSpire', 'lavaVent', 'driftwood']) {
    assert.ok(SUB_BIOME_LOOKS.some((l) => l.landmark?.kind === kind), `landmark touch ${kind} is placed by some sub-biome`);
  }
  assert.ok(/Sub-biome landmark touch/.test(worldSrc) && worldSrc.includes('this.rockMesh.setMatrixAt(nRock') && worldSrc.includes('this.coneMesh.setMatrixAt(nCone'), 'landmark touches reuse the instanced rocks, cones and crowns');
  // No extra draw call objects per frame in the new path.
  const bindBlock = worldSrc.slice(worldSrc.indexOf('private bindBiomeTextures'), worldSrc.indexOf('private applyPropLook'));
  assert.ok(bindBlock.length > 200, 'bindBiomeTextures block found');
  assert.ok(!/new THREE\.(Mesh|Points|Line|InstancedMesh)\(/.test(bindBlock), 'binding texture sets creates no scene objects');
  assert.ok(!/renderer\.render\(/.test(bindBlock), 'binding texture sets adds no render pass');
});
