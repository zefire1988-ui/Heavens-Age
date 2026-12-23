import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_TITLE, INVENTORY_SIZE, BANK_SIZE, TRIAL_DAYS, TRIAL_RENEW_PRICE, STONE_SHOP_IDS } from '../shared/constants';
import { PETS } from '../shared/pets';
import { FASHION_SETS } from '../shared/fashion';
import { applyNewPlayerGifts, newSave, trialDaysLeft, trialExpired, mailGift } from '../src/systems/save';

test('Heavens Age rename and capacity constants', () => {
  assert.equal(GAME_TITLE, 'Heavens Age');
  assert.equal(INVENTORY_SIZE, 100);
  assert.equal(BANK_SIZE, 120);
  assert.equal(TRIAL_DAYS, 7);
});

test('new hero receives a random 7-day gift pet and fashion set from the pools (gift slots are separate from the bag)', () => {
  const save = newSave('Bjorn'); const bagBefore = save.inventory.length;
  applyNewPlayerGifts(save, () => 0.42);
  assert.ok(PETS.some((p) => p.id === save.trial.petId), 'pet from pool');
  assert.ok(FASHION_SETS.some((f) => f.id === save.trial.fashionId), 'fashion from pool');
  assert.equal(save.activePet, save.trial.petId);
  assert.equal(save.activeFashion, save.trial.fashionId);
  assert.equal(save.inventory.length, bagBefore, 'gifts are not bag items');
  const days = trialDaysLeft(save, save.trial.until - 6 * 86_400_000 - 1);
  assert.equal(days, 7);
  assert.equal(trialDaysLeft(save, save.trial.until - 86_400_000), 1);
  assert.equal(trialExpired(save, save.trial.until - 1000), false);
  assert.equal(trialExpired(save, save.trial.until + 1000), true);
});

test('gift pools include premium-shop looks and renewal prices are clear', () => {
  assert.ok(PETS.length >= 10 && FASHION_SETS.length >= 6);
  assert.ok(TRIAL_RENEW_PRICE.pet > 0n && TRIAL_RENEW_PRICE.fashion > 0n);
  const save = newSave('Astrid');
  assert.deepEqual(save.trial, { petId: null, fashionId: null, until: 0 });
  const mail = mailGift('0');
  assert.equal(mail.read, false);
  assert.match(mail.body, /7 days/);
});

test('citadel stone and scroll merchant stocks stones, scrolls, keys and potions', () => {
  assert.equal(STONE_SHOP_IDS.length, 14);
  assert.ok(STONE_SHOP_IDS.includes('stone_eq_1') && STONE_SHOP_IDS.includes('stone_acc_4') && STONE_SHOP_IDS.includes('scroll_k') && STONE_SHOP_IDS.includes('scroll_v'));
});
