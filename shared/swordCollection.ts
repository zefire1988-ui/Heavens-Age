// Weapon collection from the picture sheets: 34 swords (cream sheet: 14; dark sheet: 20) plus the grey chopper
// axe from the bottom right of the cream sheet. Shared by the content generator, the GLB builder, the rig loader
// and the tests. Each sword is a normal weapon item (kind 'weapon', slot 'weapon', weaponType 'greatsword');
// the axe is weaponType 'axe'. Every entry has its own GLB under public/models/swords/<id>.glb.

export type SwordRarity = 'common' | 'uncommon' | 'rare' | 'legendary';
export type SwordShape = 'greatsword' | 'straight' | 'curved' | 'thin' | 'cleaver' | 'leaf' | 'crystal' | 'flame' | 'spiked' | 'tech' | 'axe';
export type SwordGuardStyle = 'cross' | 'wing' | 'ring' | 'crystal' | 'flame' | 'coral' | 'socket';
/** Elemental glow family. Each family shares ONE glow material; radiant is Sovereign's Heart's own legendary theme. */
export type SwordElement = 'fire' | 'frost' | 'storm' | 'verdant' | 'shadow' | 'radiant';

export interface SwordDef {
  id: string;
  name: string;
  rarity: SwordRarity;
  level: number;
  sheet: 'cream' | 'dark';
  sheetNo: number;
  shape: SwordShape;
  blade: number;
  edge: number;
  trim: number;
  grip: number;
  gem: number;
  glowEdge?: number;
  glowGem?: number;
  length: number;
  width: number;
  curve: number;
  guard: number;
  guardStyle: SwordGuardStyle;
  spikes?: number;
  runes?: number;
  gems?: number;
  desc: string;
}

const def = (s: SwordDef): SwordDef => s;

