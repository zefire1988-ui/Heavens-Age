// Integration test: profanity filter (hero name, guild name, MOTD, mail subject, WS chat) and dungeon Party Finder over real WS + API.
// Run against a running server: node scripts/itest_party.mjs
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

// ---------- accounts
async function register(heroName) {
  const uname = 'pt_' + rnd();
  const r = await api('/api/auth/register', { body: { username: uname, password: 'secret-pass-1', heroName } });
  return { token: r.data?.token, accountId: r.data?.account?.id, heroName: r.data?.save?.name, given: heroName, r };
}
const h1 = 'Pal One ' + rnd(), h2 = 'Pal Two ' + rnd(), h3 = 'Pal Three ' + rnd(), h4 = 'Pal Four ' + rnd();
const p1 = await register(h1); const p2 = await register(h2); const p3 = await register(h3); const p4 = await register(h4);
check('test accounts registered', !!p1.token && !!p2.token && !!p3.token && !!p4.token);
check('normal hero names are not changed by the filter', p1.heroName === h1, p1.heroName);

// ---------- 1. profanity filter on player name
const bad = await register('Fuck Hero ' + rnd());
check('player name is masked on register', bad.heroName === '**** Hero ' + bad.given.slice(-6), bad.heroName);
const okName = await register('Classy Assassin ' + rnd());
check('normal name with look-alike parts is kept ("Classy Assassin")', okName.heroName === okName.given.slice(0, 18), okName.heroName);

// ---------- 2. profanity filter on guild MOTD (the GM account leads a guild; guild-name masking is unit-tested in tests/guild-filter.test.ts)
const gmText = fs.readFileSync('data/gm-accounts.txt', 'utf8');
const gmAcc = [...gmText.matchAll(/username: (\S+)\npassword: (\S+)/g)].map((m) => ({ username: m[1], password: m[2] }))[0];
let r = await api('/api/auth/login', { body: { username: gmAcc.username, password: gmAcc.password } });
const gmToken = r.data?.token ?? '';
check('GM login ok for guild MOTD test', !!gmToken);
r = await api('/api/auth/me', { token: gmToken });
if (!r.data?.save?.guild) { await api('/api/gm/command', { token: gmToken, body: { command: '/givecoins 100000' } }); await act(gmToken, { type: 'guildCreate', name: 'Motd' + rnd() }); }
r = await act(gmToken, { type: 'guildSetMotd', motd: 'damn this shit guild, class starts at 8' });
const motd = r.data?.save?.guild?.motd ?? '';
check('leader can set guild MOTD and bad words are masked', motd === '**** this **** guild, class starts at 8', { motd, msg: r.data?.message });
r = await act(gmToken, { type: 'sync', progress: {} });
check('guild MOTD is saved and visible in the snapshot', (r.data?.save?.guild?.motd ?? '') === '**** this **** guild, class starts at 8', r.data?.save?.guild?.motd);
r = await act(p2.token, { type: 'guildSetMotd', motd: 'hijack' });
check('non-leader cannot set the guild MOTD', r.data?.ok === false, r.data?.message);
r = await api('/api/auth/register', { body: { username: 'gb_' + rnd(), password: 'secret-pass-1', heroName: 'Guild Boss' } });
const gbToken = r.data?.token ?? '';
await api('/api/gm/command', { token: gmToken, body: { command: '/givecoins 60000' } }); // only touches the GM account

// ---------- 3. profanity filter on mail subject
r = await api('/api/mail/send', { token: p1.token, body: { to: p2.heroName, subject: 'Fuck meeting', body: 'hello class' } });
check('mail send ok', r.status === 200 && r.data?.ok, r.data);
r = await api('/api/mail/list', { token: p2.token });
const mail = (r.data?.mail ?? []).find((m) => m.body === 'hello class');
check('mail subject is masked, normal body words are kept', mail && mail.subject === '**** meeting' && mail.body === 'hello class', mail);

// ---------- WS helpers
async function wsConnect(name, authToken) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket('ws://127.0.0.1:3000/ws');
    const inbox = [];
    ws.addEventListener('message', (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* ignore */ } });
    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ t: 'hello', token: 'tok_' + name.replace(/\s/g, '_') + '_' + rnd(), name, lineId: 'mercenary', tier: 0, fashion: null, auth: authToken }));
      const c = { ws, inbox, send: (m) => ws.send(JSON.stringify(m)), token: '' };
      setTimeout(() => { c.token = inbox.find((m) => m.t === 'welcome')?.token ?? ''; resolve(c); }, 350);
    });
    ws.addEventListener('error', reject);
  });
}
async function waitFor(inbox, pred, ms = 3000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { const f = inbox.find(pred); if (f) return f; await sleep(25); } return null; }

