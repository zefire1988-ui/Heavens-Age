// Pooled visual effects: one shared instanced GPU particle system (sparks, embers, dust, smoke, snow, mist, ash,
// loot sparkles), shockwave rings, blade trails, ground runes / fire / frost, slash arcs, beams, projectiles, hit
// flashes, damage popups and camera shake. Every pool is built once at start-up; the update loop allocates nothing.
// Tier budgets (shared/vfx.ts) cap the live particle count and the number of active slots; low gets a cheap version
// of every effect and no extra render targets are used.
import * as THREE from 'three';
import { getTextures } from '../core/textures';
import { labelScale } from '../core/labels';
import type { QualityName } from '../../shared/constants';
import { VFX_MAX_POOL, bladeTrailSpan, elementForSkill, scaleCount, vfxBudget, type SkillElement, type VfxBudget } from '../../shared/vfx';

// ---------------------------------------------------------------- particle shader (instanced billboards)
// shape: 0 = soft round glow, 1 = streak spark along its velocity, 2 = soft smoke puff.
// blend: 0 = additive glow (alpha channel 0, colour premultiplied), 1 = alpha-blended puff.
const P_VERT = `
attribute vec3 aPos; attribute vec3 aVel; attribute vec3 aColor; attribute vec4 aParams;
varying vec3 vColor; varying float vAlpha; varying float vBlend; varying vec2 vUv;
void main() {
  float size = aParams.x; float shape = aParams.z; float blend = aParams.w;
  vec4 mv = modelViewMatrix * vec4(aPos, 1.0);
  vec3 vv = (modelViewMatrix * vec4(aVel, 0.0)).xyz;
  vec2 q = position.xy;
  vec2 off;
  if (shape > 0.5 && shape < 1.5) {
    float vl = length(vv.xy);
    vec2 d = vl > 0.0001 ? vv.xy / vl : vec2(0.0, 1.0);
    vec2 p = vec2(-d.y, d.x);
    float stretch = 1.0 + min(3.5, vl * 0.07);
    off = d * q.x * size * stretch + p * q.y * size * 0.5;
  } else {
    off = q * size;
  }
  mv.xy += off;
  gl_Position = projectionMatrix * mv;
  vColor = aColor; vAlpha = aParams.y; vBlend = blend; vUv = q + 0.5;
}`;
const P_FRAG = `
varying vec3 vColor; varying float vAlpha; varying float vBlend; varying vec2 vUv;
void main() {
  float d = clamp(length(vUv - 0.5) * 2.0, 0.0, 1.0);
  if (vBlend > 0.5) {
    float s = 1.0 - smoothstep(0.0, 1.0, d);
    float a = s * s * vAlpha;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vColor * a, a);
  } else {
    float g = 1.0 - smoothstep(0.0, 1.0, d);
    float a = g * g * vAlpha;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vColor * (a * 1.15), 0.0);
  }
}`;

