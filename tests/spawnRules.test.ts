// Regression tests for the open-world monster spawn clear area around towns.
// No normal monster spawns, and none is left standing, within 150 m of any town centre (capitals included),
// so a level 1 hero at Hearthvale never meets a mob at the gate. World bosses are unaffected (see townSafeZone.test.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newSave } from '../src/systems/save';
import { TOWN_PLACES, continentCenter } from '../shared/constants';
import { continentAt, TOWN_FLATS } from '../shared/world-data';
import { TOWN_CLEAR_RADIUS, townEdgeRadius, townClearRadius, inTownSpawnExclusion, spawnPointAllowed } from '../src/core/spawnRules';
import { CITADEL_SPEC } from '../shared/citadelSpec';

test('the town clear area is 150 m from every town built-up edge (400 m from a capital centre, 198 m from a small town)', () => {
  assert.equal(TOWN_CLEAR_RADIUS, 150);
  assert.ok(TOWN_FLATS.some((t) => t.capital) && TOWN_FLATS.some((t) => !t.capital), 'both town kinds exist');
  for (const t of TOWN_FLATS) {
    const clear = townClearRadius(t);
    assert.equal(clear, townEdgeRadius(t) + 150, `${t.id}: clear radius is edge + 150 m`);
    assert.equal(clear, t.capital ? 400 : 198, `${t.id}: clear radius value`);
    assert.equal(inTownSpawnExclusion(t.x + clear - 0.1, t.z, TOWN_FLATS), true, `${t.id}: just inside the clear area`);
    assert.equal(inTownSpawnExclusion(t.x + clear + 0.1, t.z, TOWN_FLATS), false, `${t.id}: just outside the clear area`);
    assert.equal(spawnPointAllowed(t.x, t.z, TOWN_FLATS), false, `${t.id}: town centre never spawns`);
    assert.equal(spawnPointAllowed(t.x + clear + 0.1, t.z, TOWN_FLATS), true, `${t.id}: open ground outside the clear area`);
  }
});

test('the initial spawn ring around a new hero at Hearthvale has no allowed point inside the 150 m clear area', () => {
  const spawn = newSave('SpawnTester').pos;
  const c0 = continentCenter(0);
  const cx = c0.x + TOWN_PLACES[0].ox, cz = c0.z + TOWN_PLACES[0].oz;
  assert.equal(spawn.x, cx);
  assert.equal(spawn.z, cz + CITADEL_SPEC.spawnLocalZ);
  let allowed = 0, counted = 0;
  for (let r = 16; r <= 36; r += 4) {
    for (let k = 0; k < 36; k++) {
      const a = (k / 36) * Math.PI * 2;
      const x = spawn.x + Math.cos(a) * r, z = spawn.z + Math.sin(a) * r;
      if (continentAt(x, z) !== 0) continue;
      counted++;
      if (!inTownSpawnExclusion(x, z, TOWN_FLATS)) allowed++;
    }
  }
  assert.ok(counted > 100, 'tested the whole ring');
  assert.equal(allowed, 0, 'a fresh hero in town is never surrounded by monsters');
  // A point far out in open ground is allowed.
  assert.equal(inTownSpawnExclusion(cx + 400, cz + 400, TOWN_FLATS), false);
});

test('game retries each initial spawn, checks every pack member and uses the shared town exclusion', () => {
  const src = readFileSync(new URL('../src/core/game.ts', import.meta.url), 'utf8');
  assert.ok(/inTownSpawnExclusion\(x, z, TOWN_FLATS\)/.test(src), 'pickSpawnPoint uses the shared exclusion');
  assert.ok(/inTownSpawnExclusion\(mx, mz, TOWN_FLATS\)/.test(src), 'pack members are checked against the exclusion too');
  const init = /private spawnInitialMonsters\(\): void \{[\s\S]*?\n  \}/.exec(src)?.[0] ?? '';
  assert.ok(/for \(let i = 0; i < 9; i\+\+\)/.test(init) && /tries < 12/.test(init), 'nine initial spawns with retries');
  assert.ok(/private spawnOneMonster\(initial = false\): boolean/.test(src), 'spawnOneMonster reports success so retries work');
});
