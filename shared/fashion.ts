// Premium fashion sets. Each outfit re-colors the hero armor kit and adds a faint, modest glow.
export interface FashionDef {
  id: string;
  name: string;
  tagline: string;
  desc: string;
  priceUsd: number; // cents
  icon: string;
  colors: { primary: number; trim: number; dark: number; cloth: number; accent: number; gem: number; glow: number };
  glowStrength: number; // intentionally low: faint and modest
  sparkle: 'aurora' | 'gold' | 'ember' | 'leaf' | 'star' | 'mist';
}

export const FASHION_SETS: FashionDef[] = [
  {
    id: 'fash_aurora', name: 'Aurora Wayfarer', tagline: 'Rime silver with a quiet aurora gleam',
    desc: 'Pale silver plate, deep fjord-blue cloth and a soft blue-green glow that drifts around the shoulders.',
    priceUsd: 1500, icon: '🌌', glowStrength: 0.38, sparkle: 'aurora',
    colors: { primary: 0xdfeaf5, trim: 0x6a9ac8, dark: 0x283a54, cloth: 0x163a5e, accent: 0xc8f0ff, gem: 0x7fe8ff, glow: 0x8fe0ff }
  },
  {
    id: 'fash_dawn', name: 'Gilded Dawn', tagline: 'Warm white gold with a faint sunlit halo',
    desc: 'Ivory-gold plate with sun-bronze trim and a soft warm light that rests on every edge.',
    priceUsd: 1500, icon: '🌅', glowStrength: 0.36, sparkle: 'gold',
    colors: { primary: 0xffe6a8, trim: 0xb07a34, dark: 0x4a3620, cloth: 0x8a3a2a, accent: 0xfff6d8, gem: 0xffd27a, glow: 0xffdc8a }
  },
  {
    id: 'fash_emberwake', name: 'Emberwake Regalia', tagline: 'Blackened steel with low ember light',
    desc: 'Charred dark plate, crimson cloth and slow glowing embers that crawl along the inlays.',
    priceUsd: 1500, icon: '🔥', glowStrength: 0.4, sparkle: 'ember',
    colors: { primary: 0x5a4040, trim: 0xb8562a, dark: 0x1c1414, cloth: 0x6a1a1e, accent: 0xffb070, gem: 0xff5a2a, glow: 0xff7a3a }
  },
  {
    id: 'fash_sylvan', name: 'Sylvan Oath', tagline: 'Bronze bark plate with drifting leaf light',
    desc: 'Moss-bronze armor, deep forest cloth and faint green motes that drift from the pauldrons.',
    priceUsd: 1500, icon: '🌿', glowStrength: 0.36, sparkle: 'leaf',
    colors: { primary: 0xb8965a, trim: 0x4a7a3a, dark: 0x242e1c, cloth: 0x1f4a2c, accent: 0xe0ffb0, gem: 0x9cff6a, glow: 0xa8ff8a }
  },
  {
    id: 'fash_starweave', name: 'Starweave Nomad', tagline: 'Violet starlight with tiny fixed stars',
    desc: 'Midnight violet plate with pale gold trim and a faint galaxy shimmer across the cape.',
    priceUsd: 1500, icon: '✨', glowStrength: 0.42, sparkle: 'star',
    colors: { primary: 0x8a7ad8, trim: 0xd8b860, dark: 0x221a44, cloth: 0x2e2260, accent: 0xf0e6ff, gem: 0xc8a8ff, glow: 0xbca8ff }
  },
  {
    id: 'fash_tidecaller', name: 'Tidecaller Regalia', tagline: 'Sea-silver plate with cool mist glow',
    desc: 'Brushed sea-silver plate, teal cloth and a thin drifting mist that glows faintly around the greaves.',
    priceUsd: 1500, icon: '🌊', glowStrength: 0.35, sparkle: 'mist',
    colors: { primary: 0xa8c8d8, trim: 0x4a8a9a, dark: 0x1e3640, cloth: 0x143e4a, accent: 0xd8f8ff, gem: 0x6ae0d0, glow: 0x8ae8e0 }
  }
];

export function findFashion(id: string | null | undefined): FashionDef | undefined {
  return FASHION_SETS.find((f) => f.id === id);
}

// Premium shop item types.
export type PremiumKind = 'pet' | 'mount' | 'fashion';
export interface PremiumProduct {
  id: string;
  kind: PremiumKind;
  name: string;
  desc: string;
  priceUsd: number;
  icon: string;
}
export const PREMIUM_PRICES = { pet: 1000, mount: 2500, fashion: 1500 } as const;
