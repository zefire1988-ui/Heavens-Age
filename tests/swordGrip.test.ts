// Regression test for the greatsword hold on the starter Adventurer look (lineId null, 'adventurer', and Mercenary):
// the hero's right fist wraps the grip, the handle axis lines up with the fingers, the grip stays inside the right hand
// for every animation clip, the guard sits above the fist and the pommel below it, and the Adventurer stays on the
// melee blade rest pose even when a save stores the line id as 'adventurer'.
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
import { HeroRig, handFrameFor, weaponMount, HAND_FRAME, type RigAnim } from '../src/entities/rig';
import { HERO_SWORD } from '../src/entities/heroSword';

const DT = 1 / 60;
type Driver = { name: string; frames: number; anim: (i: number, t: number) => RigAnim };

function clips(): Driver[] {
  const oneShot = (name: string, field: 'attack' | 'cast' | 'hit' | 'dodge' | 'jump', variant = 0): Driver => ({
    name, frames: 61,
    anim: (i) => {
      const p = i / 60;
      const a: RigAnim = { state: field === 'hit' || field === 'dodge' || field === 'jump' ? 'idle' : field, move: 0, attack: -1, cast: -1 };
      a[field] = p;
      if (field === 'attack') a.variant = variant;
      return a;
    }
  });
  return [
    { name: 'idle', frames: 120, anim: (_i, t) => ({ state: 'idle', move: 0, attack: -1, cast: -1, speed: 0 }) },
    { name: 'walk', frames: 120, anim: () => ({ state: 'walk', move: 1, attack: -1, cast: -1, speed: 1.5 }) },
    { name: 'run', frames: 120, anim: () => ({ state: 'run', move: 1, attack: -1, cast: -1, speed: 8.6 }) },
    oneShot('attack', 'attack'),
    oneShot('attack-slash', 'attack', 3),
    oneShot('attack-cross', 'attack', 4),
    oneShot('cast', 'cast'),
    oneShot('hit', 'hit'),
    oneShot('dodge', 'dodge'),
    oneShot('jump', 'jump')
  ];
}

function handBox(rig: HeroRig): THREE.Box3 {
  const b = new THREE.Box3();
  rig.foreR.traverse((o: any) => { if (o.isMesh && o.material === rig.mats.hand) b.union(new THREE.Box3().setFromObject(o)); });
  return b;
}

