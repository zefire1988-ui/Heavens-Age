// Armory snapshot stage. Draws one catalog entry on the default hero with the game's main WebGL renderer (the same
// render-to-target route as the hero sheet preview), copies the frame into a 2D canvas and frees the hero rig.
// One model is requested and shown at a time: the entry is loaded first with the existing armor / sword loaders
// (loadArmorGLB, loadCollectionSwordGLB, loadHeroSwordGLB), then the rig mounts it from the cache
// (setEquippedArmor, setEquippedSword), the frame is drawn once and the rig is removed and dropped. There is no
// per-frame loop: the snapshot costs one render per selection and nothing after that.
import * as THREE from 'three';
import type { EngineRenderer } from './renderer';
import { HeroRig, type HeroDetail } from '../entities/rig';
import { ARMOR_BY_ID } from '../../shared/armorSets';
import { loadArmorGLB } from '../entities/armorSets';
import { SWORD_BY_ID } from '../../shared/swordCollection';
import { loadCollectionSwordGLB } from '../entities/swordCollection';
import { loadHeroSwordGLB } from '../entities/heroSword';
import type { CollectionEntry } from '../../shared/collectionCatalog';

export interface CollectionRenderResult { tris: number; draws: number; }

const IDLE = { state: 'idle' as const, move: 0, attack: -1, cast: -1 };
/** Snapshot size in pixels (4:5 portrait). The canvas CSS size is set by the panel. */
export const COLLECTION_SNAP_W = 600;
export const COLLECTION_SNAP_H = 750;
const RING_COLOR: Record<string, number> = { common: 0xc9d2dc, uncommon: 0x7ad88a, rare: 0x6ab0ff, legendary: 0xffb84a };

/** Lets queued microtasks (the rig's own cached-model bind callbacks) run before the snapshot. */
async function flushMicrotasks(n = 4): Promise<void> {
  for (let i = 0; i < n; i++) await Promise.resolve();
}

/** World-space box of the visible meshes only (auras, sprites and the contact shadow are skipped). */
function visibleBox(root: THREE.Object3D): THREE.Box3 {
  const box = new THREE.Box3(); const tmp = new THREE.Box3();
  const walk = (o: THREE.Object3D): void => {
    if (!o.visible) return;
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry) {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      if (mesh.geometry.boundingBox) { tmp.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld); box.union(tmp); }
    }
    for (const c of o.children) walk(c);
  };
  walk(root);
  return box;
}

/** Counts visible triangles and mesh draws under a root (for the panel meta line). */
function countScene(root: THREE.Object3D): CollectionRenderResult {
  let tris = 0, draws = 0;
  root.traverse((o: any) => {
    if (!o.visible && !o.parent?.visible) return;
    if (o.isMesh && o.geometry) {
      const g = o.geometry as THREE.BufferGeometry;
      tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
      draws++;
    }
  });
  return { tris: Math.round(tris), draws };
}

export class CollectionStage {
  readonly w = COLLECTION_SNAP_W;
  readonly h = COLLECTION_SNAP_H;
  private target: THREE.WebGLRenderTarget;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private rim: THREE.DirectionalLight;
  private ringMat: THREE.MeshBasicMaterial;
  private pixels: Uint8Array;
  private img: ImageData | null = null;
  private envTex: THREE.Texture | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private readyPromise: Promise<void>;
  private stopped = false;

