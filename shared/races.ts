// Playable races for Heavens Age. Human is the first and default race. Race is a label and a colour accent on the
// character card; the three newer races (Starlit, Vashkari, Cairnfolk) also carry a light head look set in raceLook.
export type RaceId = 'human' | 'stonekin' | 'frostborn' | 'skyborn' | 'starlit' | 'vashkari' | 'cairnfolk';

export interface RaceDef { id: RaceId; name: string; home: string; desc: string; accent: string; }

export const RACES: RaceDef[] = [
  { id: 'human', name: 'Human', home: "Titan's Spine", desc: 'People of Hearthvale and the north road. Steady, quick to learn, at home in every class.', accent: '#ffcf5a' },
  { id: 'stonekin', name: 'Stonekin', home: 'Cinderhold', desc: 'Deep folk of the forge cities. Broad shoulders and a long memory for stone and steel.', accent: '#e58a52' },
  { id: 'frostborn', name: 'Frostborn', home: 'Icehold', desc: 'Children of the glacier. Pale-eyed and patient, bred for long winters and hard climbs.', accent: '#8fd8ff' },
  { id: 'skyborn', name: 'Skyborn', home: 'Stormharbor', desc: 'Wanderers of the cliff citadels. Sailors and star-readers who listen to the high wind.', accent: '#b9a2ff' },
  { id: 'starlit', name: 'Starlit', home: 'Starfall Terrace', desc: 'Born under the open night sky. Silver-blue skin and fine star specks on cheek and neck; quiet watchers who keep the old star-lore.', accent: '#a9c8ff' },
  { id: 'vashkari', name: 'Vashkari', home: 'Emberdeep', desc: 'Kin of the warm red canyons. Bronze-red skin, swept ears and dark brow ridges; proud riders and ember-smiths.', accent: '#ff8a6b' },
  { id: 'cairnfolk', name: 'Cairnfolk', home: 'Greycairn', desc: 'Keepers of the old stone cairns. Grey skin flecked like granite and a carved brow band worn by every adult of the holds.', accent: '#b8c4b8' }
];

export const DEFAULT_RACE: RaceId = 'human';

/** Race by id, with the human race as the fallback for old saves and bad input. */
export function raceById(id: unknown): RaceDef {
  return RACES.find((r) => r.id === id) ?? RACES[0];
}
