// Build the town 4K look: procedural, tileable PBR maps for the nine continent citadels.
// Every map is generated in code (no downloads): a tintable detail (luminance, mean 0.75), an OpenGL normal map
// and a roughness map (values near 1.0 so the material roughness stays the base). Full 4096 maps go to
// public/town4k/4k/ for desktop high/ultra; a 1024 light set goes to public/town4k/1k/ for phones and low tiers.
// Run: npx tsx scripts/build-town4k.ts
import { spawnSync } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT = path.join(ROOT, 'public', 'town4k');
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const SIZE = 4096;
const LIGHT = 1024;

type Rgb = { r: number; g: number; b: number };

const mod = (a: number, n: number): number => ((a % n) + n) % n;
function hash2i(ix: number, iy: number, seed: number): number {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Tileable value noise: px, py are integer periods over the 0..1 tile. */
function pnoise(x: number, y: number, px: number, py: number, seed: number): number {
  const fx = x * px, fy = y * py;
  const xi = Math.floor(fx), yi = Math.floor(fy);
  const tx = fx - xi, ty = fy - yi;
  const u = tx * tx * (3 - 2 * tx), v = ty * ty * (3 - 2 * ty);
  const x0 = mod(xi, px), x1 = mod(xi + 1, px), y0 = mod(yi, py), y1 = mod(yi + 1, py);
  const a = hash2i(x0, y0, seed), b = hash2i(x1, y0, seed), c = hash2i(x0, y1, seed), d = hash2i(x1, y1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x: number, y: number, px: number, py: number, seed: number, oct = 4): number {
  let s = 0, a = 0.5, n = 0, fx = px, fy = py;
  for (let i = 0; i < oct; i++) {
    s += pnoise(x, y, fx, fy, seed + i * 17) * a;
    n += a; a *= 0.5; fx *= 2; fy *= 2;
  }
  return s / n;
}
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const sstep = (a: number, b: number, v: number): number => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

interface Sample { h: number; l: number; r: number; }
interface TexDef { name: string; nStrength: number; sample: (x: number, y: number) => Sample; }

// ---- Material recipes (x, y in 0..1, tile wraps on both axes) ----

const stone: TexDef = {
  name: 'stone', nStrength: 3.2,
  sample(x, y) {
    // Rough-hewn ashlar: 6 courses, 4 blocks per course, running bond, chipped faces and lichen stains.
    const rows = 6, cols = 4;
    const ry = y * rows, row = Math.floor(ry), fy = ry - row;
    const bx = x * cols + (row % 2) * 0.5, col = Math.floor(bx), fx = bx - col;
    const tone = hash2i(mod(col, cols), mod(row, rows), 11);
    const blockSeed = mod(col, cols) * 31 + mod(row, rows) * 17;
    const edge = Math.min(Math.min(fx, 1 - fx) * cols / rows * 0.9, Math.min(fy, 1 - fy));
    const jointW = 0.035;
    const joint = 1 - sstep(jointW, jointW + 0.035, edge);
    const bevel = sstep(jointW, jointW + 0.13, edge);
    const grain = fbm(x, y, 32, 32, 3, 3);
    const fine = pnoise(x, y, 512, 512, 5);
    const chip = fbm(x + tone * 0.7, y, 14, 14, 7 + blockSeed, 2);
    // A few hairline cracks per block.
    const cr = pnoise(x * 1.0 + tone * 0.3, y * 1.0, 9, 11, 21 + blockSeed);
    const crack = (1 - sstep(0.0, 0.018, Math.abs(cr - 0.5))) * sstep(0.45, 0.7, fbm(x, y, 6, 6, 23 + blockSeed, 2));
    // Lichen / damp patches.
    const lich = sstep(0.56, 0.76, fbm(x, y, 5, 5, 31, 3));
    const face = 0.66 + (tone - 0.5) * 0.13 + (chip - 0.5) * 0.14 + (grain - 0.5) * 0.1 + (fine - 0.5) * 0.04;
    let h = joint > 0.5 ? 0.14 + grain * 0.05 : face * (0.86 + 0.14 * bevel) - crack * 0.16;
    h = clamp01(h);
    let l = joint > 0.5 ? 0.4 + grain * 0.08 : 0.74 + (tone - 0.5) * 0.2 + (chip - 0.5) * 0.14 + (grain - 0.5) * 0.14 + lich * 0.05 - crack * 0.22;
    let r = joint > 0.5 ? 0.98 : 0.84 + (grain - 0.5) * 0.12 + lich * 0.08 - crack * 0.05;
    return { h, l, r };
  }
};

const paving: TexDef = {
  name: 'paving', nStrength: 2.6,
  sample(x, y) {
    // Worn flagstones: 8 x 8, running bond, rounded worn corners, dirt in the joints, cracks and polished centres.
    const rows = 8, cols = 8;
    const ry = y * rows, row = Math.floor(ry), fy = ry - row;
    const bx = x * cols + (row % 2) * 0.5, col = Math.floor(bx), fx = bx - col;
    const tone = hash2i(mod(col, cols), mod(row, rows), 41);
    const blockSeed = mod(col, cols) * 13 + mod(row, rows) * 29;
    // Rounded corner distance inside the flag.
    const qx = Math.max(0.1 - fx, fx - 0.9), qy = Math.max(0.1 - fy, fy - 0.9);
    const corner = Math.hypot(Math.max(0, qx), Math.max(0, qy));
    const edge = Math.min(Math.min(fx, 1 - fx), Math.min(fy, 1 - fy));
    const joint = 1 - sstep(0.01, 0.028, edge - corner * 0.5);
    const bevel = sstep(0.014, 0.1, edge - corner * 0.5);
    const wear = fbm(x, y, 16, 16, 43, 3);
    const fine = pnoise(x, y, 384, 384, 47);
    const centre = 1 - sstep(0.18, 0.42, Math.hypot(fx - 0.5, fy - 0.5));
    const cr = pnoise(x, y, 11, 13, 51 + blockSeed);
    const crack = (1 - sstep(0, 0.014, Math.abs(cr - 0.5))) * sstep(0.5, 0.72, fbm(x, y, 7, 7, 53 + blockSeed, 2));
    let h = joint > 0.5 ? 0.16 + fine * 0.05 : (0.68 + (tone - 0.5) * 0.09 + (wear - 0.5) * 0.1 + (fine - 0.5) * 0.05) * (0.86 + 0.14 * bevel) - crack * 0.12;
    h = clamp01(h);
    let l = joint > 0.5 ? 0.52 + fine * 0.06 : 0.75 + (tone - 0.5) * 0.13 + (wear - 0.5) * 0.12 - centre * 0.03 - crack * 0.15;
    let r = joint > 0.5 ? 0.98 : 0.84 - centre * 0.16 + (wear - 0.5) * 0.1 - crack * 0.04;
    return { h, l, r };
  }
};

const roof: TexDef = {
  name: 'roof', nStrength: 3.4,
  sample(x, y) {
    // Overlapping slate courses: 14 rows, 9 slates, staggered, chipped corners, tonal slate variation and moss.
    const rows = 14, cols = 9;
    const ry = y * rows, row = Math.floor(ry), fy = ry - row;
    const bx = x * cols + (row % 2) * 0.5, col = Math.floor(bx), fx = bx - col;
    const tone = hash2i(mod(col, cols), mod(row, rows), 61);
    const seedB = mod(col, cols) * 7 + mod(row, rows) * 19;
    // Slate shape: chipped bottom corners + narrow side gap.
    const chipL = (hash2i(mod(col, cols), mod(row, rows), 67) * 0.12);
    const chipR = (hash2i(mod(col, cols), mod(row, rows), 71) * 0.12);
    const cornerCut = fy > 0.8 ? Math.max(0, Math.max(chipL - fx, fx - (1 - chipR)) * 6) : 0;
    const sideGap = 1 - sstep(0.02, 0.05, Math.min(fx, 1 - fx) - cornerCut);
    const bottomLip = sstep(0.02, 0.16, fy) * 0.12; // each slate lifts toward its bottom edge (overlap shadow at the top)
    const topShadow = 1 - sstep(0.0, 0.12, fy);
    const grain = fbm(x, y, 40, 40, 73, 3);
    const cleft = fbm(x, y, 12, 20, 77 + seedB, 2);
    const cr = pnoise(x, y, 8, 15, 79 + seedB);
    const crack = (1 - sstep(0, 0.02, Math.abs(cr - 0.5))) * sstep(0.48, 0.7, fbm(x, y, 9, 9, 83 + seedB, 2));
    const moss = sstep(0.6, 0.8, fbm(x, y, 14, 14, 87, 3)) * sstep(0.4, 0.9, fy);
    let h = sideGap > 0.5 ? 0.1 : 0.62 + bottomLip + (cleft - 0.5) * 0.14 + (grain - 0.5) * 0.06 - crack * 0.12 + moss * 0.08;
    h = clamp01(h * (0.86 + 0.14 * (1 - topShadow)));
    let l = sideGap > 0.5 ? 0.36 : 0.75 + (tone - 0.5) * 0.17 + (cleft - 0.5) * 0.12 + (grain - 0.5) * 0.08 - crack * 0.2 - topShadow * 0.14 + moss * 0.04;
    let r = sideGap > 0.5 ? 0.96 : 0.62 + (tone - 0.5) * 0.16 + (grain - 0.5) * 0.1 + moss * 0.28;
    return { h, l, r };
  }
};

const wood: TexDef = {
  name: 'wood', nStrength: 2.6,
  sample(x, y) {
    // Weathered timber boards: 5 planks running along X, raised grain, knots, splits, nail heads.
    const rows = 5;
    const ry = y * rows, row = Math.floor(ry), fy = ry - row;
    const tone = hash2i(0, mod(row, rows), 101);
    const seam = 1 - sstep(0.02, 0.06, Math.min(fy, 1 - fy));
    // Grain: stretched along x, with ring-like swirls around two knots per board.
    const along = x * 6 + tone * 3.1;
    const grain1 = pnoise(along * 0.25, y * 40, 3, 60, 103 + mod(row, rows));
    const grain2 = pnoise(x, y, 18, 220, 107 + mod(row, rows));
    const swirl = pnoise(x * 2 + tone, y * 10, 8, 40, 109 + mod(row, rows));
    const knotX = mod(0.2 + tone * 0.6, 0.8), knotY = (row + 0.35 + tone * 0.3) / rows;
    const kd = Math.hypot((x - knotX) * 1.0, (y - knotY) * 1.0);
    const knot = 1 - sstep(0.018, 0.05, kd);
    const knotRing = Math.cos(kd * 260) * (1 - sstep(0.02, 0.11, kd)) * 0.5;
    const split = pnoise(x, y, 5, 190, 113 + mod(row, rows));
    const splitLine = (1 - sstep(0, 0.02, Math.abs(split - 0.5))) * sstep(0.55, 0.78, fbm(x, y, 4, 12, 127 + mod(row, rows), 2));
    // Nail heads near board ends.
    const nailU = Math.abs(mod(x * 2 + 0.25, 0.5) - 0.25);
    const nailD = Math.hypot(nailU * 4, (fy - 0.5) * 1.6);
    const nail = 1 - sstep(0.006, 0.016, nailD);
    const grain = grain1 * 0.45 + grain2 * 0.35 + swirl * 0.2 + knotRing * 0.25;
    let h = seam > 0.5 ? 0.12 : 0.56 + grain * 0.24 + knot * 0.1 - splitLine * 0.18 + nail * 0.16;
    h = clamp01(h);
    let l = seam > 0.5 ? 0.4 : 0.74 + (tone - 0.5) * 0.16 + (grain - 0.5) * 0.22 - knot * 0.2 - splitLine * 0.22 + nail * 0.12 + pnoise(x, y, 256, 256, 131) * 0.03;
    let r = seam > 0.5 ? 0.98 : 0.86 + (grain - 0.5) * 0.1 + nail * 0.06;
    return { h, l, r };
  }
};

const plaster: TexDef = {
  name: 'plaster', nStrength: 0.9,
  sample(x, y) {
    // Limewashed plaster: soft clouded trowel sweeps, fine grit, hairline cracks and faint damp stains.
    const sweep = fbm(x, y, 3, 3, 141, 3);
    const sweep2 = fbm(x + 0.37, y + 0.19, 8, 8, 143, 2);
    const grit = fbm(x, y, 48, 48, 147, 3);
    const fine = pnoise(x, y, 640, 640, 149);
    const cr = pnoise(x, y, 7, 9, 151);
    const crack = (1 - sstep(0, 0.012, Math.abs(cr - 0.5))) * sstep(0.6, 0.82, fbm(x, y, 5, 5, 153, 2));
    const stain = sstep(0.58, 0.85, fbm(x, y, 6, 6, 157, 3));
    const pit = sstep(0.88, 0.96, pnoise(x, y, 220, 220, 159));
    let h = 0.5 + (sweep - 0.5) * 0.26 + (sweep2 - 0.5) * 0.08 + (grit - 0.5) * 0.07 + (fine - 0.5) * 0.03 - crack * 0.28 - pit * 0.1;
    h = clamp01(h);
    let l = 0.745 + (sweep - 0.5) * 0.07 + (sweep2 - 0.5) * 0.04 + (grit - 0.5) * 0.07 - crack * 0.22 - pit * 0.08 - stain * 0.05;
    let r = 0.93 + (grit - 0.5) * 0.07 + pit * 0.04;
    return { h, l, r };
  }
};

const metal: TexDef = {
  name: 'metal', nStrength: 2.4,
  sample(x, y) {
    // Forged iron: 2 x 2 plates, raised hammer dimples, rivet rows on the seams, scratches and rust blooms.
    const seams = Math.min(Math.min(x, 1 - x), Math.min(y, 1 - y));
    const seam = 1 - sstep(0.004, 0.014, Math.min(Math.abs(x - 0.5), Math.abs(x - 0.0), Math.abs(x - 1.0), Math.abs(y - 0.5), Math.abs(y - 0.0), Math.abs(y - 1.0)));
    const plateId = (x < 0.5 ? 0 : 1) + (y < 0.5 ? 0 : 2);
    const tone = hash2i(plateId, 7, 171);
    // Rivets along seams every 1/14.
    const step = 1 / 14;
    const rx = Math.abs(mod(x + step / 2, step) - step / 2), ry = Math.abs(mod(y + step / 2, step) - step / 2);
    const nearH = Math.min(Math.abs(y - 0.5), y, 1 - y) < 0.028;
    const nearV = Math.min(Math.abs(x - 0.5), x, 1 - x) < 0.028;
    const rvD = nearH ? Math.hypot(rx, (y - (Math.abs(y - 0.5) < 0.028 ? 0.5 : y < 0.5 ? 0 : 1)) * 0.9) : nearV ? Math.hypot(ry, (x - (Math.abs(x - 0.5) < 0.028 ? 0.5 : x < 0.5 ? 0 : 1)) * 0.9) : 1;
    const rivet = 1 - sstep(0.009, 0.015, rvD);
    const hammer = fbm(x, y, 26, 26, 173, 3);
    const dimple = 1 - Math.abs(pnoise(x, y, 44, 44, 175) * 2 - 1);
    const fine = pnoise(x, y, 512, 512, 177);
    // Scratches: long thin streaks.
    const scratch = sstep(0.72, 0.9, pnoise(x * 0.6 + y * 0.2, y, 5, 70, 179)) * sstep(0.4, 0.7, pnoise(x, y, 30, 6, 181));
    const rust = sstep(0.62, 0.82, fbm(x, y, 7, 7, 183, 3)) * (0.55 + seam * 0.45);
    let h = 0.6 + (tone - 0.5) * 0.05 + (hammer - 0.5) * 0.22 + dimple * 0.12 + rivet * 0.26 - seam * 0.4 - scratch * 0.05 + rust * 0.05;
    h = clamp01(h);
    let l = 0.74 + (tone - 0.5) * 0.1 + (hammer - 0.5) * 0.12 - seam * 0.22 + rivet * 0.16 - scratch * 0.1 - rust * 0.2 + (fine - 0.5) * 0.04;
    let r = 0.52 + (tone - 0.5) * 0.08 + (hammer - 0.5) * 0.14 + rust * 0.36 + seam * 0.3 - scratch * 0.18;
    return { h, l, r };
  }
};

const cloth: TexDef = {
  name: 'cloth', nStrength: 2.6,
  sample(x, y) {
    // Woven banner cloth: 96 thread pairs per tile in a 2/2 twill, slubs and fibre fuzz.
    const N = 96;
    const tx = Math.floor(x * N), ty = Math.floor(y * N);
    const fx = x * N - tx, fy = y * N - ty;
    const tw = mod(tx + ty, 4) < 2;
    // Thread cross-section: rounded profile over and under.
    const over = Math.sin(Math.PI * clamp01(fx)) * 0.5 + 0.5;
    const under = Math.sin(Math.PI * clamp01(fy)) * 0.5 + 0.5;
    const wave = tw ? over * 0.8 + under * 0.2 : under * 0.8 + over * 0.2;
    const threadTone = hash2i(mod(tw ? tx : tx, N), mod(ty, N), 191) * 0.5 + hash2i(mod(tx, N), mod(ty, N), 193) * 0.5;
    const slub = sstep(0.7, 0.9, pnoise(x * 0.35, y, 3, 45, 197)) * 0.1;
    const fuzz = pnoise(x, y, 380, 380, 199);
    const fold = fbm(x, y, 4, 4, 201, 3);
    let h = 0.28 + wave * 0.44 + slub * 0.3 + (fuzz - 0.5) * 0.08 + (fold - 0.5) * 0.08;
    h = clamp01(h);
    let l = 0.74 + (wave - 0.6) * 0.15 + (threadTone - 0.5) * 0.08 + slub * 0.2 + (fuzz - 0.5) * 0.06;
    let r = 0.9 - (wave - 0.6) * 0.08 + (fuzz - 0.5) * 0.06;
    return { h, l, r };
  }
};

const DEFS: TexDef[] = [stone, paving, roof, wood, plaster, metal, cloth];
const exportedLight = new Set(['stone', 'paving', 'roof', 'wood', 'plaster', 'metal']);

function ff(args: string[], input?: Buffer): void {
  const r = spawnSync(FFMPEG, args, { input, maxBuffer: 1024 * 1024 * 512 });
  if (r.status !== 0) throw new Error(`ffmpeg failed (${r.status}): ${r.stderr?.toString().slice(-400)}`);
}
function encodeRaw(buf: Buffer, w: number, h: number, gray: boolean, out: string, quality: number): void {
  ff(['-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pixel_format', gray ? 'gray' : 'rgb24', '-video_size', `${w}x${h}`, '-i', 'pipe:0', '-frames:v', '1', '-c:v', 'libwebp', '-quality', String(quality), '-compression_level', '6', out], buf);
}
function downscale(src: string, dst: string, size: number, quality: number): void {
  ff(['-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-vf', `scale=${size}:${size}:flags=lanczos`, '-frames:v', '1', '-c:v', 'libwebp', '-quality', String(quality), '-compression_level', '6', dst]);
}

function build(def: TexDef): { d: number; n: number; r: number } {
  const N = SIZE, NN = N * N;
  const t0 = Date.now();
  const h = new Float32Array(NN), lum = new Float32Array(NN), rough = new Float32Array(NN);
  for (let y = 0; y < N; y++) {
    const v = (y + 0.5) / N;
    for (let x = 0; x < N; x++) {
      const s = def.sample((x + 0.5) / N, v);
      const i = y * N + x;
      h[i] = s.h; lum[i] = s.l; rough[i] = s.r;
    }
  }
  // Normalise the detail map to mean luma 0.75 (same mean as the world detail maps) so colours stay true.
  let mean = 0; for (let i = 0; i < NN; i++) mean += lum[i]; mean /= NN;
  const scale = 0.75 / Math.max(0.01, mean);
  const d = Buffer.allocUnsafe(NN);
  const r = Buffer.allocUnsafe(NN);
  const nrm = Buffer.allocUnsafe(NN * 3);
  const g = def.nStrength * 6.0;
  for (let y = 0; y < N; y++) {
    const yu = mod(y - 1, N) * N, yd = mod(y + 1, N) * N;
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const xl = mod(x - 1, N), xr = mod(x + 1, N);
      const c = lum[i] * scale;
      d[i] = Math.round(clamp01(c) * 255);
      r[i] = Math.round(clamp01(rough[i]) * 255);
      const nx = (h[y * N + xl] - h[y * N + xr]) * g;
      const ny = (h[yu + x] - h[yd + x]) * g;
      const inv = 1 / Math.hypot(nx, ny, 1);
      const j = i * 3;
      nrm[j] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      nrm[j + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      nrm[j + 2] = Math.round((inv * 0.5 + 0.5) * 255);
    }
  }
  const full = path.join(OUT, '4k'), light = path.join(OUT, '1k');
  const dFile = path.join(full, `${def.name}_d.webp`), nFile = path.join(full, `${def.name}_n.webp`), rFile = path.join(full, `${def.name}_r.webp`);
  encodeRaw(d, N, N, true, dFile, 66);
  encodeRaw(nrm, N, N, false, nFile, 82);
  encodeRaw(r, N, N, true, rFile, 58);
  // Light set for phones and low tiers: same look at 1024 (cloth is a small prop, so it uses 512 in the light set).
  const lSize = exportedLight.has(def.name) ? LIGHT : 512;
  downscale(dFile, path.join(light, `${def.name}_d.webp`), lSize, 80);
  downscale(nFile, path.join(light, `${def.name}_n.webp`), lSize, 84);
  downscale(rFile, path.join(light, `${def.name}_r.webp`), lSize, 72);
  const kb = (f: string): number => Math.round(statSync(f).size / 1024);
  console.log(`${def.name.padEnd(8)} ${((Date.now() - t0) / 1000).toFixed(1)}s  4k d=${kb(dFile)} n=${kb(nFile)} r=${kb(rFile)} kB  light ${lSize}: d=${kb(path.join(light, `${def.name}_d.webp`))} n=${kb(path.join(light, `${def.name}_n.webp`))} r=${kb(path.join(light, `${def.name}_r.webp`))} kB`);
  return { d: kb(dFile), n: kb(nFile), r: kb(rFile) };
}

mkdirSync(path.join(OUT, '4k'), { recursive: true });
mkdirSync(path.join(OUT, '1k'), { recursive: true });
const only = process.argv.slice(2);
let total4k = 0;
for (const def of DEFS) {
  if (only.length && !only.includes(def.name)) continue;
  const s = build(def);
  total4k += s.d + s.n + s.r;
}
console.log(`4k total: ${(total4k / 1024).toFixed(2)} MB`);
void ({} as Rgb);
