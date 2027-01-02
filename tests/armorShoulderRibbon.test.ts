// Armor pass: shoulder joint coverage across arm angles, and the Crownwarden purple ribbon cloth look.
import test from 'node:test';
import assert from 'node:assert/strict';

// Minimal canvas stub for the generated hero maps.
const ctx2d: any = new Proxy({}, {
  get: (_t, k) => {
    if (k === 'createImageData') return (w: number, h: number) => ({ data: new Uint8ClampedArray((w || 1) * (h || 1) * 4) });
    if (k === 'getImageData') return (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray((w || 1) * (h || 1) * 4) });
    if (k === 'createRadialGradient' || k === 'createLinearGradient' || k === 'createPattern') return () => ({ addColorStop: () => {} });
    if (k === 'measureText') return () => ({ width: 0 });
    return () => {};
  },
  set: () => true
});
(globalThis as any).document = {
  createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => ctx2d }),
  createElementNS: () => ({ style: {}, addEventListener: () => {}, removeEventListener: () => {} })
};
(globalThis as any).Image = class { addEventListener() {} removeEventListener() {} };

import * as THREE from 'three';
import { ALL_ARMOR_SETS, ARMOR_BY_ID } from '../shared/armorSets';
import {
  ARMOR_MAT_KEYS, ARMOR_PIECES, ARMOR_PIECE_OFFSET,
  armorGeometries, armorTriangleCount, buildArmorFallbackParts as armorFallbackParts,
  makeArmorRibbonMaterial, addRibbonUVs, isArmorRibbonPart
} from '../src/entities/armorBuilder';
import { getTextures } from '../src/core/textures';

const matF = new THREE.MeshBasicMaterial({ side: THREE.FrontSide });
const matD = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
const sideFor = (key: string): THREE.Side => (key === 'cloth' || key === 'accent' || key === 'glow') ? THREE.DoubleSide : THREE.FrontSide;

/** Torso and both arm meshes of one set at one arm pose, in body space (same offsets as the GLB / rig). */
function sweepMeshes(setId: string, rx: number, ry: number, rz: number): THREE.Mesh[] {
  const def = ARMOR_BY_ID.get(setId)!;
  const geos = armorGeometries(def);
  const out: THREE.Mesh[] = [];
  const torso = new THREE.Matrix4().makeTranslation(...ARMOR_PIECE_OFFSET.torso);
  for (const key of ARMOR_MAT_KEYS) {
    const g = (geos as any).torso?.[key];
    if (!g || key === 'glow') continue;
    const m = new THREE.Mesh(g, sideFor(key) === THREE.DoubleSide ? matD : matF);
    m.matrixAutoUpdate = false; m.matrix.copy(torso); m.matrixWorld.copy(torso);
    out.push(m);
  }
  for (const [part, sx] of [['arm_l', -1], ['arm_r', 1]] as const) {
    const off = ARMOR_PIECE_OFFSET[part];
    const M = new THREE.Matrix4().makeTranslation(off[0], off[1], off[2])
      .multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz * sx, 'XYZ')));
    for (const key of ARMOR_MAT_KEYS) {
      const g = (geos as any)[part]?.[key];
      if (!g || key === 'glow') continue; // glow wisps/gems are ornaments outside the shoulder shell
      const m = new THREE.Mesh(g, sideFor(key) === THREE.DoubleSide ? matD : matF);
      m.matrixAutoUpdate = false; m.matrix.copy(M); m.matrixWorld.copy(M);
      out.push(m);
    }
  }
  return out;
}

/** Casts the shoulder-top probe rays (near the sleeve cap around the joint) and returns the largest distance from
 *  the joint to the first armor surface hit, or Infinity when a ray reaches the joint uncovered. */
function maxCoverRadius(setId: string, rx: number, ry: number, rz: number): number {
  const meshes = sweepMeshes(setId, rx, ry, rz);
  const rc = new THREE.Raycaster();
  let worst = 0;
  for (const [part, sx] of [['arm_l', -1], ['arm_r', 1]] as const) {
    const off = ARMOR_PIECE_OFFSET[part];
    const joint = new THREE.Vector3(off[0], off[1], off[2]);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz * sx, 'XYZ'));
    for (let a = 0; a < 8; a++) {
      for (const rad of [0.015, 0.03]) for (const yl of [0.075, 0.095]) {
        const ang = (a / 8) * Math.PI * 2;
        const local = new THREE.Vector3(Math.cos(ang) * rad, yl, Math.sin(ang) * rad);
        const dir = local.applyQuaternion(q).normalize();
        // Skip rays that cross the chest from the opposite side (inside the torso silhouette, not a visible shoulder gap).
        if (sx * dir.x < -0.1) continue;
        const origin = joint.clone().addScaledVector(dir, 0.6);
        rc.set(origin, dir.clone().negate());
        rc.far = 1.2;
        let best = Infinity;
        for (const m of meshes) {
          const h = rc.intersectObject(m, false);
          if (h.length) best = Math.min(best, h[0].distance);
        }
        const cover = best === Infinity ? Infinity : 0.6 - best;
        worst = Math.max(worst, cover);
      }
    }
  }
  return worst;
}

