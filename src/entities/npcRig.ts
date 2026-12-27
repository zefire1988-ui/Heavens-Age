// Service NPC figure: a real human skeleton (pelvis, spine, chest, neck, head, shoulders, upper and lower arms,
// hands, thighs, shins, feet) dressed per role. Built the same way as the hero rig (sculpted head from headSculpt,
// painted face atlas, PBR shared materials, vertex colours) but light: every NPC is one skinned skeleton with at
// most five shared-material skinned meshes, so each NPC costs a few draws. Geometry is cached per role look and
// detail level; the skeleton is per NPC so each one breathes, shifts weight, looks around and turns to the player.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getProcTextures, FACE, FACE_UV, NPC_EYE_UV, NPC_EYE_SWATCH_R } from '../core/heroTex';
import { getTextures } from '../core/textures';
import { glowSpriteMat } from '../core/materials';
import { headSculpt, heroHeadTopHeight, HeroRig } from './rig';

export type NpcDetail = 'low' | 'high';
export type NpcRole = 'job' | 'forge' | 'bank' | 'shop' | 'guild' | 'arena' | 'healer' | 'stones' | 'equipment' | 'mailbox' | 'quest' | 'daily' | 'holiday';

/** Feet offset of the model origin inside the NPC group (mirrors floorField.NPC_MODEL_FEET_Y). */
export const NPC_FEET_OFFSET = 0.225;

// ---------------------------------------------------------------- looks
export interface NpcLook {
  role: string;
  gender: 'm' | 'f';
  skin: number;
  hair: number;
  hairStyle: 'short' | 'long' | 'bun' | 'braid' | 'bald';
  beard: boolean;
  height: number;
  build: number;
  cloth: number;
  cloth2: number;
  trim: number;
  metal: number;
  leather: number;
  boot: number;
  pants: number;
  outfit: 'plate' | 'robe' | 'apron' | 'coat' | 'jerkin' | 'gladiator' | 'tunic';
  hat: 'none' | 'cowl' | 'hood' | 'wizard' | 'courier' | 'crest' | 'festive' | 'circlet' | 'helm';
  prop: 'none' | 'staff' | 'hammer' | 'ledger' | 'scroll' | 'letter' | 'gift' | 'arcanestaff';
  longRobe: boolean;
  /** Skin variation per NPC: -1 cooler, +1 warmer, and a roughness multiplier (about 0.9 to 1.12). */
  skinTemp: number;
  skinRough: number;
}

/** Hard cap on triangles for one NPC head (skull, eyes, lids and ears). */
export const NPC_HEAD_TRI_CAP = 1300;

const FEMALE_NAMES = ['Astrild', 'Yrsa', 'Edda', 'Inga', 'Eir', 'Dagmar', 'Sol', 'Sigrun'];
const SKIN_TONES = [0xf2d6c2, 0xe8b894, 0xd49a6e, 0xb07a52, 0x875a3c];
const HAIR_COLORS = [0x1c1a1e, 0x3a2a1e, 0x5a3a24, 0x7a4020, 0xc89a54, 0x9a9a9e, 0xd8d4cc];

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0);
}

export function npcGenderFor(name: string): 'm' | 'f' {
  for (const f of FEMALE_NAMES) if (new RegExp(`\\b${f}\\b`).test(name)) return 'f';
  return 'm';
}

const BASE_LOOKS: Record<NpcRole, Omit<NpcLook, 'role' | 'gender' | 'skin' | 'skinTemp' | 'skinRough'>> = {
  job: { hair: HAIR_COLORS[5], hairStyle: 'short', beard: true, height: 1.04, build: 1.1, cloth: 0x2c4a78, cloth2: 0x1c3050, trim: 0xffc23a, metal: 0xa8b6c8, leather: 0x3a2a1c, boot: 0x2a2220, pants: 0x22293a, outfit: 'plate', hat: 'helm', prop: 'none', longRobe: false },
  healer: { hair: HAIR_COLORS[4], hairStyle: 'long', beard: false, height: 0.99, build: 0.93, cloth: 0xe9e4d6, cloth2: 0x3fae6a, trim: 0x6ad890, metal: 0xd8d0b8, leather: 0x6a5238, boot: 0x5a4630, pants: 0xd6d0c0, outfit: 'robe', hat: 'hood', prop: 'staff', longRobe: true },
  forge: { hair: HAIR_COLORS[1], hairStyle: 'bald', beard: true, height: 1.03, build: 1.14, cloth: 0x4a4038, cloth2: 0x6a4024, trim: 0xd08a3a, metal: 0x8a9098, leather: 0x7a4a26, boot: 0x2e2420, pants: 0x2e2a28, outfit: 'apron', hat: 'none', prop: 'hammer', longRobe: false },
  bank: { hair: HAIR_COLORS[6], hairStyle: 'bun', beard: false, height: 1.0, build: 0.92, cloth: 0x181c2a, cloth2: 0x252b3c, trim: 0xe4ecf4, metal: 0xe4ecf4, leather: 0x22202a, boot: 0x1a1820, pants: 0x1a1c26, outfit: 'coat', hat: 'none', prop: 'ledger', longRobe: true },
  shop: { hair: HAIR_COLORS[2], hairStyle: 'short', beard: false, height: 0.99, build: 0.98, cloth: 0x8a6a2e, cloth2: 0x5a3a20, trim: 0xc89a4a, metal: 0xb08a48, leather: 0x6a4a2a, boot: 0x3a2a1c, pants: 0x3a3028, outfit: 'jerkin', hat: 'none', prop: 'none', longRobe: false },
  equipment: { hair: HAIR_COLORS[1], hairStyle: 'short', beard: true, height: 1.05, build: 1.12, cloth: 0x5a4a3e, cloth2: 0x6a4a2a, trim: 0xb8c2cc, metal: 0x9aa4ae, leather: 0x6e4a28, boot: 0x34261c, pants: 0x35302c, outfit: 'jerkin', hat: 'none', prop: 'none', longRobe: false },
  stones: { hair: HAIR_COLORS[0], hairStyle: 'long', beard: false, height: 1.01, build: 0.92, cloth: 0x3a2a6e, cloth2: 0x6a4ab0, trim: 0xd8c0ff, metal: 0xb8a8e0, leather: 0x2e2440, boot: 0x241c30, pants: 0x2a2046, outfit: 'robe', hat: 'wizard', prop: 'arcanestaff', longRobe: true },
  mailbox: { hair: HAIR_COLORS[2], hairStyle: 'short', beard: false, height: 0.99, build: 0.97, cloth: 0x2a5a66, cloth2: 0x9ae8f0, trim: 0xc8a44a, metal: 0xc8a44a, leather: 0x6a4426, boot: 0x2e2218, pants: 0x2a2e36, outfit: 'jerkin', hat: 'courier', prop: 'letter', longRobe: false },
  quest: { hair: HAIR_COLORS[2], hairStyle: 'braid', beard: false, height: 1.0, build: 0.93, cloth: 0x9a6a2e, cloth2: 0x5a3a20, trim: 0xffe08a, metal: 0xc8a44a, leather: 0x6a4a2a, boot: 0x3a2a1c, pants: 0x4a3a2a, outfit: 'robe', hat: 'cowl', prop: 'scroll', longRobe: true },
  guild: { hair: HAIR_COLORS[3], hairStyle: 'braid', beard: false, height: 0.99, build: 0.92, cloth: 0x5a3ab4, cloth2: 0x2e1f68, trim: 0xffd75a, metal: 0xffd75a, leather: 0x3a2a50, boot: 0x241c3a, pants: 0x2c2456, outfit: 'robe', hat: 'circlet', prop: 'scroll', longRobe: true },
  arena: { hair: HAIR_COLORS[0], hairStyle: 'short', beard: false, height: 1.06, build: 1.15, cloth: 0x9a2a22, cloth2: 0x5a1a18, trim: 0xd09a4a, metal: 0xb08a5a, leather: 0x5a2a20, boot: 0x3a201c, pants: 0x3a201c, outfit: 'gladiator', hat: 'crest', prop: 'none', longRobe: false },
  daily: { hair: HAIR_COLORS[2], hairStyle: 'long', beard: false, height: 0.98, build: 0.94, cloth: 0xb85a22, cloth2: 0xffc86a, trim: 0xffc86a, metal: 0xd8a850, leather: 0x5a3a20, boot: 0x3a2418, pants: 0x4a2e1e, outfit: 'tunic', hat: 'none', prop: 'scroll', longRobe: false },
  holiday: { hair: HAIR_COLORS[4], hairStyle: 'long', beard: false, height: 1.0, build: 0.95, cloth: 0xe83a7a, cloth2: 0xffffff, trim: 0xffd75a, metal: 0xffd75a, leather: 0xffffff, boot: 0x9a2248, pants: 0xf2e6ea, outfit: 'coat', hat: 'hood', prop: 'gift', longRobe: true }
};

export function npcLookFor(type: string, name: string): NpcLook {
  const role = (type in BASE_LOOKS ? type : 'shop') as NpcRole;
  const base = BASE_LOOKS[role];
  const gender = npcGenderFor(name);
  const h = hashStr(name);
  const look: NpcLook = {
    ...base, role, gender,
    skin: SKIN_TONES[h % SKIN_TONES.length],
    skinTemp: (((h >>> 5) & 255) / 255 - 0.5) * 1.6,
    skinRough: 0.92 + (((h >>> 13) & 255) / 255) * 0.2,
    hair: base.hair,
    hairStyle: gender === 'f' ? (base.hairStyle === 'short' || base.hairStyle === 'bald' ? 'long' : base.hairStyle) : base.hairStyle,
    beard: base.beard && gender === 'm'
  };
  // Two named variants of the same service read differently: the Chronicler (man, cool scholar robe, book) and
  // the Quest Giver (woman, warm scholar robe, scroll).
  if (role === 'quest' && /Chronicler|Ottar/.test(name)) {
    look.cloth = 0x35505a; look.cloth2 = 0x23343c; look.trim = 0xc8a44a; look.hair = HAIR_COLORS[5]; look.beard = true;
    look.hairStyle = 'short'; look.prop = 'ledger'; look.hat = 'cowl'; look.height = 1.03; look.build = 0.98;
    look.skin = SKIN_TONES[1];
  }
  if (gender === 'f') look.beard = false;
  if (!look.beard && base.beard) look.gender = gender;
  return look;
}

/** Look signature: two NPCs with the same signature share their geometry cache entry. */
export function npcLookKey(look: NpcLook): string {
  return `${look.role}|${look.gender}|${look.skin}|${look.hair}|${look.hairStyle}|${look.beard ? 1 : 0}|${look.height}|${look.build}|${look.cloth}|${look.cloth2}|${look.trim}|${look.metal}|${look.leather}|${look.boot}|${look.pants}|${look.outfit}|${look.hat}|${look.prop}|${look.longRobe ? 1 : 0}`;
}

// ---------------------------------------------------------------- shared materials
interface NpcMats {
  face: Map<number, THREE.MeshPhysicalMaterial>;
  skin: THREE.MeshPhysicalMaterial;
  cloth: THREE.MeshPhysicalMaterial;
  metal: THREE.MeshPhysicalMaterial;
  hair: THREE.MeshPhysicalMaterial;
}
let npcMats: NpcMats | null = null;

/** Colour ratio that turns the painted warm-north skin atlas into another skin tone, warmed or cooled per NPC. */
function toneRatio(hex: number, temp = 0): THREE.Color {
  const t = new THREE.Color(hex);
  const base = new THREE.Color().setRGB(232 / 255, 182 / 255, 154 / 255, THREE.SRGBColorSpace);
  const r = Math.min(2, t.r / base.r), g = Math.min(2, t.g / base.g), b = Math.min(2, t.b / base.b);
  const w = temp * 0.06;
  return new THREE.Color(Math.min(2, r * (1 + w)), Math.min(2, g * (1 + w * 0.15)), Math.min(2, b * (1 - w * 1.15)));
}

function getNpcMats(): NpcMats {
  if (npcMats) return npcMats;
  const proc = getProcTextures();
  const tex = getTextures();
  const face = new Map<number, THREE.MeshPhysicalMaterial>();
  const skin = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, vertexColors: true, map: proc.skinMap, normalMap: proc.skinNormal, normalScale: new THREE.Vector2(0.4, 0.4),
    roughness: 0.64, roughnessMap: proc.skinRough, metalness: 0.0, sheen: 0.1, sheenRoughness: 0.55, sheenColor: new THREE.Color(0xffc8ae),
    clearcoat: 0.04, clearcoatRoughness: 0.5, envMapIntensity: 0.32
  });
  const cloth = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, vertexColors: true, roughness: 0.74, metalness: 0.03, normalMap: tex.clothNormal, normalScale: new THREE.Vector2(0.8, 0.8),
    sheen: 0.18, sheenRoughness: 0.6, sheenColor: new THREE.Color(0xdfe6f2), clearcoat: 0.08, clearcoatRoughness: 0.55, envMapIntensity: 0.35
  });
  const metal = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, vertexColors: true, metalness: 1.0, roughness: 0.42, normalMap: tex.metalNormal, normalScale: new THREE.Vector2(0.22, 0.22),
    clearcoat: 0.2, clearcoatRoughness: 0.24, envMapIntensity: 1.45
  });
  const hair = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, vertexColors: true, map: proc.hairTile, normalMap: proc.hairNormal, normalScale: new THREE.Vector2(0.9, 0.9),
    roughness: 0.58, metalness: 0.0, sheen: 0.35, sheenRoughness: 0.38, sheenColor: new THREE.Color(0xe8f0ff), envMapIntensity: 0.4
  });
  npcMats = { face, skin, cloth, metal, hair };
  return npcMats;
}

