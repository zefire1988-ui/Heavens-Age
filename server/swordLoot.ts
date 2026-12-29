// Server-side sword drop rolls for the sword collection.
// Drop rates live in shared/swordCollection.ts and come straight from the generated monster/boss drop tables,
// so they can be tested and changed on the server without shipping a client-only table.
import {
  SWORD_BY_ID, SWORD_COLLECTION, monsterSwordChance, bossSwordChance,
  swordDropsForMonsterLevel, swordDropsForBossLevel, type SwordRarity
} from '../shared/swordCollection';

export interface SwordDropRoll {
  baseId: string;
  rarity: SwordRarity;
  chance: number;
}

/** All sword drop entries that suit a monster level (levels 1-100); legendaries are boss-only. */
export function swordDropEntries(level: number, source: 'monster' | 'boss'): SwordDropRoll[] {
  const list = source === 'boss' ? swordDropsForBossLevel(level) : swordDropsForMonsterLevel(level).filter((s) => s.rarity !== 'legendary');
  const seen = new Set<string>();
  const out: SwordDropRoll[] = [];
  for (const s of list) {
    if (seen.has(s.id)) continue;
    seen.add(s.id);
    const chance = source === 'boss' ? bossSwordChance(level, s.rarity) : monsterSwordChance(level, s.rarity);
    if (chance > 0) out.push({ baseId: s.id, rarity: s.rarity, chance });
  }
  return out;
}

/**
 * Rolls the sword drop for one kill on the server. Returns at most one sword (the first successful roll).
 * `rand` is injectable so tests (and deterministic replays) can control the roll.
 */
export function rollSwordDrop(level: number, source: 'monster' | 'boss', rand: () => number = Math.random): SwordDropRoll | null {
  if (!Number.isFinite(level) || level < 1) return null;
  const entries = swordDropEntries(Math.floor(level), source);
  for (const e of entries) if (rand() < e.chance) return e;
  return null;
}

/** Server-side check that a claimed sword base id is a real collection sword. */
export function isSwordDropBaseId(baseId: string): boolean {
  return SWORD_BY_ID.has(baseId);
}

export { SWORD_COLLECTION };
