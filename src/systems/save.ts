// Local save system: IndexedDB with localStorage fallback. Only deltas are saved; the world is rebuilt from seeds.
import type { PlayerSave, ItemInstance } from '../../shared/types';
import { DEFAULT_RACE, raceById } from '../../shared/races';
import { SAVE_VERSION, DEFAULT_SETTINGS, EMPTY_ATTRS, QUALITY_PRESETS, TRIAL_DAYS, type QualityName } from '../../shared/constants';
import { PETS } from '../../shared/pets';
import { FASHION_SETS } from '../../shared/fashion';
import { TOWN_PLACES, continentCenter } from '../../shared/constants';
import { CITADEL_SPEC } from '../../shared/citadelSpec';
import { makeUid } from '../../shared/rng';
import { loadContent } from '../data';

const DB_NAME = 'aetherfall';
const STORE = 'saves';
const KEY = 'main';
const LS_KEY = 'aetherfall_save_main';
const LS_TOKEN = 'aetherfall_player_token';

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}

export function getPlayerToken(): string {
  try {
    let t = localStorage.getItem(LS_TOKEN);
    if (!t) { t = makeUid('plr'); localStorage.setItem(LS_TOKEN, t); }
    return t;
  } catch { return 'local_player'; }
}

export function inviteCodeFromToken(token: string): string {
  let h = 2166136261;
  for (let i = 0; i < token.length; i++) { h ^= token.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36).toUpperCase().padStart(7, '0').slice(0, 7);
}

export function newSave(name: string): PlayerSave {
  const c = continentCenter(TOWN_PLACES[0].continent);
  const inv: ItemInstance[] = [
    { uid: makeUid(), baseId: 'potion_health', plus: 0, count: 3 },
    { uid: makeUid(), baseId: 'potion_mana', plus: 0, count: 2 },
    { uid: makeUid(), baseId: 'adv_sword', plus: 0, count: 1 },
    { uid: makeUid(), baseId: 'adv_armor', plus: 0, count: 1 }
  ];
  const sword = inv[2], armor = inv[3];
  return {
    version: SAVE_VERSION,
    name: name.trim().slice(0, 20),
    createdAt: Date.now(),
    xp: 0,
    lineId: null,
    tier: 0,
    race: DEFAULT_RACE,
    // Clear south gate avenue: yaw 0 faces south (+z), straight down the avenue to the open south gate and road. The
    // camera sits behind the hero to the north, with the central monument behind the camera (see src/world/townClear.ts).
    pos: { x: c.x + TOWN_PLACES[0].ox, y: TOWN_PLACES[0].y, z: c.z + TOWN_PLACES[0].oz + CITADEL_SPEC.spawnLocalZ, yaw: 0 },
    hp: 260, mp: 110,
    inventory: inv.slice(0, 2),
    equipment: { weapon: sword, chest: armor },
    coins: '1500',
    diamonds: '0',
    bank: [],
    guildhouse: { owned: false, tier: 0, townId: '', furniture: [] },
    quests: { active: {}, completed: [], claimed: [] },
    clearedDungeons: [],
    visitedTowns: [],
    bossKills: 0,
    arenaWins: 0,
    arenaLosses: 0,
    playTime: 0,
    attrs: { ...EMPTY_ATTRS },
    attrPoints: 0,
    rebirths: 0,
    pets: [],
    mounts: [],
    activePet: null,
    activeMount: null,
    mountActive: false,
    fashions: [],
    activeFashion: null,
    trial: { petId: null, fashionId: null, until: 0 },
    mail: [],
    itemAmpUntil: 0,
    settings: { ...DEFAULT_SETTINGS },
    flags: {}
  };
}

/** Gives a brand-new hero one random pickup pet and one random fashion set, borrowed for 7 days (separate from the 100-slot bag). */
export function applyNewPlayerGifts(save: PlayerSave, rng: () => number = Math.random): void {
  const pet = PETS[Math.floor(rng() * PETS.length) % PETS.length];
  const fashion = FASHION_SETS[Math.floor(rng() * FASHION_SETS.length) % FASHION_SETS.length];
  save.trial = { petId: pet.id, fashionId: fashion.id, until: Date.now() + TRIAL_DAYS * 24 * 60 * 60 * 1000 };
  save.activePet = pet.id;
  save.activeFashion = fashion.id;
  save.flags['gift_notice'] = 1;
}

export function trialDaysLeft(save: PlayerSave, now = Date.now()): number {
  if (!save.trial || !save.trial.until) return 0;
  return Math.max(0, Math.ceil((save.trial.until - now) / 86_400_000));
}
export function trialExpired(save: PlayerSave, now = Date.now()): boolean {
  return !!save.trial && !!save.trial.until && !!((save.trial.petId || save.trial.fashionId) && now > save.trial.until);
}
export function mailGift(coins: string): { id: string; from: string; subject: string; body: string; ts: number; read: boolean; coins: string } {
  return { id: makeUid('mail'), from: 'Citadel Steward', subject: 'Welcome to Heavens Age', body: 'Your citadel welcomes you. A pickup pet and a fashion set are on loan to you for 7 days. Open your Hero sheet to see them.', ts: Date.now(), read: false, coins };
}