const POSES: [string, number, number, number][] = [
  ['idle', 0.02, 0.1, 0],
  ['walk forward', -0.35, 0, 0], ['walk back', 0.35, 0, 0],
  ['run forward', -0.75, 0, 0], ['run back', 0.75, 0, 0],
  ['attack', -1.0, 0, 0.15], ['cast', -0.55, 0, -0.75],
  ['arm out', 0, 0, -0.7], ['arm cross', -0.4, 0, 0.5]
];

test('shoulder joint: the sleeve and plate cover the joint at every tested arm angle (Crownwarden)', () => {
  for (const [name, rx, ry, rz] of POSES) {
    for (const z of [rz, -rz]) {
      const cover = maxCoverRadius('arm_crownwarden', rx, ry, z);
      assert.ok(cover <= 0.45, `${name} (rz ${z.toFixed(2)}): shoulder uncovered to ${cover.toFixed(3)} m from the joint`);
    }
  }
});

test('shoulder joint: every armor set covers the joint at idle and at attack/cast extremes', () => {
  for (const def of ALL_ARMOR_SETS) {
    for (const [name, rx, ry, rz] of [POSES[0], POSES[5], POSES[6]] as [string, number, number, number][]) {
      for (const z of [rz, -rz]) {
        const cover = maxCoverRadius(def.id, rx, ry, z);
        assert.ok(cover <= 0.45, `${def.id} ${name} (rz ${z.toFixed(2)}): shoulder uncovered to ${cover.toFixed(3)} m from the joint`);
      }
    }
  }
});

test('shoulder joint: the upper-arm sleeve cap is closed (no open top ring above the pauldron)', () => {
  const def = ARMOR_BY_ID.get('arm_crownwarden')!;
  const g = (armorGeometries(def).arm_r as any).cloth as THREE.BufferGeometry;
  const p = g.attributes.position;
  // Arm cloth includes the upper sleeve; take vertices around the arm axis near the top (arm-local y 0.05..0.11).
  let topY = -Infinity;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); if (Math.hypot(x, z) < 0.14 && y > topY) topY = y; }
  assert.ok(topY >= 0.06 && topY <= 0.08, `sleeve top at arm-local y ${topY.toFixed(3)} (under the pauldron top)`);
  let ring = 0;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (y > topY - 0.006 && Math.hypot(x, z) > 0.015) ring++;
  }
  assert.equal(ring, 0, 'no open ring of sleeve vertices at the cap: the top closes to a point');
});

test('Crownwarden ribbon: approved purple colour stays, cloth grain and sheen are added', () => {
  const def = ARMOR_BY_ID.get('arm_crownwarden')!;
  assert.equal(def.cloth, 0x4e2f86, 'approved purple');
  const m = makeArmorRibbonMaterial(def);
  assert.ok(m instanceof THREE.MeshPhysicalMaterial, 'physical cloth material');
  // Base colour is the approved colour (same hue and value, no shift).
  const approved = new THREE.Color(def.cloth);
  assert.ok(m.color.equals(approved), `base colour ${m.color.getHexString()} equals approved ${approved.getHexString()}`);
  assert.equal(m.color.getHex(THREE.SRGBColorSpace), 0x4e2f86, 'sRGB hex equals the approved purple');
  // Grain: shared cloth weave normal map with a visible scale.
  assert.equal(m.normalMap, getTextures().clothNormal, 'uses the existing shared cloth normal map');
  assert.ok(m.normalScale.x >= 0.5 && m.normalScale.y >= 0.5, 'cloth grain normal scale');
  assert.ok(m.roughness > 0.7 && m.roughness < 0.95, 'soft matte cloth roughness');
  // Sheen: present, follows the light, and keeps the purple hue (lighter same-hue highlight).
  assert.ok(m.sheen >= 0.3, `cloth sheen ${m.sheen}`);
  assert.ok(m.sheenRoughness <= 0.6, `sheen roughness ${m.sheenRoughness}`);
  const base = { h: 0, s: 0, l: 0 }, hi = { h: 0, s: 0, l: 0 };
  m.color.getHSL(base, THREE.SRGBColorSpace); m.sheenColor.getHSL(hi, THREE.SRGBColorSpace);
  let dh = Math.abs(base.h - hi.h); if (dh > 0.5) dh = 1 - dh;
  assert.ok(dh < 0.04, `sheen hue stays purple (delta ${dh.toFixed(3)})`);
  assert.ok(hi.l > base.l, 'sheen highlight is lighter than the base cloth');
  // The GLB colour source is preserved when a material is passed in (runtime loader path).
  const src = new THREE.MeshStandardMaterial({ color: new THREE.Color(def.cloth) });
  const m2 = makeArmorRibbonMaterial(def, src);
  assert.ok(m2.color.equals(src.color), 'keeps the GLB base colour exactly');
});

