// Cloth fold tests for the hero jacket and sleeves.
// 1. Elbow: at every tested elbow bend angle the sleeve cloth around the elbow pivot keeps at least a set thickness
//    (no gap and no pinch to a point) and carries a defined outer crease on the back of the elbow (between a set minimum
//    and maximum dihedral angle).
// 2. Raglan: the jacket cloth across the collar-to-underarm raglan band has no edge sharper than a set dihedral angle.
import test from 'node:test';
import assert from 'node:assert/strict';

// Minimal canvas / image stub for the generated hero maps.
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
import { HeroRig } from '../src/entities/rig';
import { CLASS_LOOKS, ADVENTURER_LOOK } from '../src/entities/classLook';

const ELBOW_PIVOT_Y = -0.44;
const ELBOW_BENDS = [0.4, 0.8, 1.1, 1.4, 1.65];
/** Minimum sleeve-cloth radius around the elbow pivot in the bend plane, in metres. */
const MIN_ELBOW_THICKNESS = 0.050;
/** Outer elbow crease: a real crease (>= min) that is not a razor fold (<= max), in degrees. */
const MIN_OUTER_CREASE_ANGLE = 38;
const MAX_OUTER_CREASE_ANGLE = 85;
/** Raglan seam band: no cloth edge across it may turn sharper than this, in degrees. */
const MAX_RAGLAN_EDGE_ANGLE = 35;

function clothMesh(group: THREE.Object3D, rig: HeroRig): THREE.Mesh {
  const mesh = group.children.find((c: any) => c.isMesh && c.material === rig.mats.cloth) as THREE.Mesh | undefined;
  assert.ok(mesh, 'cloth mesh expected');
  return mesh!;
}

/** Smallest distance from the elbow pivot to the posed sleeve cloth in the bend plane, over directions away from
 *  the arm axes; NaN when a direction finds no cloth (a gap). */
