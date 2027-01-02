// Titan Guard: server-side anti-cheat. It checks movement, cooldowns and asset claims against server rules,
// rate limits packets, and writes every refusal (player, reason, time) to the guard_log table and the console.
import fs from 'node:fs';
import path from 'node:path';
import { logGuard } from './db';
import { HOLIDAY_BOSSES } from '../shared/holidayBosses';
import { HERO_SPRINT_MPS } from '../shared/movement';
import { MOUNT_SPEED_MPS } from '../shared/pets';

const ROOT = process.cwd();
function readJson(rel: string): any { try { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')); } catch { return null; } }

// Loot pool built from the generated content tables: only real drop-table items can be claimed.
const lootPool = new Set<string>();
(function buildLootPool() {
  const monsters = readJson('src/data/generated/monsters.json');
  const world = readJson('src/data/generated/world.json');
  const dungeons = readJson('src/data/generated/dungeons.json');
  const items = readJson('src/data/generated/items.json');
  for (const m of monsters?.monsters ?? []) for (const d of m.drops ?? []) lootPool.add(d.baseId);
  for (const b of world?.worldBosses ?? []) for (const l of b.loot ?? []) lootPool.add(l.baseId);
  // Holiday boss loot: seasonal trophies and their extra drops come straight from the shared boss table.
  for (const b of HOLIDAY_BOSSES) { lootPool.add(b.drop.baseId); for (const l of b.loot ?? []) lootPool.add(l.baseId); }
  for (const d of dungeons?.dungeons ?? []) { /* set pieces are added below from every set */ }
  for (const s of items?.sets ?? []) for (const p of s.pieces ?? []) lootPool.add(p);
  for (const id of ['stone_eq_1', 'stone_eq_2', 'stone_eq_3', 'stone_eq_4', 'stone_acc_1', 'stone_acc_2', 'stone_acc_3', 'stone_acc_4', 'scroll_k', 'scroll_v', 'elixir_hero', 'potion_health', 'potion_mana', 'dungeon_key']) lootPool.add(id);
  for (let ti = 0; ti < 4; ti++) for (const slot of ['acc_amulet', 'acc_earring', 'acc_bracelet', 'acc_ring']) lootPool.add(`${slot}_t${ti}_v0`);
})();

interface Bucket { tokens: number; last: number; }
interface MoveState {
  x: number; z: number; t: number; continent: number; mounted: boolean; inDungeon: boolean; speed: number;
  travelDist: number;      // metres reported since the last reset
  travelAllowance: number; // time-based metres allowed since the last reset
  jumpDist: number;        // total length of long unflagged steps since the last reset
}
// Server speed limits: the real client speeds from shared/movement.ts and shared/pets.ts, plus a 10% margin for
// frame spikes and rounding. A future speed change on the client updates the guard with it.
const SPEED_MARGIN = 1.1;
const MAX_FOOT_SPEED = HERO_SPRINT_MPS * SPEED_MARGIN;   // 20 mph run * 1.22 Shift sprint, plus margin
const MAX_MOUNT_SPEED = MOUNT_SPEED_MPS * SPEED_MARGIN;  // 50 mph mount, plus margin
const ACCEL_LIMIT = 60;        // m/s^2 between reports
const TELEPORT_STEP = 140;     // a single jump larger than this is a teleport unless flagged
const JUMP_STEP = 60;          // a single report larger than this is a jump, not one frame of normal running
const JUMP_BUDGET = 150;       // total unflagged jump distance allowed since the last reset
const PACKET_GRACE = 2.5;      // metres per report for packet jitter
const TRAVEL_GRACE = 30;       // metres of head start in the time-based travel budget after each reset

export interface GuardResult { ok: boolean; reason?: string; }

export class TitanGuard {
  private buckets = new Map<string, Bucket>();
  private moves = new Map<string, MoveState>();
  private lastBossHit = new Map<string, number>();
  refusalCount = 0;

  private bucket(account: string, capacity = 80): Bucket {
    let b = this.buckets.get(account);
    if (!b) { b = { tokens: capacity, last: Date.now() }; this.buckets.set(account, b); }
    return b;
  }
  /** Token-bucket packet limiter. Every refused packet is logged. */
  allowPacket(account: string, cost = 1, capacity = 80, refillPerSec = 25): boolean {
    const b = this.bucket(account, capacity); const now = Date.now();
    b.tokens = Math.min(capacity, b.tokens + ((now - b.last) / 1000) * refillPerSec); b.last = now;
    if (b.tokens < cost) { this.refuse(account, 'packet_rate', `burst limit exceeded (cost ${cost})`); return false; }
    b.tokens -= cost; return true;
  }
  allowAction(account: string, kind: string, capacity: number, refillPerSec: number, cost = 1): boolean {
    const key = `act:${kind}:${account}`;
    let b = this.buckets.get(key);
    if (!b) { b = { tokens: capacity, last: Date.now() }; this.buckets.set(key, b); }
    const now = Date.now();
    b.tokens = Math.min(capacity, b.tokens + ((now - b.last) / 1000) * refillPerSec); b.last = now;
    if (b.tokens < cost) { this.refuse(account, 'action_rate', `${kind} rate limit exceeded`); return false; }
    b.tokens -= cost; return true;
  }

  refuse(account: string, kind: string, detail: string): void {
    this.refusalCount++;
    logGuard(account, kind, detail);
    try { console.warn(`[titan-guard] REFUSED account=${account} reason=${kind} at=${new Date().toISOString()} detail=${detail}`); } catch { /* ignore */ }
  }

  /**
   * Checks one movement report. Rejects speed hacks, impossible acceleration and unflagged teleports.
   *
   * Travel budget: there is no fixed total-distance cap. Every report adds speedLimit * dt to travelAllowance
   * (starting at TRAVEL_GRACE) and adds its distance to travelDist. A player who walks, sprints or rides a mount
   * at or below the allowed speed never runs out of budget, no matter how far they go. The budget catches
   * sustained over-speed travel instead. A single report longer than TELEPORT_STEP is always a teleport; a report
   * longer than JUMP_STEP is a jump and counts against JUMP_BUDGET, so a chain of small unflagged jumps is refused
   * as teleport even when each jump is slower than running.
   *
   * Refusal rule: a refused packet is not accepted (the server does not store that position), the refusal is
   * logged, and the movement anchor is resynced to the reported position and time. This means an honest player
   * is never frozen by a false positive: the next normal packet from where they really are is accepted. The
   * travel counters and jump distance are kept across the resync, so repeating the cheat does not clear it.
   * Movement state resets on a flagged fast travel (tp), a continent change, a dungeon/arena enter or leave, and
   * on the first report for an account.
   */
  checkMove(account: string, x: number, z: number, continent: number, inDungeon: boolean, mounted: boolean, tpFlag: boolean, now = Date.now()): GuardResult {
    if (!Number.isFinite(x) || !Number.isFinite(z) || Math.abs(x) > 6200 || Math.abs(z) > 7700) { this.refuse(account, 'movement_bounds', `out of bounds x=${x} z=${z}`); return { ok: false, reason: 'movement_bounds' }; }
    // Fresh state: first report for the account, or a legitimate scene change (continent change, dungeon/arena
    // enter or leave, or a flagged fast travel/teleport). Everything, including the travel budget, starts clean.
    const fresh = (): MoveState => ({ x, z, t: now, continent, mounted, inDungeon, speed: 0, travelDist: 0, travelAllowance: TRAVEL_GRACE, jumpDist: 0 });
    const prev = this.moves.get(account);
    if (!prev) { this.moves.set(account, fresh()); return { ok: true }; }
    if (continent !== prev.continent || inDungeon !== prev.inDungeon || tpFlag) { this.moves.set(account, fresh()); return { ok: true }; }
    const dt = Math.max(0.02, (now - prev.t) / 1000);
    const dx = x - prev.x, dz = z - prev.z; const dist = Math.hypot(dx, dz);
    // Reject this packet, log it, and resync the anchor to the reported position and time (see checkMove header).
    const resync = (reason: string, detail: string): GuardResult => {
      this.refuse(account, reason, detail);
      this.moves.set(account, { ...prev, x, z, t: now, continent, mounted, inDungeon });
      return { ok: false, reason };
    };
    if (dist > TELEPORT_STEP) return resync('teleport', `jump of ${dist.toFixed(0)} m in ${dt.toFixed(2)} s`);
    // One step may use the mount limit while mounted or on the report that mounts/dismounts; otherwise foot limit.
    const speedLimit = (mounted || prev.mounted) ? MAX_MOUNT_SPEED : MAX_FOOT_SPEED;
    const allowed = speedLimit * dt + PACKET_GRACE; // small grace for packet jitter
    if (dist > allowed) {
      return resync('speed', `${(dist / dt).toFixed(1)} m/s over ${dist.toFixed(1)} m in ${dt.toFixed(2)} s (allowed ${allowed.toFixed(1)} m)`);
    }
    const speed = dist / dt;
    if (prev.speed > 0 && speed - prev.speed > ACCEL_LIMIT && speed > 13) {
      return resync('acceleration', `${prev.speed.toFixed(1)} -> ${speed.toFixed(1)} m/s in ${dt.toFixed(2)} s`);
    }
    // Time-based travel budget: distance since reset must stay within the speed limit for the elapsed time.
    const travelAllowance = prev.travelAllowance + speedLimit * dt;
    const travelDist = prev.travelDist + dist;
    if (travelDist > travelAllowance) {
      return resync('speed', `travel budget exceeded: ${travelDist.toFixed(1)} m travelled, ${travelAllowance.toFixed(1)} m allowed`);
    }
    // Chain protection: long steps share a small budget, so repeated small unflagged jumps are refused as teleport.
    const jumpDist = prev.jumpDist + (dist > JUMP_STEP ? dist : 0);
    if (jumpDist > JUMP_BUDGET) return resync('teleport', `unflagged jumps total ${jumpDist.toFixed(0)} m`);
    this.moves.set(account, { x, z, t: now, continent, mounted, inDungeon, speed, travelDist, travelAllowance, jumpDist });
    return { ok: true };
  }

  resetMove(account: string): void { this.moves.delete(account); }

  /** Arena damage claim: must fit a single attack for the target's health pool and respect a hit cooldown. */
  checkArenaHit(account: string, dmg: number, targetMaxHp: number, now = Date.now()): GuardResult {
    const key = `arena:${account}`; const last = this.lastBossHit.get(key) ?? 0;
    if (now - last < 90) { this.refuse(account, 'cooldown', `arena hit faster than 90 ms (${now - last} ms)`); return { ok: false, reason: 'cooldown' }; }
    const cap = Math.max(60, Math.ceil(targetMaxHp * 0.85) + 40);
    if (!Number.isFinite(dmg) || dmg <= 0 || dmg > cap) { this.refuse(account, 'damage_claim', `arena hit ${dmg} exceeds cap ${cap}`); return { ok: false, reason: 'damage_claim' }; }
    this.lastBossHit.set(key, now); return { ok: true };
  }
  /** Shared world boss damage claim: bounded per packet and rate limited. */
  checkBossDamage(account: string, dmg: number, maxHp: number, now = Date.now()): GuardResult {
    const key = `boss:${account}`; const last = this.lastBossHit.get(key) ?? 0;
    if (now - last < 60) { this.refuse(account, 'cooldown', `boss damage faster than 60 ms (${now - last} ms)`); return { ok: false, reason: 'cooldown' }; }
    const cap = Math.max(1000, Math.ceil(maxHp * 0.12));
    if (!Number.isFinite(dmg) || dmg <= 0 || dmg > cap) { this.refuse(account, 'damage_claim', `boss hit ${dmg} exceeds cap ${cap} (maxHp ${maxHp})`); return { ok: false, reason: 'damage_claim' }; }
    if (!this.allowAction(account, 'boss_hit', 12, 3)) return { ok: false, reason: 'action_rate' };
    this.lastBossHit.set(key, now); return { ok: true };
  }
  /** XP claim from kills, quests and arena wins. Bounded by hero level and rate limited. */
  checkXp(account: string, amount: number, reason: string, level: number): GuardResult {
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000_000) { this.refuse(account, 'xp_claim', `invalid xp amount ${amount} (${reason})`); return { ok: false, reason: 'xp_claim' }; }
    const cap = Math.max(5000, level * level * level * 12);
    if (amount > cap) { this.refuse(account, 'xp_claim', `${amount} xp (${reason}) exceeds cap ${cap} for level ${level}`); return { ok: false, reason: 'xp_claim' }; }
    if (!this.allowAction(account, 'xp', 60, 10)) return { ok: false, reason: 'action_rate' };
    return { ok: true };
  }
  /** Loot claim: base id must come from a real drop table, count must be sane, and claims are rate limited. */
  checkLoot(account: string, baseId: string, count: number): GuardResult {
    if (typeof baseId !== 'string' || !lootPool.has(baseId)) { this.refuse(account, 'loot_claim', `item ${String(baseId).slice(0, 40)} is not in any drop table`); return { ok: false, reason: 'loot_claim' }; }
    if (!Number.isInteger(count) || count < 1 || count > 10) { this.refuse(account, 'loot_claim', `bad count ${count} for ${baseId}`); return { ok: false, reason: 'loot_claim' }; }
    if (!this.allowAction(account, 'loot:' + baseId, 12, 2)) return { ok: false, reason: 'action_rate' };
    return { ok: true };
  }
  /** Coin reward claim from kills, quests and arena wins. Bounded by hero level and rate limited. */
  checkCoinReward(account: string, amount: number, reason: string, level: number): GuardResult {
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000_000) { this.refuse(account, 'coin_claim', `invalid amount ${amount} (${reason})`); return { ok: false, reason: 'coin_claim' }; }
    const cap = 50_000 + level * level * 400;
    if (amount > cap) { this.refuse(account, 'coin_claim', `${amount} coins (${reason}) exceeds cap ${cap} for level ${level}`); return { ok: false, reason: 'coin_claim' }; }
    if (!this.allowAction(account, 'coins', 40, 4)) return { ok: false, reason: 'action_rate' };
    return { ok: true };
  }
}
export const guard = new TitanGuard();
export { lootPool };
