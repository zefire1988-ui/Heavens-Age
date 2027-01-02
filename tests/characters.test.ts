// Character roster tests (server side, real SQLite on a temp database): list, create, select, delete, legacy migration.
// Also the shared character card helpers and the race list used by the character screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ha-chars-'));
process.env.HEAVENS_AGE_DATA_DIR = tmp;
delete process.env.DATABASE_PATH;
delete process.env.HEAVENS_AGE_DB;

const db = await import('../server/db');
const chars = await import('../server/characters');
const shared = await import('../shared/characters');
const races = await import('../shared/races');
const econ = await import('../server/economy');
const consts = await import('../shared/constants');

const ROSTER = 'roster_test';

test('races: human is first and the default fallback', () => {
  assert.equal(races.RACES[0].id, 'human');
  assert.equal(races.DEFAULT_RACE, 'human');
  assert.equal(races.RACES.length, 7);
  assert.equal(new Set(races.RACES.map((r) => r.id)).size, 7);
  for (const r of races.RACES) { assert.ok(r.name.length > 2 && r.home.length > 2 && r.desc.length > 20, r.id); assert.ok(/^#[0-9a-f]{6}$/i.test(r.accent), r.id); }
  assert.equal(races.raceById('frostborn').name, 'Frostborn');
  assert.equal(races.raceById('nobody').id, 'human');
  assert.equal(races.raceById(undefined).id, 'human');
});

test('character summary: class name, tier, level, race and town for the card', () => {
  assert.equal(shared.validCharacterName('Bjorn'), true);
  assert.equal(shared.validCharacterName("A'lan-2"), true);
  assert.equal(shared.validCharacterName('A'), false, 'too short');
  assert.equal(shared.validCharacterName('1abc'), false, 'starts with a number');
  assert.equal(shared.validCharacterName('x'.repeat(19)), false, 'too long');
  assert.equal(shared.validCharacterName('bad<script>'), false);
  assert.equal(shared.cleanCharacterName('  Bjorn   the   Bold  '), 'Bjorn the Bold');
  const hv = consts.continentCenter(0);
  const save: any = { name: 'Bjorn', race: 'frostborn', lineId: 'archer', tier: 2, xp: 0, pos: { x: hv.x - 560 + 6, z: hv.z - 900 + 10, continent: 0 } };
  const s = shared.characterSummary(save, 7, 1234);
  assert.equal(s.id, 7); assert.equal(s.name, 'Bjorn'); assert.equal(s.raceName, 'Frostborn');
  assert.equal(s.className, 'Grove Keeper'); assert.equal(s.tier, 2); assert.equal(s.tierNo, 3);
  assert.equal(s.level, 1); assert.equal(s.createdAt, 1234); assert.equal(s.town, 'Hearthvale');
  assert.equal(shared.characterSummary({ name: 'Nova', lineId: 'mercenary', tier: 1 }).className, 'BladeMaster');
  assert.equal(shared.characterSummary({ name: 'Nova', lineId: 'summoner', tier: 0 }).className, 'Summoner');
  const noClass = shared.characterSummary({ name: 'Nova', lineId: null, tier: 0 });
  assert.equal(noClass.className, 'Adventurer'); assert.equal(noClass.raceName, 'Human');
  // Town follows the hero's position on their continent: Elderwood sits at continent 1 centre + its offset.
  const c1 = consts.continentCenter(1);
  const elder = shared.townOf({ pos: { x: c1.x - 600 + 20, z: c1.z - 800 + 10, continent: 1 } });
  assert.equal(elder, 'Elderwood');
  const c5 = consts.continentCenter(5);
  const cinder = shared.townOf({ pos: { x: c5.x + 740, z: c5.z + 840, continent: 5 } });
  assert.equal(cinder, 'Ashfall Post');
  assert.equal(shared.townOf({ pos: { x: consts.continentCenter(0).x - 560 + 6, z: consts.continentCenter(0).z - 900 + 10, continent: 0 } }), 'Hearthvale');
});

test('character roster: create, list, select, delete and the limits', () => {
  assert.equal(db.dbAvailable, true, 'node:sqlite available');
  const acc = db.createAccount(ROSTER, 'secret-pass-1', null);
  assert.deepEqual(chars.listCharacters(acc), [], 'a new account starts with no character');

  // validation
  assert.equal(chars.createCharacter(acc, { name: 'A', race: 'human', lineId: 'mercenary' }).ok, false, 'short name');
  assert.equal(chars.createCharacter(acc, { name: 'Bjorn', race: 'nobody', lineId: 'mercenary' }).ok, false, 'bad race');
  assert.equal(chars.createCharacter(acc, { name: 'Bjorn', race: 'human', lineId: 'nobody' }).ok, false, 'bad class');
  const prof = chars.createCharacter(acc, { name: 'Bad bitch', race: 'human', lineId: 'mercenary' });
  assert.equal(prof.ok, false, 'profanity filter refuses the name'); assert.match(String(prof.error), /not allowed/i);
  assert.equal(chars.createCharacter(acc, { name: 'Bjorn<script>', race: 'human', lineId: 'mercenary' }).ok, false, 'bad symbols');

  const one = chars.createCharacter(acc, { name: 'Bjorn', race: 'frostborn', lineId: 'mercenary' });
  assert.ok(one.ok && one.character);
  assert.equal(one.character!.className, 'Mercenary'); assert.equal(one.character!.tierNo, 1);
  assert.equal(one.character!.raceName, 'Frostborn'); assert.equal(one.character!.level, 1);
  assert.equal(one.character!.town, 'Hearthvale');
  assert.equal(db.activeCharacterId(acc.id), one.character!.id, 'first character becomes active');
  const two = chars.createCharacter(acc, { name: 'Nova', race: 'skyborn', lineId: 'magician' });
  assert.ok(two.ok && two.character);
  assert.equal(two.character!.className, 'Magician'); assert.equal(two.character!.raceName, 'Skyborn');
  const three = chars.createCharacter(acc, { name: 'Stone', race: 'stonekin', lineId: 'archer' });
  assert.ok(three.ok && three.character);
  const list = chars.listCharacters(acc);
  assert.deepEqual(list.map((c) => c.name), ['Bjorn', 'Nova', 'Stone']);
  assert.deepEqual(list.map((c) => c.raceName), ['Frostborn', 'Skyborn', 'Stonekin']);

  // select makes that character the active save; the save helpers read and write only the active one
  const sel = chars.selectCharacter(acc, two.character!.id);
  assert.ok(sel.ok && sel.save); assert.equal(sel.save.name, 'Nova'); assert.equal(sel.save.lineId, 'magician'); assert.equal(sel.save.tier, 0);
  assert.equal(sel.save.race, 'skyborn');
  assert.equal(db.activeCharacterId(acc.id), two.character!.id);
  assert.equal(db.loadSaveJson(acc.id).name, 'Nova');
  const c1 = consts.continentCenter(1);
  const edited = db.loadSaveJson(acc.id); edited.xp = 5000; edited.pos = { x: c1.x - 600, y: 26, z: c1.z - 800, yaw: 0, continent: 1 } as any; db.storeSaveJson(acc.id, edited);
  assert.equal(chars.selectCharacter(acc, one.character!.id).save.xp, 0, 'editing Nova did not touch Bjorn');
  assert.equal(chars.selectCharacter(acc, two.character!.id).save.xp, 5000, 'Nova keeps her own progress');
  const novaCard = chars.listCharacters(acc).find((c) => c.name === 'Nova')!;
  assert.ok(novaCard.level > 1, 'level follows the saved xp'); assert.equal(novaCard.town, 'Elderwood', 'town follows the saved position');
  assert.equal(chars.selectCharacter(acc, 999999).ok, false, 'unknown character');
  assert.equal(chars.selectCharacter(acc, one.character!.id).save.name, 'Bjorn');

  // limit: 6 characters per account
  for (const nm of ['Hero Four', 'Hero Five', 'Hero Six']) assert.ok(chars.createCharacter(acc, { name: nm, race: 'human', lineId: 'priest' }).ok, nm);
  assert.equal(chars.listCharacters(acc).length, chars.MAX_CHARACTERS);
  const over = chars.createCharacter(acc, { name: 'Hero Seven', race: 'human', lineId: 'priest' });
  assert.equal(over.ok, false); assert.match(String(over.error), /at most/i);

  // delete: the active one moves to the next, and the last one cannot be deleted
  const del = chars.deleteCharacter(acc, one.character!.id);
  assert.ok(del.ok); assert.equal(chars.listCharacters(acc).length, chars.MAX_CHARACTERS - 1);
  assert.notEqual(db.activeCharacterId(acc.id), one.character!.id);
  assert.ok(chars.listCharacters(acc).some((c) => c.id === db.activeCharacterId(acc.id)), 'active stays valid');
  assert.equal(chars.deleteCharacter(acc, 999999).ok, false, 'unknown character');
  for (const c of chars.listCharacters(acc).slice()) { if (chars.listCharacters(acc).length > 1) assert.ok(chars.deleteCharacter(acc, c.id).ok || c.id === db.activeCharacterId(acc.id)); }
  while (chars.listCharacters(acc).length > 1) assert.ok(chars.deleteCharacter(acc, chars.listCharacters(acc)[chars.listCharacters(acc).length - 1].id).ok);
  const last = chars.deleteCharacter(acc, chars.listCharacters(acc)[0].id);
  assert.equal(last.ok, false, 'last character kept'); assert.match(String(last.error), /at least one/i);
});

test('character roster: server validation accepts the three new race ids', () => {
  const acc = db.createAccount('new_races_test', 'secret-pass-1', null);
  const want: [string, string][] = [['starlit', 'Starlit'], ['vashkari', 'Vashkari'], ['cairnfolk', 'Cairnfolk']];
  for (let i = 0; i < want.length; i++) {
    const r = chars.createCharacter(acc, { name: 'Newborn ' + (i + 1), race: want[i][0], lineId: 'mercenary' });
    assert.ok(r.ok && r.character, `${want[i][0]} accepted`);
    assert.equal(r.character!.raceName, want[i][1]);
    assert.equal(chars.selectCharacter(acc, r.character!.id).save!.race, want[i][0], 'save keeps the chosen race id');
  }
  assert.deepEqual(chars.listCharacters(acc).map((c) => c.raceName), want.map((w) => w[1]));
  assert.equal(chars.listCharacters(acc).length, 3);
});

test('legacy account: a single old save becomes the first character', () => {
  const acc = db.createAccount('legacy_test', 'secret-pass-1', null);
  const old = econ.createHeroSave('Old Hero') as any;
  db.raw.run('INSERT INTO saves (account_id, save_json, updated_at) VALUES (?, ?, ?)', acc.id, JSON.stringify(old), Date.now());
  const list = chars.listCharacters(acc);
  assert.equal(list.length, 1);
  assert.equal(list[0].name, 'Old Hero');
  assert.equal(list[0].raceName, 'Human', 'old saves count as human');
  assert.equal(list[0].className, 'Adventurer');
  assert.equal(db.loadSaveJson(acc.id).name, 'Old Hero');
  assert.equal(db.raw.get('SELECT COUNT(*) AS c FROM saves WHERE account_id = ?', acc.id).c, 0, 'legacy row moved into the roster');
  assert.ok(chars.createCharacter(acc, { name: 'Second', race: 'human', lineId: 'archer' }).ok);
  assert.equal(chars.listCharacters(acc).length, 2);
});

test.after(() => { try { db.db?.close(); } catch { /* ignore */ } try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ } });
