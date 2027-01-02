// Look data for the 4K monster and boss material sets.
//
// Every creature in the game (508 monsters, world bosses, dungeon bosses, holiday bosses) is built from one of the
// eight body plans and belongs to one of nine habitat families. A material set is shared per family and body plan
// (9 x 8 = 72 sets), generated procedurally in code with an albedo map, a tangent-space normal map and a roughness
// map. Per-monster identity stays in the monster's own palette colours, which tint the shared maps.
import type { QualityName } from './constants';

export const MONSTER_FAMILIES = ['alpine', 'frost', 'forest', 'mire', 'sun', 'ember', 'storm', 'desert', 'astral'] as const;
export type MonsterFamily = (typeof MONSTER_FAMILIES)[number];

export const MONSTER_BODIES = ['biped', 'elemental', 'flyer', 'golem', 'insect', 'quad', 'serpent', 'undead'] as const;
export type MonsterBody = (typeof MONSTER_BODIES)[number];

export interface MonsterTexTier { size: number; anisotropy: number; maxSets: number; }

// Creature sets are seen at close range but cover small surfaces, so the caps are one step below the terrain sets:
//   low (phone)    256 px, anisotropy 2, 4 sets   (~3 MB pixel data)
//   medium (phone) 512 px, anisotropy 4, 4 sets   (~12 MB)
//   high (desktop) 2048 px, anisotropy 8, 4 sets  (~184 MB)
//   ultra          4096 px, anisotropy 8, 2 sets  (~369 MB)
// Albedo and normal are full size; roughness is a quarter-size map (G channel) because it has no fine detail.
export const MONSTER_TEX_TIERS: Record<QualityName, MonsterTexTier> = {
  low: { size: 256, anisotropy: 2, maxSets: 4 },
  medium: { size: 512, anisotropy: 4, maxSets: 4 },
  high: { size: 2048, anisotropy: 8, maxSets: 4 },
  ultra: { size: 4096, anisotropy: 8, maxSets: 2 }
};

export function monsterTexTierFor(quality: QualityName): MonsterTexTier {
  return MONSTER_TEX_TIERS[quality] ?? MONSTER_TEX_TIERS.medium;
}
export function monsterTexId(family: MonsterFamily, body: MonsterBody): string {
  return `${family}_${body}`;
}
export function monsterTexSetBytes(size: number): number {
  const albedo = size * size * 4; // RGBA albedo
  const normal = size * size * 4; // RGBA normal
  const roughSize = Math.max(64, size >> 2);
  const rough = roughSize * roughSize * 4; // RGBA roughness (G channel carries the value)
  return Math.round((albedo + normal + rough) * 4 / 3); // + 1/3 for the mip chain
}
export function monsterTexBudgetBytes(quality: QualityName): number {
  const t = monsterTexTierFor(quality);
  return monsterTexSetBytes(t.size) * t.maxSets;
}

export type SurfacePattern = 'fur' | 'leather' | 'bone' | 'stone' | 'crystal' | 'scale' | 'chitin' | 'feather' | 'cloth';
export type FamilyOverlay = 'rime' | 'moss' | 'ash' | 'sand' | 'salt' | 'star' | 'none';

export interface MonsterSurfaceSpec {
  id: string;
  family: MonsterFamily;
  body: MonsterBody;
  pattern: SurfacePattern;
  overlay: FamilyOverlay;
  seed: number;
  /** Subtle hue tint of the shared detail map (multiplies the monster palette). */
  tint: [number, number, number];
  rough: number;
  normal: number;
}

const FAMILY_LOOK: Record<MonsterFamily, { overlay: FamilyOverlay; tint: [number, number, number]; rough: number; normal: number; seed: number }> = {
  alpine: { overlay: 'rime', tint: [0.96, 0.99, 1.04], rough: 0.92, normal: 1.2, seed: 11 },
  frost: { overlay: 'rime', tint: [0.94, 1.0, 1.08], rough: 0.86, normal: 1.25, seed: 23 },
  forest: { overlay: 'moss', tint: [0.97, 1.03, 0.95], rough: 1.0, normal: 1.15, seed: 37 },
  mire: { overlay: 'moss', tint: [0.95, 1.02, 0.96], rough: 1.08, normal: 1.1, seed: 41 },
  sun: { overlay: 'sand', tint: [1.04, 1.0, 0.94], rough: 1.0, normal: 1.1, seed: 53 },
  ember: { overlay: 'ash', tint: [1.06, 0.96, 0.92], rough: 1.05, normal: 1.25, seed: 67 },
  storm: { overlay: 'salt', tint: [0.96, 1.0, 1.04], rough: 0.95, normal: 1.2, seed: 71 },
  desert: { overlay: 'sand', tint: [1.05, 1.0, 0.92], rough: 1.06, normal: 1.1, seed: 83 },
  astral: { overlay: 'star', tint: [1.0, 0.97, 1.07], rough: 0.82, normal: 1.2, seed: 97 }
};

