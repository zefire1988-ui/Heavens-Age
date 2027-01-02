// Core game loop and player state.
import * as THREE from 'three';
import type { EngineRenderer } from './renderer';
import type { Input } from './input';
import type { GameAudio } from './audio';
import { World } from '../world/world';
import { createDungeon, type DungeonRuntime } from '../world/dungeon';
import { Effects } from '../vfx/effects';
import { SlowMoTimer, bladeTrailSpan } from '../../shared/vfx';
import { HeroRig, heroDetailForQuality, HERO_RIM_INTENSITY, HERO_FILL_INTENSITY, type RigAnim } from '../entities/rig';
import { getMonsterTemplate, cloneCreature, getPetVisual, clonePetVisual, getMountVisual, type CreatureRefs, type PetVisual, type MountVisual } from '../entities/creatures';
import { setMonsterTexQuality } from '../core/monsterTex4k';
import { monsterFamilyFor, monsterFamilyForBoss, type MonsterFamily } from '../../shared/monsterLook';
import type { Content } from '../data';
import type { BossDef, DungeonDef, ItemBase, ItemInstance, MonsterDef, PlayerSave, QuestDef, Slot, WorldBossDef } from '../../shared/types';
import {
  CONTINENTS, QUALITY_PRESETS, OMEGA_PER_DIAMOND, K_SCROLL, V_SCROLL, GEAR_STONES, ACC_STONES, GEAR_MAX, ACC_MAX,
  EMPTY_ATTRS, type QualityName, type AttrBlock, jobLine, jobFor, JOB_LINES, LEVEL_CAP, REBIRTH_LEVEL,
  RARE_DROP_BASE, RARE_DROP_AMP, ITEM_AMP_MS, levelFromXp, xpForLevel, xpToNext, jobGateFor, clampXpForGates,
  INVENTORY_SIZE, BANK_SIZE, TRIAL_RENEW_PRICE
} from '../../shared/constants';
import { computeStats, playerDamage, monsterDamage, planUpgrade, formatCoins, xpRewardForLevel, isAccessorySlot, RARITY_COLORS, slotAccepts } from '../../shared/formulas';
import type { DerivedStats } from '../../shared/formulas';
import { BASIC_ATTACKS, skillsFor, type BasicAttack } from '../../shared/jobs';
import { ATTACK_PHASES, RANGED_PHASES, CAST_PHASES, ATTACK_DUR, CAST_DUR, MOB_ATTACK_DUR, ATTACK_BUFFER, HITSTOP, swingVariant, swingClip, inActive, mobSwingAngle, contactTime, type ClipPhases } from '../../shared/anim';
import { continentAt, slopeAt, TOWN_FLATS } from '../../shared/world-data';
import { landFieldAt, isLandAt, clampWalkStep } from '../../shared/continentShapes';
import { fastTravelRefusal, nearestTownInZone } from '../../shared/continentZones';
import { subBiomeAt, subBiomeForMonster } from '../../shared/biomes';
import { COURT_PROPS } from '../../shared/citadelSpec';
import { pickTapInteract, NPC_TALK_RANGE } from './tapInteract';
import { applyFloorSurface, CLIMB_LIMIT, STEP_LIMIT, stepOnFloor, type FallState, type FloorMoveResult, type FloorSample } from '../world/floorField';
import { PETS, MOUNTS, findPet, findMount, MOUNT_SPEED_MPS, MOUNT_SPEED_MPH } from '../../shared/pets';
import { HERO_RUN_MPS, HERO_SPRINT_MULT } from '../../shared/movement';
import { FASHION_SETS, findFashion } from '../../shared/fashion';
import { clamp, lerp, makeUid } from '../../shared/rng';
import { addItem, removeByBaseId, removeByUid, equipFromInventory, unequipToInventory, hasCelestialGear, weaponPlus, addToBag, countCarried, findInstance } from '../systems/inventory';
import { addXp as addXpPure, chooseJob as chooseJobPure, advanceJob as advanceJobPure, performRebirth as performRebirthPure, restatAttributes, allocateAttr, canRestatNow, canRebirth, jobGate, levelOf, rebirthBonusPercent } from '../systems/progression';
import { saveGame, trialDaysLeft, trialExpired } from '../systems/save';
import { inTownSafeZone, inTownSpawnExclusion, monsterMayStep, openWorldEngageAllowed } from './spawnRules';
import { huntingGroundsForContinent, inHuntingGroundReserve, starterTownAt, starterLevelBand, type HuntingGround } from './wilds';
import { getTextures } from './textures';
import { stdMat } from './materials';
import { activeEvent } from '../../shared/events';
import { mergeGuestDaily, progressGuestDaily, takeGuestDaily, utcDayKey, type GuestDailyKind, type GuestDailyStore } from './guestDaily';
import { holidayBossForEvent, holidayBossStats, WEAK_OPEN_SECONDS, type HolidayBossDef } from '../../shared/holidayBosses';
import { SWORD_BY_ID } from '../../shared/swordCollection';
import { ARMOR_BY_ID, SET_LOOKS, type GearLookSlot } from '../../shared/armorSets';
import { getHolidayTemplate } from '../entities/holidayBosses';
import { lockReach, lockEndReason, stepLockChase, type ChaseStep } from './attackLock';

/** Live holiday event as served by /api/events/status (server keeps the schedule). */
interface HolidayLive { id: string; name: string; icon: string; palette: number[]; bossId: string }

export interface GameUi {
  toast(msg: string, kind?: string): void;
  log(msg: string, channel?: string): void;
  flash(color: number, strength: number): void;
  banner(title: string, sub: string): void;
  prompt(text: string | null): void;
  openService(npcType: string, npcName: string, townId: string): void;
  openDungeonPortal(def: DungeonDef): void;
  panelDirty(): void;
  partyHudUpdate(): void;
  hudDirty(): void;
  arenaResult(result: 'win' | 'lose', text: string): void;
  lootToast(msg: string, rarity: string): void;
  closeTopPanel(): void;
  showDuelPrompt(from: string, name: string): void;
  duelHudUpdate(): void;
  bossReward(title: string, sub: string, lines: string[]): void;
  refreshHudScale(): void;
  refreshHudDim(): void;
  wakeHud(): void;
}
export interface PerfMetrics { frameMs: number; avgFrameMs: number; fps: number; loadMs: number; quality: QualityName; drawCalls: number; triangles: number; chunks: number; }
export interface InteractTarget { type: 'npc' | 'portal' | 'exit' | 'crystal'; label: string; npcType?: string; npcName?: string; townId?: string; portal?: DungeonDef; }

interface MobAbility { name: string; kind: string; pct: number; cd: number; range: number; radius: number; color: number; vfx: string; }
interface Mob {
  uid: string; kind: 'monster' | 'worldboss' | 'dungeonboss' | 'arena'; defId: string; name: string; level: number;
  hp: number; maxHp: number; atk: number; def: number; xp: number; radius: number;
  group: THREE.Group; refs: CreatureRefs | null; rig: HeroRig | null;
  x: number; y: number; z: number; homeX: number; homeZ: number; yaw: number;
  dead: boolean; aggro: boolean; state: 'idle' | 'chase' | 'attack'; attackCd: number; abilityCd: number[];
  abilities: MobAbility[]; drops: { baseId: string; chance: number; count?: number }[]; special?: { kind: 'dungeon'; def: DungeonDef } | { kind: 'worldboss'; def: WorldBossDef } | { kind: 'holiday'; def: HolidayBossDef };
  /** Holiday boss: seconds left with the weak point open, and the glowing weak mesh. */
  exposed?: number; weakMesh?: THREE.Object3D | null;
  attackAnim: number; castAnim: number; aiTimer: number; stagger: number; wanderT: number; wanderA: number; deathT: number; hitT: number; damageDealt: number; phase: number; enraged: boolean; sizeScale: number;
  elite?: 'elite' | 'champion' | null; packAlert?: boolean; kbT?: number; kbX?: number; kbZ?: number;
  /** Hunting-ground packs are deterministic, stay spawned at their ground and are never elite or champion. */
  huntingGroundId?: string; huntingPack?: number;
}
interface DropEntity { group: THREE.Group; kind: 'item' | 'gold' | 'orb'; baseId: string; count: number; amount: number; x: number; y: number; z: number; t: number; pulling: boolean; vx: number; vy: number; vz: number; size: number; }
interface PartyMember { token: string; name: string; ai: boolean; role: 'tank' | 'healer' | 'dps'; lineId: string | null; tier: number; level: number; maxHp: number; }
interface PartyAlly { token: string; name: string; role: 'tank' | 'healer' | 'dps'; rig: HeroRig; maxHp: number; level: number; x: number; z: number; yaw: number; cd: number; tauntCd: number; healCd: number; attackAnim: number; phase: number; }
interface PetEntity { defId: string; visual: PetVisual; x: number; y: number; z: number; yaw: number; phase: number; }
interface SummonEntity { visual: THREE.Group; glows: THREE.Sprite | null; x: number; y: number; z: number; until: number; cd: number; power: number; color: number; ringT: number; }
interface Buff { stat: 'attack' | 'defense' | 'crit' | 'haste'; pct: number; until: number; }
interface RemotePlayer { token: string; name: string; rig: HeroRig; lineId: string | null; tier: number; fashion: string | null; x: number; z: number; y: number; yaw: number; tx: number; tz: number; tyaw: number; }
interface ArenaState { scene: THREE.Scene; root: THREE.Group; bot: Mob; botRig: HeroRig; botName: string; returnPos: { x: number; y: number; z: number; yaw: number }; over: boolean; bracket: string; timeLeft: number; pvp?: boolean; foeToken?: string; foeHp?: number; foeMaxHp?: number; }
interface BossSnapshot { hp: number; maxHp: number; phase: number; alive: boolean; }

const _move = { x: 0, y: 0 };
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();

export class Game {
  ui!: GameUi;
  private heroRim: THREE.DirectionalLight | null = null;
  private heroFill: THREE.DirectionalLight | null = null;
  private heroContact: THREE.Mesh | null = null;
  private heroRigSpd = 0; private heroPrevX = 0; private heroPrevZ = 0;
  // Walkable floor field state: reusable scratch objects (no per-frame allocation) and the fall state for stepping
  // off a platform edge. heroFloorReads is the number of height-field grid cells read in the last frame.
  private heroFall: FallState = { vy: 0, grounded: true };
  private heroMove: FloorMoveResult = { x: 0, z: 0, blocked: false, hasSample: false, height: 0, standable: true, reads: 0 };
  private heroSample: FloorSample = { height: 0, standable: true };
  private heroSampleFresh = false;
  heroFloorReads = 0;
  // Animation-only one-shot clip timers (hit flinch, dodge roll + settle) and the reused rig animation input object
  // (mutated every frame, so the hero animation allocates nothing).
  private heroHitAnim = -1; private heroDodgeAnim = -1;
  private rigAnim: RigAnim = { state: 'idle', move: 0, attack: -1, cast: -1, speed: 0, hit: -1, dodge: -1, jump: -1 };
  metrics: PerfMetrics = { frameMs: 16.7, avgFrameMs: 16.7, fps: 60, loadMs: 0, quality: 'high', drawCalls: 0, triangles: 0, chunks: 0 };
  renderer: EngineRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  input: Input;
  audio: GameAudio;
  content!: Content;
  world!: World;
  effects!: Effects;
  save!: PlayerSave;
  started = false;
  paused = false;

  rig!: HeroRig;
  private mobRoot = new THREE.Group();
  private lootRoot = new THREE.Group();
  private petRoot = new THREE.Group();
  private mountRoot = new THREE.Group();
  private remoteRoot = new THREE.Group();

  // Player runtime
  level = 1; jobId = 'adventurer'; stats!: DerivedStats;
  hp = 100; mp = 50; xp = 0;
  pos = new THREE.Vector3(); yaw = 0; camYaw = 0; camPitch = 0.32; camDist = 10.5; camDistTarget = 10.5;
  private camYawCur = 0; private camPitchCur = 0.32; private camFov = 60; private camFovTarget = 60;
  /** Camera framing: wide (60°) for open play, cinematic (46°) for a tighter film look. */
  fovMode: 'wide' | 'cinematic' = 'wide';
  // Combat feel: hit stop, slow motion, dodge, click-to-move, boss cut-ins.
  private hitStop = 0; private slowMo = new SlowMoTimer(true); private lastDt = 0.016;
  // Blade trail sampling (reused vectors, no per-frame allocation).
  private trailColor = 0xbfe0ff; private trailV0 = new THREE.Vector3(); private trailV1 = new THREE.Vector3();
  dodgeT = 0; dodgeCd = 0; private dodgeDx = 0; private dodgeDz = 0; private lean = 0;
  private moveTarget: { x: number; z: number } | null = null;
  // Click / tap target lock: the locked monster, its ground ring marker and the reused chase scratch object.
  private lockTarget: Mob | null = null;
  private lockRing!: THREE.Mesh;
  private lockStep: ChaseStep = { x: 0, z: 0, mx: 0, mz: 0, moving: false, inReach: false, yaw: 0 };
  private cutIn: { t: number; dur: number; kind: 'bossIntro' | 'bossKill'; x: number; y: number; z: number; name: string } | null = null;
  private bossIntroShown = new Set<string>();
  private fadeOut = 0;
  atkCd = 0; attackAnim = -1; castAnim = -1; castVfxPending: { skillIndex: number } | null = null;
  // Attack state machine: phase model, input buffer and chain variant (timings in shared/anim.ts).
  private attackKind: 'none' | 'basic' | 'skill' = 'none';
  private attackMelee = true;
  private attackVariant = 0;
  // Clip length and phase table of the current swing shape (read from shared/anim.ts; scalars, no allocation).
  private attackPhases: ClipPhases = ATTACK_PHASES;
  private attackDur = ATTACK_DUR;
  private comboCount = 0;
  private attackBuffer = 0;
  // Animation step: zero during hit-stop (holds the attack pose and the victim reaction; never touches input or
  // gameplay timers).
  private animDt = 0; private animTime = 0;
  skillCd: number[] = [0, 0, 0, 0, 0, 0];
  buffs: Buff[] = []; shieldAbsorb = 0; lastCombatT = -100; private time = 0;
  continentId = -1;
  inCombat = false;
  private trackTimer = 0; private interactTarget: InteractTarget | null = null; private promptShown: string | null = null;
  // Tap / click pick: one reused raycaster, used only on a short tap or click release (never per frame).
  private pickRay = new THREE.Raycaster();
  private visitedTimer = 0; private saveDirty = false; private saveTimer = 0; private hostiles: Mob[] = [];
  private worldBossCache: BossSnapshot | null = null;
  private holidayEvent: HolidayLive | null = null;
  private holidayT = 0; private holidayLoaded = false; private holidayAt = 0;
  // world interaction
  atJobMaster = false; jobNpcName = '';
  private uiOpen = false;

  // Open world + dungeon + arena
  openMobs: Mob[] = [];
  private openDrops: DropEntity[] = [];
  dungeon: { rt: DungeonRuntime; boss: Mob | null; cleared: boolean; exitUsed: boolean; firstClear: boolean } | null = null;
  arena: ArenaState | null = null;

  // Combat pets
  pet: PetEntity | null = null; mountOn = false; private mountVisual: MountVisual | null = null; private mountDefId = '';
  summon: SummonEntity | null = null;
  private remotePlayers = new Map<string, RemotePlayer>();
  private spawnTimer = 1.2; private activeBosses = new Map<string, Mob>();
  private fashionSparkleT = 0;

  // Callbacks for multiplayer
  onNetworkSend: ((msg: any) => void) | null = null;
  onlineAssets = false;
  onAssetIntent: ((intent: any) => Promise<any>) | null = null;
  premiumCid: string | null = null;
  private intentChain: Promise<any> = Promise.resolve();
  private netTp = false;
  /** Reused output for clampWalkStep: no allocation on the walk path. */
  private readonly walkStep = { x: 0, z: 0 };
  networkConnected = false;
  gmInvisible = false;
  duel: { foeToken: string; foeName: string; myHp: number; foeHp: number; foeMaxHp: number } | null = null;
  pendingDuel: { from: string; fromName: string; maxHp: number } | null = null;
  private netStateT = 0;
  // Dungeon party finder state
  party: { id: string; dungeonId: string; dungeonName: string; level: number; leader: string; members: PartyMember[]; aiCount: number } | null = null;
  partyQueue: { dungeonId: string; dungeonName: string; level: number; fillAt: number; members: { token: string; name: string; role: string }[]; groupSize: number } | null = null;
  partyGroup: { leader: string; members: { token: string; name: string; leader: boolean }[] } | null = null;
  partyRole: 'tank' | 'healer' | 'dps' = 'dps';
  private aiAllies: PartyAlly[] = [];
  private partyDrops = 0;
  private bossSyncT = 0;
  private partyXpShare = false;

