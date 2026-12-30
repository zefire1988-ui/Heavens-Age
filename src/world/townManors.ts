// Vardfjell (first citadel) manors: medieval stone-and-timber houses and Gothic stone manors.
//
// Both kinds reuse the citadel's existing shared materials (plaster wall, dressed stone, slate roof, timber, plank
// door, glass, iron, gold trim and snow). Those materials already carry the town 4K maps on high/ultra and the 1K
// set on phones and low tiers, and mergeCitadel() folds every piece into the same per-material buckets, so the
// manors add no draw calls, no lights and no extra shadow casters. All geometry stays inside the spec footprint
// (MANORS in shared/citadelSpec.ts), so the analytic floor field blocks exactly what is drawn.
import * as THREE from 'three';
import type { ManorSpec } from '../../shared/citadelSpec';
import { MANORS } from '../../shared/citadelSpec';
import { CITADEL_FLOOR_Y } from '../../shared/world-data';
import type { MonHelpers } from './buildings';
import type { KitMats } from './citadelKit';
import { gableRoof } from './citadelKit';
import { groundProp } from './townGround';

interface ManorMats {
  stone: THREE.Material; plaster: THREE.Material; timber: THREE.Material; door: THREE.Material;
  roof: THREE.Material; glass: THREE.Material; iron: THREE.Material; trim: THREE.Material;
  dark: THREE.Material; snow?: THREE.Material;
}

function matsOf(M: KitMats, snowMat?: THREE.Material): ManorMats {
  return {
    stone: M.stone, plaster: M.house.wall, timber: M.timber, door: M.door, roof: M.roof,
    glass: M.glass, iron: M.iron, trim: M.trim, dark: M.dark, snow: snowMat
  };
}

/** Medieval timber-framed window: timber backing slab, glass, cross mullion and two plank shutters. */
function medievalWindow(H: MonHelpers, g: THREE.Object3D, m: ManorMats, x: number, y: number, z: number, ry: number, ww: number, wh: number): void {
  const f = new THREE.Group(); f.position.set(x, y, z); f.rotation.y = ry; g.add(f);
  H.box(f, m.timber, ww + 0.34, wh + 0.34, 0.14, 0, 0, 0.02, 0, 0, 0, false);
  H.box(f, m.glass, ww, wh, 0.07, 0, 0, 0.09, 0, 0, 0, false);
  H.box(f, m.timber, 0.1, wh, 0.06, 0, 0, 0.14, 0, 0, 0, false);
  H.box(f, m.timber, ww, 0.09, 0.06, 0, wh * 0.12, 0.14, 0, 0, 0, false);
  for (const sx of [-1, 1]) H.box(f, m.timber, ww * 0.4, wh, 0.08, sx * (ww * 0.74), 0, 0.08, 0, 0, 0, false);
}

/** Gothic pointed-arch window: stone backing slab, glass, mullion, stone tympanum and two slanted arch stones. */
function gothicWindow(H: MonHelpers, g: THREE.Object3D, m: ManorMats, x: number, y: number, z: number, ry: number, ww: number, wh: number): void {
  const f = new THREE.Group(); f.position.set(x, y, z); f.rotation.y = ry; g.add(f);
  const rise = ww * 0.9;
  H.box(f, m.stone, ww + 0.36, wh + 0.36, 0.22, 0, y + wh / 2 - 0.02, 0.02);
  H.box(f, m.glass, ww, wh, 0.07, 0, y + wh / 2, 0.14, 0, 0, 0, false);
  H.box(f, m.stone, 0.1, wh, 0.06, 0, y + wh / 2, 0.19, 0, 0, 0, false);
  // stone tympanum block and the two slanted arch stones that meet in a point
  H.box(f, m.stone, ww * 0.62, rise * 0.72, 0.2, 0, y + wh + rise * 0.3, 0.02);
  const len = Math.hypot(ww / 2 + 0.22, rise), ang = Math.atan2(rise, ww / 2 + 0.22);
  H.box(f, m.stone, len, 0.2, 0.3, -(ww / 4 + 0.02), y + wh + rise / 2, 0.08, 0, 0, ang);
  H.box(f, m.stone, len, 0.2, 0.3, (ww / 4 + 0.02), y + wh + rise / 2, 0.08, 0, 0, -ang);
  // small dark trefoil roundel carved in the tympanum
  H.box(f, m.dark, ww * 0.26, ww * 0.26, 0.07, 0, y + wh + rise * 0.3, 0.16, 0, 0, Math.PI / 4, false);
}