const BODY_PATTERN: Record<MonsterBody, { pattern: SurfacePattern; rough: number; normal: number }> = {
  biped: { pattern: 'leather', rough: 0.85, normal: 1.05 },
  elemental: { pattern: 'crystal', rough: 0.38, normal: 1.3 },
  flyer: { pattern: 'feather', rough: 0.9, normal: 1.0 },
  golem: { pattern: 'stone', rough: 0.95, normal: 1.35 },
  insect: { pattern: 'chitin', rough: 0.5, normal: 1.25 },
  quad: { pattern: 'fur', rough: 1.0, normal: 1.1 },
  serpent: { pattern: 'scale', rough: 0.72, normal: 1.25 },
  undead: { pattern: 'bone', rough: 0.78, normal: 1.15 }
};

/** Habitat family for a monster: its habitat key, or (for the shared "ruins" habitat) the continent's theme. */
const HABITAT_FAMILY: Record<string, MonsterFamily> = {
  mountain: 'alpine', fjord: 'alpine', highland: 'alpine', cliff: 'alpine', spire: 'alpine',
  glacier: 'frost', tundra: 'frost', icefield: 'frost', snowfield: 'frost',
  forest: 'forest', glade: 'forest', pinewood: 'forest', roots: 'forest',
  marsh: 'mire', fungal: 'mire', swamp: 'mire', water: 'mire', river: 'mire', wateringhole: 'mire',
  grassland: 'sun', savanna: 'sun', rockarch: 'sun',
  ashland: 'ember', crater: 'ember', basalt: 'ember', lava: 'ember', waste: 'ember',
  coast: 'storm', stormfield: 'storm',
  desert: 'desert', dunes: 'desert', canyon: 'desert', oasis: 'desert',
  crystal: 'astral', starfield: 'astral'
};
/** The nine continent themes, in continent id order (same order as the biome look sets). */
export const CONTINENT_FAMILIES: readonly MonsterFamily[] = ['alpine', 'forest', 'mire', 'sun', 'frost', 'ember', 'storm', 'desert', 'astral'];

export function monsterFamilyFor(continent: number, habitat: string): MonsterFamily {
  const f = HABITAT_FAMILY[habitat];
  if (f) return f;
  return CONTINENT_FAMILIES[Math.max(0, Math.min(8, continent | 0))];
}
export function isMonsterBody(body: string): body is MonsterBody {
  return (MONSTER_BODIES as readonly string[]).includes(body);
}
export function monsterFamilyForBoss(continent: number, palette?: number[]): MonsterFamily {
  // A boss with a strong palette cue (e.g. a frost-blue or ember-red boss) can override its continent theme.
  if (palette && palette.length >= 3) {
    const r = (palette[0] >> 16) & 255, b = palette[0] & 255;
    // Only strong cues pick a family, so most bosses follow their continent.
    if (b > r + 70 && b > 160) return continent >= 6 ? 'astral' : 'frost';
  }
  return CONTINENT_FAMILIES[Math.max(0, Math.min(8, continent | 0))];
}

export function monsterSurfaceSpec(family: MonsterFamily, body: MonsterBody): MonsterSurfaceSpec {
  const fl = FAMILY_LOOK[family] ?? FAMILY_LOOK.alpine;
  const bp = BODY_PATTERN[body] ?? BODY_PATTERN.quad;
  return {
    id: monsterTexId(family, body), family, body,
    pattern: bp.pattern, overlay: fl.overlay,
    seed: fl.seed * 131 + (MONSTER_BODIES.indexOf(body) + 1) * 17,
    tint: fl.tint,
    rough: bp.rough * fl.rough,
    normal: bp.normal * fl.normal
  };
}
export function monsterSurfaceById(id: string): MonsterSurfaceSpec | null {
  const i = id.indexOf('_');
  if (i < 0) return null;
  const family = id.slice(0, i) as MonsterFamily;
  const body = id.slice(i + 1) as MonsterBody;
  if (!(MONSTER_FAMILIES as readonly string[]).includes(family) || !isMonsterBody(body)) return null;
  return monsterSurfaceSpec(family, body);
}
