// Holiday bosses: one original boss per event. Shared by client (model, attacks, weak point, drops) and server (loot guard, status feed).
import type { AbilityDef } from './types';
import { EVENTS } from './events';

export interface HolidayBossDef {
  /** boss id, e.g. 'hb_winter' */
  id: string;
  /** event id this boss belongs to (see shared/events.ts) */
  eventId: string;
  name: string;
  /** short look line: what the boss is */
  title: string;
  /** how it fights and what its weak point does */
  desc: string;
  /** mesh kit key in src/entities/holidayBosses.ts */
  kit: string;
  palette: [number, number, number];
  scale: number;
  /** base stats for continent 0; higher continents scale up (holidayBossStats) */
  level: number; hp: number; atk: number;
  /** seconds before the boss returns after it is defeated */
  respawn: number;
  /** offset from the continent's first world-boss site where the boss stands */
  spawnOffset: [number, number];
  abilities: AbilityDef[];
  /** clear weak point: a glowing part that opens after a big attack and takes extra damage */
  weak: { name: string; desc: string; mult: number };
  /** seasonal drop: one guaranteed trophy item + extra loot */
  drop: { baseId: string; name: string; desc: string; icon: string; rarity: 'rare' | 'epic' | 'legendary' };
  loot: { baseId: string; chance: number; count?: number }[];
}

export const WEAK_OPEN_SECONDS = 4.5;
export const WEAK_MULT = 2.5;

const COINS = (n: number) => ({ baseId: 'coins', chance: 1, count: n });
const STONE = (tier: number) => ({ baseId: `stone_eq_${tier}`, chance: 0.6, count: 1 });
const SCROLL = { baseId: 'scroll_v', chance: 0.5, count: 1 };

