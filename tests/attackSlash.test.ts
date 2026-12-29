// Regression tests for the hero's slash and cross-slash attack animations.
// 1. Rotation and timing: five swing shapes cycle through the basic attack, the two new shapes (slash, cross slash)
//    come first, each shape has its own clip length and phase table, and gameplay reads those timestamps: damage lands
//    on the contact frame, never before.
// 2. Slash shape: one fast diagonal sweep of the greatsword from high on the right side down across the body to the
//    lower left, reaching the target at the contact frame.
// 3. Cross slash shape: two quick sweeps that cross in front of the hero (upper left to lower right, then upper right
//    to lower left), both inside the active blade-trail window, first sweep reaching the target at contact.
// 4. Lunge: a short forward lunge at contact and a small step back to the start pose in recovery; feet stay on the
//    floor and end where they started.
// 5. Smoothness and cost: no frame-to-frame snapping on any shape or across a chained rotation, and the new path is
//    table-driven with no per-frame allocations and no extra draw calls or textures.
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
import { HeroRig, type RigAnim } from '../src/entities/rig';
import { HERO_SWORD } from '../src/entities/heroSword';
import {
  SWING_CLIPS, SWING_SHAPES, SLASH_PHASES, CROSS_PHASES, swingVariant, swingClip, contactTime
} from '../shared/anim';

const src = (p: string): string => readFileSync(new URL(p, import.meta.url), 'utf8');
const DT = 1 / 60;
const SOLE_Y = -0.621;
const IDLE: RigAnim = { state: 'idle', move: 0, attack: -1, cast: -1 };
const SLASH = 3;
const CROSS = 4;
const mk = (): HeroRig => new HeroRig('mercenary', 0, null, { detail: 'high' });
const tipL = new THREE.Vector3(0, HERO_SWORD.tipY, 0);

interface Sample {
  p: number;
  tip: THREE.Vector3;
  hand: THREE.Vector3;
  bodyZ: number;
  footL: THREE.Vector3;
  footR: THREE.Vector3;
  soleMin: number;
  leftSoleMin: number;
  joints: number[];
}

const TRACKED = ['body', 'torso', 'head', 'armL', 'armR', 'foreL', 'foreR', 'legL', 'legR', 'shinL', 'shinR', 'sockets.handR'] as const;

function footPoint(rig: HeroRig, side: 'L' | 'R', z: number): THREE.Vector3 {
  const shin = side === 'L' ? rig.shinL : rig.shinR;
  return new THREE.Vector3(0, SOLE_Y, z).applyMatrix4(shin.matrixWorld);
}

function readSample(rig: HeroRig, p: number): Sample {
  rig.root.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  const joints: number[] = [];
  for (const name of TRACKED) {
    const o = name === 'sockets.handR' ? rig.sockets.handR : (rig as any)[name] as THREE.Object3D;
    o.getWorldPosition(v); joints.push(v.x, v.y, v.z);
  }
  const leftSoleMin = Math.min(footPoint(rig, 'L', -0.125).y, footPoint(rig, 'L', 0.272).y);
  const soleMin = Math.min(leftSoleMin, footPoint(rig, 'R', -0.125).y, footPoint(rig, 'R', 0.272).y);
  return {
    p,
    tip: tipL.clone().applyMatrix4(rig.weapon.matrixWorld),
    hand: rig.sockets.handR.getWorldPosition(new THREE.Vector3()),
    bodyZ: rig.body.position.z,
    footL: footPoint(rig, 'L', 0),
    footR: footPoint(rig, 'R', 0),
    soleMin,
    leftSoleMin,
    joints
  };
}

/** Plays one attack clip at 60 fps from an idle rig and returns a sample per frame. */
function track(variant: number): Sample[] {
  const rig = mk();
  for (let i = 0; i < 90; i++) rig.update(DT, i * DT, IDLE);
  const clip = swingClip(variant);
  const steps = Math.round(clip.dur / DT);
  const out: Sample[] = [];
  for (let i = 1; i <= steps; i++) {
    const p = i / steps;
    rig.update(DT, 2 + i * DT, { state: 'attack', move: 0, attack: p, cast: -1, variant });
    out.push(readSample(rig, p));
  }
  return out;
}

