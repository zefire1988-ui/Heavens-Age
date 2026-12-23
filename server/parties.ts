// Dungeon Party Finder: 3-player parties, solo or group queue, server matching, 60s AI fill, countdown and end rules.
// Pure logic with injected clock and sender so it can be tested without sockets.
import crypto from 'node:crypto';

export type PartyRole = 'tank' | 'healer' | 'dps';
export const PARTY_SIZE = 3;
export const FILL_MS = 60_000;
const ROLES: PartyRole[] = ['tank', 'healer', 'dps'];

export interface PartyDungeon { id: string; name: string; level: number; continent?: number; }
export interface PartyMemberInfo { token: string; name: string; ai: boolean; role: PartyRole; lineId: string | null; tier: number; level: number; maxHp: number; }
export interface QueueEntry { token: string; name: string; lineId: string | null; tier: number; level: number; maxHp: number; role: PartyRole; dungeonId: string; queuedAt: number; groupId: string | null; }
interface Group { id: string; leader: string; members: string[]; dungeonId: string | null; }
interface Party { id: string; dungeonId: string; dungeonName: string; level: number; leader: string; members: PartyMemberInfo[]; aiCount: number; done: Set<string>; }

type Sender = (token: string, msg: any) => void;
const AI_NAMES: Record<PartyRole, string[]> = {
  tank: ['Bryn the Bulwark', 'Haldor Ironwall', 'Sigrun Shieldborn'],
  healer: ['Mender Ylva', 'Sister Aldis', 'Runa Lighthand'],
  dps: ['Ulf Quickdraw', 'Skadi Fleetfoot', 'Torvi Stormshot']
};
const AI_LINE: Record<PartyRole, string> = { tank: 'mercenary', healer: 'magician', dps: 'archer' };

export class PartyManager {
  private send: Sender;
  private now: () => number;
  private dungeons: Map<string, PartyDungeon>;
  private nameOf: (token: string) => string;
  private online: (token: string) => boolean;

  private groups = new Map<string, Group>();
  private tokenGroup = new Map<string, string>();
  private invites = new Map<string, { from: string; fromName: string; exp: number }>();
  private queue = new Map<string, QueueEntry>();
  /** token -> the dungeon it queued for; used for "already queued" checks. */
  private queuedDungeon = new Map<string, string>();
  private parties = new Map<string, Party>();
  private partyOfToken = new Map<string, string>();
  private groupOfFormed = new Map<string, string>(); // token -> partyId

  constructor(opts: { send: Sender; now?: () => number; dungeons: Map<string, PartyDungeon>; nameOf: (token: string) => string; online: (token: string) => boolean }) {
    this.send = opts.send; this.now = opts.now ?? (() => Date.now()); this.dungeons = opts.dungeons; this.nameOf = opts.nameOf; this.online = opts.online;
  }

