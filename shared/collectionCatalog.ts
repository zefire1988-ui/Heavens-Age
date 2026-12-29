// Armory catalog: every armor set and every collection weapon added to the game, plus the hero's own greatsword.
// Pure data (no three.js import), shared by the in-game Armory panel (MENU -> Armory, V) and the tests.
// Armor entries come from ALL_ARMOR_SETS (batch 1, 2, 3a and 3b); weapon entries come from ALL_COLLECTION_WEAPONS
// (34 swords and the grey chopper axe). Each entry maps to the existing GLB under public/models/.
import { ALL_ARMOR_SETS, type ArmorDef } from './armorSets';
import { ALL_COLLECTION_WEAPONS, type SwordDef } from './swordCollection';

export type CollectionGroup = 'armor' | 'weapon';

export interface CollectionEntry {
  /** Stable id for the list and the selected entry: 'armor:<setId>', 'weapon:<itemId>' or 'hero_sword'. */
  key: string;
  group: CollectionGroup;
  /** Armor set id, weapon item id, or 'sword_hero' for the hero's own greatsword. */
  id: string;
  name: string;
  level: number;
  rarity: string;
  /** True for the hero's own greatsword (it is worn as the default weapon, not equipped by item id). */
  heroSword?: boolean;
  desc: string;
}

/** The hero's own greatsword (public/models/sword_hero.glb, 'Tidewing') shown last in the weapons group. */
export const HERO_SWORD_ENTRY: CollectionEntry = {
  key: 'hero_sword', group: 'weapon', id: 'sword_hero', name: 'Tidewing', level: 1, rarity: 'common', heroSword: true,
  desc: "The hero's own greatsword: a faceted steel blade with warm gold wings and a teal heart gem."
};

const armorEntry = (a: ArmorDef): CollectionEntry => ({
  key: `armor:${a.id}`, group: 'armor', id: a.id, name: a.name, level: a.level, rarity: a.rarity, desc: a.desc
});
const weaponEntry = (s: SwordDef): CollectionEntry => ({
  key: `weapon:${s.id}`, group: 'weapon', id: s.id, name: s.name, level: s.level, rarity: s.rarity, desc: s.desc
});

/** Every entry in display order: all armor sets (39), then all collection weapons (35) and the hero greatsword (1). */
export const COLLECTION_ENTRIES: readonly CollectionEntry[] = [
  ...ALL_ARMOR_SETS.map(armorEntry),
  ...ALL_COLLECTION_WEAPONS.map(weaponEntry),
  HERO_SWORD_ENTRY
];

export function collectionEntry(key: string): CollectionEntry | null {
  return COLLECTION_ENTRIES.find((e) => e.key === key) ?? null;
}
