// Heavens Age bootstrap: start flow (login -> character -> world, src/core/startflow.ts) -> lazy content load -> game loop.
import '@fontsource/cinzel/700.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import './styles.css';
import { EngineRenderer } from './core/renderer';
import { resolveQualityForLoad, deviceHints, isPhoneHints } from './core/quality';
import { msaaFor } from '../shared/quality';
import { Input } from './core/input';
import { GameAudio } from './core/audio';
import { Game } from './core/game';
import { UI } from './ui/ui';
import { NetClient } from './net/client';
import { loadContent } from './data';
import { getPlayerToken, saveGame } from './systems/save';
import { getSessionToken, progressFromSave, sendAction, setSessionToken, snapshotToSave, syncProgress } from './net/account';
import { bootTarget } from './core/bootRoutes';
import { hideFallbackLogin, showFallbackLogin } from './core/fallback';
import { clearChunkReloadMark, isChunkLoadError, recoverChunkLoad } from './core/chunkReload';
import type { StartFlow as StartFlowHandle } from './core/startflow';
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
// Tells the inline boot watchdog in index.html that the entry bundle is running.
(window as any).__heavensBoot = true;

interface GlobalDebug { game: Game | null; ui: UI; boot(): Promise<void>; }
(window as any).__aetherfall = { game: null, ui, boot } as GlobalDebug;

/** How long the login screen may wait for the start-flow chunk before the plain fallback login takes over. */
const BOOT_WAIT_MS = 8000;
let startFlow: StartFlowHandle | null = null;
let bootWatch = 0;

function bootNote(show: boolean): void {
  const el = document.getElementById('boot-note');
  if (el) el.style.display = show ? '' : 'none';
}

async function boot(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const sessParam = params.get('session');
  if (sessParam) { setSessionToken(sessParam); try { window.history.replaceState({}, '', window.location.pathname); } catch { /* ignore */ } }
  if (startFlow) return;
  // The login screen never waits on the network: the start flow is a lazy chunk and loads on its own. If the chunk is
  // slow or fails (chunk load error, stale cached bundle), the plain fallback login (direct API + Try again) takes over.
  hideFallbackLogin();
  bootNote(true);
  window.clearTimeout(bootWatch);
  bootWatch = window.setTimeout(() => { if (!startFlow) showFallbackLogin('The game menu is slow to load. Sign in here, or press Try again.'); }, BOOT_WAIT_MS);
  try {
    // Start flow (lazy chunk): Login -> Character -> World. enterWorld is called when a character is chosen.
    const { StartFlow } = await import('./core/startflow');
    clearChunkReloadMark();
    if (startFlow) return;
    const flow = new StartFlow({ enterWorld: (save, o) => { void enterWorld(save, o); } });
    startFlow = flow;
    (window as any).__aetherfall.start = flow;
    window.clearTimeout(bootWatch);
    hideFallbackLogin();
    bootNote(false);
    await flow.open();
  } catch (e) {
    console.error(e);
    window.clearTimeout(bootWatch);
    // Old chunk: reload once, then fall back.
    if (isChunkLoadError(e)) recoverChunkLoad((text) => showFallbackLogin(text));
    else showFallbackLogin('The game menu could not load. Check your connection, then press Try again.');
  }
}

/** Loads the world for the chosen character, at that character's town and save. */
async function enterWorld(save: PlayerSave, opts: { fresh: boolean; authToken: string | null }): Promise<void> {
  try {
    ui.showLoading('Heavens Age', opts.fresh ? 'Forging a new legend…' : 'Entering your citadel…');
    const t0 = performance.now();
    const content = await loadContent();
    if (!game) ui.setLoadingProgress(30, 'Waking the world…');
    // Keep a local copy so a reload on a slow connection can fall back to it; the server stays the source of truth when signed in.
    await saveGame(save);
    runGame(save, content, t0, opts.fresh, opts.authToken);
  } catch (e) {
    // A content chunk can be missing after an update too: reload once; a second failure shows the error as before.
    if (isChunkLoadError(e)) recoverChunkLoad((text, k) => ui.toast(text, k));
    else fatal(e);
  }
}

function runGame(save: PlayerSave, content: Awaited<ReturnType<typeof loadContent>>, t0: number, fresh: boolean, authToken: string | null = null): void {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  // Tier picked on load: ?perf=low|medium|high forces one, else the player's locked choice, else the device.
  const quality = resolveQualityForLoad(save, window.location.search);
  const renderer = new EngineRenderer(canvas, { antialias: msaaFor(quality, isPhoneHints(deviceHints())) });
  renderer.setQuality(quality);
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
    if (net.connected) {
      net.send({ t: 'chat', channel, text, to });
      // In a dungeon the server does not echo world/zone chat back to the sender, so show our own line here.
      if (g.dungeon && (channel === 'world' || channel === 'zone')) ui.addChat(save.name, text, channel);
      return;
    }
    ui.toast('Chat server is offline — message is shown locally only.', 'warn');
    // Offline nobody echoes the line back, so show world and zone chat locally here (once).
    if (channel === 'world' || channel === 'zone') ui.addChat(save.name, text, channel);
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

// Routes: only ?classes=1 (class gallery) and ?showcase=1 (hero showcase) are separate pages. Any other URL,
// including the bare root, opens the start flow on the login screen.
const target = bootTarget(window.location.search);
if (target === 'classes') {
  bootNote(false);
  void import('./core/gallery').then((m) => {
    const page = new m.ClassGalleryPage();
    (window as any).__aetherfall.classes = page;
    void page.start();
  }).catch((e) => fatal(e));
} else if (target === 'showcase') {
  bootNote(false);
  void import('./core/showcase').then((m) => {
    const page = new m.ShowcasePage();
    (window as any).__aetherfall.showcase = page;
    page.start();
  }).catch((e) => fatal(e));
} else {
  // Expose boot so the login screen can be re-entered programmatically (and for diagnostics).
  void boot().catch((e) => { console.error(e); showFallbackLogin('The game menu could not load. Check your connection, then press Try again.'); });
}