  // ------------------------------------------------------------ group lobby (premade group of up to 3)
  groupMembers(token: string): string[] { const gid = this.tokenGroup.get(token); const g = gid ? this.groups.get(gid) : null; return g ? [...g.members] : [token]; }
  sendGroupUpdate(g: Group): void {
    const members = g.members.map((t) => ({ token: t, name: this.nameOf(t), leader: t === g.leader }));
    for (const t of g.members) this.send(t, { t: 'party:update', members, leader: g.leader, dungeonId: g.dungeonId ?? null, formed: false });
  }
  invite(from: string, to: string): void {
    if (!from || !to || from === to) { this.send(from, { t: 'error', message: 'Choose another player to invite.' }); return; }
    if (this.partyOfToken.has(to)) { this.send(from, { t: 'error', message: `${this.nameOf(to)} is already in a dungeon party.` }); return; }
    if (this.online && !this.online(to)) { this.send(from, { t: 'error', message: 'That player is not online.' }); return; }
    const gid = this.tokenGroup.get(from); const g = gid ? this.groups.get(gid) : null;
    if (g && g.members.length >= PARTY_SIZE) { this.send(from, { t: 'error', message: 'Your party is already full (3 players).' }); return; }
    this.invites.set(`${from}>${to}`, { from, fromName: this.nameOf(from), exp: this.now() + 30_000 });
    this.send(to, { t: 'party:invite', from, fromName: this.nameOf(from) });
    this.send(from, { t: 'party:notice', message: `Party invite sent to ${this.nameOf(to)}.` });
  }
  accept(from: string, to: string): void {
    const key = `${from}>${to}`; const inv = this.invites.get(key);
    if (!inv || inv.exp < this.now()) { this.send(to, { t: 'error', message: 'The party invite expired.' }); return; }
    this.invites.delete(key);
    if (this.partyOfToken.has(from) || this.partyOfToken.has(to)) { this.send(to, { t: 'error', message: 'One of you is already in a dungeon party.' }); return; }
    let g = this.groupOf(from);
    if (!g) { g = { id: 'g_' + crypto.randomBytes(4).toString('hex'), leader: from, members: [from], dungeonId: null }; this.groups.set(g.id, g); this.tokenGroup.set(from, g.id); }
    const toGroup = this.groupOf(to);
    if (toGroup && toGroup.id !== g.id) { this.send(to, { t: 'error', message: 'You are already in another party group. Leave it first.' }); return; }
    if (g.members.length >= PARTY_SIZE) { this.send(to, { t: 'error', message: 'That party is already full (3 players).' }); return; }
    if (!g.members.includes(to)) { g.members.push(to); this.tokenGroup.set(to, g.id); }
    this.sendGroupUpdate(g);
    if (g.members.length >= PARTY_SIZE) this.send(to, { t: 'party:notice', message: 'Your group is full. Pick a dungeon in the Party Finder to queue.' });
  }
  decline(from: string, to: string): void {
    this.invites.delete(`${from}>${to}`);
    this.send(from, { t: 'party:notice', message: `${this.nameOf(to)} declined your party invite.` });
  }
  private groupOf(token: string): Group | null { const id = this.tokenGroup.get(token); return id ? this.groups.get(id) ?? null : null; }
  leaveGroup(token: string): void {
    const g = this.groupOf(token); if (!g) return;
    g.members = g.members.filter((t) => t !== token); this.tokenGroup.delete(token);
    if (g.members.length <= 1) {
      for (const t of g.members) { this.tokenGroup.delete(t); this.send(t, { t: 'party:update', members: [{ token: t, name: this.nameOf(t), leader: true }], leader: t, dungeonId: null, formed: false }); }
      this.groups.delete(g.id);
    } else { if (g.leader === token) g.leader = g.members[0]; this.sendGroupUpdate(g); }
  }

  // ------------------------------------------------------------ queue and matching
  queueFor(token: string, data: { dungeonId: string; role?: string; lineId?: string | null; tier?: number; maxHp?: number; level?: number }): void {
    const dungeonId = String(data.dungeonId ?? ''); const dungeon = this.dungeons.get(dungeonId);
    if (!dungeon) { this.send(token, { t: 'error', message: 'Unknown dungeon.' }); return; }
    if (this.partyOfToken.has(token)) { this.send(token, { t: 'error', message: 'You are already in a dungeon party.' }); return; }
    const role: PartyRole = ROLES.includes(data.role as PartyRole) ? data.role as PartyRole : 'dps';
    const g = this.groupOf(token);
    const memberTokens = g ? g.members.filter((t) => this.online(t)) : [token];
    if (memberTokens.some((t) => this.partyOfToken.has(t))) { this.send(token, { t: 'error', message: 'A group member is already in a dungeon party.' }); return; }
    for (const t of memberTokens) this.cancelEntry(t, false);
    const now = this.now();
    const gid = g && g.members.length > 1 ? g.id : null;
    if (g) g.dungeonId = dungeonId;
    for (const t of memberTokens) {
      const entry: QueueEntry = {
        token: t, name: this.nameOf(t), lineId: data.lineId ?? null, tier: Number(data.tier) || 0, level: Math.max(1, Number(data.level) || 1),
        maxHp: Math.max(1, Number(data.maxHp) || 100), role: t === token ? role : 'dps', dungeonId, queuedAt: now, groupId: gid
      };
      this.queue.set(t, entry); this.queuedDungeon.set(t, dungeonId);
    }
    // Countdown until AI mercenaries fill the missing spots: 60 seconds from the first queued player for this dungeon.
    const earliest = this.earliestFor(dungeonId, now);
    const fillAt = earliest + FILL_MS;
    for (const t of memberTokens) this.sendQueued(t, dungeonId, fillAt);
    this.tick();
  }
  private earliestFor(dungeonId: string, now: number): number {
    let t = now;
    for (const e of this.queue.values()) if (e.dungeonId === dungeonId) t = Math.min(t, e.queuedAt);
    return t;
  }
  private sendQueued(token: string, dungeonId: string, fillAt: number): void {
    const d = this.dungeons.get(dungeonId); if (!d) return;
    const entries = [...this.queue.values()].filter((e) => e.dungeonId === dungeonId);
    const members = entries.map((e) => ({ token: e.token, name: e.name, role: e.role }));
    const groupSize = this.groupMembers(token).filter((t) => this.queue.has(t)).length;
    this.send(token, { t: 'party:queued', dungeonId, dungeonName: d.name, level: d.level, fillAt, members, groupSize, partySize: PARTY_SIZE });
  }
  cancelQueue(token: string): void {
    const g = this.groupOf(token);
    const tokens = g ? g.members : [token];
    let any = false;
    for (const t of tokens) if (this.cancelEntry(t, true)) any = true;
    if (g) g.dungeonId = null;
    if (any) for (const t of tokens) this.send(t, { t: 'party:cancelled' });
  }
  private cancelEntry(token: string, notify: boolean): boolean {
    const e = this.queue.get(token); if (!e) return false;
    this.queue.delete(token); this.queuedDungeon.delete(token);
    void notify;
    return true;
  }

