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
  ROLE_DOOR, SERVICE_SHEDS, MANORS, manorContains, TRAINING_YARD_CENTER, MAGNOLIA_PLANTER_RADIUS,
  type RoleBuildingSpec, type TerraceSpec
} from '../../shared/citadelSpec';

export interface CitadelFloorOrigin { x: number; z: number; y: number; /** True for the first citadel (Vardfjell), which has manors along the avenues. */ manors?: boolean; }

const PASSAGE_HALF = CITADEL_SPEC.gatePassageHalf;
const HALF = CITADEL_SPEC.half;
const STEPS_END = CITADEL_APRON_END + CITADEL_SPEC.stepCount * CITADEL_SPEC.stepRun;
// Drawn footprints that the drawn floor and walls have but the wall spec does not: the gate aprons are 14 m wide
// and the outer steps 10 m wide (the passage is 8 m); the curtain-wall base course is 1.1 m thicker than the wall
// body; the corner towers and the south gatehouse towers have wider plinths that overlap the walkable square.
// The walk rules below use these drawn sizes so the hero never sinks into the apron, the steps or the wall bases.
const APRON_HALF = 7;
const STEP_HALF = 5;
const WALL_BASE_INNER = CITADEL_SPEC.wallCenter - (CITADEL_SPEC.wallThickness + 1.1) / 2; // 243.85 m
const WALL_BASE_OUTER = CITADEL_SPEC.wallCenter + (CITADEL_SPEC.wallThickness + 1.1) / 2; // 250.55 m
const CORNER_INNER = CITADEL_SPEC.wallCenter - 4.6; // 242.6 m: inner edge of the widest corner-tower plinth
const CORNER_SQ = 4.6; // corner-tower plinth half-size (square towers: w/2 + 0.6)
const CORNER_R = 5.4; // corner-tower plinth radius (round towers: r 4.3 x 1.24 plinth)
const SOUTH_TOWER_X1 = 17, SOUTH_TOWER_Z0 = 241.9, SOUTH_TOWER_Z1 = 253.3; // south gatehouse tower plinths
const PARAPET_Z0 = 0.48, PARAPET_Z1 = 0.08; // terrace back-edge parapet / trim strip around z1

/** True inside a corner-tower plinth (square or round, with the base batter). */
function inCornerTower(ax: number, az: number): boolean {
  const dx = Math.abs(ax - CITADEL_SPEC.wallCenter), dz = Math.abs(az - CITADEL_SPEC.wallCenter);
  return (dx <= CORNER_SQ && dz <= CORNER_SQ) || Math.hypot(dx, dz) <= CORNER_R;
}

/** True inside the two south gatehouse tower plinths (square or round, with the base plinth). They reach into the
 *  interior and over the apron flanks. */
function inSouthGateTower(ax: number, dz: number): boolean {
  return ax > PASSAGE_HALF && ax <= SOUTH_TOWER_X1 && dz >= SOUTH_TOWER_Z0 && dz <= SOUTH_TOWER_Z1;
}

/** Outer gate steps at radial distance r past the apron: step k is r in [apron + (k-1)*run, apron + k*run], top floor - k*rise. */
function outerStepHeight(r: number, floor: number, apronEnd: number): number {
  const k = Math.min(CITADEL_SPEC.stepCount, Math.floor((r - apronEnd) / CITADEL_SPEC.stepRun) + 1);
  return floor - k * CITADEL_SPEC.stepRise;
}

/** Terrace back-edge parapet / kerb strip: drawn stone above the terrace top, so it blocks instead of sinking. */
function onBackParapet(T: TerraceSpec, gapHalf: number, dx: number, dz: number): boolean {
  return dz >= T.z1 - PARAPET_Z0 && dz <= T.z1 + PARAPET_Z1 && dx >= T.x0 && dx <= T.x1 && Math.abs(dx - T.stair.center) >= gapHalf;
}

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
  // Terrace back-edge parapets and edge trim are drawn stone above the terrace top; block instead of sinking in.
  if (
    onBackParapet(TERRACES.guild, TERRACES.guild.stair.width / 2, dx, dz) ||
    onBackParapet(TERRACES.templeLow, TERRACES.templeLow.stair.width / 2, dx, dz) ||
    onBackParapet(TERRACES.templeHigh, 0, dx, dz)
  ) { out.height = floor + 6; out.standable = false; return true; }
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
  const cr = COURT_PROPS.teleportCrystal;
  if (Math.hypot(dx - cr.x, dz - cr.z) <= cr.r) { out.height = floor + 1.0; out.standable = false; return true; }
  return false;
}

