// Holiday events on the real calendar. Shared by client and server so both agree on the active event.
export interface GameEventDef {
  id: string; name: string; blurb: string; palette: [number, number, number]; icon: string;
  // Window: inclusive start (month 1-12, day) through inclusive end; a window may wrap across New Year when endMonth < startMonth.
  start: [number, number]; end: [number, number];
  quest: { title: string; desc: string; kind: 'kill' | 'boss' | 'dungeon' | 'upgrade'; target: string; count: number; xp: number; coins: number };
  contest: { name: string; desc: string; metric: 'kills' | 'bosses' | 'dungeons' };
  decor: 'fireworks' | 'hearts' | 'blossom' | 'sun' | 'lanterns' | 'tree' | 'snow';
  /** Id of the holiday boss that guards this event (see shared/holidayBosses.ts). */
  boss: string;
}

// All windows are disjoint and contiguous: each event runs from its start through the day before the next event
// starts, so exactly one event is live on every day of the year (UTC calendar).
export const EVENTS: GameEventDef[] = [
  { id: 'valentine', name: 'Valentine Festival', blurb: 'Rose lanterns, gold ribbons and warm hearts across the realm.', palette: [0xff6a8a, 0xffc0d0, 0xffd75a], icon: '💗', start: [2, 7], end: [3, 19], decor: 'hearts', boss: 'hb_valentine',
    quest: { title: 'A Gift of the Heart', desc: 'Defeat 12 creatures to gather a festival token.', kind: 'kill', target: 'any', count: 12, xp: 2000, coins: 2400 }, contest: { name: 'Kindred Contest', desc: 'Most monsters defeated during the festival.', metric: 'kills' } },
  { id: 'spring', name: 'Spring Awakening', blurb: 'Blossom petals drift through the citadels and new life stirs.', palette: [0x9cff8a, 0xffc0e0, 0xffe08a], icon: '🌸', start: [3, 20], end: [5, 7], decor: 'blossom', boss: 'hb_spring',
    quest: { title: 'Wake the Grove', desc: 'Clear any dungeon to bless the spring.', kind: 'dungeon', target: 'any', count: 1, xp: 4000, coins: 4000 }, contest: { name: 'Grove Contest', desc: 'Most dungeons cleared during the festival.', metric: 'dungeons' } },
  { id: 'founders', name: "Founders' Day", blurb: 'Banners and bronze bells honour the first town builders.', palette: [0xc9a25a, 0x7ac8ff, 0xfff0c8], icon: '🏰', start: [5, 8], end: [6, 20], decor: 'lanterns', boss: 'hb_founders',
    quest: { title: 'Lay the First Stone', desc: 'Defeat 15 creatures to honour the founders.', kind: 'kill', target: 'any', count: 15, xp: 2600, coins: 3000 }, contest: { name: 'Founders Contest', desc: 'Most monsters defeated during the holiday.', metric: 'kills' } },
  { id: 'summer', name: 'Summer Sun Festival', blurb: 'Gold banners, sun wheels and long bright evenings.', palette: [0xffc23a, 0xff8a3a, 0x6ad8ff], icon: '☀', start: [6, 21], end: [7, 14], decor: 'sun', boss: 'hb_summer',
    quest: { title: 'Under the High Sun', desc: 'Defeat 20 creatures in the summer heat.', kind: 'kill', target: 'any', count: 20, xp: 3200, coins: 3600 }, contest: { name: 'Sunwheel Contest', desc: 'Most monsters defeated during the festival.', metric: 'kills' } },
  { id: 'midyear', name: 'Mid-Year Festival', blurb: 'The realm gathers at mid-year to honour the long chain of heroes.', palette: [0x8fe8ff, 0xffd75a, 0xbca8ff], icon: '🎪', start: [7, 15], end: [8, 7], decor: 'lanterns', boss: 'hb_midyear',
    quest: { title: 'Mid-Year Tribute', desc: 'Defeat a world boss to honour the mid-year feast.', kind: 'boss', target: 'any', count: 1, xp: 6000, coins: 6000 }, contest: { name: 'Mid-Year Contest', desc: 'World bosses defeated during the festival.', metric: 'bosses' } },
  { id: 'starlight', name: 'Starfall Nights', blurb: 'Meteor showers streak the sky and star lamps float on every roof.', palette: [0xbca8ff, 0x8fe8ff, 0xfff2a8], icon: '🌠', start: [8, 8], end: [9, 21], decor: 'fireworks', boss: 'hb_starlight',
    quest: { title: 'Catch a Falling Star', desc: 'Defeat a world boss under the meteor shower.', kind: 'boss', target: 'any', count: 1, xp: 6000, coins: 6000 }, contest: { name: 'Starfall Contest', desc: 'World bosses defeated during the starfall.', metric: 'bosses' } },
  { id: 'harvest', name: 'Harvest Moon Festival', blurb: 'Amber lanterns, wheat sheaves and a bright moon over the citadels.', palette: [0xffa83a, 0xd97a2a, 0x9cff6a], icon: '🌾', start: [9, 22], end: [10, 24], decor: 'lanterns', boss: 'hb_harvest',
    quest: { title: 'Bring In the Sheaves', desc: 'Defeat 18 creatures to fill the harvest baskets.', kind: 'kill', target: 'any', count: 18, xp: 3200, coins: 3800 }, contest: { name: 'Harvest Moon Contest', desc: 'Most monsters defeated during the harvest.', metric: 'kills' } },
  { id: 'halloween', name: 'Halloween Haunt', blurb: 'Carved lanterns glow orange and shadows dance on the walls.', palette: [0xff8a2a, 0x9cff6a, 0x4a2a5a], icon: '🎃', start: [10, 25], end: [11, 9], decor: 'lanterns', boss: 'hb_halloween',
    quest: { title: 'Haunt the Hunt', desc: 'Defeat 25 creatures while the veil is thin.', kind: 'kill', target: 'any', count: 25, xp: 4500, coins: 4500 }, contest: { name: 'Haunt Contest', desc: 'Most monsters defeated during the haunting.', metric: 'kills' } },
  { id: 'firstfrost', name: 'First Frost Fair', blurb: 'Silver frost rims the roofs and the first snow falls on the fair.', palette: [0xbfe6ff, 0xffffff, 0x7a9cff], icon: '❄', start: [11, 10], end: [12, 14], decor: 'snow', boss: 'hb_firstfrost',
    quest: { title: 'The First Cold Snap', desc: 'Clear any dungeon as the first frost settles.', kind: 'dungeon', target: 'any', count: 1, xp: 4200, coins: 4200 }, contest: { name: 'Frost Fair Contest', desc: 'Most dungeons cleared during the fair.', metric: 'dungeons' } },
  { id: 'winter', name: 'Winter Holidays', blurb: 'Snow, gifts and a great evergreen tree in every citadel.', palette: [0xeaf6ff, 0xffd75a, 0xb83a2a], icon: '🎄', start: [12, 15], end: [12, 29], decor: 'tree', boss: 'hb_winter',
    quest: { title: 'Warmth of Winter', desc: 'Defeat 15 creatures and bring cheer back to the citadel.', kind: 'kill', target: 'any', count: 15, xp: 2500, coins: 3000 }, contest: { name: 'Winter Star Contest', desc: 'Most monsters defeated during the winter holidays.', metric: 'kills' } },
  { id: 'newyear', name: 'New Year Dawn', blurb: 'Fireworks over every citadel and a fresh oath for the year ahead.', palette: [0xffd75a, 0xff7a4a, 0x6ad8ff], icon: '🎆', start: [12, 30], end: [2, 6], decor: 'fireworks', boss: 'hb_newyear',
    quest: { title: 'New Year Oath', desc: 'Defeat 15 creatures to begin the year with steel in hand.', kind: 'kill', target: 'any', count: 15, xp: 2500, coins: 3000 }, contest: { name: 'Dawn Contest', desc: 'Most monsters defeated during the festival.', metric: 'kills' } }
];

