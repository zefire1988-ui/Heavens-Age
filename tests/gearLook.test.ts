// Per-slot gear draw over (Flyff style): each worn slot changes the hero's look at once, empty slots keep the class
// outfit, the suit parts split by slot, regular set_* items reuse the fallback suit parts, the Hide Gear toggle stays
// working, and stats change on every equip and unequip.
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

import {
  ALL_ARMOR_SETS, ARMOR_BY_ID, ARMOR_PIECE_SLOT, FALLBACK_SUIT_ID, GEAR_LOOK_SLOTS,
  type ArmorPiece, type GearLookSlot
} from '../shared/armorSets';
import { ARMOR_PIECES } from '../src/entities/armorBuilder';
import { HeroRig } from '../src/entities/rig';
import { newSave, normalizeSave } from '../src/systems/save';
import { equipFromInventory, unequipToInventory } from '../src/systems/inventory';
import { computeStats } from '../shared/formulas';
import { loadContent } from '../src/data';
import type { Slot } from '../shared/types';

const rig = (): HeroRig => new HeroRig('mercenary', 0, null, { detail: 'high' });
const armorMeshesFor = (r: HeroRig, slot: GearLookSlot) => r.armorMeshes.filter((m) => ARMOR_PIECE_SLOT[m.userData.armorPart as ArmorPiece] === slot);
const coverFor = (r: HeroRig, slot: GearLookSlot) => r.armorCover.filter((c) => c.slot === slot);

/** Checks the invariant for one slot: worn hides its class outfit and draws its armor parts; empty shows the class outfit. */
function checkSlot(r: HeroRig, slot: GearLookSlot, worn: boolean): void {
  const cover = coverFor(r, slot);
  assert.ok(cover.length > 0, `${slot}: class outfit meshes are tracked`);
  for (const c of cover) assert.equal(c.mesh.visible, worn ? false : c.visible, `${slot}: class outfit ${worn ? 'hidden' : 'shown'}`);
  if (!r.gearVisible) {
    for (const m of r.armorMeshes) assert.equal(m.visible, false, `${slot}: all armor hidden when gear is hidden`);
    return;
  }
  const arm = armorMeshesFor(r, slot);
  if (worn) {
    assert.ok(arm.length > 0, `${slot}: worn slot has mounted armor parts`);
    for (const m of arm) assert.equal(m.visible, true, `${slot}: worn slot draws its armor parts`);
  } else {
    for (const m of arm) assert.equal(m.visible, false, `${slot}: empty slot draws no armor parts`);
  }
}

test('per-slot map: every armor part belongs to one gear slot and every slot has parts', () => {
  assert.deepEqual([...GEAR_LOOK_SLOTS], ['helm', 'chest', 'gauntlets', 'leggings', 'boots']);
  for (const piece of ARMOR_PIECES) assert.ok(GEAR_LOOK_SLOTS.includes(ARMOR_PIECE_SLOT[piece]), `${piece} maps to a gear slot`);
  assert.equal(ARMOR_PIECE_SLOT.head, 'helm');
  assert.equal(ARMOR_PIECE_SLOT.torso, 'chest');
  assert.equal(ARMOR_PIECE_SLOT.body, 'chest');
  assert.equal(ARMOR_PIECE_SLOT.arm_l, 'gauntlets');
  assert.equal(ARMOR_PIECE_SLOT.fore_r, 'gauntlets');
  assert.equal(ARMOR_PIECE_SLOT.leg_l, 'leggings');
  assert.equal(ARMOR_PIECE_SLOT.shin_r, 'boots');
  for (const slot of GEAR_LOOK_SLOTS) assert.ok(ARMOR_PIECES.some((p) => ARMOR_PIECE_SLOT[p] === slot), `${slot} has armor parts`);
  assert.ok(ARMOR_BY_ID.has(FALLBACK_SUIT_ID), 'fallback suit exists');
});