export const SWORD_COLLECTION: readonly SwordDef[] = [
  // ---------------- Sheet 1 (cream, 14 swords) ----------------
  def({ id: 'sw_crimson_tide', name: 'Crimson Tide', rarity: 'rare', level: 100, sheet: 'cream', sheetNo: 1, shape: 'flame', blade: 0xc42a56, edge: 0xffa0c0, trim: 0x9fb4d8, grip: 0x6a2a6a, gem: 0x4fd8ff, glowEdge: 0xff6a9a, length: 1.32, width: 0.085, curve: 0.16, guard: 0.22, guardStyle: 'ring', runes: 2, desc: 'A wavy rose-red flame blade with a sky-blue heart gem.' }),
  def({ id: 'sw_thornbone', name: 'Thornbone', rarity: 'common', level: 5, sheet: 'cream', sheetNo: 2, shape: 'spiked', blade: 0xb9bcc4, edge: 0xe8edf4, trim: 0x6b4a35, grip: 0x5a3d2c, gem: 0x9fe8d8, length: 1.38, width: 0.06, curve: 0.02, guard: 0.14, guardStyle: 'cross', spikes: 8, desc: 'A pale silver bone-spine blade wrapped in brown vines.' }),
  def({ id: 'sw_rimeglass', name: 'Rimeglass', rarity: 'uncommon', level: 39, sheet: 'cream', sheetNo: 3, shape: 'crystal', blade: 0xbfecec, edge: 0xf0ffff, trim: 0x79c8ce, grip: 0x6db8c2, gem: 0x9dfcff, glowEdge: 0xaef5ff, glowGem: 0x9dfcff, length: 1.36, width: 0.085, curve: 0.01, guard: 0.30, guardStyle: 'crystal', runes: 2, desc: 'A pale cyan crystal blade with a fan of ice-blue guard spikes.' }),
  def({ id: 'sw_wayfarers_edge', name: "Wayfarer's Edge", rarity: 'common', level: 1, sheet: 'cream', sheetNo: 4, shape: 'straight', blade: 0x6f8aa8, edge: 0xcfe6ff, trim: 0xaab4c2, grip: 0x55524e, gem: 0x6bc6e8, length: 1.22, width: 0.075, curve: 0, guard: 0.22, guardStyle: 'cross', desc: 'A plain blue-steel longsword with a silver crossguard.' }),
  def({ id: 'sw_magma_shard', name: 'Magma Shard', rarity: 'uncommon', level: 45, sheet: 'cream', sheetNo: 5, shape: 'spiked', blade: 0x6a6470, edge: 0xff7fa6, trim: 0x9aa0ad, grip: 0x8a2f42, gem: 0xff5b8f, glowGem: 0xff5b8f, length: 1.30, width: 0.07, curve: 0.07, guard: 0.24, guardStyle: 'wing', spikes: 5, desc: 'A jagged grey shard blade with a glowing rose core gem.' }),
  def({ id: 'sw_sovereigns_heart', name: "Sovereign's Heart", rarity: 'legendary', level: 80, sheet: 'cream', sheetNo: 6, shape: 'greatsword', blade: 0x2d4a9a, edge: 0xff6ab0, trim: 0xe0b03a, grip: 0x3a4a8a, gem: 0xff4f9a, glowEdge: 0xff5aa8, glowGem: 0xff4f9a, length: 1.44, width: 0.105, curve: 0, guard: 0.31, guardStyle: 'wing', runes: 4, gems: 3, desc: 'A gold-and-blue greatsword with a large pink heart gem in its winged guard.' }),
  def({ id: 'sw_verdant_fang', name: 'Verdant Fang', rarity: 'common', level: 25, sheet: 'cream', sheetNo: 7, shape: 'flame', blade: 0xa8bd2f, edge: 0xf1ff8a, trim: 0x6c8f2a, grip: 0x4d4b3a, gem: 0xd6ff4d, length: 1.27, width: 0.075, curve: 0.10, guard: 0.19, guardStyle: 'wing', desc: 'A jagged yellow-green fang blade with gold-green leaves at the guard.' }),
  def({ id: 'sw_voltcleaver', name: 'Voltcleaver', rarity: 'uncommon', level: 42, sheet: 'cream', sheetNo: 8, shape: 'tech', blade: 0x2c7e93, edge: 0x23f0ff, trim: 0x7a5aa8, grip: 0x3a3550, gem: 0x38f4ff, glowEdge: 0x25e8ff, glowGem: 0x38f4ff, length: 1.32, width: 0.085, curve: 0.02, guard: 0.18, guardStyle: 'ring', runes: 3, desc: 'A cyan-edged tech blade over purple-silver machinery.' }),
  def({ id: 'sw_rune_reaver', name: 'Rune Reaver', rarity: 'rare', level: 72, sheet: 'cream', sheetNo: 9, shape: 'cleaver', blade: 0x8d9099, edge: 0xd8dee8, trim: 0x6b4a8f, grip: 0x3e3545, gem: 0xb46cff, glowGem: 0xb46cff, length: 1.30, width: 0.105, curve: 0.01, guard: 0.16, guardStyle: 'ring', runes: 5, desc: 'A broad grey cleaver engraved with violet runes and a plum gem.' }),
  def({ id: 'sw_emberwhip', name: 'Emberwhip', rarity: 'common', level: 15, sheet: 'cream', sheetNo: 10, shape: 'curved', blade: 0xf28a2e, edge: 0xffd18a, trim: 0xd96a1f, grip: 0x5d4a3a, gem: 0xffb347, length: 1.28, width: 0.05, curve: 0.14, guard: 0.15, guardStyle: 'flame', desc: 'A long thin orange curved blade with ember hooks at the guard.' }),
  def({ id: 'sw_coral_thorn', name: 'Coral Thorn', rarity: 'rare', level: 87, sheet: 'cream', sheetNo: 11, shape: 'spiked', blade: 0xbd2d7a, edge: 0xff8ad0, trim: 0x2f9aa8, grip: 0x5a3a4a, gem: 0x6bf0ff, glowGem: 0x6bf0ff, length: 1.30, width: 0.075, curve: 0.05, guard: 0.25, guardStyle: 'coral', spikes: 7, gems: 2, desc: 'A magenta coral-spined sword with teal-gold reef branches at the guard.' }),
  def({ id: 'sw_pale_oath', name: 'Pale Oath', rarity: 'rare', level: 78, sheet: 'cream', sheetNo: 12, shape: 'greatsword', blade: 0xd4d8e0, edge: 0xffffff, trim: 0xaab0bc, grip: 0x555a62, gem: 0xdff6ff, length: 1.37, width: 0.09, curve: 0, guard: 0.30, guardStyle: 'cross', runes: 2, desc: 'A silver-white broadsword with a carved silver guard.' }),
  def({ id: 'sw_tidefyre', name: 'Tidefyre', rarity: 'rare', level: 69, sheet: 'cream', sheetNo: 13, shape: 'flame', blade: 0x1f8f9c, edge: 0xff8a3a, trim: 0xe0662a, grip: 0x4a3a33, gem: 0xffc04a, glowEdge: 0xff7a2a, glowGem: 0xffc04a, length: 1.30, width: 0.07, curve: 0.15, guard: 0.22, guardStyle: 'coral', spikes: 4, desc: 'A teal blade wreathed in orange flame with a dragon-hook guard.' }),
  def({ id: 'sw_rosewind', name: 'Rosewind', rarity: 'common', level: 10, sheet: 'cream', sheetNo: 14, shape: 'thin', blade: 0xd6506a, edge: 0xffc2d2, trim: 0xd9b06b, grip: 0x5b3a4a, gem: 0xff7fa8, length: 1.30, width: 0.04, curve: 0.08, guard: 0.13, guardStyle: 'ring', desc: 'A slender rose-red katana with a small pink guard gem.' }),

  // ---------------- Sheet 2 (dark, 20 swords) ----------------
  def({ id: 'sw_duskfang', name: 'Duskfang', rarity: 'rare', level: 63, sheet: 'dark', sheetNo: 1, shape: 'spiked', blade: 0x5a2c52, edge: 0xff4a5a, trim: 0x3a2438, grip: 0x3b2535, gem: 0xff3850, glowEdge: 0xff4a5a, glowGem: 0xff3850, length: 1.30, width: 0.07, curve: 0.10, guard: 0.22, guardStyle: 'wing', spikes: 6, runes: 3, desc: 'A dark plum serrated blade traced with burning red runes.' }),
  def({ id: 'sw_scarlet_warden', name: 'Scarlet Warden', rarity: 'uncommon', level: 36, sheet: 'dark', sheetNo: 2, shape: 'greatsword', blade: 0x8a8f9a, edge: 0xff5a48, trim: 0xcfd6e0, grip: 0x403d45, gem: 0xff3b2f, glowGem: 0xff3b2f, length: 1.35, width: 0.095, curve: 0, guard: 0.27, guardStyle: 'cross', runes: 3, desc: 'A silver broadsword with red-hot channel runes and a scarlet gem.' }),
  def({ id: 'sw_frostspine', name: 'Frostspine', rarity: 'legendary', level: 90, sheet: 'dark', sheetNo: 3, shape: 'spiked', blade: 0x9fd8f0, edge: 0x7fe8ff, trim: 0xb8c8d8, grip: 0x4a6a86, gem: 0x4fe0ff, glowEdge: 0x6fe4ff, glowGem: 0x4fe0ff, length: 1.42, width: 0.075, curve: 0.01, guard: 0.26, guardStyle: 'crystal', spikes: 9, runes: 2, desc: 'An icy blue greatsword with frost spikes along the spine and a glacial jewel.' }),
  def({ id: 'sw_violet_pyre', name: 'Violet Pyre', rarity: 'rare', level: 66, sheet: 'dark', sheetNo: 4, shape: 'flame', blade: 0xb23b52, edge: 0xffb04a, trim: 0x5f2f7a, grip: 0x4a2a60, gem: 0xff8a3d, glowEdge: 0xff8a3d, length: 1.29, width: 0.05, curve: 0.06, guard: 0.24, guardStyle: 'flame', runes: 2, desc: 'A narrow red-violet blade under a purple antler guard.' }),
  def({ id: 'sw_gloomsteel', name: 'Gloomsteel', rarity: 'uncommon', level: 57, sheet: 'dark', sheetNo: 5, shape: 'greatsword', blade: 0x4b4d57, edge: 0xc7ccd6, trim: 0xd9a441, grip: 0x2f3037, gem: 0xffc24d, length: 1.33, width: 0.08, curve: 0, guard: 0.20, guardStyle: 'ring', runes: 2, desc: 'A dark grey broad blade with a gold ring guard.' }),
  def({ id: 'sw_emberlight', name: 'Emberlight', rarity: 'common', level: 30, sheet: 'dark', sheetNo: 6, shape: 'straight', blade: 0xf0a23a, edge: 0xffe3a0, trim: 0xe4b85a, grip: 0x7b4a2a, gem: 0xffc24d, glowEdge: 0xffd18a, length: 1.30, width: 0.055, curve: 0, guard: 0.18, guardStyle: 'flame', desc: 'A slender gold-orange sword with a coral-flame guard.' }),
  def({ id: 'sw_seaglass', name: 'Seaglass', rarity: 'common', level: 20, sheet: 'dark', sheetNo: 7, shape: 'thin', blade: 0x3daaa8, edge: 0xc8fff2, trim: 0x2f6f7a, grip: 0x31535c, gem: 0x66ffe0, glowGem: 0x66ffe0, length: 1.25, width: 0.05, curve: 0.02, guard: 0.16, guardStyle: 'ring', desc: 'A teal glass blade with a spiral-wrapped guard.' }),
  def({ id: 'sw_starspike', name: 'Starspike', rarity: 'rare', level: 93, sheet: 'dark', sheetNo: 8, shape: 'crystal', blade: 0x9bb4d0, edge: 0xf0f8ff, trim: 0xd9a441, grip: 0x3a4a62, gem: 0xff5a6a, glowGem: 0xff5a6a, length: 1.37, width: 0.06, curve: 0.01, guard: 0.25, guardStyle: 'wing', runes: 2, desc: 'A pale blue spear-point blade with a gold guard and red gem.' }),
  def({ id: 'sw_gilded_ray', name: 'Gilded Ray', rarity: 'uncommon', level: 33, sheet: 'dark', sheetNo: 9, shape: 'flame', blade: 0x9ca4b0, edge: 0xf4f7ff, trim: 0xd9a441, grip: 0x4d3f33, gem: 0xffcf66, length: 1.30, width: 0.05, curve: 0.06, guard: 0.20, guardStyle: 'wing', runes: 2, desc: 'A wavy grey rapier with a swept gold guard.' }),
  def({ id: 'sw_jadefire', name: 'Jadefire', rarity: 'uncommon', level: 54, sheet: 'dark', sheetNo: 10, shape: 'thin', blade: 0x2d8f86, edge: 0xb9ffe9, trim: 0xd9a441, grip: 0x24514f, gem: 0x4df0cf, glowGem: 0x4df0cf, length: 1.30, width: 0.05, curve: 0.01, guard: 0.20, guardStyle: 'crystal', gems: 3, desc: 'A slender jade blade with gold guard wings and blue gems.' }),
  def({ id: 'sw_gilded_spire', name: 'Gilded Spire', rarity: 'rare', level: 90, sheet: 'dark', sheetNo: 11, shape: 'greatsword', blade: 0x7ea88a, edge: 0xe0f2e8, trim: 0xb9c4c2, grip: 0x3f5a4a, gem: 0x5fffa8, glowGem: 0x5fffa8, length: 1.35, width: 0.085, curve: 0, guard: 0.27, guardStyle: 'crystal', runes: 3, gems: 2, desc: 'An ornate green-silver greatsword with a jade crest stone.' }),
  def({ id: 'sw_dawnbreak', name: 'Dawnbreak', rarity: 'rare', level: 81, sheet: 'dark', sheetNo: 12, shape: 'greatsword', blade: 0xe0e2e8, edge: 0xfff3c4, trim: 0xd9a441, grip: 0x5a5148, gem: 0xffd76a, glowEdge: 0xffe8a8, length: 1.34, width: 0.085, curve: 0, guard: 0.26, guardStyle: 'flame', runes: 2, desc: 'A white-silver sword with a radiant gold guard and amber gem.' }),
  def({ id: 'sw_sunleaf', name: 'Sunleaf', rarity: 'uncommon', level: 60, sheet: 'dark', sheetNo: 13, shape: 'leaf', blade: 0x6f9a3a, edge: 0xd9f28a, trim: 0xd9a441, grip: 0x4a3d2a, gem: 0xffb437, glowGem: 0xffb437, length: 1.31, width: 0.075, curve: 0.05, guard: 0.18, guardStyle: 'wing', gems: 3, desc: 'A green leaf-bladed sword set with three sun gems along the spine.' }),
  def({ id: 'sw_cinder_curve', name: 'Cinder Curve', rarity: 'rare', level: 84, sheet: 'dark', sheetNo: 14, shape: 'curved', blade: 0x7a2228, edge: 0xe8edf2, trim: 0xd9a441, grip: 0x3f2a2c, gem: 0xff7a3a, glowGem: 0xff7a3a, length: 1.32, width: 0.08, curve: 0.14, guard: 0.26, guardStyle: 'cross', desc: 'A red-gold curved blade under a broad silver guard.' }),
  def({ id: 'sw_nightbloom', name: 'Nightbloom', rarity: 'uncommon', level: 48, sheet: 'dark', sheetNo: 15, shape: 'curved', blade: 0x8f4fa8, edge: 0xff9edb, trim: 0x3b2a52, grip: 0x4a2c5e, gem: 0xff6ad5, glowGem: 0xff6ad5, length: 1.28, width: 0.065, curve: 0.12, guard: 0.23, guardStyle: 'wing', desc: 'A violet curved blade with a dark bat-wing guard.' }),
  def({ id: 'sw_crimson_oath', name: 'Crimson Oath', rarity: 'uncommon', level: 51, sheet: 'dark', sheetNo: 16, shape: 'curved', blade: 0xb42f2f, edge: 0xffc24a, trim: 0xd9a441, grip: 0x7a1f24, gem: 0xffcf5c, length: 1.29, width: 0.07, curve: 0.11, guard: 0.22, guardStyle: 'flame', desc: 'A red-gold curved saber with a crimson grip.' }),
  def({ id: 'sw_stormcleaver', name: 'Stormcleaver', rarity: 'rare', level: 96, sheet: 'dark', sheetNo: 17, shape: 'curved', blade: 0xe8e4d8, edge: 0xfff6d0, trim: 0xd9a441, grip: 0xb08a3a, gem: 0xffd76a, glowEdge: 0xfff0b0, length: 1.31, width: 0.075, curve: 0.13, guard: 0.23, guardStyle: 'flame', desc: 'A pale gold-white curved saber with a sun-gold guard.' }),
  def({ id: 'sw_rosefire', name: 'Rosefire', rarity: 'rare', level: 98, sheet: 'dark', sheetNo: 18, shape: 'curved', blade: 0xc85a6a, edge: 0xffc2a0, trim: 0xd9a441, grip: 0x5c3a3a, gem: 0xff8a8a, glowGem: 0xff8a8a, length: 1.30, width: 0.065, curve: 0.12, guard: 0.22, guardStyle: 'cross', desc: 'A rose-red curved blade with a gold and silver guard.' }),
  def({ id: 'sw_galecrest', name: 'Galecrest', rarity: 'rare', level: 75, sheet: 'dark', sheetNo: 19, shape: 'curved', blade: 0x8fa8c2, edge: 0xe8f4ff, trim: 0xd9a441, grip: 0x4a4032, gem: 0xffd166, length: 1.30, width: 0.06, curve: 0.12, guard: 0.22, guardStyle: 'wing', runes: 2, desc: 'A silver-blue curved blade with an ornate bronze-gold guard.' }),
  def({ id: 'sw_pyreheart', name: 'Pyreheart', rarity: 'legendary', level: 100, sheet: 'dark', sheetNo: 20, shape: 'flame', blade: 0xb32828, edge: 0xffb03a, trim: 0xe0a23a, grip: 0x6a2424, gem: 0xff7a2a, glowEdge: 0xff7a2a, glowGem: 0xff7a2a, length: 1.45, width: 0.095, curve: 0.02, guard: 0.28, guardStyle: 'flame', runes: 4, gems: 2, desc: 'A red-gold flame greatsword with a burning heart gem and flame crown.' }),
];

