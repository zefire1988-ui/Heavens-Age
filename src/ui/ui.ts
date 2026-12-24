// HUD, account creation, loading screen, chat, minimap and panel routing. Heavy panels live in ./panels (lazy-loaded).
import type { Game, GameUi, InteractTarget } from '../core/game';
import type { DungeonDef, QuestDef } from '../../shared/types';
import { CONTINENTS, ATTR_INFO, JOB_LINES, LEVEL_CAP, REBIRTH_LEVEL } from '../../shared/constants';
import { skillsFor, BASIC_ATTACKS } from '../../shared/jobs';
import { formatCoins } from '../../shared/formulas';
import type { Panels } from './panels';
import { PETS, MOUNTS } from '../../shared/pets';
import { FASHION_SETS } from '../../shared/fashion';
import { hudScaleFor, type HudScaleName } from '../../shared/hudScale';
import { hudModeFor, layoutCssVars } from '../../shared/hudLayout';
import { setLabelScale } from '../core/labels';
import { promptText } from '../../shared/npcPrompt';

/** Idle time before the HUD fades to half (ms). */
const HUD_DIM_IDLE_MS = 4000;

const TIPS = [
  'Press C to open your hero sheet, spend attribute points and manage your bag.',
  'Upgrades never break or downgrade an item. A failed attempt only uses the stone, scroll and fee.',
  'Set gear drops only from dungeon bosses. Clear a dungeon for a guaranteed set piece.',
  'Speak to a Job Master at level 15, 60 and 150 to change your job. Restat is free there during a job change.',
  'At level 100 you can Rebirth: back to level 1 with permanent +5% power and +8% XP per rebirth.',
  'Ride your mount with R. Mounts run at 50 mph (80.5 km/h).',
  'Pickup pets follow you and automatically collect loot within their radius.',
  'The Scroll of Item Amp adds +10% drop rate for one hour of real time. It does not stack.',
  'Visit every town on foot to unlock fast travel from the world map (M).'
];
const SLOT_ORDER: { slot: string; label: string }[] = [
  { slot: 'weapon', label: 'Weapon' }, { slot: 'chest', label: 'Breastplate' }, { slot: 'helm', label: 'Helm' },
  { slot: 'gauntlets', label: 'Gauntlets' }, { slot: 'leggings', label: 'Leggings' }, { slot: 'boots', label: 'Boots' },
  { slot: 'amulet', label: 'Amulet' }, { slot: 'earring', label: 'Earring' }, { slot: 'bracelet', label: 'Bracelet' },
  { slot: 'ring1', label: 'Ring I' }, { slot: 'ring2', label: 'Ring II' }
];

export class UI implements GameUi {
  game!: Game;
  private uiEl: HTMLElement;
  private showcase: { stop(): void } | null = null;
  private hudEl: HTMLElement;
  private hudMounted = false;
  private accountEl: HTMLElement | null = null;
  private loadingEl: HTMLElement | null = null;
  private tipTimer = 0;
  private tipIndex = 0;
  panels: Panels | null = null;
  private panelsLoading: Promise<void> | null = null;
  activePanel: string | null = null;
  onChatSend: ((channel: 'world' | 'zone' | 'whisper', text: string, to?: string) => void) | null = null;
  onQuitToTitle: (() => void) | null = null;
  onArenaQueue: ((bracket: string) => void) | null = null;
  onArenaCancelQueue: (() => void) | null = null;
  private elMenuPop!: HTMLElement; private elHelper!: HTMLElement; private elHelperOpen!: HTMLElement;
  private elDuelHud!: HTMLElement; private elDuelPrompt!: HTMLElement; private elCtx!: HTMLElement; private elTrade!: HTMLElement;
  private elPartyHud!: HTMLElement; private elPartyPrompt!: HTMLElement;
  private pendingPartyInvite: { from: string; fromName: string } | null = null; private partyTimers = 0;
  private ctxTarget: { token: string; name: string } | null = null;
  private trade: { peerToken: string; peerName: string; myOfferSent: boolean; theirOffer: { items: { baseId: string; count: number; plus: number; uid?: string }[]; coins: string } | null; myConfirmed: boolean; theirConfirmed: boolean; myItems: string[]; coins: string; incoming: boolean } | null = null;

  // HUD element cache
  private elPName!: HTMLElement; private elPLevel!: HTMLElement; private elPortrait!: HTMLElement;
  private elHp!: HTMLElement; private elHpFill!: HTMLElement; private elMp!: HTMLElement; private elMpFill!: HTMLElement; private elXp!: HTMLElement; private elXpFill!: HTMLElement;
  private elChips!: HTMLElement; private elCoins!: HTMLElement; private elDiamonds!: HTMLElement;
  private elMapHead!: HTMLElement; private elMinimap!: HTMLCanvasElement; private elMinimapCtx!: CanvasRenderingContext2D;
  private elHud!: HTMLElement; private elQuestTracker!: HTMLElement; private elQuestMore!: HTMLButtonElement; private elQuestExpand!: HTMLButtonElement; private elQuestOpen!: HTMLButtonElement;
  private questExpanded = false;
  /** Current HUD scale factor (HUD px -> real px), set by refreshHudScale(). */
  private hudScale = 1;
  private dimTimer = 0;
  private elQuestList!: HTMLElement; private elBossBar!: HTMLElement; private elBossName!: HTMLElement; private elBossHp!: HTMLElement; private elBossFill!: HTMLElement;
  private elBanner!: HTMLElement; private elBannerTitle!: HTMLElement; private elBannerSub!: HTMLElement;
  private elToasts!: HTMLElement; private elLoot!: HTMLElement; private elActionBar!: HTMLElement; private elPrompt!: HTMLElement; private elPromptText!: HTMLElement; private elPromptVerb!: HTMLElement;
  private elChatLog!: HTMLElement; private elChatForm!: HTMLFormElement; private elChatInput!: HTMLInputElement;
  private elPerf!: HTMLElement; private elFlash!: HTMLElement;
  private elSkillBtns: HTMLButtonElement[] = []; private elSkillCds: HTMLElement[] = [];
  private builtJobId = '';
  private bannerTimer = 0; private flashTimer = 0;
  private hudTimer = 0; private mapTimer = 0; private questTimer = 0; private perfTimer = 0; private slowTimer = 0;
  private last = { name: '', lvl: 0, job: '', hpW: -1, mpW: -1, xpW: -1, hpT: '', mpT: '', xpT: '', chips: '', coins: '', dia: '' };

  constructor() {
    this.uiEl = document.getElementById('ui-layer')!;
    this.hudEl = document.getElementById('hud-layer')!;
  }

