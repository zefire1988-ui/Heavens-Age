// Class looks: one distinct design for each of the 15 Heavens Age classes (5 lines x 3 tiers).
// Pure data (no three.js import), shared by the hero rig, the material factory and the ?classes=1 gallery.
// Every look wears modern streetwear as armor: the clothes themselves carry the armor work (quilted panels, slim
// gold-and-bronze trim, a flat class emblem and gem, small leg guards). Each line keeps its own palette; each tier adds
// richer layers (cowl, capelet, long coat, headgear).
import { JOB_LINES } from '../../shared/constants';

export type WeaponKind =
  | 'vow' | 'twin' | 'sunblade' | 'crook' | 'fork' | 'sunstaff' | 'longbow' | 'eaglebow' | 'grovebow'
  | 'cross' | 'glaive' | 'scythe' | 'lantern' | 'fang' | 'armillary';
export type PauldronKind = 'large' | 'slim' | 'spiked' | 'winged' | 'none';
export type MantleKind = 'fur' | 'cloth' | 'collar' | 'leaf' | 'hood' | 'none';
export type HeadKind = 'circlet' | 'crown' | 'hood' | 'antlers' | 'tiara' | 'none';
export type CapeKind = 'full' | 'short' | 'none';

export interface LookColors {
  primary: number; trim: number; dark: number; cloth: number; gem: number; glow: number; accent: number; hair: number;
}

export interface ClassLook {
  /** Class id (matches JOB_LINES tiers[].id). */
  id: string;
  name: string;
  lineId: string | null;
  lineName: string;
  /** 0, 1 or 2 (first, second, final form). */
  tier: number;
  /** One line for the gallery name plate. */
  blurb: string;
  /** Card background gradient: [light centre, deep edge]. */
  bg: [string, string];
  colors: LookColors;
  weapon: WeaponKind;
  /** Portrait turn: 'fist' blades turn side-on; 'carry' staffs and bows turn 3/4. Every weapon sits in a fist. */
  grip: 'fist' | 'carry';
  robe: boolean;
  /** Legacy silhouette tag (gallery data and tests); no bulky pauldrons are built any more — the shoulder armor is the slim yoke trim on the sleeve. */
  pauldron: PauldronKind;
  mantle: MantleKind;
  head: HeadKind;
  cape: CapeKind;
  /** The shield item can be equipped on this class (mercenary and priest lines). */
  shield: boolean;
}

interface Seed {
  id: string; name: string; blurb: string; bg: [string, string];
  colors: LookColors; weapon: WeaponKind; grip: 'fist' | 'carry'; robe: boolean;
  /** Legacy silhouette tag (gallery data and tests); no bulky pauldrons are built any more — the shoulder armor is the slim yoke trim on the sleeve. */
  pauldron: PauldronKind; mantle: MantleKind; head: HeadKind; cape: CapeKind;
}

