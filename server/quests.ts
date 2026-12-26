// Server-side quest system: classic, 2000 main story, 400 side, daily (20/day), guild (20/day) and bounty (10/day) quests.
// Progress and rewards are validated and granted here; the client only reports what happened in play.
import type { PlayerSave, QuestDef } from '../shared/types';
import { xpForLevel, levelFromXp, clampXpForGates, LEVEL_CAP } from '../shared/constants';
import { xpRewardForLevel, formatCoins } from '../shared/formulas';
import { addItem, grantPremium } from '../src/systems/inventory';
import { items, classicQuests, mainQuests, sideQuests, sideById, monstersById, dungeonsById, bossesById } from './content';
import { guard } from './guard';
import { addEventScore } from './events';

export interface DailyItem { id: string; progress: number; done: boolean; claimed: boolean; }
export interface DaySet { day: string; items: DailyItem[]; }
export interface QuestExt { main: Record<string, number>; daily?: DaySet; guild?: DaySet; bounty?: DaySet; walletCents: number; }

export function dayKey(now = Date.now()): string { return new Date(now).toISOString().slice(0, 10); }

export function ensureExt(save: PlayerSave): QuestExt {
  const s = save as any;
  if (!s.questExt || typeof s.questExt !== 'object') s.questExt = { main: {}, walletCents: 0 };
  const ext = s.questExt as QuestExt;
  if (!ext.main || typeof ext.main !== 'object') ext.main = {};
  if (typeof ext.walletCents !== 'number') ext.walletCents = 0;
  s.guildId = s.guildId ?? null;
  return ext;
}

