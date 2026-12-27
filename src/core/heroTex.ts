// Hero texture pack.
// - PBR maps (leather, cloth, forged plate) come from ambientCG (CC0), stored in public/hero as small WebP files.
// - Face atlas, skin pores, iris, hair strand and brow card textures are generated here in a canvas, so they add no download.
import * as THREE from 'three';

export interface HeroMaps {
  leatherN?: THREE.Texture; leatherR?: THREE.Texture;
  fabricN?: THREE.Texture; fabricR?: THREE.Texture; fabricC?: THREE.Texture; fabricAO?: THREE.Texture;
  metalN?: THREE.Texture; metalR?: THREE.Texture;
}
export interface ProcTextures {
  skinMap: THREE.Texture; skinNormal: THREE.Texture; skinRough: THREE.Texture;
  iris: THREE.Texture; sclera: THREE.Texture; hair: THREE.Texture; hairTile: THREE.Texture; brow: THREE.Texture; hairNormal: THREE.Texture;
  leatherNormal: THREE.Texture;
  faceMap: THREE.Texture; faceNormal: THREE.Texture; faceRough: THREE.Texture;
  handMap: THREE.Texture; handNormal: THREE.Texture; handRough: THREE.Texture;
}

/** Hand atlas tiles (2x2 grid of 256 px): finger tube, back of hand, palm, nail. [column, row] with row 0 at the top. */
export const HAND_TILES: Record<'finger' | 'back' | 'palm' | 'nail', [number, number]> = { finger: [0, 0], back: [1, 0], palm: [0, 1], nail: [1, 1] };
/** Atlas UV for a point in a hand tile: u, v in 0..1, v = 0 at the top of the tile. */
export function handUV(tile: 'finger' | 'back' | 'palm' | 'nail', u: number, v: number): [number, number] {
  const [c, r] = HAND_TILES[tile];
  const cu = Math.max(0, Math.min(1, u)), cv = Math.max(0, Math.min(1, v));
  return [(c + cu) * 0.5, 1 - (r + cv) * 0.5];
}

/** Planar face-atlas mapping shared by the head mesh and the painted face texture (headCore local metres). */
export const FACE_UV = { hw: 0.20, hh: 0.25 };
/** Face landmark constants shared with the head sculpt. */
export const FACE = {
  eyeX: 0.058, eyeY: 0.043, eyeZ: 0.124, eyeR: 0.027,
  lipHalf: 0.045, lipLine: -0.1075
};
/** Eye swatches painted in the unused lower-left corner of the face atlas (UV centres). NPC eye meshes map here. */
export const NPC_EYE_UV = {
  sclera: [0.018, 0.018], irisBrown: [0.048, 0.018], irisBlue: [0.078, 0.018],
  irisGreen: [0.018, 0.048], pupil: [0.048, 0.048], highlight: [0.078, 0.048]
} as const;
/** Radius of each eye swatch in UV units. */
export const NPC_EYE_SWATCH_R = 0.013;
/** All eye swatch centres, for texture loops. */
export const NPC_EYE_SWATCHES: readonly (readonly [number, number])[] = Object.values(NPC_EYE_UV);

let pbr: HeroMaps | null = null;
let proc: ProcTextures | null = null;
type Sink = (m: HeroMaps) => void;
const sinks: Sink[] = [];
let loadStarted = false;

function baseUrl(): string {
  return (import.meta as any).env?.BASE_URL || '/';
}

function prep(t: THREE.Texture, srgb: boolean, repeat = 1): THREE.Texture {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 4;
  t.repeat.set(repeat, repeat);
  return t;
}

/** Subscribe to PBR maps. The callback fires now with what is ready and again as each map arrives. */
export function onHeroMaps(cb: Sink): void {
  if (!pbr) pbr = {};
  sinks.push(cb);
  if (Object.keys(pbr).length) cb(pbr);
  if (!loadStarted) {
    loadStarted = true;
    const loader = new THREE.TextureLoader();
    const files: [keyof HeroMaps, string, boolean, number][] = [
      ['leatherN', 'leather_n.webp', false, 3], ['leatherR', 'leather_r.webp', false, 3],
      ['fabricN', 'fabric_n.webp', false, 4], ['fabricR', 'fabric_r.webp', false, 4],
      ['fabricC', 'fabric_c.webp', true, 4], ['fabricAO', 'fabric_ao.webp', false, 4],
      ['metalN', 'metal_n.webp', false, 2], ['metalR', 'metal_r.webp', false, 2]
    ];
    for (const [key, file, srgb, rep] of files) {
      loader.load(baseUrl() + 'hero/' + file, (t) => {
        pbr![key] = prep(t, srgb, rep);
        for (const s of sinks) s(pbr!);
      }, undefined, () => { /* missing map is fine: material falls back to flat values */ });
    }
  }
}

