// Regression test for the nine initial monster spawns failing around a new hero.
// The old 95 m town exclusion rejected every point of the 16-36 m initial ring around the town spawn;
// the 60 m exclusion (outside the 52 m plateau) leaves open ground while still keeping monsters out of town.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newSave } from '../src/systems/save';
import { TOWN_PLACES, continentCenter } from '../shared/constants';
import { continentAt, TOWN_FLATS } from '../shared/world-data';
import { TOWN_SPAWN_EXCLUSION, inTownSpawnExclusion } from '../src/core/spawnRules';

test('initial spawn ring around the new hero has valid open-world points outside the 60 m town exclusion', () => {
  assert.equal(TOWN_SPAWN_EXCLUSION, 60);
  const spawn = newSave('SpawnTester').pos;
  const c0 = continentCenter(0);
  const cx = c0.x + TOWN_PLACES[0].ox, cz = c0.z + TOWN_PLACES[0].oz;
  assert.equal(spawn.x, cx);
  assert.equal(spawn.z, cz + 34);
  let allowed = 0, oldAllowed = 0;
  for (let r = 16; r <= 36; r += 4) {
    for (let k = 0; k < 36; k++) {
      const a = (k / 36) * Math.PI * 2;
      const x = spawn.x + Math.cos(a) * r, z = spawn.z + Math.sin(a) * r;
      if (continentAt(x, z) !== 0) continue;
      if (!inTownSpawnExclusion(x, z, TOWN_FLATS)) allowed++;
      // The old 95 m radius (still in TOWN_FLATS list shape test) would reject all of these.
      let near = false;
      for (const t of TOWN_FLATS) if ((x - t.x) ** 2 + (z - t.z) ** 2 < 95 * 95) { near = true; break; }
      if (!near) oldAllowed++;
    }
  }
  assert.ok(allowed > 20, `expected many allowed initial spawn points, got ${allowed}`);
  assert.equal(oldAllowed, 0, 'the old 95 m exclusion rejected every initial spawn point');
  // A point closer than 60 m to town is still rejected.
  assert.equal(inTownSpawnExclusion(cx, cz + 20, TOWN_FLATS), true);
});

test('game retries each initial spawn and uses the shared town exclusion', () => {
  const src = readFileSync(new URL('../src/core/game.ts', import.meta.url), 'utf8');
  assert.ok(/inTownSpawnExclusion\(x, z, TOWN_FLATS\)/.test(src), 'pickSpawnPoint uses the shared exclusion');
  assert.ok(!/< 95 \* 95/.test(src), 'old 95 m exclusion is gone');
  const init = /private spawnInitialMonsters\(\): void \{[\s\S]*?\n  \}/.exec(src)?.[0] ?? '';
  assert.ok(/for \(let i = 0; i < 9; i\+\+\)/.test(init) && /tries < 12/.test(init), 'nine initial spawns with retries');
  assert.ok(/private spawnOneMonster\(initial = false\): boolean/.test(src), 'spawnOneMonster reports success so retries work');
});
