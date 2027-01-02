// Closed continent zones: every continent is an island with open sea between it and its neighbours, walking never
// changes continent, fast travel stays in the current zone and the citadel teleport crystal is the only way across.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONTINENTS, TOWN_PLACES, WORLD, continentCenter, townWorld } from '../shared/constants';
import { landFieldAt, isLandAt, clampWalkStep, SEA_CHANNEL_HALF, SEA_CHANNEL_MIN, WATER_LEVEL } from '../shared/continentShapes';
import { worldHeight, continentAt } from '../shared/world-data';
import {
  ZONE_RULE_LINE, OTHER_CONTINENT_TRAVEL_MESSAGE, GM_ZONE_TELEPORT_MESSAGE, fastTravelRefusal, nearestTownInZone
} from '../shared/continentZones';

const srcGame = readFileSync(new URL('../src/core/game.ts', import.meta.url), 'utf8');
const srcPanels = readFileSync(new URL('../src/ui/panels.ts', import.meta.url), 'utf8');
const srcGm = readFileSync(new URL('../server/gm.ts', import.meta.url), 'utf8');

/** Body of a method in src/core/game.ts, from its declaration to the next top-level `  }` line. */
function methodBody(src: string, signature: string): string {
  const start = src.indexOf(signature);
  assert.ok(start >= 0, `missing ${signature}`);
  const end = src.indexOf('\n  }', start + signature.length);
  return src.slice(start, end + 4);
}

test('every continent is its own island: open sea surrounds it and no land path joins two continents', () => {
  assert.ok(SEA_CHANNEL_MIN >= 120, `minimum sea channel is wide (${SEA_CHANNEL_MIN} m)`);
  // Sample the whole world on a 20 m grid: land cells are connected only inside their own continent.
  const step = 20;
  const nx = Math.round((WORLD.maxX - WORLD.minX) / step), nz = Math.round((WORLD.maxZ - WORLD.minZ) / step);
  const land = new Uint8Array(nx * nz);
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
    const x = WORLD.minX + (ix + 0.5) * step, z = WORLD.minZ + (iz + 0.5) * step;
    if (landFieldAt(x, z) >= 0) land[iz * nx + ix] = 1;
  }
  const seen = new Uint8Array(nx * nz);
  const queue = new Int32Array(nx * nz);
  const components: { continents: Set<number>; cells: number }[] = [];
  for (let start = 0; start < land.length; start++) {
    if (!land[start] || seen[start]) continue;
    let head = 0, tail = 0; queue[tail++] = start; seen[start] = 1;
    const continents = new Set<number>(); let cells = 0;
    while (head < tail) {
      const id = queue[head++]; cells++;
      const ix = id % nx, iz = (id / nx) | 0;
      continents.add(continentAt(WORLD.minX + (ix + 0.5) * step, WORLD.minZ + (iz + 0.5) * step));
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ax = ix + dx, az = iz + dz;
        if (ax < 0 || az < 0 || ax >= nx || az >= nz) continue;
        const nid = az * nx + ax;
        if (land[nid] && !seen[nid]) { seen[nid] = 1; queue[tail++] = nid; }
      }
    }
    components.push({ continents, cells });
  }
  assert.equal(components.length, 9, 'exactly nine separate landmasses');
  for (let c = 0; c < 9; c++) {
    const own = components.filter((k) => k.continents.has(c));
    assert.equal(own.length, 1, `${CONTINENTS[c].name} is one connected landmass`);
    assert.equal(own[0].continents.size, 1, `${CONTINENTS[c].name} touches no other continent`);
    assert.ok(own[0].cells > 1000, `${CONTINENTS[c].name} has real land area`);
  }
  // The strip SEA_CHANNEL_HALF wide along every interior cell border is open sea, so at least SEA_CHANNEL_MIN
  // of water separates neighbouring continents.
  const margin = SEA_CHANNEL_HALF - 1;
  for (const borderX of [-2000, 2000]) for (const dx of [-margin, -margin / 2, 0, margin / 2, margin]) {
    for (let z = -7490; z <= 7490; z += 30) {
      assert.ok(landFieldAt(borderX + dx, z) < 0, `sea on x border ${borderX} (${(borderX + dx).toFixed(0)}, ${z})`);
      if (dx === 0) assert.ok(worldHeight(borderX + dx, z) < WATER_LEVEL, `sea bed below water on x border at z=${z}`);
    }
  }
  for (const borderZ of [-2500, 2500]) for (const dz of [-margin, -margin / 2, 0, margin / 2, margin]) {
    for (let x = -5990; x <= 5990; x += 30) {
      assert.ok(landFieldAt(x, borderZ + dz) < 0, `sea on z border ${borderZ} (${x}, ${(borderZ + dz).toFixed(0)})`);
      if (dz === 0) assert.ok(worldHeight(x, borderZ + dz) < WATER_LEVEL, `sea bed below water on z border at x=${x}`);
    }
  }
});

