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
import { getArmorMats, getRaceMats, type ArmorMats } from '../core/materials';
import { raceById, type RaceId } from '../../shared/races';
import { RACE_VISUALS } from './raceLook';
import { FACE, FACE_UV, handUV, lipCurves } from '../core/heroTex';
import { getTextures } from '../core/textures';
import type { FashionDef } from '../../shared/fashion';
import { classLookFor, type ClassLook, type WeaponKind } from './classLook';
import {
  HERO_SWORD, buildFallbackSwordMeshes, getSwordFallbackMats, loadHeroSwordGLB, makeSwordMesh, type SwordMaterialSet
} from './heroSword';
import { SWORD_BY_ID, swordElement } from '../../shared/swordCollection';
import { SWORD_GRIP_Y, collectionSwordFallbackMats, type CollectionSwordMaterialSet } from './swordBuilder';
import { swordGlowFreq, updateSwordGlowTime } from './swordGlow';
import {
  collectionSwordFallbackParts, loadCollectionSwordGLB, makeCollectionSwordMesh, materialsFromParts
} from './swordCollection';
import { poseBlendK, BLEND_OUT, SWING_SHAPES } from '../../shared/anim';
import { ARMOR_BY_ID, ARMOR_PIECE_SLOT, FALLBACK_SUIT_ID, GEAR_LOOK_SLOTS, suitIdForSet, type ArmorDef, type ArmorPiece, type GearLookSlot } from '../../shared/armorSets';
import { armorCachedParts, armorFallbackParts, loadArmorGLB, makeArmorMesh, type ArmorMeshPart } from './armorSets';
import { HERO_RUN_MPS } from '../../shared/movement';

export type HeroDetail = 'high' | 'medium' | 'low';
export const HERO_DETAILS: readonly HeroDetail[] = ['low', 'medium', 'high'];
/** Views the showcase stage can show: turntable, full body front, full body back, face close-up. */
export const HERO_SHOWCASE_VIEWS = ['turn', 'front', 'back', 'face'] as const;
export type HeroView = (typeof HERO_SHOWCASE_VIEWS)[number];
/** Rim light intensity per hero detail preset (the light itself follows the camera in the game loop). */
export const HERO_RIM_INTENSITY: Record<HeroDetail, number> = { low: 0.65, medium: 0.9, high: 1.2 };
/** Warm camera-side beauty fill in the world (low ambient: the fill does the face modelling the sky used to wash out). */
export const HERO_FILL_INTENSITY: Record<HeroDetail, number> = { low: 0.34, medium: 0.46, high: 0.58 };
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
  high: { seg: 1.0, rbox: 1, rivets: true, fingerSegs: 3, hair: 1.0, headW: 56, headH: 40, capeW: 14, capeH: 22, shieldSeg: 32, shieldTube: 8 },
  medium: { seg: 0.76, rbox: 1, rivets: true, fingerSegs: 3, hair: 0.68, headW: 42, headH: 30, capeW: 12, capeH: 16, shieldSeg: 24, shieldTube: 6 },
  low: { seg: 0.52, rbox: 1, rivets: false, fingerSegs: 2, hair: 0.42, headW: 30, headH: 22, capeW: 9, capeH: 11, shieldSeg: 16, shieldTube: 5 }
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
  /** Add a part through an arbitrary matrix (used by the hands, which are built in their own frame). */
  addM(geo: THREE.BufferGeometry, mat: THREE.Material, mtx: THREE.Matrix4, tint?: THREE.Color): void {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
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
      if ((mat as THREE.MeshStandardMaterial).vertexColors === true) {
        for (const it of list) {
          const n = it.g.attributes.position.count; const arr = new Float32Array(n * 3); const c = it.tint ?? (mat === this.armorMat ? this.pal.gold : new THREE.Color(0xffffff));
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

// ---------------------------------------------------------------- sculpted head, eyes and hair cards
// Head sculpt: an ellipsoid shaped into a human face. Every feature is a function of the base point (x = left/right,
// y = up, z = forward, metres in headCore space); the painted face atlas uses the same coordinates.
const HR = { x: 0.145, y: 0.204, z: 0.19 };
const sm = (a: number, b: number, v: number): number => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const g1x = (x: number, y: number, cx: number, cy: number, sx: number, sy: number): number => Math.exp(-(((x - cx) / sx) ** 2 + ((y - cy) / sy) ** 2));
export function headSculpt(nx: number, ny: number, nz: number): [number, number, number] {
  const len = Math.hypot(nx / HR.x, ny / HR.y, nz / HR.z) || 1;
  let x = nx / len, y = ny / len, z = nz / len;
  const F = sm(0.0, 0.42, nz); // front mask
  // Skull: forehead slopes back, temples flatten a little, the lower face tapers to the jaw and chin.
  z -= 0.012 * F * sm(0.09, 0.19, y);
  x *= 1 - 0.05 * sm(0.72, 1.0, Math.abs(nx)) * (1 - sm(0.35, 0.8, ny));
  const jt = sm(0.015, -0.185, y);
  x *= 1 - 0.26 * jt * jt;
  // Jaw corners (gonion): a soft, rounded frame for the lower face (no hard square corner).
  for (const s of [-1, 1]) x += s * 0.0040 * g1x(x, y, s * 0.084, -0.108, 0.040, 0.042) * F;
  // The lower face fills forward: the jaw runs down to a real chin instead of following the ellipsoid underneath.
  const jawFill = 0.058 * Math.pow(sm(-0.085, -0.19, y), 1.15);
  z += F * jawFill;
  // Shorten the lower face a little: the chin sits higher, so the face is not long or horsey.
  if (y < -0.150) y = -0.150 + (y + 0.150) * 0.82;
  let dz = 0;
  const g = (cx: number, cy: number, sx: number, sy: number): number => Math.exp(-(((x - cx) / sx) ** 2 + ((y - cy) / sy) ** 2));
  // Cheeks: broad, soft cheekbones and apples that roll into the cheek hollows (wide low bumps, no hard edge).
  dz += 0.0042 * (g(0.088, 0.008, 0.044, 0.032) + g(-0.088, 0.008, 0.044, 0.032));
  dz += 0.0052 * (g(0.064, -0.024, 0.038, 0.032) + g(-0.064, -0.024, 0.038, 0.032));
  dz -= 0.0022 * (g(0.090, -0.052, 0.040, 0.030) + g(-0.090, -0.052, 0.040, 0.030));
  // Temples: a gentle hollow beside the brow, so the brow reads without a ridge line.
  dz -= 0.0022 * (g(0.108, 0.036, 0.028, 0.032) + g(-0.108, 0.036, 0.028, 0.032));
  // Nasolabial fold: a soft, wide groove from each nose wing down to the mouth corner, with the cheek roll above it.
  for (const s of [-1, 1]) {
    const ax = s * 0.030, ay = -0.056, bx = s * 0.054, by = -0.103;
    const vx = bx - ax, vy = by - ay; const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy)));
    const dd = Math.hypot(x - ax - vx * t, y - ay - vy * t);
    dz -= 0.0020 * Math.exp(-((dd / 0.011) ** 2)) * sm(0.30, 0.9, t);
    dz += 0.0016 * Math.exp(-(((dd - 0.014) / 0.010) ** 2)) * sm(0.25, 0.8, t);
  }
  // Eye sockets: a deep soft bowl, deeper toward the nose.
  for (const s of [-1, 1]) {
    dz -= 0.028 * g(s * FACE.eyeX, FACE.eyeY + 0.001, 0.040, 0.030);
    dz -= 0.0045 * g(s * 0.034, FACE.eyeY + 0.004, 0.024, 0.052);
  }
  // Brow ridge and glabella: a soft brow shelf, no separate bumps.
  dz += 0.0080 * (g(0.056, 0.086, 0.054, 0.019) + g(-0.056, 0.086, 0.054, 0.019));
  dz += 0.0038 * g(0, 0.090, 0.026, 0.018);
  // Nose: rounded root, a soft wide bridge (the sides blend into the cheeks), a rounded tip and full soft wings.
  dz += 0.0032 * g(0, 0.050, 0.016, 0.020);
  dz += 0.0036 * g(0, -0.004, 0.022, 0.034) + 0.0062 * g(0, -0.026, 0.021, 0.027);
  dz += 0.0150 * g(0, -0.040, 0.024, 0.021);
  dz += 0.0120 * (g(0.0205, -0.0525, 0.0135, 0.014) + g(-0.0205, -0.0525, 0.0135, 0.014));
  // Soft alar crease beside each wing, a gentle nostril dent and the soft underside of the tip.
  dz -= 0.0020 * (g(0.0272, -0.0505, 0.0048, 0.0075) + g(-0.0272, -0.0505, 0.0048, 0.0075));
  dz -= 0.0046 * (g(0.0098, -0.062, 0.0058, 0.0046) + g(-0.0098, -0.062, 0.0058, 0.0046));
  dz -= 0.0054 * g(0, -0.067, 0.017, 0.0065);
  dz -= 0.0028 * g(0, 0.062, 0.016, 0.010);
  // Muzzle, sculpted lips (same curves as the painted lips) and a rounded chin.
  dz += 0.0055 * g(0, -0.106, 0.064, 0.046);
  const lp = lipCurves(x);
  const inX = sm(FACE.lipHalf + 0.006, FACE.lipHalf - 0.012, Math.abs(x));
  const upM = inX * sm(lp.top + 0.005, lp.top - 0.003, y) * sm(lp.yl - 0.004, lp.yl + 0.002, y);
  const loM = inX * sm(lp.bot - 0.006, lp.bot + 0.003, y) * sm(lp.yl + 0.005, lp.yl - 0.002, y);
  dz += (0.0078 * upM + 0.0098 * loM) * (0.35 + 0.65 * Math.pow(1 - Math.min(1, Math.abs(x) / FACE.lipHalf) ** 2, 0.6));
  dz -= 0.0046 * inX * Math.exp(-(((y - lp.yl) / 0.0042) ** 2));
  dz -= 0.0018 * (g(0.047, -0.1105, 0.009, 0.009) + g(-0.047, -0.1105, 0.009, 0.009));
  // Philtrum: a soft groove between two faint ridges from the nose base to the upper lip.
  dz -= 0.0020 * g(0, -0.090, 0.0050, 0.011);
  dz += 0.0008 * (g(0.0078, -0.089, 0.0032, 0.011) + g(-0.0078, -0.089, 0.0032, 0.011));
  // Labiomental crease, rounded chin ball and a soft chin dimple.
  dz -= 0.0038 * g(0, -0.152, 0.040, 0.011);
  dz += 0.0105 * g(0, -0.176, 0.042, 0.026);
  dz -= 0.0022 * g(0, -0.166, 0.0085, 0.010);
  dz += 0.0016 * (g(0.015, -0.174, 0.012, 0.014) + g(-0.015, -0.174, 0.012, 0.014));
  z += F * dz;
  return [x, y, z];
}

const place = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): THREE.BufferGeometry =>
  g.clone().applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)));

// Eyelid margins in eyeball-relative angles (a = azimuth around the eye, negative toward the inner corner).
const LID_A = 1.24, LID_R = FACE.eyeR + 0.0036, LID_Z = 0.95, LID_PIVOT_Y = FACE.eyeY, LID_PIVOT_Z = FACE.eyeZ;
// Eye shape presets: the realistic eye (other class looks) and the big anime eye of the skater starter hero. Both
// keep the same eye centre so the painted face atlas and the blink pivot stay aligned.
type EyeCfg = { eyeX: number; eyeY: number; eyeZ: number; eyeR: number; lidA: number; lidUp: number; lidLow: number; tilt: number; irisR: number };
const EYE_REAL: EyeCfg = { eyeX: FACE.eyeX, eyeY: FACE.eyeY, eyeZ: FACE.eyeZ, eyeR: FACE.eyeR, lidA: LID_A, lidUp: 0.30, lidLow: 0.37, tilt: 0.0714, irisR: 0.0116 };
const EYE_ANIME: EyeCfg = { eyeX: FACE.eyeX, eyeY: FACE.eyeY, eyeZ: FACE.eyeZ, eyeR: 0.036, lidA: 1.4, lidUp: 0.62, lidLow: 0.52, tilt: 0.022, irisR: 0.0215 };
const lidMargin = (a: number, upper: boolean, F: EyeCfg = EYE_REAL): number => {
  const bc = 0.01 + F.tilt * a; // inner corner low, outer corner a little higher (heroic tilt)
  const k = 1 - Math.min(1, (a / F.lidA) ** 2);
  return upper ? bc + F.lidUp * k : bc - F.lidLow * k;
};
// Spherical lid band around one eyeball: wraps the eye from its margin up (upper) or down (lower) under the skin.
function makeLidBand(cx: number, side: number, upper: boolean, segsA: number, segsB: number, F: EyeCfg = EYE_REAL): THREE.BufferGeometry {
  const far = upper ? 1.58 : -1.22;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const LR = F.eyeR + 0.0036;
  for (let i = 0; i <= segsA; i++) {
    const ap = -F.lidA + 2 * F.lidA * (i / segsA); const a = ap * side;
    const b0 = lidMargin(ap, upper, F);
    for (let j = 0; j <= segsB; j++) {
      const s = j / segsB;
      const b = b0 + (far - b0) * Math.pow(s, 0.85);
      let roll = 1 + 0.05 * (1 - Math.min(1, s / 0.16)); // slightly thicker rolled lid edge
      // Upper lid crease (supratarsal fold): a groove a few millimetres above the margin, riding the lid on each blink.
      if (upper) roll -= 0.075 * Math.exp(-(((s - 0.13) / 0.045) ** 2));
      else roll += 0.022 * Math.exp(-(((s - 0.16) / 0.07) ** 2));
      const st = Math.sin(b), ct = Math.cos(b);
      const px = cx + LR * roll * ct * Math.sin(a), py = F.eyeY + LR * roll * st, pz = F.eyeZ + LR * roll * LID_Z * ct * Math.cos(a);
      pos.push(px, py, pz); uv.push(0.5 + px / (2 * FACE_UV.hw), 0.5 + py / (2 * FACE_UV.hh));
    }
  }
  for (let i = 0; i < segsA; i++) for (let j = 0; j < segsB; j++) {
    const a0 = i * (segsB + 1) + j, b0 = (i + 1) * (segsB + 1) + j;
    const rev = side < 0 ? upper : !upper;
    if (!rev) idx.push(a0, b0, a0 + 1, b0, b0 + 1, a0 + 1); else idx.push(a0, a0 + 1, b0, b0, a0 + 1, b0 + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
// Spherical cap for the iris: sits on the eyeball surface (no floating disc) with radial UVs for the iris shader.
function makeIrisCap(r: number, zs: number, theta: number, segs: number, rings: number): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let j = 0; j <= rings; j++) {
    const th = theta * (j / rings), st = Math.sin(th), ct = Math.cos(th);
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      pos.push(r * st * Math.cos(a), r * st * Math.sin(a), r * zs * ct);
      uv.push(0.5 + 0.5 * (j / rings) * Math.cos(a), 0.5 + 0.5 * (j / rings) * Math.sin(a));
    }
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < segs; i++) {
    const a = j * (segs + 1) + i, b = a + segs + 1;
    idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

const headCache = new Map<string, THREE.BufferGeometry>();
// Face mesh geometry: the sculpted head (planar atlas UVs) plus the static lower lids, merged into one mesh.
function makeHeadGeo(ws: number, hs: number, lidSegsA: number, lidSegsB: number, F: EyeCfg = EYE_REAL): THREE.BufferGeometry {
  const key = `${ws}_${hs}_${lidSegsA}_${lidSegsB}_${F.eyeR}`; const hit = headCache.get(key); if (hit) return hit;
  const src = new THREE.SphereGeometry(1, ws, hs);
  const sp = src.attributes.position;
  const pos = new Float32Array(sp.count * 3), uv = new Float32Array(sp.count * 2);
  for (let i = 0; i < sp.count; i++) {
    const [x, y, z] = headSculpt(sp.getX(i), sp.getY(i), sp.getZ(i));
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    uv[i * 2] = 0.5 + x / (2 * FACE_UV.hw); uv[i * 2 + 1] = 0.5 + y / (2 * FACE_UV.hh);
  }
  // Fairing pass: average each vertex with its index neighbours (seam copies share one position) so the sculpted forms
  // blend into one smooth surface instead of faceted planes. Runs before the normals are computed.
  {
    const idx = src.index!; const key = new Map<string, number>(); const ids = new Int32Array(sp.count); const uniq: number[] = [];
    for (let i = 0; i < sp.count; i++) {
      const k = `${Math.round(pos[i * 3] * 1e5)},${Math.round(pos[i * 3 + 1] * 1e5)},${Math.round(pos[i * 3 + 2] * 1e5)}`;
      let id = key.get(k); if (id === undefined) { id = uniq.length; key.set(k, id); uniq.push(i); }
      ids[i] = id;
    }
    const adj: Set<number>[] = uniq.map(() => new Set<number>());
    for (let t = 0; t < idx.count; t += 3) {
      const a = ids[idx.getX(t)], b = ids[idx.getX(t + 1)], c = ids[idx.getX(t + 2)];
      adj[a].add(b); adj[a].add(c); adj[b].add(a); adj[b].add(c); adj[c].add(a); adj[c].add(b);
    }
    const ux = new Float32Array(uniq.length), uy = new Float32Array(uniq.length), uz = new Float32Array(uniq.length);
    for (let u = 0; u < uniq.length; u++) { const i = uniq[u]; ux[u] = pos[i * 3]; uy[u] = pos[i * 3 + 1]; uz[u] = pos[i * 3 + 2]; }
    for (let pass = 0; pass < 2; pass++) {
      const tx = ux.slice(), ty = uy.slice(), tz = uz.slice();
      for (let u = 0; u < uniq.length; u++) {
        const nb = adj[u]; if (!nb.size) continue; let ax = 0, ay = 0, az = 0;
        nb.forEach((v) => { ax += ux[v]; ay += uy[v]; az += uz[v]; });
        ax /= nb.size; ay /= nb.size; az /= nb.size;
        const lam = 0.36;
        tx[u] = ux[u] + (ax - ux[u]) * lam; ty[u] = uy[u] + (ay - uy[u]) * lam; tz[u] = uz[u] + (az - uz[u]) * lam;
      }
      ux.set(tx); uy.set(ty); uz.set(tz);
    }
    for (let i = 0; i < sp.count; i++) { const u = ids[i]; pos[i * 3] = ux[u]; pos[i * 3 + 1] = uy[u]; pos[i * 3 + 2] = uz[u]; }
  }
  const head = new THREE.BufferGeometry();
  head.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  head.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  head.setIndex(src.index!.clone());
  head.computeVertexNormals();
  const parts = [head, makeLidBand(-F.eyeX, -1, false, lidSegsA, lidSegsB, F), makeLidBand(F.eyeX, 1, false, lidSegsA, lidSegsB, F)];
  src.dispose();
  const merged = mergeGeometries(parts, false)!;
  headCache.set(key, merged);
  return merged;
}

// Hairline on the scalp: high across the forehead, down at the temples, sideburn in front of the ear, low at the nape.
function hairlineNy(a: number): number {
  const w = ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const t = (w > Math.PI ? Math.PI * 2 - w : w) / Math.PI;
  return 0.60 - 0.07 * sm(0.10, 0.26, t) - 0.16 * sm(0.22, 0.38, t) - 0.30 * sm(0.38, 0.50, t) - 0.58 * sm(0.50, 0.72, t) + 0.06 * sm(0.80, 1.0, t);
}
// Scalp under-layer / strand shell: follows the skull from the hairline to the crown (azimuth 0 = front).
function makeScalpGeo(segsA: number, rings: number, lift: number, uRep: number, aOffset: number, nyBias = 0): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= segsA; i++) {
    const a = (i / segsA) * Math.PI * 2 + aOffset;
    const ny0 = Math.min(0.92, hairlineNy(a) + nyBias);
    for (let j = 0; j <= rings; j++) {
      const t = j / rings;
      const ny = ny0 + (0.988 - ny0) * (1 - Math.pow(1 - t, 1.6));
      const c = Math.sqrt(Math.max(0, 1 - ny * ny));
      const k = 1 + lift / 0.19;
      pos.push(c * Math.sin(a) * HR.x * k, ny * HR.y * k, c * Math.cos(a) * HR.z * k);
      uv.push((i / segsA) * uRep, t);
    }
  }
  for (let i = 0; i < segsA; i++) for (let j = 0; j < rings; j++) {
    const a0 = i * (rings + 1) + j, b0 = (i + 1) * (rings + 1) + j;
    idx.push(a0, b0, a0 + 1, b0, b0 + 1, a0 + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
// Hair flow card: starts on the skull, sweeps along it and drapes toward gravity. Tapered, cupped, root at v = 1.
function flowCard(p0: [number, number, number], d0: [number, number, number], len: number, w0: number, w1: number, lift0: number, lift1: number, grav: number, curl: number, segs: number, seed: number, cols = 3): THREE.BufferGeometry {
  const radial = (v: THREE.Vector3): THREE.Vector3 => new THREE.Vector3(v.x / HR.x, v.y / HR.y, v.z / HR.z);
  const outN = (v: THREE.Vector3): THREE.Vector3 => radial(v).normalize();
  const n0 = new THREE.Vector3(p0[0], p0[1], p0[2]).normalize();
  const k0 = 1 + lift0 / 0.19;
  let p = new THREE.Vector3(n0.x * HR.x * k0, n0.y * HR.y * k0, n0.z * HR.z * k0);
  let nrm = outN(n0);
  let d = new THREE.Vector3(d0[0], d0[1], d0[2]);
  d.addScaledVector(nrm, -d.dot(nrm));
  if (d.lengthSq() < 1e-6) d.set(0, -1, 0); d.normalize();
  const down = new THREE.Vector3(0, -1, 0);
  const ds = len / segs;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const b = new THREE.Vector3(), dir = new THREE.Vector3();
  for (let j = 0; j <= segs; j++) {
    const s = j / segs;
    if (j > 0) {
      const g = Math.min(1, grav * Math.pow(s, 1.35));
      dir.copy(d).multiplyScalar(1 - g).addScaledVector(down, g);
      b.crossVectors(nrm, dir).normalize();
      if (curl !== 0) dir.addScaledVector(b, curl * s);
      dir.normalize();
      p.addScaledVector(dir, ds);
      nrm = outN(p);
      // Bend the flow to stay tangent to the skull, so the lock wraps around the head instead of shooting off it.
      dir.addScaledVector(nrm, -dir.dot(nrm));
      if (dir.lengthSq() > 1e-6) dir.normalize();
      const q = radial(p); const rq = q.length();
      const lift = lift0 + (lift1 - lift0) * s;
      const target = 1 + lift / 0.19;
      if (rq < target) p.multiplyScalar(target / Math.max(1e-4, rq));
      d.copy(dir);
    }
    const g = Math.min(1, grav * Math.pow(Math.min(1, s + 0.06), 1.35));
    dir.copy(d).multiplyScalar(1 - g).addScaledVector(down, g).normalize();
    b.crossVectors(nrm, dir).normalize();
    const w = w0 + (Math.max(w1, w0 * 0.46) - w0) * Math.pow(s, 1.1);
    const wave = Math.sin(s * len * 34 + seed * 2.3) * 0.006 * s;
    for (let c = 0; c < cols; c++) {
      const off = (c / (cols - 1) - 0.5) * w;
      const cup = cols > 2 && c === 1 ? 0.0045 : 0;
      pos.push(p.x + b.x * off + nrm.x * (wave + cup), p.y + b.y * off + nrm.y * (wave + cup), p.z + b.z * off + nrm.z * (wave + cup));
      uv.push(c / (cols - 1), 1 - s);
    }
  }
  for (let j = 0; j < segs; j++) for (let c = 0; c < cols - 1; c++) {
    const a = j * cols + c, bb = a + cols;
    idx.push(a, bb, a + 1, bb, bb + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}


// ---------------------------------------------------------------- hands (sculpted, posed around a grip pole)
// Hand-local frame: +X = thumb side, +Y = fingers, +Z = back of the hand; the palm faces -Z (left-hand chirality,
// so the -X arm uses the mirrored copy). The fist wraps a pole along X through (y 0.062, z -0.036), radius 0.035,
// seated in the palm hollow so the shaft sits in the hand and the fingers close round its far side.
const HAND_GRIP = { cy: 0.056, cz: -0.034, y: 0.062 };
// Blade-hand grip: the same pole, but 2.1 cm further out of the palm so a sword handle (leather radius 0.030, binding
// rings 0.0335) rests against the palm hollow instead of passing through the palm. The fist fingers wrap this pole.
const BLADE_GRIP = { cy: 0.056, cz: -0.055, y: 0.062 };
// Radius of the grip surface the closed fingers wrap (physical hand-local units): fingers lie on the outside of the
// leather grip and its bronze binding rings.
const GRIP_WRAP = 0.035;
// Forearm/cuff distal axis (forearm space): the hand wrist axis follows it so the wrist stays straight and the cuff seam closes.
const WRIST_AXIS = new THREE.Vector3(0, -0.108, 0.088).normalize();
// Open off-hand curl: a relaxed half-curled hanging hand (as in a real relaxed hand, not a flat paddle), so the
// fingertips tuck toward the thigh and never dangle below the hand as a straight thin strip.
const RELAX_TILT = 0.30, RELAX_CURL = 0.42;
// Finger layout: x = root across the palm, y = knuckle line height (the middle knuckle is highest, the little finger
// lowest, like a real hand), splay = outward fan at the knuckle, rc = curl radius of the relaxed hand (a tighter radius
// curls the finger more; the little finger curls most).
const HAND_FINGERS: { x: number; y: number; splay: number; rc: number; l: [number, number, number]; r: [number, number, number] }[] = [
  { x: 0.031, y: 0.084, splay: -0.09, rc: 0.074, l: [0.040, 0.026, 0.022], r: [0.0096, 0.0088, 0.0080] },
  { x: 0.011, y: 0.088, splay: -0.02, rc: 0.080, l: [0.043, 0.028, 0.023], r: [0.0098, 0.0090, 0.0082] },
  { x: -0.010, y: 0.086, splay: 0.06, rc: 0.071, l: [0.041, 0.026, 0.022], r: [0.0093, 0.0085, 0.0077] },
  { x: -0.029, y: 0.079, splay: 0.14, rc: 0.060, l: [0.034, 0.021, 0.019], r: [0.0084, 0.0076, 0.0068] }
];
// Hand pose in forearm-local space: the +X fist bends forward at the wrist and wraps the grip pole; the -X
// fist is the mirror image. Every class weapon is seated from this pose, and the shield grip bar from the left one.
export interface HandFrame {
  O: THREE.Vector3; ex: THREE.Vector3; ey: THREE.Vector3; ez: THREE.Vector3; A: THREE.Vector3;
  pole: THREE.Vector3; socket: THREE.Vector3; euler: THREE.Euler; quat: THREE.Quaternion;
}
const mirrorFrame = (f: HandFrame): HandFrame => {
  const mir = (v: THREE.Vector3): THREE.Vector3 => new THREE.Vector3(-v.x, v.y, v.z);
  const m = new THREE.Matrix4().makeScale(-1, 1, 1);
  const mirQ = (q: THREE.Quaternion): THREE.Quaternion => new THREE.Quaternion().setFromRotationMatrix(
    m.clone().multiply(new THREE.Matrix4().makeRotationFromQuaternion(q)).multiply(m));
  return { O: mir(f.O), ex: mir(f.ex), ey: mir(f.ey), ez: mir(f.ez), A: mir(f.A), pole: mir(f.pole), socket: mir(f.socket), euler: f.euler, quat: mirQ(f.quat) };
};
/** Builds a hand frame from a forearm-space basis: ex = thumb side, ey = fingers (wrist to knuckles), ez = back of hand. */
const frameFromBasis = (O: THREE.Vector3, ex0: THREE.Vector3, ey0: THREE.Vector3): HandFrame => {
  const ex = ex0.clone().normalize();
  const ey = ey0.clone().addScaledVector(ex, -ey0.dot(ex)).normalize();
  const ez = new THREE.Vector3().crossVectors(ex, ey).normalize();
  const A = ex.clone().negate();                               // grip axis, toward the guard (down the handle)
  const pole = O.clone().addScaledVector(ey, HAND_GRIP.cy).addScaledVector(ez, HAND_GRIP.cz);
  // The weapon socket turns the weapon's +Y onto A (the handle runs through the fist) and its +X edge onto the back of the hand.
  const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(ez, A, new THREE.Vector3().crossVectors(ez, A).normalize()));
  return { O, ex, ey, ez, A, pole, socket: pole.clone().addScaledVector(A, -HAND_GRIP.y), euler: new THREE.Euler().setFromQuaternion(quat), quat };
};
/** Orthonormal grip frame from the hilt axis H and the hand-up vector (wrist axis): ex = H (thumb and index side
 * toward the guard), ey = hand-up perpendicular to H (fingers, wrist to knuckles), ez = back of the hand. The palm
 * faces -ez, so the grip pole (ey*cy + ez*cz, cz < 0) sits in the palm hollow and the palm normal points at the shaft. */
const gripFrameFromAxis = (O: THREE.Vector3, H: THREE.Vector3, handUp: THREE.Vector3, grip = HAND_GRIP): HandFrame => {
  const ex = H.clone().normalize();
  const ey = handUp.clone().addScaledVector(ex, -handUp.dot(ex)).normalize();
  const ez = new THREE.Vector3().crossVectors(ex, ey).normalize();
  const A = ex.clone();                               // blade axis (weapon +Y) along the hilt, toward the guard
  const pole = O.clone().addScaledVector(ey, grip.cy).addScaledVector(ez, grip.cz);
  const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(ez, A, new THREE.Vector3().crossVectors(ez, A).normalize()));
  return { O, ex, ey, ez, A, pole, socket: pole.clone().addScaledVector(A, -grip.y), euler: new THREE.Euler().setFromQuaternion(quat), quat };
};
const O_R = new THREE.Vector3(0.01, -0.40, 0.10), O_L = new THREE.Vector3(-0.01, -0.40, 0.10);
// Grip carry frame (forearm space, arm hanging along -Y, forward +Z, outward +X): thumb side up the handle, fingers wrap
// forward round the handle, back of the hand outward. This is the natural hammer grip for staffs, bows and the sword base.
const gripFrame = frameFromBasis(O_R, new THREE.Vector3(0.30, 0.955, -0.18), new THREE.Vector3(0.185, 0.278, 0.944));
// Upright carry frame for the Magician staffs and the bows: the grip axis is the forearm line (+Y) with the fingers
// forward (+Z), so when the forearm stands vertical the staff shaft or bow limbs run straight up through the closed
// fist, with the thumb up the shaft instead of the hand cocked out to the side.
const UPRIGHT_HAND_R = frameFromBasis(O_R, new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1));
const UPRIGHT_KINDS: readonly WeaponKind[] = ['crook', 'fork', 'sunstaff', 'longbow', 'eaglebow', 'grovebow'];
// Greatsword hilt axis in forearm space: aimed up along the forearm (the arm hangs down, so the blade stands upright at
// the right hip, leaning only slightly out and forward). The fingers wrap the vertical hilt with the palm toward the
// thigh; the crossguard sits just above the fist because weaponMount grips under the guard and the hilt below the fist
// is short, with the pommel touching the bottom of the fist.
const BLADE_AXIS = new THREE.Vector3(0.2673, 0.9557, 0.1232).normalize();
// Fingers point forward from the wrist (forearm space at rest) when the hand closes round the upright hilt.
const BLADE_FINGERS = new THREE.Vector3(0.0586, -0.1437, 0.9879).normalize();
// The sword hand sits a little forward of the cuff mouth along the fingers, so the hilt clears the gauntlet rim and the wrist stub still reaches into the cuff.
const BLADE_R = gripFrameFromAxis(O_R.clone().addScaledVector(BLADE_FINGERS, 0.028), BLADE_AXIS, BLADE_FINGERS, BLADE_GRIP);
const BLADE_L = mirrorFrame(BLADE_R);
// Relaxed off-hand (mirrored mesh on the -X arm): fingers hang mostly down beside the thigh with a slight forward
// angle, palm faces the inner thigh (+X forearm space), thumb forward, back of the hand outward.
const RELAX_L = (() => {
  const ez = new THREE.Vector3(-1, 0, 0);                 // back of hand outward (-X); palm normal = +X (inner thigh)
  const ey = new THREE.Vector3(0, -0.99, 0.14).normalize();
  const ex = new THREE.Vector3().crossVectors(ey, ez).normalize();
  return frameFromBasis(O_L, ex, ey);
})();
export const HAND_FRAME: { R: HandFrame; L: HandFrame } = { R: gripFrame, L: RELAX_L };
const BLADE_KINDS: readonly WeaponKind[] = ['vow', 'twin', 'sunblade'];
/** Hand frame for a weapon kind and arm side: the cocked blade frame for swords, the base carry frame otherwise. */
export function handFrameFor(kind: WeaponKind, side: 'R' | 'L' = 'R'): HandFrame {
  if (UPRIGHT_KINDS.includes(kind)) return side === 'L' ? HAND_FRAME.L : UPRIGHT_HAND_R;
  if (!BLADE_KINDS.includes(kind)) return side === 'L' ? HAND_FRAME.L : HAND_FRAME.R;
  return side === 'L' ? BLADE_L : BLADE_R;
}
// Rest arm pose of the weapon arm: the sword arm hangs naturally beside the right hip (elbow just behind the shoulder
// line, slight elbow bend, hand slightly forward of the hip), so the upright hilt sits at the outer hip and the blade
// stands clear of the face, chest and legs; the staff and bow arm hangs straighter.
const BLADE_REST = { ax: 0.19, az: 0.14, fx: -0.3 };
// Sunblade: same natural arm, a touch more outward so its wide sun-disc guard clears the thigh.
const SUNBLADE_REST = { ax: 0.17, az: 0.19, fx: -0.3 };
const RANGED_REST = { ax: -0.06, az: 0.18, fx: -0.16 };
// Upright carry arms: the shoulder hangs just forward; update() solves the shoulder-out and elbow angles for staffs
// and bows so the forearm stays vertical and the shaft or bow stands upright in the fist in every pose. The bow
// shoulder sits a little further forward so the long lower limb clears the floor with the grip at the middle.
const STAFF_REST = { ax: -0.06, az: 0, fx: 0 };
const BOW_REST = { ax: -0.45, az: 0, fx: 0 };
const BOW_KINDS: readonly WeaponKind[] = ['longbow', 'eaglebow', 'grovebow'];
/** Rest arm pose of the weapon arm for a weapon kind. */
export function restPoseFor(kind: WeaponKind, ranged: boolean): { ax: number; az: number; fx: number } {
  if (BOW_KINDS.includes(kind)) return BOW_REST;
  if (UPRIGHT_KINDS.includes(kind)) return STAFF_REST;
  if (ranged) return RANGED_REST;
  return kind === 'sunblade' ? SUNBLADE_REST : BLADE_REST;
}
// Ring tube along +Y with caps; UVs run round the finger tile (u around, v along).
function handTube(prof: { y: number; r: number; v: number }[], radial: number): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const n = prof.length;
  for (let i = 0; i < n; i++) for (let k = 0; k < radial; k++) {
    const a = (k / radial) * Math.PI * 2;
    pos.push(Math.cos(a) * prof[i].r, prof[i].y, Math.sin(a) * prof[i].r);
    const [uu, vv] = handUV('finger', k / radial, prof[i].v);
    uv.push(uu, vv);
  }
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < radial; k++) {
    const a = i * radial + k, b = i * radial + (k + 1) % radial, c = (i + 1) * radial + k, d = (i + 1) * radial + (k + 1) % radial;
    idx.push(a, c, b, b, c, d);
  }
  const c0 = pos.length / 3; pos.push(0, prof[0].y, 0); uv.push(...handUV('finger', 0.5, prof[0].v));
  for (let k = 0; k < radial; k++) idx.push(c0, (k + 1) % radial, k);
  const c1 = pos.length / 3; pos.push(0, prof[n - 1].y, 0); uv.push(...handUV('finger', 0.5, prof[n - 1].v));
  const base = (n - 1) * radial;
  for (let k = 0; k < radial; k++) idx.push(c1, base + (k + 1) % radial, base + k);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
// One phalanx: tapered, with a knuckle bulge at both joint ends and rounded caps (root at y = 0, tip at y = L).
function handBone(L: number, r0: number, r1: number, radial: number, rows: number): THREE.BufferGeometry {
  const prof: { y: number; r: number; v: number }[] = [
    { y: -r0 * 0.62, r: r0 * 0.30, v: 0.012 }, { y: -r0 * 0.44, r: r0 * 0.74, v: 0.03 }
  ];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const kn = Math.exp(-((t / 0.16) ** 2)) + Math.exp(-(((1 - t) / 0.16) ** 2));
    prof.push({ y: L * t, r: (r0 + (r1 - r0) * t) * (1 + 0.04 * kn), v: t });
  }
  prof.push({ y: L + r1 * 0.44, r: r1 * 0.74, v: 0.97 }, { y: L + r1 * 0.62, r: r1 * 0.30, v: 0.988 });
  return handTube(prof, radial);
}
// Fingernail: a small rounded, domed shell on the dorsal side of the fingertip, UV mapped to the nail tile.
function handNail(centre: THREE.Vector3, dir: THREE.Vector3, out: THREE.Vector3, len: number, wid: number): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const cols = 3, sRows = [-0.5, -0.20, 0.20, 0.5], sWide = [0.58, 0.96, 0.96, 0.62];
  for (let i = 0; i < sRows.length; i++) for (let j = 0; j < cols; j++) {
    const s = sRows[i], t = (j / (cols - 1) - 0.5) * sWide[i];
    const dome = 0.0005 + 0.0009 * (1 - (2 * t) ** 2) + 0.0006 * (1 - (2 * s) ** 2);
    pos.push(centre.x + dir.x * s * len + t * wid + out.x * dome, centre.y + dir.y * s * len + out.y * dome, centre.z + dir.z * s * len + out.z * dome);
    const [uu, vv] = handUV('nail', 0.5 + t, 0.08 + (s + 0.5) * 0.84);
    uv.push(uu, vv);
  }
  for (let i = 0; i < sRows.length - 1; i++) for (let j = 0; j < cols - 1; j++) {
    const a = i * cols + j, b = (i + 1) * cols + j, c = i * cols + j + 1, d = (i + 1) * cols + j + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
// Wrist, back of the hand and palm: a superellipse loft with tendons, knuckle ridges, ulnar wrist bump, thenar /
// hypothenar pads and a shallow palm cup. Planar UVs into the back tile (dorsal) and palm tile (palm side).
function handHull(radial: number): THREE.BufferGeometry {
  const rows: [number, number, number, number][] = [
    [-0.052, 0.0300, 0.0240, 0.000], [-0.026, 0.0310, 0.0240, 0.000], [-0.003, 0.0330, 0.0235, 0.001],
    [0.020, 0.0390, 0.0215, 0.002], [0.044, 0.0440, 0.0200, 0.000], [0.066, 0.0465, 0.0185, -0.002], [0.086, 0.0460, 0.0170, -0.004]
  ];
  const tx = [0.030, 0.010, -0.010, -0.028];
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let ri = 0; ri < rows.length; ri++) {
    const [y, hw, ht, cz] = rows[ri];
    for (let k = 0; k < radial; k++) {
      const a = (k / radial) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      let x = Math.sign(ca) * Math.pow(Math.abs(ca), 0.72) * hw;
      let z = Math.sign(sa) * Math.pow(Math.abs(sa), 0.72) * ht + cz;
      const dorsal = sm(-0.10, 0.40, sa), palm = 1 - dorsal;
      // Palm cup, thenar and hypothenar pads.
      z += 0.0075 * Math.exp(-(((y - 0.060) / 0.020) ** 2)) * Math.exp(-((x / 0.024) ** 2)) * palm;
      z -= 0.0060 * Math.exp(-(((x - 0.030) / 0.014) ** 2) - (((y - 0.026) / 0.020) ** 2)) * palm;
      z -= 0.0045 * Math.exp(-(((x + 0.030) / 0.013) ** 2) - (((y - 0.040) / 0.024) ** 2)) * palm;
      // Dorsal tendons and knuckle ridges.
      let td = 0, kn = 0;
      for (const fxp of tx) { td += Math.exp(-(((x - fxp) / 0.0065) ** 2)); kn += Math.exp(-(((x - fxp) / 0.009) ** 2)); }
      z += (0.0030 * td * sm(0.005, 0.055, y) + 0.0048 * kn * Math.exp(-(((y - 0.086) / 0.011) ** 2))) * dorsal;
      // Ulnar bump on the pinky side of the wrist.
      if (x < -0.018) x -= 0.0032 * Math.exp(-(((y + 0.018) / 0.018) ** 2)) * Math.exp(-(((z - 0.007) / 0.014) ** 2));
      pos.push(x, y, z);
      const back = sa >= 0;
      const [uu, vv] = handUV(back ? 'back' : 'palm', 0.5 + (back ? -1 : 1) * x / 0.135, (y + 0.052) / 0.142);
      uv.push(uu, vv);
    }
  }
  for (let r = 0; r < rows.length - 1; r++) for (let k = 0; k < radial; k++) {
    const a = r * radial + k, b = r * radial + (k + 1) % radial, c = (r + 1) * radial + k, d = (r + 1) * radial + (k + 1) % radial;
    idx.push(a, c, b, b, c, d);
  }
  const c0 = pos.length / 3; pos.push(0, -0.056, 0); uv.push(...handUV('back', 0.5, 0.02));
  for (let k = 0; k < radial; k++) idx.push(c0, (k + 1) % radial, k);
  const c1 = pos.length / 3; pos.push(0, 0.094, -0.004); uv.push(...handUV('back', 0.5, 0.99));
  const base = (rows.length - 1) * radial;
  for (let k = 0; k < radial; k++) idx.push(c1, base + (k + 1) % radial, base + k);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const handCache = new Map<string, THREE.BufferGeometry>();
/**
 * Full hand skin mesh in hand-local space: wrist, palm, back, four fingers (three phalanges each), thumb and nails.
 * relaxed=false is the weapon fist: the fingers wrap a tight circle round the grip pole (HAND_GRIP).
 * relaxed=true is the empty off-hand: the same bones and atlas, but the fingers follow a wider circle, so the hand
 * hangs half-curled with the thumb alongside the index instead of gripping air.
 */
function handGeo(relaxed = false, grip: { cy: number; cz: number } = HAND_GRIP, scale = 1): THREE.BufferGeometry {
  const radial = D.seg >= 0.9 ? 8 : D.seg >= 0.7 ? 6 : 5, rows = D.seg >= 0.9 ? 4 : D.seg >= 0.7 ? 3 : 2;
  const hRad = D.seg >= 0.9 ? 12 : D.seg >= 0.7 ? 10 : 8;
  const key = `${radial}_${rows}_${hRad}_${relaxed ? 'r' : 'f'}_${grip.cy.toFixed(4)}_${grip.cz.toFixed(4)}_${scale}`;
  const hit = handCache.get(key); if (hit) return hit;
  const V = THREE.Vector3;
  const parts: THREE.BufferGeometry[] = [handHull(hRad)];
  // Blade hands: the mesh is drawn at `scale` about the hand origin, so the pole (which is not scaled) maps to
  // (cy/scale, cz/scale) in mesh coordinates and the grip radius shrinks by the same factor.
  const blade = grip === BLADE_GRIP;
  const C0 = blade ? { y: grip.cy / scale, z: grip.cz / scale } : { y: grip.cy, z: grip.cz };
  const bend = (g: THREE.BufferGeometry, p: THREE.Vector3, dir: THREE.Vector3): THREE.BufferGeometry => g.applyMatrix4(new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromUnitVectors(new V(0, 1, 0), dir), new V(1, 1, 1)));
  // Fingers: the fist lays each phalanx on a circle round the grip pole (C0), root on the back side and curling
  // over the top to the far side so the shaft sits in the palm hollow. The open hand runs straight down the fingers
  // with only a small equal curl per joint toward the palm, so it rests open rather than clawed.
  for (const f of HAND_FINGERS) {
    const P0 = new V(f.x, f.y, 0.002);
    const finger: THREE.BufferGeometry[] = [];
    let J = P0.clone();
    if (relaxed) {
      for (let s = 0; s < 3; s++) {
        const L = f.l[s], r0 = f.r[s], r1 = f.r[s + 1] ?? f.r[s] * 0.9;
        const th = RELAX_TILT + RELAX_CURL * (s + 1);
        const dir = new V(0, Math.cos(th), -Math.sin(th));
        const J2 = J.clone().addScaledVector(dir, L);
        finger.push(bend(handBone(L, r0, r1, radial, rows), J, dir));
        if (s === 2) {
          const out = new V(0, Math.sin(th), Math.cos(th));
          finger.push(handNail(J.clone().addScaledVector(dir, L * 0.74).addScaledVector(out, r1 * 0.98), dir, out, L * 0.34, r1 * 1.1));
        }
        J = J2;
      }
    } else if (blade) {
      // Sword fist: the four fingers lie on the outside of the grip. The proximal phalanx bridges from its knuckle
      // root to the grip surface, then the middle and distal phalanges wrap a circle of radius (grip + finger radius)
      // round the pole, so each finger lies on the handle and curls to the palm side.
      const R = GRIP_WRAP / scale + f.r[1];
      const D = Math.hypot(P0.y - C0.y, P0.z - C0.z);
      let phi = Math.atan2(P0.y - C0.y, P0.z - C0.z);
      let s = 0;
      const rad = (t: number): number => R + (D - R) * Math.max(0, 1 - t / f.l[0]);
      for (let k = 0; k < 3; k++) {
        const L = f.l[k], r0 = f.r[k], r1 = f.r[k + 1] ?? f.r[k] * 0.9;
        const phi2 = phi + L / ((rad(s) + rad(s + L)) / 2);
        const rb = rad(s + L);
        const J2 = new V(f.x, C0.y + rb * Math.sin(phi2), C0.z + rb * Math.cos(phi2));
        const dir = J2.clone().sub(J).normalize();
        finger.push(bend(handBone(L, r0, r1, radial, rows), J, dir));
        if (k === 2) {
          const out = new V(0, Math.sin(phi2), Math.cos(phi2));
          finger.push(handNail(J.clone().addScaledVector(dir, L * 0.74).addScaledVector(out, r1 * 0.98), dir, out, L * 0.34, r1 * 1.1));
        }
        J = J2; phi = phi2; s += L;
      }
    } else {
      const Rc = Math.hypot(P0.y - C0.y, P0.z - C0.z);
      let phi = Math.atan2(P0.y - C0.y, P0.z - C0.z);
      for (let s = 0; s < 3; s++) {
        const L = f.l[s], r0 = f.r[s], r1 = f.r[s + 1] ?? f.r[s] * 0.9;
        const phi2 = phi + 2 * Math.asin(Math.min(0.98, L / (2 * Rc)));
        const J2 = new V(f.x, C0.y + Rc * Math.sin(phi2), C0.z + Rc * Math.cos(phi2));
        const dir = J2.clone().sub(J).normalize();
        finger.push(bend(handBone(L, r0, r1, radial, rows), J, dir));
        if (s === 2) {
          const out = new V(0, Math.sin(phi2), Math.cos(phi2));
          finger.push(handNail(J.clone().addScaledVector(dir, L * 0.74).addScaledVector(out, r1 * 0.98), dir, out, L * 0.34, r1 * 1.1));
        }
        J = J2; phi = phi2;
      }
    }
    // Fan the finger out from its own knuckle (turn about the palm normal through the root).
    if (Math.abs(f.splay) > 1e-4) {
      const piv = new THREE.Matrix4().makeTranslation(P0.x, P0.y, P0.z).multiply(new THREE.Matrix4().makeRotationZ(f.splay)).multiply(new THREE.Matrix4().makeTranslation(-P0.x, -P0.y, -P0.z));
      for (const g of finger) g.applyMatrix4(piv);
    }
    for (const g of finger) parts.push(g);
  }
  // Thumb: metacarpal stub from the heel of the palm, then two phalanges (three for the sword fist). Grip: the thumb
  // comes round the radial side by the index knuckle, then wraps across the grip and lies over the index and middle
  // fingers, its pad on the fingers and the nail facing out — a human sword hold, not a peg along the handle.
  // Open: rests alongside the index finger on the radial edge.
  const T0 = new V(0.028, 0.020, -0.006);
  const chain: [THREE.Vector3, THREE.Vector3, number, number, boolean][] = relaxed
    ? [
        [T0, new V(0.040, 0.034, -0.018), 0.0152, 0.0130, false],
        [new V(0.040, 0.034, -0.018), new V(0.048, 0.056, -0.022), 0.0128, 0.0112, false],
        [new V(0.048, 0.056, -0.022), new V(0.044, 0.082, -0.020), 0.0110, 0.0094, true]
      ]
    : blade ? [
        // Sword hold: the fingers wrap the hilt from the knuckles round the +Y side to the front (-Z). The thumb
        // wraps the other way: it leaves the thenar, swings out along the thumb side, goes round the wrist side of
        // the grip and across the front, so the pad presses on the index fingertip and the thumb opposes the fingers.
        // It stays on the palm/front side (z < 0 local) and never lies over the back of the hand.
        [T0, new V(0.050, 0.012, -0.024), 0.0155, 0.0142, false],
        [new V(0.050, 0.012, -0.024), new V(0.054, 0.006, -0.042), 0.0142, 0.0128, false],
        [new V(0.054, 0.006, -0.042), new V(0.053, 0.008, -0.067), 0.0128, 0.0118, false],
        [new V(0.053, 0.008, -0.067), new V(0.042, 0.023, -0.091), 0.0118, 0.0106, false],
        [new V(0.042, 0.023, -0.091), new V(0.036, 0.055, -0.098), 0.0106, 0.0084, true]
      ] : [
        [T0, new V(0.030, 0.056, -0.020), 0.0155, 0.0150, false],
        [new V(0.030, 0.056, -0.020), new V(0.048, 0.070, 0.006), 0.0150, 0.0122, false],
        [new V(0.048, 0.070, 0.006), new V(0.046, 0.084, 0.022), 0.0120, 0.0112, false],
        [new V(0.046, 0.084, 0.022), new V(0.028, 0.096, 0.012), 0.0110, 0.0098, false],
        [new V(0.028, 0.096, 0.012), new V(0.008, 0.100, 0.006), 0.0096, 0.0080, true]
      ];
  for (const [p0, p1, r0, r1, tip] of chain) {
    const dir = p1.clone().sub(p0); const L = dir.length(); dir.normalize();
    parts.push(bend(handBone(L, r0, r1, radial + 1, rows), p0, dir));
    if (tip) {
      const out = relaxed
        ? new V(0, Math.sin(RELAX_TILT + RELAX_CURL * 3), Math.cos(RELAX_TILT + RELAX_CURL * 3))
        : new V(0, p1.y - C0.y, p1.z - C0.z).normalize();
      parts.push(handNail(p0.clone().addScaledVector(dir, L * 0.72).addScaledVector(out, r1 * 0.98), dir, out, L * 0.34, r1 * 1.14));
    }
  }
  const geo = mergeGeometries(parts, false)!;
  handCache.set(key, geo);
  return geo;
}
/** Mirrored copy for the -X arm: x negated and triangle winding reversed, so the faces stay outward. */
function mirrorXGeo(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = src.clone();
  const p = g.attributes.position, n = g.attributes.normal, ix = g.index!;
  for (let i = 0; i < p.count; i++) { p.setX(i, -p.getX(i)); n.setX(i, -n.getX(i)); }
  const arr = ix.array as Uint16Array | Uint32Array;
  for (let i = 0; i < arr.length; i += 3) { const t = arr[i + 1]; arr[i + 1] = arr[i + 2]; arr[i + 2] = t; }
  p.needsUpdate = true; n.needsUpdate = true; ix.needsUpdate = true;
  return g;
}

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

