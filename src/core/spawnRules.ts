// Open-world monster spawn rules shared by the game and its tests.
/** Monsters stay out of the built-up town/citadel area. The plateau is 52 m across and the citadel walls are 50 m
 *  from the centre, so 60 m keeps the spawn ring outside every town while still leaving room for the first pack. */
export const TOWN_SPAWN_EXCLUSION = 60;

/** True when (x, z) lies inside the no-spawn radius around any town centre. */
export function inTownSpawnExclusion(x: number, z: number, towns: readonly { x: number; z: number }[]): boolean {
  const r2 = TOWN_SPAWN_EXCLUSION * TOWN_SPAWN_EXCLUSION;
  for (let i = 0; i < towns.length; i++) {
    const dx = x - towns[i].x, dz = z - towns[i].z;
    if (dx * dx + dz * dz < r2) return true;
  }
  return false;
}
