// Citadel layout: four avenues and gates, a central court, terraced wings, a service quarter and one walk-in
// building per service role. Everything is cheap box/cylinder geometry folded by mergeCitadel into the shared
// material set, so draw calls stay low. All role buildings stand on the base citadel floor (y = CITADEL_FLOOR_Y)
// so the hero, the floor height field and the NPC seating all agree on one height.
import * as THREE from 'three';
import type { TownDef } from '../../shared/types';
import type { NpcInfo } from './world';
import { addLantern, addBrazier, buildHouse, type BuildMats } from './buildings';
import { CITADEL_FLOOR_Y, CITADEL_GATE, worldHeight } from '../../shared/world-data';
import type { MonHelpers } from './citadelStyles';
import { gableRoof, marketStall, townWell, waystone, type KitMats } from './citadelKit';

export interface NpcPlacement {
  type: NpcInfo['type']; title: string; name: string; color: number;
  /** World-local centre of the NPC inside the citadel root (same frame as the old defs). */
  x: number; z: number; /** Facing yaw of the figure (toward the door). */
  ry: number;
}

export interface RoleBuildingDef {
  type: NpcInfo['type']; title: string; name: string; color: number;
  x: number; z: number; /** Door yaw: local +z of the room points along this rotation. */ ry: number;
  w: number; d: number; /** Room depth before the keeper (local z of the NPC). */ npcZ: number;
}

/** Every service role, spread across the new layout (not in a line). All rooms share the base floor. */
export const ROLE_BUILDINGS: RoleBuildingDef[] = [
  // North-west quarter: temple terrace above, healer and bank beside the avenues.
  { type: 'healer', title: 'Healer', name: 'Mender Astrild', color: 0x9cffb0, x: -16, z: -15, ry: 0, w: 9, d: 8, npcZ: -0.7 },
  { type: 'bank', title: 'Banker', name: 'Keeper Yrsa', color: 0x9ad8ff, x: -31, z: -16, ry: 0, w: 9, d: 8, npcZ: -0.9 },
  // Quest givers near the north avenue.
  { type: 'quest', title: 'Quest Giver', name: 'Saga Keeper Inga', color: 0xffe08a, x: -15, z: -26, ry: Math.PI / 2, w: 7, d: 7, npcZ: -0.6 },
  { type: 'quest', title: 'Chronicler', name: 'Lore Keeper Ottar', color: 0xffe08a, x: 24.5, z: -25, ry: -Math.PI / 2, w: 7, d: 7, npcZ: -0.6 },
  // North-east quarter: merchants on the court side, guild and arena on the wings.
  { type: 'stones', title: 'Stone & Scroll Merchant', name: 'Runemaster Edda', color: 0xc8a8ff, x: 17, z: -15, ry: 0, w: 8, d: 8, npcZ: -0.8 },
  { type: 'arena', title: 'Arena Herald', name: 'Herald Tyr', color: 0xff7a7a, x: 30, z: -15, ry: 0, w: 8, d: 9, npcZ: -1.35 },
  { type: 'guild', title: 'Guildhouse Steward', name: 'Steward Eir', color: 0xd0b0ff, x: 16, z: -31, ry: -Math.PI / 2, w: 10, d: 9, npcZ: -0.5 },
  // South-east: forge and stores in the service quarter, holiday stall on the festival side of the court.
  { type: 'forge', title: 'Forge Master', name: 'Smith Brokk', color: 0xff8a3a, x: 24, z: 23, ry: Math.PI, w: 10, d: 9, npcZ: -1.4 },
  { type: 'equipment', title: 'Equipment Merchant', name: 'Armorer Halstein', color: 0xffb070, x: -35.5, z: 23.5, ry: 0, w: 9, d: 8, npcZ: -0.9 },
  { type: 'holiday', title: 'Holiday Handler', name: 'Festival Keeper Sol', color: 0xff8ac8, x: 15, z: 14, ry: Math.PI, w: 8, d: 8, npcZ: -0.9 },
  { type: 'daily', title: 'Daily Quest Herald', name: 'Herald Dagmar', color: 0xffc86a, x: 13, z: 29.5, ry: -Math.PI / 2, w: 7, d: 7, npcZ: -0.6 },
  // South-west: postmaster and the Job Master by the south avenue.
  { type: 'mailbox', title: 'Postmaster', name: 'Courier Vifil', color: 0x9ae8f0, x: -16, z: 16, ry: 0, w: 8, d: 8, npcZ: -0.9 },
  { type: 'job', title: 'Job Master', name: 'Jarl Hallvard', color: 0xffd24a, x: -15, z: 30, ry: Math.PI / 2, w: 9, d: 8, npcZ: -0.8 },
];