export function normalizeSave(raw: any): PlayerSave | null {
  if (!raw || typeof raw !== 'object' || !raw.name) return null;
  const base = newSave(String(raw.name));
  const s: PlayerSave = { ...base, ...raw };
  s.version = SAVE_VERSION;
  // Race is validated on load too: old saves without a race, or unknown ids, fall back to human.
  s.race = raceById(raw.race).id;
  s.settings = { ...base.settings, ...(raw.settings ?? {}) };
  if (!(s.settings.quality in QUALITY_PRESETS)) s.settings.quality = 'high';
  if (typeof s.settings.qualityLocked !== 'boolean') s.settings.qualityLocked = false;
  if (s.settings.hudScale !== 'small' && s.settings.hudScale !== 'normal' && s.settings.hudScale !== 'large') s.settings.hudScale = 'normal';
  if (typeof s.settings.hudDim !== 'boolean') s.settings.hudDim = true;
  s.settings.shakeScale = Number.isFinite(s.settings.shakeScale) ? Math.max(0, Math.min(1, s.settings.shakeScale as number)) : 1;
  if (typeof s.settings.showGear !== 'boolean') s.settings.showGear = true;
  s.attrs = { ...EMPTY_ATTRS, ...(raw.attrs ?? {}) };
  s.attrPoints = Number.isFinite(raw.attrPoints) ? raw.attrPoints : 0;
  s.rebirths = Number.isFinite(raw.rebirths) ? raw.rebirths : 0;
  s.quests = { active: {}, completed: [], claimed: [], ...(raw.quests ?? {}) };
  s.guildhouse = { owned: false, tier: 0, townId: '', furniture: [], ...(raw.guildhouse ?? {}) };
  s.inventory = Array.isArray(raw.inventory) ? raw.inventory : [];
  s.bank = Array.isArray(raw.bank) ? raw.bank : [];
  s.equipment = raw.equipment && typeof raw.equipment === 'object' ? raw.equipment : {};
  s.pets = Array.isArray(raw.pets) ? raw.pets : [];
  s.mounts = Array.isArray(raw.mounts) ? raw.mounts : [];
  s.fashions = Array.isArray(raw.fashions) ? raw.fashions : [];
  s.activePet = raw.activePet ?? null;
  s.activeMount = raw.activeMount ?? null;
  s.activeFashion = raw.activeFashion ?? null;
  s.trial = { petId: null, fashionId: null, until: 0, ...(raw.trial ?? {}) };
  s.mail = Array.isArray(raw.mail) ? raw.mail : [];
  s.mountActive = !!raw.mountActive;
  s.itemAmpUntil = Number.isFinite(raw.itemAmpUntil) ? raw.itemAmpUntil : 0;
  s.clearedDungeons = Array.isArray(raw.clearedDungeons) ? raw.clearedDungeons : [];
  s.visitedTowns = Array.isArray(raw.visitedTowns) ? raw.visitedTowns : [];
  s.flags = raw.flags && typeof raw.flags === 'object' ? raw.flags : {};
  s.coins = typeof raw.coins === 'string' ? raw.coins : '0';
  s.diamonds = typeof raw.diamonds === 'string' ? raw.diamonds : '0';
  return s;
}

export async function loadSave(): Promise<PlayerSave | null> {
  try {
    const db = await openDb();
    if (db) {
      const raw = await new Promise<any>((resolve) => {
        try {
          const tx = db.transaction(STORE, 'readonly');
          const req = tx.objectStore(STORE).get(KEY);
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(null);
        } catch { resolve(null); }
      });
      if (raw) return normalizeSave(raw);
    }
  } catch { /* fall through */ }
  try {
    const ls = localStorage.getItem(LS_KEY);
    if (ls) return normalizeSave(JSON.parse(ls));
  } catch { /* ignore */ }
  return null;
}

let saveQueue: Promise<void> = Promise.resolve();

export function saveGame(save: PlayerSave): Promise<void> {
  const copy = JSON.parse(JSON.stringify(save));
  saveQueue = saveQueue.then(async () => {
    let ok = false;
    try {
      const db = await openDb();
      if (db) {
        ok = await new Promise<boolean>((resolve) => {
          try {
            const tx = db.transaction(STORE, 'readwrite');
            tx.objectStore(STORE).put(copy, KEY);
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => resolve(false);
            tx.onabort = () => resolve(false);
          } catch { resolve(false); }
        });
      }
    } catch { ok = false; }
    try { localStorage.setItem(LS_KEY, JSON.stringify(copy)); } catch { /* quota: IndexedDB is primary */ }
    void ok;
  }).catch(() => {});
  return saveQueue;
}

export async function deleteSave(): Promise<void> {
  try { localStorage.removeItem(LS_KEY); } catch { /* ignore */ }
  try {
    const db = await openDb();
    if (db) {
      await new Promise<void>((resolve) => {
        try { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).delete(KEY); tx.oncomplete = () => resolve(); tx.onerror = () => resolve(); } catch { resolve(); }
      });
    }
  } catch { /* ignore */ }
}