test('walking toward any continent border never changes continent and stops at the shore', () => {
  const out = { x: 0, z: 0 };
  for (let c = 0; c < 9; c++) {
    const centre = continentCenter(c);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      // Start at the capital town and walk straight toward that border at 1 m per step.
      const cap = TOWN_PLACES.find((t) => t.continent === c && t.capital);
      assert.ok(cap);
      const start = townWorld(cap!.ox, cap!.oz, c);
      let px = start.x, pz = start.z;
      assert.equal(continentAt(px, pz), c);
      let moved = 0;
      for (let i = 0; i < 4000; i++) {
        clampWalkStep(c, px, pz, px + dx, pz + dz, out);
        if (out.x === px && out.z === pz) break;
        // A walk step can slide along the shore; either way it must stay on land of the same continent.
        assert.equal(continentAt(out.x, out.z), c, `${CONTINENTS[c].name}: walking never changes continent`);
        assert.ok(landFieldAt(out.x, out.z) >= 0, `${CONTINENTS[c].name}: walking stays on land`);
        px = out.x; pz = out.z; moved++; void centre;
      }
      assert.ok(moved > 100, `${CONTINENTS[c].name} direction (${dx},${dz}): the hero can walk out of town toward the shore`);
      assert.equal(continentAt(px, pz), c, `${CONTINENTS[c].name}: stopped inside its own zone`);
      // The shore stopped the walk well before the cell border: the closest border is still SEA_CHANNEL_HALF away.
      const distX = Math.min(px - (centre.x - WORLD.contW / 2), (centre.x + WORLD.contW / 2) - px);
      const distZ = Math.min(pz - (centre.z - WORLD.contH / 2), (centre.z + WORLD.contH / 2) - pz);
      assert.ok(Math.min(distX, distZ) >= SEA_CHANNEL_HALF - 1, `${CONTINENTS[c].name}: shore stop leaves the sea channel (${Math.min(distX, distZ).toFixed(1)} m)`);
      assert.ok(landFieldAt(px, pz) < 15, `${CONTINENTS[c].name}: the walk ended at the shoreline`);
    }
  }
  // Zone border guard: even with a hypothetical step across a cell border, clampWalkStep refuses to cross.
  const o = { x: 0, z: 0 };
  const cases: [number, number, number, number, number][] = [
    [0, -2100, -5000, -1900, -5000], // continent 0 -> 1 across x = -2000
    [1, 1900, -5000, 2100, -5000],   // 1 -> 2
    [3, -5000, -2400, -5000, -2600], // 3 -> 0 across z = -2500
    [4, 0, 2400, 0, 2600],           // 4 -> 7 across z = 2500
    [6, -2100, 5000, -1900, 5000],   // 6 -> 7 across x = -2000
  ];
  for (const [c, px, pz, nx, nz] of cases) {
    assert.equal(continentAt(px, pz), c, 'test start is in the named continent');
    assert.notEqual(continentAt(nx, nz), c, 'test step points into another continent');
    clampWalkStep(c, px, pz, nx, nz, o);
    assert.equal(o.x, px); assert.equal(o.z, pz);
    assert.equal(continentAt(o.x, o.z), c, 'walking across a zone border is refused');
  }
});

