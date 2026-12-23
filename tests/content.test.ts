import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { RARE_DROP_BASE, RARE_DROP_AMP, ITEM_AMP_MS, LEVEL_CAP, REBIRTH_LEVEL, CONTINENTS } from '../shared/constants';
import { SKILLS_BY_JOB, ALL_JOB_IDS } from '../shared/jobs';

const dir = path.resolve('src/data/generated');
const items = JSON.parse(fs.readFileSync(path.join(dir, 'items.json'), 'utf8'));
const monsters = JSON.parse(fs.readFileSync(path.join(dir, 'monsters.json'), 'utf8'));
const dungeons = JSON.parse(fs.readFileSync(path.join(dir, 'dungeons.json'), 'utf8'));
const world = JSON.parse(fs.readFileSync(path.join(dir, 'world.json'), 'utf8'));

test('generated content counts match the design targets', () => {
  assert.equal(monsters.monsters.length, 400);
  assert.equal(world.worldBosses.length, 15);
  assert.equal(dungeons.dungeons.length, 110);
  assert.equal(items.sets.length, 30);
  assert.equal(CONTINENTS.length, 9);
  assert.equal(ALL_JOB_IDS.length, 16, 'adventurer + 15 job classes');
  assert.equal(Object.keys(SKILLS_BY_JOB).length, 16);
  for (const id of ALL_JOB_IDS) assert.ok(SKILLS_BY_JOB[id].length >= 3, `${id} has skills`);
  for (const lineId of ALL_JOB_IDS.slice(1)) assert.equal(SKILLS_BY_JOB[lineId].length, 6, `${lineId} has six skills`);
  assert.equal(world.towns.length, 18);
  assert.equal(world.landmarks.length, 36, 'four landmarks per continent');
  assert.ok(world.shops.length >= 18, 'every town has at least one shop');
});

test('NPC shops never sell upgrade stones', () => {
  for (const shop of world.shops) {
    for (const id of shop.items) assert.ok(!id.startsWith('stone_'), `${shop.id} sells stone ${id}`);
  }
});

test('quest rewards: coins and consumables only, except the single upgrade tutorial quest', () => {
  const upgrades = world.quests.filter((q: any) => q.id === 'q_upgrade_1');
  assert.equal(upgrades.length, 1);
  assert.equal(upgrades[0].item, 'scroll_k');
  assert.equal(upgrades[0].item2, 'stone_eq_1');
  for (const q of world.quests) {
    if (q.id === 'q_upgrade_1') continue;
    for (const reward of [q.item, q.item2].filter(Boolean)) {
      assert.ok(!String(reward).startsWith('stone_'), `${q.id} gives a stone`);
      assert.ok(!String(reward).startsWith('scroll_'), `${q.id} gives a scroll`);
      assert.ok(!String(reward).startsWith('set_'), `${q.id} gives set gear`);
    }
  }
});

test('set gear exists only as dungeon boss drops; world bosses do not drop set gear', () => {
  const setIds = new Set(items.sets.flatMap((s: any) => s.pieces));
  for (const wb of world.worldBosses) for (const l of wb.loot) assert.ok(!setIds.has(l.baseId), `${wb.id} drops set piece ${l.baseId}`);
  for (const shop of world.shops) for (const id of shop.items) assert.ok(!setIds.has(id), `${shop.id} sells set piece ${id}`);
  for (const d of dungeons.dungeons) {
    assert.ok(d.setIds.length >= 1, `${d.id} lists its boss set table`);
    assert.ok(d.boss && d.boss.name);
  }
  assert.ok(items.sets.every((s: any) => s.pieces.length === 6), 'each set has six pieces');
});

test('rare drop amp constants: 10% base, +10% for 1 hour, level cap 200, rebirth at 100', () => {
  assert.equal(RARE_DROP_BASE, 0.10);
  assert.equal(RARE_DROP_AMP, 0.10);
  assert.equal(ITEM_AMP_MS, 3_600_000);
  assert.equal(LEVEL_CAP, 200);
  assert.equal(REBIRTH_LEVEL, 100);
});