function faceMatFor(look: NpcLook): THREE.MeshPhysicalMaterial {
  const mats = getNpcMats();
  const key = look.skin * 100000 + Math.round((look.skinTemp + 1) * 500) * 100 + Math.round((look.skinRough - 0.9) * 1000);
  let m = mats.face.get(key);
  if (m) return m;
  const proc = getProcTextures();
  const rough = 0.86 + (look.skinRough - 0.92) * 0.8; // a little shinier or matter per NPC
  const ns = 0.40 + Math.abs(look.skinTemp) * 0.04;
  m = new THREE.MeshPhysicalMaterial({
    color: toneRatio(look.skin, look.skinTemp), map: proc.faceMap, normalMap: proc.faceNormal, normalScale: new THREE.Vector2(ns, ns),
    roughness: Math.min(1.05, Math.max(0.78, rough)), roughnessMap: proc.faceRough, metalness: 0.0, sheen: 0.08, sheenRoughness: 0.6, sheenColor: new THREE.Color(0xffc4a6),
    clearcoat: 0.03, clearcoatRoughness: 0.5, emissive: 0x3a1a12, emissiveIntensity: 0.05, envMapIntensity: 0.28
  });
  mats.face.set(key, m);
  return m;
}

// ---------------------------------------------------------------- NPC sculpted head, eyes, lids and ears
/** Head centre and scale shared with the body (unchanged from the old NPC head so height stays exact). */
const HC = { x: 0, y: 1.685, z: 0.012, k: 0.72 };

function placeGeo(g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): THREE.BufferGeometry {
  return g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)));
}
function flipTris(g: THREE.BufferGeometry): void {
  const idx = g.index; if (!idx) return;
  const a = idx.array as Uint16Array | Uint32Array;
  for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; }
  idx.needsUpdate = true; g.computeVertexNormals();
}
function normalsOut(g: THREE.BufferGeometry, test: (p: THREE.Vector3, n: THREE.Vector3) => number): void {
  g.computeVertexNormals();
  const p = g.attributes.position, n = g.attributes.normal; let sum = 0;
  for (let i = 0; i < p.count; i++) sum += test(new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i)), new THREE.Vector3(n.getX(i), n.getY(i), n.getZ(i)));
  if (sum < 0) flipTris(g);
}
function bufGeo(pos: number[], uv: number[], idx: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

const npcHeadCache = new Map<string, THREE.BufferGeometry>();
/** High resolution sculpted NPC skull: a front-dense sphere grid so the nose, lips, brow and chin resolve. */
function npcHeadGeo(low: boolean): THREE.BufferGeometry {
  const key = low ? 'low' : 'high'; const hit = npcHeadCache.get(key); if (hit) return hit;
  const cols = low ? 14 : 24, rows = low ? 11 : 17;
  const lons: number[] = [];
  for (let c = 0; c < cols; c++) { const u = -1 + 2 * (c / cols); lons.push(Math.sign(u) * Math.PI * Math.pow(Math.abs(u), 1.75)); }
  // Latitude samples: denser across the face (brow to chin), with the poles at the top and bottom of the skull.
  const fine = 2400, latsFine: number[] = [], cdf: number[] = [];
  let acc = 0;
  for (let i = 0; i <= fine; i++) {
    const lat = -Math.PI / 2 + Math.PI * (i / fine);
    const w = 1 + 2.2 * Math.exp(-(((lat + 0.18) / 0.62) ** 2));
    acc += w; latsFine.push(lat); cdf.push(acc);
  }
  const lats: number[] = [];
  for (let r = 0; r <= rows; r++) {
    const target = acc * (1 - r / rows); let k = cdf.findIndex((v) => v >= target); if (k < 0) k = fine;
    lats.push(r === 0 ? Math.PI / 2 : r === rows ? -Math.PI / 2 : latsFine[k]);
  }
  void lons[0];
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const addVert = (nx: number, ny: number, nz: number): number => {
    const [x, y, z] = headSculpt(nx, ny, nz);
    pos.push(HC.x + x * HC.k, HC.y + y * HC.k, HC.z + z * HC.k);
    uv.push(0.5 + x / (2 * FACE_UV.hw), 0.5 + y / (2 * FACE_UV.hh));
    return pos.length / 3 - 1;
  };
  const north = addVert(0, 1, 0);
  const rowStart: number[] = [];
  for (let r = 1; r < rows; r++) {
    rowStart[r] = pos.length / 3;
    const lat = lats[r], c = Math.cos(lat), sy = Math.sin(lat);
    for (let col = 0; col <= cols; col++) { const lon = lons[col % cols]; addVert(c * Math.sin(lon), sy, c * Math.cos(lon)); }
  }
  const south = addVert(0, -1, 0);
  const at = (r: number, c: number): number => rowStart[r] + c;
  for (let c = 0; c < cols; c++) idx.push(north, at(1, c), at(1, c + 1));
  for (let r = 1; r < rows - 1; r++) for (let c = 0; c < cols; c++) {
    const a = at(r, c), b = at(r, c + 1), d = at(r + 1, c), e = at(r + 1, c + 1);
    idx.push(a, d, b, d, e, b);
  }
  for (let c = 0; c < cols; c++) idx.push(south, at(rows - 1, c + 1), at(rows - 1, c));
  const g = bufGeo(pos, uv, idx);
  normalsOut(g, (p, n) => n.dot(p.clone().sub(new THREE.Vector3(HC.x, HC.y, HC.z))));
  g.computeBoundingBox();
  npcHeadCache.set(key, g);
  return g;
}

function eyeScleraGeo(ER: number, segs: number, rings: number): THREE.BufferGeometry {
  const zs = 0.95, half = 1.18, su = NPC_EYE_UV.sclera[0], sv = NPC_EYE_UV.sclera[1];
  const pos: number[] = [0, 0, ER * zs], uv: number[] = [su, sv], idx: number[] = [];
  const sm = Math.sin(half), sr = NPC_EYE_SWATCH_R * 0.94;
  for (let j = 1; j <= rings; j++) {
    const th = half * (j / rings), st = Math.sin(th), ct = Math.cos(th);
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2, rr = (st / sm) * sr;
      pos.push(ER * st * Math.cos(a), ER * st * Math.sin(a), ER * ct * zs);
      uv.push(su + rr * Math.cos(a), sv + rr * Math.sin(a));
    }
  }
  for (let i = 0; i < segs; i++) idx.push(0, 1 + i, 1 + (i + 1) % segs);
  for (let j = 1; j < rings; j++) for (let i = 0; i < segs; i++) {
    const r0 = 1 + (j - 1) * segs, r1 = 1 + j * segs, i1 = (i + 1) % segs;
    idx.push(r0 + i, r1 + i, r1 + i1, r0 + i, r1 + i1, r0 + i1);
  }
  const g = bufGeo(pos, uv, idx); normalsOut(g, (_p, n) => n.z); return g;
}
/** Disc that hugs the front of the eyeball, mapped to one atlas swatch (iris, pupil or highlight). */
function eyeDiscGeo(ER: number, radius: number, segs: number, rings: number, swatch: readonly [number, number], lift: number, bulge: number): THREE.BufferGeometry {
  const zs = 0.95, su = swatch[0], sv = swatch[1], sr = NPC_EYE_SWATCH_R * 0.90;
  const zAt = (r: number): number => zs * Math.sqrt(Math.max(0, ER * ER - r * r)) + lift + bulge * (1 - (r / radius) ** 2);
  const pos: number[] = [0, 0, zAt(0)], uv: number[] = [su, sv], idx: number[] = [];
  for (let j = 1; j <= rings; j++) {
    const r = radius * (j / rings);
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      pos.push(r * Math.cos(a), r * Math.sin(a), zAt(r));
      const rr = (r / radius) * sr;
      uv.push(su + rr * Math.cos(a), sv + rr * Math.sin(a));
    }
  }
  for (let i = 0; i < segs; i++) idx.push(0, 1 + i, 1 + (i + 1) % segs);
  for (let j = 1; j < rings; j++) for (let i = 0; i < segs; i++) {
    const r0 = 1 + (j - 1) * segs, r1 = 1 + j * segs, i1 = (i + 1) % segs;
    idx.push(r0 + i, r1 + i, r1 + i1, r0 + i, r1 + i1, r0 + i1);
  }
  const g = bufGeo(pos, uv, idx); normalsOut(g, (_p, n) => n.z); return g;
}
/** Small catchlight hexagon in the upper-left of the iris. */
function eyeHighlightGeo(ER: number, x0: number, y0: number, radius: number, lift: number): THREE.BufferGeometry {
  const zs = 0.95, su = NPC_EYE_UV.highlight[0], sv = NPC_EYE_UV.highlight[1];
  const zAt = (x: number, y: number): number => zs * Math.sqrt(Math.max(0, ER * ER - x * x - y * y)) + lift;
  const pos: number[] = [x0, y0, zAt(x0, y0)], uv: number[] = [su, sv], idx: number[] = [];
  const segs = 6;
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2, px = x0 + radius * Math.cos(a), py = y0 + radius * Math.sin(a);
    pos.push(px, py, zAt(px, py)); uv.push(su, sv);
  }
  for (let i = 0; i < segs; i++) idx.push(0, 1 + i, 1 + (i + 1) % segs);
  const g = bufGeo(pos, uv, idx); normalsOut(g, (_p, n) => n.z); return g;
}
function eyeLidGeo(ER: number, sx: number, upper: boolean, segs: number, rows: number): THREE.BufferGeometry {
  const LR = ER + 0.0024, zs = 0.95, A = 1.03, tilt = 0.07, upH = 0.275, lowH = 0.325;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const rim = upper ? 0.20 : -0.17;
  for (let i = 0; i <= segs; i++) {
    const u = -1 + 2 * (i / segs), ap = u * A, a = ap * sx;
    const bc = 0.012 + tilt * u, k = 1 - Math.min(1, (ap / A) ** 2);
    const b0 = upper ? bc + upH * k : bc - lowH * k;
    for (let j = 0; j <= rows; j++) {
      const s = j / rows, b = b0 + rim * s;
      const roll = 1 + 0.045 * (1 - Math.min(1, s / 0.5));
      const ct = Math.cos(b), st = Math.sin(b);
      pos.push(LR * roll * ct * Math.sin(a), LR * roll * st, LR * roll * zs * ct * Math.cos(a));
      uv.push(i / segs, s);
    }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < rows; j++) {
    const a0 = i * (rows + 1) + j, b0 = (i + 1) * (rows + 1) + j;
    const rev = sx < 0 ? upper : !upper;
    if (!rev) idx.push(a0, b0, a0 + 1, b0, b0 + 1, a0 + 1); else idx.push(a0, a0 + 1, b0, b0, a0 + 1, b0 + 1);
  }
  return bufGeo(pos, uv, idx);
}

