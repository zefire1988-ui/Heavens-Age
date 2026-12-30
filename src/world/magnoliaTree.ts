// Hero cobalt-blue magnolia tree in the peg square (training yard) of Vardfjell citadel 0 only.
//
// One round pale-stone ring planter centred exactly on the training yard bounds, filled with dark soil,
// a band of blue pebbles and fallen blue petals that spill onto the paving. The trunk and spreading limbs are
// tapered bent tubes (no chunky cylinders); hundreds of cupped 6-9 petal blossoms and buds are built once into
// one merged geometry with baked vertex colours. Four meshes and four shared materials in total (4 draw calls),
// the bark, stone and soil maps come from the shared 4K town texture set. No lights, no per-frame particles.
import * as THREE from 'three';
import { TRAINING_YARD_CENTER, MAGNOLIA_PLANTER_RADIUS, citadelSurfaceTop } from '../../shared/citadelSpec';
import { useTownTex, TOWN_TEX_METRES } from '../core/townTex4k';

interface GeoData { pos: number[]; uv: number[]; col: number[]; idx: number[]; }
const newData = (): GeoData => ({ pos: [], uv: [], col: [], idx: [] });

function makeGeometry(d: GeoData, useColor: boolean, useUv: boolean): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(d.pos, 3));
  if (useUv) g.setAttribute('uv', new THREE.Float32BufferAttribute(d.uv, 2));
  if (useColor) g.setAttribute('color', new THREE.Float32BufferAttribute(d.col, 3));
  g.setIndex(d.idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/** Small deterministic PRNG (mulberry32), so every build gives the same tree. */
function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const UP = new THREE.Vector3(0, 1, 0);
const TMP = new THREE.Vector3();

/** Tapered bent tube along a polyline: shared ring vertices give smooth normals and metre-scaled bark UVs. */
function addTube(d: GeoData, pts: THREE.Vector3[], radii: number[], radial: number, tile: number): void {
  const n = pts.length;
  if (n < 2) return;
  const tangents: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    tangents.push(new THREE.Vector3().subVectors(b, a).normalize());
  }
  // Parallel-transport frame so the tube does not twist at bends.
  let nrm = new THREE.Vector3(1, 0, 0);
  if (Math.abs(nrm.dot(tangents[0])) > 0.9) nrm.set(0, 0, 1);
  nrm.addScaledVector(tangents[0], -nrm.dot(tangents[0])).normalize();
  let along = 0;
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      along += pts[i].distanceTo(pts[i - 1]);
      nrm.addScaledVector(tangents[i], -nrm.dot(tangents[i])).normalize();
    }
    const bin = new THREE.Vector3().crossVectors(tangents[i], nrm).normalize();
    const base = d.pos.length / 3;
    const r = radii[i];
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const cx = Math.cos(a), sy = Math.sin(a);
      d.pos.push(
        pts[i].x + (nrm.x * cx + bin.x * sy) * r,
        pts[i].y + (nrm.y * cx + bin.y * sy) * r,
        pts[i].z + (nrm.z * cx + bin.z * sy) * r
      );
      d.uv.push((j / radial) * (Math.PI * 2 * r) / tile, along / tile);
      d.col.push(1, 1, 1);
    }
    if (i > 0) {
      const prev = base - (radial + 1);
      for (let j = 0; j < radial; j++) {
        const a0 = prev + j, a1 = prev + j + 1, b0 = base + j, b1 = base + j + 1;
        d.idx.push(a0, b0, a1, a1, b0, b1);
      }
    }
  }
}

/** Grows an organic bent branch polyline from start along dir. */
function growPath(start: THREE.Vector3, dir: THREE.Vector3, len: number, segs: number, rand: () => number, curl: number, lift: number): { pts: THREE.Vector3[]; end: THREE.Vector3; dir: THREE.Vector3 } {
  const pts = [start.clone()];
  const p = start.clone();
  const d = dir.clone().normalize();
  for (let i = 1; i <= segs; i++) {
    const perp = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5);
    perp.addScaledVector(d, -perp.dot(d));
    if (perp.lengthSq() < 1e-6) perp.set(1, 0, 0);
    perp.normalize();
    d.addScaledVector(perp, curl * (0.5 + rand())).y += lift;
    d.normalize();
    p.addScaledVector(d, len / segs);
    pts.push(p.clone());
  }
  return { pts, end: p, dir: d };
}

