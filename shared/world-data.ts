// Deterministic terrain math shared by the client, terrain worker and server.
import { CONTINENTS, TOWN_PLACES, WORLD, continentCenter } from './constants';
import { clamp, smoothstep, hash2 } from './rng';
import { CITADEL_SPEC } from './citadelSpec';
import { landFieldAt, SHORE_HEIGHT, SHORE_SLOPE, SEA_BED_HEIGHT } from './continentShapes';
import { subBiomeAt } from './biomes';

export interface TownFlat { x: number; z: number; y: number; r0: number; r1: number; id: string; continent: number; capital: boolean; }
/** Flat plateau radii: a capital plateau covers its whole 500 m square (corner 353.6 m) plus margin; small towns keep 52/100. */
export const CAPITAL_PLATEAU = { r0: 360, r1: 435 } as const;
export const SMALL_PLATEAU = { r0: 52, r1: 100 } as const;
export const TOWN_FLATS: TownFlat[] = TOWN_PLACES.map((t) => {
  const c = continentCenter(t.continent);
  const p = t.capital ? CAPITAL_PLATEAU : SMALL_PLATEAU;
  return { x: c.x + t.ox, z: c.z + t.oz, y: t.y, r0: p.r0, r1: p.r1, id: t.id, continent: t.continent, capital: t.capital };
});

// Raised stone floor inside towns and citadels, measured above the town plateau height t.y.
// The floor meshes in world.ts and citadel.ts are placed from these values, so the drawn floor top and
// the height the player stands on cannot drift apart.
export const TOWN_FLOOR_Y = 0.55;
export const CITADEL_FLOOR_Y = CITADEL_SPEC.floorY;
/** Legacy gate numbers derived from the shared spec (kept for importers of world-data). */
export const CITADEL_GATE = {
  radius: CITADEL_SPEC.half, halfW: 20, z0: CITADEL_SPEC.half,
  z1: CITADEL_SPEC.half + CITADEL_SPEC.apronLength, stepHalfW: 7, stepDepth: CITADEL_SPEC.stepRun,
  steps: CITADEL_SPEC.stepCount, stepRise: CITADEL_SPEC.stepRise
};

/** Height of the raised floor at (x, z) as an offset above the town plateau. Returns 0 outside towns. */
export function townFloorAt(x: number, z: number): number {
  for (let i = 0; i < TOWN_FLATS.length; i++) {
    const t = TOWN_FLATS[i]; const dx = x - t.x, dz = z - t.z;
    if (t.capital) {
      // One flat paved interior plane inside the 500 m square walls. Gate aprons, steps and the
      // interior obstacles are handled by the analytic citadel field (src/world/citadelField.ts).
      if (Math.abs(dx) <= CITADEL_SPEC.half && Math.abs(dz) <= CITADEL_SPEC.half) return CITADEL_FLOOR_Y;
    } else if (dx * dx + dz * dz <= 42 * 42) {
      return TOWN_FLOOR_Y;
    }
  }
  return 0;
}

/** Ground that the player, creatures and camera stand on: terrain height plus any raised town or citadel floor. */
export function groundHeight(x: number, z: number): number {
  return worldHeight(x, z) + townFloorAt(x, z);
}

/**
 * Height on the drawn terrain mesh inside one grid cell. The terrain worker splits each cell into the triangles
 * (a, c, b) and (b, c, d) with a = (0,0), b = (1,0), c = (0,1), d = (1,1); tx/tz are the position inside the cell
 * (0..1). Used so the hero stands on the visible terrain surface, not on the analytic height between grid points.
 */
export function sampleTerrainCell(a: number, b: number, c: number, d: number, tx: number, tz: number): number {
  return tx + tz <= 1 ? a + (b - a) * tx + (c - a) * tz : d + (c - d) * (1 - tx) + (b - d) * (1 - tz);
}

/** Terrain chunk edge in metres. Must match the chunk grid used by the terrain streaming in world.ts. */
export const TERRAIN_CHUNK = 200;

/** Mesh grid segments per chunk for each quality tier. Every chunk in a tier uses the same grid, so two adjacent
 *  chunks share the same world lattice points along their common edge and no crack or step can open between them.
 *  The low tier has 25 chunks x 12 x 12 x 2 = 7,200 terrain triangles (was 3,256 with mixed grids) and one draw call
 *  per chunk, so phone frame cost stays flat. */
export const TERRAIN_SEG: Record<'low' | 'medium' | 'high' | 'ultra', number> = { low: 12, medium: 16, high: 24, ultra: 28 };
export function terrainSegFor(quality: string): number {
  return TERRAIN_SEG[quality as keyof typeof TERRAIN_SEG] ?? TERRAIN_SEG.medium;
}

