// Unit tests: server profanity filter (file word list) and the dungeon Party Finder (matching, 60s AI fill, countdown, end rules).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Point the filter at a temporary word list before the module loads, so the test never depends on config/badwords.txt.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ha-filter-'));
const listFile = path.join(tmpDir, 'words.txt');
fs.writeFileSync(listFile, '# test list\nbadword\nfuck\nshit\n');
process.env.BADWORDS_FILE = listFile;

test('profanity filter masks whole words with asterisks of the same length', async () => {
  const { maskProfanity, hasProfanity } = await import('../server/chatFilter');
  assert.equal(maskProfanity('you are a badword player'), 'you are a ******* player');
  assert.equal(maskProfanity('FUCK this'), '**** this');
  assert.equal(maskProfanity('what the shiiit'), 'what the ******');
  assert.equal(maskProfanity('FuUuUuck!'), '********!');
  assert.equal(maskProfanity('badword, badword.'), '*******, *******.');
  assert.equal(hasProfanity('hello world'), false);
  assert.equal(maskProfanity('hello world'), 'hello world');
  assert.equal(maskProfanity(''), '');
});

test('profanity filter does not touch normal words that only look similar', async () => {
  const { maskProfanity } = await import('../server/chatFilter');
  for (const ok of ['class', 'classic', 'assassin', 'pass', 'hello', 'cockpit', 'shitake mushroom', 'badwordish', 'scunthorpe', 'assessment', 'assist']) {
    assert.equal(maskProfanity(ok), ok, `must not mask "${ok}"`);
  }
});

test('word list is reloaded from the file without a rebuild', async () => {
  const { maskProfanity } = await import('../server/chatFilter');
  assert.equal(maskProfanity('newterm here'), 'newterm here');
  fs.writeFileSync(listFile, '# test list\nbadword\nfuck\nshit\nnewterm\nlongerword\n');
  const st = fs.statSync(listFile); fs.utimesSync(listFile, st.atime, new Date(st.mtimeMs + 2000));
  assert.equal(maskProfanity('newterm here'), '******* here');
  // Removing the word again stops masking it.
  fs.writeFileSync(listFile, '# test list\nbadword\nfuck\nshit\n');
  const st2 = fs.statSync(listFile); fs.utimesSync(listFile, st2.atime, new Date(st2.mtimeMs + 4000));
  assert.equal(maskProfanity('newterm here'), 'newterm here');
});

test('shipped word list exists and filters common words', async () => {
  const text = fs.readFileSync(path.resolve(process.cwd(), 'config', 'badwords.txt'), 'utf8');
  assert.ok(text.includes('fuck') && text.includes('shit') && text.includes('bitch'));
  assert.ok(text.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('#')).length >= 30);
});

// ------------------------------------------------------------------ PartyManager
import { PartyManager, FILL_MS, PARTY_SIZE, type PartyDungeon } from '../server/parties';

function makeMgr() {
  let now = 1_000_000;
  const sent: { token: string; msg: any }[] = [];
  const online = new Set<string>();
  const dungeons = new Map<string, PartyDungeon>([
    ['crypt', { id: 'crypt', name: 'Ancient Crypt', level: 12 }],
    ['spire', { id: 'spire', name: 'Frost Spire', level: 70 }]
  ]);
  const mgr = new PartyManager({
    send: (token, msg) => sent.push({ token, msg }),
    now: () => now,
    dungeons,
    nameOf: (t) => 'Hero_' + t,
    online: (t) => online.has(t)
  });
  const add = (t: string) => { online.add(t); return t; };
  const msgs = (t: string, type: string) => sent.filter((s) => s.token === t && s.msg.t === type).map((s) => s.msg);
  const clear = () => { sent.length = 0; };
  const advance = (ms: number) => { now += ms; mgr.tick(now); };
  return { mgr, sent, add, msgs, clear, advance, now: () => now, online };
}

