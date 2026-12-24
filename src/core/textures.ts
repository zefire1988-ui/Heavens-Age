// Procedural textures generated once in the browser. No external image files.
import * as THREE from 'three';

export interface TexPack {
  glow: THREE.Texture;
  /** Soft round contact-shadow blob (black with a radial alpha falloff). */
  blob: THREE.Texture;
  metalNormal: THREE.Texture;
  metalRough: THREE.Texture;
  rune: THREE.Texture;
  terrainNormal: THREE.Texture;
  clothNormal: THREE.Texture;
}

let pack: TexPack | null = null;

function canvas2d(size: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const g = c.getContext('2d')!;
  return { c, g };
}

function hashf(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function tileNoise(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const w = (i: number, j: number) => hashf(((i % period) + period) % period, ((j % period) + period) % period, seed);
  const a = w(xi, yi), b = w(xi + 1, yi), c = w(xi, yi + 1), d = w(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbmTile(u: number, v: number, basePeriod: number, seed: number, oct = 4): number {
  let amp = 0.5, sum = 0, norm = 0, p = basePeriod, fx = u, fy = v;
  for (let o = 0; o < oct; o++) {
    sum += tileNoise(fx * p, fy * p, p, seed + o * 17) * amp;
    norm += amp; amp *= 0.5; p *= 2;
  }
  return sum / norm;
}

function normalFromHeight(height: Float32Array, size: number, strength: number): THREE.CanvasTexture {
  const { c, g } = canvas2d(size);
  const img = g.createImageData(size, size);
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const nx = -dx, ny = -dy, nz = 1;
      const l = Math.hypot(nx, ny, nz) || 1;
      const i = (y * size + x) * 4;
      img.data[i] = (nx / l * 0.5 + 0.5) * 255;
      img.data[i + 1] = (ny / l * 0.5 + 0.5) * 255;
      img.data[i + 2] = (nz / l * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

function makeGlow(): THREE.CanvasTexture {
  const { c, g } = canvas2d(128);
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.75)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.22)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBlob(): THREE.CanvasTexture {
  const { c, g } = canvas2d(128);
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, 'rgba(0,0,0,0.85)');
  grad.addColorStop(0.45, 'rgba(0,0,0,0.5)');
  grad.addColorStop(0.8, 'rgba(0,0,0,0.12)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  return tex;
}

function makeRune(): THREE.CanvasTexture {
  const size = 256;
  const { c, g } = canvas2d(size);
  g.fillStyle = '#000'; g.fillRect(0, 0, size, size);
  g.strokeStyle = '#fff'; g.lineCap = 'round'; g.lineJoin = 'round';
  // Vertical chains of Nordic-style glyphs along the blade / cloth.
  const glyphs: number[][][] = [
    [[0.5, 0.05, 0.5, 0.95], [0.5, 0.25, 0.82, 0.45], [0.5, 0.55, 0.18, 0.75]],
    [[0.25, 0.05, 0.25, 0.95], [0.75, 0.05, 0.75, 0.95], [0.25, 0.35, 0.75, 0.6]],
    [[0.5, 0.05, 0.5, 0.95], [0.2, 0.3, 0.5, 0.05, 0.8, 0.3], [0.2, 0.7, 0.8, 0.7]],
    [[0.2, 0.1, 0.8, 0.9], [0.8, 0.1, 0.2, 0.9], [0.2, 0.5, 0.8, 0.5]]
  ];
  for (let col = 0; col < 4; col++) {
    g.lineWidth = 4.5;
    g.shadowColor = '#ffe9a0'; g.shadowBlur = 9;
    for (let row = 0; row < 4; row++) {
      const gl = glyphs[(col + row) % glyphs.length];
      const ox = 26 + col * 58, oy = 10 + row * 60, w = 42, h = 46;
      g.beginPath();
      for (const stroke of gl) {
        g.moveTo(ox + stroke[0] * w, oy + stroke[1] * h);
        for (let k = 2; k < stroke.length; k += 2) g.lineTo(ox + stroke[k] * w, oy + stroke[k + 1] * h);
      }
      g.stroke();
    }
  }
  g.shadowBlur = 16; g.lineWidth = 3; g.strokeStyle = '#fff';
  g.beginPath(); g.arc(128, 128, 54, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.moveTo(128, 30); g.lineTo(128, 226); g.moveTo(54, 128); g.lineTo(202, 128); g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function getTextures(): TexPack {
  if (pack) return pack;
  // Hammered metal normal map.
  const ms = 256;
  const mh = new Float32Array(ms * ms);
  for (let y = 0; y < ms; y++) for (let x = 0; x < ms; x++) {
    const u = x / ms, v = y / ms;
    let h = fbmTile(u, v, 6, 3, 4) * 0.7 + fbmTile(u, v, 18, 9, 2) * 0.3;
    // Dented hammer marks.
    const cell = tileNoise(u * 9, v * 9, 9, 41);
    h -= Math.pow(Math.max(0, cell - 0.55) * 2.2, 2) * 0.5;
    mh[y * ms + x] = h;
  }
  const metalNormal = normalFromHeight(mh, ms, 5.5);
  // Roughness variation: darker = smoother.
  const { c: rc, g: rg } = canvas2d(128);
  const rimg = rg.createImageData(128, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
    const v = 130 + fbmTile(x / 128, y / 128, 7, 23, 3) * 110;
    const i = (y * 128 + x) * 4;
    rimg.data[i] = rimg.data[i + 1] = rimg.data[i + 2] = v; rimg.data[i + 3] = 255;
  }
  rg.putImageData(rimg, 0, 0);
  const metalRough = new THREE.CanvasTexture(rc);
  metalRough.wrapS = metalRough.wrapT = THREE.RepeatWrapping;
  metalRough.colorSpace = THREE.NoColorSpace;

  // Terrain detail normal.
  const ts = 256;
  const th = new Float32Array(ts * ts);
  for (let y = 0; y < ts; y++) for (let x = 0; x < ts; x++) {
    th[y * ts + x] = fbmTile(x / ts, y / ts, 8, 77, 4) * 0.65 + fbmTile(x / ts, y / ts, 32, 19, 2) * 0.35;
  }
  const terrainNormal = normalFromHeight(th, ts, 4.0);
  const clothNormal = normalFromHeight(th, ts, 1.4);
  terrainNormal.repeat.set(1, 1);
  pack = { glow: makeGlow(), blob: makeBlob(), metalNormal, metalRough, rune: makeRune(), terrainNormal, clothNormal };
  return pack;
}
