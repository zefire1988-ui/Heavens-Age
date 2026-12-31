// Hero default ground movement: a 20 mph run (8.9408 m/s), desktop Shift sprint at the same 1.22x boost, mount speed unchanged.
// Touch/mobile browsers auto-run at the 20 mph run speed on movement (no Shift key), using the same check as the touch controls.
// Checks the speed constants, the game loop wiring for stick / WASD / click-to-move / lock chase, and the run cycle:
// a real run with a flight phase (both boots off the ground), a long stride that follows the real speed,
// planted boots that grip the paving, a forward torso lean, bent pumping arms and counter-rotating hips and shoulders.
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
import { HeroRig, GAIT_R, GAIT_W, type RigAnim } from '../src/entities/rig';
import { HERO_RUN_MPH, HERO_RUN_MPS, HERO_SPRINT_MULT, HERO_SPRINT_MPH, HERO_SPRINT_MPS } from '../shared/movement';
import { MOUNT_SPEED_MPS, MOUNT_SPEED_MPH } from '../shared/pets';

const game = readFileSync(new URL('../src/core/game.ts', import.meta.url), 'utf8');
const input = readFileSync(new URL('../src/core/input.ts', import.meta.url), 'utf8');
const ui = readFileSync(new URL('../src/ui/ui.ts', import.meta.url), 'utf8');
const SOLE_Y = -0.621;
const DT = 1 / 60;

interface Cycle {
  period: number;        // average time between left-foot plants (s)
  flightFrac: number;    // share of frames with both boots off the ground
  longestFlight: number; // s
  flightLift: number;    // highest the lower of the two boots gets while both are airborne (m)
  drift: number;         // worst planted foot slide per frame (m)
  legAmp: number;        // hip swing range (rad)
  kneeMax: number;       // highest knee bend (rad)
  lean: number;          // max forward torso lean (rad)
  torsoYaw: number;      // max shoulder twist (rad)
  hipYaw: number;        // max hip twist (rad)
  counter: number;       // min of (torso.y * hip yaw) sign check: negative = counter-rotating
  armSwing: number;      // free (left) arm swing range (rad)
  elbowBent: number;     // most negative (bent) left elbow angle (rad)
  elbowBentR: number;    // most negative (bent) right elbow angle (rad)
}

