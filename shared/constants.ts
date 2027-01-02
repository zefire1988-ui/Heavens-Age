import type { ContinentDef, JobLineDef, SkillDef } from './types-extra';
export type { ContinentDef, SkillDef };

export const GAME_TITLE = 'Heavens Age';
export const SAVE_VERSION = 4;
export const LEVEL_CAP = 200;
export const JOB_LEVELS = [15, 60, 150] as const;
export const REBIRTH_LEVEL = 100;
export const REBIRTH_STAT_BONUS = 0.05;
export const REBIRTH_XP_BONUS = 0.08;
export const ATTR_POINTS_PER_LEVEL = 5;
export const OMEGA_PER_DIAMOND = 100_000_000n;
export const CRYSTAL_DIAMOND = 'crystal_diamond';
// Rare drop rules: base rare chance is 10%; Scroll of Item Amp adds +10% for 1 hour, never stacks.
export const RARE_DROP_BASE = 0.10;
export const RARE_DROP_AMP = 0.10;
export const ITEM_AMP_MS = 60 * 60 * 1000;
export const ITEM_AMP_ITEM = 'scroll_item_amp';
export const ITEM_AMP_PRICE_USD = 200;
export const INVENTORY_SIZE = 100;
export const BANK_SIZE = 120;
// New player gifts: one random pickup pet and one random fashion set, borrowed for 7 days.
export const TRIAL_DAYS = 7;
export const TRIAL_MS = TRIAL_DAYS * 24 * 60 * 60 * 1000;
export const TRIAL_RENEW_PRICE = { pet: 2_500_000n, fashion: 5_000_000n } as const;
// The citadel's stone and scroll merchant sells these wares (tier 1-4 stones, scrolls, keys and potions).
export const STONE_SHOP_IDS = [
  'stone_eq_1', 'stone_eq_2', 'stone_eq_3', 'stone_eq_4', 'stone_acc_1', 'stone_acc_2', 'stone_acc_3', 'stone_acc_4',
  'scroll_k', 'scroll_v', 'dungeon_key', 'potion_health', 'potion_mana', 'elixir_hero'
];
export const MAILBOX_LIMIT = 40;

// Graphics tiers. low / medium / high are the three tiers picked from the device on load (?perf=low|medium|high forces
// one); ultra stays as an opt-in desktop preset. Post chain: cheap = cheap bloom + grade, bloom = bloom + grade +
// far depth blur, full = bloom + far depth blur + camera motion blur + grade.
export const QUALITY_PRESETS = {
  low: {
    hero: 'low' as 'low' | 'medium' | 'high', pixelRatio: 0.75, viewChunks: 2, bloom: true, shadows: false, weather: 100, sceneryRadius: 2, shadowSize: 1024,
    post: 'cheap' as 'cheap' | 'bloom' | 'full', bloomMode: 'cheap' as 'cheap' | 'normal', dof: false, farDof: false, motionBlur: false,
    godRays: false, godRayCount: 0, reflections: false, reflectionScale: 0, volumetricFog: false, mistCount: 6, motes: 0, birds: false,
    clothWind: true, wind: 0.6, wetStone: false, windowShafts: false, msaa: false, mountains: 1, particles: 0.45, cutIns: false
  },
  medium: {
    hero: 'medium' as 'low' | 'medium' | 'high', pixelRatio: 1.0, viewChunks: 3, bloom: true, shadows: true, weather: 200, sceneryRadius: 3, shadowSize: 1024,
    post: 'bloom' as 'cheap' | 'bloom' | 'full', bloomMode: 'normal' as 'cheap' | 'normal', dof: false, farDof: true, motionBlur: false,
    godRays: true, godRayCount: 3, reflections: false, reflectionScale: 0, volumetricFog: true, mistCount: 11, motes: 60, birds: true,
    clothWind: true, wind: 1, wetStone: true, windowShafts: true, msaa: true, mountains: 2, particles: 0.7, cutIns: true
  },
  high: {
    hero: 'high' as 'low' | 'medium' | 'high', pixelRatio: 1.35, viewChunks: 4, bloom: true, shadows: true, weather: 340, sceneryRadius: 4, shadowSize: 2048,
    post: 'full' as 'cheap' | 'bloom' | 'full', bloomMode: 'normal' as 'cheap' | 'normal', dof: true, farDof: true, motionBlur: true,
    godRays: true, godRayCount: 5, reflections: true, reflectionScale: 0.5, volumetricFog: true, mistCount: 18, motes: 140, birds: true,
    clothWind: true, wind: 1, wetStone: true, windowShafts: true, msaa: true, mountains: 3, particles: 1, cutIns: true
  },
  ultra: {
    hero: 'high' as 'low' | 'medium' | 'high', pixelRatio: 2.0, viewChunks: 5, bloom: true, shadows: true, weather: 480, sceneryRadius: 5, shadowSize: 4096,
    post: 'full' as 'cheap' | 'bloom' | 'full', bloomMode: 'normal' as 'cheap' | 'normal', dof: true, farDof: true, motionBlur: true,
    godRays: true, godRayCount: 5, reflections: true, reflectionScale: 0.75, volumetricFog: true, mistCount: 24, motes: 200, birds: true,
    clothWind: true, wind: 1, wetStone: true, windowShafts: true, msaa: true, mountains: 3, particles: 1.35, cutIns: true
  }
} as const;

