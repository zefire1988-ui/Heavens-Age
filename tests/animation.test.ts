// Regression tests for the organic (Flyff-like) hero animation pass.
// 1. Joints stay inside human limits over every clip.
// 2. Feet do not slide on the ground in walk and run (stance foot stays fixed while the body travels).
// 3. Weapon stays gripped in the hand through attack and cast.
// 4. Idle has visible motion over time (breath, weight shift, toe bounce, head, arms) and both feet flat.
// 5. Every one-shot clip starts and ends on the idle pose, and walk / run loop seamlessly.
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
import { HeroRig, GAIT_R, GAIT_W, type RigAnim } from '../src/entities/rig';

const SOLE_Y = -0.621;
const mk = (detail: 'high' | 'low' = 'high', line: string | null = 'mercenary', tier = 0): HeroRig => new HeroRig(line, tier, null, { detail });
const IDLE: RigAnim = { state: 'idle', move: 0, attack: -1, cast: -1 };
const DT = 1 / 60;

type Driver = { name: string; frames: number; anim: (i: number, t: number) => RigAnim; inPlace?: boolean };

function clips(): Driver[] {
  const oneShot = (name: string, field: 'attack' | 'cast' | 'hit' | 'dodge' | 'jump'): Driver => ({
    name, frames: 61,
    anim: (i) => {
      const p = i / 60;
      const a: RigAnim = { state: field === 'hit' || field === 'dodge' || field === 'jump' ? 'idle' : field, move: 0, attack: -1, cast: -1 };
      a[field] = p;
      return a;
    }
  });
  return [
    { name: 'idle', frames: 8 * 60, anim: (_i, t) => ({ ...IDLE, speed: 0 }), inPlace: true },
    { name: 'walk', frames: 4 * 60, anim: (i) => ({ state: 'walk', move: 1, attack: -1, cast: -1, speed: 1.5 }), inPlace: true },
    { name: 'run', frames: 4 * 60, anim: () => ({ state: 'run', move: 1, attack: -1, cast: -1, speed: 8.6 }), inPlace: true },
    oneShot('attack', 'attack'),
    oneShot('cast', 'cast'),
    oneShot('hit', 'hit'),
    oneShot('dodge', 'dodge'),
    oneShot('jump', 'jump'),
  ];
}

test('every clip keeps joints inside human limits', () => {
  const rig = mk();
  const limit = (v: number, lo: number, hi: number, what: string) => {
    assert.ok(Number.isFinite(v) && v >= lo && v <= hi, `${what} = ${v.toFixed(3)} outside [${lo}, ${hi}]`);
  };
  for (const c of clips()) {
    for (let i = 0; i < c.frames; i++) {
      const t = i * DT;
      rig.update(DT, t, c.anim(i, t));
      const tag = `${c.name} frame ${i}`;
      for (const [nm, leg] of [['legL', rig.legL], ['legR', rig.legR]] as const) limit(leg.rotation.x, -1.7, 0.9, `${tag} ${nm}.x`);
      for (const [nm, shin] of [['shinL', rig.shinL], ['shinR', rig.shinR]] as const) {
        limit(shin.rotation.x, -0.01, 2.3, `${tag} ${nm}.x`);
        limit(shin.rotation.z, -0.35, 0.35, `${tag} ${nm}.z`);
      }
      for (const [nm, arm] of [['armL', rig.armL], ['armR', rig.armR]] as const) {
        limit(arm.rotation.x, -3.0, 1.0, `${tag} ${nm}.x`);
        limit(arm.rotation.z, -1.2, 1.2, `${tag} ${nm}.z`);
      }
      for (const [nm, fore] of [['foreL', rig.foreL], ['foreR', rig.foreR]] as const) limit(fore.rotation.x, -2.8, 2.35, `${tag} ${nm}.x`);
      limit(rig.torso.rotation.x, -0.6, 0.8, `${tag} torso.x`);
      limit(rig.torso.rotation.y, -0.95, 0.95, `${tag} torso.y`);
      limit(rig.torso.rotation.z, -0.25, 0.25, `${tag} torso.z`);
      limit(rig.head.rotation.x, -0.5, 0.5, `${tag} head.x`);
      limit(rig.head.rotation.y, -0.4, 0.4, `${tag} head.y`);
    }
    // Return the rig to rest between clips.
    for (let i = 0; i < 90; i++) rig.update(DT, i * DT, IDLE);
  }
});