test('fast travel refuses another continent with the crystal message and allows a visited town in the current zone', () => {
  assert.equal(OTHER_CONTINENT_TRAVEL_MESSAGE, 'Use a teleport crystal in a citadel to travel to another continent.');
  for (let from = 0; from < 9; from++) {
    for (let to = 0; to < 9; to++) {
      for (const visited of [false, true]) {
        const msg = fastTravelRefusal(from, to, visited);
        if (from !== to) assert.equal(msg, OTHER_CONTINENT_TRAVEL_MESSAGE, `zone ${from} -> ${to} is refused with the crystal message`);
        else if (visited) assert.equal(msg, null, `visited town on the same continent is allowed`);
        else assert.ok(msg && /on foot/.test(msg), 'unvisited town on the same continent still asks for a foot visit');
      }
    }
  }
  // travelToTown uses the shared rule before any teleport, so another continent never teleports.
  const travel = methodBody(srcGame, 'travelToTown(townId: string)');
  assert.ok(/fastTravelRefusal\(this\.continentId, t\.continent, this\.save\.visitedTowns\.includes\(townId\)\)/.test(travel), 'travelToTown checks the zone and the visited list');
  assert.ok(/if \(refusal\) return \{ ok: false, message: refusal \}/.test(travel), 'a refusal returns its message');
  assert.ok(travel.indexOf('fastTravelRefusal') < travel.indexOf('this.teleport('), 'the zone check runs before the teleport');
  assert.ok(/this\.teleport\(arrival \? arrival\.x : t\.x, arrival \? arrival\.z : t\.z \+ 34, t\.continent\)/.test(travel), 'an allowed town stays on the same continent');
  // World Map: travel buttons for other continents are disabled and marked "Crystal only".
  assert.ok(/const sameZone = t\.continent === g\.continentId;/.test(srcPanels), 'map marks towns outside the current zone');
  assert.ok(/canGo \? 'Travel' : !sameZone \? 'Crystal only' : 'Not visited'/.test(srcPanels), 'other-continent towns show Crystal only');
  assert.ok(/\$\{canGo \? '' : 'disabled'\}/.test(srcPanels), 'other-continent towns cannot be clicked');
});

test('the teleport crystal is the only cross-zone route and keeps its rules', () => {
  const capitals = TOWN_PLACES.filter((t) => t.capital);
  assert.equal(capitals.length, 9, 'nine citadel crystals');
  for (let c = 0; c < 9; c++) assert.equal(capitals.filter((t) => t.continent === c).length, 1, `${CONTINENTS[c].name} has one citadel crystal`);
  const crystal = methodBody(srcGame, 'teleportToCrystal(townId: string)');
  assert.ok(/!t \|\| !t\.capital/.test(crystal), 'only citadel crystals are valid targets');
  assert.ok(/this\.arena/.test(crystal) && /this\.dungeon/.test(crystal) && /this\.inCombat/.test(crystal), 'blocked in arena, dungeon and combat');
  assert.ok(/this\.teleport\(arrival\.x, arrival\.z, t\.continent\)/.test(crystal), 'crosses to the chosen crystal continent');
  assert.ok(!/t\.continent !== this\.continentId/.test(crystal), 'no same-continent restriction: it reaches all nine');
  assert.ok(/const caps = g\.content\.towns\.filter\(\(t\) => t\.capital\)/.test(srcPanels), 'panel lists all nine citadel crystals');
  assert.ok(/data-a="crystalGo" data-town="\$\{t\.id\}"/.test(srcPanels), 'every crystal can be chosen');
  // Every teleport call in the game loop is either same-zone or the deliberate crystal route.
  const calls = [...srcGame.matchAll(/this\.teleport\(([^;\n]*)\)/g)].map((m) => m[1]);
  assert.equal(calls.length, 4, `four teleport call sites: sigil, respawn, fast travel, crystal (got ${calls.length})`);
  assert.ok(calls.some((a) => a === 'target.pos.x, target.pos.z + 8, this.continentId'), 'dungeon sigil stays on this.continentId');
  assert.ok(calls.some((a) => a === 'arrival ? arrival.x : town.x, arrival ? arrival.z : town.z + 34, town.continent'), 'respawn lands in the town of the current zone');
  assert.ok(calls.some((a) => a === 'arrival ? arrival.x : t.x, arrival ? arrival.z : t.z + 34, t.continent'), 'fast travel lands in a town of the current zone (checked before)');
  assert.ok(calls.some((a) => a === 'arrival.x, arrival.z, t.continent'), 'crystal travel is the cross-zone call');
  // switchContinent is called only from the teleport method and the harmless walking guard.
  const switches = [...srcGame.matchAll(/this\.switchContinent\(([^)]*)\)/g)].map((m) => m[1].trim());
  assert.deepEqual(switches.sort(), ['cont', 'cont, true'], 'only the walk guard and the deliberate teleport switch continents');
});

