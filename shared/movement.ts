// Hero ground movement speeds. 1 mph = 0.44704 m/s (the same conversion as shared/pets.ts).

/** Default moving speed on foot: 10 mph. The hero runs at this speed with stick, WASD and click/tap-to-move. */
export const HERO_RUN_MPH = 10;
export const HERO_RUN_MPS = HERO_RUN_MPH * 0.44704; // 4.4704 m/s = 16.093 km/h

/** Shift sprint: the same relative boost as before, now about 12.2 mph. */
export const HERO_SPRINT_MULT = 1.22;
export const HERO_SPRINT_MPH = HERO_RUN_MPH * HERO_SPRINT_MULT; // 12.2 mph
export const HERO_SPRINT_MPS = HERO_RUN_MPH * 0.44704 * HERO_SPRINT_MULT; // 5.453888 m/s
