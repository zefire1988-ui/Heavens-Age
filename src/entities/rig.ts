// Hero rig: high-detail procedural northern plate hero ("Sunward Vow" heraldry: diamond and rays, keel gem, ring-guard
// rune greatsword, split cloak). All art is built in code.
// Layers: gorget crest, fur mantle and cloth half-mantle, keeled cuirass with a gem in the keel, fauld lames, front /
// side / rear tassets, layered pauldrons (dome + lames + crest fin), rerebrace, couter, vambrace, gauntlets with fingers,
// cuisses, poleyn, greaves and layered sabatons. Gold trim bands and rivets ride on the shared vertex-coloured plate
// material so a body part is one draw. Hair is a solid cap + alpha volume shell + strand cards. Eyes are a live iris
// shader with a cornea dome and moving upper lids. The sword and shield hang in named sockets; gems pulse.
// Detail presets (high / medium / low) scale segment counts and drop small parts; the low copy is used for distance.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getArmorMats, type ArmorMats } from '../core/materials';
import { getTextures } from '../core/textures';
import type { FashionDef } from '../../shared/fashion';

export type HeroDetail = 'high' | 'medium' | 'low';
export const HERO_DETAILS: readonly HeroDetail[] = ['low', 'medium', 'high'];
/** Views the showcase stage can show: turntable, full body front, full body back, face close-up. */
export const HERO_SHOWCASE_VIEWS = ['turn', 'front', 'back', 'face'] as const;
export type HeroView = (typeof HERO_SHOWCASE_VIEWS)[number];
/** Rim light intensity per hero detail preset (the light itself follows the camera in the game loop). */
export const HERO_RIM_INTENSITY: Record<HeroDetail, number> = { low: 0.65, medium: 0.9, high: 1.2 };
/** Maps a graphics preset name to the hero detail level. */
export function heroDetailForQuality(q: string): HeroDetail { return q === 'low' ? 'low' : q === 'medium' ? 'medium' : 'high'; }
let defaultDetail: HeroDetail = 'high';
export function setHeroDetail(d: HeroDetail): void { defaultDetail = d; }
export function getHeroDetail(): HeroDetail { return defaultDetail; }

interface DetailCfg {
  seg: number; rbox: 1 | 2; rivets: boolean; fingerSegs: 2 | 3; hair: number;
  headW: number; headH: number; capeW: number; capeH: number; shieldSeg: number; shieldTube: number;
}
const DETAIL: Record<HeroDetail, DetailCfg> = {
  high: { seg: 1.0, rbox: 1, rivets: true, fingerSegs: 3, hair: 1.0, headW: 44, headH: 30, capeW: 12, capeH: 18, shieldSeg: 32, shieldTube: 8 },
  medium: { seg: 0.76, rbox: 1, rivets: true, fingerSegs: 3, hair: 0.68, headW: 36, headH: 26, capeW: 10, capeH: 14, shieldSeg: 24, shieldTube: 6 },
  low: { seg: 0.52, rbox: 1, rivets: false, fingerSegs: 2, hair: 0.42, headW: 26, headH: 18, capeW: 8, capeH: 10, shieldSeg: 16, shieldTube: 5 }
};
let D: DetailCfg = DETAIL.high;

// ---------------------------------------------------------------- geometry helpers (detail aware)
const gauss = (x: number, c: number, s: number): number => Math.exp(-((x - c) / s) * ((x - c) / s));
const even = (n: number): number => Math.max(4, Math.round(n / 2) * 2);
const sphereGeo = (() => { const m = new Map<string, THREE.BufferGeometry>(); return (ws = 18, hs = 12) => { const k = `${ws}_${hs}`; let g = m.get(k); if (!g) { g = new THREE.SphereGeometry(1, ws, hs); m.set(k, g); } return g; }; })();
const cylGeo = (() => { const m = new Map<string, THREE.BufferGeometry>(); return (rt: number, rb: number, h: number, seg = 16, open = false) => { const k = `${rt}_${rb}_${h}_${seg}_${open}`; let g = m.get(k); if (!g) { g = new THREE.CylinderGeometry(rt, rb, h, seg, 1, open); m.set(k, g); } return g; }; })();
const torGeo = (() => { const m = new Map<string, THREE.BufferGeometry>(); return (r: number, t: number, seg = 24, tube = 8) => { const k = `${r}_${t}_${seg}_${tube}`; let g = m.get(k); if (!g) { g = new THREE.TorusGeometry(r, t, tube, seg); m.set(k, g); } return g; }; })();
const coneGeo = (() => { const m = new Map<string, THREE.BufferGeometry>(); return (r: number, h: number, seg = 12) => { const k = `${r}_${h}_${seg}`; let g = m.get(k); if (!g) { g = new THREE.ConeGeometry(r, h, seg); m.set(k, g); } return g; }; })();
const capGeo = (() => { const m = new Map<string, THREE.BufferGeometry>(); return (r: number, len: number, radial = 6, caps = 2) => { const k = `${r}_${len}_${radial}_${caps}`; let g = m.get(k); if (!g) { g = new THREE.CapsuleGeometry(r, len, caps, radial); m.set(k, g); } return g; }; })();
const rboxGeo = (() => { const m = new Map<string, THREE.BufferGeometry>(); return (w: number, h: number, d: number, r = 0.02) => { const seg = D.rbox; const k = `${w}_${h}_${d}_${r}_${seg}`; let g = m.get(k); if (!g) { g = new RoundedBoxGeometry(w, h, d, seg, Math.max(0.002, Math.min(r, Math.min(w, h, d) * 0.45))); m.set(k, g); } return g; }; })();
const octGeo = new THREE.OctahedronGeometry(1, 0);
// Detail-scaled wrappers.
const sph = (w: number, h: number): THREE.BufferGeometry => sphereGeo(even(w * D.seg), even(h * D.seg));
const cyl = (rt: number, rb: number, h: number, seg = 16, open = false): THREE.BufferGeometry => cylGeo(rt, rb, h, Math.max(5, Math.round(seg * Math.max(0.55, D.seg))), open);
const tor = (r: number, t: number, seg = 24, tube = 8): THREE.BufferGeometry => torGeo(r, t, Math.max(8, Math.round(seg * Math.max(0.55, D.seg))), Math.max(4, Math.round(tube * Math.max(0.55, D.seg))));
const cone = (r: number, h: number, seg = 12): THREE.BufferGeometry => coneGeo(r, h, Math.max(5, Math.round(seg * Math.max(0.55, D.seg))));
const rbox = (w: number, h: number, d: number, r = 0.02): THREE.BufferGeometry => rboxGeo(w, h, d, r);

interface Pal { gold: THREE.Color; bronze: THREE.Color; dark: THREE.Color }

/** Collects parts per material and merges them into one mesh per material. Plate metals share one vertex-coloured material. */
class Bin {
  protected items: { g: THREE.BufferGeometry; m: THREE.Material; tint?: THREE.Color }[] = [];
  constructor(protected pal: Pal, protected armorMat: THREE.Material | null) {}
  add(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx, tint?: THREE.Color): void {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    const mtx = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
    g.applyMatrix4(mtx);
    this.items.push({ g, m: mat, tint });
  }
  /** Shared plate material with a vertex tint: gold, bronze or dark steel. */
  g(geo: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): void { this.add(geo, this.armorMat!, x, y, z, rx, ry, rz, sx, sy, sz, this.pal.gold); }
  b(geo: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): void { this.add(geo, this.armorMat!, x, y, z, rx, ry, rz, sx, sy, sz, this.pal.bronze); }
  k(geo: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): void { this.add(geo, this.armorMat!, x, y, z, rx, ry, rz, sx, sy, sz, this.pal.dark); }
  build(parent: THREE.Object3D, cast = true): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    const byMat = new Map<THREE.Material, { g: THREE.BufferGeometry; tint?: THREE.Color }[]>();
    for (const it of this.items) { let a = byMat.get(it.m); if (!a) { a = []; byMat.set(it.m, a); } a.push(it); }
    for (const [mat, list] of byMat) {
      if (mat === this.armorMat) {
        for (const it of list) {
          const n = it.g.attributes.position.count; const arr = new Float32Array(n * 3); const c = it.tint ?? this.pal.gold;
          for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
          it.g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
        }
      }
      const merged = list.length === 1 ? list[0].g : mergeGeometries(list.map((i) => i.g), false);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = cast; mesh.receiveShadow = true;
      parent.add(mesh); out.push(mesh);
    }
    this.items.length = 0;
    return out;
  }
}

