// Shared wilderness layout for every town: named hunting grounds outside the 150 m town clear area, the dirt
// roads that lead out of each gate, and the signpost text for each gate. Pure data and distance helpers only, so
// the world build, the game spawner, the map panels and the tests all use the same rules.
import { CONTINENTS, TOWN_PLACES, townWorld } from '../../shared/constants';
import { TOWN_FLATS } from '../../shared/world-data';
import { EXIT_DIRECTIONS, roadStartRadius, type ExitDirId } from '../world/townGates';
import { townEdgeRadius } from './spawnRules';

export interface WildPackMember { dx: number; dz: number; level: number; }
export interface WildPack {
  /** World position of the pack centre and of each member (already spread into a small 2-3 member pack). */
  x: number; z: number;
  members: { x: number; z: number; level: number }[];
}
export interface HuntingGround {
  id: string; townId: string; townName: string; name: string;
  dir: ExitDirId; dx: number; dz: number;
  /** Distance of the ground centre from the town centre (metres); packs sit 18 m before and after it. */
  distance: number; /** Distance of the ground centre beyond the town's built-up edge (metres). */ edgeDistance: number; radius: number;
  levelMin: number; levelMax: number;
  x: number; z: number;
  packs: WildPack[];
}
export interface RoadPlan { dir: ExitDirId; dx: number; dz: number; startR: number; endR: number; }
export interface SignEntry { townId: string; dir: ExitDirId; line1: string; line2: string; }

/** Pack layout inside one hunting ground: 18 m apart so a new hero can fight one pack at a time. */
export const PACK_SPACING = 18;
export const PACK_SIZES: readonly number[] = [2, 3, 2];
const PACK_LATERAL: readonly number[] = [-4, 4, 0];
const MEMBER_OFFSETS: readonly [number, number][] = [[-1.6, 0.2], [1.6, 0.2], [0, -1.8]];
/** Every hunting ground centre sits this far beyond the built-up edge: packs land 159-195 m beyond it (outside the 150 m clear ring). */
export const HUNTING_GROUND_EDGE_DISTANCE = 177;
/** Kept as the old name for the edge distance (it is no longer measured from the town centre). */
export const HUNTING_GROUND_DISTANCE = HUNTING_GROUND_EDGE_DISTANCE;
/** Radius reserved for a hunting ground: random spawns never appear inside it. */
export const HUNTING_GROUND_RADIUS = 24;
/** Normal monsters within this distance of any town are starter monsters only: no elites or champions. */
export const STARTER_ZONE_RADIUS = 250;

const GROUND_NAMES: readonly string[] = [
  'Frostpine Glade', 'Rimefield Meadows',
  'Whisperleaf Grove', 'Mosshollow Fen',
  'Lanternmire Fen', 'Gloomreed Marsh',
  'Goldgrass Rise', 'Sunmane Basin',
  'Blueice Hollow', 'Rimewatch Fields',
  'Cinderfall Steps', 'Ashfall Flats',
  'Galecliff Shore', 'Saltwatch Downs',
  'Moonwell Dunes', 'Palmveil Oasis',
  'Stardust Terrace', 'Fallstar Meadow'
];

/** Builds the deterministic hunting ground for one town: 3 small packs on the south road, levels base..base+2. */
function makeHuntingGround(index: number): HuntingGround {
  const place = TOWN_PLACES[index];
  const pos = townWorld(place.ox, place.oz, place.continent);
  const c = CONTINENTS[place.continent];
  const levelMin = c.levels[0], levelMax = Math.min(c.levels[0] + 2, c.levels[1]);
  const dir = EXIT_DIRECTIONS[0]; // south road
  const edge = townEdgeRadius({ x: pos.x, z: pos.z, capital: place.capital });
  const centreDistance = edge + HUNTING_GROUND_EDGE_DISTANCE;
  const gx = pos.x + dir.dx * centreDistance, gz = pos.z + dir.dz * centreDistance;
  const packs: WildPack[] = [];
  for (let p = 0; p < PACK_SIZES.length; p++) {
    const along = centreDistance + (p - 1) * PACK_SPACING;
    const lateral = PACK_LATERAL[p];
    const px = pos.x + dir.dx * along + (-dir.dz) * lateral;
    const pz = pos.z + dir.dz * along + dir.dx * lateral;
    const level = Math.min(levelMax, levelMin + p);
    const count = PACK_SIZES[p];
    const members: { x: number; z: number; level: number }[] = [];
    for (let k = 0; k < count; k++) {
      const off = MEMBER_OFFSETS[k];
      members.push({ x: px + off[0], z: pz + off[1], level });
    }
    packs.push({ x: px, z: pz, members });
  }
  return {
    id: `hg_${place.id}`, townId: place.id, townName: place.name, name: GROUND_NAMES[index] ?? `${place.name} Hunting Ground`,
    dir: dir.id, dx: dir.dx, dz: dir.dz,
    distance: centreDistance, edgeDistance: HUNTING_GROUND_EDGE_DISTANCE, radius: HUNTING_GROUND_RADIUS,
    levelMin, levelMax, x: gx, z: gz, packs
  };
}