export type QualityName = keyof typeof QUALITY_PRESETS;
/** The three tiers picked from the device on load. */
export type QualityTier = 'low' | 'medium' | 'high';
export const QUALITY_TIERS: readonly QualityTier[] = ['low', 'medium', 'high'];

// XP curve: xpToNext = 100 * level^1.6 + 50 * level. Total XP to reach level L.
export const XP_TO_NEXT: number[] = new Array(LEVEL_CAP + 1).fill(0);
export const XP_TOTAL: number[] = new Array(LEVEL_CAP + 1).fill(0);
for (let lvl = 1; lvl < LEVEL_CAP; lvl++) {
  XP_TO_NEXT[lvl] = Math.round(100 * Math.pow(lvl, 1.6) + 50 * lvl);
  XP_TOTAL[lvl + 1] = XP_TOTAL[lvl] + XP_TO_NEXT[lvl];
}
// XP_TOTAL[L] = total XP needed at the start of level L.
export function xpForLevel(level: number): number {
  if (level <= 1) return 0;
  return XP_TOTAL[Math.min(level, LEVEL_CAP)];
}
export function xpToNext(level: number): number {
  if (level >= LEVEL_CAP) return 0;
  return XP_TO_NEXT[Math.max(1, level)];
}
export function levelFromXp(xp: number): number {
  let lo = 1, hi = LEVEL_CAP;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (xpForLevel(mid) <= xp) lo = mid; else hi = mid - 1;
  }
  return lo;
}
export function isGateLevel(level: number): boolean {
  return level === 15 || level === 60 || level === 150;
}
// A job change gate only blocks XP while that change is still pending.
export function jobGateFor(level: number, lineId: string | null, tier: number): 'choose' | 'advance1' | 'advance2' | null {
  if (level >= 15 && !lineId) return 'choose';
  if (level >= 60 && lineId && tier < 1) return 'advance1';
  if (level >= 150 && lineId && tier < 2) return 'advance2';
  return null;
}
// XP stops one point short of the next level at the first pending job gate (level 15, 60 or 150).
// This also works when a single large reward would overshoot several levels.
export function clampXpForGates(xp: number, lineId: string | null, tier: number): number {
  if (xp >= xpForLevel(LEVEL_CAP)) return xpForLevel(LEVEL_CAP);
  if (!lineId) return Math.min(xp, xpForLevel(16) - 1);
  if (tier < 1) return Math.min(xp, xpForLevel(61) - 1);
  if (tier < 2) return Math.min(xp, xpForLevel(151) - 1);
  return xp;
}
export interface AttrBlock { might: number; agi: number; int: number; vit: number; spr: number; }
export const EMPTY_ATTRS: AttrBlock = { might: 0, agi: 0, int: 0, vit: 0, spr: 0 };
export const ATTR_INFO: { key: keyof AttrBlock; name: string; desc: string; icon: string }[] = [
  { key: 'might', name: 'Might', icon: '⚔', desc: '+2% attack per point' },
  { key: 'agi', name: 'Agility', icon: '🏹', desc: '+0.12% crit and +0.2% attack speed per point' },
  { key: 'int', name: 'Intellect', icon: '🔮', desc: '+1.2% attack and +4 max mana per point' },
  { key: 'vit', name: 'Vitality', icon: '❤', desc: '+14 max health and +0.5 defense per point' },
  { key: 'spr', name: 'Spirit', icon: '✨', desc: '+0.5% healing and +0.4% pet power per point' }
];