const firstAtOrAfter = (s: Sample[], p: number): Sample => s.find((x) => x.p >= p - 1e-9) ?? s[s.length - 1];
const pick = (s: Sample[], test: (x: Sample) => boolean): Sample => {
  const list = s.filter(test);
  assert.ok(list.length > 0, 'expected at least one matching frame');
  return list[0];
};
const extreme = (s: Sample[], test: (x: Sample) => boolean, val: (x: Sample) => number, max: boolean): Sample => {
  const list = s.filter(test);
  assert.ok(list.length > 0, 'expected at least one frame in the window');
  let best = list[0];
  for (const x of list) if (max ? val(x) > val(best) : val(x) < val(best)) best = x;
  return best;
};
const maxJointStep = (s: Sample[]): number => {
  let worst = 0;
  for (let i = 1; i < s.length; i++) {
    const a = s[i - 1].joints, b = s[i].joints;
    for (let k = 0; k < a.length; k++) worst = Math.max(worst, Math.abs(a[k] - b[k]));
  }
  return worst;
};

test('attack rotation: slash and cross slash lead the five-shape cycle and each shape has its own timing', () => {
  assert.equal(SWING_SHAPES, 5);
  assert.equal(SWING_CLIPS.length, 5);
  const cycle = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(swingVariant);
  assert.deepEqual(cycle, [SLASH, CROSS, 0, 1, 2, SLASH, CROSS, 0, 1, 2], 'rotation uses slash, cross slash and the three classic cuts');
  assert.equal(swingVariant(-1), 2, 'negative chain counts wrap safely');
  assert.ok(cycle.slice(0, 2).includes(SLASH) && cycle.slice(0, 2).includes(CROSS), 'the two new swings appear in the first attacks');
  assert.equal(swingClip(SLASH).phases, SLASH_PHASES);
  assert.equal(swingClip(CROSS).phases, CROSS_PHASES);
  for (let v = 0; v < SWING_SHAPES; v++) {
    const c = swingClip(v);
    const ph = c.phases;
    assert.ok(ph.windupEnd > 0 && ph.windupEnd <= ph.activeStart, `shape ${v}: windup ends before the active window`);
    assert.ok(ph.activeStart < ph.contact && ph.contact < ph.activeEnd, `shape ${v}: contact sits inside the active window`);
    assert.ok(ph.activeEnd <= ph.chain && ph.chain < ph.end, `shape ${v}: chain point is at or after the active window`);
    assert.equal(ph.end, 1);
    const ct = contactTime(c.dur, ph);
    assert.ok(ct >= 0.12 && ct <= 0.25, `shape ${v}: hit lands ${ct.toFixed(3)} s after the press (a real swing, not on the press frame)`);
    assert.ok(inActiveLocal(ph.contact, ph), `shape ${v}: contact is an active frame`);
    assert.ok(!inActiveLocal(ph.activeStart - 0.01, ph) && !inActiveLocal(ph.activeEnd + 0.01, ph), `shape ${v}: windup and recovery are not active`);
  }
  const durs = SWING_CLIPS.map((c) => c.dur);
  const contacts = SWING_CLIPS.map((c) => contactTime(c.dur, c.phases));
  assert.ok(new Set(durs).size >= 4, `clip lengths vary between shapes (${durs.join(', ')})`);
  assert.ok(new Set(contacts.map((t) => t.toFixed(3))).size >= 3, `contact times vary between shapes (${contacts.map((t) => t.toFixed(3)).join(', ')})`);
  assert.ok(Math.abs(contactTime(swingClip(SLASH).dur, SLASH_PHASES) - 0.232) < 0.02, 'slash hit about 0.23 s after the press');
  assert.ok(Math.abs(contactTime(swingClip(CROSS).dur, CROSS_PHASES) - 0.197) < 0.02, 'cross slash first hit about 0.20 s after the press');

  // Wiring: the game picks the clip from the shape, advances with that clip's length and reads the same phase table
  // for the contact frame, chain point, dodge cancel and blade trail.
  const gm = src('../src/core/game.ts');
  assert.ok(/this\.attackVariant = swingVariant\(this\.comboCount\+\+\)\;[\s\S]{0,260}const clip = swingClip\(this\.attackVariant\); this\.attackPhases = clip\.phases; this\.attackDur = clip\.dur;/.test(gm), 'basic swing takes its clip and phases from the shape');
  assert.ok(/const ph = this\.attackPhases;[\s\S]{0,220}this\.attackAnim \+= adt \/ this\.attackDur;/.test(gm), 'attack clock advances with the shape clip length');
  assert.ok(/this\.attackKind === 'basic' && prev < ph\.contact && this\.attackAnim >= ph\.contact\) this\.resolveBasicStrike\(\);/.test(gm), 'damage lands on the contact frame of the shape, never before');
  assert.ok(/this\.attackAnim >= this\.attackPhases\.chain/.test(gm), 'chain point read from the shape phase table');
  assert.ok(/inActive\(this\.attackAnim, this\.attackPhases\)\) return false/.test(gm), 'dodge cancel uses the shape active window');
  assert.ok(/inActive\(this\.attackAnim, this\.attackPhases\)/.test(gm.slice(gm.indexOf('updateBladeTrail'))), 'blade trail follows the shape active window');
  // Click / tap target lock: the lock loop still swings through basicAttack, which starts a chained shape.
  const lockUpdate = gm.slice(gm.indexOf('if (!frozen && this.lockTarget)'), gm.indexOf('if (!frozen && this.lockTarget)') + 1400);
  assert.ok(/stepLockChase\(/.test(lockUpdate) && /this\.basicAttack\(\)/.test(lockUpdate), 'locked target keeps calling basicAttack until it dies');
  // No early strike path: resolveBasicStrike is defined once and called only from the contact crossing in the update loop.
  assert.equal((gm.match(/this\.resolveBasicStrike\(\)/g) ?? []).length, 1, 'one contact call to resolveBasicStrike');
  assert.ok(/private resolveBasicStrike\(\): void/.test(gm), 'resolveBasicStrike is defined once');
});

