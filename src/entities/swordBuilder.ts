// Procedural builder for the sword collection (shared by the GLB writer and the in-game fallback mesh).
// Every sword uses five PBR primitives: blade, bright/glowing edge, trim (guard/pommel), grip and gem(s).
// Vertex colours carry a subtle forge shading; no image textures are needed, so each file stays small for phones.
// Weapon-local axes match the hero greatsword: +Y runs from the pommel to the blade tip, +X across the width, +Z thickness.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { SwordDef } from '../../shared/swordCollection';

export type CollectionMatKey = 'blade' | 'edge' | 'trim' | 'grip' | 'gem';
export const COLLECTION_MAT_KEYS: readonly CollectionMatKey[] = ['blade', 'edge', 'trim', 'grip', 'gem'];
export const COLLECTION_MAT_NAMES: Record<CollectionMatKey, string> = {
  blade: 'SwordBlade', edge: 'SwordEdge', trim: 'SwordTrim', grip: 'SwordGrip', gem: 'SwordGem'
};
export const SWORD_GRIP_Y = 0.19;
export const SWORD_POMMEL_BOTTOM = 0.042;

type Pt = [number, number];
type BucketMap = Record<CollectionMatKey, THREE.BufferGeometry[]>;

const guardY = 0.385;
const guardTopY = 0.43;

// ---------------------------------------------------------------- geometry helpers
function plate(outline: Pt[], depth: number, bevel: number, zc = 0): THREE.BufferGeometry {
  const sh = new THREE.Shape();
  sh.moveTo(outline[0][0], outline[0][1]);
  for (let i = 1; i < outline.length; i++) sh.lineTo(outline[i][0], outline[i][1]);
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, {
    depth: Math.max(0.0005, depth - 2 * bevel), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel,
    bevelSegments: 1, steps: 1, curveSegments: 1
  });
  g.translate(0, 0, zc - (depth - 2 * bevel) / 2);
  g.computeVertexNormals();
  return g;
}

function bothFaces(outline: Pt[], z: number, depth: number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (const s of [1, -1]) {
    const g = plate(outline, depth, 0, s * z);
    out.push(g);
  }
  return out;
}

function lathe(profile: [number, number][], seg: number): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(profile.map((p) => new THREE.Vector2(p[0], p[1])), seg);
  g.computeVertexNormals();
  return g;
}
function torus(r: number, tube: number, seg: number, tubeSeg: number, y: number): THREE.BufferGeometry {
  const g = new THREE.TorusGeometry(r, tube, tubeSeg, seg);
  g.rotateX(Math.PI / 2);
  g.translate(0, y, 0);
  return g;
}
function place(geo: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): THREE.BufferGeometry {
  geo.applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz)
  ));
  return geo;
}
const octa = (): THREE.BufferGeometry => new THREE.OctahedronGeometry(1, 0);
const ico = (): THREE.BufferGeometry => new THREE.IcosahedronGeometry(1, 1);
const mirrorX = (poly: Pt[]): Pt[] => poly.map(([x, y]) => [-x, y] as Pt).reverse();

// ---------------------------------------------------------------- blade profile
const SHAPE_T = 28;

