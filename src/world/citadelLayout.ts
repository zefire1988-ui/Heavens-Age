// Citadel layout for the 500 m x 500 m citadel: four 24 m avenues from the grand court to the walls,
// open plazas/gardens/training yard/outer bailey, spread-out terraces, a spread-out service quarter and one
// walk-in building per service role. Positions and sizes come from shared/citadelSpec.ts; the analytic floor
// field (citadelField.ts) reads the same spec, so drawn geometry and walk rules agree.
import * as THREE from 'three';
import type { TownDef } from '../../shared/types';
import type { NpcInfo } from './world';
import { addLantern, addBrazier, LANTERN_FOOT, type BuildMats } from './buildings';
import { CITADEL_FLOOR_Y } from '../../shared/world-data';
import {
  CITADEL_SPEC, AVENUE_HALF, COURT_RADIUS, ROLE_BUILDINGS, TERRACES, COURT_PROPS, SERVICE_SHEDS,
  ROLE_DOOR, CITADEL_PAVING_TOP, COURT_PLAZAS, citadelSurfaceTop, type RoleBuildingSpec, type TerraceSpec
} from '../../shared/citadelSpec';
import type { MonHelpers } from './citadelStyles';
import { gableRoof, marketStall, townWell, waystone, type KitMats } from './citadelKit';
import { groundProp } from './townGround';

export { ROLE_BUILDINGS, TERRACES };
export type RoleBuildingDef = RoleBuildingSpec;

export interface NpcPlacement {
  type: NpcInfo['type']; title: string; name: string; color: number;
  /** World-local centre of the NPC inside the citadel root. */
  x: number; z: number; /** Facing yaw of the figure (toward the door). */
  ry: number;
}

const FLOOR = CITADEL_FLOOR_Y;
const INNER = CITADEL_SPEC.innerHalf;

/** Low stone border/planter box with a clipped hedge: walkable (0.45 m) and cheap. `y` is the surface it stands on. */
function planter(H: MonHelpers, M: KitMats, parent: THREE.Object3D, x: number, z: number, len: number, alongZ: boolean, y?: number): void {
  const base = y ?? citadelSurfaceTop(x, z);
  const g = new THREE.Group(); g.position.set(x, base, z); groundProp(g, 'planter'); parent.add(g);
  const w = alongZ ? 0.8 : len, d = alongZ ? len : 0.8;
  H.box(g, M.stone, w, 0.36, d, 0, 0.18, 0);
  H.box(g, M.roof, alongZ ? 0.9 : len * 0.82, 0.3, alongZ ? len * 0.82 : 0.9, 0, 0.5, 0);
  H.box(g, M.stone, w + 0.12, 0.1, d + 0.12, 0, 0.69, 0, 0, 0, 0, false);
}

/** Banner pole (cloth banner faces along local +z, matching the old citadel banners). `y` is the surface it stands on. */
function bannerPole(H: MonHelpers, M: KitMats, parent: THREE.Object3D, x: number, z: number, yaw = 0, y?: number, h = 8.5): void {
  const base = y ?? citadelSurfaceTop(x, z);
  const g = new THREE.Group(); g.position.set(x, base, z); groundProp(g, 'banner-pole'); parent.add(g);
  H.cyl(g, M.dark, 0.13, 0.19, h, 0, h / 2, 0, 6);
  H.box(g, M.banner, 0.14, h * 0.42, 1.9, 0, h * 0.7, 0.98, 0, 0, 0, false);
  H.box(g, M.trim, 0.2, 0.3, 2.15, 0, h * 0.92, 0.98, 0, 0, 0, false);
  H.cyl(g, M.trim, 0.05, 0.24, 0.42, 0, h + 0.16, 0, 5, 0, 0, 0, false);
  void yaw;
}

/** Simple bench with two legs, placed off every walking line. `y` is the surface it stands on. */
function bench(H: MonHelpers, M: KitMats, parent: THREE.Object3D, x: number, z: number, alongZ: boolean, y?: number): void {
  const base = y ?? citadelSurfaceTop(x, z);
  const g = new THREE.Group(); g.position.set(x, base, z); groundProp(g, 'bench'); parent.add(g);
  H.box(g, M.timber, alongZ ? 0.6 : 2.2, 0.16, alongZ ? 2.2 : 0.6, 0, 0.5, 0);
  for (const s of [-0.8, 0.8]) H.box(g, M.timber, alongZ ? 0.5 : 0.18, 0.5, alongZ ? 0.18 : 0.5, alongZ ? 0 : s, 0.25, alongZ ? s : 0);
}

