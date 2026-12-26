// Piece 2 server-side and validation fixes: guest daily offers, year-round event calendar, main-story gate,
// sell error text, profanity filter on register/rename, and mail ownership checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ha-piece2-'));
process.env.HEAVENS_AGE_DATA_DIR = tmp;
delete process.env.DATABASE_PATH;
delete process.env.HEAVENS_AGE_DB;

import { EVENTS, activeEvent, isEventLive, EVENT_PRIZES, EVENT_PRIZE_OMEGA } from '../shared/events';
import { xpForLevel } from '../shared/constants';

async function callApi(pathname: string, method: 'GET' | 'POST' = 'GET', body: any = {}, token: string | null = null): Promise<{ status: number; body: any }> {
  const { handleAuthApi } = await import('../server/api');
  const url = new URL('http://localhost' + pathname);
  let status = 0; let payload: any = null;
  const req: any = { method, headers: token ? { authorization: `Bearer ${token}` } : {}, url: pathname };
  const res: any = {
    writeHead: (code: number) => { status = code; },
    end: (s?: string) => { try { payload = s ? JSON.parse(String(s)) : null; } catch { payload = s; } }
  };
  const json = (_res: any, code: number, data: any) => { status = code; payload = data; };
  await handleAuthApi(req, res, url, body, json, 0);
  return { status, body: payload };
}

test('event calendar: every day is covered by exactly one event, holiday events and prizes stay intact', () => {
  assert.equal(EVENTS.length, 11);
  assert.equal(EVENT_PRIZES.length, 3);
  assert.equal(EVENT_PRIZE_OMEGA, 20_000_000_000n);
  let free = 0; let overlaps = 0; let days = 0;
  for (let y = 2024; y <= 2028; y++) {
    for (let m = 1; m <= 12; m++) {
      for (let d = 1; d <= 31; d++) {
        const date = new Date(Date.UTC(y, m - 1, d, 12));
        if (date.getUTCMonth() !== m - 1) continue;
        days++;
        const live = EVENTS.filter((e) => isEventLive(e, date));
        if (live.length === 0) free++;
        if (live.length > 1) overlaps++;
        assert.equal(activeEvent(date)?.id ?? null, live[0]?.id ?? null);
      }
    }
  }
  assert.equal(free, 0, `calendar has ${free} free days over ${days} scanned days`);
  assert.equal(overlaps, 0, 'events never overlap');
  for (const id of ['valentine', 'spring', 'founders', 'summer', 'midyear', 'starlight', 'harvest', 'halloween', 'firstfrost', 'winter', 'newyear']) {
    assert.ok(EVENTS.some((e) => e.id === id), `holiday event ${id} kept`);
  }
});

