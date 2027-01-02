// Biome and sub-biome look sets for the 4K world material pass.
//
// Every one of the nine continents has a full look set: its own ground material recipe (albedo, normal and
// roughness that the procedural 4K generator in src/core/biomeTex4k.ts builds), its sky, sun, fog and water
// light, its weather and a landmark touch. Every one of the 45 sub-biomes extends the look with its own ground
// material recipe, detail prop, weather character, local light and landmark touch. Names, habitats, zones and
// level bands stay in shared/biomes.ts and are not changed here.
//
// The data in this file is pure (no THREE, no DOM) so the terrain worker, the client and the tests read the
// same sets.
import { CONTINENTS, type QualityName } from './constants';
import { SUB_BIOMES, type SubBiomeDef } from './biomes';

export type BiomePatternFamily =
  | 'snow' | 'ice' | 'rock' | 'ash' | 'lava' | 'forest' | 'marsh' | 'sand' | 'crystal' | 'grass' | 'ruin' | 'fungal';

export type LandmarkTouchKind =
  | 'none' | 'iceShard' | 'steamVent' | 'glowCap' | 'rootArch' | 'standingStone' | 'mossStone' | 'reeds'
  | 'crystalSpire' | 'emberCrack' | 'basaltPillar' | 'driftwood' | 'duneGrass' | 'palmShoot' | 'starShard'
  | 'lavaVent' | 'snowMound' | 'graveMarker' | 'mushroomRing' | 'lilyCluster';

/** One procedural ground material recipe. */
export interface BiomeMaterialSpec {
  /** Unique id of the material set (`biome_<c>` or `sb_<c>_<s>`). */
  id: string;
  continent: number;
  /** Pattern name shown in tools and tests; every continent and sub-biome has its own. */
  pattern: string;
  family: BiomePatternFamily;
  seed: number;
  /** Ground palette, sRGB hex. */
  base: number;
  dark: number;
  light: number;
  rock: number;
  accent: number;
  /** Crack / vein / ripple colour, or null when the pattern has no vein. */
  vein: number | null;
  /** Base roughness 0..1 (written to the albedo alpha channel for terrain, and used as the material value). */
  rough: number;
  /** Normal map strength (0.4..2.2). */
  normal: number;
  /** Metres covered by one repeat of the texture tile. */
  tile: number;
  /** Snow / ash / dust dusting in the albedo 0..1. */
  snow: number;
  /** Metallic sheen 0..1 (ice, basalt, crystal). */
  metallic: number;
  /** Self-lit brightness in the albedo 0..1 (lava, spores, crystal, stars). */
  glow: number;
}

export interface LandmarkTouch {
  kind: LandmarkTouchKind;
  color: number;
  scale: number;
  density: number;
}

export interface BiomeSkySet {
  top: number; horizon: number; sun: number; sunI: number; ambI: number;
  fog: number; fogDensity: number; waterDeep: number; waterShallow: number;
}

export interface BiomeWeatherSet {
  type: string; color: number; count: number; speed: number; dirX: number; dirZ: number; size: number;
}

export interface ContinentLook extends BiomeMaterialSpec {
  name: string;
  tagline: string;
  sky: BiomeSkySet;
  weather: BiomeWeatherSet;
  landmark: string;
  touch: LandmarkTouch;
}

export interface SubBiomeLook extends BiomeMaterialSpec {
  name: string;
  habitat: string;
  subBiome: string;
  /** Detail prop kind from the sub-biome definition, with its own colour and scale. */
  detail: { prop: string; color: number; scale: number; density: number };
  /** Landmark touch placed in this sub-biome (for example steam vents or ice shards), or null. */
  landmark: LandmarkTouch | null;
  /** Local weather type, tint and opacity multiplier. */
  weather: { type: string; tint: number; opacity: number; speed: number };
  /** Local light: sun tint, fog tint, fog density multiplier and ambient strength. */
  localLight: { sunTint: number; fogTint: number; ambient: number; fogDensity: number; exposure: number };
  splat: readonly [number, number, number, number];
}

