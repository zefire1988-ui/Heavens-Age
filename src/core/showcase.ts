// Title screen hero showcase: a close camera that slowly circles the hero under cinematic rim light.
// Uses its own small WebGL canvas so it runs before the game boots. Loaded lazily by the title screen only.
import * as THREE from 'three';
import { HeroRig } from '../entities/rig';

export class TitleShowcase {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private rig: HeroRig;
  private raf = 0;
  private t = 0;
  private last = 0;
  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    this.renderer.setClearColor(0x000000, 0);
    this.camera = new THREE.PerspectiveCamera(34, 1, 0.1, 60);
    // Warm key light, cold rim light and a soft gold bounce to make the plate gleam.
    const key = new THREE.DirectionalLight(0xffe2b0, 3.4); key.position.set(2.4, 3.6, 3.2); this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x7fb8ff, 2.6); rim.position.set(-3.2, 2.6, -2.6); this.scene.add(rim);
    const fill = new THREE.DirectionalLight(0xffc070, 1.1); fill.position.set(-1.4, 0.6, 2.6); this.scene.add(fill);
    const hemi = new THREE.HemisphereLight(0xbcd8ff, 0x2a2632, 0.8); this.scene.add(hemi);
    // Environment map from a tiny procedural sky so metals reflect something bright.
    try {
      const pm = new THREE.PMREMGenerator(this.renderer);
      const envScene = new THREE.Scene();
      const sky = new THREE.Mesh(new THREE.SphereGeometry(20, 16, 10), new THREE.MeshBasicMaterial({ color: 0x35559a, side: THREE.BackSide }));
      envScene.add(sky);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.5;
        const panel = new THREE.Mesh(new THREE.PlaneGeometry(8, 5), new THREE.MeshBasicMaterial({ color: i % 2 ? 0xfff0c8 : 0x8fc0ff, side: THREE.DoubleSide }));
        panel.position.set(Math.cos(a) * 12, 4 + (i % 2) * 3, Math.sin(a) * 12); panel.lookAt(0, 1.4, 0); envScene.add(panel);
      }
      const rt = pm.fromScene(envScene, 0.04);
      this.scene.environment = rt.texture;
      pm.dispose();
    } catch { /* env is optional */ }
    this.rig = new HeroRig('mercenary', 1, null);
    this.rig.root.position.y = 0.02;
    this.scene.add(this.rig.root);
    // Frost pedestal under the hero.
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.12, 0.16, 40), new THREE.MeshStandardMaterial({ color: 0x4a6a8e, roughness: 0.35, metalness: 0.7, envMapIntensity: 1.2 }));
    disc.position.y = -0.1; this.scene.add(disc);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.02, 0.025, 8, 48), new THREE.MeshBasicMaterial({ color: 0xffd27a }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.02; this.scene.add(ring);
  }

  start(): void {
    if (this.raf) return;
    this.resize();
    const loop = (now: number): void => {
      this.raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, this.last ? (now - this.last) / 1000 : 0.016); this.last = now;
      this.tick(dt);
    };
    this.raf = requestAnimationFrame(loop);
  }
  stop(): void { if (this.raf) cancelAnimationFrame(this.raf); this.raf = 0; try { this.renderer.dispose(); } catch { /* ignore */ } }

  private resize(): void {
    const w = this.canvas.clientWidth || 420, h = this.canvas.clientHeight || 520;
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  private tick(dt: number): void {
    this.t += dt;
    if (this.canvas.clientWidth > 0 && Math.abs(this.camera.aspect - this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight)) > 0.01) this.resize();
    // Slow orbit, a gentle bob and a breathing idle pose.
    const ang = this.t * 0.45 + 0.5;
    const rad = 4.6 + Math.sin(this.t * 0.3) * 0.35;
    this.camera.position.set(Math.sin(ang) * rad, 1.95 + Math.sin(this.t * 0.5) * 0.18, Math.cos(ang) * rad);
    this.camera.lookAt(0, 1.45, 0);
    this.rig.root.rotation.y = Math.sin(this.t * 0.35) * 0.35 + 0.2;
    this.rig.auraRing.visible = false;
    if (this.rig.auraGlow) this.rig.auraGlow.visible = false;
    this.rig.update(dt, this.t, { state: 'idle', move: 0, attack: -1, cast: -1 });
    this.renderer.render(this.scene, this.camera);
  }
}