function measure(state: 'walk' | 'run', speed: number, line: string | null = 'mercenary'): Cycle {
  const rig = new HeroRig(line, 0, null, { detail: 'high' });
  rig.root.position.set(0, 0, 0);
  const v = new THREE.Vector3();
  const ref = new THREE.Vector3();
  const footLow = (shin: THREE.Object3D): number => {
    v.set(0, SOLE_Y, -0.125).applyMatrix4(shin.matrixWorld); const heel = v.y;
    v.set(0, SOLE_Y, 0.272).applyMatrix4(shin.matrixWorld); const toe = v.y;
    return Math.min(heel, toe);
  };
  const anim: RigAnim = { state, move: 1, attack: -1, cast: -1, speed };
  const onsets: number[] = [];
  let prevL = false, seeded = false;
  const prevPlanted = [new THREE.Vector3(), new THREE.Vector3()];
  const wasPlanted = [false, false];
  let flightFrames = 0, frames = 0, curFlight = 0, longestFlight = 0, flightLift = 0;
  let drift = 0, legMin = 9, legMax = -9, kneeMax = 0, lean = 0, torsoYaw = 0, hipYaw = 0, counter = 0;
  let armMin = 9, armMax = -9, elbowL = 0, elbowR = 0;
  for (let i = 0; i < 8 * 60; i++) {
    const t = i * DT;
    rig.root.position.z = speed * t;
    rig.update(DT, t, anim);
    rig.root.updateMatrixWorld(true);
    if (t < 1.2) continue; // let the gait blend settle
    frames++;
    const lowL = footLow(rig.shinL), lowR = footLow(rig.shinR);
    const onL = lowL < 0.0008, onR = lowR < 0.0008;
    if (seeded && onL && !prevL) onsets.push(t);
    prevL = onL; seeded = true;
    if (!onL && !onR) {
      flightFrames++;
      curFlight += DT;
      longestFlight = Math.max(longestFlight, curFlight);
      flightLift = Math.max(flightLift, Math.min(lowL, lowR));
    } else curFlight = 0;
    for (let li = 0; li < 2; li++) {
      const shin = li === 0 ? rig.shinL : rig.shinR;
      const low = li === 0 ? lowL : lowR;
      if (low < 0.0008) {
        v.set(0, SOLE_Y, 0).applyMatrix4(shin.matrixWorld); ref.set(v.x, 0, v.z);
        if (wasPlanted[li]) drift = Math.max(drift, Math.hypot(ref.x - prevPlanted[li].x, ref.z - prevPlanted[li].z));
        prevPlanted[li].copy(ref); wasPlanted[li] = true;
      } else wasPlanted[li] = false;
    }
    legMin = Math.min(legMin, rig.legL.rotation.x, rig.legR.rotation.x);
    legMax = Math.max(legMax, rig.legL.rotation.x, rig.legR.rotation.x);
    kneeMax = Math.max(kneeMax, rig.shinL.rotation.x, rig.shinR.rotation.x);
    lean = Math.max(lean, rig.torso.rotation.x);
    torsoYaw = Math.max(torsoYaw, Math.abs(rig.torso.rotation.y));
    hipYaw = Math.max(hipYaw, Math.abs(rig.legL.rotation.y));
    counter = Math.min(counter, rig.torso.rotation.y * rig.legL.rotation.y);
    armMin = Math.min(armMin, rig.armL.rotation.x); armMax = Math.max(armMax, rig.armL.rotation.x);
    elbowL = Math.min(elbowL, rig.foreL.rotation.x);
    elbowR = Math.min(elbowR, rig.foreR.rotation.x);
  }
  const gaps: number[] = [];
  for (let i = 1; i < onsets.length; i++) gaps.push(onsets[i] - onsets[i - 1]);
  assert.ok(gaps.length >= 4, `${state} @${speed}: found ${onsets.length} left foot plants`);
  const period = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  return {
    period, flightFrac: flightFrames / frames, longestFlight, flightLift, drift,
    legAmp: legMax - legMin, kneeMax, lean, torsoYaw, hipYaw, counter,
    armSwing: armMax - armMin, elbowBent: elbowL, elbowBentR: elbowR
  };
}

test('hero default moving speed is a 20 mph run; desktop Shift keeps the 1.22x sprint; mount stays 50 mph', () => {
  assert.equal(HERO_RUN_MPH, 20);
  assert.ok(Math.abs(HERO_RUN_MPS - 8.9408) < 1e-9, `20 mph = 8.9408 m/s (got ${HERO_RUN_MPS})`);
  assert.equal(HERO_SPRINT_MULT, 1.22);
  assert.ok(Math.abs(HERO_SPRINT_MPS - HERO_RUN_MPS * 1.22) < 1e-9, 'sprint is the same 1.22x boost');
  assert.ok(Math.abs(HERO_SPRINT_MPH - 24.4) < 1e-9 && Math.abs(HERO_SPRINT_MPS * 2.2369362920544 - 24.4) < 1e-3, 'sprint is 24.4 mph');
  assert.equal(MOUNT_SPEED_MPH, 50);
  assert.ok(Math.abs(MOUNT_SPEED_MPS - 22.352) < 1e-9, 'mount speed is unchanged at 50 mph');
  assert.ok(HERO_SPRINT_MPS > HERO_RUN_MPS && HERO_SPRINT_MPS < MOUNT_SPEED_MPS, 'sprint is faster than default and slower than a mount');
});

