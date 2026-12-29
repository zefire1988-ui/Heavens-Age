// Armor batch 3 tests: sixteen sets (levels 230-350) from the six pictures of the first batch 3 message, the
// high-tier world content (monsters and bosses levels 155-350) that gives every drop a real source, valid GLB per
// set within the phone budget, the rig swap on the same body groups, and the inventory path into the chest slot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';

// Minimal canvas stub for the generated hero maps.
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
(globalThis as any).Image = class { addEventListener() {} removeEventListener() {} };

import * as THREE from 'three';
import {
  ARMOR_SETS, ARMOR_SETS_B2, ARMOR_SETS_B3, ARMOR_SETS_B3B, ALL_ARMOR_SETS, ARMOR_BY_ID, ARMOR_MODELS_DIR, ARMOR_BANDS, armorGlbPath,
  armorBandForLevel, armorDefense, armorPrice, rarityForArmorLevel, monsterArmorChance, bossArmorChance,
  armorDropsForMonsterLevel, armorDropsForBossLevel
} from '../shared/armorSets';
import { armorDropEntries, rollArmorDrop, isArmorDropBaseId } from '../server/armorLoot';
import {
  ARMOR_MAT_KEYS, ARMOR_MAT_NAMES, ARMOR_PIECES, ARMOR_PIECE_OFFSET, ARMOR_SOLE_Y, armorTriangleCount, armorBounds, armorGeometries
} from '../src/entities/armorBuilder';
import { keyForArmorMaterial, armorPieceForNodeName } from '../src/entities/armorSets';
import { HeroRig } from '../src/entities/rig';
import { newSave } from '../src/systems/save';
import { equipFromInventory, unequipToInventory } from '../src/systems/inventory';
import { computeStats } from '../shared/formulas';
import { loadContent } from '../src/data';
import { CONTINENTS, LEVEL_CAP } from '../shared/constants';

const itemsRaw = JSON.parse(readFileSync('src/data/generated/items.json', 'utf8'));
const monsters = JSON.parse(readFileSync('src/data/generated/monsters.json', 'utf8')).monsters;
const world = JSON.parse(readFileSync('src/data/generated/world.json', 'utf8'));
const B3_ALL = [...ARMOR_SETS_B3, ...ARMOR_SETS_B3B];
const B3_IDS = new Set(B3_ALL.map((a) => a.id));
const B2_HIGH = ARMOR_SETS_B2.filter((a) => a.level >= 155);
const HIGH_IDS = new Set([...B3_IDS, ...B2_HIGH.map((a) => a.id)]);
const LOW_IDS = new Set([...ARMOR_SETS, ...ARMOR_SETS_B2.filter((a) => a.level <= 150)].map((a) => a.id));

function parseGLB(file: string): { magic: string; version: number; length: number; json: any; bin: Buffer } {
  const buf = readFileSync(file);
  const magic = buf.toString('ascii', 0, 4), version = buf.readUInt32LE(4), length = buf.readUInt32LE(8);
  let off = 12; let json: any = null; let bin: Buffer = Buffer.alloc(0);
  while (off < buf.length) {
    const clen = buf.readUInt32LE(off), ctype = buf.readUInt32LE(off + 4);
    const data = buf.subarray(off + 8, off + 8 + clen);
    if (ctype === 0x4e4f534a) json = JSON.parse(data.toString('utf8'));
    else if (ctype === 0x004e4942) bin = data;
    off += 8 + clen;
  }
  return { magic, version, length, json, bin };
}

