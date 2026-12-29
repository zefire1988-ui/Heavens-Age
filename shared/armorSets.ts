// Armor sets batch 1 (levels 1-100): six full-body armor sets drawn from the six reference pictures.
// Shared by the content generator, the GLB builder, the rig loader and the tests. Each set is one real armor item
// (kind 'armor', slot 'chest') that replaces the skater jacket and leg cloth with the set's full-body GLB look.
// Every entry has its own GLB under public/models/armor/<id>.glb. None of the sets are legendary; the sword
// collection keeps its exactly three legendary weapons.

export type ArmorRarity = 'common' | 'uncommon' | 'rare';
export type ArmorStyle = 'plate' | 'robe' | 'crystal' | 'verdant' | 'forest' | 'radiant';
export type ArmorPiece = 'body' | 'torso' | 'arm_l' | 'arm_r' | 'fore_l' | 'fore_r' | 'leg_l' | 'leg_r' | 'shin_l' | 'shin_r' | 'head';

export interface ArmorDef {
  id: string;
  name: string;
  rarity: ArmorRarity;
  level: number;
  style: ArmorStyle;
  /** Reference picture number in the batch (1-6). */
  picture: number;
  /** Main cloth colour (robes, sleeves, skirts). */
  cloth: number;
  /** Darker cloth shade (panels, underskirt, hood shadow). */
  clothDark: number;
  /** Armor plate metal colour. */
  metal: number;
  /** Ornate metal trim colour (gold, bronze, rose-gold). */
  trim: number;
  /** Bright accent cloth (fur, tabard, trim cloth). */
  accent: number;
  /** Emissive glow colour (wisps, runes, halo). */
  glow: number;
  /** Gem colour (emissive with the glow material). */
  gem: number;
  desc: string;
}

const def = (a: ArmorDef): ArmorDef => a;

export const ARMOR_SETS: readonly ArmorDef[] = [
  def({
    id: 'arm_dawnshepherd', name: 'Dawnshepherd Raiment', rarity: 'common', level: 1, style: 'radiant', picture: 6,
    cloth: 0x3a2f86, clothDark: 0x23205e, metal: 0xe9e6f2, trim: 0xe0b84a, accent: 0xf2f0fa, gem: 0x86b0ff, glow: 0x86b0ff,
    desc: 'A white hood with a blue halo ring, gold light rays across the chest and a long purple-and-blue robe.'
  }),
  def({
    id: 'arm_verdant_pyre', name: 'Verdant Pyre', rarity: 'common', level: 22, style: 'verdant', picture: 4,
    cloth: 0x1f3226, clothDark: 0x15221a, metal: 0x26382b, trim: 0xb89a3a, accent: 0xd8d2b8, gem: 0x59ff6a, glow: 0x66e04a,
    desc: 'A dark green hooded robe with rising green flame shoulders, white fur mantle and a pale rune-lit tabard.'
  }),
  def({
    id: 'arm_starweave', name: 'Starweave Vestment', rarity: 'uncommon', level: 46, style: 'robe', picture: 2,
    cloth: 0x18204a, clothDark: 0x0e1434, metal: 0x222a56, trim: 0xd9a441, accent: 0x6a7cff, gem: 0x4f9cff, glow: 0x5a86ff,
    desc: 'A navy hooded robe-armor with gold chevron trim, blue chest gems and dark starry skirt panels.'
  }),
  def({
    id: 'arm_rimecrystal', name: 'Rimecrystal Carapace', rarity: 'uncommon', level: 58, style: 'crystal', picture: 3,
    cloth: 0x2b3948, clothDark: 0x1d2834, metal: 0x6fd4dc, trim: 0xd9b04a, accent: 0xe8f1f2, gem: 0x9dfcff, glow: 0xaef5ff,
    desc: 'Pale teal ice-crystal plate with a horned crystal helm, crystal pauldrons and gauntlets over a slate waist wrap.'
  }),
  def({
    id: 'arm_violet_aegis', name: 'Violet Aegis', rarity: 'rare', level: 82, style: 'plate', picture: 1,
    cloth: 0x232a66, clothDark: 0x151a42, metal: 0x30388a, trim: 0xd0956e, accent: 0x8a6cff, gem: 0xa45cff, glow: 0x8a7cff,
    desc: 'Deep indigo plate in heavy rose-gold trim with violet gems, a pointed helm crown and blue flame wisps.'
  }),
  def({
    id: 'arm_thornwarden', name: 'Thornwarden Regalia', rarity: 'rare', level: 100, style: 'forest', picture: 5,
    cloth: 0x33261c, clothDark: 0x241a13, metal: 0x4a3524, trim: 0xc09a3a, accent: 0x3d6a2c, gem: 0x5cff66, glow: 0x7dff5a,
    desc: 'A forest guardian set with a glowing antler crown, leaf-and-branch pauldrons, a vine-grown arm and a great green chest gem.'
  })
];