// ---------------------------------------------------------------------------
// Continent look sets: nine distinct cinematic biome material + lighting sets.
// ---------------------------------------------------------------------------
interface ContinentRow {
  pattern: string; family: BiomePatternFamily; vein: number | null;
  rough: number; normal: number; tile: number; snow: number; metallic: number; glow: number;
  tagline: string;
  sky: BiomeSkySet;
  touch: LandmarkTouch;
}
const C = (pattern: string, family: BiomePatternFamily, vein: number | null, rough: number, normal: number, tile: number,
  snow: number, metallic: number, glow: number, tagline: string, sky: BiomeSkySet, touch: LandmarkTouch): ContinentRow =>
  ({ pattern, family, vein, rough, normal, tile, snow, metallic, glow, tagline, sky, touch });

const CONTINENT_ROWS: readonly ContinentRow[] = [
  // 0 Vardfjell: icy blue mountains, dark slate cliffs, cold fjord water.
  C('vardfjell-icy-fjord', 'ice', 0x9fd8ff, 0.72, 1.45, 20, 0.62, 0.10, 0.02,
    'Icy blue mountains over dark fjord water', 
    { top: 0x0b2f55, horizon: 0xb6dcf5, sun: 0xeaf6ff, sunI: 3.0, ambI: 0.9, fog: 0x98c2e2, fogDensity: 0.0011, waterDeep: 0x07223e, waterShallow: 0x3e8ec2 },
    { kind: 'iceShard', color: 0xcfeaff, scale: 1.5, density: 0.06 }),
  // 1 Sylvanor: deep forest, mossy floor, green-gold canopy light.
  C('sylvanor-deep-forest', 'forest', 0x6a9a3a, 0.88, 1.15, 16, 0.0, 0.0, 0.04,
    'Deep forest under a green-gold canopy',
    { top: 0x0a2c29, horizon: 0xb6dea0, sun: 0xfff0c2, sunI: 2.9, ambI: 0.84, fog: 0x84a676, fogDensity: 0.00155, waterDeep: 0x0b3034, waterShallow: 0x3f9a80 },
    { kind: 'rootArch', color: 0x7a6a40, scale: 1.4, density: 0.07 }),
  // 2 Mirefen: misty swamp, black water, green fungal glow.
  C('mirefen-misty-marsh', 'marsh', 0x6a8a4a, 0.62, 1.05, 18, 0.0, 0.02, 0.03,
    'Misty marsh and black water',
    { top: 0x0d2324, horizon: 0x86a088, sun: 0xe2f0cc, sunI: 2.2, ambI: 0.72, fog: 0x647c70, fogDensity: 0.0022, waterDeep: 0x10241e, waterShallow: 0x446648 },
    { kind: 'mushroomRing', color: 0xb8ff8a, scale: 1.2, density: 0.08 }),
  // 3 Solmara: golden savanna, warm amber sky, dry ochre ground.
  C('solmara-gold-savanna', 'grass', 0x9a6a2a, 0.9, 0.95, 17, 0.0, 0.0, 0.02,
    'Golden savanna under a vast amber sky',
    { top: 0x20579c, horizon: 0xf8c670, sun: 0xffdca0, sunI: 3.3, ambI: 0.88, fog: 0xd9ae70, fogDensity: 0.001, waterDeep: 0x1b5678, waterShallow: 0x60b0b0 },
    { kind: 'standingStone', color: 0xd89a58, scale: 1.6, density: 0.06 }),
  // 4 Frostspine: frozen peaks, blue glacier ice, white silence.
  C('frostspine-frozen-peaks', 'snow', 0x8fd0ff, 0.58, 1.7, 22, 0.85, 0.16, 0.03,
    'Frozen peaks and blue glacier ice',
    { top: 0x071c3a, horizon: 0xa8d4f8, sun: 0xe6f4ff, sunI: 2.5, ambI: 0.88, fog: 0xa2c4e0, fogDensity: 0.00145, waterDeep: 0x072348, waterShallow: 0x4a90c4 },
    { kind: 'iceShard', color: 0xbfe8ff, scale: 1.9, density: 0.09 }),
  // 5 Emberreach: volcano, black basalt, orange lava cracks, drifting ash.
  C('emberreach-volcanic-ash', 'lava', 0xff6a20, 0.86, 1.55, 18, 0.16, 0.06, 0.22,
    'Volcanic ashlands with rivers of fire',
    { top: 0x160b12, horizon: 0xc4522a, sun: 0xffb06a, sunI: 2.4, ambI: 0.66, fog: 0x6a382a, fogDensity: 0.00185, waterDeep: 0x361004, waterShallow: 0xe0621c },
    { kind: 'emberCrack', color: 0xff7a2a, scale: 1.7, density: 0.10 }),
  // 6 Stormreach: storm coast, iron cliffs, cold sea spray and rain.
  C('stormreach-storm-coast', 'rock', 0x9fe8ff, 0.68, 1.3, 19, 0.05, 0.08, 0.02,
    'Storm-cut coast with iron cliffs and sea spray',
    { top: 0x0a1828, horizon: 0x84a4ba, sun: 0xd8ecff, sunI: 2.0, ambI: 0.78, fog: 0x647e8c, fogDensity: 0.002, waterDeep: 0x061e2e, waterShallow: 0x376e88 },
    { kind: 'driftwood', color: 0x78908a, scale: 1.3, density: 0.06 }),
  // 7 Sah'Rim: oasis desert, red stone corridors, moonlit dunes.
  C('sahrim-red-desert', 'sand', 0xffb070, 0.86, 1.05, 21, 0.0, 0.0, 0.02,
    'Red stone corridors and moonlit dunes',
    { top: 0x0b1842, horizon: 0xf0a266, sun: 0xffce94, sunI: 3.1, ambI: 0.76, fog: 0xcc9672, fogDensity: 0.00115, waterDeep: 0x0c3656, waterShallow: 0x38a0a0 },
    { kind: 'duneGrass', color: 0xe0b060, scale: 1.3, density: 0.08 }),
  // 8 Aetheris: astral highland, violet crystal glass, aurora sky.
  C('aetheris-astral-highland', 'crystal', 0x8fe8ff, 0.34, 1.35, 20, 0.12, 0.32, 0.20,
    'Astral highland of violet crystal beneath an aurora sky',
    { top: 0x080624, horizon: 0x9484ea, sun: 0xdad0ff, sunI: 2.2, ambI: 0.82, fog: 0x524a9a, fogDensity: 0.00145, waterDeep: 0x0e0a34, waterShallow: 0x6050b8 },
    { kind: 'crystalSpire', color: 0x9fe8ff, scale: 1.7, density: 0.09 })
];

