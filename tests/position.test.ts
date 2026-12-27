// Hero standing position regression test.
// The shoes must stand ON the ground contact plane: the lowest point of each shoe sole is neither below the plane
// (sunk into the floor) nor hovering above it, the sole contact is flat, and the trouser cuff ends above the shoe
// with the ankle above the shoe collar. Covers the default spawn position and idle animation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TOWN_PLACES, continentCenter } from '../shared/constants';
import { worldHeight, groundHeight, sampleTerrainCell } from '../shared/world-data';
import { newSave } from '../src/systems/save';
import { CITADEL_SPEC } from '../shared/citadelSpec';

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

const SINK_TOL = 0.002;   // lowest sole point may not be more than 2 mm below the ground plane
const HOVER_TOL = 0.008;  // and must sit within 8 mm of it (the flat outsole bottom is ~1 mm above the plane)

interface FootScan { min: number; max: number; soleZMin: number; soleZMax: number; n: number }

/** Scans one foot mesh (matte sneaker bin) in root space; root sits on the ground plane at y = 0. */
function scanFoot(mesh: THREE.Mesh, v: THREE.Vector3): FootScan {
  const p = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
  let min = Infinity, max = -Infinity, soleZMin = Infinity, soleZMax = -Infinity, n = 0;
  for (let k = 0; k < p.count; k++) {
    v.fromBufferAttribute(p, k).applyMatrix4(mesh.matrixWorld);
    if (v.y < min) min = v.y;
    if (v.y > max) max = v.y;
  }
  for (let k = 0; k < p.count; k++) {
    v.fromBufferAttribute(p, k).applyMatrix4(mesh.matrixWorld);
    if (v.y <= min + 0.006) { if (v.z < soleZMin) soleZMin = v.z; if (v.z > soleZMax) soleZMax = v.z; n++; }
  }
  return { min, max, soleZMin, soleZMax, n };
}

function parts(rig: HeroRig, shin: THREE.Group): { foot: THREE.Mesh; pants: THREE.Mesh } {
  let foot: THREE.Mesh | null = null, pants: THREE.Mesh | null = null;
  shin.traverse((o: any) => {
    if (!o.isMesh) return;
    if (o.material === rig.mats.matte) foot = o;
    if (o.material === rig.mats.pants) pants = o;
  });
  assert.ok(foot && pants, 'shin has a shoe mesh (matte bin) and a trouser mesh (pants bin)');
  return { foot: foot!, pants: pants! };
}

function lowestOf(mesh: THREE.Mesh, v: THREE.Vector3): number {
  const p = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
  let min = Infinity;
  for (let k = 0; k < p.count; k++) { v.fromBufferAttribute(p, k).applyMatrix4(mesh.matrixWorld); if (v.y < min) min = v.y; }
  return min;
}

test('both shoe soles stand flat on the ground plane at the default spawn and in idle: never below, never hovering', () => {
  const spawn = newSave('Tester').pos;
  const c0 = continentCenter(0);
  const spawnX = c0.x + TOWN_PLACES[0].ox, spawnZ = c0.z + TOWN_PLACES[0].oz + CITADEL_SPEC.spawnLocalZ;
  assert.ok(Math.abs(spawn.x - spawnX) < 1e-6 && Math.abs(spawn.z - spawnZ) < 1e-6, 'default spawn is Hearthvale south gate avenue');
  const ground = groundHeight(spawnX, spawnZ);
  const v = new THREE.Vector3();

  for (const lineId of ['adventurer', 'mercenary', 'magician'] as const) {
    const rig = new HeroRig(lineId, 0, null, { detail: 'high' });
    for (const t of [0, 0.9, 2.3, 3.7, 5.1]) {
      rig.root.position.set(spawnX, ground, spawnZ);
      rig.root.rotation.set(0, 0.4, 0);
      rig.update(1 / 60, t, { state: 'idle', move: 0, attack: -1, cast: -1 });
      rig.root.updateMatrixWorld(true);
      for (const [name, shin] of [['left', rig.shinL], ['right', rig.shinR]] as [string, THREE.Group][]) {
        const { foot, pants } = parts(rig, shin);
        const s = scanFoot(foot, v);
        const rel = s.min - ground;
        assert.ok(rel >= -SINK_TOL, `${lineId} ${name} shoe at t=${t}: lowest sole point is ${(rel * 1000).toFixed(1)} mm BELOW the ground plane (sunk)`);
        assert.ok(rel <= HOVER_TOL, `${lineId} ${name} shoe at t=${t}: lowest sole point is ${(rel * 1000).toFixed(1)} mm above the ground plane (hovering)`);
        // Flat sole: while the foot is flat (not on the idle toe-bounce or a step), the bottom contact vertices span
        // the whole foot length, not a single curved point.
        const flat = Math.abs(shin.rotation.x) < 0.005 && Math.abs((name === 'left' ? rig.legL : rig.legR).rotation.x) < 0.005;
        if (flat) assert.ok(s.soleZMax - s.soleZMin >= 0.28, `${lineId} ${name} shoe at t=${t}: flat sole contact spans ${(s.soleZMax - s.soleZMin).toFixed(3)} m of foot length`);
        // Trouser cuff ends clearly above the shoe, and the ankle (shoe/sock bin) rises above the cuff.
        const hem = lowestOf(pants, v) - ground;
        assert.ok(hem >= 0.25, `${lineId} ${name}: trouser cuff sits at ${hem.toFixed(3)} m, too low (must end above the shoe)`);
        assert.ok(s.max - ground >= hem - 0.02, `${lineId} ${name}: ankle top ${(s.max - ground).toFixed(3)} m must rise to the trouser cuff ${hem.toFixed(3)} m`);
      }
    }
    rig.dispose();
  }
});

