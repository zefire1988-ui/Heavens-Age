// Shared combat, upgrade and currency formulas. Used by client and server.
import type { ItemBase, ItemInstance, SetDef, Slot, StatBlock } from './types';
import { GEAR_SLOTS, ACC_SLOTS, ALL_SLOTS } from './types';
import {
  GEAR_MAX, ACC_MAX, GEAR_STONES, ACC_STONES, K_SCROLL, V_SCROLL, OMEGA_PER_DIAMOND,
  gearSuccessChance, accSuccessChance, gearUpgradeFee, accUpgradeFee, minGearStoneTier, minAccStoneTier,
  jobLine, LEVEL_CAP, REBIRTH_STAT_BONUS, type AttrBlock
} from './constants';

export const EMPTY_STATS: StatBlock = { attack: 0, defense: 0, crit: 0, haste: 0, range: 0, healing: 0, petPower: 0 };
export const GEAR_SLOTS_LIST: Slot[] = GEAR_SLOTS;
export const ACC_SLOTS_LIST: Slot[] = ACC_SLOTS;
export const ALL_SLOT_LIST: Slot[] = ALL_SLOTS;

export function isAccessorySlot(slot: Slot): boolean {
  return slot === 'amulet' || slot === 'earring' || slot === 'bracelet' || slot === 'ring1' || slot === 'ring2';
}
export function normalizeSlot(base: ItemBase, slot: Slot): Slot {
  if (base.slot === 'ring1' || base.slot === 'ring2') return slot === 'ring2' ? 'ring2' : 'ring1';
  return (base.slot ?? slot) as Slot;
}
export function slotAccepts(base: ItemBase, slot: Slot): boolean {
  if (!base.slot) return false;
  if (base.slot === 'ring1') return slot === 'ring1' || slot === 'ring2';
  return base.slot === slot;
}

export interface DerivedStats {
  maxHp: number; maxMp: number; attack: number; defense: number; crit: number; haste: number;
  range: number; healing: number; petPower: number; setCounts: Record<string, number>;
  gearScore: number; rebirths: number;
}

export function baseStatsForLevel(level: number, lineId: string | null): { hp: number; mp: number; atk: number; def: number } {
  const hp = 240 + level * 46;
  const mp = 110 + level * 14;
  const atk = 18 + level * 5.6;
  const def = 10 + level * 3.0;
  const role = lineId ? jobLine(lineId)?.id : '';
  const mult = role === 'mercenary' ? { atk: 1.08, def: 1.25, hp: 1.18, mp: 0.85 }
    : role === 'magician' ? { atk: 1.22, def: 0.8, hp: 0.88, mp: 1.3 }
    : role === 'archer' ? { atk: 1.15, def: 0.88, hp: 0.94, mp: 1.0 }
    : role === 'priest' ? { atk: 1.0, def: 0.95, hp: 1.0, mp: 1.35 }
    : role === 'summoner' ? { atk: 1.08, def: 0.86, hp: 0.94, mp: 1.25 }
    : { atk: 1.0, def: 1.0, hp: 1.0, mp: 1.0 };
  return { hp: Math.round(hp * mult.hp), mp: Math.round(mp * mult.mp), atk: atk * mult.atk, def: def * mult.def };
}

export function itemStatValue(base: ItemBase, plus: number, slot: Slot, key: keyof StatBlock): number {
  const raw = base.stats[key] ?? 0;
  if (!raw) return 0;
  if (isAccessorySlot(slot)) return raw * (1 + plus * 0.05);
  const scale = key === 'attack' || key === 'defense' ? 1 + plus * 0.07 : 1 + plus * 0.02;
  return raw * scale;
}

export interface EquipContext { lineId: string | null; }

export function computeStats(level: number, lineId: string | null, equipment: Partial<Record<Slot, ItemInstance>>, items: Map<string, ItemBase>, sets: Map<string, SetDef>, attrs?: AttrBlock, rebirths = 0): DerivedStats {
  const base = baseStatsForLevel(level, lineId);
  const at: AttrBlock = attrs ?? { might: 0, agi: 0, int: 0, vit: 0, spr: 0 };
  const rb = Math.max(0, rebirths | 0);
  const rbMul = 1 + REBIRTH_STAT_BONUS * rb;
  const flat: StatBlock = { ...EMPTY_STATS };
  const setCounts: Record<string, number> = {};
  const add = (s: Partial<StatBlock>, baseI: ItemBase, plus: number, slot: Slot) => {
    if (s.attack !== undefined) flat.attack += itemStatValue(baseI, plus, slot, 'attack');
    if (s.defense !== undefined) flat.defense += itemStatValue(baseI, plus, slot, 'defense');
    for (const k of ['crit', 'haste', 'range', 'healing', 'petPower'] as const) {
      if (s[k] !== undefined) flat[k] += itemStatValue(baseI, plus, slot, k);
    }
  };
  let gearScore = 0;
  for (const slot of ALL_SLOTS) {
    const inst = equipment[slot];
    if (!inst) continue;
    const baseI = items.get(inst.baseId);
    if (!baseI) continue;
    add(baseI.stats, baseI, inst.plus, slot);
    gearScore += 10 + baseI.level + inst.plus * 3;
    if (baseI.setId) setCounts[baseI.setId] = (setCounts[baseI.setId] ?? 0) + 1;
  }
  // Set bonuses: percentage style stats are stored as fractions where >0.5 means percent? We use direct additive percentage points for crit/haste/range/healing/petPower, and attack/defense bonuses as fractions of base.
  for (const [setId, count] of Object.entries(setCounts)) {
    const set = sets.get(setId);
    if (!set) continue;
    for (const b of set.bonuses) {
      if (count >= b.count) applySetBonus(b.stats, b.count);
    }
  }
  function applySetBonus(s: Partial<StatBlock>, count: number) {
    const factor = count >= 6 ? 1.5 : count >= 4 ? 1.15 : 1;
    if (s.attack) flat.attack += base.atk * s.attack * factor;
    if (s.defense) flat.defense += base.def * s.defense * factor;
    if (s.crit) flat.crit += s.crit * factor;
    if (s.haste) flat.haste += s.haste * factor;
    if (s.range) flat.range += s.range * factor;
    if (s.healing) flat.healing += s.healing * factor;
    if (s.petPower) flat.petPower += s.petPower * factor;
  }
  // Attribute points and rebirth bonuses.
  flat.attack += base.atk * 0.02 * at.might + base.atk * 0.012 * at.int;
  flat.defense += at.vit * 0.5;
  flat.crit += at.agi * 0.12;
  flat.haste += at.agi * 0.2;
  flat.healing += at.spr * 0.5;
  flat.petPower += at.spr * 0.4;
  return {
    maxHp: Math.round((base.hp + Math.round(flat.defense * 2.2) + at.vit * 14) * rbMul),
    maxMp: Math.round(base.mp + at.int * 4),
    attack: (base.atk + flat.attack) * rbMul,
    defense: (base.def + flat.defense) * rbMul,
    crit: 5 + flat.crit,
    haste: flat.haste,
    range: flat.range,
    healing: flat.healing,
    petPower: flat.petPower,
    setCounts,
    gearScore,
    rebirths: rb
  };
}

