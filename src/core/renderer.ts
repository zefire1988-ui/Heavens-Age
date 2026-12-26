import * as THREE from 'three';
import { QUALITY_PRESETS, type QualityName } from '../../shared/constants';
import { cappedPixelRatio, isPhoneHints } from '../../shared/quality';
import { deviceHints } from './quality';
import type { CinematicPost } from './postfx';

// One WebGL canvas, one Three.js renderer. All 3D views (world, characters, VFX, previews) go through this.
// HDR output (ACES filmic tone mapping) + a lazy-loaded cinematic post chain (far depth blur, bloom, colour grade,
// vignette, grain, chromatic edge, optional camera motion blur).
export class EngineRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly gl: THREE.WebGLRenderer;
  private post: CinematicPost | null = null;
  private postLoading = false;
  private scene: THREE.Scene | null = null;
  private camera: THREE.Camera | null = null;
  quality: QualityName = 'high';
  width = 1;
  height = 1;
  night = 0;
  fade = 0;
  hurt = 0;
  private dofWanted = false;
  private dofFocus = 12;
  /** Total time of the last frame, used for camera motion blur damping. */
  private lastFrame = 0;
  constructor(canvas: HTMLCanvasElement, opts: { antialias?: boolean } = {}) {
    this.canvas = canvas;
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: opts.antialias !== false, powerPreference: 'high-performance', stencil: false, alpha: false });
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.toneMappingExposure = 1.0;
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFShadowMap;
    this.gl.setClearColor(0x0a1220, 1);
  }

  attach(scene: THREE.Scene, camera: THREE.Camera): void {
    this.scene = scene;
    this.camera = camera;
    this.setSize(window.innerWidth, window.innerHeight);
    // The post chain is a separate chunk. It loads after the world is visible, so first load stays lean.
    if (!this.post && !this.postLoading) {
      this.postLoading = true;
      import('./postfx')
        .then((m) => {
          if (!this.scene || !this.camera) return;
          this.post = new m.CinematicPost(this.gl, this.scene, this.camera, this.width, this.height);
          this.post.setQuality(this.quality);
          this.post.setSize(this.width, this.height, this.gl.getPixelRatio());
          this.post.setNight(this.night, this.fade, this.hurt);
          this.post.setDepthOfField(this.dofWanted, this.dofFocus);
        })
        .catch(() => { this.post = null; })
        .finally(() => { this.postLoading = false; });
    }
  }

  setSize(w: number, h: number): void {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    this.gl.setSize(this.width, this.height, false);
    if (this.post) this.post.setSize(this.width, this.height, this.gl.getPixelRatio());
  }

  setQuality(q: QualityName): void {
    this.quality = q;
    const preset = QUALITY_PRESETS[q];
    const hints = deviceHints();
    const dpr = cappedPixelRatio(preset.pixelRatio, hints.dpr, isPhoneHints(hints));
    this.gl.setPixelRatio(dpr);
    this.gl.shadowMap.enabled = preset.shadows;
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    // A touch more exposure on the lighter tiers keeps them close to the full look.
    this.gl.toneMappingExposure = q === 'low' ? 1.08 : q === 'medium' ? 1.05 : 1.0;
    if (this.post) {
      this.post.setQuality(q);
      this.post.setSize(this.width, this.height, dpr);
      this.post.setDepthOfField(this.dofWanted, this.dofFocus);
    }
  }

  /** Switches which scene the main render pass draws (open world, dungeon or arena). */
  setActiveScene(scene: THREE.Scene): void {
    this.scene = scene;
    if (this.post) this.post.setScene(scene);
  }

  /** Cinema camera hooks: shallow depth of field during showcase orbit and boss cut-ins. */
  setDepthOfField(on: boolean, focus = 12, aperture = 0.00012): void {
    this.dofWanted = on; this.dofFocus = focus;
    if (this.post) this.post.setDepthOfField(on, focus, aperture);
  }
  setGrade(night: number, fade: number, hurt: number): void {
    this.night = night; this.fade = fade; this.hurt = hurt;
    if (this.post) this.post.setNight(night, fade, hurt);
  }

  get pixelRatio(): number {
    return this.gl.getPixelRatio();
  }
  get postReady(): boolean { return !!this.post; }
  /** Clears camera motion-blur history after a cut or a camera jump. */
  resetPostHistory(): void { this.post?.resetHistory(); }

  render(dt = 0.016): void {
    if (!this.scene || !this.camera) return;
    this.lastFrame = dt;
    if (this.post) {
      this.post.render(dt);
    } else {
      // Before the post chunk arrives (first frames on a slow network) draw directly with tone mapping on.
      this.gl.setRenderTarget(null);
      this.gl.render(this.scene, this.camera);
    }
  }

  renderToTarget(target: THREE.WebGLRenderTarget, scene: THREE.Scene, camera: THREE.Camera): void {
    const prevTarget = this.gl.getRenderTarget();
    const prevTone = this.gl.toneMapping;
    this.gl.setRenderTarget(target);
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.render(scene, camera);
    this.gl.setRenderTarget(prevTarget);
    this.gl.toneMapping = prevTone;
  }
}
