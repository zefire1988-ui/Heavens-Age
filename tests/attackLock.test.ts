// Regression tests for click / tap to attack with a target lock:
// - lock: a click or tap on a live monster locks on and shows the target ring;
// - chase: the hero runs at the live target position each frame and stops at its own basic attack reach;
// - repeated swings: in reach the hero faces the target and calls basicAttack() again and again until death;
// - every cancel path: ground click, stick / move keys, dodge, skill, target death, target far, target gone, hero death, scene change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BASIC_ATTACKS, ALL_JOB_IDS } from '../shared/jobs';
import { LOCK_MAX_DISTANCE, LOCK_REACH_MIN, lockReach, lockEndReason, stepLockChase, type ChaseStep } from '../src/core/attackLock';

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
const scratch = (): ChaseStep => ({ x: 0, z: 0, mx: 0, mz: 0, moving: false, inReach: false, yaw: 0 });
const DT = 1 / 60;

test('lock reach uses each job own basic attack range, never closer than the melee minimum', () => {
  for (const id of ALL_JOB_IDS) {
    const basic = BASIC_ATTACKS[id];
    assert.ok(basic, `${id}: has a basic attack`);
    const reach = lockReach(id, 1.2);
    assert.ok(Math.abs(reach - Math.max(LOCK_REACH_MIN, basic.range + 1.2 + 0.8)) < 1e-9, `${id}: reach follows BASIC_ATTACKS range`);
  }
  // Melee heroes stop at arm's length; ranged jobs stop at their own shooting range and never walk into melee.
  assert.equal(lockReach('adventurer', 1.0), Math.max(LOCK_REACH_MIN, 3.2 + 1.0 + 0.8), 'adventurer stops at sword reach');
  assert.ok(lockReach('mercenary', 1.2) > 5.5 && lockReach('mercenary', 1.2) < 7, 'mercenary stops at greatsword reach');
  for (const caster of ['magician', 'elemental_keeper', 'ascended_druid', 'archer', 'ranger', 'grove_keeper', 'priest', 'caelum', 'noctis', 'summoner', 'beastmaster', 'celestial_herder']) {
    assert.ok(lockReach(caster, 1.2) >= BASIC_ATTACKS[caster].range + 2, `${caster}: stops at ranged reach, not melee`);
  }
  assert.equal(lockReach('unknown_job', 1.0), Math.max(LOCK_REACH_MIN, BASIC_ATTACKS.adventurer.range + 1.0 + 0.8), 'unknown job falls back safely');
});

test('lock: click or tap on a live monster locks on and shows the one reused warm red ring', () => {
  const ring = game.match(/new THREE\.RingGeometry\([^\n]*\)/g) ?? [];
  assert.ok(game.includes('const lockGeo = new THREE.RingGeometry(0.78, 1, 24, 1); lockGeo.rotateX(-Math.PI / 2);'), 'one flat 24-segment ring geometry');
  assert.ok(/color: 0xff4a32, transparent: true, opacity: 0\.88, side: THREE\.DoubleSide, depthWrite: false/.test(game), 'warm red flat ring material, no light');
  assert.ok(/this\.lockRing = new THREE\.Mesh\(lockGeo, lockMat\); this\.lockRing\.visible = false; this\.lockRing\.renderOrder = 3;\s*this\.mobRoot\.add\(this\.lockRing\);/.test(game), 'ring is created hidden under the mob root (one mesh reused, moves with the active scene)');
  assert.ok(ring.length >= 1, 'ring geometry is created');
  const ringLines = game.split('\n').filter((l) => /new THREE\.(PointLight|SpotLight|DirectionalLight|HemisphereLight)/.test(l));
  assert.ok(!ringLines.some((l) => /lockRing|lockGeo|lockMat/.test(l)), 'the target ring adds no lights');
  assert.ok(/this\.lockTarget = mob;\s*this\.moveTarget = null;\s*this\.updateLockRing\(\);/.test(fnBody('private lockOn(mob: Mob): void')), 'lockOn stores the monster and shows the ring');
  const click = fnBody('private handleClick(sx: number, sy: number): void');
  assert.ok(/const mob = this\.mobAtScreen\(sx, sy\);\s*if \(mob\) \{ this\.lockOn\(mob\); return; \}/.test(click), 'click / tap on a monster locks on, in reach or not');
  const ringUpdate = fnBody('private updateLockRing(): void');
  assert.ok(/this\.lockRing\.visible = true;/.test(ringUpdate) && /this\.lockRing\.position\.set\(m\.x, m\.y \+ 0\.06, m\.z\);/.test(ringUpdate) && /this\.lockRing\.scale\.setScalar/.test(ringUpdate), 'ring tracks the locked monster on the ground');
  const cancel = fnBody('private cancelLock(): void');
  assert.ok(/this\.lockTarget = null;\s*this\.lockRing\.visible = false;/.test(cancel), 'cancelLock clears the target and removes the marker at once');
});