function profileAt(def: SwordDef, t: number): { x: number; w: number; z: number } {
  const len = def.length - guardTopY;
  let w = def.width;
  switch (def.shape) {
    case 'greatsword':
      w *= t < 0.13 ? 0.82 + (t / 0.13) * 0.18 : 0.99 - 0.16 * Math.pow((t - 0.13) / 0.87, 1.4);
      break;
    case 'straight':
      w *= 1 - 0.22 * t;
      break;
    case 'thin':
      w *= 1 - 0.12 * t;
      break;
    case 'curved':
      w *= 0.68 + 0.52 * Math.sin(Math.min(1, t * 1.18) * Math.PI * 0.66);
      break;
    case 'cleaver':
      w *= 0.82 + 0.28 * Math.sin(Math.min(1, t * 1.05) * Math.PI * 0.72);
      break;
    case 'leaf':
      w *= 0.32 + 0.88 * Math.sin(Math.min(1, t * 1.1) * Math.PI * 0.92);
      break;
    case 'crystal':
      w *= 0.62 + 0.46 * Math.sin(Math.min(1, t * 1.08) * Math.PI * 1.12) + 0.08 * Math.sin(t * Math.PI * 4);
      break;
    case 'flame':
      w *= (0.78 + 0.34 * Math.abs(Math.sin(t * Math.PI * 2.6))) * (1 - 0.18 * t);
      break;
    case 'spiked':
      w *= 0.92 - 0.2 * t + 0.06 * Math.abs(Math.sin(t * Math.PI * 7));
      break;
    case 'tech':
      w *= t < 0.86 ? 0.94 - 0.08 * t : 0.86 - ((t - 0.86) / 0.14) * 0.6;
      break;
    case 'axe':
      // Thin neck from the socket, then a broad chopper cheek for the top of the head.
      w *= 0.34 + 0.94 * Math.min(1, Math.pow(t / 0.72, 1.9));
      break;
  }
  // Tip taper: a clean point at t = 1 for every shape. The axe closes only in the last 5% of its length so the
  // top stays a broad chopper edge instead of a spike.
  const tip = def.shape === 'axe'
    ? (t > 0.95 ? Math.pow(Math.max(0, 1 - (t - 0.95) / 0.05), 0.5) : 1)
    : (t > 0.9 ? Math.pow(Math.max(0, 1 - (t - 0.9) / 0.1), 0.85) : 1);
  w = Math.max(0.003, w * tip);
  let cx = 0;
  if (def.shape === 'curved') cx = def.curve * Math.pow(t, 1.55);
  else if (def.shape === 'flame') cx = def.curve * Math.pow(t, 1.25) + 0.022 * Math.sin(t * Math.PI * 4.2) * Math.min(1, t * 2);
  else if (def.shape === 'cleaver') cx = def.curve * t + (t < 0.08 ? 0.02 : 0);
  else cx = def.curve * Math.pow(t, 1.5);
  const z = Math.max(0.007, def.width * 0.26 * (1 - 0.55 * t));
  void len;
  return { x: cx, w, z };
}

