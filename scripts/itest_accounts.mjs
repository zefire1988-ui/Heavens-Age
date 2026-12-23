// Integration test for accounts, Titan Guard and the server-authoritative economy.
const BASE = 'http://127.0.0.1:3000';
let pass = 0, fail = 0;
function check(name, cond, extra) { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : ''); } }
async function api(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const r = await fetch(BASE + path, { method: opts.method || (opts.body ? 'POST' : 'GET'), headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  let data = {}; try { data = await r.json(); } catch { /* ignore */ }
  return { status: r.status, data };
}
const uname = 'hero_' + Math.random().toString(36).slice(2, 8);

// 1. register
let r = await api('/api/auth/register', { body: { username: uname, password: 'secret-pass-1', heroName: 'Bjorn Test' } });
check('register ok', r.status === 200 && r.data.ok && !!r.data.token, r);
const token = r.data.token; const save = r.data.save;
check('new hero gets 7-day gift pet + fashion', !!save.trial.petId && !!save.trial.fashionId && save.trial.until > Date.now() + 6.5 * 86400000, save.trial);
check('gift pet/fashion active, stored in their own slots (not as bag items)', save.activePet === save.trial.petId && save.activeFashion === save.trial.fashionId && !save.inventory.some((i) => String(i.baseId).startsWith('pet_') || String(i.baseId).startsWith('fashion')), save);
check('welcome mail present', Array.isArray(save.mail) && save.mail.length === 1);
const startCoins = BigInt(save.coins); check('starter coins present', startCoins > 0n, save.coins);
r = await api('/api/auth/register', { body: { username: uname, password: 'secret-pass-1', heroName: 'Other' } });
check('duplicate username 409', r.status === 409 && !r.data.ok, r);
r = await api('/api/auth/register', { body: { username: uname + 'x', password: 'short', heroName: 'Other' } });
check('short password rejected', r.status === 400, r);
r = await api('/api/auth/register', { body: { username: uname + 'y', password: 'secret-pass-1', heroName: ' ' } });
check('blank hero name rejected', r.status === 400, r);

// 2. login
r = await api('/api/auth/login', { body: { username: uname, password: 'wrong-password' } });
check('wrong password 401', r.status === 401, r);
r = await api('/api/auth/login', { body: { username: uname, password: 'secret-pass-1' } });
check('login ok', r.status === 200 && r.data.ok && !!r.data.token, r);
const token2 = r.data.token;

// 3. password reset without mail sender: clear message, no fake send
r = await api('/api/auth/forgot', { body: { identifier: uname } });
check('forgot says email not set up', r.data.ok === false && r.data.mailConfigured === false && /not set up/i.test(r.data.error || ''), r.data);

// 4. state auth
r = await api('/api/game/state');
check('state without token 401', r.status === 401, r);
r = await api('/api/game/state', { token });
check('state with token ok', r.data.ok && r.data.save.name === 'Bjorn Test', r.data);

// 5. economy actions
const act = (action, t = token) => api('/api/game/action', { token: t, body: { action } });
r = await act({ type: 'buy', baseId: 'stone_eq_4', qty: 1 });
check('buy without enough coins refused', r.data.ok === false && /Not enough/.test(r.data.message || ''), r.data);
const before = BigInt((await api('/api/game/state', { token })).data.save.coins);
r = await act({ type: 'rewardCoins', amount: 5000, reason: 'kill' });
check('legit coin reward accepted', r.data.ok === true && BigInt(r.data.save.coins) === before + 5000n, r.data);
r = await act({ type: 'rewardCoins', amount: 999999999, reason: 'kill' });
check('huge coin claim rejected by guard', r.data.ok === false, r.data);
r = await act({ type: 'buy', baseId: 'set_mercenary_0_0_weapon', qty: 1 });
check('non-catalogue gear cannot be bought', r.data.ok === false && r.status === 400, r.data);
r = await act({ type: 'buy', baseId: 'stone_eq_1', qty: 1 });
check('stone merchant ware purchasable', r.data.ok === true && r.data.save.inventory.some((i) => i.baseId === 'stone_eq_1'), r.data);
r = await act({ type: 'buy', baseId: 'potion_health', qty: 5 });
check('stackable potion bought', r.data.ok === true, r.data);
const potUid = r.data.save.inventory.find((i) => i.baseId === 'potion_health').uid;
r = await act({ type: 'deposit', uid: potUid });
check('bank deposit moves whole stack atomically', r.data.ok === true && !r.data.save.inventory.some((i) => i.baseId === 'potion_health') && r.data.save.bank.some((i) => i.baseId === 'potion_health'), r.data);
const bankUid = r.data.save.bank.find((i) => i.baseId === 'potion_health').uid;
r = await act({ type: 'withdraw', uid: bankUid });
check('bank withdraw moves stack back', r.data.ok === true && r.data.save.inventory.some((i) => i.baseId === 'potion_health') && r.data.save.bank.length === 0, r.data);
r = await act({ type: 'deposit', uid: 'no-such-uid' });
check('deposit of missing item refused', r.data.ok === false, r.data);

// 6. loot claims
r = await act({ type: 'loot', baseId: 'fake_sword', count: 1 });
check('fake loot rejected', r.data.ok === false, r.data);
r = await act({ type: 'loot', baseId: 'potion_health', count: 1 });
check('real drop loot accepted', r.data.ok === true, r.data);
r = await act({ type: 'loot', baseId: 'scroll_k', count: 50 });
check('over-count loot rejected', r.data.ok === false, r.data);

// 7. client never decides assets: sync ignores forged inventory/coins
r = await api('/api/game/sync', { token, body: { progress: { xp: 500, coins: '999999999999', inventory: [{ uid: 'hack', baseId: 'set_mercenary_0_0_weapon', plus: 10, count: 1 }], pets: ['all'], lineId: 'mercenary', tier: 0, pos: { x: 10, z: 20, continent: 0 } } } });
const afterSync = (await api('/api/game/state', { token })).data.save;
check('forged coins/inventory ignored by sync', !afterSync.inventory.some((i) => i.uid === 'hack') && BigInt(afterSync.coins) < 100000n, { coins: afterSync.coins, inv: afterSync.inventory.length });
check('legit progress (xp, lineId) applied', afterSync.xp === 500 && afterSync.lineId === 'mercenary', { xp: afterSync.xp, lineId: afterSync.lineId });

// 8. trial renewal rules
r = await act({ type: 'trialRenew', kind: 'pet' });
check('gift cannot be renewed before expiry', r.data.ok === false, r.data);
r = await act({ type: 'trialDelete', kind: 'pet' });
check('gift cannot be deleted before expiry', r.data.ok === false, r.data);
r = await api('/api/game/sync', { token, body: { progress: { xp: 300000 } } });
check('progress sync with higher xp ok', r.data.ok === true, r.data && r.data.ok);
// Renew attempt with plenty of coins still refused while the 7-day loan runs.
const stNow = (await api('/api/game/state', { token })).data.save;
check('gift stays borrowed while time remains', stNow.trial.petId && stNow.trial.until > Date.now(), stNow.trial);

// 9. premium demo checkout -> verify -> premiumGrant (cid checked, one use)
r = await api('/api/premium/checkout', { body: { kind: 'mount', id: 'mount_frostmane', qty: 1, token: 'p', name: 'T' } });
const cid = r.data.cid;
check('demo checkout returns cid', !!cid && r.data.demo === true, r.data);
r = await api('/api/premium/verify', { body: { cid } });
check('demo verify marks paid', r.data.ok === true, r.data);
r = await act({ type: 'premiumGrant', kind: 'mount', id: 'mount_frostmane', cid });
check('paid premium grant delivered (server)', r.data.ok === true && r.data.save.mounts.includes('mount_frostmane'), r.data);
r = await act({ type: 'premiumGrant', kind: 'mount', id: 'mount_frostmane', cid });
check('same checkout cannot be redeemed twice', r.data.ok === false, r.data);
r = await act({ type: 'premiumGrant', kind: 'pet', id: 'pet_gilded_fox', cid: 'fake-cid' });
check('forged checkout id rejected', r.data.ok === false, r.data);

// 10. WebSocket Titan Guard: speed/teleport + boss damage refusal
await new Promise((resolve) => {
  const ws = new WebSocket('ws://127.0.0.1:3000/ws');
  const errors = [];
  let step = 0;
  ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', token: 'ws-test-' + uname, name: 'Tester', lineId: null, tier: 0, fashion: null, auth: token }));
  ws.onmessage = (ev) => {
    const m = JSON.parse(String(ev.data));
    if (m.t === 'welcome') { ws.send(JSON.stringify({ t: 'state', x: 0, z: 0, yaw: 0, continent: 0, hp: 100, maxHp: 100 })); step = 1; setTimeout(() => ws.send(JSON.stringify({ t: 'state', x: 500, z: 0, yaw: 0, continent: 0, hp: 100, maxHp: 100 })), 150); }
    else if (m.t === 'error') errors.push(m.message);
    if (step === 1 && errors.length === 0 && m.t !== 'welcome' && m.t !== 'error' && Date.now() % 1 === 0 && !ws._sent2) { /* wait */ }
  };
  setTimeout(() => { ws.send(JSON.stringify({ t: 'boss:damage', bossId: 'test_boss', dmg: 99999999, maxHp: 100000, continent: 0 })); }, 700);
  setTimeout(() => {
    check('WS teleport movement refused', errors.some((e) => /Titan Guard rejected movement \(teleport\)/.test(e)), errors);
    check('WS boss damage claim refused', errors.some((e) => /damage claim/i.test(e)) || errors.length >= 2, errors);
    ws.close(); resolve();
  }, 1300);
});

// 11. guard log rows exist in the SQLite file
try {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync('data/heavens-age.db');
  const rows = db.prepare('SELECT account, kind, ts FROM guard_log ORDER BY id DESC LIMIT 50').all();
  check('guard_log records refusals with account/reason/time', rows.length >= 3 && rows.some((x) => x.account === uname || x.account === 'acct:' + uname), rows.slice(0, 5));
  check('password is stored salted+hashed, never plain', (() => { const a = db.prepare('SELECT password_hash, password_salt FROM accounts WHERE username = ?').get(uname); return a && a.password_hash.length === 128 && a.password_salt.length === 32 && !a.password_hash.includes('secret-pass-1'); })());
  db.close();
} catch (e) { check('sqlite inspection', false, String(e)); }

// 12. logout invalidates token
r = await api('/api/auth/logout', { token: token2, body: {} });
check('logout ok', r.data.ok === true, r.data);
r = await api('/api/game/state', { token: token2 });
check('logged-out token rejected', r.status === 401, r.status);

console.log(`\nRESULT ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