  constructor(private renderer: EngineRenderer) {
    this.target = new THREE.WebGLRenderTarget(this.w, this.h, { depthBuffer: true });
    this.target.texture.colorSpace = THREE.SRGBColorSpace;
    this.scene.background = new THREE.Color(0x070b16);
    this.camera = new THREE.PerspectiveCamera(28, this.w / this.h, 0.05, 60);
    this.scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x1a1622, 0.55));
    const key = new THREE.DirectionalLight(0xfff0dc, 2.9); key.position.set(2.4, 3.6, 4.2); this.scene.add(key);
    this.rim = new THREE.DirectionalLight(0xbfd4ff, 1.7); this.rim.position.set(-2.6, 3.0, -3.2); this.scene.add(this.rim);
    const fill = new THREE.DirectionalLight(0x9fb6e0, 0.55); fill.position.set(3.0, 0.8, 2.4); this.scene.add(fill);
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(0.9, 1.02, 0.12, 40),
      new THREE.MeshStandardMaterial({ color: 0x18223a, metalness: 0.82, roughness: 0.34, envMapIntensity: 1.1 })
    );
    disc.position.y = -0.06; this.scene.add(disc);
    this.ringMat = new THREE.MeshBasicMaterial({ color: 0xc9d2dc });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.93, 0.022, 8, 56), this.ringMat);
    ring.rotation.x = Math.PI / 2; this.scene.add(ring);
    this.pixels = new Uint8Array(this.w * this.h * 4);
    this.readyPromise = this.loadEnv();
  }

  /** Loads the shared night-sky env map once so the plate metal reflects something (lights only on failure). */
  private loadEnv(): Promise<void> {
    return new Promise<void>((resolve) => {
      let settled = false;
      const finish = (): void => { if (!settled) { settled = true; resolve(); } };
      try {
        const loader = new THREE.TextureLoader();
        loader.load((import.meta as any).env?.BASE_URL + 'hero/env_night.jpg', (tex) => {
          if (this.stopped) { tex.dispose(); finish(); return; }
          try {
            tex.mapping = THREE.EquirectangularReflectionMapping; tex.colorSpace = THREE.SRGBColorSpace;
            const pm = new THREE.PMREMGenerator(this.renderer.gl);
            this.envRT = pm.fromEquirectangular(tex);
            this.scene.environment = this.envRT.texture;
            (this.scene as any).environmentIntensity = 0.7;
            this.envTex = tex;
            pm.dispose();
          } catch { tex.dispose(); /* lights only */ }
          finish();
        }, undefined, finish);
      } catch { finish(); }
      setTimeout(finish, 2500);
    });
  }

  /**
   * Renders one entry on the default hero into `canvas`. `isCurrent` returns false when the player has moved to
   * another entry or closed the panel while a model was loading; the stale render is then dropped. Returns null
   * when the panel is gone or the entry cannot be drawn. The hero rig is always freed before this resolves.
   */
  async render(entry: CollectionEntry, canvas: HTMLCanvasElement | null, detail: HeroDetail, isCurrent: () => boolean): Promise<CollectionRenderResult | null> {
    if (this.stopped) return null;
    await this.readyPromise;
    if (this.stopped || !isCurrent()) return null;
    let rig: HeroRig | null = null;
    try {
      // 1. Load this one model through the existing loader (cache hit = instant). Nothing is built while it loads.
      if (entry.group === 'armor') {
        const def = ARMOR_BY_ID.get(entry.id); if (!def) return null;
        await loadArmorGLB(def);
      } else if (entry.heroSword) {
        await loadHeroSwordGLB();
      } else {
        const def = SWORD_BY_ID.get(entry.id); if (!def) return null;
        await loadCollectionSwordGLB(def);
      }
      if (this.stopped || !isCurrent()) return null;

      // 2. Build the default hero and mount the cached model on it through the rig's own equip path.
      rig = new HeroRig('mercenary', 0, null, { detail });
      rig.root.rotation.y = 0.5;
      if (entry.group === 'armor') rig.setEquippedArmor(entry.id);
      else if (entry.heroSword) rig.setEquippedSword(null);
      else rig.setEquippedSword(entry.id);
      await flushMicrotasks();
      if (this.stopped || !isCurrent()) return null;

      const glow = RING_COLOR[entry.rarity] ?? 0xc9d2dc;
      this.rim.color.setHex(glow); this.ringMat.color.setHex(glow);
      // Auras and the foot contact shadow are not part of the still portrait.
      rig.aura.visible = false; rig.contactShadow.visible = false;
      rig.update(1 / 60, 0.5, IDLE);
      // Brighter gems on the still frame (no bloom pass on the snapshot stage).
      rig.mats.gem.emissiveIntensity = 2.4;
      this.scene.add(rig.root);
      rig.root.updateMatrixWorld(true);

      const bb = visibleBox(rig.root);
      if (bb.isEmpty()) bb.setFromObject(rig.root);
      bb.min.y = Math.min(bb.min.y, -0.12);
      const ctr = bb.getCenter(new THREE.Vector3());
      const dir = new THREE.Vector3(Math.sin(0.2), 0.17, 1).normalize();
      // Fit the hero to about 86% of the frame height or width (whichever is tighter).
      let dist = 5;
      const v = new THREE.Vector3();
      for (let pass = 0; pass < 6; pass++) {
        this.camera.position.copy(ctr).addScaledVector(dir, dist); this.camera.lookAt(ctr); this.camera.updateMatrixWorld(true);
        let mx = 0;
        for (let k = 0; k < 8; k++) {
          v.set(k & 1 ? bb.max.x : bb.min.x, k & 2 ? bb.max.y : bb.min.y, k & 4 ? bb.max.z : bb.min.z).project(this.camera);
          mx = Math.max(mx, Math.abs(v.x), Math.abs(v.y));
        }
        if (mx <= 0 || Math.abs(mx - 0.86) < 0.015) break;
        dist *= mx / 0.86;
      }

      // 3. One frame, copied into the 2D canvas.
      const stats = countScene(rig.root);
      this.renderer.renderToTarget(this.target, this.scene, this.camera);
      this.renderer.gl.readRenderTargetPixels(this.target, 0, 0, this.w, this.h, this.pixels);
      const ctx = canvas?.getContext('2d');
      if (ctx && canvas) {
        if (!this.img) this.img = new ImageData(this.w, this.h);
        const dst = this.img.data; const row = this.w * 4;
        for (let y = 0; y < this.h; y++) {
          const src = (this.h - 1 - y) * row;
          dst.set(this.pixels.subarray(src, src + row), y * row);
        }
        for (let i = 3; i < dst.length; i += 4) dst[i] = 255;
        ctx.putImageData(this.img, 0, 0);
      }
      return stats;
    } catch (e) {
      try { console.warn('armory snapshot failed', entry.key, e); } catch { /* ignore */ }
      return null;
    } finally {
      // 4. Free the hero rig; the next selection builds a fresh one.
      if (rig) { this.scene.remove(rig.root); rig.dispose(); }
    }
  }

  /** Frees the render target and env map when the panel closes (idempotent). */
  stop(): void {
    this.stopped = true;
    try { this.target.dispose(); } catch { /* ignore */ }
    try { this.envRT?.dispose(); } catch { /* ignore */ }
    try { this.envTex?.dispose(); } catch { /* ignore */ }
    this.envRT = null; this.envTex = null;
    this.scene.environment = null;
    this.img = null;
  }
}