/** One hunting ground per town, in TOWN_PLACES order. */
export const HUNTING_GROUNDS: readonly HuntingGround[] = TOWN_PLACES.map((_, i) => makeHuntingGround(i));

/** Hunting ground of one town (defensive: all towns have one). */
export function huntingGroundForTown(townId: string): HuntingGround | null {
  return HUNTING_GROUNDS.find((g) => g.townId === townId) ?? null;
}

/** Hunting grounds on one continent. */
export function huntingGroundsForContinent(continent: number): HuntingGround[] {
  return HUNTING_GROUNDS.filter((g) => TOWN_PLACES.find((p) => p.id === g.townId)?.continent === continent);
}

/** Nearest hunting ground to a point (used for signpost text). */
export function nearestHuntingGround(x: number, z: number): HuntingGround {
  let best = HUNTING_GROUNDS[0], bd = Infinity;
  for (const g of HUNTING_GROUNDS) {
    const dx = g.x - x, dz = g.z - z, d = dx * dx + dz * dz;
    if (d < bd) { bd = d; best = g; }
  }
  return best;
}

/** True when a point lies inside any hunting ground reserve (random spawns stay out of these circles). */
export function inHuntingGroundReserve(x: number, z: number, margin = 0): boolean {
  for (const g of HUNTING_GROUNDS) {
    const dx = x - g.x, dz = z - g.z, r = g.radius + margin;
    if (dx * dx + dz * dz < r * r) return true;
  }
  return false;
}

/** Radius of the starter-monster zone around a town: built-up edge + 250 m (covers the edge+159..195 m hunting packs). */
export function starterZoneRadius(town: { x: number; z: number; capital?: boolean }): number {
  return townEdgeRadius(town) + STARTER_ZONE_RADIUS;
}

/** Town whose starter zone contains (x, z), else null. */
export function starterTownAt(x: number, z: number) {
  for (const t of TOWN_FLATS) {
    const r = starterZoneRadius(t);
    const dx = x - t.x, dz = z - t.z;
    if (dx * dx + dz * dz <= r * r) return t;
  }
  return null;
}

/** Starter monster level band at a town: the town's continent start level up to +2. */
export function starterLevelBand(town: { continent?: number } | null): { min: number; max: number } {
  if (!town || town.continent === undefined || !CONTINENTS[town.continent]) return { min: 1, max: 3 };
  const c = CONTINENTS[town.continent];
  return { min: c.levels[0], max: Math.min(c.levels[0] + 2, c.levels[1]) };
}

/** Road length plan for each of the four exits: every road runs at least 90 m past the gate apron. */
export const MIN_ROAD_LENGTH = 90;
export function roadPlans(townId: string, capital: boolean): RoadPlan[] {
  const ground = huntingGroundForTown(townId);
  const startR = roadStartRadius(capital);
  const groundEnd = ground ? ground.distance + ground.radius - 4 : 0;
  return EXIT_DIRECTIONS.map((d) => ({
    dir: d.id, dx: d.dx, dz: d.dz, startR,
    endR: d.id === ground?.dir ? Math.max(startR + MIN_ROAD_LENGTH, groundEnd) : startR + MIN_ROAD_LENGTH
  }));
}

/** Signpost text for each gate of a town: the road name and the nearest hunting ground with its level band. */
export function signEntriesFor(townId: string): SignEntry[] {
  const place = TOWN_PLACES.find((p) => p.id === townId);
  if (!place) return [];
  const pos = townWorld(place.ox, place.oz, place.continent);
  return EXIT_DIRECTIONS.map((d) => {
    const gateX = pos.x + d.dx * (roadStartRadius(place.capital) + 2), gateZ = pos.z + d.dz * (roadStartRadius(place.capital) + 2);
    const ground = nearestHuntingGround(gateX, gateZ);
    return {
      townId, dir: d.id, line1: `${d.label} Road`,
      line2: `${ground.name} \u00b7 Lv ${ground.levelMin}\u2013${ground.levelMax}`
    };
  });
}

/** All signpost entries (18 towns x 4 gates). */
export const ALL_SIGN_ENTRIES: readonly SignEntry[] = TOWN_PLACES.flatMap((p) => signEntriesFor(p.id));
