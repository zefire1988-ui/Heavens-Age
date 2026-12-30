// One shared layout specification for the 500 m x 500 m continent citadels.
// The renderer (citadel.ts / citadelLayout.ts), the analytic floor field (citadelField.ts), the
// safe-zone and wilderness rules and the tests all read these numbers, so drawn geometry and
// walkable rules cannot drift apart.

export const CITADEL_SPEC = {
  /** Half-size of the square citadel: wall outer face sits at +/- 250 m from the centre. */
  half: 250,
  /** Curtain wall centre line, thickness and inner face. Thickness equals the gatehouse depth. */
  wallCenter: 247.2,
  wallThickness: 5.6,
  innerHalf: 244.4,
  /** Raised paved floor height above the town plateau. */
  floorY: 0.6,
  floorSlabThickness: 0.8,
  /** Gate passage: clear inner arch width 4.2 m, guaranteed corridor half width 4.0 m. */
  gateDepth: 5.6,
  gateOpeningHalf: 4.2,
  gatePassageHalf: 4.0,
  /** Flat outer apron (10 m), then four 0.15 m steps (0.8 m run each) down to the terrain. */
  apronLength: 10,
  stepCount: 4,
  stepRise: 0.15,
  stepRun: 0.8,
  /** Dirt road starts 14 m beyond the wall outer face; analytic field reaches 20 m beyond it. */
  roadStartGap: 14,
  fieldMargin: 20,
  /** Walkable avenues: 24 m wide (>= 20 m) from the court to the wall inner face. */
  avenueWidth: 24,
  avenueHalf: 12,
  /** Large open octagonal grand court at the centre. */
  courtRadius: 34,
  /** Wall towers: square corners plus one mid-wall tower on each side. */
  towerSpacing: 110,
  /** New hero spawn on the south avenue, in front of the south gate. */
  spawnLocalZ: 200,
  /** North landmark plaza, clear of the north avenue (|x| <= 12) and the north gate (z = -247). */
  landmark: { x: 64, z: -96 },
  /** Keep footprint beside the north avenue but clear of the carriageway. */
  keep: { x: -27, z: -62 },
  /** Chapel footprint beside the west avenue. */
  chapel: { x: -24, z: 54 },
  /** Service quarter anchor in the south-east quarter, away from the avenues and role buildings. */
  service: { x: 96, z: 86 },
  /** Outer bailey and training yard rectangles (open ground with light props). */
  trainingYard: { x0: 128, x1: 188, z0: -92, z1: -44 },
  outerBailey: { x0: 160, x1: 226, z0: 152, z1: 222 },
  garden: { x0: -196, x1: -130, z0: 96, z1: 152 },
} as const;

/** Exact centre of the training yard (the peg square): Vardfjell citadel 0 only. */
export const TRAINING_YARD_CENTER = {
  x: (CITADEL_SPEC.trainingYard.x0 + CITADEL_SPEC.trainingYard.x1) / 2,
  z: (CITADEL_SPEC.trainingYard.z0 + CITADEL_SPEC.trainingYard.z1) / 2,
} as const;
/** Blue magnolia tree planter in the peg square: outer ring radius (blocks it in the floor field). */
export const MAGNOLIA_PLANTER_RADIUS = 6.2;

/** Inner radius where the paved floor meets the wall: interior square is +/- innerHalf. */
export const CITADEL_INNER_HALF = CITADEL_SPEC.innerHalf;
/** Outer built-up edge radius used by safe-zone and clear rules. */
export const CITADEL_EDGE_RADIUS = CITADEL_SPEC.half;
export const CITADEL_FLOOR_HEIGHT = CITADEL_SPEC.floorY;
export const AVENUE_HALF = CITADEL_SPEC.avenueHalf;
export const COURT_RADIUS = CITADEL_SPEC.courtRadius;
export const GATE_PASSAGE_HALF = CITADEL_SPEC.gatePassageHalf;
/** Radius where the gate apron/floor ends and the dirt road starts. */
export const CITADEL_ROAD_START = CITADEL_SPEC.half + CITADEL_SPEC.roadStartGap;
/** Half-size of the square analytic field area around a capital. */
export const CITADEL_FIELD_HALF = CITADEL_SPEC.half + CITADEL_SPEC.fieldMargin;

