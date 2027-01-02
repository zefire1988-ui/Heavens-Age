// Lazy-loaded menu panels: hero sheet, skills, quests, world map, forge, shops, bank, job master, guildhouse, arena, premium shop and settings.
import * as THREE from 'three';
import type { Game } from '../core/game';
import { FURNITURE } from '../core/game';
import type { UI } from './ui';
import { escapeHtml, formatNum, SLOT_ORDER } from './ui';
import { HeroRig } from '../entities/rig';
import type { DungeonDef, ItemBase, ItemInstance, Slot, WorldBossDef } from '../../shared/types';
import {
  ATTR_INFO, GEAR_STONES, ACC_STONES, K_SCROLL, V_SCROLL, JOB_LINES, JOB_LEVELS, levelFromXp, REBIRTH_LEVEL, REBIRTH_STAT_BONUS, REBIRTH_XP_BONUS,
  CONTINENTS, continentCenter, ITEM_AMP_MS, OMEGA_PER_DIAMOND, type AttrBlock, jobLine, jobFor, LEVEL_CAP
, INVENTORY_SIZE , BANK_SIZE , STONE_SHOP_IDS , TRIAL_RENEW_PRICE } from '../../shared/constants';
import { formatCoins, RARITY_COLORS, itemStatValue, isAccessorySlot } from '../../shared/formulas';
import { PETS, MOUNTS, findPet, findMount } from '../../shared/pets';
import { eventDatesLabel } from '../../shared/events';
import { holidayBossForEvent } from '../../shared/holidayBosses';
import { HUD_SCALE_LABEL, type HudScaleName } from '../../shared/hudScale';
import { FASHION_SETS, findFashion } from '../../shared/fashion';
import { skillsFor, BASIC_ATTACKS } from '../../shared/jobs';
import { nextJobChangeInfo, canRestatNow, spentAttrPoints } from '../systems/progression';
import { findInstance, countItem, countCarried } from '../systems/inventory';
import { api } from '../net/account';
import { huntingGroundsForContinent, roadPlans } from '../core/wilds';
import { safeZoneRadius } from '../core/spawnRules';
import { drawContinentMap } from './mapShape';
import { subBiomesForContinent } from '../../shared/biomes';
import type { QuestDef } from '../../shared/types';
import { COLLECTION_ENTRIES, collectionEntry, type CollectionEntry, type CollectionGroup } from '../../shared/collectionCatalog';
import { CollectionStage } from '../core/collectionStage';
import type { GearLookSlot } from '../../shared/armorSets';
import { ZONE_RULE_LINE, OTHER_CONTINENT_TRAVEL_MESSAGE } from '../../shared/continentZones';

// ------------------------------------------------------------------ Forge 3D preview (rendered with the main WebGL renderer into a render target)
class ForgePreview {
  private target: THREE.WebGLRenderTarget;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private root = new THREE.Group();
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private pixels: Uint8Array;
  private img: ImageData | null = null;
  private w = 360; private h = 330;
  private raf = 0; private last = 0; private spin = 0; private failed = false;
  private mat: THREE.MeshStandardMaterial;
  private gemMat: THREE.MeshStandardMaterial;
  private itemGroup = new THREE.Group();
  private animT = 0;
  constructor(private renderer: Game['renderer']) {
    this.target = new THREE.WebGLRenderTarget(this.w, this.h, { depthBuffer: true });
    this.target.texture.colorSpace = THREE.SRGBColorSpace;
    this.camera = new THREE.PerspectiveCamera(34, this.w / this.h, 0.1, 30);
    this.camera.position.set(0, 1.55, 4.2); this.camera.lookAt(0, 0.85, 0);
    this.scene.background = new THREE.Color(0x140a08);
    this.scene.fog = new THREE.Fog(0x140a08, 5.5, 11);
    const hemi = new THREE.HemisphereLight(0xffd0a0, 0x201010, 1.0); this.scene.add(hemi);
    const key = new THREE.PointLight(0xff8a3a, 42, 14, 2); key.position.set(-1.6, 2.2, 2.2); this.scene.add(key);
    const rim = new THREE.PointLight(0xffe8c0, 26, 14, 2); rim.position.set(1.8, 2.6, -1.4); this.scene.add(rim);
    const under = new THREE.PointLight(0xff5a1a, 22, 8, 2); under.position.set(0, 0.25, 1.2); this.scene.add(under);
    const baseMat = new THREE.MeshStandardMaterial({ color: 0x2c2622, roughness: 0.82, metalness: 0.35 });
    const anvil = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.15, 0.34, 28), baseMat); anvil.position.y = 0.17; anvil.receiveShadow = false; this.root.add(anvil);
    const anvilTop = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.16, 0.7), new THREE.MeshStandardMaterial({ color: 0x4a4038, roughness: 0.5, metalness: 0.7 })); anvilTop.position.y = 0.42; this.root.add(anvilTop);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.08, 0.035, 8, 48), new THREE.MeshBasicMaterial({ color: 0xffa040 })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.05; this.root.add(ring);
    this.mat = new THREE.MeshStandardMaterial({ color: 0xffc83a, roughness: 0.24, metalness: 0.95, emissive: 0x6a3c08, emissiveIntensity: 0.45 });
    this.gemMat = new THREE.MeshStandardMaterial({ color: 0xff3a2a, roughness: 0.15, metalness: 0.4, emissive: 0xff2a2a, emissiveIntensity: 1.2 });
    this.root.add(this.itemGroup);
    this.root.position.y = 0.5; this.scene.add(this.root);
    this.pixels = new Uint8Array(this.w * this.h * 4);
  }
  attach(canvas: HTMLCanvasElement): void {
    this.canvas = canvas; this.ctx = canvas.getContext('2d');
    try {
      if (!this.img) this.img = new ImageData(this.w, this.h);
      this.failed = false;
    } catch { this.failed = true; }
  }
  setItem(kind: string, colorHex: number, plus: number): void {
    while (this.itemGroup.children.length) { const c = this.itemGroup.children.pop()!; const m = c as THREE.Mesh; if (m.geometry) m.geometry.dispose(); }
    this.mat.color.setHex(colorHex); this.mat.emissive.setHex(colorHex).multiplyScalar(0.22);
    this.mat.emissiveIntensity = 0.35 + Math.min(1.4, plus * 0.11);
    if (kind === 'weapon') {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.85, 0.055), this.mat); blade.position.y = 0.95; this.itemGroup.add(blade);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.34, 4), this.mat); tip.position.y = 2.02; tip.rotation.y = Math.PI / 4; this.itemGroup.add(tip);
      const guardH = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.11, 0.12), this.mat); guardH.position.y = 0.03; this.itemGroup.add(guardH);
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.5, 10), new THREE.MeshStandardMaterial({ color: 0x3a2412, roughness: 0.8, metalness: 0.1 })); grip.position.y = -0.28; this.itemGroup.add(grip);
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), this.gemMat); gem.position.set(0, 0.03, 0.08); this.itemGroup.add(gem);
      this.itemGroup.position.y = -0.15;
    } else if (kind === 'armor') {
      const chest = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.95, 0.36), this.mat); chest.position.y = 0.62; this.itemGroup.add(chest);
      for (const sx of [-1, 1]) {
        const pauldron = new THREE.Mesh(new THREE.SphereGeometry(0.3, 18, 12), this.mat); pauldron.position.set(sx * 0.58, 1.06, 0); pauldron.scale.set(1.1, 0.8, 1.05); this.itemGroup.add(pauldron);
        const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.13, 0.62, 12), this.mat); arm.position.set(sx * 0.52, 0.46, 0); this.itemGroup.add(arm);
      }
      const emblem = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), this.gemMat); emblem.position.set(0, 0.68, 0.19); emblem.scale.set(1, 1.5, 0.5); this.itemGroup.add(emblem);
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 0.16, 16, 1, true), this.mat); collar.position.y = 1.14; this.itemGroup.add(collar);
      this.itemGroup.position.y = -0.12;
    } else {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.085, 14, 40), this.mat); band.rotation.x = Math.PI / 2.4; this.itemGroup.add(band);
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.17, 0), this.gemMat); gem.position.set(0, 0.42, 0.1); this.itemGroup.add(gem);
      this.itemGroup.position.y = 0.2;
    }
    this.itemGroup.rotation.set(0, 0, 0);
  }
  start(): void { if (this.raf) return; const loop = (t: number): void => { this.raf = requestAnimationFrame(loop); this.tick(t); }; this.raf = requestAnimationFrame(loop); }
  stop(): void { if (this.raf) cancelAnimationFrame(this.raf); this.raf = 0; }
  tick(t: number): void {
    if (this.failed || !this.ctx || !this.canvas) return;
    if (t - this.last < 50) return; this.last = t;
    this.spin += 0.016; this.animT += 0.016;
    this.itemGroup.rotation.y = this.spin * 0.9;
    this.itemGroup.position.y += Math.sin(t * 0.003) * 0.0006;
    this.root.rotation.y = Math.sin(this.spin * 0.4) * 0.12;
    try {
      this.renderer.renderToTarget(this.target, this.scene, this.camera);
      this.renderer.gl.readRenderTargetPixels(this.target, 0, 0, this.w, this.h, this.pixels);
      const img = this.img!; const dst = img.data; const row = this.w * 4;
      for (let y = 0; y < this.h; y++) {
        const src = (this.h - 1 - y) * row;
        dst.set(this.pixels.subarray(src, src + row), y * row);
      }
      // Force opaque output over the dark forge backdrop.
      for (let i = 3; i < dst.length; i += 4) dst[i] = 255;
      this.ctx.putImageData(img, 0, 0);
    } catch { this.failed = true; this.stop(); }
  }
}

// ------------------------------------------------------------------ Hero sheet 3D preview (same hero rig, high detail, dark cinematic stage)
class HeroPreview {
  private target: THREE.WebGLRenderTarget;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private rig: HeroRig | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private pixels: Uint8Array;
  private img: ImageData | null = null;
  private w = 380; private h = 470;
  private raf = 0; private last = 0; private t = 0; private failed = false;
  private rim: THREE.DirectionalLight;
  constructor(private renderer: Game['renderer']) {
    this.target = new THREE.WebGLRenderTarget(this.w, this.h, { depthBuffer: true });
    this.target.texture.colorSpace = THREE.SRGBColorSpace;
    this.camera = new THREE.PerspectiveCamera(31, this.w / this.h, 0.05, 40);
    this.camera.position.set(0.85, 1.66, 4.95); this.camera.lookAt(0, 1.28, 0);
    this.scene.background = new THREE.Color(0x070b16);
    this.scene.fog = new THREE.FogExp2(0x070b16, 0.04);
    const key = new THREE.DirectionalLight(0xffe2bc, 3.4); key.position.set(2.2, 3.4, 3.4); this.scene.add(key);
    this.rim = new THREE.DirectionalLight(0x74b6ff, 5.0); this.rim.position.set(-2.8, 2.9, -2.8); this.scene.add(this.rim);
    const gold = new THREE.DirectionalLight(0xffb066, 1.8); gold.position.set(2.6, 1.4, -2.6); this.scene.add(gold);
    this.scene.add(new THREE.HemisphereLight(0x8fb4ea, 0x1a1622, 0.42));
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 1.05, 0.16, 40), new THREE.MeshStandardMaterial({ color: 0x33506f, roughness: 0.32, metalness: 0.75 }));
    disc.position.y = -0.09; this.scene.add(disc);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.96, 0.02, 8, 48), new THREE.MeshBasicMaterial({ color: 0x9fd0ff }));
    ring.rotation.x = Math.PI / 2; this.scene.add(ring);
    // Night sky environment for metal reflections (Poly Haven, CC0).
    new THREE.TextureLoader().load((import.meta as any).env?.BASE_URL + 'hero/env_night.jpg', (tex) => {
      tex.mapping = THREE.EquirectangularReflectionMapping; tex.colorSpace = THREE.SRGBColorSpace;
      try { const pm = new THREE.PMREMGenerator(this.renderer.gl); const rt = pm.fromEquirectangular(tex); this.scene.environment = rt.texture; (this.scene as any).environmentIntensity = 0.9; pm.dispose(); } catch { /* lights only */ }
    }, undefined, () => { /* lights only */ });
    this.pixels = new Uint8Array(this.w * this.h * 4);
  }
  setHero(lineId: string | null, tier: number, fashion: any, swordId: string | null, armorId: string | null, weaponEquipped: boolean, gearShown: boolean, gearSlots: Record<GearLookSlot, boolean>, gearLooks: Record<GearLookSlot, string | null>, race?: string): void {
    if (this.rig) this.rig.root.removeFromParent();
    this.rig = new HeroRig(lineId, tier, fashion, { race });
    this.rig.setEquippedSword(swordId);
    this.rig.setWeaponEquipped(weaponEquipped);
    this.rig.setEquippedArmor(armorId);
    this.rig.setGearSlots(gearSlots, gearLooks);
    this.rig.setGearVisible(gearShown);
    this.rig.root.rotation.y = 0.12;
    this.rig.auraRing.visible = false;
    if (this.rig.auraGlow) this.rig.auraGlow.visible = false;
    this.scene.add(this.rig.root);
  }
  attach(canvas: HTMLCanvasElement): void {
    this.canvas = canvas; this.ctx = canvas.getContext('2d');
    try { if (!this.img) this.img = new ImageData(this.w, this.h); this.failed = false; } catch { this.failed = true; }
  }
  start(): void { if (this.raf) return; const loop = (t: number): void => { this.raf = requestAnimationFrame(loop); this.tick(t); }; this.raf = requestAnimationFrame(loop); }
  stop(): void { if (this.raf) cancelAnimationFrame(this.raf); this.raf = 0; }
  tick(t: number): void {
    if (this.failed || !this.ctx || !this.canvas || !this.rig) return;
    if (t - this.last < 50) return; const dt = Math.min(0.1, (t - this.last) / 1000 || 0.016); this.last = t; this.t += dt;
    // Slow turn with a pause toward the viewer, breathing and blinking from the rig itself.
    this.rig.root.rotation.y = 0.12 + Math.sin(this.t * 0.45) * 0.6;
    this.rig.update(dt, this.t, { state: 'idle', move: 0, attack: -1, cast: -1 });
    this.rim.intensity = 4.8 + Math.sin(this.t * 0.8) * 0.5;
    try {
      this.renderer.renderToTarget(this.target, this.scene, this.camera);
      this.renderer.gl.readRenderTargetPixels(this.target, 0, 0, this.w, this.h, this.pixels);
      const img = this.img!; const dst = img.data; const row = this.w * 4;
      for (let y = 0; y < this.h; y++) { const src = (this.h - 1 - y) * row; dst.set(this.pixels.subarray(src, src + row), y * row); }
      for (let i = 3; i < dst.length; i += 4) dst[i] = 255;
      this.ctx.putImageData(img, 0, 0);
    } catch { this.failed = true; this.stop(); }
  }
}

interface PanelModel { title: string; sub?: string; body: string; foot?: string; size?: '' | 'narrow' | 'wide'; }
type Tab = { id: string; label: string; render: () => PanelModel };
type DailyView = { id: string; title: string; desc: string; kind: string; target: string; count: number; xp: number; coins: number; progress: number; done: boolean; claimed: boolean };

export class Panels {
  private backdrop: HTMLDivElement;
  private kind: string | null = null;
  private data: any = null;
  private tab = '';
  private selectedUid: string | null = null;
  private selectedStone = 1;
  private selectedJob: string | null = null;
  private confirmRebirth = false;
  private forgeBusy = false;
  private forgeResult: { success: boolean; text: string } | null = null;
  private preview: ForgePreview | null = null;
  private heroPreview: HeroPreview | null = null;
  private heroPreviewKey = '';
  private previewKindKey = '';
  private timerA = 0; private timerB = 0;
  private mapCont = 0;
  private selectedShopId: string | null = null;
  private premiumProvider: 'polar' | 'demo' | null = null;
  private premiumError = '';
  private premiumQty = 1;
  private arenaQueued = false;
  private arenaNote = '';
  private tradeNote = '';
  private extra: { main: QuestDef[][]; side: QuestDef[] } | null = null;
  private extraLoading: Promise<void> | null = null;
  private daily: { day: string; daily: DailyView[]; guild: DailyView[]; bounty: DailyView[] } | null = null;
  private dailyLoading: Promise<void> | null = null;
  private holiday: any = null;
  private holidayLoading: Promise<void> | null = null;
  private mailServer: { id: number; from: string; subject: string; body: string; ts: number; read: boolean }[] | null = null;
  private mailLoading = false;
  private guildNote = '';
  private partyDungeonId: string | null = null;
  private partyInt = 0;
  private scrollTops = new Map<string, number>();
  // Armory panel: one snapshot stage on demand, the picked entry and a sequence guard for stale renders.
  private colStage: CollectionStage | null = null;
  private colGroup: CollectionGroup = 'armor';
  private colKey: string | null = null;
  private colSeq = 0;

  constructor(private ui: UI, private game: Game) {
    this.backdrop = document.createElement('div');
    this.backdrop.className = 'modal-backdrop hidden';
    this.backdrop.addEventListener('click', (e) => this.onClick(e));
    document.getElementById('ui-layer')!.appendChild(this.backdrop);
  }

  hide(): void {
    window.clearTimeout(this.timerA); window.clearTimeout(this.timerB); window.clearInterval(this.partyInt);
    if (this.kind === 'arena' && this.arenaQueued) { this.ui.onArenaCancelQueue?.(); }
    this.arenaQueued = false; this.forgeBusy = false; this.forgeResult = null;
    if (this.preview) this.preview.stop();
    if (this.heroPreview) this.heroPreview.stop();
    // Armory: cancel any loading snapshot and free the stage (render target and env map) on close.
    this.colSeq++;
    if (this.colStage) { this.colStage.stop(); this.colStage = null; }
    this.backdrop.classList.add('hidden');
    this.backdrop.innerHTML = '';
    this.kind = null; this.data = null; this.selectedShopId = null; this.confirmRebirth = false;
    this.premiumError = ''; this.arenaNote = '';
  }

  notifyArena(queued: boolean, note: string): void {
    this.arenaQueued = queued; this.arenaNote = note;
    if (this.kind === 'arena') this.render();
  }
  refreshPremiumConfig(): void {
    fetch('/api/premium/config').then((r) => r.json()).then((j) => {
      this.premiumProvider = j.provider === 'polar' ? 'polar' : 'demo';
      if (this.kind === 'premium') this.render();
    }).catch(() => { this.premiumProvider = 'demo'; });
  }

  open(kind: string, data?: any): void {
    window.clearTimeout(this.timerA); window.clearTimeout(this.timerB);
    this.kind = kind; this.data = data ?? null;
    this.tab = kind === 'premium' ? 'pet' : (data?.tab ?? (kind === 'quests' ? 'main' : kind === 'holiday' ? '' : ''));
    this.mailServer = null; this.mailLoading = false; this.guildNote = '';
    this.selectedUid = null; this.selectedStone = 1; this.selectedJob = null; this.confirmRebirth = false;
    this.forgeBusy = false; this.forgeResult = null; this.selectedShopId = null; this.premiumError = ''; this.arenaNote = '';
    this.arenaQueued = false; this.mapCont = this.game.continentId;
    this.backdrop.classList.remove('hidden');
    this.render();
    if (kind === 'premium' && this.premiumProvider === null) this.refreshPremiumConfig();
    if (kind === 'quests') { void this.loadQuestExtra().then(() => { if (this.kind === 'quests') this.render(); }); void this.loadDaily().then(() => { if (this.kind === 'quests') this.render(); }); }
    if (kind === 'holiday') this.loadHoliday();
    if (kind === 'mailbox' && this.game.onlineAssets) this.loadServerMail();
  }

