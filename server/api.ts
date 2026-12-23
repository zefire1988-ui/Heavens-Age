// Account, session, password reset, OAuth and authoritative game-state API for Heavens Age.
import http from 'node:http';
import crypto from 'node:crypto';
import {
  dbAvailable, createAccount, findAccountByUsername, findAccountByEmail, accountById, setAccountPassword,
  createSession, accountFromSession, deleteSession, loadSaveJson, storeSaveJson, sha256, raw
} from './db';
import { createHeroSave, applyAction, snapshot } from './economy';
import { runGmCommand, type GmCtx } from './gm';
import { eventStatus } from './events';
import { listMail, sendMail as sendPlayerMail, markMailRead, deleteMail, seedWelcomeMail, unreadMail } from './mail';
import { dailyOffers, getDaySet, ensureExt, dayKey } from './quests';
import { levelFromXp } from '../shared/constants';
import { maskProfanity } from './chatFilter';
import { guard } from './guard';

type Json = (res: http.ServerResponse, code: number, body: unknown) => void;

const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;
function validPassword(p: string): boolean { return typeof p === 'string' && p.length >= 8 && p.length <= 128; }
function cleanHeroName(n: string): string { return String(n ?? '').trim().slice(0, 18); }
function bearer(req: http.IncomingMessage): string | null {
  const h = String(req.headers.authorization || '');
  return h.startsWith('Bearer ') ? h.slice(7).trim() : null;
}

// ---------------------------------------------------------------- optional mail sender (Resend)
const mailConfigured = (): boolean => !!process.env.RESEND_API_KEY;
async function sendMail(to: string, subject: string, html: string): Promise<{ ok: boolean; error?: string }> {
  if (!mailConfigured()) return { ok: false, error: 'Email is not set up yet on this server.' };
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.MAIL_FROM || 'Heavens Age <onboarding@resend.dev>', to: [to], subject, html })
    });
    if (!r.ok) { let d = ''; try { d = (await r.json())?.message ?? ''; } catch { /* ignore */ } return { ok: false, error: d || `Mail service returned ${r.status}.` }; }
    return { ok: true };
  } catch { return { ok: false, error: 'Could not reach the mail service.' }; }
}

// ---------------------------------------------------------------- optional Google OAuth
interface OAuthState { exp: number; }
const oauthStates = new Map<string, OAuthState>();
const googleEnabled = (): boolean => !!process.env.GOOGLE_CLIENT_ID && !!process.env.GOOGLE_CLIENT_SECRET;

function publicBase(req: http.IncomingMessage, fallbackPort: number): string {
  const proto = (req.headers['x-forwarded-proto'] as string) || 'http';
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || `localhost:${fallbackPort}`;
  return `${proto}://${host}`;
}

function issueSession(accountId: number): string { return createSession(accountId); }
function ensureSave(account: any): any {
  let save = loadSaveJson(account.id);
  if (!save) { save = createHeroSave(account.username); storeSaveJson(account.id, save); }
  return save;
}