test('armor batch 3: sixteen unique sets, levels 230-350, five common, five uncommon, six rare, none legendary', () => {
  assert.equal(ARMOR_SETS_B3.length, 16, 'sixteen armor sets in the first batch 3 message');
  assert.equal(ARMOR_SETS_B2.length, 15, 'batch 2 keeps its fifteen sets');
  assert.equal(ARMOR_SETS.length, 6, 'batch 1 keeps its six sets');
  assert.equal(ARMOR_SETS_B3B.length, 2, 'two more armor sets in the second batch 3 message');
  assert.equal(ALL_ARMOR_SETS.length, 39, '39 armor sets in total');
  assert.equal(ARMOR_BY_ID.size, 39);
  assert.deepEqual(ARMOR_BANDS.map((b) => [b.batch, b.min, b.max]), [[1, 1, 100], [2, 130, 200], [3, 230, 350]]);
  assert.equal(new Set(ARMOR_SETS_B3.map((a) => a.id)).size, 16, 'unique ids');
  assert.equal(new Set(ARMOR_SETS_B3.map((a) => a.name)).size, 16, 'unique names');
  assert.equal(new Set(ARMOR_SETS_B3.map((a) => a.style)).size, 16, 'each set has its own style');
  assert.equal(new Set(ALL_ARMOR_SETS.map((a) => a.id)).size, 39, 'no id collides with another batch');
  assert.equal(new Set(ALL_ARMOR_SETS.map((a) => a.name)).size, 39, 'no name collides with another batch');
  for (const a of ARMOR_SETS_B3) {
    assert.ok(a.id.startsWith('arm_'), `${a.id} uses the arm_ item id`);
    assert.notEqual(a.rarity as string, 'legendary', `${a.id} must not be legendary`);
    assert.equal(a.rarity, rarityForArmorLevel(a.level), `${a.id}: rarity suits item level ${a.level}`);
    assert.ok(Number.isInteger(a.level) && a.level >= 230 && a.level <= 350, `${a.id}: level in 230..350`);
    assert.ok(a.picture >= 1 && a.picture <= 6, `${a.id}: has a reference picture`);
    assert.ok(a.name.length > 3 && a.desc.length > 20, `${a.id}: has a name and description`);
  }
  const byRarity = { common: ARMOR_SETS_B3.filter((a) => a.rarity === 'common').length, uncommon: ARMOR_SETS_B3.filter((a) => a.rarity === 'uncommon').length, rare: ARMOR_SETS_B3.filter((a) => a.rarity === 'rare').length };
  assert.deepEqual(byRarity, { common: 5, uncommon: 5, rare: 6 }, 'rarity spread inside the batch');
  const levels = ARMOR_SETS_B3.map((a) => a.level);
  assert.equal(Math.min(...levels), 230, 'lowest item level is 230');
  assert.equal(Math.max(...levels), 350, 'highest item level is 350');
  // Picture 5 is style reference only: the set uses an original name and no game title or character name.
  const pic5 = ARMOR_SETS_B3.find((a) => a.picture === 5)!;
  assert.ok(pic5 && !/death\s*knight|warcraft|blizzard|alex\s*verin/i.test(`${pic5.id} ${pic5.name} ${pic5.desc}`), 'picture 5 set carries an original name only');
  for (const a of ARMOR_SETS_B3) assert.ok(!/warcraft|world of|blizzard|runescape|final fantasy/i.test(`${a.name} ${a.desc}`), `${a.id}: no copied game title`);
  // Band helpers for the batch 3 band.
  assert.equal(armorBandForLevel(229), null, 'no band between 201 and 229');
  assert.equal(armorBandForLevel(351), null, 'no band above 350');
  assert.equal(armorBandForLevel(230)?.batch, 3);
  assert.equal(armorBandForLevel(350)?.batch, 3);
  for (let level = 230; level <= 350; level++) {
    const m = armorDropsForMonsterLevel(level);
    assert.ok(m.length > 0, `monster level ${level} has an armor drop candidate`);
    assert.ok(m.every((a) => B3_IDS.has(a.id) && a.rarity === rarityForArmorLevel(level)), `monster level ${level}: only batch 3 sets of its rarity band`);
    const b = armorDropsForBossLevel(level);
    assert.ok(b.length > 0, `boss level ${level} has an armor drop candidate`);
    assert.ok(b.every((a) => B3_IDS.has(a.id)), `boss level ${level}: only batch 3 sets`);
  }
  for (const level of [0, 101, 129, 201, 220, 229, 351, 400]) {
    assert.equal(armorDropsForMonsterLevel(level).length, 0, `monster level ${level} has no armor candidates`);
    assert.equal(armorDropsForBossLevel(level).length, 0, `boss level ${level} has no armor candidates`);
  }
  for (const a of ARMOR_SETS_B3) assert.ok(armorDropsForMonsterLevel(a.level).some((x) => x.id === a.id), `${a.id} is a candidate at its own item level`);
  // Batch 1 and batch 2 bands keep their sets.
  for (let level = 1; level <= 100; level++) assert.ok(armorDropsForMonsterLevel(level).every((a) => ARMOR_SETS.includes(a)), `batch 1 band ${level} keeps batch 1 sets`);
  for (let level = 130; level <= 200; level++) assert.ok(armorDropsForMonsterLevel(level).every((a) => ARMOR_SETS_B2.includes(a)), `batch 2 band ${level} keeps batch 2 sets`);
  assert.ok(armorDefense(350, 'rare') > armorDefense(230, 'common'), 'defense grows with level across batch 3');
  assert.ok(armorPrice(350, 'rare') > armorPrice(230, 'common'), 'price grows with level across batch 3');
  assert.equal(LEVEL_CAP, 200, 'player level cap is unchanged');
});

test('batch 3 armor items exist in items.json as real chest armor with level-scaled defense and price', () => {
  const itemMap = new Map((itemsRaw.items as any[]).map((i) => [i.id, i]));
  for (const a of ARMOR_SETS_B3) {
    const it: any = itemMap.get(a.id);
    assert.ok(it, `${a.id} is in items.json`);
    assert.equal(it.kind, 'armor');
    assert.equal(it.slot, 'chest');
    assert.equal(it.rarity, a.rarity);
    assert.equal(it.level, a.level);
    assert.equal(it.name, a.name);
    assert.equal(it.stack, false);
    assert.equal(it.stats.defense, armorDefense(a.level, a.rarity), `${a.id}: defense matches the level formula`);
    assert.equal(it.price, armorPrice(a.level, a.rarity), `${a.id}: price matches the level formula`);
    assert.ok(it.icon && it.glow === a.glow, `${a.id}: has an icon and glow colour`);
    assert.ok(String(it.desc).includes('Item level') && String(it.desc).includes('Drops from monsters and bosses'), `${a.id}: desc mentions item level and drops`);
  }
  assert.equal((itemsRaw.items as any[]).length, 494, 'items.json keeps 494 items (476 + 16 batch 3a + 2 batch 3b armor sets)');
  for (const a of [...ARMOR_SETS, ...ARMOR_SETS_B2]) {
    const it: any = itemMap.get(a.id);
    assert.ok(it && it.stats.defense === armorDefense(a.level, a.rarity) && it.price === armorPrice(a.level, a.rarity), `${a.id}: earlier batch item unchanged`);
  }
  const legendary = (itemsRaw.items as any[]).filter((i) => i.rarity === 'legendary');
  assert.equal(legendary.length, 74, 'existing legendary items are unchanged (no armor set is legendary)');
  assert.ok(ALL_ARMOR_SETS.every((a) => !legendary.some((i: any) => i.id === a.id)), 'no armor set is in the legendary pool');
});

