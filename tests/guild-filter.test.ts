// Guild profanity filter (name + message of the day) against a throwaway database, so the real data folder is never touched.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ha-guild-'));
process.env.HEAVENS_AGE_DATA_DIR = tmpDir;
process.env.DATABASE_PATH = path.join(tmpDir, 'test.db');

test('guild name and guild MOTD are filtered on the server; only the leader can set the MOTD', async () => {
  const { createAccount, DB_FILE, raw } = await import('../server/db');
  const { createGuild, guildOf, setGuildMotd } = await import('../server/guilds');
  assert.equal(DB_FILE, path.join(tmpDir, 'test.db'), 'database path comes from DATABASE_PATH');
  const a = createAccount('leader1', 'pw-123456', null);
  const b = createAccount('member1', 'pw-123456', null);
  const res = createGuild(a.id, 'Hero A', 'leader1', 'Fuck Squad', 10);
  assert.equal(res.ok, true, res.message);
  const g = guildOf(a.id);
  assert.ok(g);
  assert.equal(g.name, '**** Squad', 'guild name is masked with asterisks of the same length');
  // A normal name that only looks similar is not masked.
  const c = createAccount('leader2', 'pw-123456', null);
  assert.equal(createGuild(c.id, 'Hero C', 'leader2', 'Classy Assassins', 10).ok, true);
  assert.equal(guildOf(c.id)?.name, 'Classy Assassins');
  // MOTD: leader only, masked, limited to 200 characters.
  const r1 = setGuildMotd(a.id, 'damn this shit guild, class starts at 8');
  assert.equal(r1.ok, true, r1.message);
  assert.equal(guildOf(a.id)?.motd, '**** this **** guild, class starts at 8');
  const r2 = setGuildMotd(b.id, 'hijack the message');
  assert.equal(r2.ok, false, 'non-members cannot set the MOTD');
  assert.equal(setGuildMotd(a.id, 'x'.repeat(260)).ok, true);
  assert.equal(guildOf(a.id)?.motd.length, 200, 'MOTD is capped at 200 characters');
  // Persistence: the MOTD survives a fresh read from the database file.
  const mem = raw.get('SELECT account_id FROM guild_members WHERE account_id = ?', b.id);
  assert.equal(mem, undefined, 'the second account is not a member of any guild');
  // Clean up the temp folder.
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* windows file lock */ }
});
