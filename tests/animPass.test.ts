// Regression tests for the organic battle animation pass:
// 1. Phase model: every clip has ordered windup / active / contact / recovery timestamps and gameplay reads them.
// 2. Blending: fast ease-in, slower release, frame-rate independent; a cancelled or chained swing never pops.
// 3. Swing variants: diagonal / overhead / backhand stay inside human joint limits and end on the idle pose.
// 4. Input buffer + cancel window: a dodge never cancels the active frames, hit-stop never feeds gameplay timers.
// 5. Monster swing helper and the shared wiring.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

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
import {
  ATTACK_PHASES, RANGED_PHASES, CAST_PHASES, ATTACK_DUR, CAST_DUR, MOB_ATTACK_DUR, BLEND_IN, BLEND_OUT,
  HITSTOP, SWING_CLIPS, swingVariant, swingClip, inActive, reachedContact, poseBlendK, mobSwingAngle, contactTime, easeOut3
} from '../shared/anim';
import { HeroRig, type RigAnim } from '../src/entities/rig';

const src = (p: string): string => readFileSync(new URL(p, import.meta.url), 'utf8');
const DT = 1 / 60;
const IDLE: RigAnim = { state: 'idle', move: 0, attack: -1, cast: -1 };
const mk = (line: string | null = 'mercenary', tier = 0): HeroRig => new HeroRig(line, tier, null, { detail: 'high' });

test('phase model: every clip has ordered windup, active, contact, recovery and chain timestamps', () => {
  for (const [name, ph, dur] of [['attack', ATTACK_PHASES, ATTACK_DUR], ['ranged', RANGED_PHASES, ATTACK_DUR], ['cast', CAST_PHASES, CAST_DUR]] as const) {
    assert.ok(ph.windupEnd > 0 && ph.windupEnd <= ph.activeStart, `${name}: windup ends before the active window opens`);
    assert.ok(ph.activeStart < ph.contact, `${name}: contact sits inside the active window`);
    assert.ok(ph.contact < ph.activeEnd, `${name}: active window closes after contact`);
    assert.ok(ph.activeEnd <= ph.chain && ph.chain < ph.end, `${name}: chain point is in the late active / recovery`);
    assert.equal(ph.end, 1);
    assert.ok(dur > 0.3 && dur < 0.8, `${name}: clip length is a real swing`);
    assert.ok(inActive(ph.contact, ph), `${name}: contact is an active frame`);
    assert.ok(!inActive(ph.windupEnd - 0.01, ph), `${name}: windup is not active`);
    assert.ok(!inActive(ph.activeEnd + 0.01, ph), `${name}: recovery is not active`);
    assert.ok(reachedContact(ph.contact, ph) && !reachedContact(ph.contact - 0.01, ph));
    // The active window is a real slice of clip time: 0.1-0.2 s.
    const secs = (ph.activeEnd - ph.activeStart) * dur;
    assert.ok(secs > 0.1 && secs < 0.24, `${name}: active window lasts ${secs.toFixed(3)} s`);
  }
  // Contact times: the hit lands 0.1-0.25 s after the press, not on the press frame.
  const ac = contactTime(ATTACK_DUR, ATTACK_PHASES), rc = contactTime(ATTACK_DUR, RANGED_PHASES), cc = contactTime(CAST_DUR, CAST_PHASES);
  assert.ok(ac > 0.12 && ac < 0.25 && rc > 0.1 && rc < 0.25 && cc > 0.15 && cc < 0.3);
  // Hit-stop lengths sit in the requested bands.
  assert.ok(HITSTOP.light >= 0.03 && HITSTOP.light <= 0.05, 'light hit-stop 30-50 ms');
  assert.ok(HITSTOP.heavy >= 0.08 && HITSTOP.heavy <= 0.13, 'big skill hit-stop 80-130 ms');
  assert.ok(HITSTOP.finisher >= 0.08 && HITSTOP.finisher <= 0.13, 'finisher hit-stop 80-130 ms');
  // Wiring: the game reads the phase table instead of hard-coded guesses.
  const gm = src('../src/core/game.ts');
  assert.ok(/prev < ph\.contact && this\.attackAnim >= ph\.contact\) this\.resolveBasicStrike\(\)/.test(gm), 'basic attack lands on the contact frame');
  assert.ok(/this\.attackVariant = swingVariant\(this\.comboCount\+\+\);[\s\S]{0,320}const clip = swingClip\(this\.attackVariant\); this\.attackPhases = clip\.phases; this\.attackDur = clip\.dur;/.test(gm), 'basic swing picks the clip and phase table of its shape');
  assert.ok(/this\.attackAnim >= this\.attackPhases\.chain/.test(gm), 'chain point read from the phase table');
  assert.ok(/inActive\(this\.attackAnim, this\.attackPhases\)\) return false/.test(gm), 'dodge uses the active window');
  assert.ok(/inActive\(this\.attackAnim, this\.attackPhases\)/.test(gm.slice(gm.indexOf('updateBladeTrail'))), 'blade trail follows the active window');
  assert.ok(/contactTime\(CAST_DUR, CAST_PHASES\), \(\) => \{[\s\S]{0,600}HITSTOP\.heavy/.test(gm), 'heavy skill impact and hit-stop at the cast contact frame');
  assert.ok(/contactTime\(MOB_ATTACK_DUR, ATTACK_PHASES\)/.test(gm), 'monster strike resolves on the contact frame');
  assert.ok(/HITSTOP\.finisher/.test(gm), 'boss slam uses the finisher hit-stop');
  assert.ok(!/dt \/ 0\.44|dt \/ 0\.5|dt \/ 0\.42/.test(gm), 'no hard-coded clip speeds left in the game loop');
});