/** Paved avenues (24 m wide), octagonal grand court and open-ground plazas/gardens. Tops sit 1 mm proud of the floor. */
export function buildAvenuesAndCourt(H: MonHelpers, M: KitMats, g: THREE.Group, inlayM: THREE.Material, stoneM: THREE.Material, id: number): void {
  // Paving top = CITADEL_PAVING_TOP (1 mm proud of the main stone slab). Every prop below stands on the surface
  // height at its own position (citadelSurfaceTop), never on the bare plateau (y = 0).
  const top = CITADEL_PAVING_TOP - 0.025;
  // Octagonal grand court: 34 m radius, flat sides toward the four avenues.
  const court = new THREE.Mesh(new THREE.CylinderGeometry(COURT_RADIUS, COURT_RADIUS, 0.05, 8), inlayM);
  court.position.y = top; court.rotation.y = Math.PI / 8; court.receiveShadow = true; g.add(court);
  // Four 24 m wide avenues from the court to the wall inner face (full length).
  const start = COURT_RADIUS - 4, len = INNER - start, mid = start + len / 2, w = AVENUE_HALF * 2;
  H.box(g, inlayM, w, 0.05, len, 0, top, mid, 0, 0, 0, false);
  H.box(g, inlayM, w, 0.05, len, 0, top, -mid, 0, 0, 0, false);
  H.box(g, inlayM, len, 0.05, w, mid, top, 0, 0, 0, 0, false);
  H.box(g, inlayM, len, 0.05, w, -mid, top, 0, 0, 0, 0, false);
  // Short low kerb segments just outside the carriageway (0.14 m, walkable, clear of the 20 m walking line).
  const kerbOff = AVENUE_HALF + 0.45;
  for (const z of [58, 118, 178]) for (const sx of [-1, 1]) {
    const kb = citadelSurfaceTop(sx * kerbOff, z) + 0.07;
    H.box(g, stoneM, 0.45, 0.14, 14, sx * kerbOff, kb, z, 0, 0, 0, false);
    H.box(g, stoneM, 0.45, 0.14, 14, sx * kerbOff, kb, -z, 0, 0, 0, false);
  }
  for (const x of [58, 118, 178]) for (const sz of [-1, 1]) {
    const kb = citadelSurfaceTop(x, sz * kerbOff) + 0.07;
    H.box(g, stoneM, 14, 0.14, 0.45, x, kb, sz * kerbOff, 0, 0, 0, false);
    H.box(g, stoneM, 14, 0.14, 0.45, -x, kb, sz * kerbOff, 0, 0, 0, false);
  }
  // Flush stone paving bands across the avenues.
  for (const z of [92, 152, 212]) {
    H.box(g, stoneM, w - 1.4, 0.02, 0.4, 0, CITADEL_PAVING_TOP + 0.01, z, 0, 0, 0, false);
    H.box(g, stoneM, w - 1.4, 0.02, 0.4, 0, CITADEL_PAVING_TOP + 0.01, -z, 0, 0, 0, false);
    H.box(g, stoneM, 0.4, 0.02, w - 1.4, z, CITADEL_PAVING_TOP + 0.01, 0, 0, 0, 0, false);
    H.box(g, stoneM, 0.4, 0.02, w - 1.4, -z, CITADEL_PAVING_TOP + 0.01, 0, 0, 0, 0, false);
  }
  // Lamps and braziers along the avenue edges (existing shared lamp buckets, no new lights).
  // A lantern's origin is its centre: stand it so the base plate rests on the stone (surface + LANTERN_FOOT * s).
  const standLantern = (x: number, z: number, s: number, color: number): void => {
    groundProp(addLantern(g, H, x, citadelSurfaceTop(x, z) + LANTERN_FOOT * s, z, s, color), 'avenue-lantern');
  };
  for (const sx of [-1, 1]) for (const z of [86, 186]) {
    standLantern(sx * (AVENUE_HALF + 0.9), z, 1.2, 0xffc878);
    standLantern(sx * (AVENUE_HALF + 0.9), -z, 1.2, 0xffc878);
  }
  for (const sz of [-1, 1]) for (const x of [86, 186]) {
    standLantern(x, sz * (AVENUE_HALF + 0.9), 1.2, 0xffc878);
    standLantern(-x, sz * (AVENUE_HALF + 0.9), 1.2, 0xffc878);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) groundProp(addBrazier(g, H, sx * 17, citadelSurfaceTop(sx * 17, sz * 17), sz * 17, 1.1, 0xffb060), 'brazier');
  // Four banners at the court diagonals, off the avenue lanes.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) bannerPole(H, M, g, sx * 23, sz * 23, 0, undefined, 8.6);
  // Court furniture: the four market stalls, the well and the waystone, spaced inside the open court.
  for (let i = 0; i < COURT_PROPS.stalls.length; i++) {
    const st = COURT_PROPS.stalls[i];
    marketStall(H, M, g, st.x, st.z, st.ry, i, 0xffc878, citadelSurfaceTop(st.x, st.z));
  }
  townWell(H, M, g, COURT_PROPS.well.x, COURT_PROPS.well.z, 1.35, citadelSurfaceTop(COURT_PROPS.well.x, COURT_PROPS.well.z));
  waystone(H, M, g, COURT_PROPS.waystone.x, COURT_PROPS.waystone.z, -Math.PI / 4, citadelSurfaceTop(COURT_PROPS.waystone.x, COURT_PROPS.waystone.z));

  // Open-ground plazas between the role buildings and the outer bailey.
  for (const p of COURT_PLAZAS) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(p.r, p.r, 0.04, 16), stoneM);
    m.position.set(p.x, CITADEL_PAVING_TOP - 0.02, p.z); m.receiveShadow = true; g.add(m);
  }

  // Planted borders and benches off the walking lines.
  for (const sx of [-1, 1]) for (const z of [62, 158]) bench(H, M, g, sx * 15.2, z, true);
  for (const sz of [-1, 1]) for (const x of [62, 158]) bench(H, M, g, x, sz * 15.2, false);
  for (const [px, pz, alongZ] of [[-150, -75, false], [-118, -118, true], [134, -104, false], [196, 30, true], [-150, 160, false], [-60, 162, true]] as [number, number, boolean][]) {
    planter(H, M, g, px, pz, 9, alongZ);
  }

  // Garden in the south-west quarter: four long beds and two benches on the inner side.
  const G = CITADEL_SPEC.garden;
  const gx = (G.x0 + G.x1) / 2, gz = (G.z0 + G.z1) / 2;
  for (const sz of [-1, 1]) planter(H, M, g, gx, gz + sz * 14, 44, false);
  for (const sx of [-1, 1]) planter(H, M, g, gx + sx * 20, gz, 22, true);
  bench(H, M, g, gx, gz - 4, false); bench(H, M, g, gx, gz + 4, false);

  // Training yard in the north-east quarter: low fenced sand pad. The first citadel (Vardfjell) keeps only
  // the peg fence and the sand pad; the round-topped target posts are gone there. Other citadels keep them.
  const Y = CITADEL_SPEC.trainingYard;
  H.box(g, stoneM, Y.x1 - Y.x0, 0.04, Y.z1 - Y.z0, (Y.x0 + Y.x1) / 2, CITADEL_PAVING_TOP - 0.02, (Y.z0 + Y.z1) / 2, 0, 0, 0, false);
  const fence = new THREE.Group(); fence.position.set((Y.x0 + Y.x1) / 2, 0, (Y.z0 + Y.z1) / 2); groundProp(fence, 'training-fence'); g.add(fence);
  const fenceBase = citadelSurfaceTop(Y.x0 + 4, Y.z0);
  for (let i = 0; i < 7; i++) {
    const px = Y.x0 + 4 + i * (Y.x1 - Y.x0 - 8) / 6 - (Y.x0 + Y.x1) / 2;
    for (const pz of [Y.z0, Y.z1]) H.cyl(fence, M.timber, 0.11, 0.14, 0.9, px, fenceBase + 0.45, pz - (Y.z0 + Y.z1) / 2, 5);
  }
  for (let i = 0; i < 5; i++) {
    const pz = Y.z0 + 4 + i * (Y.z1 - Y.z0 - 8) / 4 - (Y.z0 + Y.z1) / 2;
    for (const px of [Y.x0, Y.x1]) H.cyl(fence, M.timber, 0.11, 0.14, 0.9, px - (Y.x0 + Y.x1) / 2, fenceBase + 0.45, pz, 5);
  }
  if (id !== 0) {
    for (const [dx, dz] of [[-12, -12], [0, -10], [12, 8]] as [number, number][]) {
      const px = (Y.x0 + Y.x1) / 2 + dx, pz = (Y.z0 + Y.z1) / 2 + dz;
      const base = citadelSurfaceTop(px, pz);
      const dm = new THREE.Group(); dm.position.set(px, base, pz); groundProp(dm, 'training-dummy'); g.add(dm);
      H.cyl(dm, M.timber, 0.14, 0.18, 1.8, 0, 0.9, 0, 6);
      H.cyl(dm, M.timber, 0.5, 0.3, 0.8, 0, 1.35, 0, 7);
      H.cyl(dm, M.banner, 0.56, 0.56, 0.12, 0, 1.55, 0, 7);
    }
  }

  // Outer bailey in the south-east corner: open gravel court with benches and low planted borders.
  const B = CITADEL_SPEC.outerBailey;
  H.box(g, stoneM, B.x1 - B.x0, 0.04, B.z1 - B.z0, (B.x0 + B.x1) / 2, CITADEL_PAVING_TOP - 0.02, (B.z0 + B.z1) / 2, 0, 0, 0, false);
  for (const sx of [-1, 1]) { bench(H, M, g, (B.x0 + B.x1) / 2 + sx * 16, B.z0 + 8, false); bench(H, M, g, (B.x0 + B.x1) / 2 + sx * 16, B.z1 - 8, false); }
  planter(H, M, g, (B.x0 + B.x1) / 2, B.z0 + 18, 30, false);
  planter(H, M, g, (B.x0 + B.x1) / 2, B.z1 - 18, 30, false);
}

/** Wide stairs: step i counts outward from the terrace edge; the top step is flush with the terrace top. */
function stairs(H: MonHelpers, mat: THREE.Material, parent: THREE.Object3D, edgeX: number, edgeZ: number, width: number, steps: number, baseY: number, topY: number, rise: number, depth: number, dx: number, dz: number): void {
  const acrossX = Math.abs(dz) > 0.5;
  for (let i = 0; i < steps; i++) {
    const top = topY - rise * i;
    const cx = edgeX + dx * (i + 0.5) * depth, cz = edgeZ + dz * (i + 0.5) * depth;
    if (acrossX) H.box(parent, mat, width, top - baseY + 0.2, depth, cx, (top + baseY - 0.2) / 2, cz);
    else H.box(parent, mat, depth, top - baseY + 0.2, width, cx, (top + baseY - 0.2) / 2, cz);
  }
}

