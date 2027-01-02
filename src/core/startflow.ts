// Start flow: Login -> Character -> World (lazy chunk loaded by src/main.ts).
// 1. Login: title, slow cinematic world backdrop (2D canvas, painted once then panned slowly; no 3D scene), sign in,
//    create account, continue as guest, lost password link (sends a reset through /api/auth/forgot).
// 2. Character: cards with a class-look portrait, class name, tier, level and race. Create (race -> class -> name),
//    play, or delete after a confirm.
// 3. World: Play hands the chosen character's save to main.ts, which loads the game at that character's town and save.
// Accounts use the existing database and Titan Guard endpoints (server/api.ts + server/characters.ts). Guests keep a
// small roster in localStorage. The profanity filter runs on the server for account characters.
import { CLASS_LOOKS, cardBackground, classLookFor, type ClassLook } from '../entities/classLook';
import { JOB_LINES } from '../../shared/constants';
import { RACES, raceById, type RaceDef } from '../../shared/races';
import { characterSummary, validCharacterName, cleanCharacterName, type CharacterSummary } from '../../shared/characters';
import { api, accountMe, getSessionToken, setSessionToken, serverStatus, snapshotToSave } from '../net/account';
import { applyNewPlayerGifts, loadSave, newSave, saveGame } from '../systems/save';
import { GUEST_MAX, getActiveGuestId, loadGuests, mergeGuestSave, setActiveGuestId, storeGuests, type GuestChar } from './guestSave';
import { PortraitStage } from './portrait';
import { planResume, type SavedSession } from './bootRoutes';
import type { PlayerSave } from '../../shared/types';

export interface StartStatus { accounts: boolean; google: boolean; mail: boolean; demoPayments?: boolean }
export interface EnterWorldOptions { fresh: boolean; authToken: string | null }
export interface StartFlowOptions {
  status?: StartStatus;
  /** Called when a character is chosen: main.ts loads the world with this save. */
  enterWorld(save: PlayerSave, opts: EnterWorldOptions): void;
}
export interface StartFlowState {
  stage: 'login' | 'characters' | 'world';
  mode: 'account' | 'guest' | null;
  user: string | null;
  characters: number;
  backdrop: boolean;
  status: StartStatus;
}
type Mode = 'signin' | 'create';

function escapeHtml(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}
// ============================================================ WORLD BACKDROP (2D canvas, still art + slow pan)
/** Painted world panorama: night sky, aurora, moon, three mountain ridges, a cliff citadel and a fjord.
 *  Built once into an offscreen canvas at viewport height, then drawn each frame with a slow pan and light snow.
 *  No WebGL scene: the frame cost is one drawImage plus about 60 snow dots. With reduced motion it draws one still frame. */
