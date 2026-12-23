// Atomic player-to-player trade settlement. Both inventories and both coin purses change in one DB transaction or not at all.
import type { ItemInstance, PlayerSave } from '../shared/types';
import type { TradeItem } from '../shared/protocol';
import { INVENTORY_SIZE, BANK_SIZE } from '../shared/constants';
import { addToBag } from '../src/systems/inventory';
import { makeUid } from '../shared/rng';
import { dbAvailable, loadSaveJson, storeSaveJson, transaction } from './db';
import { items } from './economy';

function take(list: ItemInstance[], it: TradeItem): boolean {
  let need = it.count;
  // Prefer the exact uid the player offered so two identical items cannot be confused.
  if (it.uid) {
    const idx = list.findIndex((x) => x.uid === it.uid && x.baseId === it.baseId);
    if (idx < 0 || list[idx].count < need) return false;
    const x = list[idx];
    if (x.count === need) list.splice(idx, 1); else x.count -= need;
    return true;
  }
  for (let i = list.length - 1; i >= 0 && need > 0; i--) {
    const x = list[i];
    if (x.baseId !== it.baseId) continue;
    if (it.plus > 0 && x.plus !== it.plus) continue;
    const t = Math.min(x.count, need);
    x.count -= t; need -= t;
    if (x.count <= 0) list.splice(i, 1);
  }
  return need === 0;
}
function give(save: PlayerSave, it: TradeItem): boolean {
  const base = items.get(it.baseId); if (!base) return false;
  if (it.plus === 0) {
    const leftInv = addToBag(save.inventory, it.baseId, it.count, items, INVENTORY_SIZE);
    if (leftInv <= 0) return true;
    const leftBank = addToBag(save.bank, it.baseId, leftInv, items, BANK_SIZE);
    return leftBank <= 0;
  }
  for (let i = 0; i < it.count; i++) {
    const inst: ItemInstance = { uid: makeUid(), baseId: it.baseId, plus: it.plus, count: 1 };
    if (save.inventory.length < INVENTORY_SIZE) save.inventory.push(inst);
    else if (save.bank.length < BANK_SIZE) save.bank.push(inst);
    else return false;
  }
  return true;
}
function cleanOffer(raw: TradeItem[]): TradeItem[] {
  const out: TradeItem[] = [];
  for (const i of Array.isArray(raw) ? raw.slice(0, 12) : []) {
    const baseId = String(i?.baseId ?? ''); if (!items.has(baseId)) return [];
    const count = Math.max(1, Math.min(9999, Math.floor(Number(i?.count) || 1)));
    const plus = Math.max(0, Math.min(30, Math.floor(Number(i?.plus) || 0)));
    const uid = i?.uid ? String(i.uid).slice(0, 48) : undefined;
    out.push({ baseId, count, plus, uid });
  }
  return out;
}

export function settleTrade(accountA: number, accountB: number, rawA: TradeItem[], rawCoinsA: string, rawB: TradeItem[], rawCoinsB: string): { ok: boolean; message?: string; saveA?: any; saveB?: any } {
  if (!dbAvailable) return { ok: false, message: 'Trade needs the account database.' };
  if (accountA === accountB) return { ok: false, message: 'You cannot trade with yourself.' };
  const offerA = cleanOffer(rawA), offerB = cleanOffer(rawB);
  if (offerA.length !== (rawA?.length ?? 0) || offerB.length !== (rawB?.length ?? 0)) return { ok: false, message: 'Trade offer contains an unknown item.' };
  const cA = /^\d{1,12}$/.test(String(rawCoinsA || '0')) ? BigInt(String(rawCoinsA || '0')) : -1n;
  const cB = /^\d{1,12}$/.test(String(rawCoinsB || '0')) ? BigInt(String(rawCoinsB || '0')) : -1n;
  if (cA < 0n || cB < 0n) return { ok: false, message: 'Bad coin amount.' };
  try {
    return transaction(() => {
      const a = loadSaveJson(accountA) as PlayerSave | null, b = loadSaveJson(accountB) as PlayerSave | null;
      if (!a || !b) return { ok: false, message: 'One side has no save.' };
      const coinsA = BigInt(String(a.coins ?? '0')), coinsB = BigInt(String(b.coins ?? '0'));
      if (coinsA < cA) return { ok: false, message: 'Trader A does not have enough coins.' };
      if (coinsB < cB) return { ok: false, message: 'Trader B does not have enough coins.' };
      // Both sides must hold everything they offered before anything moves.
      for (const it of offerA) if (!take(a.inventory, it)) throw new Error('A does not own all offered items');
      for (const it of offerB) if (!take(b.inventory, it)) throw new Error('B does not own all offered items');
      for (const it of offerA) if (!give(b, it)) throw new Error('B has no room for the offered items');
      for (const it of offerB) if (!give(a, it)) throw new Error('A has no room for the offered items');
      a.coins = (coinsA - cA + cB).toString(); b.coins = (coinsB - cB + cA).toString();
      storeSaveJson(accountA, a); storeSaveJson(accountB, b);
      return { ok: true, saveA: a, saveB: b };
    });
  } catch (e: any) {
    return { ok: false, message: `Trade cancelled: ${e?.message ?? 'items or space missing'}. Nothing was moved.` };
  }
}
