// Click / tap target lock: pure helpers shared by the game loop and the tests. No THREE, no per-frame allocations.
// The game locks the basic attack on a live monster: the hero chases it until it is inside the basic attack reach,
// then faces it and calls basicAttack() again and again until it dies or the player cancels.
import { BASIC_ATTACKS } from '../../shared/jobs';

/** A locked target farther away than this (metres) ends the lock. */
export const LOCK_MAX_DISTANCE = 45;
/** The closest the hero ever chases to: never closer than this, so melee heroes do not walk into the body. */
export const LOCK_REACH_MIN = 3.4;

/** The distance at which the hero stops and swings at a locked monster, using the job's own basic attack range. */
export function lockReach(jobId: string, mobRadius: number): number {
  const basic = BASIC_ATTACKS[jobId] ?? BASIC_ATTACKS.adventurer;
  return Math.max(LOCK_REACH_MIN, basic.range + mobRadius + 0.8);
}

export type LockEndReason = 'dead' | 'gone' | 'far' | 'hero-dead';

/** Frame check for an active lock. Returns why it must end, or null while the lock stays valid. */
export function lockEndReason(targetAlive: boolean, targetAttached: boolean, distance: number, heroAlive: boolean): LockEndReason | null {
  if (!heroAlive) return 'hero-dead';
  if (!targetAlive) return 'dead';
  if (!targetAttached) return 'gone';
  if (!(distance <= LOCK_MAX_DISTANCE)) return 'far';
  return null;
}

/** Reused scratch object for one chase step (filled in place: the lock allocates nothing per frame). */
export interface ChaseStep { x: number; z: number; mx: number; mz: number; moving: boolean; inReach: boolean; yaw: number; }

/**
 * One frame of the lock chase, recomputed from the current target position every call.
 * In reach: the hero holds position and faces the target (yaw). Out of reach: the step goes straight at the target
 * and stops on the reach circle. The caller feeds x/z through the normal collision and bounds path (moveHero).
 */
export function stepLockChase(heroX: number, heroZ: number, targetX: number, targetZ: number, reach: number, speed: number, dt: number, out: ChaseStep): ChaseStep {
  const dx = targetX - heroX, dz = targetZ - heroZ;
  const d = Math.hypot(dx, dz);
  out.yaw = d > 0.0001 ? Math.atan2(dx, dz) : 0;
  if (d <= reach || d < 0.0001) {
    out.x = heroX; out.z = heroZ; out.mx = 0; out.mz = 0; out.moving = false; out.inReach = true;
    return out;
  }
  const inv = 1 / d;
  out.mx = dx * inv; out.mz = dz * inv;
  const step = Math.min(d - reach, Math.max(0, speed * dt));
  out.x = heroX + out.mx * step; out.z = heroZ + out.mz * step;
  out.moving = step > 0; out.inReach = false;
  return out;
}