/** Fine blade detail geometry, built once: edge bevel facets, bright edge lines and a raised centre fuller ridge.
 *  Every piece sits 1-6 mm proud of the two flat faces (z = +-0.049) of the 2.1 m blade in blade-local space, in the
 *  same two existing materials, so the outline, size and ice look do not change. */
let bladeDetail: { bevel: THREE.BufferGeometry; edge: THREE.BufferGeometry; fuller: THREE.BufferGeometry } | null = null;

/** Non-indexed ribbon strip on both faces along a 2D outline path. Each point is [x, y]; the strip runs from the
 *  outer edge at zOuter inward by `width` to zInner, with the inward direction taken toward the blade centre line. */
function bladeRibbon(path: number[][], width: number, zOuter: number, zInner: number, inset = 0): THREE.BufferGeometry {
  const pos: number[] = [];
  const n = path.length;
  const cx = 0.02;
  for (let i = 0; i < n - 1; i++) {
    const ax = path[i][0], ay = path[i][1], bx = path[i + 1][0], by = path[i + 1][1];
    let tx = bx - ax, ty = by - ay; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
    // Inward normal (toward the blade centre line x = cx).
    let nx = -ty, ny = tx; if (nx * (cx - ax) + ny * (0.8 - ay) < 0) { nx = -nx; ny = -ny; }
    for (const s of [-1, 1]) {
      const zO = s * zOuter, zI = s * zInner;
      const a0x = ax - nx * inset, a0y = ay - ny * inset, b0x = bx - nx * inset, b0y = by - ny * inset;
      const a1x = a0x + nx * width, a1y = a0y + ny * width, b1x = b0x + nx * width, b1y = b0y + ny * width;
      // Outward-facing winding for each face.
      if (s > 0) pos.push(a0x, a0y, zO, a1x, a1y, zI, b0x, b0y, zO, b0x, b0y, zO, a1x, a1y, zI, b1x, b1y, zI);
      else pos.push(a0x, a0y, zO, b0x, b0y, zO, a1x, a1y, zI, b0x, b0y, zO, b1x, b1y, zI, a1x, a1y, zI);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const uv = new Float32Array((pos.length / 3) * 2);
  for (let i = 0, k = 0; i < pos.length; i += 3, k += 2) { uv[k] = pos[i] * 0.5 + 0.5; uv[k + 1] = pos[i + 1] * 0.5; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

function makeBladeDetailGeos(): { bevel: THREE.BufferGeometry; edge: THREE.BufferGeometry; fuller: THREE.BufferGeometry } {
  // Cutting edge (belly) and spine paths of the blade outline.
  const belly: number[][] = [];
  for (let i = 0; i <= 9; i++) { const t = i / 9, u = 1 - t; belly.push([u * u * 0.07 + 2 * u * t * 0.125 + t * t * 0.118, u * u * 0 + 2 * u * t * 1.15 + t * t * 1.48]); }
  for (let i = 1; i <= 3; i++) { const t = i / 3; belly.push([0.118 + (0.062 - 0.118) * t, 1.48 + (1.84 - 1.48) * t]); }
  for (let i = 1; i <= 3; i++) { const t = i / 3; belly.push([0.062 + (-0.02 - 0.062) * t, 1.84 + (2.1 - 1.84) * t]); }
  const spine: number[][] = [];
  for (let i = 0; i <= 7; i++) { const t = i / 7; spine.push([-0.088 + 0.003 * t, 1.76 * t]); }
  for (let i = 1; i <= 3; i++) { const t = i / 3; spine.push([-0.085 + 0.065 * t, 1.76 + 0.34 * t]); }
  // Bevel facets along each edge (same material as the blade: new normals catch the light).
  const bv: THREE.BufferGeometry[] = [];
  const mp = (g: THREE.BufferGeometry): THREE.BufferGeometry => g;
  bv.push(mp(bladeRibbon(belly, 0.026, 0.0525, 0.0495, 0.001)));
  bv.push(mp(bladeRibbon(spine, 0.016, 0.052, 0.0495, 0.001)));
  const bevel = mergeGeos(bv);
  // Bright edge lines, thin, along the cutting edge and the spine.
  const edge = mergeGeos([bladeRibbon(belly, 0.007, 0.054, 0.0532, 0.0015), bladeRibbon(spine, 0.004, 0.0535, 0.053, 0.0015)]);
  // Raised centre fuller ridge: a long narrow ridge that tapers toward the point, with sloped sides so the highlight
  // runs down the blade; plus two shallow side facets next to it.
  const pos: number[] = [];
  const rows = 9;
  for (let i = 0; i < rows; i++) {
    const t0 = i / rows, t1 = (i + 1) / rows;
    const y0 = 0.46 + t0 * 1.44, y1 = 0.46 + t1 * 1.44;
    const hw0 = 0.016 - 0.01 * t0, hw1 = 0.016 - 0.01 * t1;
    for (const s of [-1, 1]) {
      const zE0 = s * 0.0495, zE1 = s * 0.0495, zP0 = s * 0.0565, zP1 = s * 0.0565;
      const l0 = 0.02 - hw0, r0 = 0.02 + hw0, l1 = 0.02 - hw1, r1 = 0.02 + hw1;
      if (s > 0) {
        pos.push(l0, y0, zE0, 0.02, y0, zP0, l1, y1, zE1, l1, y1, zE1, 0.02, y0, zP0, 0.02, y1, zP1);
        pos.push(0.02, y0, zP0, r0, y0, zE0, 0.02, y1, zP1, 0.02, y1, zP1, r0, y0, zE0, r1, y1, zE1);
      } else {
        pos.push(l0, y0, zE0, l1, y1, zE1, 0.02, y0, zP0, l1, y1, zE1, 0.02, y1, zP1, 0.02, y0, zP0);
        pos.push(0.02, y0, zP0, 0.02, y1, zP1, r0, y0, zE0, 0.02, y1, zP1, r1, y1, zE1, r0, y0, zE0);
      }
    }
  }
  const fuller = new THREE.BufferGeometry();
  fuller.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const fuv = new Float32Array((pos.length / 3) * 2);
  for (let i = 0, k = 0; i < pos.length; i += 3, k += 2) { fuv[k] = pos[i] * 0.5 + 0.5; fuv[k + 1] = pos[i + 1] * 0.5; }
  fuller.setAttribute('uv', new THREE.BufferAttribute(fuv, 2));
  fuller.computeVertexNormals();
  return { bevel, edge, fuller };
}

/** Merges non-indexed detail geometries (position and uv, same layout). */
function mergeGeos(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let total = 0;
  for (const g of gs) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3), uv = new Float32Array(total * 2);
  let o = 0, u = 0;
  for (const g of gs) {
    const a = g.attributes.position.array as Float32Array; pos.set(a, o); o += a.length;
    const b = g.attributes.uv.array as Float32Array; uv.set(b, u); u += b.length;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.computeVertexNormals();
  return out;
}

// Split cloak: shoulders narrow at the top, two long tails with a V notch at the hem and baked drape folds.
const capeCache = new Map<string, THREE.BufferGeometry>();
function makeCapeGeo(sw: number, sh: number, H = 1.18, W = 0.74): THREE.BufferGeometry {
  const key = `${sw}_${sh}_${H}_${W}`; const hit = capeCache.get(key); if (hit) return hit;
  const g = new THREE.PlaneGeometry(W, H, sw, sh);
  g.translate(0, -H / 2, 0);
  const p = g.attributes.position;
  const sstep = (a: number, b: number, x: number): number => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let i = 0; i < p.count; i++) {
    const xn = p.getX(i) / (W / 2);
    let y = p.getY(i);
    const t = Math.max(0, Math.min(1, -y / H));
    // Shoulders: rounded start, then a gentle bell to the hem (not a straight board).
    const width = 0.56 + 0.30 * sstep(0, 0.22, t) + 0.14 * sstep(0.2, 1.0, t);
    const x = xn * (W / 2) * width;
    // V notch between the two tails.
    const notch = sstep(0.55, 1.0, t) * (1 - sstep(0.0, 0.2, Math.abs(xn))) * 0.42;
    y += notch;
    // Baked drape: big pleats that start at the neck and deepen to the hem, a slow hem wave, a shallow trough down the
    // middle of the back, the wrap that pulls the side edges forward round the shoulders, and the top roll that brings
    // the cloth forward over the shoulder line (the rig raises the shoulders and the tail swings back).
    const foldT = Math.pow(t, 0.55);
    let z = 0.08 * foldT * Math.cos(xn * 5.6 + 0.35) + 0.026 * foldT * Math.sin(xn * 12.5 + 1.3 - t * 2.0);
    z += -0.06 - 0.12 * t - 0.035 * t - 0.10 * t * t;
    z += 0.15 * xn * xn * (0.35 + 0.65 * t);
    z += 0.06 * Math.max(0, 1 - t / 0.14);
    y += 0.03 * Math.sin(xn * 5.6 + 0.35) * t + 0.014 * Math.sin(xn * 11.0 + 0.4) * t;
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  capeCache.set(key, g);
  return g;
}

// Soft draped shoulder capelet (the cloth half-mantle): a lofted cloth layer that hugs the trapezius and shoulder slope
// from the neck down over the upper chest and back, with a rounded V opening at the front and gentle folds toward the
// wavy hem. No upright cone, no flat front-edge panels, no straight edges: it rounds over the deltoids like real cloth.
let mantleGeos: Map<string, THREE.BufferGeometry> | null = null;
function makeMantleGeo(): THREE.BufferGeometry {
  if (!mantleGeos) mantleGeos = new Map();
  const key = String(D.seg);
  const hit = mantleGeos.get(key); if (hit) return hit;
  const seg = Math.max(14, Math.round(24 * Math.max(0.6, D.seg)));
  const rows = D.seg >= 0.9 ? 9 : D.seg >= 0.7 ? 7 : 5;
  const g = loftClothGeo([
    [0.45, 0.328, 0.202, 0, 0.0, 0.208], [0.495, 0.344, 0.214, 0, 0.002, 0.222],
    [0.55, 0.348, 0.216, 0, 0.004, 0.224], [0.605, 0.336, 0.204, 0, 0.004, 0.214],
    [0.648, 0.304, 0.19, 0, 0.002, 0.196], [0.682, 0.252, 0.17, 0, 0.0, 0.174],
    [0.706, 0.19, 0.144, 0, -0.003, 0.146], [0.726, 0.132, 0.116, 0, -0.005, 0.114],
  ], seg, rows, { amp: 0.045, n: 8, n2: 13, phase: 0.4, hemWave: 0.018 }, 0.7, Math.PI * 2 - 1.4);
  mantleGeos.set(key, g);
  return g;
}

let _tabardGeo: THREE.BufferGeometry | null = null;

/** Raglan seam on the jacket shoulder: a wide, shallow rise in the torso cloth from the collar side to the underarm
 *  on each side (no separate ellipsoid pads). */
export const RAGLAN_SEAM = { amp: 0.010, width: 0.38, y0: 0.52, y1: 0.735, fade: 0.075 } as const;
/** Pushes the jacket loft out a little along the raglan seam with a soft angular and vertical falloff. */
export function applyRaglanSeam(geo: THREE.BufferGeometry, opt = RAGLAN_SEAM): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const ss = (a: number, b: number, v: number): number => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (y <= opt.y0 || y >= opt.y1) continue;
    // Angle away from the side plane (x axis): small at the shoulder side, large at the chest/back centre.
    const ang = Math.atan2(Math.abs(z), Math.abs(x) + 1e-6);
    if (ang > opt.width * 2.4) continue;
    const bump = Math.exp(-((ang / opt.width) ** 2));
    const env = ss(0, opt.fade, y - opt.y0) * ss(0, opt.fade, opt.y1 - y);
    const rise = opt.amp * bump * env;
    if (rise < 1e-5) continue;
    const rr = Math.hypot(x, z) || 1;
    pos.setXYZ(i, x + (x / rr) * rise, y, z + (z / rr) * rise);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
}

// Organic body/cloth lofts: a lofted tube (jacket body, sleeve, trouser leg, neck or coat skirt) with baked drape
// folds, soft creases and an optional wavy hem. Knots are [y, rx, rzFront, ox?, oz?, rzBack?] from bottom to top: rx is
// the half-width, rzFront/rzBack the depth toward the chest/front and toward the back (asymmetric for chestdepth, seat
// and calf shape), ox/oz shift the ring centre for shoulder lean and the spine curve. The vertex normals give the soft
// anatomy shading. thetaStart/thetaLen let the same loft make an open-front coat skirt or a back layer.
type ClothKnot = [number, number, number, number?, number?, number?];
interface ClothFold { amp: number; n: number; n2: number; phase: number; creases?: number; hemWave?: number; uvLen?: number; tilt?: number; }
function loftClothGeo(knots: ClothKnot[], seg: number, rows: number, fold: ClothFold, thetaStart = Math.PI, thetaLen = Math.PI * 2): THREE.BufferGeometry {
  const y0 = knots[0][0], y1 = knots[knots.length - 1][0];
  const knotAt = (y: number): [number, number, number, number, number] => {
    let k = 0;
    while (k < knots.length - 2 && y > knots[k + 1][0]) k++;
    const a = knots[k], b = knots[k + 1];
    const t = Math.max(0, Math.min(1, (y - a[0]) / Math.max(1e-6, b[0] - a[0])));
    const s = t * t * (3 - 2 * t);
    const lerp = (u: number, v: number): number => u + (v - u) * s;
    return [
      lerp(a[1], b[1]), lerp(a[2], b[2]), lerp(a[3] ?? 0, b[3] ?? 0), lerp(a[4] ?? 0, b[4] ?? 0), lerp(a[5] ?? a[2], b[5] ?? b[2]),
    ];
  };
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let j = 0; j <= rows; j++) {
    const t = j / rows, y = y0 + (y1 - y0) * t;
    const [rx, rzF, ox, oz, rzB] = knotAt(y);
    const drape = Math.pow(1 - t, 1.25);
    for (let i = 0; i <= seg; i++) {
      const u = i / seg, th = thetaStart + thetaLen * u;
      const f = fold.amp * drape * (0.55 * Math.sin(fold.n * th + fold.phase + 2.1 * t) + 0.3 * Math.sin(fold.n2 * th + fold.phase * 1.7 - 2.6 * t) + 0.15 * Math.sin(3 * th + fold.phase * 0.6));
      const crease = fold.creases ? fold.amp * 0.5 * fold.creases * Math.sin(y * 34 + th * 2.0 + fold.phase) * Math.pow(1 - t, 0.5) : 0;
      const k = 1 + f + crease;
      let wy = fold.hemWave ? fold.hemWave * drape * Math.sin(fold.n * th + fold.phase + 0.7) : 0;
      if (fold.tilt) wy += fold.tilt * drape * Math.cos(th);
      const ct = Math.cos(th);
      const rz = rzB + (rzF - rzB) * (0.5 + 0.5 * ct);
      pos.push(rx * k * Math.sin(th) + ox, y + wy, rz * k * ct + oz);
      uv.push(u * (thetaLen > Math.PI * 1.9 ? 3 : 1.2), t * (fold.uvLen ?? 2.2));
    }
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < seg; i++) {
    const a = j * (seg + 1) + i, b = a + 1, c = a + seg + 1, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Loft along Z (rings in the X-Y plane): a real foot last for the sneaker. Knots are [z, rx, ry, cy, cx?] from heel
// to toe; each ring is an ellipse half-width rx and half-height ry centred at (cx, cy). Smooth normals give the ankle,
// instep and toe-box curves.
type FootKnot = [number, number, number, number, number?];
function loftFootGeo(knots: FootKnot[], seg: number, rows: number, flatBottom = -1e9): THREE.BufferGeometry {
  const z0 = knots[0][0], z1 = knots[knots.length - 1][0];
  const at = (z: number): [number, number, number, number] => {
    let k = 0;
    while (k < knots.length - 2 && z > knots[k + 1][0]) k++;
    const a = knots[k], b = knots[k + 1];
    const t = Math.max(0, Math.min(1, (z - a[0]) / Math.max(1e-6, b[0] - a[0])));
    const s = t * t * (3 - 2 * t), L = (u: number, v: number): number => u + (v - u) * s;
    return [L(a[1], b[1]), L(a[2], b[2]), L(a[3], b[3]), L(a[4] ?? 0, b[4] ?? 0)];
  };
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const flat = flatBottom > -1e8;
  for (let j = 0; j <= rows; j++) {
    const t = j / rows, z = z0 + (z1 - z0) * t;
    const [rx, ry, cy, cx] = at(z);
    for (let i = 0; i <= seg; i++) {
      const u = i / seg, th = (i / seg) * Math.PI * 2;
      let y = cy + ry * Math.cos(th);
      // Flat tread: the lower curve of the ring is pressed down to the sole plane so the shoe sits flat on the floor.
      if (flat && y < flatBottom + 0.013) y = flatBottom;
      pos.push(cx + rx * Math.sin(th), y, z);
      uv.push(u * 2, t * 3);
    }
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < seg; i++) {
    const a = j * (seg + 1) + i, b = a + 1, c = a + seg + 1, d = c + 1;
    // Winding chosen so the face normals point outward (the loft rings run top -> +x -> bottom -> -x).
    idx.push(a, c, b, b, c, d);
  }
  // Close the heel and toe ends with a centre fan (no open, ragged rims on the sneaker).
  const n = seg + 1;
  for (const end of [0, 1] as const) {
    const row = end === 0 ? 0 : rows;
    const [rx, ry, cy, cx] = at(end === 0 ? z0 : z1);
    let my = cy; if (flat && my < flatBottom) my = flatBottom;
    const ci = pos.length / 3;
    pos.push(cx, my, end === 0 ? z0 : z1); uv.push(0.5, end === 0 ? 0 : 3);
    for (let i = 0; i < seg; i++) {
      const a = row * n + i, b = a + 1;
      if (end === 0) idx.push(a, b, ci); else idx.push(b, a, ci);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function tabardGeo(): THREE.BufferGeometry {
  if (_tabardGeo) return _tabardGeo;
  const tg = new THREE.PlaneGeometry(0.2, 0.46, 3, 6);
  tg.translate(0, -0.23, 0);
  const tp = tg.attributes.position;
  for (let i = 0; i < tp.count; i++) { const y = tp.getY(i); const t = Math.max(0, Math.min(1, -y / 0.46)); tp.setZ(i, -0.012 * t - 0.03 * t * t); }
  tg.computeVertexNormals();
  _tabardGeo = tg; return tg;
}

// ================================================================ CLASS KITS
// Each of the 15 classes reuses the one body rig and swaps a few parts: mantle, headgear, cape length, coat length,
// emblem and the weapon. All pieces merge into the existing material bins (no new materials, no new textures).
interface KitCtx { m: ArmorMats; pal: Pal; trim: boolean; rivet: (bin: Bin, x: number, y: number, z: number, r?: number) => void }

/** Collar, leaf or cowl mantle for the classes that do not wear the fur + cloth half-mantle. */
function kitMantle(t: Bin, look: ClassLook, c: KitCtx): void {
  const m = c.m;
  if (look.mantle === 'collar') {
    // Streetwear stand collar: a short starched collar that hugs the back and sides of the neck and stays open at the
    // front, with a slim gold rim and a bronze base band (never covers the face).
    const cg = (rt: number, rb: number, hh: number): THREE.BufferGeometry => new THREE.CylinderGeometry(rt, rb, hh, 16, 1, true, Math.PI * 0.22, Math.PI * 1.56);
    t.add(cg(0.182, 0.152, 0.2), m.cloth, 0, 0.79, -0.025, -0.14, 0, 0, 1, 1, 0.84);
    t.g(cg(0.188, 0.188, 0.022), 0, 0.888, -0.04, -0.14, 0, 0, 1, 1, 0.84);
    t.b(cg(0.158, 0.158, 0.018), 0, 0.698, -0.016, -0.14, 0, 0, 1, 1, 0.84);
  } else if (look.mantle === 'leaf') {
    t.add(makeMantleGeo(), m.cloth, 0, 0, -0.012);
    // Soft rounded leaf pads lying along the shoulder slope (no flat leaf cards); they follow the deltoid curve.
    for (const sx of [-1, 1]) {
      for (let i = 0; i < 4; i++) t.g(sphereGeo(10, 6), sx * (0.168 + i * 0.052), 0.672 - i * 0.032, 0.035 - i * 0.042, 0.3, sx * (0.32 + i * 0.16), sx * -0.5 - i * 0.14, 0.058 - i * 0.005, 0.018, 0.112 - i * 0.008);
      t.b(tor(0.148, 0.011, 16, 6), sx * 0.2, 0.66, -0.01, Math.PI / 2, 0, 0, 1, 0.8, 0.9);
      t.g(rbox(0.05, 0.05, 0.026, 0.01), sx * 0.085, 0.555, 0.194, 0.2, 0, Math.PI / 4);
    }
  } else if (look.mantle === 'hood') {
    // Shoulder cowl of the hooded archer.
    t.add(tor(0.2, 0.05, 24, 8), m.cloth, 0, 0.7, -0.03, Math.PI / 2 + 0.06, 0, 0.02, 1.25, 0.75, 1.0);
    t.b(tor(0.228, 0.012, 24, 6), 0, 0.652, -0.02, Math.PI / 2 + 0.06, 0, 0.02, 1.2, 0.7, 0.95);
  }
}

/** Hood fit in torso space (the head centre sits at torso y 0.97, the skull front at z 0.158, the ears at x ±0.117).
 * The hood is a hood-shaped cloth shell: covered crown and brow, a wider arched face opening, open lower front so the
 * ears and jaw stay free, and a soft fold at the back. */
export const HOOD_FIT = {
  cx: 0, cy: 0.975, cz: -0.022, rx: 0.200, ry: 0.255, rz: 0.215,
  thetaBrow: 1.12, thetaOpen: 1.62, thetaMax: 2.34, openHalf: 1.02,
  ringThetas: [0.16, 0.42, 0.68, 0.90, 1.04, 1.12, 1.28, 1.44, 1.62, 1.86, 2.10, 2.34],
  lowRingThetas: [0.16, 0.68, 0.90, 1.12, 1.28, 1.44, 1.62, 1.86, 2.10, 2.34],
  cols: 16, trimHalf: 0.085, trimReach: 0.012,
  cowlTop: 0.82, cowlHeight: 0.15, cowlRadiusTop: 0.165, cowlRadiusBottom: 0.235, cowlZ: -0.045, cowlSquash: 0.88,
} as const;

const hoodSmooth = (a: number, b: number, v: number): number => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Half-angle of the face opening at height theta: closed over the crown and brow, arching open below the brow. */
export function hoodOpeningHalf(theta: number, f = HOOD_FIT): number { return f.openHalf * hoodSmooth(f.thetaBrow, f.thetaOpen, theta); }
/** Point on the hood shell in torso space. a = 0 is the face front (+Z), a = PI is the back. */
export function hoodShellPoint(theta: number, a: number, f = HOOD_FIT): THREE.Vector3 {
  const s = Math.sin(theta), c = Math.cos(theta);
  return new THREE.Vector3(f.cx + f.rx * s * Math.sin(a), f.cy + f.ry * c, f.cz + f.rz * s * Math.cos(a));
}

/** Hood shell geometry (torso space): closed crown, arched face opening, open lower front, draped sides and back. */
export function makeClassHoodGeo(f = HOOD_FIT, low = false): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const n = low ? 12 : f.cols;
  const thetas = low ? f.lowRingThetas : f.ringThetas;
  // Top pole.
  pos.push(f.cx, f.cy + f.ry, f.cz); uv.push(0.5, 0);
  const ringRows = thetas.length;
  for (let j = 0; j < ringRows; j++) {
    const u = j / (ringRows - 1);
    const theta = thetas[j];
    const w = hoodOpeningHalf(theta, f);
    const a0 = w, a1 = Math.PI * 2 - w;
    for (let i = 0; i <= n; i++) {
      const a = a0 + (a1 - a0) * (i / n);
      const p = hoodShellPoint(theta, a, f);
      pos.push(p.x, p.y, p.z); uv.push(i / n, 0.12 + u * 0.88);
    }
  }
  const rowStart = (j: number): number => 1 + j * (n + 1);
  // Cap from the top pole to the first ring.
  for (let i = 0; i < n; i++) idx.push(0, rowStart(0) + i + 1, rowStart(0) + i);
  // Bands between rings (outward winding).
  for (let j = 0; j < ringRows - 1; j++) {
    for (let i = 0; i < n; i++) {
      const a = rowStart(j) + i, b = rowStart(j + 1) + i, c = a + 1, d = b + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** Trim ribbon that follows the face opening rim on the hood shell (same bronze trim colour), in torso space. */
export function makeClassHoodTrimGeo(f = HOOD_FIT, low = false): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const steps = low ? 7 : 12;
  const seam: { theta: number; a: number; sgn: number }[] = [];
  // From the lower right rim up around the brow arch and down to the lower left rim.
  for (let i = 0; i <= steps; i++) { const theta = f.thetaMax + (f.thetaBrow - f.thetaMax) * (i / steps); seam.push({ theta, a: hoodOpeningHalf(theta, f), sgn: 1 }); }
  for (let i = 1; i <= steps; i++) { const theta = f.thetaBrow + (f.thetaMax - f.thetaBrow) * (i / steps); seam.push({ theta, a: -hoodOpeningHalf(theta, f), sgn: -1 }); }
  const k = 1 + f.trimReach / ((f.rx + f.rz) * 0.5);
  for (let s = 0; s < seam.length; s++) {
    const q = seam[s];
    // Column 0 is the opening side, column 1 the cloth side, so both rims wind outward.
    for (const d of [-q.sgn * f.trimHalf, q.sgn * f.trimHalf]) {
      const p = hoodShellPoint(q.theta, q.a + d, f);
      p.x = f.cx + (p.x - f.cx) * k; p.z = f.cz + (p.z - f.cz) * k;
      pos.push(p.x, p.y, p.z); uv.push(0.5 + d, s / seam.length);
    }
  }
  for (let s = 0; s < seam.length - 1; s++) {
    const a = s * 2, b = a + 1, c = a + 2, d = a + 3;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** Open-front cloth hood around the head, built in torso space (head centre is torso y 0.9 + 0.07). */
function kitHood(t: Bin, m: ArmorMats, trim: boolean, low = false): void {
  t.add(makeClassHoodGeo(HOOD_FIT, low), m.cloth, 0, 0, 0);
  // Soft fold at the back: one broad, low cloth fold draped at the nape, tilted off-centre (no cone spike).
  t.add(sph(12, 7), m.cloth, 0, 0.925, -0.212, 0.35, 0, 0.12, 0.175, 0.065, 0.04);
  // Shoulder cowl sits below the jaw so the chin and mouth stay clear.
  const f = HOOD_FIT;
  t.add(cyl(f.cowlRadiusTop, f.cowlRadiusBottom, f.cowlHeight, 12, true), m.cloth, 0, f.cowlTop - f.cowlHeight / 2, f.cowlZ, 0, 0, 0, 1, 1, f.cowlSquash);
  if (trim) t.b(makeClassHoodTrimGeo(HOOD_FIT, low), 0, 0, 0);
}

/** Tiara fit data in head space (headCore local). The band is a torus in the XZ plane at y 0.178; the side spikes
 *  start on the band centre line and taper out along the band line to a point. */
export const TIARA_FIT = {
  bandRadius: 0.126, bandTube: 0.008, bandY: 0.178, bandZ: -0.005,
  spikeAngle: 0.68, spikeHeight: 0.15, spikeBaseRadius: 0.019, spikeSink: 0.004, spikeTilt: 0.62, spikeForward: 0.10,
} as const;

export interface TiaraSideSpike {
  sx: number;
  base: THREE.Vector3;
  axis: THREE.Vector3;
  tip: THREE.Vector3;
  baseRadius: number;
  height: number;
}

/** Both side spikes of the tiara. Their base centres sit on the band ring and their axes point up and outward, so
 *  each spike continues the band line and ends in a single apex. */
export function tiaraSideSpikes(): TiaraSideSpike[] {
  const f = TIARA_FIT;
  const cy = Math.cos(f.spikeTilt), sy = Math.sin(f.spikeTilt);
  const fy = Math.cos(f.spikeForward), fz = Math.sin(f.spikeForward);
  const out: TiaraSideSpike[] = [];
  for (const sx of [-1, 1]) {
    const a = sx * f.spikeAngle;
    const base = new THREE.Vector3(Math.sin(a) * f.bandRadius, f.bandY, f.bandZ + Math.cos(a) * f.bandRadius);
    const axis = new THREE.Vector3(sx * sy, cy * fy, cy * fz).normalize();
    const tip = base.clone().addScaledVector(axis, f.spikeHeight - f.spikeSink);
    out.push({ sx, base, axis, tip, baseRadius: f.spikeBaseRadius, height: f.spikeHeight });
  }
  return out;
}

/** Crown, tiara or antlers, in head space (the skull in head space sits at y 0.07 with radii 0.104 / 0.147 / 0.137). */
function kitHeadgear(hc: Bin, look: ClassLook, c: KitCtx): void {
  const m = c.m;
  if (look.head === 'crown') {
    hc.g(tor(0.128, 0.015, 22, 6), 0, 0.186, 0, Math.PI / 2, 0, 0);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2; const h = 0.15 + 0.07 * Math.max(0, Math.cos(a));
      hc.g(cone(0.032, h, 6), Math.sin(a) * 0.126, 0.19 + h * 0.5, Math.cos(a) * 0.124, 0.12 * Math.cos(a), 0, -0.12 * Math.sin(a));
    }
    hc.b(tor(0.131, 0.007, 22, 5), 0, 0.175, 0, Math.PI / 2, 0, 0);
    hc.add(octGeo, m.gem, 0, 0.19, 0.132, 0, 0, 0, 0.022, 0.028, 0.016);
  } else if (look.head === 'tiara') {
    const f = TIARA_FIT;
    hc.g(tor(f.bandRadius, f.bandTube, 22, 6), 0, f.bandY, f.bandZ, Math.PI / 2, 0, 0);
    hc.g(cone(0.032, 0.15, 6), 0, 0.245, 0.1, 0.2, 0, 0);
    for (const sp of tiaraSideSpikes()) {
      const lift = sp.height / 2 - f.spikeSink;
      hc.g(cone(sp.baseRadius, sp.height, 6), sp.base.x + sp.axis.x * lift, sp.base.y + sp.axis.y * lift, sp.base.z + sp.axis.z * lift, f.spikeForward, 0, sp.sx * -f.spikeTilt);
    }
    hc.add(octGeo, m.gem, 0, 0.182, 0.124, 0, 0, 0, 0.022, 0.027, 0.016);
  } else if (look.head === 'antlers') {
    for (const sx of [-1, 1]) {
      const bx = sx * 0.075, by = 0.19, bz = -0.01;
      hc.b(cone(0.03, 0.24, 6), bx + sx * 0.05, by + 0.1, bz, 0, 0, sx * -0.5);
      hc.b(cone(0.024, 0.2, 6), bx + sx * 0.12, by + 0.24, bz - 0.02, -0.2, 0, sx * -0.3);
      hc.b(cone(0.02, 0.16, 6), bx + sx * 0.02, by + 0.27, bz, 0, 0, sx * 0.1);
      hc.b(cone(0.018, 0.14, 6), bx + sx * 0.12, by + 0.2, bz + 0.05, 0.5, 0, sx * -0.9);
      hc.b(cone(0.016, 0.12, 6), bx + sx * 0.17, by + 0.33, bz - 0.03, -0.2, 0, sx * -0.15);
      hc.g(tor(0.035, 0.012, 10, 5), bx + sx * 0.02, by + 0.02, bz, 0, 0, sx * -0.5);
    }
  }
}

// Sovereign blade (Master Swordsman): long straight double-edged blade with a clipped centre point (our own shape).
let sunBladeGeo: THREE.ExtrudeGeometry | null = null;
function makeSunBladeGeo(): THREE.ExtrudeGeometry {
  if (sunBladeGeo) return sunBladeGeo;
  const sh = new THREE.Shape();
  sh.moveTo(-0.1, 0); sh.lineTo(0.1, 0); sh.lineTo(0.086, 1.9); sh.lineTo(0, 2.34); sh.lineTo(-0.086, 1.9);
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.022, bevelSize: 0.018, bevelSegments: 2 });
  g.translate(0, 0, -0.02); g.computeVertexNormals();
  sunBladeGeo = g;
  return g;
}

/** One huge signature weapon per class, built into the weapon bin. Grip along +Y, blade/shaft head toward +Y;
 * the grip point sits at local y = HAND_GRIP.y (0 for the bows, whose grip is the middle of the bow). */

// Carry turn of each weapon in the fist frame (+Y = down the fist grip axis, +X = out to the right, +Z = back).
// Blades keep +Y down the fist axis. Staffs and polearms turn head-up with their side parts out to the right.
// Bows turn limbs-up with the belly turned forward-right and the limb tips curving forward-out, clear of the body.
const FLIP_MOUNT = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI, 0, 0));
// Belly yaw: the bow limbs curve forward and out from the hero, so the tips never swing back into the legs or cape.
const BOW_BELLY_YAW = 0.35 + Math.PI;
const BOW_MOUNT = (() => {
  const belly = new THREE.Vector3(Math.sin(BOW_BELLY_YAW), 0, -Math.cos(BOW_BELLY_YAW)).normalize();
  const limb = new THREE.Vector3(0, -1, 0);
  const side = new THREE.Vector3().crossVectors(belly, limb).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(belly, limb, side));
})();
// Boot sole plane in shin space (the flat sole box bottom) and the sole's heel / toe contact corners along z.
const SOLE_Y = -0.621;
const SOLE_Z = [-0.125, 0.272];  // extreme heel and toe contact points of the rounded sneaker sole
// ---------------------------------------------------------------- ANIMATION (Flyff-like organic motion)
// Leg geometry for the two-bone IK gait: hip pivot height, thigh length and sole corners in shin space.
const ROOT_SZ = 1.035; // root z scale (set in the constructor); stride targets are divided by it so world speed matches
const HIP_Y = 1.12, THIGH_L = 0.5, SHIN_L = -SOLE_Y; // 0.621 from knee pivot to the under-ankle sole point
const TOE_OFF = 0.272, HEEL_OFF = 0.125; // sole corner offsets in shin space
// Gait tuning. step = distance the stance foot covers under the body (m), duty = share of the cycle a foot is planted,
// fold = extra knee flex at mid-swing (rad, knee fold / heel tuck), hip = extra hip flex at mid-swing (rad, knee
// lift), vNom = nominal ground speed (m/s) when the owner does not pass one.
// The run is tuned for the 20 mph default (8.9408 m/s): one full cycle is about 0.40 s (300 steps a minute) with
// 1.18 m of stance travel (3.58 m per cycle, step length 1.79 m), a deep hip drop, high knee lift and a longer flight
// phase. Duty is 0.33: each boot is planted for 33% of the cycle, so for 33% of the cycle (two flight phases of about
// 0.067 s) both boots are off the floor and the body rides a small arc. The stance foot always matches ground speed,
// so stride length follows the real speed and the planted boot grips without sliding. Desktop Shift sprint raises the
// cadence with the speed at the same stride (about 366 steps a minute at 24.4 mph). The step is near the reach limit
// of the fixed leg lengths; a longer step would clamp the IK at toe-off and slide the planted boot.
export const GAIT_W = { step: 0.72, duty: 0.62, lift: 0.085, fold: 0.38, hip: 0.12, vNom: 1.5 };
export const GAIT_R = {
  step: 1.18, duty: 0.33, fold: 1.55, hip: 0.70, bob: 0.04, hipDrop: 0.25,
  flight: 0.09,      // ballistic arc rise (m) at the top of each flight phase
  lean: 0.05,        // hips ahead of the stride centre (m): the run carries the body into the stride
  torsoLean: 0.28,   // forward lean of the torso (rad)
  shoulderYaw: 0.27, // shoulder counter-rotation against the hips (rad)
  hipYaw: 0.085,     // pelvis counter-rotation (rad)
  armSwing: 0.74,    // shoulder swing of a free arm (rad)
  elbowL: 1.05, elbowPumpL: 0.32, // free-arm elbow bend and extra flex as the arm pumps forward (rad)
  elbowR: 0.95, elbowPumpR: 0.30, // weapon-arm elbow bend and pump (rad)
  vNom: HERO_RUN_MPS
};
// Weapon-arm key tables over clip progress 0..1, stored as offsets from the rest pose so every clip starts and ends on
// the idle pose. Module-level: update() never allocates.
const ATK_T = [0, 0.26, 0.46, 0.66, 0.8, 1];
const ATK_BL_RX = [0, -0.7, -1.38, -0.98, -0.72, 0];
const ATK_BL_RZ = [0, 0.24, 0.52, 0.4, 0.26, 0];
const ATK_BL_FX = [0, 0.85, 2.2, 1.62, 1.05, 0];
const ATK_BL_LA = [0, 0.22, -0.55, -0.4, -0.2, 0];
const ATK_BL_LF = [0, -0.2, -0.55, -0.4, -0.15, 0];
// Swing variants (see swingVariant and swingClip in shared/anim.ts): 0 diagonal cut (tables above), 1 overhead cleave,
// 2 rising backhand. Variants 1 and 2 share the key times of ATK_T; variants 3 (slash) and 4 (cross slash) carry their
// own key times below, timed to their own phase tables in shared/anim.ts.
const SW1_BL_RX = [0, -1.9, -1.5, -1.05, -0.64, 0];
const SW1_BL_RZ = [0, 0.1, 0.06, 0.05, 0.03, 0];
const SW1_BL_FX = [0, 1.0, 1.72, 1.32, 0.86, 0];
const SW1_BL_LA = [0, 0.3, -0.42, -0.34, -0.17, 0];
const SW1_BL_LF = [0, -0.25, -0.5, -0.36, -0.14, 0];
const SW1_YAW = [0, 0.2, -0.14, -0.2, -0.1, 0];
const SW1_PITCH = [0, -0.13, 0.44, 0.32, 0.14, 0];
const SW1_BZ = [0, -0.06, 0.165, 0.13, 0.06, 0];
const SW1_STANCE = [0, 0.6, 1, 1, 0.85, 0];
const SW2_BL_RX = [0, -0.95, -1.16, -0.82, -0.52, 0];
const SW2_BL_RZ = [0, -0.06, -0.26, -0.15, -0.06, 0];
const SW2_BL_FX = [0, 1.02, 2.02, 1.46, 0.9, 0];
const SW2_BL_LA = [0, 0.16, -0.5, -0.36, -0.16, 0];
const SW2_BL_LF = [0, -0.18, -0.5, -0.36, -0.12, 0];
const SW2_YAW = [0, -0.34, 0.4, 0.3, 0.16, 0];
const SW2_PITCH = [0, -0.08, 0.3, 0.22, 0.1, 0];
const SW2_BZ = [0, -0.045, 0.14, 0.105, 0.05, 0];
const SW2_STANCE = [0, 0.5, 1, 1, 0.85, 0];
// Body weight envelopes of variant 0 (hips lead, chest twists, forward lunge that lands at contact).
const SW0_YAW = [0, 0.42, -0.58, -0.66, -0.34, 0];
const SW0_PITCH = [0, -0.1, 0.26, 0.2, 0.1, 0];
const SW0_BZ = [0, -0.05, 0.15, 0.12, 0.055, 0];
const SW0_STANCE = [0, 0.55, 1, 1, 0.85, 0];
// Variant 3 (slash): one fast diagonal sweep of the greatsword from high on the right side down across the body to
// the lower left. Keys: idle, wind-up high right, contact in front of the chest (game contact p = 0.50), follow-through
// low left, settle, idle. All segments use the smoothstep curve; the strike segment is short, so the sweep is fast
// without a velocity pop. Lunge peaks at contact and the front foot steps back in recovery.
const SL_T = [0, 0.25, 0.47, 0.63, 0.82, 1];
const SL_BL_RX = [0, -1.9, -0.9, -0.8, -0.48, 0];
const SL_BL_RZ = [0, 0.65, 0.25, -0.45, -0.22, 0];
const SL_BL_FX = [0, 1.2, 2.35, 2.3, 1.1, 0];
const SL_BL_LA = [0, 0.28, -0.58, -0.46, -0.22, 0];
const SL_BL_LF = [0, -0.22, -0.58, -0.44, -0.16, 0];
const SL_YAW = [0, 0.5, -0.78, -0.8, -0.42, 0];
const SL_PITCH = [0, -0.1, 0.3, 0.26, 0.12, 0];
const SL_BZ = [0, -0.05, 0.2, 0.16, 0.08, 0];
const SL_STANCE = [0, 0.65, 1, 1, 0.85, 0];
// Variant 4 (cross slash): two sweeps in quick sequence that cross in front of the hero. Keys: idle, wind-up upper
// left, first contact in front (game contact p = 0.34), first sweep ends lower right, chamber up to upper right,
// second sweep crosses to lower left, settle, idle. The chamber key changes direction with smoothstep so the turn is
// organic; both sweeps sit inside the active window so the blade trail draws the full cross.
const CR_T = [0, 0.12, 0.31, 0.45, 0.56, 0.70, 0.84, 1];
const CR_BL_RX = [0, -1.75, -0.9, -0.8, -1.8, -0.8, -0.85, 0];
const CR_BL_RZ = [0, -0.75, 0.1, 0.45, 0.7, -0.35, -0.45, 0];
const CR_BL_FX = [0, 2.2, 2.35, 2.3, 1.4, 2.3, 2.25, 0];
const CR_BL_LA = [0, 0.2, -0.5, -0.45, 0.25, -0.5, -0.48, 0];
const CR_BL_LF = [0, -0.2, -0.55, -0.45, -0.25, -0.55, -0.5, 0];
const CR_YAW = [0, -0.6, -0.45, -0.15, 0.42, -0.72, -0.7, 0];
const CR_PITCH = [0, -0.08, 0.26, 0.22, -0.06, 0.28, 0.22, 0];
const CR_BZ = [0, -0.05, 0.18, 0.22, 0.2, 0.22, 0.18, 0];
const CR_STANCE = [0, 0.7, 1, 1, 1, 1, 1, 0];
const CAST_T = [0, 0.25, 0.55, 0.72, 0.85, 1];
const CAST_BL_RX = [0, -1.45, -1.7, -1.2, -1.0, 0];
const CAST_BL_RZ = [0, 0.24, 0.3, 0.2, 0.15, 0];
const CAST_BL_FX = [0, 1.8, 2.05, 1.35, 1.1, 0];
const CAST_R_RX = [0, -1.1, -1.35, -1.75, -1.35, 0];
const CAST_R_RZ = [0, 0.14, 0.18, 0.28, 0.2, 0];
const CAST_R_FX = [0, -0.15, -0.25, -0.35, -0.2, 0];
const CAST_LA = [0, -0.35, -0.55, -1.25, -0.65, 0];
const CAST_LZ = [0, 0.1, 0.14, 0.22, 0.12, 0];
const CAST_LF = [0, -0.3, -0.5, -0.95, -0.45, 0];
const CAST_BZ = [0, 0.045, 0.07, 0.085, 0.02, 0];
const CAST_PITCH = [0, 0.06, 0.1, 0.17, 0.03, 0];
const CAST_YAW = [0, 0.22, 0.3, -0.26, -0.16, 0];
const CAST_STANCE = [0, 1, 1, 1, 0.85, 0];
function smooth01(k: number): number { if (k <= 0) return 0; if (k >= 1) return 1; return k * k * (3 - 2 * k); }
/** Fast-in, slow-out ease for the strike segments (quick snap that decelerates into the contact key). */
function easeOut3(k: number): number { if (k <= 0) return 0; if (k >= 1) return 1; const u = 1 - k; return 1 - u * u * u; }
/** Smooth key-frame sample over a shared progress table (arrays are module constants, no allocation).
 * fastFrom = key index where segments switch from smoothstep to the fast-in / slow-out strike ease (99 = never). */
function key(ts: number[], vs: number[], p: number, fastFrom = 99): number {
  const n = ts.length;
  if (p <= ts[0]) return vs[0];
  for (let i = 1; i < n; i++) if (p <= ts[i]) {
    const u = (p - ts[i - 1]) / (ts[i] - ts[i - 1]);
    const e = i >= fastFrom ? easeOut3(u) : smooth01(u);
    return vs[i - 1] + (vs[i] - vs[i - 1]) * e;
  }
  return vs[n - 1];
}
const IDENTITY_MOUNT = new THREE.Quaternion();
// Scratch objects for the upright carry solve in update() (no per-frame allocation).
const _uprightQ1 = new THREE.Quaternion(), _uprightQ2 = new THREE.Quaternion();
const _uprightV = new THREE.Vector3(), X_AXIS = new THREE.Vector3(1, 0, 0);
// Swords are carried upright with the flat of the blade facing sideways (out from the body) and the cutting edge
// forward: a quarter turn about the hilt compared with the fist frame. The fist grips a round handle, so the blade
// rolls in the hand without twisting the wrist, and the wide flat never faces the camera or crosses the chest.
const SWORD_MOUNT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2);
// Staff grip heights up the shaft: the fist holds the same point on the shaft as before, but the staff rides higher in
// the hand so its butt rests on the ground beside the right foot when the hero stands idle. The bows grip at local
// y = 0, the middle of the riser, so the grip point lands in the middle of the palm.
const STAFF_GRIP_Y = 0.135, FORK_GRIP_Y = 0.365;
export function weaponMount(kind: WeaponKind): { q: THREE.Quaternion; gripY: number } {
  if (kind === 'longbow' || kind === 'eaglebow' || kind === 'grovebow') return { q: BOW_MOUNT, gripY: 0 };
  if (kind === 'crook' || kind === 'sunstaff') return { q: FLIP_MOUNT, gripY: STAFF_GRIP_Y };
  if (kind === 'fork') return { q: FLIP_MOUNT, gripY: FORK_GRIP_Y };
  if (kind === 'sunblade') return { q: SWORD_MOUNT, gripY: 0.29 };   // gripped just under the sun-disc guard
  if (kind === 'vow' || kind === 'twin') return { q: SWORD_MOUNT, gripY: 0.19 }; // gripped just under the crossguard
  return { q: FLIP_MOUNT, gripY: HAND_GRIP.y };
}
/** Sits a weapon group in a fist: the weapon's grip point lands on the fist's grip pole and its handle runs along the
 * pole, turned by the weapon's carry mount. */
function weaponSocket(parent: THREE.Group, hand: { pole: THREE.Vector3; quat: THREE.Quaternion }, q: THREE.Quaternion, gripY: number): THREE.Group {
  const g = new THREE.Group();
  const total = hand.quat.clone().multiply(q);
  g.quaternion.copy(total);
  g.position.copy(hand.pole).sub(new THREE.Vector3(0, gripY, 0).applyQuaternion(total));
  parent.add(g);
  return g;
}
function buildClassWeapon(kind: WeaponKind, wb: Bin, c: KitCtx, m: ArmorMats, addGemGlow: (parent: THREE.Object3D, x: number, y: number, z: number, size: number) => void, wgroup: THREE.Group, off = false): void {
  const trim = c.trim;
  const torArc = (r: number, t: number, seg: number, tube: number, arc: number, rz = 0): THREE.TorusGeometry => { const g = new THREE.TorusGeometry(r, t, tube, seg, arc); g.rotateZ(rz); return g; };
  switch (kind) {
    case 'vow': {
      // Hero greatsword: the GLB asset (HeroSword.ts) is attached in the constructor, not built from the old blade bin.
      break;
    }
    case 'twin': {
      // Twin Fang blades: one blade in each fist: a long fang in the right hand, a shorter off-hand fang in the left.
      // Each blade has its own short grip under the guard, pommel gem set at the bottom of the fist and short crossed guard.
      if (trim) wb.add(cyl(0.031, 0.034, 0.16, 14), m.leather, 0, 0.17, 0); else wb.k(cyl(0.031, 0.034, 0.16, 14), 0, 0.17, 0);
      for (let i = 0; i < 4; i++) wb.b(tor(0.033, 0.0055, 12, 5), 0, 0.10 + i * 0.04, 0, Math.PI / 2, 0, 0.2);
      wb.g(sph(14, 10), 0, 0.085, 0, 0, 0, 0, 0.058, 0.062, 0.058);
      if (!off) wb.add(octGeo, m.gem, 0, 0.082, 0.054, 0, 0, 0, 0.028, 0.034, 0.024);
      if (trim) addGemGlow(wgroup, 0, 0.082, 0.075, 0.22);
      wb.g(rbox(0.32, 0.07, 0.085, 0.026), 0, 0.31, 0, 0, 0, 0.62);
      wb.g(rbox(0.32, 0.07, 0.085, 0.026), 0, 0.31, 0, 0, 0, -0.62);
      wb.b(sph(10, 8), 0, 0.31, 0, 0, 0, 0, 0.09, 0.09, 0.078);
      for (const sx of [-1, 1]) { wb.b(cone(0.03, 0.12, 7), sx * 0.145, 0.4, 0, 0, 0, sx * -0.4); wb.b(cone(0.03, 0.12, 7), sx * 0.145, 0.22, 0, 0, 0, sx * 0.4); }
      if (!bladeGeo) bladeGeo = makeBladeGeo();
      const sc = off ? 0.8 : 0.95;
      wb.add(bladeGeo, m.blade, 0, 0.32, 0, 0, 0, off ? -0.04 : 0.04, sc, sc, sc);
      wb.add(rbox(0.018, 1.1 * sc, 0.06, 0.008), m.bladeCore, off ? -0.012 : 0.012, 0.32 + 0.7 * sc, 0.0);
      break;
    }
    case 'sunblade': {
      // Sovereign Sunblade: tall straight blade, sun-disc guard with twelve rays and two swept wing quillons, short grip with the pommel at the bottom of the fist.
      if (trim) wb.add(cyl(0.032, 0.036, 0.13, 14), m.leather, 0, 0.235, 0); else wb.k(cyl(0.032, 0.036, 0.13, 14), 0, 0.235, 0);
      for (let i = 0; i < 4; i++) wb.b(tor(0.034, 0.0055, 12, 5), 0, 0.19 + i * 0.03, 0, Math.PI / 2, 0, 0.2);
      wb.g(sph(16, 12), 0, 0.18, 0, 0, 0, 0, 0.062, 0.066, 0.062);
      wb.b(tor(0.054, 0.012, 18, 8), 0, 0.18, 0, Math.PI / 2, 0, 0);
      if (!off) wb.add(octGeo, m.gem, 0, 0.177, 0.056, 0, 0, 0, 0.03, 0.036, 0.026);
      if (trim) addGemGlow(wgroup, 0, 0.177, 0.078, 0.22);
      wb.g(tor(0.205, 0.034, 26, 8), 0, 0.39, 0);
      wb.b(tor(0.205, 0.013, 26, 6), 0, 0.39, 0.03);
      wb.g(cyl(0.17, 0.17, 0.05, 22), 0, 0.39, 0, Math.PI / 2, 0, 0);
      wb.b(rbox(0.05, 0.05, 0.03, 0.01), 0, 0.39, 0.032, 0, 0, Math.PI / 4);
      for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; wb.g(cone(0.034, i % 2 ? 0.13 : 0.2, 6), Math.cos(a) * 0.275, 0.39 + Math.sin(a) * 0.275, 0, 0, 0, a - Math.PI / 2); }
      for (const sx of [-1, 1]) {
        wb.g(rbox(0.06, 0.32, 0.07, 0.022), sx * 0.26, 0.55, 0, 0, 0, sx * -0.45);
        wb.b(cone(0.034, 0.16, 7), sx * 0.36, 0.72, 0, 0, 0, sx * -0.45);
        wb.g(rbox(0.05, 0.22, 0.06, 0.02), sx * 0.25, 0.21, 0, 0, 0, sx * 0.6);
      }
      wb.add(makeSunBladeGeo(), m.blade, 0, 0.36, 0);
      wb.add(rbox(0.026, 1.5, 0.062, 0.008), m.bladeCore, 0, 1.22, 0);
      break;
      // (Master Swordsman carries the same sword in each hand; see the off-hand mount in the constructor.)
    }
    case 'crook': {
      // Ember Crook: dark staff, bronze collar on the shaft top, crescent hook cradling a big ember gem.
      // One object: shaft (grip to y 0.62), collar, short neck, crescent head centred on the shaft axis, finial spike.
      const top = 0.82;
      wb.k(cyl(0.04, 0.046, 1.56, 12), 0, 0.04, 0);
      for (let i = 0; i < 4; i++) wb.b(tor(0.058, 0.012, 16, 6), 0, -0.6 + i * 0.38, 0, Math.PI / 2, 0, 0);
      wb.g(sph(14, 10), 0, -0.72, 0, 0, 0, 0, 0.07, 0.09, 0.07);
      wb.b(cone(0.035, 0.14, 7), 0, -0.82, 0, Math.PI, 0, 0);
      if (trim) wb.add(cyl(0.036, 0.04, 0.3, 12), m.leather, 0, 0.0, 0);
      wb.b(tor(0.062, 0.018, 16, 6), 0, top - 0.03, 0, Math.PI / 2, 0, 0);
      wb.k(cyl(0.028, 0.036, 0.16, 10), 0, top + 0.07, 0);
      wb.g(torArc(0.16, 0.03, 22, 8, Math.PI * 1.3, -Math.PI * 0.3), 0, top + 0.27, 0);
      wb.g(cone(0.034, 0.13, 7), 0.132, top + 0.45, 0, 0, 0, -0.5);
      wb.add(octGeo, m.gem, 0, top + 0.25, 0.02, 0, 0, 0, 0.09, 0.13, 0.09);
      wb.add(sph(10, 8), m.bladeCore, 0, top + 0.25, 0.02, 0, 0, 0, 0.045);
      if (trim) addGemGlow(wgroup, 0, top + 0.25, 0.13, 0.4);
      break;
    }
    case 'fork': {
      // Stormfork polearm: long shaft, crossbar, long centre blade and two swept side prongs.
      const len = 2.0, top = len * 0.28 + len / 2;
      wb.k(cyl(0.042, 0.048, len, 12), 0, len * 0.28, 0);
      for (let i = 0; i < 5; i++) wb.b(tor(0.06, 0.012, 16, 6), 0, -0.1 + i * 0.36, 0, Math.PI / 2, 0, 0);
      wb.g(sph(14, 10), 0, -0.44, 0, 0, 0, 0, 0.075);
      wb.b(cone(0.04, 0.16, 7), 0, -0.58, 0, Math.PI, 0, 0);
      wb.g(rbox(0.34, 0.075, 0.09, 0.022), 0, top + 0.03, 0);
      wb.add(octGeo, m.gem, 0, top + 0.03, 0.058, 0, 0, 0, 0.05, 0.06, 0.04);
      if (trim) addGemGlow(wgroup, 0, top + 0.03, 0.1, 0.3);
      // Side prongs grow out of the crossbar ends (no floating spikes): each prong base meets the guard bar, its
      // tip cone sits on the prong tip.
      for (const sx of [-1, 1]) {
        wb.add(rbox(0.055, 0.36, 0.05, 0.02), m.blade, sx * 0.227, top + 0.22, 0, 0, 0, sx * -0.32);
        wb.b(cone(0.036, 0.18, 7), sx * 0.305, top + 0.43, 0, 0, 0, sx * -0.32);
        wb.g(rbox(0.07, 0.05, 0.07, 0.02), sx * 0.16, top + 0.03, 0);
      }
      wb.add(rbox(0.085, 0.72, 0.055, 0.022), m.blade, 0, top + 0.42, 0);
      wb.add(cone(0.06, 0.26, 6), m.blade, 0, top + 0.9, 0);
      wb.add(rbox(0.02, 0.64, 0.062, 0.006), m.bladeCore, 0, top + 0.44, 0);
      break;
    }
    case 'sunstaff': {
      // Sun-bloom staff: dark staff, bronze collar, golden sun disc with ten leaf rays seated on the shaft top.
      const top = 0.82;
      wb.k(cyl(0.04, 0.046, 1.56, 12), 0, 0.04, 0);
      for (let i = 0; i < 4; i++) wb.b(tor(0.058, 0.012, 16, 6), 0, -0.6 + i * 0.38, 0, Math.PI / 2, 0, 0);
      wb.g(sph(14, 10), 0, -0.72, 0, 0, 0, 0, 0.07, 0.09, 0.07);
      wb.b(cone(0.035, 0.14, 7), 0, -0.82, 0, Math.PI, 0, 0);
      wb.b(tor(0.062, 0.018, 16, 6), 0, top - 0.03, 0, Math.PI / 2, 0, 0);
      wb.k(cyl(0.028, 0.036, 0.16, 10), 0, top + 0.07, 0);
      const cy = top + 0.29;
      wb.g(tor(0.18, 0.032, 22, 8), 0, cy, 0);
      wb.g(sph(16, 12), 0, cy, 0, 0, 0, 0, 0.1);
      wb.b(tor(0.09, 0.015, 16, 6), 0, cy, 0.03);
      for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; wb.g(rbox(0.06, i % 2 ? 0.14 : 0.18, 0.03, 0.012), Math.cos(a) * 0.27, cy + Math.sin(a) * 0.27, 0, 0, 0, a - Math.PI / 2); }
      wb.add(octGeo, m.gem, 0, cy, 0.09, 0, 0, 0, 0.07, 0.085, 0.055);
      if (trim) addGemGlow(wgroup, 0, cy, 0.15, 0.44);
      break;
    }
    case 'longbow': {
      // Bronze longbow (the house bow shape). The grip is the middle of the bow, at local origin; the limbs run along Y
      // and the string sits at -X behind the belly.
      const arc = Math.PI * 1.15, R = 0.72, cx = -R;
      wb.g(torArc(R, 0.045, 30, 8, arc, -arc / 2), cx, 0, 0);
      for (let i = 0; i < 5; i++) { const a = -arc / 2 + (i + 1) * arc / 6; wb.b(tor(0.05, 0.012, 14, 6), cx + Math.cos(a) * R, Math.sin(a) * R, 0, 0, 0, a); }
      wb.add(cyl(0.032, 0.036, 0.22, 10), m.leather, 0, 0, 0);
      wb.add(sph(12, 8), m.gem, 0.035, 0, 0.042, 0, 0, 0, 0.055);
      addGemGlow(wgroup, 0.035, 0, 0.085, 0.24);
      // String ends pierce the limb tips (extra length tucked into the thick limb ends) so it never floats free.
      const tipX = cx + Math.cos(arc / 2) * R, tipY = Math.sin(arc / 2) * R;
      wb.add(cyl(0.008, 0.008, tipY * 2 + 0.14, 5), m.bladeCore, tipX + 0.012, 0, 0);
      break;
    }
    case 'eaglebow': {
      // Eagle-wing bow: heavier recurve, feathered limb fins and bladed tips. Grip at the middle, at local origin.
      const arc = Math.PI * 1.05, R = 0.86, cx = -R;
      wb.g(torArc(R, 0.042, 28, 8, arc, -arc / 2), cx, 0, 0);
      for (let i = 0; i < 5; i++) { const a = -arc / 2 + (i + 1) * arc / 6; wb.b(tor(0.05, 0.012, 14, 6), cx + Math.cos(a) * R, Math.sin(a) * R, 0, 0, 0, a); }
      for (const sy of [-1, 1]) {
        for (let i = 0; i < 3; i++) wb.g(rbox(0.055, 0.3 - i * 0.03, 0.03, 0.012), cx - 0.06 - i * 0.03, sy * (0.5 + i * 0.12), 0, 0, 0, sy * (0.95 + i * 0.22));
        wb.add(cone(0.04, 0.2, 7), m.blade, cx + Math.cos(arc / 2) * R, sy * (Math.sin(arc / 2) * R + 0.06), 0, 0, 0, sy * 0.2);
      }
      wb.add(cyl(0.034, 0.038, 0.24, 10), m.leather, 0, 0, 0);
      wb.add(sph(12, 8), m.gem, 0.035, 0, 0.044, 0, 0, 0, 0.06);
      addGemGlow(wgroup, 0.035, 0, 0.09, 0.26);
      const tipX = cx + Math.cos(arc / 2) * R, tipY = Math.sin(arc / 2) * R;
      wb.add(cyl(0.008, 0.008, tipY * 2 + 0.14, 5), m.bladeCore, tipX - 0.01, 0, 0);
      break;
    }
    case 'grovebow': {
      // Living-wood bow: thick branch limbs with knots, leaf blades and a glowing wooden heart. Grip at the middle.
      const arc = Math.PI * 1.1, R = 0.82, cx = -R;
      wb.b(torArc(R, 0.058, 26, 8, arc, -arc / 2), cx, 0, 0);
      for (let i = 0; i < 4; i++) { const a = -arc / 2 + (i + 0.5) * arc / 4.6; wb.b(sph(10, 8), cx + Math.cos(a) * R, Math.sin(a) * R, 0, 0, 0, 0, 0.075); }
      for (let i = 0; i < 6; i++) { const a = -arc / 2 + (i + 0.5) * arc / 6.4; wb.add(rbox(0.085, i % 2 ? 0.2 : 0.26, 0.03, 0.012), m.blade, cx + Math.cos(a) * (R + 0.12), Math.sin(a) * (R + 0.12), 0, 0, 0, a - Math.PI / 2); }
      wb.g(sph(12, 10), 0, 0, 0, 0, 0, 0, 0.075, 0.1, 0.07);
      wb.add(sph(12, 9), m.gem, 0.03, 0, 0.055, 0, 0, 0, 0.065);
      addGemGlow(wgroup, 0.03, 0, 0.105, 0.3);
      const tipX = cx + Math.cos(arc / 2) * R, tipY = Math.sin(arc / 2) * R;
      wb.add(cyl(0.008, 0.008, tipY * 2 + 0.14, 5), m.bladeCore, tipX + 0.01, 0, 0);
      break;
    }
    case 'cross': {
      // Light-cross scepter: short staff, bronze collar, gold sun cross with a blue gem seated on the shaft top.
      const top = 0.74;
      wb.k(cyl(0.04, 0.046, 1.48, 12), 0, 0.0, 0);
      for (let i = 0; i < 4; i++) wb.b(tor(0.058, 0.012, 16, 6), 0, -0.6 + i * 0.36, 0, Math.PI / 2, 0, 0);
      wb.g(sph(14, 10), 0, -0.72, 0, 0, 0, 0, 0.07, 0.09, 0.07);
      wb.add(octGeo, m.gem, 0, -0.68, 0.06, 0, 0, 0, 0.03, 0.04, 0.03);
      wb.b(cone(0.035, 0.14, 7), 0, -0.82, 0, Math.PI, 0, 0);
      wb.b(tor(0.062, 0.018, 16, 6), 0, top - 0.03, 0, Math.PI / 2, 0, 0);
      wb.k(cyl(0.028, 0.036, 0.16, 10), 0, top + 0.07, 0);
      const cy = top + 0.31;
      wb.g(rbox(0.07, 0.42, 0.062, 0.022), 0, cy, 0);
      wb.g(rbox(0.31, 0.07, 0.062, 0.022), 0, cy, 0);
      wb.g(tor(0.108, 0.026, 20, 8), 0, cy, 0);
      for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + i * Math.PI / 2; wb.b(cone(0.028, 0.1, 6), Math.cos(a) * 0.19, cy + Math.sin(a) * 0.19, 0, 0, 0, a - Math.PI / 2); }
      wb.add(octGeo, m.gem, 0, cy, 0.05, 0, 0, 0, 0.06, 0.075, 0.045);
      if (trim) addGemGlow(wgroup, 0, cy, 0.1, 0.32);
      break;
    }
    case 'glaive': {
      // Winged glaive: tall shaft, long spear blade with two swept wing blades, blue gem at the collar.
      const len = 2.0, top = len * 0.28 + len / 2;
      wb.k(cyl(0.042, 0.048, len, 12), 0, len * 0.28, 0);
      for (let i = 0; i < 5; i++) wb.b(tor(0.06, 0.012, 16, 6), 0, -0.1 + i * 0.36, 0, Math.PI / 2, 0, 0);
      wb.g(sph(14, 10), 0, -0.44, 0, 0, 0, 0, 0.075);
      wb.b(cone(0.04, 0.16, 7), 0, -0.58, 0, Math.PI, 0, 0);
      wb.g(tor(0.095, 0.024, 20, 8), 0, top + 0.06, 0);
      wb.b(rbox(0.05, 0.05, 0.03, 0.01), 0, top + 0.06, 0.035, 0, 0, Math.PI / 4);
      wb.add(octGeo, m.gem, 0, top + 0.06, 0.06, 0, 0, 0, 0.045, 0.055, 0.035);
      if (trim) addGemGlow(wgroup, 0, top + 0.06, 0.1, 0.3);
      // Two swept wing blades per side. Each wing blade grows out of the collar ring / central blade base (no
      // floating pieces): lower end seated at the guard, tip leaning up and out, finial cone seated on the tip.
      for (const sx of [-1, 1]) {
        wb.add(rbox(0.045, 0.46, 0.055, 0.02), m.blade, sx * 0.17, top + 0.30, 0, 0, 0, -sx * 0.5);
        wb.b(cone(0.032, 0.14, 6), sx * 0.30, top + 0.535, 0, 0, 0, -sx * 0.5);
        wb.add(rbox(0.038, 0.30, 0.05, 0.018), m.blade, sx * 0.115, top + 0.19, 0, 0, 0, -sx * 0.75);
        wb.b(cone(0.027, 0.11, 6), sx * 0.235, top + 0.325, 0, 0, 0, -sx * 0.75);
      }
      wb.add(rbox(0.09, 0.86, 0.05, 0.02), m.blade, 0, top + 0.5, 0);
      wb.add(cone(0.065, 0.3, 6), m.blade, 0, top + 1.06, 0);
      wb.add(rbox(0.02, 0.84, 0.058, 0.006), m.bladeCore, 0, top + 0.54, 0);
      break;
    }
    case 'scythe': {
      // Moon scythe: tall shaft, huge crescent blade with a rune arc and a counterweight spike.
      const len = 2.2, top = len * 0.28 + len / 2;
      wb.k(cyl(0.042, 0.048, len, 12), 0, len * 0.28, 0);
      for (let i = 0; i < 5; i++) wb.b(tor(0.06, 0.012, 16, 6), 0, -0.2 + i * 0.42, 0, Math.PI / 2, 0, 0);
      wb.g(sph(14, 10), 0, -0.56, 0, 0, 0, 0, 0.075);
      wb.add(octGeo, m.gem, 0, -0.66, 0, 0, 0, 0, 0.035, 0.045, 0.03);
      wb.g(rbox(0.3, 0.09, 0.09, 0.025), 0, top + 0.02, 0);
      wb.b(cone(0.04, 0.2, 7), -0.24, top + 0.03, 0, 0, 0, Math.PI / 2);
      wb.b(tor(0.06, 0.016, 16, 6), 0, top - 0.06, 0, Math.PI / 2, 0, 0);
      const arc = Math.PI * 0.7;
      wb.add(torArc(0.62, 0.05, 20, 6, arc, 0.362), m.blade, 0.45, top - 0.3, 0);
      wb.add(torArc(0.62, 0.016, 16, 5, arc * 0.86, 0.362 + 0.08), m.bladeCore, 0.45, top - 0.3, 0.03);
      wb.b(cone(0.05, 0.24, 6), 0.9, top - 0.03, 0, 0, 0, -0.85);
      wb.add(octGeo, m.gem, 0, top + 0.02, 0.06, 0, 0, 0, 0.045, 0.055, 0.035);
      if (trim) addGemGlow(wgroup, 0, top + 0.02, 0.1, 0.3);
      break;
    }
    case 'lantern': {
      // Soul lantern: dark staff, bronze collar, ring lantern with a caged violet orb seated on the shaft top.
      const top = 0.82;
      wb.k(cyl(0.04, 0.046, 1.56, 12), 0, 0.04, 0);
      for (let i = 0; i < 4; i++) wb.b(tor(0.058, 0.012, 16, 6), 0, -0.6 + i * 0.38, 0, Math.PI / 2, 0, 0);
      wb.g(sph(14, 10), 0, -0.72, 0, 0, 0, 0, 0.07, 0.09, 0.07);
      wb.b(cone(0.035, 0.14, 7), 0, -0.82, 0, Math.PI, 0, 0);
      if (trim) wb.add(cyl(0.036, 0.04, 0.3, 12), m.leather, 0, 0.0, 0);
      wb.b(tor(0.062, 0.018, 16, 6), 0, top - 0.03, 0, Math.PI / 2, 0, 0);
      wb.k(cyl(0.028, 0.036, 0.16, 10), 0, top + 0.07, 0);
      const cy = top + 0.25;
      wb.g(tor(0.15, 0.028, 22, 8), 0, cy, 0);
      for (const [bx, bz] of [[0.092, 0.075], [-0.092, 0.075], [0.092, -0.075], [-0.092, -0.075]]) wb.g(cyl(0.013, 0.013, 0.27, 5), bx, cy, bz);
      wb.g(sph(10, 8), 0, cy + 0.17, 0, 0, 0, 0, 0.048, 0.032, 0.048);
      wb.b(tor(0.06, 0.014, 14, 6), 0, cy - 0.15, 0, Math.PI / 2, 0, 0);
      wb.add(octGeo, m.blade, 0, cy, 0, 0, 0, 0, 0.125, 0.15, 0.125);
      wb.add(octGeo, m.gem, 0, cy, 0.03, 0, 0, 0, 0.075, 0.09, 0.065);
      if (trim) addGemGlow(wgroup, 0, cy, 0.13, 0.46);
      break;
    }
    case 'fang': {
      // Beast-fang totem: dark wrapped shaft, bronze paw plate and three curved fangs seated on the plate.
      const top = 0.82;
      wb.k(cyl(0.042, 0.048, 1.56, 12), 0, 0.04, 0);
      for (let i = 0; i < 4; i++) wb.b(tor(0.06, 0.014, 16, 6), 0, -0.6 + i * 0.38, 0, Math.PI / 2, 0, 0);
      wb.g(sph(14, 10), 0, -0.72, 0, 0, 0, 0, 0.075);
      wb.b(cone(0.04, 0.15, 7), 0, -0.82, 0, Math.PI, 0, 0);
      wb.b(tor(0.066, 0.018, 16, 6), 0, top - 0.03, 0, Math.PI / 2, 0, 0);
      wb.g(rbox(0.30, 0.13, 0.13, 0.032), 0, top + 0.05, 0);
      wb.g(sph(10, 8), 0, top + 0.12, 0, 0, 0, 0, 0.06, 0.05, 0.06);
      wb.add(octGeo, m.gem, 0, top + 0.05, 0.07, 0, 0, 0, 0.04, 0.05, 0.032);
      if (trim) addGemGlow(wgroup, 0, top + 0.05, 0.1, 0.28);
      for (const [sx, lean, lenF] of [[0, 0, 0.5], [-1, -0.38, 0.38], [1, 0.38, 0.38]] as [number, number, number][]) {
        // Fang blade seated in the paw plate, with its tip cone seated on the blade tip along the same lean axis.
        const hb = lenF * 0.6, dirx = -Math.sin(lean), diry = Math.cos(lean);
        const cx0 = sx * 0.13, cy0 = top + 0.12 + lenF * 0.28;
        wb.add(rbox(0.075, hb, 0.07, 0.026), m.blade, cx0, cy0, 0, 0, 0, lean);
        wb.add(cone(0.045, lenF * 0.5, 6), m.blade, cx0 + dirx * (hb * 0.5 + lenF * 0.1), cy0 + diry * (hb * 0.5 + lenF * 0.1), 0, 0, 0, lean);
        wb.add(rbox(0.02, lenF * 0.45, 0.074, 0.005), m.bladeCore, cx0, cy0 + lenF * 0.02, 0, 0, 0, lean);
      }
      break;
    }
    case 'armillary': {
      // Armillary staff: dark staff, bronze collar, three tilted star rings around a bright star, on the shaft top.
      const top = 0.82;
      wb.k(cyl(0.04, 0.046, 1.56, 12), 0, 0.04, 0);
      for (let i = 0; i < 4; i++) wb.b(tor(0.058, 0.012, 16, 6), 0, -0.6 + i * 0.38, 0, Math.PI / 2, 0, 0);
      wb.g(sph(14, 10), 0, -0.72, 0, 0, 0, 0, 0.07, 0.09, 0.07);
      wb.b(cone(0.035, 0.14, 7), 0, -0.82, 0, Math.PI, 0, 0);
      wb.b(tor(0.062, 0.018, 16, 6), 0, top - 0.03, 0, Math.PI / 2, 0, 0);
      wb.k(cyl(0.028, 0.036, 0.22, 10), 0, top + 0.09, 0);
      const cy = top + 0.33;
      wb.g(tor(0.22, 0.022, 26, 7), 0, cy, 0, 0.35, 0, 0);
      wb.g(tor(0.18, 0.017, 22, 6), 0, cy, 0, 1.05, 0.9, 0);
      wb.b(tor(0.135, 0.014, 20, 6), 0, cy, 0, 0.2, 0.5, 0.9);
      for (let i = 0; i < 4; i++) { const a = Math.PI * 0.25 + i * Math.PI / 2; wb.g(octGeo, Math.cos(a) * 0.22, cy + Math.sin(a) * 0.22 * 0.94, Math.sin(a) * 0.08, 0, 0.4, 0, 0.034, 0.048, 0.034); }
      wb.add(octGeo, m.blade, 0, cy, 0, 0, 0.4, 0, 0.095, 0.125, 0.095);
      wb.add(octGeo, m.gem, 0, cy, 0, 0, 0.4, 0, 0.05, 0.066, 0.05);
      if (trim) addGemGlow(wgroup, 0, cy, 0.1, 0.44);
      break;
    }
  }
}

