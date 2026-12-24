// Title screen hero showcase: a cinematic canvas with its own small WebGL renderer.
// A slow orbit moves in to a face close-up and back out, with a warm key light, strong icy rim light and a dark
// mountain backdrop. Environment reflections come from a Poly Haven night sky (CC0, stored in public/hero).
// Loaded lazily by the title screen only.
import * as THREE from 'three';
import { HeroRig } from '../entities/rig';

const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
const smooth = (a: number, b: number, x: number): number => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** 0 outside, 1 inside, with smooth ramps. */
const pulse = (x: number, a: number, b: number, c: number, d: number): number => smooth(a, b, x) * (1 - smooth(c, d, x));

export class TitleShowcase {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private rig: HeroRig;
  private raf = 0;
  private t = 0;
  private last = 0;
  private canvas: HTMLCanvasElement;
  private rim: THREE.DirectionalLight;
  private rimGold: THREE.DirectionalLight;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setClearColor(0x000000, 0);
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.05, 80);
    this.scene.fog = new THREE.FogExp2(0x070b16, 0.035);

    // Lighting: soft warm key, strong icy blue rim from behind-left and a warm bronze kicker from behind-right.
    const key = new THREE.DirectionalLight(0xffe2bc, 3.6); key.position.set(2.2, 3.4, 3.4); this.scene.add(key);
    this.rim = new THREE.DirectionalLight(0x74b6ff, 5.2); this.rim.position.set(-2.8, 2.9, -2.8); this.scene.add(this.rim);
    this.rimGold = new THREE.DirectionalLight(0xffb066, 1.9); this.rimGold.position.set(2.6, 1.4, -2.6); this.scene.add(this.rimGold);
    const fill = new THREE.DirectionalLight(0x9fb6e0, 0.55); fill.position.set(-2.0, 0.8, 2.8); this.scene.add(fill);
    const hemi = new THREE.HemisphereLight(0x8fb4ea, 0x1a1622, 0.42); this.scene.add(hemi);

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
            // Cold moon glow low behind the hero (-z side).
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

    // Environment map from a Poly Haven night sky (equirect JPG, 1024x512). It gives the metal real reflections.
    const loader = new THREE.TextureLoader();
    loader.load((import.meta as any).env?.BASE_URL + 'hero/env_night.jpg', (tex) => {
      tex.mapping = THREE.EquirectangularReflectionMapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      try {
        const pm = new THREE.PMREMGenerator(this.renderer);
        const rt = pm.fromEquirectangular(tex);
        this.scene.environment = rt.texture;
        (this.scene as any).environmentIntensity = 0.9;
        pm.dispose();
      } catch { /* env is optional */ }
    }, undefined, () => { /* keep lights only */ });

    this.rig = new HeroRig('mercenary', 1, null);
    this.rig.root.position.y = 0.0;
    this.scene.add(this.rig.root);

    // Frost pedestal under the hero.
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 1.05, 0.16, 48), new THREE.MeshStandardMaterial({ color: 0x33506f, roughness: 0.32, metalness: 0.75, envMapIntensity: 1.2 }));
    disc.position.y = -0.09; this.scene.add(disc);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.96, 0.02, 8, 64), new THREE.MeshBasicMaterial({ color: 0x9fd0ff }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.0; this.scene.add(ring);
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
    const T = this.t;
    // 24 s cycle: full-body orbit, push in to the face close-up, pull back to a bust shot, return to the orbit.
    const cyc = 24;
    const p = (T % cyc) / cyc;
    const wFace = pulse(p, 0.30, 0.38, 0.50, 0.58);
    const wBust = pulse(p, 0.55, 0.62, 0.70, 0.78);
    const ang = T * 0.4 + 0.6;
    const rad = lerp(lerp(5.35 + Math.sin(T * 0.3) * 0.3, 2.35, wBust), 0.92, wFace);
    const camY = lerp(lerp(1.52 + Math.sin(T * 0.5) * 0.1, 2.08, wBust), 2.285, wFace);
    const lookY = lerp(lerp(1.28, 1.84, wBust), 2.285, wFace);
    const lookZ = wFace * 0.06;
    this.camera.position.set(Math.sin(ang) * rad, camY, Math.cos(ang) * rad);
    this.camera.lookAt(0, lookY, lookZ);
    // Slow turn while orbiting, then face the camera for the close-up and bust.
    // Take the short way round so the hero does not spin the long way when the close-up starts.
    const turn = Math.sin(T * 0.35) * 0.4 + 0.2;
    const want = ang + 0.2;
    const delta = Math.atan2(Math.sin(want - turn), Math.cos(want - turn));
    this.rig.root.rotation.y = turn + delta * Math.max(wFace, wBust * 0.92);
    this.rig.auraRing.visible = false;
    if (this.rig.auraGlow) this.rig.auraGlow.visible = false;
    this.rig.update(dt, T, { state: 'idle', move: 0, attack: -1, cast: -1 });
    // Gentle key/rim shimmer.
    this.rim.intensity = 5.0 + Math.sin(T * 0.8) * 0.5;
    this.rimGold.intensity = 1.8 + Math.sin(T * 0.6 + 1.0) * 0.3;
    this.renderer.render(this.scene, this.camera);
  }
}
