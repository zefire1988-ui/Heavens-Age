// Premium pickup pets and mounts. Sold in the premium shop through Polar Checkout (or demo mode when no keys are set).
export interface PetDef {
  id: string;
  name: string;
  species: string;
  desc: string;
  priceUsd: number; // cents
  icon: string;
  body: 'fox' | 'owl' | 'drake' | 'wisp' | 'sprite' | 'wolf' | 'cat' | 'beetle' | 'manta' | 'phoenix';
  palette: [number, number, number];
  scale: number;
  pickRadius: number;
  glow: number;
}

export interface MountDef {
  id: string;
  name: string;
  species: string;
  desc: string;
  priceUsd: number; // cents
  icon: string;
  body: 'steed' | 'raptor' | 'gryphon' | 'strider' | 'kirin';
  palette: [number, number, number];
  scale: number;
  speedMph: number;
}

export const MOUNT_SPEED_MPH = 50;
export const MOUNT_SPEED_MPS = MOUNT_SPEED_MPH * 0.44704; // 22.352 m/s = 80.467 km/h

export const PETS: PetDef[] = [
  { id: 'pet_gilded_fox', name: 'Gilded Fox Kit', species: 'Fox spirit', desc: 'A gold-plated fox kit with a white-tipped brush. It snatches loot with playful pounces.', priceUsd: 1000, icon: '🦊', body: 'fox', palette: [0xffc23a, 0x8a5a22, 0xfff3d6], scale: 0.62, pickRadius: 12, glow: 0xffd24a },
  { id: 'pet_rime_owl', name: 'Rime Owl', species: 'Frost bird', desc: 'A round white owl with icy blue eyes. It glides silently over the snow and brings back every drop.', priceUsd: 1000, icon: '🦉', body: 'owl', palette: [0xe8f4ff, 0x5a94c8, 0x8fd8ff], scale: 0.6, pickRadius: 13, glow: 0x9ad8ff },
  { id: 'pet_ember_drake', name: 'Ember Drake', species: 'Hatchling dragon', desc: 'A tiny red drake with molten gold horns. Its warm belly glow lights the way to rare loot.', priceUsd: 1000, icon: '🐉', body: 'drake', palette: [0xc23a1e, 0xffc23a, 0xff6a2a], scale: 0.7, pickRadius: 14, glow: 0xff6a2a },
  { id: 'pet_aether_wisp', name: 'Aether Wisp', species: 'Star wisp', desc: 'A floating violet spark wrapped in a tiny gold ring. It hums when treasure is near.', priceUsd: 1000, icon: '✨', body: 'wisp', palette: [0x8a5cff, 0xe0b0ff, 0xffd24a], scale: 0.55, pickRadius: 15, glow: 0xb46aff },
  { id: 'pet_snow_sprite', name: 'Snow Sprite', species: 'Ice sprite', desc: 'A little guardian made of snow crystal and blue light. It skates across the ground on a ribbon of frost.', priceUsd: 1000, icon: '❄', body: 'sprite', palette: [0xf4f9ff, 0x8fd8ff, 0x4a88c8], scale: 0.58, pickRadius: 13, glow: 0xbfe8ff },
  { id: 'pet_fjord_pup', name: 'Fjord Pup', species: 'Wolf cub', desc: 'A sturdy grey-blue pup with gold ear rings. It trots at your heel and never misses a coin.', priceUsd: 1000, icon: '🐺', body: 'wolf', palette: [0x6a7f96, 0xdfeaf5, 0xffc23a], scale: 0.7, pickRadius: 12, glow: 0x9ad8ff },
  { id: 'pet_rune_cat', name: 'Rune Cat', species: 'Rune feline', desc: 'A sleek dark-gold cat with glowing rune markings and bright gold eyes.', priceUsd: 1000, icon: '🐈', body: 'cat', palette: [0x3a2c22, 0xffc23a, 0xffe08a], scale: 0.56, pickRadius: 11, glow: 0xffc83a },
  { id: 'pet_moss_beetle', name: 'Moss Beetle', species: 'Forest beetle', desc: 'A mossy green beetle with a bronze shell and amber horns. It trundles after you with loot on its back.', priceUsd: 1000, icon: '🪲', body: 'beetle', palette: [0x3f7a3a, 0xbf8a3a, 0xa8ff6a], scale: 0.62, pickRadius: 10, glow: 0x9cff6a },
  { id: 'pet_star_manta', name: 'Star Manta', species: 'Sky manta', desc: 'A graceful violet manta that swims through the air, trailing stardust and scooping up distant loot.', priceUsd: 1000, icon: '🌠', body: 'manta', palette: [0x5a4ab0, 0xe0d0ff, 0x8fe8ff], scale: 0.8, pickRadius: 16, glow: 0xc8b8ff },
  { id: 'pet_mini_phoenix', name: 'Mini Phoenix', species: 'Solar bird', desc: 'A gold-and-crimson phoenix chick with a crest of living flame. Its wings scatter glowing feathers.', priceUsd: 1000, icon: '🔥', body: 'phoenix', palette: [0xffc23a, 0xd23a1e, 0xfff0a0], scale: 0.62, pickRadius: 15, glow: 0xffb040 }
];

export const MOUNTS: MountDef[] = [
  { id: 'mount_frostmane', name: 'Frostmane Steed', species: 'Armored rime horse', desc: 'A huge white stallion in gilded plate armor with an icy blue mane. Its hooves leave frost and gold sparks.', priceUsd: 2500, icon: '🐎', body: 'steed', palette: [0xf0f6ff, 0xffc23a, 0x8fd8ff], scale: 1.0, speedMph: 50 },
  { id: 'mount_emberclaw', name: 'Emberclaw Raptor', species: 'Ashen war raptor', desc: 'A feathered crimson raptor with a bronze saddle and burning gold talons.', priceUsd: 2500, icon: '🦖', body: 'raptor', palette: [0xb8341e, 0xffc23a, 0xff7a2a], scale: 1.05, speedMph: 50 },
  { id: 'mount_stormwing', name: 'Stormwing Gryphon', species: 'Storm gryphon', desc: 'A proud gryphon with cobalt feathers, gold battle armor and a lightning-blue crest.', priceUsd: 2500, icon: '🦅', body: 'gryphon', palette: [0x5a8ac8, 0xffc23a, 0xeaf6ff], scale: 1.1, speedMph: 50 },
  { id: 'mount_dune_strider', name: 'Dune Strider', species: 'Saddle lizard', desc: 'A long-legged golden sand strider with striped bronze scales and bright amber eyes.', priceUsd: 2500, icon: '🦎', body: 'strider', palette: [0xd2a35a, 0xffc23a, 0x8a5a22], scale: 1.0, speedMph: 50 },
  { id: 'mount_astral_kirin', name: 'Astral Kirin', species: 'Star kirin', desc: 'A radiant kirin of violet starlight with a flowing white mane, gold scales and a crystal horn.', priceUsd: 2500, icon: '🦄', body: 'kirin', palette: [0x8a78e0, 0xffe08a, 0xf4ecff], scale: 1.05, speedMph: 50 }
];

export function findPet(id: string | null | undefined): PetDef | undefined { return PETS.find((p) => p.id === id); }
export function findMount(id: string | null | undefined): MountDef | undefined { return MOUNTS.find((m) => m.id === id); }