// ---------------------------------------------------------------------------
// Sub-biome look sets: 45 distinct material recipes, weather, light and touches.
// ---------------------------------------------------------------------------
type TouchRow = [kind: LandmarkTouchKind, color: number, scale: number, density: number];
interface SubRow {
  pattern: string; family: BiomePatternFamily; vein: number | null;
  rough: number; normal: number; tile: number; snow: number; metallic: number; glow: number;
  touch: TouchRow;
  wType: string; wSpeed: number;
  sunTint: number; fogTint: number; ambient: number; exposure: number;
}
const S = (pattern: string, family: BiomePatternFamily, vein: number | null, rough: number, normal: number, tile: number,
  snow: number, metallic: number, glow: number, touch: TouchRow,
  wType: string, wSpeed: number, sunTint: number, fogTint: number, ambient: number, exposure: number): SubRow =>
  ({ pattern, family, vein, rough, normal, tile, snow, metallic, glow, touch, wType, wSpeed, sunTint, fogTint, ambient, exposure });

const SUB_ROWS: readonly (readonly SubRow[])[] = [
  [ // 0 Vardfjell
    S('pine-highland', 'forest', 0x2a4a30, 0.9, 1.0, 15, 0.06, 0.0, 0.02, ['standingStone', 0x5a6a4a, 1.2, 0.05], 'pollen', 0.5, 0xfff4d8, 0x8fb0c8, 1.0, 1.0),
    S('frozen-river-bank', 'ice', 0xbfe8ff, 0.48, 1.5, 14, 0.4, 0.18, 0.05, ['iceShard', 0xbfe8ff, 1.7, 0.14], 'snow', 1.1, 0xe8f4ff, 0xa8c8e0, 1.04, 1.02),
    S('snowfield', 'snow', 0xd8eeff, 0.62, 1.3, 18, 0.9, 0.05, 0.04, ['snowMound', 0xf4f9ff, 1.4, 0.08], 'snow', 1.25, 0xf4faff, 0xc8dcee, 1.06, 1.05),
    S('rocky-scree', 'rock', 0x40464e, 0.82, 1.85, 17, 0.04, 0.04, 0.0, ['standingStone', 0x6a6e76, 1.5, 0.09], 'dust', 0.8, 0xdfe8f2, 0x9aa8b6, 0.96, 0.98),
    S('hot-spring-hollow', 'marsh', 0x3ab0a8, 0.38, 1.05, 12, 0.05, 0.02, 0.08, ['steamVent', 0xffe0b0, 1.7, 0.18], 'mist', 0.4, 0xffe8c8, 0xd8c0a0, 1.05, 1.02)
  ],
  [ // 1 Sylvanor
    S('deep-canopy', 'forest', 0x9cff6a, 0.92, 1.2, 14, 0.0, 0.0, 0.05, ['glowCap', 0x9cff6a, 1.3, 0.15], 'pollen', 0.45, 0xfff8c8, 0x6a8a5a, 1.02, 1.0),
    S('mossy-riverbank', 'marsh', 0x8fe0c8, 0.5, 1.1, 13, 0.0, 0.04, 0.03, ['mossStone', 0x5a9a6a, 1.3, 0.12], 'mist', 0.4, 0xe0fff2, 0x7a9a88, 1.03, 1.0),
    S('sunlit-glade', 'grass', 0xfff09a, 0.87, 0.95, 14, 0.0, 0.0, 0.03, ['reeds', 0xfff09a, 1.1, 0.10], 'pollen', 0.7, 0xfff4c0, 0x9ac080, 1.06, 1.04),
    S('root-hollow', 'forest', 0xc8b06a, 0.9, 1.3, 12, 0.0, 0.02, 0.02, ['rootArch', 0x7a5a38, 1.8, 0.14], 'dust', 0.3, 0xe8d8b0, 0x7a6a52, 0.95, 0.96),
    S('fallen-ruins', 'ruin', 0xc8e0a0, 0.8, 1.35, 15, 0.02, 0.04, 0.0, ['graveMarker', 0x8a8a70, 1.5, 0.11], 'pollen', 0.4, 0xd8e0c0, 0x8a8a70, 0.98, 0.98)
  ],
  [ // 2 Mirefen
    S('marsh-pools', 'marsh', 0x94c06a, 0.38, 0.95, 14, 0.0, 0.08, 0.02, ['reeds', 0x6a9a4a, 1.3, 0.16], 'mist', 0.5, 0xd8e8c0, 0x6a7c6a, 1.0, 0.98),
    S('fungal-grove', 'fungal', 0xc87aff, 0.7, 1.2, 13, 0.0, 0.02, 0.10, ['glowCap', 0xd8a0ff, 1.5, 0.16], 'spore', 0.6, 0xe0c0ff, 0x7a5a8a, 1.2, 1.05),
    S('drowned-fen', 'marsh', 0x6aa87a, 0.36, 0.9, 15, 0.0, 0.06, 0.02, ['mushroomRing', 0x9fd8b0, 1.2, 0.10], 'spore', 0.45, 0xd0e8d0, 0x5a6e60, 0.98, 0.96),
    S('blackwater-mere', 'marsh', 0x6fd8c8, 0.26, 0.85, 16, 0.0, 0.1, 0.04, ['lilyCluster', 0x6fd8c8, 1.2, 0.14], 'mist', 0.35, 0xc8e8e0, 0x48605e, 1.02, 0.95),
    S('sunken-ruins', 'ruin', 0xc0b888, 0.72, 1.25, 14, 0.0, 0.03, 0.0, ['mossStone', 0x9a9a80, 1.5, 0.12], 'spore', 0.4, 0xd8d0a8, 0x7a7a66, 0.97, 0.97)
  ],
  [ // 3 Solmara
    S('goldgrass-rise', 'grass', 0xffe08a, 0.88, 0.95, 16, 0.0, 0.0, 0.03, ['duneGrass', 0xffe08a, 1.2, 0.12], 'pollen', 0.6, 0xffe8b0, 0xc8a870, 1.04, 1.03),
    S('watering-hole', 'marsh', 0x8fe0d8, 0.34, 0.9, 14, 0.0, 0.12, 0.02, ['reeds', 0x8a9a4a, 1.25, 0.15], 'mist', 0.35, 0xf0fff0, 0x9aa878, 1.02, 1.0),
    S('mesa-rock-arch', 'rock', 0xffc080, 0.8, 1.55, 20, 0.0, 0.02, 0.0, ['standingStone', 0xd89a58, 1.9, 0.12], 'dust', 0.9, 0xffd8a8, 0xb08058, 0.97, 0.98),
    S('tall-savanna', 'grass', 0xffd27a, 0.9, 0.98, 17, 0.0, 0.0, 0.02, ['duneGrass', 0xd8b45a, 1.4, 0.10], 'dust', 0.7, 0xffe4a8, 0xc8a060, 1.0, 1.0),
    S('sun-bleached-ruins', 'ruin', 0xfff0c0, 0.78, 1.2, 16, 0.0, 0.0, 0.0, ['graveMarker', 0xead8a8, 1.4, 0.10], 'dust', 0.6, 0xfff2d0, 0xd0b88a, 0.99, 0.99)
  ],
  [ // 4 Frostspine
    S('frozen-mountain', 'snow', 0xbfe6ff, 0.6, 1.75, 21, 0.7, 0.08, 0.03, ['snowMound', 0xdcecf8, 1.6, 0.09], 'snow', 1.3, 0xeaf6ff, 0x9ab4d0, 1.02, 1.0),
    S('ice-buried-ruins', 'ice', 0xa8d8ff, 0.46, 1.4, 18, 0.35, 0.14, 0.04, ['iceShard', 0xa8d8ff, 1.5, 0.12], 'snow', 1.0, 0xe0eef8, 0x98a8b8, 1.0, 0.99),
    S('glacier-shelf', 'ice', 0x8fd8ff, 0.2, 1.6, 24, 0.55, 0.28, 0.06, ['iceShard', 0xbfe8ff, 2.2, 0.16], 'snow', 1.55, 0xf0faff, 0xa8c8e2, 1.06, 1.04),
    S('frozen-tundra', 'snow', 0xd8d8c0, 0.8, 1.2, 17, 0.22, 0.02, 0.01, ['snowMound', 0xd8d8c0, 1.3, 0.08], 'dust', 0.8, 0xf0f0e0, 0xa8a890, 0.98, 0.98),
    S('ice-field', 'ice', 0xffffff, 0.16, 1.55, 25, 0.85, 0.3, 0.08, ['iceShard', 0xffffff, 2.0, 0.14], 'snow', 1.7, 0xf6fbff, 0xb8d4ec, 1.06, 1.05)
  ],
  [ // 5 Emberreach
    S('ash-flats', 'ash', 0xb87a5a, 0.9, 1.1, 17, 0.35, 0.03, 0.02, ['graveMarker', 0x6a5a50, 1.3, 0.09], 'ash', 1.1, 0xe0b8a0, 0x6e5c52, 0.98, 0.96),
    S('caldera-rim', 'lava', 0xff7a2a, 0.82, 1.65, 16, 0.05, 0.08, 0.32, ['emberCrack', 0xff8a3a, 1.6, 0.15], 'ash', 1.0, 0xffb080, 0x8a4a34, 1.08, 1.04),
    S('basalt-columns', 'rock', 0xa88a7a, 0.64, 1.7, 15, 0.0, 0.18, 0.01, ['basaltPillar', 0x5a5864, 1.6, 0.13], 'dust', 0.8, 0xd0c0b8, 0x6e6870, 0.96, 0.97),
    S('lava-field', 'lava', 0xff5a1a, 0.78, 1.55, 16, 0.0, 0.05, 0.5, ['lavaVent', 0xff6a2a, 1.8, 0.17], 'ember', 1.35, 0xffa878, 0x8a4030, 1.12, 1.05),
    S('charred-ruins', 'ruin', 0xc88a5a, 0.84, 1.25, 15, 0.12, 0.02, 0.01, ['graveMarker', 0x6a5848, 1.4, 0.10], 'ash', 0.9, 0xd8bca0, 0x7a6a5c, 0.96, 0.96)
  ],
  [ // 6 Stormreach
    S('storm-cliff', 'rock', 0xa8d8e8, 0.66, 1.65, 19, 0.04, 0.08, 0.01, ['standingStone', 0x6a7a80, 1.5, 0.10], 'rain', 1.1, 0xd8ecff, 0x7a8e9c, 0.98, 0.98),
    S('wreck-coast', 'marsh', 0xd8e8e0, 0.42, 1.05, 16, 0.08, 0.06, 0.01, ['driftwood', 0x8a8a7a, 1.4, 0.14], 'rain', 1.25, 0xd0ecfa, 0x7a929e, 1.04, 1.0),
    S('wreck-ruins', 'ruin', 0xb8c8c0, 0.76, 1.3, 16, 0.02, 0.04, 0.0, ['graveMarker', 0x8a9a92, 1.4, 0.10], 'mist', 0.6, 0xc8dce0, 0x88949a, 0.97, 0.97),
    S('storm-field', 'grass', 0x9fe8ff, 0.86, 1.05, 16, 0.02, 0.0, 0.02, ['reeds', 0x9fe8ff, 1.3, 0.12], 'rain', 1.35, 0xd8f0ff, 0x7a9498, 1.0, 0.99),
    S('wind-highland', 'grass', 0xb8e0c8, 0.88, 1.0, 17, 0.04, 0.0, 0.01, ['standingStone', 0x6a8a6a, 1.3, 0.08], 'dust', 0.9, 0xd8ecdc, 0x8aa090, 1.0, 1.0)
  ],
  [ // 7 Sah'Rim
    S('red-desert', 'sand', 0xffc890, 0.86, 1.0, 19, 0.0, 0.0, 0.01, ['duneGrass', 0xf0b072, 1.2, 0.08], 'sand', 1.2, 0xffd8a0, 0xd09a68, 1.04, 1.02),
    S('moonlit-dunes', 'sand', 0xffe0b0, 0.8, 0.92, 22, 0.0, 0.02, 0.05, ['duneGrass', 0xe0c090, 1.3, 0.08], 'dust', 0.9, 0xffe8c0, 0xc0a480, 1.0, 0.98),
    S('buried-ruins', 'ruin', 0xffe8b8, 0.8, 1.2, 16, 0.0, 0.0, 0.0, ['graveMarker', 0xc8a878, 1.5, 0.10], 'sand', 1.0, 0xf0d8b0, 0xbca078, 0.98, 0.98),
    S('red-canyon', 'rock', 0xffa060, 0.82, 1.55, 18, 0.0, 0.0, 0.0, ['standingStone', 0xb85a34, 1.8, 0.12], 'dust', 1.0, 0xffc898, 0xc07a54, 0.98, 0.99),
    S('palm-oasis', 'grass', 0x7fe8d8, 0.6, 0.95, 14, 0.0, 0.02, 0.03, ['palmShoot', 0x7fe8d8, 1.3, 0.12], 'pollen', 0.5, 0xe8fff0, 0x90a878, 1.05, 1.03)
  ],
  [ // 8 Aetheris
    S('crystal-field', 'crystal', 0x8fe8ff, 0.24, 1.5, 16, 0.1, 0.38, 0.18, ['crystalSpire', 0x8fe8ff, 1.7, 0.15], 'star', 1.15, 0xd8d0ff, 0x7a72c0, 1.08, 1.04),
    S('starfield-terrace', 'crystal', 0xfff0b0, 0.42, 1.3, 18, 0.12, 0.22, 0.22, ['starShard', 0xfff0b0, 1.5, 0.14], 'star', 1.2, 0xf0e8ff, 0x8a80c8, 1.06, 1.04),
    S('ruined-gate', 'ruin', 0xc8c0ff, 0.62, 1.3, 16, 0.04, 0.16, 0.05, ['standingStone', 0x8e88b4, 1.6, 0.11], 'star', 0.9, 0xd8d0ff, 0x7a74a8, 1.0, 0.99),
    S('void-waste', 'rock', 0x9a7aff, 0.5, 1.6, 18, 0.06, 0.26, 0.12, ['crystalSpire', 0x9a7aff, 1.5, 0.11], 'star', 1.0, 0xb8acff, 0x4e4680, 0.94, 0.95),
    S('sky-spire', 'crystal', 0xffffff, 0.18, 1.45, 20, 0.2, 0.34, 0.28, ['crystalSpire', 0xffffff, 2.0, 0.16], 'star', 1.35, 0xf0f0ff, 0x9a9ae0, 1.1, 1.06)
  ]
];

