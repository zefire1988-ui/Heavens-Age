// Procedural creature kits: monster/boss templates, the 10 premium pickup pets, and the 5 premium mounts.
import * as THREE from 'three';
import { PETS, MOUNTS, type PetDef, type MountDef } from '../../shared/pets';
import { buildCreatureRig, type CreatureSpec } from './creatureKits';
import type { MonsterFamily } from '../../shared/monsterLook';

export const BOX = new THREE.BoxGeometry(1, 1, 1);
export const SPH = new THREE.SphereGeometry(1, 14, 10);
export const CONE = new THREE.ConeGeometry(1, 1, 10);
export const CYL = new THREE.CylinderGeometry(1, 1, 1, 10);
export const OCT = new THREE.OctahedronGeometry(1, 0);
export const TOR = new THREE.TorusGeometry(1, 0.12, 8, 24);
export const GEO_ROUNDED = new THREE.IcosahedronGeometry(1, 1);

export function std(color: number, roughness = 0.5, metalness = 0.35, emissive = 0x000000, ei = 0): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive, emissiveIntensity: ei, envMapIntensity: 1.2 });
}
export function add(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, name = ''): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.rotation.set(rx, ry, rz); m.castShadow = true; m.receiveShadow = true;
  if (name) m.name = name;
  parent.add(m);
  return m;
}

export interface CreatureRefs {
  group: THREE.Group;
  body: THREE.Object3D | null;
  legs: THREE.Object3D[];
  arms: THREE.Object3D[];
  wings: THREE.Object3D[];
  tail: THREE.Object3D | null;
  head: THREE.Object3D | null;
  jaw: THREE.Object3D | null;
  weapon: THREE.Object3D | null;
  shield: THREE.Object3D | null;
  floatBase: number;
  floats: boolean;
  height: number;
}
export function collectRefs(group: THREE.Group, floats: boolean, height: number): CreatureRefs {
  const legs: THREE.Object3D[] = [], arms: THREE.Object3D[] = [], wings: THREE.Object3D[] = [];
  let body: THREE.Object3D | null = null, tail: THREE.Object3D | null = null;
  let head: THREE.Object3D | null = null, jaw: THREE.Object3D | null = null, weapon: THREE.Object3D | null = null, shield: THREE.Object3D | null = null;
  group.traverse((o) => {
    // Only the named pivot groups are refs; merged detail meshes (leg0_hide, arm1_metal, ...) must not match.
    if (/^leg\d*$/.test(o.name)) legs.push(o);
    else if (/^arm\d*$/.test(o.name)) arms.push(o);
    else if (/^wing\d*$/.test(o.name)) wings.push(o);
    else if (o.name === 'tail') tail = o;
    else if (o.name === 'body') body = o;
    else if (o.name === 'head') head = o;
    else if (o.name === 'jaw') jaw = o;
    else if (o.name === 'weapon') weapon = o;
    else if (o.name === 'shield') shield = o;
  });
  if (!body) body = group;
  return { group, body, legs, arms, wings, tail, head, jaw, weapon, shield, floatBase: 0, floats, height };
}

// ---------------- Monster / boss templates ----------------
export interface MonsterSpec extends CreatureSpec { family?: MonsterFamily; role?: string; continent?: number; habitat?: string; }

