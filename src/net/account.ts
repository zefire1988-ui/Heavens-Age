// Account session, character roster and authoritative-state client for Heavens Age.
// The session token stays in localStorage; the server owns inventory, coins, upgrades, gifts and trades.
import type { PlayerSave } from '../../shared/types';
import { newSave } from '../systems/save';

export interface AccountInfo { username: string; heroName?: string; mailConfigured?: boolean; google?: boolean; demoPayments?: boolean; }

const TOKEN_KEY = 'heavens_age_session';
export function getSessionToken(): string | null { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } }
export function setSessionToken(token: string | null): void { try { if (token) localStorage.setItem(TOKEN_KEY, token); else localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ } }

export interface ApiResult { ok: boolean; status: number; data: any; }

export async function api(path: string, opts: { method?: string; body?: any; token?: string | null } = {}): Promise<ApiResult> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const token = opts.token ?? getSessionToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    const res = await fetch(path, { method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'), headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined });
    let data: any = {};
    try { data = await res.json(); } catch { data = {}; }
    return { ok: res.ok && data.ok !== false, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: { error: 'Could not reach the game server.' } };
  }
}

export async function serverStatus(): Promise<{ accounts: boolean; google: boolean; mail: boolean; demoPayments: boolean }> {
  const r = await api('/api/auth/providers');
  if (r.status === 0) return { accounts: false, google: false, mail: false, demoPayments: true };
  return { accounts: !!r.data.accounts, google: !!r.data.google, mail: !!r.data.mail, demoPayments: !!r.data.demoPayments };
}

export async function accountMe(): Promise<ApiResult> { return api('/api/auth/me'); }

/** Sends one asset intent to the server and returns the response ({ ok, message, save, result }). */
export async function sendAction(action: any): Promise<any> {
  const r = await api('/api/game/action', { body: { action } });
  if (r.status === 0) return null;
  if (r.status === 401) { setSessionToken(null); return { ok: false, message: 'Your session expired. Sign in again to keep server-side protection.', save: null }; }
  return { ...r.data, ok: !!r.data.ok };
}

/** Sends the progress-only fields. The server ignores any asset fields the client might include. */
export async function syncProgress(progress: any): Promise<ApiResult> { return api('/api/game/sync', { body: { progress } }); }

export function progressFromSave(save: any): any {
  return {
    xp: save.xp, level: save.level, lineId: save.lineId, tier: save.tier, rebirths: save.rebirths, attrs: save.attrs, attrPoints: save.attrPoints,
    hp: Math.round(save.hp ?? 0), mp: Math.round(save.mp ?? 0), pos: save.pos ? { x: save.pos.x, z: save.pos.z, continent: (save.pos as any).continent ?? (save.flags?.pos_continent ?? 0) } : undefined,
    playTime: save.playTime, quests: save.quests ? [...Object.entries(save.quests.active ?? {}).map(([id, progress]) => ({ id, progress: Number(progress) || 0, done: false, claimed: false })), ...(save.quests.completed ?? []).map((id: string) => ({ id, progress: 0, done: true, claimed: true }))] : undefined,
    clearedDungeons: save.clearedDungeons, visitedTowns: save.visitedTowns, flags: save.flags, settings: save.settings, name: save.name
  };
}

/** Builds a full client save from a server snapshot. Asset fields come only from the server. */
export function snapshotToSave(snap: any): PlayerSave {
  const save = newSave(snap?.name || 'Adventurer');
  if (!snap) return save;
  const copy = ['xp', 'race', 'lineId', 'tier', 'rebirths', 'attrPoints', 'hp', 'mp', 'clearedDungeons', 'visitedTowns', 'flags', 'settings', 'playTime', 'inventory', 'equipment', 'bank', 'coins', 'diamonds', 'pets', 'mounts', 'activePet', 'activeMount', 'mountActive', 'fashions', 'activeFashion', 'trial', 'itemAmpUntil', 'guildhouse', 'mail', 'role', 'guildId', 'guild', 'citadels', 'siege', 'questExt', 'walletCents'];
  for (const k of copy) if (snap[k] !== undefined && snap[k] !== null) (save as any)[k] = snap[k];
  if (snap.attrs) save.attrs = { ...save.attrs, ...snap.attrs };
  if (snap.pos) save.pos = { ...save.pos, ...snap.pos };
  if (Array.isArray(snap.quests)) {
    const active: Record<string, number> = {}; const completed: string[] = []; const claimed: string[] = [];
    for (const q of snap.quests) { if (!q || typeof q.id !== 'string') continue; if (q.done || q.claimed) { completed.push(q.id); if (q.claimed) claimed.push(q.id); } else active[q.id] = Math.max(0, Number(q.progress) || 0); }
    save.quests = { active, completed, claimed };
  }
  if (snap.trial) save.trial = { petId: null, fashionId: null, until: 0, ...snap.trial };
  save.level = snap.level ?? save.level;
  return save;
}
