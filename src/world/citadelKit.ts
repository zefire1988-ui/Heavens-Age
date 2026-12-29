// Medieval citadel kit: real castle-town shapes for the nine continent citadels.
// Every piece is built from simple primitives that carry the CC0 stone, slate, timber and rock maps;
// mergeCitadel() then folds all static pieces per material into a handful of draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addLantern, addBrazier, addWindow, type MonHelpers, type BuildMats, type SpinItem } from './buildings';
import { groundProp } from './townGround';

export interface KitMats {
  house: BuildMats;
  wall: THREE.MeshStandardMaterial; stone: THREE.MeshStandardMaterial; roof: THREE.MeshStandardMaterial;
  timber: THREE.MeshStandardMaterial; door: THREE.MeshStandardMaterial; glass: THREE.MeshStandardMaterial;
  iron: THREE.MeshStandardMaterial; trim: THREE.MeshStandardMaterial; glow: THREE.MeshStandardMaterial;
  banner: THREE.MeshStandardMaterial; fire: THREE.MeshStandardMaterial; dark: THREE.MeshStandardMaterial;
  crystal: THREE.MeshStandardMaterial; snow: THREE.MeshStandardMaterial; rock: THREE.MeshStandardMaterial;
  tile: THREE.MeshStandardMaterial; cloth: THREE.MeshStandardMaterial[];
}

export type RoofKind = 'cone' | 'battlement' | 'flat' | 'dome' | 'pyramid' | 'spire' | 'gable' | 'none';

// ---------------- Merge pass: one mesh per material ----------------
export interface CamBox { x: number; y: number; z: number; yaw: number; hx: number; hy: number; hz: number; lx: number; ly: number; lz: number; }
export interface MergeStats { source: number; kept: number; buckets: number; lamps: number; tris: number; }
const _wp = new THREE.Vector3();

function camBoxOf(mesh: THREE.Mesh): CamBox | null {
  const geo = mesh.geometry as THREE.BufferGeometry;
  if (!geo.boundingBox) geo.computeBoundingBox();
  const bb = geo.boundingBox; if (!bb) return null;
  const e = mesh.matrixWorld.elements;
  const yaw = Math.atan2(e[8], e[0]);
  const sx = Math.hypot(e[0], e[1], e[2]), sy = Math.hypot(e[4], e[5], e[6]), sz = Math.hypot(e[8], e[9], e[10]);
  const hx = (bb.max.x - bb.min.x) * 0.5 * sx, hy = (bb.max.y - bb.min.y) * 0.5 * sy, hz = (bb.max.z - bb.min.z) * 0.5 * sz;
  if (!isFinite(hx) || !isFinite(hy) || !isFinite(hz) || hy * 2 < 2.2 || Math.max(hx, hz) < 1.4) return null;
  mesh.getWorldPosition(_wp);
  return { x: _wp.x, y: _wp.y, z: _wp.z, yaw, hx, hy, hz, lx: (bb.max.x + bb.min.x) * 0.5 * sx, ly: (bb.max.y + bb.min.y) * 0.5 * sy, lz: (bb.max.z + bb.min.z) * 0.5 * sz };
}

/**
 * Folds every static mesh under `root` into one mesh per material (position + normal + uv baked in root space).
 * Sprites, decor groups (NPCs, owner banner, holiday), spinning monuments and lamps are handled specially:
 * lamp frames and cores are folded into two shared buckets and the lamp groups keep an empty, audited marker.
 * The camera blocker boxes of the pieces are recorded on the merged meshes so the camera boom still works.
 */
export function mergeCitadel(root: THREE.Group, spin: SpinItem[] = []): MergeStats {
  root.updateMatrixWorld(true);
  const rootInv = root.matrixWorld.clone().invert();
  const spinSet = new Set<THREE.Object3D>(spin.map((s) => s.obj));
  const buckets = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; boxes: CamBox[] }>();
  const drop: THREE.Object3D[] = [];
  const spritesToRemove: THREE.Object3D[] = [];
  const lampGroups = new Set<THREE.Object3D>();
  let source = 0, tris = 0;
  const isSpin = (o: THREE.Object3D): boolean => { let p: THREE.Object3D | null = o; while (p && p !== root) { if (spinSet.has(p) || p.userData.spin) return true; p = p.parent; } return false; };
  const inDecor = (o: THREE.Object3D): boolean => { let p: THREE.Object3D | null = o; while (p && p !== root) { if (p.userData.decor) return true; p = p.parent; } return false; };
  const lampOf = (o: THREE.Object3D): THREE.Object3D | null => { let p: THREE.Object3D | null = o; while (p && p !== root) { if (p.userData.lantern || p.userData.brazier) return p; p = p.parent; } return null; };
  const visit = (o: THREE.Object3D): void => {
    for (const ch of [...o.children]) visit(ch);
    if ((o as THREE.Sprite).isSprite) {
      if (!inDecor(o) && lampOf(o)) spritesToRemove.push(o);
      return;
    }
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (mesh as any).isSkinnedMesh || Array.isArray(mesh.material)) return;
    if (inDecor(o) || isSpin(o)) return;
    const lg = lampOf(o);
    if (lg) lampGroups.add(lg);
    const mat = mesh.material as THREE.Material;
    const geo0 = mesh.geometry as THREE.BufferGeometry;
    const box = camBoxOf(mesh);
    const g = geo0.index ? geo0.toNonIndexed() : geo0.clone();
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    if (!g.attributes.position || !g.attributes.normal || !g.attributes.uv || g.attributes.position.count === 0) { g.dispose(); return; }
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(rootInv, mesh.matrixWorld));
    // Town 4K look: box-project the UVs in citadel space (metres per tile from the material), so long wall, roof
    // and floor faces keep a uniform texel density instead of stretching a 0..1 box face over 200 m.
    const uvM = mat.userData && mat.userData.townUvMetres;
    if (uvM > 0) {
      const p = g.attributes.position as THREE.BufferAttribute, uv = g.attributes.uv as THREE.BufferAttribute;
      const s = 1 / uvM, n = p.count;
      for (let i = 0; i + 2 < n; i += 3) {
        const ax = p.getX(i), ay = p.getY(i), az = p.getZ(i);
        const e1x = p.getX(i + 1) - ax, e1y = p.getY(i + 1) - ay, e1z = p.getZ(i + 1) - az;
        const e2x = p.getX(i + 2) - ax, e2y = p.getY(i + 2) - ay, e2z = p.getZ(i + 2) - az;
        const nx = Math.abs(e1y * e2z - e1z * e2y), ny = Math.abs(e1z * e2x - e1x * e2z), nz = Math.abs(e1x * e2y - e1y * e2x);
        for (let k = 0; k < 3; k++) {
          const j = i + k, x = p.getX(j), y = p.getY(j), z = p.getZ(j);
          if (ny >= nx && ny >= nz) uv.setXY(j, x * s, z * s);
          else if (nx >= nz) uv.setXY(j, z * s, y * s);
          else uv.setXY(j, x * s, y * s);
        }
      }
      uv.needsUpdate = true;
    }
    let b = buckets.get(mat);
    if (!b) { b = { geos: [], boxes: [] }; buckets.set(mat, b); }
    b.geos.push(g);
    if (box) b.boxes.push(box);
    tris += g.attributes.position.count / 3;
    source++;
    drop.push(mesh);
  };
  visit(root);
  for (const m of drop) { m.parent?.remove(m); ((m as THREE.Mesh).geometry as THREE.BufferGeometry).dispose(); }
  for (const s of spritesToRemove) s.parent?.remove(s);
  const st = new THREE.Group(); st.name = 'static'; st.userData.merged = true;
  for (const [mat, b] of buckets) {
    const merged = mergeGeometries(b.geos, false);
    for (const g of b.geos) g.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.userData.merged = true; mesh.userData.noCamBlock = true; mesh.userData.mergedCount = b.geos.length;
    if (b.boxes.length) mesh.userData.camBoxes = b.boxes;
    st.add(mesh);
  }
  root.add(st);
  for (const lg of lampGroups) { lg.userData.lanternMerged = true; for (const c of [...lg.children]) lg.remove(c); }
  let kept = 0; root.traverse((o) => { if ((o as THREE.Mesh).isMesh) kept++; });
  return { source, kept, buckets: buckets.size, lamps: lampGroups.size, tris: Math.round(tris) };
}

// ---------------- Small shared shapes ----------------
export function gableRoof(H: MonHelpers, mat: THREE.Material, ridgeMat: THREE.Material, parent: THREE.Object3D, w: number, d: number, eaveY: number, rise: number, o: { over?: number; overZ?: number; snow?: THREE.Material } = {}): void {
  const over = o.over ?? 0.5, overZ = o.overZ ?? 0.55;
  const half = w / 2 + over, sl = Math.hypot(half, rise) + 0.25, ang = Math.atan2(rise, half);
  for (const sx of [-1, 1]) H.box(parent, mat, sl, 0.28, d + overZ * 2, sx * half / 2, eaveY + rise / 2 + 0.16, 0, 0, 0, -sx * ang);
  H.box(parent, ridgeMat, 0.42, 0.36, d + overZ * 2 + 0.1, 0, eaveY + rise + 0.3, 0, 0, 0, 0, false);
  if (o.snow) for (const sx of [-1, 1]) H.box(parent, o.snow, sl * 0.94, 0.26, d + overZ * 2.05, sx * half / 2, eaveY + rise / 2 + 0.4, 0, 0, 0, -sx * ang, false);
}

/** Crow-stepped gable ends (a real late-medieval stone gable): stepped blocks instead of a flat triangle. */
export function steppedGable(H: MonHelpers, mat: THREE.Material, parent: THREE.Object3D, w: number, d: number, eaveY: number, rise: number): void {
  const steps = 4, fr = [0.86, 0.66, 0.46, 0.24];
  for (const sz of [-1, 1]) for (let k = 0; k < steps; k++) H.box(parent, mat, w * fr[k], rise / steps + 0.04, 0.32, 0, eaveY + (k + 0.5) * rise / steps, sz * (d / 2 - 0.12), 0, 0, 0, false);
}

