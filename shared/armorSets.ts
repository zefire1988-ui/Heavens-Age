// Armor sets: batch 1 (levels 1-100, six sets) and batch 2 (levels 130-200, fifteen sets), plus the band table for
// batch 3 (levels 230-350). Shared by the content generator, the GLB builder, the rig loader and the tests. Each set
// is one real armor item (kind 'armor', slot 'chest') that replaces the skater jacket and leg cloth with the set's
// full-body GLB look. Every entry has its own GLB under public/models/armor/<id>.glb. None of the sets are legendary;
// the sword collection keeps its exactly three legendary weapons.

export type ArmorRarity = 'common' | 'uncommon' | 'rare';
export type ArmorStyle =
  | 'plate' | 'robe' | 'crystal' | 'verdant' | 'forest' | 'radiant'
  // batch 2 (levels 130-200)
  | 'elderbough' | 'drake' | 'reaper'
  | 'seraph' | 'bastion' | 'crownwarden' | 'nightabbot' | 'vanguard'
  | 'wyrm' | 'oracle' | 'frostwing'
  | 'cinderfang' | 'pyrechaplain' | 'cinderguard' | 'ashenveil';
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

/** Batch 1: six sets from the six reference pictures, levels 1-100. */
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

/** Batch 2: fifteen sets from the four lineup sheets and three single figures, levels 130-200. */
export const ARMOR_SETS_B2: readonly ArmorDef[] = [
  def({
    id: 'arm_elderbough', name: 'Elderbough Sovereign', rarity: 'common', level: 130, style: 'elderbough', picture: 1,
    cloth: 0x1f4a38, clothDark: 0x143024, metal: 0x2e6a48, trim: 0xa8763a, accent: 0xeef2e4, gem: 0x6dffa8, glow: 0x7dffb4,
    desc: 'An emerald forest lord in bronze-bound green plate, with a white-gold antler crown, a long white beard, a white sash and clawed feet.'
  }),
  def({
    id: 'arm_hoarfrost_drake', name: 'Hoarfrost Drakeplate', rarity: 'common', level: 135, style: 'drake', picture: 2,
    cloth: 0xa83a26, clothDark: 0x7a2a1c, metal: 0xeef2f6, trim: 0xd0a046, accent: 0xe6eef4, gem: 0x38d8c8, glow: 0xdfefff,
    desc: 'A white frost drake set: dragon-head helm, white fur mane, gold-trimmed breastplate with teal gems, red scale arms and white flame wisps.'
  }),
  def({
    id: 'arm_gravewake', name: 'Gravewake Reaper', rarity: 'common', level: 140, style: 'reaper', picture: 3,
    cloth: 0x12161f, clothDark: 0x0c0f16, metal: 0x1c2430, trim: 0x8a8f84, accent: 0x0e1118, gem: 0x56ffe0, glow: 0x36f5cf,
    desc: 'Dark blue-black reaper plate with teal gems, a bright teal flame crest across the shoulders, chains on chest and belt and tattered dark cloth.'
  }),
  def({
    id: 'arm_seraph_sentinel', name: 'Seraph Sentinel', rarity: 'common', level: 145, style: 'seraph', picture: 4,
    cloth: 0x2a231b, clothDark: 0x1c1712, metal: 0xe8e0c8, trim: 0xd6a83c, accent: 0xf2ecdc, gem: 0xffd870, glow: 0xfff0c0,
    desc: 'A gold-white plate knight with tall angel-wing pauldrons, a winged brow crown, sun-ray gold trim and a cream tabard.'
  }),
  def({
    id: 'arm_brightwall_bastion', name: 'Brightwall Bastion', rarity: 'common', level: 150, style: 'bastion', picture: 4,
    cloth: 0x2a3a4e, clothDark: 0x1d2a3a, metal: 0x8ea8c4, trim: 0xd2a23e, accent: 0xeaf0f6, gem: 0x3fe2cc, glow: 0x7fe4ff,
    desc: 'Thick blue-white heavy plate with broad round gold-ringed pauldrons, a rune disc on each shoulder and a teal chest gem.'
  }),
  def({
    id: 'arm_crownwarden', name: 'Crownwarden Highplate', rarity: 'uncommon', level: 155, style: 'crownwarden', picture: 4,
    cloth: 0x4e2f86, clothDark: 0x362060, metal: 0xe6dfd0, trim: 0xd8a840, accent: 0xf4eee0, gem: 0x9a7aff, glow: 0xc8a8ff,
    desc: 'White-gold high plate with a tall horned helm, purple cloth skirt panels, a violet crest gem and layered gold-trimmed pauldrons.'
  }),
  def({
    id: 'arm_nightabbot', name: 'Nightabbot Vestment', rarity: 'uncommon', level: 160, style: 'nightabbot', picture: 4,
    cloth: 0x1a1612, clothDark: 0x100d0a, metal: 0x2c2620, trim: 0xc8a040, accent: 0xf0f2ec, gem: 0xffdf8a, glow: 0xffe6a0,
    desc: 'A long black-and-gold robe with an antler crown, a white fur mantle and cuffs, and a gold trim running down the front.'
  }),
  def({
    id: 'arm_eclipse_vanguard', name: 'Eclipse Vanguard', rarity: 'uncommon', level: 165, style: 'vanguard', picture: 4,
    cloth: 0x1c1814, clothDark: 0x12100c, metal: 0x2e2a24, trim: 0xd4aa42, accent: 0x3a3226, gem: 0xffd070, glow: 0xffd070,
    desc: 'Slim black plate in fine gold trim with sharp shoulder blades, a gold-browed crown and small warm wisps.'
  }),
  def({
    id: 'arm_glacier_wyrm', name: 'Glacier Wyrm Carapace', rarity: 'uncommon', level: 170, style: 'wyrm', picture: 5,
    cloth: 0x33261e, clothDark: 0x221a14, metal: 0x3fa8f0, trim: 0xb47a40, accent: 0xdccbb0, gem: 0x8fe8ff, glow: 0x66d4ff,
    desc: 'A blue ice-dragon helm with crystal shoulder spikes, a bright blue chest gem, crystal leg shards and a cream tabard.'
  }),
  def({
    id: 'arm_shard_oracle', name: 'Shard Oracle Aegis', rarity: 'uncommon', level: 175, style: 'oracle', picture: 5,
    cloth: 0x26221f, clothDark: 0x191614, metal: 0x48a2f2, trim: 0xb08a52, accent: 0xd8cfc0, gem: 0x8fe4ff, glow: 0x66d0ff,
    desc: 'Wrapped cloth armor with round crystal orbs on the shoulders, a blue crystal shard skirt and crystal growths on legs and knees.'
  }),
  def({
    id: 'arm_frostwing_vigil', name: 'Frostwing Vigil', rarity: 'rare', level: 180, style: 'frostwing', picture: 5,
    cloth: 0x1e2228, clothDark: 0x14171c, metal: 0x3c4650, trim: 0x4a86c8, accent: 0xcdb898, gem: 0x7fe0ff, glow: 0x4ac8ff,
    desc: 'Dark plate with a bright blue crystal wing pauldron, a crystal-crested helm, tan battle cloth and shard guards on the legs.'
  }),
  def({
    id: 'arm_cinderfang', name: 'Cinderfang Reaver', rarity: 'rare', level: 184, style: 'cinderfang', picture: 6,
    cloth: 0x1a1512, clothDark: 0x110e0b, metal: 0x22201e, trim: 0x5a3a24, accent: 0x2a1c14, gem: 0xff7a2a, glow: 0xff5a1a,
    desc: 'Lean black spiked armor with orange-red flame quills along the shoulders, arms and shins and a burning chest core.'
  }),
  def({
    id: 'arm_pyre_chaplain', name: 'Pyre Chaplain Vestment', rarity: 'rare', level: 188, style: 'pyrechaplain', picture: 6,
    cloth: 0xd8ceba, clothDark: 0xa89e8c, metal: 0x221c18, trim: 0xd0502a, accent: 0x8a7e70, gem: 0xff8030, glow: 0xff5a24,
    desc: 'A white bone robe with a red flame crown, rising shoulder flames, red-orange rune trim on hem and sleeves and a dark breastplate.'
  }),
  def({
    id: 'arm_cinderguard', name: 'Cinderguard Plate', rarity: 'rare', level: 193, style: 'cinderguard', picture: 6,
    cloth: 0x221a16, clothDark: 0x16100d, metal: 0x2a2420, trim: 0xd0a040, accent: 0xd8ceba, gem: 0xff7020, glow: 0xff4a1a,
    desc: 'Dark plate with tall red shoulder flames, a horned helm, dark greaves and a long gold-rimmed pale tabard with red flame edging.'
  }),
  def({
    id: 'arm_ashen_veil', name: 'Ashen Veil Regent', rarity: 'rare', level: 200, style: 'ashenveil', picture: 6,
    cloth: 0x161412, clothDark: 0x0e0d0c, metal: 0xdcd5c6, trim: 0x8a7a5a, accent: 0xece6da, gem: 0xff8a3a, glow: 0xff6a1a,
    desc: 'White-and-black plate with an orange flame chest, a horned black helm, spiked pauldrons and a flame-orange cape.'
  })
];

