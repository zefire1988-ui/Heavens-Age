// Deterministic content generator. Writes src/data/generated/*.json.
// Run with: npm run content
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mulberry32, pick, rint, clamp } from '../shared/rng';
import { CONTINENTS, JOB_LINES, TOWN_PLACES, continentCenter, townWorld, GEAR_STONES, ACC_STONES, K_SCROLL, V_SCROLL, OMEGA_PER_DIAMOND } from '../shared/constants';
import { xpRewardForLevel } from '../shared/formulas';
import type { AbilityDef, BossDef, DungeonDef, ItemBase, LandmarkDef, MonsterDef, QuestDef, SetBonus, SetDef, ShopStock, Slot, StatBlock, TownDef, WorldBossDef } from '../shared/types';
import { GEAR_SLOTS } from '../shared/types';
import { HOLIDAY_BOSSES } from '../shared/holidayBosses';
import { ALL_ARMOR_SETS, armorBandForLevel, armorDefense, armorPrice, rarityForArmorLevel, armorDropsForMonsterLevel, armorDropsForBossLevel, monsterArmorChance, bossArmorChance } from '../shared/armorSets';
import { SWORD_COLLECTION, AXE_COLLECTION, ALL_COLLECTION_WEAPONS, swordAttack, monsterSwordChance, bossSwordChance, swordDropsForMonsterLevel, swordDropsForBossLevel, rarityForSwordLevel, type SwordRarity } from '../shared/swordCollection';

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../src/data/generated');
const rng = mulberry32(0xa37e2fa1);
const rnd = () => rng();
const pickR = <T,>(arr: readonly T[]): T => pick(rng, arr);
const shuffle = <T,>(arr: T[]): T[] => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };
const uniqueName = (used: Set<string>, make: () => string): string => {
  for (let i = 0; i < 400; i++) { const n = make(); if (!used.has(n)) { used.add(n); return n; } }
  let k = 2; let n = make(); while (used.has(`${n} ${k}`)) k++; used.add(`${n} ${k}`); return `${n} ${k}`;
};

// ============ ITEMS ============
const items: ItemBase[] = [];
const addItem = (it: ItemBase) => { items.push(it); return it; };

const RARITY_MULT: Record<string, number> = { common: 1, uncommon: 1.08, rare: 1.16, epic: 1.26, legendary: 1.4, celestial: 1.55 };
const SLOT_DEF: Record<string, number> = { helm: 1.0, chest: 1.5, gauntlets: 0.8, leggings: 1.15, boots: 0.8 };
const SLOT_LABEL: Record<string, string> = { weapon: 'Weapon', helm: 'Helm', chest: 'Breastplate', gauntlets: 'Gauntlets', leggings: 'Leggings', boots: 'Greaves' };
const LINE_WEAPON_NAME: Record<string, string> = { mercenary: 'Greatsword', magician: 'Staff', archer: 'Bow', priest: 'Scepter', summoner: 'Orb' };
const LINE_TIER_NAMES: Record<string, string[]> = {
  mercenary: ['Gilded Vanguard', 'Rimewarden Plate', 'BladeMaster\'s Aegis', 'Sundered Oath', 'Heavenward Sovereign', 'Starforged Warlord'],
  magician: ['Emberweave Regalia', 'Crimson Pyre Robes', 'Elemental Keeper\'s Mantle', 'Tempest Sigil Garb', 'Ascended Sunweave', 'Aurora Druid Vestments'],
  archer: ['Bronze Huntleaf', 'Verdant Scout Harness', 'Ranger\'s Stormhunt', 'Thornwood Stalker', 'Grove Keeper\'s Crown', 'Emerald Starweave'],
  priest: ['Dawnlight Vestments', 'Pale Aegis Raiment', 'Caelum\'s Halo Robes', 'Seraphic Ward', 'Noctis Eclipse Vestments', 'Starless Grace'],
  summoner: ['Violet Pact Garb', 'Goldbound Caller', 'Beastmaster\'s Wildpact', 'Dire Spirit Harness', 'Celestial Herder\'s Mantle', 'Kirin Starweave']
};
const TIER_LEVELS = [15, 60, 150];
const REG_PREFIX = [['Ironbound', 'Frostforged', 'Wayfarer\'s'], ['Runed', 'Gilded', 'Warbound'], ['Astral', 'Eternal', 'Godforged']];
const REG_RARITIES: ItemBase['rarity'][] = ['uncommon', 'rare', 'epic'];
const SET_BONUSES: Record<string, (f: number) => SetBonus[]> = {
  mercenary: (f) => [
    { count: 2, desc: '+12% attack, +4% armor penetration', stats: { attack: 0.12 * f, crit: 4 * f } },
    { count: 4, desc: '+10% critical strike, +10% defense', stats: { crit: 10 * f, defense: 0.10 * f } },
    { count: 6, desc: '+24% attack, +18% critical damage, +10% attack speed', stats: { attack: 0.24 * f, crit: 12 * f, haste: 10 * f } }
  ],
  magician: (f) => [
    { count: 2, desc: '+14% spell power', stats: { attack: 0.14 * f } },
    { count: 4, desc: '+10% spell power, +12% cast speed', stats: { attack: 0.10 * f, haste: 12 * f } },
    { count: 6, desc: '+30% spell power, +15% range', stats: { attack: 0.30 * f, range: 15 * f } }
  ],
  archer: (f) => [
    { count: 2, desc: '+10% attack speed, +2 m range', stats: { haste: 10 * f, range: 2 * f } },
    { count: 4, desc: '+8% critical strike, +15% attack speed', stats: { crit: 8 * f, haste: 15 * f } },
    { count: 6, desc: '+22% attack speed, +25% critical strike, +6 m range', stats: { haste: 22 * f, crit: 25 * f, range: 6 * f } }
  ],
  priest: (f) => [
    { count: 2, desc: '+20% healing power, +8% shield power', stats: { healing: 20 * f, defense: 0.08 * f } },
    { count: 4, desc: '+30% healing power, +20% defense', stats: { healing: 30 * f, defense: 0.20 * f } },
    { count: 6, desc: '+55% healing power, +25% spell power, +20% defense', stats: { healing: 55 * f, attack: 0.25 * f, defense: 0.20 * f } }
  ],
  summoner: (f) => [
    { count: 2, desc: '+25% pet damage', stats: { petPower: 25 * f } },
    { count: 4, desc: '+18% spell power, +15% pet damage', stats: { attack: 0.18 * f, petPower: 15 * f } },
    { count: 6, desc: '+60% pet damage, +20% spell power, +10% attack speed', stats: { petPower: 60 * f, attack: 0.20 * f, haste: 10 * f } }
  ]
};

const sets: SetDef[] = [];
for (const line of JOB_LINES) {
  for (let tier = 0; tier < 3; tier++) {
    for (let variant = 0; variant < 2; variant++) {
      const setIdx = tier * 2 + variant;
      const name = LINE_TIER_NAMES[line.id][setIdx];
      const setId = `set_${line.id}_${tier}_${variant}`;
      const level = TIER_LEVELS[tier] + variant * 5;
      const rf = 1 + tier * 0.65 + variant * 0.08;
      const pieces: string[] = [];
      for (const slot of GEAR_SLOTS) {
        const id = `${setId}_${slot}`;
        const rarity: ItemBase['rarity'] = tier === 2 ? 'celestial' : tier === 1 ? 'legendary' : 'epic';
        const stats: Partial<StatBlock> = {};
        if (slot === 'weapon') {
          stats.attack = Math.round((18 + level * 1.15) * rf);
          if (line.id === 'archer') stats.haste = 5 + tier * 3;
          if (line.id === 'priest') stats.healing = 12 + tier * 8;
          if (line.id === 'summoner') stats.petPower = 12 + tier * 10;
          if (line.id === 'magician') stats.attack += 0;
        } else if (slot === 'helm') {
          stats.defense = Math.round((10 + level * 0.62) * rf); stats.crit = 2 + tier;
        } else if (slot === 'chest') {
          stats.defense = Math.round((15 + level * 0.92) * rf);
        } else if (slot === 'gauntlets') {
          stats.defense = Math.round((8 + level * 0.5) * rf); stats.crit = 2 + tier * 2;
        } else if (slot === 'leggings') {
          stats.defense = Math.round((11 + level * 0.7) * rf); stats.haste = 3 + tier * 2;
        } else {
          stats.defense = Math.round((8 + level * 0.5) * rf); stats.haste = 2 + tier;
        }
        if (line.id === 'priest' && slot !== 'weapon') stats.healing = (stats.healing ?? 0) + 4 + tier * 5;
        if (line.id === 'summoner' && slot !== 'weapon') stats.petPower = (stats.petPower ?? 0) + 3 + tier * 4;
        const label = slot === 'weapon' ? LINE_WEAPON_NAME[line.id] : SLOT_LABEL[slot];
        addItem({
          id, name: `${name} ${label}`, kind: slot === 'weapon' ? 'weapon' : 'armor', slot, rarity, level,
          line: line.id, tier, setId, weaponType: line.weapon, stats, price: 0, stack: false,
          icon: slot === 'weapon' ? (line.id === 'mercenary' ? '⚔' : line.id === 'archer' ? '🏹' : line.id === 'magician' ? '🔥' : line.id === 'priest' ? '✨' : '🔮') : '🛡',
          desc: `${name} set piece. Drops only from dungeon bosses.`
        });
        pieces.push(id);
      }
      const bonusFactor = tier === 0 ? 0.85 : tier === 1 ? 1.0 : 1.2;
      sets.push({
        id: setId, name, line: line.id, tier, pieces,
        bonuses: SET_BONUSES[line.id](bonusFactor).map((b) => ({
          count: b.count, desc: b.desc,
          stats: Object.fromEntries(Object.entries(b.stats).map(([k, v]) => [k, Number((v as number).toFixed(2))]))
        }))
      });
    }
  }
}

