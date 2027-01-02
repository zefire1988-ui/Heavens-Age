// Continent zones. Each of the nine continents is a closed zone surrounded by sea. A hero never changes continent
// by walking; the teleport crystals in the citadels are the only way to cross between zones. Fast travel on the
// World Map stays inside the zone the hero is in. Respawn, dungeon enter/exit, arena return and the dungeon sigil
// all stay on the current continent.

/** Short rule line shown in the World Map and Teleport Crystal panels. */
export const ZONE_RULE_LINE = 'One continent, one zone. Crystals are the only way to cross.';
/** Refusal message when a player picks a town on another continent in World Map fast travel. */
export const OTHER_CONTINENT_TRAVEL_MESSAGE = 'Use a teleport crystal in a citadel to travel to another continent.';
/** Refusal message when a GM /teleport would leave the current continent. */
export const GM_ZONE_TELEPORT_MESSAGE = 'GM teleport stays in your current continent. Use a teleport crystal to cross zones.';

/** Fast travel rule: the town must be in the hero's current zone and must have been visited on foot. Null means allowed. */
export function fastTravelRefusal(fromContinent: number, townContinent: number, visited: boolean): string | null {
  if (townContinent !== fromContinent) return OTHER_CONTINENT_TRAVEL_MESSAGE;
  if (!visited) return 'Visit this town on foot before using fast travel.';
  return null;
}

/** Nearest town on the given continent (respawn stays in its zone). Null only if that continent has no towns. */
export function nearestTownInZone<T extends { continent: number; x: number; z: number }>(towns: readonly T[], x: number, z: number, continent: number): T | null {
  let best: T | null = null;
  let bestD = Infinity;
  for (let i = 0; i < towns.length; i++) {
    const t = towns[i];
    if (t.continent !== continent) continue;
    const d = (t.x - x) ** 2 + (t.z - z) ** 2;
    if (d < bestD) { bestD = d; best = t; }
  }
  return best;
}