interface NpcEyeParts { face: THREE.BufferGeometry[]; lids: { geo: THREE.BufferGeometry; upper: boolean; sx: number }[]; tris: { sclera: number; iris: number; pupil: number; highlight: number; lids: number }; }
const npcEyeCache = new Map<string, NpcEyeParts>();
function npcEyeParts(low: boolean, irisIdx: number, withHighlight: boolean): NpcEyeParts {
  const key = `${low ? 'l' : 'h'}|${irisIdx}|${withHighlight ? 1 : 0}`; const hit = npcEyeCache.get(key); if (hit) return hit;
  const ER = FACE.eyeR * HC.k, EX = FACE.eyeX * HC.k, EY = HC.y + FACE.eyeY * HC.k, EZ = HC.z + (FACE.eyeZ - 0.001) * HC.k;
  const irisSwatch = [NPC_EYE_UV.irisBrown, NPC_EYE_UV.irisBlue, NPC_EYE_UV.irisGreen][irisIdx % 3];
  const face: THREE.BufferGeometry[] = [], lids: { geo: THREE.BufferGeometry; upper: boolean; sx: number }[] = [];
  const sSeg = low ? 6 : 10, sRing = low ? 1 : 2, iSeg = low ? 6 : 10, iRing = 1, pSeg = low ? 5 : 8;
  const IR = ER * 0.43, PR = IR * 0.42;
  let tris = { sclera: 0, iris: 0, pupil: 0, highlight: 0, lids: 0 };
  for (const sx of [-1, 1]) {
    const ex = sx * EX;
    const sclera = placeGeo(eyeScleraGeo(ER, sSeg, sRing), ex, EY, EZ);
    const iris = placeGeo(eyeDiscGeo(ER, IR, iSeg, iRing, irisSwatch, 0.0007, 0.0010), ex, EY, EZ);
    const pupil = placeGeo(eyeDiscGeo(ER, PR, pSeg, 1, NPC_EYE_UV.pupil, 0.0019, 0.0010), ex, EY, EZ);
    face.push(sclera, iris, pupil);
    tris.sclera += sclera.index!.count / 3; tris.iris += iris.index!.count / 3; tris.pupil += pupil.index!.count / 3;
    if (withHighlight) {
      const hx = -IR * 0.36, hy = IR * 0.38;
      const hl = placeGeo(eyeHighlightGeo(ER, hx, hy, ER * 0.085, 0.0042), ex, EY, EZ);
      face.push(hl); tris.highlight += hl.index!.count / 3;
    }
    for (const upper of [true, false]) {
      const lg = placeGeo(eyeLidGeo(ER, sx, upper, low ? 4 : 7, low ? 1 : 2), ex, EY, EZ);
      lids.push({ geo: lg, upper, sx }); tris.lids += lg.index!.count / 3;
    }
  }
  const out = { face, lids, tris };
  npcEyeCache.set(key, out);
  return out;
}

const npcEarCache = new Map<string, { geo: THREE.BufferGeometry; dark: boolean }[]>();
function npcEarParts(low: boolean, sx: number): { geo: THREE.BufferGeometry; dark: boolean }[] {
  const key = `${low ? 'l' : 'h'}|${sx}`; const hit = npcEarCache.get(key); if (hit) return hit;
  const ex = HC.x + sx * 0.109, ey = HC.y + 0.010, ez = HC.z - 0.004;
  const parts: { geo: THREE.BufferGeometry; dark: boolean }[] = [];
  // Outer ear shell: a rounded oval that sits half in the skull side.
  const shell = placeGeo(new THREE.SphereGeometry(1, low ? 5 : 6, low ? 3 : 4), ex, ey, ez, 0, sx * 0.30, 0, 0.0118, 0.029, 0.0185);
  parts.push({ geo: shell, dark: false });
  // Helix rim: a raised C-shaped band around the back and top of the ear.
  {
    const segs = low ? 3 : 6, pos: number[] = [], uv: number[] = [], idx: number[] = [];
    const ph0 = -0.22, ph1 = Math.PI + 0.30;
    for (let i = 0; i <= segs; i++) {
      const ph = ph0 + (ph1 - ph0) * (i / segs);
      for (let j = 0; j < 2; j++) {
        const rr = j === 0 ? 0.78 : 1.04;
        pos.push(ex + sx * (0.0132 + 0.0018 * j), ey + 0.029 * rr * Math.cos(ph), ez - 0.002 - 0.018 * rr * Math.sin(ph));
        uv.push(i / segs, j);
      }
    }
    for (let i = 0; i < segs; i++) for (let j = 0; j < 1; j++) {
      const a = i * 2 + j, b = (i + 1) * 2 + j;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    const g = bufGeo(pos, uv, idx); normalsOut(g, (_p, n) => n.x * sx);
    parts.push({ geo: g, dark: false });
  }
  // Concha shadow: a small dark inset disc in the bowl of the ear.
  {
    const n = low ? 4 : 6, pos: number[] = [], uv: number[] = [], idx: number[] = [];
    const cx = ex + sx * 0.0142, cy = ey - 0.001, cz = ez + 0.005;
    pos.push(cx, cy, cz); uv.push(0.5, 0.5);
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; pos.push(cx, cy + 0.009 * Math.cos(a), cz + 0.012 * Math.sin(a)); uv.push(0.5 + 0.2 * Math.cos(a), 0.5 + 0.2 * Math.sin(a)); }
    for (let i = 0; i < n; i++) idx.push(0, 1 + i, 1 + (i + 1) % n);
    const g = bufGeo(pos, uv, idx); normalsOut(g, (_p, nrm) => nrm.x * sx);
    parts.push({ geo: g, dark: true });
  }
  npcEarCache.set(key, parts);
  return parts;
}

const npcBrowCache = new Map<string, THREE.BufferGeometry[]>();
/** Short 3D eyebrow strips that follow the brow ridge, so the brows read from every angle. */
function npcBrowParts(low: boolean): THREE.BufferGeometry[] {
  const key = low ? 'l' : 'h'; const hit = npcBrowCache.get(key); if (hit) return hit;
  const out: THREE.BufferGeometry[] = [];
  const segs = low ? 3 : 4;
  const Z = (xc: number, yc: number): number => {
    const dz = 0.19 * Math.sqrt(Math.max(0.01, 1 - (xc / 0.145) ** 2 - (yc / 0.204) ** 2));
    const [, , z] = headSculpt(xc, yc, dz);
    return HC.z + z * HC.k + 0.0022;
  };
  for (const sx of [-1, 1]) {
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const xc = sx * (0.016 + 0.060 * u);
      const yc = 0.079 + 0.0062 * Math.sin(Math.PI * Math.min(1, u * 1.05)) - 0.003 * u;
      const hw = 0.0029 * (1 - 0.58 * u) + 0.0006;
      for (let j = 0; j < 2; j++) {
        const yj = yc + (j === 0 ? -hw : hw);
        pos.push(HC.x + xc * HC.k, HC.y + yj * HC.k, Z(xc, yj));
        uv.push(u, j);
      }
    }
    for (let i = 0; i < segs; i++) {
      const a = i * 2, b = (i + 1) * 2;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    const g = bufGeo(pos, uv, idx); normalsOut(g, (_p, n) => n.z);
    out.push(g);
  }
  npcBrowCache.set(key, out);
  return out;
}

const npcBeardCache = new Map<string, THREE.BufferGeometry[]>();
/** Short full beard that follows the jaw, cheeks and upper lip of the sculpted head. */
function npcBeardParts(low: boolean): THREE.BufferGeometry[] {
  const key = low ? 'l' : 'h'; const hit = npcBeardCache.get(key); if (hit) return hit;
  // Grid on the sculpted lower face; the bottom and top edge follow a latitude that can vary with longitude.
  const patch = (lon0: number, lon1: number, bot: (t: number) => number, top: (t: number) => number, us: number, vs: number, off: number): THREE.BufferGeometry => {
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (let i = 0; i <= us; i++) {
      const t = i / us, lon = lon0 + (lon1 - lon0) * t;
      const la = bot(t), lb = top(t);
      for (let j = 0; j <= vs; j++) {
        const lat = la + (lb - la) * (j / vs), cl = Math.cos(lat), sl = Math.sin(lat);
        const nx = cl * Math.sin(lon), ny = sl, nz = cl * Math.cos(lon);
        const [x, y, z] = headSculpt(nx, ny, nz);
        let ox = nx / 0.145, oy = ny / 0.204, oz = nz / 0.19; const ol = Math.hypot(ox, oy, oz) || 1; ox /= ol; oy /= ol; oz /= ol;
        pos.push(HC.x + (x + ox * off) * HC.k, HC.y + (y + oy * off) * HC.k, HC.z + (z + oz * off) * HC.k);
        uv.push(t, j / vs);
      }
    }
    for (let i = 0; i < us; i++) for (let j = 0; j < vs; j++) {
      const a = i * (vs + 1) + j, b = (i + 1) * (vs + 1) + j, c = a + 1, d = b + 1;
      idx.push(a, c, b, c, d, b);
    }
    const g = bufGeo(pos, uv, idx);
    normalsOut(g, (p, n) => n.dot(p.clone().sub(new THREE.Vector3(HC.x, HC.y, HC.z))));
    return g;
  };
  const out: THREE.BufferGeometry[] = [];
  // chin and jaw beard below the mouth
  out.push(patch(-1.18, 1.18, () => -1.43, () => -0.80, low ? 4 : 8, low ? 2 : 3, 0.016));
  // cheek beards from the jaw up to the sideburns, framing the mouth
  out.push(patch(0.50, 1.15, () => -0.82, (t) => -0.60 + 0.46 * t, low ? 2 : 4, low ? 2 : 3, 0.014));
  out.push(patch(-1.15, -0.50, () => -0.82, (t) => -0.60 + 0.46 * (1 - t), low ? 2 : 4, low ? 2 : 3, 0.014));
  // moustache above the upper lip, thinner and tapered at the corners
  out.push(patch(-0.48, 0.48, (t) => -0.475 - 0.045 * Math.pow(Math.abs(2 * t - 1), 1.3), (t) => -0.405 - 0.055 * Math.pow(Math.abs(2 * t - 1), 1.2), low ? 3 : 6, 1, 0.010));
  npcBeardCache.set(key, out);
  return out;
}

// ---------------------------------------------------------------- skeleton
export const BONE_NAMES = [
  'pelvis', 'spine', 'chest', 'neck', 'head',
  'shoulderL', 'upperArmL', 'lowerArmL', 'handL',
  'shoulderR', 'upperArmR', 'lowerArmR', 'handR',
  'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'
] as const;
export type BoneName = (typeof BONE_NAMES)[number];
const BONE_IDX: Record<string, number> = {};
BONE_NAMES.forEach((n, i) => { BONE_IDX[n] = i; });

export type Pose = Partial<Record<BoneName, [number, number, number]>>;

interface Layout { sw: number; hipX: number; hipW: number; chestW: number; waistW: number; build: number; female: boolean; }

function layoutFor(look: NpcLook): Layout {
  const female = look.gender === 'f';
  return {
    sw: (female ? 0.162 : 0.195) * look.build,
    hipX: (female ? 0.1 : 0.092) * (0.94 + 0.08 * look.build),
    hipW: female ? 0.178 : 0.168,
    chestW: (female ? 0.16 : 0.19) * look.build,
    waistW: female ? 0.132 : 0.152,
    build: look.build, female
  };
}

/** Local rest offset of each bone from its parent (metres). */
function boneDefs(L: Layout): Record<BoneName, { parent: BoneName | null; pos: [number, number, number] }> {
  const sw = L.sw, hipX = L.hipX;
  return {
    pelvis: { parent: null, pos: [0, 0.98, 0] },
    spine: { parent: 'pelvis', pos: [0, 0.12, 0.005] },
    chest: { parent: 'spine', pos: [0, 0.16, 0] },
    neck: { parent: 'chest', pos: [0, 0.22, -0.005] },
    head: { parent: 'neck', pos: [0, 0.1, 0.01] },
    shoulderL: { parent: 'chest', pos: [-sw, 0.17, 0] },
    upperArmL: { parent: 'shoulderL', pos: [-0.025, -0.035, 0] },
    lowerArmL: { parent: 'upperArmL', pos: [0, -0.3, 0] },
    handL: { parent: 'lowerArmL', pos: [0, -0.27, 0] },
    shoulderR: { parent: 'chest', pos: [sw, 0.17, 0] },
    upperArmR: { parent: 'shoulderR', pos: [0.025, -0.035, 0] },
    lowerArmR: { parent: 'upperArmR', pos: [0, -0.3, 0] },
    handR: { parent: 'lowerArmR', pos: [0, -0.27, 0] },
    thighL: { parent: 'pelvis', pos: [-hipX, -0.04, 0] },
    shinL: { parent: 'thighL', pos: [0, -0.44, 0] },
    footL: { parent: 'shinL', pos: [0, -0.415, 0] },
    thighR: { parent: 'pelvis', pos: [hipX, -0.04, 0] },
    shinR: { parent: 'thighR', pos: [0, -0.44, 0] },
    footR: { parent: 'shinR', pos: [0, -0.415, 0] }
  };
}

function restWorldPos(name: BoneName, defs: Record<BoneName, { parent: BoneName | null; pos: [number, number, number] }>): THREE.Vector3 {
  const chain: BoneName[] = [];
  let cur: BoneName | null = name;
  while (cur) { chain.push(cur); cur = defs[cur].parent; }
  const v = new THREE.Vector3();
  for (let i = chain.length - 1; i >= 0; i--) { const p = defs[chain[i]].pos; v.x += p[0]; v.y += p[1]; v.z += p[2]; }
  return v;
}

function poseWorldMatrix(name: BoneName, pose: Pose, defs: Record<BoneName, { parent: BoneName | null; pos: [number, number, number] }>): THREE.Matrix4 {
  const chain: BoneName[] = [];
  let cur: BoneName | null = name;
  while (cur) { chain.push(cur); cur = defs[cur].parent; }
  const m = new THREE.Matrix4();
  for (let i = chain.length - 1; i >= 0; i--) {
    const b = chain[i]; const p = defs[b].pos; const r = pose[b];
    const local = new THREE.Matrix4().compose(
      new THREE.Vector3(p[0], p[1], p[2]),
      r ? new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0], r[1], r[2])) : new THREE.Quaternion(),
      new THREE.Vector3(1, 1, 1));
    m.multiply(local);
  }
  return m;
}