export interface RigAnim {
  state: 'idle' | 'walk' | 'run' | 'attack' | 'cast' | 'dead';
  move: number; // 0..1 blend weight (speed / run speed)
  attack: number; // 0..1 progress, -1 if inactive
  cast: number; // 0..1 progress, -1 if inactive
  /** Ground speed in m/s; drives stride length and cadence so the planted foot matches the floor. Optional. */
  speed?: number;
  /** 0..1 progress of the hit flinch, -1 or omitted when inactive. Optional. */
  hit?: number;
  /** 0..1 progress of the dodge roll and settle, -1 or omitted when inactive. Optional. */
  dodge?: number;
  /** 0..1 progress of the jump / fall / landing clip, -1 or omitted when inactive. Optional. */
  jump?: number;
  /** Swing shape of the attack clip: 0 diagonal cut, 1 overhead cleave, 2 rising backhand, 3 slash, 4 cross slash. Omitted = 0. */
  variant?: number;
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
  /** Class look of this rig (line x tier): silhouette kit, colours and weapon. */
  look!: ClassLook;
  weaponKind: WeaponKind = 'vow';
  /** Second blade in the left fist (BladeMaster, Master Swordsman); null for single-weapon classes and with a shield. */
  offhand: THREE.Group | null = null;
  aura = new THREE.Group();
  auraRing!: THREE.Mesh;
  auraGlow!: THREE.Sprite;
  mats: ArmorMats;
  lineId: string | null;
  race: RaceId;
  tier: number;
  ranged: boolean;
  /** Rest pose of the weapon arm (idle, attack start and end, walk and run base). */
  readonly rest: { ax: number; az: number; fx: number };
  detail: HeroDetail;
  stats!: HeroStats;
  baseBladeEmissive: number;
  gemBase: number;
  weaponPlus = 0;
  celestial = false;
  weapon!: THREE.Group;
  /** PBR materials of the right-hand greatsword ('vow' weapon); null for the other class weapons. */
  swordMats: SwordMaterialSet | null = null;
  /** Equipped collection sword id (sw_...), or null for the class / default hero greatsword. */
  equippedSwordId: string | null = null;
  collectionSwordMats: CollectionSwordMaterialSet | null = null;
  /** Pulse values for the equipped collection weapon glow (edge/gem emissive breathing). */
  private collectionGlow: { edge: number; gem: number; freq: number } | null = null;
  private collectionSwordGroup: THREE.Group | null = null;
  /** Equipped armor batch 1 set id (arm_...), or null when the hero wears the class outfit. */
  equippedArmorId: string | null = null;
  /** Main suit GLB mounted for the current look: the named chest suit, or the chest / first worn slot's set suit. */
  armorLookId: string | null = null;
  /** Regular set id worn in each gear slot (set_* id), or null for a named suit, starter gear or an empty slot. */
  gearLooks: Record<GearLookSlot, string | null> = { helm: null, chest: null, gauntlets: null, leggings: null, boots: null };
  /** Signature of the mounted suit per worn slot, so a visibility-only change does not rebuild meshes. */
  private armorSig = '';
  /** Meshes of the class outfit hidden while their gear slot is worn (restored on unequip). */
  readonly armorCover: { mesh: THREE.Mesh; visible: boolean; slot: GearLookSlot }[] = [];
  /** Armor meshes currently bound to the rig groups (fallback or loaded GLB). */
  armorMeshes: THREE.Mesh[] = [];
  private armorLoadSeq = 0;
  /** True for each gear slot whose item is drawn on the hero (set from the equipment by game.ts). */
  gearSlots: Record<GearLookSlot, boolean> = { helm: false, chest: false, gauntlets: false, leggings: false, boots: false };
  /** False when the player hides drawn gear: armor and held weapon stay equipped but are not drawn. */
  gearVisible = true;
  /** True when the weapon slot holds an item; an empty slot draws empty hands, never the class default weapon. */
  weaponEquipped = true;
  /** Magician staffs and bows keep the forearm vertical so the shaft or bow limbs stand upright in the fist. */
  private uprightArm = false;
  private headCoreGroup: THREE.Group | null = null;
  shield: THREE.Group | null = null;
  sockets!: HeroSockets;
  /** Upper eyelids (one merged mesh for both eyes); rotate down around the eye centres for the blink. */
  lidMesh!: THREE.Mesh;
  /** Number of thin strand cards kept for the current preset (high > medium > low). */
  hairCardCount = 0;
  /** Brow cards and lower lashes; they shift a fraction of a millimetre with the idle brow micro-motion. */
  browMesh!: THREE.Mesh;
  /** Iris and cornea meshes pivoting on the eyeball centres for the living gaze. */
  eyeGaze!: THREE.Group;
  private gazeT = 0.7;
  private gazeX = 0;
  private gazeY = 0;
  private gazeCur = { x: 0, y: 0 };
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
  private capeGW = 0;
  private capeGH = 0;
  private torsoBaseY = 1.28;
  private tPose = { walkK: 0, runK: 0 };
  // Animation state (all scalars, so update() allocates nothing).
  private gPhase = 0; // stride phase, 2*PI per full cycle (two steps)
  private gWalk = 0; // smoothed walk blend weight
  private gRun = 0; // smoothed run blend weight
  private ikA = 0; private ikB = 0; // two-bone leg IK output: hip rotation, knee rotation
  private cornerY = 0; private cornerZ = 0; // scratch output of soleCorner() (no allocation per frame)
  private capeSX = 0.08; private capeSVX = 0; // cape lag spring
  private tabSX = 0.05; private tabSVX = 0; // tabard lag spring
  private hairSX = 0.03; private hairSVX = 0; // back hair lag spring
  // Clip pose blender: applied offsets from the base pose (blended toward the clip targets) and weapon-arm lag springs.
  private apRx = 0; private apRz = 0; private apFx = 0; private apLax = 0; private apLaz = 0; private apLfx = 0;
  private apYaw = 0; private apPitch = 0; private apBz = 0; private apStance = 0; private apStep = 0; private apLift = 0;
  // Release blend: snapshot of the pose a cancelled / finished clip leaves behind, eased back over BLEND_OUT.
  private wasClipOn = false; private relT = 1; private fromRx = 0; private fromRz = 0; private fromFx = 0;
  private fromLax = 0; private fromLaz = 0; private fromLfx = 0; private fromYaw = 0; private fromPitch = 0; private fromBz = 0; private fromStance = 0;
  private fromStep = 0; private fromLift = 0;
  private armLagP = 0; private armLagV = 0; private armLagP2 = 0; private armLagV2 = 0;

