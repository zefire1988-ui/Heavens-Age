// Hero ground movement speeds. 1 mph = 0.44704 m/s (the same conversion as shared/pets.ts).

/** Default moving speed on foot: 20 mph. The hero runs at this speed with stick, WASD and click/tap-to-move. */
export const HERO_RUN_MPH = 20;
export const HERO_RUN_MPS = HERO_RUN_MPH * 0.44704; // 8.9408 m/s = 32.186 km/h

/** Desktop Shift sprint: the same relative boost as before, now 24.4 mph. On touch/mobile browsers moving auto-runs at HERO_RUN_MPS with no Shift. */
export const HERO_SPRINT_MULT = 1.22;
export const HERO_SPRINT_MPH = HERO_RUN_MPH * HERO_SPRINT_MULT; // 24.4 mph
export const HERO_SPRINT_MPS = HERO_RUN_MPH * 0.44704 * HERO_SPRINT_MULT; // 10.907776 m/s
