// Titan Guard: server-side anti-cheat. It checks movement, cooldowns and asset claims against server rules,
// rate limits packets, and writes every refusal (player, reason, time) to the guard_log table and the console.
import fs from 'node:fs';
import path from 'node:path';
import { logGuard } from './db';
import { HOLIDAY_BOSSES } from '../shared/holidayBosses';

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
interface MoveState { x: number; z: number; t: number; continent: number; mounted: boolean; inDungeon: boolean; speed: number; distSinceTp: number; }
const MAX_FOOT_SPEED = 11.5;   // run 7.8 m/s * 1.22 sprint = 9.52, plus margin
const MAX_MOUNT_SPEED = 25.0;  // 50 mph = 22.352 m/s, plus margin
const ACCEL_LIMIT = 60;        // m/s^2 between reports
const TELEPORT_STEP = 140;     // a single jump larger than this is a teleport unless flagged
const TELEPORT_TOTAL = 600;    // cumulative unflagged travel since the last flagged teleport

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

  /** Checks one movement report. Rejects speed hacks, impossible acceleration and unflagged teleports. */
  checkMove(account: string, x: number, z: number, continent: number, inDungeon: boolean, mounted: boolean, tpFlag: boolean, now = Date.now()): GuardResult {
    if (!Number.isFinite(x) || !Number.isFinite(z) || Math.abs(x) > 6200 || Math.abs(z) > 7700) { this.refuse(account, 'movement_bounds', `out of bounds x=${x} z=${z}`); return { ok: false, reason: 'movement_bounds' }; }
    const prev = this.moves.get(account);
    if (!prev) { this.moves.set(account, { x, z, t: now, continent, mounted, inDungeon, speed: 0, distSinceTp: 0 }); return { ok: true }; }
    const dt = Math.max(0.02, (now - prev.t) / 1000);
    // Legitimate scene changes: continent change, dungeon/arena enter or leave, or a flagged fast travel/teleport.
    if (continent !== prev.continent || inDungeon !== prev.inDungeon || tpFlag) {
      this.moves.set(account, { x, z, t: now, continent, mounted, inDungeon, speed: 0, distSinceTp: 0 });
      return { ok: true };
    }
    const dx = x - prev.x, dz = z - prev.z; const dist = Math.hypot(dx, dz);
    if (dist > TELEPORT_STEP) { this.refuse(account, 'teleport', `jump of ${dist.toFixed(0)} m in ${dt.toFixed(2)} s`); return { ok: false, reason: 'teleport' }; }
    const total = prev.distSinceTp + dist;
    if (total > TELEPORT_TOTAL) { this.refuse(account, 'teleport', `unflagged travel of ${total.toFixed(0)} m`); return { ok: false, reason: 'teleport' }; }
    const maxSpeed = (prev.mounted && mounted) ? MAX_MOUNT_SPEED : Math.max(prev.mounted ? MAX_MOUNT_SPEED : MAX_FOOT_SPEED, mounted ? MAX_FOOT_SPEED : MAX_FOOT_SPEED);
    const allowed = (mounted ? MAX_MOUNT_SPEED : maxSpeed) * dt + 2.5; // small grace for packet jitter
    if (dist > allowed) {
      this.refuse(account, 'speed', `${(dist / dt).toFixed(1)} m/s over ${dist.toFixed(1)} m in ${dt.toFixed(2)} s (allowed ${allowed.toFixed(1)} m)`);
      // Do not advance the anchor on a refused packet, so a speed hack cannot keep re-anchoring.
      return { ok: false, reason: 'speed' };
    }
    const speed = dist / dt;
    if (prev.speed > 0 && speed - prev.speed > ACCEL_LIMIT && speed > 13) {
      this.refuse(account, 'acceleration', `${prev.speed.toFixed(1)} -> ${speed.toFixed(1)} m/s in ${dt.toFixed(2)} s`);
      return { ok: false, reason: 'acceleration' };
    }
    this.moves.set(account, { x, z, t: now, continent, mounted, inDungeon, speed, distSinceTp: total });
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