function hashf(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = (h ^ (h >>> 13)) * 1274126177; h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function vnoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hashf(xi, yi, seed), b = hashf(xi + 1, yi, seed), c = hashf(xi, yi + 1, seed), d = hashf(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x: number, y: number, seed: number, oct = 4): number {
  let s = 0, a = 0.5, n = 0, f = 1;
  for (let o = 0; o < oct; o++) { s += vnoise(x * f, y * f, seed + o * 31) * a; n += a; a *= 0.5; f *= 2; }
  return s / n;
}
function canvas(w: number, h: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return { c, g: c.getContext('2d')! };
}
const wrap = (i: number, n: number): number => ((i % n) + n) % n;
function normalCanvas(height: Float32Array, w: number, h: number, strength: number): HTMLCanvasElement {
  const { c, g } = canvas(w, h);
  const img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (height[y * w + wrap(x + 1, w)] - height[y * w + wrap(x - 1, w)]) * strength;
    const dy = (height[wrap(y + 1, h) * w + x] - height[wrap(y - 1, h) * w + x]) * strength;
    const l = Math.hypot(dx, dy, 1), i = (y * w + x) * 4;
    img.data[i] = (-dx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (-dy / l * 0.5 + 0.5) * 255;
    img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

// Tiled skin for neck and ears. Base tone matches the painted face atlas so the parts read as one skin.
function makeSkin(): { map: THREE.Texture; normal: THREE.Texture; rough: THREE.Texture } {
  const S = 256;
  const { c, g } = canvas(S, S);
  const img = g.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    const blotch = fbm(u * 5, v * 5, 7, 4);
    const fine = fbm(u * 40, v * 40, 13, 2);
    const red = 232 + (blotch - 0.5) * 22 + (fine - 0.5) * 8;
    const grn = 186 + (blotch - 0.5) * 18 + (fine - 0.5) * 8;
    const blu = 160 + (blotch - 0.5) * 14 + (fine - 0.5) * 7;
    const i = (y * S + x) * 4;
    img.data[i] = Math.max(0, Math.min(255, red)); img.data[i + 1] = Math.max(0, Math.min(255, grn)); img.data[i + 2] = Math.max(0, Math.min(255, blu)); img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping;

  const h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    const pores = Math.pow(vnoise(u * 90, v * 90, 5), 3) * 0.7;
    const wrinkles = Math.abs(fbm(u * 14, v * 14, 21, 3) - 0.5) * 0.6;
    h[y * S + x] = fbm(u * 30, v * 30, 3, 2) * 0.4 - pores - wrinkles;
  }
  const normal = new THREE.CanvasTexture(normalCanvas(h, S, S, 3.4));
  normal.wrapS = normal.wrapT = THREE.RepeatWrapping; normal.colorSpace = THREE.NoColorSpace;

  const { c: rc, g: rg } = canvas(128, 128);
  const rimg = rg.createImageData(128, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
    const val = 118 + fbm(x / 128 * 6, y / 128 * 6, 11, 3) * 70 + vnoise(x / 128 * 70, y / 128 * 70, 17) * 20;
    const i = (y * 128 + x) * 4;
    rimg.data[i] = rimg.data[i + 1] = rimg.data[i + 2] = Math.max(0, Math.min(255, val)); rimg.data[i + 3] = 255;
  }
  rg.putImageData(rimg, 0, 0);
  const rough = new THREE.CanvasTexture(rc); rough.wrapS = rough.wrapT = THREE.RepeatWrapping; rough.colorSpace = THREE.NoColorSpace;
  return { map, normal, rough };
}

// ---------------------------------------------------------------- painted face atlas (planar front projection)
const g1 = (v: number, c: number, s: number): number => Math.exp(-((v - c) / s) * ((v - c) / s));
const g2 = (x: number, y: number, cx: number, cy: number, sx: number, sy: number): number => Math.exp(-(((x - cx) / sx) ** 2 + ((y - cy) / sy) ** 2));
const sstep = (a: number, b: number, x: number): number => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/** Upper lip top and lower lip bottom curves in face metres (shared with the sculpt). */
export function lipCurves(x: number): { yl: number; top: number; bot: number } {
  const u = Math.min(1, Math.abs(x) / FACE.lipHalf);
  const yl = FACE.lipLine + 0.0045 * u * u;
  const hU = Math.pow(1 - u * u, 0.7) * (0.011 + 0.004 * Math.exp(-(((u - 0.26) / 0.16) ** 2)));
  const hL = 0.0235 * Math.pow(1 - u * u, 0.62) * (1 - 0.1 * u);
  return { yl, top: yl + hU, bot: yl - hL };
}

function makeFace(): { map: THREE.Texture; normal: THREE.Texture; rough: THREE.Texture } {
  // Higher-resolution atlas pass: 1024 colour (tone, blood flush, creases, brows, lips), 768 height-to-normal (pores and
  // creases measured in world metres: the face is 0.40 m wide, so 420-760 cycles per metre is real pore scale) and a
  // 512 roughness map (shiny T-zone, matte cheeks, glossy lips, matte creases).
  const S = 1024, N = 768, R = 512;
  const { hw, hh } = FACE_UV;
  const eyeX = FACE.eyeX, eyeY = FACE.eyeY;
  const segDist = (px: number, py: number, ax: number, ay: number, bx: number, by: number): number => {
    const vx = bx - ax, vy = by - ay; const t = clamp01(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy));
    return Math.hypot(px - ax - vx * t, py - ay - vy * t);
  };
  // Shared crease shapes (metres): upper lid crease, lower lid line, nasolabial fold, alar crease.
  const lidCreaseY = (x: number, sx: number): number => { const t = Math.min(1, (x - sx * eyeX) / 0.036); return eyeY + 0.0215 - 0.0085 * t * t; };
  const lidLowY = (x: number, sx: number): number => { const t = Math.min(1, (x - sx * eyeX) / 0.036); return eyeY - 0.0225 + 0.0075 * t * t; };
  const nasoDist = (x: number, y: number): number => Math.min(segDist(x, y, 0.027, -0.058, 0.055, -0.106), segDist(x, y, -0.027, -0.058, -0.055, -0.106));
  const alarDist = (x: number, y: number): number => Math.min(segDist(x, y, 0.0250, -0.046, 0.0305, -0.0555), segDist(x, y, -0.0250, -0.046, -0.0305, -0.0555));

  // 1. Base tone: warm northern skin with multi-scale mottling, blood flush, baked cavity shade and crease lines.
  const { c, g } = canvas(S, S);
  const img = g.createImageData(S, S);
  for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
    const x = (px + 0.5) / S * 2 * hw - hw, y = hh - (py + 0.5) / S * 2 * hh;
    const n1 = fbm(x * 16 + 3.1, y * 16 + 7.7, 5, 3) - 0.5;
    const n2 = vnoise(x * 85 + 1.3, y * 85 + 2.9, 9) - 0.5;
    const n3 = fbm(x * 5 + 5, y * 5 + 1, 17, 2) - 0.5;
    const n4 = vnoise(x * 260 + 0.4, y * 260 + 3.3, 21) - 0.5;
    let r = 232 + n1 * 11 + n2 * 4 + n3 * 5 + n4 * 3;
    let gr = 182 + n1 * 9 + n2 * 4 + n3 * 4 + n4 * 3;
    let b = 154 + n1 * 8 + n2 * 4 + n3 * 4 + n4 * 2;
    // Blood flush: cheek apples, nose tip and wings, chin, faint forehead and ears-side warmth.
    const warm = 0.95 * (g1(x, 0.088, 0.038) + g1(x, -0.088, 0.038)) * g1(y, -0.020, 0.032)
      + 0.85 * g1(x, 0, 0.024) * g1(y, -0.040, 0.028) + 0.45 * (g1(x, 0.024, 0.012) + g1(x, -0.024, 0.012)) * g1(y, -0.050, 0.014)
      + 0.40 * g1(x, 0, 0.03) * g1(y, -0.172, 0.022) + 0.22 * g1(x, 0, 0.06) * g1(y, 0.105, 0.03);
    r += warm * 7; gr -= warm * 3; b -= warm * 4;
    // Freckles: sparse small spots over the nose bridge and cheek apples.
    const fr = Math.pow(vnoise(x * 430 + 9.1, y * 430 + 4.4, 31), 7)
      * (g1(x, 0.082, 0.05) * g1(y, -0.022, 0.032) + g1(x, -0.082, 0.05) * g1(y, -0.022, 0.032) + 0.6 * g1(x, 0, 0.028) * g1(y, -0.02, 0.022));
    r -= fr * 14; gr -= fr * 19; b -= fr * 18;
    // Forehead a touch lighter.
    const fore = g1(x, 0, 0.07) * g1(y, 0.125, 0.045);
    r += fore * 6; gr += fore * 5; b += fore * 4;
    // Eye sockets: deeper and cooler toward the lid.
    let sh = g1(x, eyeX, 0.048) * g1(y, eyeY + 0.002, 0.030) + g1(x, -eyeX, 0.048) * g1(y, eyeY + 0.002, 0.030);
    sh = Math.min(1, sh);
    r *= 1 - 0.22 * sh; gr *= 1 - 0.26 * sh; b *= 1 - 0.20 * sh;
    // Shadow under the brow ridge.
    const ub = g1(x, 0.058, 0.055) * g1(y, 0.071, 0.009) + g1(x, -0.058, 0.055) * g1(y, 0.071, 0.009);
    r *= 1 - 0.12 * ub; gr *= 1 - 0.14 * ub; b *= 1 - 0.11 * ub;
    // Lid crease and lower lid line: darker skin folds above and below the eye.
    for (const sx of [-1, 1]) {
      const gx = g2(x, y, sx * eyeX, eyeY, 0.034, 0.020);
      const uc = Math.exp(-(((y - lidCreaseY(x, sx)) / 0.0030) ** 2)) * gx;
      r *= 1 - 0.20 * uc; gr *= 1 - 0.23 * uc; b *= 1 - 0.19 * uc;
      const lc = Math.exp(-(((y - lidLowY(x, sx)) / 0.0034) ** 2)) * gx;
      r *= 1 - 0.11 * lc; gr *= 1 - 0.13 * lc; b *= 1 - 0.11 * lc;
      // Soft bag under the lower lid.
      const bag = g2(x, y, sx * (eyeX - 0.002), eyeY - 0.030, 0.030, 0.008);
      r *= 1 - 0.05 * bag; gr *= 1 - 0.07 * bag; b *= 1 - 0.06 * bag;
      // Lash root line: a dark soft band along the upper lid margin, under the lash cards.
      const lt = Math.min(1, (x - sx * eyeX) / 0.036);
      const rootY = eyeY + 0.0115 - 0.0095 * lt * lt;
      const rt = Math.exp(-(((y - rootY) / 0.0019) ** 2)) * g2(x, y, sx * eyeX, eyeY + 0.005, 0.026, 0.011);
      r *= 1 - 0.38 * rt; gr *= 1 - 0.42 * rt; b *= 1 - 0.38 * rt;
    }
    // Sides of the nose, under the nose, nasolabial folds, under the lip, mouth corners.
    const ns = (g1(x, 0.026, 0.009) + g1(x, -0.026, 0.009)) * g1(y, -0.012, 0.036);
    r *= 1 - 0.11 * ns; gr *= 1 - 0.12 * ns; b *= 1 - 0.09 * ns;
    // Alar crease (groove behind each nose wing) and nostril wing shade.
    const al = Math.exp(-((alarDist(x, y) / 0.0038) ** 2));
    r *= 1 - 0.20 * al; gr *= 1 - 0.22 * al; b *= 1 - 0.18 * al;
    const un = g1(x, 0, 0.03) * g1(y, -0.067, 0.005);
    r *= 1 - 0.22 * un; gr *= 1 - 0.24 * un; b *= 1 - 0.20 * un;
    const fold = Math.exp(-((nasoDist(x, y) / 0.0085) ** 2)) * sstep(-0.07, -0.075, y) * sstep(-0.118, -0.108, y);
    r *= 1 - 0.13 * fold; gr *= 1 - 0.15 * fold; b *= 1 - 0.12 * fold;
    // Philtrum: a shaded groove between two faint ridges.
    const ph = g1(x, 0, 0.0036) * g1(y, -0.090, 0.010);
    r *= 1 - 0.09 * ph; gr *= 1 - 0.10 * ph; b *= 1 - 0.08 * ph;
    const phr = (g1(x, 0.0072, 0.0026) + g1(x, -0.0072, 0.0026)) * g1(y, -0.089, 0.010);
    r += phr * 2; gr += phr * 2; b += phr * 1.5;
    const ul = g1(x, 0, 0.032) * g1(y, -0.152, 0.008);
    r *= 1 - 0.16 * ul; gr *= 1 - 0.18 * ul; b *= 1 - 0.15 * ul;
    const mc = (g1(x, 0.0475, 0.007) + g1(x, -0.0475, 0.007)) * g1(y, -0.106, 0.007);
    r *= 1 - 0.26 * mc; gr *= 1 - 0.30 * mc; b *= 1 - 0.24 * mc;
    // Chin: dimple shade below the lower lip and a small mental highlight.
    const dim = g1(x, 0, 0.008) * g1(y, -0.165, 0.008);
    r *= 1 - 0.10 * dim; gr *= 1 - 0.12 * dim; b *= 1 - 0.10 * dim;
    // Cheek hollow below the cheekbone.
    const ch = (g1(x, 0.086, 0.03) + g1(x, -0.086, 0.03)) * g1(y, -0.052, 0.022);
    r *= 1 - 0.06 * ch; gr *= 1 - 0.07 * ch; b *= 1 - 0.05 * ch;
    const i = (py * S + px) * 4;
    img.data[i] = Math.max(0, Math.min(255, r)); img.data[i + 1] = Math.max(0, Math.min(255, gr)); img.data[i + 2] = Math.max(0, Math.min(255, b)); img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const X = (x: number): number => (0.5 + x / (2 * hw)) * S;
  const Y = (y: number): number => (0.5 - y / (2 * hh)) * S;
  const RX = (r: number): number => r / (2 * hw) * S;
  const RY = (r: number): number => r / (2 * hh) * S;
  const soft = (x: number, y: number, rx: number, ry: number, rgb: string, a: number): void => {
    g.save(); g.translate(X(x), Y(y)); g.scale(RX(rx), RY(ry));
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    gr.addColorStop(0, `rgba(${rgb},${a})`); gr.addColorStop(0.55, `rgba(${rgb},${a * 0.55})`); gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 1, 0, Math.PI * 2); g.fill(); g.restore();
  };
  // 2. Faint stubble (jaw, chin, upper lip) with a soft cool wash and stipple.
  g.save();
  g.beginPath();
  g.rect(0, Y(0.0), S, Y(-0.21) - Y(0.0) + 1);
  g.closePath(); g.clip();
  soft(0, -0.13, 0.09, 0.05, '128,122,126', 0.07);
  soft(0.075, -0.125, 0.05, 0.045, '128,122,126', 0.08);
  soft(-0.075, -0.125, 0.05, 0.045, '128,122,126', 0.08);
  soft(0, -0.089, 0.04, 0.009, '116,110,114', 0.08);
  for (let i = 0; i < 1500; i++) {
    const x = (hashf(i, 1, 41) - 0.5) * 0.22, y = -0.075 - Math.pow(hashf(i, 2, 41), 0.8) * 0.12;
    if (Math.abs(x) > 0.092 - (y + 0.19) * (y + 0.19) * 8) continue;
    const a = 0.03 + hashf(i, 3, 41) * 0.05;
    g.fillStyle = `rgba(92,92,104,${a})`;
    g.beginPath(); g.arc(X(x), Y(y), 0.7 + hashf(i, 4, 41) * 0.9, 0, Math.PI * 2); g.fill();
  }
  g.restore();
  // 3. Lips: soft rose-brown upper lip, fuller lower lip with a light sheen, dark lip line, corner shadows, fine lip creases.
  const pathLip = (upper: boolean): void => {
    g.beginPath();
    const n = 20;
    for (let i = 0; i <= n; i++) { const x = -FACE.lipHalf + (i / n) * 2 * FACE.lipHalf; const p = lipCurves(x); const yy = upper ? p.top : p.yl; if (i === 0) g.moveTo(X(x), Y(yy)); else g.lineTo(X(x), Y(yy)); }
    for (let i = n; i >= 0; i--) { const x = -FACE.lipHalf + (i / n) * 2 * FACE.lipHalf; const p = lipCurves(x); const yy = upper ? p.yl : p.bot; g.lineTo(X(x), Y(yy)); }
    g.closePath();
  };
  g.save();
  g.shadowColor = 'rgba(120,60,60,0.55)'; g.shadowBlur = S * 0.005;
  pathLip(true);
  let lg = g.createLinearGradient(0, Y(-0.089), 0, Y(-0.107));
  lg.addColorStop(0, 'rgba(176,112,106,0.86)'); lg.addColorStop(1, 'rgba(150,86,84,0.94)');
  g.fillStyle = lg; g.fill();
  pathLip(false);
  lg = g.createLinearGradient(0, Y(-0.107), 0, Y(-0.132));
  lg.addColorStop(0, 'rgba(166,98,94,0.94)'); lg.addColorStop(0.55, 'rgba(198,128,120,0.92)'); lg.addColorStop(1, 'rgba(178,110,104,0.86)');
  g.fillStyle = lg; g.fill();
  // Fine vertical lip creases (clipped to the lips).
  g.save();
  pathLip(true); g.clip();
  for (let i = 0; i < 26; i++) {
    const x = -FACE.lipHalf * 0.86 + (i + 0.3 * hashf(i, 7, 5)) / 26 * FACE.lipHalf * 1.72; const p = lipCurves(x);
    g.strokeStyle = `rgba(104,52,54,${0.10 + hashf(i, 8, 5) * 0.10})`; g.lineWidth = Math.max(1, S * 0.0009);
    g.beginPath(); g.moveTo(X(x), Y(p.yl + 0.001)); g.lineTo(X(x + (hashf(i, 9, 5) - 0.5) * 0.003), Y(p.top - 0.0015)); g.stroke();
  }
  g.restore();
  g.save();
  pathLip(false); g.clip();
  for (let i = 0; i < 30; i++) {
    const x = -FACE.lipHalf * 0.90 + (i + 0.3 * hashf(i, 17, 5)) / 30 * FACE.lipHalf * 1.8; const p = lipCurves(x);
    g.strokeStyle = `rgba(110,56,58,${0.10 + hashf(i, 18, 5) * 0.12})`; g.lineWidth = Math.max(1, S * 0.001);
    g.beginPath(); g.moveTo(X(x), Y(p.yl - 0.001)); g.lineTo(X(x + (hashf(i, 19, 5) - 0.5) * 0.004), Y(p.bot + 0.002)); g.stroke();
  }
  g.restore();
  g.restore();
  // Lip line and vermilion border.
  g.save();
  g.strokeStyle = 'rgba(88,40,44,0.8)'; g.lineCap = 'round'; g.lineWidth = Math.max(1.4, S * 0.0026);
  g.shadowColor = 'rgba(70,30,34,0.5)'; g.shadowBlur = S * 0.003;
  g.beginPath();
  for (let i = 0; i <= 20; i++) { const x = -FACE.lipHalf * 0.96 + (i / 20) * 2 * FACE.lipHalf * 0.96; const p = lipCurves(x); if (i === 0) g.moveTo(X(x), Y(p.yl)); else g.lineTo(X(x), Y(p.yl)); }
  g.stroke();
  g.strokeStyle = 'rgba(160,98,92,0.14)'; g.lineWidth = Math.max(1, S * 0.001); g.shadowBlur = 0;
  g.beginPath();
  for (let i = 0; i <= 20; i++) { const x = -FACE.lipHalf * 0.9 + (i / 20) * 2 * FACE.lipHalf * 0.9; const p = lipCurves(x); if (i === 0) g.moveTo(X(x), Y(p.top)); else g.lineTo(X(x), Y(p.top)); }
  g.stroke(); g.restore();
  // Lower lip highlight and corner shadows.
  soft(0.0, -0.121, 0.022, 0.006, '250,200,190', 0.3);
  soft(0.048, -0.105, 0.011, 0.010, '70,34,36', 0.5);
  soft(-0.048, -0.105, 0.011, 0.010, '70,34,36', 0.5);
  // 4. Nostrils and the crease under the nose tip.
  soft(0.0108, -0.0615, 0.0068, 0.0040, '38,20,18', 0.90);
  soft(-0.0108, -0.0615, 0.0068, 0.0040, '38,20,18', 0.90);
  soft(0, -0.0665, 0.006, 0.004, '96,58,48', 0.5);
  // 5. Eyebrows: soft root shadow plus short painted hair strokes along the arch (the cards add the 3D strands).
  for (const sx of [-1, 1]) {
    const P = (u: number): [number, number] => {
      const nx = 0.12 + 0.58 * u, ny = (1 - u) * (1 - u) * 0.31 + 2 * u * (1 - u) * 0.42 + u * u * 0.28;
      const len = Math.hypot(nx, ny, Math.sqrt(Math.max(0.01, 1 - nx * nx - ny * ny)));
      return [sx * (nx / len) * 0.166, (ny / len) * 0.203];
    };
    g.save();
    g.strokeStyle = 'rgba(104,86,78,0.24)'; g.lineCap = 'round'; g.lineWidth = S * 0.011; g.shadowColor = 'rgba(96,82,78,0.3)'; g.shadowBlur = S * 0.005;
    g.beginPath();
    for (let i = 0; i <= 12; i++) { const [xx, yy] = P(i / 12); if (i === 0) g.moveTo(X(xx), Y(yy)); else g.lineTo(X(xx), Y(yy)); }
    g.stroke();
    g.shadowBlur = 0;
    for (let i = 0; i < 110; i++) {
      const u = hashf(i, 3, 61 + sx), h2 = hashf(i, 4, 61 + sx);
      const [ax, ay] = P(u);
      const off = (h2 - 0.5) * 0.012 * (1 - 0.4 * u);
      const bx = ax, by = ay + off;
      const dirx = sx * (0.55 + 0.35 * u), diry = (0.55 - 0.9 * u) * (0.6 + 0.5 * hashf(i, 5, 61 + sx));
      const l = 0.006 + 0.006 * hashf(i, 6, 61);
      g.strokeStyle = `rgba(${74 + h2 * 24 | 0},${62 + h2 * 20 | 0},${56 + h2 * 18 | 0},${0.12 + 0.18 * hashf(i, 7, 61)})`;
      g.lineWidth = Math.max(0.7, S * 0.0005 + S * 0.0005 * h2);
      g.beginPath(); g.moveTo(X(bx), Y(by)); g.lineTo(X(bx + dirx * l), Y(by + diry * l)); g.stroke();
    }
    g.restore();
  }
  // NPC eye swatches in the unused lower-left corner of the atlas (the planar head UVs never sample this corner).
  {
    const SU = (u: number): number => u * S;
    const SV = (v: number): number => (1 - v) * S;
    const R = NPC_EYE_SWATCH_R;
    const disc = (uv: readonly [number, number], r: number, stops: [number, string][]): void => {
      const cx = SU(uv[0]), cy = SV(uv[1]);
      const gr = g.createRadialGradient(cx, cy, 0, cx, cy, r * S);
      for (const [t, col] of stops) gr.addColorStop(t, col);
      g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, r * S, 0, Math.PI * 2); g.fill();
    };
    disc(NPC_EYE_UV.sclera, R, [[0, '#fffbf6'], [0.7, '#f2eae2'], [0.92, '#e2d4ca'], [1, '#c8b4a8']]);
    const iris = (uv: readonly [number, number], outer: string, mid: string, inner: string): void => {
      disc(uv, R, [[0, inner], [0.36, mid], [0.8, mid], [0.94, outer], [1, outer]]);
      const cx = SU(uv[0]), cy = SV(uv[1]);
      for (let i = 0; i < 28; i++) {
        const a = (i / 28) * Math.PI * 2 + hashf(i, 3, 71) * 0.22;
        g.strokeStyle = i % 2 ? 'rgba(255,238,214,0.18)' : 'rgba(18,10,6,0.24)';
        g.lineWidth = Math.max(0.8, S * 0.00065);
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * R * S * 0.42, cy + Math.sin(a) * R * S * 0.42);
        g.lineTo(cx + Math.cos(a) * R * S * 0.93, cy + Math.sin(a) * R * S * 0.93); g.stroke();
      }
    };
    iris(NPC_EYE_UV.irisBrown, '#22140c', '#6a4326', '#8c5e38');
    iris(NPC_EYE_UV.irisBlue, '#1a2630', '#4a6c80', '#7096aa');
    iris(NPC_EYE_UV.irisGreen, '#1e2414', '#5a6a34', '#7e8c4a');
    disc(NPC_EYE_UV.pupil, R, [[0, '#050407'], [0.78, '#07060a'], [1, '#0c0a0e']]);
    disc(NPC_EYE_UV.highlight, R, [[0, '#ffffff'], [0.7, '#ffffff'], [1, '#f4f0ea']]);
  }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;

  // Roughness map: lips glossy, T-zone oily, cheeks and jaw matte, creases and stubble rougher, fine uneven scale noise.
  const { c: rc, g: rg } = canvas(R, R);
  const rimg = rg.createImageData(R, R);
  for (let py = 0; py < R; py++) for (let px = 0; px < R; px++) {
    const x = (px + 0.5) / R * 2 * hw - hw, y = hh - (py + 0.5) / R * 2 * hh;
    let v = 0.56 + (fbm(x * 22, y * 22, 11, 3) - 0.5) * 0.14 + (vnoise(x * 150, y * 150, 13) - 0.5) * 0.10 + (vnoise(x * 380, y * 380, 15) - 0.5) * 0.07;
    v -= 0.11 * g1(x, 0, 0.075) * g1(y, 0.125, 0.045); // forehead T-zone
    v -= 0.09 * g1(x, 0, 0.022) * g1(y, -0.022, 0.050); // nose bridge and tip (softened so the ridge does not glare)
    v -= 0.06 * g1(x, 0, 0.028) * g1(y, -0.170, 0.020); // chin
    v += 0.06 * (g1(x, 0.088, 0.036) * g1(y, -0.020, 0.030) + g1(x, -0.088, 0.036) * g1(y, -0.020, 0.030)); // matte cheeks
    v += 0.09 * (Math.exp(-((nasoDist(x, y) / 0.008) ** 2)) + Math.exp(-((alarDist(x, y) / 0.004) ** 2))); // creases matte
    const lp = lipCurves(x); const inLip = clamp01((y - lp.bot) / 0.003) * clamp01((lp.top - y) / 0.003) * clamp01((FACE.lipHalf - Math.abs(x)) / 0.004);
    v -= 0.24 * inLip;
    v += 0.08 * g1(y, -0.115, 0.06) * (1 - inLip); // stubble is matte
    { const uu = (px + 0.5) / R, vv = 1 - (py + 0.5) / R; for (const c of NPC_EYE_SWATCHES) if (Math.hypot(uu - c[0], vv - c[1]) < NPC_EYE_SWATCH_R + 0.002) { v = 0.22; break; } }
    const q = Math.max(0, Math.min(255, Math.round(Math.max(0.05, Math.min(1, v)) * 255))); const i = (py * R + px) * 4;
    rimg.data[i] = rimg.data[i + 1] = rimg.data[i + 2] = q; rimg.data[i + 3] = 255;
  }
  rg.putImageData(rimg, 0, 0);
  const rough = new THREE.CanvasTexture(rc); rough.colorSpace = THREE.NoColorSpace; rough.wrapS = rough.wrapT = THREE.ClampToEdgeWrapping;

  // Normal map: pore-scale height measured in world metres (420 / 760 / 1300 cycles per metre), lip lines, lid creases,
  // nasolabial and alar grooves, philtrum, faint forehead lines, crow's feet, brow furrow and stubble bumps.
  const hgt = new Float32Array(N * N);
  for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
    const x = (px + 0.5) / N * 2 * hw - hw, y = hh - (py + 0.5) / N * 2 * hh;
    const pores = (vnoise(x * 260 + 0.7, y * 260 + 4.2, 5) - 0.5) * 0.50 + (vnoise(x * 470, y * 470, 6) - 0.5) * 0.34 + (vnoise(x * 760, y * 760, 7) - 0.5) * 0.14;
    const lp = lipCurves(x);
    const inLip = clamp01((y - lp.bot) / 0.0025) * clamp01((lp.top - y) / 0.0025) * clamp01((FACE.lipHalf - Math.abs(x)) / 0.004);
    const lipLines = Math.sin((x * 1250) + vnoise(x * 90, y * 90, 3) * 6) * 0.5;
    const browFurrow = Math.sin(x * 900 + y * 120) * 0.35 * g1(x, 0, 0.022) * g1(y, 0.085, 0.02);
    const crow = Math.sin((Math.abs(x) - 0.10) * 1000 + y * 700) * 0.3 * g1(Math.abs(x), 0.10, 0.014) * g1(y, 0.045, 0.012);
    const foreLines = (Math.exp(-(((y - 0.118) / 0.0035) ** 2)) + 0.7 * Math.exp(-(((y - 0.134) / 0.0035) ** 2))) * g2(x, y, 0, 0.126, 0.052, 0.016) * 0.5
      * Math.sin(x * 160 + y * 40);
    let lid = 0;
    for (const sx of [-1, 1]) {
      const gx = g2(x, y, sx * eyeX, eyeY, 0.034, 0.020);
      lid += -0.85 * Math.exp(-(((y - lidCreaseY(x, sx)) / 0.0026) ** 2)) * gx;
      lid += -0.40 * Math.exp(-(((y - lidLowY(x, sx)) / 0.0030) ** 2)) * gx;
    }
    const naso = -0.75 * Math.exp(-((nasoDist(x, y) / 0.0040) ** 2)) * sstep(-0.062, -0.072, y) * sstep(-0.122, -0.110, y);
    const alar = -0.60 * Math.exp(-((alarDist(x, y) / 0.0026) ** 2));
    const phil = (g1(x, 0.0072, 0.0026) + g1(x, -0.0072, 0.0026) - g1(x, 0, 0.0034)) * g1(y, -0.089, 0.010) * 0.45;
    const dim = -0.35 * g1(x, 0, 0.008) * g1(y, -0.165, 0.008);
    const stubbleB = (vnoise(x * 300, y * 300, 23) - 0.5) * 0.6 * clamp01((-0.05 - y) / 0.03) * (1 - inLip);
    hgt[py * N + px] = pores * (1 - 0.6 * inLip) * 0.26 + lipLines * 0.20 * inLip + browFurrow * 0.6 + crow * 0.6 + foreLines * 0.5
      + lid + naso + alar + phil + dim + stubbleB * 0.55;
    { const uu = (px + 0.5) / N, vv = 1 - (py + 0.5) / N; for (const c of NPC_EYE_SWATCHES) if (Math.hypot(uu - c[0], vv - c[1]) < NPC_EYE_SWATCH_R + 0.0015) { hgt[py * N + px] = 0; break; } }
  }
  const normal = new THREE.CanvasTexture(normalCanvas(hgt, N, N, 1.7));
  normal.colorSpace = THREE.NoColorSpace; normal.wrapS = normal.wrapT = THREE.ClampToEdgeWrapping; normal.anisotropy = 4;
  return { map, normal, rough };
}

