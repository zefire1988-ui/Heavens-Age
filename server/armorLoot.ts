// Server-side armor drop rolls for armor batch 1.
// Drop rates live in shared/armorSets.ts and come straight from the generated monster/boss drop tables,
// so they can be tested and changed on the server without shipping a client-only table.
import {
  ARMOR_BY_ID, ARMOR_SETS, monsterArmorChance, bossArmorChance,
  armorDropsForMonsterLevel, armorDropsForBossLevel, type ArmorRarity
} from '../shared/armorSets';

export interface ArmorDropRoll {
  baseId: string;
  rarity: ArmorRarity;
  chance: number;
}

/** All armor drop entries that suit a monster or boss level (levels 1-100). */
export function armorDropEntries(level: number, source: 'monster' | 'boss'): ArmorDropRoll[] {
  const list = source === 'boss' ? armorDropsForBossLevel(level) : armorDropsForMonsterLevel(level);
  const seen = new Set<string>();
  const out: ArmorDropRoll[] = [];
  for (const a of list) {
    if (seen.has(a.id)) continue;
    seen.add(a.id);
    const chance = source === 'boss' ? bossArmorChance(level, a.rarity) : monsterArmorChance(level, a.rarity);
    if (chance > 0) out.push({ baseId: a.id, rarity: a.rarity, chance });
  }
  return out;
}

/** Rolls the armor drop for one kill on the server. Returns at most one armor set (the first successful roll). */
export function rollArmorDrop(level: number, source: 'monster' | 'boss', rand: () => number = Math.random): ArmorDropRoll | null {
  if (!Number.isFinite(level) || level < 1) return null;
  const entries = armorDropEntries(Math.floor(level), source);
  for (const e of entries) if (rand() < e.chance) return e;
  return null;
}

/** Server-side check that a claimed armor base id is a real armor set. */
export function isArmorDropBaseId(baseId: string): boolean {
  return ARMOR_BY_ID.has(baseId);
}

export { ARMOR_SETS };