test('blending: fast ease-in, slower release, frame-rate independent', () => {
  assert.ok(BLEND_IN >= 0.06 && BLEND_IN <= 0.1, 'ease-in about 0.06-0.10 s');
  assert.ok(BLEND_OUT >= 0.2 && BLEND_OUT <= 0.3, 'release about 0.2-0.3 s');
  assert.ok(Math.abs(poseBlendK(BLEND_IN, true) - 0.9) < 1e-9, '90 % of the target in BLEND_IN');
  assert.ok(Math.abs(poseBlendK(BLEND_OUT, false) - 0.95) < 1e-9, '95 % released in BLEND_OUT');
  assert.equal(poseBlendK(0, true), 1, 'zero step applies the pose directly');
  assert.equal(poseBlendK(0, false), 1);
  // Same curve at 30 and 60 fps: remaining distance after 0.2 s is identical (game clock, not frame count).
  const remain = (fps: number, active: boolean, seconds: number): number => {
    let w = 0; const n = Math.round(fps * seconds);
    for (let i = 0; i < n; i++) w += (1 - w) * poseBlendK(1 / fps, active);
    return 1 - w;
  };
  for (const active of [true, false]) {
    const a = remain(30, active, 0.5), b = remain(60, active, 0.5), c = remain(144, active, 0.5);
    assert.ok(Math.abs(a - b) < 1e-6 && Math.abs(b - c) < 1e-6, 'frame-rate independent blend');
  }
  assert.ok(remain(60, false, 0.24) < 0.06, 'pose has released after BLEND_OUT');
  assert.ok(remain(60, true, 0.1) < 0.05, 'pose has arrived after BLEND_IN');
  const rig = src('../src/entities/rig.ts');
  assert.ok(/const kb = poseBlendK\(sdt, clipOn\)/.test(rig), 'rig blends the clip pose with poseBlendK');
  assert.ok(/private apRx = 0;/.test(rig) && /this\.apRx \+= \(tRx - this\.apRx\) \* kb/.test(rig), 'pose blend state is scalars on the rig');
  assert.ok(/armLagV \+= \(\(this\.apRx - this\.armLagP\) \* 420/.test(rig), 'weapon arm / wrist lag spring');
  const blendSrc = rig.slice(rig.indexOf('const kb = poseBlendK'), rig.indexOf('clipYaw += this.apYaw; clipPitch += this.apPitch;'));
  assert.ok(blendSrc.length > 500 && !/new\s+[A-Z][\w.]*\(/.test(blendSrc) && !/=>/.test(blendSrc), 'blend path allocates nothing');
  assert.ok(/this\.relT = sdt > 0 \? Math\.min\(1, this\.relT \+ sdt \/ BLEND_OUT\) : 1/.test(rig), 'release is a fixed BLEND_OUT blend, driven by the game clock');
});

test('swing variants cycle slash, cross slash and the three classic cuts and stay inside human limits', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map(swingVariant), [3, 4, 0, 1, 2, 3, 4, 0]);
  assert.equal(swingVariant(-1), 2, 'negative chain counts wrap safely');
  // Five distinguishable swing shapes, each safe for the joints and each ending exactly on the idle pose.
  const sample = (rig: HeroRig, p: number, variant: number): THREE.Vector3 => {
    rig.update(DT, p * swingClip(variant).dur, { state: 'attack', move: 0, attack: p, cast: -1, variant });
    rig.root.updateMatrixWorld(true);
    return rig.sockets.handR.getWorldPosition(new THREE.Vector3());
  };
  const contactPos: THREE.Vector3[][] = [];
  for (const variant of [0, 1, 2, 3, 4]) {
    const rig = mk();
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 30; i++) {
      const p = i / 30;
      pts.push(sample(rig, p, variant));
      const tag = `variant ${variant} frame ${i}`;
      const lim = (v: number, lo: number, hi: number, what: string): void => { assert.ok(Number.isFinite(v) && v >= lo && v <= hi, `${tag} ${what} = ${v.toFixed(3)} outside [${lo}, ${hi}]`); };
      lim(rig.legL.rotation.x, -1.7, 0.9, 'legL.x'); lim(rig.legR.rotation.x, -1.7, 0.9, 'legR.x');
      lim(rig.shinL.rotation.x, -0.01, 2.3, 'shinL.x'); lim(rig.shinR.rotation.x, -0.01, 2.3, 'shinR.x');
      lim(rig.armL.rotation.x, -3.0, 1.0, 'armL.x'); lim(rig.armR.rotation.x, -3.0, 1.0, 'armR.x');
      lim(rig.armL.rotation.z, -1.2, 1.2, 'armL.z'); lim(rig.armR.rotation.z, -1.2, 1.2, 'armR.z');
      lim(rig.foreL.rotation.x, -2.8, 2.35, 'foreL.x'); lim(rig.foreR.rotation.x, -2.8, 2.35, 'foreR.x');
      lim(rig.torso.rotation.x, -0.6, 0.8, 'torso.x'); lim(rig.torso.rotation.y, -0.95, 0.95, 'torso.y'); lim(rig.torso.rotation.z, -0.25, 0.25, 'torso.z');
      lim(rig.head.rotation.x, -0.5, 0.5, 'head.x'); lim(rig.head.rotation.y, -0.4, 0.4, 'head.y');
    }
    const ci = Math.round(swingClip(variant).phases.contact * 30);
    contactPos.push([pts[ci], pts[Math.min(30, ci + 1)]]); // around the contact frame of this shape
    // Start and end: on the idle pose (fresh rigs, zero step, exact).
    const a = mk(); a.update(0, 0, IDLE);
    const basePts: number[] = [];
    const v = new THREE.Vector3();
    for (const o of [a.body, a.torso, a.head, a.armL, a.armR, a.foreL, a.foreR, a.legL, a.legR, a.shinL, a.shinR, a.sockets.handR] as THREE.Object3D[]) { o.getWorldPosition(v); basePts.push(v.x, v.y, v.z); }
    for (const p of [0, 1]) {
      const b = mk(); b.update(0, 0, IDLE);
      const anim: RigAnim = { state: 'attack', move: 0, attack: p, cast: -1, variant };
      b.update(0, 0, anim);
      b.root.updateMatrixWorld(true);
      let d = 0, k = 0;
      for (const o of [b.body, b.torso, b.head, b.armL, b.armR, b.foreL, b.foreR, b.legL, b.legR, b.shinL, b.shinR, b.sockets.handR] as THREE.Object3D[]) { o.getWorldPosition(v); d = Math.max(d, Math.abs(v.x - basePts[k]), Math.abs(v.y - basePts[k + 1]), Math.abs(v.z - basePts[k + 2])); k += 3; }
      assert.ok(d < 1e-3, `variant ${variant} at progress ${p} differs from idle by ${d.toFixed(5)}`);
    }
  }
  // The five shapes really move the sword hand differently at contact: no two swings look copied.
  for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) {
    const d = Math.min(contactPos[i][0].distanceTo(contactPos[j][0]), contactPos[i][1].distanceTo(contactPos[j][1]));
    assert.ok(d > 0.12, `variants ${i} and ${j} hand positions differ at contact (${d.toFixed(3)} m)`);
  }
  // Clip lengths differ between shapes, so repeated swings do not share one fixed tempo.
  const durs = SWING_CLIPS.map((c) => c.dur);
  assert.ok(new Set(durs).size >= 4, `swing clip lengths vary (${durs.join(', ')})`);
});

