import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { RARE_DROP_BASE, RARE_DROP_AMP, ITEM_AMP_MS, LEVEL_CAP, REBIRTH_LEVEL, CONTINENTS } from '../shared/constants';
import { SKILLS_BY_JOB, ALL_JOB_IDS } from '../shared/jobs';
import { HOLIDAY_BOSSES } from '../shared/holidayBosses';

const dir = path.resolve('src/data/generated');
const items = JSON.parse(fs.readFileSync(path.join(dir, 'items.json'), 'utf8'));
const monsters = JSON.parse(fs.readFileSync(path.join(dir, 'monsters.json'), 'utf8'));
const dungeons = JSON.parse(fs.readFileSync(path.join(dir, 'dungeons.json'), 'utf8'));
const world = JSON.parse(fs.readFileSync(path.join(dir, 'world.json'), 'utf8'));

test('generated content counts match the design targets', () => {
  assert.equal(monsters.monsters.length, 508, '400 base monsters + 108 high-tier monsters (levels 155-350)');
  assert.equal(world.worldBosses.length, 33, '15 base world bosses + 18 high-tier world bosses (levels 155-350)');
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

test('items.json keeps all 11 holiday trophies, 420 base items, 34 sword collection items, 1 axe and 37 armor sets; the generator refuses to shrink it', () => {
  assert.equal(items.items.length, 492, 'items.json must keep its 492 items (420 + 34 collection swords + 1 axe + 6 batch 1, 15 batch 2 and 16 batch 3 armor sets)');
  for (const hb of HOLIDAY_BOSSES) {
    const it = items.items.find((i: any) => i.id === hb.drop.baseId);
    assert.ok(it, `missing holiday trophy ${hb.drop.baseId}`);
    assert.equal(it.kind, 'trophy');
    assert.equal(it.name, hb.drop.name);
    assert.equal(it.icon, hb.drop.icon);
    assert.equal(it.rarity, hb.drop.rarity);
    assert.equal(it.stack, true);
  }
  const gen = fs.readFileSync(path.resolve('scripts/generate-content.ts'), 'utf8');
  assert.ok(/for \(const hb of HOLIDAY_BOSSES\)/.test(gen), 'generator emits the holiday trophies');
  assert.ok(/items\.length < previousItemCount/.test(gen), 'generator checks the item count before and after and refuses to shrink it');
  const before = items.items.length;
  assert.equal(before, 492, 'count before matches the guard check');
});

test('ring items use the ring1 base slot (ring2 is chosen on equip)', () => {
  const rings = items.items.filter((i: any) => String(i.id).startsWith('acc_ring_'));
  assert.equal(rings.length, 8);
  for (const r of rings) assert.equal(r.slot, 'ring1', `${r.id} slot ${r.slot}`);
  assert.ok(items.items.every((i: any) => i.slot !== 'ring'), 'no item still uses the old ring slot');
});

test('every monster level is inside its continent band or the high tier (155-350)', () => {
  for (const m of monsters.monsters) {
    const band = CONTINENTS[m.continent].levels;
    const inBase = m.level >= band[0] && m.level <= band[1];
    const inHigh = m.level >= 155 && m.level <= 350;
    assert.ok(inBase || inHigh, `${m.id} ${m.name} level ${m.level} outside continent ${m.continent} band ${band[0]}-${band[1]} and the high tier 155-350`);
  }
});

test('every world boss spawns outside every town and citadel (wb_3_0 is clear of Sunspire)', () => {
  for (const wb of world.worldBosses) {
    for (const t of world.towns) {
      if (t.continent !== wb.continent) continue;
      const d = Math.hypot(wb.spawn.x - t.x, wb.spawn.z - t.z);
      assert.ok(d >= 60, `${wb.id} spawns ${d.toFixed(1)} m from ${t.id} (inside the 48 m citadel)`);
    }
  }
});

test('rare drop amp constants: 10% base, +10% for 1 hour, level cap 200, rebirth at 100', () => {
  assert.equal(RARE_DROP_BASE, 0.10);
  assert.equal(RARE_DROP_AMP, 0.10);
  assert.equal(ITEM_AMP_MS, 3_600_000);
  assert.equal(LEVEL_CAP, 200);
  assert.equal(REBIRTH_LEVEL, 100);
});