export function merlonRun(H: MonHelpers, mat: THREE.Material, parent: THREE.Object3D, x0: number, z0: number, x1: number, z1: number, y: number, o: { h?: number; w?: number; gap?: number; t?: number; base?: number } = {}): void {
  const h = o.h ?? 1.1, w = o.w ?? 1.05, gap = o.gap ?? 0.9, t = o.t ?? 0.55, base = o.base ?? 0.45;
  const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz); if (len < 0.01) return;
  const ang = Math.atan2(-dz, dx), ux = dx / len, uz = dz / len, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
  if (base > 0) H.box(parent, mat, len, base, t + 0.14, mx, y + base / 2, mz, ang);
  const step = w + gap, n = Math.max(1, Math.floor((len + gap) / step)), start = -(n - 1) * step / 2;
  for (let i = 0; i < n; i++) { const d = start + i * step; H.box(parent, mat, w, h, t, mx + ux * d, y + base + h / 2, mz + uz * d, ang); }
}

export function ringMerlons(H: MonHelpers, mat: THREE.Material, parent: THREE.Object3D, cx: number, cz: number, r: number, y: number, count: number, o: { h?: number; w?: number; gap?: number; t?: number; base?: number; seg?: number } = {}): void {
  const h = o.h ?? 1.05, w = o.w ?? 1.0, t = o.t ?? 0.5, base = o.base ?? 0.5, seg = o.seg ?? Math.max(10, count);
  if (base > 0) H.cyl(parent, mat, r, r, base, cx, y + base / 2, cz, seg);
  for (let i = 0; i < count; i++) { const a = (i / count) * Math.PI * 2; H.box(parent, mat, w, h, t, cx + Math.cos(a) * r, y + base + h / 2, cz + Math.sin(a) * r, Math.PI / 2 - a); }
}

export function squareMerlons(H: MonHelpers, mat: THREE.Material, parent: THREE.Object3D, cx: number, cz: number, w: number, d: number, y: number, o: { h?: number; w?: number; gap?: number; t?: number; base?: number } = {}): void {
  const hw = w / 2, hd = d / 2;
  merlonRun(H, mat, parent, cx - hw, cz + hd, cx + hw, cz + hd, y, o);
  merlonRun(H, mat, parent, cx - hw, cz - hd, cx + hw, cz - hd, y, o);
  merlonRun(H, mat, parent, cx - hw, cz - hd, cx - hw, cz + hd, y, { ...o, base: 0 });
  merlonRun(H, mat, parent, cx + hw, cz - hd, cx + hw, cz + hd, y, { ...o, base: 0 });
}

/** A dome with drum and gold finial (desert and palace citadels). */
export function dome(H: MonHelpers, M: KitMats, parent: THREE.Object3D, mat: THREE.Material, cx: number, y: number, cz: number, r: number, o: { squash?: number; finial?: boolean; drumMat?: THREE.Material } = {}): number {
  H.cyl(parent, o.drumMat ?? M.stone, r * 0.9, r, 1.3, cx, y + 0.65, cz, 16);
  H.cyl(parent, M.stone, r * 0.98, r * 0.98, 0.26, cx, y + 1.4, cz, 16);
  H.sphere(parent, mat, r, cx, y + 1.4, cz, 1, o.squash ?? 0.92, 1);
  const top = y + 1.4 + r * (o.squash ?? 0.92);
  if (o.finial !== false) { H.cyl(parent, M.trim, 0.09, 0.18, 1.5, cx, top + 0.55, cz, 6, 0, 0, 0, false); H.sphere(parent, M.trim, 0.24, cx, top + 1.35, cz, 1, 1, 1, false); }
  return top + 1.5;
}

// ---------------- Towers ----------------
export interface RoundTowerOpts {
  r: number; h: number; baseY?: number; roof?: RoofKind; roofH?: number; roofMat?: THREE.Material;
  machicolation?: boolean; seg?: number; slits?: number; bands?: number; plinth?: boolean;
  wallMat?: THREE.Material; stoneMat?: THREE.Material; trimMat?: THREE.Material; crystalMat?: THREE.Material;
  taper?: number; // radius multiplier at the top (mud-brick kasbah towers)
}
export function towerRound(H: MonHelpers, M: KitMats, parent: THREE.Object3D, cx: number, cz: number, o: RoundTowerOpts): number {
  const r = o.r, h = o.h, seg = o.seg ?? 12, wall = o.wallMat ?? M.wall, stone = o.stoneMat ?? M.stone, roofMat = o.roofMat ?? M.roof;
  const taper = o.taper ?? 0.94;
  let y = o.baseY ?? 0, topR = r * taper;
  const pl = o.plinth === false ? 0 : Math.min(2.4, Math.max(1.1, h * 0.12));
  if (pl > 0) { H.cyl(parent, stone, r * 1.0, r * 1.24, pl, cx, y + pl / 2, cz, seg); y += pl; }
  const sh = h - pl;
  H.cyl(parent, wall, topR, r, sh, cx, y + sh / 2, cz, seg); y += sh;
  const bands = o.bands ?? 2;
  for (let b = 1; b <= bands; b++) { const rr = r + (topR - r) * ((b) / (bands + 1)); H.cyl(parent, stone, rr + 0.14, rr + 0.14, 0.3, cx, y - sh + sh * b / (bands + 1), cz, seg); }
  const slits = o.slits ?? 4;
  for (let i = 0; i < slits; i++) {
    const a = (i / slits) * Math.PI * 2 + 0.5, rr = (r + topR) * 0.49;
    H.box(parent, M.dark, 0.28, 1.7, 0.42, cx + Math.cos(a) * rr, y - sh * (0.32 + (i % 2) * 0.28), cz + Math.sin(a) * rr, Math.PI / 2 - a, 0, 0, false);
  }
  if (o.machicolation) {
    const mr = topR * 1.2;
    H.cyl(parent, stone, mr, topR * 1.0, 1.05, cx, y + 0.5, cz, seg);
    for (let i = 0; i < Math.min(10, seg); i++) { const a = (i / Math.min(10, seg)) * Math.PI * 2; H.box(parent, stone, 0.36, 0.72, 0.55, cx + Math.cos(a) * topR * 1.07, y - 0.1, cz + Math.sin(a) * topR * 1.07, Math.PI / 2 - a, 0, 0, false); }
    y += 1.0; topR = mr;
  }
  const roof = o.roof ?? 'battlement';
  if (roof === 'cone' || roof === 'spire') {
    const rh = o.roofH ?? r * 2.2;
    H.cyl(parent, stone, topR + 0.3, topR + 0.12, 0.5, cx, y + 0.25, cz, seg);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(topR * 1.2, rh, seg), roofMat); cone.position.set(cx, y + 0.45 + rh / 2, cz); cone.castShadow = true; cone.receiveShadow = true; parent.add(cone);
    H.cyl(parent, M.iron, 0.05, 0.11, 1.5, cx, y + 0.5 + rh + 0.6, cz, 6, 0, 0, 0, false);
    H.sphere(parent, o.trimMat ?? M.trim, 0.2, cx, y + 1.4 + rh, cz, 1, 1, 1, false);
    return y + 0.5 + rh + 1.4;
  }
  if (roof === 'dome') { const ty = dome(H, M, parent, roofMat, cx, y, cz, topR * 1.04, { drumMat: stone }); return ty; }
  if (roof === 'flat') { ringMerlons(H, stone, parent, cx, cz, topR - 0.2, y, Math.max(8, Math.round(topR * 2.6)), { h: 0.8, w: 0.85, gap: 0.65, t: 0.45, base: 0.4 }); return y + 1.2; }
  ringMerlons(H, stone, parent, cx, cz, topR - 0.2, y, Math.max(8, Math.round(topR * 2.8)), { h: 1.0, w: 1.0, t: 0.5, base: 0.46 });
  return y + 1.5;
}

export interface SquareTowerOpts {
  w: number; d?: number; h: number; baseY?: number; roof?: RoofKind; roofH?: number; roofMat?: THREE.Material;
  machicolation?: boolean; quoins?: boolean; slits?: boolean; plinth?: boolean; bands?: number;
  wallMat?: THREE.Material; stoneMat?: THREE.Material; trimMat?: THREE.Material;
}
export function towerSquare(H: MonHelpers, M: KitMats, parent: THREE.Object3D, cx: number, cz: number, o: SquareTowerOpts): number {
  const w = o.w, d = o.d ?? o.w, h = o.h, wall = o.wallMat ?? M.wall, stone = o.stoneMat ?? M.stone, roofMat = o.roofMat ?? M.roof;
  let y = o.baseY ?? 0, tw = w, td = d;
  const pl = o.plinth === false ? 0 : Math.min(2.4, Math.max(1.2, h * 0.12));
  if (pl > 0) { H.box(parent, stone, w + 1.2, pl + 0.4, d + 1.2, cx, y + (pl - 0.4) / 2, cz); y += pl; }
  const sh = h - pl;
  H.box(parent, wall, w, sh, d, cx, y + sh / 2, cz); y += sh;
  if (o.quoins !== false) {
    const rows = Math.max(2, Math.floor(sh / 1.9));
    for (let k = 0; k < rows; k++) for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const longX = k % 2 === 0;
      H.box(parent, stone, longX ? 0.95 : 0.5, 0.78, longX ? 0.5 : 0.95, cx + sx * (w / 2 - (longX ? 0.36 : 0.2)), y - sh + 0.7 + k * (sh / rows), cz + sz * (d / 2 - (longX ? 0.2 : 0.36)), 0, 0, 0, false);
    }
  }
  const bands = o.bands ?? 2;
  for (let b = 1; b <= bands; b++) H.box(parent, stone, w + 0.26, 0.3, d + 0.26, cx, y - sh + sh * b / (bands + 1), cz);
  if (o.slits !== false) {
    for (const sz of [-1, 1]) H.box(parent, M.dark, 0.28, 1.7, 0.4, cx, y - sh * 0.62, cz + sz * (d / 2), 0, 0, 0, false);
    for (const sx of [-1, 1]) H.box(parent, M.dark, 0.4, 1.7, 0.28, cx + sx * (w / 2), y - sh * 0.4, cz, 0, 0, 0, false);
  }
  if (o.machicolation) {
    H.box(parent, stone, w + 1.1, 1.0, d + 1.1, cx, y + 0.45, cz);
    for (const sz of [-1, 1]) for (let k = -2; k <= 2; k++) H.box(parent, stone, 0.42, 0.7, 0.6, cx + k * w * 0.22, y - 0.1, cz + sz * (d / 2 + 0.5), 0, 0, 0, false);
    y += 0.95; tw = w + 1.1; td = d + 1.1;
  }
  const roof = o.roof ?? 'battlement';
  const hw = tw / 2, hd = td / 2;
  if (roof === 'pyramid' || roof === 'spire') {
    const rh = o.roofH ?? Math.max(tw, td) * 0.95;
    H.box(parent, stone, tw + 0.5, 0.45, td + 0.5, cx, y + 0.22, cz);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(Math.SQRT1_2 * (tw + 0.7), rh, 4), roofMat); cone.rotation.y = Math.PI / 4; cone.position.set(cx, y + 0.4 + rh / 2, cz); cone.castShadow = true; cone.receiveShadow = true; parent.add(cone);
    H.cyl(parent, M.iron, 0.05, 0.11, 1.5, cx, y + 0.5 + rh + 0.6, cz, 6, 0, 0, 0, false);
    H.sphere(parent, o.trimMat ?? M.trim, 0.2, cx, y + 1.4 + rh, cz, 1, 1, 1, false);
    return y + 0.4 + rh + 1.4;
  }
  if (roof === 'gable') {
    const rh = o.roofH ?? tw * 0.55;
    gableRoof(H, roofMat, M.timber, parent, tw, td, y + 0.1, rh, { over: 0.4, overZ: 0.45 });
    return y + 0.1 + rh + 0.5;
  }
  if (roof === 'dome') return dome(H, M, parent, roofMat, cx, y, cz, Math.min(tw, td) * 0.5, { drumMat: stone });
  squareMerlons(H, stone, parent, cx, cz, tw - 0.4, td - 0.4, y, { h: roof === 'flat' ? 0.8 : 1.05, w: roof === 'flat' ? 0.85 : 1.0, gap: roof === 'flat' ? 0.65 : 0.9, t: 0.5, base: 0.46 });
  return y + (roof === 'flat' ? 1.3 : 1.55);
}

