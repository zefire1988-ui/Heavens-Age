// Hero rig: modular procedural Nordic plate armor. The Mercenary line follows the reference look:
// polished gold plate, bronze trim, huge pauldrons, cross emblem, white hair, greatsword and round red-gem shield.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { getArmorMats, type ArmorMats } from '../core/materials';
import type { FashionDef } from '../../shared/fashion';

const G = {
  box: new RoundedBoxGeometry(1, 1, 1, 3, 0.08),
  sphere: new THREE.SphereGeometry(1, 18, 12),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 16),
  cone: new THREE.ConeGeometry(1, 1, 16),
  torus: new THREE.TorusGeometry(1, 0.12, 10, 28),
  torusThin: new THREE.TorusGeometry(1, 0.05, 8, 28),
  capsule: new THREE.CapsuleGeometry(1, 2, 5, 10),
  gem: new THREE.OctahedronGeometry(1, 0)
};

let bladeGeo: THREE.ExtrudeGeometry | null = null;
function getBladeGeo(): THREE.ExtrudeGeometry {
  if (bladeGeo) return bladeGeo;
  const sh = new THREE.Shape();
  sh.moveTo(-0.23, 0); sh.lineTo(0.23, 0); sh.lineTo(0.19, 1.92); sh.lineTo(0, 2.38); sh.lineTo(-0.19, 1.92); sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.085, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.035, bevelSegments: 2 });
  g.translate(0, 0, -0.0425);
  g.computeVertexNormals();
  bladeGeo = g;
  return g;
}

