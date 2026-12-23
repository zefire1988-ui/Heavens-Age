// Holiday events on the real calendar. Shared by client and server so both agree on the active event.
export interface GameEventDef {
  id: string; name: string; blurb: string; palette: [number, number, number]; icon: string;
  // Window: inclusive start (month 1-12, day) through inclusive end; a window may wrap across New Year when endMonth < startMonth.
  start: [number, number]; end: [number, number];
  quest: { title: string; desc: string; kind: 'kill' | 'boss' | 'dungeon' | 'upgrade'; target: string; count: number; xp: number; coins: number };
  contest: { name: string; desc: string; metric: 'kills' | 'bosses' | 'dungeons' };
  decor: 'fireworks' | 'hearts' | 'blossom' | 'sun' | 'lanterns' | 'tree' | 'snow';
}

export const EVENTS: GameEventDef[] = [
  { id: 'newyear', name: 'New Year Dawn', blurb: 'Fireworks over every citadel and a fresh oath for the year ahead.', palette: [0xffd75a, 0xff7a4a, 0x6ad8ff], icon: '🎆', start: [12, 30], end: [1, 6], decor: 'fireworks',
    quest: { title: 'New Year Oath', desc: 'Defeat 15 creatures to begin the year with steel in hand.', kind: 'kill', target: 'any', count: 15, xp: 2500, coins: 3000 }, contest: { name: 'Dawn Contest', desc: 'Most monsters defeated during the festival.', metric: 'kills' } },
  { id: 'valentine', name: 'Valentine Festival', blurb: 'Rose lanterns, gold ribbons and warm hearts across the realm.', palette: [0xff6a8a, 0xffc0d0, 0xffd75a], icon: '💗', start: [2, 7], end: [2, 14], decor: 'hearts',
    quest: { title: 'A Gift of the Heart', desc: 'Defeat 12 creatures to gather a festival token.', kind: 'kill', target: 'any', count: 12, xp: 2000, coins: 2400 }, contest: { name: 'Kindred Contest', desc: 'Most monsters defeated during the festival.', metric: 'kills' } },
  { id: 'spring', name: 'Spring Awakening', blurb: 'Blossom petals drift through the citadels and new life stirs.', palette: [0x9cff8a, 0xffc0e0, 0xffe08a], icon: '🌸', start: [3, 20], end: [4, 20], decor: 'blossom',
    quest: { title: 'Wake the Grove', desc: 'Clear any dungeon to bless the spring.', kind: 'dungeon', target: 'any', count: 1, xp: 4000, coins: 4000 }, contest: { name: 'Grove Contest', desc: 'Most dungeons cleared during the festival.', metric: 'dungeons' } },
  { id: 'summer', name: 'Summer Sun Festival', blurb: 'Gold banners, sun wheels and long bright evenings.', palette: [0xffc23a, 0xff8a3a, 0x6ad8ff], icon: '☀', start: [6, 21], end: [7, 10], decor: 'sun',
    quest: { title: 'Under the High Sun', desc: 'Defeat 20 creatures in the summer heat.', kind: 'kill', target: 'any', count: 20, xp: 3200, coins: 3600 }, contest: { name: 'Sunwheel Contest', desc: 'Most monsters defeated during the festival.', metric: 'kills' } },
  { id: 'midyear', name: 'Mid-Year Festival', blurb: 'The realm gathers at mid-year to honour the long chain of heroes.', palette: [0x8fe8ff, 0xffd75a, 0xbca8ff], icon: '🎪', start: [7, 15], end: [7, 24], decor: 'lanterns',
    quest: { title: 'Mid-Year Tribute', desc: 'Defeat a world boss to honour the mid-year feast.', kind: 'boss', target: 'any', count: 1, xp: 6000, coins: 6000 }, contest: { name: 'Mid-Year Contest', desc: 'World bosses defeated during the festival.', metric: 'bosses' } },
  { id: 'halloween', name: 'Halloween Haunt', blurb: 'Carved lanterns glow orange and shadows dance on the walls.', palette: [0xff8a2a, 0x9cff6a, 0x4a2a5a], icon: '🎃', start: [10, 25], end: [11, 2], decor: 'lanterns',
    quest: { title: 'Haunt the Hunt', desc: 'Defeat 25 creatures while the veil is thin.', kind: 'kill', target: 'any', count: 25, xp: 4500, coins: 4500 }, contest: { name: 'Haunt Contest', desc: 'Most monsters defeated during the haunting.', metric: 'kills' } },
  { id: 'winter', name: 'Winter Holidays', blurb: 'Snow, gifts and a great evergreen tree in every citadel.', palette: [0xeaf6ff, 0xffd75a, 0xb83a2a], icon: '🎄', start: [12, 15], end: [12, 29], decor: 'tree',
    quest: { title: 'Warmth of Winter', desc: 'Defeat 15 creatures and bring cheer back to the citadel.', kind: 'kill', target: 'any', count: 15, xp: 2500, coins: 3000 }, contest: { name: 'Winter Star Contest', desc: 'Most monsters defeated during the winter holidays.', metric: 'kills' } }
];