/** Outer radius of the flat apron / end of the steps (world radial distance from centre). */
export const CITADEL_APRON_END = CITADEL_SPEC.half + CITADEL_SPEC.apronLength;
export const CITADEL_STEPS_END = CITADEL_APRON_END + CITADEL_SPEC.stepCount * CITADEL_SPEC.stepRun;

export type RoleType = 'healer' | 'bank' | 'quest' | 'stones' | 'arena' | 'guild' | 'forge' | 'equipment' | 'holiday' | 'daily' | 'mailbox' | 'job';

export interface RoleBuildingSpec {
  type: RoleType;
  title: string;
  name: string;
  color: number;
  /** Room centre in citadel-local coordinates. */
  x: number;
  z: number;
  /** Door yaw: local +z of the room points along this rotation. */
  ry: number;
  w: number;
  d: number;
  /** Local z of the keeper's station (behind the counter, facing the door). */
  npcZ: number;
}

/** 13 walk-in role buildings spread along the avenues and plazas, at least 8 m apart. */
export const ROLE_BUILDINGS: readonly RoleBuildingSpec[] = [
  // North avenue: healer, bank, two quest givers and the guildhouse.
  { type: 'healer', title: 'Healer', name: 'Mender Astrild', color: 0x9cffb0, x: -22, z: -90, ry: Math.PI / 2, w: 9, d: 8, npcZ: -0.7 },
  { type: 'bank', title: 'Banker', name: 'Keeper Yrsa', color: 0x9ad8ff, x: 23, z: -110, ry: -Math.PI / 2, w: 9, d: 8, npcZ: -0.9 },
  { type: 'quest', title: 'Quest Giver', name: 'Saga Keeper Inga', color: 0xffe08a, x: -23, z: -150, ry: Math.PI / 2, w: 7, d: 7, npcZ: -0.6 },
  { type: 'quest', title: 'Chronicler', name: 'Lore Keeper Ottar', color: 0xffe08a, x: 23, z: -180, ry: -Math.PI / 2, w: 7, d: 7, npcZ: -0.6 },
  { type: 'guild', title: 'Guildhouse Steward', name: 'Steward Eir', color: 0xd0b0ff, x: -27, z: -205, ry: Math.PI / 2, w: 10, d: 9, npcZ: -0.5 },
  // East avenue: stone merchant, arena herald and holiday handler.
  { type: 'stones', title: 'Stone & Scroll Merchant', name: 'Runemaster Edda', color: 0xc8a8ff, x: 100, z: -22, ry: 0, w: 8, d: 8, npcZ: -0.8 },
  { type: 'arena', title: 'Arena Herald', name: 'Herald Tyr', color: 0xff7a7a, x: 120, z: 24, ry: Math.PI, w: 8, d: 9, npcZ: -1.35 },
  { type: 'holiday', title: 'Holiday Handler', name: 'Festival Keeper Sol', color: 0xff8ac8, x: 155, z: -22, ry: 0, w: 8, d: 8, npcZ: -0.9 },
  // West avenue: equipment merchant, daily herald and postmaster.
  { type: 'equipment', title: 'Equipment Merchant', name: 'Armorer Halstein', color: 0xffb070, x: -105, z: -22, ry: 0, w: 9, d: 8, npcZ: -0.9 },
  { type: 'daily', title: 'Daily Quest Herald', name: 'Herald Dagmar', color: 0xffc86a, x: -130, z: 23.5, ry: Math.PI, w: 7, d: 7, npcZ: -0.6 },
  { type: 'mailbox', title: 'Postmaster', name: 'Courier Vifil', color: 0x9ae8f0, x: -165, z: -22, ry: 0, w: 8, d: 8, npcZ: -0.9 },
  // South avenue: forge and the Job Master.
  { type: 'forge', title: 'Forge Master', name: 'Smith Brokk', color: 0xff8a3a, x: -24, z: 95, ry: Math.PI / 2, w: 10, d: 9, npcZ: -1.4 },
  { type: 'job', title: 'Job Master', name: 'Jarl Hallvard', color: 0xffd24a, x: 23, z: 125, ry: -Math.PI / 2, w: 9, d: 8, npcZ: -0.8 }
] as const;

