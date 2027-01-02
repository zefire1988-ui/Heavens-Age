// Sub-biomes: every continent is split into five named regions, one for each monster habitat that lives
// there. Each sub-biome has its own local ground colours and texture mix, small props, tree density and a
// local light / weather character. Every monster type is tied to exactly one sub-biome through its habitat,
// and the spawner places it only there.
import { WORLD, continentCenter } from './constants';

export interface SubBiomeZone { x: number; z: number; r: number; }
export interface SubBiomeGround { low: number; mid: number; high: number; rock: number; accent: number; }
export interface SubBiomeDef {
  id: string;
  continent: number;
  name: string;
  /** The monster habitat this sub-biome belongs to; every monster type with this habitat lives here. */
  habitat: string;
  /** Weighted Voronoi zones in continent-local metres. A sub-biome can own more than one zone. */
  zones: readonly SubBiomeZone[];
  ground: SubBiomeGround;
  /** Ground texture mix [grass, soil, rock, snow] for the terrain splat weights. */
  splat: readonly [number, number, number, number];
  /** Small prop kind placed in this sub-biome (drawn with the existing instanced meshes). */
  prop: string;
  propDensity: number;
  /** Tree density multiplier relative to the continent value. */
  tree: number;
  /** Local fog density multiplier (1 = the continent value). */
  fog: number;
  /** Local ambient ground tint. */
  light: number;
  /** Local weather particle colour and opacity multiplier. */
  weather: { tint: number; opacity: number };
}

const z = (x: number, zz: number, r: number): SubBiomeZone => ({ x, z: zz, r });

// Zone layout: the capital hunting ground and the second town's hunting ground each get a zone, plus three
// outer regions. Mirefen (id 2) puts both hunting grounds in its marsh sub-biome because its low-level
// marsh monsters are the only level 1-3 starter pool on that continent.
function zonesFor(c: number, sb: number, capital: [number, number], town: [number, number]): readonly SubBiomeZone[] {
  if (c === 2) {
    // Mirefen: the marsh owns both hunting grounds and the middle; fungal, swamp, water and ruins ring it.
    if (sb === 0) return [z(capital[0], capital[1], 620), z(town[0], town[1], 620), z(80, 260, 350)];
    if (sb === 1) return [z(-930, -1290, 700)];
    if (sb === 2) return [z(930, -1130, 700)];
    if (sb === 3) return [z(-820, 930, 730)];
    return [z(0, 700, 540)];
  }
  if (sb === 0) return [z(capital[0], capital[1], 650), z(100, 220, 420)];
  if (sb === 1) return [z(town[0], town[1], 650)];
  if (sb === 2) return [z(-950, -1290, 760)];
  if (sb === 3) return [z(950, -1140, 760)];
  return [z(-800, 920, 740)];
}

// Capital and small-town hunting ground centres (continent-local metres): the south gate road ends there.
const HG_CAP: readonly [number, number][] = [[-560, -473], [-600, -373], [-520, -473], [-540, -433], [-620, -453], [-560, -493], [-560, -513], [-580, -453], [-600, -473]];
const HG_TOWN: readonly [number, number][] = [[760, 1045], [700, 1125], [720, 1005], [780, 1085], [660, 1085], [740, 1065], [760, 1045], [700, 1085], [700, 1045]];

interface Row {
  name: string; habitat: string;
  ground: [number, number, number, number, number];
  splat: [number, number, number, number];
  prop: string; propDensity: number; tree: number; fog: number; light: number; tint: number; op: number;
}
const r = (name: string, habitat: string, ground: [number, number, number, number, number], splat: [number, number, number, number],
  prop: string, propDensity: number, tree: number, fog: number, light: number, tint: number, op: number): Row =>
  ({ name, habitat, ground, splat, prop, propDensity, tree, fog, light, tint, op });

