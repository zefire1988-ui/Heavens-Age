// Cinematic hero stage: a warm key light, a cool rim light that follows the camera, a dark mountain backdrop, the
// night-sky environment for metal reflections, a soft contact shadow and a mild bloom that only catches the gem and
// magic (emissive values above the threshold). Used by the title screen (auto orbit + face close-up) and by the
// ?showcase=1 page (turn, front, back, face views with live stats).
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { HeroRig, HERO_SHOWCASE_VIEWS, HERO_RIM_INTENSITY, type HeroDetail, type HeroView } from '../entities/rig';

const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
const smooth = (a: number, b: number, x: number): number => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** 0 outside, 1 inside, with smooth ramps. */
const pulse = (x: number, a: number, b: number, c: number, d: number): number => smooth(a, b, x) * (1 - smooth(c, d, x));

export type StageQuality = 'low' | 'medium' | 'high';
export const HERO_STAGE_QUALITIES: readonly StageQuality[] = ['low', 'medium', 'high'];
const detailOf = (q: StageQuality): HeroDetail => (q === 'low' ? 'low' : q === 'medium' ? 'medium' : 'high');

export interface StageState {
  view: string; detail: HeroDetail; quality: StageQuality; heroTris: number; heroDraws: number; heroSprites: number;
  calls: number; triangles: number; fps: number; frameMs: number; bloom: boolean; dof: boolean;
}