test('Crownwarden ribbon: curved pleated cloth geometry, irregular hem, UVs, and cost stays the same or lower', () => {
  const def = ARMOR_BY_ID.get('arm_crownwarden')!;
  const torsoCloth = (armorGeometries(def).torso as any).cloth as THREE.BufferGeometry;
  const p = torsoCloth.attributes.position;
  // Old drape: sphere (100 tris) + flat card (3 tris) per side = 206 tris. New ribbon: 48 tris per side = 96.
  assert.equal(Math.round(p.count / 3), 96, 'torso cloth ribbon triangles');
  assert.ok(Math.round(p.count / 3) <= 206, 'ribbon uses no more triangles than the old drape');
  assert.ok(armorTriangleCount(def) <= 9296, `set triangles ${armorTriangleCount(def)} stay at or below the old 9296`);
  assert.equal(armorTriangleCount(def), 9234, 'total set triangles after the shoulder ball and ribbon rework');
  // Same draw calls: one primitive per (piece, material); Crownwarden has 40 as before.
  const geos = armorGeometries(def);
  let prims = 0;
  for (const piece of ARMOR_PIECES) for (const key of ARMOR_MAT_KEYS) if ((geos as any)[piece][key]) prims++;
  assert.equal(prims, 40, 'draw calls (primitives) unchanged');
  // Drape spans shoulder to hip on both sides.
  let minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < p.count; i++) {
    minY = Math.min(minY, p.getY(i)); maxY = Math.max(maxY, p.getY(i));
    minZ = Math.min(minZ, p.getZ(i)); maxZ = Math.max(maxZ, p.getZ(i));
  }
  assert.ok(maxY > 0.6 && minY < 0.13, `ribbon hangs from shoulder (${maxY.toFixed(2)}) to hip (${minY.toFixed(2)})`);
  // Curved depth and folds: the ribbon wraps around the side (z spread) and normals vary along its length.
  assert.ok(maxZ - minZ > 0.17, `ribbon wraps the side (z depth ${(maxZ - minZ).toFixed(2)})`);
  const n = torsoCloth.attributes.normal;
  const dirs = new Set<string>();
  for (let i = 0; i < n.count; i++) dirs.add(`${Math.round(n.getX(i) * 10)},${Math.round(n.getY(i) * 10)},${Math.round(n.getZ(i) * 10)}`);
  assert.ok(dirs.size >= 14, `fold grain: ${dirs.size} distinct normals`);
  // Slightly irregular hem: bottom verts are not on one straight line.
  let hemMin = Infinity, hemMax = -Infinity;
  for (let i = 0; i < p.count; i++) if (p.getY(i) < 0.1) { hemMin = Math.min(hemMin, p.getY(i)); hemMax = Math.max(hemMax, p.getY(i)); }
  assert.ok(hemMax - hemMin > 0.008, `irregular hem depth ${(hemMax - hemMin).toFixed(3)}`);
  // UVs are added for the shared cloth weave map without touching the GLB attributes.
  const withUv = addRibbonUVs(torsoCloth);
  assert.ok(withUv.attributes.uv && withUv.attributes.uv.count === p.count, 'planar UVs for the weave normal map');
  // Only the Crownwarden torso cloth uses the ribbon material; the sleeves keep the plain cloth material.
  assert.equal(isArmorRibbonPart(def, 'torso', 'cloth'), true);
  assert.equal(isArmorRibbonPart(def, 'arm_r', 'cloth'), false);
  const fallback = armorFallbackParts(def);
  const torsoPart = fallback.find((x) => x.part === 'torso' && x.key === 'cloth')!;
  assert.ok(torsoPart.material instanceof THREE.MeshPhysicalMaterial && (torsoPart.material as THREE.MeshPhysicalMaterial).sheen >= 0.3, 'fallback ribbon uses soft cloth sheen');
  assert.equal(fallback.length, 40, 'fallback draw calls unchanged');
});
