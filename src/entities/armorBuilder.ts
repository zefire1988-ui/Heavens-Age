// Procedural builder for armor batch 1 (levels 1-100): six full-body armor sets built from the six reference
// pictures. Shared by the GLB writer (scripts/build-armor-glb.ts) and the in-game fallback mesh.
// Every set is built in the hero rig's own limb-local frames, so on equip each part binds straight onto the matching
// rig group (body, torso, arms, forearms, legs, shins, head) and moves with the skeleton. The standalone GLB places
// the same parts at the rig's rest offsets so the file is also a complete armor model on its own.
// Six PBR materials: cloth, accent cloth (fur / tabard), metal, trim, emissive gem and emissive glow.
// No image textures: vertex colours carry soft shading, so files stay small for phones.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ArmorDef, ArmorPiece } from '../../shared/armorSets';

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

// ---------------------------------------------------------------- geometry helpers
function loftY(knotsIn: Knot[], seg: number, rows: number, thetaStart = 0, thetaLen = Math.PI * 2, fold: { amp?: number; n?: number; phase?: number; hemWave?: number } = {}): THREE.BufferGeometry {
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

function place(g: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): THREE.BufferGeometry {
  g.applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz)
  ));
  return g;
}

const sphereG = (): THREE.BufferGeometry => new THREE.SphereGeometry(1, 10, 6);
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
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const grain = 0.5 + 0.5 * Math.sin(x * 149.1 + y * 83.7 + z * 61.3);
      const up = 0.5 + 0.5 * Math.min(1, Math.max(-1, nrm.getY(i)));
      const shade = Math.min(1, Math.max(0.7, 0.76 + 0.12 * up + 0.07 * grain));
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