/** Footprint of the base of the north-east terrace wing (guild) and the north-west temple terraces. */
export const TERRACES: Record<'guild' | 'templeLow' | 'templeHigh', { x0: number; x1: number; z0: number; z1: number; top: number; stairX: number; stairW: number; steps: number }> = {
  guild: { x0: 26, x1: 44, z0: -43, z1: -29, top: CITADEL_FLOOR_Y + 1.2, stairX: 35, stairW: 8, steps: 4 },
  templeLow: { x0: -42, x1: -24, z0: -42, z1: -30, top: CITADEL_FLOOR_Y + 1.2, stairX: -30, stairW: 8, steps: 4 },
  templeHigh: { x0: -42, x1: -33, z0: -42, z1: -34, top: CITADEL_FLOOR_Y + 1.8, stairX: 0, stairW: 0, steps: 2 }
};

/** Low stone border/planter box with a clipped hedge: walkable (0.45 m) and cheap. */
function planter(H: MonHelpers, M: KitMats, parent: THREE.Object3D, x: number, z: number, len: number, alongZ: boolean, y = 0): void {
  const w = alongZ ? 0.8 : len, d = alongZ ? len : 0.8;
  H.box(parent, M.stone, w, 0.36, d, x, y + 0.18, z);
  H.box(parent, M.roof, alongZ ? 0.9 : len * 0.82, 0.3, alongZ ? len * 0.82 : 0.9, x, y + 0.5, z);
  H.box(parent, M.stone, w + 0.12, 0.1, d + 0.12, x, y + 0.69, z, 0, 0, 0, false);
}

/** Banner pole (cloth banner faces along local +z, matching the old citadel banners). */
function bannerPole(H: MonHelpers, M: KitMats, parent: THREE.Object3D, x: number, z: number, yaw = 0, y = 0, h = 8.5): void {
  H.cyl(parent, M.dark, 0.13, 0.19, h, x, y + h / 2, z, 6);
  H.box(parent, M.banner, 0.14, h * 0.42, 1.9, x, y + h * 0.7, z + 0.98, 0, 0, 0, false);
  H.box(parent, M.trim, 0.2, 0.3, 2.15, x, y + h * 0.92, z + 0.98, 0, 0, 0, false);
  H.cyl(parent, M.trim, 0.05, 0.24, 0.42, x, y + h + 0.16, z, 5, 0, 0, 0, false);
  void yaw;
}

