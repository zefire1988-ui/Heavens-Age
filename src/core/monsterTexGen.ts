// Pure procedural creature material generator: albedo (detail map, tinted by the monster palette in the material),
// tangent-space normal and a quarter-size roughness map. No THREE, no DOM: the worker imports this directly.
import type { MonsterSurfaceSpec, SurfacePattern, FamilyOverlay } from '../../shared/monsterLook';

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
  for (let i = 0; i < oct; i++) { s += pnoise(x, y, fx, fy, seed + i * 17) * a; n += a; a *= 0.5; fx *= 2; fy *= 2; }
  return s / n;
}
const ridged = (v: number): number => 1 - Math.abs(v * 2 - 1);
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const sstep = (a: number, b: number, v: number): number => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mixNum = (a: number, b: number, t: number): number => a + (b - a) * t;

interface Smp { h: number; l: number; r: number; dark: number; light: number; }
const _s: Smp = { h: 0.5, l: 0.9, r: 1, dark: 0, light: 0 };

// Full-resolution surface detail (pores, fur strands, scale rows, chitin ridges, stone cracks, cloth threads).
// Added only above the 256 px phone base so the normal map carries real close-up relief at 2048 instead of a
// smooth 8x upscale. Frequencies are in UV space, so every feature lands on several pixels at 2048.
interface Fine { h: number; l: number; r: number; d: number; }
const _f: Fine = { h: 0, l: 0, r: 0, d: 0 };
function sampleFine(pat: SurfacePattern, x: number, y: number, seed: number): Fine {
  const f = _f; f.h = 0; f.l = 0; f.r = 0; f.d = 0;
  switch (pat) {
    case 'fur': {
      // Directional clumps: long combed strands flow along the coat, tufts break the flow.
      const warp = (pnoise(x, y, 10, 8, seed + 201) - 0.5) * 0.035;
      const strand = pnoise(x + warp, y, 300, 24, seed + 203);
      const clump = pnoise(x + warp * 1.6, y, 96, 28, seed + 205);
      const tip = pnoise(x + warp * 2.2, y, 520, 70, seed + 207);
      f.h = (strand - 0.5) * 0.055 + (clump - 0.5) * 0.03 + (tip - 0.5) * 0.015;
      f.l = (strand - 0.5) * 0.18 + (clump - 0.5) * 0.14 + (tip - 0.5) * 0.06;
      f.d = clump < 0.32 ? 0.14 : 0;
      f.r = (strand - 0.5) * 0.16;
      break;
    }
    case 'leather': {
      // Skin: pitted pores, pebbled grain and fine tension creases.
      const pore = pnoise(x, y, 360, 360, seed + 211);
      const grain = pnoise(x, y, 170, 170, seed + 213);
      const crease = pnoise(x, y, 24, 70, seed + 215);
      const poreD = pore > 0.84 ? (pore - 0.84) / 0.16 : 0;
      f.h = (grain - 0.5) * 0.045 + (crease - 0.5) * 0.03 - poreD * 0.05;
      f.l = (grain - 0.5) * 0.16 - poreD * 0.24 + (crease - 0.5) * 0.08;
      f.d = poreD * 0.5;
      f.r = (grain - 0.5) * 0.14 + poreD * 0.2;
      break;
    }
    case 'scale': {
      // Overlapping rows: fine growth striations inside each scale and sharp row edges.
      const sx = x * 16, sy = y * 20 + (Math.floor(sx) % 2) * 0.5;
      const fx = sx - Math.floor(sx), fy = sy - Math.floor(sy);
      const edge = sstep(0.78, 0.98, Math.abs(fx - 0.5) * 0.95 + Math.abs(fy - 0.5) * 0.95);
      const stri = pnoise(x, y, 460, 120, seed + 221);
      const micro = pnoise(x, y, 150, 190, seed + 223);
      f.h = (stri - 0.5) * 0.04 + (micro - 0.5) * 0.02 - edge * 0.07;
      f.l = (stri - 0.5) * 0.13 + (micro - 0.5) * 0.1 - edge * 0.26;
      f.d = edge * 0.55;
      f.r = (stri - 0.5) * 0.12 + edge * 0.15;
      break;
    }
    case 'chitin': {
      // Hard shell ridges: stacked growth ridges, pores and polished highlights.
      const ridge = 0.5 + 0.5 * Math.sin((x * 34 + Math.sin(y * 18) * 0.35) * Math.PI * 2);
      const ridge2 = pnoise(x, y, 42, 210, seed + 231);
      const pore = pnoise(x, y, 240, 240, seed + 233);
      const pit = pore > 0.86 ? (pore - 0.86) / 0.14 : 0;
      f.h = (ridge - 0.5) * 0.035 + (ridge2 - 0.5) * 0.045 - pit * 0.05;
      f.l = (ridge - 0.5) * 0.1 + (ridge2 - 0.5) * 0.16 - pit * 0.2;
      f.d = pit * 0.45;
      f.r = (ridge - 0.5) * 0.16 + pit * 0.18;
      break;
    }
    case 'stone': {
      // Rock grain, grit and branching hairline cracks.
      const grit = pnoise(x, y, 420, 420, seed + 241);
      const grain = pnoise(x, y, 190, 190, seed + 243);
      const cr = ridged(pnoise(x, y, 34, 34, seed + 245));
      const crack = sstep(0.9, 0.99, cr);
      const cr2 = ridged(pnoise(x, y, 78, 78, seed + 247));
      const hair = sstep(0.93, 1.0, cr2);
      f.h = (grit - 0.5) * 0.04 + (grain - 0.5) * 0.045 - crack * 0.08 - hair * 0.04;
      f.l = (grit - 0.5) * 0.13 + (grain - 0.5) * 0.16 - crack * 0.3 - hair * 0.14;
      f.d = clamp01(crack * 0.8 + hair * 0.4);
      f.r = (grit - 0.5) * 0.16 + crack * 0.12;
      break;
    }
    case 'bone': {
      // Porous bone grain with hairline fissures.
      const pit = pnoise(x, y, 300, 300, seed + 251);
      const grain = pnoise(x, y, 140, 140, seed + 253);
      const fis = sstep(0.92, 1.0, ridged(pnoise(x, y, 46, 46, seed + 255)));
      const pitD = pit > 0.85 ? (pit - 0.85) / 0.15 : 0;
      f.h = (grain - 0.5) * 0.04 - pitD * 0.045 - fis * 0.05;
      f.l = (grain - 0.5) * 0.14 - pitD * 0.22 - fis * 0.24;
      f.d = clamp01(pitD * 0.6 + fis * 0.7);
      f.r = (grain - 0.5) * 0.14;
      break;
    }
    case 'feather': {
      // Fine barbs branching off each feather shaft.
      const row = y * 12 + Math.sin(x * Math.PI * 2 * 3) * 0.25;
      const fy = row - Math.floor(row);
      const fxw = x * 9 + (Math.floor(row) % 2) * 0.5;
      const fx = fxw - Math.floor(fxw);
      const barb = 0.5 + 0.5 * Math.sin((fy * 70 + fx * 22) * Math.PI * 2);
      const fine = pnoise(x, y, 380, 60, seed + 261);
      f.h = (barb - 0.5) * 0.035 + (fine - 0.5) * 0.025;
      f.l = (barb - 0.5) * 0.12 + (fine - 0.5) * 0.09;
      f.r = (fine - 0.5) * 0.12;
      break;
    }
    case 'crystal': {
      // Facet shimmer lines and internal growth bands.
      const facet = pnoise(x, y, 120, 120, seed + 271);
      const band = 0.5 + 0.5 * Math.sin((x * 26 + y * 18 + facet * 2) * Math.PI * 2);
      const spark = pnoise(x, y, 380, 380, seed + 273);
      f.h = (band - 0.5) * 0.035 + (spark - 0.5) * 0.03;
      f.l = (band - 0.5) * 0.12 + (spark - 0.5) * 0.14;
      f.r = (spark - 0.5) * 0.2;
      break;
    }
    case 'cloth': {
      // Woven cloth: individual threads, twist fibres and the over/under checker of the weave.
      const N = 56;
      const sx = x * N, sy = y * N;
      const ix = Math.floor(sx), iy = Math.floor(sy);
      const over = ((ix + iy) & 1) === 0;
      const twist = over ? pnoise(x, y, 420, 56, seed + 281) : pnoise(x, y, 56, 420, seed + 283);
      const fibre = pnoise(x, y, 520, 520, seed + 285);
      f.h = (over ? 0.03 : -0.03) * (twist - 0.5) + (fibre - 0.5) * 0.03;
      f.l = (twist - 0.5) * 0.18 + (fibre - 0.5) * 0.09;
      f.d = twist < 0.3 ? 0.12 : 0;
      f.r = (fibre - 0.5) * 0.14;
      break;
    }
  }
  return f;
}