  constructor(lineId: string | null, tier: number, fashion: FashionDef | null = null, opts: { detail?: HeroDetail; shield?: boolean; race?: string } = {}) {
    this.lineId = lineId;
    this.tier = tier;
    this.detail = opts.detail ?? defaultDetail;
    this.race = raceById(opts.race).id;
    const cfg = DETAIL[this.detail]; D = cfg;
    this.mats = getRaceMats(getArmorMats(lineId, tier, fashion), this.race);
    const m = this.mats;
    const rv = RACE_VISUALS[this.race];
    const tintColor = (c: [number, number, number]): THREE.Color => new THREE.Color().setRGB(c[0], c[1], c[2]);
    // Antique tints: the raw line colours are pushed toward old gold, dark bronze and blued steel so the plate reads heavy, not toy-bright.
    const pal: Pal = { gold: m.gold.color.clone().lerp(new THREE.Color(0xb9884a), 0.5).multiplyScalar(0.94), bronze: m.bronze.color.clone().lerp(new THREE.Color(0x7a5834), 0.5), dark: m.dark.color.clone().lerp(new THREE.Color(0x282c35), 0.6) };
    const mk = (): Bin => new Bin(pal, m.armor);
    // Low detail also drops the small separate trim meshes (cape hem, tabard, circlet, lashes, grip leather) to save draws.
    const trim = this.detail !== 'low';
    const rivet = (bin: Bin, x: number, y: number, z: number, r = 0.011): void => { if (cfg.rivets) bin.b(sphereGeo(6, 4), x, y, z, 0, 0, 0, r); };

    // Class look: line x tier picks the silhouette kit, colours and the signature weapon.
    const look = classLookFor(this.lineId, this.tier);
    this.look = look;
    this.weaponKind = look.weapon;
    // Streetwear-as-armor kit for every class look: the clothes are the armor. The starter skater hero (Adventurer /
    // Mercenary) is the visual base: an oversized hooded bomber, joggers, chunky sneakers and a knitted beanie, with the
    // armor worked INTO the clothes (quilted panels, slim gold-and-bronze trim, a flat emblem and gem, small leg
    // guards). Every line keeps its own palette; each tier adds richer layers (cowl, capelet, long coat, headgear).
    const skater = true;
    const merc = look.id === 'adventurer' || look.id === 'mercenary';
    const tClamped = Math.max(0, Math.min(2, tier));
    const lineKey = look.lineId ?? 'mercenary';
    // Line palette tints (same shared plate material with vertex colours, no new material or draw).
    const cream = new THREE.Color(look.colors.accent);
    const brightGold = new THREE.Color(look.colors.primary);
    const teal = new THREE.Color(look.colors.cloth);
    const slate = new THREE.Color(merc ? 0x56657c : look.colors.dark); // loose jogger colour per line
    // Sneaker colours: a dark coloured upper (line dark shade), light cream rubber parts and sole, dark matte outsole.
    const rubberCream = new THREE.Color(look.colors.accent);
    const sneakerUp = new THREE.Color(look.colors.dark).lerp(new THREE.Color(0x17191f), 0.3);
    const soleDark = new THREE.Color(0x1d2026);
    // Tier layers: tier 1 adds a cowl / capelet and extra trim, tier 2 adds the long coat tails and the full set.
    const rich = tClamped >= 1;
    const finalTier = tClamped >= 2;
    const hoodUp = look.head === 'hood' || look.mantle === 'hood';
    const longCoat = look.robe || look.cape === 'full';
    // Gameplay split stays by line: the Mercenary line swings in melee, the other four lines use the ranged attack.
    // The starter Adventurer fallback look carries the greatsword too, so it must stay a melee blade even when a save
    // stores its id as 'adventurer' instead of null.
    const starterBlade = look.id === 'adventurer';
    this.ranged = !(starterBlade || this.lineId === null || this.lineId === 'mercenary');
    this.rest = restPoseFor(look.weapon, this.ranged);
    this.uprightArm = UPRIGHT_KINDS.includes(look.weapon);
    // A new hero starts with no shield. The shield mesh and its red gem stay in the code behind this option (mercenary and
    // priest lines), so the shield can be equipped later as an item.
    const wantsShield = !!opts.shield && look.shield;
    // Second blade in the left fist (BladeMaster, Master Swordsman) unless a shield fills that fist.
    const dualBlade = (look.weapon === 'twin' || look.weapon === 'sunblade') && !wantsShield;
    const kit: KitCtx = { m, pal, trim, rivet };
    this.baseBladeEmissive = 0.42 + tier * 0.12;
    this.gemBase = 2.8 + tClamped * 0.25 + (fashion ? fashion.glowStrength * 0.5 : 0);
    // Slightly taller and a touch leaner than the base hero: 5.5% taller, 3.5% wider, scaled about the soles so the
    // boots still rest exactly on the ground line (root space y = 0 is the sole plane).
    this.root.scale.set(1.035, 1.055, 1.035);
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
    {
      // Streetwear hips built as one organic cloth profile: a crotch bridge between the thighs, a hip flare, a fuller
      // seat at the back and a waistband under the jacket hem. Matte rubber belt band, matte diamond buckle with the
      // belt gem and a soft cloth back pocket. No metal belt, no round hip balls, no hip plates.
      const segPh = Math.max(14, Math.round(24 * Math.max(0.55, cfg.seg)));
      const rowsPh = this.detail === 'low' ? 4 : 7;
      pel.add(loftClothGeo([
        [0.97, 0.034, 0.05, 0, 0.0, 0.07], [1.0, 0.14, 0.098, 0, 0.002, 0.15],
        [1.045, 0.208, 0.12, 0, 0.004, 0.19], [1.100, 0.218, 0.12, 0, 0.006, 0.198],
        [1.170, 0.214, 0.12, 0, 0.002, 0.18], [1.245, 0.2, 0.122, 0, 0.0, 0.152],
        [1.310, 0.192, 0.124, 0, 0.0, 0.14],
      ], segPh, rowsPh, { amp: 0.007, n: 5, n2: 8, phase: 0.4, creases: 0.25 }), m.pants, 0, 0, 0);
      const segPb = Math.max(16, Math.round(26 * Math.max(0.55, cfg.seg)));
      pel.add(loftClothGeo([
        [1.220, 0.204, 0.136, 0, 0.0, 0.156], [1.262, 0.202, 0.136, 0, 0.0, 0.150], [1.295, 0.198, 0.134, 0, 0.0, 0.144],
      ], segPb, 3, { amp: 0.012, n: 18, n2: 7, phase: 0.2 }), m.pants, 0, 0, 0);
      pel.add(loftClothGeo([
        [1.258, 0.208, 0.14, 0, 0.0, 0.155], [1.272, 0.209, 0.141, 0, 0.0, 0.156], [1.286, 0.208, 0.14, 0, 0.0, 0.155],
      ], segPb, 2, { amp: 0, n: 4, n2: 4, phase: 0 }), m.matte, 0, 0, 0, 0, 0, 0, 1, 1, 1, soleDark);
      // Belt buckle and belt gem sit up under the jacket hem in a dark matte tone, so no pale diamond pokes out below
      // the hem over the trousers.
      pel.add(rbox(0.07, 0.07, 0.024, 0.01), m.matte, 0, 1.294, 0.128, 0, 0, Math.PI / 4, 1, 1, 1, soleDark);
      if (trim) pel.add(octGeo, m.matte, 0, 1.294, 0.142, 0, 0, 0, 0.016, 0.02, 0.01, soleDark);
      pel.add(rbox(0.11, 0.075, 0.016, 0.008), m.pants, 0, 1.10, -0.194, -0.10, 0, 0);
      // Jogger fly seam down the front of the trouser seat.
      pel.add(rbox(0.009, 0.15, 0.012, 0.004), m.matte, 0.004, 1.15, 0.126, -0.03, 0, 0, 1, 1, 1, new THREE.Color(look.colors.cloth).multiplyScalar(0.45));
    }
    pel.build(this.body);

    // ============================================================ TORSO
    this.torso.position.set(0, this.torsoBaseY, 0);
    const t = mk();
    t.k(sph(14, 10), 0, 0.2, 0, 0, 0, 0, 0.185, 0.24, 0.135);
    t.k(sph(12, 8), 0, 0.52, -0.01, 0, 0, 0, 0.2, 0.2, 0.14);
    {
      // Streetwear garment: ONE continuous oversized cloth jacket (hooded bomber, hoodie or long coat in the line's cloth
      // colour), lofted as a soft body of revolution with baked drape folds, blousing over a ribbed elastic hem that
      // sits loose at the hips, plus a soft drooping hood at the back. Soft shading comes from the cloth normals.
      // Armor stays as small flat details only: the flat class emblem with its chest gem, slim shoulder and cuff trim
      // and subtle padded quilting seams. No chest shell, no rib plates, no barrel tube.
      const segT = Math.max(16, Math.round(30 * Math.max(0.55, cfg.seg)));
      const rowsT = this.detail === 'low' ? 10 : this.detail === 'medium' ? 15 : 20;
      // Organic jacket body follows the human torso under it: hem flare over the hips, a clear waist, a rib cage that
      // carries the chest forward, wider shoulders than hips, then a trapezius slope into the neck. Asymmetric front and
      // back depth plus a shifting ring centre follow the spine curve (chest forward, small of the back in, seat back).
      const jacket = loftClothGeo([
        [0.02, 0.246, 0.17, 0, -0.004, 0.184], [0.085, 0.252, 0.172, 0, -0.006, 0.19],
        [0.155, 0.243, 0.168, 0, -0.004, 0.186], [0.235, 0.224, 0.158, 0, 0.0, 0.17],
        [0.31, 0.208, 0.15, 0, 0.002, 0.156], [0.385, 0.222, 0.17, 0, 0.008, 0.152],
        [0.465, 0.252, 0.198, 0, 0.016, 0.16], [0.545, 0.282, 0.21, 0, 0.018, 0.166],
        [0.575, 0.291, 0.196, 0, 0.015, 0.166], [0.61, 0.296, 0.184, 0, 0.011, 0.166],
        [0.64, 0.284, 0.17, 0, 0.007, 0.162], [0.67, 0.257, 0.156, 0, 0.003, 0.156],
        [0.695, 0.218, 0.14, 0, -0.002, 0.146], [0.715, 0.176, 0.124, 0, -0.006, 0.126],
        [0.728, 0.142, 0.11, 0, -0.008, 0.11], [0.736, 0.118, 0.102, 0, -0.009, 0.102],
        [0.742, 0.104, 0.098, 0, -0.01, 0.098],
      ], segT, rowsT, { amp: 0.045, n: 7, n2: 11, phase: 0.4, creases: 0.3, hemWave: 0.014 });
      // Raglan seam from the collar side to the underarm: modelled as a shallow rise in the jacket cloth itself, with a
      // wide soft falloff, so the shoulder flows over it with no hard ellipsoid pad edge.
      applyRaglanSeam(jacket);
      t.add(jacket, m.cloth, 0, 0, 0);
      // Ribbed elastic hem sitting loose at the hips: rib-knit band with one thin gold line, tucked under the bloused
      // jacket. This thin line is the only gold on the jacket body besides the chest emblem.
      t.add(loftClothGeo([[0.0, 0.226, 0.166], [0.03, 0.238, 0.178], [0.062, 0.24, 0.18], [0.085, 0.232, 0.172]], 40, 3, { amp: 0.035, n: 22, n2: 9, phase: 0.2 }), m.cloth, 0, 0, 0);
      t.add(tor(0.238, 0.005, 24, 6), m.armor, 0, 0.058, 0, Math.PI / 2, 0, 0, 1, 0.755, 1, brightGold);
      // Knit neckline collar in the accent cream and two short cream drawcords (no gold zip, no gold collar ring).
      t.add(cyl(0.112, 0.122, 0.05, 22, true), m.matte, 0, 0.727, 0, 0, 0, 0, 1, 1, 0.9, cream);
      // Subtle padded quilting seams down the jacket front in a darker shade of the line cloth (matte cloth, not metal).
      const seam = new THREE.Color(look.colors.cloth).multiplyScalar(0.76);
      for (const sx of [-1, 1]) {
        t.add(rbox(0.006, 0.38, 0.014, 0.004), m.matte, sx * 0.112, 0.335, 0.158, -0.03, sx * -0.06, sx * 0.05, 1, 1, 1, seam);
        if (rich) t.add(rbox(0.006, 0.18, 0.014, 0.004), m.matte, sx * 0.146, 0.52, 0.186, -0.03, sx * -0.1, sx * 0.07, 1, 1, 1, seam);
      }
      // Flat class emblem pressed into the chest cloth (the chest is carried forward): a low gold disc, a line-shaped
      // mark, a bronze ring and the chest gem. Tier 2 adds an outer ring.
      t.add(sph(20, 12), m.armor, 0, 0.50, 0.222, 0, 0, 0, 0.082, 0.082, 0.016, brightGold);
      if (lineKey === 'mercenary') {
        for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; t.add(rbox(0.012, i % 2 ? 0.046 : 0.06, 0.012, 0.005), m.armor, Math.cos(a) * 0.082, 0.50 + Math.sin(a) * 0.082, 0.222, 0.15, 0, a - Math.PI / 2, 1, 1, 1, brightGold); }
      } else if (lineKey === 'magician') {
        // Ember diamond with a short point above and below.
        t.add(rbox(0.05, 0.05, 0.012, 0.006), m.armor, 0, 0.50, 0.228, 0.15, 0, Math.PI / 4, 1, 1, 1, brightGold);
        for (const sy of [-1, 1]) t.add(rbox(0.014, 0.06, 0.012, 0.005), m.armor, 0, 0.50 + sy * 0.07, 0.224, 0.15, 0, 0, 1, 1, 1, brightGold);
      } else if (lineKey === 'archer') {
        // Two swept chevron bars over the disc.
        for (const sx of [-1, 1]) t.add(rbox(0.016, 0.09, 0.012, 0.006), m.armor, sx * 0.034, 0.50, 0.226, 0.15, 0, sx * 0.62, 1, 1, 1, brightGold);
      } else if (lineKey === 'priest') {
        // Sun-cross.
        t.add(rbox(0.016, 0.12, 0.012, 0.006), m.armor, 0, 0.50, 0.226, 0.15, 0, 0, 1, 1, 1, brightGold);
        t.add(rbox(0.1, 0.016, 0.012, 0.006), m.armor, 0, 0.52, 0.226, 0.15, 0, 0, 1, 1, 1, brightGold);
      } else {
        // Summoner: crescent moon with a small star.
        t.add(tor(0.046, 0.009, 16, 5), m.armor, 0, 0.50, 0.226, 0.15, 0, 0.6, 1, 1, 1, brightGold);
        t.add(octGeo, m.armor, 0.03, 0.535, 0.226, 0.15, 0, 0, 0.014, 0.018, 0.012, brightGold);
      }
      t.add(tor(0.06, 0.008, 20, 6), m.armor, 0, 0.50, 0.23, 0.15, 0, 0, 1, 1, 1, pal.bronze);
      if (finalTier) t.add(tor(0.072, 0.006, 20, 5), m.armor, 0, 0.50, 0.226, 0.15, 0, 0, 1, 1, 1, pal.gold);
      t.add(octGeo, m.gem, 0, 0.50, 0.238, 0, 0, 0, 0.028, 0.034, 0.018);
      // Soft drooping hood: a padded hood bag hanging down the back from the collar, the cowl roll at the nape and a
      // cream accent edge on the hood; tier 2 adds a second soft fold roll. No gold toggle, no studs.
      t.add(sph(18, 14), m.cloth, 0, 0.505, -0.21, 0.3, 0, 0, 0.185, 0.2, 0.112);
      t.add(sph(14, 10), m.cloth, 0, 0.365, -0.222, 0.12, 0, 0, 0.132, 0.145, 0.078);
      t.add(tor(0.172, 0.055, 20, 8), m.cloth, 0, 0.655, -0.145, Math.PI / 2 - 0.36, 0, 0, 1.22, 0.8, 1.0);
      // Hood roll seam in the same jacket cloth (tucked on the roll, not a pale band across the back of the neck).
      t.add(tor(0.128, 0.013, 20, 6), m.cloth, 0, 0.706, -0.136, Math.PI / 2 - 0.42, 0, 0, 1.18, 1.0, 1);
      if (finalTier) t.add(sph(14, 10), m.cloth, 0, 0.3, -0.228, 0.05, 0, 0, 0.1, 0.085, 0.05);
      // Cream cloth back yoke band (cloth, no gold studs).
      t.add(rbox(0.24, 0.07, 0.022, 0.01), m.matte, 0, 0.44, -0.152, 0.06, 0, 0, 1, 1, 1, cream);
    }
    // Neck: an organic lofted column that flares from the jaw into the shoulders and leans slightly forward toward the
    // head (the spine curve), with two raised sternocleidomastoid ridges from behind the ears down to the sternal
    // notch. Its top is buried inside the head, so the head-to-neck join has no ring or step.
    {
      t.add(loftClothGeo([
        [0.66, 0.105, 0.105, 0, -0.008, 0.1], [0.7, 0.078, 0.08, 0, -0.006, 0.074],
        [0.75, 0.066, 0.068, 0, 0.0, 0.064], [0.81, 0.062, 0.066, 0, 0.008, 0.06],
        [0.88, 0.064, 0.07, 0, 0.014, 0.062], [0.94, 0.07, 0.078, 0, 0.016, 0.068],
      ], Math.max(14, Math.round(24 * Math.max(0.6, cfg.seg))), this.detail === 'low' ? 5 : 9, { amp: 0.012, n: 4, n2: 5, phase: 0.3 }), m.skin, 0, 0, 0);
      for (const sx of [-1, 1]) t.add(sph(10, 6), m.skin, sx * 0.034, 0.81, 0.036, -0.28, 0, sx * 0.26, 0.009, 0.09, 0.011);
      // Race neck marks share the neck skin material, so they merge into the existing torso skin draw.
      if (rv && (rv.kind === 'stars' || rv.kind === 'cairn')) {
        const light = tintColor(rv.markLight), dark = tintColor(rv.markDark);
        const spots: [number, number, number][] = rv.kind === 'stars'
          ? [[-0.52, 0.705, 0.0032], [0.4, 0.72, 0.0030], [0.72, 0.745, 0.0027], [-0.8, 0.76, 0.0025], [0.14, 0.75, 0.0024], [-0.25, 0.765, 0.0026], [0.56, 0.685, 0.0023]]
          : [[-0.55, 0.7, 0.0036], [-0.12, 0.73, 0.0032], [0.3, 0.7, 0.0030], [0.62, 0.735, 0.0038], [0.12, 0.76, 0.0028], [0.78, 0.71, 0.0031], [-0.4, 0.755, 0.0026], [-0.78, 0.74, 0.0024], [0.46, 0.765, 0.0033]];
        spots.forEach(([a, y, r], i) => {
          const x = Math.sin(a) * 0.066, z = Math.cos(a) * 0.066 + 0.006;
          t.add(octGeo, m.skin, x, y, z, 0, a, 0, r, r * 1.25, r * 0.55, rv.kind === 'stars' ? light : (i % 2 ? dark : light));
        });
      }
    }
    // Class mantle: fur (Mercenary, Beastmaster), the cloth half-mantle, or the collar / leaf / cowl kit.
    if (look.mantle === 'fur') {
      // Beastmaster: a long shaggy fur collar. Two tidy soft fur rolls (neck roll and shoulder shawl, open at the front
      // so the face stays clear) carry layers of long tapered fur locks that hang down over the shoulders, tilted
      // outward and jittered in length, width and lean so the silhouette is ragged and shaggy instead of curly wool.
      const furSeg = Math.max(14, Math.round(24 * Math.max(0.55, cfg.seg)));
      const furRows = this.detail === 'low' ? 4 : 6;
      const rnd = (i: number, k: number): number => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
      t.add(loftClothGeo([
        [0.66, 0.208, 0.19], [0.71, 0.228, 0.204], [0.755, 0.208, 0.192], [0.8, 0.156, 0.146],
      ], furSeg, furRows, { amp: 0.09, n: 10, n2: 16, phase: 0.4 }, 0.62, Math.PI * 2 - 1.24), m.fur, 0, 0, -0.022);
      t.add(loftClothGeo([
        [0.59, 0.262, 0.222], [0.63, 0.302, 0.25], [0.672, 0.304, 0.254], [0.715, 0.25, 0.218],
      ], furSeg, furRows, { amp: 0.1, n: 9, n2: 15, phase: 1.3 }, 0.5, Math.PI * 2 - 1.0), m.fur, 0, 0, -0.036);
      const up = new THREE.Vector3(0, 1, 0);
      const furLock = (a: number, rx: number, rz: number, cy: number, len: number, wid: number, out: number, cone: boolean): void => {
        const dir = new THREE.Vector3(Math.sin(a) * out, -1, Math.cos(a) * out).normalize();
        const base = new THREE.Vector3(Math.sin(a) * rx, cy, Math.cos(a) * rz - 0.036);
        const q = new THREE.Quaternion().setFromUnitVectors(up, dir);
        const mid = base.clone().addScaledVector(dir, len * (cone ? 0.4 : 0.36));
        const mtx = new THREE.Matrix4().compose(mid, q, cone ? new THREE.Vector3(1, 1, 1) : new THREE.Vector3(wid, len * 0.5, wid * 0.82));
        const geo = cone ? new THREE.ConeGeometry(wid, len, this.detail === 'low' ? 5 : 7, 1) : sphereGeo(8, 5);
        t.addM(geo, m.fur, mtx);
      };
      // Four staggered rows of long locks from the neck down over the shoulders.
      const furRings: [number, number, number, number, number, number][] = [
        // [count, ring rx, ring rz, attach y, lock length, lock width]
        [this.detail === 'low' ? 10 : 22, 0.207, 0.188, 0.752, 0.14, 0.034],
        [this.detail === 'low' ? 10 : 22, 0.24, 0.208, 0.708, 0.17, 0.038],
        [this.detail === 'low' ? 10 : 21, 0.284, 0.236, 0.664, 0.19, 0.04],
        [this.detail === 'low' ? 9 : 19, 0.318, 0.262, 0.624, 0.17, 0.036],
      ];
      furRings.forEach(([count, rx, rz, cy, len, wid], row) => {
        for (let i = 0; i < count; i++) {
          const u = (i + 0.5 + (rnd(i, row) - 0.5) * 0.75) / count;
          const a = 0.48 + u * (Math.PI * 2 - 0.96);
          const jr = 0.92 + rnd(i, row + 5) * 0.18;
          const jy = (rnd(i, row + 9) - 0.5) * 0.04;
          const l = len * (0.74 + rnd(i, row + 13) * 0.6);
          const w = wid * (0.75 + rnd(i, row + 25) * 0.6);
          // Locks hang mostly downward with only a slight outward flick, like long shaggy fur draping over the shoulders.
          const out = 0.1 + rnd(i, row + 31) * 0.26;
          furLock(a, rx * jr, rz * jr, cy + jy, l, w, out, rnd(i, row + 37) > 0.36);
        }
      });
    }
    if (look.mantle === 'fur' || look.mantle === 'cloth' || look.mantle === 'leaf') {
      // Cloth half-mantle with baked folds pinned by two gold clasps, over the fur (merged into the torso bins).
      t.add(makeMantleGeo(), m.cloth, 0, 0, -0.012);
      for (const sx of [-1, 1]) { t.g(rbox(0.05, 0.05, 0.026, 0.01), sx * 0.085, 0.555, 0.194, 0.2, 0, Math.PI / 4); t.b(sphereGeo(6, 4), sx * 0.085, 0.555, 0.21, 0, 0, 0, 0.013); }
      // Soft cloth trim line along the wavy capelet hem (bronze, follows the hem curve).
      t.add(loftClothGeo([[0.452, 0.331, 0.205, 0, 0.0, 0.211], [0.462, 0.335, 0.208, 0, 0.0, 0.214]], Math.max(14, Math.round(24 * Math.max(0.55, cfg.seg))), 1, { amp: 0.045, n: 8, n2: 13, phase: 0.4 }, 0.7, Math.PI * 2 - 1.4), m.armor, 0, 0, 0, 0, 0, 0, 1, 1, 1, pal.bronze);
    } else kitMantle(t, look, kit);
    if (hoodUp) kitHood(t, m, trim, this.detail === 'low');
    // Shoulder armor is the slim yoke trim stitched onto the sleeves (no bulky pauldrons on any look).