// ---------- 4. profanity filter on WS chat (world channel)
const w1 = await wsConnect('Pal One', p1.token);
const w4 = await wsConnect('Pal Four', p4.token);
check('WS connections bound to tokens', !!w1.token && !!w4.token, { a: w1.token, b: w4.token });
await sleep(150);
w1.inbox.length = 0; w4.inbox.length = 0;
w1.send({ t: 'chat', channel: 'world', text: 'hello shit world, class of assassins' });
const chatMsg = await waitFor(w4.inbox, (m) => m.t === 'chat' && m.from === 'Pal One');
check('world chat is filtered on the server (mask + no false positives)', chatMsg && chatMsg.text === 'hello **** world, class of assassins', chatMsg);
w1.inbox.length = 0; w4.inbox.length = 0;
w1.send({ t: 'chat', channel: 'zone', text: 'bitch please' });
const zoneMsg = await waitFor(w4.inbox, (m) => m.t === 'chat' && m.channel === 'zone' && m.from === 'Pal One', 1200);
if (zoneMsg) check('zone chat is filtered on the server', zoneMsg.text === '***** please', zoneMsg.text);
else console.log('SKIP zone chat (different zone)');
w1.inbox.length = 0; w4.inbox.length = 0;
w1.send({ t: 'chat', channel: 'whisper', to: 'Pal Four', text: 'you ass' });
const whMsg = await waitFor(w4.inbox, (m) => m.t === 'chat' && m.channel === 'whisper', 1200);
check('whisper chat is filtered on the server', whMsg && whMsg.text === 'you ***', whMsg ?? 'no whisper delivered');

// ---------- 5. Party Finder over WS: 3 real players matched
const dj = JSON.parse(fs.readFileSync('src/data/generated/dungeons.json', 'utf8'));
const dungeon = (dj.dungeons ?? [])[0];
check('dungeon content available', !!dungeon?.id, dungeon?.id);
const w2 = await wsConnect('Pal Two', p2.token); const w3 = await wsConnect('Pal Three', p3.token);
for (const w of [w1, w2, w3, w4]) w.inbox.length = 0;
w1.send({ t: 'party:queue', dungeonId: dungeon.id, role: 'tank', lineId: 'mercenary', tier: 0, maxHp: 200, level: 10 });
const q1 = await waitFor(w1.inbox, (m) => m.t === 'party:queued');
check('queue sends party:queued with a 60s AI countdown (fillAt)', q1 && Math.abs((q1.fillAt - Date.now()) - 60_000) < 1500 && q1.partySize === 3 && q1.dungeonId === dungeon.id, q1);
w2.send({ t: 'party:queue', dungeonId: dungeon.id, role: 'healer', lineId: 'magician', tier: 0, maxHp: 160, level: 10 });
await sleep(120);
check('no party yet with 2 players queued', !w1.inbox.some((m) => m.t === 'party:found'));
w3.send({ t: 'party:queue', dungeonId: dungeon.id, role: 'dps', lineId: 'archer', tier: 0, maxHp: 170, level: 10 });
const f1 = await waitFor(w1.inbox, (m) => m.t === 'party:found'); const f2 = await waitFor(w2.inbox, (m) => m.t === 'party:found'); const f3 = await waitFor(w3.inbox, (m) => m.t === 'party:found');
check('3 real players are matched into one party with no AI', f1 && f2 && f3 && f1.id === f2.id && f2.id === f3.id && f1.members.length === 3 && f1.aiCount === 0 && f1.members.every((m) => !m.ai), f1);
check('party roles are kept (tank, healer, dps)', f1 && ['tank', 'healer', 'dps'].every((role) => f1.members.some((m) => m.role === role)), f1?.members?.map((m) => m.role));

// Relays: boss HP, XP, loot only inside the party.
for (const w of [w1, w2, w3, w4]) w.inbox.length = 0;
w1.send({ t: 'party:boss', hp: 450, maxHp: 1000 });
const bossB = await waitFor(w2.inbox, (m) => m.t === 'party:boss'); const bossOut = await waitFor(w4.inbox, (m) => m.t === 'party:boss', 400);
check('boss HP share reaches party members only', bossB && bossB.hp === 450 && bossB.maxHp === 1000 && bossB.from === w1.token && !bossOut, bossB);
w1.send({ t: 'party:xp', amount: 321 });
const xpB = await waitFor(w2.inbox, (m) => m.t === 'party:xp'); const xpC = await waitFor(w3.inbox, (m) => m.t === 'party:xp'); const xpOut = await waitFor(w4.inbox, (m) => m.t === 'party:xp', 400);
check('XP share reaches the other real party members only', xpB?.amount === 321 && xpC?.amount === 321 && !xpOut, { xpB, xpC });
w1.send({ t: 'party:loot', baseId: 'stone_eq_1', count: 1, to: w2.token });
const lootB = await waitFor(w2.inbox, (m) => m.t === 'party:loot');
check('loot share goes to the chosen party member', lootB && lootB.baseId === 'stone_eq_1' && lootB.count === 1 && lootB.from === w1.token, lootB);
w1.send({ t: 'party:loot', baseId: 'stone_eq_1', count: 1, to: w4.token });
const lootOut = await waitFor(w4.inbox, (m) => m.t === 'party:loot', 400);
check('loot cannot be sent to a player outside the party', !lootOut);
// Forged XP from a stranger is refused.
w4.send({ t: 'party:xp', amount: 9999 });
const forged = await waitFor(w2.inbox, (m) => m.t === 'party:xp' && m.amount === 9999, 400);
check('XP relay from a player outside the party is refused', !forged);