function hashStr(str: string): number { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rngFor(seed: number): () => number { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const allMonsters: any[] = [...monstersById.values()];
const allDungeons: any[] = [...dungeonsById.values()];
const allBosses: any[] = [...bossesById.values()];

export interface DailyDef { id: string; title: string; desc: string; kind: QuestDef['kind']; target: string; count: number; xp: number; coins: number; }

/** Deterministic daily offers for one account and UTC day. Each resets at server midnight (00:00 UTC). */
export function dailyOffers(kind: 'daily' | 'guild' | 'bounty', accountId: number, day: string, level: number): DailyDef[] {
  const rnd = rngFor(hashStr(`${kind}:${accountId}:${day}`));
  const lvl = Math.max(1, Math.min(LEVEL_CAP, level));
  const pickMob = (): any => allMonsters[Math.floor(rnd() * allMonsters.length)];
  const out: DailyDef[] = [];
  const n = kind === 'bounty' ? 10 : 20;
  for (let i = 0; i < n; i++) {
    const id = `${kind}:${day}:${i}`;
    const baseXp = Math.round(xpRewardForLevel(lvl) * (kind === 'bounty' ? 2.2 : 1.4));
    const baseCoins = Math.round((kind === 'guild' ? 700 : kind === 'bounty' ? 900 : 450) + lvl * (kind === 'guild' ? 40 : 34));
    if (kind === 'bounty') {
      if (i === n - 1) {
        const b = allBosses[Math.floor(rnd() * allBosses.length)] ?? allBosses[0];
        out.push({ id, title: `Final Bounty: ${b.name}`, desc: `Boss bounty of the day. Defeat the world boss ${b.name}. A rare drop and a 5% chance at a $0.25 premium shop coupon are rolled by the server on claim.`, kind: 'boss', target: b.id, count: 1, xp: baseXp * 3, coins: baseCoins * 4 });
      } else {
        const m = pickMob(); const count = 1 + Math.floor(rnd() * 3);
        out.push({ id, title: `Bounty: ${m.name}`, desc: `Hunt down ${count} ${m.name} for the bounty board.`, kind: 'kill', target: m.id, count, xp: baseXp, coins: baseCoins });
      }
      continue;
    }
    const r = rnd();
    if (kind === 'guild') {
      if (r < 0.6) { const m = pickMob(); const count = 8 + Math.floor(rnd() * 10); out.push({ id, title: `Guild Order ${i + 1}: ${m.name}`, desc: `Guild work: defeat ${count} ${m.name}.`, kind: 'kill', target: m.id, count, xp: baseXp, coins: baseCoins }); }
      else if (r < 0.8 && allBosses.length) { const b = allBosses[Math.floor(rnd() * allBosses.length)]; out.push({ id, title: `Guild Order ${i + 1}: ${b.name}`, desc: `Guild work: defeat the world boss ${b.name}.`, kind: 'boss', target: b.id, count: 1, xp: baseXp * 2, coins: baseCoins * 2 }); }
      else { const d = allDungeons[Math.floor(rnd() * allDungeons.length)]; out.push({ id, title: `Guild Order ${i + 1}: ${d.name}`, desc: `Guild work: clear ${d.name}.`, kind: 'dungeon', target: d.id, count: 1, xp: baseXp * 2, coins: baseCoins * 2 }); }
    } else {
      if (r < 0.68) { const m = pickMob(); const count = 5 + Math.floor(rnd() * 8); out.push({ id, title: `Daily: ${m.name}`, desc: `Daily task: defeat ${count} ${m.name}.`, kind: 'kill', target: m.id, count, xp: baseXp, coins: baseCoins }); }
      else if (r < 0.86 && allDungeons.length) { const d = allDungeons[Math.floor(rnd() * allDungeons.length)]; out.push({ id, title: `Daily: ${d.name}`, desc: `Daily task: clear ${d.name}.`, kind: 'dungeon', target: d.id, count: 1, xp: baseXp * 2, coins: baseCoins * 2 }); }
      else { out.push({ id, title: `Daily: Forge Work ${i + 1}`, desc: 'Daily task: temper any gear or accessory at a Forge Master.', kind: 'upgrade', target: 'any', count: 1, xp: baseXp, coins: baseCoins }); }
    }
  }
  return out;
}

/** Returns the state for today's set, resetting it when the UTC day changes (per account, stored in the save). */
export function getDaySet(save: PlayerSave, accountId: number, kind: 'daily' | 'guild' | 'bounty', now = Date.now()): { set: DaySet; defs: DailyDef[] } {
  const ext = ensureExt(save); const day = dayKey(now); const level = levelFromXp(save.xp);
  const existing = ext[kind];
  const set: DaySet = existing && existing.day === day ? existing : { day, items: dailyOffers(kind, accountId, day, level).map((d) => ({ id: d.id, progress: 0, done: false, claimed: false })) };
  (ext as any)[kind] = set;
  return { set, defs: dailyOffers(kind, accountId, day, level) };
}

export function grantXp(save: PlayerSave, raw: number): { levelsGained: number; newLevel: number } {
  if (raw <= 0) return { levelsGained: 0, newLevel: levelFromXp(save.xp) };
  const oldLevel = levelFromXp(save.xp);
  const next = Math.min(xpForLevel(LEVEL_CAP), clampXpForGates(Math.floor(save.xp + raw), save.lineId, save.tier));
  save.xp = Math.max(save.xp, next);
  const newLevel = levelFromXp(save.xp);
  const gained = Math.max(0, newLevel - oldLevel);
  if (gained > 0) (save as any).attrPoints = (Number((save as any).attrPoints) || 0) + gained * 5;
  return { levelsGained: gained, newLevel };
}

function rewardText(q: { xp: number; coins: number }): string { return `${q.xp} XP and ${formatCoins(BigInt(q.coins))} Omega Coins`; }
function completeClassic(save: PlayerSave, q: QuestDef): void {
  if (!save.quests.completed.includes(q.id)) save.quests.completed.push(q.id);
  delete save.quests.active[q.id];
  save.coins = (BigInt(save.coins ?? '0') + BigInt(q.coins)).toString();
  grantXp(save, q.xp);
  for (const iid of [q.item, q.item2]) if (iid) addItem(save, iid, 1, items);
}

/** Titan Guard-validated quest event. Advances every matching active quest and grants rewards server-side. */
export function applyQuestEvent(save: PlayerSave, accountId: number, accountName: string, ev: string, target: string, amount: number, now = Date.now()): { ok: boolean; message?: string; completed: string[] } {
  const kinds = ['kill', 'visit', 'dungeon', 'boss', 'upgrade', 'job'];
  if (!kinds.includes(ev)) { guard.refuse(accountName, 'quest_event', `unknown event ${String(ev).slice(0, 20)}`); return { ok: false, message: 'Titan Guard rejected the quest event.', completed: [] }; }
  if (typeof target !== 'string' || target.length > 64) { guard.refuse(accountName, 'quest_event', 'bad quest target'); return { ok: false, message: 'Titan Guard rejected the quest event.', completed: [] }; }
  if (ev === 'kill' && !monstersById.has(target) && target !== 'any') { guard.refuse(accountName, 'quest_event', `kill target ${target.slice(0, 32)} is not a real monster`); return { ok: false, message: 'Titan Guard rejected the quest event.', completed: [] }; }
  if (ev === 'boss' && !bossesById.has(target) && target !== 'any') { guard.refuse(accountName, 'quest_event', `boss target ${target.slice(0, 32)} is not a real boss`); return { ok: false, message: 'Titan Guard rejected the quest event.', completed: [] }; }
  if (ev === 'dungeon' && !dungeonsById.has(target) && target !== 'any') { guard.refuse(accountName, 'quest_event', `dungeon target ${target.slice(0, 32)} is not a real dungeon`); return { ok: false, message: 'Titan Guard rejected the quest event.', completed: [] }; }
  const amt = Math.floor(Number(amount));
  if (!Number.isInteger(amt) || amt < 1 || amt > 10) { guard.refuse(accountName, 'quest_event', `bad amount ${amount} for ${ev}`); return { ok: false, message: 'Titan Guard rejected the quest event.', completed: [] }; }
  if (!guard.allowAction(accountName, 'quest_event', 80, 12)) return { ok: false, message: 'Titan Guard: quest events too fast.', completed: [] };
  const complete = (id: string): void => { if (!completed.includes(id)) completed.push(id); };
  const completed: string[] = [];
  const level = levelFromXp(save.xp);
  const ext = ensureExt(save);

  // 1. Classic quests: auto-active by level, rewards on completion.
  for (const q of classicQuests.values()) {
    if (save.quests.completed.includes(q.id) || q.minLevel > level) continue;
    if (q.id === 'q_upgrade_1' && level < 3) continue;
    if (!(q.id in save.quests.active)) save.quests.active[q.id] = 0;
    if (q.kind !== ev || (q.target !== 'any' && q.target !== target)) continue;
    save.quests.active[q.id] = Math.min(q.count, (save.quests.active[q.id] ?? 0) + amt);
    if (save.quests.active[q.id] >= q.count) { completeClassic(save, q); complete(q.id); }
  }

  // 2. Main story chain: current quest of each continent advances in order.
  for (let c = 0; c < mainQuests.length; c++) {
    const chain = mainQuests[c]; if (!chain?.length) continue;
    const idx = Math.min(chain.length, Math.max(0, Math.floor(Number(ext.main[c]) || 0)));
    if (idx >= chain.length) continue;
    if (c > 0 && (ext.main[c - 1] ?? 0) < mainQuests[c - 1].length) continue;
    const q = chain[idx];
    if (q.minLevel > level) continue;
    if (q.kind !== ev || (q.target !== 'any' && q.target !== target)) continue;
    (ext.main as any)[`${c}_p`] = ((ext.main as any)[`${c}_p`] ?? 0) + amt;
    if ((ext.main as any)[`${c}_p`] >= q.count) {
      ext.main[c] = idx + 1; (ext.main as any)[`${c}_p`] = 0;
      save.coins = (BigInt(save.coins ?? '0') + BigInt(q.coins)).toString();
      grantXp(save, q.xp); complete(q.id);
    }
  }

  // 3. Side quests: the next two uncompleted side quests per continent that match the hero's level are active.
  for (let c = 0; c < 9; c++) {
    let activeCount = 0;
    for (const q of sideQuests) {
      if (q.continent !== c || save.quests.completed.includes(q.id) || q.minLevel > level) continue;
      if (activeCount >= 2) break;
      activeCount++;
      if (q.kind !== ev || (q.target !== 'any' && q.target !== target)) continue;
      const key = `side_p_${q.id}`;
      const p = Math.min(q.count, (Number(ext.main[key] ?? 0)) + amt);
      ext.main[key] = p;
      if (p >= q.count) {
        save.coins = (BigInt(save.coins ?? '0') + BigInt(q.coins)).toString();
        grantXp(save, q.xp); complete(q.id);
      }
    }
  }

  // 4. Daily, guild and bounty sets: track progress; rewards are paid on claim at the NPC.
  for (const kind of ['daily', 'guild', 'bounty'] as const) {
    const { set, defs } = getDaySet(save, accountId, kind, now);
    for (let i = 0; i < set.items.length; i++) {
      const it = set.items[i]; const def = defs[i]; if (!def || it.done) continue;
      if (def.kind !== ev || (def.target !== 'any' && def.target !== target)) continue;
      it.progress = Math.min(def.count, it.progress + amt);
      if (it.progress >= def.count) it.done = true;
    }
  }
  addEventScore(accountId, save.name, ev);
  return { ok: true, completed };
}

/** Claims one finished daily/guild/bounty quest. Rewards are granted once. Bounty #10 rolls the coupon drop here. */
export function claimDaily(save: PlayerSave, accountId: number, accountName: string, kind: 'daily' | 'guild' | 'bounty', index: number, now = Date.now()): { ok: boolean; message: string } {
  if (!guard.allowAction(accountName, 'quest_claim', 40, 6)) return { ok: false, message: 'Titan Guard: too many claims at once.' };
  const { set, defs } = getDaySet(save, accountId, kind, now);
  const it = set.items[index]; const def = defs[index];
  if (!it || !def) return { ok: false, message: 'That quest is not offered today.' };
  if (!it.done) return { ok: false, message: 'That quest is not finished yet.' };
  if (it.claimed) return { ok: false, message: 'That reward was already claimed.' };
  it.claimed = true;
  save.coins = (BigInt(save.coins ?? '0') + BigInt(def.coins)).toString();
  grantXp(save, def.xp);
  const guildId = Number((save as any).guildId) || 0;
  let extra = '';
  if (kind === 'bounty' && index === defs.length - 1) {
    // Final boss bounty: server-side roll for the rare coupon (5% → $0.25 demo credit in the premium wallet).
    const ext = ensureExt(save);
    const roll = Math.random();
    if (roll < 0.05) { ext.walletCents += 25; extra = ' The boss drops a $0.25 premium shop coupon! It was added to your premium wallet.'; }
    else { extra = ' The boss drops no coupon this time.'; }
  }
  if (kind === 'guild' && guildId) import('./guilds').then((g) => g.addGuildBank(guildId, 500)).catch(() => { /* ignore */ });
  return { ok: true, message: `Claimed: ${def.title}. +${rewardText(def)}.${extra}` };
}

export { sideById, grantPremium };