export function playerDamage(stats: DerivedStats, pct: number, targetDef: number, level: number, critRoll: number, buffAtk = 0, pet = false): { dmg: number; crit: boolean } {
  const critChance = Math.min(80, stats.crit) / 100;
  const crit = critRoll < critChance;
  const power = stats.attack * (1 + buffAtk) * (pet ? 1 + stats.petPower / 100 : 1);
  const raw = power * pct * (crit ? 1.75 : 1);
  const mitigation = 100 / (100 + targetDef * 6 + level * 1.5);
  return { dmg: Math.max(1, Math.round(raw * mitigation)), crit };
}

export function monsterDamage(atk: number, pct: number, playerDef: number, level: number, roll = 0.9 + Math.random() * 0.2): number {
  const mitigation = 100 / (100 + playerDef * 2.4 + level * 1.2);
  return Math.max(1, Math.round(atk * pct * roll * mitigation));
}

// ---------- Upgrade planning ----------
export interface UpgradePlan {
  ok: boolean;
  reason?: string;
  target: number;
  max: number;
  accessory: boolean;
  stoneId: string;
  stoneTier: number;
  minStoneTier: number;
  scrollId?: string;
  scrollCount: number;
  chance: number;
  fee: bigint;
}

export function planUpgrade(base: ItemBase, currentPlus: number, chosenStoneTier: number): UpgradePlan {
  const slot = base.slot!;
  const accessory = isAccessorySlot(slot);
  const max = accessory ? ACC_MAX : GEAR_MAX;
  const target = currentPlus + 1;
  const tiers = accessory ? ACC_STONES : GEAR_STONES;
  const tier = Math.max(1, Math.min(4, Math.round(chosenStoneTier)));
  const stone = tiers[tier - 1];
  const minTier = accessory ? minAccStoneTier(target) : minGearStoneTier(target);
  if (target > max) {
    return { ok: false, reason: 'Already at maximum upgrade level.', target, max, accessory, stoneId: stone.id, stoneTier: tier, minStoneTier: minTier, scrollCount: 0, chance: 0, fee: 0n };
  }
  const chance = accessory ? accSuccessChance(target, tier) : gearSuccessChance(target, tier);
  const needScroll = accessory || target > 3;
  const scrollId = needScroll ? (accessory ? V_SCROLL : K_SCROLL) : undefined;
  const fee = accessory ? accUpgradeFee(target) : gearUpgradeFee(target);
  return {
    ok: tier >= minTier, reason: tier < minTier ? `Needs a tier ${minTier} stone or higher for +${target}.` : undefined,
    target, max, accessory, stoneId: stone.id, stoneTier: tier, minStoneTier: minTier,
    scrollId, scrollCount: needScroll ? 1 : 0, chance, fee
  };
}

export function formatCoins(v: bigint): string {
  const s = v.toString();
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 === 0) out += ',';
    out += s[i];
  }
  return out;
}

export function diamondsFromCoins(coins: bigint): bigint {
  return coins / OMEGA_PER_DIAMOND;
}
export function coinsFromDiamonds(d: bigint): bigint {
  return d * OMEGA_PER_DIAMOND;
}

export function xpRewardForLevel(level: number): number {
  return Math.round(34 * Math.pow(level, 1.62) + 22 * Math.pow(level, 1.15));
}
export function levelCap(level: number): number {
  return Math.min(LEVEL_CAP, level);
}
export const RARITY_COLORS: Record<string, string> = {
  common: '#c9d2dc', uncommon: '#7ad88a', rare: '#6ab0ff', epic: '#c77aff', legendary: '#ffb84a', celestial: '#fff0a8'
};
export const RARITY_ORDER: Record<string, number> = { common: 0, uncommon: 1, rare: 2, epic: 3, legendary: 4, celestial: 5 };
