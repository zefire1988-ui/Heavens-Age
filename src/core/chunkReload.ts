// Update recovery for lazy-loaded chunks.
// When a new deploy replaces the hashed chunk files, a tab that still runs the old bundle cannot import them
// (for example MENU -> Armory after an update). Reload the page once to get the new bundle.
// The reload is guarded by a session flag so a real network failure cannot loop reloads: the second failure in
// the same tab session only tells the player to reload the page.

export const CHUNK_RELOAD_FLAG = 'ha_chunk_reload_once';
export const CHUNK_RELOAD_TEXT = 'The game was updated. Reloading…';
export const CHUNK_RELOAD_MANUAL_TEXT = 'The game was updated. Reload the page to get the new version.';

export type ChunkNotify = (text: string, kind: 'info' | 'bad') => void;

export interface ChunkReloadDeps {
  hasReloaded(): boolean;
  markReloaded(): void;
  reload(): void;
  notify: ChunkNotify;
}

/** True when the error comes from a failed lazy chunk import (old bundle after a deploy, or a dropped network). */
export function isChunkLoadError(err: unknown): boolean {
  const msg = String((err as { message?: unknown } | null)?.message ?? err ?? '');
  return /dynamically imported module|Importing a module script failed|Loading chunk [\w-]+ failed|ChunkLoadError/i.test(msg);
}

/**
 * One automatic reload per tab session.
 * First failure: mark the session, show the short reload message and reload. Returns 'reloading'.
 * Later failures: no reload; show the plain message that asks for a manual reload. Returns 'manual'.
 */
export function recoverFromChunkLoadError(deps: ChunkReloadDeps, manualText: string = CHUNK_RELOAD_MANUAL_TEXT): 'reloading' | 'manual' {
  if (deps.hasReloaded()) {
    deps.notify(manualText, 'bad');
    return 'manual';
  }
  deps.markReloaded();
  deps.notify(CHUNK_RELOAD_TEXT, 'info');
  deps.reload();
  return 'reloading';
}

export function chunkReloadMarked(): boolean {
  try { return window.sessionStorage.getItem(CHUNK_RELOAD_FLAG) === '1'; } catch { return false; }
}

export function markChunkReload(): void {
  try { window.sessionStorage.setItem(CHUNK_RELOAD_FLAG, '1'); } catch { /* storage blocked: the reload still runs once */ }
}

/** Clears the guard after a lazy chunk loads: a later update in the same tab gets its own one automatic reload. */
export function clearChunkReloadMark(): void {
  try { window.sessionStorage.removeItem(CHUNK_RELOAD_FLAG); } catch { /* ignore */ }
}

/** Reloads from a fresh URL so the new HTML and entry bundle are not answered from the old cache. */
function reloadFresh(): void {
  try {
    const u = new URL(window.location.href);
    u.searchParams.set('retry', Date.now().toString(36));
    window.location.replace(u.toString());
  } catch {
    window.location.reload();
  }
}

/** Browser entry: recover from a failed lazy import in the game start / menu flow. */
export function recoverChunkLoad(notify: ChunkNotify, manualText: string = CHUNK_RELOAD_MANUAL_TEXT): 'reloading' | 'manual' {
  return recoverFromChunkLoadError({
    hasReloaded: chunkReloadMarked,
    markReloaded: markChunkReload,
    // Short pause so the message paints before the page reloads.
    reload: () => { window.setTimeout(reloadFresh, 150); },
    notify
  }, manualText);
}