// ---------------- Curtain wall ring ----------------
export function curtainRing(H: MonHelpers, M: KitMats, parent: THREE.Object3D, o: { R: number; segs: number; gapHalf: number; h: number; gaps?: number[]; t?: number; baseH?: number; merlonH?: number; slits?: boolean; buttress?: boolean; wallMat?: THREE.Material; stoneMat?: THREE.Material }): void {
  const t = o.t ?? 2.4, baseH = o.baseH ?? 1.5, R = o.R, step = Math.PI * 2 / o.segs;
  const wall = o.wallMat ?? M.wall, stone = o.stoneMat ?? M.stone;
  const gaps = o.gaps ?? [Math.PI / 2];
  for (let i = 0; i < o.segs; i++) {
    const a = (i + 0.5) * step;
    let skip = false;
    for (let g = 0; g < gaps.length; g++) {
      let da = Math.abs(a - gaps[g]); if (da > Math.PI) da = Math.PI * 2 - da;
      if (da < o.gapHalf) { skip = true; break; }
    }
    if (skip) continue;
    const cx = Math.cos(a) * R, cz = Math.sin(a) * R, ang = Math.PI / 2 - a;
    const ox = Math.cos(a), oz = Math.sin(a), tx = -Math.sin(a), tz = Math.cos(a);
    const chord = 2 * R * Math.sin(step / 2) + 0.4, half = chord / 2 - 0.35;
    // battered stone base (below floor up to the base course)
    H.box(parent, stone, chord, baseH + 1.4, t + 1.3, cx, (baseH - 1.4) / 2, cz, ang);
    // wall body
    H.box(parent, wall, chord, o.h - baseH, t, cx, baseH + (o.h - baseH) / 2, cz, ang);
    // string course under the parapet
    H.box(parent, stone, chord + 0.15, 0.4, t + 0.42, cx, o.h - 0.15, cz, ang);
    // merlons along the outer edge
    const ex = cx + ox * (t / 2 - 0.22), ez = cz + oz * (t / 2 - 0.22);
    merlonRun(H, stone, parent, ex - tx * half, ez - tz * half, ex + tx * half, ez + tz * half, o.h, { h: o.merlonH ?? 1.05, base: 0.42, t: 0.55 });
    if (o.slits) for (const k of [-0.27, 0.27]) H.box(parent, M.dark, 0.26, 1.6, 0.4, cx + tx * chord * k + ox * (t / 2), o.h * 0.56, cz + tz * chord * k + oz * (t / 2), ang, 0, 0, false);
    if (o.buttress && i % 2 === 0) {
      H.box(parent, stone, 1.0, o.h - baseH - 1.2, 1.5, cx + ox * (t / 2 + 0.65), baseH + (o.h - baseH - 1.2) / 2, cz + oz * (t / 2 + 0.65), ang);
      H.box(parent, stone, 1.1, 1.0, 1.1, cx + ox * (t / 2 + 0.5), o.h - 1.1, cz + oz * (t / 2 + 0.5), ang, 0.5, 0, false);
    }
  }
}

// ---------------- Gatehouse ----------------
export interface GateOpts {
  halfBlock: number; blockH: number; depth?: number; ow?: number; ah?: number;
  towerType: 'round' | 'square'; towerGap: number; towerR?: number; towerW?: number; towerH: number;
  towerRoof?: RoofKind; towerRoofH?: number; roofMat?: THREE.Material; lanternColor?: number;
  mach?: boolean; banners?: boolean; braziers?: boolean; portcullis?: boolean; archShape?: 'round' | 'pointed';
  wallMat?: THREE.Material; stoneMat?: THREE.Material; archMat?: THREE.Material; towerWallMat?: THREE.Material; towerStoneMat?: THREE.Material;
  towerQuoins?: boolean; towerMach?: boolean;
}
export function gateBlock(H: MonHelpers, M: KitMats, parent: THREE.Object3D, o: GateOpts): { topY: number; towers: number[] } {
  const wall = o.wallMat ?? M.wall, stone = o.stoneMat ?? M.stone, arch = o.archMat ?? stone, roofMat = o.roofMat ?? M.roof;
  const D = o.depth ?? 5.6, hb = o.halfBlock, bh = o.blockH, OW = o.ow ?? 4.2, ah = o.ah ?? 8.2;
  // Foundation course under the two side piers only: the passage |x| < OW stays completely open and flush
  // with the floor (a full-width course used to fill the archway with a stone block).
  const pw = hb - OW;
  for (const sx of [-1, 1]) H.box(parent, stone, pw + 0.6, 2.2, D + 1.2, sx * (OW + (pw + 0.6) / 2), -0.3, 0);
  // side piers
  for (const sx of [-1, 1]) H.box(parent, wall, pw, bh - 0.8, D, sx * (OW + pw / 2), 0.8 + (bh - 0.8) / 2, 0);
  // quoin stacks on the outer corners of the gate block
  for (const sx of [-1, 1]) for (let k = 0; k < 4; k++) H.box(parent, stone, k % 2 ? 0.95 : 0.6, 0.8, 0.34, sx * (hb - (k % 2 ? 0.48 : 0.3)), 1.8 + k * 1.9, D / 2 + 0.03, 0, 0, 0, false);
  // stepped arch infill above the springing (the voussoir ring below covers the steps)
  if (o.archShape === 'pointed') {
    const N = 7, rise = OW * 1.25, spring = ah - 1.0;
    for (let k = 0; k < N; k++) {
      const t = (k + 0.5) / N, yc = spring + t * rise, w = OW * Math.pow(1 - t, 0.72);
      const fw = OW - w;
      if (fw > 0.05) for (const sx of [-1, 1]) H.box(parent, wall, fw + 0.02, rise / N + 0.03, D, sx * (w + fw / 2), yc, 0);
    }
    H.box(parent, wall, hb * 2, Math.max(0.2, bh - (spring + rise)), D, 0, spring + rise + Math.max(0.2, bh - (spring + rise)) / 2, 0);
    // pointed arch ring: two arcs of voussoirs
    const vn = 6;
    for (const sx of [-1, 1]) for (let i = 0; i < vn; i++) {
      const t = (i + 0.5) / vn, y = spring + t * (rise * 0.92), x = sx * (OW * Math.pow(1 - t, 0.72) + 0.42), rz = sx * (0.85 - t * 0.45);
      H.box(parent, arch, 1.55, 0.9, D + 0.44, x, y, 0, 0, 0, rz, false);
    }
    H.box(parent, arch, 0.7, 1.1, D + 0.6, 0, spring + rise * 0.96, 0, 0, 0, 0, false);
  } else {
    const N = 6, dh = OW / N;
    for (let k = 0; k < N; k++) {
      const yc = ah + (k + 0.5) * dh, w = Math.sqrt(Math.max(0, OW * OW - ((k + 0.5) * dh) ** 2)), fw = OW - w;
      if (fw > 0.05) for (const sx of [-1, 1]) H.box(parent, wall, fw + 0.02, dh + 0.03, D, sx * (w + fw / 2), yc, 0);
    }
    H.box(parent, wall, hb * 2, Math.max(0.2, bh - (ah + OW)), D, 0, ah + OW + Math.max(0.2, bh - (ah + OW)) / 2, 0);
    const vn = 9, vr = OW + 0.42;
    for (let i = 0; i < vn; i++) { const t = (i + 0.5) / vn * Math.PI; H.box(parent, arch, 1.72, 0.98, D + 0.42, Math.cos(t) * vr, ah + Math.sin(t) * vr, 0, 0, 0, t - Math.PI / 2, false); }
    H.box(parent, arch, 0.8, 1.3, D + 0.65, 0, ah + vr, 0, 0, 0, 0, false);
  }
  // imposts at the springing and stone jambs
  for (const sx of [-1, 1]) {
    H.box(parent, arch, 1.0, 0.5, D + 0.6, sx * (OW + 0.25), ah - 0.2, 0, 0, 0, 0, false);
    for (let k = 0; k < 4; k++) H.box(parent, stone, 0.7, 1.35, 0.4, sx * (OW - 0.05), 0.9 + k * 1.9, D / 2 + 0.02, 0, 0, 0, false);
  }
  // raised portcullis: iron grid with pointed teeth
  if (o.portcullis !== false) {
    const py = ah - 1.9;
    for (let k = -3; k <= 3; k++) {
      const bx = k * (OW - 0.5) / 3.5;
      H.box(parent, M.iron, 0.15, 3.5, 0.15, bx, py + 1.75, 0, 0, 0, 0, false);
      H.box(parent, M.iron, 0.26, 0.34, 0.2, bx, py - 0.14, 0, 0, 0, Math.PI / 4, false);
    }
    for (let h = 0; h < 3; h++) H.box(parent, M.iron, OW * 1.86, 0.15, 0.15, 0, py + 0.55 + h * 1.2, 0, 0, 0, 0, false);
  }
  // machicolation: projecting stone gallery on corbels above the arch
  let y = bh;
  if (o.mach !== false) {
    H.box(parent, stone, hb * 2 + 0.9, 0.95, D + 1.1, 0, bh + 0.3, 0);
    for (const sx of [-1, 1]) for (let k = 0; k < 5; k++) H.box(parent, stone, 0.44, 0.72, 0.6, sx * (hb + 0.32), bh - 0.2, -D / 2 + 0.6 + k * ((D - 1.2) / 4), 0, 0, 0, false);
    for (let k = -3; k <= 3; k++) H.box(parent, stone, 0.44, 0.72, 0.6, k * hb * 0.3, bh - 0.2, D / 2 + 0.48, 0, 0, 0, false);
    y = bh + 0.78;
  }
  squareMerlons(H, stone, parent, 0, 0, hb * 2 + 0.9, D + 1.1, y, { h: 1.05, w: 1.05, gap: 0.9, t: 0.5, base: 0.28 });
  const topY = y + 1.35;
  // banner poles on the gate top
  if (o.banners !== false) for (const sx of [-1, 1]) {
    H.cyl(parent, M.dark, 0.09, 0.13, 5.2, sx * hb * 0.55, topY + 1.6, 0, 6);
    H.box(parent, M.banner, 0.14, 2.6, 1.5, sx * hb * 0.55, topY + 3.1, 0.85, 0, 0, 0, false);
    H.box(parent, M.trim, 0.2, 0.26, 1.7, sx * hb * 0.55, topY + 4.45, 0.85, 0, 0, 0, false);
  }
  // hanging lanterns beside the arch
  const lanternColor = o.lanternColor ?? 0xffc878;
  for (const sx of [-1, 1]) {
    const lx = sx * (OW + pw * 0.52);
    H.box(parent, M.iron, 0.1, 0.1, 0.85, lx, ah + 0.75, D / 2 + 0.4, 0, 0, 0, false);
    addLantern(parent, H, lx, ah + 0.15, D / 2 + 0.78, 1.5, lanternColor);
  }
  // twin gate towers
  const towers: number[] = [];
  for (const sx of [-1, 1]) {
    const tx = sx * o.towerGap;
    const common = { h: o.towerH, baseY: -0.6, roof: o.towerRoof ?? 'cone' as RoofKind, roofH: o.towerRoofH, roofMat, wallMat: o.towerWallMat ?? wall, stoneMat: o.towerStoneMat ?? stone };
    const ty = o.towerType === 'round'
      ? towerRound(H, M, parent, tx, 0, { ...common, r: o.towerR ?? 4.4, machicolation: o.towerMach !== false, slits: 5, bands: 3 })
      : towerSquare(H, M, parent, tx, 0, { ...common, w: o.towerW ?? 8.8, machicolation: o.towerMach !== false, quoins: o.towerQuoins !== false });
    towers.push(ty);
    const face = o.towerType === 'round' ? (o.towerR ?? 4.4) * 0.96 : (o.towerW ?? 8.8) * 0.5;
    addLantern(parent, H, tx - sx * face * 0.35, o.towerH * 0.6, face + 0.4, 1.45, lanternColor);
  }
  if (o.braziers !== false) for (const sx of [-1, 1]) addBrazier(parent, H, sx * (OW + pw * 0.55), 0, D / 2 + 2.0, 1.3, 0xffb060);
  return { topY, towers };
}

