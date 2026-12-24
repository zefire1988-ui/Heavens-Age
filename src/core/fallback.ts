// Plain fallback login for a start flow that did not load (chunk load error, slow network, stale cached bundle).
// It is bundled in the entry (static import from main.ts), uses no 3D and no start-flow chunk, and posts straight to
// /api/auth/login. "Try again" reloads the page from a fresh URL so the current bundle is fetched (a cache-busted URL
// is not answered from the old cache).
import { api, setSessionToken } from '../net/account';

const ROOT_ID = 'fallback-login';

/** Reloads the whole page from a fresh URL: new HTML, new entry bundle and new start-flow chunk. */
export function retryFreshLoad(): void {
  try {
    const u = new URL(window.location.href);
    u.searchParams.set('retry', Date.now().toString(36));
    window.location.replace(u.toString());
  } catch {
    window.location.reload();
  }
}

function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

/** Shows the plain fallback login form (id fallback-login). Safe to call again: it replaces the old copy. */
export function showFallbackLogin(message: string): void {
  hideFallbackLogin();
  const note = document.getElementById('boot-note');
  if (note) note.style.display = 'none';
  const root = document.createElement('div');
  root.id = ROOT_ID; root.className = 'sf-root fb-root';
  root.innerHTML = `<div class="sf-screen sf-login fb-screen" id="fb-login">
      <div class="sf-vignette"></div>
      <div class="sf-login-wrap">
        <header class="sf-brand">
          <h1 class="sf-title">HEAVENS AGE</h1>
          <div class="sf-sub">Frostbound Saga</div>
        </header>
        <section class="sf-card sf-auth-card" aria-label="Sign in">
          <div class="sf-msg bad fb-msg" role="status">${esc(message)}</div>
          <form class="sf-form" id="fb-form" autocomplete="on" novalidate>
            <label for="fb-user">Username</label>
            <input id="fb-user" type="text" maxlength="20" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="Username" />
            <label for="fb-pass">Password</label>
            <input id="fb-pass" type="password" maxlength="128" autocomplete="current-password" placeholder="Password" />
            <button class="btn primary sf-submit" id="fb-go" type="submit">Sign In</button>
          </form>
          <div class="sf-msg fb-status" role="status"></div>
          <button class="btn secondary sf-guest" id="fb-retry" type="button">Try again</button>
          <div class="sf-hint">The game menu did not load. Sign in here, or press Try again to load it again.</div>
        </section>
      </div>
    </div>`;
  (document.getElementById('app') ?? document.body).appendChild(root);
  const msg = root.querySelector('.fb-status') as HTMLElement;
  const user = root.querySelector('#fb-user') as HTMLInputElement;
  const pass = root.querySelector('#fb-pass') as HTMLInputElement;
  const go = root.querySelector('#fb-go') as HTMLButtonElement;
  root.querySelector('#fb-retry')?.addEventListener('click', () => retryFreshLoad());
  root.querySelector('#fb-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    void (async () => {
      const username = user.value.trim(), password = pass.value;
      if (!username || !password) { msg.className = 'sf-msg fb-status bad'; msg.textContent = 'Enter your username and password.'; return; }
      if (go.disabled) return;
      go.disabled = true;
      msg.className = 'sf-msg fb-status'; msg.textContent = 'Signing in…';
      const r = await api('/api/auth/login', { body: { username, password }, token: null });
      if (r.ok && r.data?.token) {
        // Same session key as the start flow, then reload into the full login screen ("Continue as <name>").
        setSessionToken(String(r.data.token));
        msg.className = 'sf-msg fb-status good'; msg.textContent = `Signed in as ${String(r.data.username ?? username)}. Opening the game menu…`;
        window.setTimeout(() => retryFreshLoad(), 500);
        return;
      }
      go.disabled = false;
      msg.className = 'sf-msg fb-status bad';
      msg.textContent = r.data?.error || (r.status === 0 ? 'Could not reach the game server.' : 'Could not sign in.');
    })();
  });
  window.setTimeout(() => { try { user.focus(); } catch { /* ignore */ } }, 60);
}

export function hideFallbackLogin(): void {
  document.getElementById(ROOT_ID)?.remove();
}
