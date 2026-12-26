// VFX budgets and pure VFX rules (no DOM, no THREE) so tests run them directly.
// Every effect system reads its cap from the tier budget: low gets a cheap copy of every effect (fewer particles, fewer
// slots, no slow motion), medium and high add the rest. Nothing here creates render targets.
import type { QualityName } from './constants';

export interface VfxBudget {
  /** Hard cap on live particles in the one shared instanced particle system. */
  maxParticles: number;
  /** Multiplier on every requested particle count (burst, sparks, embers, smoke, mist). */
  burstScale: number;
  /** Simultaneous shockwave rings. */
  maxRings: number;
  /** Simultaneous blade trail ribbons (0 = no trail). */
  maxTrails: number;
  /** Samples per trail ribbon. */
  trailSegments: number;
  /** Seconds a trail sample lives (shorter = cheaper, tighter trail). */
  trailLife: number;
  /** Simultaneous ground decals (runes, fire, frost). */
  maxGround: number;
  /** Simultaneous hit flash sprites. */
  maxFlashes: number;
  /** Simultaneous slash arcs, beams and projectiles. */
  maxSlashes: number;
  maxBeams: number;
  maxProjectiles: number;
  /** Damage number popup slots. */
  maxPopups: number;
  /** Camera shake strength multiplier for this tier. */
  shake: number;
  /** Slow motion on big kills and boss deaths (never on low). */
  slowMo: boolean;
  /** Extra low-tier shortcut: fewer smoke/mist puffs per ground tick. */
  cheap: boolean;
}

export const VFX_BUDGETS: Record<QualityName, VfxBudget> = {
  low: {
    maxParticles: 140, burstScale: 0.35, maxRings: 3, maxTrails: 1, trailSegments: 6, trailLife: 0.14, maxGround: 1,
    maxFlashes: 2, maxSlashes: 3, maxBeams: 2, maxProjectiles: 3, maxPopups: 10, shake: 0.4, slowMo: false, cheap: true
  },
  medium: {
    maxParticles: 420, burstScale: 0.65, maxRings: 6, maxTrails: 1, trailSegments: 14, trailLife: 0.2, maxGround: 2,
    maxFlashes: 4, maxSlashes: 6, maxBeams: 5, maxProjectiles: 6, maxPopups: 24, shake: 0.75, slowMo: true, cheap: false
  },
  high: {
    maxParticles: 900, burstScale: 1.0, maxRings: 10, maxTrails: 2, trailSegments: 22, trailLife: 0.26, maxGround: 3,
    maxFlashes: 6, maxSlashes: 10, maxBeams: 8, maxProjectiles: 10, maxPopups: 40, shake: 1.0, slowMo: true, cheap: false
  },
  ultra: {
    maxParticles: 1100, burstScale: 1.15, maxRings: 12, maxTrails: 2, trailSegments: 26, trailLife: 0.28, maxGround: 4,
    maxFlashes: 8, maxSlashes: 12, maxBeams: 10, maxProjectiles: 12, maxPopups: 48, shake: 1.1, slowMo: true, cheap: false
  }
};

/** Hard ceiling on the particle pool allocation (sized once for the largest tier). */
export const VFX_MAX_POOL = 1100;

export function vfxBudget(tier: string | null | undefined): VfxBudget {
  return VFX_BUDGETS[(tier as QualityName) in VFX_BUDGETS ? (tier as QualityName) : 'high'];
}

/** Scales a requested particle count down to the tier budget (at least 1 when something was requested). */
export function scaleCount(count: number, budget: VfxBudget): number {
  if (!(count > 0)) return 0;
  return Math.max(1, Math.min(Math.round(count * budget.burstScale), budget.maxParticles));
}

export type SkillElement = 'fire' | 'frost' | 'holy' | 'nature' | 'arcane';

/** Picks the ground effect element of a skill from its vfx name, then from the hue of its colour. */
export function elementForSkill(vfx: string, color: number): SkillElement {
  const v = (vfx || '').toLowerCase();
  if (/fire|flame|ember|meteor|burn|inferno|pyro|sunfire|crimson/.test(v)) return 'fire';
  if (/frost|ice|glacier|snow|blizzard|winter|chill/.test(v)) return 'frost';
  if (/holy|light|gold|dawn|star|sun|celestial|judge|radiant/.test(v)) return 'holy';
  if (/nature|leaf|vine|storm|grove|wind/.test(v)) return 'nature';
  const r = ((color >> 16) & 255) / 255, g = ((color >> 8) & 255) / 255, b = (color & 255) / 255;
  const hue = (() => {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    if (d < 1e-4) return 0;
    if (mx === r) return ((g - b) / d + 6) % 6;
    if (mx === g) return (b - r) / d + 2;
    return (r - g) / d + 4;
  })() * 60;
  if (hue < 45 || hue >= 330) return 'fire';
  if (hue >= 170 && hue < 260) return 'frost';
  if (hue >= 70 && hue < 170) return 'nature';
  if (hue >= 260 && hue < 330) return 'arcane';
  return 'holy';
}

/** Blade length used by the trail, in weapon-local space (the blade models are unchanged; the trail only samples them). */
export function bladeTrailSpan(kind: string): { base: number; tip: number } {
  if (kind === 'vow') return { base: 0.74, tip: 2.52 };
  if (kind === 'sunblade') return { base: 0.72, tip: 2.24 };
  return { base: 0.68, tip: 2.18 }; // twin blades
}

/**
 * Slow motion timer driven by the real frame clock. Scale eases from the slow factor back to 1 and is exactly 1 once
 * the duration is over, so it never sticks. Triggering again takes the longer remaining time; it never stacks.
 */
export class SlowMoTimer {
  enabled: boolean;
  private remaining = 0;
  private duration = 0;
  private slowScale = 1;

  constructor(enabled = true) { this.enabled = enabled; }

  trigger(durationSec: number, scale: number): boolean {
    if (!this.enabled || !(durationSec > 0) || !(scale > 0) || scale >= 1) return false;
    if (durationSec >= this.remaining) {
      this.duration = durationSec;
      this.remaining = durationSec;
      this.slowScale = Math.min(0.95, Math.max(0.05, scale));
    }
    return true;
  }

  /** Advances by real seconds and returns the time scale for this frame (1 when inactive). */
  step(dt: number): number {
    if (this.remaining <= 0) return 1;
    if (dt > 0) {
      this.remaining -= dt;
      if (this.remaining <= 1e-6) { this.remaining = 0; return 1; }
    }
    return 1 - (1 - this.slowScale) * (this.remaining / this.duration);
  }

  get active(): boolean { return this.remaining > 0; }
  get scale(): number { return this.remaining <= 0 ? 1 : 1 - (1 - this.slowScale) * (this.remaining / this.duration); }
  get remainingSec(): number { return this.remaining; }
  get totalSec(): number { return this.duration; }
  setEnabled(on: boolean): void { this.enabled = on; if (!on) this.remaining = 0; }
  reset(): void { this.remaining = 0; }
}