function poseFor(look: NpcLook): Pose {
  const P: Pose = {
    upperArmL: [0.04, 0, -0.09], upperArmR: [0.04, 0, 0.09],
    lowerArmL: [-0.14, 0, 0], lowerArmR: [-0.14, 0, 0]
  };
  switch (look.prop) {
    case 'staff': P.upperArmR = [-0.12, 0, 0.14]; P.lowerArmR = [-0.3, 0, 0]; P.handR = [0.1, 0, 0]; break;
    case 'arcanestaff': P.upperArmR = [-0.14, 0, 0.16]; P.lowerArmR = [-0.28, 0, 0]; P.handR = [0.08, 0, 0]; break;
    case 'hammer': P.upperArmR = [-0.42, 0, 0.16]; P.lowerArmR = [-1.28, 0, 0]; P.handR = [0.12, 0, 0]; break;
    case 'ledger': P.upperArmL = [-0.32, 0, -0.02]; P.lowerArmL = [-1.24, 0.42, 0]; P.handL = [0.3, 0, 0]; break;
    case 'scroll': P.upperArmR = [-0.28, 0, 0.12]; P.lowerArmR = [-1.22, 0, 0]; P.handR = [0.1, 0, 0]; break;
    case 'letter': P.upperArmR = [-0.3, 0, 0.12]; P.lowerArmR = [-1.3, 0, 0]; P.handR = [0.1, 0, 0]; break;
    case 'gift': P.upperArmR = [-0.24, 0, 0.14]; P.lowerArmR = [-1.1, 0, 0]; P.handR = [0.08, 0, 0]; P.upperArmL = [-0.2, 0, -0.14]; P.lowerArmL = [-0.95, 0, 0]; break;
    default: break;
  }
  return P;
}

// ---------------------------------------------------------------- geometry helpers
interface RawPart { g: THREE.BufferGeometry; bone: number; color: number | null }

function safeMenus(detail: NpcDetail): { segMul: number; rowsMul: number } {
  return detail === 'low' ? { segMul: 0.62, rowsMul: 0.62 } : { segMul: 1, rowsMul: 1 };
}

class Fig {
  bins: Record<'cloth' | 'metal' | 'skin' | 'hair', RawPart[]> = { cloth: [], metal: [], skin: [], hair: [] };
  face: THREE.BufferGeometry | null = null;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);

  add(bin: 'cloth' | 'metal' | 'skin' | 'hair', geo: THREE.BufferGeometry, color: number, bone: string, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx, pre: THREE.Matrix4 | null = null): void {
    const g = geo.clone();
    this.e.set(rx, ry, rz); this.q.setFromEuler(this.e);
    this.m.compose(this.v.set(x, y, z), this.q, new THREE.Vector3(sx, sy, sz));
    if (pre) this.m.premultiply(pre);
    g.applyMatrix4(this.m);
    this.bins[bin].push({ g, bone: BONE_IDX[bone], color });
  }
}

export interface NpcHeadParts { total: number; face: number; sclera: number; iris: number; pupil: number; highlight: number; lids: number; ears: number; eyes: number; pupils: number; earCount: number; nose: boolean; noseTipZ: number; cheekZ: number; }
interface FigGeos { cloth?: THREE.BufferGeometry; metal?: THREE.BufferGeometry; skin?: THREE.BufferGeometry; hair?: THREE.BufferGeometry; face?: THREE.BufferGeometry; tris: number; headTop: number; headParts: NpcHeadParts; }

let heroHeightCache: number | null = null;

/**
 * Feet-to-top-of-head height of the built hero rig in metres, measured once from the sculpted skull mesh of a real
 * HeroRig (root scale applied, hair, hats and weapon excluded). Every service NPC is scaled to this height.
 */
export function heroFeetToHeadHeight(): number {
  if (heroHeightCache === null) {
    const hero = new HeroRig('mercenary', 0, null, { detail: 'high' });
    const h = heroHeadTopHeight(hero);
    if (!(h > 0.5 && h < 6)) throw new Error(`Hero head height measurement failed: ${h}`);
    heroHeightCache = h;
  }
  return heroHeightCache;
}

const geoCache = new Map<string, FigGeos>();

function prepPart(g: THREE.BufferGeometry, bone: number, color: number | null): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g.clone();
  const n = ng.attributes.position.count;
  if (!ng.attributes.normal) ng.computeVertexNormals();
  if (!ng.attributes.uv) ng.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  if (color !== null) {
    const arr = new Float32Array(n * 3); const c = new THREE.Color(color);
    for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
    ng.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  }
  const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { si[i * 4] = bone; sw[i * 4] = 1; }
  ng.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  ng.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  for (const k of Object.keys(ng.attributes)) if (!['position', 'normal', 'uv', 'color', 'skinIndex', 'skinWeight'].includes(k)) ng.deleteAttribute(k);
  g.dispose();
  return ng;
}

