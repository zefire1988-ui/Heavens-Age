// Source-level regression checks for the console-clean fixes:
// - the effects layer (which lives in the main scene) is never added to itself on world start / dungeon / arena exit;
// - the rock geometry generator no longer calls toNonIndexed() on an already non-indexed geometry.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('player roots attach without adding the main scene to itself', () => {
  const game = readFileSync(new URL('../src/core/game.ts', import.meta.url), 'utf8');
  const attach = /private attachRootsTo\(sc: THREE\.Scene\): void \{[\s\S]*?\n  \}/.exec(game)?.[0] ?? '';
  assert.ok(attach, 'attachRootsTo helper exists');
  assert.ok(/if \(ep !== sc\) sc\.add\(ep\);/.test(attach), 'effects parent is only added when it is a different scene');
  assert.ok(!/this\.scene\.add\([^)]*this\.effects\.parent\)/.test(game), 'no direct self-add of the main scene on exit');
  const exitDungeon = /exitDungeon\(silent = false\): void \{[\s\S]*?\n  \}/.exec(game)?.[0] ?? '';
  const exitArena = /exitArena\(silent = false\): void \{[\s\S]*?\n  \}/.exec(game)?.[0] ?? '';
  assert.ok(/this\.addPlayerRootsToScene\(\)/.test(exitDungeon), 'dungeon exit uses the guarded attach');
  assert.ok(/this\.addPlayerRootsToScene\(\)/.test(exitArena), 'arena exit uses the guarded attach');
});

test('rock geometry only converts to non-indexed when it is indexed', () => {
  const world = readFileSync(new URL('../src/world/world.ts', import.meta.url), 'utf8');
  assert.ok(/const g = g0\.index \? g0\.toNonIndexed\(\) : g0\.clone\(\);/.test(world), 'toNonIndexed is guarded');
  assert.ok(!/const g = g0\.toNonIndexed\(\);/.test(world), 'unguarded toNonIndexed call is gone');
});