  constructor(renderer: EngineRenderer, input: Input, audio: GameAudio, content: Content, save: PlayerSave) {
    this.renderer = renderer; this.input = input; this.audio = audio; this.content = content; this.save = save;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.15, 4200);
    this.scene.add(this.mobRoot, this.lootRoot, this.petRoot, this.mountRoot, this.remoteRoot);
    // Target ring: one flat reused mesh in a warm red, no lights, 24 segments (48 triangles). Hidden while no lock is active.
    const lockGeo = new THREE.RingGeometry(0.78, 1, 24, 1); lockGeo.rotateX(-Math.PI / 2);
    const lockMat = new THREE.MeshBasicMaterial({ color: 0xff4a32, transparent: true, opacity: 0.88, side: THREE.DoubleSide, depthWrite: false });
    this.lockRing = new THREE.Mesh(lockGeo, lockMat); this.lockRing.visible = false; this.lockRing.renderOrder = 3;
    this.mobRoot.add(this.lockRing);
    this.effects = new Effects(this.scene, this.renderer.quality);
    this.effects.onFlash = (color, strength) => this.ui?.flash(color, strength);
    this.effects.setShakeScale(this.save.settings.shakeScale ?? 1);
    this.slowMo.setEnabled(this.effects.budget.slowMo);
    try { if (localStorage.getItem('ha_fov') === 'cinematic') this.fovMode = 'cinematic'; } catch { /* ignore */ }
  }

  // ============================================================ START
  start(): void {
    this.world = new World(this.scene, this.camera, this.renderer, this.content, this.renderer.quality);
    setMonsterTexQuality(this.renderer.quality);
    this.world.setOwnedTown(this.save.guildhouse.owned ? this.save.guildhouse.townId : '');
    this.stats = this.computeDerived();
    this.level = levelOf(this.save);
    const job = jobFor(this.save.lineId, this.save.tier); this.jobId = job.id;
    this.hp = clamp(this.save.hp || this.stats.maxHp, 1, this.stats.maxHp);
    this.mp = clamp(this.save.mp || this.stats.maxMp, 0, this.stats.maxMp);
    this.pos.set(this.save.pos.x, this.save.pos.y, this.save.pos.z);
    this.yaw = this.save.pos.yaw; this.camYaw = this.yaw;
    // Make sure the saved Y is on the terrain, then snap the feet onto the drawn town/citadel floor.
    const cont = continentAt(this.pos.x, this.pos.z);
    this.continentId = cont;
    this.pos.y = this.world.groundVisualY(this.pos.x, this.pos.z);
    this.world.setContinent(cont);
    this.world.update(0.016, 0, this.pos.x, this.pos.y, this.pos.z, cont);
    this.snapHeroToFloor();
    this.rebuildRig();
    this.world.setOwnedTown(this.save.guildhouse.owned ? this.save.guildhouse.townId : '');
    this.syncCitadelState();
    this.spawnWorldBosses();
    void this.refreshHoliday(true);
    this.refreshPet();
    this.refreshMount();
    this.refreshQuests(false);
    this.renderer.attach(this.scene, this.camera);
    this.input.enabled = true;
    this.started = true;
    this.spawnInitialMonsters();
    this.audio.setVolume(this.save.settings.volume);
    this.checkLevelFlags();
    window.addEventListener('pagehide', () => { this.persist(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') this.persist(); });
  }

  setUi(ui: GameUi): void { this.ui = ui; }

  /** Applies a graphics preset to the effect budgets (and turns slow motion on/off with the tier). */
  setVfxTier(q: QualityName): void { this.effects.setTier(q); this.slowMo.setEnabled(this.effects.budget.slowMo); if (!this.slowMo.enabled) this.slowMo.reset(); }
  /** Camera shake scale from the menu (0 = off). */
  setShakeScale(v: number): void { this.effects.setShakeScale(v); }

  private computeDerived(): DerivedStats {
    return computeStats(this.level, this.save.lineId, this.save.equipment, this.content.items, this.content.sets, this.save.attrs, this.save.rebirths);
  }

  get activeScene(): THREE.Scene {
    if (this.arena) return this.arena.scene;
    if (this.dungeon) return this.dungeon.rt.scene;
    return this.scene;
  }
  get activeMobs(): Mob[] { return this.arena ? [this.arena.bot] : this.dungeon ? this.hostiles : this.openMobs; }
  get currentJobName(): string { return jobFor(this.save.lineId, this.save.tier).name; }
  get inDungeon(): boolean { return !!this.dungeon; }
  get equippedWeaponPlus(): number { return weaponPlus(this.save); }
  get mountSpeedMph(): number { return MOUNT_SPEED_MPH; }
  ampedUntil(): number { return this.save.itemAmpUntil; }
  ampActive(): boolean { return Date.now() < this.save.itemAmpUntil; }
  rareChance(): number { return RARE_DROP_BASE + (this.ampActive() ? RARE_DROP_AMP : 0); }
  jobGatePending(): 'choose' | 'advance1' | 'advance2' | null { return jobGate(this.save); }
  canRestat(): { allowed: boolean; reason: string } { return canRestatNow(this.save); }

  // ============================================================ RIG / VISUALS
  rebuildRig(): void {
    if (this.rig) this.rig.root.removeFromParent();
    const fashion = this.save.activeFashion && this.hasFashion(this.save.activeFashion) ? findFashion(this.save.activeFashion) ?? null : null;
    this.rig = new HeroRig(this.save.lineId, this.save.tier, fashion, { detail: heroDetailForQuality(this.renderer.quality), race: this.save.race });
    this.addPlayerRootsToScene();
    this.rig.root.position.set(this.pos.x, this.pos.y, this.pos.z);
    this.rig.root.rotation.y = this.yaw;
    this.heroPrevX = this.pos.x; this.heroPrevZ = this.pos.z; this.heroRigSpd = 0;
    this.rig.setEquippedSword(this.equippedSwordId());
    this.rig.setWeaponEquipped(this.equippedWeapon);
    this.rig.setEquippedArmor(this.equippedArmorId());
    this.rig.setGearSlots(this.equippedGearSlots, this.equippedGearLooks);
    this.applyWeaponGlow();
    this.applyGearShown();
    this.ensureHeroRim();
    // Soft contact darkening under the hero (a second, wider blob on the ground under the rig's own contact shadow).
    if (!this.heroContact) {
      const blob = getTextures().blob;
      const m = new THREE.MeshBasicMaterial({ map: blob, color: 0x000000, transparent: true, opacity: 0.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
      const g = new THREE.PlaneGeometry(2.4, 2.4);
      const mesh = new THREE.Mesh(g, m);
      mesh.rotation.x = -Math.PI / 2; mesh.position.y = 0.03; mesh.renderOrder = 2;
      this.heroContact = mesh;
    }
    this.rig.root.add(this.heroContact);
  }
  /** Rebuilds the hero at the detail level of a graphics preset (quality setting change). */
  applyHeroQuality(q: string): void {
    const d = heroDetailForQuality(q);
    if (this.rig && this.rig.detail !== d) this.rebuildRig();
    else if (this.heroRim) this.heroRim.intensity = HERO_RIM_INTENSITY[d];
    if (this.heroFill) this.heroFill.intensity = HERO_FILL_INTENSITY[d];
  }
  /** Cool rim light behind the hero; its direction follows the camera every frame (see updateHeroLight). */
  private ensureHeroRim(): void {
    if (this.heroRim) return;
    // Half strength in the world: the scene sun is strong, so the rim only adds an edge highlight.
    const rim = new THREE.DirectionalLight(0x9fc4ff, HERO_RIM_INTENSITY[heroDetailForQuality(this.renderer.quality)] * 0.5);
    this.scene.add(rim); this.scene.add(rim.target);
    this.heroRim = rim;
    // Warm key-side fill from the camera's upper left: models the face (brow, nose, cheek) in every camera direction.
    const fill = new THREE.DirectionalLight(0xffe8d2, HERO_FILL_INTENSITY[heroDetailForQuality(this.renderer.quality)]);
    this.scene.add(fill); this.scene.add(fill.target);
    this.heroFill = fill;
  }
  private updateHeroLight(): void {
    const l = this.heroRim;
    const d = heroDetailForQuality(this.renderer.quality);
    const cam = this.camera.position;
    const dx = this.pos.x - cam.x, dz = this.pos.z - cam.z; const len = Math.hypot(dx, dz) || 1;
    if (l) {
      l.intensity = HERO_RIM_INTENSITY[d] * 0.5;
      // Behind the hero along the camera-to-hero axis, raised and slightly to the side, so it rims hair and shoulders.
      l.position.set(this.pos.x + (dx / len) * 5 + (-dz / len) * 1.6, this.pos.y + 3.2, this.pos.z + (dz / len) * 5 + (dx / len) * 1.6);
      l.target.position.set(this.pos.x, this.pos.y + 1.2, this.pos.z);
      l.target.updateMatrixWorld();
    }
    const f = this.heroFill;
    if (f) {
      f.intensity = HERO_FILL_INTENSITY[d];
      // Between the camera and the hero, raised and offset to the left: a soft beauty fill that follows the camera.
      f.position.set(this.pos.x + (dx / len) * 4 + (-dz / len) * 2.4, this.pos.y + 3.6, this.pos.z + (dz / len) * 4 + (dx / len) * 2.4);
      f.target.position.set(this.pos.x, this.pos.y + 1.55, this.pos.z);
      f.target.updateMatrixWorld();
    }
  }
  private addPlayerRootsToScene(): void {
    this.attachRootsTo(this.activeScene);
  }
  /** Moves the player roots to sc. The effects layer lives in the main scene, so when sc IS that scene it is already
   *  in place and must not be added to itself (which logs a console error and can drop the whole add). */
  private attachRootsTo(sc: THREE.Scene): void {
    const ep = this.effects.parent;
    this.rig.root.removeFromParent(); this.mobRoot.removeFromParent(); this.lootRoot.removeFromParent(); this.petRoot.removeFromParent(); this.mountRoot.removeFromParent(); this.remoteRoot.removeFromParent();
    ep.removeFromParent();
    sc.add(this.rig.root, this.mobRoot, this.lootRoot, this.petRoot, this.mountRoot, this.remoteRoot);
    if (ep !== sc) sc.add(ep);
    if (this.dungeon) sc.environment = this.scene.environment;
    if (this.arena) sc.environment = this.scene.environment;
  }
  applyWeaponGlow(): void {
    if (!this.rig) return;
    this.rig.setWeaponEquipped(this.equippedWeapon);
    this.rig.setWeaponGlow(weaponPlus(this.save), hasCelestialGear(this.save, this.content.items));
  }
  /** Equipped collection sword id (sw_...), or null when the hero carries its default/class weapon. */
  private equippedSwordId(): string | null {
    const w = this.save.equipment.weapon;
    return w && SWORD_BY_ID.has(w.baseId) ? w.baseId : null;
  }
  /** Shows the equipped collection sword GLB in the right hand, or restores the default weapon. */
  applyEquippedSword(): void {
    if (!this.rig) return;
    this.rig.setWeaponEquipped(this.equippedWeapon);
    this.rig.setEquippedSword(this.equippedSwordId());
    this.applyWeaponGlow();
  }
  /** Equipped armor set id (arm_...), or null when the hero wears the class outfit. */
  private equippedArmorId(): string | null {
    const c = this.save.equipment.chest;
    return c && ARMOR_BY_ID.has(c.baseId) ? c.baseId : null;
  }
  /** Shows the equipped armor set look on the body, or restores the class outfit. */
  applyEquippedArmor(): void {
    if (!this.rig) return;
    // Only swap the named chest suit GLB when it changed; the per-slot flags and regular set looks then bind
    // each worn slot to its own suit.
    if (this.rig.equippedArmorId !== this.equippedArmorId()) this.rig.setEquippedArmor(this.equippedArmorId());
    this.rig.setGearSlots(this.equippedGearSlots, this.equippedGearLooks);
  }
  /** Equipped collection sword id for UI previews, or null for the class / default weapon. */
  get equippedSwordLook(): string | null { return this.equippedSwordId(); }
  /** Equipped armor set id for UI previews, or null for the class outfit. */
  get equippedArmorLook(): string | null { return this.equippedArmorId(); }
  /** True when the weapon slot holds an item; an empty slot draws empty hands, never the class default weapon. */
  get equippedWeapon(): boolean { return !!this.save.equipment.weapon; }
  /** True for each gear slot that holds an item right now (drives the per-slot hero look and previews). */
  get equippedGearSlots(): Record<GearLookSlot, boolean> {
    const eq = this.save.equipment;
    return { helm: !!eq.helm, chest: !!eq.chest, gauntlets: !!eq.gauntlets, leggings: !!eq.leggings, boots: !!eq.boots };
  }
  /** Regular set id worn in each gear slot (set_* ids), or null for a named arm_* suit, starter gear or empty slot. */
  get equippedGearLooks(): Record<GearLookSlot, string | null> {
    const eq = this.save.equipment;
    const look = (i: { baseId: string } | undefined): string | null => {
      const setId = i ? this.content.items.get(i.baseId)?.setId : undefined;
      return setId && SET_LOOKS[setId] ? setId : null;
    };
    return { helm: look(eq.helm), chest: look(eq.chest), gauntlets: look(eq.gauntlets), leggings: look(eq.leggings), boots: look(eq.boots) };
  }
  /** Base id per gear slot, joined: changes when any worn piece changes (server snapshot check). */
  private equippedGearKey(): string {
    const eq = this.save.equipment;
    return [eq.helm, eq.chest, eq.gauntlets, eq.leggings, eq.boots].map((i) => i?.baseId ?? '').join('|');
  }
  /** True when worn armor and the held weapon are drawn on the hero. */
  gearShown(): boolean { return this.save.settings.showGear !== false; }
  /** Toggles the drawn gear (Flyff-style draw over). Equipment, stats, set bonuses and upgrade levels do not change. */
  toggleGearShown(): boolean {
    const on = !this.gearShown();
    this.save.settings.showGear = on;
    this.applyGearShown();
    this.audio.play('ui'); this.saveSoon(); this.ui?.panelDirty();
    return on;
  }
  /** Pushes the saved gear display choice and the weapon slot state to the hero rig in the world. */
  applyGearShown(): void {
    if (!this.rig) return;
    this.rig.setWeaponEquipped(this.equippedWeapon);
    this.rig.setGearVisible(this.gearShown());
  }
  recomputeStats(keepRatio = true): void {
    const oldHp = this.stats?.maxHp ?? 1, oldMp = this.stats?.maxMp ?? 1;
    const ratio = keepRatio ? this.hp / oldHp : 1;
    const mr = keepRatio ? this.mp / oldMp : 1;
    this.stats = this.computeDerived();
    this.hp = keepRatio ? clamp(Math.round(this.stats.maxHp * ratio), 1, this.stats.maxHp) : this.stats.maxHp;
    this.mp = keepRatio ? clamp(Math.round(this.stats.maxMp * mr), 0, this.stats.maxMp) : this.stats.maxMp;
    this.applyWeaponGlow();
    this.ui?.hudDirty();
  }

  private refreshPet(): void {
    if (this.pet) { this.pet.visual.group.removeFromParent(); this.pet = null; }
    const def = findPet(this.save.activePet);
    if (!def || !this.hasPet(def.id)) return;
    const vis = clonePetVisual(def);
    this.petRoot.add(vis.group);
    this.pet = { defId: def.id, visual: vis, x: this.pos.x - 1.6, y: this.pos.y, z: this.pos.z - 1.6, yaw: this.yaw, phase: Math.random() * 6 };
  }
  private refreshMount(): void {
    if (this.mountVisual) { this.mountVisual.group.removeFromParent(); this.mountVisual = null; this.mountDefId = ''; }
    const def = findMount(this.save.activeMount);
    this.mountOn = !!def && this.save.mounts.includes(def.id) && this.save.mountActive;
    if (def && this.save.mounts.includes(def.id)) {
      this.mountVisual = getMountVisual(def);
      this.mountDefId = def.id;
      this.mountRoot.add(this.mountVisual.group);
      this.mountVisual.group.visible = false;
    }
    if (this.mountOn && !def) this.mountOn = false;
  }

  // ============================================================ SERVER-AUTHORITATIVE ASSETS (account mode)
  private sendIntent(intent: any): Promise<any> {
    if (!this.onAssetIntent || !this.onlineAssets) return Promise.resolve(null);
    const p = this.intentChain.then(() => this.onAssetIntent!(intent));
    this.intentChain = p.catch(() => null);
    return p;
  }
  private fireIntent(intent: any): void {
    if (!this.onlineAssets || !this.onAssetIntent) return;
    void this.sendIntent(intent).then((res) => this.handleIntentResult(res));
  }
  private handleIntentResult(res: any): void {
    if (!res) return;
    if (res.save) this.applyServerAssets(res.save);
    if (res.ok === false && res.message) this.ui?.toast(res.message, 'warn');
  }
  private localHoliday(): HolidayLive | null {
    const ev = activeEvent(new Date());
    return ev ? { id: ev.id, name: ev.name, icon: ev.icon, palette: ev.palette, bossId: ev.boss } : null;
  }
  /** The live holiday event, with the boss that guards it. */
  holidayNow(): HolidayLive | null { return this.holidayEvent ?? this.localHoliday(); }
  /**
   * Pulls the live event from the server schedule (/api/events/status) so every player sees the same event and boss.
   * Falls back to the shared calendar only when the server cannot be reached (offline play).
   */
  private async refreshHoliday(force = false): Promise<void> {
    if (!force && this.holidayLoaded && Date.now() - this.holidayAt < 60000) return;
    this.holidayAt = Date.now(); this.holidayT = this.time;
    let ev: HolidayLive | null = null; let got = false;
    try {
      if (typeof fetch === 'function') {
        const res = await fetch('/api/events/status', { headers: { accept: 'application/json' } });
        if (res.ok) {
          const j: any = await res.json(); got = true;
          ev = j && j.active ? { id: String(j.active.id), name: String(j.active.name), icon: String(j.active.icon), palette: Array.isArray(j.active.palette) ? j.active.palette : [], bossId: String(j.active.bossId || j.active.boss?.id || '') } : null;
        }
      }
    } catch { /* offline: use the shared calendar below */ }
    if (!got) ev = this.localHoliday();
    this.holidayLoaded = true;
    const prev = this.holidayEvent;
    this.holidayEvent = ev;
    const prevBoss = prev?.bossId ?? null, nextBoss = ev?.bossId ?? null;
    if (prev?.id !== ev?.id || prev?.name !== ev?.name) this.syncCitadelState();
    if (prevBoss !== nextBoss) {
      for (const m of this.openMobs) if (m.special?.kind === 'holiday' && m.special.def.id !== nextBoss) { m.dead = true; m.deathT = 0.01; m.hp = 0; this.activeBosses.delete(m.defId); }
      this.spawnWorldBosses();
    }
  }
  private syncCitadelState(): void {
    const ev = this.holidayEvent ?? this.localHoliday();
    this.world.setCitadelState(this.save.citadels, ev ? { id: ev.id, name: ev.name, icon: ev.icon, palette: ev.palette } : null);
  }
  /** Called by the account layer when the server returns the authoritative assets for this hero. */
  applyServerAssets(s: any): void {
    if (!s) return;
    const oldFashion = this.save.activeFashion, oldLine = this.save.lineId, oldTier = this.save.tier;
    const oldWeapon = this.save.equipment.weapon?.baseId ?? null;
    const oldGear = this.equippedGearKey();
    const keys = ['inventory', 'equipment', 'bank', 'coins', 'diamonds', 'pets', 'mounts', 'activePet', 'activeMount', 'mountActive', 'fashions', 'activeFashion', 'trial', 'itemAmpUntil', 'guildhouse', 'mail', 'quests', 'questExt', 'walletCents', 'guildId', 'guild', 'citadels', 'siege', 'role'];
    for (const k of keys) if (s[k] !== undefined) (this.save as any)[k] = s[k];
    if (s.trial) this.save.trial = { petId: null, fashionId: null, until: 0, ...s.trial };
    if (oldFashion !== this.save.activeFashion) this.rebuildRig();
    if (oldLine !== this.save.lineId || oldTier !== this.save.tier) this.rebuildRig();
    if (oldWeapon !== (this.save.equipment.weapon?.baseId ?? null)) this.applyEquippedSword();
    if (oldGear !== this.equippedGearKey()) this.applyEquippedArmor();
    if (s.xp !== undefined && Number.isFinite(Number(s.xp))) { this.save.xp = Math.max(0, Math.floor(Number(s.xp))); this.save.level = levelOf(this.save); }
    if (s.lineId !== undefined) this.save.lineId = s.lineId;
    if (s.tier !== undefined) this.save.tier = Number(s.tier) || 0;
    if (s.rebirths !== undefined) this.save.rebirths = Number(s.rebirths) || 0;
    if (s.attrPoints !== undefined) this.save.attrPoints = Number(s.attrPoints) || 0;
    if (s.attrs) this.save.attrs = { ...this.save.attrs, ...s.attrs };
    if (Array.isArray(s.clearedDungeons)) this.save.clearedDungeons = s.clearedDungeons;
    if (Array.isArray(s.visitedTowns)) this.save.visitedTowns = s.visitedTowns;
    this.syncLevel();
    this.recomputeStats(true);
    this.refreshPet(); this.refreshMount();
    if (this.save.guildhouse?.owned && this.save.guildhouse.townId) this.world.setOwnedTown(this.save.guildhouse.townId);
    if (s.citadels !== undefined) this.syncCitadelState();
    this.applyTrialExpiry();
    this.saveSoon(); this.ui?.panelDirty(); this.ui?.hudDirty();
  }
  /** Online forge: the server rolls the upgrade and owns the result. Falls back to the local roll when offline. */
  async upgradeItemAuthoritative(uid: string, stoneTier: number): Promise<{ ok: boolean; success: boolean; message: string; chance: number; target: number; plus: number }> {
    if (!this.onAssetIntent || !this.onlineAssets) return this.upgradeItem(uid, stoneTier);
    const res = await this.sendIntent({ type: 'upgrade', uid, stoneTier });
    if (!res) return this.upgradeItem(uid, stoneTier);
    this.handleIntentResult(res);
    if (res.result) {
      if (res.result.ok) { this.recomputeStats(true); this.questEvent('upgrade', 'any', 1); this.saveSoon(); this.ui?.panelDirty(); }
      return res.result;
    }
    return { ok: false, success: false, message: res.message ?? 'The forge could not complete that upgrade.', chance: 0, target: 0, plus: 0 };
  }
  private awardCoins(amount: number, reason: string): void {
    if (amount <= 0) return;
    this.setCoins(this.getCoins() + BigInt(Math.round(amount)));
    this.fireIntent({ type: 'rewardCoins', amount: Math.round(amount), reason });
  }

  // ============================================================ TRIAL GIFTS (7-day borrowed pet + fashion)
  trialDaysLeft(): number { return trialDaysLeft(this.save); }
  trialExpired(): boolean { return trialExpired(this.save); }
  hasPet(id: string): boolean { return this.save.pets.includes(id) || (!!this.save.trial?.petId && this.save.trial.petId === id && Date.now() < this.save.trial.until); }
  hasFashion(id: string): boolean { return this.save.fashions.includes(id) || (!!this.save.trial?.fashionId && this.save.trial.fashionId === id && Date.now() < this.save.trial.until); }
  private trialWasExpired = false;
  private applyTrialExpiry(): void {
    const t = this.save.trial; if (!t || !t.until) { this.trialWasExpired = false; return; }
    if (Date.now() < t.until) { this.trialWasExpired = false; return; }
    if (this.trialWasExpired) return;
    this.trialWasExpired = true;
    if (!t.petId && !t.fashionId) return;
    if (t.petId && this.save.activePet === t.petId) { this.save.activePet = this.save.pets[0] ?? null; this.refreshPet(); }
    if (t.fashionId && this.save.activeFashion === t.fashionId) { this.save.activeFashion = this.save.fashions[0] ?? null; this.rebuildRig(); }
    this.ui?.toast('Your 7-day gift pet and fashion set have expired. Open your Hero sheet to renew them for Omega Coins or delete them.', 'warn');
    this.saveSoon(); this.ui?.panelDirty();
  }
  renewTrial(kind: 'pet' | 'fashion'): { ok: boolean; message: string } {
    const t = this.save.trial; const id = kind === 'pet' ? t.petId : t.fashionId;
    if (!id) return { ok: false, message: 'There is no trial gift to renew.' };
    if (Date.now() < t.until) { const d = this.trialDaysLeft(); return { ok: false, message: `This gift is still borrowed. You can renew it after it expires (${d} day${d === 1 ? '' : 's'} left).` }; }
    const price = TRIAL_RENEW_PRICE[kind];
    if (this.getCoins() < price) return { ok: false, message: `You need ${formatCoins(price)} Omega Coins to renew this ${kind === 'pet' ? 'pet' : 'fashion set'} permanently.` };
    this.setCoins(this.getCoins() - price);
    if (kind === 'pet') { if (!this.save.pets.includes(id)) this.save.pets.push(id); t.petId = null; this.save.activePet = id; this.refreshPet(); }
    else { if (!this.save.fashions.includes(id)) this.save.fashions.push(id); t.fashionId = null; this.save.activeFashion = id; this.rebuildRig(); }
    if (!t.petId && !t.fashionId) t.until = 0;
    this.audio.play('success'); this.saveSoon(); this.ui?.panelDirty();
    this.fireIntent({ type: 'trialRenew', kind });
    return { ok: true, message: `Renewed for ${formatCoins(price)} Omega Coins. Your ${kind === 'pet' ? 'pet' : 'fashion set'} is now yours permanently.` };
  }
  deleteTrial(kind: 'pet' | 'fashion'): { ok: boolean; message: string } {
    const t = this.save.trial; const id = kind === 'pet' ? t.petId : t.fashionId;
    if (!id) return { ok: false, message: 'Nothing to delete.' };
    if (Date.now() < t.until) { const d = this.trialDaysLeft(); return { ok: false, message: `This gift is still yours to borrow for ${d} more day${d === 1 ? '' : 's'}. You can delete it after it expires.` }; }
    if (kind === 'pet') { t.petId = null; if (this.save.activePet === id) { this.save.activePet = this.save.pets[0] ?? null; this.refreshPet(); } }
    else { t.fashionId = null; if (this.save.activeFashion === id) { this.save.activeFashion = this.save.fashions[0] ?? null; this.rebuildRig(); } }
    if (!t.petId && !t.fashionId) t.until = 0;
    this.saveSoon(); this.ui?.panelDirty(); this.audio.play('ui');
    this.fireIntent({ type: 'trialDelete', kind });
    return { ok: true, message: 'The expired gift was deleted.' };
  }
  markMailRead(id: string): void { const m = this.save.mail?.find((x) => x.id === id); if (m) { m.read = true; this.saveSoon(); this.ui?.panelDirty(); } }
  deleteMail(id: string): void { if (!this.save.mail) return; this.save.mail = this.save.mail.filter((x) => x.id !== id); this.saveSoon(); this.ui?.panelDirty(); }
  private mailSeq = 0;
  sendPlayerMail(to: string, subject: string, body: string): { ok: boolean; message: string } {
    const toName = to.trim(); const subj = subject.trim(); const text = body.trim();
    if (toName.length < 2 || subj.length < 2 || text.length < 2) return { ok: false, message: 'Fill in the recipient, subject and message.' };
    if (!this.save.mail) this.save.mail = [];
    if (this.save.mail.length >= 40) this.save.mail.shift();
    this.save.mail.unshift({ id: makeUid('mail') + (this.mailSeq++), from: `To: ${toName}`, subject: subj.slice(0, 80), body: text.slice(0, 600), ts: Date.now(), read: true });
    this.saveSoon(); this.ui?.panelDirty();
    return { ok: true, message: `Letter to ${toName} recorded in your mailbox. (Player-to-player mail delivery is not wired to the server yet.)` };
  }

  // ============================================================ SAVE
  requestSave(): void { this.saveDirty = true; }
  saveSoon(): void { this.saveDirty = true; this.ui?.hudDirty(); }
  persist(): void {
    if (!this.save || !this.started) return;
    this.save.pos.x = this.pos.x; this.save.pos.y = this.pos.y; this.save.pos.z = this.pos.z; this.save.pos.yaw = this.yaw;
    this.save.hp = Math.round(this.hp); this.save.mp = Math.round(this.mp);
    this.save.xp = this.xp; this.save.level = this.level;
    void saveGame(this.save);
    this.saveDirty = false;
  }
  closeGame(): void { this.persist(); this.started = false; }

  // ============================================================ JOBS / PROGRESSION
  private syncLevel(): void {
    this.level = levelOf(this.save); this.xp = this.save.xp;
    const j = jobFor(this.save.lineId, this.save.tier); this.jobId = j.id;
  }
  private checkLevelFlags(): void {
    this.syncLevel();
    const gate = jobGate(this.save);
    if (gate && !this.save.flags[`gate_note_${gate}`]) {
      this.save.flags[`gate_note_${gate}`] = 1;
      this.ui?.banner('Job Change Ready', 'Visit a Job Master in any town.');
    }
  }
  gainXp(raw: number): void {
    if (this.onlineAssets && this.onAssetIntent) { this.fireIntent({ type: 'gainXp', amount: Math.round(raw), reason: 'game' }); return; }
    const res = addXpPure(this.save, raw);
    this.xp = this.save.xp;
    if (res.levelsGained > 0) {
      this.level = res.newLevel;
      this.stats = this.computeDerived();
      this.hp = this.stats.maxHp; this.mp = this.stats.maxMp;
      this.syncLevel();
      this.audio.play('levelup');
      this.effects.playSkill('heal', 'heal', this.pos.x, this.pos.y, this.pos.z, this.yaw, 0, 0, 0xffe08a, 0xffffff);
      this.ui?.banner(`Level ${this.level}`, `+${res.levelsGained * 5} attribute points. Open Character (C) to spend them.`);
      this.ui?.toast(`Level up! You are now level ${this.level}.`, 'good');
      this.checkLevelFlags();
      this.refreshQuests(false);
      this.persist();
    } else if (res.cappedAtGate) {
      const gate = jobGate(this.save);
      if (gate && !this.save.flags[`gate_cap_${gate}`]) {
        this.save.flags[`gate_cap_${gate}`] = 1;
        this.ui?.toast('XP is waiting at this level. Visit a Job Master to change job.', 'warn');
      }
    }
    this.saveDirty = true;
  }

  private grantJobStarterGear(lineId: string): void {
    const ids = [`reg_${lineId}_t0_v0_weapon`, `reg_${lineId}_t0_v0_chest`, `reg_${lineId}_t0_v0_boots`];
    for (const id of ids) {
      const base = this.content.items.get(id); if (!base) continue;
      addItem(this.save, id, 1, this.content.items);
      // Auto-equip from inventory if the new piece is better than the current one.
      const inst = this.save.inventory.find((i) => i.baseId === id);
      if (!inst) continue;
      const slot = base.slot as Slot;
      const cur = this.save.equipment[slot];
      const curBase = cur ? this.content.items.get(cur.baseId) : null;
      const curScore = curBase ? (curBase.stats.attack ?? 0) + (curBase.stats.defense ?? 0) * 2 + cur!.plus * 2 : -1;
      const newScore = (base.stats.attack ?? 0) + (base.stats.defense ?? 0) * 2;
      if (newScore > curScore) equipFromInventory(this.save, inst.uid, this.content.items);
    }
    this.fireIntent({ type: 'jobStarter', lineId });
  }

  private onJobChanged(event: 'chosen' | 'advanced' | 'ascended'): void {
    this.syncLevel();
    this.rebuildRig();
    this.recomputeStats(false);
    this.applyWeaponGlow();
    this.audio.play('levelup');
    this.effects.playSkill('aoe', 'goldWhirl', this.pos.x, this.pos.y, this.pos.z, this.yaw, 0, 5, this.rig.mats.glowHex, 0xffffff);
    this.ui?.banner(this.currentJobName, event === 'chosen' ? 'Your first path is chosen.' : event === 'advanced' ? 'Your job has advanced.' : 'You reached your final form.');
    this.ui?.toast(`Job changed to ${this.currentJobName}.`, 'good');
    this.questEvent('job', String(this.save.tier), 1);
    this.refreshQuests(false);
    this.persist();
  }
  chooseJob(lineId: string): { ok: boolean; reason?: string } {
    if (!this.atJobMaster) return { ok: false, reason: 'Speak to a Job Master in town.' };
    const res = chooseJobPure(this.save, lineId);
    if (!res.ok) { this.ui?.toast(res.reason ?? 'Cannot change job now.', 'bad'); return { ok: false, reason: res.reason }; }
    this.grantJobStarterGear(lineId);
    this.atJobMaster = false;
    this.onJobChanged('chosen');
    return { ok: true };
  }
  advanceJob(): { ok: boolean; reason?: string } {
    if (!this.atJobMaster) return { ok: false, reason: 'Speak to a Job Master in town.' };
    const res = advanceJobPure(this.save);
    if (!res.ok) { this.ui?.toast(res.reason ?? 'Cannot advance job now.', 'bad'); return { ok: false, reason: res.reason }; }
    this.atJobMaster = false;
    this.onJobChanged(res.event === 'ascended' ? 'ascended' : 'advanced');
    return { ok: true };
  }
  rebirth(): { ok: boolean; reason?: string } {
    if (!this.atJobMaster) return { ok: false, reason: 'Visit a Job Master to rebirth.' };
    const res = performRebirthPure(this.save);
    if (!res.ok) { this.ui?.toast(res.reason ?? 'Cannot rebirth now.', 'bad'); return { ok: false, reason: res.reason }; }
    this.atJobMaster = false;
    this.syncLevel();
    this.recomputeStats(false);
    this.effects.playSkill('aoe', 'goldWhirl', this.pos.x, this.pos.y, this.pos.z, this.yaw, 0, 6, 0xffe08a, 0xbca8ff);
    this.audio.play('levelup');
    this.ui?.banner(`Rebirth ${res.rebirths}`, `Level 1 again. +${rebirthBonusPercent(res.rebirths ?? 1)}% power and +${Math.round((res.rebirths ?? 1) * 8)}% XP.`);
    this.ui?.toast('You have been reborn. Your attributes were refunded.', 'good');
    this.checkLevelFlags(); this.refreshQuests(false); this.persist();
    return { ok: true };
  }
  openJobMaster(npcName: string): void { this.atJobMaster = true; this.jobNpcName = npcName; }
  leaveJobMaster(): void { this.atJobMaster = false; }
  allocateAttribute(key: keyof AttrBlock): boolean {
    if (!allocateAttr(this.save, key)) return false;
    this.recomputeStats(true);
    this.saveSoon();
    return true;
  }
  restatAttributes(): { ok: boolean; reason?: string } {
    if (!this.atJobMaster) return { ok: false, reason: 'You can only restat at a Job Master during a Job Change or Rebirth.' };
    const chk = canRestatNow(this.save);
    if (!chk.allowed) { this.ui?.toast(chk.reason, 'warn'); return { ok: false, reason: chk.reason }; }
    restatAttributes(this.save);
    this.recomputeStats(true);
    this.saveSoon();
    this.ui?.toast('Attribute points refunded. Spend them before you leave the Job Master.', 'good');
    return { ok: true };
  }

  // ============================================================ INVENTORY / EQUIPMENT / SERVICES
  equip(uid: string, preferredSlot?: Slot): boolean {
    const res = equipFromInventory(this.save, uid, this.content.items, preferredSlot);
    if (!res.ok) { this.ui?.toast(res.reason ?? 'Cannot equip.', 'bad'); this.audio.play('error'); return false; }
    this.applyEquippedSword();
    this.applyEquippedArmor();
    this.recomputeStats(true); this.audio.play('ui'); this.saveSoon(); this.ui?.panelDirty();
    this.fireIntent({ type: 'equip', uid, preferredSlot: preferredSlot ?? null });
    return true;
  }
  unequip(slot: Slot): boolean {
    const res = unequipToInventory(this.save, slot);
    if (!res.ok) { this.ui?.toast(res.reason ?? 'Cannot unequip.', 'bad'); return false; }
    this.applyEquippedSword();
    this.applyEquippedArmor();
    this.recomputeStats(true); this.audio.play('ui'); this.saveSoon(); this.ui?.panelDirty();
    this.fireIntent({ type: 'unequip', slot });
    return true;
  }
  getCoins(): bigint { try { return BigInt(this.save.coins); } catch { return 0n; } }
  setCoins(v: bigint): void { this.save.coins = (v < 0n ? 0n : v).toString(); }
  getDiamonds(): bigint { try { return BigInt(this.save.diamonds); } catch { return 0n; } }
  setDiamonds(v: bigint): void { this.save.diamonds = (v < 0n ? 0n : v).toString(); }
  exchangeDiamonds(delta: number): { ok: boolean; message: string } {
    if (delta === 0) return { ok: false, message: 'Nothing to exchange.' };
    if (delta > 0) {
      const n = BigInt(delta); const need = n * OMEGA_PER_DIAMOND;
      if (this.getCoins() < need) return { ok: false, message: `You need ${formatCoins(need)} Omega Coins for ${delta} Crystal Diamond${delta > 1 ? 's' : ''}.` };
      this.setCoins(this.getCoins() - need); this.setDiamonds(this.getDiamonds() + n);
      this.audio.play('coin'); this.saveSoon(); this.ui?.panelDirty(); this.fireIntent({ type: 'exchange', delta });
      return { ok: true, message: `Bought ${delta} Crystal Diamond for ${formatCoins(need)} Omega Coins.` };
    }
    const n = BigInt(-delta);
    if (this.getDiamonds() < n) return { ok: false, message: `You need ${n} Crystal Diamond${n > 1n ? 's' : ''}.` };
    this.setDiamonds(this.getDiamonds() - n); const gain = n * OMEGA_PER_DIAMOND; this.setCoins(this.getCoins() + gain);
    this.audio.play('coin'); this.saveSoon(); this.ui?.panelDirty(); this.fireIntent({ type: 'exchange', delta });
    return { ok: true, message: `Sold ${n} Crystal Diamond for ${formatCoins(gain)} Omega Coins.` };
  }
  /** Sales tax (0-7%) set by the guild that owns the citadel on the current continent. */
  citadelTax(): number { const c = this.save.citadels?.[this.continentId]; return c ? Math.max(0, Math.min(7, Number(c.tax) || 0)) : 0; }
  buyItem(baseId: string, qty = 1): { ok: boolean; message: string } {
    const base = this.content.items.get(baseId); if (!base) return { ok: false, message: 'Unknown item.' };
    const baseCost = BigInt(base.price) * BigInt(qty);
    const taxPct = this.citadelTax();
    const tax = (baseCost * BigInt(taxPct) + 99n) / 100n;
    const cost = baseCost + tax;
    if (this.getCoins() < cost) return { ok: false, message: taxPct > 0 ? `Not enough Omega Coins (price includes ${taxPct}% citadel tax).` : 'Not enough Omega Coins.' };
    if (base.stack) {
      const res = addToBag(this.save.inventory, baseId, qty, this.content.items, INVENTORY_SIZE);
      if (res > 0) return { ok: false, message: 'Inventory is full.' };
    } else {
      if (this.save.inventory.length + qty > INVENTORY_SIZE) return { ok: false, message: 'Inventory is full.' };
      for (let i = 0; i < qty; i++) addToBag(this.save.inventory, baseId, 1, this.content.items, INVENTORY_SIZE);
    }
    this.setCoins(this.getCoins() - cost); this.audio.play('coin'); this.saveSoon();
    this.fireIntent({ type: 'buy', baseId, qty, continent: this.continentId });
    return { ok: true, message: `Bought ${base.name}.${taxPct > 0 ? ` (${taxPct}% citadel tax: ${formatCoins(tax)} Omega Coins)` : ''}` };
  }
  sellItem(uid: string): { ok: boolean; message: string } {
    const loc = findInstance(this.save, uid);
    if (!loc) return { ok: false, message: 'Item not found.' };
    if (loc.where === 'equipped') return { ok: false, message: 'Unequip the item first.' };
    const base = this.content.items.get(loc.inst.baseId); if (!base) return { ok: false, message: 'Unknown item.' };
    if (base.id === 'scroll_item_amp') return { ok: false, message: 'The Scroll of Item Amp cannot be sold.' };
    const value = BigInt(Math.max(1, Math.floor(base.price * 0.25))) * BigInt(loc.inst.count);
    if (loc.where === 'inventory') removeByUid(this.save.inventory, uid, loc.inst.count); else removeByUid(this.save.bank, uid, loc.inst.count);
    this.setCoins(this.getCoins() + value);
    this.audio.play('coin'); this.saveSoon(); this.fireIntent({ type: 'sell', uid });
    return { ok: true, message: `Sold ${base.name} for ${formatCoins(value)} Omega Coins.` };
  }
  depositItem(uid: string): boolean {
    const idx = this.save.inventory.findIndex((i) => i.uid === uid); if (idx < 0) return false;
    const inst = this.save.inventory[idx]; const base = this.content.items.get(inst.baseId); if (!base) return false;
    const bagCopy: ItemInstance[] = []; const left = addToBag(bagCopy, inst.baseId, inst.count, this.content.items, 1);
    if (left > 0) return false;
    // Try merging/inserting into bank.
    if (this.save.bank.length >= BANK_SIZE) { this.ui?.toast('Bank is full.', 'bad'); return false; }
    this.save.inventory.splice(idx, 1);
    if (base.stack && bagCopy[0] && bagCopy[0].count === inst.count) {
      const existing = this.save.bank.find((i) => i.baseId === inst.baseId);
      if (existing) existing.count += inst.count; else this.save.bank.push(inst);
    } else this.save.bank.push(inst);
    this.saveSoon(); this.ui?.panelDirty(); this.fireIntent({ type: 'deposit', uid }); return true;
  }
  withdrawItem(uid: string): boolean {
    const idx = this.save.bank.findIndex((i) => i.uid === uid); if (idx < 0) return false;
    const inst = this.save.bank[idx];
    const bagCopy: ItemInstance[] = []; const left = addToBag(bagCopy, inst.baseId, inst.count, this.content.items, 1);
    if (left > 0 || this.save.inventory.length >= INVENTORY_SIZE) { this.ui?.toast('Bag is full.', 'bad'); return false; }
    this.save.bank.splice(idx, 1);
    const base = this.content.items.get(inst.baseId);
    const existing = base?.stack ? this.save.inventory.find((i) => i.baseId === inst.baseId) : null;
    if (existing) existing.count += inst.count; else this.save.inventory.push(inst);
    this.saveSoon(); this.ui?.panelDirty(); this.fireIntent({ type: 'withdraw', uid }); return true;
  }
  useItem(uid: string): { ok: boolean; message: string } {
    const idx = this.save.inventory.findIndex((i) => i.uid === uid); if (idx < 0) return { ok: false, message: 'Item not found.' };
    const inst = this.save.inventory[idx]; const base = this.content.items.get(inst.baseId); if (!base) return { ok: false, message: 'Unknown item.' };
    if (base.kind !== 'consumable') return { ok: false, message: 'This item is not a consumable.' };
    let msg = '';
    if (inst.baseId === 'potion_health') { const heal = Math.round(this.stats.maxHp * 0.45); this.hp = Math.min(this.stats.maxHp, this.hp + heal); msg = `Recovered ${heal} health.`; this.audio.play('heal'); }
    else if (inst.baseId === 'potion_mana') { const heal = Math.round(this.stats.maxMp * 0.45); this.mp = Math.min(this.stats.maxMp, this.mp + heal); msg = `Recovered ${heal} mana.`; this.audio.play('heal'); }
    else if (inst.baseId === 'elixir_hero') { const h = Math.round(this.stats.maxHp * 0.6), m = Math.round(this.stats.maxMp * 0.6); this.hp = Math.min(this.stats.maxHp, this.hp + h); this.mp = Math.min(this.stats.maxMp, this.mp + m); msg = 'Hero\'s Elixir restored health and mana.'; this.audio.play('heal'); }
    else if (inst.baseId === 'scroll_item_amp') {
      if (this.ampActive()) return { ok: false, message: 'Scroll of Item Amp is already active. It cannot be stacked.' };
      this.save.itemAmpUntil = Date.now() + ITEM_AMP_MS;
      msg = 'Scroll of Item Amp active: +10% drop rate for 1 hour.'; this.audio.play('success'); this.ui?.flash(0xffd27a, 0.2);
    } else if (inst.baseId === 'dungeon_key') {
      if (this.dungeon) return { ok: false, message: 'You are already in a dungeon.' };
      const list = this.content.dungeonsByContinent[this.continentId].filter((d) => !this.save.clearedDungeons.includes(d.id));
      const target = list[0] ?? this.content.dungeonsByContinent[this.continentId][0];
      if (!target) return { ok: false, message: 'No dungeon found.' };
      // Dungeon sigil: stays on the current continent; it is not a way between zones.
      this.teleport(target.pos.x, target.pos.z + 8, this.continentId); msg = `The sigil pulls you toward ${target.name}.`; this.audio.play('portal');
    } else return { ok: false, message: 'Nothing happens.' };
    removeByUid(this.save.inventory, uid, 1);
    this.saveSoon(); this.ui?.panelDirty(); this.fireIntent({ type: 'use', uid });
    return { ok: true, message: msg };
  }

  // ============================================================ UPGRADES
  canUpgradeFor(uid: string, stoneTier: number): { plan: ReturnType<typeof planUpgrade>; base: ItemBase | null; inst: ItemInstance | null; hasStone: boolean; hasScroll: boolean; enoughCoins: boolean } {
    const loc = findInstance(this.save, uid);
    if (!loc) return { plan: planUpgrade(this.content.items.values().next().value as ItemBase, 0, 1), base: null, inst: null, hasStone: false, hasScroll: false, enoughCoins: false };
    const base = this.content.items.get(loc.inst.baseId) ?? null;
    if (!base || !base.slot || base.kind === 'consumable' || base.kind === 'stone_eq' || base.kind === 'stone_acc' || base.kind === 'scroll') {
      return { plan: planUpgrade(this.content.items.values().next().value as ItemBase, 0, 1), base, inst: loc.inst, hasStone: false, hasScroll: false, enoughCoins: false };
    }
    const plan = planUpgrade(base, loc.inst.plus, stoneTier);
    const hasStone = countCarried(this.save, plan.stoneId) >= 1;
    const hasScroll = plan.scrollCount === 0 || (!!plan.scrollId && countCarried(this.save, plan.scrollId) >= plan.scrollCount);
    const enoughCoins = this.getCoins() >= plan.fee;
    return { plan, base, inst: loc.inst, hasStone, hasScroll, enoughCoins };
  }
  upgradeItem(uid: string, stoneTier: number): { ok: boolean; success: boolean; message: string; chance: number; target: number; plus: number } {
    const info = this.canUpgradeFor(uid, stoneTier);
    const { plan, base, inst } = info;
    if (!base || !inst || !base.slot || base.kind === 'consumable' || base.kind === 'stone_eq' || base.kind === 'stone_acc' || base.kind === 'scroll') return { ok: false, success: false, message: 'This item cannot be upgraded.', chance: 0, target: inst?.plus ?? 0, plus: inst?.plus ?? 0 };
    if (!plan.ok) return { ok: false, success: false, message: plan.reason ?? 'Cannot upgrade further.', chance: plan.chance, target: plan.target, plus: inst.plus };
    if (inst.plus >= plan.max) return { ok: false, success: false, message: 'Already at maximum upgrade level.', chance: 0, target: plan.target, plus: inst.plus };
    if (!info.hasStone) return { ok: false, success: false, message: `You need one ${plan.stoneId.startsWith('stone_eq') ? GEAR_STONES[plan.stoneTier - 1].name : ACC_STONES[plan.stoneTier - 1].name} in your bag.`, chance: plan.chance, target: plan.target, plus: inst.plus };
    if (!info.hasScroll) return { ok: false, success: false, message: `You need one ${plan.scrollId === K_SCROLL ? 'K-Scroll' : 'V-Scroll'} in your bag.`, chance: plan.chance, target: plan.target, plus: inst.plus };
    if (!info.enoughCoins) return { ok: false, success: false, message: `You need ${formatCoins(plan.fee)} Omega Coins.`, chance: plan.chance, target: plan.target, plus: inst.plus };
    // Consume materials and fee on every attempt.
    removeByBaseId(this.save.inventory, plan.stoneId, 1);
    if (plan.scrollId && plan.scrollCount > 0) removeByBaseId(this.save.inventory, plan.scrollId, plan.scrollCount);
    this.setCoins(this.getCoins() - plan.fee);
    const success = Math.random() * 100 < plan.chance;
    if (success) inst.plus = plan.target;
    this.recomputeStats(true);
    this.questEvent('upgrade', 'any', 1);
    this.saveSoon(); this.ui?.panelDirty();
    return {
      ok: true, success, chance: plan.chance, target: plan.target, plus: inst.plus,
      message: success ? `${base.name} is now +${inst.plus}.` : `The forge fails. ${base.name} stays at +${inst.plus}. Nothing broke.`
    };
  }

  // ============================================================ PREMIUM / COSMETICS
  setActivePet(id: string | null): boolean {
    if (id !== null && (!findPet(id) || !this.hasPet(id))) { this.ui?.toast('You do not own that pet.', 'bad'); return false; }
    this.save.activePet = id; this.refreshPet(); this.saveSoon(); this.ui?.panelDirty(); return true;
  }
  setActiveMount(id: string | null): boolean {
    if (id !== null && (!findMount(id) || !this.save.mounts.includes(id))) { this.ui?.toast('You do not own that mount.', 'bad'); return false; }
    this.save.activeMount = id; this.save.mountActive = false; this.mountOn = false; this.refreshMount(); this.saveSoon(); this.ui?.panelDirty(); return true;
  }
  toggleMount(): void {
    const def = this.save.activeMount ? findMount(this.save.activeMount) : undefined;
    if (!def || !this.save.mounts.includes(def.id)) { this.ui?.toast('You do not have an active mount. Open the Premium Shop (P) to get one.', 'warn'); return; }
    if (this.arena) { this.ui?.toast('You cannot ride a mount in the arena.', 'warn'); return; }
    if (!this.mountOn && this.dungeon) { this.ui?.toast('You cannot ride a mount inside a dungeon.', 'warn'); return; }
    this.mountOn = !this.mountOn; this.save.mountActive = this.mountOn;
    this.audio.play('mount');
    this.ui?.toast(this.mountOn ? `${def.name} answers your call. Ride at ${MOUNT_SPEED_MPH} mph (${(MOUNT_SPEED_MPS * 3.6).toFixed(1)} km/h).` : `${def.name} rests.`, 'info');
    this.saveSoon();
  }
  setActiveFashion(id: string | null): boolean {
    if (id !== null && (!findFashion(id) || !this.hasFashion(id))) { this.ui?.toast('You do not own that fashion set.', 'bad'); return false; }
    this.save.activeFashion = id; this.rebuildRig(); this.recomputeStats(true); this.saveSoon(); this.ui?.panelDirty(); return true;
  }
  grantPremium(kind: 'pet' | 'mount' | 'fashion' | 'boost', id: string, cid: string | null = null): void {
    if (this.onlineAssets && this.onAssetIntent) {
      const useCid = cid ?? this.premiumCid;
      void this.sendIntent({ type: 'premiumGrant', kind, id, cid: useCid ?? '' }).then((res) => {
        if (res && res.ok) {
          this.handleIntentResult(res);
          this.audio.play('success');
          if (res.message) this.ui?.toast(res.message, 'good');
        } else if (res) this.ui?.toast(res.message || 'Premium delivery failed.', 'bad');
      });
      return;
    }
    import('../systems/inventory').then(({ grantPremium }) => {
      const res = grantPremium(this.save, kind, id, this.content.items);
      if (kind === 'pet' && this.save.trial.petId === id) this.save.trial.petId = null;
      if (kind === 'fashion' && this.save.trial.fashionId === id) this.save.trial.fashionId = null;
      this.ui?.toast(res.message, res.ok ? 'good' : 'bad');
      if (kind === 'pet') this.refreshPet();
      if (kind === 'mount') this.refreshMount();
      if (kind === 'fashion' && res.ok) this.rebuildRig();
      this.audio.play(res.ok ? 'success' : 'error');
      this.saveSoon();
    });
  }

  // ============================================================ WORLD / SPAWNING
  private clearOpenMobs(): void {
    for (const m of this.openMobs) m.group.removeFromParent();
    this.openMobs.length = 0; this.activeBosses.clear();
  }
  private clearDrops(): void { for (const d of this.openDrops) d.group.removeFromParent(); this.openDrops.length = 0; }

  /**
   * Removes normal open-world monsters from the 150 m clear area around every town. Runs when the world loads and
   * when the hero travels (teleport, continent switch), so a level 1 hero never meets a mob at a gate. World bosses
   * and dungeon bosses are left untouched.
   */
  private clearTownExcludedMobs(): void {
    for (let i = this.openMobs.length - 1; i >= 0; i--) {
      const m = this.openMobs[i];
      if (m.kind !== 'monster') continue;
      if (!inTownSpawnExclusion(m.x, m.z, TOWN_FLATS)) continue;
      if (m === this.lockTarget) this.cancelLock();
      m.group.removeFromParent();
      this.openMobs.splice(i, 1);
    }
  }

  /** True when the hero stands inside any town's protected safe zone (open world only). */
  private heroInSafeZone(): boolean {
    return !this.dungeon && !this.arena && inTownSafeZone(this.pos.x, this.pos.z, TOWN_FLATS);
  }

  /** True when a monster stands inside a town safe zone (open world only). */
  private mobInSafeZone(m: Mob): boolean {
    return !this.dungeon && !this.arena && inTownSafeZone(m.x, m.z, TOWN_FLATS);
  }

  private spawnWorldBosses(): void {
    const now = Date.now();
    for (const def of this.content.worldBossesByContinent[this.continentId]) {
      const live = this.activeBosses.get(def.id);
      if (live && !live.dead) continue; // already standing: spawnWorldBosses can be called again safely
      const key = `wb_${def.id}_respawn`;
      if (this.save.flags[key] && now < this.save.flags[key]) continue;
      const y = this.world.surfaceY(def.spawn.x, def.spawn.z);
      const mob = this.createCreatureMob(def.id, def.name, def.level, def.hp, def.atk, Math.round(xpRewardForLevel(def.level) * 14), def.scale, def.body, def.parts, def.palette, def.abilities, def.loot, 'worldboss', { kind: 'worldboss', def }, undefined, { family: monsterFamilyForBoss(this.continentId, def.palette), role: 'guardian', continent: this.continentId });
      mob.x = def.spawn.x; mob.y = y; mob.z = def.spawn.z; mob.homeX = mob.x; mob.homeZ = mob.z;
      this.openMobs.push(mob); this.activeBosses.set(def.id, mob); this.mobRoot.add(mob.group);
      mob.group.position.set(mob.x, mob.y, mob.z);
    }
    // Live holiday boss: one per continent, next to that continent's first world-boss site. The schedule (and so the boss) comes from the server.
    const hb = holidayBossForEvent(this.holidayNow()?.id);
    if (hb && !this.activeBosses.has(hb.id)) {
      const key = `hb_${hb.id}_respawn`;
      if (!(this.save.flags[key] && now < this.save.flags[key])) {
        const base = this.content.worldBossesByContinent[this.continentId]?.[0];
        if (base) {
          const st = holidayBossStats(hb, this.continentId);
          const hx = base.spawn.x + hb.spawnOffset[0], hz = base.spawn.z + hb.spawnOffset[1];
          const tpl = getHolidayTemplate(hb);
          const xp = Math.round(xpRewardForLevel(st.level) * 14);
          const mob = this.createCreatureMob(hb.id, hb.name, st.level, st.hp, st.atk, xp, hb.scale, 'biped', [], hb.palette, hb.abilities as MobAbility[], hb.loot, 'worldboss', { kind: 'holiday', def: hb }, tpl);
          mob.x = hx; mob.y = this.world.surfaceY(hx, hz); mob.z = hz; mob.homeX = hx; mob.homeZ = hz;
          mob.radius = 2.4 * hb.scale;
          mob.weakMesh = (mob.refs?.group.getObjectByName('weak') as THREE.Object3D | null) ?? null;
          mob.exposed = 0;
          mob.group.rotation.y = Math.PI + Math.atan2(hx - base.spawn.x, hz - base.spawn.z);
          this.openMobs.push(mob); this.activeBosses.set(hb.id, mob); this.mobRoot.add(mob.group);
          mob.group.position.set(mob.x, mob.y, mob.z);
        }
      }
    }
  }

  private createCreatureMob(defId: string, name: string, level: number, hp: number, atk: number, xp: number, scale: number, body: string, parts: string[], palette: number[], abilities: MobAbility[], drops: { baseId: string; chance: number; count?: number }[], kind: Mob['kind'], special?: Mob['special'], tplOverride?: CreatureRefs, look?: { family?: MonsterFamily; role?: string; continent?: number; habitat?: string }): Mob {
    const continent = look?.continent ?? this.continentId;
    const family = look?.family ?? (look?.habitat !== undefined ? monsterFamilyFor(continent, look.habitat) : monsterFamilyForBoss(continent, palette));
    const role = look?.role ?? 'beast';
    const tpl = tplOverride ?? getMonsterTemplate(`${family}|${body}|${role}|${parts.slice().sort().join(',')}|${palette.join(',')}|${bits(scale)}`, { body, parts, palette, scale, family, role, continent, habitat: look?.habitat });
    const refs = cloneCreature(tpl);
    const group = refs.group;
    const m: Mob = {
      uid: makeUid('mob'), kind, defId, name, level, hp, maxHp: hp, atk, def: 2 + level * 0.55, xp, radius: 1.2 * scale,
      group, refs, rig: null, x: 0, y: 0, z: 0, homeX: 0, homeZ: 0, yaw: 0, dead: false, aggro: false, state: 'idle',
      attackCd: 0.6, abilityCd: abilities.map((a) => 1.5 + Math.random() * a.cd), abilities, drops, special,
      attackAnim: -1, castAnim: -1, aiTimer: Math.random() * 0.3, stagger: this.openMobs.length + (this.hostiles?.length ?? 0), wanderT: Math.random() * 5, wanderA: 0, deathT: 0, hitT: 0, damageDealt: 0, phase: 1, enraged: false, sizeScale: scale
    };
    if (kind === 'worldboss') { m.radius = 2.4 * scale; m.xp = xp; }
    return m;
  }
  private createMonsterMob(def: MonsterDef, levelOverride?: number, hpMult = 1, atkMult = 1): Mob {
    const level = levelOverride ?? def.level;
    const scale = levelOverride ? def.scale * (1 + def.scale * 0.08) : def.scale;
    const drops = def.drops.map((d) => ({ baseId: d.baseId, chance: d.chance }));
    const m = this.createCreatureMob(def.id, def.name, level, Math.round(def.hp * hpMult), Math.round(def.atk * atkMult), def.xp, scale, def.body, def.parts, def.palette, def.abilities, drops, 'monster', undefined, undefined, { family: monsterFamilyFor(def.continent, def.habitat), role: def.role, continent: def.continent, habitat: def.habitat });
    m.def = (levelOverride ? (level / def.level) : 1) * def.def; void m.def;
    return m;
  }
  private spawnInitialMonsters(): void {
    this.spawnTimer = 0.2;
    this.clearTownExcludedMobs();
    // Named hunting grounds outside the 150 m clear area are always populated first.
    this.spawnHuntingGroundPacks();
    // Retry each initial spawn a few times so a transient reject (town exclusion, boss site, slope) never leaves the
    // player without normal monsters at the start.
    for (let i = 0; i < 9; i++) {
      for (let tries = 0; tries < 12; tries++) { if (this.spawnOneMonster(true)) break; }
    }
  }
  /** Picks the monster definition for one hunting-ground member: its pack's level and the sub-biome where it stands. */
  private huntingMonster(list: MonsterDef[], ground: HuntingGround, level: number, seed: number, x: number, z: number): MonsterDef | null {
    const here = subBiomeAt(x, z);
    const local = list.filter((d) => subBiomeForMonster(this.continentId, d.habitat).id === here.id);
    const band = local.filter((d) => d.level >= ground.levelMin && d.level <= ground.levelMax);
    const pool = band.filter((d) => d.level === level);
    const use = pool.length > 0 ? pool : band;
    if (use.length === 0) return null;
    let best = use[0], bd = Math.abs(best.level - level);
    for (const d of use) { const dd = Math.abs(d.level - level); if (dd < bd) { bd = dd; best = d; } }
    const same = use.filter((d) => Math.abs(d.level - level) === bd);
    return same[Math.abs(seed) % same.length];
  }
  /** Ensures every hunting ground on the current continent has its small packs (2-3 monsters, no elites). */
  private spawnHuntingGroundPacks(): void {
    if (this.dungeon || this.arena) return;
    const list = this.content.monstersByContinent[this.continentId];
    if (!list || list.length === 0) return;
    for (const ground of huntingGroundsForContinent(this.continentId)) {
      for (let pi = 0; pi < ground.packs.length; pi++) {
        const pack = ground.packs[pi];
        // Skip when any member of this pack is still present (alive or its corpse is fading): no duplicates.
        if (this.openMobs.some((m) => m.huntingGroundId === ground.id && m.huntingPack === pi)) continue;
        for (let mi = 0; mi < pack.members.length; mi++) {
          const member = pack.members[mi];
          if (inTownSpawnExclusion(member.x, member.z, TOWN_FLATS)) continue;
          if (!isLandAt(member.x, member.z) || landFieldAt(member.x, member.z) < 20) continue;
          const seed = ground.packs.length * 17 + pi * 7 + mi;
          const def = this.huntingMonster(list, ground, member.level, seed, member.x, member.z);
          if (!def) continue;
          if (subBiomeAt(member.x, member.z).id !== subBiomeForMonster(this.continentId, def.habitat).id) continue;
          const mob = this.createMonsterMob(def, member.level === def.level ? undefined : member.level);
          mob.x = member.x; mob.z = member.z; mob.y = this.world.surfaceY(member.x, member.z);
          mob.homeX = mob.x; mob.homeZ = mob.z; mob.yaw = (seed * 1.7) % (Math.PI * 2);
          mob.elite = null; mob.huntingGroundId = ground.id; mob.huntingPack = pi;
          mob.group.position.set(mob.x, mob.y, mob.z); mob.group.rotation.y = mob.yaw;
          this.openMobs.push(mob); this.mobRoot.add(mob.group);
          if (mob.refs) mob.radius = Math.max(0.9, 1.1 * (mob.refs.height / 2.4) * mob.sizeScale);
        }
      }
    }
  }
  private pickSpawnPoint(minR: number, maxR: number): { x: number; z: number; y: number } | null {
    for (let tries = 0; tries < 18; tries++) {
      const a = Math.random() * Math.PI * 2, r = minR + Math.random() * (maxR - minR);
      const x = clamp(this.pos.x + Math.cos(a) * r, -5950, 5950), z = clamp(this.pos.z + Math.sin(a) * r, -7450, 7450);
      if (continentAt(x, z) !== this.continentId) continue;
      if (inTownSpawnExclusion(x, z, TOWN_FLATS)) continue;
      if (inHuntingGroundReserve(x, z)) continue;
      if (landFieldAt(x, z) < 18) continue; // stay off the shore and out of the sea
      const y = this.world.surfaceY(x, z);
      if (y < 3 || slopeAt(x, z) > 0.55) continue;
      return { x, y, z };
    }
    return null;
  }
  private spawnOneMonster(initial = false): boolean {
    const list = this.content.monstersByContinent[this.continentId];
    if (!list || list.length === 0) return false;
    const pt = this.pickSpawnPoint(initial ? 16 : 26, initial ? 36 : 52);
    if (!pt) return false;
    // Only monsters whose own sub-biome covers the spawn point may spawn here.
    const here = subBiomeAt(pt.x, pt.z);
    const inSub = list.filter((d) => subBiomeForMonster(this.continentId, d.habitat).id === here.id);
    if (inSub.length === 0) return false;
    // Prefer monsters near the player's level.
    const near = inSub.filter((d) => Math.abs(d.level - this.level) <= Math.max(6, this.level * 0.08));
    const pool = near.length >= 3 ? near : inSub;
    // Starter zone (250 m around any town): only the town's low level band, small packs of 2-3, never elite/champion.
    const starter = starterTownAt(pt.x, pt.z);
    let spawnDef: MonsterDef;
    if (starter) {
      const band = starterLevelBand(starter);
      const low = inSub.filter((d) => d.level >= band.min && d.level <= band.max);
      const use = low.length > 0 ? low : pool;
      spawnDef = use[Math.floor(Math.random() * use.length)];
    } else spawnDef = pool[Math.floor(Math.random() * pool.length)];
    // Avoid spawning inside a world boss.
    for (const [, b] of this.activeBosses) { if (!b.dead && (b.x - pt.x) ** 2 + (b.z - pt.z) ** 2 < 150) return false; }
    // Packs: monsters gather in small groups so fights feel like swarms, not single duels.
    const packSize = starter
      ? 2 + Math.floor(Math.random() * 2)
      : initial ? 1 + (Math.random() < 0.5 ? 1 : 0) : 1 + Math.floor(Math.random() * 3) + (Math.random() < 0.25 ? 1 : 0);
    const aliveRegular = this.openMobs.reduce((n, m) => n + (!m.dead && m.kind === 'monster' ? 1 : 0), 0);
    const room = Math.max(0, 16 - aliveRegular);
    let spawned = 0;
    for (let i = 0; i < Math.min(packSize, room); i++) {
      const a = Math.random() * Math.PI * 2, r = i === 0 ? 0 : 2.2 + Math.random() * 2.6;
      const mx = clamp(pt.x + Math.cos(a) * r, -5950, 5950), mz = clamp(pt.z + Math.sin(a) * r, -7450, 7450);
      if (continentAt(mx, mz) !== this.continentId) continue;
      if (inTownSpawnExclusion(mx, mz, TOWN_FLATS)) continue;
      if (inHuntingGroundReserve(mx, mz)) continue;
      if (subBiomeAt(mx, mz).id !== here.id) continue; // each pack member stays in the monster's own sub-biome
      const mob = this.createMonsterMob(spawnDef);
      const roll = Math.random();
      // Elites and champions: tougher with a visible aura. Rewards and drop chances stay exactly the same.
      // The first 250 m around every town is a starter zone: normal monsters only, no elites or champions.
      const elite: 'elite' | 'champion' | null = starter ? null : roll < 0.025 ? 'champion' : roll < 0.11 ? 'elite' : null;
      mob.x = mx; mob.y = this.world.surfaceY(mx, mz); mob.z = mz; mob.homeX = mx; mob.homeZ = mz; mob.yaw = Math.random() * 6.28;
      if (elite) this.makeElite(mob, elite);
      mob.group.position.set(mob.x, mob.y, mob.z); mob.group.rotation.y = mob.yaw;
      this.openMobs.push(mob); this.mobRoot.add(mob.group);
      spawned++;
      // Template scale already sits on the cloned root; keep sizeScale for hit reactions.
      if (mob.refs) mob.radius = Math.max(0.9, 1.1 * (mob.refs.height / 2.4) * mob.sizeScale);
    }
    return spawned > 0;
  }
  /** Marks a monster as elite or champion: bigger, tougher, with a coloured affix aura and a title. */
  private makeElite(mob: Mob, kind: 'elite' | 'champion'): void {
    const mult = kind === 'champion' ? 1.48 : 1.24;
    mob.elite = kind;
    mob.name = `${kind === 'champion' ? 'Champion' : 'Elite'} ${mob.name}`;
    mob.maxHp = Math.round(mob.maxHp * (kind === 'champion' ? 3.2 : 2.1)); mob.hp = mob.maxHp;
    mob.atk = Math.round(mob.atk * (kind === 'champion' ? 1.25 : 1.12));
    mob.radius *= mult;
    mob.sizeScale *= mult;
    mob.group.scale.setScalar(mob.sizeScale);
    const color = kind === 'champion' ? 0xffc83a : 0x8fd8ff;
    const aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: getTextures().glow, color, transparent: true, opacity: kind === 'champion' ? 0.75 : 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
    aura.scale.set(6.5, 6.5, 1); aura.position.y = 1.4; mob.group.add(aura);
    // Affix ring on the ground under the elite.
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.75, 1.0, 28), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.65, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.08; ring.scale.setScalar(1.9 / mult); mob.group.add(ring);
    if (mob.refs) { const m = mob.refs; void m; }
  }

  // ============================================================ MOB MANAGEMENT / DAMAGE
  private activeMobList(): Mob[] {
    if (this.arena) return [this.arena.bot];
    return this.dungeon ? this.hostiles : this.openMobs;
  }
  nearestHostile(x: number, z: number, maxDist: number, aliveOnly = true): Mob | null {
    if (this.heroInSafeZone()) return null; // safe zone: no target, attack, pet pull or loot while the hero stands inside
    const list = this.activeMobList();
    let best: Mob | null = null, bd = maxDist * maxDist;
    for (let i = 0; i < list.length; i++) {
      const m = list[i]; if (m.dead || (aliveOnly && m.hp <= 0)) continue;
      if (this.mobInSafeZone(m)) continue; // safe zone monsters cannot be targeted by hero, pet, summon or merc
      const dx = m.x - x, dz = m.z - z; const d = dx * dx + dz * dz;
      if (d < bd) { bd = d; best = m; }
    }
    return best;
  }

  private damageMob(mob: Mob, amount: number, crit: boolean, color = '#fff0c0', source: 'player' | 'pet' = 'player'): void {
    if (mob.dead) return;
    // Safe zone: while the hero stands inside a town safe zone no attack can strike out, and no hero, pet, summon
    // or mercenary hit can damage, kill or loot a monster inside the ring.
    if (this.heroInSafeZone() || this.mobInSafeZone(mob)) return;
    // Holiday boss weak point: a hit while the weak point is open deals extra damage and always crits.
    const weakHit = mob.special?.kind === 'holiday' && source === 'player' && (mob.exposed ?? 0) > 0;
    if (weakHit && mob.special?.kind === 'holiday') { amount *= mob.special.def.weak.mult; crit = true; }
    const dmg = Math.max(1, Math.round(amount));
    if (mob.kind === 'arena' && this.arena) {
      if (this.arena.pvp) {
        this.onNetworkSend?.({ t: 'arena:hit', target: this.arena.foeToken, dmg, crit });
      }
    }
    if (mob.kind === 'arena') { this.arena!.bot.hp = Math.max(0, this.arena!.bot.hp - dmg); }
    else mob.hp -= dmg;
    mob.damageDealt += source === 'player' ? dmg : 0;
    mob.hitT = 0.18;
    if (!mob.aggro) mob.aggro = true;
    const topY = mob.y + (mob.refs?.height ?? 2.4) * mob.sizeScale + (mob.kind === 'worldboss' ? 3 : 0.8);
    // Crit numbers pop bigger and float with a crit tag.
    this.effects.damageNumber(mob.x + (Math.random() - 0.5) * 0.8, topY, mob.z, crit ? `${dmg}!` : String(dmg), crit ? '#ffe27a' : color, crit);
    if (weakHit && mob.special?.kind === 'holiday') this.effects.damageNumber(mob.x + 0.6, topY + 0.7, mob.z, `WEAK POINT! ${mob.special.def.weak.name}`, '#ffe27a', true);
    // Hit flash on the struck model plus a bright spark burst.
    this.effects.hitFlash(mob.x, mob.y + 1.2 * mob.sizeScale, mob.z, 1.4 * mob.sizeScale, crit ? 0xffe27a : 0xfff0c8, crit);
    if (crit) this.effects.shockwave(mob.x, mob.y, mob.z, 0xffe27a, 2.6 * mob.sizeScale, 0.4, 0, 0.45, 0xffffff, false);
    // Brief hit stop on heavy hits and crits (deliberate impact beat).
    if (source === 'player' && (crit || dmg >= mob.maxHp * 0.18)) this.hitStop = Math.max(this.hitStop, crit ? 0.055 : 0.035);
    // Knockback on crits: small shove away from the hero, bosses only wobble.
    if (crit && source === 'player' && mob.kind !== 'arena' && mob.kind !== 'dungeonboss' && mob.kind !== 'worldboss') {
      const kx = mob.x - this.pos.x, kz = mob.z - this.pos.z; const kl = Math.hypot(kx, kz) || 1;
      const push = mob.elite === 'champion' ? 0.25 : 0.55;
      mob.x += (kx / kl) * push; mob.z += (kz / kl) * push;
      mob.kbT = 0.16; mob.kbX = (kx / kl) * push; mob.kbZ = (kz / kl) * push;
      if (!this.dungeon && !this.arena) mob.y = this.world.surfaceY(mob.x, mob.z);
    }
    if (crit) this.audio.play('crit'); else if (Math.random() < 0.5) this.audio.play('hit');
    this.lastCombatT = this.time;
    // Multiplayer: tell server about damage to shared world bosses.
    if (mob.kind === 'worldboss' && this.networkConnected) {
      this.onNetworkSend?.({ t: 'boss:damage', bossId: mob.defId, dmg, maxHp: mob.maxHp, continent: this.continentId });
    }
    // Party run: share dungeon boss HP with the other real party members.
    if (this.party && this.dungeon && mob === this.dungeon.boss && this.networkConnected) {
      if (this.time - this.bossSyncT > 0.2) { this.bossSyncT = this.time; this.onNetworkSend?.({ t: 'party:boss', hp: Math.max(0, Math.round(mob.hp)), maxHp: Math.round(mob.maxHp) }); }
    }
    if (mob.hp <= 0) this.killMob(mob, dmg, crit);
  }

  private killMob(mob: Mob, dmg = 0, crit = false): void {
    if (mob.dead) return;
    if (mob === this.lockTarget) this.cancelLock();
    mob.dead = true; mob.hp = 0; mob.aggro = false; mob.deathT = 3.2;
    this.lastCombatT = this.time;
    if (mob.kind === 'arena') { if (!this.arena?.pvp) this.finishArena(true); return; }
    // Death visual: the body dissolves into embers and ash with a small loot sparkle shower while the corpse fades.
    const isBoss = mob.kind === 'dungeonboss' || mob.kind === 'worldboss';
    const isElite = !!mob.elite;
    this.effects.enemyDissolve(mob.x, mob.y + 0.08, mob.z, mob.sizeScale, isBoss, isElite);
    if (isBoss) {
      this.effects.shockwave(mob.x, mob.y, mob.z, 0xffd27a, 9, 0.9, 0, 0.75, 0xffffff, true);
      this.effects.dust(mob.x, mob.y, mob.z, 0xa89c8c, 16, 2.2);
    } else if (dmg > 0 && dmg >= mob.maxHp * 0.35) {
      this.effects.shockwave(mob.x, mob.y, mob.z, 0xffd9a0, 3.4, 0.5, 0, 0.45, 0xffffff, false);
    }
    // Short slow motion on big kills (never on the low tier; bosses use the kill moment below).
    if (!isBoss && (isElite || crit || dmg >= mob.maxHp * 0.3)) this.slowMo.trigger(0.16, 0.42);
    // XP and loot.
    if (mob.xp > 0) this.gainXp(mob.xp);
    this.questEvent('kill', mob.defId, 1);
    const coinGain = Math.round(6 + mob.level * 2.2 + Math.random() * mob.level * 2);
    this.partyShareXp(mob.xp);
    const rewards: string[] = []; let bossTitle = ''; let bossSub = '';
    if (mob.kind === 'dungeonboss' && mob.special?.kind === 'dungeon') {
      const dd = mob.special.def;
      const first = !this.save.clearedDungeons.includes(dd.id);
      if (first) this.save.clearedDungeons.push(dd.id);
      const coins = dd.coins * (first ? 2 : 1);
      this.awardCoins(coins, 'dungeon');
      rewards.push(`Omega Coins: ${formatCoins(BigInt(coins))}${first ? ' (first clear ×2)' : ''}`);
      bossTitle = dd.boss.name; bossSub = `${dd.name}${first ? ' · First clear bonus' : ''}`;
      if (this.dungeon) { this.dungeon.cleared = true; this.dungeon.firstClear = first; }
      this.gainXp(Math.round(dd.xp * (first ? 1.5 : 1)));
      rewards.push(`XP: ${formatCoins(BigInt(Math.round(dd.xp * (first ? 1.5 : 1))))}`);
      this.partyShareXp(Math.round(dd.xp * (first ? 1.5 : 1)));
      this.questEvent('dungeon', dd.id, 1);
      if (this.party) this.onNetworkSend?.({ t: 'party:bossDead' });
      // Set gear: one guaranteed piece from the boss's two sets, plus a rare bonus roll at the rare-drop chance.
      const sid = Math.random() < 0.5 ? dd.setIds[0] : dd.setIds[1];
      const set = this.content.sets.get(sid);
      if (set) {
        const piece = set.pieces[Math.floor(Math.random() * set.pieces.length)];
        this.spawnDrop(piece, 1, mob.x + 1.3, mob.y, mob.z + 0.5, true);
        rewards.push(`Set piece: ${this.content.items.get(piece)?.name ?? piece}`);
      }
      if (Math.random() < this.rareChance()) {
        const sid2 = Math.random() < 0.5 ? dd.setIds[0] : dd.setIds[1];
        const set2 = this.content.sets.get(sid2);
        if (set2) { const rp = set2.pieces[Math.floor(Math.random() * set2.pieces.length)]; this.spawnDrop(rp, 1, mob.x - 1.3, mob.y, mob.z + 0.5, true); rewards.push(`Rare bonus: ${this.content.items.get(rp)?.name ?? rp}`); }
        else { const ri = this.randomRareItem(mob.level); this.spawnDrop(ri, 1, mob.x - 1.3, mob.y, mob.z + 0.5, true); rewards.push(`Rare bonus: ${this.content.items.get(ri)?.name ?? ri}`); }
      }
      const tier = dd.level < 50 ? 2 : dd.level < 100 ? 3 : 4;
      if (Math.random() < 0.5) { const st = Math.random() < 0.5 ? `stone_eq_${tier}` : `stone_acc_${tier}`; this.spawnDrop(st, 1, mob.x, mob.y, mob.z - 1.2, true); rewards.push(`Forge stone: ${this.content.items.get(st)?.name ?? st}`); }
      this.ui?.toast(`${dd.boss.name} is defeated! ${first ? 'First clear bonus!' : ''}`, 'good');
      this.ui?.banner('Dungeon Cleared', `${dd.name} · ${dd.boss.name} has fallen.`);
    } else if (mob.kind === 'worldboss' && mob.special?.kind === 'holiday') {
      // Holiday boss: seasonal drop is guaranteed, plus coin and stone loot. Kills count for the event contest on the server.
      const hb = mob.special.def;
      this.save.bossKills++;
      this.save.flags[`hb_${hb.id}_respawn`] = Date.now() + hb.respawn * 1000;
      this.awardCoins(coinGain * 8, 'boss');
      rewards.push(`Omega Coins: ${formatCoins(BigInt(coinGain * 8))}`);
      rewards.push(`XP: ${formatCoins(BigInt(mob.xp))}`);
      bossTitle = hb.name; bossSub = `Holiday boss · ${this.holidayNow()?.name ?? hb.eventId}`;
      for (const l of hb.loot) {
        if (l.baseId === 'coins') continue;
        if (Math.random() < l.chance) this.spawnDrop(l.baseId, l.count ?? 1, mob.x + (Math.random() - 0.5) * 3, mob.y, mob.z + (Math.random() - 0.5) * 3, true);
      }
      this.spawnDrop(hb.drop.baseId, 1, mob.x, mob.y, mob.z + 1.6, true);
      rewards.push(`Seasonal drop: ${this.content.items.get(hb.drop.baseId)?.name ?? hb.drop.name}`);
      if (Math.random() < this.rareChance()) { const rw = this.randomRareItem(mob.level); this.spawnDrop(rw, 1, mob.x + 1.2, mob.y, mob.z + 1.5, true); rewards.push(`Rare bonus: ${this.content.items.get(rw)?.name ?? rw}`); }
      this.questEvent('boss', hb.id, 1);
      this.ui?.banner('Holiday Boss Defeated', `${hb.name} falls. ${hb.drop.name} is yours!`);
      this.ui?.toast(`${hb.name} drops ${hb.drop.name}!`, 'good');
    } else if (mob.kind === 'worldboss' && mob.special?.kind === 'worldboss') {
      const wb = mob.special.def;
      this.save.bossKills++;
      this.save.flags[`wb_${wb.id}_respawn`] = Date.now() + wb.respawn * 1000;
      this.awardCoins(coinGain * 8, 'boss');
      rewards.push(`Omega Coins: ${formatCoins(BigInt(coinGain * 8))}`);
      rewards.push(`XP: ${formatCoins(BigInt(mob.xp))}`);
      bossTitle = wb.name; bossSub = `World boss · ${CONTINENTS[wb.continent].name}`;
      for (const l of wb.loot) {
        if (l.baseId === 'coins') continue;
        const chance = l.baseId.startsWith('acc_') || l.baseId.startsWith('scroll') ? Math.max(l.chance, this.rareChance()) : l.chance;
        if (Math.random() < chance) { this.spawnDrop(l.baseId, l.count ?? 1, mob.x + (Math.random() - 0.5) * 3, mob.y, mob.z + (Math.random() - 0.5) * 3, true); rewards.push(this.content.items.get(l.baseId)?.name ?? l.baseId); }
      }
      if (Math.random() < this.rareChance()) { const rw = this.randomRareItem(wb.level); this.spawnDrop(rw, 1, mob.x, mob.y, mob.z + 1.5, true); rewards.push(`Rare bonus: ${this.content.items.get(rw)?.name ?? rw}`); }
      this.questEvent('boss', wb.id, 1);
      this.ui?.banner('World Boss Defeated', `${wb.name} falls in ${CONTINENTS[wb.continent].name}.`);
      this.ui?.toast(`${wb.name} drops rare loot!`, 'good');
    } else {
      this.awardCoins(coinGain, 'kill');
      for (const d of mob.drops) if (Math.random() < d.chance) this.spawnDrop(d.baseId, 1, mob.x + (Math.random() - 0.5) * 2, mob.y, mob.z + (Math.random() - 0.5) * 2, false);
      // Base rare drop roll: 10% (20% while Scroll of Item Amp is active).
      if (Math.random() < this.rareChance()) this.spawnDrop(this.randomRareItem(mob.level), 1, mob.x, mob.y, mob.z, false);
      else if (Math.random() < 0.3) this.spawnDrop('potion_health', 1, mob.x, mob.y, mob.z, false);
    }
    // End-of-fight loot shower: gold piles arc out, health orbs drop for the hero to walk over. Drop rates and coin values are unchanged.
    this.spawnGoldPile(mob.x, mob.y, mob.z, coinGain);
    if (Math.random() < 0.16) this.spawnHealthOrb(mob.x + (Math.random() - 0.5) * 2.4, mob.y, mob.z + (Math.random() - 0.5) * 2.4);
    if (mob.kind === 'dungeonboss' || mob.kind === 'worldboss') {
      for (let i = 0; i < 3; i++) this.spawnHealthOrb(mob.x + (Math.random() - 0.5) * 4, mob.y, mob.z + (Math.random() - 0.5) * 4);
      this.bossKillMoment(bossTitle || mob.name, bossSub || mob.name, rewards);
    }
    this.saveSoon();
  }

  /** Boss kill moment: brief slow motion, rising loot burst, camera cut-in and a reward panel. */
  private bossKillMoment(title: string, sub: string, rewards: string[]): void {
    this.slowMo.trigger(0.22, 0.3);
    this.effects.addShake(0.7);
    this.effects.shockwave(this.pos.x, this.pos.y, this.pos.z, 0xffe08a, 9, 0.9, 0, 0.7, 0xffffff, true);
    this.effects.ring(this.pos.x, this.pos.y, this.pos.z, 0xffe08a, 9, 0.9);
    this.effects.ring(this.pos.x, this.pos.y, this.pos.z, 0xffffff, 5.5, 0.7, 0.08);
    this.effects.beam(this.pos.x, this.pos.y, this.pos.z, this.yaw, 0xffe08a, 0, 2.2, 1.0, true, 16);
    this.effects.burst(this.pos.x, this.pos.y + 1.2, this.pos.z, 0xffd27a, 60, 9, 0.55, 6, 1.1, 4);
    if (QUALITY_PRESETS[this.renderer.quality].cutIns) this.cutIn = { t: 0, dur: 1.9, kind: 'bossKill', x: this.pos.x, y: this.pos.y, z: this.pos.z, name: title };
    this.ui?.banner('Victory', `${title} has fallen.`);
    this.ui?.bossReward(title, sub, rewards.length ? rewards : ['The battle is won.']);
  }

  /** Boss intro: name banner, roar shockwave and a short camera cut-in (skipped on low quality). */
  private startBossIntro(mob: Mob): void {
    if (this.bossIntroShown.has(mob.uid)) return;
    this.bossIntroShown.add(mob.uid);
    this.effects.addShake(0.45);
    for (let i = 0; i < 3; i++) this.effects.ring(mob.x, mob.y, mob.z, mob.kind === 'dungeonboss' ? 0xff7a4a : 0xffd27a, 6 + i * 4, 0.7 + i * 0.2, i * 0.12);
    this.effects.playSkill('aoe', 'roar', mob.x, mob.y, mob.z, mob.yaw, 0, 6, mob.kind === 'dungeonboss' ? 0xff7a4a : 0xffd27a, 0xffffff);
    if (QUALITY_PRESETS[this.renderer.quality].cutIns) this.cutIn = { t: 0, dur: 2.1, kind: 'bossIntro', x: mob.x, y: mob.y, z: mob.z, name: mob.name };
    this.ui?.banner(mob.name, mob.enraged ? 'is enraged!' : 'enters the fray!');
  }
  private randomRareItem(level: number): string {
    const tier = level < 35 ? 1 : level < 75 ? 2 : level < 120 ? 3 : 4;
    const r = Math.random();
    if (r < 0.45) return Math.random() < 0.5 ? `stone_eq_${tier}` : `stone_acc_${tier}`;
    if (r < 0.65) return K_SCROLL;
    if (r < 0.8) return V_SCROLL;
    if (r < 0.9) return 'elixir_hero';
    const ti = Math.min(3, tier - 1);
    const accSlot = ['acc_amulet', 'acc_earring', 'acc_bracelet', 'acc_ring'][Math.floor(Math.random() * 4)];
    return `${accSlot}_t${ti}_v0`;
  }

  private mobAbilityDamage(mob: Mob, pct: number, abilityName: string): void {
    if (this.heroInSafeZone()) return; // safe zone: no monster, pet or merc attack can hurt the hero there
    const defBuff = this.buffs.reduce((a, b) => a + (b.stat === 'defense' ? b.pct : 0), 0);
    let dmg = monsterDamage(mob.atk * (mob.enraged ? 1.3 : 1), pct, this.stats.defense, this.level);
    dmg = Math.max(1, Math.round(dmg * (1 - Math.min(0.65, defBuff))));
    this.damagePlayer(dmg, `${mob.name} uses ${abilityName}`);
  }
  damagePlayer(dmg: number, _source: string): void {
    if (this.arena?.over) return;
    // A real dodge: the roll has short invulnerability frames at the start.
    if (this.dodgeT > 0.1) {
      this.effects.damageNumber(this.pos.x, this.pos.y + 2.7, this.pos.z, 'Dodge', '#bfe6ff', false);
      this.effects.ring(this.pos.x, this.pos.y, this.pos.z, 0xbfe6ff, 2.0, 0.3);
      return;
    }
    if (this.shieldAbsorb > 0) {
      const absorbed = Math.min(this.shieldAbsorb, dmg); this.shieldAbsorb -= absorbed; dmg -= absorbed;
      if (absorbed > 0) this.effects.damageNumber(this.pos.x, this.pos.y + 2.7, this.pos.z, `absorbed ${Math.round(absorbed)}`, '#9ad8ff', false);
    }
    if (dmg <= 0) return;
    this.hp = Math.max(0, this.hp - dmg);
    this.lastCombatT = this.time;
    this.effects.damageNumber(this.pos.x, this.pos.y + 2.5, this.pos.z, `-${Math.round(dmg)}`, '#ff7070', false);
    this.audio.play('hit');
    this.ui?.wakeHud?.();
    this.ui?.flash(0xff2a2a, Math.min(0.28, 0.08 + dmg / Math.max(1, this.stats.maxHp) * 0.6));
    if (this.hp > 0) this.heroHitAnim = 0;
    if (this.hp <= 0) this.onPlayerDeath();
  }
  private onPlayerDeath(): void {
    this.cancelLock();
    if (this.arena) { this.finishArena(false); return; }
    if (this.dungeon) { this.exitDungeon(true); }
    // Respawn at the nearest town in the hero's current zone. Respawn never crosses zones: use a teleport crystal
    // to travel to another continent.
    const town = nearestTownInZone(this.content.towns, this.pos.x, this.pos.z, this.continentId)
      ?? this.content.towns.find((t) => t.continent === this.continentId) ?? this.content.towns[0];
    const arrival = this.world.townArrival(town.id);
    this.yaw = 0; this.camYaw = 0;
    this.teleport(arrival ? arrival.x : town.x, arrival ? arrival.z : town.z + 34, town.continent);
    this.hp = Math.round(this.stats.maxHp * 0.6); this.mp = Math.round(this.stats.maxMp * 0.6); this.shieldAbsorb = 0;
    this.ui?.banner('You Have Fallen', `You wake in ${town.name}.`);
    this.ui?.flash(0x000000, 0.55);
    this.persist();
  }
  /** Deliberate teleport-class travel. Callers must keep the continent the same (dungeon sigil, respawn, fast travel
   *  inside a zone) or use the citadel crystal route (teleportToCrystal), which is the only cross-zone path. */
  teleport(x: number, z: number, continent: number): void {
    this.cancelLock();
    const cont = continent !== undefined ? continent : continentAt(x, z);
    if (this.dungeon) this.exitDungeon(true);
    if (this.arena) this.exitArena(true);
    this.pos.set(x, 0, z); this.camYaw = this.yaw; this.netTp = true;
    if (cont !== this.continentId) this.switchContinent(cont, true);
    this.world.update(0.016, this.time, this.pos.x, this.pos.y, this.pos.z, cont);
    this.snapHeroToFloor();
    this.clearTownExcludedMobs();
    this.rig.root.position.copy(this.pos);
    this.camera.position.set(this.pos.x - Math.sin(this.camYaw) * this.camDist, this.pos.y + 4, this.pos.z - Math.cos(this.camYaw) * this.camDist);
    this.refreshPet();
    this.persist();
  }

  /** Puts the hero's feet on the drawn floor surface at his current position (spawn, teleport, continent switch).
   *  Same height-field lookup as the per-frame step, so the hero never starts or lands inside a raised slab. */
  private snapHeroToFloor(): void {
    this.heroFall.vy = 0; this.heroFall.grounded = true;
    this.heroSampleFresh = false;
    if (this.dungeon || this.arena) { this.pos.y = 0; return; }
    this.pos.y = this.world.floorHeightAt(this.pos.x, this.pos.z);
  }

  // ============================================================ LOOT DROPS + PET PICKUP
  private addDropEntity(drop: DropEntity): void {
    drop.group.position.set(drop.x, drop.y + 0.6, drop.z);
    this.lootRoot.add(drop.group);
    if (this.dungeon) this.hostileDrops().push(drop); else this.openDrops.push(drop);
  }
  private spawnDrop(baseId: string, count: number, x: number, y: number, z: number, directToPlayer = false): void {
    if (!this.content.items.has(baseId)) return;
    const drop: DropEntity = { group: new THREE.Group(), kind: 'item', baseId, count, amount: 0, x, y, z, t: 0, pulling: false, vx: (Math.random() - 0.5) * 2.2, vy: 3.2 + Math.random(), vz: (Math.random() - 0.5) * 2.2, size: 0.34 };
    this.buildDropVisual(drop);
    if (directToPlayer) { drop.vx *= 0.3; drop.vz *= 0.3; drop.vy = 2.6; }
    this.addDropEntity(drop);
  }
  /** Gold pile visual (the coin amount was already awarded by killMob; this is the arc-and-land shower). */
  private spawnGoldPile(x: number, y: number, z: number, amount: number): void {
    const n = amount > 400 ? 3 : amount > 80 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const drop: DropEntity = { group: new THREE.Group(), kind: 'gold', baseId: '', count: 1, amount: Math.max(1, Math.round(amount / n)), x, y, z, t: -i * 0.05, pulling: false, vx: (Math.random() - 0.5) * 4.2, vy: 4.2 + Math.random() * 2.4, vz: (Math.random() - 0.5) * 4.2, size: 0.22 };
      this.buildDropVisual(drop);
      this.addDropEntity(drop);
    }
  }
  /** Health orb: a glowing red orb the hero walks over to heal a small share of health. */
  private spawnHealthOrb(x: number, y: number, z: number): void {
    const drop: DropEntity = { group: new THREE.Group(), kind: 'orb', baseId: '', count: 1, amount: 0.08, x, y, z, t: 0, pulling: false, vx: (Math.random() - 0.5) * 3.0, vy: 3.6 + Math.random() * 1.4, vz: (Math.random() - 0.5) * 3.0, size: 0.3 };
    this.buildDropVisual(drop);
    this.addDropEntity(drop);
  }
  private dungeonDrops: DropEntity[] = [];
  private hostileDrops(): DropEntity[] { return this.dungeonDrops; }
  private buildDropVisual(drop: DropEntity): void {
    if (drop.kind === 'gold') {
      const gm = stdMat('drop_gold', { color: 0xffcf4a, emissive: 0xffb020, emissiveIntensity: 1.2, metalness: 1.0, roughness: 0.22, envMapIntensity: 2.0 });
      for (let i = 0; i < 3; i++) {
        const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.06, 12), gm);
        coin.rotation.set(0.2 + i * 0.1, i * 0.8, 0.15 * (i - 1)); coin.position.set((i - 1) * 0.16, 0.42 + i * 0.05, (i % 2) * 0.12); drop.group.add(coin);
      }
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: getTextures().glow, color: 0xffc84a, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
      halo.scale.set(1.5, 1.5, 1); halo.position.y = 0.5; drop.group.add(halo);
      return;
    }
    if (drop.kind === 'orb') {
      const om = new THREE.MeshStandardMaterial({ color: 0xff3a3a, emissive: 0xff1a1a, emissiveIntensity: 2.4, roughness: 0.1, metalness: 0.2 });
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12), om); orb.position.y = 0.6; drop.group.add(orb);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: getTextures().glow, color: 0xff4a3a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
      halo.scale.set(2.6, 2.6, 1); halo.position.y = 0.62; drop.group.add(halo);
      return;
    }
    const base = this.content.items.get(drop.baseId)!;
    const rarity = base.rarity;
    const col = new THREE.Color(RARITY_COLORS[rarity] ?? '#c9d2dc').getHex();
    const kind = base.kind;
    const geo = kind === 'weapon' ? new THREE.BoxGeometry(0.12, 0.9, 0.12) : kind === 'armor' ? new THREE.OctahedronGeometry(0.34, 0) : kind === 'stone_eq' || kind === 'stone_acc' ? new THREE.IcosahedronGeometry(0.24, 0) : kind === 'scroll' ? new THREE.BoxGeometry(0.3, 0.4, 0.08) : new THREE.OctahedronGeometry(0.26, 0);
    const mat = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: rarity === 'common' ? 0.4 : 1.4, metalness: 0.6, roughness: 0.25 });
    const mesh = new THREE.Mesh(geo, mat); mesh.position.y = 0.6; drop.group.add(mesh);
    // Rare and better drops get a tall pillar of light so they read from across the field.
    const rarePlus = rarity === 'rare' || rarity === 'epic' || rarity === 'legendary' || rarity === 'celestial';
    const beamH = rarity === 'celestial' || rarity === 'legendary' ? 7.5 : rarePlus ? 5.2 : 3.2;
    const beamGeo = new THREE.CylinderGeometry(0.05, rarePlus ? 0.55 : 0.42, beamH, 8, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: rarity === 'common' ? 0.16 : rarePlus ? 0.6 : 0.4, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const beam = new THREE.Mesh(beamGeo, beamMat); beam.position.y = beamH * 0.5; drop.group.add(beam);
    if (rarePlus) { const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, beamH * 1.3, 6, 1, true), beamMat); inner.position.y = beamH * 0.65; drop.group.add(inner); }
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: getTextures().glow, color: col, transparent: true, opacity: rarePlus ? 0.85 : 0.6, blending: THREE.AdditiveBlending, depthWrite: false }));
    s.scale.set(rarePlus ? 3.2 : 2.2, rarePlus ? 3.2 : 2.2, 1); s.position.y = 0.7; drop.group.add(s); (drop as any).sprite = s;
  }
  private collectDrop(drop: DropEntity): void {
    if (drop.kind !== 'item') return;
    if ((drop as any).collected) return;
    (drop as any).collected = true;
    const base = this.content.items.get(drop.baseId);
    if (!base) { drop.group.removeFromParent(); return; }
    // Party run: each drop goes to one real party member in turn (server-validated loot claim on their side).
    if (this.party && this.networkConnected) {
      const real = this.party.members.filter((m) => !m.ai);
      if (real.length > 1) {
        const recip = real[this.partyDrops++ % real.length];
        if (recip.token !== this.localToken) {
          this.onNetworkSend?.({ t: 'party:loot', baseId: drop.baseId, count: drop.count, to: recip.token });
          drop.group.removeFromParent();
          this.ui?.toast(`${base.name} goes to ${recip.name} (party loot).`, 'info');
          return;
        }
      }
    }
    const res = addItem(this.save, drop.baseId, drop.count, this.content.items);
    if (res.bankLeft > 0) { this.ui?.toast('Bag and bank are full! Loot could not be collected.', 'bad'); }
    const name = `${base.name}${drop.count > 1 ? ' ×' + drop.count : ''}`;
    if (!res.bankLeft) {
      this.ui?.lootToast(name, base.rarity);
      this.audio.play(base.kind === 'consumable' ? 'pickup' : 'coin');
      this.fireIntent({ type: 'loot', baseId: drop.baseId, count: drop.count });
    }
    drop.group.removeFromParent();
    this.saveSoon();
  }

  // ============================================================ QUESTS
  /** Guest daily/guild/bounty state lives in the local save; the server supplies today's offers. */
  private guestQuestExt(): any {
    const s = this.save as any;
    if (!s.questExt || typeof s.questExt !== 'object') s.questExt = { main: {}, walletCents: 0 };
    if (!s.questExt.main || typeof s.questExt.main !== 'object') s.questExt.main = {};
    if (typeof s.questExt.walletCents !== 'number') s.questExt.walletCents = 0;
    return s.questExt;
  }
  syncGuestDaily(data: any): { day: string; daily: any[]; guild: any[]; bounty: any[] } {
    const ext = this.guestQuestExt();
    const store = mergeGuestDaily(ext.guestDaily, String(data?.day || utcDayKey()), data);
    ext.guestDaily = store;
    this.saveSoon();
    return { day: store.day, daily: store.daily, guild: store.guild, bounty: store.bounty };
  }
  guestDailyView(): { day: string; daily: any[]; guild: any[]; bounty: any[] } | null {
    const ext = (this.save as any).questExt; const store = ext?.guestDaily as GuestDailyStore | undefined;
    return store && store.day === utcDayKey() ? { day: store.day, daily: store.daily, guild: store.guild, bounty: store.bounty } : null;
  }
  claimGuestDaily(kind: GuestDailyKind, index: number): { ok: boolean; message: string } {
    const ext = this.guestQuestExt();
    const r = takeGuestDaily(ext.guestDaily as GuestDailyStore | undefined, kind, Math.floor(Number(index)));
    if (!r.ok || !r.item) return { ok: false, message: r.message };
    const item = r.item;
    this.setCoins(this.getCoins() + BigInt(Math.max(0, Math.floor(item.coins))));
    if (item.xp > 0) this.gainXp(item.xp);
    let extra = '';
    if (r.lastBounty) {
      if (Math.random() < 0.05) { ext.walletCents = (Number(ext.walletCents) || 0) + 25; extra = ' The boss drops a $0.25 premium shop coupon! It was added to your premium wallet.'; }
      else extra = ' The boss drops no coupon this time.';
    }
    this.audio.play('success'); this.saveSoon(); this.ui?.panelDirty();
    return { ok: true, message: `Claimed: ${item.title}. +${item.xp} XP and ${formatCoins(BigInt(Math.max(0, Math.floor(item.coins))))} Omega Coins.${extra}` };
  }
  refreshQuests(announce = true): void {
    this.syncLevel();
    const active = this.save.quests.active;
    for (const q of this.content.quests) {
      if (this.save.quests.completed.includes(q.id) || q.id in active) continue;
      if (q.minLevel > this.level) continue;
      if (q.id === 'q_upgrade_1' && this.level < 3) continue;
      active[q.id] = 0;
      if (announce) this.ui?.log(`New quest: ${q.title}`, 'quest');
    }
  }
  questEvent(kind: QuestDef['kind'], target: string, amount: number): void {
    if (this.onlineAssets && this.onAssetIntent) { this.fireIntent({ type: 'questEvent', event: kind, target, amount: Math.max(1, Math.min(10, Math.round(amount))) }); return; }
    const active = this.save.quests.active;
    let changed = false;
    for (const q of this.content.quests) {
      if (!(q.id in active)) continue;
      if (q.kind !== kind) continue;
      if (q.target !== 'any' && q.target !== target) continue;
      const cur = active[q.id] ?? 0;
      if (cur >= q.count) continue;
      active[q.id] = Math.min(q.count, cur + amount);
      changed = true;
      if (active[q.id] >= q.count) this.completeQuest(q);
    }
    const ext = (this.save as any).questExt;
    if (ext?.guestDaily && progressGuestDaily(ext.guestDaily as GuestDailyStore, kind, target, amount)) {
      changed = true; this.saveSoon();
    }
    if (changed) this.ui?.hudDirty();
  }
  private completeQuest(q: QuestDef): void {
    delete this.save.quests.active[q.id];
    if (!this.save.quests.completed.includes(q.id)) this.save.quests.completed.push(q.id);
    this.awardCoins(q.coins, 'quest');
    if (q.xp > 0) this.gainXp(q.xp);
    let itemMsg = '';
    for (const iid of [q.item, q.item2]) {
      if (!iid) continue;
      const base = this.content.items.get(iid); if (!base) continue;
      const res = addItem(this.save, iid, 1, this.content.items);
      itemMsg += ` + ${base.name}`;
      if (res.bankLeft <= 0) this.fireIntent({ type: 'loot', baseId: iid, count: 1 });
      if (res.bankLeft > 0) this.ui?.toast(`Bag and bank full: ${base.name} could not be added.`, 'bad');
    }
    this.ui?.toast(`Quest complete: ${q.title}. +${formatCoins(BigInt(q.coins))} Omega Coins${itemMsg}`, 'good');
    this.ui?.log(`Quest complete: ${q.title}`, 'quest');
    if (q.xp > 0) this.audio.play('success');
    this.saveSoon();
  }
  getActiveQuests(): { def: QuestDef; progress: number }[] {
    const out: { def: QuestDef; progress: number }[] = [];
    for (const [id, prog] of Object.entries(this.save.quests.active)) {
      const def = this.content.questsById.get(id); if (def) out.push({ def, progress: prog });
    }
    out.sort((a, b) => a.def.minLevel - b.def.minLevel);
    return out.slice(0, 3);
  }
  private checkVisits(): void {
    for (const l of this.content.landmarks) {
      if (l.continent !== this.continentId) continue;
      const dx = l.x - this.pos.x, dz = l.z - this.pos.z;
      if (dx * dx + dz * dz < 45 * 45) this.questEvent('visit', l.id, 1);
    }
    // Town discovery + quest visits (landmarks are separate).
    for (const t of this.content.towns) {
      if (t.continent !== this.continentId) continue;
      const dx = t.x - this.pos.x, dz = t.z - this.pos.z;
      if (dx * dx + dz * dz < 46 * 46) {
        if (!this.save.visitedTowns.includes(t.id)) {
          this.save.visitedTowns.push(t.id);
          this.ui?.toast(`Discovered ${t.name}.`, 'good');
          this.saveSoon(); this.ui?.hudDirty();
        }
      }
    }
  }

  // ============================================================ DUNGEONS
  enterDungeon(def: DungeonDef): void {
    if (this.dungeon) return;
    this.cancelLock();
    if (this.arena) this.exitArena(true);
    this.mountOn = false;
    const rt = createDungeon(def, this.renderer.quality);
    this.dungeon = { rt, boss: null, cleared: false, exitUsed: false, firstClear: !this.save.clearedDungeons.includes(def.id) };
    this.clearOpenMobs();
    for (const d of this.openDrops) d.group.removeFromParent(); this.openDrops.length = 0;
    this.dungeonDrops.length = 0;
    this.hostiles = [];
    this.addPlayerRootsToScene();
    this.pos.set(rt.playerStart.x, 0, rt.playerStart.z); this.yaw = rt.playerStart.yaw; this.camYaw = this.yaw;
    this.rig.root.position.copy(this.pos); this.rig.root.rotation.y = this.yaw;
    // Spawn packs.
    const pool = def.enemyIds.map((id) => this.content.monstersById.get(id)).filter((m): m is MonsterDef => !!m);
    let pi = 0;
    for (const sp of rt.spawnPoints) {
      const md = pool[pi % pool.length]; pi++;
      if (!md) continue;
      const mob = this.createMonsterMob(md, def.level, 1.45, 1.05);
      mob.x = sp.x; mob.y = 0; mob.z = sp.z; mob.homeX = sp.x; mob.homeZ = sp.z; mob.yaw = 0;
      mob.group.position.set(mob.x, 0, mob.z);
      this.hostiles.push(mob); this.mobRoot.add(mob.group);
      if (this.hostiles.length >= 8) break;
    }
    // Boss.
    const b = def.boss;
    const boss = this.createCreatureMob(`boss_${def.id}`, b.name, def.level, b.hp, b.atk, 0, b.scale, b.body, b.parts, b.palette, b.abilities, [], 'dungeonboss', { kind: 'dungeon', def }, undefined, { family: monsterFamilyForBoss(this.continentId, b.palette), role: 'guardian', continent: this.continentId });
    boss.x = rt.bossPos.x; boss.y = 0; boss.z = rt.bossPos.z; boss.homeX = boss.x; boss.homeZ = boss.z; boss.yaw = 0;
    boss.group.position.set(boss.x, 0, boss.z);
    boss.radius = 2.2 * b.scale;
    this.hostiles.push(boss); this.mobRoot.add(boss.group);
    this.dungeon.boss = boss;
    this.effects.reset();
    this.partyDrops = 0; this.spawnPartyAllies();
    this.audio.play('portal');
    this.ui?.banner(def.name, `${def.theme} · Level ${def.level} · Boss: ${b.name}`);
    this.ui?.toast(`Entered ${def.name}. Defeat the boss to claim set gear.`, 'info');
    this.camera.position.set(this.pos.x, 6, this.pos.z + 10);
    this.persist();
  }
  exitDungeon(silent = false): void {
    if (!this.dungeon) return;
    this.cancelLock();
    if (this.party) { this.onNetworkSend?.({ t: 'party:done' }); this.clearParty(); }
    const d = this.dungeon;
    d.rt.dispose();
    for (const m of this.hostiles) m.group.removeFromParent();
    this.hostiles = [];
    for (const dr of this.dungeonDrops) { dr.group.removeFromParent(); }
    this.dungeonDrops.length = 0;
    this.dungeon = null;
    this.effects.reset();
    this.addPlayerRootsToScene();
    // Return to the entrance in the open world, on the drawn floor surface at that point.
    this.pos.set(d.rt.def.pos.x, 0, d.rt.def.pos.z + 9); this.camYaw = this.yaw;
    this.snapHeroToFloor();
    this.rig.root.position.copy(this.pos);
    this.spawnInitialMonsters();
    this.camera.position.set(this.pos.x - Math.sin(this.camYaw) * this.camDist, this.pos.y + 5, this.pos.z - Math.cos(this.camYaw) * this.camDist);
    if (!silent) this.ui?.toast('You leave the dungeon.', 'info');
    this.persist();
  }

  // ============================================================ ARENA (AI duel; PvP hooks use the same scene)
  private buildArenaScene(): { scene: THREE.Scene; root: THREE.Group; dispose: () => void } {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x1b2440); scene.fog = new THREE.FogExp2(0x1b2440, 0.012);
    const root = new THREE.Group(); scene.add(root);
    const hemi = new THREE.HemisphereLight(0xa8c8ff, 0x2a2632, 1.0); scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff0d8, 2.8); sun.position.set(20, 34, 14); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.camera.left = -30; sun.shadow.camera.right = 30; sun.shadow.camera.top = 30; sun.shadow.camera.bottom = -30; scene.add(sun);
    const geos: THREE.BufferGeometry[] = []; const mats: THREE.Material[] = [];
    const floorG = new THREE.CylinderGeometry(24, 25, 1.2, 48); geos.push(floorG);
    const floorM = new THREE.MeshStandardMaterial({ color: 0x6a6e7a, roughness: 0.72, metalness: 0.18, envMapIntensity: 0.8 }); mats.push(floorM);
    const floor = new THREE.Mesh(floorG, floorM); floor.position.y = -0.6; floor.receiveShadow = true; root.add(floor);
    const ringG = new THREE.TorusGeometry(23.5, 0.7, 10, 64); ringG.rotateX(Math.PI / 2); geos.push(ringG);
    const ringM = new THREE.MeshStandardMaterial({ color: 0xffc23a, roughness: 0.22, metalness: 0.95, emissive: 0x4a2c00, emissiveIntensity: 0.5 }); mats.push(ringM);
    const ring = new THREE.Mesh(ringG, ringM); ring.position.y = 0.5; root.add(ring);
    const wallG = new THREE.TorusGeometry(24.6, 1.6, 8, 40, Math.PI * 1.0); geos.push(wallG);
    const wallM = new THREE.MeshStandardMaterial({ color: 0x3a4050, roughness: 0.85, metalness: 0.12 }); mats.push(wallM);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; const p = new THREE.Mesh(floorG, wallM); p.scale.set(0.09, 3.2, 0.09); p.position.set(Math.cos(a) * 23, 2.2, Math.sin(a) * 23); root.add(p); const s = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xffd27a, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false })); s.position.set(Math.cos(a) * 22.6, 6.2, Math.sin(a) * 22.6); s.scale.set(7, 7, 1); root.add(s); }
    const innerG = new THREE.RingGeometry(5, 5.4, 48); innerG.rotateX(-Math.PI / 2); geos.push(innerG);
    const innerM = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.6, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }); mats.push(innerM);
    const inner = new THREE.Mesh(innerG, innerM); inner.position.y = 0.03; root.add(inner);
    const dispose = () => { for (const g of geos) g.dispose(); for (const m of mats) m.dispose(); scene.remove(root, hemi, sun); };
    return { scene, root, dispose };
  }
  enterArena(pvp?: { foeToken: string; foeName: string }): void {
    if (this.arena) return;
    this.cancelLock();
    if (this.dungeon) this.exitDungeon(true);
    this.mountOn = false;
    const built = this.buildArenaScene();
    const lvl = this.level;
    const bracket = lvl >= 150 ? '150+' : lvl >= 60 ? '60–149' : lvl >= 15 ? '15–59' : 'Practice';
    const foeLine = JOB_LINES[Math.floor(Math.random() * JOB_LINES.length)];
    const botTier = lvl >= 150 ? 2 : lvl >= 60 ? 1 : Math.max(0, this.save.tier);
    const botName = ['Sword Saint Ivar', 'Hexweaver Lyra', 'Hawkeye Soren', 'Dawnkeeper Mirella', 'Beastcaller Oryn', 'Shieldbreaker Halvar', 'Stormcaller Yuki'][Math.floor(Math.random() * 7)];
    const botRig = new HeroRig(foeLine.id, botTier, null, { detail: 'low' });
    const botAbilities: MobAbility[] = [
      { name: 'Rune Cleave', kind: 'melee', pct: 1.2, cd: 3.2, range: 4, radius: 0, color: foeLine.colors.glow, vfx: 'slash' },
      { name: 'Golden Whirl', kind: 'ring', pct: 1.5, cd: 8, range: 0, radius: 5.2, color: foeLine.colors.glow, vfx: 'whirl' },
      { name: 'Judgement', kind: 'aoe', pct: 1.9, cd: 13, range: 0, radius: 6, color: foeLine.colors.accent, vfx: 'pillarGold' }
    ];
    const bot: Mob = {
      uid: makeUid('bot'), kind: 'arena', defId: 'arena_bot', name: botName, level: lvl + this.save.rebirths * 2,
      hp: Math.round(this.stats.maxHp * 0.9), maxHp: Math.round(this.stats.maxHp * 0.9), atk: Math.round(this.stats.attack * 0.82), def: this.stats.defense * 0.8,
      xp: 0, radius: 0.8, group: botRig.root, refs: null, rig: botRig, x: 0, y: 0, z: -7, homeX: 0, homeZ: -7, yaw: 0,
      dead: false, aggro: true, state: 'chase', attackCd: 1.2, abilityCd: botAbilities.map((_, i) => 2.5 + i * 2.5), abilities: botAbilities, drops: [],
      attackAnim: -1, castAnim: -1, aiTimer: 0, stagger: 0, wanderT: 0, wanderA: 0, deathT: 0, hitT: 0, damageDealt: 0, phase: 1, enraged: false, sizeScale: 1
    };
    const returnPos = { x: this.pos.x, y: this.pos.y, z: this.pos.z, yaw: this.yaw };
    this.arena = { scene: built.scene, root: built.root, bot, botRig, botName, returnPos, over: false, bracket, timeLeft: 90, pvp: !!pvp, foeToken: pvp?.foeToken, foeHp: bot.hp, foeMaxHp: bot.maxHp };
    (this.arena as any).disposeScene = built.dispose;
    if (pvp) { this.arena.bot.name = pvp.foeName; }
    this.clearOpenMobs();
    for (const d of this.openDrops) d.group.removeFromParent(); this.openDrops.length = 0;
    this.hostiles = [];
    this.addPlayerRootsToScene();
    this.pos.set(0, 0, 7); this.yaw = Math.PI; this.camYaw = Math.PI; this.rig.root.position.copy(this.pos); this.rig.root.rotation.y = this.yaw;
    bot.group.position.set(bot.x, 0, bot.z); this.mobRoot.add(bot.group);
    botRig.root.rotation.y = 0;
    this.hp = this.stats.maxHp; this.mp = this.stats.maxMp; this.shieldAbsorb = 0; this.buffs.length = 0;
    this.effects.reset();
    this.audio.play('portal');
    this.ui?.banner('Arena Duel', `${pvp ? 'PvP' : 'AI'} · Bracket ${bracket} · vs ${this.arena.bot.name}`);
    this.ui?.toast('Duel started! Defeat your opponent.', 'info');
    this.camera.position.set(0, 5, 16);
    this.onNetworkSend?.({ t: 'arena:join', name: this.save.name, lineId: this.save.lineId, tier: this.save.tier, hp: Math.round(this.hp), maxHp: Math.round(this.stats.maxHp) });
  }
  private finishArena(win: boolean): void {
    const a = this.arena; if (!a || a.over) return;
    a.over = true;
    if (win) this.save.arenaWins++; else this.save.arenaLosses++;
    let text = '';
    if (win) {
      const coins = 500 + this.level * 90;
      this.awardCoins(coins, 'arena');
      this.gainXp(Math.round(xpRewardForLevel(this.level) * 2.2));
      const tier = this.level < 35 ? 1 : this.level < 75 ? 2 : this.level < 120 ? 3 : 4;
      if (Math.random() < this.rareChance() + 0.25) { const dropId = Math.random() < 0.5 ? `stone_eq_${tier}` : `stone_acc_${tier}`; addItem(this.save, dropId, 1, this.content.items); this.fireIntent({ type: 'loot', baseId: dropId, count: 1 }); text = `Victory! +${formatCoins(BigInt(coins))} Omega Coins, XP${` and ${this.content.items.get(dropId)?.name ?? 'a stone'}`}.`; }
      else text = `Victory! +${formatCoins(BigInt(coins))} Omega Coins and a burst of XP.`;
      this.audio.play('success');
    } else { text = 'Defeat. No rewards this time.'; this.audio.play('fail'); }
    this.ui?.arenaResult(win ? 'win' : 'lose', text);
    if (!win) this.onNetworkSend?.({ t: 'arena:leave' });
    this.persist();
    setTimeout(() => { if (this.arena === a) this.exitArena(); }, 1400);
  }
  exitArena(silent = false): void {
    const a = this.arena; if (!a) return;
    this.cancelLock();
    const dispose = (a as any).disposeScene as (() => void) | undefined;
    for (const m of [a.bot]) m.group.removeFromParent();
    a.botRig.root.removeFromParent();
    dispose?.();
    this.arena = null;
    this.effects.reset();
    this.addPlayerRootsToScene();
    this.pos.set(a.returnPos.x, 0, a.returnPos.z); this.yaw = a.returnPos.yaw; this.camYaw = this.yaw;
    this.snapHeroToFloor();
    this.rig.root.position.copy(this.pos);
    this.hp = Math.max(1, Math.round(this.stats.maxHp * 0.6)); this.mp = this.stats.maxMp;
    this.spawnInitialMonsters();
    if (!silent) this.ui?.toast('You leave the arena.', 'info');
    this.persist();
  }
  abandonArena(): void { if (this.arena) { if (!this.arena.over) this.save.arenaLosses++; this.exitArena(true); } }

  // ============================================================ MULTIPLAYER HOOKS
  onNetBossState(msg: { bossId: string; hp: number; maxHp: number }): void {
    const mob = this.activeBosses.get(msg.bossId); if (!mob || mob.dead) return;
    if (msg.hp < mob.hp) mob.hp = Math.max(1, msg.hp);
    if (msg.hp <= 0 && mob.hp <= 1 && mob.damageDealt > 0) { mob.hp = 0; this.killMob(mob); }
  }
  onNetPresence(players: { token: string; name: string; lineId: string | null; tier: number; fashion: string | null; x: number; z: number; yaw: number }[]): void {
    const seen = new Set<string>();
    for (const p of players) {
      if (p.token === this.localToken) continue;
      seen.add(p.token);
      let rp = this.remotePlayers.get(p.token);
      if (!rp || rp.lineId !== p.lineId || rp.tier !== p.tier || rp.fashion !== p.fashion) {
        if (rp) rp.rig.root.removeFromParent();
        const f = p.fashion ? findFashion(p.fashion) ?? null : null;
        const rig = new HeroRig(p.lineId, p.tier, f, { detail: 'low' });
        this.remoteRoot.add(rig.root);
        rp = { token: p.token, name: p.name, rig, lineId: p.lineId, tier: p.tier, fashion: p.fashion, x: p.x, y: 0, z: p.z, yaw: p.yaw, tx: p.x, tz: p.z, tyaw: p.yaw };
        this.remotePlayers.set(p.token, rp);
      }
      rp.tx = p.x; rp.tz = p.z; rp.tyaw = p.yaw;
    }
    for (const [token, rp] of this.remotePlayers) if (!seen.has(token)) { rp.rig.root.removeFromParent(); this.remotePlayers.delete(token); }
  }
  onNetArenaState(msg: { players: { token: string; hp: number; maxHp: number; x?: number; z?: number; yaw?: number }[]; winner?: string | null }): void {
    const a = this.arena; if (!a || !a.pvp) return;
    for (const p of msg.players) {
      if (p.token === this.localToken) { this.hp = clamp(p.hp, 0, this.stats.maxHp); if (this.hp <= 0 && !a.over) this.finishArena(false); }
      else { a.bot.hp = p.hp; a.bot.maxHp = p.maxHp; if (p.x !== undefined) { const ab = a.bot as any; ab.tx = p.x; ab.tz = p.z ?? a.bot.z; ab.tyaw = p.yaw ?? 0; } if (p.hp <= 0 && !a.over) this.finishArena(true); }
    }
    void msg.winner;
  }
  // ============================================================ DUELS (open world only; server owns HP and decides the end)
  private findRemote(token: string): RemotePlayer | undefined { return this.remotePlayers.get(token); }
  get inCitadel(): boolean {
    if (this.dungeon || this.arena) return false;
    for (const t of this.world.townInfos) { if (!t.capital) continue; const dx = this.pos.x - t.x, dz = this.pos.z - t.z; if (dx * dx + dz * dz < 54 * 54) return true; }
    return false;
  }
  requestDuel(token: string, name: string): void {
    if (this.duel) { this.ui?.toast('You are already in a duel.', 'warn'); return; }
    this.onNetworkSend?.({ t: 'duel:request', to: token, name: this.save.name });
    this.ui?.toast(`Duel challenge sent to ${name}.`, 'info');
  }
  acceptDuel(from: string): void { this.onNetworkSend?.({ t: 'duel:accept', to: from }); this.pendingDuel = null; }
  declineDuel(from: string): void { this.onNetworkSend?.({ t: 'duel:decline', to: from }); this.pendingDuel = null; }
  surrenderDuel(): void { if (this.duel) this.onNetworkSend?.({ t: 'duel:surrender' }); }
  onDuelRequest(msg: { from: string; fromName: string; maxHp: number }): void {
    this.pendingDuel = { from: msg.from, fromName: msg.fromName, maxHp: msg.maxHp };
    this.ui?.toast(`${msg.fromName} challenges you to a duel!`, 'info');
    this.ui?.showDuelPrompt(msg.from, msg.fromName);
  }
  onDuelStart(msg: { foeToken: string; foeName: string; myHp: number; foeHp: number; foeMaxHp: number }): void {
    this.pendingDuel = null;
    this.duel = { foeToken: msg.foeToken, foeName: msg.foeName, myHp: msg.myHp, foeHp: msg.foeHp, foeMaxHp: Math.max(1, msg.foeMaxHp) };
    this.ui?.banner('Duel Started', `You vs ${msg.foeName}. Attack to fight. Surrender ends the duel.`);
    this.ui?.duelHudUpdate();
  }
  onDuelHit(msg: { from: string; target: string; hp: number; dmg: number }): void {
    if (!this.duel) return;
    if (msg.target === this.localToken) {
      this.duel.myHp = Math.max(0, msg.hp);
      this.hp = Math.max(1, Math.min(this.stats.maxHp, msg.hp > 0 ? msg.hp : 1));
      this.ui?.flash(0xff4a3a, 0.3);
      this.ui?.toast(`${this.duel.foeName} hits you for ${msg.dmg}.`, 'warn');
    } else this.duel.foeHp = Math.max(0, msg.hp);
    this.ui?.duelHudUpdate();
  }
  onDuelEnd(msg: { winner: string; reason: string }): void {
    const d = this.duel; this.duel = null;
    if (d) {
      const won = msg.winner === this.localToken;
      this.ui?.banner(won ? 'Duel Won' : 'Duel Lost', `${won ? `You defeated ${d.foeName}` : `${d.foeName} won`} (${msg.reason}).`);
      this.ui?.toast(won ? `You won the duel against ${d.foeName}!` : `Duel ended: ${msg.reason}.`, won ? 'good' : 'warn');
      this.hp = Math.max(1, Math.min(this.stats.maxHp, this.hp));
    }
    this.ui?.duelHudUpdate();
  }
  private duelStrike(pct: number, range: number): void {
    const d = this.duel; if (!d) return;
    const rp = this.remotePlayers.get(d.foeToken);
    if (rp) {
      const dx = rp.x - this.pos.x, dz = rp.z - this.pos.z; const dist = Math.hypot(dx, dz);
      if (dist > Math.max(8, range + 4)) { this.ui?.toast('Move closer to your duel opponent.', 'info'); return; }
      this.yaw = Math.atan2(dx, dz);
    }
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    this.effects.slash(this.pos.x + fx * 1.4, this.pos.y, this.pos.z + fz * 1.4, this.yaw, 0xffd27a, 3.4, 3.0, 0.28);
    const crit = Math.random() < Math.min(0.6, this.stats.crit / 100);
    const dmg = Math.max(1, Math.round(this.stats.attack * pct * (0.9 + Math.random() * 0.2) * (crit ? 1.7 : 1)));
    d.foeHp = Math.max(0, d.foeHp - dmg);
    this.onNetworkSend?.({ t: 'duel:hit', target: d.foeToken, dmg, crit });
    this.effects.burst(rp ? rp.x : this.pos.x + fx * 2, (rp ? rp.y : this.pos.y) + 1.3, rp ? rp.z : this.pos.z + fz * 2, 0xffd27a, 8, 4.5, 0.3, 1.5, 0.4);
    this.audio.play('hit'); this.lastCombatT = this.time;
    this.ui?.duelHudUpdate();
  }
  /** Finds an online player under a screen position (for right-click / long-press context menu). */
  remoteAtScreen(sx: number, sy: number): { token: string; name: string; x: number; z: number } | null {
    if (this.dungeon || this.arena) return null;
    const v = new THREE.Vector3(); let best: { token: string; name: string; x: number; z: number } | null = null; let bd = 64;
    const w = window.innerWidth, h = window.innerHeight;
    for (const [, rp] of this.remotePlayers) {
      const dx = rp.x - this.pos.x, dz = rp.z - this.pos.z; if (dx * dx + dz * dz > 16 * 16) continue;
      v.set(rp.x, rp.y + 1.2, rp.z).project(this.camera);
      if (v.z > 1) continue;
      const px = (v.x * 0.5 + 0.5) * w, py = (-v.y * 0.5 + 0.5) * h;
      const d2 = (px - sx) ** 2 + (py - sy) ** 2;
      if (d2 < bd) { bd = d2; best = { token: rp.token, name: rp.name, x: rp.x, z: rp.z }; }
    }
    return best;
  }
  /** GM: spawn a monster next to the hero (server broadcast). */
  gmSpawn(monsterId: string): void {
    const def = this.content.monstersById.get(monsterId);
    if (!def || this.dungeon || this.arena) return;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const x = this.pos.x + fx * 9, z = this.pos.z + fz * 9;
    if (x < -5950 || x > 5950 || z < -7450 || z > 7450) return;
    if (inTownSpawnExclusion(x, z, TOWN_FLATS)) { this.ui?.toast('No monsters may be spawned inside a town clear area.', 'warn'); return; }
    const mob = this.createMonsterMob(def);
    mob.x = x; mob.y = this.world.surfaceY(x, z); mob.z = z; mob.homeX = x; mob.homeZ = z; mob.yaw = this.yaw + Math.PI;
    mob.group.position.set(mob.x, mob.y, mob.z); mob.group.rotation.y = mob.yaw;
    this.openMobs.push(mob); this.mobRoot.add(mob.group);
    if (mob.refs) mob.radius = Math.max(0.9, 1.1 * (mob.refs.height / 2.4) * mob.sizeScale);
    this.ui?.toast(`A GM spawned ${def.name} near you.`, 'info');
  }
  localToken = 'local';
  setLocalToken(t: string): void { this.localToken = t; }

  // ============================================================ DUNGEON PARTY (3 players, AI mercenaries fill missing classes)
  private clearParty(): void { this.party = null; this.clearPartyAllies(); this.ui?.partyHudUpdate(); this.ui?.panelDirty(); }
  private clearPartyAllies(): void { for (const a of this.aiAllies) a.rig.root.removeFromParent(); this.aiAllies.length = 0; }
  private spawnPartyAllies(): void {
    this.clearPartyAllies();
    if (!this.party || !this.dungeon) return;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    let i = 0;
    for (const m of this.party.members) {
      if (!m.ai) continue;
      const job = jobFor(m.lineId, m.tier);
      const rig = new HeroRig(m.lineId, m.tier, null, { detail: 'low' });
      const off = i === 0 ? 0 : (i === 1 ? -1 : 1);
      const ax = this.pos.x + fx * 3.2 - fz * off * 2.2, az = this.pos.z + fz * 3.2 + fx * off * 2.2;
      rig.root.position.set(ax, 0, az);
      this.mobRoot.add(rig.root);
      this.aiAllies.push({ token: m.token, name: m.name, role: m.role, rig, maxHp: m.maxHp, level: m.level, x: ax, z: az, yaw: this.yaw, cd: 0.6 + i * 0.3, tauntCd: 3, healCd: 2, attackAnim: -1, phase: i * 2.1 });
      void job;
      i++;
    }
    if (this.aiAllies.length) this.ui?.toast(`${this.aiAllies.length} AI mercenar${this.aiAllies.length > 1 ? 'ies have' : 'y has'} joined your party for this run.`, 'info');
  }
  private updatePartyAllies(dt: number, time: number): void {
    if (!this.dungeon || this.aiAllies.length === 0) return;
    const allies = this.aiAllies; const hostiles = this.hostiles.filter((m) => !m.dead);
    for (let i = 0; i < allies.length; i++) {
      const a = allies[i];
      // Pick the nearest live hostile to this ally, or the dungeon boss when close.
      let tgt: Mob | null = null; let bd = 42 * 42;
      for (const m of hostiles) { const dx = m.x - a.x, dz = m.z - a.z; const d2 = dx * dx + dz * dz; if (d2 < bd) { bd = d2; tgt = m; } }
      // Desired spot: melee roles close to the target (or ahead of the player); the healer stays behind the player.
      let dx = 0, dz = 0;
      if (tgt) { const tx = tgt.x, tz = tgt.z; const d = Math.hypot(tx - a.x, tz - a.z); if (d > 3.4) { dx = tx - a.x; dz = tz - a.z; } }
      else {
        const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
        const ox = a.role === 'healer' ? -3.4 : a.role === 'tank' ? 3.0 : 1.2;
        const oz = a.role === 'healer' ? 0 : (i % 2 ? -2.4 : 2.4);
        const gx = this.pos.x + fx * ox - fz * oz, gz = this.pos.z + fz * ox + fx * oz;
        const d = Math.hypot(gx - a.x, gz - a.z); if (d > 1.6) { dx = gx - a.x; dz = gz - a.z; }
      }
      let moving = false;
      if (dx !== 0 || dz !== 0) {
        const l = Math.hypot(dx, dz); const sp = a.role === 'tank' ? 6.4 : 7.2;
        if (l > 0.05) { a.x += (dx / l) * Math.min(l, sp * dt); a.z += (dz / l) * Math.min(l, sp * dt); a.yaw = Math.atan2(dx, dz); moving = true; }
      } else if (tgt) a.yaw = Math.atan2(tgt.x - a.x, tgt.z - a.z);
      // Keep allies on the arena floor bounds of the dungeon.
      a.x = Math.max(-32, Math.min(32, a.x)); a.z = Math.max(-58, Math.min(58, a.z));
      a.rig.root.position.set(a.x, 0, a.z);
      let dy = a.yaw - a.rig.root.rotation.y; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
      a.rig.root.rotation.y += dy * Math.min(1, dt * 10);
      // Combat: scaled to the dungeon level (a.level = dungeon level).
      a.cd -= dt; a.tauntCd -= dt; a.healCd -= dt; if (a.attackAnim >= 0) { a.attackAnim += this.animDt / ATTACK_DUR; if (a.attackAnim >= 1) a.attackAnim = -1; }
      const d2t = tgt ? Math.hypot(tgt.x - a.x, tgt.z - a.z) : 999;
      if (tgt && d2t <= 5.0 && a.cd <= 0) {
        a.cd = a.role === 'dps' ? 1.0 : a.role === 'tank' ? 1.25 : 1.9; a.attackAnim = 0;
        const base = (7 + a.level * 1.75) * (a.role === 'dps' ? 1.3 : a.role === 'tank' ? 0.85 : 0.55);
        const dmg = Math.max(1, Math.round(base * (0.9 + Math.random() * 0.2)));
        const col = a.role === 'tank' ? '#8fd8ff' : a.role === 'healer' ? '#ffe6a0' : '#9cff8a';
        this.damageMob(tgt, dmg, false, col, 'pet');
      }
      // Tank taunt: pulls every nearby hostile into the fight and makes them aggro.
      if (a.role === 'tank' && a.tauntCd <= 0) {
        a.tauntCd = 5;
        this.effects.ring(a.x, 0.8, a.z, 0x8fd8ff, 6.5, 0.7);
        for (const m of hostiles) { const dm = Math.hypot(m.x - a.x, m.z - a.z); if (dm < 13) m.aggro = true; }
        if (hostiles.some((m) => Math.hypot(m.x - a.x, m.z - a.z) < 13)) this.effects.damageNumber(a.x, 3.0, a.z, 'Taunt!', '#8fd8ff', false);
      }
      // Healer: mends the player (and keeps them in the fight).
      if (a.role === 'healer' && a.healCd <= 0) {
        a.healCd = 2.8;
        if (this.hp < this.stats.maxHp * 0.86) {
          const heal = Math.round(this.stats.maxHp * 0.09);
          this.hp = Math.min(this.stats.maxHp, this.hp + heal);
          this.effects.playSkill('ring', 'heal', a.x, 0.9, a.z, a.yaw, 6, 4, 0x9cffb0, 0xffffff);
          this.effects.damageNumber(this.pos.x, this.pos.y + 2.7, this.pos.z, `+${heal}`, '#8affa8', false);
        }
      }
      a.rig.update(this.animDt, this.animTime, { state: moving ? 'run' : (a.attackAnim >= 0 ? 'attack' : 'idle'), move: moving ? 1 : 0, attack: a.attackAnim >= 0 ? a.attackAnim : -1, cast: -1, variant: swingVariant((a.phase * 10) | 0) });
    }
  }
  private partyShareXp(amount: number): void {
    if (!this.party || !amount || !this.networkConnected || this.partyXpShare) return;
    this.onNetworkSend?.({ t: 'party:xp', amount: Math.max(0, Math.round(amount)) });
  }
  inviteToParty(token: string, name: string): void {
    if (!this.networkConnected) { this.ui?.toast('Parties need the game server (online).', 'warn'); return; }
    this.onNetworkSend?.({ t: 'party:invite', to: token });
    this.ui?.toast(`Party invite sent to ${name}.`, 'info');
  }
  onPartyUpdate(msg: { members: { token: string; name: string; leader: boolean }[]; leader: string; formed: boolean }): void {
    this.partyGroup = msg.members.length > 1 ? { leader: msg.leader, members: msg.members } : null;
    this.ui?.panelDirty(); this.ui?.partyHudUpdate();
  }
  onPartyQueued(msg: { dungeonId: string; dungeonName: string; level: number; fillAt: number; members: { token: string; name: string; role: string }[]; groupSize: number }): void {
    this.partyQueue = { dungeonId: msg.dungeonId, dungeonName: msg.dungeonName, level: msg.level, fillAt: msg.fillAt, members: msg.members, groupSize: msg.groupSize };
    this.ui?.toast(`Party Finder: queued for ${msg.dungeonName}.`, 'info');
    this.ui?.partyHudUpdate(); this.ui?.panelDirty();
  }
  onPartyCancelled(): void { this.partyQueue = null; this.ui?.toast('Party Finder search cancelled.', 'info'); this.ui?.partyHudUpdate(); this.ui?.panelDirty(); }
  onPartyFound(msg: { id: string; dungeonId: string; dungeonName: string; level: number; leader: string; members: PartyMember[]; aiCount: number }): void {
    this.partyQueue = null; this.partyGroup = null;
    this.party = { id: msg.id, dungeonId: msg.dungeonId, dungeonName: msg.dungeonName, level: msg.level, leader: msg.leader, members: msg.members, aiCount: msg.aiCount };
    const def = this.content.dungeonsById.get(msg.dungeonId);
    if (def && !this.dungeon) this.enterDungeon(def); else this.spawnPartyAllies();
    this.ui?.banner('Party Ready', `${msg.dungeonName} · ${msg.members.length} members${msg.aiCount ? ` (${msg.aiCount} AI mercenar${msg.aiCount > 1 ? 'ies' : 'y'})` : ''}`);
    this.ui?.partyHudUpdate(); this.ui?.panelDirty();
  }
  onPartyEnd(msg: { reason: string }): void {
    if (!this.party) return;
    const why = msg.reason === 'boss' ? 'The boss is down. Dungeon run complete!' : 'Everyone has left the dungeon. The run is over.';
    this.ui?.toast(why, 'good');
    this.clearParty();
  }
  onPartyBoss(msg: { hp: number; maxHp: number; from: string }): void {
    if (!this.party || !this.dungeon) return;
    const boss = this.dungeon.boss; if (!boss || boss.dead) return;
    if (msg.hp < boss.hp) boss.hp = Math.max(0, msg.hp);
    boss.maxHp = Math.max(1, msg.maxHp);
    if (boss.hp <= 0 && !boss.dead) { boss.hp = 1; this.killMob(boss); }
  }
  onPartyXp(msg: { amount: number; from: string }): void {
    if (!this.party || !this.party.members.some((m) => m.token === msg.from)) return;
    const amt = Math.max(0, Math.min(1_000_000, Math.round(Number(msg.amount) || 0)));
    if (amt > 0) this.partyXpShare = true;
    try { this.gainXp(amt); } finally { this.partyXpShare = false; }
  }
  onPartyLoot(msg: { baseId: string; count: number; from: string }): void {
    if (!this.party || !this.party.members.some((m) => m.token === msg.from)) return;
    const base = this.content.items.get(msg.baseId); if (!base) return;
    const res = addItem(this.save, msg.baseId, Math.max(1, Math.min(99, msg.count)), this.content.items);
    if (res.bankLeft > 0) { this.ui?.toast('Bag and bank are full! Party loot could not be collected.', 'bad'); return; }
    this.ui?.lootToast(`${base.name}${msg.count > 1 ? ' ×' + msg.count : ''} (party)`, base.rarity);
    this.fireIntent({ type: 'loot', baseId: msg.baseId, count: Math.max(1, Math.min(99, msg.count)) });
    this.saveSoon();
  }
  // ============================================================ INPUT ACTIONS
  toggleMountFromUi(): void { this.toggleMount(); }
  basicAttack(): boolean {
    if (this.paused) return false;
    if (this.attackAnim >= 0) {
      // Input buffer: a press during a swing is remembered and starts the next swing at the chain point (late active /
      // recovery) once the attack cooldown allows. The press never shortens the cooldown.
      this.attackBuffer = ATTACK_BUFFER;
      return true;
    }
    if (this.atkCd > 0) return false;
    return this.startBasicSwing(BASIC_ATTACKS[this.jobId] ?? BASIC_ATTACKS.adventurer);
  }
  private startBasicSwing(basic: BasicAttack): boolean {
    const haste = 1 + this.buffs.reduce((a, b) => a + (b.stat === 'haste' ? b.pct : 0), 0) + this.stats.haste / 200;
    this.atkCd = 0.72 / Math.min(2.5, haste);
    this.moveTarget = null;
    if (this.mountOn) this.toggleMount();
    const melee = basic.style === 'melee';
    this.attackMelee = melee;
    this.attackVariant = swingVariant(this.comboCount++);
    // Each swing shape has its own clip length and phase table: the clock, contact frame, chain point, dodge cancel
    // and blade trail all read the same timings the rig animates with.
    if (melee) { const clip = swingClip(this.attackVariant); this.attackPhases = clip.phases; this.attackDur = clip.dur; }
    else { this.attackPhases = RANGED_PHASES; this.attackDur = ATTACK_DUR; }
    this.trailColor = basic.color;
    if (this.duel) { this.attackAnim = 0; this.attackKind = 'none'; this.castAnim = -1; this.duelStrike(basic.pct, basic.range); return true; }
    this.castAnim = -1; this.castVfxPending = null;
    this.attackKind = 'basic';
    this.attackAnim = 0;
    // A locked target in reach is the one the hero faces and strikes; otherwise use the nearest hostile as before.
    const lock = this.lockTarget;
    const lockInRange = !!lock && !lock.dead && Math.hypot(lock.x - this.pos.x, lock.z - this.pos.z) <= basic.range + lock.radius + 2;
    const target = lockInRange ? lock : this.nearestHostile(this.pos.x, this.pos.z, basic.range + (melee ? 2.5 : 5));
    if (target) this.yaw = Math.atan2(target.x - this.pos.x, target.z - this.pos.z);
    return true;
  }
  /** Lands a basic attack on its contact frame (phase model): damage, slash VFX, hit-stop and the hit sound. */
  private resolveBasicStrike(): void {
    const basic = BASIC_ATTACKS[this.jobId] ?? BASIC_ATTACKS.adventurer;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    if (this.attackMelee) {
      this.effects.slash(this.pos.x + fx * 1.3, this.pos.y, this.pos.z + fz * 1.3, this.yaw, basic.color, basic.range, 3.0, 0.28);
      const list = this.activeMobList();
      for (const m of list) {
        if (m.dead) continue;
        const dx = m.x - this.pos.x, dz = m.z - this.pos.z; const d = Math.hypot(dx, dz);
        if (d > basic.range + m.radius + 1.0) continue;
        if (d > 0.1 && (dx * fx + dz * fz) / d < 0.15) continue;
        this.hitWithBasic(m, basic.pct);
      }
      this.effects.addShake(0.12);
      // Hit-stop at contact: the swing pose and the victim reaction hold for a blink (visuals only).
      this.hitStop = Math.max(this.hitStop, HITSTOP.light);
    } else {
      this.effects.playSkill('burst', basic.style, this.pos.x, this.pos.y, this.pos.z, this.yaw, basic.range, 0, basic.color, 0xffffff);
      const lock = this.lockTarget;
      const lockInRange = !!lock && !lock.dead && Math.hypot(lock.x - this.pos.x, lock.z - this.pos.z) <= basic.range + 5;
      const target = lockInRange ? lock : this.nearestHostile(this.pos.x, this.pos.z, basic.range + 5);
      if (target) this.hitWithBasic(target, basic.pct);
      this.effects.addShake(0.08);
      this.hitStop = Math.max(this.hitStop, HITSTOP.light * 0.6);
    }
    this.audio.play(this.jobId === 'magician' || this.jobId === 'elemental_keeper' || this.jobId === 'ascended_druid' ? 'fire' : 'hit');
    this.lastCombatT = this.time;
  }
  private hitWithBasic(m: Mob, pct: number): void {
    const atkBuff = this.buffs.reduce((a, b) => a + (b.stat === 'attack' ? b.pct : 0), 0);
    const critChance = (this.stats.crit + this.buffs.reduce((a, b) => a + (b.stat === 'crit' ? b.pct : 0) * 100, 0)) / 100;
    const r = playerDamage(this.stats, pct, m.def, m.level, Math.random(), atkBuff, false);
    const crit = Math.random() < Math.min(0.85, critChance);
    const dmg = crit ? r.dmg * 1.8 : r.dmg;
    this.damageMob(m, dmg, crit, this.rig.mats.glowHex ? '#' + this.rig.mats.glowHex.toString(16).padStart(6, '0') : '#fff0c0');
    this.effects.burst(m.x, m.y + 1.2 * m.sizeScale, m.z, this.rig.mats.glowHex, 8, 4.5, 0.3, 1.5, 0.4);
  }
  useSkill(index: number): { ok: boolean; message?: string } {
    if (this.paused) return { ok: false, message: 'Menu is open.' };
    const skills = skillsFor(this.jobId);
    const s = skills[index]; if (!s) return { ok: false, message: 'No skill in that slot.' };
    if (this.skillCd[index] > 0) return { ok: false, message: `${s.name} is not ready.` };
    if (this.mp < s.mp) return { ok: false, message: 'Not enough mana.' };
    // Skills fire the moment they are pressed: no waiting for the previous animation to finish.
    if (this.mountOn) this.toggleMount();
    this.moveTarget = null;
    this.mp -= s.mp;
    this.cancelLock();
    const haste = 1 + this.buffs.reduce((a, b) => a + (b.stat === 'haste' ? b.pct : 0), 0) + this.stats.haste / 200;
    this.skillCd[index] = s.cd / Math.min(2.5, Math.max(0.5, haste));
    if (this.duel) { const d = s.kind === 'heal' || s.kind === 'shield' || s.kind === 'buff' ? 0 : (s.pct ?? 1) * 1.15; if (d > 0) this.duelStrike(d, Math.max(6, s.range ?? 8)); else this.ui?.toast(`${s.name} used.`, 'info'); this.audio.play('cast'); return { ok: true }; }
    const isCast = s.kind === 'buff' || s.kind === 'heal' || s.kind === 'shield' || s.kind === 'summon' || s.kind === 'burst' || s.kind === 'aoe' || s.kind === 'ring';
    this.attackBuffer = 0;
    if (isCast) { this.attackAnim = -1; this.attackKind = 'none'; this.castAnim = 0; }
    else {
      this.attackAnim = 0; this.attackKind = 'skill'; this.attackMelee = true;
      this.attackVariant = swingVariant(this.comboCount++); this.trailColor = s.color;
      const clip = swingClip(this.attackVariant); this.attackPhases = clip.phases; this.attackDur = clip.dur;
    }
    this.lastCombatT = this.time;
    this.effects.addShake(s.shake ?? 0.12);
    this.audio.play(s.kind === 'heal' || s.kind === 'shield' ? 'heal' : s.kind === 'buff' ? 'shield' : 'cast');
    const color2 = s.color2 ?? 0xffffff;
    // Face the nearest foe in range for offensive skills.
    const offensive = s.kind !== 'buff' && s.kind !== 'heal' && s.kind !== 'shield' && s.kind !== 'summon';
    const target = offensive ? this.nearestHostile(this.pos.x, this.pos.z, Math.max(s.range, s.kind === 'ring' || (s.kind === 'aoe' && s.range <= 8) ? s.radius : 0) + 4) : null;
    if (target) this.yaw = Math.atan2(target.x - this.pos.x, target.z - this.pos.z);
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const px = this.pos.x, py = this.pos.y, pz = this.pos.z;
    this.effects.playSkill(s.kind, s.vfx, px, py, pz, this.yaw, s.range, s.radius, s.color, color2);
    const atkBuff = this.buffs.reduce((a, b) => a + (b.stat === 'attack' ? b.pct : 0), 0);
    if (s.kind === 'buff' && s.buff) {
      this.buffs = this.buffs.filter((b) => b.stat !== s.buff!.stat);
      this.buffs.push({ stat: s.buff.stat, pct: s.buff.pct, until: this.time + (s.duration ?? 10) });
      return { ok: true };
    }
    if (s.kind === 'heal') {
      const heal = Math.round(this.stats.maxHp * s.pct * (1 + this.stats.healing / 100));
      this.hp = Math.min(this.stats.maxHp, this.hp + heal);
      this.effects.damageNumber(px, py + 2.7, pz, `+${heal}`, '#8aff9a', false);
      return { ok: true };
    }
    if (s.kind === 'shield') {
      const shield = Math.round(this.stats.maxHp * s.pct * (1 + this.stats.healing / 100));
      this.shieldAbsorb = Math.max(this.shieldAbsorb, shield);
      this.effects.damageNumber(px, py + 2.7, pz, `+${shield} shield`, '#9ad8ff', false);
      return { ok: true };
    }
    if (s.kind === 'summon') {
      this.spawnSummon(s);
      return { ok: true };
    }
    // Offensive skills.
    const list = this.activeMobList();
    const hits = Math.max(1, s.hits ?? 1);
    const perPct = s.pct / hits;
    const critChance = (this.stats.crit + this.buffs.reduce((a, b) => a + (b.stat === 'crit' ? b.pct : 0) * 100, 0)) / 100;
    const doHit = (m: Mob) => {
      for (let h = 0; h < hits; h++) {
        const r = playerDamage(this.stats, perPct, m.def, m.level, Math.random(), atkBuff, false);
        const crit = Math.random() < Math.min(0.85, critChance);
        this.damageMob(m, crit ? r.dmg * 1.8 : r.dmg, crit, '#' + s.color.toString(16).padStart(6, '0'));
      }
      this.effects.burst(m.x, m.y + 1.3 * m.sizeScale, m.z, s.color, 14, 5.5, 0.4, 2, 0.5);
    };
    if (offensive && target) {
      // Bonus slot may be passed through the target picked when it is within reach.
    }
    for (const m of list) {
      if (m.dead) continue;
      const dx = m.x - px, dz = m.z - pz; const d = Math.hypot(dx, dz);
      let hit = false;
      if (s.kind === 'melee' || s.kind === 'cone') {
        const reach = (s.kind === 'melee' ? Math.max(s.range, 3) : s.radius) + m.radius + 1.0;
        if (d <= reach && (d < 0.3 || (dx * fx + dz * fz) / d > 0.05)) hit = true;
      } else if (s.kind === 'ring') {
        if (d <= s.radius + m.radius) hit = true;
      } else if (s.kind === 'line') {
        const along = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx);
        if (along > -1 && along <= s.range + 1.5 && side <= s.radius + m.radius + 1.0) hit = true;
      } else if (s.kind === 'aoe') {
        const far = s.range > 8;
        const cx = far ? px + fx * Math.min(s.range * 0.45, 7) : px, cz = far ? pz + fz * Math.min(s.range * 0.45, 7) : pz;
        if ((m.x - cx) ** 2 + (m.z - cz) ** 2 <= (s.radius + m.radius) ** 2) hit = true;
      } else if (s.kind === 'burst') {
        if (m === target) hit = true;
      }
      if (hit) doHit(m);
    }
    // Heavy impact beat: the spell lands a blink after the cast pose (the hit itself is already applied above).
    const heavy = s.kind === 'aoe' || s.kind === 'ring' || s.kind === 'line' || (s.cd ?? 0) >= 6;
    if (heavy) {
      const tx2 = target ? target.x : px + fx * Math.min(s.range || 3, 4), tz2 = target ? target.z : pz + fz * Math.min(s.range || 3, 4);
      this.scheduleImpact(contactTime(CAST_DUR, CAST_PHASES), () => {
        this.effects.ring(tx2, py, tz2, s.color, Math.max(2.4, s.radius || 3), 0.45);
        this.effects.hitFlash(tx2, py + 1.0, tz2, 2.6, s.color);
        this.effects.addShake(s.shake ?? 0.25);
        // Finisher hit-stop on the cast's contact frame: the pose and the victim reaction hold for a blink.
        this.hitStop = Math.max(this.hitStop, HITSTOP.heavy);
        if (this.renderer.quality !== 'low') this.ui?.flash(s.color, 0.08);
      });
    }
    // Damage numbers battle text for target-less casts still show visuals only.
    this.ui?.hudDirty();
    return { ok: true };
  }
  private pendingFx: { t: number; fn: () => void }[] = [];
  private scheduleImpact(delay: number, fn: () => void): void { this.pendingFx.push({ t: delay, fn }); }

  /** Space / mobile dodge button: a fast roll in the move direction (or facing) with brief invulnerability. */
  dodge(): boolean {
    if (this.paused || this.dodgeCd > 0 || this.arena?.over) return false;
    // Cancel window: a dodge can cancel the windup or the recovery of a swing, never the active frames.
    if (this.attackAnim >= 0 && inActive(this.attackAnim, this.attackPhases)) return false;
    this.cancelLock();
    let dx = 0, dz = 0;
    this.input.readMove(_move);
    if (_move.x !== 0 || _move.y !== 0) {
      const fx = Math.sin(this.camYaw), fz = Math.cos(this.camYaw);
      dx = fx * _move.y - fz * _move.x; dz = fz * _move.y + fx * _move.x;
    } else if (this.moveTarget) { dx = this.moveTarget.x - this.pos.x; dz = this.moveTarget.z - this.pos.z; }
    const l = Math.hypot(dx, dz);
    if (l < 0.01) { dx = Math.sin(this.yaw); dz = Math.cos(this.yaw); } else { dx /= l; dz /= l; }
    this.dodgeDx = dx; this.dodgeDz = dz; this.dodgeT = 0.24; this.dodgeCd = 0.85;
    this.yaw = Math.atan2(dx, dz);
    this.attackAnim = -1; this.castAnim = -1; this.attackKind = 'none'; this.attackBuffer = 0;
    this.heroDodgeAnim = 0; this.heroHitAnim = -1;
    this.effects.ring(this.pos.x, this.pos.y, this.pos.z, 0xbfe6ff, 2.4, 0.35);
    this.effects.burst(this.pos.x, this.pos.y + 0.5, this.pos.z, 0xbfe6ff, 10, 3.0, 0.3, 1.0, 0.4, 2);
    this.audio.play('ui');
    return true;
  }

  /** Screen point to a world point on the ground (ray against the terrain height). */
  groundPointAt(sx: number, sy: number): { x: number; z: number } | null {
    const ndcX = (sx / window.innerWidth) * 2 - 1, ndcY = -(sy / window.innerHeight) * 2 + 1;
    const origin = this.camera.position; const target = _v3.set(ndcX, ndcY, 0.5).unproject(this.camera);
    const dx = target.x - origin.x, dy = target.y - origin.y, dz = target.z - origin.z;
    if (Math.abs(dy) < 0.0001) return null;
    let gy = this.dungeon || this.arena ? 0 : this.pos.y;
    for (let i = 0; i < 2; i++) {
      const t = (gy - origin.y) / dy; if (t <= 0) return null;
      const x = origin.x + dx * t, z = origin.z + dz * t;
      gy = this.dungeon || this.arena ? 0 : this.world.floorHeightAt(x, z);
      if (i === 1) return { x, z };
    }
    return null;
  }
  /** Finds a live monster near a screen point (for click-to-attack). */
  mobAtScreen(sx: number, sy: number): Mob | null {
    if (this.heroInSafeZone()) return null; // safe zone: click / tap cannot lock a target from inside the ring
    const list = this.activeMobList(); let best: Mob | null = null; let bd = 72 * 72;
    const w = window.innerWidth, h = window.innerHeight;
    for (let i = 0; i < list.length; i++) {
      const m = list[i]; if (m.dead || m.kind === 'monster' && m.hp <= 0) continue;
      if (this.mobInSafeZone(m)) continue; // safe zone monsters cannot be locked on
      const d2 = (m.x - this.pos.x) ** 2 + (m.z - this.pos.z) ** 2; if (d2 > 70 * 70) continue;
      _v1.set(m.x, m.y + 1.2 * m.sizeScale, m.z).project(this.camera);
      if (_v1.z > 1) continue;
      const px = (_v1.x * 0.5 + 0.5) * w, py = (-_v1.y * 0.5 + 0.5) * h;
      const dd = (px - sx) ** 2 + (py - sy) ** 2;
      if (dd < bd) { bd = dd; best = m; }
    }
    return best;
  }
  /** Locks the basic attack on a live monster and shows the target ring at once. */
  private lockOn(mob: Mob): void {
    if (this.heroInSafeZone() || this.mobInSafeZone(mob)) { this.cancelLock(); return; }
    this.lockTarget = mob;
    this.moveTarget = null;
    this.updateLockRing();
  }
  /** Ends the target lock and hides the target ring at once. Safe to call when no lock is active. */
  private cancelLock(): void {
    this.lockTarget = null;
    this.lockRing.visible = false;
  }
  /** Keeps the one reused target ring under the locked monster (position and size only, no allocations). */
  private updateLockRing(): void {
    const m = this.lockTarget;
    if (!m) { this.lockRing.visible = false; return; }
    this.lockRing.visible = true;
    this.lockRing.position.set(m.x, m.y + 0.06, m.z);
    this.lockRing.scale.setScalar(Math.max(0.9, m.radius * 1.25 + 0.3));
  }
  /** Click / tap: interact with a near NPC or crystal, else lock on a monster, else walk to the ground point. */
  private handleClick(sx: number, sy: number): void {
    if (this.duel) { this.basicAttack(); return; }
    // One pointer ray: NPCs and the teleport crystal first, then monsters, then the ground.
    if (!this.arena && !this.dungeon) {
      const pick = pickTapInteract(this.pickRay, this.camera, sx, sy, this.world.npcs, this.world.crystalTargets(), this.pos.x, this.pos.z, window.innerWidth, window.innerHeight);
      if (pick.hit) {
        // Same path as the E key and the prompt button: set the target, then call interact().
        if (pick.npc) { this.interactTarget = this.npcTarget(pick.npc); this.interact(); }
        else if (pick.crystal) { this.interactTarget = this.crystalTarget(pick.crystal.townId); this.interact(); }
        return; // out of range: do nothing (no move order, no attack order)
      }
    }
    const mob = this.mobAtScreen(sx, sy);
    if (mob) { this.lockOn(mob); return; }
    this.cancelLock();
    const pt = this.groundPointAt(sx, sy);
    if (pt) {
      // Clamp the move order inside the playable bounds.
      if (this.arena) { const r = Math.hypot(pt.x, pt.z); if (r > 19) { pt.x = pt.x / r * 19; pt.z = pt.z / r * 19; } }
      else if (this.dungeon) { pt.x = clamp(pt.x, -17, 17); pt.z = clamp(pt.z, -32.5, 34); }
      else { pt.x = clamp(pt.x, -5950, 5950); pt.z = clamp(pt.z, -7450, 7450); }
      this.moveTarget = pt;
      this.effects.ring(pt.x, (this.dungeon || this.arena ? 0 : this.world.floorHeightAt(pt.x, pt.z)), pt.z, 0xffe6a8, 0.9, 0.32);
    }
  }
  toggleFovMode(): 'wide' | 'cinematic' {
    this.fovMode = this.fovMode === 'wide' ? 'cinematic' : 'wide';
    try { localStorage.setItem('ha_fov', this.fovMode); } catch { /* ignore */ }
    return this.fovMode;
  }
  private spawnSummon(s: { name: string; color: number; duration?: number; pct: number }): void {
    if (this.summon) { this.summon.visual.removeFromParent(); this.summon = null; }
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: s.color, emissive: s.color, emissiveIntensity: 1.3, roughness: 0.3, metalness: 0.4 });
    const mCore = new THREE.SphereGeometry(0.42, 16, 12);
    const body = new THREE.Mesh(mCore, mat); body.position.y = 0.85; body.scale.set(1.2, 0.9, 1.5); g.add(body);
    const head = new THREE.Mesh(mCore, mat); head.position.set(0, 1.25, 0.62); head.scale.setScalar(0.62); g.add(head);
    for (const sx of [-1, 1]) { const ear = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.4, 8), mat); ear.position.set(sx * 0.2, 1.62, 0.55); g.add(ear); const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.07, 0.55, 8), mat); leg.position.set(sx * 0.3, 0.3, 0.36); g.add(leg); const leg2 = leg.clone(); leg2.position.z = -0.36; g.add(leg2); }
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.9, 8), mat); tail.position.set(0, 1.0, -0.85); tail.rotation.x = -1.1; g.add(tail);
    const light = new THREE.PointLight(s.color, 12, 10, 2); light.position.y = 1.2; g.add(light);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ color: s.color, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false })); sprite.scale.set(3.4, 3.4, 1); sprite.position.y = 1; g.add(sprite);
    g.position.set(this.pos.x - Math.sin(this.yaw) * 2.2, this.pos.y, this.pos.z - Math.cos(this.yaw) * 2.2);
    this.petRoot.add(g);
    const petPower = 1 + this.stats.petPower / 100;
    this.summon = { visual: g, glows: sprite, x: g.position.x, y: this.pos.y, z: g.position.z, until: this.time + (s.duration ?? 30), cd: 0.4, power: this.stats.attack * s.pct * petPower * 1.15, color: s.color, ringT: 0 };
  }

  // ============================================================ UPDATE: PLAYER MOVEMENT + CAMERA
  private updatePlayer(dt: number, time: number): void {
    // Camera look.
    const sens = this.save.settings.sensitivity * 0.0026;
    this.camYaw -= this.input.mouseDX * sens;
    // Full 360-degree orbit including above and below the hero (tight clamps so the camera never flips over).
    this.camPitch = clamp(this.camPitch + this.input.mouseDY * sens * 0.85, -1.25, 1.45);
    this.camDistTarget = clamp(this.camDistTarget + this.input.wheel * 0.9, 4.2, 22);

    const inArena = !!this.arena;
    const frozen = this.paused || this.input.enabled === false || (this.arena?.over ?? false);
    this.input.readMove(_move);
    const stick = !frozen && (_move.x !== 0 || _move.y !== 0);
    // A keyboard / stick push overrides a click-to-move order and cancels a target lock.
    if (stick) { this.moveTarget = null; this.cancelLock(); }
    // On foot the default is a 20 mph run. Desktop: Shift keeps the same 1.22x sprint boost. Touch/mobile
    // browsers (the same check as the touch controls): moving auto-runs at the 20 mph run speed with no Shift key.
    // Mount speed is unchanged.
    const sprint = !this.input.mobile && (this.input.key('ShiftLeft') || this.input.key('ShiftRight'));
    const speed = this.mountOn && !inArena ? MOUNT_SPEED_MPS : HERO_RUN_MPS * (sprint ? HERO_SPRINT_MULT : 1);
    const fx = Math.sin(this.camYaw), fz = Math.cos(this.camYaw);
    let mx = 0, mz = 0;
    let moving = false;
    let locked = false;
    if (!frozen && this.lockTarget) {
      const m = this.lockTarget;
      const ld = Math.hypot(m.x - this.pos.x, m.z - this.pos.z);
      if (lockEndReason(!m.dead, m.group.parent === this.mobRoot, ld, this.hp > 0)) this.cancelLock();
      else {
        locked = true;
        const s = this.lockStep;
        stepLockChase(this.pos.x, this.pos.z, m.x, m.z, lockReach(this.jobId, m.radius), speed, dt, s);
        if (s.inReach) {
          // In reach: face the locked monster and swing through the normal basic attack path (cooldown, phases, buffer, hit feedback).
          this.yaw = s.yaw;
          this.basicAttack();
        } else if (s.moving) {
          // Out of reach: chase the live target position each frame through the normal collision and bounds path.
          mx = s.mx; mz = s.mz; moving = true;
          this.moveHero(s.x, s.z);
        }
        this.updateLockRing();
      }
    }
    if (locked) {
      // Movement, facing and attacks for this frame are handled by the target lock above.
    } else if (!frozen && this.dodgeT > 0) {
      // Dodge roll: a fast burst of movement along the dodge direction.
      this.dodgeT = Math.max(0, this.dodgeT - dt);
      mx = this.dodgeDx; mz = this.dodgeDz; moving = true;
      const rollSpeed = this.mountOn ? 12 : 27;
      const nx = this.pos.x + mx * rollSpeed * dt, nz = this.pos.z + mz * rollSpeed * dt;
      this.moveHero(nx, nz);
    } else if (!frozen && stick) {
      mx = fx * _move.y - fz * _move.x; mz = fz * _move.y + fx * _move.x;
      const len = Math.hypot(mx, mz) || 1; mx /= len; mz /= len; moving = true;
      this.moveHero(this.pos.x + mx * speed * dt, this.pos.z + mz * speed * dt);
    } else if (!frozen && this.moveTarget) {
      // Click / tap-to-move: run straight to the ordered point and stop there.
      const dx = this.moveTarget.x - this.pos.x, dz = this.moveTarget.z - this.pos.z; const d = Math.hypot(dx, dz);
      if (d < 0.35) { this.moveTarget = null; }
      else {
        mx = dx / d; mz = dz / d; moving = true;
        const step = Math.min(d, speed * dt);
        this.moveHero(this.pos.x + mx * step, this.pos.z + mz * step);
        if (step >= d) this.moveTarget = null;
      }
    }
    if (moving) {
      const targetYaw = Math.atan2(mx, mz);
      let dy = targetYaw - this.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
      const turn = Math.min(1, dt * 15);
      this.yaw += dy * turn;
      // Lean into turns (body roll) that eases back when running straight.
      const leanTarget = Math.max(-1, Math.min(1, (dy * turn) / Math.max(0.0001, dt) * 0.05));
      this.lean = lerp(this.lean, leanTarget, Math.min(1, dt * 10));
    } else this.lean = lerp(this.lean, 0, Math.min(1, dt * 8));
    if (this.dungeon || inArena) this.pos.y = 0;
    else this.updateHeroFloor(dt);

    // Zone guard: walking cannot change continent. moveHero stops at the shoreline and at the cell border, and open
    // sea surrounds every continent, so this branch never fires from walking. It stays as a harmless safety net.
    if (!this.dungeon && !inArena) {
      const cont = continentAt(this.pos.x, this.pos.z);
      if (cont !== this.continentId) this.switchContinent(cont);
    }
    // Timers.
    this.dodgeCd = Math.max(0, this.dodgeCd - dt);
    this.atkCd = Math.max(0, this.atkCd - dt);
    for (let i = 0; i < 6; i++) this.skillCd[i] = Math.max(0, this.skillCd[i] - dt);
    const oldLen = this.buffs.length; this.buffs = this.buffs.filter((b) => b.until > this.time); if (this.buffs.length !== oldLen) this.ui?.hudDirty();
    // Animation clocks run on animDt (0 during hit-stop: the swing pose and the victim reaction hold, while cooldowns,
    // input, movement and AI timers keep running on dt).
    const adt = this.animDt;
    if (this.attackAnim >= 0) {
      const ph = this.attackPhases;
      const prev = this.attackAnim;
      this.attackAnim += adt / this.attackDur;
      // Contact frame: damage and swing VFX land inside the active window, read from the same timestamps the rig uses.
      if (this.attackKind === 'basic' && prev < ph.contact && this.attackAnim >= ph.contact) this.resolveBasicStrike();
      if (this.attackAnim >= 1) { this.attackAnim = -1; this.attackKind = 'none'; }
    }
    if (this.castAnim >= 0) { this.castAnim += adt / CAST_DUR; if (this.castAnim >= 1) this.castAnim = -1; }
    if (this.heroHitAnim >= 0) { this.heroHitAnim += adt / 0.32; if (this.heroHitAnim >= 1) this.heroHitAnim = -1; }
    if (this.heroDodgeAnim >= 0) { this.heroDodgeAnim += adt / 0.46; if (this.heroDodgeAnim >= 1) this.heroDodgeAnim = -1; }
    // Input buffer: a queued attack chains straight into the next swing at the chain point (late active / recovery)
    // once the attack cooldown is ready.
    if (this.attackBuffer > 0) {
      this.attackBuffer = Math.max(0, this.attackBuffer - dt);
      if (this.atkCd <= 0 && this.attackAnim < 0) { this.attackBuffer = 0; this.startBasicSwing(BASIC_ATTACKS[this.jobId] ?? BASIC_ATTACKS.adventurer); }
      else if (this.atkCd <= 0 && this.attackKind === 'basic' && this.attackAnim >= this.attackPhases.chain) {
        this.attackBuffer = 0; this.startBasicSwing(BASIC_ATTACKS[this.jobId] ?? BASIC_ATTACKS.adventurer);
      }
    }
    // Regen out of combat.
    if (this.time - this.lastCombatT > 5) {
      this.hp = Math.min(this.stats.maxHp, this.hp + this.stats.maxHp * 0.018 * dt);
      this.mp = Math.min(this.stats.maxMp, this.mp + this.stats.maxMp * 0.035 * dt);
    } else {
      this.mp = Math.min(this.stats.maxMp, this.mp + this.stats.maxMp * 0.006 * dt);
    }
    this.inCombat = this.time - this.lastCombatT < 4;

    // Rig pose + transform. The dodge roll, hit flinch and gait live in the rig; turns add a slight lean.
    this.rig.root.position.set(this.pos.x, this.pos.y + (this.mountOn ? this.mountVisual!.saddleY - 1.04 : 0), this.pos.z);
    this.rig.root.rotation.y = this.yaw;
    this.rig.root.rotation.z = -this.lean * 0.24;
    // Gait: every normal ground move (20 mph default run, 24.4 mph desktop sprint) uses the run cycle, never the walk
    // cycle; the rig breathes when standing. The stride phase follows the real ground speed so the feet stay planted.
    const mdx = this.pos.x - this.heroPrevX, mdz = this.pos.z - this.heroPrevZ;
    const jumped = Math.hypot(mdx, mdz) > 2.5;
    const spd = dt > 0 && !jumped ? Math.hypot(mdx, mdz) / dt : 0;
    this.heroRigSpd += (Math.min(12, spd) - this.heroRigSpd) * Math.min(1, dt * 14);
    this.heroPrevX = this.pos.x; this.heroPrevZ = this.pos.z;
    const ra = this.rigAnim;
    ra.state = moving ? 'run' : (this.attackAnim >= 0 ? 'attack' : 'idle');
    ra.move = moving ? Math.min(1, Math.max(0.35, this.heroRigSpd / HERO_RUN_MPS)) : 0;
    ra.attack = this.attackAnim; ra.cast = this.castAnim; ra.variant = this.attackVariant;
    ra.speed = this.heroRigSpd; ra.hit = this.heroHitAnim; ra.dodge = this.heroDodgeAnim; ra.jump = -1;
    this.rig.update(this.animDt, this.animTime, ra);
    this.updateBladeTrail();
    this.updateHeroLight();
    if (this.mountOn && this.mountVisual) {
      const mv = this.mountVisual; const mg = mv.group;
      mg.visible = true; mg.position.set(this.pos.x, this.pos.y, this.pos.z); mg.rotation.y = this.yaw;
      const legSwing = moving ? Math.sin(time * 11) * 0.7 : 0;
      for (let i = 0; i < mv.legs.length; i++) mv.legs[i].rotation.x = (i % 2 === 0 ? 1 : -1) * legSwing + (i < 2 && mv.legs.length === 4 ? 0 : 0) + (i === 0 || i === 3 ? legSwing * 0.8 : -legSwing * 0.8) * (mv.legs.length === 4 ? 0.4 : 0);
      if (mv.wings.length > 0) { const flap = 0.15 + Math.sin(time * (moving ? 9 : 3)) * (moving ? 0.28 : 0.12); for (const w of mv.wings) w.rotation.z = 0; }
      // Sitting pose: legs bent forward over the saddle.
      this.rig.legL.rotation.x = -1.15 + Math.sin(time * 3) * 0.04; this.rig.legR.rotation.x = -1.15 - Math.sin(time * 3) * 0.04;
      this.rig.shinL.rotation.x = 1.25; this.rig.shinR.rotation.x = 1.25;
      this.rig.body.position.y = 0.02 + (moving ? Math.abs(Math.sin(time * 11)) * 0.05 : 0);
      this.rig.armL.rotation.x = -0.75; this.rig.armR.rotation.x = -0.45;
      this.rig.root.rotation.x = moving ? 0.05 : 0;
    } else {
      if (this.mountVisual) this.mountVisual.group.visible = false;
      this.rig.root.rotation.x = 0;
    }
    this.camDist = lerp(this.camDist, this.camDistTarget + (this.mountOn ? 2.5 : 0), Math.min(1, dt * 5));
  }

  private updateCamera(dt: number, time: number): void {
    const groundAt = (x: number, z: number): number => (this.dungeon || this.arena) ? 0 : this.world.floorHeightAt(x, z);
    const sh = this.effects.shake;
    const sx = sh > 0 ? (Math.random() - 0.5) * sh * 0.6 : 0;
    const sy = sh > 0 ? (Math.random() - 0.5) * sh * 0.5 : 0;

    // Boss cut-ins: a short scripted camera move around the boss (intro) or the hero (kill), then back to the orbit camera.
    if (this.cutIn) {
      const c = this.cutIn; c.t += dt;
      const p = Math.min(1, c.t / c.dur);
      const ease = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      const fadeOutAtEnd = p > 0.75 ? (p - 0.75) / 0.25 : 0;
      const baseA = c.kind === 'bossIntro' ? Math.atan2(this.pos.x - c.x, this.pos.z - c.z) : this.camYawCur;
      const sweep = c.kind === 'bossIntro' ? 1.15 : 1.7;
      const ang = baseA + (c.kind === 'bossIntro' ? -0.75 : 0.35) + ease * sweep;
      const rad = c.kind === 'bossIntro' ? 11.5 - ease * 2.5 : 8.5 - ease * 1.5;
      const hgt = c.kind === 'bossIntro' ? 2.6 + ease * 2.4 : 3.4 + ease * 0.8;
      const cy0 = c.y;
      _v1.set(c.x + Math.sin(ang) * rad, cy0 + hgt, c.z + Math.cos(ang) * rad);
      if (fadeOutAtEnd > 0) _v1.lerp(this.camera.position, fadeOutAtEnd * 0.6);
      this.camera.position.lerp(_v1, 1 - Math.exp(-8 * dt));
      const gy = groundAt(this.camera.position.x, this.camera.position.z);
      if (this.camera.position.y < gy + 0.8) this.camera.position.y = gy + 0.8;
      _v2.set(c.x, cy0 + (c.kind === 'bossIntro' ? 3.0 : 1.6), c.z);
      this.camera.lookAt(_v2);
      this.setFovTarget(44);
      this.renderer.setDepthOfField(true, rad, 0.0002);
      if (c.t >= c.dur) this.cutIn = null;
      return;
    }

    // Showcase camera: while a panel is open, slowly circle the hero at close range with shallow depth of field.
    const showcase = this.paused && !this.arena;
    if (showcase) {
      const prev = this.camYaw;
      this.camYaw += dt * 0.45;
      this.camDistTarget = 6.4;
      if (this.camPitch < 0.05) this.camPitch = 0.16;
      void prev;
    }

    // Smooth the orbit angles so drags and pinch-zooms ease instead of snapping.
    let dyaw = this.camYaw - this.camYawCur; while (dyaw > Math.PI) dyaw -= Math.PI * 2; while (dyaw < -Math.PI) dyaw += Math.PI * 2;
    this.camYawCur += dyaw * (1 - Math.exp(-18 * dt));
    this.camPitchCur = lerp(this.camPitchCur, this.camPitch, 1 - Math.exp(-16 * dt));

    const cp = Math.cos(this.camPitchCur), sp = Math.sin(this.camPitchCur);
    const baseLookY = this.pos.y + (showcase ? 1.55 : 2.05) + (this.mountOn ? 0.9 : 0);
    const lookX = this.pos.x, lookZ = this.pos.z;
    const boom = this.camDist;
    const dirX = -Math.sin(this.camYawCur) * cp, dirY = sp, dirZ = -Math.cos(this.camYawCur) * cp;
    // Collision: shorten the boom so it never passes through terrain, the raised floor or a town building.
    const blockedAt = (f: number): boolean => {
      const px = lookX + dirX * boom * f, py = baseLookY + dirY * boom * f, pz = lookZ + dirZ * boom * f;
      return py < groundAt(px, pz) + 0.65 || this.world.cameraBlocked(px, py, pz);
    };
    let maxFrac = 1;
    {
      // Scan the whole boom (not only its end) so a roof or wall crossed on the way can never be passed through.
      // Coarse scan, then a short bisection so the camera stops right in front of the wall, not a step short.
      let lo = 0;
      const steps = 14;
      let hit = false;
      for (let i = 1; i <= steps; i++) {
        const f = i / steps;
        if (blockedAt(f)) { hit = true; break; }
        lo = f;
      }
      if (hit) {
        let hi = Math.min(1, lo + 1 / steps);
        for (let k = 0; k < 5; k++) { const mid = (lo + hi) * 0.5; if (blockedAt(mid)) hi = mid; else lo = mid; }
        maxFrac = Math.max(0.06, lo);
      }
    }
    // Never let a wall, slope or building squeeze the boom right into the hero's back. If the boom is very short
    // lift the camera over the blocker; when there is still a clear 2.2 m (or more) of boom (for example inside a
    // walk-in room whose roof blocks the boom), keep the short boom inside instead of climbing over the roof.
    let lift = 0;
    const minBoom = showcase ? boom : Math.min(boom, 2.2);
    const minFrac = Math.min(1, minBoom / boom);
    if (minFrac > maxFrac) {
      const px = lookX + dirX * boom * minFrac, pz = lookZ + dirZ * boom * minFrac;
      for (let i = 0; i < 24; i++) {
        const py = baseLookY + dirY * boom * minFrac + lift;
        if (py >= groundAt(px, pz) + 0.65 && !this.world.cameraBlocked(px, py, pz)) break;
        lift += 0.3;
      }
      maxFrac = minFrac;
    }
    // When a wall or the terrain blocks the boom, the camera rises above the hero and looks slightly down,
    // so the hero stays in view from the feet up instead of filling the screen from waist height.
    const squeeze = 1 - maxFrac;
    const pitchEff = clamp(this.camPitchCur + squeeze * 0.3, -1.25, 1.32);
    const cpE = Math.cos(pitchEff), spE = Math.sin(pitchEff);
    const dirXe = -Math.sin(this.camYawCur) * cpE, dirZe = -Math.cos(this.camYawCur) * cpE;
    const lookY = baseLookY - squeeze * 0.95;
    const dist = boom * maxFrac;
    const tx = lookX + dirXe * dist, tz = lookZ + dirZe * dist;
    let ty = lookY + spE * dist + lift;
    if (this.dungeon) ty = Math.min(ty, 13.5);
    const g = groundAt(tx, tz);
    if (ty < g + 0.6) ty = g + 0.6;
    // Smooth damping toward the desired boom position (faster when something pushes the camera in).
          const k = 1 - Math.exp(-(maxFrac < 1 || lift > 0 ? 22 : 14) * dt);
    _v1.set(tx + sx, ty + sy, tz + sx);
    this.camera.position.lerp(_v1, k);
    // Hard safety clamp after damping: never under the terrain and never inside a building.
    const camP = this.camera.position;
    const cg = groundAt(camP.x, camP.z);
    if (camP.y < cg + 0.55) camP.y = cg + 0.55;
    if (this.world.cameraBlocked(camP.x, camP.y, camP.z)) {
      for (let f = 0.85; f >= 0.1; f -= 0.15) {
        const nx = _v1.x + (camP.x - _v1.x) * f, nz = _v1.z + (camP.z - _v1.z) * f;
        const ny = Math.max(groundAt(nx, nz) + 0.55, _v1.y + (camP.y - _v1.y) * f);
        if (!this.world.cameraBlocked(nx, ny, nz)) { camP.set(nx, ny, nz); break; }
      }
    }
    // Shoulder framing: shift the look point a little to the hero's right so the hero sits off-centre.
    const rightX = Math.cos(this.camYawCur), rightZ = -Math.sin(this.camYawCur);
    const shoulder = showcase ? 0 : 0.42 * (1 - squeeze * 0.6);
    _v2.set(lookX + rightX * shoulder + sx * 0.4, lookY, lookZ + rightZ * shoulder + sy * 0.4);
    this.camera.lookAt(_v2);
    // Camera shake is applied after the look-at so the sway is visible (scaled by the menu setting and the tier).
    if (sh > 0.001) {
      this.camera.position.x += sx * 0.6; this.camera.position.y += sy * 0.6; this.camera.position.z += sx * 0.4;
      this.camera.rotation.z += (Math.random() - 0.5) * sh * 0.04;
    }
    // Field of view: wide (60°) or the narrower cinematic 46°. When the camera is squeezed against a wall it widens a little so the full hero stays in frame.
    this.setFovTarget(showcase ? 38 : (this.fovMode === 'cinematic' ? 46 : 60) + squeeze * 12);
    this.renderer.setDepthOfField(showcase, Math.max(4, this.camDist), 0.00014);
    void time;
  }
  private setFovTarget(target: number): void {
    this.camFovTarget = target;
    const next = lerp(this.camFov, target, 0.12);
    if (Math.abs(next - this.camFov) > 0.01) {
      this.camFov = next;
      this.camera.fov = next;
      this.camera.updateProjectionMatrix();
    }
  }

  /** Clamps a move target inside the current playable bounds and moves the hero across the walkable floor field.
   *  Inside a town or citadel a drawn surface higher than the step limit acts as a wall: the hero stops in that axis
   *  and slides along the other one. The sample of the final cell is kept for this frame's vertical update. */
  private moveHero(nx: number, nz: number): void {
    if (this.arena) {
      const r = Math.hypot(nx, nz); if (r > 20) { nx = nx / r * 20; nz = nz / r * 20; }
    } else if (this.dungeon) {
      nx = clamp(nx, -17.5, 17.5); nz = clamp(nz, -33, 35);
    } else {
      nx = clamp(nx, -5950, 5950); nz = clamp(nz, -7450, 7450);
      // Closed zone: stop at the shoreline (the sea is not walkable) and at the continent cell border.
      clampWalkStep(this.continentId, this.pos.x, this.pos.z, nx, nz, this.walkStep);
      nx = this.walkStep.x; nz = this.walkStep.z;
    }
    if (this.dungeon || this.arena) { this.pos.x = nx; this.pos.z = nz; this.heroSampleFresh = false; return; }
    const field = this.world.floorFieldAt(nx, nz);
    if (!field) { this.pos.x = nx; this.pos.z = nz; this.heroSampleFresh = false; return; }
    const res = stepOnFloor(field, this.pos.x, this.pos.z, nx, nz, this.pos.y, this.heroMove, CLIMB_LIMIT);
    this.heroFloorReads = res.reads;
    this.pos.x = res.x; this.pos.z = res.z;
    this.heroSampleFresh = res.hasSample;
    if (res.hasSample) { this.heroSample.height = res.height; this.heroSample.standable = res.standable; }
  }

  /** Vertical hero update: one grid read per frame normally (the move's own cell sample is reused), then snap to the
   *  surface within the step limit, block a taller surface, or fall off an edge and land on the floor below. */
  private updateHeroFloor(dt: number): void {
    if (this.dungeon || this.arena) {
      this.pos.y = 0; this.heroFall.vy = 0; this.heroFall.grounded = true; this.heroSampleFresh = false; this.heroFloorReads = 0;
      return;
    }
    if (this.heroSampleFresh) {
      this.heroSampleFresh = false;
    } else {
      const field = this.world.floorFieldAt(this.pos.x, this.pos.z);
      if (field) { field.sample(this.pos.x, this.pos.z, this.heroSample); this.heroFloorReads = 1; }
      else { this.heroSample.height = this.world.groundVisualY(this.pos.x, this.pos.z); this.heroSample.standable = true; this.heroFloorReads = 0; }
    }
    this.pos.y = applyFloorSurface(this.heroSample, this.pos.y, dt, this.heroFall, STEP_LIMIT, CLIMB_LIMIT);
  }

  private switchContinent(cont: number, silent = false): void {
    if (cont === this.continentId) return;
    this.cancelLock();
    this.continentId = cont;
    this.clearOpenMobs(); this.clearDrops(); this.summon = null;
    this.world.setContinent(cont);
    this.world.update(0.016, this.time, this.pos.x, this.pos.y, this.pos.z, cont);
    this.snapHeroToFloor();
    this.spawnWorldBosses();
    this.spawnInitialMonsters();
    const c = CONTINENTS[cont];
    if (!silent) {
      this.audio.play('portal');
      this.ui?.banner(c.name, `${c.biome} · Levels ${c.levels[0]}–${c.levels[1]}`);
    }
    this.ui?.log(`Entered ${c.name}. ${c.blurb}`, 'world');
    this.save.flags[`visited_continent_${cont}`] = 1;
    this.saveSoon();
  }

  // ============================================================ UPDATE: PETS / SUMMONS / DROPS / REMOTE PLAYERS
  private updatePetAndSummon(dt: number, time: number): void {
    const p = this.pet;
    if (p) {
      const side = 1.5, back = 1.7;
      const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
      const tx = this.pos.x - fx * back + fz * side, tz = this.pos.z - fz * back - fx * side;
      const dx = tx - p.x, dz = tz - p.z; const d = Math.hypot(dx, dz);
      const speed = this.mountOn ? 26 : 10;
      if (d > 0.25) { const step = Math.min(d, speed * dt); p.x += dx / d * step; p.z += dz / d * step; p.yaw = Math.atan2(dx, dz); }
      const gy = (this.dungeon || this.arena) ? 0 : this.world.surfaceY(p.x, p.z);
      const floatY = p.visual.float ? p.visual.baseY + Math.sin(time * 2.6 + p.phase) * 0.16 : 0.18 + Math.abs(Math.sin(time * 8 + p.phase)) * 0.12 * (d > 1 ? 1 : 0.2);
      p.y = lerp(p.y, gy + floatY, Math.min(1, dt * 9));
      p.visual.group.position.set(p.x, p.y, p.z);
      let dy = p.yaw - p.visual.group.rotation.y; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
      p.visual.group.rotation.y += dy * Math.min(1, dt * 10);
      if (p.visual.spin) p.visual.spin.rotation.z += dt * 1.8;
      if (p.visual.tail) p.visual.tail.rotation.y = Math.sin(time * 4 + p.phase) * 0.35;
      for (let i = 0; i < p.visual.wings.length; i++) p.visual.wings[i].rotation.y = Math.sin(time * 7 + p.phase) * 0.35;
    }
    const s = this.summon;
    if (s) {
      if (this.time >= s.until) { s.visual.removeFromParent(); this.summon = null; }
      else {
        const target = this.nearestHostile(this.pos.x, this.pos.z, 18);
        let tx = this.pos.x - Math.sin(this.yaw) * 2.2 + Math.cos(this.yaw) * 1.2, tz = this.pos.z - Math.cos(this.yaw) * 2.2 - Math.sin(this.yaw) * 1.2;
        if (target) {
          const dx = target.x - s.x, dz = target.z - s.z; const d = Math.hypot(dx, dz) || 1;
          if (d > 2.2 + target.radius) { tx = target.x - dx / d * (2 + target.radius); tz = target.z - dz / d * (2 + target.radius); }
          else { tx = s.x; tz = s.z; }
          s.cd -= dt;
          if (s.cd <= 0) {
            s.cd = 1.5;
            const r = playerDamage(this.stats, 1.0, target.def, target.level, Math.random(), 0, true);
            this.damageMob(target, r.dmg, r.crit, '#' + s.color.toString(16).padStart(6, '0'), 'pet');
            this.effects.burst(target.x, target.y + 1.2, target.z, s.color, 10, 4, 0.32, 1.5, 0.4);
          }
        }
        const dx = tx - s.x, dz = tz - s.z; const d = Math.hypot(dx, dz);
        if (d > 0.3) { const step = Math.min(d, 11 * dt); s.x += dx / d * step; s.z += dz / d * step; s.visual.rotation.y = Math.atan2(dx, dz); }
        const gy = (this.dungeon || this.arena) ? 0 : this.world.surfaceY(s.x, s.z);
        s.y = lerp(s.y, gy + 0.25, Math.min(1, dt * 8));
        s.visual.position.set(s.x, s.y + (target ? 0 : Math.sin(time * 3) * 0.15), s.z);
        s.visual.rotation.z = Math.sin(time * 6) * 0.03;
        s.ringT -= dt; if (s.ringT <= 0) { s.ringT = 0.9; this.effects.ring(s.x, gy, s.z, s.color, 1.3, 0.5); }
      }
    }
  }

  private updateDrops(dt: number, time: number): void {
    const lists = this.dungeon ? [this.dungeonDrops] : [this.openDrops];
    const petDef = this.pet ? findPet(this.pet.defId) : undefined;
    const petR = petDef ? petDef.pickRadius : 0;
    for (const list of lists) {
      for (let i = list.length - 1; i >= 0; i--) {
        const d = list[i]; d.t += dt;
        const pdx = this.pos.x - d.x, pdz = this.pos.z - d.z; const pd2 = pdx * pdx + pdz * pdz;
        const pdxp = this.pet ? this.pet.x - d.x : 0, pdzp = this.pet ? this.pet.z - d.z : 0; const petD2 = this.pet ? pdxp * pdxp + pdzp * pdzp : Infinity;
        const groundY = (): number => this.dungeon || this.arena ? 0.05 : this.world.surfaceY(d.x, d.z);
        // Loot shower: every drop arcs out of the corpse, falls under gravity and lands on the ground.
        const arcTime = d.kind === 'item' ? 0.5 : 0.78;
        if (!d.pulling) {
          if (d.t >= 0 && d.t < arcTime) {
            d.x += d.vx * dt; d.z += d.vz * dt; d.vy -= 14 * dt;
            d.y = Math.max(groundY(), d.y + d.vy * dt);
            // Clamp inside the arena / dungeon bounds.
            if (this.arena) { const r = Math.hypot(d.x, d.z); if (r > 19.5) { d.x = d.x / r * 19.5; d.z = d.z / r * 19.5; } }
            else if (this.dungeon) { d.x = clamp(d.x, -17, 17); d.z = clamp(d.z, -32.5, 34); }
          } else if (d.t >= arcTime) { d.y = groundY(); }
          if (d.kind === 'gold' && d.t >= arcTime && pd2 < 1.9 * 1.9) {
            this.effects.damageNumber(d.x, d.y + 1.2, d.z, `+${d.amount}`, '#ffd75a', false);
            this.effects.burst(d.x, d.y + 0.5, d.z, 0xffd75a, 6, 2.2, 0.22, 2.4, 0.35, 6);
            this.audio.play('coin'); d.group.removeFromParent(); list.splice(i, 1); continue;
          }
          if (d.kind === 'orb' && d.t >= arcTime && pd2 < 1.5 * 1.5) {
            const heal = Math.max(1, Math.round(this.stats.maxHp * d.amount));
            this.hp = Math.min(this.stats.maxHp, this.hp + heal);
            this.effects.damageNumber(this.pos.x, this.pos.y + 2.7, this.pos.z, `+${heal}`, '#8aff9a', false);
            this.effects.ring(this.pos.x, this.pos.y, this.pos.z, 0xff5a4a, 2.2, 0.4);
            this.effects.burst(this.pos.x, this.pos.y + 1.0, this.pos.z, 0xff5a4a, 12, 3.2, 0.3, 2.4, 0.5, 0);
            this.audio.play('heal'); d.group.removeFromParent(); list.splice(i, 1); continue;
          }
          if (d.kind === 'item' && d.t >= arcTime && (pd2 < 2.6 * 2.6 || (this.pet && petD2 < petR * petR))) { d.pulling = true; d.t = 0; if (this.pet && petD2 < petR * petR && pd2 > 2.6 * 2.6) { this.effects.ring(this.pet.x, this.pet.y - (this.pet.visual.float ? 0.6 : 0.1), this.pet.z, this.pet.visual.glowColor, 1.2, 0.4); this.audio.play('pickup'); } }
        }
        if (d.pulling) {
          const tx = this.pos.x, tz = this.pos.z; const ty = this.pos.y + 1.1;
          d.x += (tx - d.x) * Math.min(1, dt * 11); d.z += (tz - d.z) * Math.min(1, dt * 11); d.y += (ty - d.y) * Math.min(1, dt * 11);
          if ((tx - d.x) ** 2 + (tz - d.z) ** 2 < 1.2 * 1.2) { this.collectDrop(d); list.splice(i, 1); continue; }
        }
        const ttl = d.kind === 'item' ? 90 : d.kind === 'orb' ? 22 : 6;
        if (d.t > ttl) { d.group.removeFromParent(); list.splice(i, 1); continue; }
        d.group.position.set(d.x, d.y + (d.kind === 'gold' ? 0 : Math.sin(time * 2.4 + d.x) * 0.1), d.z);
        d.group.rotation.y = d.kind === 'gold' ? 0 : time * 1.3 + d.x;
        if (d.kind === 'orb' || d.kind === 'gold') { const s = 1 + Math.sin(time * 4 + d.x) * 0.08; d.group.scale.setScalar(s); }
      }
    }
  }

  private updateRemotePlayers(dt: number, time: number): void {
    for (const [, rp] of this.remotePlayers) {
      const dx = rp.tx - rp.x, dz = rp.tz - rp.z;
      const moving = dx * dx + dz * dz > 0.02;
      rp.x = lerp(rp.x, rp.tx, Math.min(1, dt * 8)); rp.z = lerp(rp.z, rp.tz, Math.min(1, dt * 8));
      rp.y = (this.dungeon || this.arena) ? 0 : this.world.surfaceY(rp.x, rp.z);
      rp.rig.root.position.set(rp.x, rp.y, rp.z);
      let dy = rp.tyaw - rp.rig.root.rotation.y; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
      rp.rig.root.rotation.y += dy * Math.min(1, dt * 10);
      rp.rig.update(dt, time, { state: moving ? 'run' : 'idle', move: moving ? 1 : 0, attack: -1, cast: -1 });
      rp.rig.root.visible = !this.dungeon && !this.arena;
    }
  }

  // ============================================================ UPDATE: MOBS
  private updateMobs(dt: number, time: number): void {
    const list = this.activeMobList();
    const inInst = !!this.dungeon || !!this.arena;
    for (let i = list.length - 1; i >= 0; i--) {
      const m = list[i];
      if (m.dead) {
        m.deathT -= dt;
        const fall = Math.min(1, Math.max(0, 1 - m.deathT / 0.55));
        m.group.rotation.z = Math.min(1.45, fall * 1.45);
        // Collapse pose: legs fold, arms drop, head and jaw droop, wings fold as the body falls.
        const dr = m.refs;
        if (dr && fall > 0) {
          for (let k = 0; k < dr.legs.length; k++) dr.legs[k].rotation.x = fall * (k % 2 === 0 ? 0.55 : -0.35);
          for (let k = 0; k < dr.arms.length; k++) dr.arms[k].rotation.x = fall * 0.5;
          for (let k = 0; k < dr.wings.length; k++) dr.wings[k].rotation.z = fall * (k % 2 === 0 ? 0.9 : -0.9);
          if (dr.tail) dr.tail.rotation.x = -fall * 0.5;
          if (dr.head) dr.head.rotation.x = fall * 0.65;
          if (dr.jaw) dr.jaw.rotation.x = fall * 0.45;
          if (dr.body && dr.body !== dr.group) dr.body.rotation.x = fall * 0.45;
        }
        // Corpse: sinks slowly for a moment, then fades and is removed.
        if (m.deathT > 1.6) m.group.position.y -= dt * 0.45;
        if (m.deathT < 0.9) m.group.scale.setScalar(m.sizeScale * Math.max(0.05, m.deathT / 0.9));
        if (m.deathT <= 0) {
          m.group.removeFromParent();
          if (!inInst) {
            const k = list.indexOf(m); if (k >= 0) list.splice(k, 1);
            if (m.kind === 'worldboss') this.activeBosses.delete(m.defId);
          }
        }
        continue;
      }
      if (m.rig) { this.updateArenaBot(m, dt, time); continue; }
      const dx = this.pos.x - m.x, dz = this.pos.z - m.z; const d2 = dx * dx + dz * dz; const d = Math.sqrt(d2);
      // Despawn far normal monsters in the open world.
      if (m.kind === 'monster' && !inInst && !m.huntingGroundId && d2 > 130 * 130 && !m.aggro) { m.group.removeFromParent(); const k = list.indexOf(m); if (k >= 0) list.splice(k, 1); continue; }
      // Hit reaction: tiny pulse, restored to template scale. The pulse is frozen by hit-stop with the attack pose.
      if (m.hitT > 0) { m.hitT = Math.max(0, m.hitT - this.animDt); }
      if (m.hitT > 0) m.group.scale.setScalar(m.sizeScale * (1 + m.hitT * 0.25));
      else if (m.group.scale.x !== m.sizeScale) m.group.scale.setScalar(m.sizeScale);
      this.updateOneMob(m, d, dx, dz, dt, time, inInst, i, list);
      void i;
    }
  }
  private updateOneMob(m: Mob, d: number, dx: number, dz: number, dt: number, time: number, inInst: boolean, idx: number, list: Mob[]): void {
    // Decrement timers (cheap).
    if (m.attackCd > 0) m.attackCd -= dt;
    for (let k = 0; k < m.abilityCd.length; k++) if (m.abilityCd[k] > 0) m.abilityCd[k] -= dt;
    const aggroR = m.kind === 'worldboss' ? 30 : 19;
    // Safe zone: outside instances, combat needs hero and monster both outside every town's protected ring.
    const engageOk = inInst || openWorldEngageAllowed(this.pos.x, this.pos.z, m.x, m.z, TOWN_FLATS);
    if (!m.aggro && d < aggroR && engageOk) { m.aggro = true; if (m.kind === 'worldboss') this.startBossIntro(m); }
    if (m.aggro && (d > (m.kind === 'worldboss' ? 85 : 62) || !engageOk) && m.kind !== 'dungeonboss') { m.aggro = false; m.packAlert = false; }
    if (m.kind === 'dungeonboss' && !m.aggro && d < 38) { m.aggro = true; this.startBossIntro(m); }
    // Pack behaviour: when one monster notices the hero, nearby monsters of the same pack join in.
    if (m.aggro && !m.packAlert && engageOk) {
      m.packAlert = true;
      if (m.kind === 'monster') {
        const list2 = this.activeMobList();
        for (let k = 0; k < list2.length; k++) {
          const o = list2[k]; if (o === m || o.dead || o.aggro || o.kind !== 'monster' || o.defId !== m.defId) continue;
          if ((o.x - m.x) ** 2 + (o.z - m.z) ** 2 < 14 * 14) o.aggro = true;
        }
      }
    }
    if (m.kbT && m.kbT > 0) m.kbT -= dt;
    const moving = m.aggro && d > 2.6 + m.radius;
    let speed = m.kind === 'worldboss' ? 4.0 : 5.0;
    if (m.aggro) {
      const inv = d > 0.001 ? 1 / d : 0;
      const nx = m.x + dx * inv * speed * dt, nz = m.z + dz * inv * speed * dt;
      if (this.arena) { const r = Math.hypot(nx, nz); if (r < 20) { m.x = nx; m.z = nz; } }
      else if (this.dungeon) { m.x = clamp(nx, -17.5, 17.5); m.z = clamp(nz, -33.5, 35); }
      else {
        // Leash to home range; never step inside a town safe zone (the monster stops at the ring boundary).
        const hx = nx - m.homeX, hz = nz - m.homeZ;
        if (hx * hx + hz * hz < 70 * 70 && monsterMayStep(nx, nz, TOWN_FLATS)) { m.x = nx; m.z = nz; }
      }
      m.yaw = Math.atan2(dx, dz);
    } else {
      m.wanderT -= dt;
      if (m.wanderT <= 0) { m.wanderT = 3 + Math.random() * 5; m.wanderA = Math.random() * Math.PI * 2; }
      m.yaw = m.wanderA;
    }
    m.y = inInst ? 0 : this.world.surfaceY(m.x, m.z);
    m.group.position.set(m.x, m.y + (m.refs?.floats ? 0 : 0), m.z);
    m.group.rotation.y = m.yaw;
    // Organic creature animation: breathing idle, diagonal gait walk/run, windup-slam-recover attack, raised-hands cast,
    // flinch on hit, jaw and wing motion. Runs on half the frames per mob when far away to stay cheap.
    const an = m.refs;
    if (an && d < 80 && ((this.frameNo + m.stagger) & 1) === 0) {
      const run = moving ? 1 : 0;
      const ph = time * (moving ? 7.2 : 1.7) + m.stagger * 1.7;
      const sw = Math.sin(ph) * 0.62 * run;
      const breath = Math.sin(time * 2.1 + m.stagger) * 0.02;
      const gait = (k: number, n: number): number => n === 4 ? ((k === 0 || k === 3) ? 1 : -1) : n === 6 ? ((k % 2 === 0) ? 1 : -1) * (k < 2 ? 1 : k < 4 ? -0.85 : 1) : (k % 2 === 0 ? 1 : -1);
      for (let k = 0; k < an.legs.length; k++) {
        const g2 = gait(k, an.legs.length);
        an.legs[k].rotation.x = sw * g2 + (run ? 0 : breath * 0.3);
        an.legs[k].rotation.z = (run ? 0.03 * g2 * Math.cos(ph) : 0);
      }
      // Attack: windup raise, fast slam through the active window, ease back (shared with the hero phase model).
      const mobSwing = m.attackAnim >= 0 ? mobSwingAngle(m.attackAnim) * (m.sizeScale > 1.4 ? 0.85 : 1) : 0;
      const atkProg = m.attackAnim >= 0 ? Math.sin(Math.min(1, m.attackAnim / 0.7) * Math.PI) : 0;
      const castProg = m.castAnim >= 0 ? Math.sin(Math.min(1, m.castAnim) * Math.PI) : 0;
      for (let k = 0; k < an.arms.length; k++) {
        const g2 = an.arms.length === 2 ? (k === 0 ? 1 : -1) : 1;
        const arm = an.arms[k];
        arm.rotation.x = -sw * g2 * 0.8 + mobSwing * (an.weapon && k === 1 ? 1 : 0.72) - castProg * (an.weapon && k === 1 ? 1.15 : 1.55);
        arm.rotation.z = (k === 0 ? 1 : -1) * (castProg * 0.5 + (run ? 0.08 : 0.04 + breath));
      }
      const flap = moving ? 0.5 : 0.22;
      for (let k = 0; k < an.wings.length; k++) an.wings[k].rotation.z = (k % 2 === 0 ? 1 : -1) * (Math.sin(time * 6 + k) * flap + 0.2 + castProg * 0.35);
      if (an.tail) {
        an.tail.rotation.y = Math.sin(time * 3 + m.stagger) * (an.floats ? 0.3 : 0.38) + sw * 0.25;
        an.tail.rotation.x = Math.sin(time * 2.4 + m.stagger + 1) * 0.12 - atkProg * 0.18;
      }
      if (an.head) {
        an.head.rotation.x = Math.sin(time * 1.9 + m.stagger) * 0.04 - atkProg * 0.16 + castProg * 0.2 + (run ? 0.06 : 0);
        an.head.rotation.y = Math.sin(time * 1.3 + m.stagger * 2) * 0.09;
      }
      if (an.jaw) {
        const open = Math.max(atkProg * 0.55, castProg * 0.7, m.hitT > 0 ? 0.35 : 0.04 + Math.max(0, Math.sin(time * 1.7 + m.stagger)) * 0.05);
        an.jaw.rotation.x = open;
      }
      if (an.body) {
        an.body.rotation.x = (run ? 0.08 : 0) + breath - mobSwing * 0.1 - castProg * 0.12 + (m.hitT > 0 ? -0.18 * (m.hitT / 0.18) : 0);
        an.body.rotation.z = sw * 0.06 + (an.legs.length === 0 ? Math.sin(time * 1.8 + m.stagger) * 0.06 : 0);
        an.body.position.y = (run ? Math.abs(Math.sin(ph)) * 0.07 : breath * 0.8) + castProg * 0.16;
        an.body.rotation.y = Math.sin(time * 1.4 + m.stagger) * 0.03;
      }
      if (an.floats) m.group.position.y = m.y + an.floatBase + Math.sin(time * 2 + m.stagger) * 0.22 + castProg * 0.25;
    }
    if (m.attackAnim >= 0) { m.attackAnim += this.animDt / MOB_ATTACK_DUR; if (m.attackAnim >= 1) m.attackAnim = -1; }
    if (m.castAnim >= 0) { m.castAnim += this.animDt / CAST_DUR; if (m.castAnim >= 1) m.castAnim = -1; }
    if (m.special?.kind === 'holiday') {
      // Weak point glow: dim by default, bright and pulsing while it is open.
      if ((m.exposed ?? 0) > 0) m.exposed = Math.max(0, (m.exposed ?? 0) - dt);
      const wm = (m.weakMesh as THREE.Mesh | null | undefined)?.material as THREE.MeshStandardMaterial | undefined;
      if (wm) wm.emissiveIntensity = (m.exposed ?? 0) > 0 ? 2.6 + Math.sin(time * 14) * 1.1 : 0.8;
    }
    if (!m.aggro) return;
    // Staggered combat decisions.
    m.aiTimer -= dt;
    if (m.aiTimer > 0) return;
    m.aiTimer = 0.22 + (m.stagger % 5) * 0.03;
    // Boss phase and enrage at 30% for world bosses.
          if (m.kind === 'worldboss' && !m.enraged && m.hp < m.maxHp * 0.3) { m.enraged = true; m.phase = 3; this.ui?.toast(`${m.name} is enraged!`, 'warn'); this.effects.ring(m.x, m.y, m.z, 0xff5a2a, 12, 0.8); this.effects.addShake(0.5); }
    // Abilities.
    for (let k = 0; k < m.abilities.length; k++) {
      const ab = m.abilities[k]; if (m.abilityCd[k] > 0) continue;
      const reach = ab.kind === 'ring' || ab.kind === 'aoe' ? ab.radius + 1.5 : ab.kind === 'line' ? ab.range + 2 : Math.max(ab.range, ab.radius, 4) + 2;
      if (d > reach) continue;
      m.abilityCd[k] = ab.cd;
      m.castAnim = 0;
      this.effects.playSkill(ab.kind, ab.vfx, m.x, m.y, m.z, m.yaw, ab.range, ab.radius, ab.color, 0xffffff);
      // Boss slam: double shockwave, dust and snow kicked up, heavy camera shake. The impact beat lands on the cast's
      // contact frame with a finisher hit-stop.
      if ((m.kind === 'dungeonboss' || m.kind === 'worldboss') && (ab.kind === 'ring' || ab.kind === 'aoe')) {
        const sr = Math.max(5.5, (ab.radius || 5) * 1.15);
        const slamColor = ab.color;
        this.scheduleImpact(contactTime(CAST_DUR, CAST_PHASES), () => {
          if (m.dead) return;
          this.effects.shockwave(m.x, m.y, m.z, slamColor, sr, 0.8, 0, 0.75, 0xffffff, true);
          this.effects.shockwave(m.x, m.y, m.z, 0xffffff, sr * 0.58, 0.55, 0.08, 0.35, slamColor, false);
          this.effects.dust(m.x, m.y, m.z, 0xb4a894, 14, Math.max(1.4, sr * 0.35));
          this.effects.snowPuff(m.x, m.y, m.z, 8, Math.max(1.2, sr * 0.4));
          this.effects.addShake(0.8);
          this.hitStop = Math.max(this.hitStop, HITSTOP.finisher);
        });
      }
      // Holiday boss: every big attack leaves the weak point open for a few seconds.
      if (m.special?.kind === 'holiday' && !((m.exposed ?? 0) > 0)) {
        const hb = m.special.def; m.exposed = WEAK_OPEN_SECONDS;
        this.effects.ring(m.x, m.y + 1.2, m.z, hb.palette[1], 5.2, 0.85);
        this.ui?.toast(`${hb.weak.name} is open! Strike it for ${hb.weak.mult}x damage!`, 'good');
      }
      if (ab.kind === 'ring' || ab.kind === 'aoe') { if (d <= ab.radius + 1.2) this.mobAbilityDamage(m, ab.pct, ab.name); }
      else if (ab.kind === 'line' || ab.kind === 'cone') { if (d <= reach) this.mobAbilityDamage(m, ab.pct, ab.name); }
      else if (d <= Math.max(ab.range, 4) + 1.5) this.mobAbilityDamage(m, ab.pct, ab.name);
      return;
    }
    // Basic attack: windup in the windup phase, damage and slash VFX on the contact frame.
    if (d <= 2.7 + m.radius && m.attackCd <= 0) {
      m.attackCd = 1.55 + (m.stagger % 3) * 0.12;
      m.attackAnim = 0;
      const sx = m.x + Math.sin(m.yaw) * 1.2, sz = m.z + Math.cos(m.yaw) * 1.2, sy = m.y, syaw = m.yaw, scol = m.abilities[0]?.color ?? 0xffffff;
      this.scheduleImpact(contactTime(MOB_ATTACK_DUR, ATTACK_PHASES), () => {
        if (m.dead || Math.hypot(m.x - this.pos.x, m.z - this.pos.z) > 6) return;
        if (!inInst && !openWorldEngageAllowed(this.pos.x, this.pos.z, m.x, m.z, TOWN_FLATS)) return;
        this.effects.slash(sx, sy, sz, syaw, scol, 3, 2.2, 0.28);
        this.mobAbilityDamage(m, 0.85, 'strike');
        this.hitStop = Math.max(this.hitStop, HITSTOP.light * 0.75);
      });
    }
    void time; void idx; void list;
  }
  private frameNo = 0;
  private updateArenaBot(m: Mob, dt: number, time: number): void {
    if (!this.arena) return;
    if (m.attackCd > 0) m.attackCd -= dt;
    for (let k = 0; k < m.abilityCd.length; k++) if (m.abilityCd[k] > 0) m.abilityCd[k] -= dt;
    const am = m as any;
    const tx = this.arena.pvp && am.tx !== undefined ? am.tx : this.pos.x;
    const tz = this.arena.pvp && am.tz !== undefined ? am.tz : this.pos.z;
    const dx = tx - m.x, dz = tz - m.z; const d = Math.hypot(dx, dz);
    const moving = d > 2.5;
    if (!this.arena.pvp && !this.arena.over && d > 2.2) {
      const step = Math.min(d - 2.0, 5.4 * dt); m.x += dx / d * step; m.z += dz / d * step;
    } else if (this.arena.pvp) {
      m.x = lerp(m.x, tx, Math.min(1, dt * 10)); m.z = lerp(m.z, tz, Math.min(1, dt * 10));
    }
    if (d > 0.2) m.yaw = Math.atan2(dx, dz);
    m.group.position.set(m.x, 0, m.z);
    m.group.rotation.y = m.yaw;
    this.arena.botRig.update(this.animDt, this.animTime, { state: moving ? 'run' : 'idle', move: moving ? 1 : 0, attack: m.attackAnim, cast: m.castAnim, variant: swingVariant(m.stagger) });
    if (m.attackAnim >= 0) { m.attackAnim += this.animDt / MOB_ATTACK_DUR; if (m.attackAnim >= 1) m.attackAnim = -1; }
    if (m.castAnim >= 0) { m.castAnim += this.animDt / CAST_DUR; if (m.castAnim >= 1) m.castAnim = -1; }
    if (this.arena.over || this.arena.pvp) return;
    m.aiTimer -= dt; if (m.aiTimer > 0) return; m.aiTimer = 0.25;
    for (let k = 0; k < m.abilities.length; k++) {
      const ab = m.abilities[k]; if (m.abilityCd[k] > 0) continue;
      const reach = ab.kind === 'ring' || ab.kind === 'aoe' ? ab.radius + 2 : 4.5 + 1.5;
      if (d > reach) continue;
      m.abilityCd[k] = ab.cd; m.castAnim = 0;
      this.effects.playSkill(ab.kind, ab.vfx, m.x, m.y, m.z, m.yaw, ab.range, ab.radius, ab.color, 0xffffff);
      if (ab.kind !== 'ring' && ab.kind !== 'aoe' || d <= ab.radius + 1.5) this.mobAbilityDamage(m, ab.pct, ab.name);
      return;
    }
    if (d <= 3.2 && m.attackCd <= 0) {
      m.attackCd = 1.5; m.attackAnim = 0;
      const sx = m.x + Math.sin(m.yaw) * 1.2, sz = m.z + Math.cos(m.yaw) * 1.2, syaw = m.yaw;
      this.scheduleImpact(contactTime(MOB_ATTACK_DUR, ATTACK_PHASES), () => {
        if (this.arena?.bot !== m || m.dead || this.arena.over) return;
        this.effects.slash(sx, 0, sz, syaw, 0xffc23a, 3, 2.4, 0.28);
        this.mobAbilityDamage(m, 0.9, 'strike');
      });
    }
  }

  // ============================================================ INTERACTION / PROMPTS
  /** Prompt target for one NPC (shared by the prompt and the tap / click pick). */
  private npcTarget(npc: { name: string; type: string; townId: string }): InteractTarget {
    return { type: 'npc', label: `Talk to ${npc.name}`, npcType: npc.type, npcName: npc.name, townId: npc.townId };
  }
  /** Prompt target for one teleport crystal (shared by the prompt and the tap / click pick). */
  private crystalTarget(townId: string): InteractTarget {
    return { type: 'crystal', label: 'Use Teleport Crystal', townId };
  }
  private updateInteraction(): void {
    let target: InteractTarget | null = null;
    if (!this.paused) {
      if (this.dungeon) {
        const ex = this.dungeon.rt.exitPos; const dx = ex.x - this.pos.x, dz = ex.z - this.pos.z;
        if (dx * dx + dz * dz < 5.5 * 5.5) target = { type: 'exit', label: 'Leave Dungeon' };
      } else if (!this.arena) {
        const crystal = this.world.nearestCrystal(this.pos.x, this.pos.z, COURT_PROPS.teleportCrystal.interactRadius);
        if (crystal) target = this.crystalTarget(crystal.townId);
        if (!target) {
          const npc = this.world.nearestNpc(this.pos.x, this.pos.z, NPC_TALK_RANGE);
          if (npc) target = this.npcTarget(npc);
          if (!target) {
            const portal = this.world.nearestPortal(this.pos.x, this.pos.z, 5.5);
            if (portal) target = { type: 'portal', label: `Enter ${portal.name}`, portal: portal.def };
          }
        }
      }
    }
    this.interactTarget = target;
    const txt = target ? target.label : null;
    if (txt !== this.promptShown) { this.promptShown = txt; this.ui?.prompt(txt); }
  }
  interact(): void {
    const t = this.interactTarget; if (!t) return;
    if (t.type === 'exit') { this.exitDungeon(); return; }
    if (t.type === 'crystal') { this.ui?.openService('teleport', 'Teleport Crystal', ''); return; }
    if (t.type === 'portal' && t.portal) { this.ui?.openDungeonPortal(t.portal); return; }
    if (t.type === 'npc' && t.npcType) {
      if (t.npcType === 'job') this.openJobMaster(t.npcName ?? 'Job Master');
      this.ui?.openService(t.npcType, t.npcName ?? '', t.townId ?? '');
    }
  }
  closeService(): void { this.leaveJobMaster(); this.ui?.panelDirty(); }
  /** World Map fast travel: same continent only. A town on another continent is refused with the crystal message. */
  travelToTown(townId: string): { ok: boolean; message: string } {
    const t = this.content.townsById.get(townId); if (!t) return { ok: false, message: 'Unknown town.' };
    const refusal = fastTravelRefusal(this.continentId, t.continent, this.save.visitedTowns.includes(townId));
    if (refusal) return { ok: false, message: refusal };
    if (this.arena) return { ok: false, message: 'You cannot fast travel from the arena.' };
    if (this.inCombat) return { ok: false, message: 'You cannot fast travel in combat.' };
    const arrival = this.world.townArrival(t.id);
    this.yaw = 0; this.camYaw = 0;
    this.teleport(arrival ? arrival.x : t.x, arrival ? arrival.z : t.z + 34, t.continent);
    this.audio.play('portal');
    return { ok: true, message: `Travelled to ${t.name}.` };
  }
  /** Citadel crystal travel: opens all nine crystals and lands the hero beside the chosen one. This is the only
   *  route across continent zones; it keeps its rules (not in combat, not in a dungeon, not in the arena). */
  teleportToCrystal(townId: string): { ok: boolean; message: string } {
    const t = this.content.townsById.get(townId);
    if (!t || !t.capital) return { ok: false, message: 'Unknown citadel crystal.' };
    if (this.arena) return { ok: false, message: 'You cannot use a teleport crystal from the arena.' };
    if (this.dungeon) return { ok: false, message: 'You cannot use a teleport crystal in a dungeon.' };
    if (this.inCombat) return { ok: false, message: 'You cannot use a teleport crystal in combat.' };
    const arrival = this.world.crystalArrival(t.id);
    if (!arrival) return { ok: false, message: 'That citadel crystal is not lit.' };
    if (!this.save.visitedTowns.includes(t.id)) this.save.visitedTowns.push(t.id);
    this.yaw = arrival.yaw; this.camYaw = arrival.yaw;
    this.teleport(arrival.x, arrival.z, t.continent);
    this.audio.play('portal');
    return { ok: true, message: `The crystal carries you to ${t.name}.` };
  }
  buyGuildhouse(): { ok: boolean; message: string } {
    if (this.save.guildhouse.owned) return { ok: false, message: 'You already own a guildhouse.' };
    const town = this.content.towns.find((t) => t.capital && t.continent === this.continentId);
    const cost = 50000n;
    if (!town) return { ok: false, message: 'No capital found.' };
    if (this.getCoins() < cost) return { ok: false, message: `A guildhouse deed costs ${formatCoins(cost)} Omega Coins.` };
    this.setCoins(this.getCoins() - cost);
    this.save.guildhouse = { owned: true, tier: 1, townId: town.id, furniture: [] };
    this.world.setOwnedTown(town.id);
    this.audio.play('success'); this.saveSoon();
    return { ok: true, message: `You now own a guildhouse in ${town.name}. Open your guildhouse from the Guildhouse Steward.` };
  }
  upgradeGuildhouse(): { ok: boolean; message: string } {
    const gh = this.save.guildhouse; if (!gh.owned) return { ok: false, message: 'Buy a deed first.' };
    if (gh.tier >= 3) return { ok: false, message: 'Your guildhouse is already at the largest size.' };
    const cost = gh.tier === 1 ? 75000n : 150000n;
    if (this.getCoins() < cost) return { ok: false, message: `Upgrade costs ${formatCoins(cost)} Omega Coins.` };
    this.setCoins(this.getCoins() - cost); gh.tier++; this.audio.play('success'); this.saveSoon();
    return { ok: true, message: `Guildhouse upgraded to size ${gh.tier}.` };
  }
  addFurniture(id: string): { ok: boolean; message: string } {
    const gh = this.save.guildhouse; if (!gh.owned) return { ok: false, message: 'Buy a guildhouse deed first from a Guildhouse Steward in a capital.' };
    const price = FURNITURE.find((f) => f.id === id)?.price; if (!price) return { ok: false, message: 'Unknown furniture.' };
    const limit = 6 + gh.tier * 8;
    if (gh.furniture.length >= limit) return { ok: false, message: 'No room for more furniture. Upgrade the guildhouse first.' };
    if (this.getCoins() < BigInt(price)) return { ok: false, message: 'Not enough Omega Coins.' };
    this.setCoins(this.getCoins() - BigInt(price));
    const used = gh.furniture.length;
    const gx = ((used % 5) - 2) * 2.2, gz = (Math.floor(used / 5) % 4 - 1.5) * 2.2;
    gh.furniture.push({ id, x: gx, z: gz, rot: (used % 4) * Math.PI / 2 });
    this.audio.play('coin'); this.saveSoon();
    return { ok: true, message: `Placed ${FURNITURE.find((f) => f.id === id)!.name} in your guildhouse.` };
  }
  removeFurniture(index: number): void {
    const gh = this.save.guildhouse; if (index < 0 || index >= gh.furniture.length) return;
    gh.furniture.splice(index, 1); this.saveSoon(); this.audio.play('ui');
  }
  perfHud(): PerfMetrics { return this.metrics; }

  // ============================================================ MAIN UPDATE
  update(dt: number, time: number, frameNo: number): void {
    if (!this.started) return;
    this.time = time; this.frameNo = frameNo;
    this.metrics.frameMs = dt * 1000;
    this.world.update(dt, time, this.pos.x, this.pos.y, this.pos.z, this.continentId);
    this.metrics.chunks = this.world.ready ? 1 : 0;
    // Input actions (keyboard shortcuts for gameplay; UI shortcuts are handled by UI).
    if (this.input.enabled && !this.paused) {
      // Left click / tap: attack the monster under the cursor or walk to the clicked ground point.
      if (this.input.attackPressed) {
        if (this.input.clickX >= 0) this.handleClick(this.input.clickX, this.input.clickY); else this.basicAttack();
      }
      // Right mouse held (PC) or attack button held (mobile): keep swinging while a target is near.
      if (this.input.attackHeld && this.atkCd <= 0) this.basicAttack();
      if (this.input.keyPressed('Space')) this.dodge();
      if (this.input.keyPressed('KeyE')) this.interact();
      if (this.input.keyPressed('KeyR')) this.toggleMount();
      if (this.input.keyPressed('Digit1')) this.useSkill(0);
      if (this.input.keyPressed('Digit2')) this.useSkill(1);
      if (this.input.keyPressed('Digit3')) this.useSkill(2);
      if (this.input.keyPressed('Digit4')) this.useSkill(3);
      if (this.input.keyPressed('Digit5')) this.useSkill(4);
      if (this.input.keyPressed('Digit6')) this.useSkill(5);
      if (this.input.keyPressed('KeyH')) { const p = this.save.inventory.find((i) => i.baseId === 'potion_health'); if (p) { const r = this.useItem(p.uid); if (r.ok) this.ui?.toast(r.message, 'good'); } }
    }
    // Hit stop freezes only the animation clocks (attack pose and victim reaction).
    let sdt = dt;
    const sm = this.slowMo.step(dt);
    if (this.hitStop > 0) this.hitStop = Math.max(0, this.hitStop - dt);
    else if (sm < 1) sdt = dt * sm;
    this.animDt = this.hitStop > 0 ? 0 : sdt;
    this.animTime += this.animDt;
    this.lastDt = dt;
    // Queued spell impact beats (delayed visuals only; damage is already applied).
    for (let i = this.pendingFx.length - 1; i >= 0; i--) {
      const fx = this.pendingFx[i]; fx.t -= dt;
      if (fx.t <= 0) { fx.fn(); this.pendingFx.splice(i, 1); }
    }
    // Tick player + camera first, then world entities.
    this.updatePlayer(sdt, time);
    if (this.rig) this.rig.root.visible = !this.gmInvisible;
    if (this.arena) (this.arena as any).timeLeft -= sdt;
    // Dungeon trigger: boss aggro when close, exit portal.
    if (this.dungeon) {
      this.dungeon.rt.update(sdt, time);
      const boss = this.dungeon.boss;
      if (boss && !boss.dead) {
        const dx = boss.x - this.pos.x, dz = boss.z - this.pos.z;
        if (dx * dx + dz * dz < 700 && !boss.aggro) { boss.aggro = true; this.startBossIntro(boss); }
      }
    }
    if (!this.paused) this.updateMobs(sdt, time);
    if (!this.paused) {
      this.updatePetAndSummon(sdt, time);
      this.updatePartyAllies(sdt, time);
      this.updateDrops(sdt, time);
      this.updateRemotePlayers(sdt, time);
    }
    this.effects.update(sdt);
    this.updateCamera(dt, time);

    // Spawn more open-world monsters.
    if (!this.paused && !this.dungeon && !this.arena) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawnTimer = 1.4;
        let regular = 0, bosses = 0;
        for (const m of this.openMobs) { if (m.dead) continue; if (m.kind === 'monster') regular++; else bosses++; }
        this.spawnHuntingGroundPacks();
        if (regular < 9) this.spawnOneMonster(false);
        // Respawn world bosses whose timer ran out while online.
        const wantBosses = this.content.worldBossesByContinent[this.continentId].length + (holidayBossForEvent(this.holidayNow()?.id) ? 1 : 0);
        if (this.activeBosses.size < wantBosses) this.spawnWorldBosses();
        void this.refreshHoliday(false);
        void bosses;
      }
    }
    // Interaction prompt + quests visits (low frequency).
    this.trackTimer -= dt;
    if (this.trackTimer <= 0) {
      this.trackTimer = 0.15;
      this.updateInteraction();
      this.visitedTimer -= 0.15;
      if (this.visitedTimer <= 0) { this.visitedTimer = 0.5; if (!this.dungeon && !this.arena) this.checkVisits(); }
      this.ui?.hudDirty();
      this.applyTrialExpiry();
      // Network state heartbeat.
      this.netStateT += dt;
      if (this.networkConnected && this.frameNo % 6 === 0) {
        this.onNetworkSend?.({ t: 'state', x: Math.round(this.pos.x * 10) / 10, z: Math.round(this.pos.z * 10) / 10, yaw: Math.round(this.yaw * 100) / 100, continent: this.continentId, hp: Math.round(this.hp), maxHp: Math.round(this.stats.maxHp), inDungeon: !!this.dungeon || !!this.arena, mounted: this.mountOn, tp: this.netTp, inCitadel: this.inCitadel }); this.netTp = false;
      }
    }
    // Autosave.
    this.saveTimer -= dt;
    if (this.saveTimer <= 0) { this.saveTimer = this.saveDirty ? 2 : 30; if (this.saveDirty) this.persist(); }
    // Fashion faint sparkles (modest).
    if (this.save.activeFashion && this.hasFashion(this.save.activeFashion)) {
      this.fashionSparkleT -= dt;
      if (this.fashionSparkleT <= 0) {
        this.fashionSparkleT = 0.55;
        const f = findFashion(this.save.activeFashion);
        if (f) this.effects.burst(this.pos.x + (Math.random() - 0.5) * 0.9, this.pos.y + 0.8 + Math.random() * 1.2, this.pos.z + (Math.random() - 0.5) * 0.9, f.colors.glow, 2, 0.35, 0.22, 0.9, 0.9, -0.4);
      }
    }
    // Cheap ambient motes that always drift near the hero (one particle at a time, slower on low).
    if (!this.paused) this.effects.ambient(this.pos.x, this.pos.y, this.pos.z, this.inCombat ? 0xffc98a : 0xd6e6ff, dt);
  }

  /** Samples the live weapon socket each frame during a blade swing and feeds the trail ribbon. */
  private updateBladeTrail(): void {
    const rig = this.rig;
    const kind = rig.weaponKind;
    const blade = kind === 'vow' || kind === 'twin' || kind === 'sunblade';
    // No blade swoosh from an empty hand: the trail follows the drawn weapon, so Hide Gear and an empty weapon slot suppress it too.
    const swinging = !rig.ranged && blade && rig.gearVisible && rig.weaponEquipped && !this.mountOn && this.attackAnim >= 0 && inActive(this.attackAnim, this.attackPhases);
    if (!swinging) { this.effects.bladeSwing(false, 0); return; }
    rig.weapon.updateWorldMatrix(true, false);
    const span = bladeTrailSpan(kind);
    this.trailV0.set(0.02, span.base, 0).applyMatrix4(rig.weapon.matrixWorld);
    this.trailV1.set(0.02, span.tip, 0).applyMatrix4(rig.weapon.matrixWorld);
    this.effects.bladeSwing(true, this.trailColor, this.trailV0.x, this.trailV0.y, this.trailV0.z, this.trailV1.x, this.trailV1.y, this.trailV1.z);
  }

  render(): void {
    this.renderer.setActiveScene(this.activeScene);
    // White damage vignette during the dodge window; night tint from the world sky.
    this.fadeOut = Math.max(0, this.fadeOut - this.lastDt * 2);
    this.renderer.setGrade(this.world ? this.world.night : 0, this.fadeOut, this.dodgeT > 0 ? 0.06 : 0);
    this.renderer.render(this.lastDt);
  }
}