function samplePattern(pat: SurfacePattern, x: number, y: number, seed: number, baseRough: number): Smp {
  const s = _s;
  s.dark = 0; s.light = 0; s.r = baseRough;
  const soft = fbm(x, y, 6, 6, seed + 3, 2);
  const med = fbm(x, y, 18, 18, seed + 5, 2);
  switch (pat) {
    case 'fur': {
      // Layered fur strands: warped vertical fibres, tufts and a soft undercoat.
      const warp = (pnoise(x, y, 12, 12, seed + 11) - 0.5) * 0.05;
      const strand = pnoise(x + warp, y, 170, 14, seed + 13);
      const lock = fbm(x, y, 46, 6, seed + 15, 2);
      const tuft = pnoise(x, y, 14, 10, seed + 17);
      s.h = 0.35 + strand * 0.34 + lock * 0.24 + tuft * 0.1;
      s.l = 0.8 + (strand - 0.5) * 0.36 + (lock - 0.5) * 0.26 + (soft - 0.5) * 0.12;
      s.dark = clamp01((0.42 - lock) * 1.3 + (0.35 - strand) * 0.7);
      s.light = clamp01((lock - 0.6) * 1.5) * 0.5;
      s.r = baseRough * (0.9 + (strand - 0.5) * 0.22);
      break;
    }
    case 'feather': {
      // Overlapping feather vanes with a central shaft and fine barbs.
      const row = y * 12 + Math.sin(x * Math.PI * 2 * 3) * 0.25;
      const fy = row - Math.floor(row);
      const cx = (x * 9 + (Math.floor(row) % 2) * 0.5);
      const fx = cx - Math.floor(cx);
      const shaft = Math.exp(-Math.pow((fx - 0.5) * 9, 2));
      const barb = 0.5 + 0.5 * Math.sin((fy * 16 + fx * 5) * Math.PI * 2);
      const edge = sstep(0.0, 0.12, fy) * (1 - sstep(0.86, 1.0, fy));
      s.h = 0.34 + edge * (0.28 + shaft * 0.24) + barb * 0.1;
      s.l = 0.82 + (edge - 0.5) * 0.26 + (barb - 0.5) * 0.12 - shaft * 0.14 + (soft - 0.5) * 0.1;
      s.dark = clamp01((1 - edge) * 0.8 + (fx < 0.06 ? 0.4 : 0));
      s.light = clamp01((barb - 0.55) * 1.2) * 0.4;
      s.r = baseRough * (0.92 + (edge - 0.5) * 0.18 - shaft * 0.08);
      break;
    }
    case 'scale': {
      // Overlapping diamond scales: each scale domes up and has a darker rim.
      const sx = x * 16, sy = y * 20 + (Math.floor(sx) % 2) * 0.5;
      const ix = Math.floor(sx), iy = Math.floor(sy);
      const fx = sx - ix, fy = sy - iy;
      const dx = Math.abs(fx - 0.5), dy = Math.abs(fy - 0.5);
      const dome = clamp01(1 - (dx * 1.5 + dy * 1.15));
      const rim = sstep(0.72, 0.96, dx * 0.9 + dy * 0.95);
      const jitter = hash2i(mod(ix, 16), mod(iy, 20), seed + 21) - 0.5;
      s.h = 0.25 + dome * 0.55 + jitter * 0.08;
      s.l = 0.78 + dome * 0.3 + jitter * 0.16 - rim * 0.26 + (soft - 0.5) * 0.08;
      s.dark = clamp01(rim * 0.9);
      s.light = clamp01((dome - 0.55) * 1.6) * 0.55;
      s.r = baseRough * (0.72 + dome * 0.35 + rim * 0.25);
      break;
    }
    case 'chitin': {
      // Hard segmented plates with pits and polished ridges.
      const band = 0.5 + 0.5 * Math.sin((y * 10 + soft * 1.6) * Math.PI * 2);
      const split = sstep(0.86, 0.99, band);
      const pore = pnoise(x, y, 96, 96, seed + 31);
      const ridge = ridged(fbm(x, y, 12, 8, seed + 33, 2));
      s.h = 0.34 + band * 0.34 + ridge * 0.12 - split * 0.2 + (pore - 0.5) * 0.06;
      s.l = 0.8 + (band - 0.5) * 0.24 + (ridge - 0.5) * 0.18 - split * 0.4 - (pore > 0.9 ? 0.12 : 0) + (med - 0.5) * 0.1;
      s.dark = clamp01(split * 0.9 + (pore > 0.9 ? 0.35 : 0));
      s.light = clamp01((ridge - 0.6) * 1.4) * 0.55;
      s.r = baseRough * (0.72 + (band - 0.5) * 0.26 + split * 0.3);
      break;
    }
    case 'leather': {
      // Thick skin: creases, pores, old scars and pebbled grain.
      const crease = ridged(fbm(x, y, 9, 9, seed + 41, 2));
      const pore = pnoise(x, y, 110, 110, seed + 43);
      const pebble = pnoise(x, y, 36, 36, seed + 45);
      const scar = sstep(0.9, 0.98, ridged(pnoise(x, y, 5, 14, seed + 47)));
      s.h = 0.42 + (pebble - 0.5) * 0.22 - crease * 0.18 - scar * 0.12;
      s.l = 0.86 + (pebble - 0.5) * 0.2 + (soft - 0.5) * 0.16 - crease * 0.16 + scar * 0.22 - (pore > 0.86 ? 0.12 : 0);
      s.dark = clamp01(crease * 0.45 + (pore > 0.88 ? 0.4 : 0));
      s.light = scar * 0.5;
      s.r = baseRough * (0.86 + (pebble - 0.5) * 0.24 + crease * 0.12);
      break;
    }
    case 'bone': {
      // Old bone: porous pits, hairline cracks and worn ridges.
      const crack = sstep(0.88, 0.99, ridged(fbm(x, y, 7, 7, seed + 51, 2)));
      const pit = pnoise(x, y, 84, 84, seed + 53);
      const ridge = fbm(x, y, 20, 20, seed + 55, 2);
      s.h = 0.46 + (ridge - 0.5) * 0.26 - crack * 0.24 + (pit - 0.5) * 0.1;
      s.l = 0.88 + (ridge - 0.5) * 0.24 - crack * 0.36 + (pit > 0.88 ? -0.14 : 0) + (soft - 0.5) * 0.12;
      s.dark = clamp01(crack * 0.85 + (pit > 0.9 ? 0.35 : 0));
      s.light = clamp01((ridge - 0.6) * 1.2) * 0.4;
      s.r = baseRough * (0.9 + (ridge - 0.5) * 0.2);
      break;
    }
    case 'stone': {
      // Weathered rock and hammered ore: strata, chips and deep fractures.
      const band = 0.5 + 0.5 * Math.sin((y * 14 + soft * 2.2) * Math.PI * 2);
      const crack = sstep(0.9, 0.99, ridged(fbm(x, y, 9, 9, seed + 61, 2)));
      const chip = pnoise(x, y, 64, 64, seed + 63);
      const grit = pnoise(x, y, 180, 180, seed + 65);
      s.h = 0.38 + band * 0.32 + (grit - 0.5) * 0.2 - crack * 0.26 + (chip - 0.5) * 0.12;
      s.l = 0.82 + (band - 0.5) * 0.24 + (med - 0.5) * 0.2 - crack * 0.34 + (grit - 0.5) * 0.12;
      s.dark = clamp01(crack * 0.9 + (0.45 - band) * 0.6);
      s.light = clamp01((band - 0.66) * 1.5) * 0.45;
      s.r = baseRough * (0.88 + (grit - 0.5) * 0.22 + crack * 0.1);
      break;
    }
  case 'cloth': {
      // Woven cloth: over-under threads with deep shadow grooves between them.
      const N = 56;
      const sx = x * N, sy = y * N;
      const ix = Math.floor(sx), iy = Math.floor(sy);
      const fx = sx - ix, fy = sy - iy;
      const over = ((ix + iy) & 1) === 0;
      const wx = Math.sin(Math.PI * fx), wy = Math.sin(Math.PI * fy);
      const weave = over ? wx * (0.55 + 0.45 * wy) : wy * (0.55 + 0.45 * wx);
      const groove = weave < 0.18 ? (0.18 - weave) / 0.18 : 0;
      const thread = pnoise(x, y, 168, 168, seed + 91);
      s.h = 0.3 + weave * 0.46 + (thread - 0.5) * 0.06;
      s.l = 0.8 + weave * 0.26 - groove * 0.34 + (thread - 0.5) * 0.12 + (soft - 0.5) * 0.06;
      s.dark = clamp01(groove * 0.85 + (thread < 0.3 ? 0.15 : 0));
      s.light = clamp01((weave - 0.72) * 1.6) * 0.5;
      s.r = baseRough * (0.84 + weave * 0.12 + groove * 0.22);
      break;
    }
    case 'crystal': {
      // Faceted mineral: angular plates, bright edges and inner veins.
      const plate = pnoise(x, y, 10, 10, seed + 71);
      const edge = sstep(0.86, 0.98, ridged(fbm(x, y, 8, 8, seed + 73, 2)));
      const vein = sstep(0.84, 0.97, ridged(pnoise(x, y, 12, 12, seed + 75)));
      const shimmer = pnoise(x, y, 44, 44, seed + 77);
      s.h = 0.4 + plate * 0.36 - edge * 0.22 + shimmer * 0.08;
      s.l = 0.84 + (plate - 0.5) * 0.24 + edge * 0.24 + vein * 0.18 + (shimmer - 0.5) * 0.12;
      s.dark = clamp01((0.5 - plate) * 0.6);
      s.light = clamp01(edge * 0.8 + vein * 0.7);
      s.r = baseRough * (0.62 + (plate - 0.5) * 0.34 + edge * 0.2);
      break;
    }
  }
  return s;
}