/** Paved avenues (14 m wide), octagonal court and stone kerbs. Tops sit 1 mm proud of the base floor. */
export function buildAvenuesAndCourt(H: MonHelpers, M: KitMats, g: THREE.Group, inlayM: THREE.Material, stoneM: THREE.Material): void {
  const F = CITADEL_FLOOR_Y;
  // Octagonal grand court (not a round disc): 24 m radius, flat sides toward the four avenues.
  const court = new THREE.Mesh(new THREE.CylinderGeometry(24, 24, 0.05, 8), inlayM);
  court.position.y = F - 0.024; court.rotation.y = Math.PI / 8; court.receiveShadow = true; g.add(court);
  // Four 14 m wide avenues from the court to the four gates.
  const pave = (x: number, z: number, w: number, d: number): void => {
    H.box(g, inlayM, w, 0.05, d, x, F - 0.024, z, 0, 0, 0, false);
  };
  const len = 50 - 22;
  pave(0, 22 + len / 2, 14, len);            // south avenue
  pave(0, -(22 + len / 2), 14, len);         // north avenue
  pave(22 + len / 2, 0, len, 14);            // east avenue
  pave(-(22 + len / 2), 0, len, 14);         // west avenue
  // Kerbs: 0.14 m high stone strips just outside the 14 m carriageway (walkable, so they never trap the hero).
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const z = 25.5 + i * 6.6;
      H.box(g, stoneM, 0.5, 0.14, 5.6, sx * 7.35, F + 0.07, z, 0, 0, 0, false);
      H.box(g, stoneM, 0.5, 0.14, 5.6, sx * 7.35, F + 0.07, -z, 0, 0, 0, false);
      H.box(g, stoneM, 5.6, 0.14, 0.5, z, F + 0.07, sx * 7.35, 0, 0, 0, false);
      H.box(g, stoneM, 5.6, 0.14, 0.5, -z, F + 0.07, sx * 7.35, 0, 0, 0, false);
    }
  }
  // Paving pattern bands across each avenue (dark stone strips, flush) + centre strips.
  const cross = [27, 35, 43];
  for (const z of cross) for (const s of [-1, 1]) {
    H.box(g, stoneM, 12.6, 0.02, 0.45, 0, F + 0.011, s * z, 0, 0, 0, false);
    H.box(g, stoneM, 0.45, 0.02, 12.6, s * z, F + 0.011, 0, 0, 0, 0, false);
  }
  for (const s of [-1, 1]) {
    H.box(g, stoneM, 0.34, 0.02, 24, 0, F + 0.011, s * 35.5, 0, 0, 0, false);
    H.box(g, stoneM, 24, 0.02, 0.34, s * 35.5, F + 0.011, 0, 0, 0, 0, false);
  }
  // Lamp posts and braziers along both avenues (existing lamp buckets, no new lights).
  for (const sx of [-1, 1]) {
    for (const z of [20, 38]) { addLantern(g, H, sx * 8.1, F, z, 1.25, 0xffc878); }
    addBrazier(g, H, sx * 8.2, F, -29 * sx, 1.15, 0xffb060);
  }
  for (const sz of [-1, 1]) {
    for (const x of [20, 38]) { addLantern(g, H, x, F, sz * 8.1, 1.25, 0xffc878); }
    addBrazier(g, H, 29 * sz, F, sz * 8.2, 1.15, 0xffb060);
  }
  // Street banners and low planted borders between the kerb and the buildings.
  for (const sx of [-1, 1]) {
    for (const z of [-20, 20]) bannerPole(H, M, g, sx * 8.6, z, 0, 0, 8.6);
    for (const z of [-42, -34, 24, 42]) planter(H, M, g, sx * 8.35, z, 2.0, true);
  }
  for (const sz of [-1, 1]) {
    for (const x of [-20, 20]) bannerPole(H, M, g, x, sz * 8.6, 0, 0, 8.6);
    for (const x of [-42, -34, 42]) planter(H, M, g, x, sz * 8.5, 2.0, false);
  }
  // Court furniture: the four market stalls, the well and the waystone, all inside the court ring.
  const stalls: [number, number, number][] = [[13, 4.5, 0], [13, -4.5, Math.PI], [-13, 4.5, 0], [-13, -4.5, Math.PI]];
  for (let i = 0; i < stalls.length; i++) marketStall(H, M, g, stalls[i][0], stalls[i][1], stalls[i][2], i, 0xffc878);
  townWell(H, M, g, 11.5, -11.5, 1.35);
  waystone(H, M, g, -11.5, 11.5, -Math.PI / 4);
  // (The four diagonal court corners hold buildings now; the low borders run along the avenue kerbs instead.)
}

/** Wide stairs with 0.3 m risers: step i sits (i + 0.5) treads outward from the terrace edge (dir is the outward
 *  unit direction), with the highest step against the terrace and the lowest on the base floor. */
