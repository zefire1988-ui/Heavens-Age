// Pure procedural ground map generator for the 4K biome and sub-biome material sets.
// No THREE, no DOM: the terrain helper worker can import this module without the renderer bundle.
import type { BiomeMaterialSpec, BiomePatternFamily } from '../../shared/biomeLook';

// ---------------------------------------------------------------------------
// Tileable noise helpers (periodic over 0..1 so every map wraps without a seam).
// ---------------------------------------------------------------------------
function hash2i(ix: number, iy: number, seed: number): number {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const mod = (a: number, n: number): number => ((a % n) + n) % n;
function pnoise(x: number, y: number, px: number, py: number, seed: number): number {
  const fx = x * px, fy = y * py;
  const xi = Math.floor(fx), yi = Math.floor(fy);
  const tx = fx - xi, ty = fy - yi;
  const u = tx * tx * (3 - 2 * tx), v = ty * ty * (3 - 2 * ty);
  const x0 = mod(xi, px), x1 = mod(xi + 1, px), y0 = mod(yi, py), y1 = mod(yi + 1, py);
  const a = hash2i(x0, y0, seed), b = hash2i(x1, y0, seed), c = hash2i(x0, y1, seed), d = hash2i(x1, y1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x: number, y: number, px: number, py: number, seed: number, oct = 3): number {
  let s = 0, a = 0.5, n = 0, fx = px, fy = py;
  for (let i = 0; i < oct; i++) {
    s += pnoise(x, y, fx, fy, seed + i * 17) * a;
    n += a; a *= 0.5; fx *= 2; fy *= 2;
  }
  return s / n;
}
const ridged = (v: number): number => 1 - Math.abs(v * 2 - 1);
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const sstep = (a: number, b: number, v: number): number => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mixNum = (a: number, b: number, t: number): number => a + (b - a) * t;

function rgbOf(hex: number): [number, number, number] {
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}

interface Sample { h: number; l: number; r: number; mixAccent: number; mixVein: number; mixDark: number; mixLight: number; }
// Scratch result reused for every pixel so the inner loop allocates nothing.
const _smp: Sample = { h: 0.5, l: 0.86, r: 0.9, mixAccent: 0, mixVein: 0, mixDark: 0, mixLight: 0 };

/** One ground pattern pixel. x, y are 0..1 tile coordinates; the recipe picks the palette and pattern family. */
function sampleGround(fam: BiomePatternFamily, x: number, y: number, seed: number, s: BiomeMaterialSpec): Sample {
  const fine = pnoise(x, y, 256, 256, seed + 91);
  const grain = pnoise(x, y, 128, 128, seed + 93);
  const soft = fbm(x, y, 6, 6, seed + 3, 2);
  const med = fbm(x, y, 18, 18, seed + 5, 2);
  // Fine flecks and speckle shared by every pattern: gives the ground real 4K grain instead of soft blobs.
  const micro = (pnoise(x, y, 52, 52, seed + 95) - 0.5) * 0.24 + (pnoise(x, y, 196, 196, seed + 97) - 0.5) * 0.18;
  let h = 0.5, l = 0.86, r = s.rough, mixAccent = 0, mixVein = 0, mixDark = 0, mixLight = 0;
  switch (fam) {
    case 'snow': {
      const drift = fbm(x, y, 8, 8, seed + 11, 3);
      const crust = pnoise(x, y, 42, 42, seed + 12);
      const spark = pnoise(x, y, 384, 384, seed + 13);
      h = 0.45 + drift * 0.4 + (crust - 0.5) * 0.14;
      l = 0.88 + (drift - 0.5) * 0.2 + (crust - 0.5) * 0.12 + (spark > 0.94 ? 0.14 : 0);
      mixLight = 0.2 + s.snow * 0.3;
      mixAccent = spark > 0.94 ? 0.35 : 0;
      r = s.rough * (0.86 + (crust - 0.5) * 0.2) - (spark > 0.94 ? 0.25 : 0);
      break;
    }
    case 'ice': {
      // Fractured blue ice: ridged crack lines, smooth glassy plates and pale frost dust.
      const plate = pnoise(x, y, 8, 8, seed + 21);
      const ridge = ridged(fbm(x, y, 8, 8, seed + 23, 2));
      const crack = sstep(0.88, 0.98, ridge);
      const crack2 = sstep(0.92, 0.99, ridged(pnoise(x, y, 14, 14, seed + 25)));
      const veil = fbm(x, y, 16, 16, seed + 27, 2);
      h = 0.56 + plate * 0.2 - crack * 0.3 - crack2 * 0.18 + (veil - 0.5) * 0.1;
      l = 0.82 + (plate - 0.5) * 0.14 + (veil - 0.5) * 0.1 + crack * 0.16 + crack2 * 0.08;
      mixVein = clamp01(crack * 0.85 + crack2 * 0.45);
      mixLight = 0.2 + s.snow * 0.3;
      mixAccent = clamp01((veil - 0.6) * 2.4) * 0.4;
      r = s.rough * (0.55 + (plate - 0.5) * 0.4) + crack * 0.25;
      break;
    }
    case 'rock': {
      // Layered stone: strata bands, fracture cracks, pebbles and lichen accents.
      const band = 0.5 + 0.5 * Math.sin((y * 20 + soft * 2.4 + pnoise(x, y, 8, 8, seed + 31) * 1.4) * Math.PI * 2);
      const strata = mixNum(0.4, 0.6, band);
      const crackN = ridged(fbm(x, y, 10, 10, seed + 33, 2));
      const crack = sstep(0.9, 0.99, crackN);
      const peb = pnoise(x, y, 64, 64, seed + 35);
      const lichen = sstep(0.64, 0.84, fbm(x, y, 12, 12, seed + 37, 2));
      h = 0.42 + strata * 0.34 + (grain - 0.5) * 0.18 - crack * 0.22 + (peb - 0.5) * 0.12;
      l = 0.84 + (strata - 0.5) * 0.26 + (med - 0.5) * 0.16 - crack * 0.32 + (grain - 0.5) * 0.08;
      mixDark = clamp01((0.5 - strata) * 0.8 + crack * 0.7);
      mixAccent = lichen * 0.35;
      mixVein = crack * 0.5;
      r = s.rough * (0.86 + (grain - 0.5) * 0.22) + crack * 0.1;
      break;
    }
    case 'ash': {
      const drift = fbm(x, y, 9, 9, seed + 41, 2);
      const cinder = pnoise(x, y, 72, 72, seed + 43);
      const cinder2 = pnoise(x, y, 150, 150, seed + 45);
      const glow = cinder > 0.925 ? 1 : 0;
      h = 0.44 + drift * 0.38 + (cinder - 0.5) * 0.16;
      l = 0.8 + (drift - 0.5) * 0.2 + (cinder - 0.5) * 0.16 + (cinder2 - 0.5) * 0.08;
      mixLight = 0.25;
      mixDark = clamp01((0.5 - drift) * 0.8 + 0.15);
      mixAccent = glow * 0.75;
      r = s.rough * (0.9 + (cinder2 - 0.5) * 0.2);
      break;
    }
    case 'lava': {
      // Cooled crust plates split by glowing lava cracks.
      const plate = pnoise(x, y, 10, 10, seed + 51);
      const ridge = ridged(fbm(x, y, 9, 9, seed + 53, 2));
      const vein = sstep(0.84, 0.97, ridge);
      const vein2 = sstep(0.9, 0.99, ridged(pnoise(x, y, 18, 18, seed + 55)));
      const crust = pnoise(x, y, 44, 44, seed + 57);
      h = 0.52 + plate * 0.24 + (crust - 0.5) * 0.16 - vein * 0.3 - vein2 * 0.16;
      l = 0.78 + (plate - 0.5) * 0.18 + (crust - 0.5) * 0.14 + vein * 0.55 + vein2 * 0.3;
      mixDark = clamp01(0.35 + (0.5 - plate) * 0.5);
      mixVein = clamp01(vein * 0.8 + vein2 * 0.45);
      mixAccent = clamp01(vein * 0.55 + vein2 * 0.3);
      r = s.rough * (0.9 - vein * 0.4);
      break;
    }
    case 'forest': {
      // Leaf litter and moss over dark soil: soft moss clumps, scattered leaves, twigs.
      const moss = sstep(0.44, 0.74, fbm(x, y, 10, 10, seed + 61, 2));
      const clump = pnoise(x, y, 44, 44, seed + 63);
      const leaf = pnoise(x, y, 110, 110, seed + 65);
      const twig = sstep(0.94, 0.99, ridged(pnoise(x, y, 22, 22, seed + 67)));
      h = 0.46 + moss * 0.2 + (clump - 0.5) * 0.26 + (leaf > 0.82 ? 0.12 : 0) - twig * 0.1;
      l = 0.82 + (med - 0.5) * 0.22 + (clump - 0.5) * 0.16 + (leaf > 0.82 ? 0.16 : 0);
      mixAccent = moss * 0.3 + (leaf > 0.86 ? 0.22 : 0);
      mixDark = clamp01((0.5 - med) * 0.7 + twig * 0.4);
      mixLight = (leaf > 0.82 ? 0.22 : 0) + (moss > 0.6 ? 0.1 : 0);
      r = s.rough * (0.9 + (grain - 0.5) * 0.16) + moss * 0.05;
      break;
    }
    case 'fungal': {
      const soil = fbm(x, y, 8, 8, seed + 71, 2);
      const mycel = sstep(0.88, 0.98, ridged(fbm(x, y, 14, 14, seed + 73, 2)));
      const spore = pnoise(x, y, 150, 150, seed + 75);
      const cap = pnoise(x, y, 56, 56, seed + 77);
      h = 0.44 + soil * 0.3 + (cap - 0.5) * 0.18 - mycel * 0.12;
      l = 0.8 + (soil - 0.5) * 0.2 + mycel * 0.3 + (spore > 0.9 ? 0.35 : 0);
      mixAccent = clamp01(mycel * 0.5 + (spore > 0.92 ? 0.45 : 0));
      mixDark = clamp01((0.5 - soil) * 0.9);
      r = s.rough * (0.9 - mycel * 0.15);
      break;
    }
    case 'marsh': {
      // Mud and still water pools: low glossy pools with bright edge lines, soft mud banks.
      const pool = sstep(0.36, 0.6, fbm(x, y, 8, 8, seed + 81, 2));
      const ripple = 0.5 + 0.5 * Math.sin((x * 40 + soft * 3.2) * Math.PI * 2);
      const mud = pnoise(x, y, 34, 34, seed + 83);
      const edge = sstep(0.52, 0.62, 1 - Math.abs(pool - 0.52) * 8);
      h = mixNum(0.58 + (mud - 0.5) * 0.3, 0.26 + ripple * 0.03, pool);
      l = mixNum(0.86 + (mud - 0.5) * 0.18, 0.7 + ripple * 0.06, pool) + edge * 0.12;
      mixVein = clamp01(pool * 0.55 + edge * 0.2);
      mixAccent = edge * 0.2;
      mixDark = clamp01((1 - pool) * 0.35);
      r = mixNum(s.rough, 0.12, pool) + edge * 0.2;
      break;
    }
    case 'sand': {
      // Wind-rippled sand with fine grains and a few darker dust patches.
      const ripple = 0.5 + 0.5 * Math.sin((x * 13 + y * 4 + soft * 2.2 + pnoise(x, y, 8, 8, seed + 87) * 0.9) * Math.PI * 2);
      const dune = fbm(x, y, 6, 6, seed + 89, 2);
      const grainD = pnoise(x, y, 320, 320, seed + 91);
      h = 0.42 + ripple * 0.26 + dune * 0.24 + (grainD - 0.5) * 0.08;
      l = 0.88 + (ripple - 0.5) * 0.14 + (dune - 0.5) * 0.16 + (grainD - 0.5) * 0.08;
      mixLight = clamp01((ripple - 0.6) * 1.2) * 0.4;
      mixDark = clamp01((0.4 - ripple) * 0.9) * 0.35;
      mixAccent = grainD > 0.96 ? 0.35 : 0;
      r = s.rough * (0.92 + (grainD - 0.5) * 0.12);
      break;
    }
    case 'crystal': {
      // Star-shard facets: sharp cells, bright fracture edges, drifting stardust.
      const cell = 9;
      const cx = Math.floor(x * cell), cy = Math.floor(y * cell);
      const fx = x * cell - cx, fy = y * cell - cy;
      const jx = hash2i(mod(cx, cell), mod(cy, cell), seed + 101) - 0.5;
      const jy = hash2i(mod(cx, cell), mod(cy, cell), seed + 103) - 0.5;
      const facet = 0.5 + 0.5 * Math.sin((fx * 2.2 + jx * 3 + fy * 1.7 + jy * 2.6) * Math.PI);
      const edge = sstep(0.08, 0.0, Math.min(Math.min(fx, 1 - fx), Math.min(fy, 1 - fy))) + sstep(0.1, 0.0, Math.abs(fx - fy));
      const star = pnoise(x, y, 140, 140, seed + 105);
      const vein = sstep(0.9, 0.99, ridged(fbm(x, y, 12, 12, seed + 107, 2)));
      h = 0.42 + facet * 0.3 + vein * 0.14 - clamp01(edge) * 0.1;
      l = 0.82 + (facet - 0.5) * 0.3 + (star > 0.92 ? 0.4 : 0) + vein * 0.22;
      mixAccent = clamp01((star > 0.94 ? 0.5 : 0) + vein * 0.25 + (facet > 0.7 ? 0.15 : 0));
      mixVein = clamp01(vein * 0.6 + edge * 0.15);
      mixLight = 0.1;
      r = s.rough * (0.6 + (facet - 0.5) * 0.5) + vein * 0.2;
      break;
    }
    case 'ruin': {
      // Cracked old stone blocks with moss and earth in the joints.
      const rows = 4, cols = 3;
      const ry = y * rows, row = Math.floor(ry), fy = ry - row;
      const bx = x * cols + (row % 2) * 0.5, col = Math.floor(bx), fx = bx - col;
      const tone = hash2i(mod(col, cols), mod(row, rows), seed + 111);
      const joint = Math.min(Math.min(fx, 1 - fx) * cols / rows, Math.min(fy, 1 - fy));
      const j = 1 - sstep(0.025, 0.06, joint);
      const crackN = sstep(0.9, 0.99, ridged(pnoise(x, y, 12, 12, seed + 113)));
      const moss = sstep(0.56, 0.8, fbm(x, y, 8, 8, seed + 115, 2));
      h = j > 0.5 ? 0.18 : 0.62 + (tone - 0.5) * 0.12 + (grain - 0.5) * 0.14 - crackN * 0.2;
      l = j > 0.5 ? 0.6 + (grain - 0.5) * 0.12 : 0.84 + (tone - 0.5) * 0.2 + (med - 0.5) * 0.14 - crackN * 0.28;
      mixDark = clamp01(j * 0.75 + crackN * 0.5);
      mixAccent = moss * 0.3;
      mixVein = crackN * 0.4;
      r = s.rough * (0.86 + (grain - 0.5) * 0.2) + moss * 0.1;
      break;
    }
    case 'grass':
    default: {
      // Tufted grassland: lush clumps, dry streaks, scattered seed heads.
      const clump = fbm(x, y, 15, 15, seed + 121, 2);
      const blade = pnoise(x, y, 140, 66, seed + 123);
      const dry = sstep(0.55, 0.8, fbm(x, y, 8, 8, seed + 125, 2));
      const seedHead = pnoise(x, y, 220, 220, seed + 127);
      h = 0.44 + clump * 0.26 + (blade - 0.5) * 0.28;
      l = 0.84 + (clump - 0.5) * 0.2 + (blade - 0.5) * 0.16 + (seedHead > 0.93 ? 0.2 : 0);
      mixAccent = dry * 0.25 + (seedHead > 0.94 ? 0.25 : 0);
      mixLight = clamp01((clump - 0.55) * 1.8) * 0.35;
      mixDark = clamp01((0.42 - clump) * 1.8) * 0.35;
      r = s.rough * (0.92 + (blade - 0.5) * 0.12);
      break;
    }
  }
  _smp.h = clamp01(h + micro * 0.3); _smp.l = l + micro; _smp.r = clamp01(r);
  _smp.mixAccent = clamp01(mixAccent); _smp.mixVein = clamp01(mixVein); _smp.mixDark = clamp01(mixDark); _smp.mixLight = clamp01(mixLight);
  return _smp;
}

const rgbCache = new Map<number, [number, number, number]>();
function rgb(hex: number): [number, number, number] {
  let c = rgbCache.get(hex);
  if (!c) { c = rgbOf(hex); rgbCache.set(hex, c); }
  return c;
}

/** Raw generated maps for one recipe at one size (RGBA8). Exported for tests and tools. */
export interface BiomeMapsData { size: number; albedo: Uint8Array; normal: Uint8Array; }
export function generateBiomeMaps(spec: BiomeMaterialSpec, size: number): BiomeMapsData {
  // The pattern is evaluated at up to 1024 px and then lifted to the tier size (2048 / 4096) with bilinear colour
  // and height, a cheap deterministic micro grain and full-size normals. This keeps the lazy build quick while
  // still giving high and ultra crisp texel detail and surface relief.
  const baseSize = Math.min(size, 1024);
  const nB = baseSize * baseSize;
  const albedoB = new Uint8Array(nB * 4);
  const heightB = new Float32Array(nB);
  const base = rgb(spec.base), dark = rgb(spec.dark), light = rgb(spec.light), rock = rgb(spec.rock);
  const accent = rgb(spec.accent), vein = rgb(spec.vein ?? spec.accent);
  const rockMix = spec.family === 'rock' || spec.family === 'ruin' ? 0.25 : 0.12;
  for (let py = 0; py < baseSize; py++) {
    const y = py / baseSize;
    for (let px = 0; px < baseSize; px++) {
      const x = px / baseSize;
      const i = py * baseSize + px;
      const s = sampleGround(spec.family, x, y, spec.seed, spec);
      heightB[i] = s.h;
      // Tone: l around 0.85 multiplies the base palette; dark and light mixes shift hue.
      let r = base[0], g = base[1], b = base[2];
      if (s.mixDark > 0) { r = mixNum(r, dark[0], s.mixDark * 0.8); g = mixNum(g, dark[1], s.mixDark * 0.8); b = mixNum(b, dark[2], s.mixDark * 0.8); }
      if (s.mixLight > 0) { r = mixNum(r, light[0], s.mixLight * 0.8); g = mixNum(g, light[1], s.mixLight * 0.8); b = mixNum(b, light[2], s.mixLight * 0.8); }
      if (s.mixAccent > 0) { r = mixNum(r, accent[0], s.mixAccent * 0.4); g = mixNum(g, accent[1], s.mixAccent * 0.4); b = mixNum(b, accent[2], s.mixAccent * 0.4); }
      if (s.mixVein > 0) { r = mixNum(r, vein[0], s.mixVein * 0.45); g = mixNum(g, vein[1], s.mixVein * 0.45); b = mixNum(b, vein[2], s.mixVein * 0.45); }
      r = mixNum(r, rock[0], rockMix); g = mixNum(g, rock[1], rockMix); b = mixNum(b, rock[2], rockMix);
      // Tone: mid-dark ground (around 0.78) with real contrast so the sun and bloom never wash the 4K detail out.
      const tone = clamp01(0.78 + (s.l - 0.86) * 1.4 + spec.glow * s.mixAccent * 0.35);
      const o = i * 4;
      albedoB[o] = Math.round(clamp01(r * tone) * 255);
      albedoB[o + 1] = Math.round(clamp01(g * tone) * 255);
      albedoB[o + 2] = Math.round(clamp01(b * tone) * 255);
      albedoB[o + 3] = Math.round(clamp01(s.r) * 255);
    }
  }
  let albedo: Uint8Array = albedoB;
  let height: Float32Array = heightB;
  let outSize = baseSize;
  if (size > baseSize) {
    outSize = size;
    const n = size * size;
    albedo = new Uint8Array(n * 4);
    height = new Float32Array(n);
    const scale = baseSize / size;
    for (let py = 0; py < size; py++) {
      const fy = (py + 0.5) * scale - 0.5;
      const y0 = Math.floor(fy), ty = fy - y0;
      const ya = mod(y0, baseSize) * baseSize, yb = mod(y0 + 1, baseSize) * baseSize;
      for (let px = 0; px < size; px++) {
        const fx = (px + 0.5) * scale - 0.5;
        const x0 = Math.floor(fx), tx = fx - x0;
        const xa = mod(x0, baseSize), xb = mod(x0 + 1, baseSize);
        const i00 = ya + xa, i10 = ya + xb, i01 = yb + xa, i11 = yb + xb;
        const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
        const o00 = i00 * 4, o10 = i10 * 4, o01 = i01 * 4, o11 = i11 * 4;
        const i = py * size + px;
        // Cheap high-frequency micro grain (two hash octaves) so the higher tier has fine texel detail.
        const m1 = hash2i(px, py, spec.seed + 401) - 0.5;
        const m2 = hash2i(px >> 1, py >> 1, spec.seed + 403) - 0.5;
        const grain = m1 * 0.13 + m2 * 0.11;
        height[i] = clamp01(heightB[i00] * w00 + heightB[i10] * w10 + heightB[i01] * w01 + heightB[i11] * w11 + m1 * 0.045 + m2 * 0.035);
        const tone = 1 + grain * 0.55;
        const o = i * 4;
        for (let k = 0; k < 3; k++) {
          const c = albedoB[o00 + k] * w00 + albedoB[o10 + k] * w10 + albedoB[o01 + k] * w01 + albedoB[o11 + k] * w11;
          albedo[o + k] = Math.round(clamp01(c / 255 * tone) * 255);
        }
        albedo[o + 3] = Math.round(albedoB[o00 + 3] * w00 + albedoB[o10 + 3] * w10 + albedoB[o01 + 3] * w01 + albedoB[o11 + 3] * w11);
      }
    }
  }
  // Tangent-space normals from the height field (wrap-around so tiles meet cleanly).
  const normal = new Uint8Array(outSize * outSize * 4);
  const ns = spec.normal * 3.2 * (outSize / baseSize);
  for (let py = 0; py < outSize; py++) {
    const y0 = mod(py - 1, outSize) * outSize, y1 = mod(py + 1, outSize) * outSize, yc = py * outSize;
    for (let px = 0; px < outSize; px++) {
      const x0 = mod(px - 1, outSize), x1 = mod(px + 1, outSize);
      const hl = height[yc + x0], hr = height[yc + x1], hu = height[y0 + px], hd = height[y1 + px];
      let nx = (hl - hr) * ns, ny = (hu - hd) * ns, nz = 1;
      const il = 1 / Math.hypot(nx, ny, nz);
      nx *= il; ny *= il; nz *= il;
      const o = (yc + px) * 4;
      normal[o] = Math.round((nx * 0.5 + 0.5) * 255);
      normal[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normal[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      normal[o + 3] = 255;
    }
  }
  return { size, albedo, normal };
}

