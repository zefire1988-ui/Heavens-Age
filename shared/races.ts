// Playable races for Heavens Age. Human is the first and default race. Race is a label and a colour accent on the
// character card; it does not change stats or class looks.
export type RaceId = 'human' | 'stonekin' | 'frostborn' | 'skyborn';

export interface RaceDef { id: RaceId; name: string; home: string; desc: string; accent: string; }

export const RACES: RaceDef[] = [
  { id: 'human', name: 'Human', home: "Titan's Spine", desc: 'People of Hearthvale and the north road. Steady, quick to learn, at home in every class.', accent: '#ffcf5a' },
  { id: 'stonekin', name: 'Stonekin', home: 'Cinderhold', desc: 'Deep folk of the forge cities. Broad shoulders and a long memory for stone and steel.', accent: '#e58a52' },
  { id: 'frostborn', name: 'Frostborn', home: 'Icehold', desc: 'Children of the glacier. Pale-eyed and patient, bred for long winters and hard climbs.', accent: '#8fd8ff' },
  { id: 'skyborn', name: 'Skyborn', home: 'Stormharbor', desc: 'Wanderers of the cliff citadels. Sailors and star-readers who listen to the high wind.', accent: '#b9a2ff' }
];

export const DEFAULT_RACE: RaceId = 'human';

/** Race by id, with the human race as the fallback for old saves and bad input. */
export function raceById(id: unknown): RaceDef {
  return RACES.find((r) => r.id === id) ?? RACES[0];
}
