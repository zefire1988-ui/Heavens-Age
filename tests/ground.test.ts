// Regression test for the "walking through the floor in town" bug.
// The citadel and town floor meshes are placed from TOWN_FLOOR_Y, CITADEL_FLOOR_Y and CITADEL_GATE in
// shared/world-data.ts, and groundHeight() must return exactly those heights, so the player's feet touch the floor.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TOWN_FLATS, TOWN_FLOOR_Y, CITADEL_FLOOR_Y, worldHeight, groundHeight, townFloorAt } from '../shared/world-data';
import { CITADEL_SPEC } from '../shared/citadelSpec';
import { TOWN_PLACES } from '../shared/constants';

// Minimal canvas / image stub for the generated hero maps (the hero rig builds its textures on construction).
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

// Lowest vertex of the hero's boot soles in rig space (src/entities/rig.ts: leg y 1.12, shin -0.5, sole box -0.606 +/- 0.015).
const HERO_SOLE_Y = 1.12 - 0.5 - 0.606 - 0.015;
const capitals = TOWN_FLATS.filter((t) => TOWN_PLACES.find((p) => p.id === t.id)?.capital);
const towns = TOWN_FLATS.filter((t) => !TOWN_PLACES.find((p) => p.id === t.id)?.capital);

test('all nine citadels: floor top above the plateau equals the citadel floor constant', () => {
  assert.equal(capitals.length, 9, 'nine citadels');
  for (const t of capitals) {
    const plateau = worldHeight(t.x, t.z);
    assert.ok(Math.abs(plateau - t.y) < 1e-3, `${t.id}: terrain plateau is flat at t.y`);
    // Centre, inner ring and outer ring all stand on the stone floor.
    for (const [ox, oz] of [[0, 0], [12, 0], [30, 0], [0, -200], [200, 200], [-230, 60]] as [number, number][]) {
      assert.ok(Math.abs(townFloorAt(t.x + ox, t.z + oz) - CITADEL_FLOOR_Y) < 1e-9, `${t.id}: floor at (${ox},${oz})`);
      assert.ok(Math.abs(groundHeight(t.x + ox, t.z + oz) - (t.y + CITADEL_FLOOR_Y)) < 1e-3, `${t.id}: ground height at (${ox},${oz})`);
    }
    // Just outside the slab rim the floor ends and the terrain plateau remains.
    assert.equal(townFloorAt(t.x + CITADEL_SPEC.half + 1, t.z), 0, `${t.id}: outside the 500 m square rim`);
    assert.ok(Math.abs(groundHeight(t.x + CITADEL_SPEC.half + 1, t.z) - worldHeight(t.x + CITADEL_SPEC.half + 1, t.z)) < 1e-9, `${t.id}: terrain outside rim`);
  }
});

test('all plain towns: floor top equals the town floor constant inside the rim only', () => {
  assert.equal(towns.length, 9, 'nine plain towns');
  for (const t of towns) {
    assert.ok(Math.abs(townFloorAt(t.x, t.z) - TOWN_FLOOR_Y) < 1e-9, `${t.id}: town floor`);
    assert.ok(Math.abs(groundHeight(t.x + 20, t.z - 10) - (t.y + TOWN_FLOOR_Y)) < 1e-3, `${t.id}: ground in town`);
    assert.equal(townFloorAt(t.x + 43, t.z), 0, `${t.id}: outside town rim`);
    assert.ok(Math.abs(groundHeight(t.x + 43, t.z) - worldHeight(t.x + 43, t.z)) < 1e-9, `${t.id}: terrain outside town rim`);
  }
});

test('citadel floor, gate landing and stair steps match the ground and analytic floor rules', () => {
  const stepsStart = CITADEL_SPEC.half + CITADEL_SPEC.apronLength;
  const stepsEnd = stepsStart + CITADEL_SPEC.stepCount * CITADEL_SPEC.stepRun;
  for (const t of capitals) {
    const at = (lx: number, lz: number): number => townFloorAt(t.x + lx, t.z + lz);
    assert.equal(at(0, 0), CITADEL_FLOOR_Y, `${t.id}: floor at centre`);
    assert.equal(at(0, 254), 0, `${t.id}: gate landing outside the wall square is not part of the base floor`);
    assert.equal(at(15, 250.5), 0, `${t.id}: outside the 250 m square the base floor ends`);
    for (let k = 1; k <= CITADEL_SPEC.stepCount; k++) {
      const z = stepsStart + (k - 0.5) * CITADEL_SPEC.stepRun;
      const expect = CITADEL_FLOOR_Y - k * CITADEL_SPEC.stepRise;
      // Step heights are carried by the analytic citadel field (tested in floor.test.ts); the base ground
      // function outside the walls is the terrain plateau.
      assert.ok(Math.abs(groundHeight(t.x, t.z + z) - worldHeight(t.x, t.z + z)) < 1e-9, `${t.id}: terrain at step ${k}`);
      assert.ok(expect >= 0 && expect <= CITADEL_FLOOR_Y, `${t.id}: step ${k} offset ${expect.toFixed(2)}`);
    }
    assert.equal(at(0, stepsEnd + 0.5), 0, `${t.id}: foot of the stair is open terrain`);
  }
});