test('3 solo players queueing for the same dungeon are matched into one party with no AI', () => {
  const { mgr, add, msgs } = makeMgr();
  for (const t of ['a', 'b', 'c']) add(t);
  mgr.queueFor('a', { dungeonId: 'crypt', role: 'tank', lineId: 'mercenary', tier: 0, maxHp: 120, level: 12 });
  assert.equal(msgs('a', 'party:queued').length, 1);
  assert.equal(msgs('a', 'party:queued')[0].fillAt, 1_000_000 + FILL_MS);
  mgr.queueFor('b', { dungeonId: 'crypt', role: 'healer', lineId: 'magician', tier: 0, maxHp: 90, level: 10 });
  assert.equal(msgs('a', 'party:found').length, 0);
  mgr.queueFor('c', { dungeonId: 'crypt', role: 'dps', lineId: 'archer', tier: 0, maxHp: 100, level: 11 });
  for (const t of ['a', 'b', 'c']) {
    const f = msgs(t, 'party:found'); assert.equal(f.length, 1, `${t} should get party:found`);
    assert.equal(f[0].members.length, PARTY_SIZE); assert.equal(f[0].aiCount, 0);
    assert.deepEqual(f[0].members.map((m: any) => m.role).sort(), ['dps', 'healer', 'tank']);
    assert.equal(f[0].dungeonId, 'crypt'); assert.equal(f[0].leader, 'a');
  }
  // Different dungeons never mix.
  const m2 = makeMgr(); for (const t of ['a', 'b']) m2.add(t);
  m2.mgr.queueFor('a', { dungeonId: 'crypt', role: 'tank' }); m2.mgr.queueFor('b', { dungeonId: 'spire', role: 'dps' });
  assert.equal(m2.msgs('a', 'party:found').length + m2.msgs('b', 'party:found').length, 0);
});

test('60 second countdown: no AI before 60s, AI mercenaries fill the missing roles at 60s', () => {
  const { mgr, add, msgs, advance } = makeMgr();
  add('solo');
  mgr.queueFor('solo', { dungeonId: 'spire', role: 'dps', lineId: 'archer', tier: 1, maxHp: 220, level: 60 });
  const q = msgs('solo', 'party:queued')[0];
  assert.equal(q.fillAt - 1_000_000, 60_000);
  assert.equal(q.partySize, 3);
  advance(59_900);
  assert.equal(msgs('solo', 'party:found').length, 0, 'must not fill early');
  advance(100);
  const f = msgs('solo', 'party:found'); assert.equal(f.length, 1);
  assert.equal(f[0].members.length, 3); assert.equal(f[0].aiCount, 2);
  const real = f[0].members.filter((m: any) => !m.ai); const ai = f[0].members.filter((m: any) => m.ai);
  assert.equal(real.length, 1); assert.equal(real[0].token, 'solo');
  assert.deepEqual(ai.map((m: any) => m.role).sort(), ['healer', 'tank'], 'AI fills the missing roles');
  for (const m of ai) {
    assert.equal(m.level, 70, 'AI scales to the dungeon level');
    assert.ok(m.maxHp > 160 + 70 * 20, 'AI HP scales with dungeon level');
    assert.ok(m.name.length > 2); assert.ok(['mercenary', 'magician', 'archer'].includes(m.lineId));
  }
  assert.equal(mgr.partyFor('solo')?.members.length, 3);
});

test('two real players get one AI of the missing role; a premade group of 2 + 1 solo makes a full real party', () => {
  const { mgr, add, msgs, advance, clear } = makeMgr();
  add('x'); add('y');
  mgr.queueFor('x', { dungeonId: 'crypt', role: 'tank', level: 12 });
  mgr.queueFor('y', { dungeonId: 'crypt', role: 'dps', level: 12 });
  advance(60_000);
  const f = msgs('x', 'party:found')[0];
  assert.equal(f.members.length, 3); assert.equal(f.aiCount, 1);
  assert.equal(f.members.find((m: any) => m.ai).role, 'healer');

  const m2 = makeMgr(); clear();
  for (const t of ['g1', 'g2', 's1']) m2.add(t);
  m2.mgr.invite('g1', 'g2'); m2.mgr.accept('g1', 'g2');
  const upd = m2.msgs('g2', 'party:update').pop(); assert.equal(upd.members.length, 2);
  m2.mgr.queueFor('g1', { dungeonId: 'crypt', role: 'healer' });
  // Group of two waits together; a solo player joins and completes the party with three real players.
  assert.equal(m2.msgs('g1', 'party:found').length, 0);
  m2.mgr.queueFor('s1', { dungeonId: 'crypt', role: 'tank' });
  const f2 = m2.msgs('s1', 'party:found')[0];
  assert.equal(f2.members.length, 3); assert.equal(f2.aiCount, 0);
  assert.ok(['g1', 'g2', 's1'].every((t) => f2.members.some((m: any) => m.token === t)));
});

test('cancel works while queued and before the AI fill', () => {
  const { mgr, add, msgs, advance, clear } = makeMgr();
  add('c1');
  mgr.queueFor('c1', { dungeonId: 'crypt', role: 'dps' });
  mgr.cancelQueue('c1');
  assert.equal(msgs('c1', 'party:cancelled').length, 1);
  advance(61_000); clear();
  assert.equal(msgs('c1', 'party:found').length, 0, 'cancelled player must not be matched later');
  assert.equal(mgr.partyFor('c1'), null);
});

