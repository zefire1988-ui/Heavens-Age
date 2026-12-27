// Analytic walkable floor for the 500 m x 500 m citadel.
//
// No 500 x 500 m grid is sampled: one flat paved interior plane has a constant analytic height, and the few
// stepped/raised places (gate apron steps, terrace stairs, role-building thresholds) are closed-form checks.
// Per query the cost is one point-in-rectangle sweep over the fixed layout spec (constant size, no allocation).
// The four gate passages, outer aprons and steps are built into the rule, so every gate is walkable out and back.
import { groundHeight } from '../../shared/world-data';
import { FloorField, FLOOR_CELL, type FloorSample } from './floorField';
import {
  CITADEL_SPEC, CITADEL_APRON_END, CITADEL_FIELD_HALF, ROLE_BUILDINGS, TERRACES, COURT_PROPS,
  ROLE_DOOR, SERVICE_SHEDS, type RoleBuildingSpec, type TerraceSpec
} from '../../shared/citadelSpec';

export interface CitadelFloorOrigin { x: number; z: number; y: number; }

const PASSAGE_HALF = CITADEL_SPEC.gatePassageHalf;
const INNER_HALF = CITADEL_SPEC.innerHalf;
const HALF = CITADEL_SPEC.half;
const STEPS_END = CITADEL_APRON_END + CITADEL_SPEC.stepCount * CITADEL_SPEC.stepRun;

type Sample = FloorSample;

/** True when local point lies inside the axis-aligned rectangle around (cx, cz) with half extents (hx, hz). */
function inRect(lx: number, lz: number, cx: number, cz: number, hx: number, hz: number): boolean {
  return Math.abs(lx - cx) <= hx && Math.abs(lz - cz) <= hz;
}

/** Rotates a citadel-local offset into a building's local frame (inverse of Y rotation by yaw). */
function toLocalYaw(wx: number, wz: number, yaw: number): { x: number; z: number } {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return { x: wx * c - wz * s, z: wx * s + wz * c };
}

/** Walk-in role building: interior slab (+0.05 m) is walkable, walls block, the 2.0 m doorway stays open. */
function roleSample(def: RoleBuildingSpec, dx: number, dz: number, floor: number, out: Sample): boolean {
  const l = toLocalYaw(dx - def.x, dz - def.z, def.ry);
  const hw = def.w / 2, hd = def.d / 2;
  if (Math.abs(l.x) > hw || Math.abs(l.z) > hd) return false;
  const wall = ROLE_DOOR.wall;
  // Open front doorway (no lintel): full wall thickness plus a small outside threshold.
  if (Math.abs(l.x) <= ROLE_DOOR.half && l.z >= hd - wall - 0.02 && l.z <= hd + 0.22) {
    out.height = floor + ROLE_DOOR.floorLift; out.standable = true;
    return true;
  }
  // Interior room behind the walls.
  if (Math.abs(l.x) <= hw - wall - 0.01 && Math.abs(l.z) <= hd - wall - 0.01) {
    out.height = floor + ROLE_DOOR.floorLift; out.standable = true;
    return true;
  }
  // Solid wall ring (front/side/back).
  out.height = floor + 3.0; out.standable = false;
  return true;
}

/** Terrace stairs: step i counts outward from the terrace edge; the top step is flush with the terrace. */
function stairHeight(T: TerraceSpec, baseTop: number, dx: number, dz: number): number | null {
  const rise = (T.top - baseTop) / T.stair.steps;
  const run = 0.6;
  const half = T.stair.width / 2;
  if (T.stair.side === 'south') {
    if (Math.abs(dx - T.stair.center) > half) return null;
    if (dz < T.z1 || dz > T.z1 + T.stair.steps * run) return null;
    const i = Math.min(T.stair.steps - 1, Math.floor((dz - T.z1) / run));
    return T.top - i * rise;
  }
  // East side stairs (between the lower and upper temple terraces).
  if (Math.abs(dz - T.stair.center) > half) return null;
  if (dx < T.x1 || dx > T.x1 + T.stair.steps * run) return null;
  const i = Math.min(T.stair.steps - 1, Math.floor((dx - T.x1) / run));
  return T.top - i * rise;
}