export class WorldBackdrop {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private pan: HTMLCanvasElement | null = null;
  private raf = 0;
  private last = 0; private time = 0; private lastDraw = 0;
  private w = 0; private h = 0;
  private flakes: { x: number; y: number; r: number; s: number; p: number }[] = [];
  private reduce = false;
  private moon = { x: 0.76, y: 0.17 };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.reduce = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this.resize();
  }

  start(): void {
    if (!this.ctx) return;
    if (this.reduce) { this.draw(0, 0); return; }
    if (this.raf) return;
    this.last = performance.now();
    const step = (now: number): void => {
      this.raf = requestAnimationFrame(step);
      const dt = Math.min(0.1, Math.max(0.001, (now - this.last) / 1000)); this.last = now;
      if (now - this.lastDraw < 33) return;           // about 30 fps is plenty for a slow pan
      this.lastDraw = now; this.time += dt;
      this.draw(dt, this.time);
    };
    this.raf = requestAnimationFrame(step);
  }

  stop(): void { if (this.raf) cancelAnimationFrame(this.raf); this.raf = 0; }

  resize(): void {
    const w = Math.max(320, this.canvas.clientWidth || window.innerWidth || 1280);
    const h = Math.max(320, this.canvas.clientHeight || window.innerHeight || 720);
    if (w === this.w && h === this.h && this.pan) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    this.w = w; this.h = h;
    this.canvas.width = Math.round(w * ratio); this.canvas.height = Math.round(h * ratio);
    if (this.ctx) { this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0); }
    const pw = Math.ceil(w * 1.3);
    this.pan = buildPanorama(pw, h);
    const n = Math.round(Math.min(70, Math.max(24, w / 16)));
    this.flakes = [];
    for (let i = 0; i < n; i++) this.flakes.push({ x: Math.random() * w, y: Math.random() * h, r: 0.8 + Math.random() * 1.8, s: 6 + Math.random() * 14, p: Math.random() * Math.PI * 2 });
    if (this.reduce) this.draw(0, 0);
  }

  private draw(dt: number, time: number): void {
    const g = this.ctx, pan = this.pan; if (!g || !pan) return;
    const w = this.w, h = this.h;
    const span = Math.max(0, pan.width - w);
    // Slow drift: a full back-and-forth takes about 5 minutes.
    const x = this.reduce ? span * 0.5 : (Math.sin(time * 0.02 - 1.1) * 0.5 + 0.5) * span;
    g.drawImage(pan, -x, 0);
    if (this.reduce) return;
    // Snow: light flakes drifting down and left, with a small sway.
    g.fillStyle = 'rgba(226, 238, 255, 0.8)';
    for (const f of this.flakes) {
      f.y += f.s * dt; f.x += (-5 + Math.sin(time * 0.7 + f.p) * 9) * dt;
      if (f.y > h + 4) { f.y = -4; f.x = Math.random() * w; }
      if (f.x < -4) f.x = w + 4; else if (f.x > w + 4) f.x = -4;
      g.globalAlpha = 0.35 + 0.45 * (f.r / 2.6);
      g.beginPath(); g.arc(f.x, f.y, f.r, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;
  }
}

function rngFrom(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

function ridge(g: CanvasRenderingContext2D, pw: number, ph: number, baseY: number, amp: number, seed: number, fill: string, snow: string | null): void {
  const rnd = rngFrom(seed); const n = 18; const pts: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const x = (i / n) * pw;
    const k = i % 2 === 0 ? 0.45 + rnd() * 0.55 : rnd() * 0.22;
    pts.push([x, baseY - k * amp + (i % 2 === 0 ? 0 : amp * 0.18)]);
  }
  g.beginPath(); g.moveTo(0, ph); for (const [px, py] of pts) g.lineTo(px, py); g.lineTo(pw, ph); g.closePath();
  g.fillStyle = fill; g.fill();
  if (snow) {
    g.fillStyle = snow;
    for (let i = 1; i < pts.length - 1; i++) {
      const [px, py] = pts[i];
      if (!(py < pts[i - 1][1] && py <= pts[i + 1][1])) continue;
      const w = amp * 0.2;
      g.beginPath(); g.moveTo(px - w, py + w * 1.1); g.lineTo(px, py); g.lineTo(px + w, py + w * 1.1);
      g.lineTo(px + w * 0.35, py + w * 0.72); g.lineTo(px - w * 0.1, py + w * 1.25); g.lineTo(px - w * 0.5, py + w * 0.8); g.closePath(); g.fill();
    }
  }
}

function fir(g: CanvasRenderingContext2D, x: number, baseY: number, h: number, fill: string): void {
  g.fillStyle = fill;
  for (let i = 0; i < 4; i++) {
    const y0 = baseY - h * (i / 4) * 0.92 - h * 0.08, w = h * (0.34 - i * 0.06);
    g.beginPath(); g.moveTo(x, y0 - h * 0.38); g.lineTo(x + w, y0); g.lineTo(x - w, y0); g.closePath(); g.fill();
  }
  g.fillRect(x - h * 0.025, baseY - h * 0.1, h * 0.05, h * 0.1);
}

/** Paints the whole panorama once: sky, aurora, stars, moon, ridges, citadel, fjord water, foreground pines. */
function buildPanorama(pw: number, ph: number): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = pw; c.height = ph;
  const g = c.getContext('2d')!;
  const hz = Math.round(ph * 0.62);                       // horizon line
  const rnd = rngFrom(20261224);

  // Sky
  const sky = g.createLinearGradient(0, 0, 0, hz);
  sky.addColorStop(0, '#040814'); sky.addColorStop(0.42, '#0c1e42'); sky.addColorStop(0.78, '#1d4874'); sky.addColorStop(1, '#4a7aa4');
  g.fillStyle = sky; g.fillRect(0, 0, pw, hz + 2);

  // Stars
  for (let i = 0; i < 320; i++) {
    const x = rnd() * pw, y = rnd() * hz * 0.82, a = 0.2 + rnd() * 0.65;
    g.fillStyle = `rgba(228, 240, 255, ${a.toFixed(2)})`;
    const s = rnd() < 0.86 ? 1.1 : 2.1; g.fillRect(x, y, s, s);
  }

  // Aurora ribbons (soft, wide, blurred)
  const ribbons: { x: number; w: number; c: string; rise: number }[] = [
    { x: 0.02, w: 0.42, c: 'rgba(84, 226, 178, 0.19)', rise: -0.07 },
    { x: 0.30, w: 0.46, c: 'rgba(112, 142, 255, 0.16)', rise: 0.05 },
    { x: 0.62, w: 0.40, c: 'rgba(168, 112, 255, 0.13)', rise: -0.03 }
  ];
  g.save();
  try { g.filter = `blur(${Math.round(ph * 0.018)}px)`; } catch { /* older canvas */ }
  for (const r of ribbons) {
    const x0 = pw * r.x, w = pw * r.w, y0 = ph * 0.13;
    g.strokeStyle = r.c; g.lineWidth = ph * 0.045; g.lineCap = 'round';
    g.beginPath(); g.moveTo(x0, y0 + ph * 0.05);
    g.bezierCurveTo(x0 + w * 0.3, y0 + ph * r.rise, x0 + w * 0.62, y0 + ph * 0.16, x0 + w, y0 + ph * 0.02);
    g.stroke();
  }
  g.restore();

  // Moon with a soft halo
  const mx = pw * 0.76, my = ph * 0.17, mr = ph * 0.042;
  const halo = g.createRadialGradient(mx, my, mr * 0.4, mx, my, mr * 7);
  halo.addColorStop(0, 'rgba(206, 228, 255, 0.42)'); halo.addColorStop(0.4, 'rgba(180, 210, 255, 0.12)'); halo.addColorStop(1, 'rgba(180, 210, 255, 0)');
  g.fillStyle = halo; g.fillRect(mx - mr * 7, my - mr *7, mr * 14, mr * 14);
  g.fillStyle = '#eaf2ff'; g.beginPath(); g.arc(mx, my, mr, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(160, 185, 220, 0.28)'; g.beginPath(); g.arc(mx - mr * 0.3, my - mr * 0.2, mr * 0.24, 0, Math.PI * 2); g.arc(mx + mr * 0.36, my + mr * 0.28, mr * 0.16, 0, Math.PI * 2); g.fill();

  // Far, mid and near mountain ridges
  ridge(g, pw, ph, hz - ph * 0.10, ph * 0.24, 11, '#2b4f79', 'rgba(214, 230, 250, 0.55)');
  ridge(g, pw, ph, hz - ph * 0.05, ph * 0.17, 29, '#1a3558', 'rgba(226, 240, 255, 0.68)');
  ridge(g, pw, ph, hz + ph * 0.005, ph * 0.10, 47, '#101f38', null);

  // Fjord water below the horizon
  const water = g.createLinearGradient(0, hz, 0, ph);
  water.addColorStop(0, '#2c5c8c'); water.addColorStop(0.35, '#153459'); water.addColorStop(1, '#060f1e');
  g.fillStyle = water; g.fillRect(0, hz, pw, ph - hz);
  for (let i = 0; i < 90; i++) {                           // light streaks on the water
    const y = hz + Math.pow(rnd(), 1.6) * (ph - hz); const x = rnd() * pw; const len = pw * (0.01 + rnd() * 0.05);
    g.fillStyle = `rgba(${rnd() < 0.5 ? '150, 200, 240' : '110, 220, 190'}, ${(0.05 + rnd() * 0.12).toFixed(2)})`;
    g.fillRect(x, y, len, 1.4);
  }
  const moonPath = g.createLinearGradient(0, hz, 0, hz + ph * 0.2);
  moonPath.addColorStop(0, 'rgba(220, 236, 255, 0.30)'); moonPath.addColorStop(1, 'rgba(220, 236, 255, 0)');
  g.fillStyle = moonPath; g.fillRect(mx - pw * 0.035, hz, pw * 0.07, ph * 0.2);

  // Cliff citadel: a crag with a wall, three towers, a tall spire and warm windows
  const cx = pw * 0.60, base = hz + ph * 0.035, sc = ph / 720;
  g.fillStyle = '#0c1a30';
  g.beginPath(); g.moveTo(cx - 150 * sc, base); g.lineTo(cx - 96 * sc, base - 84 * sc); g.lineTo(cx - 30 * sc, base - 96 * sc);
  g.lineTo(cx + 40 * sc, base - 90 * sc); g.lineTo(cx + 112 * sc, base - 70 * sc); g.lineTo(cx + 172 * sc, base); g.closePath(); g.fill();
  const top = base - 92 * sc;
  g.fillStyle = '#12233d';
  g.fillRect(cx - 96 * sc, top - 10 * sc, 200 * sc, 14 * sc);              // curtain wall
  for (let i = 0; i < 14; i++) g.fillRect(cx - 96 * sc + i * 15 * sc, top - 17 * sc, 9 * sc, 8 * sc);   // battlements
  const tower = (tx: number, w: number, h: number, roof: number): void => {
    g.fillStyle = '#14263f'; g.fillRect(tx - w / 2, top - h, w, h + 10 * sc);
    g.fillStyle = '#0e1c32'; g.beginPath(); g.moveTo(tx - w * 0.72, top - h); g.lineTo(tx, top - h - roof); g.lineTo(tx + w * 0.72, top - h); g.closePath(); g.fill();
    g.fillStyle = 'rgba(255, 196, 96, 0.92)';
    for (let r = 0; r < Math.max(2, Math.round(h / (20 * sc))); r++) {
      g.fillRect(tx - w * 0.16, top - h + (10 + r * 19) * sc, w * 0.32, 6 * sc);
      g.fillStyle = 'rgba(255, 196, 96, ' + (r % 2 ? '0.55' : '0.92') + ')';
    }
  };
  tower(cx - 72 * sc, 22 * sc, 62 * sc, 30 * sc);
  tower(cx + 66 * sc, 24 * sc, 70 * sc, 34 * sc);
  tower(cx - 8 * sc, 30 * sc, 118 * sc, 58 * sc);
  g.fillStyle = '#c9a24a'; g.fillRect(cx - 1.6 * sc, top - 184 * sc, 3.2 * sc, 14 * sc);   // spire finial
  // Lighthouse glow on the right tower
  const lg = g.createRadialGradient(cx + 66 * sc, top - 74 * sc, 2 * sc, cx + 66 * sc, top - 74 * sc, 46 * sc);
  lg.addColorStop(0, 'rgba(255, 214, 130, 0.55)'); lg.addColorStop(1, 'rgba(255, 214, 130, 0)');
  g.fillStyle = lg; g.fillRect(cx + 20 * sc, top - 120 * sc, 92 * sc, 92 * sc);

  // Foreground bank with pines, left and right, to frame the screen edges
  g.fillStyle = '#060e1b';
  g.beginPath(); g.moveTo(0, ph); g.lineTo(0, ph - 150 * sc); g.quadraticCurveTo(60 * sc, ph - 130 * sc, 150 * sc, ph - 70 * sc);
  g.quadraticCurveTo(230 * sc, ph - 30 * sc, 330 * sc, ph); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(pw, ph); g.lineTo(pw, ph - 170 * sc); g.quadraticCurveTo(pw - 80 * sc, ph - 140 * sc, pw - 190 * sc, ph - 76 * sc);
  g.quadraticCurveTo(pw - 280 * sc, ph - 30 * sc, pw - 380 * sc, ph); g.closePath(); g.fill();
  const prnd = rngFrom(777);
  const pines: [number, number][] = [[42, 150], [104, 118], [176, 98], [236, 74], [pw - 46, 168], [pw - 112, 132], [pw - 186, 106], [pw - 252, 80]];
  for (const [px, hgt] of pines) fir(g, px * (pw / 1440), ph, hgt * sc * (0.9 + prnd() * 0.25), '#050b16');

  return c;
}

// ============================================================ START FLOW
export class StartFlow {
  stage: StartFlowState['stage'] = 'login';
  mode: Mode = 'signin';
  private opts: StartFlowOptions;
  status: StartStatus;
  private user: string | null = null;
  private token: string | null = null;
  private root: HTMLDivElement;
  private backdrop: WorldBackdrop | null = null;
  private portrait: PortraitStage | null = null;
  private portraitGen = 0;
  private chars: CharacterSummary[] = [];
  private guestChars: GuestChar[] = [];
  private activeId: number | null = null;
  private modalEl: HTMLElement | null = null;
  /** The Escape handler of the open modal, so closeModal() always removes it (no leaked listeners). */
  private modalEsc: ((e: KeyboardEvent) => void) | null = null;
  private msgEl: HTMLElement | null = null;
  private busy = false;
  /** Saved session found on this device: only ever shown as "Continue as <name>" on the login screen. */
  private savedSession: SavedSession | null = null;
  /** Changes on every screen swap, so late network answers do not touch a screen the player already left. */
  private screenGen = 0;
  /** True once the player typed in the login form, so a late status refresh never redraws it under their fingers. */
  private loginDirty = false;
  private resizeHandler = (): void => { this.backdrop?.resize(); };

  constructor(opts: StartFlowOptions) {
    this.opts = opts;
    this.status = opts.status ?? { accounts: true, google: false, mail: false };
    this.root = document.createElement('div'); this.root.id = 'start-root'; this.root.className = 'sf-root';
    (document.getElementById('app') ?? document.body).appendChild(this.root);
    window.addEventListener('resize', this.resizeHandler);
  }

  state(): StartFlowState {
    return { stage: this.stage, mode: this.stage === 'login' ? null : (this.user ? 'account' : 'guest'), user: this.user, characters: this.chars.length, backdrop: !!this.backdrop, status: this.status };
  }

  /** Opens the first screen. It is always the login screen (or the reset form on it for a reset link): the login shows
   *  at once, without waiting on the network. A saved session NEVER skips it: the server is asked in the background,
   *  and the most a saved session does is fill the username and offer "Continue as <name>" on the login screen. The
   *  player presses that button to go on to the character screen. */
  async open(): Promise<void> {
    const params = new URLSearchParams(window.location.search);
    const resetToken = params.get('reset');
    if (resetToken) { this.savedSession = null; this.showLogin({ resetToken }); return; }
    this.savedSession = null;
    this.showLogin({ googleFailed: params.get('auth') === 'google_failed' });
    void this.probeStart();
  }

  /** Background check after the login screen is already up: server options, then (if a token is saved) the account.
   *  It only updates the login screen; it never opens the character screen. */
  private async probeStart(): Promise<void> {
    const gen = this.screenGen;
    const token = getSessionToken();
    const [status, me] = await Promise.all([serverStatus(), token ? accountMe() : Promise.resolve(null)]);
    if (gen !== this.screenGen || this.stage !== 'login') return;
    const optionsChanged = status.accounts !== this.status.accounts || status.google !== this.status.google;
    this.status = status;
    const offer = planResume({ token: this.status.accounts ? token : null, me });
    if (offer.clearToken) setSessionToken(null);
    this.savedSession = offer.session;
    if (optionsChanged && !this.loginDirty) {
      // Server options arrived late (accounts off, Google on): redraw the login card with them and the same offer.
      const notice = this.root.querySelector('#sf-login .sf-msg')?.textContent ?? '';
      this.showLogin({ session: this.savedSession, notice });
      return;
    }
    this.applySessionOffer();
  }

  /** Puts the saved session on the login screen: "Continue as <name>" button and the filled username field. */
  private applySessionOffer(): void {
    const s = this.savedSession; if (!s) return;
    const el = this.root.querySelector('#sf-login'); if (!el) return;
    const wrap = el.querySelector('#sf-continue-wrap') as HTMLElement | null;
    const btn = el.querySelector('#sf-continue') as HTMLButtonElement | null;
    const user = el.querySelector('#sf-user') as HTMLInputElement | null;
    if (btn) btn.textContent = `Continue as ${s.username}`;
    if (wrap) wrap.classList.remove('hidden');
    if (user && !user.value) user.value = s.username;
  }

  /** "Continue as <name>" pressed: only now does the saved session reach the character screen. */
  private continueSession(): void {
    const s = this.savedSession; if (!s) return;
    this.token = s.token; this.user = s.username; this.chars = s.characters; this.activeId = s.activeId; this.mode = 'signin';
    this.showCharacters();
  }

  /** Leaves the menus for the world. main.ts takes over from here. */
  enterWorld(save: PlayerSave, opts: EnterWorldOptions): void {
    this.stage = 'world';
    this.leave();
    this.opts.enterWorld(save, opts);
  }

  private leave(): void {
    this.backdrop?.stop(); this.backdrop = null;
    this.portrait?.dispose(); this.portrait = null; this.portraitGen++;
    window.removeEventListener('resize', this.resizeHandler);
    this.closeModal(); this.msgEl = null;
    this.root.innerHTML = ''; this.root.classList.add('hidden');
  }

  private setBackdrop(html: string, id: string): { el: HTMLElement; msg: HTMLElement } {
    this.modalEl = null;
    this.screenGen++;
    this.loginDirty = false;
    this.root.classList.remove('hidden');
    this.root.innerHTML = html;
    const el = this.root.querySelector(`#${id}`) as HTMLElement;
    const msg = this.root.querySelector('.sf-msg') as HTMLElement;
    this.backdrop?.stop();
    const cv = el.querySelector('canvas.sf-bg') as HTMLCanvasElement | null;
    this.backdrop = cv ? new WorldBackdrop(cv) : null;
    this.backdrop?.start();
    this.msgEl = msg;
    return { el, msg };
  }

  private say(msg: HTMLElement | null, text: string, kind: '' | 'bad' | 'good' | 'warn' = ''): void {
    if (!msg) return;
    msg.textContent = text; msg.className = 'sf-msg ' + kind;
  }

  // ------------------------------------------------------------ LOGIN
  showLogin(opts: { resetToken?: string; googleFailed?: boolean; notice?: string; session?: SavedSession | null } = {}): void {
    this.stage = 'login';
    this.portrait?.dispose(); this.portrait = null;
    this.savedSession = opts.resetToken ? null : (opts.session ?? null);
    if (opts.resetToken) { this.buildReset(opts.resetToken); return; }
    const accounts = this.status.accounts;
    const session = this.savedSession;
    // Saved session: it fills the username and offers "Continue as <name>" on this screen. It never opens the characters
    // by itself: the player presses the button. Hidden until the background check confirms the token.
    const cont = `<div class="sf-continue${session ? '' : ' hidden'}" id="sf-continue-wrap">
          <button class="btn primary sf-continue-btn" id="sf-continue" type="button">Continue as ${escapeHtml(session?.username ?? '')}</button>
          <div class="sf-hint">You are signed in on this device. Press the button to choose a character.</div>
          <div class="sf-sep"><span>or sign in</span></div>
        </div>`;
    const brand = `<header class="sf-brand">
        <h1 class="sf-title">HEAVENS AGE</h1>
        <div class="sf-sub">Frostbound Saga</div>
        <p class="sf-lead">Nine continents. Nine citadels. One hundred and ten dungeons. Take up blade and staff beneath the Titan's Spine and carve your name into the northern sky.</p>
      </header>`;
    const google = this.status.google
      ? `<a class="btn secondary sf-google" href="/api/auth/google/start">Continue with Google</a>`
      : '';
    const forms = accounts ? `
      ${cont}
      <div class="sf-tabs" role="tablist">
        <button class="sf-tab active" type="button" data-mode="signin" role="tab">Sign In</button>
        <button class="sf-tab" type="button" data-mode="create" role="tab">Create Account</button>
      </div>
      <form class="sf-form" id="sf-signin" autocomplete="on" novalidate>
        <label for="sf-user">Username</label>
        <input id="sf-user" type="text" maxlength="20" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="Username" value="${escapeHtml(session?.username ?? '')}" />
        <label for="sf-pass">Password</label>
        <input id="sf-pass" type="password" maxlength="128" autocomplete="current-password" placeholder="Password" />
        <button class="btn primary sf-submit" id="sf-signin-go" type="submit">Sign In</button>
        <button class="sf-link sf-forgot-link" id="sf-forgot-toggle" type="button">Lost password?</button>
        <div class="sf-forgot hidden" id="sf-forgot">
          <label for="sf-fg-id">Username or email</label>
          <input id="sf-fg-id" type="text" maxlength="120" autocomplete="username" placeholder="Username or email" />
          <button class="btn small secondary" id="sf-fg-go" type="button">Send Reset Link</button>
        </div>
      </form>
      <form class="sf-form hidden" id="sf-create" autocomplete="on" novalidate>
        <label for="sf-c-user">Username (3-20 letters, numbers, underscore)</label>
        <input id="sf-c-user" type="text" maxlength="20" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="Username" />
        <label for="sf-c-pass">Password (8+ characters)</label>
        <input id="sf-c-pass" type="password" maxlength="128" autocomplete="new-password" placeholder="At least 8 characters" />
        <label for="sf-c-email">Email (optional, for password reset)</label>
        <input id="sf-c-email" type="email" maxlength="120" autocomplete="email" placeholder="Optional" />
        <button class="btn primary sf-submit" id="sf-create-go" type="submit">Create Account</button>
      </form>` : `
      <div class="sf-offline">The account server is not reachable from this browser right now. You can still play as a guest.</div>`;
    const html = `<div class="sf-screen sf-login" id="sf-login">
      <canvas class="sf-bg" aria-hidden="true"></canvas>
      <div class="sf-vignette"></div>
      <div class="sf-login-wrap">
        ${brand}
        <section class="sf-card sf-auth-card" aria-label="Account">
          ${forms}
          <div class="sf-msg" role="status">${escapeHtml(opts.notice ?? '')}</div>
          ${accounts ? `<div class="sf-sep"><span>or</span></div>` : ''}
          <button class="btn secondary sf-guest" id="sf-guest" type="button">Continue as Guest</button>
          <div class="sf-hint">Guest heroes stay in this browser only. Sign in to keep your characters on the server.</div>
          ${google}
        </section>
      </div>
      <footer class="sf-foot">${accounts ? 'Account database and Titan Guard active · your items are protected on the server' : 'Offline · guest heroes are saved in this browser'}</footer>
    </div>`;
    const { el, msg } = this.setBackdrop(html, 'sf-login');

    el.querySelector('#sf-guest')?.addEventListener('click', () => { void this.enterGuest(); });
    el.querySelector('#sf-continue')?.addEventListener('click', () => this.continueSession());
    el.querySelectorAll('input').forEach((inp) => inp.addEventListener('input', () => { this.loginDirty = true; }));
    if (opts.googleFailed) this.say(msg, 'Google sign-in failed or is not set up on this server.', 'warn');
    if (!accounts) return;

    // tabs
    const setMode = (m: Mode): void => {
      this.mode = m;
      el.querySelector('#sf-signin')?.classList.toggle('hidden', m !== 'signin');
      el.querySelector('#sf-create')?.classList.toggle('hidden', m !== 'create');
      el.querySelectorAll('.sf-tab').forEach((b) => b.classList.toggle('active', (b as HTMLElement).dataset.mode === m));
      this.say(msg, '');
    };
    el.querySelectorAll('.sf-tab').forEach((b) => b.addEventListener('click', () => setMode((b as HTMLElement).dataset.mode as Mode)));

    const user = el.querySelector('#sf-user') as HTMLInputElement, pass = el.querySelector('#sf-pass') as HTMLInputElement, go = el.querySelector('#sf-signin-go') as HTMLButtonElement;
    const doSignIn = async (): Promise<void> => {
      const username = user.value.trim(), password = pass.value;
      if (!username || !password) { this.say(msg, 'Enter your username and password.', 'bad'); return; }
      if (this.busy) return; this.busy = true; go.disabled = true;
      this.say(msg, 'Signing in…');
      const r = await api('/api/auth/login', { body: { username, password }, token: null });
      this.busy = false; go.disabled = false;
      if (r.ok && r.data?.token) { this.afterAuth(r.data); return; }
      this.say(msg, r.data?.error || (r.status === 0 ? 'Could not reach the game server.' : 'Could not sign in.'), 'bad');
    };
    (el.querySelector('#sf-signin') as HTMLFormElement).addEventListener('submit', (e) => { e.preventDefault(); void doSignIn(); });
    el.querySelector('#sf-forgot-toggle')?.addEventListener('click', () => {
      el.querySelector('#sf-forgot')?.classList.toggle('hidden');
      const f = el.querySelector('#sf-fg-id') as HTMLInputElement | null; if (f) window.setTimeout(() => f.focus(), 30);
    });
    el.querySelector('#sf-fg-go')?.addEventListener('click', async () => {
      const identifier = (el.querySelector('#sf-fg-id') as HTMLInputElement).value.trim();
      if (!identifier) { this.say(msg, 'Enter your username or email address.', 'bad'); return; }
      this.say(msg, 'Sending reset link…');
      const r = await api('/api/auth/forgot', { body: { identifier }, token: null });
      if (r.data?.ok) this.say(msg, r.data.message || 'If an account matches, a reset link is on its way.', 'good');
      else this.say(msg, r.data?.error || 'Password reset is not available right now.', r.status === 0 ? 'bad' : 'warn');
    });

    const cUser = el.querySelector('#sf-c-user') as HTMLInputElement, cPass = el.querySelector('#sf-c-pass') as HTMLInputElement, cEmail = el.querySelector('#sf-c-email') as HTMLInputElement, cGo = el.querySelector('#sf-create-go') as HTMLButtonElement;
    const doCreate = async (): Promise<void> => {
      const username = cUser.value.trim(), password = cPass.value, email = cEmail.value.trim();
      if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) { this.say(msg, 'Username must be 3-20 letters, numbers or underscores.', 'bad'); return; }
      if (password.length < 8) { this.say(msg, 'Password must be at least 8 characters.', 'bad'); return; }
      if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { this.say(msg, 'That email address does not look valid.', 'bad'); return; }
      if (this.busy) return; this.busy = true; cGo.disabled = true;
      this.say(msg, 'Creating your account…');
      const r = await api('/api/auth/register', { body: { username, password, email: email || undefined }, token: null });
      this.busy = false; cGo.disabled = false;
      if (r.ok && r.data?.token) { this.afterAuth(r.data); return; }
      this.say(msg, r.data?.error || (r.status === 0 ? 'Could not reach the game server.' : 'Could not create the account.'), 'bad');
    };
    (el.querySelector('#sf-create') as HTMLFormElement).addEventListener('submit', (e) => { e.preventDefault(); void doCreate(); });
    window.setTimeout(() => user.focus(), 60);
  }

  private buildReset(token: string): void {
    const html = `<div class="sf-screen sf-login" id="sf-login">
      <canvas class="sf-bg" aria-hidden="true"></canvas>
      <div class="sf-vignette"></div>
      <div class="sf-login-wrap">
        <header class="sf-brand"><h1 class="sf-title">HEAVENS AGE</h1><div class="sf-sub">Frostbound Saga</div></header>
        <section class="sf-card sf-auth-card" aria-label="Choose a new password">
          <h3 class="sf-card-title">Choose a new password</h3>
          <form class="sf-form" id="sf-reset" novalidate>
            <label for="sf-r-pass">New password (8+ characters)</label>
            <input id="sf-r-pass" type="password" maxlength="128" autocomplete="new-password" placeholder="New password" />
            <label for="sf-r-pass2">Repeat password</label>
            <input id="sf-r-pass2" type="password" maxlength="128" autocomplete="new-password" placeholder="Repeat password" />
            <button class="btn primary sf-submit" type="submit">Change Password</button>
          </form>
          <div class="sf-msg" role="status"></div>
          <button class="sf-link" id="sf-reset-back" type="button">Back to sign in</button>
        </section>
      </div>
    </div>`;
    const { el, msg } = this.setBackdrop(html, 'sf-login');
    const form = el.querySelector('#sf-reset') as HTMLFormElement;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const p1 = (el.querySelector('#sf-r-pass') as HTMLInputElement).value, p2 = (el.querySelector('#sf-r-pass2') as HTMLInputElement).value;
      if (p1.length < 8) { this.say(msg, 'Password must be at least 8 characters.', 'bad'); return; }
      if (p1 !== p2) { this.say(msg, 'The two passwords do not match.', 'bad'); return; }
      this.say(msg, 'Changing password…');
      const r = await api('/api/auth/reset', { body: { token, password: p1 } });
      if (r.ok) {
        try { window.history.replaceState({}, '', window.location.pathname); } catch { /* ignore */ }
        this.say(msg, r.data?.message || 'Password changed. You can sign in now.', 'good');
        (el.querySelector('#sf-reset') as HTMLElement).classList.add('hidden');
      } else this.say(msg, r.data?.error || 'Could not reset the password.', 'bad');
    });
    el.querySelector('#sf-reset-back')?.addEventListener('click', () => {
      try { window.history.replaceState({}, '', window.location.pathname); } catch { /* ignore */ }
      this.showLogin();
    });
    window.setTimeout(() => (el.querySelector('#sf-r-pass') as HTMLInputElement).focus(), 60);
  }

  private afterAuth(data: any): void {
    this.savedSession = null;
    const token = String(data.token ?? '');
    if (token) { setSessionToken(token); this.token = token; }
    this.user = String(data.username ?? '');
    this.chars = Array.isArray(data.characters) ? data.characters : [];
    this.activeId = data.activeId ?? null;
    this.showCharacters();
  }

  // ------------------------------------------------------------ CHARACTERS
  private async enterGuest(): Promise<void> {
    this.savedSession = null;
    this.user = null; this.token = null; this.mode = 'signin';
    let list = loadGuests();
    let local: PlayerSave | null = null;
    try { local = await loadSave(); } catch { /* no local save */ }
    if (list.length === 0) {
      // A local save from the old single-save flow becomes the first guest character.
      if (local) { list = [{ id: 'local-1', createdAt: local.createdAt || Date.now(), save: local }]; storeGuests(list); }
    } else if (local) {
      // The live local slot holds the last-played guest's real progress (settings, inventory, level, position),
      // not the creation snapshot from the roster: read it back into that guest hero.
      const merged = mergeGuestSave(list, getActiveGuestId(), local);
      if (merged) { list = merged; storeGuests(list); }
    }
    this.guestChars = list;
    this.chars = list.map((g) => characterSummary(g.save, undefined, g.createdAt));
    this.activeId = null;
    this.showCharacters();
  }

  showCharacters(): void {
    this.stage = 'characters';
    this.portraitGen++;
    const guest = !this.user;
    const n = this.chars.length;
    const who = guest
      ? `<span class="sf-who-text">Guest · this browser only</span><button class="sf-link" id="sf-signin-link" type="button">Sign in</button>`
      : `<span class="sf-who-text">Signed in as <b>${escapeHtml(this.user)}</b></span><button class="sf-link" id="sf-signout" type="button">Sign out</button>`;
    const cards = this.chars.map((c, i) => {
      const look = classLookFor(c.lineId, c.tier);
      const race = raceById(c.race);
      return `<article class="sf-char${this.activeId !== null && c.id === this.activeId ? ' active' : ''}" data-idx="${i}" data-name="${escapeHtml(c.name)}" style="--accent:${race.accent};--class-glow:${'#' + look.colors.glow.toString(16).padStart(6, '0')}">
        <div class="sf-portrait" style="background:${cardBackground(look)}">
          <canvas class="sf-pic" width="240" height="280" aria-label="${escapeHtml(c.className)} portrait"></canvas>
          <span class="sf-tier-badge">Tier ${c.tierNo}</span>
        </div>
        <div class="sf-char-info">
          <b class="sf-cname">${escapeHtml(c.name)}</b>
          <span class="sf-cclass">${escapeHtml(c.className)} <em>· Tier ${c.tierNo}</em></span>
          <span class="sf-cmeta"><i class="sf-race" style="color:${race.accent}">${escapeHtml(c.raceName)}</i> · Level ${c.level}</span>
          <span class="sf-ctown">${escapeHtml(c.town)}${c.playTime > 0 ? ` · ${Math.floor(c.playTime / 3600)}h ${Math.floor((c.playTime % 3600) / 60)}m played` : ''}</span>
          <div class="sf-char-actions">
            <button class="btn primary sf-play" type="button">Play</button>
            <button class="btn small danger sf-del" type="button">Delete</button>
          </div>
        </div>
      </article>`;
    }).join('');
    const newCard = n < GUEST_MAX
      ? `<button class="sf-new" id="sf-new" type="button" aria-label="Create a new character"><span class="sf-plus">+</span><b>New character</b><i>Pick a race, a class and a name</i></button>`
      : `<div class="sf-new sf-new-full"><b>Roster full</b><i>You can keep ${GUEST_MAX} characters. Delete one to make room.</i></div>`;
    const empty = n === 0
      ? `<div class="sf-empty"><b>No heroes yet</b><span>Forge your first character to enter the world.</span></div>` : '';
    const html = `<div class="sf-screen sf-chars" id="sf-chars">
      <canvas class="sf-bg" aria-hidden="true"></canvas>
      <div class="sf-vignette"></div>
      <header class="sf-top">
        <div class="sf-brand-sm"><b>HEAVENS AGE</b><span>Character Select</span></div>
        <div class="sf-who">${who}</div>
      </header>
      <main class="sf-main">
        <div class="sf-chars-head">
          <h2>Choose your hero</h2>
          <p>${n === 0 ? 'Create your first character to begin.' : 'Pick a character to enter the world, or forge a new one.'}</p>
        </div>
        <div class="sf-cards" id="sf-cards">${empty}${cards}${newCard}</div>
        <div class="sf-msg" id="sf-cmsg" role="status"></div>
      </main>
    </div>`;
    const { el, msg } = this.setBackdrop(html, 'sf-chars');

    el.querySelector('#sf-signout')?.addEventListener('click', () => { void this.signOut(); });
    el.querySelector('#sf-signin-link')?.addEventListener('click', () => this.showLogin());
    el.querySelector('#sf-new')?.addEventListener('click', () => this.openCreator());
    el.querySelectorAll('.sf-char').forEach((card) => {
      const idx = Number((card as HTMLElement).dataset.idx);
      const c = this.chars[idx]; if (!c) return;
      (card.querySelector('.sf-play') as HTMLButtonElement | null)?.addEventListener('click', () => { void this.playCharacter(idx, msg); });
      (card.querySelector('.sf-del') as HTMLButtonElement | null)?.addEventListener('click', () => this.confirmDelete(idx, msg));
    });
    // Paint the class-look portraits after the cards are on screen, one by one.
    void this.paintPortraits(el, msg);
  }

  private async paintPortraits(el: HTMLElement, msg: HTMLElement): Promise<void> {
    const gen = ++this.portraitGen;
    const canvases = Array.from(el.querySelectorAll('.sf-pic')) as HTMLCanvasElement[];
    if (canvases.length === 0) return;
    if (!this.portrait) this.portrait = new PortraitStage(240, 280);
    const ok = await this.portrait.ready().catch(() => false);
    if (!ok) return;
    for (let i = 0; i < canvases.length; i++) {
      if (gen !== this.portraitGen || this.stage !== 'characters' || !document.contains(canvases[i])) return;
      const c = this.chars[i]; if (!c) continue;
      this.portrait.render(canvases[i], classLookFor(c.lineId, c.tier), 'low', c.race);
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
    }
  }

  private async signOut(): Promise<void> {
    if (this.token) await api('/api/auth/logout', { body: {}, token: this.token }).catch(() => null);
    setSessionToken(null); this.token = null; this.user = null; this.chars = []; this.activeId = null;
    this.showLogin({ notice: 'You are signed out.' });
  }

  private async playCharacter(idx: number, msg: HTMLElement): Promise<void> {
    const c = this.chars[idx]; if (!c || this.busy) return;
    if (!this.user) {
      const g = this.guestChars[idx]; if (!g) return;
      this.busy = true;
      setActiveGuestId(g.id);
      try { await saveGame(g.save); } catch { /* the game saves again on load */ }
      this.busy = false;
      this.enterWorld(g.save, { fresh: isNewHero(g.save), authToken: null });
      return;
    }
    setActiveGuestId(null);
    this.busy = true;
    this.say(msg, `Entering the world as ${c.name}…`);
    const r = await api('/api/characters/select', { body: { id: c.id } });
    this.busy = false;
    if (r.status === 401) { setSessionToken(null); this.token = null; this.user = null; this.showLogin({ notice: 'Your session expired. Sign in again.' }); return; }
    if (!r.ok || !r.data?.save) { this.say(msg, r.data?.error || 'Could not load that character.', 'bad'); return; }
    const save = snapshotToSave(r.data.save);
    save.race = c.race;
    this.enterWorld(save, { fresh: isNewHero(save), authToken: this.token });
  }

  // ------------------------------------------------------------ DELETE (with confirm)
  private confirmDelete(idx: number, msg: HTMLElement): void {
    const c = this.chars[idx]; if (!c) return;
    const last = this.chars.length <= 1;
    this.openModal(`<h3 class="sf-card-title">Delete ${escapeHtml(c.name)}?</h3>
      <p class="sf-modal-text">${last ? 'This is your only character. You need at least one character, so create another one first.' : `The ${escapeHtml(c.className)} and all gear, coins and progress on this character will be lost. This cannot be undone.`}</p>
      <div class="sf-modal-actions">
        <button class="btn secondary" id="sf-cancel" type="button">Cancel</button>
        <button class="btn danger" id="sf-confirm-del" type="button"${last ? ' disabled' : ''}>Delete character</button>
      </div>
      <div class="sf-msg" id="sf-modal-msg" role="status"></div>`);
    const modal = this.modalEl!;
    modal.querySelector('#sf-cancel')?.addEventListener('click', () => this.closeModal());
    const go = modal.querySelector('#sf-confirm-del') as HTMLButtonElement;
    go.addEventListener('click', async () => {
      if (last || go.disabled) return;
      go.disabled = true;
      const mmsg = modal.querySelector('#sf-modal-msg') as HTMLElement;
      this.say(mmsg, 'Deleting…');
      if (!this.user) {
        const g = this.guestChars[idx]; if (!g) return;
        this.guestChars.splice(idx, 1); storeGuests(this.guestChars);
        if (getActiveGuestId() === g.id) setActiveGuestId(null);
        this.chars = this.guestChars.map((x) => characterSummary(x.save, undefined, x.createdAt));
        this.closeModal(); this.showCharacters(); return;
      }
      const r = await api('/api/characters/delete', { body: { id: c.id } });
      if (!r.ok) { go.disabled = false; this.say(mmsg, r.data?.error || 'Could not delete that character.', 'bad'); return; }
      this.chars = Array.isArray(r.data.characters) ? r.data.characters : [];
      this.activeId = r.data.activeId ?? this.activeId;
      this.closeModal(); this.showCharacters();
      const fresh = this.root.querySelector('#sf-cmsg'); if (fresh) this.say(fresh as HTMLElement, `${c.name} was deleted.`, 'good');
    });
  }

  // ------------------------------------------------------------ CREATE (race -> class -> name)
  private openCreator(): void {
    const guest = !this.user;
    const raceTiles = RACES.map((r, i) => `<button class="sf-pick sf-race-pick" type="button" data-race="${r.id}" style="--accent:${r.accent}">
        <span class="sf-race-dot"></span><b>${escapeHtml(r.name)}</b><i>${escapeHtml(r.home)}</i><small>${escapeHtml(r.desc)}</small>
      </button>`).join('');
    const lines = JOB_LINES.map((line) => {
      const look = CLASS_LOOKS.find((l) => l.lineId === line.id && l.tier === 0)!;
      return `<button class="sf-pick sf-class-pick" type="button" data-line="${line.id}" style="background:${cardBackground(look)};--accent:${'#' + look.colors.glow.toString(16).padStart(6, '0')}">
        <b>${escapeHtml(line.tiers[0].name)}</b><i>${escapeHtml(line.role)}</i><small>${escapeHtml(look.blurb)}</small><span class="sf-class-line">${escapeHtml(line.name)} line · Tier 1 of 3</span>
      </button>`;
    }).join('');
    this.openModal(`<button class="sf-x" id="sf-x" type="button" aria-label="Close">×</button>
      <h3 class="sf-card-title">Forge a new hero</h3>
      <div class="sf-steps"><span class="on" data-s="1">1 Race</span><span data-s="2">2 Class</span><span data-s="3">3 Name</span></div>
      <div class="sf-step" data-step="1">
        <p class="sf-step-hint">Pick your race. Human is the first choice.</p>
        <div class="sf-picks sf-races">${raceTiles}</div>
      </div>
      <div class="sf-step hidden" data-step="2">
        <p class="sf-step-hint">Pick your class. Each one has its own armour, weapon and glow, and grows into two higher tiers.</p>
        <div class="sf-picks sf-classes">${lines}</div>
      </div>
      <div class="sf-step hidden" data-step="3">
        <p class="sf-step-hint">Name your hero. Names use 2-18 letters, numbers, spaces, ' or - and pass the profanity filter.</p>
        <label class="sf-label" for="sf-char-name">Character name</label>
        <input id="sf-char-name" class="sf-name-input" type="text" maxlength="18" autocomplete="off" autocapitalize="words" spellcheck="false" placeholder="Type a name..." />
        <div class="sf-picked" id="sf-picked"></div>
        <div class="sf-modal-actions">
          <button class="btn secondary" id="sf-back" type="button">Back</button>
          <button class="btn primary" id="sf-create-char" type="button" disabled>Create hero</button>
        </div>
      </div>
      <div class="sf-msg" id="sf-modal-msg" role="status"></div>
      <div class="sf-modal-note">${guest ? 'Guest heroes stay in this browser only.' : 'Your hero is stored on the server with your account.'}</div>`);
    const modal = this.modalEl!;
    const mmsg = modal.querySelector('#sf-modal-msg') as HTMLElement;
    let race: RaceDef | null = null; let lineId: string | null = null;
    const goStep = (n: number): void => {
      modal.querySelectorAll('.sf-step').forEach((s) => s.classList.toggle('hidden', (s as HTMLElement).dataset.step !== String(n)));
      modal.querySelectorAll('.sf-steps span').forEach((s) => s.classList.toggle('on', Number((s as HTMLElement).dataset.s) <= n));
      const foc = n === 3 ? modal.querySelector('#sf-char-name') as HTMLInputElement | null : modal.querySelector('.sf-step:not(.hidden) .sf-pick') as HTMLElement | null;
      if (foc) window.setTimeout(() => foc.focus(), 40);
    };
    modal.querySelector('#sf-x')?.addEventListener('click', () => this.closeModal());
    modal.querySelectorAll('.sf-race-pick').forEach((b) => b.addEventListener('click', () => {
      race = raceById((b as HTMLElement).dataset.race); modal.querySelectorAll('.sf-race-pick').forEach((x) => x.classList.toggle('on', x === b)); goStep(2);
    }));
    modal.querySelectorAll('.sf-class-pick').forEach((b) => b.addEventListener('click', () => {
      lineId = (b as HTMLElement).dataset.line ?? null; modal.querySelectorAll('.sf-class-pick').forEach((x) => x.classList.toggle('on', x === b));
      const line = JOB_LINES.find((l) => l.id === lineId); const look = lookForLine(lineId);
      const picked = modal.querySelector('#sf-picked') as HTMLElement | null;
      if (picked && race && line && look) picked.innerHTML = `<span class="sf-race-dot" style="background:${race.accent}"></span><b>${escapeHtml(race.name)}</b> ${escapeHtml(line.tiers[0].name)} <i>· Tier 1 · ${escapeHtml(look.blurb)}</i>`;
      goStep(3);
    }));
    modal.querySelector('#sf-back')?.addEventListener('click', () => goStep(lineId ? 2 : 1));
    const nameIn = modal.querySelector('#sf-char-name') as HTMLInputElement, createBtn = modal.querySelector('#sf-create-char') as HTMLButtonElement;
    const refresh = (): void => {
      const nm = cleanCharacterName(nameIn.value);
      createBtn.disabled = !(race && lineId && validCharacterName(nm));
      createBtn.textContent = nm ? `Create ${nm}` : 'Create hero';
    };
    nameIn.addEventListener('input', () => { this.say(mmsg, ''); refresh(); });
    nameIn.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !createBtn.disabled) { e.preventDefault(); void submit(); } });
    const submit = async (): Promise<void> => {
      if (createBtn.disabled || this.busy || !race || !lineId) return;
      const nm = cleanCharacterName(nameIn.value);
      if (!validCharacterName(nm)) { this.say(mmsg, 'Enter a name of 2-18 letters. It starts with a letter.', 'bad'); return; }
      this.busy = true; createBtn.disabled = true;
      this.say(mmsg, 'Forging your hero…');
      if (!this.user) {
        this.busy = false;
        if (this.guestChars.length >= GUEST_MAX) { this.say(mmsg, `You can keep at most ${GUEST_MAX} characters.`, 'bad'); refresh(); return; }
        const save = newSave(nm);
        applyNewPlayerGifts(save);
        save.race = race.id; save.lineId = lineId; save.tier = 0;
        const g: GuestChar = { id: 'g' + Date.now().toString(36), createdAt: Date.now(), save };
        this.guestChars.push(g); storeGuests(this.guestChars);
        this.chars = this.guestChars.map((x) => characterSummary(x.save, undefined, x.createdAt));
        this.closeModal(); this.showCharacters();
        const fresh = this.root.querySelector('#sf-cmsg'); if (fresh) this.say(fresh as HTMLElement, `${nm} the ${JOB_LINES.find((l) => l.id === lineId)!.tiers[0].name} is ready.`, 'good');
        return;
      }
      const r = await api('/api/characters/create', { body: { name: nm, race: race.id, lineId } });
      this.busy = false;
      if (r.status === 401) { setSessionToken(null); this.token = null; this.user = null; this.showLogin({ notice: 'Your session expired. Sign in again.' }); return; }
      if (!r.ok) { this.say(mmsg, r.data?.error || 'Could not create the character.', 'bad'); refresh(); return; }
      this.chars = Array.isArray(r.data.characters) ? r.data.characters : this.chars;
      this.closeModal(); this.showCharacters();
      const fresh = this.root.querySelector('#sf-cmsg'); if (fresh) this.say(fresh as HTMLElement, `${nm} is ready. Press Play to enter the world.`, 'good');
    };
    createBtn.addEventListener('click', () => { void submit(); });
    goStep(1);
  }

  // ------------------------------------------------------------ MODAL HELPERS
  private openModal(inner: string): void {
    this.closeModal();
    const el = document.createElement('div'); el.className = 'sf-modal'; el.id = 'sf-modal';
    el.innerHTML = `<div class="sf-modal-card" role="dialog" aria-modal="true">${inner}</div>`;
    el.addEventListener('mousedown', (e) => { if (e.target === el) this.closeModal(); });
    this.root.appendChild(el);
    this.modalEl = el;
    const esc = (e: KeyboardEvent): void => { if (e.key === 'Escape') this.closeModal(); };
    this.modalEsc = esc;
    window.addEventListener('keydown', esc, true);
  }

  private closeModal(): void {
    if (this.modalEsc) { window.removeEventListener('keydown', this.modalEsc, true); this.modalEsc = null; }
    this.modalEl?.remove(); this.modalEl = null;
  }
}

/** A hero that has not played yet gets the welcome banner. */
function isNewHero(save: PlayerSave): boolean {
  return !(Number(save.playTime) > 0) && !(Number(save.xp) > 0);
}

function lookForLine(lineId: string | null): ClassLook | null {
  if (!lineId) return null;
  return CLASS_LOOKS.find((l) => l.lineId === lineId && l.tier === 0) ?? null;
}