// Five rows per continent in habitat order. Index 0 owns the capital hunting ground, index 1 the second town's
// hunting ground, and both are low-level habitats so the starter ground (and every hunting ground) can spawn
// monsters from its own sub-biome's level band.
const ROWS: readonly (readonly Row[])[] = [
  [ // 0 Vardfjell
    r('Pine Highland', 'pinewood', [0x2f4a34, 0x4a6a48, 0x78907a, 0x515c68, 0xd8e6c8], [0.72, 0.13, 0.10, 0.05], 'pinecone', 0.9, 1.3, 0.95, 0x6a8a4a, 0xffffff, 1.0),
    r('Frozen River Bank', 'fjord', [0x3e5c66, 0x6a8a96, 0xb8d0dc, 0x4a5a6a, 0xbfe0ee], [0.20, 0.20, 0.15, 0.45], 'ice', 0.8, 0.5, 1.15, 0x6a8ea0, 0xe8f6ff, 1.1),
    r('Snowfield', 'snowfield', [0x7a90a6, 0xb8ccdc, 0xf4f9ff, 0x5a6a7c, 0xffffff], [0.03, 0.07, 0.15, 0.75], 'snowdrift', 1.0, 0.25, 1.05, 0xbcd0e4, 0xffffff, 1.2),
    r('Rocky Scree', 'mountain', [0x4a4f58, 0x6a6e76, 0x9a9ea6, 0x3c4048, 0xd0d6dc], [0.10, 0.18, 0.68, 0.04], 'boulder', 1.1, 0.2, 0.95, 0x747a84, 0xdfe6ee, 0.85),
    r('Hot-Spring Hollow', 'ruins', [0x4a5a44, 0x6e7a58, 0xb8a878, 0x5a5650, 0xffd8a0], [0.45, 0.25, 0.15, 0.15], 'steamstone', 0.7, 0.8, 1.25, 0xffd8a0, 0xfff0d8, 0.9)
  ],
  [ // 1 Sylvanor
    r('Deep Canopy', 'forest', [0x1c3a22, 0x315c2c, 0x5a7a3e, 0x4a463c, 0x9cff6a], [0.85, 0.08, 0.04, 0.03], 'mushroom', 0.9, 1.4, 1.05, 0x4a7a3a, 0xfff0a0, 1.1),
    r('Mossy Riverbank', 'river', [0x20443e, 0x3a6a54, 0x6a8a5c, 0x4c544c, 0x8fe0c8], [0.50, 0.20, 0.10, 0.20], 'reed', 1.0, 0.9, 1.2, 0x5a9a8a, 0xd8fff0, 0.9),
    r('Sunlit Glade', 'glade', [0x3e6a2c, 0x6a9a3e, 0xa8c45c, 0x6a6048, 0xfff09a], [0.82, 0.10, 0.05, 0.03], 'flower', 1.1, 0.6, 0.9, 0x9ac86a, 0xfff0a0, 1.2),
    r('Root Hollow', 'roots', [0x3a2e22, 0x5a4630, 0x7a6a40, 0x4a3c2c, 0xc8b06a], [0.40, 0.30, 0.25, 0.05], 'root', 0.9, 1.0, 1.1, 0x7a6a4a, 0xe8d8a8, 0.85),
    r('Fallen Ruins', 'ruins', [0x3a4432, 0x5a6048, 0x8a8a70, 0x6a6a62, 0xc8e0a0], [0.35, 0.30, 0.30, 0.05], 'ruinstone', 0.8, 0.5, 1.0, 0x8a8a70, 0xd8e0c0, 0.8)
  ],
  [ // 2 Mirefen
    r('Marsh Pools', 'marsh', [0x24302a, 0x3a4c3a, 0x58644a, 0x404840, 0x94c06a], [0.45, 0.25, 0.15, 0.15], 'reed', 1.2, 0.6, 1.25, 0x4a6a54, 0xb8ff8a, 1.1),
    r('Fungal Grove', 'fungal', [0x2c2838, 0x463a56, 0x6a4a70, 0x3a3440, 0xc87aff], [0.30, 0.25, 0.25, 0.20], 'mushroom', 1.1, 0.9, 1.15, 0x8a5aa8, 0xd8a0ff, 1.2),
    r('Drowned Fen', 'swamp', [0x1e2c26, 0x2f4636, 0x4a5c44, 0x363e3a, 0x6aa87a], [0.35, 0.30, 0.20, 0.15], 'deadwood', 1.0, 0.5, 1.3, 0x3e5c4c, 0x9fd8b0, 1.0),
    r('Blackwater Mere', 'water', [0x142224, 0x22383a, 0x3a5450, 0x2c3a3a, 0x6fd8c8], [0.20, 0.20, 0.20, 0.40], 'lilypad', 1.0, 0.35, 1.3, 0x3a6a6a, 0x8ae8e0, 1.1),
    r('Sunken Ruins', 'ruins', [0x3a3c34, 0x565848, 0x767866, 0x5e5e54, 0xc0b888], [0.30, 0.30, 0.35, 0.05], 'ruinstone', 0.8, 0.4, 1.1, 0x747464, 0xd8d0a8, 0.9)
  ],
  [ // 3 Solmara
    r('Goldgrass Rise', 'grassland', [0x8a662e, 0xc6983e, 0xf0c468, 0x8a6b4a, 0xffe08a], [0.90, 0.06, 0.02, 0.02], 'tallgrass', 1.2, 0.35, 0.9, 0xd8a850, 0xffe0a0, 1.1),
    r('Watering Hole', 'wateringhole', [0x5a5a2c, 0x8a8240, 0xc8b86a, 0x7a6a4a, 0x8fe0d8], [0.55, 0.20, 0.10, 0.15], 'reed', 1.0, 0.7, 1.1, 0xa8c878, 0xe8fff0, 0.9),
    r('Mesa Rock Arch', 'rockarch', [0x8a5630, 0xb0703a, 0xd89a58, 0x6e4528, 0xffc080], [0.15, 0.25, 0.58, 0.02], 'mesarock', 1.2, 0.1, 0.95, 0xc07a44, 0xffd0a0, 0.85),
    r('Tall Savanna', 'savanna', [0x7a5a2a, 0xaa8a3a, 0xd8b45a, 0x866848, 0xffd27a], [0.82, 0.10, 0.06, 0.02], 'acacia', 0.8, 0.5, 0.95, 0xc8a04c, 0xffe0a0, 1.0),
    r('Sun-Bleached Ruins', 'ruins', [0xa08a5a, 0xc8b078, 0xead8a8, 0x9a8868, 0xfff0c0], [0.25, 0.35, 0.38, 0.02], 'ruinstone', 0.9, 0.1, 1.0, 0xd8c08a, 0xfff0c8, 0.8)
  ],
  [ // 4 Frostspine
    r('Frozen Mountain', 'mountain', [0x486078, 0x7a98b4, 0xdcecf8, 0x3c4c60, 0xbfe6ff], [0.05, 0.10, 0.35, 0.50], 'boulder', 1.1, 0.25, 1.0, 0x8aa8c4, 0xeaf6ff, 1.0),
    r('Ice-Buried Ruins', 'ruins', [0x5a6a7a, 0x8a9aa8, 0xd0dce6, 0x4a5664, 0xa8d8ff], [0.10, 0.20, 0.40, 0.30], 'ruinstone', 0.8, 0.2, 1.05, 0x98a8b8, 0xe0eef8, 0.9),
    r('Glacier Shelf', 'glacier', [0x6a96bc, 0xa4c8e4, 0xf0f8ff, 0x4a6a88, 0xbfe8ff], [0.02, 0.05, 0.20, 0.73], 'ice', 1.2, 0.1, 1.1, 0x9cc4e0, 0xf0faff, 1.2),
    r('Frozen Tundra', 'tundra', [0x565a54, 0x7a7c6e, 0xa8a898, 0x4c4e4a, 0xd8d8c0], [0.40, 0.30, 0.20, 0.10], 'snowdrift', 0.9, 0.35, 1.05, 0x8a8c7c, 0xf0f0e0, 1.0),
    r('Ice Field', 'icefield', [0x5a7a96, 0x98b8d0, 0xeaf4fc, 0x465c74, 0xffffff], [0.02, 0.06, 0.20, 0.72], 'snowdrift', 1.1, 0.08, 1.15, 0xa8c4dc, 0xffffff, 1.25)
  ],
  [ // 5 Emberreach
    r('Ash Flats', 'ashland', [0x2a2222, 0x443430, 0x5e4a42, 0x342c2c, 0xb87a5a], [0.05, 0.35, 0.50, 0.10], 'ashpile', 1.1, 0.2, 1.2, 0x6a5048, 0xd8a890, 0.9),
    r('Caldera Rim', 'crater', [0x3a1e16, 0x5c2c1c, 0x8a3e22, 0x2e1c18, 0xff7a2a], [0.02, 0.20, 0.50, 0.28], 'emberrock', 1.2, 0.05, 1.1, 0xc85a2a, 0xff9a4a, 1.15),
    r('Basalt Columns', 'basalt', [0x302e34, 0x484650, 0x66646e, 0x26242a, 0xa88a7a], [0.02, 0.15, 0.75, 0.08], 'basalt', 1.0, 0.08, 1.0, 0x5a5864, 0xc8b0a8, 0.85),
    r('Lava Field', 'lava', [0x2a1610, 0x4a2014, 0x6e2c16, 0x2a1a16, 0xff5a1a], [0.01, 0.10, 0.40, 0.49], 'lava', 1.2, 0.03, 1.15, 0xff6a2a, 0xff7a2a, 1.3),
    r('Charred Ruins', 'ruins', [0x2e2824, 0x483c34, 0x62544a, 0x3a322c, 0xc88a5a], [0.08, 0.35, 0.55, 0.02], 'ruinstone', 0.8, 0.06, 1.05, 0x6a5848, 0xd0b098, 0.8)
  ],
  [ // 6 Stormreach
    r('Storm Cliff', 'cliff', [0x3a4640, 0x5a665e, 0x848c80, 0x3c4650, 0xa8d8e8], [0.35, 0.20, 0.42, 0.03], 'cliffrock', 1.2, 0.5, 1.15, 0x6a7a80, 0xbfe0f4, 1.1),
    r('Wreck Coast', 'coast', [0x2e4a4e, 0x46686a, 0x789090, 0x42505a, 0xd8e8e0], [0.18, 0.25, 0.30, 0.27], 'driftwood', 1.1, 0.25, 1.25, 0x5a7a80, 0xc8e8f8, 1.2),
    r('Wreck Ruins', 'ruins', [0x3a4240, 0x565e58, 0x7a8278, 0x4a545a, 0xb8c8c0], [0.25, 0.30, 0.42, 0.03], 'ruinstone', 0.8, 0.3, 1.1, 0x6a6c64, 0xc8d8e0, 0.9),
    r('Storm Field', 'stormfield', [0x2c3a3a, 0x445856, 0x647e78, 0x3a4a50, 0x9fe8ff], [0.50, 0.20, 0.27, 0.03], 'windgrass', 1.2, 0.6, 1.2, 0x5a7a78, 0xbfe0f4, 1.25),
    r('Wind Highland', 'highland', [0x34483c, 0x506a54, 0x7a907a, 0x46545a, 0xb8e0c8], [0.55, 0.20, 0.22, 0.03], 'boulder', 0.9, 0.8, 1.05, 0x6a8a6a, 0xc8e0d8, 0.95)
  ],
  [ // 7 Sah'Rim
    r('Red Desert', 'desert', [0x9a5a32, 0xd28a4a, 0xf0b072, 0x8a5030, 0xffc890], [0.03, 0.15, 0.60, 0.22], 'sandstone', 1.2, 0.05, 1.05, 0xd88a50, 0xf0c890, 1.2),
    r('Moonlit Dunes', 'dunes', [0x7a5a48, 0xb08a62, 0xe0c090, 0x806850, 0xffe0b0], [0.02, 0.20, 0.30, 0.48], 'dunegrass', 0.9, 0.1, 1.1, 0xc09a70, 0xf0d8b0, 1.1),
    r('Buried Ruins', 'ruins', [0x8a6a4a, 0xb89a6a, 0xe8d0a0, 0x7a5c40, 0xffe8b8], [0.10, 0.30, 0.55, 0.05], 'ruinstone', 0.8, 0.02, 1.0, 0xc0a070, 0xe8d0a8, 0.85),
    r('Red Canyon', 'canyon', [0x8a3e28, 0xb85a34, 0xe08a52, 0x6a2e20, 0xffa060], [0.04, 0.20, 0.74, 0.02], 'canyonrock', 1.2, 0.04, 0.95, 0xc86a40, 0xffb080, 0.9),
    r('Palm Oasis', 'oasis', [0x3e5a34, 0x6a8a48, 0xa8c070, 0x8a6a48, 0x7fe8d8], [0.65, 0.15, 0.10, 0.10], 'palmgrass', 1.0, 0.8, 1.1, 0x8aa860, 0xd8ffe8, 0.85)
  ],
  [ // 8 Aetheris
    r('Crystal Field', 'crystal', [0x2e2a66, 0x5a52a8, 0xa89ee8, 0x413c70, 0x8fe8ff], [0.10, 0.15, 0.45, 0.30], 'crystal', 1.2, 0.9, 0.95, 0x7a72d8, 0xc8b8ff, 1.15),
    r('Starfield Terrace', 'starfield', [0x241e4e, 0x443a86, 0x8a7ad0, 0x383264, 0xfff0b0], [0.10, 0.15, 0.35, 0.40], 'starshard', 1.1, 0.5, 1.05, 0x9a8ae8, 0xfff0c0, 1.2),
    r('Ruined Gate', 'ruins', [0x34305a, 0x5a5482, 0x8e88b4, 0x444068, 0xc8c0ff], [0.15, 0.25, 0.55, 0.05], 'ruinstone', 0.8, 0.3, 1.0, 0x746ea0, 0xd8d0ff, 0.9),
    r('Void Waste', 'waste', [0x1a1630, 0x2e284c, 0x4a4268, 0x262240, 0x9a7aff], [0.05, 0.15, 0.70, 0.10], 'voidrock', 1.0, 0.2, 1.25, 0x4a4278, 0x9a8ae0, 1.0),
    r('Sky Spire', 'spire', [0x3a3a80, 0x6666b8, 0xb0b0f0, 0x4a4a88, 0xffffff], [0.10, 0.10, 0.30, 0.50], 'spire', 1.1, 0.6, 0.9, 0x8a8af0, 0xe8e8ff, 1.25)
  ]
];

