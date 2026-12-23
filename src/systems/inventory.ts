// Inventory, bank, equipment and item helpers (no DOM, no Three.js) so they can be unit-tested.
import type { ItemBase, ItemInstance, PlayerSave, Slot } from '../../shared/types';
import { GEAR_SLOTS, ACC_SLOTS, ALL_SLOTS } from '../../shared/types';
import { INVENTORY_SIZE, BANK_SIZE } from '../../shared/constants';
import { isAccessorySlot, slotAccepts } from '../../shared/formulas';
import { makeUid } from '../../shared/rng';
import { findPet, findMount, PETS, MOUNTS } from '../../shared/pets';
import { findFashion, FASHION_SETS } from '../../shared/fashion';

export function countItem(list: ItemInstance[], baseId: string): number {
  let n = 0;
  for (let i = 0; i < list.length; i++) if (list[i].baseId === baseId) n += list[i].count;
  return n;
}
export function countInInventory(save: PlayerSave, baseId: string): number {
  return countItem(save.inventory, baseId) + countItem(save.bank, baseId);
}
export function countCarried(save: PlayerSave, baseId: string): number {
  return countItem(save.inventory, baseId);
}
export function findInstance(save: PlayerSave, uid: string): { inst: ItemInstance; where: 'inventory' | 'bank' | 'equipped'; slot?: Slot } | null {
  for (const inst of save.inventory) if (inst.uid === uid) return { inst, where: 'inventory' };
  for (const inst of save.bank) if (inst.uid === uid) return { inst, where: 'bank' };
  for (const slot of ALL_SLOTS) { const inst = save.equipment[slot]; if (inst && inst.uid === uid) return { inst, where: 'equipped', slot }; }
  return null;
}

/** Adds items to a bag. Stackables merge into existing stacks. Returns the number that did not fit. */
export function addToBag(bag: ItemInstance[], baseId: string, count: number, items: Map<string, ItemBase>, capacity: number): number {
  const base = items.get(baseId);
  if (!base) return count;
  let left = count;
  if (base.stack) {
    for (const inst of bag) {
      if (inst.baseId === baseId) { inst.count += left; return 0; }
    }
  }
  while (left > 0 && bag.length < capacity) {
    const take = base.stack ? left : 1;
    bag.push({ uid: makeUid(), baseId, plus: 0, count: take });
    left -= take;
  }
  return left;
}

export function addItem(save: PlayerSave, baseId: string, count: number, items: Map<string, ItemBase>): { invLeft: number; bankLeft: number } {
  const invLeft = addToBag(save.inventory, baseId, count, items, INVENTORY_SIZE);
  if (invLeft <= 0) return { invLeft: 0, bankLeft: 0 };
  const bankLeft = addToBag(save.bank, baseId, invLeft, items, BANK_SIZE);
  return { invLeft, bankLeft };
}

/** Removes count of an item from the inventory (or bank) by base id. Returns true if removed. */
export function removeByBaseId(bag: ItemInstance[], baseId: string, count: number): boolean {
  if (countItem(bag, baseId) < count) return false;
  let need = count;
  for (let i = bag.length - 1; i >= 0 && need > 0; i--) {
    const inst = bag[i];
    if (inst.baseId !== baseId) continue;
    const take = Math.min(inst.count, need);
    inst.count -= take; need -= take;
    if (inst.count <= 0) bag.splice(i, 1);
  }
  return true;
}

export function removeByUid(bag: ItemInstance[], uid: string, count = 1): boolean {
  for (let i = 0; i < bag.length; i++) {
    if (bag[i].uid === uid) {
      if (bag[i].count > count) { bag[i].count -= count; } else { bag.splice(i, 1); }
      return true;
    }
  }
  return false;
}

/** Equips an item from the inventory. Handles ring1/ring2. Returns the old equipment piece that moved to the bag, or null. */
export function equipFromInventory(save: PlayerSave, uid: string, items: Map<string, ItemBase>, preferredSlot?: Slot): { ok: boolean; reason?: string; swapped?: ItemInstance | null } {
  const idx = save.inventory.findIndex((i) => i.uid === uid);
  if (idx < 0) return { ok: false, reason: 'Item is not in your inventory.' };
  const inst = save.inventory[idx];
  const base = items.get(inst.baseId);
  if (!base || !base.slot) return { ok: false, reason: 'This item cannot be equipped.' };
  let slot: Slot;
  if (base.slot === 'ring1') {
    slot = preferredSlot === 'ring2' ? 'ring2' : (save.equipment.ring1 && !save.equipment.ring2 && preferredSlot !== 'ring1') ? 'ring2' : 'ring1';
  } else {
    slot = base.slot;
  }
  if (!ALL_SLOTS.includes(slot)) return { ok: false, reason: 'No matching equipment slot.' };
  if (!slotAccepts(base, slot)) return { ok: false, reason: 'This item does not fit that slot.' };
  save.inventory.splice(idx, 1);
  const old = save.equipment[slot] ?? null;
  save.equipment[slot] = inst;
  if (old) save.inventory.push(old);
  return { ok: true, swapped: old };
}

