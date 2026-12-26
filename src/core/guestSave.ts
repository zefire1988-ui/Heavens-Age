// Guest character roster helpers (localStorage only). Kept free of DOM/game imports so they can be unit-tested.
import type { PlayerSave } from '../../shared/types';

export const GUEST_KEY = 'heavens_age_guest_chars';
export const GUEST_ACTIVE_KEY = 'heavens_age_guest_active';
export const GUEST_MAX = 6;

export interface GuestChar { id: string; createdAt: number; save: PlayerSave }

export function loadGuests(): GuestChar[] {
  try {
    const raw = localStorage.getItem(GUEST_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter((g) => g && g.id && g.save && g.save.name) : [];
  } catch { return []; }
}

export function storeGuests(list: GuestChar[]): void {
  try { localStorage.setItem(GUEST_KEY, JSON.stringify(list.slice(0, GUEST_MAX))); } catch { /* storage may be full or blocked */ }
}

export function getActiveGuestId(): string | null {
  try { return localStorage.getItem(GUEST_ACTIVE_KEY); } catch { return null; }
}

export function setActiveGuestId(id: string | null): void {
  try { if (id) localStorage.setItem(GUEST_ACTIVE_KEY, id); else localStorage.removeItem(GUEST_ACTIVE_KEY); } catch { /* ignore */ }
}

/**
 * Reconciles the live local save slot with the guest roster on reload.
 * The game always writes its progress to the single local save slot, so on load the guest who was last played
 * (GUEST_ACTIVE_KEY) must take that slot's save instead of keeping the stale creation snapshot in the roster.
 * Returns the updated list, or null when the slot does not belong to any guest.
 */
export function mergeGuestSave(list: GuestChar[], activeId: string | null, local: PlayerSave | null): GuestChar[] | null {
  if (!local || list.length === 0) return null;
  let idx = activeId ? list.findIndex((g) => g.id === activeId) : -1;
  if (idx < 0) idx = list.findIndex((g) => g.save.name === local.name && g.save.createdAt === local.createdAt);
  if (idx < 0) return null;
  const next = list.slice();
  next[idx] = { ...next[idx], save: local };
  return next;
}
