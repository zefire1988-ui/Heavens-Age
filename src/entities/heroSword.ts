// Hero greatsword ("Tidewing"): a hand-built faceted greatsword that ships as a real glTF 2.0 binary
// (public/models/sword_hero.glb, written by scripts/build-sword-glb.ts) and loads with GLTFLoader.
// The same geometry builder feeds the GLB and the instant fallback mesh, so the fallback has the same
// shape and triangle count if the network load fails. Grip, guard, gems, wings, blade and trim are merged
// into five primitives, one per PBR material: steel, worn steel edge, warm gold, grey wrapped grip, teal gem.
// Weapon-local axes: +Y up the hilt toward the blade tip, +X across the blade width, +Z blade thickness.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export type SwordMatKey = 'steel' | 'edge' | 'gold' | 'grip' | 'gem';
export const SWORD_MAT_KEYS: readonly SwordMatKey[] = ['steel', 'edge', 'gold', 'grip', 'gem'];
export const HERO_SWORD_GLB_URL = '/models/sword_hero.glb';

/** Key dimensions in weapon-local metres (used by the rig fit and the grip tests). */
export const HERO_SWORD = {
  gripY: 0.19,          // fist pole height inside the wrapped grip (matches weaponMount('vow').gripY)
  pommelY: 0.066,       // pommel gem centre
  pommelBottomY: 0.042,
  gripBottomY: 0.095,
  gripTopY: 0.306,
  guardBottomY: 0.318,
  guardCenterY: 0.392,
  guardTopY: 0.455,
  bladeBaseY: 0.430,
  tipY: 1.528,
  length: 1.486
} as const;

export interface SwordMaterialSet {
  steel: THREE.MeshStandardMaterial;
  edge: THREE.MeshStandardMaterial;
  gold: THREE.MeshStandardMaterial;
  grip: THREE.MeshStandardMaterial;
  gem: THREE.MeshStandardMaterial;
}

type Pt = [number, number];
const BLADE_FACE = 0.016;   // z of the flat blade face (blade half thickness)
const DECAL_Z = 0.0186;     // z centre of the gold inlays on the blade faces

// ---------------------------------------------------------------- geometry helpers

/** Flat extruded plate from a 2D outline in the XY plane, centred on z = zc. */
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

/** Thin raised plate (decal/inlay) on both faces of a blade-like part: zc = +-z, depth d. */
function bothFaces(outline: Pt[], z: number, depth: number): THREE.BufferGeometry[] {
  const sh = new THREE.Shape();
  sh.moveTo(outline[0][0], outline[0][1]);
  for (let i = 1; i < outline.length; i++) sh.lineTo(outline[i][0], outline[i][1]);
  sh.closePath();
  const out: THREE.BufferGeometry[] = [];
  for (const s of [1, -1]) {
    const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false, steps: 1, curveSegments: 1 });
    // Extrude runs 0..depth; put the raised plate half proud of the face and half sunk into it.
    g.translate(0, 0, s * z - depth / 2);
    g.computeVertexNormals();
    out.push(g);
  }
  return out;
}

/** Lathe surface around Y from a bottom-to-top profile [radius, y]. */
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

const mirrorX = (poly: Pt[]): Pt[] => poly.map(([x, y]) => [-x, y] as Pt).reverse();

/**
 * Band along a 2D polyline. `side` = 1 puts the inner edge on (ty, -tx), -1 on (-ty, tx).
 * Returns a closed polygon: outer points, then the inner points reversed.
 */
function ribbon(points: Pt[], inset: number, side: 1 | -1): Pt[] {
  const n = points.length;
  const inner: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(n - 1, i + 1)];
    let tx = b[0] - a[0], ty = b[1] - a[1];
    const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
    inner.push([points[i][0] + side * ty * inset, points[i][1] - side * tx * inset]);
  }
  return points.concat(inner.reverse());
}

/** Shift a polyline inward by `off` (same normal convention as ribbon). */
function insetLine(points: Pt[], off: number, side: 1 | -1): Pt[] {
  const n = points.length; const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(n - 1, i + 1)];
    let tx = b[0] - a[0], ty = b[1] - a[1];
    const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
    out.push([points[i][0] + side * ty * off, points[i][1] - side * tx * off]);
  }
  return out;
}