function lerp(a: number, b: number, t: number): number { return a + (b - a) * t; }

/** A single petal: cupped 3 x 4 grid patch from the flower centre, tip flaring outward. */
function addPetal(d: GeoData, base: THREE.Vector3, F: THREE.Vector3, R: THREE.Vector3, U: THREE.Vector3, angle: number, len: number, width: number, col: THREE.Color): void {
  const ca = Math.cos(angle), sa = Math.sin(angle);
  const rad = TMP.clone().set(R.x * ca + U.x * sa, R.y * ca + U.y * sa, R.z * ca + U.z * sa).normalize();
  const tan = new THREE.Vector3(-R.x * sa + U.x * ca, -R.y * sa + U.y * ca, -R.z * sa + U.z * ca);
  const ts = [0, 0.55, 0.94], ss = [-1, 0, 1];
  const nc = ss.length;
  const start = d.pos.length / 3;
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i];
    const w = width * Math.sin(Math.PI * Math.pow(t, 0.72));
    for (let j = 0; j < nc; j++) {
      const s = ss[j];
      // Petal rises along F, leans outward along rad, and cups: the middle bows away from the axis.
      const out = len * (0.05 + 0.58 * Math.pow(t, 1.25)) + len * 0.18 * (1 - s * s) * (0.2 + 0.8 * t);
      const rise = len * (0.92 * t - 0.24 * t * t);
      const side = s * w;
      d.pos.push(
        base.x + rad.x * out + F.x * rise + tan.x * side,
        base.y + rad.y * out + F.y * rise + tan.y * side,
        base.z + rad.z * out + F.z * rise + tan.z * side
      );
      d.uv.push(0, 0);
      const shade = 0.72 + 0.28 * t;
      d.col.push(Math.min(1, col.r * shade), Math.min(1, col.g * shade), Math.min(1, col.b * shade));
    }
  }
  for (let i = 0; i < ts.length - 1; i++) {
    for (let j = 0; j < nc - 1; j++) {
      const a = start + i * nc + j, b = a + 1, c = a + nc, e = c + 1;
      d.idx.push(a, c, b, b, c, e);
    }
  }
}

const BLOSSOM_PALETTE = [0x1426c4, 0x1b3cd8, 0x2452ea, 0x2f6bff, 0x4a86ff, 0x7aa4ff, 0xcfe0ff];
function blossomColour(rand: () => number): THREE.Color {
  // Most blossoms deep cobalt to bright blue; a few pale highlights like the reference photo.
  const r = rand();
  let hex: number;
  if (r < 0.05) hex = BLOSSOM_PALETTE[6];
  else if (r < 0.16) hex = BLOSSOM_PALETTE[5];
  else if (r < 0.42) hex = BLOSSOM_PALETTE[4];
  else if (r < 0.72) hex = BLOSSOM_PALETTE[3];
  else hex = BLOSSOM_PALETTE[r < 0.86 ? 2 : 1];
  return new THREE.Color(hex);
}

/** One thick magnolia blossom: 6 to 9 cupped petals around a facing direction. */
function addBlossom(d: GeoData, pos: THREE.Vector3, face: THREE.Vector3, size: number, rand: () => number): void {
  const F = face.clone().normalize();
  const ref = Math.abs(F.y) > 0.92 ? new THREE.Vector3(1, 0, 0) : UP;
  const R = new THREE.Vector3().crossVectors(F, ref).normalize();
  const U = new THREE.Vector3().crossVectors(R, F).normalize();
  const petals = 6 + Math.floor(rand() * 4); // 6..9
  const col = blossomColour(rand);
  const offset = (Math.PI * 2) / petals * rand();
  for (let k = 0; k < petals; k++) {
    const a = offset + (k / petals) * Math.PI * 2 + (rand() - 0.5) * 0.16;
    const inner = k % 2 === 0;
    const len = size * (inner ? 1.0 : 0.88) * (0.92 + rand() * 0.16);
    const width = len * (0.42 + rand() * 0.08);
    const shade = 0.88 + rand() * 0.22;
    const pc = new THREE.Color(Math.min(1, col.r * shade), Math.min(1, col.g * shade), Math.min(1, col.b * shade));
    addPetal(d, pos, F, R, U, a, len, width, pc);
  }
}

