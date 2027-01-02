// World texture pack: CC0 PBR sources from ambientCG and Poly Haven, stored in public/world as small WebP files.
// Detail maps are luminance-only (mean 0.75) so the game's biome colours tint them. Normal maps are tangent-space GL.
// Everything loads after boot, one small file at a time, so the first load stays lean.
import * as THREE from 'three';

export type WorldMapName = 'terrain_grass' | 'terrain_soil' | 'terrain_rock' | 'terrain_sand' | 'terrain_snow' | 'terrain_ice' | 'cliff' | 'bark' | 'wall' | 'roof' | 'wood';
export const WORLD_MAP_NAMES: WorldMapName[] = ['terrain_grass', 'terrain_soil', 'terrain_rock', 'terrain_sand', 'terrain_snow', 'terrain_ice', 'cliff', 'bark', 'wall', 'roof', 'wood'];
export interface WorldMap { d?: THREE.Texture; n?: THREE.Texture; }

const maps: Partial<Record<WorldMapName, WorldMap>> = {};
type Sink = (m: Partial<Record<WorldMapName, WorldMap>>) => void;
const sinks: Sink[] = [];
let loadStarted = false;

function baseUrl(): string {
  return (import.meta as any).env?.BASE_URL || '/';
}

function prep(t: THREE.Texture): THREE.Texture {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Subscribe to world maps. The callback fires now with what is ready and again as each map arrives. */
export function onWorldMaps(cb: Sink): void {
  sinks.push(cb);
  if (Object.keys(maps).length) cb(maps);
  if (loadStarted) return;
  loadStarted = true;
  const loader = new THREE.TextureLoader();
  for (const name of WORLD_MAP_NAMES) {
    for (const k of ['d', 'n'] as const) {
      loader.load(`${baseUrl()}world/${name}_${k}.webp`, (t) => {
        const e = (maps[name] ||= {});
        e[k] = prep(t);
        for (const s of sinks) s(maps);
      }, undefined, () => { console.warn(`[worldTex] ${name}_${k}.webp did not load; the built-in ${name} texture stays on every surface.`); });
    }
  }
}

export function getWorldMap(name: WorldMapName): WorldMap | undefined {
  return maps[name];
}

// ---- Built-in fallback maps ----
// Drawn on a small canvas at once (mean luma 0.75, like the CC0 maps), so walls, roofs and floors show real
// stone, slate and timber detail from the first frame, on every preset, even when the WebP files are slow or missing.
const fbCache: Partial<Record<WorldMapName, WorldMap>> = {};
function fhash(x: number, y: number, s: number): number { let h = (x * 374761393 + y * 668265263 + s * 1442695041) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x: number, y: number, s: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = fhash(xi, yi, s), b = fhash(xi + 1, yi, s), c = fhash(xi, yi + 1, s), d = fhash(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fallbackMaps(kind: WorldMapName): WorldMap {
  const cached = fbCache[kind]; if (cached) return cached;
  const N = 128; const hgt = new Float32Array(N * N); const lum = new Float32Array(N * N);
  const seed = kind.split('').reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) | 0, 7);
  const mod = (a: number, n: number): number => ((a % n) + n) % n;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N; let h = 0.5, l = 0.75;
    if (kind === 'wall') {
      // Stone block courses: 4 courses, 3 blocks per course, staggered joints.
      const rows = 4, cols = 3; const ry = v * rows, row = Math.floor(ry), fy = ry - row;
      const bx = u * cols + (row % 2) * 0.5, col = Math.floor(bx), fx = bx - col;
      const joint = fy < 0.075 || fx < 0.045;
      const bh = fhash(mod(col, cols), mod(row, rows), seed), gr = vnoise(x * 0.3, y * 0.3, seed + 3);
      h = joint ? 0.12 : 0.72 + (gr - 0.5) * 0.22;
      l = joint ? 0.44 + gr * 0.08 : 0.74 + (bh - 0.5) * 0.26 + (gr - 0.5) * 0.14;
    } else if (kind === 'roof') {
      // Slate rows: 8 rows, 6 slates per row, half-offset joints.
      const rows = 8, cols = 6; const ry = v * rows, row = Math.floor(ry), fy = ry - row;
      const bx = u * cols + (row % 2) * 0.5, col = Math.floor(bx), fx = bx - col;
      const gap = fy < 0.12 || fx < 0.06;
      const sh = fhash(mod(col, cols), mod(row, rows), seed), gr = vnoise(x * 0.45, y * 0.45, seed + 5);
      h = gap ? 0.15 : 0.7 + fy * 0.12 + (gr - 0.5) * 0.14;
      l = gap ? 0.46 : 0.73 + (sh - 0.5) * 0.24 + fy * 0.06 + (gr - 0.5) * 0.08;
    } else if (kind === 'wood') {
      // Timber planks with grain running along the board.
      const rows = 5; const ry = v * rows, row = Math.floor(ry), fy = ry - row;
      const seam = fy < 0.07;
      const grain = vnoise(u * 9 + row * 3.1, v * 1.3 + row * 5.7, seed) * 0.6 + vnoise(u * 26, v * 3 + row * 2.3, seed + 2) * 0.4;
      const ph = fhash(row, 0, seed);
      h = seam ? 0.15 : 0.62 + grain * 0.3;
      l = seam ? 0.45 : 0.72 + (grain - 0.5) * 0.24 + (ph - 0.5) * 0.1;
    } else if (kind === 'bark') {
      const ridge = 1 - Math.abs(vnoise(u * 12, v * 1.6, seed) * 2 - 1);
      const gr = vnoise(u * 30, v * 5, seed + 4);
      h = 0.25 + ridge * 0.6; l = 0.68 + ridge * 0.2 + (gr - 0.5) * 0.12;
    } else if (kind === 'cliff' || kind.startsWith('terrain_')) {
      const f = kind === 'cliff' ? 9 : 5; const a = vnoise(x * 0.07 * (f / 5), y * 0.07 * (f / 5), seed) * 0.55 + vnoise(x * 0.19, y * 0.19, seed + 2) * 0.3 + vnoise(x * 0.55, y * 0.55, seed + 6) * 0.15;
      if (kind === 'cliff') {
        const crack = Math.abs(vnoise(x * 0.11, y * 0.11, seed + 9) * 0.7 + vnoise(x * 0.4, y * 0.4, seed + 11) * 0.3 - 0.5);
        const ck = crack < 0.035 ? 0.58 : 1;
        h = 0.25 + a * 0.6 * ck; l = (0.62 + a * 0.3) * (0.35 + 0.65 * ck);
      } else {
        const speck = vnoise(x * 0.9, y * 0.9, seed + 8);
        h = 0.3 + a * 0.4 + speck * 0.2; l = 0.68 + (a - 0.5) * 0.3 + (speck - 0.5) * 0.12;
      }
    }
    hgt[y * N + x] = Math.max(0, Math.min(1, h)); lum[y * N + x] = Math.max(0.1, Math.min(1, l));
  }
  // Normalise the mean luma to 0.75, the same mean as the CC0 detail maps.
  let mean = 0; for (let i = 0; i < lum.length; i++) mean += lum[i]; mean /= lum.length;
  const scale = 0.75 / Math.max(0.01, mean);
  const dc = document.createElement('canvas'); dc.width = dc.height = N; const dctx = dc.getContext('2d')!; const dimg = dctx.createImageData(N, N);
  const nc = document.createElement('canvas'); nc.width = nc.height = N; const nctx = nc.getContext('2d')!; const nimg = nctx.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x; const v8 = Math.round(Math.max(0, Math.min(1, lum[i] * scale)) * 255);
    dimg.data[i * 4] = dimg.data[i * 4 + 1] = dimg.data[i * 4 + 2] = v8; dimg.data[i * 4 + 3] = 255;
    const hl = hgt[y * N + mod(x - 1, N)], hr = hgt[y * N + mod(x + 1, N)], hu = hgt[mod(y - 1, N) * N + x], hd = hgt[mod(y + 1, N) * N + x];
    let nx = (hl - hr) * 2.6, ny = (hu - hd) * 2.6, nz = 1; const il = 1 / Math.hypot(nx, ny, nz); nx *= il; ny *= il; nz *= il;
    nimg.data[i * 4] = Math.round((nx * 0.5 + 0.5) * 255); nimg.data[i * 4 + 1] = Math.round((ny * 0.5 + 0.5) * 255); nimg.data[i * 4 + 2] = Math.round((nz * 0.5 + 0.5) * 255); nimg.data[i * 4 + 3] = 255;
  }
  dctx.putImageData(dimg, 0, 0); nctx.putImageData(nimg, 0, 0);
  const dTex = prep(new THREE.CanvasTexture(dc)); const nTex = prep(new THREE.CanvasTexture(nc));
  dTex.needsUpdate = true; nTex.needsUpdate = true;
  const out: WorldMap = { d: dTex, n: nTex }; fbCache[kind] = out; return out;
}

