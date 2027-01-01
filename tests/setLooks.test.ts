// Own look for every regular set_* item set: each set draws its own armor suit from the repo per slot, so no two sets
// look the same. A named arm_* chest suit still draws its whole suit, empty slots keep the class outfit, the Hide Gear
// toggle still works, and the world rig and the Hero sheet preview both receive the per-slot set looks.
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
  ARMOR_BY_ID, ARMOR_PIECE_SLOT, FALLBACK_SUIT_ID, GEAR_LOOK_SLOTS, SET_LOOKS, suitIdForSet,
  type ArmorPiece, type GearLookSlot
} from '../shared/armorSets';
import { HeroRig } from '../src/entities/rig';
import { loadContent } from '../src/data';

const rig = (): HeroRig => new HeroRig('mercenary', 0, null, { detail: 'high' });
const meshesFor = (r: HeroRig, slot: GearLookSlot) =>
  r.armorMeshes.filter((m) => ARMOR_PIECE_SLOT[m.userData.armorPart as ArmorPiece] === slot);
const suitsFor = (r: HeroRig, slot: GearLookSlot) =>
  [...new Set(meshesFor(r, slot).map((m) => m.userData.armorSuit as string))];
const coverFor = (r: HeroRig, slot: GearLookSlot) => r.armorCover.filter((c) => c.slot === slot);

test('every regular set has its own distinct suit look, and named arm_* suits keep their own look', async () => {
  const content = await loadContent();
  const setIds = new Set<string>();
  for (const item of content.itemList) if (item.setId) setIds.add(item.setId);
  assert.equal(setIds.size, 30, 'thirty regular sets exist');
  const suits = new Set<string>();
  for (const setId of setIds) {
    const suit = SET_LOOKS[setId];
    assert.ok(suit, `${setId} has its own look`);
    assert.ok(ARMOR_BY_ID.has(suit), `${setId} look suit ${suit} exists`);
    assert.equal(suitIdForSet(setId), suit, `${setId} resolves to its look suit`);
    assert.equal(suits.has(suit), false, `${setId} does not share suit ${suit} with another set`);
    suits.add(suit);
    for (const slot of GEAR_LOOK_SLOTS) {
      const baseId = `${setId}_${slot}`;
      const item = content.items.get(baseId);
      assert.ok(item, `${baseId} exists`);
      assert.equal(suitIdForSet(item.setId), suit, `${baseId} draws the set look suit`);
    }
  }
  assert.equal(suits.size, setIds.size, 'all set looks are different');
  for (const key of Object.keys(SET_LOOKS)) assert.ok(key.startsWith('set_'), `${key} is a regular set id`);
  assert.ok(!SET_LOOKS['arm_violet_aegis'], 'named arm_* suits are not remapped');
  assert.equal(suitIdForSet(null), FALLBACK_SUIT_ID, 'no set id uses the fallback suit');
  assert.equal(suitIdForSet('unknown_set'), FALLBACK_SUIT_ID, 'unknown set id uses the fallback suit');
});