test('rig: all empty shows the class outfit; each worn slot draws only its own parts', () => {
  const r = rig();
  const empty = { helm: false, chest: false, gauntlets: false, leggings: false, boots: false };
  r.setEquippedArmor(null);
  r.setGearSlots(empty);
  assert.equal(r.armorMeshes.length, 0, 'all empty: no armor meshes mounted');
  assert.equal(r.armorEquipped(), false, 'all empty: no armor equipped');
  for (const slot of GEAR_LOOK_SLOTS) checkSlot(r, slot, false);

  // A suit in the chest slot: each worn slot shows its piece group of that suit.
  const def = ARMOR_BY_ID.get('arm_violet_aegis')!;
  r.setEquippedArmor(def.id);
  r.setGearSlots({ ...empty, chest: true });
  assert.equal(r.armorLookId, def.id, 'chest suit is the armor source');
  checkSlot(r, 'chest', true);
  for (const slot of ['helm', 'gauntlets', 'leggings', 'boots'] as const) checkSlot(r, slot, false);

  // Add a helm: only the helm group turns on, chest stays on, others stay empty.
  r.setGearSlots({ ...empty, helm: true, chest: true });
  checkSlot(r, 'helm', true);
  checkSlot(r, 'chest', true);
  for (const slot of ['gauntlets', 'leggings', 'boots'] as const) checkSlot(r, slot, false);

  // Remove the helm again: the helm part goes away and the class outfit (headgear/hair) shows again.
  r.setGearSlots({ ...empty, chest: true });
  checkSlot(r, 'helm', false);

  // Boots only: the shin/boot group turns on and the rest of the suit stays off.
  r.setGearSlots({ ...empty, boots: true, chest: true });
  checkSlot(r, 'boots', true);
  for (const slot of ['helm', 'gauntlets', 'leggings'] as const) checkSlot(r, slot, false);

  // Gauntlets only: arm and forearm parts turn on.
  r.setGearSlots({ ...empty, gauntlets: true, chest: true });
  checkSlot(r, 'gauntlets', true);
  assert.equal(armorMeshesFor(r, 'gauntlets').length > 0, true, 'gauntlets mount arm and forearm parts');

  // Leggings only.
  r.setGearSlots({ ...empty, leggings: true, chest: true });
  checkSlot(r, 'leggings', true);

  // All worn: every part of the suit is visible and every class-outfit cover mesh is hidden.
  r.setGearSlots({ helm: true, chest: true, gauntlets: true, leggings: true, boots: true });
  for (const slot of GEAR_LOOK_SLOTS) checkSlot(r, slot, true);
  assert.ok(r.armorMeshes.every((m) => m.visible), 'all worn: every armor mesh is visible');
  assert.ok(r.armorCover.every((c) => c.mesh.visible === false), 'all worn: every class-outfit cover mesh is hidden');

  // Remove the suit: back to the class outfit, no orphan meshes.
  r.setEquippedArmor(null);
  r.setGearSlots(empty);
  assert.equal(r.armorMeshes.length, 0, 'unequip all: no armor meshes left');
  for (const slot of GEAR_LOOK_SLOTS) checkSlot(r, slot, false);
  r.dispose();
});

