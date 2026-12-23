import test from 'node:test';
import assert from 'node:assert/strict';
import { newSave } from '../src/systems/save';
import { addXp, canRestatNow, restatAttributes, chooseJob, advanceJob, performRebirth, canRebirth } from '../src/systems/progression';
import { computeStats, planUpgrade } from '../shared/formulas';
import {
  LEVEL_CAP, REBIRTH_LEVEL, xpForLevel, xpToNext, levelFromXp, K_SCROLL, V_SCROLL, clampXpForGates,
  gearSuccessChance, accSuccessChance, GEAR_STONES, ACC_STONES, ATTR_POINTS_PER_LEVEL
} from '../shared/constants';
import { PETS, MOUNTS, MOUNT_SPEED_MPH, MOUNT_SPEED_MPS } from '../shared/pets';
import { FASHION_SETS } from '../shared/fashion';

const items = new Map<string, any>([
  ['reg_mercenary_t0_v0_weapon', { id: 'reg_mercenary_t0_v0_weapon', name: 'Test Blade', kind: 'weapon', slot: 'weapon', rarity: 'rare', level: 15, stats: { attack: 40 }, price: 0, stack: false, icon: '⚔', desc: '' }],
  ['acc_amulet_t0_v0', { id: 'acc_amulet_t0_v0', name: 'Test Amulet', kind: 'accessory', slot: 'amulet', rarity: 'rare', level: 10, stats: { attack: 10 }, price: 0, stack: false, icon: '📿', desc: '' }]
]);
const sets = new Map<string, any>();

test('hero name blank until the player types it', () => {
  const s = newSave('');
  assert.equal(s.name, '');
  const named = newSave('  Aria  ');
  assert.equal(named.name, 'Aria');
  assert.equal(named.version, 4);
  assert.equal(named.rebirths, 0);
});

test('level cap is 200 and the XP curve is monotonic', () => {
  assert.equal(LEVEL_CAP, 200);
  assert.equal(xpToNext(LEVEL_CAP), 0);
  assert.ok(xpForLevel(200) > xpForLevel(199));
  assert.equal(levelFromXp(xpForLevel(200)), 200);
  assert.equal(levelFromXp(xpForLevel(200) + 123456), 200);
});

test('XP stops at the level 15 job gate and never overshoots it', () => {
  const save = newSave('Tester');
  addXp(save, xpForLevel(40));
  assert.equal(levelFromXp(save.xp), 15);
  assert.equal(save.xp, xpForLevel(16) - 1);
  assert.equal(chooseJob(save, 'mercenary').ok, true);
  const after = addXp(save, xpForLevel(110) - save.xp);
  assert.ok(after.cappedAtGate);
  assert.equal(levelFromXp(save.xp), 60, 'second gate at 60 waits for advancement');
  const adv1 = advanceJob(save);
  assert.equal(adv1.ok, true);
  assert.equal(adv1.tier, 1);
  addXp(save, xpForLevel(199) - save.xp);
  assert.equal(levelFromXp(save.xp), 150, 'third gate at 150 waits for final job change');
  assert.equal(advanceJob(save).ok, true);
  assert.equal(save.tier, 2);
  addXp(save, 10 ** 15);
  assert.equal(levelFromXp(save.xp), LEVEL_CAP);
  assert.equal(save.xp, xpForLevel(LEVEL_CAP));
});

test('attribute points are 5 per level', () => {
  const save = newSave('Tester');
  addXp(save, xpForLevel(5) - 1);
  assert.equal(levelFromXp(save.xp), 4);
  assert.equal(save.attrPoints, 3 * ATTR_POINTS_PER_LEVEL, 'levels 2, 3 and 4 each grant 5 points');
});