// ---------- Upgrade rules ----------
export interface StoneTier { tier: number; id: string; name: string; price: number; color: number; }
export const GEAR_STONES: StoneTier[] = [
  { tier: 1, id: 'stone_eq_1', name: 'Chipped Upgrade Stone', price: 300, color: 0xb8c2cc },
  { tier: 2, id: 'stone_eq_2', name: 'Tempered Upgrade Stone', price: 1800, color: 0x6ab0ff },
  { tier: 3, id: 'stone_eq_3', name: 'Runed Upgrade Stone', price: 9000, color: 0xc77aff },
  { tier: 4, id: 'stone_eq_4', name: 'Celestial Upgrade Stone', price: 42000, color: 0xffd75a }
];
export const ACC_STONES: StoneTier[] = [
  { tier: 1, id: 'stone_acc_1', name: 'Clouded Upgrade Stone', price: 500, color: 0xc8b8a8 },
  { tier: 2, id: 'stone_acc_2', name: 'Polished Upgrade Stone', price: 3200, color: 0x7ad8c8 },
  { tier: 3, id: 'stone_acc_3', name: 'Astral Upgrade Stone', price: 16000, color: 0x9a8aff },
  { tier: 4, id: 'stone_acc_4', name: 'Eternal Upgrade Stone', price: 70000, color: 0xff9ad8 }
];
export const K_SCROLL = 'scroll_k';
export const V_SCROLL = 'scroll_v';
export const GEAR_MAX = 10;
export const ACC_MAX = 20;

export function minGearStoneTier(target: number): number {
  if (target <= 3) return 1;
  if (target <= 6) return 2;
  if (target <= 8) return 3;
  return 4;
}
export function minAccStoneTier(target: number): number {
  if (target <= 5) return 1;
  if (target <= 10) return 2;
  if (target <= 15) return 3;
  return 4;
}
export function gearSuccessChance(target: number, stoneTier: number): number {
  const base = target <= 3 ? 100 : target === 4 ? 90 : target === 5 ? 80 : target === 6 ? 70 : target === 7 ? 60 : target === 8 ? 50 : target === 9 ? 40 : 30;
  if (target <= 3) return 100;
  return Math.min(95, base + Math.max(0, stoneTier - minGearStoneTier(target)) * 10);
}
export function accSuccessChance(target: number, stoneTier: number): number {
  if (target <= 3) return 100;
  const base = 95 - (target - 4) * 5;
  return Math.min(95, Math.max(5, base + Math.max(0, stoneTier - minAccStoneTier(target)) * 5));
}
export function gearUpgradeFee(target: number): bigint {
  return BigInt(Math.round(2500 * Math.pow(target, 1.9)));
}
export function accUpgradeFee(target: number): bigint {
  return BigInt(Math.round(4000 * Math.pow(target, 1.85)));
}

