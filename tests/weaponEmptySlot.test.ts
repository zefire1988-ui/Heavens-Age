// Flyff-style weapon draw over: the hand weapon is drawn only while the weapon slot holds an item. An empty
// weapon slot draws empty hands (no class default greatsword, no collection sword, no twin off-hand blade, no
// shield, no celestial aura). Equipping a weapon draws it again; Hide Gear still hides everything.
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
import { loadContent } from '../src/data';
import { newSave } from '../src/systems/save';
import { equipFromInventory, unequipToInventory } from '../src/systems/inventory';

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

test('an empty weapon slot draws empty hands: no default weapon, off-hand, shield or aura', () => {
  // BladeMaster rig carries the twin off-hand blade, and a celestial +10 glow drives the aura.
  const r = new HeroRig('mercenary', 1, null, { detail: 'high' });
  r.setWeaponGlow(10, true);
  assert.ok(drawnUnder(r.weapon, r.root).length > 0, 'weapon is drawn while the slot holds an item');
  assert.ok(drawnUnder(r.offhand!, r.root).length > 0, 'off-hand blade is drawn while the slot holds an item');
  assert.equal(r.aura.visible, true, 'celestial aura is drawn while the slot holds an item');

  r.setWeaponEquipped(false);
  assert.equal(r.weapon.visible, false, 'empty weapon slot hides the class default weapon socket');
  assert.equal(drawnUnder(r.weapon, r.root).length, 0, 'no default greatsword mesh is drawn');
  assert.equal(r.offhand!.visible, false, 'empty weapon slot hides the off-hand blade');
  assert.equal(drawnUnder(r.offhand!, r.root).length, 0, 'no off-hand mesh is drawn');
  assert.equal(r.aura.visible, false, 'empty weapon slot hides the celestial aura');
  r.dispose();

  // Shield option (mercenary / priest) fills the left fist.
  const s = new HeroRig('mercenary', 0, null, { detail: 'high', shield: true });
  assert.ok(s.shield && drawnUnder(s.shield, s.root).length > 0, 'shield is drawn while the slot holds an item');
  s.setWeaponEquipped(false);
  assert.equal(s.shield!.visible, false, 'empty weapon slot hides the shield');
  assert.equal(drawnUnder(s.shield!, s.root).length, 0, 'no shield mesh is drawn');
  s.dispose();
});

test('a glow refresh cannot draw the weapon or aura while the weapon slot is empty', () => {
  const r = rig();
  r.setWeaponEquipped(false);
  r.setWeaponGlow(10, true);
  assert.equal(r.weapon.visible, false, 'glow refresh keeps the empty hand empty');
  assert.equal(r.aura.visible, false, 'glow refresh keeps the celestial aura hidden');
  assert.equal(drawnUnder(r.weapon, r.root).length, 0, 'no weapon mesh is drawn');
  r.dispose();
});

test('an equipped regular weapon draws the class default weapon', async () => {
  const content = await loadContent();
  const save = newSave('EmptySlotTester');
  assert.ok(save.equipment.weapon, 'a new hero starts with the starter weapon equipped');

  // Unequip the starter weapon: the slot is empty, so the hand is empty.
  assert.equal(unequipToInventory(save, 'weapon').ok, true, 'starter weapon unequips');
  assert.equal(save.equipment.weapon, undefined, 'weapon slot is empty after unequip');
  const r = rig();
  r.setWeaponEquipped(!!save.equipment.weapon);
  assert.equal(r.weapon.visible, false, 'empty weapon slot draws no weapon');
  assert.equal(drawnUnder(r.weapon, r.root).length, 0, 'no weapon mesh is drawn');

  // Equip the regular weapon (Wayfarer's Blade, adv_sword): the class default weapon is drawn again.
  const uid = save.inventory.find((i) => i.baseId === 'adv_sword')!.uid;
  assert.equal(equipFromInventory(save, uid, content.items, 'weapon').ok, true, 'regular weapon equips into the weapon slot');
  r.setWeaponEquipped(!!save.equipment.weapon);
  r.setEquippedSword(null);
  assert.equal(r.equippedSwordId, null, 'a regular weapon uses the class default weapon, not a collection sword');
  assert.equal(r.weapon.visible, true, 'equipped regular weapon draws the weapon socket');
  assert.equal(drawnUnder(r.weapon, r.root).length > 0, true, 'class default weapon meshes are drawn');
  r.dispose();

  // Unequip again: the hand is empty.
  assert.equal(unequipToInventory(save, 'weapon').ok, true, 'regular weapon unequips');
  const r2 = rig();
  r2.setWeaponEquipped(!!save.equipment.weapon);
  assert.equal(r2.weapon.visible, false, 'unequipped weapon hides the hand weapon at once');
  assert.equal(drawnUnder(r2.weapon, r2.root).length, 0, 'no weapon mesh is drawn after unequip');
  r2.dispose();
});