export class CitadelFloorField extends FloorField {
  /** Marker used by applyGateOpenings: the analytic field already carries its gate corridors. */
  readonly analytic = true;
  private readonly tx: number;
  private readonly tz: number;
  private readonly ty: number;
  private readonly manors: boolean;

  constructor(origin: CitadelFloorOrigin) {
    super(origin.x - CITADEL_FIELD_HALF, origin.z - CITADEL_FIELD_HALF, 0, 0, FLOOR_CELL, new Float32Array(0), new Uint8Array(0));
    this.tx = origin.x; this.tz = origin.z; this.ty = origin.y; this.manors = !!origin.manors;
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
    const apronEnd = HALF + CITADEL_SPEC.apronLength;
    // South gatehouse tower plinths stand on the floor inside the wall and on the apron flanks outside it: solid.
    if (inSouthGateTower(ax, dz)) { out.height = floor + 6; out.standable = false; return out; }
    // Curtain-wall base course and gate foundation band: from the inner base face to the outer base face is solid,
    // except for the gate passages (checked first below).
    // Gate corridors and outer platforms. Through the wall the passage is 8 m wide; past the outer wall face the
    // drawn apron is 14 m wide and the drawn steps are 10 m wide, so the walkable platform matches the drawn stone.
    if (az > WALL_BASE_INNER) {
      if (ax <= PASSAGE_HALF) {
        if (az <= apronEnd) { out.height = floor; out.standable = true; return out; }
        if (az <= STEPS_END) { out.height = outerStepHeight(az, floor, apronEnd); out.standable = true; return out; }
        out.height = groundHeight(x, z); out.standable = true; return out;
      }
      if (az <= WALL_BASE_OUTER) { out.height = floor + 6; out.standable = false; return out; }
      if (az > HALF) {
        if (ax <= APRON_HALF && az <= apronEnd) { out.height = floor; out.standable = true; return out; }
        if (ax <= STEP_HALF && az <= STEPS_END) { out.height = outerStepHeight(az, floor, apronEnd); out.standable = true; return out; }
      }
    }
    if (ax > WALL_BASE_INNER) {
      if (az <= PASSAGE_HALF) {
        if (ax <= apronEnd) { out.height = floor; out.standable = true; return out; }
        if (ax <= STEPS_END) { out.height = outerStepHeight(ax, floor, apronEnd); out.standable = true; return out; }
        out.height = groundHeight(x, z); out.standable = true; return out;
      }
      if (ax <= WALL_BASE_OUTER) { out.height = floor + 6; out.standable = false; return out; }
      if (ax > HALF) {
        if (az <= APRON_HALF && ax <= apronEnd) { out.height = floor; out.standable = true; return out; }
        if (az <= STEP_HALF && ax <= STEPS_END) { out.height = outerStepHeight(ax, floor, apronEnd); out.standable = true; return out; }
      }
    }
    // Paved interior square, up to the inner face of the drawn curtain-wall base course.
    if (ax <= WALL_BASE_INNER && az <= WALL_BASE_INNER) {
      // Corner-tower plinths overlap the inner corners of the interior square: solid stone, not floor.
      if (ax > CORNER_INNER && az > CORNER_INNER) { out.height = floor + 6; out.standable = false; return out; }
      if (interiorSample(dx, dz, floor, this.ty, out)) return out;
      // First citadel (Vardfjell only) extras: the blue magnolia planter in the peg square and the manors.
      if (this.manors) {
        // Round stone ring planter and trunk: the whole circle blocks walking; the rest of the yard stays open.
        if (Math.hypot(dx - TRAINING_YARD_CENTER.x, dz - TRAINING_YARD_CENTER.z) <= MAGNOLIA_PLANTER_RADIUS) {
          out.height = floor + 0.8; out.standable = false; return out;
        }
        for (let i = 0; i < MANORS.length; i++) {
          if (manorContains(MANORS[i], dx, dz)) { out.height = floor + 8; out.standable = false; return out; }
        }
      }
      out.height = floor; out.standable = true; return out;
    }
    // Curtain wall and its drawn base course (inside the outer base face, not a gate platform): solid.
    if (ax <= WALL_BASE_OUTER && az <= WALL_BASE_OUTER) {
      out.height = floor + 6; out.standable = false; return out;
    }
    // Corner-tower plinths outside the walls: solid stone, not open floor.
    if (inCornerTower(ax, az)) { out.height = floor + 6; out.standable = false; return out; }
    // Outside the walls: open terrain.
    out.height = groundHeight(x, z); out.standable = true; return out;
  }
}

/** Builds the analytic field for a capital citadel at world origin (x, y = plateau, z). */
export function buildCitadelField(origin: CitadelFloorOrigin): CitadelFloorField {
  return new CitadelFloorField(origin);
}