test('respawn, dungeon, sigil, arena return and GM teleport stay on the current continent', () => {
  // Respawn: nearest town of the current continent, never a town of another zone.
  const towns = TOWN_PLACES.map((t) => ({ ...townWorld(t.ox, t.oz, t.continent), continent: t.continent, id: t.id }));
  for (let c = 0; c < 9; c++) {
    const centre = continentCenter(c);
    const nearBorder = nearestTownInZone(towns, centre.x + 3500, centre.z + 4500, c);
    assert.ok(nearBorder, `${CONTINENTS[c].name}: respawn finds a town in its zone`);
    assert.equal(nearBorder!.continent, c, `${CONTINENTS[c].name}: respawn never picks another continent, even at the far corner`);
    const cap = towns.find((t) => t.continent === c)!;
    assert.equal(nearestTownInZone(towns, cap.x, cap.z, c)!.id, cap.id, 'the nearest town in the zone is chosen');
  }
  const death = methodBody(srcGame, 'private onPlayerDeath(): void');
  assert.ok(/nearestTownInZone\(this\.content\.towns, this\.pos\.x, this\.pos\.z, this\.continentId\)/.test(death), 'respawn picks a town in the current zone');
  assert.ok(!/content\.towns\.reduce/.test(death), 'no all-continent nearest-town scan is left in respawn');
  // Dungeon sigil: targets a dungeon of this.continentId and teleports to this.continentId.
  const useItem = methodBody(srcGame, 'useItem(uid: string)');
  assert.ok(/dungeonsByContinent\[this\.continentId\]/.test(useItem), 'sigil picks a dungeon on the current continent');
  assert.ok(/this\.teleport\(target\.pos\.x, target\.pos\.z \+ 8, this\.continentId\)/.test(useItem), 'sigil stays on the current continent');
  // Dungeon enter/exit and arena enter/exit do not call teleport or switchContinent; they store and restore a position.
  for (const sig of ['enterDungeon(def: DungeonDef): void', 'exitDungeon(silent = false): void', 'private finishArena(win: boolean): void', 'exitArena(silent = false): void']) {
    const body = methodBody(srcGame, sig);
    assert.ok(!/this\.teleport\(|this\.switchContinent\(/.test(body), `${sig} does not change continent`);
  }
  const exitDungeon = methodBody(srcGame, 'exitDungeon(silent = false): void');
  assert.ok(/d\.rt\.def\.pos\.x, 0, d\.rt\.def\.pos\.z \+ 9/.test(exitDungeon), 'dungeon exit returns to its entrance portal');
  const exitArena = methodBody(srcGame, 'exitArena(silent = false): void');
  assert.ok(/a\.returnPos\.x, 0, a\.returnPos\.z/.test(exitArena), 'arena exit returns to the spot where the duel started');
  assert.ok(/const returnPos = \{ x: this\.pos\.x, y: this\.pos\.y, z: this\.pos\.z, yaw: this\.yaw \}/.test(methodBody(srcGame, 'enterArena(pvp?: { foeToken: string; foeName: string }): void')), 'arena remembers the entry spot on the same continent');
  // GM /teleport refuses a target on another continent.
  assert.ok(/if \(continent !== continentAt\(save\.pos\.x, save\.pos\.z\)\) return deny\(GM_ZONE_TELEPORT_MESSAGE\)/.test(srcGm), 'GM teleport stays in the current continent');
  assert.equal(GM_ZONE_TELEPORT_MESSAGE, 'GM teleport stays in your current continent. Use a teleport crystal to cross zones.');
});

test('locked-door summary line appears in the World Map and the Teleport Crystal panel', () => {
  assert.match(ZONE_RULE_LINE, /One continent, one zone\./);
  assert.match(ZONE_RULE_LINE, /[Cc]rystals are the only way/);
  const renderMap = srcPanels.slice(srcPanels.indexOf('private renderMap()'), srcPanels.indexOf('private renderTeleportCrystal()'));
  const renderCrystal = srcPanels.slice(srcPanels.indexOf('private renderTeleportCrystal()'), srcPanels.indexOf('private paintBigMap()'));
  assert.ok(/🔒 \$\{escapeHtml\(ZONE_RULE_LINE\)\}/.test(renderMap), 'World Map shows the locked-door rule line');
  assert.ok(/🔒 \$\{escapeHtml\(ZONE_RULE_LINE\)\}/.test(renderCrystal), 'Teleport Crystal panel shows the locked-door rule line');
  assert.ok(/Fast travel stays inside \$\{escapeHtml\(zoneName\)\}\. Use a teleport crystal in a citadel to travel to another continent\./.test(renderMap), 'World Map explains the fast travel rule in two short sentences');
});
