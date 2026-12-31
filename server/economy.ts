// Server-authoritative economy for Heavens Age. Every inventory, coin, upgrade, bank, gift and guildhouse action
// is validated and applied on the server inside a single SQLite transaction. The client never decides asset values.
import fs from 'node:fs';
import path from 'node:path';
import type { ItemBase, ItemInstance, PlayerSave, SetDef, Slot } from '../shared/types';
import { ALL_SLOTS } from '../shared/types';
import {
  INVENTORY_SIZE, BANK_SIZE, STONE_SHOP_IDS, TRIAL_RENEW_PRICE, OMEGA_PER_DIAMOND, ITEM_AMP_MS, LEVEL_CAP,
  GEAR_STONES, ACC_STONES, K_SCROLL, gearSuccessChance, accSuccessChance, xpForLevel, levelFromXp, jobLine
} from '../shared/constants';
import { planUpgrade, formatCoins, xpRewardForLevel } from '../shared/formulas';
import { addToBag, addItem, removeByBaseId, removeByUid, findInstance, countCarried, equipFromInventory, unequipToInventory, grantPremium } from '../src/systems/inventory';
import { applyNewPlayerGifts, newSave } from '../src/systems/save';
import { makeUid } from '../shared/rng';
import { dbAvailable, loadSaveJson, storeSaveJson, transaction, logGuard, accountById } from './db';
import { guard } from './guard';
import { hasProfanity } from './chatFilter';

import { items, sets, worldJson } from './content';
import { applyQuestEvent, claimDaily, ensureExt, grantXp } from './quests';
import { guildOf, createGuild, attackCitadel, setCitadelTax, citadelOwners, siegeState, addGuildBank, guildBonus, setGuildMotd } from './guilds';
import { eventStatus, claimEventPrize } from './events';
import { listMail } from './mail';
import { levelFromXp as lvlFromXp } from '../shared/constants';

export { items, sets };
const shopCatalog = new Set<string>(STONE_SHOP_IDS);
for (const shop of worldJson.shops ?? []) for (const id of shop.items ?? []) shopCatalog.add(id);

export const FURNITURE_PRICES: Record<string, number> = {
  furn_table: 1200, furn_chair: 500, furn_banner: 1500, furn_chest: 2200, furn_brazier: 1800, furn_rug: 900,
  furn_throne: 6000, furn_armor: 3200, furn_chandelier: 4500, furn_trophy: 5200, furn_bookshelf: 2000, furn_crystal: 2800
};

/** Creates the database row for a brand-new hero, including the 7-day gift pet and fashion set. */
export function createHeroSave(heroName: string): PlayerSave {
  const save = newSave(heroName);
  applyNewPlayerGifts(save);
  const anySave = save as any; anySave.guildId = null; anySave.questExt = { main: {}, walletCents: 0 };
  return save;
}

export interface ActionResult { ok: boolean; message?: string; save?: any; result?: any; status?: number; }
const fail = (message: string, status = 200): ActionResult => ({ ok: false, message, status });

function levelOf(save: PlayerSave): number { return levelFromXp(Math.max(0, Number(save.xp) || 0)); }
function coinsOf(save: PlayerSave): bigint { try { return BigInt(String(save.coins ?? '0')); } catch { return 0n; } }