  // ============================================================ ACCOUNT CREATION / SIGN IN
  showAccount(existingName: string | null, cb: {
    onCreate: (name: string) => void;
    onContinue: () => void;
    onServer?: (save: any) => void;
    server?: { accounts: boolean; google: boolean; mail: boolean; demoPayments?: boolean };
  }): void {
    if (this.accountEl) this.accountEl.remove();
    this.hideLoading();
    const server = cb.server ?? { accounts: false, google: false, mail: false };
    const params = new URLSearchParams(window.location.search);
    const resetToken = params.get('reset');
    const el = document.createElement('div');
    el.className = 'screen'; el.id = 'account-screen';
    const bgHtml = `<div class="snow-layer"></div>
      <canvas class="title-showcase" id="title-showcase" aria-label="Hero showcase"></canvas>
      <div class="mountains">
        <svg viewBox="0 0 1440 520" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="mFar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7fa8cf"/><stop offset="1" stop-color="#274a70"/></linearGradient>
            <linearGradient id="mMid" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e8f2fb"/><stop offset="0.35" stop-color="#6f93b8"/><stop offset="1" stop-color="#1a3554"/></linearGradient>
            <linearGradient id="mNear" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c9dcee"/><stop offset="0.3" stop-color="#3a5a7c"/><stop offset="1" stop-color="#0a1626"/></linearGradient>
          </defs>
          <path d="M0 360 L150 220 L260 300 L420 140 L540 290 L700 170 L860 310 L1010 190 L1160 300 L1300 210 L1440 330 L1440 520 L0 520 Z" fill="url(#mFar)" opacity="0.75"/>
          <path d="M0 430 L120 330 L230 380 L380 230 L500 370 L640 280 L790 400 L920 260 L1060 390 L1210 300 L1330 380 L1440 340 L1440 520 L0 520 Z" fill="url(#mMid)"/>
          <path d="M380 230 L410 265 L390 270 L430 300 L350 300 L340 270 L370 265 Z" fill="#ffffff" opacity="0.85"/>
          <path d="M640 280 L662 305 L645 308 L675 330 L610 330 L600 308 L625 305 Z" fill="#ffffff" opacity="0.8"/>
          <path d="M920 260 L950 290 L930 292 L960 320 L880 320 L870 292 L900 290 Z" fill="#ffffff" opacity="0.8"/>
          <path d="M0 520 L0 450 L160 390 L320 440 L480 360 L640 450 L800 380 L960 460 L1120 390 L1280 450 L1440 400 L1440 520 Z" fill="url(#mNear)"/>
          <path d="M120 520 L210 380 L250 420 L300 395 L390 520 Z" fill="#0c1c2e" opacity="0.9"/>
          <path d="M1020 520 L1100 370 L1150 420 L1200 390 L1300 520 Z" fill="#0c1c2e" opacity="0.9"/>
          <path d="M200 380 L230 420 L250 420 L260 430 L210 470 L170 440 Z" fill="#e8f2fb" opacity="0.5"/>
          <path d="M1100 370 L1130 410 L1150 420 L1160 430 L1110 470 L1070 430 Z" fill="#e8f2fb" opacity="0.5"/>
        </svg>
      </div>`;
    const head = `<h1 class="game-title">HEAVENS AGE</h1>
        <div class="game-sub">Frostbound Saga</div>
        <p class="lead">Nine continents. Nine citadels. One hundred and ten dungeons. Take up blade and shield beneath the Titan's Spine and carve your name into the northern sky.</p>`;

    if (resetToken) {
      el.innerHTML = `${bgHtml}<div class="account-card">${head}
        <div class="account-form">
          <h3 style="margin:0 0 4px;text-align:center">Choose a new password</h3>
          <label for="rst-pass">New password (8+ characters)</label>
          <input type="password" id="rst-pass" maxlength="128" autocomplete="new-password" placeholder="New password" />
          <label for="rst-pass2">Repeat password</label>
          <input type="password" id="rst-pass2" maxlength="128" autocomplete="new-password" placeholder="Repeat password" />
          <button class="btn primary" id="rst-go" style="font-size:16px;padding:13px 18px">Change Password</button>
          <div class="account-note" id="rst-msg"></div>
        </div></div>`;
      this.uiEl.appendChild(el); this.accountEl = el;
      const msg = el.querySelector('#rst-msg') as HTMLElement;
      (el.querySelector('#rst-go') as HTMLButtonElement).addEventListener('click', async () => {
        const p1 = (el.querySelector('#rst-pass') as HTMLInputElement).value, p2 = (el.querySelector('#rst-pass2') as HTMLInputElement).value;
        if (p1.length < 8) { msg.textContent = 'Password must be at least 8 characters.'; msg.className = 'account-note bad'; return; }
        if (p1 !== p2) { msg.textContent = 'The two passwords do not match.'; msg.className = 'account-note bad'; return; }
        msg.textContent = 'Changing password…'; msg.className = 'account-note';
        const r = await api('/api/auth/reset', { body: { token: resetToken, password: p1 } });
        if (r.ok) { msg.textContent = r.data.message || 'Password changed. You can sign in now.'; msg.className = 'account-note good'; try { window.history.replaceState({}, '', window.location.pathname); } catch { /* ignore */ } } else { msg.textContent = r.data.error || 'Could not reset the password.'; msg.className = 'account-note bad'; }
      });
      window.setTimeout(() => (el.querySelector('#rst-pass') as HTMLInputElement).focus(), 80);
      return;
    }

    const localFlow = existingName ? `
          <div class="account-actions" id="acc-continue-row">
            <button class="btn primary" id="acc-continue" style="min-width: 240px">Continue as ${escapeHtml(existingName)}</button>
            <button class="btn secondary" id="acc-new">New Local Hero</button>
          </div>
          <div class="account-form hidden" id="acc-form">
            <label for="acc-name">Choose your hero name</label>
            <input type="text" id="acc-name" maxlength="20" autocomplete="off" spellcheck="false" placeholder="Type a name..." />
            <div class="account-actions">
              <button class="btn primary" id="acc-create" disabled>Create Account &amp; Enter</button>
              <button class="btn secondary" id="acc-back">Back</button>
            </div>
            <div class="account-note">Creating a new offline hero replaces the local save stored in this browser.</div>
          </div>
        ` : `
          <div class="account-form" id="acc-form">
            <label for="acc-name">Choose your hero name</label>
            <input type="text" id="acc-name" maxlength="20" autocomplete="off" spellcheck="false" placeholder="Type a name..." />
            <button class="btn primary" id="acc-create" disabled style="font-size:16px;padding:14px 18px">Create Account &amp; Enter</button>
          </div>`;

    const serverFlow = server.accounts ? `
        <div class="tabs" style="padding:0 0 10px">
          <button class="tab active" id="tab-signin" data-mode="signin">Sign In</button>
          <button class="tab" id="tab-create" data-mode="create">Create Account</button>
        </div>
        <div id="pane-signin">
          <div class="account-form">
            <label for="si-user">Username</label>
            <input type="text" id="si-user" maxlength="20" autocomplete="username" spellcheck="false" placeholder="Username" />
            <label for="si-pass">Password</label>
            <input type="password" id="si-pass" maxlength="128" autocomplete="current-password" placeholder="Password" />
            <button class="btn primary" id="si-go" style="font-size:16px;padding:13px 18px">Sign In &amp; Enter</button>
            <div class="account-actions" style="margin-top:4px"><button class="btn tiny secondary" id="forgot-toggle" type="button">Forgot password?</button></div>
            <div id="forgot-box" class="hidden" style="margin-top:6px">
              <label for="fg-id">Username or email</label>
              <input type="text" id="fg-id" maxlength="120" autocomplete="username" placeholder="Username or email" />
              <button class="btn small secondary" id="fg-go" type="button">Send Reset Link</button>
            </div>
          </div>
        </div>
        <div id="pane-create" class="hidden">
          <div class="account-form">
            <label for="cr-user">Username (3-20 letters, numbers, underscore)</label>
            <input type="text" id="cr-user" maxlength="20" autocomplete="username" spellcheck="false" placeholder="Username" />
            <label for="cr-pass">Password (8+ characters)</label>
            <input type="password" id="cr-pass" maxlength="128" autocomplete="new-password" placeholder="Password" />
            <label for="cr-email">Email (optional — only needed for password reset)</label>
            <input type="email" id="cr-email" maxlength="120" autocomplete="email" placeholder="Optional" />
            <label for="cr-hero">Hero name</label>
            <input type="text" id="cr-hero" maxlength="18" autocomplete="off" spellcheck="false" placeholder="Type a name..." />
            <button class="btn primary" id="cr-go" disabled style="font-size:16px;padding:13px 18px">Create Account &amp; Enter</button>
            <div class="account-note">Your account and all items are stored on the server in a permanent database. No email is needed to play.</div>
          </div>
        </div>
        <div id="auth-msg" class="account-note"></div>
        <div class="account-actions" style="margin-top:6px">
          ${server.google ? `<a class="btn secondary" href="/api/auth/google/start">Continue with Google</a>` : `<button class="btn secondary" disabled title="Google sign-in is not configured on this server">Continue with Google (not set up)</button>`}
        </div>
        <div class="account-note">${server.google ? 'Google sign-in is available on this server.' : 'Google sign-in is not set up on this server yet.'}${server.mail ? ' Password reset emails are enabled.' : ' Password reset emails are not set up yet on this server.'} ${server.demoPayments ? 'Premium shop runs in demo mode.' : 'Premium shop uses live checkout.'}</div>
        <div class="account-note" style="margin-top:10px"><button class="btn tiny secondary" id="offline-toggle" type="button">Play offline on this browser instead</button> <span class="small">(local save only — no server-side item protection)</span></div>
      ` : '';

    const localBlock = `<div id="local-flow" class="${server.accounts ? 'hidden' : ''}">
          <div class="account-note" style="margin-bottom:8px">${server.accounts ? 'Offline mode: progress stays in this browser and the server will not protect items.' : 'Offline mode: the account server is not reachable, so progress is saved in this browser only.'}</div>
          ${localFlow}
        </div>`;

    el.innerHTML = `${bgHtml}<div class="account-card">${head}${serverFlow}${localBlock}
        <div class="account-note" id="acc-foot">${server.accounts ? 'Signed-in heroes get server-authoritative inventory, coins, upgrades, banks and trades, protected by Titan Guard.' : 'Your hero name is blank until you type it. Progress is saved locally in this browser.'}</div>
      </div>`;
    this.uiEl.appendChild(el); this.accountEl = el;
    // Title showcase: a close camera circles the hero on the title screen (loaded after the screen is visible).
    this.showcase?.stop(); this.showcase = null;
    const tsCanvas = el.querySelector('#title-showcase') as HTMLCanvasElement | null;
    if (tsCanvas && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      void import('../core/showcase').then((m) => {
        if (!document.body.contains(tsCanvas)) return;
        try { const s = new m.TitleShowcase(tsCanvas); s.start(); this.showcase = s; } catch { /* showcase is optional */ }
      });
    }

    // ---------------- local/offline flow
    const finishLocal = (fn: () => void): void => { this.accountEl?.remove(); this.accountEl = null; fn(); };
    const form = el.querySelector('#acc-form') as HTMLElement | null;
    const nameInput = el.querySelector('#acc-name') as HTMLInputElement | null;
    const createBtn = el.querySelector('#acc-create') as HTMLButtonElement | null;
    let confirmReplace = false;
    if (form && nameInput && createBtn) {
      const refresh = (): void => {
        const ok = nameInput.value.trim().length >= 2;
        createBtn.disabled = !ok;
        createBtn.textContent = confirmReplace && ok ? `Replace save with "${nameInput.value.trim()}"` : 'Create Account & Enter';
      };
      nameInput.addEventListener('input', () => { confirmReplace = false; refresh(); });
      nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !createBtn.disabled) createBtn.click(); });
      createBtn.addEventListener('click', () => {
        const nm = nameInput.value.trim().slice(0, 20);
        if (nm.length < 2) return;
        if (existingName && !confirmReplace) { confirmReplace = true; refresh(); return; }
        finishLocal(() => cb.onCreate(nm));
      });
      refresh();
    }
    el.querySelector('#acc-continue')?.addEventListener('click', () => finishLocal(cb.onContinue));
    el.querySelector('#acc-new')?.addEventListener('click', () => { form?.classList.remove('hidden'); el.querySelector('#acc-continue-row')?.classList.add('hidden'); if (nameInput) nameInput.value = ''; createBtn?.dispatchEvent(new Event('input')); nameInput?.focus(); });
    el.querySelector('#acc-back')?.addEventListener('click', () => { form?.classList.add('hidden'); el.querySelector('#acc-continue-row')?.classList.remove('hidden'); });
    el.querySelector('#offline-toggle')?.addEventListener('click', () => { el.querySelector('#local-flow')?.classList.toggle('hidden'); if (nameInput) window.setTimeout(() => nameInput.focus(), 40); });

    if (!server.accounts) { window.setTimeout(() => nameInput?.focus(), 80); return; }

    // ---------------- server account flow
    const msg = el.querySelector('#auth-msg') as HTMLElement;
    const showMsg = (text: string, kind: 'bad' | 'good' | 'warn' | '' = ''): void => { msg.textContent = text; msg.className = 'account-note ' + kind; };
    const setMode = (mode: 'signin' | 'create'): void => {
      el.querySelector('#pane-signin')?.classList.toggle('hidden', mode !== 'signin');
      el.querySelector('#pane-create')?.classList.toggle('hidden', mode !== 'create');
      el.querySelector('#tab-signin')?.classList.toggle('active', mode === 'signin');
      el.querySelector('#tab-create')?.classList.toggle('active', mode === 'create');
      showMsg('');
    };
    el.querySelector('#tab-signin')?.addEventListener('click', () => setMode('signin'));
    el.querySelector('#tab-create')?.addEventListener('click', () => setMode('create'));

    const enterWith = (token: string, save: any): void => {
      setSessionToken(token);
      finishLocal(() => cb.onServer?.(save));
    };
    const siUser = el.querySelector('#si-user') as HTMLInputElement, siPass = el.querySelector('#si-pass') as HTMLInputElement, siGo = el.querySelector('#si-go') as HTMLButtonElement;
    const doSignIn = async (): Promise<void> => {
      const username = siUser.value.trim(), password = siPass.value;
      if (!username || !password) { showMsg('Enter your username and password.', 'bad'); return; }
      siGo.disabled = true; showMsg('Signing in…');
      const r = await api('/api/auth/login', { body: { username, password }, token: null });
      siGo.disabled = false;
      if (r.ok && r.data.token) enterWith(r.data.token, r.data.save); else showMsg(r.data.error || 'Could not sign in.', 'bad');
    };
    siGo.addEventListener('click', () => { void doSignIn(); });
    siPass.addEventListener('keydown', (e) => { if (e.key === 'Enter') void doSignIn(); });
    el.querySelector('#forgot-toggle')?.addEventListener('click', () => el.querySelector('#forgot-box')?.classList.toggle('hidden'));
    el.querySelector('#fg-go')?.addEventListener('click', async () => {
      const identifier = (el.querySelector('#fg-id') as HTMLInputElement).value.trim();
      if (!identifier) { showMsg('Enter your username or email address.', 'bad'); return; }
      showMsg('Checking reset options…');
      const r = await api('/api/auth/forgot', { body: { identifier }, token: null });
      if (r.data.ok) showMsg(r.data.message || 'If an account matches, a reset link is on its way.', 'good');
      else showMsg(r.data.error || 'Password reset is not available right now.', 'bad');
    });
    const crUser = el.querySelector('#cr-user') as HTMLInputElement, crPass = el.querySelector('#cr-pass') as HTMLInputElement, crEmail = el.querySelector('#cr-email') as HTMLInputElement, crHero = el.querySelector('#cr-hero') as HTMLInputElement, crGo = el.querySelector('#cr-go') as HTMLButtonElement;
    const refreshCr = (): void => { crGo.disabled = !(crHero.value.trim().length >= 2 && crUser.value.trim().length >= 3 && crPass.value.length >= 8); };
    [crUser, crPass, crEmail, crHero].forEach((i) => i.addEventListener('input', refreshCr));
    refreshCr();
    const doCreate = async (): Promise<void> => {
      showMsg('Creating your hero…');
      crGo.disabled = true;
      const r = await api('/api/auth/register', { body: { username: crUser.value.trim(), password: crPass.value, email: crEmail.value.trim() || undefined, heroName: crHero.value.trim() }, token: null });
      if (r.ok && r.data.token) { enterWith(r.data.token, r.data.save); return; }
      crGo.disabled = false; refreshCr();
      showMsg(r.data.error || 'Could not create the account.', 'bad');
    };
    crGo.addEventListener('click', () => { if (!crGo.disabled) void doCreate(); });
    crHero.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !crGo.disabled) void doCreate(); });
    window.setTimeout(() => { (el.querySelector('#si-user') as HTMLInputElement | null)?.focus(); }, 80);
  }

  // ============================================================ LOADING
  showLoading(title: string, sub: string): void {
    this.hideLoading();
    this.showcase?.stop(); this.showcase = null;
    const el = document.createElement('div');
    el.className = 'loading-wrap';
    el.innerHTML = `<h2>${escapeHtml(title)}</h2><div class="game-sub" style="margin-bottom:4px">${escapeHtml(sub)}</div>
      <div class="loading-bar"><div id="load-fill" style="width:14%"></div></div>
      <div class="loading-tip" id="load-tip">${escapeHtml(TIPS[Math.floor(Math.random() * TIPS.length)])}</div>`;
    this.uiEl.appendChild(el);
    this.loadingEl = el;
    this.tipIndex = Math.floor(Math.random() * TIPS.length);
    window.clearInterval(this.tipTimer);
    this.tipTimer = window.setInterval(() => {
      const t = el.querySelector('#load-tip'); const f = el.querySelector('#load-fill') as HTMLElement | null;
      if (t) { this.tipIndex = (this.tipIndex + 1) % TIPS.length; t.textContent = TIPS[this.tipIndex]; }
      if (f) f.style.width = '70%';
    }, 2600);
  }
  setLoadingProgress(pct: number, sub?: string): void {
    if (!this.loadingEl) return;
    const f = this.loadingEl.querySelector('#load-fill') as HTMLElement | null; if (f) f.style.width = `${Math.max(5, Math.min(100, pct))}%`;
    if (sub) { const s = this.loadingEl.querySelector('.game-sub'); if (s) s.textContent = sub; }
  }
  hideLoading(): void {
    window.clearInterval(this.tipTimer);
    this.loadingEl?.remove(); this.loadingEl = null;
  }

  // ============================================================ ATTACH + HUD BUILD
  attach(game: Game): void {
    this.game = game;
    game.setUi(this);
    this.mountHud();
    this.refreshHudScale();
    this.refreshHudDim();
    this.showHud();
    window.addEventListener('keydown', this.onGlobalKey, true);
    window.addEventListener('resize', () => this.refreshHudScale());
    window.addEventListener('pointerdown', () => game.audio.resume(), { passive: true, once: false });
    if (game.input.isTouch || window.matchMedia?.('(pointer: coarse)').matches) document.body.classList.add('touch');
  }

  /** Sets the whole HUD scale from the screen size and the player's HUD size setting, and scales floating world labels with it. */
  refreshHudScale(): void {
    const g = this.game; if (!g || !this.elHud) return;
    const s = hudScaleFor(window.innerWidth, window.innerHeight, g.save.settings.hudScale);
    this.hudScale = s;
    this.elHud.style.setProperty('--hs', String(s));
    const mode = hudModeFor(window.innerWidth, window.innerHeight);
    for (const [k, v] of Object.entries(layoutCssVars(mode))) this.elHud.style.setProperty(k, v);
    this.elHud.dataset.layout = mode;
    setLabelScale(s);
  }

  /** Arms (or clears) the idle fade of the player bar, quest tracker, minimap and hotbar. */
  refreshHudDim(): void {
    const g = this.game; if (!g || !this.elHud) return;
    if (this.dimTimer) { clearTimeout(this.dimTimer); this.dimTimer = 0; }
    this.elHud.classList.remove('dim');
    if (g.save.settings.hudDim === false) return;
    this.dimTimer = window.setTimeout(() => { this.elHud.classList.add('dim'); this.dimTimer = 0; }, HUD_DIM_IDLE_MS);
  }
  /** Called on any touch of the HUD and when the hero takes a hit: the dimmed parts return at once. */
  wakeHud(): void {
    if (!this.elHud) return;
    this.elHud.classList.remove('dim');
    this.refreshHudDim();
  }

  private showHud(): void { this.hudEl.classList.add('visible'); }
  hideHud(): void { this.hudEl.classList.remove('visible'); }

  private mountHud(): void {
    if (this.hudMounted) return;
    this.hudMounted = true;
    this.hudEl.innerHTML = `
      <div class="hud visible" id="hud">
        <div class="vignette"></div>
        <div class="flash-overlay" id="flash"></div>
        <div class="player-frame">
          <div class="portrait" id="hud-portrait">A</div>
          <div class="pinfo">
            <div class="pname-row"><span class="pname" id="hud-name">Hero</span><span class="plevel" id="hud-level">Lv 1 Adventurer</span></div>
            <div class="bar hp"><i id="hud-hp-fill"></i><span id="hud-hp-text">0 / 0</span></div>
            <div class="bar mp"><i id="hud-mp-fill"></i><span id="hud-mp-text">0 / 0</span></div>
            <div class="bar xp"><i id="hud-xp-fill"></i></div>
            <div class="status-chips" id="hud-chips"></div>
          </div>
        </div>
        <div class="currency-row">
          <span class="coin-pill">🪙 <b id="hud-coins">0</b> <span class="muted">Omega</span></span>
          <span class="coin-pill">💎 <b id="hud-diamonds">0</b> <span class="muted">Crystal</span></span>
        </div>
        <div class="quest-tracker" id="quest-tracker">
          <div class="quest-head"><span class="quest-cap">Quests</span><span class="quest-tools"><button class="q-tool" data-ui="questExpand" id="quest-expand" title="Show all quests" aria-label="Show all quests">▾</button><button class="q-tool" data-ui="questClose" id="quest-close" title="Hide quest tracker" aria-label="Hide quest tracker">✕</button></span></div>
          <div id="hud-quests"></div>
          <button class="quest-more hidden" data-ui="questExpand" id="quest-more">Show all</button>
        </div>
        <button class="quest-open clickable hidden" data-ui="questOpen" id="quest-open" title="Show quests">📜 Quests</button>
        <div class="perf-chip" id="hud-perf"></div>
        <div class="boss-bar" id="hud-boss">
          <div class="boss-name" id="hud-boss-name"></div>
          <div class="bar"><i id="hud-boss-fill"></i><span id="hud-boss-text"></span></div>
        </div>
        <div class="banner" id="hud-banner"><h2 id="hud-banner-title"></h2><p id="hud-banner-sub"></p></div>
        <div class="minimap-wrap clickable">
          <div class="minimap-head"><span id="hud-maphead">Vardfjell</span><span id="hud-mapclock" class="muted">N</span></div>
          <canvas id="minimap" width="372" height="300"></canvas>
        </div>
        <div class="toasts" id="hud-toasts"></div>
        <div class="loot-feed" id="hud-loot"></div>
        <div class="interact-prompt" id="hud-prompt"><kbd>E</kbd><span class="ip-body"><span class="ip-verb" id="hud-prompt-verb"></span><span class="ip-name" id="hud-prompt-text"></span></span></div>
        <div class="chat-box clickable">
          <div class="chat-log" id="chat-log"></div>
          <form class="chat-form" id="chat-form" autocomplete="off">
            <input type="text" id="chat-input" maxlength="200" placeholder="Chat… (/z zone, /w Name text)" />
            <button type="submit">Send</button>
          </form>
        </div>
        <div class="orb hp-orb clickable" id="orb-hp" title="Health"><i id="orb-hp-fill"></i><b>HP</b></div>
        <div class="action-bar" id="hud-actions"></div>
        <div class="orb mp-orb clickable" id="orb-mp" title="Mana"><i id="orb-mp-fill"></i><b>MP</b></div>
        <div class="menu-tab clickable">
          <div class="menu-pop hidden" id="menu-pop">
            <button class="btn tiny" data-ui="panel" data-panel="character">🎒 Inventory <kbd>I</kbd></button>
            <button class="btn tiny" data-ui="panel" data-panel="character">🛡 Character <kbd>C</kbd></button>
            <button class="btn tiny" data-ui="panel" data-panel="skills">✨ Skills <kbd>K</kbd></button>
            <button class="btn tiny" data-ui="panel" data-panel="map">🗺 Map <kbd>M</kbd></button>
            <button class="btn tiny" data-ui="panel" data-panel="bank">🏦 Bank <kbd>B</kbd></button>
            <button class="btn tiny" data-ui="panel" data-panel="guild">🛡 Guild <kbd>G</kbd></button>
            <button class="btn tiny" data-ui="panel" data-panel="party">⚔ Party Finder</button>
            <button class="btn tiny" data-ui="panel" data-panel="premium">💎 Premium <kbd>P</kbd></button>
            <button class="btn tiny" data-ui="panel" data-panel="forge">🔨 Forge <kbd>F</kbd></button>
            <button class="btn tiny" data-ui="panel" data-panel="quests">📜 Quests <kbd>Q</kbd></button>
            <button class="btn tiny" data-ui="panel" data-panel="menu">⚙ Settings</button>
            <button class="btn tiny" data-ui="chatFocus">💬 Chat <kbd>T</kbd></button>
            <button class="btn tiny" data-ui="mount">🐎 Mount</button>
          </div>
          <button class="btn menu-tab-btn" data-ui="menuToggle" title="Open every menu">☰ MENU</button>
        </div>
        <div class="helper-panel clickable hidden" id="helper-panel">
          <div class="helper-head"><span>Helper</span><button class="helper-x" data-ui="helperClose" title="Close helper">✕</button></div>
          <div class="helper-body">
            <p><b>Moving:</b> WASD or arrow keys. On mobile use the stick at bottom left.</p>
            <p><b>Camera:</b> click and drag to orbit, scroll to zoom. On mobile drag one finger to orbit and pinch to zoom.</p>
            <p><b>Jobs:</b> speak to a Job Master at level 15, 60 and 150. XP waits at the gate until you change job.</p>
            <p><b>Upgrades:</b> a Forge Master tempers gear (+10) with stones and K-Scrolls, and accessories (+20) with stones and V-Scrolls. Failures never break or downgrade an item.</p>
            <p><b>Omega Coins &amp; Crystal Diamonds:</b> Omega Coins are the main money. 100,000,000 Omega Coins buy 1 Crystal Diamond at a Bank.</p>
            <p><b>Dungeons:</b> enter a portal with a Dungeon Key. Bosses drop set gear. Keys are sold by the stone and scroll merchant.</p>
            <p><b>Duels:</b> right-click or long-press another player in the open world to challenge. No duels in citadels, dungeons or during a siege.</p>
            <p><b>Party Finder:</b> open ☰ MENU → Party Finder, pick a dungeon and a role, then queue. The server matches 3 players. If the party is not full after 60 seconds, AI mercenaries fill the missing roles. Right-click or long-press a player to invite them to your group first.</p>
            <p><b>Events:</b> visit the Holiday Handler in any citadel for the active event, contest, leaderboard and prizes.</p>
          </div>
        </div>
        <button class="btn tiny helper-open clickable" data-ui="helperOpen" id="helper-open" title="Show Helper">? Helper</button>
        <div class="party-hud clickable" id="party-hud"></div>
        <div class="party-prompt clickable" id="party-prompt"></div>
        <div class="duel-hud clickable" id="duel-hud"></div>
        <div class="duel-prompt clickable" id="duel-prompt"></div>
        <div class="ctx-menu clickable" id="ctx-menu"></div>
        <div class="trade-modal hidden clickable" id="trade-modal"></div>
        <div class="reward-modal hidden clickable" id="reward-modal"></div>
        <div class="touch-layer">
          <div class="joystick clickable" id="joy"><div class="joystick-knob" id="joy-knob"></div></div>
          <div class="touch-actions clickable">
            <button class="btn" id="touch-attack">⚔</button>
            <button class="btn" id="touch-dodge">ROLL</button>
            <button class="btn" id="touch-interact">E</button>
            <button class="btn" id="touch-potion">🧪</button>
          </div>
        </div>
      </div>`;
    const q = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
    this.elFlash = q('flash'); this.elPortrait = q('hud-portrait'); this.elPName = q('hud-name'); this.elPLevel = q('hud-level');
    this.elHp = q('hud-hp-text'); this.elHpFill = q('hud-hp-fill'); this.elMp = q('hud-mp-text'); this.elMpFill = q('hud-mp-fill'); this.elXp = q('hud-xp-text') ?? null as any; this.elXpFill = q('hud-xp-fill');
    this.elChips = q('hud-chips'); this.elCoins = q('hud-coins'); this.elDiamonds = q('hud-diamonds');
    this.elMapHead = q('hud-maphead'); this.elMinimap = q('minimap') as any; this.elMinimapCtx = this.elMinimap.getContext('2d')!;
    this.elMinimapCtx.scale(2, 2);
    this.elHud = q('hud'); this.elQuestTracker = q('quest-tracker'); this.elQuestMore = q('quest-more') as HTMLButtonElement; this.elQuestExpand = q('quest-expand') as HTMLButtonElement; this.elQuestOpen = q('quest-open') as HTMLButtonElement;
    this.elQuestList = q('hud-quests'); this.elBossBar = q('hud-boss'); this.elBossName = q('hud-boss-name'); this.elBossHp = q('hud-boss-text'); this.elBossFill = q('hud-boss-fill');
    this.elBanner = q('hud-banner'); this.elBannerTitle = q('hud-banner-title'); this.elBannerSub = q('hud-banner-sub');
    this.elToasts = q('hud-toasts'); this.elLoot = q('hud-loot'); this.elActionBar = q('hud-actions');
    this.elPrompt = q('hud-prompt'); this.elPromptText = q('hud-prompt-text'); this.elPromptVerb = q('hud-prompt-verb');
    this.elChatLog = q('chat-log'); this.elChatForm = q('chat-form') as any; this.elChatInput = q('chat-input') as any;
    this.elPerf = q('hud-perf');
    this.elMenuPop = q('menu-pop'); this.elHelper = q('helper-panel'); this.elHelperOpen = q('helper-open');
    this.elDuelHud = q('duel-hud'); this.elDuelPrompt = q('duel-prompt'); this.elCtx = q('ctx-menu'); this.elTrade = q('trade-modal');
    this.elPartyHud = q('party-hud'); this.elPartyPrompt = q('party-prompt');
    this.elPartyHud.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-party]') as HTMLElement | null; if (!b) return;
      const g = this.game; if (!g) return;
      if (b.dataset.party === 'cancel') g.onNetworkSend?.({ t: 'party:cancel' });
      else if (b.dataset.party === 'leave') { if (g.party) g.exitDungeon(); else g.onNetworkSend?.({ t: 'party:leave' }); this.partyHudUpdate(); }
    });
    this.elPartyPrompt.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-pinvite]') as HTMLElement | null; if (!b) return;
      const p = this.pendingPartyInvite; if (!p) { this.elPartyPrompt.classList.remove('show'); return; }
      const g = this.game; const accept = b.dataset.pinvite === 'accept';
      g?.onNetworkSend?.({ t: accept ? 'party:accept' : 'party:decline', from: p.from });
      if (accept) this.toast(`You joined ${p.fromName}'s party group. Open ☰ MENU → Party Finder to queue.`, 'good');
      this.pendingPartyInvite = null; this.elPartyPrompt.classList.remove('show');
    });

    // UI button routing.
    this.hudEl.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest('[data-ui]') as HTMLElement | null;
      if (!t) return;
      const act = t.dataset.ui;
      if (act === 'panel' && t.dataset.panel) { this.elMenuPop.classList.add('hidden'); this.openPanel(t.dataset.panel); }
      else if (act === 'mount') { this.elMenuPop.classList.add('hidden'); this.game.toggleMountFromUi(); }
      else if (act === 'menuToggle') { this.elMenuPop.classList.toggle('hidden'); }
      else if (act === 'chatFocus') { this.elMenuPop.classList.add('hidden'); this.elChatInput.focus(); }
      else if (act === 'questClose') { this.elQuestTracker.classList.add('hidden'); this.elQuestOpen.classList.remove('hidden'); try { localStorage.setItem('ha_quest_hidden', '1'); } catch { /* ignore */ } }
      else if (act === 'questOpen') { this.elQuestTracker.classList.remove('hidden'); this.elQuestOpen.classList.add('hidden'); try { localStorage.removeItem('ha_quest_hidden'); } catch { /* ignore */ } }
      else if (act === 'questExpand') { this.questExpanded = !this.questExpanded; try { if (this.questExpanded) localStorage.setItem('ha_quest_expanded', '1'); else localStorage.removeItem('ha_quest_expanded'); } catch { /* ignore */ } this.refreshQuests(); }
      else if (act === 'helperClose') { this.elHelper.classList.add('hidden'); this.elHelperOpen.classList.remove('hidden'); try { localStorage.setItem('ha_helper_hidden', '1'); } catch { /* ignore */ } }
      else if (act === 'helperOpen') { this.elHelper.classList.remove('hidden'); this.elHelperOpen.classList.add('hidden'); try { localStorage.setItem('ha_helper_hidden', '0'); } catch { /* ignore */ } }
    });
    // Any touch on the HUD wakes the dimmed parts; a tap on the player bar shows the HP / MP numbers for a moment.
    this.hudEl.addEventListener('pointerdown', (e) => {
      this.wakeHud();
      const t = e.target as HTMLElement;
      if (t.closest('.player-frame')) {
        const pf = t.closest('.player-frame') as HTMLElement; pf.classList.add('show-num');
        window.setTimeout(() => pf.classList.remove('show-num'), 2600);
      }
    }, { passive: true });
    try {
      // The helper panel starts closed so the world stays visible; a small "? Helper" chip opens it.
      if (localStorage.getItem('ha_helper_hidden') !== '0') { this.elHelper.classList.add('hidden'); this.elHelperOpen.classList.remove('hidden'); }
      if (localStorage.getItem('ha_quest_hidden') === '1') { this.elQuestTracker.classList.add('hidden'); this.elQuestOpen.classList.remove('hidden'); }
      this.questExpanded = localStorage.getItem('ha_quest_expanded') === '1';
      this.elQuestTracker.classList.toggle('expanded', this.questExpanded);
    } catch { /* ignore */ }

    // Player context menu (right-click on PC, long-press on touch).
    const cv = document.getElementById('game-canvas');
    cv?.addEventListener('contextmenu', (e) => { e.preventDefault(); this.openPlayerMenu(e.clientX, e.clientY); });
    this.elCtx.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-ctx]') as HTMLElement | null; if (!b || !this.ctxTarget) return;
      const tgt = this.ctxTarget; this.hideCtx();
      if (b.dataset.ctx === 'duel') this.game.requestDuel(tgt.token, tgt.name);
      else if (b.dataset.ctx === 'trade') this.startTrade(tgt.token, tgt.name);
      else if (b.dataset.ctx === 'party') this.game.inviteToParty(tgt.token, tgt.name);
    });
    document.addEventListener('pointerdown', (e) => { if (!this.elCtx.contains(e.target as Node)) this.elCtx.classList.add('hidden'); });
    this.elDuelPrompt.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-duel]') as HTMLElement | null; if (!b) return;
      const p = this.game.pendingDuel; if (!p) { this.elDuelPrompt.classList.remove('show'); return; }
      if (b.dataset.duel === 'accept') this.game.acceptDuel(p.from); else this.game.declineDuel(p.from);
      this.elDuelPrompt.classList.remove('show');
    });
    this.elDuelHud.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-duel]') as HTMLElement | null; if (!b) return;
      if (b.dataset.duel === 'surrender') this.game.surrenderDuel();
      else if (b.dataset.duel === 'closeDuel') { this.game.duel = null; this.duelHudUpdate(); }
    });
    this.elTrade.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-trade]') as HTMLElement | null; if (!b) return;
      this.onTradeClick(b.dataset.trade!, b.dataset);
    });
    this.elTrade.addEventListener('input', (e) => {
      const t = e.target as HTMLInputElement; if (this.trade && t.dataset.tradeInput === 'coins') this.trade.coins = t.value;
    });
    this.elPrompt.addEventListener('click', () => { this.game?.interact(); });

    // Chat form.
    this.elChatForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const raw = this.elChatInput.value.trim(); this.elChatInput.value = '';
      if (!raw) return;
      this.elChatInput.blur();
      this.sendChat(raw);
    });
    this.elChatInput.addEventListener('focus', () => { this.game?.input.releasePointer(); this.game?.input.clearKeys(); });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Enter' && this.activePanel === null && document.activeElement !== this.elChatInput && this.game?.started) {
        e.preventDefault(); this.elChatInput.focus();
      }
    });

    // Touch joystick.
    const joy = q('joy'); const knob = q('joy-knob');
    let joyId: number | null = null;
    const joyMove = (e: PointerEvent): void => {
      const r = joy.getBoundingClientRect(); const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      let dx = (e.clientX - cx) / (r.width / 2), dy = (e.clientY - cy) / (r.height / 2);
      const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
      knob.style.transform = `translate(${dx * 36}px, ${dy * 36}px)`;
      this.game?.input.setTouchMove(dx, -dy);
    };
    joy.addEventListener('pointerdown', (e) => { joyId = e.pointerId; try { joy.setPointerCapture(joyId); } catch { /* ignore */ } joyMove(e); e.preventDefault(); });
    joy.addEventListener('pointermove', (e) => { if (joyId === e.pointerId) joyMove(e); });
    const joyEnd = (e: PointerEvent): void => { if (joyId === e.pointerId) { joyId = null; knob.style.transform = ''; this.game?.input.setTouchMove(0, 0); } };
    joy.addEventListener('pointerup', joyEnd); joy.addEventListener('pointercancel', joyEnd);
    const atk = q('touch-attack');
    atk.addEventListener('pointerdown', (e) => { e.preventDefault(); this.game?.input.triggerAttack(); });
    atk.addEventListener('pointerup', () => this.game?.input.releaseAttack());
    atk.addEventListener('pointercancel', () => this.game?.input.releaseAttack());
    atk.addEventListener('pointerleave', () => this.game?.input.releaseAttack());
    q('touch-interact').addEventListener('click', () => this.game?.interact());
    q('touch-potion').addEventListener('click', () => this.quickPotion());
    q('touch-dodge').addEventListener('pointerdown', (e) => { e.preventDefault(); this.game?.dodge(); });
    // White orbs: click / tap the health orb to drink a potion; the mana orb shows the current resource.
    q('orb-hp').addEventListener('click', () => this.quickPotion());
    // Reward panel close.
    const rm = q('reward-modal');
    rm.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('[data-reward-close]')) rm.classList.add('hidden'); });
  }

  /** Boss reward panel shown after a boss kill. */
  bossReward(title: string, sub: string, lines: string[]): void {
    const id = 'reward-modal'; const el = document.getElementById(id); if (!el) return;
    el.innerHTML = `<div class="reward-card"><div class="reward-glow"></div><div class="reward-kicker">Boss Defeated</div><h3>${escapeHtml(title)}</h3><div class="small muted">${escapeHtml(sub)}</div><ul class="reward-list">${lines.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul><button class="btn primary" data-reward-close>Claim</button></div>`;
    el.classList.remove('hidden');
    window.setTimeout(() => { if (el.dataset.closed !== '1') { /* stays until dismissed */ } }, 100);
  }

  private quickPotion(): void {
    const g = this.game; const p = g.save.inventory.find((i) => i.baseId === 'potion_health');
    if (p) { const r = g.useItem(p.uid); if (r.ok) this.toast(r.message, 'good'); }
    else this.toast('No health potions in your bag.', 'warn');
  }

  // ============================================================ GAME UI CALLBACKS
  toast(msg: string, kind = 'info'): void {
    if (!this.elToasts) return;
    while (this.elToasts.children.length >= 5) this.elToasts.firstElementChild?.remove();
    const d = document.createElement('div'); d.className = `toast ${kind}`; d.textContent = msg;
    this.elToasts.appendChild(d);
    window.setTimeout(() => { d.classList.add('out'); window.setTimeout(() => d.remove(), 400); }, 3800);
  }
  log(msg: string, channel = 'sys'): void {
    if (!this.elChatLog) return;
    this.appendChatLine(channel, msg);
  }
  addChat(from: string, text: string, channel: string): void {
    const cls = channel === 'world' ? 'ch-world' : channel === 'zone' ? 'ch-zone' : channel === 'whisper' ? 'ch-whisper' : 'ch-sys';
    this.appendChatLine(cls, `<b>${escapeHtml(from)}:</b> ${escapeHtml(text)}`, true);
  }
  private appendChatLine(cls: string, content: string, isHtml = false): void {
    const d = document.createElement('div'); d.className = `line ${cls.startsWith('ch-') ? cls : 'ch-' + cls}`;
    if (isHtml) d.innerHTML = content; else d.textContent = content;
    this.elChatLog.appendChild(d);
    while (this.elChatLog.children.length > 70) this.elChatLog.firstElementChild?.remove();
    this.elChatLog.scrollTop = this.elChatLog.scrollHeight;
  }
  private sendChat(raw: string): void {
    const g = this.game; if (!g) return;
    if (raw.startsWith('/')) {
      const m = /^\/(give|giveequip|givepremium|givestone|givecoins|setlevel|teleport|spawn|heal|invisible|kick|mute|announce|help)(\s|$)/.exec(raw);
      if (m) {
        if (String((g.save as any).role ?? '') !== 'gm') { this.addChat('System', 'GM commands need a GM account.', 'sys'); return; }
        void this.gmCommand(raw); return;
      }
    }
    if (raw.startsWith('/z ')) {
      const text = raw.slice(3).trim(); if (!text) return;
      if (this.onChatSend) this.onChatSend('zone', text); else this.addChat(g.save.name, text, 'zone');
    } else if (raw.startsWith('/w ')) {
      const rest = raw.slice(3).trim(); const sp = rest.indexOf(' ');
      if (sp < 1) { this.toast('Whisper format: /w Name message', 'warn'); return; }
      const to = rest.slice(0, sp), text = rest.slice(sp + 1).trim(); if (!text) return;
      if (this.onChatSend) this.onChatSend('whisper', text, to); else this.toast('Chat server is offline.', 'warn');
    } else {
      if (this.onChatSend) { this.onChatSend('world', raw); this.addChat(g.save.name, raw, 'world'); }
      else { this.addChat(g.save.name, raw, 'world'); }
    }
  }
  // ============================================================ GM COMMANDS
  private async gmCommand(raw: string): Promise<void> {
    const g = this.game;
    const r = await api('/api/gm/command', { method: 'POST', body: { command: raw } });
    const d: any = r.data ?? {};
    const msg = String(d.message ?? d.error ?? (r.ok ? 'Done.' : 'GM command failed.'));
    for (const line of msg.split('\n')) this.addChat('GM', line, 'sys');
    if (!r.ok) return;
    if (d.save) g.applyServerAssets(d.save);
    if (d.teleport) { g.teleport(d.teleport.x, d.teleport.z, d.teleport.continent); g.save.pos.x = d.teleport.x; g.save.pos.y = d.teleport.y; g.save.pos.z = d.teleport.z; }
    if (d.spawnId) g.gmSpawn(d.spawnId);
    const cmd = raw.slice(1).split(/\s+/)[0].toLowerCase();
    if (cmd === 'heal') { g.hp = g.stats.maxHp; g.mp = g.stats.maxMp; }
    if (cmd === 'invisible') g.gmInvisible = !g.gmInvisible;
  }

  // ============================================================ PARTY FINDER HUD + INVITE PROMPT
  showPartyInvite(from: string, fromName: string): void {
    if (!this.elPartyPrompt) return;
    this.pendingPartyInvite = { from, fromName };
    this.elPartyPrompt.innerHTML = `<span>👥 <b>${escapeHtml(fromName)}</b> invites you to a dungeon party.</span><button class="btn tiny primary" data-pinvite="accept">Accept</button><button class="btn tiny secondary" data-pinvite="decline">Decline</button>`;
    this.elPartyPrompt.classList.add('show');
    window.setTimeout(() => { if (this.pendingPartyInvite?.from === from) { this.pendingPartyInvite = null; this.elPartyPrompt.classList.remove('show'); } }, 30000);
  }
  partyHudUpdate(): void {
    const g = this.game; if (!g || !this.elPartyHud) return;
    const el = this.elPartyHud; const icon: Record<string, string> = { tank: '🛡', healer: '✚', dps: '⚔' };
    if (g.partyQueue) {
      const q = g.partyQueue; const left = Math.max(0, Math.ceil((q.fillAt - Date.now()) / 1000));
      el.innerHTML = `<div class="ph-head">⚔ ${escapeHtml(q.dungeonName)} <span class="muted small">Lv ${q.level}</span></div><div class="ph-line">Finding players${q.groupSize > 1 ? ` · group of ${q.groupSize}` : ''}… <b>AI allies in ${left}s</b></div><div class="ph-actions"><button class="btn tiny danger" data-party="cancel">Cancel</button></div>`;
      el.classList.add('show');
    } else if (g.party) {
      const p = g.party;
      const rows = p.members.map((m) => `<div class="ph-row${m.ai ? ' ai' : ''}${m.token === g.localToken ? ' me' : ''}"><span class="ph-role" title="${m.role}">${icon[m.role] ?? '⚔'}</span><span class="ph-name">${escapeHtml(m.name)}${m.token === g.localToken ? ' (you)' : ''}</span><span class="ph-tag">Lv ${m.level}${m.ai ? ' · AI' : ''}</span></div>`).join('');
      el.innerHTML = `<div class="ph-head">⚔ Party · ${escapeHtml(p.dungeonName)}</div>${rows}<div class="ph-actions"><button class="btn tiny danger" data-party="leave">Leave run</button></div>`;
      el.classList.add('show');
    } else { el.innerHTML = ''; el.classList.remove('show'); }
  }

  // ============================================================ DUELS / PLAYER MENU
  showDuelPrompt(from: string, name: string): void {
    if (!this.elDuelPrompt) return;
    this.elDuelPrompt.innerHTML = `<span>⚔ <b>${escapeHtml(name)}</b> challenges you to a duel.</span><button class="btn tiny primary" data-duel="accept">Accept</button><button class="btn tiny secondary" data-duel="decline">Decline</button>`;
    this.elDuelPrompt.classList.add('show');
    window.setTimeout(() => { if (this.game?.pendingDuel?.from === from) { this.game.pendingDuel = null; this.elDuelPrompt.classList.remove('show'); } }, 30000);
  }
  duelHudUpdate(): void {
    const g = this.game; if (!this.elDuelHud || !g) return;
    const d = g.duel;
    if (!d) { this.elDuelHud.classList.remove('show'); this.elDuelHud.innerHTML = ''; return; }
    const pct = Math.max(0, Math.min(100, (d.foeHp / d.foeMaxHp) * 100));
    this.elDuelHud.innerHTML = `<span class="duel-title">⚔ Duel vs <b>${escapeHtml(d.foeName)}</b></span><div class="duel-bar"><i style="width:${pct}%"></i></div><span class="small muted">${Math.ceil(d.foeHp)} / ${d.foeMaxHp}</span><button class="btn tiny danger" data-duel="surrender">Surrender</button>`;
    this.elDuelHud.classList.add('show');
  }
  private openPlayerMenu(x: number, y: number): void {
    const g = this.game; if (!g || !g.started) return;
    const tgt = g.remoteAtScreen(x, y);
    if (!tgt) { this.hideCtx(); return; }
    this.ctxTarget = { token: tgt.token, name: tgt.name };
    this.elCtx.innerHTML = `<div class="ctx-name">${escapeHtml(tgt.name)}</div><button class="ctx-item" data-ctx="duel">⚔ Challenge to a duel</button><button class="ctx-item" data-ctx="trade">⇄ Trade</button><button class="ctx-item" data-ctx="party">👥 Invite to party (dungeon)</button>`;
    // The HUD is scaled by --hs, so convert screen px into HUD px for the menu placed inside it.
    const hs = this.hudScale || 1;
    this.elCtx.style.left = `${Math.max(8, Math.min(window.innerWidth / hs - 184, x / hs))}px`;
    this.elCtx.style.top = `${Math.max(8, Math.min(window.innerHeight / hs - 110, y / hs))}px`;
    this.elCtx.classList.remove('hidden');
  }
  private hideCtx(): void { this.ctxTarget = null; this.elCtx.classList.add('hidden'); }

  // ============================================================ TRADING (server settles; this is the window)
  private startTrade(token: string, name: string): void {
    const g = this.game;
    if (!g.networkConnected) { this.toast('Trading needs the game server (online).', 'warn'); return; }
    this.trade = { peerToken: token, peerName: name, myOfferSent: false, theirOffer: null, myConfirmed: false, theirConfirmed: false, myItems: [], coins: '', incoming: false };
    g.onNetworkSend?.({ t: 'trade:request', to: token });
    this.renderTrade('Waiting for the other player to accept…');
  }
  handleTradeRequest(from: string, fromName: string): void {
    if (this.trade) { this.toast(`${fromName} wants to trade, but you are already trading.`, 'info'); return; }
    this.trade = { peerToken: from, peerName: fromName, myOfferSent: false, theirOffer: null, myConfirmed: false, theirConfirmed: false, myItems: [], coins: '', incoming: true };
    this.renderTrade(`<b>${escapeHtml(fromName)}</b> wants to trade with you.`);
  }
  handleTradeOffer(from: string, fromName: string, items: { baseId: string; count: number; plus: number; uid?: string }[], coins: string): void {
    if (!this.trade || this.trade.peerToken !== from) { this.trade = { peerToken: from, peerName: fromName, myOfferSent: false, theirOffer: null, myConfirmed: false, theirConfirmed: false, myItems: [], coins: '', incoming: false }; }
    this.trade.peerName = fromName; this.trade.theirOffer = { items, coins }; this.trade.theirConfirmed = false;
    this.renderTrade();
  }
  handleTradeConfirmed(from: string): void {
    if (!this.trade || this.trade.peerToken !== from) return;
    this.trade.theirConfirmed = true;
    if (!this.trade.myConfirmed) this.toast(`${this.trade.peerName} accepted your offer. Click Confirm Trade to finish.`, 'info');
    this.renderTrade();
  }
  handleTradeDone(withName: string, items: { baseId: string; count: number; plus: number }[], coins: string): void {
    this.toast(`Trade with ${withName} complete. Received ${formatCoins(BigInt(coins || '0'))} Omega Coins and ${items.length} item stack(s).`, 'good');
    this.trade = null; this.elTrade.classList.add('hidden'); this.elTrade.innerHTML = '';
  }
  handleTradeCancelled(): void {
    if (!this.trade) return;
    this.toast('Trade cancelled.', 'info');
    this.trade = null; this.elTrade.classList.add('hidden'); this.elTrade.innerHTML = '';
  }
  private closeTrade(notify: boolean): void {
    if (this.trade && notify) this.game?.onNetworkSend?.({ t: 'trade:cancel', to: this.trade.peerToken });
    this.trade = null; this.elTrade.classList.add('hidden'); this.elTrade.innerHTML = '';
  }
  private onTradeClick(a: string, d: Record<string, string | undefined>): void {
    const g = this.game; const tr = this.trade; if (!g || !tr) return;
    if (a === 'accept') {
      g.onNetworkSend?.({ t: 'trade:accept', to: tr.peerToken }); tr.incoming = false; this.renderTrade('Choose items and coins to offer.');
    } else if (a === 'decline' || a === 'cancel') { this.closeTrade(!tr.incoming); }
    else if (a === 'addItem') {
      const uid = d.uid ?? ''; if (!tr.myItems.includes(uid) && tr.myItems.length < 12) tr.myItems.push(uid); this.renderTrade();
    } else if (a === 'removeItem') {
      tr.myItems = tr.myItems.filter((u) => u !== d.uid); this.renderTrade();
    } else if (a === 'sendOffer') {
      const items: { baseId: string; count: number; plus: number; uid: string }[] = [];
      for (const uid of tr.myItems) { const inst = g.save.inventory.find((i) => i.uid === uid); if (inst) items.push({ baseId: inst.baseId, count: inst.count, plus: inst.plus, uid: inst.uid }); }
      let coins = '0'; try { const c = BigInt((tr.coins || '0').replace(/[^0-9]/g, '') || '0'); coins = (c < 0n ? 0n : c).toString(); } catch { coins = '0'; }
      g.onNetworkSend?.({ t: 'trade:offer', to: tr.peerToken, items, coins });
      tr.myOfferSent = true; tr.myConfirmed = false; this.renderTrade('Offer sent. Wait for the other player.');
    } else if (a === 'confirm') {
      g.onNetworkSend?.({ t: 'trade:confirm', to: tr.peerToken });
      tr.myConfirmed = true; this.renderTrade('Confirmed. Waiting for the other player…');
    }
  }
  private renderTrade(note?: string): void {
    const g = this.game; const tr = this.trade; if (!g || !tr) { this.elTrade.classList.add('hidden'); return; }
    const nm = (baseId: string, plus: number): string => { const b = g.content.items.get(baseId); return `${b ? escapeHtml(b.name) : baseId}${plus > 0 ? ` +${plus}` : ''}`; };
    if (tr.incoming) {
      this.elTrade.innerHTML = `<div class="panel narrow"><div class="panel-head"><div><h2>Trade Request</h2><div class="sub">${escapeHtml(tr.peerName)}</div></div></div><div class="panel-body"><p class="small">${note ?? ''}</p><div class="action-row"><button class="btn primary" data-trade="accept">Accept Trade</button><button class="btn secondary" data-trade="decline">Decline</button></div></div></div>`;
      this.elTrade.classList.remove('hidden'); return;
    }
    const bag = g.save.inventory.filter((i) => !tr.myItems.includes(i.uid)).map((i) => `<button class="town-row trade-row" data-trade="addItem" data-uid="${escapeHtml(i.uid)}"><span>${nm(i.baseId, i.plus)}${i.count > 1 ? ` ×${i.count}` : ''}</span><span class="muted">+ Add</span></button>`).join('') || '<div class="small muted">No more items in your bag.</div>';
    const mine = tr.myItems.map((uid) => { const i = g.save.inventory.find((x) => x.uid === uid); return i ? `<div class="town-row"><span>${nm(i.baseId, i.plus)}${i.count > 1 ? ` ×${i.count}` : ''}</span><button class="btn tiny secondary" data-trade="removeItem" data-uid="${escapeHtml(uid)}">Remove</button></div>` : ''; }).join('') || '<div class="small muted">Nothing offered yet.</div>';
    const theirs = tr.theirOffer ? (tr.theirOffer.items.map((i) => `<div class="town-row"><span>${nm(i.baseId, i.plus)}${i.count > 1 ? ` ×${i.count}` : ''}</span></div>`).join('') + `<div class="kv"><span class="muted">Omega Coins</span><b>${formatCoins(BigInt(tr.theirOffer.coins || '0'))}</b></div>`) : '<div class="small muted">Waiting for their offer…</div>';
    const canConfirm = tr.myOfferSent && !!tr.theirOffer && !tr.myConfirmed;
    const body = `<div class="cols"><div><div class="card"><h3>Your Offer</h3>${mine}<div class="action-row" style="margin-top:6px"><label class="small muted">Omega Coins</label><input type="text" inputmode="numeric" data-trade-input="coins" value="${escapeHtml(tr.myOfferSent ? (tr.theirOffer ? tr.coins : tr.coins) : tr.coins)}" ${tr.myOfferSent ? 'disabled' : ''} style="width:150px" /></div>
      ${tr.myOfferSent ? '' : `<div class="action-row" style="margin-top:6px"><button class="btn small primary" data-trade="sendOffer">Send Offer</button></div>`}
      <div class="small muted" style="margin-top:6px">${tr.myConfirmed ? '✔ You confirmed this trade.' : tr.myOfferSent ? 'Offer sent.' : 'Add items from your bag, then send your offer.'}</div></div>
      <div class="card"><h3>Add from Bag</h3><div class="town-list" style="max-height:170px">${bag}</div></div></div>
      <div><div class="card"><h3>${escapeHtml(tr.peerName)}'s Offer</h3>${theirs}<div class="small muted" style="margin-top:6px">${tr.theirConfirmed ? '✔ They confirmed.' : tr.theirOffer ? 'They have not confirmed yet.' : ''}</div></div>
      <div class="card"><h3>Finish</h3><div class="small muted" style="line-height:1.5;margin-bottom:8px">${escapeHtml(note ?? 'Both players must send an offer and confirm. The server moves the items and coins.')}</div>
      <div class="action-row"><button class="btn primary" data-trade="confirm" ${canConfirm ? '' : 'disabled'}>Confirm Trade</button><button class="btn secondary" data-trade="cancel">Cancel</button></div></div></div></div>`;
    this.elTrade.innerHTML = `<div class="panel wide"><div class="panel-head"><div><h2>Trade</h2><div class="sub">With ${escapeHtml(tr.peerName)} · server-settled</div></div><button class="close-x" data-trade="cancel" title="Cancel trade">✕</button></div><div class="panel-body">${body}</div></div>`;
    this.elTrade.classList.remove('hidden');
  }

  flash(color: number, strength: number): void {
    if (!this.elFlash) return;
    const hex = '#' + color.toString(16).padStart(6, '0');
    this.elFlash.style.transition = 'none';
    this.elFlash.style.background = `radial-gradient(ellipse at center, transparent 35%, ${hex} 130%)`;
    this.elFlash.style.opacity = String(Math.max(0.05, Math.min(0.85, strength)));
    window.clearTimeout(this.flashTimer);
    this.flashTimer = window.setTimeout(() => { this.elFlash.style.transition = 'opacity 0.45s'; this.elFlash.style.opacity = '0'; }, 60);
  }
  banner(title: string, sub: string): void {
    if (!this.elBanner) return;
    this.elBannerTitle.textContent = title; this.elBannerSub.textContent = sub;
    this.elBanner.classList.add('show');
    window.clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => this.elBanner.classList.remove('show'), 3200);
  }
  prompt(text: string | null): void {
    if (!this.elPrompt) return;
    if (text) {
      // Slim two-line box: short verb on top, the target name below (clipped with an ellipsis by CSS when it is long).
      const p = promptText(text);
      this.elPromptVerb.textContent = p.verb;
      this.elPromptVerb.style.display = p.verb ? '' : 'none';
      this.elPromptText.textContent = p.name;
      this.elPromptText.title = p.name;
      this.elPrompt.classList.add('show');
    } else this.elPrompt.classList.remove('show');
  }
  lootToast(msg: string, rarity: string): void {
    if (!this.elLoot) return;
    while (this.elLoot.children.length >= 6) this.elLoot.firstElementChild?.remove();
    const d = document.createElement('div'); d.className = `loot-item rarity-${rarity}`; d.textContent = `+ ${msg}`;
    this.elLoot.appendChild(d);
    window.setTimeout(() => { d.style.opacity = '0'; d.style.transition = 'opacity .5s'; window.setTimeout(() => d.remove(), 550); }, 3200);
  }
  arenaResult(result: 'win' | 'lose', text: string): void {
    if (result === 'win') { this.banner('Victory', text); this.audioFx('success'); }
    else { this.banner('Defeat', text); }
    this.toast(text, result === 'win' ? 'good' : 'warn');
  }
  audioFx(name: string): void { this.game?.audio.play(name); }
  panelDirty(): void { if (this.activePanel) this.panels?.render(); }
  hudDirty(): void { /* HUD refreshes at 10 Hz */ }
  openService(npcType: string, npcName: string, townId: string): void {
    const g = this.game;
    if (npcType === 'healer') {
      g.hp = g.stats.maxHp; g.mp = g.stats.maxMp; g.shieldAbsorb = 0; g.saveSoon(); g.audio.play('heal'); g.closeService();
      this.flash(0x9cffb0, 0.22); this.toast(`${npcName} restores you to full health and mana.`, 'good');
      return;
    }
    const map: Record<string, string> = { job: 'job', forge: 'forge', bank: 'bank', shop: 'shop', equipment: 'shop', stones: 'stones', mailbox: 'mailbox', quest: 'quests', daily: 'quests', guild: 'guild', arena: 'arena', holiday: 'holiday' };
    const kind = map[npcType]; if (!kind) return;
    this.openPanel(kind, npcType === 'daily' ? { npcName, townId, tab: 'daily' } : { npcName, townId });
  }
  openDungeonPortal(def: DungeonDef): void { this.openPanel('dungeon', { def }); }
  closeTopPanel(): void { this.closePanel(); }

  // ============================================================ PANELS
  private onGlobalKey = (e: KeyboardEvent): void => {
    if (!this.game?.started) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
    if (e.code === 'Escape') { e.preventDefault(); if (!this.elMenuPop.classList.contains('hidden')) { this.elMenuPop.classList.add('hidden'); return; } if (this.trade) { this.closeTrade(true); return; } if (this.activePanel) { this.closePanel(); return; } return; }
    if (e.code === 'KeyT') { e.preventDefault(); this.elChatInput.focus(); return; }
    const map: Record<string, string> = { KeyI: 'character', KeyC: 'character', KeyK: 'skills', KeyQ: 'quests', KeyM: 'map', KeyB: 'bank', KeyG: 'guild', KeyP: 'premium', KeyF: 'forge' };
    const kind = map[e.code];
    if (!kind) return;
    e.preventDefault();
    if (this.activePanel === kind) { this.closePanel(); return; }
    this.openPanel(kind);
  };

  async openPanel(kind: string, data?: any): Promise<void> {
    const g = this.game; if (!g || !g.started) return;
    if (this.activePanel) await this.closePanel(true);
    g.input.releasePointer(); g.input.clearKeys();
    const wasPaused = g.paused;
    g.paused = true; g.input.enabled = false;
    this.activePanel = kind;
    if (!this.panels) {
      if (!this.panelsLoading) this.panelsLoading = import('./panels').then((m) => { this.panels = new m.Panels(this, g); }).catch((err) => { this.toast('Could not load menu: ' + String(err), 'bad'); });
      await this.panelsLoading;
    }
    if (this.activePanel !== kind) { if (!wasPaused) { g.paused = false; g.input.enabled = true; } return; }
    this.panels?.open(kind, data);
  }
  async closePanel(silentSwitch = false): Promise<void> {
    const g = this.game;
    this.panels?.hide();
    this.activePanel = null;
    if (!silentSwitch) g?.closeService();
    if (g) { g.paused = false; g.input.enabled = true; g.input.clearKeys(); }
  }

  // ============================================================ HUD UPDATE LOOP
  update(dt: number): void {
    const g = this.game; if (!g || !g.started || !this.hudMounted || !g.save || !g.stats) return;
    // Action bar cooldown overlays at ~20 Hz (cheap text updates).
    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.08;
      this.refreshActionBar();
      this.refreshVitals();
    }
    this.perfTimer -= dt;
    if (this.perfTimer <= 0) {
      this.perfTimer = 0.25;
      this.refreshBossBar();
      this.refreshPerf();
    }
    const lp = g.input.consumeLongPress(); if (lp) this.openPlayerMenu(lp.x, lp.y);
    this.questTimer -= dt;
    if (this.questTimer <= 0) { this.questTimer = 0.4; this.refreshQuests(); if (g.duel) this.duelHudUpdate(); }
    this.mapTimer -= dt;
    if (this.mapTimer <= 0) { this.mapTimer = 0.12; this.drawMinimap(); }
    this.partyTimers -= dt;
    if (this.partyTimers <= 0) { this.partyTimers = 0.5; this.partyHudUpdate(); }
    // Expire the action-amp chip automatically.
    if (this.slowTimer <= 0) { this.slowTimer = 1; if (g.save.itemAmpUntil && Date.now() > g.save.itemAmpUntil) g.save.itemAmpUntil = 0; }
  }

  private refreshVitals(): void {
    const g = this.game; const j = g.currentJobName;
    if (this.last.name !== g.save.name) { this.last.name = g.save.name; this.elPName.textContent = g.save.name; this.elPortrait.textContent = (g.save.name[0] ?? 'A').toUpperCase(); }
    const lvlTxt = `Lv ${g.level}${g.save.rebirths > 0 ? ` ↻${g.save.rebirths}` : ''} ${j}`;
    if (this.last.job !== lvlTxt) { this.last.job = lvlTxt; this.elPLevel.textContent = lvlTxt; }
    const hpW = Math.max(0, Math.min(100, (g.hp / g.stats.maxHp) * 100));
    if (Math.abs(hpW - this.last.hpW) > 0.2) { this.last.hpW = hpW; this.elHpFill.style.width = `${hpW}%`; }
    const hpT = `${Math.ceil(g.hp)} / ${g.stats.maxHp}`; if (hpT !== this.last.hpT) { this.last.hpT = hpT; this.elHp.textContent = hpT; }
    const mpW = Math.max(0, Math.min(100, (g.mp / g.stats.maxMp) * 100));
    if (Math.abs(mpW - this.last.mpW) > 0.2) { this.last.mpW = mpW; this.elMpFill.style.width = `${mpW}%`; }
    const mpT = `${Math.floor(g.mp)} / ${g.stats.maxMp}`; if (mpT !== this.last.mpT) { this.last.mpT = mpT; this.elMp.textContent = mpT; }
    // Resource orbs at the bottom of the screen.
    const ohp = document.getElementById('orb-hp-fill'), omp = document.getElementById('orb-mp-fill');
    if (ohp) ohp.style.height = `${hpW}%`;
    if (omp) omp.style.height = `${mpW}%`;
    const cur = g.xp - xpForLevelLocal(g.level); const need = xpToNextLocal(g.level);
    const xpW = g.level >= LEVEL_CAP ? 100 : Math.max(0, Math.min(100, (cur / Math.max(1, need)) * 100));
    if (Math.abs(xpW - this.last.xpW) > 0.3) { this.last.xpW = xpW; this.elXpFill.style.width = `${xpW}%`; }
    this.elXpFill.parentElement!.title = g.level >= LEVEL_CAP ? 'Level cap reached' : `XP ${formatNum(cur)} / ${formatNum(need)}`;
    const xpT = `${formatNum(cur)} / ${need ? formatNum(need) : 'MAX'}`; if (xpT !== this.last.xpT) { this.last.xpT = xpT; const xpEl = document.getElementById('hud-xp-text'); if (xpEl) xpEl.textContent = xpT; }
    // Status chips.
    const chips: string[] = [];
    const gate = g.jobGatePending();
    if (gate) chips.push('<span class="chip">Job Change Ready</span>');
    if (g.save.rebirths > 0) chips.push(`<span class="chip blue">Rebirth ×${g.save.rebirths} · +${g.save.rebirths * 5}%</span>`);
    if (g.shieldAbsorb > 0) chips.push(`<span class="chip blue">Shield ${Math.round(g.shieldAbsorb)}</span>`);
    for (const b of g.buffs) chips.push(`<span class="chip green">${b.stat} +${Math.round(b.pct * 100)}%</span>`);
    if (g.ampActive()) { const mins = Math.max(1, Math.ceil((g.save.itemAmpUntil - Date.now()) / 60000)); chips.push(`<span class="chip">Item Amp +10% · ${mins}m</span>`); }
    if (g.mountOn) chips.push('<span class="chip blue">Mounted · 50 mph</span>');
    if (g.save.activePet) chips.push('<span class="chip green">Pet active</span>');
    if (g.save.activeFashion) chips.push('<span class="chip">Fashion glow</span>');
    const chipsHtml = chips.join('');
    if (chipsHtml !== this.last.chips) { this.last.chips = chipsHtml; this.elChips.innerHTML = chipsHtml; }
    const coins = formatCoins(g.getCoins()); if (coins !== this.last.coins) { this.last.coins = coins; this.elCoins.textContent = coins; }
    const dia = formatCoins(g.getDiamonds()); if (dia !== this.last.dia) { this.last.dia = dia; this.elDiamonds.textContent = dia; }
    if (this.elMapHead.textContent !== CONTINENTS[g.continentId]?.name) this.elMapHead.textContent = CONTINENTS[g.continentId]?.name ?? '';
  }

  private refreshActionBar(): void {
    const g = this.game;
    if (this.builtJobId !== g.jobId) {
      this.builtJobId = g.jobId;
      this.elSkillBtns = []; this.elSkillCds = [];
      const basic = BASIC_ATTACKS[g.jobId] ?? BASIC_ATTACKS.adventurer;
      const skills = skillsFor(g.jobId).slice(0, 6);
      let html = `<button class="attack-btn" data-act="basic" title="${escapeHtml(basic.name)} · ${escapeHtml(basic.style)} main attack. Right mouse (hold), or click a monster."><span class="sk-icon">⚔</span>Attack<small>RMB</small></button><button class="skill-btn dodge-skill" data-act="dodge" title="Dodge roll with a short burst of speed and brief invulnerability."><span class="sk-key">Space</span><span class="sk-icon">〰</span><span class="sk-name">Dodge</span><span class="sk-cd"></span></button><div class="divider"></div>`;
      for (let i = 0; i < 6; i++) {
        const s = skills[i];
        if (s) html += `<button class="skill-btn" data-act="skill" data-idx="${i}" title="${escapeHtml(s.name)} — ${escapeHtml(s.desc)} (${s.mp} MP, ${s.cd}s)"><span class="sk-key">${i + 1}</span><span class="sk-mp">${s.mp}</span><span class="sk-icon">${s.icon}</span><span class="sk-name">${escapeHtml(s.name)}</span><span class="sk-cd"></span></button>`;
        else html += `<button class="skill-btn" disabled title="Unlocks with a new job skill at a higher level"><span class="sk-key">${i + 1}</span><span class="sk-icon muted">·</span><span class="sk-name">—</span></button>`;
      }
      html += `<div class="divider"></div><button class="skill-btn" data-act="potion" title="Drink a health potion (H)"><span class="sk-key">H</span><span class="sk-icon">🧪</span><span class="sk-name">Potion</span></button>`;
      this.elActionBar.innerHTML = html;
      this.elSkillBtns = Array.from(this.elActionBar.querySelectorAll('.skill-btn[data-act="skill"]')) as HTMLButtonElement[];
      this.elSkillCds = this.elSkillBtns.map((b) => b.querySelector('.sk-cd') as HTMLElement);
      this.elActionBar.querySelectorAll('button[data-act]').forEach((b) => {
        b.addEventListener('click', (ev) => {
          const btn = ev.currentTarget as HTMLButtonElement; const act = btn.dataset.act;
          if (act === 'basic') g.basicAttack();
          else if (act === 'dodge') g.dodge();
          else if (act === 'skill') { const r = g.useSkill(Number(btn.dataset.idx)); if (!r.ok && r.message && r.message !== 'Busy.') { if (r.message === 'Not enough mana.') g.audio.play('error'); } }
          else if (act === 'potion') this.quickPotion();
        });
      });
    }
    const skills = skillsFor(g.jobId).slice(0, 6);
    for (let i = 0; i < this.elSkillBtns.length; i++) {
      const s = skills[i]; const btn = this.elSkillBtns[i]; if (!s) continue;
      const cd = g.skillCd[i] ?? 0;
      if (cd > 0.05) {
        if (!btn.classList.contains('on-cd')) btn.classList.add('on-cd');
        const txt = cd >= 1 ? String(Math.ceil(cd)) : cd.toFixed(1);
        if (this.elSkillCds[i].textContent !== txt) this.elSkillCds[i].textContent = txt;
        // Radial cooldown sweep on the button face.
        btn.style.setProperty('--cd', `${Math.max(0, Math.min(1, cd / Math.max(0.1, s.cd))) * 360}deg`);
      } else if (btn.classList.contains('on-cd')) { btn.classList.remove('on-cd'); this.elSkillCds[i].textContent = ''; btn.style.setProperty('--cd', '0deg'); }
      const noMp = g.mp < s.mp; if (btn.classList.contains('no-mp') !== noMp) btn.classList.toggle('no-mp', noMp);
    }
    // Dodge cooldown indicator.
    const db = this.elActionBar.querySelector('.dodge-skill') as HTMLElement | null;
    if (db) {
      const dcd = g.dodgeCd ?? 0;
      if (dcd > 0.05) { db.classList.add('on-cd'); db.style.setProperty('--cd', `${Math.min(1, dcd / 0.85) * 360}deg`); const c = db.querySelector('.sk-cd'); if (c) c.textContent = dcd.toFixed(1); }
      else if (db.classList.contains('on-cd')) { db.classList.remove('on-cd'); db.style.setProperty('--cd', '0deg'); const c = db.querySelector('.sk-cd'); if (c) c.textContent = ''; }
    }
  }

  private refreshBossBar(): void {
    const g = this.game; let boss: { name: string; hp: number; maxHp: number; level: number; enraged?: boolean } | null = null;
    const list = g.activeMobs;
    for (let i = 0; i < list.length; i++) {
      const m = list[i]; if (m.dead || m.kind === 'monster') continue;
      if (m.kind === 'worldboss' || m.kind === 'dungeonboss' || (m.kind === 'arena' && (m.aggro))) { if (m.aggro || m.hp < m.maxHp) { boss = { name: m.name, hp: m.hp, maxHp: m.maxHp, level: m.level, enraged: m.enraged }; break; } }
    }
    if (!boss) { if (this.elBossBar.classList.contains('show')) this.elBossBar.classList.remove('show'); return; }
    if (!this.elBossBar.classList.contains('show')) this.elBossBar.classList.add('show');
    const nm = `${boss.name} · Lv ${boss.level}${boss.enraged ? ' · ENRAGED' : ''}`;
    if (this.elBossName.textContent !== nm) this.elBossName.textContent = nm;
    this.elBossFill.style.width = `${Math.max(0, Math.min(100, (boss.hp / Math.max(1, boss.maxHp)) * 100))}%`;
    this.elBossHp.textContent = `${formatNum(Math.ceil(boss.hp))} / ${formatNum(boss.maxHp)}`;
  }

  private refreshQuests(): void {
    const g = this.game; const qs = g.getActiveQuests();
    // Tracker: compact by default (two quests, one line each). The arrow or the "Show all" button opens the full list.
    const tracker = this.elQuestTracker;
    if (tracker) tracker.classList.toggle('expanded', this.questExpanded);
    if (this.elQuestExpand) { const gl = this.questExpanded ? '▴' : '▾'; if (this.elQuestExpand.textContent !== gl) this.elQuestExpand.textContent = gl; const tt = this.questExpanded ? 'Show fewer quests' : 'Show all quests'; if (this.elQuestExpand.title !== tt) { this.elQuestExpand.title = tt; this.elQuestExpand.setAttribute('aria-label', tt); } }
    const showMore = qs.length > 2;
    if (this.elQuestMore) {
      if (this.elQuestMore.classList.contains('hidden') !== !showMore) this.elQuestMore.classList.toggle('hidden', !showMore);
      const lbl = this.questExpanded ? 'Show less' : `Show all (${qs.length})`;
      if (this.elQuestMore.textContent !== lbl) this.elQuestMore.textContent = lbl;
    }
    if (qs.length === 0) { if (this.elQuestList.dataset.empty !== '1') { this.elQuestList.dataset.empty = '1'; this.elQuestList.innerHTML = `<div class="quest-desc">No active quests right now. Explore, fight and talk to townsfolk. Press <b>Q</b> for the quest log.</div>`; } return; }
    this.elQuestList.dataset.empty = '0';
    const html = qs.map(({ def, progress }) => `<div class="quest"><div class="quest-top"><span class="quest-title">${escapeHtml(def.title)}</span><span class="quest-prog">${Math.min(progress, def.count)}/${def.count}</span></div><div class="quest-desc">${escapeHtml(def.desc)}</div></div>`).join('');
    if (this.elQuestList.dataset.html !== html) { this.elQuestList.dataset.html = html; this.elQuestList.innerHTML = html; }
  }

  private refreshPerf(): void {
    const g = this.game; const show = !!g.save.settings.showPerf;
    if (this.elPerf.classList.contains('show') !== show) this.elPerf.classList.toggle('show', show);
    if (!show) return;
    const m = g.metrics;
    const txt = `${m.fps.toFixed(0)} fps · ${m.avgFrameMs.toFixed(1)} ms\n${m.drawCalls} calls · ${formatNum(m.triangles)} tri · ${g.save.settings.quality}`;
    if (this.elPerf.textContent !== txt) this.elPerf.textContent = txt;
  }

  // ============================================================ MINIMAP
  private drawMinimap(): void {
    const g = this.game; const ctx = this.elMinimapCtx; const W = 186, H = 150; const cx = W / 2, cy = H / 2; const R = 70; const range = 190; const k = R / range;
    ctx.save();
    ctx.clearRect(0, 0, W, H);
    const cont = CONTINENTS[Math.max(0, Math.min(8, g.continentId))];
    const bg = ctx.createRadialGradient(cx, cy, 6, cx, cy, R);
    bg.addColorStop(0, 'rgba(34,58,84,0.92)'); bg.addColorStop(1, 'rgba(6,12,22,0.95)');
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    // Grid rings.
    ctx.strokeStyle = 'rgba(160,200,240,0.14)'; ctx.lineWidth = 1;
    for (let r = 28; r < R; r += 28) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R); ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy); ctx.stroke();
    const px = g.pos.x, pz = g.pos.z;
    const pt = (wx: number, wz: number): [number, number, boolean] => { const sx = (wx - px) * k, sy = (wz - pz) * k; return [cx + sx, cy + sy, sx * sx + sy * sy <= (R - 4) * (R - 4)]; };
    const dot = (wx: number, wz: number, color: string, r: number, shape: 'circle' | 'square' | 'diamond' = 'circle', stroke?: string): void => {
      const [x, y, vis] = pt(wx, wz); if (!vis) return;
      ctx.fillStyle = color; ctx.beginPath();
      if (shape === 'square') ctx.rect(x - r, y - r, r * 2, r * 2);
      else if (shape === 'diamond') { ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath(); }
      else ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
    };
    const label = (wx: number, wz: number, text: string, color = '#ffe6a8'): void => {
      const [x, y, vis] = pt(wx, wz); if (!vis) return;
      ctx.font = '600 8px Inter, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillText(text, x + 0.5, y + 13.5); ctx.fillStyle = color; ctx.fillText(text, x, y + 13);
    };
    if (!g.inDungeon && !g.arena) {
      const content = g.content;
      for (const l of content.landmarks) if (l.continent === g.continentId) { dot(l.x, l.z, '#7fe8ff', 3, 'diamond'); label(l.x, l.z, l.name.replace(/^The /, '').slice(0, 18), '#9fe8ff'); }
      for (const t of g.world.townInfos) { dot(t.x, t.z, t.capital ? '#ffd25a' : '#ffb347', t.capital ? 4 : 3, 'square', '#3a2604'); label(t.x, t.z, t.name); }
      for (const p of g.world.portals) dot(p.x, p.z, '#c77aff', 3, 'diamond', '#2a1040');
      for (const n of g.world.npcs) dot(n.x, n.z, '#ffe08a', 1.4);
      for (const m of g.openMobs) { if (m.dead) continue; if (m.x === undefined) continue; if (m.kind === 'worldboss') { dot(m.x, m.z, '#ff5a4a', 4.5, 'circle', '#fff0a0'); label(m.x, m.z, m.name.split(' ')[0], '#ffb0a0'); } else dot(m.x, m.z, m.aggro ? '#ff6a5a' : '#c06a5a', 2); }
    } else {
      // Interiors: draw room outline and mobs.
      ctx.strokeStyle = 'rgba(200,220,255,0.25)'; ctx.lineWidth = 2;
      if (g.dungeon) { ctx.strokeRect(cx - 17.5 * k * 1.6, cy - 34 * k * 1.6, 35 * k * 1.6, 68 * k * 1.6); }
      else { ctx.beginPath(); ctx.arc(cx, cy, 20 * k * 1.6, 0, Math.PI * 2); ctx.stroke(); }
      const scaleI = 1.6;
      for (const m of g.activeMobs) { if (m.dead) continue; const xx = cx + (m.x - px) * k * scaleI, yy = cy + (m.z - pz) * k * scaleI; ctx.fillStyle = m.kind === 'arena' || m.kind === 'dungeonboss' ? '#ff5a4a' : '#ff8a6a'; ctx.beginPath(); ctx.arc(xx, yy, m.kind === 'monster' ? 2.2 : 4, 0, Math.PI * 2); ctx.fill(); }
    }
    if (g.pet) dot(g.pet.x, g.pet.z, '#8affa8', 2.2);
    // Player arrow.
    ctx.translate(cx, cy); ctx.rotate(Math.PI - g.yaw);
    ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#1a2436'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(5, 5); ctx.lineTo(0, 2.4); ctx.lineTo(-5, 5); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    // Rim + north.
    ctx.strokeStyle = 'rgba(255,210,120,0.5)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(cx, cy, R + 0.5, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#ffe6a8'; ctx.font = '700 9px Cinzel, serif'; ctx.textAlign = 'center'; ctx.fillText('N', cx, 12);
    void cont;
  }
}

// Helpers (kept local so this module stays independent of HUD rendering details).
function escapeHtml(s: string): string {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}
function formatNum(n: number): string {
  if (n >= 1_000_000_000) return (n / 1_000_000_000).toFixed(n >= 10_000_000_000 ? 0 : 1) + 'B';
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1) + 'M';
  if (n >= 10_000) return (n / 1000).toFixed(n >= 100_000 ? 0 : 1) + 'k';
  return Math.round(n).toLocaleString('en-US');
}
// Local copies of the XP curve come straight from shared constants at module init.
import { xpForLevel as xpForLevelLocal, xpToNext as xpToNextLocal } from '../../shared/constants';
import { api, setSessionToken } from '../net/account';
export { escapeHtml, formatNum, SLOT_ORDER };
export const PREMIUM_LISTS = { PETS, MOUNTS, FASHION_SETS, JOB_LINES, ATTR_INFO, REBIRTH_LEVEL };