const monsterCache = new Map<string, CreatureRefs>();
export function getMonsterTemplate(key: string, spec: MonsterSpec): CreatureRefs {
  let tpl = monsterCache.get(key);
  if (tpl) return tpl;
  // LRU: templates are only built when a monster type first comes into view; the oldest is dropped past the cap.
  if (monsterCache.size >= 48) {
    const first = monsterCache.keys().next().value as string | undefined;
    if (first) { const old = monsterCache.get(first); old?.group.removeFromParent(); monsterCache.delete(first); }
  }
  tpl = buildMonster(spec);
  monsterCache.set(key, tpl);
  return tpl;
}
export function monsterTemplateStats(): { count: number; keys: string[] } { return { count: monsterCache.size, keys: [...monsterCache.keys()] }; }
export function clearMonsterTemplates(): void { for (const t of monsterCache.values()) t.group.removeFromParent(); monsterCache.clear(); }
export function cloneCreature(tpl: CreatureRefs): CreatureRefs {
  const g = tpl.group.clone(true);
  const legs: THREE.Object3D[] = [], arms: THREE.Object3D[] = [], wings: THREE.Object3D[] = [];
  let body: THREE.Object3D | null = null, tail: THREE.Object3D | null = null;
  let head: THREE.Object3D | null = null, jaw: THREE.Object3D | null = null, weapon: THREE.Object3D | null = null, shield: THREE.Object3D | null = null;
  g.traverse((o) => {
    if (/^leg\d*$/.test(o.name)) legs.push(o); else if (/^arm\d*$/.test(o.name)) arms.push(o);
    else if (/^wing\d*$/.test(o.name)) wings.push(o); else if (o.name === 'tail') tail = o; else if (o.name === 'body') body = o;
    else if (o.name === 'head') head = o; else if (o.name === 'jaw') jaw = o;
    else if (o.name === 'weapon') weapon = o; else if (o.name === 'shield') shield = o;
  });
  return { group: g, body: body ?? g, legs, arms, wings, tail, head, jaw, weapon, shield, floatBase: tpl.floatBase, floats: tpl.floats, height: tpl.height };
}

function buildMonster(spec: MonsterSpec): CreatureRefs {
  const built = buildCreatureRig(spec);
  const refs = collectRefs(built.group, built.floats, built.height);
  refs.floatBase = built.baseY;
  return refs;
}

// ---------------- Pets ----------------
export interface PetVisual { group: THREE.Group; spin: THREE.Object3D | null; float: boolean; baseY: number; glowColor: number; wings: THREE.Object3D[]; tail: THREE.Object3D | null; }
const petCache = new Map<string, PetVisual>();