// ---------- Job data ----------
export const JOB_LINES: JobLineDef[] = [
  {
    id: 'mercenary', name: 'Mercenary', role: 'Greatsword and shield bruiser', weapon: 'greatsword',
    colors: { primary: 0xffc23a, trim: 0x8a5a22, dark: 0x4a3118, cloth: 0x1b2c4e, gem: 0xff2a2a, glow: 0xffd24a, accent: 0xfff0c0 },
    tiers: [
      { id: 'mercenary', name: 'Mercenary', minLevel: 15 },
      { id: 'blademaster', name: 'BladeMaster', minLevel: 60 },
      { id: 'master_swordsman', name: 'Master Swordsman', minLevel: 150 }
    ]
  },
  {
    id: 'magician', name: 'Magician', role: 'Crimson fire and arcane burst caster', weapon: 'staff',
    colors: { primary: 0xd9a520, trim: 0x7a1526, dark: 0x3a0c14, cloth: 0x8a1424, gem: 0xff6a2a, glow: 0xff5a2a, accent: 0xffd28a },
    tiers: [
      { id: 'magician', name: 'Magician', minLevel: 15 },
      { id: 'elemental_keeper', name: 'Elemental Keeper', minLevel: 60 },
      { id: 'ascended_druid', name: 'Ascended Druid', minLevel: 150 }
    ]
  },
  {
    id: 'archer', name: 'Archer', role: 'Bronze bow marksman of the green wood', weapon: 'bow',
    colors: { primary: 0xbf8a3a, trim: 0x2f6b3a, dark: 0x1f3320, cloth: 0x1f4a2c, gem: 0x9cff6a, glow: 0x7dff6a, accent: 0xe8d9a8 },
    tiers: [
      { id: 'archer', name: 'Archer', minLevel: 15 },
      { id: 'ranger', name: 'Ranger', minLevel: 60 },
      { id: 'grove_keeper', name: 'Grove Keeper', minLevel: 150 }
    ]
  },
  {
    id: 'priest', name: 'Priest', role: 'White-gold healer and shield of light', weapon: 'scepter',
    colors: { primary: 0xf2e8c8, trim: 0xbfd8f0, dark: 0x6a7f9a, cloth: 0xd6e6f6, gem: 0x8fd8ff, glow: 0xbfe8ff, accent: 0xffffff },
    tiers: [
      { id: 'priest', name: 'Priest', minLevel: 15 },
      { id: 'caelum', name: 'Caelum', minLevel: 60 },
      { id: 'noctis', name: 'Noctis', minLevel: 150 }
    ]
  },
  {
    id: 'summoner', name: 'Summoner', role: 'Violet beast caller and soul shepherd', weapon: 'orb',
    colors: { primary: 0xe0b040, trim: 0x5a2a8a, dark: 0x2e1448, cloth: 0x3a1a5e, gem: 0xb060ff, glow: 0xb46aff, accent: 0xe8c8ff },
    tiers: [
      { id: 'summoner', name: 'Summoner', minLevel: 15 },
      { id: 'beastmaster', name: 'Beastmaster', minLevel: 60 },
      { id: 'celestial_herder', name: 'Celestial Herder', minLevel: 150 }
    ]
  }
];

export function jobLine(lineId: string | null): JobLineDef | null {
  return JOB_LINES.find((l) => l.id === lineId) ?? null;
}
export function jobFor(lineId: string | null, tier: number): { id: string; name: string; lineId: string | null; tier: number } {
  if (!lineId) return { id: 'adventurer', name: 'Adventurer', lineId: null, tier: 0 };
  const line = jobLine(lineId);
  if (!line) return { id: 'adventurer', name: 'Adventurer', lineId: null, tier: 0 };
  const t = line.tiers[Math.max(0, Math.min(2, tier))];
  return { id: t.id, name: t.name, lineId, tier };
}

// Hero palette + reference-style accent choices for other lines.
export const CLASS_VFX: Record<string, string> = {
  adventurer: '#d9c8a0', mercenary: '#ffc83a', blademaster: '#ffb347', master_swordsman: '#ffe08a',
  magician: '#ff6a2a', elemental_keeper: '#ff8a3a', ascended_druid: '#ffcf5a',
  archer: '#9cff6a', ranger: '#6fe06a', grove_keeper: '#c8ff8a',
  priest: '#bfe8ff', caelum: '#d8f2ff', noctis: '#a8c8ff',
  summoner: '#b46aff', beastmaster: '#c07aff', celestial_herder: '#e0b0ff'
};