/** Iron chain sagging between two points (harbour chain gate). */
export function chainSpan(H: MonHelpers, mat: THREE.Material, parent: THREE.Object3D, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, sag: number, n = 14): void {
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, t2 = (i + 1.5) / n;
    const p = (u: number): [number, number, number] => [x0 + (x1 - x0) * u, y0 + (y1 - y0) * u - sag * Math.sin(Math.PI * u), z0 + (z1 - z0) * u];
    const a = p(t), b = p(Math.min(1, t2));
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = Math.hypot(dx, dy, dz);
    const m = H.box(parent, mat, 0.16, len * 1.08, 0.16, a[0], a[1], a[2], 0, 0, 0, false);
    m.rotation.set(Math.atan2(dz, dy) * -1, 0, Math.atan2(dx, dy));
    if (i % 2 === 0) H.box(parent, mat, 0.34, 0.2, 0.34, a[0], a[1], a[2], 0, 0, 0, false);
  }
}

/** Arcane floating ring: a torus that slowly turns above the citadel. */
export function floatRing(M: KitMats, parent: THREE.Object3D, r: number, tube: number, x: number, y: number, z: number, spin: SpinItem[], mat?: THREE.Material): void {
  const ring = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 8, 28), mat ?? M.crystal);
  ring.position.set(x, y, z); ring.rotation.set(0.42, 0.3, 0.16); ring.userData.spin = true; ring.castShadow = false;
  parent.add(ring);
  spin.push({ obj: ring, sx: 0.02, sy: 0.2, sz: 0, baseY: y, bob: 0.8 });
}

// ---------------- Keep / donjon ----------------
export interface KeepOpts {
  shape: 'square' | 'round' | 'tapered'; w: number; d?: number; h: number; roof: RoofKind; roofH?: number; roofMat?: THREE.Material;
  machicolation?: boolean; cornerTurrets?: boolean; bandEvery?: number; lanternColor?: number; baseY?: number;
  wallMat?: THREE.Material; stoneMat?: THREE.Material; towerR?: number; crystalMat?: THREE.Material; roofIce?: boolean;
}
export function keepTower(H: MonHelpers, M: KitMats, parent: THREE.Object3D, cx: number, cz: number, o: KeepOpts): number {
  const roofMat = o.roofMat ?? M.roof, wall = o.wallMat ?? M.wall, stone = o.stoneMat ?? M.stone;
  let topY = 0;
  if (o.shape === 'round') {
    topY = towerRound(H, M, parent, cx, cz, { r: o.towerR ?? o.w / 2, h: o.h, baseY: o.baseY ?? -0.4, roof: o.roof, roofH: o.roofH ?? o.w * 0.9, roofMat, machicolation: o.machicolation !== false, slits: 7, bands: 4, wallMat: wall, stoneMat: stone, seg: 14 });
  } else if (o.shape === 'tapered') {
    const d = o.d ?? o.w; const base = o.baseY ?? -0.4;
    H.box(parent, stone, o.w + 1.6, 2.4, d + 1.6, cx, base + 1.0, cz);
    // slightly tapering mud-brick shaft (4-sided, rotated to face the axes)
    H.cyl(parent, wall, o.w * 0.43 * Math.SQRT2, o.w * 0.5 * Math.SQRT2, o.h, cx, base + 1.8 + o.h / 2, cz, 4, 0, Math.PI / 4);
    for (let k = 0; k < 3; k++) { const f = 0.45 + k * 0.28; H.cyl(parent, stone, (o.w * (0.5 - 0.07 * f)) * Math.SQRT2 + 0.2, (o.w * (0.5 - 0.07 * f)) * Math.SQRT2 + 0.2, 0.34, cx, base + 1.8 + o.h * f, cz, 4, 0, Math.PI / 4); }
    const ty = base + 1.8 + o.h;
    const tw = o.w * 0.86;
    H.box(parent, stone, tw + 0.5, 0.6, tw + 0.5, cx, ty + 0.3, cz);
    squareMerlons(H, stone, parent, cx, cz, tw + 0.1, tw + 0.1, ty + 0.6, { h: 0.95, w: 0.95, gap: 0.8, t: 0.5, base: 0, seg: 8 } as any);
    for (const sz of [-1, 1]) H.box(parent, M.dark, 0.3, 1.8, 0.4, cx, ty - o.h * 0.35, cz + sz * (tw / 2 - 0.3), 0, 0, 0, false);
    topY = ty + 2.0;
    if (o.roof === 'dome') { topY = dome(H, M, parent, roofMat, cx, ty + 0.6, cz, tw * 0.3, { drumMat: stone }); }
  } else {
    const w = o.w, d = o.d ?? o.w;
    topY = towerSquare(H, M, parent, cx, cz, { w, d, h: o.h, baseY: o.baseY ?? -0.4, roof: o.roof, roofH: o.roofH, roofMat, machicolation: o.machicolation !== false, quoins: true, slits: true, bands: Math.max(3, o.bandEvery ?? 4), wallMat: wall, stoneMat: stone, trimMat: M.trim });
    if (o.cornerTurrets) for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const tr = 2.2;
      H.cyl(parent, wall, tr * 0.92, tr, o.h + 3.5, cx + sx * (w / 2 + 0.2), (o.h + 3.5) / 2 - 0.4, cz + sz * (d / 2 + 0.2), 10);
      H.cyl(parent, stone, tr * 1.16, tr * 1.0, 1.0, cx + sx * (w / 2 + 0.2), o.h + 3.0, cz + sz * (d / 2 + 0.2), 10);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(tr * 1.25, o.roofH ? o.roofH * 0.62 : 4.4, 10), roofMat); cone.position.set(cx + sx * (w / 2 + 0.2), o.h + 3.5 + (o.roofH ? o.roofH * 0.31 : 2.2), cz + sz * (d / 2 + 0.2)); cone.castShadow = true; cone.receiveShadow = true; parent.add(cone);
    }
  }
  // door on the south face with an arched head, step and two lanterns
  const fz = cz + (o.shape === 'round' ? (o.towerR ?? o.w / 2) * 0.94 : o.shape === 'tapered' ? (o.w * 0.47) : (o.d ?? o.w) / 2);
  const dw = Math.min(3.0, o.w * 0.24), dh = Math.min(4.4, o.h * 0.26);
  for (const sx of [-1, 1]) H.box(parent, stone, 0.42, dh + 0.2, 0.7, cx + sx * (dw / 2 + 0.2), dh / 2 + 0.2, fz + 0.28);
  H.box(parent, stone, dw + 1.2, 0.5, 0.8, cx, dh + 0.42, fz + 0.3, 0, 0, 0, false);
  for (let k = 0; k < 4; k++) { const t = (k + 0.5) / 4 * Math.PI; H.box(parent, stone, 0.72, 0.52, 0.72, cx + Math.cos(t) * (dw / 2 + 0.2), dh + 0.72 + Math.sin(t) * 0.85, fz + 0.28, 0, 0, t - Math.PI / 2, false); }
  for (const sx of [-1, 1]) H.box(parent, M.door, dw / 2 - 0.03, dh, 0.16, cx + sx * dw / 4, dh / 2 + 0.2, fz + 0.06, 0, 0, 0, false);
  for (const k of [0.3, 0.68]) H.box(parent, M.iron, dw - 0.16, 0.11, 0.06, cx, dh * k + 0.2, fz + 0.16, 0, 0, 0, false);
  H.box(parent, stone, dw + 1.4, 0.26, 0.9, cx, 0.13, fz + 0.9);
  for (const sx of [-1, 1]) addLantern(parent, H, cx + sx * (dw / 2 + 1.25), dh * 0.82, fz + 0.62, 1.05, o.lanternColor ?? 0xffc878);
  // label banner above the door
  H.cyl(parent, M.dark, 0.08, 0.12, 4.2, cx + dw * 0.9, dh + 1.9, fz + 0.5, 6);
  H.box(parent, M.banner, 0.12, 2.2, 1.3, cx + dw * 0.9, dh + 3.0, fz + 1.15, 0, 0, 0, false);
  // a row of gable windows high on the keep
  for (const sx of [-1, 1]) { H.box(parent, M.glass, 0.8, 1.7, 0.2, cx + sx * o.w * 0.2, o.h * 0.72, fz + 0.03, 0, 0, 0, false); H.box(parent, stone, 1.15, 0.18, 0.34, cx + sx * o.w * 0.2, o.h * 0.72 - 0.98, fz + 0.06, 0, 0, 0, false); }
  return topY;
}