test('chase: the path is recomputed from the moving target each frame and stops on the reach circle', () => {
  const out = scratch();
  // Moving target: walks away while the hero chases. The hero closes the gap and stops at the mercenary reach.
  const reach = lockReach('mercenary', 1.2);
  let hx = 0, hz = 0, tx = 20, tz = 0;
  const speed = 8.6;
  let steps = 0;
  const startTx = tx;
  for (let i = 0; i < 600; i++) {
    tx += 4 * DT; // target runs away (slower than the hero)
    stepLockChase(hx, hz, tx, tz, reach, speed, DT, out);
    if (out.inReach) break;
    assert.ok(out.moving, 'still chasing');
    assert.ok(out.mx > 0.99 && Math.abs(out.mz) < 1e-6, 'heading follows the live target');
    const d = Math.hypot(tx - hx, tz - hz);
    assert.ok(d >= reach - 1e-6, 'never steps inside the reach circle');
    hx = out.x; hz = out.z; steps++;
  }
  assert.ok(steps > 60, 'needed real chase frames');
  assert.ok(Math.abs(Math.hypot(tx - hx, tz - hz) - reach) < 0.2, 'stops on the reach circle');
  assert.ok(tx > startTx + 10, 'target kept moving during the chase (path was not a fixed point)');
  assert.ok(hx > 20 && hx < tx, 'hero followed the moving target, not the old point');
  // Sideways moving target: the hero curves toward the live position.
  hx = 0; hz = 0;
  stepLockChase(hx, hz, 10, 0, 4, speed, DT, out);
  const firstZ = out.mz;
  stepLockChase(0, 0, 10, 10, 4, speed, DT, out);
  assert.ok(firstZ === 0 && out.mz > 0.6 && out.mx > 0.6, 'chase direction recomputed from the new target point');
  // In reach: no movement, face the target, attack branch reads inReach.
  stepLockChase(9, 0, 10, 0, 4, speed, DT, out);
  assert.equal(out.inReach, true); assert.equal(out.moving, false);
  assert.equal(out.x, 9); assert.equal(out.z, 0);
  assert.ok(Math.abs(out.yaw - Math.atan2(1, 0)) < 1e-9, 'faces the target in reach');
});

test('ranged and caster jobs stop at their own basic attack range and shoot from there', () => {
  for (const id of ['magician', 'archer', 'priest', 'summoner', 'grove_keeper']) {
    const out = scratch();
    const reach = lockReach(id, 1);
    let hx = 0, hz = 0;
    const tx = 34, tz = 0;
    for (let i = 0; i < 900; i++) {
      stepLockChase(hx, hz, tx, tz, reach, 8.6, DT, out);
      if (out.inReach) break;
      hx = out.x; hz = out.z;
    }
    const d = Math.hypot(tx - hx, tz - hz);
    assert.ok(out.inReach && Math.abs(d - reach) < 0.2, `${id}: stops on its own reach circle`);
    assert.ok(d > 19, `${id}: stays out of melee (${d.toFixed(1)} m)`);
    assert.ok(hx < tx - 19, `${id}: did not walk up to the monster`);
  }
});

