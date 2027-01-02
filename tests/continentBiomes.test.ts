// Regression tests for the continent outlines, the biome character of each continent and the sub-biomes
// that hold each monster type.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CONTINENTS, TOWN_PLACES, WORLD, continentCenter, townWorld
} from '../shared/constants';
import { landFieldAt, isLandAt, WATER_LEVEL } from '../shared/continentShapes';
import {
  SUB_BIOMES, subBiomesForContinent, subBiomeAt, subBiomeForMonster, subBiomeIndexIn
} from '../shared/biomes';
import { worldHeight, TOWN_FLATS } from '../shared/world-data';
import {
  HUNTING_GROUNDS, huntingGroundsForContinent, huntingGroundForTown, roadPlans, starterTownAt
} from '../src/core/wilds';
import { inTownSpawnExclusion, townEdgeRadius, townClearRadius } from '../src/core/spawnRules';
import { CITADEL_SPEC } from '../shared/citadelSpec';

const monsters: any[] = JSON.parse(readFileSync('src/data/generated/monsters.json', 'utf8')).monsters;
const world = JSON.parse(readFileSync('src/data/generated/world.json', 'utf8'));
const dungeons: any[] = JSON.parse(readFileSync('src/data/generated/dungeons.json', 'utf8')).dungeons;

test('every continent has its own non-rectangular outline: land inside, sea beyond the edge, sea bed under water', () => {
  const signatures: string[] = [];
  for (let c = 0; c < 9; c++) {
    const centre = continentCenter(c);
    const edges: number[] = [];
    for (let k = 0; k < 72; k++) {
      const a = (k / 72) * Math.PI * 2;
      let last = 0;
      for (let r = 100; r < 3300; r += 15) {
        if (isLandAt(centre.x + Math.cos(a) * r, centre.z + Math.sin(a) * r)) last = r;
        else if (last > 0 && r > last + 60) break;
      }
      assert.ok(last > 800, `${CONTINENTS[c].name} angle ${k}: land reaches beyond 800 m`);
      edges.push(last);
    }
    const min = Math.min(...edges), max = Math.max(...edges);
    assert.ok(max - min >= 300, `${CONTINENTS[c].name}: outline is not a rectangle or circle (edge ranges ${min}..${max} m)`);
    const avg = edges.reduce((a, b) => a + b, 0) / edges.length;
    const sq = edges.reduce((a, b) => a + (b - avg) ** 2, 0) / edges.length;
    assert.ok(Math.sqrt(sq) >= 90, `${CONTINENTS[c].name}: coast varies enough (std ${Math.sqrt(sq).toFixed(0)} m)`);
    // Land fills the middle, but the cell corners are sea.
    assert.ok(isLandAt(centre.x, centre.z), `${CONTINENTS[c].name}: continent centre is land`);
    for (const [ox, oz] of [[-1990, -2480], [1990, -2480], [-1990, 2480], [1990, 2480]]) {
      assert.equal(isLandAt(centre.x + ox, centre.z + oz), false, `${CONTINENTS[c].name}: corner (${ox},${oz}) is sea`);
    }
    // Just beyond the edge is sea; the sea bed is below the water plane.
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      let r = 200;
      while (r < 3400 && isLandAt(centre.x + Math.cos(a) * r, centre.z + Math.sin(a) * r)) r += 20;
      const sx = centre.x + Math.cos(a) * (r + 150), sz = centre.z + Math.sin(a) * (r + 150);
      if (Math.abs(sx - centre.x) >= 1990 || Math.abs(sz - centre.z) >= 2490) continue;
      assert.equal(landFieldAt(sx, sz) < 0, true, `${CONTINENTS[c].name}: sea beyond coast at angle ${k}`);
      assert.ok(worldHeight(sx, sz) < WATER_LEVEL, `${CONTINENTS[c].name}: sea bed is below water at angle ${k}`);
    }
    // A land fraction clearly below a full rectangle (sea all around), clearly above a small isle.
    let land = 0, total = 0;
    for (let iz = 0; iz < 40; iz++) for (let ix = 0; ix < 32; ix++) {
      const x = centre.x + ((ix + 0.5) / 32 - 0.5) * WORLD.contW, z = centre.z + ((iz + 0.5) / 40 - 0.5) * WORLD.contH;
      total++; if (isLandAt(x, z)) land++;
    }
    const frac = land / total;
    assert.ok(frac > 0.55 && frac < 0.92, `${CONTINENTS[c].name}: land fraction ${frac.toFixed(2)} leaves room for sea`);
    signatures.push(edges.map((e) => Math.round(e / 80)).join(','));
  }
  assert.equal(new Set(signatures).size, 9, 'all nine outlines are different');
});

