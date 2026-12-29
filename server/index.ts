// Heavens Age game server: serves the built client, premium checkout endpoints, and the multiplayer WebSocket relay.
// In-memory only. Runs on port 3000 in production, 8080 in development (Vite proxies /ws and /api).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import { PETS, MOUNTS } from '../shared/pets';
import { FASHION_SETS, PREMIUM_PRICES } from '../shared/fashion';
import { ITEM_AMP_PRICE_USD } from '../shared/constants';
import type { ClientMessage, ServerMessage, TradeItem } from '../shared/protocol';
import { handleAuthApi } from './api';
import type { PlayerSave } from '../shared/types';
import { accountFromSession, logGuard, DB_FILE, DATA_DIR } from './db';
import { guard } from './guard';
import { settleTrade } from './trade';
import { bootstrapGmAccounts, type GmCtx } from './gm';
import { snapshot } from './economy';
import { siegeState } from './guilds';
import { maskProfanity, wordListPath } from './chatFilter';
import { PartyManager } from './parties';
import { dungeonsById, bossesById } from './content';
import { holidayBossById, holidayBossStats } from '../shared/holidayBosses';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const isProd = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT ?? (isProd ? 3000 : 8080));

const json = (res: http.ServerResponse, code: number, body: unknown): void => {
  const data = JSON.stringify(body);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(data), 'Cache-Control': 'no-store' });
  res.end(data);
};

// ---------------------------------------------------------------- Premium catalog
interface Product { kind: 'pet' | 'mount' | 'fashion' | 'boost'; id: string; name: string; desc: string; priceUsd: number; icon: string; }
const PRODUCTS: Product[] = [
  ...PETS.map((p) => ({ kind: 'pet' as const, id: p.id, name: p.name, desc: p.desc, priceUsd: 1000, icon: p.icon })),
  ...MOUNTS.map((m) => ({ kind: 'mount' as const, id: m.id, name: m.name, desc: m.desc, priceUsd: 2500, icon: m.icon })),
  ...FASHION_SETS.map((f) => ({ kind: 'fashion' as const, id: f.id, name: f.name, desc: f.desc, priceUsd: 1500, icon: f.icon })),
  { kind: 'boost', id: 'scroll_item_amp', name: 'Scroll of Item Amp', desc: '+10% drop rate for 1 hour of real time. Does not stack with itself.', priceUsd: ITEM_AMP_PRICE_USD, icon: '📜' }
];
const productKey = (kind: string, id: string): string => `${kind}:${id}`;
const productByKey = new Map<string, Product>(PRODUCTS.map((p) => [productKey(p.kind, p.id), p]));

// Polar is the merchant of record. Live mode needs POLAR_API_KEY plus one product id per kind.
const POLAR_API = 'https://api.polar.sh/v1';
const polarEnabled = (): boolean => !!process.env.POLAR_API_KEY && ['PET', 'MOUNT', 'FASHION', 'BOOST'].every((k) => !!process.env[`POLAR_PRODUCT_${k}`]);
const polarProductFor = (kind: string): string => process.env[`POLAR_PRODUCT_${kind.toUpperCase()}`] ?? '';
interface CheckoutRecord { kind: string; id: string; qty: number; token: string; provider: 'demo' | 'polar'; polarId?: string; createdAt: number; redeemed: boolean; paid?: boolean; used?: number; orderId?: string; }
const checkouts = new Map<string, CheckoutRecord>();
const paidOrders = new Map<string, { kind: string; id: string; qty: number; token: string; productId?: string }>();

async function readJson(req: http.IncomingMessage, limit = 64 * 1024): Promise<any> {
  return new Promise((resolve) => {
    let size = 0; const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => { size += c.length; if (size <= limit) chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { resolve({}); } });
    req.on('error', () => resolve({}));
  });
}