/** All 45 sub-biomes, five per continent, in continent then habitat order. */
export const SUB_BIOMES: readonly SubBiomeDef[] = ROWS.flatMap((rows, c) =>
  rows.map((row, s) => ({
    id: `sb_${c}_${s}`, continent: c, name: row.name, habitat: row.habitat,
    zones: zonesFor(c, s, HG_CAP[c], HG_TOWN[c]),
    ground: { low: row.ground[0], mid: row.ground[1], high: row.ground[2], rock: row.ground[2 + 1], accent: row.ground[4] },
    splat: row.splat, prop: row.prop, propDensity: row.propDensity, tree: row.tree, fog: row.fog, light: row.light,
    weather: { tint: row.tint, opacity: row.op }
  }))
);

export function subBiomesForContinent(continent: number): SubBiomeDef[] {
  return SUB_BIOMES.filter((sb) => sb.continent === continent);
}

export function subBiomeById(id: string): SubBiomeDef | null {
  return SUB_BIOMES.find((sb) => sb.id === id) ?? null;
}

/** The sub-biome that owns a monster with this habitat on this continent (each habitat maps to one sub-biome). */
export function subBiomeForHabitat(continent: number, habitat: string): SubBiomeDef {
  const list = subBiomesForContinent(continent);
  return list.find((sb) => sb.habitat === habitat) ?? list[0];
}