/** A decorative wing hall on a terrace at baseY: a 1.0 m stone footing plinth (blocks entry in the floor field),
 *  walls, tall windows, banners and a gable roof. */
function wingHall(H: MonHelpers, M: KitMats, parent: THREE.Object3D, x: number, z: number, w: number, d: number, baseY: number, wallM: THREE.Material, roofOps: { roofMat?: THREE.Material; snowMat?: THREE.Material } = {}): void {
  const plinth = 1.0, h = 4.0, floorY = baseY + plinth;
  H.box(parent, M.stone, w + 0.8, plinth, d + 0.8, x, baseY + plinth / 2, z);
  H.box(parent, wallM, w, h, d, x, floorY + h / 2, z);
  H.box(parent, M.stone, w + 0.4, 0.4, d + 0.4, x, floorY + h + 0.1, z);
  const roofMat = roofOps.roofMat ?? M.roof;
  gableRoof(H, roofMat, M.timber, parent, w, d, floorY + h + 0.2, 2.0, { over: 0.5, overZ: 0.6, snow: roofOps.snowMat });
  for (const sx of [-1, 1]) for (let k = 0; k < 3; k++) H.cyl(parent, M.stone, 0.34, 0.4, h, x + sx * (w / 2 + 0.15), floorY + h / 2, z + (k - 1) * (d / 2.4), 5);
  H.box(parent, M.dark, 2.0, 2.8, 0.3, x, floorY + 1.5, z + d / 2 + 0.1, 0, 0, 0, false);
  for (const sx of [-1, 1]) { H.box(parent, M.glass, 1.2, 2.0, 0.24, x + sx * (w / 3), floorY + 2.7, z + d / 2 + 0.12, 0, 0, 0, false); }
  H.box(parent, M.trim, 2.8, 0.32, 0.35, x, floorY + 3.15, z + d / 2 + 0.12, 0, 0, 0, false);
  for (const sx of [-1, 1]) { H.cyl(parent, M.dark, 0.12, 0.18, 4.0, x + sx * (w / 2 + 0.3), floorY + h + 1.9, z + d / 2 + 0.3, 5); H.box(parent, M.banner, 0.12, 2.0, 1.1, x + sx * (w / 2 + 0.3), floorY + h + 2.7, z + d / 2 + 0.95, 0, 0, 0, false); }
}

/** Terraces with wide stairs and wing halls, spread into the north-west and north-east plazas. */
export function buildTerraces(H: MonHelpers, M: KitMats, g: THREE.Group, stoneM: THREE.Material, wallM: THREE.Material, snowMat?: THREE.Material): void {
  const slab = (T: TerraceSpec, y0: number): void => {
    H.box(g, stoneM, T.x1 - T.x0, T.top - y0, T.z1 - T.z0, (T.x0 + T.x1) / 2, (T.top + y0) / 2, (T.z0 + T.z1) / 2);
    H.box(g, M.trim, T.x1 - T.x0, 0.1, 0.4, (T.x0 + T.x1) / 2, T.top + 0.05, T.z1 - 0.25, 0, 0, 0, false);
  };
  // Guild terrace (north-east) at F + 1.2 m with a wide south stair.
  let T = TERRACES.guild;
  slab(T, FLOOR - 0.2);
  stairs(H, stoneM, g, T.stair.center, T.z1, T.stair.width, T.stair.steps, FLOOR, T.top, (T.top - FLOOR) / T.stair.steps, 0.6, 0, 1);
  wingHall(H, M, g, T.hall.x, T.hall.z, T.hall.w, T.hall.d, T.top, wallM, { snowMat });
  for (const sx of [-1, 1]) {
    const x = T.stair.center + sx * (T.stair.width / 2 + (T.x1 - T.x0 - T.stair.width) / 4);
    const len = (T.x1 - T.x0 - T.stair.width) / 2;
    H.box(g, stoneM, len, 0.62, 0.4, x, T.top + 0.31, T.z1 - 0.2);
    H.box(g, M.trim, len, 0.12, 0.55, x, T.top + 0.68, T.z1 - 0.2, 0, 0, 0, false);
  }
  bench(H, M, g, T.x0 + 8, T.z1 - 4, false, T.top); bench(H, M, g, T.x1 - 8, T.z1 - 4, false, T.top);
  // Temple terraces (north-west): lower +1.2 m, upper +1.8 m with a short east stair between them.
  T = TERRACES.templeLow;
  slab(T, FLOOR - 0.2);
  stairs(H, stoneM, g, T.stair.center, T.z1, T.stair.width, T.stair.steps, FLOOR, T.top, (T.top - FLOOR) / T.stair.steps, 0.6, 0, 1);
  const U = TERRACES.templeHigh;
  slab(U, T.top);
  stairs(H, stoneM, g, U.x1, U.stair.center, U.stair.width, U.stair.steps, T.top, U.top, (U.top - T.top) / U.stair.steps, 0.6, 1, 0);
  wingHall(H, M, g, U.hall.x, U.hall.z, U.hall.w, U.hall.d, U.top, wallM, { snowMat });
  for (const sx of [-1, 1]) {
    const len = (T.x1 - T.x0 - T.stair.width) / 2;
    const x = T.stair.center + sx * (T.stair.width / 2 + len / 2);
    H.box(g, stoneM, len, 0.62, 0.4, x, T.top + 0.31, T.z1 - 0.2);
    H.box(g, M.trim, len, 0.12, 0.55, x, T.top + 0.68, T.z1 - 0.2, 0, 0, 0, false);
  }
  bench(H, M, g, T.x0 + 7, T.z1 - 4, false, T.top); bench(H, M, g, T.x1 - 7, T.z1 - 4, false, T.top);
}

/** Collision note: on the base floor (local y = 0.6) every wall is 3.0 m high and blocks; the ceiling slab
 *  and roof start above the 3.2 m rise band, and the 2.0 m doorway has no lintel. */