// Raw request text, used where a signature must be checked over the exact bytes that were sent (Polar webhook).
async function readText(req: http.IncomingMessage, limit = 64 * 1024): Promise<string> {
  return new Promise((resolve) => {
    let size = 0; const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => { size += c.length; if (size <= limit) chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', () => resolve(''));
  });
}

function publicBase(req: http.IncomingMessage): string {
  const proto = (req.headers['x-forwarded-proto'] as string) || 'http';
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

// Used by the economy layer to redeem a paid checkout exactly once per paid unit.
let wsGmCtx: GmCtx = { announce: () => {}, kick: () => null, mute: () => null, spawn: () => null };
(globalThis as any).__premiumCheck = (cid: string, kind: string, id: string): { ok: boolean; message?: string } => {
  const rec = checkouts.get(cid);
  if (!rec) return { ok: false, message: 'Unknown checkout.' };
  if (rec.kind !== kind || rec.id !== id) return { ok: false, message: 'Checkout does not match this product.' };
  if (!rec.paid) return { ok: false, message: 'Payment is not confirmed yet.' };
  if ((rec.used ?? 0) >= rec.qty) return { ok: false, message: 'This checkout was already redeemed.' };
  rec.used = (rec.used ?? 0) + 1;
  return { ok: true };
};

async function handleApi(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<boolean> {
  if (!url.pathname.startsWith('/api/')) return false;
  const p = url.pathname;
  if (p.startsWith('/api/auth/') || p.startsWith('/api/game/') || p.startsWith('/api/gm/') || p.startsWith('/api/mail/') || p.startsWith('/api/quest/') || p.startsWith('/api/guild/') || p.startsWith('/api/characters') || p === '/api/events/status') {
    const body = req.method === 'POST' ? await readJson(req) : {};
    return handleAuthApi(req, res, url, body, json, PORT, wsGmCtx);
  }
  if (req.method === 'GET' && p === '/api/premium/config') {
    json(res, 200, { provider: polarEnabled() ? 'polar' : 'demo', demoAvailable: true, currency: 'USD', prices: { pet: PREMIUM_PRICES.pet, mount: PREMIUM_PRICES.mount, fashion: PREMIUM_PRICES.fashion, boost: ITEM_AMP_PRICE_USD } });
    return true;
  }
  if (req.method === 'GET' && p === '/api/premium/products') { json(res, 200, { products: PRODUCTS, provider: polarEnabled() ? 'polar' : 'demo' }); return true; }

  if (req.method === 'POST' && p === '/api/premium/checkout') {
    const body = await readJson(req);
    const kind = String(body.kind || ''); const id = String(body.id || '');
    const prod = productByKey.get(productKey(kind, id));
    if (!prod) { json(res, 404, { error: 'Unknown product.' }); return true; }
    let qty = 1;
    if (kind === 'boost') qty = Math.max(1, Math.min(10, Math.floor(Number(body.qty) || 1)));
    const token = String(body.token || 'anon').slice(0, 80);
    const name = String(body.name || 'Adventurer').slice(0, 32);
    const cid = 'chk_' + crypto.randomBytes(8).toString('hex');
    if (polarEnabled()) {
      try {
        const r = await fetch(`${POLAR_API}/checkouts`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${process.env.POLAR_API_KEY}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            products: [{ product_id: polarProductFor(kind), quantity: kind === 'boost' ? qty : 1 }],
            success_url: `${publicBase(req)}/?checkout=success&cid=${cid}`,
            customer_name: name,
            metadata: { token, kind, id, qty: String(qty) }
          })
        });
        const data: any = await r.json();
        if (!r.ok || !data?.url) { json(res, 502, { error: data?.detail || data?.error || 'Polar checkout failed.' }); return true; }
        checkouts.set(cid, { kind, id, qty, token, provider: 'polar', polarId: data.id, createdAt: Date.now(), redeemed: false, paid: false, used: 0 });
        json(res, 200, { url: data.url, cid });
      } catch (e: any) { json(res, 502, { error: 'Could not reach the payment provider.' }); }
      return true;
    }
    // Demo mode: no payment provider keys are configured. Unlock immediately and say so clearly.
    checkouts.set(cid, { kind, id, qty, token, provider: 'demo', createdAt: Date.now(), redeemed: false, paid: true, used: 0 });
    json(res, 200, { demo: true, cid, message: 'Demo checkout: no payment provider is configured, so this purchase is unlocked for testing.' });
    return true;
  }

  if (req.method === 'POST' && p === '/api/premium/verify') {
    const body = await readJson(req);
    const cid = String(body.cid || ''); const rec = checkouts.get(cid);
    if (!rec) { json(res, 404, { ok: false, error: 'Unknown checkout.' }); return true; }
    let paid = rec.provider === 'demo';
    if (rec.provider === 'polar') {
      if (paidOrders.has(cid)) paid = true;
      else if (rec.polarId && process.env.POLAR_API_KEY) {
        try {
          const r = await fetch(`${POLAR_API}/checkouts/${encodeURIComponent(rec.polarId)}`, { headers: { Authorization: `Bearer ${process.env.POLAR_API_KEY}` } });
          const data: any = await r.json();
          paid = r.ok && ['succeeded', 'confirmed'].includes(String(data?.status || ''));
        } catch { paid = false; }
      }
    }
    if (!paid) { json(res, 200, { ok: false, pending: true, error: 'Payment is not confirmed yet.' }); return true; }
    if (rec.used === undefined) rec.used = 0;
    rec.paid = true; rec.redeemed = true;
    json(res, 200, { ok: true, kind: rec.kind, id: rec.id, qty: rec.qty, cid, demo: rec.provider === 'demo' });
    return true;
  }

  if (req.method === 'POST' && p === '/api/polar/webhook') {
    // Standard-Webhooks style signature verification when POLAR_WEBHOOK_SECRET is configured.
    const secret = process.env.POLAR_WEBHOOK_SECRET;
    // Verify the signature over the raw request bytes (Polar signs the exact body text, not a re-serialised copy).
    const rawText = await readText(req);
    let body: any = {}; try { body = JSON.parse(rawText || '{}'); } catch { body = {}; }
    const meta = body?.data?.metadata ?? body?.metadata ?? {};
    const cid = String(meta.cid || body?.data?.checkout_id || '');
    const type = String(body?.type || '');
    if (secret) {
      const id = String(req.headers['webhook-id'] || ''); const ts = String(req.headers['webhook-timestamp'] || ''); const sig = String(req.headers['webhook-signature'] || '');
      const signed = `${id}.${ts}.${rawText}`;
      let valid = false;
      try {
        const key = Buffer.from(secret.replace(/^polar_whs_/, ''), 'base64');
        const mac = crypto.createHmac('sha256', key).update(signed).digest('base64');
        valid = !!sig && id !== '' && ts !== '' && sig.split(' ').some((part) => part.replace(/^v1,/, '') === mac);
      } catch { valid = false; }
      if (!valid) { json(res, 401, { error: 'Invalid signature.' }); return true; }
    }
    if (type === 'order.paid' || type === 'checkout.updated') {
      const rec = [...checkouts.values()].find((c) => c.polarId === body?.data?.id || (cid && checkouts.get(cid) === c));
      if (rec && (type === 'order.paid' || ['succeeded', 'confirmed'].includes(String(body?.data?.status || '')))) {
        rec.redeemed = false; paidOrders.set([...checkouts.entries()].find(([, c]) => c === rec)![0], { kind: rec.kind, id: rec.id, qty: rec.qty, token: rec.token });
      }
    }
    json(res, 200, { received: true });
    return true;
  }
  json(res, 404, { error: 'Not found.' });
  return true;
}

