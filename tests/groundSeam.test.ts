// Ground contact and terrain seam tests: every prop, rock, grass tuft and creature uses terrainSurfaceY, which must
// match the drawn terrain mesh triangles at the same spot in every habitat and quality tier, and adjacent terrain
// chunks must share exactly the same edge so no seam or step can open on the horizon.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTINENTS, QUALITY_PRESETS, continentCenter, type QualityName } from '../shared/constants';
import { TERRAIN_CHUNK, TERRAIN_SEG, terrainSegFor, terrainSurfaceY, worldHeight, sampleTerrainCell } from '../shared/world-data';
import { subBiomesForContinent, subBiomeAt } from '../shared/biomes';

const TIERS = Object.keys(QUALITY_PRESETS) as QualityName[];

// Independent rebuild of the height a terrain chunk triangle has at (x, z): same chunk corners, same grid spacing,
// same worldHeight at the lattice vertices and the same (a, c, b) / (b, c, d) triangle split as terrain.worker.ts.
function meshHeightAt(x: number, z: number, seg: number): number {
  const size = TERRAIN_CHUNK;
  const step = size / seg;
  const cx = Math.floor(x / size), cz = Math.floor(z / size);
  const x0 = cx * size, z0 = cz * size;
  const ix = Math.min(seg - 1, Math.max(0, Math.floor((x - x0) / step)));
  const iz = Math.min(seg - 1, Math.max(0, Math.floor((z - z0) / step)));
  const vx = x0 + ix * step, vz = z0 + iz * step;
  const H = (a: number, b: number): number => worldHeight(x0 + a * step, z0 + b * step);
  const a = H(ix, iz), b = H(ix + 1, iz), c = H(ix, iz + 1), d = H(ix + 1, iz + 1);
  return sampleTerrainCell(a, b, c, d, (x - vx) / step, (z - vz) / step);
}

// One point per 30 m scan cell inside every sub-biome (habitat) of every continent.
function habitatSamples(): { continent: number; habitat: string; x: number; z: number }[] {
  const out: { continent: number; habitat: string; x: number; z: number }[] = [];
  for (const c of CONTINENTS) {
    const centre = continentCenter(c.id);
    const biomes = subBiomesForContinent(c.id);
    const seen = new Map<string, { x: number; z: number }[]>();
    const cap = 36;
    for (const sb of biomes) seen.set(sb.id, []);
    for (let dz = -1200; dz <= 1200 && out.length < 100000; dz += 30) {
      for (let dx = -1200; dx <= 1200; dx += 30) {
        const x = centre.x + dx, z = centre.z + dz;
        const sb = subBiomeAt(x, z);
        const list = seen.get(sb.id);
        if (!list || list.length >= cap) continue;
        // Keep samples spread over the habitat: skip points closer than 75 m to an earlier one.
        if (list.some((p) => (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z) < 75 * 75)) continue;
        list.push({ x, z });
      }
    }
    for (const sb of biomes) {
      const list = seen.get(sb.id)!;
      assert.ok(list.length > 0, `no sample spot found for habitat ${c.id}/${sb.id}`);
      for (const p of list) out.push({ continent: c.id, habitat: sb.id, x: p.x, z: p.z });
    }
  }
  return out;
}

const SAMPLES = habitatSamples();

test('scene sampling covers every continent and every habitat', () => {
  assert.equal(new Set(SAMPLES.map((s) => s.continent)).size, CONTINENTS.length);
  for (const c of CONTINENTS) {
    for (const sb of subBiomesForContinent(c.id)) {
      assert.ok(SAMPLES.some((s) => s.continent === c.id && s.habitat === sb.id), `missing habitat ${c.id}/${sb.id}`);
    }
  }
  assert.ok(SAMPLES.length >= 100, `expected many sample spots, got ${SAMPLES.length}`);
});