function inWindow(d: Date, start: [number, number], end: [number, number]): boolean {
  const md = (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
  const s = start[0] * 100 + start[1], e = end[0] * 100 + end[1];
  return s <= e ? md >= s && md <= e : md >= s || md <= e;
}
export function activeEvent(date: Date = new Date()): GameEventDef | null {
  return EVENTS.find((e) => inWindow(date, e.start, e.end)) ?? null;
}
function endDate(year: number, end: [number, number], start: [number, number]): Date {
  const y = end[0] < start[0] ? year + 1 : year;
  return new Date(Date.UTC(y, end[0] - 1, end[1], 23, 59, 59));
}
/** Start and end of the window instance that contains (or most recently contained) `date`. */
export function eventWindow(def: GameEventDef, date: Date = new Date()): { start: Date; end: Date; year: number } {
  const [sm, sd] = def.start;
  let year = date.getUTCFullYear();
  let start = new Date(Date.UTC(year, sm - 1, sd, 0, 0, 0));
  let end = endDate(year, def.end, def.start);
  if (date.getTime() < start.getTime()) {
    // Before this year's start: the previous instance (relevant for New Year's window that began last December).
    start = new Date(Date.UTC(year - 1, sm - 1, sd, 0, 0, 0));
    end = endDate(year - 1, def.end, def.start);
  }
  if (date.getTime() > end.getTime() && sm === 12 && def.end[0] === 12) { /* same-year December window ended */ }
  return { start, end, year: start.getUTCFullYear() };
}
export function eventTimeLeft(def: GameEventDef, date: Date = new Date()): number { return Math.max(0, eventWindow(def, date).end.getTime() - date.getTime()); }
/** All event ids with their most recent finished window before `date`, newest first (for prize claiming). */
export function recentFinishedEvents(date: Date = new Date()): { def: GameEventDef; start: Date; end: Date; key: string }[] {
  const out: { def: GameEventDef; start: Date; end: Date; key: string }[] = [];
  for (const def of EVENTS) {
    const w = eventWindow(def, date);
    let end = w.end, start = w.start;
    if (end.getTime() >= date.getTime()) {
      // Current instance is not finished; use the previous year's instance if it wrapped in the past.
      start = new Date(Date.UTC(start.getUTCFullYear() - 1, def.start[0] - 1, def.start[1]));
      end = endDate(start.getUTCFullYear(), def.end, def.start);
      if (end.getTime() >= date.getTime()) continue;
    }
    out.push({ def, start, end, key: `${def.id}:${start.getUTCFullYear()}` });
  }
  out.sort((a, b) => b.end.getTime() - a.end.getTime());
  return out;
}
export function eventKey(def: GameEventDef, date: Date): string { return `${def.id}:${eventWindow(def, date).year}`; }
export function fmtTimeLeft(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000)); const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d > 0 ? `${d}d ${h}h left` : h > 0 ? `${h}h ${m}m left` : `${m}m left`;
}
export const EVENT_PRIZES = [
  { rank: 1, desc: 'One premium market item (a free premium pet or mount)' },
  { rank: 2, desc: '$1.00 premium market coupon (wallet credit)' },
  { rank: 3, desc: '20,000,000,000 Omega Coins' }
] as const;
export const EVENT_PRIZE_OMEGA = 20_000_000_000n;
