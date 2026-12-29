// Build the teleport crystal 4K maps: two procedural, tileable maps in the style of the crystal himself.
//   crystal_d.webp  - subtle facet crystal detail (luminance, mean 0.75, tinted by the material colour)
//   crystal_r.webp  - roughness (smooth glass facets, slightly rougher seams and growth lines)
// Full 4096 maps go to public/crystal4k/4k/ for desktop high/ultra; a 1024 light set goes to public/crystal4k/1k/
// for phones and the low/medium tiers. Generated in code, no downloads.
// Run: npx tsx scripts/build-crystal4k.ts
import { spawnSync } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT = path.join(ROOT, 'public', 'crystal4k');
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const SIZE = 4096;
const LIGHT = 1024;

const mod = (a: number, n: number): number => ((a % n) + n) % n;
function hash2i(ix: number, iy: number, seed: number): number {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Tileable value noise with integer periods px, py over the 0..1 tile. */
function pnoise(x: number, y: number, px: number, py: number, seed: number): number {
  const fx = x * px, fy = y * py;
  const xi = Math.floor(fx), yi = Math.floor(fy);
  const tx = fx - xi, ty = fy - yi;
  const u = tx * tx * (3 - 2 * tx), v = ty * ty * (3 - 2 * ty);
  const x0 = mod(xi, px), x1 = mod(xi + 1, px), y0 = mod(yi, py), y1 = mod(yi + 1, py);
  const a = hash2i(x0, y0, seed), b = hash2i(x1, y0, seed), c = hash2i(x0, y1, seed), d = hash2i(x1, y1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const sstep = (a: number, b: number, v: number): number => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/**
 * Crystal sample at (x, y) in 0..1. The detail map holds long shard planes split by thin pale growth seams and
 * fine frost needles (all subtle, so the 3D facet shading and the colour palette lead the look). The roughness
 * map keeps the glass planes very smooth and makes the seams, growth lines and frost patches a little rougher.
 */
function sample(x: number, y: number): { l: number; r: number } {
  // Long tapered shard planes: two offset stretched noises form soft ridges down the crystal (along y).
  const plane = pnoise(x, y, 5, 2, 101);
  const plane2 = pnoise(x + 0.37, y + 0.11, 9, 3, 103);
  // Growth seams: thin, mostly vertical lines where the planes meet, broken up by a low-frequency mask.
  const creaseA = pnoise(x, y, 7, 2, 107);
  const creaseB = pnoise(x + 0.5, y, 12, 2, 109);
  const seamMask = sstep(0.35, 0.62, pnoise(x, y, 3, 1, 113));
  const seam = (1 - sstep(0.0, 0.03, Math.abs(creaseA - 0.5))) * seamMask
    + (1 - sstep(0.0, 0.022, Math.abs(creaseB - 0.5))) * (1 - seamMask) * 0.7;
  // Fine crystal needles and frost: high-frequency grain stretched vertically.
  const needles = pnoise(x, y, 96, 6, 127);
  const frost = sstep(0.62, 0.86, pnoise(x, y, 14, 14, 131));
  const micro = pnoise(x, y, 512, 512, 137);
  // A few bright glint flecks inside the planes (tiny, soft diamonds).
  const gx = (x * 24) % 1, gy = (y * 10) % 1;
  const cellTone = hash2i(Math.floor(x * 24), Math.floor(y * 10), 139);
  const glint = Math.max(0, 1 - Math.hypot(gx - 0.5, gy - 0.5) * 3.2) * sstep(0.86, 0.97, cellTone);

  const l = 0.75
    + (plane - 0.5) * 0.10
    + (plane2 - 0.5) * 0.07
    + (needles - 0.5) * 0.06
    - seam * 0.065
    + glint * 0.06
    + (micro - 0.5) * 0.018;
  const r = 0.11
    + seam * 0.26
    + frost * 0.14
    + (plane - 0.5) * 0.05
    + (micro - 0.5) * 0.035;
  return { l, r };
}

function ff(args: string[], input?: Buffer): void {
  const r = spawnSync(FFMPEG, args, { input, maxBuffer: 1024 * 1024 * 512 });
  if (r.status !== 0) throw new Error(`ffmpeg failed (${r.status}): ${r.stderr?.toString().slice(-400)}`);
}
function encodeGray(buf: Buffer, w: number, h: number, out: string, quality: number): void {
  ff(['-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pixel_format', 'gray', '-video_size', `${w}x${h}`, '-i', 'pipe:0', '-frames:v', '1', '-c:v', 'libwebp', '-quality', String(quality), '-compression_level', '6', out], buf);
}
function downscale(src: string, dst: string, size: number, quality: number): void {
  ff(['-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-vf', `scale=${size}:${size}:flags=lanczos`, '-frames:v', '1', '-c:v', 'libwebp', '-quality', String(quality), '-compression_level', '6', dst]);
}

function build(): void {
  const N = SIZE, NN = N * N;
  const t0 = Date.now();
  const lum = new Float32Array(NN), rough = new Float32Array(NN);
  for (let y = 0; y < N; y++) {
    const v = (y + 0.5) / N;
    for (let x = 0; x < N; x++) {
      const s = sample((x + 0.5) / N, v);
      const i = y * N + x;
      lum[i] = s.l; rough[i] = s.r;
    }
  }
  // Normalise the detail map to mean luma 0.75 (same mean as the town 4K detail maps) so the material colour stays true.
  let mean = 0; for (let i = 0; i < NN; i++) mean += lum[i]; mean /= NN;
  const scale = 0.75 / Math.max(0.01, mean);
  const d = Buffer.allocUnsafe(NN), r = Buffer.allocUnsafe(NN);
  for (let i = 0; i < NN; i++) {
    d[i] = Math.round(clamp01(lum[i] * scale) * 255);
    r[i] = Math.round(clamp01(rough[i]) * 255);
  }
  const full = path.join(OUT, '4k'), light = path.join(OUT, '1k');
  const dFile = path.join(full, 'crystal_d.webp'), rFile = path.join(full, 'crystal_r.webp');
  encodeGray(d, N, N, dFile, 70);
  encodeGray(r, N, N, rFile, 62);
  downscale(dFile, path.join(light, 'crystal_d.webp'), LIGHT, 82);
  downscale(rFile, path.join(light, 'crystal_r.webp'), LIGHT, 74);
  const kb = (f: string): number => Math.round(statSync(f).size / 1024);
  console.log(`crystal ${((Date.now() - t0) / 1000).toFixed(1)}s  4k d=${kb(dFile)} r=${kb(rFile)} kB  light ${LIGHT}: d=${kb(path.join(light, 'crystal_d.webp'))} r=${kb(path.join(light, 'crystal_r.webp'))} kB`);
}

mkdirSync(path.join(OUT, '4k'), { recursive: true });
mkdirSync(path.join(OUT, '1k'), { recursive: true });
build();