function buildGeos(look: NpcLook, detail: NpcDetail): FigGeos {
  const key = `${npcLookKey(look)}|${detail}`;
  const hit = geoCache.get(key);
  if (hit) return hit;
  const L = layoutFor(look);
  const defs = boneDefs(L);
  const P = poseFor(look);
  const { segMul, rowsMul } = safeMenus(detail);
  const low = detail === 'low';
  const F = new Fig();
  const skinTint = toneRatio(look.skin, look.skinTemp);
  const skinLid = skinTint.clone().multiplyScalar(0.84).getHex();
  const eyeParts = npcEyeParts(low, hashStr(look.role + look.gender) % 3, true);
  let earTris = 0;
  const T = (hex: number): number => hex;
  const seg = (n: number): number => Math.max(low ? 3 : 4, Math.round(n * (low ? 0.34 : 0.52)));
  const bodySides = low ? 5 : 8; // round enough to read as a real torso, waist and hips, still cheap
  // Small rounded detail parts are kept lean (20-30 triangles) so the budget goes to the head and body silhouette.
  const sphG = (w = 8, h = 6): THREE.BufferGeometry => new THREE.SphereGeometry(1, Math.max(low ? 4 : 5, Math.round(w * (low ? 0.34 : 0.42))), Math.max(3, Math.round(h * (low ? 0.34 : 0.42))));
  const capG = (r: number, len: number, rad = 5): THREE.BufferGeometry => new THREE.CapsuleGeometry(r, len, 1, Math.max(4, Math.round(low ? rad * 0.55 : rad)));
  const cylG = (rt: number, rb: number, h: number, s = 12): THREE.BufferGeometry => new THREE.CylinderGeometry(rt, rb, h, Math.max(low ? 4 : 6, Math.round(s * (low ? 0.36 : 0.5))), 1);
  const torG = (r: number, tube: number, s = 12, ts = 4): THREE.BufferGeometry => new THREE.TorusGeometry(r, tube, Math.max(3, Math.min(low ? 3 : 4, Math.round(ts * (low ? 0.55 : 0.7)))), Math.max(low ? 4 : 5, Math.round(s * (low ? 0.32 : 0.44))));
  const coneG = (r: number, h: number, s = 10): THREE.BufferGeometry => new THREE.ConeGeometry(r, h, Math.max(low ? 4 : 5, Math.round(s * 0.45)), 1);
  const boxG = (w: number, h: number, d: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d);
  const loftG = (rings: number[][], s = 10): THREE.BufferGeometry => {
    const rows = rings.length, pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (let r = 0; r < rows; r++) {
      const y = rings[r][0], rx = rings[r][1], rz = rings[r][2], zo = rings[r][3] ?? 0;
      for (let i = 0; i <= s; i++) { const a = (i / s) * Math.PI * 2; pos.push(Math.sin(a) * rx, y, Math.cos(a) * rz + zo); uv.push(i / s, r / Math.max(1, rows - 1)); }
    }
    for (let r = 0; r < rows - 1; r++) for (let i = 0; i < s; i++) {
      const a = r * (s + 1) + i, b = a + 1, c = a + s + 1, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    return g;
  };

  const sw = L.sw, hipX = L.hipX, hipW = L.hipW, chestW = L.chestW, waistW = L.waistW;
  const armX = sw + 0.025;
  const armR = L.female ? 0.046 : 0.055;
  const foreR = L.female ? 0.04 : 0.047;
  const legR = L.female ? 0.079 : 0.084;
  const shinR = L.female ? 0.057 : 0.062;
  const boneSkin = (bin: 'cloth' | 'metal' | 'skin' | 'hair', geo: THREE.BufferGeometry, c: number, bone: string, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx, pre: THREE.Matrix4 | null = null): void =>
    F.add(bin, geo, c, bone, x, y, z, rx, ry, rz, sx, sy, sz, pre);
  const skinPart = (geo: THREE.BufferGeometry, bone: string, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): void =>
    F.add('skin', geo, skinTint.getHex(), bone, x, y, z, rx, ry, rz, sx, sy, sz);
  void boneSkin;

  // ============================================================ LEGS AND BOOTS
  // A long robe reaches the floor and a long coat reaches the knee: parts fully under that cloth are not built.
  const legsHidden = look.outfit === 'robe';
  const thighsHidden = legsHidden || look.outfit === 'coat';
  for (const sx of [-1, 1]) {
    const side = sx < 0 ? 'L' : 'R';
    if (!thighsHidden) {
      // thigh: fuller at the top, tapering to the knee
      F.add('cloth', capG(legR, 0.27, 8), look.pants, `thigh${side}`, sx * hipX, 0.72, 0.004, 0, 0, 0, 1, 1, 1.04);
    }
    if (!legsHidden) {
      // shin: calf shape tapering to the ankle
      F.add('cloth', capG(shinR, 0.25, 8), look.pants, `shin${side}`, sx * hipX, 0.3, 0.0, 0, 0, 0, 1, 1, 1.04);
      // boot: sole, upper, toe, cuff
      F.add('cloth', boxG(0.108, 0.03, 0.25), look.boot, `foot${side}`, sx * hipX, 0.015, 0.055);
      F.add('cloth', sphG(12, 8), look.boot, `foot${side}`, sx * hipX, 0.058, 0.055, 0, 0, 0, 0.058, 0.052, 0.115);
      F.add('cloth', sphG(10, 7), look.boot, `foot${side}`, sx * hipX, 0.05, 0.132, 0, 0, 0, 0.055, 0.046, 0.062);
      F.add('cloth', cylG(0.066, 0.07, 0.13, 12), look.boot, `shin${side}`, sx * hipX, 0.135, 0.0);
      // metal greaves for heavy armour roles
      if (look.outfit === 'plate' || look.outfit === 'gladiator') {
        F.add('metal', cylG(0.07, 0.062, 0.27, 12), look.metal, `shin${side}`, sx * hipX, 0.315, 0.008);
        F.add('metal', sphG(10, 6), look.trim, `shin${side}`, sx * hipX, 0.49, 0.045, 0, 0, 0, 0.052, 0.06, 0.04);
      }
    }
  }

  // ============================================================ PELVIS, BELT
  F.add('cloth', sphG(10, 7), look.pants, 'pelvis', 0, 0.965, 0, 0, 0, 0, hipW * 1.06, 0.13, 0.122);
  F.add('cloth', sphG(12, 8), look.pants, 'pelvis', 0, 0.9, 0.005, 0, 0, 0, hipW * 0.72, 0.09, 0.105);
  // Belt and buckle
  F.add('cloth', cylG(hipW * 1.03, hipW * 1.05, 0.06, 16), look.leather, 'pelvis', 0, 1.045, 0, 0, 0, 0, 1, 1, 0.74);
  F.add('metal', boxG(0.06, 0.07, 0.02), look.trim, 'pelvis', 0, 1.045, 0.135);

  // ============================================================ TORSO BASE
  const torsoRings: number[][] = L.female
    ? [[0.96, hipW * 1.02, 0.113, 0], [1.04, waistW * 0.92, 0.1, 0.002], [1.13, waistW * 0.9, 0.098, 0.004], [1.24, chestW * 1.0, 0.132, 0.006], [1.35, chestW * 1.0, 0.122, 0], [1.44, sw * 0.98, 0.1, -0.005], [1.5, 0.082, 0.072, -0.004]]
    : [[0.96, hipW * 1.1, 0.117, 0], [1.04, waistW * 1.03, 0.106, 0.002], [1.13, waistW * 0.98, 0.104, 0.004], [1.24, chestW * 0.99, 0.126, 0.006], [1.36, chestW * 1.04, 0.126, 0], [1.45, sw * 0.98, 0.102, -0.005], [1.51, 0.085, 0.072, -0.004]];
  if (look.outfit === 'gladiator') {
    F.add('skin', loftG(torsoRings, bodySides), skinTint.getHex(), 'chest', 0, 0, 0);
    // diagonal leather chest strap and bronze disk
    F.add('cloth', boxG(0.07, 0.62, 0.02), look.leather, 'chest', 0.0, 1.27, 0.128, 0, 0, 0.55);
    F.add('metal', cylG(0.055, 0.06, 0.025, 14), look.trim, 'chest', 0.0, 1.3, 0.138, Math.PI / 2, 0, 0);
  } else if (look.outfit !== 'plate' && look.outfit !== 'jerkin') {
    // Shirt under open outfits; the cuirass and the jerkin fully cover the base torso, so they skip it.
    F.add('cloth', loftG(torsoRings, bodySides), look.cloth, 'chest', 0, 0, 0);
  }
  // Collar of the shirt
  F.add('cloth', cylG(0.074, 0.086, 0.07, 12), look.outfit === 'gladiator' ? look.leather : look.cloth2, 'chest', 0, 1.5, -0.004);

  // ============================================================ ARMS AND HANDS
  for (const sx of [-1, 1]) {
    const side = sx < 0 ? 'L' : 'R';
    const sleeveSkin = look.outfit === 'gladiator' || look.outfit === 'apron';
    // shoulder ball + upper arm
    F.add(sleeveSkin ? 'skin' : 'cloth', capG(armR, 0.18, 8), sleeveSkin ? skinTint.getHex() : look.cloth, `upperArm${side}`, sx * armX, 1.245, 0.0);
    if (!sleeveSkin) F.add('cloth', sphG(10, 8), look.cloth, `upperArm${side}`, sx * (sw + 0.008), 1.41, 0, 0, 0, 0, 0.064, 0.062, 0.068);
    // forearm: sleeve, bare skin (rolled sleeves, gladiator) or glove leather
    let foreColor = look.cloth as number; let foreBin: 'cloth' | 'skin' = 'cloth';
    if (look.outfit === 'gladiator') { foreBin = 'skin'; foreColor = skinTint.getHex(); }
    if (look.outfit === 'apron') { foreBin = 'skin'; foreColor = skinTint.getHex(); }
    F.add(foreBin, capG(foreR, 0.17, 8), foreColor, `lowerArm${side}`, sx * armX, 0.96, 0.004);
    if (look.outfit === 'apron') { // leather gloves over the forearms
      F.add('cloth', capG(foreR + 0.004, 0.1, 6), look.leather, `lowerArm${side}`, sx * armX, 0.9, 0.004);
    }
    if (look.outfit === 'plate' || look.outfit === 'gladiator') {
      F.add('metal', cylG(0.054, 0.048, 0.15, 12), look.metal, `lowerArm${side}`, sx * armX, 0.93, 0.004);
      F.add('metal', torG(0.052, 0.008, 12, 5), look.trim, `lowerArm${side}`, sx * armX, 0.865, 0.004, Math.PI / 2, 0, 0);
    }
    if (look.outfit === 'robe' || look.outfit === 'coat') { // bell cuff
      F.add('cloth', cylG(0.07, 0.052, 0.1, 12), look.cloth2, `lowerArm${side}`, sx * armX, 0.86, 0.004);
      F.add('cloth', torG(0.068, 0.008, 12, 5), look.trim, `lowerArm${side}`, sx * armX, 0.815, 0.004, Math.PI / 2, 0, 0);
    }
    // Hand: gripping hand gets a closed fist, the free hand hangs relaxed with four fingers and a thumb.
    const gripping = (look.prop !== 'none' && look.prop !== 'ledger') ? side === 'R' : (look.prop === 'ledger' ? side === 'L' : false);
    const hx = sx * armX, hy = 0.825;
    const handCol = (look.outfit === 'apron') ? look.leather : skinTint.getHex();
    const handBin = (look.outfit === 'apron') ? 'cloth' : 'skin';
    // Palm: slightly wider across the knuckles and thinner front to back, with a soft heel pad.
    F.add(handBin, sphG(10, 8), handCol, `hand${side}`, hx, hy - 0.045, 0.012, 0, 0, 0, 0.039, 0.052, 0.023);
    if (gripping) {
      F.add(handBin, capG(0.017, 0.045, 4), handCol, `hand${side}`, hx, hy - 0.072, 0.036, 0, 0, Math.PI / 2);
      F.add(handBin, capG(0.011, 0.034, 4), handCol, `hand${side}`, hx - sx * 0.028, hy - 0.062, 0.032, 0.4, 0, 0.5);
    } else {
      for (let f = 0; f < 4; f++) {
        const fx = hx + (f - 1.5) * 0.017 * sx;
        F.add(handBin, capG(0.0085, 0.042, 4), handCol, `hand${side}`, fx, hy - 0.108, 0.016, -0.18, 0, 0);
      }
      F.add(handBin, capG(0.01, 0.03, 4), handCol, `hand${side}`, hx - sx * 0.036, hy - 0.07, 0.03, 0.25, 0, sx * 0.55);
    }
  }

  // ============================================================ ROLE OUTFIT LAYERS
  if (look.outfit === 'plate') {
    // Heavy cuirass, fauld, gorget and gold trim.
    F.add('metal', loftG([
      [1.06, waistW * 1.1, 0.132, 0.002], [1.16, waistW * 1.04, 0.128, 0.004], [1.27, chestW * 1.06, 0.15, 0.007],
      [1.38, chestW * 1.1, 0.148, 0.002], [1.46, sw * 0.98, 0.118, -0.004], [1.5, 0.095, 0.082, -0.004]
    ], bodySides), look.metal, 'chest', 0, 0, 0);
    F.add('metal', cylG(waistW * 1.14, waistW * 1.18, 0.07, 16), look.trim, 'chest', 0, 1.075, 0.002, 0, 0, 0, 1, 1, 0.82);
    F.add('metal', torG(0.078, 0.014, 14, 5), look.trim, 'chest', 0, 1.5, -0.004, Math.PI / 2, 0, 0);
    F.add('metal', sphG(10, 7), look.trim, 'chest', 0, 1.32, 0.152, 0, 0, 0, 0.04, 0.05, 0.018);
    F.add('cloth', sphG(10, 7), look.cloth2, 'chest', 0, 1.32, 0.165, 0, 0, 0, 0.022, 0.03, 0.012);
    // fauld skirt
    F.add('metal', loftG([[0.86, hipW * 1.2, 0.14, 0], [0.98, hipW * 1.08, 0.128, 0], [1.06, hipW * 1.02, 0.124, 0]], bodySides), look.metal, 'pelvis', 0, 0, 0);
    F.add('metal', cylG(hipW * 1.21, hipW * 1.24, 0.025, 16), look.trim, 'pelvis', 0, 0.862, 0, 0, 0, 0, 1, 1, 0.86);
    // tabard front
    F.add('cloth', loftG([[0.45, 0.085, 0.012, 0.15], [0.8, 0.095, 0.012, 0.155], [1.04, 0.09, 0.012, 0.142]], bodySides), look.cloth2, 'pelvis', 0, 0, 0);
    F.add('cloth', boxG(0.17, 0.02, 0.026), look.trim, 'pelvis', 0, 0.46, 0.152);
    // pauldrons on the upper arms
    for (const sx of [-1, 1]) {
      const side = sx < 0 ? 'L' : 'R';
      F.add('metal', sphG(12, 8), look.metal, `upperArm${side}`, sx * (sw + 0.02), 1.445, 0, 0, 0, 0, 0.1, 0.075, 0.11);
      F.add('metal', sphG(12, 8), look.metal, `upperArm${side}`, sx * (sw + 0.066), 1.37, 0, 0, 0, sx * 0.25, 0.072, 0.07, 0.092);
      F.add('metal', torG(0.07, 0.011, 14, 5), look.trim, `upperArm${side}`, sx * (sw + 0.03), 1.4, 0, 0, 0, Math.PI / 2 + sx * 0.35);
      F.add('metal', sphG(9, 6), look.trim, `upperArm${side}`, sx * (sw + 0.115), 1.43, 0, 0, 0, 0, 0.022, 0.022, 0.022);
    }
  } else if (look.outfit === 'robe') {
    // Long flared robe skirt from the waist to just above the floor, with a coloured hem band and a stole.
    const hemR = L.female ? 0.27 : 0.28;
    F.add('cloth', loftG([
      [0.0, hemR, hemR * 0.86, 0], [0.3, hemR * 0.88, hemR * 0.76, 0], [0.6, hemR * 0.74, 0.16, 0], [0.86, hipW * 1.16, 0.132, 0], [1.0, hipW * 1.02, 0.118, 0], [1.06, waistW * 1.04, 0.112, 0]
    ], bodySides), look.cloth, 'pelvis', 0, 0, 0);
    F.add('cloth', cylG(hemR * 1.01, hemR * 1.02, 0.075, 14), look.cloth2, 'pelvis', 0, 0.12, 0, 0, 0, 0, 1, 1, 0.86);
    F.add('cloth', cylG(hemR * 1.03, hemR * 1.03, 0.022, 14), look.trim, 'pelvis', 0, 0.085, 0, 0, 0, 0, 1, 1, 0.86);
    // front stole following the robe line
    F.add('cloth', loftG([[0.14, 0.07, 0.012, hemR * 0.78], [0.55, 0.062, 0.012, 0.17], [0.95, 0.055, 0.012, 0.128], [1.32, 0.05, 0.012, 0.124]], bodySides), look.cloth2, 'chest', 0, 0, 0);
    F.add('cloth', boxG(0.1, 0.02, 0.02), look.trim, 'pelvis', 0, 0.16, hemR * 0.78 + 0.005);
    // waist sash
    F.add('cloth', cylG(waistW * 1.1, waistW * 1.12, 0.075, 16), look.cloth2, 'pelvis', 0, 1.03, 0, 0, 0, 0, 1, 1, 0.8);
    F.add('cloth', torG(0.03, 0.012, 12, 5), look.trim, 'pelvis', 0.02, 1.02, 0.108, 0, 0, 0, 1.4, 1, 1);
    // shoulder mantle
    F.add('cloth', loftG([[1.24, chestW * 1.04, 0.15, 0.004], [1.36, sw * 1.16, 0.15, 0], [1.45, sw * 1.0, 0.115, -0.004], [1.5, 0.09, 0.078, -0.004]], bodySides), look.cloth2, 'chest', 0, 0, 0);
    F.add('cloth', cylG(sw * 1.02 + 0.006, sw * 1.04 + 0.006, 0.022, 16), look.trim, 'chest', 0, 1.44, 0, 0, 0, 0, 1, 1, 0.62);
  } else if (look.outfit === 'apron') {
    // Leather smith's apron over a soot shirt: bib, skirt, plus a skirt cloth below the belt.
    F.add('cloth', loftG([[0.5, 0.18, 0.12, 0], [0.8, 0.17, 0.128, 0], [1.0, hipW * 1.04, 0.12, 0], [1.06, waistW * 1.06, 0.114, 0]], bodySides), look.cloth2, 'pelvis', 0, 0, 0);
    // apron front: chest bib and long skirt slab
    F.add('cloth', loftG([[0.33, 0.19, 0.014, 0.152], [0.6, 0.175, 0.014, 0.15], [0.88, 0.16, 0.014, 0.138], [1.06, 0.15, 0.014, 0.126]], bodySides), look.leather, 'pelvis', 0, 0, 0);
    F.add('cloth', loftG([[1.06, 0.145, 0.014, 0.126], [1.22, 0.15, 0.016, 0.128], [1.36, 0.155, 0.018, 0.124]], bodySides), look.leather, 'chest', 0, 0, 0);
    F.add('cloth', boxG(0.18, 0.14, 0.022), look.leather, 'pelvis', 0, 0.72, 0.158);
    F.add('metal', sphG(8, 5), look.trim, 'chest', 0.0, 1.3, 0.145, 0, 0, 0, 0.02, 0.02, 0.012);
    // neck strap
    F.add('cloth', torG(0.075, 0.011, 14, 5), look.leather, 'chest', 0, 1.44, 0.0, Math.PI / 2 - 0.2, 0, 0, 1, 1.3, 1);
    // waist tie
    F.add('cloth', cylG(waistW * 1.12, waistW * 1.14, 0.045, 16), look.leather, 'chest', 0, 1.06, 0, 0, 0, 0, 1, 1, 0.84);
  } else if (look.outfit === 'coat') {
    // Fine long coat: skirt to the knee, lapels, shoulder capelet, buttons and trim lines.
    const hem = L.female ? 0.235 : 0.245;
    F.add('cloth', loftG([[0.28, hem, hem * 0.82, 0], [0.55, hem * 0.86, 0.16, 0], [0.84, hipW * 1.14, 0.132, 0], [1.0, hipW * 1.03, 0.118, 0], [1.07, waistW * 1.04, 0.112, 0]], bodySides), look.cloth, 'pelvis', 0, 0, 0);
    F.add('cloth', cylG(hem * 1.01, hem * 1.02, 0.05, 18), look.cloth2, 'pelvis', 0, 0.32, 0, 0, 0, 0, 1, 1, 0.82);
    F.add('cloth', cylG(hem * 1.03, hem * 1.03, 0.018, 18), look.trim, 'pelvis', 0, 0.295, 0, 0, 0, 0, 1, 1, 0.82);
    // coat front opening trim (two vertical strips)
    for (const sx of [-1, 1]) F.add('cloth', loftG([[0.31, 0.016, 0.012, hem * 0.78 + 0.005], [0.7, 0.016, 0.012, 0.16], [1.08, 0.016, 0.012, 0.118]], 8), look.trim, 'pelvis', sx * 0.062, 0, 0);
    // lpanel strips on the chest
    for (const sx of [-1, 1]) F.add('cloth', boxG(0.05, 0.36, 0.02), look.cloth2, 'chest', sx * 0.07, 1.31, 0.132, -0.12, 0, sx * 0.28);
    // shoulder capelet
    F.add('cloth', loftG([[1.27, chestW * 1.04, 0.148, 0.004], [1.37, sw * 1.13, 0.145, 0], [1.45, sw * 1.0, 0.112, -0.004], [1.5, 0.088, 0.076, -0.004]], bodySides), look.cloth2, 'chest', 0, 0, 0);
    F.add('cloth', cylG(sw * 1.03 + 0.004, sw * 1.05 + 0.004, 0.02, 16), look.trim, 'chest', 0, 1.445, 0, 0, 0, 0, 1, 1, 0.62);
    // buttons
    for (let i = 0; i < 4; i++) F.add('metal', sphG(7, 5), look.trim, 'chest', 0, 1.42 - i * 0.1, 0.142, 0, 0, 0, 0.014, 0.014, 0.01);
    F.add('cloth', cylG(waistW * 1.12, waistW * 1.14, 0.05, 16), look.leather, 'pelvis', 0, 1.045, 0, 0, 0, 0, 1, 1, 0.8);
    F.add('metal', boxG(0.055, 0.06, 0.018), look.trim, 'pelvis', 0, 1.045, 0.118);
  } else if (look.outfit === 'jerkin') {
    // Leather jerkin over a cloth shirt, shoulder yoke, belt and pouch.
    F.add('cloth', loftG([
      [1.0, waistW * 1.08, 0.118, 0.002], [1.1, waistW * 1.04, 0.116, 0.004], [1.24, chestW * 1.02, 0.138, 0.007], [1.36, chestW * 1.05, 0.134, 0.002], [1.45, sw * 0.98, 0.108, -0.004], [1.5, 0.086, 0.076, -0.004]
    ], bodySides), look.leather, 'chest', 0, 0, 0);
    F.add('cloth', loftG([[0.78, hipW * 1.06, 0.128, 0], [0.96, hipW * 1.08, 0.126, 0], [1.04, waistW * 1.06, 0.12, 0]], bodySides), look.leather, 'pelvis', 0, 0, 0);
    F.add('cloth', boxG(0.02, 0.4, 0.02), look.cloth2, 'chest', 0, 1.27, 0.142, -0.06, 0, 0);
    for (let i = 0; i < 3; i++) F.add('metal', sphG(7, 5), look.trim, 'chest', 0.04, 1.38 - i * 0.11, 0.143, 0, 0, 0, 0.013, 0.013, 0.01);
    for (const sx of [-1, 1]) F.add('cloth', sphG(10, 7), look.leather, 'upperArm', sx * (sw + 0.015), 1.42, 0, 0, 0, 0, 0.075, 0.06, 0.08);
    F.add('cloth', cylG(waistW * 1.11, waistW * 1.13, 0.055, 16), look.leather, 'pelvis', 0, 1.04, 0, 0, 0, 0, 1, 1, 0.82);
    F.add('metal', boxG(0.055, 0.06, 0.018), look.trim, 'pelvis', 0, 1.04, 0.122);
    // belt pouch
    F.add('cloth', boxG(0.1, 0.11, 0.06), look.leather, 'pelvis', 0.13, 0.94, 0.07, 0, 0.3, 0);
    F.add('cloth', boxG(0.1, 0.03, 0.065), look.cloth2, 'pelvis', 0.13, 0.995, 0.072, 0, 0.3, 0);
    // arm bracers for the armorer
    if (look.role === 'equipment') for (const sx of [-1, 1]) F.add('metal', cylG(0.052, 0.05, 0.12, 12), look.metal, `lowerArm${sx < 0 ? 'L' : 'R'}`, sx * armX, 0.92, 0.004);
  } else if (look.outfit === 'tunic') {
    // Bright tunic with a tabard front and back, short sleeves and a sash.
    F.add('cloth', loftG([[0.84, hipW * 1.1, 0.13, 0], [0.98, hipW * 1.05, 0.124, 0], [1.06, waistW * 1.06, 0.118, 0]], bodySides), look.cloth, 'pelvis', 0, 0, 0);
    F.add('cloth', loftG([[0.4, 0.105, 0.014, 0.155], [0.75, 0.1, 0.014, 0.15], [1.05, 0.095, 0.014, 0.13]], bodySides), look.cloth2, 'pelvis', 0, 0, 0);
    F.add('cloth', boxG(0.19, 0.022, 0.026), look.trim, 'pelvis', 0, 0.42, 0.154);
    F.add('cloth', boxG(0.24, 0.3, 0.016), look.cloth2, 'chest', 0, 1.3, -0.132);
    F.add('cloth', cylG(waistW * 1.11, waistW * 1.13, 0.065, 16), look.cloth2, 'pelvis', 0, 1.04, 0, 0, 0, 0, 1, 1, 0.82);
    F.add('metal', sphG(8, 6), look.trim, 'pelvis', 0, 1.04, 0.12, 0, 0, 0, 0.035, 0.04, 0.018);
    for (const sx of [-1, 1]) F.add('cloth', cylG(armR + 0.012, armR + 0.004, 0.14, 12), look.cloth2, `upperArm${sx < 0 ? 'L' : 'R'}`, sx * armX, 1.28, 0);
  } else if (look.outfit === 'gladiator') {
    // Red leather kilt with bronze studs, short red cape and a belt disk.
    F.add('cloth', loftG([[0.55, 0.21, 0.15, 0], [0.72, 0.19, 0.14, 0], [0.86, hipW * 1.16, 0.132, 0], [0.98, hipW * 1.04, 0.122, 0]], bodySides), look.cloth, 'pelvis', 0, 0, 0);
    F.add('cloth', cylG(0.215, 0.22, 0.03, 12), look.trim, 'pelvis', 0, 0.56, 0, 0, 0, 0, 1, 1, 0.7);
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; F.add('cloth', boxG(0.07, 0.26, 0.025), look.leather, 'pelvis', Math.sin(a) * 0.195, 0.68, Math.cos(a) * 0.135, 0, a, 0); }
    F.add('cloth', cylG(hipW * 1.14, hipW * 1.16, 0.085, 16), look.leather, 'pelvis', 0, 1.0, 0, 0, 0, 0, 1, 1, 0.8);
    F.add('metal', cylG(0.062, 0.066, 0.03, 14), look.trim, 'pelvis', 0, 1.0, 0.122, Math.PI / 2, 0, 0);
    // short back cape
    F.add('cloth', loftG([[0.72, 0.24, 0.022, -0.155], [1.05, 0.23, 0.022, -0.16], [1.38, sw * 1.12, 0.022, -0.12], [1.46, sw * 0.9, 0.02, -0.095]], bodySides), look.cloth2, 'chest', 0, 0, 0);
    F.add('cloth', boxG(0.11, 0.68, 0.02), look.cloth, 'pelvis', 0, 1.02, 0.126);
    // one bronze pauldron (left shoulder)
    F.add('metal', sphG(12, 8), look.metal, 'upperArmL', -(sw + 0.03), 1.45, 0, 0, 0, 0, 0.11, 0.08, 0.115);
    F.add('metal', sphG(10, 7), look.metal, 'upperArmL', -(sw + 0.08), 1.365, 0, 0, 0, -0.3, 0.075, 0.07, 0.095);
    F.add('metal', torG(0.075, 0.012, 14, 5), look.trim, 'upperArmL', -(sw + 0.04), 1.4, 0, 0, 0, Math.PI / 2 - 0.35);
  }

  // ============================================================ NECK
  F.add('skin', cylG(0.05, 0.058, 0.13, 12), skinTint.getHex(), 'neck', 0, 1.525, -0.004);

  // ============================================================ HEAD (high resolution sculpt with real eyes, lids and ears)
  const C = { x: HC.x, y: HC.y, z: HC.z }; const K = HC.k;
  const headGeo = npcHeadGeo(low).clone();
  // Eyes (sclera, iris, pupil, catchlight) share the face mesh and atlas material; lids and ears are skin.
  const merged = mergeGeometries([headGeo, ...eyeParts.face], false);
  headGeo.dispose();
  // Record real geometry landmarks for the tests: nose tip protrudes past the cheeks.
  let noseTipZ = -1e9, cheekZ = -1e9;
  {
    const pa = npcHeadGeo(low).attributes.position;
    for (let i = 0; i < pa.count; i++) {
      const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
      if (Math.abs(x - C.x) < 0.012 && Math.abs(y - (C.y - 0.040 * K)) < 0.012) noseTipZ = Math.max(noseTipZ, z);
      if (Math.abs(Math.abs(x - C.x) - 0.088 * K) < 0.014 && Math.abs(y - (C.y - 0.020 * K)) < 0.014) cheekZ = Math.max(cheekZ, z);
    }
  }
  F.face = merged;
  for (const sx of [-1, 1]) {
    for (const e of npcEarParts(low, sx)) {
      F.add('skin', e.geo, e.dark ? 0x6a4434 : skinTint.getHex(), 'head', 0, 0, 0);
      earTris += (e.geo.index ? e.geo.index.count : e.geo.attributes.position.count) / 3;
    }
  }
  for (const lid of eyeParts.lids) {
    F.add('skin', lid.geo, lid.upper ? 0x3a241c : skinLid, 'head', 0, 0, 0);
  }

  // ============================================================ HAIR, BROWS, BEARD
  const hair = look.hair;
  const browCol = new THREE.Color(hair).multiplyScalar(0.82).getHex();
  for (const bg of npcBrowParts(low)) F.add('hair', bg, browCol, 'head', 0, 0, 0);
  if (look.hairStyle !== 'bald') {
    // Scalp dome tilted back so the hairline sits above the brows and reaches the nape.
    F.add('hair', new THREE.SphereGeometry(1, low ? 8 : 12, low ? 4 : 6, 0, Math.PI * 2, 0, 1.46), hair, 'head', C.x, C.y + 0.032, C.z - 0.012, -0.56, 0, 0, 0.112, 0.152, 0.146);
    // sideburns in front of the ears
    for (const sx of [-1, 1]) F.add('hair', capG(0.014, 0.04, 4), hair, 'head', C.x + sx * 0.099, C.y + 0.045, C.z - 0.012, 0, 0, sx * 0.08);
    if (look.hairStyle === 'long') {
      F.add('hair', sphG(10, 7), hair, 'head', C.x, C.y - 0.11, C.z - 0.085, 0.12, 0, 0, 0.115, 0.215, 0.072);
      for (const sx of [-1, 1]) F.add('hair', capG(0.024, 0.16, 5), hair, 'head', C.x + sx * 0.1, C.y - 0.145, C.z + 0.02, 0.1, 0, sx * 0.06, 1, 1, 0.7);
    } else if (look.hairStyle === 'bun') {
      F.add('hair', sphG(10, 7), hair, 'head', C.x, C.y + 0.06, C.z - 0.105, 0, 0, 0, 0.058, 0.058, 0.058);
      F.add('metal', torG(0.045, 0.008, 12, 5), look.trim, 'head', C.x, C.y + 0.06, C.z - 0.075, 0, 0, 0);
      F.add('hair', sphG(10, 7), hair, 'head', C.x, C.y - 0.06, C.z - 0.085, 0.1, 0, 0, 0.1, 0.12, 0.05);
    } else if (look.hairStyle === 'braid') {
      F.add('hair', capG(0.026, 0.2, 5), hair, 'head', C.x + 0.1, C.y - 0.15, C.z + 0.045, 0.25, 0, 0.1);
      F.add('hair', sphG(10, 7), hair, 'head', C.x, C.y - 0.06, C.z - 0.08, 0.1, 0, 0, 0.1, 0.12, 0.05);
      F.add('metal', torG(0.022, 0.007, 10, 4), look.trim, 'head', C.x + 0.1, C.y - 0.25, C.z + 0.09, 0, 0, 0.1);
    }
  }
  if (look.beard) {
    for (const bg of npcBeardParts(low)) F.add('hair', bg, hair, 'head', 0, 0, 0);
  }

  // ============================================================ HATS
  if (look.hat !== 'none') {
    switch (look.hat) {
      case 'helm': {
        // Open-face plate helm for the guard: skull cap, gold brow band, nasal bar, cheek guards and a low crest ridge.
        F.add('metal', sphG(12, 8), look.metal, 'head', C.x, C.y + 0.102, C.z - 0.016, 0, 0, 0, 0.119, 0.086, 0.127);
        F.add('metal', torG(0.106, 0.014, 18, 5), look.trim, 'head', C.x, C.y + 0.088, C.z + 0.004, Math.PI / 2 - 0.14, 0, 0, 1, 1, 0.94);
        // nasal bar from the brow down the bridge of the nose
        F.add('metal', boxG(0.022, 0.082, 0.022), look.metal, 'head', C.x, C.y + 0.050, C.z + 0.136, 0.10, 0, 0);
        // cheek guards framing the face, open at the mouth and eyes
        for (const sx of [-1, 1]) F.add('metal', sphG(10, 7), look.metal, 'head', C.x + sx * 0.108, C.y - 0.036, C.z + 0.012, 0, 0, sx * 0.1, 0.020, 0.072, 0.050);
        // low steel crest along the top
        F.add('metal', sphG(12, 6), look.metal, 'head', C.x, C.y + 0.196, C.z - 0.012, 0, 0, 0, 0.020, 0.034, 0.105);
        F.add('metal', sphG(9, 6), look.cloth, 'head', C.x, C.y + 0.205, C.z - 0.014, 0, 0, 0, 0.026, 0.030, 0.088);
        break;
      }
      case 'circlet': {
        F.add('metal', torG(0.09, 0.01, 18, 6), look.trim, 'head', C.x, C.y + 0.098, C.z + 0.0, Math.PI / 2 - 0.12, 0, 0, 1, 1, 0.98);
        F.add('metal', sphG(9, 7), look.metal, 'head', C.x, C.y + 0.108, C.z + 0.088, 0, 0, Math.PI / 4, 0.019, 0.024, 0.012);
        F.add('metal', sphG(8, 6), 0x7ad8ff, 'head', C.x, C.y + 0.108, C.z + 0.096, 0, 0, Math.PI / 4, 0.011, 0.014, 0.008);
        break;
      }
      case 'hood': {
        // Raised hood: a front-open shell wrapping the crown, back and sides, with a soft rolled rim around the face.
        const shell = new THREE.SphereGeometry(1, low ? 8 : 14, low ? 6 : 9, Math.PI / 2 + 1.14, Math.PI * 2 - 2.28, 0, Math.PI * 0.94);
        F.add('cloth', shell, look.cloth, 'head', C.x, C.y + 0.018, C.z - 0.020, 0.04, 0, 0, 0.127, 0.157, 0.143);
        F.add('cloth', torG(0.102, 0.0085, 20, 4), look.cloth2, 'head', C.x, C.y + 0.006, C.z + 0.046, 0.08, 0, 0, 1.00, 1.10, 1);
        F.add('cloth', loftG([[1.4, 0.12, 0.1, -0.03], [1.47, 0.14, 0.11, -0.035]], bodySides), look.cloth, 'chest', 0, 0, 0);
        break;
      }
      case 'cowl': {
        // Hood lowered into a thick scholar cowl around the shoulders.
        F.add('cloth', torG(0.11, 0.04, 18, 7), look.cloth2, 'chest', 0, 1.47, -0.03, Math.PI / 2 - 0.25, 0, 0, 1.25, 1.0, 0.9);
        F.add('cloth', sphG(12, 8), look.cloth2, 'chest', 0, 1.42, -0.11, 0.2, 0, 0, 0.15, 0.09, 0.075);
        break;
      }
      case 'wizard': {
        // Wide brim and a tall cone, bent tip, purple cloth with a silver band and a small rune gem.
        F.add('cloth', cylG(0.215, 0.225, 0.022, 14), look.cloth, 'head', C.x, C.y + 0.135, C.z - 0.01);
        F.add('cloth', cylG(0.1, 0.135, 0.075, 16), look.cloth, 'head', C.x, C.y + 0.18, C.z - 0.01);
        F.add('cloth', torG(0.104, 0.014, 16, 5), look.trim, 'head', C.x, C.y + 0.165, C.z - 0.01, Math.PI / 2, 0, 0);
        F.add('cloth', coneG(0.12, 0.34, 14), look.cloth, 'head', C.x + 0.02, C.y + 0.36, C.z - 0.04, -0.18, 0, 0.12);
        F.add('cloth', sphG(9, 6), look.cloth2, 'head', C.x + 0.055, C.y + 0.525, C.z - 0.08, 0, 0, 0, 0.035, 0.035, 0.035);
        F.add('metal', sphG(9, 6), 0xd8b8ff, 'head', C.x, C.y + 0.155, C.z + 0.1, 0, 0, Math.PI / 4, 0.02, 0.026, 0.012);
        break;
      }
      case 'courier': {
        // Courier cap: drum crown, peaked brim and a brass badge.
        F.add('cloth', cylG(0.108, 0.102, 0.075, 12), look.cloth, 'head', C.x, C.y + 0.15, C.z - 0.005);
        F.add('cloth', cylG(0.112, 0.108, 0.022, 12), look.cloth2, 'head', C.x, C.y + 0.19, C.z - 0.005);
        F.add('cloth', cylG(0.1, 0.11, 0.016, 12), look.leather, 'head', C.x, C.y + 0.112, C.z + 0.072, 0.18, 0, 0, 0.9, 1, 0.72);
        F.add('metal', sphG(9, 6), look.trim, 'head', C.x, C.y + 0.15, C.z + 0.102, 0, 0, 0, 0.024, 0.024, 0.012);
        F.add('cloth', torG(0.105, 0.013, 16, 5), look.cloth2, 'head', C.x, C.y + 0.125, C.z - 0.005, Math.PI / 2, 0, 0);
        break;
      }
      case 'crest': {
        // Bronze gladiator helm: skull cap, brow band, cheek guards and a red horsehair crest.
        F.add('metal', sphG(10, 7), look.metal, 'head', C.x, C.y + 0.088, C.z - 0.012, 0, 0, 0, 0.118, 0.088, 0.126);
        F.add('metal', torG(0.104, 0.015, 18, 6), look.trim, 'head', C.x, C.y + 0.088, C.z + 0.008, Math.PI / 2 - 0.16, 0, 0, 1, 1, 0.94);
        for (const sx of [-1, 1]) F.add('metal', sphG(10, 7), look.metal, 'head', C.x + sx * 0.108, C.y - 0.045, C.z + 0.01, 0, 0, sx * 0.1, 0.022, 0.075, 0.055);
        // crest: three red segments arcing front to back
        F.add('cloth', sphG(14, 7), look.cloth, 'head', C.x, C.y + 0.19, C.z + 0.025, -0.3, 0, 0, 0.026, 0.08, 0.075);
        F.add('cloth', sphG(14, 7), look.cloth, 'head', C.x, C.y + 0.215, C.z - 0.035, 0.0, 0, 0, 0.028, 0.1, 0.085);
        F.add('cloth', sphG(12, 7), look.cloth, 'head', C.x, C.y + 0.16, C.z - 0.105, 0.5, 0, 0, 0.026, 0.095, 0.07);
        F.add('metal', sphG(8, 6), look.trim, 'head', C.x, C.y + 0.096, C.z + 0.088, 0, 0, 0, 0.02, 0.02, 0.012);
        break;
      }
      case 'festive': {
        // Festive hat: white fur brim, rose crown, gold band, tilted top and a gold pom-pom.
        F.add('cloth', torG(0.108, 0.036, 18, 8), look.cloth2, 'head', C.x, C.y + 0.132, C.z - 0.006, Math.PI / 2, 0, 0, 1.06, 1, 0.95);
        F.add('cloth', cylG(0.102, 0.112, 0.115, 18), look.cloth, 'head', C.x, C.y + 0.192, C.z - 0.006);
        F.add('cloth', torG(0.106, 0.016, 18, 5), look.trim, 'head', C.x, C.y + 0.152, C.z - 0.006, Math.PI / 2, 0, 0);
        F.add('cloth', cylG(0.045, 0.104, 0.13, 16), look.cloth, 'head', C.x + 0.035, C.y + 0.305, C.z - 0.03, -0.2, 0, 0.18);
        F.add('cloth', sphG(10, 8), look.trim, 'head', C.x + 0.075, C.y + 0.36, C.z - 0.045, 0, 0, 0, 0.036, 0.036, 0.036);
        F.add('metal', sphG(8, 6), look.trim, 'head', C.x, C.y + 0.152, C.z + 0.108, 0, 0, 0, 0.022, 0.022, 0.012);
        break;
      }
      default: break;
    }
  }
  if (look.role === 'holiday' && look.hat === 'none') {
    // no-op: festive hat is the role hat
  }

  // ============================================================ HAND PROPS (authored upright in the posed hand)
  if (look.prop !== 'none') {
    const propBone: BoneName = look.prop === 'ledger' ? 'handL' : 'handR';
    const restM = new THREE.Matrix4().makeTranslation(restWorldPos(propBone, defs).x, restWorldPos(propBone, defs).y, restWorldPos(propBone, defs).z);
    const posedM = poseWorldMatrix(propBone, P, defs);
    const propM = restM.multiply(posedM.clone().invert());
    const grip = new THREE.Vector3(0, -0.065, 0.035).applyMatrix4(posedM);
    const gx = grip.x, gy = grip.y, gz = grip.z;
    const addProp = (bin: 'cloth' | 'metal' | 'skin' | 'hair', geo: THREE.BufferGeometry, color: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): void =>
      F.add(bin, geo, color, propBone, x, y, z, rx, ry, rz, sx, sy, sz, propM);
    switch (look.prop) {
      case 'staff': {
        const wood = 0xa88a5a;
        addProp('cloth', cylG(0.024, 0.03, 1.78, 10), wood, gx + 0.02, 0.9, gz + 0.01);
        addProp('metal', torG(0.036, 0.012, 12, 5), look.trim, gx + 0.02, 1.62, gz + 0.01, Math.PI / 2, 0, 0);
        addProp('metal', cylG(0.03, 0.036, 0.07, bodySides), look.trim, gx + 0.02, 0.06, gz + 0.01);
        addProp('metal', torG(0.07, 0.014, 16, 6), look.trim, gx + 0.02, 1.79, gz + 0.01);
        addProp('cloth', sphG(10, 7), 0x7dffb0, gx + 0.02, 1.79, gz + 0.01, 0, 0, 0, 0.055, 0.065, 0.055);
        break;
      }
      case 'arcanestaff': {
        addProp('cloth', cylG(0.024, 0.032, 1.86, 10), 0x4a3a5a, gx + 0.02, 0.94, gz + 0.01);
        addProp('metal', torG(0.034, 0.014, 12, 5), look.trim, gx + 0.02, 1.15, gz + 0.01, Math.PI / 2, 0, 0);
        addProp('metal', torG(0.034, 0.014, 12, 5), look.trim, gx + 0.02, 1.62, gz + 0.01, Math.PI / 2, 0, 0);
        addProp('metal', torG(0.085, 0.016, 18, 6), look.trim, gx + 0.02, 1.9, gz + 0.01, Math.PI / 2, 0, 0);
        addProp('cloth', new THREE.OctahedronGeometry(1, 0), 0xd8b8ff, gx + 0.02, 1.9, gz + 0.01, 0, 0, 0, 0.06, 0.085, 0.06);
        addProp('metal', cylG(0.03, 0.04, 0.08, bodySides), look.trim, gx + 0.02, 0.06, gz + 0.01);
        break;
      }
      case 'hammer': {
        addProp('cloth', cylG(0.024, 0.026, 0.62, 10), 0x6a4a2a, gx, gy + 0.02, gz);
        addProp('metal', boxG(0.24, 0.095, 0.1), look.metal, gx, gy + 0.31, gz);
        addProp('metal', boxG(0.06, 0.075, 0.105), look.trim, gx, gy + 0.31, gz);
        break;
      }
      case 'ledger': {
        // Ledger held open in the left hand, angled toward the reader.
        addProp('cloth', boxG(0.24, 0.035, 0.3), look.leather, gx, gy + 0.06, gz + 0.05, -0.42, 0.15, 0.06);
        addProp('cloth', boxG(0.22, 0.022, 0.275), 0xf2ead6, gx, gy + 0.075, gz + 0.055, -0.42, 0.15, 0.06);
        addProp('metal', sphG(8, 5), look.trim, gx - 0.1, gy + 0.045, gz + 0.13, -0.42, 0.15, 0.06, 0.022, 0.02, 0.022);
        addProp('metal', sphG(8, 5), look.trim, gx + 0.1, gy + 0.045, gz + 0.09, -0.42, 0.15, 0.06, 0.022, 0.02, 0.022);
        break;
      }
      case 'scroll': {
        addProp('cloth', cylG(0.034, 0.034, 0.34, 12), 0xf0e2c0, gx, gy + 0.13, gz + 0.01, 0, 0, 0.08);
        addProp('cloth', cylG(0.04, 0.04, 0.025, 12), look.trim, gx + 0.014, gy + 0.3, gz + 0.01, 0, 0, 0.08);
        addProp('cloth', cylG(0.04, 0.04, 0.025, 12), look.trim, gx - 0.014, gy - 0.04, gz + 0.01, 0, 0, 0.08);
        addProp('cloth', torG(0.036, 0.008, 12, 5), 0xa83232, gx, gy + 0.13, gz + 0.01, Math.PI / 2, 0, 0.08);
        break;
      }
      case 'letter': {
        addProp('cloth', boxG(0.022, 0.16, 0.12), 0xf2ead6, gx, gy + 0.12, gz + 0.02, 0, 0, 0.1);
        addProp('cloth', boxG(0.026, 0.05, 0.122), look.cloth2, gx + 0.002, gy + 0.12, gz + 0.02, 0, 0, 0.1);
        addProp('metal', sphG(8, 5), look.trim, gx + 0.008, gy + 0.12, gz + 0.02, 0, 0, 0.1, 0.022, 0.022, 0.022);
        break;
      }
      case 'gift': {
        addProp('cloth', boxG(0.17, 0.15, 0.17), look.cloth, gx, gy + 0.04, gz + 0.02, 0, 0.4, 0);
        addProp('cloth', boxG(0.036, 0.155, 0.176), look.trim, gx, gy + 0.04, gz + 0.02, 0, 0.4, 0);
        addProp('cloth', boxG(0.176, 0.155, 0.036), look.trim, gx, gy + 0.04, gz + 0.02, 0, 0.4, 0);
        addProp('cloth', torG(0.032, 0.012, 10, 5), look.trim, gx + 0.01, gy + 0.13, gz + 0.02, 0.6, 0.4, 0.5);
        addProp('cloth', torG(0.032, 0.012, 10, 5), look.trim, gx - 0.01, gy + 0.13, gz + 0.02, 0.6, 0.4, -0.5);
        break;
      }
      default: break;
    }
  }
  if (look.role === 'shop') {
    // coin pouch hanging at the belt
    F.add('cloth', sphG(10, 7), look.cloth2, 'pelvis', -0.14, 0.95, 0.085, 0, 0, 0, 0.06, 0.075, 0.05);
    F.add('cloth', torG(0.036, 0.01, 10, 4), look.trim, 'pelvis', -0.14, 1.0, 0.085, Math.PI / 2, 0, 0);
  }

  // ============================================================ MERGE PER MATERIAL
  const out: FigGeos = { tris: 0, headTop: 0, headParts: { total: 0, face: 0, sclera: 0, iris: 0, pupil: 0, highlight: 0, lids: 0, ears: 0, eyes: 2, pupils: 2, earCount: 2, nose: true, noseTipZ, cheekZ } };
  const mats = getNpcMats();
  void mats;
  for (const bin of ['cloth', 'metal', 'skin', 'hair'] as const) {
    const list = F.bins[bin];
    if (!list.length) continue;
    const prepped = list.map((p) => prepPart(p.g, p.bone, p.color));
    const merged = mergeGeometries(prepped, false);
    for (const g of prepped) g.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    out[bin] = merged;
    out.tris += (merged.attributes.position.count / 3) | 0;
  }
  if (F.face) {
    const fg = prepPart(F.face, BONE_IDX.head, null);
    fg.computeBoundingSphere();
    fg.computeBoundingBox();
    // Feet-to-top-of-head height of this figure in model space (soles at y = 0).
    out.headTop = fg.boundingBox ? fg.boundingBox.max.y : 0;
    out.face = fg;
    const fgTris = (fg.attributes.position.count / 3) | 0;
    out.tris += fgTris;
    out.headParts.face = fgTris;
    out.headParts.sclera = eyeParts.tris.sclera; out.headParts.iris = eyeParts.tris.iris; out.headParts.pupil = eyeParts.tris.pupil;
    out.headParts.highlight = eyeParts.tris.highlight; out.headParts.lids = eyeParts.tris.lids; out.headParts.ears = earTris;
    out.headParts.total = fgTris + earTris + eyeParts.tris.lids;
  }
  geoCache.set(key, out);
  return out;
}