// Grey chopper axe: the bottom-right picture on the cream sheet (skipped when the 34 swords were built because
// it reads as a chopper, not a sword). It is a real axe item, non-legendary, and uses the same five-material
// builder, GLB route and loot tables as the swords. It shares the swords' folder so the rig loader route is
// one path (/models/swords/<id>.glb).
export const AXE_COLLECTION: readonly SwordDef[] = [
  def({ id: 'ax_grey_chopper', name: 'Grey Chopper', rarity: 'uncommon', level: 35, sheet: 'cream', sheetNo: 15, shape: 'axe', blade: 0xaeb4bd, edge: 0xf4f7fb, trim: 0x5f646c, grip: 0x3f434a, gem: 0x58b4ff, glowGem: 0x58b4ff, length: 1.24, width: 0.115, curve: 0, guard: 0.19, guardStyle: 'socket', desc: 'A broad grey chopper axe with a short square grip and a pale blue socket gem.' }),
];

/** All collection weapons (34 swords + 1 axe): items, GLB build, drops and the rig lookup. */
export const ALL_COLLECTION_WEAPONS: readonly SwordDef[] = [...SWORD_COLLECTION, ...AXE_COLLECTION];
export const SWORD_BY_ID = new Map<string, SwordDef>(ALL_COLLECTION_WEAPONS.map((s) => [s.id, s]));

