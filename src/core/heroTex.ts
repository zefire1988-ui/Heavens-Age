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
  iris: THREE.Texture; hair: THREE.Texture; hairTile: THREE.Texture; brow: THREE.Texture; hairNormal: THREE.Texture;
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
  eyeX: 0.066, eyeY: 0.044, eyeZ: 0.127, eyeR: 0.029,
  lipHalf: 0.045, lipLine: -0.1075
};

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
  const S = 768, N = 512, R = 256;
  const { hw, hh } = FACE_UV;
  const eyeX = FACE.eyeX, eyeY = FACE.eyeY;
  const segDist = (px: number, py: number, ax: number, ay: number, bx: number, by: number): number => {
    const vx = bx - ax, vy = by - ay; const t = clamp01(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy));
    return Math.hypot(px - ax - vx * t, py - ay - vy * t);
  };
  // 1. Base tone: warm northern skin with soft blotches, blush, socket and fold shading baked per pixel.
  const { c, g } = canvas(S, S);
  const img = g.createImageData(S, S);
  for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
    const x = (px + 0.5) / S * 2 * hw - hw, y = hh - (py + 0.5) / S * 2 * hh;
    const n1 = fbm(x * 16 + 3.1, y * 16 + 7.7, 5, 3) - 0.5;
    const n2 = vnoise(x * 85 + 1.3, y * 85 + 2.9, 9) - 0.5;
    const n3 = fbm(x * 5 + 5, y * 5 + 1, 17, 2) - 0.5;
    let r = 231 + n1 * 12 + n2 * 3 + n3 * 7;
    let gr = 184 + n1 * 10 + n2 * 3 + n3 * 6;
    let b = 157 + n1 * 9 + n2 * 3 + n3 * 5;
    // Blush: cheeks, nose, chin.
    const warm = 0.55 * (g1(x, 0.085, 0.040) + g1(x, -0.085, 0.040)) * g1(y, -0.018, 0.034)
      + 0.9 * g1(x, 0, 0.022) * g1(y, -0.038, 0.026) + 0.45 * g1(x, 0, 0.03) * g1(y, -0.172, 0.022);
    r += warm * 16; gr -= warm * 7; b -= warm * 7;
    // Forehead a touch lighter.
    const fore = g1(x, 0, 0.07) * g1(y, 0.125, 0.045);
    r += fore * 6; gr += fore * 5; b += fore * 4;
    // Eye sockets: deeper and cooler toward the lid, with a soft crease above.
    let sh = g1(x, eyeX, 0.048) * g1(y, eyeY + 0.002, 0.030) + g1(x, -eyeX, 0.048) * g1(y, eyeY + 0.002, 0.030);
    sh = Math.min(1, sh);
    r *= 1 - 0.22 * sh; gr *= 1 - 0.26 * sh; b *= 1 - 0.20 * sh;
    // Shadow under the brow ridge.
    const ub = g1(x, 0.058, 0.055) * g1(y, 0.071, 0.009) + g1(x, -0.058, 0.055) * g1(y, 0.071, 0.009);
    r *= 1 - 0.12 * ub; gr *= 1 - 0.14 * ub; b *= 1 - 0.11 * ub;
    // Sides of the nose, under the nose, nasolabial folds, under the lip, mouth corners.
    const ns = (g1(x, 0.026, 0.009) + g1(x, -0.026, 0.009)) * g1(y, -0.012, 0.036);
    r *= 1 - 0.11 * ns; gr *= 1 - 0.12 * ns; b *= 1 - 0.09 * ns;
    const un = g1(x, 0, 0.03) * g1(y, -0.067, 0.005);
    r *= 1 - 0.22 * un; gr *= 1 - 0.24 * un; b *= 1 - 0.20 * un;
    const nl = (ax: number) => g1(segDist(x, y, ax * 0.030, -0.056, ax * 0.055, -0.106), 0, 0.0085);
    const fold = Math.min(1, nl(1) + nl(-1)) * sstep(-0.07, -0.075, y) * (1 - sstep(-0.10, -0.095, y) * 0);
    r *= 1 - 0.09 * fold; gr *= 1 - 0.10 * fold; b *= 1 - 0.08 * fold;
    const ul = g1(x, 0, 0.032) * g1(y, -0.152, 0.008);
    r *= 1 - 0.16 * ul; gr *= 1 - 0.18 * ul; b *= 1 - 0.15 * ul;
    const mc = (g1(x, 0.0475, 0.007) + g1(x, -0.0475, 0.007)) * g1(y, -0.106, 0.007);
    r *= 1 - 0.26 * mc; gr *= 1 - 0.30 * mc; b *= 1 - 0.24 * mc;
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
  for (let i = 0; i < 1100; i++) {
    const x = (hashf(i, 1, 41) - 0.5) * 0.22, y = -0.075 - Math.pow(hashf(i, 2, 41), 0.8) * 0.12;
    if (Math.abs(x) > 0.092 - (y + 0.19) * (y + 0.19) * 8) continue;
    const a = 0.035 + hashf(i, 3, 41) * 0.055;
    g.fillStyle = `rgba(92,92,104,${a})`;
    g.beginPath(); g.arc(X(x), Y(y), 0.6 + hashf(i, 4, 41) * 0.7, 0, Math.PI * 2); g.fill();
  }
  g.restore();
  // 3. Lips: soft rose-brown upper lip, fuller lower lip with a light sheen, dark lip line and corner shadows.
  const pathLip = (upper: boolean): void => {
    g.beginPath();
    const n = 20;
    for (let i = 0; i <= n; i++) { const x = -FACE.lipHalf + (i / n) * 2 * FACE.lipHalf; const p = lipCurves(x); const yy = upper ? p.top : p.yl; if (i === 0) g.moveTo(X(x), Y(yy)); else g.lineTo(X(x), Y(yy)); }
    for (let i = n; i >= 0; i--) { const x = -FACE.lipHalf + (i / n) * 2 * FACE.lipHalf; const p = lipCurves(x); const yy = upper ? p.yl : p.bot; g.lineTo(X(x), Y(yy)); }
    g.closePath();
  };
  g.save();
  g.shadowColor = 'rgba(120,60,60,0.55)'; g.shadowBlur = S * 0.006;
  pathLip(true);
  let lg = g.createLinearGradient(0, Y(-0.089), 0, Y(-0.107));
  lg.addColorStop(0, 'rgba(176,112,106,0.86)'); lg.addColorStop(1, 'rgba(150,86,84,0.94)');
  g.fillStyle = lg; g.fill();
  pathLip(false);
  lg = g.createLinearGradient(0, Y(-0.107), 0, Y(-0.132));
  lg.addColorStop(0, 'rgba(166,98,94,0.94)'); lg.addColorStop(0.55, 'rgba(198,128,120,0.92)'); lg.addColorStop(1, 'rgba(178,110,104,0.86)');
  g.fillStyle = lg; g.fill();
  g.restore();
  // Lip line.
  g.save();
  g.strokeStyle = 'rgba(88,40,44,0.8)'; g.lineCap = 'round'; g.lineWidth = Math.max(1.4, S * 0.0028);
  g.shadowColor = 'rgba(70,30,34,0.5)'; g.shadowBlur = S * 0.004;
  g.beginPath();
  for (let i = 0; i <= 20; i++) { const x = -FACE.lipHalf * 0.96 + (i / 20) * 2 * FACE.lipHalf * 0.96; const p = lipCurves(x); if (i === 0) g.moveTo(X(x), Y(p.yl)); else g.lineTo(X(x), Y(p.yl)); }
  g.stroke(); g.restore();
  // Lower lip highlight and corner shadows.
  soft(0.0, -0.121, 0.022, 0.006, '250,200,190', 0.3);
  soft(0.048, -0.105, 0.011, 0.010, '70,34,36', 0.5);
  soft(-0.048, -0.105, 0.011, 0.010, '70,34,36', 0.5);
  // 4. Nostrils and the crease under the nose tip.
  soft(0.0115, -0.0585, 0.0075, 0.0045, '40,22,20', 0.88);
  soft(-0.0115, -0.0585, 0.0075, 0.0045, '40,22,20', 0.88);
  soft(0, -0.0635, 0.006, 0.004, '96,58,48', 0.5);
  // 5. Eyebrow root shadow (soft warm grey under the brow cards) and a thin lash root line above the eye.
  for (const sx of [-1, 1]) {
    g.save();
    g.strokeStyle = 'rgba(96,82,78,0.32)'; g.lineCap = 'round'; g.lineWidth = S * 0.016; g.shadowColor = 'rgba(96,82,78,0.4)'; g.shadowBlur = S * 0.008;
    g.beginPath();
    for (let i = 0; i <= 12; i++) {
      const u = i / 12;       const nx = 0.12 + 0.58 * u, ny = (1 - u) * (1 - u) * 0.31 + 2 * u * (1 - u) * 0.42 + u * u * 0.28;
      const len = Math.hypot(nx, ny, Math.sqrt(Math.max(0.01, 1 - nx * nx - ny * ny)));
      const xx = sx * (nx / len) * 0.166, yy = (ny / len) * 0.203;
      if (i === 0) g.moveTo(X(xx), Y(yy)); else g.lineTo(X(xx), Y(yy));
    }
    g.stroke(); g.restore();
  }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;

  // Roughness map: lips glossy, T-zone lightly oily, cheeks and jaw matte.
  const { c: rc, g: rg } = canvas(R, R);
  const rimg = rg.createImageData(R, R);
  for (let py = 0; py < R; py++) for (let px = 0; px < R; px++) {
    const x = (px + 0.5) / R * 2 * hw - hw, y = hh - (py + 0.5) / R * 2 * hh;
    let v = 0.52 + (fbm(x * 22, y * 22, 11, 3) - 0.5) * 0.12;
    v -= 0.08 * g1(x, 0, 0.07) * g1(y, 0.125, 0.04); // forehead
    v -= 0.1 * g1(x, 0, 0.02) * g1(y, -0.03, 0.05); // nose
    const lp = lipCurves(x); const inLip = clamp01((y - lp.bot) / 0.003) * clamp01((lp.top - y) / 0.003) * clamp01((FACE.lipHalf - Math.abs(x)) / 0.004);
    v -= 0.22 * inLip;
    v += 0.08 * g1(y, -0.115, 0.06) * (1 - inLip); // stubble is matte
    const q = Math.max(0, Math.min(255, Math.round(v * 255))); const i = (py * R + px) * 4;
    rimg.data[i] = rimg.data[i + 1] = rimg.data[i + 2] = q; rimg.data[i + 3] = 255;
  }
  rg.putImageData(rimg, 0, 0);
  const rough = new THREE.CanvasTexture(rc); rough.colorSpace = THREE.NoColorSpace; rough.wrapS = rough.wrapT = THREE.ClampToEdgeWrapping;

  // Normal map: pores all over, vertical lip lines, fine creases between the brows and at the outer eye corners.
  const hgt = new Float32Array(N * N);
  for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
    const x = (px + 0.5) / N * 2 * hw - hw, y = hh - (py + 0.5) / N * 2 * hh;
    const pores = (vnoise(x * 210 + 0.7, y * 210 + 4.2, 5) - 0.5) * 0.5 + (vnoise(x * 430, y * 430, 6) - 0.5) * 0.3;
    const lp = lipCurves(x);
    const inLip = clamp01((y - lp.bot) / 0.0025) * clamp01((lp.top - y) / 0.0025) * clamp01((FACE.lipHalf - Math.abs(x)) / 0.004);
    const lipLines = Math.sin((x * 1200) + vnoise(x * 90, y * 90, 3) * 6) * 0.5;
    const browFurrow = Math.sin(x * 900 + y * 120) * 0.35 * g1(x, 0, 0.022) * g1(y, 0.085, 0.02);
    const crow = Math.sin((Math.abs(x) - 0.10) * 1000 + y * 700) * 0.3 * g1(Math.abs(x), 0.10, 0.014) * g1(y, 0.045, 0.012);
    const stubbleB = (vnoise(x * 160, y * 160, 23) - 0.5) * 0.55 * clamp01((-0.05 - y) / 0.03) * (1 - inLip);
    hgt[py * N + px] = pores * (1 - 0.6 * inLip) * 0.26 + lipLines * 0.16 * inLip + browFurrow * 0.7 + crow * 0.7 + stubbleB * 0.6;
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