/** V-shaped chevron band pointing toward +Y (the tip). */
function chevron(w: number, y0: number, h: number, t: number): Pt[] {
  return [
    [-w, y0], [0, y0 + h], [w, y0],
    [w - t * 0.85, y0], [0, y0 + h - t * 1.55], [-w + t * 0.85, y0]
  ];
}

/** Faceted gem: flat table, four crown facets, four pavilion facets (convex, outward normals). */
function gemGeo(w: number, h: number, d: number): THREE.BufferGeometry {
  const tx = w * 0.26, tz = d * 0.26, gx = w * 0.5, gz = d * 0.5, ty = h * 0.5, gy = h * 0.10, by = -h * 0.5;
  const T: [number, number, number][] = [[tx, ty, 0], [0, ty, tz], [-tx, ty, 0], [0, ty, -tz]];
  const G: [number, number, number][] = [[gx, gy, 0], [0, gy, gz], [-gx, gy, 0], [0, gy, -gz]];
  const B: [number, number, number] = [0, by, 0];
  const tris: [number, number, number][][] = [];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    if (i < 2) tris.push([T[i], T[j], T[(i + 2) % 4]]); // top table
    tris.push([T[i], T[j], G[j]]);                   // crown
    tris.push([T[i], G[j], G[i]]);
    tris.push([G[i], G[j], B]);                      // pavilion
  }
  const pos: number[] = [], uv: number[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), q = new THREE.Vector3();
  for (const t of tris) {
    a.set(t[0][0], t[0][1], t[0][2]); b.set(t[1][0], t[1][1], t[1][2]); c.set(t[2][0], t[2][1], t[2][2]);
    n.subVectors(b, a).cross(q.subVectors(c, a));
    q.copy(a).add(b).add(c);                         // centroid: convex around origin
    if (n.dot(q) < 0) { const tmp = b.clone(); b.copy(c); c.copy(tmp); }
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    uv.push(0, 0, 1, 0, 0.5, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------- the sword

let cachedGeos: Record<SwordMatKey, THREE.BufferGeometry> | null = null;

/** Builds the five merged sword primitives (weapon-local space). Cached after the first call. */
export function swordGeometries(): Record<SwordMatKey, THREE.BufferGeometry> {
  if (cachedGeos) return cachedGeos;
  const buckets: Record<SwordMatKey, THREE.BufferGeometry[]> = { steel: [], edge: [], gold: [], grip: [], gem: [] };
  const add = (key: SwordMatKey, g: THREE.BufferGeometry): void => { buckets[key].push(g); };
  const addBoth = (key: SwordMatKey, outline: Pt[], z: number, depth: number): void => { for (const g of bothFaces(outline, z, depth)) add(key, g); };

  // ---- Grip: ribbed grey wrap, slim and short-ish, under the collar.
  {
    const prof: [number, number][] = [];
    const rows = 18;
    for (let i = 0; i <= rows; i++) {
      const y = 0.095 + (i / rows) * (0.306 - 0.095);
      const end = i === 0 || i === rows ? 0.0262 : 0.0258;
      prof.push([i % 2 === 0 && i > 0 && i < rows ? 0.0288 : end, y]);
    }
    add('grip', lathe(prof, 12));
  }

  // ---- Pommel: gold cap, slim collar and a faceted teal gem as the pommel.
  add('gold', lathe([[0.020, 0.089], [0.034, 0.092], [0.037, 0.100], [0.033, 0.108], [0.028, 0.112]], 10));
  add('gold', torus(0.034, 0.0045, 12, 5, 0.101));
  add('gem', gemGeo(0.052, 0.048, 0.046).translate(0, HERO_SWORD.pommelY, 0));

  // ---- Gold collar between the grip and the guard shoulder.
  add('gold', lathe([[0.029, 0.300], [0.036, 0.306], [0.038, 0.316], [0.044, 0.326], [0.047, 0.338], [0.040, 0.344]], 12));
  add('gold', torus(0.037, 0.005, 14, 5, 0.318));
  add('gold', torus(0.033, 0.004, 12, 5, 0.302));

  // ---- Guard shoulder: gold outer frame over a steel core, gold top clamp, gold spine bar.
  {
    const frame: Pt[] = [[-0.074, 0.322], [0.074, 0.322], [0.112, 0.360], [0.112, 0.398], [0.082, 0.452], [-0.082, 0.452], [-0.112, 0.398], [-0.112, 0.360]];
    add('gold', plate(frame, 0.040, 0.011));
    const core: Pt[] = [[-0.060, 0.334], [0.060, 0.334], [0.095, 0.366], [0.095, 0.392], [0.070, 0.440], [-0.070, 0.440], [-0.095, 0.392], [-0.095, 0.366]];
    add('steel', plate(core, 0.070, 0.010));
    add('gold', new THREE.BoxGeometry(0.020, 0.100, 0.098).translate(0, 0.392, 0));
    add('gold', new THREE.BoxGeometry(0.112, 0.026, 0.048).translate(0, 0.450, 0));
    add('gold', new THREE.BoxGeometry(0.084, 0.018, 0.036).translate(0, 0.466, 0));
    // Two big teal guard gems on each face, each in a gold socket, plus a small centre gem.
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const gx = sx * 0.050, gy = 0.394;
        add('gold', gemGeo(0.060, 0.074, 0.024).translate(gx, gy, sz * 0.042));
        add('gem', gemGeo(0.046, 0.060, 0.030).translate(gx, gy, sz * 0.047));
      }
    }
    for (const sz of [-1, 1]) {
      add('gold', gemGeo(0.032, 0.040, 0.018).translate(0, 0.352, sz * 0.043));
      add('gem', gemGeo(0.022, 0.030, 0.022).translate(0, 0.352, sz * 0.046));
    }
  }

  // ---- Blade wings beside the guard: blade-like wings sweeping out and down.
  {
    const wing: Pt[] = [
      [0.090, 0.418], [0.140, 0.436], [0.192, 0.424], [0.228, 0.390], [0.250, 0.330],
      [0.238, 0.270], [0.228, 0.225], [0.198, 0.292], [0.174, 0.332], [0.160, 0.365],
      [0.132, 0.352], [0.118, 0.380]
    ];
    const wingEdge: Pt[] = [[0.096, 0.420], [0.140, 0.432], [0.190, 0.420], [0.224, 0.388], [0.244, 0.332], [0.234, 0.276], [0.227, 0.240]];
    const wingEdgeStrip = ribbon(insetLine(wingEdge, 0.008, 1), 0.009, 1);
    for (const poly of [wing, mirrorX(wing)]) add('steel', plate(poly, 0.014, 0.006));
    for (const poly of [wingEdgeStrip, mirrorX(wingEdgeStrip)]) addBoth('gold', poly, 0.0135, 0.004);
  }

  // ---- Blade: broad base, wing-like hooks and swept barbs, narrow shaft, leaf tip with stepped notches.
  {
    const right: Pt[] = [
      [0.050, 0.430], [0.046, 0.500], [0.080, 0.560], [0.110, 0.640], [0.104, 0.710], [0.086, 0.760],
      [0.070, 0.820], [0.064, 0.860], [0.060, 0.980], [0.058, 1.055],
      [0.074, 1.060], [0.074, 1.075], [0.090, 1.085], [0.094, 1.150], [0.088, 1.210], [0.076, 1.265],
      [0.070, 1.300], [0.060, 1.350], [0.044, 1.410], [0.022, 1.465], [0.0, 1.515]
    ];
    const left: Pt[] = right.slice(1, -1).reverse().map(([x, y]) => [-x, y] as Pt);
    const outline: Pt[] = right.concat(left);
    add('steel', plate(outline, 0.032, 0.009));

    // Side hooks (swept-back wing blades on the broad section) and the smaller barbs above them.
    const hook: Pt[] = [
      [0.075, 0.790], [0.140, 0.800], [0.190, 0.775], [0.218, 0.700], [0.208, 0.615],
      [0.186, 0.555], [0.158, 0.638], [0.120, 0.688], [0.076, 0.705]
    ];
    const hookEdge: Pt[] = [[0.080, 0.789], [0.140, 0.797], [0.187, 0.772], [0.212, 0.700], [0.202, 0.620], [0.188, 0.572]];
    const barb: Pt[] = [
      [0.062, 0.855], [0.100, 0.875], [0.142, 0.862], [0.162, 0.832], [0.125, 0.835], [0.085, 0.820], [0.064, 0.815]
    ];
    for (const poly of [hook, mirrorX(hook)]) add('steel', plate(poly, 0.022, 0.005));
    for (const poly of [barb, mirrorX(barb)]) add('steel', plate(poly, 0.020, 0.004));
    // Gold trim on the hook and worn bright edge along its cutting edge.
    const hookGold = ribbon(insetLine(hookEdge, 0.012, 1), 0.008, 1);
    const hookWear = ribbon(hookEdge, 0.004, 1);
    for (const poly of [hookGold, mirrorX(hookGold)]) addBoth('gold', poly, 0.0125, 0.004);
    for (const poly of [hookWear, mirrorX(hookWear)]) addBoth('edge', poly, 0.0120, 0.003);

    // Gold chevron (V) inlays: two on the broad base and two on the narrow shaft.
    for (const [w, y0, h, t] of [[0.074, 0.585, 0.078, 0.016], [0.060, 0.665, 0.070, 0.014], [0.048, 0.865, 0.060, 0.013], [0.048, 0.945, 0.060, 0.013]] as const) {
      addBoth('gold', chevron(w, y0, h, t), DECAL_Z, 0.004);
    }

    // Leaf outline: worn bright edge strip on the very edge, then the gold outline strip inboard of it.
    const leafEdge: Pt[] = [
      [0.075, 1.062], [0.090, 1.087], [0.093, 1.150], [0.087, 1.210], [0.075, 1.265],
      [0.069, 1.300], [0.059, 1.350], [0.043, 1.410], [0.021, 1.462], [0.004, 1.505]
    ];
    const leafWear = ribbon(insetLine(leafEdge, 0.0065, -1), 0.0045, -1);
    const leafGold = ribbon(insetLine(leafEdge, 0.0125, -1), 0.0085, -1);
    for (const poly of [leafWear, mirrorX(leafWear)]) addBoth('edge', poly, BLADE_FACE + 0.0007, 0.003);
    for (const poly of [leafGold, mirrorX(leafGold)]) addBoth('gold', poly, DECAL_Z, 0.004);

    // Raised central spine ridge (worn bright steel) down the blade, under the gold inlays.
    const ridge: Pt[] = [[-0.006, 0.470], [0.006, 0.470], [0.006, 1.050], [0.004, 1.300], [0.0, 1.500], [-0.004, 1.300], [-0.006, 1.050]];
    addBoth('edge', ridge, BLADE_FACE + 0.0007, 0.003);
  }

  const out = {} as Record<SwordMatKey, THREE.BufferGeometry>;
  for (const key of SWORD_MAT_KEYS) {
    // Normalise attributes so the GLB writer and the fallback both see position/normal/uv.
    const parts = buckets[key].map((g) => {
      const n = g.index ? g.toNonIndexed() : g;
      if (!n.attributes.normal) n.computeVertexNormals();
      if (!n.attributes.uv) n.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((n.attributes.position.count) * 2), 2));
      // Drop any extra attributes; keep only position, normal, uv.
      const clean = new THREE.BufferGeometry();
      clean.setAttribute('position', n.attributes.position.clone());
      clean.setAttribute('normal', n.attributes.normal.clone());
      clean.setAttribute('uv', n.attributes.uv.clone());
      return clean;
    });
    out[key] = mergeGeometries(parts, false)!;
  }
  cachedGeos = out;
  return out;
}