function inActiveLocal(p: number, ph: { activeStart: number; activeEnd: number }): boolean {
  return p >= ph.activeStart && p < ph.activeEnd;
}

test('slash: one fast diagonal sweep from high right down across the body to the lower left, hit at contact', () => {
  const s = track(SLASH);
  const ph = SLASH_PHASES;
  const contact = firstAtOrAfter(s, ph.contact);
  const windup = extreme(s, (x) => x.p < ph.contact, (x) => x.tip.y, true);
  const follow = extreme(s, (x) => x.p >= ph.contact && x.p <= ph.activeEnd, (x) => x.tip.x, false);
  // Wind-up: sword high on the hero's right side (+x is the hero's right; +z is forward).
  assert.ok(windup.tip.y > 2.6, `slash wind-up: blade tip high (${windup.tip.y.toFixed(2)} m)`);
  assert.ok(windup.tip.x > 0.4, `slash wind-up: blade tip on the right side (x ${windup.tip.x.toFixed(2)} m)`);
  // Contact: blade in front of the hero body, near centre line, descended from the wind-up.
  assert.ok(contact.tip.z > 1.5, `slash contact: blade reaches forward (z ${contact.tip.z.toFixed(2)} m)`);
  assert.ok(Math.abs(contact.tip.x) < 0.3, `slash contact: blade at the centre line in front (x ${contact.tip.x.toFixed(2)} m)`);
  assert.ok(contact.tip.y < 1.9, `slash contact: blade has come down (y ${contact.tip.y.toFixed(2)} m)`);
  // Follow-through: blade continues across to the lower left side, still inside the active window.
  assert.ok(follow.tip.x < -0.15, `slash follow-through: blade crosses to the left side (x ${follow.tip.x.toFixed(2)} m)`);
  assert.ok(follow.tip.y < contact.tip.y + 0.05, `slash follow-through: blade ends low (y ${follow.tip.y.toFixed(2)} m)`);
  assert.ok(follow.tip.z > 1.2, `slash follow-through: sweep stays in front (z ${follow.tip.z.toFixed(2)} m)`);
  // One diagonal sweep: from high right to low left across the front.
  const dx = follow.tip.x - windup.tip.x, dy = follow.tip.y - windup.tip.y;
  assert.ok(dx < -0.5 && dy < -0.8, `slash sweeps diagonally down across the body (dx ${dx.toFixed(2)}, dy ${dy.toFixed(2)} m)`);
  assert.ok(windup.p < contact.p && contact.p <= follow.p, 'wind-up, contact and follow-through happen in that order');
  // The active window opens before the sweep and closes after the follow-through.
  assert.ok(windup.p >= ph.activeStart - 0.05, 'blade trail starts before the sweep');
});