  /** Checks the queue: forms parties of 3 for each dungeon, and fills with AI mercenaries after 60 seconds. */
  tick(now = this.now()): void {
    const byDungeon = new Map<string, QueueEntry[]>();
    for (const e of this.queue.values()) { const list = byDungeon.get(e.dungeonId) ?? []; list.push(e); byDungeon.set(e.dungeonId, list); }
    for (const [dungeonId, list] of byDungeon) {
      const dungeon = this.dungeons.get(dungeonId); if (!dungeon) continue;
      list.sort((a, b) => a.queuedAt - b.queuedAt);
      let remaining = list;
      while (remaining.length > 0) {
        const picked = this.pickParty(remaining);
        if (picked.length >= PARTY_SIZE) { this.formParty(picked, dungeon, now); remaining = remaining.filter((e) => !picked.includes(e)); continue; }
        // Not enough real players for a full party: fill with AI mercenaries once the 60s countdown is over.
        if (now - remaining[0].queuedAt >= FILL_MS) { this.formParty(remaining.slice(0, PARTY_SIZE), dungeon, now); remaining = []; break; }
        break;
      }
    }
  }
  /** Picks up to 3 entries, keeping premade groups together when possible. */
  private pickParty(list: QueueEntry[]): QueueEntry[] {
    const picked: QueueEntry[] = [];
    for (const e of list) {
      if (picked.length >= PARTY_SIZE) break;
      if (picked.includes(e)) continue;
      const mates = e.groupId ? list.filter((o) => o.groupId === e.groupId) : [e];
      const fresh = mates.filter((o) => !picked.includes(o));
      if (picked.length + fresh.length > PARTY_SIZE) continue;
      picked.push(...fresh);
    }
    return picked;
  }
  private formParty(entries: QueueEntry[], dungeon: PartyDungeon, now: number): void {
    if (entries.length === 0) return;
    const id = 'p_' + crypto.randomBytes(5).toString('hex');
    const members: PartyMemberInfo[] = entries.map((e) => ({ token: e.token, name: e.name, ai: false, role: e.role, lineId: e.lineId, tier: e.tier, level: e.level, maxHp: e.maxHp }));
    // AI mercenaries fill the missing classes for the dungeon level.
    const present = new Set(members.map((m) => m.role));
    let aiN = 0;
    const addAi = (role: PartyRole): void => {
      const names = AI_NAMES[role]; const name = names[(dungeon.level + aiN) % names.length];
      const lvl = Math.max(1, Math.round(dungeon.level));
      members.push({ token: `ai_${id}_${aiN}`, name, ai: true, role, lineId: AI_LINE[role], tier: dungeon.level >= 150 ? 2 : dungeon.level >= 60 ? 1 : 0, level: lvl, maxHp: Math.round(160 + lvl * 28) });
      aiN++;
    };
    for (const role of ROLES) { if (members.length >= PARTY_SIZE) break; if (!present.has(role)) { addAi(role); present.add(role); } }
    while (members.length < PARTY_SIZE) addAi('dps');
    const party: Party = { id, dungeonId: dungeon.id, dungeonName: dungeon.name, level: dungeon.level, leader: entries[0].token, members, aiCount: aiN, done: new Set() };
    this.parties.set(id, party);
    for (const e of entries) { this.queue.delete(e.token); this.queuedDungeon.delete(e.token); this.partyOfToken.set(e.token, id); if (e.groupId) { const g = this.groups.get(e.groupId); if (g) { for (const t of g.members) { this.tokenGroup.delete(t); this.groupOfFormed.set(t, id); } this.groups.delete(g.id); } } }
    void now;
    const msg = { t: 'party:found', id, dungeonId: dungeon.id, dungeonName: dungeon.name, level: dungeon.level, leader: party.leader, members, aiCount: aiN };
    for (const e of entries) this.send(e.token, msg);
  }