// ---------------------------------------------------------------- sculpted head
// Unit head built on an ellipsoid, then displaced: brow ridge, eye sockets, cheekbones, nose, lips, chin and jaw.
const headCache = new Map<string, THREE.BufferGeometry>();
function makeHeadGeo(ws: number, hs: number): THREE.BufferGeometry {
  const key = `${ws}_${hs}`; const hit = headCache.get(key); if (hit) return hit;
  const g = new THREE.SphereGeometry(1, ws, hs);
  const pos = g.attributes.position;
  const rx = 0.176, ry = 0.208, rz = 0.19;
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    n.fromBufferAttribute(pos, i);
    const len = Math.hypot(n.x / rx, n.y / ry, n.z / rz) || 1;
    let x = n.x / len, y = n.y / len, z = n.z / len;
    const nx = n.x, ny = n.y, nz = n.z;
    const fy = Math.max(0, Math.min(1, (nz - 0.05) / 0.45));
    if (nz < -0.2) z += 0.012;
    z += fy * 0.014 * gauss(ny, 0.30, 0.13) * gauss(nx, 0, 0.62);
    z -= fy * 0.004 * gauss(ny, 0.52, 0.14);
    for (const s of [-1, 1]) {
      z -= fy * 0.017 * gauss(nx, s * 0.37, 0.14) * gauss(ny, 0.16, 0.10);
      const w = fy * gauss(nx, s * 0.56, 0.15) * gauss(ny, -0.14, 0.13);
      z += 0.011 * w; x += s * 0.006 * w;
      z -= fy * 0.004 * gauss(nx, s * 0.42, 0.12) * gauss(ny, -0.42, 0.12);
      x -= s * 0.006 * gauss(ny, 0.2, 0.16) * gauss(nx, s * 0.82, 0.14) * Math.max(0, nz + 0.2);
      z += fy * 0.020 * gauss(nx, s * 0.16, 0.07) * gauss(ny, -0.29, 0.06);
      z -= fy * 0.006 * gauss(nx, s * 0.42, 0.08) * gauss(ny, -0.52, 0.05);
    }
    const nxw = gauss(nx, 0, 0.11);
    z += fy * nxw * (0.016 * gauss(ny, 0.12, 0.11) + 0.030 * gauss(ny, -0.10, 0.09) + 0.040 * gauss(ny, -0.22, 0.075));
    z -= fy * 0.006 * gauss(nx, 0, 0.05) * gauss(ny, -0.33, 0.03);
    z += fy * 0.012 * gauss(nx, 0, 0.22) * gauss(ny, -0.44, 0.045);
    z += fy * 0.015 * gauss(nx, 0, 0.20) * gauss(ny, -0.57, 0.055);
    z -= fy * 0.006 * gauss(nx, 0, 0.30) * gauss(ny, -0.50, 0.022);
    z += fy * 0.016 * gauss(nx, 0, 0.22) * gauss(ny, -0.82, 0.11);
    const low = Math.max(0, Math.min(1, (-ny - 0.15) / 0.8));
    x *= 1 - 0.22 * low * low;
    for (const s of [-1, 1]) x += s * 0.013 * gauss(ny, -0.62, 0.14) * gauss(Math.abs(nx), 0.55, 0.25) * Math.max(0, nz + 0.3);
    if (ny < -0.9) y += 0.008;
    pos.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  headCache.set(key, g);
  return g;
}

// Hair lock card: a curved, tapered plane with the top edge at the origin.
function makeLock(w: number, h: number, curve: number, taper: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h, 3, 8);
  g.translate(0, -h / 2, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    const t = Math.max(0, Math.min(1, -y / h));
    p.setX(i, x * (1 - taper * t));
    p.setZ(i, p.getZ(i) - curve * t * t + Math.sin(t * Math.PI) * curve * 0.25);
  }
  g.computeVertexNormals();
  return g;
}
const LOCK_CACHE = new Map<string, THREE.BufferGeometry>();
function lock(w: number, h: number, curve: number, taper: number): THREE.BufferGeometry {
  const k = `${w}_${h}_${curve}_${taper}`;
  let g = LOCK_CACHE.get(k);
  if (!g) { g = makeLock(w, h, curve, taper); LOCK_CACHE.set(k, g); }
  return g;
}
const place = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx: number, ry: number, rz: number): THREE.BufferGeometry =>
  g.clone().applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));

// Single-edged rune greatsword blade: straight spine, curved belly and a clipped point (our own shape).
function makeBladeGeo(): THREE.ExtrudeGeometry {
  const sh = new THREE.Shape();
  sh.moveTo(-0.088, 0); sh.lineTo(0.07, 0);
  sh.quadraticCurveTo(0.125, 1.15, 0.118, 1.48);
  sh.lineTo(0.062, 1.84); sh.lineTo(-0.02, 2.1); sh.lineTo(-0.085, 1.76);
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.024, bevelSize: 0.02, bevelSegments: 2, curveSegments: 5 });
  g.translate(0, 0, -0.025);
  g.computeVertexNormals();
  return g;
}
let bladeGeo: THREE.ExtrudeGeometry | null = null;

function lipGeo(upper: boolean): THREE.ExtrudeGeometry {
  const sh = new THREE.Shape();
  if (upper) {
    sh.moveTo(-0.046, -0.006); sh.quadraticCurveTo(-0.024, 0.009, 0, 0.003); sh.quadraticCurveTo(0.024, 0.009, 0.046, -0.006);
    sh.quadraticCurveTo(0.022, -0.015, 0, -0.016); sh.quadraticCurveTo(-0.022, -0.015, -0.046, -0.006);
  } else {
    sh.moveTo(-0.042, 0); sh.quadraticCurveTo(0, 0.012, 0.042, 0); sh.quadraticCurveTo(0.03, -0.024, 0, -0.026); sh.quadraticCurveTo(-0.03, -0.024, -0.042, 0);
  }
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.004, bevelSegments: 1, curveSegments: 4 });
  g.translate(0, 0, -0.004);
  g.computeVertexNormals();
  return g;
}

// Split cloak: shoulders narrow at the top, two long tails with a V notch at the hem and baked drape folds.
const capeCache = new Map<string, THREE.BufferGeometry>();
function makeCapeGeo(sw: number, sh: number): THREE.BufferGeometry {
  const key = `${sw}_${sh}`; const hit = capeCache.get(key); if (hit) return hit;
  const H = 1.18, W = 0.74;
  const g = new THREE.PlaneGeometry(W, H, sw, sh);
  g.translate(0, -H / 2, 0);
  const p = g.attributes.position;
  const sstep = (a: number, b: number, x: number): number => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let i = 0; i < p.count; i++) {
    const xn = p.getX(i) / (W / 2);
    let y = p.getY(i);
    const t = Math.max(0, Math.min(1, -y / H));
    const x = xn * (W / 2) * (0.56 + 0.44 * Math.min(1, t * 2.1));
    // V notch between the two tails.
    const notch = sstep(0.52, 1.0, t) * (1 - sstep(0.02, 0.2, Math.abs(xn))) * 0.44;
    y += notch;
    // Baked folds: vertical pleats growing toward the hem, with a soft hem sway.
    const z = 0.045 * Math.sin(xn * 7.2 + 0.5) * t + 0.016 * Math.sin(xn * 15.5 + t * 2.4) * t - 0.02 * t - 0.07 * t * t;
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  capeCache.set(key, g);
  return g;
}

// Half-mantle over the shoulders: an open cloth cone that leaves a V at the chest, with soft folds baked in.
let mantleGeos: Map<string, THREE.BufferGeometry> | null = null;
function makeMantleGeo(): THREE.BufferGeometry {
  if (!mantleGeos) mantleGeos = new Map();
  const key = String(D.seg);
  const hit = mantleGeos.get(key); if (hit) return hit;
  const seg = Math.max(10, Math.round(22 * Math.max(0.6, D.seg)));
  const g = new THREE.CylinderGeometry(0.25, 0.41, 0.36, seg, D.rbox === 2 ? 3 : 2, true, 0.62, Math.PI * 2 - 1.24);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const a = Math.atan2(x, z);
    const t = (0.18 - y) / 0.36; // 0 at the collar, 1 at the hem
    const fold = 1 + 0.07 * Math.sin(a * 7 + t * 1.5) * t + 0.03 * Math.sin(a * 13 + 1.1) * t;
    p.setXYZ(i, x * fold, y - 0.02 * Math.sin(a * 5) * t, z * fold * 0.9);
  }
  g.computeVertexNormals();
  mantleGeos.set(key, g);
  return g;
}

let _tabardGeo: THREE.BufferGeometry | null = null;
function tabardGeo(): THREE.BufferGeometry {
  if (_tabardGeo) return _tabardGeo;
  const tg = new THREE.PlaneGeometry(0.2, 0.46, 3, 6);
  tg.translate(0, -0.23, 0);
  const tp = tg.attributes.position;
  for (let i = 0; i < tp.count; i++) { const y = tp.getY(i); const t = Math.max(0, Math.min(1, -y / 0.46)); tp.setZ(i, -0.012 * t - 0.03 * t * t); }
  tg.computeVertexNormals();
  _tabardGeo = tg; return tg;
}

export interface RigAnim {
  state: 'idle' | 'walk' | 'run' | 'attack' | 'cast' | 'dead';
  move: number; // 0..1 blend weight (speed / run speed)
  attack: number; // 0..1 progress, -1 if inactive
  cast: number; // 0..1 progress, -1 if inactive
}
export interface HeroStats { detail: HeroDetail; triangles: number; meshDraws: number; sprites: number; materials: string[] }
export interface HeroSockets { handR: THREE.Group; handL: THREE.Group; back: THREE.Group }

