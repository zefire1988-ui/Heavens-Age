/// <reference lib="webworker" />
// Builds terrain chunk geometry off the main thread.
import { worldHeight, groundColor } from '../../shared/world-data';
import { CONTINENTS } from '../../shared/constants';
import { landFieldAt } from '../../shared/continentShapes';
import { subBiomeAt } from '../../shared/biomes';

interface ChunkRequest { key: string; gen: number; x0: number; z0: number; size: number; seg: number; cont: number; }

const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, x: number): number => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

self.onmessage = (ev: MessageEvent<ChunkRequest>) => {
  const { key, gen, x0, z0, size, seg, cont } = ev.data;
  const n = seg + 1;
  const pad = n + 2;
  const hs = new Float32Array(pad * pad);
  for (let iz = -1; iz <= n; iz++) {
    const wz = z0 + (iz / seg) * size;
    for (let ix = -1; ix <= n; ix++) {
      const wx = x0 + (ix / seg) * size;
      hs[(iz + 1) * pad + (ix + 1)] = worldHeight(wx, wz);
    }
  }
  const c = CONTINENTS[clamp(Math.round(cont), 0, CONTINENTS.length - 1)];
  const cold = c.id === 0 || c.id === 4;
  const desert = c.id === 3 || c.id === 7;
  const mire = c.id === 2;
  const altSpan = c.hillAmp * 0.9 + c.ridgeAmp * 0.55;
  const positions = new Float32Array(n * n * 3);
  const colors = new Float32Array(n * n * 3);
  const uvs = new Float32Array(n * n * 2);
  const splats = new Float32Array(n * n * 4);
  const rgb: [number, number, number] = [0, 0, 0];
  const tmp: [number, number, number] = [0, 0, 0];
  const tmp2: [number, number, number] = [0, 0, 0];
  const step = size / seg;
  for (let iz = 0; iz < n; iz++) {
    const wz = z0 + (iz / seg) * size;
    for (let ix = 0; ix < n; ix++) {
      const wx = x0 + (ix / seg) * size;
      const pi = iz * pad + ix;
      const h = hs[pi + pad + 1];
      const vi = iz * n + ix;
      positions[vi * 3] = ix * step;
      positions[vi * 3 + 1] = h;
      positions[vi * 3 + 2] = iz * step;
      // Local slope from the height grid (cheap, no extra noise calls).
      const dx = (hs[pi + pad + 2] - hs[pi + pad]) / (2 * step);
      const dz = (hs[pi + 2 * pad + 1] - hs[pi + 1]) / (2 * step);
      const slope = Math.min(1, Math.hypot(dx, dz) * 0.6);
      groundColor(wx, wz, h, slope, rgb, tmp, tmp2);
      colors[vi * 3] = rgb[0]; colors[vi * 3 + 1] = rgb[1]; colors[vi * 3 + 2] = rgb[2];
      uvs[vi * 2] = wx / 26; uvs[vi * 2 + 1] = wz / 26;

      // Splat weights for the ground texture blend: x grass, y soil/sand, z rock, w snow.
      const alt = clamp((h - c.baseHeight + 4) / (altSpan + 6), 0, 1);
      let rock = smooth(0.17, 0.46, slope);
      rock = Math.max(rock, smooth(0.62, 0.92, alt) * 0.9);
      let snow = 0;
      if (cold) snow = (c.id === 4 ? 1 : 0.42 + 0.58 * smooth(0.05, 0.55, alt)) * (1 - rock * 0.8);
      if (!hotNoSnow(c.id)) snow = Math.max(snow, rock * smooth(0.86, 1.0, alt) * 0.75);
      rock *= 1 - snow * 0.5;
      let grass = desert ? 0 : (1 - rock) * (1 - snow) * (mire ? 0.62 : 1);
      let soil = Math.max(0, 1 - rock - snow - grass);
      let sum = rock + snow + grass + soil || 1;
      grass /= sum; soil /= sum; rock /= sum; snow /= sum;
      // Sub-biome ground texture mix: blend the continent splat toward the sub-biome's own mix.
      const land = landFieldAt(wx, wz);
      if (land < 0) {
        // Sea bed: no grass or snow, mostly rock and sand.
        const depth = clamp(-land / 70, 0, 1);
        splats[vi * 4] = 0; splats[vi * 4 + 1] = 0.35 * (1 - depth); splats[vi * 4 + 2] = 1 - splats[vi * 4 + 1]; splats[vi * 4 + 3] = 0;
      } else {
        const sb = subBiomeAt(wx, wz);
        const sp = sb.splat;
        const k = 0.78;
        const g2 = grass + (sp[0] - grass) * k, s2 = soil + (sp[1] - soil) * k, r2 = rock + (sp[2] - rock) * k, n2 = snow + (sp[3] - snow) * k;
        const t = g2 + s2 + r2 + n2 || 1;
        splats[vi * 4] = g2 / t; splats[vi * 4 + 1] = s2 / t; splats[vi * 4 + 2] = r2 / t; splats[vi * 4 + 3] = n2 / t;
      }
    }
  }
  const indices = new Uint32Array(seg * seg * 6);
  let k = 0;
  for (let iz = 0; iz < seg; iz++) {
    for (let ix = 0; ix < seg; ix++) {
      const a = iz * n + ix, b = a + 1, c2 = a + n, d = c2 + 1;
      // Winding chosen so normals point up (+Y) for Three.js right-handed coordinates.
      indices[k++] = a; indices[k++] = c2; indices[k++] = b;
      indices[k++] = b; indices[k++] = c2; indices[k++] = d;
    }
  }
  (self as unknown as Worker).postMessage({ key, gen, x0, z0, positions, colors, uvs, splats, indices }, [positions.buffer, colors.buffer, uvs.buffer, splats.buffer, indices.buffer]);
};

// Hot volcanic and desert zones keep their peaks bare in the splat blend.
function hotNoSnow(id: number): boolean {
  return id === 3 || id === 5 || id === 7;
}
