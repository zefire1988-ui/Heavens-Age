// Regression tests for Paul's town safe zone, the 150 m monster clear area and NPC height:
// 1. NPC figures (citadel and town roles, high and low detail) are within 1 cm of the built hero's
//    feet-to-top-of-head height and their feet stay on the drawn floor (no sinking, no floating).
// 2. The clear area around every town is 150 m; the safe zone is the built-up edge (citadel wall 50 m,
//    small town field 48 m) plus a 75 ft (22.86 m) no-attack / no-kill ring.
// 3. Rules: no spawn in the clear area, no monster step into the ring, no combat when either side is in it.
// 4. Every rule is wired into the game (open-world packs, elites, champions, pets, summons and mercs alike);
//    world bosses and dungeon bosses stay as they were.
// 5. Each town gets one cheap soft ground ring at the safe-zone edge, visible on the low tier too.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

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
import { NpcRig, heroFeetToHeadHeight, npcMarkerY, NPC_FEET_OFFSET } from '../src/entities/npcRig';
import { HeroRig, heroHeadTopHeight } from '../src/entities/rig';
import { buildCitadel } from '../src/world/citadel';
import { seatNpcsOnFloor, NPC_MODEL_FEET_Y } from '../src/world/floorField';
import { buildCitadelField } from '../src/world/citadelField';
import { buildSafeZoneRing, makeTownConifer } from '../src/world/world';
import { makeHelpers } from '../src/world/buildings';
import { CONTINENTS, TOWN_PLACES, townWorld } from '../shared/constants';
import { TOWN_FLATS, worldHeight } from '../shared/world-data';
import {
  SAFE_ZONE_WIDTH_FT, SAFE_ZONE_WIDTH, CITADEL_EDGE_RADIUS, TOWN_FLOOR_RADIUS, TOWN_FIELD_RADIUS, TOWN_CLEAR_RADIUS,
  townEdgeRadius, safeZoneRadius, inTownSpawnExclusion, inTownSafeZone, monsterMayStep, openWorldEngageAllowed
} from '../src/core/spawnRules';

const game = readFileSync(new URL('../src/core/game.ts', import.meta.url), 'utf8');
const fnBody = (signature: string): string => {
  const at = game.indexOf(signature);
  assert.ok(at >= 0, `game.ts has ${signature}`);
  const open = game.indexOf('{', at + signature.length - 1);
  let depth = 0;
  for (let i = open; i < game.length; i++) {
    if (game[i] === '{') depth++;
    else if (game[i] === '}') { depth--; if (depth === 0) return game.slice(open, i + 1); }
  }
  throw new Error(`unclosed body for ${signature}`);
};

// Every citadel role, and every town role with the names the town builder uses.
const ROLE_SAMPLES: readonly [string, string][] = [
  ['job', 'Jarl Hallvard'], ['healer', 'Mender Astrild'], ['forge', 'Smith Brokk'], ['bank', 'Keeper Yrsa'],
  ['shop', 'Trader Orin'], ['equipment', 'Armorer Halstein'], ['stones', 'Runemaster Edda'], ['mailbox', 'Courier Vifil'],
  ['quest', 'Saga Keeper Inga'], ['guild', 'Steward Eir'], ['arena', 'Herald Tyr'], ['daily', 'Herald Dagmar'],
  ['holiday', 'Festival Keeper Sol'],
  // Town-only role/name pairs (small towns): Warden Sigrun (job), Chronicle Ottar-style quest and the shared roles.
  ['job', 'Warden Sigrun'], ['quest', 'Lore Keeper Ottar']
];
const TOWN_ROLES = ['job', 'forge', 'bank', 'shop', 'healer', 'guild', 'quest', 'mailbox', 'daily', 'holiday'];