test('cross slash: two quick sweeps in front that cross each other, first sweep hits at contact', () => {
  const s = track(CROSS);
  const ph = CROSS_PHASES;
  const contact = firstAtOrAfter(s, ph.contact);
  const windup = extreme(s, (x) => x.p < ph.contact, (x) => x.tip.x, false);
  const firstEnd = extreme(s, (x) => x.p >= ph.contact && x.p <= ph.contact + 0.17 && x.tip.y < 1.9 && x.tip.z > 1.0, (x) => x.tip.x, true);
  const chamber = extreme(s, (x) => x.p >= 0.5 && x.p <= 0.7, (x) => x.tip.y, true);
  const secondEnd = extreme(s, (x) => x.p > 0.65, (x) => x.tip.x, false);

  // Sweep 1: starts upper left, passes the front at contact, ends lower right.
  assert.ok(windup.tip.x < -0.25 && windup.tip.y > 2.0, `cross wind-up: blade high on the left side (${windup.tip.x.toFixed(2)}, ${windup.tip.y.toFixed(2)} m)`);
  assert.ok(contact.tip.z > 1.5, `cross contact: blade reaches forward (z ${contact.tip.z.toFixed(2)} m)`);
  assert.ok(Math.abs(contact.tip.x) < 0.25 && contact.tip.y < 1.9 && contact.tip.y > 1.2, `cross contact: blade crosses in front at torso height (${contact.tip.x.toFixed(2)}, ${contact.tip.y.toFixed(2)} m)`);
  assert.ok(firstEnd.tip.x > 0.5 && firstEnd.tip.y < 1.85 && firstEnd.tip.z > 1.0, `first sweep ends lower right (${firstEnd.tip.x.toFixed(2)}, ${firstEnd.tip.y.toFixed(2)}, ${firstEnd.tip.z.toFixed(2)} m)`);
  // Chamber up to the upper right between the sweeps.
  assert.ok(chamber.tip.x > 0.6 && chamber.tip.y > 2.6, `chamber: blade rises to the upper right (${chamber.tip.x.toFixed(2)}, ${chamber.tip.y.toFixed(2)} m)`);
  // Sweep 2: crosses the front and ends lower left, inside the active window so the trail draws both arcs.
  assert.ok(secondEnd.tip.x < -0.25 && secondEnd.tip.y < 1.7 && secondEnd.tip.z > 1.2, `second sweep ends lower left (${secondEnd.tip.x.toFixed(2)}, ${secondEnd.tip.y.toFixed(2)}, ${secondEnd.tip.z.toFixed(2)} m)`);
  assert.ok(secondEnd.p < ph.activeEnd, `second sweep finishes inside the active window (p ${secondEnd.p.toFixed(2)} < ${ph.activeEnd})`);
  assert.ok(chamber.p >= ph.activeStart && chamber.p < ph.activeEnd, 'chamber and second sweep sit inside the active window');
  assert.ok(windup.p < contact.p && contact.p < firstEnd.p && firstEnd.p < chamber.p && chamber.p < secondEnd.p, 'sweep 1, chamber, sweep 2 happen in that order');

  // The two diagonal sweeps cross in front of the hero: solve the 2D intersection of the sweep lines in the X/Y plane.
  const ax = windup.tip.x, ay = windup.tip.y, bx = firstEnd.tip.x, by = firstEnd.tip.y;
  const cx = chamber.tip.x, cy = chamber.tip.y, dx = secondEnd.tip.x, dy = secondEnd.tip.y;
  const rx = bx - ax, ry = by - ay, sx = dx - cx, sy = dy - cy;
  assert.ok(rx > 0.5 && ry < -0.3, `sweep 1 descends left to right (dx ${rx.toFixed(2)}, dy ${ry.toFixed(2)})`);
  assert.ok(sx < -0.5 && sy < -0.6, `sweep 2 descends right to left (dx ${sx.toFixed(2)}, dy ${sy.toFixed(2)})`);
  const den = rx * sy - ry * sx;
  assert.ok(Math.abs(den) > 1e-6, 'sweeps are not parallel');
  const t = ((cx - ax) * sy - (cy - ay) * sx) / den;
  const u = ((cx - ax) * ry - (cy - ay) * rx) / den;
  assert.ok(t > 0 && t < 1 && u > 0 && u < 1, `the two sweeps cross each other (t ${t.toFixed(2)}, u ${u.toFixed(2)})`);
  const ix = ax + rx * t, iy = ay + ry * t;
  const iz1 = windup.tip.z + (firstEnd.tip.z - windup.tip.z) * t;
  const iz2 = chamber.tip.z + (secondEnd.tip.z - chamber.tip.z) * u;
  assert.ok(Math.abs(ix) < 0.5, `crossing point is on the centre line in front (x ${ix.toFixed(2)} m)`);
  assert.ok(iy > 1.2 && iy < 2.4, `crossing point is at chest height (y ${iy.toFixed(2)} m)`);
  assert.ok(iz1 > 0.8 && iz2 > 0.8, `crossing point is in front of the hero (z ${iz1.toFixed(2)} / ${iz2.toFixed(2)} m)`);
});

