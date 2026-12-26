// Graphics tier picker. Pure functions: no DOM, no browser globals, so tests run them directly.
// Three tiers are picked on load from the device (low / medium / high); ?perf=low|medium|high forces one.
import { QUALITY_PRESETS, type QualityName, type QualityTier } from './constants';

export interface DeviceHints {
  /** Touch input (a phone or tablet). */
  touch: boolean;
  /** Device pixel ratio. */
  dpr: number;
  /** Short side of the CSS viewport in pixels. */
  shortSide: number;
  /** navigator.hardwareConcurrency (0 when unknown). */
  cores: number;
  /** navigator.deviceMemory in GB (0 when unknown). */
  memoryGB: number;
  /** WebGL renderer string, lower case ('' when unknown). */
  gpu: string;
}

/** Phones never render above this device pixel ratio. */
export const PHONE_PIXEL_RATIO_CAP = 1.5;

export function isPhoneHints(h: DeviceHints): boolean {
  return h.touch && h.shortSide <= 900;
}

/** Picks low / medium / high from the device. Never returns ultra. */
export function pickQualityFromHints(h: DeviceHints): QualityTier {
  const gpu = (h.gpu || '').toLowerCase();
  // Software rasterisers (headless browsers, remote desktops, blocklisted GPUs) get the light tier.
  if (/swiftshader|llvmpipe|softpipe|software|basic render|swrast|microsoft basic/.test(gpu)) return 'low';
  if (isPhoneHints(h)) {
    // Small or old phone: low. Mid-range phone: medium. A phone never gets high by itself.
    if (h.cores > 0 && h.cores <= 4) return 'low';
    if (h.memoryGB > 0 && h.memoryGB <= 2) return 'low';
    if (/mali-4|mali-t[0-9]|adreno[^0-9]*(3\d\d|4\d\d|5\d\d|6[0-2]\d)|powervr sgx|tegra|videocore/.test(gpu)) return 'low';
    return 'medium';
  }
  // Desktop or console browser: high for a modern GPU, medium for a weak integrated one.
  if (h.cores > 0 && h.cores <= 3) return 'medium';
  if (h.memoryGB > 0 && h.memoryGB <= 4) return 'medium';
  return 'high';
}

/** The tier forced by ?perf=low|medium|high, or null when the query does not force one. */
export function forcedPerf(search: string): QualityTier | null {
  try {
    const v = new URLSearchParams(search).get('perf');
    if (v === 'low' || v === 'medium' || v === 'high') return v;
  } catch { /* ignore malformed query */ }
  return null;
}

/** What the load-time quality decision is based on: the URL query, the device, and the saved player choice. */
export interface QualityLoadInput {
  search: string;
  hints: DeviceHints;
  /** Saved preset from the player's save, or null on a new save. */
  saved?: QualityName | null;
  /** True when the player chose a preset in the menu (the choice is kept). */
  locked?: boolean;
}

/**
 * Resolves the tier to use on load. Priority: ?perf=low|medium|high > saved choice the player locked in the menu >
 * device pick. An unlocked saved value (old default) is replaced by the device pick.
 */
export function resolveQualityOnLoad(input: QualityLoadInput): QualityName {
  const forced = forcedPerf(input.search);
  if (forced) return forced;
  if (input.locked && input.saved && input.saved in QUALITY_PRESETS) return input.saved;
  return pickQualityFromHints(input.hints);
}

/** Pixel ratio for a preset: never above the preset value, and never above 1.5 on a phone. */
export function cappedPixelRatio(configured: number, dpr: number, phone: boolean): number {
  const device = dpr > 0 ? dpr : 1;
  const cap = phone ? Math.min(configured, PHONE_PIXEL_RATIO_CAP) : configured;
  return Math.max(0.5, Math.min(device, cap));
}

/** Phones skip MSAA; low tier skips it too (it renders below 1x). */
export function msaaFor(q: QualityName, phone: boolean): boolean {
  return QUALITY_PRESETS[q].msaa && !phone;
}