test('greatsword grip sits inside the right hand for every animation clip (Adventurer and Mercenary)', () => {
  for (const line of [null, 'adventurer', 'mercenary'] as (string | null)[]) {
    const rig = new HeroRig(line, 0, null, { detail: 'high' });
    const tag = line ?? 'null';
    assert.equal(rig.weaponKind, 'vow', `${tag}: starter/Mercenary weapon is the greatsword`);
    assert.equal((rig as any).ranged, false, `${tag}: greatsword hero is melee, not ranged`);
    assert.deepEqual(rig.rest, { ax: 0.19, az: 0.14, fx: -0.3 }, `${tag}: rest pose is the blade/hilt rest pose`);
    assert.equal(rig.weapon.parent, rig.sockets.handR, `${tag}: weapon sits in the right hand socket`);

    const hf = handFrameFor('vow', 'R');
    const gripY = weaponMount('vow').gripY;
    const gripLocal = new THREE.Vector3(0, gripY, 0);
    const guardLocal = new THREE.Vector3(0, HERO_SWORD.guardCenterY, 0);   // guard shoulder centre
    const pommelLocal = new THREE.Vector3(0, HERO_SWORD.pommelY, 0);       // pommel gem centre
    const up = new THREE.Vector3(0, 1, 0);

    for (const c of clips()) {
      let t = 0;
      const step = Math.max(1, Math.floor(c.frames / 24));
      for (let i = 0; i <= c.frames; i++) {
        rig.update(DT, t, c.anim(i, t));
        t += DT;
        rig.root.updateMatrixWorld(true);
        const gripW = gripLocal.clone().applyMatrix4(rig.weapon.matrixWorld);
        const poleW = hf.pole.clone().applyMatrix4(rig.foreR.matrixWorld);
        const axisHandW = hf.A.clone().transformDirection(rig.foreR.matrixWorld);
        const axisWeaponW = up.clone().transformDirection(rig.weapon.matrixWorld);
        // 1. The weapon's grip point (local y = gripY, inside the leather wrap) is exactly on the fist grip pole.
        const d = gripW.distanceTo(poleW);
        assert.ok(d < 1e-4, `${tag} ${c.name} frame ${i}: grip point on the fist pole (${(d * 1000).toFixed(3)} mm)`);
        // 2. The handle axis (weapon +Y) runs along the fingers' grip axis, so the fist wraps the handle.
        assert.ok(axisWeaponW.dot(axisHandW) > 0.9995, `${tag} ${c.name} frame ${i}: handle axis follows the fist axis (dot ${axisWeaponW.dot(axisHandW).toFixed(4)})`);
        // 3. The grip point is inside the right hand mesh bounds for the whole clip.
        const hb = handBox(rig);
        assert.ok(hb.containsPoint(gripW), `${tag} ${c.name} frame ${i}: grip point inside the right fist mesh`);
        // 4. The crossguard sits above the fist along the handle and the pommel below it, touching the grip.
        const gd = guardLocal.clone().applyMatrix4(rig.weapon.matrixWorld).sub(gripW).dot(axisWeaponW);
        const pd = pommelLocal.clone().applyMatrix4(rig.weapon.matrixWorld).sub(gripW).dot(axisWeaponW);
        assert.ok(gd > 0.14 && gd < 0.24, `${tag} ${c.name} frame ${i}: crossguard above the fist (${gd.toFixed(3)} m)`);
        assert.ok(pd < -0.09 && pd > -0.16, `${tag} ${c.name} frame ${i}: pommel below the fist (${pd.toFixed(3)} m)`);
      }
      // Check a few frames inside the clip, not only the start/end.
      void step;
    }

    // 5. The pommel is a low, slim cap on the grip bottom: no heavy ball, and it fits just over the grip width.
    let low = 9, maxR = 0;
    rig.weapon.traverse((o: any) => {
      if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return;
      const p = o.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i); if (y > 0.13 || y < 0.0) continue;
        low = Math.min(low, y); maxR = Math.max(maxR, Math.hypot(p.getX(i), p.getZ(i)));
      }
    });
    assert.ok(low >= 0.04, `${tag}: pommel does not hang below the grip bottom (lowest hilt point y ${low.toFixed(3)})`);
    assert.ok(maxR <= 0.043, `${tag}: pommel fits the grip width (max radius ${maxR.toFixed(3)} m, grip 0.033)`);

    // 6. The thumb wraps the other way round the grip and meets the index finger on the front (-Z) side of the fist:
    // the thumb nail sits at the front of the handle (negative z, low y), while the four finger nails sit on the
    // +Y/front arc of the finger wrap; no nail lies on the back of the hand or up on the knuckle side.
    let hand: any = null;
    rig.root.traverse((o: any) => { if (o.isMesh && o.material === rig.mats.hand && o.parent === rig.foreR) hand = o; });
    assert.ok(hand, `${tag}: right hand mesh`);
    const hg = hand.geometry.clone();
    hg.applyMatrix4(new THREE.Matrix4().makeBasis(hf.ex, hf.ey, hf.ez).setPosition(hf.O).invert());
    const hp = hg.attributes.position, hu = hg.attributes.uv;
    let thumbNail = 0, thumbNZ = 0, thumbNY = 0, backNail = 0, highNail = 0;
    const fingers = { index: 0, middle: 0, ring: 0, little: 0 };
    for (let i = 0; i < hp.count; i++) {
      if (!(hu.getX(i) >= 0.5 && hu.getY(i) <= 0.5)) continue;   // nail tile
      const x = hp.getX(i), y = hp.getY(i), z = hp.getZ(i);
      const r = Math.hypot(y - 0.056, z + 0.055);
      if (z > -0.02) backNail++;
      if (y > 0.105) highNail++;
      if (y < 0.066 && z < -0.075) { thumbNail++; thumbNZ += z; thumbNY += y; }
      else if (y > 0.075 && z < -0.05 && r > 0.040 && r < 0.065) {
        if (x > 0.022) fingers.index++; else if (x > 0.004) fingers.middle++; else if (x > -0.020) fingers.ring++; else fingers.little++;
      }
    }
    hg.dispose();
    assert.ok(thumbNail > 5, `${tag}: thumb nail missing at the front of the handle (${thumbNail} verts)`);
    assert.equal(backNail, 0, `${tag}: a nail lies on the back of the hand (${backNail} verts)`);
    assert.equal(highNail, 0, `${tag}: thumb nail sits up on the knuckles instead of wrapping the grip (${highNail} verts)`);
    assert.ok(thumbNZ / thumbNail < -0.10, `${tag}: thumb nail does not face out at the front of the grip (z ${(thumbNZ / thumbNail).toFixed(3)})`);
    assert.ok(thumbNY / thumbNail > 0.035 && thumbNY / thumbNail < 0.066, `${tag}: thumb tip is not across the front of the handle (y ${(thumbNY / thumbNail).toFixed(3)})`);
    for (const [k, c] of Object.entries(fingers)) {
      assert.ok(c > 5, `${tag}: ${k} finger does not wrap round the outside of the grip (${c} nail verts)`);
    }
  }
});

