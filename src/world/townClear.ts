// Clear arrival spots in towns and citadels (respawn, fast travel, new hero spawn).
// Geometry is read from the drawn floor field and the camera blocker boxes built at town load; the search runs
// only on arrival (never per frame) and returns the first standable, unblocked spot on the south gate avenue.
import * as THREE from 'three';
import { makeBlocker, anyBlockerContains, type CamBlocker } from '../../shared/cameraBlock';
import { pickFloorField, type FloorField, type FloorSample } from './floorField';
import { CITADEL_SPEC } from '../../shared/citadelSpec';

export interface TownArrival { x: number; y: number; z: number }

/** Local offsets tried in order. The south gate avenue spot is clear in all nine citadels and all small towns. */
const CAP_SPAWN_Z = CITADEL_SPEC.spawnLocalZ;
export const TOWN_ARRIVAL_OFFSETS: readonly [number, number][] = [
  [0, CAP_SPAWN_Z], [0, CAP_SPAWN_Z - 4], [0, CAP_SPAWN_Z + 4], [0, CAP_SPAWN_Z - 10], [0, CAP_SPAWN_Z + 10],
  [3, CAP_SPAWN_Z], [-3, CAP_SPAWN_Z], [6, CAP_SPAWN_Z], [-6, CAP_SPAWN_Z],
  [0, 34], [0, 30], [0, 38], [0, 26], [0, 42], [0, 22], [0, 44],
  [3, 34], [-3, 34], [6, 34], [-6, 34], [10, 30], [-10, 30], [14, 34], [-14, 34],
  [20, 30], [-20, 30], [16, 20], [-16, 20], [0, 52], [0, 56], [0, 18],
  [0, CAP_SPAWN_Z - 20], [0, CAP_SPAWN_Z + 20], [8, CAP_SPAWN_Z], [-8, CAP_SPAWN_Z]
];

/** Collects tight boxes around the solid town and citadel buildings so the camera never sits inside a wall. */
export function collectCamBlockers(root: THREE.Object3D): CamBlocker[] {
  const out: CamBlocker[] = [];
  root.updateMatrixWorld(true);
  const wp = new THREE.Vector3();
  root.traverse((o) => {
    // Solid roof volumes (walk-in buildings): keep the camera out of roof slabs and ceilings.
    const vol = (o.userData as any).camRoof as { w: number; d: number; y0: number; y1: number } | undefined;
    if (vol) {
      const e = o.matrixWorld.elements;
      const yaw = Math.atan2(e[8], e[0]);
      o.getWorldPosition(wp);
      const hy = (vol.y1 - vol.y0) / 2, ly = (vol.y1 + vol.y0) / 2;
      out.push(makeBlocker(wp.x, wp.y, wp.z, yaw, vol.w / 2, hy, vol.d / 2, 0, ly, 0));
    }
    const mesh = o as THREE.Mesh;
    if (!(mesh as any).isMesh) return;
    // Merged citadel meshes carry the blocker boxes of every piece that was folded into them.
    const boxes = (o.userData as any).camBoxes as { x: number; y: number; z: number; yaw: number; hx: number; hy: number; hz: number; lx: number; ly: number; lz: number }[] | undefined;
    if ((o.userData as any).noCamBlock) {
      if (boxes) for (const b of boxes) out.push(makeBlocker(b.x, b.y, b.z, b.yaw, b.hx, b.hy, b.hz, b.lx, b.ly, b.lz));
      return;
    }
    const m = (mesh as any).material as THREE.Material | undefined;
    if (!m || (m as any).isSpriteMaterial) return;
    const geo = mesh.geometry as THREE.BufferGeometry;
    if (!geo.boundingBox) geo.computeBoundingBox();
    const bb = geo.boundingBox; if (!bb) return;
    const e = mesh.matrixWorld.elements;
    const yaw = Math.atan2(e[8], e[0]);
    const sx = Math.hypot(e[0], e[1], e[2]), sy = Math.hypot(e[4], e[5], e[6]), sz = Math.hypot(e[8], e[9], e[10]);
    const hx = (bb.max.x - bb.min.x) * 0.5 * sx, hy = (bb.max.y - bb.min.y) * 0.5 * sy, hz = (bb.max.z - bb.min.z) * 0.5 * sz;
    // Only pieces tall and wide enough to hide the hero: walls, houses, towers, monuments, statues.
    if (!isFinite(hx) || !isFinite(hy) || !isFinite(hz) || hy * 2 < 2.2 || Math.max(hx, hz) < 1.4) return;
    mesh.getWorldPosition(wp);
    const lx = (bb.max.x + bb.min.x) * 0.5 * sx, ly = (bb.max.y + bb.min.y) * 0.5 * sy, lz = (bb.max.z + bb.min.z) * 0.5 * sz;
    out.push(makeBlocker(wp.x, wp.y, wp.z, yaw, hx, hy, hz, lx, ly, lz));
  });
  return out;
}

/** First standable spot on the drawn floor that is not inside a building around (cx, cz). */
export function pickTownArrival(cx: number, cz: number, ty: number, field: FloorField | null, blockers: CamBlocker[]): TownArrival | null {
  if (!field) return null;
  const sample: FloorSample = { height: 0, standable: true };
  for (const [dx, dz] of TOWN_ARRIVAL_OFFSETS) {
    const x = cx + dx, z = cz + dz;
    if (!field.contains(x, z)) continue;
    field.sample(x, z, sample);
    if (!sample.standable || !Number.isFinite(sample.height)) continue;
    const y = sample.height;
    if (y < ty - 1 || y > ty + 4) continue;
    // Check the hero's feet/torso and head height against every wall box.
    if (anyBlockerContains(blockers, x, y + 0.5, z) || anyBlockerContains(blockers, x, y + 1.4, z)) continue;
    return { x, y, z };
  }
  return null;
}

/** True when the default camera boom from a spot at yaw/pitch is clear of every building (no wall between camera and hero). */
export function cameraBoomClear(spot: TownArrival, blockers: CamBlocker[], yaw = 0, pitch = 0.32, dist = 10.5): boolean {
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const lookY = spot.y + 2.05;
  const dirX = -Math.sin(yaw) * cp, dirY = sp, dirZ = -Math.cos(yaw) * cp;
  for (let i = 0; i <= 20; i++) {
    const f = i / 20;
    const px = spot.x + dirX * dist * f, py = lookY + dirY * dist * f, pz = spot.z + dirZ * dist * f;
    if (anyBlockerContains(blockers, px, py, pz)) return false;
  }
  return true;
}

/** Convenience for callers that hold floor fields rather than one field. */
export function pickTownArrivalIn(fields: FloorField[], cx: number, cz: number, ty: number, blockers: CamBlocker[]): TownArrival | null {
  const field = pickFloorField(fields, cx, cz) ?? fields[0] ?? null;
  return pickTownArrival(cx, cz, ty, field, blockers);
}