function furniture(H: MonHelpers, M: KitMats, f: THREE.Group, type: NpcInfo['type'], w: number, d: number, cloth: THREE.Material[]): void {
  const F = 0.05; // top of the interior floor slab (local to the room group)
  const box = (mat: THREE.Material, bw: number, bh: number, bd: number, x: number, y: number, z: number, rz = 0): void => { H.box(f, mat, bw, bh, bd, x, F + y, z, 0, 0, rz); };
  const cyl = (mat: THREE.Material, rt: number, rb: number, h: number, x: number, y: number, z: number, seg = 6, rx = 0): void => { H.cyl(f, mat, rt, rb, h, x, F + y, z, seg, rx, 0, 0); };
  const sideW = w / 2 - 0.5;
  const ball = (mat: THREE.Material, r: number, x: number, y: number, z: number, sy = 1, sz = 1): void => { H.cyl(f, mat, r * 0.82, r, r * 1.7 * sy, x, F + y, z, 5, 0, 0, sz < 0.8 ? 1.3 : 0, false); };
  switch (type) {
    case 'job': {
      box(M.timber, 2.6, 0.9, 0.85, 0, 0.45, 0.75); box(M.trim, 2.7, 0.1, 0.95, 0, 0.95, 0.75);
      box(cloth[0], 1.4, 0.06, 0.7, -0.4, 1.03, 0.72);
      box(M.timber, 0.9, 1.8, 0.5, -sideW + 0.2, 0.9, -d / 2 + 0.8); // weapon rack
      for (let k = 0; k < 3; k++) box(M.iron, 0.1, 1.5, 0.1, -sideW + 0.2, 1.1, -d / 2 + 1.3 + k * 0.35);
      box(M.banner, 0.16, 2.4, 1.5, sideW - 0.1, 1.9, -1.2, 0); box(M.banner, 0.16, 2.4, 1.5, sideW - 0.1, 1.9, 1.2, 0);
      cyl(M.iron, 0.35, 0.4, 0.55, sideW - 0.8, 0.28, 2.2, 8); ball(M.glow, 0.26, sideW - 0.8, F + 0.75 - F, 2.2, 1.2);
      box(M.stone, 0.8, 0.5, 0.8, -2.8, 0.25, 2.2); ball(M.iron, 0.34, -2.8, F + 0.95 - F, 2.2, 1.1);
      break;
    }
    case 'healer': {
      for (const sx of [-1, 1]) {
        box(M.timber, 2.2, 0.34, 3.6, sx * (sideW - 1.15), 0.17, -1.2);
        box(cloth[2], 2.0, 0.2, 3.3, sx * (sideW - 1.15), 0.44, -1.2);
        box(cloth[1], 1.5, 0.14, 0.5, sx * (sideW - 1.15), 0.62, -2.65);
        box(M.timber, 0.3, 0.7, 0.12, sx * (sideW - 1.15), 0.85, -2.95);
      }
      box(M.timber, 2.4, 0.95, 0.8, 0.9, 0.48, 0.9);
      for (let k = 0; k < 4; k++) cyl(k % 2 ? cloth[1] : cloth[2], 0.1, 0.1, 0.24, -0.1 + k * 0.3, 1.07 + 0.12, 0.85, 6);
      box(M.timber, 2.6, 0.1, 0.5, 0, 1.5, -d / 2 + 0.55);
      for (let k = 0; k < 5; k++) cyl(k % 2 ? cloth[1] : cloth[2], 0.11, 0.11, 0.3, -1.0 + k * 0.5, 1.75, -d / 2 + 0.55, 6);
      break;
    }
    case 'forge': {
      // Forge hearth with live embers, anvil, quench barrel and weapon rack.
      box(M.stone, 2.6, 1.3, 1.5, -sideW + 1.2, 0.65, -d / 2 + 1.0);
      box(M.dark, 1.6, 0.7, 1.0, -sideW + 1.2, 0.95, -d / 2 + 1.25);
      H.box(f, M.fire, 1.3, 0.4, 0.8, -sideW + 1.2, F + 1.38, -d / 2 + 1.25, 0, 0, 0, false);
      H.box(f, M.glow, 0.9, 0.2, 0.5, -sideW + 1.2, F + 1.66, -d / 2 + 1.25, 0, 0, 0, false);
      box(M.stone, 1.2, 2.5, 1.2, -sideW + 0.9, 1.25, -d / 2 + 0.95); // chimney breast (inside)
      // Anvil on an oak stump
      cyl(M.timber, 0.42, 0.48, 0.62, -1.8, 0.31, 1.4, 8);
      box(M.iron, 0.95, 0.24, 0.42, -1.8, 0.76, 1.4); box(M.iron, 0.34, 0.16, 0.3, -2.35, 0.78, 1.4);
      // Quench barrel
      cyl(M.timber, 0.46, 0.42, 0.85, sideW - 1.0, 0.42, 2.0, 7);
      cyl(M.iron, 0.48, 0.48, 0.1, sideW - 1.0, 0.5, 2.0, 7);
      H.cyl(f, M.glow, 0.36, 0.36, 0.03, sideW - 1.0, F + 0.86, 2.0, 7, 0, 0, 0, false);
      // Weapon rack on the east wall
      for (const k of [-1.2, 0, 1.2]) { box(M.timber, 0.14, 1.7, 0.14, sideW - 0.2, 0.85, k + 0.4); }
      box(M.timber, 0.16, 0.12, 2.8, sideW - 0.2, 1.5, 0.4);
      for (let k = 0; k < 4; k++) { box(M.iron, 0.09, 1.5, 0.09, sideW - 0.32, 1.0, -0.55 + k * 0.55, k === 3 ? 0.25 : 0); box(M.trim, 0.22, 0.1, 0.1, sideW - 0.32, 1.76, -0.55 + k * 0.55); }
      break;
    }
    case 'bank': {
      // Long iron-grilled counter, strongbox, ledger shelves.
      box(M.timber, 3.4, 1.02, 0.85, 0, 0.51, 1.1); box(M.trim, 3.5, 0.1, 0.95, 0, 1.07, 1.1);
      for (let k = 0; k < 5; k++) box(M.iron, 0.07, 0.9, 0.07, -1.4 + k * 0.7, 1.57, 1.1);
      box(M.iron, 3.1, 0.08, 0.08, 0, 2.02, 1.1);
      // strongbox
      box(M.iron, 0.95, 0.8, 0.7, sideW - 0.9, 0.4, 2.2); box(M.trim, 1.0, 0.12, 0.75, sideW - 0.9, 0.86, 2.2); ball(M.trim, 0.12, sideW - 0.9, F + 0.6 - F, 2.53, 1);
      // ledgers on the counter and the shelf behind
      for (let k = 0; k < 3; k++) box(k % 2 ? cloth[0] : cloth[2], 0.42, 0.09, 0.32, -1.0 + k * 0.75, 1.16, 1.0);
      box(M.timber, 3.0, 0.1, 0.45, 0, 1.4, -d / 2 + 0.5); box(M.timber, 3.0, 0.1, 0.45, 0, 2.0, -d / 2 + 0.5);
      for (let k = 0; k < 8; k++) box(k % 2 ? cloth[0] : cloth[1], 0.26, 0.34, 0.3, -1.25 + k * 0.36, 1.65 + (k % 2 ? 0 : 0.55), -d / 2 + 0.5);
      break;
    }
    case 'equipment': {
      // Two armour stands, weapon rack and supply crates.
      for (const sx of [-1, 1]) {
        const ax = sx * (sideW - 0.95);
        box(M.timber, 0.8, 0.14, 0.8, ax, 0.07, -1.2); cyl(M.timber, 0.08, 0.1, 1.5, ax, 0.8, -1.2, 6);
        box(M.iron, 0.62, 0.72, 0.38, ax, 1.35, -1.2); ball(M.iron, 0.24, ax, F + 1.9 - F, -1.2, 0.8); ball(M.trim, 0.16, ax, F + 2.16 - F, -1.2, 1);
        for (const s2 of [-1, 1]) ball(M.iron, 0.26, ax + s2 * 0.45, F + 1.75 - F, -1.2, 0.8);
      }
      box(M.timber, 0.9, 1.7, 0.5, 0, 0.85, -d / 2 + 0.55);
      for (let k = 0; k < 3; k++) box(M.iron, 0.08, 1.4, 0.08, -0.3 + k * 0.3, 0.95, -d / 2 + 0.85);
      box(M.timber, 1.1, 0.9, 0.9, -2.6, 0.45, 2.1); box(M.trim, 1.16, 0.1, 0.96, -2.6, 0.93, 2.1);
      box(M.timber, 0.8, 0.65, 0.8, -1.4, 0.33, 2.5); box(M.timber, 0.9, 0.55, 0.7, 1.9, 0.28, 2.4, 0.3);
      break;
    }
    case 'stones': {
      // Scroll shelves, crystal cabinet, rune table with a glowing rune disc.
      for (const sx of [-1, 1]) {
        box(M.timber, 0.55, 2.3, 3.2, sx * (sideW - 0.25), 1.15, -1.0);
        for (let k = 0; k < 3; k++) {
          box(M.timber, 0.6, 0.08, 3.1, sx * (sideW - 0.25), 0.7 + k * 0.6, -1.0);
          for (let j = 0; j < 4; j++) cyl(j % 2 ? M.glow : M.crystal, 0.12, 0.12, 0.32, sx * (sideW - 0.25), 0.9 + k * 0.6, -2.2 + j * 0.8, 6);
        }
      }
      box(M.stone, 2.6, 0.82, 1.2, 0, 0.41, 1.2); box(M.trim, 2.4, 0.06, 1.0, 0, 0.86, 1.2);
      cyl(M.glow, 0.42, 0.42, 0.05, 0, 0.9, 1.2, 8); ball(M.glow, 0.26, 0, F + 1.25 - F, 1.2, 1.3);
      box(M.timber, 1.2, 0.7, 1.0, -2.6, 0.35, 2.3); box(M.timber, 1.0, 0.6, 0.9, 2.5, 0.3, 2.4, -0.25);
      break;
    }
    case 'mailbox': {
      // Sorting desk with pigeonholes and mail sacks.
      box(M.timber, 3.0, 0.95, 0.85, 0, 0.48, 1.0); box(M.trim, 3.1, 0.1, 0.95, 0, 1.0, 1.0);
      for (let k = 0; k < 4; k++) for (let j = 0; j < 2; j++) box(M.timber, 0.6, 0.5, 0.14, -1.05 + k * 0.7, 1.35 + j * 0.55, 0.66);
      for (let k = 0; k < 3; k++) box(cloth[2], 0.34, 0.08, 0.26, -0.9 + k * 0.8, 1.1, 1.0);
      for (const [sx, sz, s] of [[-1, 1, 1], [1, 1, 0.85], [1, 0.4, 0.7]] as [number, number, number][]) {
        const bx = sx * (sideW - 0.8), bz = sz * 2.2;
        ball(cloth[2], 0.42 * s, bx, F + 0.42 * s - F, bz, 1); ball(cloth[0], 0.16, bx, F + 0.86 * s - F, bz, 0.8);
      }
      box(M.timber, 1.4, 0.7, 0.8, -2.6, 0.35, -1.8);
      break;
    }
    case 'quest': {
      // Scholar desk, notice board, bench, scroll chest.
      box(M.timber, 2.4, 0.92, 0.85, 0, 0.46, 0.9); box(M.trim, 2.5, 0.1, 0.95, 0, 0.97, 0.9);
      box(cloth[2], 0.9, 0.05, 0.6, -0.5, 1.05, 0.86); cyl(M.timber, 0.06, 0.06, 0.34, 0.65, 1.14, 0.86, 6);
      box(M.timber, 2.6, 1.5, 0.16, sideW - 0.2, 1.55, -0.6, 0); box(M.banner, 2.2, 0.9, 0.1, sideW - 0.32, 1.75, -0.6, 0);
      for (let k = 0; k < 3; k++) box(cloth[0], 0.4, 0.3, 0.06, sideW - 0.42, 1.75, -0.95 + k * 0.35);
      box(M.timber, 0.55, 0.5, 2.0, -sideW + 0.35, 0.25, 2.3);
      box(M.timber, 1.2, 0.62, 0.7, -2.3, 0.31, -d / 2 + 0.8); box(M.iron, 1.24, 0.1, 0.74, -2.3, 0.66, -d / 2 + 0.8);
      box(M.timber, 2.2, 0.1, 0.4, 2.2, 1.35, -d / 2 + 0.5);
      for (let k = 0; k < 4; k++) cyl(k % 2 ? cloth[2] : cloth[1], 0.09, 0.09, 0.28, 1.55 + k * 0.42, 1.56, -d / 2 + 0.5, 6);
      break;
    }
    case 'guild': {
      // Long council table with benches, wall banners, chest and candle stand.
      box(M.timber, 4.4, 0.16, 1.25, 0, 0.92, 1.1); box(M.trim, 4.5, 0.08, 1.35, 0, 1.04, 1.1);
      for (const sx of [-1, 1]) { box(M.timber, 0.3, 0.9, 0.9, sx * 1.8, 0.45, 1.1); }
      for (const sz of [-0.95, 0.95]) { box(M.timber, 4.2, 0.12, 0.45, 0, 0.5, 1.1 + sz); for (const sx of [-1, 1]) box(M.timber, 0.22, 0.46, 0.4, sx * 1.7, 0.24, 1.1 + sz); }
      box(cloth[0], 1.2, 0.05, 0.8, 0, 1.09, 1.1);
      for (const sx of [-1, 1]) for (const z of [-1.6, 0.6]) {
        box(M.banner, 0.14, 2.4, 1.2, sx * (sideW - 0.05), 2.15, z, 0); box(M.trim, 0.18, 0.16, 1.3, sx * (sideW - 0.1), 3.3, z, 0);
      }
      box(M.timber, 1.3, 0.68, 0.8, -2.5, 0.34, -d / 2 + 0.9); box(M.iron, 1.34, 0.1, 0.84, -2.5, 0.72, -d / 2 + 0.9);
      cyl(M.iron, 0.16, 0.22, 1.6, 2.6, 0.8, -d / 2 + 0.9, 6); ball(M.glow, 0.2, 2.6, F + 1.72 - F, -d / 2 + 0.9, 1.3);
      break;
    }
    case 'arena': {
      // Arena gate room: a stone arch with a raised iron portcullis on the back wall, weapon rack, benches.
      for (const sx of [-1, 1]) { box(M.stone, 0.65, 2.5, 0.9, sx * 1.15, 1.25, -d / 2 + 0.55); }
      box(M.iron, 2.9, 0.22, 0.8, 0, 2.6, -d / 2 + 0.55);
      for (let k = 0; k < 5; k++) box(M.iron, 0.09, 1.4, 0.09, -0.85 + k * 0.42, 1.8, -d / 2 + 0.6);
      box(M.iron, 1.9, 0.08, 0.08, 0, 1.35, -d / 2 + 0.6); box(M.iron, 1.9, 0.08, 0.08, 0, 2.2, -d / 2 + 0.6);
      box(M.dark, 1.8, 2.7, 0.16, 0, 1.4, -d / 2 + 0.18);
      // Gate torches either side
      for (const sx of [-1, 1]) { cyl(M.iron, 0.07, 0.1, 0.5, sx * 1.75, 2.0, -d / 2 + 0.6, 6); ball(M.glow, 0.14, sx * 1.75, F + 2.38 - F, -d / 2 + 0.6, 1.4); }
      // Weapon rack and benches
      box(M.timber, 2.6, 0.14, 0.7, sideW - 0.6, 0.55, 1.8); for (let k = 0; k < 4; k++) box(M.iron, 0.08, 1.5, 0.08, sideW - 1.6 + k * 0.5, 1.0, 1.9, k % 2 ? 0.22 : 0.12);
      box(M.timber, 1.6, 0.12, 0.45, -sideW + 0.9, 0.42, 2.3); for (const sx of [-1, 1]) box(M.timber, 0.2, 0.42, 0.4, -sideW + 0.9 + sx * 0.6, 0.21, 2.3);
      box(M.banner, 0.14, 2.4, 1.4, -sideW + 0.05, 2.0, -1.0, 0); box(M.banner, 0.14, 2.4, 1.4, sideW - 0.05, 2.0, -1.0, 0);
      break;
    }
    case 'daily': {
      // Counter with a notices rack and a post rack.
      box(M.timber, 2.8, 0.95, 0.8, 0, 0.48, 0.9); box(M.trim, 2.9, 0.1, 0.9, 0, 1.0, 0.9);
      box(M.timber, 2.8, 1.1, 0.14, sideW - 0.2, 1.75, -0.8, 0); box(M.banner, 2.5, 0.85, 0.1, sideW - 0.3, 1.85, -0.8, 0);
      for (let k = 0; k < 4; k++) box(cloth[2], 0.42, 0.36, 0.06, sideW - 0.42, 1.85, -1.35 + k * 0.38);
      for (let k = 0; k < 3; k++) box(M.timber, 0.14, 1.7, 0.14, -sideW + 0.5 + k * 0.6, 0.85, -d / 2 + 0.6);
      box(M.timber, 1.7, 0.12, 0.14, -sideW + 1.1, 1.5, -d / 2 + 0.6);
      box(cloth[0], 0.9, 0.05, 0.55, -0.7, 1.07, 0.88);
      break;
    }
    case 'holiday': {
      // Festively decorated stall room: rose and gold drapes, gift table, lantern strings, a small festive tree.
      const rose = cloth[0], gold = cloth[1], cream = cloth[2];
      box(M.timber, 3.0, 0.95, 0.9, 0, 0.48, 1.0); box(rose, 3.1, 0.08, 1.0, 0, 1.0, 1.0); box(M.trim, 3.0, 0.08, 0.16, 0, 0.92, 1.45);
      for (let k = 0; k < 4; k++) { box(k % 2 ? gold : rose, 0.42, 0.36, 0.4, -1.1 + k * 0.72, 1.22, 0.95, k * 0.2 - 0.3); box(M.trim, 0.1, 0.38, 0.44, -1.1 + k * 0.72, 1.22, 0.95, 0); }
      for (const sx of [-1, 1]) {
        box(rose, 0.14, 2.5, 1.5, sx * (sideW - 0.05), 2.05, -0.9, 0); box(gold, 0.18, 0.16, 1.6, sx * (sideW - 0.05), 3.2, -0.9, 0);
        for (let k = 0; k < 3; k++) ball(k % 2 ? gold : rose, 0.16, sx * (sideW - 0.25), F + 2.6 - F, -1.5 + k * 0.6, 1);
      }
      for (let k = 0; k < 5; k++) ball(k % 2 ? gold : cream, 0.13, -1.2 + k * 0.6, F + 2.72 - F, 1.4, 1);
      box(M.timber, 0.14, 2.4, 0.14, -sideW + 0.5, 1.2, -d / 2 + 0.6); box(M.timber, 0.14, 2.4, 0.14, -sideW + 1.5, 1.2, -d / 2 + 0.6);
      box(M.roof, 1.5, 1.1, 1.2, -sideW + 1.0, 0.75, -d / 2 + 0.75); ball(gold, 0.2, -sideW + 1.0, F + 1.42 - F, -d / 2 + 0.75, 1);
      H.box(f, M.glow, 0.5, 0.12, 0.5, -sideW + 1.0, F + 1.66, -d / 2 + 0.75, 0, 0, Math.PI / 4, false);
      break;
    }
  }
}