function part(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}
function cap(parent: THREE.Object3D, mat: THREE.Material, radius: number, length: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Mesh {
  return part(parent, G.capsule, mat, radius, length / 4, radius, x, y, z, rx, ry, rz);
}

export interface RigAnim {
  state: 'idle' | 'run' | 'attack' | 'cast' | 'dead';
  move: number;
  attack: number; // 0..1 progress, -1 if inactive
  cast: number; // 0..1 progress, -1 if inactive
}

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
  halo: THREE.Mesh | null = null;
  aura = new THREE.Group();
  auraRing!: THREE.Mesh;
  auraGlow!: THREE.Sprite;
  mats: ArmorMats;
  lineId: string | null;
  tier: number;
  ranged: boolean;
  baseBladeEmissive: number;
  weaponPlus = 0;
  celestial = false;
  weapon!: THREE.Group;
  shield: THREE.Group | null = null;
  private moonwalkT = 0;

  constructor(lineId: string | null, tier: number, fashion: FashionDef | null = null) {
    this.lineId = lineId;
    this.tier = tier;
    this.mats = getArmorMats(lineId, tier, fashion);
    const m = this.mats;
    const weapon = (this.lineId ? (lineId === 'archer' ? 'bow' : lineId === 'magician' ? 'staff' : lineId === 'priest' ? 'scepter' : lineId === 'summoner' ? 'orb' : 'greatsword') : 'greatsword');
    this.ranged = weapon !== 'greatsword';
    this.baseBladeEmissive = 0.9 + tier * 0.25;
    this.root.add(this.body);
    this.body.add(this.torso, this.legL, this.legR, this.cape);

    // ---------- Hips, belt, tassets ----------
    part(this.body, G.box, m.dark, 0.62, 0.3, 0.44, 0, 1.02, 0);
    part(this.body, G.box, m.leather, 0.56, 0.62, 0.38, 0, 0.9, 0);
    part(this.body, G.box, m.bronze, 0.72, 0.13, 0.5, 0, 1.12, 0);
    part(this.body, G.box, m.gold, 0.2, 0.2, 0.1, 0, 1.12, 0.27);
    part(this.body, G.gem, m.gem, 0.06, 0.07, 0.06, 0, 1.12, 0.33);
    for (const sx of [-1, 1]) {
      part(this.body, G.box, m.gold, 0.23, 0.42, 0.08, sx * 0.3, 0.88, 0.24, 0.12, 0, sx * 0.1);
      part(this.body, G.box, m.bronze, 0.26, 0.1, 0.1, sx * 0.31, 0.66, 0.26, 0.12, 0, sx * 0.1);
      part(this.body, G.box, m.dark, 0.14, 0.44, 0.4, sx * 0.34, 0.86, 0.0, 0, 0, sx * 0.12);
    }
    // Tabard strip (cloth with gold edge).
    part(this.body, G.box, m.cape, 0.3, 0.62, 0.05, 0, 0.82, 0.285, 0.08, 0, 0);
    part(this.body, G.box, m.gold, 0.36, 0.07, 0.06, 0, 0.52, 0.31, 0.08, 0, 0);

    // ---------- Torso ----------
    this.torso.position.set(0, 1.15, 0);
    part(this.torso, G.box, m.gold, 0.88, 0.76, 0.52, 0, 0.4, 0);
    part(this.torso, G.box, m.dark, 0.72, 0.2, 0.44, 0, 0.04, 0.01);
    part(this.torso, G.box, m.gold, 0.76, 0.6, 0.18, 0, 0.44, 0.27);
    part(this.torso, G.box, m.bronze, 0.84, 0.1, 0.58, 0, 0.72, 0);
    part(this.torso, G.box, m.gold, 0.5, 0.16, 0.5, 0, 0.8, 0.0);
    // Raised central chest ridge and trim.
    part(this.torso, G.box, m.bronze, 0.09, 0.56, 0.08, 0, 0.44, 0.36);
    part(this.torso, G.box, m.bronze, 0.72, 0.08, 0.1, 0, 0.17, 0.33);
    // Large raised emblem: cross for Mercenary / Priest, diamond rune for others.
    const emblem = new THREE.Group();
    emblem.position.set(0, 0.48, 0.375);
    this.torso.add(emblem);
    if (this.lineId === null || this.lineId === 'mercenary' || this.lineId === 'priest') {
      part(emblem, G.box, m.emblem, 0.15, 0.44, 0.09, 0, 0, 0);
      part(emblem, G.box, m.emblem, 0.36, 0.12, 0.09, 0, 0.05, 0);
      part(emblem, G.gem, m.gem, 0.07, 0.07, 0.07, 0, 0.05, 0.07);
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) part(emblem, G.sphere, m.bronze, 0.035, 0.035, 0.05, sx * 0.21, 0.05 + sy * 0.24, 0.01);
    } else {
      part(emblem, G.box, m.emblem, 0.24, 0.24, 0.09, 0, 0, 0, 0, 0, Math.PI / 4);
      part(emblem, G.gem, m.gem, 0.1, 0.1, 0.1, 0, 0, 0.05, 0, 0, Math.PI / 4);
      part(emblem, G.torus, m.bronze, 0.27, 0.27, 0.12, 0, 0, -0.02);
    }
    // Fur collar for the Mercenary and Archer lines.
    if (this.lineId === null || this.lineId === 'mercenary' || this.lineId === 'archer') {
      part(this.torso, G.torus, m.fur, 0.43, 0.26, 0.42, 0, 0.8, -0.02, Math.PI / 2, 0, 0);
    }
    // Neck.
    part(this.torso, G.cyl, m.skin, 0.1, 0.16, 0.1, 0, 0.88, 0);

    // ---------- Head, face, long white hair ----------
    this.head.position.set(0, 0.93, 0.02);
    this.torso.add(this.head);
    part(this.head, G.sphere, m.skin, 0.19, 0.225, 0.195, 0, 0.2, 0.02);
    part(this.head, G.box, m.skin, 0.14, 0.1, 0.12, 0, 0.09, 0.12);
    // Eyes and brow.
    for (const sx of [-1, 1]) {
      part(this.head, G.box, m.eye, 0.045, 0.024, 0.03, sx * 0.075, 0.225, 0.19);
      part(this.head, G.box, m.hair, 0.085, 0.025, 0.03, sx * 0.08, 0.265, 0.185, 0, 0, sx * 0.16);
    }
    // Hair cap.
    part(this.head, G.sphere, m.hair, 0.225, 0.215, 0.235, 0, 0.27, -0.035);
    part(this.head, G.box, m.hair, 0.35, 0.13, 0.14, 0, 0.34, 0.14, -0.15, 0, 0);
    // Long back locks.
    const locks: [number, number, number, number][] = [
      [0, 0.04, -0.2, 1.0], [-0.16, 0.02, -0.17, 0.82], [0.16, 0.02, -0.17, 0.82],
      [-0.08, 0.0, -0.2, 0.92], [0.08, 0.0, -0.2, 0.92], [-0.22, 0.05, -0.08, 0.62], [0.22, 0.05, -0.08, 0.62]
    ];
    for (const [lx, ly, lz, len] of locks) {
      cap(this.head, m.hair, 0.058, len, lx, ly - len * 0.36, lz, 0.16, 0, lx * 0.5);
    }
    // Gold circlet.
    part(this.head, G.torusThin, m.gold, 0.205, 0.16, 0.2, 0, 0.34, 0.0, Math.PI / 2, 0, 0);
    part(this.head, G.gem, m.gem, 0.035, 0.045, 0.04, 0, 0.36, 0.21);

    // Higher job tiers get a small halo and brighter trim.
    if (tier >= 1) {
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.022, 8, 36), m.emblem);
      halo.position.set(0, 0.58, -0.08);
      halo.rotation.x = Math.PI / 2;
      this.head.add(halo);
      this.halo = halo;
    }

    // ---------- Huge layered pauldrons ----------
    for (const sx of [-1, 1]) {
      const p = new THREE.Group();
      p.position.set(sx * 0.52, 0.72, 0);
      this.torso.add(p);
      part(p, G.sphere, m.gold, 0.34, 0.28, 0.4, sx * 0.14, 0.08, 0, 0, 0, sx * -0.15);
      part(p, G.box, m.gold, 0.3, 0.2, 0.48, sx * 0.22, -0.04, 0, 0, 0, sx * -0.18);
      part(p, G.box, m.bronze, 0.27, 0.12, 0.44, sx * 0.29, -0.16, 0.0, 0, 0, sx * -0.2);
      part(p, G.box, m.gold, 0.24, 0.1, 0.38, sx * 0.34, -0.26, 0, 0, 0, sx * -0.22);
      part(p, G.box, m.bronze, 0.07, 0.34, 0.42, sx * 0.43, -0.05, 0, 0, 0, sx * -0.2);
      // Raised crest fin and ornament.
      part(p, G.cone, m.gold, 0.09, 0.34, 0.2, sx * 0.1, 0.32, -0.02, 0.15, 0, sx * -0.35);
      part(p, G.sphere, m.gem, 0.07, 0.07, 0.07, sx * 0.2, 0.1, 0.36);
      part(p, G.box, m.emblem, 0.05, 0.2, 0.05, sx * 0.2, 0.1, 0.4);
    }

    // ---------- Arms ----------
    this.armL.position.set(-0.66, 0.68, 0.02);
    this.armR.position.set(0.66, 0.68, 0.02);
    this.torso.add(this.armL, this.armR);
    for (const [arm, fore, sx] of [[this.armL, this.foreL, -1], [this.armR, this.foreR, 1]] as [THREE.Group, THREE.Group, number][]) {
      cap(arm, m.dark, 0.16, 0.5, 0, -0.26, 0);
      part(arm, G.sphere, m.gold, 0.2, 0.17, 0.2, sx * 0.03, -0.02, 0);
      fore.position.set(0, -0.5, 0);
      arm.add(fore);
      part(fore, G.sphere, m.bronze, 0.16, 0.15, 0.16, 0, 0, 0.02);
      cap(fore, m.dark, 0.135, 0.44, 0, -0.22, 0);
      // Layered gauntlet.
      part(fore, G.box, m.gold, 0.26, 0.22, 0.28, 0, -0.3, 0.02);
      part(fore, G.box, m.bronze, 0.29, 0.09, 0.31, 0, -0.22, 0.02);
      part(fore, G.box, m.gold, 0.25, 0.16, 0.27, 0, -0.44, 0.03);
      part(fore, G.box, m.bronze, 0.3, 0.07, 0.3, 0, -0.38, 0.03);
      part(fore, G.sphere, m.leather, 0.13, 0.13, 0.14, 0, -0.55, 0.03);
      part(fore, G.cone, m.gold, 0.08, 0.22, 0.12, 0, -0.36, 0.22, Math.PI / 2.4, 0, 0);
    }

    // ---------- Legs: thigh, round knee plate, rectangular shin plate, heavy boot ----------
    for (const [leg, shin, sx] of [[this.legL, this.shinL, -1], [this.legR, this.shinR, 1]] as [THREE.Group, THREE.Group, number][]) {
      leg.position.set(sx * 0.23, 1.0, 0);
      this.body.add(leg);
      cap(leg, m.dark, 0.2, 0.52, 0, -0.26, 0);
      part(leg, G.box, m.gold, 0.26, 0.3, 0.26, sx * 0.03, -0.2, 0.09, 0.05, 0, 0);
      shin.position.set(0, -0.52, 0);
      leg.add(shin);
      part(shin, G.sphere, m.gold, 0.2, 0.2, 0.18, 0, 0, 0.15);
      part(shin, G.box, m.bronze, 0.24, 0.08, 0.12, 0, 0, 0.25);
      part(shin, G.box, m.dark, 0.21, 0.5, 0.22, 0, -0.3, 0);
      part(shin, G.box, m.gold, 0.25, 0.46, 0.1, 0, -0.3, 0.15);
      part(shin, G.box, m.bronze, 0.27, 0.08, 0.12, 0, -0.12, 0.15);
      part(shin, G.box, m.bronze, 0.27, 0.08, 0.12, 0, -0.47, 0.15);
      part(shin, G.box, m.gold, 0.3, 0.22, 0.46, 0, -0.6, 0.08);
      part(shin, G.box, m.bronze, 0.32, 0.08, 0.2, 0, -0.66, 0.24);
      part(shin, G.cone, m.gold, 0.07, 0.2, 0.1, sx * 0.17, -0.38, 0.08, 0, 0, sx * Math.PI / 2);
    }

    // ---------- Cape ----------
    this.cape.position.set(0, 0.86, -0.3);
    part(this.cape, G.box, m.cape, 0.78, 1.24, 0.05, 0, -0.62, 0);
    part(this.cape, G.box, m.gold, 0.82, 0.09, 0.07, 0, -1.24, 0);
    part(this.cape, G.box, m.emblem, 0.16, 0.5, 0.03, 0, -0.55, -0.035);

    // ---------- Weapons ----------
    const wgroup = new THREE.Group();
    if (weapon === 'greatsword') {
      part(wgroup, G.cyl, m.leather, 0.065, 0.62, 0.065, 0, 0, 0);
      part(wgroup, G.sphere, m.gold, 0.115, 0.115, 0.115, 0, -0.36, 0);
      part(wgroup, G.gem, m.gem, 0.055, 0.055, 0.055, 0, -0.36, 0.1);
      part(wgroup, G.box, m.gold, 0.3, 0.18, 0.22, 0, 0.34, 0);
      part(wgroup, G.box, m.bronze, 0.62, 0.12, 0.16, -0.34, 0.36, 0, 0, 0, 0.12);
      part(wgroup, G.box, m.bronze, 0.62, 0.12, 0.16, 0.34, 0.36, 0, 0, 0, -0.12);
      part(wgroup, G.sphere, m.gold, 0.11, 0.11, 0.11, -0.66, 0.4, 0);
      part(wgroup, G.sphere, m.gold, 0.11, 0.11, 0.11, 0.66, 0.4, 0);
      part(wgroup, G.box, m.gold, 0.12, 0.46, 0.2, -0.5, 0.32, 0, 0, 0, 0.9);
      part(wgroup, G.box, m.gold, 0.12, 0.46, 0.2, 0.5, 0.32, 0, 0, 0, -0.9);
      const blade = part(wgroup, getBladeGeo(), m.blade, 1, 1, 1, 0, 0.42, 0);
      blade.castShadow = true;
      part(wgroup, G.box, m.bladeCore, 0.05, 1.7, 0.13, 0, 1.42, 0);
      part(wgroup, G.gem, m.gem, 0.075, 0.16, 0.065, 0, 0.5, 0);
    } else if (weapon === 'bow') {
      // Curved gold-bronze bow with glowing green string.
      const arc = Math.PI * 1.15;
      const bowGeo = new THREE.TorusGeometry(0.72, 0.055, 8, 30, arc);
      bowGeo.rotateZ(-arc / 2);
      part(wgroup, bowGeo, m.gold, 1, 1, 1, -0.55, 0, 0, 0, 0, 0);
      part(wgroup, G.cyl, m.leather, 0.05, 0.36, 0.05, 0.16, 0, 0);
      part(wgroup, G.sphere, m.gem, 0.085, 0.085, 0.085, 0.17, 0, 0.02);
      const tipY = Math.sin(arc / 2) * 0.72;
      const tipX = -0.55 + Math.cos(arc / 2) * 0.72;
      part(wgroup, G.cyl, m.bladeCore, 0.012, tipY * 2, 0.012, tipX, 0, 0);
      part(wgroup, G.box, m.gold, 0.22, 0.05, 0.06, 0.3, 0.03, 0);
    } else {
      // Staff, scepter, or orb: long gold haft and a floating glowing gem.
      const isOrb = weapon === 'orb';
      const isScepter = weapon === 'scepter';
      const len = isScepter ? 1.5 : 2.2;
      part(wgroup, G.cyl, m.dark, 0.045, len, 0.045, 0, len * 0.28, 0);
      for (let i = 0; i < 4; i++) part(wgroup, G.torusThin, m.bronze, 0.06, 0.06, 0.08, 0, -0.15 + i * (len * 0.2), 0, Math.PI / 2, 0, 0);
      part(wgroup, G.sphere, m.gold, 0.09, 0.09, 0.09, 0, -0.25, 0);
      const top = len * 0.78;
      part(wgroup, G.torus, m.gold, 0.25, 0.25, 0.3, 0, top + 0.22, 0);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        part(wgroup, G.cone, m.gold, 0.065, 0.42, 0.065, Math.cos(a) * 0.22, top + 0.36, Math.sin(a) * 0.22, 0.25 * Math.sin(a), 0, -0.25 * Math.cos(a));
      }
      part(wgroup, G.gem, m.blade, isOrb ? 0.27 : 0.21, isOrb ? 0.27 : 0.21, isOrb ? 0.27 : 0.21, 0, top + 0.24, 0);
      part(wgroup, G.sphere, m.bladeCore, 0.09, 0.09, 0.09, 0, top + 0.24, 0.18);
    }
    this.weapon = wgroup;
    this.foreR.add(wgroup);
    wgroup.position.set(0.02, -0.56, 0.06);
    wgroup.rotation.set(this.ranged ? -1.05 : 2.95, 0, 0);

    // ---------- Shield (round, gold rim, dark center, glowing red gem) ----------
    if (weapon === 'greatsword' || weapon === 'scepter') {
      const sh = new THREE.Group();
      const radius = weapon === 'scepter' ? 0.46 : 0.66;
      part(sh, G.cyl, m.gold, radius, 0.12, radius, 0, 0, 0, Math.PI / 2, 0, 0);
      part(sh, G.torus, m.bronze, radius * 0.98, radius * 0.98, 0.95, 0, 0, 0.03);
      part(sh, G.cyl, m.dark, radius * 0.78, 0.14, radius * 0.78, 0, 0, 0.01, Math.PI / 2, 0, 0);
      part(sh, G.torus, m.gold, radius * 0.34, radius * 0.34, 1.0, 0, 0, 0.11);
      part(sh, G.cyl, m.gold, radius * 0.18, 0.08, radius * 0.18, 0, 0, 0.1, Math.PI / 2, 0, 0);
      part(sh, G.sphere, m.gem, radius * 0.24, radius * 0.24, radius * 0.18, 0, 0, 0.17);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        part(sh, G.cone, m.gold, radius * 0.07, radius * 0.2, radius * 0.07, Math.cos(a) * radius * 0.58, Math.sin(a) * radius * 0.58, 0.12, 0, 0, a - Math.PI / 2);
      }
      this.foreL.add(sh);
      sh.position.set(-0.02, -0.44, 0.24);
      sh.rotation.set(Math.PI / 2 + 0.15, -0.15, 0.2);
      this.shield = sh;
    }

    // ---------- Celestial +10 aura / faint fashion sparkles ----------
    this.aura.position.set(0, 0.04, 0);
    this.root.add(this.aura);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffe6a0, transparent: true, opacity: 0.62, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    this.auraRing = new THREE.Mesh(new THREE.RingGeometry(0.72, 0.92, 40), ringMat);
    this.auraRing.rotation.x = -Math.PI / 2;
    this.aura.add(this.auraRing);
    const glowMat = new THREE.SpriteMaterial({ map: (m.emblem as THREE.MeshStandardMaterial).emissiveMap ?? undefined, color: 0xffe6a0, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false });
    // Use the shared glow texture for the sprite.
    import('../core/textures').then(({ getTextures }) => { glowMat.map = getTextures().glow; glowMat.needsUpdate = true; });
    this.auraGlow = new THREE.Sprite(glowMat);
    this.auraGlow.scale.set(3.8, 3.8, 1);
    this.auraGlow.position.set(0, 1.2, 0);
    this.aura.add(this.auraGlow);
    this.aura.visible = false;

    // Base pose.
    this.armL.rotation.set(-0.55, 0.05, 0.22);
    this.foreL.rotation.set(-0.5, 0, 0.12);
    this.armR.rotation.set(-0.22, 0, -0.14);
    this.foreR.rotation.set(-0.25, 0, 0);
    this.root.scale.setScalar(1.0);
  }

  setWeaponGlow(plus: number, celestial: boolean): void {
    this.weaponPlus = plus;
    this.celestial = celestial;
    this.mats.blade.emissiveIntensity = Math.min(2.4, this.baseBladeEmissive + plus * 0.14);
    this.aura.visible = celestial;
  }

  update(dt: number, time: number, anim: RigAnim): void {
    this.moonwalkT += dt;
    const run = anim.state === 'run' ? Math.min(1, anim.move) : 0;
    const idle = Math.sin(time * 2.1) * 0.022;
    const bob = run > 0 ? Math.abs(Math.sin(time * 9.5)) * 0.065 * run + idle * 0.4 : idle;
    this.body.position.y = bob;
    this.torso.rotation.x = run * 0.12;
    this.torso.rotation.y = 0;

    const swing = Math.sin(time * 10.5) * 0.78 * run;
    this.legL.rotation.x = swing;
    this.legR.rotation.x = -swing;
    this.shinL.rotation.x = Math.max(0, -swing) * 0.95 + run * 0.12;
    this.shinR.rotation.x = Math.max(0, swing) * 0.95 + run * 0.12;

    // Left arm holds the shield (or is free for bow/orb).
    this.armL.rotation.x = -0.55 + Math.sin(time * 10.5) * 0.2 * run;
    this.armL.rotation.z = 0.22;
    this.foreL.rotation.x = -0.5;
    // Right arm carries the weapon.
    let rx = -0.22 - Math.sin(time * 10.5) * 0.28 * run;
    let rz = -0.14;
    let sy = 0;

    if (anim.attack >= 0) {
      const p = anim.attack;
      if (!this.ranged) {
        if (p < 0.3) { const k = p / 0.3; rx = -0.22 + (-2.45 + 0.22) * k; }
        else if (p < 0.62) { const k = (p - 0.3) / 0.32; rx = -2.45 + (0.85 + 2.45) * k; }
        else { const k = (p - 0.62) / 0.38; rx = 0.85 + (-0.22 - 0.85) * k; }
        rz = -0.14 - Math.sin(p * Math.PI) * 0.5;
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
      this.foreR.rotation.x = -0.25;
    }
    this.armR.rotation.x = rx;
    this.armR.rotation.z = rz;
    this.torso.rotation.y = sy;
    this.cape.rotation.x = 0.1 + run * 0.28 + Math.sin(time * 3.2) * 0.045;
    this.cape.rotation.z = Math.sin(time * 2.4) * 0.035 + run * Math.sin(time * 10.5) * 0.06;
    if (this.halo) this.halo.rotation.z += dt * 0.8;

    if (this.aura.visible) {
      const pulse = 0.5 + Math.sin(time * 3.2) * 0.12;
      const rm = this.auraRing.material as THREE.MeshBasicMaterial;
      rm.opacity = 0.45 + pulse * 0.25;
      this.auraRing.rotation.z += dt * 0.9;
      this.auraRing.scale.setScalar(0.9 + Math.sin(time * 2.2) * 0.08);
      const gm = this.auraGlow.material as THREE.SpriteMaterial;
      gm.opacity = 0.22 + pulse * 0.16;
      this.auraGlow.scale.setScalar(3.4 + Math.sin(time * 2.6) * 0.35);
    }
  }

  dispose(): void {
    this.root.removeFromParent();
  }
}