test('shore is solid walkable land: the inside edge stands above water and slopes into the sea', () => {
  for (let c = 0; c < 9; c++) {
    const centre = continentCenter(c);
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      let r = 200;
      while (r < 3400 && isLandAt(centre.x + Math.cos(a) * r, centre.z + Math.sin(a) * r)) r += 10;
      const inX = centre.x + Math.cos(a) * (r - 25), inZ = centre.z + Math.sin(a) * (r - 25);
      if (Math.abs(inX - centre.x) >= 1980 || Math.abs(inZ - centre.z) >= 2480) continue;
      assert.ok(landFieldAt(inX, inZ) > 0, `${CONTINENTS[c].name}: inside the shore is land`);
      assert.ok(worldHeight(inX, inZ) >= 2.5, `${CONTINENTS[c].name}: inside shore is above water (${worldHeight(inX, inZ).toFixed(2)} m)`);
    }
  }
});

test('towns, citadels, gates, roads, hunting grounds, landmarks, dungeons and world bosses all sit on land', () => {
  for (const t of TOWN_PLACES) {
    const p = townWorld(t.ox, t.oz, t.continent);
    assert.ok(landFieldAt(p.x, p.z) > 150, `${t.id}: town centre sits well inside land`);
    if (t.capital) {
      for (const [dx, dz] of [[250, 250], [-250, 250], [250, -250], [-250, -250]]) {
        assert.ok(landFieldAt(p.x + dx, p.z + dz) > 60, `${t.id}: citadel square corner (${dx},${dz}) on land`);
      }
    }
    for (const plan of roadPlans(t.id, t.capital)) {
      for (let r = plan.startR; r <= plan.endR; r += 15) {
        const x = p.x + plan.dx * r, z = p.z + plan.dz * r;
        assert.ok(isLandAt(x, z), `${t.id} ${plan.dir}: road at ${r.toFixed(0)} m is on land`);
        assert.ok(landFieldAt(x, z) > 0, `${t.id} ${plan.dir}: road stays inside the coastline`);
      }
    }
  }
  for (const flat of TOWN_FLATS) {
    assert.ok(Math.abs(worldHeight(flat.x, flat.z) - flat.y) < 1e-3, `${flat.id}: town plateau height unchanged`);
  }
  for (const g of HUNTING_GROUNDS) for (const p of g.packs) for (const m of p.members) {
    assert.ok(landFieldAt(m.x, m.z) > 30, `${g.id}: hunting member on solid land`);
    assert.ok(!inTownSpawnExclusion(m.x, m.z, TOWN_FLATS), `${g.id}: hunting member outside the town clear ring`);
  }
  for (const l of world.landmarks) assert.ok(landFieldAt(l.x, l.z) > 40, `${l.id}: landmark on land`);
  for (const b of world.worldBosses) assert.ok(landFieldAt(b.spawn.x, b.spawn.z) > 40, `${b.id}: world boss on land`);
  for (const d of dungeons) assert.ok(landFieldAt(d.pos.x, d.pos.z) > 40, `${d.id}: dungeon portal on land`);
});

test('each continent biome is its own place: unique ground, sky, water, tree and weather set', () => {
  const sigs = new Set<string>();
  for (const c of CONTINENTS) {
    const sig = [c.ground.low, c.ground.mid, c.ground.high, c.ground.rock, c.ground.accent, c.sky.top, c.sky.horizon, c.sky.waterDeep, c.sky.waterShallow, c.tree, c.weather.type, c.weather.color].join('|');
    sigs.add(sig);
    assert.ok(c.biome.length > 5 && c.blurb.length > 10, `${c.name}: biome description exists`);
    assert.ok(c.treeDensity >= 0 && c.rockDensity > 0 && c.grassDensity >= 0, `${c.name}: tree, rock and grass cover defined`);
    assert.ok(c.weather.count > 0 && c.weather.speed > 0 && c.weather.size > 0, `${c.name}: weather particles defined`);
  }
  assert.equal(sigs.size, 9, 'all nine biome looks differ');
  const trees = new Set(CONTINENTS.map((c) => c.tree));
  const weather = new Set(CONTINENTS.map((c) => c.weather.type));
  assert.ok(trees.size >= 5, 'several tree kinds separate the continents');
  assert.ok(weather.size >= 5, 'several weather particle kinds separate the continents');
  // Terrain relief is shaped per continent, not one shared formula.
  const src = readFileSync(new URL('../shared/world-data.ts', import.meta.url), 'utf8');
  for (const marker of ['Mirefen: flat wetland', 'Solmara: open gold plains', 'Emberreach: volcanic cones', 'Sah\'Rim: red canyon plateau']) {
    assert.ok(src.includes(marker), `relief style present: ${marker}`);
  }
});

