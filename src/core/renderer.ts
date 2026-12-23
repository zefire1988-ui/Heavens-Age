import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { QUALITY_PRESETS, type QualityName } from '../../shared/constants';

// One WebGL canvas, one Three.js renderer. All 3D views (world, characters, VFX, previews) go through this.
export class EngineRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly gl: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private outputPass: OutputPass | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.Camera | null = null;
  quality: QualityName = 'high';
  width = 1;
  height = 1;
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false, alpha: false });
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.toneMappingExposure = 1.12;
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.gl.setClearColor(0x0a1220, 1);
  }

  attach(scene: THREE.Scene, camera: THREE.Camera): void {
    this.scene = scene;
    this.camera = camera;
    this.composer = new EffectComposer(this.gl);
    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(1280, 720), 0.55, 0.6, 0.82);
    this.composer.addPass(this.bloomPass);
    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);
    this.setSize(window.innerWidth, window.innerHeight);
    this.setQuality(this.quality);
  }

  setSize(w: number, h: number): void {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    this.gl.setSize(this.width, this.height, false);
    if (this.composer) {
      this.composer.setSize(this.width, this.height);
    }
  }

  setQuality(q: QualityName): void {
    this.quality = q;
    const preset = QUALITY_PRESETS[q];
    const dpr = Math.min(window.devicePixelRatio || 1, preset.pixelRatio);
    this.gl.setPixelRatio(dpr);
    this.gl.shadowMap.enabled = preset.shadows;
    if (this.composer) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(this.width, this.height);
      if (this.bloomPass) {
        this.bloomPass.enabled = preset.bloom;
        this.bloomPass.strength = q === 'ultra' ? 0.62 : 0.55;
      }
    }
    this.gl.toneMappingExposure = q === 'low' ? 1.05 : 1.12;
  }

  // Switches which scene the main render pass draws (open world, dungeon or arena).
  setActiveScene(scene: THREE.Scene): void {
    this.scene = scene;
    if (this.renderPass) this.renderPass.scene = scene;
  }

  get pixelRatio(): number {
    return this.gl.getPixelRatio();
  }

  render(): void {
    if (!this.scene || !this.camera) return;
    const preset = QUALITY_PRESETS[this.quality];
    if (preset.bloom && this.composer) {
      this.composer.render();
    } else {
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