// ---- Standard material hookup for walls, roofs, wood and rock ----
interface Surf { m: THREE.MeshStandardMaterial; kind: WorldMapName; repeat: number; ns: number; comp?: boolean; }
const surfs: Surf[] = [];

function applyMaps(s: Surf, d0: THREE.Texture, n0: THREE.Texture, key: string): void {
  if (s.m.userData.__wsurf === key) return;
  const d = d0.clone(); d.wrapS = d.wrapT = THREE.RepeatWrapping; d.repeat.set(s.repeat, s.repeat); d.needsUpdate = true;
  const n = n0.clone(); n.wrapS = n.wrapT = THREE.RepeatWrapping; n.repeat.set(s.repeat, s.repeat); n.needsUpdate = true;
  s.m.map = d; s.m.normalMap = n; s.m.normalScale.set(s.ns, s.ns);
  // The detail maps have mean luma 0.75: brighten the base colour once so the lit result matches the old flat colour.
  if (!s.comp) { s.m.color.multiplyScalar(1 / 0.75); s.comp = true; }
  s.m.userData.__wsurf = key;
  s.m.needsUpdate = true;
}
function applySurf(s: Surf): void {
  // A material upgraded by the 4K town set or the 4K biome set stays on those maps.
  if (s.m.userData.__townTex || s.m.userData.__biomeTex) return;
  const e = maps[s.kind];
  if (e && e.d && e.n) { applyMaps(s, e.d, e.n, s.kind + ':cc0'); return; }
  const fb = fallbackMaps(s.kind);
  if (fb.d && fb.n) applyMaps(s, fb.d, fb.n, s.kind + ':fb');
}

/** Adds stone / slate / timber detail and a normal map to a standard material on every preset. The built-in map shows at once; the CC0 map replaces it when it arrives. */
export function useSurface(m: THREE.MeshStandardMaterial, kind: WorldMapName, repeat = 2, normalScale = 0.8): void {
  m.userData.__bld = kind;
  if (surfs.some((s) => s.m === m)) return;
  const s: Surf = { m, kind, repeat, ns: normalScale };
  surfs.push(s);
  applySurf(s);
}

/** Marks a colour-only material as a deliberate non-textured part (metal trim, glass, embers, cloth, NPCs). */
export function markPlain<T extends THREE.Material>(m: T): T {
  m.userData.__plain = true;
  return m;
}

sinks.push(() => { for (const s of surfs) applySurf(s); });
