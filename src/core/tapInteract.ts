// Tap / click pick for interaction. One pointer ray checks the NPCs and the citadel teleport crystals first;
// the caller then falls back to monsters and the ground. No per-frame work: only a short tap or click calls this.
import * as THREE from 'three';
import { COURT_PROPS } from '../../shared/citadelSpec';
import type { NpcInfo } from '../world/world';

/** Talk range of the NPC prompt (metres, ground distance from the hero). */
export const NPC_TALK_RANGE = 4.0;

/** One crystal on the current continent: its scene group, town and world ground position. */
export interface CrystalPick { group: THREE.Object3D; townId: string; x: number; z: number; }

/** Result of the pointer ray pick: `hit` is true when the ray touched an NPC or crystal (in range or not). */
export interface TapInteractPick { hit: boolean; npc: NpcInfo | null; crystal: CrystalPick | null; }

const _ndc = new THREE.Vector2();

/**
 * Casts one ray from the pointer screen point and returns the first NPC or crystal it hits.
 * A hit inside the prompt range returns that target. A hit outside the range returns `hit: true` with no target,
 * so the caller does nothing (no move order, no attack order). When no NPC or crystal is hit, `hit` is false.
 */
export function pickTapInteract(
  raycaster: THREE.Raycaster, camera: THREE.Camera, sx: number, sy: number,
  npcs: readonly NpcInfo[], crystals: readonly CrystalPick[],
  heroX: number, heroZ: number, width: number, height: number
): TapInteractPick {
  const miss: TapInteractPick = { hit: false, npc: null, crystal: null };
  if (!(width > 0) || !(height > 0)) return miss;
  const objects: THREE.Object3D[] = new Array(npcs.length + crystals.length);
  let n = 0;
  for (let i = 0; i < npcs.length; i++) objects[n++] = npcs[i].group;
  for (let i = 0; i < crystals.length; i++) objects[n++] = crystals[i].group;
  if (n === 0) return miss;
  raycaster.setFromCamera(_ndc.set((sx / width) * 2 - 1, -(sy / height) * 2 + 1), camera);
  const hits = raycaster.intersectObjects(objects, true);
  for (let h = 0; h < hits.length; h++) {
    const obj = hits[h].object;
    if (obj.userData && obj.userData.noPick) continue; // glow sprite or ground light pool is not a click target
    for (let o: THREE.Object3D | null = obj; o; o = o.parent) {
      for (let i = 0; i < npcs.length; i++) {
        if (o !== npcs[i].group) continue;
        const npc = npcs[i];
        const inRange = Math.hypot(npc.x - heroX, npc.z - heroZ) <= NPC_TALK_RANGE;
        return { hit: true, npc: inRange ? npc : null, crystal: null };
      }
      for (let i = 0; i < crystals.length; i++) {
        if (o !== crystals[i].group) continue;
        const c = crystals[i];
        const inRange = Math.hypot(c.x - heroX, c.z - heroZ) <= COURT_PROPS.teleportCrystal.interactRadius;
        return { hit: true, npc: null, crystal: inRange ? c : null };
      }
    }
  }
  return miss;
}