function makeIris(): THREE.Texture {
  const S = 128; const { c, g } = canvas(S, S);
  g.clearRect(0, 0, S, S);
  const cx = S / 2, cy = S / 2;
  let gr = g.createRadialGradient(cx, cy, S * 0.36, cx, cy, S * 0.5);
  gr.addColorStop(0, 'rgba(28,56,98,1)'); gr.addColorStop(0.75, 'rgba(14,26,48,1)'); gr.addColorStop(1, 'rgba(6,10,20,1)');
  g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, S * 0.5, 0, Math.PI * 2); g.fill();
  for (let i = 0; i < 150; i++) {
    const a = (i / 150) * Math.PI * 2 + hashf(i, 3, 9) * 0.08;
    const r0 = S * (0.16 + hashf(i, 1, 5) * 0.05), r1 = S * (0.36 + hashf(i, 2, 5) * 0.1);
    const lite = hashf(i, 4, 5) > 0.45;
    g.strokeStyle = lite ? `rgba(120,178,236,${0.25 + hashf(i, 5, 5) * 0.5})` : `rgba(18,34,62,${0.3 + hashf(i, 6, 5) * 0.4})`;
    g.lineWidth = 1 + hashf(i, 7, 5) * 1.3;
    g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); g.stroke();
  }
  gr = g.createRadialGradient(cx, cy, S * 0.12, cx, cy, S * 0.3);
  gr.addColorStop(0, 'rgba(150,200,245,0.55)'); gr.addColorStop(1, 'rgba(40,80,130,0)');
  g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, S * 0.32, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#020306'; g.beginPath(); g.arc(cx, cy, S * 0.165, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