test('mobile touch browsers auto-run on movement; desktop keeps the Shift burst; one speed feeds stick, WASD, click/tap and lock chase', () => {
  const update = game.slice(game.indexOf('private updatePlayer(dt: number, time: number): void'));
  const body = update.slice(0, update.indexOf('\n  private updateCamera'));
  // Touch/mobile auto run: the touch check is the one Input exposes for the touch controls (isTouch or coarse pointer).
  assert.ok(/get mobile\(\): boolean \{\s*return this\.isTouch \|\| \(typeof window !== 'undefined' && !!window\.matchMedia\?\.\('\(pointer: coarse\)'\)\.matches\);/.test(input), 'Input.mobile is the existing touch / coarse-pointer check');
  assert.ok(/if \(game\.input\.mobile\) document\.body\.classList\.add\('touch'\);/.test(ui), 'the same check still decides touch controls vs click controls');
  assert.ok(/const sprint = !this\.input\.mobile && \(this\.input\.key\('ShiftLeft'\) \|\| this\.input\.key\('ShiftRight'\)\);/.test(body), 'Shift sprint is desktop only; mobile never needs Shift');
  assert.ok(/const speed = this\.mountOn && !inArena \? MOUNT_SPEED_MPS : HERO_RUN_MPS \* \(sprint \? HERO_SPRINT_MULT : 1\);/.test(body), 'moving always runs at HERO_RUN_MPS (20 mph) on mobile and on desktop, with the HERO_SPRINT_MULT burst added only on desktop Shift');
  assert.ok(!/\b8\.6\b/.test(game), 'no old 8.6 m/s hero speed left in game.ts');
  assert.ok(/stepLockChase\(this\.pos\.x, this\.pos\.z, m\.x, m\.z, lockReach\(this\.jobId, m\.radius\), speed, dt, s\);/.test(body), 'click/tap attack lock chase uses the default speed');
  assert.ok(/this\.moveHero\(this\.pos\.x \+ mx \* speed \* dt, this\.pos\.z \+ mz \* speed \* dt\);/.test(body), 'stick and WASD use the default speed');
  assert.ok(/const step = Math\.min\(d, speed \* dt\);/.test(body) && /this\.moveHero\(this\.pos\.x \+ mx \* step, this\.pos\.z \+ mz \* step\);/.test(body), 'click/tap-to-move uses the default speed');
  // Default movement selects the run gait, never walk; the lock chase shares the same hero rig and run state.
  assert.ok(/ra\.state = moving \? 'run' : \(this\.attackAnim >= 0 \? 'attack' : 'idle'\);/.test(body), 'moving always uses the run cycle');
  assert.ok(!/'walk'/.test(body), 'walk cycle is not selected by hero movement');
  assert.ok(/ra\.move = moving \? Math\.min\(1, Math\.max\(0\.35, this\.heroRigSpd \/ HERO_RUN_MPS\)\) : 0;/.test(body), 'run blend reaches full at the default speed');
  assert.ok(/ra\.speed = this\.heroRigSpd;/.test(body), 'the run stride is driven by the real hero speed');
});

test('run cycle at 20 mph is a real fast run: flight phase, long stride, planted boots, lean and pumping arms', () => {
  const speed = HERO_RUN_MPS;
  const T = GAIT_R.step / (GAIT_R.duty * speed); // full two-step cycle
  assert.ok(GAIT_R.duty < 0.5, `run duty is ${GAIT_R.duty} (below 0.5 leaves a flight phase with both boots off the ground)`);
  assert.ok(T > 0.36 && T < 0.46, `full stride cycle at 20 mph is ${T.toFixed(3)} s`);
  const cadence = 120 / T;
  assert.ok(cadence > 250 && cadence < 340, `cadence is ${cadence.toFixed(1)} steps a minute`);
  assert.ok(GAIT_R.step > GAIT_W.step * 1.4, 'run stride is much longer than the town walk stride');
  assert.ok(GAIT_R.fold >= 1.2 && GAIT_R.hip >= 0.45, 'run folds the knee and lifts the thigh high in swing');
  assert.ok(GAIT_R.torsoLean >= 0.15 && GAIT_R.shoulderYaw >= 0.15 && GAIT_R.hipYaw >= 0.05, 'run leans the torso and counter-rotates shoulders and hips');
  assert.ok(GAIT_R.armSwing >= 0.4 && GAIT_R.elbowL >= 0.6 && GAIT_R.elbowR >= 0.5, 'run pumps bent arms');

  const c = measure('run', speed);
  // Stride length at 20 mph: the cycle the rig actually plays matches the tuned period and the real speed.
  assert.ok(Math.abs(c.period - T) < 0.035, `measured stride period ${c.period.toFixed(3)} s matches the tuned ${T.toFixed(3)} s`);
  const stride = speed * c.period;
  assert.ok(stride > 3.3 && stride < 3.9, `one stride cycle covers ${stride.toFixed(2)} m at 20 mph (step length ${(stride / 2).toFixed(2)} m)`);
  // Flight phase: both boots off the ground together for a long part of every cycle.
  assert.ok(c.flightFrac > 0.2, `both boots are off the ground for ${(c.flightFrac * 100).toFixed(1)}% of the run`);
  assert.ok(c.longestFlight > 0.03, `each flight phase lasts ${(c.longestFlight * 1000).toFixed(0)} ms`);
  assert.ok(c.flightLift > 0.04, `in flight the lower boot is ${(c.flightLift * 100).toFixed(1)} cm off the ground`);
  // No skating: planted boots grip the paving.
  assert.ok(c.drift < 0.004, `planted foot slides only ${(c.drift * 1000).toFixed(2)} mm per frame`);
  // Run posture and arm pump.
  assert.ok(c.legAmp > 1.2 && c.kneeMax > 1.6 && c.kneeMax <= 2.3, `thigh swing ${c.legAmp.toFixed(2)} rad, knee fold up to ${c.kneeMax.toFixed(2)} rad`);
  assert.ok(c.lean > 0.2, `torso leans forward ${c.lean.toFixed(2)} rad`);
  assert.ok(c.torsoYaw > 0.12 && c.hipYaw > 0.04, `shoulders twist ${c.torsoYaw.toFixed(2)} rad and hips ${c.hipYaw.toFixed(2)} rad`);
  assert.ok(c.counter < -0.002, 'shoulders and hips counter-rotate (opposite twist signs)');
  assert.ok(c.armSwing > 0.8 && c.elbowBent < -0.9 && c.elbowBentR < -0.5, `free arm swings ${c.armSwing.toFixed(2)} rad with bent elbows (${c.elbowBent.toFixed(2)} / ${c.elbowBentR.toFixed(2)})`);
});

test('run stride length follows the real speed: desktop Shift sprint raises the cadence 1.22x at the same stride', () => {
  const cRun = measure('run', HERO_RUN_MPS);
  const cSp = measure('run', HERO_SPRINT_MPS);
  const TRun = GAIT_R.step / (GAIT_R.duty * HERO_RUN_MPS);
  const TSp = GAIT_R.step / (GAIT_R.duty * HERO_SPRINT_MPS);
  assert.ok(Math.abs(cSp.period / cRun.period - 1 / HERO_SPRINT_MULT) < 0.06, `sprint period is ${(cSp.period / cRun.period).toFixed(3)} of the default (expected ${(1 / HERO_SPRINT_MULT).toFixed(3)})`);
  assert.ok(cSp.period < cRun.period && Math.abs(cSp.period - TSp) < 0.03, `sprint cycle is ${cSp.period.toFixed(3)} s (tuned ${TSp.toFixed(3)} s)`);
  const strideRun = HERO_RUN_MPS * cRun.period, strideSp = HERO_SPRINT_MPS * cSp.period;
  assert.ok(strideRun > GAIT_R.step / GAIT_R.duty - 0.25 && Math.abs(strideSp - strideRun) < 0.15, `stride stays ${strideRun.toFixed(2)} m at 20 mph and ${strideSp.toFixed(2)} m at 24.4 mph (no foot skate)`);
  assert.ok(Math.abs(TSp - TRun / HERO_SPRINT_MULT) < 1e-9, 'tuned sprint cycle is the default cycle divided by the 1.22x boost');
  assert.ok(cSp.flightFrac > 0.2 && cSp.drift < 0.004, 'sprint still flies and still grips');
});

test('gait choice by speed: the run flies, the town walk never leaves the ground', () => {
  const run = measure('run', HERO_RUN_MPS);
  const walk = measure('walk', 1.5);
  assert.ok(run.flightFrac > 0.2 && run.flightLift > 0.04, 'run has a flight phase');
  assert.ok(walk.flightFrac === 0 && walk.flightLift < 0.002, 'walk keeps at least one boot planted at all times');
  const Tw = GAIT_W.step / (GAIT_W.duty * 1.5);
  assert.ok(Math.abs(walk.period - Tw) < 0.035, `walk cycle stays ${walk.period.toFixed(3)} s (tuned ${Tw.toFixed(3)} s)`);
  assert.ok(walk.drift < 0.004, 'walk boots stay planted');
  assert.ok(run.legAmp > walk.legAmp * 1.3 && run.kneeMax > walk.kneeMax + 0.3, 'run swings the legs far wider than the walk');
  assert.ok(run.lean > walk.lean + 0.1, 'only the run leans the torso forward');
});
