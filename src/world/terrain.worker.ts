/// <reference lib="webworker" />
// Builds terrain chunk geometry off the main thread.
import { worldHeight, groundColor } from '../../shared/world-data';

interface ChunkRequest { key: string; gen: number; x0: number; z0: number; size: number; seg: number; }

self.onmessage = (ev: MessageEvent<ChunkRequest>) => {
  const { key, gen, x0, z0, size, seg } = ev.data;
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
  const positions = new Float32Array(n * n * 3);
  const colors = new Float32Array(n * n * 3);
  const uvs = new Float32Array(n * n * 2);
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
    }
  }
  const indices = new Uint32Array(seg * seg * 6);
  let k = 0;
  for (let iz = 0; iz < seg; iz++) {
    for (let ix = 0; ix < seg; ix++) {
      const a = iz * n + ix, b = a + 1, c = a + n, d = c + 1;
      // Winding chosen so normals point up (+Y) for Three.js right-handed coordinates.
      indices[k++] = a; indices[k++] = c; indices[k++] = b;
      indices[k++] = b; indices[k++] = c; indices[k++] = d;
    }
  }
  (self as unknown as Worker).postMessage({ key, gen, x0, z0, positions, colors, uvs, indices }, [positions.buffer, colors.buffer, uvs.buffer, indices.buffer]);
};