// Starter gear for a new hero (before the first job choice).
addItem({ id: 'adv_sword', name: 'Wayfarer\'s Blade', kind: 'weapon', slot: 'weapon', rarity: 'common', level: 1, weaponType: 'greatsword', stats: { attack: 10 }, price: 0, stack: false, icon: '⚔', desc: 'A plain but sturdy sword for a new wayfarer.' });

// Sword collection: 34 sheet swords as real greatsword equipment items (GLBs under public/models/swords/).
// Exactly 3 are legendary. Attack scales with item level; drops are added to the monster and boss tables below.
const SWORD_PRICE_MULT: Record<SwordRarity, number> = { common: 1, uncommon: 1.5, rare: 2.4, legendary: 5 };
for (const s of SWORD_COLLECTION) {
  addItem({
    id: s.id, name: s.name, kind: 'weapon', slot: 'weapon', rarity: s.rarity, level: s.level, weaponType: 'greatsword',
    stats: { attack: swordAttack(s.level, s.rarity) },
    price: Math.round((60 + s.level * 30) * SWORD_PRICE_MULT[s.rarity]), stack: false, icon: '⚔', glow: s.glowGem ?? s.gem,
    desc: `${s.desc} Item level ${s.level} ${s.rarity} sword. Drops from monsters and bosses.`
  });
}
// Grey chopper axe (bottom right of the cream sheet): one real axe weapon, non-legendary, same drops as the swords.
for (const a of AXE_COLLECTION) {
  addItem({
    id: a.id, name: a.name, kind: 'weapon', slot: 'weapon', rarity: a.rarity, level: a.level, weaponType: 'axe',
    stats: { attack: swordAttack(a.level, a.rarity) },
    price: Math.round((60 + a.level * 30) * SWORD_PRICE_MULT[a.rarity]), stack: false, icon: '🪓', glow: a.glowGem ?? a.gem,
    desc: `${a.desc} Item level ${a.level} ${a.rarity} axe. Drops from monsters and bosses.`
  });
}
addItem({ id: 'adv_armor', name: 'Wayfarer\'s Plate', kind: 'armor', slot: 'chest', rarity: 'common', level: 1, stats: { defense: 6 }, price: 0, stack: false, icon: '🛡', desc: 'A simple steel breastplate for a new wayfarer.' });
// Armor sets batch 1 (levels 1-100, six sets) and batch 2 (levels 130-200, fifteen sets): full-body armor sets with
// GLBs under public/models/armor/. None are legendary; the sword collection keeps its exactly three legendary weapons.
// Defense and price scale with item level and rarity; drops are added to the monster and boss tables below.
for (const a of ALL_ARMOR_SETS) {
  addItem({
    id: a.id, name: a.name, kind: 'armor', slot: 'chest', rarity: a.rarity, level: a.level,
    stats: { defense: armorDefense(a.level, a.rarity) }, price: armorPrice(a.level, a.rarity), stack: false,
    icon: '🛡', glow: a.glow,
    desc: `${a.desc} Item level ${a.level} ${a.rarity} full-body armor set. Drops from monsters and bosses.`
  });
}

// Regular gear (sold in shops, dropped by normal monsters).
const regGearByTier: string[][] = [[], [], []];
for (const line of JOB_LINES) {
  for (let tier = 0; tier < 3; tier++) {
    const level = TIER_LEVELS[tier];
    for (let variant = 0; variant < 2; variant++) {
      const rarity = REG_RARITIES[tier];
      const mult = RARITY_MULT[rarity] * (1 + variant * 0.1);
      for (const slot of GEAR_SLOTS) {
        const id = `reg_${line.id}_t${tier}_v${variant}_${slot}`;
        const stats: Partial<StatBlock> = {};
        if (slot === 'weapon') stats.attack = Math.round((15 + level * 1.0) * mult);
        else stats.defense = Math.round((9 + level * 0.55) * (SLOT_DEF[slot] ?? 1) * mult);
        if (slot === 'gauntlets') stats.crit = 1 + tier * 2;
        if (slot === 'boots') stats.haste = 2 + tier * 2;
        if (line.id === 'priest') stats.healing = 5 + tier * 5;
        if (line.id === 'summoner') stats.petPower = 5 + tier * 5;
        const label = slot === 'weapon' ? LINE_WEAPON_NAME[line.id] : SLOT_LABEL[slot];
        addItem({
          id, name: `${REG_PREFIX[tier][variant]} ${label}`, kind: slot === 'weapon' ? 'weapon' : 'armor', slot, rarity, level,
          line: line.id, tier, weaponType: line.weapon, stats,
          price: Math.round((level * 26 + 80) * (variant + 1) * (tier + 1) * 0.9), stack: false,
          icon: slot === 'weapon' ? (line.id === 'mercenary' ? '⚔' : line.id === 'archer' ? '🏹' : line.id === 'magician' ? '🔥' : line.id === 'priest' ? '✨' : '🔮') : '🛡',
          desc: `Standard ${rarity} ${label.toLowerCase()} for ${line.name}s.`
        });
        regGearByTier[tier].push(id);
      }
    }
  }
}

// Accessories: 5 slots, 4 level tiers, 2 variants each = 40.
const ACC_IDS: Record<string, string[]> = { amulet: [], earring: [], bracelet: [], ring: [] };
const ACC_VARIANTS: Record<string, { name: string; stats: (lvl: number, v: number) => Partial<StatBlock>; icon: string }[]> = {
  amulet: [
    { name: 'Rune Pendant', icon: '📿', stats: (lvl, v) => ({ attack: Math.round(5 + lvl * 0.28 + v * 3), healing: 6 + v * 4 }) },
    { name: 'Star Locket', icon: '📿', stats: (lvl, v) => ({ attack: Math.round(4 + lvl * 0.22 + v * 2), defense: Math.round(4 + lvl * 0.18) }) }
  ],
  earring: [
    { name: 'Rime Earring', icon: '💎', stats: (lvl, v) => ({ crit: 2 + lvl * 0.04 + v, haste: 3 + v * 2 }) },
    { name: 'Emberdrop Earring', icon: '💎', stats: (lvl, v) => ({ crit: 3 + lvl * 0.05 + v, attack: Math.round(3 + lvl * 0.12) }) }
  ],
  bracelet: [
    { name: 'Fjord Bracer', icon: '⭕', stats: (lvl, v) => ({ haste: 4 + lvl * 0.07 + v, defense: Math.round(3 + lvl * 0.15) }) },
    { name: 'Sigil Bangle', icon: '⭕', stats: (lvl, v) => ({ haste: 3 + lvl * 0.06 + v, healing: 5 + lvl * 0.08 + v * 2 }) }
  ],
  ring: [
    { name: 'Oath Ring', icon: '💍', stats: (lvl, v) => ({ attack: Math.round(4 + lvl * 0.2 + v * 2), crit: 2 + lvl * 0.03 }) },
    { name: 'Spirit Band', icon: '💍', stats: (lvl, v) => ({ petPower: 5 + lvl * 0.12 + v * 2, attack: Math.round(2 + lvl * 0.1) }) }
  ]
};
const ACC_TIER_NAMES = ['Clouded', 'Polished', 'Astral', 'Eternal'];
const ACC_TIER_LEVELS = [10, 55, 110, 150];
const ACC_SLOTS_BASE = ['amulet', 'earring', 'bracelet', 'ring'] as const;
const ACC_RARITY: ItemBase['rarity'][] = ['uncommon', 'rare', 'epic', 'legendary'];
for (let ti = 0; ti < 4; ti++) {
  for (const slot of ACC_SLOTS_BASE) {
    for (let v = 0; v < 2; v++) {
      const def = ACC_VARIANTS[slot][v];
      const id = `acc_${slot}_t${ti}_v${v}`;
      addItem({
        id, name: `${ACC_TIER_NAMES[ti]} ${def.name}`, kind: 'accessory', slot: (slot === 'ring' ? 'ring1' : slot) as Slot, rarity: ACC_RARITY[ti],
        level: ACC_TIER_LEVELS[ti], stats: def.stats(ACC_TIER_LEVELS[ti], ti), price: Math.round((90 + ACC_TIER_LEVELS[ti] * 35) * (ti + 1) * 0.75),
        stack: false, icon: def.icon, desc: `Accessory. Upgrades from +1 to +20 with V-Scrolls and Accessory Upgrade Stones.`
      });
      ACC_IDS[slot].push(id);
    }
  }
}

