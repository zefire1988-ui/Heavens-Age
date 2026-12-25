// Holiday event contests: server-side score tracking, winner selection and prize claims.
import { EVENTS, activeEvent, eventKey, eventWindow, recentFinishedEvents, nextEvent, eventDatesLabel, EVENT_PRIZE_OMEGA, type GameEventDef } from '../shared/events';
import { holidayBossForEvent } from '../shared/holidayBosses';
import { PETS, MOUNTS } from '../shared/pets';
import { FASHION_SETS } from '../shared/fashion';
import { raw } from './db';
import { guard } from './guard';
import { grantPremium } from '../src/systems/inventory';
import { items } from './content';
import { ensureExt } from './quests';
import type { PlayerSave } from '../shared/types';

const METRIC_COL: Record<string, string> = { kills: 'kills', bosses: 'bosses', dungeons: 'dungeons' };

/** Called from validated quest events. Adds contest points to the active event for this account. */
export function addEventScore(accountId: number, heroName: string, ev: string): void {
  const def = activeEvent(); if (!def) return;
  const key = eventKey(def, new Date());
  const add = ev === 'kill' ? { k: 1, b: 0, d: 0 } : ev === 'boss' ? { k: 0, b: 1, d: 0 } : ev === 'dungeon' ? { k: 0, b: 0, d: 1 } : null;
  if (!add) return;
  try {
    raw.run(`INSERT INTO event_scores (event_key, account_id, hero_name, kills, bosses, dungeons, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(event_key, account_id) DO UPDATE SET kills = kills + ?, bosses = bosses + ?, dungeons = dungeons + ?, hero_name = ?, updated_at = ?`,
      key, accountId, heroName, add.k, add.b, add.d, Date.now(), add.k, add.b, add.d, heroName, Date.now());
  } catch { /* scores must never break play */ }
}

function scoreOf(row: any, def: GameEventDef): number { return Number(row[METRIC_COL[def.contest.metric]] ?? 0); }

function topBoard(key: string, def: GameEventDef, limit = 10): { rank: number; hero: string; score: number }[] {
  const rows = raw.all('SELECT * FROM event_scores WHERE event_key = ?', key);
  rows.sort((a, b) => scoreOf(b, def) - scoreOf(a, def) || a.updated_at - b.updated_at);
  return rows.slice(0, limit).map((r, i) => ({ rank: i + 1, hero: String(r.hero_name), score: scoreOf(r, def) }));
}

/** Computes the top three for a finished event once and stores them as the official winners. */
export function ensureWinners(key: string, def: GameEventDef): void {
  const done = raw.get('SELECT event_key FROM event_done WHERE event_key = ?', key);
  if (done) return;
  raw.run('INSERT OR IGNORE INTO event_done (event_key, computed_at) VALUES (?, ?)', key, Date.now());
  const rows = raw.all('SELECT * FROM event_scores WHERE event_key = ?', key);
  rows.sort((a, b) => scoreOf(b, def) - scoreOf(a, def) || a.updated_at - b.updated_at);
  for (let i = 0; i < Math.min(3, rows.length); i++) {
    if (scoreOf(rows[i], def) <= 0) continue;
    raw.run('INSERT OR IGNORE INTO event_winners (event_key, rank, account_id, hero_name, score, claimed) VALUES (?, ?, ?, ?, ?, 0)', key, i + 1, rows[i].account_id, rows[i].hero_name, scoreOf(rows[i], def));
  }
}

export interface EventBossInfo {
  id: string; name: string; title: string; desc: string;
  weak: { name: string; desc: string; mult: number };
  drop: { baseId: string; name: string; desc: string; icon: string };
  attacks: { name: string; kind: string }[];
}
export interface EventStatus {
  /** server time the schedule was worked out */
  now: number;
  active: { id: string; name: string; blurb: string; icon: string; palette: number[]; contest: { name: string; desc: string; metric: string }; quest: GameEventDef['quest']; key: string; endsAt: number; timeLeftMs: number; dates: string; bossId: string; boss: EventBossInfo } | null;
  leaderboard: { rank: number; hero: string; score: number }[];
  me: { rank: number; score: number } | null;
  claimable: { key: string; eventId: string; name: string; rank: number; score: number; prize: string; claimed: boolean }[];
  schedule: { id: string; name: string; icon: string; start: [number, number]; end: [number, number]; contest: string; palette: number[]; dates: string; bossId: string; boss: string; live: boolean }[];
  next: { id: string; name: string; icon: string; start: [number, number]; dates: string; bossId: string; boss: string; startsAt: number; inMs: number } | null;
}

function prizeText(rank: number): string {
  return rank === 1 ? '1st prize: one premium market item (a free premium pet)' : rank === 2 ? '2nd prize: $1.00 premium market coupon (premium wallet credit)' : rank === 3 ? `3rd prize: ${EVENT_PRIZE_OMEGA.toLocaleString('en-US')} Omega Coins` : '';
}

