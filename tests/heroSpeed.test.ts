// Hero default ground movement: a 10 mph run (4.4704 m/s), Shift sprint at the same 1.22x boost, mount speed unchanged.
// Checks the speed constants, the game loop wiring for stick / WASD / click-to-move / lock chase, and the run cycle
// at the default speed: fast enough to read as a run, with high knee lift and real foot plants.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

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
import { HeroRig, GAIT_R, type RigAnim } from '../src/entities/rig';
import { HERO_RUN_MPH, HERO_RUN_MPS, HERO_SPRINT_MULT, HERO_SPRINT_MPH, HERO_SPRINT_MPS } from '../shared/movement';
import { MOUNT_SPEED_MPS, MOUNT_SPEED_MPH } from '../shared/pets';

const game = readFileSync(new URL('../src/core/game.ts', import.meta.url), 'utf8');
const SOLE_Y = -0.621;

test('hero default moving speed is a 10 mph run; Shift keeps the 1.22x sprint; mount stays 50 mph', () => {
  assert.equal(HERO_RUN_MPH, 10);
  assert.ok(Math.abs(HERO_RUN_MPS - 4.4704) < 1e-9, `10 mph = 4.4704 m/s (got ${HERO_RUN_MPS})`);
  assert.equal(HERO_SPRINT_MULT, 1.22);
  assert.ok(Math.abs(HERO_SPRINT_MPS - HERO_RUN_MPS * 1.22) < 1e-9, 'sprint is the same 1.22x boost');
  assert.ok(Math.abs(HERO_SPRINT_MPH - 12.2) < 1e-9 && Math.abs(HERO_SPRINT_MPS * 2.2369362920544 - 12.2) < 1e-3, 'sprint is about 12.2 mph');
  assert.equal(MOUNT_SPEED_MPH, 50);
  assert.ok(Math.abs(MOUNT_SPEED_MPS - 22.352) < 1e-9, 'mount speed is unchanged at 50 mph');
  assert.ok(HERO_SPRINT_MPS > HERO_RUN_MPS && HERO_SPRINT_MPS < MOUNT_SPEED_MPS, 'sprint is faster than default and slower than a mount');
});

test('game loop uses the 10 mph run for stick, WASD, click/tap-to-move and the attack lock chase', () => {
  const update = game.slice(game.indexOf('private updatePlayer(dt: number, time: number): void'));
  const body = update.slice(0, update.indexOf('\n  private updateCamera'));
  // One shared speed value feeds the target lock, stick/WASD and click-to-move.
  assert.ok(/const speed = this\.mountOn && !inArena \? MOUNT_SPEED_MPS : HERO_RUN_MPS \* \(this\.input\.key\('ShiftLeft'\) \|\| this\.input\.key\('ShiftRight'\) \? HERO_SPRINT_MULT : 1\);/.test(body), 'default speed is HERO_RUN_MPS with the HERO_SPRINT_MULT Shift boost');
  assert.ok(!/\b8\.6\b/.test(game), 'no old 8.6 m/s hero speed left in game.ts');
  assert.ok(/stepLockChase\(this\.pos\.x, this\.pos\.z, m\.x, m\.z, lockReach\(this\.jobId, m\.radius\), speed, dt, s\);/.test(body), 'click/tap attack lock chase uses the default speed');
  assert.ok(/this\.moveHero\(this\.pos\.x \+ mx \* speed \* dt, this\.pos\.z \+ mz \* speed \* dt\);/.test(body), 'stick and WASD use the default speed');
  assert.ok(/const step = Math\.min\(d, speed \* dt\);/.test(body) && /this\.moveHero\(this\.pos\.x \+ mx \* step, this\.pos\.z \+ mz \* step\);/.test(body), 'click/tap-to-move uses the default speed');
  // Default movement selects the run gait, never walk.
  assert.ok(/ra\.state = moving \? 'run' : \(this\.attackAnim >= 0 \? 'attack' : 'idle'\);/.test(body), 'moving always uses the run cycle');
  assert.ok(!/'walk'/.test(body), 'walk cycle is not selected by hero movement');
  assert.ok(/ra\.move = moving \? Math\.min\(1, Math\.max\(0\.35, this\.heroRigSpd \/ HERO_RUN_MPS\)\) : 0;/.test(body), 'run blend reaches full at the default speed');
});