/** One walk-in role building: interior floor, 3.0 m walls with an open 2.0 m doorway, ceiling, roof,
 *  furniture and the keeper's station. Built in its own group at the room centre, floor at CITADEL_FLOOR_Y. */
function roleBuilding(H: MonHelpers, M: KitMats, house: BuildMats, roofMat: THREE.Material, inlayM: THREE.Material, g: THREE.Group, def: RoleBuildingSpec, cloth: THREE.Material[], roofKind: string, snowMat?: THREE.Material): { group: THREE.Group; npcX: number; npcZ: number } {
  const { w, d, ry } = def;
  const f = new THREE.Group(); f.position.set(def.x, CITADEL_FLOOR_Y, def.z); f.rotation.y = ry; g.add(f);
  // Solid roof/ceiling volume for camera collision: stops the camera boom entering the roof wedge above the
  // hollow walk-in room while leaving the room interior and the 2.0 m doorway open for the boom.
  f.userData.camRoof = { w: w + 1.0, d: d + 1.0, y0: 3.45, y1: 5.7 };
  const wallT = 0.42, wallH = 3.0, doorW = 2.0;
  // Interior floor: 5 cm stone/wood slab, flush with the door threshold.
  H.box(f, inlayM, w, 0.05, d, 0, 0.025, 0);
  H.box(f, M.trim, w + 0.16, 0.12, 0.5, 0, 0.06, d / 2 - 0.05, 0, 0, 0, false);
  // Walls: two sides, back and the front split around the open doorway (no lintel: keeps the door cells open).
  const sideH = wallH, sideY = 0.05 + sideH / 2;
  for (const sx of [-1, 1]) H.box(f, house.wall, wallT, sideH, d, sx * (w / 2 - wallT / 2), sideY, 0);
  H.box(f, house.wall, w, sideH, wallT, 0, sideY, -(d / 2 - wallT / 2));
  const segW = w / 2 - doorW / 2;
  for (const sx of [-1, 1]) H.box(f, house.wall, segW, sideH, wallT, sx * (doorW / 2 + segW / 2), sideY, d / 2 - wallT / 2);
  // Stone footing course all round, door jambs and a timber door leaf folded open outside.
  for (const sx of [-1, 1]) {
    H.box(f, house.stone, segW + 0.2, 0.5, wallT + 0.24, sx * (doorW / 2 + segW / 2), 0.3, d / 2 - wallT / 2);
    H.box(f, house.stone, 0.34, 2.5, wallT + 0.36, sx * (doorW / 2 + 0.1), 1.3, d / 2 - wallT / 2);
    {
      // corner quoins
      for (let k = 0; k < 2; k++) H.box(f, house.stone, 0.36, 0.55, 0.36, sx * (w / 2 - 0.18), 0.45 + k * 2.1, d / 2 - 0.18, 0, 0, 0, false);
      H.box(f, M.timber, 0.14, 2.3, 1.05, sx * (doorW / 2 + 0.19), 1.2, d / 2 + 0.5, 0, sx * 0.45, 0, false);
    }
  }
  // Timber frieze above the walls: spans 3.30..3.94 m local (f at y 0.6), so its underside is above the 3.2 m floor-field
  // rise band (world rel base 3.8) and is never read as a floor or a lintel across the doorway.
  H.box(f, house.timber, w, 0.64, d, 0, 3.62, 0);
  // Ceiling slab above the frieze (3.48..3.86 m local; all faces above the rise band so the interior stays walkable).
  H.box(f, house.timber, w + 0.2, 0.38, d + 0.2, 0, 3.67, 0);
  // Roof base at 3.94 m local, above the rise band even at the overhanging eaves.
  if (roofKind === 'gable' || roofKind === 'spire') gableRoof(H, roofMat, M.timber, f, w + 0.4, d + 0.4, 3.94, 1.7, { over: 0.4, overZ: 0.5, snow: snowMat });
  else {
    H.box(f, roofMat, w + 1.0, 0.34, d + 1.0, 0, 4.12, 0);
    H.box(f, roofMat, w * 0.62, 0.42, d * 0.62, 0, 4.46, 0);
    H.box(f, M.trim, w * 0.18, 0.3, d * 0.18, 0, 4.8, 0, 0, 0, 0, false);
    if (snowMat) H.box(f, snowMat, w + 0.6, 0.16, d + 0.6, 0, 4.3, 0, 0, 0, 0, false);
  }
  // Small iron lantern beside the door (offset clear of the doorway path), a chimney and a sign on the frieze.
  addLantern(f, H, doorW / 2 + 0.8, 2.35, d / 2 + 0.35, 0.95, 0xffd58a);
  H.box(f, house.stone, 0.75, 1.5, 0.75, -w / 2 + 1.0, 4.85, -d / 4, 0, 0, 0, true);
  H.box(f, M.timber, 1.9, 0.52, 0.12, 0, 3.56, d / 2 + 0.09, 0, 0, 0, false);
  H.box(f, M.trim, 2.05, 0.1, 0.16, 0, 3.85, d / 2 + 0.09, 0, 0, 0, false);
  // Interior furniture and the keeper's station.
  furniture(H, M, f, def.type, w, d, cloth);
  // NPC local position: behind (north of) the station, facing the door (+z).
  const npcLocal = new THREE.Vector3(0, 0, def.npcZ);
  npcLocal.applyAxisAngle(new THREE.Vector3(0, 1, 0), ry);
  return { group: f, npcX: def.x + npcLocal.x, npcZ: def.z + npcLocal.z };
}


