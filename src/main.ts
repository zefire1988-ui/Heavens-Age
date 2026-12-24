// Heavens Age bootstrap: title screen -> lazy content load -> game loop. No heavy work happens before the first user interaction.
import '@fontsource/cinzel/700.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import './styles.css';
import { EngineRenderer } from './core/renderer';
import { Input } from './core/input';
import { GameAudio } from './core/audio';
import { Game } from './core/game';
import { UI } from './ui/ui';
import { NetClient } from './net/client';
import { loadContent } from './data';
import { applyNewPlayerGifts, deleteSave, getPlayerToken, loadSave, mailGift, newSave, saveGame } from './systems/save';
import { accountMe, getSessionToken, progressFromSave, sendAction, serverStatus, setSessionToken, syncProgress } from './net/account';
import type { PlayerSave } from '../shared/types';
import type { ServerMessage } from '../shared/protocol';
import { findPet, findMount } from '../shared/pets';
import { findFashion } from '../shared/fashion';

const fatalEl = document.getElementById('fatal') as HTMLElement;
function fatal(err: unknown): void {
  const text = err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err);
  try { console.error(text); } catch { /* ignore */ }
  if (fatalEl) { fatalEl.style.display = 'block'; fatalEl.textContent = `Heavens Age hit an unexpected error:\n\n${text}\n\nReload the page to try again.`; }
}
window.addEventListener('error', (e) => { if (e.error) fatal(e.error); });
window.addEventListener('unhandledrejection', (e) => fatal(e.reason));

const ui = new UI();
const bootTime = performance.now();
let game: Game | null = null;

interface GlobalDebug { game: Game | null; ui: UI; boot(): Promise<void>; }
(window as any).__aetherfall = { game: null, ui, boot } as GlobalDebug;

async function boot(): Promise<void> {
  ui.showLoading('Heavens Age', 'Loading your chronicle…');
  const params = new URLSearchParams(window.location.search);
  const sessParam = params.get('session');
  if (sessParam) { setSessionToken(sessParam); try { window.history.replaceState({}, '', window.location.pathname); } catch { /* ignore */ } }
  const googleFailed = params.get('auth') === 'google_failed';
  if (googleFailed) { try { window.history.replaceState({}, '', window.location.pathname); } catch { /* ignore */ } }
  const status = await serverStatus();
  const localSave = await loadSave();
  ui.hideLoading();
  // Signed-in session (stored token or returned from Google sign-in): resume the server-side hero.
  if (status.accounts && getSessionToken()) {
    const me = await accountMe();
    if (me.ok && me.data.save) { await startFromServer(me.data.save); return; }
    setSessionToken(null);
  }
  const existingName = localSave?.name ?? null;
  ui.showAccount(existingName, {
    server: status,
    onCreate: (name) => { void startNew(name); },
    onContinue: () => { if (localSave) void startWithSave(localSave); },
    onServer: (save) => { void startFromServer(save); }
  });
  if (googleFailed) ui.toast('Google sign-in failed or is not configured on this server.', 'warn');
}