function bladeGeometry(def: SwordDef, key: 'blade' | 'edge'): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Cross-section stations around the blade (front face then back face).
  const stations: [number, number][] = [
    [-1, 0], [-0.86, 0.55], [-0.36, 0.94], [0, 1.14], [0.36, 0.94], [0.86, 0.55],
    [1, 0], [0.86, -0.55], [0.36, -0.94], [0, -1.14], [-0.36, -0.94], [-0.86, -0.55], [-1, 0]
  ];
  if (key === 'blade') {
    const pos: number[] = []; const idx: number[] = [];
    for (let i = 0; i <= SHAPE_T; i++) {
      const t = i / SHAPE_T;
      const p = profileAt(def, t);
      const y = guardTopY + t * (def.length - guardTopY);
      for (const [u, s] of stations) {
        pos.push(p.x + u * p.w, y, s * p.z);
      }
    }
    const ring = stations.length;
    for (let i = 0; i < SHAPE_T; i++) {
      for (let k = 0; k < ring - 1; k++) {
        const a = i * ring + k, b = a + 1, c = (i + 1) * ring + k, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    // Base cap.
    for (let k = 1; k < ring - 2; k++) idx.push(0, k + 1, k);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    parts.push(g);
  } else {
    // Cutting-edge ribbons along both sides, slightly proud of the blade faces.
    const side = (sgn: 1 | -1): Pt[] => {
      const outer: Pt[] = [], inner: Pt[] = [];
      const steps = 16;
      for (let i = 0; i <= steps; i++) {
        const t = 0.015 + (i / steps) * 0.98;
        const p = profileAt(def, t);
        const y = guardTopY + t * (def.length - guardTopY);
        const band = Math.min(0.02, p.w * 0.22);
        outer.push([p.x + sgn * p.w, y]);
        inner.push([p.x + sgn * (p.w - band), y]);
      }
      // Collapse the tip into a point.
      const poly = [...outer, ...inner.reverse()];
      // Remove consecutive duplicates (CRITICAL for extrude triangulation).
      const clean: Pt[] = [];
      for (const q of poly) {
        const last = clean[clean.length - 1];
        if (!last || Math.hypot(q[0] - last[0], q[1] - last[1]) > 1e-5) clean.push(q);
      }
      return clean;
    };
    for (const sgn of [1, -1] as const) {
      const poly = sgn === 1 ? side(1) : side(1).map(([x, y]) => [-x, y] as Pt).reverse();
      parts.push(plate(poly, 0.014, 0.003, 0));
    }
    if (def.shape === 'crystal' || def.shape === 'flame') {
      // Inner glowing edge along the tip spine.
      const spine: Pt[] = [[-0.005, guardTopY + 0.18], [0.005, guardTopY + 0.18], [0.003, def.length - 0.04], [0, def.length - 0.01], [-0.003, def.length - 0.04]];
      parts.push(...bothFaces(spine, 0.016, 0.006));
    }
  }
  return cleanGeometry(parts);
}

// ---------------------------------------------------------------- guard, grip, pommel, gems
function guardGeometry(def: SwordDef, key: 'trim' | 'gem' | 'grip' | 'edge'): THREE.BufferGeometry[] {
  const g = def.guard;
  const out: THREE.BufferGeometry[] = [];
  const zGuard = 0.05;
  if (key === 'trim') {
    const style = def.guardStyle;
    // Centre block under the blade.
    out.push(plate([[-g * 0.22, 0.33], [g * 0.22, 0.33], [g * 0.3, 0.43], [-g * 0.3, 0.43]], zGuard * 1.2, 0.01, 0));
    if (style === 'cross') {
      const bar: Pt[] = [
        [-g, 0.365], [-g * 0.72, 0.345], [0, 0.36], [g * 0.72, 0.345], [g, 0.365],
        [g, 0.405], [g * 0.62, 0.43], [0, 0.415], [-g * 0.62, 0.43], [-g, 0.405]
      ];
      out.push(plate(bar, zGuard, 0.012, 0));
      for (const sx of [-1, 1]) {
        const wing: Pt[] = [[sx * g * 0.7, 0.38], [sx * g * 1.08, 0.335], [sx * g * 0.94, 0.39], [sx * g * 1.12, 0.425], [sx * g * 0.72, 0.415]];
        out.push(plate(sx === 1 ? wing : wing.slice().reverse(), zGuard * 0.8, 0.008, 0));
        out.push(place(new THREE.ConeGeometry(0.022, g * 0.7, 6), sx * g * 0.84, 0.36, 0, 0, 0, sx * -1.05));
      }
    } else if (style === 'wing') {
      for (const sx of [-1, 1]) {
        const wing: Pt[] = [
          [sx * g * 0.16, 0.40], [sx * g * 0.72, 0.47], [sx * g * 1.05, 0.46], [sx * g * 0.86, 0.405],
          [sx * g * 1.02, 0.35], [sx * g * 0.6, 0.36], [sx * g * 0.18, 0.35]
        ];
        out.push(plate(sx === 1 ? wing : wing.slice().reverse(), zGuard * 0.9, 0.01, 0));
        out.push(place(new THREE.ConeGeometry(0.02, g * 0.55, 6), sx * g * 0.78, 0.47, 0, 0, 0, sx * -0.35));
        out.push(place(new THREE.SphereGeometry(0.025, 6, 4), sx * g * 0.52, 0.40, 0));
      }
    } else if (style === 'ring') {
      out.push(torus(g * 0.62, 0.022, 16, 6, guardY + 0.004));
      out.push(place(new THREE.CylinderGeometry(0.024, 0.024, g * 1.4, 8), 0, guardY + 0.004, 0, 0, 0, Math.PI / 2));
      for (const sx of [-1, 1]) out.push(place(new THREE.ConeGeometry(0.02, 0.09, 6), sx * g * 0.94, guardY + 0.004, 0, 0, 0, sx * -Math.PI / 2));
    } else if (style === 'crystal') {
      for (const sx of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
          const a = 0.42 + i * 0.34;
          const r = g * (0.62 + i * 0.13);
          out.push(place(new THREE.ConeGeometry(0.03 - i * 0.005, 0.19 + i * 0.04, 5), sx * Math.cos(a) * r, guardY + Math.sin(a) * 0.11, 0, 0, 0, sx * (-1.15 + i * 0.25)));
        }
      }
      out.push(plate([[-g * 0.35, 0.36], [0, 0.345], [g * 0.35, 0.36], [g * 0.24, 0.425], [0, 0.44], [-g * 0.24, 0.425]], zGuard, 0.01, 0));
    } else if (style === 'flame') {
      for (const sx of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
          const bx = sx * g * (0.25 + i * 0.28), by = 0.385 + i * 0.008;
          const h = 0.13 + i * 0.03;
          out.push(place(new THREE.ConeGeometry(0.034 - i * 0.005, h, 6), bx, by + h * 0.2, 0, 0, 0, sx * (0.55 + i * 0.18)));
        }
        out.push(plate(sx === 1 ? [[0.08, 0.38], [g * 0.9, 0.46], [g, 0.40], [g * 0.8, 0.37], [0.1, 0.35]] : [[-0.08, 0.38], [-g * 0.9, 0.46], [-g, 0.40], [-g * 0.8, 0.37], [-0.1, 0.35]], zGuard * 0.8, 0.009, 0));
      }
    } else if (style === 'socket') {
      // Square socket loop round the handle top under the axe head (a frame of four flat bars).
      const hw = g * 0.72, hh = g * 0.56, cy = guardY - 0.045, bar = 0.03;
      for (const sx of [-1, 1]) out.push(place(new THREE.BoxGeometry(bar, hh * 2 + bar, zGuard * 1.25), sx * hw, cy, 0));
      for (const sy of [-1, 1]) out.push(place(new THREE.BoxGeometry(hw * 2 + bar, bar, zGuard * 1.25), 0, cy + sy * hh, 0));
    } else { // coral
      for (const sx of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          const a = 0.25 + i * 0.38;
          const len = 0.16 + (i % 2) * 0.07;
          const bx = sx * Math.cos(a) * g * 0.62, by = guardY + Math.sin(a) * 0.07;
          out.push(place(new THREE.ConeGeometry(0.024, len, 5), sx * (Math.cos(a) * g * 0.62 + Math.cos(a) * len * 0.3), by + Math.sin(a) * len * 0.35, 0, 0, 0, sx * (-0.9 + i * 0.42)));
          out.push(place(new THREE.SphereGeometry(0.02, 6, 4), bx, by, 0));
          void bx;
        }
      }
      out.push(torus(g * 0.36, 0.018, 12, 5, guardY));
    }
    // Pommel cap and counterweight.
    out.push(lathe([[0.0, SWORD_POMMEL_BOTTOM], [0.028, 0.06], [0.038, 0.085], [0.026, 0.105], [0.0, 0.112]], 8));
    out.push(place(new THREE.ConeGeometry(0.022, 0.04, 6), 0, 0.062, 0, Math.PI, 0, 0));
    // Spine spikes (if the design has them).
    const spikes = def.spikes ?? 0;
    for (let i = 0; i < spikes; i++) {
      const t = 0.08 + (i / Math.max(1, spikes)) * 0.82;
      const p = profileAt(def, t);
      const y = guardTopY + t * (def.length - guardTopY);
      const sgn = i % 2 === 0 ? 1 : -1;
      const len = 0.065 + (i % 3) * 0.022;
      out.push(place(new THREE.ConeGeometry(0.018, len, 5), p.x + sgn * (p.w + len * 0.32), y, 0, 0, 0, sgn * -1.15));
    }
    // Runes / inlays on both blade faces.
    const runes = def.runes ?? 0;
    for (let i = 0; i < runes; i++) {
      const t = 0.16 + (i / Math.max(1, runes)) * 0.58;
      const p = profileAt(def, t);
      const y = guardTopY + t * (def.length - guardTopY);
      const rw = Math.min(0.05, p.w * 0.48), rh = 0.055;
      const chev: Pt[] = [[-rw, y + rh], [0, y], [rw, y + rh], [rw * 0.62, y + rh], [0, y + rh * 0.42], [-rw * 0.62, y + rh]];
      out.push(...bothFaces(chev.map(([x, yy]) => [p.x + x, yy] as Pt), p.z * 0.9 + 0.004, 0.007));
    }
    // Decorative studs: bring the triangle count into the 1,500-4,000 budget. The square socket frame has none.
    if (style !== 'socket') {
      const studGeo = new THREE.SphereGeometry(0.014, 6, 4);
      const studs = 6 + (def.sheetNo % 5);
      for (let i = 0; i < studs; i++) {
        const a = (i / studs) * Math.PI * 2;
        out.push(place(studGeo.clone(), Math.cos(a) * g * 0.55, guardY + 0.015 + Math.sin(a) * 0.028, 0.032));
      }
    }
  } else if (key === 'gem') {
    // Heart gem at the guard centre + optional gems in the guard wings / pommel.
    const gs = Math.max(0.035, Math.min(0.06, g * 0.32));
    out.push(place(new THREE.IcosahedronGeometry(gs, 0), 0, guardY + 0.005, 0.045, 0, 0, 0, 1, 1.25, 0.72));
    out.push(place(new THREE.IcosahedronGeometry(gs, 0), 0, guardY + 0.005, -0.045, 0, 0, 0, 1, 1.25, 0.72));
    const extra = def.gems ?? 1;
    for (let i = 1; i < extra; i++) {
      const sx = i % 2 === 0 ? 1 : -1;
      const gy = def.guardStyle === 'wing' || def.guardStyle === 'flame' || def.guardStyle === 'coral' ? guardY + 0.04 : guardY;
      const gx = sx * g * (0.5 + 0.08 * i);
      out.push(place(new THREE.OctahedronGeometry(gs * 0.55, 0), gx, gy, 0.04, 0, 0, 0, 0.9, 1.2, 0.7));
      out.push(place(new THREE.OctahedronGeometry(gs * 0.55, 0), gx, gy, -0.04, 0, 0, 0, 0.9, 1.2, 0.7));
    }
    // Pommel gem.
    out.push(place(new THREE.OctahedronGeometry(gs * 0.6, 0), 0, 0.075, 0.034, 0, 0, 0, 0.9, 1.1, 0.7));
  } else if (key === 'grip') {
    // Wrapped grip from the pommel cap to the guard block.
    out.push(lathe([
      [0.0, 0.1], [0.025, 0.105], [0.029, 0.14], [0.027, 0.19], [0.03, 0.24], [0.027, 0.29], [0.03, 0.335], [0.0, 0.345]
    ], 12));
    for (let i = 0; i < 6; i++) {
      const y = 0.12 + i * 0.036;
      out.push(torus(0.031, 0.006, 10, 4, y));
    }
    // Wrap ridge along the grip (subtle spiral).
    out.push(place(new THREE.CylinderGeometry(0.031, 0.031, 0.022, 8), 0, 0.333, 0));
  } else {
    // Edge material: small bright accents on the guard tips and pommel point (the axe socket has no guard spikes).
    if (def.guardStyle !== 'socket') for (const sx of [-1, 1]) out.push(place(new THREE.ConeGeometry(0.016, 0.08, 5), sx * g * 0.98, guardY + 0.004, 0, 0, 0, sx * -Math.PI / 2));
  }
  return out;
}