test('an equipped sw_* collection sword is the drawn weapon', () => {
  const r = rig();
  r.setWeaponEquipped(true);
  r.setEquippedSword('sw_crimson_tide');
  assert.equal(r.weapon.visible, true, 'weapon socket is drawn');
  assert.ok(r.weapon.children.find((c) => c.name === 'collection_sword'), 'collection sword is mounted');
  assert.ok(drawnUnder(r.weapon, r.root).length > 0, 'collection sword meshes are drawn');

  // Empty the weapon slot: the collection sword and the socket are hidden.
  r.setWeaponEquipped(false);
  assert.equal(r.weapon.visible, false, 'empty slot hides the collection sword');
  assert.equal(drawnUnder(r.weapon, r.root).length, 0, 'no collection sword mesh is drawn');
  r.dispose();
});

test('Hide Gear still hides everything, and Show Gear with an empty slot stays empty', () => {
  const r = rig();
  r.setGearVisible(false);
  assert.equal(r.weapon.visible, false, 'Hide Gear hides the weapon with an item equipped');
  r.setGearVisible(true);
  assert.equal(r.weapon.visible, true, 'Show Gear draws the equipped weapon again');

  // Empty slot while gear is shown: no weapon.
  r.setWeaponEquipped(false);
  assert.equal(r.weapon.visible, false, 'empty slot hides the weapon while gear is shown');

  // Hiding and showing gear again must not bring the class default weapon back.
  r.setGearVisible(false);
  r.setGearVisible(true);
  assert.equal(r.weapon.visible, false, 'Show Gear with an empty slot keeps empty hands');
  assert.equal(drawnUnder(r.weapon, r.root).length, 0, 'no weapon mesh is drawn');

  // Equipping a weapon while gear is hidden stays hidden; Show Gear draws it.
  r.setGearVisible(false);
  r.setWeaponEquipped(true);
  assert.equal(r.weapon.visible, false, 'equipping while gear is hidden keeps the weapon hidden');
  r.setGearVisible(true);
  assert.equal(r.weapon.visible, true, 'Show Gear draws the newly equipped weapon');
  assert.ok(drawnUnder(r.weapon, r.root).length > 0, 'weapon meshes are drawn');
  r.dispose();
});

test('world and Hero sheet preview push the weapon slot state and refresh on it', () => {
  const game = readFileSync('src/core/game.ts', 'utf8');
  assert.ok(game.includes('get equippedWeapon(): boolean { return !!this.save.equipment.weapon; }'),
    'game exposes the weapon slot state');
  assert.ok(game.includes('this.rig.setWeaponEquipped(this.equippedWeapon);'),
    'game pushes the weapon slot state to the world rig');
  assert.ok(/rebuildRig[\s\S]{0,1200}this\.rig\.setWeaponEquipped\(this\.equippedWeapon\);/.test(game),
    'rebuildRig pushes the weapon slot state');
  assert.ok(/applyGearShown\(\): void \{[\s\S]{0,300}this\.rig\.setWeaponEquipped\(this\.equippedWeapon\);/.test(game),
    'applyGearShown pushes the weapon slot state');
  assert.ok(/applyEquippedSword\(\): void \{[\s\S]{0,300}this\.rig\.setWeaponEquipped\(this\.equippedWeapon\);/.test(game),
    'applyEquippedSword pushes the weapon slot state');
  assert.ok(/applyWeaponGlow\(\): void \{[\s\S]{0,300}this\.rig\.setWeaponEquipped\(this\.equippedWeapon\);/.test(game),
    'applyWeaponGlow pushes the weapon slot state');
  assert.ok(/const swinging = [^\n]*rig\.gearVisible && rig\.weaponEquipped[^\n]*/.test(game),
    'the blade trail requires a drawn weapon in a filled slot');

  const panels = readFileSync('src/ui/panels.ts', 'utf8');
  assert.ok(panels.includes('this.rig.setWeaponEquipped(weaponEquipped)'), 'Hero sheet preview applies the weapon slot state');
  assert.ok(panels.includes('this.game.equippedWeapon'), 'Hero sheet preview reads the weapon slot state');
  assert.ok(panels.includes("${weaponEquipped ? '1' : '0'}"), 'Hero sheet preview key includes the weapon slot state');

  const rigSrc = readFileSync('src/entities/rig.ts', 'utf8');
  assert.ok(rigSrc.includes('const on = this.gearVisible && this.weaponEquipped;'), 'rig draws the weapon only with a filled slot and gear shown');
  assert.ok(rigSrc.includes('setWeaponEquipped(equipped: boolean): void {'), 'rig exposes setWeaponEquipped');
});