/** A closed magnolia bud: low-poly tapered spindle in the blossom material. */
function addBud(d: GeoData, pos: THREE.Vector3, dir: THREE.Vector3, size: number, rand: () => number): void {
  const D = dir.clone().normalize();
  const ref = Math.abs(D.y) > 0.92 ? new THREE.Vector3(1, 0, 0) : UP;
  const R = new THREE.Vector3().crossVectors(D, ref).normalize();
  const B = new THREE.Vector3().crossVectors(D, R).normalize();
  const seg = 5, rings = 3;
  const ts = [0, 0.35, 1], prof = [0.3, 1.0, 0.06];
  const col = blossomColour(rand).multiplyScalar(0.82 + rand() * 0.14);
  const base = d.pos.length / 3;
  const r = size * 0.2;
  for (let i = 0; i < rings; i++) {
    const t = ts[i], rr = r * prof[i];
    for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      d.pos.push(pos.x + D.x * size * t + (R.x * c + B.x * s) * rr, pos.y + D.y * size * t + (R.y * c + B.y * s) * rr, pos.z + D.z * size * t + (R.z * c + B.z * s) * rr);
      d.uv.push(0, 0);
      const sh = 0.7 + 0.3 * t;
      d.col.push(Math.min(1, col.r * sh), Math.min(1, col.g * sh), Math.min(1, col.b * sh));
    }
  }
  for (let i = 0; i < rings - 1; i++) for (let j = 0; j < seg; j++) {
    const a0 = base + i * (seg + 1) + j, a1 = a0 + 1, b0 = a0 + seg + 1, b1 = b0 + 1;
    d.idx.push(a0, b0, a1, a1, b0, b1);
  }
}

/** Flat fallen petal lying on the soil or the paving. */
function addFallenPetal(d: GeoData, x: number, y: number, z: number, yaw: number, len: number, col: THREE.Color): void {
  const dx = Math.cos(yaw), dz = Math.sin(yaw);
  const sx = -dz, sz = dx;
  const ts = [0, 0.52, 1], ss = [-1, 0, 1];
  const width = len * 0.46;
  const base = d.pos.length / 3;
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i], w = width * Math.sin(Math.PI * (0.1 + 0.86 * t));
    for (let j = 0; j < ss.length; j++) {
      const s = ss[j];
      const along = (t - 0.5) * len;
      d.pos.push(x + dx * along + sx * s * w, y + 0.02 * (1 - s * s) * Math.sin(Math.PI * t), z + dz * along + sz * s * w);
      d.uv.push(0, 0);
      const sh = 0.82 + 0.22 * t;
      d.col.push(Math.min(1, col.r * sh), Math.min(1, col.g * sh), Math.min(1, col.b * sh));
    }
  }
  for (let i = 0; i < ts.length - 1; i++) for (let j = 0; j < ss.length - 1; j++) {
    const a = base + i * 3 + j, b = a + 1, c = a + 3, e = c + 1;
    d.idx.push(a, b, c, b, e, c);
  }
}

/** Adds a rotated box (ring stone block) with metre-scaled UVs on every face. */
function addBlock(d: GeoData, cx: number, cy: number, cz: number, w: number, h: number, t: number, yaw: number, col: THREE.Color, tile: number): void {
  const hx = w / 2, hy = h / 2, hz = t / 2;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const faces: { n: [number, number, number]; v: [number, number, number][]; uw: number; uh: number }[] = [
    { n: [1, 0, 0], v: [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz]], uw: t, uh: h },
    { n: [-1, 0, 0], v: [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz]], uw: t, uh: h },
    { n: [0, 1, 0], v: [[-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz]], uw: w, uh: t },
    { n: [0, -1, 0], v: [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz]], uw: w, uh: t },
    { n: [0, 0, 1], v: [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]], uw: w, uh: h },
    { n: [0, 0, -1], v: [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]], uw: w, uh: h }
  ];
  const uvs: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const seedU = (cx * 0.37 + cz * 0.21) % 1, seedV = (cy * 0.53 + w * 0.17) % 1;
  for (const f of faces) {
    const start = d.pos.length / 3;
    for (let k = 0; k < 4; k++) {
      const [lx, ly, lz] = f.v[k];
      d.pos.push(cx + lx * c - lz * s, cy + ly, cz + lx * s + lz * c);
      d.uv.push(uVs0(uvs[k][0], f.uw, tile, seedU), uvs[k][1] * f.uh / tile + seedV);
      // Lower faces a touch darker, so the ring blocks read as cut stone with a grounded base.
      const sh = ly < 0 ? 0.86 : 1.0;
      d.col.push(col.r * sh, col.g * sh, col.b * sh);
    }
    d.idx.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }
}
function uVs0(u: number, w: number, tile: number, seed: number): number { return u * w / tile + seed; }