// Stones, scrolls, consumables.
for (const st of GEAR_STONES) {
  addItem({ id: st.id, name: st.name, kind: 'stone_eq', rarity: st.tier === 4 ? 'legendary' : st.tier === 3 ? 'epic' : st.tier === 2 ? 'rare' : 'uncommon', level: st.tier * 25, stats: {}, price: st.price, stack: true, icon: st.tier === 4 ? '🟡' : st.tier === 3 ? '🟣' : st.tier === 2 ? '🔵' : '⚪', desc: `Equipment Upgrade Stone, tier ${st.tier}. Used to upgrade weapons and armor.`, glow: st.color });
}
for (const st of ACC_STONES) {
  addItem({ id: st.id, name: st.name, kind: 'stone_acc', rarity: st.tier === 4 ? 'legendary' : st.tier === 3 ? 'epic' : st.tier === 2 ? 'rare' : 'uncommon', level: st.tier * 25, stats: {}, price: st.price, stack: true, icon: st.tier === 4 ? '🟠' : st.tier === 3 ? '🟣' : st.tier === 2 ? '🟢' : '⚪', desc: `Accessory Upgrade Stone, tier ${st.tier}. Used to upgrade accessories.`, glow: st.color });
}
addItem({ id: K_SCROLL, name: 'K-Scroll', kind: 'scroll', rarity: 'rare', level: 1, stats: {}, price: 900, stack: true, icon: '📜', desc: 'Required for every weapon or armor upgrade past +3. Consumed on success and failure.' });
addItem({ id: V_SCROLL, name: 'V-Scroll', kind: 'scroll', rarity: 'rare', level: 1, stats: {}, price: 1200, stack: true, icon: '📃', desc: 'Required for every accessory upgrade. Consumed on success and failure.' });
addItem({ id: 'potion_health', name: 'Omega Health Potion', kind: 'consumable', rarity: 'common', level: 1, stats: {}, price: 120, stack: true, icon: '❤', desc: 'Restores 45% of maximum health.' });
addItem({ id: 'potion_mana', name: 'Omega Mana Potion', kind: 'consumable', rarity: 'common', level: 1, stats: {}, price: 140, stack: true, icon: '💙', desc: 'Restores 45% of maximum mana.' });
addItem({ id: 'elixir_hero', name: 'Hero\'s Elixir', kind: 'consumable', rarity: 'rare', level: 1, stats: {}, price: 650, stack: true, icon: '🧪', desc: 'Restores 60% of health and mana.' });
addItem({ id: 'dungeon_key', name: 'Wayfinder Sigil', kind: 'consumable', rarity: 'uncommon', level: 1, stats: {}, price: 200, stack: true, icon: '🗝', desc: 'A warm bronze sigil that marks a dungeon entrance on the map.' });
addItem({ id: 'scroll_item_amp', name: 'Scroll of Item Amp', kind: 'consumable', rarity: 'epic', level: 1, stats: {}, price: 0, stack: true, icon: '⏳', desc: 'Premium boost. Adds +10% drop rate for 1 hour. Cannot be stacked. The timer runs in real time, even offline. Bought in the Premium Shop only.' });

// Holiday boss trophies: 11 collectible seasonal drops. They must be emitted by the generator so every build keeps
// them (a build ran the generator and silently deleted them from items.json).
const HOLIDAY_TROPHY_PRICES: Record<string, number> = {
  hol_winter_star: 12000, hol_newyear_spark: 12000, hol_valentine_rose: 11000, hol_spring_bloom: 11000,
  hol_founders_key: 13000, hol_summer_coral: 12500, hol_midyear_lantern: 12000, hol_starlight_tear: 15000,
  hol_harvest_corn: 12500, hol_halloween_candle: 13000, hol_firstfrost_pelt: 12000
};
for (const hb of HOLIDAY_BOSSES) {
  const d = hb.drop;
  addItem({
    id: d.baseId, name: d.name, kind: 'trophy', rarity: d.rarity as ItemBase['rarity'], level: 1, stats: {},
    price: HOLIDAY_TROPHY_PRICES[d.baseId] ?? 12000, stack: true, icon: d.icon, desc: d.desc
  });
}

const itemMap = new Map(items.map((i) => [i.id, i]));

// ============ TOWNS + LANDMARKS ============
const towns: TownDef[] = TOWN_PLACES.map((t) => {
  const w = townWorld(t.ox, t.oz, t.continent);
  return { id: t.id, name: t.name, continent: t.continent, capital: t.capital, x: w.x, y: t.y, z: w.z, desc: t.desc };
});

const LAND_OFFSETS: Record<number, { x: number; z: number }> = {
  0: { x: 880, z: -1350 }, 1: { x: -900, z: 1250 }, 2: { x: 940, z: -1280 }, 3: { x: 920, z: 1200 },
  4: { x: -880, z: -1380 }, 5: { x: 860, z: 1280 }, 6: { x: 960, z: -1320 }, 7: { x: -880, z: 1280 }, 8: { x: 900, z: -1360 }
};
const landmarks: LandmarkDef[] = [];
for (const c of CONTINENTS) {
  const cc = continentCenter(c.id);
  const off = LAND_OFFSETS[c.id];
  landmarks.push({ id: `landmark_${c.id}`, name: c.landmark, continent: c.id, type: c.landType, x: cc.x + off.x, z: cc.z + off.z, desc: `The great landmark of ${c.name}.` });
  const ruinNames = [['Rimebound Barrow', 'Watchtower of the Fallen Jarl', 'Hollow of Echoes'], ['Sunken Library', 'Mossgrown Altar', 'Rootbound Ring'], ['Drowned Keep', 'Witchlight Stones', 'Fen Barrow'], ['Lion Gate Ruins', 'Ash Altar', 'Old Caravan Fort'], ['Glacier Vault', 'Frozen Chapel', 'Whalebone Hall'], ['Ashen Forge', 'Basalt Gate', 'Cinder Crypt'], ['Saltbreak Bastion', 'Storm Shrine', 'Wreckers\' Rest'], ['Canyon Tomb', 'Moonwell', 'Scarlet Obelisk'], ['Star Observatory', 'Glass Cathedral', 'Fallen Shard']][c.id];
  for (let r = 0; r < 3; r++) {
    const a = rnd() * Math.PI * 2;
    const rad = 520 + rnd() * 900;
    landmarks.push({
      id: `ruin_${c.id}_${r}`, name: ruinNames[r], continent: c.id, type: 'ruin',
      x: Math.round(cc.x + Math.cos(a) * rad), z: Math.round(cc.z + Math.sin(a) * rad * 1.15),
      desc: `An ancient ruin in ${c.name}.`
    });
  }
}