/** Total triangles in the greatsword (all five primitives). */
export function swordTriangleCount(geos: Record<SwordMatKey, THREE.BufferGeometry> = swordGeometries()): number {
  let tris = 0;
  for (const key of SWORD_MAT_KEYS) {
    const g = geos[key]; const ix = g.index;
    tris += (ix ? ix.count : g.attributes.position.count) / 3;
  }
  return Math.round(tris);
}

// ---------------------------------------------------------------- fallback materials (same look as the GLB)

let fallbackMats: SwordMaterialSet | null = null;
export function getSwordFallbackMats(): SwordMaterialSet {
  if (fallbackMats) return fallbackMats;
  const steel = new THREE.MeshStandardMaterial({ name: 'SwordSteel', color: 0x3d434b, metalness: 1.0, roughness: 0.44, envMapIntensity: 1.3 });
  const edge = new THREE.MeshStandardMaterial({ name: 'SwordSteelEdge', color: 0xa8b0ba, metalness: 1.0, roughness: 0.26, envMapIntensity: 1.4 });
  const gold = new THREE.MeshStandardMaterial({ name: 'SwordGold', color: 0xd9a64c, metalness: 1.0, roughness: 0.34, envMapIntensity: 1.3 });
  const grip = new THREE.MeshStandardMaterial({ name: 'SwordGrip', color: 0x5c5f66, metalness: 0.05, roughness: 0.86 });
  const gem = new THREE.MeshStandardMaterial({ name: 'SwordGem', color: 0x27d6d8, metalness: 0.1, roughness: 0.07, emissive: 0x18b8bd, emissiveIntensity: 1.8, envMapIntensity: 1.6 });
  fallbackMats = { steel, edge, gold, grip, gem };
  return fallbackMats;
}