test('guest daily: no-session fetch returns 200 offers and guest daily state progresses and claims locally', async () => {
  const r = await callApi('/api/quest/daily?guest=1&level=7');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.ok, true); assert.equal(r.body.guest, true);
  assert.match(String(r.body.day), /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(r.body.daily.length, 20); assert.equal(r.body.guild.length, 20); assert.equal(r.body.bounty.length, 10);
  const first = r.body.daily[0];
  for (const key of ['id', 'title', 'desc', 'kind', 'target', 'count', 'xp', 'coins']) assert.ok(first[key] !== undefined, key);
  assert.equal(first.progress, 0); assert.equal(first.done, false); assert.equal(first.claimed, false);
  // Another signed-in-only endpoint still requires a session.
  const me = await callApi('/api/auth/me');
  assert.equal(me.status, 401);

  const gd = await import('../src/core/guestDaily');
  const day = '2026-12-26'; const now = Date.UTC(2026, 11, 26, 12);
  const store = gd.mergeGuestDaily(null, day, {
    daily: [{ id: 'daily:x:0', title: 'Daily: Wolf', desc: '', kind: 'kill', target: 'mon_1', count: 2, xp: 100, coins: 50, progress: 0, done: false, claimed: false }],
    guild: [], bounty: [{ id: 'bounty:x:0', title: 'Bounty: Boss', desc: '', kind: 'boss', target: 'wb_0_0', count: 1, xp: 300, coins: 200, progress: 0, done: false, claimed: false }]
  });
  const notYet = gd.takeGuestDaily(store, 'daily', 0, now);
  assert.equal(notYet.ok, false); assert.match(notYet.message, /not finished/i);
  assert.equal(gd.progressGuestDaily(store, 'kill', 'mon_1', 1, now), true);
  assert.equal(store.daily[0].progress, 1); assert.equal(store.daily[0].done, false);
  assert.equal(gd.progressGuestDaily(store, 'kill', 'mon_1', 1, now), true);
  assert.equal(store.daily[0].done, true);
  const claim = gd.takeGuestDaily(store, 'daily', 0, now);
  assert.equal(claim.ok, true); assert.equal(claim.item?.coins, 50); assert.equal(store.daily[0].claimed, true);
  assert.equal(gd.takeGuestDaily(store, 'daily', 0, now).ok, false, 'no double claim');
  assert.equal(gd.mergeGuestDaily(store, day, { daily: [], guild: [], bounty: [] }), store, 'same-day progress is kept');
  const tomorrow = gd.mergeGuestDaily(store, '2026-12-27', { daily: [], guild: [], bounty: [] });
  assert.equal(tomorrow.day, '2026-12-27');
});

test('main story gate: next continent is locked until the previous chain ends, then a normal player walks past it', async () => {
  const quests = await import('../server/quests');
  const { mainQuests } = await import('../server/content');
  const { newSave } = await import('../src/systems/save');
  const save: any = newSave('Story Walker');
  save.lineId = 'mercenary'; save.tier = 0; save.xp = xpForLevel(30);
  save.questExt = { main: {}, walletCents: 0 };
  let n = 0;
  const event = (q: any) => quests.applyQuestEvent(save, 1, `story_walker_${n++}`, q.kind, q.target, 10);

  const chain0 = mainQuests[0], chain1 = mainQuests[1];
  assert.ok(chain0.length > 200 && chain1.length > 200);
  // Before finishing continent 0, continent 1 events must not advance.
  const blocked = event(chain1[0]);
  assert.equal(blocked.ok, true, JSON.stringify(blocked));
  assert.equal(Number(save.questExt.main[1] ?? 0), 0, 'continent 1 is gated behind continent 0');

  for (let i = 0; i < chain0.length; i++) {
    const r = event(chain0[i]);
    assert.equal(r.ok, true, `chain 0 step ${i}: ${JSON.stringify(r)}`);
    assert.equal(Number(save.questExt.main[0] ?? 0), i + 1, `chain 0 step ${i} advanced`);
  }
  assert.equal(Number(save.questExt.main[0]), chain0.length, 'continent 0 chain complete');
  assert.equal(Number(save.questExt.main[1] ?? 0), 0, 'continent 1 did not advance early');

  const unlocked = event(chain1[0]);
  assert.equal(unlocked.ok, true, JSON.stringify(unlocked));
  assert.equal(Number(save.questExt.main[1] ?? 0), 1, 'continent 1 advances after clearing the gate');
});

test('sell error: unknown uid returns Item not found, equipped returns Unequip, unsellable scroll keeps its message', async () => {
  const db = await import('../server/db');
  const { applyAction } = await import('../server/economy');
  const acc = db.createAccount('sell_test_user', 'secret-pass-1', null);
  const missing = applyAction(acc.id, acc.username, { type: 'sell', uid: 'missing_uid_123' });
  assert.equal(missing.ok, false);
  assert.equal(missing.message, 'Item not found.');
  const save = db.loadSaveJson(acc.id);
  const weapon = save.equipment.weapon;
  const equipped = applyAction(acc.id, acc.username, { type: 'sell', uid: weapon.uid });
  assert.equal(equipped.ok, false);
  assert.equal(equipped.message, 'Unequip the item first.');
  save.inventory.push({ uid: 'scroll_uid_1', baseId: 'scroll_item_amp', plus: 0, count: 1 });
  db.storeSaveJson(acc.id, save);
  const scroll = applyAction(acc.id, acc.username, { type: 'sell', uid: 'scroll_uid_1' });
  assert.equal(scroll.ok, false);
  assert.equal(scroll.message, 'The Scroll of Item Amp cannot be sold.');
});