function cleanGeometry(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const cleanParts: THREE.BufferGeometry[] = [];
  for (const g0 of parts) {
    const g = g0.index ? g0.toNonIndexed() : g0.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    // Vertex colour: subtle forge shading, slightly brighter along +Y and with fine per-vertex variation.
    const pos = g.attributes.position;
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const grain = 0.5 + 0.5 * Math.sin(x * 173.3 + y * 91.7 + z * 57.1);
      const shade = Math.min(1, Math.max(0.72, 0.84 + 0.1 * grain + 0.06 * (y / 1.4)));
      col[i * 3] = shade; col[i * 3 + 1] = shade; col[i * 3 + 2] = shade;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const clean = new THREE.BufferGeometry();
    clean.setAttribute('position', pos.clone());
    clean.setAttribute('normal', g.attributes.normal.clone());
    clean.setAttribute('uv', g.attributes.uv.clone());
    clean.setAttribute('color', g.attributes.color.clone());
    cleanParts.push(clean);
  }
  return cleanParts.length === 1 ? cleanParts[0] : mergeGeometries(cleanParts, false)!;
}

const geoCache = new Map<string, Record<CollectionMatKey, THREE.BufferGeometry>>();

/** Five merged primitives (one per material) for one collection sword. Cached by sword id. */
export function collectionSwordGeometries(def: SwordDef): Record<CollectionMatKey, THREE.BufferGeometry> {
  const hit = geoCache.get(def.id);
  if (hit) return hit;
  const buckets: BucketMap = { blade: [], edge: [], trim: [], grip: [], gem: [] };
  buckets.blade.push(bladeGeometry(def, 'blade'));
  buckets.edge.push(bladeGeometry(def, 'edge'));
  buckets.edge.push(...guardGeometry(def, 'edge'));
  buckets.trim.push(...guardGeometry(def, 'trim'));
  buckets.grip.push(...guardGeometry(def, 'grip'));
  buckets.gem.push(...guardGeometry(def, 'gem'));
  const out = {} as Record<CollectionMatKey, THREE.BufferGeometry>;
  for (const key of COLLECTION_MAT_KEYS) out[key] = cleanGeometry(buckets[key]);
  geoCache.set(def.id, out);
  return out;
}