// ---------------- Chapel with bell tower ----------------
export interface ChapelOpts { w: number; d: number; h: number; tower: 'spire' | 'belfry' | 'none'; towerH?: number; spireH?: number; roofMat?: THREE.Material; snowMat?: THREE.Material; bell?: boolean; lanternColor?: number; }
export function chapel(H: MonHelpers, M: KitMats, parent: THREE.Object3D, cx: number, cz: number, ry: number, o: ChapelOpts): number {
  const g = new THREE.Group(); g.position.set(cx, 0, cz); g.rotation.y = ry; parent.add(g);
  const w = o.w, d = o.d, h = o.h, roofMat = o.roofMat ?? M.roof;
  const eaveY = o.tower === 'spire' ? h : 0.9 + h;
  H.box(g, M.stone, w + 1.0, 1.5, d + 1.0, 0, 0.2, 0);
  H.box(g, M.wall, w, eaveY - 0.8, d, 0, 0.8 + (eaveY - 0.8) / 2, 0);
  // corner quoins and a stone plinth course
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (let k = 0; k < 3; k++) H.box(g, M.stone, k % 2 ? 0.7 : 0.42, 0.62, k % 2 ? 0.42 : 0.7, sx * (w / 2 - (k % 2 ? 0.3 : 0.14)), 1.2 + k * 1.55, sz * (d / 2 - (k % 2 ? 0.14 : 0.3)), 0, 0, 0, false);
  // buttresses with sloping caps
  for (const sx of [-1, 1]) for (const bz of [-d * 0.3, 0, d * 0.3]) {
    H.box(g, M.stone, 0.72, eaveY - 2.8, 1.05, sx * (w / 2 + 0.4), 1.0 + (eaveY - 2.8) / 2, bz);
    H.box(g, M.stone, 0.7, 1.1, 1.0, sx * (w / 2 + 0.34), eaveY - 1.3, bz, 0, 0, sx * 0.5, false);
  }
  // steep gable roof with stepped gables
  const rise = w * 0.68;
  gableRoof(H, roofMat, M.timber, g, w, d, eaveY, rise, { over: 0.45, overZ: 0.5, snow: o.snowMat });
  steppedGable(H, M.wall, g, w, d, eaveY, rise);
  // lancet windows on both sides (dark glass with stone sill and hood)
  for (const sx of [-1, 1]) for (const wz of [-d * 0.28, 0.2, d * 0.3]) {
    H.box(g, M.glass, 0.18, 2.3, 0.5, sx * (w / 2 + 0.02), eaveY - 2.0, wz, 0, 0, 0, false);
    H.box(g, M.stone, 0.34, 0.16, 0.82, sx * (w / 2 + 0.06), eaveY - 3.22, wz, 0, 0, 0, false);
    H.box(g, M.stone, 0.3, 0.18, 0.78, sx * (w / 2 + 0.05), eaveY - 0.82, wz, 0, 0, 0, false);
  }
  // front rose window and arched door
  const fz = d / 2;
  H.cyl(g, M.stone, 0.82, 0.82, 0.24, 0, eaveY - 1.1, fz + 0.02, 10, Math.PI / 2);
  H.cyl(g, M.glass, 0.56, 0.56, 0.2, 0, eaveY - 1.1, fz + 0.12, 10, Math.PI / 2);
  const dw = 2.0, dh = 3.0;
  for (const sx of [-1, 1]) H.box(g, M.stone, 0.36, dh + 0.1, 0.6, sx * (dw / 2 + 0.18), 0.8 + dh / 2, fz + 0.14);
  for (let k = 0; k < 5; k++) { const t = (k + 0.5) / 5 * Math.PI; H.box(g, M.stone, 0.8, 0.42, 0.62, Math.cos(t) * (dw / 2 + 0.2), 0.8 + dh + Math.sin(t) * (dw / 2 + 0.2), fz + 0.14, 0, 0, t - Math.PI / 2, false); }
  for (const sx of [-1, 1]) H.box(g, M.door, dw / 2 - 0.03, dh, 0.14, sx * dw / 4, 0.8 + dh / 2, fz + 0.03, 0, 0, 0, false);
  for (const k of [0.3, 0.68]) H.box(g, M.iron, dw - 0.14, 0.1, 0.05, 0, 0.8 + dh * k, fz + 0.11, 0, 0, 0, false);
  H.box(g, M.stone, dw + 1.3, 0.24, 0.85, 0, 0.12, fz + 0.75);
  for (const sx of [-1, 1]) addLantern(g, H, sx * (dw / 2 + 1.05), 3.9, fz + 0.52, 1.0, o.lanternColor ?? 0xffc878);

  let top = eaveY + rise + 0.6;
  if (o.tower === 'spire' || o.tower === 'belfry') {
    const th = o.towerH ?? 10, tw = 3.4, tx = w / 2 + 1.1, tz = d / 2 - 1.4;
    const belfry = o.tower === 'belfry';
    const sTop = belfry ? th - 2.2 : th;
    H.box(g, M.stone, tw + 0.9, 1.6, tw + 0.9, tx, 0.2, tz);
    H.box(g, M.wall, tw, sTop - 0.8, tw, tx, 0.8 + (sTop - 0.8) / 2, tz);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (let k = 0; k < Math.floor((sTop - 1) / 2.2); k++) H.box(g, M.stone, k % 2 ? 0.62 : 0.4, 0.7, k % 2 ? 0.4 : 0.62, tx + sx * (tw / 2 - (k % 2 ? 0.25 : 0.16)), 1.6 + k * 2.2, tz + sz * (tw / 2 - (k % 2 ? 0.16 : 0.25)), 0, 0, 0, false);
    H.box(g, M.stone, tw + 0.3, 0.32, tw + 0.3, tx, sTop - 0.3, tz);
    if (belfry) {
      // open arched belfry stage with a bell inside
      const bh = 2.6, by = sTop;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) H.box(g, M.stone, 0.62, bh, 0.62, tx + sx * (tw / 2 - 0.3), by + bh / 2, tz + sz * (tw / 2 - 0.3));
      for (const d4 of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        const ox = Math.cos(d4) * (tw / 2 - 0.3), oz = Math.sin(d4) * (tw / 2 - 0.3);
        H.box(g, M.dark, 0.5, bh - 0.5, 0.24, tx + ox, by + bh / 2 - 0.1, tz + oz, Math.PI / 2 - d4, 0, 0, false);
        H.box(g, M.stone, 1.5, 0.34, 0.34, tx + ox, by + bh - 0.3, tz + oz, Math.PI / 2 - d4, 0, 0, false);
      }
      H.box(g, M.stone, tw + 0.7, 0.4, tw + 0.7, tx, by + bh + 0.2, tz);
      if (o.bell !== false) { H.cyl(g, M.trim, 0.2, 0.42, 0.72, tx, by + bh - 0.85, tz, 8, 0, 0, 0, false); H.sphere(g, M.trim, 0.14, tx, by + bh - 0.42, tz, 1, 1, 1, false); }
      const sh = o.spireH ?? 6.5;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(Math.SQRT1_2 * (tw + 1.0), sh, 4), roofMat); cone.rotation.y = Math.PI / 4; cone.position.set(tx, by + bh + 0.4 + sh / 2, tz); cone.castShadow = true; cone.receiveShadow = true; g.add(cone);
      H.cyl(g, M.iron, 0.05, 0.1, 1.6, tx, by + bh + 0.4 + sh + 0.7, tz, 6, 0, 0, 0, false);
      H.sphere(g, M.trim, 0.22, tx, by + bh + 0.4 + sh + 1.4, tz, 1, 1, 1, false);
      top = by + bh + 0.4 + sh + 1.5;
    } else {
      const sh = o.spireH ?? 5.5;
      H.box(g, M.stone, tw + 0.5, 0.4, tw + 0.5, tx, sTop + 0.05, tz);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(Math.SQRT1_2 * (tw + 0.8), sh, 4), roofMat); cone.rotation.y = Math.PI / 4; cone.position.set(tx, sTop + 0.3 + sh / 2, tz); cone.castShadow = true; cone.receiveShadow = true; g.add(cone);
      H.cyl(g, M.iron, 0.05, 0.1, 1.3, tx, sTop + 0.3 + sh + 0.6, tz, 6, 0, 0, 0, false);
      H.sphere(g, M.trim, 0.18, tx, sTop + 0.4 + sh + 1.15, tz, 1, 1, 1, false);
      top = sTop + 0.3 + sh + 1.2;
    }
  } else {
    // small stone bell-cote on the front gable
    H.box(g, M.stone, 1.5, 1.9, 0.8, 0, eaveY + rise * 0.78, fz - 0.5);
    H.box(g, M.dark, 0.8, 1.1, 0.3, 0, eaveY + rise * 0.78, fz - 0.08, 0, 0, 0, false);
    gableRoof(H, roofMat, M.timber, g, 1.9, 0.9, eaveY + rise * 0.78 + 0.95, 0.7, { over: 0.12, overZ: 0.12 });
    H.sphere(g, M.trim, 0.2, 0, eaveY + rise * 0.78 + 0.9, fz - 0.4, 1, 1, 1, false);
  }
  return top;
}