export function getPetVisual(def: PetDef): PetVisual {
  const cached = petCache.get(def.id);
  if (cached) return cached;
  const g = new THREE.Group();
  const p = def.palette;
  const mMain = std(p[0], 0.4, 0.55, p[2], 0.08);
  const mSec = std(p[1], 0.35, 0.7, 0x000000, 0);
  const mGlow = new THREE.MeshStandardMaterial({ color: p[2], emissive: p[2], emissiveIntensity: 2.4, roughness: 0.25, metalness: 0.2 });
  const mDark = std(0x1a1820, 0.7, 0.3);
  const mEye = new THREE.MeshBasicMaterial({ color: p[2] });
  let spin: THREE.Object3D | null = null; const wings: THREE.Object3D[] = []; let tail: THREE.Object3D | null = null; let float = false; let baseY = 0;
  switch (def.body) {
    case 'fox': {
      add(g, SPH, mMain, 0.34, 0.28, 0.46, 0, 0.44, 0); add(g, SPH, mMain, 0.27, 0.25, 0.27, 0, 0.68, 0.36); add(g, CONE, mDark, 0.09, 0.22, 0.09, 0, 0.62, 0.62, Math.PI / 2, 0, 0);
      for (const sx of [-1, 1]) { add(g, CONE, mSec, 0.09, 0.26, 0.07, sx * 0.16, 0.92, 0.34); add(g, SPH, mEye, 0.035, 0.04, 0.03, sx * 0.11, 0.72, 0.6); add(g, CYL, mDark, 0.06, 0.3, 0.06, sx * 0.18, 0.2, 0.24); add(g, CYL, mDark, 0.06, 0.3, 0.06, sx * 0.18, 0.2, -0.22); }
      tail = new THREE.Group(); tail.position.set(0, 0.46, -0.42); add(tail, SPH, mMain, 0.2, 0.2, 0.34, 0, 0.16, -0.28, 0.7, 0, 0); add(tail, SPH, mSec, 0.14, 0.14, 0.22, 0, 0.48, -0.56, 0.9, 0, 0); g.add(tail);
      break;
    }
    case 'owl': {
      float = true; baseY = 0.5;
      add(g, SPH, mMain, 0.36, 0.4, 0.34, 0, 0.56, 0); add(g, SPH, mMain, 0.31, 0.3, 0.29, 0, 0.98, 0.05);
      for (const sx of [-1, 1]) { add(g, SPH, mGlow, 0.11, 0.12, 0.05, sx * 0.13, 1.02, 0.29); add(g, SPH, mDark, 0.045, 0.055, 0.03, sx * 0.13, 1.02, 0.33); add(g, CONE, mSec, 0.07, 0.24, 0.06, sx * 0.32, 1.24, 0.0, 0, 0, sx * -0.35); }
      add(g, CONE, mSec, 0.06, 0.16, 0.06, 0, 0.92, 0.34, Math.PI / 2, 0, 0);
      for (const sx of [-1, 1]) { const w = new THREE.Group(); w.position.set(sx * 0.32, 0.66, -0.05); add(w, SPH, mSec, 0.1, 0.34, 0.3, sx * 0.1, -0.12, -0.05, 0, 0, sx * -0.25); g.add(w); wings.push(w); }
      break;
    }
    case 'drake': {
      float = true; baseY = 0.55;
      add(g, SPH, mMain, 0.3, 0.3, 0.48, 0, 0.58, -0.05); add(g, CYL, mMain, 0.15, 0.42, 0.15, 0, 0.86, 0.3, 0.6, 0, 0); add(g, SPH, mMain, 0.24, 0.2, 0.28, 0, 1.06, 0.52);
      add(g, BOX, mDark, 0.2, 0.1, 0.22, 0, 0.95, 0.72);
      for (const sx of [-1, 1]) { add(g, CONE, mGlow, 0.06, 0.26, 0.06, sx * 0.14, 1.27, 0.42, -0.3, 0, sx * -0.35); add(g, SPH, mEye, 0.04, 0.04, 0.03, sx * 0.13, 1.1, 0.74); }
      for (const sx of [-1, 1]) {
        const w = new THREE.Group(); w.position.set(sx * 0.24, 0.76, 0.05); add(w, BOX, mSec, 0.62, 0.045, 0.34, sx * 0.34, 0.1, -0.06, 0, 0, sx * 0.3); add(w, BOX, mGlow, 0.34, 0.03, 0.22, sx * 0.5, 0.08, -0.12, 0, 0, sx * 0.3); g.add(w); wings.push(w);
      }
      tail = new THREE.Group(); tail.position.set(0, 0.5, -0.48); add(tail, CONE, mMain, 0.15, 0.8, 0.15, 0, -0.08, -0.42, -Math.PI / 2 - 0.3, 0, 0); add(tail, CONE, mGlow, 0.09, 0.3, 0.09, 0, -0.28, -0.86, -Math.PI / 2 - 0.5, 0, 0); g.add(tail);
      add(g, BOX, mGlow, 0.16, 0.16, 0.06, 0, 0.5, 0.4);
      break;
    }
    case 'wisp': {
      float = true; baseY = 1.25;
      const core = add(g, SPH, mGlow, 0.22, 0.22, 0.22, 0, 0, 0); void core;
      const ring = new THREE.Mesh(TOR, mSec); ring.scale.setScalar(0.42); ring.rotation.x = 1.2; g.add(ring); spin = ring;
      for (let i = 0; i < 4; i++) add(g, OCT, i % 2 ? mSec : mGlow, 0.06, 0.09, 0.06, Math.cos(i * 1.57) * 0.5, Math.sin(i * 1.57) * 0.22, Math.sin(i * 1.57 + 1) * 0.3);
      break;
    }
    case 'sprite': {
      float = true; baseY = 0.9;
      add(g, CONE, mMain, 0.22, 0.5, 0.22, 0, 0.3, 0); add(g, SPH, mMain, 0.2, 0.2, 0.2, 0, 0.68, 0);
      for (const sx of [-1, 1]) add(g, SPH, mEye, 0.035, 0.045, 0.03, sx * 0.07, 0.7, 0.18);
      for (let i = 0; i < 5; i++) { const a = i * 1.256; add(g, OCT, i % 2 ? mSec : mGlow, 0.07, 0.16, 0.07, Math.cos(a) * 0.44, 0.35 + (i % 2) * 0.3, Math.sin(a) * 0.44); }
      const r = new THREE.Mesh(TOR, mGlow); r.scale.setScalar(0.4); r.rotation.x = Math.PI / 2; g.add(r); spin = r;
      break;
    }
    case 'wolf': {
      add(g, SPH, mMain, 0.32, 0.28, 0.5, 0, 0.46, 0); add(g, SPH, mMain, 0.25, 0.24, 0.27, 0, 0.7, 0.4); add(g, BOX, mDark, 0.18, 0.15, 0.24, 0, 0.62, 0.64);
      for (const sx of [-1, 1]) { add(g, CONE, mSec, 0.09, 0.24, 0.07, sx * 0.16, 0.94, 0.36); add(g, SPH, mEye, 0.035, 0.04, 0.03, sx * 0.11, 0.75, 0.62); add(g, CYL, mSec, 0.08, 0.3, 0.08, sx * 0.16, 0.46, 0.36, 0, 0, 0); add(g, CYL, mDark, 0.065, 0.32, 0.065, sx * 0.18, 0.2, 0.24); add(g, CYL, mDark, 0.065, 0.32, 0.065, sx * 0.18, 0.2, -0.22); }
      tail = new THREE.Group(); tail.position.set(0, 0.5, -0.46); add(tail, CYL, mMain, 0.09, 0.46, 0.09, 0, 0.14, -0.18, 0.85, 0, 0); add(tail, SPH, mSec, 0.1, 0.1, 0.12, 0, 0.36, -0.36); g.add(tail);
      break;
    }
    case 'cat': {
      add(g, SPH, mMain, 0.28, 0.26, 0.42, 0, 0.44, 0); add(g, SPH, mMain, 0.25, 0.23, 0.25, 0, 0.72, 0.34);
      for (const sx of [-1, 1]) { add(g, CONE, mSec, 0.09, 0.22, 0.07, sx * 0.16, 0.95, 0.3); add(g, SPH, mGlow, 0.045, 0.055, 0.03, sx * 0.1, 0.76, 0.56); add(g, CYL, mDark, 0.06, 0.3, 0.06, sx * 0.16, 0.2, 0.22); add(g, CYL, mDark, 0.06, 0.3, 0.06, sx * 0.16, 0.2, -0.2); }
      for (let i = 0; i < 3; i++) add(g, BOX, mGlow, 0.34, 0.025, 0.06, 0, 0.66, 0.12 - i * 0.17, 0, 0, 0.2);
      tail = new THREE.Group(); tail.position.set(0, 0.5, -0.4); add(tail, CYL, mMain, 0.055, 0.6, 0.055, 0, 0.26, -0.22, 0.8, 0, 0); add(tail, SPH, mGlow, 0.08, 0.08, 0.08, 0, 0.52, -0.44); g.add(tail);
      break;
    }
    case 'beetle': {
      add(g, SPH, mMain, 0.34, 0.26, 0.42, 0, 0.35, -0.05); add(g, SPH, mSec, 0.26, 0.2, 0.24, 0, 0.32, 0.36);
      add(g, CONE, mGlow, 0.09, 0.5, 0.09, 0, 0.56, 0.52, 0.9, 0, 0); add(g, SPH, mGlow, 0.13, 0.15, 0.1, 0, 0.56, -0.3);
      for (const sx of [-1, 1]) add(g, SPH, mEye, 0.04, 0.04, 0.03, sx * 0.14, 0.42, 0.55);
      for (let i = 0; i < 6; i++) add(g, CYL, mDark, 0.035, 0.26, 0.035, (i % 2 ? 0.3 : -0.3), 0.16, 0.2 - Math.floor(i / 2) * 0.25, 0, 0, i % 2 ? -0.7 : 0.7);
      break;
    }
    case 'manta': {
      float = true; baseY = 1.15;
      add(g, SPH, mMain, 0.5, 0.12, 0.42, 0, 0.2, 0);
      for (const sx of [-1, 1]) { const w = new THREE.Group(); w.position.set(sx * 0.3, 0.2, 0); add(w, BOX, mSec, 0.9, 0.05, 0.62, sx * 0.48, 0, -0.05, 0, sx * 0.25, sx * 0.12); add(w, BOX, mGlow, 0.4, 0.06, 0.3, sx * 0.8, 0, -0.1, 0, sx * 0.25, sx * 0.12); g.add(w); wings.push(w); }
      for (const sx of [-1, 1]) add(g, SPH, mEye, 0.035, 0.04, 0.03, sx * 0.14, 0.36, 0.38);
      tail = new THREE.Group(); tail.position.set(0, 0.2, -0.4); add(tail, CYL, mGlow, 0.025, 1.0, 0.025, 0, 0, -0.5, Math.PI / 2, 0, 0); g.add(tail);
      for (let i = 0; i < 4; i++) add(g, OCT, mGlow, 0.05, 0.08, 0.05, (i - 1.5) * 0.2, 0.32, 0.05 + (i % 2) * 0.16);
      break;
    }
    case 'phoenix':
    default: {
      float = true; baseY = 0.9;
      add(g, SPH, mSec, 0.26, 0.3, 0.34, 0, 0.5, 0); add(g, SPH, mGlow, 0.2, 0.2, 0.2, 0, 0.86, 0.24);
      add(g, CONE, mMain, 0.07, 0.2, 0.07, 0, 0.84, 0.46, Math.PI / 2, 0, 0);
      for (let i = 0; i < 3; i++) add(g, CONE, i === 1 ? mGlow : mMain, 0.055, 0.36, 0.055, (i - 1) * 0.1, 1.2, 0.14 - Math.abs(i - 1) * 0.08, -0.3, 0, (i - 1) * -0.35);
      for (const sx of [-1, 1]) { const w = new THREE.Group(); w.position.set(sx * 0.22, 0.62, 0.02); add(w, BOX, mMain, 0.7, 0.05, 0.36, sx * 0.36, 0.14, -0.04, 0, 0, sx * 0.35); add(w, BOX, mGlow, 0.4, 0.04, 0.22, sx * 0.58, 0.22, -0.08, 0, 0, sx * 0.35); g.add(w); wings.push(w); }
      tail = new THREE.Group(); tail.position.set(0, 0.38, -0.34); for (let i = 0; i < 3; i++) add(tail, CONE, i === 1 ? mGlow : mMain, 0.07, 0.7 + i * 0.12, 0.07, (i - 1) * 0.14, 0.0, -0.42, -Math.PI / 2 - 0.25, 0, (i - 1) * 0.25); g.add(tail);
      break;
    }
  }
  g.scale.setScalar(def.scale);
  const visual: PetVisual = { group: g, spin, float, baseY, glowColor: def.glow, wings, tail };
  petCache.set(def.id, visual);
  return visual;
}
export function clonePetVisual(def: PetDef): PetVisual {
  const tpl = getPetVisual(def);
  const g = tpl.group.clone(true);
  let spin: THREE.Object3D | null = null; const wings: THREE.Object3D[] = []; let tail: THREE.Object3D | null = null;
  g.traverse((o) => {
    if (o instanceof THREE.Mesh && (o.geometry === TOR || (o as any).__spin)) { if (!spin) spin = o; }
  });
  // Clone loses the spin reference identity; detect by geometry type (torus) when template had a spin.
  if (tpl.spin) { const tplGeo = (tpl.spin as any).geometry; const found: { o: THREE.Object3D | null } = { o: null }; g.traverse((o) => { if (!found.o && o instanceof THREE.Mesh && o.geometry === tplGeo && o.scale.x === tpl.spin!.scale.x) found.o = o; }); spin = found.o; }
  g.traverse((o) => {
    if (wings.length < tpl.wings.length && o instanceof THREE.Mesh && tpl.wings.length > 0 && o.geometry === BOX && o.parent === g) wings.push(o);
  });
  return { group: g, spin, float: tpl.float, baseY: tpl.baseY, glowColor: tpl.glowColor, wings, tail };
}