  // ============================================================ RENDER DISPATCH
  render(): void {
    if (!this.kind) return;
    const k = this.kind;
    let html = '';
    if (k === 'character') html = this.renderCharacter();
    else if (k === 'skills') html = this.renderSkills();
    else if (k === 'quests') html = this.renderQuests();
    else if (k === 'map') html = this.renderMap();
    else if (k === 'teleport') html = this.renderTeleportCrystal();
    else if (k === 'dungeon') html = this.renderDungeon();
    else if (k === 'job') html = this.renderJob();
    else if (k === 'forge') html = this.renderForge();
    else if (k === 'shop') html = this.renderShop();
    else if (k === 'stones') html = this.renderStones();
    else if (k === 'mailbox') html = this.renderMailbox();
    else if (k === 'bank') html = this.renderBank();
    else if (k === 'guild') html = this.renderGuild();
    else if (k === 'arena') html = this.renderArena();
    else if (k === 'premium') html = this.renderPremium();
    else if (k === 'menu') html = this.renderMenu();
    else if (k === 'holiday') html = this.renderHoliday();
    else if (k === 'party') html = this.renderParty();
    else if (k === 'collection') html = this.renderCollection();
    else html = this.wrap({ title: 'Menu', body: '<p class="list-note">This menu is not available right now.</p>' });
    // Preserve scroll position of the scrolling body across re-renders.
    const prevBody = this.backdrop.querySelector('.panel-body') as HTMLElement | null;
    if (prevBody) this.scrollTops.set(k + (this.tab || ''), prevBody.scrollTop);
    this.backdrop.innerHTML = html;
    const body = this.backdrop.querySelector('.panel-body') as HTMLElement | null;
    const wantTop = this.scrollTops.get(k + (this.tab || ''));
    if (body && wantTop) body.scrollTop = wantTop;
    // Post-render hooks.
    if (k === 'map') this.paintBigMap();
    if (k === 'forge') this.setupForgePreview();
    if (k === 'character') this.setupHeroPreview(); else if (this.heroPreview) this.heroPreview.stop();
    if (k === 'collection') this.setupCollection();
    // Party Finder: refresh each second while queued so the countdown ticks.
    window.clearInterval(this.partyInt);
    if (k === 'party' && this.game.partyQueue) this.partyInt = window.setInterval(() => { if (this.kind === 'party') { if (this.game.partyQueue) this.render(); else { window.clearInterval(this.partyInt); this.rerender(); } } }, 1000);
    window.setTimeout(() => { const inp = this.backdrop.querySelector('input[data-focus="1"]') as HTMLInputElement | null; if (inp) { inp.focus(); inp.select?.(); } }, 30);
  }
  private wrap(m: PanelModel, tabs?: Tab[]): string {
    return `<div class="panel ${m.size ?? ''}">
      <div class="panel-head"><div><h2>${m.title}</h2>${m.sub ? `<div class="sub">${m.sub}</div>` : ''}</div><button class="close-x" data-a="close" title="Close (Esc)">✕</button></div>
      ${tabs ? `<div class="tabs">${tabs.map((t) => `<button class="tab ${this.tab === t.id ? 'active' : ''}" data-a="tab" data-tab="${t.id}">${t.label}</button>`).join('')}</div>` : ''}
      <div class="panel-body">${m.body}</div>
      ${m.foot ? `<div class="panel-foot">${m.foot}</div>` : ''}
    </div>`;
  }

  // ============================================================ ITEM HELPERS
  private itemById(baseId: string): ItemBase | undefined { return this.game.content.items.get(baseId); }
  private nameOf(inst: ItemInstance): string {
    const b = this.itemById(inst.baseId); return b ? `${b.name}${inst.plus > 0 ? ` +${inst.plus}` : ''}` : inst.baseId;
  }
  private statLine(base: ItemBase, plus: number, slot: Slot, key: keyof ItemBase['stats']): string {
    const v = itemStatValue(base, plus, slot, key);
    if (!v) return '';
    const pct = key === 'crit' || key === 'haste' || key === 'healing' || key === 'petPower';
    const label = key === 'petPower' ? 'pet power' : key;
    const val = Number.isInteger(v) ? v : Math.round(v * 10) / 10;
    return `<div class="kv"><span class="muted">${pct ? `+${val}%` : `+${val}`} ${label}</span><span></span></div>`;
  }
  private itemDetail(inst: ItemInstance, base: ItemBase, slot: Slot, actions: string): string {
    const stats = (['attack', 'defense', 'crit', 'haste', 'range', 'healing', 'petPower'] as const).map((k) => this.statLine(base, inst.plus, slot, k)).join('');
    return `<div class="card" style="margin-bottom:0">
      <div style="display:flex;gap:10px;align-items:center;margin-bottom:6px"><div class="ico" style="font-size:24px">${base.icon}</div>
        <div><div class="rarity-${base.rarity}" style="font-weight:700">${escapeHtml(base.name)}${inst.plus > 0 ? ` <span class="plus-badge">+${inst.plus}</span>` : ''}</div>
        <div class="small muted">${base.rarity} ${base.kind}${base.level ? ` · level ${base.level}` : ''}${base.setId ? ` · ${escapeHtml(this.game.content.sets.get(base.setId)?.name ?? 'set piece')}` : ''}</div></div></div>
      ${stats}
      <div class="small muted" style="margin-top:6px;line-height:1.5">${escapeHtml(base.desc)}</div>
      ${actions ? `<div class="action-row">${actions}</div>` : ''}
    </div>`;
  }
  private slotLabel(slot: string): string { return SLOT_ORDER.find((s) => s.slot === slot)?.label ?? slot; }
  private attrBlock(): string {
    const g = this.game; const s = g.save.attrs as AttrBlock; const pts = g.save.attrPoints;
    const restat = g.canRestat();
    const canHere = g.atJobMaster && restat.allowed;
    const rows = ATTR_INFO.map((a) => `<div class="attr-row"><span class="an">${a.icon} ${a.name}</span><span class="ad">${a.desc}</span><span class="av">${s[a.key]}</span><button class="btn tiny" data-a="attr" data-k="${a.key}" ${pts <= 0 ? 'disabled' : ''} title="Spend 1 point">+</button></div>`).join('');
    return `<div class="card"><h3>Attributes <span class="pill-note" style="float:right">${pts} points</span></h3>
      ${rows}
      <div class="action-row" style="align-items:center">
        <button class="btn small secondary" data-a="restat" ${canHere ? '' : 'disabled'} title="${escapeHtml(restat.reason)}">Restat Attributes</button>
        <span class="small muted">${canHere ? `Available now: ${escapeHtml(restat.reason)}.` : `Only at a Job Master during a Job Change or Rebirth. ${escapeHtml(restat.reason)}`}</span>
      </div>
      <div class="small muted" style="margin-top:6px">Spent points: ${spentAttrPoints(s)}. Rebirth refunds all spent points.</div>
    </div>`;
  }
  private setBonusCard(): string {
    const counts = this.game.stats.setCounts; const ids = Object.keys(counts);
    if (ids.length === 0) return `<div class="card"><h3>Set Bonuses</h3><div class="small muted">No set pieces equipped. Set gear drops only from dungeon bosses.</div></div>`;
    const rows = ids.map((id) => {
      const set = this.game.content.sets.get(id); if (!set) return '';
      const have = counts[id];
      const bonuses = set.bonuses.map((b) => `<div class="small" style="${have >= b.count ? 'color:#ffe08a' : 'color:#8296b0'}">${have >= b.count ? '✦' : '·'} (${b.count}) ${escapeHtml(b.desc)}</div>`).join('');
      return `<div class="set-row ${have >= 2 ? 'active' : ''}"><b>${escapeHtml(set.name)}</b> <span class="muted">${have}/6 pieces</span>${bonuses}</div>`;
    }).join('');
    return `<div class="card"><h3>Set Bonuses</h3><div class="set-list">${rows}</div></div>`;
  }

  // ============================================================ HERO SHEET
  private renderCharacter(): string {
    const g = this.game; const st = g.stats; const save = g.save;
    const eq = SLOT_ORDER.map(({ slot, label }) => {
      const inst = save.equipment[slot as Slot]; const base = inst ? this.itemById(inst.baseId) : undefined;
      if (inst && base) return `<button class="slot-btn ${this.selectedUid === inst.uid ? 'selected' : ''}" data-a="select" data-uid="${inst.uid}" data-where="equipped"><span class="ico">${base.icon}</span><span class="meta"><div class="slot-label">${label}</div><div class="slot-name rarity-${base.rarity}">${escapeHtml(base.name)}${inst.plus > 0 ? ` +${inst.plus}` : ''}</div></span></button>`;
      return `<div class="slot-btn empty"><span class="ico muted">·</span><span class="meta"><div class="slot-label">${label}</div><div class="slot-name">Empty</div></span></div>`;
    }).join('');
    // Selection detail.
    let detail = '';
    if (this.selectedUid) {
      const loc = findInstance(save, this.selectedUid);
      if (loc) {
        const base = this.itemById(loc.inst.baseId);
        if (base) {
          if (loc.where === 'equipped') detail = this.itemDetail(loc.inst, base, (loc.slot ?? base.slot ?? 'weapon') as Slot, `<button class="btn small secondary" data-a="unequip" data-slot="${loc.slot}">Unequip</button>`);
          else if (loc.where === 'inventory') {
            const acts: string[] = [];
            if (base.slot) acts.push(`<button class="btn small primary" data-a="equip" data-uid="${loc.inst.uid}">Equip</button>`);
            if (base.kind === 'consumable' || base.id === 'scroll_item_amp' || base.id === 'dungeon_key') acts.push(`<button class="btn small" data-a="use" data-uid="${loc.inst.uid}">Use</button>`);
            if (base.id !== 'scroll_item_amp') acts.push(`<button class="btn small secondary" data-a="sell" data-uid="${loc.inst.uid}">Sell (${formatCoins(BigInt(Math.max(1, Math.floor(base.price * 0.25))) * BigInt(loc.inst.count))})</button>`);
            detail = this.itemDetail(loc.inst, base, (base.slot ?? 'weapon') as Slot, acts.join(''));
          } else detail = this.itemDetail(loc.inst, base, (base.slot ?? 'weapon') as Slot, '');
        }
      }
    } else detail = `<div class="card small muted" style="margin-bottom:0">Select a piece of gear or a bag item to see its stats and actions.</div>`;
    const bag = save.inventory.map((inst) => {
      const base = this.itemById(inst.baseId); if (!base) return '';
      return `<div class="item-card ${this.selectedUid === inst.uid ? 'selected' : ''}" data-a="select" data-uid="${inst.uid}" data-where="bag" title="${escapeHtml(base.name)} — ${escapeHtml(base.desc)}">
        <span class="ico">${base.icon}</span><span class="meta" style="min-width:0"><div class="nm rarity-${base.rarity}">${escapeHtml(base.name)}${inst.plus > 0 ? ` <span class="plus-badge">+${inst.plus}</span>` : ''}</div>
        <div class="ds">${base.rarity}${base.stack ? ` · ×${inst.count}` : ''}${base.slot ? ` · ${this.slotLabel(base.slot)}` : ''}</div></span></div>`;
    }).join('');
    const statRows = [
      ['Attack', formatNum(Math.round(st.attack))], ['Defense', formatNum(Math.round(st.defense))], ['Max Health', formatNum(st.maxHp)], ['Max Mana', formatNum(st.maxMp)],
      ['Critical', `${st.crit.toFixed(1)}%`], ['Haste', `${st.haste.toFixed(1)}%`], ['Healing', `${st.healing.toFixed(1)}%`], ['Pet Power', `${st.petPower.toFixed(1)}%`], ['Gear Score', formatNum(st.gearScore)]
    ].map(([a, b]) => `<div class="stat-row"><span>${a}</span><b>${b}</b></div>`).join('');
    const body = `<div class="cols">
      <div>
        <div class="card char-card"><h3>Hero</h3><div class="char-stage"><canvas id="hero-canvas" width="380" height="470"></canvas></div></div>
        <div class="card"><h3>Stats</h3>${statRows}
          ${save.rebirths > 0 ? `<div class="stat-row"><span>Rebirth bonus</span><b class="gold">×${save.rebirths} · +${Math.round(save.rebirths * REBIRTH_STAT_BONUS * 100)}% power, +${Math.round(save.rebirths * REBIRTH_XP_BONUS * 100)}% XP</b></div>` : ''}
        </div>
        ${this.attrBlock()}
        ${this.setBonusCard()}
      </div>
      <div>
        <div class="card"><h3>Equipment</h3><div class="equip-grid">${eq}</div>
          <div class="action-row" style="margin-top:10px">
            <button class="btn small ${g.gearShown() ? 'secondary' : 'primary'}" data-a="gearShow" aria-pressed="${g.gearShown()}" title="${g.gearShown() ? 'Hide drawn armor and weapon. Gear stays equipped.' : 'Draw your equipped armor and weapon again.'}">${g.gearShown() ? 'Hide Gear' : 'Show Gear'}</button>
            <span class="small muted" style="align-self:center">${g.gearShown() ? 'Gear is drawn on your hero.' : 'Gear is hidden. Your hero wears the base outfit. Stats and bonuses stay active.'}</span>
          </div>
        </div>
        ${this.trialGiftCard()}
        <div class="card"><h3>Bag <span class="muted" style="float:right;letter-spacing:0;text-transform:none">${save.inventory.length}/${INVENTORY_SIZE} slots</span></h3>${bag ? `<div class="item-grid">${bag}</div>` : '<div class="small muted">Your bag is empty.</div>'}</div>
        ${detail}
      </div>
    </div>`;
    return this.wrap({ title: 'Hero', sub: `${escapeHtml(save.name)} · Level ${g.level} ${g.currentJobName}${save.rebirths ? ` · Rebirth ${save.rebirths}` : ''}`, size: 'wide', body });
  }

  /** Gift slots (pet and fashion live outside the 100-slot bag): remaining days, renew for Omega Coins, or delete after expiry. */
  private trialGiftCard(): string {
    const g = this.game; const save = g.save; const t = save.trial;
    if (!t || !t.until || (!t.petId && !t.fashionId)) return '';
    const days = g.trialDaysLeft(); const expired = Date.now() >= t.until;
    const slot = (kind: 'pet' | 'fashion'): string => {
      const id = kind === 'pet' ? t.petId : t.fashionId; if (!id) return '';
      const def: any = kind === 'pet' ? findPet(id) : findFashion(id);
      if (!def) return '';
      const price = TRIAL_RENEW_PRICE[kind];
      const status = expired
        ? `<div class="small" style="color:#ff9a8a">Expired — delete it or renew it permanently for <b>${formatCoins(price)} Omega Coins</b>.</div>`
        : `<div class="small" style="color:#ffe08a">Borrowed gift · <b>${days} day${days === 1 ? '' : 's'} left</b> · separate gift slot (not in the 100-slot bag)</div>`;
      const acts = expired
        ? `<div class="action-row" style="margin-top:6px"><button class="btn tiny primary" data-a="trialRenew" data-kind="${kind}" ${g.getCoins() >= price ? '' : 'disabled'} title="Renew permanently for ${formatCoins(price)} Omega Coins">Renew for ${formatCoins(price)} 🪙</button><button class="btn tiny danger" data-a="trialDelete" data-kind="${kind}" title="Delete this expired gift">🗑 Delete</button></div>
           <div class="small muted" style="margin-top:4px">You have ${formatCoins(g.getCoins())} Omega Coins.${g.getCoins() < price ? ' You need more Omega Coins to renew.' : ''}</div>`
        : `<div class="small muted" style="margin-top:4px">Yours to borrow until ${new Date(t.until).toLocaleDateString()}. After 7 days you can delete it or renew it permanently for ${formatCoins(price)} Omega Coins.</div>`;
      return `<div class="premium-card" style="padding:10px;gap:4px"><div style="display:flex;gap:8px;align-items:center"><span style="font-size:24px">${def.icon}</span><div><h4 style="font-size:13px">${escapeHtml(def.name)} <span class="pill-note">${kind === 'pet' ? 'Pet slot' : 'Fashion slot'}</span></h4><div class="small muted">${escapeHtml(def.species ?? def.tagline ?? '')}</div></div></div>${status}${acts}</div>`;
    };
    const pet = slot('pet'), fashion = slot('fashion');
    if (!pet && !fashion) return '';
    return `<div class="card" style="border-color:rgba(255,210,120,0.35)"><h3>Gift Slots <span class="muted" style="float:right;letter-spacing:0;text-transform:none">Welcome gifts · 7-day loan</span></h3>
      <div class="premium-grid" style="grid-template-columns:repeat(auto-fill,minmax(230px,1fr))">${pet}${fashion}</div></div>`;
  }

  // ============================================================ SKILLS
  private renderSkills(): string {
    const g = this.game; const skills = skillsFor(g.jobId); const basic = BASIC_ATTACKS[g.jobId] ?? BASIC_ATTACKS.adventurer;
    const line = g.save.lineId ? jobLine(g.save.lineId) : null;
    const next = line ? line.tiers[Math.min(2, g.save.tier + 1)] : null;
    const cards = skills.map((s, i) => `<div class="premium-card" style="gap:4px"><div style="display:flex;align-items:center;gap:8px"><span style="font-size:24px">${s.icon}</span><div><h4>${escapeHtml(s.name)}</h4><div class="species">Slot ${i + 1} · ${s.mp} MP · ${s.cd}s cooldown</div></div></div><p>${escapeHtml(s.desc)}</p><div class="small muted">${s.kind}${s.pct ? ` · ${Math.round(s.pct * 100)}% of attack` : ''}${s.hits && s.hits > 1 ? ` · ${s.hits} hits` : ''}${s.duration ? ` · ${s.duration}s` : ''}</div></div>`).join('');
    const body = `<div class="card"><h3>Basic Attack — ${escapeHtml(basic.name)}</h3><div class="small muted">${basic.style} style · ${Math.round(basic.pct * 100)}% attack · range ${basic.range}. Bound to left click / Attack button.</div></div>
      <div class="premium-grid">${cards}</div>
      ${next ? `<div class="hr"></div><div class="card"><h3>Next job: ${escapeHtml(next.name)} at level ${next.minLevel}</h3><div class="small muted">Advance at any Job Master. Each new job replaces these skills with a stronger set of six.</div></div>` : ''}
      ${!line ? `<div class="hr"></div><div class="card"><h3>Paths at level 15</h3><div class="job-cards">${JOB_LINES.map((l) => `<div class="job-card"><h4>${escapeHtml(l.name)}</h4><div class="role">${escapeHtml(l.role)}</div><div class="weapon">${l.weapon}</div></div>`).join('')}</div></div>` : ''}`;
    return this.wrap({ title: 'Skills', sub: `${g.currentJobName} · ${skills.length} active skills`, body });
  }