/** Cheap service-quarter buildings (no interiors): storehouse, barracks, laundry yard, kitchen yard and stables. */
function serviceQuarter(H: MonHelpers, M: KitMats, house: BuildMats, roofMat: THREE.Material, g: THREE.Group, roofKind: string, snowMat?: THREE.Material): void {
  const wallH = 3.0;
  for (const s of SERVICE_SHEDS) {
    const { x, z, w, d, ry, kind } = s;
    const f = new THREE.Group(); f.position.set(x, FLOOR, z); f.rotation.y = ry; g.add(f);
    if (kind === 'laundry') {
      H.box(f, house.stone, 6.2, 0.06, 4.6, 0, 0.03, 0);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) H.cyl(f, M.timber, 0.11, 0.14, 2.3, sx * 2.4, 0.06 + 1.15, sz * 1.7, 6);
      for (const sz of [-1, 1]) for (const k of [-1.5, -0.5, 0.5, 1.5]) H.box(f, k % 2 ? M.banner : M.trim, 0.7, 0.9, 0.05, k, 1.7, sz * 1.7, 0, 0, 0, false);
      for (const [tx, tz, m] of [[-1.8, 0.3, M.timber], [0.6, 0.6, M.timber]] as [number, number, THREE.Material][]) { H.cyl(f, m, 0.5, 0.44, 0.62, tx, 0.37, tz, 7); H.cyl(f, M.iron, 0.52, 0.52, 0.08, tx, 0.55, tz, 7); }
      H.box(f, M.timber, 0.7, 0.5, 0.7, 1.9, 0.31, -0.4);
      continue;
    }
    if (kind === 'stable') {
      H.box(f, house.stone, w, 0.06, d, 0, 0.03, 0);
      for (let k = 0; k <= 3; k++) for (const sz of [-1, 1]) H.cyl(f, M.timber, 0.13, 0.16, 2.7, -w / 2 + 0.4 + k * (w - 0.8) / 3, 0.06 + 1.35, sz * (d / 2 - 0.3), 6);
      H.box(f, M.timber, w + 0.4, 0.22, 0.24, 0, 2.7, d / 2 - 0.3); H.box(f, M.timber, w + 0.4, 0.22, 0.24, 0, 2.7, -(d / 2 - 0.3));
      gableRoof(H, roofMat, M.timber, f, w + 0.3, d + 0.3, 2.85, 1.4, { over: 0.35, overZ: 0.45, snow: snowMat });
      for (let k = 0; k < 3; k++) H.box(f, M.timber, 0.18, 1.1, d - 0.9, -w / 2 + 0.7 + k * (w - 1.4) / 2, 0.06 + 0.55, 0);
      H.box(f, M.timber, 2.2, 0.42, 0.55, 0.6, 0.06 + 0.21, 1.3); H.box(f, house.timber, 1.6, 0.7, 1.4, -w / 4, 0.06 + 0.35, -0.8);
      continue;
    }
    if (kind === 'kitchen') {
      H.box(f, house.stone, 3.0, 1.5, 2.2, 0, 0.05 + 0.75, 0);
      H.box(f, house.stone, 1.2, 2.6, 1.2, -0.8, 0.05 + 2.3, -0.4);
      H.box(f, M.dark, 1.1, 0.8, 0.2, 0.45, 1.05, 1.12, 0, 0, 0, false);
      H.box(f, M.fire, 0.85, 0.55, 0.16, 0.45, 1.05, 1.22, 0, 0, 0, false);
      H.cyl(f, M.iron, 0.48, 0.36, 0.45, 2.3, 0.38, 0.6, 7); H.cyl(f, M.glow, 0.32, 0.32, 0.05, 2.3, 0.62, 0.6, 7, 0, 0, 0, false);
      H.box(f, M.timber, 2.2, 0.12, 0.9, 0.6, 0.62, 2.6); for (const sx of [-1, 1]) H.box(f, M.timber, 0.2, 0.6, 0.8, 0.6 + sx * 0.85, 0.31, 2.6);
      for (let k = 0; k < 3; k++) H.cyl(f, k % 2 ? M.trim : M.iron, 0.2, 0.18, 0.26, 0.1 + k * 0.55, 0.82, 2.6, 8);
      H.box(f, M.timber, 1.4, 0.7, 0.7, -1.6, 0.4, 2.3);
      continue;
    }
    // Closed shed (storehouse, barracks): floor, four walls, roof.
    H.box(f, house.stone, w, 0.05, d, 0, 0.025, 0);
    for (const sx of [-1, 1]) H.box(f, house.wall, 0.42, wallH, d, sx * (w / 2 - 0.21), 0.05 + wallH / 2, 0);
    H.box(f, house.wall, w, wallH, 0.42, 0, 0.05 + wallH / 2, -(d / 2 - 0.21));
    H.box(f, house.wall, w, wallH, 0.42, 0, 0.05 + wallH / 2, d / 2 - 0.21);
    H.box(f, house.timber, w + 0.2, 0.26, d + 0.2, 0, wallH + 0.18, 0);
    if (roofKind === 'gable' || roofKind === 'spire') gableRoof(H, roofMat, M.timber, f, w + 0.3, d + 0.3, wallH + 0.34, 1.5, { over: 0.35, overZ: 0.45, snow: snowMat });
    else { H.box(f, roofMat, w + 0.8, 0.32, d + 0.8, 0, wallH + 0.42, 0); if (snowMat) H.box(f, snowMat, w + 0.5, 0.14, d + 0.5, 0, wallH + 0.62, 0, 0, 0, 0, false); }
    if (kind === 'barracks') {
      for (const sx of [-1, 1]) for (let k = 0; k < 3; k++) H.box(f, M.glass, 0.9, 0.8, 0.16, sx * (w / 2 - 1.4), 2.0, -d / 2 + 0.4 + k * (d - 0.8) / 2.5, 0, 0, 0, false);
      H.box(f, M.dark, 2.2, 1.9, 0.14, -1.4, 1.0, -d / 2 - 0.02, 0, 0, 0, false);
      H.box(f, M.dark, 1.6, 1.9, 0.14, 1.9, 1.0, -d / 2 - 0.02, 0, 0, 0, false);
      H.box(f, house.stone, 0.7, 1.5, 0.7, w / 2 - 1.0, wallH + 1.2, d / 4);
      H.cyl(f, M.dark, 0.08, 0.12, 3.6, w / 2 + 0.2, 4.2, d / 2 - 0.6, 6); H.box(f, M.banner, 0.1, 1.8, 1.0, w / 2 + 0.2, 4.9, d / 2 + 0.05, 0, 0, 0, false);
    } else {
      H.box(f, M.timber, 2.2, 2.2, 0.16, 0, 1.15, d / 2 + 0.03); H.box(f, M.trim, 0.12, 2.2, 0.2, 0, 1.15, d / 2 + 0.06, 0, 0, 0, false);
      for (const [cx, cz, cs] of [[-w / 2 - 0.7, 1.1, 0.85], [-w / 2 - 0.6, 0.1, 0.7], [w / 2 + 0.7, 1.0, 0.8]] as [number, number, number][]) {
        H.box(f, M.timber, cs, cs, cs, cx, 0.03 + cs / 2, cz); H.box(f, M.trim, cs + 0.06, 0.1, cs + 0.06, cx, 0.03 + cs + 0.02, cz, 0, 0, 0, false);
      }
      H.cyl(f, M.timber, 0.42, 0.38, 0.8, w / 2 + 0.6, 0.43, 0.0, 8);
    }
  }
}