/** Every armor set from every batch (batch 1 then batch 2). */
export const ALL_ARMOR_SETS: readonly ArmorDef[] = [...ARMOR_SETS, ...ARMOR_SETS_B2];
export const ARMOR_BY_ID = new Map<string, ArmorDef>(ALL_ARMOR_SETS.map((a) => [a.id, a]));
export const ARMOR_RARITIES: readonly ArmorRarity[] = ['common', 'uncommon', 'rare'];
export const ARMOR_MODELS_DIR = 'models/armor';
export const armorGlbPath = (id: string): string => `/${ARMOR_MODELS_DIR}/${id}.glb`;

/** Item level bands per armor batch. Monsters and bosses only drop the sets of their own band. */
export interface ArmorBand { batch: number; min: number; max: number }
export const ARMOR_BANDS: readonly ArmorBand[] = [
  { batch: 1, min: 1, max: 100 },
  { batch: 2, min: 130, max: 200 },
  { batch: 3, min: 230, max: 350 }
];
export function armorBandForLevel(level: number): ArmorBand | null {
  return ARMOR_BANDS.find((b) => level >= b.min && level <= b.max) ?? null;
}

export const ARMOR_RARITY_MULT: Record<ArmorRarity, number> = { common: 1.0, uncommon: 1.14, rare: 1.3 };

