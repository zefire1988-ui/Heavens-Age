// Hide Gear / Show Gear must hide and restore every held weapon: the class default weapon, the equipped
// collection sword, the twin off-hand blade and the shield. The toggle must survive a rig rebuild, a weapon
// or armor change while hidden, and a save / reload round trip.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Minimal canvas stub for the generated hero maps.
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
import { newSave, normalizeSave } from '../src/systems/save';

/** True when every ancestor up to (and including) the rig root is visible. */
function drawn(obj: THREE.Object3D, root: THREE.Object3D): boolean {
  for (let o: THREE.Object3D | null = obj; o; o = o.parent) {
    if (!o.visible) return false;
    if (o === root) break;
  }
  return true;
}

/** Visible renderable objects under a group (meshes and sprites whose whole ancestor chain is visible). */
function drawnUnder(group: THREE.Object3D, root: THREE.Object3D): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  group.traverse((o: any) => { if ((o.isMesh || o.isSprite) && drawn(o, root)) out.push(o); });
  return out;
}

const rig = (): HeroRig => new HeroRig('mercenary', 0, null, { detail: 'high' });

test('Hide Gear hides the default class weapon and Show Gear brings it back', () => {
  const r = rig();
  const before = r.weapon.children.map((c) => c.visible);
  assert.equal(drawnUnder(r.weapon, r.root).length > 0, true, 'default weapon is drawn at first');

  r.setGearVisible(false);
  assert.equal(r.weapon.visible, false, 'Hide Gear hides the held weapon group');
  assert.equal(drawnUnder(r.weapon, r.root).length, 0, 'no default weapon mesh is drawn while gear is hidden');

  r.setGearVisible(true);
  assert.equal(r.weapon.visible, true, 'Show Gear shows the held weapon group again');
  assert.deepEqual(r.weapon.children.map((c) => c.visible), before, 'default weapon parts come back unchanged');
  assert.equal(drawnUnder(r.weapon, r.root).length > 0, true, 'default weapon meshes are drawn again');
  r.dispose();
});

test('Hide Gear hides an equipped collection sword and Show Gear restores the same sword', () => {
  const r = rig();
  r.setEquippedSword('sw_crimson_tide');
  assert.ok(drawnUnder(r.weapon, r.root).length > 0, 'collection sword is drawn');
  const swordGroup = r.weapon.children.find((c) => c.name === 'collection_sword');
  assert.ok(swordGroup, 'collection sword group is mounted in the weapon socket');

  r.setGearVisible(false);
  assert.equal(r.weapon.visible, false, 'Hide Gear hides the weapon socket');
  assert.equal(drawnUnder(r.weapon, r.root).length, 0, 'no collection sword mesh is drawn while gear is hidden');

  r.setGearVisible(true);
  assert.equal(r.weapon.visible, true, 'Show Gear shows the weapon socket again');
  assert.equal(swordGroup!.visible, true, 'the same collection sword is drawn again');
  assert.equal(r.equippedSwordId, 'sw_crimson_tide', 'the equipped sword is unchanged');
  assert.ok(drawnUnder(r.weapon, r.root).length > 0, 'collection sword meshes are drawn again');
  r.dispose();
});

test('weapon changes and armor swaps while hidden never show a weapon; Show Gear draws the current weapon', () => {
  const r = rig();
  // Hide, then swap to a collection sword while hidden.
  r.setGearVisible(false);
  r.setEquippedSword('sw_crimson_tide');
  assert.equal(r.weapon.visible, false, 'equipping a sword while hidden keeps the weapon hidden');
  assert.equal(drawnUnder(r.weapon, r.root).length, 0, 'the new sword is not drawn while hidden');

  // Armor refresh while hidden (same calls as game.applyEquippedArmor) keeps the weapon hidden.
  r.setEquippedArmor(null);
  r.setGearSlots({ helm: true, chest: true, gauntlets: true, leggings: true, boots: true });
  assert.equal(r.weapon.visible, false, 'armor swap while hidden keeps the weapon hidden');
  assert.equal(drawnUnder(r.weapon, r.root).length, 0, 'still no weapon drawn while hidden');

  // Show Gear draws the collection sword that is equipped now.
  r.setGearVisible(true);
  assert.equal(r.weapon.visible, true, 'Show Gear shows the weapon socket');
  assert.ok(r.weapon.children.find((c) => c.name === 'collection_sword')?.visible, 'the collection sword is the drawn weapon');

  // Hide, then go back to the default weapon while hidden.
  r.setGearVisible(false);
  r.setEquippedSword(null);
  assert.equal(r.weapon.visible, false, 'unequipping the sword while hidden keeps the weapon hidden');
  assert.equal(drawnUnder(r.weapon, r.root).length, 0, 'the default weapon is not drawn while hidden');
  r.setGearVisible(true);
  assert.equal(r.weapon.visible, true, 'Show Gear shows the default weapon socket again');
  const collection = r.weapon.children.find((c) => c.name === 'collection_sword');
  assert.equal(collection, undefined, 'no collection sword is left behind');
  assert.equal(drawnUnder(r.weapon, r.root).length > 0, true, 'the default weapon is drawn again');
  r.dispose();
});