export const HOLIDAY_BOSSES: HolidayBossDef[] = [
  {
    id: 'hb_winter', eventId: 'winter', name: 'Frostmane, the Ice-Antler Stag', title: 'A towering frost stag with branching ice antlers and a glowing snow heart.',
    desc: 'Paws the snow, then charges down a straight line of ice. Its Frost Heart opens in its chest after each charge: strike it for heavy damage.',
    kit: 'stag', palette: [0xeaf6ff, 0x7ac8ff, 0xffd75a], scale: 2.35, level: 12, hp: 9800, atk: 68, respawn: 180, spawnOffset: [22, 30],
    abilities: [
      { id: 'hb_winter_0', name: 'Glacier Charge', kind: 'line', pct: 1.65, cd: 6.5, range: 12, radius: 3.2, color: 0x9fe4ff, vfx: 'charge' },
      { id: 'hb_winter_1', name: 'Antler Sweep', kind: 'cone', pct: 1.45, cd: 5, range: 5.5, radius: 4.6, color: 0xeaf6ff, vfx: 'slash' },
      { id: 'hb_winter_2', name: 'Blizzard Stomp', kind: 'ring', pct: 1.3, cd: 8, range: 1, radius: 8, color: 0x7ac8ff, vfx: 'quake' },
    ],
    weak: { name: 'Frost Heart', desc: 'The snow-white heart in its chest. It opens right after Glacier Charge.', mult: WEAK_MULT },
    drop: { baseId: 'hol_winter_star', name: 'Snowstar Icicle', desc: 'A frozen star shard from Frostmane\'s antlers. A Winter Holidays trophy.', icon: '❄', rarity: 'epic' },
    loot: [COINS(22000), STONE(3), SCROLL],
  },
  {
    id: 'hb_newyear', eventId: 'newyear', name: 'Chronos, the Midnight Clock-Drake', title: 'A winged drake with a great clock face set in its chest and fireworks on its tail.',
    desc: 'Hurls firework bursts and tolls a ringing shockwave. The clock hands stop after Midnight Toll and the dial glows: hit the clock face for critical damage.',
    kit: 'clockdrake', palette: [0x2a3350, 0xffd75a, 0xff7a4a], scale: 2.5, level: 13, hp: 10200, atk: 70, respawn: 180, spawnOffset: [-23, 31],
    abilities: [
      { id: 'hb_newyear_0', name: 'Firework Barrage', kind: 'burst', pct: 1.55, cd: 6.5, range: 10, radius: 4.2, color: 0xffd75a, vfx: 'burst' },
      { id: 'hb_newyear_1', name: 'Midnight Toll', kind: 'ring', pct: 1.4, cd: 8, range: 1, radius: 8.5, color: 0x6ad8ff, vfx: 'quake' },
      { id: 'hb_newyear_2', name: 'Spark Dive', kind: 'line', pct: 1.6, cd: 6, range: 11, radius: 3, color: 0xff7a4a, vfx: 'charge' },
    ],
    weak: { name: 'Midnight Dial', desc: 'The glowing clock face in its chest. It opens right after Midnight Toll.', mult: WEAK_MULT },
    drop: { baseId: 'hol_newyear_spark', name: 'Dawn Firework Rocket', desc: 'An unspent firework from the Midnight Clock-Drake. A New Year Dawn trophy.', icon: '🎆', rarity: 'epic' },
    loot: [COINS(24000), STONE(3), SCROLL],
  },
  {
    id: 'hb_valentine', eventId: 'valentine', name: 'Thornheart, the Rosevine Golem', title: 'A garden-trellis golem wrapped in blooming roses, with a beating heart-rose in its open chest.',
    desc: 'Lashes with thorned vines and scatters a storm of petals. The rose on its chest unfurls after Petal Storm: strike the ruby heart inside.',
    kit: 'rosegolem', palette: [0x3f7a4a, 0xff6a8a, 0xffd0dc], scale: 2.5, level: 11, hp: 9400, atk: 64, respawn: 180, spawnOffset: [25, -25],
    abilities: [
      { id: 'hb_valentine_0', name: 'Thorn Lash', kind: 'cone', pct: 1.5, cd: 5, range: 5.5, radius: 4.4, color: 0xff6a8a, vfx: 'slash' },
      { id: 'hb_valentine_1', name: 'Petal Storm', kind: 'ring', pct: 1.35, cd: 8, range: 1, radius: 8, color: 0xffc0d0, vfx: 'quake' },
      { id: 'hb_valentine_2', name: 'Heartstring Shot', kind: 'line', pct: 1.6, cd: 6.5, range: 11, radius: 2.8, color: 0xffd75a, vfx: 'beam' },
    ],
    weak: { name: 'Heart-Rose', desc: 'The ruby heart in the rose on its chest. It opens right after Petal Storm.', mult: WEAK_MULT },
    drop: { baseId: 'hol_valentine_rose', name: 'Eternal Rose', desc: 'A rose that never wilts, plucked from Thornheart. A Valentine Festival trophy.', icon: '🌹', rarity: 'epic' },
    loot: [COINS(20000), STONE(3), SCROLL],
  },
  {
    id: 'hb_spring', eventId: 'spring', name: 'Bloomback, the Eggshell Tortoise', title: 'A huge mossy tortoise that carries a painted golden egg on its back.',
    desc: 'Rolls forward like a boulder and slams the ground with its shell. After the roll the egg on its back cracks open with light: strike the egg.',
    kit: 'eggtortoise', palette: [0x6aa85a, 0xffe08a, 0xffc0e0], scale: 2.4, level: 12, hp: 10600, atk: 66, respawn: 180, spawnOffset: [-27, -25],
    abilities: [
      { id: 'hb_spring_0', name: 'Egg Roll', kind: 'line', pct: 1.6, cd: 6.5, range: 11, radius: 3.4, color: 0xffe08a, vfx: 'charge' },
      { id: 'hb_spring_1', name: 'Shell Quake', kind: 'ring', pct: 1.35, cd: 8, range: 1, radius: 8.5, color: 0x9cff8a, vfx: 'quake' },
      { id: 'hb_spring_2', name: 'Petal Spray', kind: 'cone', pct: 1.45, cd: 5, range: 5.5, radius: 4.8, color: 0xffc0e0, vfx: 'slash' },
    ],
    weak: { name: 'Golden Egg', desc: 'The painted egg on its back. It glows and opens right after Egg Roll.', mult: WEAK_MULT },
    drop: { baseId: 'hol_spring_bloom', name: 'First Blossom Bud', desc: 'A bud that opens at dawn, from Bloomback\'s shell garden. A Spring Awakening trophy.', icon: '🌸', rarity: 'epic' },
    loot: [COINS(21000), STONE(3), SCROLL],
  },
  {
    id: 'hb_founders', eventId: 'founders', name: 'Bellwether, the Banner-Bearer Golem', title: 'A town-wall golem of cut stone with a bronze bell in its chest and a tower banner in its fist.',
    desc: 'Sweeps its banner in a wide arc and hurls anvil blocks. The bronze bell in its chest rings open after Bell Toll: strike the clapper.',
    kit: 'bellgolem', palette: [0x9a8a6a, 0xc9a25a, 0x7ac8ff], scale: 2.6, level: 14, hp: 11200, atk: 72, respawn: 180, spawnOffset: [29, 27],
    abilities: [
      { id: 'hb_founders_0', name: 'Banner Sweep', kind: 'cone', pct: 1.55, cd: 5, range: 6, radius: 4.8, color: 0x7ac8ff, vfx: 'slash' },
      { id: 'hb_founders_1', name: 'Bell Toll', kind: 'ring', pct: 1.4, cd: 8, range: 1, radius: 8.5, color: 0xc9a25a, vfx: 'quake' },
      { id: 'hb_founders_2', name: 'Anvil Toss', kind: 'burst', pct: 1.6, cd: 6.5, range: 11, radius: 4, color: 0xfff0c8, vfx: 'burst' },
    ],
    weak: { name: 'Bronze Clapper', desc: 'The clapper inside the great bell in its chest. It opens right after Bell Toll.', mult: WEAK_MULT },
    drop: { baseId: 'hol_founders_key', name: 'Founder\'s Gate Key', desc: 'A bronze key to the first town gate. A Founders\' Day trophy.', icon: '🗝', rarity: 'epic' },
    loot: [COINS(24000), STONE(4), SCROLL],
  },
  {
    id: 'hb_summer', eventId: 'summer', name: 'Solclaw, the Sunwheel Crab', title: 'A colossal red crab that carries a spinning golden sun wheel on its back.',
    desc: 'Crushes with its claws and rolls a line of scorching surf. The sun wheel spins down after its charge: strike the glowing hub.',
    kit: 'suncrab', palette: [0xff6a3a, 0xffc23a, 0x6ad8ff], scale: 2.35, level: 15, hp: 10400, atk: 76, respawn: 180, spawnOffset: [-21, -33],
    abilities: [
      { id: 'hb_summer_0', name: 'Claw Crush', kind: 'cone', pct: 1.5, cd: 4.8, range: 5.5, radius: 4.6, color: 0xffc23a, vfx: 'slam' },
      { id: 'hb_summer_1', name: 'Scorching Wave', kind: 'line', pct: 1.6, cd: 6.5, range: 12, radius: 3.2, color: 0xff8a3a, vfx: 'beam' },
      { id: 'hb_summer_2', name: 'Tide Whirl', kind: 'ring', pct: 1.35, cd: 8, range: 1, radius: 9, color: 0x6ad8ff, vfx: 'quake' },
    ],
    weak: { name: 'Sun Hub', desc: 'The glowing hub of the sun wheel on its back. It opens right after Scorching Wave.', mult: WEAK_MULT },
    drop: { baseId: 'hol_summer_coral', name: 'Sun Coral Branch', desc: 'Warm coral from the summer reef. A Summer Sun Festival trophy.', icon: '🪸', rarity: 'epic' },
    loot: [COINS(23000), STONE(4), SCROLL],
  },
  {
    id: 'hb_midyear', eventId: 'midyear', name: 'Lanternfall, the Sky-Kite Wyrm', title: 'A long floating wyrm built of paper lanterns, a kite tail trailing below.',
    desc: 'Bursts into lantern flares and coils its ribbon body in a ring. Its center lantern goes dark and opens after Lantern Flare: strike it.',
    kit: 'lanternwyrm', palette: [0x8fe8ff, 0xffd75a, 0xbca8ff], scale: 2.3, level: 13, hp: 9600, atk: 70, respawn: 180, spawnOffset: [33, -21],
    abilities: [
      { id: 'hb_midyear_0', name: 'Lantern Flare', kind: 'burst', pct: 1.55, cd: 6.5, range: 11, radius: 4.2, color: 0xffd75a, vfx: 'burst' },
      { id: 'hb_midyear_1', name: 'Ribbon Coil', kind: 'ring', pct: 1.35, cd: 8, range: 1, radius: 8.5, color: 0x8fe8ff, vfx: 'quake' },
      { id: 'hb_midyear_2', name: 'Kite Dive', kind: 'line', pct: 1.6, cd: 6, range: 11, radius: 3, color: 0xbca8ff, vfx: 'charge' },
    ],
    weak: { name: 'Heart Lantern', desc: 'The big lantern in the middle of its body. It opens right after Lantern Flare.', mult: WEAK_MULT },
    drop: { baseId: 'hol_midyear_lantern', name: 'Festival Sky Lantern', desc: 'A sky lantern that still glows. A Mid-Year Festival trophy.', icon: '🏮', rarity: 'epic' },
    loot: [COINS(22000), STONE(4), SCROLL],
  },
  {
    id: 'hb_starlight', eventId: 'starlight', name: 'Astralyn, the Starfall Jelly', title: 'A floating comet jellyfish with a crown of falling stars and glowing tentacles.',
    desc: 'Rains star bursts and pulses a wide nebula ring. Its comet core dims and opens after Nebula Pulse: strike the core under its bell.',
    kit: 'starjelly', palette: [0xbca8ff, 0x8fe8ff, 0xfff2a8], scale: 2.4, level: 14, hp: 9400, atk: 74, respawn: 180, spawnOffset: [-32, 23],
    abilities: [
      { id: 'hb_starlight_0', name: 'Star Shower', kind: 'burst', pct: 1.6, cd: 6.5, range: 12, radius: 4.4, color: 0xfff2a8, vfx: 'burst' },
      { id: 'hb_starlight_1', name: 'Nebula Pulse', kind: 'ring', pct: 1.4, cd: 8, range: 1, radius: 9, color: 0xbca8ff, vfx: 'quake' },
      { id: 'hb_starlight_2', name: 'Comet Tail', kind: 'line', pct: 1.55, cd: 6, range: 11, radius: 3, color: 0x8fe8ff, vfx: 'beam' },
    ],
    weak: { name: 'Comet Core', desc: 'The bright core under its bell. It opens right after Nebula Pulse.', mult: WEAK_MULT },
    drop: { baseId: 'hol_starlight_tear', name: 'Starfall Tear', desc: 'A cooled meteor shard that hums softly. A Starfall Nights trophy.', icon: '🌠', rarity: 'legendary' },
    loot: [COINS(25000), STONE(4), SCROLL],
  },
  {
    id: 'hb_harvest', eventId: 'harvest', name: 'Cornucopia, the Straw-Hat Scarecrow', title: 'A giant scarecrow in a straw hat with a pumpkin head and a pitchfork in one arm.',
    desc: 'Sweeps its pitchfork and spins up a cyclone of wheat. Its chest, woven from corn husks, opens after Wheat Cyclone: strike the glowing grain heart.',
    kit: 'scarecrow', palette: [0xc9a25a, 0xd97a2a, 0xffa83a], scale: 2.55, level: 13, hp: 10000, atk: 70, respawn: 180, spawnOffset: [23, 33],
    abilities: [
      { id: 'hb_harvest_0', name: 'Pitchfork Sweep', kind: 'cone', pct: 1.55, cd: 5, range: 5.5, radius: 4.8, color: 0xffa83a, vfx: 'slash' },
      { id: 'hb_harvest_1', name: 'Wheat Cyclone', kind: 'ring', pct: 1.4, cd: 8, range: 1, radius: 8.5, color: 0xd97a2a, vfx: 'quake' },
      { id: 'hb_harvest_2', name: 'Pitchfork Throw', kind: 'line', pct: 1.6, cd: 6.5, range: 12, radius: 3, color: 0xffe08a, vfx: 'beam' },
    ],
    weak: { name: 'Grain Heart', desc: 'The glowing grain heart in its corn-husk chest. It opens right after Wheat Cyclone.', mult: WEAK_MULT },
    drop: { baseId: 'hol_harvest_corn', name: 'Golden Harvest Sheaf', desc: 'A sheaf of golden wheat that never dries. A Harvest Moon trophy.', icon: '🌾', rarity: 'epic' },
    loot: [COINS(23000), STONE(4), SCROLL],
  },
  {
    id: 'hb_halloween', eventId: 'halloween', name: 'Hollow, the Great Jack-o\'-Lantern', title: 'An enormous carved pumpkin on root legs, with a candle flame burning inside its open lid.',
    desc: 'Snaps with vine arms and rolls at the hero like a boulder. After the roll its lid flies open: strike the candle flame.',
    kit: 'jackolantern', palette: [0xff8a2a, 0x4a2a5a, 0x9cff6a], scale: 2.5, level: 14, hp: 9900, atk: 72, respawn: 180, spawnOffset: [-25, 29],
    abilities: [
      { id: 'hb_halloween_0', name: 'Candle Flare', kind: 'burst', pct: 1.6, cd: 6.5, range: 11, radius: 4.2, color: 0x9cff6a, vfx: 'burst' },
      { id: 'hb_halloween_1', name: 'Vine Snare', kind: 'cone', pct: 1.5, cd: 5, range: 6, radius: 4.6, color: 0x4a2a5a, vfx: 'slash' },
      { id: 'hb_halloween_2', name: 'Pumpkin Roll', kind: 'line', pct: 1.65, cd: 6.5, range: 12, radius: 3.6, color: 0xff8a2a, vfx: 'charge' },
    ],
    weak: { name: 'Candle Flame', desc: 'The flame under its lid. It opens right after Pumpkin Roll.', mult: WEAK_MULT },
    drop: { baseId: 'hol_halloween_candle', name: 'Ghostlight Candle', desc: 'A green candle that burns cold. A Halloween Haunt trophy.', icon: '🕯', rarity: 'epic' },
    loot: [COINS(24000), STONE(4), SCROLL],
  },
  {
    id: 'hb_firstfrost', eventId: 'firstfrost', name: 'Rimeclaw, the Frost Wolf', title: 'A huge white wolf with icicles along its back and frozen blue eyes.',
    desc: 'Leaps in a straight pounce and howls a freezing ring. Its frost tail tip cracks open after Frost Howl: strike the ice on its tail.',
    kit: 'frostwolf', palette: [0xbfe6ff, 0xffffff, 0x7a9cff], scale: 2.5, level: 13, hp: 9700, atk: 70, respawn: 180, spawnOffset: [27, -29],
    abilities: [
      { id: 'hb_firstfrost_0', name: 'Rime Fang', kind: 'cone', pct: 1.55, cd: 4.8, range: 5.5, radius: 4.4, color: 0xbfe6ff, vfx: 'slash' },
      { id: 'hb_firstfrost_1', name: 'Frost Howl', kind: 'ring', pct: 1.4, cd: 8, range: 1, radius: 8.5, color: 0x7a9cff, vfx: 'quake' },
      { id: 'hb_firstfrost_2', name: 'Ice Pounce', kind: 'line', pct: 1.65, cd: 6.5, range: 11, radius: 3, color: 0xffffff, vfx: 'charge' },
    ],
    weak: { name: 'Frost Tail Tip', desc: 'The ice crystal on its tail tip. It opens right after Frost Howl.', mult: WEAK_MULT },
    drop: { baseId: 'hol_firstfrost_pelt', name: 'Rime Wolf Pelt', desc: 'A pelt that never warms, from the first frost wolf. A First Frost Fair trophy.', icon: '❄', rarity: 'epic' },
    loot: [COINS(22000), STONE(4), SCROLL],
  },
];