/** Low-poly rounded pebble (20 triangles) with baked colour and metre-scaled UVs. */
function addPebble(d: GeoData, x: number, y: number, z: number, rx: number, ry: number, rz: number, col: THREE.Color, tile: number, yaw: number): void {
  const seg = 5, rings = 3; // lat -90, 0, +90 degrees: two bands
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const base = d.pos.length / 3;
  for (let i = 0; i < rings; i++) {
    const lat = -Math.PI / 2 + (i / (rings - 1)) * Math.PI;
    const rr = Math.cos(lat), yy = Math.sin(lat);
    for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * Math.PI * 2;
      const lx = Math.cos(a) * rr * rx, lz = Math.sin(a) * rr * rz;
      d.pos.push(x + lx * c - lz * s, y + yy * ry, z + lx * s + lz * c);
      d.uv.push((lx + rx) / tile + (x % 1), (lz + rz) / tile + (z % 1));
      d.col.push(col.r, col.g, col.b);
    }
  }
  for (let i = 0; i < rings - 1; i++) for (let j = 0; j < seg; j++) {
    const a0 = base + i * (seg + 1) + j, a1 = a0 + 1, b0 = a0 + seg + 1, b1 = b0 + 1;
    d.idx.push(a0, b0, a1, a1, b0, b1);
  }
}

export interface MagnoliaStats { triangles: number; drawCalls: number; blossoms: number; buds: number; petals: number; }

/**
 * Builds the Vardfjell peg-square magnolia tree as a self-contained decor group at the exact training yard centre.
 * The group origin is the yard centre on the paving surface; the planter, soil, trunk, blossoms and fallen petals
 * are all built in that local frame. Four meshes, four shared materials.
 */