export type TerraceId = 'guild' | 'templeLow' | 'templeHigh';
export interface TerraceStairSpec { side: 'south' | 'east'; center: number; width: number; steps: number; }
export interface TerraceSpec {
  x0: number; x1: number; z0: number; z1: number;
  /** Walkable top surface (absolute citadel-local y, including CITADEL_SPEC.floorY). */
  top: number;
  stair: TerraceStairSpec;
  /** Decorative wing hall footprint (blocks walking) in citadel-local coordinates. */
  hall: { x: number; z: number; w: number; d: number };
}

const F = CITADEL_SPEC.floorY;
export const TERRACES: Record<TerraceId, TerraceSpec> = {
  guild: {
    x0: 80, x1: 140, z0: -172, z1: -128, top: F + 1.2,
    stair: { side: 'south', center: 110, width: 10, steps: 4 },
    hall: { x: 110, z: -156, w: 14, d: 10 }
  },
  templeLow: {
    x0: -165, x1: -110, z0: -108, z1: -68, top: F + 1.2,
    stair: { side: 'south', center: -137.5, width: 10, steps: 4 },
    hall: { x: -155, z: -99, w: 7, d: 6 }
  },
  templeHigh: {
    x0: -165, x1: -145, z0: -108, z1: -88, top: F + 1.8,
    stair: { side: 'east', center: -98, width: 6, steps: 2 },
    hall: { x: -155, z: -98, w: 7, d: 6 }
  }
};

/** Grand court furniture: spaced out around the central monument, never on the avenue lanes. */
export const COURT_PROPS = {
  stalls: [
    { x: 24, z: 9, ry: 0, hx: 2.4, hz: 1.8 },
    { x: 24, z: -9, ry: Math.PI, hx: 2.4, hz: 1.8 },
    { x: -24, z: 9, ry: 0, hx: 2.4, hz: 1.8 },
    { x: -24, z: -9, ry: Math.PI, hx: 2.4, hz: 1.8 }
  ],
  well: { x: -20, z: -24, r: 1.6 },
  waystone: { x: 20, z: 24, r: 1.1 },
  /**
   * Teleport crystal in the open north-east quarter of the grand court: clear of the well, the four market stalls,
   * the waystone, the corner braziers/banners and the avenue lanes. `r` is the solid footprint radius (blocks
   * walking); `arrivalDx`/`arrivalDz` is the hero landing spot beside it, facing the crystal at `arrivalYaw`;
   * `height` is the crystal body height in metres.
   */
  teleportCrystal: { x: 19.5, z: -20.5, r: 1.05, interactRadius: 5.5, arrivalDx: -3.6, arrivalDz: 0, arrivalYaw: Math.PI / 2, height: 3.8 },
  /** Central monument footprint blocked for walking (the plinth of the continent monument). */
  monument: { hx: 14, hz: 11 }
} as const;


/** Vardfjell (first citadel) manors: medieval stone-and-timber houses and Gothic stone manors along the avenues.
 *  `x`,`z` is the footprint centre, `w` the facade width along local x, `d` the depth along local z, and `ry` turns
 *  the door (local +z) toward the avenue (0 = +z, Math.PI = -z, +-Math.PI/2 = -+x). The footprint is the full outer box (buttresses and steps included). */
