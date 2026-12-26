// Guest Daily / Guild / Bounty quest state. Guests have no server account, so their daily sets live in the local
// save; the server still supplies the deterministic offers for the day. These helpers are pure and unit-tested.
export type GuestDailyKind = 'daily' | 'guild' | 'bounty';

export interface GuestDailyOffer {
  id: string; title: string; desc: string; kind: string; target: string; count: number; xp: number; coins: number;
  progress: number; done: boolean; claimed: boolean;
}

export interface GuestDailyStore {
  day: string;
  daily: GuestDailyOffer[];
  guild: GuestDailyOffer[];
  bounty: GuestDailyOffer[];
}

export function utcDayKey(now = Date.now()): string { return new Date(now).toISOString().slice(0, 10); }

function cleanOffer(raw: any): GuestDailyOffer {
  const count = Math.max(1, Math.floor(Number(raw?.count) || 1));
  const progress = Math.max(0, Math.min(count, Math.floor(Number(raw?.progress) || 0)));
  return {
    id: String(raw?.id ?? ''), title: String(raw?.title ?? ''), desc: String(raw?.desc ?? ''),
    kind: String(raw?.kind ?? ''), target: String(raw?.target ?? 'any'),
    count, xp: Math.max(0, Math.floor(Number(raw?.xp) || 0)), coins: Math.max(0, Math.floor(Number(raw?.coins) || 0)),
    progress,
    done: !!raw?.done || progress >= count,
    claimed: !!raw?.claimed
  };
}
function cleanList(raw: any): GuestDailyOffer[] { return Array.isArray(raw) ? raw.map(cleanOffer) : []; }

/** Builds a fresh guest day store from the server offer payload. */
export function freshGuestDaily(day: string, data: any): GuestDailyStore {
  return { day, daily: cleanList(data?.daily), guild: cleanList(data?.guild), bounty: cleanList(data?.bounty) };
}

/** Keeps the saved guest day (with its progress and claims) when it matches; otherwise starts the new day. */
export function mergeGuestDaily(saved: any, day: string, data: any): GuestDailyStore {
  if (saved && typeof saved === 'object' && saved.day === day && Array.isArray(saved.daily) && Array.isArray(saved.guild) && Array.isArray(saved.bounty)) {
    return saved as GuestDailyStore;
  }
  return freshGuestDaily(day, data);
}

/** Advances every matching guest daily task. Returns true when any task changed. */
export function progressGuestDaily(store: GuestDailyStore | null | undefined, kind: string, target: string, amount: number, now = Date.now()): boolean {
  if (!store || store.day !== utcDayKey(now)) return false;
  const amt = Math.max(1, Math.floor(Number(amount) || 1));
  let changed = false;
  for (const list of [store.daily, store.guild, store.bounty]) {
    if (!Array.isArray(list)) continue;
    for (const it of list) {
      if (!it || it.done) continue;
      if (it.kind !== kind) continue;
      if (it.target !== 'any' && it.target !== target) continue;
      it.progress = Math.min(it.count, (Number(it.progress) || 0) + amt);
      if (it.progress >= it.count) it.done = true;
      changed = true;
    }
  }
  return changed;
}

/** Marks one finished guest daily quest as claimed and returns it. Rewards are applied by the caller. */
export function takeGuestDaily(store: GuestDailyStore | null | undefined, kind: GuestDailyKind, index: number, now = Date.now()): { ok: boolean; message: string; item?: GuestDailyOffer; lastBounty?: boolean } {
  if (!store || store.day !== utcDayKey(now)) return { ok: false, message: 'That quest is not offered today.' };
  const list = store[kind];
  const it = Array.isArray(list) ? list[Math.floor(Number(index))] : undefined;
  if (!it) return { ok: false, message: 'That quest is not offered today.' };
  if (!it.done) return { ok: false, message: 'That quest is not finished yet.' };
  if (it.claimed) return { ok: false, message: 'That reward was already claimed.' };
  it.claimed = true;
  return { ok: true, message: '', item: it, lastBounty: kind === 'bounty' && Math.floor(Number(index)) === list.length - 1 };
}
