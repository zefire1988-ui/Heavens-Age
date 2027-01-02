// Continent coastlines. Every continent sits in one 4000 x 5000 m grid cell, but the land inside the cell has
// its own outline: headlands, bays, fjords, canyons or broken shores, with sea between it and its neighbours.
// The shape is a cheap closed-form field (a superellipse radius with a few fixed angular terms), so the terrain
// generator, the scenery scatter, the spawner, the map and the tests all read the same outline without arrays.
//
// Zones: every outline stops at least SEA_CHANNEL_HALF short of its cell edge, so every continent is an island
// with SEA_CHANNEL_MIN of open sea between it and any other continent. Walking cannot leave a zone: the sea is
// not walkable and clampWalkStep also refuses to enter another continent's grid cell.
import { WORLD, continentCenter } from './constants';

/** Sea level of the drawn water plane in world.ts (metres). Land edges stand above this. */
export const WATER_LEVEL = 1.4;
/** Lowest land height at the shore line: the beach shelf the hero can walk on. */
export const SHORE_HEIGHT = 2.8;
/** Sea bed depth away from the shore. */
export const SEA_BED_HEIGHT = -10;
/** Width of the shore fall-off into the sea and of the rise from the shore to the inland terrain (metres). */
export const SHORE_SLOPE = 90;
/** Radius (metres) of the guaranteed solid core that holds every town, gate, road, landmark, dungeon and boss. */
export const CORE_HALF_X = 1700;
export const CORE_HALF_Z = 1870;

interface ShapeDef {
  /** Superellipse exponent: higher is boxier, lower is rounder. */
  p: number;
  /** Base threshold of the outline in normalised cell units (1 = cell edge on the axes). */
  base: number;
  /** Angular harmonics [amplitude, frequency, phase]. */
  waves: readonly [number, number, number][];
  /** Headlands / peninsulas [angle, width, height]. */
  points: readonly [number, number, number][];
  /** Bays / fjords / fractures [angle, width, depth]. */
  bays: readonly [number, number, number][];
  /** Small high-frequency coast roughness. */
  rough: number;
  seed: number;
}