// ---------- World continents ----------
export const CONTINENTS: ContinentDef[] = [
  {
    id: 0, name: 'Vardfjell', biome: 'Alpine fjords and pine highlands', blurb: 'Snow-capped fjords, golden torchlight, and the Titan\'s Spine.',
    levels: [1, 25], seed: 101, baseHeight: 26, hillAmp: 34, ridgeAmp: 85,
    sky: { top: 0x173f70, horizon: 0xb8d4ee, sun: 0xfff1d0, sunI: 3.2, ambI: 0.85, fog: 0x9fbcd9, fogDensity: 0.00125, waterDeep: 0x0e2a4a, waterShallow: 0x3b7aa8 },
    ground: { low: 0x47664a, mid: 0x6e858a, high: 0xdfeaf5, rock: 0x4d5a6c, sand: 0x8fa2b0, accent: 0xdfeaf5 },
    tree: 'conifer', treeDensity: 0.62, rockDensity: 0.5, grassDensity: 0.75,
    weather: { type: 'snow', color: 0xffffff, count: 420, speed: 2.4, dirX: 0.5, dirZ: 0.2, size: 2.6 },
    landmark: 'The Titan\'s Spine', landType: 'titan_bridge'
  },
  {
    id: 1, name: 'Sylvanor', biome: 'Enchanted forest', blurb: 'Ancient trees drink the morning mist beneath a green-gold canopy.',
    levels: [15, 40], seed: 202, baseHeight: 24, hillAmp: 24, ridgeAmp: 48,
    sky: { top: 0x123b4e, horizon: 0xc8e6b0, sun: 0xfff3c8, sunI: 3.0, ambI: 0.8, fog: 0x8eb08a, fogDensity: 0.0016, waterDeep: 0x143c40, waterShallow: 0x4a9a86 },
    ground: { low: 0x274a2a, mid: 0x4e7a36, high: 0x86a24e, rock: 0x5a5448, sand: 0x8a8058, accent: 0xa7d86a },
    tree: 'broadleaf', treeDensity: 0.92, rockDensity: 0.3, grassDensity: 0.95,
    weather: { type: 'pollen', color: 0xfff0a0, count: 220, speed: 0.5, dirX: 0.3, dirZ: 0.1, size: 2.2 },
    landmark: 'Eldroot, the World Tree', landType: 'world_tree'
  },
  {
    id: 2, name: 'Mirefen', biome: 'Misty swamp and fungal woods', blurb: 'Black water, glowing fungus, and ruins swallowed by the fen.',
    levels: [35, 60], seed: 303, baseHeight: 13, hillAmp: 14, ridgeAmp: 28,
    sky: { top: 0x162a2a, horizon: 0x7f9a82, sun: 0xe6f0d0, sunI: 2.3, ambI: 0.7, fog: 0x6c8378, fogDensity: 0.0024, waterDeep: 0x172a22, waterShallow: 0x4a6a4e },
    ground: { low: 0x2c3626, mid: 0x4f5c36, high: 0x64704a, rock: 0x454a44, sand: 0x5a5646, accent: 0x94c06a },
    tree: 'dead', treeDensity: 0.55, rockDensity: 0.4, grassDensity: 0.55,
    weather: { type: 'spore', color: 0xb8ff8a, count: 260, speed: 0.7, dirX: 0.2, dirZ: 0.3, size: 2.4 },
    landmark: 'The Sunken Colossus', landType: 'colossus'
  },
  {
    id: 3, name: 'Solmara', biome: 'Golden savanna and rock arches', blurb: 'Warm wind moves through tall gold grass under a vast amber sky.',
    levels: [50, 75], seed: 404, baseHeight: 24, hillAmp: 18, ridgeAmp: 34,
    sky: { top: 0x2a5e9e, horizon: 0xf6c878, sun: 0xffe0a0, sunI: 3.6, ambI: 0.9, fog: 0xdab682, fogDensity: 0.0011, waterDeep: 0x235e7a, waterShallow: 0x6aa8a8 },
    ground: { low: 0x7a5a2c, mid: 0xc2923e, high: 0xe0b25c, rock: 0x8a6b4a, sand: 0xd8b06a, accent: 0xffd27a },
    tree: 'acacia', treeDensity: 0.3, rockDensity: 0.55, grassDensity: 0.95,
    weather: { type: 'dust', color: 0xffe0a0, count: 180, speed: 1.2, dirX: 1.6, dirZ: 0.3, size: 2.2 },
    landmark: 'The Sunspire Monolith', landType: 'sunspire'
  },
  {
    id: 4, name: 'Frostspine', biome: 'Glacier tundra and ice fields', blurb: 'Blue ice, white silence, and the ribs of a frozen god.',
    levels: [65, 90], seed: 505, baseHeight: 28, hillAmp: 30, ridgeAmp: 95,
    sky: { top: 0x0c2648, horizon: 0xa8d0f0, sun: 0xe8f4ff, sunI: 2.8, ambI: 0.9, fog: 0xa6c4de, fogDensity: 0.0017, waterDeep: 0x0c2a4e, waterShallow: 0x4a88b8 },
    ground: { low: 0x5a768e, mid: 0xa8c0d6, high: 0xf4f9ff, rock: 0x465a72, sand: 0xb8ccdc, accent: 0xbfe6ff },
    tree: 'conifer', treeDensity: 0.22, rockDensity: 0.6, grassDensity: 0.15,
    weather: { type: 'snow', color: 0xeaf6ff, count: 520, speed: 4.2, dirX: 1.4, dirZ: 0.5, size: 2.8 },
    landmark: 'The Frozen Leviathan', landType: 'leviathan'
  },
  {
    id: 5, name: 'Emberreach', biome: 'Volcanic ashlands', blurb: 'Rivers of fire under a sky of drifting ash.',
    levels: [80, 105], seed: 606, baseHeight: 22, hillAmp: 32, ridgeAmp: 88,
    sky: { top: 0x1a0e14, horizon: 0xb8502a, sun: 0xffb070, sunI: 2.6, ambI: 0.65, fog: 0x693b30, fogDensity: 0.0019, waterDeep: 0x3a1408, waterShallow: 0xd85a1a },
    ground: { low: 0x2a2120, mid: 0x4e332b, high: 0x6a4438, rock: 0x362d2e, sand: 0x4a3830, accent: 0xff7a2a },
    tree: 'dead', treeDensity: 0.18, rockDensity: 0.75, grassDensity: 0.12,
    weather: { type: 'ember', color: 0xff8a3a, count: 380, speed: 1.8, dirX: 0.6, dirZ: 0.9, size: 2.6 },
    landmark: 'The Dragonforge Caldera', landType: 'caldera'
  },
  {
    id: 6, name: 'Stormreach', biome: 'Storm-cut coast and cliffs', blurb: 'Iron cliffs, sea spray, and chains that hold the sky.',
    levels: [95, 120], seed: 707, baseHeight: 22, hillAmp: 30, ridgeAmp: 74,
    sky: { top: 0x10202f, horizon: 0x8aa8b8, sun: 0xdfeeff, sunI: 2.2, ambI: 0.8, fog: 0x708a9a, fogDensity: 0.0021, waterDeep: 0x0c2434, waterShallow: 0x3a6a82 },
    ground: { low: 0x2f4c3a, mid: 0x56745a, high: 0x74887a, rock: 0x48545f, sand: 0x6c7a82, accent: 0xa8d8e8 },
    tree: 'conifer', treeDensity: 0.42, rockDensity: 0.65, grassDensity: 0.5,
    weather: { type: 'rain', color: 0xbfe0f4, count: 560, speed: 11, dirX: 0.8, dirZ: 0.5, size: 1.7 },
    landmark: 'The Sky-Anchor', landType: 'sky_anchor'
  },
  {
    id: 7, name: 'Sah\'Rim', biome: 'Desert canyons and oases', blurb: 'Red stone corridors, moonlit dunes, and the buried pyramid.',
    levels: [110, 135], seed: 808, baseHeight: 22, hillAmp: 24, ridgeAmp: 60,
    sky: { top: 0x101d44, horizon: 0xe8a46a, sun: 0xffcf98, sunI: 3.2, ambI: 0.75, fog: 0xcf9b78, fogDensity: 0.0013, waterDeep: 0x123a5a, waterShallow: 0x3a9a9a },
    ground: { low: 0x8a5a32, mid: 0xd2a35a, high: 0xe8bd78, rock: 0x8f5c3c, sand: 0xe2b772, accent: 0xffca7a },
    tree: 'palm', treeDensity: 0.16, rockDensity: 0.7, grassDensity: 0.2,
    weather: { type: 'sand', color: 0xf0c080, count: 380, speed: 3.2, dirX: 1.8, dirZ: 0.6, size: 2.4 },
    landmark: 'The Sundered Pyramid', landType: 'pyramid'
  },
  {
    id: 8, name: 'Aetheris', biome: 'Celestial crystal wastes', blurb: 'Fallen stars hum in violet glass beneath an aurora sky.',
    levels: [125, 150], seed: 909, baseHeight: 24, hillAmp: 26, ridgeAmp: 70,
    sky: { top: 0x0e0a2c, horizon: 0x8a78e0, sun: 0xd8ccff, sunI: 2.4, ambI: 0.85, fog: 0x5a4f9c, fogDensity: 0.0016, waterDeep: 0x140e3a, waterShallow: 0x5a4ab0 },
    ground: { low: 0x2e2a56, mid: 0x4a4480, high: 0x8a82c8, rock: 0x413c70, sand: 0x6a62a0, accent: 0x8fe8ff },
    tree: 'crystal', treeDensity: 0.34, rockDensity: 0.6, grassDensity: 0.35,
    weather: { type: 'star', color: 0xc8b8ff, count: 420, speed: 1.2, dirX: 0.2, dirZ: 0.2, size: 2.8 },
    landmark: 'The Shattered Moon', landType: 'shattered_moon'
  }
];