test('profanity: profane hero name is refused on register and rename, normal names still work', async () => {
  const badReg = await callApi('/api/auth/register', 'POST', { username: 'prof_reg_1', password: 'secret-pass-1', heroName: 'Bad bitch' });
  assert.equal(badReg.status, 400, JSON.stringify(badReg.body));
  assert.equal(badReg.body.ok, false);
  assert.match(String(badReg.body.error), /not allowed/i);
  const okReg = await callApi('/api/auth/register', 'POST', { username: 'prof_reg_2', password: 'secret-pass-1', heroName: 'Clean Hero' });
  assert.equal(okReg.status, 200, JSON.stringify(okReg.body));
  const token = okReg.body.token;
  const badSync = await callApi('/api/game/sync', 'POST', { progress: { name: 'Bad bitch' } }, token);
  assert.equal(badSync.status, 400, JSON.stringify(badSync.body));
  assert.equal(badSync.body.ok, false);
  assert.match(String(badSync.body.message), /not allowed/i);
  const state1 = await callApi('/api/game/state', 'GET', {}, token);
  assert.equal(state1.body.save.name, 'Clean Hero', 'profane rename did not change the name');
  const goodSync = await callApi('/api/game/sync', 'POST', { progress: { name: 'Good Hero' } }, token);
  assert.equal(goodSync.status, 200, JSON.stringify(goodSync.body));
  const state2 = await callApi('/api/game/state', 'GET', {}, token);
  assert.equal(state2.body.save.name, 'Good Hero');
});

test('mail ownership: foreign mail id is refused for read and delete, own mail works', async () => {
  const regA = await callApi('/api/auth/register', 'POST', { username: 'mail_owner_a', password: 'secret-pass-1', heroName: 'Mail Owner' });
  const regB = await callApi('/api/auth/register', 'POST', { username: 'mail_owner_b', password: 'secret-pass-1', heroName: 'Mail Intruder' });
  assert.equal(regA.status, 200, JSON.stringify(regA.body));
  assert.equal(regB.status, 200, JSON.stringify(regB.body));
  const tokenA = regA.body.token, tokenB = regB.body.token;
  const mailId = regA.body.save.mail?.[0]?.id;
  assert.ok(Number.isInteger(mailId), 'welcome mail exists');
  for (const ep of ['/api/mail/read', '/api/mail/delete']) {
    const r = await callApi(ep, 'POST', { id: mailId }, tokenB);
    assert.equal(r.status, 404, `${ep}: ${JSON.stringify(r.body)}`);
    assert.equal(r.body.ok, false);
    assert.equal(r.body.error, 'Letter not found.');
  }
  const ownerList = await callApi('/api/mail/list', 'GET', {}, tokenA);
  assert.ok(ownerList.body.mail.some((m: any) => m.id === mailId && m.read === false), 'foreign attempts did not change the owner mail');
  const ownRead = await callApi('/api/mail/read', 'POST', { id: mailId }, tokenA);
  assert.equal(ownRead.status, 200); assert.equal(ownRead.body.ok, true);
  const ownDelete = await callApi('/api/mail/delete', 'POST', { id: mailId }, tokenA);
  assert.equal(ownDelete.status, 200); assert.equal(ownDelete.body.ok, true);
});

test.after(async () => {
  try { const db = await import('../server/db'); db.db?.close(); } catch { /* ignore */ }
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
});