// ---------------------------------------------------------------- Static files (production)
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ico': 'image/x-icon' };
function serveStatic(req: http.IncomingMessage, res: http.ServerResponse, url: URL): void {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
  if (!fs.existsSync(DIST)) { res.writeHead(503, { 'Content-Type': 'text/plain' }); res.end('Client build not found. Run "npm run build" first (or use "npm run dev").'); return; }
  let rel = decodeURIComponent(url.pathname); if (rel === '/') rel = '/index.html';
  const file = path.resolve(DIST, '.' + rel);
  if (file !== DIST && !file.startsWith(DIST + path.sep)) { res.writeHead(403); res.end(); return; }
  const target = fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(DIST, 'index.html');
  const ext = path.extname(target).toLowerCase();
  const isAsset = target.includes(`${path.sep}assets${path.sep}`);
  // index.html must never be reused from a phone browser or proxy cache: it names the current hashed bundle, so a
  // cached copy would keep a phone on an old build. Hashed assets stay immutable.
  const headers: Record<string, string> = isAsset
    ? { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'public, max-age=31536000, immutable' }
    : { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-store, max-age=0', 'Pragma': 'no-cache', 'Expires': '0' };
  res.writeHead(200, headers);
  if (req.method === 'HEAD') { res.end(); return; }
  fs.createReadStream(target).pipe(res);
}

// ---------------------------------------------------------------- WebSocket relay
interface Conn {
  ws: WebSocket; token: string; name: string; lineId: string | null; tier: number; fashion: string | null;
  x: number; z: number; yaw: number; continent: number; hp: number; maxHp: number; inDungeon: boolean;
  chatTimes: number[]; queueBracket?: string; matchId?: string; key: string;
  accountId?: number; accountName?: string; inCitadel: boolean;
}
const conns = new Map<string, Conn>();
const muted = new Set<string>();
const wss = new WebSocketServer({ noServer: true });
function findConn(nameOrToken: string): Conn | undefined {
  const k = String(nameOrToken || '').trim().toLowerCase(); if (!k) return undefined;
  return [...conns.values()].find((o) => o.token === nameOrToken || o.name.toLowerCase() === k || (o.accountName ?? '').toLowerCase() === k);
}
wsGmCtx = {
  announce: (text: string) => { const clean = maskProfanity(String(text)).slice(0, 240); for (const o of conns.values()) send(o.ws, { t: 'chat', channel: 'sys', from: 'GM', text: clean, ts: Date.now() }); },
  kick: (name: string) => { const c = findConn(name); if (!c) return null; try { send(c.ws, { t: 'error', message: 'You were disconnected by a GM.' }); c.ws.close(4001, 'Kicked by GM'); } catch { /* ignore */ } return c.name; },
  mute: (name: string) => { const c = findConn(name); if (!c) return null; muted.add(c.name.toLowerCase()); return c.name; },
  spawn: (monsterId: string) => { for (const o of conns.values()) { if (o.ws.readyState === 1) send(o.ws, { t: 'gm:spawn', monsterId }); } return 'all'; }
};

const send = (ws: WebSocket, msg: ServerMessage): void => { if (ws.readyState === 1) { try { ws.send(JSON.stringify(msg)); } catch { /* ignore */ } } };
const sendTo = (token: string, msg: ServerMessage): void => { const c = conns.get(token); if (c) send(c.ws, msg); };

// Shared world boss state per continent.
interface BossState { bossId: string; continent: number; hp: number; maxHp: number; deadAt: number; }
const bosses = new Map<string, BossState>();
const BOSS_RESPAWN_MS = 120_000;

// Arena queue + live PvP matches.
interface Match { id: string; bracket: string; a: string; b: string; hp: Record<string, number>; maxHp: Record<string, number>; hpOut: Record<string, number>; winner: string | null; endedAt: number; }
const queue: Conn[] = [];
const matches = new Map<string, Match>();
const tokenMatch = new Map<string, string>();

function startMatch(a: Conn, b: Conn): void {
  const id = 'm_' + crypto.randomBytes(5).toString('hex');
  const m: Match = { id, bracket: a.queueBracket || 'Open', a: a.token, b: b.token, hp: {}, maxHp: {}, hpOut: {}, winner: null, endedAt: 0 };
  m.hpOut[a.token] = a.hp || a.maxHp; m.hpOut[b.token] = b.hp || b.maxHp; m.maxHp[a.token] = a.maxHp; m.maxHp[b.token] = b.maxHp;
  a.queueBracket = undefined; b.queueBracket = undefined;
  a.matchId = id; b.matchId = id; tokenMatch.set(a.token, id); tokenMatch.set(b.token, id);
  matches.set(id, m);
  sendTo(a.token, { t: 'arena:matched', matchId: id, foeToken: b.token, foeName: b.name, bracket: m.bracket });
  sendTo(b.token, { t: 'arena:matched', matchId: id, foeToken: a.token, foeName: a.name, bracket: m.bracket });
}
function arenaBroadcast(m: Match): void {
  const msg: ServerMessage = { t: 'arena:state', players: [{ token: m.a, hp: m.hpOut[m.a], maxHp: m.maxHp[m.a] }, { token: m.b, hp: m.hpOut[m.b], maxHp: m.maxHp[m.b] }], winner: m.winner };
  sendTo(m.a, msg); sendTo(m.b, msg);
}
function endMatch(m: Match, winner: string | null, reason?: string): void {
  if (m.winner) return;
  m.winner = winner; m.endedAt = Date.now();
  for (const tok of [m.a, m.b]) {
    sendTo(tok, { t: 'arena:end', winner: winner ?? '', reason });
    const c = conns.get(tok); if (c && c.matchId === m.id) { c.matchId = undefined; tokenMatch.delete(tok); if (c.matchId === m.id) c.matchId = undefined; }
  }
  setTimeout(() => matches.delete(m.id), 8000);
}
function leaveMatch(token: string): void {
  const mid = tokenMatch.get(token); if (!mid) return;
  const m = matches.get(mid); tokenMatch.delete(token); if (!m) return;
  for (const tok of [m.a, m.b]) { const c = conns.get(tok); if (c && c.matchId === mid) c.matchId = undefined; }
  if (!m.winner) endMatch(m, token === m.a ? m.b : m.a, 'opponent-left'); else matches.delete(mid);
}

// Trades: server relays offers and confirms, then tells each side what the other offered.
interface TradeSide { items: TradeItem[]; coins: string; confirmed: boolean; }
const trades = new Map<string, { a: TradeSide; b: TradeSide }>();
const tradeKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

// Open-world duels (server keeps HP, validates hits, ends on death, surrender or leaving the area).
interface Duel { id: string; a: string; b: string; hp: { of(t: string): number; set(t: string, v: number): void }; max: { of(t: string): number }; other(t: string): string; }
const duelRequests = new Map<string, { from: string; to: string; exp: number }>();
const duelByToken = new Map<string, Duel>();
function duelOf(token: string): Duel | null { return duelByToken.get(token) ?? null; }
function startDuel(a: Conn, b: Conn): void {
  const id = 'd_' + crypto.randomBytes(5).toString('hex');
  const hp: Record<string, number> = { [a.token]: Math.max(1, Math.round(a.maxHp) || 100), [b.token]: Math.max(1, Math.round(b.maxHp) || 100) };
  const mx: Record<string, number> = { [a.token]: hp[a.token], [b.token]: hp[b.token] };
  const dm: Duel = { id, a: a.token, b: b.token, hp: { of: (t) => hp[t] ?? 0, set: (t, v) => { hp[t] = v; } }, max: { of: (t) => mx[t] ?? 1 }, other: (t) => (t === a.token ? b.token : a.token) };
  duelByToken.set(a.token, dm); duelByToken.set(b.token, dm);
  send(a.ws, { t: 'duel:start', foeToken: b.token, foeName: b.name, myHp: hp[a.token], foeHp: hp[b.token], foeMaxHp: mx[b.token] });
  send(b.ws, { t: 'duel:start', foeToken: a.token, foeName: a.name, myHp: hp[b.token], foeHp: hp[a.token], foeMaxHp: mx[a.token] });
}
function endDuel(dm: Duel, winner: string, reason: string): void {
  if (duelByToken.get(dm.a) !== dm) return;
  duelByToken.delete(dm.a); duelByToken.delete(dm.b);
  sendTo(dm.a, { t: 'duel:end', winner, reason }); sendTo(dm.b, { t: 'duel:end', winner, reason });
}

function handleMessage(c: Conn, msg: ClientMessage): void {
  switch (msg.t) {
    case 'hello': {
      // A token is only accepted when it is not already owned by another live connection: a second socket cannot
      // hijack an existing player's token (trades, party and duel messages are routed by token).
      let tok = String(msg.token || '').slice(0, 80);
      const usedByOther = !!tok && conns.has(tok) && conns.get(tok) !== c;
      if (!tok || usedByOther) tok = 'p_' + crypto.randomBytes(8).toString('hex');
      if (c.token && c.token !== tok && conns.get(c.token) === c) conns.delete(c.token);
      c.token = tok;
      if (msg.auth) {
        const acc = accountFromSession(String(msg.auth));
        if (acc) { c.accountId = acc.id; c.accountName = acc.username; c.key = 'acct:' + acc.id; guard.resetMove(c.key); }
      }
      c.name = String(msg.name || 'Adventurer').slice(0, 24);
      c.lineId = msg.lineId ?? null; c.tier = Number(msg.tier) || 0; c.fashion = msg.fashion ?? null;
      conns.set(c.token, c);
      send(c.ws, { t: 'welcome', token: c.token, online: conns.size });
      break;
    }
    case 'state': {
      const nx = Number(msg.x) || 0, nz = Number(msg.z) || 0, nc = Number(msg.continent) || 0;
      const nd = !!msg.inDungeon, nm = !!msg.mounted, tp = !!msg.tp;
      // Titan Guard: movement distance, speed, acceleration and teleport checks against server rules.
      const chk = guard.checkMove(c.key, nx, nz, nc, nd, nm, tp);
      if (!chk.ok) { send(c.ws, { t: 'error', message: `Titan Guard rejected movement (${chk.reason}).` }); break; }
      c.x = nx; c.z = nz; c.yaw = Number(msg.yaw) || 0;
      c.continent = nc; c.hp = Number(msg.hp) || 0; c.maxHp = Number(msg.maxHp) || 1; c.inDungeon = nd; c.inCitadel = !!msg.inCitadel;
      // Duel ends when a fighter leaves the area (too far apart, changes continent, enters a dungeon or a citadel).
      const dm = duelOf(c.token);
      if (dm) {
        const foe = conns.get(dm.other(c.token));
        if (!foe || foe.continent !== c.continent || nd || foe.inDungeon || c.inCitadel || foe.inCitadel || Math.hypot(foe.x - nx, foe.z - nz) > 90) endDuel(dm, foe ? foe.token : '', 'left the area');
      }
      break;
    }
    case 'chat': {
      const now = Date.now(); c.chatTimes = c.chatTimes.filter((t) => now - t < 3000);
      if (c.chatTimes.length >= 6) { send(c.ws, { t: 'error', message: 'You are sending messages too fast.' }); break; }
      c.chatTimes.push(now);
      const rawText = String(msg.text || '').trim().slice(0, 200); if (!rawText) break;
      // Profanity filter on every chat channel (world, zone and whisper), server-side.
      const text = maskProfanity(rawText);
      if (muted.has(c.name.toLowerCase())) { send(c.ws, { t: 'error', message: 'You are muted by a GM for this session.' }); break; }
      const channel = ['world', 'zone', 'whisper'].includes(msg.channel) ? msg.channel : 'world';
      const out: ServerMessage = { t: 'chat', channel, from: c.name, text, ts: now };
      if (channel === 'whisper') {
        const to = String(msg.to || '');
        let target: Conn | undefined;
        for (const o of conns.values()) if (o.name.toLowerCase() === to.toLowerCase()) { target = o; break; }
        if (!target) { send(c.ws, { t: 'error', message: `No player named ${to} is online.` }); break; }
        sendTo(target.token, { ...out, direct: true }); send(c.ws, { ...out, direct: true });
      } else {
        for (const o of conns.values()) if (o.continent === c.continent && !o.inDungeon) send(o.ws, out);
      }
      break;
    }
    case 'boss:damage': {
      const bossId = String(msg.bossId || ''); const continent = Number(msg.continent) || 0;
      const key = `${continent}:${bossId}`; let st = bosses.get(key);
      const now = Date.now();
      if (st && st.deadAt) {
        if (now - st.deadAt <= BOSS_RESPAWN_MS) break;
        bosses.delete(key); st = undefined;
      }
      if (!st) {
        // Shared boss HP is set from the server's boss tables, never from the client packet. A modified client that
        // reports a tiny maxHp cannot one-shot the boss; the packet value is only a fallback for an unknown boss id.
        const wb = bossesById.get(bossId);
        const hb = holidayBossById(bossId);
        const refHp = wb ? Number(wb.hp) : hb ? holidayBossStats(hb, continent).hp : 0;
        const maxHp = refHp > 0 ? Math.max(1, Math.round(refHp)) : Math.max(1, Math.round(Number(msg.maxHp) || 1));
        st = { bossId, continent, hp: maxHp, maxHp, deadAt: 0 }; bosses.set(key, st);
        // Scale shared HP to 1.5x when more than one adventurer is on the continent so co-op feels like co-op.
        const playersHere = [...conns.values()].filter((o) => o.continent === continent && !o.inDungeon).length;
        if (playersHere > 1) { st.maxHp = Math.round(st.maxHp * (1 + 0.5 * (playersHere - 1))); st.hp = st.maxHp; }
      }
      if (st.deadAt) break;
      const dmg = Math.round(Number(msg.dmg) || 0);
      const g = guard.checkBossDamage(c.key, dmg, st.maxHp);
      if (!g.ok) { send(c.ws, { t: 'error', message: 'Titan Guard rejected damage claim.' }); break; }
      st.hp = Math.max(0, st.hp - dmg);
      if (st.hp <= 0) st.deadAt = now;
      const out: ServerMessage = { t: 'boss:state', bossId, hp: st.hp, maxHp: st.maxHp, continent };
      for (const o of conns.values()) if (o.continent === continent) send(o.ws, out);
      break;
    }
    case 'arena:queue': {
      if (c.matchId) break;
      leaveQueue(c);
      c.queueBracket = String(msg.bracket || 'Open').slice(0, 20); c.name = String(msg.name || c.name).slice(0, 24); c.maxHp = Number(msg.maxHp) || 1; c.hp = c.maxHp;
      const foe = queue.find((o) => o !== c && o.queueBracket === c.queueBracket && o.ws.readyState === 1);
      if (foe) { queue.splice(queue.indexOf(foe), 1); startMatch(c, foe); }
      else { queue.push(c); send(c.ws, { t: 'arena:queued', bracket: c.queueBracket }); }
      break;
    }
    case 'arena:cancelQueue': leaveQueue(c); break;
    case 'arena:join': {
      const mid = tokenMatch.get(c.token) ?? c.matchId; c.name = String(msg.name || c.name).slice(0, 24);
      if (mid) { const m = matches.get(mid); if (m) { c.maxHp = Math.max(1, Number(msg.maxHp) || 1); c.hp = Math.min(c.maxHp, Number(msg.hp) || c.maxHp); m.hpOut[c.token] = c.hp; m.maxHp[c.token] = c.maxHp; arenaBroadcast(m); } }
      break;
    }
    case 'arena:hit': {
      const mid = tokenMatch.get(c.token); const m = mid ? matches.get(mid) : undefined; if (!m || m.winner) break;
      const target = String(msg.target || '');
      if (target !== m.a && target !== m.b) break;
      const dmg = Math.round(Number(msg.dmg) || 0);
      const g = guard.checkArenaHit(c.key, dmg, m.maxHp[target] || 1);
      if (!g.ok) { send(c.ws, { t: 'error', message: 'Titan Guard rejected arena damage claim.' }); break; }
      m.hpOut[target] = Math.max(0, m.hpOut[target] - dmg);
      if (m.hpOut[target] <= 0) endMatch(m, target === m.a ? m.b : m.a);
      else arenaBroadcast(m);
      break;
    }
    case 'arena:leave': leaveMatch(c.token); leaveQueue(c); break;
    case 'trade:request': {
      const to = String(msg.to || ''); const tgt = [...conns.values()].find((o) => o.token === to || o.name.toLowerCase() === to.toLowerCase());
      if (!tgt || tgt === c) { send(c.ws, { t: 'error', message: 'Trade target is not online.' }); break; }
      send(tgt.ws, { t: 'trade:request', from: c.token, fromName: c.name });
      send(c.ws, { t: 'chat', channel: 'sys', from: 'Trade', text: `Trade request sent to ${tgt.name}.`, ts: Date.now() });
      break;
    }
    case 'trade:offer': {
      const other = [...conns.values()].find((o) => o.token === String(msg.to || '') || o.name.toLowerCase() === String(msg.to || '').toLowerCase());
      if (!other) { send(c.ws, { t: 'error', message: 'Trade partner left.' }); break; }
      const key = tradeKey(c.token, other.token);
      let tr = trades.get(key); if (!tr) { tr = { a: { items: [], coins: '0', confirmed: false }, b: { items: [], coins: '0', confirmed: false } }; trades.set(key, tr); }
      const side = c.token < other.token ? tr.a : tr.b;
      const items: TradeItem[] = Array.isArray(msg.items) ? msg.items.slice(0, 12).map((i) => ({ baseId: String(i.baseId).slice(0, 80), count: Math.max(1, Math.floor(Number(i.count) || 1)), plus: Math.max(0, Number(i.plus) || 0), uid: i.uid ? String(i.uid).slice(0, 48) : undefined })) : [];
      side.items = items; side.coins = /^\d+$/.test(String(msg.coins || '0')) ? String(msg.coins) : '0';
      // A new offer starts a new agreement: clear both confirmations so a stale confirm cannot carry over.
      tr.a.confirmed = false; tr.b.confirmed = false;
      send(other.ws, { t: 'trade:offer', from: c.token, fromName: c.name, items: side.items, coins: side.coins });
      break;
    }
    case 'trade:confirm': {
      const other = [...conns.values()].find((o) => o.token === String(msg.to || ''));
      if (!other) { send(c.ws, { t: 'error', message: 'Trade partner left.' }); break; }
      const key = tradeKey(c.token, other.token); const tr = trades.get(key); if (!tr) break;
      const mine = c.token < other.token ? tr.a : tr.b; const theirs = mine === tr.a ? tr.b : tr.a;
      mine.confirmed = true;
      send(other.ws, { t: 'trade:confirmed', from: c.token });
      if (theirs.confirmed) {
        if (c.accountId && other.accountId) {
          // Server-authoritative settlement: items and coins move together in one database transaction.
          const aTok = c.token < other.token ? c : other; const bTok = aTok === c ? other : c;
          const res = settleTrade(aTok.accountId!, bTok.accountId!, tr.a.items, tr.a.coins, tr.b.items, tr.b.coins);
          if (res.ok) {
            send(aTok.ws, { t: 'trade:done', with: bTok.name, from: bTok.token, items: tr.b.items, coins: tr.b.coins });
            send(bTok.ws, { t: 'trade:done', with: aTok.name, from: aTok.token, items: tr.a.items, coins: tr.a.coins });
            if (res.saveA) send(aTok.ws, { t: 'assets', save: snapshot(res.saveA as PlayerSave, aTok.accountId!), message: 'Trade complete. Items and coins were moved by the server.' });
            if (res.saveB) send(bTok.ws, { t: 'assets', save: snapshot(res.saveB as PlayerSave, bTok.accountId!), message: 'Trade complete. Items and coins were moved by the server.' });
          } else {
            send(c.ws, { t: 'error', message: res.message ?? 'Trade failed. Nothing was moved.' });
            send(other.ws, { t: 'error', message: res.message ?? 'Trade failed. Nothing was moved.' });
            send(c.ws, { t: 'trade:cancelled', from: other.token }); send(other.ws, { t: 'trade:cancelled', from: c.token });
          }
        } else if (c.accountId || other.accountId) {
          send(c.ws, { t: 'error', message: 'Trading requires both players to be signed in.' });
          send(other.ws, { t: 'error', message: 'Trading requires both players to be signed in.' });
        } else {
          send(c.ws, { t: 'trade:done', with: other.name, from: other.token, items: theirs.items, coins: theirs.coins });
          send(other.ws, { t: 'trade:done', with: c.name, from: c.token, items: mine.items, coins: mine.coins });
        }
        trades.delete(key);
      }
      break;
    }
    case 'trade:cancel': {
      const other = [...conns.values()].find((o) => o.token === String(msg.to || ''));
      if (other) { trades.delete(tradeKey(c.token, other.token)); send(other.ws, { t: 'trade:cancelled', from: c.token }); }
      break;
    }
    case 'duel:request': {
      const tgt = [...conns.values()].find((o) => o.token === String(msg.to || '') || o.name.toLowerCase() === String(msg.to || '').toLowerCase());
      if (!tgt || tgt === c) { send(c.ws, { t: 'error', message: 'That player is not online.' }); break; }
      if (c.inCitadel || tgt.inCitadel) { send(c.ws, { t: 'error', message: 'Duels are refused inside any citadel.' }); break; }
      if (c.inDungeon || tgt.inDungeon) { send(c.ws, { t: 'error', message: 'Duels are refused inside dungeons.' }); break; }
      if (c.continent !== tgt.continent) { send(c.ws, { t: 'error', message: 'Duels are refused across continents.' }); break; }
      if (siegeState().open) { send(c.ws, { t: 'error', message: 'Duels are refused during a siege.' }); break; }
      if (tokenMatch.has(c.token) || tokenMatch.has(tgt.token) || c.matchId || tgt.matchId) { send(c.ws, { t: 'error', message: 'One of you is already in a duel.' }); break; }
      if (duelByToken.has(c.token) || duelByToken.has(tgt.token)) { send(c.ws, { t: 'error', message: 'One of you is already in a duel.' }); break; }
      duelRequests.set(`${c.token}>${tgt.token}`, { from: c.token, to: tgt.token, exp: Date.now() + 30000 });
      send(tgt.ws, { t: 'duel:request', from: c.token, fromName: c.name, maxHp: Math.round(c.maxHp) || 100 });
      send(c.ws, { t: 'chat', channel: 'sys', from: 'Duel', text: `Duel challenge sent to ${tgt.name}.`, ts: Date.now() });
      break;
    }
    case 'duel:accept': {
      const from = [...conns.values()].find((o) => o.token === String(msg.to || '') || o.name.toLowerCase() === String(msg.to || '').toLowerCase());
      if (!from) { send(c.ws, { t: 'error', message: 'The challenger left.' }); break; }
      const reqKey = `${from.token}>${c.token}`; const req = duelRequests.get(reqKey);
      if (!req || req.exp < Date.now()) { send(c.ws, { t: 'error', message: 'The duel request expired.' }); break; }
      if (siegeState().open) { send(c.ws, { t: 'error', message: 'Duels are refused during a siege.' }); break; }
      // The state may have changed while the request waited: re-check the same duel rules as duel:request.
      if (c.inCitadel || from.inCitadel) { send(c.ws, { t: 'error', message: 'Duels are refused inside any citadel.' }); break; }
      if (c.inDungeon || from.inDungeon) { send(c.ws, { t: 'error', message: 'Duels are refused inside dungeons.' }); break; }
      if (c.continent !== from.continent) { send(c.ws, { t: 'error', message: 'Duels are refused across continents.' }); break; }
      if (duelByToken.has(c.token) || duelByToken.has(from.token)) { send(c.ws, { t: 'error', message: 'One of you is already in a duel.' }); break; }
      duelRequests.delete(reqKey);
      startDuel(from, c);
      break;
    }
    case 'duel:decline': {
      const from = [...conns.values()].find((o) => o.token === String(msg.to || ''));
      if (from) { duelRequests.delete(`${from.token}>${c.token}`); send(from.ws, { t: 'duel:declined', from: c.token }); send(from.ws, { t: 'error', message: `${c.name} declined your duel.` }); }
      break;
    }
    case 'duel:hit': {
      const dm = duelOf(c.token); if (!dm) break;
      const target = String(msg.target || ''); if (target !== dm.other(c.token)) break;
      const foe = conns.get(target); if (!foe) break;
      const dmg = Math.round(Number(msg.dmg) || 0);
      const g = guard.checkArenaHit(c.key, dmg, dm.max.of(target));
      if (!g.ok) { send(c.ws, { t: 'error', message: 'Titan Guard rejected duel damage claim.' }); break; }
      const left = Math.max(0, dm.hp.of(target) - dmg); dm.hp.set(target, left);
      send(c.ws, { t: 'duel:hit', from: c.token, target, hp: left, dmg });
      send(foe.ws, { t: 'duel:hit', from: c.token, target, hp: left, dmg });
      if (left <= 0) endDuel(dm, c.token, 'defeated');
      break;
    }
    case 'duel:surrender': { const dm = duelOf(c.token); if (dm) endDuel(dm, dm.other(c.token), 'surrendered'); break; }
    case 'party:invite': partyMgr.invite(c.token, String(msg.to || '')); break;
    case 'party:accept': partyMgr.accept(String(msg.from || ''), c.token); break;
    case 'party:decline': partyMgr.decline(String(msg.from || ''), c.token); break;
    case 'party:leave': { if (partyMgr.partyFor(c.token)) partyMgr.done(c.token, 'left'); else partyMgr.leaveGroup(c.token); break; }
    case 'party:queue': partyMgr.queueFor(c.token, { dungeonId: String(msg.dungeonId || ''), role: msg.role, lineId: c.lineId, tier: c.tier, maxHp: c.maxHp, level: Number((msg as any).level) || 1 }); break;
    case 'party:cancel': partyMgr.cancelQueue(c.token); break;
    case 'party:done': partyMgr.done(c.token, 'left'); break;
    case 'party:bossDead': partyMgr.bossDead(c.token); break;
    case 'party:boss': partyMgr.relayBoss(c.token, Number(msg.hp) || 0, Number(msg.maxHp) || 1); break;
    case 'party:xp': partyMgr.relayXp(c.token, Number(msg.amount) || 0); break;
    case 'party:loot': partyMgr.relayLoot(c.token, String(msg.baseId || ''), Number(msg.count) || 1, String(msg.to || '')); break;
    default: break;
  }
}
function leaveQueue(c: Conn): void { const i = queue.indexOf(c); if (i >= 0) queue.splice(i, 1); c.queueBracket = undefined; }

// Dungeon Party Finder (3 players, AI fill after 60 seconds). State lives in PartyManager.
const partyMgr = new PartyManager({
  send: (token, msg) => sendTo(token, msg),
  dungeons: dungeonsById as any,
  nameOf: (token) => conns.get(token)?.name ?? 'Adventurer',
  online: (token) => !!conns.get(token) && conns.get(token)!.ws.readyState === 1
});
setInterval(() => { try { partyMgr.tick(Date.now()); } catch (e) { console.error('[party] tick failed', e); } }, 500);

wss.on('connection', (ws: WebSocket) => {
  const c: Conn = { ws, token: '', name: 'Adventurer', lineId: null, tier: 0, fashion: null, x: 0, z: 0, yaw: 0, continent: 0, hp: 0, maxHp: 1, inDungeon: false, chatTimes: [], key: 'ws:' + crypto.randomBytes(6).toString('hex'), inCitadel: false };
  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(String(raw)) as ClientMessage;
      if (!msg || typeof msg.t !== 'string') return;
      // Titan Guard packet rate limit (token bucket per connection/account). Refusals are logged.
      if (!guard.allowPacket(c.key, 1, 80, 25)) return;
      handleMessage(c, msg);
    } catch { /* ignore malformed frames */ }
  });
  ws.on('close', () => {
    if (c.token && conns.get(c.token) === c) conns.delete(c.token);
    leaveQueue(c); leaveMatch(c.token);
    if (c.token) partyMgr.disconnected(c.token);
    { const dm = duelOf(c.token); if (dm) endDuel(dm, dm.other(c.token), 'left the area'); }
    for (const k of [...duelRequests.keys()]) if (k.includes(c.token)) duelRequests.delete(k);
    for (const k of [...duelRequests.keys()]) { const r = duelRequests.get(k); if (r && r.exp < Date.now()) duelRequests.delete(k); }
    for (const key of [...trades.keys()]) if (key.includes(c.token)) trades.delete(key);
  });
  ws.on('error', () => { /* close handler cleans up */ });
});