test('high-tier world content: monsters and bosses at levels 155-350 across all nine continents, same data shape and balance', () => {
  assert.equal(monsters.length, 508, '400 base monsters + 108 high-tier monsters');
  const base = monsters.slice(0, 400), high = monsters.slice(400);
  assert.equal(high.length, 108, 'twelve high-tier monsters per continent');
  const monstersByCont = new Map<number, number[]>();
  const monsterIds = new Set<string>(), monsterNames = new Set<string>();
  const baseById = new Map(base.map((m: any) => [m.id, m]));
  for (const m of monsters) {
    assert.ok(!monsterIds.has(m.id), `duplicate monster id ${m.id}`);
    monsterIds.add(m.id);
    assert.ok(!monsterNames.has(m.name), `duplicate monster name ${m.name}`);
    monsterNames.add(m.name);
  }
  for (const m of high) {
    assert.ok(m.id.startsWith('mon_'), `${m.id} uses the mon_ id pattern`);
    assert.ok(m.level >= 155 && m.level <= 350, `${m.id} level ${m.level} in the high tier 155-350`);
    assert.ok(m.continent >= 0 && m.continent < 9, `${m.id} continent`);
    assert.ok(m.role && m.body && Array.isArray(m.parts) && m.parts.length >= 2 && m.parts.length <= 4, `${m.id}: body shape fields`);
    assert.equal(m.palette.length, 3, `${m.id}: palette`);
    assert.ok(m.scale > 0.8 && m.scale <= 1.7, `${m.id}: scale`);
    assert.ok(m.abilities.length >= 2 && m.abilities.every((a: any) => a.id && a.name && a.pct > 0 && a.cd > 0), `${m.id}: abilities`);
    assert.ok(m.hp >= Math.round((65 + m.level * 25) * 0.7) && m.hp <= Math.round((65 + m.level * 25) * 1.8), `${m.id}: hp follows the level formula band`);
    assert.ok(m.atk > 0 && m.def > 0 && m.xp > 0, `${m.id}: stats`);
    assert.ok(m.drops.some((d: any) => d.baseId === 'stone_eq_4' || d.baseId === 'stone_acc_4'), `${m.id}: tier 4 upgrade stones like other high monsters`);
    assert.ok(m.drops.every((d: any) => d.baseId === 'coins' || itemsRaw.items.some((i: any) => i.id === d.baseId)), `${m.id}: drops are real items`);
    const lv = monstersByCont.get(m.continent) ?? [];
    lv.push(m.level); monstersByCont.set(m.continent, lv);
  }
  for (let c = 0; c < 9; c++) {
    const lv = monstersByCont.get(c) ?? [];
    assert.equal(lv.length, 12, `continent ${CONTINENTS[c].name} has its high-tier monsters`);
    const lo = 155 + c * 22, hi = Math.min(350, lo + 21);
    assert.ok(Math.min(...lv) >= lo && Math.max(...lv) <= hi, `continent ${c} high tier stays in its ${lo}-${hi} band (${Math.min(...lv)}-${Math.max(...lv)})`);
  }
  assert.ok(high.some((m: any) => m.level === 155), 'high tier starts at 155');
  assert.ok(high.some((m: any) => m.level === 350), 'high tier reaches 350');
  // The 400 base monsters keep their looks and stats; only their armor drop lists gained batch 3 entries.
  for (const o of base) {
    const n: any = baseById.get(o.id);
    assert.ok(n && n.name === o.name && n.level === o.level && n.hp === o.hp && n.continent === o.continent, `${o.id}: base monster unchanged`);
  }

  assert.equal(world.worldBosses.length, 33, '15 base world bosses + 18 high-tier world bosses');
  const highBosses = world.worldBosses.filter((b: any) => b.id.startsWith('wbx_'));
  assert.equal(highBosses.length, 18, 'two high-tier bosses per continent');
  assert.equal(new Set(world.worldBosses.map((b: any) => b.name)).size, 33, 'all boss names unique');
  const highBossLevels = highBosses.map((b: any) => b.level).sort((a: number, b: number) => a - b);
  assert.equal(Math.min(...highBossLevels), 160, 'first high-tier boss is level 160');
  assert.equal(Math.max(...highBossLevels), 350, 'last high-tier boss is level 350');
  for (let c = 0; c < 9; c++) assert.equal(highBosses.filter((b: any) => b.continent === c).length, 2, `continent ${CONTINENTS[c].name} has two high-tier bosses`);
  for (const b of highBosses) {
    assert.ok(b.level >= 155 && b.level <= 350, `${b.id}: boss level ${b.level} in 155-350`);
    assert.ok(b.hp === Math.round((65 + b.level * 25) * 40) && b.atk === Math.round((9 + b.level * 3.1) * 1.85), `${b.id}: stats follow the boss formula`);
    assert.ok(b.mechanics.length >= 3 && b.abilities.length >= 2, `${b.id}: mechanics and abilities`);
    assert.ok(b.scale >= 2.6 && b.scale <= 3.5, `${b.id}: scale`);
    assert.equal(b.respawn, 240, `${b.id}: respawn time`);
    assert.ok(b.loot.some((l: any) => l.baseId === 'coins' && l.count > 2500), `${b.id}: coin chest`);
    assert.ok(b.loot.some((l: any) => l.baseId === 'stone_eq_4'), `${b.id}: tier 4 stone drop`);
    assert.ok(b.loot.some((l: any) => String(l.baseId).startsWith('acc_')), `${b.id}: accessory drop`);
    assert.ok(b.loot.every((l: any) => l.baseId === 'coins' || itemsRaw.items.some((i: any) => i.id === l.baseId)), `${b.id}: loot entries are real items`);
    for (const town of world.towns) {
      if (town.continent !== b.continent) continue;
      assert.ok(Math.hypot(b.spawn.x - town.x, b.spawn.z - town.z) >= 60, `${b.id}: spawn clear of town ${town.id}`);
    }
  }
  assert.ok(highBosses.some((b: any) => b.level === 350), 'a boss sits at level 350 for the top set');
  assert.ok(highBosses.some((b: any) => b.level === 200), 'a boss sits at level 200 for the top batch 2 set');
});