export const ARMOR_BY_ID = new Map<string, ArmorDef>(ARMOR_SETS.map((a) => [a.id, a]));
export const ARMOR_RARITIES: readonly ArmorRarity[] = ['common', 'uncommon', 'rare'];
export const ARMOR_MODELS_DIR = 'models/armor';
export const armorGlbPath = (id: string): string => `/${ARMOR_MODELS_DIR}/${id}.glb`;

export const ARMOR_RARITY_MULT: Record<ArmorRarity, number> = { common: 1.0, uncommon: 1.14, rare: 1.3 };

/** Rarity band for every armor set: common 1-30, uncommon 31-60, rare 61-100. */
export function rarityForArmorLevel(level: number): ArmorRarity {
  if (level <= 30) return 'common';
  if (level <= 60) return 'uncommon';
  return 'rare';
}

/** Defense of an armor set at its item level. Scales linearly with item level and rarity. */
export function armorDefense(level: number, rarity: ArmorRarity): number {
  return Math.round((14 + level * 1.15) * ARMOR_RARITY_MULT[rarity]);
}

export const ARMOR_PRICE_MULT: Record<ArmorRarity, number> = { common: 1.0, uncommon: 1.6, rare: 2.6 };

/** Shop/trade value of an armor set at its item level. */
export function armorPrice(level: number, rarity: ArmorRarity): number {
  return Math.round((120 + level * 42) * ARMOR_PRICE_MULT[rarity]);
}

/** Drop chance for an armor set from a normal monster. Suits the level, stays a rare drop. */
export function monsterArmorChance(level: number, rarity: ArmorRarity): number {
  const base = rarity === 'common' ? 0.032 : rarity === 'uncommon' ? 0.021 : rarity === 'rare' ? 0.012 : 0;
  if (base === 0) return 0;
  return Math.round(base * (0.75 + Math.min(100, Math.max(1, level)) / 200) * 10000) / 10000;
}

/** Drop chance for an armor set from a boss. Always above the monster chance for the same set. */
export function bossArmorChance(level: number, rarity: ArmorRarity): number {
  const base = rarity === 'common' ? 0.32 : rarity === 'uncommon' ? 0.28 : 0.22;
  return Math.round(Math.min(0.5, base * (0.8 + Math.min(150, Math.max(1, level)) / 250)) * 10000) / 10000;
}

/** Armor sets that can drop from a monster of this level: matching rarity band, item level at most level + 6. */
export function armorDropsForMonsterLevel(level: number): ArmorDef[] {
  if (level < 1 || level > 100) return [];
  const band = rarityForArmorLevel(level);
  const list = ARMOR_SETS.filter((a) => a.rarity === band && a.level <= Math.min(100, level + 6));
  return list.length > 0 ? list : ARMOR_SETS.filter((a) => a.rarity === band).slice(0, 1);
}

/** Armor sets that can drop from a boss of this level: matching rarity band plus any lower item-level set. */
export function armorDropsForBossLevel(level: number): ArmorDef[] {
  if (level < 1) return [];
  const capped = Math.min(100, level);
  const band = rarityForArmorLevel(capped);
  const normal = ARMOR_SETS.filter((a) => a.rarity === band && a.level <= capped);
  const pool = normal.length > 0 ? normal : ARMOR_SETS.filter((a) => a.rarity === band);
  // Bosses carry two highest-level sets of the band at or under the boss level.
  const out = pool.slice(-2);
  for (const a of ARMOR_SETS) if (a.rarity !== band && a.level <= capped) out.push(a);
  return [...new Map(out.map((a) => [a.id, a])).values()];
}

/** Server-side style roll: does this kill drop the given armor set? `rand` returns [0, 1). */
export function rollArmorDropChance(level: number, rarity: ArmorRarity, source: 'monster' | 'boss', rand: () => number): boolean {
  const chance = source === 'boss' ? bossArmorChance(level, rarity) : monsterArmorChance(level, rarity);
  return chance > 0 && rand() < chance;
}