export class HeroRig {
  root = new THREE.Group();
  body = new THREE.Group();
  torso = new THREE.Group();
  head = new THREE.Group();
  armL = new THREE.Group();
  armR = new THREE.Group();
  foreL = new THREE.Group();
  foreR = new THREE.Group();
  legL = new THREE.Group();
  legR = new THREE.Group();
  shinL = new THREE.Group();
  shinR = new THREE.Group();
  cape = new THREE.Group();
  contactShadow!: THREE.Mesh;
  halo: THREE.Mesh | null = null;
  aura = new THREE.Group();
  auraRing!: THREE.Mesh;
  auraGlow!: THREE.Sprite;
  mats: ArmorMats;
  lineId: string | null;
  tier: number;
  ranged: boolean;
  detail: HeroDetail;
  stats!: HeroStats;
  baseBladeEmissive: number;
  gemBase: number;
  weaponPlus = 0;
  celestial = false;
  weapon!: THREE.Group;
  shield: THREE.Group | null = null;
  sockets!: HeroSockets;
  /** Upper eyelids (one merged mesh for both eyes); move down for the blink. */
  lidMesh!: THREE.Mesh;
  blink = 0;
  blinkT = 2.2;
  /** 0..1 how closed the lids are right now (updated every frame). */
  blinkAmt = 0;
  gemGlow: THREE.Sprite[] = [];

  private hairBack = new THREE.Group();
  private hairFront = new THREE.Group();
  private tabard = new THREE.Group();
  private capeMesh: THREE.Mesh | null = null;
  private capeBase: Float32Array | null = null;
  private torsoBaseY = 1.28;
  private tPose = { walkK: 0, runK: 0 };