test('a cancelled or chained swing blends out instead of cutting, and settles on the idle pose', () => {
  const poseOf = (rig: HeroRig): number[] => {
    rig.root.updateMatrixWorld(true);
    const pts: number[] = []; const v = new THREE.Vector3();
    for (const o of [rig.body, rig.torso, rig.head, rig.armR, rig.foreR, rig.sockets.handR, rig.legL, rig.legR, rig.shinL, rig.shinR] as THREE.Object3D[]) { o.getWorldPosition(v); pts.push(v.x, v.y, v.z); }
    return pts;
  };
  const maxDiff = (a: number[], b: number[]): number => { let m = 0; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i])); return m; };
  // 1. Cancel: swing to mid-windup, then the clip is cut (dodge / skill cancels windup). The pose must glide back.
  for (const cancelAt of [0.3, 0.5, 0.8]) {
    const rig = mk();
    for (let i = 0; i < 60; i++) rig.update(DT, i * DT, IDLE);
    let t = 60 * DT;
    for (let i = 0; i <= 30; i++) { rig.update(DT, t, { state: 'attack', move: 0, attack: (i / 30) * cancelAt, cast: -1, variant: 0 }); t += DT; }
    let prev = poseOf(rig), worst = 0;
    for (let i = 0; i < 40; i++) {
      rig.update(DT, t, IDLE); t += DT;
      const cur = poseOf(rig);
      worst = Math.max(worst, maxDiff(prev, cur));
      prev = cur;
    }
    assert.ok(worst < 0.16, `cancel at p=${cancelAt}: biggest single-frame pose step ${worst.toFixed(3)} m (a cut snaps)`);
    // 0.4 s after the cancel the rig is back on the idle pose: within half a centimetre of a rig that only ever idled
    // at the same clock time (idle sway / breathing are functions of time).
    const ref = mk();
    const lastIdx = Math.round(t / DT) - 1;
    for (let i = 0; i <= lastIdx; i++) ref.update(DT, i * DT, IDLE);
    assert.ok(maxDiff(poseOf(rig), poseOf(ref)) < 0.005, `cancel at p=${cancelAt}: pose is back on idle after 0.4 s (diff ${maxDiff(poseOf(rig), poseOf(ref)).toFixed(4)} m)`);
  }
  // 2. Chain: at the chain point a new swing starts from the old pose; the pose moves with bounded steps and no
  //    frame-to-frame pop across the hand-over (same bound as the smoothness test for a single clip).
  const rig = mk();
  for (let i = 0; i < 30; i++) rig.update(DT, i * DT, IDLE);
  let t = 30 * DT, prev = poseOf(rig), worstChain = 0;
  for (let i = 0; i < 60; i++) {
    const p = Math.min(1, i / 36); // first swing 0 -> 1 over 0.6 s
    const chain = p >= ATTACK_PHASES.chain;
    const anim: RigAnim = chain
      ? { state: 'attack', move: 0, attack: ((i - 22) / 26) % 1, cast: -1, variant: swingVariant(1) }
      : { state: 'attack', move: 0, attack: p, cast: -1, variant: swingVariant(0) };
    rig.update(DT, t, anim); t += DT;
    const cur = poseOf(rig);
    if (i > 22) worstChain = Math.max(worstChain, maxDiff(prev, cur));
    prev = cur;
  }
  assert.ok(worstChain < 0.35, `chained swing: biggest single-frame pose step ${worstChain.toFixed(3)} m`);
  // 3. Abrupt clip end at p=1 followed by idle: no snap back to the bind pose (the tables end on idle anyway).
  const r2 = mk();
  for (let i = 0; i < 20; i++) r2.update(DT, i * DT, { state: 'attack', move: 0, attack: i / 20, cast: -1, variant: 1 });
  let pv = poseOf(r2), worstEnd = 0;
  for (let i = 0; i < 20; i++) { r2.update(DT, (20 + i) * DT, IDLE); const c = poseOf(r2); worstEnd = Math.max(worstEnd, maxDiff(pv, c)); pv = c; }
  assert.ok(worstEnd < 0.12, `clip end -> idle: biggest single-frame step ${worstEnd.toFixed(3)} m`);
});

