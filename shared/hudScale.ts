// HUD scale: one factor for the whole main-screen HUD.
// The base factor follows the screen size (short side), so a small phone gets a small HUD,
// a large phone a little more, and a PC a comfortable size that is still below the old HUD.
// The player can then pick small / normal / large in Settings; the choice is saved with the hero.
export type HudScaleName = 'small' | 'normal' | 'large';
export const HUD_SCALE_NAMES: HudScaleName[] = ['small', 'normal', 'large'];
export const HUD_SCALE_PREF: Record<HudScaleName, number> = { small: 0.94, normal: 1.0, large: 1.06 };
export const HUD_SCALE_LABEL: Record<HudScaleName, string> = { small: 'Small', normal: 'Normal', large: 'Large' };
export const HUD_SCALE_MIN = 0.74;
export const HUD_SCALE_MAX = 1.0;

/** Base HUD scale from the screen size (short side, in CSS px). */
export function hudBaseScale(vw: number, vh: number): number {
  const s = Math.min(vw, vh);
  if (s < 360) return 0.76;
  if (s < 420) return 0.80;
  if (s < 600) return 0.85;
  if (s < 900) return 0.88;
  return 0.90;
}

/** Final HUD scale = screen base x player choice, kept inside [HUD_SCALE_MIN, HUD_SCALE_MAX]. */
export function hudScaleFor(vw: number, vh: number, pref: HudScaleName | string | undefined): number {
  const p = HUD_SCALE_PREF[(pref as HudScaleName)] ?? 1;
  const v = hudBaseScale(vw, vh) * p;
  return Math.round(Math.max(HUD_SCALE_MIN, Math.min(HUD_SCALE_MAX, v)) * 100) / 100;
}