test('lunge: short forward lunge at contact, small step back to the start pose, feet stay on the floor', () => {
  for (const variant of [SLASH, CROSS]) {
    const s = track(variant);
    const ph = swingClip(variant).phases;
    const contact = firstAtOrAfter(s, ph.contact);
    const maxLunge = extreme(s, () => true, (x) => x.bodyZ, true);
    assert.ok(maxLunge.bodyZ >= 0.12 && maxLunge.bodyZ <= 0.30, `shape ${variant}: forward lunge is small and human (${maxLunge.bodyZ.toFixed(2)} m)`);
    assert.ok(contact.bodyZ >= 0.12, `shape ${variant}: hero has lunged forward at contact (${contact.bodyZ.toFixed(2)} m)`);
    // Forward step: at contact the front (left) foot is planted well ahead of the back (right) foot.
    assert.ok(contact.footL.z - contact.footR.z > 0.35, `shape ${variant}: front foot is stepped forward at contact (${(contact.footL.z - contact.footR.z).toFixed(2)} m ahead)`);
    // Recovery: the front foot lifts and steps back to its start spot, the body returns to the start pose.
    const back = s.filter((x) => x.p >= 0.8);
    const lift = Math.max(...back.map((x) => x.leftSoleMin));
    assert.ok(lift > 0.015 && lift < 0.13, `shape ${variant}: front foot lifts for a small step back (${lift.toFixed(3)} m)`);
    const floor = Math.min(...s.map((x) => x.soleMin));
    assert.ok(floor > -0.006, `shape ${variant}: soles never sink through the floor (lowest ${floor.toFixed(4)} m)`);

    // Run the clip and then idle: body and lead foot come back to the start pose.
    const rig = mk();
    for (let i = 0; i < 90; i++) rig.update(DT, i * DT, IDLE);
    rig.root.updateMatrixWorld(true);
    const startFoot = footPoint(rig, 'L', 0).clone();
    const clip = swingClip(variant);
    const steps = Math.round(clip.dur / DT);
    let t = 2;
    for (let i = 1; i <= steps; i++, t += DT) rig.update(DT, t, { state: 'attack', move: 0, attack: i / steps, cast: -1, variant });
    for (let i = 0; i < 30; i++, t += DT) rig.update(DT, t, IDLE);
    rig.root.updateMatrixWorld(true);
    const endFoot = footPoint(rig, 'L', 0);
    assert.ok(Math.abs(rig.body.position.z) < 0.005, `shape ${variant}: body is back on the start pose (z ${rig.body.position.z.toFixed(4)} m)`);
    assert.ok(endFoot.distanceTo(startFoot) < 0.01, `shape ${variant}: lead foot is back on its start spot (${endFoot.distanceTo(startFoot).toFixed(4)} m off)`);
  }
});