test('sword hand closes a ring round the grip: thumb opposes the fingers on the front, no digit behind the hand plane', () => {
  for (const line of [null, 'adventurer', 'mercenary'] as (string | null)[]) {
    const rig = new HeroRig(line, 0, null, { detail: 'high' });
    const tag = line ?? 'null';
    rig.update(1 / 60, 0.8, { state: 'idle', move: 0, attack: -1, cast: -1 });
    rig.root.updateMatrixWorld(true);
    const hf = handFrameFor('vow', 'R');
    const invM = new THREE.Matrix4().makeBasis(hf.ex, hf.ey, hf.ez).setPosition(hf.O).invert();
    let hand: any = null;
    rig.root.traverse((o: any) => { if (o.isMesh && o.material === rig.mats.hand && o.parent === rig.foreR) hand = o; });
    assert.ok(hand, `${tag}: right hand mesh`);
    const hg = hand.geometry.clone();
    hg.applyMatrix4(invM);
    const hp = hg.attributes.position, hu = hg.attributes.uv;
    // Physical hand-local coords (hand scale baked into the mesh): grip pole at (y 0.056, z -0.055), leather grip
    // radius about 0.0335 with binding rings. The fingers wrap from the knuckles (+Y) round to the front (-Z); the
    // thumb leaves the thenar on the thumb side, goes round the wrist side (-Y) and meets the index finger on the
    // front (-Z), so the thumb opposes the fingers and the hand closes a ring round the handle.
    // 1. Every 15-degree slice round the grip axis holds hand geometry in the wrap band (grip surface to 0.10 m
    //    out), so the hand reads as a closed ring around the handle from every side: no open gap on the wrist side
    //    or the front.
    const bins = new Array(24).fill(0);
    let digitMaxZ = -Infinity, digitMinR = Infinity, digitMaxR = 0, digitN = 0;
    for (let i = 0; i < hp.count; i++) {
      const x = hp.getX(i), y = hp.getY(i), z = hp.getZ(i);
      const r = Math.hypot(y - 0.056, z + 0.055);
      const phi = Math.atan2(y - 0.056, z + 0.055);
      const b = ((Math.round(phi / (Math.PI / 12)) % 24) + 24) % 24;
      if (r >= 0.022 && r <= 0.10) bins[b]++;
      const fingerTile = hu.getX(i) < 0.5 && hu.getY(i) >= 0.5;
      const nailTile = hu.getX(i) >= 0.5 && hu.getY(i) <= 0.5;
      if ((fingerTile || nailTile) && y > -0.01) {
        digitN++;
        digitMaxZ = Math.max(digitMaxZ, z);
        digitMinR = Math.min(digitMinR, r);
        digitMaxR = Math.max(digitMaxR, r);
      }
    }
    hg.dispose();
    assert.ok(digitN > 1000, `${tag}: digit vertices found (${digitN})`);
    for (let b = 0; b < 24; b++) {
      assert.ok(bins[b] > 20, `${tag}: open gap in the grip ring at ${b * 15 > 180 ? b * 15 - 360 : b * 15} degrees (${bins[b]} vertices in the wrap band)`);
    }
    // 2. Every finger and thumb vertex sits in the wrap band outside the leather grip (0.029 m) and within the
    //    outer wrap range (0.085 m from the grip axis), so no part of a digit floats off the handle.
    assert.ok(digitMinR > 0.029, `${tag}: a digit sinks into the sword handle (closest digit vertex ${digitMinR.toFixed(4)} m from the hilt axis)`);
    assert.ok(digitMaxR < 0.085, `${tag}: a digit floats off the handle (farthest digit vertex ${digitMaxR.toFixed(4)} m from the hilt axis)`);
    // 3. No digit point lies on the far side of the hand from the grip: the back of the hand is +Z, the grip sits
    //    at -Z from the palm, so every finger and thumb vertex stays on the palm/front side (z <= 0.012 m; the
    //    knuckle roots reach 0.009 m, the thumb never crosses behind the hand).
    assert.ok(digitMaxZ < 0.012, `${tag}: a finger or the thumb curls behind the back of the hand (z ${digitMaxZ.toFixed(4)} m)`);
    // 4. The thumb tip (its nail) rests on the front of the index finger: forward of the grip axis (-Z), below the
    //    index fingertip wrap (+Y) and just outside the finger wrap radius; its direction from the grip axis
    //    opposes the knuckles, so thumb and fingers close the ring from opposite sides.
    let tn = 0, tSumY = 0, tSumZ = 0, tSumR = 0;
    for (let i = 0; i < hp.count; i++) {
      if (!(hu.getX(i) >= 0.5 && hu.getY(i) <= 0.5)) continue;
      const y = hp.getY(i), z = hp.getZ(i);
      if (y < 0.066 && z < -0.075) { tn++; tSumY += y; tSumZ += z; tSumR += Math.hypot(y - 0.056, z + 0.055); }
    }
    assert.ok(tn > 5, `${tag}: thumb nail missing`);
    const tipY = tSumY / tn, tipZ = tSumZ / tn, tipR = tSumR / tn;
    assert.ok(tipZ < -0.10, `${tag}: thumb tip is not at the front of the grip (z ${tipZ.toFixed(3)} m)`);
    assert.ok(tipY > 0.035 && tipY < 0.070, `${tag}: thumb tip is not across the middle of the handle (y ${tipY.toFixed(3)} m)`);
    assert.ok(tipR > 0.050 && tipR < 0.075, `${tag}: thumb tip is not resting on the index finger wrap (radius ${tipR.toFixed(4)} m; finger wrap 0.0448)`);
    const tipDir = new THREE.Vector2(tipY - 0.056, tipZ + 0.055).normalize();
    const knuckleDir = new THREE.Vector2(0.0941 - 0.056, 0.0022 + 0.055).normalize();
    assert.ok(tipDir.dot(knuckleDir) < -0.5, `${tag}: thumb does not oppose the fingers round the grip (dot ${tipDir.dot(knuckleDir).toFixed(3)})`);
    rig.dispose();
  }
});