// Elemental glow per weapon, chosen from the blade design, colour and description.
export const SWORD_ELEMENTS: Record<string, SwordElement> = {
  // Fire: magma, ember and flame blades
  sw_crimson_tide: 'fire', sw_magma_shard: 'fire', sw_emberwhip: 'fire', sw_emberlight: 'fire',
  sw_tidefyre: 'fire', sw_violet_pyre: 'fire', sw_cinder_curve: 'fire', sw_crimson_oath: 'fire',
  sw_rosefire: 'fire', sw_dawnbreak: 'fire', sw_pyreheart: 'fire',
  // Frost and ice: pale cyan-white rim and cold mist
  sw_rimeglass: 'frost', sw_frostspine: 'frost', sw_seaglass: 'frost', sw_pale_oath: 'frost', sw_starspike: 'frost',
  // Storm and lightning: blue-white arcs
  sw_voltcleaver: 'storm', sw_stormcleaver: 'storm', sw_galecrest: 'storm', sw_wayfarers_edge: 'storm',
  sw_gilded_ray: 'storm', ax_grey_chopper: 'storm',
  // Verdant and nature: green sap glow and leaf light
  sw_verdant_fang: 'verdant', sw_thornbone: 'verdant', sw_sunleaf: 'verdant', sw_jadefire: 'verdant',
  sw_gilded_spire: 'verdant', sw_coral_thorn: 'verdant',
  // Shadow, blood and void: deep red or violet shimmer
  sw_duskfang: 'shadow', sw_scarlet_warden: 'shadow', sw_gloomsteel: 'shadow', sw_rune_reaver: 'shadow',
  sw_nightbloom: 'shadow', sw_rosewind: 'shadow',
  // Legendary own themes (strongest glow)
  sw_sovereigns_heart: 'radiant'
};
/** Element edge-glow colour when the sword has no explicit glowEdge (its own blade/metal colour). */
export const SWORD_ELEMENT_GLOW: Record<SwordElement, number> = {
  fire: 0xff6a2a, frost: 0xaef5ff, storm: 0x9fdcff, verdant: 0x8cff5a, shadow: 0xd24aff, radiant: 0xff6ac8
};
const ELEMENT_GLOW_OVERRIDE: Record<string, number> = {
  sw_crimson_tide: 0xff6a9a, sw_magma_shard: 0xff5a24, sw_emberwhip: 0xff8a3a, sw_emberlight: 0xffc46a,
  sw_tidefyre: 0xff7a2a, sw_violet_pyre: 0xff8a3d, sw_cinder_curve: 0xff6a2a, sw_crimson_oath: 0xff8a3a,
  sw_rosefire: 0xff7a5a, sw_dawnbreak: 0xffd18a, sw_pyreheart: 0xff7a2a,
  sw_rimeglass: 0xaef5ff, sw_frostspine: 0x6fe4ff, sw_seaglass: 0x7dffe6, sw_pale_oath: 0xd8f2ff, sw_starspike: 0xa8d8ff,
  sw_voltcleaver: 0x25e8ff, sw_stormcleaver: 0xfff0b0, sw_galecrest: 0xbfe8ff, sw_wayfarers_edge: 0xbfe0ff,
  sw_gilded_ray: 0xffe6a0, ax_grey_chopper: 0x9fe4ff,
  sw_verdant_fang: 0xc8ff4a, sw_thornbone: 0x9fe8a8, sw_sunleaf: 0xd9f28a, sw_jadefire: 0x66ffd0,
  sw_gilded_spire: 0x5fffa8, sw_coral_thorn: 0x5cffd0,
  sw_duskfang: 0xff4a5a, sw_scarlet_warden: 0xff5a3a, sw_gloomsteel: 0xffc86a, sw_rune_reaver: 0xb46cff,
  sw_nightbloom: 0xff6ad5, sw_rosewind: 0xff6fa0, sw_sovereigns_heart: 0xff6ac8
};
export function swordElement(def: SwordDef): SwordElement { return SWORD_ELEMENTS[def.id] ?? 'storm'; }
/** The glow colours of one weapon: blade edge glow and gem glow (each sword keeps its own colour). */
export function swordGlowColors(def: SwordDef): { edge: number; gem: number } {
  return {
    edge: def.glowEdge ?? ELEMENT_GLOW_OVERRIDE[def.id] ?? SWORD_ELEMENT_GLOW[swordElement(def)],
    gem: def.glowGem ?? def.gem
  };
}
export const SWORD_RARITIES: readonly SwordRarity[] = ['common', 'uncommon', 'rare', 'legendary'];
export const LEGENDARY_SWORDS: readonly SwordDef[] = SWORD_COLLECTION.filter((s) => s.rarity === 'legendary');