test('run ends when everyone is out (done) or when the boss dies (bossDead)', () => {
  const { mgr, add, msgs, clear } = makeMgr();
  for (const t of ['p1', 'p2']) add(t);
  mgr.queueFor('p1', { dungeonId: 'crypt', role: 'tank' });
  mgr.queueFor('p2', { dungeonId: 'crypt', role: 'dps' });
  mgr.tick(mgr['now']() + 60_000);
  clear();
  mgr.done('p1', 'left');
  assert.equal(msgs('p2', 'party:end').length, 0, 'one player leaving does not end the run for the others');
  assert.ok(mgr.partyFor('p2'));
  mgr.done('p2', 'left');
  assert.equal(msgs('p2', 'party:end')[0].reason, 'left');
  assert.equal(mgr.partyFor('p2'), null);

  // Boss death ends the run at once for every real member.
  for (const t of ['q1', 'q2', 'q3']) add(t);
  for (const t of ['q1', 'q2', 'q3']) mgr.queueFor(t, { dungeonId: 'spire', role: 'dps' });
  clear();
  mgr.bossDead('q1');
  for (const t of ['q1', 'q2', 'q3']) assert.equal(msgs(t, 'party:end')[0]?.reason, 'boss');
  assert.equal(mgr.partyFor('q2'), null);
  // A disconnect counts as leaving.
  mgr.queueFor('q1', { dungeonId: 'spire', role: 'dps' }); mgr.queueFor('q2', { dungeonId: 'spire', role: 'dps' });
  mgr.tick(mgr['now']() + 60_000); clear();
  mgr.disconnected('q1');
  assert.ok(mgr.partyFor('q2')); mgr.disconnected('q2');
  assert.equal(msgs('q2', 'party:end').length, 1);
});

test('boss HP, XP and loot go only to real members of the same party; loot target must be a real member', () => {
  const { mgr, add, sent, msgs, clear } = makeMgr();
  for (const t of ['m1', 'm2', 'outsider']) add(t);
  mgr.queueFor('m1', { dungeonId: 'crypt', role: 'tank' });
  mgr.queueFor('m2', { dungeonId: 'crypt', role: 'dps' });
  mgr.tick(mgr['now']() + 60_000); clear();
  mgr.relayBoss('m1', 500, 1000);
  assert.equal(msgs('m2', 'party:boss')[0].hp, 500); assert.equal(msgs('m2', 'party:boss')[0].from, 'm1');
  assert.equal(msgs('m1', 'party:boss').length, 0, 'sender does not get its own relay');
  mgr.relayXp('m1', 250);
  assert.equal(msgs('m2', 'party:xp')[0].amount, 250);
  mgr.relayLoot('m1', 'iron_ore', 2, 'm2');
  assert.equal(msgs('m2', 'party:loot')[0].baseId, 'iron_ore');
  mgr.relayLoot('m1', 'iron_ore', 2, 'outsider');
  mgr.relayLoot('m1', 'iron_ore', 2, 'ai_any');
  assert.equal(msgs('outsider', 'party:loot').length, 0, 'strangers never get party loot');
  mgr.relayXp('outsider', 999);
  assert.equal(msgs('m2', 'party:xp').length, 1, 'strangers cannot share XP into a party');
});

test('invites: accept adds to the group, decline and expiry are handled, group max is 3', () => {
  const { mgr, add, msgs, clear, advance } = makeMgr();
  for (const t of ['i1', 'i2', 'i3', 'i4']) add(t);
  mgr.invite('i1', 'i2');
  assert.equal(msgs('i2', 'party:invite')[0].from, 'i1');
  mgr.decline('i1', 'i2');
  mgr.accept('i1', 'i2');
  assert.equal(msgs('i2', 'error').length, 1, 'declined invite cannot be accepted');
  mgr.invite('i1', 'i2'); advance(31_000); mgr.accept('i1', 'i2'); clear();
  mgr.accept('i1', 'i2');
  assert.equal(msgs('i2', 'error').length, 1, 'expired invite cannot be accepted');
  mgr.invite('i1', 'i2'); mgr.accept('i1', 'i2');
  mgr.invite('i1', 'i3'); mgr.accept('i1', 'i3');
  assert.deepEqual(mgr.groupMembers('i2').sort(), ['i1', 'i2', 'i3']);
  mgr.invite('i1', 'i4');
  assert.equal(msgs('i1', 'error').some((e: any) => /full/.test(e.message)), true, 'group is capped at 3');
  mgr.leaveGroup('i1');
  assert.deepEqual(mgr.groupMembers('i2').sort(), ['i2', 'i3']);
});