test('restat is allowed only when a Job Change is pending or a Rebirth is available', () => {
  const save = newSave('Tester');
  save.attrs = { might: 10, agi: 2, int: 0, vit: 1, spr: 0 };
  save.attrPoints = 0;
  addXp(save, xpForLevel(14) - 1);
  assert.equal(levelFromXp(save.xp), 13);
  assert.equal(canRestatNow(save).allowed, false, 'normal leveling forbids restat');
  addXp(save, xpForLevel(15) - save.xp);
  assert.equal(levelFromXp(save.xp), 15);
  assert.equal(canRestatNow(save).allowed, true, 'level 15 job choice allows restat');
  save.attrPoints = 0;
  assert.equal(restatAttributes(save), true);
  assert.equal(save.attrPoints, 13);
  assert.deepEqual(save.attrs, { might: 0, agi: 0, int: 0, vit: 0, spr: 0 });
  // After choosing a job, restat is locked again until level 60.
  chooseJob(save, 'magician');
  assert.equal(canRestatNow(save).allowed, false);
  addXp(save, xpForLevel(60) - save.xp);
  assert.equal(levelFromXp(save.xp), 60);
  assert.equal(canRestatNow(save).allowed, true, 'level 60 advancement allows restat');
  advanceJob(save);
  assert.equal(canRestatNow(save).allowed, false);
  addXp(save, xpForLevel(100) - save.xp);
  assert.equal(canRestatNow(save).allowed, true, 'level 100+ rebirth allows restat');
  advanceJob(save);
  addXp(save, xpForLevel(150) - save.xp);
  assert.equal(canRestatNow(save).allowed, true, 'level 150 final change + rebirth allows restat');
});

test('rebirth unlocks at level 100, keeps job and gear, refunds attributes, and grants permanent bonuses', () => {
  const save = newSave('Tester');
  save.lineId = 'mercenary'; save.tier = 2;
  save.equipment.weapon = { uid: 'w1', baseId: 'reg_mercenary_t0_v0_weapon', plus: 3, count: 1 };
  addXp(save, xpForLevel(99));
  assert.equal(levelFromXp(save.xp), 99);
  assert.equal(canRebirth(save), false);
  assert.equal(performRebirth(save).ok, false);
  addXp(save, xpForLevel(100) - save.xp);
  assert.equal(canRebirth(save), true);
  save.attrs = { might: 25, agi: 5, int: 0, vit: 10, spr: 0 }; save.attrPoints = 2;
  const before = computeStats(100, save.lineId, save.equipment, items, sets, save.attrs, save.rebirths);
  const r = performRebirth(save);
  assert.equal(r.ok, true);
  assert.equal(save.rebirths, 1);
  assert.equal(levelFromXp(save.xp), 1);
  assert.equal(save.xp, 0);
  assert.equal(save.lineId, 'mercenary');
  assert.equal(save.tier, 2, 'final job form is kept through rebirth');
  assert.equal(save.equipment.weapon?.plus, 3, 'gear is kept');
  assert.equal(save.attrPoints, 42, 'spent attributes refunded (40 + 2)');
  assert.deepEqual(save.attrs, { might: 0, agi: 0, int: 0, vit: 0, spr: 0 });
  const afterLvl1 = computeStats(1, save.lineId, save.equipment, items, sets, save.attrs, save.rebirths);
  const plainLvl1 = computeStats(1, save.lineId, save.equipment, items, sets, save.attrs, 0);
  assert.ok(Math.abs(afterLvl1.attack / plainLvl1.attack - 1.05) < 0.01, 'rebirth adds +5% attack');
  const plainHp = computeStats(1, save.lineId, save.equipment, items, sets, save.attrs, 0).maxHp;
  assert.ok(afterLvl1.maxHp >= Math.floor(plainHp * 1.04));
  // XP bonus +8% per rebirth.
  const s2 = newSave('Xp'); s2.rebirths = 2; s2.lineId = 'archer'; s2.tier = 2; addXp(s2, 100);
  assert.equal(s2.xp, 116);
});

test('rebirth is repeatable and unlocks at level 100 each time', () => {
  const save = newSave('Tester');
  save.lineId = 'archer'; save.tier = 2;
  save.xp = xpForLevel(100);
  assert.equal(performRebirth(save).ok, true);
  assert.equal(levelFromXp(save.xp), 1);
  // No job gates after all three job changes are done: XP flows straight back up.
  addXp(save, xpForLevel(120));
  assert.equal(save.xp, Math.floor(xpForLevel(120) * 1.08), 'second rebirth keeps the +8% XP bonus');
  assert.ok(levelFromXp(save.xp) >= 120, 'XP flows freely past the cleared job gates');
  assert.equal(performRebirth(save).ok, true);
  assert.equal(save.rebirths, 2);
  assert.equal(REBIRTH_LEVEL, 100);
});

