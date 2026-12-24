// Hero texture pack.
// - PBR maps (leather, cloth, forged plate) come from ambientCG (CC0), stored in public/hero as small WebP files.
// - Skin pores, iris and hair strand textures are generated here in a canvas, so they add no download.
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
}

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
function normalCanvas(height: Float32Array, size: number, strength: number): HTMLCanvasElement {
  const { c, g } = canvas(size, size);
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (height[y * size + ((x + 1) % size)] - height[y * size + ((x - 1 + size) % size)]) * strength;
    const dy = (height[((y + 1) % size) * size + x] - height[((y - 1 + size) % size) * size + x]) * strength;
    const l = Math.hypot(dx, dy, 1), i = (y * size + x) * 4;
    img.data[i] = (-dx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (-dy / l * 0.5 + 0.5) * 255;
    img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

function makeSkin(): { map: THREE.Texture; normal: THREE.Texture; rough: THREE.Texture } {
  const S = 256;
  // Colour: warm base with soft blotches (capillaries, uneven tone).
  const { c, g } = canvas(S, S);
  const img = g.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    const blotch = fbm(u * 5, v * 5, 7, 4);
    const fine = fbm(u * 40, v * 40, 13, 2);
    const red = 240 + (blotch - 0.5) * 22 + (fine - 0.5) * 8;
    const grn = 204 + (blotch - 0.5) * 18 + (fine - 0.5) * 8;
    const blu = 182 + (blotch - 0.5) * 14 + (fine - 0.5) * 7;
    const i = (y * S + x) * 4;
    img.data[i] = Math.max(0, Math.min(255, red)); img.data[i + 1] = Math.max(0, Math.min(255, grn)); img.data[i + 2] = Math.max(0, Math.min(255, blu)); img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping;

  // Height: pores + fine crease lines for the normal map.
  const h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    const pores = Math.pow(vnoise(u * 90, v * 90, 5), 3) * 0.7;
    const wrinkles = Math.abs(fbm(u * 14, v * 14, 21, 3) - 0.5) * 0.6;
    h[y * S + x] = fbm(u * 30, v * 30, 3, 2) * 0.4 - pores - wrinkles;
  }
  const normal = new THREE.CanvasTexture(normalCanvas(h, S, 3.4));
  normal.wrapS = normal.wrapT = THREE.RepeatWrapping; normal.colorSpace = THREE.NoColorSpace;

  // Roughness: oily T-zone variation, matte pores.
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

function makeIris(): THREE.Texture {
  const S = 128; const { c, g } = canvas(S, S);
  g.clearRect(0, 0, S, S);
  const cx = S / 2, cy = S / 2;
  // Dark limbal ring.
  let gr = g.createRadialGradient(cx, cy, S * 0.36, cx, cy, S * 0.5);
  gr.addColorStop(0, 'rgba(28,56,98,1)'); gr.addColorStop(0.75, 'rgba(14,26,48,1)'); gr.addColorStop(1, 'rgba(6,10,20,1)');
  g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, S * 0.5, 0, Math.PI * 2); g.fill();
  // Iris fibres.
  for (let i = 0; i < 150; i++) {
    const a = (i / 150) * Math.PI * 2 + hashf(i, 3, 9) * 0.08;
    const r0 = S * (0.16 + hashf(i, 1, 5) * 0.05), r1 = S * (0.36 + hashf(i, 2, 5) * 0.1);
    const lite = hashf(i, 4, 5) > 0.45;
    g.strokeStyle = lite ? `rgba(120,178,236,${0.25 + hashf(i, 5, 5) * 0.5})` : `rgba(18,34,62,${0.3 + hashf(i, 6, 5) * 0.4})`;
    g.lineWidth = 1 + hashf(i, 7, 5) * 1.3;
    g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); g.stroke();
  }
  // Collarette glow.
  gr = g.createRadialGradient(cx, cy, S * 0.12, cx, cy, S * 0.3);
  gr.addColorStop(0, 'rgba(150,200,245,0.55)'); gr.addColorStop(1, 'rgba(40,80,130,0)');
  g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, S * 0.32, 0, Math.PI * 2); g.fill();
  // Pupil.
  g.fillStyle = '#020306'; g.beginPath(); g.arc(cx, cy, S * 0.165, 0, Math.PI * 2); g.fill();
  // Catch light (upper-left) and a faint lower bounce.
  g.fillStyle = 'rgba(255,255,255,0.95)'; g.beginPath(); g.ellipse(cx - S * 0.11, cy - S * 0.12, S * 0.065, S * 0.05, -0.5, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(190,225,255,0.45)'; g.beginPath(); g.ellipse(cx + S * 0.13, cy + S * 0.14, S * 0.04, S * 0.03, -0.5, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

function makeHair(strands: number, w: number, h: number, tintTop: string, tintBot: string, seed: number): THREE.Texture {
  const { c, g } = canvas(w, h);
  g.clearRect(0, 0, w, h);
  for (let i = 0; i < strands; i++) {
    const x0 = (i + 0.5) / strands * w + (hashf(i, 11, seed) - 0.5) * (w / strands) * 0.8;
    const wig = (hashf(i, 2, seed) - 0.5) * w * 0.13;
    // Mixed widths with real gaps between strands so the card reads as hair, not a solid sheet.
    const wd = 0.5 + Math.pow(hashf(i, 3, seed), 2) * 1.7;
    const alpha = 0.4 + hashf(i, 4, seed) * 0.6;
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, tintTop); gr.addColorStop(0.55, tintBot); gr.addColorStop(1, 'rgba(150,168,196,0.85)');
    g.strokeStyle = gr; g.lineWidth = wd; g.globalAlpha = alpha; g.lineCap = 'round';
    g.beginPath(); g.moveTo(x0, -2); g.bezierCurveTo(x0 + wig, h * 0.35, x0 + wig * 1.4, h * 0.7, x0 + wig * 0.7, h + 2); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// Opaque combed-strand colour map for the solid hair cap (no alpha, tiles around the skull).
function makeHairTile(): THREE.Texture {
  const S = 128; const { c, g } = canvas(S, S);
  g.fillStyle = '#aab5c8'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 90; i++) {
    const x0 = (i + 0.5) / 90 * S + (hashf(i, 1, 55) - 0.5) * 1.4;
    const wig = (hashf(i, 2, 55) - 0.5) * S * 0.1;
    const tone = hashf(i, 3, 55);
    g.strokeStyle = tone > 0.55 ? `rgba(238,243,250,${0.3 + (tone - 0.55) * 1.3})` : `rgba(108,120,142,${0.25 + (0.55 - tone) * 1.1})`;
    g.lineWidth = 0.6 + hashf(i, 4, 55) * 1.5;
    g.beginPath(); g.moveTo(x0, -2); g.bezierCurveTo(x0 + wig, S * 0.35, x0 + wig * 1.3, S * 0.7, x0 + wig * 0.6, S + 2); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(4, 2); t.anisotropy = 4;
  return t;
}

// Strand normal map for the solid hair cap so it catches the key and rim light like combed hair.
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
  const d = g.getImageData(0, 0, S, S).data; const h = new Float32Array(S * S);
  for (let i = 0; i < S * S; i++) h[i] = d[i * 4] / 255;
  const t = new THREE.CanvasTexture(normalCanvas(h, S, 3.2));
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.repeat.set(2, 2);
  return t;
}

function makeLeatherNormal(): THREE.Texture {
  const S = 128; const h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    const cell = vnoise(u * 28, v * 28, 41);
    h[y * S + x] = -Math.pow(Math.abs(cell - 0.5) * 2, 0.7) * 0.8 + fbm(u * 8, v * 8, 43, 2) * 0.3;
  }
  const t = new THREE.CanvasTexture(normalCanvas(h, S, 3));
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.repeat.set(5, 5);
  return t;
}

export function getProcTextures(): ProcTextures {
  if (proc) return proc;
  const skin = makeSkin();
  proc = {
    skinMap: skin.map, skinNormal: skin.normal, skinRough: skin.rough,
    iris: makeIris(),
    hair: makeHair(40, 256, 256, 'rgba(226,233,244,1)', 'rgba(178,192,214,1)', 5),
    brow: makeHair(46, 128, 64, 'rgba(150,160,178,1)', 'rgba(112,124,146,1)', 9),
    hairNormal: makeHairNormal(), hairTile: makeHairTile(),
    leatherNormal: makeLeatherNormal()
  };
  return proc;
}