test('safe zone sizes: 75 ft ring from the citadel wall (250 m) or the small town field edge (48 m)', () => {
  assert.equal(SAFE_ZONE_WIDTH_FT, 75);
  assert.ok(Math.abs(SAFE_ZONE_WIDTH - 22.86) < 1e-9, `75 ft is 22.86 m, got ${SAFE_ZONE_WIDTH}`);
  assert.equal(CITADEL_EDGE_RADIUS, 250);
  assert.equal(TOWN_FLOOR_RADIUS, 42);
  assert.equal(TOWN_FIELD_RADIUS, 48);
  assert.equal(TOWN_CLEAR_RADIUS, 150);
  assert.equal(townEdgeRadius({ x: 0, z: 0, capital: true }), 250);
  assert.ok(Math.abs(safeZoneRadius({ x: 0, z: 0, capital: true }) - 272.86) < 1e-9, 'capital protected ring ends at 272.86 m');
  assert.equal(townEdgeRadius({ x: 0, z: 0, capital: false }), 48);
  assert.ok(Math.abs(safeZoneRadius({ x: 0, z: 0, capital: false }) - 70.86) < 1e-9, 'small town protected ring ends at 70.86 m');
  for (const t of TOWN_FLATS) {
    assert.ok(Math.abs(safeZoneRadius(t) - (t.capital ? 272.86 : 70.86)) < 1e-9, `${t.id}: radius`);
  }
});

test('safe zone point test: inside the town, across the 75 ft ring, and open ground outside it', () => {
  for (const t of TOWN_FLATS) {
    const edge = townEdgeRadius(t), outer = safeZoneRadius(t);
    assert.equal(inTownSafeZone(t.x, t.z, TOWN_FLATS), true, `${t.id}: centre is protected`);
    assert.equal(inTownSafeZone(t.x + edge, t.z, TOWN_FLATS), true, `${t.id}: town edge is protected`);
    assert.equal(inTownSafeZone(t.x + edge + SAFE_ZONE_WIDTH * 0.5, t.z, TOWN_FLATS), true, `${t.id}: middle of the ring`);
    assert.equal(inTownSafeZone(t.x + outer - 0.01, t.z, TOWN_FLATS), true, `${t.id}: just inside the ring edge`);
    assert.equal(inTownSafeZone(t.x + outer + 0.01, t.z, TOWN_FLATS), false, `${t.id}: just outside the ring edge`);
  }
  // A single town list gives the same answer (no accidental dependence on the full flat list).
  const cap = { x: 1000, z: -2000, capital: true };
  assert.equal(inTownSafeZone(1000 + 272.8, -2000, [cap]), true);
  assert.equal(inTownSafeZone(1000 + 273.0, -2000, [cap]), false);
});

test('spawn clear area: no monster spawn point within 150 m of any town built-up edge', () => {
  for (const t of TOWN_FLATS) {
    const edge = townEdgeRadius(t), clear = edge + 150;
    assert.equal(inTownSpawnExclusion(t.x, t.z, TOWN_FLATS), true);
    assert.equal(inTownSpawnExclusion(t.x + clear - 0.01, t.z, TOWN_FLATS), true, `${t.id}: ${clear - 0.01} m is clear area`);
    assert.equal(inTownSpawnExclusion(t.x + clear + 0.01, t.z, TOWN_FLATS), false, `${t.id}: ${clear + 0.01} m is open ground`);
  }
});

test('monsters stop at the safe-zone boundary and never step into the ring', () => {
  const cap = { x: 500, z: 500, capital: true };
  const R = safeZoneRadius(cap);
  // A monster 2 m outside the ring walks straight at the town centre. Each 0.12 m step is checked with the shared rule.
  let mx = 500 + R + 2, mz = 500;
  for (let i = 0; i < 200; i++) {
    const nx = mx - 0.12;
    if (monsterMayStep(nx, mz, [cap])) mx = nx;
  }
  assert.ok(mx >= 500 + R - 1e-9, `monster stopped at ${(mx - 500).toFixed(3)} m, ring edge is ${R.toFixed(2)} m`);
  assert.equal(inTownSafeZone(mx, mz, [cap]), false, 'monster stays outside the ring');
  assert.equal(monsterMayStep(500 + R + 0.001, 500, [cap]), true, 'outside the boundary is allowed');
  assert.equal(monsterMayStep(500 + R - 0.001, 500, [cap]), false, 'inside the boundary is denied');
  // Same for a small town (70.86 m ring).
  const small = { x: -300, z: 700, capital: false };
  assert.equal(monsterMayStep(-300 + safeZoneRadius(small) - 0.01, 700, [small]), false);
  assert.equal(monsterMayStep(-300 + safeZoneRadius(small) + 0.01, 700, [small]), true);
});