// ============ MONSTER GENERATION ============
const MONSTER_COUNTS = [38, 40, 42, 45, 45, 45, 45, 50, 50]; // = 400
const BASE_MONSTER_COUNT = 400; // the base tier; the high tier (levels 155-350) is appended after them
const BODY_PLANS = ['biped', 'quad', 'flyer', 'serpent', 'golem', 'elemental', 'insect', 'undead'];
const PART_POOL = ['horns', 'spikes', 'wings', 'tail', 'armor', 'weapon', 'crystals', 'tentacles', 'mane', 'shield', 'crown', 'claws'];
const ROLE_POOL = ['brute', 'skirmisher', 'caster', 'guardian', 'beast'];
const HABITAT_POOL: Record<number, string[]> = {
  0: ['fjord', 'pinewood', 'snowfield', 'ruins', 'mountain'],
  1: ['forest', 'glade', 'roots', 'ruins', 'river'],
  2: ['swamp', 'marsh', 'fungal', 'ruins', 'water'],
  3: ['savanna', 'rockarch', 'wateringhole', 'ruins', 'grassland'],
  4: ['glacier', 'tundra', 'icefield', 'ruins', 'mountain'],
  5: ['ashland', 'lava', 'basalt', 'ruins', 'crater'],
  6: ['cliff', 'coast', 'stormfield', 'ruins', 'highland'],
  7: ['dunes', 'canyon', 'oasis', 'ruins', 'desert'],
  8: ['crystal', 'waste', 'starfield', 'ruins', 'spire']
};
const ROLE_HP: Record<string, number> = { brute: 1.35, skirmisher: 0.86, caster: 0.8, guardian: 1.22, beast: 1.0 };
const ROLE_ATK: Record<string, number> = { brute: 1.12, skirmisher: 1.0, caster: 1.2, guardian: 0.92, beast: 1.0 };
const ROLE_XP: Record<string, number> = { brute: 1.15, skirmisher: 1.0, caster: 1.1, guardian: 1.05, beast: 1.0 };
const BODY_PALETTE_HINT: Record<string, number[]> = {
  0: [0x5b7a92, 0xdfeaf5, 0x6ab8ff], 1: [0x3f6a3a, 0x9ad06a, 0xa8ff6a], 2: [0x3e4f35, 0x8aa860, 0xb8ff6a],
  3: [0xa8762e, 0xf0c25a, 0xffb050], 4: [0x6a8fb0, 0xe8f4ff, 0x9ad8ff], 5: [0x4a2c24, 0xc04a22, 0xff6a2a],
  6: [0x3e5560, 0x88b0c0, 0x8ad8ff], 7: [0x9a5a32, 0xe2b772, 0xffca7a], 8: [0x3e3470, 0x9a8ae0, 0xb08aff]
};
const ABILITY_POOL: Record<string, { name: string; kind: AbilityDef['kind']; pct: number; cd: number; range: number; radius: number; vfx: string }[]> = {
  brute: [
    { name: 'Crushing Blow', kind: 'cone', pct: 1.6, cd: 4, range: 4, radius: 3.6, vfx: 'slam' },
    { name: 'Ground Quake', kind: 'ring', pct: 1.3, cd: 7, range: 0, radius: 5.5, vfx: 'quake' },
    { name: 'Wild Charge', kind: 'line', pct: 1.4, cd: 6, range: 8, radius: 1.8, vfx: 'charge' }
  ],
  skirmisher: [
    { name: 'Rapid Cut', kind: 'melee', pct: 1.15, cd: 2.4, range: 3.2, radius: 0, vfx: 'slash' },
    { name: 'Shadow Step', kind: 'line', pct: 1.5, cd: 6, range: 8, radius: 1.5, vfx: 'dash' },
    { name: 'Flurry', kind: 'cone', pct: 0.7, cd: 5, range: 3.4, radius: 3.2, vfx: 'flurry' }
  ],
  caster: [
    { name: 'Hex Bolt', kind: 'burst', pct: 1.5, cd: 3, range: 18, radius: 0, vfx: 'hexbolt' },
    { name: 'Rune Fire', kind: 'ring', pct: 1.4, cd: 7, range: 0, radius: 5.5, vfx: 'runefire' },
    { name: 'Dread Curse', kind: 'line', pct: 1.7, cd: 8, range: 12, radius: 1.7, vfx: 'dreadline' }
  ],
  guardian: [
    { name: 'Shield Bash', kind: 'cone', pct: 1.4, cd: 5, range: 3.6, radius: 3.2, vfx: 'slam' },
    { name: 'Stalwart Roar', kind: 'ring', pct: 1.0, cd: 9, range: 0, radius: 5, vfx: 'roar' },
    { name: 'Rending Swing', kind: 'melee', pct: 1.35, cd: 3.2, range: 3.6, radius: 0, vfx: 'slash' }
  ],
  beast: [
    { name: 'Savage Bite', kind: 'melee', pct: 1.3, cd: 2.8, range: 3.0, radius: 0, vfx: 'slash' },
    { name: 'Pounce', kind: 'line', pct: 1.5, cd: 6, range: 8, radius: 1.7, vfx: 'pounce' },
    { name: 'Pack Howl', kind: 'ring', pct: 1.0, cd: 8, range: 0, radius: 5, vfx: 'roar' }
  ]
};
const MONSTER_PREFIX: Record<number, string[]> = {
  0: ['Frostmane', 'Rimefang', 'Snowstalker', 'Fjordborn', 'Iceclaw', 'Winterhide', 'Palehorn', 'Glacier', 'Stormpelt', 'Hoarfrost'],
  1: ['Mossback', 'Thornmane', 'Gloomleaf', 'Sylvan', 'Rootfang', 'Duskbriar', 'Fernclaw', 'Elder', 'Honeydew', 'Bramble'],
  2: ['Bog', 'Mire', 'Fen', 'Rotscale', 'Spore', 'Silt', 'Drowned', 'Murk', 'Fungal', 'Leech'],
  3: ['Dustmane', 'Sunhide', 'Savanna', 'Goldfang', 'Rockhorn', 'Lion', 'Amber', 'Dryland', 'Dune', 'Flamepelt'],
  4: ['Glacial', 'Rime', 'Frostbound', 'Icehide', 'Bluefang', 'Snowborn', 'Tundrawalker', 'Hail', 'Permafrost', 'Aurora'],
  5: ['Ashen', 'Ember', 'Cinder', 'Magma', 'Obsidian', 'Scorch', 'Lava', 'Basalt', 'Smolder', 'Coalhide'],
  6: ['Storm', 'Squall', 'Salt', 'Thunder', 'Gale', 'Cliff', 'Spray', 'Tempest', 'Wreck', 'Squall'],
  7: ['Dune', 'Saffron', 'Sunscorch', 'Sand', 'Oasis', 'Scarab', 'Canyon', 'Moon', 'Scarlet', 'Amber'],
  8: ['Astral', 'Star', 'Void', 'Crystal', 'Aether', 'Nebula', 'Eclipse', 'Prism', 'Celestial', 'Glimmer']
};
const MONSTER_SUFFIX: Record<number, string[]> = {
  0: ['Wolf', 'Troll', 'Bear', 'Drake', 'Reaver', 'Stag', 'Hawk', 'Jotun', 'Ravager', 'Shaman'],
  1: ['Stalker', 'Boar', 'Dryad', 'Panther', 'Treant', 'Serpent', 'Wisp', 'Hunter', 'Guardian', 'Spider'],
  2: ['Horror', 'Leech', 'Crawler', 'Wight', 'Toad', 'Hag', 'Sporeling', 'Serpent', 'Slime', 'Bat'],
  3: ['Lion', 'Crawler', 'Nomad', 'Raptor', 'Scorpion', 'Beast', 'Warden', 'Vulture', 'Hyena', 'Golem'],
  4: ['Yeti', 'Wolf', 'Elemental', 'Wyrm', 'Giant', 'Owl', 'Mammoth', 'Shade', 'Golem', 'Wraith'],
  5: ['Hound', 'Golem', 'Wraith', 'Drake', 'Imp', 'Elemental', 'Brute', 'Salamander', 'Fiend', 'Colossus'],
  6: ['Crab', 'Harpy', 'Corsair', 'Eel', 'Gargoyle', 'Marauder', 'Knight', 'Spirit', 'Leviathan', 'Roc'],
  7: ['Scarab', 'Jackal', 'Mummy', 'Ifrit', 'Sphinx', 'Nomad', 'Serpent', 'Giant', 'Warden', 'Lich'],
  8: ['Wisp', 'Weaver', 'Sentinel', 'Seraph', 'Manta', 'Golem', 'Shade', 'Dragon', 'Warden', 'Oracle']
};

const usedMonsterNames = new Set<string>();
const monsterSigs = new Set<string>();
const monsters: MonsterDef[] = [];
monsters.push();
// (placeholder line removed by validator generator below)
let targetTotal = 400;
let generated = 0;
for (let c = 0; c < 9; c++) {
  const cont = CONTINENTS[c];
  const count = MONSTER_COUNTS[c];
  const baseLevel = cont.levels[0];
  const topLevel = cont.levels[1];
  let guard = 0;
  let madeThisContinent = 0;
  while (madeThisContinent < count && guard < 20000) {
    guard++;
    const role = pickR(ROLE_POOL);
    const body = pickR(BODY_PLANS);
    const parts = shuffle([...PART_POOL]).slice(0, rint(rnd, 2, 4));
    const palBase = pickR(BODY_PALETTE_HINT[c]);
    const palette = [palBase, pickR(BODY_PALETTE_HINT[c]), pickR(BODY_PALETTE_HINT[c])];
    const scaleSteps = [0.7, 0.82, 0.95, 1.08, 1.2, 1.35, 1.5];
    const scale = pickR(scaleSteps);
    const sig = `${body}|${parts.slice().sort().join(',')}|${palette.join(',')}|${scale}`;
    if (monsterSigs.has(sig)) continue;
    monsterSigs.add(sig);
    // Keep every monster inside its own continent's level band, even after the -2..+2 roll.
    const level = clamp(clamp(Math.round(baseLevel + (topLevel - baseLevel) * (madeThisContinent / count)) + rint(rnd, -2, 2), 1, 150), Math.max(1, baseLevel), Math.min(150, topLevel));
    const name = uniqueName(usedMonsterNames, () => `${pickR(MONSTER_PREFIX[c])} ${pickR(MONSTER_SUFFIX[c])}`);
    const apool = ABILITY_POOL[role];
    const abilityCount = rint(rnd, 2, 3);
    const abilities: AbilityDef[] = shuffle([...apool]).slice(0, abilityCount).map((a, idx) => ({
      id: `ab_${generated}_${idx}`, name: a.name, kind: a.kind, pct: a.pct, cd: a.cd, range: a.range, radius: a.radius,
      color: BODY_PALETTE_HINT[c][2], vfx: a.vfx
    }));
    const hp = Math.round((65 + level * 25) * ROLE_HP[role]);
    const atk = Math.round((9 + level * 3.1) * ROLE_ATK[role]);
    const def = Math.round(2 + level * 0.55);
    const xp = Math.round(xpRewardForLevel(level) * ROLE_XP[role]);
    const stoneTier = level < 35 ? 1 : level < 75 ? 2 : level < 120 ? 3 : 4;
    const drops: { baseId: string; chance: number }[] = [];
    drops.push({ baseId: rnd() < 0.5 ? 'potion_health' : 'potion_mana', chance: 0.28 });
    drops.push({ baseId: rnd() < 0.5 ? `stone_eq_${stoneTier}` : `stone_acc_${stoneTier}`, chance: 0.16 });
    if (rnd() < 0.3) drops.push({ baseId: rnd() < 0.6 ? K_SCROLL : V_SCROLL, chance: 0.05 });
    if (rnd() < 0.25) drops.push({ baseId: 'dungeon_key', chance: 0.06 });
    monsters.push({
      id: `mon_${generated}`, name, continent: c, level, role, habitat: pickR(HABITAT_POOL[c]), body, parts, palette, scale,
      hp, atk, def, xp, abilities, drops,
      desc: `${name}, a level ${level} ${role} of ${cont.name}.`
    });
    generated++; madeThisContinent++;
  }
}