/** Total triangles across all five primitives. */
export function collectionSwordTriangleCount(def: SwordDef): number {
  const geos = collectionSwordGeometries(def);
  let tris = 0;
  for (const key of COLLECTION_MAT_KEYS) {
    const g = geos[key];
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
  }
  return Math.round(tris);
}

/** Bounds of the sword in weapon-local space. */
export function collectionSwordBounds(def: SwordDef): { minY: number; maxY: number; length: number } {
  const geos = collectionSwordGeometries(def);
  let minY = Infinity, maxY = -Infinity;
  for (const key of COLLECTION_MAT_KEYS) {
    const p = geos[key].attributes.position;
    for (let i = 0; i < p.count; i++) { minY = Math.min(minY, p.getY(i)); maxY = Math.max(maxY, p.getY(i)); }
  }
  return { minY, maxY, length: maxY - minY };
}

// ---------------------------------------------------------------- fallback + GLB parts
export interface CollectionSwordMaterialSet {
  blade: THREE.MeshStandardMaterial;
  edge: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial;
  grip: THREE.MeshStandardMaterial;
  gem: THREE.MeshStandardMaterial;
}
export interface CollectionSwordMeshPart { key: CollectionMatKey; geometry: THREE.BufferGeometry; material: THREE.Material }

