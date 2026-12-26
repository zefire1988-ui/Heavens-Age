// Regression test for guest progress lost on reload.
// The live game save goes to the single local slot; on reload the last-played guest must read that slot back
// instead of replaying the stale creation snapshot stored in the guest roster.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, String(v)); },
  removeItem: (k: string) => { store.delete(k); },
  clear: () => { store.clear(); }
};

import { newSave } from '../src/systems/save';
import { getActiveGuestId, mergeGuestSave, setActiveGuestId, type GuestChar } from '../src/core/guestSave';

test('guest reload: live local save (settings Low, inventory, level, position) replaces the creation snapshot', () => {
  const snapshot = newSave('Aria');
  const guest: GuestChar = { id: 'g1', createdAt: snapshot.createdAt, save: snapshot };
  const other: GuestChar = { id: 'g2', createdAt: snapshot.createdAt + 1, save: newSave('Bjorn') };
  const live = JSON.parse(JSON.stringify(snapshot));
  live.settings.quality = 'low';
  live.inventory.push({ uid: 'ring-1', baseId: 'acc_ring_t0_v0', plus: 0, count: 1 });
  live.equipment.ring1 = { uid: 'equipped-ring', baseId: 'acc_ring_t0_v1', plus: 0, count: 1 };
  live.xp = 4200;
  live.coins = '98765';
  live.pos = { x: 12.5, y: 30, z: -44.25, yaw: 1.2 };

  setActiveGuestId('g1');
  assert.equal(getActiveGuestId(), 'g1');
  const merged = mergeGuestSave([guest, other], getActiveGuestId(), live);
  assert.ok(merged, 'the live slot is merged into the active guest');
  assert.equal(merged![0].id, 'g1');
  assert.equal(merged![0].save.settings.quality, 'low');
  assert.equal(merged![0].save.inventory.length, snapshot.inventory.length + 1);
  assert.equal(merged![0].save.equipment.ring1?.baseId, 'acc_ring_t0_v1');
  assert.equal(merged![0].save.xp, 4200);
  assert.deepEqual(merged![0].save.pos, live.pos);
  assert.deepEqual(merged![1].save, other.save, 'other guest heroes are untouched');
});

test('guest reload: without an active id the matching hero is found by name and creation time; foreign saves are ignored', () => {
  const snap = newSave('Cara');
  const guest: GuestChar = { id: 'g3', createdAt: snap.createdAt, save: snap };
  const live = JSON.parse(JSON.stringify(snap)); live.settings.quality = 'low';
  const matched = mergeGuestSave([guest], null, live);
  assert.ok(matched && matched[0].save.settings.quality === 'low');
  const accountSave = JSON.parse(JSON.stringify(snap)); accountSave.name = 'AccountHero';
  assert.equal(mergeGuestSave([guest], null, accountSave), null);
});

test('start flow reads the saved slot on guest load and remembers the active guest on Play', () => {
  const src = readFileSync(new URL('../src/core/startflow.ts', import.meta.url), 'utf8');
  const enter = /private async enterGuest\(\): Promise<void> \{[\s\S]*?\n  \}/.exec(src)?.[0] ?? '';
  assert.ok(/loadSave\(\)/.test(enter), 'enterGuest reads the live local save slot');
  assert.ok(/mergeGuestSave\(list, getActiveGuestId\(\), local\)/.test(enter), 'enterGuest merges it into the active guest');
  const play = /private async playCharacter[\s\S]*?\n  \}/.exec(src)?.[0] ?? '';
  assert.ok(/setActiveGuestId\(g\.id\)/.test(play), 'guest Play remembers which guest owns the local slot');
  assert.ok(/setActiveGuestId\(null\)/.test(play), 'account Play clears the guest slot owner');
});