const SEEDS: Record<string, Seed> = {
  // ---------------------------------------------------------------- Mercenary line (gold steel and navy cloth)
  mercenary: {
    id: 'mercenary', name: 'Mercenary', blurb: 'Teal hooded bomber · gold trim · beanie · greatsword',
    bg: ['#2fa6c4', '#0b2233'],
    colors: { primary: 0xffc23a, trim: 0xc98a3a, dark: 0x2f3744, cloth: 0x2ab4d2, gem: 0x3ce6d6, glow: 0x9af0ff, accent: 0xfff1d6, hair: 0x1c2436 },
    weapon: 'vow', grip: 'fist', robe: false, pauldron: 'none', mantle: 'none', head: 'none', cape: 'none',
  },
  blademaster: {
    id: 'blademaster', name: 'BladeMaster', blurb: 'Crimson hooded bomber · capelet · twin fang blades',
    bg: ['#a3262a', '#3a0a10'],
    colors: { primary: 0xe8a03a, trim: 0x9a3a1a, dark: 0x3a1c14, cloth: 0x6a1220, gem: 0xff7a2a, glow: 0xff9a3a, accent: 0xffc078, hair: 0x3a2a22 },
    weapon: 'twin', grip: 'fist', robe: false, pauldron: 'spiked', mantle: 'cloth', head: 'none', cape: 'short',
  },
  master_swordsman: {
    id: 'master_swordsman', name: 'Master Swordsman', blurb: 'Royal long coat · crown · full cape · twin sun blades',
    bg: ['#c08a2a', '#4a2c08'],
    colors: { primary: 0xffe08a, trim: 0xb98a3a, dark: 0x5a4426, cloth: 0x243a6a, gem: 0xfff0b0, glow: 0xfff2c0, accent: 0xfffbe8, hair: 0xe8e2d0 },
    weapon: 'sunblade', grip: 'fist', robe: false, pauldron: 'large', mantle: 'cloth', head: 'crown', cape: 'full',
  },
  // ---------------------------------------------------------------- Magician line (crimson cloth and gold)
  magician: {
    id: 'magician', name: 'Magician', blurb: 'Crimson long coat · high collar · ember crook staff',
    bg: ['#c2301e', '#3a0a10'],
    colors: { primary: 0xd9a520, trim: 0x7a1526, dark: 0x3a0c14, cloth: 0x8a1424, gem: 0xff6a2a, glow: 0xff5a2a, accent: 0xffd28a, hair: 0x2a1a14 },
    weapon: 'crook', grip: 'carry', robe: true, pauldron: 'slim', mantle: 'collar', head: 'none', cape: 'none',
  },
  elemental_keeper: {
    id: 'elemental_keeper', name: 'Elemental Keeper', blurb: 'Plum long coat · storm capelet · tiara · polearm',
    bg: ['#a03050', '#2a0c26'],
    colors: { primary: 0xd9a520, trim: 0x8a2a1a, dark: 0x2a1420, cloth: 0x5a1a4a, gem: 0xffb040, glow: 0xffa040, accent: 0xffe0a8, hair: 0x4a2a2a },
    weapon: 'fork', grip: 'carry', robe: true, pauldron: 'slim', mantle: 'cloth', head: 'tiara', cape: 'short',
  },
  ascended_druid: {
    id: 'ascended_druid', name: 'Ascended Druid', blurb: 'Sun-gold long coat · leaf capelet · antlers · staff',
    bg: ['#e0a030', '#5a2008'],
    colors: { primary: 0xffcf5a, trim: 0x8a5a1a, dark: 0x3a2a10, cloth: 0x7a2418, gem: 0xffe08a, glow: 0xffd86a, accent: 0xfff2c0, hair: 0xd8b060 },
    weapon: 'sunstaff', grip: 'carry', robe: true, pauldron: 'none', mantle: 'leaf', head: 'antlers', cape: 'none',
  },
  // ---------------------------------------------------------------- Archer line (bronze and forest green)
  archer: {
    id: 'archer', name: 'Archer', blurb: 'Forest-green hooded jacket · bronze longbow',
    bg: ['#3a7a3a', '#0c2412'],
    colors: { primary: 0xbf8a3a, trim: 0x2f6b3a, dark: 0x1f3320, cloth: 0x1f4a2c, gem: 0x9cff6a, glow: 0x7dff6a, accent: 0xe8d9a8, hair: 0x6a4a2a },
    weapon: 'longbow', grip: 'carry', robe: false, pauldron: 'slim', mantle: 'hood', head: 'hood', cape: 'short',
  },
  ranger: {
    id: 'ranger', name: 'Ranger', blurb: 'Leaf-green jacket · capelet · eagle-wing bow',
    bg: ['#2a6a3a', '#0a1e14'],
    colors: { primary: 0xc89a4a, trim: 0x3a5a2a, dark: 0x1a2a1c, cloth: 0x244a2a, gem: 0xb0ff70, glow: 0x8aff6a, accent: 0xf0e6b8, hair: 0x3a2a1a },
    weapon: 'eaglebow', grip: 'carry', robe: false, pauldron: 'slim', mantle: 'leaf', head: 'none', cape: 'short',
  },
  grove_keeper: {
    id: 'grove_keeper', name: 'Grove Keeper', blurb: 'Moss long coat · leaf cape · antlers · wood bow',
    bg: ['#5a9a3a', '#12301a'],
    colors: { primary: 0xd8b85a, trim: 0x4a7a3a, dark: 0x22301a, cloth: 0x1a4a2a, gem: 0xc8ff8a, glow: 0xc8ff8a, accent: 0xf8f0c8, hair: 0x7a8a5a },
    weapon: 'grovebow', grip: 'carry', robe: false, pauldron: 'none', mantle: 'leaf', head: 'antlers', cape: 'full',
  },
  // ---------------------------------------------------------------- Priest line (white gold and ice blue)
  priest: {
    id: 'priest', name: 'Priest', blurb: 'White long coat · collar capelet · sun-cross scepter',
    bg: ['#dfeaf8', '#5a7aa0'],
    colors: { primary: 0xf2e8c8, trim: 0xbfd8f0, dark: 0x6a7f9a, cloth: 0xd6e6f6, gem: 0x8fd8ff, glow: 0xbfe8ff, accent: 0xffffff, hair: 0xe8e0c8 },
    weapon: 'cross', grip: 'carry', robe: true, pauldron: 'slim', mantle: 'cloth', head: 'none', cape: 'none',
  },
  caelum: {
    id: 'caelum', name: 'Caelum', blurb: 'Sky-blue long coat · tiara · cape · winged glaive',
    bg: ['#a8d0f0', '#2a5688'],
    colors: { primary: 0xf8f0d8, trim: 0xd8b860, dark: 0x6a7f9a, cloth: 0xa8c8e8, gem: 0xa0e0ff, glow: 0xd8f2ff, accent: 0xffffff, hair: 0xf0e8d0 },
    weapon: 'glaive', grip: 'carry', robe: true, pauldron: 'winged', mantle: 'cloth', head: 'tiara', cape: 'short',
  },
  noctis: {
    id: 'noctis', name: 'Noctis', blurb: 'Midnight long coat · hood · full cape · scythe',
    bg: ['#3a4a8a', '#080c22'],
    colors: { primary: 0xcfd6e8, trim: 0x5a6a9a, dark: 0x141c34, cloth: 0x1a2448, gem: 0xa8c8ff, glow: 0xa8c8ff, accent: 0xe8f0ff, hair: 0x2a3050 },
    weapon: 'scythe', grip: 'carry', robe: true, pauldron: 'spiked', mantle: 'collar', head: 'hood', cape: 'full',
  },
  // ---------------------------------------------------------------- Summoner line (violet and gold)
  summoner: {
    id: 'summoner', name: 'Summoner', blurb: 'Violet long coat · gold trim · soul-lantern staff',
    bg: ['#7a3ab0', '#220c3c'],
    colors: { primary: 0xe0b040, trim: 0x5a2a8a, dark: 0x2e1448, cloth: 0x3a1a5e, gem: 0xb060ff, glow: 0xb46aff, accent: 0xe8c8ff, hair: 0xd8d0e8 },
    weapon: 'lantern', grip: 'carry', robe: true, pauldron: 'slim', mantle: 'cloth', head: 'none', cape: 'none',
  },
  beastmaster: {
    id: 'beastmaster', name: 'Beastmaster', blurb: 'Plum bomber · fur collar · antlers · fang totem',
    bg: ['#8a4a6a', '#2a1024'],
    colors: { primary: 0xe8b850, trim: 0x6a3a2a, dark: 0x2a1a20, cloth: 0x4a2a4a, gem: 0xc07aff, glow: 0xc07aff, accent: 0xf0d8b0, hair: 0x3a2a2a },
    weapon: 'fang', grip: 'carry', robe: false, pauldron: 'spiked', mantle: 'fur', head: 'antlers', cape: 'short',
  },
  celestial_herder: {
    id: 'celestial_herder', name: 'Celestial Herder', blurb: 'Star-violet long coat · tiara · cape · armillary staff',
    bg: ['#a86ae0', '#1e0e44'],
    colors: { primary: 0xf0c860, trim: 0x8a6ad0, dark: 0x2a1a4a, cloth: 0x5a3a9a, gem: 0xf0c8ff, glow: 0xf0c8ff, accent: 0xfff0ff, hair: 0xf0e0ff },
    weapon: 'armillary', grip: 'carry', robe: true, pauldron: 'none', mantle: 'cloth', head: 'tiara', cape: 'full',
  },
};