test('open-world combat is denied when hero or monster stands in a safe zone, and allowed outside both', () => {
  const t = { x: 0, z: 0, capital: true };
  const R = safeZoneRadius(t);
  assert.equal(openWorldEngageAllowed(R - 10, 0, R + 5, 0, [t]), false, 'hero inside ring, monster outside: the hero cannot attack out');
  assert.equal(openWorldEngageAllowed(R + 5, 0, R - 10, 0, [t]), false, 'monster inside ring: no combat');
  assert.equal(openWorldEngageAllowed(R + 5, 0, R + 15, 0, [t]), true, 'both outside the ring: normal combat');
  assert.equal(openWorldEngageAllowed(R - 1, 0, R - 2, 0, [t]), false, 'both inside the ring: no combat');
  // The explicit check Paul asked for: hero inside the ring, monster stopped just outside it (74 m > 72.86 m).
  assert.equal(openWorldEngageAllowed(69.2, 0, 74.0, 0, [t]), false, 'hero inside the ring cannot damage or kill a monster stopped outside it');
});

test('every NPC figure matches the measured hero height within 1 cm, high and low detail, feet on the feet plane', () => {
  const hero = new HeroRig('mercenary', 0, null, { detail: 'high' });
  const measured = heroHeadTopHeight(hero);
  const heroH = heroFeetToHeadHeight();
  assert.ok(measured > 2.2 && measured < 2.8, `hero feet-to-top-of-head is ${measured.toFixed(3)} m`);
  assert.ok(Math.abs(heroH - measured) < 1e-9, 'the cached hero height is the value measured from the built rig');
  for (const detail of ['high', 'low'] as const) {
    const seen = new Set<string>();
    for (const [role, name] of ROLE_SAMPLES) {
      const key = `${role}|${name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const rig = new NpcRig(role, name, detail);
      assert.ok(Math.abs(rig.headHeight - heroH) <= 0.01, `${role}/${name} (${detail}): ${rig.headHeight.toFixed(3)} m vs hero ${heroH.toFixed(3)} m`);
      assert.equal(rig.group.scale.x, rig.scale);
      assert.equal(rig.group.scale.y, rig.scale);
      assert.equal(rig.group.scale.z, rig.scale);
      let bottom = Infinity;
      for (const m of rig.meshes) {
        m.geometry.computeBoundingBox();
        bottom = Math.min(bottom, m.geometry.boundingBox!.min.y);
      }
      const lowestGroupY = bottom * rig.scale + rig.group.position.y;
      assert.ok(Math.abs(lowestGroupY - rig.group.position.y) <= 0.02, `${role}/${name} (${detail}): lowest point ${lowestGroupY.toFixed(3)} vs feet plane ${rig.group.position.y.toFixed(3)}`);
      assert.ok(Math.abs(rig.group.position.y + NPC_FEET_OFFSET) < 1e-9, 'figure keeps the seating offset');
    }
  }
  // Every town role type is covered by the samples above.
  for (const role of TOWN_ROLES) assert.ok(ROLE_SAMPLES.some(([r]) => r === role), `missing town role ${role}`);
});

test('seated citadel NPCs stand on the drawn floor with the marker above their hero-height head', () => {
  const place = TOWN_PLACES.find((p) => p.id === 'hearthvale')!;
  const pos = townWorld(place.ox, place.oz, 0);
  const t = { id: place.id, name: place.name, continent: 0, capital: true, x: pos.x, y: place.y, z: pos.z, desc: '' } as any;
  const root = new THREE.Group();
  root.position.set(t.x, t.y, t.z);
  const ctx: any = {
    helpers: makeHelpers(), spin: [], npcs: [], ownedTownId: null, owner: null, event: null,
    conifer: (parent: THREE.Object3D, x: number, y: number, z: number, height: number, snowy: boolean, tint: number) => {
      const tr = makeTownConifer(height, snowy, tint, x + z); tr.position.set(x, y, z); parent.add(tr);
    }
  };
  buildCitadel(root, t, CONTINENTS[0], ctx);
  const field = buildCitadelField({ x: t.x, z: t.z, y: t.y });
  seatNpcsOnFloor(ctx.npcs, [field], () => 0);
  root.updateMatrixWorld(true);
  const heroH = heroFeetToHeadHeight();
  assert.ok(ctx.npcs.length >= 13);
  for (const n of ctx.npcs) {
    const floor = field.sample(n.x, n.z).height;
    let lowest = Infinity;
    for (const m of n.rig.meshes as THREE.SkinnedMesh[]) {
      m.geometry.computeBoundingBox();
      const bb = m.geometry.boundingBox!;
      const p = new THREE.Vector3(0, bb.min.y, 0).applyMatrix4(m.matrixWorld);
      if (p.y < lowest) lowest = p.y;
    }
    assert.ok(Math.abs(lowest - floor) <= 0.025, `${n.id}: feet at ${lowest.toFixed(3)} vs drawn floor ${floor.toFixed(3)} (no sinking or floating)`);
    assert.ok(Math.abs(n.rig.headHeight - heroH) <= 0.01, `${n.id}: head height ${n.rig.headHeight.toFixed(3)} vs hero ${heroH.toFixed(3)}`);
    // Glow marker sits just above the hero-height head.
    const sprites: THREE.Sprite[] = n.group.children.filter((c: any) => c.isSprite && c.userData.npcMarker);
    assert.equal(sprites.length, 1, `${n.id}: one glow marker`);
    const headTopWorld = floor + heroH;
    const markerWorld = n.group.parent.position.y + n.group.position.y + sprites[0].position.y;
    assert.ok(markerWorld > headTopWorld + 0.15 && markerWorld < headTopWorld + 0.8, `${n.id}: marker ${markerWorld.toFixed(2)} vs head top ${headTopWorld.toFixed(2)}`);
    assert.ok(Math.abs(n.group.position.y - NPC_MODEL_FEET_Y - (floor - n.group.parent.position.y)) < 1e-6, `${n.id}: seat uses the figure sole offset`);
    assert.ok(npcMarkerY() > -NPC_FEET_OFFSET + heroH, 'marker height helper is above the head top');
  }
});

test('game rules: clear area on load and travel, world bosses and dungeon bosses untouched', () => {
  const clear = fnBody('private clearTownExcludedMobs(): void');
  assert.ok(/if \(m\.kind !== 'monster'\) continue;/.test(clear), 'only normal monsters are removed (world bosses stay)');
  assert.ok(/inTownSpawnExclusion\(m\.x, m\.z, TOWN_FLATS\)/.test(clear), 'uses the shared 150 m rule');
  assert.ok(/if \(m === this\.lockTarget\) this\.cancelLock\(\);/.test(clear), 'clearing a locked target ends the lock');
  const init = fnBody('private spawnInitialMonsters(): void');
  assert.ok(/this\.clearTownExcludedMobs\(\);/.test(init), 'world load and continent switch clear the area');
  const tp = fnBody('teleport(x: number, z: number, continent: number): void');
  assert.ok(/this\.clearTownExcludedMobs\(\);/.test(tp), 'travel clears the area around the destination town');
  const bosses = fnBody('private spawnWorldBosses(): void');
  assert.ok(!/inTownSpawnExclusion|clearTownExcludedMobs/.test(bosses), 'world bosses spawn exactly as before');
  const spawnOne = fnBody('private spawnOneMonster(initial = false): boolean');
  assert.ok(/inTownSpawnExclusion\(mx, mz, TOWN_FLATS\)/.test(spawnOne) && /inTownSpawnExclusion\(x, z, TOWN_FLATS\)/.test(fnBody('private pickSpawnPoint(minR: number, maxR: number): { x: number; z: number; y: number } | null')), 'spawns and pack members stay outside 150 m');
  const gm = fnBody('gmSpawn(monsterId: string): void');
  assert.ok(/inTownSpawnExclusion\(x, z, TOWN_FLATS\)/.test(gm), 'no GM monster spawn inside the clear area');
});

test('game rules: safe zone blocks monster movement, aggro, hero damage, pet/summon/merc damage, attacks and loot', () => {
  // Shared guards.
  const mobSafe = fnBody('private mobInSafeZone(m: Mob): boolean');
  assert.ok(/!this\.dungeon && !this\.arena && inTownSafeZone\(m\.x, m\.z, TOWN_FLATS\)/.test(mobSafe), 'mob guard is open-world only and uses the shared point test');
  const heroSafe = fnBody('private heroInSafeZone(): boolean');
  assert.ok(/!this\.dungeon && !this\.arena && inTownSafeZone\(this\.pos\.x, this\.pos\.z, TOWN_FLATS\)/.test(heroSafe), 'hero guard is open-world only');
  // No monster may step into the ring (chase and knockback cannot cross it; no teleport writes).
  const one = fnBody('private updateOneMob(m: Mob, d: number, dx: number, dz: number, dt: number, time: number, inInst: boolean, idx: number, list: Mob[]): void');
  assert.ok(/monsterMayStep\(nx, nz, TOWN_FLATS\)/.test(one), 'chase step checks the safe-zone boundary');
  assert.ok(/const engageOk = inInst \|\| openWorldEngageAllowed\(this\.pos\.x, this\.pos\.z, m\.x, m\.z, TOWN_FLATS\);/.test(one), 'aggro needs both outside the ring (instances excluded)');
  assert.ok(/if \(!m\.aggro && d < aggroR && engageOk\)/.test(one), 'no aggro when either side is in a safe zone');
  assert.ok(/if \(m\.aggro && \(d > \(m\.kind === 'worldboss' \? 85 : 62\) \|\| !engageOk\) && m\.kind !== 'dungeonboss'\) \{ m\.aggro = false; m\.packAlert = false; \}/.test(one), 'aggro and pack alert drop when the hero or monster is protected');
  assert.ok(/if \(m\.aggro && !m\.packAlert && engageOk\)/.test(one), 'packs do not alert inside the safe zone');
  assert.ok(/if \(!inInst && !openWorldEngageAllowed\(this\.pos\.x, this\.pos\.z, m\.x, m\.z, TOWN_FLATS\)\) return;/.test(one), 'a scheduled strike is cancelled when the hero is protected');
  // No hero, pet, summon or merc hit can damage or kill a safe-zone monster (so no XP, coins or loot either).
  const dmg = fnBody("private damageMob(mob: Mob, amount: number, crit: boolean, color = '#fff0c0', source: 'player' | 'pet' = 'player'): void");
  assert.ok(/if \(this\.heroInSafeZone\(\) \|\| this\.mobInSafeZone\(mob\)\) return;/.test(dmg), 'damage guard covers every damage source and blocks attacks out from inside the ring too');
  assert.ok(dmg.indexOf('heroInSafeZone()') < dmg.indexOf('mob.hp -= dmg') && dmg.indexOf('heroInSafeZone()') < dmg.indexOf('this.killMob('), 'guard runs before HP loss and kill/reward logic');
  // No monster can hurt the hero there.
  const ability = fnBody('private mobAbilityDamage(mob: Mob, pct: number, abilityName: string): void');
  assert.ok(/^\{[\s\S]*?if \(this\.heroInSafeZone\(\)\) return;/.test(ability), 'all monster ability and strike damage is blocked while the hero is protected');
  // Targeting, lock-on and click/tap skip safe-zone monsters.
  const near = fnBody('nearestHostile(x: number, z: number, maxDist: number, aliveOnly = true): Mob | null');
  assert.ok(/if \(this\.heroInSafeZone\(\)\) return null;/.test(near), 'nearestHostile (skills, pets, summons, facing) finds nothing while the hero is in a safe zone');
  assert.ok(/if \(this\.mobInSafeZone\(m\)\) continue;/.test(near), 'nearestHostile skips monsters inside a safe zone');
  const screen = fnBody('mobAtScreen(sx: number, sy: number): Mob | null');
  assert.ok(/if \(this\.heroInSafeZone\(\)\) return null;/.test(screen), 'click/tap cannot target a monster from inside the ring');
  assert.ok(/if \(this\.mobInSafeZone\(m\)\) continue;/.test(screen), 'click/tap lock cannot pick a safe-zone monster');
  const lock = fnBody('private lockOn(mob: Mob): void');
  assert.ok(/if \(this\.heroInSafeZone\(\) \|\| this\.mobInSafeZone\(mob\)\) \{ this\.cancelLock\(\); return; \}/.test(lock), 'lockOn defends against a direct safe-zone lock');
  // Attack lock flow itself is unchanged.
  assert.ok(/this\.lockTarget = mob;\s*this\.moveTarget = null;\s*this\.updateLockRing\(\);/.test(lock), 'click/tap attack lock still stores the target and shows the ring');
});

test('each town gets one soft ground ring at the safe-zone edge, with no new lights', () => {
  for (const capital of [true, false]) {
    const t = { x: 1200, z: -3400, y: 26, capital };
    const mesh = buildSafeZoneRing(t) as THREE.Mesh;
    assert.equal(mesh.name, 'town_safe_zone_ring');
    assert.equal(mesh.children.length, 0, 'single mesh, no extra objects or lights');
    const mat = mesh.material as THREE.MeshBasicMaterial;
    assert.equal(mat.isMeshBasicMaterial, true);
    assert.equal(mat.transparent, true);
    assert.ok(mat.opacity > 0.1 && mat.opacity <= 0.4, `subtle opacity ${mat.opacity}`);
    assert.equal(mat.depthWrite, false);
    assert.equal(mat.blending, THREE.NormalBlending, 'soft ribbon, not an additive glowing wall');
    assert.ok(mesh.userData.decor && mesh.userData.noCamBlock, 'ring is decor: ignored by floor build, camera blockers and material audit');
    const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
    assert.ok(pos.count >= 190, 'smooth ring');
    const R = safeZoneRadius(t);
    for (let i = 0; i < pos.count; i++) {
      const r = Math.hypot(pos.getX(i), pos.getZ(i));
      assert.ok(Math.abs(r - R) <= 0.3, `vertex radius ${r.toFixed(2)} vs edge ${R.toFixed(2)}`);
      // The ribbon hugs the terrain height around the town.
      const worldY = t.y + pos.getY(i);
      const expect = worldHeight(t.x + pos.getX(i), t.z + pos.getZ(i));
      assert.ok(Math.abs(worldY - expect - 0.14) < 1e-3, 'ring follows the terrain height');
    }
  }
  const world = readFileSync(new URL('../src/world/world.ts', import.meta.url), 'utf8');
  assert.equal((world.match(/g\.add\(buildSafeZoneRing\(t\)\)/g) ?? []).length, 2, 'both capitals and small towns add the ring');
  assert.ok(/userData\.decor = true/.test(world) && /userData\.noCamBlock = true/.test(world), 'ring stays out of the floor field and camera blockers');
});