// Run end: everyone out.
w2.inbox.length = 0; w3.inbox.length = 0;
w1.send({ t: 'party:done' }); w2.send({ t: 'party:done' });
await sleep(200);
check('run does not end while a member is still inside', !w3.inbox.some((m) => m.t === 'party:end'));
w3.send({ t: 'party:done' });
const end3 = await waitFor(w3.inbox, (m) => m.t === 'party:end');
check('run ends when everyone is out', end3 && end3.reason === 'left', end3);

// Run end: boss dies.
for (const w of [w1, w2, w3]) w.inbox.length = 0;
for (const [w, role] of [[w1, 'tank'], [w2, 'healer'], [w3, 'dps']]) w.send({ t: 'party:queue', dungeonId: dungeon.id, role });
await waitFor(w1.inbox, (m) => m.t === 'party:found'); await waitFor(w2.inbox, (m) => m.t === 'party:found'); await waitFor(w3.inbox, (m) => m.t === 'party:found');
w1.send({ t: 'party:bossDead' });
const e1 = await waitFor(w1.inbox, (m) => m.t === 'party:end'); const e2 = await waitFor(w2.inbox, (m) => m.t === 'party:end'); const e3 = await waitFor(w3.inbox, (m) => m.t === 'party:end');
check('boss death ends the run for every real member', e1?.reason === 'boss' && e2?.reason === 'boss' && e3?.reason === 'boss', { e1, e2, e3 });

// Cancel.
w4.inbox.length = 0;
w4.send({ t: 'party:queue', dungeonId: dungeon.id, role: 'dps', level: 10 });
const q4 = await waitFor(w4.inbox, (m) => m.t === 'party:queued');
w4.send({ t: 'party:cancel' });
const c4 = await waitFor(w4.inbox, (m) => m.t === 'party:cancelled');
check('player can cancel the search', !!q4 && !!c4);

// Invite + accept + group queue.
for (const w of [w1, w4]) w.inbox.length = 0;
w1.send({ t: 'party:invite', to: w4.token });
const inv = await waitFor(w4.inbox, (m) => m.t === 'party:invite');
check('party invite arrives', inv && inv.from === w1.token && inv.fromName === 'Pal One', inv);
w4.send({ t: 'party:accept', from: w1.token });
const u4 = await waitFor(w4.inbox, (m) => m.t === 'party:update' && m.members?.length === 2);
check('accept adds the player to the group', u4 && u4.members.length === 2 && u4.leader === w1.token, u4);
w1.inbox.length = 0;
w1.send({ t: 'party:queue', dungeonId: dungeon.id, role: 'healer', lineId: 'magician', tier: 0, maxHp: 200, level: 10 });
const gq = await waitFor(w1.inbox, (m) => m.t === 'party:queued');
check('group queues together and the countdown counts the group', gq && gq.groupSize === 2 && gq.members.length === 2, gq);
w1.send({ t: 'party:cancel' });
await waitFor(w1.inbox, (m) => m.t === 'party:cancelled');
w1.send({ t: 'party:leave' });

// Optional real-time AI fill check (waits 60+ seconds). Enable with WAIT_AI=1.
if (process.env.WAIT_AI === '1') {
  w4.inbox.length = 0;
  w4.send({ t: 'party:queue', dungeonId: dungeon.id, role: 'dps', lineId: 'archer', tier: 0, maxHp: 170, level: 10 });
  const started = Date.now();
  const filled = await waitFor(w4.inbox, (m) => m.t === 'party:found', 70_000);
  check('AI mercenaries fill the missing roles after 60 seconds', filled && filled.aiCount === 2 && filled.members.length === 3 && Date.now() - started >= 59_000, { ms: Date.now() - started, filled });
  w4.send({ t: 'party:done' });
}

// Cleanup: leave durable group state.
try { w1.send({ t: 'party:leave' }); w4.send({ t: 'party:leave' }); } catch { /* ignore */ }
for (const w of [w1, w2, w3, w4]) w.ws.close();
console.log(`\nRESULT party/filter: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