// Hair strand card: soft silver locks with root-to-tip taper, real gaps and wispy tips. Also returns a strand normal map.
function makeHairCard(w: number, h: number, seed: number): { map: THREE.Texture; normal: THREE.Texture } {
  const strands = 58;
  const { c, g } = canvas(w, h);
  const { c: hc, g: hg } = canvas(w, h);
  g.clearRect(0, 0, w, h); hg.fillStyle = '#000'; hg.fillRect(0, 0, w, h);
  const N = 12;
  for (let i = 0; i < strands; i++) {
    const x0 = ((i + 0.5) / strands + (hashf(i, 11, seed) - 0.5) * (1 / strands) * 0.95) * w;
    const edge = Math.min(1, Math.min(x0, w - x0) / (w * 0.07));
    const drift = (hashf(i, 2, seed) - 0.5) * w * 0.14;
    const wig = (hashf(i, 8, seed) - 0.5) * w * 0.045;
    const wRoot = (2.4 + Math.pow(hashf(i, 3, seed), 1.4) * 4.2) * (w / 256);
    const wTip = wRoot * (0.36 + hashf(i, 12, seed) * 0.3);
    const tone = hashf(i, 4, seed);
    const dark = tone < 0.3;
    const cRoot = dark ? [152, 164, 188] : [192, 203, 223];
    const cMid = dark ? [188, 199, 219] : [228, 234, 244];
    const cTip = dark ? [212, 222, 238] : [247, 250, 254];
    const al = edge * (0.85 + hashf(i, 5, seed) * 0.15);
    const lenF = 0.82 + hashf(i, 13, seed) * 0.18; // ragged tips: each strand ends at its own length
    const L: number[] = [], Rr: number[] = [];
    for (let k = 0; k <= N; k++) {
      const t = k / N;
      const x = x0 + drift * t * t + Math.sin(t * 3.1 + i * 1.7) * wig * t;
      const wd = (wRoot + (wTip - wRoot) * Math.pow(t, 0.8)) * 0.5 * (0.5 + 0.5 * Math.min(1, t * 7));
      L.push(x - wd); Rr.push(x + wd);
    }
    const ribbon = (ctx: CanvasRenderingContext2D): void => {
      ctx.beginPath();
      for (let k = 0; k <= N; k++) { const yy = (k / N) * lenF * h; if (k === 0) ctx.moveTo(L[k], yy); else ctx.lineTo(L[k], yy); }
      for (let k = N; k >= 0; k--) { const yy = (k / N) * lenF * h; ctx.lineTo(Rr[k], yy); }
      ctx.closePath();
    };
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, `rgba(${cRoot[0]},${cRoot[1]},${cRoot[2]},${al * 0.7})`);
    gr.addColorStop(0.07, `rgba(${cRoot[0]},${cRoot[1]},${cRoot[2]},${al})`);
    gr.addColorStop(0.45, `rgba(${cMid[0]},${cMid[1]},${cMid[2]},${al})`);
    gr.addColorStop(0.8, `rgba(${cTip[0]},${cTip[1]},${cTip[2]},${al * 0.9})`);
    gr.addColorStop(1, `rgba(${cTip[0]},${cTip[1]},${cTip[2]},${al * 0.5})`);
    ribbon(g); g.fillStyle = gr; g.fill();
    ribbon(hg); hg.fillStyle = 'rgba(255,255,255,0.85)'; hg.fill();
  }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  map.wrapS = THREE.RepeatWrapping; map.wrapT = THREE.ClampToEdgeWrapping;
  const d = hg.getImageData(0, 0, w, h).data; const hgt = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) hgt[i] = d[i * 4] / 255;
  const normal = new THREE.CanvasTexture(normalCanvas(hgt, w, h, 2.4));
  normal.colorSpace = THREE.NoColorSpace; normal.wrapS = THREE.RepeatWrapping; normal.wrapT = THREE.ClampToEdgeWrapping;
  return { map, normal };
}