/** Round wheel window with stone ring and tracery spokes (front gable of a Gothic manor). */
function roseWindow(H: MonHelpers, g: THREE.Object3D, m: ManorMats, x: number, y: number, z: number, R: number): void {
  H.cyl(g, m.stone, R, R, 0.28, x, y, z - 0.04, 8, Math.PI / 2, 0, 0, false);
  H.cyl(g, m.glass, R - 0.24, R - 0.24, 0.1, x, y, z + 0.12, 8, Math.PI / 2, 0, 0, false);
  H.box(g, m.stone, 0.14, (R - 0.2) * 2, 0.12, x, y, z + 0.15, 0, 0, 0, false);
  H.box(g, m.stone, (R - 0.2) * 2, 0.14, 0.12, x, y, z + 0.15, 0, 0, 0, false);
  H.box(g, m.stone, (R - 0.2) * 2.5, 0.12, 0.12, x, y, z + 0.13, 0, 0, Math.PI / 4, false);
  H.box(g, m.stone, (R - 0.2) * 2.5, 0.12, 0.12, x, y, z + 0.13, 0, 0, -Math.PI / 4, false);
}

/** Stone-and-timber medieval manor: stone ground storey on a plinth, jettied timber-framed upper storey, steep slate
 *  roof with a stone chimney, hooded plank door and shuttered windows. Faces local +z. */