export const FURNITURE: { id: string; name: string; price: number; icon: string }[] = [
  { id: 'furn_table', name: 'Oaken Long Table', price: 1200, icon: '🪵' },
  { id: 'furn_chair', name: 'Carved High Chair', price: 500, icon: '🪑' },
  { id: 'furn_banner', name: 'Golden Wolf Banner', price: 1500, icon: '🚩' },
  { id: 'furn_chest', name: 'Runebound Chest', price: 2200, icon: '🧰' },
  { id: 'furn_brazier', name: 'Everburning Brazier', price: 1800, icon: '🔥' },
  { id: 'furn_rug', name: 'Fjordwool Rug', price: 900, icon: '🧶' },
  { id: 'furn_throne', name: 'Gilded Jarl Throne', price: 6000, icon: '👑' },
  { id: 'furn_armor', name: 'Display Armor Stand', price: 3200, icon: '🛡' },
  { id: 'furn_chandelier', name: 'Starlight Chandelier', price: 4500, icon: '💡' },
  { id: 'furn_trophy', name: 'World Boss Trophy', price: 5200, icon: '🏆' },
  { id: 'furn_bookshelf', name: 'Saga Bookshelf', price: 2000, icon: '📚' },
  { id: 'furn_crystal', name: 'Aether Crystal Lamp', price: 2800, icon: '🔮' }
];

function bits(scale: number): string { return String(Math.round(scale * 100)); }
function smoothAngle(a: number, b: number, t: number): number {
  let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
void smoothAngle; void EMPTY_ATTRS; void LEVEL_CAP; void REBIRTH_LEVEL; void GEAR_MAX; void ACC_MAX; void isAccessorySlot; void slotAccepts; void GEAR_STONES; void ACC_STONES; void _v3; void PETS; void MOUNTS; void FASHION_SETS; void xpToNext; void xpForLevel;