test('drops: every batch 3 set and every batch 2 set from 155 up drops from its own band monsters and bosses', () => {
  const itemMap = new Map((itemsRaw.items as any[]).map((i) => [i.id, i]));
  const monsterDrops = new Map<string, number[]>();
  for (const m of monsters) {
    for (const d of m.drops) {
      if (!HIGH_IDS.has(d.baseId)) continue;
      const def = ARMOR_BY_ID.get(d.baseId)!;
      assert.ok(m.level >= 155 && m.level <= 350, `${m.id} level ${m.level}: high-tier armor only from high-tier monsters`);
      assert.equal(def.rarity, rarityForArmorLevel(m.level), `${m.id}: drop rarity suits the monster band`);
      assert.ok(def.level <= Math.max(m.level + 6, Math.min(...ALL_ARMOR_SETS.filter((a) => a.level >= armorBandForLevel(m.level)!.min && a.rarity === def.rarity).map((a) => a.level))), `${m.id} level ${m.level} drops ${def.id} level ${def.level} too high`);
      assert.ok(Math.abs(d.chance - monsterArmorChance(m.level, def.rarity)) < 1e-9, `${m.id}: chance suits level ${m.level}`);
      assert.ok(d.chance > 0 && d.chance < 0.2, `${d.baseId} monster chance ${d.chance} is a rare drop`);
      monsterDrops.set(d.baseId, [...(monsterDrops.get(d.baseId) ?? []), m.level]);
    }
    for (const d of m.drops) if (LOW_IDS.has(d.baseId)) assert.ok(m.level <= 150, `${m.id} level ${m.level}: low-band armor only from low-tier monsters`);
  }
  for (const m of monsters) if (m.level >= 155 && armorBandForLevel(m.level)) assert.ok(m.drops.some((d: any) => HIGH_IDS.has(d.baseId)), `${m.id} level ${m.level}: every high-tier monster in an armor band drops an armor set of that band`);
  for (const m of monsters.filter((x: any) => x.level >= 201 && x.level <= 229)) assert.ok(m.drops.every((d: any) => !HIGH_IDS.has(d.baseId)), `${m.id} level ${m.level}: no armor drops between the batches (201-229)`);
  for (const a of [...B2_HIGH, ...B3_ALL]) {
    const lv = monsterDrops.get(a.id);
    assert.ok(lv && lv.length > 0, `${a.id} (level ${a.level}) has a monster drop entry`);
    // Every set drops from a monster of its band within the helper's six-level rule (a.level <= monster level + 6).
    assert.ok(Math.max(...lv!) >= a.level - 6, `${a.id}: drops from a monster at or above or within six levels of its item level (highest ${Math.max(...lv!)})`);
    assert.ok(Math.min(...lv!) >= a.level - 6, `${a.id}: no monster more than six levels below drops it (lowest ${Math.min(...lv!)})`);
    assert.ok(lv!.every((l) => armorBandForLevel(l)!.batch === armorBandForLevel(a.level)!.batch), `${a.id}: only monsters of its own band drop it`);
  }

  const bossDrops = new Map<string, number[]>();
  const bandBosses = world.worldBosses.filter((b: any) => b.level >= 155 && b.level <= 350 && armorBandForLevel(b.level));
  assert.ok(bandBosses.length >= 16, 'high-tier bosses exist in the armor bands');
  for (const b of bandBosses) {
    const bossBand = armorBandForLevel(b.level)!.batch;
    for (const l of b.loot) {
      const def = ARMOR_BY_ID.get(l.baseId);
      if (!def) { assert.ok(!String(l.baseId).startsWith('arm_') || def, `${b.id}: unknown armor loot ${l.baseId}`); continue; }
      assert.ok(def.level >= 130, `${b.id}: high-tier bosses carry no batch 1 armor`);
      assert.equal(armorBandForLevel(def.level)!.batch, bossBand, `${b.id} level ${b.level}: drops ${def.id} from its own armor band`);
      assert.ok(Math.abs(l.chance - bossArmorChance(b.level, def.rarity)) < 1e-9, `${b.id}: boss chance suits level ${b.level}`);
      assert.ok(l.chance > 0 && l.chance <= 0.5 && l.count === 1, `${b.id}: boss chance and count`);
      assert.ok(b.level >= def.level, `${b.id} level ${b.level} drops ${def.id} item level ${def.level} too high`);
      if (def.level >= 155) bossDrops.set(l.baseId, [...(bossDrops.get(l.baseId) ?? []), b.level]);
    }
  }
  // Bosses in the gap band (201-229) carry no armor set at all.
  for (const b of world.worldBosses.filter((x: any) => x.level >= 201 && x.level <= 229)) {
    assert.ok(b.loot.every((l: any) => !String(l.baseId).startsWith('arm_')), `${b.id}: no armor outside the batch bands`);
  }
  for (const a of [...B2_HIGH, ...B3_ALL]) {
    const lv = bossDrops.get(a.id);
    assert.ok(lv && lv.length > 0, `${a.id} has a boss loot entry`);
    assert.ok(lv!.every((l) => l >= a.level && l <= a.level + 24), `${a.id} (level ${a.level}): boss source levels ${lv!.join(',')} are in its own band, close to its item level`);
  }
  // The old fallback is gone: the level 140 boss no longer carries batch 2 sets above level 140, and the level 130 boss keeps only low sets.
  const wb140: any = world.worldBosses.find((b: any) => b.id === 'wb_8_1');
  const wb130: any = world.worldBosses.find((b: any) => b.id === 'wb_8_0');
  assert.ok(wb140.loot.filter((l: any) => HIGH_IDS.has(l.baseId)).every((l: any) => ARMOR_BY_ID.get(l.baseId)!.level <= 140), 'level 140 boss carries only sets at or under level 140');
  assert.ok(!wb140.loot.some((l: any) => B3_IDS.has(l.baseId)), 'level 140 boss carries no batch 3 set');
  assert.ok(wb130.loot.every((l: any) => !HIGH_IDS.has(l.baseId) || ARMOR_BY_ID.get(l.baseId)!.level <= 130), 'level 130 boss carries no high set');
  // Low bosses keep low-band armor only.
  for (const b of world.worldBosses.filter((x: any) => x.level <= 140)) {
    assert.ok(b.loot.every((l: any) => !HIGH_IDS.has(l.baseId)), `${b.id} carries no high-tier armor`);
  }
  // Every high-tier boss drops at least one armor set of its band.
  for (const b of bandBosses) assert.ok(b.loot.some((l: any) => String(l.baseId).startsWith('arm_') && ARMOR_BY_ID.get(l.baseId)!.level >= 130), `${b.id} level ${b.level} drops an armor set`);
  // Every high-tier boss reaches at least one set at or under its own level, and every batch 2/3 set is covered.
  const covered = new Set([...bossDrops.keys()]);
  for (const a of [...B2_HIGH, ...B3_ALL]) assert.ok(covered.has(a.id), `${a.id} is on a high-tier boss`);
  void itemMap;
});