test('feet stay planted with no sliding in walk and run', () => {
  const v = new THREE.Vector3();
  const ref = new THREE.Vector3();
  const footWorld = (shin: THREE.Object3D, z: number, out: THREE.Vector3, ry: boolean): void => {
    out.set(0, SOLE_Y, z).applyMatrix4(shin.matrixWorld);
    if (ry) out.y = 0;
  };
  for (const c of [
    { state: 'walk' as const, speed: 1.5, seconds: 4.5 },
    { state: 'run' as const, speed: 6.5, seconds: 3.5 },
    { state: 'run' as const, speed: 8.6, seconds: 3.0 },
    { state: 'run' as const, speed: 4.4704, seconds: 3.5 },
  ]) {
    const rig = mk();
    rig.root.position.set(0, 0, 0);
    let t = 0, planted = 0, maxDrift = 0, maxPlantY = 0;
    const prevPlanted = [false, false];
    const prev = [new THREE.Vector3(), new THREE.Vector3()];
    const frames = Math.round(c.seconds / DT);
    for (let i = 0; i < frames; i++) {
      t = i * DT;
      rig.root.position.z = c.speed * t; // the hero travels forward at the ground speed passed to the rig
      rig.update(DT, t, { state: c.state, move: 1, attack: -1, cast: -1, speed: c.speed });
      rig.root.updateMatrixWorld(true);
      if (t < 1.2) continue; // let the gait blend settle first
      const shins = [rig.shinL, rig.shinR];
      for (let li = 0; li < 2; li++) {
        const shin = shins[li];
        footWorld(shin, -0.125, v, false); const heelY = v.y;
        footWorld(shin, 0.272, v, false); const toeY = v.y;
        const low = Math.min(heelY, toeY);
        footWorld(shin, 0, ref, true); // under-ankle sole reference point, horizontal only
        const onGround = low < 0.0008;
        if (onGround) {
          planted++;
          maxPlantY = Math.max(maxPlantY, Math.abs(low));
          if (prevPlanted[li]) maxDrift = Math.max(maxDrift, Math.hypot(ref.x - prev[li].x, ref.z - prev[li].z));
          prev[li].copy(ref); prevPlanted[li] = true;
        } else prevPlanted[li] = false;
      }
    }
    assert.ok(planted > frames * 0.3, `${c.state} @${c.speed}: ${planted} planted foot frames`);
    assert.ok(maxPlantY < 0.003, `${c.state} @${c.speed}: planted sole sits on the ground (${(maxPlantY * 1000).toFixed(2)} mm)`);
    assert.ok(maxDrift < 0.004, `${c.state} @${c.speed}: planted foot slides ${(maxDrift * 1000).toFixed(2)} mm per frame`);
  }
});

test('weapon stays gripped in the hand through attack and cast', () => {
  for (const [line, tier] of [['mercenary', 0], ['mercenary', 2], ['magician', 2]] as [string, number][]) {
    const rig = mk('high', line, tier);
    assert.equal(rig.weapon.parent, rig.sockets.handR, `${line} tier ${tier}: weapon sits in the right hand socket`);
    const pos = rig.weapon.position.clone(), quat = rig.weapon.quaternion.clone();
    const rel = new THREE.Matrix4();
    for (const field of ['attack', 'cast'] as const) {
      for (let i = 0; i <= 30; i++) {
        const p = i / 30;
        const a: RigAnim = { state: field, move: 0, attack: -1, cast: -1 };
        a[field] = p;
        rig.update(DT, i * DT, a);
        rig.root.updateMatrixWorld(true);
        assert.ok(rig.weapon.position.distanceTo(pos) < 1e-9 && rig.weapon.quaternion.angleTo(quat) < 1e-6, `${line} ${field} ${p.toFixed(2)}: grip offset unchanged`);
        // Grip point (weapon origin) stays on the hand socket to sub-millimetre accuracy.
        rel.multiplyMatrices(new THREE.Matrix4().copy(rig.sockets.handR.matrixWorld).invert(), rig.weapon.matrixWorld);
        const e = rel.elements;
        assert.ok(Math.abs(e[12]) < 1e-6 && Math.abs(e[13]) < 1e-6 && Math.abs(e[14]) < 1e-6, `${line} ${field} ${p.toFixed(2)}: weapon follows the hand`);
      }
    }
  }
});