test('smooth curves and no snapping: every shape and a chained rotation stay smooth at 60 fps', () => {
  // Single shapes: each frame moves the tracked joints by less than the attack bound used by the animation pass.
  for (let v = 0; v < SWING_SHAPES; v++) {
    const s = track(v);
    const worst = maxJointStep(s);
    assert.ok(worst < 0.35, `shape ${v}: biggest single-frame joint step ${worst.toFixed(3)} m`);
  }
  // Start and end pose: every shape starts and ends exactly on the idle pose (zero time step).
  const base = mk(); base.update(0, 0, IDLE); base.root.updateMatrixWorld(true);
  const basePts = readSample(base, 0).joints;
  for (let v = 0; v < SWING_SHAPES; v++) {
    for (const p of [0, 1]) {
      const r = mk(); r.update(0, 0, IDLE);
      r.update(0, 0, { state: 'attack', move: 0, attack: p, cast: -1, variant: v });
      const pts = readSample(r, p).joints;
      let d = 0; for (let k = 0; k < pts.length; k++) d = Math.max(d, Math.abs(pts[k] - basePts[k]));
      assert.ok(d < 1e-3, `shape ${v} at p=${p}: pose differs from idle by ${d.toFixed(5)} m`);
    }
  }
  // Chained rotation: swing through the rotation twice with each shape's own clip length; no pop at the hand-over.
  const rig = mk();
  for (let i = 0; i < 60; i++) rig.update(DT, i * DT, IDLE);
  let t = 1, prev = readSample(rig, 0), worst = 0;
  for (let chain = 0; chain < SWING_SHAPES * 2; chain++) {
    const variant = swingVariant(chain);
    const clip = swingClip(variant);
    const steps = Math.round(clip.dur / DT);
    for (let i = 1; i <= steps; i++) {
      t += DT;
      rig.update(DT, t, { state: 'attack', move: 0, attack: i / steps, cast: -1, variant });
      const cur = readSample(rig, i / steps);
      for (let k = 0; k < cur.joints.length; k++) worst = Math.max(worst, Math.abs(cur.joints[k] - prev.joints[k]));
      prev = cur;
    }
  }
  assert.ok(worst < 0.4, `chained rotation: biggest single-frame joint step ${worst.toFixed(3)} m`);
});

test('cost: table-driven on the existing skeleton, no per-frame allocations, no extra draw calls or textures', () => {
  const anim = src('../shared/anim.ts');
  const rig = src('../src/entities/rig.ts');
  const gm = src('../src/core/game.ts');
  // Five shapes live in one module-level table; swingClip returns a table entry (no object build per frame).
  assert.ok(/export const SWING_CLIPS: readonly SwingClip\[\] = \[[\s\S]*?\n\];/.test(anim), 'swing clips are a module constant table');
  assert.ok(!/new\s/.test(anim), 'shared/anim.ts allocates nothing');
  assert.ok(!/new\s+THREE\./.test(anim), 'no new meshes, materials or textures in the timing module');
  // New rig tables are module constants and the attack branch only calls the existing key() sampler on them.
  for (const name of ['SL_T', 'SL_BL_RX', 'SL_BL_RZ', 'SL_BL_FX', 'SL_YAW', 'SL_BZ', 'CR_T', 'CR_BL_RX', 'CR_BL_RZ', 'CR_BL_FX', 'CR_YAW', 'CR_BZ']) {
    const re = new RegExp(`^const ${name} = \\[`, 'm');
    assert.ok(re.test(rig.slice(0, rig.indexOf('export class HeroRig'))), `${name} is a module-level constant table`);
  }
  const branch = rig.slice(rig.indexOf('if (variant === 3) {'), rig.indexOf('} else if (!this.ranged) {'));
  assert.ok(branch.length > 300, 'new swing branch found');
  assert.ok(/key\(SL_T, SL_BL_RX, pa\)/.test(branch) && /key\(CR_T, CR_BL_FX, pa\)/.test(branch), 'new shapes sample their key tables with the existing key() helper');
  assert.ok(!/new\s|=>|\.map\(|\.filter\(|\[\]/.test(branch), 'new swing branch allocates nothing');
  // No new draw calls or textures: the strike still fires the one existing pooled slash arc, and the new code adds no
  // effect, material or texture calls.
  const strike = gm.slice(gm.indexOf('private resolveBasicStrike'), gm.indexOf('private hitWithBasic'));
  assert.equal((strike.match(/this\.effects\.slash\(/g) ?? []).length, 1, 'basic strike keeps the single existing slash VFX call');
  const startSwing = gm.slice(gm.indexOf('private startBasicSwing'), gm.indexOf('private resolveBasicStrike'));
  assert.ok(!/effects\.|new\s+THREE\.|texture/i.test(startSwing), 'starting a swing adds no effects, meshes or textures');
  // Only scalar fields are added to the game: the phase table reference and the clip length.
  assert.ok(/private attackPhases: ClipPhases = ATTACK_PHASES;/.test(gm) && /private attackDur = ATTACK_DUR;/.test(gm), 'game stores only two scalars / table refs for swing timing');
});