// Painted hand atlas: finger tube (joint creases, redness), back of hand (tendons, veins, knuckles), palm (creases,
// heel pads, cup shade) and nail (bed, lunula, free edge). Same skin tone as the face atlas; pore/crease height map.
function makeHand(): { map: THREE.Texture; normal: THREE.Texture; rough: THREE.Texture } {
  const S = 512, T = S / 2;
  const { c, g } = canvas(S, S);
  const img = g.createImageData(S, S);
  const hgt = new Float32Array(S * S);
  const base = (u: number, v: number, seed: number): [number, number, number] => {
    const n1 = fbm(u * 5 + seed, v * 5 + seed * 1.7, 5, 3) - 0.5;
    const n2 = vnoise(u * 70, v * 70, seed + 3) - 0.5;
    const n3 = fbm(u * 2.2 + seed, v * 2.2, 17, 2) - 0.5;
    return [201 + n1 * 16 + n2 * 4 + n3 * 10, 147 + n1 * 13 + n2 * 4 + n3 * 8, 118 + n1 * 11 + n2 * 3 + n3 * 7];
  };
  const segD = (px: number, py: number, ax: number, ay: number, bx: number, by: number): number => {
    const vx = bx - ax, vy = by - ay; const t = clamp01(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1));
    return Math.hypot(px - ax - vx * t, py - ay - vy * t);
  };
  // Polyline helpers for palm creases.
  const heart = (t: number): [number, number] => [0.14 + 0.74 * t, 0.34 + 0.05 * Math.sin(t * 3.1 + 0.4) - 0.10 * t];
  const head = (t: number): [number, number] => [0.20 + 0.62 * t, 0.56 - 0.10 * Math.sin(t * 2.3) - 0.05 * t];
  const life = (t: number): [number, number] => [0.26 + 0.24 * t - 0.06 * Math.sin(t * 2.6), 0.20 + 0.66 * t];
  const nearLine = (u: number, v: number, f: (t: number) => [number, number]): number => {
    let d = 9;
    for (let i = 0; i < 10; i++) { const a = f(i / 10), b = f((i + 1) / 10); d = Math.min(d, segD(u, v, a[0], a[1], b[0], b[1])); }
    return d;
  };
  for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
    const tx = px >= T ? 1 : 0, ty = py >= T ? 1 : 0;
    const u = (px - tx * T + 0.5) / T, v = (py - ty * T + 0.5) / T;
    let r = 0, gr = 0, b = 0, h = 0;
    const edge = Math.min(1, Math.min(u, 1 - u) * 9, Math.min(v, 1 - v) * 9); // tiles blend to plain tone at the borders
    const pores = (vnoise(u * 150, v * 150, 7) - 0.5) * 0.5;
    if (tx === 0 && ty === 0) {
      // Finger tube: joint crease rings at both ends, knuckle redness, fine skin ridges.
      [r, gr, b] = base(u, v, 3);
      const joint = Math.exp(-(((v - 0.01) / 0.14) ** 2)) + Math.exp(-(((v - 0.99) / 0.14) ** 2));
      r += joint * 8; gr -= joint * 4; b -= joint * 4;
      let cr = 0;
      for (const [ln, k] of [[0.135, 0.9], [0.865, 0.9]] as [number, number][]) {
        const wob = 0.014 * Math.sin(u * 7 + ln * 50) + 0.006 * Math.sin(u * 17 + ln * 90);
        cr += Math.exp(-(((v - ln - wob) / 0.014) ** 2)) * k;
      }
      const wr = 0.5 + 0.5 * Math.sin(u * 60 + fbm(u * 8, v * 8, 31, 2) * 9) * 0.35;
      const side = 0.75 + 0.25 * Math.cos((u - 0.5) * Math.PI * 2); // stronger on the dorsal and palmar faces
      cr *= side;
      const flank = 0.5 - 0.5 * Math.cos(u * Math.PI * 4); // darker sides of the finger
      r *= (1 - 0.038 * cr) * (1 - 0.09 * flank); gr *= (1 - 0.048 * cr) * (1 - 0.10 * flank); b *= (1 - 0.038 * cr) * (1 - 0.08 * flank);
      r += (wr - 0.5) * 4; gr += (wr - 0.5) * 3;
      r += pores * 14; gr += pores * 12; b += pores * 10;
      h = -cr * 0.28 + (wr - 0.5) * 0.12 + pores * 0.6;
    } else if (tx === 1 && ty === 0) {
      // Back of hand: tendon ridges, faint veins, knuckles at the far end, wrist creases at the near end.
      [r, gr, b] = base(u, v, 11);
      const tend = [0.29, 0.43, 0.57, 0.71];
      let tr = 0;
      for (const tu of tend) { const tc = tu + 0.012 * Math.sin(v * 4 + tu * 20); tr += Math.exp(-(((u - tc) / 0.032) ** 2)); }
      r += tr * 6; gr += tr * 5; b += tr * 4;
      const kz = sstep(0.78, 0.97, v);
      let kn = 0; let kr = 0;
      for (const tu of tend) { kr += Math.exp(-(((u - tu) / 0.055) ** 2)) * kz; }
      kn = Math.min(1, kr);
      r += kn * 20; gr -= kn * 9; b -= kn * 7;
      // Veins: two soft blue-green branches.
      let vn = 0;
      vn += Math.max(0, 1 - Math.abs(v - (0.30 + 0.10 * Math.sin(u * 7.5 + 0.8))) / 0.016) * sstep(0.10, 0.24, u) * (1 - sstep(0.62, 0.86, u));
      vn += Math.max(0, 1 - Math.abs(v - (0.52 + 0.09 * Math.sin(u * 9 + 2.0))) / 0.014) * sstep(0.34, 0.46, u) * (1 - sstep(0.80, 0.94, u));
      vn += Math.max(0, 1 - Math.abs(u - (0.36 + 0.05 * Math.sin(v * 9))) / 0.015) * sstep(0.36, 0.46, v) * (1 - sstep(0.66, 0.78, v));
      vn = Math.min(1, vn);
      r -= vn * 8; gr += vn * 2; b += vn * 9;
      // Wrist creases.
      let wc = Math.exp(-(((v - 0.075 - 0.02 * Math.sin(u * 7)) / 0.012) ** 2)) + 0.8 * Math.exp(-(((v - 0.035 - 0.015 * Math.sin(u * 6 + 1)) / 0.011) ** 2));
      wc *= sstep(0.30, 0.42, u) * (1 - sstep(0.60, 0.72, u));
      r *= 1 - 0.24 * wc; gr *= 1 - 0.27 * wc; b *= 1 - 0.23 * wc;
      r += pores * 14; gr += pores * 12; b += pores * 10;
      h = tr * 0.55 + vn * 0.35 - wc * 0.9 + pores * 0.55 + kn * 0.25;
    } else if (tx === 0 && ty === 1) {
      // Palm: main creases, heel pads, cup shadow.
      [r, gr, b] = base(u, v, 23);
      r += 6; gr += 5; b += 4;
      const d1 = nearLine(u, v, heart), d2 = nearLine(u, v, head), d3 = nearLine(u, v, life);
      let cr = Math.exp(-((d1 / 0.016) ** 2)) * 0.9 + Math.exp(-((d2 / 0.015) ** 2)) * 0.85 + Math.exp(-((d3 / 0.017) ** 2)) * 1.0;
      cr *= edge;
      r *= 1 - 0.27 * cr; gr *= 1 - 0.31 * cr; b *= 1 - 0.27 * cr;
      const cup = Math.exp(-(((u - 0.5) / 0.24) ** 2) - (((v - 0.46) / 0.24) ** 2));
      r *= 1 - 0.07 * cup; gr *= 1 - 0.09 * cup; b *= 1 - 0.07 * cup;
      const th = Math.exp(-(((u - 0.24) / 0.15) ** 2) - (((v - 0.66) / 0.20) ** 2)) + 0.8 * Math.exp(-(((u - 0.77) / 0.12) ** 2) - (((v - 0.66) / 0.22) ** 2));
      r += th * 7; gr += th * 5; b += th * 4;
      r += pores * 14; gr += pores * 12; b += pores * 10;
      h = -cr * 1.4 - cup * 0.5 + th * 0.3 + pores * 0.5;
    } else {
      // Nail: bed, lunula at the root (top), pale free edge at the tip (bottom), cuticle and side folds.
      const fold = Math.min(1, Math.min(u, 1 - u) / 0.075);
      const tip = sstep(0.84, 0.95, v), root = 1 - sstep(0.02, 0.07, v);
      r = 214 + (u - 0.5) * 8; gr = 160 + (u - 0.5) * 6; b = 142 + (u - 0.5) * 6;
      const lun = Math.exp(-(((v - 0.13) / 0.07) ** 2)) * Math.exp(-(((u - 0.5) / 0.28) ** 2));
      r += lun * 5; gr += lun * 8; b += lun * 6;
      r += tip * 4; gr += tip * 12; b += tip * 10;
      const ridge = 0.5 + 0.5 * Math.sin(u * 34 + v * 3);
      r += (ridge - 0.5) * 6; gr += (ridge - 0.5) * 5; b += (ridge - 0.5) * 5;
      r = 201 + (r - 201) * fold; gr = 147 + (gr - 147) * fold; b = 118 + (b - 118) * fold;
      r *= 1 - 0.13 * root; gr *= 1 - 0.16 * root; b *= 1 - 0.13 * root;
      const plate = sstep(0.0, 0.08, fold) * (1 - tip * 0.6) * sstep(0.0, 0.04, 1 - v);
      h = plate * 1.6 + lun * 0.2 + ridge * 0.12 + tip * 0.35;
    }
    // Fade tile details out at the tile borders so seams between tiles stay plain skin tone.
    const [br, bg, bb] = base(u, v, tx * 3 + ty * 5 + 1);
    r = br + (r - br) * Math.max(edge, 0); gr = bg + (gr - bg) * Math.max(edge, 0); b = bb + (b - bb) * Math.max(edge, 0);
    const i = (py * S + px) * 4;
    img.data[i] = Math.max(0, Math.min(255, r)); img.data[i + 1] = Math.max(0, Math.min(255, gr)); img.data[i + 2] = Math.max(0, Math.min(255, b)); img.data[i + 3] = 255;
    hgt[py * S + px] = h;
  }
  g.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  const normal = new THREE.CanvasTexture(normalCanvas(hgt, S, S, 1.25));
  normal.colorSpace = THREE.NoColorSpace; normal.wrapS = normal.wrapT = THREE.ClampToEdgeWrapping; normal.anisotropy = 4;
  // Roughness: creases matte, tendons and knuckles a little smoother, nails glossy.
  const R = 256, RT = 128;
  const { c: rc, g: rg } = canvas(R, R);
  const rimg = rg.createImageData(R, R);
  for (let py = 0; py < R; py++) for (let px = 0; px < R; px++) {
    const tx = px >= RT ? 1 : 0, ty = py >= RT ? 1 : 0;
    const u = (px - tx * RT + 0.5) / RT, v = (py - ty * RT + 0.5) / RT;
    let val = 0.58 + (fbm(u * 9, v * 9, 3, 2) - 0.5) * 0.12;
    if (tx === 0 && ty === 0) {
      const joint = Math.exp(-(((v - 0.02) / 0.16) ** 2)) + Math.exp(-(((v - 0.98) / 0.16) ** 2));
      val -= joint * 0.10; val += 0.08 * (Math.exp(-(((v - 0.13) / 0.04) ** 2)) + Math.exp(-(((v - 0.86) / 0.04) ** 2)));
    } else if (tx === 1 && ty === 0) {
      val -= 0.10 * sstep(0.78, 0.97, v); val -= 0.06 * sstep(0.2, 0.6, v) * (1 - sstep(0.6, 0.8, v));
    } else if (tx === 0 && ty === 1) {
      const cr = Math.exp(-((nearLine(u, v, heart) / 0.03) ** 2)) + Math.exp(-((nearLine(u, v, life) / 0.03) ** 2));
      val += 0.10 * Math.min(1, cr);
    } else {
      val = 0.24 + 0.08 * sstep(0.80, 0.96, v) + 0.10 * (1 - sstep(0.03, 0.09, v));
    }
    const q = Math.max(0, Math.min(255, Math.round(val * 255))); const i = (py * R + px) * 4;
    rimg.data[i] = rimg.data[i + 1] = rimg.data[i + 2] = q; rimg.data[i + 3] = 255;
  }
  rg.putImageData(rimg, 0, 0);
  const rough = new THREE.CanvasTexture(rc); rough.colorSpace = THREE.NoColorSpace; rough.wrapS = rough.wrapT = THREE.ClampToEdgeWrapping;
  return { map, normal, rough };
}