/**
 * Height of the drawn terrain triangle at (x, z) for a chunk grid of `seg` segments.
 * It uses the same world lattice origin, the same vertex heights (`worldHeight`) and the same triangle split
 * ((a, c, b) and (b, c, d)) as the terrain worker and the synchronous fallback builder, so trees, rocks, grass,
 * props and creatures placed with this value stand exactly on the visible mesh surface.
 */
export function terrainSurfaceY(x: number, z: number, seg: number = TERRAIN_SEG.medium): number {
  const step = TERRAIN_CHUNK / seg;
  const cx = Math.floor(x / TERRAIN_CHUNK), cz = Math.floor(z / TERRAIN_CHUNK);
  const ox = cx * TERRAIN_CHUNK, oz = cz * TERRAIN_CHUNK;
  let ix = Math.floor((x - ox) / step), iz = Math.floor((z - oz) / step);
  if (ix < 0) ix = 0; else if (ix >= seg) ix = seg - 1;
  if (iz < 0) iz = 0; else if (iz >= seg) iz = seg - 1;
  const x0 = ox + ix * step, z0 = oz + iz * step;
  const tx = (x - x0) / step, tz = (z - z0) / step;
  const a = worldHeight(x0, z0), b = worldHeight(x0 + step, z0);
  const c = worldHeight(x0, z0 + step), d = worldHeight(x0 + step, z0 + step);
  return sampleTerrainCell(a, b, c, d, tx, tz);
}

const NOISE_SEEDS = [11, 37, 73, 131, 197];

function vnoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function fbm2(x: number, y: number, seed: number, octaves = 4): number {
  let amp = 0.5, freq = 1, sum = 0, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += vnoise(x * freq, y * freq, seed + NOISE_SEEDS[i]) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

export function terrainNoise(x: number, z: number): number {
  return fbm2(x * 0.0016, z * 0.0016, 7, 3);
}

function rawContinentHeight(c: number, x: number, z: number): number {
  const d = CONTINENTS[c];
  const s = d.seed;
  const hills = fbm2(x * 0.0032, z * 0.0032, s, 4);
  const broad = fbm2(x * 0.0011, z * 0.0011, s + 91, 3);
  const ridgeRaw = fbm2(x * 0.0021, z * 0.0021, s + 17, 4);
  const ridge = Math.pow(1 - Math.abs(ridgeRaw * 2 - 1), 2.2);
  const edgeRidge = smoothstep(0.55, 0.9, Math.max(Math.abs(fbm2(x * 0.0014 + 11, z * 0.0014, s + 41, 3) - 0.5) * 2, 0));
  const base = d.baseHeight + (broad - 0.5) * d.hillAmp + (hills - 0.5) * d.hillAmp * 0.9 + ridge * d.ridgeAmp * (0.35 + edgeRidge * 0.65);
  // Each biome gets its own relief from the same four cheap noise fields (no extra noise calls).
  switch (c) {
    case 0: // Vardfjell: sharp glacial ridges and broken fjord highlands
      return base + (ridge - 0.3) * 10 + Math.max(0, hills - 0.62) * d.ridgeAmp * 0.35;
    case 1: // Sylvanor: soft rolling forest hills with broad green mounds
      return base * 0.92 + Math.sin(broad * Math.PI * 2) * 3 + (hills - 0.5) * 4;
    case 2: { // Mirefen: flat wetland broken by shallow bog pools that dip below the water line
      const pool = smoothstep(0.42, 0.64, broad) * smoothstep(0.30, 0.60, hills);
      return base - pool * 18;
    }
    case 3: { // Solmara: open gold plains with flat-topped mesas
      const mesa = smoothstep(0.60, 0.64, broad + (hills - 0.5) * 0.12);
      return base - 4 + mesa * 9;
    }
    case 4: // Frostspine: glacier shelves under sharp crevasse ridges
      return base + smoothstep(0.35, 0.55, broad) * 6 + ridge * d.ridgeAmp * 0.25;
    case 5: { // Emberreach: volcanic cones rising from ash flats
      const cone = Math.pow(Math.max(0, 1 - Math.abs(broad - 0.5) * 5.6), 2);
      return base + cone * 16;
    }
    case 6: { // Stormreach: stepped sea cliffs with flat terraces
      const stepped = broad * 0.35 + (Math.floor(broad * 5) / 5) * 0.65;
      return base + (stepped - broad) * d.hillAmp * 1.2;
    }
    case 7: { // Sah'Rim: red canyon plateau cut by narrow channels
      const cut = Math.pow(Math.max(0, 1 - Math.abs(hills - 0.5) * 7.5), 2);
      return base + smoothstep(0.48, 0.68, broad) * 8 - cut * 11;
    }
    default: // Aetheris: crystal spires and sharp star-broken peaks
      return base + Math.pow(ridge, 2.2) * d.ridgeAmp * 0.55 + Math.max(0, hills - 0.66) * 26;
  }
}

export function continentAt(x: number, z: number): number {
  const col = clamp(Math.floor((x - WORLD.minX) / WORLD.contW), 0, 2);
  const row = clamp(Math.floor((z - WORLD.minZ) / WORLD.contH), 0, 2);
  return row * 3 + col;
}

// Smooth world height with 200 m border blending between neighbouring cells and flat town plateaus. The border
// blend never joins two continents: every coastline stops at least SEA_CHANNEL_HALF short of its cell edge, and
// the landField branch below forces the sea bed there, so a sea channel of at least SEA_CHANNEL_MIN separates them.
export function worldHeight(x: number, z: number): number {
  const fx = clamp((x - WORLD.minX) / WORLD.contW, 0, 2.999999);
  const fz = clamp((z - WORLD.minZ) / WORLD.contH, 0, 2.999999);
  const col = Math.floor(fx), row = Math.floor(fz);
  const u = fx - col, v = fz - row;
  const b = 0.14;
  const wl = u < b ? (1 - u / b) * 0.5 : 0;
  const wr = u > 1 - b ? ((u - (1 - b)) / b) * 0.5 : 0;
  const wu = v < b ? (1 - v / b) * 0.5 : 0;
  const wd = v > 1 - b ? ((v - (1 - b)) / b) * 0.5 : 0;
  const wmX = 1 - wl - wr, wmZ = 1 - wu - wd;
  let h = 0;
  if (wmX > 0 && wmZ > 0) h += rawContinentHeight(row * 3 + col, x, z) * wmX * wmZ;
  if (wl > 0 && wmZ > 0) h += rawContinentHeight(row * 3 + Math.max(0, col - 1), x, z) * wl * wmZ;
  if (wr > 0 && wmZ > 0) h += rawContinentHeight(row * 3 + Math.min(2, col + 1), x, z) * wr * wmZ;
  if (wmX > 0 && wu > 0) h += rawContinentHeight(Math.max(0, row - 1) * 3 + col, x, z) * wmX * wu;
  if (wmX > 0 && wd > 0) h += rawContinentHeight(Math.min(2, row + 1) * 3 + col, x, z) * wmX * wd;
  if (wl > 0 && wu > 0) h += rawContinentHeight(Math.max(0, row - 1) * 3 + Math.max(0, col - 1), x, z) * wl * wu;
  if (wr > 0 && wu > 0) h += rawContinentHeight(Math.max(0, row - 1) * 3 + Math.min(2, col + 1), x, z) * wr * wu;
  if (wl > 0 && wd > 0) h += rawContinentHeight(Math.min(2, row + 1) * 3 + Math.max(0, col - 1), x, z) * wl * wd;
  if (wr > 0 && wd > 0) h += rawContinentHeight(Math.min(2, row + 1) * 3 + Math.min(2, col + 1), x, z) * wr * wd;

  // Coastline: land rises to the shore shelf, the sea outside falls below the water plane. The shore stays
  // walkable (at least SHORE_HEIGHT) and the sea bed is always under the water surface.
  const land = landFieldAt(x, z);
  if (land < 0) {
    const t = smoothstep(0, SHORE_SLOPE, -land);
    h = SHORE_HEIGHT + (SEA_BED_HEIGHT - SHORE_HEIGHT) * t;
  } else if (h < SHORE_HEIGHT) {
    const inland = smoothstep(0, 140, land);
    h = SHORE_HEIGHT + (h - SHORE_HEIGHT) * inland;
  }

  // Town plateaus.
  for (let i = 0; i < TOWN_FLATS.length; i++) {
    const t = TOWN_FLATS[i];
    const dx = x - t.x, dz = z - t.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < t.r1 * t.r1) {
      const d = Math.sqrt(d2);
      if (d < t.r1) {
        const w = 1 - smoothstep(t.r0, t.r1, d);
        h = h + (t.y - h) * w;
      }
    }
  }
  return h;
}

// Approximate ground normal from height samples. Used for slope checks, not every frame.
export function worldNormal(x: number, z: number, out: { x: number; y: number; z: number }): void {
  const e = 2.5;
  const hx = worldHeight(x + e, z) - worldHeight(x - e, z);
  const hz = worldHeight(x, z + e) - worldHeight(x, z - e);
  const nx = -hx, ny = 2 * e, nz = -hz;
  const len = Math.hypot(nx, ny, nz) || 1;
  out.x = nx / len; out.y = ny / len; out.z = nz / len;
}

