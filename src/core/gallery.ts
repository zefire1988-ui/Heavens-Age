// Class gallery page (?classes=1): all 15 Heavens Age classes as cards.
// Each card has its own strong colour background, the class built in code and rendered once on a small stage (pedestal,
// class-coloured rim light, soft glow, env reflections), in the weapon-ready idle pose, with the name and tier under it.
// The stage is one shared WebGL renderer that renders each class once and copies the frame into the card canvas, so the
// page costs no GPU time after it loads (60 fps on a phone is the empty-scene cost). Low-detail rigs on phones, high on PC.
import * as THREE from 'three';
import { HeroRig, type HeroDetail } from '../entities/rig';
import { CLASS_LOOKS, cardBackground, type ClassLook } from '../entities/classLook';
import { getTextures } from './textures';

const SNAP_W = 480;
const SNAP_H = 560;
const IDLE = { state: 'idle' as const, move: 0, attack: -1, cast: -1 };

export interface GalleryCard { look: ClassLook; canvas: HTMLCanvasElement; tris: number; draws: number; rendered: boolean }
export interface GalleryState { cards: number; rendered: number; done: boolean; detail: HeroDetail; tris: number; draws: number; sprites: number; maxTris: number; maxDraws: number }

export class ClassGalleryPage {
  readonly cards: GalleryCard[] = [];
  done = false;
  readonly detail: HeroDetail;
  private root: HTMLDivElement;
  private statusEl: HTMLDivElement;
  private renders = 0;
  private maxTris = 0;
  private maxDraws = 0;

  constructor() {
    document.body.classList.add('classes-mode');
    this.detail = (typeof window !== 'undefined' && window.innerWidth < 720) ? 'low' : 'high';
    const page = document.createElement('div'); page.className = 'cls-page'; page.id = 'classes-page';
    const head = document.createElement('header'); head.className = 'cls-head';
    head.innerHTML = '<b>HEAVENS AGE</b> <span>CLASS GALLERY · HUMAN RACE · 15 CLASSES</span><i>5 lines × 3 tiers · every class built in code on one body rig</i>';
    page.appendChild(head);
    const grid = document.createElement('div'); grid.className = 'cls-grid'; grid.id = 'classes-grid';
    for (const look of CLASS_LOOKS) {
      const card = document.createElement('article'); card.className = 'cls-card'; card.dataset.cls = look.id; card.dataset.line = look.lineId ?? ''; card.dataset.tier = String(look.tier);
      card.style.background = cardBackground(look);
      const stage = document.createElement('div'); stage.className = 'cls-stage';
      const cv = document.createElement('canvas'); cv.className = 'cls-pic'; cv.width = SNAP_W; cv.height = SNAP_H;
      cv.setAttribute('aria-label', `${look.name} class`);
      stage.appendChild(cv);
      const plate = document.createElement('div'); plate.className = 'cls-plate';
      const tierNo = look.tier + 1;
      plate.innerHTML = `<b class="cls-name">${look.name}</b><span class="cls-sub">TIER ${tierNo} · ${look.lineName.toUpperCase()} LINE</span><i class="cls-blurb">${look.blurb}</i>`;
      card.appendChild(stage); card.appendChild(plate);
      grid.appendChild(card);
      this.cards.push({ look, canvas: cv, tris: 0, draws: 0, rendered: false });
    }
    page.appendChild(grid);
    this.statusEl = document.createElement('div'); this.statusEl.className = 'cls-status'; this.statusEl.id = 'classes-status';
    page.appendChild(this.statusEl);
    document.body.appendChild(page);
    this.root = page;
    this.statusEl.textContent = 'Forging the class gallery…';
  }