/** The sub-biome a monster type belongs to on its continent. */
export function subBiomeForMonster(continent: number, habitat: string): SubBiomeDef {
  return subBiomeForHabitat(continent, habitat);
}

function continentOfWorld(x: number, z: number): number {
  const col = Math.max(0, Math.min(2, Math.floor((x - WORLD.minX) / WORLD.contW)));
  const row = Math.max(0, Math.min(2, Math.floor((z - WORLD.minZ) / WORLD.contH)));
  return row * 3 + col;
}

/** Width of the soft material blend on each side of a sub-biome zone border (metres). */
export const SUB_BIOME_BLEND_METRES = 70;

/** Best Voronoi score (radius minus distance, with the same organic wobble as subBiomeIndexIn) for each sub-biome. */
function subBiomeScores(continent: number, lx: number, lz: number): number[] {
  const list = subBiomesForContinent(continent);
  const wob = 46 * Math.sin(lx * 0.0052 + continent * 1.7) * Math.cos(lz * 0.0048 - continent * 0.9) + 20 * Math.sin((lx + lz) * 0.011 + continent);
  const scores = new Array<number>(list.length).fill(-Infinity);
  for (let i = 0; i < list.length; i++) {
    const zs = list[i].zones;
    for (let j = 0; j < zs.length; j++) {
      const dz = zs[j];
      const d = Math.hypot(lx - dz.x, lz - dz.z) + wob;
      const score = dz.r - d;
      if (score > scores[i]) scores[i] = score;
    }
  }
  return scores;
}