// ============ WORLD BOSSES (15, unique, no set gear) ============
const WORLD_BOSS_NAMES: string[][] = [
  ['Jarl Skallgrim', 'The Winterbound Colossus'], ['Eldroot the Waking', 'Queen Sylvara of Thorns'],
  ['Mirefather Gogmaw', 'The Drowned Bell'], ['Sol-Amun the Sun Lion', 'Empress Zahra of the Golden Mane'],
  ['The Frostbound Leviathan', 'Rimeking Vhaldor'], ['Pyraxis the Ashwyrm', 'Forge-Mother Kaldra'],
  ['The Stormtide Roc', 'Admiral Vex of the Drowned Fleet'], ['The Sundered Sphinx', 'Sultan Rahim of the Red Dunes'],
  ['The Shattered Moon Seraph', 'Astraeus, the Fallen Star']
];
const MECHANIC_POOL = ['Frozen Ground', 'Summoned Add Wave', 'Shield Break Phase', 'Sweeping Breath', 'Meteor Rain', 'Enrage at 30%', 'Rotating Beam', 'Gravity Well', 'Mirror Images', 'Tidal Wave', 'Rune Seals', 'Falling Stars', 'Chain Lightning', 'Sand Vortex', 'Phase Shift'];
const bossSpawnOffsets = [
  [0, 1250, -1500], [0, -1100, 1500], [1, 1000, -1600], [2, -1200, 1400], [3, 1200, 1500], [4, -1000, -1500],
  [4, 1100, 1300], [5, 1200, 1600], [6, -1100, 1500], [6, 1100, -1500], [7, 1000, 1500], [8, -1000, 1500],
  [8, 1200, -1400]
];
/** Pushes a world-boss spawn at least 110 m outside every town/citadel on its continent (citadel radius is 48 m). */
function clearBossSpawn(x: number, z: number, continent: number): { x: number; z: number } {
  let sx = x, sz = z;
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (const tw of towns) {
      if (tw.continent !== continent) continue;
      const dx = sx - tw.x, dz = sz - tw.z, d = Math.hypot(dx, dz);
      if (d < 110) {
        const ux = d > 0.001 ? dx / d : 1, uz = d > 0.001 ? dz / d : 0;
        sx = Math.round(tw.x + ux * 110); sz = Math.round(tw.z + uz * 110); moved = true;
      }
    }
    if (!moved) break;
  }
  return { x: sx, z: sz };
}
const usedBossNames = new Set<string>();
const worldBosses: WorldBossDef[] = [];
const WB_COUNTS = [2, 1, 1, 1, 2, 1, 2, 1, 2]; // 13 ... add 2 more continents
for (let c = 0; c < 9; c++) {
  const cont = CONTINENTS[c];
  const cc = continentCenter(c);
  const count = WB_COUNTS[c] + (c === 0 || c === 4 ? 1 : 0) - (c === 0 ? 1 : 0); // totals 15 when c0 has 2 and c4 has 3? keep stable below
  for (let k = 0; k < (c === 4 ? 3 : WB_COUNTS[c] === 2 ? 2 : 1); k++) {
    const nameIdx = Math.min(1, k);
    const name = uniqueName(usedBossNames, () => WORLD_BOSS_NAMES[c][nameIdx]);
    const level = clamp(Math.round(cont.levels[0] + (cont.levels[1] - cont.levels[0]) * (k + 0.5) / 2.5), 10, 150);
    const body = pickR(BODY_PLANS);
    const parts = ['horns', 'crown', 'armor', 'weapon', 'wings', 'crystals', 'spikes', 'shield'].sort(() => rnd() - 0.5).slice(0, 5);
    const palette = [BODY_PALETTE_HINT[c][0], BODY_PALETTE_HINT[c][1], BODY_PALETTE_HINT[c][2]];
    const angle = (k + 0.5) * 2.2 + c;
    const radius = 900 + k * 260;
    const off = { x: Math.cos(angle) * radius, z: Math.sin(angle) * radius * 1.15 };
    const mechanics = shuffle([...MECHANIC_POOL]).slice(0, 3);
    const apool = ABILITY_POOL[body === 'golem' || body === 'elemental' ? 'guardian' : 'brute'];
    const abilities: AbilityDef[] = apool.map((a, idx) => ({ id: `wb_${c}_${k}_${idx}`, name: a.name, kind: a.kind, pct: a.pct * 1.2, cd: a.cd + 1, range: a.range + 1, radius: a.radius + 1.5, color: palette[2], vfx: a.vfx }));
    const loot: { baseId: string; chance: number; count?: number }[] = [
      { baseId: 'coins', chance: 1, count: Math.round(2500 + level * 180) },
      { baseId: `stone_eq_${level < 80 ? 3 : 4}`, chance: 0.8, count: 1 },
      { baseId: `stone_acc_${level < 80 ? 3 : 4}`, chance: 0.7, count: 1 },
      { baseId: rnd() < 0.5 ? K_SCROLL : V_SCROLL, chance: 0.55, count: rint(rnd, 1, 2) },
      { baseId: pickR(ACC_IDS.amulet), chance: 0.28 },
      { baseId: pickR(ACC_IDS.ring), chance: 0.24 },
      { baseId: pickR(ACC_IDS.earring), chance: 0.2 }
    ];
    worldBosses.push({
      id: `wb_${c}_${k}`, name, continent: c, level, hp: Math.round((65 + level * 25) * 40), atk: Math.round((9 + level * 3.1) * 1.85),
      scale: 2.6 + rnd() * 0.9, body, parts, palette, mechanics, spawn: clearBossSpawn(Math.round(cc.x + off.x), Math.round(cc.z + off.z), c),
      respawn: 240, abilities, loot,
      desc: `${name}, a world boss of ${cont.name}. ${mechanics.join(', ')}.`
    });
  }
}
// Top up to exactly 15 if needed.
for (let c = 0; worldBosses.length < 15 && c < 9; c++) {
  // extra bosses are added to later continents in a deterministic way
  const cont = CONTINENTS[c];
  const cc = continentCenter(c);
  worldBosses.push({
    id: `wb_${c}_extra`, name: `${pickR(MONSTER_PREFIX[c])} Titan`, continent: c, level: clamp(cont.levels[1] - 5, 1, 150),
    hp: Math.round((65 + cont.levels[1] * 25) * 38), atk: Math.round((9 + cont.levels[1] * 3.1) * 1.8), scale: 2.8,
    body: 'golem', parts: ['crystals', 'armor', 'crown', 'spikes'], palette: BODY_PALETTE_HINT[c], mechanics: ['Summoned Add Wave', 'Sweeping Breath', 'Enrage at 30%'],
    spawn: clearBossSpawn(Math.round(cc.x + 1250), Math.round(cc.z - 1150), c), respawn: 240,
    abilities: ABILITY_POOL.guardian.map((a, idx) => ({ id: `wbe_${c}_${idx}`, name: a.name, kind: a.kind, pct: a.pct * 1.2, cd: a.cd + 1, range: a.range, radius: a.radius + 1, color: BODY_PALETTE_HINT[c][2], vfx: a.vfx })),
    loot: [{ baseId: 'coins', chance: 1, count: 9000 }, { baseId: 'stone_eq_4', chance: 0.8 }, { baseId: 'stone_acc_4', chance: 0.7 }, { baseId: 'scroll_k', chance: 0.5 }, { baseId: pickR(ACC_IDS.amulet), chance: 0.25 }],
    desc: 'A slumbering titan of the wastes.'
  });
}