test('every continent has five sub-biomes, each with its own ground, props and weather/light character', () => {
  assert.equal(SUB_BIOMES.length, 45);
  for (let c = 0; c < 9; c++) {
    const list = subBiomesForContinent(c);
    assert.equal(list.length, 5, `${CONTINENTS[c].name}: five sub-biomes`);
    assert.equal(new Set(list.map((s) => s.name)).size, 5, 'unique sub-biome names');
    const looks = new Set(list.map((s) => [s.ground.low, s.ground.mid, s.ground.high, s.ground.rock, s.ground.accent, s.prop, s.light, s.weather.tint, s.weather.opacity, s.fog, s.splat.join(',')].join('|')));
    assert.equal(looks.size, 5, `${CONTINENTS[c].name}: every sub-biome looks and feels different`);
    for (const s of list) {
      assert.ok(s.id && s.name && s.habitat, `${s.id}: named with a habitat`);
      assert.ok(s.zones.length >= 1, `${s.id}: has at least one zone`);
      assert.ok(s.propDensity > 0 && s.prop.length > 0, `${s.id}: small props defined`);
      assert.ok(Math.abs(s.splat.reduce((a, b) => a + b, 0) - 1) < 0.02, `${s.id}: splat weights sum to 1`);
      assert.ok(s.tree >= 0 && s.fog > 0 && s.weather.opacity > 0, `${s.id}: weather and light character defined`);
    }
    // Every sub-biome owns real ground on the continent (visible while walking).
    const centre = continentCenter(c);
    const counts = [0, 0, 0, 0, 0];
    for (let iz = 0; iz < 50; iz++) for (let ix = 0; ix < 40; ix++) {
      const x = centre.x + ((ix + 0.5) / 40 - 0.5) * WORLD.contW, z = centre.z + ((iz + 0.5) / 50 - 0.5) * WORLD.contH;
      if (!isLandAt(x, z)) continue;
      counts[subBiomeIndexIn(c, x - centre.x, z - centre.z)]++;
    }
    for (let s = 0; s < 5; s++) assert.ok(counts[s] >= 20, `${CONTINENTS[c].name} sub-biome ${s}: owns ${counts[s]} land samples`);
  }
});

test('every monster type is tied to one sub-biome of its continent, and every sub-biome has monsters', () => {
  for (let c = 0; c < 9; c++) {
    const list = monsters.filter((m) => m.continent === c);
    const mine = subBiomesForContinent(c);
    for (const m of list) {
      const sb = subBiomeForMonster(c, m.habitat);
      assert.equal(sb.continent, c, `${m.name}: sub-biome is on its continent`);
      assert.ok(mine.includes(sb), `${m.name}: mapped to one of the continent's sub-biomes`);
      assert.equal(sb.habitat, m.habitat, `${m.name}: sub-biome matches its habitat`);
    }
    for (const s of mine) {
      assert.ok(list.some((m) => subBiomeForMonster(c, m.habitat).id === s.id), `${s.id} (${s.name}): has at least one monster type`);
    }
    assert.equal(new Set(list.map((m) => subBiomeForMonster(c, m.habitat).id)).size, 5, `${CONTINENTS[c].name}: all five sub-biomes are used`);
  }
});

test('every hunting ground pack sits in a sub-biome that has a monster in its level band, outside the clear ring', () => {
  for (const g of HUNTING_GROUNDS) {
    const place = TOWN_PLACES.find((p) => p.id === g.townId)!;
    const tw = townWorld(place.ox, place.oz, place.continent);
    const edge = townEdgeRadius({ x: tw.x, z: tw.z, capital: place.capital });
    const list = monsters.filter((m) => m.continent === place.continent);
    for (const pack of g.packs) for (const m of pack.members) {
      const d = Math.hypot(m.x - tw.x, m.z - tw.z) - edge;
      assert.ok(d >= 150, `${g.id}: member is ${d.toFixed(1)} m beyond the edge, outside the 150 m clear ring`);
      assert.equal(inTownSpawnExclusion(m.x, m.z, TOWN_FLATS), false, `${g.id}: member outside the clear area`);
      const here = subBiomeAt(m.x, m.z);
      const ok = list.some((mon) => mon.level >= g.levelMin && mon.level <= g.levelMax && subBiomeForMonster(place.continent, mon.habitat).id === here.id);
      assert.ok(ok, `${g.id}: sub-biome ${here.name} has a level ${g.levelMin}-${g.levelMax} monster`);
    }
  }
  // Starter ground south of Vardfjell: level 1-3 monsters and its own sub-biome.
  const starter = huntingGroundForTown('hearthvale')!;
  assert.equal(starter.name, 'Frostpine Glade');
  assert.equal(starter.levelMin, 1); assert.equal(starter.levelMax, 3);
  const sb = subBiomeAt(starter.x, starter.z);
  const low = monsters.filter((m) => m.continent === 0 && m.level <= 3 && subBiomeForMonster(0, m.habitat).id === sb.id);
  assert.ok(low.length >= 1, 'starter ground has level 1-3 monsters in its own sub-biome');
  for (const p of starter.packs) for (const m of p.members) {
    assert.ok(starterTownAt(m.x, m.z), 'starter members are in the starter zone');
    assert.equal(isLandAt(m.x, m.z), true, 'starter members are on land');
  }
});

