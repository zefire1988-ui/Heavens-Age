// Pure start-up decisions: which page a URL opens (main.ts) and what a saved session may do on the login screen
// (src/core/startflow.ts). No DOM, no network, no three.js: tests run these directly.

export type BootTarget = 'login' | 'classes' | 'showcase';

/** Only ?classes=1 (class gallery) and ?showcase=1 (hero showcase) are separate pages. Any other URL, including the
 *  bare root, opens the start flow on the login screen. */
export function bootTarget(search: string): BootTarget {
  const p = new URLSearchParams(search);
  if (p.get('classes') === '1') return 'classes';
  if (p.get('showcase') === '1') return 'showcase';
  return 'login';
}

/** A saved session as the login screen shows it: it can fill the username and offer "Continue as <name>". */
export interface SavedSession {
  token: string;
  username: string;
  characters: any[];
  activeId: number | null;
}
export interface ResumeOffer {
  /** Offer to show on the login screen (null: nothing to offer). */
  session: SavedSession | null;
  /** True when the server rejected the token, so it should be removed from localStorage. */
  clearToken: boolean;
}

/** What a saved session may do when the page opens. It never decides the screen: the start flow always opens on the
 *  login screen. The most a saved session does is fill the form and offer "Continue as <name>", which the player must
 *  press to reach the character screen. `me` is the /api/auth/me answer (null when there is no token or no call). */
export function planResume(opts: { token: string | null; me: { ok: boolean; status: number; data: any } | null }): ResumeOffer {
  const { token, me } = opts;
  if (!token || !me) return { session: null, clearToken: false };
  if (me.ok && me.data?.ok && me.data.username) {
    return {
      session: {
        token,
        username: String(me.data.username),
        characters: Array.isArray(me.data.characters) ? me.data.characters : [],
        activeId: me.data.activeId ?? null
      },
      clearToken: false
    };
  }
  // The server rejected the token: drop it. A network failure (status 0) keeps it for the next load.
  return { session: null, clearToken: me.status !== 0 };
}