// ============ HIGH LEVEL MONSTERS AND BOSSES (levels 155-350) ============
// Every continent gets a second, high-level hunting tier above its normal band and two more world bosses, so the
// batch 2 (155-200) and batch 3 (230-350) armor sets drop from real sources at their own item level. Same data
// shape, stat formulas, drops and names pools as the monsters and bosses above. A separate RNG keeps every draw
// made before this point identical.
{
  const xrng = mulberry32(0x51f0a2c3);
  const xpick = <T,>(arr: readonly T[]): T => arr[Math.floor(xrng() * arr.length)];
  const xint = (lo: number, hi: number): number => lo + Math.floor(xrng() * (hi - lo + 1));
  const xshuffle = <T,>(arr: T[]): T[] => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(xrng() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };
  // High tier per continent: twelve monsters from the band start to the band top, both ends included.
  const EXT_MONSTER_COUNT = 12;
  for (let c = 0; c < 9; c++) {
    const cont = CONTINENTS[c];
    const lo = 155 + c * 22, hi = Math.min(350, lo + 21);
    for (let i = 0; i < EXT_MONSTER_COUNT; i++) {
      const level = Math.round(lo + (hi - lo) * (i / (EXT_MONSTER_COUNT - 1)));
      const role = xpick(ROLE_POOL);
      const body = xpick(BODY_PLANS);
      const parts = xshuffle([...PART_POOL]).slice(0, xint(2, 4));
      const palBase = xpick(BODY_PALETTE_HINT[c]);
      const palette = [palBase, xpick(BODY_PALETTE_HINT[c]), xpick(BODY_PALETTE_HINT[c])];
      const scale = xpick([0.9, 1.05, 1.2, 1.35, 1.5, 1.65]);
      const name = uniqueName(usedMonsterNames, () => `${xpick(MONSTER_PREFIX[c])} ${xpick(MONSTER_SUFFIX[c])}`);
      const apool = ABILITY_POOL[role];
      const abilities: AbilityDef[] = xshuffle([...apool]).slice(0, xint(2, 3)).map((a, idx) => ({
        id: `ab_${generated}_${idx}`, name: a.name, kind: a.kind, pct: a.pct, cd: a.cd, range: a.range, radius: a.radius,
        color: palette[2], vfx: a.vfx
      }));
      const hp = Math.round((65 + level * 25) * ROLE_HP[role]);
      const atk = Math.round((9 + level * 3.1) * ROLE_ATK[role]);
      const def = Math.round(2 + level * 0.55);
      const xp = Math.round(xpRewardForLevel(level) * ROLE_XP[role]);
      const drops: { baseId: string; chance: number }[] = [];
      drops.push({ baseId: xrng() < 0.5 ? 'potion_health' : 'potion_mana', chance: 0.28 });
      drops.push({ baseId: xrng() < 0.5 ? 'stone_eq_4' : 'stone_acc_4', chance: 0.16 });
      if (xrng() < 0.3) drops.push({ baseId: xrng() < 0.6 ? K_SCROLL : V_SCROLL, chance: 0.05 });
      if (xrng() < 0.25) drops.push({ baseId: 'dungeon_key', chance: 0.06 });
      monsters.push({
        id: `mon_${generated}`, name, continent: c, level, role, habitat: xpick(HABITAT_POOL[c]), body, parts, palette, scale,
        hp, atk, def, xp, abilities, drops,
        desc: `${name}, a level ${level} ${role} of the highlands of ${cont.name}.`
      });
      generated++;
    }
  }
  // Two more world bosses per continent; the band pair covers 155-200 and the batch 3 band 230-350.
  const EXT_BOSS_LEVELS: [number, number][] = [
    [160, 172], [186, 200], [210, 222], [232, 244], [256, 268], [280, 292], [304, 316], [328, 340], [344, 350]
  ];
  // Titles stay outside the dungeon boss suffix pool, and the names live in their own set, so the 110 dungeons
  // (which name their bosses from usedBossNames) keep the exact names they had before.
  const BOSS_TITLES = ['Ascendant', 'Dreadnought', 'Highlord', 'Worldbreaker', 'Stormlord', 'Warlord', 'Doomlord', 'Skybreaker'];
  const extBossNames = new Set<string>(usedBossNames);
  for (let c = 0; c < 9; c++) {
    const cont = CONTINENTS[c];
    const cc = continentCenter(c);
    for (let j = 0; j < 2; j++) {
      const level = EXT_BOSS_LEVELS[c][j];
      const name = uniqueName(extBossNames, () => `${xpick(MONSTER_PREFIX[c])} ${xpick(BOSS_TITLES)}`);
      const body = xpick(BODY_PLANS);
      const parts = xshuffle(['horns', 'crown', 'armor', 'weapon', 'wings', 'crystals', 'spikes', 'shield']).slice(0, 5);
      const palette = [BODY_PALETTE_HINT[c][0], BODY_PALETTE_HINT[c][1], BODY_PALETTE_HINT[c][2]];
      const angle = (j + 0.5) * 2.6 + c * 0.7;
      const radius = 1260 + j * 280;
      const off = { x: Math.cos(angle) * radius, z: Math.sin(angle) * radius * 1.12 };
      const mechanics = xshuffle([...MECHANIC_POOL]).slice(0, 3);
      const apool = ABILITY_POOL[body === 'golem' || body === 'elemental' ? 'guardian' : 'brute'];
      const abilities: AbilityDef[] = apool.map((a, idx) => ({ id: `wbx_${c}_${j}_${idx}`, name: a.name, kind: a.kind, pct: a.pct * 1.2, cd: a.cd + 1, range: a.range + 1, radius: a.radius + 1.5, color: palette[2], vfx: a.vfx }));
      const loot: { baseId: string; chance: number; count?: number }[] = [
        { baseId: 'coins', chance: 1, count: Math.round(2500 + level * 180) },
        { baseId: 'stone_eq_4', chance: 0.8, count: 1 },
        { baseId: 'stone_acc_4', chance: 0.7, count: 1 },
        { baseId: xrng() < 0.5 ? K_SCROLL : V_SCROLL, chance: 0.55, count: xint(1, 2) },
        { baseId: xpick(ACC_IDS.amulet), chance: 0.28 },
        { baseId: xpick(ACC_IDS.ring), chance: 0.24 },
        { baseId: xpick(ACC_IDS.earring), chance: 0.2 }
      ];
      worldBosses.push({
        id: `wbx_${c}_${j}`, name, continent: c, level, hp: Math.round((65 + level * 25) * 40), atk: Math.round((9 + level * 3.1) * 1.85),
        scale: 2.6 + xrng() * 0.9, body, parts, palette, mechanics, spawn: clearBossSpawn(Math.round(cc.x + off.x), Math.round(cc.z + off.z), c),
        respawn: 240, abilities, loot,
        desc: `${name}, a high world boss of ${cont.name}. ${mechanics.join(', ')}.`
      });
    }
  }
}

// ============ SWORD DROPS (monsters and bosses, levels 1-100) ============
// Every sword has a drop entry in the monster tables and in the boss loot tables. Item level and drop chance
// suit the source level; bosses carry the higher rarities and all three legendary swords.
{
  const usedMonster = new Set<string>();
  for (const m of monsters) {
    if (m.level < 1 || m.level > 100) continue;
    const pool = swordDropsForMonsterLevel(m.level).filter((s) => s.rarity !== 'legendary');
    if (pool.length === 0) continue;
    const pick = pool.find((s) => !usedMonster.has(s.id)) ?? pool[(m.level + m.continent) % pool.length];
    usedMonster.add(pick.id);
    if (!m.drops.some((d) => d.baseId === pick.id)) m.drops.push({ baseId: pick.id, chance: monsterSwordChance(m.level, pick.rarity) });
  }
  for (const s of ALL_COLLECTION_WEAPONS) {
    if (s.rarity === 'legendary' || usedMonster.has(s.id)) continue;
    const cand = monsters.filter((m) => m.level >= s.level && m.level <= 100).sort((a, b) => Math.abs(a.level - s.level) - Math.abs(b.level - s.level))[0];
    if (cand && !cand.drops.some((d) => d.baseId === s.id)) { cand.drops.push({ baseId: s.id, chance: monsterSwordChance(cand.level, s.rarity) }); usedMonster.add(s.id); }
  }

  const usedBoss = new Set<string>();
  for (const b of worldBosses) {
    const eligible = swordDropsForBossLevel(b.level);
    const normal = eligible.filter((s) => s.rarity !== 'legendary' && s.level <= b.level);
    const picks: typeof ALL_COLLECTION_WEAPONS[number][] = normal.filter((s) => !usedBoss.has(s.id)).slice(0, 2);
    if (picks.length === 0 && normal.length > 0) picks.push(normal[normal.length - 1]);
    for (const s of picks) {
      usedBoss.add(s.id);
      if (!b.loot.some((l) => l.baseId === s.id)) b.loot.push({ baseId: s.id, chance: bossSwordChance(b.level, s.rarity), count: 1 });
    }
    for (const s of ALL_COLLECTION_WEAPONS) {
      if (s.rarity !== 'legendary' || s.level > b.level) continue;
      usedBoss.add(s.id);
      if (!b.loot.some((l) => l.baseId === s.id)) b.loot.push({ baseId: s.id, chance: bossSwordChance(b.level, s.rarity), count: 1 });
    }
  }
  for (const s of ALL_COLLECTION_WEAPONS) {
    if (usedBoss.has(s.id)) continue;
    const cand = worldBosses.filter((b) => b.level >= s.level).sort((a, b) => Math.abs(a.level - s.level) - Math.abs(b.level - s.level))[0];
    if (cand && !cand.loot.some((l) => l.baseId === s.id)) { cand.loot.push({ baseId: s.id, chance: bossSwordChance(cand.level, s.rarity), count: 1 }); usedBoss.add(s.id); }
  }
  // Sanity: non-legendary rarity must follow the item level band.
  for (const s of ALL_COLLECTION_WEAPONS) if (s.rarity !== 'legendary' && rarityForSwordLevel(s.level) !== s.rarity) throw new Error(`weapon ${s.id} rarity ${s.rarity} does not fit level ${s.level}`);
}