test('open snow: the drawn terrain mesh height differs from the analytic height, and placing the root on the mesh keeps the soles on the surface', () => {
  // Emulate one terrain chunk exactly like terrain.worker.ts (200 m cell, 32 segments) at an open snow slope.
  const size = 200, seg = 32, step = size / seg;
  const x0 = -5200, z0 = -5400;
  const n = seg + 1;
  const hs = new Float32Array(n * n);
  for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) hs[iz * n + ix] = worldHeight(x0 + ix * step, z0 + iz * step);
  const meshY = (x: number, z: number): number => {
    const fx = (x - x0) / step, fz = (z - z0) / step;
    const ix = Math.min(seg - 1, Math.floor(fx)), iz = Math.min(seg - 1, Math.floor(fz));
    const a = hs[iz * n + ix], b = hs[iz * n + ix + 1], c = hs[(iz + 1) * n + ix], d = hs[(iz + 1) * n + ix + 1];
    return sampleTerrainCell(a, b, c, d, fx - ix, fz - iz);
  };
  const rig = new HeroRig('mercenary', 0, null, { detail: 'high' });
  const v = new THREE.Vector3();
  let maxGap = 0, checked = 0;
  for (let k = 0; k < 40; k++) {
    const x = x0 + 40 + (k % 8) * 17.3 + 3.1, z = z0 + 35 + Math.floor(k / 8) * 31.7 + 2.7;
    const drawn = meshY(x, z);
    const analytic = worldHeight(x, z);
    maxGap = Math.max(maxGap, Math.abs(drawn - analytic));
    rig.root.position.set(x, drawn, z);
    rig.root.rotation.set(0, k * 0.37, 0);
    rig.update(1 / 60, 0.4 + k * 0.1, { state: 'idle', move: 0, attack: -1, cast: -1 });
    rig.root.updateMatrixWorld(true);
    for (const shin of [rig.shinL, rig.shinR]) {
      const rel = lowestOf(parts(rig, shin).foot, v) - drawn;
      assert.ok(rel >= -SINK_TOL, `open snow (${x.toFixed(1)}, ${z.toFixed(1)}): shoe is ${(rel * 1000).toFixed(1)} mm below the drawn snow surface`);
      assert.ok(rel <= HOVER_TOL, `open snow (${x.toFixed(1)}, ${z.toFixed(1)}): shoe hovers ${(rel * 1000).toFixed(1)} mm above the drawn snow surface`);
      checked++;
    }
  }
  rig.dispose();
  assert.ok(checked === 80, 'checked both feet at 40 snow points');
  // The drawn mesh really does leave the analytic height between its grid points (why the ground query must use the mesh).
  assert.ok(maxGap > 0.03, `drawn snow mesh differs from analytic terrain height by up to ${(maxGap * 100).toFixed(1)} cm between grid points`);
});