// ---------------- Town houses ----------------
export interface HouseKitOpts {
  w: number; d: number; h: number; storeys?: number; jetty?: number; roofMat?: THREE.Material; wallMat?: THREE.Material; stoneMat?: THREE.Material;
  timberMat?: THREE.Material; doorMat?: THREE.Material; snowMat?: THREE.Material; chimney?: boolean; lanternColor?: number; lanterns?: boolean; hoist?: boolean; baseY?: number;
}
/** Jettied timber-framed house: stone ground storey, jettied upper storeys with timber frame, steep gable roof, chimney. Front faces local +z. */
export function timberHouse(H: MonHelpers, M: KitMats, parent: THREE.Object3D, cx: number, cz: number, ry: number, o: HouseKitOpts): number {
  const g = new THREE.Group(); g.position.set(cx, o.baseY ?? 0, cz); g.rotation.y = ry; parent.add(g);
  const w = o.w, d = o.d, h = o.h, wall = o.wallMat ?? M.wall, stone = o.stoneMat ?? M.stone, roof = o.roofMat ?? M.roof, timber = o.timberMat ?? M.timber, door = o.doorMat ?? M.door;
  const baseH = Math.min(4.4, Math.max(3.0, h * 0.34)), jet = o.jetty ?? 0.45, storeys = o.storeys ?? 2;
  const fz = d / 2;
  H.box(g, stone, w + 0.9, 1.4, d + 0.9, 0, -0.1, 0);
  H.box(g, stone, w, baseH, d, 0, 0.6 + baseH / 2, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (let k = 0; k < 3; k++) H.box(g, stone, 0.72, 0.6, 0.36, sx * (w / 2 - 0.3), 1.0 + k * 1.1, sz * (d / 2 + 0.03), 0, 0, 0, false);
  const dw = 1.9, dh = Math.min(2.6, baseH - 0.9);
  for (const sx of [-1, 1]) H.box(g, stone, 0.34, dh + 0.1, 0.52, sx * (dw / 2 + 0.17), 0.6 + dh / 2, fz + 0.13);
  H.box(g, stone, dw + 1.0, 0.38, 0.62, 0, 0.6 + dh + 0.22, fz + 0.15, 0, 0, 0, false);
  for (const sx of [-1, 1]) H.box(g, door, dw / 2 - 0.04, dh, 0.14, sx * dw / 4, 0.6 + dh / 2, fz + 0.03, 0, 0, 0, false);
  for (const k of [0.3, 0.7]) H.box(g, M.iron, dw - 0.14, 0.1, 0.05, 0, 0.6 + dh * k, fz + 0.11, 0, 0, 0, false);
  H.box(g, stone, dw + 1.2, 0.24, 0.8, 0, 0.12, fz + 0.75);
  // ground-floor shuttered windows either side of the door
  for (const sx of [-1, 1]) { H.box(g, M.glass, 0.9, 1.3, 0.12, sx * (w / 2 - 1.6), 0.6 + baseH * 0.6, fz + 0.06, 0, 0, 0, false); H.box(g, timber, 1.1, 0.18, 0.2, sx * (w / 2 - 1.6), 0.6 + baseH * 0.6 - 0.78, fz + 0.1, 0, 0, 0, false); }
  let y = 0.6 + baseH, cw = w, cd = d;
  const upH = Math.max(2.3, (h - baseH) / storeys);
  for (let s = 0; s < storeys; s++) {
    cw += jet; cd += jet;
    H.box(g, timber, cw + 0.26, 0.36, cd + 0.26, 0, y + 0.12, 0);
    for (const sx of [-1, 1]) for (const zz of [-d * 0.32, 0, d * 0.32]) H.box(g, timber, 0.32, 0.42, jet + 0.55, sx * (cw / 2 - jet - 0.05), y - 0.2, zz, 0, 0, 0, false);
    H.box(g, wall, cw, upH, cd, 0, y + 0.3 + upH / 2, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) H.box(g, timber, 0.36, upH, 0.36, sx * (cw / 2 - 0.02), y + 0.3 + upH / 2, sz * (cd / 2 - 0.02));
    H.box(g, timber, cw + 0.26, 0.3, 0.34, 0, y + 0.3 + upH - 0.15, cd / 2 + 0.02);
    H.box(g, timber, cw + 0.26, 0.3, 0.34, 0, y + 0.3 + upH - 0.15, -cd / 2 - 0.02);
    for (const fx of [-0.31, 0, 0.31]) H.box(g, timber, 0.26, upH - 0.55, 0.26, fx * cw, y + 0.3 + upH / 2, cd / 2 + 0.05, 0, 0, 0, false);
    addWindow(g, H, M.house, 0, y + 0.3 + upH * 0.56, cd / 2 + 0.07, 0, 0.95, Math.min(1.45, upH * 0.5));
    const ry2 = Math.PI / 2;
    addWindow(g, H, M.house, cw / 2 + 0.04, y + 0.3 + upH * 0.56, 0.6, ry2, 0.85, Math.min(1.35, upH * 0.46));
    addWindow(g, H, M.house, -cw / 2 - 0.04, y + 0.3 + upH * 0.56, -0.6, -ry2, 0.85, Math.min(1.35, upH * 0.46));
    y += upH + 0.3;
  }
  const eaveY = y;
  const rise = Math.min(cw * 0.58, 5.8);
  gableRoof(H, roof, timber, g, cw, cd, eaveY, rise, { over: 0.45, overZ: 0.5, snow: o.snowMat });
  steppedGable(H, wall, g, cw, cd, eaveY, rise);
  addWindow(g, H, M.house, 0, eaveY + rise * 0.3, cd / 2 + 0.06, 0, 0.7, 0.95);
  if (o.chimney !== false) {
    H.box(g, stone, 1.05, rise + 2.2, 1.05, cw * 0.27, eaveY + rise * 0.42 + 0.4, -cd * 0.14);
    H.box(g, stone, 1.3, 0.3, 1.3, cw * 0.27, eaveY + rise * 0.42 + 1.55, -cd * 0.14, 0, 0, 0, false);
    for (const sx of [-1, 1]) H.cyl(g, stone, 0.14, 0.18, 0.55, cw * 0.27 + sx * 0.3, eaveY + rise * 0.42 + 1.95, -cd * 0.14, 6, 0, 0, 0, false);
  }
  if (o.hoist) {
    H.box(g, timber, 0.24, 0.24, 2.6, 0, eaveY + rise * 0.52, cd / 2 + 1.05);
    H.cyl(g, M.iron, 0.22, 0.22, 0.2, 0, eaveY + rise * 0.52 - 0.35, cd / 2 + 2.2, 8, 0, 0, Math.PI / 2, false);
    H.box(g, timber, 0.07, 3.2, 0.07, 0, eaveY + rise * 0.52 - 2.0, cd / 2 + 2.2, 0, 0, 0, false);
  }
  if (o.lanterns !== false) for (const sx of [-1, 1]) { H.box(g, M.iron, 0.08, 0.08, 0.62, sx * (dw / 2 + 1.1), 3.92, fz + 0.3, 0, 0, 0, false); addLantern(g, H, sx * (dw / 2 + 1.1), 3.3, fz + 0.58, 1.0, o.lanternColor ?? 0xffc878); }
  return eaveY + rise + 0.8;
}

/** Mud-brick kasbah house: tapering walls, flat roof with a crenellated parapet, roof beams, arched door, small dome. Front faces local +z. */
export function kasbahHouse(H: MonHelpers, M: KitMats, parent: THREE.Object3D, cx: number, cz: number, ry: number, o: { w: number; d: number; h: number; roofMat?: THREE.Material; dome?: boolean; lanternColor?: number }): number {
  const g = new THREE.Group(); g.position.set(cx, 0, cz); g.rotation.y = ry; parent.add(g);
  const w = o.w, d = o.d, h = o.h, roofMat = o.roofMat ?? M.roof, fz = d / 2;
  H.box(g, M.stone, w + 1.1, 1.6, d + 1.1, 0, -0.1, 0);
  // tapering shaft (4-sided cylinder, rotated to face the axes) with a stone band
  H.cyl(g, M.wall, w * 0.44 * Math.SQRT2, w * 0.5 * Math.SQRT2, h, 0, 0.7 + h / 2, 0, 4, 0, Math.PI / 4);
  H.cyl(g, M.stone, w * 0.47 * Math.SQRT2 + 0.22, w * 0.47 * Math.SQRT2 + 0.22, 0.36, 0, 0.7 + h * 0.5, 0, 4, 0, Math.PI / 4);
  const top = 0.7 + h, tw = w * 0.88;
  H.box(g, M.stone, tw + 0.6, 0.55, tw + 0.6, 0, top + 0.27, 0);
  H.box(g, M.wall, tw + 0.2, 1.4, tw + 0.2, 0, top + 0.55 + 0.7, 0); // parapet
  squareMerlons(H, M.wall, g, 0, 0, tw + 0.2, tw + 0.2, top + 0.55 + 1.4, { h: 0.62, w: 0.72, gap: 0.62, t: 0.4, base: 0 });
  // roof beams poking through the parapet
  for (const k of [-0.3, 0, 0.3]) H.box(g, M.timber, 0.22, 0.22, tw + 1.8, k * tw, top + 0.35, 0, 0, 0, 0, false);
  // arched door in mud-brick surround
  const dw = 1.8, dh = 2.6;
  for (const sx of [-1, 1]) H.box(g, M.stone, 0.34, dh, 0.5, sx * (dw / 2 + 0.17), 0.7 + dh / 2, fz - 0.1);
  for (let k = 0; k < 5; k++) { const t = (k + 0.5) / 5 * Math.PI; H.box(g, M.stone, 0.5, 0.36, 0.5, Math.cos(t) * (dw / 2 + 0.18), 0.7 + dh + Math.sin(t) * (dw / 2 + 0.18), fz - 0.1, 0, 0, t - Math.PI / 2, false); }
  for (const sx of [-1, 1]) H.box(g, M.door, dw / 2 - 0.03, dh, 0.14, sx * dw / 4, 0.7 + dh / 2, fz - 0.18, 0, 0, 0, false);
  H.box(g, M.stone, dw + 1.2, 0.24, 0.8, 0, 0.12, fz + 0.3);
  // slit windows in timber frames
  for (const sx of [-1, 1]) { H.box(g, M.dark, 0.36, 1.5, 0.4, sx * w * 0.26, 0.7 + h * 0.62, fz - 0.42, 0, 0, 0, false); H.box(g, M.timber, 0.9, 0.14, 0.3, sx * w * 0.26, 0.7 + h * 0.62 + 0.85, fz - 0.36, 0, 0, 0, false); }
  if (o.dome !== false) dome(H, M, g, roofMat, tw * 0.2, top + 0.8, -tw * 0.16, Math.min(tw * 0.24, 1.9), { squash: 0.9, drumMat: M.stone });
  for (const sx of [-1, 1]) addLantern(g, H, sx * (dw / 2 + 0.95), 3.3, fz + 0.05, 0.95, o.lanternColor ?? 0xffc878);
  return top + 2.0;
}

// ---------------- Market square, well, waystone ----------------
/** Market stall with its lowest stone footing at local y = 0. `baseY` is the surface top it stands on. */
export function marketStall(H: MonHelpers, M: KitMats, parent: THREE.Object3D, cx: number, cz: number, ry: number, clothIdx: number, lanternColor = 0xffc878, baseY = 0): void {
  const g = new THREE.Group(); g.position.set(cx, baseY, cz); g.rotation.y = ry; parent.add(g); groundProp(g, 'market-stall');
  const cloth = M.cloth[clothIdx % M.cloth.length];
  const posts: [number, number, number][] = [[-1.95, -1.25, 3.5], [1.95, -1.25, 3.5], [-1.95, 1.25, 2.95], [1.95, 1.25, 2.95]];
  for (const [px, pz, ph] of posts) { H.box(g, M.timber, 0.17, ph, 0.17, px, ph / 2, pz); H.box(g, M.stone, 0.42, 0.34, 0.42, px, 0.17, pz); }
  H.box(g, M.timber, 4.3, 0.16, 0.16, 0, 2.62, -1.25);
  H.box(g, M.timber, 4.3, 0.16, 0.16, 0, 2.34, 1.25);
  // counter with plank top and front boards
  H.box(g, M.timber, 4.0, 0.9, 0.22, 0, 0.77, 0.95);
  H.box(g, M.timber, 4.2, 0.14, 1.5, 0, 1.27, 0.35);
  for (const sx of [-1, 1]) H.box(g, M.timber, 0.2, 1.15, 1.2, sx * 1.85, 0.72, 0.35);
  // striped awning: two cloth panels with a light stripe, pitched toward the street
  H.box(g, cloth, 4.7, 0.1, 2.9, 0, 2.72, 0.0, 0, 0.22, 0);
  H.box(g, M.cloth[(clothIdx + 1) % M.cloth.length], 4.72, 0.06, 0.55, 0, 2.47, 1.32, 0, 0.22, 0);
  H.box(g, cloth, 4.7, 0.42, 0.08, 0, 2.28, 1.45, 0, 0, 0, false);
  // goods: barrel, crate, basket, jars
  H.cyl(g, M.timber, 0.36, 0.42, 0.85, -1.35, 1.77, 0.35, 8);
  H.box(g, M.timber, 0.8, 0.62, 0.8, -0.4, 1.65, 0.3);
  H.sphere(g, M.cloth[(clothIdx + 2) % M.cloth.length], 0.42, 0.65, 1.77, 0.35, 1, 0.8, 1);
  H.cyl(g, M.cloth[(clothIdx + 2) % M.cloth.length], 0.2, 0.28, 0.55, 1.45, 1.62, 0.35, 8);
  H.cyl(g, M.cloth[(clothIdx + 2) % M.cloth.length], 0.18, 0.26, 0.5, 1.72, 1.6, 0.2, 8);
  // small sign board
  H.box(g, M.trim, 1.3, 0.5, 0.1, 0, 3.32, -1.2);
  addLantern(g, H, 0, 1.97, -1.0, 0.9, lanternColor);
}

/** Town well with its lowest stone ring at local y = 0. `baseY` is the surface top it stands on. */
export function townWell(H: MonHelpers, M: KitMats, parent: THREE.Object3D, cx: number, cz: number, r = 1.6, baseY = 0): number {
  const g = new THREE.Group(); g.position.set(cx, baseY, cz); parent.add(g); groundProp(g, 'well');
  H.cyl(g, M.stone, r * 0.9, r * 1.06, 0.4, 0, 0.2, 0, 12);
  H.cyl(g, M.stone, r * 0.86, r * 0.95, 1.15, 0, 0.9, 0, 12);
  H.cyl(g, M.dark, r * 0.72, r * 0.72, 0.12, 0, 1.47, 0, 12, 0, 0, 0, false);
  for (const sx of [-1, 1]) { H.box(g, M.timber, 0.22, 2.7, 0.22, sx * (r * 0.86), 2.6, 0); H.box(g, M.stone, 0.5, 0.36, 0.5, sx * (r * 0.86), 0.23, 0); }
  H.cyl(g, M.timber, 0.12, 0.12, r * 1.9, 0, 2.75, 0, 8, 0, 0, Math.PI / 2);
  H.box(g, M.iron, 0.08, 0.08, 0.7, 0, 2.7, r * 0.5, 0, 0, 0, false);
  H.cyl(g, M.timber, 0.2, 0.24, 0.42, 0, 2.05, r * 0.72, 8);
  gableRoof(H, M.roof, M.timber, g, r * 2.3, r * 2.1, 3.8, r * 0.8, { over: 0.25, overZ: 0.25 });
  H.box(g, M.timber, 0.16, 0.5, 0.16, 0, 3.75, 0, 0, 0, 0, false);
  return 5.05;
}

/** Waystone with its lowest stone step at local y = 0. `baseY` is the surface top it stands on. */
export function waystone(H: MonHelpers, M: KitMats, parent: THREE.Object3D, cx: number, cz: number, ry: number, baseY = 0): void {
  const g = new THREE.Group(); g.position.set(cx, baseY, cz); g.rotation.y = ry; parent.add(g); groundProp(g, 'waystone');
  H.box(g, M.stone, 2.8, 0.55, 2.8, 0, 0.275, 0);
  H.box(g, M.stone, 2.2, 0.5, 2.2, 0, 0.795, 0);
  H.cyl(g, M.stone, 0.42, 0.82, 2.7, 0, 2.325, 0, 6);
  H.cyl(g, M.trim, 0.2, 0.36, 0.42, 0, 3.825, 0, 6);
  for (const sz of [-1, 1]) { H.cyl(g, M.glow, 0.42, 0.42, 0.1, 0, 2.675, sz * 0.52, 10, Math.PI / 2, 0, 0, false); H.cyl(g, M.stone, 0.55, 0.55, 0.08, 0, 2.675, sz * 0.48, 10, Math.PI / 2, 0, 0, false); }
  H.box(g, M.banner, 0.12, 1.7, 0.9, 0.95, 3.125, 0, 0, 0, 0, false);
}

// ---------------- Desert and palace shapes ----------------
export function windTower(H: MonHelpers, M: KitMats, parent: THREE.Object3D, cx: number, cz: number, o: { w: number; h: number; baseY?: number; roofMat?: THREE.Material; cap?: 'flat' | 'dome' }): number {
  const w = o.w, h = o.h, baseY = o.baseY ?? 0;
  H.box(parent, M.stone, w + 1.2, 2.0, w + 1.2, cx, baseY + 0.4, cz);
  const rb = (w / 2) * Math.SQRT2, rt = (w * 0.34) * Math.SQRT2;
  H.cyl(parent, M.wall, rt, rb, h, cx, baseY + 1.4 + h / 2, cz, 4, 0, Math.PI / 4);
  for (const f of [0.34, 0.68]) { const rr = rb + (rt - rb) * f + 0.16; H.cyl(parent, M.stone, rr, rr, 0.36, cx, baseY + 1.4 + h * f, cz, 4, 0, Math.PI / 4); }
  // timber beams poking out at two levels
  for (const f of [0.42, 0.74]) { const hw = (w / 2) * (1 - 0.16 * f) + 0.9; for (const k of [-0.3, 0, 0.3]) H.box(parent, M.timber, 0.2, 0.2, hw * 2, cx + k * w * (1 - 0.16 * f), baseY + 1.4 + h * f, cz, 0, 0, 0, false); }
  // vent slots on all four faces (wind-catching openings) in the upper half
  for (let s = 0; s < 4; s++) {
    const a = s * Math.PI / 2, dx = Math.cos(a), dz = Math.sin(a);
    for (const k of [-0.55, 0, 0.55]) {
      const rr = (w * 0.4 + 0.1);
      H.box(parent, M.dark, 0.34, h * 0.3, 0.24, cx + dx * rr + -dz * k, baseY + 1.4 + h * 0.66, cz + dz * rr + dx * k, -a + Math.PI / 2, 0, 0, false);
      H.box(parent, M.timber, 0.52, 0.14, 0.32, cx + dx * rr + -dz * k, baseY + 1.4 + h * 0.66 + h * 0.15 + 0.12, cz + dz * rr + dx * k, -a + Math.PI / 2, 0, 0, false);
    }
  }
  const top = baseY + 1.4 + h;
  H.box(parent, M.stone, w * 0.74, 0.5, w * 0.74, cx, top + 0.25, cz);
  squareMerlons(H, M.stone, parent, cx, cz, w * 0.72, w * 0.72, top + 0.5, { h: 0.8, w: 0.8, gap: 0.65, t: 0.45, base: 0 });
  // tall banner pole with a wind streamer
  H.cyl(parent, M.timber, 0.07, 0.11, 4.4, cx, top + 2.9, cz, 6, 0, 0, 0, false);
  H.box(parent, M.banner, 0.1, 0.7, 2.6, cx, top + 4.6, cz + 1.3, 0, 0, 0, false);
  H.sphere(parent, M.trim, 0.2, cx, top + 5.15, cz, 1, 1, 1, false);
  if (o.cap === 'dome') dome(H, M, parent, o.roofMat ?? M.roof, cx, top + 0.5, cz, w * 0.24, { drumMat: M.stone });
  return top + (o.cap === 'dome' ? w * 0.24 + 2.2 : 5.3);
}

export function minaret(H: MonHelpers, M: KitMats, parent: THREE.Object3D, cx: number, cz: number, o: { w: number; h: number; baseY?: number; roofMat?: THREE.Material; base?: boolean }): number {
  const w = o.w, h = o.h, baseY = o.baseY ?? 0, roofMat = o.roofMat ?? M.roof;
  if (o.base !== false) { H.box(parent, M.stone, w + 1.3, 2.6, w + 1.3, cx, baseY + 0.6, cz); H.box(parent, M.stone, w + 0.8, 0.5, w + 0.8, cx, baseY + 2.05, cz); }
  const shaftH = h * 0.72, topH = h * 0.28;
  H.cyl(parent, M.wall, w * 0.4 * Math.SQRT2, w * 0.5 * Math.SQRT2, shaftH, cx, baseY + 2.2 + shaftH / 2, cz, 4, 0, Math.PI / 4);
  for (const f of [0.35, 0.72]) { const rr = w * 0.5 * (1 - 0.1 * f) * Math.SQRT2 + 0.16; H.cyl(parent, M.stone, rr, rr, 0.32, cx, baseY + 2.2 + shaftH * f, cz, 4, 0, Math.PI / 4); }
  for (let s = 0; s < 4; s++) { const a = s * Math.PI / 2 + Math.PI / 4; H.box(parent, M.dark, 0.3, 1.7, 0.34, cx + Math.cos(a) * (w * 0.44), baseY + 2.2 + shaftH * 0.55, cz + Math.sin(a) * (w * 0.44), -a + Math.PI / 2, 0, 0, false); }
  const by = baseY + 2.2 + shaftH;
  // balcony (muezzin gallery) with a low parapet
  H.cyl(parent, M.stone, w * 0.78, w * 0.5, 0.7, cx, by + 0.35, cz, 8);
  ringMerlons(H, M.stone, parent, cx, cz, w * 0.7, by + 0.7, 8, { h: 0.6, w: 0.7, gap: 0.55, t: 0.32, base: 0 });
  H.cyl(parent, M.wall, w * 0.3 * Math.SQRT2, w * 0.38 * Math.SQRT2, topH, cx, by + 0.8 + topH / 2, cz, 4, 0, Math.PI / 4);
  for (let s = 0; s < 4; s++) { const a = s * Math.PI / 2; H.box(parent, M.dark, 0.8, 1.7, 0.3, cx + Math.cos(a) * (w * 0.31), by + 1.3 + topH * 0.6, cz + Math.sin(a) * (w * 0.31), -a + Math.PI / 2, 0, 0, false); }
  const ty = by + 0.8 + topH;
  H.cyl(parent, M.stone, w * 0.44, w * 0.4, 0.36, cx, ty + 0.18, cz, 8);
  const capTop = dome(H, M, parent, roofMat, cx, ty + 0.36, cz, w * 0.42, { squash: 1.0, drumMat: M.stone });
  H.cyl(parent, M.iron, 0.05, 0.1, 2.2, cx, capTop + 0.3, cz, 6, 0, 0, 0, false);
  return capTop + 1.4;
}

/** Great desert palace portal: a tall rectangular pishtaq frame with a pointed arch, tile bands, crenellated top and banners. */
export function pishtaq(H: MonHelpers, M: KitMats, parent: THREE.Object3D, cx: number, cz: number, ry: number, o: { w: number; h: number; ow?: number; ah?: number; depth?: number; roofMat?: THREE.Material; bandMat?: THREE.Material; open?: boolean; y?: number }): { topY: number; openTop: number } {
  const g = new THREE.Group(); g.position.set(cx, o.y ?? 0, cz); g.rotation.y = ry; parent.add(g);
  const w = o.w, h = o.h, D = o.depth ?? 3.0, OW = o.ow ?? w * 0.29, spring = o.ah ?? h * 0.46, rise = h - 1.6 - spring, band = o.bandMat ?? M.tile;
  const pw = w * 0.17;
  // Foundation under the side piers only: the open passage |x| < OW stays clear for walking through.
  const fw = w / 2 - OW + 0.7;
  for (const sx of [-1, 1]) H.box(g, M.stone, fw, 2.2, D + 1.2, sx * (OW + fw / 2), 0.4, 0);
  for (const sx of [-1, 1]) {
    H.box(g, M.wall, pw, h - 0.6, D, sx * (w / 2 - pw / 2), 0.6 + (h - 0.6) / 2, 0);
    // corner pilasters (stone) and a tile band
    H.box(g, M.stone, pw * 0.3, h - 0.6, 0.34, sx * (w / 2 - pw * 0.15), 0.6 + (h - 0.6) / 2, D / 2 + 0.1);
    H.box(g, band, 1.0, 1.1, 0.3, sx * (w / 2 - pw * 0.5), spring + rise * 0.3, D / 2 + 0.12);
    H.box(g, band, 1.0, 1.1, 0.3, sx * (w / 2 - pw * 0.5), spring + rise * 0.62, D / 2 + 0.12);
  }
  // Spandrel walls between the opening edge and the piers, from the foundation top up to the arch springing:
  // the arch sides stand solidly on the plinth on both faces (no open bay beside the passage).
  const N = 8, inner = w / 2 - pw;
  const sw = inner - OW;
  if (sw > 0.05) for (const sx of [-1, 1]) H.box(g, M.wall, sw + 0.02, spring - 1.5 + 0.05, D, sx * (OW + sw / 2), 1.5 + (spring - 1.5 + 0.05) / 2, 0);
  // stepped infill for the pointed arch above the springing, between the piers
  for (let k = 0; k < N; k++) {
    const t = (k + 0.5) / N, yc = spring + t * rise, wOpen = OW * Math.pow(1 - t, 0.7), fw = Math.max(0, inner - wOpen);
    if (fw > 0.04) for (const sx of [-1, 1]) H.box(g, M.wall, fw + 0.02, rise / N + 0.03, D, sx * (wOpen + fw / 2), yc, 0);
  }
  // lintel above the arch tie
  H.box(g, M.wall, inner * 2, Math.max(0.4, h - 1.1 - (spring + rise)), D, 0, spring + rise + Math.max(0.4, h - 1.1 - (spring + rise)) / 2, 0);
  // tile band running across the top and a stone cornice
  H.box(g, band, w + 0.2, 1.3, D + 0.24, 0, h - 1.25, 0);
  H.box(g, M.stone, w + 0.9, 0.5, D + 0.8, 0, h - 0.5, 0);
  squareMerlons(H, M.stone, g, 0, 0, w + 0.7, D + 0.6, h - 0.25, { h: 0.95, w: 0.9, gap: 0.8, t: 0.5, base: 0 });
  // pointed arch ring of glazed tile voussoirs
  for (const sx of [-1, 1]) for (let i = 0; i < 6; i++) {
    const t = (i + 0.5) / 6, y = spring + t * (rise * 0.9), x = sx * (OW * Math.pow(1 - t, 0.7) + pw * 0.55), rz = sx * (0.8 - t * 0.45);
    H.box(g, band, 1.6, 1.2, D + 0.42, x, y, 0, 0, 0, rz, false);
  }
  H.box(g, band, 0.9, 1.2, D + 0.5, 0, spring + rise * 0.96, 0, 0, 0, 0, false);
  for (const sx of [-1, 1]) H.box(g, M.stone, pw * 0.5, 0.5, D + 0.5, sx * (OW + pw * 0.3), spring - 0.2, 0, 0, 0, 0, false);
  // deep iwan recess with a great door (skipped for an open gate passage)
  if (!o.open) {
    H.box(g, M.dark, OW * 2 - 0.2, spring - 0.3, 0.4, 0, 0.6 + (spring - 0.3) / 2, -D / 2 + 0.5, 0, 0, 0, false);
    H.box(g, M.door, 4.0, 5.6, 0.24, 0, 0.6 + 2.8, -D / 2 + 0.75, 0, 0, 0, false);
    for (const k of [0.2, 0.5, 0.8]) H.box(g, M.trim, 4.0, 0.16, 0.1, 0, 0.6 + 5.6 * k, -D / 2 + 0.9, 0, 0, 0, false);
    H.box(g, band, 4.8, 0.5, 0.3, 0, 0.6 + 5.95, -D / 2 + 0.8, 0, 0, 0, false);
  }
  // hanging lanterns either side of the arch
  for (const sx of [-1, 1]) { H.box(g, M.iron, 0.1, 0.1, 0.8, sx * (OW + pw * 0.55), spring + 0.4, D / 2 + 0.4, 0, 0, 0, false); addLantern(g, H, sx * (OW + pw * 0.55), spring - 0.25, D / 2 + 0.78, 1.5, 0xffd58a); }
  return { topY: h + 1.1, openTop: spring + rise };
}

/** Cluster of glowing crystal shards (ice crowns and arcane spires). */
export function crystalCluster(H: MonHelpers, M: KitMats, parent: THREE.Object3D, cx: number, y: number, cz: number, h: number, r: number, n = 4, seed = 0.7): number {
  const main = H.cyl(parent, M.crystal, 0.02, r, h, cx, y + h / 2, cz, 6);
  main.castShadow = false;
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2 + seed + i * 0.3, sh = h * (0.42 + (i % 3) * 0.14), sr = r * (0.42 + (i % 2) * 0.16);
    const m = new THREE.Mesh(new THREE.ConeGeometry(sr, sh, 5), M.crystal);
    const d = r * 0.95;
    m.position.set(cx + Math.cos(a) * d, y + sh * 0.42, cz + Math.sin(a) * d);
    m.rotation.set(Math.sin(a) * 0.42, 0, -Math.cos(a) * 0.42);
    m.castShadow = false; m.receiveShadow = true; parent.add(m);
  }
  return y + h;
}