/** Builds a full client save from the server snapshot. Asset fields come only from the server. */
function snapshotToSave(snap: any): PlayerSave {
  const save = newSave(snap?.name || 'Adventurer');
  if (!snap) return save;
  const copy = ['xp', 'lineId', 'tier', 'rebirths', 'attrPoints', 'hp', 'mp', 'clearedDungeons', 'visitedTowns', 'flags', 'settings', 'playTime', 'inventory', 'equipment', 'bank', 'coins', 'diamonds', 'pets', 'mounts', 'activePet', 'activeMount', 'mountActive', 'fashions', 'activeFashion', 'trial', 'itemAmpUntil', 'guildhouse', 'mail', 'role', 'guildId', 'guild', 'citadels', 'siege', 'questExt', 'walletCents'];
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

async function startFromServer(snap: any): Promise<void> {
  try {
    ui.showLoading('Heavens Age', 'Entering your citadel…');
    const t0 = performance.now();
    const content = await loadContent();
    ui.setLoadingProgress(30, 'Waking the world…');
    const save = snapshotToSave(snap);
    await saveGame(save);
    runGame(save, content, t0, false, getSessionToken());
  } catch (e) { fatal(e); }
}

async function startNew(name: string): Promise<void> {
  try {
    ui.showLoading('Heavens Age', 'Forging a new legend…');
    const t0 = performance.now();
    const content = await loadContent();
    if (!game) ui.setLoadingProgress(30, 'Waking the world…');
    // Replace any previous local save with a clean blank-name check (name typed by the player).
    await deleteSave();
    const save = newSave(name);
    applyNewPlayerGifts(save);
    save.mail = [mailGift('0')];
    await saveGame(save);
    runGame(save, content, t0, true, null);
  } catch (e) { fatal(e); }
}

async function startWithSave(existing: PlayerSave): Promise<void> {
  try {
    ui.showLoading('Heavens Age', 'Returning to the north…');
    const t0 = performance.now();
    const content = await loadContent();
    runGame(existing, content, t0, false);
  } catch (e) { fatal(e); }
}

function runGame(save: PlayerSave, content: Awaited<ReturnType<typeof loadContent>>, t0: number, fresh: boolean, authToken: string | null = null): void {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const renderer = new EngineRenderer(canvas);
  renderer.setQuality(save.settings.quality);
  renderer.gl.info.autoReset = false;
  const input = new Input(canvas);
  input.enabled = false;
  const audio = new GameAudio();
  const g = new Game(renderer, input, audio, content, save);
  game = g; (window as any).__aetherfall.game = g;
  g.setLocalToken(getPlayerToken());
  g.metrics.loadMs = performance.now() - bootTime;
  // Signed-in accounts: the server is the source of truth for inventory, coins, upgrades, banks and trades.
  if (authToken) {
    g.onlineAssets = true;
    g.onAssetIntent = async (action) => {
      const send = (a: any) => sendAction(a).then((res) => {
        // Keep the hero's coarse position in step after fast travel so the movement guard does not flag it.
        return res;
      });
      if (action?.type === 'guildBuy' || action?.type === 'guildUpgrade' || action?.type === 'guildFurn' || action?.type === 'guildRemove') {
        // Guildhouse actions carry client-side ids/costs; the server re-validates and owns the result.
      }
      return send(action);
    };
  }

  // Network relay (chat, presence, shared bosses, PvP arena). Failure is non-fatal: the game runs solo.
  const net = new NetClient();
  g.onNetworkSend = (msg) => net.send(msg);
  ui.onChatSend = (channel, text, to) => {
    if (net.connected) net.send({ t: 'chat', channel, text, to });
    else ui.toast('Chat server is offline — message is shown locally only.', 'warn');
  };
  ui.onArenaQueue = (bracket) => net.send({ t: 'arena:queue', bracket, name: save.name, lineId: save.lineId, tier: save.tier, maxHp: g.stats.maxHp });
  ui.onArenaCancelQueue = () => net.send({ t: 'arena:cancelQueue' });
  ui.onQuitToTitle = () => { g.persist(); if (authToken) void syncProgress(progressFromSave(g.save)); net.close(); window.setTimeout(() => { window.location.href = window.location.pathname; }, 350); };

  const handleServer = (msg: ServerMessage): void => {
    switch (msg.t) {
      case 'welcome': g.networkConnected = true; break;
      case 'presence': g.onNetPresence(msg.players); break;
      case 'chat': ui.addChat(msg.from, msg.text, msg.channel); break;
      case 'boss:state': g.onNetBossState(msg); break;
      case 'arena:queued': ui.panels?.notifyArena(true, `Searching for an opponent in bracket ${msg.bracket}…`); break;
      case 'arena:matched':
        ui.panels?.notifyArena(false, '');
        void ui.closePanel(true).then(() => { if (!g.arena) g.enterArena({ foeToken: msg.foeToken, foeName: msg.foeName }); });
        break;
      case 'arena:state': g.onNetArenaState(msg); break;
      case 'arena:end': if (g.arena && g.arena.pvp && !g.arena.over) { const won = msg.winner === g.localToken; g.onNetArenaState({ players: [{ token: g.localToken, hp: won ? g.arena.bot.maxHp : 0, maxHp: g.stats.maxHp }, { token: g.arena.foeToken ?? '', hp: won ? 0 : g.arena.bot.maxHp, maxHp: g.arena.bot.maxHp }], winner: msg.winner }); } break;
      case 'error': ui.toast(msg.message, 'warn'); break;
      case 'trade:request': ui.handleTradeRequest(msg.from, msg.fromName); break;
      case 'trade:offer': ui.handleTradeOffer(msg.from, msg.fromName, msg.items, msg.coins); break;
      case 'trade:confirmed': ui.handleTradeConfirmed(msg.from); break;
      case 'trade:done': ui.handleTradeDone(msg.with, msg.items, msg.coins); break;
      case 'trade:cancelled': ui.handleTradeCancelled(); break;
      case 'assets': if (msg.save) g.applyServerAssets(msg.save); if (msg.message) ui.toast(msg.message, 'good'); break;
      case 'duel:request': g.onDuelRequest(msg); break;
      case 'duel:start': g.onDuelStart(msg); break;
      case 'duel:declined': ui.toast('Your duel challenge was declined.', 'info'); break;
      case 'duel:hit': g.onDuelHit(msg); break;
      case 'duel:end': g.onDuelEnd(msg); break;
      case 'gm:spawn': g.gmSpawn(msg.monsterId); break;
      case 'party:invite': ui.showPartyInvite(msg.from, msg.fromName); break;
      case 'party:notice': ui.toast(msg.message, 'info'); break;
      case 'party:update': g.onPartyUpdate(msg); break;
      case 'party:queued': g.onPartyQueued(msg); break;
      case 'party:cancelled': g.onPartyCancelled(); break;
      case 'party:found': g.onPartyFound(msg); break;
      case 'party:end': g.onPartyEnd(msg); break;
      case 'party:boss': g.onPartyBoss(msg); break;
      case 'party:xp': g.onPartyXp(msg); break;
      case 'party:loot': g.onPartyLoot(msg); break;
      default: break;
    }
  };
  net.onMessage = handleServer;
  net.onStatus = (connected) => {
    g.networkConnected = connected;
    if (connected) net.send({ t: 'hello', token: g.localToken, name: g.save.name, lineId: g.save.lineId, tier: g.save.tier, fashion: g.save.activeFashion, auth: authToken ?? undefined });
  };
  net.connect();
  if (authToken) {
    // Progress-only sync (XP, quests, position, settings). Asset fields are never taken from the client.
    window.setInterval(() => {
      if (!g.started) return;
      g.persist();
      void syncProgress(progressFromSave(g.save)).then((r) => {
        if (r.status === 401) ui.toast('Session expired: server-side item protection stopped. Sign in again from the title screen.', 'warn');
      });
    }, 6000);
  }

  // Build the world. If this throws (e.g. WebGL unavailable), report it clearly.
  try { g.start(); } catch (e) { fatal(e); return; }
  ui.attach(g);
  ui.setLoadingProgress(72, 'Lighting the beacons…');

  // Post-checkout verification (when returning from a Polar hosted checkout).
  const params = new URLSearchParams(window.location.search);
  if (params.get('checkout') === 'success' && params.get('cid')) {
    const cid = params.get('cid')!;
    fetch('/api/premium/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cid }) })
      .then((r) => r.json()).then((j) => {
        if (j.ok) {
          for (let i = 0; i < (j.qty || 1); i++) g.grantPremium(j.kind, j.id, j.cid ?? cid);
          ui.banner('Purchase Complete', 'Thank you! Your items were delivered.');
        } else ui.toast(j.error || 'Payment could not be verified yet.', 'warn');
      }).catch(() => ui.toast('Could not verify your purchase. Contact support if you were charged.', 'warn'))
      .finally(() => { try { window.history.replaceState({}, '', window.location.pathname); } catch { /* ignore */ } });
  }

  // First weather frame, then the loading overlay hides once the first terrain chunks are ready.
  let last = performance.now(); let time = 0; let frameNo = 0; let emaMs = 16.7; let perfT = 0; let revealed = false; let readyFrames = 0;
  const revealAt = performance.now();
  const reveal = (): void => {
    if (revealed) return; revealed = true;
    ui.setLoadingProgress(100, 'Ready');
    ui.hideLoading();
    g.metrics.loadMs = Math.round(performance.now() - bootTime);
    if (fresh) {
      ui.banner('Welcome to Heavens Age', `Well met, ${save.name}. Explore Hearthvale and speak to its townsfolk.`);
      ui.log(`Welcome, ${save.name}! Move with WASD, click to attack, drag to orbit the camera, and scroll to zoom (mobile: stick to move, tap to attack, drag to orbit, pinch to zoom).`, 'sys');
      ui.log('Start by speaking to the townsfolk of Hearthvale, then hunt creatures outside the walls.', 'sys');
    } else {
      ui.banner('Welcome Back', `${save.name} · Level ${g.level} ${g.currentJobName}`);
      ui.log(`Welcome back, ${save.name}.`, 'sys');
    }
    if (!net.connected) ui.log('Multiplayer relay is offline. Solo play works normally; start the game server for chat, PvP and shared bosses.', 'sys');
  };

  const loop = (now: number): void => {
    requestAnimationFrame(loop);
    const rawDt = (now - last) / 1000; last = now;
    const dt = Math.min(0.05, Math.max(0.0001, rawDt));
    time += dt; frameNo++;
    if (g.started) {
      g.update(dt, time, frameNo);
      renderer.gl.info.reset();
      g.render();
      g.metrics.drawCalls = renderer.gl.info.render.calls;
      g.metrics.triangles = renderer.gl.info.render.triangles;
      input.endFrame();
      ui.update(dt);
      emaMs += (rawDt * 1000 - emaMs) * 0.06;
      perfT += dt;
      if (perfT >= 0.25) { perfT = 0; g.metrics.avgFrameMs = emaMs; g.metrics.fps = 1000 / Math.max(0.1, emaMs); g.metrics.frameMs = rawDt * 1000; }
      if (!revealed) {
        if (g.world.ready) readyFrames++; else readyFrames = 0;
        const waited = performance.now() - revealAt;
        if (readyFrames >= 3 || waited > 9000) reveal();
      }
    }
  };
  requestAnimationFrame((t) => { last = t; loop(t); });
  void t0;
}

// ?classes=1 opens the class gallery: all 15 classes as cards (colour background, class on a small stage, name and tier).
if (new URLSearchParams(window.location.search).has('classes')) {
  void import('./core/gallery').then((m) => {
    const page = new m.ClassGalleryPage();
    (window as any).__aetherfall.classes = page;
    void page.start();
  }).catch((e) => fatal(e));
// ?showcase=1 opens the hero showcase stage (turn, front, back, face views with live stats) instead of the game.
} else if (new URLSearchParams(window.location.search).has('showcase')) {
  void import('./core/showcase').then((m) => {
    const page = new m.ShowcasePage();
    (window as any).__aetherfall.showcase = page;
    page.start();
  }).catch((e) => fatal(e));
} else {
  // Expose boot so the title screen can be re-entered programmatically (and for diagnostics).
  void boot().catch((e) => fatal(e));
}