export async function handleAuthApi(req: http.IncomingMessage, res: http.ServerResponse, url: URL, body: any, json: Json, PORT: number, gmCtx?: GmCtx): Promise<boolean> {
  const p = url.pathname;
  if (p === '/api/events/status' && req.method === 'GET') {
    const acc = accountFromSession(bearer(req));
    json(res, 200, { ok: true, ...eventStatus(acc ? acc.id : 0) });
    return true;
  }
  if (p === '/api/auth/providers' && req.method === 'GET') {
    json(res, 200, { accounts: dbAvailable, google: googleEnabled(), mail: mailConfigured(), demoPayments: !process.env.POLAR_API_KEY });
    return true;
  }
  if (p.startsWith('/api/auth/') || p.startsWith('/api/game/') || p.startsWith('/api/gm/') || p.startsWith('/api/mail/') || p.startsWith('/api/quest/') || p.startsWith('/api/guild/')) {
    if (!dbAvailable) { json(res, 503, { ok: false, error: 'The account database is not available on this server.' }); return true; }
  } else return false;

  // ---------------- register / login / logout / me
  if (p === '/api/auth/register' && req.method === 'POST') {
    const username = String(body.username ?? '').trim(); const password = String(body.password ?? '');
    const heroName = maskProfanity(cleanHeroName(body.heroName)); const email = body.email ? String(body.email).trim().slice(0, 120) : null;
    if (!USERNAME_RE.test(username)) { json(res, 400, { ok: false, error: 'Username must be 3-20 letters, numbers or underscores.' }); return true; }
    if (!validPassword(password)) { json(res, 400, { ok: false, error: 'Password must be at least 8 characters.' }); return true; }
    if (heroName.length < 2) { json(res, 400, { ok: false, error: 'Enter a hero name (2-18 characters).' }); return true; }
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { json(res, 400, { ok: false, error: 'That email address does not look valid.' }); return true; }
    if (findAccountByUsername(username)) { json(res, 409, { ok: false, error: 'That username is already taken.' }); return true; }
    if (email && findAccountByEmail(email)) { json(res, 409, { ok: false, error: 'That email is already used by another account.' }); return true; }
    let account: any;
    try { account = createAccount(username, password, email); } catch { json(res, 409, { ok: false, error: 'That username is already taken.' }); return true; }
    const save = createHeroSave(heroName);
    storeSaveJson(account.id, save);
    seedWelcomeMail(account.id, save.name);
    const token = issueSession(account.id);
    json(res, 200, { ok: true, token, username: account.username, role: account.role ?? 'player', save: snapshot(save, account.id) });
    return true;
  }
  if (p === '/api/auth/login' && req.method === 'POST') {
    const username = String(body.username ?? '').trim(); const password = String(body.password ?? '');
    const { verifyPassword } = await import('./db');
    const account = findAccountByUsername(username);
    // Always do the same work shape (generic error) so usernames are not revealed.
    if (!account || !verifyPassword(password, account.password_hash, account.password_salt)) {
      guard.refuse(username || 'unknown', 'login_failed', 'invalid username or password');
      json(res, 401, { ok: false, error: 'Wrong username or password.' }); return true;
    }
    const save = ensureSave(account);
    seedWelcomeMail(account.id, save.name);
    const token = issueSession(account.id);
    json(res, 200, { ok: true, token, username: account.username, role: account.role ?? 'player', save: snapshot(save, account.id) });
    return true;
  }
  if (p === '/api/auth/logout' && req.method === 'POST') {
    const t = bearer(req); if (t) deleteSession(t);
    json(res, 200, { ok: true }); return true;
  }
  if (p === '/api/auth/me' && req.method === 'GET') {
    const acc = accountFromSession(bearer(req));
    if (!acc) { json(res, 401, { ok: false, error: 'Not signed in.' }); return true; }
    const save = ensureSave(acc);
    json(res, 200, { ok: true, username: acc.username, provider: acc.provider, role: acc.role ?? 'player', save: snapshot(save, acc.id) });
    return true;
  }

  // ---------------- password reset
  if (p === '/api/auth/forgot' && req.method === 'POST') {
    if (!mailConfigured()) {
      // Never pretend an email was sent when no sender exists.
      json(res, 200, { ok: false, mailConfigured: false, error: 'Email is not set up yet on this server, so no password reset link can be sent. Use another account or ask the server owner to configure a mail sender (RESEND_API_KEY).' });
      return true;
    }
    const ident = String(body.identifier ?? '').trim();
    const account = findAccountByUsername(ident) || findAccountByEmail(ident);
    if (account && account.email) {
      const token = crypto.randomBytes(24).toString('hex');
      raw.run('INSERT INTO password_resets (token_hash, account_id, expires_at, used) VALUES (?, ?, ?, 0)', sha256(token), account.id, Date.now() + 30 * 60 * 1000);
      const link = `${publicBase(req, PORT)}/?reset=${token}`;
      const sent = await sendMail(account.email, 'Heavens Age password reset', `<p>Someone asked to reset the password for <b>${account.username}</b> on Heavens Age.</p><p><a href="${link}">Reset your password</a> (valid for 30 minutes).</p><p>If this was not you, ignore this mail.</p>`);
      if (!sent.ok) { json(res, 502, { ok: false, error: `The reset email could not be sent: ${sent.error}` }); return true; }
    }
    json(res, 200, { ok: true, message: 'If an account matches that username or email, a reset link is on its way.' });
    return true;
  }
  if (p === '/api/auth/reset' && req.method === 'POST') {
    const token = String(body.token ?? ''); const password = String(body.password ?? '');
    if (!validPassword(password)) { json(res, 400, { ok: false, error: 'Password must be at least 8 characters.' }); return true; }
    const row = raw.get('SELECT * FROM password_resets WHERE token_hash = ?', sha256(token));
    if (!row || row.used || row.expires_at < Date.now()) { json(res, 400, { ok: false, error: 'This reset link is invalid or has expired.' }); return true; }
    setAccountPassword(row.account_id, password);
    raw.run('UPDATE password_resets SET used = 1 WHERE token_hash = ?', sha256(token));
    raw.run('DELETE FROM sessions WHERE account_id = ?', row.account_id);
    json(res, 200, { ok: true, message: 'Password changed. You can sign in now.' });
    return true;
  }

  // ---------------- optional Google OAuth
  if (p === '/api/auth/google/start' && req.method === 'GET') {
    if (!googleEnabled()) { json(res, 503, { ok: false, error: 'Google sign-in is not set up on this server. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to enable it.' }); return true; }
    const state = crypto.randomBytes(16).toString('hex');
    oauthStates.set(state, { exp: Date.now() + 10 * 60 * 1000 });
    for (const [k, v] of oauthStates) if (v.exp < Date.now()) oauthStates.delete(k);
    const redirect = `${publicBase(req, PORT)}/api/auth/google/callback`;
    const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    u.searchParams.set('client_id', process.env.GOOGLE_CLIENT_ID!); u.searchParams.set('redirect_uri', redirect);
    u.searchParams.set('response_type', 'code'); u.searchParams.set('scope', 'openid email profile'); u.searchParams.set('state', state);
    res.writeHead(302, { Location: u.toString() }); res.end();
    return true;
  }
  if (p === '/api/auth/google/callback' && req.method === 'GET') {
    if (!googleEnabled()) { json(res, 503, { ok: false, error: 'Google sign-in is not configured.' }); return true; }
    const state = String(url.searchParams.get('state') || ''); const code = String(url.searchParams.get('code') || '');
    const st = oauthStates.get(state);
    if (!st || st.exp < Date.now() || !code) { res.writeHead(302, { Location: '/?auth=google_failed' }); res.end(); return true; }
    oauthStates.delete(state);
    try {
      const redirect = `${publicBase(req, PORT)}/api/auth/google/callback`;
      const tr = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code, client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, redirect_uri: redirect, grant_type: 'authorization_code' }) });
      const td: any = await tr.json(); if (!tr.ok || !td.access_token) throw new Error('token exchange failed');
      const ur = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${td.access_token}` } });
      const prof: any = await ur.json(); if (!ur.ok || !prof.sub) throw new Error('profile fetch failed');
      let account = raw.get('SELECT * FROM accounts WHERE provider = ? AND provider_id = ?', 'google', String(prof.sub));
      if (!account) {
        const email = prof.email ? String(prof.email).toLowerCase() : null;
        account = email ? findAccountByEmail(email) : null;
        if (account) raw.run("UPDATE accounts SET provider = 'google', provider_id = ? WHERE id = ?", String(prof.sub), account.id);
        else {
          const base = (String(prof.email || prof.name || 'hero').split('@')[0]).replace(/[^A-Za-z0-9_]/g, '').slice(0, 14) || 'hero';
          let username = base; for (let i = 0; findAccountByUsername(username) && i < 20; i++) username = `${base}${Math.floor(1000 + Math.random() * 9000)}`.slice(0, 20);
          account = createAccount(username, crypto.randomBytes(24).toString('hex'), email, 'google', String(prof.sub));
          const hero = cleanHeroName(prof.given_name || prof.name || username).slice(0, 18) || username;
          storeSaveJson(account.id, createHeroSave(hero.length >= 2 ? hero : username));
        }
      }
      ensureSave(account);
      const token = issueSession(account.id);
      res.writeHead(302, { Location: `/?session=${token}` }); res.end();
    } catch {
      res.writeHead(302, { Location: '/?auth=google_failed' }); res.end();
    }
    return true;
  }

  // ---------------- authoritative game state
  const acc = accountFromSession(bearer(req));
  if (!acc) { json(res, 401, { ok: false, error: 'Not signed in.' }); return true; }
  if (p === '/api/game/state' && req.method === 'GET') {
    const save = ensureSave(acc);
    json(res, 200, { ok: true, save: snapshot(save, acc.id), username: acc.username, role: acc.role ?? 'player', walletCents: Number((save as any).questExt?.walletCents ?? 0), unread: unreadMail(acc.id) });
    return true;
  }
  if (p === '/api/game/sync' && req.method === 'POST') {
    const out = applyAction(acc.id, acc.username, { type: 'sync', progress: body.progress });
    json(res, out.status ?? (out.ok ? 200 : 400), out); return true;
  }
  if (p === '/api/game/action' && req.method === 'POST') {
    const out = applyAction(acc.id, acc.username, body.action, { premiumCheck: (globalThis as any).__premiumCheck });
    json(res, out.status ?? (out.ok ? 200 : 400), out); return true;
  }
  if (p === '/api/gm/command' && req.method === 'POST') {
    if (String(acc.role) !== 'gm') { json(res, 403, { ok: false, error: 'GM role required.' }); return true; }
    const context: GmCtx = gmCtx ?? { announce: () => {}, kick: () => null, mute: () => null, spawn: () => null };
    const out = runGmCommand(acc, String(body.command ?? ''), context);
    json(res, out.ok ? 200 : 400, out); return true;
  }
  if (p === '/api/quest/daily' && req.method === 'GET') {
    const save = ensureSave(acc); ensureExt(save);
    const now = Date.now(); const level = levelFromXp(save.xp);
    const build = (kind: 'daily' | 'guild' | 'bounty') => { const { set, defs } = getDaySet(save, acc.id, kind, now); return defs.map((d, i) => ({ ...d, progress: set.items[i]?.progress ?? 0, done: !!set.items[i]?.done, claimed: !!set.items[i]?.claimed })); };
    json(res, 200, { ok: true, day: dayKey(now), level, daily: build('daily'), guild: build('guild'), bounty: build('bounty'), walletCents: Number((save as any).questExt?.walletCents ?? 0) });
    return true;
  }
  if (p === '/api/mail/list' && req.method === 'GET') { json(res, 200, { ok: true, mail: listMail(acc.id) }); return true; }
  if (p === '/api/mail/send' && req.method === 'POST') { const r = sendPlayerMail(acc.id, acc.username, String(body.to ?? ''), String(body.subject ?? ''), String(body.body ?? '')); json(res, r.ok ? 200 : 400, r); return true; }
  if (p === '/api/mail/read' && req.method === 'POST') { markMailRead(acc.id, Math.floor(Number(body.id))); json(res, 200, { ok: true }); return true; }
  if (p === '/api/mail/delete' && req.method === 'POST') { deleteMail(acc.id, Math.floor(Number(body.id))); json(res, 200, { ok: true }); return true; }
  if (p === '/api/guild/sieges' && req.method === 'GET') {
    const rows = raw.all('SELECT * FROM sieges ORDER BY ts DESC LIMIT 20');
    json(res, 200, { ok: true, sieges: rows, owners: Object.values((globalThis as any).__citadelOwners?.() ?? {}) }); return true;
  }
  json(res, 404, { ok: false, error: 'Not found.' });
  return true;
}