export class HeroStage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly rig: HeroRig;
  protected canvas: HTMLCanvasElement;
  protected raf = 0;
  protected t = 0;
  protected last = 0;
  view: HeroView = 'turn';
  quality: StageQuality = 'high';
  auto: boolean;
  private rim: THREE.DirectionalLight;
  private rimGold: THREE.DirectionalLight;
  private key: THREE.DirectionalLight;
  protected composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private dofPass: BokehPass | null = null;
  dofOn = false;
  private camPos = new THREE.Vector3(0, 1.32, 5.2);
  private camLook = new THREE.Vector3(0, 1.14, 0);
  private heroYaw = 0;
  private first = true;
  private fpsEma = 60;
  private frameMsEma = 16.7;
  private statT = 0;

  constructor(canvas: HTMLCanvasElement, opts: { auto?: boolean; quality?: StageQuality } = {}) {
    this.canvas = canvas;
    this.auto = !!opts.auto;
    this.quality = opts.quality ?? 'high';
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: this.auto, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.setClearColor(0x05070f, this.auto ? 0 : 1);
    this.renderer.info.autoReset = false; // stats cover the whole frame (scene + bloom passes); reset at frame start
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.05, 80);
    this.scene.fog = new THREE.FogExp2(0x070b16, 0.035);

    // Three-point style lighting: soft warm key, strong icy rim (follows the camera) and a warm bronze kicker from behind.
    this.key = new THREE.DirectionalLight(0xffe2bc, 2.5); this.key.position.set(2.2, 3.4, 3.4); this.scene.add(this.key);
    this.rim = new THREE.DirectionalLight(0x74b6ff, HERO_RIM_INTENSITY.high); this.rim.position.set(-2.8, 2.9, -2.8); this.scene.add(this.rim);
    this.scene.add(this.rim.target);
    this.rimGold = new THREE.DirectionalLight(0xffb066, 1.2); this.rimGold.position.set(2.6, 1.4, -2.6); this.scene.add(this.rimGold);
    const fill = new THREE.DirectionalLight(0x9fb6e0, 0.4); fill.position.set(-2.0, 0.8, 2.8); this.scene.add(fill);
    const hemi = new THREE.HemisphereLight(0x8fb4ea, 0x1a1622, 0.32); this.scene.add(hemi);

    // Dark moody backdrop dome: near-black indigo, a faint cold horizon band and a moon glow behind the hero.
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(40, 32, 20),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false,
        uniforms: { uTop: { value: new THREE.Color(0x04060c) }, uHorizon: { value: new THREE.Color(0x14223a) }, uGlow: { value: new THREE.Color(0x3d6ea8) } },
        vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `varying vec3 vP; uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uGlow;
          void main(){
            vec3 d = normalize(vP);
            float h = smoothstep(-0.08, 0.5, d.y);
            vec3 c = mix(uHorizon, uTop, h);
            float m = pow(max(0.0, dot(d, normalize(vec3(-0.35, 0.22, -1.0)))), 8.0);
            c += uGlow * m * 0.55;
            gl_FragColor = vec4(c, 1.0);
          }`
      })
    );
    this.scene.add(dome);

    // Jagged ice-blue mountain silhouettes in two layers behind the hero.
    const mtnMat = new THREE.MeshBasicMaterial({ color: 0x0e1a2c, fog: true });
    const mtnMat2 = new THREE.MeshBasicMaterial({ color: 0x16273f, fog: true });
    const ridge = (z: number, base: number, amp: number, seed: number, mat: THREE.Material): void => {
      const sh = new THREE.Shape();
      sh.moveTo(-22, -4);
      let x = -22;
      while (x < 22) {
        const w = 1.2 + Math.abs(Math.sin(x * 1.7 + seed)) * 2.2;
        sh.lineTo(x + w * 0.5, base + Math.abs(Math.sin(x * 2.3 + seed * 2.1)) * amp * (0.55 + 0.45 * Math.sin(x * 0.6 + seed)));
        x += w;
        sh.lineTo(x, base + Math.abs(Math.sin(x * 2.3 + seed * 2.1)) * amp * 0.25);
      }
      sh.lineTo(22, -4); sh.closePath();
      const mesh = new THREE.Mesh(new THREE.ShapeGeometry(sh), mat);
      mesh.position.set(0, -0.4, z);
      this.scene.add(mesh);
    };
    ridge(-16, 1.2, 5.2, 0.7, mtnMat);
    ridge(-10.5, 0.4, 3.4, 2.9, mtnMat2);
    ridge(-7, -0.2, 1.8, 5.1, mtnMat);

    // Cold ice spires close to the pedestal so the rim light has something to catch.
    for (let i = 0; i < 9; i++) {
      const a = 2.0 + (i / 8) * 2.6;
      const h = 0.5 + Math.abs(Math.sin(i * 2.3)) * 0.9;
      const ice = new THREE.Mesh(new THREE.ConeGeometry(0.12 + (i % 3) * 0.05, h, 5), new THREE.MeshStandardMaterial({ color: 0x7fa8cc, roughness: 0.25, metalness: 0.1, emissive: 0x1a3650, emissiveIntensity: 0.6, flatShading: true }));
      ice.position.set(Math.sin(a) * 2.6, h * 0.5 - 0.06, Math.cos(a) * 2.6 - 0.6);
      ice.rotation.y = i * 1.3;
      this.scene.add(ice);
    }

    // Environment map from a Poly Haven night sky (CC0, stored in public/hero). It gives the metal real reflections.
    const loader = new THREE.TextureLoader();
    loader.load((import.meta as any).env?.BASE_URL + 'hero/env_night.jpg', (tex) => {
      tex.mapping = THREE.EquirectangularReflectionMapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      try {
        const pm = new THREE.PMREMGenerator(this.renderer);
        const rt = pm.fromEquirectangular(tex);
        this.scene.environment = rt.texture;
        (this.scene as any).environmentIntensity = 0.55;
        pm.dispose();
      } catch { /* env is optional */ }
    }, undefined, () => { /* keep lights only */ });

    this.rig = new HeroRig('mercenary', 1, null, { detail: detailOf(this.quality) });
    this.rig.root.position.y = 0.0;
    this.scene.add(this.rig.root);

    // Frost pedestal under the hero (the rig brings its own soft contact shadow blob).
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 1.05, 0.16, 48), new THREE.MeshStandardMaterial({ color: 0x33506f, roughness: 0.32, metalness: 0.75, envMapIntensity: 1.2 }));
    disc.position.y = -0.09; this.scene.add(disc);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.96, 0.02, 8, 64), new THREE.MeshBasicMaterial({ color: 0x9fd0ff }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.0; this.scene.add(ring);

    this.applyQuality();
    this.resize();
  }

  private applyQuality(): void {
    const q = this.quality;
    const dpr = q === 'low' ? 0.75 : q === 'medium' ? 1.0 : Math.min(1.5, window.devicePixelRatio || 1);
    this.renderer.setPixelRatio(dpr);
    this.rim.intensity = HERO_RIM_INTENSITY[detailOf(q)];
    // Bloom on medium/high only, narrow and high-threshold so only the gem, runes and magic accents glow.
    if (q === 'low') {
      this.composer = null; this.renderPass = null; this.bloomPass = null; this.dofPass = null; this.dofOn = false;
    } else {
      if (!this.composer) {
        this.composer = new EffectComposer(this.renderer);
        this.renderPass = new RenderPass(this.scene, this.camera);
        this.composer.addPass(this.renderPass);
        // Gentle depth of field: only switched on for the high-quality face close-up (focus on the face, soft backdrop).
        this.dofPass = new BokehPass(this.scene, this.camera, { focus: 1.2, aperture: 0.00006, maxblur: 0.0035 });
        this.dofPass.enabled = false;
        this.composer.addPass(this.dofPass);
        this.bloomPass = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.2, 0.24, 1.6);
        this.composer.addPass(this.bloomPass);
        this.composer.addPass(new OutputPass());
      }
      if (this.bloomPass) { this.bloomPass.strength = q === 'high' ? 0.2 : 0.16; this.bloomPass.threshold = 1.6; this.bloomPass.radius = 0.24; }
    }
  }

  setQuality(q: StageQuality): void {
    const prevDetail = detailOf(this.quality);
    this.quality = q;
    if (detailOf(q) !== prevDetail) this.swapHero();
    this.applyQuality();
    this.resize();
  }

  private swapHero(): void {
    const old = this.rig;
    const next = new HeroRig('mercenary', 1, null, { detail: detailOf(this.quality) });
    next.root.position.copy(old.root.position);
    next.root.rotation.copy(old.root.rotation);
    next.auraRing.visible = false; next.auraGlow.visible = false;
    old.root.removeFromParent();
    this.scene.add(next.root);
    (this as { rig: HeroRig }).rig = next;
  }

  /** Switches the stage view; the camera and the hero glide to the new framing. */
  setView(v: HeroView): void {
    if (!HERO_SHOWCASE_VIEWS.includes(v)) return;
    this.view = v;
    if (!this.auto) this.first = true;
  }

  start(): void {
    if (this.raf) return;
    this.resize();
    const loop = (now: number): void => {
      this.raf = requestAnimationFrame(loop);
      const raw = this.last ? (now - this.last) / 1000 : 0.016;
      this.last = now;
      const dt = Math.min(0.05, Math.max(0.0001, raw));
      if (raw > 0 && raw < 0.5) { this.frameMsEma += (raw * 1000 - this.frameMsEma) * 0.08; this.fpsEma = 1000 / Math.max(0.1, this.frameMsEma); }
      this.tick(dt);
    };
    this.raf = requestAnimationFrame(loop);
  }
  stop(): void { if (this.raf) cancelAnimationFrame(this.raf); this.raf = 0; try { this.renderer.dispose(); } catch { /* ignore */ } }

  resize(): void {
    const w = this.canvas.clientWidth || 420, h = this.canvas.clientHeight || 520;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    if (this.composer) this.composer.setSize(w, h);
  }

  /** The rim light sits behind the hero along the camera axis, raised and offset, so it outlines hair and shoulders. */
  private updateRim(): void {
    const cp = this.camera.position;
    const dx = -cp.x, dz = -cp.z; const len = Math.hypot(dx, dz) || 1;
    this.rim.position.set((dx / len) * 3.4 + (-dz / len) * 1.3, 2.6, (dz / len) * 3.4 + (dx / len) * 1.3);
    this.rim.target.position.set(0, 1.2, 0);
    this.rim.target.updateMatrixWorld();
  }

  protected tick(dt: number): void {
    this.t += dt;
    const T = this.t;
    // Keep the canvas size in step with the layout (the phone viewport can change between frames).
    const cw = this.canvas.clientWidth || 420, ch = this.canvas.clientHeight || 520;
    if (Math.abs(this.camera.aspect - cw / ch) > 0.005) this.resize();

    let posX: number, posY: number, posZ: number, lookX: number, lookY: number, lookZ: number;
    let yawTarget: number, yawRate = 0;
    const aspect = Math.max(0.3, this.camera.aspect);
    // Portrait lens for the face close-up (less wide-angle distortion), 30 degree lens for the full-body views.
    const wantFov = this.auto ? 30 : this.view === 'face' ? 20 : 30;
    if (Math.abs(this.camera.fov - wantFov) > 0.01) { this.camera.fov = wantFov; this.camera.updateProjectionMatrix(); }
    const tanH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    if (this.auto) {
      // Title screen: 24 s cycle of full-body orbit, push in to the face close-up, pull back to a bust shot, return.
      const cyc = 24;
      const p = (T % cyc) / cyc;
      const wFace = pulse(p, 0.30, 0.38, 0.50, 0.58);
      const wBust = pulse(p, 0.55, 0.62, 0.70, 0.78);
      const ang = T * 0.4 + 0.6;
      const rad = lerp(lerp(5.35 + Math.sin(T * 0.3) * 0.3, 2.35, wBust), 0.92, wFace);
      posX = Math.sin(ang) * rad; posZ = Math.cos(ang) * rad;
      posY = lerp(lerp(1.52 + Math.sin(T * 0.5) * 0.1, 2.08, wBust), 2.265, wFace);
      lookX = 0; lookY = lerp(lerp(1.28, 1.84, wBust), 2.265, wFace); lookZ = wFace * 0.06;
      const turn = Math.sin(T * 0.35) * 0.4 + 0.2;
      const want = ang + 0.2;
      const delta = Math.atan2(Math.sin(want - turn), Math.cos(want - turn));
      yawTarget = turn + delta * Math.max(wFace, wBust * 0.92);
      this.camPos.set(posX, posY, posZ); this.camLook.set(lookX, lookY, lookZ);
      this.heroYaw = yawTarget;
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
    } else {
      const fullDist = Math.min(8.4, Math.max(5.5, 0.95 / (tanH * aspect)));
      const faceDist = Math.min(2.6, Math.max(1.05, 0.185 / (tanH * aspect)));
      switch (this.view) {
        case 'front': posX = 0; posY = 1.36; posZ = fullDist; lookX = 0; lookY = 1.16; lookZ = 0; yawTarget = 0; break;
        case 'back': posX = 0; posY = 1.36; posZ = fullDist; lookX = 0; lookY = 1.16; lookZ = 0; yawTarget = Math.PI; break;
        case 'face': posX = 0; posY = 2.267; posZ = faceDist; lookX = 0; lookY = 2.267; lookZ = 0.04; yawTarget = Math.sin(T * 0.5) * 0.14; break;
        default: posX = 0; posY = 1.36; posZ = fullDist; lookX = 0; lookY = 1.16; lookZ = 0; yawTarget = T * 0.55; yawRate = 1; break;
      }
      if (this.first) { this.camPos.set(posX, posY, posZ); this.camLook.set(lookX, lookY, lookZ); this.heroYaw = yawTarget; this.first = false; }
      else {
        const k = Math.min(1, dt * 5);
        this.camPos.set(lerp(this.camPos.x, posX, k), lerp(this.camPos.y, posY, k), lerp(this.camPos.z, posZ, k));
        this.camLook.set(lerp(this.camLook.x, lookX, k), lerp(this.camLook.y, lookY, k), lerp(this.camLook.z, lookZ, k));
        if (yawRate === 0) {
          // Shortest-way glide of the hero turn to the view yaw (for 'face' this keeps a small living sway).
          let d = yawTarget - this.heroYaw; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
          this.heroYaw += d * k;
          if (this.view === 'face') this.heroYaw = yawTarget;
        } else this.heroYaw = yawTarget;
      }
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
    }

    this.rig.root.rotation.y = this.heroYaw;
    this.rig.auraRing.visible = false;
    this.rig.auraGlow.visible = false;
    this.rig.update(dt, T, { state: 'idle', move: 0, attack: -1, cast: -1 });
    this.updateRim();
    // Gentle key and kicker shimmer.
    this.key.intensity = 2.45 + Math.sin(T * 0.8) * 0.12;
    this.rim.intensity = HERO_RIM_INTENSITY[detailOf(this.quality)] + Math.sin(T * 0.8) * 0.12;
    this.rimGold.intensity = 1.15 + Math.sin(T * 0.6 + 1.0) * 0.15;

    // Depth of field on the face close-up only, on high quality (and not on the title-screen orbit, to keep it light).
    if (this.dofPass) {
      const en = this.quality === 'high' && this.view === 'face' && !this.auto;
      this.dofPass.enabled = en; this.dofOn = en;
      if (en) {
        const u = (this.dofPass as any).uniforms;
        if (u && u.focus) u.focus.value = this.camera.position.distanceTo(this.camLook);
      }
    }
    if (this.composer && this.bloomPass) {
      this.renderer.info.reset();
      this.composer.render();
    } else {
      this.renderer.info.reset();
      this.renderer.render(this.scene, this.camera);
    }
  }

  state(): StageState {
    const d = this.detailOf();
    return {
      view: this.view, detail: d, quality: this.quality,
      heroTris: this.rig.stats.triangles, heroDraws: this.rig.stats.meshDraws, heroSprites: this.rig.stats.sprites,
      calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles,
      fps: Math.round(this.fpsEma * 10) / 10, frameMs: Math.round(this.frameMsEma * 100) / 100,
      bloom: !!this.composer, dof: this.dofOn
    };
  }
  detailOf(): HeroDetail { return this.rig.detail; }
}