/** Samples the fixed citadel layout obstacles and terraces. Returns true when the point was handled. */
function interiorSample(dx: number, dz: number, floor: number, baseY: number, out: Sample): boolean {
  // Elevation terraces (upper before lower so the upper rect wins where they overlap).
  for (const id of ['templeHigh', 'templeLow', 'guild'] as const) {
    const T = TERRACES[id];
    const hall = T.hall;
    if (inRect(dx, dz, hall.x, hall.z, hall.w / 2 + 0.4, hall.d / 2 + 0.4)) {
      out.height = baseY + T.top + 1; out.standable = false; return true;
    }
  }
  const highStair = stairHeight(TERRACES.templeHigh, TERRACES.templeLow.top, dx, dz);
  if (highStair !== null) { out.height = baseY + highStair; out.standable = true; return true; }
  const U = TERRACES.templeHigh;
  if (inRect(dx, dz, (U.x0 + U.x1) / 2, (U.z0 + U.z1) / 2, (U.x1 - U.x0) / 2, (U.z1 - U.z0) / 2)) {
    out.height = baseY + U.top; out.standable = true; return true;
  }
  for (const id of ['guild', 'templeLow'] as const) {
    const T = TERRACES[id];
    const stair = stairHeight(T, floor - baseY, dx, dz);
    if (stair !== null) { out.height = baseY + stair; out.standable = true; return true; }
    if (inRect(dx, dz, (T.x0 + T.x1) / 2, (T.z0 + T.z1) / 2, (T.x1 - T.x0) / 2, (T.z1 - T.z0) / 2)) {
      out.height = baseY + T.top; out.standable = true; return true;
    }
  }
  // 13 walk-in role buildings.
  for (let i = 0; i < ROLE_BUILDINGS.length; i++) {
    const def = ROLE_BUILDINGS[i];
    if (Math.abs(dx - def.x) > def.w / 2 + def.d / 2 + 1 || Math.abs(dz - def.z) > def.w / 2 + def.d / 2 + 1) continue;
    if (roleSample(def, dx, dz, floor, out)) return true;
  }
  // Keep, chapel, solid service sheds.
  const keep = CITADEL_SPEC.keep;
  if (inRect(dx, dz, keep.x, keep.z, 9.0, 7.5)) { out.height = floor + 6; out.standable = false; return true; }
  const chapel = CITADEL_SPEC.chapel;
  if (inRect(dx, dz, chapel.x, chapel.z, 7.0, 7.5)) { out.height = floor + 4; out.standable = false; return true; }
  for (let i = 0; i < SERVICE_SHEDS.length; i++) {
    const s = SERVICE_SHEDS[i];
    if (s.kind !== 'barracks' && s.kind !== 'store') continue;
    const l = toLocalYaw(dx - s.x, dz - s.z, s.ry);
    if (Math.abs(l.x) <= s.w / 2 && Math.abs(l.z) <= s.d / 2) { out.height = floor + 2.0; out.standable = false; return true; }
  }
  // Grand court: central monument plinth, four market stalls, well and waystone (spaced, off the avenue lanes).
  const mon = COURT_PROPS.monument;
  if (Math.abs(dx) <= mon.hx && Math.abs(dz) <= mon.hz) { out.height = floor + 1.0; out.standable = false; return true; }
  for (let i = 0; i < COURT_PROPS.stalls.length; i++) {
    const st = COURT_PROPS.stalls[i];
    if (inRect(dx, dz, st.x, st.z, st.hx, st.hz)) { out.height = floor + 1.0; out.standable = false; return true; }
  }
  const well = COURT_PROPS.well;
  if (Math.hypot(dx - well.x, dz - well.z) <= well.r) { out.height = floor + 0.8; out.standable = false; return true; }
  const way = COURT_PROPS.waystone;
  if (Math.hypot(dx - way.x, dz - way.z) <= way.r) { out.height = floor + 1.0; out.standable = false; return true; }
  return false;
}

export class CitadelFloorField extends FloorField {
  /** Marker used by applyGateOpenings: the analytic field already carries its gate corridors. */
  readonly analytic = true;
  private readonly tx: number;
  private readonly tz: number;
  private readonly ty: number;

  constructor(origin: CitadelFloorOrigin) {
    super(origin.x - CITADEL_FIELD_HALF, origin.z - CITADEL_FIELD_HALF, 0, 0, FLOOR_CELL, new Float32Array(0), new Uint8Array(0));
    this.tx = origin.x; this.tz = origin.z; this.ty = origin.y;
    this.minX = origin.x - CITADEL_FIELD_HALF; this.maxX = origin.x + CITADEL_FIELD_HALF;
    this.minZ = origin.z - CITADEL_FIELD_HALF; this.maxZ = origin.z + CITADEL_FIELD_HALF;
  }

  contains(x: number, z: number): boolean {
    return Math.abs(x - this.tx) <= CITADEL_FIELD_HALF && Math.abs(z - this.tz) <= CITADEL_FIELD_HALF;
  }

  cellCenter(x: number, z: number): { x: number; z: number } {
    return { x, z };
  }

  /** One analytic query. Constant cost, no allocation when `out` is passed. */
  override sample(x: number, z: number, out: FloorSample = { height: 0, standable: true }): FloorSample {
    this.cellReads++;
    const dx = x - this.tx, dz = z - this.tz;
    const floor = this.ty + CITADEL_SPEC.floorY;
    const ax = Math.abs(dx), az = Math.abs(dz);
    // Gate corridors: the four cardinal exits, clear 8 m wide through the wall, apron and steps.
    const alongZ = ax <= PASSAGE_HALF && az > INNER_HALF;
    const alongX = az <= PASSAGE_HALF && ax > INNER_HALF;
    if (alongZ || alongX) {
      const r = alongZ ? az : ax;
      if (r <= HALF + CITADEL_SPEC.apronLength) { out.height = floor; out.standable = true; return out; }
      if (r <= STEPS_END) {
        const k = Math.min(CITADEL_SPEC.stepCount, Math.floor((r - (HALF + CITADEL_SPEC.apronLength)) / CITADEL_SPEC.stepRun) + 1);
        out.height = floor - k * CITADEL_SPEC.stepRise; out.standable = true; return out;
      }
      out.height = groundHeight(x, z); out.standable = true; return out;
    }
    // Paved interior square.
    if (ax <= INNER_HALF && az <= INNER_HALF) {
      if (interiorSample(dx, dz, floor, this.ty, out)) return out;
      out.height = floor; out.standable = true; return out;
    }
    // Curtain wall band (inside the outer face but outside the inner room, not a gate passage): solid.
    if (ax <= HALF && az <= HALF) {
      out.height = floor + 6; out.standable = false; return out;
    }
    // Outside the walls: open terrain.
    out.height = groundHeight(x, z); out.standable = true; return out;
  }
}

/** Builds the analytic field for a capital citadel at world origin (x, y = plateau, z). */
export function buildCitadelField(origin: CitadelFloorOrigin): CitadelFloorField {
  return new CitadelFloorField(origin);
}