// Brow card: horizontal strands, dense at the inner root and thinning to the tail; a solid dark corner for the lash cards.
function makeBrowCard(): THREE.Texture {
  const w = 128, h = 64;
  const { c, g } = canvas(w, h);
  g.fillStyle = 'rgba(56,46,42,1)'; g.fillRect(0, 0, 9, 9);
  const strands = 30, N = 8;
  for (let i = 0; i < strands; i++) {
    const y0 = ((i + 0.5) / strands + (hashf(i, 3, 9) - 0.5) * 0.05) * h;
    const edge = Math.min(1, Math.min(y0, h - y0) / (h * 0.14));
    const drift = (hashf(i, 4, 9) - 0.5) * h * 0.42;
    const wig = (hashf(i, 5, 9) - 0.5) * h * 0.1;
    const wRoot = 1.1 + hashf(i, 6, 9) * 1.1, wTip = wRoot * 0.35;
    const dark = hashf(i, 7, 9) < 0.45;
    const c0 = dark ? [104, 92, 86] : [128, 114, 106], c1 = dark ? [140, 126, 116] : [162, 146, 134];
    const al = edge * (0.7 + hashf(i, 8, 9) * 0.3);
    const L: number[] = [], R: number[] = [];
    for (let k = 0; k <= N; k++) {
      const t = k / N;
      const y = y0 + drift * t * t + Math.sin(t * 2.6 + i) * wig * t;
      const wd = (wRoot + (wTip - wRoot) * t) * 0.5 * (0.6 + 0.4 * Math.min(1, t * 8));
      L.push(y - wd); R.push(y + wd);
    }
    g.beginPath();
    for (let k = 0; k <= N; k++) { const xx = (k / N) * w; if (k === 0) g.moveTo(xx, L[k]); else g.lineTo(xx, L[k]); }
    for (let k = N; k >= 0; k--) { const xx = (k / N) * w; g.lineTo(xx, R[k]); }
    g.closePath();
    const gr = g.createLinearGradient(0, 0, w, 0);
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
  g.fillStyle = '#5d6679'; g.fillRect(0, 0, S, S);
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
    hair: card.map, hairNormal: card.normal,
    brow: makeBrowCard(),
    hairTile: makeHairTile(),
    leatherNormal: makeLeatherNormal()
  };
  return proc;
}