const OVERLAY_RGB: Record<FamilyOverlay, [number, number, number]> = {
  rime: [0.78, 0.92, 1.05], moss: [0.82, 1.0, 0.8], ash: [1.04, 0.92, 0.86],
  sand: [1.05, 0.98, 0.86], salt: [0.92, 0.97, 1.0], star: [0.9, 0.86, 1.08], none: [1, 1, 1]
};

function overlayMask(ov: FamilyOverlay, x: number, y: number, seed: number): number {
  if (ov === 'none') return 0;
  switch (ov) {
    case 'rime': return sstep(0.55, 0.85, fbm(x, y, 10, 10, seed + 81, 2));
    case 'moss': return sstep(0.52, 0.82, fbm(x, y, 12, 12, seed + 83, 2));
    case 'ash': return sstep(0.58, 0.86, fbm(x, y, 8, 8, seed + 85, 2));
    case 'sand': return sstep(0.5, 0.8, fbm(x, y, 14, 14, seed + 87, 2));
    case 'salt': return sstep(0.6, 0.88, fbm(x, y, 12, 12, seed + 89, 2));
    case 'star': return sstep(0.74, 0.9, pnoise(x, y, 30, 30, seed + 91));
  }
  return 0;
}

export interface MonsterMapsData {
  size: number;
  roughSize: number;
  albedo: Uint8Array;
  normal: Uint8Array;
  roughness: Uint8Array;
}

