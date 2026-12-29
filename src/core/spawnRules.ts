// Open-world monster rules shared by the game and its tests: town spawning, the town safe zone and the
// boundary of that safe zone. All functions are pure distance checks and allocate nothing.
import { TOWN_FLATS, CAPITAL_PLATEAU } from '../../shared/world-data';
import { CITADEL_EDGE_RADIUS as SPEC_CITADEL_EDGE } from '../../shared/citadelSpec';

/** One foot in metres. 75 feet is the no-attack / no-kill ring width promised to the player: 22.86 m. */
export const FEET_TO_METRE = 0.3048;
export const SAFE_ZONE_WIDTH_FT = 75;
export const SAFE_ZONE_WIDTH = SAFE_ZONE_WIDTH_FT * FEET_TO_METRE;

/** Built-up edge radius of a capital citadel (outer face of the 500 m square curtain wall) and of a small town. */
export const CITADEL_EDGE_RADIUS = SPEC_CITADEL_EDGE;
/** Small towns: raised stone floor radius 42 m, outer field radius 48 m. The safe zone starts at the field edge. */
export const TOWN_FLOOR_RADIUS = 42;
export const TOWN_FIELD_RADIUS = 48;

/** Normal open-world monsters never spawn, and are removed on load and travel, within 150 m of a town's built-up edge. */
export const TOWN_CLEAR_RADIUS = 150;
/** Outer radius of the monster clear area around a town: built-up edge + 150 m. */
export function townClearRadius(town: TownCentre): number {
  return townEdgeRadius(town) + TOWN_CLEAR_RADIUS;
}

/** Minimal town description needed by the rules (a TownFlat or a TownDef both satisfy it). */
export interface TownCentre {
  x: number;
  z: number;
  capital?: boolean;
}

/** Radius of the built-up area of a town: the citadel wall for a capital, the field edge for a small town. */
export function townEdgeRadius(town: TownCentre): number {
  return town.capital ? CITADEL_EDGE_RADIUS : TOWN_FIELD_RADIUS;
}

/** Outer radius of the protected zone around a town: built-up edge + 75 ft ring. */
export function safeZoneRadius(town: TownCentre): number {
  return townEdgeRadius(town) + SAFE_ZONE_WIDTH;
}

/** Small-town tree keep-out radius. Capitals keep the whole plateau (CAPITAL_PLATEAU.r1) free of trees. */
export const TOWN_TREE_CLEAR_RADIUS = 90;

/**
 * True when (x, z) is in the tree-free zone of a town: no scattered tree may grow inside a citadel, on its walls
 * or on the open ground around them (the whole capital plateau), or inside the 90 m ring of a small town.
 */
export function inTownTreeClear(x: number, z: number, towns: readonly (TownCentre & { r1?: number })[] = TOWN_FLATS): boolean {
  for (let i = 0; i < towns.length; i++) {
    const t = towns[i]; const dx = x - t.x, dz = z - t.z;
    const r = t.capital ? (t.r1 ?? CAPITAL_PLATEAU.r1) : TOWN_TREE_CLEAR_RADIUS;
    if (dx * dx + dz * dz < r * r) return true;
  }
  return false;
}

/** True when (x, z) lies inside the no-spawn clear area (150 m from the built-up edge) around any town. */
export function inTownSpawnExclusion(x: number, z: number, towns: readonly TownCentre[] = TOWN_FLATS): boolean {
  for (let i = 0; i < towns.length; i++) {
    const dx = x - towns[i].x, dz = z - towns[i].z;
    const r = townClearRadius(towns[i]);
    if (dx * dx + dz * dz < r * r) return true;
  }
  return false;
}

/** True when (x, z) lies inside a town's protected zone: the built-up area plus the 75 ft ring around it. */
export function inTownSafeZone(x: number, z: number, towns: readonly TownCentre[] = TOWN_FLATS): boolean {
  for (let i = 0; i < towns.length; i++) {
    const t = towns[i];
    const dx = x - t.x, dz = z - t.z;
    const r = safeZoneRadius(t);
    if (dx * dx + dz * dz < r * r) return true;
  }
  return false;
}

/** True when a monster may step to (nx, nz) in the open world: it never enters a town safe zone. */
export function monsterMayStep(nx: number, nz: number, towns: readonly TownCentre[] = TOWN_FLATS): boolean {
  return !inTownSafeZone(nx, nz, towns);
}

/** True when open-world combat is allowed between the hero and a monster: neither may stand in a safe zone. */
export function openWorldEngageAllowed(heroX: number, heroZ: number, mobX: number, mobZ: number, towns: readonly TownCentre[] = TOWN_FLATS): boolean {
  return !inTownSafeZone(heroX, heroZ, towns) && !inTownSafeZone(mobX, mobZ, towns);
}

/** True when a normal monster spawn point is allowed: outside the 150 m town clear area. */
export function spawnPointAllowed(x: number, z: number, towns: readonly TownCentre[] = TOWN_FLATS): boolean {
  return !inTownSpawnExclusion(x, z, towns);
}