// Presence broadcast and match keep-alive at 8 Hz.
setInterval(() => {
  for (const c of conns.values()) {
    if (c.ws.readyState !== 1) continue;
    const players = [...conns.values()].filter((o) => o !== c && o.continent === c.continent && !o.inDungeon && !c.inDungeon).map((o) => ({ token: o.token, name: o.name, lineId: o.lineId, tier: o.tier, fashion: o.fashion, x: o.x, z: o.z, yaw: o.yaw }));
    send(c.ws, { t: 'presence', players });
  }
  const now = Date.now();
  for (const m of matches.values()) {
    if (m.winner && now - m.endedAt > 8000) matches.delete(m.id);
  }
}, 125);

// ---------------------------------------------------------------- HTTP server
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  try {
    if (await handleApi(req, res, url)) return;
    serveStatic(req, res, url);
  } catch (e: any) {
    console.error('[api] error:', e?.stack || e);
    if (!res.headersSent) json(res, 500, { error: 'Server error.' });
    else res.end();
  }
});
server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (url.pathname === '/ws') wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  else socket.destroy();
});
server.listen(PORT, '0.0.0.0', () => {
  console.log(`[heavens-age] server on http://0.0.0.0:${PORT} (${isProd ? 'production' : 'development'}, payments: ${polarEnabled() ? 'Polar' : 'demo mode'})`);
  console.log(`[heavens-age] database file: ${DB_FILE} · data folder: ${DATA_DIR}`);
  bootstrapGmAccounts();
  console.log(`[heavens-age] chat filter word list: ${wordListPath()}`);
});

process.on('uncaughtException', (e) => { console.error('[heavens-age] uncaught', e); });
process.on('unhandledRejection', (e) => { console.error('[heavens-age] unhandled rejection', e); });
