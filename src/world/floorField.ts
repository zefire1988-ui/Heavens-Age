// Walkable floor height field for a town or citadel, sampled from the real drawn meshes.
//
// Bug it fixes: the hero root height used only terrain + the logical town/citadel floor (townFloorAt), so standing
// on or next to raised drawn floor geometry (citadel gate steps, monument plinths, daises, ramps, bridges, plazas)
// pushed the feet down to the base floor and the legs sank into the slab. This module builds, once per town at
// load, a 0.5 m grid of the top drawn standing surface (a top-down sample of every upward-facing triangle of the
// town root, which is the same result as a downward raycast at each cell centre, only much cheaper).
// Per frame the hero queries exactly one grid cell: no mesh raycast, no allocation.
import * as THREE from 'three';
import { groundHeight, townFloorAt } from '../../shared/world-data';

/** Grid cell size in metres. */
export const FLOOR_CELL = 0.5;
/** Stair step reference and maximum height that snaps down cleanly (gate stairs are 0.15 m, the rock shelf 0.4 m). */
export const STEP_LIMIT = 0.45;
/** Drops up to this height snap down (stairs); bigger drops fall under gravity and land cleanly. */
export const FALL_STEP = 0.45;
/** Maximum drawn ledge the hero can step up onto. Real stairs are 0.15 m and the rock shelf 0.4 m; the citadel
 *  gatehouse sits on a drawn 0.8 m stone plinth and is the only way through the gate on all nine citadels, so the
 *  climb limit must cover it or the gate would act as a wall. House plinths (1.35 m), stalls and walls still block. */
export const CLIMB_LIMIT = 0.85;
/** Highest drawn standing surface above the base ground that the field records. Roofs and lintels above this are
 *  overhead geometry, not floor, and must not block a passage below them. */
export const FLOOR_MAX_RISE = 3.2;
/** Upward-facing triangle filter: faces steeper than ~53 degrees are not floor. */
export const FLOOR_MIN_NY = 0.6;
/** Surfaces steeper than ~41 degrees are recorded but marked not standable (they act as walls). */
export const FLOOR_STAND_NY = 0.75;
/** Ignore tiny upward faces (poles, trims, lamp caps) so they do not block a grid cell. */
export const FLOOR_MIN_AREA = 0.05;
/** Downward acceleration used only for stepping off a high platform edge (m/s^2). */
export const FLOOR_GRAVITY = 20;

export interface FloorSample { height: number; standable: boolean; }
export interface FallState { vy: number; grounded: boolean; }
export interface FloorMoveResult {
  x: number; z: number; blocked: boolean;
  hasSample: boolean; height: number; standable: boolean;
  /** Grid cell reads this move cost: 1 on open ground, at most 3 when sliding along a wall. */
  reads: number;
}

/** A precomputed walkable height grid. `height` is the drawn top surface (or the terrain base when none is drawn),
 *  `standable` is 1 for a walkable surface and 0 for a steep face that acts as a wall. */
export class FloorField {
  readonly minX: number; readonly minZ: number; readonly maxX: number; readonly maxZ: number;
  readonly cell: number; readonly cols: number; readonly rows: number;
  readonly height: Float32Array;
  readonly standable: Uint8Array;
  /** Instrumentation: one `sample()` call reads one grid cell and never touches a mesh again. */
  cellReads = 0;
  /** Instrumentation: build-time mesh triangles visited (not per frame). */
  triangles = 0;
  /** Instrumentation: per-frame mesh raycasts. Always 0. */
  meshLookups = 0;

  constructor(minX: number, minZ: number, cols: number, rows: number, cell: number, height: Float32Array, standable: Uint8Array) {
    this.minX = minX; this.minZ = minZ; this.cell = cell; this.cols = cols; this.rows = rows;
    this.maxX = minX + cols * cell; this.maxZ = minZ + rows * cell;
    this.height = height; this.standable = standable;
  }

  contains(x: number, z: number): boolean {
    return x >= this.minX && x < this.maxX && z >= this.minZ && z < this.maxZ;
  }