export type ManorKind = 'medieval' | 'gothic';
export interface ManorSpec { kind: ManorKind; x: number; z: number; w: number; d: number; ry: number; }
export const MANORS: readonly ManorSpec[] = [
  { kind: 'gothic', x: 24, z: -72, w: 12, d: 10, ry: -Math.PI / 2 },
  { kind: 'medieval', x: 24, z: -146, w: 13, d: 11, ry: -Math.PI / 2 },
  { kind: 'medieval', x: -24, z: -120, w: 13, d: 11, ry: Math.PI / 2 },
  { kind: 'gothic', x: -24, z: -176, w: 12, d: 10, ry: Math.PI / 2 },
  { kind: 'medieval', x: 24, z: 100, w: 13, d: 11, ry: -Math.PI / 2 },
  { kind: 'gothic', x: 24, z: 198, w: 12, d: 10, ry: -Math.PI / 2 },
  { kind: 'medieval', x: -24, z: 204, w: 13, d: 11, ry: Math.PI / 2 },
  { kind: 'gothic', x: 88, z: 24, w: 12, d: 10, ry: Math.PI },
  { kind: 'medieval', x: 127, z: -24, w: 13, d: 11, ry: 0 },
  { kind: 'gothic', x: 197, z: -24, w: 12, d: 10, ry: 0 },
  { kind: 'gothic', x: -60, z: 24, w: 12, d: 10, ry: Math.PI },
  { kind: 'medieval', x: -96, z: 24, w: 13, d: 10, ry: Math.PI },
  { kind: 'medieval', x: -64, z: -24, w: 13, d: 11, ry: 0 },
  { kind: 'gothic', x: -135, z: -24, w: 12, d: 10, ry: 0 },
  { kind: 'medieval', x: 48, z: -40, w: 14, d: 11, ry: -Math.PI / 2 },
  { kind: 'gothic', x: 48, z: -138, w: 11, d: 9, ry: -Math.PI / 2 },
  { kind: 'medieval', x: -48, z: -104, w: 14, d: 11, ry: Math.PI / 2 },
  { kind: 'gothic', x: -48, z: -148, w: 11, d: 9, ry: Math.PI / 2 },
  { kind: 'gothic', x: 48, z: 44, w: 11, d: 9, ry: -Math.PI / 2 },
  { kind: 'medieval', x: 48, z: 172, w: 15, d: 11, ry: -Math.PI / 2 },
  { kind: 'medieval', x: -48, z: 52, w: 14, d: 11, ry: Math.PI / 2 },
  { kind: 'gothic', x: -48, z: 100, w: 11, d: 9, ry: Math.PI / 2 },
  { kind: 'gothic', x: 132, z: 48, w: 11, d: 9, ry: Math.PI },
  { kind: 'medieval', x: 176, z: 48, w: 15, d: 11, ry: Math.PI },
  { kind: 'medieval', x: 92, z: -48, w: 14, d: 11, ry: 0 },
  { kind: 'gothic', x: -66, z: 48, w: 11, d: 9, ry: Math.PI },
  { kind: 'medieval', x: -112, z: 48, w: 14, d: 11, ry: Math.PI },
  { kind: 'medieval', x: -132, z: -48, w: 14, d: 11, ry: 0 },
] as const;

/** Axis-aligned footprint of a manor spec (ry is a multiple of pi/2, so the box stays axis-aligned). */
export function manorFootprint(m: ManorSpec): { x0: number; x1: number; z0: number; z1: number } {
  const swap = Math.abs(Math.abs(m.ry) - Math.PI / 2) < 1e-6;
  const hx = (swap ? m.d : m.w) / 2, hz = (swap ? m.w : m.d) / 2;
  return { x0: m.x - hx, x1: m.x + hx, z0: m.z - hz, z1: m.z + hz };
}

/** Rotated-rectangle test for the analytic floor field: true when local (dx,dz) is inside the manor footprint. */
export function manorContains(m: ManorSpec, dx: number, dz: number, pad = 0): boolean {
  const c = Math.cos(m.ry), s = Math.sin(m.ry);
  const ox = dx - m.x, oz = dz - m.z;
  const lx = ox * c - oz * s, lz = ox * s + oz * c;
  return Math.abs(lx) <= m.w / 2 + pad && Math.abs(lz) <= m.d / 2 + pad;
}

/** Role-building walk-in doorway: 2.0 m clear opening, wall thickness 0.42 m, interior slab +0.05 m. */
export const ROLE_DOOR = { width: 2.0, half: 1.0, wall: 0.42, floorLift: 0.05 } as const;

/** Service quarter sheds in citadel-local coordinates (solid ones block walking). */
export const SERVICE_SHEDS: readonly { x: number; z: number; w: number; d: number; kind: 'barracks' | 'store' | 'stable' | 'laundry' | 'kitchen'; ry: number }[] = [
  { x: 117, z: 123.5, w: 9, d: 5, kind: 'barracks', ry: Math.PI },
  { x: 74, z: 124, w: 7, d: 5, kind: 'store', ry: 0 },
  { x: 109, z: 128, w: 6, d: 4.2, kind: 'laundry', ry: Math.PI },
  { x: 124, z: 118, w: 6, d: 5, kind: 'kitchen', ry: Math.PI },
  { x: 107, z: 122.5, w: 6, d: 6, kind: 'stable', ry: -Math.PI / 2 }
];

/** Footprint (AABB) of a role building, including wall thickness; used by gap tests and collision. */
export function roleFootprint(def: RoleBuildingSpec): { x0: number; x1: number; z0: number; z1: number } {
  const swap = Math.abs(Math.abs(def.ry) - Math.PI / 2) < 1e-6;
  const hx = (swap ? def.d : def.w) / 2, hz = (swap ? def.w : def.d) / 2;
  return { x0: def.x - hx, x1: def.x + hx, z0: def.z - hz, z1: def.z + hz };
}

/** Gap between two axis-aligned footprints in metres (0 when they overlap). */
export function footprintGap(a: { x0: number; x1: number; z0: number; z1: number }, b: { x0: number; x1: number; z0: number; z1: number }): number {
  const dx = Math.max(0, a.x0 - b.x1, b.x0 - a.x1);
  const dz = Math.max(0, a.z0 - b.z1, b.z0 - a.z1);
  return Math.hypot(dx, dz);
}

/** True when a local point lies inside the flat paved citadel square. */
export function inCitadelSquare(dx: number, dz: number, half = CITADEL_SPEC.half): boolean {
  return Math.abs(dx) <= half && Math.abs(dz) <= half;
}

/** The paving inlay (court, avenues, open plazas, training yard, outer bailey) is drawn 1 mm proud of the main stone
 *  slab so the two never z-fight. This is the single source for that lift. */
export const CITADEL_PAVING_LIFT = 0.001;
/** Local y of the top of the open paved floor (main stone slab + paving lift). */
export const CITADEL_PAVING_TOP = CITADEL_SPEC.floorY + CITADEL_PAVING_LIFT;

/** Open stone plazas drawn on the interior (see buildAvenuesAndCourt): centre and radius. */
export const COURT_PLAZAS: readonly { x: number; z: number; r: number }[] = [
  { x: 110, z: -100, r: 12 }, { x: 86, z: 68, r: 13 }, { x: -85, z: 100, r: 15 }, { x: -85, z: -58, r: 13 }
] as const;

/** Apex distance of the octagonal grand court (flat sides face the avenues and the diagonals). */
const COURT_APOTHEM = COURT_RADIUS * Math.cos(Math.PI / 8);
const AVENUE_START = COURT_RADIUS - 4;

/**
 * Local top of the drawn stone or paving surface at citadel-local (x, z) inside the walls: terrace tops, the 1 mm
 * raised paving (octagonal court, 24 m avenues, plazas, training yard, bailey) and the main stone slab otherwise.
 * Every citadel prop, lamp and decor piece is placed on this height, and the flush audit measures against it.
 */
export function citadelSurfaceTop(x: number, z: number): number {
  // Raised terraces (the slab top is exactly T.top). Upper before lower: templeHigh sits inside templeLow.
  for (const id of ['templeHigh', 'templeLow', 'guild'] as const) {
    const T = TERRACES[id];
    if (x >= T.x0 && x <= T.x1 && z >= T.z0 && z <= T.z1) return T.top;
  }
  // Octagonal grand court: |x| <= a, |z| <= a and |x| + |z| <= a * sqrt(2).
  const ax = Math.abs(x), az = Math.abs(z);
  if (ax <= COURT_APOTHEM && az <= COURT_APOTHEM && ax + az <= COURT_APOTHEM * Math.SQRT2) return CITADEL_PAVING_TOP;
  // Four 24 m avenues from the court edge to the inner wall face.
  const onAvenueX = ax <= AVENUE_HALF && az >= AVENUE_START && az <= CITADEL_SPEC.innerHalf;
  const onAvenueZ = az <= AVENUE_HALF && ax >= AVENUE_START && ax <= CITADEL_SPEC.innerHalf;
  if (onAvenueX || onAvenueZ) return CITADEL_PAVING_TOP;
  // Open-ground plazas, training yard and outer bailey pads.
  for (const p of COURT_PLAZAS) if (Math.hypot(x - p.x, z - p.z) <= p.r) return CITADEL_PAVING_TOP;
  const Y = CITADEL_SPEC.trainingYard, B = CITADEL_SPEC.outerBailey;
  if (x >= Y.x0 && x <= Y.x1 && z >= Y.z0 && z <= Y.z1) return CITADEL_PAVING_TOP;
  if (x >= B.x0 && x <= B.x1 && z >= B.z0 && z <= B.z1) return CITADEL_PAVING_TOP;
  return CITADEL_SPEC.floorY;
}