function inWindow(d: Date, start: [number, number], end: [number, number]): boolean {
  const md = (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
  const s = start[0] * 100 + start[1], e = end[0] * 100 + end[1];
  return s <= e ? md >= s && md <= e : md >= s || md <= e;
}
/** True when `date` falls inside the event's UTC month/day window. */
export function isEventLive(def: GameEventDef, date: Date = new Date()): boolean { return inWindow(date, def.start, def.end); }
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
  const year = date.getUTCFullYear();
  let start = new Date(Date.UTC(year, sm - 1, sd, 0, 0, 0));
  let end = endDate(year, def.end, def.start);
  if (date.getTime() < start.getTime()) {
    // Before this year's start: the previous instance (relevant for New Year's window that began last December).
    start = new Date(Date.UTC(year - 1, sm - 1, sd, 0, 0, 0));
    end = endDate(year - 1, def.end, def.start);
  }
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
/** Start (UTC midnight) of the next event window that begins after `date`, or null when none is found within two years. */
export function nextEvent(date: Date = new Date()): { def: GameEventDef; start: Date; inMs: number } | null {
  let best: { def: GameEventDef; start: Date; inMs: number } | null = null;
  const y = date.getUTCFullYear();
  for (const def of EVENTS) {
    for (let k = -1; k <= 1; k++) {
      const start = new Date(Date.UTC(y + k, def.start[0] - 1, def.start[1], 0, 0, 0));
      if (start.getTime() <= date.getTime()) continue;
      if (!best || start.getTime() < best.start.getTime()) best = { def, start, inMs: start.getTime() - date.getTime() };
    }
  }
  return best;
}
/** Events sorted in calendar order from January to December (the December 15 winter window comes before the December 30 new year window). */
export function eventsInCalendarOrder(): GameEventDef[] {
  const key = (e: GameEventDef) => e.start[0] * 100 + e.start[1];
  return EVENTS.slice().sort((a, b) => key(a) - key(b));
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Human date range for an event, e.g. "Dec 15 - Dec 29". */
export function eventDatesLabel(def: GameEventDef): string {
  const a = `${MONTHS[def.start[0] - 1]} ${def.start[1]}`, b = `${MONTHS[def.end[0] - 1]} ${def.end[1]}`;
  return `${a} - ${b}`;
}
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
