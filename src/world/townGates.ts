// Shared rules for the four exits of every town (capital citadels and small towns).
//
// Every town has one exit on each cardinal side. The gatehouse / apron meshes and the landmark plinths around a town
// are not changed by this module: instead the walkable floor field gets one guaranteed-open corridor per exit.
// Inside a corridor the field carries the last walkable height outward (or follows a lower surface down by at most
// one step per grid row), so the hero can walk out through the gate passage, down the apron and onto the open
// terrain, and back in, with no wall, no fall and no height jump.
import { CITADEL_FLOOR_Y, TOWN_FLOOR_Y, groundHeight } from '../../shared/world-data';
import { CITADEL_FIELD_HALF, CITADEL_ROAD_START, GATE_PASSAGE_HALF as SPEC_PASSAGE_HALF, CITADEL_SPEC } from '../../shared/citadelSpec';
import { STEP_LIMIT, type FloorField, type FloorSample } from './floorField';

/** The four cardinal exits in map order (south is +z, north is -z, east is +x, west is -x). */
export const EXIT_DIRECTIONS = [
  { id: 'south', label: 'South', dx: 0, dz: 1 },
  { id: 'east', label: 'East', dx: 1, dz: 0 },
  { id: 'north', label: 'North', dx: 0, dz: -1 },
  { id: 'west', label: 'West', dx: -1, dz: 0 }
] as const;

export type ExitDirId = (typeof EXIT_DIRECTIONS)[number]['id'];

/** Half-width of the open corridor on every exit: the clear width inside the narrowest gate arch is 4.2 m. */
export const GATE_PASSAGE_HALF = SPEC_PASSAGE_HALF;

/** Radius where the guaranteed corridor starts: inside the gate passage (capital, 244 m) or inside the plaza (town, 34 m). */
export function gateCorridorStart(capital: boolean): number {
  return capital ? CITADEL_SPEC.innerHalf : 34;
}

/** Half-size of the square field area: capital analytic field reaches 270 m; small town sampled field 48 m. */
export function fieldHalfForTown(capital: boolean): number {
  return capital ? CITADEL_FIELD_HALF : 48;
}

/** Radius where the gate apron/steps end and the dirt road starts (metres from the town centre). */
export function roadStartRadius(capital: boolean): number {
  return capital ? CITADEL_ROAD_START : 44.5;
}

/** Mean height of a town's floor: the fallback height for the innermost corridor row. */
function floorLevel(capital: boolean): number {
  return capital ? CITADEL_FLOOR_Y : TOWN_FLOOR_Y;
}

/**
 * Opens the four exit corridors on a built floor field, in place. Only the corridor cells are touched: a corridor
 * cell is always standable, keeps the last safe walkable height when the drawn surface jumps up above the climb
 * limit (gate plinth, landmark base), and steps down at most STEP_LIMIT per grid row so the hero walks smoothly
 * onto the open terrain. Deterministic and cheap: one pass per exit over the corridor cells only.
 */
export function applyGateOpenings(field: FloorField, cx: number, cz: number, capital: boolean): void {
  // The capital analytic field already carries its four gate passages and outer steps (citadelField.ts).
  if (capital && (field as any).analytic) return;
  const halfWidth = GATE_PASSAGE_HALF;
  const startR = gateCorridorStart(capital);
  const maxR = fieldHalfForTown(capital);
  const sample: FloorSample = { height: 0, standable: true };
  for (const dir of EXIT_DIRECTIONS) {
    // Bucket every corridor cell by its radial row (the grid is 0.5 m, axis-aligned with the town centre).
    const rows = new Map<number, { ix: number; iz: number; absLat: number }[]>();
    for (let iz = 0; iz < field.rows; iz++) {
      for (let ix = 0; ix < field.cols; ix++) {
        const c = field.cellCenter(ix, iz);
        const rx = c.x - cx, rz = c.z - cz;
        const r = rx * dir.dx + rz * dir.dz;
        if (r < startR || r > maxR + field.cell) continue;
        const lat = Math.abs(-rx * dir.dz + rz * dir.dx);
        if (lat > halfWidth) continue;
        const key = Math.round(r / field.cell);
        const bucket = rows.get(key);
        if (bucket) bucket.push({ ix, iz, absLat: lat });
        else rows.set(key, [{ ix, iz, absLat: lat }]);
      }
    }
    const keys = [...rows.keys()].sort((a, b) => a - b);
    if (keys.length === 0) continue;
    // Centre cell of the innermost row gives the starting height (the drawn floor inside the gate / on the plaza).
    const centreCell = (cells: { ix: number; iz: number; absLat: number }[]) => cells.reduce((a, b) => (b.absLat < a.absLat ? b : a));
    const first = centreCell(rows.get(keys[0])!);
    const firstC = field.cellCenter(first.ix, first.iz);
    field.sample(firstC.x, firstC.z, sample);
    let profile: number;
    if (sample.standable && Number.isFinite(sample.height)) profile = sample.height;
    else {
      // Defensive fallback: the highest reachable base floor of the town (never NaN, never a wall).
      let fallback = Infinity;
      for (const cell of rows.get(keys[0])!) {
        const cc = field.cellCenter(cell.ix, cell.iz);
        field.sample(cc.x, cc.z, sample);
        if (sample.standable && sample.height < fallback) fallback = sample.height;
      }
      if (!Number.isFinite(fallback)) fallback = floorLevel(capital);
      profile = fallback;
    }
    for (const key of keys) {
      const cells = rows.get(key)!;
      const centre = centreCell(cells);
      const cc = field.cellCenter(centre.ix, centre.iz);
      field.sample(cc.x, cc.z, sample);
      const rawH = sample.height;
      if (sample.standable && Number.isFinite(rawH)) {
        if (rawH <= profile + STEP_LIMIT + 1e-6 && rawH >= profile - STEP_LIMIT - 1e-6) {
          profile = rawH; // normal floor, stairs, apron or terrain: follow the drawn surface
        } else if (rawH < profile - STEP_LIMIT - 1e-6) {
          // A drop larger than one step: descend at most one step per row so the hero never falls.
          profile = profile - STEP_LIMIT;
        } else {
          // Drawn surface rises more than one step (gate plinth, landmark base): walk along the hidden base
          // surface under it, rising or falling at most one step per row, so the corridor meets the open terrain.
          const baseH = groundHeight(cc.x, cc.z);
          profile = Number.isFinite(baseH) ? Math.min(profile + STEP_LIMIT, Math.max(profile - STEP_LIMIT, baseH)) : profile;
        }
      }
      for (const cell of cells) {
        const k = cell.iz * field.cols + cell.ix;
        field.height[k] = profile;
        field.standable[k] = 1;
      }
    }
  }
}