function medievalManor(H: MonHelpers, g: THREE.Group, m: ManorMats, s: ManorSpec): void {
  const W = s.w / 2, D = s.d / 2, inset = 0.32;
  const bw = W - inset, bd = D - inset;
  const groundH = 3.3, upperH = 2.9, eave = groundH + upperH;
  // Stone plinth and ground storey.
  H.box(g, m.stone, bw * 2 + 0.24, 0.55, bd * 2 + 0.24, 0, 0.275, 0);
  H.box(g, m.stone, bw * 2, groundH - 0.55, bd * 2, 0, 0.55 + (groundH - 0.55) / 2, 0);
  // Corner quoins on the stone storey (front and back corners, alternating widths).
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (let k = 0; k < 3; k++) {
    const qw = k % 2 ? 0.62 : 0.95, qh = 0.62;
    H.box(g, m.stone, qw, qh, 0.26, sx * (bw - qw / 2 + 0.06), 0.95 + k * 0.95, sz * (bd + 0.05), 0, 0, 0, false);
  }
  // Jetty beam and plastered upper storey (slightly wider than the stone base).
  const ubw = bw + 0.17, ubd = bd + 0.17;
  H.box(g, m.timber, ubw * 2 + 0.28, 0.28, ubd * 2 + 0.28, 0, groundH + 0.14, 0);
  H.box(g, m.plaster, ubw * 2, upperH, ubd * 2, 0, groundH + upperH / 2, 0);
  // Timber frame: corner posts, sill and top plates, studs and diagonal braces, on all four faces.
  const yU = groundH + upperH / 2;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) H.box(g, m.timber, 0.26, upperH, 0.26, sx * ubw, yU, sz * ubd);
  for (const sz of [-1, 1]) {
    H.box(g, m.timber, ubw * 2 + 0.3, 0.22, 0.2, 0, groundH + 0.42, sz * (ubd + 0.02));
    H.box(g, m.timber, ubw * 2 + 0.3, 0.22, 0.2, 0, groundH + upperH - 0.13, sz * (ubd + 0.02));
    for (const sx of [-1, 1]) {
      H.box(g, m.timber, 0.16, upperH - 0.4, 0.16, sx * ubw * 0.32, yU, sz * (ubd + 0.03));
      H.box(g, m.timber, 0.15, 2.25, 0.16, sx * (ubw - 0.78), yU - 0.05, sz * (ubd + 0.04), 0, 0, sx * 0.58);
    }
  }
  for (const sx of [-1, 1]) {
    H.box(g, m.timber, 0.2, 0.22, ubd * 2 + 0.3, sx * (ubw + 0.02), groundH + 0.42, 0);
    H.box(g, m.timber, 0.2, 0.22, ubd * 2 + 0.3, sx * (ubw + 0.02), groundH + upperH - 0.13, 0);
    H.box(g, m.timber, 0.16, upperH - 0.4, 0.16, sx * (ubw + 0.03), yU, 0);
    for (const sz of [-1, 1]) H.box(g, m.timber, 0.16, 2.15, 0.15, sx * (ubw + 0.04), yU - 0.05, sz * ubd * 0.48, 0, sz * 0.55, 0);
  }
  // Steep slate gable roof (ridge parallel to the facade, gables front and back).
  const rise = 0.42 * (ubw * 2) + 0.9;
  gableRoof(H, m.roof, m.timber, g, ubw * 2 + 0.3, ubd * 2 + 0.3, eave, rise, { over: 0.5, overZ: 0.58, snow: m.snow });
  // Plaster gable infill in four steps, plus a timber king post and attic window at the front.
  const steps = 4;
  for (let k = 0; k < steps; k++) {
    const sw = ubw * 2 * (1 - k * 0.235), sh = rise / steps;
    for (const sz of [-1, 1]) H.box(g, m.plaster, sw, sh + 0.02, 0.26, 0, eave + (k + 0.5) * sh, sz * (ubd - 0.15));
  }
  H.box(g, m.timber, 0.18, rise * 0.82, 0.2, 0, eave + rise * 0.41, ubd + 0.01);
  H.box(g, m.timber, 0.9, 0.86, 0.12, 0, eave + rise * 0.3, ubd + 0.02, 0, 0, 0, false);
  H.box(g, m.glass, 0.62, 0.62, 0.06, 0, eave + rise * 0.3, ubd + 0.09, 0, 0, 0, false);
  // Stone chimney rising through the roof beside the ridge, with a cap and snow on top.
  const chX = -ubw * 0.55, chZ = -ubd * 0.3, ridge = eave + rise, chTop = ridge + 1.15;
  H.box(g, m.stone, 0.9, chTop - eave - 0.4, 0.8, chX, (chTop + eave + 0.4) / 2 - 0.2, chZ);
  H.box(g, m.stone, 1.12, 0.2, 1.02, chX, chTop + 0.1, chZ, 0, 0, 0, false);
  if (m.snow) H.box(g, m.snow, 1.02, 0.14, 0.92, chX, chTop + 0.27, chZ, 0, 0, 0, false);
  // Hooded plank door with stone jambs and lintel, iron strap hinges and a small canopy on timber brackets.
  const zf = bd + 0.03;
  const doorY = 0.12 + 1.28;
  H.box(g, m.stone, 2.9, 0.14, 0.62, 0, 0.07, bd + 0.22);
  for (const sx of [-1, 1]) H.box(g, m.stone, 0.36, 2.95, 0.42, sx * 1.12, 1.62, zf + 0.06);
  H.box(g, m.stone, 2.72, 0.36, 0.46, 0, 3.22, zf + 0.08);
  H.box(g, m.door, 1.86, 2.56, 0.16, 0, doorY, zf + 0.04);
  for (const hy of [0.85, 1.75]) H.box(g, m.iron, 0.95, 0.12, 0.06, -0.42, hy, zf + 0.13, 0, 0, 0, false);
  H.cyl(g, m.trim, 0.09, 0.09, 0.07, 0.62, 1.4, zf + 0.14, 8, Math.PI / 2, 0, 0, false);
  // Door canopy: sloping timber boards on two timber brackets over the doorway.
  H.box(g, m.timber, 2.95, 0.12, 1.0, 0, 3.52, zf + 0.46, 0, 0.3, 0);
  for (const sx of [-1, 1]) H.box(g, m.timber, 0.14, 0.56, 0.62, sx * 1.22, 3.18, zf + 0.26, 0, 0, 0, false);
  // Ground storey windows beside the door; upper storey timber-framed windows; side windows.
  medievalWindow(H, g, m, -bw * 0.62, 2.0, zf + 0.04, 0, 1.08, 1.25);
  medievalWindow(H, g, m, bw * 0.62, 2.0, zf + 0.04, 0, 1.08, 1.25);
  for (const sx of [-1, 0, 1]) {
    if (sx === 0) medievalWindow(H, g, m, 0, groundH + 1.5, ubd + 0.06, 0, 0.92, 1.15);
    else medievalWindow(H, g, m, sx * ubw * 0.7, groundH + 1.5, ubd + 0.06, 0, 0.92, 1.15);
  }
  for (const sx of [-1, 1]) {
    medievalWindow(H, g, m, sx * (ubw + 0.05), 2.0, -bd * 0.45, sx * Math.PI / 2, 0.95, 1.15);
    medievalWindow(H, g, m, sx * (ubw + 0.06), groundH + 1.5, bd * 0.35, sx * Math.PI / 2, 0.9, 1.1);
  }
  // Timber lean-to store on one side for a lived-in street front.
  for (const sz of [-1, 1]) H.box(g, m.timber, 0.2, 2.5, 0.2, -bw - 0.16, 1.25, sz * bd * 0.55);
  H.box(g, m.roof, 0.95, 0.14, bd * 1.15, -bw - 0.42, 2.56, 0, 0, 0, -0.42);
  H.box(g, m.door, 0.14, 2.1, 1.3, -bw - 0.06, 1.05, 0, 0, 0, 0, false);
}