export function buildMagnoliaTree(): THREE.Group {
  const rand = makeRng(0x5eed1234);
  const root = new THREE.Group();
  root.name = 'magnolia-tree';
  root.userData.decor = true;
  const cx = TRAINING_YARD_CENTER.x, cz = TRAINING_YARD_CENTER.z;
  root.position.set(cx, citadelSurfaceTop(cx, cz), cz);

  // Shared 4K town map materials (one material per map/role, shared by every part of the tree).
  const barkM = new THREE.MeshStandardMaterial({ name: 'magnolia_bark', color: 0x3a2a21, roughness: 0.93, metalness: 0.0 });
  useTownTex(barkM, 'wood', { normalScale: 1.15 });
  const stoneM = new THREE.MeshStandardMaterial({ name: 'magnolia_planter_stone', color: 0xffffff, roughness: 0.84, metalness: 0.0, vertexColors: true });
  useTownTex(stoneM, 'stone', { normalScale: 1.05 });
  const soilM = new THREE.MeshStandardMaterial({ name: 'magnolia_planter_soil', color: 0x352c25, roughness: 0.96, metalness: 0.0 });
  useTownTex(soilM, 'paving', { normalScale: 1.2 });
  const blossomM = new THREE.MeshStandardMaterial({
    name: 'magnolia_blossom', color: 0xffffff, vertexColors: true, roughness: 0.56, metalness: 0.0,
    side: THREE.DoubleSide, emissive: 0x0a1650, emissiveIntensity: 0.22
  });

  // ---------------- Circular ring planter ----------------
  const bark = newData();
  const stone = newData();
  const blossoms = newData();
  const outerR = MAGNOLIA_PLANTER_RADIUS, ringW = 0.95;
  const ringMid = outerR - ringW / 2; // 5.725 m
  const ringInner = outerR - ringW;   // 5.25 m
  const blocks = 32;
  for (let i = 0; i < blocks; i++) {
    const a = (i / blocks) * Math.PI * 2 + (rand() - 0.5) * 0.015;
    const w = (Math.PI * 2 * ringMid / blocks) * (0.9 + rand() * 0.06);
    const h = 0.54 + rand() * 0.07;
    const t = ringW * (0.9 + rand() * 0.1);
    const shade = 0.86 + rand() * 0.14;
    const col = new THREE.Color(0xd9d3c1).multiplyScalar(shade);
    addBlock(stone, Math.cos(a) * (ringMid + (rand() - 0.5) * 0.05), h / 2 - 0.02, Math.sin(a) * (ringMid + (rand() - 0.5) * 0.05), w, h + 0.04, t, -a + Math.PI / 2, col, 3.0);
  }

  // Soil disc: dark earth inside the ring, plus the whole paving pad area under the pebble band.
  const soilR = ringInner + 0.02;
  {
    const segs = 56, base = 0;
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    pos.push(0, 0.34, 0); uv.push(0, 0);
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2, r = soilR * (0.97 + 0.03 * Math.sin(i * 2.7));
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      pos.push(x, 0.34, z); uv.push(x / TOWN_TEX_METRES.paving, z / TOWN_TEX_METRES.paving);
    }
    for (let i = 1; i <= segs; i++) idx.push(base, base + i + 1, base + i);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    sg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    sg.setIndex(idx); sg.computeVertexNormals();
    const soilMesh = new THREE.Mesh(sg, soilM);
    soilMesh.name = 'magnolia-planter-soil';
    soilMesh.receiveShadow = true;
    soilMesh.userData.noCamBlock = true;
    root.add(soilMesh);
  }

  // Blue pebble band between the trunk and the ring (r 2.35..3.95 m), dense and slightly mounded.
  const PEBBLE_COLS = [0x2138a8, 0x2e4fd0, 0x3c68ea, 0x5c86f2, 0x8aa8f8, 0xb9cdfb, 0xd8e2f4];
  const pebbleCount = 300;
  for (let i = 0; i < pebbleCount; i++) {
    const a = rand() * Math.PI * 2;
    const r = 2.35 + Math.sqrt(rand()) * 1.6;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const base = 0.345 + (1 - Math.abs(r - 3.1) / 0.9) * 0.025;
    const sz = 0.075 + rand() * 0.085;
    const col = new THREE.Color(PEBBLE_COLS[Math.floor(rand() * PEBBLE_COLS.length)]).multiplyScalar(0.86 + rand() * 0.26);
    addPebble(stone, x, base + sz * 0.32, z, sz, sz * 0.55, sz * (0.8 + rand() * 0.4), col, 2.2, rand() * Math.PI);
  }
  // A few pale rock accents at the pebble band edge, like the reference.
  for (let i = 0; i < 5; i++) {
    const a = 0.6 + i * 1.26 + rand() * 0.2, r = 2.05 + rand() * 0.25;
    addPebble(stone, Math.cos(a) * r, 0.4, Math.sin(a) * r, 0.2 + rand() * 0.08, 0.11, 0.16 + rand() * 0.08, new THREE.Color(0xcfd3d2), 2.2, rand() * Math.PI);
  }

  // ---------------- Trunk and spreading branches ----------------
  // Taller, fuller landmark: the trunk is ~1.4x the first build, with 7 spreading limbs, 3 twigs per secondary
  // branch and a much denser blossom canopy. The planter ring itself stays the same 6.2 m radius.
  const trunkPts = [
    new THREE.Vector3(0, 0.24, 0), new THREE.Vector3(0.07, 0.95, 0.03), new THREE.Vector3(-0.05, 1.7, 0.05),
    new THREE.Vector3(0.05, 2.45, -0.04), new THREE.Vector3(0.0, 3.15, 0.0), new THREE.Vector3(0.03, 3.82, 0.02)
  ];
  const trunkRad = [1.12, 0.88, 0.78, 0.7, 0.63, 0.58];
  addTube(bark, trunkPts, trunkRad, 10, TOWN_TEX_METRES.wood);

  interface Anchor { pos: THREE.Vector3; dir: THREE.Vector3; }
  const anchors: Anchor[] = [];
  const tips: Anchor[] = [];

  const limbAz = [0.12, 1.02, 1.94, 2.84, 3.74, 4.64, 5.56];
  const limbEl = [0.68, 0.86, 0.58, 0.8, 0.64, 1.06, 0.74];
  const limbLen = [10.8, 10.2, 11.0, 10.4, 11.2, 9.8, 10.6];
  const limbR0 = [0.46, 0.42, 0.47, 0.43, 0.45, 0.44, 0.43];
  for (let li = 0; li < limbAz.length; li++) {
    const az = limbAz[li] + (rand() - 0.5) * 0.22;
    const el = limbEl[li] + (rand() - 0.5) * 0.08;
    const dir = new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
    const start = new THREE.Vector3(Math.cos(az) * 0.42, 3.25 + li * 0.07, Math.sin(az) * 0.42);
    const segs = 10;
    const limb = growPath(start, dir, limbLen[li], segs, rand, 0.1, 0.01);
    const radii: number[] = [];
    for (let i = 0; i <= segs; i++) { const t = i / segs; radii.push(lerp(limbR0[li], 0.14, Math.pow(t, 0.85)) * (1 + 0.12 * Math.sin(t * 13 + li))); }
    addTube(bark, limb.pts, radii, 7, TOWN_TEX_METRES.wood);
    for (let i = 5; i <= segs; i++) {
      const tg = new THREE.Vector3().subVectors(limb.pts[Math.min(segs, i + 1)], limb.pts[Math.max(0, i - 1)]).normalize();
      anchors.push({ pos: limb.pts[i], dir: tg });
    }
    // Secondary branches fork off each limb, alternating sides.
    const secT = [0.28, 0.44, 0.6, 0.76, 0.92];
    for (let si = 0; si < secT.length; si++) {
      const t = secT[si];
      const idx = Math.min(segs, Math.max(1, Math.round(t * segs)));
      const p = limb.pts[idx].clone();
      const ld = new THREE.Vector3().subVectors(limb.pts[Math.min(segs, idx + 1)], limb.pts[idx - 1]).normalize();
      const side = new THREE.Vector3().crossVectors(ld, UP).normalize().multiplyScalar(si % 2 === 0 ? 1 : -1);
      const sdir = new THREE.Vector3()
        .addScaledVector(ld, 0.5 + rand() * 0.25)
        .addScaledVector(side, 0.68 + rand() * 0.35)
        .addScaledVector(UP, 0.24 + rand() * 0.22)
        .add(new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.22))
        .normalize();
      const slen = (5.5 - si * 0.48) * (0.86 + rand() * 0.26);
      const ssegs = 7;
      const sb = growPath(p, sdir, slen, ssegs, rand, 0.16, 0.028);
      const sr: number[] = [];
      const r0 = 0.17 * (1 - t * 0.45);
      for (let i = 0; i <= ssegs; i++) { const u = i / ssegs; sr.push(lerp(r0, 0.045, Math.pow(u, 0.8))); }
      addTube(bark, sb.pts, sr, 5, TOWN_TEX_METRES.wood);
      for (let i = 3; i <= ssegs; i++) {
        const tg = new THREE.Vector3().subVectors(sb.pts[Math.min(ssegs, i + 1)], sb.pts[Math.max(0, i - 1)]).normalize();
        anchors.push({ pos: sb.pts[i], dir: tg });
      }
      tips.push({ pos: sb.end.clone(), dir: sb.dir.clone() });
      // Tertiary twigs with blossoms clustered near their tips.
      for (let ti = 0; ti < 3; ti++) {
        const tt = 0.32 + ti * 0.24;
        const widx = Math.min(ssegs, Math.max(1, Math.round(tt * ssegs)));
        const wp = sb.pts[widx].clone();
        const wd = new THREE.Vector3().subVectors(sb.pts[Math.min(ssegs, widx + 1)], sb.pts[widx - 1]).normalize();
        const turn = new THREE.Vector3(rand() - 0.5, 0.25 + rand() * 0.4, rand() - 0.5);
        const tdir = new THREE.Vector3().addScaledVector(wd, 0.72).addScaledVector(turn, 0.6).normalize();
        const tlen = 1.7 + rand() * 1.1;
        const tsegs = 4;
        const tb = growPath(wp, tdir, tlen, tsegs, rand, 0.22, 0.045);
        const tr = [0.058, 0.046, 0.036, 0.027, 0.018];
        addTube(bark, tb.pts, tr, 4, TOWN_TEX_METRES.wood);
        for (let i = 2; i <= tsegs; i++) {
          const tg = new THREE.Vector3().subVectors(tb.pts[Math.min(tsegs, i + 1)], tb.pts[Math.max(0, i - 1)]).normalize();
          anchors.push({ pos: tb.pts[i], dir: tg });
        }
        tips.push({ pos: tb.end.clone(), dir: tb.dir.clone() });
      }
    }
  }

  // ---------------- Blossoms, buds and fallen petals ----------------
  let blossomCount = 0, budCount = 0;
  const addOne = (a: Anchor, offset: number): void => {
    const pos = a.pos.clone().add(new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(offset));
    const outward = new THREE.Vector3(pos.x, 0, pos.z);
    if (outward.lengthSq() < 0.01) outward.set(rand() - 0.5, 0, rand() - 0.5);
    outward.normalize();
    const face = new THREE.Vector3()
      .addScaledVector(outward, 0.5 + rand() * 0.25)
      .addScaledVector(UP, 0.34 + rand() * 0.3)
      .addScaledVector(a.dir, 0.3 + rand() * 0.25)
      .add(new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.45))
      .normalize();
    const size = 0.54 + rand() * 0.24;
    addBlossom(blossoms, pos, face, size, rand);
    blossomCount++;
  };
  for (const a of anchors) {
    addOne(a, 0.18);
    if (rand() < 0.42) addOne(a, 0.32); // clusters, like the photo
  }
  for (const t of tips) {
    if (rand() < 0.6) {
      const dir = new THREE.Vector3(t.dir.x, t.dir.y + 0.35, t.dir.z).normalize();
      addBud(blossoms, t.pos, dir, 0.42 + rand() * 0.16, rand);
      budCount++;
    }
  }
  // Fallen blue petals on the dark soil inside the ring and on the paving around the planter.
  let petalCount = 0;
  const addFallen = (x: number, y: number, z: number): void => {
    const col = blossomColour(rand).lerp(new THREE.Color(0x9fb8ff), 0.22);
    const len = 0.3 + rand() * 0.2;
    addFallenPetal(blossoms, x, y, z, rand() * Math.PI * 2, len, col);
    petalCount++;
  };
  for (let i = 0; i < 190; i++) {
    const a = rand() * Math.PI * 2, r = 0.9 + Math.sqrt(rand()) * (soilR - 1.05);
    addFallen(Math.cos(a) * r, 0.36, Math.sin(a) * r);
  }
  for (let i = 0; i < 165; i++) {
    const a = rand() * Math.PI * 2;
    // Most petals sit just outside the ring; some drift further onto the yard paving.
    const r = outerR + 0.12 + Math.pow(rand(), 1.7) * 6.4;
    addFallen(Math.cos(a) * r, 0.018 + rand() * 0.004, Math.sin(a) * r);
  }

  // ---------------- Meshes (4 draw calls) ----------------
  const barkMesh = new THREE.Mesh(makeGeometry(bark, false, true), barkM);
  // noCamBlock: the canopy and planter must not clamp the hero's orbit camera; the floor field blocks the footprint.
  barkMesh.name = 'magnolia-bark'; barkMesh.castShadow = true; barkMesh.receiveShadow = true; barkMesh.userData.noCamBlock = true;
  const stoneMesh = new THREE.Mesh(makeGeometry(stone, true, true), stoneM);
  stoneMesh.name = 'magnolia-planter-stone'; stoneMesh.castShadow = true; stoneMesh.receiveShadow = true; stoneMesh.userData.noCamBlock = true;
  const blossomMesh = new THREE.Mesh(makeGeometry(blossoms, true, false), blossomM);
  blossomMesh.name = 'magnolia-blossoms'; blossomMesh.castShadow = true; blossomMesh.receiveShadow = true; blossomMesh.userData.noCamBlock = true;
  root.add(barkMesh, stoneMesh, blossomMesh);

  const soilMesh = root.getObjectByName('magnolia-planter-soil') as THREE.Mesh;
  const trisOf = (m: THREE.Mesh): number => (m.geometry.index ? m.geometry.index.count : m.geometry.getAttribute('position').count) / 3;
  const stats: MagnoliaStats = {
    triangles: Math.round(trisOf(barkMesh) + trisOf(stoneMesh) + trisOf(blossomMesh) + trisOf(soilMesh)),
    drawCalls: 4, blossoms: blossomCount, buds: budCount, petals: petalCount
  };
  root.userData.magnolia = stats;
  return root;
}
