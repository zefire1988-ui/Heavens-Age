// Guilds and weekly citadel sieges. Ownership is a title plus a 0-7% sales tax that goes to the guild bank.
import { raw } from './db';
import { guard } from './guard';
import { maskProfanity } from './chatFilter';

// Siege window: every Saturday 18:00-22:00 UTC (override with SIEGE_DAY / SIEGE_HOURS env vars).
const SIEGE_DAY = Math.max(0, Math.min(6, Number(process.env.SIEGE_DAY ?? 6)));
const [SH, EH] = (process.env.SIEGE_HOURS ?? '18-22').split('-').map((n) => Math.max(0, Math.min(24, Number(n) || 0)));
const WEEK = 7 * 24 * 60 * 60 * 1000;

export interface SiegeState { open: boolean; startsAt: number; endsAt: number; nextAt: number; label: string; }
export function siegeState(now = Date.now()): SiegeState {
  const d = new Date(now);
  const day = d.getUTCDay();
  const startOfToday = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const start = startOfToday + SH * 3600_000;
  const end = startOfToday + EH * 3600_000;
  const weekStart = startOfToday - ((day - SIEGE_DAY + 7) % 7) * 86_400_000;
  // Find the nearest window start (this week or next week).
  let ws = weekStart + SH * 3600_000, we = ws + Math.max(1, EH - SH) * 3600_000;
  if (now > we) { ws += WEEK; we += WEEK; }
  const open = now >= ws && now <= we;
  return { open, startsAt: ws, endsAt: we, nextAt: ws, label: 'Weekly siege: Saturday 18:00-22:00 UTC' };
}
export function siegeEndForWeek(now = Date.now()): number { return siegeState(now).endsAt; }

export interface Ownership { continent: number; guildId: number; guildName: string; tax: number; power: number; since: number; until: number; }
export function citadelOwners(now = Date.now()): Record<number, Ownership> {
  const out: Record<number, Ownership> = {};
  for (const r of raw.all('SELECT * FROM citadel_ownership')) {
    if (Number(r.until) < now) continue;
    out[Number(r.continent)] = { continent: Number(r.continent), guildId: Number(r.guild_id), guildName: String(r.guild_name), tax: Number(r.tax), power: Number(r.power), since: Number(r.since), until: Number(r.until) };
  }
  return out;
}