/** Gothic stone manor: buttressed stone body, steep gable roof with pinnacles and a central flèche, pointed-arch
 *  portal, tall narrow pointed windows, wheel window in the front gable and a small corner stair turret. Faces +z. */
function gothicManor(H: MonHelpers, g: THREE.Group, m: ManorMats, s: ManorSpec): void {
  const W = s.w / 2, D = s.d / 2, inset = 0.58;
  const bw = W - inset, bd = D - inset;
  const baseH = 0.65, wallH = 7.3, eave = baseH + wallH;
  // Plinth and stone body.
  H.box(g, m.stone, bw * 2 + 0.6, baseH, bd * 2 + 0.6, 0, baseH / 2, 0);
  H.box(g, m.stone, bw * 2, wallH, bd * 2, 0, baseH + wallH / 2, 0);
  H.box(g, m.stone, bw * 2 + 0.26, 0.2, bd * 2 + 0.26, 0, 4.55, 0, 0, 0, 0, false);
  // Four corner buttresses, each with a stepped top and a spire pinnacle.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const cx = sx * (W - 0.52), cz = sz * (D - 0.52);
    H.box(g, m.stone, 1.06, 4.5, 1.06, cx, 2.25, cz);
    H.box(g, m.stone, 0.8, 2.6, 0.8, cx, 5.8, cz);
    H.box(g, m.stone, 0.9, 0.16, 0.9, cx, 7.06, cz, 0, 0, 0, false);
    H.cyl(g, m.roof, 0.05, 0.36, 2.3, cx, 8.29, cz, 6, 0, 0, 0, false);
    H.box(g, m.trim, 0.22, 0.22, 0.22, cx, 9.5, cz, 0, 0, Math.PI / 4, false);
  }
  // Side-wall buttresses with a sloped stone weathering cap, and two front buttresses flanking the portal bays.
  for (const sx of [-1, 1]) {
    H.box(g, m.stone, inset + 0.12, 5.2, 0.92, sx * (bw + (W - bw) / 2 - 0.02), 2.6, 0);
    H.box(g, m.stone, inset + 0.3, 0.24, 1.1, sx * (bw + (W - bw) / 2 - 0.02), 4.1, 0, 0, 0, 0, false);
    H.box(g, m.stone, inset + 0.1, 2.2, 0.74, sx * (bw + (W - bw) / 2 - 0.04), 5.2 + 1.1, 0);
    H.box(g, m.stone, 0.66, 3.3, inset + 0.1, sx * bw * 0.62, 1.65, bd + (D - bd) / 2 - 0.04);
    H.box(g, m.stone, 0.8, 0.2, inset + 0.3, sx * bw * 0.62, 3.38, bd + (D - bd) / 2 - 0.04, 0, 0, 0, false);
  }
  // Steep slate gable roof.
  const rise = 0.62 * (bw * 2) + 0.4;
  gableRoof(H, m.roof, m.timber, g, bw * 2 + 0.4, bd * 2 + 0.4, eave, rise, { over: 0.38, overZ: 0.48, snow: m.snow });
  // Stone gable infill in five steps front and back.
  const steps = 5;
  for (let k = 0; k < steps; k++) {
    const sw = bw * 2 * (1 - k * 0.195), sh = rise / steps;
    for (const sz of [-1, 1]) H.box(g, m.stone, sw, sh + 0.02, 0.3, 0, eave + (k + 0.5) * sh, sz * (bd - 0.16));
  }
  const ridge = eave + rise;
  // Wheel window with tracery in the front gable, and a small stone cross finial at the apex.
  roseWindow(H, g, m, 0, eave + rise * 0.4, bd + 0.06, Math.min(1.25, bw * 0.24));
  H.box(g, m.stone, 0.2, 1.5, 0.2, 0, ridge + 0.65, bd + 0.02);
  H.box(g, m.stone, 0.95, 0.2, 0.2, 0, ridge + 1.0, bd + 0.02, 0, 0, 0, false);
  // Central flèche (slender spire on a stone drum) on the ridge.
  const fz = -bd * 0.1;
  H.box(g, m.stone, 0.95, 1.25, 0.95, 0, ridge + 0.45, fz);
  H.cyl(g, m.stone, 0.78, 0.86, 0.24, 0, ridge + 1.18, fz, 8, 0, 0, 0, false);
  H.cyl(g, m.roof, 0.05, 0.72, 4.6, 0, ridge + 3.55, fz, 8, 0, 0, 0, false);
  H.box(g, m.trim, 0.1, 0.9, 0.1, 0, ridge + 6.25, fz, 0, 0, 0, false);
  H.box(g, m.trim, 0.52, 0.1, 0.1, 0, ridge + 6.42, fz, 0, 0, 0, false);
  // Pointed-arch portal: stone jambs, slanted arch stones, stone tympanum, double plank door, iron straps and step.
  const zf = bd + 0.05;
  H.box(g, m.stone, 3.3, 0.16, 0.82, 0, 0.08, bd + 0.3);
  for (const sx of [-1, 1]) {
    H.box(g, m.stone, 0.5, 3.6, 0.55, sx * 1.34, baseH + 1.8, zf + 0.1);
    H.box(g, m.stone, 0.2, 3.1, 0.16, sx * 1.0, baseH + 1.55, zf + 0.2, 0, 0, 0, false);
  }
  const archRise = 1.05, archLen = Math.hypot(1.34, archRise), archAng = Math.atan2(archRise, 1.34);
  H.box(g, m.stone, archLen + 0.3, 0.38, 0.55, -0.66, baseH + 3.6 + archRise * 0.42, zf + 0.1, 0, 0, archAng);
  H.box(g, m.stone, archLen + 0.3, 0.38, 0.55, 0.66, baseH + 3.6 + archRise * 0.42, zf + 0.1, 0, 0, -archAng);
  H.box(g, m.stone, 2.3, 0.85, 0.34, 0, baseH + 3.75, zf + 0.02);
  for (const sx of [-1, 1]) {
    H.box(g, m.door, 0.96, 3.05, 0.16, sx * 0.48, baseH + 0.16 + 1.525, zf + 0.2);
    for (const hy of [1.2, 2.55]) H.box(g, m.iron, 0.82, 0.12, 0.06, sx * 0.48, baseH + hy, zf + 0.3, 0, 0, 0, false);
  }
  H.box(g, m.iron, 0.08, 2.9, 0.06, 0, baseH + 1.65, zf + 0.3, 0, 0, 0, false);
  H.cyl(g, m.trim, 0.1, 0.1, 0.07, -0.22, baseH + 1.6, zf + 0.32, 8, Math.PI / 2, 0, 0, false);
  // Tall narrow pointed windows: ground pair beside the portal, two tall upper lights, side lights.
  gothicWindow(H, g, m, -bw * 0.62, baseH + 1.25, zf + 0.02, 0, 0.82, 2.1);
  gothicWindow(H, g, m, bw * 0.62, baseH + 1.25, zf + 0.02, 0, 0.82, 2.1);
  gothicWindow(H, g, m, -bw * 0.55, 4.9, zf + 0.02, 0, 0.78, 2.15);
  gothicWindow(H, g, m, bw * 0.55, 4.9, zf + 0.02, 0, 0.78, 2.15);
  for (const sx of [-1, 1]) gothicWindow(H, g, m, sx * (bw + 0.03), 4.95, bd * 0.3, sx * Math.PI / 2, 0.78, 2.15);
  // Small octagonal stair turret with a pointed roof at the back corner (breaks the outline for the skyline).
  const tx = W - 0.95, tz = -D + 0.95, th = 10.6;
  H.cyl(g, m.stone, 1.05, 1.12, th, tx, th / 2, tz, 8);
  H.cyl(g, m.stone, 1.2, 1.2, 0.24, tx, th + 0.05, tz, 8, 0, 0, 0, false);
  H.cyl(g, m.roof, 0.05, 1.28, 3.4, tx, th + 0.17 + 1.7, tz, 8, 0, 0, 0, false);
  H.box(g, m.trim, 0.1, 0.62, 0.1, tx, th + 3.75, tz, 0, 0, 0, false);
}

/** Builds one manor at its spec footprint. Tagged for the ground flush audit before the citadel merge pass. */
export function buildManor(H: MonHelpers, M: KitMats, parent: THREE.Object3D, s: ManorSpec, snowMat?: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  g.position.set(s.x, CITADEL_FLOOR_Y, s.z); g.rotation.y = s.ry;
  groundProp(g, s.kind === 'gothic' ? 'manor-gothic' : 'manor-medieval');
  parent.add(g);
  const m = matsOf(M, snowMat);
  if (s.kind === 'gothic') gothicManor(H, g, m, s);
  else medievalManor(H, g, m, s);
  return g;
}

/** Builds all Vardfjell manors (shared materials, merged into the citadel's existing draw buckets). */
export function buildTownManors(H: MonHelpers, M: KitMats, parent: THREE.Object3D, snowMat?: THREE.Material): void {
  for (const s of MANORS) buildManor(H, M, parent, s, snowMat);
}