/** Sub-biome index (0..4) at continent-local coordinates. Weighted Voronoi with a small organic wobble. */
export function subBiomeIndexIn(continent: number, lx: number, lz: number): number {
  const scores = subBiomeScores(continent, lx, lz);
  let best = 0;
  for (let i = 1; i < scores.length; i++) if (scores[i] > scores[best]) best = i;
  return best;
}

/** The two nearest sub-biomes and their material blend weights (a + b sum to 1). */
export interface SubBiomeBlend {
  /** The owning sub-biome index. */
  a: number;
  /** The neighbour sub-biome index (the second nearest). */
  b: number;
  /** Weight of a (0.5 at the border, 1 when 70 m or more inside). */
  wa: number;
  /** Weight of b (0.5 at the border, 0 when 70 m or more inside). */
  wb: number;
}

/**
 * Smooth material blend at a continent-local point: the nearest two sub-biome zones share the vertex weight inside
 * a band of SUB_BIOME_BLEND_METRES on each side of their border, so terrain materials never switch at a hard seam.
 */
export function subBiomeBlendAt(continent: number, lx: number, lz: number): SubBiomeBlend {
  const scores = subBiomeScores(continent, lx, lz);
  let a = 0, b = 1;
  if (scores[b] > scores[a]) { a = 1; b = 0; }
  for (let i = 2; i < scores.length; i++) {
    if (scores[i] > scores[a]) { b = a; a = i; } else if (scores[i] > scores[b]) b = i;
  }
  const edge = Math.max(0, scores[a] - scores[b]);
  const t = Math.min(1, edge / SUB_BIOME_BLEND_METRES);
  const wa = 0.5 + 0.5 * t;
  return { a, b, wa, wb: 1 - wa };
}

/** Sub-biome at a world point (the continent is the grid cell the point sits in). */
export function subBiomeAt(x: number, z: number): SubBiomeDef {
  const c = continentOfWorld(x, z);
  const centre = continentCenter(c);
  return subBiomesForContinent(c)[subBiomeIndexIn(c, x - centre.x, z - centre.z)];
}