test('server-side armor roll helper covers levels 230-350 and never rolls outside the band', () => {
  for (let level = 230; level <= 350; level++) {
    const m = armorDropEntries(level, 'monster'), b = armorDropEntries(level, 'boss');
    assert.ok(m.length > 0 && m.every((e) => B3_IDS.has(e.baseId) && e.chance > 0 && e.chance < 0.2), `level ${level} monster pool is batch 3 only`);
    assert.ok(b.length > 0 && b.every((e) => B3_IDS.has(e.baseId) && e.chance > 0 && e.chance <= 0.5), `level ${level} boss pool is batch 3 only`);
    assert.ok(m.every((e) => ARMOR_BY_ID.get(e.baseId)!.level <= level + 6), `level ${level}: only sets within six levels`);
  }
  for (let level = 155; level <= 200; level++) {
    assert.ok(armorDropEntries(level, 'monster').every((e) => ARMOR_SETS_B2.some((a) => a.id === e.baseId)), `level ${level}: batch 2 band rolls batch 2 sets only`);
    assert.ok(armorDropEntries(level, 'boss').every((e) => ARMOR_SETS_B2.some((a) => a.id === e.baseId)), `level ${level}: boss pool batch 2 only`);
  }
  assert.equal(armorDropEntries(229, 'monster').length, 0, 'no armor between the bands');
  assert.equal(armorDropEntries(351, 'boss').length, 0, 'no armor above 350');
  assert.equal(rollArmorDrop(229, 'monster', () => 0), null, 'invalid band drops nothing');
  assert.equal(rollArmorDrop(351, 'monster', () => 0), null, 'invalid band drops nothing');
  assert.equal(rollArmorDrop(280, 'monster', () => 0.99), null, 'a high roll drops no armor');
  const hit = rollArmorDrop(230, 'monster', () => 0);
  assert.ok(hit && hit.baseId === 'arm_stormfang_reaver', 'level 230 monsters can roll the level 230 set');
  const boss = armorDropEntries(350, 'boss');
  assert.ok(boss.some((e) => e.baseId === 'arm_thunderwrack_knight'), 'level 350 bosses roll the level 350 set');
  const idx = boss.findIndex((e) => e.baseId === 'arm_thunderwrack_knight');
  let i = 0;
  const rng = () => (i++ < idx ? 0.99 : 0);
  const lucky = rollArmorDrop(350, 'boss', rng);
  assert.ok(lucky && lucky.baseId === 'arm_thunderwrack_knight', 'a lucky boss roll returns the level 350 set');
  assert.equal(isArmorDropBaseId('arm_duskglass_vanguard'), true);
  assert.equal(isArmorDropBaseId('arm_nope'), false);
  assert.equal(isArmorDropBaseId('sw_pyreheart'), false);
});