function builder(def: ArmorDef) {
  const B = emptyBuckets();
  const add = (part: ArmorPiece, key: ArmorMatKey | 'gem', geo: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): void => {
    const k: ArmorMatKey = key === 'gem' ? 'glow' : key;
    const b = B[part]!;
    (b[k] ??= []).push(plain(place(geo, x, y, z, rx, ry, rz, sx, sy, sz)));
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
  [-0.24, 0.087, 0.093, 0.093], [-0.12, 0.096, 0.101, 0.1], [-0.02, 0.102, 0.104, 0.102],
  [0.05, 0.09, 0.09, 0.09], [0.095, 0.045, 0.05, 0.05]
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
// Boot last in shin-local space: covers the whole foot from heel to toe with the sole flat on ARMOR_SOLE_Y and the
// ankle rising to meet the greave (no gap at the ankle, no floating boot).
const BOOT: FootKnot[] = [
  [-0.14, 0.055, 0.036, -0.601], [-0.105, 0.086, 0.046, -0.588], [-0.04, 0.1, 0.062, -0.566],
  [0.03, 0.108, 0.076, -0.548], [0.085, 0.112, 0.082, -0.53], [0.14, 0.11, 0.072, -0.535],
  [0.2, 0.098, 0.057, -0.55], [0.26, 0.076, 0.04, -0.568], [0.3, 0.04, 0.021, -0.588]
];

// ---------------------------------------------------------------- set-specific dressing
function addFlame(add: ReturnType<typeof builder>['add'], part: ArmorPiece, x: number, y: number, z: number, ry: number, sc = 1, rz = 0): void {
  add(part, 'glow', flatGeo(FLAME), x, y, z, 0, ry, rz, sc, sc, sc);
}

function buildArmor(def: ArmorDef): Buckets {
  const { B, add } = builder(def);
  const st = def.style;
  const robeLike = st === 'robe' || st === 'verdant' || st === 'radiant';
  const plateLike = st === 'plate' || st === 'crystal' || st === 'forest';

  // ============================================================ TORSO
  const torsoKnots: Knot[] = [
    [0.06, 0.236, 0.168, 0.178], [0.14, 0.234, 0.164, 0.173], [0.26, 0.218, 0.153, 0.158],
    [0.37, 0.22, 0.16, 0.156], [0.47, 0.246, 0.19, 0.164], [0.56, 0.278, 0.202, 0.176],
    [0.63, 0.29, 0.186, 0.18], [0.685, 0.225, 0.15, 0.155], [0.725, 0.125, 0.108, 0.118]
  ];
  if (plateLike) {
    add('torso', 'metal', loftY(torsoKnots, 20, 9));
  } else {
    add('torso', 'cloth', loftY(torsoKnots.map((k) => [k[0], k[1] - 0.006, k[2] - 0.006, (k[3] ?? 0) - 0.006, k[4], k[5]] as Knot), 18, 9));
  }
  // Gorget: a high collar and neck guard so the kept neck skin is framed, not left bare (the class jacket collar is hidden).
  add('torso', plateLike ? 'metal' : 'cloth', loftY([[0.64, 0.128, 0.115, 0.125], [0.71, 0.1, 0.095, 0.098, 0, -0.004], [0.78, 0.086, 0.084, 0.086, 0, 0.004], [0.85, 0.086, 0.084, 0.086, 0, 0.012]], 16, 5));
  add('torso', 'trim', loftY([[0.835, 0.09, 0.087, 0.09, 0, 0.012], [0.872, 0.09, 0.087, 0.09, 0, 0.012]], 16, 1));
  add('torso', 'trim', loftY([[0.675, 0.137, 0.122, 0.13], [0.705, 0.127, 0.113, 0.122, 0, -0.004], [0.732, 0.108, 0.1, 0.106, 0, -0.004]], 18, 2));
  // Center belt buckle gem / plate (the belt ring itself is the body belt at body y 1.235-1.385).
  add('torso', 'gem', octaG(), 0, 0.105, 0.192, 0, 0, 0, 0.028, 0.036, 0.016);
  add('torso', 'trim', boxG(0.085, 0.07, 0.016, 0.012), 0, 0.105, 0.18, 0, 0, Math.PI / 4);

  // ============================================================ BODY / SKIRT / TASSETS (body-local)
  // One belt ring sits over the torso hem (the torso shell ends at body y 1.34 inside it) and over the skirt top.
  add('body', 'trim', loftY([[1.235, 0.244, 0.17, 0.19], [1.28, 0.254, 0.178, 0.198], [1.34, 0.258, 0.182, 0.2], [1.385, 0.246, 0.166, 0.186]], 22, 3));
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
      add('body', 'gem', octaG(), 0, 1.31, 0.204, 0, 0, 0, 0.03, 0.036, 0.018);
      add('body', 'trim', boxG(0.11, 0.08, 0.02, 0.012), 0, 1.31, 0.19, 0, 0, Math.PI / 4);
      for (const sx of [-1, 1]) {
        add('body', 'trim', plateGeo([[-0.055, 0], [0.055, 0], [0.045, -0.22], [0, -0.28], [-0.045, -0.22]], 0.018, 0.004), sx * 0.17, 1.3, 0.14, -0.06, sx * -0.5, sx * -0.16);
        add('body', 'cloth', plateGeo([[-0.06, 0], [0.06, 0], [0.05, -0.3], [0, -0.38], [-0.05, -0.3]], 0.016, 0.004), sx * 0.16, 1.26, 0.152, -0.06, sx * -0.5, sx * -0.16, 1, 1, 1);
      }
    } else {
      // Forest: brown and green robe skirt with a green tabard panel, gold trim and leaf hip plates.
      const skirtKnots: Knot[] = [[1.27, 0.228, 0.152, 0.176], [1.1, 0.248, 0.168, 0.19], [0.8, 0.294, 0.198, 0.218], [0.44, 0.348, 0.234, 0.254]];
      add('body', 'cloth', loftY(skirtKnots, 24, 10, 0.42, Math.PI * 2 - 0.84, { amp: 0.035, n: 7, phase: 0.6, hemWave: 0.018 }));
      add('body', 'trim', loftY(skirtKnots.map((k) => [k[0], (k[1] as number) + 0.006, (k[2] as number) + 0.006, (k[3] as number) + 0.006] as Knot), 3, 10, 0.42, 0.13));
      add('body', 'trim', loftY(skirtKnots.map((k) => [k[0], (k[1] as number) + 0.006, (k[2] as number) + 0.006, (k[3] as number) + 0.006] as Knot), 3, 10, Math.PI * 2 - 0.55, 0.13));
      add('body', 'trim', loftY([[0.44, 0.355, 0.24, 0.26], [0.495, 0.352, 0.238, 0.258]], 24, 1, 0.42, Math.PI * 2 - 0.84));
      add('body', 'accent', loftY([[1.26, 0.13, 0.172, 0.172], [1.02, 0.152, 0.204, 0.204], [0.7, 0.192, 0.242, 0.242], [0.47, 0.226, 0.268, 0.268]], 10, 8, -0.5, 1.0, { amp: 0.01, n: 4, phase: 0.4 }));
      add('body', 'trim', loftY([[0.52, 0.218, 0.262, 0.262], [0.49, 0.222, 0.266, 0.266]], 10, 1, -0.5, 1.0));
      add('body', 'gem', octaG(), 0, 1.31, 0.204, 0, 0, 0, 0.034, 0.042, 0.018);
      add('body', 'trim', boxG(0.12, 0.085, 0.02, 0.014), 0, 1.31, 0.19, 0, 0, Math.PI / 4);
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
    add('body', 'cloth', loftY(skirtKnots, 24, 10, 0.42, Math.PI * 2 - 0.84, { amp: 0.032, n: 7, phase: 0.5, hemWave: 0.016 }));
    const edgeKnots = (grow: number): Knot[] => skirtKnots.map((k) => [k[0], (k[1] as number) + grow, (k[2] as number) + grow, (k[3] as number) + grow] as Knot);
    add('body', 'trim', loftY(edgeKnots(0.006), 3, 10, 0.42, 0.13));
    add('body', 'trim', loftY(edgeKnots(0.006), 3, 10, Math.PI * 2 - 0.55, 0.13));
    add('body', 'trim', loftY([[hem, 0.376, 0.255, 0.277], [hem + 0.055, 0.373, 0.253, 0.275]], 24, 1, 0.42, Math.PI * 2 - 0.84));
    // Front tabard (wide apron panel that fills part of the open front).
    add('body', st === 'robe' ? 'cloth' : 'accent', loftY([[1.26, 0.14, 0.17, 0.17], [1.02, 0.16, 0.2, 0.2], [0.7, 0.2, 0.238, 0.238], [0.45, 0.235, 0.266, 0.266]], 10, 8, -0.5, 1.0, { amp: 0.008, n: 4, phase: 0.3 }));
    add('body', 'gem', octaG(), 0, 1.31, 0.204, 0, 0, 0, 0.03, 0.038, 0.016);
    add('body', 'trim', boxG(0.105, 0.08, 0.02, 0.012), 0, 1.31, 0.19, 0, 0, Math.PI / 4);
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
      add('body', 'glow', loftY([[hem + 0.058, 0.377, 0.256, 0.278], [hem + 0.012, 0.379, 0.258, 0.28]], 24, 1, 0.42, Math.PI * 2 - 0.84));
    } else {
      // Radiant: gold band at the top of the white tabard and a glowing band near its hem.
      add('body', 'trim', loftY([[1.0, 0.168, 0.212, 0.212], [0.972, 0.172, 0.216, 0.216]], 10, 1, -0.5, 1.0));
      add('body', 'glow', loftY([[0.505, 0.236, 0.271, 0.271], [0.462, 0.24, 0.275, 0.275]], 10, 1, -0.5, 1.0));
      add('body', 'glow', loftY([[hem + 0.055, 0.373, 0.252, 0.274], [hem, 0.376, 0.254, 0.276]], 24, 1, 0.42, Math.PI * 2 - 0.84));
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
    add(part, bootKey, loftZ(BOOT, 14, 8, ARMOR_SOLE_Y));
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

// ---------------------------------------------------------------- merged geometries + caches
const geoCache = new Map<string, Record<ArmorPiece, Partial<Record<ArmorMatKey, THREE.BufferGeometry>>>>();

export type ArmorGeoMap = Record<ArmorPiece, Partial<Record<ArmorMatKey, THREE.BufferGeometry>>>;

/** Merged geometry per part and material (one primitive per material actually used on that part). Cached by set id. */
export function armorGeometries(def: ArmorDef): ArmorGeoMap {
  const hit = geoCache.get(def.id);
  if (hit) return hit;
  const raw = buildArmor(def);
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
      if (g) out.push({ part, key, geometry: g, material: mats[key] });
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