test('rig: each worn regular slot draws its own set suit; unequip changes only that slot', () => {
  const r = rig();
  const helmLook = 'set_mercenary_0_0';
  const chestLook = 'set_mercenary_0_1';
  const gauntletLook = 'set_magician_0_0';
  const helmSuit = SET_LOOKS[helmLook];
  const chestSuit = SET_LOOKS[chestLook];
  const gauntletSuit = SET_LOOKS[gauntletLook];
  assert.notEqual(helmSuit, chestSuit, 'two mercenary sets have different suits');
  assert.notEqual(chestSuit, gauntletSuit, 'pieces from another set have another suit');

  r.setEquippedArmor(null);
  r.setGearSlots({ helm: true, chest: true, gauntlets: false, leggings: false, boots: false }, {
    helm: helmLook, chest: chestLook, gauntlets: null, leggings: null, boots: null
  });
  assert.deepEqual(suitsFor(r, 'helm'), [helmSuit], 'helm draws its own set suit');
  assert.deepEqual(suitsFor(r, 'chest'), [chestSuit], 'chest draws its own set suit');
  assert.ok(meshesFor(r, 'helm').length > 0 && meshesFor(r, 'helm').every((m) => m.visible), 'helm parts are visible');
  assert.ok(meshesFor(r, 'chest').length > 0 && meshesFor(r, 'chest').every((m) => m.visible), 'chest parts are visible');
  assert.equal(meshesFor(r, 'gauntlets').length, 0, 'empty gauntlets draw no armor parts');
  assert.ok(coverFor(r, 'gauntlets').every((c) => c.mesh.visible === c.visible), 'empty gauntlets keep the class outfit');
  assert.ok(coverFor(r, 'helm').every((c) => c.mesh.visible === false), 'worn helm hides the class headgear');

  // Wear gauntlets from a third set: only the gauntlets change look.
  r.setGearSlots({ helm: true, chest: true, gauntlets: true, leggings: false, boots: false }, {
    helm: helmLook, chest: chestLook, gauntlets: gauntletLook, leggings: null, boots: null
  });
  assert.deepEqual(suitsFor(r, 'helm'), [helmSuit], 'helm look stays');
  assert.deepEqual(suitsFor(r, 'chest'), [chestSuit], 'chest look stays');
  assert.deepEqual(suitsFor(r, 'gauntlets'), [gauntletSuit], 'gauntlets draw the third set suit');
  assert.ok(meshesFor(r, 'gauntlets').every((m) => m.visible), 'gauntlet parts are visible');

  // Remove the helm: the helm parts go and the class headgear comes back; other slots keep their looks.
  r.setGearSlots({ helm: false, chest: true, gauntlets: true, leggings: false, boots: false }, {
    helm: null, chest: chestLook, gauntlets: gauntletLook, leggings: null, boots: null
  });
  assert.equal(meshesFor(r, 'helm').length, 0, 'unequipped helm draws no armor parts');
  assert.ok(coverFor(r, 'helm').every((c) => c.mesh.visible === c.visible), 'unequipped helm shows the class headgear');
  assert.deepEqual(suitsFor(r, 'chest'), [chestSuit], 'chest look stays after helm unequip');
  assert.deepEqual(suitsFor(r, 'gauntlets'), [gauntletSuit], 'gauntlets look stays after helm unequip');

  // All five slots from one set: every part group draws that set's suit.
  const fullLook = 'set_archer_1_1';
  const fullSuit = SET_LOOKS[fullLook];
  r.setGearSlots({ helm: true, chest: true, gauntlets: true, leggings: true, boots: true }, {
    helm: fullLook, chest: fullLook, gauntlets: fullLook, leggings: fullLook, boots: fullLook
  });
  for (const slot of GEAR_LOOK_SLOTS) {
    assert.deepEqual(suitsFor(r, slot), [fullSuit], `${slot} draws the full set suit`);
    assert.ok(meshesFor(r, slot).length > 0, `${slot} has parts from the set suit`);
    assert.ok(meshesFor(r, slot).every((m) => m.visible), `${slot} parts are visible`);
    assert.ok(coverFor(r, slot).every((c) => c.mesh.visible === false), `${slot} hides the class outfit`);
  }
  assert.equal(r.armorLookId, fullSuit, 'armorLookId names the full set suit');

  // Hide Gear: every armor mesh is hidden and the class outfit is shown again; Show Gear restores the set looks.
  r.setGearVisible(false);
  assert.ok(r.armorMeshes.every((m) => !m.visible), 'Hide Gear hides all set parts');
  assert.ok(r.armorCover.every((c) => c.mesh.visible === c.visible), 'Hide Gear shows the class outfit');
  r.setGearVisible(true);
  for (const slot of GEAR_LOOK_SLOTS) {
    assert.ok(meshesFor(r, slot).every((m) => m.visible), `${slot} set parts come back on Show Gear`);
    assert.deepEqual(suitsFor(r, slot), [fullSuit], `${slot} keeps its set look on Show Gear`);
  }

  // All empty: no armor meshes, back to the class outfit, no look source.
  r.setGearSlots({ helm: false, chest: false, gauntlets: false, leggings: false, boots: false }, {
    helm: null, chest: null, gauntlets: null, leggings: null, boots: null
  });
  assert.equal(r.armorMeshes.length, 0, 'all empty: no armor meshes');
  assert.equal(r.armorLookId, null, 'all empty: no look source');
  for (const slot of GEAR_LOOK_SLOTS) {
    assert.ok(coverFor(r, slot).every((c) => c.mesh.visible === c.visible), `${slot} empty shows the class outfit`);
  }
  r.dispose();
});

test('rig: a named arm_* chest suit still draws its whole suit for every worn slot', () => {
  const r = rig();
  const def = ARMOR_BY_ID.get('arm_violet_aegis')!;
  r.setEquippedArmor(null);
  r.setGearSlots({ helm: true, chest: true, gauntlets: false, leggings: false, boots: false }, {
    helm: 'set_mercenary_0_0', chest: 'set_mercenary_0_0', gauntlets: null, leggings: null, boots: null
  });
  r.setEquippedArmor(def.id);
  r.setGearSlots({ helm: true, chest: true, gauntlets: false, leggings: false, boots: false }, {
    helm: 'set_mercenary_0_0', chest: null, gauntlets: null, leggings: null, boots: null
  });
  assert.equal(r.armorLookId, def.id, 'named chest suit is the look source');
  assert.deepEqual(suitsFor(r, 'helm'), [def.id], 'named suit draws its own helm');
  assert.deepEqual(suitsFor(r, 'chest'), [def.id], 'named suit draws its own chest');
  assert.ok(meshesFor(r, 'helm').every((m) => m.visible), 'worn helm of the named suit is visible');
  const hidden = r.armorMeshes.filter((m) => (m.userData.armorPart as ArmorPiece) === 'shin_l');
  if (hidden.length > 0) assert.ok(hidden.every((m) => !m.visible), 'empty boots of the named suit stay hidden');
  r.dispose();
});

test('source: game and Hero sheet preview pass the regular set looks to the rig', () => {
  const game = readFileSync('src/core/game.ts', 'utf8');
  assert.ok(game.includes('equippedGearLooks'), 'game exposes the per-slot regular set looks');
  assert.ok(game.includes('this.rig.setGearSlots(this.equippedGearSlots, this.equippedGearLooks)'), 'game pushes the set looks to the rig');
  assert.ok(game.includes('SET_LOOKS'), 'game resolves set looks from the shared map');
  const panels = readFileSync('src/ui/panels.ts', 'utf8');
  assert.ok(panels.includes('equippedGearLooks'), 'Hero sheet preview reads the set looks');
  assert.ok(panels.includes('setGearSlots(gearSlots, gearLooks)'), 'Hero sheet preview applies the set looks');
  assert.ok(panels.includes('lookKey'), 'Hero sheet preview key changes when a set look changes');
  const rigSrc = readFileSync('src/entities/rig.ts', 'utf8');
  assert.ok(rigSrc.includes('suitIdForSet(this.gearLooks[s])'), "rig picks the suit of each worn slot's set");
  assert.ok(rigSrc.includes('armorSuit'), 'rig tags each armor mesh with its suit');
  const shared = readFileSync('shared/armorSets.ts', 'utf8');
  assert.ok(shared.includes('export const SET_LOOKS'), 'shared map holds the set looks');
});