// Angles: 0 = east (+x), PI/2 = south (+z), -PI/2 = north (-z), PI = west (-x).
// Every outline is different and named for its theme in the comment.
const SHAPES: readonly ShapeDef[] = [
  { // 0 Vardfjell: fjord-cut shores, deep inlets on the east and west, jagged narrow headlands.
    p: 4.0, base: 0.94,
    waves: [[0.032, 3, 0.4], [0.024, 5, 1.1], [0.015, 7, 2.2], [0.010, 11, 0.3]],
    points: [[0.55, 0.28, 0.045], [-0.55, 0.28, 0.045], [2.6, 0.22, 0.04], [-2.6, 0.22, 0.04]],
    bays: [[0.0, 0.16, 0.11], [Math.PI, 0.20, 0.10], [Math.PI / 2, 0.12, 0.065], [-Math.PI / 2, 0.14, 0.06], [0.7, 0.07, 0.055], [-2.2, 0.06, 0.05]],
    rough: 0.020, seed: 101
  },
  { // 1 Sylvanor: one large rounded forested landmass with soft lobes and small coves.
    p: 3.8, base: 0.945,
    waves: [[0.042, 2, 0.9], [0.028, 3, 2.1], [0.014, 5, 0.2]],
    points: [[0.5, 0.35, 0.03], [2.9, 0.3, 0.03], [-2.3, 0.3, 0.025]],
    bays: [[1.9, 0.25, 0.045], [-0.6, 0.2, 0.04]],
    rough: 0.014, seed: 202
  },
  { // 2 Mirefen: drowned marsh, ragged tidal channels and many marshy lobes.
    p: 4.0, base: 0.94,
    waves: [[0.036, 4, 0.3], [0.032, 7, 1.7], [0.020, 9, 0.5], [0.014, 13, 2.4]],
    points: [[0.65, 0.18, 0.05], [2.7, 0.18, 0.05], [-1.9, 0.15, 0.04]],
    bays: [[0.2, 0.10, 0.07], [1.1, 0.09, 0.07], [2.2, 0.10, 0.06], [-2.5, 0.09, 0.06], [-1.1, 0.11, 0.07]],
    rough: 0.028, seed: 303
  },
  { // 3 Solmara: golden plains, broad smooth lobes and flat-topped mesa headlands.
    p: 4.2, base: 0.935,
    waves: [[0.03, 2, 2.7], [0.02, 3, 0.4], [0.01, 5, 1.3]],
    points: [[0.4, 0.25, 0.07], [-2.7, 0.22, 0.06], [1.7, 0.2, 0.06], [-1.3, 0.22, 0.05]],
    bays: [[2.4, 0.22, 0.045], [-0.3, 0.18, 0.05]],
    rough: 0.010, seed: 404
  },
  { // 4 Frostspine: glacier shelf, a broad northern ice front and calving bays in the south.
    p: 3.6, base: 0.94,
    waves: [[0.03, 2, -1.0], [0.02, 4, 0.6]],
    points: [[-Math.PI / 2, 0.5, 0.06], [-1.0, 0.3, 0.05], [-2.1, 0.3, 0.05], [0.2, 0.3, 0.05]],
    bays: [[1.4, 0.25, 0.06], [2.3, 0.2, 0.04], [-2.4, 0.2, 0.04]],
    rough: 0.016, seed: 505
  },
  { // 5 Emberreach: broken volcanic isle with a deep north-east bay and a hooked lava peninsula.
    p: 3.9, base: 0.94,
    waves: [[0.04, 3, 0.8], [0.025, 5, 2.6]],
    points: [[2.0, 0.3, 0.07], [-2.4, 0.25, 0.05], [0.2, 0.28, 0.055]],
    bays: [[-0.75, 0.22, 0.11], [2.6, 0.16, 0.07], [0.9, 0.15, 0.05]],
    rough: 0.022, seed: 606
  },
  { // 6 Stormreach: cliff coast, long spiky headlands and narrow storm-cut coves.
    p: 4.0, base: 0.94,
    waves: [[0.03, 4, 1.4], [0.02, 6, 0.7]],
    points: [[0.9, 0.28, 0.04], [-1.0, 0.28, 0.04], [2.25, 0.3, 0.04], [-2.8, 0.25, 0.04]],
    bays: [[0.35, 0.08, 0.06], [-0.55, 0.08, 0.06], [1.9, 0.08, 0.06], [2.55, 0.08, 0.06], [-2.0, 0.08, 0.06]],
    rough: 0.018, seed: 707
  },
  { // 7 Sah'Rim: red canyon desert, a stepped plateau cut by deep narrow canyon inlets.
    p: 4.4, base: 0.935,
    waves: [[0.025, 3, 1.9], [0.02, 5, 0.2], [0.012, 9, 1.1]],
    points: [[1.6, 0.35, 0.05], [-0.4, 0.3, 0.05], [2.9, 0.25, 0.05]],
    bays: [[0.8, 0.12, 0.095], [2.4, 0.10, 0.09], [-1.2, 0.11, 0.085], [-2.7, 0.09, 0.08], [0.1, 0.03, 0.06]],
    rough: 0.012, seed: 808
  },
  { // 8 Aetheris: floating star-broken isle: star arms split by deep radial fractures.
    p: 3.6, base: 0.94,
    waves: [[0.03, 3, 0.2], [0.03, 5, 1.5], [0.025, 8, 0.8]],
    points: [[0.75, 0.18, 0.05], [2.5, 0.18, 0.05], [-1.1, 0.18, 0.05]],
    bays: [[0.3, 0.06, 0.075], [1.15, 0.07, 0.06], [2.0, 0.06, 0.08], [2.9, 0.06, 0.06], [-0.7, 0.06, 0.08], [-1.6, 0.08, 0.06], [-2.4, 0.06, 0.07]],
    rough: 0.020, seed: 909
  }
];

const CELL_HALF_X = WORLD.contW / 2;
const CELL_HALF_Z = WORLD.contH / 2;
/** Highest outline threshold allowed: leaves at least (1 - 0.97) * 2000 = 60 m of sea to the cell edge on every side. */
const OUTLINE_MAX = 0.97;
/** Minimum open-sea distance (m) between any land and its cell border, and between any two continents (120 m). */
export const SEA_CHANNEL_HALF = Math.min(CELL_HALF_X, CELL_HALF_Z) * (1 - OUTLINE_MAX);
export const SEA_CHANNEL_MIN = SEA_CHANNEL_HALF * 2;

/** Gaussians are limited to +-3 sigma so distant features cost nothing and never overlap far away. */
function gauss(theta: number, centre: number, width: number): number {
  let d = theta - centre;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  const q = d / width;
  return Math.exp(-q * q);
}

/** Outline threshold T(theta) of a continent at local normalised coordinates (u, v). */
function outlineThreshold(def: ShapeDef, theta: number, u: number, v: number): number {
  let t = def.base;
  for (let i = 0; i < def.waves.length; i++) {
    const w = def.waves[i];
    t += w[0] * Math.cos(w[1] * theta + w[2]);
  }
  for (let i = 0; i < def.points.length; i++) {
    const f = def.points[i];
    t += f[2] * gauss(theta, f[0], f[1]);
  }
  for (let i = 0; i < def.bays.length; i++) {
    const f = def.bays[i];
    t -= f[2] * gauss(theta, f[0], f[1]);
  }
  // Small coast roughness from two cheap waves, unique to the continent seed.
  const s = def.seed * 0.001;
  t += def.rough * (Math.sin(u * 17.0 + s) * Math.cos(v * 13.0 + s * 1.7) + 0.5 * Math.sin((u + v) * 29.0 + s * 2.3));
  return t < 0.78 ? 0.78 : t > OUTLINE_MAX ? OUTLINE_MAX : t;
}