// ============ ARMOR DROPS (monsters and bosses, levels 1-100 and 130-200) ============
// Same handling as the non-legendary swords: every armor set has a drop entry in the monster tables for the levels of
// its band (batch 1: 1-100, batch 2: 130-200, batch 3: 230-350) and in the boss tables in that band. Item level and chance suit the
// source level; none of the sets are legendary. A set that no boss at or above its item level can carry yet goes on
// the highest-level boss of its band (the batch 2 world bosses stop at level 140).
{
  const usedMonster = new Set<string>();
  for (const m of monsters) {
    if (!armorBandForLevel(m.level)) continue;
    const pool = armorDropsForMonsterLevel(m.level);
    if (pool.length === 0) continue;
    const pick = pool.find((a) => !usedMonster.has(a.id)) ?? pool[(m.level + m.continent) % pool.length];
    usedMonster.add(pick.id);
    if (!m.drops.some((d) => d.baseId === pick.id)) m.drops.push({ baseId: pick.id, chance: monsterArmorChance(m.level, pick.rarity) });
  }
  for (const a of ALL_ARMOR_SETS) {
    if (usedMonster.has(a.id)) continue;
    const band = armorBandForLevel(a.level);
    if (!band) continue;
    const inBandMonsters = monsters.filter((m) => m.level <= band.max);
    const cand = inBandMonsters.filter((m) => m.level >= a.level).sort((x, y) => Math.abs(x.level - a.level) - Math.abs(y.level - a.level))[0]
      ?? inBandMonsters.filter((m) => a.level <= m.level + 6).sort((x, y) => Math.abs(x.level - a.level) - Math.abs(y.level - a.level))[0];
    if (cand && !cand.drops.some((d) => d.baseId === a.id)) { cand.drops.push({ baseId: a.id, chance: monsterArmorChance(cand.level, a.rarity) }); usedMonster.add(a.id); }
  }

  const usedBoss = new Set<string>();
  for (const b of worldBosses) {
    const band = armorBandForLevel(b.level);
    if (!band) continue;
    const eligible = armorDropsForBossLevel(b.level).filter((a) => a.level <= b.level);
    const picks = eligible.filter((a) => !usedBoss.has(a.id)).slice(0, 2);
    if (picks.length === 0 && eligible.length > 0) picks.push(eligible[eligible.length - 1]);
    for (const a of picks) {
      usedBoss.add(a.id);
      if (!b.loot.some((l) => l.baseId === a.id)) b.loot.push({ baseId: a.id, chance: bossArmorChance(b.level, a.rarity), count: 1 });
    }
  }
  for (const a of ALL_ARMOR_SETS) {
    if (usedBoss.has(a.id)) continue;
    const band = armorBandForLevel(a.level);
    if (!band) continue;
    const inBand = worldBosses.filter((b) => b.level >= band.min && b.level <= band.max);
    if (inBand.length === 0) continue;
    const atOrAbove = inBand.filter((b) => b.level >= a.level);
    const pool = atOrAbove.length > 0 ? atOrAbove : inBand;
    const cand = [...pool].sort((x, y) => Math.abs(x.level - a.level) - Math.abs(y.level - a.level) || y.level - x.level)[0];
    if (cand && !cand.loot.some((l) => l.baseId === a.id)) { cand.loot.push({ baseId: a.id, chance: bossArmorChance(cand.level, a.rarity), count: 1 }); usedBoss.add(a.id); }
  }
  for (const a of ALL_ARMOR_SETS) {
    if (rarityForArmorLevel(a.level) !== a.rarity) throw new Error(`armor ${a.id} rarity ${a.rarity} does not fit level ${a.level}`);
    // Armor sets are never legendary: ArmorRarity has only common, uncommon and rare.
  }
}

// ============ DUNGEONS (110) ============
const DUNGEON_COUNTS = [12, 12, 12, 12, 12, 12, 12, 12, 14];
const THEME_BY_CONT: Record<number, string[]> = {
  0: ['Frostbound Barrow', 'Jarl\'s Fjord Hall', 'Rimeveil Cavern'],
  1: ['Eldroot Hollow', 'Thornwood Sanctum', 'Mosslight Grotto'],
  2: ['Fenwater Crypt', 'Sporedeep Warren', 'Drowned Chapel'],
  3: ['Sunscar Tomb', 'Lion\'s Pride Vault', 'Goldgrass Catacomb'],
  4: ['Glacier Vault', 'Frozen God\'s Rib', 'Blue Ice Sanctum'],
  5: ['Cinder Vault', 'Magma Forge', 'Ash King\'s Hall'],
  6: ['Stormcellar', 'Drowned Bastion', 'Sky-Anchor Hold'],
  7: ['Canyon Tomb', 'Scarab Crypt', 'Moonwell Sanctum'],
  8: ['Starfall Archive', 'Glass Cathedral', 'Voidglass Spire']
};
const LAYOUTS = ['linear', 'branching', 'ring', 'cross', 'gauntlet'];
const DUNGEON_PREFIX = ['Hollow', 'Sanctum', 'Vault', 'Crypt', 'Barrow', 'Cradle', 'Gauntlet', 'Reliquary', 'Keep', 'Hall'];
const DUNGEON_ADJ = ['Rimebound', 'Gilded', 'Sunken', 'Howling', 'Emberlit', 'Gloamwoven', 'Starless', 'Thunderwrought', 'Mossgrown', 'Sorrowful', 'Radiant', 'Frostveiled'];
const usedDungeonNames = new Set<string>();
const dungeons: DungeonDef[] = [];
let dIdx = 0;
for (let c = 0; c < 9; c++) {
  const cont = CONTINENTS[c];
  const cc = continentCenter(c);
  // Dungeon enemy lists keep drawing from the original 400 monsters, so the generated dungeons stay exactly as before.
  const contMonsters = monsters.slice(0, BASE_MONSTER_COUNT).filter((m) => m.continent === c);
  for (let k = 0; k < DUNGEON_COUNTS[c]; k++) {
    const tier = dIdx % 3;
    const setIdx = dIdx % 10;
    const tierSets = sets.filter((s) => s.tier === tier);
    const setA = tierSets[setIdx % tierSets.length];
    const setB = tierSets[(setIdx + 3) % tierSets.length];
    const level = tier === 0 ? 15 + ((dIdx * 7) % 41) : tier === 1 ? 60 + ((dIdx * 13) % 81) : 150;
    const name = uniqueName(usedDungeonNames, () => `The ${pickR(DUNGEON_ADJ)} ${pickR(DUNGEON_PREFIX)} of ${pickR(THEME_BY_CONT[c])}`);
    const theme = pickR(THEME_BY_CONT[c]);
    const angle = (k / DUNGEON_COUNTS[c]) * Math.PI * 2 + c * 0.7 + 0.4;
    const radius = 420 + (k % 4) * 260 + rnd() * 80;
    let x = cc.x + Math.cos(angle) * radius, z = cc.z + Math.sin(angle) * radius * 1.15;
    // Keep entrances clear of towns.
    for (const t of towns) { const dx = x - t.x, dz = z - t.z; const d = Math.hypot(dx, dz); if (d < 160) { x += (dx / (d || 1)) * 220; z += (dz / (d || 1)) * 220; } }
    const enemyCount = 3 + (k % 2);
    const enemyIds: string[] = [];
    const pool = shuffle([...contMonsters]);
    for (let e = 0; e < enemyCount && e < pool.length; e++) enemyIds.push(pool[e].id);
    const bossBody = pickR(BODY_PLANS);
    const bossParts = shuffle(['horns', 'crown', 'armor', 'weapon', 'shield', 'crystals', 'wings', 'spikes']).slice(0, 4);
    const bossPalette = [BODY_PALETTE_HINT[c][0], BODY_PALETTE_HINT[c][1], BODY_PALETTE_HINT[c][2]];
    const bpool = ABILITY_POOL[pickR(['brute', 'guardian', 'caster'])];
    const bossAbilities: AbilityDef[] = bpool.slice(0, 3).map((a, idx) => ({ id: `db_${dIdx}_${idx}`, name: a.name, kind: a.kind, pct: a.pct * 1.35, cd: a.cd + 1, range: a.range + 1, radius: a.radius + 1.5, color: bossPalette[2], vfx: a.vfx }));
    const bossLevel = clamp(tier === 0 ? 20 + k * 3 : tier === 1 ? 65 + ((k * 7) % 70) : 150, 1, 150);
    const mechanic = ['Rune Seals', 'Timed Gates', 'Sweeping Breath', 'Add Wave', 'Shield Break', 'Rotating Beams', 'Frozen Ground'][dIdx % 7];
    const boss: BossDef = {
      name: uniqueName(usedBossNames, () => `${pickR(MONSTER_PREFIX[c])} ${pickR(['Overlord', 'Archon', 'Tyrant', 'Sovereign', 'Devourer', 'Hierophant', 'Colossus', 'Revenant'])}`),
      body: bossBody, parts: bossParts, palette: bossPalette, scale: 1.65 + rnd() * 0.5,
      hp: Math.round((65 + bossLevel * 25) * 14), atk: Math.round((9 + bossLevel * 3.1) * 1.45), abilities: bossAbilities, mechanic, desc: `${theme} boss. Mechanic: ${mechanic}.`
    };
    const xp = Math.round(xpRewardForLevel(bossLevel) * 9);
    const coins = Math.round(600 + bossLevel * 220);
    dungeons.push({
      id: `dgn_${String(dIdx).padStart(3, '0')}`, name, continent: c, theme, level, tier, seed: 7000 + dIdx * 97,
      layout: LAYOUTS[dIdx % LAYOUTS.length], rooms: 5 + (dIdx % 4), enemyIds, boss, setId: setA.id, setIds: [setA.id, setB.id],
      pos: { x: Math.round(x), z: Math.round(z) }, mechanic, xp, coins,
      desc: `${name} is a level ${level} dungeon in ${cont.name}. Boss: ${boss.name}. Drops ${setA.name} and ${setB.name} set pieces.`
    });
    dIdx++;
  }
}