test('upgrade rules: scrolls, tiers, non-breaking failure odds', () => {
  const gear = items.get('reg_mercenary_t0_v0_weapon');
  const acc = items.get('acc_amulet_t0_v0');
  const g3 = planUpgrade(gear, 2, 1);
  assert.equal(g3.scrollCount, 0);
  assert.equal(g3.chance, 100);
  const g4 = planUpgrade(gear, 3, 1);
  assert.equal(g4.scrollId, K_SCROLL);
  assert.equal(g4.scrollCount, 1);
  assert.equal(g4.chance, 90);
  const g5low = planUpgrade(gear, 4, 1);
  assert.equal(g5low.ok, false, 'tier 1 cannot attempt +5');
  const g5 = planUpgrade(gear, 4, 2);
  assert.equal(g5.ok, true);
  assert.equal(g5.chance, 80);
  assert.equal(planUpgrade(gear, 10, 4).ok, false);
  const a1 = planUpgrade(acc, 0, 1);
  assert.equal(a1.scrollId, V_SCROLL);
  assert.equal(a1.max, 20);
  assert.equal(a1.chance, 100);
  assert.equal(planUpgrade(acc, 20, 4).ok, false);
  for (let t = 1; t <= 10; t++) {
    const c = gearSuccessChance(t, 4);
    assert.ok(c >= 30 && c <= 100, `gear chance in range at +${t}`);
    if (t >= 4) assert.ok(c <= 95, `gear chance capped at 95 at +${t}`);
  }
  for (let t = 4; t <= 20; t++) { const c = accSuccessChance(t, 4); assert.ok(c >= 5 && c <= 95); }
  // Scaling: higher stone tier never lowers the chance.
  assert.ok(gearSuccessChance(6, 3) > gearSuccessChance(6, 2));
  assert.ok(accSuccessChance(12, 4) > accSuccessChance(12, 3), 'higher allowed stone tier adds +5% for accessories');
  assert.equal(GEAR_STONES.length, 4); assert.equal(ACC_STONES.length, 4);
  // A failed upgrade leaves the item untouched (the plan is pure; the game only sets plus on success).
  const inst = { uid: 'x', baseId: gear.id, plus: 4, count: 1 };
  planUpgrade(gear, inst.plus, 2);
  assert.equal(inst.plus, 4);
});

test('premium catalog rules: pets $10, mounts $25 at 50 mph, fashion sets $15 with a faint glow', () => {
  assert.equal(PETS.length, 10);
  assert.ok(PETS.every((p) => p.priceUsd === 1000));
  assert.equal(new Set(PETS.map((p) => p.id)).size, 10);
  assert.equal(MOUNTS.length, 5);
  assert.ok(MOUNTS.every((m) => m.priceUsd === 2500 && m.speedMph === 50));
  assert.equal(MOUNT_SPEED_MPH, 50);
  assert.ok(Math.abs(MOUNT_SPEED_MPS * 3.6 - 80.4672) < 0.01);
  assert.equal(FASHION_SETS.length, 6);
  assert.ok(FASHION_SETS.every((f) => f.priceUsd === 1500));
  assert.ok(FASHION_SETS.every((f) => f.glowStrength > 0.2 && f.glowStrength <= 0.45), 'glow is faint and modest');
  assert.equal(new Set(FASHION_SETS.map((f) => f.id)).size, 6);
  assert.equal(new Set(FASHION_SETS.map((f) => f.colors.primary)).size, 6, 'each set has its own palette');
});

test('clampXpForGates leaves post-Rebirth progression untouched when gates are passed', () => {
  assert.equal(clampXpForGates(xpForLevel(120), 'archer', 2), xpForLevel(120));
  assert.equal(levelFromXp(clampXpForGates(xpForLevel(120), 'archer', 2)), 120);
});