export function slopeAt(x: number, z: number): number {
  const e = 3;
  const hx = worldHeight(x + e, z) - worldHeight(x - e, z);
  const hz = worldHeight(x, z + e) - worldHeight(x, z - e);
  return Math.min(1, Math.hypot(hx, hz) / (2 * e) * 0.6);
}

export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
export function hexToLinear(hex: number, out: [number, number, number]): void {
  out[0] = srgbToLinear(((hex >> 16) & 255) / 255);
  out[1] = srgbToLinear(((hex >> 8) & 255) / 255);
  out[2] = srgbToLinear((hex & 255) / 255);
}

// Ground color at a world point. Writes linear RGB into out.
export function groundColor(x: number, z: number, h: number, slope: number, out: [number, number, number], tmp: [number, number, number], tmp2: [number, number, number]): void {
  const c = CONTINENTS[continentAt(x, z)];
  const land = landFieldAt(x, z);
  if (land < 0) {
    // Sea bed: pale sand near the shore fading into the continent's deep water colour.
    const depth = clamp(-land / 90, 0, 1);
    hexToLinear(c.ground.sand, tmp); hexToLinear(c.sky.waterDeep, tmp2);
    out[0] = tmp[0] * 0.42 + (tmp2[0] - tmp[0] * 0.42) * depth;
    out[1] = tmp[1] * 0.42 + (tmp2[1] - tmp[1] * 0.42) * depth;
    out[2] = tmp[2] * 0.42 + (tmp2[2] - tmp[2] * 0.42) * depth;
    return;
  }
  const g = c.ground;
  const sb = subBiomeAt(x, z);
  const sg = sb.ground;
  const n = fbm2(x * 0.02, z * 0.02, c.seed + 5, 2);
  const band = clamp((h - c.baseHeight + 10) / (c.hillAmp * 1.3 + c.ridgeAmp * 0.45), 0, 1);
  // Sub-biome palette blended with the continent palette so each region reads clearly while keeping the biome base.
  const mix = 0.68 + (fbm2(x * 0.008, z * 0.008, c.seed + 71, 2) - 0.5) * 0.16;
  const pick = (base: number, local: number, atmp: [number, number, number], btmp: [number, number, number], dst: [number, number, number]): void => {
    hexToLinear(base, atmp); hexToLinear(local, btmp);
    dst[0] = atmp[0] + (btmp[0] - atmp[0]) * mix;
    dst[1] = atmp[1] + (btmp[1] - atmp[1]) * mix;
    dst[2] = atmp[2] + (btmp[2] - atmp[2]) * mix;
  };
  if (band < 0.45) {
    const t = band / 0.45;
    pick(g.low, sg.low, tmp, tmp2, out);
    pick(g.mid, sg.mid, tmp, tmp2, tmp);
    out[0] += (tmp[0] - out[0]) * t; out[1] += (tmp[1] - out[1]) * t; out[2] += (tmp[2] - out[2]) * t;
  } else {
    const t = (band - 0.45) / 0.55;
    pick(g.mid, sg.mid, tmp, tmp2, out);
    pick(g.high, sg.high, tmp, tmp2, tmp);
    out[0] += (tmp[0] - out[0]) * t; out[1] += (tmp[1] - out[1]) * t; out[2] += (tmp[2] - out[2]) * t;
  }
  // Rock on steep faces and patches.
  const rockMix = clamp((slope - 0.38) * 2.2 + (n > 0.64 ? (n - 0.64) * 2.2 : 0), 0, 0.88);
  if (rockMix > 0) {
    pick(g.rock, sg.rock, tmp, tmp2, tmp);
    out[0] += (tmp[0] - out[0]) * rockMix;
    out[1] += (tmp[1] - out[1]) * rockMix;
    out[2] += (tmp[2] - out[2]) * rockMix;
  }
  // Accent crystals / snow sparkle patches on high ground.
  const accMix = clamp((band - 0.82) * 1.8 + (n < 0.24 ? 0.2 : 0), 0, 0.65);
  if (accMix > 0) {
    pick(g.accent, sg.accent, tmp, tmp2, tmp);
    out[0] += (tmp[0] - out[0]) * accMix;
    out[1] += (tmp[1] - out[1]) * accMix;
    out[2] += (tmp[2] - out[2]) * accMix;
  }
  // Subtle world-space variation so large fields do not look flat.
  const v = 0.92 + (fbm2(x * 0.006, z * 0.006, c.seed + 31, 2) - 0.5) * 0.22;
  out[0] *= v; out[1] *= v; out[2] *= v;
}