  // ============================================================ QUESTS (classic, main story, side, daily, guild, bounty)
  private async loadQuestExtra(): Promise<void> {
    if (this.extra) return;
    if (!this.extraLoading) {
      this.extraLoading = import('../data/generated/quests_extra.json?url').then((m) => fetch(m.default)).then((r) => r.json()).then((j) => { this.extra = { main: j.main ?? [], side: j.side ?? [] }; })
        .catch(() => { this.extra = { main: [], side: [] }; });
    }
    await this.extraLoading;
  }
  private async loadDaily(): Promise<void> {
    if (this.dailyLoading) { await this.dailyLoading; return; }
    const g = this.game;
    const url = g.onlineAssets ? '/api/quest/daily' : `/api/quest/daily?guest=1&level=${Math.max(1, Math.min(LEVEL_CAP, g.level))}`;
    this.dailyLoading = api(url).then((r) => {
      if (r.ok) {
        if (g.onlineAssets) this.daily = { day: r.data.day, daily: r.data.daily, guild: r.data.guild, bounty: r.data.bounty };
        else { const d = g.syncGuestDaily(r.data); this.daily = { day: d.day, daily: d.daily, guild: d.guild, bounty: d.bounty }; }
      } else if (!g.onlineAssets) { const d = g.guestDailyView(); if (d) this.daily = { day: d.day, daily: d.daily, guild: d.guild, bounty: d.bounty }; }
    }).catch(() => { if (!g.onlineAssets) { const d = g.guestDailyView(); if (d) this.daily = { day: d.day, daily: d.daily, guild: d.guild, bounty: d.bounty }; } }).then(() => { this.dailyLoading = null; });
    await this.dailyLoading;
  }
  private async loadHoliday(): Promise<void> {
    if (this.holidayLoading) { await this.holidayLoading; return; }
    this.holidayLoading = api('/api/events/status').then((r) => { if (r.ok) this.holiday = r.data; }).catch(() => { /* ignore */ }).then(() => { this.holidayLoading = null; if (this.kind === 'holiday') this.render(); });
    await this.holidayLoading;
  }
  private questRewardText(q: { xp: number; coins: number; item?: string; item2?: string }): string {
    return [q.xp ? `${formatNum(q.xp)} XP` : '', q.coins ? `${formatCoins(BigInt(q.coins))} Omega Coins` : '', q.item ? this.itemById(q.item)?.name ?? q.item : '', q.item2 ? this.itemById(q.item2)?.name ?? q.item2 : ''].filter(Boolean).join(' · ');
  }
  private questExt(): any { return (this.game.save as any).questExt ?? { main: {}, walletCents: 0 }; }
  private renderQuests(): string {
    const g = this.game;
    const tabs: Tab[] = [
      { id: 'main', label: 'Main Story', render: () => this.questMainTab() },
      { id: 'side', label: 'Side', render: () => this.questSideTab() },
      { id: 'daily', label: 'Daily · 20', render: () => this.questDailyTab('daily', 'Daily Quests') },
      { id: 'guild', label: 'Guild · 20', render: () => this.questDailyTab('guild', 'Guild Quests') },
      { id: 'bounty', label: 'Bounty · 10', render: () => this.questDailyTab('bounty', 'Bounty Quests') },
      { id: 'classic', label: 'Classic', render: () => this.questClassicTab() }
    ];
    const cur = tabs.find((t) => t.id === this.tab) ?? tabs[0];
    const m = cur.render();
    return this.wrap(m, tabs);
  }
  private questClassicTab(): PanelModel {
    const g = this.game; const active = Object.entries(g.save.quests.active).map(([id, prog]) => ({ def: g.content.questsById.get(id), prog })).filter((x) => x.def);
    active.sort((a, b) => a.def!.minLevel - b.def!.minLevel);
    const activeHtml = active.map(({ def, prog }) => {
      const q = def!;
      return `<div class="card"><h3 style="text-transform:none;letter-spacing:0.02em;font-size:15px;color:#ffe8b4">${escapeHtml(q.title)} <span class="pill-note" style="float:right">${Math.min(prog, q.count)} / ${q.count}</span></h3>
        <div class="small" style="line-height:1.55;color:#cfdcee">${escapeHtml(q.desc)}</div>
        <div class="small muted" style="margin-top:6px">Rewards: ${this.questRewardText(q) || 'None'}${q.next ? ` · unlocks ${escapeHtml(g.content.questsById.get(q.next)?.title ?? 'next quest')}` : ''}</div></div>`;
    }).join('');
    const done = g.save.quests.completed.length; const total = g.content.quests.length;
    const body = `<div class="card"><h3>Quest Log</h3><div class="small muted">Quests complete automatically when their goal is met. Rewards are coins, XP and consumables only; the single exception is the upgrade tutorial <b>Temper the Steel</b>, which grants one K-Scroll and one upgrade stone. Upgrade stones are sold only by the stone and scroll merchant inside your citadel.</div></div>
      ${activeHtml || '<div class="card"><div class="small muted">No active quests. New quests unlock as you level and travel.</div></div>'}
      <div class="small muted">Completed ${done} of ${total} classic quests.</div>`;
    return { title: 'Quests', sub: `${active.length} active · ${done}/${total} classic complete`, body };
  }
  private questMainTab(): PanelModel {
    const g = this.game; const ext = this.questExt();
    if (!this.extra) return { title: 'Main Story', sub: 'Loading the saga…', body: '<div class="card small muted">Loading the main story chain…</div>' };
    const c = g.continentId; const chain = this.extra.main[c] ?? [];
    const idx = Math.min(chain.length, Math.max(0, Math.floor(Number(ext.main?.[c]) || 0)));
    const prog = Number(ext.main?.[`${c}_p`] ?? 0);
    const cur = chain[idx];
    let totalDone = 0; const rows = this.extra.main.map((ch, ci) => {
      const i = Math.min(ch.length, Math.max(0, Math.floor(Number(ext.main?.[ci]) || 0))); totalDone += i;
      const nm = CONTINENTS[ci]?.name ?? `Continent ${ci + 1}`;
      return `<div class="kv"><span class="muted">${escapeHtml(nm)}</span><b>${i} / ${ch.length} ${i >= ch.length ? '✔' : ''}</b></div>`;
    }).join('');
    const totalAll = this.extra.main.reduce((a, ch) => a + ch.length, 0);
    const curHtml = cur ? `<div class="card"><h3 style="text-transform:none;letter-spacing:0.02em;font-size:16px;color:#ffe8b4">${escapeHtml(cur.title)} <span class="pill-note" style="float:right">${Math.min(prog, cur.count)} / ${cur.count}</span></h3>
        <div class="small" style="line-height:1.55;color:#cfdcee">${escapeHtml(cur.desc)}</div>
        <div class="small muted" style="margin-top:6px">Chapter ${idx + 1} of ${chain.length} in ${escapeHtml(CONTINENTS[c]?.name ?? 'this continent')} · Rewards: ${this.questRewardText(cur)}</div>
        ${chain[idx + 1] ? `<div class="small muted" style="margin-top:4px">Next: ${escapeHtml(chain[idx + 1].title)}</div>` : '<div class="small" style="margin-top:4px;color:#ffe08a">Final chapter of this continent: the dungeon and citadel story.</div>'}</div>`
      : '<div class="card"><div class="small" style="color:#ffe08a">You have finished the main story of this continent. Travel to the next continent to continue the saga.</div></div>';
    const body = `${curHtml}<div class="card"><h3>Story Progress <span class="pill-note" style="float:right">${totalDone} / ${totalAll}</span></h3>${rows}
      <div class="small muted" style="margin-top:6px;line-height:1.5">The main story is a long chain for each continent. It leads through the zones and ends on that continent's dungeon and citadel. Progress and rewards are validated by the server.</div></div>`;
    return { title: 'Main Story', sub: `${escapeHtml(CONTINENTS[c]?.name ?? '')} · chapter ${Math.min(idx + 1, chain.length)} / ${chain.length}`, body };
  }
  private questSideTab(): PanelModel {
    const g = this.game; const ext = this.questExt();
    if (!this.extra) return { title: 'Side Quests', sub: 'Loading…', body: '<div class="card small muted">Loading side quests…</div>' };
    const c = g.continentId; const level = g.level;
    const list = this.extra.side.filter((q) => q.continent === c).sort((a, b) => a.minLevel - b.minLevel);
    let activeCount = 0;
    const cards = list.map((q) => {
      const done = g.save.quests.completed.includes(q.id); const unlocked = q.minLevel <= level;
      let prog = 0; let active = false;
      if (done) prog = q.count;
      else if (unlocked) { if (activeCount < 2) { active = true; activeCount++; prog = Number(ext.main?.[`side_p_${q.id}`] ?? 0); } }
      const tag = done ? '<span class="pill-note" style="float:right">✔ Done</span>' : active ? `<span class="pill-note" style="float:right">${Math.min(prog, q.count)} / ${q.count}</span>` : unlocked ? '<span class="pill-note" style="float:right">Queued</span>' : `<span class="pill-note" style="float:right">Level ${q.minLevel}</span>`;
      return `<div class="card" style="${done ? 'opacity:0.72' : ''}"><h3 style="text-transform:none;letter-spacing:0.02em;font-size:14px;color:#ffe8b4">${escapeHtml(q.title)} ${tag}</h3><div class="small" style="line-height:1.5;color:#cfdcee">${escapeHtml(q.desc)}</div><div class="small muted" style="margin-top:4px">Rewards: ${this.questRewardText(q)}</div></div>`;
    }).filter(Boolean).join('');
    const doneAll = list.filter((q) => g.save.quests.completed.includes(q.id)).length;
    const body = `<div class="card"><div class="small muted" style="line-height:1.5">400 side quests are spread across the nine continents. On each continent the next two side quests at or below your level are active; finish them to unlock the next ones. Progress and rewards are server-validated.</div></div>
      ${cards || '<div class="card"><div class="small muted">No side quests on this continent.</div></div>'}`;
    return { title: 'Side Quests', sub: `${escapeHtml(CONTINENTS[c]?.name ?? '')} · ${doneAll}/${list.length} complete`, body };
  }
  private questDailyTab(kind: 'daily' | 'guild' | 'bounty', title: string): PanelModel {
    const list = this.daily?.[kind];
    if (!list) return { title, sub: 'Loading…', body: `<div class="card small muted">Loading today's ${kind} quests…</div>` };
    const wallet = Number(this.questExt().walletCents ?? 0);
    const cards = list.map((q, i) => {
      const last = kind === 'bounty' && i === list.length - 1;
      const state = q.claimed ? '<span class="pill-note" style="float:right">✔ Claimed</span>' : q.done ? '<span class="pill-note" style="float:right;color:#8affa8">Ready to claim</span>' : `<span class="pill-note" style="float:right">${Math.min(q.progress, q.count)} / ${q.count}</span>`;
      return `<div class="card" style="${q.claimed ? 'opacity:0.65' : ''}"><h3 style="text-transform:none;letter-spacing:0.02em;font-size:14px;color:${last ? '#ffd27a' : '#ffe8b4'}">${escapeHtml(q.title)} ${state}</h3>
        <div class="small" style="line-height:1.5;color:#cfdcee">${escapeHtml(q.desc)}</div>
        <div class="small muted" style="margin-top:4px">Rewards: ${this.questRewardText({ xp: q.xp, coins: q.coins })}${last ? ' · rare loot + 5% chance at a $0.25 premium shop coupon (rolled by the server)' : ''}</div>
        ${q.done && !q.claimed ? `<div class="action-row" style="margin-top:6px"><button class="btn small primary" data-a="claimDaily" data-list="${kind}" data-i="${i}">Claim Reward</button></div>` : ''}</div>`;
    }).join('');
    const note = kind === 'daily' ? 'The Daily Quest Herald in every citadel offers 20 daily quests. They reset at server midnight (00:00 UTC), tracked per account.'
      : kind === 'guild' ? '20 guild quests per day. Finished guild quests pay a bonus into your guild bank too. Reset at server midnight (00:00 UTC).'
        : '10 bounty quests per day. The last bounty is always a boss monster with a chance at rare loot and a 5% chance at a $0.25 premium shop coupon, paid as demo credit to your premium wallet. The drop is rolled on the server.';
    const done = list.filter((q) => q.claimed).length;
    const body = `<div class="card"><div class="small muted" style="line-height:1.5">${note} Today: <b>${escapeHtml(this.daily?.day ?? '')}</b>. Claimed ${done}/${list.length}. Premium wallet credit: <b class="gold">$${(wallet / 100).toFixed(2)}</b>.</div></div>${cards}`;
    return { title, sub: `${list.length} offers today · resets at 00:00 UTC`, body };
  }
  // ============================================================ WORLD MAP
  private renderMap(): string {
    const g = this.game; const cont = CONTINENTS[Math.max(0, Math.min(8, this.mapCont))];
    const towns = g.content.towns.filter((t) => t.continent === this.mapCont);
    const dungeons = g.content.dungeonsByContinent[this.mapCont];
    const cleared = dungeons.filter((d) => g.save.clearedDungeons.includes(d.id)).length;
    const bosses = g.content.worldBossesByContinent[this.mapCont];
    const zoneName = CONTINENTS[Math.max(0, Math.min(8, g.continentId))].name;
    const townRows = towns.map((t) => {
      const visited = g.save.visitedTowns.includes(t.id);
      const sameZone = t.continent === g.continentId;
      const canGo = visited && sameZone;
      const label = canGo ? 'Travel' : !sameZone ? 'Crystal only' : 'Not visited';
      const title = canGo ? 'Fast travel to this town' : !sameZone ? OTHER_CONTINENT_TRAVEL_MESSAGE : 'Visit this town on foot first';
      return `<div class="town-row"><span>${t.capital ? '🏛' : '🏘'} ${escapeHtml(t.name)} <span class="muted small">Lv ${CONTINENTS[t.continent].levels[0]}–${CONTINENTS[t.continent].levels[1]}</span></span>
        <button class="btn tiny ${canGo ? 'primary' : ''}" data-a="travel" data-town="${t.id}" ${canGo ? '' : 'disabled'} title="${title}">${label}</button></div>`;
    }).join('');
    const tabs = CONTINENTS.map((c) => `<button class="tab ${c.id === this.mapCont ? 'active' : ''}" data-a="mapCont" data-c="${c.id}" style="padding:5px 9px;font-size:11px">${escapeHtml(c.name)}</button>`).join('');
    const body = `<div class="tabs" style="padding:0 0 10px">${tabs}</div>
      <div class="card" style="padding:8px 12px;margin-bottom:10px"><div class="small" style="line-height:1.5"><b>🔒 ${escapeHtml(ZONE_RULE_LINE)}</b></div></div>
      <div class="map-wrap">
        <div><canvas id="bigmap" width="640" height="800"></canvas>
          <div class="small muted" style="margin-top:8px">🟨 Town · 🟪 Dungeon portal · 🔷 Landmark · 🔴 World boss · 🟢 Hunting ground · 🟡 Safe zone (75 ft) and roads · ⬜ You. The land outline is the continent coastline; each coloured region is a sub-biome. Continent ${cont.name}: ${cont.blurb}</div></div>
        <div>
          <div class="card"><h3>${escapeHtml(cont.name)} <span class="pill-note" style="float:right">Lv ${cont.levels[0]}–${cont.levels[1]}</span></h3>
            <div class="small muted" style="line-height:1.5">${escapeHtml(cont.biome)} · Levels ${cont.levels[0]}–${cont.levels[1]}<br>Dungeons cleared: ${cleared}/${dungeons.length} · World bosses: ${bosses.length}</div></div>
          <div class="card"><h3>Fast Travel</h3><div class="small muted" style="line-height:1.5;margin-bottom:6px">Fast travel stays inside ${escapeHtml(zoneName)}. Use a teleport crystal in a citadel to travel to another continent.</div><div class="town-list">${townRows}</div></div>
          <div class="card"><h3>Dungeons</h3><div class="small muted" style="line-height:1.6;max-height:170px;overflow:auto">${dungeons.map((d) => `<div>${g.save.clearedDungeons.includes(d.id) ? '✔' : '◇'} ${escapeHtml(d.name)} <span class="muted">· Lv ${d.level}</span></div>`).join('')}</div></div>
          <div class="card"><h3>World Bosses</h3>${bosses.map((b) => `<div class="small" style="line-height:1.6">☠ ${escapeHtml(b.name)} <span class="muted">· Lv ${b.level} · ${escapeHtml(b.spawn ? `at (${Math.round(b.spawn.x)}, ${Math.round(b.spawn.z)})` : '')}</span></div>`).join('') || '<div class="small muted">None.</div>'}</div>
        </div>
      </div>`;
    return this.wrap({ title: 'World Map', sub: 'Pick a continent to view it. Fast travel visits towns you walked to in your own zone.', size: 'wide', body });
  }
  // ============================================================ TELEPORT CRYSTALS
  private renderTeleportCrystal(): string {
    const g = this.game;
    const caps = g.content.towns.filter((t) => t.capital).sort((a, b) => a.continent - b.continent);
    const rows = caps.map((t) => {
      const c = CONTINENTS[t.continent];
      const here = t.continent === g.continentId;
      return `<div class="town-row"><span>✦ ${escapeHtml(t.name)} <span class="muted small">${escapeHtml(c.name)} · Lv ${c.levels[0]}–${c.levels[1]}</span>${here ? ' <span class="pill-note">Here</span>' : ''}</span>
        <button class="btn tiny ${here ? '' : 'primary'}" data-a="crystalGo" data-town="${t.id}">${here ? 'Return' : 'Teleport'}</button></div>`;
    }).join('');
    const body = `<div class="card" style="padding:8px 12px"><div class="small" style="line-height:1.5"><b>🔒 ${escapeHtml(ZONE_RULE_LINE)}</b></div></div>
      <div class="card"><div class="small muted" style="line-height:1.5">One crystal stands in every citadel. Pick a crystal and the light carries you to the paving beside it. You land next to the crystal with the prompt in reach.</div></div>
      <div class="card"><h3>Citadel Crystals</h3><div class="town-list">${rows}</div></div>`;
    return this.wrap({ title: 'Teleport Crystal', sub: `${caps.length} citadel crystals`, body });
  }
  private paintBigMap(): void {
    const cv = this.backdrop.querySelector('#bigmap') as HTMLCanvasElement | null; if (!cv) return;
    const ctx = cv.getContext('2d'); if (!ctx) return;
    const g = this.game; const c = CONTINENTS[Math.max(0, Math.min(8, this.mapCont))]; const center = continentCenter(this.mapCont);
    const W = cv.width, H = cv.height;
    const u = (x: number): number => ((x - (center.x - 2000)) / 4000) * W;
    const v = (z: number): number => ((z - (center.z - 2500)) / 5000) * H;
    // Deep sea to the horizon, then the continent's real land outline and sub-biome regions.
    const sea = ctx.createLinearGradient(0, 0, 0, H); sea.addColorStop(0, `#${c.sky.top.toString(16).padStart(6, '0')}`); sea.addColorStop(1, `#${c.sky.waterDeep.toString(16).padStart(6, '0')}`);
    ctx.fillStyle = sea; ctx.fillRect(0, 0, W, H);
    drawContinentMap(ctx, this.mapCont, 0, 0, W, H);
    ctx.strokeStyle = 'rgba(255,255,255,0.07)'; ctx.lineWidth = 1;
    for (let i = 1; i < 8; i++) { ctx.beginPath(); ctx.moveTo((W * i) / 8, 0); ctx.lineTo((W * i) / 8, H); ctx.stroke(); }
    for (let i = 1; i < 10; i++) { ctx.beginPath(); ctx.moveTo(0, (H * i) / 10); ctx.lineTo(W, (H * i) / 10); ctx.stroke(); }
    // Border frame.
    ctx.strokeStyle = 'rgba(255,210,120,0.35)'; ctx.lineWidth = 4; ctx.strokeRect(4, 4, W - 8, H - 8);
    ctx.font = '700 26px Cinzel, Georgia, serif'; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(255,240,210,0.9)'; ctx.shadowColor = 'rgba(0,0,0,0.8)'; ctx.shadowBlur = 8; ctx.fillText(c.name.toUpperCase(), W / 2, 44); ctx.shadowBlur = 0;
    ctx.font = '500 13px Inter, sans-serif'; ctx.fillStyle = 'rgba(230,240,255,0.8)'; ctx.fillText(`${c.biome} · Levels ${c.levels[0]}–${c.levels[1]}`, W / 2, 66);
    const txt = (x: number, y: number, s: string, color: string, size = 12): void => { ctx.font = `600 ${size}px Inter, sans-serif`; ctx.textAlign = 'center'; ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowBlur = 4; ctx.fillStyle = color; ctx.fillText(s, x, y + 4); ctx.shadowBlur = 0; };
    // Sub-biome names at each region's main zone, so the five regions of the continent read on the map.
    for (const sb of subBiomesForContinent(this.mapCont)) {
      const z0 = sb.zones[0]; const x = u(center.x + z0.x), y = v(center.z + z0.z);
      ctx.font = '600 10px Inter, sans-serif'; ctx.textAlign = 'center'; ctx.shadowColor = 'rgba(0,0,0,0.95)'; ctx.shadowBlur = 5;
      ctx.fillStyle = `#${sb.ground.high.toString(16).padStart(6, '0')}`; ctx.fillText(sb.name, x, y + 26); ctx.shadowBlur = 0;
    }
    // Wilderness layer: safe-zone rings and roads first (under the town and landmark icons), then hunting grounds.
    const mapTowns = g.content.towns.filter((t) => t.continent === this.mapCont);
    const mapScale = W / 4000;
    for (const t of mapTowns) {
      const tx = u(t.x), ty = v(t.z);
      ctx.strokeStyle = 'rgba(255,230,176,0.55)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(tx, ty, safeZoneRadius(t) * mapScale, 0, Math.PI * 2); ctx.stroke();
      if (t.capital) {
        // 500 m square citadel wall (outer face at +/- 250 m).
        const halfPx = 250 * mapScale;
        ctx.strokeStyle = 'rgba(255,236,190,0.85)'; ctx.lineWidth = 1.5;
        ctx.strokeRect(tx - halfPx, ty - halfPx, halfPx * 2, halfPx * 2);
      }
      for (const plan of roadPlans(t.id, !!t.capital)) {
        ctx.strokeStyle = 'rgba(214,176,118,0.85)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(u(t.x + plan.dx * plan.startR), v(t.z + plan.dz * plan.startR));
        ctx.lineTo(u(t.x + plan.dx * plan.endR), v(t.z + plan.dz * plan.endR)); ctx.stroke();
      }
    }
    for (const hg of huntingGroundsForContinent(this.mapCont)) {
      const x = u(hg.x), y = v(hg.z);
      ctx.fillStyle = '#9cff8a'; ctx.beginPath(); ctx.moveTo(x, y - 6); ctx.lineTo(x + 6, y); ctx.lineTo(x, y + 6); ctx.lineTo(x - 6, y); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(10,30,12,0.8)'; ctx.lineWidth = 1.5; ctx.stroke();
      txt(x, y - 10, hg.name, '#c8ffb0', 11);
    }
    for (const l of g.content.landmarks) if (l.continent === this.mapCont) { const x = u(l.x), y = v(l.z); ctx.fillStyle = '#7fe8ff'; ctx.beginPath(); ctx.moveTo(x, y - 7); ctx.lineTo(x + 7, y); ctx.lineTo(x, y + 7); ctx.lineTo(x - 7, y); ctx.closePath(); ctx.fill(); txt(x, y - 10, l.name, '#bff0ff', 11); }
    for (const p of g.content.dungeonsByContinent[this.mapCont]) { const x = u(p.pos.x), y = v(p.pos.z); const done = g.save.clearedDungeons.includes(p.id); ctx.fillStyle = done ? '#6adf9a' : '#c77aff'; ctx.beginPath(); ctx.moveTo(x, y - 6); ctx.lineTo(x + 6, y); ctx.lineTo(x, y + 6); ctx.lineTo(x - 6, y); ctx.closePath(); ctx.fill(); ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 1.5; ctx.stroke(); }
    for (const b of g.content.worldBossesByContinent[this.mapCont]) { const x = u(b.spawn.x), y = v(b.spawn.z); ctx.fillStyle = '#ff5a4a'; ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#ffe6a8'; ctx.lineWidth = 2; ctx.stroke(); txt(x, y - 11, b.name, '#ffc8b8', 11); }
    for (const t of g.content.towns.filter((x) => x.continent === this.mapCont)) { const x = u(t.x), y = v(t.z); const vis = g.save.visitedTowns.includes(t.id); ctx.fillStyle = vis ? '#ffd25a' : '#9fb0c8'; ctx.fillRect(x - 6, y - 6, 12, 12); ctx.strokeStyle = 'rgba(20,12,4,0.8)'; ctx.lineWidth = 2; ctx.strokeRect(x - 6, y - 6, 12, 12); txt(x, y - 11, t.name, vis ? '#fff0c8' : '#c8d4e4', 12); }
    if (g.continentId === this.mapCont && !g.inDungeon && !g.arena) {
      const x = u(g.pos.x), y = v(g.pos.z);
      ctx.save(); ctx.translate(x, y); ctx.rotate(Math.PI - g.yaw); ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#12203a'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(0, -11); ctx.lineTo(8, 8); ctx.lineTo(0, 4); ctx.lineTo(-8, 8); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
      txt(x, y + 26, 'You', '#ffffff', 13);
    }
    ctx.font = '500 11px Inter, sans-serif'; ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fillText('N ↑', 14, 22);
  }

  // ============================================================ DUNGEON PORTAL
  private renderDungeon(): string {
    const g = this.game; const def = this.data?.def as DungeonDef | undefined;
    if (!def) return this.wrap({ title: 'Dungeon', body: '<p class="list-note">No dungeon selected.</p>' });
    const sets = def.setIds.map((id) => g.content.sets.get(id)).filter(Boolean);
    const cleared = g.save.clearedDungeons.includes(def.id);
    const enemies = def.enemyIds.map((id) => g.content.monstersById.get(id)).filter(Boolean);
    const body = `<div class="cols">
      <div><div class="card"><h3>${escapeHtml(def.name)}</h3><div class="small muted" style="line-height:1.55">${escapeHtml(def.desc)}</div>
        <div class="hr"></div><div class="stat-row"><span>Theme</span><b>${escapeHtml(def.theme)}</b></div><div class="stat-row"><span>Recommended level</span><b>${def.level}</b></div><div class="stat-row"><span>Tier</span><b>${def.tier + 1}</b></div><div class="stat-row"><span>Rooms</span><b>${def.rooms}</b></div><div class="stat-row"><span>Status</span><b>${cleared ? 'Cleared — first clear bonus claimed' : 'Not cleared — first clear grants double coins and +50% XP'}</b></div><div class="stat-row"><span>Clear rewards</span><b>${formatCoins(BigInt(def.coins))} coins · ${formatNum(def.xp)} XP</b></div></div></div>
      <div><div class="card"><h3>Boss: ${escapeHtml(def.boss.name)}</h3><div class="small muted" style="line-height:1.55">${escapeHtml(def.boss.desc)}</div><div class="small" style="margin-top:6px"><b>Mechanic:</b> ${escapeHtml(def.mechanic)}</div><div class="small muted" style="margin-top:4px">HP ${formatNum(def.boss.hp)} · ATK ${formatNum(def.boss.atk)}</div></div>
        <div class="card"><h3>Set Gear Drops</h3>${sets.map((s) => `<div class="set-row"><b>${escapeHtml(s!.name)}</b> <span class="muted">${s!.pieces.length} pieces, only from dungeon bosses</span></div>`).join('')}<div class="small muted" style="margin-top:6px">The boss always drops one set piece. A second roll at your rare drop chance (base 10%, +10% with Scroll of Item Amp) can drop a bonus piece. Stones and scrolls can also drop.</div></div></div></div>
      <div class="card"><h3>Monsters</h3><div class="small muted">${enemies.map((m) => `${escapeHtml(m!.name)} (Lv ${m!.level})`).join(' · ') || 'Unknown'}</div></div>
      <div class="action-row"><button class="btn primary" data-a="enterDungeon">Enter ${escapeHtml(def.name)}</button><span class="small muted">You can leave at any time from the glowing exit portal near the entrance.</span></div>`;
    return this.wrap({ title: 'Dungeon Portal', sub: `Level ${def.level} · ${def.theme}`, size: 'wide', body });
  }

  // ============================================================ JOB MASTER
  private renderJob(): string {
    const g = this.game; const save = g.save; const lvl = g.level;
    const info = nextJobChangeInfo(save);
    const current = jobFor(save.lineId, save.tier);
    let changeHtml = '';
    if (info.kind === 'choose') {
      const sel = this.selectedJob ?? JOB_LINES[0].id;
      changeHtml = `<div class="card"><h3>Choose your first job</h3><div class="job-cards">${JOB_LINES.map((l) => `<button class="job-card ${sel === l.id ? 'selected' : ''}" data-a="pickJob" data-id="${l.id}"><h4>${escapeHtml(l.name)}</h4><div class="role">${escapeHtml(l.role)}</div><p>First form: ${escapeHtml(l.tiers[0].name)} → ${escapeHtml(l.tiers[1].name)} (Lv 60) → ${escapeHtml(l.tiers[2].name)} (Lv 150).</p><div class="weapon">${l.weapon}</div></button>`).join('')}</div>
        <div class="action-row"><button class="btn primary" data-a="chooseJob" data-id="${sel}">Become ${escapeHtml(jobLine(sel)?.tiers[0].name ?? '')}</button><span class="small muted">This choice is permanent for this hero line. A restat is free while you are here.</span></div></div>`;
    } else if (info.kind === 'advance' || info.kind === 'ascend') {
      const line = jobLine(save.lineId)!; const tier = info.kind === 'advance' ? 1 : 2; const next = line.tiers[tier];
      const prevTier = tier - 1; const preview = skillsFor(next.id).slice(0, 6);
      changeHtml = `<div class="card"><h3>Job Change: ${escapeHtml(current.name)} → ${escapeHtml(next.name)}</h3>
        <div class="small muted" style="line-height:1.55">Advance to your ${tier === 1 ? 'second' : 'final'} job form. Your gear, level and attributes stay. Your six class skills are replaced by the new set below. A restat is free while you are here.</div>
        <div class="premium-grid" style="margin-top:10px">${preview.map((s) => `<div class="premium-card" style="gap:3px"><div style="display:flex;gap:8px;align-items:center"><span style="font-size:22px">${s.icon}</span><h4>${escapeHtml(s.name)}</h4></div><p>${escapeHtml(s.desc)}</p><div class="small muted">${s.mp} MP · ${s.cd}s</div></div>`).join('')}</div>
        <div class="action-row"><button class="btn primary" data-a="advanceJob">Advance to ${escapeHtml(next.name)}</button></div></div>`;
    } else if (info.kind === 'wait') {
      changeHtml = `<div class="card"><h3>Next Job Change</h3><div class="small muted">${escapeHtml(info.text)}. Your XP stops at the job gate until you change job at a Job Master.</div></div>`;
    } else {
      changeHtml = `<div class="card"><h3>Job Master</h3><div class="small muted">${escapeHtml(current.name)} is the final form of the ${escapeHtml(jobLine(save.lineId)?.name ?? '')} line. Only Rebirth remains.</div></div>`;
    }
    const canRestat = canRestatNow(save);
    const canRb = lvl >= REBIRTH_LEVEL;
    const rbBonus = save.rebirths * REBIRTH_STAT_BONUS * 100, rbXp = save.rebirths * REBIRTH_XP_BONUS * 100;
    const rebirth = `<div class="card" style="border-color:rgba(180,140,255,0.35)"><h3>Rebirth <span class="pill-note" style="float:right">${save.rebirths} done</span></h3>
      <div class="small muted" style="line-height:1.6">Unlocks at level ${REBIRTH_LEVEL}. Rebirth resets your level and XP to 1 / 0 and refunds every spent attribute point. You keep your job, gear, bag, bank and quests. Each rebirth grants a permanent <b>+5% to all stats</b> and <b>+8% XP</b>, stacking without limit.</div>
      <div class="stat-row" style="margin-top:8px"><span>Current bonus</span><b>+${Math.round(rbBonus)}% power · +${Math.round(rbXp)}% XP</b></div>
      <div class="stat-row"><span>After one more rebirth</span><b class="gold">+${Math.round(rbBonus + 5)}% power · +${Math.round(rbXp + 8)}% XP</b></div>
      ${canRb ? `<div class="action-row"><button class="btn ${this.confirmRebirth ? 'danger' : 'primary'}" data-a="rebirth">${this.confirmRebirth ? `Confirm Rebirth — reset level to 1 (you are level ${lvl})` : `Rebirth at Level ${lvl}`}</button>${this.confirmRebirth ? '<button class="btn secondary" data-a="rebirthCancel">Cancel</button>' : ''}</div>`
        : `<div class="small muted" style="margin-top:8px">You are level ${lvl}. Reach level ${REBIRTH_LEVEL} to rebirth${LEVEL_CAP ? ` (level cap ${LEVEL_CAP})` : ''}.</div>`}
    </div>`;
    const body = `<div class="small muted" style="margin-bottom:10px">Job Master ${escapeHtml(this.data?.npcName ?? '')} · Your current job: <b class="gold">${escapeHtml(current.name)}</b> (level ${lvl})</div>
      ${changeHtml}
      ${rebirth}
      ${this.attrBlock()}
      <div class="card"><h3>Restat Rules</h3><div class="small muted" style="line-height:1.55">Attributes can be reset <b>only</b> at a Job Master, and only while a Job Change is pending (level 15, 60 or 150) or a Rebirth is available (level ${REBIRTH_LEVEL}+). ${canRestat.allowed ? '<span class="good">A restat is available to you now.</span>' : `Currently unavailable: ${escapeHtml(canRestat.reason)}`} You cannot restat from the field, from your hero sheet, or at any other NPC.</div></div>`;
    return this.wrap({ title: 'Job Master', sub: `${escapeHtml(current.name)} · Next: ${escapeHtml(info.text)}`, size: 'wide', body, foot: `<span>Leaving the Job Master ends this service. Pending job change or rebirth is still available next time you speak to a Job Master.</span>` });
  }

  // ============================================================ FORGE
  private upgradeables(): { inst: ItemInstance; base: ItemBase; where: string }[] {
    const g = this.game; const out: { inst: ItemInstance; base: ItemBase; where: string }[] = [];
    const ok = (b: ItemBase): boolean => (b.kind === 'weapon' || b.kind === 'armor' || b.kind === 'accessory') && !!b.slot;
    for (const { slot } of SLOT_ORDER) { const inst = g.save.equipment[slot as Slot]; if (!inst) continue; const b = this.itemById(inst.baseId); if (b && ok(b)) out.push({ inst, base: b, where: 'Equipped' }); }
    for (const inst of g.save.inventory) { const b = this.itemById(inst.baseId); if (b && ok(b)) out.push({ inst, base: b, where: 'Bag' }); }
    return out;
  }
  private renderForge(): string {
    const g = this.game; const items = this.upgradeables();
    if (!this.selectedUid || !items.some((i) => i.inst.uid === this.selectedUid)) this.selectedUid = items[0]?.inst.uid ?? null;
    const list = items.map(({ inst, base }) => `<div class="item-card ${this.selectedUid === inst.uid ? 'selected' : ''}" data-a="forgeSelect" data-uid="${inst.uid}"><span class="ico">${base.icon}</span><span class="meta" style="min-width:0"><div class="nm rarity-${base.rarity}">${escapeHtml(base.name)}</div><div class="ds">${base.kind === 'accessory' ? 'Accessory' : 'Gear'} · +${inst.plus} / +${isAccessorySlot(base.slot as Slot) ? 20 : 10}</div></span></div>`).join('');
    let detail = `<div class="card"><div class="small muted">Select a piece of gear or an accessory to upgrade it.</div></div>`;
    const sel = items.find((i) => i.inst.uid === this.selectedUid);
    if (sel) {
      const { inst, base } = sel;
      const accessory = isAccessorySlot(base.slot as Slot); const max = accessory ? 20 : 10;
      const maxTier = minStoneFor(accessory, inst.plus + 1);
      if (this.selectedStone < maxTier) this.selectedStone = maxTier;
      const info = g.canUpgradeFor(inst.uid, this.selectedStone); const plan = info.plan;
      const stoneInfo = (accessory ? ACC_STONES : GEAR_STONES)[this.selectedStone - 1];
      const stones = (accessory ? ACC_STONES : GEAR_STONES).map((st) => {
        const owned = countCarried(g.save, st.id);
        const p = g.canUpgradeFor(inst.uid, st.tier).plan;
        const isMin = st.tier >= minStoneFor(accessory, inst.plus + 1);
        return `<button class="stone-opt ${this.selectedStone === st.tier ? 'selected' : ''} ${isMin ? '' : 'no'}" data-a="stone" data-tier="${st.tier}" ${isMin ? '' : 'disabled'} title="${escapeHtml(st.name)}"><span>Tier ${st.tier} · ${escapeHtml(st.name.replace(' Upgrade Stone', ''))}</span><small>${p.ok ? `${p.chance}% chance` : `${Math.max(0, p.chance)}% · needs higher tier`} · you own ${owned}</small></button>`;
      }).join('');
      const scrollName = accessory ? 'V-Scroll' : 'K-Scroll';
      const scrollHave = plan.scrollCount > 0 ? countCarried(g.save, plan.scrollId!) : 0;
      const feeTxt = formatCoins(plan.fee);
      const atMax = inst.plus >= max;
      const canAttempt = !this.forgeBusy && plan.ok && info.hasStone && info.hasScroll && info.enoughCoins && !atMax;
      const req = (ok: boolean, txt: string): string => `<div class="kv"><span>${ok ? '✔' : '✘'} ${txt}</span></div>`;
      detail = `<div class="card"><h3 style="text-transform:none;letter-spacing:0.02em;font-size:15px;color:#ffe8b4">${escapeHtml(base.name)} <span class="plus-badge">+${inst.plus}</span> <span class="pill-note" style="float:right">${sel.where}</span></h3>
        <div class="kv"><span class="muted">Target</span><b>${atMax ? 'Maximum reached' : `+${inst.plus} → +${plan.target}`}</b></div>
        <div class="kv"><span class="muted">Success chance</span><b style="color:${plan.chance >= 80 ? '#8affa8' : plan.chance >= 50 ? '#ffd27a' : '#ff9a8a'}">${plan.chance}%</b></div>
        <div class="chance-bar"><i style="width:${plan.chance}%"></i></div>
        <div class="small" style="margin-bottom:4px">Choose a stone tier (higher tiers than required add success chance${accessory ? ' (+5% per tier)' : ' (+10% per tier)'})</div>
        <div class="stone-picker">${stones}</div>
        <div class="hr"></div>
        ${req(info.hasStone, `1 × ${stoneInfo.name} (you own ${countCarried(g.save, stoneInfo.id)})`)}
        ${plan.scrollCount > 0 ? req(info.hasScroll, `1 × ${scrollName} (you own ${scrollHave})`) : '<div class="kv"><span class="muted">No scroll needed up to +3</span></div>'}
        ${req(info.enoughCoins, `${feeTxt} Omega Coins (you have ${formatCoins(g.getCoins())})`)}
        <div class="small muted" style="margin:8px 0 10px;line-height:1.5">Failure never breaks or downgrades the item. Every attempt consumes the stone, the scroll (if required) and the fee.</div>
        <button class="btn primary" data-a="forge" ${canAttempt ? '' : 'disabled'}>${atMax ? 'Maximum Upgrade Level' : this.forgeBusy ? 'Forging…' : `Forge +${plan.target} · ${plan.chance}%`}</button>
        <div class="small muted" style="margin-top:8px">${!plan.ok && plan.reason ? escapeHtml(plan.reason) : ''}${atMax ? '' : plan.ok && !canAttempt && !this.forgeBusy ? 'Gather the missing materials first.' : ''}</div>
      </div>`;
    }
    const resultHtml = this.forgeResult ? `<div class="forge-result show ${this.forgeResult.success ? 'good' : 'bad'}">${escapeHtml(this.forgeResult.text)}</div>` : '';
    const stage = `<div class="forge-stage"><canvas id="forge-canvas" width="360" height="330"></canvas><div class="forge-glow"></div><div class="forge-sparks ${this.forgeBusy ? 'pop' : ''}"></div><div class="forge-hammer ${this.forgeBusy ? 'strike' : ''}">🔨</div>${resultHtml}</div>`;
    const body = `<div class="forge-layout"><div>${stage}<div class="small muted" style="margin-top:8px;line-height:1.5">Forge Masters temper gear up to +10 and accessories up to +20. K-Scrolls are required for gear +4 and above; V-Scrolls are required for every accessory upgrade. Upgrade stones drop from monsters, bosses and the Arena, and the citadel stone and scroll merchant sells them for Omega Coins. When you are signed in, the server rolls every upgrade.</div>
      <div class="card" style="margin-top:10px"><h3>Your Upgrade Materials</h3>${[...GEAR_STONES, ...ACC_STONES].map((st) => `<div class="kv"><span class="muted">${escapeHtml(st.name)}</span><b>${countCarried(g.save, st.id)}</b></div>`).join('')}<div class="kv"><span class="muted">K-Scroll</span><b>${countCarried(g.save, K_SCROLL)}</b></div><div class="kv"><span class="muted">V-Scroll</span><b>${countCarried(g.save, V_SCROLL)}</b></div></div></div>
      <div><div class="card"><h3>Choose an Item</h3>${list ? `<div class="item-grid">${list}</div>` : '<div class="small muted">You have no upgradeable gear. Equip a weapon or armor and return.</div>'}</div>${detail}</div></div>`;
    return this.wrap({ title: 'Forge', sub: `${escapeHtml(this.data?.npcName ?? 'Forge Master')} · Anvil of the Golden Oath`, size: 'wide', body });
  }
  private setupForgePreview(): void {
    const cv = this.backdrop.querySelector('#forge-canvas') as HTMLCanvasElement | null; if (!cv) return;
    if (!this.preview) this.preview = new ForgePreview(this.game.renderer);
    const sel = this.upgradeables().find((i) => i.inst.uid === this.selectedUid);
    if (sel) {
      const colorHex = new THREE.Color(RARITY_COLORS[sel.base.rarity] ?? '#ffc83a').getHex();
      const key = `${sel.base.id}:${sel.inst.plus}`;
      if (key !== this.previewKindKey) { this.previewKindKey = key; this.preview.setItem(sel.base.kind, colorHex, sel.inst.plus); }
    }
    this.preview.attach(cv); this.preview.start();
  }
  private setupHeroPreview(): void {
    const cv = this.backdrop.querySelector('#hero-canvas') as HTMLCanvasElement | null; if (!cv) return;
    if (!this.heroPreview) this.heroPreview = new HeroPreview(this.game.renderer);
    const save = this.game.save; const tier = save.tier ?? 0;
    const fashion = save.activeFashion && this.game.hasFashion(save.activeFashion) ? findFashion(save.activeFashion) ?? null : null;
    const swordId = this.game.equippedSwordLook, armorId = this.game.equippedArmorLook, gearShown = this.game.gearShown();
    const weaponEquipped = this.game.equippedWeapon;
    const slots = this.game.equippedGearSlots, looks = this.game.equippedGearLooks;
    const slotBits = ['helm', 'chest', 'gauntlets', 'leggings', 'boots'] as const;
    const slotKey = slotBits.map((s) => slots[s] ? '1' : '0').join('');
    const lookKey = slotBits.map((s) => looks[s] ?? '').join(',');
    const key = `${save.lineId ?? ''}:${tier}:${save.race ?? ''}:${fashion?.id ?? ''}:${swordId ?? ''}:${weaponEquipped ? '1' : '0'}:${armorId ?? ''}:${gearShown ? '1' : '0'}:${slotKey}:${lookKey}`;
    if (key !== this.heroPreviewKey) { this.heroPreviewKey = key; this.heroPreview.setHero(save.lineId, tier, fashion, swordId, armorId, weaponEquipped, gearShown, slots, looks, save.race); }
    this.heroPreview.attach(cv); this.heroPreview.start();
  }

  // ============================================================ SHOP
  private renderShop(): string {
    const g = this.game; const townId = this.data?.townId ?? 'hearthvale';
    const tax = g.citadelTax(); const taxOwner = g.save.citadels?.[g.continentId];
    const taxLine = tax > 0 ? `<b class="gold">${tax}% citadel sales tax</b> is added to every purchase here (set by ${escapeHtml(taxOwner?.guildName ?? 'the owning guild')}). The tax goes to that guild's bank.` : 'No citadel sales tax is active in this citadel.';
    const shelf = (b: ItemBase): bigint => (BigInt(b.price) * BigInt(100 + tax) + 99n) / 100n;
    const shop = g.content.shops.get(townId) ?? g.content.shops.values().next().value;
    const items = (shop?.items ?? []).map((id) => this.itemById(id)).filter((b): b is ItemBase => !!b);
    const cards = items.map((b) => {
      const afford = g.getCoins() >= shelf(b);
      const desc = b.kind === 'consumable' || b.kind === 'scroll' ? b.desc : b.desc;
      return `<div class="item-card ${this.selectedShopId === b.id ? 'selected' : ''}" data-a="shopSelect" data-id="${b.id}" style="align-items:flex-start;flex-wrap:wrap">
        <span class="ico">${b.icon}</span><span class="meta" style="flex:1;min-width:0"><div class="nm rarity-${b.rarity}">${escapeHtml(b.name)}</div><div class="ds">${b.kind}${b.slot ? ` · ${this.slotLabel(b.slot)}` : ''} · ${formatCoins(shelf(b))} 🪙</div><div class="small muted" style="white-space:normal;line-height:1.4;margin-top:3px">${escapeHtml(desc)}</div></span>
        <button class="btn tiny ${afford ? 'primary' : ''}" data-a="buy" data-id="${b.id}" data-qty="1" ${afford ? '' : 'disabled'}>Buy</button>
        ${b.stack ? `<button class="btn tiny secondary" data-a="buy" data-id="${b.id}" data-qty="5" ${g.getCoins() >= shelf(b) * 5n ? '' : 'disabled'}>×5</button>` : ''}
      </div>`;
    }).join('');
    // Selected item detail.
    let detail = '';
    const selBase = this.selectedShopId ? this.itemById(this.selectedShopId) : null;
    if (selBase) {
      const fake: ItemInstance = { uid: 'preview', baseId: selBase.id, plus: 0, count: 1 };
      detail = this.itemDetail(fake, selBase, (selBase.slot ?? 'weapon') as Slot, `<button class="btn small primary" data-a="buy" data-id="${selBase.id}" data-qty="1" ${g.getCoins() >= shelf(selBase) ? '' : 'disabled'}>Buy for ${formatCoins(shelf(selBase))} 🪙</button>`);
    }
    const body = `<div class="cols"><div><div class="card"><div class="small muted" style="line-height:1.5">Merchant ${escapeHtml(this.data?.npcName ?? '')} sells potions, scrolls, keys and basic equipment. <b>Upgrade stones are sold by the stone and scroll merchant</b> in the citadel. You have <b class="gold">${formatCoins(g.getCoins())} Omega Coins</b>. <span style="color:#ffe2a0">${taxLine}</span></div></div>
      <div class="item-grid" style="grid-template-columns:repeat(auto-fill,minmax(250px,1fr))">${cards || '<div class="small muted">This merchant has nothing in stock.</div>'}</div></div>
      <div>${detail || '<div class="card small muted">Select an item to read its full description.</div>'}</div></div>`;
    return this.wrap({ title: 'Merchant', sub: `Prices in Omega Coins · ${items.length} wares`, size: 'wide', body });
  }

  // ============================================================ STONE & SCROLL MERCHANT
  private renderStones(): string {
    const g = this.game;
    const tax = g.citadelTax(); const taxOwner = g.save.citadels?.[g.continentId];
    const taxLine = tax > 0 ? `<b class="gold">${tax}% citadel sales tax</b> is added to every purchase here (set by ${escapeHtml(taxOwner?.guildName ?? 'the owning guild')}). The tax goes to that guild's bank.` : 'No citadel sales tax is active in this citadel.';
    const shelf = (b: ItemBase): bigint => (BigInt(b.price) * BigInt(100 + tax) + 99n) / 100n;
    const wares = STONE_SHOP_IDS.map((id) => this.itemById(id)).filter((b): b is ItemBase => !!b);
    const group = (title: string, pred: (b: ItemBase) => boolean, note: string): string => {
      const list = wares.filter(pred);
      if (!list.length) return '';
      const cards = list.map((b) => {
        const afford = g.getCoins() >= shelf(b);
        return `<div class="item-card ${this.selectedShopId === b.id ? 'selected' : ''}" data-a="shopSelect" data-id="${b.id}" style="align-items:flex-start"><span class="ico">${b.icon}</span><span class="meta" style="flex:1;min-width:0"><div class="nm rarity-${b.rarity}">${escapeHtml(b.name)}</div><div class="ds">${formatCoins(shelf(b))} 🪙 · you carry ${countCarried(g.save, b.id)}</div></span><button class="btn tiny ${afford ? 'primary' : ''}" data-a="buy" data-id="${b.id}" data-qty="1" ${afford ? '' : 'disabled'}>Buy</button>${b.stack ? `<button class="btn tiny secondary" data-a="buy" data-id="${b.id}" data-qty="5" ${g.getCoins() >= shelf(b) * 5n ? '' : 'disabled'}>×5</button>` : ''}</div>`;
      }).join('');
      return `<div class="card"><h3>${title}</h3><div class="small muted" style="margin-bottom:8px;line-height:1.5">${note}</div><div class="item-grid" style="grid-template-columns:repeat(auto-fill,minmax(240px,1fr))">${cards}</div></div>`;
    };
    let detail = '';
    const selBase = this.selectedShopId ? this.itemById(this.selectedShopId) : null;
    if (selBase) {
      const fake: ItemInstance = { uid: 'preview', baseId: selBase.id, plus: 0, count: 1 };
      detail = this.itemDetail(fake, selBase, (selBase.slot ?? 'weapon') as Slot, `<button class="btn small primary" data-a="buy" data-id="${selBase.id}" data-qty="1" ${g.getCoins() >= shelf(selBase) ? '' : 'disabled'}>Buy for ${formatCoins(shelf(selBase))} 🪙</button>`);
    }
    const body = `<div class="card"><div class="small muted" style="line-height:1.5">${escapeHtml(this.data?.npcName ?? 'Stone and Scroll Merchant')} sells upgrade stones, scrolls, dungeon keys and potions for Omega Coins. Any tier you buy is added to your bag. You have <b class="gold">${formatCoins(g.getCoins())} Omega Coins</b>. <span style="color:#ffe2a0">${taxLine}</span></div></div>
      <div class="cols"><div>
        ${group('Upgrade Stones', (b) => b.kind === 'stone_eq' || b.kind === 'stone_acc', 'Gear stones temper weapons, armor and boots up to +10. Accessory stones temper amulets, earrings, bracelets and rings up to +20. A failed upgrade never breaks or downgrades your item.')}
        ${group('Scrolls, Keys & Potions', (b) => b.kind !== 'stone_eq' && b.kind !== 'stone_acc' && (b.kind as string) !== 'trophy', 'K-Scrolls are used for gear +4 and above; V-Scrolls are used for every accessory upgrade. A Dungeon Key opens the next dungeon in the current continent.')}
        ${group('Holiday Trophies', (b) => (b.kind as string) === 'trophy', 'Seasonal drops from the holiday bosses. Each event boss always drops its own trophy; you can sell trophies for Omega Coins.')}
      </div><div>${detail || '<div class="card small muted">Select a ware to read its full description.</div>'}</div></div>`;
    return this.wrap({ title: 'Stone & Scroll Merchant', sub: `${escapeHtml(this.data?.npcName ?? 'Citadel merchant')} · ${wares.length} wares`, size: 'wide', body });
  }

  // ============================================================ MAILBOX (server-backed player-to-player mail when online)
  private async loadServerMail(): Promise<void> {
    this.mailLoading = true;
    const r = await api('/api/mail/list');
    this.mailLoading = false;
    if (r.ok && Array.isArray(r.data.mail)) { this.mailServer = r.data.mail; if (this.kind === 'mailbox') this.render(); }
    else this.mailServer = [];
  }
  private async serverMailOp(path: string, body: any, msg: string): Promise<void> {
    const r = await api(path, { method: 'POST', body });
    this.ui.toast(String(r.data?.message ?? r.data?.error ?? msg), r.ok ? 'good' : 'warn');
    await this.loadServerMail();
  }
  private renderMailbox(): string {
    const g = this.game;
    if (g.onlineAssets) {
      if (this.mailServer === null) {
        if (!this.mailLoading) void this.loadServerMail();
        return this.wrap({ title: 'Mailbox', sub: 'Citadel post · server delivery', size: 'wide', body: '<div class="card small muted">Loading your letters from the server…</div>' });
      }
      const mail = this.mailServer;
      const rows = mail.map((mm) => {
        const date = new Date(mm.ts).toLocaleString();
        return `<div class="card" style="padding:10px 12px;margin-bottom:8px">
          <div style="display:flex;justify-content:space-between;gap:8px;align-items:center"><b style="font-size:13px;color:${mm.read ? '#cfdcee' : '#ffe8b4'}">${mm.read ? '✉' : '📩'} ${escapeHtml(mm.subject)}</b><span class="small muted">${escapeHtml(date)}</span></div>
          <div class="small muted" style="margin:2px 0 4px">From ${escapeHtml(mm.from)}</div>
          <div class="small" style="line-height:1.5;color:#cfdcee">${escapeHtml(mm.body)}</div>
          <div class="action-row" style="margin-top:6px">${mm.read ? '' : `<button class="btn tiny secondary" data-a="mailRead" data-id="${mm.id}">Mark read</button>`}<button class="btn tiny danger" data-a="mailDelete" data-id="${mm.id}">Delete</button></div>
        </div>`;
      }).join('');
      const body = `<div class="cols"><div>
        <div class="card"><h3>Inbox <span class="pill-note" style="float:right">${mail.length} letters</span></h3>
          ${rows || '<div class="small muted">Your mailbox is empty. Welcome letters, notices and player mail arrive here.</div>'}
        </div></div>
        <div><div class="card"><h3>Write a Letter</h3>
          <div class="small muted" style="line-height:1.5;margin-bottom:8px">Send a letter to another adventurer by hero name or account name. Delivery is handled by the server and the letter appears in their mailbox.</div>
          <label class="small muted" for="mail-to">Recipient</label><input id="mail-to" type="text" maxlength="24" placeholder="Hero or account name" style="width:100%;margin:4px 0 8px" />
          <label class="small muted" for="mail-subj">Subject</label><input id="mail-subj" type="text" maxlength="60" placeholder="Subject" style="width:100%;margin:4px 0 8px" />
          <label class="small muted" for="mail-body">Message</label><textarea id="mail-body" maxlength="500" rows="4" placeholder="Write your message…" style="width:100%;margin:4px 0 8px"></textarea>
          <button class="btn primary" data-a="mailSend">Send Letter</button>
          <button class="btn small secondary" data-a="mailRefresh" style="margin-left:6px">Refresh</button>
        </div></div></div>`;
      return this.wrap({ title: 'Mailbox', sub: 'Citadel post · server delivery', size: 'wide', body });
    }
    const mail = g.save.mail ?? [];
    const rows = mail.map((mm) => {
      const date = new Date(mm.ts).toLocaleString();
      return `<div class="card" style="padding:10px 12px;margin-bottom:8px">
        <div style="display:flex;justify-content:space-between;gap:8px;align-items:center"><b style="font-size:13px;color:${mm.read ? '#cfdcee' : '#ffe8b4'}">${mm.read ? '✉' : '📩'} ${escapeHtml(mm.subject)}</b><span class="small muted">${escapeHtml(date)}</span></div>
        <div class="small muted" style="margin:2px 0 4px">From ${escapeHtml(mm.from)}</div>
        <div class="small" style="line-height:1.5;color:#cfdcee">${escapeHtml(mm.body)}</div>
        <div class="action-row" style="margin-top:6px">${mm.read ? '' : `<button class="btn tiny secondary" data-a="mailRead" data-id="${escapeHtml(mm.id)}">Mark read</button>`}<button class="btn tiny danger" data-a="mailDelete" data-id="${escapeHtml(mm.id)}">Delete</button></div>
      </div>`;
    }).join('');
    const body = `<div class="cols"><div>
      <div class="card"><h3>Inbox <span class="pill-note" style="float:right">${mail.length} / 40</span></h3>
        ${rows || '<div class="small muted">Your mailbox is empty. Welcome letters and citadel notices arrive here.</div>'}
      </div></div>
      <div><div class="card"><h3>Write a Letter</h3>
        <div class="small muted" style="line-height:1.5;margin-bottom:8px">Player-to-player mail is delivered by the server. Sign in to an account to send letters to other players. This offline save keeps letters in your own mailbox only.</div>
        <label class="small muted" for="mail-to">Recipient</label><input id="mail-to" type="text" maxlength="20" placeholder="Hero name" style="width:100%;margin:4px 0 8px" />
        <label class="small muted" for="mail-subj">Subject</label><input id="mail-subj" type="text" maxlength="60" placeholder="Subject" style="width:100%;margin:4px 0 8px" />
        <label class="small muted" for="mail-body">Message</label><textarea id="mail-body" maxlength="500" rows="4" placeholder="Write your message…" style="width:100%;margin:4px 0 8px"></textarea>
        <button class="btn primary" data-a="mailSend">Send Letter</button>
      </div></div></div>`;
    return this.wrap({ title: 'Mailbox', sub: 'Citadel post · letters and notices', size: 'wide', body });
  }

  // ============================================================ BANK
  private renderBank(): string {
    const g = this.game; const save = g.save;
    const bagRows = save.inventory.map((inst) => {
      const b = this.itemById(inst.baseId); if (!b) return '';
      return `<div class="town-row"><span>${b.icon} <span class="rarity-${b.rarity}">${escapeHtml(b.name)}${inst.plus > 0 ? ` +${inst.plus}` : ''}</span>${inst.count > 1 ? ` ×${inst.count}` : ''}</span><button class="btn tiny secondary" data-a="deposit" data-uid="${inst.uid}">Deposit</button></div>`;
    }).join('');
    const bankRows = save.bank.map((inst) => {
      const b = this.itemById(inst.baseId); if (!b) return '';
      return `<div class="town-row"><span>${b.icon} <span class="rarity-${b.rarity}">${escapeHtml(b.name)}${inst.plus > 0 ? ` +${inst.plus}` : ''}</span>${inst.count > 1 ? ` ×${inst.count}` : ''}</span><button class="btn tiny secondary" data-a="withdraw" data-uid="${inst.uid}">Withdraw</button></div>`;
    }).join('');
    const rate = formatCoins(OMEGA_PER_DIAMOND);
    const body = `<div class="card"><h3>Currency Exchange</h3>
      <div class="stat-row"><span>Omega Coins</span><b>${formatCoins(g.getCoins())} 🪙</b></div>
      <div class="stat-row"><span>Crystal Diamonds</span><b>${formatCoins(g.getDiamonds())} 💎</b></div>
      <div class="small muted" style="margin:8px 0;line-height:1.5">1 Crystal Diamond costs <b>${rate} Omega Coins</b>. Selling a Crystal Diamond returns ${rate} Omega Coins. Crystal Diamonds are the currency shown beside Omega Coins; premium shop items are paid in real USD and are separate.</div>
      <div class="action-row"><button class="btn small primary" data-a="diaBuy" data-n="1" ${g.getCoins() >= OMEGA_PER_DIAMOND ? '' : 'disabled'}>Buy 1 💎 for ${rate} 🪙</button><button class="btn small secondary" data-a="diaSell" data-n="1" ${g.getDiamonds() >= 1n ? '' : 'disabled'}>Sell 1 💎 for ${rate} 🪙</button></div>
    </div>
    <div class="cols"><div class="card"><h3>Bag <span class="muted" style="float:right;letter-spacing:0;text-transform:none">${save.inventory.length}/${INVENTORY_SIZE}</span></h3><div class="town-list" style="max-height:430px">${bagRows || '<div class="small muted">Bag is empty.</div>'}</div></div>
      <div class="card"><h3>Bank <span class="muted" style="float:right;letter-spacing:0;text-transform:none">${save.bank.length}/${BANK_SIZE} slots</span></h3><div class="town-list" style="max-height:430px">${bankRows || '<div class="small muted">Bank is empty. Deposit items to keep them safe and free bag space.</div>'}</div></div></div>`;
    return this.wrap({ title: 'Bank', sub: `${escapeHtml(this.data?.npcName ?? 'Banker')} · Storage and currency exchange`, size: 'wide', body });
  }

  // ============================================================ GUILDHOUSE + GUILD / SIEGES
  private guildSection(): string {
    const g = this.game; const guild: any = (g.save as any).guild; const owners = g.save.citadels ?? {}; const st = g.save.siege;
    const siegeTxt = st ? (st.open ? `<b style="color:#8affa8">Siege window is OPEN now.</b> It ends at ${escapeHtml(new Date(st.endsAt).toLocaleTimeString())}.` : `Siege window is closed. Next window: ${escapeHtml(new Date(st.nextAt).toLocaleString())}.`) : 'Siege schedule loads from the server.';
    const ownerRows = CONTINENTS.map((c, i) => { const o = owners[i]; return o ? `<div class="kv"><span class="muted">${escapeHtml(c.name)} Citadel</span><b>${escapeHtml(o.guildName)} · tax ${o.tax}%</b></div>` : ''; }).join('') || '<div class="small muted">No guild holds a citadel yet. The NPC garrison (defence 30) holds all citadels.</div>';
    let gCard = '';
    if (!guild) {
      gCard = `<div class="card"><h3>Found a Guild</h3><div class="small muted" style="line-height:1.5;margin-bottom:8px">Founding a guild costs <b>50,000 Omega Coins</b>. As leader you can attack citadel flags during the weekly siege window, set the sales tax where your guild holds a citadel, and your members get +5% XP while the guild holds at least one citadel.</div>
        <label class="small muted" for="guild-name">Guild name (3-24 letters)</label><input id="guild-name" type="text" maxlength="24" placeholder="Guild name" style="width:100%;margin:4px 0 8px" />
        <div class="action-row"><button class="btn primary" data-a="guildCreate" ${g.getCoins() >= 50000n ? '' : 'disabled'}>Found Guild — 50,000 🪙</button><span class="small muted">You have ${formatCoins(g.getCoins())} Omega Coins.${!g.onlineAssets ? ' Sign in to create a guild.' : ''}</span></div></div>`;
    } else {
      const members = (guild.members ?? []).map((m: any) => `<div class="kv"><span class="muted">${escapeHtml(m.name)} · Lv ${m.level}</span><b>${escapeHtml(m.role)}</b></div>`).join('');
      const atk = CONTINENTS.map((c, i) => {
        const o = owners[i]; const mine = o && o.guildId === guild.id; const can = !!st?.open && !mine;
        return `<button class="btn tiny ${can ? 'primary' : 'secondary'}" data-a="siegeAttack" data-c="${i}" ${can ? '' : 'disabled'} title="${mine ? 'Your guild holds this citadel.' : st?.open ? 'Attack this citadel flag (one attack per guild per window).' : 'The siege window is closed.'}">⚔ ${escapeHtml(c.name)}</button>`;
      }).join('');
      const ownedByUs = CONTINENTS.map((c, i) => { const o = owners[i]; return o && o.guildId === guild.id ? { c, i, o } : null; }).filter(Boolean) as { c: typeof CONTINENTS[number]; i: number; o: any }[];
      const taxCtl = ownedByUs.map(({ c, i, o }) => `<div class="card" style="padding:10px 12px;margin-bottom:8px"><b>${escapeHtml(c.name)} Citadel</b> <span class="muted small">— current tax ${o.tax}%</span><div class="action-row" style="margin-top:6px">${[0, 1, 2, 3, 4, 5, 6, 7].map((k) => `<button class="btn tiny ${o.tax === k ? 'primary' : 'secondary'}" data-a="setCitadelTax" data-c="${i}" data-tax="${k}">${k}%</button>`).join('')}</div><div class="small muted" style="margin-top:4px">Only the guild leader can change the tax. It applies to NPC shop purchases in this citadel and goes to the guild bank. Maximum 7%.</div></div>`).join('');
      const motd = String(guild.motd ?? '');
      const motdHtml = `<div class="card" style="padding:10px 12px;margin-bottom:8px;background:rgba(255,210,120,0.06)"><div class="small muted" style="text-transform:uppercase;letter-spacing:0.12em;font-size:10px">Message of the day</div><div class="small" style="line-height:1.5;color:#ffe8b4;margin-top:3px">${motd ? escapeHtml(motd) : 'No message of the day yet.'}</div><div class="action-row" style="margin-top:6px"><input id="guild-motd" type="text" maxlength="200" placeholder="Write a message for your guild…" value="${escapeHtml(motd)}" style="flex:1;min-width:140px" /><button class="btn tiny primary" data-a="guildSetMotd">Save MOTD</button></div><div class="small muted" style="margin-top:4px">Only the guild leader can change it. The server masks bad words with asterisks.</div></div>`;
      gCard = `<div class="card"><h3>${escapeHtml(guild.name)} <span class="pill-note" style="float:right">Guild bank ${formatCoins(BigInt(guild.bank || '0'))} 🪙</span></h3>${motdHtml}${members}
        <div class="hr"></div><div class="small muted" style="line-height:1.5">Ownership is mostly a title: your guild name and banner show on the citadel, members get +5% XP while the guild holds at least one citadel, and the leader sets the citadel sales tax (0-7%). No other control of the city passes to the guild.</div>
        <div class="action-row" style="margin-top:8px;flex-wrap:wrap">${atk}</div>
        ${this.guildNote ? `<div class="small" style="margin-top:6px;color:#ffe2a0">${escapeHtml(this.guildNote)}</div>` : ''}
        ${taxCtl || '<div class="small muted" style="margin-top:6px">Win a siege to set a sales tax in that citadel.</div>'}</div>`;
    }
    return `<div class="card"><h3>Weekly Citadel Sieges</h3><div class="small muted" style="line-height:1.5">Once a week the siege window opens (Saturday 18:00-22:00 UTC, 4 hours). Each guild may attack each citadel flag once per window. The server compares your attack score with the holder's score (or the NPC garrison at 30). The winner holds the citadel until the next siege.</div>
      <div class="small" style="margin-top:6px;color:#ffe2a0">${siegeTxt}</div><div style="margin-top:6px">${ownerRows}</div></div>${gCard}`;
  }
  private renderGuild(): string {
    const g = this.game; const gh = g.save.guildhouse;
    const guildHtml = this.guildSection();
    if (!gh.owned) {
      const body = `${guildHtml}<div class="card"><h3>Own a Guildhouse</h3><div class="small muted" style="line-height:1.6">A guildhouse is a private hall in a capital city where your guild can gather, store trophies and show off furniture. Once you buy the deed for <b>50,000 Omega Coins</b>, you can upgrade it twice (larger tiers add more furniture space) and fill it with furniture from this steward.</div>
        <div class="action-row"><button class="btn primary" data-a="guildBuy" ${g.getCoins() >= 50000n ? '' : 'disabled'}>Buy Deed — 50,000 Omega Coins</button><span class="small muted">You have ${formatCoins(g.getCoins())} Omega Coins.${g.getCoins() < 50000n ? ' Keep questing and clearing dungeons.' : ''}</span></div></div>`;
      return this.wrap({ title: 'Guild & Guildhouse', sub: escapeHtml(this.data?.npcName ?? '') + ' · Guild, sieges and your hall', size: 'wide', body });
    }
    const town = g.content.townsById.get(gh.townId);
    const cap = 6 + gh.tier * 8; const nextCost = gh.tier === 1 ? 75000n : 150000n;
    const room = gh.furniture.map((f) => { const def = FURNITURE.find((x) => x.id === f.id); return `<div class="furn" title="${escapeHtml(def?.name ?? f.id)}">${def?.icon ?? '🪑'}</div>`; }).join('') || '<div class="small muted">The hall is empty. Add furniture below.</div>';
    const catalog = FURNITURE.map((f) => `<div class="premium-card" style="padding:10px;gap:4px"><div class="art" style="height:62px;font-size:34px">${f.icon}</div><h4 style="font-size:13px">${escapeHtml(f.name)}</h4><div class="price" style="font-size:14px">${formatCoins(BigInt(f.price))} 🪙</div><button class="btn small ${g.getCoins() >= BigInt(f.price) ? 'primary' : ''}" data-a="guildFurn" data-id="${f.id}" ${gh.furniture.length >= cap || g.getCoins() < BigInt(f.price) ? 'disabled' : ''}>Place</button></div>`).join('');
    const placed = gh.furniture.map((f, i) => { const def = FURNITURE.find((x) => x.id === f.id); return `<div class="town-row"><span>${def?.icon ?? '🪑'} ${escapeHtml(def?.name ?? f.id)}</span><button class="btn tiny secondary" data-a="guildRemove" data-i="${i}">Remove</button></div>`; }).join('');
    const body = `${guildHtml}<div class="cols"><div><div class="card"><h3>${escapeHtml(town?.name ?? 'Capital')} Guildhouse <span class="pill-note" style="float:right">Size ${gh.tier}</span></h3>
        <div class="guild-room">${room}</div>
        <div class="kv" style="margin-top:8px"><span class="muted">Furniture placed</span><b>${gh.furniture.length} / ${cap}</b></div>
        ${gh.tier < 3 ? `<div class="action-row"><button class="btn small primary" data-a="guildUpgrade" ${g.getCoins() >= nextCost ? '' : 'disabled'}>Upgrade to Size ${gh.tier + 1} — ${formatCoins(nextCost)} 🪙</button></div>` : '<div class="small muted" style="margin-top:8px">Largest guildhouse size reached.</div>'}
      </div><div class="card"><h3>Placed Furniture</h3><div class="town-list" style="max-height:190px">${placed || '<div class="small muted">No furniture placed yet.</div>'}</div></div></div>
      <div><div class="card"><h3>Furniture Catalog</h3><div class="premium-grid" style="grid-template-columns:repeat(auto-fill,minmax(140px,1fr))">${catalog}</div></div></div></div>`;
    return this.wrap({ title: 'Guild & Guildhouse', sub: `Guild: ${escapeHtml((g.save as any).guild?.name ?? 'none')} · Hall in ${escapeHtml(town?.name ?? 'the capital')} · ${gh.furniture.length}/${cap} furniture`, size: 'wide', body });
  }

  // ============================================================ ARENA
  private bracket(): string { const l = this.game.level; return l >= 150 ? '150+' : l >= 60 ? '60–149' : l >= 15 ? '15–59' : 'Practice'; }
  private renderArena(): string {
    const g = this.game; const s = g.save;
    const body = `<div class="card"><h3>Arena Herald</h3><div class="small muted" style="line-height:1.6">Step into the golden ring. Practice duels use a level-scaled AI opponent. PvP duels match you with another online adventurer in your level bracket through the relay server (co-op grade: the server keeps HP and awards the win; movement is relayed by position updates).</div>
      <div class="arena-stats"><div class="arena-stat"><b>${s.arenaWins}</b><span>Wins</span></div><div class="arena-stat"><b>${s.arenaLosses}</b><span>Losses</span></div><div class="arena-stat"><b>${this.bracket()}</b><span>Your bracket</span></div></div>
      <div class="action-row"><button class="btn primary" data-a="arenaAI">Practice Duel vs AI</button>
        ${this.arenaQueued ? `<button class="btn danger" data-a="arenaCancel">Cancel PvP Search</button><span class="small muted">Searching for an opponent in bracket ${this.bracket()}…</span>` : `<button class="btn secondary" data-a="arenaQueue">Find PvP Match</button>`}
      </div>
      ${this.arenaNote ? `<div class="small" style="margin-top:8px;color:#ffe2a0">${escapeHtml(this.arenaNote)}</div>` : ''}
      <div class="small muted" style="margin-top:10px;line-height:1.5">Rewards on a win: ${formatCoins(BigInt(500 + g.level * 90))} Omega Coins, a burst of XP and a chance at upgrade stones. Mounts are disabled in the arena. ${g.networkConnected ? 'Relay server: <span class="good">connected</span>.' : 'Relay server: <span class="warn">offline</span> — PvP matchmaking needs the game server (npm run dev or npm start).'}</div>
    </div>`;
    return this.wrap({ title: 'Arena', sub: `Bracket ${this.bracket()} · ${g.networkConnected ? 'Online relay connected' : 'Offline (practice only)'}`, size: 'narrow', body });
  }

  // ============================================================ PARTY FINDER (dungeon parties of 3)
  private renderParty(): string {
    const g = this.game;
    const roleIcon: Record<string, string> = { tank: '🛡', healer: '✚', dps: '⚔' };
    const roleName: Record<string, string> = { tank: 'Tank', healer: 'Healer', dps: 'Damage' };
    const head = `<div class="card"><h3>How it works</h3><div class="small muted" style="line-height:1.6">Pick a dungeon and your role, then queue. The server joins 3 players into one party: queue alone, or invite players to a group first (right-click / long-press a player → <b>Invite to party</b>) and queue together. If real players do not fill the party in <b>60 seconds</b>, the server adds <b>AI mercenaries</b> for the missing roles (tank, healer, damage). They taunt, heal, use skills, follow you and scale to the dungeon level. Party members share XP and loot under the normal server rules. The run ends when everyone has left the dungeon or the boss is dead.</div></div>`;
    if (g.partyQueue) {
      const q = g.partyQueue; const left = Math.max(0, Math.ceil((q.fillAt - Date.now()) / 1000));
      const members = q.members.map((m) => `<div class="ph-row"><span class="ph-role">${roleIcon[m.role] ?? '⚔'}</span><span class="ph-name">${escapeHtml(m.name)}</span><span class="ph-tag">${roleName[m.role] ?? m.role}</span></div>`).join('');
      return this.wrap({ title: 'Party Finder', sub: 'Searching for a party', size: 'narrow', body: `${head}<div class="card"><h3>${escapeHtml(q.dungeonName)} <span class="pill-note">Lv ${q.level}</span></h3><div class="party-count">Finding players${q.groupSize > 1 ? ` (group of ${q.groupSize})` : ''}… AI allies in <b id="party-countdown">${left}s</b></div><div class="small muted" style="margin-bottom:6px">In queue (${q.members.length}/3):</div>${members}<div class="action-row" style="margin-top:10px"><button class="btn danger" data-a="partyCancel">Cancel search</button></div></div>` });
    }
    if (g.party) {
      const p = g.party;
      const rows = p.members.map((m) => `<div class="ph-row${m.ai ? ' ai' : ''}${m.token === g.localToken ? ' me' : ''}"><span class="ph-role">${roleIcon[m.role] ?? '⚔'}</span><span class="ph-name">${escapeHtml(m.name)}${m.token === g.localToken ? ' (you)' : ''}</span><span class="ph-tag">${roleName[m.role]} · Lv ${m.level}${m.ai ? ' · AI mercenary' : ''}</span></div>`).join('');
      return this.wrap({ title: 'Party Finder', sub: 'Your dungeon party', size: 'narrow', body: `<div class="card"><h3>${escapeHtml(p.dungeonName)} <span class="pill-note">Lv ${p.level}</span></h3>${rows}<div class="small muted" style="margin-top:8px;line-height:1.5">XP from kills is shared with every real member. Drops go to one real member in turn. The run ends when everyone has left the dungeon or the boss is dead.</div><div class="action-row" style="margin-top:10px"><button class="btn danger" data-a="partyLeave">Leave party and dungeon</button><button class="btn secondary" data-a="close">Back to game</button></div></div>` });
    }
    const list: DungeonDef[] = (g.content.dungeonsByContinent as any)[g.continentId] ?? [];
    if (!this.partyDungeonId || !list.some((d) => d.id === this.partyDungeonId)) this.partyDungeonId = list[0]?.id ?? null;
    const dRows = list.map((d) => `<button class="party-dungeon${d.id === this.partyDungeonId ? ' active' : ''}" data-a="partyDungeon" data-id="${escapeHtml(d.id)}"><b>${escapeHtml(d.name)}</b><span class="small muted">Lv ${(d as any).level ?? '?'}</span></button>`).join('') || '<div class="small muted">No dungeons on this continent.</div>';
    const roles = `<div class="action-row">${(['tank', 'healer', 'dps'] as const).map((r) => `<button class="btn tiny ${g.partyRole === r ? 'primary' : 'secondary'}" data-a="partyRole" data-role="${r}">${roleIcon[r]} ${roleName[r]}</button>`).join('')}</div>`;
    const grp = g.partyGroup;
    const grpRows = grp ? grp.members.map((m) => `<div class="ph-row"><span class="ph-role">👥</span><span class="ph-name">${escapeHtml(m.name)}${m.leader ? ' <span class="small muted">(leader)</span>' : ''}</span></div>`).join('') : '';
    const grpHtml = grp ? `<div class="card"><h3>Your group (${grp.members.length}/3)</h3>${grpRows}<div class="action-row" style="margin-top:8px"><button class="btn tiny secondary" data-a="partyLeaveGroup">Leave group</button></div></div>` : `<div class="small muted" style="margin-bottom:8px">Not in a group. Invite players with right-click / long-press → Invite to party, or queue alone.</div>`;
    const body = `${head}${grpHtml}<div class="card"><h3>Choose dungeon <span class="pill-note">Continent ${g.continentId + 1}</span></h3><div class="party-dungeons">${dRows}</div><div class="small muted" style="margin:8px 0 4px">Your role (the server fills missing roles with AI):</div>${roles}<div class="action-row" style="margin-top:10px"><button class="btn primary" data-a="partyQueue" data-mode="solo">Queue alone</button>${grp ? `<button class="btn secondary" data-a="partyQueue" data-mode="group">Queue with group (${grp.members.length})</button>` : ''}</div><div class="small muted" style="margin-top:8px">Server: ${g.networkConnected ? '<span class="good">connected</span>' : '<span class="warn">offline — the Party Finder needs the game server</span>'}</div></div>`;
    return this.wrap({ title: 'Party Finder', sub: 'Dungeon parties of 3 · auto matching · AI mercenaries after 60s', size: 'narrow', body });
  }

  // ============================================================ PREMIUM SHOP
  private renderPremium(): string {
    const g = this.game; const save = g.save;
    const wallet = Number((save as any).walletCents ?? (save as any).questExt?.walletCents ?? 0);
    const tabs: Tab[] = [
      { id: 'pet', label: 'Pickup Pets · $10', render: () => ({ title: '', body: '' }) },
      { id: 'mount', label: 'Mounts · $25', render: () => ({ title: '', body: '' }) },
      { id: 'fashion', label: 'Fashion · $15', render: () => ({ title: '', body: '' }) },
      { id: 'boost', label: 'Boosts · $2', render: () => ({ title: '', body: '' }) }
    ];
    let grid = '';
    if (this.tab === 'pet') {
      grid = `<div class="premium-grid">${PETS.map((p) => {
        const giftPet = save.trial?.petId === p.id; const giftActive = giftPet && Date.now() < save.trial.until; const owned = save.pets.includes(p.id) || giftActive; const active = save.activePet === p.id;
        const giftTag = giftPet && !save.pets.includes(p.id) ? (giftActive ? `<span class="owned-tag">Gift · ${g.trialDaysLeft()}d left</span>` : '<span class="owned-tag" style="color:#ff9a8a">Gift expired</span>') : '';
        return `<div class="premium-card"><div class="art">${p.icon}</div><div class="species">${escapeHtml(p.species)}</div><h4>${escapeHtml(p.name)} ${owned ? '<span class="owned-tag">Owned</span>' : ''}${giftTag}</h4><p>${escapeHtml(p.desc)} Pickup radius ${p.pickRadius} m.</p><div class="price">$${(p.priceUsd / 100).toFixed(2)} <span class="small muted">USD</span></div>
          <div class="action-row" style="margin-top:2px">${owned ? (active ? `<button class="btn small secondary" data-a="petActive" data-id="">Dismiss Pet</button>` : `<button class="btn small primary" data-a="petActive" data-id="${p.id}">Set Active</button>`) : `<button class="btn small primary" data-a="buyPremium" data-kind="pet" data-id="${p.id}" ${this.premiumProvider === null ? 'disabled' : ''}>Buy — $10.00</button>${wallet >= p.priceUsd ? `<button class="btn small secondary" data-a="walletBuy" data-kind="pet" data-id="${p.id}">Pay with wallet</button>` : ''}`}</div></div>`;
      }).join('')}</div>
      <div class="small muted" style="margin-top:10px">Pickup pets follow you everywhere (open world and dungeons), match your pace while mounted and automatically collect loot within their pickup radius. Only one pet can be active at a time; you keep every pet you buy.</div>`;
    } else if (this.tab === 'mount') {
      grid = `<div class="premium-grid">${MOUNTS.map((m) => {
        const owned = save.mounts.includes(m.id); const active = save.activeMount === m.id;
        return `<div class="premium-card"><div class="art">${m.icon}</div><div class="species">${escapeHtml(m.species)}</div><h4>${escapeHtml(m.name)} ${owned ? '<span class="owned-tag">Owned</span>' : ''}</h4><p>${escapeHtml(m.desc)}</p><div class="small muted">Speed: ${m.speedMph} mph (${(m.speedMph * 1.609344).toFixed(1)} km/h)${active && g.mountOn ? ' · <span class="good">Riding now</span>' : ''}</div><div class="price">$${(m.priceUsd / 100).toFixed(2)} <span class="small muted">USD</span></div>
          <div class="action-row" style="margin-top:2px">${owned ? `<button class="btn small ${active ? 'secondary' : 'primary'}" data-a="mountActive" data-id="${m.id}" ${active ? 'disabled' : ''}>${active ? 'Active Mount' : 'Set Active Mount'}</button>` : `<button class="btn small primary" data-a="buyPremium" data-kind="mount" data-id="${m.id}" ${this.premiumProvider === null ? 'disabled' : ''}>Buy — $25.00</button>${wallet >= m.priceUsd ? `<button class="btn small secondary" data-a="walletBuy" data-kind="mount" data-id="${m.id}">Pay with wallet</button>` : ''}`}</div></div>`;
      }).join('')}</div>
      <div class="small muted" style="margin-top:10px">Mounts run at 50 mph (80.5 km/h) across the open world. Press <b>R</b> (or the Mount button) to ride or dismount. Mounts are disabled in the arena and cannot be summoned inside a dungeon; attacking dismounts you automatically. Only one mount is active at a time.</div>`;
    } else if (this.tab === 'fashion') {
      grid = `<div class="premium-grid">${FASHION_SETS.map((f) => {
        const giftF = save.trial?.fashionId === f.id; const giftFActive = giftF && Date.now() < save.trial.until; const owned = save.fashions.includes(f.id) || giftFActive; const active = save.activeFashion === f.id;
        const giftTag = giftF && !save.fashions.includes(f.id) ? (giftFActive ? `<span class="owned-tag">Gift · ${g.trialDaysLeft()}d left</span>` : '<span class="owned-tag" style="color:#ff9a8a">Gift expired</span>') : '';
        const sw = Object.values(f.colors).map((c) => `<i style="background:#${c.toString(16).padStart(6, '0')}"></i>`).join('');
        return `<div class="premium-card"><div class="art">${f.icon}</div><div class="species">${escapeHtml(f.tagline)}</div><h4>${escapeHtml(f.name)} ${owned ? '<span class="owned-tag">Owned</span>' : ''}${giftTag}</h4><p>${escapeHtml(f.desc)}</p><div class="swatch">${sw}</div><div class="small muted">Faint glow strength ${Math.round(f.glowStrength * 100)}% · ${f.sparkle} sparkles</div><div class="price">$${(f.priceUsd / 100).toFixed(2)} <span class="small muted">USD</span></div>
          <div class="action-row" style="margin-top:2px">${owned ? (active ? `<button class="btn small secondary" data-a="fashionActive" data-id="">Remove Fashion</button>` : `<button class="btn small primary" data-a="fashionActive" data-id="${f.id}">Wear Set</button>`) : `<button class="btn small primary" data-a="buyPremium" data-kind="fashion" data-id="${f.id}" ${this.premiumProvider === null ? 'disabled' : ''}>Buy — $15.00</button>${wallet >= f.priceUsd ? `<button class="btn small secondary" data-a="walletBuy" data-kind="fashion" data-id="${f.id}">Pay with wallet</button>` : ''}`}</div></div>`;
      }).join('')}</div>
      <div class="small muted" style="margin-top:10px">Fashion sets are original outfits made for Heavens Age. Each set re-dyes your whole armor kit in its own palette and adds a faint, modest glow with slow drifting sparkles — visible but never loud. One fashion set can be worn at a time; it is cosmetic and works with any job class.</div>`;
    } else {
      const owned = countItem(save.inventory, 'scroll_item_amp') + countItem(save.bank, 'scroll_item_amp');
      const active = g.ampActive(); const mins = active ? Math.max(1, Math.ceil((save.itemAmpUntil - Date.now()) / 60000)) : 0;
      grid = `<div class="premium-grid"><div class="premium-card" style="max-width:420px"><div class="art">📜</div><div class="species">Drop rate boost · 1 hour</div><h4>Scroll of Item Amp</h4><p>Increases your drop rate by <b>+10%</b> for <b>1 hour of real time</b>. Base rare drop chance is 10%, so an active scroll raises it to 20%. It <b>cannot be stacked</b>: using a second scroll while one is active is refused, and buying another only stores it in your bag for later. The timer keeps running while you are offline. The scroll is consumed from your bag when used and cannot be sold.</p>
        <div class="kv"><span class="muted">In bag / bank</span><b>${owned}</b></div>
        <div class="kv"><span class="muted">Status</span><b>${active ? `Active — ${mins} min left` : 'Not active'}</b></div>
        <div class="price">$${((ITEM_AMP_MS ? 200 : 0) / 100).toFixed(2)} <span class="small muted">USD each</span></div>
        <div class="action-row" style="align-items:center"><label class="small muted">Quantity</label>
          <select id="boost-qty" data-a="boostQty">${[1, 2, 3, 5].map((n) => `<option value="${n}" ${this.premiumQty === n ? 'selected' : ''}>${n} × $${(2 * n).toFixed(2)}</option>`).join('')}</select>
          <button class="btn small primary" data-a="buyPremium" data-kind="boost" data-id="scroll_item_amp" ${this.premiumProvider === null ? 'disabled' : ''}>Buy for $${(2 * this.premiumQty).toFixed(2)}</button>
          ${owned > 0 ? `<button class="btn small secondary" data-a="useAmpNow">Use One Now</button>` : ''}${wallet >= 200 * this.premiumQty ? `<button class="btn small secondary" data-a="walletBuy" data-kind="boost" data-id="scroll_item_amp" data-qty="${this.premiumQty}">Pay with wallet</button>` : ''}
        </div>
        ${active ? `<div class="small" style="color:#ffe08a">Scroll of Item Amp is already active. Another scroll cannot be stacked on top of it.</div>` : ''}
      </div></div>`;
    }
    const provider = this.premiumProvider;
    const note = provider === 'polar'
      ? 'Live payments: hosted checkout by Polar (merchant of record). Prices are charged in USD; your purchase unlocks on this account after payment is confirmed.'
      : provider === 'demo'
        ? 'Demo checkout: no payment provider keys are configured on the server, so Buy unlocks the item immediately and labels it as a demo purchase. Configure POLAR_API_KEY and POLAR_PRODUCT_* env vars to take real payments.'
        : 'Checking payment provider…';
    const body = `<div class="card" style="margin-bottom:10px"><div class="small" style="line-height:1.5">Premium wallet credit: <b class="gold">$${(wallet / 100).toFixed(2)}</b> <span class="muted">— demo credit from bounty coupons and holiday contest prizes. Use it with “Pay with wallet” on an item. Real card payments via checkout are separate.</span></div></div>${grid}
      ${this.premiumError ? `<div class="toast bad" style="margin-top:10px">${escapeHtml(this.premiumError)}</div>` : ''}
      <div class="payment-note">${note} Cobblestone-free: these prices are real USD; Scroll of Item Amp is $2.00 each. ${provider === 'demo' ? '<button class="btn tiny secondary" data-a="refreshPremium" style="margin-left:6px">Refresh status</button>' : ''}</div>`;
    return this.wrap({ title: 'Premium Shop', sub: `Account: ${escapeHtml(save.name)} · Prices in USD`, size: 'wide', body, foot: `<span>Pets $10 · Mounts $25 · Fashion sets $15 · Scroll of Item Amp $2 each</span><span>${provider === 'polar' ? 'Provider: Polar' : provider === 'demo' ? 'Provider: demo mode' : ''}</span>` }, tabs);
  }

  // ============================================================ HOLIDAY HANDLER
  private fmtLeft(ms: number): string {
    const m = Math.max(0, Math.floor(ms / 60000)); const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
    return d > 0 ? `${d}d ${h}h ${mm}m` : h > 0 ? `${h}h ${mm}m` : `${mm}m`;
  }
  private renderHoliday(): string {
    const g = this.game; const h = this.holiday;
    if (!h) return this.wrap({ title: 'Holiday Handler', sub: 'Festival Keeper Sol', body: '<div class="card small muted">Loading the event calendar from the server…</div>' });
    const hb = (evId: string, given: any) => given ?? (() => { const b = holidayBossForEvent(evId); return b ? { id: b.id, name: b.name, title: b.title, desc: b.desc, weak: b.weak, drop: b.drop, attacks: b.abilities.map((x) => ({ name: x.name, kind: x.kind })) } : null; })();
    const kindLabel = (k: string) => k === 'ring' ? 'shockwave ring' : k === 'line' ? 'line charge' : k === 'burst' ? 'burst' : k === 'cone' ? 'cone sweep' : k;
    let activeHtml = '<div class="card"><h3>Between events</h3><div class="small muted">No holiday event is live right now. The next one starts on its own when its date comes.</div>' +
      (h.next ? `<div class="hr"></div><div class="kv"><span class="muted">Next event</span><b>${h.next.icon} ${escapeHtml(h.next.name)}</b></div><div class="kv"><span class="muted">Dates</span><b>${escapeHtml(h.next.dates)}</b></div><div class="kv"><span class="muted">Starts in</span><b>${escapeHtml(this.fmtLeft(h.next.inMs))}</b></div><div class="small muted" style="margin-top:6px">Holiday boss: ${escapeHtml(h.next.boss || 'unknown')}</div>` : '') + '</div>';
    if (h.active) {
      const a = h.active; const b = hb(a.id, a.boss);
      const rows = (h.leaderboard ?? []).map((r: any) => `<div class="kv"><span class="muted">${r.rank === 1 ? '🥇' : r.rank === 2 ? '🥈' : r.rank === 3 ? '🥉' : `#${r.rank}`} ${escapeHtml(r.hero)}</span><b>${formatNum(r.score)}</b></div>`).join('') || '<div class="small muted">No scores yet. Be the first on the board!</div>';
      const atk = b ? (b.attacks ?? []).map((x: any) => `<span style="display:inline-block;margin:2px 4px 2px 0;padding:2px 8px;border-radius:10px;background:rgba(255,255,255,.08);font-size:12px">${escapeHtml(x.name)} <span class="muted">· ${escapeHtml(kindLabel(x.kind))}</span></span>`).join('') : '';
      const bossHtml = b ? `<div class="hr"></div><h3>⚔ Holiday Boss: ${escapeHtml(b.name)}</h3>
        <div class="small" style="line-height:1.55;color:#ffe2b0">${escapeHtml(b.title)}</div>
        <div class="small" style="line-height:1.55;color:#cfdcee;margin-top:4px">${escapeHtml(b.desc)}</div>
        <div style="margin-top:8px">${atk}</div>
        <div class="kv" style="margin-top:8px"><span class="muted">Weak point</span><b>${escapeHtml(b.weak.name)}</b></div><div class="small muted" style="line-height:1.5">${escapeHtml(b.weak.desc)} Open hits deal <b>${b.weak.mult}x</b> damage.</div>
        <div class="kv" style="margin-top:6px"><span class="muted">Seasonal drop</span><b>${escapeHtml(b.drop.icon)} ${escapeHtml(b.drop.name)}</b></div><div class="small muted" style="line-height:1.5">${escapeHtml(b.drop.desc)}</div>
        <div class="small muted" style="margin-top:6px;line-height:1.5">The boss hunts on every continent, beside that continent's first world-boss site. All players on a continent fight the same server-shared boss.</div>` : '';
      activeHtml = `<div class="card"><h3>${a.icon} ${escapeHtml(a.name)} <span class="pill-note" style="float:right">${escapeHtml(this.fmtLeft(a.timeLeftMs))} left</span></h3>
        <div class="kv"><span class="muted">Dates (real calendar)</span><b>${escapeHtml(a.dates ?? eventDatesLabel(a))}</b></div>
        <div class="small" style="line-height:1.55;color:#cfdcee;margin-top:4px">${escapeHtml(a.blurb)}</div>
        ${bossHtml}
        <div class="hr"></div><div class="kv"><span class="muted">Contest</span><b>${escapeHtml(a.contest.name)}</b></div><div class="small muted" style="line-height:1.5">${escapeHtml(a.contest.desc)}</div>
        <div class="kv" style="margin-top:6px"><span class="muted">Event quest</span><b>${escapeHtml(a.quest.title)}</b></div><div class="small muted">${escapeHtml(a.quest.desc)}</div>
        ${h.me ? `<div class="kv" style="margin-top:6px"><span class="muted">Your rank</span><b>#${h.me.rank} · ${formatNum(h.me.score)}</b></div>` : '<div class="small muted" style="margin-top:6px">You have no score in this contest yet. Kills, bosses and dungeon clears during the event count automatically.</div>'}
        <div class="hr"></div><h3>Leaderboard</h3>${rows}</div>`;
    }
    const claim = (h.claimable ?? []).map((c: any) => `<div class="card" style="padding:10px 12px;margin-bottom:8px"><b>${escapeHtml(c.name)}</b> — rank #${c.rank} <span class="small muted">(${formatNum(c.score)} points)</span><div class="small" style="color:#ffe08a;margin:4px 0">${escapeHtml(c.prize)}</div>${c.claimed ? '<span class="small muted">✔ Prize claimed</span>' : `<button class="btn small primary" data-a="eventClaim" data-key="${escapeHtml(c.key)}">Claim Prize</button>`}</div>`).join('');
    const prizeRows = `<div class="kv"><span class="muted">🥇 1st place</span><b>One premium market item</b></div><div class="small muted" style="line-height:1.5;margin-bottom:4px">A free premium pet, mount or fashion item from the premium market, granted by the server.</div>
      <div class="kv"><span class="muted">🥈 2nd place</span><b>$1.00 premium market coupon</b></div><div class="small muted" style="line-height:1.5;margin-bottom:4px">A $1.00 coupon added as premium wallet credit.</div>
      <div class="kv"><span class="muted">🥉 3rd place</span><b>${formatNum(20000000000)} Omega Coins</b></div><div class="small muted" style="line-height:1.5">Twenty billion Omega Coins paid straight to your purse.</div>`;
    const sched = (h.schedule ?? []).slice().sort((x: any, y: any) => (x.start[0] * 100 + x.start[1]) - (y.start[0] * 100 + y.start[1])).map((e: any) => `<div class="kv" style="padding:5px 0;border-bottom:1px solid rgba(255,255,255,.06)"><span class="muted">${e.icon} ${escapeHtml(e.name)}${e.live ? ' <span style="color:#9cff8a;font-weight:700">LIVE</span>' : ''}<div class="small muted" style="margin-top:1px">${escapeHtml(e.dates ?? '')} · boss: ${escapeHtml(e.boss ?? '')}</div></span><b class="small">${escapeHtml(e.contest)}</b></div>`).join('');
    const body = `${activeHtml}
      <div class="card"><h3>Holiday Handler Prizes</h3>${prizeRows}
        <div class="small muted" style="margin-top:8px;line-height:1.5">The server keeps the schedule, the contest scores and the winners. Claim your prize only here at the Holiday Handler. ${g.onlineAssets ? '' : 'Sign in to an account to earn contest scores and claim prizes.'}</div></div>
      <div class="card"><h3>Prize Claims</h3>${claim || '<div class="small muted">You have no unclaimed prizes. Finished events that you placed top 3 in appear here for 14 days.</div>'}
        <div class="small muted" style="margin-top:6px">Prize items are granted by the server here at the Holiday Handler, never at the premium market.</div></div>
      <div class="card"><h3>Event Calendar</h3>${sched}<div class="small muted" style="margin-top:6px;line-height:1.5">Events follow the real calendar and rotate on their own, one at a time: Spring Awakening, Founders' Day, Summer Sun, Mid-Year, Starfall Nights, Harvest Moon, Halloween, First Frost Fair, Winter Holidays, New Year Dawn and Valentine Festival. Each event has its own dates, name, colours, citadel decorations, quest, contest and holiday boss.</div></div>`;
    return this.wrap({ title: 'Holiday Handler', sub: h.active ? `${h.active.icon} ${h.active.name}${h.active.dates ? ' · ' + h.active.dates : ''} · Festival Keeper Sol` : 'Festival Keeper Sol · between events', size: 'wide', body });
  }

  // ============================================================ SETTINGS / MENU
  private renderMenu(): string {
    const g = this.game; const st = g.save.settings;
    const qbtn = (q: string, label: string): string => `<button class="btn small ${st.quality === q ? 'primary' : 'secondary'}" data-a="quality" data-q="${q}">${label}</button>`;
    const hbtn = (v: HudScaleName, label: string): string => `<button class="btn small ${(st.hudScale ?? 'normal') === v ? 'primary' : 'secondary'}" data-a="hudScale" data-v="${v}">${label}</button>`;
    const dbtn = (v: boolean, label: string): string => `<button class="btn small ${(st.hudDim !== false) === v ? 'primary' : 'secondary'}" data-a="hudDim" data-v="${v ? 'on' : 'off'}">${label}</button>`;
    const shake = st.shakeScale ?? 1;
    const sbtn = (v: number, label: string): string => `<button class="btn small ${shake === v ? 'primary' : 'secondary'}" data-a="shake" data-v="${v}">${label}</button>`;
    const body = `<div class="cols"><div>
      <div class="card"><h3>Graphics Quality</h3><div class="action-row">${qbtn('low', 'Low')}${qbtn('medium', 'Medium')}${qbtn('high', 'High')}${qbtn('ultra', 'Ultra')}</div>
        <div class="small muted" style="margin-top:8px;line-height:1.5">Current preset: <b>${st.quality}</b>. The preset is picked from your device on load; this menu locks your own choice, and <b>?perf=low|medium|high</b> in the address forces a tier for one load. Low: cheap bloom, colour grade, no shadows, no depth blur, no god rays, no water reflection, fewer particles, 0.75 pixel ratio (best for phones). Medium: full bloom, far depth blur, shadows, god rays, valley fog, birds, 1.0 pixel ratio. High: adds water reflection, camera motion blur, window light shafts, full motes and 2048 shadows, 1.35 pixel ratio. Ultra: 2.0 pixel ratio, 4096 shadows and the longest view distance.</div></div>
      <div class="card"><h3>Audio</h3><div class="kv"><span>Master volume</span><b>${Math.round(st.volume * 100)}%</b></div><div class="action-row"><button class="btn small secondary" data-a="vol" data-d="-0.1">− 10%</button><button class="btn small secondary" data-a="vol" data-d="0.1">+ 10%</button><button class="btn small secondary" data-a="vol" data-d="0" data-set="0">Mute</button></div></div>
      <div class="card"><h3>Controls &amp; Display</h3><div class="kv"><span>HUD size</span><b>${HUD_SCALE_LABEL[(st.hudScale as HudScaleName) ?? 'normal']}</b></div><div class="action-row">${hbtn('small', 'Small')}${hbtn('normal', 'Normal')}${hbtn('large', 'Large')}</div>
        <div class="small muted" style="margin-top:6px;line-height:1.5">Scales the whole main-screen HUD: quest panel, player bar, counters, minimap, action buttons, joystick, HP and MENU buttons, hotbar and helper. The layout also follows your screen size. Saved with your hero.</div>
        <div class="kv" style="margin-top:8px"><span>HUD auto-dim when idle</span><b>${st.hudDim !== false ? 'On' : 'Off'}</b></div><div class="action-row">${dbtn(true, 'On')}${dbtn(false, 'Off')}</div>
        <div class="small muted" style="margin-top:6px;line-height:1.5">After a few idle seconds the player bar, quest tracker, minimap and hotbar fade to half. They come back on touch or when you take a hit. Set to Off to keep them at full brightness.</div>
        <div class="kv" style="margin-top:8px"><span>Camera shake</span><b>${shake <= 0 ? 'Off' : shake <= 0.5 ? 'Low' : 'Full'}</b></div><div class="action-row">${sbtn(0, 'Off')}${sbtn(0.5, 'Low')}${sbtn(1, 'Full')}</div>
        <div class="small muted" style="margin-top:6px;line-height:1.5">Hit and skill camera shake. Set to Off to turn it off. Saved with your hero.</div>
        <div class="kv" style="margin-top:8px"><span>Mouse sensitivity</span><b>${st.sensitivity.toFixed(2)}×</b></div><div class="action-row"><button class="btn small secondary" data-a="sens" data-d="-0.1">−</button><button class="btn small secondary" data-a="sens" data-d="0.1">+</button><button class="btn small secondary" data-a="perf">${st.showPerf ? 'Hide' : 'Show'} Performance Chip</button></div>
        <div class="kv" style="margin-top:8px"><span>Camera field of view</span><b>${g.fovMode === 'cinematic' ? 'Cinematic (46°)' : 'Wide (60°)'}</b></div><div class="action-row"><button class="btn small secondary" data-a="fov">Switch to ${g.fovMode === 'cinematic' ? 'Wide' : 'Cinematic'}</button></div>
        <div class="small muted" style="margin-top:8px;line-height:1.5">PC: WASD move · left click a monster to attack, or the ground to move there · hold right mouse = main attack · click-and-drag = orbit camera 360° · scroll = zoom · Space = dodge roll · 1–4 skills · E interact · H potion · R mount. Mobile: stick or tap the ground to move · tap a monster to attack · one-finger drag = orbit · pinch = zoom · buttons for attack, dodge roll, interact and potion. I inventory · C character · K skills · Q quests · M map · B bank · G guild · P premium · F forge · T chat · Esc close top window. All menus are also under the MENU tab in the bottom right corner.</div></div>
    </div><div>
      <div class="card"><h3>About This Session</h3><div class="kv"><span>Hero</span><b>${escapeHtml(g.save.name)}</b></div><div class="kv"><span>Level</span><b>${g.level} / ${LEVEL_CAP}</b></div><div class="kv"><span>Job</span><b>${escapeHtml(g.currentJobName)}</b></div><div class="kv"><span>Rebirths</span><b>${g.save.rebirths}</b></div><div class="kv"><span>Relay server</span><b>${g.networkConnected ? 'Connected' : 'Offline'}</b></div></div>
      <div class="card"><h3>Save</h3><div class="small muted" style="margin-bottom:8px;line-height:1.5">Progress saves automatically to this browser (IndexedDB with localStorage fallback).</div><div class="action-row"><button class="btn small primary" data-a="saveNow">Save Now</button><button class="btn small danger" data-a="quit">Save &amp; Quit to Title</button></div></div>
      <div class="card"><h3>How to Play</h3><div class="small muted" style="line-height:1.6">Kill monsters and finish quests for XP and Omega Coins. At level 15, 60 and 150 visit a Job Master to change job; XP waits at the gate until you do. Speak to a Forge Master to upgrade gear (+10) and accessories (+20) — failures never break items. Enter dungeon portals to fight bosses for set gear. At level 100 you can Rebirth for permanent bonuses. Exchange 100,000,000 Omega Coins for a Crystal Diamond at the Bank.</div></div>
    </div></div>`;
    return this.wrap({ title: 'Settings & Menu', sub: `${escapeHtml(g.save.name)} · ${g.level} ${g.currentJobName}`, size: 'wide', body });
  }

  // ============================================================ ARMORY (all armor sets and weapons on the hero)
  /** Moves the Armory selection by one entry (PC arrow keys). */
  collectionStep(dir: number): void {
    if (this.kind !== 'collection') return;
    const i = COLLECTION_ENTRIES.findIndex((e) => e.key === this.colKey);
    const n = COLLECTION_ENTRIES.length;
    const e = COLLECTION_ENTRIES[((i < 0 ? 0 : i) + dir + n) % n];
    this.colKey = e.key; this.colGroup = e.group;
    this.render();
  }
  private renderCollection(): string {
    const entries = COLLECTION_ENTRIES;
    let sel = this.colKey ? collectionEntry(this.colKey) : null;
    if (!sel) sel = entries.find((e) => e.group === this.colGroup) ?? entries[0];
    this.colKey = sel.key;
    const idx = entries.indexOf(sel);
    const armor = entries.filter((e) => e.group === 'armor');
    const weapons = entries.filter((e) => e.group === 'weapon');
    const list = (g: CollectionGroup, title: string, items: CollectionEntry[]): string => `<div class="col-group-title"><span>${title}</span><span>${items.length}</span></div>
      <div class="col-list" data-group="${g}">${items.map((e) => `<button class="col-item ${e.key === sel!.key ? 'active' : ''}" data-a="colPick" data-key="${e.key}"><span class="nm rarity-${e.rarity}">${escapeHtml(e.name)}</span><span class="lv">Lv ${e.level}</span></button>`).join('')}</div>`;
    const kicker = sel.group === 'armor' ? 'Armor set · full set worn' : sel.heroSword ? 'Weapon · hero greatsword' : 'Weapon · in hand';
    const body = `<div class="col-layout">
      <div class="col-view">
        <div class="col-stage loading" id="col-stage">
          <canvas class="col-canvas" id="col-canvas" width="600" height="750" aria-label="${escapeHtml(sel.name)}"></canvas>
          <div class="col-loading" id="col-loading">Loading ${escapeHtml(sel.name)}…</div>
        </div>
        <div class="col-nav">
          <button class="btn tiny secondary" data-a="colPrev" title="Previous (←)">‹ Prev</button>
          <span class="col-count">${idx + 1} / ${entries.length}</span>
          <button class="btn tiny secondary" data-a="colNext" title="Next (→)">Next ›</button>
        </div>
      </div>
      <div class="col-side">
        <div class="col-info">
          <div class="col-kicker">${kicker}</div>
          <h3 class="rarity-${sel.rarity}">${escapeHtml(sel.name)}</h3>
          <div class="col-line">Level ${sel.level} · ${escapeHtml(sel.rarity)}</div>
          <p class="col-desc">${escapeHtml(sel.desc)}</p>
          <div class="col-meta" id="col-meta"></div>
        </div>
        <div class="col-groups">${list('armor', 'Armor', armor)}${list('weapon', 'Weapons', weapons)}</div>
      </div>
    </div>`;
    return this.wrap({ title: 'Armory', sub: `${armor.length} armor sets and ${weapons.length} weapons · pick one to see it on the hero`, size: 'wide', body });
  }
  /** One snapshot for the selected entry: a placeholder shows while the model loads, then the hero frame. */
  private setupCollection(): void {
    const canvas = this.backdrop.querySelector('#col-canvas') as HTMLCanvasElement | null;
    const wrapEl = this.backdrop.querySelector('#col-stage') as HTMLElement | null;
    const loading = this.backdrop.querySelector('#col-loading') as HTMLElement | null;
    const meta = this.backdrop.querySelector('#col-meta') as HTMLElement | null;
    const sel = this.colKey ? collectionEntry(this.colKey) : null;
    if (!canvas || !wrapEl || !loading || !meta || !sel) return;
    // Keep the picked entry visible inside its own list only (never scroll the stage out of view).
    const active = this.backdrop.querySelector('.col-item.active') as HTMLElement | null;
    const listEl = active?.closest('.col-list') as HTMLElement | null;
    if (active && listEl) {
      const ar = active.getBoundingClientRect(), lr = listEl.getBoundingClientRect();
      if (ar.top < lr.top) listEl.scrollTop -= lr.top - ar.top + 4;
      else if (ar.bottom > lr.bottom) listEl.scrollTop += ar.bottom - lr.bottom + 4;
    }
    const seq = ++this.colSeq;
    if (!this.colStage) this.colStage = new CollectionStage(this.game.renderer);
    const stage = this.colStage;
    const detail = window.innerWidth < 720 ? 'low' : 'high';
    void stage.render(sel, canvas, detail, () => this.kind === 'collection' && this.colSeq === seq).then((res) => {
      if (this.kind !== 'collection' || this.colSeq !== seq) return;
      wrapEl.classList.remove('loading');
      if (!res) {
        loading.textContent = 'This preview is not available on this device.';
        return;
      }
      loading.classList.add('hidden');
      meta.textContent = `${res.tris.toLocaleString('en-US')} triangles · ${res.draws} draws · ${detail === 'low' ? 'phone' : 'PC'} detail`;
    });
  }

  // ============================================================ CLICK HANDLING
  private onClick(e: MouseEvent): void {
    const t = e.target as HTMLElement;
    if (t === this.backdrop) { void this.ui.closePanel(); return; }
    const el = t.closest('[data-a]') as HTMLElement | null;
    if (!el || (el as HTMLButtonElement).disabled) return;
    const a = el.dataset.a!;
    const g = this.game;
    g.audio.play('ui');
    this.act(a, el.dataset, el).catch((err) => { console.error(err); this.ui.toast('Something went wrong with that action.', 'bad'); });
  }
  private rerender(): void { this.render(); }

  private async act(a: string, d: Record<string, string | undefined>, el: HTMLElement): Promise<void> {
    const g = this.game; const save = g.save;
    switch (a) {
      case 'close': void this.ui.closePanel(); return;
      case 'tab': this.tab = d.tab ?? ''; this.rerender(); return;
      case 'select': this.selectedUid = d.uid ?? null; this.rerender(); return;
      case 'equip': g.equip(d.uid!); this.rerender(); return;
      case 'unequip': g.unequip(d.slot as Slot); this.selectedUid = null; this.rerender(); return;
      case 'gearShow': {
        const on = g.toggleGearShown();
        this.ui.toast(on ? 'Gear is drawn on your hero again.' : 'Gear hidden. Your hero wears the base outfit. Gear stays equipped.', 'info');
        this.rerender(); return;
      }
      case 'use': { const r = g.useItem(d.uid!); this.ui.toast(r.message, r.ok ? 'good' : 'warn'); this.rerender(); return; }
      case 'sell': { const r = g.sellItem(d.uid!); this.ui.toast(r.message, r.ok ? 'good' : 'bad'); this.selectedUid = null; this.rerender(); return; }
      case 'attr': { const k = d.k as keyof AttrBlock; if (g.allocateAttribute(k)) this.rerender(); else this.ui.toast('No attribute points left.', 'warn'); return; }
      case 'restat': {
        const r = g.restatAttributes(); this.ui.toast(r.ok ? 'Attribute points refunded. Spend them before leaving.' : (r.reason ?? 'Restat unavailable.'), r.ok ? 'good' : 'warn'); this.rerender(); return;
      }
      case 'pickJob': this.selectedJob = d.id ?? null; this.rerender(); return;
      case 'chooseJob': { const r = g.chooseJob(d.id ?? this.selectedJob ?? 'mercenary'); if (!r.ok) this.ui.toast(r.reason ?? 'Cannot choose job.', 'bad'); this.rerender(); return; }
      case 'advanceJob': { const r = g.advanceJob(); if (!r.ok) this.ui.toast(r.reason ?? 'Cannot advance job.', 'bad'); this.rerender(); return; }
      case 'rebirth': {
        if (!this.confirmRebirth) { this.confirmRebirth = true; this.rerender(); return; }
        const r = g.rebirth(); this.confirmRebirth = false; if (!r.ok) this.ui.toast(r.reason ?? 'Cannot rebirth.', 'bad'); this.rerender(); return;
      }
      case 'rebirthCancel': this.confirmRebirth = false; this.rerender(); return;

      // Armory
      case 'colPick': {
        const e = d.key ? collectionEntry(d.key) : null; if (!e) return;
        this.colKey = e.key; this.colGroup = e.group; this.rerender(); return;
      }
      case 'colGroup': {
        if (d.g !== 'armor' && d.g !== 'weapon') return;
        this.colGroup = d.g;
        const first = COLLECTION_ENTRIES.find((e) => e.group === this.colGroup);
        if (first) this.colKey = first.key;
        this.rerender(); return;
      }
      case 'colPrev': this.collectionStep(-1); return;
      case 'colNext': this.collectionStep(1); return;

      // Forge
      case 'forgeSelect': this.selectedUid = d.uid ?? null; this.selectedStone = 1; this.forgeResult = null; this.rerender(); return;
      case 'stone': this.selectedStone = Number(d.tier) || 1; this.rerender(); return;
      case 'forge': {
        if (this.forgeBusy || !this.selectedUid) return;
        const uid = this.selectedUid, tier = this.selectedStone;
        this.forgeBusy = true; this.forgeResult = null; this.rerender();
        g.audio.play('hammer');
        window.clearTimeout(this.timerA); window.clearTimeout(this.timerB);
        this.timerA = window.setTimeout(async () => {
          if (this.kind !== 'forge') return;
          const r = await g.upgradeItemAuthoritative(uid, tier);
          if (this.kind !== 'forge') return;
          this.forgeBusy = false;
          if (!r.ok) { this.forgeResult = { success: false, text: r.message }; this.ui.toast(r.message, 'bad'); g.audio.play('error'); this.rerender(); return; }
          this.forgeResult = { success: r.success, text: r.success ? `SUCCESS — ${r.message}` : `The forge fails — +${r.plus} kept` };
          g.audio.play(r.success ? 'success' : 'fail');
          if (r.success) { this.ui.flash(0xffd27a, 0.22); g.effects.burst(g.pos.x, g.pos.y + 1.4, g.pos.z, 0xffd27a, 26, 5, 0.4, 2.4, 0.8); }
          this.ui.toast(r.message, r.success ? 'good' : 'warn');
          this.rerender();
          this.timerB = window.setTimeout(() => { if (this.kind === 'forge' && this.forgeResult) { this.forgeResult = null; this.rerender(); } }, 1700);
        }, 430);
        return;
      }

      // Map
      case 'mapCont': this.mapCont = Number(d.c) || 0; this.rerender(); return;
      case 'travel': { const r = g.travelToTown(d.town!); this.ui.toast(r.message, r.ok ? 'good' : 'warn'); if (r.ok) void this.ui.closePanel(); return; }
      case 'crystalGo': { const r = g.teleportToCrystal(d.town!); this.ui.toast(r.message, r.ok ? 'good' : 'warn'); if (r.ok) void this.ui.closePanel(); return; }

      // Dungeon
      case 'enterDungeon': { const def = this.data?.def as DungeonDef | undefined; void this.ui.closePanel().then(() => { if (def) g.enterDungeon(def); }); return; }

      // Shop
      case 'shopSelect': this.selectedShopId = d.id ?? null; this.rerender(); return;
      case 'trialRenew': { const r = g.renewTrial(d.kind === 'fashion' ? 'fashion' : 'pet'); this.ui.toast(r.message, r.ok ? 'good' : 'warn'); this.rerender(); return; }
      case 'trialDelete': { const r = g.deleteTrial(d.kind === 'fashion' ? 'fashion' : 'pet'); this.ui.toast(r.message, r.ok ? 'good' : 'warn'); this.rerender(); return; }
      case 'mailRead': if (g.onlineAssets) { void this.serverMailOp('/api/mail/read', { id: Number(d.id) }, 'Marked read.'); return; } g.markMailRead(d.id!); this.rerender(); return;
      case 'mailDelete': if (g.onlineAssets) { void this.serverMailOp('/api/mail/delete', { id: Number(d.id) }, 'Letter deleted.'); return; } g.deleteMail(d.id!); this.rerender(); return;
      case 'mailRefresh': void this.loadServerMail(); return;
      case 'mailSend': {
        const to = (this.backdrop.querySelector('#mail-to') as HTMLInputElement | null)?.value ?? '';
        const subj = (this.backdrop.querySelector('#mail-subj') as HTMLInputElement | null)?.value ?? '';
        const body = (this.backdrop.querySelector('#mail-body') as HTMLTextAreaElement | null)?.value ?? '';
        if (g.onlineAssets) { void this.serverMailOp('/api/mail/send', { to, subject: subj, body }, 'Letter sent.'); return; }
        const r = g.sendPlayerMail(to, subj, body); this.ui.toast(r.message, r.ok ? 'good' : 'warn'); this.rerender(); return;
      }
      case 'buy': { const r = g.buyItem(d.id!, Number(d.qty) || 1); this.ui.toast(r.message, r.ok ? 'good' : 'bad'); this.rerender(); return; }

      // Bank
      case 'deposit': { const ok = g.depositItem(d.uid!); if (!ok) this.ui.toast('Could not deposit that item (bank or bag full).', 'bad'); this.rerender(); return; }
      case 'withdraw': { const ok = g.withdrawItem(d.uid!); if (!ok) this.ui.toast('Could not withdraw that item (bag full).', 'bad'); this.rerender(); return; }
      case 'diaBuy': case 'diaSell': { const n = Number(d.n) || 1; const r = g.exchangeDiamonds(a === 'diaBuy' ? n : -n); this.ui.toast(r.message, r.ok ? 'good' : 'warn'); this.rerender(); return; }

      // Guildhouse
      case 'guildBuy': { const r = g.buyGuildhouse(); this.ui.toast(r.message, r.ok ? 'good' : 'bad'); this.rerender(); return; }
      case 'guildUpgrade': { const r = g.upgradeGuildhouse(); this.ui.toast(r.message, r.ok ? 'good' : 'bad'); this.rerender(); return; }
      case 'guildFurn': { const r = g.addFurniture(d.id!); this.ui.toast(r.message, r.ok ? 'good' : 'bad'); this.rerender(); return; }
      case 'guildRemove': g.removeFurniture(Number(d.i)); this.rerender(); return;

      // Quests: claim daily / guild / bounty rewards
      case 'claimDaily': {
        const kind = d.list === 'guild' ? 'guild' : d.list === 'bounty' ? 'bounty' : 'daily';
        if (!g.onlineAssets) {
          const r = g.claimGuestDaily(kind, Number(d.i) || 0);
          this.ui.toast(r.message, r.ok ? 'good' : 'warn');
          const view = g.guestDailyView();
          if (view) this.daily = { day: view.day, daily: view.daily, guild: view.guild, bounty: view.bounty };
          this.rerender(); return;
        }
        const res = await api('/api/game/action', { method: 'POST', body: { action: { type: 'questClaim', list: kind, index: Number(d.i) || 0 } } });
        if (res.data?.save) g.applyServerAssets(res.data.save);
        this.ui.toast(String(res.data?.message ?? (res.ok ? 'Claimed.' : 'Could not claim.')), res.ok ? 'good' : 'warn');
        if (res.data?.ok === false) { /* guard message shown above */ }
        this.daily = null; await this.loadDaily(); this.rerender(); return;
      }

      // Guild & sieges
      case 'guildCreate': {
        if (!g.onlineAssets) { this.ui.toast('Sign in to an account to found a guild.', 'warn'); return; }
        const name = (this.backdrop.querySelector('#guild-name') as HTMLInputElement | null)?.value ?? '';
        const res = await api('/api/game/action', { method: 'POST', body: { action: { type: 'guildCreate', name } } });
        if (res.data?.save) g.applyServerAssets(res.data.save);
        this.guildNote = String(res.data?.message ?? res.data?.error ?? '');
        this.ui.toast(this.guildNote, res.ok && res.data?.ok !== false ? 'good' : 'bad');
        this.rerender(); return;
      }
      case 'partyDungeon': this.partyDungeonId = d.id ?? null; this.rerender(); return;
      case 'partyRole': if (d.role === 'tank' || d.role === 'healer' || d.role === 'dps') { g.partyRole = d.role; this.ui.toast(`Party role set to ${d.role === 'dps' ? 'damage' : d.role}.`, 'info'); } this.rerender(); return;
      case 'partyLeaveGroup': g.onNetworkSend?.({ t: 'party:leave' }); this.ui.toast('You left the party group.', 'info'); this.rerender(); return;
      case 'partyQueue': {
        if (!g.networkConnected) { this.ui.toast('The Party Finder needs the game server (online).', 'warn'); return; }
        const dun = this.partyDungeonId ?? ((g.content.dungeonsByContinent as any)[g.continentId] ?? [])[0]?.id ?? null;
        if (!dun) { this.ui.toast('No dungeon on this continent.', 'warn'); return; }
        if (d.mode === 'solo' && g.partyGroup) g.onNetworkSend?.({ t: 'party:leave' });
        g.onNetworkSend?.({ t: 'party:queue', dungeonId: dun, role: g.partyRole, lineId: g.save.lineId, tier: g.save.tier, maxHp: g.stats.maxHp, level: g.level });
        return;
      }
      case 'partyCancel': g.onNetworkSend?.({ t: 'party:cancel' }); return;
      case 'partyLeave': if (g.party) g.exitDungeon(); else g.onNetworkSend?.({ t: 'party:leave' }); this.rerender(); return;
      case 'guildSetMotd': {
        if (!g.onlineAssets) { this.ui.toast('Sign in to an account to set the guild message.', 'warn'); return; }
        const motd = (this.backdrop.querySelector('#guild-motd') as HTMLInputElement | null)?.value ?? '';
        const res = await api('/api/game/action', { method: 'POST', body: { action: { type: 'guildSetMotd', motd } } });
        if (res.data?.save) g.applyServerAssets(res.data.save);
        this.guildNote = String(res.data?.message ?? res.data?.error ?? '');
        this.ui.toast(this.guildNote, res.ok && res.data?.ok !== false ? 'good' : 'bad');
        this.rerender(); return;
      }
      case 'siegeAttack': {
        if (!g.onlineAssets) { this.ui.toast('Sign in to an account to join a siege.', 'warn'); return; }
        const res = await api('/api/game/action', { method: 'POST', body: { action: { type: 'siegeAttack', continent: Number(d.c) || 0 } } });
        if (res.data?.save) g.applyServerAssets(res.data.save);
        this.guildNote = String(res.data?.message ?? res.data?.error ?? '');
        this.ui.toast(this.guildNote, res.ok && res.data?.ok !== false ? 'good' : 'bad');
        this.rerender(); return;
      }
      case 'setCitadelTax': {
        if (!g.onlineAssets) { this.ui.toast('Sign in to an account to set the tax.', 'warn'); return; }
        const res = await api('/api/game/action', { method: 'POST', body: { action: { type: 'setCitadelTax', continent: Number(d.c) || 0, tax: Number(d.tax) || 0 } } });
        if (res.data?.save) g.applyServerAssets(res.data.save);
        this.guildNote = String(res.data?.message ?? res.data?.error ?? '');
        this.ui.toast(this.guildNote, res.ok && res.data?.ok !== false ? 'good' : 'bad');
        this.rerender(); return;
      }

      // Holiday event prize claims (only at the Holiday Handler)
      case 'eventClaim': {
        if (!g.onlineAssets) { this.ui.toast('Sign in to an account to claim event prizes.', 'warn'); return; }
        const res = await api('/api/game/action', { method: 'POST', body: { action: { type: 'eventClaim', key: d.key ?? '' } } });
        if (res.data?.save) g.applyServerAssets(res.data.save);
        this.ui.toast(String(res.data?.message ?? res.data?.error ?? 'Could not claim.'), res.ok && res.data?.ok !== false ? 'good' : 'bad');
        await this.loadHoliday(); this.rerender(); return;
      }

      // Premium wallet credit (demo coupons / contest credit)
      case 'walletBuy': {
        if (!g.onlineAssets) { this.ui.toast('Sign in to an account to use premium wallet credit.', 'warn'); return; }
        let qty = 1; if (d.kind === 'boost') qty = Math.max(1, Math.min(10, Number(d.qty) || this.premiumQty || 1));
        for (let i = 0; i < qty; i++) {
          const res = await api('/api/game/action', { method: 'POST', body: { action: { type: 'walletBuy', kind: d.kind, id: d.id } } });
          if (res.data?.save) g.applyServerAssets(res.data.save);
          if (!res.ok || res.data?.ok === false) { this.premiumError = String(res.data?.message ?? res.data?.error ?? 'Wallet purchase failed.'); this.ui.toast(this.premiumError, 'bad'); break; }
          if (i === qty - 1) { this.premiumError = ''; this.ui.toast(String(res.data?.message ?? 'Paid from wallet.'), 'good'); }
        }
        this.rerender(); return;
      }

      // Arena
      case 'arenaAI': void this.ui.closePanel().then(() => g.enterArena()); return;
      case 'arenaQueue': {
        if (!g.networkConnected) { this.arenaNote = 'Relay server is offline. Start the game server (npm run dev or npm start) to queue for PvP.'; this.rerender(); return; }
        this.arenaQueued = true; this.arenaNote = 'Searching for an opponent…';
        this.ui.onArenaQueue?.(this.bracket()); this.rerender(); return;
      }
      case 'arenaCancel': this.arenaQueued = false; this.arenaNote = 'PvP search cancelled.'; this.ui.onArenaCancelQueue?.(); this.rerender(); return;

      // Premium
      case 'refreshPremium': this.premiumProvider = null; this.refreshPremiumConfig(); this.rerender(); return;
      case 'buyPremium': {
        let qty = 1;
        if (d.kind === 'boost') { const sel = this.backdrop.querySelector('#boost-qty') as HTMLSelectElement | null; qty = Math.max(1, Math.min(10, Number(sel?.value ?? this.premiumQty) || 1)); this.premiumQty = qty; }
        void this.buyPremium(d.kind as 'pet' | 'mount' | 'fashion' | 'boost', d.id!, qty);
        return;
      }
      case 'petActive': g.setActivePet(d.id ? d.id : null); this.rerender(); return;
      case 'mountActive': g.setActiveMount(d.id!); this.rerender(); return;
      case 'fashionActive': g.setActiveFashion(d.id ? d.id : null); this.rerender(); return;
      case 'useAmpNow': {
        const inst = save.inventory.find((i) => i.baseId === 'scroll_item_amp');
        if (!inst) { this.ui.toast('No Scroll of Item Amp in your bag (check the bank).', 'warn'); return; }
        const r = g.useItem(inst.uid); this.ui.toast(r.message, r.ok ? 'good' : 'warn'); this.rerender(); return;
      }

      // Settings / menu
      case 'quality': {
        const q = d.q as 'low' | 'medium' | 'high' | 'ultra';
        save.settings.quality = q; save.settings.qualityLocked = true; g.renderer.setQuality(q); (g.world as any).setQuality?.(q); g.applyHeroQuality(q); g.setVfxTier(q); g.saveSoon(); this.ui.toast(`Graphics preset: ${q}.`, 'info'); this.rerender(); return;
      }
      case 'shake': {
        const v = Math.max(0, Math.min(1, Number(d.v) || 0));
        save.settings.shakeScale = v; g.setShakeScale(v); g.saveSoon();
        this.ui.toast(`Camera shake: ${v <= 0 ? 'Off' : v <= 0.5 ? 'Low' : 'Full'}.`, 'info'); this.rerender(); return;
      }
      case 'hudScale': {
        const v = d.v as HudScaleName;
        if (v !== 'small' && v !== 'normal' && v !== 'large') return;
        save.settings.hudScale = v; this.ui.refreshHudScale(); g.saveSoon();
        this.ui.toast(`HUD size: ${HUD_SCALE_LABEL[v]}.`, 'info'); this.rerender(); return;
      }
      case 'hudDim': {
        save.settings.hudDim = d.v !== 'off'; this.ui.refreshHudDim(); g.saveSoon();
        this.ui.toast(`HUD auto-dim: ${save.settings.hudDim ? 'On' : 'Off'}.`, 'info'); this.rerender(); return;
      }
      case 'vol': { const setV = d.set !== undefined ? Number(d.set) : Math.max(0, Math.min(1, Math.round((save.settings.volume + Number(d.d)) * 10) / 10)); save.settings.volume = setV; g.audio.setVolume(setV); g.saveSoon(); this.rerender(); return; }
      case 'sens': { save.settings.sensitivity = Math.max(0.2, Math.min(3, Math.round((save.settings.sensitivity + Number(d.d)) * 10) / 10)); g.saveSoon(); this.rerender(); return; }
      case 'perf': save.settings.showPerf = !save.settings.showPerf; g.saveSoon(); this.rerender(); return;
      case 'fov': { const m = g.toggleFovMode(); this.ui.toast(m === 'cinematic' ? 'Cinematic camera: narrower field of view (46°).' : 'Wide camera: 60° field of view.', 'info'); this.rerender(); return; }
      case 'saveNow': g.persist(); this.ui.toast('Game saved.', 'good'); return;
      case 'quit': g.persist(); this.ui.onQuitToTitle?.(); return;
      default: void el; break;
    }
  }

  // ============================================================ PREMIUM CHECKOUT
  private async buyPremium(kind: 'pet' | 'mount' | 'fashion' | 'boost', id: string, qty: number): Promise<void> {
    const g = this.game; this.premiumError = '';
    try {
      const res = await fetch('/api/premium/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, id, qty, token: g.localToken, name: g.save.name }) });
      const j: any = await res.json();
      if (!res.ok) { this.premiumError = j?.error || 'Checkout failed.'; this.ui.toast(this.premiumError, 'bad'); this.rerender(); return; }
      if (j.url) { window.location.href = j.url; return; }
      // Demo unlock: apply the purchase right away and tell the player it was a demo checkout.
      for (let i = 0; i < qty; i++) g.grantPremium(kind, id, j.cid ?? null);
      this.ui.toast(j.message || 'Demo purchase unlocked.', 'good');
      g.audio.play('success'); g.persist();
      window.setTimeout(() => this.rerender(), 120);
    } catch {
      this.premiumError = 'Could not reach the shop server. Start the game server (npm run dev or npm start) to purchase.';
      this.ui.toast(this.premiumError, 'bad'); this.rerender();
    }
  }
}

function minStoneFor(accessory: boolean, target: number): number {
  if (!accessory) return target <= 3 ? 1 : target <= 6 ? 2 : target <= 8 ? 3 : 4;
  return target <= 5 ? 1 : target <= 10 ? 2 : target <= 15 ? 3 : 4;
}
// Keep imports referenced for upstream data changes.
void JOB_LEVELS; void findPet; void findMount; void findFashion; void ITEM_AMP_MS; void levelFromXp; void spentAttrPoints;