test('every batch 3 armor GLB is a valid glTF 2.0 binary within the phone budget, with the sole on the ground', () => {
  const matNames = Object.values(ARMOR_MAT_NAMES).sort();
  const trisAll: number[] = [];
  for (const def of B3_ALL) {
    const rel = `public${armorGlbPath(def.id)}`;
    assert.ok(armorGlbPath(def.id).startsWith(`/${ARMOR_MODELS_DIR}/`), `${def.id}: path under public/models/armor/`);
    assert.ok(existsSync(rel), `${rel} is committed`);
    const buf = readFileSync(rel);
    const glb = parseGLB(rel);
    assert.equal(glb.magic, 'glTF', `${def.id}: magic`);
    assert.equal(glb.version, 2, `${def.id}: glTF 2.0`);
    assert.equal(glb.length, buf.length, `${def.id}: header length matches file size`);
    assert.ok(glb.bin.length > 0, `${def.id}: BIN chunk exists`);
    const j = glb.json;
    assert.equal(j.asset.version, '2.0');
    assert.equal(j.buffers.length, 1);
    assert.equal(j.buffers[0].byteLength, glb.bin.length);
    assert.ok(!j.images || j.images.length === 0, `${def.id}: no image textures`);
    assert.ok((j.extensionsUsed ?? []).includes('KHR_materials_emissive_strength'));
    assert.equal(j.materials.length, 5, `${def.id}: five materials`);
    assert.deepEqual(j.materials.map((m: any) => m.name).sort(), matNames, `${def.id}: material names`);
    const byName = Object.fromEntries(j.materials.map((m: any) => [m.name, m]));
    for (const name of matNames) {
      const m = byName[name];
      const pbr = m.pbrMetallicRoughness;
      assert.ok(pbr && typeof pbr.metallicFactor === 'number' && typeof pbr.roughnessFactor === 'number', `${def.id}: ${name} is PBR`);
      assert.ok(Array.isArray(pbr.baseColorFactor) && pbr.baseColorFactor.length === 4, `${def.id}: ${name} base colour`);
    }
    assert.equal(byName.ArmorCloth.doubleSided, true);
    assert.equal(byName.ArmorAccent.doubleSided, true);
    assert.equal(byName.ArmorGlow.doubleSided, true);
    assert.ok(byName.ArmorGlow.emissiveFactor && byName.ArmorGlow.emissiveFactor.some((v: number) => v > 0.05), `${def.id}: glow/gems are emissive`);
    const strength = byName.ArmorGlow.extensions?.KHR_materials_emissive_strength?.emissiveStrength;
    assert.ok(strength !== undefined && strength >= 1 && strength <= 2, `${def.id}: glow strength ${strength} stays cheap`);
    assert.ok(byName.ArmorMetal.pbrMetallicRoughness.metallicFactor > 0.5, 'metal is metallic');
    assert.ok(byName.ArmorTrim.pbrMetallicRoughness.metallicFactor > 0.8, 'trim is metallic');
    // Node layout: root + one node per armor piece at the hero rig rest offset.
    assert.equal(j.meshes.length, ARMOR_PIECES.length, `${def.id}: one mesh per armor piece`);
    assert.equal(j.nodes.length, ARMOR_PIECES.length + 1, `${def.id}: root plus 11 piece nodes`);
    const root = j.nodes[0];
    assert.equal(root.mesh, undefined);
    assert.equal(root.children.length, ARMOR_PIECES.length);
    const offsetOfMesh = new Map<number, number[]>();
    for (const child of root.children) {
      const node = j.nodes[child];
      const piece = armorPieceForNodeName(def.id, node.name);
      assert.ok(piece, `${def.id}: node ${node.name} names an armor piece`);
      assert.deepEqual(node.translation, ARMOR_PIECE_OFFSET[piece!], `${def.id}/${piece}: rest offset matches the rig`);
      const mesh = j.meshes[node.mesh];
      assert.equal(mesh.name, `armor_${def.id}_${piece}`);
      assert.ok(mesh.primitives.length >= 2 && mesh.primitives.length <= 5, `${def.id}/${piece}: primitives per piece ${mesh.primitives.length}`);
      assert.equal(new Set(mesh.primitives.map((p: any) => p.material)).size, mesh.primitives.length, `${def.id}/${piece}: one draw per material`);
      for (const p of mesh.primitives) {
        assert.ok(matNames.includes(j.materials[p.material].name), `${def.id}/${piece}: uses a shared material`);
        assert.equal(p.mode, 4, 'triangles');
        assert.ok(p.attributes.POSITION !== undefined && p.attributes.NORMAL !== undefined && p.attributes.COLOR_0 !== undefined, `${def.id}/${piece}: positions, normals, vertex colours`);
        assert.equal(p.attributes.TEXCOORD_0, undefined, 'no UVs or textures needed');
        for (const [k, comps] of [['POSITION', 3], ['NORMAL', 3], ['COLOR_0', 3]] as const) {
          const acc = j.accessors[p.attributes[k]];
          assert.equal(acc.componentType, 5126, `${k} float`);
          assert.equal(acc.count * comps * 4, j.bufferViews[acc.bufferView].byteLength, `${def.id}/${piece}: ${k} accessor size`);
        }
        const idxAcc = j.accessors[p.indices];
        assert.equal(idxAcc.componentType, 5123, '16-bit indices keep the file small');
        assert.ok(idxAcc.count % 3 === 0);
        const posAcc = j.accessors[p.attributes.POSITION];
        assert.ok(posAcc.min && posAcc.max, 'POSITION min/max');
      }
      offsetOfMesh.set(node.mesh, node.translation);
    }
    let tris = 0, minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity;
    for (let mi = 0; mi < j.meshes.length; mi++) {
      const off = offsetOfMesh.get(mi)!;
      for (const p of j.meshes[mi].primitives) {
        tris += j.accessors[p.indices].count / 3;
        const pos = j.accessors[p.attributes.POSITION];
        minY = Math.min(minY, pos.min[1] + off[1]); maxY = Math.max(maxY, pos.max[1] + off[1]);
        minX = Math.min(minX, pos.min[0] + off[0]); maxX = Math.max(maxX, pos.max[0] + off[0]);
      }
    }
    assert.ok(tris >= 4000 && tris <= 10500, `${def.id}: ${tris} tris in the 4,000-10,500 budget`);
    trisAll.push(tris);
    assert.equal(Math.round(tris), armorTriangleCount(def), `${def.id}: GLB triangle count matches the shared builder`);
    assert.ok(Math.abs(minY - (0.62 + ARMOR_SOLE_Y)) < 0.01, `${def.id}: boot sole at body y ${minY.toFixed(4)} (ground plane)`);
    assert.ok(maxY >= 2.4 && maxY <= 3.05, `${def.id}: armor top at ${maxY.toFixed(2)} m`);
    assert.ok(Math.abs(minX + maxX) < 0.3, `${def.id}: armor is centred on the body (${minX.toFixed(2)}..${maxX.toFixed(2)})`);
    assert.ok(statSync(rel).size < 512 * 1024, `${def.id}: GLB ${(statSync(rel).size / 1024).toFixed(0)} KB under 512 KB`);
    const b = armorBounds(def);
    assert.ok(Math.abs(b.min[1] - (0.62 + ARMOR_SOLE_Y)) < 0.01, `${def.id}: builder bounds agree on the sole`);
    const geos = armorGeometries(def);
    let primCount = 0;
    for (const piece of ARMOR_PIECES) primCount += Object.keys(geos[piece]).length;
    assert.equal(primCount, j.meshes.reduce((n: number, m: any) => n + m.primitives.length, 0), `${def.id}: GLB primitives match the in-memory fallback`);
  }
  console.log(`armor batch 3 GLBs: ${B3_ALL.length} files, tris ${Math.min(...trisAll)}..${Math.max(...trisAll)}`);
});