  constructor(lineId: string | null, tier: number, fashion: FashionDef | null = null, opts: { detail?: HeroDetail } = {}) {
    this.lineId = lineId;
    this.tier = tier;
    this.detail = opts.detail ?? defaultDetail;
    const cfg = DETAIL[this.detail]; D = cfg;
    this.mats = getArmorMats(lineId, tier, fashion);
    const m = this.mats;
    // Antique tints: the raw line colours are pushed toward old gold, dark bronze and blued steel so the plate reads heavy, not toy-bright.
    const pal: Pal = { gold: m.gold.color.clone().lerp(new THREE.Color(0xb9884a), 0.5).multiplyScalar(0.94), bronze: m.bronze.color.clone().lerp(new THREE.Color(0x7a5834), 0.5), dark: m.dark.color.clone().lerp(new THREE.Color(0x282c35), 0.6) };
    const mk = (): Bin => new Bin(pal, m.armor);
    // Low detail also drops the small separate trim meshes (cape hem, tabard, circlet, lashes, grip leather) to save draws.
    const trim = this.detail !== 'low';
    const rivet = (bin: Bin, x: number, y: number, z: number, r = 0.011): void => { if (cfg.rivets) bin.b(sphereGeo(6, 4), x, y, z, 0, 0, 0, r); };

    const weapon = (this.lineId ? (lineId === 'archer' ? 'bow' : lineId === 'magician' ? 'staff' : lineId === 'priest' ? 'scepter' : lineId === 'summoner' ? 'orb' : 'greatsword') : 'greatsword');
    this.ranged = weapon !== 'greatsword';
    this.baseBladeEmissive = 0.42 + tier * 0.12;
    const tClamped = Math.max(0, Math.min(2, tier));
    this.gemBase = 2.5 + tClamped * 0.35 + (fashion ? fashion.glowStrength * 0.5 : 0);
    this.root.add(this.body, this.aura);
    this.body.add(this.torso, this.legL, this.legR, this.cape);

    // Soft contact shadow blob under the feet (cheap grounding on every preset).
    this.contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 1.35), m.shadow);
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.position.set(0, 0.03, 0);
    this.contactShadow.renderOrder = 1;
    this.root.add(this.contactShadow);

    const addGemGlow = (parent: THREE.Object3D, x: number, y: number, z: number, size: number): void => {
      const sp = new THREE.Sprite(m.gemGlow.clone());
      sp.scale.set(size, size, 1); sp.position.set(x, y, z);
      parent.add(sp); this.gemGlow.push(sp);
    };

    // ============================================================ PELVIS, BELT, TASSETS
    const pel = mk();
    pel.k(sph(20, 14), 0, 1.11, 0, 0, 0, 0, 0.19, 0.15, 0.15);
    pel.k(sph(18, 12), 0, 1.2, 0, 0, 0, 0, 0.178, 0.1, 0.145);
    // Wide leather belt with a gold buckle, bronze bands, keeper loops and a small red gem.
    pel.add(cyl(0.186, 0.19, 0.085, 26, true), m.leather, 0, 1.245, 0, 0, 0, 0, 1, 1, 0.82);
    pel.b(cyl(0.192, 0.192, 0.014, 26, true), 0, 1.286, 0, 0, 0, 0, 1, 1, 0.82);
    pel.b(cyl(0.192, 0.192, 0.014, 26, true), 0, 1.204, 0, 0, 0, 0, 1, 1, 0.82);
    pel.g(rbox(0.082, 0.085, 0.03, 0.012), 0, 1.245, 0.158);
    pel.b(rbox(0.05, 0.052, 0.036, 0.008), 0, 1.245, 0.162);
    pel.add(octGeo, m.gem, 0.01, 1.245, 0.174, 0, 0, 0, 0.022, 0.026, 0.016);
    for (let i = 0; i < 12; i++) { const a = -1.05 + (i / 11) * 2.1; rivet(pel, Math.sin(a) * 0.163, 1.245, Math.cos(a) * 0.152); }
    for (const sx of [-1, 1]) pel.g(rbox(0.03, 0.1, 0.014, 0.006), sx * 0.115, 1.245, 0.143, 0, sx * 0.62, 0);
    // Tassets: layered hip plates (front, side, rear) with bronze edge strips, diamond stamp and rivets.
    for (const sx of [-1, 1]) {
      pel.g(rbox(0.17, 0.25, 0.035, 0.014), sx * 0.115, 1.07, 0.138, 0.14, 0, sx * 0.13);
      pel.g(rbox(0.15, 0.1, 0.032, 0.014), sx * 0.128, 0.9, 0.162, 0.2, 0, sx * 0.13);
      pel.b(rbox(0.175, 0.045, 0.04, 0.012), sx * 0.13, 0.95, 0.158, 0.14, 0, sx * 0.13);
      pel.b(rbox(0.15, 0.035, 0.04, 0.012), sx * 0.108, 1.185, 0.118, 0.14, 0, sx * 0.13);
      pel.b(rbox(0.032, 0.032, 0.016, 0.006), sx * 0.118, 1.08, 0.158, 0.14, 0, sx * 0.13 + Math.PI / 4);
      rivet(pel, sx * 0.074, 1.175, 0.132, 0.012); rivet(pel, sx * 0.158, 1.17, 0.1, 0.012);
      pel.g(rbox(0.15, 0.23, 0.04, 0.014), sx * 0.205, 1.07, 0.005, 0, sx * 1.57, sx * 0.08);
      pel.g(rbox(0.136, 0.09, 0.036, 0.012), sx * 0.218, 0.92, 0.005, 0, sx * 1.57, sx * 0.08);
      pel.b(rbox(0.155, 0.04, 0.045, 0.012), sx * 0.213, 0.955, 0.005, 0, sx * 1.57, sx * 0.08);
      pel.k(rbox(0.19, 0.22, 0.035, 0.014), sx * 0.11, 1.08, -0.14, -0.12, 0, sx * 0.1);
    }
    pel.build(this.body);

    // ============================================================ TORSO
    this.torso.position.set(0, this.torsoBaseY, 0);
    const t = mk();
    t.k(sph(22, 16), 0, 0.2, 0, 0, 0, 0, 0.185, 0.24, 0.135);
    t.k(sph(20, 14), 0, 0.52, -0.01, 0, 0, 0, 0.2, 0.2, 0.14);
    // Breastplate: sculpted cuirass with raised pectoral swell and a raised central keel.
    t.g(sph(32, 24), 0, 0.44, 0.02, 0, 0, 0, 0.235, 0.24, 0.175);
    for (const sx of [-1, 1]) t.g(sph(20, 14), sx * 0.085, 0.5, 0.135, 0.12, 0, sx * -0.12, 0.1, 0.08, 0.066);
    t.g(sph(24, 18), 0, 0.24, 0.03, 0, 0, 0, 0.2, 0.15, 0.176);
    // Raised chest ridge (keel) with gold crest and the red keel gem set in a diamond bezel.
    t.g(rbox(0.03, 0.34, 0.05, 0.014), 0, 0.48, 0.206, -0.06, 0, 0);
    t.g(rbox(0.18, 0.024, 0.04, 0.01), 0, 0.35, 0.208, 0.08, 0, 0);
    t.b(rbox(0.1, 0.1, 0.022, 0.008), 0, 0.52, 0.222, -0.04, 0, Math.PI / 4);
    t.add(octGeo, m.gem, 0, 0.52, 0.242, 0, 0, 0, 0.042, 0.052, 0.03);
    // Sunward Vow heraldry: four short rays around the keel gem.
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; t.b(rbox(0.016, 0.05, 0.016, 0.006), Math.cos(a) * 0.098, 0.52 + Math.sin(a) * 0.098, 0.213, -0.04, 0, a - Math.PI / 2); }
    // Bronze trim bands, waist band and collar.
    t.b(rbox(0.36, 0.03, 0.025, 0.01), 0, 0.285, 0.19, 0.1, 0, 0);
    t.b(rbox(0.3, 0.024, 0.022, 0.008), 0, 0.635, 0.14, -0.25, 0, 0);
    for (let i = 0; i < 6; i++) { const sx = i < 3 ? -1 : 1; const k = i % 3; rivet(t, sx * (0.05 + k * 0.06), 0.285 + k * 0.004, 0.202 - k * 0.017 * k, 0.012); }
    // Fauld: four overlapping lames around the waist.
    for (let i = 0; i < 4; i++) {
      t.g(cyl(0.198 + i * 0.012, 0.208 + i * 0.012, 0.058, 28, true), 0, 0.115 - i * 0.062, 0.005, 0, 0, 0, 1, 1, 0.8);
      t.b(cyl(0.2 + i * 0.012, 0.2 + i * 0.012, 0.012, 28, true), 0, 0.084 - i * 0.062, 0.005, 0, 0, 0, 1, 1, 0.8);
    }
    // Backplate and spine ridge.
    t.g(sph(24, 18), 0, 0.43, -0.07, 0, 0, 0, 0.205, 0.24, 0.155);
    t.b(rbox(0.035, 0.36, 0.03, 0.01), 0, 0.42, -0.2);
    for (const sx of [-1, 1]) {
      t.k(rbox(0.035, 0.2, 0.16, 0.012), sx * 0.2, 0.36, 0, 0, 0, sx * 0.05);
      t.b(rbox(0.045, 0.055, 0.04, 0.01), sx * 0.115, 0.63, 0.128, -0.3, 0, sx * 0.5);
    }
    // Gorget, tall collar crest behind the neck and neck.
    t.g(cyl(0.12, 0.145, 0.11, 22, true), 0, 0.755, 0.005);
    t.b(tor(0.123, 0.018, 22, 8), 0, 0.805, 0.005, Math.PI / 2, 0, 0);
    t.b(tor(0.145, 0.014, 22, 8), 0, 0.705, 0.005, Math.PI / 2, 0, 0);
    t.g(rbox(0.034, 0.17, 0.2, 0.016), 0, 0.83, -0.135, -0.3, 0, 0);
    t.b(rbox(0.022, 0.09, 0.16, 0.01), 0, 0.885, -0.16, -0.36, 0, 0);
    t.add(cyl(0.074, 0.088, 0.2, 16), m.skin, 0, 0.82, 0.004);
    // Fur mantle across the shoulders (kept low so it never reads as a beard).
    t.add(tor(0.23, 0.05, 30, 8), m.fur, 0, 0.675, -0.075, Math.PI / 2, 0, 0.04, 1.28, 0.72, 0.95);
    t.add(tor(0.2, 0.038, 26, 7), m.fur, 0, 0.7, -0.12, Math.PI / 2, 0, -0.05, 1.3, 0.7, 0.9);
    // Layered pauldrons: dome, second plate, three lames, crest fin with a swept tip, front gem and rivets.
    for (const sx of [-1, 1]) {
      const px = sx * 0.35, py = 0.63;
      t.k(sph(16, 12), px + sx * 0.02, py - 0.02, 0, 0, 0, 0, 0.15, 0.14, 0.14);
      t.g(sph(24, 16), px + sx * 0.075, py + 0.065, 0.0, 0.1, 0, sx * -0.32, 0.15, 0.125, 0.175);
      t.g(sph(20, 14), px + sx * 0.155, py - 0.01, 0.0, 0.08, 0, sx * -0.42, 0.14, 0.105, 0.168);
      t.b(rbox(0.13, 0.085, 0.3, 0.03), px + sx * 0.215, py - 0.09, 0.0, 0, 0, sx * -0.5);
      t.g(rbox(0.1, 0.07, 0.27, 0.026), px + sx * 0.26, py - 0.155, 0.0, 0, 0, sx * -0.56);
      t.g(rbox(0.085, 0.062, 0.24, 0.024), px + sx * 0.288, py - 0.215, 0.0, 0, 0, sx * -0.6);
      t.b(tor(0.145, 0.012, 22, 8), px + sx * 0.16, py - 0.05, 0.0, 0.1, 0, sx * -0.42, 1, 0.78, 1.15);
      t.g(rbox(0.036, 0.2, 0.22, 0.014), px + sx * 0.095, py + 0.2, 0.0, 0, 0, sx * -0.38);
      t.b(rbox(0.026, 0.085, 0.26, 0.01), px + sx * 0.06, py + 0.2, -0.01, 0, 0, sx * -0.2);
      t.b(rbox(0.07, 0.07, 0.028, 0.012), px + sx * 0.16, py + 0.045, 0.165, 0.15, 0, sx * -0.4 + Math.PI / 4);
      t.add(octGeo, m.gem, px + sx * 0.165, py + 0.05, 0.186, 0, 0, 0, 0.03, 0.036, 0.026);
      if (cfg.rivets) {
        for (let i = 0; i < 4; i++) rivet(t, px + sx * (0.11 + i * 0.052), py + 0.02 - i * 0.055, 0.138 - i * 0.006);
        for (let i = 0; i < 3; i++) rivet(t, px + sx * (0.13 + i * 0.06), py + 0.05 - i * 0.02, -0.155 + i * 0.01);
      }
    }
    // Cloth half-mantle with baked folds pinned by two gold clasps, over the fur (merged into the torso bins).
    t.add(makeMantleGeo(), m.cloth, 0, 0.6, -0.012);
    for (const sx of [-1, 1]) { t.g(rbox(0.05, 0.05, 0.026, 0.01), sx * 0.085, 0.555, 0.192, 0.2, 0, Math.PI / 4); t.b(sphereGeo(6, 4), sx * 0.085, 0.555, 0.208, 0, 0, 0, 0.013); }
    t.b(tor(0.175, 0.011, 20, 6), 0, 0.435, -0.012, Math.PI / 2 + 0.1, 0, 0, 1, 1, 0.9);
    t.build(this.torso);
    addGemGlow(this.torso, 0, 0.52, 0.262, 0.3);

    // ============================================================ HEAD (7.5-head heroic proportion)
    this.head.position.set(0, 0.9, 0.012);
    this.torso.add(this.head);
    const headCore = new THREE.Group();
    headCore.position.set(0, 0.07, 0.0);
    headCore.scale.setScalar(0.72);
    this.head.add(headCore);
    const h = mk();
    h.add(makeHeadGeo(cfg.headW, cfg.headH), m.skin, 0, 0, 0);
    for (const sx of [-1, 1]) {
      h.add(sph(12, 10), m.skin, sx * 0.17, 0.022, -0.015, 0, sx * 0.35, sx * 0.1, 0.016, 0.05, 0.032);
      h.add(sph(8, 6), m.lip, sx * 0.175, 0.019, -0.004, 0, sx * 0.35, 0, 0.008, 0.03, 0.017);
      // Static lower lid.
      h.add(new THREE.SphereGeometry(0.042, 14, 5, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5), m.skin, sx * 0.072, 0.036, 0.133, 0.1, 0, 0, 1.06, 0.62, 1.02);
      // Sclera.
      h.add(sph(18, 12), m.eyeWhite, sx * 0.072, 0.045, 0.133, 0, 0, 0, 0.039, 0.038, 0.032);
      // Sculpted brows just above the eyes (dark warm tone so they read on pale skin).
      h.add(rbox(0.05, 0.007, 0.011, 0.003), m.brow, sx * 0.072, 0.094, 0.166, -0.2, sx * -0.22, sx * 0.1);
      h.add(rbox(0.046, 0.005, 0.011, 0.0025), m.brow, sx * 0.116, 0.088, 0.148, -0.2, sx * -0.52, sx * 0.28);
      // Lash line over the eye.
      if (trim) h.add(new THREE.TorusGeometry(0.0408, 0.0017, 4, 12, Math.PI * 0.9), m.leather, sx * 0.072, 0.045, 0.1505, 0.3, 0, 0.12);
    }
    h.add(lipGeo(true), m.lip, 0, -0.094, 0.173, -0.12, 0, 0, 0.84);
    h.add(lipGeo(false), m.lip, 0, -0.118, 0.169, 0.06, 0, 0, 0.84);
    h.build(headCore);

    // Eye shader discs (iris, pupil, fibres, limbal ring, cornea highlight) and clear cornea domes.
    {
      const irisParts: THREE.BufferGeometry[] = [];
      const corneaParts: THREE.BufferGeometry[] = [];
      const seg = Math.max(10, Math.round(20 * Math.max(0.6, cfg.seg)));
      for (const sx of [-1, 1]) {
        irisParts.push(new THREE.CircleGeometry(0.027, seg).applyMatrix4(new THREE.Matrix4().makeTranslation(sx * 0.072, 0.044, 0.1655)));
        corneaParts.push(new THREE.SphereGeometry(0.0405, Math.max(10, Math.round(16 * Math.max(0.6, cfg.seg))), Math.max(6, Math.round(8 * Math.max(0.6, cfg.seg)))).applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(sx * 0.072, 0.044, 0.1335), new THREE.Quaternion(), new THREE.Vector3(1, 1, 0.84))));
      }
      const eyes = new THREE.Mesh(mergeGeometries(irisParts, false)!, m.iris);
      eyes.castShadow = false; eyes.receiveShadow = false; eyes.renderOrder = 2;
      headCore.add(eyes);
      const cornea = new THREE.Mesh(mergeGeometries(corneaParts, false)!, m.cornea);
      cornea.castShadow = false; cornea.receiveShadow = false; cornea.renderOrder = 3;
      headCore.add(cornea);
    }
    // Blinking upper eyelids: both lids in one mesh so the blink is one draw; moved down in update().
    {
      const seg = Math.max(8, Math.round(14 * Math.max(0.6, cfg.seg)));
      const parts: THREE.BufferGeometry[] = [];
      for (const sx of [-1, 1]) {
        parts.push(new THREE.SphereGeometry(0.042, seg, 4, 0, Math.PI * 2, 0, Math.PI * 0.5).applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(sx * 0.072, 0.0745, 0.1335), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.16, 0, 0)), new THREE.Vector3(1.06, 0.8, 1.02))));
      }
      this.lidMesh = new THREE.Mesh(mergeGeometries(parts, false)!, m.skin);
      this.lidMesh.castShadow = false;
      headCore.add(this.lidMesh);
    }

    // ---------- Hair: solid cap + alpha volume shell + strand cards
    const hairRoot = new THREE.Group();
    hairRoot.position.set(0, 0.07, 0.0);
    hairRoot.scale.setScalar(0.72);
    this.head.add(hairRoot);
    const hb = mk();
    const hairCapGeo = new THREE.SphereGeometry(1, Math.max(12, Math.round(30 * cfg.seg)), Math.max(9, Math.round(20 * cfg.seg)), 0, Math.PI * 2, 0, Math.PI * 0.64);
    hb.add(hairCapGeo, m.hair, 0, 0.1, -0.018, -0.55, 0, 0, 0.186, 0.194, 0.2);
    hb.add(sph(16, 12), m.hair, 0, -0.055, -0.088, 0.25, 0, 0, 0.16, 0.17, 0.125);
    hb.build(hairRoot);
    // Volume shell: strand-trimmed alpha layer hovering just over the cap.
    const shell = new THREE.Mesh(hairCapGeo, m.hairShell);
    shell.position.set(0, 0.104, -0.02); shell.rotation.set(-0.55, 0.35, 0); shell.scale.set(0.199, 0.206, 0.214);
    shell.castShadow = false; shell.receiveShadow = true;
    hairRoot.add(shell);

    this.hairBack.position.set(0, 0.1, -0.02);
    hairRoot.add(this.hairBack);
    const pick = <T,>(arr: T[], n: number): T[] => { const out: T[] = []; const cnt = Math.max(1, Math.min(arr.length, n)); for (let i = 0; i < cnt; i++) out.push(arr[Math.round((i / (cnt - 1 || 1)) * (arr.length - 1))]); return out; };
    const cards: THREE.BufferGeometry[] = [];
    const backA = [2.08, 2.32, 2.56, 2.8, 3.05, 3.3, 3.54, 3.78, 4.02, 4.2];
    for (const a of pick(backA, Math.round(10 * cfg.hair))) {
      const i = Math.round(((a - 2.08) / 2.12) * 9 + 0.01);
      const len = 0.62 + Math.sin(i * 1.7) * 0.07 + (i < 3 || i > 6 ? 0.05 : 0);
      cards.push(place(lock(0.12 + (i % 2) * 0.025, len, 0.05 + (i % 3) * 0.012, 0.4), Math.sin(a) * 0.148, 0.115, Math.cos(a) * 0.155, -0.1, a, 0));
    }
    for (let i = 0; i < Math.round(7 * cfg.hair); i++) {
      const a = 2.28 + (i / Math.max(1, Math.round(7 * cfg.hair) - 1)) * 1.72;
      cards.push(place(lock(0.095, 0.46 + (i % 2) * 0.07, 0.04, 0.45), Math.sin(a) * 0.168, 0.14, Math.cos(a) * 0.172, -0.16, a, 0));
    }
    const topCards: THREE.BufferGeometry[] = [];
    const nTop = 0; // crown strands are carried by the hair shell; loose cards above the head read as a fountain
    for (let i = 0; i < nTop; i++) {
      const u = nTop > 1 ? ((i / (nTop - 1)) * 2 - 1) : 0;
      const x = u * 0.135, y = 0.112 - u * u * 0.028, z = 0.168 - u * u * 0.075;
      topCards.push(place(lock(0.085, 0.2, 0.08, 0.3), x, y - 0.006, z, 2.3, 0, -u * 1.1));
      topCards.push(place(lock(0.075, 0.15, 0.06, 0.4), x * 0.8, y + 0.004, z + 0.012, 2.4, 0, -u * 1.25));
    }
    const backMesh = new THREE.Mesh(mergeGeometries(cards.concat(topCards), false)!, m.hairCard);
    backMesh.castShadow = false; backMesh.receiveShadow = true;
    this.hairBack.add(backMesh);

    // Side locks and swept fringe framing the face.
    this.hairFront.position.copy(hairRoot.position);
    this.hairFront.scale.copy(hairRoot.scale);
    this.head.add(this.hairFront);
    const front: THREE.BufferGeometry[] = [];
    for (const sx of [-1, 1]) {
      front.push(place(lock(0.085, 0.47, 0.05, 0.5), sx * 0.142, 0.13, 0.045, -0.06, sx * 1.2, sx * 0.06));
      front.push(place(lock(0.065, 0.33, 0.035, 0.55), sx * 0.128, 0.14, 0.085, -0.08, sx * 0.92, sx * 0.1));
      if (cfg.hair > 0.5) for (let k = 0; k < 2; k++) front.push(place(lock(0.08, 0.16, 0.028, 0.3), sx * (0.05 + k * 0.055), 0.185, 0.1 - k * 0.03, -1.82 + k * 0.1, 0, sx * -0.3));
    }
    // The fringe is left out on purpose: alpha strand cards over the face read as scratches at close range.
    const frontMesh = new THREE.Mesh(mergeGeometries(front, false)!, m.hairCard);
    frontMesh.castShadow = false; frontMesh.receiveShadow = true;
    this.hairFront.add(frontMesh);

    // Gold circlet with a diamond brow ornament and the brow gem.
    if (trim) {
      const hc = mk();
      hc.g(tor(0.178, 0.011, 30, 8), 0, 0.135, -0.005, Math.PI / 2 - 0.14, 0, 0, 1, 1, 1);
      hc.g(rbox(0.04, 0.04, 0.02, 0.008), 0, 0.15, 0.186, -0.2, 0, Math.PI / 4);
      hc.add(octGeo, m.gem, 0, 0.152, 0.2, 0, 0, 0, 0.017, 0.021, 0.014);
      hc.build(hairRoot, false);
    }
    if (tier >= 1) {
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.022, 8, 36), m.emblem);
      halo.position.set(0, 0.58, -0.08);
      halo.rotation.x = Math.PI / 2;
      this.head.add(halo);
      this.halo = halo;
    }

    // ============================================================ ARMS
    this.armL.position.set(-0.355, 0.615, 0.0);
    this.armR.position.set(0.355, 0.615, 0.0);
    this.torso.add(this.armL, this.armR);
    for (const [arm, fore, sx] of [[this.armL, this.foreL, -1], [this.armR, this.foreR, 1]] as [THREE.Group, THREE.Group, number][]) {
      const ab = mk();
      ab.k(sph(16, 12), sx * 0.015, -0.01, 0, 0, 0, 0, 0.105, 0.105, 0.105);
      ab.k(cyl(0.098, 0.08, 0.34, 16), 0, -0.21, 0, 0, 0, 0, 1, 1, 0.95);
      // Rerebrace: shaped upper-arm plate with two bronze bands and rivets.
      ab.g(sph(18, 14), sx * 0.012, -0.1, 0.008, 0, 0, sx * -0.05, 0.11, 0.125, 0.105);
      ab.g(rbox(0.148, 0.16, 0.142, 0.04), 0, -0.22, 0.008);
      ab.b(tor(0.094, 0.012, 18, 6), 0, -0.3, 0, Math.PI / 2, 0, 0);
      ab.b(tor(0.104, 0.012, 18, 6), 0, -0.14, 0, Math.PI / 2, 0, 0);
      if (cfg.rivets) for (let i = 0; i < 3; i++) ab.b(sph(8, 6), sx * (0.02 + i * 0.03), -0.16 - (i % 2) * 0.06, 0.08, 0, 0, 0, 0.011);
      ab.build(arm);

      fore.position.set(0, -0.44, 0);
      arm.add(fore);
      const fb = mk();
      // Couter (elbow cop) with a small wing and stud.
      fb.g(sph(16, 12), 0, 0.005, 0.005, 0, 0, sx * 0.1, 0.097, 0.096, 0.101);
      fb.b(rbox(0.05, 0.07, 0.05, 0.016), 0, 0.01, 0.082);
      fb.g(cone(0.04, 0.1, 10), sx * 0.07, 0.03, -0.03, 0, 0, sx * 2.2);
      // Vambrace: shaped forearm plate, bronze bands, raised ridge, rivet.
      fb.add(cyl(0.086, 0.068, 0.3, 16), m.leather, 0, -0.16, 0);
      fb.g(rbox(0.136, 0.27, 0.132, 0.035), 0, -0.165, 0.012);
      fb.b(tor(0.075, 0.012, 18, 6), 0, -0.305, 0, Math.PI / 2, 0, 0);
      fb.b(tor(0.088, 0.011, 18, 6), 0, -0.045, 0, Math.PI / 2, 0, 0);
      fb.g(rbox(0.034, 0.24, 0.03, 0.012), 0, -0.17, 0.076, 0.02, 0, 0);
      fb.b(rbox(0.045, 0.07, 0.02, 0.008), 0, -0.17, 0.088);
      rivet(fb, 0, -0.17, 0.1, 0.013);
      // Gauntlet: palm, back plate, knuckle bar, cuff, articulated fingers (rounded capsules) and thumb.
      const hy = -0.4;
      fb.k(rbox(0.09, 0.095, 0.105, 0.026), 0, hy, 0.014);
      fb.g(rbox(0.096, 0.078, 0.032, 0.014), 0, hy + 0.005, 0.068);
      fb.b(rbox(0.102, 0.024, 0.108, 0.01), 0, hy - 0.048, 0.022);
      fb.b(rbox(0.11, 0.03, 0.11, 0.012), 0, hy + 0.045, 0.018);
      const grip = sx > 0 ? 1 : 0.45;
      const fx = [-0.034, -0.011, 0.012, 0.035];
      const segs = cfg.fingerSegs === 3 ? [0.036, 0.028, 0.022] : [0.046, 0.038];
      const kr = [0.0105, 0.0095, 0.0085];
      for (let f = 0; f < 4; f++) {
        const len = f === 0 ? 0.9 : f === 3 ? 0.82 : 1;
        let py = hy - 0.05, pz = 0.036 + (f === 0 ? 0.004 : 0);
        let ang = 0;
        for (let j = 0; j < segs.length; j++) {
          ang += (j === 0 ? 0.55 : 0.7) * grip * (0.9 + j * 0.08);
          const L = segs[j] * len;
          const cy = py - Math.cos(ang) * L * 0.5, cz = pz + Math.sin(ang) * L * 0.5;
          const r = kr[Math.min(kr.length - 1, j)];
          const piece = capGeo(r, L - r * 1.3, cfg.fingerSegs === 3 ? 5 : 4, cfg.fingerSegs === 3 ? 2 : 1);
          if (j === segs.length - 1) fb.b(piece, fx[f], cy, cz, ang, 0, 0); else fb.g(piece, fx[f], cy, cz, ang, 0, 0);
          py -= Math.cos(ang) * L; pz += Math.sin(ang) * L;
        }
      }
      const tx = sx > 0 ? -0.052 : 0.052;
      fb.g(capGeo(0.0115, 0.03, 5, 2), tx, hy - 0.016, 0.03, 0.5 * grip, sx * 0.5, 0);
      fb.b(capGeo(0.01, 0.024, 5, 2), tx + sx * -0.004, hy - 0.05, 0.052, 1.1 * grip, sx * 0.5, 0);
      fb.build(fore);
    }

    // ============================================================ LEGS
    for (const [leg, shin, sx] of [[this.legL, this.shinL, -1], [this.legR, this.shinR, 1]] as [THREE.Group, THREE.Group, number][]) {
      leg.position.set(sx * 0.16, 1.12, 0);
      this.body.add(leg);
      const lb = mk();
      lb.k(sph(16, 12), 0, -0.02, 0, 0, 0, 0, 0.118, 0.118, 0.115);
      lb.k(cyl(0.118, 0.098, 0.38, 18), 0, -0.24, 0, 0, 0, 0, 1, 1, 0.95);
      // Cuisse: shaped thigh plate, raised centre, bronze bands and rivets.
      lb.g(sph(22, 16), sx * 0.004, -0.16, 0.05, 0.06, 0, sx * -0.03, 0.128, 0.16, 0.12);
      lb.g(rbox(0.19, 0.2, 0.045, 0.035), 0, -0.27, 0.088, 0.08, 0, 0);
      lb.b(rbox(0.195, 0.038, 0.05, 0.012), 0, -0.365, 0.096, 0.08, 0, 0);
      lb.b(tor(0.106, 0.014, 18, 8), 0, -0.09, 0, Math.PI / 2, 0, 0);
      if (cfg.rivets) { rivet(lb, sx * 0.06, -0.36, 0.125, 0.012); rivet(lb, sx * -0.06, -0.36, 0.125, 0.012); }
      lb.build(leg);

      shin.position.set(0, -0.5, 0);
      leg.add(shin);
      const sb = mk();
      // Poleyn (knee cop) with side fan and stud.
      sb.g(sph(20, 14), 0, 0.0, 0.05, 0, 0, 0, 0.104, 0.102, 0.102);
      sb.b(rbox(0.135, 0.048, 0.045, 0.014), 0, -0.04, 0.098);
      sb.g(cone(0.045, 0.1, 10), sx * 0.108, -0.01, 0.02, 0, 0, sx * 1.9);
      // Greave: shaped shin plate with a centre ridge, two bronze bands and rivets.
      sb.k(cyl(0.09, 0.07, 0.4, 18), 0, -0.26, 0);
      sb.g(rbox(0.142, 0.38, 0.056, 0.035), 0, -0.26, 0.06);
      sb.b(rbox(0.15, 0.034, 0.062, 0.012), 0, -0.09, 0.064);
      sb.b(rbox(0.15, 0.034, 0.062, 0.012), 0, -0.43, 0.06);
      sb.g(rbox(0.03, 0.3, 0.034, 0.012), 0, -0.26, 0.09);
      sb.b(tor(0.076, 0.012, 18, 8), 0, -0.455, 0, Math.PI / 2, 0, 0);
      if (cfg.rivets) { rivet(sb, 0, -0.09, 0.098, 0.012); rivet(sb, 0, -0.43, 0.094, 0.012); }
      // Sabaton: heel, instep, two overlapping toe lames and a dark sole. The sole sits on y = 0 in world space.
      sb.g(rbox(0.12, 0.15, 0.15, 0.032), 0, -0.545, -0.028);
      sb.g(rbox(0.125, 0.11, 0.18, 0.032), 0, -0.566, 0.068, 0.1, 0, 0);
      sb.g(rbox(0.112, 0.07, 0.1, 0.026), 0, -0.578, 0.148, 0.18, 0, 0);
      sb.g(sph(20, 14), 0, -0.59, 0.178, 0, 0, 0, 0.108, 0.064, 0.12);
      sb.b(rbox(0.12, 0.038, 0.065, 0.012), 0, -0.562, 0.12, 0.25, 0, 0);
      sb.b(rbox(0.132, 0.05, 0.105, 0.014), 0, -0.5, 0.022);
      sb.k(rbox(0.128, 0.03, 0.37, 0.012), 0, -0.606, 0.065);
      sb.build(shin);
    }

    // ============================================================ CAPE (split cloak with folds that move)
    this.cape.position.set(0, 0.6, -0.195);
    this.torso.add(this.cape);
    {
      const cg = makeCapeGeo(cfg.capeW, cfg.capeH);
      const cm = new THREE.Mesh(cg, m.cape);
      cm.castShadow = true; cm.receiveShadow = true;
      this.cape.add(cm);
      this.capeMesh = cm;
      this.capeBase = new Float32Array(cg.attributes.position.array);
      if (trim) {
        const cb = mk();
        // Gold fringe along both tail hems and a bronze clasp bar across the shoulders.
        cb.g(rbox(0.3, 0.06, 0.034, 0.014), -0.27, -1.49, -0.075, 0, 0, 0.1);
        cb.g(rbox(0.3, 0.06, 0.034, 0.014), 0.27, -1.49, -0.075, 0, 0, -0.1);
        cb.b(rbox(0.8, 0.055, 0.035, 0.014), 0, -0.01, -0.03);
        cb.build(this.cape, false);
      }
    }

    // ============================================================ TABARD (short cloth front with diamond trim)
    if (trim) {
      this.tabard.position.set(0, 0.02, 0.172);
      this.torso.add(this.tabard);
      const tg = tabardGeo();
      const tm = new THREE.Mesh(tg, m.cloth);
      tm.castShadow = true; tm.receiveShadow = true;
      this.tabard.add(tm);
      const tb = mk();
      tb.g(rbox(0.21, 0.045, 0.022, 0.01), 0, -0.445, -0.04);
      tb.b(rbox(0.05, 0.05, 0.016, 0.008), 0, -0.22, 0.008, 0, 0, Math.PI / 4);
      tb.build(this.tabard, false);
    } else {
      // Low detail: the tabard is merged into the torso cloth bin (no sway, no separate draw).
      const tb = mk();
      tb.add(tabardGeo(), m.cloth, 0, 0.02, 0.172);
      tb.build(this.torso, false);
    }

    // ============================================================ WEAPON SOCKETS AND WEAPONS
    const handR = new THREE.Group(); handR.name = 'socket_hand_r'; handR.position.set(0, -0.46, 0.055); handR.rotation.set(this.ranged ? -1.05 : 2.92, 0, 0.3);
    this.foreR.add(handR);
    const handL = new THREE.Group(); handL.name = 'socket_hand_l'; handL.position.set(-0.11, -0.44, 0.175); handL.rotation.set(Math.PI / 2 + 0.12, -0.42, 0.12);
    this.foreL.add(handL);
    const back = new THREE.Group(); back.name = 'socket_back'; back.position.set(0, 0.45, -0.2);
    this.torso.add(back);
    this.sockets = { handR, handL, back };

    const wgroup = new THREE.Group(); wgroup.name = 'weapon';
    const wb = mk();
    if (weapon === 'greatsword') {
      // Sunward Vow greatsword: wrapped grip, gem pommel, ring crossguard with two short quillons, single-edged rune blade.
      if (trim) wb.add(cyl(0.031, 0.034, 0.34, 14), m.leather, 0, 0.07, 0); else wb.k(cyl(0.031, 0.034, 0.34, 14), 0, 0.07, 0);
      for (let i = 0; i < 5; i++) wb.b(tor(0.033, 0.007, 12, 5), 0, -0.04 + i * 0.055, 0, Math.PI / 2, 0, 0.2);
      wb.g(sph(16, 12), 0, -0.125, 0, 0, 0, 0, 0.058, 0.062, 0.058);
      wb.b(tor(0.05, 0.012, 18, 8), 0, -0.125, 0, Math.PI / 2, 0, 0);
      wb.add(octGeo, m.gem, 0, -0.128, 0.054, 0, 0, 0, 0.028, 0.034, 0.024);
      if (trim) addGemGlow(wgroup, 0, -0.128, 0.075, 0.22);
      // Ring crossguard (the house shape): a gold ring with a bronze inner band and two short down-swept quillons.
      wb.g(tor(0.155, 0.03, 24, 8), 0, 0.33, 0);
      wb.b(tor(0.155, 0.012, 24, 6), 0, 0.33, 0.028);
      for (const sx of [-1, 1]) {
        wb.g(rbox(0.07, 0.06, 0.08, 0.022), sx * 0.155, 0.31, 0, 0, 0, sx * 0.5);
        wb.b(cone(0.032, 0.13, 8), sx * 0.22, 0.22, 0, 0, 0, sx * 0.25 + Math.PI);
        wb.b(sph(8, 6), sx * 0.095, 0.33, 0.036, 0, 0, 0, 0.014);
      }
      // Guard block, diamond collar at the blade root and the blade with a glowing rune spine.
      wb.g(rbox(0.12, 0.075, 0.085, 0.024), 0, 0.245, 0);
      wb.b(rbox(0.05, 0.05, 0.03, 0.01), 0, 0.245, 0.046, 0, 0, Math.PI / 4);
      if (!bladeGeo) bladeGeo = makeBladeGeo();
      wb.add(bladeGeo, m.blade, 0.03, 0.26, 0);
      wb.add(rbox(0.018, 1.22, 0.064, 0.008), m.bladeCore, 0.04, 0.98, 0);
      wb.g(rbox(0.1, 0.09, 0.076, 0.02), 0.025, 0.33, 0);
    } else if (weapon === 'bow') {
      const arc = Math.PI * 1.15;
      const bowGeo = new THREE.TorusGeometry(0.72, 0.045, 8, 30, arc);
      bowGeo.rotateZ(-arc / 2);
      wb.g(bowGeo, -0.55, 0, 0);
      for (let i = 0; i < 5; i++) wb.b(tor(0.05, 0.012, 14, 6), -0.55 + Math.cos(-arc / 2 + (i + 1) * arc / 6) * 0.72, Math.sin(-arc / 2 + (i + 1) * arc / 6) * 0.72, 0, 0, 0, -arc / 2 + (i + 1) * arc / 6);
      wb.add(cyl(0.032, 0.036, 0.22, 10), m.leather, -0.55, 0, 0);
      wb.add(sph(12, 8), m.gem, -0.55, 0, 0.04, 0, 0, 0, 0.055);
      addGemGlow(wgroup, -0.55, 0, 0.08, 0.24);
      const tipY = Math.sin(arc / 2) * 0.72, tipX = -0.55 + Math.cos(arc / 2) * 0.72;
      wb.add(cyl(0.008, 0.008, tipY * 2, 5), m.bladeCore, tipX, 0, 0);
    } else {
      const isOrb = weapon === 'orb';
      const isScepter = weapon === 'scepter';
      const len = isScepter ? 1.5 : 2.2;
      wb.k(cyl(0.04, 0.046, len, 12), 0, len * 0.28, 0);
      for (let i = 0; i < 5; i++) wb.b(tor(0.058, 0.012, 16, 6), 0, -0.15 + i * (len * 0.17), 0, Math.PI / 2, 0, 0);
      wb.g(sph(14, 10), 0, -0.25, 0, 0, 0, 0, 0.075);
      wb.add(octGeo, m.gem, 0, -0.33, 0, 0, 0, 0, 0.03, 0.04, 0.03);
      const top = len * 0.78;
      wb.g(tor(0.23, 0.032, 24, 8), 0, top + 0.22, 0);
      for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2; wb.g(cone(0.055, 0.4, 8), Math.cos(a) * 0.21, top + 0.36, Math.sin(a) * 0.21, 0.25 * Math.sin(a), 0, -0.25 * Math.cos(a)); }
      wb.add(octGeo, m.blade, 0, top + 0.24, 0, 0, 0, 0, isOrb ? 0.25 : 0.2, isOrb ? 0.25 : 0.2, isOrb ? 0.25 : 0.2);
      wb.add(sph(12, 8), m.bladeCore, 0, top + 0.24, 0.16, 0, 0, 0, 0.07);
      addGemGlow(wgroup, 0, top + 0.24, 0.22, 0.42);
    }
    wb.build(wgroup);
    this.weapon = wgroup;
    handR.add(wgroup);

    // ============================================================ SHIELD (round, domed, rays + diamond boss gem)
    if (weapon === 'greatsword' || weapon === 'scepter') {
      const sh = new THREE.Group(); sh.name = 'shield';
      const radius = weapon === 'scepter' ? 0.44 : 0.52;
      const ss = cfg.shieldSeg, st = cfg.shieldTube;
      const sbin = mk();
      sbin.k(sph(ss, Math.max(10, Math.round(ss * 0.62))), 0, 0, -0.035, 0, 0, 0, radius * 0.95, radius * 0.95, 0.11);
      sbin.g(tor(radius * 0.95, radius * 0.08, ss + 6, st + 2), 0, 0, 0.0);
      sbin.b(tor(radius * 0.98, radius * 0.022, ss + 6, Math.max(6, st - 2)), 0, 0, 0.035);
      sbin.g(tor(radius * 0.66, radius * 0.04, ss, st), 0, 0, 0.045);
      sbin.b(tor(radius * 0.4, radius * 0.028, ss - 4, Math.max(6, st - 2)), 0, 0, 0.065);
      sbin.g(cyl(radius * 0.24, radius * 0.28, 0.07, 20), 0, 0, 0.075, Math.PI / 2, 0, 0);
      sbin.b(rbox(radius * 0.5, radius * 0.5, 0.03, 0.02), 0, 0, 0.092, 0, 0, Math.PI / 4);
      sbin.add(octGeo, m.gem, 0, 0, 0.132, 0, 0, 0, radius * 0.18, radius * 0.22, radius * 0.13);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        sbin.g(cone(radius * 0.055, radius * 0.22, 8), Math.cos(a) * radius * 0.52, Math.sin(a) * radius * 0.52, 0.055, 0, 0, a - Math.PI / 2);
        if (cfg.rivets) sbin.b(sph(8, 6), Math.cos(a + Math.PI / 8) * radius * 0.82, Math.sin(a + Math.PI / 8) * radius * 0.82, 0.045, 0, 0, 0, radius * 0.028);
      }
      if (cfg.rivets) for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; sbin.b(sph(8, 6), Math.cos(a) * radius * 0.95, Math.sin(a) * radius * 0.95, 0.05, 0, 0, 0, radius * 0.026); }
      sbin.k(rbox(radius * 0.9, 0.05, 0.03, 0.012), 0, radius * 0.18, -0.12);
      sbin.k(rbox(radius * 0.9, 0.05, 0.03, 0.012), 0, -radius * 0.2, -0.12);
      sbin.build(sh);
      addGemGlow(sh, 0, 0, 0.19, radius * 0.62);
      handL.add(sh);
      this.shield = sh;
    }

    // ============================================================ AURA (celestial +10)
    this.aura.position.set(0, 0.04, 0);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffe6a0, transparent: true, opacity: 0.62, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    this.auraRing = new THREE.Mesh(new THREE.RingGeometry(0.72, 0.92, 40), ringMat);
    this.auraRing.rotation.x = -Math.PI / 2;
    this.aura.add(this.auraRing);
    const glowMat = new THREE.SpriteMaterial({ map: getTextures().glow, color: 0xffe6a0, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false });
    this.auraGlow = new THREE.Sprite(glowMat);
    this.auraGlow.scale.set(1.25, 1.25, 1);
    this.auraGlow.position.set(0, 1.15, 0);
    this.aura.add(this.auraGlow);
    this.aura.visible = false;

    // Base pose.
    this.armL.rotation.set(-0.16, 0.1, -0.16);
    this.foreL.rotation.set(-0.42, 0, 0.16);
    this.armR.rotation.set(-0.22, 0, 0.2);
    this.foreR.rotation.set(-0.25, 0, 0);
    this.root.scale.setScalar(1.0);

    // Budget report (walk the finished graph once).
    let tris = 0, meshes = 0, sprites = 0; const mats = new Set<string>();
    const walk = (o: any): void => {
      if (!o.visible) return;
      if (o.isMesh) { meshes++; const g = o.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3; mats.add(o.material.uuid); }
      else if (o.isSprite) sprites++;
      for (const c of o.children) walk(c);
    };
    walk(this.root);
    this.stats = { detail: this.detail, triangles: Math.round(tris), meshDraws: meshes, sprites, materials: [...mats] };
  }

  setWeaponGlow(plus: number, celestial: boolean): void {
    this.weaponPlus = plus;
    this.celestial = celestial;
    this.mats.blade.emissiveIntensity = Math.min(2.4, this.baseBladeEmissive + plus * 0.14);
    this.aura.visible = celestial;
  }

  /** Starts a blink on the next frame (the lids close and open over about 0.26 s). */
  triggerBlink(): void { this.blink = 1; this.blinkT = 2.6 + Math.random() * 2.0; }

  update(dt: number, time: number, anim: RigAnim): void {
    const idleState = anim.state === 'idle' || anim.state === 'attack' || anim.state === 'cast' || anim.state === 'dead';
    const mv = anim.move > 0 ? anim.move : (idleState ? 0 : 1);
    let walkK = anim.state === 'walk' ? Math.min(1, mv) : 0;
    let runK = anim.state === 'run' ? Math.min(1, mv) : 0;
    if (walkK + runK > 1) { const s = walkK + runK; walkK /= s; runK /= s; }
    this.tPose = { walkK, runK };
    const gait = Math.max(walkK, runK);

    // Idle breathing lifts the chest and only ever lifts the body, so the soles never dip under the ground line.
    const breath = Math.sin(time * 1.5);
    const idleLift = Math.abs(Math.sin(time * 2.1)) * 0.02 * (1 - gait);
    // Walk: 1.9 steps a second, low bob. Run: 3.3 steps a second, higher bob.
    const walkPh = time * 6.4, runPh = time * 10.4;
    const bobW = Math.abs(Math.sin(walkPh)) * 0.026, bobR = Math.abs(Math.sin(runPh)) * 0.07;
    this.body.position.y = idleLift + bobW * walkK + bobR * runK;
    // Idle weight shift and walk hip sway.
    this.body.position.x = gait > 0.01 ? Math.sin(walkPh) * 0.02 * walkK + Math.sin(runPh) * 0.014 * runK : Math.sin(time * 0.65) * 0.012;
    this.body.rotation.z = gait > 0.01 ? 0 : Math.sin(time * 0.65) * 0.012;
    this.torso.rotation.x = runK * 0.14 + walkK * 0.04;
    this.torso.rotation.y = 0;
    this.torso.rotation.z = gait > 0.01 ? Math.sin(time * 0.65 + 0.6) * 0.012 * (1 - gait) : Math.sin(time * 0.65 + 0.6) * 0.014;
    this.torso.position.y = this.torsoBaseY + breath * 0.005 - (1 - Math.cos(time * 1.5)) * 0.0;

    // Legs: walk = smaller stride with heel roll; run = high knee lift and a forward lean.
    const lenL = Math.sin(walkPh) * 0.42 * walkK;
    const legRrun = Math.sin(runPh) * 0.8 * runK;
    const swingL = lenL + legRrun;
    const swingR = -lenL - legRrun;
    this.legL.rotation.x = swingL;
    this.legR.rotation.x = swingR;
    this.shinL.rotation.x = Math.max(0, -swingL) * (0.85 + runK * 0.35) + runK * 0.14 + walkK * 0.06;
    this.shinR.rotation.x = Math.max(0, -swingR) * (0.85 + runK * 0.35) + runK * 0.14 + walkK * 0.06;

    // Left arm holds the shield (or is free for bow/orb).
    this.armL.rotation.x = -0.16 + Math.sin(walkPh) * 0.14 * walkK + Math.sin(runPh) * 0.2 * runK;
    this.armL.rotation.z = -0.16;
    this.foreL.rotation.x = -0.5 + walkK * 0.08;
    // Right arm carries the weapon.
    let rx = -0.22 - Math.sin(walkPh) * 0.26 * walkK - Math.sin(runPh) * 0.34 * runK - runK * 0.15;
    let rz = 0.2;
    let sy = 0;

    if (anim.attack >= 0) {
      const p = anim.attack;
      if (!this.ranged) {
        if (p < 0.3) { const k = p / 0.3; rx = -0.22 + (-2.45 + 0.22) * k; }
        else if (p < 0.62) { const k = (p - 0.3) / 0.32; rx = -2.45 + (0.85 + 2.45) * k; }
        else { const k = (p - 0.62) / 0.38; rx = 0.85 + (-0.22 - 0.85) * k; }
        rz = 0.2 - Math.sin(p * Math.PI) * 0.45;
        sy = Math.sin(p * Math.PI) * 0.5 * (p < 0.62 ? -1 : 1);
      } else {
        rx = -1.15 + Math.sin(p * Math.PI) * 0.35;
        rz = -0.1;
        sy = Math.sin(p * Math.PI) * 0.25;
      }
      this.foreR.rotation.x = -0.25 - Math.sin(p * Math.PI) * 0.35;
    } else if (anim.cast >= 0) {
      const p = anim.cast;
      rx = -1.3 - Math.sin(p * Math.PI) * 0.95;
      rz = -0.3 - Math.sin(p * Math.PI) * 0.25;
      this.armL.rotation.x = -0.7 - Math.sin(p * Math.PI) * 0.8;
      this.foreR.rotation.x = -0.2;
    } else {
      this.foreR.rotation.x = -0.25 - runK * 0.35;
    }
    this.armR.rotation.x = rx;
    this.armR.rotation.z = rz;
    this.torso.rotation.y = sy;
    this.cape.rotation.x = 0.08 + walkK * 0.1 + runK * 0.3 + Math.sin(time * 3.2) * 0.04;
    this.cape.rotation.z = Math.sin(time * 2.4) * 0.03 + runK * Math.sin(runPh) * 0.06;
    if (this.halo) this.halo.rotation.z += dt * 0.8;

    // Cape cloth wave over the baked folds.
    if (this.capeMesh && this.capeBase) {
      const pos = this.capeMesh.geometry.attributes.position as THREE.BufferAttribute;
      const base = this.capeBase;
      for (let i = 0; i < pos.count; i++) {
        const x = base[i * 3], y = base[i * 3 + 1];
        const k = Math.max(0, Math.min(1, -y / 1.18));
        const w = Math.sin(time * (2.1 + runK * 3.2) + y * 4.4 + x * 3.1) * 0.036 + Math.sin(time * 3.7 + x * 6.0 + y * 2.0) * 0.014;
        pos.setZ(i, base[i * 3 + 2] - (w + runK * 0.09 + walkK * 0.04) * k * k);
      }
      pos.needsUpdate = true;
      this.capeMesh.geometry.computeVertexNormals();
    }
    // Tabard sway.
    this.tabard.rotation.x = 0.05 + walkK * 0.08 + runK * 0.22 + Math.sin(time * 2.6) * 0.035;
    this.tabard.rotation.z = Math.sin(time * 1.8) * 0.025 + runK * Math.sin(runPh) * 0.04;
    // Hair sway.
    this.hairBack.rotation.x = Math.sin(time * 1.3) * 0.025 + walkK * 0.03 + runK * 0.09;
    this.hairBack.rotation.z = Math.sin(time * 0.9) * 0.018 + runK * Math.sin(runPh) * 0.03 + this.body.rotation.z * 0.6;
    this.hairFront.rotation.z = Math.sin(time * 0.8) * 0.006;

    // Gems: emissive pulse above the bloom threshold, plus the small additive glow sprites.
    const pulse = 0.5 + 0.5 * Math.sin(time * 2.4);
    this.mats.gem.emissiveIntensity = this.gemBase * (0.82 + 0.36 * pulse);
    for (const sp of this.gemGlow) (sp.material as THREE.SpriteMaterial).opacity = 0.5 + 0.32 * pulse;

    // Eyes: live iris time, pupil breathing, lid shadow, and the blink.
    const iu = this.mats.iris.uniforms;
    iu.uTime.value = time;
    iu.uPupil.value = 0.17 + 0.018 * Math.sin(time * 0.7);
    this.blinkT -= dt;
    if (this.blinkT <= 0) { this.blinkT = 3.0 + Math.random() * 2.4; this.blink = 1; }
    let amt = 0;
    if (this.blink > 0) {
      this.blink = Math.max(0, this.blink - dt * 7.5);
      const k = Math.sin(Math.min(1, 1 - this.blink) * Math.PI);
      amt = this.blink > 0 ? Math.max(k, this.blink * 0.6) : k;
    }
    this.blinkAmt = amt;
    this.lidMesh.position.y = -amt * 0.034;
    iu.uLid.value = amt * 0.75;

    if (this.aura.visible) {
      const ap = 0.5 + Math.sin(time * 3.2) * 0.12;
      const rm = this.auraRing.material as THREE.MeshBasicMaterial;
      rm.opacity = 0.45 + ap * 0.25;
      this.auraRing.rotation.z += dt * 0.9;
      this.auraRing.scale.setScalar(0.9 + Math.sin(time * 2.2) * 0.08);
      const gm = this.auraGlow.material as THREE.SpriteMaterial;
      gm.opacity = 0.1 + ap * 0.08;
      this.auraGlow.scale.setScalar(1.15 + Math.sin(time * 2.6) * 0.12);
    }
  }

  dispose(): void {
    this.root.removeFromParent();
  }
}
