// Shared blade outline for the weapon collection: used by the geometry builder and the glow builder.
// Weapon-local axes: +Y runs from pommel to blade tip, +X across the width, +Z thickness.
import type { SwordDef } from '../../shared/swordCollection';

export const GUARD_Y = 0.385;
export const GUARD_TOP_Y = 0.43;
export const SHAPE_T = 28;

export function profileAt(def: SwordDef, t: number): { x: number; w: number; z: number } {
  let w = def.width;
  switch (def.shape) {
    case 'greatsword':
      w *= t < 0.13 ? 0.82 + (t / 0.13) * 0.18 : 0.99 - 0.16 * Math.pow((t - 0.13) / 0.87, 1.4);
      break;
    case 'straight':
      w *= 1 - 0.22 * t;
      break;
    case 'thin':
      w *= 1 - 0.12 * t;
      break;
    case 'curved':
      w *= 0.68 + 0.52 * Math.sin(Math.min(1, t * 1.18) * Math.PI * 0.66);
      break;
    case 'cleaver':
      w *= 0.82 + 0.28 * Math.sin(Math.min(1, t * 1.05) * Math.PI * 0.72);
      break;
    case 'leaf':
      w *= 0.32 + 0.88 * Math.sin(Math.min(1, t * 1.1) * Math.PI * 0.92);
      break;
    case 'crystal':
      w *= 0.62 + 0.46 * Math.sin(Math.min(1, t * 1.08) * Math.PI * 1.12) + 0.08 * Math.sin(t * Math.PI * 4);
      break;
    case 'flame':
      w *= (0.78 + 0.34 * Math.abs(Math.sin(t * Math.PI * 2.6))) * (1 - 0.18 * t);
      break;
    case 'spiked':
      w *= 0.92 - 0.2 * t + 0.06 * Math.abs(Math.sin(t * Math.PI * 7));
      break;
    case 'tech':
      w *= t < 0.86 ? 0.94 - 0.08 * t : 0.86 - ((t - 0.86) / 0.14) * 0.6;
      break;
    case 'axe':
      // Thin neck from the socket, then a broad chopper cheek; the head stays broad at the top cutting edge.
      w *= 0.34 + 0.94 * Math.min(1, Math.pow(Math.min(1, t / 0.78), 1.6));
      break;
  }
  if (def.shape === 'axe') {
    // Broad chopper: round the top corners slightly so the top cutting edge stays wide and closed.
    if (t > 0.9) w *= 1 - 0.16 * Math.pow((t - 0.9) / 0.1, 2);
  } else {
    // Every sword ends in a true point at t = 1 (the blade builder closes it with one apex vertex).
    const tip = t > 0.9 ? Math.pow(Math.max(0, (1 - t) / 0.1), 0.85) : 1;
    w *= tip;
  }
  let cx = 0;
  if (def.shape === 'curved') cx = def.curve * Math.pow(t, 1.55);
  else if (def.shape === 'flame') cx = def.curve * Math.pow(t, 1.25) + 0.022 * Math.sin(t * Math.PI * 4.2) * Math.min(1, t * 2);
  else if (def.shape === 'cleaver') cx = def.curve * t + (t < 0.08 ? 0.02 : 0);
  else cx = def.curve * Math.pow(t, 1.5);
  const z = Math.max(0.004, def.width * 0.26 * (1 - 0.55 * t));
  return { x: cx, w, z };
}