/** Nine continent look sets, indexed by continent id. */
export const CONTINENT_LOOKS: readonly ContinentLook[] = CONTINENTS.map((c, i) => {
  const row = CONTINENT_ROWS[i];
  const touch = row.touch;
  return {
    id: `biome_${i}`, continent: i, pattern: row.pattern, family: row.family, seed: c.seed,
    base: c.ground.mid, dark: c.ground.low, light: c.ground.high, rock: c.ground.rock, accent: c.ground.accent,
    vein: row.vein, rough: row.rough, normal: row.normal, tile: row.tile, snow: row.snow, metallic: row.metallic, glow: row.glow,
    name: c.name, tagline: row.tagline, sky: row.sky, weather: c.weather, landmark: c.landmark, touch
  };
});

/** All 45 sub-biome look sets, in continent then habitat order. */
export const SUB_BIOME_LOOKS: readonly SubBiomeLook[] = SUB_BIOMES.flatMap((sb, k) => {
  const list = SUB_BIOMES.filter((x) => x.continent === sb.continent);
  const s = list.indexOf(sb);
  const row = SUB_ROWS[sb.continent][s];
  const t = row.touch;
  void k;
  return [{
    id: sb.id, continent: sb.continent, pattern: row.pattern, family: row.family, seed: 1000 + sb.continent * 37 + s * 11,
    base: sb.ground.mid, dark: sb.ground.low, light: sb.ground.high, rock: sb.ground.rock, accent: sb.ground.accent,
    vein: row.vein, rough: row.rough, normal: row.normal, tile: row.tile, snow: row.snow, metallic: row.metallic, glow: row.glow,
    name: sb.name, habitat: sb.habitat, subBiome: sb.id,
    detail: { prop: sb.prop, color: sb.ground.accent, scale: 1, density: sb.propDensity },
    landmark: t[0] === 'none' ? null : { kind: t[0], color: t[1], scale: t[2], density: t[3] },
    weather: { type: row.wType, tint: sb.weather.tint, opacity: sb.weather.opacity, speed: row.wSpeed },
    localLight: { sunTint: row.sunTint, fogTint: row.fogTint, ambient: row.ambient, fogDensity: sb.id === 'sb_0_4' ? 1.0 : sb.fog, exposure: row.exposure },
    splat: sb.splat
  }];
});