    if (longCoat) {
      // Long coat / duster: an open-front cloth skirt lofted from the waist to mid-calf with soft drape folds, a wavy
      // hem, an accent hem band and slim gold edge strips along the opening; tier 2 adds a shorter folded back layer.
      const segC = Math.max(12, Math.round(22 * Math.max(0.55, cfg.seg)));
      t.add(loftClothGeo([
        [-0.86, 0.36, 0.3], [-0.62, 0.335, 0.278], [-0.36, 0.3, 0.248], [-0.14, 0.262, 0.214], [0.06, 0.228, 0.186],
      ], segC, this.detail === 'low' ? 5 : 7, { amp: 0.075, n: 7, n2: 12, phase: 0.3, creases: 0.2, hemWave: 0.022 }, 0.28, Math.PI * 2 - 0.56), m.cloth, 0, 0, 0);
      t.add(new THREE.CylinderGeometry(0.368, 0.368, 0.026, 22, 1, true, 0.28, Math.PI * 2 - 0.56), m.matte, 0, -0.866, 0.005, 0, 0, 0, 1, 1, 0.84, cream);
      if (finalTier) {
        t.add(loftClothGeo([
          [-0.68, 0.32, 0.28], [-0.46, 0.29, 0.25], [-0.24, 0.25, 0.215], [-0.04, 0.205, 0.175],
        ], Math.max(10, Math.round(16 * Math.max(0.55, cfg.seg))), 5, { amp: 0.06, n: 5, n2: 9, phase: 1.2, hemWave: 0.018 }, Math.PI * 0.62, Math.PI * 0.76), m.cloth, 0, 0, -0.03);
      }
    }
    t.build(this.torso);
    addGemGlow(this.torso, 0, 0.50, 0.275, 0.09);

    // ============================================================ HEAD (7.5-head heroic proportion)
    this.head.position.set(0, 0.9, 0.012);
    this.torso.add(this.head);
    const headCore = new THREE.Group();
    this.headCoreGroup = headCore;
    headCore.position.set(0, 0.07, 0.0);
    headCore.scale.setScalar(0.72);
    this.head.add(headCore);
    // Big anime eyes for every look (same eye centre, larger eyeball, more open lids and a bigger iris).
    const eye = EYE_ANIME;
    const EX = eye.eyeX, EY = eye.eyeY, EZ = eye.eyeZ, ER = eye.eyeR;
    const lidSegA = Math.round(12 * Math.max(0.6, cfg.seg)), lidSegB = Math.max(3, Math.round(5 * Math.max(0.55, cfg.seg)));
    // Face mesh: sculpted head (painted atlas UVs) plus the static lower lids, one draw on the face material.
    {
      const fm = new THREE.Mesh(makeHeadGeo(cfg.headW, cfg.headH, lidSegA, lidSegB, eye), m.face);
      fm.castShadow = true; fm.receiveShadow = true;
      headCore.add(fm);
    }
    // Skin bin: sculpted ears. Each ear is an ear-plane plate, a rolled helix rim with the gap at the front-bottom,
    // an antihelix ridge inside it, a recessed concha bowl (reads as the dark inner shadow), a tragus and a lobe.
    const h = mk();
    const eT = Math.max(3, Math.round(4 * Math.max(0.6, cfg.seg))); // torus tube segments
    const eR = Math.max(7, Math.round(11 * Math.max(0.6, cfg.seg))); // torus ring segments along the arc
    for (const sx of [-1, 1]) {
      h.add(sph(Math.max(6, Math.round(9 * Math.max(0.6, cfg.seg))), Math.max(4, Math.round(6 * Math.max(0.6, cfg.seg)))), m.skin, sx * 0.1510, 0.021, -0.010, 0, 0, sx * 0.08, 0.0100, 0.0195, 0.0130);
      // Helix: ear plane faces sideways (rotation about Y), local Y is stretched for the tall ear shape.
      h.add(new THREE.TorusGeometry(0.0170, 0.0040, eT, eR, Math.PI * 1.45), m.skin, sx * 0.1595, 0.0225, -0.0105, 0, sx * Math.PI / 2, 0, 1, 1.28, 1);
      // Antihelix: a smaller inner ridge, set slightly deeper toward the head.
      h.add(new THREE.TorusGeometry(0.0102, 0.0026, Math.max(3, eT - 1), Math.max(6, Math.round(eR * 0.72)), Math.PI * 1.15), m.skin, sx * 0.1580, 0.0215, -0.0125, 0, sx * Math.PI / 2, 0, 1, 1.34, 1);
      // Concha bowl: recessed dark hollow between the antihelix and the tragus.
      h.add(sph(Math.max(5, Math.round(7 * Math.max(0.6, cfg.seg))), 4), m.skin, sx * 0.1545, 0.0175, -0.0080, 0, 0, 0, 0.0026, 0.0082, 0.0060);
      // Tragus: small bump in front of the bowl, and the lobe below.
      h.add(sph(Math.max(5, Math.round(6 * Math.max(0.6, cfg.seg))), 4), m.skin, sx * 0.1585, 0.0195, 0.0055, 0, 0, 0, 0.0036, 0.0054, 0.0038);
      h.add(sph(Math.max(5, Math.round(6 * Math.max(0.6, cfg.seg))), 4), m.skin, sx * 0.1550, -0.0025, -0.0105, 0, 0, 0, 0.0042, 0.0074, 0.0056);
    }
    // Race look marks and ears share the head skin bin, so they merge into the existing head skin draw.
    if (rv) {
      const light = tintColor(rv.markLight), dark = tintColor(rv.markDark);
      const facePt = (nx: number, ny: number, lift = 0.0022): [number, number, number] => {
        const nz = Math.sqrt(Math.max(0.04, 1 - nx * nx - ny * ny));
        const [px, py, pz] = headSculpt(nx, ny, nz);
        const l = Math.hypot(nx / HR.x, ny / HR.y, nz / HR.z) || 1;
        return [px + (nx / HR.x) / l * lift, py + (ny / HR.y) / l * lift, pz + (nz / HR.z) / l * lift];
      };
      if (rv.kind === 'stars') {
        const specks: [number, number, number, number][] = [
          [-0.56, -0.13, 0.0036, 0.0048], [0.54, -0.15, 0.0030, 0.0042], [-0.66, -0.23, 0.0025, 0.0034], [0.64, -0.24, 0.0027, 0.0038],
          [-0.47, -0.27, 0.0022, 0.0030], [0.48, -0.29, 0.0020, 0.0028], [-0.61, -0.04, 0.0019, 0.0026], [0.6, -0.03, 0.0021, 0.0029],
          [-0.27, 0.42, 0.0018, 0.0024], [0.31, 0.39, 0.0017, 0.0023], [0.08, 0.5, 0.0015, 0.0020], [0.72, -0.31, 0.0018, 0.0024]
        ];
        for (const [nx, ny, sx, sy] of specks) { const [x, y, z] = facePt(nx, ny); h.add(octGeo, m.skin, x, y, z, 0, 0, 0, sx, sy, sx * 0.5, light); }
      } else if (rv.kind === 'ridges') {
        for (const s of [-1, 1]) {
          // Swept pointed ear blades over the approved ear, in skin tone.
          h.add(cone(0.018, 0.086, 8), m.skin, s * 0.166, 0.048, -0.03, -0.5, 0, -s * 0.46);
          h.add(new THREE.SphereGeometry(1, 8, 4), m.skin, s * 0.165, 0.034, -0.022, -0.3, 0, -s * 0.3, 0.009, 0.042, 0.023);
          const ridge: [number, number, number, number][] = [[0.27, 0.47, 0.032, 0.30], [0.385, 0.51, 0.034, 0.12], [0.50, 0.515, 0.032, -0.12], [0.60, 0.48, 0.024, -0.42]];
          for (const [nx, ny, sx, rot] of ridge) { const [x, y, z] = facePt(s * nx, ny, 0.0026); h.add(new THREE.SphereGeometry(1, 8, 4), m.skin, x, y, z, 0, 0, s * rot, sx, 0.0030, 0.0032, dark); }
        }
      } else if (rv.kind === 'cairn') {
        const flecks: [number, number, number, number][] = [
          [-0.62, -0.16, 0.0038, 0], [0.6, -0.2, 0.0042, 1], [-0.52, -0.32, 0.0028, 1], [0.5, -0.34, 0.0032, 0], [-0.7, -0.02, 0.0026, 0],
          [0.68, 0.0, 0.0028, 1], [-0.34, 0.5, 0.0025, 1], [0.36, 0.48, 0.0024, 0], [0.02, -0.36, 0.0022, 1], [-0.2, 0.56, 0.0020, 0], [0.19, 0.59, 0.0019, 1],
          [-0.72, -0.28, 0.0022, 0], [0.73, -0.12, 0.0020, 1], [-0.44, -0.08, 0.0018, 0], [0.46, -0.06, 0.0021, 1], [0.62, 0.42, 0.0017, 0], [-0.6, 0.41, 0.0018, 1]
        ];
        for (const [nx, ny, sx, d] of flecks) { const [x, y, z] = facePt(nx, ny); h.add(octGeo, m.skin, x, y, z, 0, 0, 0, sx, sx * 0.8, sx * 0.45, d ? dark : light); }
        // Narrow carved stone band across the brow, fitted to the forehead ellipse.
        const band = new THREE.TorusGeometry(0.132, 0.0046, 5, Math.max(18, Math.round(36 * Math.max(0.6, cfg.seg))), 1.25)
          .rotateX(Math.PI / 2).rotateY(0.625 - Math.PI / 2).translate(0, 0.102, -0.02);
        h.add(band, m.skin, 0, 0, 0, 0, 0, 0, 1.02, 1, 1.55, dark);
      }
    }
    h.build(headCore);