test('run cycle at 10 mph reads as a run: about 200 steps a minute, high knee lift, foot plants stay fixed', () => {
  const speed = HERO_RUN_MPS;
  const T = GAIT_R.step / (GAIT_R.duty * speed);
  assert.ok(T > 0.54 && T < 0.64, `full stride cycle at 10 mph is ${T.toFixed(3)} s`);
  assert.ok(GAIT_R.step > 1.25 && GAIT_R.lift >= 0.22, 'run has a long stride and high knee lift (not a slow shuffle)');
  assert.equal(GAIT_R.duty, 0.5, 'one foot is always planted in the run (duty 0.5)');
  const cadence = 120 / T;
  assert.ok(cadence > 195 && cadence < 215, `cadence is ${cadence.toFixed(1)} steps a minute (not a frantic scurry)`);

  const rig = new HeroRig('mercenary', 0, null, { detail: 'high' });
  rig.root.position.set(0, 0, 0);
  const DT = 1 / 60;
  const v = new THREE.Vector3();
  const footLow = (shin: THREE.Object3D): number => {
    v.set(0, SOLE_Y, -0.125).applyMatrix4(shin.matrixWorld); const heel = v.y;
    v.set(0, SOLE_Y, 0.272).applyMatrix4(shin.matrixWorld); const toe = v.y;
    return Math.min(heel, toe);
  };
  const anim: RigAnim = { state: 'run', move: 1, attack: -1, cast: -1, speed };
  const onsets: number[] = [];
  let prevL = false, maxClear = 0, maxDrift = 0;
  const prevPlanted = [new THREE.Vector3(), new THREE.Vector3()];
  const wasPlanted = [false, false];
  const ref = new THREE.Vector3();
  for (let i = 0; i < 6 * 60; i++) {
    const t = i * DT;
    rig.root.position.z = speed * t;
    rig.update(DT, t, anim);
    rig.root.updateMatrixWorld(true);
    if (t < 1.2) continue; // let the gait blend settle
    const lowL = footLow(rig.shinL), lowR = footLow(rig.shinR);
    const onL = lowL < 0.0008, onR = lowR < 0.0008;
    if (onL && !prevL) onsets.push(t);
    prevL = onL;
    maxClear = Math.max(maxClear, lowL, lowR);
    for (let li = 0; li < 2; li++) {
      const shin = li === 0 ? rig.shinL : rig.shinR;
      const low = li === 0 ? lowL : lowR;
      if (low < 0.0008) {
        v.set(0, SOLE_Y, 0).applyMatrix4(shin.matrixWorld); ref.set(v.x, 0, v.z);
        if (wasPlanted[li]) maxDrift = Math.max(maxDrift, Math.hypot(ref.x - prevPlanted[li].x, ref.z - prevPlanted[li].z));
        prevPlanted[li].copy(ref); wasPlanted[li] = true;
      } else wasPlanted[li] = false;
    }
  }
  assert.ok(onsets.length >= 5, `found ${onsets.length} left foot plants`);
  const gaps: number[] = [];
  for (let i = 1; i < onsets.length; i++) gaps.push(onsets[i] - onsets[i - 1]);
  const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  assert.ok(Math.abs(avg - T) < 0.035, `measured stride period ${avg.toFixed(3)} s matches the tuned ${T.toFixed(3)} s`);
  assert.ok(maxClear > 0.08, `swing foot lifts ${(maxClear * 100).toFixed(1)} cm off the ground`);
  assert.ok(maxDrift < 0.004, `planted foot slides only ${(maxDrift * 1000).toFixed(2)} mm per frame`);
});