function elbowThickness(rig: HeroRig, side: 'L' | 'R', bend: number): number {
  const arm = side === 'L' ? rig.armL : rig.armR;
  const fore = side === 'L' ? rig.foreL : rig.foreR;
  const armMesh = new THREE.Mesh(clothMesh(arm, rig).geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  armMesh.updateMatrixWorld(true);
  const fg = clothMesh(fore, rig).geometry.clone();
  fg.rotateX(-bend);
  fg.translate(0, ELBOW_PIVOT_Y, 0);
  const foreMesh = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  foreMesh.updateMatrixWorld(true);
  const pivot = new THREE.Vector3(0, ELBOW_PIVOT_Y, 0);
  const ray = new THREE.Raycaster();
  let minR = Infinity;
  for (let deg = 0; deg < 360; deg += 15) {
    // Skip the narrow cones along the arm axis (+Y up, -Y down), where a ray runs along the sleeve bore.
    if (!((deg >= 20 && deg <= 160) || (deg >= 200 && deg <= 340))) continue;
    const a = (deg * Math.PI) / 180;
    const dir = new THREE.Vector3(0, Math.cos(a), Math.sin(a));
    ray.set(pivot.clone().addScaledVector(dir, 0.001), dir);
    ray.near = 0;
    ray.far = 0.2;
    // Hits within 3 cm are the hidden closed head of the forearm inside the sleeve, not the outer elbow cloth.
    const hits = ray.intersectObjects([armMesh, foreMesh], false).filter((h) => h.distance > 0.03);
    if (!hits.length) return NaN;
    minR = Math.min(minR, hits[0].distance);
  }
  return minR;
}

/** Sharpest dihedral angle (degrees) between adjacent sleeve triangles on the outer (back) side of the elbow. */
function outerCreaseAngle(mesh: THREE.Mesh): number {
  const p = mesh.geometry.attributes.position as THREE.BufferAttribute;
  const tris = p.count / 3;
  const normals: THREE.Vector3[] = [];
  const centres: THREE.Vector3[] = [];
  for (let t = 0; t < tris; t++) {
    const a = new THREE.Vector3().fromBufferAttribute(p, t * 3);
    const b = new THREE.Vector3().fromBufferAttribute(p, t * 3 + 1);
    const c = new THREE.Vector3().fromBufferAttribute(p, t * 3 + 2);
    const n = b.clone().sub(a).cross(c.clone().sub(a));
    if (n.length() > 1e-12) n.normalize();
    normals.push(n);
    centres.push(a.add(b).add(c).multiplyScalar(1 / 3));
  }
  const key = (i: number): string => `${Math.round(p.getX(i) * 1e4)},${Math.round(p.getY(i) * 1e4)},${Math.round(p.getZ(i) * 1e4)}`;
  const edges = new Map<string, { n: THREE.Vector3 }[]>();
  for (let t = 0; t < tris; t++) {
    const c = centres[t];
    if (!(c.y > -0.50 && c.y < -0.395 && c.z < -0.045)) continue;
    for (let e = 0; e < 3; e++) {
      const k1 = key(t * 3 + e);
      const k2 = key(t * 3 + ((e + 1) % 3));
      const k = k1 < k2 ? k1 + '|' + k2 : k2 + '|' + k1;
      let arr = edges.get(k);
      if (!arr) { arr = []; edges.set(k, arr); }
      arr.push({ n: normals[t] });
    }
  }
  let maxDeg = 0;
  for (const arr of edges.values()) {
    if (arr.length !== 2) continue;
    const d = Math.acos(Math.max(-1, Math.min(1, arr[0].n.dot(arr[1].n)))) * (180 / Math.PI);
    maxDeg = Math.max(maxDeg, d);
  }
  return maxDeg;
}

/** Sharpest dihedral angle (degrees) of the jacket cloth itself across the raglan band on both shoulders. */
function raglanEdgeAngle(rig: HeroRig): number {
  const torsoCloth = clothMesh(rig.torso, rig);
  const tp = torsoCloth.geometry.attributes.position as THREE.BufferAttribute;
  const tris = tp.count / 3;
  const key = (i: number): string => `${Math.round(tp.getX(i) * 1e4)},${Math.round(tp.getY(i) * 1e4)},${Math.round(tp.getZ(i) * 1e4)}`;
  const parent = new Map<string, string>();
  const find = (a: string): string => {
    let cur = a;
    while (parent.get(cur) !== cur) {
      const p = parent.get(cur) as string;
      parent.set(cur, parent.get(p) as string);
      cur = parent.get(cur) as string;
    }
    return cur;
  };
  const union = (a: string, b: string): void => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
  for (let t = 0; t < tris; t++) {
    const ks = [key(t * 3), key(t * 3 + 1), key(t * 3 + 2)];
    for (const k of ks) if (!parent.has(k)) parent.set(k, k);
    union(ks[0], ks[1]);
    union(ks[1], ks[2]);
  }
  // The jacket loft is the one cloth component that spans from the hem (y ~0.02) to the collar (y ~0.74).
  const comps = new Map<string, { tris: number; minY: number; maxY: number }>();
  for (let t = 0; t < tris; t++) {
    const r = find(key(t * 3));
    let c = comps.get(r);
    if (!c) { c = { tris: 0, minY: Infinity, maxY: -Infinity }; comps.set(r, c); }
    c.tris++;
    for (let i = 0; i < 3; i++) {
      const y = tp.getY(t * 3 + i);
      c.minY = Math.min(c.minY, y);
      c.maxY = Math.max(c.maxY, y);
    }
  }
  const jacket = [...comps.entries()].filter(([, c]) => c.minY < 0.05 && c.maxY > 0.70).sort((a, b) => b[1].tris - a[1].tris)[0];
  assert.ok(jacket, 'jacket cloth component expected');
  const jc = jacket![0];
  const normals: THREE.Vector3[] = [];
  const centres: THREE.Vector3[] = [];
  for (let t = 0; t < tris; t++) {
    const a = new THREE.Vector3().fromBufferAttribute(tp, t * 3);
    const b = new THREE.Vector3().fromBufferAttribute(tp, t * 3 + 1);
    const c = new THREE.Vector3().fromBufferAttribute(tp, t * 3 + 2);
    const n = b.clone().sub(a).cross(c.clone().sub(a));
    if (n.length() > 1e-12) n.normalize();
    normals.push(n);
    centres.push(a.add(b).add(c).multiplyScalar(1 / 3));
  }
  const edges = new Map<string, { n: THREE.Vector3 }[]>();
  for (let t = 0; t < tris; t++) {
    if (find(key(t * 3)) !== jc) continue;
    const c = centres[t];
    if (!(Math.abs(c.x) > 0.03 && Math.abs(c.x) < 0.34 && c.y > 0.50 && c.y < 0.735)) continue;
    for (let e = 0; e < 3; e++) {
      const a = t * 3 + e;
      const b = t * 3 + ((e + 1) % 3);
      const k1 = key(a);
      const k2 = key(b);
      const k = k1 < k2 ? k1 + '|' + k2 : k2 + '|' + k1;
      let arr = edges.get(k);
      if (!arr) { arr = []; edges.set(k, arr); }
      arr.push({ n: normals[t] });
    }
  }
  let maxDeg = 0;
  for (const arr of edges.values()) {
    if (arr.length !== 2) continue;
    const d = Math.acos(Math.max(-1, Math.min(1, arr[0].n.dot(arr[1].n)))) * (180 / Math.PI);
    maxDeg = Math.max(maxDeg, d);
  }
  return maxDeg;
}

test('elbow cloth keeps its thickness and a defined outer crease at every bent arm angle', () => {
  for (const detail of ['high'] as const) {
    const rig = new HeroRig('mercenary', 0, null, { detail });
    try {
      for (const side of ['L', 'R'] as const) {
        const arm = side === 'L' ? rig.armL : rig.armR;
        const crease = outerCreaseAngle(clothMesh(arm, rig));
        assert.ok(crease >= MIN_OUTER_CREASE_ANGLE, `${detail} ${side} outer elbow crease angle ${crease.toFixed(1)} deg should be >= ${MIN_OUTER_CREASE_ANGLE}`);
        assert.ok(crease <= MAX_OUTER_CREASE_ANGLE, `${detail} ${side} outer elbow crease angle ${crease.toFixed(1)} deg should be <= ${MAX_OUTER_CREASE_ANGLE}`);
        for (const bend of ELBOW_BENDS) {
          const thickness = elbowThickness(rig, side, bend);
          assert.ok(!Number.isNaN(thickness), `${detail} ${side} bend ${bend}: elbow cloth has a gap in the bend plane`);
          assert.ok(thickness >= MIN_ELBOW_THICKNESS, `${detail} ${side} bend ${bend}: elbow cloth thickness ${thickness.toFixed(3)} m should be >= ${MIN_ELBOW_THICKNESS} m`);
          assert.ok(thickness <= 0.11, `${detail} ${side} bend ${bend}: elbow cloth thickness ${thickness.toFixed(3)} m should stay compact`);
        }
      }
    } finally {
      rig.dispose();
    }
  }
});

test('raglan seam has no edge sharper than the set angle on any class look', () => {
  for (const look of [...CLASS_LOOKS, ADVENTURER_LOOK]) {
    const rig = new HeroRig(look.id === 'adventurer' ? null : look.lineId, look.id === 'adventurer' ? 0 : look.tier, null, { detail: 'high' });
    try {
      const angle = raglanEdgeAngle(rig);
      assert.ok(angle <= MAX_RAGLAN_EDGE_ANGLE, `${look.id}: raglan seam has a ${angle.toFixed(1)} deg edge, limit ${MAX_RAGLAN_EDGE_ANGLE} deg`);
    } finally {
      rig.dispose();
    }
  }
});