// Iris map (256 px, circular in a square): fibres radiating from the pupil outward, a darker collarette ring around the
// pupil, a soft ragged limbal ring at the edge and a cool blue-grey palette. No pupil in the map (the shader draws it).
function makeIris(): THREE.Texture {
  const S = 256; const { c, g } = canvas(S, S);
  g.clearRect(0, 0, S, S);
  const cx = S / 2, cy = S / 2, R = S / 2;
  let gr = g.createRadialGradient(cx, cy, 0, cx, cy, R);
  gr.addColorStop(0, 'rgba(26,38,54,1)'); gr.addColorStop(0.36, 'rgba(64,92,114,1)');
  gr.addColorStop(0.55, 'rgba(86,118,140,1)'); gr.addColorStop(0.86, 'rgba(52,76,98,1)'); gr.addColorStop(1, 'rgba(16,24,34,1)');
  g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill();
  // Radial fibres: many thin light and dark strokes that start at the collarette and reach the limbus, with slight curl.
  for (let i = 0; i < 420; i++) {
    const a = hashf(i, 3, 9) * Math.PI * 2;
    const r0 = R * (0.30 + hashf(i, 1, 5) * 0.10), r1 = R * (0.80 + hashf(i, 2, 5) * 0.19);
    const bend = (hashf(i, 8, 5) - 0.5) * 0.22;
    const lite = hashf(i, 4, 5) > 0.42;
    g.strokeStyle = lite ? `rgba(${150 + (hashf(i, 9, 5) * 50 | 0)},${188 + (hashf(i, 10, 5) * 40 | 0)},${218 + (hashf(i, 11, 5) * 30 | 0)},${0.16 + hashf(i, 5, 5) * 0.36})` : `rgba(24,36,52,${0.18 + hashf(i, 6, 7) * 0.30})`;
    g.lineWidth = 0.7 + hashf(i, 7, 5) * 1.1;
    g.beginPath();
    for (let k = 0; k <= 6; k++) {
      const t = k / 6, r = r0 + (r1 - r0) * t, ang = a + bend * t * t + Math.sin(t * 4 + i) * 0.012;
      const px = cx + Math.cos(ang) * r, py = cy + Math.sin(ang) * r;
      if (k === 0) g.moveTo(px, py); else g.lineTo(px, py);
    }
    g.stroke();
  }
  // Collarette: a darker, slightly scalloped ring around the pupil with a faint cool inner edge.
  g.save();
  g.strokeStyle = 'rgba(20,30,44,0.55)'; g.lineWidth = R * 0.085;
  g.beginPath();
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * Math.PI * 2, r = R * (0.37 + 0.025 * Math.sin(a * 9) + 0.015 * Math.sin(a * 17 + 1));
    const px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r;
    if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
  }
  g.closePath(); g.stroke();
  g.strokeStyle = 'rgba(140,170,190,0.30)'; g.lineWidth = R * 0.022;
  g.beginPath();
  for (let i = 0; i <= 40; i++) {
    const a = (i / 40) * Math.PI * 2, r = R * (0.30 + 0.02 * Math.sin(a * 7 + 0.6));
    const px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r;
    if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
  }
  g.closePath(); g.stroke();
  g.restore();
  // Ragged limbal ring: a dark band whose inner edge wanders in and out (crypts and furrows at the iris rim).
  g.save();
  for (let i = 0; i < 160; i++) {
    const a = (i / 160) * Math.PI * 2;
    const inner = R * (0.80 + 0.05 * Math.sin(a * 13 + 0.4) + 0.03 * Math.sin(a * 29) + 0.02 * (hashf(i, 2, 13) - 0.5));
    g.strokeStyle = `rgba(10,16,26,${0.55 + 0.3 * hashf(i, 1, 13)})`;
    g.lineWidth = R * 0.05 + 2;
    g.beginPath(); g.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner); g.lineTo(cx + Math.cos(a) * R * 1.02, cy + Math.sin(a) * R * 1.02); g.stroke();
  }
  g.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// Sclera map (256 px, equirectangular on the eyeball sphere; the front pole sits at u = 0.25, v = 0.5). Warm off-white