test('Hide Gear hides the twin off-hand blade and the shield too, and Show Gear restores them', () => {
  // BladeMaster (tier 1 mercenary) carries a second blade in the left fist.
  const twin = new HeroRig('mercenary', 1, null, { detail: 'high' });
  assert.ok(twin.offhand, 'tier 1 mercenary carries the off-hand blade');
  assert.ok(drawnUnder(twin.offhand!, twin.root).length > 0, 'off-hand blade is drawn');
  twin.setGearVisible(false);
  assert.equal(twin.weapon.visible, false, 'main blade hidden');
  assert.equal(twin.offhand!.visible, false, 'off-hand blade hidden');
  assert.equal(drawnUnder(twin.offhand!, twin.root).length, 0, 'no off-hand mesh is drawn while hidden');
  twin.setGearVisible(true);
  assert.equal(twin.weapon.visible, true, 'main blade shown again');
  assert.equal(twin.offhand!.visible, true, 'off-hand blade shown again');
  assert.ok(drawnUnder(twin.offhand!, twin.root).length > 0, 'off-hand meshes are drawn again');
  twin.dispose();

  // Shield option (mercenary / priest) fills the left fist.
  const armed = new HeroRig('mercenary', 0, null, { detail: 'high', shield: true });
  assert.ok(armed.shield, 'shield is mounted');
  assert.ok(drawnUnder(armed.shield!, armed.root).length > 0, 'shield is drawn');
  armed.setGearVisible(false);
  assert.ok(armed.shield!.visible === false, 'Hide Gear hides the shield');
  assert.equal(drawnUnder(armed.shield!, armed.root).length, 0, 'no shield mesh is drawn while hidden');
  armed.setGearVisible(true);
  assert.equal(armed.shield!.visible, true, 'Show Gear shows the shield again');
  assert.ok(drawnUnder(armed.shield!, armed.root).length > 0, 'shield meshes are drawn again');
  armed.dispose();
});

test('the Hide Gear choice survives a rig rebuild in the same way rebuildRig drives the rig', () => {
  // Mirrors game.rebuildRig(): a fresh rig, then sword, armor, slots and finally applyGearShown.
  const build = (hidden: boolean): HeroRig => {
    const r = rig();
    r.setEquippedSword('sw_crimson_tide');
    r.setEquippedArmor(null);
    r.setGearSlots({ helm: true, chest: true, gauntlets: true, leggings: true, boots: true });
    r.setGearVisible(!hidden);
    return r;
  };
  const hidden = build(true);
  assert.equal(hidden.weapon.visible, false, 'rebuilt rig with gear hidden hides the weapon');
  assert.equal(drawnUnder(hidden.weapon, hidden.root).length, 0, 'rebuilt hidden rig draws no weapon');
  assert.ok(hidden.armorMeshes.every((m) => !m.visible), 'rebuilt hidden rig draws no armor');
  hidden.dispose();

  const shown = build(false);
  assert.equal(shown.weapon.visible, true, 'rebuilt rig with gear shown draws the weapon');
  assert.ok(drawnUnder(shown.weapon, shown.root).length > 0, 'rebuilt shown rig draws the weapon meshes');
  assert.ok(shown.armorMeshes.every((m) => m.visible), 'rebuilt shown rig draws the armor');
  shown.dispose();
});