// ---------------------------------------------------------------- the rig
export interface NpcRigStats { draws: number; triangles: number; materials: number; bones: number; }

export class NpcRig {
  group = new THREE.Group();
  skeleton: THREE.Skeleton;
  bones: Record<BoneName, THREE.Bone>;
  meshes: THREE.SkinnedMesh[] = [];
  look: NpcLook;
  detail: NpcDetail;
  /** Current relative turn toward the player (radians). */
  turn = 0;
  /** Uniform figure scale: makes this role's feet-to-top-of-head height match the built hero rig. */
  readonly scale: number;
  /** Feet-to-top-of-head height of this figure in metres (scale applied, before the group seating offset). */
  readonly headHeight: number;
  /** Measured head geometry counts (skull, eyes, pupils, lids, ears) and nose/cheek depths for the tests. */
  headParts: NpcHeadParts;
  private baseRot: Record<string, [number, number, number]> = {};
  private basePos: Record<string, [number, number, number]> = {};
  private phase: number;
  private stats: NpcRigStats;

  constructor(type: string, name: string, detail: NpcDetail = 'high') {
    this.look = npcLookFor(type, name);
    this.detail = detail;
    const L = layoutFor(this.look);
    const defs = boneDefs(L);
    const pose = poseFor(this.look);
    const mats = getNpcMats();
    // Bones in rest pose, parented for real joint chains.
    const bones = {} as Record<BoneName, THREE.Bone>;
    for (const n of BONE_NAMES) {
      const b = new THREE.Bone(); b.name = n;
      bones[n] = b;
      const d = defs[n];
      b.position.set(d.pos[0], d.pos[1], d.pos[2]);
      this.basePos[n] = [d.pos[0], d.pos[1], d.pos[2]];
      const r = pose[n] ?? [0, 0, 0];
      this.baseRot[n] = [r[0], r[1], r[2]];
    }
    for (const n of BONE_NAMES) { const p = defs[n].parent; if (p) bones[p].add(bones[n]); }
    this.bones = bones;
    const skeletonRoot = new THREE.Group();
    skeletonRoot.name = 'npc_figure';
    skeletonRoot.add(bones.pelvis);
    this.group.add(skeletonRoot);

    // Bind in the rest pose: geometry is authored in model space (feet at y = 0).
    skeletonRoot.updateMatrixWorld(true);
    this.skeleton = new THREE.Skeleton(BONE_NAMES.map((n) => bones[n]));
    const geos = buildGeos(this.look, detail);
    const bind = new THREE.Matrix4();
    const mk = (geo: THREE.BufferGeometry | undefined, mat: THREE.Material, name: string): void => {
      if (!geo) return;
      const m = new THREE.SkinnedMesh(geo, mat);
      m.name = name;
      m.castShadow = false; m.receiveShadow = true;
      m.frustumCulled = true;
      m.userData.npcFigure = true;
      skeletonRoot.add(m);
      m.bind(this.skeleton, bind);
      this.meshes.push(m);
    };
    mk(geos.cloth, mats.cloth, 'npc_cloth');
    mk(geos.metal, mats.metal, 'npc_metal');
    mk(geos.skin, mats.skin, 'npc_skin');
    mk(geos.hair, mats.hair, 'npc_hair');
    mk(geos.face, faceMatFor(this.look), 'npc_face');

    // Apply the role's base pose (arms holding props, relaxed hang).
    for (const n of BONE_NAMES) { const r = this.baseRot[n]; bones[n].rotation.set(r[0], r[1], r[2]); }
    this.phase = (hashStr(name) % 1000) / 1000 * Math.PI * 2;
    // Figure scale: one uniform scale so the top of the head sits at the hero's head height. Body build,
    // proportions, outfit, face, hair and props come from the look and are not changed.
    this.headParts = geos.headParts;
    const ownHeadTop = geos.headTop > 0.5 ? geos.headTop : 1.8;
    this.scale = heroFeetToHeadHeight() / ownHeadTop;
    this.headHeight = ownHeadTop * this.scale;
    this.group.scale.setScalar(this.scale);
    this.group.position.y = -NPC_FEET_OFFSET;
    this.stats = { draws: this.meshes.length, triangles: geos.tris, materials: new Set(this.meshes.map((m) => (m.material as THREE.Material).uuid)).size + 1, bones: BONE_NAMES.length };
    skeletonRoot.updateMatrixWorld(true);
  }