/** Rarity band for every armor set: common 1-30 / 130-153, uncommon 31-60 / 154-176, rare 61-100 / 177-200. */
export function rarityForArmorLevel(level: number): ArmorRarity {
  if (level <= 30) return 'common';
  if (level <= 60) return 'uncommon';
  if (level <= 100) return 'rare';
  if (level <= 153) return 'common';
  if (level <= 176) return 'uncommon';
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

/** Armor sets that can drop from a monster of this level: same band and rarity, item level at most level + 6. */
export function armorDropsForMonsterLevel(level: number): ArmorDef[] {
  const band = armorBandForLevel(level);
  if (!band) return [];
  const sets = ALL_ARMOR_SETS.filter((a) => a.level >= band.min && a.level <= band.max);
  const rarity = rarityForArmorLevel(level);
  const list = sets.filter((a) => a.rarity === rarity && a.level <= Math.min(band.max, level + 6));
  return list.length > 0 ? list : sets.filter((a) => a.rarity === rarity).slice(0, 1);
}

/** Armor sets that can drop from a boss of this level: same band, matching rarity plus lower-rarity sets at or under it. */
export function armorDropsForBossLevel(level: number): ArmorDef[] {
  const band = armorBandForLevel(level);
  if (!band) return [];
  const sets = ALL_ARMOR_SETS.filter((a) => a.level >= band.min && a.level <= band.max);
  const capped = level;
  const rarity = rarityForArmorLevel(capped);
  const normal = sets.filter((a) => a.rarity === rarity && a.level <= capped);
  const pool = normal.length > 0 ? normal : sets.filter((a) => a.rarity === rarity);
  // Bosses carry two highest-level sets of the band at or under the boss level.
  const out = pool.slice(-2);
  for (const a of sets) if (a.rarity !== rarity && a.level <= capped) out.push(a);
  return [...new Map(out.map((a) => [a.id, a])).values()];
}

/** Server-side style roll: does this kill drop the given armor set? `rand` returns [0, 1). */
export function rollArmorDropChance(level: number, rarity: ArmorRarity, source: 'monster' | 'boss', rand: () => number): boolean {
  const chance = source === 'boss' ? bossArmorChance(level, rarity) : monsterArmorChance(level, rarity);
  return chance > 0 && rand() < chance;
}