export function generateMonsterMaps(spec: MonsterSurfaceSpec, size: number): MonsterMapsData {
  const baseSize = Math.min(size, 256);
  const nB = baseSize * baseSize;
  const albedoB = new Uint8Array(nB * 4);
  const heightB = new Float32Array(nB);
  const roughB = new Float32Array(nB);
  const ovRgb = OVERLAY_RGB[spec.overlay];
  for (let py = 0; py < baseSize; py++) {
    const y = py / baseSize;
    for (let px = 0; px < baseSize; px++) {
      const x = px / baseSize;
      const i = py * baseSize + px;
      const s = samplePattern(spec.pattern, x, y, spec.seed, 1);
      const mask = overlayMask(spec.overlay, x, y, spec.seed) * 0.35;
      // Detail map is a light neutral multiplier (0.62..1.0): the pattern reads at close range while the monster
      // palette still drives the colour, so a blue wolf stays blue instead of turning into camouflage.
      let l = 0.97 + (s.l - 0.88) * 0.8 - s.dark * 0.34 + s.light * 0.16;
      l = clamp01(l < 0.56 ? 0.56 : l);
      const o = i * 4;
      const tint = spec.tint;
      for (let k = 0; k < 3; k++) {
        const c = l * tint[k] * mixNum(1, ovRgb[k], mask);
        albedoB[o + k] = Math.round(clamp01(c) * 255);
      }
      albedoB[o + 3] = 255;
      heightB[i] = clamp01(s.h);
      roughB[i] = clamp01(s.r * 0.82 * mixNum(1, 0.72, mask));
    }
  }
  const roughSize = Math.max(64, size >> 2);
  // Roughness map: bilinear downsample of the base roughness (G channel carries the value, as THREE reads it).
  const roughness = new Uint8Array(roughSize * roughSize * 4);
  for (let py = 0; py < roughSize; py++) {
    const fy = ((py + 0.5) / roughSize) * baseSize - 0.5;
    const y0 = Math.floor(fy), ty = fy - y0;
    for (let px = 0; px < roughSize; px++) {
      const fx = ((px + 0.5) / roughSize) * baseSize - 0.5;
      const x0 = Math.floor(fx), tx = fx - x0;
      const xa = mod(x0, baseSize), xb = mod(x0 + 1, baseSize), ya = mod(y0, baseSize) * baseSize, yb = mod(y0 + 1, baseSize) * baseSize;
      const v = roughB[ya + xa] * (1 - tx) * (1 - ty) + roughB[ya + xb] * tx * (1 - ty) + roughB[yb + xa] * (1 - tx) * ty + roughB[yb + xb] * tx * ty;
      const rv = Math.round(clamp01(v * spec.rough) * 255);
      const o = (py * roughSize + px) * 4;
      roughness[o] = rv; roughness[o + 1] = rv; roughness[o + 2] = rv; roughness[o + 3] = 255;
    }
  }
  let albedo: Uint8Array;
  let height: Float32Array;
  const outSize = size;
  if (size > baseSize) {
    const n = size * size;
    albedo = new Uint8Array(n * 4);
    height = new Float32Array(n);
    const scale = baseSize / size;
    // Phone low tier (256) stays a clean base; from medium up the fine detail layer ramps in.
    const detail = clamp01((size - 256) / 256);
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
        const m2 = hash2i(px >> 1, py >> 1, spec.seed + 403) - 0.5;
        let hFine = 0, lFine = 0, dFine = 0;
        if (detail > 0) {
          const fd = sampleFine(spec.pattern, px / size, py / size, spec.seed);
          hFine = fd.h * detail; lFine = fd.l * detail; dFine = fd.d * detail;
        }
        // Fine pattern detail at output resolution (pores, strands, scale edges, cracks, weave) on top of the
        // smooth 256 px base, plus low-amplitude 2x2 grain. Keeps close-ups crisp without turning into static.
        height[i] = clamp01(heightB[i00] * w00 + heightB[i10] * w10 + heightB[i01] * w01 + heightB[i11] * w11 + m2 * 0.012 + hFine);
        const tone = 1 + m2 * 0.05 + lFine - dFine * 0.35;
        const o = i * 4;
        for (let k = 0; k < 3; k++) {
          const c = albedoB[o00 + k] * w00 + albedoB[o10 + k] * w10 + albedoB[o01 + k] * w01 + albedoB[o11 + k] * w11;
          albedo[o + k] = Math.round(clamp01((c / 255) * tone) * 255);
        }
        albedo[o + 3] = 255;
      }
    }
  } else {
    albedo = albedoB;
    height = heightB;
  }
  const normal = new Uint8Array(outSize * outSize * 4);
  const ns = spec.normal * 1.3;
  for (let py = 0; py < outSize; py++) {
    const y0 = mod(py - 1, outSize) * outSize, y1 = mod(py + 1, outSize) * outSize, yc = py * outSize;
    for (let px = 0; px < outSize; px++) {
      const xl = mod(px - 1, outSize), xr = mod(px + 1, outSize);
      const hl = height[yc + xl], hr = height[yc + xr], hu = height[y0 + px], hd = height[y1 + px];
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
  return { size: outSize, roughSize, albedo, normal, roughness };
}