test('rig: regular set_* items draw the fallback suit parts per slot with no suit worn', () => {
  const r = rig();
  const empty = { helm: false, chest: false, gauntlets: false, leggings: false, boots: false };
  // No chest suit: gauntlets and boots are regular set pieces.
  r.setEquippedArmor(null);
  r.setGearSlots({ ...empty, gauntlets: true, boots: true });
  assert.equal(r.armorLookId, FALLBACK_SUIT_ID, 'regular items reuse the fallback suit');
  checkSlot(r, 'gauntlets', true);
  checkSlot(r, 'boots', true);
  for (const slot of ['helm', 'chest', 'leggings'] as const) checkSlot(r, slot, false);

  // Remove the boots: only the boot part goes; gauntlets and the class outfit stay.
  r.setGearSlots({ ...empty, gauntlets: true });
  checkSlot(r, 'boots', false);
  checkSlot(r, 'gauntlets', true);

  // Remove the last regular piece: the fallback suit is dropped and the class outfit is whole again.
  r.setGearSlots(empty);
  assert.equal(r.armorMeshes.length, 0, 'no regular gear: no armor meshes');
  assert.equal(r.armorLookId, null, 'no regular gear: no armor source');
  for (const slot of GEAR_LOOK_SLOTS) checkSlot(r, slot, false);

  // Every slot with a regular piece (no suit): the hero is always covered by either armor or the class outfit.
  r.setEquippedArmor(null);
  r.setGearSlots({ helm: true, chest: true, gauntlets: true, leggings: true, boots: true });
  assert.equal(r.armorLookId, FALLBACK_SUIT_ID, 'regular chest item alone uses the fallback suit too');
  for (const slot of GEAR_LOOK_SLOTS) checkSlot(r, slot, true);
  r.dispose();
});

test('rig: Hide Gear shows the class outfit and never leaks per-slot parts; Show Gear restores the per-slot look', () => {
  const r = rig();
  const def = ARMOR_BY_ID.get('arm_rimecrystal')!;
  r.setEquippedArmor(def.id);
  r.setGearSlots({ helm: true, chest: true, gauntlets: true, leggings: false, boots: true });
  checkSlot(r, 'leggings', false);
  const legCover = coverFor(r, 'leggings');
  assert.ok(legCover.every((c) => c.mesh.visible === c.visible), 'empty leggings show the class outfit');

  r.setGearVisible(false);
  assert.equal(r.weapon.visible, false, 'Hide Gear hides the held weapon');
  for (const m of r.armorMeshes) assert.equal(m.visible, false, 'Hide Gear hides every armor mesh');
  for (const c of r.armorCover) assert.equal(c.mesh.visible, c.visible, 'Hide Gear shows the class outfit');
  for (const slot of GEAR_LOOK_SLOTS) checkSlot(r, slot, false);

  r.setGearVisible(true);
  assert.equal(r.weapon.visible, true, 'Show Gear shows the held weapon again');
  checkSlot(r, 'helm', true);
  checkSlot(r, 'chest', true);
  checkSlot(r, 'gauntlets', true);
  checkSlot(r, 'leggings', false);
  checkSlot(r, 'boots', true);
  r.dispose();
});