function stairs(H: MonHelpers, mat: THREE.Material, parent: THREE.Object3D, edgeX: number, edgeZ: number, width: number, steps: number, baseY: number, rise: number, depth: number, dx: number, dz: number): void {
  const acrossX = Math.abs(dz) > 0.5;
  for (let i = 0; i < steps; i++) {
    const top = baseY + rise * (steps - i);
    const cx = edgeX + dx * (i + 0.5) * depth, cz = edgeZ + dz * (i + 0.5) * depth;
    if (acrossX) H.box(parent, mat, width, top, depth, cx, top / 2, cz);
    else H.box(parent, mat, depth, top, width, cx, top / 2, cz);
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

/** Terraces with wide stairs and wing halls, plus benches and balustrades. */
export function buildTerraces(H: MonHelpers, M: KitMats, g: THREE.Group, stoneM: THREE.Material, wallM: THREE.Material, snowMat?: THREE.Material): void {
  const slab = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number): void => {
    H.box(g, stoneM, x1 - x0, y1 - y0, z1 - z0, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    // paving trim strip on top front edge
    H.box(g, M.trim, x1 - x0, 0.1, 0.4, (x0 + x1) / 2, y1 + 0.05, z1 - 0.25, 0, 0, 0, false);
  };
  // Guild terrace (NE) at +1.5 m with a wide stair from the court side.
  let T = TERRACES.guild;
  slab(T.x0, T.x1, T.z0, T.z1, -0.2, T.top);
  stairs(H, stoneM, g, T.stairX, T.z1, T.stairW, T.steps, CITADEL_FLOOR_Y, 0.3, 0.6, 0, 1);
  wingHall(H, M, g, (T.x0 + T.x1) / 2, -36.5, 11, 8, T.top, wallM, { snowMat });
  // balustrade along the terrace front (low: 0.6 m, walkable edge is the stair only on the visual side)
  for (const sx of [-1, 1]) {
    const x = T.stairX + sx * (T.stairW / 2 + (sx > 0 ? (T.x1 - T.stairX - T.stairW / 2) / 2 : (T.stairX - T.stairW / 2 - T.x0) / 2));
    const len = sx > 0 ? T.x1 - (T.stairX + T.stairW / 2) : (T.stairX - T.stairW / 2) - T.x0;
    H.box(g, stoneM, len, 0.62, 0.4, x, T.top + 0.31, T.z1 - 0.2);
    H.box(g, M.trim, len, 0.12, 0.55, x, T.top + 0.68, T.z1 - 0.2, 0, 0, 0, false);
  }
  // benches and banners on the guild terrace
  for (const sx of [-1, 1]) {
    H.box(g, M.timber, 2.2, 0.16, 0.6, 30 + sx * 8, T.top + 0.5, T.z1 - 2.2);
    H.box(g, M.timber, 0.16, 0.5, 0.5, 30 + sx * 8 - 0.8, T.top + 0.25, T.z1 - 2.2);
    H.box(g, M.timber, 0.16, 0.5, 0.5, 30 + sx * 8 + 0.8, T.top + 0.25, T.z1 - 2.2);
    bannerPole(H, M, g, T.x0 + 1.2, T.z1 - 1.0, 0, T.top, 1.0);
  }
  // Temple terraces (NW): lower +1.5 m and an upper +2.7 m terrace with a short stair between them.
  T = TERRACES.templeLow;
  slab(T.x0, T.x1, T.z0, T.z1, -0.2, T.top);
  stairs(H, stoneM, g, T.stairX, T.z1, T.stairW, T.steps, CITADEL_FLOOR_Y, 0.3, 0.6, 0, 1);
  const U = TERRACES.templeHigh;
  slab(U.x0, U.x1, U.z0, U.z1, T.top, U.top);
  stairs(H, stoneM, g, U.x1, -38, 4, U.steps, T.top, 0.3, 0.6, 1, 0);
  wingHall(H, M, g, -37.5, -38, 7, 6, U.top, wallM, { snowMat });
  for (const sx of [-1, 1]) {
    const len = sx > 0 ? T.x1 - (T.stairX + T.stairW / 2) : (T.stairX - T.stairW / 2) - T.x0;
    const x = T.stairX + sx * (T.stairW / 2 + len / 2);
    if (len > 0.6) { H.box(g, stoneM, len, 0.62, 0.4, x, T.top + 0.31, T.z1 - 0.2); H.box(g, M.trim, len, 0.12, 0.55, x, T.top + 0.68, T.z1 - 0.2, 0, 0, 0, false); }
  }
  for (const sx of [-1, 1]) {
    H.box(g, M.timber, 2.0, 0.16, 0.6, -33 + sx * 2.6, T.top + 0.5, -31.2);
    H.box(g, M.trim, 0.5, 0.08, 0.24, -33 + sx * 4.0, T.top + 0.62, -33.5, 0, 0, 0, false);
    H.cyl(g, M.stone, 0.18, 0.24, 1.2, -33 + sx * 4.0, T.top + 0.6, -33.6, 6);
  }
}

/** Collision note: on the base floor (local y = 0.6) every wall is 3.0 m high, so its top face sits 3.05 m
 *  above the floor: under FLOOR_MAX_RISE (recorded as a ledge by the floor field) and over CLIMB_LIMIT (blocks).
 *  The ceiling slab starts at 3.03 m and its top is 3.3 m above the floor, above FLOOR_MAX_RISE, so it is never
 *  treated as floor and the doorway cells (no lintel) stay open. */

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
function roleBuilding(H: MonHelpers, M: KitMats, house: BuildMats, roofMat: THREE.Material, inlayM: THREE.Material, g: THREE.Group, def: RoleBuildingDef, cloth: THREE.Material[], roofKind: string, snowMat?: THREE.Material): { group: THREE.Group; npcX: number; npcZ: number } {
  const { w, d, ry } = def;
  const f = new THREE.Group(); f.position.set(def.x, CITADEL_FLOOR_Y, def.z); f.rotation.y = ry; g.add(f);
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
  const F = CITADEL_FLOOR_Y;
  const wallH = 3.0;
  const shed = (x: number, z: number, w: number, d: number, ry: number, kind: 'barracks' | 'store' | 'stable' | 'laundry' | 'kitchen'): void => {
    const f = new THREE.Group(); f.position.set(x, F, z); f.rotation.y = ry; g.add(f);
    if (kind === 'laundry') {
      // Laundry yard: two posts with clothes lines, wash tubs and baskets on a paved pad.
      H.box(f, house.stone, 6.2, 0.06, 4.6, 0, 0.03, 0);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { H.cyl(f, M.timber, 0.11, 0.14, 2.3, sx * 2.4, 1.15, sz * 1.7, 6); }
      for (const sz of [-1, 1]) for (const k of [-1.5, -0.5, 0.5, 1.5]) H.box(f, k % 2 ? M.banner : M.trim, 0.7, 0.9, 0.05, k, 1.7, sz * 1.7, 0, 0, 0, false);
      for (const [tx, tz, m] of [[-1.8, 0.3, M.timber], [0.6, 0.6, M.timber]] as [number, number, THREE.Material][]) { H.cyl(f, m, 0.5, 0.44, 0.62, tx, 0.37, tz, 7); H.cyl(f, M.iron, 0.52, 0.52, 0.08, tx, 0.55, tz, 7); }
      H.box(f, M.timber, 0.7, 0.5, 0.7, 1.9, 0.31, -0.4);
      return;
    }
    const open = kind === 'stable';
    if (!open) {
      H.box(f, house.stone, w, 0.05, d, 0, 0.025, 0);
      for (const sx of [-1, 1]) H.box(f, house.wall, 0.42, wallH, d, sx * (w / 2 - 0.21), 0.05 + wallH / 2, 0);
      H.box(f, house.wall, w, wallH, 0.42, 0, 0.05 + wallH / 2, -(d / 2 - 0.21));
      H.box(f, house.wall, w, wallH, 0.42, 0, 0.05 + wallH / 2, d / 2 - 0.21);
      H.box(f, house.timber, w + 0.2, 0.26, d + 0.2, 0, wallH + 0.18, 0);
      if (roofKind === 'gable' || roofKind === 'spire') gableRoof(H, roofMat, M.timber, f, w + 0.3, d + 0.3, wallH + 0.34, 1.5, { over: 0.35, overZ: 0.45, snow: snowMat });
      else { H.box(f, roofMat, w + 0.8, 0.32, d + 0.8, 0, wallH + 0.42, 0); if (snowMat) H.box(f, snowMat, w + 0.5, 0.14, d + 0.5, 0, wallH + 0.62, 0, 0, 0, 0, false); }
    } else {
      // Stable: open timber shed with stalls, posts, roof and a hay loft.
      H.box(f, house.stone, w, 0.06, d, 0, 0.03, 0);
      for (let k = 0; k <= 3; k++) for (const sz of [-1, 1]) H.cyl(f, M.timber, 0.13, 0.16, 2.7, -w / 2 + 0.4 + k * (w - 0.8) / 3, 1.35, sz * (d / 2 - 0.3), 6);
      H.box(f, M.timber, w + 0.4, 0.22, 0.24, 0, 2.7, d / 2 - 0.3); H.box(f, M.timber, w + 0.4, 0.22, 0.24, 0, 2.7, -(d / 2 - 0.3));
      gableRoof(H, roofMat, M.timber, f, w + 0.3, d + 0.3, 2.85, 1.4, { over: 0.35, overZ: 0.45, snow: snowMat });
      for (let k = 0; k < 3; k++) { H.box(f, M.timber, 0.18, 1.1, d - 0.9, -w / 2 + 0.7 + k * (w - 1.4) / 2, 0.6, 0); }
      H.box(f, M.timber, 2.2, 0.42, 0.55, 0.6, 0.26, 1.3); H.box(f, house.timber, 1.6, 0.7, 1.4, -w / 4, 0.38, -0.8);
    }
    if (kind === 'barracks') {
      // Rows of narrow windows, two doors, a banner and a chimney.
      for (const sx of [-1, 1]) for (let k = 0; k < 3; k++) H.box(f, M.glass, 0.9, 0.8, 0.16, sx * (w / 2 - 1.4), 2.0, -d / 2 + 0.4 + k * (d - 0.8) / 2.5, 0, 0, 0, false);
      H.box(f, M.dark, 2.2, 1.9, 0.14, -1.4, 1.0, -d / 2 - 0.02, 0, 0, 0, false);
      H.box(f, M.dark, 1.6, 1.9, 0.14, 1.9, 1.0, -d / 2 - 0.02, 0, 0, 0, false);
      H.box(f, house.stone, 0.7, 1.5, 0.7, w / 2 - 1.0, wallH + 1.2, d / 4);
      H.cyl(f, M.dark, 0.08, 0.12, 3.6, w / 2 + 0.2, 4.2, d / 2 - 0.6, 6); H.box(f, M.banner, 0.1, 1.8, 1.0, w / 2 + 0.2, 4.9, d / 2 + 0.05, 0, 0, 0, false);
    } else if (kind === 'store') {
      // Double plank door, crates and barrels outside, grain sacks inside the doorway.
      H.box(f, M.timber, 2.2, 2.2, 0.16, 0, 1.15, d / 2 + 0.03); H.box(f, M.trim, 0.12, 2.2, 0.2, 0, 1.15, d / 2 + 0.06, 0, 0, 0, false);
      for (const [cx, cz, s] of [[-w / 2 - 0.7, 1.1, 0.85], [-w / 2 - 0.6, 0.1, 0.7], [w / 2 + 0.7, 1.0, 0.8]] as [number, number, number][]) {
        H.box(f, M.timber, s, s, s, cx, 0.03 + s / 2, cz); H.box(f, M.trim, s + 0.06, 0.1, s + 0.06, cx, 0.03 + s + 0.02, cz, 0, 0, 0, false);
      }
      H.cyl(f, M.timber, 0.42, 0.38, 0.8, w / 2 + 0.6, 0.43, 0.0, 8);
    } else if (kind === 'kitchen') {
      // Open kitchen yard: stone oven with chimney, fire, cauldron, table with pots.
      H.box(f, house.stone, 3.0, 1.5, 2.2, 0, 0.05 + 0.75, 0);
      H.box(f, house.stone, 1.2, 2.6, 1.2, -0.8, 0.05 + 2.3, -0.4);
      H.box(f, M.dark, 1.1, 0.8, 0.2, 0.45, 1.05, 1.12, 0, 0, 0, false);
      H.box(f, M.fire, 0.85, 0.55, 0.16, 0.45, 1.05, 1.22, 0, 0, 0, false);
      H.cyl(f, M.iron, 0.48, 0.36, 0.45, 2.3, 0.38, 0.6, 7); H.cyl(f, M.glow, 0.32, 0.32, 0.05, 2.3, 0.62, 0.6, 7, 0, 0, 0, false);
      H.box(f, M.timber, 2.2, 0.12, 0.9, 0.6, 0.62, 2.6); for (const sx of [-1, 1]) H.box(f, M.timber, 0.2, 0.6, 0.8, 0.6 + sx * 0.85, 0.31, 2.6);
      for (let k = 0; k < 3; k++) H.cyl(f, k % 2 ? M.trim : M.iron, 0.2, 0.18, 0.26, 0.1 + k * 0.55, 0.82, 2.6, 8);
      H.box(f, M.timber, 1.4, 0.7, 0.7, -1.6, 0.4, 2.3);
    }
  };
  // Barracks (row of housing), storehouse, laundry yard, kitchen yard and stables fill the service quarter.
  shed(21, 37.5, 9, 5, Math.PI, 'barracks');
  shed(-22, 38, 7, 5, 0, 'store');
  shed(13, 42, 6, 4.2, Math.PI, 'laundry');
  shed(28, 32, 6, 5, Math.PI, 'kitchen');
  shed(11, 36.5, 6, 6, -Math.PI / 2, 'stable');
}

/** North, east and west gates: a real gatehouse (arch, twin towers, closed-off wing walls) with a stone
 *  apron that follows the terrain outside, so the hero can walk out of all four sides like the south gate. */
export function buildSideGates(H: MonHelpers, M: KitMats, g: THREE.Group, t: TownDef, style: { wallM: THREE.Material; stoneM: THREE.Material; roofMat: THREE.Material; snowMat?: THREE.Material }): void {
  const sides = [{ yaw: Math.PI, x: 0, z: -50 }, { yaw: Math.PI / 2, x: 50, z: 0 }, { yaw: -Math.PI / 2, x: -50, z: 0 }];
  for (const sd of sides) {
    const gate = new THREE.Group(); gate.position.set(sd.x, CITADEL_FLOOR_Y, sd.z); gate.rotation.y = sd.yaw; g.add(gate);
    const wall = style.wallM, stone = style.stoneM, D = 5.6, OW = 4.2, bh = 14.2;
    // foundation apron and two massive piers with the open arch passage between them
    H.box(gate, stone, 17.4, 1.2, D + 1.0, 0, -0.6, 0);
    for (const sx of [-1, 1]) {
      H.box(gate, wall, 2.7, bh - 2.8, D, sx * (OW + 1.35), 2.2 + (bh - 2.8) / 2, 0);
      H.box(gate, stone, 3.0, 0.45, D + 0.4, sx * (OW + 1.35), bh + 0.1, 0, 0, 0, 0, false);
      // two slim towers flanking the block, each with a cap and a banner pole
      const tx = sx * 11.2;
      H.box(gate, wall, 4.2, 18.6, 4.2, tx, 9.0, 0.4);
      H.box(gate, stone, 4.6, 0.5, 4.6, tx, 18.2, 0.4, 0, 0, 0, false);
      H.box(gate, stone, 5.0, 0.5, 5.0, tx, 18.9, 0.4, 0, 0, 0, false);
      for (const k of [-1.6, 0, 1.6]) H.box(gate, stone, 0.9, 0.9, 0.5, tx + k, 19.6, 0.4, 0, 0, 0, false);
      H.box(gate, M.trim, 0.34, 2.8, 0.34, tx + 1.6, 20.6, 1.9, 0, 0, 0, false);
      H.box(gate, M.trim, 0.2, 0.5, 0.2, tx + 1.6, 22.1, 1.9, 0, 0, 0, false);
      // wing wall stubs closing the sides to the curtain wall
      H.box(gate, stone, 5.6, 7.5, 2.3, sx * 15.7, 2.9, -1.8, 0, 0, 0);
      H.box(gate, stone, 5.8, 0.5, 2.7, sx * 15.7, 7.0, -1.8, 0, 0, 0, false);
    }
    // arch ring above the passage and the crenellated top block
    for (let i = 0; i < 5; i++) { const tt = (i + 0.5) / 5 * Math.PI; H.box(gate, stone, 1.5, 0.62, D + 0.3, Math.cos(tt) * (OW + 0.15), 8.6 + Math.sin(tt) * 1.1, 0, 0, 0, tt - Math.PI / 2, false); }
    H.box(gate, wall, OW * 2 + 0.6, 4.8, D, 0, 11.0, 0);
    H.box(gate, stone, OW * 2 + 1.2, 0.5, D + 0.4, 0, bh + 0.1, 0, 0, 0, 0, false);
    for (const k of [-4.4, -2.2, 0, 2.2, 4.4]) H.box(gate, stone, 1.0, 1.0, 0.5, k, bh + 0.8, D / 2 - 0.25, 0, 0, 0, false);
    if (style.snowMat) H.box(gate, style.snowMat, 14.6, 0.2, 6.2, 0, bh + 0.5, 0, 0, 0, 0, false);
    // Stone apron outside the gate: local y 0.6 at the gate (citadel floor level) blended smoothly down/across to
    // the terrain height at local z 58, so the exit route is walkable with no ledge.
    const cs = Math.cos(sd.yaw), sn = Math.sin(sd.yaw);
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    const nx = 3, nz = 8, z0 = -2, z1 = 8, halfW = 7.5;
    const wrap = (lx: number, lz: number) => ({ x: lx * cs + lz * sn, z: -lx * sn + lz * cs });
    const terrainAt = (lx: number, lz: number): number => { const w = wrap(lx, lz); return worldHeight(t.x + sd.x + w.x, t.z + sd.z + w.z) - t.y; };
    for (let iz = 0; iz <= nz; iz++) for (let ix = 0; ix <= nx; ix++) {
      const lx = -halfW + (ix / nx) * halfW * 2, lz = z0 + (iz / nz) * (z1 - z0);
      const w = wrap(lx, lz);
      const ramp = CITADEL_FLOOR_Y + (terrainAt(lx, z1) - CITADEL_FLOOR_Y) * Math.max(0, lz / z1);
      const y = lz <= 0 ? CITADEL_FLOOR_Y : Math.max(ramp, terrainAt(lx, lz) - 0.02);
      pos.push(sd.x + w.x, y, sd.z + w.z); uv.push((sd.x + w.x) * 0.22, (sd.z + w.z) * 0.22);
    }
    const vi = (ix: number, iz: number): number => iz * (nx + 1) + ix;
    for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) { const a = vi(ix, iz), b2 = vi(ix + 1, iz), c = vi(ix + 1, iz + 1), d2 = vi(ix, iz + 1); idx.push(a, b2, c, a, c, d2); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx); geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, stone); mesh.receiveShadow = true; g.add(mesh);
    void style.roofMat;
  }
}