  // ------------------------------------------------------------ during the run
  partyFor(token: string): Party | null { const id = this.partyOfToken.get(token); return id ? this.parties.get(id) ?? null : null; }
  private others(party: Party, token: string): string[] { return party.members.filter((m) => !m.ai && m.token !== token).map((m) => m.token); }
  /** Marks a real member as finished. When every real member is done, the run ends for the rest. */
  done(token: string, reason = 'left'): void {
    const party = this.partyFor(token); if (!party) return;
    party.done.add(token);
    const real = party.members.filter((m) => !m.ai).map((m) => m.token);
    if (real.every((t) => party.done.has(t))) this.endParty(party, reason);
  }
  bossDead(token: string): void {
    const party = this.partyFor(token); if (!party) return;
    this.endParty(party, 'boss');
  }
  private endParty(party: Party, reason: string): void {
    if (!this.parties.has(party.id)) return;
    this.parties.delete(party.id);
    for (const m of party.members) if (!m.ai) { this.partyOfToken.delete(m.token); this.groupOfFormed.delete(m.token); this.send(m.token, { t: 'party:end', reason, partyId: party.id }); }
  }
  /** Boss HP share: relayed to the other real members of the same party. */
  relayBoss(token: string, hp: number, maxHp: number): void {
    const party = this.partyFor(token); if (!party) return;
    const h = Math.max(0, Math.round(Number(hp) || 0)); const mx = Math.max(1, Math.round(Number(maxHp) || 1));
    for (const t of this.others(party, token)) this.send(t, { t: 'party:boss', hp: h, maxHp: mx, from: token });
  }
  /** XP share: the other members each receive the amount and claim it through their own checked XP action. */
  relayXp(token: string, amount: number): void {
    const party = this.partyFor(token); if (!party) return;
    const amt = Math.max(0, Math.min(1_000_000, Math.round(Number(amount) || 0))); if (!amt) return;
    for (const t of this.others(party, token)) this.send(t, { t: 'party:xp', amount: amt, from: token });
  }
  /** Loot share: one drop goes to one chosen real member of the party. */
  relayLoot(token: string, baseId: string, count: number, to: string): void {
    const party = this.partyFor(token); if (!party) return;
    if (!party.members.some((m) => !m.ai && m.token === to)) return;
    this.send(to, { t: 'party:loot', baseId: String(baseId).slice(0, 60), count: Math.max(1, Math.min(99, Math.floor(Number(count) || 1))), from: token });
  }
  disconnected(token: string): void {
    this.invites.delete(`${token}>${token}`);
    for (const key of [...this.invites.keys()]) if (key.startsWith(`${token}>`) || key.endsWith(`>${token}`)) this.invites.delete(key);
    const party = this.partyFor(token);
    if (party) { this.done(token, 'left'); return; }
    if (this.queue.has(token)) this.cancelQueue(token);
    this.leaveGroup(token);
  }
}