export const CONTINENT_NAME = (id: number): string => CONTINENTS[Math.max(0, Math.min(8, id))].name;

// ---------- World layout constants (shared by terrain math, generator, and runtime) ----------
export const WORLD = { cols: 3, rows: 3, contW: 4000, contH: 5000, minX: -6000, maxX: 6000, minZ: -7500, maxZ: 7500 };

export interface TownPlace { id: string; name: string; continent: number; capital: boolean; ox: number; oz: number; y: number; desc: string; }
export const TOWN_PLACES: TownPlace[] = [
  { id: 'hearthvale', name: 'Hearthvale', continent: 0, capital: true, ox: -560, oz: -900, y: 26, desc: 'A torch-lit fjord town under the Titan\'s Spine.' },
  { id: 'frostford', name: 'Frostford', continent: 0, capital: false, ox: 760, oz: 820, y: 28, desc: 'A quiet crossing on the frozen river.' },
  { id: 'elderwood', name: 'Elderwood', continent: 1, capital: true, ox: -600, oz: -800, y: 26, desc: 'Homes grown into the roots of Eldroot.' },
  { id: 'mosshollow', name: 'Mosshollow', continent: 1, capital: false, ox: 700, oz: 900, y: 26, desc: 'A mossy hamlet between two green hills.' },
  { id: 'mudgate', name: 'Mudgate', continent: 2, capital: true, ox: -520, oz: -900, y: 22, desc: 'A palisade town at the edge of the fen.' },
  { id: 'gloomwater', name: 'Gloomwater', continent: 2, capital: false, ox: 720, oz: 780, y: 22, desc: 'Lanterns on stilts above black water.' },
  { id: 'sunspire', name: 'Sunspire', continent: 3, capital: true, ox: -540, oz: -860, y: 26, desc: 'A sunbaked market town in the gold grass.' },
  { id: 'goldmane', name: 'Goldmane Camp', continent: 3, capital: false, ox: 780, oz: 860, y: 26, desc: 'A hunter camp beneath the rock arches.' },
  { id: 'icehold', name: 'Icehold', continent: 4, capital: true, ox: -620, oz: -880, y: 30, desc: 'A fortress of blue stone and hot springs.' },
  { id: 'rimewatch', name: 'Rimewatch', continent: 4, capital: false, ox: 660, oz: 860, y: 30, desc: 'A watch post on the glacier road.' },
  { id: 'cinderhold', name: 'Cinderhold', continent: 5, capital: true, ox: -560, oz: -920, y: 26, desc: 'A forge city built over cooling lava.' },
  { id: 'ashfall', name: 'Ashfall Post', continent: 5, capital: false, ox: 740, oz: 840, y: 26, desc: 'A walled waystation in the ash.' },
  { id: 'stormharbor', name: 'Stormharbor', continent: 6, capital: true, ox: -560, oz: -940, y: 26, desc: 'A harbor of black timber and bright lanterns.' },
  { id: 'cliffwatch', name: 'Cliffwatch', continent: 6, capital: false, ox: 760, oz: 820, y: 26, desc: 'A lighthouse fort above the surging sea.' },
  { id: 'qasr_aman', name: 'Qasr Aman', continent: 7, capital: true, ox: -580, oz: -880, y: 26, desc: 'A moonlit oasis city of white domes.' },
  { id: 'oasis_veil', name: 'Oasis Veil', continent: 7, capital: false, ox: 700, oz: 860, y: 26, desc: 'Palm shade and cool water in red canyons.' },
  { id: 'astral_gate', name: 'Astral Gate', continent: 8, capital: true, ox: -600, oz: -900, y: 28, desc: 'A city of crystal spires at the edge of the sky.' },
  { id: 'starfall', name: 'Starfall Sanctum', continent: 8, capital: false, ox: 700, oz: 820, y: 28, desc: 'Pilgrims gather where a star once fell.' }
];

export function continentCenter(c: number): { x: number; z: number } {
  const col = c % 3, row = Math.floor(c / 3);
  return { x: (col - 1) * WORLD.contW, z: (row - 1) * WORLD.contH };
}
export function townWorld(ox: number, oz: number, continent: number): { x: number; z: number } {
  const c = continentCenter(continent);
  return { x: c.x + ox, z: c.z + oz };
}

export const DEFAULT_SETTINGS = { quality: 'high' as const, qualityLocked: false, volume: 0.6, sensitivity: 1, showPerf: false, hudScale: 'normal' as const, hudDim: true, shakeScale: 1, showGear: true };