/** Validates and applies one asset action for an account. All changes commit atomically or roll back. */
export function applyAction(accountId: number, accountName: string, action: any, opts: { premiumCheck?: (cid: string, kind: string, id: string) => { ok: boolean; message?: string } } = {}): ActionResult {
  if (!dbAvailable) return fail('Account database is not available on this server.', 503);
  if (!action || typeof action.type !== 'string') return fail('Bad action.', 400);
  if (!guard.allowPacket(accountName, 2, 160, 50)) return fail('Titan Guard: you are sending actions too fast.', 429);
  const type = action.type;

  return transaction((): ActionResult => {
    let save = loadSaveJson(accountId) as PlayerSave | null;
    if (!save) { save = createHeroSave(accountName); storeSaveJson(accountId, save); }
    ensureExt(save);
    const deny = (kind: string, msg: string, status = 200): ActionResult => { guard.refuse(accountName, kind, `${type}: ${msg}`); return { ok: false, message: msg, status }; };
    const finish = (message?: string, extra: any = {}): ActionResult => { storeSaveJson(accountId, save); return { ok: true, message, save: snapshot(save, accountId), ...extra }; };

    switch (type) {
      case 'buy': {
        const baseId = String(action.baseId ?? ''); const qty = Math.floor(Number(action.qty) || 1);
        if (!shopCatalog.has(baseId)) return deny('asset_claim', 'That item is not sold by any merchant.', 400);
        const base = items.get(baseId); if (!base) return deny('asset_claim', 'Unknown item.', 400);
        if (qty < 1 || qty > 99) return deny('asset_claim', 'Bad quantity.', 400);
        const baseCost = BigInt(base.price) * BigInt(qty);
        // Citadel sales tax (0-7%), set by the guild that owns this citadel; it goes to that guild's bank.
        const continent = Math.max(0, Math.min(8, Math.floor(Number(action.continent) || 0)));
        const owner = citadelOwners()[continent];
        const taxPct = owner ? Math.max(0, Math.min(7, owner.tax)) : 0;
        const tax = (baseCost * BigInt(taxPct) + 99n) / 100n;
        const cost = baseCost + tax;
        if (coinsOf(save) < cost) return fail(tax > 0n ? `Not enough Omega Coins (price includes ${taxPct}% citadel tax).` : 'Not enough Omega Coins.');
        const invLeft = addToBag(save.inventory, baseId, qty, items, INVENTORY_SIZE);
        if (invLeft > 0) return fail('Inventory is full.');
        save.coins = (coinsOf(save) - cost).toString();
        if (owner && tax > 0n) addGuildBank(owner.guildId, Number(tax));
        return finish(`Bought ${base.name}.${taxPct > 0 ? ` (${taxPct}% citadel sales tax: ${formatCoins(tax)} Omega Coins to ${owner!.guildName})` : ''}`);
      }
      case 'sell': {
        const uid = String(action.uid ?? ''); const loc = findInstance(save, uid);
        if (!loc) return fail('Item not found.');
        if (loc.where === 'equipped') return fail('Unequip the item first.');
        const base = items.get(loc.inst.baseId); if (!base) return fail('Unknown item.');
        if (base.id === 'scroll_item_amp') return fail('The Scroll of Item Amp cannot be sold.');
        const value = BigInt(Math.max(1, Math.floor(base.price * 0.25))) * BigInt(loc.inst.count);
        if (loc.where === 'inventory') removeByUid(save.inventory, uid, loc.inst.count); else removeByUid(save.bank, uid, loc.inst.count);
        save.coins = (coinsOf(save) + value).toString();
        return finish(`Sold ${base.name} for ${formatCoins(value)} Omega Coins.`);
      }
      case 'equip': {
        const r = equipFromInventory(save, String(action.uid ?? ''), items, action.preferredSlot as Slot | undefined);
        return r.ok ? finish() : fail(r.reason ?? 'Cannot equip that item.');
      }
      case 'unequip': {
        const slot = String(action.slot ?? '') as Slot;
        if (!ALL_SLOTS.includes(slot)) return fail('Unknown slot.');
        const r = unequipToInventory(save, slot);
        return r.ok ? finish() : fail(r.reason ?? 'Nothing equipped there.');
      }
      case 'use': {
        const uid = String(action.uid ?? ''); const idx = save.inventory.findIndex((i) => i.uid === uid);
        if (idx < 0) return fail('Item not found.');
        const inst = save.inventory[idx]; const base = items.get(inst.baseId);
        if (!base || base.kind !== 'consumable') return fail('This item is not a consumable.');
        if (inst.baseId === 'scroll_item_amp') {
          if (Date.now() < save.itemAmpUntil) return fail('Scroll of Item Amp is already active. It cannot be stacked.');
          save.itemAmpUntil = Date.now() + ITEM_AMP_MS;
        } else if (!['potion_health', 'potion_mana', 'elixir_hero', 'dungeon_key'].includes(inst.baseId)) return fail('Nothing happens.');
        removeByUid(save.inventory, uid, 1);
        return finish('Used ' + base.name + '.');
      }
      case 'upgrade': {
        const uid = String(action.uid ?? ''); const tier = Math.round(Number(action.stoneTier) || 0);
        const loc = findInstance(save, uid);
        if (!loc || loc.where !== 'inventory') return finish(undefined, { result: { ok: false, success: false, message: 'Only items in your bag can be upgraded.', chance: 0, target: 0, plus: 0 } });
        const base = items.get(loc.inst.baseId); const inst = loc.inst;
        if (!base || !base.slot || base.kind === 'consumable' || base.kind === 'stone_eq' || base.kind === 'stone_acc' || base.kind === 'scroll') return finish(undefined, { result: { ok: false, success: false, message: 'This item cannot be upgraded.', chance: 0, target: 0, plus: inst.plus } });
        const plan = planUpgrade(base, inst.plus, tier);
        const bad = (msg: string) => finish(undefined, { result: { ok: false, success: false, message: msg, chance: plan.chance, target: plan.target, plus: inst.plus } });
        if (!plan.ok) return bad(plan.reason ?? 'Cannot upgrade further.');
        if (inst.plus >= plan.max) return bad('Already at maximum upgrade level.');
        if (countCarried(save, plan.stoneId) < 1) return bad(`You need one ${plan.stoneId.startsWith('stone_eq') ? GEAR_STONES[plan.stoneTier - 1].name : ACC_STONES[plan.stoneTier - 1].name} in your bag.`);
        if (plan.scrollCount > 0 && (!plan.scrollId || countCarried(save, plan.scrollId) < plan.scrollCount)) return bad(`You need one ${plan.scrollId === K_SCROLL ? 'K-Scroll' : 'V-Scroll'} in your bag.`);
        if (coinsOf(save) < plan.fee) return bad(`You need ${formatCoins(plan.fee)} Omega Coins.`);
        removeByBaseId(save.inventory, plan.stoneId, 1);
        if (plan.scrollId && plan.scrollCount > 0) removeByBaseId(save.inventory, plan.scrollId, plan.scrollCount);
        save.coins = (coinsOf(save) - plan.fee).toString();
        const chance = plan.accessory ? accSuccessChance(plan.target, plan.stoneTier) : gearSuccessChance(plan.target, plan.stoneTier);
        const success = Math.random() * 100 < chance;
        if (success) inst.plus = plan.target;
        const message = success ? `${base.name} is now +${inst.plus}.` : `The forge fails. ${base.name} stays at +${inst.plus}. Nothing broke.`;
        return finish(undefined, { result: { ok: true, success, chance: plan.chance, target: plan.target, plus: inst.plus, message }, message });
      }
      case 'deposit': {
        const uid = String(action.uid ?? '');
        const idx = save.inventory.findIndex((i) => i.uid === uid);
        if (idx < 0) return fail('Item is not in your bag.');
        const inst = save.inventory[idx]; const base = items.get(inst.baseId); if (!base) return fail('Unknown item.');
        // Atomic bank deposit: merge into a stack when possible, else move into an empty bank slot.
        const existing = base.stack ? save.bank.find((i) => i.baseId === inst.baseId) : null;
        if (!existing && save.bank.length >= BANK_SIZE) return fail('Bank is full.');
        save.inventory.splice(idx, 1);
        if (existing) existing.count += inst.count; else save.bank.push(inst);
        return finish();
      }
      case 'withdraw': {
        const uid = String(action.uid ?? '');
        const idx = save.bank.findIndex((i) => i.uid === uid);
        if (idx < 0) return fail('Item is not in the bank.');
        const inst = save.bank[idx]; const base = items.get(inst.baseId); if (!base) return fail('Unknown item.');
        const existing = base.stack ? save.inventory.find((i) => i.baseId === inst.baseId) : null;
        if (!existing && save.inventory.length >= INVENTORY_SIZE) return fail('Bag is full.');
        save.bank.splice(idx, 1);
        if (existing) existing.count += inst.count; else save.inventory.push(inst);
        return finish();
      }
      case 'exchange': {
        let delta = Math.floor(Number(action.delta) || 0);
        if (delta === 0 || Math.abs(delta) > 10000) return deny('asset_claim', 'Invalid exchange amount.');
        if (delta > 0) {
          const need = BigInt(delta) * OMEGA_PER_DIAMOND;
          if (coinsOf(save) < need) return fail('Not enough Omega Coins.');
          save.coins = (coinsOf(save) - need).toString(); save.diamonds = String((Number(save.diamonds) || 0) + delta);
        } else {
          const n = -delta; const have = Math.floor(Number(save.diamonds) || 0);
          if (have < n) return fail(`You need ${n} Crystal Diamond${n > 1 ? 's' : ''}.`);
          save.diamonds = String(have - n); save.coins = (coinsOf(save) + BigInt(n) * OMEGA_PER_DIAMOND).toString();
        }
        return finish();
      }
      case 'loot': {
        const baseId = String(action.baseId ?? ''); const count = Math.floor(Number(action.count) || 1);
        const g = guard.checkLoot(accountName, baseId, count);
        if (!g.ok) return { ok: false, message: 'Titan Guard rejected the loot claim.', status: 200 };
        const res = addItem(save, baseId, count, items);
        if (res.bankLeft > 0) return fail('Bag and bank are full.');
        return finish();
      }
      case 'rewardCoins': {
        const amount = Math.floor(Number(action.amount) || 0); const reason = String(action.reason ?? 'unknown').slice(0, 24);
        const g = guard.checkCoinReward(accountName, amount, reason, levelOf(save));
        if (!g.ok) return { ok: false, message: 'Titan Guard rejected the reward claim.' };
        save.coins = (coinsOf(save) + BigInt(amount)).toString();
        return finish();
      }
      case 'guildBuy': {
        if (save.guildhouse?.owned) return fail('You already own a guildhouse.');
        const cost = 50000n; if (coinsOf(save) < cost) return fail(`A guildhouse deed costs ${formatCoins(cost)} Omega Coins.`);
        const town = worldJson.towns.find((t: any) => t.capital && t.continent === Number(action.continent));
        if (!town) return fail('No capital found.');
        save.coins = (coinsOf(save) - cost).toString();
        save.guildhouse = { owned: true, tier: 1, townId: town.id, furniture: [] };
        return finish();
      }
      case 'guildUpgrade': {
        const gh = save.guildhouse; if (!gh?.owned) return fail('Buy a deed first.');
        if (gh.tier >= 3) return fail('Your guildhouse is already at the largest size.');
        const cost = gh.tier === 1 ? 75000n : 150000n;
        if (coinsOf(save) < cost) return fail(`Upgrade costs ${formatCoins(cost)} Omega Coins.`);
        save.coins = (coinsOf(save) - cost).toString(); gh.tier++;
        return finish();
      }
      case 'guildFurn': {
        const gh = save.guildhouse; if (!gh?.owned) return fail('Buy a guildhouse deed first.');
        const id = String(action.id ?? ''); const price = FURNITURE_PRICES[id]; if (!price) return deny('asset_claim', 'Unknown furniture.');
        if (gh.furniture.length >= 6 + gh.tier * 8) return fail('No room for more furniture. Upgrade the guildhouse first.');
        if (coinsOf(save) < BigInt(price)) return fail('Not enough Omega Coins.');
        save.coins = (coinsOf(save) - BigInt(price)).toString();
        const used = gh.furniture.length;
        gh.furniture.push({ id, x: ((used % 5) - 2) * 2.2, z: (Math.floor(used / 5) % 4 - 1.5) * 2.2, rot: (used % 4) * Math.PI / 2 });
        return finish();
      }
      case 'guildRemove': {
        const gh = save.guildhouse; if (!gh?.owned) return fail('No guildhouse.');
        const i = Math.floor(Number(action.index) || -1); if (i < 0 || i >= gh.furniture.length) return fail('Nothing there.');
        gh.furniture.splice(i, 1); return finish();
      }
      case 'trialRenew': {
        const kind = action.kind === 'fashion' ? 'fashion' : 'pet'; const t = save.trial;
        const id = kind === 'pet' ? t?.petId : t?.fashionId;
        if (!id || !t?.until) return deny('asset_claim', 'No gift to renew.');
        if (Date.now() < t.until) return fail('This gift can be renewed after it expires.');
        const price = TRIAL_RENEW_PRICE[kind];
        if (coinsOf(save) < price) return fail(`You need ${formatCoins(price)} Omega Coins to renew this gift.`);
        save.coins = (coinsOf(save) - price).toString();
        if (kind === 'pet') { if (!save.pets.includes(id)) save.pets.push(id); t.petId = null; save.activePet = id; }
        else { if (!save.fashions.includes(id)) save.fashions.push(id); t.fashionId = null; save.activeFashion = id; }
        if (!t.petId && !t.fashionId) t.until = 0;
        return finish('Gift renewed permanently.');
      }
      case 'trialDelete': {
        const kind = action.kind === 'fashion' ? 'fashion' : 'pet'; const t = save.trial;
        const id = kind === 'pet' ? t?.petId : t?.fashionId;
        if (!id) return fail('Nothing to delete.');
        if (Date.now() < t.until) return fail('This gift can be deleted after it expires.');
        if (kind === 'pet') { t.petId = null; if (save.activePet === id) save.activePet = save.pets[0] ?? null; }
        else { t.fashionId = null; if (save.activeFashion === id) save.activeFashion = save.fashions[0] ?? null; }
        if (!t.petId && !t.fashionId) t.until = 0;
        return finish('Expired gift deleted.');
      }
      case 'jobStarter': {
        const line = jobLine(String(action.lineId ?? '')); if (!line) return fail('Unknown job line.');
        // Starter gear is granted once per class line; a repeated request returns the save unchanged.
        const starterKey = `starter_${line.id}`;
        if (save.flags?.[starterKey]) return finish();
        const added: ItemInstance[] = [];
        const left = addToBag(added, `reg_${line.id}_t0_v0_weapon`, 1, items, 3);
        addToBag(added, `reg_${line.id}_t0_v0_chest`, 1, items, 3); addToBag(added, `reg_${line.id}_t0_v0_boots`, 1, items, 3);
        void left;
        for (const inst of added) { const room = addToBag(save.inventory, inst.baseId, 1, items, INVENTORY_SIZE); if (room > 0) addToBag(save.bank, inst.baseId, 1, items, BANK_SIZE); }
        if (!save.flags) save.flags = {};
        save.flags[starterKey] = 1;
        return finish();
      }
      case 'premiumGrant': {
        const kind = String(action.kind ?? ''); const id = String(action.id ?? ''); const cid = String(action.cid ?? '');
        if (!['pet', 'mount', 'fashion', 'boost'].includes(kind)) return deny('premium_claim', 'Unknown premium kind.');
        if (!opts.premiumCheck) return deny('premium_claim', 'Premium grants are disabled.', 400);
        const chk = opts.premiumCheck(cid, kind, id);
        if (!chk.ok) return deny('premium_claim', chk.message ?? 'Checkout is not paid.', 402);
        const r = grantPremium(save, kind as any, id, items);
        if (!r.ok) return fail(r.message);
        if (kind === 'pet' && save.trial?.petId === id) save.trial.petId = null;
        if (kind === 'fashion' && save.trial?.fashionId === id) save.trial.fashionId = null;
        return finish(r.message, { premium: true });
      }
      case 'sync': {
        // Progress-only sync. Asset fields (inventory, coins, bank, pets, ...) from the client are always ignored.
        const p = action.progress && typeof action.progress === 'object' ? action.progress : {};
        const num = (v: any, lo: number, hi: number, d: number): number => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
        save.xp = Math.floor(num(p.xp, 0, xpForLevel(LEVEL_CAP), save.xp ?? 0));
        save.rebirths = Math.floor(num(p.rebirths, 0, 100000, save.rebirths ?? 0));
        save.attrPoints = Math.floor(num(p.attrPoints, 0, 1_000_000, save.attrPoints ?? 0));
        if (p.attrs && typeof p.attrs === 'object') for (const k of ['might', 'agi', 'int', 'vit', 'spr'] as const) save.attrs[k] = Math.floor(num(p.attrs[k], 0, 100_000, save.attrs[k] ?? 0));
        if (p.lineId === null || (typeof p.lineId === 'string' && jobLine(p.lineId))) save.lineId = p.lineId;
        if (p.tier !== undefined) save.tier = Math.floor(num(p.tier, 0, 2, save.tier ?? 0));
        if (typeof p.name === 'string' && p.name.trim().length >= 1 && p.name.length <= 24) {
          const nm = p.name.trim();
          if (hasProfanity(nm)) return fail('That name is not allowed. Choose another name.', 400);
          save.name = nm;
        }
        if (p.pos && typeof p.pos === 'object') {
          const x = num(p.pos.x, -6100, 6100, save.pos?.x ?? 0), z = num(p.pos.z, -7600, 7600, save.pos?.z ?? 0);
          save.pos = { x, y: save.pos?.y ?? 0, z, yaw: num(save.pos?.yaw, -10, 10, 0) };
          save.flags['pos_continent'] = Math.floor(num(p.pos.continent, 0,8, Number(save.flags?.pos_continent ?? 0)));
        }
        if (typeof p.hp === 'number' && Number.isFinite(p.hp)) save.hp = Math.max(0, Math.floor(p.hp));
        if (typeof p.playTime === 'number') save.playTime = Math.max(0, Math.floor(p.playTime));
        if (Array.isArray(p.quests)) save.quests = p.quests.slice(0, 400).map((q: any) => ({ id: String(q.id ?? '').slice(0, 64), progress: Math.max(0, Math.floor(Number(q.progress) || 0)), done: !!q.done, claimed: !!q.claimed }));
        if (Array.isArray(p.clearedDungeons)) save.clearedDungeons = [...new Set<string>(p.clearedDungeons.map((s: any) => String(s).slice(0, 64)))].slice(0, 500);
        if (Array.isArray(p.visitedTowns)) save.visitedTowns = [...new Set<string>(p.visitedTowns.map((s: any) => String(s).slice(0, 64)))].slice(0, 64);
        if (p.flags && typeof p.flags === 'object') { const out: Record<string, number> = {}; let n = 0; for (const [k, v] of Object.entries(p.flags)) { if (n++ > 400) break; if (typeof v === 'number' && Number.isFinite(v)) out[String(k).slice(0, 64)] = v; } save.flags = { ...(save.flags ?? {}), ...out }; }
        if (p.settings && typeof p.settings === 'object') save.settings = { ...save.settings, quality: ['low', 'medium', 'high', 'ultra'].includes(p.settings.quality) ? p.settings.quality : save.settings.quality, volume: num(p.settings.volume, 0, 1, save.settings.volume), sensitivity: num(p.settings.sensitivity, 0.2, 5, save.settings.sensitivity), showPerf: !!p.settings.showPerf, showGear: p.settings.showGear === undefined ? save.settings.showGear !== false : !!p.settings.showGear };
        storeSaveJson(accountId, save);
        return { ok: true, save: snapshot(save, accountId) };
      }
      case 'questEvent': {
        const r = applyQuestEvent(save, accountId, accountName, String(action.event ?? ''), String(action.target ?? ''), Number(action.amount) || 1);
        if (!r.ok) return { ok: false, message: r.message ?? 'Quest event refused.', status: 200 };
        return finish(r.completed.length ? `Quest complete: ${r.completed.length} quest${r.completed.length > 1 ? 's' : ''}.` : undefined, { completed: r.completed });
      }
      case 'questClaim': {
        const kind = action.list === 'guild' ? 'guild' : action.list === 'bounty' ? 'bounty' : 'daily';
        const r = claimDaily(save, accountId, accountName, kind, Math.floor(Number(action.index)));
        if (!r.ok) return fail(r.message);
        return finish(r.message);
      }
      case 'gainXp': {
        const amount = Math.floor(Number(action.amount) || 0); const reason = String(action.reason ?? 'unknown').slice(0, 20);
        const g = guard.checkXp(accountName, amount, reason, levelOf(save));
        if (!g.ok) return { ok: false, message: 'Titan Guard rejected the XP claim.' };
        const bonus = guildBonus(accountId);
        const res = grantXp(save, Math.round(amount * (1 + bonus)));
        return finish(undefined, { levelsGained: res.levelsGained, level: res.newLevel, guildBonus: bonus });
      }
      case 'eventClaim': {
        const r = claimEventPrize(save, accountId, accountName, String(action.key ?? ''));
        if (!r.ok) return fail(r.message);
        return finish(r.message);
      }
      case 'guildCreate': {
        const before = guildOf(accountId);
        if (before) return fail('You already belong to a guild.');
        const cost = 50000n; if (coinsOf(save) < cost) return fail('Founding a guild costs 50,000 Omega Coins.');
        const r = createGuild(accountId, save.name, accountName, String(action.name ?? ''), levelOf(save));
        if (!r.ok) return fail(r.message);
        save.coins = (coinsOf(save) - cost).toString();
        (save as any).guildId = guildOf(accountId)?.id ?? null;
        return finish(r.message);
      }
      case 'guildSetMotd': {
        const r = setGuildMotd(accountId, String(action.motd ?? ''));
        return r.ok ? finish(r.message) : fail(r.message);
      }
      case 'siegeAttack': {
        const r = attackCitadel(accountId, accountName, Math.floor(Number(action.continent)), levelOf(save));
        return r.ok ? finish(r.message) : fail(r.message);
      }
      case 'setCitadelTax': {
        const r = setCitadelTax(accountId, Math.floor(Number(action.continent)), Number(action.tax));
        return r.ok ? finish(r.message) : fail(r.message);
      }
      case 'walletBuy': {
        // Spend premium wallet credit (demo coupons and contest credit) on a premium item.
        const kind = String(action.kind ?? ''); const id = String(action.id ?? '');
        const priceUsd = kind === 'pet' ? 1000 : kind === 'mount' ? 2500 : kind === 'fashion' ? 1500 : kind === 'boost' ? 200 : 0;
        if (!priceUsd) return deny('premium_claim', 'Unknown premium item.');
        const ext = ensureExt(save);
        if (ext.walletCents < priceUsd) return fail(`Premium wallet credit is $${(ext.walletCents / 100).toFixed(2)}; this item costs $${(priceUsd / 100).toFixed(2)}.`);
        const r = grantPremium(save, kind as any, id, items);
        if (!r.ok) return fail(r.message);
        ext.walletCents -= priceUsd;
        if (kind === 'pet' && save.trial?.petId === id) save.trial.petId = null;
        if (kind === 'fashion' && save.trial?.fashionId === id) save.trial.fashionId = null;
        return finish(`${r.message} Paid $${(priceUsd / 100).toFixed(2)} from your premium wallet credit.`, { premium: true });
      }
      default:
        return deny('asset_claim', `Unknown action "${type.slice(0, 24)}".`, 400);
    }
  });
}

