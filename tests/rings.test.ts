// Regression test for rings being impossible to equip.
// Ring items use the ring1 base slot; the first ring fills ring1, the second fills ring2, and the UI labels both.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadContent } from '../src/data';
import { newSave } from '../src/systems/save';
import { equipFromInventory, unequipToInventory } from '../src/systems/inventory';

test('two rings equip into ring1 and ring2 and show the right slots', async () => {
  const content = await loadContent();
  const ringA = content.items.get('acc_ring_t0_v0')!;
  const ringB = content.items.get('acc_ring_t0_v1')!;
  assert.ok(ringA && ringB, 'generated ring items exist');
  assert.equal(ringA.slot, 'ring1', 'ring items use the ring1 base slot');
  assert.equal(ringB.slot, 'ring1');

  const save = newSave('RingTester');
  save.inventory.push(
    { uid: 'r-a', baseId: ringA.id, plus: 0, count: 1 },
    { uid: 'r-b', baseId: ringB.id, plus: 0, count: 1 }
  );
  const first = equipFromInventory(save, 'r-a', content.items);
  assert.equal(first.ok, true, `first ring equips: ${first.reason ?? ''}`);
  assert.equal(save.equipment.ring1?.uid, 'r-a');
  assert.ok(!('ring2' in save.equipment), 'ring2 stays empty after the first ring');

  const second = equipFromInventory(save, 'r-b', content.items);
  assert.equal(second.ok, true, `second ring equips: ${second.reason ?? ''}`);
  assert.equal(save.equipment.ring1?.uid, 'r-a', 'ring1 keeps the first ring');
  assert.equal(save.equipment.ring2?.uid, 'r-b', 'ring2 takes the second ring');

  // Unequip ring2 and expect the next ring to fill ring2 again, or an explicit slot preference to work.
  assert.equal(unequipToInventory(save, 'ring2').ok, true);
  save.inventory.push({ uid: 'r-c', baseId: ringA.id, plus: 0, count: 1 });
  const third = equipFromInventory(save, 'r-c', content.items, 'ring2');
  assert.equal(third.ok, true);
  assert.equal(save.equipment.ring2?.uid, 'r-c');
  assert.equal(save.equipment.ring1?.uid, 'r-a');

  // Equipment panel shows both ring slots with distinct labels.
  const ui = readFileSync(new URL('../src/ui/ui.ts', import.meta.url), 'utf8');
  assert.ok(/\{ slot: 'ring1', label: 'Ring I' \}/.test(ui) && /\{ slot: 'ring2', label: 'Ring II' \}/.test(ui), 'UI has Ring I and Ring II labels');
  const panels = readFileSync(new URL('../src/ui/panels.ts', import.meta.url), 'utf8');
  assert.ok(/SLOT_ORDER\.map/.test(panels), 'equipment panel renders every slot in SLOT_ORDER');
});
