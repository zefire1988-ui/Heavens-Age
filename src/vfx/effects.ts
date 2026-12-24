// Pooled visual effects: particles, shockwave rings, slash arcs, beams, pillars, projectiles, damage numbers and camera shake.
// Nothing here allocates during the update loop.
import * as THREE from 'three';
import { getTextures } from '../core/textures';
import { labelScale } from '../core/labels';

const MAXP = 900;
const PVERT = `attribute float aSize; attribute float aAlpha; attribute vec3 aColor; varying float vA; varying vec3 vC; uniform float uScale;
void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = clamp(aSize * uScale * (140.0 / max(1.0, -mv.z)), 1.0, 64.0); vA = aAlpha; vC = aColor; }`;
const PFRAG = `varying float vA; varying vec3 vC; void main(){ float d = length(gl_PointCoord - vec2(0.5)); float a = smoothstep(0.5, 0.05, d) * vA; if (a < 0.01) discard; gl_FragColor = vec4(vC, a); }`;

interface RingFx { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; t: number; dur: number; radius: number; }
interface SlashFx { group: THREE.Group; mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; t: number; dur: number; dist: number; spin: number; tilt: number; sx: number; }
interface BeamFx { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; t: number; dur: number; length: number; width: number; vertical: boolean; }
interface ProjFx { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; t: number; dur: number; from: THREE.Vector3; to: THREE.Vector3; arc: number; scale: number; }
interface DmgFx { sprite: THREE.Sprite; mat: THREE.SpriteMaterial; tex: THREE.CanvasTexture; canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; t: number; dur: number; vy: number; x: number; y: number; z: number; active: boolean; }

const _c = new THREE.Color();
const _v = new THREE.Vector3();
const _f = new THREE.Vector3();

export class Effects {
  parent: THREE.Object3D;
  shake = 0;
  onFlash: ((color: number, strength: number) => void) | null = null;

  private pts: THREE.Points;
  private pMat: THREE.ShaderMaterial;
  private pPos = new Float32Array(MAXP * 3);
  private pCol = new Float32Array(MAXP * 3);
  private pSize = new Float32Array(MAXP);
  private pAlpha = new Float32Array(MAXP);
  private vel = new Float32Array(MAXP * 3);
  private life = new Float32Array(MAXP);
  private maxLife = new Float32Array(MAXP);
  private grav = new Float32Array(MAXP);
  private baseSize = new Float32Array(MAXP);
  private cursor = 0;
  private anyAlive = false;

  private rings: RingFx[] = [];
  private slashes: SlashFx[] = [];
  private beams: BeamFx[] = [];
  private projs: ProjFx[] = [];
  private dmgs: DmgFx[] = [];

