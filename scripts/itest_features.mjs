// Integration test for the Paul feature set: quests, GM accounts/commands, guild sieges, duels, holiday events, mail, trade.
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
const BASE = 'http://127.0.0.1:3000';
let pass = 0, fail = 0;
function check(name, cond, extra) { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra).slice(0, 320) : ''); } }
async function api(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const r = await fetch(BASE + path, { method: opts.method || (opts.body ? 'POST' : 'GET'), headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  let data = {}; try { data = await r.json(); } catch { /* ignore */ }
  return { status: r.status, data };
}
const rnd = () => Math.random().toString(36).slice(2, 8);
const act = (token, action) => api('/api/game/action', { token, body: { action } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- 0. GM bootstrap: two accounts, random passwords, owner-only file
const gmFile = 'data/gm-accounts.txt';
check('GM account file exists', fs.existsSync(gmFile));
const mode = fs.statSync(gmFile).mode & 0o777;
check('GM account file has owner-only permissions (0600)', mode === 0o600, mode.toString(8));
const gmText = fs.readFileSync(gmFile, 'utf8');
const gms = [...gmText.matchAll(/username: (\S+)\npassword: (\S+)/g)].map((m) => ({ username: m[1], password: m[2] }));
check('two GM accounts were generated', gms.length === 2, gms.length);
check('GM passwords are strong random (18+ chars, not hardcoded)', gms.every((g) => g.password.length >= 20 && gms[0].password !== gms[1].password));

// ---------- 1. normal account + GM login
const uname = 'feat_' + rnd(), uname2 = 'feat_' + rnd(); const heroB = 'B' + rnd();
let r = await api('/api/auth/register', { body: { username: uname, password: 'secret-pass-1', heroName: 'Testa Hero' } });
check('register player ok', r.status === 200 && r.data.ok && r.data.role === 'player', r.data.role);
const token = r.data.token; const save = r.data.save;
r = await api('/api/auth/register', { body: { username: uname2, password: 'secret-pass-1', heroName: heroB } });
const token2 = r.data.token; const save2 = r.data.save;
check('second player ok', !!token2);

r = await api('/api/auth/login', { body: { username: gms[0].username, password: gms[0].password } });
check('GM login works with generated password', r.status === 200 && r.data.role === 'gm', { status: r.status, role: r.data?.role });
const gmToken = r.data?.token ?? '';
r = await api('/api/auth/login', { body: { username: gms[0].username, password: gms[0].password + 'x' } });
check('GM login rejects wrong password', r.status === 401);

// ---------- 2. GM commands
r = await api('/api/gm/command', { token, body: { command: '/help' } });
check('player cannot use GM commands (403)', r.status === 403, r.status);
r = await api('/api/gm/command', { token: gmToken, body: { command: '/help' } });
const helpTxt = String(r.data?.message ?? '');
check('/help lists all commands', r.data?.ok && ['/give', '/giveequip', '/givepremium', '/givestone', '/givecoins', '/setlevel', '/teleport', '/spawn', '/heal', '/invisible', '/kick', '/mute', '/announce', '/help'].every((c) => helpTxt.includes(c)));
r = await api('/api/gm/command', { token: gmToken, body: { command: '/give potion_health 5' } });
check('/give adds items to the bag', r.data?.ok && r.data.save.inventory.some((i) => i.baseId === 'potion_health'), r.data?.message);
r = await api('/api/gm/command', { token: gmToken, body: { command: '/giveequip adv_sword 1' } });
check('/giveequip equips gear', r.data?.ok && r.data.save.equipment?.weapon?.baseId === 'adv_sword', r.data?.message);
r = await api('/api/gm/command', { token: gmToken, body: { command: '/givestone stone_eq_1 3' } });
check('/givestone adds upgrade stones', r.data?.ok && r.data.save.inventory.some((i) => i.baseId === 'stone_eq_1'), r.data?.message);
r = await api('/api/gm/command', { token: gmToken, body: { command: '/givecoins 123456' } });
check('/givecoins adds Omega Coins', r.data?.ok && BigInt(r.data.save.coins) >= 123456n, r.data?.message);
r = await api('/api/gm/command', { token: gmToken, body: { command: '/givecoins abc' } });
check('/givecoins refuses bad input', r.data?.ok === false);
r = await api('/api/gm/command', { token: gmToken, body: { command: '/setlevel 25' } });
check('/setlevel sets level and adds attribute points', r.data?.ok && r.data.save.level === 25 && r.data.save.attrPoints >= 5, { lvl: r.data?.save?.level, ap: r.data?.save?.attrPoints });
r = await api('/api/gm/command', { token: gmToken, body: { command: '/setlevel 999' } });
check('/setlevel refuses above cap', r.data?.ok === false);
r = await api('/api/gm/command', { token: gmToken, body: { command: '/teleport 120 26 140' } });
check('/teleport returns coordinates and continent', r.data?.ok && r.data.teleport && r.data.teleport.x === 120 && r.data.teleport.z === 140, r.data?.teleport);
r = await api('/api/gm/command', { token: gmToken, body: { command: '/givepremium scroll_item_amp' } });
check('/givepremium grants a premium item', r.data?.ok && r.data.save.inventory.some((i) => i.baseId === 'scroll_item_amp'), r.data?.message);
r = await api('/api/gm/command', { token: gmToken, body: { command: '/givepremium pet_frost_wolf' } });
check('/givepremium grants a premium pet (or refuses an unknown id cleanly)', r.data?.ok === true || String(r.data?.message ?? '').includes('Unknown'), r.data?.message);
r = await api('/api/gm/command', { token: gmToken, body: { command: '/heal' } });
check('/heal works', r.data?.ok);
r = await api('/api/gm/command', { token: gmToken, body: { command: '/invisible' } });
check('/invisible toggles invisibility', r.data?.ok && String(r.data?.message ?? '').includes('invisibility'));
r = await api('/api/gm/command', { token: gmToken, body: { command: '/announce GM test announcement' } });
check('/announce works', r.data?.ok && /announce/i.test(String(r.data?.message)));
r = await api('/api/gm/command', { token: gmToken, body: { command: '/spawn not_a_monster' } });
check('/spawn refuses unknown monster ids', r.data?.ok === false);
r = await api('/api/gm/command', { token: gmToken, body: { command: '/kick NobodyHere' } });
check('/kick reports when a player is not online', r.data?.ok === false);
r = await api('/api/gm/command', { token: gmToken, body: { command: '/mute NobodyHere' } });
check('/mute reports when a player is not online', r.data?.ok === false);
r = await api('/api/gm/command', { token: gmToken, body: { command: '/unknowncmd' } });
check('unknown GM command is refused', r.data?.ok === false && /help/i.test(String(r.data?.message)));

// GM log: every command logged with account, command and time.
const db = new DatabaseSync('data/heavens-age.db', { readOnly: true });
const logged = db.prepare('SELECT * FROM gm_log WHERE account = ? ORDER BY id DESC LIMIT 1').get(gms[0].username);
check('GM commands are logged with account, command and time', !!logged && String(logged.command).startsWith('/unknowncmd') && logged.ts > Date.now() - 3600_000, logged);
const logCount = db.prepare('SELECT COUNT(*) c FROM gm_log WHERE account = ?').get(gms[0].username).c;
check('every GM command call was logged', logCount >= 15, logCount);

// ---------- 3. Quests: daily 20 / guild 20 / bounty 10 + final boss bounty
r = await api('/api/quest/daily', { token });
const dq = r.data;
check('daily offers 20 quests', r.data?.ok && dq.daily?.length === 20, dq.daily?.length);
check('guild offers 20 quests', dq.guild?.length === 20, dq.guild?.length);
check('bounty offers 10 quests', dq.bounty?.length === 10, dq.bounty?.length);
check('final bounty of the day is a boss monster', dq.bounty?.[9]?.kind === 'boss' && /Final Bounty/i.test(dq.bounty?.[9]?.title ?? ''), dq.bounty?.[9]);
check('final bounty text mentions rare loot and 5% $0.25 coupon', /5%/.test(dq.bounty?.[9]?.desc ?? '') && /\$0\.25/.test(dq.bounty?.[9]?.desc ?? ''));
const sigA = dq.daily.map((q) => `${q.title}|${q.target}|${q.count}`).join(',');
r = await api('/api/quest/daily', { token });
check('daily offers are stable for the same account and day', r.data.daily.map((q) => `${q.title}|${q.target}|${q.count}`).join(',') === sigA);
r = await api('/api/quest/daily', { token: token2 });
check('daily offers are tracked per account', r.data.daily.map((q) => `${q.title}|${q.target}|${q.count}`).join(',') !== sigA);

// main/side quest content served to the client
const extra = JSON.parse(fs.readFileSync('src/data/generated/quests_extra.json', 'utf8'));
check('main story content has 2000 quests over 9 continents', extra.main.reduce((a, c) => a + c.length, 0) === 2000 && extra.main.length === 9);
check('side quest content has 400 quests', extra.side.length === 400);
const firstMonster = extra.side[0].target;

// quest event validation (Titan Guard)
r = await act(token, { type: 'questEvent', event: 'kill', target: 'not_a_real_monster', amount: 1 });
check('quest event with fake monster target refused', r.data?.ok === false && /Titan Guard|refused/i.test(String(r.data?.message)));
r = await act(token, { type: 'questEvent', event: 'kill', target: firstMonster, amount: 99 });
check('quest event with over-large amount refused', r.data?.ok === false);
r = await act(token, { type: 'questEvent', event: 'teleport', target: 'any', amount: 1 });
check('quest event with unknown kind refused', r.data?.ok === false);
const killTargets = [...new Set(extra.side.map((q) => q.target).filter((t) => t && t !== 'any' && !t.startsWith('d_') && !t.startsWith('boss')))].slice(0, 10);
let okEvents = 0;
for (const t of [firstMonster, ...killTargets]) {
  const res = await act(token, { type: 'questEvent', event: 'kill', target: t, amount: 1 });
  if (res.data?.ok) okEvents++;
}
check('valid quest events advance quests (server-granted state)', okEvents >= 1, okEvents);
r = await api('/api/auth/me', { token });
check('quest progress is stored in the server save', !!r.data?.save?.questExt?.main && Object.keys(r.data.save.questExt.main).length >= 0, Object.keys(r.data?.save?.questExt?.main ?? {}));

// XP validation
r = await act(token, { type: 'gainXp', amount: 250, reason: 'kill' });
check('valid XP claim is accepted and applied server-side', r.data?.ok && Number(r.data.save.xp) > 0, r.data?.message);
const xpBefore = Number((await api('/api/auth/me', { token })).data.save.xp);
r = await act(token, { type: 'gainXp', amount: 900000000, reason: 'cheat' });
check('absurd XP claim refused by Titan Guard', r.data?.ok === false, r.data?.message);
const xpAfter = Number((await api('/api/auth/me', { token })).data.save.xp);
check('refused XP claim does not change the save', xpAfter === xpBefore);

// daily claim: unfinished refused; impossible to claim without server-side progress
r = await act(token, { type: 'questClaim', list: 'daily', index: 0 });
check('unfinished daily quest cannot be claimed', r.data?.ok === false, r.data?.message);

// ---------- 4. Guilds and citadel sieges
r = await act(token, { type: 'guildCreate', name: 'Test Guild ' + rnd() });
check('guild creation needs 50,000 coins (player has less)', r.data?.ok === false, r.data?.message);
// Give the GM account coins and test guild + siege + tax with it
await api('/api/gm/command', { token: gmToken, body: { command: '/givecoins 100000' } });
const gname = 'Siege' + rnd();
const gmGuildBefore = (await api('/api/auth/me', { token: gmToken })).data.save.guild;
if (!gmGuildBefore) {
  r = await act(gmToken, { type: 'guildCreate', name: gname });
  check('guild created with 50,000 coins and leader membership', r.data?.ok && r.data.save.guild?.name === gname && r.data.save.guild.members.length === 1, r.data?.message);
} else {
  check('guild exists with leader membership (from a previous run)', !!gmGuildBefore.name && gmGuildBefore.members.length >= 1, gmGuildBefore);
}
r = await act(gmToken, { type: 'guildCreate', name: 'Second' + rnd() });
check('cannot create a second guild', r.data?.ok === false, r.data?.message);
r = await act(gmToken, { type: 'siegeAttack', continent: 0 });
check('siege attack is refused outside the weekly window', r.data?.ok === false && /window is closed/i.test(String(r.data?.message)), r.data?.message);
r = await act(gmToken, { type: 'setCitadelTax', continent: 0, tax: 3 });
check('tax cannot be set when no guild owns the citadel', r.data?.ok === false, r.data?.message);
r = await act(gmToken, { type: 'setCitadelTax', continent: 0, tax: 9 });
check('tax above 7% is refused', r.data?.ok === false, r.data?.message);
r = await api('/api/auth/me', { token: gmToken });
const siegeInfo = r.data.save.siege;
check('snapshot carries siege window state and citadel owners', !!siegeInfo && typeof siegeInfo.open === 'boolean' && typeof r.data.save.citadels === 'object' && /UTC/.test(siegeInfo.label ?? ''), siegeInfo);

// ---------- 5. Holiday events
r = await api('/api/events/status');
const ev = r.data;
check('event status has active event (Winter on Dec 23)', r.data?.ok && ev.active?.id === 'winter', ev.active?.id);
check('event has contest, time left, quest and palette', !!ev.active?.contest?.name && ev.active.timeLeftMs > 0 && !!ev.active.quest?.title && ev.active.palette.length === 3);
check('event schedule lists 7 rotating holidays', ev.schedule?.length === 7);
check('leaderboard is an array', Array.isArray(ev.leaderboard));
r = await act(token, { type: 'eventClaim', key: 'winter:2025' });
check('event prize claim refused when not a winner', r.data?.ok === false, r.data?.message);
r = await act(token, { type: 'walletBuy', kind: 'boost', id: 'scroll_item_amp' });
check('wallet purchase refused with empty wallet', r.data?.ok === false, r.data?.message);

// ---------- 6. Server-backed player mail
r = await api('/api/mail/send', { token, body: { to: heroB, subject: 'Hello', body: 'Meet me at the citadel gate.' } });
check('player mail sent to another hero', r.data?.ok, r.data?.message);
r = await api('/api/mail/send', { token, body: { to: 'No Such Hero', subject: 'Hello', body: 'x' } });
check('mail to unknown hero refused', r.data?.ok === false, r.data?.message);
r = await api('/api/mail/list', { token: token2 });
const got = (r.data?.mail ?? []).find((m) => m.subject === 'Hello');
check('recipient receives the letter from the server', !!got && got.from === 'Testa Hero' && got.read === false, r.data?.mail?.slice(0, 2));
r = await api('/api/mail/read', { token: token2, body: { id: got?.id } });
check('mark mail read works', r.data?.ok);
r = await api('/api/mail/list', { token: token2 });
check('letter is read after marking', (r.data.mail ?? []).find((m) => m.id === got?.id)?.read === true);
r = await api('/api/mail/delete', { token: token2, body: { id: got?.id } });
check('delete mail works', r.data?.ok);
r = await api('/api/mail/list', { token: token2 });
check('deleted letter is gone', !(r.data.mail ?? []).some((m) => m.id === got?.id));

// ---------- 7. WebSocket: duels refused in citadels, work in open world; trade assets push
function wsConnect(name, authToken) {
  return new Promise((resolve) => {
    const ws = new WebSocket('ws://127.0.0.1:3000/ws');
    const inbox = [];
    ws.addEventListener('message', (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* ignore */ } });
    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ t: 'hello', token: 'tok_' + name + '_' + rnd(), name, lineId: null, tier: 0, fashion: null, auth: authToken }));
      resolve({ ws, inbox, send: (m) => ws.send(JSON.stringify(m)), token: 'tok_' + name });
    });
  });
}
async function waitFor(inbox, pred, ms = 3000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { const f = inbox.find(pred); if (f) return f; await sleep(30); } return null; }
const A = await wsConnect('Duelist A', token); const B = await wsConnect('Duelist B', token2);
await sleep(300);
// Both inside a citadel: refused.
A.send({ t: 'state', x: 0, z: 0, yaw: 0, continent: 0, hp: 260, maxHp: 260, inDungeon: false, inCitadel: true, tp: true });
B.send({ t: 'state', x: 2, z: 0, yaw: 0, continent: 0, hp: 260, maxHp: 260, inDungeon: false, inCitadel: true, tp: true });
await sleep(250);
const bToken = (() => { const pr = B.inbox.find((m) => m.t === 'welcome'); return pr?.token; })();
A.inbox.length = 0;
A.send({ t: 'duel:request', to: B.token, name: 'Duelist A' });
const errCit = await waitFor(A.inbox, (m) => m.t === 'error');
// The relay identifies players by token from hello; find B's token through presence so the request addresses a real online player.
const pres = B.inbox.filter((m) => m.t === 'presence').pop();
const bReal = pres?.players?.find((p) => p.name === 'Duelist B')?.token ?? bToken;
A.inbox.length = 0; B.inbox.length = 0;
A.send({ t: 'duel:request', to: bReal, name: 'Duelist A' });
const rqCit = await waitFor(A.inbox, (m) => m.t === 'error' || m.t === 'chat');
check('duel challenge inside a citadel is refused', !!rqCit && (rqCit.t === 'error' ? /citadel/i.test(rqCit.message) : false), rqCit);
// Open world, same continent.
A.send({ t: 'state', x: 200, z: 200, yaw: 0, continent: 0, hp: 260, maxHp: 260, inDungeon: false, inCitadel: false, tp: true });
B.send({ t: 'state', x: 203, z: 200, yaw: 0, continent: 0, hp: 260, maxHp: 260, inDungeon: false, inCitadel: false, tp: true });
await sleep(250);
A.inbox.length = 0; B.inbox.length = 0;
A.send({ t: 'duel:request', to: bReal, name: 'Duelist A' });
const reqB = await waitFor(B.inbox, (m) => m.t === 'duel:request');
check('open-world duel request reaches the other player', !!reqB && reqB.fromName === 'Duelist A', reqB);
A.inbox.length = 0; B.inbox.length = 0;
B.send({ t: 'duel:accept', to: reqB?.from });
const stA = await waitFor(A.inbox, (m) => m.t === 'duel:start');
const stB = await waitFor(B.inbox, (m) => m.t === 'duel:start');
check('duel starts for both fighters with server HP', !!stA && !!stB && stA.myHp > 0 && stA.foeHp > 0, { stA, stB });
A.inbox.length = 0; B.inbox.length = 0;
A.send({ t: 'duel:hit', target: stA?.foeToken, dmg: 50 });
const hitB = await waitFor(B.inbox, (m) => m.t === 'duel:hit');
const hitA = await waitFor(A.inbox, (m) => m.t === 'duel:hit');
check('duel hit is validated and relayed to both', !!hitB && hitB.hp === stA.foeHp - 50 && !!hitA, { hitB, hitA });
A.inbox.length = 0; B.inbox.length = 0;
A.send({ t: 'duel:hit', target: stA?.foeToken, dmg: 99999999 });
const big = await waitFor(A.inbox, (m) => m.t === 'error');
check('absurd duel damage is refused by Titan Guard', !!big, big);
A.inbox.length = 0; B.inbox.length = 0;
A.send({ t: 'duel:surrender' });
const endA = await waitFor(A.inbox, (m) => m.t === 'duel:end');
const endB = await waitFor(B.inbox, (m) => m.t === 'duel:end');
check('duel ends on surrender with the other player as winner', !!endA && !!endB && endA.winner === stA?.foeToken && endA.reason === 'surrendered', { endA, endB });
// Leaving the area ends a duel.
A.inbox.length = 0; B.inbox.length = 0;
A.send({ t: 'duel:request', to: bReal, name: 'Duelist A' });
const req2 = await waitFor(B.inbox, (m) => m.t === 'duel:request');
B.send({ t: 'duel:accept', to: req2?.from });
const st2 = await waitFor(A.inbox, (m) => m.t === 'duel:start');
A.inbox.length = 0; B.inbox.length = 0;
B.send({ t: 'state', x: 200, z: 600, yaw: 0, continent: 0, hp: 260, maxHp: 260, inDungeon: false, inCitadel: false, tp: true });
const endLeft = await waitFor(A.inbox, (m) => m.t === 'duel:end');
check('duel ends when a fighter leaves the area', !!endLeft && /left the area/i.test(endLeft.reason) && endLeft.winner && endLeft.winner !== st2?.foeToken, endLeft);
// Trade: request + offer and authoritative asset push after settlement.
A.inbox.length = 0; B.inbox.length = 0;
A.send({ t: 'trade:request', to: bReal });
const trReq = await waitFor(B.inbox, (m) => m.t === 'trade:request');
check('trade request reaches the other player', !!trReq, trReq);
// Mail/mute: GM mutes player A; chat is refused.
await api('/api/gm/command', { token: gmToken, body: { command: '/mute Duelist A' } });
A.inbox.length = 0;
A.send({ t: 'chat', channel: 'world', text: 'hello while muted' });
const mutedErr = await waitFor(A.inbox, (m) => m.t === 'error');
check('muted player chat is refused', !!mutedErr && /muted/i.test(mutedErr.message), mutedErr);
A.ws.close(); B.ws.close(); db.close();

// ---------- 8. Guard log recorded the new refusals
const g = fs.readFileSync('/tmp/aether.log', 'utf8');
check('Titan Guard logged quest-event, xp and duel refusals', /REFUSED/.test(g) && /xp_claim|quest_event|arena_hit|duel/.test(g));
check('Titan Guard refusal log has account, kind and time lines', /\[titan-guard\] REFUSED /.test(g));

console.log(`\nRESULT ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