/** All 15 class looks in gallery order: line by line, tier 0 to tier 2. */
export const CLASS_LOOKS: ClassLook[] = [];
for (const line of JOB_LINES) {
  for (let t = 0; t < 3; t++) {
    const id = line.tiers[t].id;
    const s = SEEDS[id];
    if (!s) continue;
    CLASS_LOOKS.push({
      ...s, name: line.tiers[t].name, lineId: line.id, lineName: line.name, tier: t,
      shield: line.id === 'mercenary' || line.id === 'priest'
    });
  }
}

const LOOK_BY_ID = new Map(CLASS_LOOKS.map((l) => [l.id, l]));
/** Fallback look for the starter Adventurer and for unknown class ids: the light skater armor look — teal hooded
 *  jacket, cream rib trim, bright gold light armor pieces (shoulder caps, chest plate, bracers, greaves), slate joggers,
 *  chunky cream-soled sneakers and a knitted beanie; the ring-guard greatsword stays in the right fist. */
export const ADVENTURER_LOOK: ClassLook = {
  ...CLASS_LOOKS[0], id: 'adventurer', name: 'Adventurer', lineId: null, lineName: 'Adventurer', tier: 0,
  blurb: 'Light skater armor · teal hooded jacket · beanie · ring-guard greatsword', bg: ['#2fa6c4', '#0b2233'],
  colors: { primary: 0xffc23a, trim: 0xc98a3a, dark: 0x2f3744, cloth: 0x2ab4d2, gem: 0x3ce6d6, glow: 0x9af0ff, accent: 0xfff1d6, hair: 0x1c2436 },
  pauldron: 'none', mantle: 'none', head: 'none', cape: 'none',
  shield: true,
};

/** Look for a class id (tier id such as 'blademaster'). */
export function lookById(id: string | null): ClassLook {
  return (id && LOOK_BY_ID.get(id)) || ADVENTURER_LOOK;
}
/** Look for a line and tier index (0 = first form, 1 = second form, 2 = final form). */
export function classLookFor(lineId: string | null, tier: number): ClassLook {
  const line = JOB_LINES.find((l) => l.id === lineId);
  if (!line) return ADVENTURER_LOOK;
  const t = Math.max(0, Math.min(2, Math.round(Number(tier) || 0)));
  return LOOK_BY_ID.get(line.tiers[t].id) ?? ADVENTURER_LOOK;
}
/** CSS background for a card: radial light centre on the class colour, dark edge. */
export function cardBackground(look: ClassLook): string {
  return `radial-gradient(120% 90% at 50% 28%, ${look.bg[0]} 0%, ${look.bg[1]} 78%)`;
}
