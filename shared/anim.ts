// Battle animation timing shared by the rig, the game loop and the tests. Engine-agnostic and allocation-free.
// A one-shot combat clip is split into phases (windup, active, recovery) with timestamps. Gameplay (damage, slash
// VFX, blade trail, hit-stop) reads the same timestamps the rig animates with, so they always agree.

export interface ClipPhases {
  windupEnd: number;   // anticipation ends
  activeStart: number; // the active window opens: blade trail and swing VFX start
  contact: number;     // the strike lands: damage, hit flash and hit-stop happen here
  activeEnd: number;   // the active window closes: recovery starts, dodge may cancel again
  chain: number;       // earliest progress where a buffered attack press starts the next swing
  end: number;
}

/** Clip lengths in seconds. */
export const ATTACK_DUR = 0.44;      // hero melee swing
export const CAST_DUR = 0.5;          // hero cast
export const MOB_ATTACK_DUR = 0.42;   // monster swing

/** Phase timestamps as progress 0..1. */
export const ATTACK_PHASES: ClipPhases = { windupEnd: 0.2, activeStart: 0.2, contact: 0.42, activeEnd: 0.6, chain: 0.6, end: 1 };
export const RANGED_PHASES: ClipPhases = { windupEnd: 0.18, activeStart: 0.18, contact: 0.36, activeEnd: 0.54, chain: 0.6, end: 1 };
export const CAST_PHASES: ClipPhases = { windupEnd: 0.25, activeStart: 0.25, contact: 0.44, activeEnd: 0.72, chain: 0.85, end: 1 };

/** Blend timings in seconds: fast ease-in to a swing, slower release back to idle / locomotion. */
export const BLEND_IN = 0.07;
export const BLEND_OUT = 0.24;
/** Exponential time constants that reach 90 % in BLEND_IN and release 95 % in BLEND_OUT. */
export const BLEND_IN_TAU = BLEND_IN / Math.log(10);
export const BLEND_OUT_TAU = BLEND_OUT / Math.log(20);

/** Seconds a queued attack press waits for the chain point and the attack cooldown. */
export const ATTACK_BUFFER = 0.45;

/** Hit-stop lengths in seconds. Hit-stop freezes the attack pose and the victim reaction, never input or timers. */
export const HITSTOP = { light: 0.04, crit: 0.06, heavy: 0.1, finisher: 0.12 };

/** Number of swing shapes: 0 diagonal cut, 1 overhead cleave, 2 rising backhand, 3 slash, 4 cross slash. */
export const SWING_SHAPES = 5;

/** Chained swings walk this order, so the first attacks show the slash and the cross slash, then the classic cuts. */
const SWING_ROTATION = [3, 4, 0, 1, 2] as const;

/** Swing shape for a chain count. Negative counts wrap safely. */
export function swingVariant(chain: number): number {
  const i = ((Math.trunc(chain) % SWING_SHAPES) + SWING_SHAPES) % SWING_SHAPES;
  return SWING_ROTATION[i];
}

/** One swing shape: clip length in seconds and its phase timestamps (progress 0..1). */
export interface SwingClip { dur: number; phases: ClipPhases; }

// Per-shape phase tables. Each shape has a slightly different length and tempo, so repeated swings never read as one
// looped motion. Contact sits inside the active window; chain sits at or after the active window closes.
const OVERHEAD_PHASES: ClipPhases = { windupEnd: 0.22, activeStart: 0.22, contact: 0.44, activeEnd: 0.66, chain: 0.66, end: 1 };
const BACKHAND_PHASES: ClipPhases = { windupEnd: 0.18, activeStart: 0.18, contact: 0.40, activeEnd: 0.58, chain: 0.58, end: 1 };
// Slash: one fast diagonal sweep from high on the right side down across the body to the lower left.
export const SLASH_PHASES: ClipPhases = { windupEnd: 0.22, activeStart: 0.22, contact: 0.58, activeEnd: 0.76, chain: 0.76, end: 1 };
// Cross slash: two sweeps in quick sequence that cross in front of the hero (upper left to lower right, then upper
// right to lower left). Contact is the first sweep crossing the front of the hero; the second sweep follows inside
// the same active window, so the blade trail draws both arcs.
export const CROSS_PHASES: ClipPhases = { windupEnd: 0.14, activeStart: 0.14, contact: 0.34, activeEnd: 0.90, chain: 0.92, end: 1 };

/** All swing shapes by variant id (index = swingVariant value). Module constant, read without allocation. */
export const SWING_CLIPS: readonly SwingClip[] = [
  { dur: ATTACK_DUR, phases: ATTACK_PHASES },
  { dur: 0.46, phases: OVERHEAD_PHASES },
  { dur: 0.42, phases: BACKHAND_PHASES },
  { dur: 0.40, phases: SLASH_PHASES },
  { dur: 0.58, phases: CROSS_PHASES }
];

/** Clip length and phase table for a swing variant. Out-of-range ids wrap safely. */
export function swingClip(variant: number): SwingClip {
  const i = ((Math.trunc(variant) % SWING_SHAPES) + SWING_SHAPES) % SWING_SHAPES;
  return SWING_CLIPS[i];
}

/** True while progress p is inside the active window of a clip. */
export function inActive(p: number, ph: ClipPhases): boolean {
  return p >= ph.activeStart && p < ph.activeEnd;
}

/** True once a clip's progress has reached its contact frame. */
export function reachedContact(p: number, ph: ClipPhases): boolean {
  return p >= ph.contact;
}

/** Per-frame pose blend factor (0..1), frame-rate independent: active clip = fast ease-in, released = slow blend out. */
export function poseBlendK(dt: number, clipOn: boolean): number {
  if (dt <= 0) return 1;
  return 1 - Math.exp(-dt / (clipOn ? BLEND_IN_TAU : BLEND_OUT_TAU));
}

/** Fast-in, slow-out ease (used on the strike segment of every swing). */
export function easeOut3(k: number): number {
  if (k <= 0) return 0;
  if (k >= 1) return 1;
  const u = 1 - k;
  return 1 - u * u * u;
}

/**
 * Monster arm swing pose for attack progress p (added to the arm rotation.x in radians).
 * Negative raises the arm in the windup, positive slams it forward through the active window, then it eases back.
 */
export function mobSwingAngle(p: number): number {
  if (p <= 0 || p >= 1) return 0;
  if (p < ATTACK_PHASES.windupEnd) return -1.5 * easeOut3(p / ATTACK_PHASES.windupEnd);
  if (p < ATTACK_PHASES.contact + 0.08) return -1.5 + 2.25 * easeOut3((p - ATTACK_PHASES.windupEnd) / (ATTACK_PHASES.contact + 0.08 - ATTACK_PHASES.windupEnd));
  const u = (p - (ATTACK_PHASES.contact + 0.08)) / (1 - (ATTACK_PHASES.contact + 0.08));
  return 0.75 * (1 - u * u * (3 - 2 * u));
}

/** The contact time in seconds of a clip of length dur. */
export function contactTime(dur: number, ph: ClipPhases): number {
  return dur * ph.contact;
}