/** North, east and west gates at the 250 m wall: same arch gatehouse look as the south gate. The four flat
 *  aprons and outer steps are built once by citadel.ts at the shared spec positions. */
export function buildSideGates(H: MonHelpers, M: KitMats, g: THREE.Group, t: TownDef, style: { wallM: THREE.Material; stoneM: THREE.Material; roofMat: THREE.Material; snowMat?: THREE.Material }): void {
  void t;
  const R = CITADEL_SPEC.wallCenter;
  const sides = [{ yaw: Math.PI, x: 0, z: -R }, { yaw: Math.PI / 2, x: R, z: 0 }, { yaw: -Math.PI / 2, x: -R, z: 0 }];
  const OW = CITADEL_SPEC.gateOpeningHalf;
  for (const sd of sides) {
    const gate = new THREE.Group(); gate.position.set(sd.x, FLOOR, sd.z); gate.rotation.y = sd.yaw; g.add(gate);
    const wall = style.wallM, stone = style.stoneM, D = CITADEL_SPEC.gateDepth, bh = 14.2;
    // Threshold slab flush with the floor, continuing the interior plane through the wall to the apron.
    H.box(gate, stone, (OW + 0.5) * 2, CITADEL_SPEC.floorSlabThickness, D + 0.2, 0, -CITADEL_SPEC.floorSlabThickness / 2, 0);
    // Two massive piers with the open arch passage between them (no stone across |x| < OW).
    for (const sx of [-1, 1]) {
      const pw = 2.7;
      // Stone plinth course under the pier, from below ground up to 0.8 m (same build as the south gatehouse),
      // with the pier body from there up to the top cap: the side wall stands solidly on the floor on both faces.
      H.box(gate, stone, pw + 0.6, 2.2, D + 1.0, sx * (OW + (pw + 0.6) / 2), -0.3, 0);
      H.box(gate, wall, pw, bh - 0.5, D, sx * (OW + pw / 2), 0.8 + (bh - 0.5) / 2, 0);
      H.box(gate, stone, pw + 0.3, 0.45, D + 0.4, sx * (OW + pw / 2), bh + 0.1, 0, 0, 0, 0, false);
      const tx = sx * 11.2;
      H.box(gate, wall, 4.2, 18.6, 4.2, tx, 9.0, 0.4);
      H.box(gate, stone, 4.6, 0.5, 4.6, tx, 18.2, 0.4, 0, 0, 0, false);
      H.box(gate, stone, 5.0, 0.5, 5.0, tx, 18.9, 0.4, 0, 0, 0, false);
      for (const k of [-1.6, 0, 1.6]) H.box(gate, stone, 0.9, 0.9, 0.5, tx + k, 19.6, 0.4, 0, 0, 0, false);
      H.box(gate, M.trim, 0.34, 2.8, 0.34, tx + 1.6, 20.6, 1.9, 0, 0, 0, false);
      H.box(gate, M.trim, 0.2, 0.5, 0.2, tx + 1.6, 22.1, 1.9, 0, 0, 0, false);
      H.box(gate, stone, 5.6, 7.5, 2.3, sx * 15.7, 2.9, -1.8, 0, 0, 0);
      H.box(gate, stone, 5.8, 0.5, 2.7, sx * 15.7, 7.0, -1.8, 0, 0, 0, false);
    }
    // Arch ring above the passage and the crenellated top block.
    for (let i = 0; i < 5; i++) { const tt = (i + 0.5) / 5 * Math.PI; H.box(gate, stone, 1.5, 0.62, D + 0.3, Math.cos(tt) * (OW + 0.15), 8.6 + Math.sin(tt) * 1.1, 0, 0, 0, tt - Math.PI / 2, false); }
    H.box(gate, wall, OW * 2 + 0.6, 4.8, D, 0, 11.0, 0);
    H.box(gate, stone, OW * 2 + 1.2, 0.5, D + 0.4, 0, bh + 0.1, 0, 0, 0, 0, false);
    for (const k of [-4.4, -2.2, 0, 2.2, 4.4]) H.box(gate, stone, 1.0, 1.0, 0.5, k, bh + 0.8, D / 2 - 0.25, 0, 0, 0, false);
    if (style.snowMat) H.box(gate, style.snowMat, 14.6, 0.2, 6.2, 0, bh + 0.5, 0, 0, 0, 0, false);
    for (const sx of [-1, 1]) addLantern(gate, H, sx * (OW + 2.4), 8.8, 3.2, 1.25, 0xffc878);
    void style.roofMat;
  }
}

