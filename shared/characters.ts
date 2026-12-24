// Character list helpers shared by the server and the start flow (login -> character -> world).
// Pure functions: no three.js, no DOM, no database.
import { JOB_LINES, TOWN_PLACES, continentCenter, levelFromXp } from './constants';
import { raceById } from './races';

/** 2-18 characters: starts with a letter, then letters, numbers, apostrophe, hyphen or space. */
export const CHARACTER_NAME_RE = /^[A-Za-z][A-Za-z0-9' -]{1,17}$/;

/** Trims, folds runs of spaces and cuts to 18 characters. Does not apply the profanity filter (the server does). */
export function cleanCharacterName(raw: unknown): string {
  return String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 18);
}

export function validCharacterName(name: string): boolean {
  return CHARACTER_NAME_RE.test(String(name ?? '').trim());
}

/** Town name for a save: the nearest town of the continent the hero stands on. */
export function townOf(save: any): string {
  const pos = save?.pos;
  if (!pos || !Number.isFinite(Number(pos.x)) || !Number.isFinite(Number(pos.z))) return TOWN_PLACES[0].name;
  const continent = Number(pos.continent ?? save?.flags?.pos_continent ?? 0);
  const c = continentCenter(continent);
  let best = TOWN_PLACES[0]; let bestD = Infinity;
  for (const t of TOWN_PLACES) {
    if (t.continent !== continent) continue;
    const d = Math.hypot(c.x + t.ox - Number(pos.x), c.z + t.oz - Number(pos.z));
    if (d < bestD) { bestD = d; best = t; }
  }
  return best.name;
}

export interface CharacterSummary {
  id?: number;
  name: string;
  race: string;
  raceName: string;
  lineId: string | null;
  tier: number;
  /** Tier number as shown to the player: 1, 2 or 3. */
  tierNo: number;
  /** Class name for the line and tier (for example "BladeMaster"); "Adventurer" before a class is chosen. */
  className: string;
  level: number;
  town: string;
  playTime: number;
  createdAt: number;
}

/** Card data for one character: name, class name, tier, level, race and town. */
export function characterSummary(save: any, id?: number, createdAt?: number): CharacterSummary {
  const line = JOB_LINES.find((l) => l.id === save?.lineId);
  const tier = Math.max(0, Math.min(2, Math.round(Number(save?.tier) || 0)));
  const tierDef = line?.tiers[tier];
  const race = raceById(save?.race);
  return {
    id, name: String(save?.name ?? 'Adventurer'), race: race.id, raceName: race.name,
    lineId: line?.id ?? null, tier, tierNo: tier + 1, className: tierDef?.name ?? 'Adventurer',
    level: levelFromXp(Math.max(0, Number(save?.xp) || 0)), town: townOf(save),
    playTime: Math.max(0, Number(save?.playTime) || 0), createdAt: Number(createdAt ?? save?.createdAt ?? 0)
  };
}