export const swordGlbPath = (id: string): string => `/models/swords/${id}.glb`;
export const SWORD_MODELS_DIR = 'models/swords';

/** Rarity expected from the item level for all non-legendary swords. */
export function rarityForSwordLevel(level: number): Exclude<SwordRarity, 'legendary'> {
  if (level <= 30) return 'common';
  if (level <= 60) return 'uncommon';
  return 'rare';
}

export const SWORD_RARITY_MULT: Record<SwordRarity, number> = {
  common: 1.0, uncommon: 1.12, rare: 1.26, legendary: 1.55
};

/** Attack power of a collection sword at its item level. Scales linearly with item level and rarity. */
export function swordAttack(level: number, rarity: SwordRarity): number {
  return Math.round((10 + level * 1.28) * SWORD_RARITY_MULT[rarity]);
}

/** Drop chance for a sword from a normal monster. Suits the level (higher level = slightly higher chance). */
export function monsterSwordChance(level: number, rarity: SwordRarity): number {
  const base = rarity === 'common' ? 0.045 : rarity === 'uncommon' ? 0.03 : rarity === 'rare' ? 0.016 : 0;
  if (base === 0) return 0;
  return Math.round(base * (0.75 + Math.min(100, Math.max(1, level)) / 200) * 10000) / 10000;
}