/** Builds the full citadel layout: avenues and court, terraces, role buildings, service quarter and the
 *  three extra gates. Returns the NPC placements (inside each room). */
export function buildCitadelLayout(H: MonHelpers, M: KitMats, house: BuildMats, g: THREE.Group, t: TownDef, o: {
  inlayM: THREE.Material; plazaM: THREE.Material; roofMat: THREE.Material; wallM: THREE.Material; stoneM: THREE.Material;
  roofKind: any; snowMat?: THREE.Material; glow: number; id: number;
}): NpcPlacement[] {
  buildAvenuesAndCourt(H, M, g, o.inlayM, o.stoneM);
  buildTerraces(H, M, g, o.stoneM, o.wallM, o.snowMat);
  // Keep the old timber-framed house on the merchant side (its plinth anchors the old floor regression cells).
  {
    const hx = 38.34, hz = 15.88, ry = -Math.PI / 8 - Math.PI / 2;
    const hg = new THREE.Group(); hg.position.set(hx, 0.55, hz); hg.rotation.y = ry; g.add(hg);
    buildHouse(hg, H, house, { w: 15, d: 10, h: 7.5, roofKind: o.roofKind, special: 'forge', lanternScale: 1.05, lanternColor: 0xffc878 });
    const w = 15, eave = 1.4 + 7.5, cx = w / 2 + 1.7;
    H.box(hg, house.stone, 3.0, eave + 2.6, 3.0, cx, (eave + 2.6) / 2, -1.4);
    H.box(hg, house.stone, 3.5, 0.5, 3.5, cx, eave + 2.8, -1.4);
    H.box(hg, house.iron, 1.9, 1.9, 0.2, cx, 3.0, 0.16, 0, 0, 0, false);
    H.box(hg, M.fire, 1.5, 1.5, 0.16, cx, 3.0, 0.26, 0, 0, 0, false);
    H.glowSprite(hg, 0xff8a3a, 2.6, cx, 3.1, 0.8, 0.55);
  }
  // Walk-in role buildings and their keepers.
  const out: NpcPlacement[] = [];
  for (const def of ROLE_BUILDINGS) {
    const r = roleBuilding(H, M, house, o.roofMat, o.inlayM, g, def, M.cloth ?? [], o.roofKind, o.snowMat);
    out.push({ type: def.type, title: def.title, name: def.name, color: def.color, x: r.npcX, z: r.npcZ, ry: def.ry });
  }
  serviceQuarter(H, M, house, o.roofMat, g, o.roofKind, o.snowMat);
  // Three more gates (north, east, west) with terrain-following aprons.
  buildSideGates(H, M, g, t, { wallM: o.wallM, stoneM: o.stoneM, roofMat: o.roofMat, snowMat: o.snowMat });
  return out;
}

/** Statues flanking the north avenue entrance and the old south-avenue lights, kept off the carriageway. */
export function buildAvenueStatues(H: MonHelpers, M: KitMats, g: THREE.Group, stoneM: THREE.Material, wallM: THREE.Material, trimM: THREE.Material): void {
  for (const sx of [-1, 1]) {
    const st = new THREE.Group(); st.position.set(sx * 9.6, 0.55, -9.5); st.rotation.y = sx * 0.2; g.add(st);
    H.box(st, stoneM, 2.2, 1.8, 2.2, 0, 0.9, 0);
    H.cyl(st, wallM, 0.62, 0.85, 3.2, 0, 3.4, 0, 8);
    H.cyl(st, wallM, 0.2, 0.56, 1.3, 0, 5.25, 0, 6);
    H.cyl(st, trimM, 0.46, 0.62, 0.4, 0, 5.6, 0, 8);
    H.box(st, trimM, 1.4, 1.9, 0.3, sx * 0.8, 3.7, 0.4, 0, 0, sx * 0.15);
  }
}