  statsOf(): NpcRigStats { return this.stats; }

  /** Per-frame idle and turn-to-player. dx, dz: vector from the NPC to the player; baseYaw: the group's rest facing. */
  update(dt: number, time: number, dx: number, dz: number, baseYaw: number): void {
    const d2 = dx * dx + dz * dz;
    if (d2 > 42 * 42) return;
    const B = this.bones;
    const near = d2 < 5.2 * 5.2;
    // Turn the whole figure toward the player when close, settle back when the player leaves.
    let target = 0; let attention = 0;
    if (near) {
      const want = Math.atan2(dx, dz) - baseYaw;
      let a = Math.atan2(Math.sin(want), Math.cos(want));
      a = Math.max(-1.7, Math.min(1.7, a));
      target = a; attention = 1;
    }
    const k = Math.min(1, dt * (near ? 5.5 : 3.2));
    this.turn += (target - this.turn) * k;
    this.group.rotation.y = this.turn;
    const rot = this.group.rotation.y;
    const t = time * 1.45 + this.phase;
    const ws = Math.sin(time * 0.42 + this.phase * 2.1);
    const br = Math.sin(t);
    const r = this.baseRot, p = this.basePos;
    // Breathing and weight shift on the spine chain and pelvis.
    B.pelvis.position.x = p.pelvis[0] + 0.012 * ws;
    B.pelvis.rotation.z = 0.02 * ws;
    B.pelvis.rotation.y = 0.015 * ws;
    B.spine.rotation.x = r.spine[0] + 0.018 * br;
    B.spine.rotation.z = r.spine[2] - 0.014 * ws;
    B.chest.rotation.x = r.chest[0] + 0.022 * Math.sin(t + 0.5);
    B.chest.rotation.y = r.chest[1] - 0.02 * ws;
    // Head: slow look around, then a small nod toward the player.
    const lookY = Math.sin(time * 0.33 + this.phase * 1.7) * 0.16 * (1 - attention) + attention * 0.06 * Math.sin(time * 0.9 + this.phase);
    B.head.rotation.y = r.head[1] + lookY;
    B.head.rotation.x = r.head[0] + 0.025 * Math.sin(time * 0.62 + this.phase) - 0.03 * attention;
    B.head.rotation.z = r.head[2] + 0.015 * ws;
    B.neck.rotation.y = lookY * 0.4;
    // Arms: subtle sway; the prop arm stays steadier so the held item does not wobble.
    const swayL = 0.022 * Math.sin(t + 0.4);
    const swayR = 0.022 * Math.sin(t + 1.3);
    const holdL = this.look.prop === 'ledger' ? 0.25 : 1, holdR = this.look.prop !== 'none' && this.look.prop !== 'ledger' ? 0.25 : 1;
    B.upperArmL.rotation.x = r.upperArmL[0] + swayL * holdL;
    B.upperArmL.rotation.z = r.upperArmL[2] - 0.012 * br * holdL;
    B.upperArmR.rotation.x = r.upperArmR[0] + swayR * holdR;
    B.upperArmR.rotation.z = r.upperArmR[2] + 0.012 * br * holdR;
    B.lowerArmL.rotation.x = r.lowerArmL[0] + 0.016 * Math.sin(t + 0.9) * holdL;
    B.lowerArmR.rotation.x = r.lowerArmR[0] + 0.016 * Math.sin(t + 1.8) * holdR;
    void rot;
  }
}

/** Height of the glow marker above the NPC group origin: a little above the hero-height head (same glow size). */
export function npcMarkerY(): number { return -NPC_FEET_OFFSET + heroFeetToHeadHeight() + 0.42; }

/** Builds the NPC figure plus its glow marker and adds both to the NPC group (group origin stays at the old height). */
export function addNpcFigure(ng: THREE.Group, opts: { type: string; name: string; color: number; detail?: NpcDetail }): NpcRig {
  const rig = new NpcRig(opts.type, opts.name, opts.detail ?? 'high');
  ng.add(rig.group);
  const sp = new THREE.Sprite(glowSpriteMat(opts.color, 0.55));
  sp.position.set(0, npcMarkerY(), 0);
  sp.scale.set(2.2, 2.2, 1);
  sp.userData.npcMarker = true;
  ng.add(sp);
  return rig;
}