  /** Renders every class once on the shared stage. Card portraits appear one by one as they finish. */
  async start(): Promise<void> {
    if (this.renders > 0) return;
    let renderer: THREE.WebGLRenderer;
    const gl = document.createElement('canvas');
    try {
      renderer = new THREE.WebGLRenderer({ canvas: gl, alpha: true, antialias: true, powerPreference: 'high-performance' });
    } catch {
      this.statusEl.textContent = 'WebGL is not available on this device. The class list is shown without portraits.';
      this.done = true; return;
    }
    renderer.setPixelRatio(1);
    renderer.setSize(SNAP_W, SNAP_H, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setClearColor(0x000000, 0);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(28, SNAP_W / SNAP_H, 0.05, 60);
    const hemi = new THREE.HemisphereLight(0xdfe8ff, 0x1a1622, 0.55); scene.add(hemi);
    const key = new THREE.DirectionalLight(0xfff0dc, 2.6); key.position.set(2.4, 3.6, 4.2); scene.add(key);
    const rim = new THREE.DirectionalLight(0xffffff, 1.7); rim.position.set(-2.6, 3.0, -3.2); scene.add(rim);
    const fill = new THREE.DirectionalLight(0x9fb6e0, 0.5); fill.position.set(3.0, 0.8, 2.4); scene.add(fill);
    const discMat = new THREE.MeshStandardMaterial({ color: 0x18223a, metalness: 0.82, roughness: 0.34, envMapIntensity: 1.1 });
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.02, 0.12, 40), discMat); disc.position.y = -0.06; scene.add(disc);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.93, 0.022, 8, 56), ringMat); ring.rotation.x = Math.PI / 2; scene.add(ring);
    const auraMat = new THREE.SpriteMaterial({ map: getTextures().glow, color: 0xffffff, transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false });
    const aura = new THREE.Sprite(auraMat); aura.scale.set(3.4, 3.4, 1); scene.add(aura);

    // Night-sky environment (same CC0 map as the hero stage) so the plate metal reflects something. Optional: skip on timeout.
    await new Promise<void>((resolve) => {
      let settled = false; const finish = (): void => { if (!settled) { settled = true; resolve(); } };
      try {
        new THREE.TextureLoader().load((import.meta as any).env?.BASE_URL + 'hero/env_night.jpg', (tex) => {
          try {
            tex.mapping = THREE.EquirectangularReflectionMapping; tex.colorSpace = THREE.SRGBColorSpace;
            const pm = new THREE.PMREMGenerator(renderer);
            scene.environment = pm.fromEquirectangular(tex).texture;
            (scene as any).environmentIntensity = 0.62;
            pm.dispose(); tex.dispose();
          } catch { /* lights only */ }
          finish();
        }, undefined, finish);
      } catch { finish(); }
      setTimeout(finish, 2500);
    });

    const ctx2d = this.cards.map((c) => c.canvas.getContext('2d'));
    for (let i = 0; i < this.cards.length; i++) {
      if (this.done) break;
      const card = this.cards[i], look = card.look;
      let rig: HeroRig | null = null;
      try {
        rig = new HeroRig(look.lineId, look.tier, null, { detail: this.detail });
        // Ready pose: the weapon is in the hand; fist weapons turn side-on so the blade reads, staffs and bows turn 3/4.
        rig.root.rotation.y = look.grip === 'fist' ? 1.12 : 0.5;
        const glow = new THREE.Color(look.colors.glow);
        rim.color.copy(glow); ringMat.color.copy(glow).multiplyScalar(1.8); auraMat.color.copy(glow);
        rig.update(1 / 60, 0.5, IDLE);
        scene.add(rig.root);
        rig.root.updateMatrixWorld(true);
        // The halo and gems glow brighter on the card (no bloom pass on the gallery stage).
        rig.mats.emblem.emissiveIntensity = 2.6;
        const bb = new THREE.Box3().setFromObject(rig.root);
        bb.min.y = Math.min(bb.min.y, -0.12);
        const ctr = bb.getCenter(new THREE.Vector3()); ctr.y += 0.02;
        const dir = new THREE.Vector3(Math.sin(0.2), 0.17, 1).normalize();
        let dist = 6;
        camera.position.copy(ctr).addScaledVector(dir, dist); camera.lookAt(ctr); camera.updateMatrixWorld(true);
        for (let pass = 0; pass < 3; pass++) {
          let mx = 0;
          for (let k = 0; k < 8; k++) {
            const v = new THREE.Vector3(k & 1 ? bb.max.x : bb.min.x, k & 2 ? bb.max.y : bb.min.y, k & 4 ? bb.max.z : bb.min.z).project(camera);
            mx = Math.max(mx, Math.abs(v.x), Math.abs(v.y));
          }
          if (mx < 0.93 || pass === 2) break;
          dist *= mx / 0.91;
          camera.position.copy(ctr).addScaledVector(dir, dist); camera.lookAt(ctr); camera.updateMatrixWorld(true);
        }
        aura.position.set(ctr.x, ctr.y + 0.05, ctr.z - 0.9);
        renderer.render(scene, camera);
        const ctx = ctx2d[i];
        if (ctx) { ctx.clearRect(0, 0, SNAP_W, SNAP_H); ctx.drawImage(gl, 0, 0, SNAP_W, SNAP_H); }
        card.tris = rig.stats.triangles; card.draws = rig.stats.meshDraws; card.rendered = true;
        this.renders++;
        this.maxTris = Math.max(this.maxTris, card.tris); this.maxDraws = Math.max(this.maxDraws, card.draws);
      } catch (e) {
        try { console.warn('class card failed', look.id, e); } catch { /* ignore */ }
      } finally {
        if (rig) { scene.remove(rig.root); rig.dispose(); }
      }
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
    }
    try { renderer.dispose(); renderer.forceContextLoss(); } catch { /* ignore */ }
    this.done = true;
    this.statusEl.textContent = `15 classes · ${this.cards.filter((c) => c.rendered).length} portraits · ${this.detail === 'low' ? 'phone' : 'PC'} detail · one body rig, shared textures`;
  }

  state(): GalleryState {
    const done = this.cards.filter((c) => c.rendered);
    return {
      cards: this.cards.length, rendered: done.length, done: this.done, detail: this.detail,
      tris: done.reduce((a, c) => a + c.tris, 0), draws: done.reduce((a, c) => a + c.draws, 0),
      sprites: 0, maxTris: this.maxTris, maxDraws: this.maxDraws
    };
  }
  stop(): void { this.done = true; this.root.remove(); document.body.classList.remove('classes-mode'); }
}