test('greatsword blade rises from the guard, measures 1.3-1.5 m and the hand stays outside the grip', () => {
  for (const line of [null, 'adventurer', 'mercenary'] as (string | null)[]) {
    const rig = new HeroRig(line, 0, null, { detail: 'high' });
    const tag = line ?? 'null';
    rig.update(1 / 60, 0.8, { state: 'idle', move: 0, attack: -1, cast: -1 });
    rig.root.updateMatrixWorld(true);
    const invW = rig.weapon.matrixWorld.clone().invert();
    const v = new THREE.Vector3();
    // 1. Whole sword bounds in weapon-local space (all five primitives: steel, edge, gold, grip, gem).
    let minY = Infinity, maxY = -Infinity, aboveGuard = 0, wideLow = 0;
    rig.weapon.traverse((o: any) => {
      if (!o.isMesh || !o.geometry.attributes.position) return;
      const p = o.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).applyMatrix4(invW);
        minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y);
        if (v.y > HERO_SWORD.guardTopY) aboveGuard++;
        // Anything between the grip/collar radius and the wing reach that dips into the fist band would cut the hand.
        // The wings sweep down beside the guard, but they stay far outside the hand radius (well past 13 cm).
        const rad = Math.hypot(v.x, v.z);
        if (v.y < HERO_SWORD.guardBottomY - 0.01 && rad > 0.075 && rad < 0.13) wideLow++;
      }
    });
    assert.ok(minY >= 0.035 && minY <= 0.06, `${tag}: pommel bottom ${minY.toFixed(3)} m (target 0.04..0.06)`);
    assert.ok(maxY - minY >= 1.30 && maxY - minY <= 1.50, `${tag}: greatsword length ${(maxY - minY).toFixed(3)} m must read as a greatsword (1.3-1.5 m)`);
    assert.ok(Math.abs(maxY - HERO_SWORD.tipY) < 0.02, `${tag}: blade tip ${maxY.toFixed(3)} m does not match the sword spec ${HERO_SWORD.tipY}`);
    assert.ok(aboveGuard > 100, `${tag}: sword geometry rises along the blade above the guard (${aboveGuard} verts)`);
    assert.equal(wideLow, 0, `${tag}: guard, wings or blade dip into the hand band below the guard (${wideLow} verts)`);
    // 2. Hand sits outside the grip: the ribbed handle (radius about 0.029, hilt axis along weapon-local Y through
    // x = z = 0) does not pass through the palm or fingers, and the fist clears the guard shoulder above it.
    const hf = handFrameFor('vow', 'R');
    const invM = new THREE.Matrix4().makeBasis(hf.ex, hf.ey, hf.ez).setPosition(hf.O).invert();
    const poleL = hf.pole.clone().applyMatrix4(invM);
    let hand: any = null;
    rig.root.traverse((o: any) => { if (o.isMesh && o.material === rig.mats.hand && o.parent === rig.foreR) hand = o; });
    assert.ok(hand, `${tag}: right hand mesh`);
    const hp = hand.geometry.attributes.position;
    const gripY = weaponMount('vow').gripY;
    let handTop = -Infinity, minRad = Infinity, inSpan = 0;
    const q = new THREE.Vector3();
    for (let i = 0; i < hp.count; i++) {
      v.fromBufferAttribute(hp, i).applyMatrix4(hand.matrixWorld).applyMatrix4(invW);
      handTop = Math.max(handTop, v.y);
      q.fromBufferAttribute(hp, i).applyMatrix4(invM);
      const radial = Math.hypot(q.y - poleL.y, q.z - poleL.z);
      const along = q.x + gripY;                      // weapon-local y on the hilt axis
      if (along > 0.105 && along < 0.305) { inSpan++; minRad = Math.min(minRad, radial); }
    }
    assert.ok(inSpan > 500, `${tag}: hand vertices in the grip span (${inSpan})`);
    assert.ok(minRad > 0.029, `${tag}: hand sinks into the handle (closest hand vertex ${minRad.toFixed(4)} m from the hilt axis; ribbed grip radius 0.0288)`);
    assert.ok(handTop < HERO_SWORD.guardBottomY - 0.005, `${tag}: hand reaches the guard shoulder (hand top ${handTop.toFixed(3)}, guard bottom ${HERO_SWORD.guardBottomY})`);
    rig.dispose();
  }
});