  /** Cell index for a world point, clamped to the grid. */
  cellIndex(x: number, z: number): number {
    let ix = Math.floor((x - this.minX) / this.cell);
    let iz = Math.floor((z - this.minZ) / this.cell);
    if (ix < 0) ix = 0; else if (ix >= this.cols) ix = this.cols - 1;
    if (iz < 0) iz = 0; else if (iz >= this.rows) iz = this.rows - 1;
    return iz * this.cols + ix;
  }

  /** Centre of a cell (used by tests to compare with drawn surface samples). */
  cellCenter(ix: number, iz: number): { x: number; z: number } {
    return { x: this.minX + (ix + 0.5) * this.cell, z: this.minZ + (iz + 0.5) * this.cell };
  }

  /** One grid read: height + standable flag of the cell that contains (x, z). Writes into `out` when given so the
   *  per-frame call allocates nothing. */
  sample(x: number, z: number, out: FloorSample = { height: 0, standable: true }): FloorSample {
    const i = this.cellIndex(x, z);
    out.height = this.height[i];
    out.standable = this.standable[i] === 1;
    this.cellReads++;
    return out;
  }
}

/**
 * Builds the walkable height field for one town or citadel root (positioned in world coordinates).
 * `half` is the half-size of the square built-up area around (cx, cz) that is sampled.
 */
