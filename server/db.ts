// File-backed account database for Heavens Age (SQLite through Node's built-in node:sqlite).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let DatabaseSync: any;
try { DatabaseSync = require('node:sqlite').DatabaseSync; } catch { DatabaseSync = null; }

// Database location. DATABASE_PATH points at the database file itself (for example /var/data/heavens-age.db
// on a host with a persistent disk). HEAVENS_AGE_DATA_DIR sets only the folder. Both survive a restart.
export const DB_PATH_ENV = process.env.DATABASE_PATH || process.env.HEAVENS_AGE_DB || '';
export const DATA_DIR = DB_PATH_ENV ? path.dirname(path.resolve(DB_PATH_ENV)) : (process.env.HEAVENS_AGE_DATA_DIR || path.resolve(process.cwd(), 'data'));
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
export const DB_FILE = DB_PATH_ENV ? path.resolve(DB_PATH_ENV) : path.join(DATA_DIR, 'heavens-age.db');

export const dbAvailable = !!DatabaseSync;
export const db: any = DatabaseSync ? new DatabaseSync(DB_FILE) : null;

if (db) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      email TEXT,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT 'local',
      provider_id TEXT,
      role TEXT NOT NULL DEFAULT 'player',
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      account_id INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS saves (
      account_id INTEGER PRIMARY KEY,
      save_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS guard_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts INTEGER NOT NULL,
      account TEXT NOT NULL,
      kind TEXT NOT NULL,
      detail TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS password_resets (
      token_hash TEXT PRIMARY KEY,
      account_id INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      used INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_guard_log_ts ON guard_log(ts);
    CREATE TABLE IF NOT EXISTS gm_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts INTEGER NOT NULL,
      account TEXT NOT NULL,
      command TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS mail (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      from_account INTEGER,
      from_name TEXT NOT NULL,
      to_account INTEGER NOT NULL,
      to_name TEXT NOT NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      ts INTEGER NOT NULL,
      read INTEGER NOT NULL DEFAULT 0,
      claimed INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS guilds (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      owner_account INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      bank TEXT NOT NULL DEFAULT '0',
      motd TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS guild_members (
      account_id INTEGER PRIMARY KEY,
      guild_id INTEGER NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      joined_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS citadel_ownership (
      continent INTEGER PRIMARY KEY,
      guild_id INTEGER NOT NULL,
      guild_name TEXT NOT NULL,
      tax INTEGER NOT NULL DEFAULT 0,
      power INTEGER NOT NULL DEFAULT 0,
      since INTEGER NOT NULL,
      until INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sieges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts INTEGER NOT NULL,
      continent INTEGER NOT NULL,
      guild_id INTEGER NOT NULL,
      guild_name TEXT NOT NULL,
      score INTEGER NOT NULL,
      won INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS event_scores (
      event_key TEXT NOT NULL,
      account_id INTEGER NOT NULL,
      hero_name TEXT NOT NULL,
      kills INTEGER NOT NULL DEFAULT 0,
      bosses INTEGER NOT NULL DEFAULT 0,
      dungeons INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (event_key, account_id)
    );
    CREATE TABLE IF NOT EXISTS event_winners (
      event_key TEXT NOT NULL,
      rank INTEGER NOT NULL,
      account_id INTEGER NOT NULL,
      hero_name TEXT NOT NULL,
      score INTEGER NOT NULL,
      claimed INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (event_key, rank)
    );
    CREATE TABLE IF NOT EXISTS event_done (
      event_key TEXT PRIMARY KEY,
      computed_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS characters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      race TEXT NOT NULL DEFAULT 'human',
      created_at INTEGER NOT NULL,
      save_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_characters_account ON characters(account_id);
    CREATE TABLE IF NOT EXISTS active_character (
      account_id INTEGER PRIMARY KEY,
      character_id INTEGER NOT NULL
    );
  `);
  try { db.exec("ALTER TABLE accounts ADD COLUMN role TEXT NOT NULL DEFAULT 'player'"); } catch { /* column already exists */ }
  try { db.exec("ALTER TABLE guilds ADD COLUMN motd TEXT NOT NULL DEFAULT ''"); } catch { /* column already exists */ }
}

export const raw = {
  get(sql: string, ...params: any[]): any { return db ? db.prepare(sql).get(...params) : undefined; },
  all(sql: string, ...params: any[]): any[] { return db ? db.prepare(sql).all(...params) : []; },
  run(sql: string, ...params: any[]): any { return db ? db.prepare(sql).run(...params) : null; }
};

// ---------------------------------------------------------------- password hashing (scrypt + per-account random salt)
export function hashPassword(password: string, saltHex?: string): { hash: string; salt: string } {
  const salt = saltHex ?? crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, Buffer.from(salt, 'hex'), 64).toString('hex');
  return { hash, salt };
}
export function verifyPassword(password: string, hashHex: string, saltHex: string): boolean {
  try {
    const { hash } = hashPassword(password, saltHex);
    const a = Buffer.from(hash, 'hex'), b = Buffer.from(hashHex, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch { return false; }
}

// ---------------------------------------------------------------- sessions
export const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
export function createSession(accountId: number): string {
  const token = crypto.randomBytes(32).toString('hex');
  const th = crypto.createHash('sha256').update(token).digest('hex');
  raw.run('INSERT INTO sessions (token_hash, account_id, expires_at) VALUES (?, ?, ?)', th, accountId, Date.now() + SESSION_MS);
  return token;
}
export function accountFromSession(token: string | null | undefined): any | null {
  if (!token) return null;
  const th = crypto.createHash('sha256').update(token).digest('hex');
  const row = raw.get('SELECT s.account_id, s.expires_at, a.id, a.username, a.email, a.provider, a.role FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE s.token_hash = ?', th);
  if (!row) return null;
  if (row.expires_at < Date.now()) { raw.run('DELETE FROM sessions WHERE token_hash = ?', th); return null; }
  return row;
}
export function deleteSession(token: string): void {
  const th = crypto.createHash('sha256').update(token).digest('hex');
  raw.run('DELETE FROM sessions WHERE token_hash = ?', th);
}
export function sha256(s: string): string { return crypto.createHash('sha256').update(s).digest('hex'); }

// ---------------------------------------------------------------- accounts
export function createAccount(username: string, password: string, email: string | null, provider = 'local', providerId: string | null = null): any {
  const { hash, salt } = hashPassword(password);
  const res = raw.run('INSERT INTO accounts (username, email, password_hash, password_salt, provider, provider_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', username, email, hash, salt, provider, providerId, Date.now());
  return raw.get('SELECT * FROM accounts WHERE id = ?', Number(res.lastInsertRowid));
}
export function findAccountByUsername(username: string): any { return raw.get('SELECT * FROM accounts WHERE username = ? COLLATE NOCASE', username); }
export function findAccountByEmail(email: string): any { return raw.get('SELECT * FROM accounts WHERE email = ? COLLATE NOCASE', email); }
export function accountById(id: number): any { return raw.get('SELECT * FROM accounts WHERE id = ?', id); }
export function setAccountPassword(id: number, password: string): void {
  const { hash, salt } = hashPassword(password);
  raw.run('UPDATE accounts SET password_hash = ?, password_salt = ? WHERE id = ?', hash, salt, id);
}

// ---------------------------------------------------------------- saves (authoritative asset store)
// Each account has character rows in `characters`; one of them is the active character (active_character).
// The save helpers below read and write the active character, so the economy, mail, quests and Titan Guard keep working
// per account without changes. Accounts made before characters existed keep their single save in `saves` until it is
// migrated into the first character row (server/characters.ts ensureCharacters).
export function activeCharacterId(accountId: number): number | null {
  const row = raw.get('SELECT character_id FROM active_character WHERE account_id = ?', accountId);
  return row ? Number(row.character_id) : null;
}
/** The single save of an account made before characters existed (legacy `saves` table). */
export function legacySaveJson(accountId: number): any | null {
  const row = raw.get('SELECT save_json FROM saves WHERE account_id = ?', accountId);
  if (!row) return null;
  try { return JSON.parse(row.save_json); } catch { return null; }
}
export function loadSaveJson(accountId: number): any | null {
  const row = raw.get('SELECT c.save_json FROM active_character a JOIN characters c ON c.id = a.character_id AND c.account_id = a.account_id WHERE a.account_id = ?', accountId);
  if (row) { try { return JSON.parse(row.save_json); } catch { return null; } }
  return legacySaveJson(accountId);
}
export function storeSaveJson(accountId: number, save: any): void {
  const id = activeCharacterId(accountId);
  if (id !== null) {
    raw.run('UPDATE characters SET save_json = ? WHERE id = ? AND account_id = ?', JSON.stringify(save), id, accountId);
    return;
  }
  raw.run('INSERT INTO saves (account_id, save_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(account_id) DO UPDATE SET save_json = excluded.save_json, updated_at = excluded.updated_at', accountId, JSON.stringify(save), Date.now());
}
/** Runs fn inside an immediate SQLite transaction so bank moves, upgrades and trades are atomic. */
export function transaction<T>(fn: () => T): T {
  if (!db) return fn();
  db.exec('BEGIN IMMEDIATE');
  try { const out = fn(); db.exec('COMMIT'); return out; }
  catch (e) { try { db.exec('ROLLBACK'); } catch { /* ignore */ } throw e; }
}

// ---------------------------------------------------------------- Titan Guard audit log
export function logGuard(account: string, kind: string, detail: string): void {
  try { raw.run('INSERT INTO guard_log (ts, account, kind, detail) VALUES (?, ?, ?, ?)', Date.now(), account, kind, detail); } catch { /* logging must never crash the server */ }
}

export function nowMs(): number { return Date.now(); }
