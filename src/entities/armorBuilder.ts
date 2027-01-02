// Procedural builder for armor batch 1 (levels 1-100): six full-body armor sets built from the six reference
// pictures. Shared by the GLB writer (scripts/build-armor-glb.ts) and the in-game fallback mesh.
// Every set is built in the hero rig's own limb-local frames, so on equip each part binds straight onto the matching
// rig group (body, torso, arms, forearms, legs, shins, head) and moves with the skeleton. The standalone GLB places
// the same parts at the rig's rest offsets so the file is also a complete armor model on its own.
// Six PBR materials: cloth, accent cloth (fur / tabard), metal, trim, emissive gem and emissive glow.
// No image textures: vertex colours carry soft shading, so files stay small for phones.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ArmorDef, ArmorPiece, ArmorStyle } from '../../shared/armorSets';
import { getTextures } from '../core/textures';
import { onHeroMaps } from '../core/heroTex';

export type ArmorMatKey = 'cloth' | 'accent' | 'metal' | 'trim' | 'glow';
export const ARMOR_MAT_KEYS: readonly ArmorMatKey[] = ['cloth', 'accent', 'metal', 'trim', 'glow'];
export const ARMOR_MAT_NAMES: Record<ArmorMatKey, string> = {
  cloth: 'ArmorCloth', accent: 'ArmorAccent', metal: 'ArmorMetal', trim: 'ArmorTrim', glow: 'ArmorGlow'
};
export const ARMOR_PIECES: readonly ArmorPiece[] = ['body', 'torso', 'arm_l', 'arm_r', 'fore_l', 'fore_r', 'leg_l', 'leg_r', 'shin_l', 'shin_r', 'head'];

/** Rig group each armor part binds to on equip. */
export const ARMOR_PIECE_PARENT: Record<ArmorPiece, string> = {
  body: 'body', torso: 'torso', head: 'head',
  arm_l: 'armL', arm_r: 'armR', fore_l: 'foreL', fore_r: 'foreR',
  leg_l: 'legL', leg_r: 'legR', shin_l: 'shinL', shin_r: 'shinR'
};

/** Rest offset of each part from the armor root (body space), used by the standalone GLB layout. */
export const ARMOR_PIECE_OFFSET: Record<ArmorPiece, [number, number, number]> = {
  body: [0, 0, 0], torso: [0, 1.28, 0], head: [0, 2.18, 0.012],
  arm_l: [-0.334, 1.895, 0], arm_r: [0.334, 1.895, 0],
  fore_l: [-0.334, 1.455, 0], fore_r: [0.334, 1.455, 0],
  leg_l: [-0.16, 1.12, 0], leg_r: [0.16, 1.12, 0],
  shin_l: [-0.16, 0.62, 0], shin_r: [0.16, 0.62, 0]
};

/** Boot sole plane in shin-local space (same as the rig's sneaker sole). */
export const ARMOR_SOLE_Y = -0.621;

type Knot = [number, number, number, number?, number?, number?]; // [y, rx, rzFront, rzBack?, ox?, oz?]
type FootKnot = [number, number, number, number];                 // [z, rx, ry, cy]
type Fold = { amp?: number; n?: number; phase?: number; hemWave?: number };
/** Extra per-piece options: dark tint multiplier for vertex colours, and a fit tag used by the armor fit tests. */
type AddOpts = { tint?: number; fit?: { kind: 'hem' | 'clasp'; label: string; refs: THREE.BufferGeometry[] } };
type AddFn = (part: ArmorPiece, key: ArmorMatKey | 'gem', geo: THREE.BufferGeometry, x?: number, y?: number, z?: number, rx?: number, ry?: number, rz?: number, sx?: number, sy?: number, sz?: number, opts?: AddOpts) => void;
export interface ArmorFitFeature { kind: 'hem' | 'clasp'; label: string; piece: ArmorPiece; geo: THREE.BufferGeometry; refs: THREE.BufferGeometry[]; }

// ---------------------------------------------------------------- geometry helpers
function loftY(knotsIn: Knot[], seg: number, rows: number, thetaStart = 0, thetaLen = Math.PI * 2, fold: Fold = {}): THREE.BufferGeometry {
  // Knots may be listed bottom-to-top or top-to-bottom in the builder; sort them once so the loft always interpolates by y.
  const knots = [...knotsIn].sort((a, b) => a[0] - b[0]);
  const y0 = knots[0][0], y1 = knots[knots.length - 1][0];
  const amp = fold.amp ?? 0, fn = fold.n ?? 6, ph = fold.phase ?? 0.4, hem = fold.hemWave ?? 0;
  const at = (y: number): [number, number, number, number, number] => {
    let k = 0;
    while (k < knots.length - 2 && y > knots[k + 1][0]) k++;
    const a = knots[k], b = knots[k + 1];
    const t = Math.max(0, Math.min(1, (y - a[0]) / Math.max(1e-6, b[0] - a[0])));
    const s = t * t * (3 - 2 * t);
    const L = (u: number, v: number): number => u + (v - u) * s;
    // Knot layout: [y, rx, rzFront, rzBack?, ox?, oz?].
    return [L(a[1], b[1]), L(a[2], b[2]), L(a[4] ?? 0, b[4] ?? 0), L(a[5] ?? 0, b[5] ?? 0), L(a[3] ?? a[2], b[3] ?? b[2])];
  };
  const pos: number[] = [], idx: number[] = [];
  for (let j = 0; j <= rows; j++) {
    const t = j / rows, y = y0 + (y1 - y0) * t;
    const [rx, rzF, ox, oz, rzB] = at(y);
    const drape = Math.pow(1 - t, 1.25);
    for (let i = 0; i <= seg; i++) {
      const th = thetaStart + thetaLen * (i / seg);
      const f = amp * drape * (0.62 * Math.sin(fn * th + ph + 2.1 * t) + 0.38 * Math.sin((fn + 3) * th + ph * 1.7 - 2.6 * t));
      const k = 1 + f;
      const wy = hem ? hem * drape * Math.sin(fn * th + ph + 0.7) : 0;
      const ct = Math.cos(th);
      const rz = rzB + (rzF - rzB) * (0.5 + 0.5 * ct);
      pos.push(rx * k * Math.sin(th) + ox, y + wy, rz * k * ct + oz);
    }
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < seg; i++) {
    const a = j * (seg + 1) + i, b = a + 1, c = a + seg + 1, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// A trim band that follows an existing loft exactly: same knots, same theta range, same fold and hem wave, with a
// small outward grow. Used for hems and edge bands so they sit on the cloth instead of standing off it.
function loftBand(knotsIn: Knot[], y0: number, y1: number, seg: number, rows: number, thetaStart: number, thetaLen: number, fold: Fold = {}, grow = 0.003): THREE.BufferGeometry {
  const knots = [...knotsIn].sort((a, b) => a[0] - b[0]);
  const minY = knots[0][0], maxY = knots[knots.length - 1][0];
  const amp = fold.amp ?? 0, fn = fold.n ?? 6, ph = fold.phase ?? 0.4, hem = fold.hemWave ?? 0;
  const at = (y: number): [number, number, number, number, number] => {
    let k = 0;
    while (k < knots.length - 2 && y > knots[k + 1][0]) k++;
    const a = knots[k], b = knots[k + 1];
    const t = Math.max(0, Math.min(1, (y - a[0]) / Math.max(1e-6, b[0] - a[0])));
    const s = t * t * (3 - 2 * t);
    const L = (u: number, v: number): number => u + (v - u) * s;
    return [L(a[1], b[1]), L(a[2], b[2]), L(a[4] ?? 0, b[4] ?? 0), L(a[5] ?? 0, b[5] ?? 0), L(a[3] ?? a[2], b[3] ?? b[2])];
  };
  const pos: number[] = [], idx: number[] = [];
  for (let j = 0; j <= rows; j++) {
    const y = y0 + (y1 - y0) * (j / rows);
    const tg = Math.max(0, Math.min(1, (y - minY) / Math.max(1e-6, maxY - minY)));
    const drape = Math.pow(1 - tg, 1.25);
    const [rx0, rzF, ox, oz, rzB] = at(y);
    for (let i = 0; i <= seg; i++) {
      const th = thetaStart + thetaLen * (i / seg);
      const f = amp * drape * (0.62 * Math.sin(fn * th + ph + 2.1 * tg) + 0.38 * Math.sin((fn + 3) * th + ph * 1.7 - 2.6 * tg));
      const k = 1 + f;
      const wy = hem ? hem * drape * Math.sin(fn * th + ph + 0.7) : 0;
      const ct = Math.cos(th);
      const rz = rzB + (rzF - rzB) * (0.5 + 0.5 * ct);
      pos.push((rx0 + grow) * k * Math.sin(th) + ox, y + wy, (rz + grow) * k * ct + oz);
    }
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < seg; i++) {
    const a = j * (seg + 1) + i, b = a + 1, c = a + seg + 1, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function loftZ(knots: FootKnot[], seg: number, rows: number, flatBottom = -1e9): THREE.BufferGeometry {
  const z0 = knots[0][0], z1 = knots[knots.length - 1][0];
  const at = (z: number): [number, number, number] => {
    let k = 0;
    while (k < knots.length - 2 && z > knots[k + 1][0]) k++;
    const a = knots[k], b = knots[k + 1];
    const t = Math.max(0, Math.min(1, (z - a[0]) / Math.max(1e-6, b[0] - a[0])));
    const s = t * t * (3 - 2 * t);
    return [a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s, a[3] + (b[3] - a[3]) * s];
  };
  const pos: number[] = [], idx: number[] = [];
  const flat = flatBottom > -1e8;
  for (let j = 0; j <= rows; j++) {
    const z = z0 + (z1 - z0) * (j / rows);
    const [rx, ry, cy] = at(z);
    for (let i = 0; i <= seg; i++) {
      const th = (i / seg) * Math.PI * 2;
      let y = cy + ry * Math.cos(th);
      if (flat && y < flatBottom + 0.013) y = flatBottom;
      pos.push(rx * Math.sin(th), y, z);
    }
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < seg; i++) {
    const a = j * (seg + 1) + i, b = a + 1, c = a + seg + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const n = seg + 1;
  for (const end of [0, 1] as const) {
    const row = end === 0 ? 0 : rows;
    const [rx, ry, cy] = at(end === 0 ? z0 : z1);
    void rx;
    const my = flat ? Math.max(cy, flatBottom) : cy;
    const ci = pos.length / 3;
    pos.push(0, my, end === 0 ? z0 : z1);
    for (let i = 0; i < seg; i++) {
      const a = row * n + i, b = a + 1;
      if (end === 0) idx.push(a, b, ci); else idx.push(b, a, ci);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function plateGeo(points: [number, number][], depth: number, bevel = 0): THREE.BufferGeometry {
  const sh = new THREE.Shape();
  sh.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) sh.lineTo(points[i][0], points[i][1]);
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, {
    depth: Math.max(0.0005, depth - 2 * bevel), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel,
    bevelSegments: 1, steps: 1, curveSegments: 1
  });
  g.translate(0, 0, -(depth - 2 * bevel) / 2);
  g.computeVertexNormals();
  return g;
}

function flatGeo(points: [number, number][]): THREE.BufferGeometry {
  const sh = new THREE.Shape();
  sh.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) sh.lineTo(points[i][0], points[i][1]);
  sh.closePath();
  const g = new THREE.ShapeGeometry(sh, 1);
  g.computeVertexNormals();
  return g;
}

// Crownwarden side cloth ribbon: a curved, pleated strip (rows x columns) from under the pauldron down to the hip.
// A single double-sided surface with baked folds, a wavy width and a slightly irregular hem, so it reads as cloth
// instead of a flat card and never leaves a dark gap at the shoulder seam.
function ribbonGeo(sx: number): THREE.BufferGeometry {
  const rows = 7, cols = 5;
  const pos: number[] = [], idx: number[] = [];
  for (let j = 0; j < rows; j++) {
    const v = j / (rows - 1);
    const yBase = 0.615 - v * 0.53;
    const halfW = 0.088 + 0.012 * Math.sin(v * 4.2 + 0.7);
    for (let i = 0; i < cols; i++) {
      const t = (i / (cols - 1)) * 2 - 1;
      const hem = v * v * (0.018 * Math.sin(t * 2.6 + 0.4) - t * (t < 0 ? 0.016 : 0.009));
      const swell = Math.sin(v * Math.PI);
      const x = sx * (0.305 - 0.04 * (t + 1) * 0.5 + 0.012 * swell * Math.cos(v * 6.0 + t * 1.7));
      const z = 0.025 + t * (halfW + 0.014 * swell) + 0.014 * Math.sin(v * 10.0 + t * 1.8) * (0.3 + 0.7 * v);
      pos.push(x, yBase + hem, z);
    }
  }
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
    const a = j * cols + i, b = a + 1, c = a + cols, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function place(g: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): THREE.BufferGeometry {
  g.applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz)
  ));
  return g;
}

const sphereG = (): THREE.BufferGeometry => new THREE.SphereGeometry(1, 10, 6);
// Rounded cloth shoulder ball that fills the joint under the pauldron (low poly: 24 triangles per arm).
const shoulderBallG = (): THREE.BufferGeometry => new THREE.SphereGeometry(1, 6, 3);
const icoG = (): THREE.BufferGeometry => new THREE.IcosahedronGeometry(1, 1);
const octaG = (): THREE.BufferGeometry => new THREE.OctahedronGeometry(1, 0);
const coneG = (r: number, h: number, seg = 6): THREE.BufferGeometry => new THREE.ConeGeometry(r, h, seg);
const cylG = (rt: number, rb: number, h: number, seg = 10, open = false): THREE.BufferGeometry => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
const torusG = (r: number, t: number, seg = 14, tube = 4): THREE.BufferGeometry => new THREE.TorusGeometry(r, t, tube, seg);
const boxG = (w: number, h: number, d: number, _r = 0.012): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d);

const FLAME: [number, number][] = [[-0.055, 0], [0.045, 0.015], [0.075, 0.09], [0.035, 0.15], [0.07, 0.23], [0.005, 0.33], [-0.02, 0.22], [-0.075, 0.16], [-0.04, 0.08], [-0.095, 0.045]];
const LEAF: [number, number][] = [[0, 0], [0.05, 0.055], [0.036, 0.135], [0, 0.21], [-0.036, 0.135], [-0.05, 0.055]];
const TASSET: [number, number][] = [[-0.085, 0], [0.085, 0], [0.075, -0.22], [0, -0.32], [-0.075, -0.22]];

// ---------------------------------------------------------------- per-part geometry
function cleanGeo(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const clean: THREE.BufferGeometry[] = [];
  for (const g0 of parts) {
    const g = g0.index ? g0.toNonIndexed() : g0.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    const pos = g.attributes.position, nrm = g.attributes.normal;
    const col = new Float32Array(pos.count * 3);
    const tint = (g0.userData?.tint as number | undefined) ?? 1;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const grain = 0.5 + 0.5 * Math.sin(x * 149.1 + y * 83.7 + z * 61.3);
      const up = 0.5 + 0.5 * Math.min(1, Math.max(-1, nrm.getY(i)));
      const shade = Math.min(1, Math.max(0.7, 0.76 + 0.12 * up + 0.07 * grain)) * tint;
      col[i * 3] = shade; col[i * 3 + 1] = shade; col[i * 3 + 2] = shade;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    if (g.attributes.uv) g.deleteAttribute('uv');
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', pos.clone());
    out.setAttribute('normal', g.attributes.normal.clone());
    out.setAttribute('color', g.attributes.color.clone());
    clean.push(out);
  }
  return clean.length === 1 ? clean[0] : mergeGeometries(clean, false)!;
}

type Buckets = Record<ArmorPiece, Partial<Record<ArmorMatKey, THREE.BufferGeometry[]>>>;

function emptyBuckets(): Buckets {
  const b = {} as Buckets;
  for (const p of ARMOR_PIECES) b[p] = {};
  return b;
}

function builder(def: ArmorDef, fits?: ArmorFitFeature[]) {
  const B = emptyBuckets();
  const add: AddFn = (part, key, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx, opts) => {
    const k: ArmorMatKey = key === 'gem' ? 'glow' : key;
    const b = B[part]!;
    const g = plain(place(geo, x, y, z, rx, ry, rz, sx, sy, sz));
    if (opts?.tint !== undefined) g.userData.tint = opts.tint;
    if (opts?.fit && fits) fits.push({
      kind: opts.fit.kind, label: opts.fit.label, piece: part, geo: g.clone(),
      refs: opts.fit.refs.map((r) => r.clone())
    });
    (b[k] ??= []).push(g);
  };
  return { B, add };
}

function plain(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g.clone();
  if (!out.attributes.normal) out.computeVertexNormals();
  if (out.attributes.uv) out.deleteAttribute('uv');
  return out;
}

// One fitted limb tube (sleeve, trouser, greave). Used by every set so no bare limb is left when the cloth hides.
function sleeve(add: (part: ArmorPiece, key: ArmorMatKey | 'gem', geo: THREE.BufferGeometry, x?: number, y?: number, z?: number, rx?: number, ry?: number, rz?: number, sx?: number, sy?: number, sz?: number) => void, part: ArmorPiece, key: ArmorMatKey, knots: Knot[], seg = 14, rows = 8): void {
  add(part, key, loftY(knots, 12, 6));
}
const UPPER_ARM: Knot[] = [
  [-0.50, 0.06, 0.06, 0.062], [-0.45, 0.071, 0.071, 0.074], [-0.36, 0.077, 0.081, 0.085],
  [-0.24, 0.087, 0.093, 0.093], [-0.12, 0.097, 0.102, 0.101], [-0.02, 0.108, 0.108, 0.108],
  [0.04, 0.098, 0.098, 0.098], [0.07, 0.002, 0.002, 0.002]
];
// Follows the rig's kept forearm sleeve (centred near z 0, forward-shifted cuff) and stays 1-1.5 cm clear of it.
const FOREARM: Knot[] = [
  [-0.395, 0.06, 0.058, 0.06, 0, 0.04], [-0.36, 0.064, 0.064, 0.064, 0, 0.03],
  [-0.3, 0.072, 0.071, 0.07, 0, 0.02], [-0.24, 0.079, 0.08, 0.078, 0, 0.015],
  [-0.17, 0.088, 0.09, 0.088, 0, 0.008], [-0.1, 0.09, 0.092, 0.086, 0, 0.004],
  [-0.03, 0.086, 0.078, 0.086, 0, -0.002], [0.03, 0.082, 0.074, 0.082, 0, -0.004],
  [0.09, 0.076, 0.07, 0.078, 0, -0.004]
];
const THIGH: Knot[] = [
  [-0.48, 0.078, 0.084, 0.076], [-0.4, 0.09, 0.097, 0.086], [-0.28, 0.104, 0.111, 0.098],
  [-0.14, 0.113, 0.116, 0.108], [-0.02, 0.108, 0.106, 0.104], [0.08, 0.07, 0.076, 0.068], [0.13, 0.03, 0.034, 0.03]
];
const SHIN: Knot[] = [
  [-0.5, 0.06, 0.064, 0.062, 0, 0.006], [-0.44, 0.064, 0.068, 0.066, 0, 0.008],
  [-0.36, 0.062, 0.064, 0.066, 0, 0.004], [-0.28, 0.072, 0.07, 0.078, 0, 0.004],
  [-0.18, 0.085, 0.08, 0.09, 0, 0.004], [-0.08, 0.088, 0.092, 0.084, 0, 0.004],
  [0.0, 0.085, 0.102, 0.078, 0, 0.006], [0.07, 0.078, 0.088, 0.076, 0, 0.004]
];
// Boot upper last in shin-local space (z = heel -> toe): a low heel counter at the back, an ankle bulge that rises to
// swallow the greave bottom (-0.50), an instep, and a broad flat-topped toe box with a blunt front. The bottom of the
// last (-0.597) sits inside the separate dark sole layer (top -0.586, bottom ARMOR_SOLE_Y = -0.621).
const BOOT: FootKnot[] = [
  [-0.155, 0.044, 0.046, -0.551], [-0.118, 0.072, 0.068, -0.529], [-0.060, 0.086, 0.080, -0.517],
  [0.000, 0.093, 0.100, -0.497], [0.055, 0.098, 0.104, -0.493], [0.115, 0.103, 0.092, -0.505],
  [0.180, 0.107, 0.074, -0.523], [0.245, 0.102, 0.058, -0.539], [0.292, 0.084, 0.046, -0.551],
  [0.320, 0.048, 0.032, -0.565]
];
/** Dark sole layer: stations [z, half width, top y]. Heel block top is higher than the forefoot sole, so a heel step
 *  and a straight sole line show at the side; the bottom is flat on ARMOR_SOLE_Y from heel to toe. */
const BOOT_SOLE: [number, number, number][] = [
  [-0.160, 0.046, -0.571], [-0.120, 0.078, -0.569], [-0.088, 0.088, -0.572], [-0.080, 0.090, -0.586],
  [0.045, 0.096, -0.586], [0.160, 0.108, -0.586], [0.265, 0.104, -0.584], [0.325, 0.050, -0.586]
];
/** Flat-bottomed sole block (60 tris) with a raised heel block and a straight side wall (the dark sole line). */
function bootParts(add: AddFn, part: ArmorPiece, bootKey: ArmorMatKey): void {
  add(part, bootKey, loftZ(BOOT, 12, 7));
  // Dark leather sole/welt in the cloth bucket (same draw call) with a low vertex-colour tint so it never blooms.
  add(part, 'cloth', bootSoleGeo(), 0, 0, 0, 0, 0, 0, 1, 1, 1, { tint: 0.24 });
}

function bootSoleGeo(): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  const n = BOOT_SOLE.length;
  for (const [z, rx, top] of BOOT_SOLE) {
    pos.push(rx, ARMOR_SOLE_Y, z, -rx, ARMOR_SOLE_Y, z, rx, top, z, -rx, top, z);
  }
  for (let i = 0; i < n - 1; i++) {
    const a = i * 4, b = a + 4;
    // bottom (0,1) and top (2,3) strips
    idx.push(a, b, a + 1, a + 1, b, b + 1);
    idx.push(a + 2, a + 3, b + 2, a + 3, b + 3, b + 2);
    // right side (0,2) and left side (1,3)
    idx.push(a, a + 2, b, b, a + 2, b + 2);
    idx.push(a + 1, b + 1, a + 3, a + 3, b + 1, b + 3);
  }
  // back cap and front cap
  idx.push(0, 1, 2, 1, 3, 2);
  const e = (n - 1) * 4;
  idx.push(e, e + 2, e + 1, e + 1, e + 2, e + 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------- set-specific dressing
function addFlame(add: ReturnType<typeof builder>['add'], part: ArmorPiece, x: number, y: number, z: number, ry: number, sc = 1, rz = 0): void {
  add(part, 'glow', flatGeo(FLAME), x, y, z, 0, ry, rz, sc, sc, sc);
}

function buildArmor(def: ArmorDef, fits?: ArmorFitFeature[]): Buckets {
  const { B, add } = builder(def, fits);
  const st = def.style;
  const robeLike = st === 'robe' || st === 'verdant' || st === 'radiant';
  const plateLike = st === 'plate' || st === 'crystal' || st === 'forest';

  // ============================================================ TORSO
  const torsoKnots: Knot[] = [
    [0.06, 0.236, 0.168, 0.178], [0.14, 0.234, 0.164, 0.173], [0.26, 0.218, 0.153, 0.158],
    [0.37, 0.22, 0.16, 0.156], [0.47, 0.246, 0.19, 0.164], [0.56, 0.278, 0.202, 0.176],
    [0.63, 0.29, 0.186, 0.18], [0.685, 0.225, 0.15, 0.155], [0.725, 0.125, 0.108, 0.118]
  ];
  const torsoRefGeo = plateLike
    ? loftY(torsoKnots, 20, 9)
    : loftY(torsoKnots.map((k) => [k[0], k[1] - 0.006, k[2] - 0.006, (k[3] ?? 0) - 0.006, k[4], k[5]] as Knot), 18, 9);
  add('torso', plateLike ? 'metal' : 'cloth', torsoRefGeo);
  // Gorget: a high collar and neck guard so the kept neck skin is framed, not left bare (the class jacket collar is hidden).
  add('torso', plateLike ? 'metal' : 'cloth', loftY([[0.64, 0.128, 0.115, 0.125], [0.71, 0.1, 0.095, 0.098, 0, -0.004], [0.78, 0.086, 0.084, 0.086, 0, 0.004], [0.85, 0.086, 0.084, 0.086, 0, 0.012]], 16, 5));
  add('torso', 'trim', loftY([[0.835, 0.09, 0.087, 0.09, 0, 0.012], [0.872, 0.09, 0.087, 0.09, 0, 0.012]], 16, 1));
  add('torso', 'trim', loftY([[0.675, 0.137, 0.122, 0.13], [0.705, 0.127, 0.113, 0.122, 0, -0.004], [0.732, 0.108, 0.1, 0.106, 0, -0.004]], 18, 2));
  // Center belt buckle gem / plate (the belt ring itself is the body belt at body y 1.235-1.385).
  add('torso', 'gem', octaG(), 0, 0.105, 0.192, 0, 0, 0, 0.028, 0.036, 0.016);
  add('torso', 'trim', boxG(0.085, 0.07, 0.016, 0.012), 0, 0.105, 0.160, 0, 0, Math.PI / 4, 1, 1, 1, { fit: { kind: 'clasp', label: 'collar-clasp', refs: [torsoRefGeo] } });

  // ============================================================ BODY / SKIRT / TASSETS (body-local)
  // One belt ring sits over the torso hem (the torso shell ends at body y 1.34 inside it) and over the skirt top.
  const beltGeo = loftY([[1.235, 0.244, 0.17, 0.19], [1.28, 0.254, 0.178, 0.198], [1.34, 0.258, 0.182, 0.2], [1.385, 0.246, 0.166, 0.186]], 22, 3);
  add('body', 'trim', beltGeo);
  if (plateLike) {
    // Hip wrap cloth behind the plate.
    add('body', 'cloth', loftY([[1.26, 0.228, 0.152, 0.176], [1.1, 0.236, 0.158, 0.18], [0.86, 0.248, 0.168, 0.19]], 22, 6, 0.34, Math.PI * 2 - 0.68, { amp: 0.02, n: 7, phase: 0.5 }));
    if (st === 'plate') {
      // Long center tabard, two front-side tassets, two back tassets. Deep indigo cloth with rose-gold edging.
      add('body', 'cloth', plateGeo([[-0.105, 0.02], [0.105, 0.02], [0.1, -0.42], [0, -0.56], [-0.1, -0.42]], 0.018, 0.004), 0, 1.3, 0.184, -0.07, 0, 0);
      add('body', 'trim', plateGeo([[-0.026, -0.02], [0.026, -0.02], [0.022, -0.24], [0, -0.31], [-0.022, -0.24]], 0.022, 0.003), 0, 1.25, 0.196, -0.07, 0, 0);
      add('body', 'gem', octaG(), 0, 1.09, 0.222, 0, 0, 0, 0.024, 0.032, 0.012);
      for (const sx of [-1, 1]) {
        add('body', 'metal', plateGeo(TASSET.map(([x, y]) => [x * sx, y] as [number, number]), 0.026, 0.006), sx * 0.185, 1.285, 0.155, -0.05, sx * -0.5, sx * -0.22, 1.02, 1.02, 1);
        add('body', 'trim', plateGeo([[-0.07, -0.015], [0.07, -0.015], [0.06, -0.2], [0, -0.28], [-0.06, -0.2]], 0.016, 0.004), sx * 0.215, 1.262, 0.172, -0.05, sx * -0.5, sx * -0.22);
        add('body', 'metal', plateGeo(TASSET.map(([x, y]) => [x * sx, y] as [number, number]), 0.024, 0.006), sx * 0.105, 1.275, -0.215, 0.06, sx * 0.3, sx * 0.1, 0.82, 0.82, 1);
        add('body', 'trim', boxG(0.028, 0.18, 0.02, 0.008), sx * 0.232, 1.12, 0.158, -0.05, sx * -0.5, sx * -0.22);
      }
      add('body', 'trim', boxG(0.4, 0.035, 0.02, 0.008), 0, 1.31, -0.172);
    } else if (st === 'crystal') {
      // Dark slate waist wrap with fur trim; crystal hip plates.
      add('body', 'cloth', loftY([[1.3, 0.232, 0.156, 0.18], [1.15, 0.24, 0.162, 0.186], [0.98, 0.25, 0.17, 0.192], [0.78, 0.262, 0.182, 0.204]], 22, 8, 0.36, Math.PI * 2 - 0.72, { amp: 0.025, n: 6, phase: 0.3, hemWave: 0.014 }));
      add('body', 'accent', loftY([[1.33, 0.264, 0.188, 0.206], [1.36, 0.278, 0.198, 0.216], [1.39, 0.266, 0.187, 0.205]], 26, 3, 0, Math.PI * 2, { amp: 0.035, n: 14, phase: 0.6 }));
      add('body', 'gem', octaG(), 0, 1.31, 0.198, 0, 0, 0, 0.03, 0.036, 0.018);
      add('body', 'trim', boxG(0.11, 0.08, 0.02, 0.012), 0, 1.31, 0.176, 0, 0, Math.PI / 4, 1, 1, 1, { fit: { kind: 'clasp', label: 'belt-clasp', refs: [beltGeo] } });
      for (const sx of [-1, 1]) {
        add('body', 'trim', plateGeo([[-0.055, 0], [0.055, 0], [0.045, -0.22], [0, -0.28], [-0.045, -0.22]], 0.018, 0.004), sx * 0.17, 1.3, 0.14, -0.06, sx * -0.5, sx * -0.16);
        add('body', 'cloth', plateGeo([[-0.06, 0], [0.06, 0], [0.05, -0.3], [0, -0.38], [-0.05, -0.3]], 0.016, 0.004), sx * 0.16, 1.26, 0.152, -0.06, sx * -0.5, sx * -0.16, 1, 1, 1);
      }
    } else {
      // Forest: brown and green robe skirt with a green tabard panel, gold trim and leaf hip plates.
      const skirtKnots: Knot[] = [[1.27, 0.228, 0.152, 0.176], [1.1, 0.248, 0.168, 0.19], [0.8, 0.294, 0.198, 0.218], [0.44, 0.348, 0.234, 0.254]];
      const forestFold: Fold = { amp: 0.035, n: 7, phase: 0.6, hemWave: 0.018 };
      const forestSkirt = loftY(skirtKnots, 24, 10, 0.42, Math.PI * 2 - 0.84, forestFold);
      add('body', 'cloth', forestSkirt);
      add('body', 'trim', loftY(skirtKnots.map((k) => [k[0], (k[1] as number) + 0.006, (k[2] as number) + 0.006, (k[3] as number) + 0.006] as Knot), 3, 10, 0.42, 0.13));
      add('body', 'trim', loftY(skirtKnots.map((k) => [k[0], (k[1] as number) + 0.006, (k[2] as number) + 0.006, (k[3] as number) + 0.006] as Knot), 3, 10, Math.PI * 2 - 0.55, 0.13));
      add('body', 'trim', loftBand(skirtKnots, 0.44, 0.495, 24, 1, 0.42, Math.PI * 2 - 0.84, forestFold, 0.003), 0, 0, 0, 0, 0, 0, 1, 1, 1, { fit: { kind: 'hem', label: 'skirt-hem', refs: [forestSkirt] } });
      add('body', 'accent', loftY([[1.26, 0.13, 0.172, 0.172], [1.02, 0.152, 0.204, 0.204], [0.7, 0.192, 0.242, 0.242], [0.47, 0.226, 0.268, 0.268]], 10, 8, -0.5, 1.0, { amp: 0.01, n: 4, phase: 0.4 }));
      add('body', 'trim', loftY([[0.52, 0.218, 0.262, 0.262], [0.49, 0.222, 0.266, 0.266]], 10, 1, -0.5, 1.0));
      add('body', 'gem', octaG(), 0, 1.31, 0.198, 0, 0, 0, 0.034, 0.042, 0.018);
      add('body', 'trim', boxG(0.12, 0.085, 0.02, 0.014), 0, 1.31, 0.176, 0, 0, Math.PI / 4, 1, 1, 1, { fit: { kind: 'clasp', label: 'belt-clasp', refs: [beltGeo] } });
      for (const sx of [-1, 1]) {
        add('body', 'trim', plateGeo([[-0.065, 0], [0.065, 0], [0.05, -0.26], [0, -0.34], [-0.05, -0.26]], 0.02, 0.005), sx * 0.195, 1.28, 0.13, -0.06, sx * -0.5, sx * -0.2);
        add('body', 'accent', flatGeo(LEAF), sx * 0.2, 1.2, 0.14, -0.2, sx * -0.4, sx * -0.5, 0.8, 0.8, 0.8);
        add('body', 'glow', octaG(), sx * 0.2, 1.1, 0.165, 0, 0, 0, 0.018, 0.024, 0.012);
      }
    }
  } else {
    // Robes: long open-front skirt with gold front-edge and hem trim, a wide front tabard, belt and glow accents.
    const hem = st === 'radiant' ? 0.4 : st === 'verdant' ? 0.42 : 0.44;
    const skirtKnots: Knot[] = [[1.27, 0.23, 0.154, 0.178], [1.12, 0.252, 0.172, 0.196], [0.86, 0.294, 0.2, 0.224], [0.62, 0.336, 0.228, 0.25], [hem, 0.368, 0.248, 0.27]];
    const robeFold: Fold = { amp: 0.032, n: 7, phase: 0.5, hemWave: 0.016 };
    const robeSkirt = loftY(skirtKnots, 24, 10, 0.42, Math.PI * 2 - 0.84, robeFold);
    add('body', 'cloth', robeSkirt);
    const edgeKnots = (grow: number): Knot[] => skirtKnots.map((k) => [k[0], (k[1] as number) + grow, (k[2] as number) + grow, (k[3] as number) + grow] as Knot);
    add('body', 'trim', loftY(edgeKnots(0.006), 3, 10, 0.42, 0.13));
    add('body', 'trim', loftY(edgeKnots(0.006), 3, 10, Math.PI * 2 - 0.55, 0.13));
    add('body', 'trim', loftBand(skirtKnots, hem, hem + 0.055, 24, 1, 0.42, Math.PI * 2 - 0.84, robeFold, 0.003), 0, 0, 0, 0, 0, 0, 1, 1, 1, { fit: { kind: 'hem', label: 'skirt-hem', refs: [robeSkirt] } });
    // Front tabard (wide apron panel that fills part of the open front).
    add('body', st === 'robe' ? 'cloth' : 'accent', loftY([[1.26, 0.14, 0.17, 0.17], [1.02, 0.16, 0.2, 0.2], [0.7, 0.2, 0.238, 0.238], [0.45, 0.235, 0.266, 0.266]], 10, 8, -0.5, 1.0, { amp: 0.008, n: 4, phase: 0.3 }));
    add('body', 'gem', octaG(), 0, 1.31, 0.198, 0, 0, 0, 0.03, 0.038, 0.016);
    add('body', 'trim', boxG(0.105, 0.08, 0.02, 0.012), 0, 1.31, 0.176, 0, 0, Math.PI / 4, 1, 1, 1, { fit: { kind: 'clasp', label: 'belt-clasp', refs: [beltGeo] } });
    if (st === 'robe') {
      // Gold bands on the navy tabard; starry skirt with small star gems on the cloth panels.
      add('body', 'trim', loftY([[1.005, 0.165, 0.208, 0.208], [0.98, 0.168, 0.212, 0.212]], 10, 1, -0.5, 1.0));
      add('body', 'trim', loftY([[0.51, 0.226, 0.26, 0.26], [0.48, 0.23, 0.264, 0.264]], 10, 1, -0.5, 1.0));
      for (let i = 0; i < 18; i++) {
        const th = 0.72 + ((i * 47) % 100) / 100 * (Math.PI * 2 - 1.44);
        const y = 0.58 + ((i * 29) % 100) / 100 * 0.58;
        let k = 0; while (k < skirtKnots.length - 2 && y < skirtKnots[k][0]) k++;
        const a0 = skirtKnots[k], a1 = skirtKnots[k + 1];
        const t = Math.max(0, Math.min(1, (a0[0] - y) / (a0[0] - a1[0])));
        const rx = (a0[1] as number) + ((a1[1] as number) - (a0[1] as number)) * t + 0.004;
        const rzF = (a0[2] as number) + ((a1[2] as number) - (a0[2] as number)) * t;
        const rzB = (a0[3] as number) + ((a1[3] as number) - (a0[3] as number)) * t;
        const rz = rzB + (rzF - rzB) * (0.5 + 0.5 * Math.cos(th)) + 0.004;
        add('body', 'gem', octaG(), rx * Math.sin(th), y, rz * Math.cos(th), 0, 0, 0, 0.012, 0.016, 0.008);
      }
    } else if (st === 'verdant') {
      // Glowing green lower half of the pale tabard, rune studs down the centre and a green glowing hem line.
      add('body', 'glow', loftY([[0.74, 0.202, 0.244, 0.244], [0.48, 0.238, 0.271, 0.271]], 10, 5, -0.42, 0.84));
      for (let i = 0; i < 4; i++) {
        const y = 1.02 - i * 0.12;
        const z = i < 2 ? 0.214 : 0.24;
        add('body', 'trim', octaG(), 0, y, z, 0, 0, 0, 0.022, 0.03, 0.012);
      }
      add('body', 'glow', loftBand(skirtKnots, hem + 0.012, hem + 0.058, 24, 1, 0.42, Math.PI * 2 - 0.84, robeFold, 0.003), 0, 0, 0, 0, 0, 0, 1, 1, 1, { fit: { kind: 'hem', label: 'glow-hem', refs: [robeSkirt] } });
    } else {
      // Radiant: gold band at the top of the white tabard and a glowing band near its hem.
      add('body', 'trim', loftY([[1.0, 0.168, 0.212, 0.212], [0.972, 0.172, 0.216, 0.216]], 10, 1, -0.5, 1.0));
      add('body', 'glow', loftY([[0.505, 0.236, 0.271, 0.271], [0.462, 0.24, 0.275, 0.275]], 10, 1, -0.5, 1.0));
      add('body', 'glow', loftBand(skirtKnots, hem, hem + 0.055, 24, 1, 0.42, Math.PI * 2 - 0.84, robeFold, 0.003), 0, 0, 0, 0, 0, 0, 1, 1, 1, { fit: { kind: 'hem', label: 'glow-hem', refs: [robeSkirt] } });
    }
  }

  // ============================================================ ROBE TORSO DRESSING (overlay plates, mantles, rays)
  if (st === 'robe') {
    add('torso', 'metal', loftY([[0.28, 0.222, 0.166, 0.16], [0.42, 0.242, 0.19, 0.172], [0.56, 0.264, 0.2, 0.18]], 18, 6, -0.55, 1.1));
    add('torso', 'metal', loftY([[0.28, 0.222, 0.162, 0.156], [0.42, 0.242, 0.186, 0.168], [0.56, 0.264, 0.196, 0.176]], 18, 6, Math.PI - 0.55, 1.1));
    // Three gold chest chevrons pointing down over the navy plate.
    for (let i = 0; i < 3; i++) {
      const y = 0.555 - i * 0.07, w = 0.1 - i * 0.008;
      for (const sx of [-1, 1]) add('torso', 'trim', boxG(w, 0.024, 0.018, 0.006), sx * (0.045 - i * 0.004), y, 0.2 + i * 0.004, -0.1, 0, sx * 0.62);
    }
    for (const sx of [-1, 1]) {
      add('torso', 'trim', boxG(0.032, 0.34, 0.02, 0.008), sx * 0.105, 0.42, 0.19, -0.08, sx * -0.2, sx * 0.09);
      add('torso', 'gem', octaG(), sx * 0.1, 0.335, 0.19, 0, 0, 0, 0.026, 0.036, 0.016);
      add('torso', 'gem', octaG(), sx * 0.085, 0.62, 0.182, 0, 0, 0, 0.026, 0.034, 0.014);
      add('torso', 'trim', torusG(0.19, 0.016, 18, 4), sx * 0.225, 0.635, 0, Math.PI / 2, 0, sx * 0.42, 1, 1, 0.9);
    }
    add('torso', 'gem', octaG(), 0, 0.48, 0.207, 0, 0, 0, 0.034, 0.046, 0.016);
  } else if (st === 'verdant') {
    // White fur mantle across the shoulders.
    add('torso', 'accent', loftY([[0.55, 0.27, 0.2, 0.205], [0.6, 0.318, 0.224, 0.228], [0.65, 0.325, 0.224, 0.23], [0.7, 0.27, 0.196, 0.205], [0.73, 0.16, 0.14, 0.15]], 26, 5, 0.42, Math.PI * 2 - 0.84, { amp: 0.075, n: 11, phase: 1.1 }));
    add('torso', 'accent', loftY([[0.6, 0.325, 0.228, 0.233], [0.64, 0.335, 0.232, 0.238], [0.68, 0.305, 0.218, 0.225]], 26, 3, 0.55, Math.PI * 2 - 1.1, { amp: 0.09, n: 13, phase: 0.3 }));
    for (const sx of [-1, 1]) {
      add('torso', 'trim', boxG(0.035, 0.3, 0.022, 0.008), sx * 0.155, 0.37, 0.168, -0.08, sx * -0.25, sx * 0.1);
      add('torso', 'gem', octaG(), sx * 0.06, 0.6, 0.207, 0, 0, 0, 0.03, 0.042, 0.016);
      add('torso', 'trim', boxG(0.18, 0.03, 0.02, 0.008), sx * 0.08, 0.64, 0.185, -0.1, 0, sx * -0.5);
      add('torso', 'gem', octaG(), sx * 0.22, 0.49, 0.13, 0, 0, 0, 0.026, 0.036, 0.02);
    }
    add('torso', 'gem', octaG(), 0, 0.48, 0.215, 0, 0, 0, 0.036, 0.05, 0.016);
    add('torso', 'trim', torusG(0.062, 0.014, 16, 6), 0, 0.48, 0.205, 0, 0, 0, 0.85, 1.15, 1);
  } else if (st === 'radiant') {
    add('torso', 'accent', loftY([[0.32, 0.222, 0.164, 0.16], [0.46, 0.245, 0.19, 0.168], [0.58, 0.272, 0.198, 0.178], [0.66, 0.27, 0.18, 0.174], [0.71, 0.17, 0.13, 0.14]], 20, 7));
    // Gold light rays fanning across the chest, with a bright heart gem.
    for (let i = 0; i < 7; i++) {
      const a = (i - 3) * 0.3;
      const len = 0.27 + (i === 3 ? 0.05 : 0) - Math.abs(i - 3) * 0.012;
      add('torso', 'trim', boxG(0.026, len, 0.016, 0.006), Math.sin(a) * 0.095, 0.485 + Math.cos(a) * 0.005, 0.198 - Math.abs(i - 3) * 0.006, 0.2, 0, -a * 0.82, 1, 1, 1);
    }
    add('torso', 'gem', octaG(), 0, 0.48, 0.232, 0, 0, 0, 0.05, 0.062, 0.02);
    add('torso', 'trim', torusG(0.072, 0.014, 18, 6), 0, 0.48, 0.224, 0.08, 0, 0, 1, 1, 1);
    // Soft purple shoulder drape at the sides.
    for (const sx of [-1, 1]) add('torso', 'cloth', sphereG(), sx * 0.29, 0.575, 0, 0, 0, sx * -0.3, 0.075, 0.07, 0.15);
  } else if (st === 'plate') {
    // Ornate chest trim: V-bars, central spine plate, belt gem, shoulder collar wings.
    for (const sx of [-1, 1]) {
      add('torso', 'trim', boxG(0.042, 0.42, 0.024, 0.01), sx * 0.115, 0.4, 0.178, -0.08, sx * -0.22, sx * 0.09);
      add('torso', 'trim', boxG(0.19, 0.036, 0.026, 0.01), sx * 0.09, 0.585, 0.19, -0.1, 0, sx * -0.55);
      add('torso', 'trim', boxG(0.16, 0.03, 0.024, 0.01), sx * 0.085, 0.29, 0.165, -0.06, 0, sx * 0.42);
      add('torso', 'gem', octaG(), sx * 0.235, 0.48, 0.1, 0, 0, 0, 0.028, 0.04, 0.022);
      add('torso', 'trim', torusG(0.19, 0.02, 18, 6), sx * 0.225, 0.64, 0, Math.PI / 2, 0, sx * 0.42, 1, 1, 0.9);
      add('torso', 'glow', octaG(), sx * 0.19, 0.665, -0.02, 0, 0, 0, 0.028, 0.036, 0.026);
    }
    add('torso', 'trim', plateGeo([[-0.055, 0.2], [0.055, 0.2], [0.085, 0.04], [0.045, -0.14], [0, -0.24], [-0.045, -0.14], [-0.085, 0.04]], 0.026, 0.006), 0, 0.45, 0.206, -0.02, 0, 0);
    add('torso', 'gem', octaG(), 0, 0.5, 0.232, 0, 0, 0, 0.048, 0.066, 0.02);
    add('torso', 'trim', torusG(0.066, 0.016, 18, 6), 0, 0.5, 0.22, 0.06, 0, 0, 1, 1.1, 1);
  } else if (st === 'crystal') {
    // Cracked ice chest plate: raised crystal boss with icy edge facets and gold trim.
    add('torso', 'metal', sphereG(), 0, 0.5, 0.175, 0.1, 0, 0, 0.075, 0.095, 0.055);
    add('torso', 'glow', octaG(), 0, 0.5, 0.235, 0, 0, 0, 0.036, 0.05, 0.02);
    for (const sx of [-1, 1]) {
      add('torso', 'metal', coneG(0.04, 0.2, 6), sx * 0.15, 0.55, 0.17, -0.2, 0, sx * -0.85);
      add('torso', 'trim', boxG(0.036, 0.24, 0.02, 0.008), sx * 0.1, 0.35, 0.166, -0.07, sx * -0.25, sx * 0.1);
      add('torso', 'glow', octaG(), sx * 0.212, 0.4, 0.1, 0, 0, 0, 0.02, 0.028, 0.02);
    }
    // Cracked-ice seams across the chest plate.
    for (const sx of [-1, 1]) add('torso', 'glow', boxG(0.02, 0.22, 0.016, 0.006), sx * 0.05, 0.4, 0.202, 0.08, 0, sx * 0.35, 1, 1, 1);
  } else if (st === 'forest') {
    // Dark brown chest with a big green chest gem in a gold setting and bark-like trim.
    add('torso', 'trim', torusG(0.09, 0.024, 18, 6), 0, 0.5, 0.196, 0.08, 0, 0, 1, 1, 0.55);
    add('torso', 'gem', octaG(), 0, 0.5, 0.212, 0, 0, 0, 0.062, 0.082, 0.03);
    for (const sx of [-1, 1]) {
      add('torso', 'trim', boxG(0.04, 0.34, 0.024, 0.01), sx * 0.12, 0.42, 0.176, -0.08, sx * -0.22, sx * 0.1);
      add('torso', 'accent', sphereG(), sx * 0.18, 0.63, 0.08, 0, 0, sx * -0.35, 0.11, 0.04, 0.095);
      add('torso', 'glow', octaG(), sx * 0.22, 0.5, 0.11, 0, 0, 0, 0.02, 0.028, 0.018);
    }
    add('torso', 'accent', sphereG(), 0, 0.63, -0.12, 0.3, 0, 0, 0.15, 0.07, 0.1);
  }

  // ============================================================ ARMS (arm-local space)
  for (const [part, sx] of [['arm_l', -1], ['arm_r', 1]] as [ArmorPiece, number][]) {
    sleeve(add, part, 'cloth', UPPER_ARM, 14, 8);
    add(part, 'cloth', shoulderBallG(), 0, 0, 0, 0, 0, 0, 0.112, 0.07, 0.112);
    // Pauldron / shoulder look per set.
    if (st === 'plate') {
      // Heavy layered indigo pauldron with rose-gold trim and three up-swept blades.
      add(part, 'metal', sphereG(), sx * 0.015, -0.03, 0, 0, 0, sx * -0.12, 0.148, 0.11, 0.15);
      add(part, 'metal', sphereG(), sx * 0.035, -0.105, 0.0, 0, 0, sx * -0.22, 0.128, 0.09, 0.136);
      add(part, 'trim', torusG(0.13, 0.018, 18, 6), sx * 0.02, -0.075, 0, Math.PI / 2, 0, sx * -0.16, 1, 1, 0.95);
      add(part, 'trim', plateGeo([[-0.075, 0.02], [0, 0.075], [0.075, 0.02], [0.05, -0.075], [0, -0.1], [-0.05, -0.075]], 0.026, 0.006), sx * 0.03, -0.035, 0.142, -0.15, 0, 0);
      add(part, 'gem', octaG(), sx * 0.03, -0.03, 0.162, 0, 0, 0, 0.028, 0.036, 0.016);
      for (let i = 0; i < 3; i++) {
        const a = (i - 1) * 0.5;
        add(part, 'trim', coneG(0.03, 0.19 - Math.abs(i - 1) * 0.05, 6), sx * (0.03 + i * 0.055), 0.03 + 0.015 * (i === 1 ? 1 : 0), -0.03 + i * 0.03, 0.1, 0, sx * (-0.25 - a * 0.5));
      }
      // Blue flame wisps from shoulder and elbow.
      addFlame(add, part, sx * 0.1, 0.09, -0.05, sx * 0.7, 0.85);
      addFlame(add, part, sx * 0.02, 0.06, -0.11, sx * 2.5, 0.7);
      addFlame(add, part, sx * 0.07, -0.36, -0.085, sx * 0.9, 0.5);
    } else if (st === 'crystal') {
      add(part, 'metal', sphereG(), sx * 0.015, -0.035, 0, 0, 0, sx * -0.15, 0.138, 0.095, 0.14);
      // Crystal shards rising from the shoulder.
      const shards: [number, number, number, number, number, number][] = [
        [0.045, 0.03, -0.01, 0.2, 0.04, -0.28], [0.09, 0.025, 0.02, 0.16, 0.032, -0.55], [0.015, 0.045, 0.03, 0.22, 0.036, -0.08],
        [-0.02, 0.025, -0.05, 0.15, 0.03, 0.25], [0.06, 0.04, -0.07, 0.14, 0.032, -0.4]
      ];
      for (const [ox, oy, oz, h, r, rz] of shards) add(part, 'metal', coneG(r, h, 6), sx * ox, oy + h * 0.28, oz, 0.1, 0, sx * rz);
      add(part, 'glow', octaG(), sx * 0.04, 0.08, 0.01, 0, 0, 0, 0.025, 0.055, 0.025);
      add(part, 'trim', torusG(0.11, 0.014, 16, 6), sx * 0.015, -0.075, 0, Math.PI / 2, 0, sx * -0.2, 1, 1, 0.92);
      add(part, 'glow', octaG(), sx * 0.1, -0.3, 0.05, 0, 0, 0, 0.016, 0.024, 0.016);
    } else if (st === 'forest') {
      // Leaf-and-branch pauldrons: mossy leaf plates over a bark brown cap, with twigs.
      add(part, 'metal', sphereG(), sx * 0.01, -0.035, 0, 0, 0, sx * -0.18, 0.135, 0.085, 0.13);
      for (let i = 0; i < 4; i++) {
        const a = (i - 1.5) * 0.55;
        add(part, 'accent', flatGeo(LEAF), sx * 0.02 + Math.sin(a) * 0.075, -0.01 + Math.abs(a) * 0.008, -0.035 + i * 0.032, 0.15, a * sx * 0.5 + sx * 0.25, sx * (0.55 + a * 0.35), 0.95, 0.95, 0.95);
      }
      add(part, 'trim', torusG(0.115, 0.016, 16, 6), sx * 0.01, -0.08, 0, Math.PI / 2, 0, sx * -0.18, 1, 1, 0.9);
      // Branch twigs with small leaves.
      add(part, 'metal', cylG(0.014, 0.02, 0.18, 6), sx * 0.085, 0.02, -0.03, 0.1, 0, sx * -0.5);
      add(part, 'metal', cylG(0.01, 0.015, 0.14, 6), sx * 0.13, 0.06, 0.0, 0.2, 0, sx * -0.8);
      add(part, 'accent', flatGeo(LEAF), sx * 0.13, 0.12, 0.0, 0.1, sx * 0.4, sx * -0.5, 0.62, 0.62, 0.62);
      add(part, 'accent', flatGeo(LEAF), sx * 0.165, 0.08, 0.02, 0.1, sx * 0.9, sx * -1.05, 0.55, 0.55, 0.55);
      add(part, 'glow', octaG(), sx * 0.02, 0.065, 0.06, 0, 0, 0, 0.022, 0.03, 0.018);
    } else if (st === 'verdant') {
      // Dark green cloth shoulder with gold cap and rising green flame arcs.
      add(part, 'cloth', sphereG(), sx * 0.01, -0.03, 0, 0, 0, sx * -0.15, 0.128, 0.09, 0.132);
      add(part, 'trim', torusG(0.118, 0.016, 16, 6), sx * 0.01, -0.075, 0, Math.PI / 2, 0, sx * -0.18, 1, 1, 0.92);
      add(part, 'trim', boxG(0.04, 0.16, 0.03, 0.012), sx * 0.085, 0.02, 0, 0.1, 0, sx * -0.35);
      add(part, 'gem', octaG(), sx * 0.04, -0.02, 0.122, 0, 0, 0, 0.026, 0.034, 0.016);
      addFlame(add, part, sx * 0.1, 0.05, -0.03, sx * 0.55, 1.05, sx * -0.18);
      addFlame(add, part, sx * 0.16, 0.02, -0.06, sx * 1.1, 0.8, sx * -0.32);
      addFlame(add, part, sx * 0.03, 0.07, -0.1, sx * 2.6, 0.9);
      add(part, 'gem', octaG(), sx * 0.11, -0.31, 0.055, 0, 0, 0, 0.016, 0.024, 0.014);
    } else if (st === 'radiant') {
      add(part, 'accent', sphereG(), sx * 0.01, -0.03, 0, 0, 0, sx * -0.15, 0.132, 0.095, 0.136);
      add(part, 'trim', torusG(0.122, 0.016, 16, 6), sx * 0.01, -0.075, 0, Math.PI / 2, 0, sx * -0.18, 1, 1, 0.92);
      add(part, 'trim', plateGeo([[-0.055, 0], [0, 0.06], [0.055, 0], [0.04, -0.07], [0, -0.1], [-0.04, -0.07]], 0.022, 0.005), sx * 0.02, -0.035, 0.14, -0.15, 0, 0);
      add(part, 'gem', octaG(), sx * 0.02, -0.025, 0.16, 0, 0, 0, 0.024, 0.032, 0.016);
      add(part, 'glow', octaG(), sx * 0.14, 0.07, 0.06, 0, 0, 0, 0.016, 0.022, 0.016);
      add(part, 'glow', octaG(), sx * 0.19, 0.02, 0.0, 0, 0, 0, 0.014, 0.02, 0.014);
      add(part, 'glow', octaG(), sx * 0.09, -0.3, 0.075, 0, 0, 0, 0.014, 0.02, 0.014);
    } else {
      // Starweave: gold-trimmed navy shoulder cap with blue wisp and chest-side gem.
      add(part, 'metal', sphereG(), sx * 0.01, -0.03, 0, 0, 0, sx * -0.15, 0.13, 0.092, 0.136);
      add(part, 'trim', torusG(0.12, 0.016, 16, 6), sx * 0.01, -0.075, 0, Math.PI / 2, 0, sx * -0.18, 1, 1, 0.92);
      add(part, 'trim', boxG(0.04, 0.17, 0.028, 0.012), sx * 0.09, 0.015, 0.03, 0.1, 0, sx * -0.38);
      add(part, 'gem', octaG(), sx * 0.04, -0.02, 0.125, 0, 0, 0, 0.026, 0.034, 0.016);
      addFlame(add, part, sx * 0.1, 0.06, -0.06, sx * 0.7, 0.72);
      add(part, 'gem', octaG(), sx * 0.105, -0.31, 0.055, 0, 0, 0, 0.016, 0.024, 0.014);
    }
  }

  // ============================================================ FOREARMS (fore-local space)
  for (const [part, sx] of [['fore_l', -1], ['fore_r', 1]] as [ArmorPiece, number][]) {
    // Forearm armor sits on the rig's forward-shifted forearm centreline (the kept hand and sleeve stay untouched).
    const fadd = (key: ArmorMatKey | 'gem', geo: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx3 = 1, sy3 = sx3, sz3 = sx3): void =>
      add(part, key, geo, x, y, z + 0.01, rx, ry, rz, sx3, sy3, sz3);
    add(part, 'cloth', loftY(FOREARM, 12, 6));
    if (st === 'plate') {
      // Indigo vambrace with rose-gold bands and a short blade fin.
      fadd('metal', loftY([[-0.37, 0.056, 0.06, 0.054], [-0.32, 0.064, 0.07, 0.062], [-0.2, 0.077, 0.086, 0.074], [-0.06, 0.084, 0.092, 0.082], [-0.01, 0.08, 0.086, 0.078]], 14, 6));
      fadd('trim', torusG(0.07, 0.014, 14, 5), 0, -0.035, 0.004, Math.PI / 2, 0, 0, 1, 1, 0.95);
      fadd('trim', torusG(0.062, 0.012, 14, 5), 0, -0.33, 0.004, Math.PI / 2, 0, 0, 1, 1, 0.95);
      fadd('trim', plateGeo([[-0.04, 0.02], [0.04, 0.02], [0.03, -0.26], [0, -0.32], [-0.03, -0.26]], 0.02, 0.004), sx * 0.055, -0.16, 0.055, 0, sx * 0.9, 0);
      fadd('gem', octaG(), sx * 0.06, -0.17, 0.085, 0, 0, 0, 0.024, 0.032, 0.014);
    } else if (st === 'crystal') {
      // Crystal gauntlet: faceted teal plates and shards along the outer forearm.
      fadd('metal', loftY([[-0.375, 0.058, 0.063, 0.056], [-0.32, 0.068, 0.074, 0.066], [-0.2, 0.082, 0.09, 0.078], [-0.06, 0.088, 0.094, 0.086], [-0.005, 0.082, 0.088, 0.08]], 12, 6));
      for (const [oy, r, h, rz] of [[-0.08, 0.03, 0.14, -0.4], [-0.2, 0.026, 0.12, -0.5], [-0.3, 0.022, 0.1, -0.55]] as [number, number, number, number][]) {
        fadd('metal', coneG(r, h, 6), sx * 0.072, oy, 0.02, 0, 0, sx * rz);
      }
      fadd('trim', torusG(0.072, 0.012, 14, 5), 0, -0.035, 0.004, Math.PI / 2, 0, 0, 1, 1, 0.95);
      fadd('glow', octaG(), sx * 0.075, -0.2, 0.04, 0, 0, 0, 0.018, 0.03, 0.016);
    } else if (st === 'forest') {
      // Right arm is vine-grown: green vines wrap the brown leather bracer; left arm is plain bracer.
      fadd('cloth', loftY([[-0.37, 0.056, 0.06, 0.054], [-0.32, 0.064, 0.07, 0.062], [-0.2, 0.077, 0.086, 0.074], [-0.06, 0.084, 0.092, 0.082], [-0.01, 0.08, 0.086, 0.078]], 14, 6));
      fadd('trim', torusG(0.07, 0.014, 14, 5), 0, -0.035, 0.004, Math.PI / 2, 0, 0, 1, 1, 0.95);
      fadd('trim', torusG(0.062, 0.012, 14, 5), 0, -0.33, 0.004, Math.PI / 2, 0, 0, 1, 1, 0.95);
      if (sx > 0) {
        for (let i = 0; i < 4; i++) {
          fadd('accent', torusG(0.072 - i * 0.004, 0.014, 14, 5), sx * 0.012, -0.07 - i * 0.075, 0.012, Math.PI / 2 + 0.35, sx * 0.5, 0, 1, 1, 0.94);
        }
        fadd('accent', flatGeo(LEAF), sx * 0.08, -0.08, 0.04, 0.2, sx * 0.9, sx * 0.4, 0.7, 0.7, 0.7);
        fadd('accent', flatGeo(LEAF), sx * 0.07, -0.22, -0.04, 0.2, sx * -0.9, sx * 0.5, 0.6, 0.6, 0.6);
        fadd('glow', octaG(), sx * 0.085, -0.16, 0.0, 0, 0, 0, 0.02, 0.028, 0.018);
      }
    } else {
      // Robes: cloth cuff with a trim ring and small set gem.
      fadd('trim', torusG(0.066, 0.016, 14, 5), 0, -0.345, 0.006, Math.PI / 2, 0, 0, 1, 1, 0.95);
      fadd('trim', torusG(0.074, 0.014, 16, 5), 0, -0.045, 0.004, Math.PI / 2, 0, 0, 1, 1, 0.95);
      if (st === 'radiant') {
        fadd('trim', boxG(0.03, 0.22, 0.018, 0.006), sx * 0.06, -0.17, 0.045, 0, sx * 0.95, 0);
        fadd('glow', octaG(), sx * 0.075, -0.17, 0.06, 0, 0, 0, 0.016, 0.024, 0.014);
      } else {
        fadd('metal', loftY([[-0.37, 0.056, 0.06, 0.054], [-0.32, 0.066, 0.072, 0.062], [-0.2, 0.08, 0.088, 0.076], [-0.06, 0.086, 0.094, 0.084], [-0.01, 0.082, 0.088, 0.08]], 14, 6, 0, Math.PI * 2));
        fadd('gem', octaG(), sx * 0.08, -0.17, 0.03, 0, 0, 0, 0.022, 0.03, 0.014);
        if (st === 'robe') fadd('glow', flatGeo(FLAME), sx * 0.082, -0.3, 0.02, 0, sx * 0.9, 0, 0.44, 0.44, 0.44);
      }
    }
  }

  // ============================================================ LEGS (leg-local space)
  for (const [part, sx] of [['leg_l', -1], ['leg_r', 1]] as [ArmorPiece, number][]) {
    if (st === 'plate') {
      // Indigo cuisse plates over a dark under-layer, with rose-gold edge bars.
      sleeve(add, part, 'cloth', THIGH, 14, 8);
      add(part, 'metal', loftY([[-0.42, 0.082, 0.09, 0.08], [-0.34, 0.094, 0.1, 0.088], [-0.2, 0.112, 0.115, 0.1], [-0.06, 0.112, 0.11, 0.1], [0.02, 0.094, 0.098, 0.086]], 14, 6, -0.85, 1.7));
      add(part, 'trim', plateGeo([[-0.05, 0.02], [0.05, 0.02], [0.045, -0.3], [0, -0.4], [-0.045, -0.3]], 0.022, 0.005), sx * 0.115, -0.06, 0.03, 0, sx * 0.2, 0);
      add(part, 'gem', octaG(), sx * 0.135, -0.24, 0.05, 0, 0, 0, 0.022, 0.032, 0.014);
    } else if (st === 'crystal') {
      sleeve(add, part, 'cloth', THIGH, 14, 8);
      add(part, 'metal', loftY([[-0.44, 0.08, 0.086, 0.078], [-0.36, 0.092, 0.098, 0.086], [-0.22, 0.108, 0.112, 0.096], [-0.08, 0.11, 0.108, 0.096]], 14, 6, -0.7, 1.4));
      add(part, 'metal', coneG(0.032, 0.16, 6), sx * 0.09, -0.2, 0.06, 0.2, 0, sx * -0.75);
      add(part, 'glow', octaG(), sx * 0.1, -0.18, 0.055, 0, 0, 0, 0.02, 0.03, 0.016);
    } else if (st === 'forest') {
      sleeve(add, part, 'cloth', THIGH, 14, 8);
      add(part, 'trim', plateGeo([[-0.06, 0.03], [0.06, 0.03], [0.05, -0.2], [0, -0.28], [-0.05, -0.2]], 0.024, 0.006), sx * 0.105, -0.08, 0.055, -0.05, sx * 0.35, 0);
      add(part, 'accent', flatGeo(LEAF), sx * 0.115, -0.22, 0.06, -0.2, sx * 0.4, sx * -0.5, 0.85, 0.85, 0.85);
      add(part, 'glow', octaG(), sx * 0.125, -0.12, 0.075, 0, 0, 0, 0.018, 0.026, 0.014);
    } else {
      sleeve(add, part, 'cloth', THIGH, 14, 8);
      const trimY: number[] = st === 'radiant' ? [-0.16, -0.3] : st === 'verdant' ? [-0.3] : [-0.32];
      for (const y of trimY) add(part, 'trim', torusG(0.092, 0.012, 14, 5), 0, y, 0.004, Math.PI / 2, 0, 0, 1, 1, 0.98);
    }
  }

  // ============================================================ SHINS + BOOTS (shin-local space)
  for (const [part, sx] of [['shin_l', -1], ['shin_r', 1]] as [ArmorPiece, number][]) {
    const greaveKey: ArmorMatKey = plateLike ? 'metal' : 'cloth';
    sleeve(add, part, greaveKey, SHIN, 14, 8);
    // Boot (covers the whole foot, flat sole at ARMOR_SOLE_Y) and a boot cuff at the ankle.
    const bootKey: ArmorMatKey = st === 'forest' ? 'cloth' : plateLike ? 'metal' : 'cloth';
    bootParts(add, part, bootKey);
    // Boot cuff where the greave meets the boot.
    add(part, 'cloth', loftY([[-0.42, 0.066, 0.07, 0.066, 0, 0.008], [-0.4, 0.073, 0.078, 0.074, 0, 0.008], [-0.375, 0.07, 0.073, 0.07, 0, 0.006]], 12, 2));
    add(part, 'trim', torusG(0.068, 0.011, 14, 4), 0, -0.4, 0.008, Math.PI / 2, 0, 0, 1, 1, 1.05);

    if (st === 'plate') {
      // Rose-gold greave trim and gem, knee cop with a small blade.
      add(part, 'trim', plateGeo([[-0.05, 0.03], [0.05, 0.03], [0.055, -0.26], [0, -0.33], [-0.055, -0.26]], 0.024, 0.005), 0, 0.02, 0.1, -0.04, 0, 0);
      add(part, 'trim', torusG(0.074, 0.014, 14, 5), 0, -0.05, 0.008, Math.PI / 2, 0, 0, 1, 1, 1);
      add(part, 'gem', octaG(), 0, -0.02, 0.135, 0, 0, 0, 0.028, 0.038, 0.016);
      add(part, 'metal', sphereG(), 0, 0.055, 0.045, 0.35, 0, 0, 0.078, 0.075, 0.08);
      add(part, 'trim', coneG(0.026, 0.13, 6), sx * 0.06, 0.09, 0.02, 0, 0, sx * -0.7);
      add(part, 'trim', boxG(0.018, 0.3, 0.02, 0.006), sx * 0.056, -0.14, 0.09, -0.05, sx * 0.55, 0);
    } else if (st === 'crystal') {
      // Ice crystal knee and shin plates with sharp crystal spurs.
      add(part, 'metal', sphereG(), 0, 0.045, 0.06, 0.25, 0, 0, 0.082, 0.092, 0.075);
      add(part, 'metal', coneG(0.036, 0.18, 6), 0, 0.11, 0.09, 0.35, 0, 0);
      add(part, 'metal', loftY([[-0.3, 0.066, 0.072, 0.064], [-0.2, 0.086, 0.092, 0.08], [-0.06, 0.092, 0.1, 0.084], [0.0, 0.088, 0.104, 0.08]], 14, 5, -0.65, 1.3));
      add(part, 'glow', octaG(), 0, 0.04, 0.13, 0, 0, 0, 0.026, 0.04, 0.02);
      add(part, 'trim', torusG(0.07, 0.012, 14, 5), 0, -0.05, 0.008, Math.PI / 2, 0, 0, 1, 1, 1);
      add(part, 'metal', coneG(0.022, 0.12, 6), sx * 0.07, 0.06, 0.02, 0.1, 0, sx * -0.65);
      add(part, 'trim', torusG(0.066, 0.011, 14, 5), 0, -0.345, 0.002, Math.PI / 2, 0, 0, 1, 1, 1.05);
    } else if (st === 'forest') {
      // Gold knee guards and tree-bark boots: bark ridges on the boot and shin.
      add(part, 'cloth', loftY([[-0.42, 0.064, 0.068, 0.06], [-0.34, 0.07, 0.076, 0.066], [-0.24, 0.074, 0.08, 0.07]], 12, 3));
      add(part, 'metal', sphereG(), 0, 0.04, 0.055, 0.3, 0, 0, 0.08, 0.08, 0.07);
      add(part, 'trim', plateGeo([[-0.075, 0.04], [0, 0.1], [0.075, 0.04], [0.06, -0.04], [0, -0.1], [-0.06, -0.04]], 0.024, 0.006), 0, 0.04, 0.105, 0.22, 0, 0);
      add(part, 'gem', octaG(), 0, 0.05, 0.128, 0, 0, 0, 0.026, 0.038, 0.016);
      for (let i = 0; i < 3; i++) add(part, 'cloth', boxG(0.032, 0.2, 0.024, 0.008), (i - 1) * 0.048, -0.17, 0.074 - Math.abs(i - 1) * 0.012, -0.04, (i - 1) * 0.32, (i - 1) * 0.07, 1, 1, 1);
      add(part, 'cloth', boxG(0.032, 0.16, 0.024, 0.008), 0.02, 0.01, 0.095, 0.2, 0, 0.1, 1, 1, 1);
      add(part, 'accent', flatGeo(LEAF), sx * 0.07, -0.08, 0.02, 0.1, sx * 0.9, sx * 0.4, 0.65, 0.65, 0.65);
      add(part, 'glow', octaG(), 0, -0.1, 0.085, 0, 0, 0, 0.018, 0.03, 0.014);
      // Bark toe plate on the boot.
      add(part, 'metal', plateGeo([[-0.07, 0.03], [0.07, 0.03], [0.05, -0.07], [0, -0.1], [-0.05, -0.07]], 0.022, 0.005), 0, -0.5, 0.265, -1.15, 0, 0);
    } else {
      // Robes: trim bands, set gems at the knees, and leather boots.
      add(part, 'trim', torusG(0.07, 0.012, 14, 5), 0, -0.045, 0.008, Math.PI / 2, 0, 0, 1, 1, 1);
      add(part, 'trim', torusG(0.066, 0.011, 14, 5), 0, -0.345, 0.002, Math.PI / 2, 0, 0, 1, 1, 1.05);
      if (st === 'verdant') {
        add(part, 'cloth', sphereG(), 0, 0.04, 0.05, 0.25, 0, 0, 0.08, 0.082, 0.07);
        add(part, 'trim', plateGeo([[-0.07, 0.035], [0, 0.095], [0.07, 0.035], [0.055, -0.04], [0, -0.095], [-0.055, -0.04]], 0.022, 0.005), 0, 0.038, 0.105, 0.24, 0, 0);
        add(part, 'gem', octaG(), 0, 0.05, 0.129, 0, 0, 0, 0.026, 0.036, 0.016);
      } else if (st === 'robe') {
        add(part, 'trim', torusG(0.062, 0.013, 14, 5), 0, -0.17, 0.008, Math.PI / 2, 0, 0, 1, 1, 1);
        add(part, 'gem', octaG(), sx * 0.065, -0.05, 0.06, 0, 0, 0, 0.022, 0.03, 0.014);
        add(part, 'glow', flatGeo(FLAME), sx * 0.068, -0.24, 0.0, 0, sx * 0.9, 0, 0.4, 0.4, 0.4);
      } else {
        add(part, 'cloth', sphereG(), 0, 0.04, 0.05, 0.25, 0, 0, 0.08, 0.08, 0.07);
        add(part, 'trim', plateGeo([[-0.065, 0.03], [0, 0.085], [0.065, 0.03], [0.05, -0.04], [0, -0.09], [-0.05, -0.04]], 0.022, 0.005), 0, 0.038, 0.103, 0.24, 0, 0);
        add(part, 'gem', octaG(), 0, 0.05, 0.126, 0, 0, 0, 0.024, 0.034, 0.016);
        add(part, 'glow', octaG(), sx * 0.075, -0.16, 0.05, 0, 0, 0, 0.014, 0.02, 0.014);
      }
    }
  }

  // ============================================================ HEAD (head-local space, skull centre y 0.07)
  const skullY = 0.07;
  if (st === 'plate') {
    // Open-face pointed helm: indigo cap, tall rose-gold crown point, brow band, cheek guards, violet gem.
    add('head', 'metal', new THREE.SphereGeometry(1, 18, 11, Math.PI * 0.8, Math.PI * 1.4, 0, Math.PI * 0.64), 0, skullY + 0.03, -0.008, 0.05, 0, 0, 0.166, 0.19, 0.176);
    add('head', 'trim', loftY([[0.155, 0.152, 0.15, 0.15, 0, -0.006], [0.18, 0.148, 0.146, 0.146, 0, -0.006], [0.208, 0.13, 0.13, 0.132, 0, -0.006]], 18, 2, 0.12, Math.PI * 2 - 0.24));
    add('head', 'trim', coneG(0.048, 0.26, 6), 0, 0.33, 0.02, 0.06, 0, 0);
    add('head', 'metal', coneG(0.032, 0.16, 6), 0, 0.285, -0.045, -0.25, 0, 0);
    add('head', 'trim', plateGeo([[-0.035, 0.0], [0, 0.075], [0.035, 0.0], [0, -0.06]], 0.026, 0.006), 0, 0.175, 0.166, -0.08, 0, 0);
    for (const sx of [-1, 1]) {
      add('head', 'metal', plateGeo([[-0.04, 0.09], [0.045, 0.085], [0.05, 0.0], [0.02, -0.075], [-0.02, -0.05], [-0.045, 0.01]], 0.02, 0.005), sx * 0.15, 0.073, 0.02, 0, sx * 1.38, 0);
      add('head', 'trim', coneG(0.022, 0.13, 6), sx * 0.13, 0.17, -0.02, 0.05, 0, sx * -0.55);
    }
    add('head', 'gem', octaG(), 0, 0.176, 0.17, 0, 0, 0, 0.028, 0.04, 0.016);
    add('head', 'glow', flatGeo(FLAME), 0.14, 0.2, 0.0, 0, 0.5, 0, 0.55, 0.55, 0.55);
    add('head', 'glow', flatGeo(FLAME), -0.14, 0.2, 0.0, 0, -0.5, 0, 0.55, 0.55, 0.55);
  } else if (st === 'crystal') {
    // Crystal helm with a tall horn crest and crystal cheek fins.
    add('head', 'metal', new THREE.SphereGeometry(1, 16, 10, Math.PI * 0.8, Math.PI * 1.4, 0, Math.PI * 0.64), 0, 0.095, -0.008, 0.05, 0, 0, 0.162, 0.186, 0.172);
    add('head', 'trim', loftY([[0.155, 0.15, 0.148, 0.15], [0.182, 0.145, 0.143, 0.145]], 18, 1, 0.12, Math.PI * 2 - 0.24));
    // Horn crest: center blade plus curved side horns.
    add('head', 'metal', coneG(0.04, 0.3, 7), 0, 0.32, -0.01, -0.08, 0, 0);
    for (const sx of [-1, 1]) {
      add('head', 'metal', coneG(0.032, 0.26, 7), sx * 0.075, 0.3, -0.02, -0.15, 0, sx * -0.42);
      add('head', 'metal', coneG(0.022, 0.16, 6), sx * 0.14, 0.19, -0.03, -0.1, 0, sx * -0.85);
      add('head', 'metal', plateGeo([[-0.035, 0.085], [0.04, 0.08], [0.045, 0.0], [0.015, -0.07], [-0.025, -0.04]], 0.018, 0.004), sx * 0.13, 0.075, 0.02, 0, sx * 1.4, 0);
    }
    add('head', 'glow', octaG(), 0, 0.17, 0.128, 0, 0, 0, 0.028, 0.042, 0.018);
  } else if (st === 'forest') {
    // Green-gold circlet with a great glowing green antler crown.
    add('head', 'trim', torusG(0.132, 0.017, 20, 6), 0, 0.185, -0.004, Math.PI / 2, 0, 0, 1, 1, 1.02);
    add('head', 'metal', coneG(0.04, 0.16, 6), 0, 0.26, 0.02, 0.12, 0, 0);
    add('head', 'gem', octaG(), 0, 0.2, 0.136, 0, 0, 0, 0.03, 0.042, 0.018);
    for (const sx of [-1, 1]) {
      // Main antler beam with three tines, glowing green, on a gold-brown base.
      add('head', 'metal', cylG(0.02, 0.03, 0.14, 6), sx * 0.095, 0.24, -0.01, 0, 0, sx * -0.35);
      add('head', 'glow', coneG(0.03, 0.3, 6), sx * 0.135, 0.37, -0.015, 0, 0, sx * -0.32);
      add('head', 'glow', coneG(0.024, 0.24, 6), sx * 0.2, 0.47, 0.0, 0.05, 0, sx * -0.55);
      add('head', 'glow', coneG(0.02, 0.19, 6), sx * 0.075, 0.45, -0.02, -0.1, 0, sx * 0.25);
      add('head', 'glow', coneG(0.018, 0.16, 6), sx * 0.21, 0.36, 0.05, 0.35, 0, sx * -1.05);
      add('head', 'glow', coneG(0.016, 0.15, 6), sx * 0.23, 0.56, -0.03, -0.15, 0, sx * -0.12);
      add('head', 'accent', flatGeo(LEAF), sx * 0.115, 0.15, 0.075, 0.1, sx * 0.35, sx * 0.5, 0.55, 0.55, 0.55);
    }
  } else {
    // Hooded sets: open-face hood shell, peak at the back, trim ring around the face opening.
    const hoodKey: ArmorMatKey = st === 'radiant' ? 'accent' : 'cloth';
    // Open-front hood (gap 100 degrees centred on +Z) with a back peak and a cowl draped on the shoulders.
    const hood = new THREE.SphereGeometry(1, 18, 12, Math.PI * 0.74, Math.PI * 1.52, 0, Math.PI * 0.7);
    add('head', hoodKey, hood, 0, 0.09, -0.014, 0.06, 0, 0, 0.168, 0.198, 0.18);
    add('head', hoodKey, coneG(0.075, 0.26, 8), 0, 0.115, -0.2, 0.95, 0, 0);
    add('head', hoodKey, cylG(0.142, 0.192, 0.12, 14, true), 0, -0.04, -0.02, 0, 0, 0, 1, 1, 0.9);
    // Trim bands down both front edges of the hood opening.
    for (const sx of [-1, 1]) add('head', 'trim', boxG(0.022, 0.3, 0.022, 0.008), sx * 0.122, 0.078, 0.078, 0.05, sx * 0.62, sx * 0.16);
    if (st === 'robe') {
      add('head', 'gem', octaG(), 0, 0.225, 0.11, 0, 0, 0, 0.028, 0.04, 0.016);
      for (const sx of [-1, 1]) add('head', 'gem', octaG(), sx * 0.085, 0.165, 0.125, 0, 0, 0, 0.022, 0.03, 0.014);
    } else if (st === 'verdant') {
      for (const sx of [-1, 1]) {
        add('head', 'gem', octaG(), sx * 0.09, 0.16, 0.128, 0, 0, 0, 0.024, 0.034, 0.014);
        add('head', 'gem', octaG(), sx * 0.065, 0.235, 0.075, 0, 0, 0, 0.024, 0.036, 0.014);
        add('head', 'gem', octaG(), sx * 0.12, 0.215, 0.02, 0, 0, 0, 0.022, 0.032, 0.014);
      }
      add('head', 'gem', octaG(), 0, 0.24, 0.1, 0, 0, 0, 0.03, 0.042, 0.016);
    } else {
      // Radiant: white hood with a bright blue halo ring behind it and small glowing motes.
      add('head', 'glow', torusG(0.215, 0.016, 20, 5), 0, 0.11, -0.16, 0.05, 0, 0, 1, 1, 1);
      add('head', 'trim', torusG(0.222, 0.008, 20, 4), 0, 0.11, -0.155, 0.05, 0, 0, 1, 1, 1);
      add('head', 'gem', octaG(), 0, 0.228, 0.105, 0, 0, 0, 0.028, 0.04, 0.016);
      // Motes (cheap small diamonds floating near the hood).
      for (const [x, y, z] of [[0.17, 0.23, 0.05], [-0.18, 0.18, 0.02], [0.11, -0.02, 0.12], [-0.15, 0.02, 0.08], [0.0, 0.28, 0.06]] as [number, number, number][]) {
        add('head', 'glow', octaG(), x, y, z, 0, 0, 0, 0.012, 0.016, 0.012);
      }
    }
  }

  return B;
}

// ============================================================ BATCH 2 (levels 130-200): fifteen sets
// Same builder route, materials, rig frames and budgets as batch 1. Each style shares the base (torso shell, gorget,
// belt, sleeves, greaves, boots) and gets its own silhouette from set-specific plates, skirts, flames, wings and crowns.
const FEATHER: [number, number][] = [[0, -0.02], [0.04, 0.05], [0.045, 0.15], [0.025, 0.26], [0, 0.33], [-0.025, 0.26], [-0.045, 0.15], [-0.04, 0.05]];
const SHARD: [number, number][] = [[-0.045, 0], [0.045, 0], [0.035, 0.13], [0, 0.3], [-0.035, 0.13]];
const HORN: [number, number][] = [[-0.04, 0], [0.045, 0.01], [0.075, 0.09], [0.06, 0.2], [0, 0.33], [-0.035, 0.32], [0.005, 0.19], [0.005, 0.09], [-0.035, 0.02]];
export const ARMOR_B2_STYLES: readonly ArmorStyle[] = [
  'elderbough', 'drake', 'reaper', 'seraph', 'bastion', 'crownwarden', 'nightabbot', 'vanguard',
  'wyrm', 'oracle', 'frostwing', 'cinderfang', 'pyrechaplain', 'cinderguard', 'ashenveil'
];

function buildArmorB2(def: ArmorDef, fits?: ArmorFitFeature[]): Buckets {
  const { B, add } = builder(def, fits);
  const st = def.style;

  // ---- base material keys per style
  let torsoKey: ArmorMatKey = 'metal', gorgetKey: ArmorMatKey = 'metal';
  let thighKey: ArmorMatKey = 'metal', greaveKey: ArmorMatKey = 'metal', bootKey: ArmorMatKey = 'metal', foreKey: ArmorMatKey = 'metal';
  if (st === 'elderbough') { thighKey = 'cloth'; }
  else if (st === 'drake') { thighKey = 'cloth'; bootKey = 'accent'; }
  else if (st === 'reaper' || st === 'frostwing' || st === 'cinderguard' || st === 'ashenveil') { thighKey = 'cloth'; }
  else if (st === 'nightabbot') { torsoKey = 'cloth'; thighKey = 'cloth'; greaveKey = 'cloth'; foreKey = 'cloth'; }
  else if (st === 'wyrm') { torsoKey = 'cloth'; thighKey = 'cloth'; greaveKey = 'cloth'; foreKey = 'cloth'; }
  else if (st === 'oracle') { torsoKey = 'accent'; gorgetKey = 'accent'; thighKey = 'cloth'; greaveKey = 'cloth'; bootKey = 'accent'; foreKey = 'accent'; }
  else if (st === 'pyrechaplain') { torsoKey = 'cloth'; gorgetKey = 'cloth'; thighKey = 'cloth'; greaveKey = 'cloth'; foreKey = 'cloth'; }

  // ---- TORSO shell, gorget and collar trims (shared base)
  const torsoKnots: Knot[] = [
    [0.06, 0.236, 0.168, 0.178], [0.14, 0.234, 0.164, 0.173], [0.26, 0.218, 0.153, 0.158],
    [0.37, 0.22, 0.16, 0.156], [0.47, 0.246, 0.19, 0.164], [0.56, 0.278, 0.202, 0.176],
    [0.63, 0.29, 0.186, 0.18], [0.685, 0.225, 0.15, 0.155], [0.725, 0.125, 0.108, 0.118]
  ];
  const torsoRefGeo = torsoKey === 'metal'
    ? loftY(torsoKnots, 20, 9)
    : loftY(torsoKnots.map((k) => [k[0], k[1] - 0.006, k[2] - 0.006, (k[3] ?? 0) - 0.006, k[4], k[5]] as Knot), 18, 9);
  add('torso', torsoKey, torsoRefGeo);
  add('torso', gorgetKey, loftY([[0.64, 0.128, 0.115, 0.125], [0.71, 0.1, 0.095, 0.098, 0, -0.004], [0.78, 0.086, 0.084, 0.086, 0, 0.004], [0.85, 0.086, 0.084, 0.086, 0, 0.012]], 16, 5));
  add('torso', 'trim', loftY([[0.835, 0.09, 0.087, 0.09, 0, 0.012], [0.872, 0.09, 0.087, 0.09, 0, 0.012]], 16, 1));
  add('torso', 'trim', loftY([[0.675, 0.137, 0.122, 0.13], [0.705, 0.127, 0.113, 0.122, 0, -0.004], [0.732, 0.108, 0.1, 0.106, 0, -0.004]], 18, 2));
  add('torso', 'gem', octaG(), 0, 0.105, 0.192, 0, 0, 0, 0.028, 0.036, 0.016);
  add('torso', 'trim', boxG(0.085, 0.07, 0.016, 0.012), 0, 0.105, 0.160, 0, 0, Math.PI / 4, 1, 1, 1, { fit: { kind: 'clasp', label: 'collar-clasp', refs: [torsoRefGeo] } });
  // Belt ring over the torso hem and the skirt top (body-local).
  const beltGeo = loftY([[1.235, 0.244, 0.17, 0.19], [1.28, 0.254, 0.178, 0.198], [1.34, 0.258, 0.182, 0.2], [1.385, 0.246, 0.166, 0.186]], 22, 3);
  add('body', 'trim', beltGeo);

  // ---- helpers: long open-front skirt, plate tassets, chain of links
  const longSkirt = (hem: number, skirtKey: ArmorMatKey, edgeTrim: boolean, tabKey: ArmorMatKey | null, tabHem = 0.46, tabTheta: [number, number] = [-0.5, 1.0]): void => {
    const k: Knot[] = [[1.27, 0.23, 0.154, 0.178], [1.12, 0.252, 0.172, 0.196], [0.86, 0.294, 0.2, 0.224], [0.62, 0.336, 0.228, 0.25], [hem, 0.368, 0.248, 0.27]];
    const fold: Fold = { amp: 0.032, n: 7, phase: 0.5, hemWave: 0.016 };
    const skGeo = loftY(k, 24, 10, 0.42, Math.PI * 2 - 0.84, fold);
    add('body', skirtKey, skGeo);
    if (edgeTrim) {
      const e = (g: number): Knot[] => k.map((q) => [q[0], (q[1] as number) + g, (q[2] as number) + g, (q[3] as number) + g] as Knot);
      add('body', 'trim', loftY(e(0.006), 3, 10, 0.42, 0.13));
      add('body', 'trim', loftY(e(0.006), 3, 10, Math.PI * 2 - 0.55, 0.13));
      add('body', 'trim', loftBand(k, hem, hem + 0.055, 24, 1, 0.42, Math.PI * 2 - 0.84, fold, 0.003), 0, 0, 0, 0, 0, 0, 1, 1, 1, { fit: { kind: 'hem', label: 'skirt-hem', refs: [skGeo] } });
    }
    if (tabKey) add('body', tabKey, loftY([[1.26, 0.14, 0.17, 0.17], [1.02, 0.16, 0.2, 0.2], [(1.02 + tabHem) / 2, 0.2, 0.238, 0.238], [tabHem, 0.235, 0.266, 0.266]], 10, 8, tabTheta[0], tabTheta[1] - tabTheta[0], { amp: 0.008, n: 4, phase: 0.3 }));
  };
  const tassets = (key: ArmorMatKey, trim: boolean, gem: boolean, len = 1): void => {
    for (const sx of [-1, 1]) {
      add('body', key, plateGeo(TASSET.map(([x, y]) => [x * sx, y] as [number, number]), 0.026, 0.006), sx * 0.185, 1.285, 0.155, -0.05, sx * -0.5, sx * -0.22, 1.02, 1.02 * len, 1);
      if (trim) add('body', 'trim', plateGeo([[-0.07, -0.015], [0.07, -0.015], [0.06, -0.2], [0, -0.28], [-0.06, -0.2]], 0.016, 0.004), sx * 0.215, 1.262, 0.172, -0.05, sx * -0.5, sx * -0.22, 1, len, 1);
      add('body', key, plateGeo(TASSET.map(([x, y]) => [x * sx, y] as [number, number]), 0.024, 0.006), sx * 0.105, 1.275, -0.215, 0.06, sx * 0.3, sx * 0.1, 0.82, 0.82, 1);
      if (gem) add('body', 'gem', octaG(), sx * 0.2, 1.16, 0.205, 0, 0, 0, 0.022, 0.03, 0.012);
      if (trim) add('body', 'trim', boxG(0.028, 0.18, 0.02, 0.008), sx * 0.232, 1.12, 0.158, -0.05, sx * -0.5, sx * -0.22);
    }
  };
  const chain = (part: ArmorPiece, pts: [number, number, number][], n: number, sc = 1): void => {
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0 : i / (n - 1);
      const f = t * (pts.length - 1), k = Math.min(pts.length - 2, Math.floor(f)), u = f - k;
      const x = pts[k][0] + (pts[k + 1][0] - pts[k][0]) * u, y = pts[k][1] + (pts[k + 1][1] - pts[k][1]) * u, z = pts[k][2] + (pts[k + 1][2] - pts[k][2]) * u;
      add(part, 'trim', torusG(0.021, 0.006, 8, 4), x, y, z, 0, 0, (i % 2 ? 0.35 : -0.35), sc, sc * 1.25, sc);
    }
  };

  // ---- BODY / SKIRT / TASSETS per style
  if (st === 'elderbough') {
    // Long deep-green robe skirt with bronze edging and a white sash tabard.
    longSkirt(0.42, 'cloth', true, 'accent', 0.5);
    // White waist sash band over the belt with two hanging ends.
    add('body', 'accent', loftY([[1.245, 0.262, 0.186, 0.206], [1.3, 0.272, 0.194, 0.214], [1.36, 0.27, 0.19, 0.21], [1.4, 0.256, 0.176, 0.196]], 22, 3, 0, Math.PI * 2, { amp: 0.012, n: 9, phase: 0.4 }));
    add('body', 'accent', plateGeo([[-0.035, 0], [0.035, 0], [0.03, -0.3], [0, -0.36], [-0.03, -0.3]], 0.014, 0.004), -0.075, 1.27, 0.2, -0.1, -0.2, 0.08);
    add('body', 'accent', plateGeo([[-0.035, 0], [0.035, 0], [0.03, -0.26], [0, -0.32], [-0.03, -0.26]], 0.014, 0.004), 0.08, 1.27, 0.2, -0.1, 0.2, -0.08);
    add('body', 'trim', boxG(0.13, 0.075, 0.02, 0.012), 0, 1.32, 0.176, 0, 0, Math.PI / 4, 1, 1, 1, { fit: { kind: 'clasp', label: 'belt-clasp', refs: [beltGeo] } });
  } else if (st === 'drake') {
    // Short red scale skirt under a long icy tabard, gold-rimmed tassets.
    add('body', 'cloth', loftY([[1.27, 0.232, 0.156, 0.18], [1.08, 0.246, 0.166, 0.19], [0.84, 0.262, 0.18, 0.204]], 22, 6, 0.36, Math.PI * 2 - 0.72, { amp: 0.022, n: 7, phase: 0.4, hemWave: 0.03 }));
    const drakeTabK: Knot[] = [[1.26, 0.15, 0.176, 0.176], [1.0, 0.176, 0.212, 0.212], [0.7, 0.212, 0.244, 0.244], [0.44, 0.246, 0.272, 0.272]];
    const drakeTabFold: Fold = { amp: 0.012, n: 5, phase: 0.3, hemWave: 0.02 };
    const drakeTabGeo = loftY(drakeTabK, 10, 8, -0.55, 1.1, drakeTabFold);
    add('body', 'accent', drakeTabGeo);
    add('body', 'trim', loftBand(drakeTabK, 0.44, 0.47, 10, 1, -0.55, 1.1, drakeTabFold, 0.003), 0, 0, 0, 0, 0, 0, 1, 1, 1, { fit: { kind: 'hem', label: 'tabard-hem', refs: [drakeTabGeo] } });
    add('body', 'accent', loftY([[1.26, 0.13, 0.17, 0.17], [1.0, 0.15, 0.2, 0.2], [0.72, 0.18, 0.23, 0.23], [0.5, 0.21, 0.256, 0.256]], 10, 7, Math.PI - 0.5, 1.0, { amp: 0.012, n: 5, phase: 0.8, hemWave: 0.02 }));
    add('body', 'trim', boxG(0.115, 0.08, 0.02, 0.012), 0, 1.31, 0.176, 0, 0, Math.PI / 4, 1, 1, 1, { fit: { kind: 'clasp', label: 'belt-clasp', refs: [beltGeo] } });
    tassets('metal', true, true, 0.9);
  } else if (st === 'reaper') {
    // Tattered dark cloth skirt with ragged hem, dark tassets, hanging belt chains.
    add('body', 'cloth', loftY([[1.27, 0.232, 0.156, 0.18], [1.1, 0.25, 0.17, 0.194], [0.8, 0.29, 0.196, 0.218], [0.5, 0.336, 0.224, 0.248]], 24, 10, 0.3, Math.PI * 2 - 0.6, { amp: 0.05, n: 9, phase: 0.5, hemWave: 0.075 }));
    add('body', 'cloth', loftY([[1.26, 0.12, 0.17, 0.17], [1.0, 0.14, 0.205, 0.205], [0.66, 0.18, 0.25, 0.25], [0.42, 0.21, 0.278, 0.278]], 10, 8, -0.42, 0.84, { amp: 0.02, n: 4, phase: 0.2, hemWave: 0.06 }));
    tassets('metal', false, true, 1.12);
    add('body', 'gem', octaG(), 0, 1.31, 0.198, 0, 0, 0, 0.032, 0.04, 0.018);
    add('body', 'trim', boxG(0.11, 0.085, 0.02, 0.012), 0, 1.31, 0.176, 0, 0, Math.PI / 4, 1, 1, 1, { fit: { kind: 'clasp', label: 'belt-clasp', refs: [beltGeo] } });
    chain('body', [[-0.06, 1.3, 0.2], [-0.075, 1.02, 0.215], [-0.06, 0.8, 0.23]], 8, 1.05);
    chain('body', [[0.06, 1.3, 0.2], [0.075, 1.02, 0.215], [0.06, 0.82, 0.23]], 7, 1.05);
    chain('body', [[0.2, 1.3, 0.15], [0.235, 1.05, 0.17], [0.225, 0.86, 0.18]], 6, 0.95);
  } else if (st === 'seraph' || st === 'crownwarden' || st === 'bastion' || st === 'vanguard') {
    if (st === 'seraph') {
      // Dark under-skirt, cream tabard with gold hem, white-gold tassets.
      add('body', 'cloth', loftY([[1.27, 0.232, 0.156, 0.18], [1.1, 0.248, 0.168, 0.19], [0.82, 0.28, 0.19, 0.212], [0.56, 0.32, 0.214, 0.236]], 22, 8, 0.36, Math.PI * 2 - 0.72, { amp: 0.025, n: 7, phase: 0.5, hemWave: 0.016 }));
      const seraphTabK: Knot[] = [[1.26, 0.155, 0.18, 0.18], [1.0, 0.178, 0.214, 0.214], [0.68, 0.212, 0.246, 0.246], [0.38, 0.252, 0.278, 0.278]];
      const seraphTabFold: Fold = { amp: 0.01, n: 4, phase: 0.3 };
      const seraphTabGeo = loftY(seraphTabK, 10, 9, -0.52, 1.04, seraphTabFold);
      add('body', 'accent', seraphTabGeo);
      add('body', 'trim', loftBand(seraphTabK, 0.38, 0.41, 10, 1, -0.52, 1.04, seraphTabFold, 0.003), 0, 0, 0, 0, 0, 0, 1, 1, 1, { fit: { kind: 'hem', label: 'tabard-hem', refs: [seraphTabGeo] } });
      add('body', 'trim', loftY([[1.0, 0.182, 0.218, 0.218], [0.975, 0.186, 0.222, 0.222]], 10, 1, -0.52, 1.04));
      add('body', 'gem', octaG(), 0, 1.31, 0.198, 0, 0, 0, 0.03, 0.038, 0.016);
      add('body', 'trim', boxG(0.115, 0.085, 0.02, 0.012), 0, 1.31, 0.176, 0, 0, Math.PI / 4, 1, 1, 1, { fit: { kind: 'clasp', label: 'belt-clasp', refs: [beltGeo] } });
      tassets('metal', true, true, 0.9);
    } else if (st === 'bastion') {
      // Heavy steel-blue tassets with gold bosses over a dark cloth wrap.
      add('body', 'cloth', loftY([[1.27, 0.232, 0.156, 0.18], [1.1, 0.246, 0.166, 0.19], [0.88, 0.262, 0.18, 0.2]], 22, 6, 0.36, Math.PI * 2 - 0.72, { amp: 0.02, n: 6, phase: 0.4 }));
      const bastionTabK: Knot[] = [[1.26, 0.13, 0.176, 0.176], [1.0, 0.152, 0.21, 0.21], [0.72, 0.18, 0.24, 0.24], [0.52, 0.206, 0.264, 0.264]];
      const bastionTabFold: Fold = { amp: 0.01, n: 4, phase: 0.3 };
      const bastionTabGeo = loftY(bastionTabK, 10, 7, -0.48, 0.96, bastionTabFold);
      add('body', 'metal', bastionTabGeo);
      add('body', 'trim', loftBand(bastionTabK, 0.52, 0.555, 10, 1, -0.48, 0.96, bastionTabFold, 0.003), 0, 0, 0, 0, 0, 0, 1, 1, 1, { fit: { kind: 'hem', label: 'tabard-hem', refs: [bastionTabGeo] } });
      add('body', 'trim', loftY([[1.0, 0.156, 0.214, 0.214], [0.975, 0.16, 0.218, 0.218]], 10, 1, -0.48, 0.96));
      add('body', 'gem', octaG(), 0, 1.31, 0.198, 0, 0, 0, 0.032, 0.04, 0.016);
      add('body', 'trim', boxG(0.12, 0.09, 0.02, 0.012), 0, 1.31, 0.176, 0, 0, Math.PI / 4, 1, 1, 1, { fit: { kind: 'clasp', label: 'belt-clasp', refs: [beltGeo] } });
      tassets('metal', true, true, 1.0);
    } else if (st === 'crownwarden') {
      // Purple cloth skirt with gold edge trim and a white-gold tabard.
      longSkirt(0.58, 'cloth', true, 'accent', 0.5);
      add('body', 'trim', loftY([[1.0, 0.184, 0.219, 0.219], [0.975, 0.188, 0.223, 0.223]], 10, 1, -0.5, 1.0));
      add('body', 'gem', octaG(), 0, 1.31, 0.198, 0, 0, 0, 0.032, 0.042, 0.018);
      add('body', 'trim', boxG(0.12, 0.085, 0.02, 0.014), 0, 1.31, 0.176, 0, 0, Math.PI / 4, 1, 1, 1, { fit: { kind: 'clasp', label: 'belt-clasp', refs: [beltGeo] } });
      tassets('metal', true, true, 0.82);
    } else {
      // Vanguard: slim dark skirt panel, narrow accent tabard with gold bar, slim tassets.
      add('body', 'cloth', loftY([[1.27, 0.228, 0.154, 0.178], [1.08, 0.24, 0.162, 0.186], [0.82, 0.258, 0.178, 0.2]], 22, 6, 0.4, Math.PI * 2 - 0.8, { amp: 0.018, n: 6, phase: 0.4, hemWave: 0.02 }));
      const vanguardTabK: Knot[] = [[1.26, 0.125, 0.17, 0.17], [1.0, 0.146, 0.204, 0.204], [0.74, 0.176, 0.236, 0.236], [0.56, 0.2, 0.258, 0.258]];
      const vanguardTabFold: Fold = { amp: 0.008, n: 4, phase: 0.3 };
      const vanguardTabGeo = loftY(vanguardTabK, 10, 7, -0.42, 0.84, vanguardTabFold);
      add('body', 'accent', vanguardTabGeo);
      add('body', 'trim', loftBand(vanguardTabK, 0.975, 1.0, 10, 1, -0.42, 0.84, vanguardTabFold, 0.003));
      add('body', 'trim', loftBand(vanguardTabK, 0.56, 0.6, 10, 1, -0.42, 0.84, vanguardTabFold, 0.003), 0, 0, 0, 0, 0, 0, 1, 1, 1, { fit: { kind: 'hem', label: 'tabard-hem', refs: [vanguardTabGeo] } });
      add('body', 'gem', octaG(), 0, 1.31, 0.198, 0, 0, 0, 0.026, 0.034, 0.014);
      add('body', 'trim', boxG(0.1, 0.075, 0.02, 0.012), 0, 1.31, 0.176, 0, 0, Math.PI / 4, 1, 1, 1, { fit: { kind: 'clasp', label: 'belt-clasp', refs: [beltGeo] } });
      tassets('metal', true, true, 0.86);
    }
  } else if (st === 'nightabbot') {
    // Long black robe with gold edges, white fur tassels hanging from the waist, gold tabard strip.
    longSkirt(0.42, 'cloth', true, 'cloth', 0.47);
    add('body', 'trim', loftY([[1.0, 0.166, 0.205, 0.205], [0.975, 0.17, 0.21, 0.21]], 10, 1, -0.5, 1.0));
    add('body', 'trim', loftY([[0.53, 0.222, 0.258, 0.258], [0.5, 0.226, 0.262, 0.262]], 10, 1, -0.5, 1.0));
    add('body', 'gem', octaG(), 0, 1.31, 0.198, 0, 0, 0, 0.03, 0.038, 0.016);
    add('body', 'trim', boxG(0.11, 0.08, 0.02, 0.012), 0, 1.31, 0.176, 0, 0, Math.PI / 4, 1, 1, 1, { fit: { kind: 'clasp', label: 'belt-clasp', refs: [beltGeo] } });
    for (const sx of [-1, 1]) {
      // White fur tassels at both hips.
      add('body', 'accent', loftY([[1.25, 0.05, 0.05, 0.05], [1.16, 0.062, 0.062, 0.062], [1.06, 0.072, 0.072, 0.072], [0.96, 0.05, 0.05, 0.05]], 10, 4, 0, Math.PI * 2, { amp: 0.18, n: 6, phase: sx }), sx * 0.215, 0, 0.13, 0, 0, sx * -0.12, 1, 1, 0.8);
      add('body', 'trim', torusG(0.05, 0.012, 12, 4), sx * 0.2, 1.26, 0.13, Math.PI / 2, 0, 0, 1, 1, 1);
    }
  } else if (st === 'wyrm' || st === 'oracle' || st === 'frostwing') {
    if (st === 'wyrm') {
      // Brown leather wrap with a cream tabard and crystal tassets.
      add('body', 'cloth', loftY([[1.27, 0.232, 0.156, 0.18], [1.1, 0.248, 0.168, 0.19], [0.86, 0.272, 0.186, 0.206]], 22, 6, 0.36, Math.PI * 2 - 0.72, { amp: 0.024, n: 7, phase: 0.4, hemWave: 0.028 }));
      add('body', 'accent', loftY([[1.26, 0.15, 0.176, 0.176], [1.0, 0.176, 0.212, 0.212], [0.7, 0.214, 0.246, 0.246], [0.46, 0.246, 0.272, 0.272]], 10, 8, -0.55, 1.1, { amp: 0.012, n: 5, phase: 0.3, hemWave: 0.02 }));
      add('body', 'trim', boxG(0.115, 0.085, 0.02, 0.012), 0, 1.31, 0.176, 0, 0, Math.PI / 4, 1, 1, 1, { fit: { kind: 'clasp', label: 'belt-clasp', refs: [beltGeo] } });
      add('body', 'gem', octaG(), 0, 1.31, 0.198, 0, 0, 0, 0.034, 0.042, 0.016);
      for (const sx of [-1, 1]) {
        add('body', 'metal', coneG(0.034, 0.2, 6), sx * 0.215, 1.22, 0.12, 0.1, 0, sx * -0.5);
        add('body', 'metal', coneG(0.026, 0.15, 6), sx * 0.245, 1.27, 0.06, 0.1, 0, sx * -0.8);
        add('body', 'glow', octaG(), sx * 0.22, 1.19, 0.155, 0, 0, 0, 0.02, 0.03, 0.014);
      }
    } else if (st === 'oracle') {
      // Blue crystal shard skirt: a ring of downward crystal blades round the hips, dark wrap behind, pale tabard.
      add('body', 'cloth', loftY([[1.27, 0.23, 0.154, 0.178], [1.08, 0.244, 0.164, 0.188], [0.84, 0.262, 0.18, 0.2]], 22, 6, 0.36, Math.PI * 2 - 0.72, { amp: 0.022, n: 6, phase: 0.4, hemWave: 0.024 }));
      add('body', 'accent', loftY([[1.26, 0.13, 0.17, 0.17], [1.0, 0.15, 0.204, 0.204], [0.74, 0.18, 0.238, 0.238], [0.52, 0.208, 0.262, 0.262]], 10, 7, -0.44, 0.88, { amp: 0.012, n: 4, phase: 0.3 }));
      add('body', 'trim', boxG(0.115, 0.085, 0.02, 0.012), 0, 1.31, 0.176, 0, 0, Math.PI / 4, 1, 1, 1, { fit: { kind: 'clasp', label: 'belt-clasp', refs: [beltGeo] } });
      add('body', 'gem', octaG(), 0, 1.31, 0.198, 0, 0, 0, 0.034, 0.042, 0.016);
      for (let i = 0; i < 10; i++) {
        const th = 0.62 + (i / 9) * (Math.PI * 2 - 1.24);
        const long = i % 2 === 0;
        const rx = 0.262, rzF = 0.19, rzB = 0.21;
        const rz = rzB + (rzF - rzB) * (0.5 + 0.5 * Math.cos(th));
        const sc = long ? 1.22 : 0.86;
        // SHARD points up; rotate half a turn so the crystal blades hang down from the belt.
        add('body', 'metal', flatGeo(SHARD), rx * Math.sin(th) * 1.03, 1.28, rz * Math.cos(th) * 1.03 + 0.004, 0.08, th, Math.PI + (th > Math.PI ? -0.12 : 0.12), sc, sc, sc);
        if (long) add('body', 'glow', octaG(), rx * Math.sin(th) * 1.09, 1.05, rz * Math.cos(th) * 1.09 + 0.01, 0, th, 0, 0.02, 0.032, 0.012);
      }
      add('body', 'trim', loftY([[1.3, 0.27, 0.194, 0.214], [1.335, 0.276, 0.198, 0.218], [1.365, 0.264, 0.186, 0.206]], 22, 2));
    } else {
      // Frostwing: dark tattered battle cloth, tan tabard with ragged hem.
      add('body', 'cloth', loftY([[1.27, 0.23, 0.154, 0.178], [1.1, 0.248, 0.168, 0.19], [0.84, 0.278, 0.188, 0.21], [0.62, 0.31, 0.208, 0.23]], 24, 9, 0.36, Math.PI * 2 - 0.72, { amp: 0.035, n: 8, phase: 0.5, hemWave: 0.045 }));
      add('body', 'accent', loftY([[1.26, 0.145, 0.176, 0.176], [1.0, 0.17, 0.212, 0.212], [0.72, 0.204, 0.244, 0.244], [0.46, 0.236, 0.27, 0.27]], 10, 8, -0.5, 1.0, { amp: 0.018, n: 5, phase: 0.3, hemWave: 0.035 }));
      add('body', 'trim', boxG(0.11, 0.085, 0.02, 0.012), 0, 1.31, 0.176, 0, 0, Math.PI / 4, 1, 1, 1, { fit: { kind: 'clasp', label: 'belt-clasp', refs: [beltGeo] } });
      add('body', 'gem', octaG(), 0, 1.31, 0.198, 0, 0, 0, 0.032, 0.04, 0.016);
      for (const sx of [-1, 1]) {
        add('body', 'metal', coneG(0.036, 0.2, 6), sx * 0.19, 1.27, 0.15, -0.06, sx * -0.5, sx * -0.22);
        add('body', 'glow', flatGeo(SHARD), sx * 0.235, 1.22, 0.135, -0.06, sx * -0.5, Math.PI, 0.9, 0.9, 0.9);
      }
    }
  } else if (st === 'cinderfang') {
    // Lean black armor: short ragged cloth skirt, dark tasset blades, orange glow gems on the hip plates.
    add('body', 'cloth', loftY([[1.27, 0.228, 0.152, 0.176], [1.1, 0.24, 0.162, 0.184], [0.86, 0.256, 0.176, 0.198]], 22, 6, 0.36, Math.PI * 2 - 0.72, { amp: 0.022, n: 7, phase: 0.4, hemWave: 0.04 }));
    add('body', 'accent', loftY([[1.26, 0.12, 0.168, 0.168], [1.02, 0.14, 0.2, 0.2], [0.8, 0.164, 0.23, 0.23], [0.62, 0.186, 0.25, 0.25]], 10, 6, -0.42, 0.84, { amp: 0.018, n: 4, phase: 0.3, hemWave: 0.035 }));
    add('body', 'trim', boxG(0.1, 0.08, 0.02, 0.012), 0, 1.31, 0.176, 0, 0, Math.PI / 4, 1, 1, 1, { fit: { kind: 'clasp', label: 'belt-clasp', refs: [beltGeo] } });
    add('body', 'gem', octaG(), 0, 1.31, 0.198, 0, 0, 0, 0.03, 0.04, 0.016);
    tassets('metal', false, true, 0.9);
    for (const sx of [-1, 1]) {
      add('body', 'glow', flatGeo(FLAME), sx * 0.245, 1.28, 0.1, 0, sx * -0.35, sx * -0.55, 0.62, 0.62, 0.62);
      add('body', 'metal', coneG(0.026, 0.15, 6), sx * 0.2, 1.33, 0.14, 0.2, 0, sx * -0.6);
    }
  } else if (st === 'pyrechaplain') {
    // Bone-white robe with red-orange hem, rune trim on the skirting and a pale front panel.
    longSkirt(0.42, 'cloth', false, null);
    // Red-orange front edge strips and hem band.
    const k: Knot[] = [[1.27, 0.23, 0.154, 0.178], [1.12, 0.252, 0.172, 0.196], [0.86, 0.294, 0.2, 0.224], [0.62, 0.336, 0.228, 0.25], [0.42, 0.368, 0.248, 0.27]];
    const pyreFold: Fold = { amp: 0.032, n: 7, phase: 0.5, hemWave: 0.016 };
    const pyreSkirt = loftY(k, 24, 10, 0.42, Math.PI * 2 - 0.84, pyreFold);
    const e = (g: number): Knot[] => k.map((q) => [q[0], (q[1] as number) + g, (q[2] as number) + g, (q[3] as number) + g] as Knot);
    add('body', 'trim', loftY(e(0.006), 3, 10, 0.42, 0.13));
    add('body', 'trim', loftY(e(0.006), 3, 10, Math.PI * 2 - 0.55, 0.13));
    add('body', 'trim', loftBand(k, 0.42, 0.475, 24, 1, 0.42, Math.PI * 2 - 0.84, pyreFold, 0.003), 0, 0, 0, 0, 0, 0, 1, 1, 1, { fit: { kind: 'hem', label: 'skirt-hem', refs: [pyreSkirt] } });
    add('body', 'accent', loftY([[1.26, 0.14, 0.17, 0.17], [1.02, 0.16, 0.2, 0.2], [0.72, 0.2, 0.24, 0.24], [0.47, 0.232, 0.266, 0.266]], 10, 8, -0.5, 1.0, { amp: 0.008, n: 4, phase: 0.3 }));
    add('body', 'trim', boxG(0.11, 0.08, 0.02, 0.012), 0, 1.31, 0.176, 0, 0, Math.PI / 4, 1, 1, 1, { fit: { kind: 'clasp', label: 'belt-clasp', refs: [beltGeo] } });
    add('body', 'gem', octaG(), 0, 1.31, 0.198, 0, 0, 0, 0.03, 0.04, 0.016);
    // Red rune strokes down the front panels and along the hem.
    for (const sx of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const y = 1.12 - i * 0.15;
        const z = 0.208 + i * 0.014;
        const x = sx * (0.155 + i * 0.014);
        add('body', 'trim', boxG(0.05, 0.018, 0.014, 0.004), x, y, z, -0.06, sx * -0.32, 0);
        add('body', 'trim', boxG(0.018, 0.06, 0.014, 0.004), x + sx * 0.012, y - 0.02, z + 0.004, -0.06, sx * -0.32, 0);
      }
      add('body', 'trim', octaG(), sx * 0.085, 0.62, 0.278, 0, 0, 0, 0.024, 0.034, 0.012);
      add('body', 'trim', octaG(), sx * 0.1, 0.78, 0.27, 0, 0, 0, 0.02, 0.028, 0.012);
    }
  } else if (st === 'cinderguard') {
    // Dark plate: pale tabard with gold rim and red flame edging, dark tassets.
    add('body', 'cloth', loftY([[1.27, 0.23, 0.154, 0.178], [1.1, 0.246, 0.166, 0.188], [0.86, 0.27, 0.184, 0.204]], 22, 6, 0.36, Math.PI * 2 - 0.72, { amp: 0.02, n: 6, phase: 0.4, hemWave: 0.03 }));
    const cinderTabK: Knot[] = [[1.26, 0.15, 0.176, 0.176], [1.0, 0.176, 0.212, 0.212], [0.7, 0.212, 0.244, 0.244], [0.44, 0.244, 0.27, 0.27]];
    const cinderTabFold: Fold = { amp: 0.01, n: 4, phase: 0.3 };
    const cinderTabGeo = loftY(cinderTabK, 10, 8, -0.52, 1.04, cinderTabFold);
    add('body', 'accent', cinderTabGeo);
    add('body', 'trim', loftBand(cinderTabK, 0.44, 0.465, 10, 1, -0.52, 1.04, cinderTabFold, 0.003), 0, 0, 0, 0, 0, 0, 1, 1, 1, { fit: { kind: 'hem', label: 'tabard-hem', refs: [cinderTabGeo] } });
    add('body', 'trim', loftY([[1.0, 0.182, 0.218, 0.218], [0.975, 0.186, 0.222, 0.222]], 10, 1, -0.52, 1.04));
    add('body', 'glow', flatGeo(FLAME), 0, 0.62, 0.272, -0.1, 0, Math.PI, 0.7, 0.7, 0.7);
    add('body', 'glow', flatGeo(FLAME), -0.1, 0.58, 0.262, -0.1, -0.3, Math.PI + 0.2, 0.55, 0.55, 0.55);
    add('body', 'glow', flatGeo(FLAME), 0.1, 0.58, 0.262, -0.1, 0.3, Math.PI - 0.2, 0.55, 0.55, 0.55);
    add('body', 'trim', boxG(0.115, 0.085, 0.02, 0.012), 0, 1.31, 0.176, 0, 0, Math.PI / 4, 1, 1, 1, { fit: { kind: 'clasp', label: 'belt-clasp', refs: [beltGeo] } });
    add('body', 'gem', octaG(), 0, 1.31, 0.198, 0, 0, 0, 0.03, 0.04, 0.016);
    tassets('metal', true, true, 1.0);
  } else {
    // Ashen Veil: black ragged cloth under a pale tabard, black spiked tassets, orange flame cape at the back.
    add('body', 'cloth', loftY([[1.27, 0.23, 0.154, 0.178], [1.1, 0.248, 0.168, 0.19], [0.84, 0.278, 0.188, 0.21]], 22, 6, 0.36, Math.PI * 2 - 0.72, { amp: 0.024, n: 7, phase: 0.4, hemWave: 0.04 }));
    const ashenTabK: Knot[] = [[1.26, 0.14, 0.172, 0.172], [1.0, 0.164, 0.208, 0.208], [0.72, 0.2, 0.242, 0.242], [0.46, 0.232, 0.268, 0.268]];
    const ashenTabFold: Fold = { amp: 0.012, n: 5, phase: 0.3, hemWave: 0.03 };
    const ashenTabGeo = loftY(ashenTabK, 10, 8, -0.5, 1.0, ashenTabFold);
    add('body', 'accent', ashenTabGeo);
    add('body', 'trim', loftBand(ashenTabK, 0.46, 0.49, 10, 1, -0.5, 1.0, ashenTabFold, 0.003), 0, 0, 0, 0, 0, 0, 1, 1, 1, { fit: { kind: 'hem', label: 'tabard-hem', refs: [ashenTabGeo] } });
    add('body', 'trim', boxG(0.11, 0.085, 0.02, 0.012), 0, 1.31, 0.176, 0, 0, Math.PI / 4, 1, 1, 1, { fit: { kind: 'clasp', label: 'belt-clasp', refs: [beltGeo] } });
    add('body', 'gem', octaG(), 0, 1.31, 0.198, 0, 0, 0, 0.03, 0.04, 0.016);
    tassets('cloth', false, true, 1.0);
    for (const sx of [-1, 1]) add('body', 'glow', flatGeo(FLAME), sx * 0.24, 1.26, 0.12, 0, sx * -0.35, sx * -0.5, 0.55, 0.55, 0.55);
  }

  // ---- TORSO DRESSING per style (overlay plates, mantles, gems, chains, emblems)
  if (st === 'elderbough') {
    for (const sx of [-1, 1]) {
      add('torso', 'trim', boxG(0.042, 0.36, 0.024, 0.01), sx * 0.125, 0.42, 0.178, -0.08, sx * -0.22, sx * 0.09);
      add('torso', 'trim', torusG(0.058, 0.017, 16, 5), sx * 0.165, 0.56, 0.17, -0.1, sx * 0.3, 0);
      add('torso', 'trim', torusG(0.048, 0.015, 14, 5), sx * 0.16, 0.3, 0.158, 0.06, sx * -0.3, 0);
      add('torso', 'gem', octaG(), sx * 0.24, 0.48, 0.09, 0, 0, 0, 0.026, 0.036, 0.022);
      add('torso', 'glow', octaG(), sx * 0.165, 0.56, 0.186, 0, 0, 0, 0.02, 0.028, 0.012);
      // White cloth collar ends tucked under the beard.
      add('torso', 'accent', flatGeo([[-0.045, 0], [0.045, 0], [0.02, -0.2], [-0.02, -0.2]]), sx * 0.07, 0.66, 0.178, -0.1, sx * 0.2, sx * 0.06);
    }
    add('torso', 'trim', torusG(0.078, 0.02, 18, 6), 0, 0.47, 0.198, 0.08, 0, 0, 1, 1.05, 0.6);
    add('torso', 'gem', octaG(), 0, 0.47, 0.214, 0, 0, 0, 0.044, 0.06, 0.02);
  } else if (st === 'drake') {
    // Gold-trimmed white breastplate, teal gems and a thick white fur mantle across the shoulders.
    add('torso', 'accent', loftY([[0.55, 0.27, 0.2, 0.205], [0.6, 0.322, 0.226, 0.234], [0.65, 0.335, 0.23, 0.24], [0.7, 0.272, 0.198, 0.208], [0.73, 0.16, 0.14, 0.15]], 26, 5, 0.42, Math.PI * 2 - 0.84, { amp: 0.085, n: 11, phase: 1.1 }));
    add('torso', 'accent', loftY([[0.6, 0.33, 0.23, 0.238], [0.64, 0.342, 0.234, 0.244], [0.68, 0.31, 0.22, 0.23]], 26, 3, 0.55, Math.PI * 2 - 1.1, { amp: 0.1, n: 13, phase: 0.3 }));
    for (const sx of [-1, 1]) {
      add('torso', 'trim', boxG(0.045, 0.4, 0.024, 0.01), sx * 0.12, 0.41, 0.178, -0.08, sx * -0.22, sx * 0.09);
      add('torso', 'trim', boxG(0.2, 0.036, 0.026, 0.01), sx * 0.085, 0.59, 0.192, -0.1, 0, sx * -0.5);
      add('torso', 'gem', octaG(), sx * 0.085, 0.6, 0.188, 0, 0, 0, 0.026, 0.036, 0.016);
      add('torso', 'trim', boxG(0.17, 0.03, 0.024, 0.01), sx * 0.08, 0.275, 0.168, -0.06, 0, sx * 0.4);
      // Red scale plates at the flanks.
      add('torso', 'cloth', sphereG(), sx * 0.235, 0.36, 0.06, 0, 0, sx * -0.2, 0.06, 0.14, 0.13);
    }
    add('torso', 'trim', torusG(0.08, 0.02, 18, 6), 0, 0.49, 0.2, 0.08, 0, 0, 1, 1.08, 0.62);
    add('torso', 'gem', octaG(), 0, 0.49, 0.214, 0, 0, 0, 0.046, 0.062, 0.02);
    // Red scale belly bands under the gold trim.
    for (const y of [0.18, 0.27]) add('torso', 'cloth', sphereG(), 0, y, 0.172, 0.1, 0, 0, 0.126, 0.036, 0.026);
    add('torso', 'gem', octaG(), 0, 0.24, 0.19, 0, 0, 0, 0.028, 0.038, 0.016);
  } else if (st === 'reaper') {
    for (const sx of [-1, 1]) {
      add('torso', 'metal', coneG(0.04, 0.2, 6), sx * 0.225, 0.67, 0.02, 0.15, 0, sx * -0.75);
      add('torso', 'trim', boxG(0.036, 0.32, 0.022, 0.008), sx * 0.1, 0.38, 0.172, -0.07, sx * -0.25, sx * 0.1);
      add('torso', 'gem', octaG(), sx * 0.24, 0.4, 0.08, 0, 0, 0, 0.022, 0.03, 0.02);
      add('torso', 'glow', octaG(), sx * 0.2, 0.62, 0.07, 0, 0, 0, 0.022, 0.032, 0.02);
    }
    add('torso', 'trim', torusG(0.072, 0.018, 18, 6), 0, 0.47, 0.196, 0.08, 0, 0, 1, 1.08, 0.6);
    add('torso', 'gem', octaG(), 0, 0.47, 0.212, 0, 0, 0, 0.04, 0.056, 0.02);
    chain('torso', [[-0.19, 0.62, 0.13], [-0.08, 0.5, 0.2], [0.06, 0.38, 0.2], [0.17, 0.27, 0.15]], 9, 0.95);
    chain('torso', [[0.19, 0.62, 0.13], [0.11, 0.53, 0.185], [0.04, 0.45, 0.21]], 6, 0.9);
    // Glowing teal sigils rising up the chest.
    add('torso', 'glow', flatGeo(FLAME), -0.07, 0.56, 0.196, -0.1, -0.2, 0.12, 0.42, 0.42, 0.42);
    add('torso', 'glow', flatGeo(FLAME), 0.07, 0.56, 0.196, -0.1, 0.2, -0.12, 0.42, 0.42, 0.42);
  } else if (st === 'seraph') {
    add('torso', 'accent', loftY([[0.3, 0.224, 0.166, 0.16], [0.44, 0.243, 0.188, 0.168], [0.57, 0.268, 0.198, 0.178], [0.65, 0.268, 0.18, 0.174], [0.71, 0.17, 0.13, 0.14]], 20, 7));
    // Gold sun disc on the breastbone with rays.
    add('torso', 'trim', torusG(0.085, 0.02, 20, 6), 0, 0.48, 0.206, 0.06, 0, 0);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      add('torso', 'trim', boxG(0.028, 0.09, 0.016, 0.006), Math.sin(a) * 0.115, 0.48 + Math.cos(a) * 0.115, 0.194, 0.1, 0, -a);
    }
    add('torso', 'gem', octaG(), 0, 0.48, 0.222, 0, 0, 0, 0.05, 0.062, 0.02);
    for (const sx of [-1, 1]) {
      add('torso', 'trim', boxG(0.04, 0.4, 0.024, 0.01), sx * 0.13, 0.4, 0.176, -0.08, sx * -0.22, sx * 0.09);
      add('torso', 'trim', boxG(0.19, 0.034, 0.026, 0.01), sx * 0.09, 0.6, 0.19, -0.1, 0, sx * -0.55);
      add('torso', 'trim', boxG(0.15, 0.03, 0.024, 0.01), sx * 0.09, 0.23, 0.168, -0.06, 0, sx * -0.42);
      add('torso', 'gem', octaG(), sx * 0.235, 0.5, 0.09, 0, 0, 0, 0.028, 0.04, 0.022);
      add('torso', 'trim', torusG(0.19, 0.02, 18, 6), sx * 0.225, 0.64, 0, Math.PI / 2, 0, sx * 0.42, 1, 1, 0.9);
      add('torso', 'glow', octaG(), sx * 0.19, 0.665, -0.02, 0, 0, 0, 0.028, 0.036, 0.026);
    }
  } else if (st === 'bastion') {
    add('torso', 'accent', loftY([[0.24, 0.226, 0.166, 0.16], [0.4, 0.244, 0.188, 0.17], [0.56, 0.268, 0.198, 0.178], [0.64, 0.262, 0.178, 0.172], [0.7, 0.16, 0.13, 0.14]], 20, 7));
    add('torso', 'trim', torusG(0.1, 0.024, 20, 6), 0, 0.48, 0.202, 0.06, 0, 0, 1, 1.08, 0.62);
    add('torso', 'gem', octaG(), 0, 0.48, 0.216, 0, 0, 0, 0.052, 0.066, 0.02);
    for (const sx of [-1, 1]) {
      add('torso', 'trim', boxG(0.046, 0.42, 0.026, 0.01), sx * 0.135, 0.4, 0.176, -0.08, sx * -0.22, sx * 0.09);
      add('torso', 'trim', boxG(0.21, 0.038, 0.028, 0.01), sx * 0.09, 0.6, 0.19, -0.1, 0, sx * -0.55);
      add('torso', 'trim', boxG(0.17, 0.032, 0.026, 0.01), sx * 0.09, 0.24, 0.168, -0.06, 0, sx * 0.42);
      add('torso', 'gem', octaG(), sx * 0.235, 0.5, 0.09, 0, 0, 0, 0.03, 0.044, 0.024);
      add('torso', 'trim', torusG(0.19, 0.022, 18, 6), sx * 0.225, 0.64, 0, Math.PI / 2, 0, sx * 0.42, 1, 1, 0.9);
      for (let i = 0; i < 3; i++) add('torso', 'trim', octaG(), sx * (0.1 + i * 0.03), 0.32 + i * 0.07, 0.187 - i * 0.004, 0, 0, 0, 0.018, 0.024, 0.012);
    }
  } else if (st === 'crownwarden') {
    add('torso', 'trim', torusG(0.075, 0.02, 18, 6), 0, 0.49, 0.196, 0.08, 0, 0, 1, 1.1, 0.6);
    add('torso', 'gem', octaG(), 0, 0.49, 0.212, 0, 0, 0, 0.046, 0.064, 0.02);
    for (let i = 0; i < 7; i++) {
      const a = (i - 3) * 0.34;
      const len = 0.26 + (i === 3 ? 0.04 : 0) - Math.abs(i - 3) * 0.012;
      add('torso', 'trim', boxG(0.026, len, 0.016, 0.006), Math.sin(a) * 0.1, 0.49 + Math.cos(a) * 0.005, 0.196 - Math.abs(i - 3) * 0.006, 0.2, 0, -a * 0.82);
    }
    for (const sx of [-1, 1]) {
      add('torso', 'trim', boxG(0.04, 0.36, 0.024, 0.01), sx * 0.13, 0.4, 0.176, -0.08, sx * -0.22, sx * 0.09);
      add('torso', 'gem', octaG(), sx * 0.235, 0.5, 0.09, 0, 0, 0, 0.028, 0.04, 0.022);
      add('torso', 'trim', torusG(0.19, 0.02, 18, 6), sx * 0.225, 0.64, 0, Math.PI / 2, 0, sx * 0.42, 1, 1, 0.9);
      add('torso', 'glow', octaG(), sx * 0.19, 0.665, -0.02, 0, 0, 0, 0.028, 0.036, 0.026);
      // Purple cloth side ribbon: pleated, curved strip hanging from under the pauldron to the hip.
      add('torso', 'cloth', ribbonGeo(sx));
    }
  } else if (st === 'nightabbot') {
    // White fur mantle across the shoulders and a gold emblem with sun rays on the black robe.
    add('torso', 'accent', loftY([[0.55, 0.27, 0.2, 0.205], [0.6, 0.325, 0.226, 0.234], [0.65, 0.335, 0.23, 0.24], [0.7, 0.272, 0.198, 0.208], [0.73, 0.16, 0.14, 0.15]], 26, 5, 0.42, Math.PI * 2 - 0.84, { amp: 0.08, n: 11, phase: 1.1 }));
    add('torso', 'trim', torusG(0.075, 0.02, 18, 6), 0, 0.48, 0.196, 0.08, 0, 0, 1, 1.08, 0.6);
    add('torso', 'gem', octaG(), 0, 0.48, 0.212, 0, 0, 0, 0.044, 0.06, 0.02);
    for (let i = 0; i < 6; i++) {
      const a = (i - 2.5) * 0.36;
      add('torso', 'trim', boxG(0.024, 0.22, 0.014, 0.006), Math.sin(a) * 0.095, 0.48 + Math.cos(a) * 0.005, 0.196, 0.2, 0, -a * 0.8);
    }
    for (const sx of [-1, 1]) {
      add('torso', 'trim', boxG(0.034, 0.3, 0.022, 0.008), sx * 0.115, 0.3, 0.166, -0.06, sx * -0.24, sx * 0.1);
      add('torso', 'glow', octaG(), sx * 0.23, 0.64, 0.06, 0, 0, 0, 0.02, 0.03, 0.02);
      add('torso', 'trim', boxG(0.15, 0.026, 0.022, 0.008), sx * 0.08, 0.63, 0.18, -0.1, 0, sx * -0.45);
    }
  } else if (st === 'vanguard') {
    for (const sx of [-1, 1]) {
      add('torso', 'metal', loftY([[0.28, 0.222, 0.166, 0.16], [0.42, 0.242, 0.19, 0.172], [0.56, 0.266, 0.2, 0.18]], 18, 6, sx < 0 ? -0.55 : Math.PI - 0.55, 1.1));
      add('torso', 'trim', boxG(0.03, 0.4, 0.022, 0.008), sx * 0.115, 0.4, 0.176, -0.08, sx * -0.22, sx * 0.09);
      add('torso', 'trim', boxG(0.18, 0.028, 0.022, 0.008), sx * 0.088, 0.598, 0.19, -0.1, 0, sx * -0.55);
      add('torso', 'trim', boxG(0.15, 0.024, 0.02, 0.008), sx * 0.085, 0.25, 0.166, -0.06, 0, sx * 0.42);
      add('torso', 'gem', octaG(), sx * 0.235, 0.5, 0.09, 0, 0, 0, 0.024, 0.034, 0.02);
      add('torso', 'trim', torusG(0.19, 0.018, 18, 6), sx * 0.225, 0.64, 0, Math.PI / 2, 0, sx * 0.42, 1, 1, 0.9);
      add('torso', 'glow', octaG(), sx * 0.19, 0.665, -0.02, 0, 0, 0, 0.024, 0.032, 0.024);
    }
    add('torso', 'trim', plateGeo([[-0.045, 0.18], [0.045, 0.18], [0.07, 0.04], [0.036, -0.12], [0, -0.2], [-0.036, -0.12], [-0.07, 0.04]], 0.022, 0.005), 0, 0.46, 0.2, -0.02, 0, 0);
    add('torso', 'gem', octaG(), 0, 0.5, 0.218, 0, 0, 0, 0.04, 0.056, 0.018);
    add('torso', 'trim', torusG(0.055, 0.014, 16, 6), 0, 0.5, 0.208, 0.06, 0, 0, 1, 1.1, 1);
    add('torso', 'trim', octaG(), 0, 0.3, 0.178, 0, 0, 0, 0.024, 0.034, 0.012);
  } else if (st === 'wyrm') {
    // Brown leather straps across the chest, bronze collar arc and a big blue crystal.
    for (const y of [0.24, 0.36, 0.6]) add('torso', 'trim', loftY([[y - 0.02, 0.236 - (y > 0.5 ? 0.0 : 0.0), 0.172, 0.164], [y + 0.02, 0.238, 0.174, 0.166]], 18, 1, 0.5, Math.PI * 2 - 1.0));
    for (const sx of [-1, 1]) {
      add('torso', 'trim', boxG(0.036, 0.3, 0.022, 0.008), sx * 0.13, 0.42, 0.176, -0.08, sx * -0.22, sx * 0.09);
      add('torso', 'metal', coneG(0.03, 0.16, 6), sx * 0.11, 0.55, 0.185, -0.15, 0, sx * -0.5);
      add('torso', 'metal', coneG(0.024, 0.12, 6), sx * 0.16, 0.6, 0.15, -0.1, 0, sx * -0.8);
      add('torso', 'glow', octaG(), sx * 0.24, 0.5, 0.08, 0, 0, 0, 0.02, 0.03, 0.018);
    }
    add('torso', 'trim', torusG(0.078, 0.02, 18, 6), 0, 0.47, 0.196, 0.08, 0, 0, 1, 1.1, 0.62);
    add('torso', 'gem', octaG(), 0, 0.47, 0.212, 0, 0, 0, 0.048, 0.066, 0.022);
  } else if (st === 'oracle') {
    // Wrapped cloth torso: crossing cords and a blue crystal in a bronze setting.
    for (const sx of [-1, 1]) {
      add('torso', 'trim', boxG(0.026, 0.56, 0.016, 0.006), sx * 0.05, 0.42, 0.196, 0.06, 0, sx * 0.62);
      add('torso', 'trim', boxG(0.026, 0.5, 0.016, 0.006), sx * 0.09, 0.4, 0.186, 0.06, 0, sx * -0.36);
      add('torso', 'metal', coneG(0.03, 0.14, 6), sx * 0.205, 0.57, 0.1, -0.1, 0, sx * -0.7);
      add('torso', 'glow', octaG(), sx * 0.23, 0.44, 0.08, 0, 0, 0, 0.02, 0.03, 0.018);
    }
    add('torso', 'trim', torusG(0.08, 0.02, 18, 6), 0, 0.47, 0.196, 0.08, 0, 0, 1, 1.1, 0.62);
    add('torso', 'gem', octaG(), 0, 0.47, 0.212, 0, 0, 0, 0.046, 0.064, 0.022);
    add('torso', 'trim', torusG(0.1, 0.014, 18, 5), 0, 0.3, 0.17, Math.PI / 2, 0, 0, 1, 1, 0.9);
  } else if (st === 'frostwing') {
    // Dark plate with crossed straps, a blue glow crystal and a tan cloth sash.
    for (const sx of [-1, 1]) {
      add('torso', 'trim', boxG(0.034, 0.5, 0.02, 0.008), sx * 0.1, 0.42, 0.178, 0.05, 0, sx * 0.55);
      add('torso', 'metal', plateGeo([[-0.06, 0.03], [0.06, 0.03], [0.05, -0.18], [0, -0.25], [-0.05, -0.18]], 0.022, 0.005), sx * 0.2, 0.45, 0.15, -0.05, sx * -0.5, sx * -0.15);
      add('torso', 'glow', octaG(), sx * 0.24, 0.56, 0.06, 0, 0, 0, 0.022, 0.034, 0.018);
      add('torso', 'trim', torusG(0.19, 0.018, 18, 6), sx * 0.225, 0.64, 0, Math.PI / 2, 0, sx * 0.42, 1, 1, 0.9);
    }
    add('torso', 'accent', plateGeo([[-0.055, 0], [0.055, 0], [0.05, -0.26], [0.07, -0.4], [0, -0.34], [-0.07, -0.4], [-0.05, -0.26]], 0.014, 0.004), 0.06, 0.56, 0.196, -0.04, 0, -0.28);
    add('torso', 'glow', flatGeo(SHARD), 0, 0.47, 0.208, -0.04, 0, 0, 0.85, 0.85, 0.85);
    add('torso', 'trim', torusG(0.052, 0.014, 16, 6), 0, 0.47, 0.198, 0.06, 0, 0, 1, 1.1, 1);
    add('torso', 'gem', octaG(), 0, 0.47, 0.214, 0, 0, 0, 0.036, 0.05, 0.018);
  } else if (st === 'cinderfang') {
    for (const sx of [-1, 1]) {
      add('torso', 'trim', boxG(0.036, 0.38, 0.022, 0.008), sx * 0.11, 0.4, 0.176, -0.08, sx * -0.24, sx * 0.3);
      add('torso', 'trim', boxG(0.16, 0.03, 0.022, 0.008), sx * 0.085, 0.57, 0.186, -0.1, 0, sx * -0.45);
      add('torso', 'glow', flatGeo(FLAME), sx * 0.17, 0.3, 0.16, -0.15, sx * 0.75, sx * 0.35, 0.55, 0.55, 0.55);
      add('torso', 'metal', coneG(0.026, 0.13, 6), sx * 0.2, 0.62, 0.06, 0.2, 0, sx * -0.7);
    }
    add('torso', 'glow', flatGeo(FLAME), -0.05, 0.4, 0.198, -0.08, -0.15, 0.1, 0.62, 0.62, 0.62);
    add('torso', 'glow', flatGeo(FLAME), 0.05, 0.4, 0.198, -0.08, 0.15, -0.1, 0.62, 0.62, 0.62);
    add('torso', 'gem', octaG(), 0, 0.46, 0.21, 0, 0, 0, 0.038, 0.05, 0.02);
    add('torso', 'trim', torusG(0.05, 0.014, 16, 5), 0, 0.46, 0.2, 0.06, 0, 0, 1, 1.1, 1);
  } else if (st === 'pyrechaplain') {
    add('torso', 'metal', loftY([[0.26, 0.226, 0.166, 0.16], [0.4, 0.244, 0.188, 0.17], [0.56, 0.268, 0.198, 0.178], [0.64, 0.262, 0.178, 0.172]], 20, 6));
    add('torso', 'trim', torusG(0.074, 0.02, 18, 6), 0, 0.47, 0.196, 0.08, 0, 0, 1, 1.1, 0.6);
    add('torso', 'gem', octaG(), 0, 0.47, 0.212, 0, 0, 0, 0.042, 0.058, 0.02);
    add('torso', 'glow', flatGeo(FLAME), -0.06, 0.52, 0.19, -0.08, -0.2, 0.14, 0.4, 0.4, 0.4);
    add('torso', 'glow', flatGeo(FLAME), 0.06, 0.52, 0.19, -0.08, 0.2, -0.14, 0.4, 0.4, 0.4);
    for (const sx of [-1, 1]) {
      add('torso', 'trim', boxG(0.036, 0.34, 0.022, 0.008), sx * 0.115, 0.36, 0.172, -0.07, sx * -0.24, sx * 0.1);
      add('torso', 'gem', octaG(), sx * 0.235, 0.5, 0.085, 0, 0, 0, 0.024, 0.034, 0.02);
      add('torso', 'glow', octaG(), sx * 0.19, 0.63, -0.02, 0, 0, 0, 0.024, 0.032, 0.024);
      add('torso', 'trim', boxG(0.16, 0.028, 0.022, 0.008), sx * 0.085, 0.6, 0.186, -0.1, 0, sx * -0.5);
    }
  } else if (st === 'cinderguard') {
    for (const sx of [-1, 1]) {
      add('torso', 'trim', boxG(0.044, 0.4, 0.024, 0.01), sx * 0.125, 0.4, 0.178, -0.08, sx * -0.22, sx * 0.09);
      add('torso', 'trim', boxG(0.2, 0.036, 0.026, 0.01), sx * 0.09, 0.59, 0.19, -0.1, 0, sx * -0.55);
      add('torso', 'trim', boxG(0.17, 0.032, 0.026, 0.01), sx * 0.088, 0.29, 0.166, -0.06, 0, sx * 0.42);
      add('torso', 'gem', octaG(), sx * 0.235, 0.5, 0.09, 0, 0, 0, 0.028, 0.04, 0.022);
      add('torso', 'glow', flatGeo(FLAME), sx * 0.16, 0.33, 0.17, -0.12, sx * 0.55, sx * 0.3, 0.46, 0.46, 0.46);
      add('torso', 'trim', torusG(0.19, 0.02, 18, 6), sx * 0.225, 0.64, 0, Math.PI / 2, 0, sx * 0.42, 1, 1, 0.9);
    }
    add('torso', 'trim', torusG(0.08, 0.02, 18, 6), 0, 0.48, 0.196, 0.08, 0, 0, 1, 1.1, 0.62);
    add('torso', 'gem', octaG(), 0, 0.48, 0.212, 0, 0, 0, 0.048, 0.064, 0.022);
    add('torso', 'glow', flatGeo(FLAME), -0.05, 0.52, 0.19, -0.08, -0.2, 0.12, 0.44, 0.44, 0.44);
    add('torso', 'glow', flatGeo(FLAME), 0.05, 0.52, 0.19, -0.08, 0.2, -0.12, 0.44, 0.44, 0.44);
  } else {
    // Ashen Veil: bone-white breastplate, black trim bands and orange flames across the chest.
    for (const sx of [-1, 1]) {
      add('torso', 'trim', boxG(0.05, 0.4, 0.026, 0.01), sx * 0.13, 0.4, 0.178, -0.08, sx * -0.22, sx * 0.09);
      add('torso', 'trim', boxG(0.2, 0.04, 0.028, 0.01), sx * 0.09, 0.595, 0.19, -0.1, 0, sx * -0.55);
      add('torso', 'trim', boxG(0.17, 0.034, 0.026, 0.01), sx * 0.088, 0.275, 0.166, -0.06, 0, sx * 0.42);
      add('torso', 'gem', octaG(), sx * 0.235, 0.5, 0.09, 0, 0, 0, 0.03, 0.042, 0.024);
      add('torso', 'trim', torusG(0.19, 0.022, 18, 6), sx * 0.225, 0.64, 0, Math.PI / 2, 0, sx * 0.42, 1, 1, 0.9);
      add('torso', 'glow', flatGeo(FLAME), sx * 0.17, 0.36, 0.172, -0.12, sx * 0.6, sx * 0.3, 0.55, 0.55, 0.55);
    }
    add('torso', 'glow', flatGeo(FLAME), -0.07, 0.42, 0.196, -0.08, -0.2, 0.12, 0.62, 0.62, 0.62);
    add('torso', 'glow', flatGeo(FLAME), 0.07, 0.42, 0.196, -0.08, 0.2, -0.12, 0.62, 0.62, 0.62);
    add('torso', 'glow', flatGeo(FLAME), 0, 0.44, 0.204, -0.08, 0, 0, 0.46, 0.46, 0.46);
    add('torso', 'gem', octaG(), 0, 0.47, 0.214, 0, 0, 0, 0.042, 0.056, 0.02);
  }

  // ---- ARMS (arm-local space): cloth/plate sleeve and the set's pauldron
  for (const [part, sx] of [['arm_l', -1], ['arm_r', 1]] as [ArmorPiece, number][]) {
    sleeve(add, part, 'cloth', UPPER_ARM, 14, 8);
    add(part, 'cloth', shoulderBallG(), 0, 0, 0, 0, 0, 0, 0.112, 0.07, 0.112);
    if (st === 'elderbough') {
      add(part, 'metal', sphereG(), sx * 0.015, -0.03, 0, 0, 0, sx * -0.14, 0.146, 0.105, 0.148);
      add(part, 'metal', sphereG(), sx * 0.035, -0.105, 0, 0, 0, sx * -0.22, 0.126, 0.088, 0.134);
      add(part, 'trim', torusG(0.13, 0.02, 18, 6), sx * 0.02, -0.075, 0, Math.PI / 2, 0, sx * -0.16, 1, 1, 0.95);
      add(part, 'trim', torusG(0.06, 0.018, 16, 5), sx * 0.04, -0.03, 0.132, -0.12, sx * 0.25, 0);
      add(part, 'trim', plateGeo([[-0.07, 0.02], [0, 0.07], [0.07, 0.02], [0.05, -0.07], [0, -0.095], [-0.05, -0.07]], 0.024, 0.006), sx * 0.03, -0.035, 0.14, -0.15, 0, 0);
      add(part, 'gem', octaG(), sx * 0.03, -0.03, 0.162, 0, 0, 0, 0.026, 0.034, 0.016);
      addFlame(add, part, sx * 0.09, 0.04, -0.045, sx * 0.55, 1.25, sx * -0.16);
      addFlame(add, part, sx * 0.15, 0.02, -0.075, sx * 1.0, 0.95, sx * -0.34);
      addFlame(add, part, sx * 0.02, 0.05, -0.1, sx * 2.5, 0.9, sx * 0.05);
      add(part, 'glow', octaG(), sx * 0.1, -0.29, 0.06, 0, 0, 0, 0.016, 0.024, 0.014);
    } else if (st === 'drake') {
      add(part, 'metal', sphereG(), sx * 0.012, -0.03, 0, 0, 0, sx * -0.13, 0.14, 0.1, 0.142);
      add(part, 'trim', torusG(0.122, 0.018, 18, 6), sx * 0.015, -0.075, 0, Math.PI / 2, 0, sx * -0.18, 1, 1, 0.95);
      // Swept gold horns either side of the shoulder.
      add(part, 'trim', plateGeo(HORN, 0.03, 0.008), sx * 0.075, -0.02, -0.02, 0, sx * -0.45, sx * -0.62, 0.95, 0.95, 0.95);
      add(part, 'trim', plateGeo(HORN, 0.026, 0.007), sx * 0.02, 0.0, -0.09, 0.25, sx * 0.4, sx * -0.2, 0.7, 0.7, 0.7);
      add(part, 'accent', sphereG(), sx * 0.03, -0.075, 0.01, 0, 0, sx * -0.2, 0.13, 0.062, 0.125);
      add(part, 'gem', octaG(), sx * 0.03, -0.025, 0.146, 0, 0, 0, 0.026, 0.036, 0.016);
      addFlame(add, part, sx * 0.07, 0.06, -0.06, sx * 0.7, 1.0, sx * -0.18);
      addFlame(add, part, sx * 0.14, 0.03, -0.02, sx * 1.2, 0.72, sx * -0.32);
      addFlame(add, part, sx * 0.02, 0.05, -0.11, sx * 2.6, 0.7, 0);
    } else if (st === 'reaper') {
      add(part, 'metal', sphereG(), sx * 0.015, -0.035, 0, 0, 0, sx * -0.14, 0.15, 0.1, 0.15);
      add(part, 'metal', coneG(0.05, 0.24, 6), sx * 0.07, 0.06, -0.04, 0.1, 0, sx * -0.5);
      add(part, 'metal', coneG(0.04, 0.19, 6), sx * 0.02, 0.07, -0.09, -0.2, 0, sx * -0.12);
      add(part, 'trim', torusG(0.132, 0.018, 18, 6), sx * 0.02, -0.08, 0, Math.PI / 2, 0, sx * -0.18, 1, 1, 0.95);
      add(part, 'gem', octaG(), sx * 0.04, -0.02, 0.142, 0, 0, 0, 0.03, 0.04, 0.018);
      add(part, 'glow', octaG(), sx * 0.12, -0.26, 0.06, 0, 0, 0, 0.018, 0.026, 0.016);
      addFlame(add, part, sx * 0.07, 0.04, -0.05, sx * 0.55, 1.35, sx * -0.18);
      addFlame(add, part, sx * 0.14, 0.0, -0.07, sx * 1.05, 1.05, sx * -0.38);
      addFlame(add, part, sx * 0.02, 0.05, -0.11, sx * 2.5, 1.0, 0);
    } else if (st === 'seraph') {
      add(part, 'metal', sphereG(), sx * 0.012, -0.03, 0, 0, 0, sx * -0.13, 0.14, 0.1, 0.14);
      add(part, 'trim', torusG(0.12, 0.018, 18, 6), sx * 0.015, -0.075, 0, Math.PI / 2, 0, sx * -0.18, 1, 1, 0.95);
      // Tall angel-wing feathers rising from each pauldron (gold rib spine on each).
      for (let i = 0; i < 4; i++) {
        const sc = 1.2 - i * 0.07;
        add(part, 'accent', flatGeo(FEATHER), sx * (0.045 + i * 0.032), 0.01 + i * 0.01, -0.035 - i * 0.012, 0.05, sx * (0.28 + i * 0.16), sx * (-0.32 - i * 0.3), sc, sc, sc);
        add(part, 'trim', boxG(0.014, 0.17 * sc, 0.02, 0.006), sx * (0.06 + i * 0.032 + i * 0.05 * sc), 0.06 + i * 0.056, -0.033 - i * 0.012, 0.05, sx * (0.28 + i * 0.16), sx * (-0.32 - i * 0.3));
      }
      add(part, 'accent', sphereG(), sx * 0.02, -0.07, 0.015, 0, 0, sx * -0.2, 0.12, 0.045, 0.115);
      add(part, 'trim', plateGeo([[-0.06, 0.02], [0, 0.065], [0.06, 0.02], [0.045, -0.065], [0, -0.09], [-0.045, -0.065]], 0.022, 0.006), sx * 0.03, -0.035, 0.136, -0.15, 0, 0);
      add(part, 'gem', octaG(), sx * 0.03, -0.03, 0.156, 0, 0, 0, 0.026, 0.034, 0.016);
    } else if (st === 'bastion') {
      // Huge round pauldron with a gold rune disc facing outward.
      add(part, 'metal', sphereG(), sx * 0.03, -0.035, 0, 0, 0, sx * -0.14, 0.16, 0.125, 0.16);
      add(part, 'accent', sphereG(), sx * 0.06, -0.04, 0.0, 0, 0, sx * -0.2, 0.125, 0.09, 0.14);
      add(part, 'trim', torusG(0.095, 0.022, 20, 6), sx * 0.172, -0.035, 0.0, 0, Math.PI / 2, 0);
      add(part, 'trim', torusG(0.05, 0.016, 16, 5), sx * 0.184, -0.035, 0.0, 0, Math.PI / 2, 0);
      add(part, 'gem', octaG(), sx * 0.192, -0.035, 0.0, 0, 0, sx * 0.2, 0.026, 0.05, 0.05);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        add(part, 'trim', boxG(0.06, 0.02, 0.02, 0.006), sx * 0.186, -0.035 + Math.sin(a) * 0.07, Math.cos(a) * 0.07, 0, 0, 0, 1, 1, 1);
      }
      add(part, 'trim', torusG(0.135, 0.02, 18, 6), sx * 0.02, -0.105, 0, Math.PI / 2, 0, sx * -0.12, 1, 1, 0.95);
      add(part, 'glow', octaG(), sx * 0.1, -0.32, 0.06, 0, 0, 0, 0.016, 0.024, 0.014);
    } else if (st === 'crownwarden') {
      add(part, 'metal', sphereG(), sx * 0.02, -0.03, 0, 0, 0, sx * -0.13, 0.15, 0.108, 0.148);
      add(part, 'metal', sphereG(), sx * 0.04, -0.105, 0.0, 0, 0, sx * -0.22, 0.13, 0.09, 0.138);
      add(part, 'trim', torusG(0.13, 0.02, 18, 6), sx * 0.02, -0.078, 0, Math.PI / 2, 0, sx * -0.16, 1, 1, 0.95);
      add(part, 'trim', plateGeo(HORN, 0.03, 0.008), sx * 0.085, -0.02, -0.02, 0, sx * -0.45, sx * -0.55, 1.0, 1.0, 1.0);
      add(part, 'trim', coneG(0.03, 0.2, 6), sx * 0.04, 0.09, -0.04, 0.1, 0, sx * -0.25);
      add(part, 'gem', octaG(), sx * 0.03, -0.025, 0.15, 0, 0, 0, 0.028, 0.038, 0.018);
      addFlame(add, part, sx * 0.13, 0.04, -0.06, sx * 0.95, 0.82, sx * -0.3);
      addFlame(add, part, sx * 0.02, 0.05, -0.1, sx * 2.6, 0.72, 0);
      add(part, 'glow', octaG(), sx * 0.11, -0.29, 0.055, 0, 0, 0, 0.016, 0.024, 0.014);
    } else if (st === 'nightabbot') {
      add(part, 'metal', sphereG(), sx * 0.012, -0.03, 0, 0, 0, sx * -0.13, 0.135, 0.095, 0.138);
      add(part, 'trim', torusG(0.122, 0.018, 18, 6), sx * 0.015, -0.078, 0, Math.PI / 2, 0, sx * -0.18, 1, 1, 0.95);
      add(part, 'accent', sphereG(), sx * 0.02, -0.045, 0.0, 0, 0, sx * -0.18, 0.135, 0.07, 0.135);
      add(part, 'gem', octaG(), sx * 0.04, -0.03, 0.132, 0, 0, 0, 0.024, 0.032, 0.016);
      add(part, 'trim', coneG(0.024, 0.15, 6), sx * 0.065, 0.075, -0.03, 0.1, 0, sx * -0.32);
      addFlame(add, part, sx * 0.11, 0.05, -0.05, sx * 0.8, 0.78, sx * -0.24);
      add(part, 'glow', octaG(), sx * 0.1, -0.3, 0.06, 0, 0, 0, 0.016, 0.024, 0.014);
    } else if (st === 'vanguard') {
      add(part, 'metal', sphereG(), sx * 0.012, -0.03, 0, 0, 0, sx * -0.14, 0.125, 0.088, 0.13);
      add(part, 'trim', torusG(0.112, 0.016, 18, 6), sx * 0.015, -0.07, 0, Math.PI / 2, 0, sx * -0.18, 1, 1, 0.95);
      // Two sharp gold blades sweeping up from the shoulder.
      add(part, 'trim', plateGeo(HORN, 0.024, 0.006), sx * 0.08, -0.025, -0.02, 0, sx * -0.45, sx * -0.55, 0.82, 0.82, 0.82);
      add(part, 'trim', plateGeo(HORN, 0.022, 0.006), sx * 0.02, -0.01, -0.08, 0.2, sx * 0.4, sx * -0.18, 0.62, 0.62, 0.62);
      add(part, 'trim', boxG(0.03, 0.2, 0.02, 0.006), sx * 0.085, -0.16, 0.06, -0.05, sx * 0.6, sx * 0.12);
      add(part, 'gem', octaG(), sx * 0.03, -0.025, 0.134, 0, 0, 0, 0.022, 0.03, 0.014);
      addFlame(add, part, sx * 0.11, 0.05, -0.06, sx * 0.85, 0.62, sx * -0.25);
    } else if (st === 'wyrm') {
      // Brown leather cap with tall bright blue crystal shoulder spikes.
      add(part, 'cloth', sphereG(), sx * 0.012, -0.03, 0, 0, 0, sx * -0.14, 0.14, 0.095, 0.14);
      const spikes: [number, number, number, number, number, number][] = [
        [0.04, 0.02, -0.02, 0.3, 0.05, -0.24], [0.09, 0.02, 0.01, 0.24, 0.042, -0.58], [0.0, 0.04, 0.02, 0.22, 0.038, -0.05],
        [-0.03, 0.02, -0.05, 0.17, 0.032, 0.24], [0.06, 0.035, -0.07, 0.2, 0.036, -0.4]
      ];
      for (const [ox, oy, oz, h, r, rz] of spikes) add(part, 'metal', coneG(r, h, 6), sx * ox, oy + h * 0.3, oz, 0.1, 0, sx * rz);
      add(part, 'trim', torusG(0.12, 0.018, 18, 6), sx * 0.015, -0.075, 0, Math.PI / 2, 0, sx * -0.18, 1, 1, 0.95);
      add(part, 'gem', octaG(), sx * 0.04, -0.02, 0.136, 0, 0, 0, 0.026, 0.036, 0.016);
      add(part, 'glow', octaG(), sx * 0.09, 0.12, 0.0, 0, 0, 0, 0.022, 0.05, 0.022);
      add(part, 'glow', octaG(), sx * 0.1, -0.29, 0.06, 0, 0, 0, 0.016, 0.024, 0.014);
    } else if (st === 'oracle') {
      // Round crystal orbs resting on a bronze cup on each shoulder.
      add(part, 'cloth', sphereG(), sx * 0.012, -0.03, 0, 0, 0, sx * -0.14, 0.135, 0.09, 0.135);
      add(part, 'trim', sphereG(), sx * 0.085, -0.09, 0.0, 0, 0, sx * -0.3, 0.085, 0.045, 0.085);
      add(part, 'metal', sphereG(), sx * 0.09, -0.01, 0.0, 0, 0, 0, 0.1, 0.1, 0.1);
      add(part, 'glow', octaG(), sx * 0.145, -0.01, 0.0, 0, 0, 0, 0.026, 0.06, 0.06);
      add(part, 'glow', octaG(), sx * 0.09, -0.01, 0.085, 0, 0, 0, 0.04, 0.04, 0.022);
      add(part, 'trim', torusG(0.085, 0.016, 16, 5), sx * 0.09, -0.062, 0.0, Math.PI / 2, 0, 0, 1, 1, 1);
      add(part, 'trim', torusG(0.12, 0.016, 18, 5), sx * 0.015, -0.1, 0, Math.PI / 2, 0, sx * -0.15, 1, 1, 0.95);
      add(part, 'glow', octaG(), sx * 0.1, -0.3, 0.06, 0, 0, 0, 0.016, 0.024, 0.014);
    } else if (st === 'frostwing') {
      add(part, 'metal', sphereG(), sx * 0.015, -0.035, 0, 0, 0, sx * -0.14, 0.14, 0.095, 0.14);
      add(part, 'trim', torusG(0.122, 0.018, 18, 6), sx * 0.02, -0.08, 0, Math.PI / 2, 0, sx * -0.18, 1, 1, 0.95);
      add(part, 'metal', coneG(0.036, 0.17, 6), sx * 0.07, 0.05, -0.05, 0.1, 0, sx * -0.45);
      // Bright blue crystal wing fan: big on the right shoulder, smaller on the left.
      const n = sx > 0 ? 5 : 2;
      for (let i = 0; i < n; i++) {
        const sc = (sx > 0 ? 1.32 : 0.8) - i * 0.12;
        add(part, 'glow', flatGeo(SHARD), sx * (0.05 + i * 0.03), 0.0 + i * 0.008, -0.05 - i * 0.014, 0.05, sx * (0.28 + i * 0.16), sx * (-0.2 - i * 0.3), sc, sc, sc);
      }
      add(part, 'gem', octaG(), sx * 0.035, -0.025, 0.142, 0, 0, 0, 0.028, 0.038, 0.018);
      add(part, 'glow', octaG(), sx * 0.11, -0.31, 0.06, 0, 0, 0, 0.016, 0.024, 0.014);
    } else if (st === 'cinderfang') {
      add(part, 'metal', sphereG(), sx * 0.012, -0.035, 0, 0, 0, sx * -0.14, 0.125, 0.085, 0.13);
      add(part, 'metal', coneG(0.036, 0.2, 6), sx * 0.075, 0.05, -0.03, 0.1, 0, sx * -0.5);
      add(part, 'metal', coneG(0.03, 0.16, 6), sx * 0.025, 0.06, -0.085, -0.15, 0, sx * -0.1);
      add(part, 'trim', torusG(0.11, 0.016, 18, 6), sx * 0.015, -0.075, 0, Math.PI / 2, 0, sx * -0.18, 1, 1, 0.95);
      addFlame(add, part, sx * 0.06, 0.05, -0.04, sx * 0.5, 1.3, sx * -0.18);
      addFlame(add, part, sx * 0.13, 0.02, -0.06, sx * 1.0, 1.1, sx * -0.4);
      addFlame(add, part, sx * 0.02, 0.05, -0.1, sx * 2.5, 1.0, 0);
      addFlame(add, part, sx * 0.16, -0.02, 0.0, sx * 1.5, 0.8, sx * -0.6);
      add(part, 'gem', octaG(), sx * 0.04, -0.02, 0.126, 0, 0, 0, 0.026, 0.036, 0.016);
    } else if (st === 'pyrechaplain') {
      add(part, 'cloth', sphereG(), sx * 0.012, -0.03, 0, 0, 0, sx * -0.14, 0.135, 0.09, 0.135);
      add(part, 'trim', torusG(0.12, 0.016, 18, 6), sx * 0.015, -0.075, 0, Math.PI / 2, 0, sx * -0.18, 1, 1, 0.95);
      // Hanging wide sleeve drape.
      add(part, 'cloth', flatGeo([[-0.075, 0.02], [0.075, 0.02], [0.095, -0.24], [0.03, -0.34], [-0.03, -0.34], [-0.095, -0.24]]), sx * 0.11, -0.08, 0.02, 0, sx * 1.32, 0, 1, 1, 1);
      add(part, 'trim', boxG(0.2, 0.022, 0.014, 0.005), sx * 0.11, -0.405, 0.02, 0, sx * 1.32, 0);
      add(part, 'gem', octaG(), sx * 0.04, -0.02, 0.13, 0, 0, 0, 0.024, 0.034, 0.016);
      addFlame(add, part, sx * 0.07, 0.05, -0.045, sx * 0.55, 1.2, sx * -0.18);
      addFlame(add, part, sx * 0.14, 0.02, -0.06, sx * 1.05, 0.92, sx * -0.38);
      addFlame(add, part, sx * 0.01, 0.05, -0.1, sx * 2.5, 0.85, 0);
    } else if (st === 'cinderguard') {
      add(part, 'metal', sphereG(), sx * 0.015, -0.035, 0, 0, 0, sx * -0.14, 0.145, 0.1, 0.145);
      add(part, 'trim', torusG(0.128, 0.02, 18, 6), sx * 0.02, -0.08, 0, Math.PI / 2, 0, sx * -0.18, 1, 1, 0.95);
      add(part, 'trim', plateGeo(HORN, 0.028, 0.008), sx * 0.085, -0.02, -0.02, 0, sx * -0.45, sx * -0.5, 0.95, 0.95, 0.95);
      add(part, 'gem', octaG(), sx * 0.035, -0.025, 0.148, 0, 0, 0, 0.028, 0.038, 0.018);
      addFlame(add, part, sx * 0.06, 0.05, -0.04, sx * 0.45, 1.5, sx * -0.16);
      addFlame(add, part, sx * 0.13, 0.03, -0.05, sx * 0.95, 1.25, sx * -0.36);
      addFlame(add, part, sx * 0.01, 0.05, -0.1, sx * 2.5, 1.1, 0);
      add(part, 'glow', octaG(), sx * 0.11, -0.3, 0.055, 0, 0, 0, 0.016, 0.024, 0.014);
    } else {
      // Ashen Veil: black spiked pauldron with tall orange flames.
      add(part, 'cloth', sphereG(), sx * 0.015, -0.035, 0, 0, 0, sx * -0.14, 0.145, 0.098, 0.145);
      add(part, 'trim', torusG(0.125, 0.02, 18, 6), sx * 0.02, -0.08, 0, Math.PI / 2, 0, sx * -0.18, 1, 1, 0.95);
      add(part, 'metal', coneG(0.04, 0.21, 6), sx * 0.08, 0.05, -0.03, 0.1, 0, sx * -0.5);
      add(part, 'metal', coneG(0.032, 0.17, 6), sx * 0.025, 0.06, -0.085, -0.15, 0, sx * -0.1);
      add(part, 'gem', octaG(), sx * 0.035, -0.025, 0.148, 0, 0, 0, 0.028, 0.038, 0.018);
      addFlame(add, part, sx * 0.06, 0.05, -0.045, sx * 0.5, 1.35, sx * -0.16);
      addFlame(add, part, sx * 0.13, 0.02, -0.06, sx * 1.0, 1.1, sx * -0.38);
      addFlame(add, part, sx * 0.01, 0.05, -0.1, sx * 2.5, 1.0, 0);
      add(part, 'glow', flatGeo(FLAME), sx * 0.15, -0.02, 0.0, 0, sx * 1.5, sx * -0.62, 0.75, 0.75, 0.75);
    }
  }

  // ---- FOREARMS (fore-local space; armor sits on the rig's forward-shifted forearm centreline)
  for (const [part, sx] of [['fore_l', -1], ['fore_r', 1]] as [ArmorPiece, number][]) {
    const fadd = (key: ArmorMatKey | 'gem', geo: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx3 = 1, sy3 = sx3, sz3 = sx3): void =>
      add(part, key, geo, x, y, z + 0.01, rx, ry, rz, sx3, sy3, sz3);
    const baseKey: ArmorMatKey = st === 'drake' ? 'cloth' : foreKey;
    add(part, baseKey, loftY(FOREARM, 12, 6));
    const band = (y: number, r: number, t = 0.014): void => { fadd('trim', torusG(r, t, 14, 5), 0, y, 0.004, Math.PI / 2, 0, 0, 1, 1, 0.95); };
    if (st === 'elderbough' || st === 'crownwarden' || st === 'seraph' || st === 'bastion' || st === 'vanguard' || st === 'reaper' || st === 'cinderguard' || st === 'ashenveil' || st === 'frostwing' || st === 'cinderfang') {
      // Plate vambrace over the base with trim bands and a gem on the outer side.
      const pile = st === 'bastion' ? 0.012 : 0.006;
      fadd('metal', loftY([[-0.37, 0.056 + pile, 0.06 + pile, 0.054 + pile], [-0.32, 0.064 + pile, 0.07 + pile, 0.062 + pile], [-0.2, 0.077 + pile, 0.086 + pile, 0.074 + pile], [-0.06, 0.084 + pile, 0.092 + pile, 0.082 + pile], [-0.01, 0.08 + pile, 0.086 + pile, 0.078 + pile]], 14, 6));
      band(-0.035, 0.07 + pile); band(-0.33, 0.062 + pile, 0.012);
      fadd('trim', plateGeo([[-0.04, 0.02], [0.04, 0.02], [0.03, -0.26], [0, -0.32], [-0.03, -0.26]], 0.02, 0.004), sx * 0.05, -0.16, 0.055, 0, sx * 0.9, 0);
      fadd('gem', octaG(), sx * 0.058, -0.17, 0.086, 0, 0, 0, 0.024, 0.032, 0.014);
      if (st === 'cinderfang' || st === 'cinderguard' || st === 'ashenveil') fadd('glow', flatGeo(FLAME), sx * 0.07, -0.3, 0.02, 0, sx * 0.95, 0, 0.5, 0.5, 0.5);
      if (st === 'frostwing') { fadd('glow', flatGeo(SHARD), sx * 0.075, -0.12, 0.02, 0, sx * 0.9, sx * 0.5, 0.62, 0.62, 0.62); fadd('glow', flatGeo(SHARD), sx * 0.07, -0.26, 0.02, 0, sx * 0.9, sx * 0.6, 0.5, 0.5, 0.5); }
      if (st === 'reaper') { band(-0.19, 0.074, 0.012); fadd('glow', flatGeo(FLAME), sx * 0.078, -0.28, 0.02, 0, sx * 0.9, 0, 0.44, 0.44, 0.44); }
      if (st === 'seraph') fadd('accent', flatGeo(FEATHER), sx * 0.08, -0.06, 0.0, 0.1, sx * 0.9, sx * 0.35, 0.5, 0.5, 0.5);
    } else if (st === 'drake') {
      // White plate bracer with gold bands, red scale cuff and a white fur wrist.
      fadd('metal', loftY([[-0.34, 0.062, 0.068, 0.06], [-0.28, 0.07, 0.076, 0.068], [-0.18, 0.08, 0.088, 0.078], [-0.06, 0.086, 0.094, 0.084], [-0.01, 0.082, 0.088, 0.08]], 14, 6));
      band(-0.035, 0.072); band(-0.31, 0.064, 0.012);
      fadd('accent', torusG(0.07, 0.028, 14, 6), 0, -0.352, 0.008, Math.PI / 2, 0, 0, 1, 1, 0.95);
      fadd('trim', boxG(0.03, 0.24, 0.018, 0.006), sx * 0.062, -0.16, 0.045, 0, sx * 0.95, 0);
      fadd('gem', octaG(), sx * 0.072, -0.16, 0.058, 0, 0, 0, 0.022, 0.03, 0.014);
      fadd('glow', flatGeo(FLAME), sx * 0.08, -0.27, 0.02, 0, sx * 0.9, 0, 0.5, 0.5, 0.5);
    } else if (st === 'nightabbot' || st === 'pyrechaplain') {
      // Cloth cuff with trim bands; Nightabbot adds a white fur cuff and a gold bracer.
      fadd('trim', torusG(0.066, 0.016, 14, 5), 0, -0.345, 0.006, Math.PI / 2, 0, 0, 1, 1, 0.95);
      fadd('trim', torusG(0.074, 0.014, 16, 5), 0, -0.045, 0.004, Math.PI / 2, 0, 0, 1, 1, 0.95);
      if (st === 'nightabbot') {
        fadd('trim', loftY([[-0.37, 0.058, 0.062, 0.056], [-0.32, 0.066, 0.072, 0.062], [-0.2, 0.08, 0.088, 0.076], [-0.06, 0.086, 0.094, 0.084], [-0.01, 0.082, 0.088, 0.08]], 14, 6));
        fadd('accent', torusG(0.074, 0.026, 14, 6), 0, -0.35, 0.006, Math.PI / 2, 0, 0, 1, 1, 0.95);
        fadd('gem', octaG(), sx * 0.078, -0.17, 0.03, 0, 0, 0, 0.022, 0.03, 0.014);
      } else {
        fadd('trim', loftY([[-0.36, 0.06, 0.064, 0.058], [-0.26, 0.076, 0.08, 0.072], [-0.14, 0.094, 0.098, 0.09]], 14, 4));
        fadd('gem', octaG(), sx * 0.075, -0.17, 0.05, 0, 0, 0, 0.022, 0.03, 0.014);
        fadd('glow', flatGeo(FLAME), sx * 0.082, -0.3, 0.02, 0, sx * 0.9, 0, 0.42, 0.42, 0.42);
      }
    } else if (st === 'wyrm') {
      // Brown bracer with bronze bands and blue crystal shards along the outer forearm.
      fadd('trim', loftY([[-0.37, 0.06, 0.064, 0.058], [-0.32, 0.068, 0.074, 0.064], [-0.24, 0.082, 0.088, 0.076]], 14, 3));
      band(-0.035, 0.07); band(-0.235, 0.072, 0.012);
      for (const [oy, r, h, rz] of [[-0.08, 0.03, 0.15, -0.42], [-0.18, 0.026, 0.12, -0.5], [-0.28, 0.022, 0.1, -0.55]] as [number, number, number, number][]) fadd('metal', coneG(r, h, 6), sx * 0.072, oy, 0.02, 0, 0, sx * rz);
      fadd('gem', octaG(), sx * 0.076, -0.16, 0.04, 0, 0, 0, 0.024, 0.034, 0.016);
      fadd('glow', octaG(), sx * 0.074, -0.08, 0.0, 0, 0, 0, 0.016, 0.05, 0.016);
    } else {
      // Oracle: pale wrap with bronze cords and blue crystal shards.
      band(-0.045, 0.074, 0.012); band(-0.15, 0.08, 0.012); band(-0.26, 0.07, 0.012); band(-0.35, 0.064, 0.012);
      fadd('metal', coneG(0.028, 0.13, 6), sx * 0.07, -0.1, 0.02, 0, 0, sx * -0.42);
      fadd('metal', coneG(0.022, 0.1, 6), sx * 0.066, -0.24, 0.02, 0, 0, sx * -0.52);
      fadd('gem', octaG(), sx * 0.072, -0.16, 0.045, 0, 0, 0, 0.024, 0.034, 0.016);
      fadd('glow', octaG(), sx * 0.072, -0.1, 0.0, 0, 0, 0, 0.014, 0.04, 0.014);
    }
  }

  // ---- LEGS (leg-local space)
  for (const [part, sx] of [['leg_l', -1], ['leg_r', 1]] as [ArmorPiece, number][]) {
    sleeve(add, part, thighKey, THIGH, 14, 8);
    if (st === 'reaper' || st === 'cinderfang' || st === 'vanguard' || st === 'cinderguard' || st === 'ashenveil' || st === 'bastion' || st === 'seraph' || st === 'crownwarden' || st === 'elderbough' || st === 'frostwing') {
      // Plate cuisse over the leg with trim edge bars.
      add(part, 'metal', loftY([[-0.42, 0.082, 0.09, 0.08], [-0.34, 0.094, 0.1, 0.088], [-0.2, 0.112, 0.115, 0.1], [-0.06, 0.112, 0.11, 0.1], [0.02, 0.094, 0.098, 0.086]], 14, 6, -0.85, 1.7));
      add(part, 'trim', plateGeo([[-0.05, 0.02], [0.05, 0.02], [0.045, -0.3], [0, -0.4], [-0.045, -0.3]], 0.022, 0.005), sx * 0.115, -0.06, 0.03, 0, sx * 0.2, 0);
      add(part, 'gem', octaG(), sx * 0.135, -0.24, 0.05, 0, 0, 0, 0.022, 0.032, 0.014);
      if (st === 'cinderfang' || st === 'cinderguard' || st === 'ashenveil') add(part, 'glow', flatGeo(FLAME), sx * 0.13, -0.3, 0.05, 0, sx * 0.85, sx * 0.3, 0.55, 0.55, 0.55);
      if (st === 'frostwing') add(part, 'glow', flatGeo(SHARD), sx * 0.13, -0.26, 0.03, 0, sx * 0.9, sx * 0.55, 0.8, 0.8, 0.8);
      if (st === 'reaper') add(part, 'glow', flatGeo(FLAME), sx * 0.125, -0.28, 0.04, 0, sx * 0.9, sx * 0.2, 0.46, 0.46, 0.46);
    } else if (st === 'wyrm' || st === 'oracle') {
      add(part, 'metal', coneG(0.036, 0.2, 6), sx * 0.095, -0.2, 0.06, 0.2, 0, sx * -0.72);
      add(part, 'metal', coneG(0.03, 0.16, 6), sx * 0.08, -0.33, 0.02, 0.1, 0, sx * -0.9);
      add(part, 'glow', octaG(), sx * 0.1, -0.18, 0.06, 0, 0, 0, 0.02, 0.03, 0.016);
      if (st === 'wyrm') { add(part, 'trim', torusG(0.1, 0.014, 14, 5), 0, -0.3, 0.004, Math.PI / 2, 0, 0, 1, 1, 0.98); add(part, 'gem', octaG(), sx * 0.12, -0.1, 0.06, 0, 0, 0, 0.02, 0.028, 0.014); }
      else add(part, 'trim', boxG(0.28, 0.024, 0.016, 0.006), 0, -0.15, 0.085, 0, 0, sx * 0.5);
    } else if (st === 'drake') {
      // Red scale thigh with a white-gold plate on the front and white fur at the knee.
      add(part, 'metal', loftY([[-0.36, 0.09, 0.1, 0.086], [-0.26, 0.104, 0.112, 0.096], [-0.12, 0.112, 0.114, 0.1], [0.0, 0.1, 0.1, 0.092]], 14, 5, -0.8, 1.6));
      add(part, 'trim', boxG(0.035, 0.3, 0.022, 0.008), sx * 0.105, -0.15, 0.075, -0.04, sx * 0.4, 0);
      add(part, 'gem', octaG(), sx * 0.12, -0.2, 0.07, 0, 0, 0, 0.022, 0.03, 0.014);
      add(part, 'accent', sphereG(), sx * 0.02, -0.42, 0.03, 0, 0, 0, 0.095, 0.055, 0.095);
    } else {
      // Robe legs (nightabbot, pyrechaplain): trim bands round the thigh.
      for (const y of [-0.16, -0.32]) add(part, 'trim', torusG(0.092, 0.012, 14, 5), 0, y, 0.004, Math.PI / 2, 0, 0, 1, 1, 0.98);
      add(part, 'gem', octaG(), sx * 0.095, -0.24, 0.055, 0, 0, 0, 0.016, 0.024, 0.012);
    }
  }

  // ---- SHINS + BOOTS (shin-local space; boot sole flat at ARMOR_SOLE_Y)
  for (const [part, sx] of [['shin_l', -1], ['shin_r', 1]] as [ArmorPiece, number][]) {
    sleeve(add, part, greaveKey, SHIN, 14, 8);
    bootParts(add, part, bootKey);
    add(part, 'cloth', loftY([[-0.42, 0.066, 0.07, 0.066, 0, 0.008], [-0.4, 0.073, 0.078, 0.074, 0, 0.008], [-0.375, 0.07, 0.073, 0.07, 0, 0.006]], 12, 2));
    add(part, 'trim', torusG(0.068, 0.011, 14, 4), 0, -0.4, 0.008, Math.PI / 2, 0, 0, 1, 1, 1.05);
    if (st === 'elderbough') {
      // Bronze knee guards with green gems and clawed green-white feet.
      add(part, 'metal', sphereG(), 0, 0.045, 0.055, 0.3, 0, 0, 0.082, 0.082, 0.07);
      add(part, 'trim', plateGeo([[-0.075, 0.04], [0, 0.1], [0.075, 0.04], [0.06, -0.04], [0, -0.1], [-0.06, -0.04]], 0.024, 0.006), 0, 0.04, 0.105, 0.22, 0, 0);
      add(part, 'gem', octaG(), 0, 0.05, 0.128, 0, 0, 0, 0.026, 0.038, 0.016);
      add(part, 'trim', boxG(0.026, 0.24, 0.02, 0.008), sx * 0.062, -0.16, 0.085, -0.05, sx * 0.5, 0);
      add(part, 'trim', torusG(0.072, 0.013, 14, 5), 0, -0.12, 0.006, Math.PI / 2, 0, 0, 1, 1, 1);
      add(part, 'trim', torusG(0.07, 0.013, 14, 5), 0, -0.3, 0.004, Math.PI / 2, 0, 0, 1, 1, 1.05);
      for (const [cx, cz] of [[-0.05, 0.3], [0, 0.315], [0.05, 0.3]] as [number, number][]) add(part, 'accent', coneG(0.024, 0.11, 5), cx, -0.562, cz, 1.42, 0, 0);
      add(part, 'glow', octaG(), 0, -0.1, 0.088, 0, 0, 0, 0.018, 0.03, 0.014);
    } else if (st === 'drake') {
      // White fur boots and knee puffs, gold-trimmed white greaves, white flame wisps on the shins.
      add(part, 'accent', sphereG(), 0, 0.01, 0.045, 0.25, 0, 0, 0.098, 0.085, 0.085);
      add(part, 'metal', sphereG(), 0, 0.04, 0.06, 0.3, 0, 0, 0.075, 0.07, 0.062);
      add(part, 'trim', plateGeo([[-0.05, 0.03], [0.05, 0.03], [0.055, -0.26], [0, -0.33], [-0.055, -0.26]], 0.024, 0.005), 0, 0.02, 0.1, -0.04, 0, 0);
      add(part, 'trim', torusG(0.074, 0.014, 14, 5), 0, -0.05, 0.008, Math.PI / 2, 0, 0, 1, 1, 1);
      add(part, 'gem', octaG(), 0, -0.02, 0.132, 0, 0, 0, 0.026, 0.036, 0.016);
      add(part, 'accent', torusG(0.078, 0.026, 14, 6), 0, -0.385, 0.008, Math.PI / 2, 0, 0, 1, 1, 1.05);
      add(part, 'glow', flatGeo(FLAME), sx * 0.02, -0.22, 0.035, 0, sx * 0.9, 0, 0.6, 0.6, 0.6);
      add(part, 'glow', flatGeo(FLAME), -sx * 0.05, -0.1, 0.0, 0, -sx * 0.6, 0, 0.5, 0.5, 0.5);
    } else if (st === 'reaper') {
      add(part, 'metal', sphereG(), 0, 0.045, 0.055, 0.3, 0, 0, 0.082, 0.085, 0.07);
      add(part, 'metal', coneG(0.034, 0.17, 6), 0, 0.11, 0.085, 0.32, 0, 0);
      add(part, 'trim', plateGeo([[-0.05, 0.03], [0.05, 0.03], [0.055, -0.26], [0, -0.33], [-0.055, -0.26]], 0.024, 0.005), 0, 0.02, 0.1, -0.04, 0, 0);
      add(part, 'gem', octaG(), 0, 0.04, 0.128, 0, 0, 0, 0.026, 0.04, 0.018);
      add(part, 'trim', torusG(0.073, 0.013, 14, 5), 0, -0.1, 0.006, Math.PI / 2, 0, 0, 1, 1, 1);
      add(part, 'glow', flatGeo(FLAME), sx * 0.02, -0.3, 0.03, 0, sx * 0.9, 0, 0.56, 0.56, 0.56);
      add(part, 'glow', octaG(), 0, -0.2, 0.088, 0, 0, 0, 0.018, 0.03, 0.014);
      add(part, 'glow', octaG(), sx * 0.07, -0.34, 0.03, 0, 0, 0, 0.016, 0.026, 0.014);
    } else if (st === 'seraph' || st === 'crownwarden' || st === 'bastion') {
      add(part, 'metal', sphereG(), 0, 0.04, 0.055, 0.3, 0, 0, 0.084, 0.08, 0.072);
      add(part, 'trim', plateGeo([[-0.075, 0.04], [0, 0.105], [0.075, 0.04], [0.06, -0.04], [0, -0.1], [-0.06, -0.04]], 0.026, 0.006), 0, 0.04, 0.105, 0.22, 0, 0);
      add(part, 'gem', octaG(), 0, 0.05, 0.128, 0, 0, 0, 0.026, 0.038, 0.016);
      add(part, 'trim', plateGeo([[-0.045, 0.02], [0.045, 0.02], [0.05, -0.24], [0, -0.31], [-0.05, -0.24]], 0.024, 0.005), 0, 0.02, 0.1, -0.04, 0, 0);
      add(part, 'trim', torusG(0.073, 0.014, 14, 5), 0, -0.08, 0.006, Math.PI / 2, 0, 0, 1, 1, 1);
      add(part, 'trim', torusG(0.069, 0.012, 14, 5), 0, -0.3, 0.004, Math.PI / 2, 0, 0, 1, 1, 1.05);
      if (st === 'seraph') { add(part, 'accent', flatGeo(FEATHER), sx * 0.06, -0.03, -0.02, 0.1, sx * 0.9, sx * 0.5, 0.6, 0.6, 0.6); }
      if (st === 'bastion') { add(part, 'trim', torusG(0.05, 0.016, 16, 5), 0, -0.18, 0.095, 0, 0, 0); add(part, 'glow', octaG(), 0, -0.18, 0.11, 0, 0, 0, 0.018, 0.024, 0.012); }
      if (st === 'crownwarden') { add(part, 'trim', coneG(0.024, 0.12, 6), sx * 0.065, 0.09, 0.02, 0, 0, sx * -0.65); add(part, 'glow', flatGeo(FLAME), sx * 0.07, -0.25, 0.0, 0, sx * 0.9, 0, 0.4, 0.4, 0.4); }
    } else if (st === 'vanguard') {
      add(part, 'metal', sphereG(), 0, 0.04, 0.05, 0.3, 0, 0, 0.075, 0.07, 0.062);
      add(part, 'trim', coneG(0.024, 0.14, 6), sx * 0.06, 0.09, 0.02, 0, 0, sx * -0.62);
      add(part, 'trim', plateGeo([[-0.04, 0.02], [0.04, 0.02], [0.045, -0.25], [0, -0.32], [-0.045, -0.25]], 0.022, 0.005), 0, 0.02, 0.098, -0.04, 0, 0);
      add(part, 'trim', torusG(0.072, 0.013, 14, 5), 0, -0.08, 0.006, Math.PI / 2, 0, 0, 1, 1, 1);
      add(part, 'trim', torusG(0.068, 0.012, 14, 5), 0, -0.3, 0.004, Math.PI / 2, 0, 0, 1, 1, 1.05);
      add(part, 'gem', octaG(), 0, -0.16, 0.085, 0, 0, 0, 0.02, 0.03, 0.014);
      add(part, 'glow', flatGeo(FLAME), sx * 0.07, -0.24, 0.0, 0, sx * 0.9, 0, 0.4, 0.4, 0.4);
    } else if (st === 'wyrm' || st === 'oracle') {
      add(part, 'metal', sphereG(), 0, 0.045, 0.06, 0.25, 0, 0, 0.082, 0.09, 0.072);
      add(part, 'metal', coneG(0.036, 0.19, 6), 0, 0.115, 0.09, 0.34, 0, 0);
      add(part, 'metal', coneG(0.03, 0.16, 6), sx * 0.07, 0.06, 0.02, 0.1, 0, sx * -0.65);
      add(part, 'metal', coneG(0.028, 0.15, 6), sx * 0.06, -0.2, 0.055, 0.1, 0, sx * -0.6);
      add(part, 'glow', octaG(), 0, 0.045, 0.13, 0, 0, 0, 0.026, 0.04, 0.02);
      add(part, 'trim', torusG(0.07, 0.013, 14, 5), 0, -0.06, 0.008, Math.PI / 2, 0, 0, 1, 1, 1);
      add(part, 'trim', torusG(0.068, 0.012, 14, 5), 0, -0.34, 0.002, Math.PI / 2, 0, 0, 1, 1, 1.05);
      if (st === 'oracle') { add(part, 'trim', torusG(0.08, 0.014, 14, 5), 0, -0.2, 0.004, Math.PI / 2, 0, 0, 1, 1, 1); add(part, 'glow', octaG(), sx * 0.062, -0.2, 0.06, 0, 0, 0, 0.016, 0.04, 0.016); }
    } else if (st === 'frostwing') {
      add(part, 'metal', sphereG(), 0, 0.045, 0.055, 0.3, 0, 0, 0.082, 0.08, 0.07);
      add(part, 'glow', flatGeo(SHARD), -sx * 0.03, 0.06, 0.095, 0.25, sx * 1.3, sx * 0.16, 1.0, 1.0, 1.0);
      add(part, 'glow', flatGeo(SHARD), sx * 0.05, 0.02, 0.08, 0.2, sx * 0.9, sx * -0.25, 0.72, 0.72, 0.72);
      add(part, 'trim', boxG(0.03, 0.24, 0.02, 0.008), sx * 0.06, -0.16, 0.085, -0.05, sx * 0.5, 0);
      add(part, 'trim', torusG(0.073, 0.013, 14, 5), 0, -0.09, 0.006, Math.PI / 2, 0, 0, 1, 1, 1);
      add(part, 'gem', octaG(), 0, -0.16, 0.088, 0, 0, 0, 0.022, 0.034, 0.016);
      add(part, 'glow', octaG(), sx * 0.07, -0.3, 0.03, 0, 0, 0, 0.016, 0.026, 0.014);
    } else if (st === 'cinderfang') {
      add(part, 'metal', sphereG(), 0, 0.045, 0.05, 0.3, 0, 0, 0.078, 0.072, 0.064);
      add(part, 'metal', coneG(0.034, 0.19, 6), 0, 0.115, 0.085, 0.34, 0, 0);
      add(part, 'metal', coneG(0.03, 0.16, 6), sx * 0.07, 0.06, 0.02, 0.1, 0, sx * -0.68);
      add(part, 'trim', torusG(0.072, 0.013, 14, 5), 0, -0.07, 0.006, Math.PI / 2, 0, 0, 1, 1, 1);
      addFlame(add, part, sx * 0.06, -0.03, 0.02, sx * 0.9, 0.72, sx * -0.25);
      addFlame(add, part, sx * 0.05, -0.26, 0.03, sx * 0.9, 0.66, sx * 0.1);
      add(part, 'gem', octaG(), 0, 0.04, 0.122, 0, 0, 0, 0.026, 0.038, 0.018);
      add(part, 'metal', coneG(0.028, 0.12, 5), 0, -0.57, 0.3, 1.35, 0, 0, 1, 1, 1);
    } else if (st === 'pyrechaplain') {
      add(part, 'trim', torusG(0.07, 0.012, 14, 5), 0, -0.045, 0.008, Math.PI / 2, 0, 0, 1, 1, 1);
      add(part, 'trim', torusG(0.066, 0.012, 14, 5), 0, -0.2, 0.006, Math.PI / 2, 0, 0, 1, 1, 1);
      add(part, 'trim', torusG(0.066, 0.012, 14, 5), 0, -0.345, 0.002, Math.PI / 2, 0, 0, 1, 1, 1.05);
      add(part, 'trim', plateGeo([[-0.06, 0.03], [0, 0.085], [0.06, 0.03], [0.048, -0.04], [0, -0.085], [-0.048, -0.04]], 0.02, 0.005), 0, 0.04, 0.1, 0.24, 0, 0);
      add(part, 'gem', octaG(), 0, 0.048, 0.122, 0, 0, 0, 0.024, 0.034, 0.016);
      add(part, 'glow', octaG(), sx * 0.062, -0.12, 0.06, 0, 0, 0, 0.016, 0.026, 0.014);
      add(part, 'trim', boxG(0.14, 0.032, 0.03, 0.008), 0, -0.32, 0.085, -0.05, 0, 0);
    } else {
      // Cinderguard / Ashen Veil: dark greave with a gold-rimmed knee, flame gem and pointed toe cap.
      add(part, 'metal', sphereG(), 0, 0.045, 0.055, 0.3, 0, 0, 0.082, 0.08, 0.07);
      add(part, 'trim', plateGeo([[-0.075, 0.04], [0, 0.105], [0.075, 0.04], [0.06, -0.04], [0, -0.1], [-0.06, -0.04]], 0.026, 0.006), 0, 0.04, 0.105, 0.22, 0, 0);
      add(part, 'gem', octaG(), 0, 0.05, 0.128, 0, 0, 0, 0.026, 0.038, 0.018);
      add(part, 'trim', plateGeo([[-0.045, 0.02], [0.045, 0.02], [0.05, -0.24], [0, -0.31], [-0.05, -0.24]], 0.024, 0.005), 0, 0.02, 0.1, -0.04, 0, 0);
      add(part, 'trim', torusG(0.073, 0.013, 14, 5), 0, -0.09, 0.006, Math.PI / 2, 0, 0, 1, 1, 1);
      add(part, 'trim', torusG(0.069, 0.012, 14, 5), 0, -0.3, 0.004, Math.PI / 2, 0, 0, 1, 1, 1.05);
      add(part, 'glow', flatGeo(FLAME), sx * 0.06, -0.03, 0.02, 0, sx * 0.9, sx * -0.2, 0.62, 0.62, 0.62);
      add(part, 'glow', flatGeo(FLAME), -sx * 0.04, -0.24, 0.03, 0, -sx * 0.8, 0, 0.5, 0.5, 0.5);
      add(part, 'glow', octaG(), 0, -0.17, 0.085, 0, 0, 0, 0.018, 0.03, 0.014);
    }
  }

  // ---- HEAD (head-local space, skull centre y 0.07; open face so the kept face and hair stay visible)
  const cap = (key: ArmorMatKey): void => { add('head', key, new THREE.SphereGeometry(1, 18, 11, Math.PI * 0.8, Math.PI * 1.4, 0, Math.PI * 0.64), 0, 0.1, -0.008, 0.05, 0, 0, 0.166, 0.19, 0.176); };
  const browBand = (y = 0.18, r = 0.146, t = 0.018): void => { add('head', 'trim', torusG(r, t, 20, 6), 0, y, -0.004, Math.PI / 2, 0, 0, 1, 1, 1.02); };
  if (st === 'elderbough') {
    // White-gold antler crown on a bronze brow band, glowing green tips and a long white beard.
    browBand(0.185, 0.135, 0.02);
    add('head', 'trim', coneG(0.036, 0.15, 6), 0, 0.27, 0.02, 0.12, 0, 0);
    add('head', 'gem', octaG(), 0, 0.2, 0.136, 0, 0, 0, 0.03, 0.042, 0.018);
    for (const sx of [-1, 1]) {
      add('head', 'trim', cylG(0.02, 0.03, 0.15, 6), sx * 0.095, 0.24, -0.01, 0, 0, sx * -0.35);
      add('head', 'trim', coneG(0.03, 0.3, 6), sx * 0.14, 0.37, -0.015, 0, 0, sx * -0.3);
      add('head', 'trim', coneG(0.026, 0.25, 6), sx * 0.225, 0.46, 0.0, 0.05, 0, sx * -0.62);
      add('head', 'trim', coneG(0.022, 0.2, 6), sx * 0.075, 0.45, -0.02, -0.1, 0, sx * 0.24);
      add('head', 'trim', coneG(0.02, 0.17, 6), sx * 0.22, 0.35, 0.05, 0.35, 0, sx * -1.05);
      add('head', 'glow', octaG(), sx * 0.27, 0.56, 0.0, 0, 0, 0, 0.022, 0.036, 0.016);
      add('head', 'glow', octaG(), sx * 0.1, 0.55, -0.02, 0, 0, 0, 0.018, 0.03, 0.014);
      add('head', 'glow', octaG(), sx * 0.3, 0.3, 0.0, 0, 0, 0, 0.018, 0.03, 0.014);
    }
    // Long white beard hanging from the chin in three locks.
    add('head', 'accent', coneG(0.092, 0.32, 8), 0, -0.09, 0.085, Math.PI - 0.1, 0, 0);
    add('head', 'accent', coneG(0.06, 0.24, 7), -0.07, -0.06, 0.075, Math.PI - 0.1, 0, -0.16);
    add('head', 'accent', coneG(0.06, 0.24, 7), 0.07, -0.06, 0.075, Math.PI - 0.1, 0, 0.16);
    add('head', 'accent', torusG(0.085, 0.03, 12, 5), 0, 0.005, 0.075, Math.PI / 2 - 0.2, 0, 0, 1, 1, 0.8);
    add('head', 'glow', octaG(), 0, -0.2, 0.13, 0, 0, 0, 0.018, 0.03, 0.012);
  } else if (st === 'drake') {
    // White dragon-head helm: snout above the brow, swept gold horns and a white fur mane.
    cap('metal');
    add('head', 'metal', coneG(0.06, 0.26, 7), 0, 0.21, 0.15, 1.3, 0, 0);
    add('head', 'metal', coneG(0.04, 0.16, 6), 0, 0.16, 0.2, 1.45, 0, 0);
    add('head', 'metal', sphereG(), 0, 0.2, 0.075, 0, 0, 0, 0.085, 0.075, 0.095);
    browBand(0.17, 0.148, 0.018);
    for (const sx of [-1, 1]) {
      add('head', 'trim', plateGeo(HORN, 0.03, 0.008), sx * 0.09, 0.21, -0.02, 0.2, sx * -0.55, sx * -0.3, 1.15, 1.15, 1.15);
      add('head', 'trim', plateGeo(HORN, 0.026, 0.007), sx * 0.14, 0.13, -0.03, 0.1, sx * -0.9, sx * -0.15, 0.8, 0.8, 0.8);
      add('head', 'accent', sphereG(), sx * 0.13, 0.06, -0.1, 0, 0, 0, 0.095, 0.12, 0.1);
      add('head', 'accent', sphereG(), sx * 0.07, -0.02, -0.13, 0, 0, 0, 0.085, 0.11, 0.085);
      add('head', 'glow', flatGeo(FLAME), sx * 0.19, 0.18, -0.06, 0.2, sx * 1.2, sx * -0.45, 0.7, 0.7, 0.7);
      add('head', 'glow', flatGeo(FLAME), sx * 0.12, 0.26, -0.1, 0.15, sx * 0.5, sx * -0.25, 0.86, 0.86, 0.86);
    }
    add('head', 'accent', sphereG(), 0, 0.05, -0.15, 0, 0, 0, 0.12, 0.14, 0.09);
    add('head', 'gem', octaG(), 0, 0.215, 0.17, 0.5, 0, 0, 0.026, 0.036, 0.016);
    add('head', 'gem', octaG(), 0, 0.17, 0.14, 0, 0, 0, 0.022, 0.032, 0.016);
    add('head', 'glow', flatGeo(FLAME), 0, 0.24, -0.1, 0.1, 0, 0, 0.8, 0.8, 0.8);
  } else if (st === 'reaper') {
    // Dark hood with a deep brow shadow, teal sigil and small teal glints either side of the face.
    const hood = new THREE.SphereGeometry(1, 18, 12, Math.PI * 0.74, Math.PI * 1.52, 0, Math.PI * 0.7);
    add('head', 'cloth', hood, 0, 0.09, -0.014, 0.06, 0, 0, 0.17, 0.2, 0.182);
    add('head', 'cloth', coneG(0.075, 0.26, 8), 0, 0.115, -0.2, 0.95, 0, 0);
    add('head', 'cloth', cylG(0.144, 0.196, 0.12, 14, true), 0, -0.04, -0.02, 0, 0, 0, 1, 1, 0.9);
    add('head', 'metal', plateGeo([[-0.14, 0.02], [0, 0.06], [0.14, 0.02], [0.12, -0.05], [0, -0.08], [-0.12, -0.05]], 0.024, 0.006), 0, 0.165, 0.112, -0.12, 0, 0);
    for (const sx of [-1, 1]) {
      add('head', 'trim', boxG(0.022, 0.3, 0.022, 0.008), sx * 0.126, 0.078, 0.078, 0.05, sx * 0.62, sx * 0.16);
      add('head', 'metal', coneG(0.03, 0.17, 6), sx * 0.15, 0.22, -0.03, 0, 0, sx * -0.72);
      add('head', 'glow', octaG(), sx * 0.072, 0.125, 0.122, 0, 0, 0, 0.014, 0.022, 0.012);
    }
    add('head', 'gem', octaG(), 0, 0.235, 0.1, 0, 0, 0, 0.032, 0.044, 0.018);
    add('head', 'glow', flatGeo(FLAME), 0.07, 0.24, -0.1, 0.2, 0.5, 0.1, 0.6, 0.6, 0.6);
    add('head', 'glow', flatGeo(FLAME), -0.07, 0.24, -0.1, 0.2, -0.5, -0.1, 0.6, 0.6, 0.6);
  } else if (st === 'seraph') {
    // White-gold helm with a winged brow crown.
    cap('metal');
    browBand(0.178, 0.148, 0.02);
    add('head', 'trim', coneG(0.036, 0.24, 6), 0, 0.32, 0.02, 0.08, 0, 0);
    add('head', 'trim', plateGeo([[-0.03, 0], [0, 0.065], [0.03, 0], [0, -0.055]], 0.024, 0.006), 0, 0.195, 0.145, -0.1, 0, 0);
    for (const sx of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const sc = 0.82 - i * 0.1;
        add('head', 'accent', flatGeo(FEATHER), sx * (0.1 + i * 0.03), 0.2 + i * 0.02, -0.02 - i * 0.02, 0.1, sx * (0.35 + i * 0.25), sx * (-0.45 - i * 0.32), sc, sc, sc);
      }
      add('head', 'trim', coneG(0.022, 0.12, 6), sx * 0.13, 0.17, -0.02, 0.05, 0, sx * -0.6);
      add('head', 'metal', plateGeo([[-0.035, 0.08], [0.04, 0.078], [0.045, 0.0], [0.015, -0.065], [-0.025, -0.04]], 0.018, 0.004), sx * 0.135, 0.075, 0.02, 0, sx * 1.4, 0);
    }
    add('head', 'gem', octaG(), 0, 0.185, 0.152, 0, 0, 0, 0.028, 0.04, 0.016);
    add('head', 'glow', octaG(), 0, 0.42, 0.02, 0, 0, 0, 0.02, 0.03, 0.02);
  } else if (st === 'bastion') {
    cap('metal');
    add('head', 'accent', sphereG(), 0, 0.185, 0.06, -0.35, 0, 0, 0.13, 0.085, 0.115);
    browBand(0.178, 0.148, 0.022);
    add('head', 'trim', plateGeo([[-0.06, 0], [0, 0.11], [0.06, 0], [0.03, -0.07], [-0.03, -0.07]], 0.03, 0.008), 0, 0.24, 0.075, -0.25, 0, 0);
    add('head', 'gem', octaG(), 0, 0.182, 0.155, 0, 0, 0, 0.03, 0.042, 0.018);
    for (const sx of [-1, 1]) {
      add('head', 'metal', plateGeo([[-0.045, 0.09], [0.05, 0.085], [0.055, 0.0], [0.02, -0.075], [-0.02, -0.05], [-0.05, 0.01]], 0.02, 0.005), sx * 0.152, 0.073, 0.02, 0, sx * 1.38, 0);
      add('head', 'trim', boxG(0.03, 0.14, 0.024, 0.008), sx * 0.135, 0.15, 0.055, 0.1, sx * 0.7, sx * 0.24);
      add('head', 'glow', octaG(), sx * 0.16, 0.21, 0.05, 0, 0, 0, 0.016, 0.024, 0.016);
    }
  } else if (st === 'crownwarden') {
    // White-gold helm with big swept horns, a tall gold crest and a violet gem.
    cap('metal');
    browBand(0.18, 0.146, 0.022);
    add('head', 'trim', coneG(0.04, 0.3, 6), 0, 0.36, 0.02, 0.06, 0, 0);
    add('head', 'gem', octaG(), 0, 0.192, 0.15, 0, 0, 0, 0.032, 0.044, 0.018);
    for (const sx of [-1, 1]) {
      add('head', 'trim', plateGeo(HORN, 0.034, 0.008), sx * 0.1, 0.2, -0.02, 0.15, sx * -0.5, sx * -0.32, 1.5, 1.5, 1.5);
      add('head', 'metal', plateGeo(HORN, 0.03, 0.008), sx * 0.15, 0.12, 0.0, 0.1, sx * -1.0, sx * -0.1, 1.0, 1.0, 1.0);
      add('head', 'glow', flatGeo(FLAME), sx * 0.19, 0.2, -0.06, 0.2, sx * 1.2, sx * -0.35, 0.66, 0.66, 0.66);
      add('head', 'metal', plateGeo([[-0.035, 0.085], [0.04, 0.08], [0.045, 0.0], [0.015, -0.07], [-0.025, -0.04]], 0.018, 0.004), sx * 0.135, 0.075, 0.02, 0, sx * 1.4, 0);
    }
  } else if (st === 'nightabbot') {
    // Gold circlet with dark-gold antlers, glow tips and a white fur ruff behind the head.
    browBand(0.185, 0.132, 0.02);
    add('head', 'trim', coneG(0.034, 0.14, 6), 0, 0.265, 0.02, 0.12, 0, 0);
    add('head', 'gem', octaG(), 0, 0.2, 0.134, 0, 0, 0, 0.03, 0.042, 0.018);
    for (const sx of [-1, 1]) {
      add('head', 'trim', cylG(0.018, 0.028, 0.14, 6), sx * 0.09, 0.24, -0.01, 0, 0, sx * -0.35);
      add('head', 'trim', coneG(0.027, 0.27, 6), sx * 0.135, 0.36, -0.015, 0, 0, sx * -0.3);
      add('head', 'trim', coneG(0.024, 0.22, 6), sx * 0.21, 0.44, 0.0, 0.05, 0, sx * -0.6);
      add('head', 'trim', coneG(0.02, 0.18, 6), sx * 0.075, 0.43, -0.02, -0.1, 0, sx * 0.24);
      add('head', 'glow', octaG(), sx * 0.255, 0.53, 0.0, 0, 0, 0, 0.02, 0.032, 0.014);
      add('head', 'glow', octaG(), sx * 0.1, 0.52, -0.02, 0, 0, 0, 0.016, 0.028, 0.014);
      add('head', 'accent', sphereG(), sx * 0.11, -0.02, -0.1, 0, 0, 0, 0.08, 0.1, 0.085);
    }
    add('head', 'accent', sphereG(), 0, -0.03, -0.13, 0, 0, 0, 0.13, 0.11, 0.085);
  } else if (st === 'vanguard') {
    // Slim dark helm with a fine gold brow band, tall thin crest and two short gold horns.
    cap('metal');
    browBand(0.18, 0.146, 0.016);
    add('head', 'trim', coneG(0.026, 0.24, 6), 0, 0.31, 0.015, 0.06, 0, 0);
    add('head', 'trim', plateGeo([[-0.026, 0], [0, 0.055], [0.026, 0], [0, -0.045]], 0.022, 0.005), 0, 0.19, 0.145, -0.1, 0, 0);
    add('head', 'gem', octaG(), 0, 0.186, 0.152, 0, 0, 0, 0.024, 0.034, 0.014);
    for (const sx of [-1, 1]) {
      add('head', 'trim', plateGeo(HORN, 0.024, 0.006), sx * 0.1, 0.2, -0.02, 0.15, sx * -0.5, sx * -0.35, 0.82, 0.82, 0.82);
      add('head', 'metal', plateGeo([[-0.03, 0.08], [0.036, 0.076], [0.04, 0.0], [0.014, -0.062], [-0.022, -0.038]], 0.016, 0.004), sx * 0.135, 0.075, 0.02, 0, sx * 1.4, 0);
    }
  } else if (st === 'wyrm') {
    // Blue ice-dragon helm: crystal-blue cap and snout, swept horns, bronze brow band and teal gem.
    cap('metal');
    add('head', 'metal', coneG(0.056, 0.25, 7), 0, 0.21, 0.148, 1.3, 0, 0);
    add('head', 'metal', sphereG(), 0, 0.2, 0.075, 0, 0, 0, 0.082, 0.075, 0.092);
    browBand(0.172, 0.148, 0.018);
    for (const sx of [-1, 1]) {
      add('head', 'metal', coneG(0.036, 0.27, 6), sx * 0.105, 0.28, -0.05, -0.45, 0, sx * -0.35);
      add('head', 'metal', coneG(0.028, 0.2, 6), sx * 0.15, 0.18, -0.03, -0.2, 0, sx * -0.85);
      add('head', 'metal', coneG(0.022, 0.13, 6), sx * 0.07, 0.13, 0.13, 0.9, 0, sx * -0.25);
      add('head', 'glow', octaG(), sx * 0.13, 0.35, -0.08, 0, 0, 0, 0.02, 0.034, 0.016);
      add('head', 'metal', plateGeo([[-0.035, 0.08], [0.04, 0.078], [0.045, 0.0], [0.015, -0.065], [-0.025, -0.04]], 0.018, 0.004), sx * 0.135, 0.075, 0.02, 0, sx * 1.4, 0);
    }
    add('head', 'gem', octaG(), 0, 0.215, 0.17, 0.5, 0, 0, 0.028, 0.04, 0.018);
    add('head', 'glow', octaG(), 0, 0.17, 0.138, 0, 0, 0, 0.02, 0.03, 0.014);
  } else if (st === 'oracle') {
    // Bronze circlet with a floating crystal orb over the brow and two small orbs at the temples.
    browBand(0.185, 0.132, 0.02);
    add('head', 'metal', sphereG(), 0, 0.285, 0.03, 0, 0, 0, 0.062, 0.062, 0.062);
    add('head', 'glow', octaG(), 0, 0.285, 0.085, 0, 0, 0, 0.028, 0.034, 0.018);
    add('head', 'trim', torusG(0.07, 0.014, 16, 5), 0, 0.235, 0.03, Math.PI / 2, 0, 0);
    add('head', 'gem', octaG(), 0, 0.2, 0.134, 0, 0, 0, 0.03, 0.042, 0.018);
    for (const sx of [-1, 1]) {
      add('head', 'metal', sphereG(), sx * 0.175, 0.25, 0.0, 0, 0, 0, 0.036, 0.036, 0.036);
      add('head', 'glow', octaG(), sx * 0.2, 0.25, 0.0, 0, 0, 0, 0.016, 0.03, 0.03);
      add('head', 'metal', coneG(0.022, 0.13, 6), sx * 0.12, 0.27, -0.04, -0.1, 0, sx * -0.6);
    }
  } else if (st === 'frostwing') {
    // Dark helm with swept horns and a bright blue crystal crest fan.
    cap('metal');
    browBand(0.18, 0.146, 0.018);
    for (const i of [-1, 0, 1]) {
      const sc = i === 0 ? 1.25 : 0.95;
      add('head', 'glow', flatGeo(SHARD), i * 0.045, 0.2, 0.01 + Math.abs(i) * -0.02, 0.05, i * 0.35, -i * 0.42, sc, sc, sc);
    }
    add('head', 'gem', octaG(), 0, 0.185, 0.15, 0, 0, 0, 0.03, 0.042, 0.018);
    for (const sx of [-1, 1]) {
      add('head', 'metal', coneG(0.034, 0.24, 6), sx * 0.105, 0.26, -0.04, -0.4, 0, sx * -0.4);
      add('head', 'metal', plateGeo([[-0.035, 0.08], [0.04, 0.078], [0.045, 0.0], [0.015, -0.065], [-0.025, -0.04]], 0.018, 0.004), sx * 0.135, 0.075, 0.02, 0, sx * 1.4, 0);
      add('head', 'glow', octaG(), sx * 0.15, 0.34, -0.07, 0, 0, 0, 0.018, 0.032, 0.016);
    }
  } else if (st === 'cinderfang') {
    // Lean black helm with back-swept spikes and orange flame quills at the temples.
    cap('metal');
    browBand(0.18, 0.145, 0.016);
    add('head', 'metal', coneG(0.034, 0.24, 6), 0, 0.3, -0.03, -0.3, 0, 0);
    add('head', 'gem', octaG(), 0, 0.185, 0.15, 0, 0, 0, 0.028, 0.04, 0.018);
    for (const sx of [-1, 1]) {
      add('head', 'metal', coneG(0.032, 0.22, 6), sx * 0.1, 0.26, -0.04, -0.4, 0, sx * -0.4);
      add('head', 'metal', coneG(0.024, 0.16, 6), sx * 0.14, 0.16, -0.03, -0.2, 0, sx * -0.9);
      add('head', 'glow', flatGeo(FLAME), sx * 0.13, 0.2, -0.03, 0.1, sx * 0.8, sx * -0.4, 0.72, 0.72, 0.72);
      add('head', 'glow', flatGeo(FLAME), sx * 0.07, 0.28, -0.08, 0.1, sx * 0.3, sx * -0.2, 0.6, 0.6, 0.6);
    }
    add('head', 'glow', flatGeo(FLAME), 0, 0.3, -0.09, 0, 0, 0, 0.5, 0.5, 0.5);
  } else if (st === 'pyrechaplain') {
    // Red flame crown: a trim circlet ringed with rising red-orange flames and two short dark horns.
    browBand(0.185, 0.134, 0.022);
    add('head', 'gem', octaG(), 0, 0.2, 0.136, 0, 0, 0, 0.03, 0.042, 0.018);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      add('head', 'glow', flatGeo(FLAME), Math.sin(a) * 0.125, 0.2, Math.cos(a) * 0.128 - 0.004, 0, a, -Math.sin(a) * 0.12, 1.05 - (i % 2) * 0.2, 1.05 - (i % 2) * 0.2, 1);
    }
    for (const sx of [-1, 1]) {
      add('head', 'metal', coneG(0.03, 0.2, 6), sx * 0.1, 0.27, -0.03, -0.25, 0, sx * -0.45);
      add('head', 'glow', flatGeo(FLAME), sx * 0.05, 0.05, 0.11, 0.05, sx * 0.2, sx * -0.3, 0.42, 0.42, 0.42);
    }
  } else if (st === 'cinderguard') {
    // Dark helm with tall swept horns, gold brow band and red flames at the horn roots.
    cap('metal');
    browBand(0.18, 0.146, 0.02);
    add('head', 'trim', plateGeo([[-0.03, 0], [0, 0.06], [0.03, 0], [0, -0.05]], 0.024, 0.006), 0, 0.19, 0.146, -0.1, 0, 0);
    add('head', 'gem', octaG(), 0, 0.186, 0.154, 0, 0, 0, 0.028, 0.04, 0.018);
    for (const sx of [-1, 1]) {
      add('head', 'metal', plateGeo(HORN, 0.032, 0.008), sx * 0.1, 0.2, -0.02, 0.15, sx * -0.5, sx * -0.35, 1.35, 1.35, 1.35);
      add('head', 'trim', coneG(0.024, 0.17, 6), sx * 0.145, 0.13, 0.0, 0.05, 0, sx * -0.95);
      add('head', 'glow', flatGeo(FLAME), sx * 0.16, 0.22, -0.04, 0.1, sx * 0.9, sx * -0.35, 0.8, 0.8, 0.8);
      add('head', 'metal', plateGeo([[-0.035, 0.085], [0.04, 0.08], [0.045, 0.0], [0.015, -0.07], [-0.025, -0.04]], 0.018, 0.004), sx * 0.135, 0.075, 0.02, 0, sx * 1.4, 0);
    }
  } else {
    // Ashen Veil: black horned hood with an orange sigil and flame crest.
    const hood = new THREE.SphereGeometry(1, 18, 11, Math.PI * 0.8, Math.PI * 1.4, 0, Math.PI * 0.66);
    add('head', 'cloth', hood, 0, 0.1, -0.008, 0.05, 0, 0, 0.168, 0.195, 0.178);
    browBand(0.178, 0.147, 0.018);
    add('head', 'gem', octaG(), 0, 0.184, 0.152, 0, 0, 0, 0.03, 0.042, 0.018);
    for (const sx of [-1, 1]) {
      add('head', 'cloth', plateGeo(HORN, 0.03, 0.008), sx * 0.1, 0.2, -0.02, 0.15, sx * -0.5, sx * -0.35, 1.25, 1.25, 1.25);
      add('head', 'trim', coneG(0.022, 0.15, 6), sx * 0.14, 0.12, 0.0, 0.05, 0, sx * -0.95);
      add('head', 'glow', flatGeo(FLAME), sx * 0.15, 0.2, -0.04, 0.1, sx * 0.9, sx * -0.35, 0.72, 0.72, 0.72);
      add('head', 'metal', plateGeo([[-0.035, 0.085], [0.04, 0.08], [0.045, 0.0], [0.015, -0.07], [-0.025, -0.04]], 0.018, 0.004), sx * 0.135, 0.075, 0.02, 0, sx * 1.4, 0);
    }
    add('head', 'glow', flatGeo(FLAME), 0, 0.27, -0.05, 0.1, 0, 0, 0.66, 0.66, 0.66);
    // Flame-orange cape hanging from the shoulders behind the torso.
    add('torso', 'glow', flatGeo([[-0.2, 0.02], [0.2, 0.02], [0.26, -0.4], [0.18, -0.5], [0.1, -0.36], [0.0, -0.52], [-0.1, -0.36], [-0.18, -0.5], [-0.26, -0.4]]), 0, 0.63, -0.2, 0.1, 0, 0, 1, 1, 1);
    add('torso', 'glow', flatGeo(FLAME), -0.2, 0.6, -0.22, 0.15, Math.PI, 0.2, 1.25, 1.1, 1);
    add('torso', 'glow', flatGeo(FLAME), 0.2, 0.6, -0.22, 0.15, Math.PI, -0.2, 1.25, 1.1, 1);
    add('torso', 'glow', flatGeo(FLAME), 0.0, 0.64, -0.24, 0.15, Math.PI, 0, 1.4, 1.25, 1);
  }

  return B;
}

export const ARMOR_B3_STYLES: readonly ArmorStyle[] = [
  'stormfang', 'crimsonherald', 'dragonscale', 'prismfeather', 'tidegold',
  'amethystrobe', 'bronzeleaf', 'gloomcowl', 'fathomlight', 'dawnrobe',
  'squallfeather', 'bloodmoon', 'sunforged', 'duskglass', 'twilightmasque', 'thunderwrack'
];

// Batch 3 (levels 230-350): sixteen sets from the storm line-up, the 3x3 torso grid and the four single figures.
// Same body-space conventions as batch 2: torso-local y 0.06-0.725 (front z ~0.2), body-local belt 1.235-1.385 and
// skirt hem 0.42-0.85, arm-local y -0.5..0.1 (shoulder cap at y -0.03), fore-local y -0.395..0.09, leg-local
// y -0.48..0.13, shin-local y -0.5..0.07 with the boot sole flat on ARMOR_SOLE_Y, head-local skull centre y 0.07.
function buildArmorB3(def: ArmorDef, fits?: ArmorFitFeature[]): Buckets {
  const { B, add } = builder(def, fits);
  const st = def.style;

  // ---- material keys per style (robe styles wear cloth on more parts)
  const ROBES = ['amethystrobe', 'gloomcowl', 'dawnrobe', 'crimsonherald', 'squallfeather'];
  const CLOTH_FORE = ['amethystrobe', 'gloomcowl', 'dawnrobe', 'crimsonherald', 'bloodmoon', 'sunforged', 'twilightmasque', 'duskglass', 'thunderwrack'];
  const torsoKey: ArmorMatKey = ROBES.includes(st) ? 'cloth' : 'metal';
  const gorgetKey: ArmorMatKey = ROBES.includes(st) ? 'cloth' : 'metal';
  const thighKey: ArmorMatKey = ['stormfang', 'amethystrobe', 'gloomcowl', 'bronzeleaf', 'prismfeather', 'bloodmoon', 'duskglass'].includes(st) ? 'cloth' : (st === 'dawnrobe' || st === 'squallfeather' ? 'accent' : 'metal');
  const greaveKey: ArmorMatKey = ['amethystrobe', 'gloomcowl', 'dawnrobe', 'squallfeather'].includes(st) ? 'cloth' : 'metal';
  const bootKey: ArmorMatKey = st === 'squallfeather' ? 'accent' : (st === 'dawnrobe' ? 'accent' : 'metal');
  const foreKey: ArmorMatKey = CLOTH_FORE.includes(st) ? 'cloth' : 'metal';

  // ---- shared shapes and helpers
  const LEAF: [number, number][] = [[0, 0], [0.05, 0.04], [0.075, 0.11], [0.05, 0.2], [0, 0.27], [-0.05, 0.2], [-0.075, 0.11], [-0.05, 0.04]];
  const BLADE: [number, number][] = [[-0.05, 0], [0.05, 0.01], [0.1, 0.16], [0.06, 0.34], [0.02, 0.2], [0, 0.42], [-0.03, 0.2], [-0.08, 0.3], [-0.09, 0.12]];
  const SPIKEP: [number, number][] = [[-0.055, 0], [0.055, 0], [0.04, 0.14], [0, 0.34], [-0.04, 0.14]];
  const WING: [number, number][] = [[0, 0], [0.12, 0.05], [0.3, 0.04], [0.42, 0.12], [0.3, 0.13], [0.36, 0.22], [0.22, 0.17], [0.24, 0.28], [0.12, 0.18], [0.02, 0.1]];
  const torsoKnots: Knot[] = [
    [0.06, 0.236, 0.168, 0.178], [0.14, 0.234, 0.164, 0.173], [0.26, 0.218, 0.153, 0.158],
    [0.37, 0.22, 0.16, 0.156], [0.47, 0.246, 0.19, 0.164], [0.56, 0.278, 0.202, 0.176],
    [0.63, 0.29, 0.186, 0.18], [0.685, 0.225, 0.15, 0.155], [0.725, 0.125, 0.108, 0.118]
  ];
  const SKIRT_K = (hem: number): Knot[] => [[1.27, 0.23, 0.154, 0.178], [1.12, 0.252, 0.172, 0.196], [0.86, 0.294, 0.2, 0.224], [0.62, 0.336, 0.228, 0.25], [hem, 0.368, 0.248, 0.27]];
  const openSkirt = (hem: number, key: ArmorMatKey, edge: boolean, tabKey: ArmorMatKey | null, tabHem = 0.46, tabTheta: [number, number] = [-0.5, 1.0], fold = 0.032): void => {
    const k = SKIRT_K(hem);
    const skFold: Fold = { amp: fold, n: 7, phase: 0.5, hemWave: 0.016 };
    const skGeo = loftY(k, 24, 10, 0.42, Math.PI * 2 - 0.84, skFold);
    add('body', key, skGeo);
    if (edge) {
      const e = (g: number): Knot[] => k.map((q) => [q[0], (q[1] as number) + g, (q[2] as number) + g, (q[3] as number) + g] as Knot);
      add('body', 'trim', loftY(e(0.006), 3, 10, 0.42, 0.13));
      add('body', 'trim', loftY(e(0.006), 3, 10, Math.PI * 2 - 0.55, 0.13));
      add('body', 'trim', loftBand(k, hem, hem + 0.055, 24, 1, 0.42, Math.PI * 2 - 0.84, skFold, 0.003), 0, 0, 0, 0, 0, 0, 1, 1, 1, { fit: { kind: 'hem', label: 'skirt-hem', refs: [skGeo] } });
    }
    if (tabKey) add('body', tabKey, loftY([[1.26, 0.14, 0.17, 0.17], [1.02, 0.16, 0.2, 0.2], [(1.02 + tabHem) / 2, 0.2, 0.238, 0.238], [tabHem, 0.235, 0.266, 0.266]], 10, 8, tabTheta[0], tabTheta[1] - tabTheta[0], { amp: 0.008, n: 4, phase: 0.3 }));
  };
  const shortSkirt = (hem: number, key: ArmorMatKey, fold = 0.03, wave = 0.035): void => {
    add('body', key, loftY([[1.27, 0.23, 0.154, 0.178], [1.1, 0.246, 0.166, 0.19], [(1.1 + hem) / 2, 0.27, 0.184, 0.206], [hem, 0.3, 0.2, 0.224]], 24, 8, 0.36, Math.PI * 2 - 0.72, { amp: fold, n: 8, phase: 0.4, hemWave: wave }));
  };
  const tabard = (key: ArmorMatKey, hem: number, th: [number, number] = [-0.46, 0.92], w = 1): void => {
    add('body', key, loftY([[1.26, 0.13 * w, 0.168, 0.168], [1.02, 0.15 * w, 0.2, 0.2], [(1.02 + hem) / 2, 0.18 * w, 0.238, 0.238], [hem, 0.212 * w, 0.266, 0.266]], 10, 8, th[0], th[1] - th[0], { amp: 0.008, n: 4, phase: 0.3 }));
  };
  const tassets = (key: ArmorMatKey, trim: boolean, gem: boolean, len = 1): void => {
    for (const sx of [-1, 1]) {
      add('body', key, plateGeo(TASSET.map(([x, y]) => [x * sx, y] as [number, number]), 0.026, 0.006), sx * 0.185, 1.285, 0.155, -0.05, sx * -0.5, sx * -0.22, 1.02, 1.02 * len, 1);
      if (trim) add('body', 'trim', plateGeo([[-0.07, -0.015], [0.07, -0.015], [0.06, -0.2], [0, -0.28], [-0.06, -0.2]], 0.016, 0.004), sx * 0.215, 1.262, 0.172, -0.05, sx * -0.5, sx * -0.22, 1, len, 1);
      add('body', key, plateGeo(TASSET.map(([x, y]) => [x * sx, y] as [number, number]), 0.024, 0.006), sx * 0.105, 1.275, -0.215, 0.06, sx * 0.3, sx * 0.1, 0.82, 0.82, 1);
      if (gem) add('body', 'gem', octaG(), sx * 0.2, 1.16, 0.205, 0, 0, 0, 0.022, 0.03, 0.012);
    }
  };
  const beltGem = (sc = 1): void => {
    add('body', 'trim', boxG(0.11, 0.08, 0.02, 0.012), 0, 1.31, 0.176, 0, 0, Math.PI / 4, 1, 1, 1, { fit: { kind: 'clasp', label: 'belt-clasp', refs: [beltGeo] } });
    add('body', 'gem', octaG(), 0, 1.31, 0.198, 0, 0, 0, 0.03 * sc, 0.04 * sc, 0.016);
  };
  const feathers = (part: ArmorPiece, key: ArmorMatKey, pts: [number, number, number, number, number, number, number][]): void => {
    for (const [x, y, z, rx, ry, rz, sc] of pts) add(part, key, flatGeo(FEATHER), x, y, z, rx, ry, rz, sc, sc, sc);
  };
  const bolts = (part: ArmorPiece, pts: [number, number, number][], sc = 1): void => {
    // Cheap lightning quads: short flat zig-zag strips in the glow material.
    for (const [x, y, z] of pts) {
      add(part, 'glow', flatGeo([[0, 0], [0.018, 0.05], [-0.008, 0.07], [0.016, 0.13], [-0.002, 0.1], [-0.026, 0.12], [-0.012, 0.06], [-0.03, 0.04]]), x, y, z, 0.05, 0.35, 0.15, sc, sc, sc);
    }
  };

  // ---- TORSO shell, gorget, collar trims, belt ring (shared base)
  const torsoRefGeo = torsoKey === 'metal'
    ? loftY(torsoKnots, 20, 9)
    : loftY(torsoKnots.map((k) => [k[0], k[1] - 0.006, k[2] - 0.006, (k[3] ?? 0) - 0.006, k[4], k[5]] as Knot), 18, 9);
  add('torso', torsoKey, torsoRefGeo);
  add('torso', gorgetKey, loftY([[0.64, 0.128, 0.115, 0.125], [0.71, 0.1, 0.095, 0.098, 0, -0.004], [0.78, 0.086, 0.084, 0.086, 0, 0.004], [0.85, 0.086, 0.084, 0.086, 0, 0.012]], 16, 5));
  add('torso', 'trim', loftY([[0.835, 0.09, 0.087, 0.09, 0, 0.012], [0.872, 0.09, 0.087, 0.09, 0, 0.012]], 16, 1));
  add('torso', 'trim', loftY([[0.675, 0.137, 0.122, 0.13], [0.705, 0.127, 0.113, 0.122, 0, -0.004], [0.732, 0.108, 0.1, 0.106, 0, -0.004]], 18, 2));
  add('torso', 'gem', octaG(), 0, 0.105, 0.192, 0, 0, 0, 0.028, 0.036, 0.016);
  add('torso', 'trim', boxG(0.085, 0.07, 0.016, 0.012), 0, 0.105, 0.160, 0, 0, Math.PI / 4, 1, 1, 1, { fit: { kind: 'clasp', label: 'collar-clasp', refs: [torsoRefGeo] } });
  const beltGeo = loftY([[1.235, 0.244, 0.17, 0.19], [1.28, 0.254, 0.178, 0.198], [1.34, 0.258, 0.182, 0.2], [1.385, 0.246, 0.166, 0.186]], 22, 3);
  add('body', 'trim', beltGeo);

  // ---- BODY / SKIRT / BELT per style
  if (st === 'stormfang') {
    // Black-red spiked plate: short ragged dark red skirt, spiked dark tassets, lightning wisps at the hips.
    shortSkirt(0.66, 'cloth', 0.028, 0.05);
    add('body', 'metal', loftY([[1.27, 0.238, 0.16, 0.184], [1.12, 0.256, 0.175, 0.198], [0.92, 0.29, 0.194, 0.216]], 20, 5, 0.3, Math.PI * 2 - 0.6, { amp: 0.02, n: 6, phase: 0.4 }));
    tassets('metal', true, true, 1.0);
    beltGem(1.05);
    for (const sx of [-1, 1]) {
      add('body', 'trim', plateGeo(HORN, 0.02, 0.005), sx * 0.225, 1.3, 0.1, 0.1, sx * -0.6, sx * -1.5, 0.85, 0.85, 0.85);
      bolts('body', [[sx * 0.2, 1.02, 0.21], [sx * 0.235, 1.14, 0.17]], 0.9);
    }
  } else if (st === 'crimsonherald') {
    // Red high-collar cloak over gold plate: long red robe skirt with gold edge trim and a cream inner panel.
    openSkirt(0.44, 'cloth', true, 'accent', 0.52, [-0.56, 1.12], 0.03);
    beltGem(1.05);
    // High upright collar behind the neck.
    add('torso', 'cloth', loftY([[0.64, 0.165, 0.13, 0.15], [0.74, 0.185, 0.15, 0.175, 0, -0.02], [0.86, 0.2, 0.165, 0.195, 0, -0.04], [0.94, 0.21, 0.175, 0.205, 0, -0.055]], 18, 5, 1.35, Math.PI * 2 - 2.7, { amp: 0.02, n: 5, phase: 0.3 }));
    add('torso', 'trim', loftY([[0.93, 0.214, 0.18, 0.21, 0, -0.055], [0.955, 0.216, 0.182, 0.212, 0, -0.055]], 18, 1, 1.35, Math.PI * 2 - 2.7));
  } else if (st === 'dragonscale') {
    // Green dragon scale: mid green skirt, bronze-gold tassets and belt.
    shortSkirt(0.74, 'cloth', 0.024, 0.03);
    tassets('metal', true, true, 0.92);
    beltGem(1.0);
  } else if (st === 'prismfeather') {
    // Violet waist wrap with a fan of rainbow feathers round the hips and a gold clasp.
    shortSkirt(0.72, 'cloth', 0.024, 0.04);
    tabard('metal', 0.62, [-0.36, 0.72], 0.9);
    add('body', 'trim', torusG(0.06, 0.016, 14, 5), 0, 1.31, 0.178, 0, 0, 0, 1, 1, 0.7, { fit: { kind: 'clasp', label: 'belt-clasp', refs: [beltGeo] } });
    add('body', 'gem', octaG(), 0, 1.31, 0.198, 0, 0, 0, 0.03, 0.04, 0.016);
    for (let i = 0; i < 8; i++) {
      const th = 0.78 + (i / 7) * (Math.PI * 2 - 1.56);
      const keyR: ArmorMatKey = (['accent', 'trim', 'glow', 'cloth'] as ArmorMatKey[])[i % 4];
      const rx = 0.25, rz = 0.19 + 0.02 * Math.cos(th);
      add('body', keyR, flatGeo(FEATHER), rx * Math.sin(th) * 1.04, 1.02, rz * Math.cos(th) + 0.01, 0.1, th, Math.PI - 0.14, 1.05, 1.15, 1.05);
    }
  } else if (st === 'tidegold') {
    // Navy skirt with gold edge, gold tassets and a cream tabard.
    openSkirt(0.52, 'cloth', true, 'accent', 0.56, [-0.5, 1.0], 0.028);
    tassets('metal', true, true, 0.8);
    beltGem(1.1);
  } else if (st === 'amethystrobe') {
    // Long purple robe with gold edge trim and a pale inner panel.
    openSkirt(0.43, 'cloth', true, 'accent', 0.52, [-0.44, 0.88], 0.03);
    add('body', 'trim', loftY([[1.245, 0.262, 0.186, 0.206], [1.3, 0.272, 0.194, 0.214], [1.36, 0.27, 0.19, 0.21], [1.4, 0.256, 0.176, 0.196]], 22, 3, 0, Math.PI * 2, { amp: 0.012, n: 9, phase: 0.4 }));
    beltGem(1.0);
  } else if (st === 'bronzeleaf') {
    // Bark-brown ragged leaf skirt with bronze leaf plates at the hips.
    shortSkirt(0.6, 'cloth', 0.045, 0.06);
    add('body', 'metal', loftY([[1.27, 0.236, 0.158, 0.182], [1.1, 0.25, 0.17, 0.194], [0.86, 0.28, 0.19, 0.212]], 20, 5, 0.34, Math.PI * 2 - 0.68, { amp: 0.022, n: 6, phase: 0.4, hemWave: 0.04 }));
    for (const sx of [-1, 1]) {
      add('body', 'trim', plateGeo(LEAF.map(([x, y]) => [x * sx, y] as [number, number]), 0.02, 0.005), sx * 0.2, 1.26, 0.155, -0.1, sx * -0.5, sx * -0.55, 1.25, 1.25, 1);
      add('body', 'accent', plateGeo(LEAF.map(([x, y]) => [x * sx, y] as [number, number]), 0.018, 0.005), sx * 0.13, 1.28, 0.19, -0.1, sx * -0.2, sx * -0.2, 0.95, 1.15, 1);
      add('body', 'gem', octaG(), sx * 0.215, 1.22, 0.185, 0, 0, 0, 0.024, 0.032, 0.014);
    }
    beltGem(1.0);
  } else if (st === 'gloomcowl') {
    // Long ragged dark cloak skirt with a ragged front drape and gold clasp.
    openSkirt(0.44, 'cloth', false, 'cloth', 0.5, [-0.44, 0.88], 0.05);
    add('body', 'cloth', loftY([[1.26, 0.12, 0.17, 0.17], [1.0, 0.14, 0.205, 0.205], [0.66, 0.18, 0.25, 0.25], [0.42, 0.21, 0.278, 0.278]], 10, 8, -0.4, 0.8, { amp: 0.02, n: 4, phase: 0.2, hemWave: 0.06 }));
    add('body', 'trim', torusG(0.065, 0.018, 14, 5), 0, 1.32, 0.178, 0, 0, 0, 1, 1, 0.7, { fit: { kind: 'clasp', label: 'belt-clasp', refs: [beltGeo] } });
    add('body', 'gem', octaG(), 0, 1.32, 0.22, 0, 0, 0, 0.028, 0.038, 0.016);
  } else if (st === 'fathomlight') {
    // Teal wrap with cream tabard and gold tassets carrying glowing teal gems.
    shortSkirt(0.78, 'cloth', 0.026, 0.024);
    tabard('accent', 0.5, [-0.46, 0.92]);
    tassets('metal', true, true, 0.95);
    beltGem(1.05);
  } else if (st === 'dawnrobe') {
    // Long white robe with gold hem, gold waist band and a gold tabard.
    openSkirt(0.43, 'cloth', true, 'trim', 0.56, [-0.44, 0.88], 0.03);
    add('body', 'trim', loftY([[1.245, 0.262, 0.186, 0.206], [1.3, 0.272, 0.194, 0.214], [1.36, 0.27, 0.19, 0.21], [1.4, 0.256, 0.176, 0.196]], 22, 3, 0, Math.PI * 2, { amp: 0.012, n: 9, phase: 0.4 }));
    beltGem(1.1);
  } else if (st === 'squallfeather') {
    // Long white fur skirt (thick shaggy folds) under a brown-grey wrap with a dark ragged tabard.
    const furK: Knot[] = [[1.24, 0.25, 0.174, 0.196], [1.06, 0.29, 0.202, 0.226], [0.84, 0.34, 0.238, 0.262], [0.62, 0.39, 0.27, 0.296], [0.42, 0.41, 0.286, 0.312]];
    add('body', 'accent', loftY(furK, 26, 10, 0.3, Math.PI * 2 - 0.6, { amp: 0.055, n: 10, phase: 0.4, hemWave: 0.03 }));
    add('body', 'cloth', loftY([[1.27, 0.235, 0.156, 0.18], [1.12, 0.255, 0.172, 0.196], [0.92, 0.29, 0.196, 0.22], [0.74, 0.315, 0.214, 0.238]], 24, 7, 0.36, Math.PI * 2 - 0.72, { amp: 0.035, n: 8, phase: 0.5, hemWave: 0.055 }));
    add('body', 'cloth', loftY([[1.26, 0.115, 0.17, 0.17], [1.0, 0.136, 0.205, 0.205], [0.72, 0.17, 0.246, 0.246], [0.5, 0.2, 0.272, 0.272]], 10, 8, -0.4, 0.8, { amp: 0.02, n: 4, phase: 0.2, hemWave: 0.05 }));
    beltGem(0.9);
    for (const sx of [-1, 1]) add('body', 'glow', flatGeo(FEATHER), sx * 0.24, 0.96, 0.19, 0.1, sx * 0.5, Math.PI + sx * 0.12, 0.9, 0.9, 0.9);
  } else if (st === 'bloodmoon') {
    // White long coat tails with red lining over dark legs; black front drape and red-white hip plates.
    const coatK: Knot[] = [[1.27, 0.235, 0.156, 0.18], [1.1, 0.26, 0.176, 0.2], [0.8, 0.31, 0.21, 0.236], [0.44, 0.37, 0.25, 0.28]];
    add('body', 'accent', loftY(coatK, 24, 10, 0.55, Math.PI * 2 - 1.1, { amp: 0.03, n: 7, phase: 0.5, hemWave: 0.03 }));
    add('body', 'cloth', loftY(coatK.map((q) => [q[0], (q[1] as number) - 0.012, (q[2] as number) - 0.012, (q[3] as number) - 0.012] as Knot), 20, 8, 0.62, Math.PI * 2 - 1.24, { amp: 0.02, n: 6, phase: 0.5 }));
    add('body', 'cloth', loftY([[1.27, 0.228, 0.152, 0.176], [1.1, 0.24, 0.16, 0.184], [0.86, 0.26, 0.18, 0.2]], 22, 6, 0.36, Math.PI * 2 - 0.72, { amp: 0.02, n: 7, phase: 0.4, hemWave: 0.04 }));
    tassets('metal', true, true, 0.9);
    add('body', 'gem', octaG(), 0, 1.31, 0.198, 0, 0, 0, 0.032, 0.042, 0.018);
    for (const sx of [-1, 1]) {
      add('body', 'glow', octaG(), sx * 0.17, 0.82, 0.215, 0, 0, 0, 0.028, 0.04, 0.01);
      add('body', 'glow', octaG(), sx * 0.22, 1.02, 0.17, 0, 0, 0, 0.02, 0.03, 0.01);
    }
  } else if (st === 'sunforged') {
    // Red tabard and red skirt panels with gold tassets and a gold belt emblem.
    shortSkirt(0.8, 'cloth', 0.022, 0.02);
    tabard('cloth', 0.46, [-0.52, 1.04], 1.12);
    add('body', 'trim', loftY([[1.29, 0.255, 0.18, 0.2], [1.34, 0.262, 0.186, 0.206], [1.39, 0.25, 0.17, 0.19]], 22, 2));
    tassets('metal', true, true, 0.95);
    beltGem(1.15);
  } else if (st === 'duskglass') {
    // Dark blue split skirt with glowing blue edge lines and violet-blue tassets.
    shortSkirt(0.8, 'cloth', 0.03, 0.028);
    tabard('cloth', 0.52, [-0.42, 0.84]);
    add('body', 'glow', loftY([[1.27, 0.238, 0.16, 0.184], [1.08, 0.26, 0.178, 0.202]], 3, 2, 0.42, 0.12));
    add('body', 'glow', loftY([[1.27, 0.238, 0.16, 0.184], [1.08, 0.26, 0.178, 0.202]], 3, 2, Math.PI * 2 - 0.54, 0.12));
    tassets('metal', true, true, 1.0);
    add('body', 'glow', octaG(), 0, 1.31, 0.21, 0, 0, 0, 0.034, 0.046, 0.018);
  } else if (st === 'twilightmasque') {
    // Purple cloth skirt with gold hem and white side plates carrying big purple gems.
    openSkirt(0.46, 'cloth', true, 'accent', 0.5, [-0.42, 0.84], 0.035);
    tassets('metal', true, true, 0.95);
    for (const sx of [-1, 1]) add('body', 'gem', octaG(), sx * 0.205, 1.16, 0.215, 0, 0, 0, 0.03, 0.045, 0.018);
    beltGem(1.2);
  } else {
    // Thunderwrack: dark long robe skirt with a long cream tabard and big spikes at the hips.
    openSkirt(0.42, 'cloth', false, 'cloth', 0.46, [-0.5, 1.0], 0.03);
    tassets('metal', false, true, 1.05);
    add('body', 'trim', loftY([[1.265, 0.256, 0.18, 0.2], [1.32, 0.264, 0.188, 0.208], [1.38, 0.252, 0.172, 0.192]], 22, 2));
    beltGem(1.05);
    for (const sx of [-1, 1]) {
      add('body', 'metal', coneG(0.04, 0.26, 6), sx * 0.235, 1.3, 0.1, 0.2, 0, sx * -0.7);
      bolts('body', [[sx * 0.22, 1.06, 0.2]], 0.85);
    }
  }
  // Short lightning strips on limbs and shins: small glow quads, two per part.
  const boltz = (addFn: ReturnType<typeof builder>['add'], part: ArmorPiece, sx: number, sc = 1): void => {
    addFn(part, 'glow', flatGeo([[0, 0], [0.018, 0.05], [-0.008, 0.07], [0.016, 0.13], [-0.002, 0.1], [-0.026, 0.12], [-0.012, 0.06], [-0.03, 0.04]]), sx * 0.12, -0.2, 0.06, 0.05, sx * 0.9, 0.15, sc, sc, sc);
  };

  // ---- TORSO DRESSING per style (overlay plates, mantles, gems, crests)
  if (st === 'stormfang') {
    for (const sx of [-1, 1]) {
      add('torso', 'metal', plateGeo(BLADE.map(([x, y]) => [x * sx, y] as [number, number]), 0.026, 0.006), sx * 0.15, 0.36, 0.185, -0.08, sx * -0.35, sx * -0.28, 1.1, 0.95, 1);
      add('torso', 'trim', boxG(0.028, 0.24, 0.02, 0.008), sx * 0.1, 0.44, 0.196, 0, 0, sx * 0.55);
    }
    add('torso', 'gem', octaG(), 0, 0.48, 0.212, 0, 0, 0, 0.032, 0.044, 0.016);
    add('torso', 'metal', plateGeo([[-0.09, 0.05], [0, 0.09], [0.09, 0.05], [0.07, -0.09], [0, -0.14], [-0.07, -0.09]], 0.02, 0.006), 0, 0.46, 0.195, -0.08, 0, 0);
    bolts('torso', [[-0.21, 0.52, 0.16], [0.22, 0.62, 0.15]], 0.8);
  } else if (st === 'crimsonherald') {
    // Gold breastplate over the red mantle with an ember gem and a sun crest.
    add('torso', 'metal', plateGeo([[-0.15, 0.2], [-0.06, 0.26], [0.06, 0.26], [0.15, 0.2], [0.18, 0.06], [0.12, -0.12], [0, -0.2], [-0.12, -0.12], [-0.18, 0.06]], 0.03, 0.008), 0, 0.42, 0.196, -0.06, 0, 0);
    add('torso', 'trim', torusG(0.06, 0.018, 16, 5), 0, 0.5, 0.194, 0, 0, 0, 1, 1, 1, { fit: { kind: 'clasp', label: 'chest-clasp', refs: [torsoRefGeo] } });
    add('torso', 'gem', octaG(), 0, 0.5, 0.24, 0, 0, 0, 0.032, 0.044, 0.018);
    for (const sx of [-1, 1]) add('torso', 'trim', plateGeo(HORN, 0.022, 0.006), sx * 0.175, 0.52, 0.13, 0.05, sx * -0.7, sx * -0.6, 0.8, 0.8, 0.8);
  } else if (st === 'dragonscale') {
    // Rows of overlapping green scales with bronze-gold edges across the chest.
    for (let r = 0; r < 4; r++) {
      const y = 0.24 + r * 0.105;
      const n = r % 2 === 0 ? 4 : 3;
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * 0.092;
        const z = 0.193 - Math.abs(x) * 0.28 - r * 0.012;
        add('torso', r % 2 === 0 ? 'trim' : 'metal', plateGeo([[-0.048, 0.05], [0, 0.065], [0.048, 0.05], [0.04, -0.03], [0, -0.07], [-0.04, -0.03]], 0.014, 0.004), x, y, z, -0.06, 0, 0, 1, 1, 1);
      }
    }
    add('torso', 'gem', octaG(), 0, 0.5, 0.215, 0, 0, 0, 0.03, 0.04, 0.018);
    add('torso', 'trim', loftY([[0.57, 0.286, 0.21, 0.18], [0.61, 0.288, 0.2, 0.182]], 20, 1));
  } else if (st === 'prismfeather') {
    // Layers of violet, teal, rose and amber feathers across the breast with a prism gem.
    for (let i = 0; i < 3; i++) {
      const keyR: ArmorMatKey = (['cloth', 'accent', 'metal'] as ArmorMatKey[])[i];
      for (const sx of [-1, 1]) {
        add('torso', keyR, flatGeo(FEATHER), sx * (0.085 + i * 0.045), 0.3 + i * 0.02, 0.196 - i * 0.02, -0.08, sx * (0.25 + i * 0.2), sx * (0.35 - i * 0.1), 0.95, 0.95, 0.95);
        add('torso', keyR, flatGeo(FEATHER), sx * (0.055 + i * 0.05), 0.44 + i * 0.01, 0.2 - i * 0.022, -0.06, sx * (0.15 + i * 0.2), sx * (-0.1 + i * 0.12), 0.9, 0.9, 0.9);
      }
    }
    for (const sx of [-1, 1]) add('torso', 'glow', flatGeo(FEATHER), sx * 0.16, 0.56, 0.15, 0.04, sx * 0.6, sx * 0.7, 0.8, 0.8, 0.8);
    add('torso', 'trim', torusG(0.055, 0.018, 16, 5), 0, 0.48, 0.182, 0, 0, 0, 1, 1, 1, { fit: { kind: 'clasp', label: 'chest-clasp', refs: [torsoRefGeo] } });
    add('torso', 'gem', octaG(), 0, 0.48, 0.232, 0, 0, 0, 0.034, 0.046, 0.018);
  } else if (st === 'tidegold') {
    // Gold engraving: a V strip, a gold crest plate and a glowing gold gem.
    for (const sx of [-1, 1]) add('torso', 'trim', boxG(0.03, 0.26, 0.02, 0.008), sx * 0.115, 0.46, 0.2, 0, 0, sx * 0.5);
    add('torso', 'trim', plateGeo([[-0.07, 0.06], [0, 0.11], [0.07, 0.06], [0.055, -0.06], [0, -0.11], [-0.055, -0.06]], 0.024, 0.006), 0, 0.46, 0.2, -0.06, 0, 0);
    add('torso', 'gem', octaG(), 0, 0.46, 0.228, 0, 0, 0, 0.032, 0.044, 0.018);
    add('torso', 'trim', loftY([[0.26, 0.224, 0.16, 0.163], [0.3, 0.222, 0.158, 0.16]], 18, 1));
    add('torso', 'trim', loftY([[0.5, 0.256, 0.198, 0.17], [0.535, 0.272, 0.206, 0.176]], 18, 1));
  } else if (st === 'amethystrobe') {
    // Gold-trimmed placket down the robe front with a gold shoulder yoke and amethyst gem.
    add('torso', 'trim', boxG(0.035, 0.5, 0.02, 0.008), 0, 0.38, 0.2, -0.02, 0, 0);
    add('torso', 'trim', loftY([[0.56, 0.284, 0.208, 0.182], [0.61, 0.292, 0.19, 0.184]], 18, 1));
    for (const sx of [-1, 1]) add('torso', 'trim', plateGeo(LEAF.map(([x, y]) => [x, y] as [number, number]), 0.018, 0.005), sx * 0.12, 0.42, 0.2, -0.04, sx * 0.2, sx * 0.4, 1.1, 1.1, 1);
    add('torso', 'gem', octaG(), 0, 0.5, 0.216, 0, 0, 0, 0.034, 0.046, 0.018);
    add('torso', 'trim', torusG(0.05, 0.014, 14, 5), 0, 0.5, 0.190, 0, 0, 0, 1, 1, 1, { fit: { kind: 'clasp', label: 'chest-clasp', refs: [torsoRefGeo] } });
  } else if (st === 'bronzeleaf') {
    // Overlapping bronze and pale leaf plates across the breast.
    for (const sx of [-1, 1]) {
      add('torso', 'trim', plateGeo(LEAF.map(([x, y]) => [x * sx, y] as [number, number]), 0.02, 0.006), sx * 0.135, 0.28, 0.2, -0.06, sx * -0.25, sx * 0.35, 1.25, 1.25, 1);
      add('torso', 'metal', plateGeo(LEAF.map(([x, y]) => [x * sx, y] as [number, number]), 0.02, 0.006), sx * 0.105, 0.42, 0.205, -0.06, sx * -0.12, sx * 0.2, 1.15, 1.15, 1);
      add('torso', 'accent', plateGeo(LEAF.map(([x, y]) => [x * sx, y] as [number, number]), 0.018, 0.005), sx * 0.165, 0.46, 0.175, -0.04, sx * -0.5, sx * 0.6, 0.95, 0.95, 1);
    }
    add('torso', 'gem', octaG(), 0, 0.42, 0.216, 0, 0, 0, 0.03, 0.04, 0.016);
    add('torso', 'trim', loftY([[0.56, 0.282, 0.207, 0.18], [0.6, 0.286, 0.196, 0.182]], 18, 1));
  } else if (st === 'gloomcowl') {
    // Dark shoulder cloak with a gold clasp and a glowing purple sigil on the chest.
    add('torso', 'cloth', loftY([[0.55, 0.3, 0.22, 0.2], [0.62, 0.315, 0.215, 0.2], [0.685, 0.25, 0.175, 0.17], [0.74, 0.16, 0.135, 0.14]], 18, 4, 0, Math.PI * 2, { amp: 0.02, n: 7, phase: 0.4, hemWave: 0.02 }));
    add('torso', 'trim', torusG(0.05, 0.016, 14, 5), 0, 0.565, 0.176, 0.3, 0, 0, 1, 1, 0.8, { fit: { kind: 'clasp', label: 'chest-clasp', refs: [torsoRefGeo] } });
    add('torso', 'gem', octaG(), 0, 0.43, 0.206, 0, 0, 0, 0.03, 0.04, 0.016);
    add('torso', 'glow', octaG(), 0, 0.43, 0.218, 0, 0, 0, 0.018, 0.026, 0.01);
    add('torso', 'gem', octaG(), 0, 0.565, 0.228, 0, 0, 0, 0.022, 0.03, 0.014);
  } else if (st === 'fathomlight') {
    // Teal-gold breastplate with a gold wing crest, a big glowing teal chest gem and two glowing side eyes.
    for (const sx of [-1, 1]) {
      add('torso', 'trim', plateGeo(WING.map(([x, y]) => [x * sx, y] as [number, number]), 0.022, 0.006), sx * 0.06, 0.5, 0.19, -0.05, sx * -0.25, sx * 0.15, 1.0, 1.0, 1);
      add('torso', 'glow', octaG(), sx * 0.155, 0.56, 0.14, 0, 0, 0, 0.026, 0.038, 0.014);
      add('torso', 'trim', torusG(0.04, 0.012, 12, 4), sx * 0.155, 0.56, 0.13, 0, sx * 0.6, 0, 1, 1, 0.8);
      add('torso', 'glow', boxG(0.022, 0.26, 0.018, 0.006), sx * 0.085, 0.34, 0.204, 0, 0, sx * 0.16);
    }
    add('torso', 'gem', octaG(), 0, 0.48, 0.212, 0, 0, 0, 0.042, 0.058, 0.02);
    add('torso', 'trim', torusG(0.058, 0.018, 16, 5), 0, 0.48, 0.2, 0, 0, 0);
    add('torso', 'trim', loftY([[0.58, 0.288, 0.212, 0.184], [0.62, 0.29, 0.196, 0.184]], 18, 1));
  } else if (st === 'dawnrobe') {
    // White robe with a gold shoulder mantle, gold placket and a glowing sun disc on the breast.
    add('torso', 'trim', loftY([[0.55, 0.296, 0.222, 0.19], [0.62, 0.31, 0.212, 0.194], [0.69, 0.245, 0.172, 0.168], [0.745, 0.152, 0.13, 0.136]], 18, 4, 0, Math.PI * 2, { amp: 0.018, n: 8, phase: 0.4, hemWave: 0.022 }));
    add('torso', 'trim', boxG(0.032, 0.3, 0.02, 0.008), 0, 0.36, 0.2, -0.02, 0, 0);
    add('torso', 'trim', torusG(0.068, 0.02, 18, 5), 0, 0.47, 0.206, 0, 0, 0);
    add('torso', 'gem', octaG(), 0, 0.47, 0.212, 0, 0, 0, 0.038, 0.05, 0.018);
    add('torso', 'glow', octaG(), 0, 0.47, 0.226, 0, 0, 0, 0.022, 0.03, 0.012);
  } else if (st === 'squallfeather') {
    // White fur collar over grey-brown feathers with blue glow crackle on the chest.
    add('torso', 'accent', torusG(0.115, 0.062, 16, 6), 0, 0.63, 0.02, Math.PI / 2, 0, 0, 1.28, 1, 0.95);
    for (const sx of [-1, 1]) {
      add('torso', 'accent', sphereG(), sx * 0.2, 0.6, 0.05, 0, 0, 0, 0.09, 0.075, 0.095);
      add('torso', 'metal', flatGeo(FEATHER), sx * 0.13, 0.36, 0.2, -0.06, sx * -0.25, sx * 0.3, 1.15, 1.15, 1.1);
      add('torso', 'trim', flatGeo(FEATHER), sx * 0.115, 0.3, 0.205, -0.04, sx * -0.2, sx * 0.2, 0.95, 1.0, 1);
    }
    add('torso', 'gem', octaG(), 0, 0.46, 0.218, 0, 0, 0, 0.032, 0.044, 0.016);
    add('torso', 'trim', torusG(0.05, 0.016, 14, 5), 0, 0.46, 0.208, 0, 0, 0);
    bolts('torso', [[-0.2, 0.44, 0.13], [0.16, 0.5, 0.17]], 0.8);
  } else if (st === 'bloodmoon') {
    // White plate over black, black chest strap, red gem, white fur mantle and red spatter quads.
    add('torso', 'accent', torusG(0.125, 0.07, 18, 6), 0, 0.625, 0.0, Math.PI / 2, 0, 0, 1.26, 1, 1.0);
    for (const sx of [-1, 1]) add('torso', 'accent', sphereG(), sx * 0.215, 0.6, 0.06, 0, 0, 0, 0.1, 0.085, 0.105);
    add('torso', 'trim', boxG(0.032, 0.42, 0.02, 0.008), 0, 0.4, 0.2, -0.02, 0, 0.62);
    add('torso', 'trim', boxG(0.032, 0.42, 0.02, 0.008), 0, 0.4, 0.2, -0.02, 0, -0.62);
    add('torso', 'metal', plateGeo([[-0.07, 0.05], [0, 0.1], [0.07, 0.05], [0.05, -0.06], [0, -0.1], [-0.05, -0.06]], 0.022, 0.006), 0, 0.43, 0.202, -0.06, 0, 0);
    add('torso', 'gem', octaG(), 0, 0.43, 0.228, 0, 0, 0, 0.034, 0.048, 0.018);
    for (const [x, y, sc] of [[-0.17, 0.33, 0.5], [0.14, 0.52, 0.42], [0.19, 0.36, 0.55], [-0.1, 0.56, 0.4]] as [number, number, number][]) add('torso', 'glow', flatGeo([[0, 0.05], [0.045, 0.03], [0.06, -0.04], [0.02, -0.055], [-0.03, 0.0]]), x, y, 0.205, -0.05, 0, 0.3, sc, sc, 1);
    for (const sx of [-1, 1]) add('torso', 'metal', coneG(0.028, 0.12, 6), sx * 0.27, 0.56, 0.0, 0, 0, sx * -0.9);
  } else if (st === 'sunforged') {
    // Gold plate with a red tabard strip down the breast, gold collar rings and a red gem.
    add('torso', 'cloth', plateGeo([[-0.09, 0.2], [0.09, 0.2], [0.085, 0.0], [0, -0.12], [-0.085, 0.0]], 0.02, 0.006), 0, 0.42, 0.2, -0.06, 0, 0);
    for (const sx of [-1, 1]) {
      add('torso', 'trim', boxG(0.026, 0.34, 0.02, 0.008), sx * 0.11, 0.42, 0.198, 0, 0, sx * 0.3);
      add('torso', 'trim', torusG(0.045, 0.014, 14, 5), sx * 0.17, 0.52, 0.145, 0, sx * 0.8, 0);
    }
    add('torso', 'gem', octaG(), 0, 0.47, 0.228, 0, 0, 0, 0.036, 0.05, 0.018);
    add('torso', 'trim', loftY([[0.57, 0.286, 0.208, 0.182], [0.61, 0.29, 0.194, 0.182]], 18, 1));
  } else if (st === 'duskglass') {
    // Violet-blue plate with glowing blue trim lines and a blue chest gem.
    for (const sx of [-1, 1]) {
      add('torso', 'glow', boxG(0.022, 0.34, 0.02, 0.006), sx * 0.1, 0.43, 0.203, 0, 0, sx * 0.18);
      add('torso', 'trim', plateGeo([[-0.05, 0], [0, 0.06], [0.05, 0], [0, -0.05]], 0.02, 0.005), sx * 0.165, 0.44, 0.19, -0.04, 0, sx * 0.3);
      add('torso', 'metal', sphereG(), sx * 0.12, 0.3, 0.165, 0, 0, 0, 0.085, 0.07, 0.05);
    }
    add('torso', 'glow', torusG(0.052, 0.012, 16, 4), 0, 0.49, 0.208, 0, 0, 0);
    add('torso', 'gem', octaG(), 0, 0.49, 0.212, 0, 0, 0, 0.034, 0.046, 0.018);
    add('torso', 'glow', loftY([[0.58, 0.29, 0.212, 0.184], [0.605, 0.292, 0.198, 0.184]], 18, 1));
  } else if (st === 'twilightmasque') {
    // White plate with gold Y trim, gold collar and a big purple gem.
    for (const sx of [-1, 1]) add('torso', 'trim', boxG(0.03, 0.24, 0.02, 0.008), sx * 0.11, 0.45, 0.202, 0, 0, sx * 0.62);
    add('torso', 'trim', boxG(0.03, 0.26, 0.02, 0.008), 0, 0.33, 0.202, -0.03, 0, 0);
    add('torso', 'trim', torusG(0.06, 0.02, 16, 5), 0, 0.46, 0.2, 0, 0, 0);
    add('torso', 'gem', octaG(), 0, 0.46, 0.214, 0, 0, 0, 0.04, 0.056, 0.02);
    add('torso', 'trim', loftY([[0.56, 0.296, 0.224, 0.192], [0.625, 0.308, 0.212, 0.192], [0.69, 0.24, 0.17, 0.166]], 18, 3, 0, Math.PI * 2, { amp: 0.016, n: 6, phase: 0.3 }));
  } else {
    // Thunderwrack: dark plate with a cream tabard strip, grey trim and blue lightning on the chest.
    add('torso', 'cloth', plateGeo([[-0.085, 0.22], [0.085, 0.22], [0.08, 0.0], [0, -0.13], [-0.08, 0.0]], 0.02, 0.006), 0, 0.4, 0.202, -0.06, 0, 0);
    for (const sx of [-1, 1]) {
      add('torso', 'trim', boxG(0.026, 0.36, 0.02, 0.008), sx * 0.13, 0.42, 0.19, 0, 0, sx * 0.24);
      add('torso', 'metal', plateGeo(SPIKEP.map(([x, y]) => [x * sx, y] as [number, number]), 0.024, 0.006), sx * 0.19, 0.5, 0.15, -0.05, sx * -0.55, sx * -0.5, 0.9, 0.9, 1);
    }
    add('torso', 'gem', octaG(), 0, 0.5, 0.218, 0, 0, 0, 0.032, 0.044, 0.018);
    bolts('torso', [[-0.17, 0.36, 0.18], [0.19, 0.46, 0.16], [-0.06, 0.56, 0.17]], 0.9);
  }

  // ---- ARMS (arm-local space): cloth sleeve, pauldron and the set's shoulder feature
  for (const [part, sx] of [['arm_l', -1], ['arm_r', 1]] as [ArmorPiece, number][]) {
    sleeve(add, part, 'cloth', UPPER_ARM, 14, 8);
    add(part, 'cloth', shoulderBallG(), 0, 0, 0, 0, 0, 0, 0.112, 0.07, 0.112);
    const ring = (r: number, y: number, rz = sx * -0.16, t = 0.018): void => { add(part, 'trim', torusG(r, t, 16, 5), sx * 0.02, y, 0, Math.PI / 2, 0, rz, 1, 1, 0.95); };
    const puff = (x: number, y: number, z: number, a: number, b: number, c: number, key: ArmorMatKey = 'metal', rot = sx * -0.14): void => { add(part, key, sphereG(), x, y, z, 0, 0, rot, a, b, c); };
    const gemS = (x: number, y: number, z: number, sc = 1): void => { add(part, 'gem', octaG(), x, y, z, 0, 0, 0, 0.028 * sc, 0.038 * sc, 0.016 * sc); };
    if (st === 'stormfang') {
      // Blade-shaped dark pauldrons with red edges, a claw ring and a blue wisp gem.
      puff(sx * 0.015, -0.03, 0, 0.15, 0.105, 0.15);
      add(part, 'metal', plateGeo(BLADE.map(([x, y]) => [x * sx, y] as [number, number]), 0.034, 0.008), sx * 0.1, 0.0, -0.02, 0.05, sx * -0.5, sx * -0.75, 1.25, 1.25, 1);
      add(part, 'trim', plateGeo(BLADE.map(([x, y]) => [x * sx, y] as [number, number]), 0.026, 0.006), sx * 0.05, 0.03, -0.07, 0.1, sx * -0.2, sx * -0.35, 1.05, 1.05, 1);
      add(part, 'metal', plateGeo(BLADE.map(([x, y]) => [x * sx, y] as [number, number]), 0.026, 0.006), sx * 0.13, -0.08, 0.03, 0.1, sx * -0.4, sx * -1.25, 1.0, 1.0, 1);
      add(part, 'trim', torusG(0.1, 0.018, 16, 5), sx * 0.02, -0.09, 0, Math.PI / 2, 0, sx * -0.2);
      gemS(sx * 0.04, -0.025, 0.145);
      bolts(part, [[sx * 0.12, 0.06, -0.07]], 0.85);
    } else if (st === 'crimsonherald') {
      // Gold crest pauldrons over the red mantle with an ember gem.
      puff(sx * 0.015, -0.03, 0, 0.15, 0.105, 0.15);
      add(part, 'cloth', sphereG(), sx * 0.03, -0.075, 0.01, 0, 0, sx * -0.2, 0.135, 0.07, 0.13);
      ring(0.125, -0.08);
      add(part, 'trim', plateGeo(HORN.map(([x, y]) => [x * sx, y] as [number, number]), 0.03, 0.008), sx * 0.07, 0.0, -0.03, 0.1, sx * -0.5, sx * -0.5, 1.0, 1.0, 1);
      add(part, 'trim', plateGeo(HORN.map(([x, y]) => [x * sx, y] as [number, number]), 0.026, 0.007), sx * 0.14, -0.04, -0.02, 0.1, sx * -0.8, sx * -0.9, 0.8, 0.8, 1);
      gemS(sx * 0.03, -0.02, 0.15);
      add(part, 'glow', flatGeo(FLAME), sx * 0.1, 0.06, -0.06, 0.1, sx * 0.9, 0, 0.75, 0.75, 0.75);
    } else if (st === 'dragonscale') {
      // Round layered scale pauldrons: three overlapping shells with bronze rims.
      puff(sx * 0.015, -0.028, 0, 0.15, 0.11, 0.15);
      add(part, 'trim', sphereG(), sx * 0.05, -0.07, 0, 0, 0, sx * -0.25, 0.135, 0.075, 0.14);
      add(part, 'metal', sphereG(), sx * 0.06, -0.11, 0, 0, 0, sx * -0.32, 0.12, 0.06, 0.125);
      ring(0.118, -0.075, sx * -0.2, 0.014);
      for (let i = 0; i < 3; i++) add(part, i === 1 ? 'metal' : 'trim', plateGeo([[-0.05, 0.05], [0, 0.068], [0.05, 0.05], [0.04, -0.03], [0, -0.07], [-0.04, -0.03]], 0.016, 0.004), sx * (0.03 + i * 0.06), -0.02 + i * 0.012, 0.12 - i * 0.04, -0.1, sx * (0.3 + i * 0.25), sx * (-0.2 - i * 0.2), 1.05, 1.05, 1);
      gemS(sx * 0.035, -0.035, 0.155);
      add(part, 'trim', coneG(0.022, 0.12, 6), sx * 0.1, 0.09, -0.05, 0.15, 0, sx * -0.6);
    } else if (st === 'prismfeather') {
      // Shoulder fan of violet, teal, rose and glowing amber feathers.
      puff(sx * 0.02, -0.04, 0, 0.12, 0.08, 0.125, 'metal');
      feathers(part, 'cloth', [[sx * 0.06, 0.0, -0.03, 0.1, sx * 0.35, sx * -0.35, 1.25], [sx * 0.12, -0.02, -0.05, 0.1, sx * 0.7, sx * -0.55, 1.05], [sx * 0.15, -0.07, -0.04, 0.1, sx * 1.0, sx * -0.8, 0.9]]);
      feathers(part, 'accent', [[sx * 0.03, 0.03, 0.0, 0.12, sx * 0.15, sx * -0.15, 1.3], [sx * 0.09, 0.02, -0.08, 0.12, sx * 0.5, sx * -0.4, 1.1]]);
      feathers(part, 'trim', [[sx * 0.08, -0.06, 0.06, 0.05, sx * 0.4, sx * -0.5, 0.95], [sx * 0.02, -0.06, 0.08, 0.0, sx * 0.2, sx * -0.2, 0.9]]);
      feathers(part, 'glow', [[sx * 0.11, -0.03, -0.02, 0.1, sx * 0.6, sx * -0.6, 0.98]]);
      feathers(part, 'glow', [[sx * 0.05, 0.04, -0.1, 0.15, sx * 0.3, sx * -0.2, 1.0]]);
      gemS(sx * 0.03, -0.03, 0.13, 1.1);
    } else if (st === 'tidegold') {
      // Layered gold pauldron: gold shell over navy, gold crest plate and gem.
      puff(sx * 0.015, -0.03, 0, 0.145, 0.1, 0.145);
      add(part, 'trim', sphereG(), sx * 0.04, -0.065, 0, 0, 0, sx * -0.22, 0.135, 0.075, 0.14);
      ring(0.122, -0.08, sx * -0.18, 0.02);
      add(part, 'trim', plateGeo([[-0.07, 0.0], [0, 0.06], [0.07, 0.0], [0.05, -0.07], [0, -0.1], [-0.05, -0.07]], 0.024, 0.006), sx * 0.04, -0.03, 0.142, -0.15, 0, 0);
      add(part, 'trim', coneG(0.024, 0.14, 6), sx * 0.09, 0.08, -0.04, 0.1, 0, sx * -0.55);
      gemS(sx * 0.04, -0.03, 0.156);
      add(part, 'trim', boxG(0.14, 0.03, 0.018, 0.006), sx * 0.05, -0.16, 0.115, 0, 0, sx * -0.3);
    } else if (st === 'amethystrobe') {
      // Purple robe shoulders with gold trim and an amethyst crystal on the sleeve.
      add(part, 'cloth', sphereG(), sx * 0.018, -0.045, 0, 0, 0, sx * -0.16, 0.162, 0.096, 0.155);
      ring(0.128, -0.085, sx * -0.16, 0.016);
      add(part, 'trim', torusG(0.06, 0.016, 14, 5), sx * 0.02, -0.03, 0.13, -0.1, sx * 0.25, 0);
      add(part, 'gem', octaG(), sx * 0.1, -0.02, 0.06, 0, 0, sx * -0.4, 0.026, 0.05, 0.026);
      gemS(sx * 0.03, -0.03, 0.148);
      add(part, 'glow', flatGeo(FLAME), sx * 0.09, 0.04, -0.06, 0.1, sx * 0.6, 0, 0.62, 0.62, 0.62);
    } else if (st === 'bronzeleaf') {
      // Bronze leaf pauldrons: a fan of bronze and pale leaves over a dark cap.
      puff(sx * 0.015, -0.03, 0, 0.145, 0.1, 0.145);
      for (const [key, dx, dz, ry, rz, sc] of [['trim', 0.07, 0.0, -0.45, -1.0, 1.15], ['metal', 0.11, -0.03, -0.8, -1.35, 1.0], ['accent', 0.04, 0.02, -0.2, -0.55, 1.0]] as [ArmorMatKey, number, number, number, number, number][]) {
        add(part, key, plateGeo(LEAF.map(([x, y]) => [x * sx, y] as [number, number]), 0.022, 0.006), sx * dx, -0.02, dz, 0.08, sx * ry, sx * rz, sc, sc, 1);
      }
      ring(0.12, -0.085, sx * -0.16, 0.014);
      gemS(sx * 0.03, -0.03, 0.148);
    } else if (st === 'gloomcowl') {
      // Dark cloak shoulders with a ragged cloth short cape and a gold clasp.
      add(part, 'cloth', sphereG(), sx * 0.03, -0.04, 0, 0, 0, sx * -0.18, 0.165, 0.095, 0.16);
      add(part, 'cloth', loftY([[-0.2, 0.1, 0.1, 0.1], [-0.08, 0.112, 0.11, 0.108], [0.0, 0.09, 0.088, 0.088]], 12, 4, 0, Math.PI * 2, { amp: 0.06, n: 6, phase: 0.4, hemWave: 0.035 }), sx * 0.04, -0.02, 0.0, 0, 0, sx * 0.14);
      add(part, 'trim', torusG(0.052, 0.014, 14, 5), sx * 0.03, -0.02, 0.135, -0.12, sx * 0.25, 0);
      add(part, 'metal', coneG(0.03, 0.14, 6), sx * 0.09, 0.05, -0.05, 0.1, 0, sx * -0.5);
      gemS(sx * 0.03, -0.03, 0.15);
    } else if (st === 'fathomlight') {
      // Gold wing-crest pauldrons with a glowing teal eye gem and teal glow strip.
      puff(sx * 0.015, -0.03, 0, 0.145, 0.1, 0.145);
      for (let i = 0; i < 3; i++) add(part, 'trim', plateGeo(WING.map(([x, y]) => [x * sx, y] as [number, number]), 0.024, 0.006), sx * 0.07, 0.04 + i * 0.02, -0.04 - i * 0.02, 0.05, sx * -0.6, sx * (-0.5 - i * 0.28), 0.72 - i * 0.08, 0.8 - i * 0.08, 1);
      ring(0.122, -0.08, sx * -0.18, 0.018);
      add(part, 'glow', octaG(), sx * 0.075, -0.02, 0.12, 0, 0, 0, 0.032, 0.048, 0.016);
      add(part, 'glow', boxG(0.02, 0.16, 0.018, 0.006), sx * 0.135, -0.1, 0.03, 0, 0, sx * -0.2);
      gemS(sx * 0.03, -0.03, 0.148);
    } else if (st === 'dawnrobe') {
      // Gold mantle cap over the white robe with a glowing sun disc on the shoulder.
      add(part, 'cloth', sphereG(), sx * 0.018, -0.045, 0, 0, 0, sx * -0.16, 0.162, 0.096, 0.155);
      add(part, 'trim', sphereG(), sx * 0.028, -0.025, 0, 0, 0, sx * -0.16, 0.148, 0.078, 0.146);
      ring(0.132, -0.085, sx * -0.16, 0.018);
      add(part, 'trim', torusG(0.05, 0.016, 16, 5), sx * 0.03, -0.025, 0.128, -0.3, sx * 0.2, 0);
      add(part, 'gem', octaG(), sx * 0.03, -0.025, 0.142, 0, 0, 0, 0.028, 0.038, 0.016);
      for (const fx of [-1, 1]) add(part, 'trim', coneG(0.02, 0.1, 6), sx * 0.1, 0.07, -0.02 + fx * 0.04, 0, 0, sx * -0.6);
    } else if (st === 'squallfeather') {
      // Big feather mantle: white feathers with blue tips over a grey fur shoulder.
      add(part, 'metal', sphereG(), sx * 0.015, -0.035, 0, 0, 0, sx * -0.14, 0.15, 0.1, 0.15);
      add(part, 'trim', sphereG(), sx * 0.04, -0.08, 0, 0, 0, sx * -0.22, 0.135, 0.07, 0.135);
      feathers(part, 'accent', [[sx * 0.07, 0.0, -0.03, 0.08, sx * 0.4, sx * -0.45, 1.35], [sx * 0.12, -0.02, -0.05, 0.1, sx * 0.75, sx * -0.65, 1.2], [sx * 0.15, -0.07, -0.04, 0.1, sx * 1.0, sx * -0.95, 1.05], [sx * 0.03, 0.04, -0.02, 0.12, sx * 0.2, sx * -0.2, 1.4], [sx * 0.09, -0.1, 0.03, 0.05, sx * 0.5, sx * -0.7, 1.0]]);
      feathers(part, 'glow', [[sx * 0.08, 0.04, -0.1, 0.14, sx * 0.45, sx * -0.45, 1.05], [sx * 0.14, 0.0, -0.1, 0.14, sx * 0.8, sx * -0.6, 0.9]]);
      feathers(part, 'cloth', [[sx * 0.06, -0.04, 0.06, 0.02, sx * 0.4, sx * -0.55, 0.9]]);
      add(part, 'accent', torusG(0.085, 0.028, 14, 5), 0, -0.12, 0, Math.PI / 2, 0, 0, 1, 1, 0.95);
      gemS(sx * 0.03, -0.04, 0.148);
    } else if (st === 'bloodmoon') {
      // White fur over white plate with black spikes and a red-drop glow gem.
      puff(sx * 0.015, -0.03, 0, 0.15, 0.105, 0.15);
      add(part, 'accent', sphereG(), sx * 0.03, -0.075, 0.02, 0, 0, sx * -0.2, 0.14, 0.07, 0.135);
      for (let i = 0; i < 3; i++) add(part, 'trim', coneG(0.026, 0.16 - i * 0.02, 6), sx * (0.05 + i * 0.04), 0.06 + i * 0.01, -0.02 - i * 0.03, 0.1, 0, sx * (-0.45 - i * 0.22));
      ring(0.125, -0.085, sx * -0.16, 0.016);
      add(part, 'trim', plateGeo([[-0.06, 0.02], [0, 0.065], [0.06, 0.02], [0.045, -0.065], [0, -0.09], [-0.045, -0.065]], 0.022, 0.006), sx * 0.03, -0.035, 0.136, -0.15, 0, 0);
      gemS(sx * 0.03, -0.03, 0.156);
      add(part, 'glow', octaG(), sx * 0.11, -0.16, 0.1, 0, 0, 0, 0.018, 0.026, 0.01);
    } else if (st === 'sunforged') {
      // Gold jagged pauldrons: a fan of gold spikes and blade plates with a red gem.
      puff(sx * 0.015, -0.03, 0, 0.155, 0.11, 0.155);
      add(part, 'trim', sphereG(), sx * 0.045, -0.07, 0, 0, 0, sx * -0.22, 0.14, 0.075, 0.145);
      for (let i = 0; i < 3; i++) add(part, 'trim', plateGeo(BLADE.map(([x, y]) => [x * sx, y] as [number, number]), 0.026, 0.007), sx * (0.06 + i * 0.04), 0.02 + i * 0.01, -0.02 - i * 0.03, 0.08, sx * (-0.5 - i * 0.2), sx * (-0.4 - i * 0.3), 0.92 - i * 0.08, 0.92 - i * 0.08, 1);
      add(part, 'metal', plateGeo(BLADE.map(([x, y]) => [x * sx, y] as [number, number]), 0.026, 0.007), sx * 0.1, -0.09, 0.03, 0.1, sx * -0.4, sx * -1.15, 0.9, 0.9, 1);
      ring(0.13, -0.085, sx * -0.16, 0.02);
      gemS(sx * 0.035, -0.025, 0.158, 1.1);
    } else if (st === 'duskglass') {
      // Violet-blue layered spikes with a glowing blue shard and gem.
      puff(sx * 0.015, -0.03, 0, 0.15, 0.105, 0.15);
      add(part, 'metal', plateGeo(SPIKEP.map(([x, y]) => [x * sx, y] as [number, number]), 0.03, 0.008), sx * 0.08, 0.0, -0.03, 0.08, sx * -0.5, sx * -0.55, 1.15, 1.15, 1);
      add(part, 'accent', plateGeo(SPIKEP.map(([x, y]) => [x * sx, y] as [number, number]), 0.028, 0.007), sx * 0.13, -0.04, -0.03, 0.08, sx * -0.8, sx * -0.9, 0.95, 0.95, 1);
      add(part, 'trim', plateGeo(HORN.map(([x, y]) => [x * sx, y] as [number, number]), 0.024, 0.006), sx * 0.02, 0.03, -0.07, 0.12, sx * -0.1, sx * -0.25, 0.9, 0.9, 1);
      ring(0.124, -0.08, sx * -0.18, 0.018);
      add(part, 'glow', flatGeo(SHARD), sx * 0.125, -0.05, 0.06, 0.1, sx * 0.9, sx * 0.4, 0.62, 0.62, 0.62);
      gemS(sx * 0.03, -0.03, 0.148, 1.1);
      add(part, 'glow', boxG(0.018, 0.14, 0.018, 0.006), sx * 0.135, -0.16, 0.03, 0, 0, sx * -0.16);
    } else if (st === 'twilightmasque') {
      // Big white-gold spiked pauldrons with gold ridge, purple gem and purple cloth fringe.
      puff(sx * 0.015, -0.03, 0, 0.175, 0.12, 0.17);
      add(part, 'trim', sphereG(), sx * 0.05, -0.075, 0, 0, 0, sx * -0.24, 0.16, 0.08, 0.16);
      add(part, 'trim', plateGeo(BLADE.map(([x, y]) => [x * sx, y] as [number, number]), 0.03, 0.008), sx * 0.09, 0.01, -0.02, 0.06, sx * -0.5, sx * -0.6, 1.25, 1.25, 1);
      add(part, 'trim', plateGeo(BLADE.map(([x, y]) => [x * sx, y] as [number, number]), 0.026, 0.007), sx * 0.145, -0.05, -0.02, 0.06, sx * -0.85, sx * -1.0, 1.0, 1.0, 1);
      ring(0.15, -0.09, sx * -0.18, 0.02);
      add(part, 'cloth', loftY([[-0.16, 0.075, 0.072, 0.072], [-0.06, 0.085, 0.082, 0.08], [0.0, 0.065, 0.062, 0.062]], 12, 3, 0, Math.PI * 2, { amp: 0.05, n: 6, phase: 0.3, hemWave: 0.02 }), sx * 0.03, -0.02, 0, 0, 0, sx * 0.12);
      gemS(sx * 0.045, -0.03, 0.17, 1.25);
    } else {
      // Thunderwrack: huge dark spiked shoulders with blue lightning crackle.
      puff(sx * 0.015, -0.03, 0, 0.16, 0.115, 0.16);
      for (let i = 0; i < 3; i++) add(part, 'metal', coneG(0.036 - i * 0.004, 0.24 - i * 0.03, 6), sx * (0.07 + i * 0.045), 0.07 + i * 0.01, -0.03 - i * 0.025, 0.1, 0, sx * (-0.45 - i * 0.25));
      add(part, 'metal', plateGeo(BLADE.map(([x, y]) => [x * sx, y] as [number, number]), 0.03, 0.008), sx * 0.12, -0.06, 0.02, 0.08, sx * -0.5, sx * -1.05, 1.1, 1.1, 1);
      add(part, 'accent', plateGeo(BLADE.map(([x, y]) => [x * sx, y] as [number, number]), 0.026, 0.007), sx * 0.06, 0.02, 0.06, 0.02, sx * -0.25, sx * -0.4, 0.95, 0.95, 1);
      ring(0.13, -0.085, sx * -0.16, 0.018);
      gemS(sx * 0.035, -0.025, 0.155, 1.1);
      bolts(part, [[sx * 0.11, 0.08, -0.07], [sx * 0.04, 0.0, 0.12]], 0.9);
    }
  }

  // ---- FOREARMS (fore-local space; armor sits on the rig's forward-shifted forearm centreline)
  for (const [part, sx] of [['fore_l', -1], ['fore_r', 1]] as [ArmorPiece, number][]) {
    const fadd = (key: ArmorMatKey | 'gem', geo: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx3 = 1, sy3 = sx3, sz3 = sx3): void =>
      add(part, key, geo, x, y, z + 0.01, rx, ry, rz, sx3, sy3, sz3);
    add(part, foreKey, loftY(FOREARM, 12, 6));
    const band = (y: number, r: number, t = 0.013): void => { fadd('trim', torusG(r, t, 14, 5), 0, y, 0.004, Math.PI / 2, 0, 0, 1, 1, 0.95); };
    const bracer = (pile: number): void => {
      fadd('metal', loftY([[-0.37, 0.056 + pile, 0.06 + pile, 0.054 + pile], [-0.32, 0.064 + pile, 0.07 + pile, 0.062 + pile], [-0.2, 0.077 + pile, 0.086 + pile, 0.074 + pile], [-0.06, 0.084 + pile, 0.092 + pile, 0.082 + pile], [-0.01, 0.08 + pile, 0.086 + pile, 0.078 + pile]], 14, 6));
      band(-0.035, 0.07 + pile); band(-0.33, 0.062 + pile, 0.012);
    };
    const vambGem = (x = 0.058, y = -0.17): void => { fadd('gem', octaG(), sx * x, y, 0.086, 0, 0, 0, 0.024, 0.032, 0.014); };
    if (st === 'stormfang') {
      bracer(0.006); fadd('trim', plateGeo(TASSET.map(([x, y]) => [x * sx, y] as [number, number]), 0.02, 0.004), sx * 0.05, -0.14, 0.055, 0, sx * 0.9, 0, 0.58, 1.2, 1); vambGem();
      fadd('trim', coneG(0.022, 0.12, 6), sx * 0.06, -0.3, 0.03, 0, 0, sx * -0.5);
    } else if (st === 'crimsonherald') {
      fadd('trim', loftY([[-0.36, 0.062, 0.068, 0.06], [-0.26, 0.076, 0.082, 0.074], [-0.12, 0.092, 0.098, 0.09], [-0.01, 0.086, 0.09, 0.082]], 14, 5));
      band(-0.33, 0.066); band(-0.04, 0.076, 0.014); vambGem(0.06, -0.16);
    } else if (st === 'dragonscale') {
      bracer(0.005); vambGem();
      for (let i = 0; i < 3; i++) fadd(i % 2 ? 'metal' : 'trim', plateGeo([[-0.04, 0.04], [0, 0.055], [0.04, 0.04], [0.03, -0.025], [0, -0.055], [-0.03, -0.025]], 0.014, 0.004), sx * 0.05, -0.07 - i * 0.085, 0.07, 0, sx * 0.9, 0, 1, 1, 1);
    } else if (st === 'prismfeather') {
      band(-0.04, 0.07); band(-0.34, 0.062, 0.012); vambGem(0.055);
      for (let i = 0; i < 3; i++) fadd(i === 1 ? 'glow' : 'accent', flatGeo(FEATHER), sx * 0.075, -0.06 - i * 0.03, 0.015, 0.1, sx * 0.9, sx * (0.45 + i * 0.15), 0.6, 0.6, 0.6);
    } else if (st === 'tidegold') {
      bracer(0.008); vambGem(0.062, -0.16);
      fadd('trim', boxG(0.03, 0.24, 0.016, 0.006), sx * 0.062, -0.16, 0.035, 0, sx * 0.95, 0);
      fadd('trim', torusG(0.06, 0.014, 14, 5), sx * 0.058, -0.17, 0.07, 0, sx * 0.9, 0);
    } else if (st === 'amethystrobe') {
      fadd('trim', torusG(0.066, 0.016, 14, 5), 0, -0.345, 0.006, Math.PI / 2, 0, 0, 1, 1, 0.95);
      fadd('trim', torusG(0.074, 0.014, 16, 5), 0, -0.045, 0.004, Math.PI / 2, 0, 0, 1, 1, 0.95);
      fadd('trim', loftY([[-0.16, 0.084, 0.088, 0.082], [-0.04, 0.09, 0.094, 0.086], [-0.01, 0.086, 0.09, 0.082]], 14, 2)); vambGem(0.072, -0.16);
      fadd('gem', octaG(), sx * 0.08, -0.16, 0.03, 0, 0, 0, 0.02, 0.04, 0.02);
    } else if (st === 'bronzeleaf') {
      bracer(0.005);
      fadd('trim', plateGeo(LEAF.map(([x, y]) => [x * sx, y] as [number, number]), 0.018, 0.005), sx * 0.07, -0.3, 0.03, 0.05, sx * 0.9, 0, 0.62, 0.62, 1);
      fadd('accent', plateGeo(LEAF.map(([x, y]) => [x * sx, y] as [number, number]), 0.018, 0.005), sx * 0.07, -0.13, 0.035, 0.05, sx * 0.9, 0, 0.62, 0.62, 1);
      vambGem();
    } else if (st === 'gloomcowl') {
      fadd('trim', torusG(0.066, 0.016, 14, 5), 0, -0.345, 0.006, Math.PI / 2, 0, 0, 1, 1, 0.95);
      fadd('trim', torusG(0.074, 0.014, 16, 5), 0, -0.045, 0.004, Math.PI / 2, 0, 0, 1, 1, 0.95);
      fadd('accent', loftY([[-0.36, 0.06, 0.064, 0.058], [-0.25, 0.074, 0.078, 0.07], [-0.14, 0.092, 0.096, 0.088]], 14, 4));
      vambGem(0.07, -0.16); fadd('glow', flatGeo(FLAME), sx * 0.08, -0.3, 0.02, 0, sx * 0.9, 0, 0.45, 0.45, 0.45);
    } else if (st === 'fathomlight') {
      bracer(0.007); band(-0.2, 0.074, 0.012); vambGem(0.062, -0.16);
      fadd('glow', boxG(0.018, 0.2, 0.018, 0.006), sx * 0.068, -0.16, 0.045, 0, sx * 0.95, 0);
      fadd('glow', flatGeo(FLAME), sx * 0.078, -0.3, 0.02, 0, sx * 0.9, 0, 0.42, 0.42, 0.42);
    } else if (st === 'dawnrobe') {
      fadd('trim', torusG(0.066, 0.016, 14, 5), 0, -0.345, 0.006, Math.PI / 2, 0, 0, 1, 1, 0.95);
      fadd('trim', torusG(0.076, 0.018, 16, 5), 0, -0.05, 0.004, Math.PI / 2, 0, 0, 1, 1, 0.95);
      fadd('trim', loftY([[-0.34, 0.064, 0.07, 0.062], [-0.28, 0.07, 0.076, 0.066], [-0.03, 0.08, 0.084, 0.076]], 14, 3)); vambGem(0.072, -0.16);
      fadd('gem', octaG(), sx * 0.08, -0.16, 0.03, 0, 0, 0, 0.022, 0.036, 0.02);
    } else if (st === 'squallfeather') {
      fadd('accent', torusG(0.07, 0.03, 14, 6), 0, -0.35, 0.006, Math.PI / 2, 0, 0, 1, 1, 0.95);
      fadd('metal', loftY([[-0.34, 0.062, 0.068, 0.06], [-0.26, 0.07, 0.076, 0.068], [-0.12, 0.084, 0.09, 0.08], [-0.01, 0.08, 0.086, 0.078]], 14, 5));
      band(-0.06, 0.072, 0.014); vambGem(0.064, -0.17);
      fadd('glow', flatGeo(FLAME), sx * 0.08, -0.28, 0.02, 0, sx * 0.9, 0, 0.44, 0.44, 0.44);
      fadd('glow', octaG(), sx * 0.075, -0.06, 0.03, 0, 0, 0, 0.016, 0.04, 0.014);
    } else if (st === 'bloodmoon') {
      fadd('trim', loftY([[-0.37, 0.058, 0.062, 0.056], [-0.32, 0.066, 0.072, 0.062], [-0.2, 0.08, 0.088, 0.076], [-0.06, 0.086, 0.094, 0.084], [-0.01, 0.082, 0.088, 0.08]], 14, 6));
      band(-0.035, 0.072); band(-0.33, 0.064, 0.012);
      fadd('accent', torusG(0.072, 0.026, 14, 6), 0, -0.352, 0.008, Math.PI / 2, 0, 0, 1, 1, 0.95);
      vambGem(0.062, -0.16); fadd('glow', octaG(), sx * 0.075, -0.24, 0.05, 0, 0, 0, 0.016, 0.026, 0.01);
    } else if (st === 'sunforged') {
      bracer(0.009); band(-0.2, 0.076, 0.012); vambGem(0.064, -0.16, );
      fadd('trim', plateGeo(SPIKEP.map(([x, y]) => [x * sx, y] as [number, number]), 0.024, 0.006), sx * 0.05, -0.12, 0.07, 0, sx * 0.9, 0, 0.8, 0.8, 1);
      fadd('glow', flatGeo(FLAME), sx * 0.078, -0.3, 0.02, 0, sx * 0.9, 0, 0.4, 0.4, 0.4);
    } else if (st === 'duskglass') {
      band(-0.04, 0.07); band(-0.34, 0.062, 0.012);
      fadd('metal', loftY([[-0.34, 0.062, 0.068, 0.06], [-0.26, 0.07, 0.078, 0.068], [-0.1, 0.088, 0.094, 0.086], [-0.01, 0.084, 0.09, 0.082]], 14, 5));
      fadd('glow', boxG(0.02, 0.24, 0.018, 0.006), sx * 0.068, -0.17, 0.04, 0, sx * 0.95, 0); vambGem(0.066, -0.17);
      fadd('glow', flatGeo(SHARD), sx * 0.08, -0.26, 0.02, 0, sx * 0.9, sx * 0.6, 0.55, 0.55, 0.55);
    } else if (st === 'twilightmasque') {
      fadd('metal', loftY([[-0.35, 0.06, 0.065, 0.058], [-0.28, 0.068, 0.074, 0.066], [-0.14, 0.082, 0.088, 0.078], [-0.01, 0.08, 0.086, 0.078]], 14, 5));
      band(-0.04, 0.074, 0.014); band(-0.31, 0.064, 0.012); vambGem(0.064, -0.16, );
      fadd('trim', plateGeo([[-0.04, 0.02], [0.04, 0.02], [0.03, -0.22], [0, -0.28], [-0.03, -0.22]], 0.02, 0.004), sx * 0.05, -0.14, 0.06, 0, sx * 0.9, 0);
    } else {
      // Thunderwrack: dark bracer with grey bands, cream cuff and blue crackle.
      bracer(0.008); vambGem(0.062, -0.16);
      fadd('cloth', torusG(0.072, 0.024, 14, 6), 0, -0.352, 0.008, Math.PI / 2, 0, 0, 1, 1, 0.95);
      bolts(part, [[sx * 0.07, -0.26, 0.04]], 0.7);
      fadd('trim', coneG(0.022, 0.13, 6), sx * 0.06, -0.3, 0.03, 0, 0, sx * -0.5);
    }
  }

  // ---- LEGS (leg-local space)
  for (const [part, sx] of [['leg_l', -1], ['leg_r', 1]] as [ArmorPiece, number][]) {
    sleeve(add, part, thighKey, THIGH, 14, 8);
    const cuisse = (key: ArmorMatKey = 'metal'): void => {
      add(part, key, loftY([[-0.42, 0.082, 0.09, 0.08], [-0.34, 0.094, 0.1, 0.088], [-0.2, 0.112, 0.115, 0.1], [-0.06, 0.112, 0.11, 0.1], [0.02, 0.094, 0.098, 0.086]], 14, 6, -0.85, 1.7));
      add(part, 'trim', plateGeo([[-0.05, 0.02], [0.05, 0.02], [0.045, -0.3], [0, -0.4], [-0.045, -0.3]], 0.022, 0.005), sx * 0.115, -0.06, 0.03, 0, sx * 0.2, 0);
      add(part, 'gem', octaG(), sx * 0.135, -0.24, 0.05, 0, 0, 0, 0.022, 0.032, 0.014);
    };
    if (st === 'stormfang') {
      add(part, 'trim', torusG(0.108, 0.016, 14, 5), 0, -0.3, 0.004, Math.PI / 2, 0, 0, 1, 1, 0.98);
      add(part, 'metal', plateGeo(BLADE.map(([x, y]) => [x * sx, y] as [number, number]), 0.024, 0.006), sx * 0.11, -0.1, 0.03, 0.1, sx * 0.3, 0, 0.85, 1.0, 1);
      boltz(add, part, sx, 0.7);
    } else if (st === 'crimsonherald' || st === 'amethystrobe' || st === 'gloomcowl' || st === 'dawnrobe') {
      add(part, 'trim', torusG(0.108, 0.014, 14, 5), 0, -0.32, 0.004, Math.PI / 2, 0, 0, 1, 1, 0.98);
      add(part, 'trim', plateGeo([[-0.035, 0.01], [0.035, 0.01], [0.03, -0.16], [0, -0.22], [-0.03, -0.16]], 0.018, 0.004), sx * 0.11, -0.06, 0.035, 0, sx * 0.2, 0);
    } else if (st === 'dragonscale') {
      cuisse();
      for (let i = 0; i < 3; i++) add(part, i === 1 ? 'metal' : 'trim', plateGeo([[-0.045, 0.045], [0, 0.06], [0.045, 0.045], [0.035, -0.03], [0, -0.06], [-0.035, -0.03]], 0.014, 0.004), sx * 0.105, -0.06 - i * 0.09, 0.075, 0, sx * 0.3, 0, 1, 1, 1);
    } else if (st === 'prismfeather') {
      add(part, 'trim', torusG(0.108, 0.014, 14, 5), 0, -0.3, 0.004, Math.PI / 2, 0, 0, 1, 1, 0.98);
      for (let i = 0; i < 3; i++) add(part, i === 1 ? 'glow' : 'accent', flatGeo(FEATHER), sx * 0.13, -0.08 - i * 0.015, 0.02 + i * 0.02, 0.1, sx * 0.85, Math.PI + sx * (0.1 + i * 0.12), 1.0 - i * 0.1, 1.0 - i * 0.1, 1);
    } else if (st === 'tidegold' || st === 'bronzeleaf' || st === 'fathomlight') {
      cuisse();
      if (st === 'bronzeleaf') add(part, 'trim', plateGeo(LEAF.map(([x, y]) => [x * sx, y] as [number, number]), 0.02, 0.005), sx * 0.13, -0.34, 0.04, 0.05, sx * 0.4, Math.PI, 1.0, 1.0, 1);
      if (st === 'fathomlight') add(part, 'glow', boxG(0.02, 0.2, 0.018, 0.006), sx * 0.14, -0.2, 0.04, 0, 0, sx * 0.08);
    } else if (st === 'squallfeather') {
      // White fur thigh band and grey wrap over fur.
      add(part, 'accent', torusG(0.105, 0.03, 14, 6), 0, 0.0, 0.004, Math.PI / 2, 0, 0, 1, 1, 0.98);
      add(part, 'trim', torusG(0.106, 0.014, 14, 5), 0, -0.26, 0.004, Math.PI / 2, 0, 0, 1, 1, 0.98);
      add(part, 'trim', plateGeo([[-0.04, 0.02], [0.04, 0.02], [0.03, -0.16], [0, -0.22], [-0.03, -0.16]], 0.018, 0.004), sx * 0.11, -0.08, 0.04, 0, sx * 0.2, 0);
      add(part, 'glow', octaG(), sx * 0.12, -0.2, 0.05, 0, 0, 0, 0.018, 0.028, 0.012);
    } else if (st === 'bloodmoon') {
      add(part, 'metal', loftY([[-0.36, 0.088, 0.094, 0.086], [-0.28, 0.1, 0.104, 0.094], [-0.14, 0.116, 0.118, 0.106], [-0.02, 0.114, 0.112, 0.102], [0.04, 0.096, 0.1, 0.088]], 14, 5, -0.9, 1.8));
      add(part, 'trim', plateGeo([[-0.05, 0.02], [0.05, 0.02], [0.045, -0.28], [0, -0.36], [-0.045, -0.28]], 0.022, 0.005), sx * 0.115, -0.06, 0.035, 0, sx * 0.2, 0);
      add(part, 'gem', octaG(), sx * 0.135, -0.22, 0.055, 0, 0, 0, 0.022, 0.032, 0.014);
      add(part, 'glow', octaG(), sx * 0.14, -0.3, 0.03, 0, 0, 0, 0.018, 0.026, 0.01);
    } else if (st === 'sunforged') {
      cuisse();
      add(part, 'trim', plateGeo(BLADE.map(([x, y]) => [x * sx, y] as [number, number]), 0.024, 0.006), sx * 0.14, -0.1, 0.03, 0.1, sx * 0.3, sx * 0.1, 0.7, 0.75, 1);
    } else if (st === 'duskglass') {
      cuisse();
      add(part, 'glow', boxG(0.02, 0.22, 0.018, 0.006), sx * 0.14, -0.2, 0.04, 0, 0, sx * 0.08);
      add(part, 'glow', flatGeo(SHARD), sx * 0.13, -0.34, 0.02, 0, sx * 0.9, sx * 0.55, 0.6, 0.6, 0.6);
    } else if (st === 'twilightmasque') {
      add(part, 'metal', loftY([[-0.4, 0.086, 0.092, 0.084], [-0.32, 0.098, 0.104, 0.092], [-0.18, 0.114, 0.116, 0.102], [-0.06, 0.112, 0.11, 0.1], [0.02, 0.094, 0.098, 0.086]], 14, 6, -0.85, 1.7));
      add(part, 'trim', plateGeo([[-0.055, 0.02], [0.055, 0.02], [0.05, -0.3], [0, -0.4], [-0.05, -0.3]], 0.022, 0.005), sx * 0.115, -0.06, 0.035, 0, sx * 0.2, 0);
      add(part, 'gem', octaG(), sx * 0.135, -0.22, 0.06, 0, 0, 0, 0.034, 0.048, 0.018);
    } else {
      // Thunderwrack: dark cuisse with grey trim and cream cloth wrap.
      cuisse();
      add(part, 'cloth', torusG(0.108, 0.026, 14, 6), 0, -0.34, 0.004, Math.PI / 2, 0, 0, 1, 1, 0.98);
      boltz(add, part, sx, 0.8);
    }
  }

  // ---- SHINS + BOOTS (shin-local space; boot sole flat at ARMOR_SOLE_Y)
  for (const [part, sx] of [['shin_l', -1], ['shin_r', 1]] as [ArmorPiece, number][]) {
    sleeve(add, part, greaveKey, SHIN, 14, 8);
    bootParts(add, part, bootKey);
    add(part, 'cloth', loftY([[-0.42, 0.066, 0.07, 0.066, 0, 0.008], [-0.4, 0.073, 0.078, 0.074, 0, 0.008], [-0.375, 0.07, 0.073, 0.07, 0, 0.006]], 12, 2));
    add(part, 'trim', torusG(0.068, 0.011, 14, 4), 0, -0.4, 0.008, Math.PI / 2, 0, 0, 1, 1, 1.05);
    const crown = (gemSc = 1, plate = 0.026): void => {
      add(part, 'metal', sphereG(), 0, 0.04, 0.055, 0.3, 0, 0, 0.084, 0.08, 0.072);
      add(part, 'trim', plateGeo([[-0.075, 0.04], [0, 0.105], [0.075, 0.04], [0.06, -0.04], [0, -0.1], [-0.06, -0.04]], plate, 0.006), 0, 0.04, 0.105, 0.22, 0, 0);
      add(part, 'gem', octaG(), 0, 0.05, 0.128, 0, 0, 0, 0.026 * gemSc, 0.038 * gemSc, 0.016);
      add(part, 'trim', torusG(0.073, 0.014, 14, 5), 0, -0.08, 0.006, Math.PI / 2, 0, 0, 1, 1, 1);
      add(part, 'trim', torusG(0.069, 0.012, 14, 5), 0, -0.3, 0.004, Math.PI / 2, 0, 0, 1, 1, 1.05);
    };
    const greavePlate = (w = 0.045): void => {
      add(part, 'trim', plateGeo([[-w, 0.02], [w, 0.02], [w + 0.005, -0.24], [0, -0.31], [-w - 0.005, -0.24]], 0.024, 0.005), 0, 0.02, 0.1, -0.04, 0, 0);
    };
    if (st === 'stormfang') {
      crown(1.05); greavePlate(0.05);
      add(part, 'metal', sphereG(), 0, 0.045, 0.055, 0.3, 0, 0, 0.086, 0.085, 0.074);
      add(part, 'trim', coneG(0.024, 0.16, 6), sx * 0.07, 0.1, 0.04, 0.1, 0, sx * -0.6);
      add(part, 'trim', torusG(0.072, 0.013, 14, 5), 0, -0.19, 0.006, Math.PI / 2, 0, 0, 1, 1, 1.02);
      add(part, 'glow', flatGeo(FLAME), sx * 0.02, -0.3, 0.03, 0, sx * 0.9, 0, 0.55, 0.55, 0.55);
      boltz(add, part, sx, 0.7);
    } else if (st === 'crimsonherald' || st === 'amethystrobe' || st === 'gloomcowl' || st === 'dawnrobe') {
      add(part, 'metal', sphereG(), 0, 0.04, 0.055, 0.3, 0, 0, 0.08, 0.075, 0.068);
      add(part, 'gem', octaG(), 0, 0.045, 0.12, 0, 0, 0, 0.024, 0.034, 0.014);
      add(part, 'trim', torusG(0.072, 0.013, 14, 5), 0, -0.1, 0.006, Math.PI / 2, 0, 0, 1, 1, 1);
      add(part, 'trim', torusG(0.069, 0.012, 14, 5), 0, -0.3, 0.004, Math.PI / 2, 0, 0, 1, 1, 1.05);
      if (st === 'dawnrobe') add(part, 'glow', flatGeo(FLAME), sx * 0.07, -0.24, 0.0, 0, sx * 0.9, 0, 0.38, 0.38, 0.38);
      if (st === 'amethystrobe') { add(part, 'glow', flatGeo(FLAME), sx * 0.07, -0.24, 0.0, 0, sx * 0.9, 0, 0.4, 0.4, 0.4); add(part, 'gem', octaG(), sx * 0.08, -0.16, 0.04, 0, 0, 0, 0.02, 0.036, 0.016); }
      if (st === 'gloomcowl') { add(part, 'glow', flatGeo(FLAME), sx * 0.07, -0.25, 0.0, 0, sx * 0.9, 0, 0.44, 0.44, 0.44); add(part, 'accent', plateGeo([[-0.04, 0.02], [0.04, 0.02], [0.05, -0.24], [0, -0.31], [-0.05, -0.24]], 0.024, 0.005), 0, 0.02, 0.1, -0.04, 0, 0); }
      if (st === 'crimsonherald') add(part, 'glow', flatGeo(FLAME), sx * 0.07, -0.25, 0.0, 0, sx * 0.9, 0, 0.4, 0.4, 0.4);
    } else if (st === 'dragonscale') {
      crown(1.0); greavePlate(0.046);
      add(part, 'trim', coneG(0.022, 0.12, 6), sx * 0.065, 0.09, 0.02, 0, 0, sx * -0.65);
      add(part, 'trim', torusG(0.072, 0.013, 14, 5), 0, -0.19, 0.006, Math.PI / 2, 0, 0, 1, 1, 1.02);
    } else if (st === 'prismfeather') {
      add(part, 'metal', sphereG(), 0, 0.04, 0.055, 0.3, 0, 0, 0.078, 0.074, 0.066);
      add(part, 'trim', torusG(0.072, 0.013, 14, 5), 0, -0.08, 0.006, Math.PI / 2, 0, 0, 1, 1, 1);
      add(part, 'gem', octaG(), 0, 0.045, 0.12, 0, 0, 0, 0.026, 0.036, 0.016);
      for (let i = 0; i < 2; i++) add(part, i ? 'accent' : 'glow', flatGeo(FEATHER), sx * 0.075, -0.02 - i * 0.08, -0.01, 0.1, sx * 0.9, sx * (0.5 + i * 0.25), 0.72, 0.72, 0.72);
      add(part, 'trim', torusG(0.069, 0.012, 14, 5), 0, -0.3, 0.004, Math.PI / 2, 0, 0, 1, 1, 1.05);
    } else if (st === 'tidegold' || st === 'bronzeleaf' || st === 'fathomlight') {
      crown(1.0, 0.028); greavePlate(0.042);
      if (st === 'tidegold') { add(part, 'trim', coneG(0.022, 0.12, 6), sx * 0.065, 0.09, 0.02, 0, 0, sx * -0.65); }
      if (st === 'bronzeleaf') { add(part, 'trim', coneG(0.022, 0.11, 6), sx * 0.065, 0.085, 0.02, 0, 0, sx * -0.7); add(part, 'accent', plateGeo(LEAF.map(([x, y]) => [x, y] as [number, number]), 0.018, 0.005), sx * 0.06, -0.05, 0.04, 0.05, sx * 0.6, sx * 0.3, 0.75, 0.85, 1); }
      if (st === 'fathomlight') { add(part, 'glow', flatGeo(FLAME), sx * 0.07, -0.25, 0.0, 0, sx * 0.9, 0, 0.42, 0.42, 0.42); add(part, 'glow', boxG(0.02, 0.18, 0.018, 0.006), sx * 0.072, -0.2, 0.03, 0, 0, sx * -0.2); }
    } else if (st === 'squallfeather') {
      // White fur boots with grey knee wrap and fur knee puff.
      add(part, 'accent', sphereG(), 0, 0.01, 0.045, 0.25, 0, 0, 0.1, 0.085, 0.088);
      add(part, 'metal', sphereG(), 0, 0.04, 0.06, 0.3, 0, 0, 0.075, 0.07, 0.062);
      add(part, 'trim', plateGeo([[-0.05, 0.03], [0.05, 0.03], [0.055, -0.26], [0, -0.33], [-0.055, -0.26]], 0.024, 0.005), 0, 0.02, 0.1, -0.04, 0, 0);
      add(part, 'trim', torusG(0.074, 0.014, 14, 5), 0, -0.05, 0.008, Math.PI / 2, 0, 0, 1, 1, 1);
      add(part, 'gem', octaG(), 0, -0.02, 0.132, 0, 0, 0, 0.024, 0.034, 0.016);
      add(part, 'accent', torusG(0.08, 0.028, 14, 6), 0, -0.385, 0.008, Math.PI / 2, 0, 0, 1, 1, 1.05);
      add(part, 'glow', flatGeo(FLAME), sx * 0.02, -0.22, 0.035, 0, sx * 0.9, 0, 0.56, 0.56, 0.56);
      add(part, 'glow', octaG(), 0, 0.04, 0.09, 0, 0, 0, 0.018, 0.03, 0.012);
      add(part, 'accent', torusG(0.066, 0.024, 14, 6), 0, -0.14, 0.006, Math.PI / 2, 0, 0, 1, 1, 1);
    } else if (st === 'bloodmoon') {
      add(part, 'metal', sphereG(), 0, 0.045, 0.055, 0.3, 0, 0, 0.082, 0.082, 0.07);
      add(part, 'trim', coneG(0.026, 0.14, 6), 0, 0.115, 0.075, 0.32, 0, 0);
      add(part, 'trim', plateGeo([[-0.05, 0.03], [0.05, 0.03], [0.055, -0.26], [0, -0.33], [-0.055, -0.26]], 0.024, 0.005), 0, 0.02, 0.1, -0.04, 0, 0);
      add(part, 'gem', octaG(), 0, 0.04, 0.13, 0, 0, 0, 0.026, 0.04, 0.018);
      add(part, 'trim', torusG(0.073, 0.013, 14, 5), 0, -0.1, 0.006, Math.PI / 2, 0, 0, 1, 1, 1);
      add(part, 'glow', flatGeo(FLAME), sx * 0.02, -0.3, 0.03, 0, sx * 0.9, 0, 0.48, 0.48, 0.48);
      add(part, 'glow', octaG(), sx * 0.07, -0.32, 0.03, 0, 0, 0, 0.016, 0.026, 0.01);
    } else if (st === 'sunforged') {
      crown(1.1, 0.03); greavePlate(0.046);
      add(part, 'trim', coneG(0.026, 0.14, 6), sx * 0.065, 0.095, 0.02, 0, 0, sx * -0.62);
      add(part, 'trim', torusG(0.072, 0.014, 14, 5), 0, -0.19, 0.006, Math.PI / 2, 0, 0, 1, 1, 1.02);
      add(part, 'glow', flatGeo(FLAME), sx * 0.07, -0.26, 0.0, 0, sx * 0.9, 0, 0.42, 0.42, 0.42);
    } else if (st === 'duskglass') {
      crown(1.05, 0.028); greavePlate(0.044);
      add(part, 'glow', flatGeo(SHARD), sx * 0.075, -0.03, 0.03, 0.1, sx * 0.9, sx * 0.5, 0.6, 0.6, 0.6);
      add(part, 'glow', boxG(0.02, 0.24, 0.018, 0.006), sx * 0.07, -0.2, 0.035, 0, 0, sx * -0.12);
      add(part, 'glow', flatGeo(FLAME), sx * 0.07, -0.26, 0.0, 0, sx * 0.9, 0, 0.4, 0.4, 0.4);
    } else if (st === 'twilightmasque') {
      crown(1.25, 0.03); greavePlate(0.048);
      add(part, 'gem', octaG(), 0, -0.16, 0.09, 0, 0, 0, 0.032, 0.046, 0.018);
      add(part, 'trim', torusG(0.072, 0.014, 14, 5), 0, -0.08, 0.006, Math.PI / 2, 0, 0, 1, 1, 1);
      add(part, 'trim', torusG(0.069, 0.012, 14, 5), 0, -0.3, 0.004, Math.PI / 2, 0, 0, 1, 1, 1.05);
    } else {
      // Thunderwrack: dark greave with grey trim, cream cloth cuff and blue spikes/crackle.
      crown(1.05, 0.028); greavePlate(0.044);
      add(part, 'accent', torusG(0.076, 0.026, 14, 6), 0, -0.33, 0.008, Math.PI / 2, 0, 0, 1, 1, 1.02);
      add(part, 'metal', coneG(0.028, 0.16, 6), sx * 0.075, 0.055, 0.03, 0.1, 0, sx * -0.8);
      boltz(add, part, sx, 0.75);
    }
  }

  // ---- HEAD (head-local space, skull centre y 0.07; open face so the kept face and hair stay visible)
  const cap = (key: ArmorMatKey): void => { add('head', key, new THREE.SphereGeometry(1, 18, 11, Math.PI * 0.8, Math.PI * 1.4, 0, Math.PI * 0.64), 0, 0.1, -0.008, 0.05, 0, 0, 0.166, 0.19, 0.176); };
  const browBand = (y = 0.18, r = 0.146, t = 0.018): void => { add('head', 'trim', torusG(r, t, 20, 6), 0, y, -0.004, Math.PI / 2, 0, 0, 1, 1, 1.02); };
  const hood = (key: ArmorMatKey, open = 0.76, ph = 0.006): void => { add('head', key, new THREE.SphereGeometry(1, 18, 12, Math.PI * 0.74, Math.PI * 1.52, 0, Math.PI * 0.7), 0, 0.09, -0.014, ph, 0, 0, 0.17, 0.2, 0.182); };
  const hornPair = (key: ArmorMatKey, sc: number, x = 0.09, y = 0.21, rz = -0.35, ry = -0.5, z = -0.02): void => {
    for (const sx of [-1, 1]) add('head', key, plateGeo(HORN.map(([a, b]) => [a * sx, b] as [number, number]), 0.03, 0.008), sx * x, y, z, 0.15, sx * ry, sx * rz, sc, sc, sc);
  };
  const headGem = (y = 0.19, z = 0.145, sc = 1): void => { add('head', 'gem', octaG(), 0, y, z, 0, 0, 0, 0.03 * sc, 0.042 * sc, 0.018 * sc); };
  const crownSpikes = (n: number, key: ArmorMatKey, sc: number, rx = 0.0): void => {
    for (let i = 0; i < n; i++) {
      const th = -Math.PI * 0.42 + (i / (n - 1)) * Math.PI * 0.84;
      add('head', key, coneG(0.022, 0.2 * sc, 6), Math.sin(th) * 0.135, 0.28 + Math.cos(th) * 0.05, 0.02, rx, 0, -th * 0.85);
    }
  };
  if (st === 'stormfang') {
    // Black horned helm: dark cap, big swept horns, centre blade, red brow trim and blue lightning.
    cap('metal'); browBand(0.175, 0.146, 0.018);
    add('head', 'trim', coneG(0.03, 0.2, 6), 0, 0.33, 0.02, 0.1, 0, 0);
    hornPair('metal', 1.25, 0.09, 0.2, -0.45, -0.55);
    for (const sx of [-1, 1]) {
      add('head', 'trim', plateGeo(BLADE.map(([x, y]) => [x * sx, y] as [number, number]), 0.024, 0.006), sx * 0.145, 0.15, -0.03, 0.1, sx * -0.8, sx * -1.0, 0.8, 0.8, 1);
      add('head', 'metal', plateGeo([[-0.035, 0.085], [0.04, 0.08], [0.045, 0.0], [0.015, -0.07], [-0.025, -0.04]], 0.018, 0.004), sx * 0.135, 0.075, 0.02, 0, sx * 1.4, 0);
      add('head', 'glow', octaG(), sx * 0.072, 0.125, 0.124, 0, 0, 0, 0.014, 0.022, 0.012);
    }
    headGem(0.185, 0.15, 0.9);
    bolts('head', [[-0.12, 0.3, -0.06], [0.13, 0.26, -0.07]], 0.7);
  } else if (st === 'crimsonherald') {
    // Gold circlet crown with a tall centre crest and an ember gem over the red hood collar.
    add('head', 'cloth', new THREE.SphereGeometry(1, 16, 10, Math.PI * 0.86, Math.PI * 1.28, 0, Math.PI * 0.62), 0, 0.1, -0.02, 0.06, 0, 0, 0.166, 0.19, 0.174);
    browBand(0.185, 0.138, 0.02);
    add('head', 'trim', coneG(0.034, 0.2, 6), 0, 0.31, 0.02, 0.08, 0, 0);
    for (const sx of [-1, 1]) add('head', 'trim', coneG(0.024, 0.16, 6), sx * 0.09, 0.29, 0.0, 0.05, 0, sx * -0.55);
    headGem(0.2, 0.14, 1.05);
    for (const sx of [-1, 1]) add('head', 'trim', plateGeo([[-0.03, 0], [0, 0.065], [0.03, 0], [0, -0.055]], 0.022, 0.006), sx * 0.06, 0.195, 0.14, -0.1, 0, 0);
  } else if (st === 'dragonscale') {
    // Green scale cap with bronze swept horns and a bronze scale crest.
    cap('metal'); browBand(0.176, 0.147, 0.018);
    hornPair('trim', 1.05, 0.095, 0.2, -0.5, -0.5);
    for (let i = 0; i < 3; i++) add('head', i === 1 ? 'metal' : 'trim', plateGeo([[-0.045, 0.045], [0, 0.062], [0.045, 0.045], [0.035, -0.03], [0, -0.06], [-0.035, -0.03]], 0.016, 0.004), 0, 0.27 - i * 0.04, 0.09 - i * 0.03, -0.7 - i * 0.15, 0, 0, 1.1, 1.1, 1);
    headGem(0.19, 0.148, 1.0);
    for (const sx of [-1, 1]) add('head', 'trim', coneG(0.02, 0.1, 6), sx * 0.135, 0.14, -0.01, 0.05, 0, sx * -0.9);
  } else if (st === 'prismfeather') {
    // Feather crown: violet, teal, amber and rose feathers rising round a gold circlet with a prism gem.
    browBand(0.185, 0.138, 0.018);
    for (let i = 0; i < 7; i++) {
      const th = -Math.PI * 0.46 + (i / 6) * Math.PI * 0.92;
      const keyR: ArmorMatKey = (['cloth', 'accent', 'trim', 'metal', 'glow'] as ArmorMatKey[])[i % 5];
      add('head', keyR, flatGeo(FEATHER), Math.sin(th) * 0.13, 0.2, 0.0 + Math.cos(th) * 0.05, 0.08, th, -th * 0.7, 1.05 + (i % 2) * 0.2, 1.05 + (i % 3) * 0.12, 1);
    }
    headGem(0.2, 0.142, 1.05);
  } else if (st === 'tidegold') {
    // Navy cap with gold brow, a gold fin crest and a glowing gold gem.
    cap('metal'); browBand(0.178, 0.148, 0.02);
    add('head', 'trim', plateGeo([[-0.04, 0.02], [0, 0.12], [0.04, 0.02], [0.03, -0.06], [0, -0.1], [-0.03, -0.06]], 0.026, 0.007), 0, 0.26, 0.02, 0.1, 0, 0);
    for (const sx of [-1, 1]) add('head', 'trim', coneG(0.024, 0.16, 6), sx * 0.105, 0.27, 0.0, 0.05, 0, sx * -0.6);
    headGem(0.2, 0.142, 1.05);
    for (const sx of [-1, 1]) add('head', 'trim', plateGeo([[-0.03, 0], [0, 0.065], [0.03, 0], [0, -0.055]], 0.022, 0.006), sx * 0.06, 0.195, 0.142, -0.1, 0, 0);
  } else if (st === 'amethystrobe') {
    // Purple hood with gold brow band and amethyst gem.
    hood('cloth', 0.76, 0.07);
    add('head', 'cloth', coneG(0.07, 0.2, 8), 0, 0.1, -0.19, 0.9, 0, 0);
    add('head', 'trim', torusG(0.14, 0.018, 18, 5), 0, 0.178, -0.01, Math.PI / 2, 0, 0, 1, 1, 1.02);
    headGem(0.22, 0.12, 1.05);
    for (const sx of [-1, 1]) add('head', 'trim', boxG(0.02, 0.24, 0.02, 0.006), sx * 0.136, 0.1, 0.064, 0.1, sx * 0.7, sx * 0.1);
    add('head', 'glow', octaG(), 0, 0.13, 0.13, 0, 0, 0, 0.016, 0.026, 0.012);
  } else if (st === 'bronzeleaf') {
    // Bronze cap with a crown of pale leaves and bronze horns.
    cap('metal'); browBand(0.178, 0.146, 0.018);
    for (let i = 0; i < 5; i++) {
      const th = -Math.PI * 0.44 + (i / 4) * Math.PI * 0.88;
      add('head', i % 2 ? 'trim' : 'accent', plateGeo(LEAF.map(([x, y]) => [x * (th < 0 ? -1 : 1), y] as [number, number]), 0.02, 0.005), Math.sin(th) * 0.135, 0.21 + Math.cos(th) * 0.03, 0.01, 0.08, th, -th * 0.9, 1.15 + (i % 2) * 0.15, 1.15, 1);
    }
    hornPair('trim', 0.9, 0.1, 0.19, -0.6, -0.55, -0.04);
    headGem(0.19, 0.147, 1.0);
  } else if (st === 'gloomcowl') {
    // Deep dark hood with gold brow trim and a glowing purple sigil.
    hood('cloth', 0.72, 0.08);
    add('head', 'cloth', coneG(0.075, 0.24, 8), 0, 0.11, -0.2, 0.95, 0, 0);
    add('head', 'cloth', cylG(0.144, 0.192, 0.12, 14, true), 0, -0.04, -0.02, 0, 0, 0, 1, 1, 0.9);
    add('head', 'trim', torusG(0.142, 0.016, 18, 5), 0, 0.17, -0.01, Math.PI / 2, 0, 0, 1, 1, 1.02);
    add('head', 'gem', octaG(), 0, 0.24, 0.1, 0, 0, 0, 0.032, 0.046, 0.018);
    add('head', 'glow', octaG(), 0, 0.24, 0.116, 0, 0, 0, 0.018, 0.028, 0.01);
    for (const sx of [-1, 1]) {
      add('head', 'trim', boxG(0.022, 0.28, 0.022, 0.008), sx * 0.128, 0.08, 0.07, 0.05, sx * 0.64, sx * 0.16);
      add('head', 'glow', octaG(), sx * 0.07, 0.125, 0.122, 0, 0, 0, 0.014, 0.022, 0.012);
    }
    add('head', 'glow', flatGeo(FLAME), 0.07, 0.26, -0.1, 0.2, 0.5, 0.1, 0.55, 0.55, 0.55);
    add('head', 'glow', flatGeo(FLAME), -0.07, 0.26, -0.1, 0.2, -0.5, -0.1, 0.55, 0.55, 0.55);
  } else if (st === 'fathomlight') {
    // Teal cap with gold crest, glowing teal eye gems at the temples and a brow gem.
    cap('metal'); browBand(0.176, 0.147, 0.018);
    add('head', 'trim', plateGeo([[-0.05, 0.0], [0, 0.14], [0.05, 0.0], [0.035, -0.06], [0, -0.1], [-0.035, -0.06]], 0.028, 0.007), 0, 0.24, 0.03, 0.1, 0, 0);
    for (const sx of [-1, 1]) {
      add('head', 'trim', coneG(0.024, 0.16, 6), sx * 0.11, 0.2, -0.02, 0.05, 0, sx * -0.7);
      add('head', 'glow', octaG(), sx * 0.13, 0.16, 0.05, 0, 0, 0, 0.024, 0.036, 0.014);
      add('head', 'trim', torusG(0.034, 0.011, 12, 4), sx * 0.127, 0.16, 0.043, 0, sx * 0.7, 0, 1, 1, 0.8);
    }
    headGem(0.19, 0.147, 1.05);
  } else if (st === 'dawnrobe') {
    // White hood with gold crown band, gold sun disc on the brow.
    hood('cloth', 0.78, 0.055);
    add('head', 'cloth', coneG(0.065, 0.18, 8), 0, 0.12, -0.17, 0.8, 0, 0);
    add('head', 'trim', torusG(0.14, 0.018, 18, 5), 0, 0.19, -0.008, Math.PI / 2, 0, 0, 1, 1, 1.02);
    for (const sx of [-1, 1]) add('head', 'trim', coneG(0.022, 0.14, 6), sx * 0.085, 0.3, 0.0, 0.05, 0, sx * -0.5);
    add('head', 'trim', coneG(0.03, 0.18, 6), 0, 0.33, 0.02, 0.08, 0, 0);
    add('head', 'trim', torusG(0.045, 0.014, 16, 5), 0, 0.2, 0.12, 0.15, 0, 0);
    add('head', 'gem', octaG(), 0, 0.2, 0.135, 0, 0, 0, 0.03, 0.042, 0.016);
    for (const sx of [-1, 1]) add('head', 'trim', boxG(0.02, 0.24, 0.02, 0.006), sx * 0.136, 0.09, 0.06, 0.1, sx * 0.7, sx * 0.1);
  } else if (st === 'squallfeather') {
    // Dark face mask/brow plate under a tall crown of white feathers with glowing blue tips.
    cap('metal'); browBand(0.178, 0.146, 0.016);
    add('head', 'metal', plateGeo([[-0.14, 0.02], [0, 0.06], [0.14, 0.02], [0.115, -0.05], [0, -0.075], [-0.115, -0.05]], 0.024, 0.006), 0, 0.16, 0.112, -0.12, 0, 0);
    for (let i = 0; i < 7; i++) {
      const th = -Math.PI * 0.44 + (i / 6) * Math.PI * 0.88;
      const sc = 1.25 + (i % 2) * 0.2 - Math.abs(i - 3) * 0.05;
      add('head', 'accent', flatGeo(FEATHER), Math.sin(th) * 0.13, 0.2, 0.0 + Math.cos(th) * 0.055, 0.1, th, -th * 0.75, sc, sc * 1.05, 1);
    }
    for (const sx of [-1, 1]) {
      add('head', 'glow', flatGeo(FEATHER), sx * 0.17, 0.26, -0.02, 0.12, sx * 0.9, sx * -0.55, 0.85, 0.85, 0.85);
      add('head', 'glow', octaG(), sx * 0.07, 0.125, 0.125, 0, 0, 0, 0.014, 0.022, 0.012);
    }
    headGem(0.215, 0.135, 0.9);
  } else if (st === 'bloodmoon') {
    // Short black spiked helm: dark cap with rows of short spikes, red gem and cheek guards.
    cap('trim'); browBand(0.178, 0.147, 0.016);
    add('head', 'trim', coneG(0.026, 0.16, 6), 0, 0.3, 0.02, 0.1, 0, 0);
    for (const sx of [-1, 1]) {
      add('head', 'trim', plateGeo(HORN.map(([a, b]) => [a * sx, b] as [number, number]), 0.03, 0.008), sx * 0.1, 0.2, -0.02, 0.12, sx * -0.55, sx * -0.75, 1.05, 1.05, 1);
      add('head', 'trim', coneG(0.022, 0.12, 6), sx * 0.14, 0.13, -0.01, 0.05, 0, sx * -0.95);
      add('head', 'trim', coneG(0.024, 0.12, 6), sx * 0.05, 0.265, 0.08, 0.35, 0, sx * -0.2, 1, 1, 1);
      add('head', 'metal', plateGeo([[-0.035, 0.085], [0.04, 0.08], [0.045, 0.0], [0.015, -0.07], [-0.025, -0.04]], 0.018, 0.004), sx * 0.135, 0.075, 0.02, 0, sx * 1.4, 0);
      add('head', 'glow', octaG(), sx * 0.07, 0.125, 0.124, 0, 0, 0, 0.014, 0.022, 0.012);
    }
    add('head', 'trim', coneG(0.024, 0.12, 6), 0, 0.29, 0.04, 0.45, Math.PI / 2, 0, 1.1, 1.1, 1.1);
    headGem(0.185, 0.15, 1.0);
  } else if (st === 'sunforged') {
    // Gold knight helm: gold cap with a tall horned crown, red centre gem and cheek guards.
    cap('metal'); browBand(0.178, 0.148, 0.02);
    add('head', 'trim', coneG(0.04, 0.26, 6), 0, 0.36, 0.02, 0.06, 0, 0);
    add('head', 'trim', plateGeo([[-0.045, 0.02], [0, 0.07], [0.045, 0.02], [0.03, -0.06], [0, -0.09], [-0.03, -0.06]], 0.028, 0.008), 0, 0.22, 0.115, -0.12, 0, 0);
    for (const sx of [-1, 1]) {
      add('head', 'trim', plateGeo(HORN.map(([a, b]) => [a * sx, b] as [number, number]), 0.03, 0.008), sx * 0.09, 0.21, -0.01, 0.12, sx * -0.45, sx * -0.42, 1.2, 1.2, 1);
      add('head', 'trim', coneG(0.024, 0.18, 6), sx * 0.145, 0.27, 0.0, 0.05, 0, sx * -0.3);
      add('head', 'trim', plateGeo([[-0.04, 0.09], [0.045, 0.085], [0.05, 0.0], [0.02, -0.08], [-0.03, -0.045]], 0.02, 0.005), sx * 0.138, 0.08, 0.02, 0, sx * 1.4, 0);
      add('head', 'trim', coneG(0.022, 0.14, 6), sx * 0.13, 0.16, 0.0, 0.05, 0, sx * -0.95);
    }
    add('head', 'gem', octaG(), 0, 0.24, 0.02, 0, 0, 0, 0.036, 0.05, 0.024);
    headGem(0.195, 0.143, 0.85);
  } else if (st === 'duskglass') {
    // Violet-blue horned helm: two swept horns, blue trim and glowing blue eye gems.
    cap('metal'); browBand(0.176, 0.148, 0.018);
    for (const sx of [-1, 1]) {
      add('head', 'metal', plateGeo(HORN.map(([a, b]) => [a * sx, b] as [number, number]), 0.032, 0.008), sx * 0.1, 0.21, -0.02, 0.15, sx * -0.5, sx * -0.35, 1.3, 1.3, 1);
      add('head', 'accent', plateGeo(HORN.map(([a, b]) => [a * sx, b] as [number, number]), 0.026, 0.007), sx * 0.16, 0.14, -0.02, 0.1, sx * -0.9, sx * -0.2, 0.9, 0.9, 1);
      add('head', 'glow', octaG(), sx * 0.072, 0.128, 0.124, 0, 0, 0, 0.02, 0.03, 0.014);
      add('head', 'trim', plateGeo([[-0.035, 0.085], [0.04, 0.08], [0.045, 0.0], [0.015, -0.07], [-0.025, -0.04]], 0.018, 0.004), sx * 0.135, 0.075, 0.02, 0, sx * 1.4, 0);
      add('head', 'glow', flatGeo(SHARD), sx * 0.17, 0.2, -0.04, 0.1, sx * 1.0, sx * -0.45, 0.62, 0.62, 0.62);
    }
    add('head', 'glow', loftY([[0.205, 0.128, 0.128, 0.128, 0, 0.008], [0.222, 0.124, 0.124, 0.124, 0, 0.008]], 16, 1, Math.PI * 0.72, Math.PI * 1.56));
    add('head', 'glow', torusG(0.14, 0.01, 18, 4), 0, 0.176, -0.004, Math.PI / 2, 0, 0, 1, 1, 1.02);
    headGem(0.25, 0.1, 0.95);
  } else if (st === 'twilightmasque') {
    // Gold mask helm: white-gold cap, gold mask plates framing the face, purple glowing eye gems and gold crown spikes.
    cap('accent'); browBand(0.18, 0.147, 0.02);
    add('head', 'trim', plateGeo([[-0.07, 0.04], [0, 0.14], [0.07, 0.04], [0.05, -0.05], [0, -0.09], [-0.05, -0.05]], 0.03, 0.008), 0, 0.22, 0.11, -0.12, 0, 0);
    crownSpikes(5, 'trim', 1.1, 0.05);
    for (const sx of [-1, 1]) {
      add('head', 'trim', plateGeo([[-0.045, 0.1], [0.055, 0.095], [0.06, 0.0], [0.025, -0.1], [-0.03, -0.055]], 0.022, 0.006), sx * 0.14, 0.075, 0.02, 0, sx * 1.38, 0);
      add('head', 'trim', coneG(0.024, 0.16, 6), sx * 0.13, 0.16, 0.0, 0.05, 0, sx * -0.9);
      add('head', 'glow', octaG(), sx * 0.075, 0.13, 0.125, 0, 0, 0, 0.018, 0.028, 0.014);
    }
    add('head', 'gem', octaG(), 0, 0.25, 0.03, 0, 0, 0, 0.036, 0.05, 0.024);
    headGem(0.2, 0.143, 1.0);
  } else {
    // Thunderwrack: dark cap, huge dark horns, grey brow band, cheek plates and blue lightning eyes.
    cap('metal'); browBand(0.178, 0.148, 0.018);
    for (const sx of [-1, 1]) {
      add('head', 'metal', plateGeo(HORN.map(([a, b]) => [a * sx, b] as [number, number]), 0.034, 0.008), sx * 0.095, 0.2, -0.02, 0.15, sx * -0.45, sx * -0.4, 1.35, 1.35, 1);
      add('head', 'accent', plateGeo(HORN.map(([a, b]) => [a * sx, b] as [number, number]), 0.028, 0.007), sx * 0.155, 0.19, -0.03, 0.15, sx * -0.9, sx * -0.5, 0.95, 0.95, 1);
      add('head', 'metal', plateGeo([[-0.035, 0.085], [0.04, 0.08], [0.045, 0.0], [0.015, -0.07], [-0.025, -0.04]], 0.018, 0.004), sx * 0.135, 0.075, 0.02, 0, sx * 1.4, 0);
      add('head', 'glow', octaG(), sx * 0.072, 0.128, 0.124, 0, 0, 0, 0.014, 0.022, 0.012);
    }
    add('head', 'trim', plateGeo([[-0.14, 0.02], [0, 0.06], [0.14, 0.02], [0.12, -0.05], [0, -0.08], [-0.12, -0.05]], 0.024, 0.006), 0, 0.162, 0.112, -0.12, 0, 0);
    add('head', 'trim', coneG(0.03, 0.16, 6), 0, 0.31, 0.03, 0.12, 0, 0);
    headGem(0.2, 0.148, 0.95);
    bolts('head', [[-0.12, 0.3, -0.06], [0.13, 0.26, -0.07]], 0.7);
  }

  return B;
}

export const ARMOR_B3B_STYLES: readonly ArmorStyle[] = ['emberplume', 'crimsonsigil'];

// Batch 3b (levels 230-350): the last two pictures of the batch 3 message, two more heavy plate sets built on the
// same body-space conventions and the same shared geometry helpers as buildArmorB3: torso-local y 0.06-0.725,
// body-local belt 1.235-1.385 and skirt hem 0.42-0.85, arm-local shoulder cap y -0.03, fore-local y -0.395..0.09,
// leg-local y -0.48..0.13, shin-local boot sole flat on ARMOR_SOLE_Y, head-local skull centre y 0.07.
// Helms are open-faced so the kept face and hair stay visible. Glow and plumes are flat quads and small gems only.
function buildArmorB3b(def: ArmorDef, fits?: ArmorFitFeature[]): Buckets {
  const { B, add } = builder(def, fits);
  const st = def.style;
  const torsoKnots: Knot[] = [
    [0.06, 0.236, 0.168, 0.178], [0.14, 0.234, 0.164, 0.173], [0.26, 0.218, 0.153, 0.158],
    [0.37, 0.22, 0.16, 0.156], [0.47, 0.246, 0.19, 0.164], [0.56, 0.278, 0.202, 0.176],
    [0.63, 0.29, 0.186, 0.18], [0.685, 0.225, 0.15, 0.155], [0.725, 0.125, 0.108, 0.118]
  ];
  const SKIRT_K = (hem: number): Knot[] => [[1.27, 0.23, 0.154, 0.178], [1.12, 0.252, 0.172, 0.196], [0.86, 0.294, 0.2, 0.224], [0.62, 0.336, 0.228, 0.25], [hem, 0.368, 0.248, 0.27]];
  const BLADE: [number, number][] = [[-0.05, 0], [0.05, 0.01], [0.1, 0.16], [0.06, 0.34], [0.02, 0.2], [0, 0.42], [-0.03, 0.2], [-0.08, 0.3], [-0.09, 0.12]];
  // Red skull sigil outline (flat quad fan in the gem/glow material): dome, cheeks and short jaw.
  const SKULL: [number, number][] = [[-0.085, 0.02], [-0.082, 0.088], [-0.045, 0.132], [0, 0.145], [0.045, 0.132], [0.082, 0.088], [0.085, 0.02], [0.05, -0.012], [0.045, -0.078], [0.018, -0.09], [0, -0.112], [-0.018, -0.09], [-0.045, -0.078], [-0.05, -0.012]];
  const openSkirt = (hem: number, key: ArmorMatKey, edge: boolean, tabKey: ArmorMatKey | null, tabHem = 0.46, tabTheta: [number, number] = [-0.5, 1.0], fold = 0.032): void => {
    const k = SKIRT_K(hem);
    const skFold: Fold = { amp: fold, n: 7, phase: 0.5, hemWave: 0.016 };
    const skGeo = loftY(k, 24, 10, 0.42, Math.PI * 2 - 0.84, skFold);
    add('body', key, skGeo);
    if (edge) {
      const e = (g: number): Knot[] => k.map((q) => [q[0], (q[1] as number) + g, (q[2] as number) + g, (q[3] as number) + g] as Knot);
      add('body', 'trim', loftY(e(0.006), 3, 10, 0.42, 0.13));
      add('body', 'trim', loftY(e(0.006), 3, 10, Math.PI * 2 - 0.55, 0.13));
      add('body', 'trim', loftBand(k, hem, hem + 0.055, 24, 1, 0.42, Math.PI * 2 - 0.84, skFold, 0.003), 0, 0, 0, 0, 0, 0, 1, 1, 1, { fit: { kind: 'hem', label: 'skirt-hem', refs: [skGeo] } });
    }
    if (tabKey) add('body', tabKey, loftY([[1.26, 0.14, 0.17, 0.17], [1.02, 0.16, 0.2, 0.2], [(1.02 + tabHem) / 2, 0.2, 0.238, 0.238], [tabHem, 0.235, 0.266, 0.266]], 10, 8, tabTheta[0], tabTheta[1] - tabTheta[0], { amp: 0.008, n: 4, phase: 0.3 }));
  };
  const shortSkirt = (hem: number, key: ArmorMatKey, fold = 0.03, wave = 0.035): void => {
    add('body', key, loftY([[1.27, 0.23, 0.154, 0.178], [1.1, 0.246, 0.166, 0.19], [(1.1 + hem) / 2, 0.27, 0.184, 0.206], [hem, 0.3, 0.2, 0.224]], 24, 8, 0.36, Math.PI * 2 - 0.72, { amp: fold, n: 8, phase: 0.4, hemWave: wave }));
  };
  const tabard = (key: ArmorMatKey, hem: number, th: [number, number] = [-0.46, 0.92], w = 1): void => {
    add('body', key, loftY([[1.26, 0.13 * w, 0.168, 0.168], [1.02, 0.15 * w, 0.2, 0.2], [(1.02 + hem) / 2, 0.18 * w, 0.238, 0.238], [hem, 0.212 * w, 0.266, 0.266]], 10, 8, th[0], th[1] - th[0], { amp: 0.008, n: 4, phase: 0.3 }));
  };
  const tassets = (key: ArmorMatKey, trim: boolean, gem: boolean, len = 1): void => {
    for (const sx of [-1, 1]) {
      add('body', key, plateGeo(TASSET.map(([x, y]) => [x * sx, y] as [number, number]), 0.026, 0.006), sx * 0.185, 1.285, 0.155, -0.05, sx * -0.5, sx * -0.22, 1.02, 1.02 * len, 1);
      if (trim) add('body', 'trim', plateGeo([[-0.07, -0.015], [0.07, -0.015], [0.06, -0.2], [0, -0.28], [-0.06, -0.2]], 0.016, 0.004), sx * 0.215, 1.262, 0.172, -0.05, sx * -0.5, sx * -0.22, 1, len, 1);
      add('body', key, plateGeo(TASSET.map(([x, y]) => [x * sx, y] as [number, number]), 0.024, 0.006), sx * 0.105, 1.275, -0.215, 0.06, sx * 0.3, sx * 0.1, 0.82, 0.82, 1);
      if (gem) add('body', 'gem', octaG(), sx * 0.2, 1.16, 0.205, 0, 0, 0, 0.022, 0.03, 0.012);
    }
  };
  const beltGem = (sc = 1): void => {
    add('body', 'trim', boxG(0.11, 0.08, 0.02, 0.012), 0, 1.31, 0.176, 0, 0, Math.PI / 4, 1, 1, 1, { fit: { kind: 'clasp', label: 'belt-clasp', refs: [beltGeo] } });
    add('body', 'gem', octaG(), 0, 1.31, 0.198, 0, 0, 0, 0.03 * sc, 0.04 * sc, 0.016);
  };
  const feathers = (part: ArmorPiece, key: ArmorMatKey, pts: [number, number, number, number, number, number, number][]): void => {
    for (const [x, y, z, rx, ry, rz, sc] of pts) add(part, key, flatGeo(FEATHER), x, y, z, rx, ry, rz, sc, sc, sc);
  };

  // ---- TORSO shell, gorget, collar trims, belt ring (shared base, same as batch 3a)
  const torsoRefGeo = loftY(torsoKnots, 20, 9);
  add('torso', 'metal', torsoRefGeo);
  add('torso', 'metal', loftY([[0.64, 0.128, 0.115, 0.125], [0.71, 0.1, 0.095, 0.098, 0, -0.004], [0.78, 0.086, 0.084, 0.086, 0, 0.004], [0.85, 0.086, 0.084, 0.086, 0, 0.012]], 16, 5));
  add('torso', 'trim', loftY([[0.835, 0.09, 0.087, 0.09, 0, 0.012], [0.872, 0.09, 0.087, 0.09, 0, 0.012]], 16, 1));
  add('torso', 'trim', loftY([[0.675, 0.137, 0.122, 0.13], [0.705, 0.127, 0.113, 0.122, 0, -0.004], [0.732, 0.108, 0.1, 0.106, 0, -0.004]], 18, 2));
  add('torso', 'gem', octaG(), 0, 0.105, 0.192, 0, 0, 0, 0.028, 0.036, 0.016);
  add('torso', 'trim', boxG(0.085, 0.07, 0.016, 0.012), 0, 0.105, 0.160, 0, 0, Math.PI / 4, 1, 1, 1, { fit: { kind: 'clasp', label: 'collar-clasp', refs: [torsoRefGeo] } });
  const beltGeo = loftY([[1.235, 0.244, 0.17, 0.19], [1.28, 0.254, 0.178, 0.198], [1.34, 0.258, 0.182, 0.2], [1.385, 0.246, 0.166, 0.186]], 22, 3);
  add('body', 'trim', beltGeo);

  if (st === 'emberplume') {
    // ---- BODY: red trousers under a short red skirt, white tabard with gold hem, gold tassets and belt gem.
    shortSkirt(0.8, 'cloth', 0.022, 0.026);
    tabard('accent', 0.5, [-0.44, 0.88], 0.95);
    const emberTabK: Knot[] = [[1.26, 0.1235, 0.168, 0.168], [1.02, 0.1425, 0.2, 0.2], [0.76, 0.171, 0.238, 0.238], [0.5, 0.2014, 0.266, 0.266]];
    const emberTabFold: Fold = { amp: 0.008, n: 4, phase: 0.3 };
    const emberTabGeo = loftY(emberTabK, 10, 8, -0.44, 0.88, emberTabFold);
    add('body', 'trim', loftBand(emberTabK, 0.5, 0.545, 10, 1, -0.44, 0.88, emberTabFold, 0.003), 0, 0, 0, 0, 0, 0, 1, 1, 1, { fit: { kind: 'hem', label: 'tabard-hem', refs: [emberTabGeo] } });
    add('body', 'trim', loftY([[1.29, 0.255, 0.18, 0.2], [1.34, 0.262, 0.186, 0.206], [1.39, 0.25, 0.17, 0.19]], 22, 2));
    add('body', 'accent', loftY([[1.265, 0.232, 0.156, 0.18], [1.12, 0.25, 0.17, 0.194], [0.94, 0.288, 0.194, 0.218]], 22, 6, 0.3, Math.PI * 2 - 0.6, { amp: 0.018, n: 6, phase: 0.4, hemWave: 0.024 }));
    tassets('metal', true, true, 0.95);
    beltGem(1.18);
    for (const sx of [-1, 1]) {
      add('body', 'glow', flatGeo(FLAME), sx * 0.24, 1.24, 0.1, 0.1, sx * 0.9, sx * 0.25, 0.55, 0.55, 0.55);
      add('body', 'trim', plateGeo(BLADE.map(([x, y]) => [x * sx, y] as [number, number]), 0.022, 0.006), sx * 0.21, 1.32, 0.03, 0.05, sx * -0.4, sx * -0.5, 0.72, 0.72, 1);
    }
  } else {
    // ---- BODY (crimsonsigil): long dark blue-grey skirt with silver edge trim, silver tassets and a glowing red skull buckle.
    openSkirt(0.46, 'cloth', true, 'accent', 0.52, [-0.44, 0.88], 0.03);
    tassets('metal', true, true, 1.0);
    beltGem(1.12);
    add('body', 'metal', plateGeo(TASSET.map(([x, y]) => [x, y] as [number, number]), 0.024, 0.006), 0, 1.3, 0.16, -0.05, 0, 0, 0.9, 0.9, 1);
    add('body', 'gem', flatGeo(SKULL), 0, 1.185, 0.222, -0.04, 0, 0, 0.78, 0.78, 1);
    for (const sx of [-1, 1]) {
      add('body', 'trim', plateGeo(BLADE.map(([x, y]) => [x * sx, y] as [number, number]), 0.024, 0.006), sx * 0.235, 0.98, 0.12, 0.06, sx * -0.9, sx * -0.35, 0.95, 1.05, 1);
      add('body', 'glow', octaG(), sx * 0.225, 1.1, 0.18, 0, 0, 0, 0.02, 0.032, 0.012);
    }
  }

  // ---- TORSO DRESSING
  if (st === 'emberplume') {
    // White cuirass plate over the gold breast with a red centre panel, gold wing crests and a red chest gem.
    add('torso', 'accent', plateGeo([[-0.15, 0.2], [-0.07, 0.27], [0.07, 0.27], [0.15, 0.2], [0.18, 0.07], [0.125, -0.11], [0, -0.2], [-0.125, -0.11], [-0.18, 0.07]], 0.032, 0.008), 0, 0.42, 0.194, -0.06, 0, 0);
    add('torso', 'cloth', plateGeo([[-0.075, 0.17], [0.075, 0.17], [0.085, 0.02], [0, -0.11], [-0.085, 0.02]], 0.022, 0.006), 0, 0.4, 0.212, -0.06, 0, 0);
    for (const sx of [-1, 1]) {
      add('torso', 'trim', plateGeo(HORN.map(([x, y]) => [x * sx, y] as [number, number]), 0.024, 0.006), sx * 0.175, 0.52, 0.13, 0.05, sx * -0.7, sx * -0.6, 0.85, 0.85, 0.85);
      add('torso', 'trim', boxG(0.026, 0.3, 0.02, 0.008), sx * 0.12, 0.4, 0.202, 0, 0, sx * 0.26);
      add('torso', 'trim', torusG(0.042, 0.014, 14, 5), sx * 0.17, 0.5, 0.15, 0, sx * 0.8, 0);
      add('torso', 'glow', flatGeo(FLAME), sx * 0.205, 0.59, 0.04, 0.1, sx * 0.85, sx * 0.3, 0.7, 0.7, 0.7);
    }
    add('torso', 'gem', octaG(), 0, 0.48, 0.232, 0, 0, 0, 0.036, 0.05, 0.018);
    add('torso', 'trim', torusG(0.056, 0.018, 16, 5), 0, 0.48, 0.190, 0, 0, 0, 1, 1, 1, { fit: { kind: 'clasp', label: 'chest-clasp', refs: [torsoRefGeo] } });
    add('torso', 'trim', loftY([[0.57, 0.286, 0.21, 0.182], [0.61, 0.29, 0.194, 0.182]], 18, 1));
    add('torso', 'trim', loftY([[0.24, 0.226, 0.162, 0.165], [0.28, 0.224, 0.16, 0.162]], 18, 1));
  } else {
    // Silver-white layer plates over dark cloth, big silver chest diamond, shoulder spikes and a red glowing sigil.
    add('torso', 'accent', plateGeo([[-0.16, 0.2], [-0.06, 0.27], [0.06, 0.27], [0.16, 0.2], [0.17, 0.02], [0.1, -0.14], [0, -0.21], [-0.1, -0.14], [-0.17, 0.02]], 0.02, 0.006), 0, 0.42, 0.192, -0.06, 0, 0);
    add('torso', 'trim', plateGeo([[-0.105, 0.13], [0, 0.24], [0.105, 0.13], [0.085, -0.02], [0, -0.14], [-0.085, -0.02]], 0.026, 0.007), 0, 0.44, 0.2, -0.06, 0, 0);
    add('torso', 'metal', plateGeo([[-0.06, 0.09], [0, 0.17], [0.06, 0.09], [0.045, 0.0], [0, -0.08], [-0.045, 0.0]], 0.02, 0.006), 0, 0.44, 0.214, -0.06, 0, 0);
    for (const sx of [-1, 1]) {
      add('torso', 'metal', plateGeo(SHARD.map(([x, y]) => [x * sx, y] as [number, number]), 0.024, 0.006), sx * 0.2, 0.44, 0.15, -0.05, sx * -0.6, sx * -0.45, 1.05, 1.05, 1);
      add('torso', 'trim', plateGeo(SHARD.map(([x, y]) => [x * sx, y] as [number, number]), 0.022, 0.006), sx * 0.125, 0.48, 0.185, -0.05, sx * -0.2, sx * -0.15, 0.78, 0.78, 1);
      add('torso', 'accent', boxG(0.024, 0.3, 0.02, 0.008), sx * 0.095, 0.36, 0.203, 0, 0, sx * 0.14);
      add('torso', 'glow', octaG(), sx * 0.06, 0.54, 0.2, 0, 0, 0, 0.018, 0.028, 0.012);
    }
    add('torso', 'gem', octaG(), 0, 0.44, 0.236, 0, 0, 0, 0.038, 0.054, 0.02);
    add('torso', 'trim', loftY([[0.57, 0.288, 0.21, 0.182], [0.61, 0.292, 0.194, 0.182]], 18, 1));
    add('torso', 'trim', loftY([[0.24, 0.226, 0.162, 0.165], [0.28, 0.224, 0.16, 0.162]], 18, 1));
  }

  // ---- ARMS (arm-local space): sleeve, pauldron and the set's shoulder feature
  for (const [part, sx] of [['arm_l', -1], ['arm_r', 1]] as [ArmorPiece, number][]) {
    sleeve(add, part, 'cloth', UPPER_ARM, 14, 8);
    add(part, 'cloth', shoulderBallG(), 0, 0, 0, 0, 0, 0, 0.112, 0.07, 0.112);
    const ring = (r: number, y: number, rz = sx * -0.16, t = 0.018): void => { add(part, 'trim', torusG(r, t, 16, 5), sx * 0.02, y, 0, Math.PI / 2, 0, rz, 1, 1, 0.95); };
    const gemS = (x: number, y: number, z: number, sc = 1): void => { add(part, 'gem', octaG(), x, y, z, 0, 0, 0, 0.028 * sc, 0.038 * sc, 0.016 * sc); };
    if (st === 'emberplume') {
      // Big gold pauldron over a white under-plate with red plumes fanning out and a red shoulder gem.
      add(part, 'metal', sphereG(), sx * 0.015, -0.03, 0, 0, 0, sx * -0.14, 0.165, 0.115, 0.16);
      add(part, 'accent', sphereG(), sx * 0.04, -0.085, 0.01, 0, 0, sx * -0.24, 0.14, 0.07, 0.142);
      add(part, 'trim', sphereG(), sx * 0.045, -0.065, 0, 0, 0, sx * -0.22, 0.148, 0.08, 0.15);
      for (let i = 0; i < 2; i++) add(part, 'trim', plateGeo(BLADE.map(([x, y]) => [x * sx, y] as [number, number]), 0.028, 0.007), sx * (0.065 + i * 0.045), 0.02 + i * 0.01, -0.02 - i * 0.03, 0.08, sx * (-0.5 - i * 0.2), sx * (-0.45 - i * 0.3), 0.95 - i * 0.1, 0.95 - i * 0.1, 1);
      feathers(part, 'cloth', [[sx * 0.09, 0.03, -0.06, 0.1, sx * 0.5, sx * -0.5, 1.2], [sx * 0.145, -0.02, -0.07, 0.1, sx * 0.85, sx * -0.8, 1.0], [sx * 0.04, 0.06, -0.04, 0.12, sx * 0.2, sx * -0.25, 1.15]]);
      feathers(part, 'glow', [[sx * 0.12, 0.02, -0.02, 0.1, sx * 0.7, sx * -0.7, 0.78]]);
      ring(0.132, -0.09, sx * -0.18, 0.02);
      add(part, 'trim', boxG(0.14, 0.028, 0.018, 0.006), sx * 0.05, -0.17, 0.115, 0, 0, sx * -0.3);
      gemS(sx * 0.04, -0.03, 0.158, 1.15);
    } else {
      // Big silver pauldron with blade fins and spikes, a glowing red skull sigil and red plumes.
      add(part, 'metal', sphereG(), sx * 0.015, -0.03, 0, 0, 0, sx * -0.14, 0.17, 0.118, 0.165);
      add(part, 'trim', sphereG(), sx * 0.05, -0.07, 0, 0, 0, sx * -0.24, 0.155, 0.08, 0.155);
      for (let i = 0; i < 3; i++) add(part, i === 0 ? 'trim' : 'metal', coneG(0.032 - i * 0.004, 0.2 - i * 0.025, 6), sx * (0.06 + i * 0.045), 0.075 + i * 0.008, -0.03 - i * 0.028, 0.1, 0, sx * (-0.42 - i * 0.25));
      add(part, 'metal', plateGeo(BLADE.map(([x, y]) => [x * sx, y] as [number, number]), 0.03, 0.008), sx * 0.115, -0.05, 0.02, 0.08, sx * -0.5, sx * -1.05, 1.08, 1.08, 1);
      add(part, 'trim', plateGeo([[-0.06, 0.02], [0, 0.065], [0.06, 0.02], [0.045, -0.065], [0, -0.09], [-0.045, -0.065]], 0.022, 0.006), sx * 0.03, -0.035, 0.136, -0.15, 0, 0);
      add(part, 'gem', flatGeo(SKULL), sx * 0.035, -0.035, 0.166, -0.12, 0, 0, 0.82, 0.82, 1);
      feathers(part, 'glow', [[sx * 0.09, 0.03, -0.06, 0.1, sx * 0.5, sx * -0.5, 1.15], [sx * 0.145, -0.02, -0.07, 0.1, sx * 0.85, sx * -0.8, 0.95]]);
      feathers(part, 'accent', [[sx * 0.045, 0.055, -0.05, 0.12, sx * 0.25, sx * -0.3, 1.05]]);
      ring(0.135, -0.09, sx * -0.18, 0.02);
      add(part, 'trim', boxG(0.14, 0.028, 0.018, 0.006), sx * 0.05, -0.17, 0.115, 0, 0, sx * -0.3);
      gemS(sx * 0.03, -0.03, 0.152, 1.05);
    }
  }

  // ---- FOREARMS
  for (const [part, sx] of [['fore_l', -1], ['fore_r', 1]] as [ArmorPiece, number][]) {
    const fadd = (key: ArmorMatKey | 'gem', geo: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx3 = 1, sy3 = sx3, sz3 = sx3): void =>
      add(part, key, geo, x, y, z + 0.01, rx, ry, rz, sx3, sy3, sz3);
    add(part, 'metal', loftY(FOREARM, 12, 6));
    const band = (y: number, r: number, t = 0.013): void => { fadd('trim', torusG(r, t, 14, 5), 0, y, 0.004, Math.PI / 2, 0, 0, 1, 1, 0.95); };
    const vambGem = (x = 0.06, y = -0.15): void => { fadd('gem', octaG(), sx * x, y, 0.086, 0, 0, 0, 0.024, 0.032, 0.014); };
    // Gold or silver bracer with a white front plate and trim bands.
    fadd('metal', loftY([[-0.37, 0.062, 0.067, 0.06], [-0.32, 0.07, 0.076, 0.068], [-0.2, 0.085, 0.093, 0.082], [-0.06, 0.092, 0.099, 0.089], [-0.01, 0.087, 0.093, 0.085]], 14, 6));
    band(-0.04, 0.076, 0.015); band(-0.325, 0.068, 0.013);
    fadd('trim', plateGeo([[-0.04, 0.02], [0.04, 0.02], [0.032, -0.22], [0, -0.28], [-0.032, -0.22]], 0.02, 0.004), sx * 0.052, -0.14, 0.062, 0, sx * 0.9, 0);
    fadd('accent', plateGeo([[-0.03, 0.0], [0.03, 0.0], [0.024, -0.17], [0, -0.22], [-0.024, -0.17]], 0.016, 0.004), sx * 0.056, -0.1, 0.07, 0, sx * 0.9, 0);
    if (st === 'emberplume') {
      vambGem(0.064, -0.15);
      fadd('glow', flatGeo(FLAME), sx * 0.078, -0.3, 0.02, 0, sx * 0.9, 0, 0.42, 0.42, 0.42);
    } else {
      vambGem(0.064, -0.15);
      fadd('gem', flatGeo(SKULL), sx * 0.062, -0.085, 0.078, -0.05, sx * 0.9, 0, 0.5, 0.5, 1);
      fadd('trim', coneG(0.022, 0.13, 6), sx * 0.06, -0.3, 0.03, 0, 0, sx * -0.5);
    }
  }

  // ---- LEGS (leg-local space)
  for (const [part, sx] of [['leg_l', -1], ['leg_r', 1]] as [ArmorPiece, number][]) {
    if (st === 'emberplume') {
      // Red trousers with a gold thigh ring, a small white-and-gold knee plate and a red gem.
      sleeve(add, part, 'cloth', THIGH, 14, 8);
      add(part, 'trim', torusG(0.108, 0.018, 14, 5), 0, -0.3, 0.004, Math.PI / 2, 0, 0, 1, 1, 0.98);
      add(part, 'accent', plateGeo([[-0.05, 0.02], [0.05, 0.02], [0.04, -0.15], [0, -0.21], [-0.04, -0.15]], 0.02, 0.005), sx * 0.112, -0.1, 0.035, 0, sx * 0.2, 0);
      add(part, 'trim', plateGeo([[-0.045, 0.012], [0.045, 0.012], [0.036, -0.13], [0, -0.18], [-0.036, -0.13]], 0.016, 0.004), sx * 0.125, -0.13, 0.04, 0, sx * 0.2, 0);
      add(part, 'gem', octaG(), sx * 0.14, -0.255, 0.05, 0, 0, 0, 0.022, 0.032, 0.014);
      add(part, 'trim', boxG(0.03, 0.2, 0.018, 0.006), sx * 0.135, -0.2, 0.03, 0, 0, sx * -0.16);
    } else {
      // Silver cuisse with a dark blue-grey wrap, silver side blade fin and a red gem.
      sleeve(add, part, 'metal', THIGH, 14, 8);
      add(part, 'metal', loftY([[-0.42, 0.086, 0.094, 0.084], [-0.34, 0.098, 0.104, 0.092], [-0.2, 0.116, 0.119, 0.104], [-0.06, 0.116, 0.114, 0.104], [0.02, 0.098, 0.102, 0.09]], 14, 6, -0.85, 1.7));
      add(part, 'trim', plateGeo([[-0.05, 0.02], [0.05, 0.02], [0.045, -0.3], [0, -0.4], [-0.045, -0.3]], 0.022, 0.005), sx * 0.115, -0.06, 0.03, 0, sx * 0.2, 0);
      add(part, 'accent', torusG(0.11, 0.022, 14, 6), 0, -0.36, 0.004, Math.PI / 2, 0, 0, 1, 1, 0.98);
      add(part, 'trim', plateGeo(BLADE.map(([x, y]) => [x * sx, y] as [number, number]), 0.024, 0.006), sx * 0.14, -0.1, 0.03, 0.1, sx * 0.3, sx * 0.1, 0.7, 0.78, 1);
      add(part, 'gem', octaG(), sx * 0.135, -0.24, 0.055, 0, 0, 0, 0.024, 0.034, 0.014);
    }
  }

  // ---- SHINS + BOOTS (shin-local space; boot sole flat at ARMOR_SOLE_Y)
  for (const [part, sx] of [['shin_l', -1], ['shin_r', 1]] as [ArmorPiece, number][]) {
    sleeve(add, part, 'metal', SHIN, 14, 8);
    bootParts(add, part, 'metal');
    add(part, 'cloth', loftY([[-0.42, 0.066, 0.07, 0.066, 0, 0.008], [-0.4, 0.073, 0.078, 0.074, 0, 0.008], [-0.375, 0.07, 0.073, 0.07, 0, 0.006]], 12, 2));
    add(part, 'trim', torusG(0.068, 0.011, 14, 4), 0, -0.4, 0.008, Math.PI / 2, 0, 0, 1, 1, 1.05);
    // Gold or silver knee crown with a red gem and the greave plate.
    add(part, 'metal', sphereG(), 0, 0.04, 0.055, 0.3, 0, 0, 0.084, 0.08, 0.072);
    add(part, 'trim', plateGeo([[-0.075, 0.04], [0, 0.105], [0.075, 0.04], [0.06, -0.04], [0, -0.1], [-0.06, -0.04]], 0.028, 0.006), 0, 0.04, 0.105, 0.22, 0, 0);
    add(part, 'gem', octaG(), 0, 0.05, 0.128, 0, 0, 0, 0.028, 0.04, 0.017);
    add(part, 'trim', torusG(0.073, 0.014, 14, 5), 0, -0.08, 0.006, Math.PI / 2, 0, 0, 1, 1, 1);
    add(part, 'trim', torusG(0.069, 0.012, 14, 5), 0, -0.3, 0.004, Math.PI / 2, 0, 0, 1, 1, 1.05);
    add(part, 'trim', plateGeo([[-0.046, 0.02], [0.046, 0.02], [0.05, -0.24], [0, -0.31], [-0.05, -0.24]], 0.024, 0.005), 0, 0.02, 0.1, -0.04, 0, 0);
    add(part, 'accent', plateGeo([[-0.034, 0.0], [0.034, 0.0], [0.038, -0.2], [0, -0.26], [-0.038, -0.2]], 0.018, 0.005), 0, 0.0, 0.108, -0.04, 0, 0);
    if (st === 'emberplume') {
      add(part, 'trim', coneG(0.024, 0.14, 6), sx * 0.07, 0.095, 0.02, 0, 0, sx * -0.62);
      add(part, 'glow', flatGeo(FLAME), sx * 0.07, -0.25, 0.0, 0, sx * 0.9, 0, 0.42, 0.42, 0.42);
    } else {
      add(part, 'trim', coneG(0.026, 0.16, 6), sx * 0.075, 0.055, 0.03, 0.1, 0, sx * -0.8);
      add(part, 'gem', flatGeo(SKULL), 0, -0.13, 0.122, -0.04, 0, 0, 0.62, 0.62, 1);
      add(part, 'glow', flatGeo(FLAME), sx * 0.07, -0.27, 0.0, 0, sx * 0.9, 0, 0.4, 0.4, 0.4);
    }
  }

  // ---- HEAD (head-local space, skull centre y 0.07; open face so the kept face and hair stay visible)
  const cap = (key: ArmorMatKey): void => { add('head', key, new THREE.SphereGeometry(1, 18, 11, Math.PI * 0.8, Math.PI * 1.4, 0, Math.PI * 0.64), 0, 0.1, -0.008, 0.05, 0, 0, 0.166, 0.19, 0.176); };
  const browBand = (y = 0.18, r = 0.146, t = 0.018): void => { add('head', 'trim', torusG(r, t, 20, 6), 0, y, -0.004, Math.PI / 2, 0, 0, 1, 1, 1.02); };
  const headGem = (y = 0.19, z = 0.145, sc = 1): void => { add('head', 'gem', octaG(), 0, y, z, 0, 0, 0, 0.03 * sc, 0.042 * sc, 0.018 * sc); };
  if (st === 'emberplume') {
    // Gold crown helm: gold cap, brow band, swept gold horns and side wings, a tall red plume and a red brow gem. Face stays open.
    cap('metal'); browBand(0.178, 0.148, 0.02);
    for (const sx of [-1, 1]) {
      add('head', 'trim', plateGeo(HORN.map(([a, b]) => [a * sx, b] as [number, number]), 0.03, 0.008), sx * 0.1, 0.2, -0.02, 0.12, sx * -0.5, sx * -0.42, 1.15, 1.15, 1);
      add('head', 'metal', plateGeo(BLADE.map(([x, y]) => [x * sx, y] as [number, number]), 0.024, 0.006), sx * 0.155, 0.14, -0.02, 0.1, sx * -0.9, sx * -0.75, 0.8, 0.8, 1);
      add('head', 'trim', plateGeo([[-0.04, 0.09], [0.045, 0.085], [0.05, 0.0], [0.02, -0.08], [-0.03, -0.045]], 0.02, 0.005), sx * 0.138, 0.08, 0.02, 0, sx * 1.4, 0);
      add('head', 'trim', coneG(0.022, 0.14, 6), sx * 0.13, 0.16, 0.0, 0.05, 0, sx * -0.95);
    }
    add('head', 'trim', coneG(0.036, 0.22, 6), 0, 0.33, 0.02, 0.08, 0, 0);
    add('head', 'cloth', flatGeo(FEATHER), 0, 0.33, -0.03, 0.2, 0, 0, 1.3, 1.45, 1);
    feathers('head', 'cloth', [[-0.05, 0.33, -0.04, 0.24, 0, 0.28, 1.05], [0.05, 0.33, -0.04, 0.24, 0, -0.28, 1.05]]);
    add('head', 'glow', flatGeo(FLAME), 0, 0.285, 0.105, 0.12, 0, 0, 0.5, 0.5, 0.5);
    headGem(0.2, 0.143, 1.05);
  } else {
    // Silver crown helm: silver cap, sharp crest and side horns, grey cheek guards, a red brow gem and a red plume on top. Face stays open.
    cap('metal'); browBand(0.178, 0.148, 0.02);
    add('head', 'trim', plateGeo(SHARD, 0.03, 0.008), 0, 0.24, 0.0, 0.1, 0, 0, 1.15, 1.15, 1);
    for (const sx of [-1, 1]) {
      add('head', 'metal', plateGeo(SHARD.map(([x, y]) => [x * sx, y] as [number, number]), 0.028, 0.007), sx * 0.1, 0.19, -0.02, 0.14, sx * -0.45, sx * -0.5, 1.1, 1.1, 1);
      add('head', 'trim', plateGeo(SHARD.map(([x, y]) => [x * sx, y] as [number, number]), 0.024, 0.006), sx * 0.155, 0.15, -0.02, 0.1, sx * -0.9, sx * -0.9, 0.8, 0.8, 1);
      add('head', 'accent', plateGeo([[-0.04, 0.09], [0.045, 0.085], [0.05, 0.0], [0.02, -0.08], [-0.03, -0.045]], 0.02, 0.005), sx * 0.138, 0.08, 0.02, 0, sx * 1.4, 0);
      add('head', 'trim', coneG(0.022, 0.15, 6), sx * 0.13, 0.17, 0.0, 0.05, 0, sx * -0.9);
    }
    add('head', 'trim', coneG(0.03, 0.18, 6), 0, 0.32, 0.03, 0.1, 0, 0);
    add('head', 'glow', flatGeo(FEATHER), 0, 0.34, -0.03, 0.2, 0, 0, 1.2, 1.35, 1);
    feathers('head', 'glow', [[-0.045, 0.33, -0.04, 0.24, 0, 0.3, 0.95], [0.045, 0.33, -0.04, 0.24, 0, -0.3, 0.95]]);
    headGem(0.2, 0.143, 1.05);
  }

  return B;
}

// ---------------------------------------------------------------- merged geometries + caches
const geoCache = new Map<string, Record<ArmorPiece, Partial<Record<ArmorMatKey, THREE.BufferGeometry>>>>();

export type ArmorGeoMap = Record<ArmorPiece, Partial<Record<ArmorMatKey, THREE.BufferGeometry>>>;

function buildRaw(def: ArmorDef, fits?: ArmorFitFeature[]): Buckets {
  return (ARMOR_B2_STYLES as readonly string[]).includes(def.style) ? buildArmorB2(def, fits)
    : (ARMOR_B3_STYLES as readonly string[]).includes(def.style) ? buildArmorB3(def, fits)
      : (ARMOR_B3B_STYLES as readonly string[]).includes(def.style) ? buildArmorB3b(def, fits)
        : buildArmor(def, fits);
}

/** Every tagged hem and clasp of a set, in part-local geometry space together with the plate it sits on. */
export function armorFitFeatures(def: ArmorDef): ArmorFitFeature[] {
  const fits: ArmorFitFeature[] = [];
  buildRaw(def, fits);
  return fits;
}

/** Largest distance any vertex of a tagged piece stands off its reference plate (0 when it is seated or embedded). */
export function armorFitStandoff(feature: ArmorFitFeature): number {
  const refMesh = new THREE.Mesh(feature.refs[0]);
  refMesh.updateMatrixWorld(true);
  const ray = new THREE.Raycaster();
  const pos = feature.geo.attributes.position;
  const nrm = feature.geo.attributes.normal;
  const v = new THREE.Vector3(), n = new THREE.Vector3(), dir = new THREE.Vector3(), target = new THREE.Vector3();
  let max = 0;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    target.set(0, v.y, 0);
    dir.subVectors(target, v);
    const len = dir.length();
    if (len < 1e-6) continue;
    dir.multiplyScalar(1 / len);
    // A clasp has visible thickness: its outward face is meant to stand proud. The floating edge is on the rear /
    // rim vertices (normals facing the plate), so those are the ones that must be seated or embedded.
    if (feature.kind === 'clasp' && nrm) {
      n.fromBufferAttribute(nrm, i);
      if (n.dot(dir) < 0.2) continue;
      // Measure straight into the plate along the rear-facing normal (no grazing hits).
      dir.copy(n).multiplyScalar(-1);
    }
    ray.set(v, dir);
    const hit = ray.intersectObject(refMesh, false)[0];
    if (hit && hit.distance > max) max = hit.distance;
  }
  return max;
}

/** Merged geometry per part and material (one primitive per material actually used on that part). Cached by set id. */
export function armorGeometries(def: ArmorDef): ArmorGeoMap {
  const hit = geoCache.get(def.id);
  if (hit) return hit;
  const raw = buildRaw(def);
  const out = {} as ArmorGeoMap;
  for (const part of ARMOR_PIECES) {
    const dst: Partial<Record<ArmorMatKey, THREE.BufferGeometry>> = {};
    for (const key of ARMOR_MAT_KEYS) {
      const list = raw[part]?.[key];
      if (list && list.length > 0) dst[key] = cleanGeo(list);
    }
    out[part] = dst;
  }
  geoCache.set(def.id, out);
  return out;
}

/** Total triangles across all parts and materials. */
export function armorTriangleCount(def: ArmorDef): number {
  const geos = armorGeometries(def);
  let tris = 0;
  for (const part of ARMOR_PIECES) for (const key of ARMOR_MAT_KEYS) {
    const g = geos[part]?.[key];
    if (g) tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
  }
  return Math.round(tris);
}

/** Bounds of the assembled armor in body space (each part placed at the rig rest offset). */
export function armorBounds(def: ArmorDef): { min: [number, number, number]; max: [number, number, number] } {
  const geos = armorGeometries(def);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const v = new THREE.Vector3();
  for (const part of ARMOR_PIECES) {
    const off = ARMOR_PIECE_OFFSET[part];
    for (const key of ARMOR_MAT_KEYS) {
      const g = geos[part]?.[key];
      if (!g) continue;
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        for (let k = 0; k < 3; k++) { const c = v.getComponent(k) + off[k]; min[k] = Math.min(min[k], c); max[k] = Math.max(max[k], c); }
      }
    }
  }
  return { min: min as [number, number, number], max: max as [number, number, number] };
}

// ---------------------------------------------------------------- fallback meshes + materials
export interface ArmorMaterialSet {
  cloth: THREE.MeshStandardMaterial; accent: THREE.MeshStandardMaterial; metal: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial; glow: THREE.MeshStandardMaterial;
}
export interface ArmorMeshPart { part: ArmorPiece; key: ArmorMatKey; geometry: THREE.BufferGeometry; material: THREE.Material }

const matCache = new Map<string, ArmorMaterialSet>();

// Soft cloth look for the Crownwarden side ribbons: same approved base colour (no hue change), the shared cloth
// weave normal/roughness maps and a light-following sheen, in one MeshPhysicalMaterial (same draw call).
export function makeArmorRibbonMaterial(def: ArmorDef, src?: THREE.MeshStandardMaterial): THREE.MeshPhysicalMaterial {
  const tex = getTextures();
  const m = new THREE.MeshPhysicalMaterial({
    name: ARMOR_MAT_NAMES.cloth, color: src ? src.color.clone() : new THREE.Color(def.cloth),
    vertexColors: true, metalness: 0, roughness: 0.84, side: THREE.DoubleSide,
    normalMap: tex.clothNormal, normalScale: new THREE.Vector2(0.8, 0.8),
    sheen: 0.55, sheenRoughness: 0.38,
    sheenColor: new THREE.Color(def.cloth).lerp(new THREE.Color(0xffffff), 0.4),
    envMapIntensity: 0.55, clearcoat: 0, clearcoatRoughness: 0.5
  });
  onHeroMaps((p) => {
    if (p.fabricN) { m.normalMap = p.fabricN; m.normalScale.set(0.9, 0.9); m.needsUpdate = true; }
    if (p.fabricR) { m.roughnessMap = p.fabricR; m.needsUpdate = true; }
  });
  return m;
}

/** Adds simple planar UVs so the shared cloth weave maps cover the ribbon (the GLB stays UV-free and compact). */
export function addRibbonUVs(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  if (geo.attributes.uv) return geo;
  const p = geo.attributes.position;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    uv[i * 2] = (x + z * 0.6) * 3.2; uv[i * 2 + 1] = y * 3.4;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

/** True for the Crownwarden torso cloth ribbons (the only piece that uses the upgraded cloth look). */
export function isArmorRibbonPart(def: ArmorDef, part: ArmorPiece, key: ArmorMatKey): boolean {
  return def.style === 'crownwarden' && part === 'torso' && key === 'cloth';
}

export function armorFallbackMats(def: ArmorDef): ArmorMaterialSet {
  const hit = matCache.get(def.id);
  if (hit) return hit;
  const mk = (key: ArmorMatKey, color: number, metalness: number, roughness: number, emissive?: number, strength = 1, doubleSided = false): THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial({
      name: `${ARMOR_MAT_NAMES[key]}_${def.id}`, color, metalness, roughness, vertexColors: true, side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
      envMapIntensity: key === 'cloth' || key === 'accent' ? 0.55 : 1.35
    });
    if (emissive !== undefined) { m.emissive = new THREE.Color(emissive); m.emissiveIntensity = strength; }
    return m;
  };
  const set: ArmorMaterialSet = {
    cloth: mk('cloth', def.cloth, 0.0, 0.88, undefined, 0, true),
    accent: mk('accent', def.accent, 0.0, 0.92, undefined, 0, true),
    metal: mk('metal', def.metal, 0.86, 0.36),
    trim: mk('trim', def.trim, 1.0, 0.26),
    glow: mk('glow', def.glow, 0.1, 0.25, def.glow, 1.15, true)
  };
  matCache.set(def.id, set);
  return set;
}

/** All fallback mesh parts for one armor set: one mesh per (part, material) actually used. */
export function buildArmorFallbackParts(def: ArmorDef): ArmorMeshPart[] {
  const geos = armorGeometries(def);
  const mats = armorFallbackMats(def);
  const out: ArmorMeshPart[] = [];
  for (const part of ARMOR_PIECES) {
    for (const key of ARMOR_MAT_KEYS) {
      const g = geos[part]?.[key];
      if (!g) continue;
      if (isArmorRibbonPart(def, part, key)) {
        out.push({ part, key, geometry: addRibbonUVs(g), material: makeArmorRibbonMaterial(def, mats[key]) });
      } else {
        out.push({ part, key, geometry: g, material: mats[key] });
      }
    }
  }
  return out;
}

export function makeArmorMesh(part: ArmorMeshPart): THREE.Mesh {
  const mesh = new THREE.Mesh(part.geometry, part.material);
  mesh.name = `armor_${part.part}_${part.key}`;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
