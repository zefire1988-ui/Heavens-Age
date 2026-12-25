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

const DT = 1 / 60;
type Driver = { name: string; frames: number; anim: (i: number, t: number) => RigAnim };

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
    { name: 'idle', frames: 120, anim: (_i, t) => ({ state: 'idle', move: 0, attack: -1, cast: -1, speed: 0 }) },
    { name: 'walk', frames: 120, anim: () => ({ state: 'walk', move: 1, attack: -1, cast: -1, speed: 1.5 }) },
    { name: 'run', frames: 120, anim: () => ({ state: 'run', move: 1, attack: -1, cast: -1, speed: 8.6 }) },
    oneShot('attack', 'attack'),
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
    const guardLocal = new THREE.Vector3(0, 0.315, 0);
    const pommelLocal = new THREE.Vector3(0, 0.080, 0);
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
        assert.ok(gd > 0.09 && gd < 0.16, `${tag} ${c.name} frame ${i}: crossguard above the fist (${gd.toFixed(3)} m)`);
        assert.ok(pd < -0.09 && pd > -0.13, `${tag} ${c.name} frame ${i}: pommel below the fist (${pd.toFixed(3)} m)`);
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

    // 6. Thumb wrap: on the sword hand the thumb crosses the grip over the index and middle fingers on the outer
    // side of the handle (in hand-local coords, pole at y 0.056, z -0.034), not a peg along the handle.
    let hand: any = null;
    rig.root.traverse((o: any) => { if (o.isMesh && o.material === rig.mats.hand && o.parent === rig.foreR) hand = o; });
    assert.ok(hand, `${tag}: right hand mesh`);
    const hg = hand.geometry.clone();
    hg.applyMatrix4(new THREE.Matrix4().makeBasis(hf.ex, hf.ey, hf.ez).setPosition(hf.O).invert());
    const hp = hg.attributes.position;
    let wrap = 0;
    for (let i = 0; i < hp.count; i++) {
      const x = hp.getX(i) / 1.12, y = hp.getY(i) / 1.12, z = hp.getZ(i) / 1.12;
      const r = Math.hypot(y - 0.056, z + 0.034), phi = Math.atan2(y - 0.056, z + 0.034);
      if (x > -0.01 && x < 0.03 && r > 0.064 && r < 0.082 && phi > 0.8 && phi < 1.35) wrap++;
    }
    hg.dispose();
    assert.ok(wrap > 20, `${tag}: thumb does not wrap over the fingers across the grip (${wrap} wrap verts)`);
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
    // Right (sword) hand: all hand skin stays in the closed fist; the fingers wrap the grip and end before the
    // knuckle line (hand-local y max about 0.127 at the 1.12 hand scale). A finger left hanging below the fist would
    // push y well past this limit.
    const br = bounds(hr, handFrameFor(rig.weaponKind, 'R'));
    assert.ok(br.max.y < 0.135, `${line ?? 'null'}: a finger hangs below the sword fist (hand-local y max ${br.max.y.toFixed(3)})`);
    // Left (open) hand: the fingers curl toward the palm (palm side is -Z; a flat straight hand only reaches z -0.03,
    // the relaxed half-curl reaches about -0.089) and the tips stop well above a straight dangling hand (a flat hand
    // reaches y 0.207, the half-curl about 0.159). A free-hanging straight thin finger would fail both limits.
    const bl = bounds(hl, HAND_FRAME.L);
    assert.ok(bl.min.z < -0.065, `${line ?? 'null'}: open left hand fingers do not curl toward the palm (${bl.min.z.toFixed(3)})`);
    assert.ok(bl.max.y < 0.17, `${line ?? 'null'}: open left hand finger tips dangle below the hand (${bl.max.y.toFixed(3)})`);
  }
});