const byId = new Map<string, HolidayBossDef>(HOLIDAY_BOSSES.map((b) => [b.id, b]));
const byEvent = new Map<string, HolidayBossDef>(HOLIDAY_BOSSES.map((b) => [b.eventId, b]));

export function holidayBossById(id: string | null | undefined): HolidayBossDef | null { return (id && byId.get(id)) || null; }
export function holidayBossForEvent(eventId: string | null | undefined): HolidayBossDef | null { return (eventId && byEvent.get(eventId)) || null; }

/** Stats for a holiday boss on a continent (continent 0 uses the base numbers, higher continents scale up like world bosses do). */
export function holidayBossStats(def: HolidayBossDef, continent: number): { level: number; hp: number; atk: number; xp: number } {
  const c = Math.max(0, Math.min(8, Math.floor(continent)));
  return {
    level: def.level + c * 15,
    hp: Math.round(def.hp * (1 + c * 0.85)),
    atk: Math.round(def.atk * (1 + c * 0.6)),
    xp: Math.round((220 + (def.level + c * 15) * 32) * 14),
  };
}

/** True when every event has exactly one boss and every boss points back at its event. */
export function holidayBossesConsistent(): boolean {
  for (const e of EVENTS) { const b = byEvent.get(e.id); if (!b || b.id !== e.boss) return false; }
  for (const b of HOLIDAY_BOSSES) { const e = EVENTS.find((x) => x.id === b.eventId); if (!e || e.boss !== b.id) return false; }
  return byId.size === HOLIDAY_BOSSES.length && byEvent.size === HOLIDAY_BOSSES.length;
}