export function buildFloorField(root: THREE.Object3D, cx: number, cz: number, half: number, ty = 0, cell = FLOOR_CELL): FloorField {
  root.updateMatrixWorld(true);
  const cols = Math.round((half * 2) / cell);
  const rows = cols;
  const minX = cx - half, minZ = cz - half;
  const count = cols * rows;
  const base = new Float32Array(count);
  // Base ground under every cell. Inside the town plateau radius (52 m) worldHeight is exactly the plateau height
  // (see worldHeight in shared/world-data.ts), so only the outer ring needs the full terrain function.
  let maxBase = -Infinity, minBase = Infinity;
  for (let iz = 0; iz < rows; iz++) {
    const z = minZ + (iz + 0.5) * cell;
    for (let ix = 0; ix < cols; ix++) {
      const x = minX + (ix + 0.5) * cell;
      const dx = x - cx, dz = z - cz;
      const b = dx * dx + dz * dz <= 52 * 52 ? ty + townFloorAt(x, z) : groundHeight(x, z);
      base[iz * cols + ix] = b;
      if (b > maxBase) maxBase = b;
      if (b < minBase) minBase = b;
    }
  }
  const top = new Float32Array(count).fill(-Infinity);
  const topNy = new Float32Array(count);
  // Conservative whole-field bounds: the outer ring of the grid can follow steep terrain, so use the lowest base
  // for the lower bound and the highest base for the ceiling. The exact per-cell band is checked in the cell loop.
  const ceil = maxBase + FLOOR_MAX_RISE + 0.001;
  const floor = minBase - 4; // anything below this is underground and can never be a standing surface

  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), nrm = new THREE.Vector3();
  const inDecor = (o: THREE.Object3D): boolean => { let p: THREE.Object3D | null = o; while (p && p !== root) { if (p.userData && p.userData.decor) return true; p = p.parent; } return false; };
  let triangles = 0;

  root.traverse((o: any) => {
    if (!o.isMesh || !o.geometry) return;
    if (o.userData && o.userData.noFloor) return;
    if (inDecor(o)) return; // NPCs, festival lanterns and banners are props, not floor
    const mat = Array.isArray(o.material) ? o.material[0] : o.material;
    if (mat && mat.transparent && (mat.opacity ?? 1) < 0.9) return; // glass, water, glow planes
    const geo = o.geometry as THREE.BufferGeometry;
    const pos = geo.attributes.position as THREE.BufferAttribute | undefined;
    if (!pos || pos.count < 3) return;
    const idx = geo.index;
    const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
    const m = o.matrixWorld;
    for (let t = 0; t < triCount; t++) {
      const i0 = idx ? idx.getX(t * 3) : t * 3;
      const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
      a.fromBufferAttribute(pos, i0).applyMatrix4(m);
      b.fromBufferAttribute(pos, i1).applyMatrix4(m);
      c.fromBufferAttribute(pos, i2).applyMatrix4(m);
      const minY = Math.min(a.y, b.y, c.y), maxY = Math.max(a.y, b.y, c.y);
      if (minY > ceil || maxY < floor) continue;
      e1.subVectors(b, a); e2.subVectors(c, a); nrm.crossVectors(e1, e2);
      const len = nrm.length();
      if (len < 1e-9) continue;
      const ny = Math.abs(nrm.y) / len;
      if (ny < FLOOR_MIN_NY) continue;
      triangles++;
      const minTx = Math.min(a.x, b.x, c.x), maxTx = Math.max(a.x, b.x, c.x);
      const minTz = Math.min(a.z, b.z, c.z), maxTz = Math.max(a.z, b.z, c.z);
      if (maxTx < minX || minTx > minX + cols * cell || maxTz < minZ || minTz > minZ + rows * cell) continue;
      const area2 = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z);
      if (Math.abs(area2) < 1e-9) continue; // vertical in plan view
      // Reject tiny props (poles, trim, lamp caps) by their footprint area in plan view.
      if (len * 0.5 < FLOOR_MIN_AREA) continue;
      const inv = 1 / area2;
      let ix0 = Math.floor((minTx - minX) / cell - 0.5) - 1, ix1 = Math.ceil((maxTx - minX) / cell - 0.5) + 1;
      let iz0 = Math.floor((minTz - minZ) / cell - 0.5) - 1, iz1 = Math.ceil((maxTz - minZ) / cell - 0.5) + 1;
      if (ix0 < 0) ix0 = 0; if (iz0 < 0) iz0 = 0; if (ix1 >= cols) ix1 = cols - 1; if (iz1 >= rows) iz1 = rows - 1;
      for (let iz = iz0; iz <= iz1; iz++) {
        const pz = minZ + (iz + 0.5) * cell;
        const row = iz * cols;
        for (let ix = ix0; ix <= ix1; ix++) {
          const px = minX + (ix + 0.5) * cell;
          const w1 = ((px - a.x) * (c.z - a.z) - (c.x - a.x) * (pz - a.z)) * inv;
          const w2 = ((b.x - a.x) * (pz - a.z) - (px - a.x) * (b.z - a.z)) * inv;
          const w0 = 1 - w1 - w2;
          if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
          const y = w0 * a.y + w1 * b.y + w2 * c.y;
          const k = row + ix;
          const b0 = base[k];
          if (y > b0 + FLOOR_MAX_RISE || y < b0 - 0.5) continue;
          if (y > top[k] + 1e-6) { top[k] = y; topNy[k] = ny; }
        }
      }
    }
  });

  const height = new Float32Array(count);
  const standable = new Uint8Array(count);
  for (let k = 0; k < count; k++) {
    const b0 = base[k];
    const t = top[k];
    // A drawn surface close to or slightly below the logical base (terrain-following slabs on a curved terrain) is
    // still the drawn top the hero must stand on; only cells with no drawn surface use the base height.
    if (t > b0 - 0.5 && t <= b0 + FLOOR_MAX_RISE) {
      height[k] = t;
      standable[k] = topNy[k] >= FLOOR_STAND_NY ? 1 : 0;
    } else {
      height[k] = b0;
      standable[k] = 1;
    }
  }
  const field = new FloorField(minX, minZ, cols, rows, cell, height, standable);
  field.triangles = triangles;
  return field;
}

/** First field that contains the point, or null when the point is outside every built-up area. */
export function pickFloorField(fields: FloorField[], x: number, z: number): FloorField | null {
  for (let i = 0; i < fields.length; i++) if (fields[i].contains(x, z)) return fields[i];
  return null;
}

/** Drop of the service NPC figure's soles below the NPC group origin: the human rig hangs its feet plane at
 *  -NPC_MODEL_FEET_Y inside the group. seatNpcsOnFloor lifts the group by this much so the soles rest on the floor. */
export const NPC_MODEL_FEET_Y = 0.9 - 1.35 / 2;

