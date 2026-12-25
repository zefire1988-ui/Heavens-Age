// Class gallery page (?classes=1): all 15 Heavens Age classes as cards.
// Each card has its own strong colour background, the class built in code and rendered once on a small stage (pedestal,
// class-coloured rim light, soft glow, env reflections), in the weapon-ready idle pose, with the name and tier under it.
// The stage (src/core/portrait.ts) is one shared WebGL renderer. It draws each class once and copies the frame into the
// card canvas, so the page costs no GPU time after it loads (60 fps on a phone is the empty-scene cost). Low-detail rigs
// on phones, high on PC.
import { PortraitStage } from './portrait';
import { CLASS_LOOKS, cardBackground, type ClassLook } from '../entities/classLook';
import type { HeroDetail } from '../entities/rig';

const SNAP_W = 480;
const SNAP_H = 560;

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
  /** The shared portrait renderer while the gallery renders; disposed on finish and in stop(). */
  private stage: PortraitStage | null = null;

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
    const stage = new PortraitStage(SNAP_W, SNAP_H);
    this.stage = stage;
    if (!(await stage.ready())) {
      this.statusEl.textContent = 'WebGL is not available on this device. The class list is shown without portraits.';
      this.done = true; if (this.stage === stage) this.stage = null; stage.dispose(); return;
    }
    for (let i = 0; i < this.cards.length; i++) {
      if (this.done) break;
      const card = this.cards[i], look = card.look;
      const res = stage.render(card.canvas, look, this.detail);
      if (res) {
        card.tris = res.tris; card.draws = res.draws; card.rendered = true;
        this.renders++;
        this.maxTris = Math.max(this.maxTris, card.tris); this.maxDraws = Math.max(this.maxDraws, card.draws);
      }
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
    }
    if (this.stage === stage) this.stage = null;
    stage.dispose();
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
  stop(): void {
    this.done = true;
    // Free the portrait WebGL context if the page is closed before or after rendering finishes (dispose is idempotent).
    if (this.stage) { this.stage.dispose(); this.stage = null; }
    this.root.remove(); document.body.classList.remove('classes-mode');
  }
}
