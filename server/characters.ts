// Character roster for an account: list, create (race + class + name), select (makes it the active save) and delete.
// Each character owns a full PlayerSave in `characters.save_json`. The active character's save is what the economy,
// quests, mail and Titan Guard read and write through db.loadSaveJson / db.storeSaveJson.
import { raw, loadSaveJson, legacySaveJson, activeCharacterId } from './db';
import { createHeroSave } from './economy';
import { hasProfanity, maskProfanity } from './chatFilter';
import { cleanCharacterName, validCharacterName, characterSummary, type CharacterSummary } from '../shared/characters';
import { RACES, raceById } from '../shared/races';
import { JOB_LINES } from '../shared/constants';
import type { PlayerSave } from '../shared/types';

export const MAX_CHARACTERS = 6;

interface CharacterRow { id: number; name: string; race: string; created_at: number; }

export function rowsFor(accountId: number): CharacterRow[] {
  return raw.all('SELECT id, name, race, created_at FROM characters WHERE account_id = ? ORDER BY id', accountId) as CharacterRow[];
}
function rowSave(accountId: number, id: number): any | null {
  const r = raw.get('SELECT save_json FROM characters WHERE id = ? AND account_id = ?', id, accountId);
  if (!r) return null;
  try { return JSON.parse(r.save_json); } catch { return null; }
}
export function setActiveCharacter(accountId: number, id: number): void {
  raw.run('INSERT INTO active_character (account_id, character_id) VALUES (?, ?) ON CONFLICT(account_id) DO UPDATE SET character_id = excluded.character_id', accountId, id);
}
/** Inserts one character row and returns it. The save gets the race set on it. */
export function insertCharacter(accountId: number, save: PlayerSave, race = 'human'): CharacterRow {
  const raceId = raceById(race).id;
  save.race = raceId;
  const createdAt = Number(save.createdAt) || Date.now();
  const res = raw.run('INSERT INTO characters (account_id, name, race, created_at, save_json) VALUES (?, ?, ?, ?, ?)', accountId, save.name, raceId, createdAt, JSON.stringify(save));
  return { id: Number(res.lastInsertRowid), name: save.name, race: raceId, created_at: createdAt };
}

/** Makes sure the account's character rows exist. An account made before characters existed is migrated from its single save. */
export function ensureCharacters(account: any): CharacterRow[] {
  let rows = rowsFor(account.id);
  if (rows.length === 0) {
    const legacy = legacySaveJson(account.id);
    if (legacy) {
      const row = insertCharacter(account.id, legacy, raceById(legacy.race).id);
      raw.run('DELETE FROM saves WHERE account_id = ?', account.id);
      setActiveCharacter(account.id, row.id);
      rows = rowsFor(account.id);
    }
  }
  if (rows.length > 0) {
    const active = activeCharacterId(account.id);
    if (active === null || !rows.some((r) => r.id === active)) setActiveCharacter(account.id, rows[0].id);
  } else raw.run('DELETE FROM active_character WHERE account_id = ?', account.id);
  return rows;
}

/** The save of the active character, or null when the account has no character yet. */
export function ensureSave(account: any): any | null {
  ensureCharacters(account);
  return loadSaveJson(account.id);
}

function summaryOf(accountId: number, row: CharacterRow): CharacterSummary {
  const save = rowSave(accountId, row.id) ?? {};
  return characterSummary(save, row.id, row.created_at);
}

/** Character cards for the character screen, in creation order. */
export function listCharacters(account: any): CharacterSummary[] {
  return ensureCharacters(account).map((r) => summaryOf(account.id, r));
}

/** Creates a character with the chosen race, class line and name. The profanity filter runs on the name. */
export function createCharacter(account: any, body: any): { ok: boolean; error?: string; character?: CharacterSummary } {
  const rows = ensureCharacters(account);
  if (rows.length >= MAX_CHARACTERS) return { ok: false, error: `You can keep at most ${MAX_CHARACTERS} characters on one account.` };
  const typed = cleanCharacterName(body?.name);
  if (typed.length < 2) return { ok: false, error: 'Enter a character name (2-18 characters).' };
  if (hasProfanity(typed)) return { ok: false, error: 'That name is not allowed. Choose another name.' };
  const name = maskProfanity(typed);
  if (!validCharacterName(name)) return { ok: false, error: "Names use letters, numbers, spaces, ' or - and start with a letter." };
  const race = RACES.find((r) => r.id === body?.race);
  if (!race) return { ok: false, error: 'Choose a race.' };
  const line = JOB_LINES.find((l) => l.id === body?.lineId);
  if (!line) return { ok: false, error: 'Choose a class.' };
  const save: PlayerSave = createHeroSave(name);
  save.race = race.id; save.lineId = line.id; save.tier = 0;
  const row = insertCharacter(account.id, save, race.id);
  if (rows.length === 0) setActiveCharacter(account.id, row.id);
  return { ok: true, character: summaryOf(account.id, row) };
}

/** Makes one character active and returns its save (the client turns it into the game save). */
export function selectCharacter(account: any, id: any): { ok: boolean; error?: string; save?: any; id?: number } {
  const rows = ensureCharacters(account);
  const row = rows.find((r) => r.id === Number(id));
  if (!row) return { ok: false, error: 'Character not found.' };
  setActiveCharacter(account.id, row.id);
  return { ok: true, save: rowSave(account.id, row.id), id: row.id };
}

/** Deletes one character. The last character cannot be deleted; the active character moves to the next one. */
export function deleteCharacter(account: any, id: any): { ok: boolean; error?: string; activeId?: number | null } {
  const rows = ensureCharacters(account);
  const row = rows.find((r) => r.id === Number(id));
  if (!row) return { ok: false, error: 'Character not found.' };
  if (rows.length <= 1) return { ok: false, error: 'You need at least one character. Create another one before you delete this one.' };
  raw.run('DELETE FROM characters WHERE id = ? AND account_id = ?', row.id, account.id);
  const left = rowsFor(account.id);
  if (activeCharacterId(account.id) === row.id) setActiveCharacter(account.id, left[0].id);
  return { ok: true, activeId: activeCharacterId(account.id) };
}
