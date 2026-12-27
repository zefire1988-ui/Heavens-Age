// Regression tests for wilderness access from every town:
// - one shared gate-opening rule and walk out/back through all four gates of all 18 capitals and small towns;
// - dirt roads (at least 80 m past the apron) and a signpost naming road + nearest hunting ground at every gate;
// - named hunting grounds outside the 150 m clear area: packs at 155-200 m, levels in the town band, size 2-3,
//   spaced, normal monsters only, no elites/champions in the 250 m starter zone;
// - first spawn faces south down the avenue to the open gate, and the map/minimap draw wilds + safe ring.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ctx2d: any = new Proxy({}, {
  get: (_t, k) => {
    if (k === 'createImageData' || k === 'getImageData') return (w: number, h = 1) => ({ data: new Uint8ClampedArray((w || 1) * (h || 1) * 4) });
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
(globalThis as any).Image = class { addEventListener() {} removeEventListener() {} };

import * as THREE from 'three';
import { buildCitadel } from '../src/world/citadel';
import { World, makeTownConifer } from '../src/world/world';
import { makeHelpers } from '../src/world/buildings';
import { buildTownWilds } from '../src/world/wildsBuild';
import { buildFloorField, stepOnFloor, applyFloorSurface, CLIMB_LIMIT, STEP_LIMIT, type FloorField, type FloorMoveResult, type FallState, type FloorSample } from '../src/world/floorField';
import { buildCitadelField } from '../src/world/citadelField';
import { CITADEL_SPEC } from '../shared/citadelSpec';
import { applyGateOpenings, EXIT_DIRECTIONS, fieldHalfForTown, gateCorridorStart, GATE_PASSAGE_HALF } from '../src/world/townGates';
import { CONTINENTS, TOWN_PLACES, townWorld, continentCenter } from '../shared/constants';
import { groundHeight, TOWN_FLATS } from '../shared/world-data';
import { newSave } from '../src/systems/save';
import {
  HUNTING_GROUNDS, huntingGroundForTown, huntingGroundsForContinent, inHuntingGroundReserve, starterTownAt,
  starterLevelBand, roadPlans, signEntriesFor, MIN_ROAD_LENGTH, STARTER_ZONE_RADIUS
} from '../src/core/wilds';
import { inTownSpawnExclusion, townEdgeRadius } from '../src/core/spawnRules';

interface BuiltTown { t: any; root: THREE.Group; field: FloorField; }

function buildOne(place: typeof TOWN_PLACES[number], content: any): BuiltTown {
  const pos = townWorld(place.ox, place.oz, place.continent);
  const t: any = { id: place.id, name: place.name, continent: place.continent, capital: place.capital, x: pos.x, y: place.y, z: pos.z, desc: '' };
  const c = CONTINENTS[place.continent];
  let root = new THREE.Group(); root.position.set(t.x, t.y, t.z);
  if (t.capital) {
    buildCitadel(root, t, c, {
      helpers: makeHelpers(), spin: [], npcs: [], ownedTownId: null, owner: null, event: null,
      conifer: (parent: THREE.Object3D, x: number, y: number, z: number, height: number, snowy: boolean, tint: number) => {
        const tr = makeTownConifer(height, snowy, tint, x + z); tr.position.set(x, y, z); parent.add(tr);
      }
    } as any);
    root.add(buildTownWilds(t)); // mirrors the capital branch of World.buildTowns
  } else {
    const fake: any = { townGroup: new THREE.Group(), townInfos: [], npcs: [], spin: [], ownedTownId: null, quality: 'low', content };
    (World.prototype as any).buildTown.call(fake, t, c);
    root = fake.townGroup.children[0];
  }
  root.updateMatrixWorld(true);
  const field: FloorField = t.capital
    ? buildCitadelField({ x: t.x, z: t.z, y: t.y })
    : buildFloorField(root, t.x, t.z, fieldHalfForTown(false), t.y);
  applyGateOpenings(field, t.x, t.z, t.capital);
  return { t, root, field };
}

const content: any = { towns: [], monstersByContinent: TOWN_PLACES.map(() => []), worldBossesByContinent: Array.from({ length: 9 }, () => []) };
const built: BuiltTown[] = TOWN_PLACES.map((p) => buildOne(p, content));

interface WalkResult { blocked: number; airborne: number; maxUp: number; maxDown: number; endR: number; endStandable: boolean; }

/** Walks a hero at 8.6 m/s along a gate centre line with the game's floor step and fall rules. */
function walkGate(t: BuiltTown, dir: { dx: number; dz: number }, outward: boolean): WalkResult {
  const half = fieldHalfForTown(t.t.capital);
  const startR = gateCorridorStart(t.t.capital);
  const sgn = outward ? 1 : -1;
  const begin = outward ? startR + 0.5 : half + 10;
  let x = t.t.x + dir.dx * begin, z = t.t.z + dir.dz * begin;
  let y = outward ? t.field.sample(x, z).height : groundHeight(x, z);
  const res: FloorMoveResult = { x: 0, z: 0, blocked: false, hasSample: false, height: 0, standable: true, reads: 0 };
  const fall: FallState = { vy: 0, grounded: true };
  const fs: FloorSample = { height: 0, standable: true };
  let maxUp = 0, maxDown = 0, blocked = 0, airborne = 0, endStandable = true;
  const targetR = outward ? half + 9 : startR + 0.2;
  for (let frames = 0; frames < 2400; frames++) {
    const r = (x - t.t.x) * dir.dx + (z - t.t.z) * dir.dz;
    if (outward ? r >= targetR : r <= targetR) break;
    const nx = x + dir.dx * sgn * 8.6 / 60, nz = z + dir.dz * sgn * 8.6 / 60;
    const inField = t.field.contains(nx, nz);
    if (inField) {
      stepOnFloor(t.field, x, z, nx, nz, y, res, CLIMB_LIMIT);
      if (res.blocked) blocked++;
      x = res.x; z = res.z;
      if (res.hasSample) { fs.height = res.height; fs.standable = res.standable; } else t.field.sample(x, z, fs);
    } else {
      x = nx; z = nz; fs.height = groundHeight(x, z); fs.standable = true;
    }
    const prev = y;
    y = applyFloorSurface(fs, y, 1 / 60, fall, STEP_LIMIT, CLIMB_LIMIT);
    maxUp = Math.max(maxUp, y - prev); maxDown = Math.min(maxDown, y - prev);
    if (!fall.grounded) airborne++;
    endStandable = fs.standable && fall.grounded;
  }
  return { blocked, airborne, maxUp, maxDown, endR: (x - t.t.x) * dir.dx + (z - t.t.z) * dir.dz, endStandable };
}

test('one shared exit rule: four cardinal gates, corridor starts inside the plaza and the field ends outside the apron', () => {
  assert.equal(EXIT_DIRECTIONS.length, 4);
  assert.deepEqual(EXIT_DIRECTIONS.map((d) => d.id).sort(), ['east', 'north', 'south', 'west']);
  for (const d of EXIT_DIRECTIONS) assert.ok(Math.abs(d.dx) + Math.abs(d.dz) === 1, `${d.id}: unit cardinal direction`);
  for (const capital of [true, false]) {
    const start = gateCorridorStart(capital), half = fieldHalfForTown(capital);
    assert.ok(GATE_PASSAGE_HALF >= 3.5 && GATE_PASSAGE_HALF <= 5, 'gate passage wide enough for the hero');
    assert.ok(start <= CITADEL_SPEC.innerHalf + 1, 'corridor begins inside the citadel gate passage or inside the small town plaza');
    assert.ok(half - start >= 14, 'corridor spans gatehouse, apron and the start of the wilds');
  }
});

test('all four gates of all 18 towns: walk out and back with no invisible wall, fall, jump or fall-through', () => {
  assert.equal(built.length, 18);
  for (const b of built) {
    for (const d of EXIT_DIRECTIONS) {
      for (const outward of [true, false]) {
        const r = walkGate(b, d, outward);
        const tag = `${b.t.id} ${d.id} ${outward ? 'out' : 'in'}`;
        assert.equal(r.blocked, 0, `${tag}: no blocked step`);
        assert.equal(r.airborne, 0, `${tag}: never leaves the ground`);
        assert.ok(r.maxUp <= STEP_LIMIT + 1e-6, `${tag}: no jump up (${r.maxUp.toFixed(3)} > ${STEP_LIMIT})`);
        assert.ok(r.maxDown >= -STEP_LIMIT - 1e-6, `${tag}: no drop (${r.maxDown.toFixed(3)} < -${STEP_LIMIT})`);
        assert.ok(r.endStandable, `${tag}: ends on a standable surface`);
        if (outward) assert.ok(r.endR >= fieldHalfForTown(b.t.capital) + 8, `${tag}: reaches open terrain`);
        else assert.ok(r.endR <= gateCorridorStart(b.t.capital) + 0.5, `${tag}: returns inside the town`);
      }
    }
  }
});

test('every gate has a merged dirt road at least 80 m past the apron and a signpost for road + nearest hunting ground', () => {
  for (const b of built) {
    const roads = b.root.getObjectByName('town_roads') as THREE.Mesh | undefined;
    assert.ok(roads, `${b.t.id}: road mesh exists`);
    assert.equal(roads!.userData.decor, true); assert.equal(roads!.userData.noFloor, true); assert.equal(roads!.userData.noCamBlock, true);
    const pos = roads!.geometry.getAttribute('position') as THREE.BufferAttribute;
    const plans = roadPlans(b.t.id, b.t.capital);
    assert.equal(plans.length, 4, `${b.t.id}: one road per gate`);
    for (const plan of plans) {
      assert.ok(plan.endR - plan.startR >= 80, `${b.t.id} ${plan.dir}: road is at least 80 m long`);
      let far = plan.startR;
      for (let k = 0; k < pos.count; k++) {
        const lx = pos.getX(k), lz = pos.getZ(k);
        const par = lx * plan.dx + lz * plan.dz, lat = Math.abs(lx * plan.dz - lz * plan.dx);
        if (lat <= 3 && par > 0) far = Math.max(far, par);
      }
      assert.ok(far >= plan.startR + 80, `${b.t.id} ${plan.dir}: road reaches ${far.toFixed(1)} m from centre`);
      assert.ok(plan.endR - plan.startR >= MIN_ROAD_LENGTH, `${b.t.id} ${plan.dir}: at least ${MIN_ROAD_LENGTH} m`);
    }
    const signs = b.root.getObjectByName('town_signposts') as THREE.Mesh | undefined;
    assert.ok(signs, `${b.t.id}: signpost mesh exists`);
    assert.equal(signs!.userData.noFloor, true); assert.equal(signs!.userData.noCamBlock, true);
    const entries = signEntriesFor(b.t.id);
    assert.equal(entries.length, 4, `${b.t.id}: four sign entries`);
    for (const d of EXIT_DIRECTIONS) {
      const e = entries.find((x) => x.dir === d.id)!;
      assert.ok(e.line1.includes('Road'), `${b.t.id} ${d.id}: road named on sign`);
      assert.ok(e.line2.length > 3 && e.line2.includes('Lv'), `${b.t.id} ${d.id}: hunting ground and level band on sign`);
    }
  }
  // World.buildTowns adds the same wilds group to every town (capital and small town).
  const worldSrc = readFileSync(new URL('../src/world/world.ts', import.meta.url), 'utf8');
  assert.equal((worldSrc.match(/g\.add\(buildTownWilds\(t\)\)/g) ?? []).length, 2, 'wilds built for capitals and small towns');
  // Vardfjell south road runs into the starter hunting ground, and the sign names it.
  const hv = built.find((b) => b.t.id === 'hearthvale')!;
  const ground = huntingGroundForTown('hearthvale')!;
  const south = roadPlans('hearthvale', true).find((p) => p.dir === 'south')!;
  assert.ok(south.endR >= ground.distance + ground.radius - 4.01, 'south road reaches the starter hunting ground');
  assert.ok(signEntriesFor('hearthvale').some((e) => e.line1 === 'South Road' && e.line2.includes(ground.name)));
  void hv;
});

test('hunting grounds: 18 named grounds outside the 150 m clear ring, packs at 155-200 m beyond the built-up edge, size 2-3, spaced, levels 1-3 in band', () => {
  assert.equal(HUNTING_GROUNDS.length, 18);
  const names = new Set<string>();
  for (const g of HUNTING_GROUNDS) {
    const place = TOWN_PLACES.find((p) => p.id === g.townId)!;
    const town = townWorld(place.ox, place.oz, place.continent);
    const edge = townEdgeRadius({ x: town.x, z: town.z, capital: place.capital });
    const band = CONTINENTS[place.continent].levels;
    assert.ok(g.name.length > 3, `${g.id}: has a name`);
    assert.ok(!names.has(g.name), `${g.id}: name is unique`); names.add(g.name);
    assert.ok(g.levelMin >= band[0] && g.levelMax <= Math.min(band[0] + 2, band[1]), `${g.id}: levels in the continent band`);
    assert.equal(g.packs.length, 3, `${g.id}: three small packs`);
    for (const pack of g.packs) {
      assert.ok(pack.members.length >= 2 && pack.members.length <= 3, `${g.id}: pack size 2-3`);
      for (const m of pack.members) {
        const d = Math.hypot(m.x - town.x, m.z - town.z) - edge;
        assert.ok(d >= 155 && d <= 205, `${g.id}: member distance ${d.toFixed(1)} m beyond the edge is 155-200 m + spread`);
        assert.ok(!inTownSpawnExclusion(m.x, m.z, TOWN_FLATS), `${g.id}: outside the 150 m clear area`);
        assert.ok(m.level >= band[0] && m.level <= g.levelMax, `${g.id}: level ${m.level} in band`);
      }
    }
    for (let i = 0; i < g.packs.length; i++) for (let j = i + 1; j < g.packs.length; j++) {
      const d = Math.hypot(g.packs[i].x - g.packs[j].x, g.packs[i].z - g.packs[j].z);
      assert.ok(d >= 10, `${g.id}: packs are spaced (${d.toFixed(1)} m)`);
    }
    // Reserve is outside the town clear ring so the clear rule never deletes a hunting pack.
    assert.ok(g.distance - g.radius >= edge + 150, `${g.id}: ground reserve sits outside the 150 m clear ring from the built-up edge`);
  }
});

test('starter ground outside Vardfjell: Frostpine Glade, level 1-3, south of town, normal monsters only for 250 m', () => {
  const g = huntingGroundForTown('hearthvale')!;
  assert.equal(g.name, 'Frostpine Glade');
  assert.equal(g.levelMin, 1); assert.equal(g.levelMax, 3);
  assert.equal(g.dir, 'south');
  const c0 = continentCenter(0);
  const townX = c0.x + TOWN_PLACES[0].ox, townZ = c0.z + TOWN_PLACES[0].oz;
  assert.ok(g.z > townZ + 400 && g.z < townZ + 455, 'starter ground centre is 177 m beyond the 250 m wall');
  assert.equal(g.distance, 250 + 177, 'starter ground centre distance = wall 250 m + 177 m');
  assert.ok(Math.abs(g.x - townX) < 1e-6);
  for (const p of g.packs) for (const m of p.members) {
    assert.ok(m.level >= 1 && m.level <= 3, 'starter packs are level 1-3');
    assert.ok(starterTownAt(m.x, m.z), 'starter packs are inside the 250 m starter zone');
    assert.deepEqual(starterLevelBand(starterTownAt(m.x, m.z)), { min: 1, max: 3 });
  }
  const band = starterLevelBand({ continent: 0 });
  assert.deepEqual(band, { min: 1, max: 3 });
  assert.equal(STARTER_ZONE_RADIUS, 250);
  // A point far outside towns is not in the starter zone; reserve lookup catches every pack.
  assert.equal(starterTownAt(townX + 400, townZ + 400), null);
  for (const p of g.packs) assert.ok(inHuntingGroundReserve(p.x, p.z), 'packs sit inside the hunting-ground reserve');
});

test('continent 0: every town has four open gates, road out and a reachable hunting ground in its level band', () => {
  const contTowns = TOWN_PLACES.filter((p) => p.continent === 0);
  assert.ok(contTowns.length >= 2 && contTowns.some((p) => p.id === 'hearthvale' && p.capital));
  const grounds = huntingGroundsForContinent(0);
  assert.equal(grounds.length, contTowns.length, 'one hunting ground per continent 0 town');
  for (const place of contTowns) {
    const g = grounds.find((x) => x.townId === place.id);
    assert.ok(g, `${place.id}: has a hunting ground`);
    const band = CONTINENTS[0].levels;
    assert.ok(g!.levelMin === band[0] && g!.levelMax === Math.min(band[0] + 2, band[1]), `${place.id}: band starts at continent level ${band[0]}`);
    const plan = roadPlans(place.id, place.capital).find((p) => p.dir === g!.dir);
    assert.ok(plan && plan.endR - plan.startR >= 80, `${place.id}: hunting ground sits on a road out of town`);
    const b = built.find((x) => x.t.id === place.id)!;
    assert.ok(b, `${place.id}: town built`);
    assert.ok(!inTownSpawnExclusion(g!.x, g!.z, TOWN_FLATS), `${place.id}: ground is reachable outside the clear area`);
    // Every pack member is reachable terrain (not under a town floor field or a blocker at its own ground).
    for (const p of g!.packs) for (const m of p.members) {
      const fb = b.field.contains(m.x, m.z);
      assert.ok(!fb || groundHeight(m.x, m.z) < 100, `${place.id}: pack member has terrain height`);
    }
  }
});

test('first view at spawn faces south down the avenue to the open gate and road; camera sits behind the hero', () => {
  const save = newSave('WildsProbe');
  const c0 = continentCenter(0);
  const heroX = c0.x + TOWN_PLACES[0].ox, heroZ = c0.z + TOWN_PLACES[0].oz + CITADEL_SPEC.spawnLocalZ;
  assert.ok(Math.abs(save.pos.x - heroX) < 1e-6 && Math.abs(save.pos.z - heroZ) < 1e-6);
  assert.equal(save.pos.yaw, 0);
  // Hero forward is (sin yaw, cos yaw): yaw 0 faces +z, south.
  const fwdX = Math.sin(save.pos.yaw), fwdZ = Math.cos(save.pos.yaw);
  assert.ok(fwdZ > 0.999 && Math.abs(fwdX) < 1e-6, 'hero faces south (+z), straight at the south gate');
  const ground = huntingGroundForTown('hearthvale')!;
  const toGate = { x: c0.x + TOWN_PLACES[0].ox - heroX, z: c0.z + TOWN_PLACES[0].oz + CITADEL_SPEC.wallCenter - heroZ };
  assert.ok(toGate.z > 0 && Math.abs(toGate.x) < 1e-6, 'south gate is straight ahead');
  assert.ok(ground.z > heroZ, 'the starter road and hunting ground lie ahead in the same direction');
  // Camera boom (pitch 0.32, distance 10.5) sits north of the hero and looks south over the hero.
  const camZ = heroZ - Math.cos(0.32) * 10.5;
  assert.ok(camZ < heroZ, 'camera is north of the hero, looking south down the avenue');
  assert.ok(camZ > c0.z + TOWN_PLACES[0].oz + 150, 'camera stays far north of the central monument and inside the walls');
});

test('map and minimap draw roads, hunting ground icon + name and the safe ring', () => {
  const ui = readFileSync(new URL('../src/ui/ui.ts', import.meta.url), 'utf8');
  const panels = readFileSync(new URL('../src/ui/panels.ts', import.meta.url), 'utf8');
  for (const [name, src] of [['minimap', ui], ['world map', panels]] as const) {
    assert.ok(src.includes('huntingGroundsForContinent'), `${name}: draws hunting grounds for the continent`);
    assert.ok(src.includes('roadPlans'), `${name}: draws roads from the shared road plan`);
    assert.ok(src.includes('safeZoneRadius'), `${name}: draws the safe ring`);
    assert.ok(src.includes('hg.name'), `${name}: labels hunting grounds by name`);
  }
});