// with fine branching veins that start at the corners and fade before the iris, a soft grey shadow under the upper lid
// and a warm tint toward the inner corner.
function makeSclera(): THREE.Texture {
  // Warm off-white sclera with faint branching veins that start in the corners (away from the iris) and a very soft
  // mottling. The lid and corner shading is done in the eye shader with world-space directions, so this map can be
  // seen from any eye orientation without a hard band.
  const S = 256; const { c, g } = canvas(S, S);
  const img = g.createImageData(S, S);
  for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
    const u = (px + 0.5) / S, v = (py + 0.5) / S;
    let r = 234, gr = 228, b = 215;
    const n = vnoise(u * 26, v * 26, 61) - 0.5, n2 = vnoise(u * 70, v * 70, 67) - 0.5;
    r += n * 7 + n2 * 3; gr += n * 6 + n2 * 3; b += n * 5 + n2 * 2;
    // A barely there warm-grey shade toward the far sides of the map (back of the eyeball).
    const side = 1 - Math.min(1, Math.abs(Math.sin(u * Math.PI * 4)) * 1.6);
    r -= side * 10; gr -= side * 11; b -= side * 9;
    const i = (py * S + px) * 4;
    img.data[i] = Math.max(0, Math.min(255, r)); img.data[i + 1] = Math.max(0, Math.min(255, gr)); img.data[i + 2] = Math.max(0, Math.min(255, b)); img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  // Veins: faint, soft pinkish-red threads branching from the corners toward the iris; they die out before the limbus.
  const vein = (u0: number, v0: number, du: number, dv: number, len: number, w: number, seed: number, depth: number): void => {
    let u = u0, v = v0, ang = Math.atan2(dv, du);
    g.strokeStyle = `rgba(172,92,84,${0.13 + 0.07 * hashf(seed, 1, 7)})`;
    g.lineWidth = w; g.lineCap = 'round';
    g.beginPath(); g.moveTo(u * S, v * S);
    for (let k = 0; k < 12; k++) {
      ang += (hashf(seed + k, 2, 7) - 0.5) * 0.55;
      u += Math.cos(ang) * len / 12; v += Math.sin(ang) * len / 12;
      g.lineTo(u * S, v * S);
      if (depth < 2 && k === 4 + (seed % 3)) vein(u, v, Math.cos(ang + 0.6), Math.sin(ang + 0.6), len * 0.5, w * 0.6, seed + 31, depth + 1);
    }
    g.stroke();
  };
  for (let i = 0; i < 6; i++) {
    const s1 = hashf(i, 3, 17);
    vein(0.105 + 0.03 * s1, 0.16 + 0.70 * hashf(i, 4, 17), 1, (hashf(i, 5, 17) - 0.5) * 1.4, 0.07 + 0.04 * hashf(i, 6, 17), 0.9 + hashf(i, 7, 17) * 0.6, 100 + i * 7, 0);
    vein(0.395 - 0.03 * s1, 0.16 + 0.70 * hashf(i, 9, 17), -1, (hashf(i, 10, 17) - 0.5) * 1.4, 0.065 + 0.04 * hashf(i, 11, 17), 0.9 + hashf(i, 12, 17) * 0.6, 200 + i * 7, 0);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// Hair strand card: thin silver strands, dark cool roots to pale tips, each strand its own length (ragged tips),
// gaps between strands and slight per-strand tone variation. Also returns a strand normal map.
function makeHairCard(w: number, h: number, seed: number): { map: THREE.Texture; normal: THREE.Texture } {
  const strands = 62;
  const { c, g } = canvas(w, h);
  const { c: hc, g: hg } = canvas(w, h);
  g.clearRect(0, 0, w, h); hg.fillStyle = '#000'; hg.fillRect(0, 0, w, h);
  const N = 14;
  for (let i = 0; i < strands; i++) {
    if (hashf(i, 6, seed) < 0.06) continue; // a few gaps between strands
    const x0 = ((i + 0.5) / strands + (hashf(i, 11, seed) - 0.5) * (1 / strands) * 0.95) * w;
    const edge = Math.min(1, Math.min(x0, w - x0) / (w * 0.07));
    const drift = (hashf(i, 2, seed) - 0.5) * w * 0.10;
    const wig = (hashf(i, 8, seed) - 0.5) * w * 0.042;
    const wRoot = (2.5 + Math.pow(hashf(i, 3, seed), 1.4) * 3.4) * (w / 256);
    const wTip = wRoot * (0.30 + hashf(i, 12, seed) * 0.32);
    const tone = hashf(i, 4, seed);
    const dark = tone < 0.34;
    const cRoot = dark ? [116, 128, 152] : [148, 160, 182];
    const cMid = dark ? [192, 202, 220] : [224, 231, 242];
    const cTip = dark ? [236, 241, 250] : [251, 253, 255];
    const al = edge * (0.86 + hashf(i, 5, seed) * 0.14);
    const lenF = 0.70 + hashf(i, 13, seed) * 0.30;
    const L: number[] = [], Rr: number[] = [];
    for (let k = 0; k <= N; k++) {
      const t = k / N;
      const x = x0 + drift * t * t + Math.sin(t * 3.4 + i * 1.7) * wig * t;
      const wd = (wRoot + (wTip - wRoot) * Math.pow(t, 0.85)) * 0.5 * (0.45 + 0.55 * Math.min(1, t * 6));
      L.push(x - wd); Rr.push(x + wd);
    }
    const ribbon = (ctx: CanvasRenderingContext2D): void => {
      ctx.beginPath();
      for (let k = 0; k <= N; k++) { const yy = (k / N) * lenF * h; if (k === 0) ctx.moveTo(L[k], yy); else ctx.lineTo(L[k], yy); }
      for (let k = N; k >= 0; k--) { const yy = (k / N) * lenF * h; ctx.lineTo(Rr[k], yy); }
      ctx.closePath();
    };
    const gr = g.createLinearGradient(0, 0, 0, lenF * h);
    gr.addColorStop(0, `rgba(${cRoot[0]},${cRoot[1]},${cRoot[2]},${al * 0.6})`);
    gr.addColorStop(0.11, `rgba(${cRoot[0]},${cRoot[1]},${cRoot[2]},${al})`);
    gr.addColorStop(0.44, `rgba(${cMid[0]},${cMid[1]},${cMid[2]},${al})`);
    gr.addColorStop(0.82, `rgba(${cTip[0]},${cTip[1]},${cTip[2]},${al * 0.94})`);
    gr.addColorStop(1, `rgba(${cTip[0]},${cTip[1]},${cTip[2]},${al * 0.45})`);
    ribbon(g); g.fillStyle = gr; g.fill();
    ribbon(hg); hg.fillStyle = 'rgba(255,255,255,0.9)'; hg.fill();
    g.strokeStyle = 'rgba(40,48,66,0.35)'; g.lineWidth = 0.8; g.stroke();
  }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  map.wrapS = THREE.ClampToEdgeWrapping; map.wrapT = THREE.ClampToEdgeWrapping;
  map.minFilter = THREE.LinearMipmapLinearFilter; map.generateMipmaps = true;
  const d = hg.getImageData(0, 0, w, h).data; const hgt = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) hgt[i] = d[i * 4] / 255;
  const normal = new THREE.CanvasTexture(normalCanvas(hgt, w, h, 2.6));
  normal.colorSpace = THREE.NoColorSpace; normal.wrapS = THREE.ClampToEdgeWrapping; normal.wrapT = THREE.ClampToEdgeWrapping;
  return { map, normal };
}

// Brow and lash card (256 x 64): the left 75% holds horizontal brow hairs; the right 25% holds one vertical lash: dark
// at the root, tapering to a fine curved tip. Brow cards map into the left three quarters; lash cards into the right quarter.
function makeBrowCard(): THREE.Texture {
  const w = 256, h = 64, bw = 192, lx0 = 192;
  const { c, g } = canvas(w, h);
  g.fillStyle = 'rgba(56,46,42,1)'; g.fillRect(0, 0, 7, 7);
  // Lash strand: root at the bottom (v = 0), tip at the top (v = 1), tapering, slight curve.
  {
    const cx = lx0 + 32, baseY = h - 2, tipY = 3, cxTip = cx + 2.0;
    const lash = (t: number): [number, number, number] => {
      const x = cx + (cxTip - cx) * t + Math.sin(t * 2.4) * 1.6 * t, y = baseY + (tipY - baseY) * t;
      return [x, y, 2.9 * Math.pow(1 - t, 1.15) + 0.25];
    };
    g.beginPath();
    for (let k = 0; k <= 10; k++) { const [x, y, wd] = lash(k / 10); if (k === 0) g.moveTo(x - wd, y); else g.lineTo(x - wd, y); }
    for (let k = 10; k >= 0; k--) { const [x, y, wd] = lash(k / 10); g.lineTo(x + wd, y); }
    g.closePath();
    const lg = g.createLinearGradient(0, baseY, 0, tipY);
    lg.addColorStop(0, 'rgba(22,18,17,0.98)'); lg.addColorStop(0.55, 'rgba(38,30,27,0.92)'); lg.addColorStop(1, 'rgba(58,46,40,0.55)');
    g.fillStyle = lg; g.fill();
  }
  const strands = 30, N = 8;
  for (let i = 0; i < strands; i++) {
    const y0 = ((i + 0.5) / strands + (hashf(i, 3, 9) - 0.5) * 0.05) * h;
    const edge = Math.min(1, Math.min(y0, h - y0) / (h * 0.14));
    const drift = (hashf(i, 4, 9) - 0.5) * h * 0.42;
    const wig = (hashf(i, 5, 9) - 0.5) * h * 0.1;
    const wRoot = 0.85 + hashf(i, 6, 9) * 0.85, wTip = wRoot * 0.35;
    const dark = hashf(i, 7, 9) < 0.45;
    const c0 = dark ? [104, 92, 86] : [128, 114, 106], c1 = dark ? [140, 126, 116] : [162, 146, 134];
    const al = edge * (0.48 + hashf(i, 8, 9) * 0.26);
    const L: number[] = [], R: number[] = [];
    for (let k = 0; k <= N; k++) {
      const t = k / N;
      const y = y0 + drift * t * t + Math.sin(t * 2.6 + i) * wig * t;
      const wd = (wRoot + (wTip - wRoot) * t) * 0.5 * (0.6 + 0.4 * Math.min(1, t * 8));
      L.push(y - wd); R.push(y + wd);
    }
    g.beginPath();
    for (let k = 0; k <= N; k++) { const xx = (k / N) * bw; if (k === 0) g.moveTo(xx, L[k]); else g.lineTo(xx, L[k]); }
    for (let k = N; k >= 0; k--) { const xx = (k / N) * bw; g.lineTo(xx, R[k]); }
    g.closePath();
    const gr = g.createLinearGradient(0, 0, bw, 0);
    gr.addColorStop(0, `rgba(${c0[0]},${c0[1]},${c0[2]},${al})`);
    gr.addColorStop(0.55, `rgba(${c0[0]},${c0[1]},${c0[2]},${al * 0.9})`);
    gr.addColorStop(1, `rgba(${c1[0]},${c1[1]},${c1[2]},${al * 0.15})`);
    g.fillStyle = gr; g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// Opaque combed-strand colour map for the scalp under-layer (no alpha, tiles around the skull).
function makeHairTile(): THREE.Texture {
  const S = 128; const { c, g } = canvas(S, S);
  g.fillStyle = '#3d4558'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 90; i++) {
    const x0 = (i + 0.5) / 90 * S + (hashf(i, 1, 55) - 0.5) * 1.4;
    const wig = (hashf(i, 2, 55) - 0.5) * S * 0.1;
    const tone = hashf(i, 3, 55);
    g.strokeStyle = tone > 0.55 ? `rgba(150,160,180,${0.3 + (tone - 0.55) * 1.2})` : `rgba(52,60,78,${0.25 + (0.55 - tone) * 1.1})`;
    g.lineWidth = 0.6 + hashf(i, 4, 55) * 1.5;
    g.beginPath(); g.moveTo(x0, -2); g.bezierCurveTo(x0 + wig, S * 0.35, x0 + wig * 1.3, S * 0.7, x0 + wig * 0.6, S + 2); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(4, 2); t.anisotropy = 4;
  return t;
}

function makeHairNormal(): THREE.Texture {
  const S = 128; const { c, g } = canvas(S, S);
  g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 70; i++) {
    const x0 = (i + 0.5) / 70 * S + (hashf(i, 1, 77) - 0.5) * 1.6;
    const wig = (hashf(i, 2, 77) - 0.5) * S * 0.12;
    g.strokeStyle = `rgba(255,255,255,${0.35 + hashf(i, 3, 77) * 0.65})`;
    g.lineWidth = 0.7 + hashf(i, 4, 77) * 1.6;
    g.beginPath(); g.moveTo(x0, -2); g.bezierCurveTo(x0 + wig, S * 0.35, x0 + wig * 1.3, S * 0.7, x0 + wig * 0.6, S + 2); g.stroke();
  }
  const d = g.getImageData(0, 0, S, S).data; const hgt = new Float32Array(S * S);
  for (let i = 0; i < S * S; i++) hgt[i] = d[i * 4] / 255;
  const t = new THREE.CanvasTexture(normalCanvas(hgt, S, S, 3.2));
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.repeat.set(2, 2);
  return t;
}

function makeLeatherNormal(): THREE.Texture {
  const S = 128; const hgt = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    const cell = vnoise(u * 28, v * 28, 41);
    hgt[y * S + x] = -Math.pow(Math.abs(cell - 0.5) * 2, 0.7) * 0.8 + fbm(u * 8, v * 8, 43, 2) * 0.3;
  }
  const t = new THREE.CanvasTexture(normalCanvas(hgt, S, S, 3));
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.repeat.set(5, 5);
  return t;
}

export function getProcTextures(): ProcTextures {
  if (proc) return proc;
  const skin = makeSkin();
  const face = makeFace();
  const hand = makeHand();
  const card = makeHairCard(256, 512, 5);
  proc = {
    skinMap: skin.map, skinNormal: skin.normal, skinRough: skin.rough,
    faceMap: face.map, faceNormal: face.normal, faceRough: face.rough,
    handMap: hand.map, handNormal: hand.normal, handRough: hand.rough,
    iris: makeIris(),
    hair: card.map, hairNormal: card.normal, sclera: makeSclera(),
    brow: makeBrowCard(),
    hairTile: makeHairTile(),
    leatherNormal: makeLeatherNormal()
  };
  return proc;
}