test('idle has visible motion over time and both feet stay flat', () => {
  const rig = mk();
  let minChest = 9, maxChest = -9, minHead = 9, maxHead = -9, minArm = 9, maxArm = -9, minHip = 9, maxHip = -9;
  let minLean = 9, maxLean = -9, minY = 9, maxY = -9, bounceLift = 0, maxPitch = 0, minPitch = 0;
  for (let i = 0; i < 8 * 60; i++) {
    const t = i * DT;
    rig.update(DT, t, IDLE);
    minChest = Math.min(minChest, rig.torso.position.y); maxChest = Math.max(maxChest, rig.torso.position.y);
    minHead = Math.min(minHead, rig.head.rotation.y); maxHead = Math.max(maxHead, rig.head.rotation.y);
    minArm = Math.min(minArm, rig.armL.rotation.x); maxArm = Math.max(maxArm, rig.armL.rotation.x);
    minHip = Math.min(minHip, rig.body.position.x); maxHip = Math.max(maxHip, rig.body.position.x);
    minLean = Math.min(minLean, rig.torso.rotation.z); maxLean = Math.max(maxLean, rig.torso.rotation.z);
    minY = Math.min(minY, rig.body.position.y); maxY = Math.max(maxY, rig.body.position.y);
    if (t > 2.0 && t < 3.2) {
      const pitch = rig.legL.rotation.x + rig.shinL.rotation.x;
      maxPitch = Math.max(maxPitch, pitch); minPitch = Math.min(minPitch, pitch);
      bounceLift = Math.max(bounceLift, Math.abs(rig.legL.rotation.x));
    }
  }
  assert.ok(maxChest - minChest > 0.008, `breathing range ${(maxChest - minChest).toFixed(4)}`);
  assert.ok(maxHead - minHead > 0.025, `head turn range ${(maxHead - minHead).toFixed(4)}`);
  assert.ok(maxArm - minArm > 0.04, `loose arm swing range ${(maxArm - minArm).toFixed(4)}`);
  assert.ok(maxHip - minHip > 0.03, `weight shift range ${(maxHip - minHip).toFixed(4)}`);
  assert.ok(maxLean - minLean > 0.02, `torso sway range ${(maxLean - minLean).toFixed(4)}`);
  assert.ok(maxY - minY > 0.008, `toe bounce lifts the body ${(maxY - minY).toFixed(4)}`);
  assert.ok(maxPitch < 0.003 && minPitch > -0.003, `both boots flat at idle (max boot pitch ${(Math.max(maxPitch, -minPitch) * 1000).toFixed(2)} mrad)`);
  assert.ok(bounceLift < 0.001, 'no toe bounce in the quiet window');
});

test('clips start and end on the idle pose, and walk / run loop without a jump', () => {
  const sample = (rig: HeroRig): number[] => {
    rig.root.updateMatrixWorld(true);
    const pts: number[] = [];
    const v = new THREE.Vector3();
    for (const o of [rig.body, rig.torso, rig.head, rig.armL, rig.armR, rig.foreL, rig.foreR, rig.legL, rig.legR, rig.shinL, rig.shinR, rig.sockets.handR, rig.sockets.handL] as THREE.Object3D[]) {
      o.getWorldPosition(v); pts.push(v.x, v.y, v.z);
    }
    return pts;
  };
  const base = mk();
  base.update(0, 0, IDLE);
  const basePts = sample(base);
  const maxDiff = (a: number[], b: number[]): number => { let m = 0; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i])); return m; };
  for (const field of ['attack', 'cast', 'hit', 'dodge', 'jump'] as const) {
    for (const p of [0, 1]) {
      const rig = mk();
      rig.update(0, 0, IDLE);
      const a: RigAnim = { state: field === 'attack' || field === 'cast' ? field : 'idle', move: 0, attack: -1, cast: -1 };
      a[field] = p;
      rig.update(0, 0, a);
      const d = maxDiff(basePts, sample(rig));
      assert.ok(d < 1e-3, `${field} at progress ${p} differs from the idle pose by ${d.toFixed(5)}`);
    }
    // No frame-to-frame pop inside the clip (bounded change across 1/60 s steps).
    const rig = mk();
    rig.update(DT, 0, IDLE);
    let prev = sample(rig);
    for (let i = 0; i <= 40; i++) {
      const a: RigAnim = { state: field === 'attack' || field === 'cast' ? field : 'idle', move: 0, attack: -1, cast: -1 };
      a[field] = i / 40;
      rig.update(DT, (i + 1) * DT, a);
      const cur = sample(rig);
      const lim = field === 'dodge' ? 0.8 : 0.35; // the dodge roll is a fast tumble; all other clips are smoother
      assert.ok(maxDiff(prev, cur) < lim, `${field} frame ${i}: pose jumps ${maxDiff(prev, cur).toFixed(3)} m in one step`);
      prev = cur;
    }
  }
  // Walk and run: one full stride later the legs are back in the same pose (seamless loop).
  for (const c of [{ state: 'walk' as const, speed: 1.5, T: GAIT_W.step / (GAIT_W.duty * 1.5) }, { state: 'run' as const, speed: 8.6, T: GAIT_R.step / (GAIT_R.duty * 8.6) }]) {
    const rig = mk();
    for (let i = 0; i < 90; i++) rig.update(DT, i * DT, { state: c.state, move: 1, attack: -1, cast: -1, speed: c.speed });
    const before = [rig.legL.rotation.x, rig.legR.rotation.x, rig.shinL.rotation.x, rig.shinR.rotation.x, rig.armL.rotation.x, rig.armR.rotation.x];
    const steps = 240, h = c.T / steps;
    for (let i = 0; i < steps; i++) rig.update(h, 2 + i * h, { state: c.state, move: 1, attack: -1, cast: -1, speed: c.speed });
    const after = [rig.legL.rotation.x, rig.legR.rotation.x, rig.shinL.rotation.x, rig.shinR.rotation.x, rig.armL.rotation.x, rig.armR.rotation.x];
    let d = 0; for (let i = 0; i < before.length; i++) d = Math.max(d, Math.abs(before[i] - after[i]));
    assert.ok(d < 0.01, `${c.state}: one stride later the legs match the start of the cycle (${d.toFixed(4)} rad)`);
  }
});