test('stats change on every equip and unequip in the five gear slots and the weapon slot, and set bonuses apply', async () => {
  const content = await loadContent();
  const save = newSave('SlotTester');
  save.lineId = 'mercenary';
  save.equipment = {};
  const level = 40;
  const snap = (s: ReturnType<typeof computeStats>) => JSON.stringify({
    attack: s.attack, defense: s.defense, crit: s.crit, haste: s.haste,
    maxHp: s.maxHp, maxMp: s.maxMp, setCounts: s.setCounts, gearScore: s.gearScore
  });
  const slots: [Slot, string][] = [
    ['helm', 'set_mercenary_0_0_helm'],
    ['chest', 'set_mercenary_0_0_chest'],
    ['gauntlets', 'set_mercenary_0_0_gauntlets'],
    ['leggings', 'set_mercenary_0_0_leggings'],
    ['boots', 'set_mercenary_0_0_boots'],
    ['weapon', 'set_mercenary_0_0_weapon']
  ];
  const before = computeStats(level, save.lineId, save.equipment, content.items, content.sets);
  for (const [slot, baseId] of slots) {
    assert.ok(content.items.has(baseId), `${baseId} exists`);
    const inst = { uid: `slot-${slot}`, baseId, plus: 0, count: 1 };
    save.inventory.push(inst);
    const pre = computeStats(level, save.lineId, save.equipment, content.items, content.sets);
    const res = equipFromInventory(save, inst.uid, content.items);
    assert.equal(res.ok, true, `${slot}: equips`);
    assert.equal(save.equipment[slot]?.baseId, baseId, `${slot}: item is in the slot`);
    const post = computeStats(level, save.lineId, save.equipment, content.items, content.sets);
    assert.notEqual(snap(post), snap(pre), `${slot}: stats change on equip`);
    const un = unequipToInventory(save, slot);
    assert.equal(un.ok, true, `${slot}: unequips`);
    assert.equal(save.equipment[slot], undefined, `${slot}: slot is empty again`);
    const after = computeStats(level, save.lineId, save.equipment, content.items, content.sets);
    assert.equal(snap(after), snap(pre), `${slot}: stats return on unequip`);
  }
  assert.equal(snap(computeStats(level, save.lineId, save.equipment, content.items, content.sets)), snap(before), 'all unequipped: base stats');

  // Full regular set: six pieces give set counts and the set bonuses add stats over the same gear without set data.
  for (const [slot, baseId] of slots) {
    const inst = { uid: `full-${slot}`, baseId, plus: 0, count: 1 };
    save.inventory.push(inst);
    assert.equal(equipFromInventory(save, inst.uid, content.items).ok, true, `${slot}: full set equips`);
  }
  const withSets = computeStats(level, save.lineId, save.equipment, content.items, content.sets);
  const withoutSets = computeStats(level, save.lineId, save.equipment, content.items, new Map());
  assert.equal(withSets.setCounts['set_mercenary_0_0'], 6, 'six pieces count for the set');
  assert.notEqual(snap(withSets), snap(withoutSets), 'set bonuses change the stats');
  assert.ok(withSets.attack > withoutSets.attack || withSets.defense > withoutSets.defense, 'set bonus raises attack or defense');

  // Hide Gear is a display setting only: it never changes the computed stats.
  save.settings.showGear = false;
  const hidden = computeStats(level, save.lineId, save.equipment, content.items, content.sets);
  assert.equal(snap(hidden), snap(withSets), 'Hide Gear does not change stats');
  assert.equal(normalizeSave(save)!.settings.showGear, false, 'Hide Gear choice is kept in the save');
  assert.notEqual(normalizeSave({ ...save, settings: {} as any })!.settings.showGear, false, 'default is gear shown');
  assert.equal(newSave('DefaultGear').settings.showGear, true, 'new saves draw gear by default');
});

test('source: game and panel wire the per-slot look into the world and the Hero sheet preview', () => {
  const game = readFileSync('src/core/game.ts', 'utf8');
  assert.ok(game.includes('this.rig.setGearSlots(this.equippedGearSlots, this.equippedGearLooks)'), 'game pushes the worn gear slots and looks to the rig');
  assert.ok(game.includes('equippedGearSlots'), 'game exposes the worn gear slots');
  assert.ok(game.includes('this.applyEquippedArmor();'), 'equip and unequip refresh the armor look');
  assert.ok(game.includes('this.recomputeStats(true)'), 'equip and unequip refresh the stats');
  const panels = readFileSync('src/ui/panels.ts', 'utf8');
  assert.ok(panels.includes('setGearSlots(gearSlots, gearLooks)'), 'Hero sheet preview applies the per-slot look');
  assert.ok(panels.includes('equippedGearSlots'), 'Hero sheet preview reads the worn gear slots');
  assert.ok(panels.includes('setGearVisible(gearShown)'), 'Hero sheet preview keeps the Hide Gear toggle');
  const rigSrc = readFileSync('src/entities/rig.ts', 'utf8');
  assert.ok(rigSrc.includes('setGearSlots(slots: Partial<Record<GearLookSlot, boolean>>, looks?:'), 'rig exposes the per-slot swap and regular set looks');
  assert.ok(rigSrc.includes('ARMOR_PIECE_SLOT[piece]'), 'rig maps each armor piece to its gear slot');
  assert.ok(ALL_ARMOR_SETS.length >= 30, 'armor sets are still present');
});
