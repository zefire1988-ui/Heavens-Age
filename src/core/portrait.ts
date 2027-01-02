// Shared class portrait stage. One WebGL renderer draws a class look (the shared body rig and class kit) in its
// weapon-ready idle on a small stage: metal pedestal, class-coloured glow ring, class-coloured rim light, soft aura
// and the shared night-sky env map. The frame is copied into a 2D canvas, so the result is a still picture with no
// per-frame cost. Used by the class gallery (?classes=1) and by the character screen for the small card portraits.
import * as THREE from 'three';
import { HeroRig, type HeroDetail } from '../entities/rig';
import type { ClassLook } from '../entities/classLook';
import { getTextures } from './textures';

export interface PortraitSize { w: number; h: number; }
export interface PortraitResult { tris: number; draws: number; }

const IDLE = { state: 'idle' as const, move: 0, attack: -1, cast: -1 };

export class PortraitStage {
  readonly w: number;
  readonly h: number;
  private renderer: THREE.WebGLRenderer | null = null;
  private glCanvas: HTMLCanvasElement | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private rim: THREE.DirectionalLight | null = null;
  private ringMat: THREE.MeshBasicMaterial | null = null;
  private auraMat: THREE.SpriteMaterial | null = null;
  private aura: THREE.Sprite | null = null;
  private readyPromise: Promise<boolean> | null = null;

  constructor(w = 480, h = 560) { this.w = w; this.h = h; }

  /** Builds the renderer, lights, pedestal and env map once. Resolves false when WebGL is not available. */
  ready(): Promise<boolean> {
    if (this.readyPromise) return this.readyPromise;
    this.readyPromise = this.setup();
    return this.readyPromise;
  }

  private async setup(): Promise<boolean> {
    let renderer: THREE.WebGLRenderer;
    const gl = document.createElement('canvas');
    try {
      renderer = new THREE.WebGLRenderer({ canvas: gl, alpha: true, antialias: true, powerPreference: 'high-performance' });
    } catch { return false; }
    renderer.setPixelRatio(1);
    renderer.setSize(this.w, this.h, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setClearColor(0x000000, 0);
    this.renderer = renderer; this.glCanvas = gl;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(28, this.w / this.h, 0.05, 60);
    scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x1a1622, 0.55));
    const key = new THREE.DirectionalLight(0xfff0dc, 2.6); key.position.set(2.4, 3.6, 4.2); scene.add(key);
    const rim = new THREE.DirectionalLight(0xffffff, 1.7); rim.position.set(-2.6, 3.0, -3.2); scene.add(rim);
    const fill = new THREE.DirectionalLight(0x9fb6e0, 0.5); fill.position.set(3.0, 0.8, 2.4); scene.add(fill);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.02, 0.12, 40), new THREE.MeshStandardMaterial({ color: 0x18223a, metalness: 0.82, roughness: 0.34, envMapIntensity: 1.1 }));
    disc.position.y = -0.06; scene.add(disc);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.93, 0.022, 8, 56), ringMat); ring.rotation.x = Math.PI / 2; scene.add(ring);
    const auraMat = new THREE.SpriteMaterial({ map: getTextures().glow, color: 0xffffff, transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false });
    const aura = new THREE.Sprite(auraMat); aura.scale.set(3.4, 3.4, 1); scene.add(aura);
    this.scene = scene; this.camera = camera; this.rim = rim; this.ringMat = ringMat; this.auraMat = auraMat; this.aura = aura;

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
    return true;
  }

  /** Renders one class look in its ready pose into the 2D canvas and returns the rig stats (null if it failed). */
  render(canvas: HTMLCanvasElement | null, look: ClassLook, detail: HeroDetail, race?: string): PortraitResult | null {
    const renderer = this.renderer, scene = this.scene, camera = this.camera, gl = this.glCanvas;
    if (!renderer || !scene || !camera || !gl) return null;
    let rig: HeroRig | null = null;
    try {
      rig = new HeroRig(look.lineId, look.tier, null, { detail, race });
      // Ready pose: the weapon is in the hand; fist weapons turn side-on so the blade reads, staffs and bows turn 3/4.
      rig.root.rotation.y = look.grip === 'fist' ? 1.12 : 0.5;
      const glow = new THREE.Color(look.colors.glow);
      this.rim!.color.copy(glow); this.ringMat!.color.copy(glow).multiplyScalar(1.8); this.auraMat!.color.copy(glow);
      rig.update(1 / 60, 0.5, IDLE);
      scene.add(rig.root);
      rig.root.updateMatrixWorld(true);
      // The gems glow brighter on the card (no bloom pass on the portrait stage).
      rig.mats.gem.emissiveIntensity = 2.6;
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
      this.aura!.position.set(ctr.x, ctr.y + 0.05, ctr.z - 0.9);
      renderer.render(scene, camera);
      const ctx = canvas?.getContext('2d');
      if (ctx) { ctx.clearRect(0, 0, this.w, this.h); ctx.drawImage(gl, 0, 0, this.w, this.h); }
      return { tris: rig.stats.triangles, draws: rig.stats.meshDraws };
    } catch (e) {
      try { console.warn('class portrait failed', look.id, e); } catch { /* ignore */ }
      return null;
    } finally {
      if (rig) { scene.remove(rig.root); rig.dispose(); }
    }
  }

  dispose(): void {
    try { this.renderer?.dispose(); this.renderer?.forceContextLoss(); } catch { /* ignore */ }
    this.renderer = null; this.glCanvas = null; this.scene = null; this.camera = null;
    this.rim = null; this.ringMat = null; this.auraMat = null; this.aura = null;
    this.readyPromise = null;
  }
}