test('locked hero swings again and again through basicAttack() until the target dies, then the lock ends', () => {
  const update = fnBody('private updatePlayer(dt: number, time: number): void');
  const lockBlock = /if \(!frozen && this\.lockTarget\) \{([\s\S]*?)\n    \}\n    if \(locked\) \{/.exec(update)?.[1] ?? '';
  assert.ok(lockBlock.length > 200, 'updatePlayer has the lock block');
  assert.ok(/lockEndReason\(!m\.dead, m\.group\.parent === this\.mobRoot, ld, this\.hp > 0\)\) this\.cancelLock\(\);/.test(lockBlock), 'each frame checks death, removal, distance and hero life');
  assert.ok(/stepLockChase\(this\.pos\.x, this\.pos\.z, m\.x, m\.z, lockReach\(this\.jobId, m\.radius\), speed, dt, s\);/.test(lockBlock), 'chase uses the live target and the job basic attack range');
  assert.ok(/const s = this\.lockStep;/.test(lockBlock), 'reused scratch object, no per-frame allocation');
  assert.ok(/if \(s\.inReach\) \{\s*\/\/[^\n]*\n\s*this\.yaw = s\.yaw;\s*this\.basicAttack\(\);\s*\}/.test(lockBlock), 'in reach the hero faces the locked target and calls basicAttack() every frame (normal cooldown, phases, buffer, hit feedback)');
  assert.ok(/mx = s\.mx; mz = s\.mz; moving = true;\s*this\.moveHero\(s\.x, s\.z\);/.test(lockBlock), 'chase goes through moveHero collision and bounds, never raw position writes');
  assert.ok(!/this\.pos\.(x|z)\s*=/.test(lockBlock), 'the lock never moves the hero without collision');
  assert.ok(/this\.updateLockRing\(\);/.test(lockBlock), 'ring follows the target each frame');
  // The basic swing still uses the existing cooldown and path; the locked target is preferred for facing and ranged hits.
  assert.ok(/private startBasicSwing\(basic: BasicAttack\)/.test(game) && /this\.atkCd = 0\.72 \/ Math\.min\(2\.5, haste\)/.test(game), 'normal attack speed unchanged');
  assert.ok(/const lockInRange = !!lock && !lock\.dead && Math\.hypot\(lock\.x - this\.pos\.x, lock\.z - this\.pos\.z\) <= basic\.range \+ lock\.radius \+ 2;\s*const target = lockInRange \? lock : this\.nearestHostile/.test(game), 'startBasicSwing faces the locked target in reach');
  assert.ok(/const lockInRange = !!lock && !lock\.dead && Math\.hypot\(lock\.x - this\.pos\.x, lock\.z - this\.pos\.z\) <= basic\.range \+ 5;\s*const target = lockInRange \? lock : this\.nearestHostile/.test(game), 'ranged basic strike hits the locked target in range');
  // No auto-pick of a new target: only click / tap on a monster calls lockOn.
  assert.equal((game.match(/this\.lockOn\(/g) ?? []).length, 1, 'only handleClick starts a lock; death never picks a new target');
  const kill = fnBody('private killMob(mob: Mob, dmg = 0, crit = false): void');
  assert.ok(/if \(mob === this\.lockTarget\) this\.cancelLock\(\);/.test(kill), 'target death ends the lock and removes the ring at once');
  assert.ok(kill.indexOf('this.cancelLock()') < kill.indexOf("if (mob.kind === 'arena')"), 'even an arena kill ends the lock');
});

test('every cancel path ends the lock', () => {
  // Ground click / tap cancels before the walk order.
  const click = fnBody('private handleClick(sx: number, sy: number): void');
  assert.ok(/this\.cancelLock\(\);\s*const pt = this\.groundPointAt\(sx, sy\);/.test(click), 'ground click / tap cancels the lock and walks there');
  // Movement keys / stick cancel in the player update.
  const update = fnBody('private updatePlayer(dt: number, time: number): void');
  assert.ok(/if \(stick\) \{ this\.moveTarget = null; this\.cancelLock\(\); \}/.test(update), 'stick or movement keys cancel the lock');
  // Dodge cancels only after the action is allowed to fire.
  const dodge = fnBody('dodge(): boolean');
  assert.ok(/inActive\([^\n]*\) return false;\s*this\.cancelLock\(\);/.test(dodge), 'a dodge that fires cancels the lock; a refused dodge keeps it');
  // Skill cancels only after the action is allowed to fire.
  const skill = fnBody("useSkill(index: number): { ok: boolean; message?: string }");
  assert.ok(/if \(this\.skillCd\[index\] > 0\)[^\n]*\n[^\n]*if \(this\.mp < s\.mp\)[^\n]*\n[\s\S]*?this\.moveTarget = null;\s*this\.mp -= s\.mp;\s*this\.cancelLock\(\);/.test(skill), 'a skill that fires cancels the lock');
  // Target death, far, removed, hero death.
  assert.equal(lockEndReason(false, true, 5, true), 'dead');
  assert.equal(lockEndReason(true, false, 5, true), 'gone');
  assert.equal(lockEndReason(true, true, LOCK_MAX_DISTANCE + 0.01, true), 'far');
  assert.equal(lockEndReason(true, true, LOCK_MAX_DISTANCE, true), null, 'at the limit the lock stays');
  assert.equal(lockEndReason(true, true, 5, false), 'hero-dead');
  const death = fnBody('private onPlayerDeath(): void');
  assert.ok(/^\{\s*this\.cancelLock\(\);/.test(death), 'hero death cancels the lock');
  // Scene changes.
  assert.ok(/teleport\(x: number, z: number, continent: number\): void \{\s*this\.cancelLock\(\);/.test(game), 'teleport cancels the lock');
  assert.ok(/private switchContinent\(cont: number, silent = false\): void \{\s*if \(cont === this\.continentId\) return;\s*this\.cancelLock\(\);/.test(game), 'continent change cancels the lock');
  for (const [sig, why] of [
    ['enterDungeon(def: DungeonDef): void', 'entering a dungeon cancels the lock'],
    ['exitDungeon(silent = false): void', 'leaving a dungeon cancels the lock'],
    ['enterArena(pvp?: { foeToken: string; foeName: string }): void', 'entering the arena cancels the lock'],
    ['exitArena(silent = false): void', 'leaving the arena cancels the lock']
  ] as [string, string][]) {
    const body = fnBody(sig);
    assert.ok(/this\.cancelLock\(\);/.test(body.slice(0, 260)), why);
  }
  // Right mouse / attack button held still swings as before (unchanged path).
  assert.ok(/if \(this\.input\.attackHeld && this\.atkCd <= 0\) this\.basicAttack\(\);/.test(game), 'held right mouse / attack button path unchanged');
});