test('save / reload keeps the Hide Gear choice and the default is gear shown', () => {
  const save = newSave('ToggleKeeper');
  save.settings.showGear = false;
  const reloaded = normalizeSave(JSON.parse(JSON.stringify(save)))!;
  assert.equal(reloaded.settings.showGear, false, 'Hide Gear stays off after a reload');
  const def = newSave('ToggleDefault');
  assert.equal(def.settings.showGear, true, 'new heroes draw gear by default');
  const legacy = normalizeSave({ ...save, settings: {} as any })!;
  assert.equal(legacy.settings.showGear, true, 'old saves without the setting draw gear');
});

test('source: world and Hero sheet preview both push the gear-shown state and the weapon never overrides it', () => {
  const game = readFileSync('src/core/game.ts', 'utf8');
  assert.ok(game.includes('applyEquippedSword(): void {\n    if (!this.rig) return;\n    this.rig.setWeaponEquipped(this.equippedWeapon);\n    this.rig.setEquippedSword(this.equippedSwordId());\n    this.applyWeaponGlow();'),
    'applyEquippedSword pushes the weapon slot and the equipped sword to the rig');
  assert.ok(game.includes('this.rig.setGearVisible(this.gearShown());'),
    'applyGearShown pushes the toggle to the world rig');
  assert.ok(game.includes('this.applyGearShown();'), 'rebuildRig re-applies the toggle after a rebuild');
  const panels = readFileSync('src/ui/panels.ts', 'utf8');
  assert.ok(panels.includes('this.rig.setGearVisible(gearShown)'), 'Hero sheet preview applies the toggle');
  assert.ok(panels.includes("gearShown ? '1' : '0'"), 'Hero sheet preview key includes the toggle');
  assert.ok(/const swinging = [^\n]*rig\.gearVisible[^\n]*/.test(game), 'the blade trail follows the drawn weapon');
  const rigSrc = readFileSync('src/entities/rig.ts', 'utf8');
  assert.ok(rigSrc.includes('this.weapon.visible = on'), 'rig hides and shows the weapon group');
  assert.ok(rigSrc.includes('if (this.offhand) this.offhand.visible = on'), 'rig hides and shows the off-hand');
  assert.ok(rigSrc.includes('if (this.shield) this.shield.visible = on'), 'rig hides and shows the shield');
  assert.ok(rigSrc.includes('this.aura.visible = on && this.celestial'), 'rig hides and shows the celestial aura with the gear');
});

test('Hide Gear hides the celestial weapon aura and a glow refresh while hidden cannot show it again', () => {
  const r = rig();
  r.setWeaponGlow(10, true);
  assert.equal(r.aura.visible, true, 'the celestial aura is drawn with gear shown');

  r.setGearVisible(false);
  assert.equal(r.aura.visible, false, 'Hide Gear hides the celestial aura with the weapon');
  // game.applyWeaponGlow() runs on equip, stat refresh and rebuild: it must not bring the aura back.
  r.setWeaponGlow(10, true);
  assert.equal(r.aura.visible, false, 'a glow refresh while gear is hidden keeps the aura hidden');
  assert.equal(drawnUnder(r.weapon, r.root).length, 0, 'the weapon stays hidden');

  r.setGearVisible(true);
  assert.equal(r.aura.visible, true, 'Show Gear brings the celestial aura back');
  assert.equal(r.weapon.visible, true, 'Show Gear brings the weapon back');

  r.setWeaponGlow(0, false);
  assert.equal(r.aura.visible, false, 'without celestial gear the aura stays off');
  r.dispose();
});

test('setGearVisible re-asserts the weapon state even when the same value is applied twice', () => {
  const r = rig();
  r.setGearVisible(false);
  // Simulate a stale override on the weapon socket (any code path that draws the weapon by hand).
  r.weapon.visible = true;
  r.setGearVisible(false);
  assert.equal(r.weapon.visible, false, 'a repeated Hide Gear hides the weapon again');
  assert.equal(drawnUnder(r.weapon, r.root).length, 0, 'no weapon mesh is drawn');
  r.setGearVisible(true);
  r.setGearVisible(true);
  assert.equal(r.weapon.visible, true, 'a repeated Show Gear keeps the weapon drawn');
  assert.ok(drawnUnder(r.weapon, r.root).length > 0, 'weapon meshes stay drawn');
  r.dispose();
});