// ---------------------------------------------------------------- ring / ground shaders
const UV_VERT = `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const RING_FRAG = `
varying vec2 vUv; uniform vec3 uColor; uniform vec3 uColor2; uniform float uAlpha; uniform float uFill;
void main() {
  float v = clamp(vUv.y, 0.0, 1.0);
  float edge = smoothstep(0.0, 0.6, v) * (1.0 - smoothstep(0.84, 1.0, v));
  edge *= edge;
  float core = (1.0 - smoothstep(0.0, 0.92, v)) * uFill * 0.22;
  float a = clamp(edge * 1.15 + core * 0.6, 0.0, 1.0) * uAlpha;
  if (a < 0.004) discard;
  vec3 c = mix(uColor2, uColor, smoothstep(0.35, 0.95, v));
  gl_FragColor = vec4(c * (a * 1.05), 0.0);
}`;
const GROUND_FRAG = `
varying vec2 vUv; uniform vec3 uColor; uniform vec3 uColor2; uniform float uTime; uniform float uAlpha; uniform float uMode;
float band(float d, float w) { return 1.0 - smoothstep(0.0, w, abs(d)); }
void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  float a = atan(p.y, p.x);
  float ring1 = band(r - 0.94, 0.045);
  float ring2 = band(r - 0.72, 0.028);
  float inside = 1.0 - smoothstep(0.92, 1.02, r);
  float aout = 0.0; vec3 c = uColor;
  if (uMode < 0.5) {
    float ph = fract((a + uTime * 0.35) / 6.2831853 * 20.0);
    float tick = step(0.42, ph) * step(ph, 0.8) * step(0.77, r) * step(r, 0.89);
    float sp = abs(fract(a / 1.5707963 + 0.5) - 0.5);
    float spokes = (1.0 - smoothstep(0.0, 0.09, sp)) * (1.0 - smoothstep(0.55, 0.72, r)) * 0.55;
    float star = band(r - (0.34 + 0.06 * cos(4.0 * a + uTime * 0.8)), 0.045) * 0.9;
    float pulse = 0.72 + 0.28 * sin(uTime * 3.2 + r * 5.0);
    aout = (ring1 * 0.85 + ring2 * 0.5 + tick * 0.7 + spokes * 0.8 + star * 0.8 + inside * 0.045) * uAlpha * pulse;
    c = mix(uColor2, uColor, clamp(ring1 + tick * 0.5 + star * 0.5, 0.0, 1.0));
  } else if (uMode < 1.5) {
    float flick = 0.65 + 0.35 * sin(uTime * 9.0 + r * 5.0) * sin(uTime * 5.3 + a * 3.0);
    aout = (inside * (0.14 + 0.2 * (1.0 - r)) * flick + ring1 * 0.8 + ring2 * 0.3 * flick) * uAlpha;
    c = mix(uColor, uColor2, clamp((1.0 - r) * 0.65 * flick, 0.0, 1.0));
  } else {
    float sp2 = abs(fract(a / 1.0471976 + 0.5) - 0.5);
    float flake = (1.0 - smoothstep(0.0, 0.10, sp2)) * (1.0 - smoothstep(0.5, 0.95, r)) * 0.5;
    float crystals = band(r - 0.55, 0.035) + band(r - 0.3, 0.05) * 0.8;
    aout = (ring1 * 0.75 + ring2 * 0.35 + flake * 0.75 + crystals * 0.3 + inside * 0.3) * uAlpha * (0.82 + 0.18 * sin(uTime * 2.2));
    c = mix(uColor, uColor2, clamp(inside * 0.18, 0.0, 1.0));
  }
  if (aout < 0.004) discard;
  // Premultiplied alpha blend: the fill tints the ground (frost reads blue on snow) while the rings still glow.
  float amul = uMode < 0.5 ? 0.5 : (uMode < 1.5 ? 0.45 : 1.5);
  gl_FragColor = vec4(c * (aout * 1.15), clamp(aout * amul, 0.0, 0.92));
}`;
const TRAIL_VERT = `attribute float aAlpha; attribute vec3 aColor; varying float vA; varying vec3 vC;
void main() { vA = aAlpha; vC = aColor; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const TRAIL_FRAG = `varying float vA; varying vec3 vC;
void main() { float a = clamp(vA, 0.0, 1.0); if (a < 0.004) discard; gl_FragColor = vec4(vC * (a * 1.5 + a * a * 0.8), 0.0); }`;

// ---------------------------------------------------------------- pools
interface RingFx { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; t: number; dur: number; radius: number; fill: number; }
interface SlashFx { group: THREE.Group; mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; t: number; dur: number; dist: number; spin: number; tilt: number; sx: number; }
interface BeamFx { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; t: number; dur: number; length: number; width: number; vertical: boolean; }
interface ProjFx { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; t: number; dur: number; from: THREE.Vector3; to: THREE.Vector3; arc: number; scale: number; }
interface DmgFx { sprite: THREE.Sprite; mat: THREE.SpriteMaterial; tex: THREE.CanvasTexture; canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; t: number; dur: number; vy: number; x: number; y: number; z: number; active: boolean; big: boolean; }
interface FlashFx { sprite: THREE.Sprite; mat: THREE.SpriteMaterial; t: number; dur: number; size: number; }
interface GroundFx { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; t: number; dur: number; radius: number; mode: number; color: number; color2: number; spawnT: number; }
const TRAIL_CAP = 26;
interface TrailFx {
  mesh: THREE.Mesh; geo: THREE.BufferGeometry; pos: Float32Array; col: Float32Array; alpha: Float32Array;
  bx: Float32Array; by: Float32Array; bz: Float32Array; tx: Float32Array; ty: Float32Array; tz: Float32Array; st: Float32Array;
  head: number; n: number; color: number; active: boolean; lastActive: number;
}

const _c = new THREE.Color();
const _c2 = new THREE.Color();

export class Effects {
  parent: THREE.Object3D;
  shake = 0;
  onFlash: ((color: number, strength: number) => void) | null = null;
  budget: VfxBudget;
  shakeScale = 1;
  /** Live particle count after the last update (diagnostics and tests). */
  activeParticles = 0;

  private cap = VFX_MAX_POOL;
  private pts: THREE.Mesh;
  private pMat: THREE.ShaderMaterial;
  private pPos = new Float32Array(VFX_MAX_POOL * 3);
  private pVel = new Float32Array(VFX_MAX_POOL * 3);
  private pCol = new Float32Array(VFX_MAX_POOL * 3);
  private pPr = new Float32Array(VFX_MAX_POOL * 4); // gpu params: size, alpha, shape, blend
  private pLife = new Float32Array(VFX_MAX_POOL);
  private pMax = new Float32Array(VFX_MAX_POOL);
  private pSize0 = new Float32Array(VFX_MAX_POOL);
  private pSize1 = new Float32Array(VFX_MAX_POOL);
  private pGrav = new Float32Array(VFX_MAX_POOL);
  private pDrag = new Float32Array(VFX_MAX_POOL);
  private pFade = new Float32Array(VFX_MAX_POOL);
  private cursor = 0;
  private anyAlive = false;
  private emitDirty = false;
  private clock = 0;
  private ambT = 0;

  private ringGeo: THREE.RingGeometry;
  private ringGeoPlain: THREE.RingGeometry;
  private rings: RingFx[] = [];
  private slashes: SlashFx[] = [];
  private beams: BeamFx[] = [];
  private projs: ProjFx[] = [];
  private dmgs: DmgFx[] = [];
  private flashes: FlashFx[] = [];
  private grounds: GroundFx[] = [];
  private trails: TrailFx[] = [];
  private trailMat: THREE.ShaderMaterial;
  private groundGeo: THREE.PlaneGeometry;

  constructor(parent: THREE.Object3D, tier: QualityName = 'high') {
    this.parent = parent;
    this.budget = vfxBudget(tier);
    this.cap = this.budget.maxParticles;

    // ---- one shared instanced particle system ----
    const pg = new THREE.InstancedBufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
    pg.setIndex([0, 1, 2, 0, 2, 3]);
    pg.setAttribute('aPos', new THREE.InstancedBufferAttribute(this.pPos, 3).setUsage(THREE.DynamicDrawUsage));
    pg.setAttribute('aVel', new THREE.InstancedBufferAttribute(this.pVel, 3).setUsage(THREE.DynamicDrawUsage));
    pg.setAttribute('aColor', new THREE.InstancedBufferAttribute(this.pCol, 3).setUsage(THREE.DynamicDrawUsage));
    pg.setAttribute('aParams', new THREE.InstancedBufferAttribute(this.pPr, 4).setUsage(THREE.DynamicDrawUsage));
    pg.instanceCount = this.cap;
    this.pMat = new THREE.ShaderMaterial({
      vertexShader: P_VERT, fragmentShader: P_FRAG, transparent: true, depthWrite: false, depthTest: true,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor
    });
    this.pts = new THREE.Mesh(pg, this.pMat);
    this.pts.frustumCulled = false; this.pts.renderOrder = 8;
    parent.add(this.pts);

    // ---- shockwave rings (disc shader: bright leading edge + soft fill) ----
    this.ringGeo = new THREE.RingGeometry(0.02, 1, 48, 2);
    this.ringGeo.rotateX(-Math.PI / 2);
    this.ringGeoPlain = new THREE.RingGeometry(0.78, 1, 48, 1);
    this.ringGeoPlain.rotateX(-Math.PI / 2);
    const maxRings = 12;
    for (let i = 0; i < maxRings; i++) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: UV_VERT, fragmentShader: RING_FRAG, transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
        uniforms: { uColor: { value: new THREE.Color(1, 1, 1) }, uColor2: { value: new THREE.Color(1, 1, 1) }, uAlpha: { value: 0 }, uFill: { value: 0.3 } }
      });
      const mesh = new THREE.Mesh(this.ringGeo, mat);
      mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 6;
      parent.add(mesh);
      this.rings.push({ mesh, mat, t: 0, dur: 0, radius: 1, fill: 0.3 });
    }

    // ---- slash arcs ----
    const slashGeo = new THREE.RingGeometry(0.32, 1, 24, 1, -0.95, 1.9);
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
      const mesh = new THREE.Mesh(slashGeo, mat);
      const group = new THREE.Group();
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = 1.05;
      group.add(mesh);
      group.visible = false; group.frustumCulled = false;
      parent.add(group);
      this.slashes.push({ group, mesh, mat, t: 0, dur: 0.3, dist: 2, spin: 0, tilt: 0, sx: 1 });
    }
    // ---- beams ----
    const beamGeo = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < 12; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
      const mesh = new THREE.Mesh(beamGeo, mat);
      mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 7;
      parent.add(mesh);
      this.beams.push({ mesh, mat, t: 0, dur: 0.4, length: 5, width: 1, vertical: false });
    }
    // ---- projectiles ----
    const projGeo = new THREE.SphereGeometry(1, 8, 6);
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
      const mesh = new THREE.Mesh(projGeo, mat);
      mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 7;
      parent.add(mesh);
      this.projs.push({ mesh, mat, t: 0, dur: 0.25, from: new THREE.Vector3(), to: new THREE.Vector3(), arc: 0, scale: 0.5 });
    }
    // ---- hit flash sprites (shared glow texture) ----
    const glowTex = getTextures().glow;
    for (let i = 0; i < 8; i++) {
      const mat = new THREE.SpriteMaterial({ map: glowTex, color: 0xffffff, transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, opacity: 0 });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false; sprite.renderOrder = 9;
      parent.add(sprite);
      this.flashes.push({ sprite, mat, t: 0, dur: 0.16, size: 2 });
    }
    // ---- damage popups ----
    const popups = Math.max(8, this.budget.maxPopups);
    for (let i = 0; i < popups; i++) {
      const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 96;
      const ctx = canvas.getContext('2d')!;
      const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false, opacity: 0 });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false; sprite.renderOrder = 30;
      parent.add(sprite);
      this.dmgs.push({ sprite, mat, tex, canvas, ctx, t: 0, dur: 0.95, vy: 2.4, x: 0, y: 0, z: 0, active: false, big: false });
    }
    // ---- ground effects (rune / fire / frost) ----
    this.groundGeo = new THREE.PlaneGeometry(1, 1);
    this.groundGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: UV_VERT, fragmentShader: GROUND_FRAG, transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
        uniforms: { uColor: { value: new THREE.Color(1, 1, 1) }, uColor2: { value: new THREE.Color(1, 1, 1) }, uTime: { value: 0 }, uAlpha: { value: 0 }, uMode: { value: 0 } }
      });
      const mesh = new THREE.Mesh(this.groundGeo, mat);
      mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 5;
      parent.add(mesh);
      this.grounds.push({ mesh, mat, t: 0, dur: 0, radius: 2, mode: 0, color: 0xffffff, color2: 0xffffff, spawnT: 0 });
    }
    // ---- blade trails (ribbon sampled from the live weapon socket) ----
    this.trailMat = new THREE.ShaderMaterial({
      vertexShader: TRAIL_VERT, fragmentShader: TRAIL_FRAG, transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor
    });
    for (let s = 0; s < 2; s++) {
      const pos = new Float32Array(TRAIL_CAP * 2 * 3);
      const col = new Float32Array(TRAIL_CAP * 2 * 3);
      const alpha = new Float32Array(TRAIL_CAP * 2);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
      const idx: number[] = [];
      for (let i = 0; i < TRAIL_CAP - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      geo.setIndex(idx);
      geo.setDrawRange(0, 0);
      const mesh = new THREE.Mesh(geo, this.trailMat);
      mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 7;
      parent.add(mesh);
      this.trails.push({
        mesh, geo, pos, col, alpha,
        bx: new Float32Array(TRAIL_CAP), by: new Float32Array(TRAIL_CAP), bz: new Float32Array(TRAIL_CAP),
        tx: new Float32Array(TRAIL_CAP), ty: new Float32Array(TRAIL_CAP), tz: new Float32Array(TRAIL_CAP), st: new Float32Array(TRAIL_CAP),
        head: 0, n: 0, color: 0xffffff, active: false, lastActive: -1
      });
    }
  }

  /** Applies a new graphics tier budget without reallocating pools (pools are sized for the largest tier once). */
  setTier(tier: QualityName): void {
    this.budget = vfxBudget(tier);
    this.cap = Math.min(this.budget.maxParticles, VFX_MAX_POOL);
    (this.pts.geometry as THREE.InstancedBufferGeometry).instanceCount = this.cap;
    if (this.cursor >= this.cap) this.cursor = 0;
  }

  /** Camera shake scale from the menu: 0 turns shake off. */
  setShakeScale(v: number): void {
    this.shakeScale = Math.max(0, Math.min(2, Number.isFinite(v) ? v : 1));
    if (this.shakeScale <= 0) this.shake = 0;
  }

  // ---------- particle emit (one shared pool, ring buffer: new particles replace the oldest) ----------
  private emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, r: number, g: number, b: number, size0: number, size1: number, life: number, grav: number, drag: number, shape: number, blend: number, fade: number): void {
    const cap = this.cap;
    const i = this.cursor; this.cursor = (this.cursor + 1) % cap;
    const i3 = i * 3, i4 = i * 4;
    this.pPos[i3] = x; this.pPos[i3 + 1] = y; this.pPos[i3 + 2] = z;
    this.pVel[i3] = vx; this.pVel[i3 + 1] = vy; this.pVel[i3 + 2] = vz;
    this.pCol[i3] = r; this.pCol[i3 + 1] = g; this.pCol[i3 + 2] = b;
    this.pLife[i] = life; this.pMax[i] = life;
    this.pSize0[i] = size0; this.pSize1[i] = size1;
    this.pGrav[i] = grav; this.pDrag[i] = drag; this.pFade[i] = fade;
    this.pPr[i4] = size0; this.pPr[i4 + 1] = 0; this.pPr[i4 + 2] = shape; this.pPr[i4 + 3] = blend;
    this.anyAlive = true; this.emitDirty = true;
  }

  /** Soft glowing dot burst (kept for the old call sites). */
  burst(x: number, y: number, z: number, color: number, count: number, speed: number, size = 0.5, up = 3, life = 0.65, gravity = 6): void {
    _c.setHex(color);
    const n = scaleCount(count, this.budget);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, b = (Math.random() - 0.5) * Math.PI;
      const sp = speed * (0.35 + Math.random() * 0.65);
      this.emit(x + (Math.random() - 0.5) * 0.4, y + Math.random() * 0.6, z + (Math.random() - 0.5) * 0.4,
        Math.cos(a) * Math.cos(b) * sp, Math.sin(b) * sp * 0.6 + up * (0.4 + Math.random() * 0.6), Math.sin(a) * Math.cos(b) * sp,
        _c.r, _c.g, _c.b, size * (0.6 + Math.random() * 0.8), size * 0.25, life * (0.6 + Math.random() * 0.5), gravity, 0.6, 0, 0, 1.4);
    }
  }

  /** Metal-hit sparks: bright hot streaks that fly out and fall. */
  sparks(x: number, y: number, z: number, color: number, count: number, speed = 6, size = 0.3, life = 0.42): void {
    _c.setHex(color);
    const n = scaleCount(count, this.budget);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, el = (Math.random() - 0.2) * 1.3;
      const sp = speed * (0.45 + Math.random() * 0.85);
      const vx = Math.cos(a) * Math.cos(el) * sp, vy = Math.sin(el) * sp + 1.4, vz = Math.sin(a) * Math.cos(el) * sp;
      const l = life * (0.55 + Math.random() * 0.6);
      this.emit(x, y, z, vx, vy, vz, _c.r, _c.g, _c.b, size * (0.7 + Math.random() * 0.9), size * 0.12, l, 9.5, 1.1, 1, 0, 1.1);
    }
  }

  /** Rising embers (buoyant hot motes). */
  embers(x: number, y: number, z: number, color: number, count: number, radius = 0.9, speed = 1.6, life = 1.3): void {
    _c.setHex(color);
    const n = scaleCount(count, this.budget);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * radius;
      const sp = speed * (0.35 + Math.random() * 0.9);
      this.emit(x + Math.cos(a) * rr, y + Math.random() * radius * 0.9, z + Math.sin(a) * rr,
        Math.cos(a) * sp * 0.35 + (Math.random() - 0.5) * 0.6, sp, Math.sin(a) * sp * 0.35 + (Math.random() - 0.5) * 0.6,
        _c.r, _c.g, _c.b, 0.16 + Math.random() * 0.14, 0.04, life * (0.55 + Math.random() * 0.7), -1.1, 0.7, 0, 0, 1.6);
    }
  }

  /** Soft alpha-blended puffs: smoke, dust, ash, snow and mist. */
  puffs(x: number, y: number, z: number, color: number, count: number, radius: number, rise: number, life: number, size: number, drift = 0.6): void {
    _c.setHex(color);
    const n = scaleCount(count, this.budget);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * radius;
      const sp = drift * (0.3 + Math.random() * 0.9);
      this.emit(x + Math.cos(a) * rr, y + Math.random() * 0.35, z + Math.sin(a) * rr,
        Math.cos(a) * sp, rise * (0.5 + Math.random() * 0.8), Math.sin(a) * sp,
        _c.r, _c.g, _c.b, size * (0.34 + Math.random() * 0.28), size * (0.85 + Math.random() * 0.45), life * (0.65 + Math.random() * 0.5), -0.15, 1.6, 2, 1, 1.0);
    }
  }

  /** Small loot sparkle shower that falls slowly and twinkles. */
  lootSparkle(x: number, y: number, z: number, count: number, radius = 0.7): void {
    const n = scaleCount(count, this.budget);
    for (let i = 0; i < n; i++) {
      const gold = i % 3 !== 0;
      _c.setHex(gold ? 0xffe27a : 0xbfe8ff);
      const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * radius;
      this.emit(x + Math.cos(a) * rr, y + 0.6 + Math.random() * 1.4, z + Math.sin(a) * rr,
        Math.cos(a) * 0.5, 0.8 + Math.random() * 1.2, Math.sin(a) * 0.5,
        _c.r, _c.g, _c.b, 0.15 + Math.random() * 0.12, 0.04, 0.8 + Math.random() * 0.7, 1.6, 0.8, 0, 0, 1.8);
    }
  }

  /** Snow puff at the feet (light kicks up a little powder). */
  snowPuff(x: number, y: number, z: number, count = 4, radius = 0.5): void {
    this.puffs(x, y + 0.08, z, 0xe8f1ff, count, radius, 0.5, 0.55, 0.36, 0.7);
  }

  /** Dust / ash puff on heavy impacts. */
  dust(x: number, y: number, z: number, color: number, count = 6, radius = 0.8): void {
    this.puffs(x, y + 0.1, z, color, count, radius, 0.6, 0.9, 0.5, 0.9);
  }

  // ---------- shockwave rings ----------
  /** Flat expanding ring on the ground. `fill` adds a soft inner flash for heavy hits. */
  shockwave(x: number, y: number, z: number, color: number, radius: number, dur = 0.5, delay = 0, fill = 0.45, color2 = 0xffffff, strong = false): void {
    const cap = this.budget.maxRings;
    let slot: RingFx | null = null;
    for (let i = 0; i < cap; i++) { const r = this.rings[i]; if (r.dur > 0 && r.t < r.dur) continue; slot = r; break; }
    if (!slot) return; // at the tier cap: the extra ring is skipped (never exceeds the effect budget)
    slot.mesh.position.set(x, y + 0.16, z);
    slot.mesh.scale.setScalar(radius * 0.12);
    slot.mesh.visible = true;
    slot.mat.uniforms.uColor.value.setHex(color);
    slot.mat.uniforms.uColor2.value.setHex(color2);
    slot.mat.uniforms.uFill.value = fill;
    slot.mat.uniforms.uAlpha.value = 0;
    slot.mesh.geometry = strong ? this.ringGeoPlain : this.ringGeo;
    slot.t = -delay; slot.dur = dur; slot.radius = radius; slot.fill = fill;
  }

  ring(x: number, y: number, z: number, color: number, radius: number, dur = 0.5, delay = 0): void {
    this.shockwave(x, y, z, color, radius, dur, delay, 0.25, 0xffffff, false);
  }

  // ---------- hit flash ----------
  /** Bright star flash sprite + hot sparks at the hit point. */
  hitFlash(x: number, y: number, z: number, size: number, color = 0xffffff, crit = false): void {
    const cap = this.budget.maxFlashes;
    let slot: FlashFx | null = null;
    for (let i = 0; i < cap; i++) { const f = this.flashes[i]; if (f.t >= f.dur) { slot = f; break; } }
    if (slot) {
      slot.sprite.position.set(x, y, z);
      slot.mat.color.setHex(color);
      slot.mat.opacity = 1;
      slot.sprite.scale.setScalar(size * 0.6);
      slot.t = 0; slot.dur = crit ? 0.18 : 0.13; slot.size = size * (crit ? 1.35 : 1.05);
      slot.sprite.visible = true;
    }
    this.sparks(x, y, z, color, crit ? 12 : 6, crit ? 7.5 : 5.5, crit ? 0.36 : 0.28, 0.42);
    if (crit) this.embers(x, y - 0.2, z, color, 5, 0.4, 1.2, 0.7);
  }

  addShake(v: number): void {
    const k = this.budget.shake * this.shakeScale;
    if (k <= 0) return;
    const s = v * k;
    if (s > this.shake) this.shake = Math.min(1.6, s);
  }

  // ---------- ground effects: rune / fire / frost ----------
  groundEffect(kind: 'rune' | 'fire' | 'frost', x: number, y: number, z: number, color: number, radius = 2.2, dur = 2.0, color2 = 0xffffff): void {
    const cap = this.budget.maxGround;
    let slot: GroundFx | null = null;
    for (let i = 0; i < cap; i++) { const g = this.grounds[i]; if (g.dur > 0 && g.t < g.dur) continue; slot = g; break; }
    if (!slot) return; // at the tier cap
    const mode = kind === 'rune' ? 0 : kind === 'fire' ? 1 : 2;
    slot.mode = mode; slot.color = color; slot.color2 = color2;
    slot.t = 0; slot.dur = dur; slot.radius = radius; slot.spawnT = 0;
    slot.mesh.position.set(x, y + 0.07, z);
    slot.mesh.scale.set(radius * 2.2, 1, radius * 2.2);
    slot.mesh.rotation.y = Math.random() * Math.PI * 2;
    slot.mat.uniforms.uColor.value.setHex(color);
    slot.mat.uniforms.uColor2.value.setHex(color2);
    slot.mat.uniforms.uMode.value = mode;
    slot.mat.uniforms.uTime.value = 0;
    slot.mat.uniforms.uAlpha.value = 0;
    slot.mesh.visible = true;
  }

  // ---------- blade trail ----------
  /** Feeds the live blade base and tip (world space) each frame while the sword swings. Call with active=false to stop. */
  bladeSwing(active: boolean, color: number, bx = 0, by = 0, bz = 0, tx = 0, ty = 0, tz = 0): void {
    const cap = this.budget.maxTrails;
    if (cap <= 0 || this.trails.length === 0) return;
    let slot = this.trails[0];
    for (let i = 0; i < Math.min(cap, this.trails.length); i++) {
      if (this.trails[i].active || (this.clock - this.trails[i].lastActive) < this.budget.trailLife) { slot = this.trails[i]; break; }
    }
    if (!active) {
      if (slot.active) { slot.active = false; slot.lastActive = this.clock; }
      return;
    }
    if (!slot.active) { slot.active = true; slot.n = 0; slot.head = 0; slot.color = color; }
    slot.lastActive = this.clock;
    const h0 = (slot.head - 1 + TRAIL_CAP) % TRAIL_CAP;
    if (slot.n > 0) {
      const dx = bx - slot.bx[h0], dy = by - slot.by[h0], dz = bz - slot.bz[h0];
      if (dx * dx + dy * dy + dz * dz < 0.0004) return;
    }
    const h = slot.head;
    slot.bx[h] = bx; slot.by[h] = by; slot.bz[h] = bz;
    slot.tx[h] = tx; slot.ty[h] = ty; slot.tz[h] = tz;
    slot.st[h] = this.clock;
    slot.head = (h + 1) % TRAIL_CAP;
    if (slot.n < TRAIL_CAP) slot.n++;
  }

  // ---------- slash arcs ----------
  slash(x: number, y: number, z: number, yaw: number, color: number, dist: number, size = 3.2, dur = 0.32, tilt = 0.25, spin = 1.6): void {
    const cap = this.budget.maxSlashes;
    for (let i = 0; i < cap; i++) {
      const s = this.slashes[i];
      if (s.dur > 0 && s.t < s.dur) continue;
      s.group.position.set(x, y, z); s.group.rotation.set(0, yaw, 0);
      s.mesh.scale.setScalar(size * 0.4); s.mesh.rotation.z = -1.05; s.mesh.rotation.y = 0; s.mesh.rotation.x = -Math.PI / 2;
      s.mat.color.setHex(color); s.mat.opacity = 1; s.t = 0; s.dur = dur; s.dist = dist; s.spin = spin; s.tilt = tilt; s.sx = size;
      s.group.visible = true;
      return;
    }
  }

  // ---------- beams / pillars ----------
  beam(x: number, y: number, z: number, yaw: number, color: number, length: number, width = 0.6, dur = 0.4, vertical = false, height = 10): void {
    const cap = this.budget.maxBeams;
    for (let i = 0; i < cap; i++) {
      const b = this.beams[i];
      if (b.dur > 0 && b.t < b.dur) continue;
      b.mat.color.setHex(color); b.mat.opacity = 0.95; b.t = 0; b.dur = dur; b.length = length; b.width = width; b.vertical = vertical;
      if (vertical) {
        b.mesh.position.set(x, y + height * 0.5, z); b.mesh.rotation.set(0, 0, 0);
        b.mesh.scale.set(width, height, width);
      } else {
        const fx = Math.sin(yaw), fz = Math.cos(yaw);
        b.mesh.position.set(x + fx * length * 0.5, y + 1.1, z + fz * length * 0.5);
        b.mesh.rotation.set(0, yaw, 0);
        b.mesh.scale.set(width, 0.7, length);
      }
      b.mesh.visible = true;
      return;
    }
  }

  // ---------- projectiles ----------
  projectile(fromX: number, fromY: number, fromZ: number, toX: number, toY: number, toZ: number, color: number, dur = 0.24, scale = 0.32, arc = 0.5): void {
    const cap = this.budget.maxProjectiles;
    for (let i = 0; i < cap; i++) {
      const p = this.projs[i];
      if (p.t < p.dur) continue;
      p.from.set(fromX, fromY, fromZ); p.to.set(toX, toY, toZ);
      p.mat.color.setHex(color); p.mat.opacity = 1; p.t = 0; p.dur = dur; p.scale = scale; p.arc = arc;
      p.mesh.position.copy(p.from); p.mesh.visible = true;
      return;
    }
  }

  // ---------- damage numbers ----------
  damageNumber(x: number, y: number, z: number, text: string, color: string, big = false): void {
    let slot: DmgFx | null = null;
    for (let i = 0; i < this.dmgs.length; i++) { if (!this.dmgs[i].active) { slot = this.dmgs[i]; break; } }
    if (!slot) slot = this.dmgs[0];
    const g = slot.ctx;
    g.clearRect(0, 0, 256, 96);
    g.font = `${big ? '800 68px' : '700 54px'} "Cinzel", Georgia, serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 9; g.strokeStyle = 'rgba(8,10,18,0.88)'; g.strokeText(text, 128, 50);
    g.fillStyle = color; g.fillText(text, 128, 50);
    slot.tex.needsUpdate = true;
    slot.sprite.position.set(x + (Math.random() - 0.5) * 0.7, y, z + (Math.random() - 0.5) * 0.4);
    const ls = labelScale();
    slot.sprite.scale.set((big ? 3.3 : 2.7) * ls, (big ? 1.24 : 1.0) * ls, 1);
    slot.mat.opacity = 1; slot.sprite.visible = true;
    slot.t = 0; slot.dur = big ? 1.15 : 0.95; slot.vy = big ? 3.2 : 2.5; slot.x = slot.sprite.position.x; slot.y = y; slot.z = slot.sprite.position.z; slot.active = true; slot.big = big;
  }

  // ---------- death: dissolve into embers and ash, plus a small loot sparkle shower ----------
  enemyDissolve(x: number, y: number, z: number, sizeScale = 1, boss = false, elite = false): void {
    const s = Math.max(0.8, sizeScale);
    const emberN = boss ? 52 : elite ? 30 : 18;
    this.embers(x, y + 0.5 * s, z, boss ? 0xffc46a : 0xff9a52, emberN, 0.85 * s, boss ? 2.6 : 1.9, boss ? 1.9 : 1.4);
    this.sparks(x, y + 1.0 * s, z, 0xffd9a0, boss ? 22 : elite ? 14 : 8, 5.5, 0.3, 0.55);
    this.puffs(x, y + 0.8 * s, z, 0x2c2824, boss ? 18 : elite ? 12 : 7, 0.75 * s, 1.3, 1.5, 0.7 * s, 0.5);
    this.puffs(x, y + 0.35 * s, z, 0x8d8478, boss ? 10 : 5, 0.9 * s, 0.5, 1.1, 0.6 * s, 0.8);
    this.dust(x, y + 0.08, z, 0x9a8f80, boss ? 12 : 6, 1.0 * s);
    this.lootSparkle(x, y + 0.4 * s, z, boss ? 26 : elite ? 16 : 8, 0.7 * s);
    this.shockwave(x, y, z, boss ? 0xffd27a : 0xffc890, boss ? 7.5 : 2.2 * s, boss ? 0.8 : 0.45, 0, boss ? 0.7 : 0.35, 0xffffff, boss);
  }

  // ---------- ambient cheap embers / dust that always drift near the hero ----------
  ambient(x: number, y: number, z: number, color: number, dt: number): void {
    this.ambT -= dt;
    if (this.ambT > 0) return;
    this.ambT = this.budget.cheap ? 1.25 : 0.5;
    const a = Math.random() * Math.PI * 2, rr = 0.8 + Math.random() * 1.8;
    _c.setHex(color);
    this.emit(x + Math.cos(a) * rr, y + 0.15 + Math.random() * 0.4, z + Math.sin(a) * rr,
      (Math.random() - 0.5) * 0.25, 0.32 + Math.random() * 0.4, (Math.random() - 0.5) * 0.25,
      _c.r, _c.g, _c.b, 0.09 + Math.random() * 0.06, 0.03, 1.4 + Math.random() * 0.8, -0.12, 0.4, 0, 0, 1.5);
  }

  // ---------- skill choreography: each kind + vfx string makes a different show ----------
  playSkill(kind: string, vfx: string, x: number, y: number, z: number, yaw: number, range: number, radius: number, color: number, color2 = 0xffffff): void {
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const cy = y + 1.0;
    const el: SkillElement = elementForSkill(vfx, color);
    const charge = kind === 'aoe' || kind === 'ring' || kind === 'buff' || kind === 'heal' || kind === 'shield' || kind === 'summon';
    if (charge) {
      // Glowing rune circle under the caster while the skill charges up.
      const runeR = kind === 'summon' ? 2.4 : Math.max(1.6, Math.min(3.2, (radius > 0 ? radius * 0.42 : 1.9)));
      this.groundEffect('rune', x, y, z, color, runeR, kind === 'aoe' ? 1.5 : 1.9, color2);
    }
    const elemR = Math.max(1.7, Math.min(5.5, radius > 0.6 ? radius * 0.7 : 2.0));
    if (kind === 'melee') {
      this.slash(x + fx * 1.3, y, z + fz * 1.3, yaw, color, range, 3.4, 0.3);
      this.slash(x + fx * 1.6, y, z + fz * 1.6, yaw + 0.25, color2, range, 2.5, 0.26, -0.25, -1.8);
      this.burst(x + fx * 2.2, cy, z + fz * 2.2, color, 18, 5, 0.34, 2, 0.45);
      this.sparks(x + fx * 2.0, cy, z + fz * 2.0, color, 10, 6.5, 0.3, 0.4);
      this.addShake(0.18);
      if (el === 'fire' || el === 'frost') this.groundEffect(el, x + fx * Math.min(range, 2.2), y, z + fz * Math.min(range, 2.2), color, elemR, 1.2, color2);
    } else if (kind === 'cone') {
      this.slash(x + fx * 1.4, y, z + fz * 1.4, yaw, color, range, radius * 0.75, 0.36, 0.2, 2.4);
      this.shockwave(x + fx * 1.5, y, z + fz * 1.5, color2, radius * 0.85, 0.42, 0, 0.4, color);
      this.burst(x + fx * 2.4, cy, z + fz * 2.4, color, 28, 7, 0.4, 2, 0.5);
      this.sparks(x + fx * 2.2, cy, z + fz * 2.2, color2, 12, 7, 0.3, 0.45);
      this.addShake(0.27);
      if (el === 'fire' || el === 'frost') this.groundEffect(el, x + fx * Math.min(range, 2.4), y, z + fz * Math.min(range, 2.4), color, elemR, 1.4, color2);
    } else if (kind === 'ring') {
      this.shockwave(x, y, z, color, radius, 0.55, 0, 0.65, color2, true);
      this.shockwave(x, y, z, color2, radius * 0.62, 0.45, 0.07, 0.3, 0xffffff, false);
      this.slash(x, y, z, yaw, color, radius, radius * 0.95, 0.42, 0, 7.5);
      this.burst(x, cy, z, color, 36, radius * 1.6, 0.45, 2.5, 0.55, 3);
      this.sparks(x, cy, z, color2, 16, radius * 2.4, 0.3, 0.5);
      if (el === 'fire' || el === 'frost') this.groundEffect(el, x, y, z, color, elemR, 2.0, color2);
      this.addShake(0.32);
    } else if (kind === 'line') {
      const len = Math.max(5, range);
      this.beam(x + fx * 0.6, y, z + fz * 0.6, yaw, color, len, Math.max(0.8, radius * 0.8), 0.42, false, 0);
      this.beam(x + fx * 0.6, y, z + fz * 0.6, yaw, color2, len, Math.max(0.28, radius * 0.3), 0.34, false, 0);
      for (let i = 1; i <= 4; i++) this.burst(x + fx * (len * i / 4), cy, z + fz * (len * i / 4), color, 8, 4, 0.36, 1.5, 0.45);
      this.sparks(x + fx * len, cy, z + fz * len, color, 16, 7, 0.32, 0.5);
      this.dust(x + fx * len * 0.6, y, z + fz * len * 0.6, 0xa89c8c, 8, 1.2);
      if (el === 'fire' || el === 'frost') this.groundEffect(el, x + fx * Math.min(len * 0.6, 4.5), y, z + fz * Math.min(len * 0.6, 4.5), color, elemR, 1.8, color2);
      this.addShake(0.32);
    } else if (kind === 'aoe') {
      const tx = range > 8 ? x + fx * Math.min(range * 0.45, 7) : x;
      const tz = range > 8 ? z + fz * Math.min(range * 0.45, 7) : z;
      this.shockwave(tx, y, tz, color, radius, 0.68, 0, 0.7, color2, true);
      this.shockwave(tx, y, tz, color2, radius * 0.55, 0.52, 0.1, 0.35, 0xffffff, false);
      this.beam(tx, y, tz, yaw, color, 0, radius * 0.5, 0.65, true, 13);
      this.beam(tx, y, tz, yaw, color2, 0, radius * 0.2, 0.55, true, 16);
      this.burst(tx, cy + 2, tz, color, 50, radius * 2.2, 0.5, 5, 0.85, 5);
      this.burst(tx, y + 0.3, tz, color2, 24, radius * 1.4, 0.38, 2, 0.7, 2);
      this.embers(tx, y + 0.3, tz, color, 20, radius * 0.55, 2.2, 1.3);
      this.dust(tx, y, tz, 0xb4a894, 14, radius * 0.55);
      this.groundEffect(el === 'frost' ? 'frost' : el === 'fire' ? 'fire' : 'rune', tx, y, tz, color, Math.max(2.0, radius * 0.55), 2.2, color2);
      if (vfx === 'meteor' || vfx === 'starGrove' || vfx === 'starfall') {
        this.projectile(tx + 3, y + 14, tz + 2, tx, y + 0.5, tz, color, 0.5, 0.55, 0);
      }
      this.addShake(radius >= 7 ? 0.72 : 0.5);
      if (this.onFlash) this.onFlash(color, this.budget.cheap ? 0 : 0.1);
    } else if (kind === 'burst') {
      const tx = x + fx * Math.min(range, 8), tz = z + fz * Math.min(range, 8);
      this.projectile(x + fx * 1.2, cy, z + fz * 1.2, tx, cy, tz, color, 0.22, 0.42, 0.3);
      this.burst(tx, cy, tz, color, 16, 4, 0.34, 1.5, 0.4);
      this.shockwave(tx, y, tz, color2, 1.7, 0.32, 0, 0.35, color, false);
      this.sparks(tx, cy, tz, color, 8, 5, 0.28, 0.4);
      if (el === 'fire' || el === 'frost') this.groundEffect(el, tx, y, tz, color, Math.max(1.5, elemR * 0.7), 1.2, color2);
    } else if (kind === 'heal' || kind === 'shield' || kind === 'buff' || kind === 'summon') {
      const isHeal = kind === 'heal', isSummon = kind === 'summon';
      this.shockwave(x, y, z, color, isSummon ? 3.4 : 2.6, 0.72, 0, 0.4, color2, false);
      this.beam(x, y, z, yaw, color, 0, isSummon ? 0.9 : 0.55, 0.8, true, isSummon ? 7 : 5);
      this.burst(x, y + 0.4, z, color, isHeal ? 26 : 18, 2.2, 0.4, isHeal ? 4.5 : 3, 1.1, isHeal ? -1.5 : 1.5);
      this.burst(x, y + 0.2, z, color2, 14, 1.6, 0.3, 2, 0.9, -0.5);
      this.embers(x, y + 0.2, z, color, isHeal ? 8 : 5, 1.4, 1.4, 1.2);
      this.addShake(0.1);
      if (isSummon) this.shockwave(x, y, z, color2, 4.4, 0.9, 0.12, 0.3, 0xffffff, false);
    } else {
      this.shockwave(x, y, z, color, Math.max(2, radius), 0.5, 0, 0.35, color2, false);
      this.burst(x, cy, z, color, 24, 5, 0.4, 2.5, 0.5);
      this.sparks(x, cy, z, color, 8, 5, 0.28, 0.4);
    }
  }

  // ============================================================ UPDATE (no allocations: typed arrays and pooled slots only)
  update(dt: number): void {
    this.clock += dt;
    this.shake *= Math.pow(0.001, dt);
    if (this.shake < 0.003) this.shake = 0;

    // ---- particles: integrate and write the instance attributes in place ----
    if (this.anyAlive) {
      const cap = this.cap;
      let alive = 0;
      for (let i = 0; i < cap; i++) {
        if (this.pLife[i] <= 0) { if (this.pPr[i * 4 + 1] !== 0) { this.pPr[i * 4 + 1] = 0; this.pPr[i * 4] = 0; } continue; }
        this.pLife[i] -= dt;
        if (this.pLife[i] <= 0) { this.pPr[i * 4 + 1] = 0; this.pPr[i * 4] = 0; continue; }
        alive++;
        const i3 = i * 3, i4 = i * 4;
        const dr = 1 - this.pDrag[i] * dt;
        this.pVel[i3] *= dr; this.pVel[i3 + 1] = this.pVel[i3 + 1] * dr - this.pGrav[i] * dt; this.pVel[i3 + 2] *= dr;
        this.pPos[i3] += this.pVel[i3] * dt; this.pPos[i3 + 1] += this.pVel[i3 + 1] * dt; this.pPos[i3 + 2] += this.pVel[i3 + 2] * dt;
        const k = this.pLife[i] / this.pMax[i];
        const grow = 1 - k;
        this.pPr[i4] = this.pSize0[i] + (this.pSize1[i] - this.pSize0[i]) * grow;
        let a = Math.pow(k, this.pFade[i]);
        if (this.pPr[i4 + 3] > 0.5) { const s = 1 - k; a *= Math.min(1, s * 6); a *= 0.5; }
        this.pPr[i4 + 1] = a;
      }
      this.activeParticles = alive;
      const g = this.pts.geometry as THREE.InstancedBufferGeometry;
      (g.getAttribute('aPos') as THREE.InstancedBufferAttribute).needsUpdate = true;
      (g.getAttribute('aParams') as THREE.InstancedBufferAttribute).needsUpdate = true;
      if (this.emitDirty) {
        (g.getAttribute('aColor') as THREE.InstancedBufferAttribute).needsUpdate = true;
        (g.getAttribute('aVel') as THREE.InstancedBufferAttribute).needsUpdate = true;
        this.emitDirty = false;
      }
      if (alive === 0) { this.anyAlive = false; this.activeParticles = 0; }
    }

    // ---- shockwave rings ----
    const ringCap = this.budget.maxRings;
    for (let i = 0; i < this.rings.length; i++) {
      const r = this.rings[i];
      if (r.dur <= 0 || r.t >= r.dur) { if (r.mesh.visible) { r.mesh.visible = false; } r.dur = 0; continue; }
      if (i >= ringCap) { r.mesh.visible = false; r.t = r.dur; continue; }
      r.t += dt;
      if (r.t < 0) { r.mesh.visible = false; continue; }
      const k = Math.min(1, r.t / r.dur);
      const e = 1 - (1 - k) * (1 - k);
      r.mesh.visible = true;
      r.mesh.scale.setScalar(r.radius * (0.14 + e * 0.86));
      r.mat.uniforms.uAlpha.value = (1 - k) * (1 - k) * 0.95;
    }

    // ---- ground effects ----
    const groundCap = this.budget.maxGround;
    const cheap = this.budget.cheap;
    for (let i = 0; i < this.grounds.length; i++) {
      const g = this.grounds[i];
      if (g.dur <= 0 || g.t >= g.dur) { if (g.mesh.visible) g.mesh.visible = false; g.dur = 0; continue; }
      if (i >= groundCap) { g.mesh.visible = false; g.t = g.dur; continue; }
      g.t += dt;
      const k = g.t / g.dur;
      const fadeIn = Math.min(1, g.t / 0.16);
      const fadeOut = Math.min(1, (g.dur - g.t) / 0.45);
      g.mat.uniforms.uAlpha.value = Math.min(fadeIn, fadeOut) * (g.mode === 0 ? 0.95 : 0.8);
      g.mat.uniforms.uTime.value = g.t;
      g.mesh.rotation.y += dt * 0.25;
      g.mesh.position.y += (dt * 0.0);
      // Particle emission for fire (flames + smoke), frost (mist + ice glints) and rune motes.
      g.spawnT -= dt;
      if (g.spawnT <= 0 && fadeOut > 0.2) {
        g.spawnT = g.mode === 0 ? (cheap ? 0.42 : 0.2) : (cheap ? 0.24 : 0.09);
        const a = Math.random() * Math.PI * 2, rr = g.radius * (0.25 + Math.random() * 0.7);
        const px = g.mesh.position.x + Math.cos(a) * rr, pz = g.mesh.position.z + Math.sin(a) * rr, py = g.mesh.position.y;
        _c.setHex(g.color);
        if (g.mode === 0) {
          this.emit(px, py + 0.15, pz, (Math.random() - 0.5) * 0.3, 0.8 + Math.random() * 0.8, (Math.random() - 0.5) * 0.3, _c.r, _c.g, _c.b, 0.11, 0.03, 0.9 + Math.random() * 0.5, -0.6, 0.5, 0, 0, 1.5);
        } else if (g.mode === 1) {
          // fire: hot flame dots + darker smoke puffs
          this.emit(px, py + 0.1, pz, (Math.random() - 0.5) * 0.5, 1.6 + Math.random() * 1.6, (Math.random() - 0.5) * 0.5, _c.r, _c.g * 0.8 + 0.15, 0.25, 0.2 + Math.random() * 0.14, 0.04, 0.5 + Math.random() * 0.35, -1.8, 0.9, 0, 0, 1.3);
          if (!cheap && Math.random() < 0.55) this.emit(px, py + 0.4, pz, (Math.random() - 0.5) * 0.3, 0.9 + Math.random() * 0.6, (Math.random() - 0.5) * 0.3, 0.09, 0.085, 0.08, 0.26, 0.6, 0.9 + Math.random() * 0.4, -0.3, 0.8, 2, 1, 1.0);
        } else {
          // frost: pale mist puffs + ice glints
          if (Math.random() < (cheap ? 0.7 : 0.85)) this.puffs(px, py + 0.08, pz, 0xcfe6ff, 1, 0.25, 0.28, 1.0, 0.44, 0.5);
          if (Math.random() < 0.5) { _c.setHex(0xbfe8ff); this.emit(px, py + 0.12, pz, (Math.random() - 0.5) * 0.4, 0.5 + Math.random() * 0.6, (Math.random() - 0.5) * 0.4, _c.r, _c.g, _c.b, 0.1, 0.02, 0.7 + Math.random() * 0.4, 0.4, 0.4, 0, 0, 1.4); }
        }
      }
    }

    // ---- blade trails: rebuild the ribbon from the live weapon samples ----
    const tLife = this.budget.trailLife;
    for (let s = 0; s < this.trails.length; s++) {
      const tr = this.trails[s];
      if (!tr.active || tr.n < 2 || s >= this.budget.maxTrails || tLife <= 0) {
        if (tr.mesh.visible) tr.mesh.visible = false;
        if (!tr.active && tr.n > 0 && (this.clock - tr.lastActive) > 1.2) tr.n = 0;
        continue;
      }
      // Count live samples (newest first).
      let live = 0;
      for (let k = 0; k < tr.n; k++) {
        const idx = (tr.head - 1 - k + TRAIL_CAP * 2) % TRAIL_CAP;
        if (this.clock - tr.st[idx] <= tLife) live++; else break;
      }
      if (live < 2) { if (tr.mesh.visible) tr.mesh.visible = false; continue; }
      _c.setHex(tr.color);
      let vi = 0;
      for (let k = 0; k < live; k++) {
        const idx = (tr.head - 1 - k + TRAIL_CAP * 2) % TRAIL_CAP;
        const age = (this.clock - tr.st[idx]) / tLife;
        const af = Math.max(0, 1 - age);
        const a = af * af;
        // Taper: older samples pull the tip in towards the base so the ribbon narrows into a tail.
        const w = 0.18 + 0.64 * af;
        const bx = tr.bx[idx], by = tr.by[idx], bz = tr.bz[idx];
        const tx = bx + (tr.tx[idx] - bx) * w, ty = by + (tr.ty[idx] - by) * w, tz = bz + (tr.tz[idx] - bz) * w;
        const p = vi * 3;
        tr.pos[p] = bx; tr.pos[p + 1] = by; tr.pos[p + 2] = bz;
        tr.pos[p + 3] = tx; tr.pos[p + 4] = ty; tr.pos[p + 5] = tz;
        tr.col[p] = _c.r * 0.55; tr.col[p + 1] = _c.g * 0.55; tr.col[p + 2] = _c.b * 0.55;
        tr.col[p + 3] = _c.r + (1 - _c.r) * 0.3; tr.col[p + 4] = _c.g + (1 - _c.g) * 0.3; tr.col[p + 5] = _c.b + (1 - _c.b) * 0.3;
        tr.alpha[vi] = a * 0.09;
        tr.alpha[vi + 1] = a * 0.55;
        vi += 2;
      }
      tr.mesh.visible = true;
      tr.geo.setDrawRange(0, (live - 1) * 6);
      (tr.geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (tr.geo.getAttribute('aColor') as THREE.BufferAttribute).needsUpdate = true;
      (tr.geo.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
    }

    // ---- slash arcs ----
    const slashCap = this.budget.maxSlashes;
    for (let i = 0; i < this.slashes.length; i++) {
      const s = this.slashes[i];
      if (s.dur <= 0 || s.t >= s.dur || i >= slashCap) { if (s.group.visible) { s.group.visible = false; } if (i >= slashCap) s.dur = 0; continue; }
      s.t += dt; const k = Math.min(1, s.t / s.dur);
      const e = 1 - (1 - k) * (1 - k);
      s.group.visible = true;
      const rx = -Math.PI / 2 + s.tilt;
      s.mesh.rotation.set(rx, 0, -1.1 + e * 2.2);
      s.mesh.scale.setScalar(s.sx * (0.55 + e * 0.65));
      s.mesh.position.set(s.dist * 0.28, 1.05 + Math.sin(e * Math.PI) * 0.25, s.dist * 0.28);
      s.mat.opacity = (1 - k * k) * 0.28;
    }
    // ---- beams / pillars ----
    const beamCap = this.budget.maxBeams;
    for (let i = 0; i < this.beams.length; i++) {
      const b = this.beams[i];
      if (b.dur <= 0 || b.t >= b.dur || i >= beamCap) { if (b.mesh.visible) b.mesh.visible = false; if (i >= beamCap) b.dur = 0; continue; }
      b.t += dt; const k = Math.min(1, b.t / b.dur);
      const e = k < 0.2 ? k / 0.2 : 1;
      b.mesh.visible = true;
      if (b.vertical) { b.mesh.scale.set(b.width * (0.5 + k * 0.7), b.length * (0.4 + e * 0.6), b.width * (0.5 + k * 0.7)); }
      else { b.mesh.scale.set(b.width * (1 - k * 0.6), 0.7 * (1 - k * 0.5), b.length * (0.35 + e * 0.65)); }
      b.mat.opacity = Math.pow(1 - k, 1.4) * 0.95;
    }
    // ---- projectiles ----
    const projCap = this.budget.maxProjectiles;
    for (let i = 0; i < this.projs.length; i++) {
      const p = this.projs[i];
      if (p.t >= p.dur || i >= projCap) { if (p.mesh.visible) p.mesh.visible = false; if (i >= projCap) p.t = p.dur; continue; }
      p.t += dt; const k = Math.min(1, p.t / p.dur); const e = 1 - (1 - k) * (1 - k);
      p.mesh.visible = true;
      p.mesh.position.lerpVectors(p.from, p.to, e); p.mesh.position.y += Math.sin(k * Math.PI) * p.arc;
      const s = p.scale * (1 + Math.sin(k * Math.PI) * 0.5);
      p.mesh.scale.set(s, s, s);
      p.mat.opacity = k > 0.85 ? (1 - k) / 0.15 : 1;
    }
    // ---- hit flashes ----
    const flashCap = this.budget.maxFlashes;
    for (let i = 0; i < this.flashes.length; i++) {
      const f = this.flashes[i];
      if (f.t >= f.dur || i >= flashCap) { if (f.sprite.visible) f.sprite.visible = false; if (i >= flashCap) f.t = f.dur; continue; }
      f.t += dt;
      const k = Math.min(1, f.t / f.dur);
      f.sprite.visible = true;
      f.sprite.scale.setScalar(f.size * (0.7 + k * 0.9));
      f.mat.opacity = (1 - k) * (1 - k);
    }
    // ---- damage popups ----
    for (let i = 0; i < this.dmgs.length; i++) {
      const d = this.dmgs[i]; if (!d.active) continue;
      d.t += dt; const k = d.t / d.dur;
      if (k >= 1) { d.active = false; d.sprite.visible = false; continue; }
      d.sprite.position.y = d.y + d.vy * k * (1 - k * 0.35);
      d.mat.opacity = k > 0.65 ? (1 - k) / 0.35 : 1;
      const ls = labelScale();
      // Pop-in overshoot on the first 18% of the life (crits pop harder).
      if (k < 0.18) {
        const t = k / 0.18;
        const pop = 0.55 + 0.45 * Math.sin(Math.min(1, t * 1.3) * Math.PI * 0.5) + (d.big ? 0.22 : 0.1) * Math.sin(t * Math.PI);
        d.sprite.scale.set((d.big ? 3.3 : 2.7) * ls * pop, (d.big ? 1.24 : 1.0) * ls * pop, 1);
      } else {
        d.sprite.scale.set((d.big ? 3.3 : 2.7) * ls, (d.big ? 1.24 : 1.0) * ls, 1);
      }
    }
  }

  reset(): void {
    for (let i = 0; i < VFX_MAX_POOL; i++) { this.pLife[i] = 0; this.pPr[i * 4 + 1] = 0; this.pPr[i * 4] = 0; }
    for (const d of this.dmgs) { d.active = false; d.sprite.visible = false; }
    for (const r of this.rings) { r.dur = 0; r.mesh.visible = false; }
    for (const s of this.slashes) { s.dur = 0; s.group.visible = false; }
    for (const b of this.beams) { b.dur = 0; b.mesh.visible = false; }
    for (const p of this.projs) { p.t = p.dur; p.mesh.visible = false; }
    for (const f of this.flashes) { f.t = f.dur; f.sprite.visible = false; }
    for (const g of this.grounds) { g.dur = 0; g.mesh.visible = false; }
    for (const t of this.trails) { t.active = false; t.n = 0; t.mesh.visible = false; t.geo.setDrawRange(0, 0); }
    this.shake = 0;
    this.activeParticles = 0;
    this.anyAlive = false;
    this.emitDirty = true;
  }

  /** Number of active slots per system (capped by the tier budget). Used by tests and the harness. */
  counts(): { particles: number; maxParticles: number; rings: number; maxRings: number; trails: number; maxTrails: number; ground: number; maxGround: number; flashes: number; maxFlashes: number; popups: number; maxPopups: number } {
    let rings = 0, trails = 0, ground = 0, flashes = 0, popups = 0;
    for (let i = 0; i < this.budget.maxRings; i++) if (this.rings[i].dur > 0 && this.rings[i].t < this.rings[i].dur) rings++;
    for (let i = 0; i < this.budget.maxTrails; i++) if (this.trails[i].mesh.visible) trails++;
    for (let i = 0; i < this.budget.maxGround; i++) if (this.grounds[i].dur > 0 && this.grounds[i].t < this.grounds[i].dur) ground++;
    for (let i = 0; i < this.budget.maxFlashes; i++) if (this.flashes[i].t < this.flashes[i].dur && this.flashes[i].sprite.visible) flashes++;
    for (const d of this.dmgs) if (d.active) popups++;
    return {
      particles: this.activeParticles, maxParticles: this.budget.maxParticles, rings, maxRings: this.budget.maxRings,
      trails, maxTrails: this.budget.maxTrails, ground, maxGround: this.budget.maxGround, flashes, maxFlashes: this.budget.maxFlashes,
      popups, maxPopups: this.budget.maxPopups
    };
  }
}