    // Eyes: sclera (static), live iris caps that sit on the eyeball, clear corneas and the blinking upper lids.
    {
      const segs = Math.max(10, Math.round(14 * Math.max(0.6, cfg.seg)));
      const sclera = mergeGeometries([-1, 1].map((sx) => place(new THREE.SphereGeometry(ER, segs, Math.max(8, Math.round(segs * 0.72))), sx * EX, EY, EZ, 0, 0, 0, 1, 1, 0.95)), false)!;
      const sm2 = new THREE.Mesh(sclera, m.eyeWhite);
      sm2.castShadow = false; sm2.receiveShadow = false;
      headCore.add(sm2);

      // Gaze group: iris and cornea meshes pivot on the eyeball centres so the eyes can drift and make tiny saccades.
      this.eyeGaze = new THREE.Group();
      this.eyeGaze.position.set(0, EY, EZ);
      headCore.add(this.eyeGaze);
      const irisR = ER + 0.0006, theta = Math.asin(Math.min(0.98, eye.irisR / irisR));
      const iSeg = Math.max(12, Math.round(22 * Math.max(0.6, cfg.seg))), iRing = Math.max(3, Math.round(4 * Math.max(0.6, cfg.seg)));
      const irisParts: THREE.BufferGeometry[] = [], corneaParts: THREE.BufferGeometry[] = [];
      const cSeg = Math.max(10, Math.round(16 * Math.max(0.6, cfg.seg))), cRing = Math.max(6, Math.round(9 * Math.max(0.6, cfg.seg)));
      for (const sx of [-1, 1]) {
        // Both irises point forward and turn a few degrees inward, so the gaze converges on the viewer and never outward.
        irisParts.push(place(makeIrisCap(irisR, 0.95, theta, iSeg, iRing), sx * EX, 0, 0, 0, -sx * 0.055, 0));
        corneaParts.push(place(new THREE.SphereGeometry(ER + 0.0014, cSeg, cRing), sx * EX, 0, 0, 0, 0, 0, 1, 1, 0.95));
      }
      const eyes = new THREE.Mesh(mergeGeometries(irisParts, false)!, m.iris);
      eyes.castShadow = false; eyes.receiveShadow = false; eyes.renderOrder = 2;
      this.eyeGaze.add(eyes);
      const cornea = new THREE.Mesh(mergeGeometries(corneaParts, false)!, m.cornea);
      cornea.castShadow = false; cornea.receiveShadow = false; cornea.renderOrder = 3;
      this.eyeGaze.add(cornea);
    }
    // Upper lids: both in one mesh, a spherical band over each eyeball; the blink rotates it down around the eye centres.
    {
      const upper = mergeGeometries([makeLidBand(-EX, -1, true, lidSegA, lidSegB, eye), makeLidBand(EX, 1, true, lidSegA, lidSegB, eye)], false)!;
      this.lidMesh = new THREE.Mesh(upper, m.face);
      this.lidMesh.castShadow = false; this.lidMesh.receiveShadow = true;
      headCore.add(this.lidMesh);
    }
    // Upper lashes: one to three rows of thin tapered cards rooted along the upper lid margin; children of the lid mesh
    // so they blink with it. Length, lean and curl vary per lash from a seeded hash. UVs map into the lash quarter of the
    // brow texture (right 25%): dark root, fine tip.
    {
      const lpos: number[] = [], luv: number[] = [], lidx: number[] = [];
      const push = (x: number, y: number, z: number): number => { const i = lpos.length / 3; lpos.push(x, y, z); luv.push(0.9, 0.5); return i; };
      const LV0 = 0.754, LV1 = 0.996;
      const hv = (a: number, b: number): number => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
      // One dense row of fine lash cards rooted right on the lid margin: it reads as a continuous lash line, not as dots.
      const nPerRow = (this.detail === 'low' ? 14 : this.detail === 'medium' ? 20 : 28) + (eye === EYE_ANIME ? 10 : 0);
      const LW = eye === EYE_ANIME ? 1.45 : 1; // bold dark anime lash line
      for (const sx of [-1, 1]) {
        for (let i = 0; i < nPerRow; i++) {
          const sd = i + (sx > 0 ? 7 : 0);
          const h1 = hv(sd, 1), h2 = hv(sd, 2), h3 = hv(sd, 3), h4 = hv(sd, 4);
          const u = (i + 0.5 + (h1 - 0.5) * 0.35) / nPerRow, ap = -0.86 + 1.78 * u, a = ap * sx;
          const rowB = 0.0008 + h2 * 0.0016;
          const b = lidMargin(ap, true, eye) + rowB;
          const st = Math.sin(b), ct = Math.cos(b), sa = Math.sin(a), ca = Math.cos(a);
          const rr = (ER + 0.0036) * 1.02;
          const bx = sx * EX + rr * ct * sa, by = EY + rr * st, bz = EZ + rr * LID_Z * ct * ca;
          let nx2 = ct * sa, ny2 = st, nz2 = LID_Z * ct * ca; const nl = Math.hypot(nx2, ny2, nz2) || 1; nx2 /= nl; ny2 /= nl; nz2 /= nl;
          let tx = ct * ca, ty2 = 0, tz = -ct * sa; const tl = Math.hypot(tx, ty2, tz) || 1; tx /= tl; tz /= tl;
          const lift = 0.20 + 0.10 * h3;
          const len = (0.0034 + 0.0024 * u) * (0.85 + 0.30 * h3) * LW;
          const dx = nx2 * lift * 0.7 + (0.16 + 0.26 * u) * sx + (h4 - 0.5) * 0.07, dy = ny2 * lift * 0.7 + 0.30 + 0.16 * u, dz = nz2 * lift * 0.7 + 0.08;
          const wHalf = (0.00060 + 0.00022 * h2) * LW;
          const txp = bx + dx * len, typ = by + dy * len, tzp = bz + dz * len;
          const i0 = push(bx - tx * wHalf, by, bz - tz * wHalf); const i1 = push(bx + tx * wHalf, by, bz + tz * wHalf);
          // A tapered quad: the two root corners and two tip corners, the tip narrower than the root.
          const tp = push(txp - tx * wHalf * 0.3, typ, tzp - tz * wHalf * 0.3); const tpp = push(txp + tx * wHalf * 0.3, typ, tzp + tz * wHalf * 0.3);
          luv[i0 * 2] = LV0; luv[i0 * 2 + 1] = 0.02; luv[i1 * 2] = LV1; luv[i1 * 2 + 1] = 0.02;
          luv[tp * 2] = LV0; luv[tp * 2 + 1] = 0.98; luv[tpp * 2] = LV1; luv[tpp * 2 + 1] = 0.98;
          lidx.push(i0, i1, tpp, i0, tpp, tp);
        }
      }
      const lg = new THREE.BufferGeometry();
      lg.setAttribute('position', new THREE.Float32BufferAttribute(lpos, 3));
      lg.setAttribute('uv', new THREE.Float32BufferAttribute(luv, 2));
      lg.setIndex(lidx); lg.computeVertexNormals();
      const lash = new THREE.Mesh(lg, m.brow);
      lash.castShadow = false; lash.receiveShadow = false;
      this.lidMesh.add(lash);
    }
    // Brows: alpha hair cards that hug the brow ridge, in one draw.
    {
      const parts: THREE.BufferGeometry[] = [];
      const n = this.detail === 'low' ? 10 : this.detail === 'medium' ? 11 : 12;
      for (const sx of [-1, 1]) {
        const pos: number[] = [], uv: number[] = [], idx: number[] = [];
        const P = (u: number): [number, number, number] => {
          const nx = (1 - u) * (1 - u) * 0.12 + 2 * u * (1 - u) * 0.40 + u * u * 0.70;
          const ny = (1 - u) * (1 - u) * 0.30 + 2 * u * (1 - u) * 0.40 + u * u * 0.27;
          return [nx, ny, Math.sqrt(Math.max(0.02, 1 - nx * nx - ny * ny))];
        };
        for (let i = 0; i <= n; i++) {
          const u = i / n; const c = P(u);
          const d2 = P(Math.min(1, u + 0.02)), d1 = P(Math.max(0, u - 0.02));
          let tx = d2[0] - d1[0], ty = d2[1] - d1[1]; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
          const hx = -ty, hy = tx;
          const hwB = 0.040 * Math.pow(1 - u, 0.55) + 0.008;
          for (let ci = 0; ci < 3; ci++) {
            const off = (ci - 1) * hwB;
            const bx = c[0] + hx * off, by = c[1] + hy * off;
            const bz = Math.sqrt(Math.max(0.02, 1 - bx * bx - by * by));
            const [px, py, pz] = headSculpt(sx * bx, by, bz);
            const nl = Math.hypot(bx / HR.x, by / HR.y, bz / HR.z) || 1;
            const lift = 0.0020 + 0.0012 * (ci === 1 ? 1 : 0.35) + 0.0008 * Math.sin(u * Math.PI);
            pos.push(px + (bx / HR.x) / nl * sx * lift, py + (by / HR.y) / nl * lift, pz + (bz / HR.z) / nl * lift);
            uv.push(u, 1 - ci / 2);
          }
        }
        for (let i = 0; i < n; i++) for (let ci = 0; ci < 2; ci++) {
          const a = i * 3 + ci, bb = a + 3;
          idx.push(a, bb, a + 1, bb, bb + 1, a + 1);
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        g.setIndex(idx); g.computeVertexNormals();
        parts.push(g);
      }
      const browMesh = new THREE.Mesh(mergeGeometries(parts, false)!, m.brow);
      browMesh.castShadow = false; browMesh.receiveShadow = true;
      headCore.add(browMesh);
      this.browMesh = browMesh;
    }
    // Wet line of both lids, tear ducts and the dark outer eye corners (lip material, one draw).
    {
      const parts: THREE.BufferGeometry[] = [];
      const band = (sx: number, upper: boolean): THREE.BufferGeometry => {
        const segsA = 10, pos: number[] = [], uv: number[] = [], idx: number[] = [];
        const R = ER + 0.0007;
        for (let i = 0; i <= segsA; i++) {
          const ap = -0.9 + 1.8 * (i / segsA), a = ap * sx, m0 = lidMargin(ap, upper, eye);
          const bs = upper ? [m0 - 0.055, m0 + 0.02] : [m0, m0 + 0.06];
          for (let j = 0; j < 2; j++) {
            const b = bs[j];
            pos.push(sx * EX + R * Math.cos(b) * Math.sin(a), EY + R * Math.sin(b), EZ + R * LID_Z * Math.cos(b) * Math.cos(a));
            uv.push(0, 0);
          }
        }
        for (let i = 0; i < segsA; i++) { const a0 = i * 2, b0 = a0 + 2; idx.push(a0, b0, a0 + 1, b0, b0 + 1, a0 + 1); }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        g.setIndex(idx); g.computeVertexNormals();
        return g;
      };
      for (const sx of [-1, 1]) {
        parts.push(band(sx, true), band(sx, false));
        // Caruncle (pink inner corner), outer corner shade, and a small tear meniscus resting on the lower lid edge.
        parts.push(place(new THREE.SphereGeometry(1, 7, 5), sx * (EX - 0.0245), EY - 0.003, EZ + 0.0152, 0, 0, sx * 0.35, 0.0054, 0.0044, 0.0050));
        parts.push(place(new THREE.SphereGeometry(1, 6, 4), sx * (EX + 0.0255), EY + 0.002, EZ + 0.0125, 0, 0, 0, 0.0038, 0.0068, 0.004));
        parts.push(place(new THREE.SphereGeometry(1, 6, 4), sx * (EX - 0.0155), EY - 0.0085, EZ + 0.0215, 0, 0, sx * 0.3, 0.0058, 0.0015, 0.0026));
      }
      const lipMesh = new THREE.Mesh(mergeGeometries(parts, false)!, m.lip);
      lipMesh.castShadow = false; lipMesh.receiveShadow = true;
      headCore.add(lipMesh);
    }

    // ---------- Hair: dark scalp under-layer, alpha strand shell, swept crown, sides, fringe and long shoulder locks
    const hairRoot = new THREE.Group();
    headCore.add(hairRoot);
    const scalpSeg = this.detail === 'low' ? 12 : this.detail === 'medium' ? 22 : 26;
    const scalpRings = this.detail === 'high' ? 5 : 4;
    const hb = mk();
    hb.add(makeScalpGeo(scalpSeg, scalpRings, 0.005, 1, 0, 0.02), m.hair, 0, 0, 0);
    const shell = new THREE.Mesh(makeScalpGeo(scalpSeg, Math.max(3, scalpRings - 1), 0.012, 2, Math.PI, 0.09), m.hairShell);
    shell.castShadow = false; shell.receiveShadow = true;
    hairRoot.add(shell);
    if (skater) shell.visible = false;

    // Flow cards in two groups (back/crown pivots at the crown, front/face-framing pivots at the crown-front).
    const backPivot = new THREE.Vector3(0, 0.16, -0.07), frontPivot = new THREE.Vector3(0, 0.16, -0.01);
    this.hairBack.position.copy(backPivot);
    this.hairFront.position.copy(frontPivot);
    hairRoot.add(this.hairBack, this.hairFront);
    // Strand-card system. Layers: crown swept from a side part, a second top layer that closes the gaps, a hairline
    // layer, side locks that frame the face, long back locks and a few flyaways. Each anchor card is a three-column
    // card; thin two-column cards are added between them so the silhouette breaks into strands instead of flat ribbons.
    const backCards: { g: THREE.BufferGeometry; prio: number }[] = [], frontCards: { g: THREE.BufferGeometry; prio: number }[] = [];
    // Deterministic random (mulberry32) so every preset and every test builds the same hair.
    let _sd = 0x1a2b3c4d;
    const rnd = (): number => { _sd = (_sd + 0x6D2B79F5) | 0; let t = Math.imul(_sd ^ (_sd >>> 15), 1 | _sd); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const C = (front: boolean, p0: [number, number, number], d0: [number, number, number], len: number, w0: number, w1: number, lift0: number, lift1: number, grav: number, curl: number, segs: number, seed: number, prio: number, cols: number): void => {
      const arr = front ? frontCards : backCards; const pivot = front ? frontPivot : backPivot;
      const g = flowCard(p0, d0, len, w0, w1, lift0, lift1, grav, curl, segs, seed, cols);
      g.translate(-pivot.x, -pivot.y, -pivot.z);
      arr.push({ g, prio });
    };
    // Thin card that breaks up an anchor: same flow, jittered root, weaker width, one column pair.
    const T = (front: boolean, p0: [number, number, number], d0: [number, number, number], len: number, w0: number, w1: number, lift0: number, lift1: number, grav: number, curl: number, segs: number, seed: number, prio = 1): void => {
      const p: [number, number, number] = [p0[0] + (rnd() - 0.5) * 0.16, p0[1] + (rnd() - 0.5) * 0.10, p0[2] + (rnd() - 0.5) * 0.14];
      const dd: [number, number, number] = [d0[0] + (rnd() - 0.5) * 0.30, d0[1] + (rnd() - 0.5) * 0.16, d0[2] + (rnd() - 0.5) * 0.24];
      C(front, p, dd, len * (0.86 + rnd() * 0.30), w0 * (0.72 + rnd() * 0.30), w1 * (0.6 + rnd() * 0.3), lift0 + (rnd() - 0.3) * 0.012, lift1 + (rnd() - 0.2) * 0.016, grav + (rnd() - 0.5) * 0.12, curl + (rnd() - 0.5) * 0.10, segs, seed + 300, prio, 3);
    };
    // Crown: swept from a side part on his right across the top and back, lying close to the skull (two layers).
    C(false, [-0.30, 0.70, 0.62], [0.58, 0.30, -0.72], 0.30, 0.135, 0.045, 0.010, 0.042, 0.42, 0.04, 5, 1, 0, 3);
    C(false, [-0.34, 0.86, 0.36], [0.58, 0.10, -0.80], 0.34, 0.14, 0.048, 0.010, 0.046, 0.44, 0.03, 5, 2, 0, 3);
    C(false, [-0.36, 0.90, 0.02], [0.52, -0.22, -0.82], 0.36, 0.145, 0.05, 0.010, 0.048, 0.48, 0.02, 6, 3, 0, 3);
    C(false, [-0.34, 0.80, -0.38], [0.40, -0.55, -0.72], 0.36, 0.14, 0.05, 0.010, 0.046, 0.56, 0.0, 6, 4, 0, 3);
    C(false, [0.02, 0.86, 0.50], [0.58, 0.26, -0.78], 0.30, 0.135, 0.045, 0.010, 0.042, 0.40, 0.04, 5, 5, 0, 3);
    C(false, [0.30, 0.82, 0.42], [0.44, 0.10, -0.88], 0.32, 0.14, 0.046, 0.010, 0.042, 0.44, 0.03, 5, 6, 0, 3);
    C(false, [0.52, 0.72, 0.20], [0.25, -0.25, -0.90], 0.34, 0.135, 0.045, 0.010, 0.044, 0.50, 0.0, 5, 7, 0, 3);
    C(false, [0.42, 0.84, -0.22], [0.20, -0.45, -0.85], 0.36, 0.135, 0.048, 0.010, 0.046, 0.54, -0.03, 6, 8, 0, 3);
    C(false, [-0.62, 0.62, 0.36], [-0.24, 0.10, -0.95], 0.32, 0.12, 0.04, 0.010, 0.040, 0.44, 0.04, 5, 9, 0, 3);
    C(false, [-0.66, 0.52, -0.20], [-0.20, -0.40, -0.88], 0.34, 0.12, 0.04, 0.010, 0.042, 0.52, -0.03, 5, 10, 0, 3);
    // Second top layer: a little shorter, offset between the first, to close every gap on the crown.
    C(false, [-0.16, 0.74, 0.62], [0.62, 0.18, -0.76], 0.28, 0.13, 0.042, 0.016, 0.040, 0.42, 0.04, 5, 51, 2, 3);
    C(false, [-0.14, 0.88, 0.32], [0.60, -0.04, -0.80], 0.30, 0.135, 0.045, 0.016, 0.040, 0.45, 0.03, 5, 52, 2, 3);
    C(false, [-0.12, 0.88, -0.08], [0.52, -0.32, -0.80], 0.32, 0.135, 0.045, 0.016, 0.041, 0.50, 0.02, 6, 53, 2, 3);
    C(false, [0.18, 0.88, 0.36], [0.46, -0.06, -0.86], 0.30, 0.135, 0.042, 0.015, 0.040, 0.44, 0.03, 5, 54, 2, 3);
    C(false, [0.46, 0.80, 0.02], [0.26, -0.36, -0.88], 0.32, 0.13, 0.042, 0.015, 0.040, 0.50, 0.0, 5, 55, 2, 3);
    C(false, [-0.48, 0.74, 0.40], [0.20, 0.08, -0.94], 0.30, 0.125, 0.04, 0.015, 0.038, 0.44, 0.04, 5, 56, 2, 3);
    C(false, [0.66, 0.64, 0.02], [-0.06, -0.10, -0.96], 0.30, 0.12, 0.04, 0.014, 0.038, 0.48, 0.02, 5, 57, 2, 3);
    C(false, [-0.70, 0.66, 0.0], [0.04, -0.10, -0.96], 0.30, 0.12, 0.04, 0.014, 0.038, 0.48, 0.02, 5, 58, 2, 3);
    // Thin strands that ride on the crown and break the ribbons into locks.
    T(false, [-0.30, 0.74, 0.60], [0.60, 0.26, -0.74], 0.30, 0.10, 0.03, 0.016, 0.050, 0.42, 0.05, 5, 101);
    T(false, [-0.34, 0.88, 0.34], [0.60, 0.08, -0.80], 0.35, 0.10, 0.03, 0.018, 0.052, 0.44, 0.03, 5, 102);
    T(false, [-0.12, 0.86, -0.10], [0.52, -0.34, -0.80], 0.33, 0.10, 0.03, 0.018, 0.048, 0.50, 0.02, 6, 103);
    T(false, [0.04, 0.88, 0.48], [0.58, 0.26, -0.78], 0.31, 0.10, 0.03, 0.016, 0.046, 0.40, 0.05, 5, 104);
    T(false, [0.30, 0.84, 0.40], [0.44, 0.10, -0.88], 0.33, 0.10, 0.03, 0.016, 0.046, 0.44, 0.04, 5, 105);
    T(false, [0.48, 0.74, 0.18], [0.25, -0.25, -0.90], 0.35, 0.10, 0.03, 0.016, 0.048, 0.50, 0.0, 5, 106);
    T(false, [0.44, 0.84, -0.24], [0.20, -0.45, -0.85], 0.37, 0.10, 0.03, 0.016, 0.050, 0.54, -0.04, 6, 107);
    T(false, [-0.64, 0.60, 0.34], [-0.24, 0.10, -0.95], 0.33, 0.095, 0.03, 0.016, 0.046, 0.44, 0.05, 5, 108);
    T(false, [-0.66, 0.54, -0.18], [-0.20, -0.40, -0.88], 0.35, 0.095, 0.03, 0.016, 0.046, 0.52, -0.03, 5, 109);
    T(false, [0.68, 0.62, 0.02], [-0.06, -0.10, -0.96], 0.31, 0.095, 0.03, 0.016, 0.042, 0.48, 0.02, 5, 110);
    T(false, [-0.70, 0.64, -0.02], [0.04, -0.10, -0.96], 0.31, 0.095, 0.03, 0.016, 0.042, 0.48, 0.02, 5, 111);
    // Hairline layer: cards rooted on the front hairline sweeping across and back over the forehead, plus two lifted quiff cards.
    C(true, [-0.34, 0.60, 0.72], [0.72, 0.20, -0.60], 0.20, 0.12, 0.04, 0.010, 0.034, 0.22, 0.05, 5, 11, 0, 3);
    C(true, [-0.08, 0.62, 0.76], [0.76, 0.16, -0.58], 0.22, 0.105, 0.036, 0.010, 0.036, 0.22, 0.05, 5, 12, 0, 3);
    C(true, [0.18, 0.62, 0.74], [0.68, 0.08, -0.68], 0.24, 0.105, 0.036, 0.010, 0.036, 0.26, 0.04, 5, 13, 0, 3);
    C(true, [0.42, 0.58, 0.66], [0.52, -0.10, -0.80], 0.26, 0.095, 0.034, 0.010, 0.034, 0.34, 0.02, 5, 14, 0, 3);
    C(true, [-0.52, 0.58, 0.60], [-0.40, 0.12, -0.88], 0.24, 0.09, 0.034, 0.010, 0.034, 0.34, 0.02, 5, 15, 0, 3);
    C(true, [-0.10, 0.66, 0.74], [0.55, 0.48, -0.58], 0.24, 0.095, 0.036, 0.020, 0.066, 0.12, 0.06, 5, 16, 2, 3);
    C(true, [0.16, 0.66, 0.72], [0.60, 0.42, -0.64], 0.26, 0.095, 0.036, 0.020, 0.062, 0.13, 0.06, 5, 17, 2, 3);
    // Thin fringe strands from the hairline: they cross the brow line and the temple.
    T(true, [-0.26, 0.62, 0.74], [0.80, -0.02, -0.30], 0.17, 0.07, 0.028, 0.014, 0.030, 0.50, 0.07, 4, 121);
    T(true, [-0.04, 0.63, 0.77], [0.80, -0.06, -0.30], 0.18, 0.07, 0.028, 0.014, 0.030, 0.52, 0.06, 4, 122);
    T(true, [0.20, 0.62, 0.74], [0.70, -0.16, -0.40], 0.19, 0.07, 0.028, 0.014, 0.030, 0.54, 0.05, 4, 123);
    T(true, [0.40, 0.58, 0.68], [0.46, -0.30, -0.62], 0.19, 0.07, 0.028, 0.014, 0.030, 0.58, 0.04, 4, 124);
    T(true, [-0.46, 0.58, 0.62], [-0.36, -0.10, -0.76], 0.18, 0.07, 0.028, 0.014, 0.030, 0.52, 0.03, 4, 125);
    // Sides: both sides flow down and back over the temples and behind the ears; wisps frame the face.
    for (const s of [-1, 1]) {
      const k = s > 0 ? 20 : 0;
      C(true, [s * 0.72, 0.44, 0.50], [s * 0.26, -0.28, -0.90], 0.30, 0.10, 0.036, 0.010, 0.032, 0.45, 0.03, 5, k + 1, 0, 3);
      C(true, [s * 0.82, 0.30, 0.36], [s * 0.12, -0.46, -0.86], 0.30, 0.09, 0.036, 0.010, 0.030, 0.55, 0.02, 6, k + 2, 0, 3);
      C(true, [s * 0.66, 0.50, 0.56], [s * 0.22, -0.86, 0.04], 0.23, 0.05, 0.022, 0.010, 0.024, 0.82, s * 0.04, 5, k + 3, 0, 3);
      C(true, [s * 0.60, 0.54, 0.64], [s * 0.55, -0.16, -0.80], 0.24, 0.09, 0.032, 0.010, 0.030, 0.42, 0.03, 5, k + 8, 0, 3);
      C(true, [s * 0.78, 0.68, 0.10], [0, -0.35, -0.94], 0.30, 0.125, 0.04, 0.009, 0.022, 0.5, 0.02, 5, k + 9, 0, 3);
      C(false, [s * 0.96, 0.34, -0.05], [0, -0.75, -0.65], 0.30, 0.115, 0.04, 0.009, 0.024, 0.6, 0.02, 5, k + 10, 0, 3);
      C(false, [s * 0.86, 0.55, 0.05], [0, -0.45, -0.85], 0.30, 0.09, 0.03, 0.012, 0.034, 0.5, 0.03, 5, k + 4, 0, 3);
      C(false, [s * 0.82, 0.60, -0.36], [-s * 0.05, -0.5, -0.85], 0.32, 0.095, 0.03, 0.012, 0.034, 0.5, 0.0, 5, k + 5, 0, 3);
      C(false, [s * 0.70, 0.36, 0.25], [s * 0.15, -0.80, -0.45], 0.34, 0.09, 0.03, 0.011, 0.034, 0.6, 0.03, 6, k + 6, 0, 3);
      // long shoulder-front lock falling from behind the ear onto the chest
      C(true, [s * 0.86, 0.18, 0.30], [s * 0.04, -0.85, 0.22], 0.50, 0.060, 0.026, 0.030, 0.044, 0.95, -s * 0.08, 7, k + 7, 0, 3);
      // thin companion strands on the sides and the temple
      T(true, [s * 0.74, 0.44, 0.50], [s * 0.26, -0.28, -0.90], 0.30, 0.08, 0.028, 0.012, 0.034, 0.45, 0.04, 5, k + 101);
      T(true, [s * 0.82, 0.30, 0.36], [s * 0.12, -0.46, -0.86], 0.31, 0.075, 0.028, 0.012, 0.032, 0.55, 0.02, 6, k + 102);
      T(true, [s * 0.80, 0.66, 0.12], [0, -0.36, -0.94], 0.31, 0.085, 0.028, 0.012, 0.028, 0.52, 0.02, 5, k + 104);
      T(true, [s * 0.86, 0.20, 0.30], [s * 0.04, -0.85, 0.22], 0.50, 0.055, 0.022, 0.032, 0.056, 0.95, -s * 0.08, 7, k + 106);
    }
    // Back: long shoulder-length locks, outer layer then inner layer.
    {
      const br = (a: number, ny: number): [number, number, number] => { const c = Math.sqrt(1 - ny * ny); return [c * Math.sin(a), ny, c * Math.cos(a)]; };
      for (let i = 0; i < 7; i++) {
        const u = (i + 0.5) / 7, a = Math.PI * 0.62 + u * Math.PI * 0.76;
        const p0: [number, number, number] = br(a, 0.36 - 0.16 * Math.sin(u * Math.PI)); const d0: [number, number, number] = [Math.sin(a) * 0.35, -0.75, Math.cos(a) * 0.35];
        C(false, p0, d0, 0.56 + 0.09 * Math.sin(i * 2.1), 0.11, 0.05, 0.035, 0.075, 0.85, i % 2 ? 0.1 : -0.08, 7, 30 + i, 0, 3);
      }
      for (let i = 0; i < 5; i++) {
        const u = (i + 0.5) / 5, a = Math.PI * 0.72 + u * Math.PI * 0.56;
        C(false, br(a, 0.12), [Math.sin(a) * 0.3, -0.9, Math.cos(a) * 0.3], 0.42 + 0.06 * Math.sin(i * 1.7), 0.105, 0.046, 0.022, 0.05, 0.9, i % 2 ? -0.08 : 0.08, 6, 40 + i, 2, 3);
      }
    }
    // Flyaways: a few very thin short cards lifted off the crown to break the silhouette.
    // Preset thinning: high keeps every strand card; medium keeps prio 0 all, every other prio 1 and every second prio 2;
    // low keeps prio 0 and every fifth prio 1 (no second top layer, no flyaways).
    const keepCard = (list: { g: THREE.BufferGeometry; prio: number }[], i: number): boolean => {
      const p = list[i].prio;
      if (cfg.hair >= 0.99) return true;
      if (cfg.hair >= 0.6) return p === 0 ? true : p === 1 ? i % 2 === 0 : i % 2 === 0;
      return p === 0 ? i % 4 !== 3 : false;
    };
    {
      const bk = backCards.filter((_, i) => keepCard(backCards, i)).map((c) => c.g);
      const backMesh = new THREE.Mesh(mergeGeometries(bk, false)!, m.hairCard);
      backMesh.castShadow = false; backMesh.receiveShadow = true;
      this.hairBack.add(backMesh);
      const fr = frontCards.filter((_, i) => keepCard(frontCards, i)).map((c) => c.g);
      const frontMesh = new THREE.Mesh(mergeGeometries(fr, false)!, m.hairCard);
      frontMesh.castShadow = false; frontMesh.receiveShadow = true;
      this.hairFront.add(frontMesh);
      this.hairCardCount = bk.length + fr.length;
      {
        // Spiky anime hair for every look: the long flow cards are hidden and a set of chunky flattened spikes take
        // their place: a side-swept fringe under the headgear, side locks in front of the ears and short flips around
        // the back and nape. One hair-material bin (same draw budget), roots on the skull surface.
        this.hairBack.visible = false; this.hairFront.visible = false; this.hairCardCount = 0;
        const hsp = hb; // scalp and spikes merge into one hair draw
        let spAll = 0, spKeep = 0;
        const spike = (rx: number, ry: number, rz: number, lx: number, ly: number, lz: number, len: number, w: number, flat: number, bend: number): void => {
          const idx = spAll++;
          // A raised hood covers the head: no spikes poking through the cloth.
          if (hoodUp) return;
          // LOD: medium and low keep fewer spikes (the fringe and side locks are kept first).
          if (this.detail === 'medium' && idx % 4 === 0) return;
          if (this.detail === 'low' && idx % 2 === 1) return;
          spKeep++;
          const k = 1 / Math.hypot(rx / HR.x, ry / HR.y, rz / HR.z);
          const g = cone(w, len, 6).clone();
          g.translate(0, len * 0.5, 0);
          g.scale(1, 1, flat);
          const pa = g.attributes.position;
          for (let i = 0; i < pa.count; i++) { const t = pa.getY(i) / len; pa.setZ(i, pa.getZ(i) - bend * t * t * len); }
          g.computeVertexNormals();
          const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(lx, ly, lz).normalize());
          g.applyQuaternion(q);
          g.translate(rx * k * 0.96, ry * k * 0.96, rz * k * 0.96);
          hsp.add(g, m.hair, 0, 0, 0);
        };
        // Soft fringe: short tapered 3D locks that sit on the forehead from under the hat rim to just above the brow
        // line. Each lock follows the sculpted skull between two (azimuth, height) points and has an elliptical
        // cross-section, wide across the forehead and thick along the skull normal, so it has real volume and rounded
        // normals (soft shading and strand sheen) instead of a flat black card. The open root end stays buried in the
        // scalp under the rim, so the fringe never crosses the eyes. Azimuth 0 is the face front, +x is his left.
        let flAll = 0;
        const fringeLock = (a0: number, ny0: number, a1: number, ny1: number, w0: number, w1: number, th0: number, th1: number): void => {
          const idx = flAll++;
          if (hoodUp) return;
          // LOD: low keeps the three centre locks only (the outer locks are tiny at that distance).
          if (this.detail === 'low' && (idx === 0 || idx === 4)) return;
          spKeep++;
          const segs = this.detail === 'high' ? 3 : 2;
          const sides = this.detail === 'low' ? 4 : 5;
          const spine: THREE.Vector3[] = [], nrms: THREE.Vector3[] = [];
          for (let i = 0; i <= segs; i++) {
            const t = i / segs;
            const a = a0 + (a1 - a0) * t, ny = ny0 + (ny1 - ny0) * t;
            const c = Math.sqrt(Math.max(0, 1 - ny * ny));
            const nx = c * Math.sin(a), nz = c * Math.cos(a);
            const sp = headSculpt(nx, ny, nz);
            const n = new THREE.Vector3(nx / HR.x, ny / HR.y, nz / HR.z).normalize();
            const lift = 0.005 + 0.004 * t + 0.005 * Math.sin(Math.PI * t);
            spine.push(new THREE.Vector3(sp[0], sp[1], sp[2]).addScaledVector(n, lift));
            nrms.push(n);
          }
          const pos: number[] = [], uv: number[] = [], idxs: number[] = [];
          for (let i = 0; i < segs; i++) {
            const t = i / segs;
            const tan = spine[Math.min(segs, i + 1)].clone().sub(spine[Math.max(0, i - 1)]).normalize();
            const side = new THREE.Vector3().crossVectors(nrms[i], tan).normalize();
            const w = w0 + (w1 - w0) * Math.pow(t, 0.8), th = th0 + (th1 - th0) * Math.pow(t, 0.8);
            for (let k = 0; k < sides; k++) {
              const phi = (k / sides) * Math.PI * 2;
              const cw = Math.cos(phi) * w, sw = Math.sin(phi) * th;
              pos.push(spine[i].x + side.x * cw + nrms[i].x * sw, spine[i].y + side.y * cw + nrms[i].y * sw, spine[i].z + side.z * cw + nrms[i].z * sw);
              uv.push(k / sides, 1 - t);
            }
          }
          const tipI = segs * sides;
          pos.push(spine[segs].x, spine[segs].y, spine[segs].z); uv.push(0.5, 0);
          for (let i = 0; i < segs - 1; i++) for (let k = 0; k < sides; k++) {
            const a = i * sides + k, b = (i + 1) * sides + k, a1 = i * sides + (k + 1) % sides, b1 = (i + 1) * sides + (k + 1) % sides;
            idxs.push(a, a1, b, a1, b1, b);
          }
          const last = (segs - 1) * sides;
          for (let k = 0; k < sides; k++) idxs.push(last + k, last + (k + 1) % sides, tipI);
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
          g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
          g.setIndex(idxs); g.computeVertexNormals();
          hsp.add(g, m.hair, 0, 0, 0);
        };
        // Fringe row, swept from the part on his right toward his left (+x). The roots sit at the hairline under any
        // hat rim or circlet ring; the tips end around headCore y 0.09-0.10, above the brows and the eye tops.
        fringeLock(-0.78, 0.61, -0.70, 0.545, 0.022, 0.006, 0.008, 0.0035);
        fringeLock(-0.42, 0.625, -0.24, 0.455, 0.026, 0.007, 0.009, 0.004);
        fringeLock(-0.10, 0.635, 0.10, 0.445, 0.027, 0.007, 0.009, 0.004);
        fringeLock(0.24, 0.625, 0.40, 0.46, 0.026, 0.007, 0.009, 0.004);
        fringeLock(0.62, 0.61, 0.72, 0.55, 0.022, 0.006, 0.008, 0.0035);
        // Side locks: longer, thicker tufts each side in front of the ear, pointing down and out.
        for (const sx of [-1, 1]) {
          // Side locks: soft strands that fall down along the temple and cheek hugging the head, not flat fins.
          spike(sx * 0.86, 0.46, 0.36, sx * 0.13, -0.96, 0.22, 0.135, 0.032, 0.56, 0.30);
          spike(sx * 0.92, 0.40, -0.04, sx * 0.09, -0.97, -0.10, 0.130, 0.030, 0.56, 0.26);
          spike(sx * 0.84, 0.42, -0.42, sx * 0.08, -0.94, -0.28, 0.115, 0.028, 0.56, 0.24);
          // Back-of-head flips below the beanie and short tufts at the temples.
          spike(sx * 0.62, 0.46, -0.64, sx * 0.36, -0.70, -0.62, 0.130, 0.038, 0.5, 0.24);
          spike(sx * 0.28, 0.44, -0.88, sx * 0.10, -0.80, -0.60, 0.140, 0.038, 0.5, 0.22);
          spike(sx * 0.80, 0.62, -0.26, sx * 0.28, -0.76, -0.36, 0.085, 0.026, 0.56, 0.20);
        }
        // Nape centre flip.
        spike(0.0, 0.40, -0.92, 0.04, -0.86, -0.50, 0.115, 0.036, 0.5, 0.20);
        hsp.build(hairRoot, false);
        this.hairCardCount = spKeep;
      }
    }

    // Fitted gold circlet that follows the skull surface, with the diamond brow ornament and the brow gem.
    if (trim && look.head === 'circlet') {
      const hc = mk();
      const cs = this.detail === 'low' ? 16 : this.detail === 'medium' ? 40 : 56, ringN = 6;
      const cpos: number[] = [], cidx: number[] = [];
      for (let i = 0; i <= cs; i++) {
        const a = (i / cs) * Math.PI * 2;
        const ny = 0.555 + 0.03 * (1 - Math.cos(a)) * 0.5;
        const c = Math.sqrt(1 - ny * ny);
        const nx = c * Math.sin(a), nz = c * Math.cos(a);
        const [px, py, pz] = headSculpt(nx, ny, nz);
        let ox = nx / HR.x, oz = nz / HR.z; const ol = Math.hypot(ox, oz) || 1; ox /= ol; oz /= ol;
        const cx0 = px + ox * 0.006, cz0 = pz + oz * 0.006;
        for (let j = 0; j < ringN; j++) {
          const th = (j / ringN) * Math.PI * 2;
          cpos.push(cx0 + ox * 0.0045 * Math.cos(th), py + 0.011 * Math.sin(th), cz0 + oz * 0.0045 * Math.cos(th));
        }
      }
      for (let i = 0; i < cs; i++) for (let j = 0; j < ringN; j++) {
        const a0 = i * ringN + j, a1 = i * ringN + (j + 1) % ringN, b0 = a0 + ringN, b1 = a1 + ringN;
        cidx.push(a0, b0, a1, b0, b1, a1);
      }
      const cg = new THREE.BufferGeometry();
      cg.setAttribute('position', new THREE.Float32BufferAttribute(cpos, 3));
      cg.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(cpos.length / 3 * 2), 2));
      cg.setIndex(cidx); cg.computeVertexNormals();
      hc.g(cg, 0, 0, 0);
      const [fx, fy, fz] = headSculpt(0, 0.545, Math.sqrt(1 - 0.545 * 0.545));
      hc.g(rbox(0.046, 0.046, 0.02, 0.008), fx, fy, fz + 0.011, -0.18, 0, Math.PI / 4);
      hc.add(octGeo, m.gem, fx, fy + 0.002, fz + 0.023, 0, 0, 0, 0.018, 0.022, 0.014);
      hc.build(headCore, false);
    }
    // Class headgear (crown, tiara or antlers).
    if (trim && look.head !== 'circlet' && look.head !== 'none') {
      const hk = mk();
      kitHeadgear(hk, look, kit);
      hk.build(this.head, false);
    }
    // Knit beanie in the line's cloth colour with a folded accent cuff and a gold ring stripe, for looks without
    // class headgear (crown, tiara, antlers or hood). The spiky fringe stays visible below the cuff. Low detail keeps
    // only the knit cap (one draw).
    if (look.head === 'none' && !hoodUp) {
      const hk = mk();
      hk.add(sph(24, 16), m.cloth, 0, 0.215, -0.006, 0.06, 0, 0, 0.126, 0.092, 0.145);
      hk.add(cyl(0.121, 0.131, 0.055, 22, true), m.cloth, 0, 0.162, -0.006, 0.06, 0, 0, 1, 1, 1.14);
      if (trim && !rich) {
        // Cream knit beanie cuff in matte cloth; no gold stripe.
        hk.add(tor(0.124, 0.025, 26, 8), m.matte, 0, 0.178, -0.006, Math.PI / 2 + 0.06, 0, 0, 1.0, 1.16, 1.0, cream);
      }
      hk.build(this.head, false);
    }


    // ============================================================ ARMS
    // Slightly broader shoulders on the skater look (masculine read); other looks keep the base shoulder width.
    const armX = 0.334;
    this.armL.position.set(-armX, 0.615, 0.0);
    this.armR.position.set(armX, 0.615, 0.0);
    this.torso.add(this.armL, this.armR);
    for (const [arm, fore, sx] of [[this.armL, this.foreL, -1], [this.armR, this.foreR, 1]] as [THREE.Group, THREE.Group, number][]) {
      const ab = mk();
      {
        // Human arm in the jacket sleeve: a rounded deltoid cap that bulges at the shoulder and tucks into the torso
        // slope, a fuller bicep at the front and triceps at the back, then a taper to the elbow. The top leans inward
        // over the trapezius so there is no set-in seam step; only light cloth creases near the elbow. No armor here.
        const segS = Math.max(12, Math.round(18 * Math.max(0.55, cfg.seg)));
        const sl = sx; // lean direction: the sleeve top tucks inward toward the neck on each side
        // One smooth rounded sleeve: the top starts tucked inside the trapezius, swells out into a round deltoid cap
        // that curves down from the shoulder, carries a fuller bicep at the front and triceps at the back, then tapers
        // gently to the elbow. Very light broad folds only (no ring creases, no banding), so the cloth reads soft.
        // The sleeve narrows at the elbow on the FRONT only (the inner elbow crease) while the back stays full over the
        // olecranon, so the elbow bends like a real arm: convex at the back, creased at the front. The forearm loft
        // continues the exact same radius curve at the sides and back, so the two lofts meet tangentially with one weave
        // density and the elbow reads as one soft fold, never a ring or a bracelet.
        // Near the elbow the sleeve ends in a soft rolled fold of cloth (a rounded lip that swells, then curls in
        // toward the forearm), like fabric bunched at a bent elbow. The forearm sleeve tucks inside this roll, so the
        // joint is hidden under soft cloth with a rounded edge: no flat hem, no ring, no bracelet.
        ab.add(loftClothGeo([
          // Closed, rounded elbow bulb centred on the elbow pivot (arm local y -0.44): the sleeve keeps its full radius
          // around the joint at every bend angle, so the forearm rotates inside it instead of meeting an open rim.
          // The profile carries the folds in the cloth itself: a defined crease roll across the back (outer elbow) and a
          // smaller inward fold across the front (inner elbow), rather than separate stuck-on lumps.
          [-0.507, 0.005, 0.006, -0.002 * sl, -0.004, 0.007],
          [-0.485, 0.058, 0.060, -0.006 * sl, -0.004, 0.064],
          [-0.4635, 0.074, 0.077, -0.008 * sl, -0.004, 0.080],
          [-0.448, 0.079, 0.079, -0.009 * sl, -0.005, 0.083],
          [-0.4264, 0.080, 0.091, -0.010 * sl, -0.004, 0.103],
          [-0.4048, 0.080, 0.089, -0.010 * sl, -0.003, 0.081],
          [-0.3832, 0.077, 0.081, -0.010 * sl, -0.001, 0.080],
          [-0.36, 0.076, 0.082, -0.010 * sl, 0.0, 0.080],
          [-0.29, 0.081, 0.091, -0.012 * sl, 0.002, 0.085], [-0.21, 0.089, 0.098, -0.014 * sl, 0.003, 0.09],
          [-0.14, 0.095, 0.102, -0.014 * sl, 0.003, 0.096], [-0.09, 0.099, 0.105, -0.018 * sl, 0.002, 0.1],
          [-0.05, 0.102, 0.106, -0.03 * sl, 0.001, 0.102], [-0.01, 0.101, 0.101, -0.058 * sl, 0.0, 0.1],
          [0.02, 0.097, 0.097, -0.09 * sl, -0.001, 0.096], [0.045, 0.086, 0.086, -0.12 * sl, -0.003, 0.086],
          [0.065, 0.07, 0.07, -0.135 * sl, -0.004, 0.07], [0.085, 0.042, 0.042, -0.15 * sl, -0.004, 0.042],
          [0.1, 0.014, 0.014, -0.2 * sl, -0.004, 0.014],
        ], segS, this.detail === 'low' ? 14 : 28, { amp: 0.014, n: 5, n2: 8, phase: 0.6, uvLen: 1.92 }), m.cloth, 0, 0, 0);
      }
      ab.build(arm);

      fore.position.set(0, -0.44, 0);
      arm.add(fore);
      const fb = mk();
      {
        // Forearm sleeve that continues the upper sleeve at the elbow: the brachioradialis and extensor belly sit high
        // near the elbow, then the arm slants slightly forward and tapers to a narrow wrist. The cuff slides over the
        // wrist stub to meet the hand cleanly. Thin rib-knit cuff and one thin gold cuff line are the only trim.
        const segF = Math.max(12, Math.round(18 * Math.max(0.55, cfg.seg)));
        // The forearm profile follows the same radius curve as the upper sleeve through the elbow (tight at the joint,
        // bulging just below into the brachioradialis), and the cloth UV density matches the upper sleeve, so the two
        // lofts cross on a shallow tangent with the same weave and the elbow reads as one soft crease instead of a ring
        // or a bracelet. No extra fold band is added around the arm.
        // Forearm top is tucked well inside the elbow roll and stays slimmer than the roll until the roll's lower lip,
        // then widens into the brachioradialis bulge and tapers to the wrist.
        fb.add(loftClothGeo([
          // The top ring sits at the elbow pivot (fore local y 0) and stays slimmer than the elbow bulb, so no part of the
          // forearm swings out behind the bulb when the arm bends. The brachioradialis flare starts just below it.
          // Knots run bottom to top (wrist to elbow) as loftClothGeo expects, so the brachioradialis flare actually
          // samples its own knots instead of clamping to the wrist end.
          [-0.36, 0.046, 0.048, 0, 0.028, 0.046], [-0.325, 0.049, 0.052, 0, 0.024, 0.049],
          [-0.27, 0.057, 0.059, 0, 0.018, 0.054], [-0.22, 0.065, 0.069, 0, 0.013, 0.062],
          [-0.17, 0.071, 0.077, 0, 0.008, 0.072], [-0.14, 0.075, 0.079, 0, 0.005, 0.078],
          [-0.11, 0.075, 0.075, 0, 0.002, 0.082], [-0.08, 0.073, 0.068, -0.004 * sx, -0.001, 0.079],
          [-0.05, 0.067, 0.061, -0.006 * sx, -0.003, 0.071], [-0.028, 0.057, 0.052, -0.008 * sx, -0.004, 0.061],
          [-0.01, 0.040, 0.037, -0.008 * sx, -0.004, 0.043], [0.002, 0.008, 0.008, -0.008 * sx, -0.004, 0.009],
        ], segF, this.detail === 'low' ? 8 : 13, { amp: 0.014, n: 5, n2: 8, phase: 1.1, uvLen: 1.5 }), m.cloth, 0, 0, 0);
        // Thin rib-knit wrist cuff in the jacket cloth that wraps the wrist stub, with one thin gold cuff line.
        fb.add(loftClothGeo([
          [-0.395, 0.05, 0.05, 0, 0.042, 0.05], [-0.36, 0.056, 0.056, 0, 0.036, 0.056], [-0.325, 0.052, 0.052, 0, 0.028, 0.052],
        ], 26, 3, { amp: 0.015, n: 20, n2: 8, phase: 0.3 }), m.cloth, 0, 0, 0);
        fb.add(tor(0.054, 0.0045, 18, 5), m.armor, 0, -0.345, 0.032, Math.PI / 2, 0, 0, 1, 1, 1, brightGold);
      }
      // Hand: sculpted skin with nails on the hand material, plus fitted plates in the armour bin (no extra draws).
      // The weapon arm uses its weapon's hand frame (cocked wrist for swords); the left arm uses the off-hand blade's
      // frame when it carries one, otherwise the base frame that holds a shield or hangs empty.
      const hf = sx > 0 ? handFrameFor(look.weapon, 'R') : (dualBlade ? handFrameFor(look.weapon, 'L') : HAND_FRAME.L);
      const M = new THREE.Matrix4().makeBasis(hf.ex, hf.ey, hf.ez).setPosition(hf.O);
      // The empty off-hand hangs relaxed (half-curled fingers, thumb alongside); a fist only holds a weapon or shield.
      // Skater look: slightly bigger hands (chunky anime gloves read).
      const handScale = skater ? 1.12 : 1;
      const hMat = M.clone();
      if (skater) hMat.multiply(new THREE.Matrix4().makeScale(handScale, handScale, handScale));
      // Sword hands wrap the blade-hand grip pole (outside the palm); other weapons keep the base fist, the empty
      // off-hand keeps the relaxed half-curl.
      const swordHand = sx > 0 ? BLADE_KINDS.includes(look.weapon) : dualBlade;
      const grip = swordHand ? BLADE_GRIP : HAND_GRIP;
      fb.addM(sx > 0 ? handGeo(false, grip, handScale) : mirrorXGeo(handGeo(!dualBlade, grip, handScale)), m.hand, hMat);
      // Proper rotation frame for the plates on the -X arm (the skin frame is a mirror for that arm).
      const MA = sx > 0 ? M : new THREE.Matrix4().makeBasis(hf.ex.clone().negate(), hf.ey, hf.ez).setPosition(hf.O);
      if (skater) {
        // Fingerless glove: dark cloth wraps over the palm, back of the hand and knuckles; the fingers stay bare skin,
        // so the glove reads as fingerless. The armor hand plates sit over it.
        const glove = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sc = 1): void => {
          fb.addM(g, m.cloth, MA.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(x * sx, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sc, sc, sc))), slate);
        };
        // The sword hand (sx > 0) stays bare skin: the glove panels sat across the grip and poked out of the fist
        // between the wrapped fingers as a peg, so they are left off the weapon hand only.
        if (sx < 0) {
          glove(rbox(0.078, 0.04, 0.042, 0.018), 0, 0.014, 0.004);
          glove(rbox(0.068, 0.022, 0.05, 0.014), 0, 0.058, 0.008, -0.12);
          glove(rbox(0.024, 0.042, 0.03, 0.01), 0.036, 0.022, -0.004, 0.3, 0.2, -0.3);
        }
      }
      fb.build(fore);
    }

    // ============================================================ LEGS
    for (const [leg, shin, sx] of [[this.legL, this.shinL, -1], [this.legR, this.shinR, 1]] as [THREE.Group, THREE.Group, number][]) {
      leg.position.set(sx * 0.16, 1.12, 0);
      this.body.add(leg);
      const lb = mk();
      {
        // Loose jogger thigh in the darker trouser shade, following a real thigh: wide at the hip, fuller quad in front
        // and hamstring at the back, tapering down to the knee, and set slightly outward at the top so a clear gap opens
        // between the thighs. No thigh plate, no metal guard.
        const segL = Math.max(12, Math.round(18 * Math.max(0.55, cfg.seg)));
        lb.add(loftClothGeo([
          [-0.5, 0.07, 0.072, 0, 0.008, 0.07], [-0.44, 0.08, 0.084, 0.002 * sx, 0.008, 0.078],
          [-0.36, 0.094, 0.102, 0.004 * sx, 0.01, 0.088], [-0.27, 0.107, 0.114, 0.007 * sx, 0.01, 0.098],
          [-0.16, 0.116, 0.118, 0.009 * sx, 0.01, 0.112], [-0.07, 0.112, 0.108, 0.011 * sx, 0.008, 0.124],
          [0.0, 0.094, 0.098, 0.012 * sx, 0.006, 0.114], [0.06, 0.066, 0.072, 0.012 * sx, 0.004, 0.082],
          [0.1, 0.05, 0.056, 0.012 * sx, 0.002, 0.066], [0.14, 0.034, 0.04, 0.012 * sx, 0.0, 0.048],
        ], segL, this.detail === 'low' ? 8 : 12, { amp: 0.045, n: 6, n2: 10, phase: 0.9, creases: 0.3 }), m.pants, 0, 0, 0);
      }
      lb.build(leg);

      shin.position.set(0, -0.5, 0);
      leg.add(shin);
      const sb = mk();
      {
        // Loose jogger shin in the darker trouser shade, built as a real lower leg: the calf bulges high on the back
        // of the shin and tapers to a slim ankle, while the knee cap reads as a joint with a soft crease above it and a
        // slight indent below (no stuck-on round pad). Cloth folds bunch above the elastic ankle cuff.
        const segL = Math.max(12, Math.round(18 * Math.max(0.55, cfg.seg)));
        // The trouser ends in a gathered cuff above the shoe (shin y -0.345 = about 0.29 m above the floor), so the
        // ankle and the shoe read full length instead of the cuff sitting on the floor.
        sb.add(loftClothGeo([
          [-0.345, 0.056, 0.058, 0, 0.0, 0.056], [-0.3, 0.071, 0.072, 0, 0.003, 0.074],
          [-0.265, 0.066, 0.068, 0, 0.005, 0.072], [-0.215, 0.079, 0.076, 0, 0.008, 0.088],
          [-0.17, 0.09, 0.084, 0, 0.0, 0.089],
          [-0.11, 0.088, 0.086, 0, 0.006, 0.082], [-0.055, 0.088, 0.088, 0, 0.008, 0.081],
          [0.0, 0.086, 0.102, 0, 0.012, 0.08], [0.045, 0.081, 0.087, 0, 0.008, 0.074],
          [0.08, 0.07, 0.072, 0, 0.006, 0.068],
        ], segL, this.detail === 'low' ? 7 : 11, { amp: 0.04, n: 6, n2: 10, phase: 0.9, creases: 0.3 }), m.pants, 0, 0, 0);
        // Rolled trouser cuff ring at the hem, above the shoe.
        sb.add(tor(0.064, 0.011, 18, 6), m.pants, 0, -0.333, 0.002, Math.PI / 2, 0, 0, 1, 1, 1.05);
      }
      {
        // Chunky skater sneaker built around a real foot last, all matte rubber and cloth (no metal): a smooth rounded
        // sole (thin dark outsole under a cream midsole), a dark coloured upper with heel, ankle, instep slope and toe
        // box, a thin cream rubber toe bumper, fine cream lace bars, a padded ankle collar and a slim cream side stripe.
        const fSeg = Math.max(10, Math.round(16 * Math.max(0.55, cfg.seg)));
        const fRows = this.detail === 'low' ? 5 : 8;
        sb.add(loftFootGeo([
          [-0.125, 0.05, 0.014, -0.607], [-0.095, 0.08, 0.017, -0.604], [-0.03, 0.092, 0.02, -0.601],
          [0.05, 0.098, 0.02, -0.601], [0.115, 0.096, 0.019, -0.602], [0.172, 0.088, 0.017, -0.604],
          [0.225, 0.074, 0.014, -0.607], [0.252, 0.056, 0.012, -0.609], [0.272, 0.03, 0.008, -0.613],
        ], fSeg, this.detail === 'low' ? 3 : 5, SOLE_Y), m.matte, 0, 0, 0, 0, 0, 0, 1, 1, 1, soleDark);
        sb.add(loftFootGeo([
          [-0.1066, 0.056, 0.02, -0.584], [-0.0861, 0.084, 0.024, -0.582], [-0.0246, 0.1, 0.03, -0.581],
          [0.0492, 0.108, 0.03, -0.581], [0.1148, 0.106, 0.028, -0.583], [0.1722, 0.096, 0.024, -0.583],
          [0.2255, 0.078, 0.019, -0.586], [0.2583, 0.05, 0.014, -0.59], [0.2706, 0.026, 0.009, -0.594],
        ], fSeg, this.detail === 'low' ? 3 : 5), m.matte, 0, 0, 0, 0, 0, 0, 1, 1, 1, rubberCream);
        sb.add(loftFootGeo([
          [-0.0943, 0.058, 0.05, -0.5], [-0.0697, 0.076, 0.072, -0.498], [-0.0328, 0.085, 0.082, -0.508],
          [0.0164, 0.09, 0.072, -0.513], [0.0697, 0.098, 0.06, -0.522], [0.1189, 0.104, 0.052, -0.53],
          [0.1681, 0.099, 0.044, -0.538], [0.2132, 0.082, 0.036, -0.545], [0.246, 0.048, 0.024, -0.556],
        ], fSeg, fRows), m.matte, 0, 0, 0, 0, 0, 0, 1, 1, 1, sneakerUp);
        // Thin cream rubber toe bumper wrapped round the front of the toe box.
        sb.add(loftFootGeo([
          [0.2009, 0.09, 0.042, -0.54], [0.2255, 0.074, 0.034, -0.542], [0.2444, 0.047, 0.024, -0.549], [0.2567, 0.016, 0.012, -0.557],
        ], fSeg, 4), m.matte, 0, 0, 0, 0, 0, 0, 1, 1, 1, rubberCream);
        // Fine cream lace bars across the instep.
        for (let i = 0; i < 4; i++) sb.add(rbox(0.07, 0.006, 0.012, 0.003), m.matte, 0, -0.455 - i * 0.007, 0.045 + i * 0.0246, 0.26, 0, 0, 1, 1, 1, rubberCream);
        // Dark ribbed sock / ankle inside the shoe, rising from the shoe collar up under the trouser cuff (same matte
        // bin, no extra draw call). The ankle is above the shoe collar, not buried in the sole.
        sb.add(new THREE.CylinderGeometry(0.052, 0.047, 0.24, 12, 1, true), m.matte, 0, -0.41, 0.004, 0, 0, 0, 1, 1, 1, new THREE.Color(0x1b2238));
        // Slim padded ankle collar at the shoe opening (hugs the sock; was a thick ring that read as a round pant cuff).
        sb.add(tor(0.056, 0.008, 18, 8), m.matte, 0, -0.452, -0.002, Math.PI / 2, 0, 0, 1, 1.08, 1, sneakerUp);
      }
      sb.build(shin);
    }

    // ============================================================ CAPE (split cloak with folds that move)
    this.cape.position.set(0, 0.6, -0.195);
    this.torso.add(this.cape);
    if (look.cape !== 'none') {
      const shortCape = look.cape === 'short';
      const cg = shortCape ? makeCapeGeo(cfg.capeW, Math.max(6, Math.round(cfg.capeH * 0.5)), 0.62, 0.68) : makeCapeGeo(cfg.capeW, cfg.capeH);
      const cm = new THREE.Mesh(cg, m.cape);
      cm.castShadow = true; cm.receiveShadow = true;
      this.cape.add(cm);
      this.capeMesh = cm;
      this.capeBase = new Float32Array(cg.attributes.position.array);
      this.capeGW = cfg.capeW;
      this.capeGH = shortCape ? Math.max(6, Math.round(cfg.capeH * 0.5)) : cfg.capeH;
      if (trim && !dualBlade) {
        const cb = mk();
        // Bronze clasp bar across the shoulders. No separate hem bars: the tail hems are cloth only.
        cb.b(rbox(shortCape ? 0.62 : 0.8, 0.055, 0.035, 0.014), 0, -0.01, -0.03);
        cb.build(this.cape, false);
      }
    }

    // ============================================================ WEAPON SOCKETS AND WEAPONS
    // Every weapon sits in the right fist: the socket is seated from the fist's grip pole and the weapon's grip point,
    // so the palm wraps the handle and the handle runs along the grip axis (melee blades, staffs, polearms and bows).
    const mount = weaponMount(look.weapon);
    const handR = weaponSocket(this.foreR, handFrameFor(look.weapon, 'R'), mount.q, mount.gripY); handR.name = 'socket_hand_r';
    // Shield socket (used only when the shield is equipped): the grip bar on the shield back lies along the left
    // fist's grip axis (shield local Y), and the dome faces out to the left and slightly forward, carried at the side.
    const handL = new THREE.Group(); handL.name = 'socket_hand_l';
    const dS = HAND_FRAME.L.A.clone().normalize();
    const n0 = new THREE.Vector3(-0.97, 0.04, 0.22);
    const sZ = n0.clone().addScaledVector(dS, -n0.dot(dS)).normalize();
    const sX = new THREE.Vector3().crossVectors(dS, sZ).normalize();
    handL.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(sX, dS, sZ));
    handL.position.copy(HAND_FRAME.L.pole).addScaledVector(sZ, 0.215);
    this.foreL.add(handL);
    const back = new THREE.Group(); back.name = 'socket_back'; back.position.set(0, 0.45, -0.2);
    this.torso.add(back);
    this.sockets = { handR, handL, back };

    const wgroup = new THREE.Group(); wgroup.name = 'weapon';
    const wb = mk();
    buildClassWeapon(look.weapon, wb, kit, m, addGemGlow, wgroup);
    wb.build(wgroup);
    if (look.weapon === 'vow') {
      // Hero greatsword: real GLB asset (public/models/sword_hero.glb) loaded lazily with GLTFLoader. The identical
      // in-memory fallback shows at once and stays if the load fails (or in headless tests with no fetch).
      const fallback = buildFallbackSwordMeshes();
      for (const part of fallback) wgroup.add(makeSwordMesh(part));
      this.swordMats = getSwordFallbackMats();
      if (trim) addGemGlow(wgroup, 0, HERO_SWORD.guardCenterY, 0.060, 0.26);
      if (typeof window !== 'undefined') {
        queueMicrotask(() => {
          void loadHeroSwordGLB().then((parts) => {
            if (!parts || parts.length === 0) return;
            for (const old of [...wgroup.children]) if ((old as THREE.Mesh).isMesh && old.name.startsWith('sword_')) wgroup.remove(old);
            const set = {} as SwordMaterialSet;
            for (const part of parts) {
              const mesh = makeSwordMesh(part);
              if (this.equippedSwordId) mesh.visible = false;
              wgroup.add(mesh);
              const key = part.name.replace('sword_', '') as keyof SwordMaterialSet;
              if (key === 'steel' || key === 'edge' || key === 'gold' || key === 'grip' || key === 'gem') set[key] = part.material as THREE.MeshStandardMaterial;
            }
            if (set.steel && set.edge && set.gold && set.grip && set.gem) this.swordMats = set;
          });
        });
      }
    }
    this.weapon = wgroup;
    handR.add(wgroup);
    // Off-hand blade: BladeMaster and Master Swordsman carry a second blade in the left fist (a shield fills that fist
    // when one is equipped). Same socket rule: the left fist wraps the handle of its own blade.
    if ((look.weapon === 'twin' || look.weapon === 'sunblade') && !wantsShield) {
      const sockL = weaponSocket(this.foreL, handFrameFor(look.weapon, 'L'), mount.q, mount.gripY); sockL.name = 'socket_weapon_l';
      const wo = new THREE.Group(); wo.name = 'weapon_off';
      const wb2 = mk();
      buildClassWeapon(look.weapon, wb2, { ...kit, trim: false }, m, addGemGlow, wo, true);
      wb2.build(wo);
      sockL.add(wo);
      this.offhand = wo;
    }

    // ============================================================ SHIELD (round, domed, rays + diamond boss gem)
    if (wantsShield) {
      const sh = new THREE.Group(); sh.name = 'shield';
      const radius = look.lineId === 'priest' ? 0.44 : 0.52;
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
      // Grip bar behind the dome, through the left fist: it runs along the shield's local Y, which the socket lines up
      // with the fist's grip axis (bar centre = shield local (0, 0, -0.215) = the left fist pole). Straps tie it to the back.
      {
        const pS = new THREE.Vector3(0, 0, -0.215);
        const qBar = new THREE.Quaternion();
        const qTor = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
        sbin.addM(cyl(0.019, 0.019, 0.15, 10), m.armor, new THREE.Matrix4().compose(pS, qBar, new THREE.Vector3(1, 1, 1)), pal.dark);
        for (const t of [-0.062, 0.062]) sbin.addM(tor(0.021, 0.006, 14, 6), m.armor, new THREE.Matrix4().compose(pS.clone().add(new THREE.Vector3(0, t, 0)), qTor, new THREE.Vector3(1, 1, 1)), pal.bronze);
        for (const t of [-0.076, 0.076]) sbin.addM(sphereGeo(8, 6), m.armor, new THREE.Matrix4().compose(pS.clone().add(new THREE.Vector3(0, t, 0)), qBar, new THREE.Vector3(0.023, 0.023, 0.023)), pal.gold);
        sbin.k(rbox(0.07, 0.034, 0.12, 0.012), 0, 0, -0.155);
        sbin.k(rbox(0.045, 0.03, 0.11, 0.012), 0, 0.09, -0.165);
        sbin.k(rbox(0.045, 0.03, 0.11, 0.012), 0, -0.09, -0.165);
      }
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

    // Base pose. The sword arm hangs forward of the body; the staff and bow arm hangs straighter so the weapon
    // stands upright in the fist (the fist's grip axis runs near the forearm).
    const rest0 = this.rest;
    this.armL.rotation.set(0.02, 0.1, -0.1);
    this.foreL.rotation.set(-0.16, 0, 0.03);
    this.armR.rotation.set(rest0.ax, 0, rest0.az);
    this.foreR.rotation.set(rest0.fx, 0, 0);
    // Slightly taller, a touch leaner: 5.5% taller and 3.5% wider than the base rig, scaled about the soles.
    this.root.scale.set(1.035, 1.055, 1.035);

    // Armor look swaps: remember which class-outfit meshes are hidden while an armor set is worn. The kept pieces
    // (head, face, hair, hands, gloves, forearm sleeve, under-skin, sword, shield, aura) are never listed.
    {
      const coverMats = new Set<THREE.Material>([m.cloth, m.pants, m.matte, m.armor, m.gem, m.leather, m.fur, m.cape]);
      const coverGroup = (g: THREE.Object3D, slot: GearLookSlot): void => {
        for (const c of g.children) {
          const mesh = c as THREE.Mesh;
          if (mesh.isMesh && coverMats.has(mesh.material as THREE.Material)) this.armorCover.push({ mesh, visible: mesh.visible, slot });
        }
      };
      coverGroup(this.body, 'chest');     // pelvis clothes (jogger seat, belt, pocket)
      coverGroup(this.torso, 'chest');    // jacket, hood/mantle/tails, chest trims (the m.skin under-body stays)
      coverGroup(this.armL, 'gauntlets'); coverGroup(this.armR, 'gauntlets');
      coverGroup(this.legL, 'leggings'); coverGroup(this.legR, 'leggings');
      coverGroup(this.shinL, 'boots'); coverGroup(this.shinR, 'boots');
      coverGroup(this.head, 'helm');      // class headgear (crown, tiara, antlers, hood, beanie)
      if (this.headCoreGroup) coverGroup(this.headCoreGroup, 'helm'); // circlet on the brow
      coverGroup(this.cape, 'chest');     // cloak and clasp
      // Forearm sleeves and gloves are kept: the armor bracers are shaped to enclose the sleeve and stop at the wrist.
    }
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

  /**
   * Swaps the right-hand weapon to a collection sword GLB (or back to the class/default greatsword). The model
   * sits in the same right-hand socket with the hero greatsword's grip point and mount, so idle, walk, run,
   * attack and cast carry it in the same approved grip. Only the equipped sword's GLB is requested; it is cached.
   */
  setEquippedSword(swordId: string | null): void {
    if (this.equippedSwordId === swordId && (swordId === null || this.collectionSwordGroup)) { this.applyWeaponVisibility(); return; }
    if (this.collectionSwordGroup) { this.collectionSwordGroup.removeFromParent(); this.collectionSwordGroup = null; }
    for (const child of this.weapon.children) child.visible = true;
    this.collectionSwordMats = null;
    this.collectionGlow = null;
    this.equippedSwordId = swordId;
    if (!swordId) { this.applyWeaponVisibility(); return; }
    const def = SWORD_BY_ID.get(swordId);
    if (!def) { this.equippedSwordId = null; this.applyWeaponVisibility(); return; }
    for (const child of this.weapon.children) child.visible = false;
    const g = new THREE.Group(); g.name = 'collection_sword';
    // Align the grip point and blade axis with the hero greatsword in the right-hand socket.
    const mount = weaponMount(this.weaponKind); const heroMount = weaponMount('vow');
    g.quaternion.copy(mount.q).invert().multiply(heroMount.q);
    g.position.set(0, mount.gripY - SWORD_GRIP_Y, 0);
    for (const part of collectionSwordFallbackParts(def)) g.add(makeCollectionSwordMesh(part));
    this.collectionSwordMats = collectionSwordFallbackMats(def);
    const leg = def.rarity === 'legendary';
    this.collectionGlow = { edge: leg ? 2.3 : 1.6, gem: leg ? 2.5 : 1.9, freq: swordGlowFreq(swordElement(def)) };
    this.weapon.add(g); this.collectionSwordGroup = g;
    // The new sword follows the Hide Gear choice at once, so a swap never draws a weapon while gear is hidden.
    this.applyWeaponVisibility();
    if (typeof window !== 'undefined') {
      void loadCollectionSwordGLB(def).then((parts) => {
        if (!parts || this.collectionSwordGroup !== g || this.equippedSwordId !== def.id) return;
        for (const old of [...g.children]) g.remove(old);
        for (const part of parts) g.add(makeCollectionSwordMesh(part));
        this.collectionSwordMats = materialsFromParts(def, parts);
      });
    }
  }

  /** Rig group an armor part binds to (same local frame as the builder used). */
  private armorGroupFor(part: ArmorPiece): THREE.Object3D {
    switch (part) {
      case 'body': return this.body;
      case 'torso': return this.torso;
      case 'head': return this.head;
      case 'arm_l': return this.armL;
      case 'arm_r': return this.armR;
      case 'fore_l': return this.foreL;
      case 'fore_r': return this.foreR;
      case 'leg_l': return this.legL;
      case 'leg_r': return this.legR;
      case 'shin_l': return this.shinL;
      default: return this.shinR;
    }
  }

  private clearArmorMeshes(): void {
    for (const mesh of this.armorMeshes) mesh.removeFromParent();
    this.armorMeshes = [];
  }

  /** Adds the parts of one suit that belong to one gear slot (or every part when onlySlot is null). */
  private addArmorParts(parts: ArmorMeshPart[], suitId: string, onlySlot: GearLookSlot | null): void {
    for (const part of parts) {
      if (onlySlot && ARMOR_PIECE_SLOT[part.part] !== onlySlot) continue;
      const mesh = makeArmorMesh(part);
      mesh.userData.armorPart = part.part;
      mesh.userData.armorSuit = suitId;
      mesh.visible = this.pieceShown(part.part);
      this.armorGroupFor(part.part).add(mesh);
      this.armorMeshes.push(mesh);
    }
  }

  private bindArmorParts(parts: ArmorMeshPart[], suitId: string, onlySlot: GearLookSlot | null = null): void {
    this.clearArmorMeshes();
    this.addArmorParts(parts, suitId, onlySlot);
    this.applyArmorVisibility();
  }

  /** True when this armor piece is drawn: gear is shown and its gear slot holds an item. */
  private pieceShown(piece: ArmorPiece): boolean {
    return this.gearVisible && this.gearSlots[ARMOR_PIECE_SLOT[piece]];
  }

  /** Draws the armor parts of the worn slots and hides the class outfit of those slots; empty slots keep the class outfit. */
  private applyArmorVisibility(): void {
    for (const mesh of this.armorMeshes) mesh.visible = this.pieceShown(mesh.userData.armorPart as ArmorPiece);
    for (const c of this.armorCover) c.mesh.visible = (this.gearVisible && this.gearSlots[c.slot]) ? false : c.visible;
  }

  /** Clears the mounted armor and mounts one suit (fallback meshes first, the loaded GLB when ready). */
  private mountArmorSource(def: ArmorDef | null): void {
    const seq = ++this.armorLoadSeq;
    this.clearArmorMeshes();
    this.armorLookId = def ? def.id : null;
    this.armorSig = def ? `all:${def.id}` : '';
    if (!def) { this.applyArmorVisibility(); return; }
    this.bindArmorParts(armorFallbackParts(def), def.id);
    if (typeof window !== 'undefined') {
      void loadArmorGLB(def).then((parts) => {
        if (!parts || this.armorLoadSeq !== seq || this.armorLookId !== def.id) return;
        this.bindArmorParts(parts, def.id);
      });
    }
  }

  /** Mounts each worn slot from its own suit; each suit loads once and its cached parts are reused. */
  private mountSlotSuits(suitOf: Partial<Record<GearLookSlot, string>>, worn: GearLookSlot[]): void {
    const seq = ++this.armorLoadSeq;
    this.clearArmorMeshes();
    const sig = worn.map((s) => `${s}:${suitOf[s]}`).join('|');
    this.armorSig = sig;
    const missing: string[] = [];
    for (const s of worn) {
      const id = suitOf[s] ?? FALLBACK_SUIT_ID;
      const def = ARMOR_BY_ID.get(id) ?? ARMOR_BY_ID.get(FALLBACK_SUIT_ID);
      if (!def) continue;
      const cached = armorCachedParts(def.id);
      this.addArmorParts(cached ?? armorFallbackParts(def), def.id, s);
      if (!cached && typeof window !== 'undefined' && !missing.includes(def.id)) missing.push(def.id);
    }
    this.armorLookId = suitOf.chest ?? suitOf[worn[0]] ?? null;
    this.applyArmorVisibility();
    for (const id of missing) {
      const def = ARMOR_BY_ID.get(id);
      if (!def) continue;
      void loadArmorGLB(def).then((parts) => {
        if (!parts || this.armorLoadSeq !== seq || this.armorSig !== sig) return;
        this.mountSlotSuits(suitOf, worn);
      });
    }
  }

  /**
   * Sets the chest armor suit (or null). As a direct call it shows the whole suit; the game then calls
   * setGearSlots() with the worn slots so each part follows its own slot (helm, chest, gauntlets, leggings, boots).
   */
  setEquippedArmor(armorId: string | null): void {
    const def = armorId ? ARMOR_BY_ID.get(armorId) ?? null : null;
    const want = def ? def.id : null;
    const all = (on: boolean): Record<GearLookSlot, boolean> => ({ helm: on, chest: on, gauntlets: on, leggings: on, boots: on });
    if (this.equippedArmorId === want && want !== null && this.armorMeshes.length > 0) return;
    this.equippedArmorId = want;
    this.gearSlots = all(!!def);
    this.mountArmorSource(def);
  }

  /**
   * Per-slot draw over (Flyff style): each worn slot draws its own part of the suit. A named arm_* chest suit draws
   * every slot from its one GLB; regular set_* items draw the suit of their own set per slot (see SET_LOOKS), with
   * the fallback suit for starter gear. Empty slots keep the class outfit. Works with the Hide Gear toggle.
   */
  setGearSlots(slots: Partial<Record<GearLookSlot, boolean>>, looks?: Partial<Record<GearLookSlot, string | null>>): void {
    const next: Record<GearLookSlot, boolean> = {
      helm: !!slots.helm, chest: !!slots.chest, gauntlets: !!slots.gauntlets, leggings: !!slots.leggings, boots: !!slots.boots
    };
    this.gearSlots = next;
    if (looks) {
      this.gearLooks = {
        helm: looks.helm ?? null, chest: looks.chest ?? null, gauntlets: looks.gauntlets ?? null,
        leggings: looks.leggings ?? null, boots: looks.boots ?? null
      };
    }
    const worn = GEAR_LOOK_SLOTS.filter((s) => next[s]);
    const named = this.equippedArmorId ? ARMOR_BY_ID.get(this.equippedArmorId) ?? null : null;
    if (worn.length === 0) {
      if (this.armorLookId !== null || this.armorMeshes.length > 0) this.mountArmorSource(null);
      else this.applyArmorVisibility();
      return;
    }
    if (named) {
      if (this.armorLookId === named.id && this.armorMeshes.length > 0) this.applyArmorVisibility();
      else this.mountArmorSource(named);
      return;
    }
    const suitOf: Partial<Record<GearLookSlot, string>> = {};
    for (const s of worn) suitOf[s] = suitIdForSet(this.gearLooks[s]);
    const sig = worn.map((s) => `${s}:${suitOf[s]}`).join('|');
    if (this.armorSig === sig && this.armorMeshes.length > 0) { this.applyArmorVisibility(); return; }
    this.mountSlotSuits(suitOf, worn);
  }

  /**
   * Applies the drawn-weapon rule to every held weapon: a weapon is drawn only when the weapon slot holds an
   * item AND gear is shown. This covers the weapon socket (class default weapon, hero greatsword or collection
   * sword), the twin off-hand blade, the shield and the celestial +10 aura. Idempotent, so any later call
   * (sword swap, glow refresh, rebuild) re-asserts the same visibility instead of overriding it.
   */
  private applyWeaponVisibility(): void {
    const on = this.gearVisible && this.weaponEquipped;
    this.weapon.visible = on;
    if (this.offhand) this.offhand.visible = on;
    if (this.shield) this.shield.visible = on;
    this.aura.visible = on && this.celestial;
  }

  /** Draws the held weapon(s) only while the weapon slot holds an item (game.ts pushes the slot state). */
  setWeaponEquipped(equipped: boolean): void {
    this.weaponEquipped = equipped;
    this.applyWeaponVisibility();
  }

  /**
   * Shows or hides the drawn armor and held weapon(s). Gear stays equipped with all stats; only what is drawn
   * changes. Hidden gear shows the class outfit (everyday clothing) and no hand weapon, so the hero is never bare.
   */
  setGearVisible(visible: boolean): void {
    this.gearVisible = visible;
    this.applyWeaponVisibility();
    this.applyArmorVisibility();
  }

  /** True when armor parts are mounted for the current gear (the suit is loaded or falls back). */
  armorEquipped(): boolean {
    return this.armorLookId !== null && this.armorMeshes.length > 0;
  }

  setWeaponGlow(plus: number, celestial: boolean): void {
    this.weaponPlus = plus;
    this.celestial = celestial;
    this.mats.blade.emissiveIntensity = Math.min(2.4, this.baseBladeEmissive + plus * 0.14);
    if (this.swordMats) this.swordMats.gem.emissiveIntensity = Math.min(2.4, 1.8 + plus * 0.14);
    if (this.collectionSwordMats) this.collectionSwordMats.gem.emissiveIntensity = Math.min(2.4, 1.9 + plus * 0.14);
    // The aura belongs to the drawn weapon: a glow refresh must not bring it back while gear is hidden or the
    // weapon slot is empty.
    this.aura.visible = celestial && this.gearVisible && this.weaponEquipped;
  }

  /** Starts a blink on the next frame (the lids close and open over about 0.26 s). */
  triggerBlink(): void { this.blink = 1; this.blinkT = 2.6 + Math.random() * 2.0; }

  // ---------------------------------------------------------------- animation helpers
  /** Lowest sole corner height (body-local) for one leg posed with hip rotation (legX, legY, legZ) and knee shinX. */
  private soleMinY(legX: number, shinX: number, legY = 0, legZ = 0): number {
    const cs = Math.cos(shinX), ss = Math.sin(shinX);
    // Exact body-local height of a leg point (y1, z1) after the leg's Euler XYZ rotation (hip pitch x, yaw y, roll z),
    // so the ground clamp matches the rendered boot corner to the millimetre even while the hips twist and roll.
    const cx = Math.cos(legX), sx = Math.sin(legX), cy = Math.cos(legY), sy = Math.sin(legY);
    const cz = Math.cos(legZ), sz = Math.sin(legZ);
    const k1 = cx * cz - sx * sz * sy, k2 = -sx * cy;
    // Heel corner (z = -0.125) and toe corner (z = +0.272), unrolled so no array or iterator is created.
    const yh = SOLE_Y * cs + HEEL_OFF * ss - 0.5, zh = SOLE_Y * ss - HEEL_OFF * cs;
    const heel = HIP_Y + k1 * yh + k2 * zh;
    const yt = SOLE_Y * cs - TOE_OFF * ss - 0.5, zt = SOLE_Y * ss + TOE_OFF * cs;
    const toe = HIP_Y + k1 * yt + k2 * zt;
    return heel < toe ? heel : toe;
  }

  /** Body-space (z, y) of a sole corner for hip angle a and knee angle b; result is left in cornerZ / cornerY. */
  private soleCorner(a: number, b: number, corner: number): void {
    const cs = Math.cos(b), sn = Math.sin(b);
    const y2 = SOLE_Y * cs - corner * sn - 0.5;
    const z2 = SOLE_Y * sn + corner * cs;
    const ca = Math.cos(a), sa = Math.sin(a);
    this.cornerY = HIP_Y + y2 * ca - z2 * sa;
    this.cornerZ = y2 * sa + z2 * ca;
  }

  /**
   * Two-bone leg IK in the sagittal plane. cornerZ selects the sole point that must reach the target: 0 = the
   * under-ankle reference point, TOE_OFF = toe corner. (tz, ty) is the target in body space, hip pivot at (0, HIP_Y).
   * Writes the hip rotation to ikA and the knee rotation to ikB.
   */
  private solveLeg(cornerZ: number, tz: number, ty: number): void {
    const L1 = THIGH_L, L2 = Math.hypot(SOLE_Y, cornerZ), b0 = Math.atan2(cornerZ, SHIN_L);
    const dy = HIP_Y - ty;
    let d = Math.hypot(tz, dy);
    const dMax = L1 + L2 - 0.0005, dMin = Math.abs(L1 - L2) + 0.01;
    if (d > dMax) d = dMax; else if (d < dMin) d = dMin;
    const betaD = Math.atan2(tz, dy);
    let cg = (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d); cg = cg > 1 ? 1 : cg < -1 ? -1 : cg;
    const gam = Math.acos(cg);
    let cd = (L2 * L2 + d * d - L1 * L1) / (2 * L2 * d); cd = cd > 1 ? 1 : cd < -1 ? -1 : cd;
    const del = Math.acos(cd);
    // Two circle intersections: A has the knee forward of the hip-target line, B is the folded alternative.
    const aA = -(betaD + gam), cA = b0 - (betaD - del), bA = cA - aA;
    const aB = -(betaD - gam), cB = b0 - (betaD + del), bB = cB - aB;
    const okA = bA >= -0.02, okB = bB >= -0.02;
    if (okA && (!okB || bA <= bB)) { this.ikA = aA; this.ikB = bA; }
    else { this.ikA = aB; this.ikB = bB; }
  }

  /** Gait body-height guess (body-local units, negative = hips lower) at stride phase p for a walk/run blend rk. */
  private gaitBodyY(p: number, rk: number): number {
    // Walk dips at double support and rises at the passing pose. The run compresses the stance leg around mid-stance
    // (lowest point) and is highest between stances; the flight arc itself is added as body lift in update().
    const runDip = Math.cos(2 * p - 2 * Math.PI * GAIT_R.duty);
    return rk * (-GAIT_R.hipDrop - GAIT_R.bob * runDip) + (1 - rk) * (-0.07 - 0.022 * Math.cos(2 * p));
  }

  update(dt: number, time: number, anim: RigAnim): void {
    const sdt = dt > 0 ? Math.min(dt, 0.05) : 0;
    const idleState = anim.state === 'idle' || anim.state === 'attack' || anim.state === 'cast' || anim.state === 'dead';
    const mv = anim.move > 0 ? anim.move : (idleState ? 0 : 1);
    const walkT = anim.state === 'walk' ? Math.min(1, mv) : 0;
    const runT = anim.state === 'run' ? Math.min(1, mv) : 0;
    // Smooth the gait weights so idle, walk and run flow into each other without a pop.
    const gb = sdt > 0 ? Math.min(1, sdt * 14) : 1;
    this.gWalk += (walkT - this.gWalk) * gb;
    this.gRun += (runT - this.gRun) * gb;
    if (this.gWalk < 0.0005) this.gWalk = 0;
    if (this.gRun < 0.0005) this.gRun = 0;
    const wW = this.gWalk, wR = this.gRun, wSum = wW + wR;
    const gait = wSum > 1 ? 1 : wSum;
    const idleW = 1 - gait;
    this.tPose.walkK = wW; this.tPose.runK = wR;

    const rest = this.rest;
    const dual = this.offhand !== null;
    const bladeMelee = !this.ranged && BLADE_KINDS.includes(this.weaponKind);
    const swordGait = bladeMelee ? (this.weaponKind === 'sunblade' ? 0.12 : 0.16) : (this.uprightArm ? 0.22 : 1);
    const leftOut = dual && this.weaponKind === 'sunblade' ? 0.02 : 0;

    // Stride phase follows the real ground speed so the stance foot moves at the speed the body travels.
    const speedIn = anim.speed !== undefined && anim.speed > 0.05 ? anim.speed : (runT > 0 ? GAIT_R.vNom : GAIT_W.vNom);
    const speed = speedIn < 0.2 ? 0.2 : speedIn;
    // Upper bounds are loose enough that the stride period always follows the real speed at the 20 mph run
    // (about 0.40 s per cycle): a tighter cap would break the stance-foot ground match and make the feet slide.
    const Tw = Math.max(0.42, Math.min(1.10, GAIT_W.step / (GAIT_W.duty * speed)));
    const Tr = Math.max(0.24, Math.min(0.85, GAIT_R.step / (GAIT_R.duty * speed)));
    if (wSum > 0.001) {
      this.gPhase += ((wW * (Math.PI * 2 / Tw) + wR * (Math.PI * 2 / Tr)) / wSum) * sdt;
      if (this.gPhase >= Math.PI * 2) this.gPhase -= Math.PI * 2;
    }

    // ---- gait legs: IK targets on the foot path (stance foot slides back under the body at exactly ground speed)
    let glLX = 0, glRX = 0, gsLX = 0, gsRX = 0, gaitLeanZ = 0, gaitHipYaw = 0;
    let gaitFlight = 0, gaitFlightY = 0, gaitLift = 0;
    if (wSum > 0.001) {
      const rk = wR / wSum;
      const step = GAIT_W.step + (GAIT_R.step - GAIT_W.step) * rk;
      const duty = GAIT_W.duty + (GAIT_R.duty - GAIT_W.duty) * rk;
      const fold = GAIT_W.fold + (GAIT_R.fold - GAIT_W.fold) * rk;
      const hipLift = GAIT_W.hip + (GAIT_R.hip - GAIT_W.hip) * rk;
      const phi = this.gPhase;
      const bodyYGuess = this.gaitBodyY(phi, rk);
      const cyc = Math.PI * 2;
      const fEnd = cyc * duty;
      // The run carries the hips slightly ahead of the stride centre; the leg targets shift back by the same amount
      // so the world foot path stays centred and planted while the thighs swing further behind the body.
      gaitLeanZ = rk * GAIT_R.lean;
      // Pelvis counter-rotation: the hips turn opposite to the shoulders (torso twist is applied in the torso block).
      gaitHipYaw = -rk * GAIT_R.hipYaw * Math.sin(phi);
      const hs0 = step * 0.5 / ROOT_SZ - gaitLeanZ;
      const hs1 = -step * 0.5 / ROOT_SZ - gaitLeanZ;
      const fullStep = step / ROOT_SZ;
      const midC = -gaitLeanZ;
      // Stance boundary poses (landing at u = 0, toe-off at u = fEnd): the swing starts and ends on these exact
      // poses, and the flight arc starts and lands at the body heights they stand on, so there is no pop at toe-off
      // or landing. Body heights on the floor: yHeel = -lowest sole corner y, yToe = -lowest sole corner y.
      this.solveLeg(0, hs0, -this.gaitBodyY(0, rk));
      const heelA = this.ikA, heelB = this.ikB;
      this.solveLeg(0, hs1, -this.gaitBodyY(fEnd, rk));
      const toeA = this.ikA, toeB = this.ikB;
      // Landing / toe-off body heights on the floor: the lowest sole corner of each boundary pose.
      this.soleCorner(heelA, heelB, -HEEL_OFF);
      const hY = this.cornerY;
      this.soleCorner(heelA, heelB, TOE_OFF);
      const heelY = hY < this.cornerY ? hY : this.cornerY;
      this.soleCorner(toeA, toeB, -HEEL_OFF);
      const tY = this.cornerY;
      this.soleCorner(toeA, toeB, TOE_OFF);
      const toeY = tY < this.cornerY ? tY : this.cornerY;
      // Run flight phase: duty is below 0.5, so between one toe-off (u = fEnd) and the other heel strike (pi) both
      // boots are in swing. The body flies from the toe-off height to the landing height on a smooth ballistic arc,
      // so both soles leave the floor and the next foot lands softly; the ground clamp in update() blends to it.
      // (Only while the run is actually selected: leaving the run for idle/attack/cast/jump blends the legs back
      // to the floor clamp, so those clips never inherit a flight lift.)
      if (rk > 0.001 && duty < 0.5 && runT > 0.5) {
        const fl = Math.PI - fEnd;
        let q = -1;
        if (phi >= fEnd && phi < Math.PI) q = (phi - fEnd) / fl;
        else if (phi >= Math.PI + fEnd) q = (phi - Math.PI - fEnd) / fl;
        if (q > 0 && q < 1) {
          const sq = Math.sin(Math.PI * q);
          const y0 = -toeY, y1h = -heelY;
          gaitFlightY = y0 + (y1h - y0) * q + GAIT_R.flight * rk * sq;
          gaitLift = GAIT_R.flight * rk * sq;
          gaitFlight = rk * sq;
        }
      }
      for (let li = 0; li < 2; li++) {
        let u = phi + (li === 0 ? 0 : Math.PI);
        if (u >= cyc) u -= cyc;
        if (u < fEnd) {
          // Stance: the planted foot travels from in front of the hip to behind it at exactly the ground speed;
          // the ground clamp below sets the lowest sole corner on the floor.
          this.solveLeg(0, hs0 - (u / fEnd) * fullStep, -bodyYGuess);
        } else {
          const w = (u - fEnd) / (cyc - fEnd);
          const sw0 = w > 0 && w < 1 ? Math.sin(Math.PI * w) : 0;
          // Walk swing: the original IK path with a soft clearance lift, so the town walk is unchanged.
          const pStart = li === 0 ? 0 : Math.PI;
          this.solveLeg(0, hs0, -this.gaitBodyY(pStart, rk));
          const cStart = this.ikA + this.ikB;
          const zHeel1 = hs0 - HEEL_OFF * Math.cos(cStart);
          this.solveLeg(0, hs1, -this.gaitBodyY(pStart + fEnd, rk));
          const cEnd = this.ikA + this.ikB;
          const zToe0 = hs1 + (cEnd > 0 ? TOE_OFF : -HEEL_OFF) * Math.cos(cEnd);
          const clearance = GAIT_W.lift * Math.pow(sw0, 0.7) + 0.0015;
          const cy = -bodyYGuess + clearance;
          const ew = w < 0.5 ? w * 2 : (w - 0.5) * 2;
          const esw = ew * ew * (3 - 2 * ew);
          if (w < 0.5) {
            this.solveLeg(TOE_OFF, zToe0 + (midC + TOE_OFF - zToe0) * esw, cy);
          } else {
            this.solveLeg(-HEEL_OFF, midC - HEEL_OFF + (zHeel1 - midC + HEEL_OFF) * esw, cy);
          }
          const wA = this.ikA, wB = this.ikB;
          // Run swing in joint space: start on the exact toe-off stance pose and finish on the exact heel-strike
          // pose, so the leg never jumps at a stance boundary. A sine bump (raised early with an exponent below 1 so
          // the trailing toe clears the floor at once) adds knee fold (heel tucks up behind) and hip lift (knee
          // drives forward) at mid-swing, and is zero at both ends. No IK branch switch, no pop.
          // The lift fades out over the last 14% of swing so the leg reaches the exact landing pose early and holds
          // it: at any frame rate the boot is on the stance path before it touches, so it never pops on contact.
          const sw = w > 0 && w < 1 ? Math.pow(sw0, 0.25) * (1 - Math.pow(w, 8)) : 0;
          const e = w * w * (3 - 2 * w);
          let rA = toeA + (heelA - toeA) * e - hipLift * sw;
          let rB = toeB + (heelB - toeB) * e + fold * sw;
          if (w > 0.85) {
            // Landing tail: blend into the stance solver's own path just ahead of the landing point (negative stance
            // phase). The foot then arrives on the exact stance trajectory with the stance velocity, so it touches
            // without a forward nudge at any frame rate.
            const c = smooth01((w - 0.85) / 0.15), cc = c * c * (3 - 2 * c);
            const uExt = (w - 1) * (cyc - fEnd);
            this.solveLeg(0, hs0 - (uExt / fEnd) * fullStep, -this.gaitBodyY(0, rk));
            rA += (this.ikA - rA) * cc;
            rB += (this.ikB - rB) * cc;
          }
          this.ikA = wA + (rA - wA) * rk;
          this.ikB = wB + (rB - wB) * rk;
        }
        if (li === 0) { glLX = this.ikA; gsLX = this.ikB; } else { glRX = this.ikA; gsRX = this.ikB; }
      }
    }

    // ---- idle: slow weight shift leg to leg (hips slide, ankles counter so both boots stay flat and planted)
    const sway = Math.sin(time * 0.65);
    const breath = Math.sin(time * 1.5);
    const idleX = sway * 0.018 * idleW;
    let legLX = glLX * gait, legRX = glRX * gait, shinLX = gsLX * gait, shinRX = gsRX * gait;
    let legLZ = 0, legRZ = 0, shinLZ = 0, shinRZ = 0;
    if (idleW > 0.001) {
      const zt = Math.asin(Math.max(-0.3, Math.min(0.3, -idleX / 0.5)));
      legLZ = zt; shinLZ = -zt; legRZ = zt; shinRZ = -zt;
    }
    // Idle toe bounce every 4.6 s: heels lift a touch while the toe corners stay planted.
    if (idleW > 0.001) {
      const bm = time - Math.floor(time / 4.6) * 4.6;
      const be = smooth01((bm - 0.55) / 0.18) * (1 - smooth01((bm - 1.05) / 0.22)) * idleW;
      if (be > 0.0001) {
        this.solveLeg(TOE_OFF, TOE_OFF, -0.026 * be);
        const bk = be < 0.1667 ? be * 6 : 1;
        const a = this.ikA * bk, b = this.ikB * bk;
        legLX += a; shinLX += b; legRX += a; shinRX += b;
      }
    }

    // ---- pose scalars (base idle + gait arms, then the active clip on top; all clips start and end on the base pose)
    let bodyX = idleX, bodyZ = 0, dodgeTheta = 0, dodgeRoll = false, jumping = false, jumpAir = 0;
    let clipPitch = 0, clipYaw = 0, clipRoll = 0, hitHeadX = 0, headTurn = 0;
    let stance = 0;
    let rx = rest.ax, rz = rest.az, fx = rest.fx;
    let lax = 0.02, laz = -0.1, lfx = -0.16;

    // Arms swing free opposite the legs (left arm back when the left leg is forward). The run pumps both arms with
    // bent elbows: the free arm swings the full arc; the weapon arm swings a little less while a melee blade is
    // carried upright (runBlade) and its elbow stays bent, so the blade stays clear of the hip and floor.
    const swingPhase = Math.cos(this.gPhase);
    const runBlade = bladeMelee ? (this.weaponKind === 'sunblade' ? 0.34 : 0.40) : (this.uprightArm ? 0.25 : 1);
    const runElbowR = bladeMelee ? (this.weaponKind === 'sunblade' ? 0.55 : 0.62) : 1;
    const armSwingL = swingPhase * (wW * 0.24 + wR * GAIT_R.armSwing);
    const armSwingR = swingPhase * wW * 0.24 * swordGait + swingPhase * wR * GAIT_R.armSwing * runBlade;
    const fwdL = swingPhase < 0 ? -swingPhase : 0; // left arm is forward
    const fwdR = swingPhase > 0 ? swingPhase : 0;  // right arm is forward
    rx += -armSwingR - wR * 0.1 * runBlade;
    // Upright carry in motion: lift the shoulder as the gait takes over (walk a little, run more) so the vertical
    // staff butt or long lower bow limb stays clear of the floor while the legs and body keep the exact same gait.
    if (this.uprightArm) rx -= wW * 0.55 + wR * (BOW_KINDS.includes(this.weaponKind) ? 1.4 : 1.55);
    fx += -wR * (GAIT_R.elbowR + GAIT_R.elbowPumpR * fwdR) * runElbowR - wW * 0.08 - fwdR * wW * 0.24 * swordGait * 0.9;
    lax += armSwingL + wR * 0.05 + Math.sin(time * 0.65 + 0.4) * 0.03 * idleW;
    laz += -wR * 0.1;
    lfx += -wW * 0.2 * fwdL - wR * (GAIT_R.elbowL + GAIT_R.elbowPumpL * fwdL) + Math.sin(time * 1.5 + 0.5) * 0.02 * idleW;
    rx += Math.sin(time * 0.65 + 1.1) * 0.02 * idleW;

    // ---- active clip (attack or cast): raw offsets from the base pose, blended by the pose blender below.
    // Overlap: the hips lead (body envelopes sample a touch early), the chest sits between and the weapon arm arrives
    // last (arm keys sample a touch late). The lead weights are 0 at both ends of the clip, so every table still
    // starts and ends exactly on the idle pose.
    let tRx = 0, tRz = 0, tFx = 0, tLax = 0, tLaz = 0, tLfx = 0;
    let tYaw = 0, tPitch = 0, tBz = 0, tStance = 0, tStep = 0, tLift = 0;
    let clipOn = false;
    if (anim.attack >= 0) {
      clipOn = true;
      const p = anim.attack;
      const variant = anim.variant !== undefined ? ((anim.variant % SWING_SHAPES) + SWING_SHAPES) % SWING_SHAPES : 0;
      // Forward step of the front foot: lifts in the windup and plants before contact. In recovery the foot lifts and
      // steps back to its start spot, so the hero ends the swing on the start pose.
      if (p < 0.26) {
        const u = (p - 0.06) / 0.2;
        if (u > 0) { tStep = smooth01(u); tLift = Math.sin(Math.PI * (u > 1 ? 1 : u)) * 0.075; }
      } else { tStep = 1; }
      if (p >= 0.8) {
        const u = (p - 0.8) / 0.2;
        tStep = 1 - smooth01(u);
        tLift = Math.sin(Math.PI * u) * 0.05;
      }
      const lead = smooth01(p / 0.12) * (1 - smooth01((p - 0.86) / 0.14));
      const pb = p + 0.028 * lead;   // hips
      const pc = p - 0.012 * lead;   // chest twist
      const pa = p - 0.038 * lead;   // weapon arm (shoulder, elbow, wrist)
      if (bladeMelee) {
        // Greatsword / blade: windup lifts the blade, a fast-in / slow-out snap swings it through the target,
        // follow-through overshoots in the keys and settles. Variant 0 diagonal cut, 1 overhead cleave, 2 rising
        // backhand, 3 slash (one diagonal sweep high right to low left), 4 cross slash (upper left to lower right,
        // then upper right to lower left). Variants 3 and 4 align their contact key with the game contact frame and
        // use smoothstep on every segment for a clean, organic curve in wind-up, contact and recovery.
        if (variant === 3) {
          tRx = key(SL_T, SL_BL_RX, pa); tRz = key(SL_T, SL_BL_RZ, pa); tFx = key(SL_T, SL_BL_FX, pa);
          tLax = key(SL_T, SL_BL_LA, pa); tLfx = key(SL_T, SL_BL_LF, pa);
          tYaw = key(SL_T, SL_YAW, pc); tPitch = key(SL_T, SL_PITCH, pb); tBz = key(SL_T, SL_BZ, pb);
          tStance = key(SL_T, SL_STANCE, pb);
        } else if (variant === 4) {
          tRx = key(CR_T, CR_BL_RX, pa); tRz = key(CR_T, CR_BL_RZ, pa); tFx = key(CR_T, CR_BL_FX, pa);
          tLax = key(CR_T, CR_BL_LA, pa); tLfx = key(CR_T, CR_BL_LF, pa);
          tYaw = key(CR_T, CR_YAW, pc); tPitch = key(CR_T, CR_PITCH, pb); tBz = key(CR_T, CR_BZ, pb);
          tStance = key(CR_T, CR_STANCE, pb);
        } else if (variant === 1) {
          tRx = key(ATK_T, SW1_BL_RX, pa, 2); tRz = key(ATK_T, SW1_BL_RZ, pa, 2); tFx = key(ATK_T, SW1_BL_FX, pa, 2);
          tLax = key(ATK_T, SW1_BL_LA, pa, 2); tLfx = key(ATK_T, SW1_BL_LF, pa, 2);
          tYaw = key(ATK_T, SW1_YAW, pc, 2); tPitch = key(ATK_T, SW1_PITCH, pb, 2); tBz = key(ATK_T, SW1_BZ, pb, 2);
          tStance = key(ATK_T, SW1_STANCE, pb);
        } else if (variant === 2) {
          tRx = key(ATK_T, SW2_BL_RX, pa, 2); tRz = key(ATK_T, SW2_BL_RZ, pa, 2); tFx = key(ATK_T, SW2_BL_FX, pa, 2);
          tLax = key(ATK_T, SW2_BL_LA, pa, 2); tLfx = key(ATK_T, SW2_BL_LF, pa, 2);
          tYaw = key(ATK_T, SW2_YAW, pc, 2); tPitch = key(ATK_T, SW2_PITCH, pb, 2); tBz = key(ATK_T, SW2_BZ, pb, 2);
          tStance = key(ATK_T, SW2_STANCE, pb);
        } else {
          tRx = key(ATK_T, ATK_BL_RX, pa, 2); tRz = key(ATK_T, ATK_BL_RZ, pa, 2); tFx = key(ATK_T, ATK_BL_FX, pa, 2);
          tLax = key(ATK_T, ATK_BL_LA, pa, 2); tLfx = key(ATK_T, ATK_BL_LF, pa, 2);
          tYaw = key(ATK_T, SW0_YAW, pc, 2); tPitch = key(ATK_T, SW0_PITCH, pb, 2); tBz = key(ATK_T, SW0_BZ, pb, 2);
          tStance = key(ATK_T, SW0_STANCE, pb);
        }
      } else if (!this.ranged) {
        // Melee chop: the arm lifts back and overhead, then swings down to the guard in front. Variant 1 is a flatter
        // diagonal sweep, variant 2 rises across the other way. Chained envelopes all return to zero at the end.
        const chopVariant = variant === 3 ? 1 : variant === 4 ? 2 : variant;
        const lift = chopVariant === 1 ? 0.82 : 1, yawK = chopVariant === 2 ? -0.85 : 1;
        const e1 = smooth01(pa / 0.28), e2 = easeOut3((pa - 0.28) / 0.24), e3 = smooth01((pa - 0.52) / 0.2), e4 = smooth01((pa - 0.72) / 0.28);
        const gx = -0.2 - rest.ax, gf = -0.82 - rest.fx;
        tRz = 0.22 * e1 - 0.22 * e2;
        tRx = (-2.15 * e1 + (gx + 2.15) * e2 + (-0.1 * gx) * e3 + (-0.9 * gx) * e4) * lift;
        tFx = (-1.0 - rest.fx) * e1 + (gf + 1.0 + rest.fx) * e2 + (-0.1 * gf) * e3 + (-0.9 * gf) * e4;
        tLax = -0.35 * e1 + 0.15 * e2;
        tYaw = (0.30 * e1 - 0.75 * e2 - 0.10 * e3 + 0.55 * e4) * yawK;
        tPitch = key(ATK_T, SW0_PITCH, pb, 2);
        tBz = key(ATK_T, SW0_BZ, pb, 2);
        tStance = Math.min(1, 0.6 * e1 + 0.4 * e2) * (1 - e4);
      } else {
        // Ranged attack: the weapon arm lifts and snaps forward; the body twists through the shot.
        const e1 = smooth01(pa / 0.22), e4 = smooth01((p - 0.76) / 0.24);
        const env = e1 * (1 - e4);
        const sp = Math.sin(Math.PI * p);
        tRx = (-1.15 - rest.ax + 0.3 * sp) * env;
        tRz = (-0.1 - rest.az) * env;
        tFx = -0.35 * sp * env;
        tLax = -0.45 * env; tLfx = -0.5 * sp * env;
        const a2 = smooth01((pa - 0.22) / 0.22), a3 = smooth01((p - 0.6) / 0.2), a4 = smooth01((p - 0.8) / 0.2);
        tYaw = 0.18 * e1 - 0.5 * a2 - 0.05 * a3 + 0.37 * a4;
        tPitch = -0.06 * e1 + 0.22 * a2 - 0.02 * a3 - 0.14 * a4;
        tBz = -0.02 * e1 + 0.075 * a2 + 0.005 * a3 - 0.06 * a4;
        tStance = Math.min(1, 0.5 * e1 + 0.5 * a2) * (1 - a4);
      }
    } else if (anim.cast >= 0) {
      clipOn = true;
      const p = anim.cast;
      const lead = smooth01(p / 0.12) * (1 - smooth01((p - 0.86) / 0.14));
      const pb = p + 0.022 * lead, pa = p - 0.03 * lead;
      const pc = p - 0.012 * lead;
      if (bladeMelee) {
        tRx = key(CAST_T, CAST_BL_RX, pa); tRz = key(CAST_T, CAST_BL_RZ, pa); tFx = key(CAST_T, CAST_BL_FX, pa);
      } else {
        tRx = key(CAST_T, CAST_R_RX, pa); tRz = key(CAST_T, CAST_R_RZ, pa); tFx = key(CAST_T, CAST_R_FX, pa);
      }
      tLax = key(CAST_T, CAST_LA, pa); tLaz = key(CAST_T, CAST_LZ, pa); tLfx = key(CAST_T, CAST_LF, pa);
      tYaw = key(CAST_T, CAST_YAW, pc); tPitch = key(CAST_T, CAST_PITCH, pb); tBz = key(CAST_T, CAST_BZ, pb);
      tStance = key(CAST_T, CAST_STANCE, pb);
    }

    // Pose blend: ease the applied clip offsets toward the targets. A new swing (or a chained one) arrives with a
    // fast ease-in; when the clip ends, is cancelled or a dodge takes over, the pose it leaves behind is eased back
    // to idle / locomotion over BLEND_OUT (smoothstep, so the return never cuts or snaps to the bind pose).
    // Frame-rate independent, scalars only.
    const kb = poseBlendK(sdt, clipOn);
    if (clipOn) {
      this.apRx += (tRx - this.apRx) * kb; this.apRz += (tRz - this.apRz) * kb; this.apFx += (tFx - this.apFx) * kb;
      this.apLax += (tLax - this.apLax) * kb; this.apLaz += (tLaz - this.apLaz) * kb; this.apLfx += (tLfx - this.apLfx) * kb;
      this.apYaw += (tYaw - this.apYaw) * kb; this.apPitch += (tPitch - this.apPitch) * kb; this.apBz += (tBz - this.apBz) * kb;
      this.apStance += (tStance - this.apStance) * kb; this.apStep += (tStep - this.apStep) * kb; this.apLift += (tLift - this.apLift) * kb;
      this.relT = 1; this.wasClipOn = true;
    } else {
      if (this.wasClipOn) {
        // The clip just ended or was cancelled: remember the pose it leaves behind.
        this.fromRx = this.apRx; this.fromRz = this.apRz; this.fromFx = this.apFx;
        this.fromLax = this.apLax; this.fromLaz = this.apLaz; this.fromLfx = this.apLfx;
        this.fromYaw = this.apYaw; this.fromPitch = this.apPitch; this.fromBz = this.apBz; this.fromStance = this.apStance;
        this.fromStep = this.apStep; this.fromLift = this.apLift;
        this.wasClipOn = false; this.relT = 0;
      }
      if (this.relT < 1) {
        this.relT = sdt > 0 ? Math.min(1, this.relT + sdt / BLEND_OUT) : 1;
        const e = 1 - smooth01(this.relT);
        this.apRx = tRx + (this.fromRx - tRx) * e; this.apRz = tRz + (this.fromRz - tRz) * e; this.apFx = tFx + (this.fromFx - tFx) * e;
        this.apLax = tLax + (this.fromLax - tLax) * e; this.apLaz = tLaz + (this.fromLaz - tLaz) * e; this.apLfx = tLfx + (this.fromLfx - tLfx) * e;
        this.apYaw = tYaw + (this.fromYaw - tYaw) * e; this.apPitch = tPitch + (this.fromPitch - tPitch) * e; this.apBz = tBz + (this.fromBz - tBz) * e;
        this.apStance = tStance + (this.fromStance - tStance) * e;
        this.apStep = tStep + (this.fromStep - tStep) * e; this.apLift = tLift + (this.fromLift - tLift) * e;
      } else {
        this.apRx += (tRx - this.apRx) * kb; this.apRz += (tRz - this.apRz) * kb; this.apFx += (tFx - this.apFx) * kb;
        this.apLax += (tLax - this.apLax) * kb; this.apLaz += (tLaz - this.apLaz) * kb; this.apLfx += (tLfx - this.apLfx) * kb;
        this.apYaw += (tYaw - this.apYaw) * kb; this.apPitch += (tPitch - this.apPitch) * kb; this.apBz += (tBz - this.apBz) * kb;
        this.apStance += (tStance - this.apStance) * kb; this.apStep += (tStep - this.apStep) * kb; this.apLift += (tLift - this.apLift) * kb;
      }
    }
    // Weapon arm / wrist lag: two small under-damped springs follow the arm target, so the wrist and blade trail the
    // shoulder through the strike, overshoot a few degrees and settle. Clamped inside the arm's joint limits.
    this.armLagV += ((this.apRx - this.armLagP) * 420 - this.armLagV * 26) * sdt;
    this.armLagP += this.armLagV * sdt;
    this.armLagV2 += ((this.apRz - this.armLagP2) * 380 - this.armLagV2 * 24) * sdt;
    this.armLagP2 += this.armLagV2 * sdt;
    let lagX = (this.armLagP - this.apRx) * 0.42, lagZ = (this.armLagP2 - this.apRz) * 0.42;
    if (lagX > 0.3) lagX = 0.3; else if (lagX < -0.3) lagX = -0.3;
    if (lagZ > 0.2) lagZ = 0.2; else if (lagZ < -0.2) lagZ = -0.2;
    rx += this.apRx + lagX; rz += this.apRz + lagZ; fx += this.apFx;
    lax += this.apLax; laz += this.apLaz; lfx += this.apLfx;
    clipYaw += this.apYaw; clipPitch += this.apPitch; bodyZ += this.apBz; stance += this.apStance;

    // Hit reaction: a short flinch back and recover (adds on top of idle or gait; zero at both ends).
    if (anim.hit !== undefined && anim.hit >= 0) {
      const p = anim.hit;
      const k = p < 0.22 ? smooth01(p / 0.22) : 1 - smooth01((p - 0.22) / 0.78);
      clipPitch -= 0.34 * k; clipYaw += 0.15 * k; clipRoll += 0.04 * k; bodyZ -= 0.085 * k;
      rx += 0.22 * k; rz += 0.16 * k; fx -= 0.25 * k;
      lax += 0.26 * k; laz -= 0.22 * k; lfx -= 0.35 * k;
      hitHeadX -= 0.2 * k; headTurn += 0.12 * k;
      if (0.9 * k > stance) stance = 0.9 * k;
    }

    // Dodge: a compact tucked forward roll plus a landing squash and settle. The roll pivots about the body centre.
    if (anim.dodge !== undefined && anim.dodge >= 0) {
      const p = anim.dodge;
      const rollP = p < 1 ? Math.min(1, p / 0.75) : 1;
      const theta = Math.PI * 2 * smooth01(rollP);
      const tuck = Math.sin(Math.PI * rollP);
      const sq = p > 0.75 ? Math.sin(Math.PI * Math.min(1, (p - 0.75) / 0.25)) : 0;
      dodgeTheta = theta; dodgeRoll = p > 0 && rollP < 1;
      clipPitch += 0.76 * tuck; hitHeadX += 0.45 * tuck;
      rx += -0.95 * tuck; rz += 0.25 * tuck; fx += -1.35 * tuck;
      lax += -0.95 * tuck; laz += 0.25 * tuck; lfx += -1.35 * tuck;
      legLX = -1.05 * tuck - 0.36 * sq; legRX = -1.05 * tuck - 0.36 * sq;
      shinLX = 1.85 * tuck + 0.72 * sq; shinRX = 1.85 * tuck + 0.72 * sq;
      legLZ = 0; legRZ = 0; shinLZ = 0; shinRZ = 0;
      bodyX = 0; bodyZ = -0.72 * Math.sin(theta); stance = 0;
    }

    // Jump / fall: crouch, push off, tuck the legs at the apex then reach for the floor, land with a squash and settle.
    if (anim.jump !== undefined && anim.jump >= 0) {
      const p = anim.jump;
      let crouch = 0, air = 0, tuck = 0, land = 0;
      if (p < 0.16) crouch = smooth01(p / 0.14);
      else if (p < 0.28) crouch = 1 - smooth01((p - 0.16) / 0.1);
      else if (p < 0.72) { const w = (p - 0.28) / 0.44; air = Math.sin(Math.PI * w); tuck = air; }
      else land = Math.sin(Math.PI * Math.min(1, (p - 0.72) / 0.28));
      jumping = p >= 0.28 && p < 0.72;
      jumpAir = 0.95 * air;
      const bend = crouch * 0.55 + tuck * 1.15 + land * 0.62;
      const fold = crouch * 1.1 + tuck * 1.95 + land * 1.24;
      legLX = legRX = -bend; shinLX = shinRX = fold;
      legLZ = legRZ = shinLZ = shinRZ = 0;
      clipPitch += 0.16 * crouch + 0.1 * air + 0.26 * land;
      rx += -0.55 * crouch - 0.75 * air; rz += 0.12 * air; fx += -0.25 * crouch - 0.35 * air;
      lax += -0.55 * crouch - 0.9 * air; laz += -0.15 * air; lfx += -0.25 * crouch - 0.5 * air;
      bodyX = 0; bodyZ = 0; stance = 0;
    }

    // ---- body transform and planted stance for attack / cast / hit (feet stay on their floor spots, weight shifts)
    const totalZ = bodyZ + gaitLeanZ;
    this.body.position.x = bodyX;
    this.body.position.z = totalZ;
    this.body.rotation.z = 0;
    this.body.rotation.x = dodgeTheta;
    // Weight: a melee swing starts a real forward step in the windup. The front (left) foot lifts and plants ahead
    // before contact while the body rolls from the back foot onto it; both feet keep their floor spots and turn with
    // the hips through the twist (the back foot turns less). Step and lift come from the pose blender, so a cancel
    // eases the foot back too.
    if (stance > 0.001 && !dodgeRoll && !jumping) {
      const fzL = 0.1 + 0.26 * this.apStep, fzR = -0.1, ty = 0.04, stepLift = this.apLift;
      this.solveLeg(0, fzL - totalZ, ty + stepLift);
      const aL = this.ikA, bL = this.ikB;
      this.solveLeg(0, fzR - totalZ, ty);
      const aR = this.ikA, bR = this.ikB;
      legLX += (aL - legLX) * stance; shinLX += (bL - shinLX) * stance;
      legRX += (aR - legRX) * stance; shinRX += (bR - shinRX) * stance;
      const zk = 1 - stance;
      legLZ *= zk; legRZ *= zk; shinLZ *= zk; shinRZ *= zk;
    }
    // Hips counter-rotate against the shoulders in the run: each thigh turns about the hip with the pelvis, and a
    // small opposing roll cancels the sideways swing of the boot (x = -y*roll + z*yaw), so the planted foot stays on
    // its line with no slide while the hips and shoulders wind opposite ways.
    let gaitYawL = 0, gaitYawR = 0, gaitRollL = 0, gaitRollR = 0;
    if (Math.abs(gaitHipYaw) > 1e-6 && !dodgeRoll && !jumping) {
      const yaw = gaitHipYaw * gait;
      gaitYawL = gaitHipYaw; gaitYawR = gaitHipYaw;
      // Ankle offset from the hip in the leg's own frame (before hip pitch/yaw/roll): thigh straight down, shin
      // rotated by its knee angle. The roll that cancels the yaw shift is roll = z * yaw / y in that frame.
      const yl = -(THIGH_L + SHIN_L * Math.cos(shinLX));
      const zl = -(SHIN_L * Math.sin(shinLX));
      const yr = -(THIGH_L + SHIN_L * Math.cos(shinRX));
      const zr = -(SHIN_L * Math.sin(shinRX));
      gaitRollL = yl < -0.1 ? (zl * yaw) / yl : 0;
      gaitRollR = yr < -0.1 ? (zr * yaw) / yr : 0;
    }
    this.legL.rotation.y = this.apYaw * 0.5 + gaitYawL; this.legR.rotation.y = this.apYaw * 0.3 + gaitYawR;
    this.legL.rotation.x = legLX; this.legR.rotation.x = legRX;
    this.shinL.rotation.x = shinLX; this.shinR.rotation.x = shinRX;
    this.legL.rotation.z = legLZ + gaitRollL; this.legR.rotation.z = legRZ + gaitRollR;
    this.shinL.rotation.z = shinLZ; this.shinR.rotation.z = shinRZ;

    // Ground contact: set the body height so the lowest sole corner rests exactly on the ground line. In the run
    // flight phase the body blends to its arc height instead (both boots leave the floor). While the dodge roll is in
    // the air the body rides its pivot instead; while jumping the air lift is added on top.
    if (!dodgeRoll) {
      // The twist terms are the gait hip yaw / counter-roll only (idle ankle sway and attack pivots keep the
      // original clamp, so attack steps, casts and the town walk stay exactly as before).
      const yL = this.soleMinY(legLX, shinLX, gaitYawL, gaitRollL);
      const yR = this.soleMinY(legRX, shinRX, gaitYawR, gaitRollR);
      const groundY = -(yL < yR ? yL : yR);
      // Flight: blend from the clamped height to the ballistic arc, but never let a sole sink below the floor.
      let bodyY = groundY + (gaitFlightY - groundY) * gaitFlight;
      if (bodyY < groundY) bodyY = groundY;
      this.body.position.y = bodyY;
      if (jumping) this.body.position.y += jumpAir;
    } else {
      this.body.position.y = 0.72 * (1 - Math.cos(dodgeTheta));
    }

    // ---- torso, shoulders and head
    // The run leans the torso into the stride and the shoulders wind against the hips (torso yaw +, pelvis yaw -).
    this.torso.position.y = this.torsoBaseY + breath * 0.005 - 0.01 * wR;
    this.torso.rotation.x = wR * GAIT_R.torsoLean + wW * 0.045 + clipPitch;
    this.torso.rotation.y = (wW * 0.1 + wR * GAIT_R.shoulderYaw) * Math.sin(this.gPhase) * (1 - stance) + clipYaw;
    this.torso.rotation.z = Math.sin(time * 0.65 + 0.6) * 0.014 * idleW + Math.sin(this.gPhase) * (0.025 * wW + 0.045 * wR) + clipRoll;

    // ---- arms
    // Upright carry (Magician staffs, bows): keep the forearm vertical in root space so the shaft or bow limbs stand
    // straight up in the fist. The shoulder swing rx is kept; the shoulder-out angle and elbow bend are solved from
    // the body and torso orientation, so the carry holds in idle, walk, run, aim, shot and cast.
    let armRz = rz, armFx = fx;
    if (this.uprightArm) {
      _uprightQ1.setFromEuler(this.body.rotation);
      _uprightQ2.setFromEuler(this.torso.rotation);
      _uprightQ1.multiply(_uprightQ2);
      _uprightV.set(0, 1, 0).applyQuaternion(_uprightQ1.invert()).applyAxisAngle(X_AXIS, -rx);
      const dz = Math.max(-1, Math.min(1, _uprightV.z));
      armFx = Math.asin(dz);
      armRz = Math.atan2(-_uprightV.x, _uprightV.y);
    }
    this.armR.rotation.x = rx; this.armR.rotation.z = armRz; this.foreR.rotation.x = armFx;
    this.armL.rotation.x = dual ? rx : lax;
    this.armL.rotation.z = dual ? -(rz + leftOut) : laz;
    this.armL.rotation.y = dual ? 0 : this.armL.rotation.y;
    this.foreL.rotation.x = dual ? fx : lfx;
    this.foreL.rotation.z = dual ? 0 : this.foreL.rotation.z;

    // ---- secondary motion: cape, tabard and hair trail the body through critically damped springs (cheap scalars)
    const airK = jumpAir / 0.95;
    const capeTX = 0.08 + wW * 0.1 + wR * 0.34 + gaitLift * 1.9 + 0.22 * airK - bodyZ * 0.6 - this.apYaw * 0.16 + (dodgeRoll ? 0.3 * Math.sin(Math.PI * Math.min(1, dodgeTheta / (Math.PI * 2))) : 0);
    this.capeSVX += ((capeTX - this.capeSX) * 70 - this.capeSVX * 11) * sdt;
    this.capeSX += this.capeSVX * sdt;
    this.cape.rotation.x = this.capeSX;
    this.cape.rotation.z = Math.sin(time * 2.4) * 0.03 + wR * Math.sin(this.gPhase - 0.9) * 0.08 + wR * Math.sin(this.gPhase * 2 - 0.5) * 0.03 + gaitLift * 0.8 + wW * Math.sin(this.gPhase - 0.8) * 0.03 + this.apYaw * 0.14;
    // Cape cloth wave over the baked folds. Normals are rebuilt in place with finite differences on the grid so
    // nothing is allocated and only the cape vertex count is touched (no computeVertexNormals temporaries).
    if (this.capeMesh && this.capeBase) {
      const geo = this.capeMesh.geometry;
      const pos = geo.attributes.position as THREE.BufferAttribute;
      const nrm = geo.attributes.normal as THREE.BufferAttribute;
      const base = this.capeBase;
      const pa = pos.array as Float32Array;
      const na = nrm.array as Float32Array;
      const gw = this.capeGW, gh = this.capeGH;
      const cols = gw + 1;
      const wt = 2.1 + wR * 3.2;
      const bias = wR * 0.09 + wW * 0.04;
      for (let i = 0; i < pos.count; i++) {
        const x = base[i * 3], y = base[i * 3 + 1];
        const k = Math.max(0, Math.min(1, -y / 1.18));
        const w = Math.sin(time * wt + y * 4.4 + x * 3.1) * 0.036 + Math.sin(time * 3.7 + x * 6.0 + y * 2.0) * 0.014;
        pa[i * 3 + 2] = base[i * 3 + 2] - (w + bias) * k * k;
      }
      for (let r = 0; r <= gh; r++) {
        const r0 = (r > 0 ? r - 1 : 0) * cols, r1 = (r < gh ? r + 1 : gh) * cols, rr = r * cols;
        for (let c = 0; c <= gw; c++) {
          const c0 = c > 0 ? c - 1 : 0, c1 = c < gw ? c + 1 : gw;
          const iA = r0 + c, iB = r1 + c, iC = rr + c0, iD = rr + c1;
          const tyx = pa[iB * 3] - pa[iA * 3], tyy = pa[iB * 3 + 1] - pa[iA * 3 + 1], tyz = pa[iB * 3 + 2] - pa[iA * 3 + 2];
          const txx = pa[iD * 3] - pa[iC * 3], txy = pa[iD * 3 + 1] - pa[iC * 3 + 1], txz = pa[iD * 3 + 2] - pa[iC * 3 + 2];
          let nx = tyy * txz - tyz * txy, ny = tyz * txx - tyx * txz, nz = tyx * txy - tyy * txx;
          const nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
          nx /= nl; ny /= nl; nz /= nl;
          const i = rr + c;
          na[i * 3] = nx; na[i * 3 + 1] = ny; na[i * 3 + 2] = nz;
        }
      }
      pos.needsUpdate = true;
      nrm.needsUpdate = true;
    }
    const tabTX = 0.05 + wW * 0.08 + wR * 0.26 + gaitLift * 1.3 - bodyZ * 0.5 - this.apYaw * 0.1;
    this.tabSVX += ((tabTX - this.tabSX) * 85 - this.tabSVX * 12) * sdt;
    this.tabSX += this.tabSVX * sdt;
    this.tabard.rotation.x = this.tabSX;
    this.tabard.rotation.z = Math.sin(time * 1.8) * 0.025 + wR * Math.sin(this.gPhase - 1.0) * 0.05 + this.apYaw * 0.09;
    const wind = Math.sin(time * 1.3) * 0.03 + Math.sin(time * 2.7 + 0.6) * 0.012;
    const hairTX = wind + wW * 0.03 + wR * 0.15 + gaitLift * 1.5 + 0.15 * airK - bodyZ * 0.4 - this.apYaw * 0.1;
    this.hairSVX += ((hairTX - this.hairSX) * 110 - this.hairSVX * 13) * sdt;
    this.hairSX += this.hairSVX * sdt;
    this.hairBack.rotation.x = this.hairSX;
    this.hairBack.rotation.z = Math.sin(time * 0.9) * 0.02 + wR * Math.sin(this.gPhase - 1.2) * 0.035 + this.torso.rotation.z * 0.5 + this.apYaw * 0.24;
    this.hairFront.rotation.z = Math.sin(time * 0.8) * 0.008;
    this.hairFront.rotation.x = this.hairSX * 0.35;

    // Gems: emissive pulse above the bloom threshold, plus the small additive glow sprites.
    const pulse = 0.5 + 0.5 * Math.sin(time * 2.4);
    this.mats.gem.emissiveIntensity = this.gemBase * (0.82 + 0.36 * pulse);
    for (let i = 0; i < this.gemGlow.length; i++) (this.gemGlow[i].material as THREE.SpriteMaterial).opacity = 0.24 + 0.3 * pulse;
    // Collection weapon elemental glow: cheap breathing on the edge/gem plus the shared glow clock (a few uniforms).
    updateSwordGlowTime(time);
    if (this.collectionSwordMats && this.collectionGlow) {
      const gp = 0.5 + 0.5 * Math.sin(time * this.collectionGlow.freq * 0.6 + 0.4);
      this.collectionSwordMats.edge.emissiveIntensity = Math.min(2.6, this.collectionGlow.edge + this.weaponPlus * 0.1) * (0.86 + 0.26 * gp);
      this.collectionSwordMats.gem.emissiveIntensity = Math.min(2.8, this.collectionGlow.gem + this.weaponPlus * 0.1) * (0.86 + 0.26 * gp);
    }

    // Eyes: live iris time, pupil breathing, lid shadow, and the blink.
    const iu = this.mats.iris.uniforms;
    iu.uTime.value = time;
    iu.uPupil.value = 0.17 + 0.016 * Math.sin(time * 0.7) + 0.006 * Math.sin(time * 1.9 + 0.6);
    this.blinkT -= dt;
    if (this.blinkT <= 0) { this.blinkT = 3.0 + Math.random() * 2.4; this.blink = 1; }
    let amt = 0;
    if (this.blink > 0) {
      this.blink = Math.max(0, this.blink - dt * 7.5);
      const k = Math.sin(Math.min(1, 1 - this.blink) * Math.PI);
      amt = this.blink > 0 ? Math.max(k, this.blink * 0.6) : k;
    }
    this.blinkAmt = amt;
    // The upper lids rotate down around the eye centres; the mesh is shifted so the rotation pivots there.
    const bth = -amt * 0.66, bcs = Math.cos(bth), bsn = Math.sin(bth);
    this.lidMesh.rotation.x = bth;
    this.lidMesh.position.y = LID_PIVOT_Y * (1 - bcs) + LID_PIVOT_Z * bsn;
    this.lidMesh.position.z = LID_PIVOT_Z * (1 - bcs) - LID_PIVOT_Y * bsn;
    iu.uLid.value = amt * 0.75;
    // Head: slow idle turn and nod, plus small clip offsets (chin tuck in the roll, flinch on a hit, look into a swing).
    this.head.rotation.y = Math.sin(time * 0.31) * 0.032 + Math.sin(time * 0.17 + 1.3) * 0.014 + headTurn + clipYaw * 0.25
      - wR * GAIT_R.shoulderYaw * 0.35 * Math.sin(this.gPhase) * (1 - stance);
    this.head.rotation.x = Math.sin(time * 0.27 + 0.4) * 0.016 + hitHeadX - clipPitch * 0.25 - wR * GAIT_R.torsoLean * 0.5;
    this.head.rotation.z = Math.sin(time * 0.23 + 0.9) * 0.009 - clipRoll * 0.5;
    // Brow micro-motion: a faint rest lift and settle, in step with the slow sway.
    if (this.browMesh) {
      const bm = Math.sin(time * 0.47 + 0.6) * 0.00055 + Math.sin(time * 1.13) * 0.00018;
      this.browMesh.position.y = bm;
      this.browMesh.rotation.x = Math.sin(time * 0.39) * 0.006;
    }
    // Skin scatter strength by preset: full wrap + back-light on high and medium, the same cheap term softer on low.
    this.mats.sss.value = this.detail === 'low' ? 0.72 : 1.0;
    // Living gaze: tiny saccades and a slow drift, always forward.
    this.gazeT -= dt;
    if (this.gazeT <= 0) { this.gazeT = 1.4 + Math.random() * 2.4; this.gazeX = (Math.random() - 0.5) * 0.05; this.gazeY = (Math.random() - 0.5) * 0.022; }
    const gk = Math.min(1, dt * 16);
    this.gazeCur.x += (this.gazeX - this.gazeCur.x) * gk; this.gazeCur.y += (this.gazeY - this.gazeCur.y) * gk;
    this.eyeGaze.rotation.y = this.gazeCur.x + Math.sin(time * 0.43) * 0.01;
    this.eyeGaze.rotation.x = -this.gazeCur.y;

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

/**
 * Feet-to-top-of-head height of a built hero rig in metres, measured from the real sculpted skull mesh:
 * the highest vertex of the face geometry above the root sole plane, with the root scale applied. Hair, hats,
 * weapons and the contact shadow are excluded. No hard-coded value: the hero's own geometry is the reference.
 */
export function heroHeadTopHeight(rig: HeroRig): number {
  rig.root.updateMatrixWorld(true);
  // Head layout: headCore (the only scaled Group directly under the head) holds the sculpted face as its first mesh.
  const core = rig.head.children.find((c): c is THREE.Group => (c as THREE.Group).isGroup) ?? rig.head;
  const face = core.children.find((c): c is THREE.Mesh => !!(c as THREE.Mesh).isMesh && !!(c as THREE.Mesh).geometry) as THREE.Mesh | undefined;
  if (!face) throw new Error('Hero rig has no head mesh');
  const baseY = rig.root.getWorldPosition(new THREE.Vector3()).y;
  const pos = face.geometry.attributes.position as THREE.BufferAttribute | undefined;
  if (!pos || pos.count === 0) throw new Error('Hero head mesh has no vertices');
  const v = new THREE.Vector3();
  let top = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(face.matrixWorld);
    const h = v.y - baseY;
    if (h > top) top = h;
  }
  return top;
}