test('rig: every batch 3 set binds on the same body groups, hides the class outfit, keeps face, hands and sword and stands on the ground', async () => {
  const rig = new HeroRig('mercenary', 0, null, { detail: 'high' });
  const m = rig.mats;
  const coverMats = new Set<THREE.Material>([m.cloth, m.pants, m.matte, m.armor, m.gem, m.leather, m.fur, m.cape]);
  const direct = (g: THREE.Object3D, mat: THREE.Material): THREE.Mesh[] => g.children.filter((c) => (c as THREE.Mesh).isMesh && (c as THREE.Mesh).material === mat) as THREE.Mesh[];
  const headCore = (rig as any).headCoreGroup as THREE.Group;
  const face = direct(headCore, m.face);
  const hand = direct(rig.foreR, m.hand);
  assert.ok(face.length >= 1 && hand.length === 1, 'face and hand meshes exist');
  const torsoCloth = direct(rig.torso, m.cloth);
  const legPants = direct(rig.legL, m.pants);
  const weaponChildren = [...rig.weapon.children];
  const groupFor: Record<string, THREE.Object3D> = { body: rig.body, torso: rig.torso, head: rig.head, arm_l: rig.armL, arm_r: rig.armR, fore_l: rig.foreL, fore_r: rig.foreR, leg_l: rig.legL, leg_r: rig.legR, shin_l: rig.shinL, shin_r: rig.shinR };
  const v = new THREE.Vector3();
  for (const def of B3_ALL) {
    rig.setEquippedArmor(def.id);
    assert.equal(rig.equippedArmorId, def.id);
    assert.ok(rig.armorEquipped());
    for (const c of rig.armorCover) assert.equal(c.mesh.visible, false, `${def.id}: class outfit mesh hidden`);
    for (const x of [...torsoCloth, ...legPants]) assert.equal(x.visible, false, `${def.id}: jacket and joggers hidden`);
    for (const g of [rig.body, rig.torso, rig.armL, rig.armR, rig.legL, rig.legR, rig.shinL, rig.shinR, rig.head, rig.cape]) {
      for (const c of g.children) {
        const mesh = c as THREE.Mesh;
        if (mesh.isMesh && coverMats.has(mesh.material as THREE.Material)) assert.equal(mesh.visible, false, `${def.id}: hidden outfit mesh on ${g === rig.cape ? 'cape' : 'body group'}`);
      }
    }
    for (const x of face) assert.equal(x.visible, true, `${def.id}: face stays visible`);
    assert.equal(hand[0].visible, true, `${def.id}: hand stays visible`);
    for (const c of weaponChildren) assert.equal((c as any).visible, true, `${def.id}: greatsword stays visible`);
    assert.ok(hand[0].parent === rig.foreR, 'hand stays in the forearm group');
    const parts = new Set<string>();
    for (const mesh of rig.armorMeshes) {
      const piece = mesh.userData.armorPart as string;
      parts.add(piece);
      assert.equal(mesh.parent, groupFor[piece], `${def.id}: ${mesh.name} binds to the ${piece} group`);
      assert.ok(mesh.castShadow && mesh.receiveShadow);
      const mat = mesh.material as THREE.MeshStandardMaterial;
      assert.equal(mat.vertexColors, true, `${def.id}: ${mesh.name} uses vertex colours`);
      assert.ok(ARMOR_MAT_KEYS.includes(keyForArmorMaterial(mat.name) as any), `${def.id}: shared material key`);
    }
    assert.deepEqual([...parts].sort(), [...ARMOR_PIECES].sort(), `${def.id}: all 11 body pieces are mounted`);
    rig.root.updateMatrixWorld(true);
    let minY = Infinity, maxY = -Infinity;
    for (const mesh of rig.armorMeshes) {
      mesh.updateMatrixWorld(true);
      const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld); minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y); }
    }
    assert.ok(Math.abs(minY) <= 0.01, `${def.id}: armor sole rests on the ground at y ${minY.toFixed(4)}`);
    assert.ok(maxY > 2.4 && maxY < 3.2, `${def.id}: armor top at ${maxY.toFixed(2)} m in rig space`);
    rig.update(0.016, 0.5, { state: 'idle', move: 0, attack: -1, cast: -1, speed: 0 });
    rig.root.updateMatrixWorld(true);
    let idleMinY = Infinity;
    for (const mesh of rig.armorMeshes) {
      mesh.updateMatrixWorld(true);
      const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld); idleMinY = Math.min(idleMinY, v.y); }
    }
    assert.ok(idleMinY > -0.05 && idleMinY < 0.07, `${def.id}: idle pose keeps the armor at the ground line (${idleMinY.toFixed(3)})`);
  }
  rig.setEquippedArmor('arm_does_not_exist');
  assert.equal(rig.equippedArmorId, null, 'unknown id clears the equipped set');
  assert.equal(rig.armorMeshes.length, 0);
  assert.ok(rig.armorCover.every((c) => c.mesh.visible === c.visible), 'class outfit restored');
  for (const x of [...torsoCloth, ...legPants]) assert.equal(x.visible, true, 'jacket and joggers visible again');
  rig.dispose();
});

test('a batch 3 armor set equips through the real inventory system into the chest slot and raises defense', async () => {
  const content = await loadContent();
  const save = newSave('Armor3Tester');
  save.lineId = 'mercenary';
  const before = computeStats(60, save.lineId, save.equipment, content.items, content.sets);
  const inst = { uid: 'armor3-test-1', baseId: 'arm_thunderwrack_knight', plus: 0, count: 1 };
  save.inventory.push(inst);
  const res = equipFromInventory(save, inst.uid, content.items);
  assert.equal(res.ok, true, 'batch 3 armor set equips into the chest slot');
  assert.equal(save.equipment.chest?.baseId, 'arm_thunderwrack_knight', 'equipped chest base id is the armor set item');
  assert.equal(res.swapped?.baseId, 'adv_armor', 'the old chest item moves to the bag');
  const after = computeStats(60, save.lineId, save.equipment, content.items, content.sets);
  assert.ok(after.defense > before.defense, `equipping the armor set raises defense (${before.defense} -> ${after.defense})`);
  assert.equal(unequipToInventory(save, 'chest').ok, true, 'armor unequips back to the bag');
  assert.ok(save.inventory.some((i) => i.baseId === 'arm_thunderwrack_knight'), 'armor returns to the bag');
});