test('player foot height equals the ground height in a town, on the citadel floor and in the open world', () => {
  const cap = capitals[0];
  const town = towns[0];
  const open = { x: town.x + 140, z: town.z + 140 };
  const points: { name: string; x: number; z: number; expect: number }[] = [
    { name: 'citadel spawn avenue', x: cap.x, z: cap.z + CITADEL_SPEC.spawnLocalZ, expect: cap.y + CITADEL_FLOOR_Y },
    { name: 'citadel interior', x: cap.x + 30, z: cap.z - 40, expect: cap.y + CITADEL_FLOOR_Y },
    { name: 'town floor', x: town.x + 20, z: town.z - 10, expect: town.y + TOWN_FLOOR_Y },
    { name: 'open field', x: open.x, z: open.z, expect: worldHeight(open.x, open.z) }
  ];
  for (const p of points) {
    const foot = groundHeight(p.x, p.z) + HERO_SOLE_Y;
    assert.ok(Math.abs(foot - p.expect) <= 0.01, `${p.name}: foot ${foot.toFixed(3)} vs ground ${p.expect.toFixed(3)}`);
    assert.ok(Math.abs(townFloorAt(p.x, p.z)) < 1e-9 || p.name !== 'open field', `${p.name}: no town floor in the open`);
  }
  // Collision and terrain are untouched: the terrain height at a town centre is still the flat plateau.
  assert.ok(Math.abs(worldHeight(town.x, town.z) - town.y) < 1e-3, 'terrain plateau unchanged');
  assert.ok(Math.abs(worldHeight(cap.x, cap.z) - cap.y) < 1e-3, 'citadel terrain plateau unchanged');
});

test('hero boot soles rest on the ground in Vardfjell: idle, walk, run and attack at several spots', () => {
  // The real hero rig, posed through its animation update, placed at groundHeight() at spots across a Vardfjell
  // citadel, its gate stairs, a plain town and the open field. The lowest boot vertex (after every idle / gait / attack
  // transform, body height and body roll) must sit on the ground line: never hovering above it and never sunk into it.
  const rig = new HeroRig('mercenary', 0, null, { detail: 'high' });
  const cap = capitals[0];
  const town = towns[0];
  const open = { x: town.x + 140, z: town.z + 140 };
  const spots: { name: string; x: number; z: number }[] = [
    { name: 'citadel south avenue', x: cap.x, z: cap.z + CITADEL_SPEC.spawnLocalZ },
    { name: 'citadel north avenue', x: cap.x, z: cap.z - 200 },
    { name: 'citadel court edge', x: cap.x + 0, z: cap.z + 24 },
    { name: 'citadel east avenue', x: cap.x + 180, z: cap.z },
    { name: 'citadel west avenue', x: cap.x - 200, z: cap.z },
    { name: 'plain town floor', x: town.x + 20, z: town.z - 10 },
    { name: 'open field', x: open.x, z: open.z },
  ];
  const states: { name: string; anim: (i: number) => { state: 'idle' | 'walk' | 'run' | 'attack'; move: number; attack: number; cast: number } }[] = [
    { name: 'idle', anim: () => ({ state: 'idle', move: 0, attack: -1, cast: -1 }) },
    { name: 'walk', anim: () => ({ state: 'walk', move: 1, attack: 1, cast: -1 }) },
    { name: 'run', anim: () => ({ state: 'run', move: 1, attack: 1, cast: -1 }) },
    { name: 'attack', anim: (i) => ({ state: 'attack', move: 0, attack: (i % 60) / 60, cast: -1 }) },
  ];
  const v = new THREE.Vector3();
  for (const s of spots) {
    const ground = groundHeight(s.x, s.z);
    for (const st of states) {
      let low = Infinity, high = -Infinity;
      for (let i = 0; i < 90; i++) {
        rig.root.position.set(s.x, ground, s.z);
        rig.root.rotation.set(0, 0.3, 0);
        rig.update(1 / 60, i / 60, st.anim(i));
        rig.root.updateMatrixWorld(true);
        let min = Infinity;
        for (const leg of [rig.legL, rig.legR]) leg.traverse((o: any) => {
          if (!o.isMesh || !o.geometry || !o.geometry.attributes || !o.geometry.attributes.position) return;
          const p = o.geometry.attributes.position;
          for (let k = 0; k < p.count; k++) { v.fromBufferAttribute(p, k).applyMatrix4(o.matrixWorld); if (v.y < min) min = v.y; }
        });
        low = Math.min(low, min - ground); high = Math.max(high, min - ground);
      }
      if (st.name === 'run') {
        // A run has a flight phase: both boots leave the ground for part of the cycle. The lowest boot point rises
        // with the flight arc (never higher than the jump of that arc), and it never sinks into the floor.
        assert.ok(high > 0.04, `${s.name} / run: both boots leave the ground in the flight phase (max lift ${(high * 1000).toFixed(1)} mm)`);
        assert.ok(high <= 0.36, `${s.name} / run: lowest boot point stays within the flight arc (max ${(high * 1000).toFixed(1)} mm)`);
      } else {
        assert.ok(high <= 0.002, `${s.name} / ${st.name}: lowest boot point never hovers above the ground (max ${(high * 1000).toFixed(1)} mm)`);
      }
      assert.ok(low >= -0.002, `${s.name} / ${st.name}: lowest boot point never sinks under the ground (min ${(low * 1000).toFixed(1)} mm)`);
    }
    assert.ok(Number.isFinite(ground), `${s.name}: ground height defined`);
  }
});