test('monster swing helper: raise, fast slam, ease back; input buffer and hit-stop wiring', () => {
  assert.equal(mobSwingAngle(0), 0);
  assert.equal(mobSwingAngle(1), 0);
  assert.ok(mobSwingAngle(0.1) < -0.5 && mobSwingAngle(0.2) < -1.2, 'arm raises in the windup');
  assert.ok(mobSwingAngle(0.5) > 0.4, 'arm slams forward by contact');
  let lo = 9, hi = -9;
  for (let i = 0; i <= 200; i++) { const a = mobSwingAngle(i / 200); lo = Math.min(lo, a); hi = Math.max(hi, a); }
  assert.ok(lo >= -1.51 && hi <= 0.76, `mob swing bounded (${lo.toFixed(2)}..${hi.toFixed(2)})`);
  // Fast-in / slow-out ease: more than half of the segment covered in the first quarter.
  assert.ok(easeOut3(0.25) > 0.5 && easeOut3(1) === 1 && easeOut3(0) === 0);
  // Wiring for the input buffer, hit-stop and mob animation.
  const gm = src('../src/core/game.ts');
  assert.ok(/this\.attackBuffer = ATTACK_BUFFER;[\s\S]{0,200}return true;/.test(gm), 'a press during a swing is buffered');
  assert.ok(/this\.attackBuffer = Math\.max\(0, this\.attackBuffer - dt\)/.test(gm), 'buffer counts down on real time, not animation time');
  assert.ok(/private startBasicSwing\(basic: BasicAttack\)/.test(gm) && /this\.atkCd = 0\.72 \/ Math\.min\(2\.5, haste\)/.test(gm), 'cooldown rule unchanged');
  assert.ok(/this\.attackVariant = swingVariant\(this\.comboCount\+\+\)/.test(gm), 'chained swings cycle the variant');
  assert.ok(/this\.attackAnim \+= adt \/ this\.attackDur/.test(gm), 'swing clock runs with the shape clip length');
  // Hit-stop freezes visuals only: the simulation step no longer slows for it, and animDt feeds the animation clocks.
  assert.ok(!/this\.hitStop > 0\) \{ this\.hitStop = Math\.max\(0, this\.hitStop - dt\); sdt = dt \* 0\.08; \}/.test(gm), 'hit-stop no longer slows the gameplay step');
  assert.ok(/if \(this\.hitStop > 0\) this\.hitStop = Math\.max\(0, this\.hitStop - dt\);\n\s*else if \(sm < 1\) sdt = dt \* sm;\n\s*this\.animDt = this\.hitStop > 0 \? 0 : sdt;/.test(gm), 'hit-stop only zeroes the animation step');
  assert.ok(/this\.rig\.update\(this\.animDt, this\.animTime, ra\)/.test(gm), 'hero rig runs on the frozen-able animation clock');
  assert.ok(/this\.attackAnim \+= adt \/ this\.attackDur/.test(gm) && /this\.heroHitAnim \+= adt \/ 0\.32/.test(gm), 'clip clocks run on animDt');
  assert.ok(/m\.attackAnim \+= this\.animDt \/ MOB_ATTACK_DUR/.test(gm) && /m\.hitT = Math\.max\(0, m\.hitT - this\.animDt\)/.test(gm), 'monster swing and flinch hold during hit-stop');
  assert.ok(/mobSwingAngle\(m\.attackAnim\)/.test(gm), 'monster arms use the shared phase swing');
  assert.ok(/a\.attackAnim \+= this\.animDt \/ ATTACK_DUR/.test(gm), 'party allies use the same clip and blend');
  assert.ok(/variant: swingVariant\(m\.stagger\)/.test(gm), 'arena bot uses swing variants');
});
