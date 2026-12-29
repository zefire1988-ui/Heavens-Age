// Validates the generated content pack and prints counts. Exits non-zero on failure.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SKILLS_BY_JOB, ALL_JOB_IDS } from '../shared/jobs';
import { CONTINENTS, JOB_LINES, LEVEL_CAP, REBIRTH_LEVEL, xpForLevel, xpToNext } from '../shared/constants';
import type { ContentPack } from '../shared/types';
import { HOLIDAY_BOSSES } from '../shared/holidayBosses';

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../src/data/generated');
const read = (n: string) => JSON.parse(readFileSync(resolve(OUT, n), 'utf8'));
const items = read('items.json');
const monstersJ = read('monsters.json');
const dungeonsJ = read('dungeons.json');
const world = read('world.json');
const errors: string[] = [];
const assert = (cond: boolean, msg: string) => { if (!cond) errors.push(msg); };

const itemMap = new Map<string, any>(items.items.map((i: any) => [i.id, i]));
const monsters = monstersJ.monsters as any[];
const dungeons = dungeonsJ.dungeons as any[];
const wbs = world.worldBosses as any[];
const sets = items.sets as any[];
const quests = world.quests as any[];

assert(items.items.length >= 420, `expected 420 items (incl. 11 holiday trophies), got ${items.items.length}`);
for (const hb of HOLIDAY_BOSSES) {
  const it: any = itemMap.get(hb.drop.baseId);
  assert(!!it && it.kind === 'trophy', `missing holiday trophy ${hb.drop.baseId}`);
}
for (const it of items.items) {
  if (String(it.id).startsWith('acc_ring_')) assert(it.slot === 'ring1', `ring ${it.id} must use the ring1 slot (ring2 is chosen on equip)`);
}
for (const m of monsters) {
  const cont = CONTINENTS[m.continent];
  // Normal band, or the continent's high tier (levels 155-350, added for the batch 2 and batch 3 armor drops).
  const inBase = m.level >= cont.levels[0] && m.level <= cont.levels[1];
  const inHigh = m.level >= 155 && m.level <= 350;
  assert(inBase || inHigh, `${m.name} level ${m.level} is outside ${cont.name} band ${cont.levels[0]}-${cont.levels[1]} and the high tier 155-350`);
}
for (const b of wbs) {
  for (const town of world.towns as any[]) {
    if (town.continent !== b.continent) continue;
    assert(Math.hypot(b.spawn.x - town.x, b.spawn.z - town.z) >= 60, `world boss ${b.id} spawns inside town ${town.id}`);
  }
}
assert(sets.length === 30, `expected 30 sets, got ${sets.length}`);
assert(new Set(sets.map((s: any) => s.id)).size === 30, 'set ids not unique');
for (const line of JOB_LINES) assert(sets.filter((s: any) => s.line === line.id).length === 6, `line ${line.id} needs 6 sets`);
for (const s of sets) {
  assert(s.pieces.length === 6, `${s.id} needs 6 pieces`);
  assert(s.bonuses.map((b: any) => b.count).join(',') === '2,4,6', `${s.id} needs 2/4/6 bonuses`);
  for (const pid of s.pieces) {
    const it: any = itemMap.get(pid);
    assert(!!it, `${s.id} missing piece ${pid}`);
    if (it) assert(it.setId === s.id, `${pid} wrong setId`);
  }
}
assert(monsters.length === 508, `expected 508 monsters (400 base + 108 high tier 155-350), got ${monsters.length}`);
const monsterNames = new Set(monsters.map((m) => m.name));
assert(monsterNames.size === monsters.length, 'monster names not unique');
const sigs = new Set(monsters.map((m) => `${m.body}|${[...m.parts].sort().join(',')}|${m.palette.join(',')}|${m.scale}`));
assert(sigs.size === monsters.length, `monster model signatures not unique (${sigs.size}/${monsters.length})`);
for (const m of monsters) {
  assert(m.abilities.length >= 2, `${m.name} needs 2+ abilities`);
  assert(m.hp > 0 && m.atk > 0 && m.xp > 0, `${m.name} bad stats`);
  assert(m.continent >= 0 && m.continent < 9, `${m.name} bad continent`);
  for (const d of m.drops) assert(d.baseId === 'coins' || itemMap.has(d.baseId), `${m.name} bad drop ${d.baseId}`);
}
assert(wbs.length === 33, `expected 33 world bosses (15 base + 18 high tier), got ${wbs.length}`);
assert(new Set(wbs.map((b: any) => b.name)).size === 33, 'world boss names not unique');
for (const b of wbs) {
  assert(b.mechanics.length >= 3, `${b.name} needs 3 mechanics`);
  assert(b.abilities.length >= 2, `${b.name} needs abilities`);
  for (const l of b.loot) {
    assert(l.baseId === 'coins' || itemMap.has(l.baseId), `${b.name} bad loot ${l.baseId}`);
    const it: any = itemMap.get(l.baseId);
    if (it) assert(!it.setId, `${b.name} drops set gear (${l.baseId}); world bosses must not drop sets`);
  }
}
assert(dungeons.length === 110, `expected 110 dungeons, got ${dungeons.length}`);
assert(new Set(dungeons.map((d: any) => d.id)).size === 110, 'dungeon ids not unique');
const dungeonNames = new Set(dungeons.map((d: any) => d.name));
assert(dungeonNames.size === 110, 'dungeon names not unique');
const bossNames = new Set(dungeons.map((d: any) => d.boss.name));
assert(bossNames.size === 110, 'dungeon boss names not unique');
for (const d of dungeons) {
  assert(d.enemyIds.length >= 3, `${d.id} needs 3+ enemies`);
  for (const e of d.enemyIds) assert(monsters.some((m) => m.id === e), `${d.id} bad enemy ${e}`);
  assert(d.setIds && d.setIds.length === 2, `${d.id} needs 2 set ids`);
  for (const sid of d.setIds) assert(sets.some((s: any) => s.id === sid), `${d.id} bad set ${sid}`);
  assert(d.rooms >= 5, `${d.id} too few rooms`);
  assert(d.boss.abilities.length >= 2, `${d.id} boss needs abilities`);
}
// Every set must be obtainable from at least one dungeon boss.
for (const s of sets) assert(dungeons.some((d: any) => d.setIds.includes(s.id)), `set ${s.id} is not dropped by any dungeon boss`);
// Set gear must never appear in a non-boss source: shops, world boss loot, monster drops.
for (const shop of world.shops as any[]) for (const id of shop.items) {
  const it: any = itemMap.get(id);
  assert(!!it, `shop ${shop.id} bad item ${id}`);
  assert(!it || !it.setId, `shop ${shop.id} sells set gear ${id}`);
  assert(!it || (it.kind !== 'stone_eq' && it.kind !== 'stone_acc'), `shop ${shop.id} sells upgrade stone ${id}; stones must not be purchasable`);
}
for (const m of monsters) for (const d of m.drops) {
  const it: any = itemMap.get(d.baseId);
  assert(!it || !it.setId, `monster ${m.name} drops set gear ${d.baseId}`);
}
assert(REBIRTH_LEVEL === 100, 'rebirth must unlock at level 100');
assert(xpForLevel(LEVEL_CAP) > xpForLevel(LEVEL_CAP - 1), 'xp table must cover level 200');
// Jobs / skills.
assert(ALL_JOB_IDS.length === 16, `expected 16 job ids incl adventurer, got ${ALL_JOB_IDS.length}`);
for (const line of JOB_LINES) for (const tier of line.tiers) {
  const sk = SKILLS_BY_JOB[tier.id];
  assert(!!sk && sk.length === 6, `${tier.id} needs 6 skills`);
  if (sk) assert(new Set(sk.map((s) => s.id)).size === 6 && new Set(sk.map((s) => s.name)).size === 6, `${tier.id} duplicate skills`);
}
assert(LEVEL_CAP === 200, 'level cap must be 200');
assert(JOB_LINES.flatMap((l) => l.tiers).some((t) => t.minLevel === 150), 'final job change at 150 must exist');
// Quests.
const qids = new Set((quests as any[]).map((q) => q.id));
assert(qids.size === quests.length, 'quest ids not unique');
for (const q of quests) {
  if (q.kind === 'dungeon' && q.target !== 'any') assert(dungeons.some((d: any) => d.id === q.target), `quest ${q.id} bad dungeon ${q.target}`);
  if (q.kind === 'boss' && q.target !== 'any') assert(wbs.some((b: any) => b.id === q.target), `quest ${q.id} bad boss ${q.target}`);
  for (const key of ['item', 'item2'] as const) {
    const iid = (q as any)[key];
    if (!iid) continue;
    const it: any = itemMap.get(iid);
    assert(!!it, `quest ${q.id} bad item ${iid}`);
    const isStoneOrScroll = !!it && (it.kind === 'stone_eq' || it.kind === 'stone_acc' || it.kind === 'scroll');
    assert(!isStoneOrScroll || q.id === 'q_upgrade_1', `quest ${q.id} gives stone/scroll ${iid}; only the upgrade introduction quest may do that`);
  }
}
for (const town of world.towns as any[]) assert(world.shops.some((s: any) => s.id === town.id), `town ${town.id} has no shop`);
const upQ = (quests as any[]).find((q) => q.id === 'q_upgrade_1');
assert(!!upQ && upQ.item === 'scroll_k' && upQ.item2 === 'stone_eq_1', 'upgrade introduction quest must give one K-Scroll and one equipment stone');

const pack: ContentPack = {
  towns: world.towns, landmarks: world.landmarks, monsters, worldBosses: wbs, dungeons, items: items.items, sets, quests, shops: world.shops
};
const summary = {
  continents: 9, towns: pack.towns.length, landmarks: pack.landmarks.length, jobClasses: 15, skills: Object.values(SKILLS_BY_JOB).reduce((a, s) => a + s.length, 0),
  dungeons: pack.dungeons.length, dungeonBosses: pack.dungeons.length, monsters: pack.monsters.length, worldBosses: pack.worldBosses.length,
  sets: pack.sets.length, setPieces: pack.sets.reduce((a, s) => a + s.pieces.length, 0), items: pack.items.length, quests: pack.quests.length, shops: pack.shops.length
};
console.log('Heavens Age content:', JSON.stringify(summary, null, 2));
if (errors.length) {
  console.error(`Content validation FAILED with ${errors.length} error(s):`);
  for (const e of errors.slice(0, 40)) console.error(' - ' + e);
  process.exit(1);
}
console.log('Content validation passed.');