/** Drop chance for a sword from a boss. Bosses have a higher chance and carry the higher rarities. */
export function bossSwordChance(level: number, rarity: SwordRarity): number {
  const base = rarity === 'legendary' ? 0.06 : rarity === 'rare' ? 0.30 : 0.36;
  return Math.round(Math.min(0.5, base * (0.8 + Math.min(150, Math.max(1, level)) / 250)) * 10000) / 10000;
}

/** All swords that can drop from a monster of this level: item level at most level + 6, matching rarity band. */
export function swordDropsForMonsterLevel(level: number): SwordDef[] {
  if (level < 1 || level > 100) return [];
  const band = rarityForSwordLevel(level);
  const list = ALL_COLLECTION_WEAPONS.filter((s) => s.rarity === band && s.level <= Math.min(100, level + 6));
  return list.length > 0 ? list : ALL_COLLECTION_WEAPONS.filter((s) => s.rarity === band).slice(0, 1);
}

/** All swords that can drop from a boss of this level: best matching swords plus any legendary at or under the level. */
export function swordDropsForBossLevel(level: number): SwordDef[] {
  if (level < 1) return [];
  const out: SwordDef[] = [];
  const capped = Math.min(100, level);
  const band = rarityForSwordLevel(capped);
  const normal = ALL_COLLECTION_WEAPONS.filter((s) => s.rarity === band && s.level <= capped + 6);
  const pool = normal.length > 0 ? normal : ALL_COLLECTION_WEAPONS.filter((s) => s.rarity === band);
  // Two highest-level non-legendary swords for the band at or under the boss level.
  out.push(...pool.slice(-2));
  for (const s of LEGENDARY_SWORDS) if (s.level <= level) out.push(s);
  return out;
}

/** Server-side style roll: does this kill drop the given sword? `rand` returns [0, 1). */
export function rollSwordDropChance(level: number, rarity: SwordRarity, source: 'monster' | 'boss', rand: () => number): boolean {
  const chance = source === 'boss' ? bossSwordChance(level, rarity) : monsterSwordChance(level, rarity);
  return chance > 0 && rand() < chance;
}