/** Puts every service NPC's feet on the drawn floor height at the NPC's world (x, z). Runs once at town build. */
export function seatNpcsOnFloor(
  npcs: { x: number; z: number; y: number; group?: THREE.Object3D }[],
  fields: FloorField[],
  groundAt: (x: number, z: number) => number
): void {
  const sample: FloorSample = { height: 0, standable: true };
  for (const n of npcs) {
    const g = n.group;
    if (!g || !g.parent) continue;
    const f = pickFloorField(fields, n.x, n.z);
    const floorY = f ? f.sample(n.x, n.z, sample).height : groundAt(n.x, n.z);
    g.position.y = floorY - g.parent.position.y + NPC_MODEL_FEET_Y;
    n.y = floorY;
  }
}

/** Drawn floor height at a point: the field's cell height inside a town, else terrain + logical floor. */
export function walkableHeight(field: FloorField | null, x: number, z: number): number {
  if (!field) return groundHeight(x, z);
  return field.sample(x, z).height;
}

/** True when the hero's feet can enter a cell at his current height: the surface must be standable and at most
 *  `climbLimit` above his feet. Lower ground is always enterable (the hero steps down or falls). */
export function canStep(sample: FloorSample, feetY: number, climbLimit = CLIMB_LIMIT): boolean {
  return sample.standable && sample.height <= feetY + climbLimit + 1e-6;
}

const _sampleA: FloorSample = { height: 0, standable: true };
const _sampleB: FloorSample = { height: 0, standable: true };
const _sampleC: FloorSample = { height: 0, standable: true };

/**
 * Horizontal move across a floor field with wall blocking and sliding.
 * Writes into `out` (no allocation). Open ground is one grid read; if the direct move hits a wall higher than the
 * climb limit it tries the X-only and Z-only moves and slides along the wall (2 or 3 reads, never a raycast).
 * `out.hasSample` is true when the sample of the final cell is fresh and can be reused for the vertical update.
 */
export function stepOnFloor(field: FloorField, x: number, z: number, nx: number, nz: number, feetY: number, out: FloorMoveResult, climbLimit = CLIMB_LIMIT): FloorMoveResult {
  out.reads = 0;
  out.blocked = false;
  out.hasSample = false;
  const direct = field.sample(nx, nz, _sampleA);
  out.reads = 1;
  if (canStep(direct, feetY, climbLimit)) {
    out.x = nx; out.z = nz;
    out.hasSample = true; out.height = direct.height; out.standable = direct.standable;
    return out;
  }
  out.blocked = true;
  if (Math.abs(nx - x) > 1e-9) {
    const sx = field.sample(nx, z, _sampleB);
    out.reads++;
    if (canStep(sx, feetY, climbLimit)) {
      out.x = nx; out.z = z;
      out.hasSample = true; out.height = sx.height; out.standable = sx.standable;
      return out;
    }
  }
  if (Math.abs(nz - z) > 1e-9) {
    const sz = field.sample(x, nz, _sampleC);
    out.reads++;
    if (canStep(sz, feetY, climbLimit)) {
      out.x = x; out.z = nz;
      out.hasSample = true; out.height = sz.height; out.standable = sz.standable;
      return out;
    }
  }
  // Fully blocked: stay on the current cell; the caller samples it once for the vertical update.
  out.x = x; out.z = z;
  return out;
}

/**
 * Vertical update for the hero's feet after a move or while standing:
 * - surface no higher than the climb limit: enter it (stairs, ramps, low steps, the 0.8 m gatehouse plinth);
 * - surface higher than the climb limit (or not standable): a wall; do not climb;
 * - within the step limit above the surface (or on it): snap the feet to it (stairs, ramps, stepping down one stair);
 * - lower than that: fall under gravity and land exactly on the surface.
 */
export function applyFloorSurface(sample: FloorSample, feetY: number, dt: number, state: FallState, stepLimit = STEP_LIMIT, climbLimit = CLIMB_LIMIT, gravity = FLOOR_GRAVITY): number {
  if (!sample.standable) return feetY;
  const top = sample.height;
  if (top > feetY + climbLimit + 1e-6) return feetY;
  if (top >= feetY - stepLimit - 1e-6) {
    state.vy = 0; state.grounded = true;
    return top;
  }
  state.grounded = false;
  state.vy -= gravity * dt;
  let ny = feetY + state.vy * dt;
  if (ny <= top) { state.vy = 0; state.grounded = true; return top; }
  return ny;
}
