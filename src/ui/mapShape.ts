// Cached land raster for the world map and the minimap: each continent's real outline and its five sub-biome
// regions, sampled once into a small canvas (about 18 m per pixel) and then drawn scaled. Cheap per frame:
// the minimap and the big map each do one drawImage of the cached bitmap.
import { WORLD, continentCenter } from '../../shared/constants';
import { continentLandField } from '../../shared/continentShapes';
import { subBiomesForContinent, subBiomeIndexIn } from '../../shared/biomes';

/** Raster resolution per continent cell (square pixels stretched to the 4000 x 5000 m cell). */
export const MAP_RASTER_SIZE = 224;

export interface ContinentRaster {
  /** Cached canvas for drawImage (null in a headless test environment). */
  canvas: HTMLCanvasElement | null;
  data: Uint8ClampedArray;
  size: number;
}

const cache = new Map<number, ContinentRaster>();

function shade(hex: number, f: number): [number, number, number] {
  return [Math.max(0, Math.min(255, ((hex >> 16) & 255) * f)), Math.max(0, Math.min(255, ((hex >> 8) & 255) * f)), Math.max(0, Math.min(255, (hex & 255) * f))];
}

function buildRaster(c: number): ContinentRaster {
  const size = MAP_RASTER_SIZE;
  const data = new Uint8ClampedArray(size * size * 4);
  const centre = continentCenter(c);
  const sbs = subBiomesForContinent(c);
  const lands = new Uint8Array(size * size);
  const regions = new Uint8Array(size * size);
  for (let iz = 0; iz < size; iz++) {
    const z = centre.z + ((iz + 0.5) / size - 0.5) * WORLD.contH;
    for (let ix = 0; ix < size; ix++) {
      const x = centre.x + ((ix + 0.5) / size - 0.5) * WORLD.contW;
      const d = continentLandField(c, x, z);
      const i = iz * size + ix;
      if (d >= 0) {
        lands[i] = 1;
        regions[i] = subBiomeIndexIn(c, x - centre.x, z - centre.z);
      }
    }
  }
  for (let iz = 0; iz < size; iz++) {
    for (let ix = 0; ix < size; ix++) {
      const i = iz * size + ix;
      if (!lands[i]) continue;
      const sb = sbs[regions[i]];
      const edge = ix === 0 || iz === 0 || ix === size - 1 || iz === size - 1
        || !lands[i - 1] || !lands[i + 1] || !lands[i - size] || !lands[i + size];
      let border = false;
      if (!edge) {
        const r = regions[i];
        if ((lands[i - 1] && regions[i - 1] !== r) || (lands[i + 1] && regions[i + 1] !== r)
          || (lands[i - size] && regions[i - size] !== r) || (lands[i + size] && regions[i + size] !== r)) border = true;
      }
      let rgb = shade(sb.ground.mid, 1);
      if (edge) rgb = shade(sb.ground.high, 1.05);
      else if (border) rgb = shade(sb.ground.high, 1.12);
      const o = i * 4;
      data[o] = rgb[0]; data[o + 1] = rgb[1]; data[o + 2] = rgb[2]; data[o + 3] = 255;
    }
  }
  let canvas: HTMLCanvasElement | null = null;
  try {
    if (typeof document !== 'undefined') {
      canvas = document.createElement('canvas');
      canvas.width = size; canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const img = ctx.createImageData(size, size);
        img.data.set(data);
        ctx.putImageData(img, 0, 0);
      }
    }
  } catch { canvas = null; }
  return { canvas, data, size };
}

/** Cached outline + sub-biome raster of one continent. */
export function continentRaster(c: number): ContinentRaster {
  const hit = cache.get(c);
  if (hit) return hit;
  const r = buildRaster(c);
  cache.set(c, r);
  return r;
}

/** Draw a continent's land silhouette (with sub-biome colours) into the rect (dx, dy, dw, dh). */
export function drawContinentMap(ctx: CanvasRenderingContext2D, c: number, dx: number, dy: number, dw: number, dh: number): void {
  const r = continentRaster(c);
  if (!r.canvas) return;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(r.canvas, dx, dy, dw, dh);
}