test('hunting grounds are reachable on land from every town gate; spawner only spawns in the monster sub-biome', () => {
  for (const g of HUNTING_GROUNDS) {
    const place = TOWN_PLACES.find((p) => p.id === g.townId)!;
    const tw = townWorld(place.ox, place.oz, place.continent);
    const plan = roadPlans(place.id, place.capital).find((p) => p.dir === g.dir)!;
    assert.ok(plan.endR >= g.distance + g.radius - 4.01, `${g.id}: road reaches the hunting ground`);
    for (let r = plan.startR; r <= plan.endR; r += 10) {
      assert.ok(isLandAt(tw.x + plan.dx * r, tw.z + plan.dz * r), `${g.id}: road sample at ${r.toFixed(0)} m is on land`);
    }
    const clears = TOWN_FLATS.filter((t) => g.id === `hg_${t.id}`).map((t) => townClearRadius(t));
    assert.ok(g.distance - g.radius >= clears[0], `${g.id}: ground reserve is outside the clear ring`);
  }
  // Every sub-biome has its own monster pool, so a random spawn inside it can always pick a mapped type.
  for (let c = 0; c < 9; c++) {
    const list = monsters.filter((m) => m.continent === c);
    for (const s of subBiomesForContinent(c)) {
      const pool = list.filter((m) => subBiomeForMonster(c, m.habitat).id === s.id);
      assert.ok(pool.length > 0, `${s.id}: random spawn pool exists`);
    }
  }
  const game = readFileSync(new URL('../src/core/game.ts', import.meta.url), 'utf8');
  assert.ok(/subBiomeForMonster\(this\.continentId, d\.habitat\)\.id === here\.id/.test(game), 'random spawns filter by the sub-biome at the spawn point');
  assert.ok(/subBiomeAt\(mx, mz\)\.id !== here\.id/.test(game), 'pack members stay in the monster sub-biome');
  assert.ok(/huntingMonster\(list, ground, member\.level, seed, member\.x, member\.z\)/.test(game), 'hunting ground picks a monster from the member sub-biome');
  assert.ok(/landFieldAt\(x, z\) < 18/.test(game), 'random spawns stay off the shore');
  const shapes = readFileSync(new URL('../shared/continentShapes.ts', import.meta.url), 'utf8');
  assert.ok(/clampWalkStep\(this\.continentId, this\.pos\.x, this\.pos\.z, nx, nz, this\.walkStep\)/.test(game), 'moveHero clamps walk steps with the shared zone helper');
  assert.ok(/landFieldAt\(nx, nz\) < 0/.test(shapes) && /cellIndexAt\(out\.x, out\.z\) !== continent/.test(shapes), 'hero cannot walk into the sea or across a zone border');
});

test('world map and minimap draw the continent outline and sub-biome regions', () => {
  const ui = readFileSync(new URL('../src/ui/ui.ts', import.meta.url), 'utf8');
  const panels = readFileSync(new URL('../src/ui/panels.ts', import.meta.url), 'utf8');
  const shape = readFileSync(new URL('../src/ui/mapShape.ts', import.meta.url), 'utf8');
  assert.ok(shape.includes('continentLandField') && shape.includes('subBiomeIndexIn'), 'map shape raster reads the shared outline and sub-biome regions');
  assert.ok(ui.includes('drawContinentMap'), 'minimap draws the continent outline');
  assert.ok(panels.includes('drawContinentMap') && panels.includes('subBiomesForContinent'), 'world map draws the outline and names the sub-biomes');
  const worker = readFileSync(new URL('../src/world/terrain.worker.ts', import.meta.url), 'utf8');
  assert.ok(worker.includes('subBiomeAt') && worker.includes('landFieldAt'), 'terrain generator follows the outline and sub-biome ground');
  const worldSrc = readFileSync(new URL('../src/world/world.ts', import.meta.url), 'utf8');
  assert.ok(worldSrc.includes('landFieldAt') && worldSrc.includes('subBiomeAt'), 'scenery follows the outline and sub-biomes');
  assert.ok(worldSrc.includes('updateSubBiome'), 'local weather/light follows the sub-biome');
});

void CITADEL_SPEC;
void WORLD;