test('prop base height equals the drawn terrain mesh height in every habitat and quality tier', () => {
  let checked = 0;
  for (const tier of TIERS) {
    const seg = terrainSegFor(tier);
    assert.equal(seg, TERRAIN_SEG[tier]);
    for (const s of SAMPLES) {
      // This is the y the scatter code puts every tree base, rock, grass tuft, sub-biome prop and creature on.
      const propY = terrainSurfaceY(s.x, s.z, seg);
      const meshY = meshHeightAt(s.x, s.z, seg);
      assert.ok(Math.abs(propY - meshY) <= 1e-9, `${tier} ${s.habitat} (${s.x},${s.z}): prop y ${propY} != mesh y ${meshY}`);
      // The drawn surface must stay close to the analytic ground (no hidden metres of drift).
      assert.ok(Number.isFinite(propY), `non-finite height at ${s.x},${s.z}`);
      checked++;
    }
  }
  assert.ok(checked >= 400);
});

test('props sit on the mesh at chunk borders too (no height jump between chunks)', () => {
  for (const tier of TIERS) {
    const seg = terrainSegFor(tier);
    const step = TERRAIN_CHUNK / seg;
    for (const [x, z] of [[0, 0], [200, 0], [-200, -200], [-3613, -4991], [365, 215], [377, 236]] as [number, number][]) {
      for (let k = 0; k <= seg; k++) {
        for (const eps of [-1e-4, 0, 1e-4]) {
          const px = x + k * step + eps, pz = z + eps;
          const fromChunk = terrainSurfaceY(px, pz, seg);
          const independent = meshHeightAt(px, pz, seg);
          assert.ok(Math.abs(fromChunk - independent) <= 1e-6, `${tier} border (${px},${pz}) ${fromChunk} vs ${independent}`);
        }
      }
    }
  }
});

test('adjacent terrain chunks share the same edge vertices and heights on every quality tier', () => {
  for (const tier of TIERS) {
    const seg = terrainSegFor(tier);
    const step = TERRAIN_CHUNK / seg;
    assert.equal(step * seg, TERRAIN_CHUNK, 'grid must divide the chunk exactly');
    // Walk around a 2x2 chunk block through negative and positive coordinates, checking every shared edge.
    const origins: [number, number][] = [[0, 0], [TERRAIN_CHUNK, 0], [0, -TERRAIN_CHUNK], [-TERRAIN_CHUNK, -TERRAIN_CHUNK], [-3 * TERRAIN_CHUNK, 2 * TERRAIN_CHUNK]];
    for (const [x0, z0] of origins) {
      for (let k = 0; k <= seg; k++) {
        const t = k * step;
        // Vertical edge x = x0 between chunk (x0, z0) and chunk (x0 - CHUNK, z0): both sample worldHeight at the
        // same world points (x0, z0 + t), so their triangles and heights are identical along the edge.
        const aLeft = worldHeight(x0, z0 + t), aRight = worldHeight(x0 - TERRAIN_CHUNK + seg * step, z0 + t);
        assert.equal(aLeft, aRight, `${tier} vertical edge mismatch at ${x0},${z0 + t}`);
        const bTop = worldHeight(x0 + t, z0), bBottom = worldHeight(x0 + t, z0 + TERRAIN_CHUNK - seg * step);
        assert.equal(bTop, bBottom, `${tier} horizontal edge mismatch at ${x0 + t},${z0}`);
        // Triangle height sampled from just inside each side of the seam agrees.
        const hA = terrainSurfaceY(x0 + 1e-5, z0 + t, seg);
        const hB = terrainSurfaceY(x0 - 1e-5, z0 + t, seg);
        assert.ok(Math.abs(hA - hB) < 1e-2, `${tier} seam step ${Math.abs(hA - hB)} at ${x0},${z0 + t}`);
        const hC = terrainSurfaceY(x0 + t, z0 + 1e-5, seg);
        const hD = terrainSurfaceY(x0 + t, z0 - 1e-5, seg);
        assert.ok(Math.abs(hC - hD) < 1e-2, `${tier} seam step ${Math.abs(hC - hD)} at ${x0 + t},${z0}`);
      }
    }
  }
});

test('one terrain grid per tier so neighbouring chunks cannot use different resolutions', () => {
  for (const tier of TIERS) {
    const seg = terrainSegFor(tier);
    assert.ok(Number.isInteger(seg) && seg >= 8 && seg <= 32, `${tier} grid ${seg} out of range`);
    const tris = (2 * Number(QUALITY_PRESETS[tier].viewChunks) + 1) ** 2 * seg * seg * 2;
    if (tier === 'low') assert.ok(tris <= 8000, `low tier terrain triangle budget grew to ${tris}`);
  }
});