/** Find one continent look set by continent id (0..8). */
export function continentLookFor(id: number): ContinentLook {
  return CONTINENT_LOOKS[Math.max(0, Math.min(CONTINENT_LOOKS.length - 1, id))];
}

/** Find one sub-biome look set by sub-biome id (`sb_<c>_<s>`). */
export function subBiomeLookFor(id: string): SubBiomeLook | null {
  return SUB_BIOME_LOOKS.find((l) => l.id === id) ?? null;
}

/** Look set for a sub-biome definition. */
export function subBiomeLookOf(sb: Pick<SubBiomeDef, 'id'>): SubBiomeLook {
  return subBiomeLookFor(sb.id) ?? SUB_BIOME_LOOKS[0];
}

/** Material recipe for a continent biome or sub-biome id. */
export function materialSpecFor(id: string): BiomeMaterialSpec | null {
  const cont = CONTINENT_LOOKS.find((l) => l.id === id);
  if (cont) return cont;
  return subBiomeLookFor(id);
}

// Texture size and anisotropy caps by quality tier. Phones (low, medium) stay small and fast; high and ultra
// (desktop) still cap at 2048 / 4096 so the runtime generator stays inside a sane memory and frame budget.
export interface BiomeTexTier {
  size: number;
  anisotropy: number;
  /** Max resident material sets (albedo + normal) for this tier. */
  maxSets: number;
}
export const BIOME_TEX_TIERS: Record<QualityName, BiomeTexTier> = {
  low: { size: 512, anisotropy: 2, maxSets: 3 },
  // Medium is the tier a modern phone picks. A 1024 px set takes seconds to generate on a phone core and
  // holds ~10.5 MB, so three sets cannot load inside the first seconds of play. 512 px keeps the same three
  // sets at ~2.6 MB each (7.9 MB total) and builds about four times faster; the richer medium shader still
  // adds three texture taps, normal maps, shadows and post effects over the low tier.
  medium: { size: 512, anisotropy: 4, maxSets: 3 },
  high: { size: 2048, anisotropy: 8, maxSets: 3 },
  ultra: { size: 4096, anisotropy: 8, maxSets: 2 }
};
export function biomeTexTierFor(quality: QualityName): BiomeTexTier {
  return BIOME_TEX_TIERS[quality] ?? BIOME_TEX_TIERS.medium;
}
/** Bytes needed for one built set (albedo + normal, RGBA8, with mipmaps) at tier size. */
export function biomeTexSetBytes(size: number): number {
  return Math.round(size * size * 4 * 2 * (4 / 3));
}
/** Cache budget in bytes for a quality tier. */
export function biomeTexBudgetBytes(quality: QualityName): number {
  const t = biomeTexTierFor(quality);
  return biomeTexSetBytes(t.size) * t.maxSets;
}
