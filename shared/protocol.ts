// Shared WebSocket message contracts between the browser client and the Node relay server.
export interface PlayerPresence {
  token: string; name: string; lineId: string | null; tier: number; fashion: string | null;
  x: number; z: number; yaw: number;
}
export interface TradeItem { baseId: string; count: number; plus: number; uid?: string; }
export interface ArenaFighter { token: string; name: string; lineId: string | null; tier: number; maxHp: number; hp: number; x?: number; z?: number; yaw?: number; }

export type ClientMessage =
  | { t: 'hello'; token: string; name: string; lineId: string | null; tier: number; fashion: string | null; auth?: string }
  | { t: 'state'; x: number; z: number; yaw: number; continent: number; hp: number; maxHp: number; inDungeon?: boolean; mounted?: boolean; tp?: boolean; inCitadel?: boolean }
  | { t: 'chat'; channel: 'world' | 'zone' | 'whisper'; text: string; to?: string }
  | { t: 'arena:queue'; bracket: string; name: string; lineId: string | null; tier: number; maxHp: number }
  | { t: 'arena:cancelQueue' }
  | { t: 'arena:join'; name: string; lineId: string | null; tier: number; hp: number; maxHp: number }
  | { t: 'arena:hit'; target?: string; dmg: number; crit?: boolean }
  | { t: 'arena:leave' }
  | { t: 'boss:damage'; bossId: string; dmg: number; maxHp: number; continent: number }
  | { t: 'trade:request'; to: string }
  | { t: 'trade:offer'; to: string; items: TradeItem[]; coins: string }
  | { t: 'trade:confirm'; to: string }
  | { t: 'trade:cancel'; to: string }
  | { t: 'duel:request'; to: string; name: string }
  | { t: 'duel:accept'; to: string }
  | { t: 'duel:decline'; to: string }
  | { t: 'duel:hit'; target: string; dmg: number; crit?: boolean }
  | { t: 'duel:surrender' }
  | { t: 'party:invite'; to: string }
  | { t: 'party:accept'; from: string }
  | { t: 'party:decline'; from: string }
  | { t: 'party:leave' }
  | { t: 'party:queue'; dungeonId: string; role?: 'tank' | 'healer' | 'dps'; lineId?: string | null; tier?: number; maxHp?: number; level?: number }
  | { t: 'party:cancel' }
  | { t: 'party:done' }
  | { t: 'party:bossDead' }
  | { t: 'party:boss'; hp: number; maxHp: number }
  | { t: 'party:xp'; amount: number }
  | { t: 'party:loot'; baseId: string; count: number; to: string };

export type ServerMessage =
  | { t: 'welcome'; token: string; online: number }
  | { t: 'presence'; players: PlayerPresence[] }
  | { t: 'chat'; channel: string; from: string; text: string; ts: number; direct?: boolean }
  | { t: 'boss:state'; bossId: string; hp: number; maxHp: number; continent: number }
  | { t: 'arena:queued'; bracket: string }
  | { t: 'arena:matched'; matchId: string; foeToken: string; foeName: string; bracket: string }
  | { t: 'arena:state'; players: { token: string; hp: number; maxHp: number; x?: number; z?: number; yaw?: number }[]; winner?: string | null }
  | { t: 'arena:end'; winner: string; reason?: string }
  | { t: 'trade:request'; from: string; fromName: string }
  | { t: 'trade:offer'; from: string; fromName: string; items: TradeItem[]; coins: string }
  | { t: 'trade:confirmed'; from: string }
  | { t: 'trade:done'; with: string; from: string; items: TradeItem[]; coins: string }
  | { t: 'trade:cancelled'; from: string }
  | { t: 'error'; message: string }
  | { t: 'assets'; save: any; message?: string }
  | { t: 'duel:request'; from: string; fromName: string; maxHp: number }
  | { t: 'duel:start'; foeToken: string; foeName: string; myHp: number; foeHp: number; foeMaxHp: number }
  | { t: 'duel:declined'; from: string }
  | { t: 'duel:hit'; from: string; target: string; hp: number; dmg: number }
  | { t: 'duel:end'; winner: string; reason: string }
  | { t: 'gm:spawn'; monsterId: string }
  | { t: 'party:invite'; from: string; fromName: string }
  | { t: 'party:notice'; message: string }
  | { t: 'party:update'; members: { token: string; name: string; leader: boolean }[]; leader: string; dungeonId: string | null; formed: boolean }
  | { t: 'party:queued'; dungeonId: string; dungeonName: string; level: number; fillAt: number; members: { token: string; name: string; role: string }[]; groupSize: number; partySize: number }
  | { t: 'party:cancelled' }
  | { t: 'party:found'; id: string; dungeonId: string; dungeonName: string; level: number; leader: string; members: { token: string; name: string; ai: boolean; role: 'tank' | 'healer' | 'dps'; lineId: string | null; tier: number; level: number; maxHp: number }[]; aiCount: number }
  | { t: 'party:end'; reason: string; partyId: string }
  | { t: 'party:boss'; hp: number; maxHp: number; from: string }
  | { t: 'party:xp'; amount: number; from: string }
  | { t: 'party:loot'; baseId: string; count: number; from: string };