  constructor(parent: THREE.Object3D) {
    this.parent = parent;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.pCol, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.pSize, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.pAlpha, 1));
    this.pMat = new THREE.ShaderMaterial({ vertexShader: PVERT, fragmentShader: PFRAG, uniforms: { uScale: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.pts = new THREE.Points(geo, this.pMat);
    this.pts.frustumCulled = false;
    this.pts.renderOrder = 8;
    parent.add(this.pts);

    const ringGeo = new THREE.RingGeometry(0.8, 1, 48);
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 26; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 6;
      parent.add(mesh);
      this.rings.push({ mesh, mat, t: 0, dur: 0, radius: 1 });
    }
    // Slash arc geometry (an arc lying flat, swinging around the forward axis).
    const slashGeo = new THREE.RingGeometry(0.32, 1, 24, 1, -0.95, 1.9);
    for (let i = 0; i < 18; i++) {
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
    const beamGeo = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < 18; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
      const mesh = new THREE.Mesh(beamGeo, mat);
      mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 7;
      parent.add(mesh);
      this.beams.push({ mesh, mat, t: 0, dur: 0.4, length: 5, width: 1, vertical: false });
    }
    const projGeo = new THREE.SphereGeometry(1, 8, 6);
    for (let i = 0; i < 20; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
      const mesh = new THREE.Mesh(projGeo, mat);
      mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 7;
      parent.add(mesh);
      this.projs.push({ mesh, mat, t: 0, dur: 0.25, from: new THREE.Vector3(), to: new THREE.Vector3(), arc: 0, scale: 0.5 });
    }
    const glow = getTextures().glow;
    for (let i = 0; i < 40; i++) {
      const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 96;
      const ctx = canvas.getContext('2d')!;
      const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false, opacity: 0 });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false; sprite.renderOrder = 30;
      parent.add(sprite);
      this.dmgs.push({ sprite, mat, tex, canvas, ctx, t: 0, dur: 0.95, vy: 2.4, x: 0, y: 0, z: 0, active: false });
    }
    void glow;
  }

  // ---------- Particles ----------
  burst(x: number, y: number, z: number, color: number, count: number, speed: number, size = 0.5, up = 3, life = 0.65, gravity = 6): void {
    _c.setHex(color);
    for (let i = 0; i < count; i++) {
      const idx = this.cursor; this.cursor = (this.cursor + 1) % MAXP;
      const a = Math.random() * Math.PI * 2, b = (Math.random() - 0.5) * Math.PI;
      const sp = speed * (0.35 + Math.random() * 0.65);
      this.pPos[idx * 3] = x + (Math.random() - 0.5) * 0.4; this.pPos[idx * 3 + 1] = y + Math.random() * 0.6; this.pPos[idx * 3 + 2] = z + (Math.random() - 0.5) * 0.4;
      this.vel[idx * 3] = Math.cos(a) * Math.cos(b) * sp; this.vel[idx * 3 + 1] = Math.sin(b) * sp * 0.6 + up * (0.4 + Math.random() * 0.6); this.vel[idx * 3 + 2] = Math.sin(a) * Math.cos(b) * sp;
      this.pCol[idx * 3] = _c.r; this.pCol[idx * 3 + 1] = _c.g; this.pCol[idx * 3 + 2] = _c.b;
      this.baseSize[idx] = size * (0.6 + Math.random() * 0.8);
      this.life[idx] = life * (0.6 + Math.random() * 0.5); this.maxLife[idx] = this.life[idx];
      this.grav[idx] = gravity;
    }
    this.anyAlive = true;
  }

  // ---------- Rings ----------
  ring(x: number, y: number, z: number, color: number, radius: number, dur = 0.5, delay = 0): void {
    for (let i = 0; i < this.rings.length; i++) {
      const r = this.rings[i];
      if (r.dur > 0 && r.t < r.dur) continue;
      r.mesh.position.set(x, y + 0.22, z); r.mesh.scale.setScalar(0.2); r.mesh.visible = true;
      r.mat.color.setHex(color); r.mat.opacity = 0.95; r.t = -delay; r.dur = dur; r.radius = radius;
      return;
    }
  }

  // ---------- Slash arcs ----------
  slash(x: number, y: number, z: number, yaw: number, color: number, dist: number, size = 3.2, dur = 0.32, tilt = 0.25, spin = 1.6): void {
    for (let i = 0; i < this.slashes.length; i++) {
      const s = this.slashes[i];
      if (s.dur > 0 && s.t < s.dur) continue;
      s.group.position.set(x, y, z); s.group.rotation.set(0, yaw, 0);
      s.mesh.scale.setScalar(size * 0.4); s.mesh.rotation.z = -1.05; s.mesh.rotation.y = 0; s.mesh.rotation.x = -Math.PI / 2;
      s.mat.color.setHex(color); s.mat.opacity = 1; s.t = 0; s.dur = dur; s.dist = dist; s.spin = spin; s.tilt = tilt; s.sx = size;
      s.group.visible = true;
      return;
    }
  }

  // ---------- Beams / pillars ----------
  beam(x: number, y: number, z: number, yaw: number, color: number, length: number, width = 0.6, dur = 0.4, vertical = false, height = 10): void {
    for (let i = 0; i < this.beams.length; i++) {
      const b = this.beams[i];
      if (b.dur > 0 && b.t < b.dur) continue;
      b.mat.color.setHex(color); b.mat.opacity = 0.95; b.t = 0; b.dur = dur; b.length = length; b.width = width; b.vertical = vertical;
      if (vertical) {
        b.mesh.position.set(x, y + height * 0.5, z); b.mesh.rotation.set(0, 0, 0);
        b.mesh.scale.set(width, height, width);
      } else {
        _f.set(Math.sin(yaw), 0, Math.cos(yaw));
        b.mesh.position.set(x + _f.x * length * 0.5, y + 1.1, z + _f.z * length * 0.5);
        b.mesh.rotation.set(0, yaw, 0);
        b.mesh.scale.set(width, 0.7, length);
      }
      b.mesh.visible = true;
      return;
    }
  }

  // ---------- Projectiles ----------
  projectile(fromX: number, fromY: number, fromZ: number, toX: number, toY: number, toZ: number, color: number, dur = 0.24, scale = 0.32, arc = 0.5): void {
    for (let i = 0; i < this.projs.length; i++) {
      const p = this.projs[i];
      if (p.t < p.dur) continue;
      p.from.set(fromX, fromY, fromZ); p.to.set(toX, toY, toZ);
      p.mat.color.setHex(color); p.mat.opacity = 1; p.t = 0; p.dur = dur; p.scale = scale; p.arc = arc;
      p.mesh.position.copy(p.from); p.mesh.visible = true;
      return;
    }
  }

  // ---------- Damage numbers ----------
  damageNumber(x: number, y: number, z: number, text: string, color: string, big = false): void {
    let slot: DmgFx | null = null;
    for (let i = 0; i < this.dmgs.length; i++) { if (!this.dmgs[i].active) { slot = this.dmgs[i]; break; } }
    if (!slot) slot = this.dmgs[0];
    const g = slot.ctx;
    g.clearRect(0, 0, 256, 96);
    g.font = `${big ? '800 64px' : '700 46px'} "Cinzel", Georgia, serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 9; g.strokeStyle = 'rgba(8,10,18,0.88)'; g.strokeText(text, 128, 50);
    g.fillStyle = color; g.fillText(text, 128, 50);
    slot.tex.needsUpdate = true;
    slot.sprite.position.set(x + (Math.random() - 0.5) * 0.7, y, z + (Math.random() - 0.5) * 0.4);
    const ls = labelScale();
    slot.sprite.scale.set((big ? 3.0 : 2.2) * ls, (big ? 1.12 : 0.82) * ls, 1);
    slot.mat.opacity = 1; slot.sprite.visible = true;
    slot.t = 0; slot.dur = big ? 1.15 : 0.95; slot.vy = big ? 3.2 : 2.5; slot.x = slot.sprite.position.x; slot.y = y; slot.z = slot.sprite.position.z; slot.active = true;
  }

  addShake(v: number): void { if (v > this.shake) this.shake = Math.min(1.4, v); }

  /** Short white-hot hit flash sprite on a struck target. Pooled through the ring slots' material budget (one shared material per colour). */
  hitFlash(x: number, y: number, z: number, size: number, color = 0xffffff): void {
    this.ring(x, y - 0.2, z, color, Math.max(0.8, size * 0.45), 0.16);
    this.burst(x, y, z, color, 5, 3.4, 0.22, 0.8, 0.2, 2);
  }

  // ---------- Skill choreography: each kind + vfx string makes a different show ----------
  playSkill(kind: string, vfx: string, x: number, y: number, z: number, yaw: number, range: number, radius: number, color: number, color2 = 0xffffff): void {
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const cy = y + 1.0;
    if (kind === 'melee') {
      this.slash(x + fx * 1.3, y, z + fz * 1.3, yaw, color, range, 3.4, 0.3);
      this.slash(x + fx * 1.6, y, z + fz * 1.6, yaw + 0.25, color2, range, 2.5, 0.26, -0.25, -1.8);
      this.burst(x + fx * 2.2, cy, z + fz * 2.2, color, 18, 5, 0.34, 2, 0.45);
      this.addShake(0.18);
    } else if (kind === 'cone') {
      this.slash(x + fx * 1.4, y, z + fz * 1.4, yaw, color, range, radius * 0.75, 0.36, 0.2, 2.4);
      this.ring(x + fx * 1.5, y, z + fz * 1.5, color2, radius * 0.85, 0.38);
      this.burst(x + fx * 2.4, cy, z + fz * 2.4, color, 28, 7, 0.4, 2, 0.5);
      this.addShake(0.25);
    } else if (kind === 'ring') {
      this.ring(x, y, z, color, radius, 0.5);
      this.ring(x, y, z, color2, radius * 0.62, 0.42, 0.07);
      this.slash(x, y, z, yaw, color, radius, radius * 0.95, 0.42, 0, 7.5);
      this.burst(x, cy, z, color, 36, radius * 1.6, 0.45, 2.5, 0.55, 3);
      this.addShake(0.3);
    } else if (kind === 'line') {
      const len = Math.max(5, range);
      this.beam(x + fx * 0.6, y, z + fz * 0.6, yaw, color, len, Math.max(0.8, radius * 0.8), 0.42, false, 0);
      this.beam(x + fx * 0.6, y, z + fz * 0.6, yaw, color2, len, Math.max(0.28, radius * 0.3), 0.34, false, 0);
      for (let i = 1; i <= 4; i++) this.burst(x + fx * (len * i / 4), cy, z + fz * (len * i / 4), color, 8, 4, 0.36, 1.5, 0.45);
      this.addShake(0.3);
    } else if (kind === 'aoe') {
      const tx = range > 8 ? x + fx * Math.min(range * 0.45, 7) : x;
      const tz = range > 8 ? z + fz * Math.min(range * 0.45, 7) : z;
      this.ring(tx, y, tz, color, radius, 0.62);
      this.ring(tx, y, tz, color2, radius * 0.55, 0.5, 0.1);
      this.beam(tx, y, tz, yaw, color, 0, radius * 0.5, 0.65, true, 13);
      this.beam(tx, y, tz, yaw, color2, 0, radius * 0.2, 0.55, true, 16);
      this.burst(tx, cy + 2, tz, color, 50, radius * 2.2, 0.5, 5, 0.85, 5);
      this.burst(tx, y + 0.3, tz, color2, 24, radius * 1.4, 0.38, 2, 0.7, 2);
      if (vfx === 'meteor' || vfx === 'starGrove' || vfx === 'starfall') {
        this.projectile(tx + 3, y + 14, tz + 2, tx, y + 0.5, tz, color, 0.5, 1.2, 0);
      }
      this.addShake(radius >= 7 ? 0.65 : 0.45);
      if (this.onFlash) this.onFlash(color, 0.12);
    } else if (kind === 'burst') {
      const tx = x + fx * Math.min(range, 8), tz = z + fz * Math.min(range, 8);
      this.projectile(x + fx * 1.2, cy, z + fz * 1.2, tx, cy, tz, color, 0.22, 0.42, 0.3);
      this.burst(tx, cy, tz, color, 16, 4, 0.34, 1.5, 0.4);
      this.ring(tx, y, tz, color2, 1.5, 0.3);
    } else if (kind === 'heal' || kind === 'shield' || kind === 'buff' || kind === 'summon') {
      const isHeal = kind === 'heal', isShield = kind === 'shield', isSummon = kind === 'summon';
      this.ring(x, y, z, color, isSummon ? 3.2 : 2.4, 0.7);
      this.beam(x, y, z, yaw, color, 0, isSummon ? 0.9 : 0.55, 0.8, true, isSummon ? 7 : 5);
      this.burst(x, y + 0.4, z, color, isHeal ? 26 : 18, 2.2, 0.4, isHeal ? 4.5 : 3, 1.1, isHeal ? -1.5 : 1.5);
      this.burst(x, y + 0.2, z, color2, 14, 1.6, 0.3, 2, 0.9, -0.5);
      this.addShake(0.1);
      if (isSummon) this.ring(x, y, z, color2, 4.2, 0.9, 0.12);
    } else {
      this.ring(x, y, z, color, Math.max(2, radius), 0.5);
      this.burst(x, cy, z, color, 24, 5, 0.4, 2.5, 0.5);
    }
  }

  update(dt: number): void {
    this.shake *= Math.pow(0.001, dt);
    if (this.shake < 0.003) this.shake = 0;
    // Particles.
    if (this.anyAlive) {
      let alive = 0;
      for (let i = 0; i < MAXP; i++) {
        if (this.life[i] <= 0) { this.pAlpha[i] = 0; continue; }
        this.life[i] -= dt; alive++;
        if (this.life[i] <= 0) { this.pAlpha[i] = 0; continue; }
        this.vel[i * 3 + 1] -= this.grav[i] * dt;
        this.pPos[i * 3] += this.vel[i * 3] * dt; this.pPos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pPos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
        const k = this.life[i] / this.maxLife[i];
        this.pAlpha[i] = k;
        this.pSize[i] = this.baseSize[i] * (0.5 + 0.5 * k);
      }
      const g = this.pts.geometry;
      (g.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (g.getAttribute('aColor') as THREE.BufferAttribute).needsUpdate = true;
      (g.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
      (g.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
      if (alive === 0) this.anyAlive = false;
    }
    // Rings.
    for (let i = 0; i < this.rings.length; i++) {
      const r = this.rings[i]; if (r.dur <= 0 || r.t >= r.dur) { if (r.mesh.visible) { r.mesh.visible = false; r.t = 0; r.dur = 0; } continue; }
      r.t += dt;
      if (r.t < 0) { r.mesh.visible = false; continue; }
      const k = Math.min(1, r.t / r.dur);
      const e = 1 - (1 - k) * (1 - k);
      r.mesh.visible = true; r.mesh.scale.setScalar(0.25 + e * r.radius); r.mat.opacity = (1 - k) * (1 - k) * 0.95;
    }
    // Slash arcs.
    for (let i = 0; i < this.slashes.length; i++) {
      const s = this.slashes[i]; if (s.dur <= 0 || s.t >= s.dur) { if (s.group.visible) { s.group.visible = false; s.dur = 0; } continue; }
      s.t += dt; const k = Math.min(1, s.t / s.dur);
      const e = 1 - (1 - k) * (1 - k);
      s.group.visible = true;
      // The arc lies flat and sweeps across in front of the caster.
      const rx = -Math.PI / 2 + s.tilt;
      s.mesh.rotation.set(rx, 0, -1.1 + e * 2.2);
      s.mesh.scale.setScalar(s.sx * (0.55 + e * 0.65));
      s.mesh.position.set(s.dist * 0.28, 1.05 + Math.sin(e * Math.PI) * 0.25, s.dist * 0.28);
      s.group.rotation.y = s.group.rotation.y;
      s.mat.opacity = (1 - k * k) * 0.95;
    }
    // Beams / pillars.
    for (let i = 0; i < this.beams.length; i++) {
      const b = this.beams[i]; if (b.dur <= 0 || b.t >= b.dur) { if (b.mesh.visible) { b.mesh.visible = false; b.dur = 0; } continue; }
      b.t += dt; const k = Math.min(1, b.t / b.dur);
      const e = k < 0.2 ? k / 0.2 : 1;
      b.mesh.visible = true;
      if (b.vertical) { b.mesh.scale.set(b.width * (0.5 + k * 0.7), b.length * (0.4 + e * 0.6), b.width * (0.5 + k * 0.7)); }
      else { b.mesh.scale.set(b.width * (1 - k * 0.6), 0.7 * (1 - k * 0.5), b.length * (0.35 + e * 0.65)); }
      b.mat.opacity = Math.pow(1 - k, 1.4) * 0.95;
    }
    // Projectiles.
    for (let i = 0; i < this.projs.length; i++) {
      const p = this.projs[i]; if (p.t >= p.dur) { if (p.mesh.visible) p.mesh.visible = false; continue; }
      p.t += dt; const k = Math.min(1, p.t / p.dur); const e = 1 - (1 - k) * (1 - k);
      p.mesh.visible = true;
      p.mesh.position.lerpVectors(p.from, p.to, e); p.mesh.position.y += Math.sin(k * Math.PI) * p.arc;
      const s = p.scale * (1 + Math.sin(k * Math.PI) * 0.5);
      p.mesh.scale.set(s, s, s);
      p.mat.opacity = k > 0.85 ? (1 - k) / 0.15 : 1;
    }
    // Damage numbers.
    for (let i = 0; i < this.dmgs.length; i++) {
      const d = this.dmgs[i]; if (!d.active) continue;
      d.t += dt; const k = d.t / d.dur;
      if (k >= 1) { d.active = false; d.sprite.visible = false; continue; }
      d.sprite.position.y = d.y + d.vy * k * (1 - k * 0.35);
      const s = (1 + Math.sin(Math.min(1, k * 6) * Math.PI) * 0.18);
      d.mat.opacity = k > 0.65 ? (1 - k) / 0.35 : 1;
      if (k < 0.15) { d.sprite.scale.multiplyScalar(1 + 0.02); }
      void s;
    }
  }

  reset(): void {
    for (let i = 0; i < MAXP; i++) { this.life[i] = 0; this.pAlpha[i] = 0; }
    for (const d of this.dmgs) { d.active = false; d.sprite.visible = false; }
    for (const r of this.rings) { r.dur = 0; r.mesh.visible = false; }
    for (const s of this.slashes) { s.dur = 0; s.group.visible = false; }
    for (const b of this.beams) { b.dur = 0; b.mesh.visible = false; }
    for (const p of this.projs) { p.t = p.dur; p.mesh.visible = false; }
    this.shake = 0;
    this.anyAlive = true;
    void _v;
  }
}