/** Builds the full citadel layout: avenues and court, open ground, terraces, role buildings, service quarter and
 *  the three extra gates. Returns the NPC placements (inside each room). */
export function buildCitadelLayout(H: MonHelpers, M: KitMats, house: BuildMats, g: THREE.Group, t: TownDef, o: {
  inlayM: THREE.Material; plazaM: THREE.Material; roofMat: THREE.Material; wallM: THREE.Material; stoneM: THREE.Material;
  roofKind: any; snowMat?: THREE.Material; glow: number; id: number;
}): NpcPlacement[] {
  void t;
  buildAvenuesAndCourt(H, M, g, o.inlayM, o.stoneM, o.id);
  buildTerraces(H, M, g, o.stoneM, o.wallM, o.snowMat);
  // Walk-in role buildings and their keepers.
  const out: NpcPlacement[] = [];
  for (const def of ROLE_BUILDINGS) {
    const r = roleBuilding(H, M, house, o.roofMat, o.inlayM, g, def, M.cloth ?? [], o.roofKind, o.snowMat);
    out.push({ type: def.type as NpcInfo['type'], title: def.title, name: def.name, color: def.color, x: r.npcX, z: r.npcZ, ry: def.ry });
  }
  serviceQuarter(H, M, house, o.roofMat, g, o.roofKind, o.snowMat);
  // Three more gates (north, east, west) at the 250 m wall. South gate is built by buildCitadel/buildGate.
  buildSideGates(H, M, g, t, { wallM: o.wallM, stoneM: o.stoneM, roofMat: o.roofMat, snowMat: o.snowMat });
  return out;
}

/** Statues flanking the four avenues, 3 m off the carriageway and clear of every walking line. */
export function buildAvenueStatues(H: MonHelpers, M: KitMats, g: THREE.Group, stoneM: THREE.Material, wallM: THREE.Material, trimM: THREE.Material): void {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * (AVENUE_HALF + 3.0), z = sz * 45;
    const st = new THREE.Group(); st.position.set(x, citadelSurfaceTop(x, z), z); st.rotation.y = sx * 0.2; g.add(st);
    groundProp(st, 'avenue-statue');
    H.box(st, stoneM, 2.2, 1.8, 2.2, 0, 0.9, 0);
    H.cyl(st, wallM, 0.62, 0.85, 3.2, 0, 3.4, 0, 8);
    H.cyl(st, wallM, 0.2, 0.56, 1.3, 0, 5.25, 0, 6);
    H.cyl(st, trimM, 0.46, 0.62, 0.4, 0, 5.6, 0, 8);
    H.box(st, trimM, 1.4, 1.9, 0.3, sx * 0.8, 3.7, 0.4, 0, 0, sx * 0.15);
  }
}