export interface SwordMeshPart { name: string; geometry: THREE.BufferGeometry; material: THREE.Material }

/** Builds the fallback meshes (one per material) for a weapon group. */
export function buildFallbackSwordMeshes(): SwordMeshPart[] {
  const geos = swordGeometries(); const mats = getSwordFallbackMats();
  return SWORD_MAT_KEYS.map((key) => ({ name: `sword_${key}`, geometry: geos[key], material: mats[key] }));
}

/** Makes a fresh Mesh object (sharing geometry and material) for one sword primitive. */
export function makeSwordMesh(part: SwordMeshPart): THREE.Mesh {
  const mesh = new THREE.Mesh(part.geometry, part.material);
  mesh.name = part.name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// ---------------------------------------------------------------- lazy GLTF load (browser only, cached)

const SWORD_MATERIAL_NAMES: Record<string, SwordMatKey> = {
  SwordSteel: 'steel', SwordSteelEdge: 'edge', SwordGold: 'gold', SwordGrip: 'grip', SwordGem: 'gem'
};

let loadPromise: Promise<SwordMeshPart[] | null> | null = null;
let loadedParts: SwordMeshPart[] | null = null;

/** Loads and caches the real GLB with GLTFLoader. Resolves null on any failure so the fallback stays. */
export function loadHeroSwordGLB(): Promise<SwordMeshPart[] | null> {
  if (loadedParts) return Promise.resolve(loadedParts);
  if (loadPromise) return loadPromise;
  if (typeof window === 'undefined' || typeof fetch !== 'function') return Promise.resolve(null);
  loadPromise = (async () => {
    try {
      const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync(HERO_SWORD_GLB_URL);
      const parts: SwordMeshPart[] = [];
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse((o: any) => {
        if (!o.isMesh || !o.geometry || !o.material) return;
        const mat = o.material as THREE.MeshStandardMaterial;
        const key = SWORD_MATERIAL_NAMES[mat.name];
        const name = key ? `sword_${key}` : `sword_${(mat.name || 'part').toLowerCase()}`;
        mat.envMapIntensity = key === 'grip' ? 0.5 : key === 'steel' ? 1.55 : 1.4;
        parts.push({ name, geometry: o.geometry, material: mat });
      });
      if (parts.length === 0) return null;
      // Stable order: steel, edge, gold, grip, gem.
      parts.sort((a, b) => SWORD_MAT_KEYS.indexOf(a.name.replace('sword_', '') as SwordMatKey) - SWORD_MAT_KEYS.indexOf(b.name.replace('sword_', '') as SwordMatKey));
      loadedParts = parts;
      return parts;
    } catch {
      return null;
    }
  })();
  return loadPromise;
}

/** True once the real GLB has been loaded in this session (diagnostics/tests). */
export function heroSwordGLBLoaded(): boolean { return loadedParts !== null; }