const matCache = new Map<string, CollectionSwordMaterialSet>();

export function collectionSwordFallbackMats(def: SwordDef): CollectionSwordMaterialSet {
  const hit = matCache.get(def.id);
  if (hit) return hit;
  const mk = (key: CollectionMatKey, color: number, metalness: number, roughness: number, emissive?: number, strength = 1): THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial({
      name: `${COLLECTION_MAT_NAMES[key]}_${def.id}`, color, metalness, roughness, vertexColors: true,
      envMapIntensity: key === 'grip' ? 0.5 : 1.35
    });
    if (emissive !== undefined) { m.emissive = new THREE.Color(emissive); m.emissiveIntensity = strength; }
    return m;
  };
  const edgeEm = def.glowEdge;
  const gemEm = def.glowGem ?? def.gem;
  const set: CollectionSwordMaterialSet = {
    blade: mk('blade', def.blade, 1.0, 0.4),
    edge: mk('edge', def.edge, 1.0, 0.24, edgeEm, edgeEm !== undefined ? 1.6 : 0),
    trim: mk('trim', def.trim, 0.95, 0.34),
    grip: mk('grip', def.grip, 0.06, 0.86),
    gem: mk('gem', def.gem, 0.1, 0.08, gemEm, 1.9)
  };
  matCache.set(def.id, set);
  return set;
}

export function buildCollectionSwordFallbackMeshes(def: SwordDef): CollectionSwordMeshPart[] {
  const geos = collectionSwordGeometries(def);
  const mats = collectionSwordFallbackMats(def);
  return COLLECTION_MAT_KEYS.map((key) => ({ key, geometry: geos[key], material: mats[key] }));
}

export function makeCollectionSwordMesh(part: CollectionSwordMeshPart): THREE.Mesh {
  const mesh = new THREE.Mesh(part.geometry, part.material);
  mesh.name = `sword_${part.key}`;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