/**
 * Signed distance-like land field in metres at world (x, z). Positive on land, negative in the sea, about zero
 * at the shore. Cheap: one cell lookup, a power, two trig loops of fixed length.
 */
export function landFieldAt(x: number, z: number): number {
  const col = Math.max(0, Math.min(2, Math.floor((x - WORLD.minX) / WORLD.contW)));
  const row = Math.max(0, Math.min(2, Math.floor((z - WORLD.minZ) / WORLD.contH)));
  const c = row * 3 + col;
  const centre = continentCenter(c);
  const dx = x - centre.x, dz = z - centre.z;
  // Guaranteed solid core: holds every town, gate, road, hunting ground, landmark, dungeon and world boss.
  const cx = Math.abs(dx) / CORE_HALF_X, cz = Math.abs(dz) / CORE_HALF_Z;
  const coreF = Math.pow(cx * cx * cx * cx + cz * cz * cz * cz, 0.25);
  const coreD = (1 - coreF) * (CORE_HALF_X + CORE_HALF_Z) * 0.5;
  const def = SHAPES[c];
  const u = dx / CELL_HALF_X, v = dz / CELL_HALF_Z;
  const p = def.p;
  const f = Math.pow(Math.pow(Math.abs(u), p) + Math.pow(Math.abs(v), p), 1 / p);
  const theta = Math.atan2(v, u);
  const T = outlineThreshold(def, theta, u, v);
  const shapeD = (T - f) * (CELL_HALF_X + CELL_HALF_Z) * 0.5;
  return coreD > shapeD ? coreD : shapeD;
}

/** True when (x, z) is land of any continent. */
export function isLandAt(x: number, z: number): boolean {
  return landFieldAt(x, z) >= 0;
}

/** Grid cell (continent index) that contains (x, z). Same math as continentAt in shared/world-data.ts. */
function cellIndexAt(x: number, z: number): number {
  const col = Math.max(0, Math.min(2, Math.floor((x - WORLD.minX) / WORLD.contW)));
  const row = Math.max(0, Math.min(2, Math.floor((z - WORLD.minZ) / WORLD.contH)));
  return row * 3 + col;
}

/**
 * Clamps one walking step for a hero on `continent`. Writes the resulting x/z into `out` and returns it (no per-frame
 * allocation). Two rules: the sea is not walkable (the step stops at the shoreline and slides along it), and a walking
 * step can never enter another continent's grid cell (the zone border). Both checks are cheap closed-form lookups.
 */
export function clampWalkStep(continent: number, px: number, pz: number, nx: number, nz: number, out: { x: number; z: number }): { x: number; z: number } {
  out.x = nx; out.z = nz;
  if (landFieldAt(nx, nz) < 0 && landFieldAt(px, pz) >= 0) {
    if (landFieldAt(nx, pz) >= 0) out.z = pz;
    else if (landFieldAt(px, nz) >= 0) out.x = px;
    else { out.x = px; out.z = pz; }
  }
  // Zone border: walking can never cross into another continent's cell, even if a coastline ever reached it.
  if (cellIndexAt(out.x, out.z) !== continent) { out.x = px; out.z = pz; }
  return out;
}

/** The outline threshold for a continent at world angle/coord (used by the map raster). */
export function continentLandField(continent: number, x: number, z: number): number {
  const centre = continentCenter(continent);
  const dx = x - centre.x, dz = z - centre.z;
  // A point belongs to this continent's own shape even when it falls in a neighbouring cell when sampling a cell map.
  const col = Math.max(0, Math.min(2, Math.floor((x - WORLD.minX) / WORLD.contW)));
  const row = Math.max(0, Math.min(2, Math.floor((z - WORLD.minZ) / WORLD.contH)));
  if (row * 3 + col !== continent) {
    // Only the guaranteed core or this continent's own shape counts, never a neighbour's core.
    const cx = Math.abs(dx) / CORE_HALF_X, cz = Math.abs(dz) / CORE_HALF_Z;
    const coreF = Math.pow(cx * cx * cx * cx + cz * cz * cz * cz, 0.25);
    const coreD = (1 - coreF) * (CORE_HALF_X + CORE_HALF_Z) * 0.5;
    const def = SHAPES[continent];
    const u = dx / CELL_HALF_X, v = dz / CELL_HALF_Z;
    const f = Math.pow(Math.pow(Math.abs(u), def.p) + Math.pow(Math.abs(v), def.p), 1 / def.p);
    const shapeD = (outlineThreshold(def, Math.atan2(v, u), u, v) - f) * (CELL_HALF_X + CELL_HALF_Z) * 0.5;
    return Math.min(0, coreD > shapeD ? coreD : shapeD);
  }
  return landFieldAt(x, z);
}

/** Shape definition count (9 continents). */
export const CONTINENT_SHAPE_COUNT = SHAPES.length;
