// Server-backed player mail. Every player can read, send, and delete letters; recipients get them across devices.
import { raw, loadSaveJson, legacySaveJson } from './db';
import { guard } from './guard';
import { maskProfanity } from './chatFilter';

export interface MailRow { id: number; from: string; subject: string; body: string; ts: number; read: boolean; }
const MAX_SUBJECT = 80, MAX_BODY = 600;

// The hero name of an account: the active character save (current accounts) first, then the legacy single save.
function heroNameOf(accountId: number): string {
  const active = loadSaveJson(accountId);
  if (active && active.name) return String(active.name);
  const legacy = legacySaveJson(accountId);
  if (legacy && legacy.name) return String(legacy.name);
  return 'Adventurer';
}
export function findAccountByHero(input: string): any | null {
  const name = String(input ?? '').trim().toLowerCase(); if (name.length < 2) return null;
  const byUser = raw.get('SELECT * FROM accounts WHERE username = ? COLLATE NOCASE', name); if (byUser) return byUser;
  // Current accounts: every character save in `characters` (active or not).
  for (const row of raw.all('SELECT account_id, save_json FROM characters')) {
    try { if (String(JSON.parse(row.save_json).name || '').trim().toLowerCase() === name) return raw.get('SELECT * FROM accounts WHERE id = ?', row.account_id); } catch { /* ignore */ }
  }
  // Legacy accounts: the single save in `saves` (migrated accounts included until they are moved).
  for (const sv of raw.all('SELECT account_id, save_json FROM saves')) {
    try { if (String(JSON.parse(sv.save_json).name || '').trim().toLowerCase() === name) return raw.get('SELECT * FROM accounts WHERE id = ?', sv.account_id); } catch { /* ignore */ }
  }
  return null;
}
export function seedWelcomeMail(accountId: number, heroName: string): void {
  const n = raw.get('SELECT COUNT(*) AS c FROM mail WHERE to_account = ?', accountId);
  if (Number(n?.c ?? 0) > 0) return;
  raw.run('INSERT INTO mail (from_account, from_name, to_account, to_name, subject, body, ts, read) VALUES (?, ?, ?, ?, ?, ?, ?, 0)',
    null, 'Citadel Steward', accountId, heroName, 'Welcome to Heavens Age', 'Your citadel welcomes you. A pickup pet and a fashion set are on loan to you for 7 days. Open your Hero sheet to see them. Visit the citadel mailboxes to write to other adventurers.', Date.now());
}
export function listMail(accountId: number): MailRow[] {
  return raw.all('SELECT * FROM mail WHERE to_account = ? ORDER BY ts DESC LIMIT 60', accountId).map((r: any) => ({ id: Number(r.id), from: String(r.from_name), subject: String(r.subject), body: String(r.body), ts: Number(r.ts), read: !!r.read }));
}
export function sendMail(fromAccount: number, accountName: string, toName: string, subject: string, body: string): { ok: boolean; message: string } {
  // Profanity filter on mail subject (the body is filtered too so the inbox stays clean).
  const subj = maskProfanity(String(subject ?? '').trim()).slice(0, MAX_SUBJECT); const text = maskProfanity(String(body ?? '').trim()).slice(0, MAX_BODY);
  if (subj.length < 2 || text.length < 2) return { ok: false, message: 'Fill in the subject and the message.' };
  const to = findAccountByHero(toName); if (!to) return { ok: false, message: `No adventurer named "${String(toName ?? '').slice(0, 24)}" exists.` };
  if (to.id === fromAccount) return { ok: false, message: 'You cannot mail yourself.' };
  if (!guard.allowAction(accountName, 'mail_send', 10, 0.5)) return { ok: false, message: 'Titan Guard: you are sending mail too fast.' };
  const toNameReal = heroNameOf(to.id);
  raw.run('INSERT INTO mail (from_account, from_name, to_account, to_name, subject, body, ts, read) VALUES (?, ?, ?, ?, ?, ?, ?, 0)', fromAccount, heroNameOf(fromAccount), to.id, toNameReal, subj, text, Date.now());
  return { ok: true, message: `Letter sent to ${toNameReal}.` };
}
export function markMailRead(accountId: number, id: number): boolean {
  const row = raw.get('SELECT id FROM mail WHERE id = ? AND to_account = ?', id, accountId);
  if (!row) return false;
  raw.run('UPDATE mail SET read = 1 WHERE id = ? AND to_account = ?', id, accountId);
  return true;
}
export function deleteMail(accountId: number, id: number): boolean {
  const r = raw.run('DELETE FROM mail WHERE id = ? AND to_account = ?', id, accountId); return !!r && Number((r as any).changes) > 0;
}
export function unreadMail(accountId: number): number { const r = raw.get('SELECT COUNT(*) AS c FROM mail WHERE to_account = ? AND read = 0', accountId); return Number(r?.c ?? 0); }