export interface GuildInfo { id: number; name: string; ownerAccount: number; bank: string; motd: string; members: { accountId: number; name: string; level: number; role: string }[]; }
export function guildOf(accountId: number): GuildInfo | null {
  const m = raw.get('SELECT * FROM guild_members WHERE account_id = ?', accountId); if (!m) return null;
  const g = raw.get('SELECT * FROM guilds WHERE id = ?', m.guild_id); if (!g) return null;
  const members: GuildInfo['members'] = [];
  for (const gm of raw.all('SELECT * FROM guild_members WHERE guild_id = ?', g.id)) {
    const acc = raw.get('SELECT id, username, role FROM accounts WHERE id = ?', gm.account_id);
    let level = 1; let name = acc?.username ?? 'Member';
    const sv = raw.get('SELECT save_json FROM saves WHERE account_id = ?', gm.account_id);
    if (sv) { try { const j = JSON.parse(sv.save_json); level = Number(j.level) || 1; name = j.name || name; } catch { /* ignore */ } }
    const sv2 = raw.get('SELECT role FROM accounts WHERE id = ?', gm.account_id);
    void sv2;
    members.push({ accountId: Number(gm.account_id), name, level, role: String(gm.role) });
  }
  return { id: Number(g.id), name: String(g.name), ownerAccount: Number(g.owner_account), bank: String(g.bank ?? '0'), motd: String(g.motd ?? ''), members };
}
export function addGuildBank(guildId: number, coins: number): void {
  const g = raw.get('SELECT bank FROM guilds WHERE id = ?', guildId); if (!g) return;
  raw.run('UPDATE guilds SET bank = ? WHERE id = ?', (BigInt(String(g.bank ?? '0')) + BigInt(Math.max(0, Math.floor(coins)))).toString(), guildId);
}
export function createGuild(accountId: number, heroName: string, accountName: string, name: string, level: number): { ok: boolean; message: string } {
  // Profanity filter on guild names (masked with asterisks before validation and storage).
  const nm = maskProfanity(name.trim()).slice(0, 24);
  if (nm.length < 3) return { ok: false, message: 'Guild name needs at least 3 characters.' };
  // Asterisks are allowed so a masked guild name still passes validation.
  if (!/^[A-Za-z0-9 '*_-]+$/.test(nm)) return { ok: false, message: 'Guild name can use letters, numbers, spaces, asterisks, apostrophes, dashes and underscores.' };
  if (raw.get('SELECT account_id FROM guild_members WHERE account_id = ?', accountId)) return { ok: true, message: 'You already belong to a guild.' };
  if (raw.get('SELECT id FROM guilds WHERE name = ? COLLATE NOCASE', nm)) return { ok: false, message: 'That guild name is already taken.' };
  if (!guard.allowAction(accountName, 'guild', 10, 2)) return { ok: false, message: 'Titan Guard: too many guild actions.' };
  const res = raw.run('INSERT INTO guilds (name, owner_account, created_at, bank) VALUES (?, ?, ?, ?)', nm, accountId, Date.now(), '0');
  raw.run('INSERT INTO guild_members (account_id, guild_id, role, joined_at) VALUES (?, ?, ?, ?)', accountId, Number(res.lastInsertRowid), 'leader', Date.now());
  void heroName; void level;
  return { ok: true, message: `Guild "${nm}" founded. One member: you.` };
}
/** Sets the guild message of the day. Only the leader can change it; the text is filtered on the server. */
export function setGuildMotd(accountId: number, text: string): { ok: boolean; message: string } {
  const guild = guildOf(accountId); if (!guild) return { ok: false, message: 'You are not in a guild.' };
  if (guild.ownerAccount !== accountId) return { ok: false, message: 'Only the guild leader can set the message of the day.' };
  const motd = maskProfanity(String(text ?? '').replace(/\s+/g, ' ').trim()).slice(0, 200);
  raw.run('UPDATE guilds SET motd = ? WHERE id = ?', motd, guild.id);
  return { ok: true, message: motd ? 'Guild message of the day saved.' : 'Guild message of the day cleared.' };
}
/** One attack per guild per citadel per siege window. The server computes the score and decides the winner. */
export function attackCitadel(accountId: number, accountName: string, continent: number, level: number, now = Date.now()): { ok: boolean; message: string; won?: boolean } {
  if (!Number.isInteger(continent) || continent < 0 || continent > 8) return { ok: false, message: 'Unknown citadel.' };
  const st = siegeState(now);
  if (!st.open) return { ok: false, message: `The siege window is closed. ${st.label}.` };
  const guild = guildOf(accountId); if (!guild) return { ok: false, message: 'You need a guild to attack a citadel flag.' };
  if (!guard.allowAction(accountName, 'siege', 10, 2)) return { ok: false, message: 'Titan Guard: too many siege actions.' };
  const owner = citadelOwners(now)[continent];
  if (owner && owner.guildId === guild.id) return { ok: false, message: 'Your guild already holds this citadel.' };
  const already = raw.get('SELECT id FROM sieges WHERE continent = ? AND guild_id = ? AND ts >= ? AND ts <= ?', continent, guild.id, st.startsAt, st.endsAt);
  if (already) return { ok: false, message: 'Your guild already attacked this citadel in this siege window.' };
  // Attack score: guild members' levels plus a server random roll. Defender: current owner's stored power, or an NPC garrison.
  const power = 40 + guild.members.reduce((a, m) => a + (m.accountId === accountId ? level : m.level), 0) + Math.floor(Math.random() * 25);
  const defender = owner ? owner.power : 30;
  const won = power > defender;
  raw.run('INSERT INTO sieges (ts, continent, guild_id, guild_name, score, won) VALUES (?, ?, ?, ?, ?, ?)', now, continent, guild.id, guild.name, power, won ? 1 : 0);
  if (won) {
    const prevTax = raw.get('SELECT tax FROM citadel_ownership WHERE continent = ?', continent);
    raw.run(`INSERT INTO citadel_ownership (continent, guild_id, guild_name, tax, power, since, until) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(continent) DO UPDATE SET guild_id = excluded.guild_id, guild_name = excluded.guild_name, tax = excluded.tax, power = excluded.power, since = excluded.since, until = excluded.until`,
      continent, guild.id, guild.name, Number(prevTax?.tax ?? 0), power, now, st.endsAt);
    return { ok: true, won: true, message: `${guild.name} storms the flag with a score of ${power} against ${owner ? owner.guildName + "'s" : 'the NPC garrison'} ${defender}. Your guild now holds this citadel until the next siege!` };
  }
  return { ok: true, won: false, message: `${guild.name} attacks with a score of ${power}, but ${owner ? owner.guildName : 'the NPC garrison'} holds with ${defender}. The flag stands.` };
}
/** Owning guild sets the sales tax (0-7%). Returns the new tax or an error. */
export function setCitadelTax(accountId: number, continent: number, taxRaw: number, now = Date.now()): { ok: boolean; message: string } {
  const tax = Math.floor(Number(taxRaw));
  if (!Number.isInteger(tax) || tax < 0 || tax > 7) return { ok: false, message: 'Sales tax must be a whole number from 0 to 7 percent.' };
  const owner = citadelOwners(now)[continent];
  if (!owner) return { ok: false, message: 'No guild holds this citadel.' };
  const guild = guildOf(accountId);
  if (!guild || guild.id !== owner.guildId || guild.ownerAccount !== accountId) return { ok: false, message: 'Only the owning guild leader can set this citadel tax.' };
  raw.run('UPDATE citadel_ownership SET tax = ? WHERE continent = ?', tax, continent);
  return { ok: true, message: `Citadel sales tax set to ${tax}%.` };
}
/** Owning guild members get a small bonus: +5% XP while their guild holds at least one citadel. */
export function guildBonus(accountId: number, now = Date.now()): number {
  const guild = guildOf(accountId); if (!guild) return 0;
  const owners = citadelOwners(now);
  return Object.values(owners).some((o) => o.guildId === guild.id) ? 0.05 : 0;
}