// ---------------- Mounts ----------------
export interface MountVisual { group: THREE.Group; legs: THREE.Object3D[]; wings: THREE.Object3D[]; head: THREE.Object3D | null; saddleY: number; height: number; }
const mountCache = new Map<string, MountVisual>();

export function getMountVisual(def: MountDef): MountVisual {
  const cached = mountCache.get(def.id);
  if (cached) return cached;
  const g = new THREE.Group();
  const p = def.palette;
  const mMain = std(p[0], 0.36, 0.6, p[1], 0.06);
  const mTrim = std(p[1], 0.25, 0.9, 0x3a2500, 0.25);
  const mAcc = std(p[2], 0.45, 0.35, p[2], 0.35);
  const mDark = std(0x1c1a20, 0.65, 0.35);
  const mGlow = new THREE.MeshStandardMaterial({ color: p[1], emissive: p[1], emissiveIntensity: 1.8, roughness: 0.3, metalness: 0.3 });
  const mEye = new THREE.MeshBasicMaterial({ color: p[2] });
  const legs: THREE.Object3D[] = []; const wings: THREE.Object3D[] = [];
  const addLeg = (x: number, z: number, len = 1.0, thick = 0.17) => {
    const l = new THREE.Group(); l.name = 'mleg'; l.position.set(x, 1.12, z); add(l, CYL, mMain, thick, len, thick, 0, -len / 2, 0); add(l, BOX, mTrim, thick * 1.5, thick * 0.9, thick * 2.0, 0, -len, thick * 0.3); g.add(l); legs.push(l);
  };
  let saddleY = 1.6; let height = 2.5; let head: THREE.Object3D | null = null;
  const body = (sx: number, sy: number, sz: number, y: number) => add(g, SPH, mMain, sx, sy, sz, 0, y, 0);
  if (def.body === 'steed' || def.body === 'kirin') {
    body(0.68, 0.72, 1.35, 1.5);
    const neck = new THREE.Group(); neck.position.set(0, 1.95, 0.92); g.add(neck); head = neck;
    add(neck, CYL, mMain, 0.28, 1.05, 0.3, 0, 0.38, 0.22, 0.55, 0, 0); add(neck, SPH, mMain, 0.34, 0.36, 0.52, 0, 0.86, 0.62);
    add(neck, BOX, mDark, 0.3, 0.25, 0.32, 0, 0.72, 0.98);
    for (const sx of [-1, 1]) { add(neck, CONE, mTrim, 0.08, 0.34, 0.08, sx * 0.18, 1.24, 0.46, -0.2, 0, sx * -0.2); add(neck, SPH, mEye, 0.055, 0.06, 0.04, sx * 0.27, 0.95, 0.86); }
    if (def.body === 'kirin') { add(neck, CONE, mGlow, 0.1, 0.95, 0.1, 0, 1.32, 0.86, 0.25, 0, 0); add(g, SPH, mAcc, 0.4, 0.3, 0.9, 0, 2.02, 0.85, 0.4, 0, 0); }
    else for (let i = 0; i < 5; i++) add(neck, CONE, mAcc, 0.12, 0.5, 0.14, 0, 1.3 - i * 0.06, 0.32 - i * 0.2, -0.5, 0, 0);
    for (let i = 0; i < 6; i++) add(g, CONE, mAcc, 0.1, 0.55, 0.24, 0, 2.12, 0.55 - i * 0.28, -0.35, 0, 0);
    // Armored barding.
    add(g, BOX, mTrim, 1.3, 0.16, 1.5, 0, 2.12, -0.02); add(g, BOX, mTrim, 1.42, 0.9, 0.16, 0, 1.52, 0.85); add(g, SPH, mGlow, 0.22, 0.22, 0.12, 0, 1.7, 0.92);
    add(g, BOX, mTrim, 1.25, 0.4, 1.3, 0, 0.94, 0);
    addLeg(-0.44, 0.75); addLeg(0.44, 0.75); addLeg(-0.44, -0.78); addLeg(0.44, -0.78);
    const tail = new THREE.Group(); tail.position.set(0, 1.7, -1.25); add(tail, CYL, mAcc, 0.13, 1.1, 0.13, 0, -0.25, -0.36, -0.9, 0, 0); add(tail, CONE, mAcc, 0.16, 0.6, 0.16, 0, -0.62, -0.86, -0.9, 0, 0); g.add(tail);
    saddleY = 2.2; height = 3.2;
  } else if (def.body === 'raptor') {
    body(0.58, 0.62, 1.2, 1.35);
    const neck = new THREE.Group(); neck.position.set(0, 1.75, 0.84); g.add(neck); head = neck;
    add(neck, CYL, mMain, 0.24, 0.8, 0.26, 0, 0.3, 0.22, 0.7, 0, 0); add(neck, SPH, mMain, 0.3, 0.27, 0.46, 0, 0.7, 0.56);
    add(neck, BOX, mDark, 0.24, 0.18, 0.36, 0, 0.58, 0.92);
    for (const sx of [-1, 1]) { add(neck, SPH, mEye, 0.055, 0.06, 0.04, sx * 0.25, 0.82, 0.82); add(neck, CONE, mAcc, 0.08, 0.38, 0.08, sx * 0.18, 1.02, 0.36, -0.4, 0, 0); }
    add(g, BOX, mTrim, 1.2, 0.16, 1.25, 0, 1.92, 0); add(g, BOX, mTrim, 1.3, 0.75, 0.14, 0, 1.42, 0.78);
    add(g, BOX, mTrim, 1.1, 0.35, 1.1, 0, 0.85, 0);
    for (const sx of [-1, 1]) { const w = new THREE.Group(); w.position.set(sx * 0.42, 1.72, 0.02); add(w, BOX, mAcc, 0.9, 0.07, 0.6, sx * 0.5, 0.16, -0.1, 0, 0, sx * 0.3); add(w, BOX, mMain, 0.5, 0.05, 0.4, sx * 0.82, 0.2, -0.2, 0, 0, sx * 0.45); g.add(w); wings.push(w); }
    addLeg(-0.4, 0.7, 1.0, 0.2); addLeg(0.4, 0.7, 1.0, 0.2); addLeg(-0.42, -0.72, 1.08, 0.22); addLeg(0.42, -0.72, 1.08, 0.22);
    for (let i = 0; i < 5; i++) add(g, CONE, mGlow, 0.09, 0.32, 0.09, 0, 1.98, 0.62 - i * 0.3, -0.3, 0, 0);
    const tail = new THREE.Group(); tail.position.set(0, 1.45, -1.1); add(tail, CYL, mMain, 0.17, 2.0, 0.17, 0, -0.1, -0.95, -Math.PI / 2 - 0.2, 0, 0); add(tail, CONE, mAcc, 0.13, 0.7, 0.13, 0, -0.22, -2.05, -Math.PI / 2 - 0.3, 0, 0); g.add(tail);
    saddleY = 2.0; height = 3.0;
  } else if (def.body === 'gryphon') {
    body(0.68, 0.72, 1.25, 1.75);
    const neck = new THREE.Group(); neck.position.set(0, 2.2, 0.9); g.add(neck); head = neck;
    add(neck, SPH, mMain, 0.38, 0.36, 0.42, 0, 0.26, 0.26);
    add(neck, CONE, mGlow, 0.17, 0.55, 0.15, 0, 0.18, 0.78, Math.PI / 2, 0, 0);
    for (const sx of [-1, 1]) { add(neck, SPH, mEye, 0.06, 0.065, 0.04, sx * 0.25, 0.38, 0.56); add(neck, CONE, mAcc, 0.09, 0.34, 0.08, sx * 0.22, 0.62, 0.2, -0.3, 0, sx * -0.3); }
    for (let i = 0; i < 5; i++) add(g, CONE, mAcc, 0.12, 0.55, 0.2, 0, 2.52, 0.15 - i * 0.28, -0.4, 0, 0);
    for (const sx of [-1, 1]) {
      const w = new THREE.Group(); w.position.set(sx * 0.5, 2.05, 0.05);
      add(w, BOX, mMain, 2.2, 0.1, 1.25, sx * 1.0, 0.2, -0.16, 0, 0, sx * 0.25); add(w, BOX, mAcc, 1.5, 0.08, 0.8, sx * 1.35, 0.26, -0.4, 0, sx * 0.2, sx * 0.3);
      add(w, BOX, mTrim, 1.0, 0.12, 0.3, sx * 0.55, 0.3, 0.3, 0, 0, sx * 0.2); g.add(w); wings.push(w);
    }
    add(g, BOX, mTrim, 1.35, 0.16, 1.45, 0, 2.46, 0); add(g, BOX, mTrim, 1.45, 0.85, 0.16, 0, 1.82, 0.88); add(g, SPH, mGlow, 0.22, 0.22, 0.12, 0, 1.95, 0.96);
    addLeg(-0.43, 0.7, 1.0, 0.2); addLeg(0.43, 0.7, 1.0, 0.2); addLeg(-0.43, -0.72, 1.06, 0.22); addLeg(0.43, -0.72, 1.06, 0.22);
    const tail = new THREE.Group(); tail.position.set(0, 1.7, -1.15); add(tail, CONE, mAcc, 0.22, 1.3, 0.22, 0, -0.25, -0.6, -Math.PI / 2 - 0.5, 0, 0); g.add(tail);
    saddleY = 2.52; height = 3.5;
  } else { // strider
    body(0.55, 0.55, 1.1, 1.55);
    const neck = new THREE.Group(); neck.position.set(0, 2.0, 0.82); g.add(neck); head = neck;
    add(neck, CYL, mMain, 0.2, 1.1, 0.22, 0, 0.42, 0.26, 0.55, 0, 0); add(neck, SPH, mMain, 0.3, 0.26, 0.5, 0, 0.98, 0.7); add(neck, BOX, mDark, 0.24, 0.16, 0.34, 0, 0.86, 1.12);
    for (const sx of [-1, 1]) { add(neck, SPH, mEye, 0.055, 0.055, 0.04, sx * 0.24, 1.08, 1.02); add(neck, CONE, mTrim, 0.07, 0.3, 0.07, sx * 0.18, 1.26, 0.56, -0.3, 0, 0); }
    add(g, BOX, mTrim, 1.22, 0.16, 1.2, 0, 2.04, 0); add(g, BOX, mTrim, 1.3, 0.7, 0.14, 0, 1.6, 0.74); add(g, SPH, mGlow, 0.2, 0.2, 0.12, 0, 1.72, 0.82);
    add(g, BOX, mTrim, 1.05, 0.35, 1.0, 0, 1.02, 0);
    for (let i = 0; i < 4; i++) add(g, CONE, mAcc, 0.14, 0.45, 0.2, 0, 2.12, 0.5 - i * 0.34, -0.3, 0, 0);
    addLeg(-0.44, 0.68, 1.22, 0.2); addLeg(0.44, 0.68, 1.22, 0.2); addLeg(-0.45, -0.7, 1.26, 0.22); addLeg(0.45, -0.7, 1.26, 0.22);
    const tail = new THREE.Group(); tail.position.set(0, 1.7, -1.05); add(tail, CYL, mMain, 0.2, 2.2, 0.2, 0, -0.16, -1.02, -Math.PI / 2 - 0.15, 0, 0); add(tail, CONE, mAcc, 0.15, 0.7, 0.15, 0, -0.32, -2.2, -Math.PI / 2 - 0.25, 0, 0); g.add(tail);
    saddleY = 2.1; height = 3.3;
  }
  g.scale.setScalar(def.scale);
  const mv: MountVisual = { group: g, legs, wings, head, saddleY: saddleY * def.scale, height: height * def.scale };
  mountCache.set(def.id, mv);
  return mv;
}
export function cloneMountVisual(def: MountDef): MountVisual {
  const tpl = getMountVisual(def);
  const g = tpl.group.clone(true);
  const legs: THREE.Object3D[] = [], wings: THREE.Object3D[] = []; let head: THREE.Object3D | null = null;
  g.traverse((o) => { if (o.name === 'mleg') legs.push(o); });
  // Children order is deterministic: legs, wings, head are all groups with names or specific positions. Mark after clone by index order.
  const groups: THREE.Object3D[] = [];
  g.traverse((o) => { if ((o as any).isGroup && o.parent === g) groups.push(o); });
  // Wings are groups containing more than one child; legs have 2 children; head group is the only one with 1+ children and near front/top.
  // Use the template's counts and traversal order instead (stable in Three.js clone).
  let li = 0, wi = 0;
  const allGroups: THREE.Object3D[] = [];
  g.traverse((o) => { if (o instanceof THREE.Group) allGroups.push(o); });
  // allGroups starts with the root, then children in original add order.
  const tplGroups: THREE.Object3D[] = [];
  tpl.group.traverse((o) => { if (o instanceof THREE.Group) tplGroups.push(o); });
  for (let i = 0; i < allGroups.length && i < tplGroups.length; i++) {
    const tg = tplGroups[i], g2 = allGroups[i];
    if (tpl.legs.includes(tg)) legs.push(g2);
    else if (tpl.wings.includes(tg)) wings.push(g2);
    else if (tg === tpl.head) head = g2;
  }
  li = tags(legs.length, wi, head ? 1 : 0);
  return { group: g, legs, wings, head, saddleY: tpl.saddleY, height: tpl.height };
  function tags(a: number, b: number, c: number): number { return (a + b + c) * 0; }
}
