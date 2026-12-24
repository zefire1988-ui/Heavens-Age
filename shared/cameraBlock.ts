// Camera collision against solid town and citadel buildings.
// Each building piece is stored as an oriented box that turns with the building around the Y axis,
// so the camera stops at the real wall face instead of an oversized axis-aligned box.
export interface CamBlocker {
  /** Box centre on the ground plane (world x, z). */
  cx: number;
  cz: number;
  /** Half extents along the box's own x and z axes. */
  hx: number;
  hz: number;
  /** cos / sin of the box yaw. */
  c: number;
  s: number;
  /** Bottom and top of the box in world y. */
  base: number;
  top: number;
}

/** True when a point is inside the box (plus a small margin), tested in the box's own rotated frame. */
export function blockerContains(b: CamBlocker, x: number, y: number, z: number, margin = 0.28): boolean {
  if (y > b.top + margin + 0.02 || y < b.base - margin - 0.02) return false;
  const dx = x - b.cx, dz = z - b.cz;
  // Rotate the offset back into the box's local frame: world = R(yaw) * local.
  const lx = dx * b.c - dz * b.s;
  const lz = dx * b.s + dz * b.c;
  return Math.abs(lx) < b.hx + margin && Math.abs(lz) < b.hz + margin;
}

/** True when any building box contains the point. */
export function anyBlockerContains(list: CamBlocker[], x: number, y: number, z: number, margin = 0.28): boolean {
  for (let i = 0; i < list.length; i++) if (blockerContains(list[i], x, y, z, margin)) return true;
  return false;
}

/** Builds a blocker from a mesh's world position, yaw and local bounding box (centre offset + half extents). */
export function makeBlocker(
  wx: number, wy: number, wz: number, yaw: number,
  hx: number, hy: number, hz: number,
  lx = 0, ly = 0, lz = 0
): CamBlocker {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return {
    cx: wx + lx * c + lz * s,
    cz: wz - lx * s + lz * c,
    hx, hz, c, s,
    base: wy + ly - hy,
    top: wy + ly + hy
  };
}