/** The asset + progress snapshot sent to the client. */
export function snapshot(save: PlayerSave, accountId = 0): any {
  return {
    name: save.name, xp: save.xp, level: levelOf(save), lineId: save.lineId, tier: save.tier, rebirths: save.rebirths,
    attrs: save.attrs, attrPoints: save.attrPoints, hp: save.hp, mp: save.mp, pos: save.pos,
    quests: save.quests, clearedDungeons: save.clearedDungeons, visitedTowns: save.visitedTowns, flags: save.flags, settings: save.settings,
    playTime: save.playTime, bossKills: save.bossKills ?? {},
    inventory: save.inventory, equipment: save.equipment, bank: save.bank, coins: save.coins, diamonds: save.diamonds,
    pets: save.pets, mounts: save.mounts, activePet: save.activePet, activeMount: save.activeMount, mountActive: save.mountActive,
    fashions: save.fashions, activeFashion: save.activeFashion, trial: save.trial, itemAmpUntil: save.itemAmpUntil,
    guildhouse: save.guildhouse, mail: accountId ? listMail(accountId) : (save.mail ?? []),
    questExt: (save as any).questExt ?? { main: {}, walletCents: 0 },
    walletCents: Number(((save as any).questExt?.walletCents ?? 0)),
    guildId: (save as any).guildId ?? null,
    guild: guildOf(accountId), citadels: citadelOwners(), siege: siegeState()
  };
}

/** Marks a fresh premium claim as used; used by the premium grant check. */
export function recordPremiumGrant(save: PlayerSave): void { storeSaveJsonAfterPremium(save); }
function storeSaveJsonAfterPremium(_save: PlayerSave): void { /* handled inside applyAction */ }
export { makeUid, logGuard };