// ============ QUESTS ============
const quests: QuestDef[] = [];
const usedQuestIds = new Set<string>();
function addQuest(q: Omit<QuestDef, 'id'> & { id?: string }): QuestDef {
  let id = q.id ?? `q_${quests.length}`;
  let k = 2; while (usedQuestIds.has(id)) { id = `${q.id ?? 'q'}_${k++}`; }
  usedQuestIds.add(id);
  const quest: QuestDef = { ...q, id } as QuestDef;
  quests.push(quest);
  return quest;
}
// Starter chain for Vardfjell.
const c0Dungeons = dungeons.filter((d) => d.continent === 0);
const c0Monsters = monsters.filter((m) => m.continent === 0);
const c0Boss = worldBosses.find((b) => b.continent === 0);
addQuest({ id: 'q_start_kill', title: 'First Blood', desc: `Defeat 5 creatures outside Hearthvale.`, kind: 'kill', target: 'any', count: 5, minLevel: 1, continent: 0, xp: Math.round(xpRewardForLevel(3) * 2), coins: 300, next: 'q_start_landmark' });
addQuest({ id: 'q_start_landmark', title: 'The Titan\'s Spine', desc: `Visit ${CONTINENTS[0].landmark} in Vardfjell.`, kind: 'visit', target: 'landmark_0', count: 1, minLevel: 1, continent: 0, xp: Math.round(xpRewardForLevel(5) * 2), coins: 400, item: 'elixir_hero', next: 'q_start_dungeon' });
addQuest({ id: 'q_start_dungeon', title: 'Into the Barrow', desc: `Clear ${c0Dungeons[0].name} and defeat its boss.`, kind: 'dungeon', target: c0Dungeons[0].id, count: 1, minLevel: 5, continent: 0, xp: Math.round(xpRewardForLevel(10) * 3), coins: 1200, item: 'potion_mana', next: 'q_start_job' });
addQuest({ id: 'q_start_job', title: 'The First Path', desc: 'Reach level 15 and choose your job at a Job Master.', kind: 'job', target: '0', count: 1, minLevel: 15, continent: 0, xp: Math.round(xpRewardForLevel(16) * 2), coins: 3000, item: 'elixir_hero', next: 'q_start_finish' });
addQuest({ id: 'q_start_finish', title: 'Trial of the First Path', desc: 'Defeat the world boss of Vardfjell.', kind: 'boss', target: c0Boss ? c0Boss.id : 'any', count: 1, minLevel: 20, continent: 0, xp: Math.round(xpRewardForLevel(20) * 4), coins: 6000, item: 'potion_health' });

for (const c of CONTINENTS) {
  const cd = dungeons.filter((d) => d.continent === c.id);
  const cm = monsters.filter((m) => m.continent === c.id);
  const cb = worldBosses.filter((b) => b.continent === c.id);
  const minL = c.levels[0];
  const chain: Omit<QuestDef, 'id'>[] = [
    { title: `${c.name}: Wayfarer's Road`, desc: `Defeat 12 creatures in ${c.name}.`, kind: 'kill', target: 'any', count: 12, minLevel: minL, continent: c.id, xp: Math.round(xpRewardForLevel(minL) * 2.2), coins: Math.round(300 + minL * 60) },
    { title: `The Heart of ${c.name}`, desc: `Visit ${c.landmark} in ${c.name}.`, kind: 'visit', target: `landmark_${c.id}`, count: 1, minLevel: minL, continent: c.id, xp: Math.round(xpRewardForLevel(minL) * 2.5), coins: Math.round(250 + minL * 55), item: 'elixir_hero' },
    { title: `${cd[0].name}`, desc: `Clear ${cd[0].name} and defeat ${cd[0].boss.name}.`, kind: 'dungeon', target: cd[0].id, count: 1, minLevel: minL, continent: c.id, xp: Math.round(xpRewardForLevel(minL + 4) * 3.2), coins: Math.round(500 + minL * 80), item: 'elixir_hero' },
    { title: `Hunt in ${c.name}`, desc: `Defeat 25 more creatures in ${c.name}.`, kind: 'kill', target: 'any', count: 25, minLevel: minL, continent: c.id, xp: Math.round(xpRewardForLevel(minL + 6) * 2.6), coins: Math.round(400 + minL * 70) },
    { title: cb[0] ? cb[0].name : `${cd[1].name}`, desc: cb[0] ? `Defeat the world boss ${cb[0].name}.` : `Clear ${cd[1].name}.`, kind: cb[0] ? 'boss' : 'dungeon', target: cb[0] ? cb[0].id : cd[1].id, count: 1, minLevel: minL + 5, continent: c.id, xp: Math.round(xpRewardForLevel(minL + 8) * 4.2), coins: Math.round(900 + minL * 100), item: 'potion_health' },
    { title: `${cd[1].name}`, desc: `Clear ${cd[1].name} and defeat ${cd[1].boss.name}.`, kind: 'dungeon', target: cd[1].id, count: 1, minLevel: minL + 8, continent: c.id, xp: Math.round(xpRewardForLevel(minL + 10) * 3.4), coins: Math.round(700 + minL * 95), item: 'potion_mana' }
  ];
  for (const q of chain) addQuest({ ...q });
}
// Job milestones and upgrade tutorial.
addQuest({ id: 'q_job_60', title: 'The Second Path', desc: 'Reach level 60 and advance your job at a Job Master.', kind: 'job', target: '1', count: 1, minLevel: 60, continent: -1, xp: Math.round(xpRewardForLevel(60) * 1.5), coins: 30000, item: 'elixir_hero' });
addQuest({ id: 'q_job_150', title: 'Ascension', desc: 'Reach level 150 and take your final job form.', kind: 'job', target: '2', count: 1, minLevel: 150, continent: -1, xp: 0, coins: 150000, item: 'elixir_hero' });
addQuest({ id: 'q_upgrade_1', title: 'Temper the Steel', desc: 'Upgrade any weapon, armor, or accessory at a forge. This first lesson gives you one K-Scroll and one Chipped Upgrade Stone to use.', kind: 'upgrade', target: 'any', count: 1, minLevel: 3, continent: -1, xp: Math.round(xpRewardForLevel(5) * 1.5), coins: 500, item: K_SCROLL, item2: 'stone_eq_1' });

// ============ SHOPS ============
const shops: ShopStock[] = towns.map((t) => {
  const c = CONTINENTS[t.continent];
  const band = t.continent < 3 ? 0 : t.continent < 6 ? 1 : 2;
  // NPC shops never sell equipment or accessory upgrade stones. Stones only come from gameplay rewards and drops.
  const ids: string[] = ['potion_health', 'potion_mana', 'elixir_hero', K_SCROLL, V_SCROLL];
  if (t.capital) ids.push('dungeon_key');
  const gearTier = Math.min(2, band);
  for (const line of JOB_LINES) {
    for (const slot of ['weapon', 'chest', 'boots'] as const) {
      const id = `reg_${line.id}_t${gearTier}_v0_${slot}`;
      if (itemMap.has(id)) ids.push(id);
    }
  }
  const accTier = t.continent < 3 ? 0 : t.continent < 6 ? 1 : t.continent < 8 ? 2 : 3;
  for (const slot of ACC_SLOTS_BASE) ids.push(`acc_${slot}_t${accTier}_v0`);
  return { id: t.id, items: ids };
});

// ============ OUTPUT ============
mkdirSync(OUT, { recursive: true });
const itemsPath = resolve(OUT, 'items.json');
let previousItemCount: number | null = null;
try { previousItemCount = JSON.parse(readFileSync(itemsPath, 'utf8')).items.length; } catch { /* first run */ }
if (previousItemCount !== null && items.length < previousItemCount) {
  throw new Error(`Item count guard: items.json had ${previousItemCount} items, generator produced ${items.length}. Refusing to write (a build must not shrink items.json).`);
}
const writeJson = (name: string, data: unknown) => writeFileSync(resolve(OUT, name), JSON.stringify(data));
writeJson('items.json', { items, sets });
writeJson('monsters.json', { monsters });
writeJson('dungeons.json', { dungeons });
writeJson('world.json', { towns, landmarks, worldBosses, quests, shops });

console.log(`Generated: ${items.length} items, ${sets.length} sets, ${monsters.length} monsters, ${worldBosses.length} world bosses, ${dungeons.length} dungeons, ${quests.length} quests, ${towns.length} towns, ${landmarks.length} landmarks`);
