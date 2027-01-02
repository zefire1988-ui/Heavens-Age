// Titan Guard movement rules: walking is never refused for total distance, speeds come from shared/movement.ts,
// long unflagged jumps are refused as teleport, and a refused packet resyncs the anchor so the player can move on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TitanGuard } from '../server/guard';
import { HERO_RUN_MPS, HERO_SPRINT_MPS } from '../shared/movement';
import { MOUNT_SPEED_MPS } from '../shared/pets';

const guardSource = readFileSync(new URL('../server/guard.ts', import.meta.url), 'utf8');

/** Walk a straight line along +x and return the guard results for every report. */
function run(guard: TitanGuard, opts: { speed: number; distance: number; dtMs: number; mounted?: boolean; startX?: number; startT?: number }) {
  const results: { ok: boolean; reason?: string }[] = [];
  let x = opts.startX ?? 0;
  let t = opts.startT ?? 0;
  const step = opts.speed * (opts.dtMs / 1000);
  guard.checkMove('walker', x, 0, 0, false, !!opts.mounted, false, t);
  while (x - (opts.startX ?? 0) < opts.distance) {
    x += step; t += opts.dtMs;
    results.push(guard.checkMove('walker', x, 0, 0, false, !!opts.mounted, false, t));
  }
  return results;
}

test('guard speed limits come from shared/movement.ts and shared/pets.ts with a margin, not a fixed 600 m cap', () => {
  assert.match(guardSource, /from '\.\.\/shared\/movement'/, 'imports the shared foot speed constants');
  assert.match(guardSource, /HERO_SPRINT_MPS/, 'uses the shared Shift sprint speed');
  assert.match(guardSource, /from '\.\.\/shared\/pets'/, 'imports the shared mount speed');
  assert.match(guardSource, /MOUNT_SPEED_MPS/, 'uses the shared mount speed');
  assert.ok(!/TELEPORT_TOTAL/.test(guardSource), 'the fixed cumulative 600 m cap is gone');
  assert.ok(!/MAX_FOOT_SPEED = 11\.5/.test(guardSource), 'the stale hard-coded foot limit is gone');
});

test('a 2 km walk on foot at 20 mph is accepted from start to finish', () => {
  const g = new TitanGuard();
  const results = run(g, { speed: HERO_RUN_MPS, distance: 2000, dtMs: 200 });
  assert.ok(results.length > 1000, 'more than 2 km of reports were checked');
  assert.deepEqual(results.filter((r) => !r.ok), [], 'no walking report is refused');
});

test('a 2 km mounted run at 50 mph is accepted from start to finish', () => {
  const g = new TitanGuard();
  const results = run(g, { speed: MOUNT_SPEED_MPS, distance: 2000, dtMs: 200, mounted: true });
  assert.ok(results.length > 400, 'more than 2 km of mounted reports were checked');
  assert.deepEqual(results.filter((r) => !r.ok), [], 'no mounted report is refused');
});

test('walking with the desktop Shift sprint is accepted for 2 km', () => {
  const g = new TitanGuard();
  const results = run(g, { speed: HERO_SPRINT_MPS, distance: 2000, dtMs: 100 });
  assert.ok(results.length > 1000);
  assert.deepEqual(results.filter((r) => !r.ok), [], 'no sprint report is refused');
});

test('a single 500 m jump is refused as teleport', () => {
  const g = new TitanGuard();
  g.checkMove('jumper', 0, 0, 0, false, false, false, 0);
  const res = g.checkMove('jumper', 500, 0, 0, false, false, false, 1000);
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'teleport');
});

test('a 3x speed run on foot is refused as speed', () => {
  const g = new TitanGuard();
  const results = run(g, { speed: HERO_RUN_MPS * 3, distance: 200, dtMs: 200 });
  assert.ok(results.some((r) => !r.ok && r.reason === 'speed'), 'a 3x speed run is refused as speed');
  assert.ok(results.filter((r) => !r.ok).every((r) => r.reason === 'speed'), 'every refusal is a speed refusal');
});

test('a chain of 100 m jumps every 20 s is still refused as teleport', () => {
  const g = new TitanGuard();
  const results: { ok: boolean; reason?: string }[] = [];
  g.checkMove('chain', 0, 0, 0, false, false, false, 0);
  for (let i = 1; i <= 10; i++) results.push(g.checkMove('chain', i * 100, 0, 0, false, false, false, i * 20_000));
  const refused = results.filter((r) => !r.ok);
  assert.ok(refused.length >= 8, 'almost every jump in the chain is refused');
  assert.ok(refused.every((r) => r.reason === 'teleport'), 'the chain is refused as teleport, not speed');
  assert.equal(results[results.length - 1].ok, false, 'the last jump is refused');
});

test('a flagged teleport, a continent change and a dungeon enter/leave reset the travel state cleanly', () => {
  const g = new TitanGuard();
  // Build up jump distance: one 100 m jump is accepted, the next is refused.
  g.checkMove('reset', 0, 0, 0, false, false, false, 0);
  assert.equal(g.checkMove('reset', 100, 0, 0, false, false, false, 20_000).ok, true);
  assert.equal(g.checkMove('reset', 200, 0, 0, false, false, false, 40_000).reason, 'teleport');
  // Flagged fast travel resets: a fresh 100 m jump is accepted again, then walking is accepted.
  assert.equal(g.checkMove('reset', 1000, 0, 0, false, false, true, 41_000).ok, true);
  assert.equal(g.checkMove('reset', 1100, 0, 0, false, false, false, 61_000).ok, true);
  assert.equal(g.checkMove('reset', 1102, 0, 0, false, false, false, 61_200).ok, true);
  // Continent change resets, even after another jump budget refusal.
  assert.equal(g.checkMove('reset', 1200, 0, 0, false, false, false, 81_000).reason, 'teleport');
  assert.equal(g.checkMove('reset', 5000, 0, 1, false, false, false, 82_000).ok, true);
  assert.equal(g.checkMove('reset', 5002, 0, 1, false, false, false, 82_200).ok, true);
  // Dungeon enter resets, and dungeon leave resets back to the open world.
  assert.equal(g.checkMove('reset', 6000, 0, 1, true, false, false, 83_000).ok, true);
  assert.equal(g.checkMove('reset', 6002, 0, 1, true, false, false, 83_200).ok, true);
  assert.equal(g.checkMove('reset', 6004, 0, 1, false, false, false, 84_000).ok, true);
  assert.equal(g.checkMove('reset', 6006, 0, 1, false, false, false, 84_200).ok, true);
});

test('the same player can keep moving after a refused teleport or speed packet', () => {
  const g = new TitanGuard();
  g.checkMove('resume', 0, 0, 0, false, false, false, 0);
  const jump = g.checkMove('resume', 500, 0, 0, false, false, false, 1000);
  assert.equal(jump.reason, 'teleport');
  // The anchor was resynced to (500, 0): the next normal step from there is accepted and walking continues.
  const move = g.checkMove('resume', 501, 0, 0, false, false, false, 1200);
  assert.equal(move.ok, true, 'walking resumes right after a refused teleport');
  assert.equal(g.checkMove('resume', 502, 0, 0, false, false, false, 1400).ok, true);
  // A speed refusal also resyncs the anchor: after slowing down to the real run speed the player moves on.
  const fast = g.checkMove('resume', 540, 0, 0, false, false, false, 1500);
  assert.equal(fast.reason, 'speed');
  assert.equal(g.checkMove('resume', 541, 0, 0, false, false, false, 1700).ok, true, 'walking resumes right after a refused speed packet');
});
