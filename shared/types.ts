// Shared content and save types for Heavens Age.

export type Slot = 'weapon' | 'helm' | 'chest' | 'gauntlets' | 'leggings' | 'boots' | 'amulet' | 'earring' | 'bracelet' | 'ring1' | 'ring2';
export const GEAR_SLOTS: Slot[] = ['weapon', 'helm', 'chest', 'gauntlets', 'leggings', 'boots'];
export const ACC_SLOTS: Slot[] = ['amulet', 'earring', 'bracelet', 'ring1', 'ring2'];
export const ALL_SLOTS: Slot[] = [...GEAR_SLOTS, ...ACC_SLOTS];

export type ItemKind = 'weapon' | 'armor' | 'accessory' | 'stone_eq' | 'stone_acc' | 'scroll' | 'consumable' | 'trophy';
export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'celestial';

export interface StatBlock {
  attack: number;
  defense: number;
  crit: number;
  haste: number;
  range: number;
  healing: number;
  petPower: number;
}

export interface ItemBase {
  id: string;
  name: string;
  kind: ItemKind;
  slot?: Slot;
  rarity: Rarity;
  level: number;
  line?: string;
  tier?: number;
  setId?: string;
  weaponType?: 'greatsword' | 'axe' | 'staff' | 'bow' | 'scepter' | 'orb';
  stats: Partial<StatBlock>;
  price: number;
  stack: boolean;
  icon: string;
  desc: string;
  glow?: number;
}

export interface SetBonus { count: number; desc: string; stats: Partial<StatBlock>; }
export interface SetDef {
  id: string;
  name: string;
  line: string;
  tier: number;
  pieces: string[];
  bonuses: SetBonus[];
}

export interface ItemInstance {
  uid: string;
  baseId: string;
  plus: number;
  count: number;
}

export interface AbilityDef {
  id: string;
  name: string;
  kind: 'melee' | 'burst' | 'ring' | 'line' | 'cone';
  pct: number;
  cd: number;
  range: number;
  radius: number;
  color: number;
  vfx: string;
}

export interface MonsterDef {
  id: string;
  name: string;
  continent: number;
  level: number;
  role: string;
  habitat: string;
  body: string;
  parts: string[];
  palette: number[];
  scale: number;
  hp: number;
  atk: number;
  def: number;
  xp: number;
  abilities: AbilityDef[];
  drops: { baseId: string; chance: number }[];
  desc: string;
}

export interface WorldBossDef {
  id: string;
  name: string;
  continent: number;
  level: number;
  hp: number;
  atk: number;
  scale: number;
  body: string;
  parts: string[];
  palette: number[];
  mechanics: string[];
  spawn: { x: number; z: number };
  respawn: number;
  abilities: AbilityDef[];
  loot: { baseId: string; chance: number; count?: number }[];
  desc: string;
}

export interface BossDef {
  name: string;
  body: string;
  parts: string[];
  palette: number[];
  scale: number;
  hp: number;
  atk: number;
  abilities: AbilityDef[];
  mechanic: string;
  desc: string;
}

export interface DungeonDef {
  id: string;
  name: string;
  continent: number;
  theme: string;
  level: number;
  tier: number;
  seed: number;
  layout: string;
  rooms: number;
  enemyIds: string[];
  boss: BossDef;
  setId: string;
  setIds: string[];
  pos: { x: number; z: number };
  mechanic: string;
  xp: number;
  coins: number;
  desc: string;
}

export interface TownDef {
  id: string;
  name: string;
  continent: number;
  capital: boolean;
  x: number;
  y: number;
  z: number;
  desc: string;
}

export interface LandmarkDef {
  id: string;
  name: string;
  continent: number;
  type: string;
  x: number;
  z: number;
  desc: string;
}

export interface QuestDef {
  id: string;
  title: string;
  desc: string;
  kind: 'kill' | 'visit' | 'dungeon' | 'boss' | 'upgrade' | 'job';
  target: string;
  count: number;
  minLevel: number;
  continent: number;
  xp: number;
  coins: number;
  item?: string;
  item2?: string;
  next?: string;
  auto?: boolean;
}

export interface ShopStock { id: string; items: string[]; }

export interface ContentPack {
  towns: TownDef[];
  landmarks: LandmarkDef[];
  monsters: MonsterDef[];
  worldBosses: WorldBossDef[];
  dungeons: DungeonDef[];
  items: ItemBase[];
  sets: SetDef[];
  quests: QuestDef[];
  shops: ShopStock[];
}

// ---------- Save data ----------
export interface GuildhouseSave {
  owned: boolean;
  tier: number;
  townId: string;
  furniture: { id: string; x: number; z: number; rot: number }[];
}

export interface TrialGift {
  petId: string | null;
  fashionId: string | null;
  until: number; // timestamp in ms; 0 when no gift is held
}

export interface MailMessage { id: string; from: string; subject: string; body: string; ts: number; read: boolean; coins?: string; }

export interface QuestState {
  active: Record<string, number>;
  completed: string[];
  claimed: string[];
}

export interface SettingsSave {
  quality: 'low' | 'medium' | 'high' | 'ultra';
  /** True when the player picked a preset in the menu; false means the device picker chooses on load. */
  qualityLocked?: boolean;
  volume: number;
  sensitivity: number;
  showPerf: boolean;
  /** Main-screen HUD size chosen by the player. */
  hudScale: 'small' | 'normal' | 'large';
  /** Fade the player bar, quest tracker, minimap and hotbar after a few idle seconds. */
  hudDim: boolean;
  /** Camera shake scale chosen in the menu: 0 = off, 0.5 = low, 1 = full. */
  shakeScale?: number;
  /** True when worn armor and the held weapon are drawn on the hero. False hides them but keeps the gear equipped. */
  showGear?: boolean;
}

export interface PlayerSave {
  version: number;
  name: string;
  /** Race id from shared/races.ts. Missing on old saves, which count as human. */
  race?: string;
  createdAt: number;
  xp: number;
  level?: number;
  lineId: string | null;
  tier: number;
  pos: { x: number; y: number; z: number; yaw: number };
  hp: number;
  mp: number;
  inventory: ItemInstance[];
  equipment: Partial<Record<Slot, ItemInstance>>;
  coins: string;
  diamonds: string;
  bank: ItemInstance[];
  guildhouse: GuildhouseSave;
  quests: QuestState;
  clearedDungeons: string[];
  visitedTowns: string[];
  bossKills: number;
  arenaWins: number;
  arenaLosses: number;
  playTime: number;
  attrs: { might: number; agi: number; int: number; vit: number; spr: number };
  attrPoints: number;
  rebirths: number;
  pets: string[];
  mounts: string[];
  activePet: string | null;
  activeMount: string | null;
  mountActive: boolean;
  fashions: string[];
  activeFashion: string | null;
  trial: TrialGift;
  mail: MailMessage[];
  itemAmpUntil: number;
  settings: SettingsSave;
  flags: Record<string, number>;
  role?: string;
  walletCents?: number;
  guildId?: number | null;
  guild?: { id: number; name: string; ownerAccount: number; bank: string; members: { accountId: number; name: string; level: number; role: string }[] } | null;
  citadels?: Record<string, { continent: number; guildId: number; guildName: string; tax: number; power: number; since: number; until: number }>;
  siege?: { open: boolean; startsAt: number; endsAt: number; nextAt: number; label: string };
  questExt?: any;
}

export interface PendingLoot {
  baseId: string;
  count: number;
}