export function eventStatus(accountId: number, now: Date = new Date()): EventStatus {
  const act = activeEvent(now);
  let active: EventStatus['active'] = null; let leaderboard: EventStatus['leaderboard'] = []; let me: EventStatus['me'] = null;
  if (act) {
    const key = eventKey(act, now); const w = eventWindow(act, now);
    const hb = holidayBossForEvent(act.id);
    const boss: EventBossInfo = hb
      ? { id: hb.id, name: hb.name, title: hb.title, desc: hb.desc, weak: hb.weak, drop: { baseId: hb.drop.baseId, name: hb.drop.name, desc: hb.drop.desc, icon: hb.drop.icon }, attacks: hb.abilities.map((a) => ({ name: a.name, kind: a.kind })) }
      : { id: act.boss, name: act.name, title: '', desc: '', weak: { name: '', desc: '', mult: 1 }, drop: { baseId: '', name: '', desc: '', icon: '' }, attacks: [] };
    active = { id: act.id, name: act.name, blurb: act.blurb, icon: act.icon, palette: act.palette, contest: act.contest, quest: act.quest, key, endsAt: w.end.getTime(), timeLeftMs: Math.max(0, w.end.getTime() - now.getTime()), dates: eventDatesLabel(act), bossId: act.boss, boss };
    leaderboard = topBoard(key, act);
    const rows = raw.all('SELECT * FROM event_scores WHERE event_key = ?', key);
    rows.sort((a, b) => scoreOf(b, act) - scoreOf(a, act) || a.updated_at - b.updated_at);
    const idx = rows.findIndex((r) => Number(r.account_id) === accountId);
    if (idx >= 0) me = { rank: idx + 1, score: scoreOf(rows[idx], act) };
  }
  const claimable: EventStatus['claimable'] = [];
  for (const f of recentFinishedEvents(now)) {
    ensureWinners(f.key, f.def);
    const w = raw.get('SELECT * FROM event_winners WHERE event_key = ? AND account_id = ?', f.key, accountId);
    if (w) claimable.push({ key: f.key, eventId: f.def.id, name: f.def.name, rank: Number(w.rank), score: Number(w.score), prize: prizeText(Number(w.rank)), claimed: !!w.claimed });
  }
  const nx = nextEvent(now);
  const nxBoss = nx ? holidayBossForEvent(nx.def.id) : null;
  return {
    now: now.getTime(),
    active, leaderboard, me, claimable,
    schedule: EVENTS.map((e) => ({ id: e.id, name: e.name, icon: e.icon, start: e.start, end: e.end, contest: e.contest.name, palette: e.palette, dates: eventDatesLabel(e), bossId: e.boss, boss: holidayBossForEvent(e.id)?.name ?? '', live: e.id === act?.id })),
    next: nx ? { id: nx.def.id, name: nx.def.name, icon: nx.def.icon, start: nx.def.start, dates: eventDatesLabel(nx.def), bossId: nx.def.boss, boss: nxBoss?.name ?? '', startsAt: nx.start.getTime(), inMs: nx.inMs } : null
  };
}

/** Claims a contest prize at the Holiday Handler. Only the server decides winners and grants prizes. */
export function claimEventPrize(save: PlayerSave, accountId: number, accountName: string, eventKeyWanted: string, now = new Date()): { ok: boolean; message: string } {
  return claimEvent(save, accountId, accountName, eventKeyWanted, now);
}

function claimEvent(save: PlayerSave, accountId: number, accountName: string, key: string, now: Date): { ok: boolean; message: string } {
  if (!guard.allowAction(accountName, 'event_claim', 10, 2)) return { ok: false, message: 'Titan Guard: too many prize claims.' };
  const finished = recentFinishedEvents(now).find((f) => f.key === key);
  if (!finished) return { ok: false, message: 'That event is still running or unknown. Winners are final after the event ends.' };
  ensureWinners(key, finished.def);
  const w = raw.get('SELECT * FROM event_winners WHERE event_key = ? AND account_id = ?', key, accountId);
  if (!w) return { ok: false, message: 'You did not place in the top three of that event.' };
  if (w.claimed) return { ok: false, message: 'That prize was already claimed.' };
  raw.run('UPDATE event_winners SET claimed = 1 WHERE event_key = ? AND account_id = ?', key, accountId);
  const rank = Number(w.rank); const ext = ensureExt(save);
  if (rank === 1) {
    const pool: { kind: 'pet' | 'mount' | 'fashion'; id: string }[] = [
      ...PETS.map((p) => ({ kind: 'pet' as const, id: p.id })), ...MOUNTS.map((m) => ({ kind: 'mount' as const, id: m.id })), ...FASHION_SETS.map((f) => ({ kind: 'fashion' as const, id: f.id }))
    ];
    const owned = new Set<string>([...save.pets, ...save.mounts, ...save.fashions]);
    const pickItem = pool.find((p) => !owned.has(p.id)) ?? pool[Math.floor(Math.random() * pool.length)];
    const r = grantPremium(save, pickItem.kind, pickItem.id, items);
    if (!r.ok) {
      // Nothing was granted: release the claim so the winner can try again (or another prize is picked next time).
      raw.run('UPDATE event_winners SET claimed = 0 WHERE event_key = ? AND account_id = ?', key, accountId);
      return { ok: false, message: r.message ?? 'The prize could not be granted. Nothing was claimed.' };
    }
    return { ok: true, message: `1st place prize claimed: ${r.message}` };
  }
  if (rank === 2) { ext.walletCents += 100; return { ok: true, message: '2nd place prize claimed: $1.00 premium market coupon added to your premium wallet as demo credit.' }; }
  save.coins = (BigInt(save.coins ?? '0') + EVENT_PRIZE_OMEGA).toString();
  return { ok: true, message: `3rd place prize claimed: ${EVENT_PRIZE_OMEGA.toLocaleString('en-US')} Omega Coins added.` };
}