export function unequipToInventory(save: PlayerSave, slot: Slot): { ok: boolean; reason?: string } {
  const inst = save.equipment[slot];
  if (!inst) return { ok: false, reason: 'Nothing equipped there.' };
  if (save.inventory.length >= INVENTORY_SIZE) return { ok: false, reason: 'Inventory is full.' };
  save.inventory.push(inst);
  delete save.equipment[slot];
  return { ok: true };
}

export function hasAnyEquipped(save: PlayerSave, baseIds: string[]): boolean {
  for (const slot of ALL_SLOTS) { const inst = save.equipment[slot]; if (inst && baseIds.includes(inst.baseId)) return true; }
  return false;
}

export function equipmentSetCount(save: PlayerSave, items: Map<string, ItemBase>, setId: string): number {
  let n = 0;
  for (const slot of GEAR_SLOTS) { const inst = save.equipment[slot]; if (!inst) continue; const b = items.get(inst.baseId); if (b?.setId === setId) n++; }
  return n;
}

export function classNameForItem(base: ItemBase): string | null {
  return base.line ?? null;
}

export function gearUpgradeLevel(inst: ItemInstance | undefined): number { return inst ? inst.plus : 0; }

/** Celestial glow rule: weapons/armor at +10 glow brightly; +20 accessories also count. */
export function hasCelestialGear(save: PlayerSave, items: Map<string, ItemBase>): boolean {
  for (const slot of ALL_SLOTS) {
    const inst = save.equipment[slot]; if (!inst) continue;
    const b = items.get(inst.baseId); if (!b) continue;
    if (isAccessorySlot(slot)) { if (inst.plus >= 20) return true; } else if (inst.plus >= 10) return true;
  }
  return false;
}
export function weaponPlus(save: PlayerSave): number {
  return save.equipment.weapon?.plus ?? 0;
}

// Premium ownership helpers.
export function ownsPet(save: PlayerSave, id: string): boolean { return save.pets.includes(id) && !!findPet(id); }
export function ownsMount(save: PlayerSave, id: string): boolean { return save.mounts.includes(id) && !!findMount(id); }
export function ownsFashion(save: PlayerSave, id: string): boolean { return save.fashions.includes(id) && !!findFashion(id); }
export function grantPremium(save: PlayerSave, kind: 'pet' | 'mount' | 'fashion' | 'boost', id: string, items: Map<string, ItemBase>): { ok: boolean; message: string } {
  if (kind === 'pet') {
    if (!findPet(id)) return { ok: false, message: 'Unknown pet.' };
    if (!save.pets.includes(id)) save.pets.push(id);
    if (!save.activePet) save.activePet = id;
    return { ok: true, message: `${findPet(id)!.name} is now yours.` };
  }
  if (kind === 'mount') {
    if (!findMount(id)) return { ok: false, message: 'Unknown mount.' };
    if (!save.mounts.includes(id)) save.mounts.push(id);
    if (!save.activeMount) save.activeMount = id;
    return { ok: true, message: `${findMount(id)!.name} is now yours.` };
  }
  if (kind === 'fashion') {
    if (!findFashion(id)) return { ok: false, message: 'Unknown fashion set.' };
    if (!save.fashions.includes(id)) save.fashions.push(id);
    return { ok: true, message: `${findFashion(id)!.name} is now yours.` };
  }
  // Boost: Scroll of Item Amp is a consumable item placed in the bag.
  const res = addItem(save, 'scroll_item_amp', 1, items);
  if (res.bankLeft > 0) return { ok: false, message: 'Bag and bank are full.' };
  return { ok: true, message: 'Scroll of Item Amp was sent to your bag.' };
}

export function premiumCounts(): { pets: number; mounts: number; fashions: number } {
  return { pets: PETS.length, mounts: MOUNTS.length, fashions: FASHION_SETS.length };
}

export function bankOrInventoryCount(save: PlayerSave, baseId: string, items: Map<string, ItemBase>): number {
  return countInInventory(save, baseId);
}

export function totalInventoryValue(save: PlayerSave, items: Map<string, ItemBase>): number {
  let total = 0;
  for (const inst of save.bank) { const b = items.get(inst.baseId); if (b) total += Math.floor(b.price * 0.25) * inst.count; }
  void ACC_SLOTS;
  return total;
}