/** Title screen hero showcase: auto orbit with a face close-up, blinks and breathing from the rig itself. */
export class TitleShowcase extends HeroStage {
  constructor(canvas: HTMLCanvasElement) {
    super(canvas, { auto: true, quality: 'high' });
  }
  override resize(): void {
    const w = this.canvas.clientWidth || 420, h = this.canvas.clientHeight || 520;
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    if (this.composer) this.composer.setSize(w, h);
  }
}

/** Full-window showcase mode (?showcase=1): the hero on the stage with view and quality buttons and live stats. */
export class ShowcasePage {
  readonly stage: HeroStage;
  private overlay: HTMLDivElement;
  private statEl: HTMLDivElement;
  private timer = 0;
  private viewBtns = new Map<string, HTMLButtonElement>();
  private qualityBtns = new Map<string, HTMLButtonElement>();

  constructor() {
    document.body.classList.add('showcase-mode');
    const canvas = document.createElement('canvas');
    canvas.className = 'showcase-canvas'; canvas.id = 'showcase-canvas';
    document.body.appendChild(canvas);
    this.stage = new HeroStage(canvas, { quality: 'high' });

    const o = document.createElement('div'); o.className = 'showcase-ui'; this.overlay = o;
    const title = document.createElement('div'); title.className = 'sc-title';
    title.innerHTML = '<b>HEAVENS AGE</b> <span>HERO SHOWCASE · SUNWARD VOW PLATE</span> <i>All hero art made in code</i>';
    o.appendChild(title);
    const views = document.createElement('div'); views.className = 'sc-row sc-views';
    for (const v of HERO_SHOWCASE_VIEWS) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = v.toUpperCase(); b.dataset.view = v;
      b.onclick = () => { this.setView(v); };
      views.appendChild(b); this.viewBtns.set(v, b);
    }
    o.appendChild(views);
    const qs = document.createElement('div'); qs.className = 'sc-row sc-quality';
    for (const q of HERO_STAGE_QUALITIES) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = q === 'high' ? 'PC HIGH' : q.toUpperCase(); b.dataset.quality = q;
      b.onclick = () => { this.setQuality(q); };
      qs.appendChild(b); this.qualityBtns.set(q, b);
    }
    o.appendChild(qs);
    this.statEl = document.createElement('div'); this.statEl.className = 'sc-stats'; this.statEl.id = 'showcase-stats';
    o.appendChild(this.statEl);
    document.body.appendChild(o);
    this.setView('turn');
    this.setQuality('high');
    this.statEl.textContent = this.statLine();
    this.timer = window.setInterval(() => { this.statEl.textContent = this.statLine(); }, 250);
  }

  private statLine(): string {
    const s = this.stage.state();
    return `VIEW ${s.view.toUpperCase()}  ·  HERO ${s.detail.toUpperCase()}  ·  HERO ${s.heroTris.toLocaleString()} TRIS / ${s.heroDraws} DRAWS  ·  STAGE ${s.calls} CALLS / ${s.triangles.toLocaleString()} TRIS  ·  ${s.fps.toFixed(0)} FPS (${s.frameMs.toFixed(1)} ms)  ·  BLOOM ${s.bloom ? 'ON' : 'OFF'}  ·  DOF ${s.dof ? 'ON' : 'OFF'}`;
  }
  setView(v: HeroView): void {
    this.stage.setView(v);
    for (const [k, b] of this.viewBtns) b.classList.toggle('on', k === v);
    this.statEl.textContent = this.statLine();
  }
  setQuality(q: StageQuality): void {
    this.stage.setQuality(q);
    for (const [k, b] of this.qualityBtns) b.classList.toggle('on', k === q);
    this.statEl.textContent = this.statLine();
  }
  state(): StageState { return this.stage.state(); }
  start(): void { this.stage.start(); }
  stop(): void { this.stage.stop(); if (this.timer) clearInterval(this.timer); this.overlay.remove(); }
}
