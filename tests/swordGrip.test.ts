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
import { HeroRig, handFrameFor, weaponMount, type RigAnim } from '../src/entities/rig';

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
    const pommelLocal = new THREE.Vector3(0, 0.055, 0);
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
        assert.ok(pd < -0.11 && pd > -0.17, `${tag} ${c.name} frame ${i}: pommel below the fist (${pd.toFixed(3)} m)`);
      }
      // Check a few frames inside the clip, not only the start/end.
      void step;
    }
  }
});