test('no free-hanging thin finger on either hand: the sword fist is closed and the open left hand is half-curled', () => {
  for (const line of [null, 'adventurer', 'mercenary'] as (string | null)[]) {
    const rig = new HeroRig(line, 0, null, { detail: 'high' });
    rig.update(1 / 60, 0.8, { state: 'idle', move: 0, attack: -1, cast: -1 });
    rig.root.updateMatrixWorld(true);
    let hr: any = null, hl: any = null;
    rig.root.traverse((o: any) => { if (o.isMesh && o.material === rig.mats.hand) { if (o.parent === rig.foreR) hr = o; if (o.parent === rig.foreL) hl = o; } });
    assert.ok(hr && hl, `${line ?? 'null'}: both hand meshes`);
    const bounds = (mesh: any, hf: any): THREE.Box3 => {
      const g = mesh.geometry.clone();
      g.applyMatrix4(new THREE.Matrix4().makeBasis(hf.ex, hf.ey, hf.ez).setPosition(hf.O).invert());
      g.computeBoundingBox(); const b = g.boundingBox!.clone(); g.dispose(); return b;
    };
    // Right (sword) hand: all hand skin stays in the closed fist; the fingers wrap the grip and the thumb wraps the
    // other way round the handle to the front (hand-local y max about 0.11 at the 1.12 hand scale). A finger left
    // hanging below the fist would push y well past this limit.
    const br = bounds(hr, handFrameFor(rig.weaponKind, 'R'));
    assert.ok(br.max.y < 0.145, `${line ?? 'null'}: a finger hangs below the sword fist (hand-local y max ${br.max.y.toFixed(3)})`);
    // Left (open) hand: the fingers curl toward the palm (palm side is -Z; a flat straight hand only reaches z -0.03,
    // the relaxed half-curl reaches about -0.089) and the tips stop well above a straight dangling hand (a flat hand
    // reaches y 0.207, the half-curl about 0.159). A free-hanging straight thin finger would fail both limits.
    const bl = bounds(hl, HAND_FRAME.L);
    assert.ok(bl.min.z < -0.065, `${line ?? 'null'}: open left hand fingers do not curl toward the palm (${bl.min.z.toFixed(3)})`);
    assert.ok(bl.max.y < 0.17, `${line ?? 'null'}: open left hand finger tips dangle below the hand (${bl.max.y.toFixed(3)})`);
  }
});
