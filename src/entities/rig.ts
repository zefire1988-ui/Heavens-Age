// Hero rig: high-detail procedural Nordic plate hero. The Mercenary line follows the reference look:
// forged gold plate with bronze trim, layered pauldrons, cross emblem, white hair, huge ornate greatsword
// and a big round shield with a glowing red gem. Proportions are 7.5 heads tall with a sculpted face,
// real hands with fingers, layered hair cards and PBR maps. Parts are merged per material to keep draw calls low.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getArmorMats, type ArmorMats } from '../core/materials';
import { getTextures } from '../core/textures';
import type { FashionDef } from '../../shared/fashion';

// ---------------------------------------------------------------- geometry helpers
const gauss = (x: number, c: number, s: number): number => Math.exp(-((x - c) / s) * ((x - c) / s));

const sphereGeo = (() => { const m = new Map<string, THREE.BufferGeometry>(); return (ws = 18, hs = 12) => { const k = `${ws}_${hs}`; let g = m.get(k); if (!g) { g = new THREE.SphereGeometry(1, ws, hs); m.set(k, g); } return g; }; })();
const cylGeo = (() => { const m = new Map<string, THREE.BufferGeometry>(); return (rt: number, rb: number, h: number, seg = 18, open = false) => { const k = `${rt}_${rb}_${h}_${seg}_${open}`; let g = m.get(k); if (!g) { g = new THREE.CylinderGeometry(rt, rb, h, seg, 1, open); m.set(k, g); } return g; }; })();
const torGeo = (() => { const m = new Map<string, THREE.BufferGeometry>(); return (r: number, t: number, seg = 28, tube = 10) => { const k = `${r}_${t}_${seg}_${tube}`; let g = m.get(k); if (!g) { g = new THREE.TorusGeometry(r, t, tube, seg); m.set(k, g); } return g; }; })();
const coneGeo = (() => { const m = new Map<string, THREE.BufferGeometry>(); return (r: number, h: number, seg = 14) => { const k = `${r}_${h}_${seg}`; let g = m.get(k); if (!g) { g = new THREE.ConeGeometry(r, h, seg); m.set(k, g); } return g; }; })();
const capGeo = (() => { const m = new Map<string, THREE.BufferGeometry>(); return (r: number, len: number, seg = 10) => { const k = `${r}_${len}_${seg}`; let g = m.get(k); if (!g) { g = new THREE.CapsuleGeometry(r, len, 4, seg); m.set(k, g); } return g; }; })();
const octGeo = new THREE.OctahedronGeometry(1, 0);
const rboxGeo = (() => { const m = new Map<string, THREE.BufferGeometry>(); return (w: number, h: number, d: number, r = 0.02) => { const k = `${w}_${h}_${d}_${r}`; let g = m.get(k); if (!g) { g = new RoundedBoxGeometry(w, h, d, 2, Math.max(0.002, Math.min(r, Math.min(w, h, d) * 0.45))); m.set(k, g); } return g; }; })();

/** Collects parts per material and merges them into one mesh per material. */
class Bin {
  private items: { g: THREE.BufferGeometry; m: THREE.Material }[] = [];
  add(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): void {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    const mtx = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
    g.applyMatrix4(mtx);
    this.items.push({ g, m: mat });
  }
  build(parent: THREE.Object3D, cast = true): void {
    const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
    for (const it of this.items) { let a = byMat.get(it.m); if (!a) { a = []; byMat.set(it.m, a); } a.push(it.g); }
    for (const [mat, list] of byMat) {
      const merged = list.length === 1 ? list[0] : mergeGeometries(list, false);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = cast; mesh.receiveShadow = true;
      parent.add(mesh);
    }
    this.items.length = 0;
  }
}

// ---------------------------------------------------------------- sculpted head
// Unit head built on an ellipsoid, then displaced: brow ridge, eye sockets, cheekbones, nose, lips, chin and jaw.
function makeHeadGeo(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 56, 40);
  const pos = g.attributes.position;
  const rx = 0.176, ry = 0.208, rz = 0.19;
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    n.fromBufferAttribute(pos, i);
    const len = Math.hypot(n.x / rx, n.y / ry, n.z / rz) || 1;
    let x = n.x / len, y = n.y / len, z = n.z / len;
    const nx = n.x, ny = n.y, nz = n.z;
    const fy = Math.max(0, Math.min(1, (nz - 0.05) / 0.45));
    // Skull: slightly flatter back, rounded crown.
    if (nz < -0.2) z += 0.012;
    // Brow ridge and forehead.
    z += fy * 0.014 * gauss(ny, 0.30, 0.13) * gauss(nx, 0, 0.62);
    z -= fy * 0.004 * gauss(ny, 0.52, 0.14);
    // Eye sockets.
    for (const s of [-1, 1]) {
      z -= fy * 0.017 * gauss(nx, s * 0.37, 0.14) * gauss(ny, 0.16, 0.10);
      // Cheekbones.
      const w = fy * gauss(nx, s * 0.56, 0.15) * gauss(ny, -0.14, 0.13);
      z += 0.011 * w; x += s * 0.006 * w;
      // Hollow under the cheekbone.
      z -= fy * 0.004 * gauss(nx, s * 0.42, 0.12) * gauss(ny, -0.42, 0.12);
      // Temple.
      x -= s * 0.006 * gauss(ny, 0.2, 0.16) * gauss(nx, s * 0.82, 0.14) * Math.max(0, nz + 0.2);
      // Nose wings and mouth corners.
      z += fy * 0.020 * gauss(nx, s * 0.16, 0.07) * gauss(ny, -0.29, 0.06);
      z -= fy * 0.006 * gauss(nx, s * 0.42, 0.08) * gauss(ny, -0.52, 0.05);
    }
    // Nose: bridge, tip, philtrum.
    const nxw = gauss(nx, 0, 0.11);
    z += fy * nxw * (0.016 * gauss(ny, 0.12, 0.11) + 0.030 * gauss(ny, -0.10, 0.09) + 0.040 * gauss(ny, -0.22, 0.075));
    z -= fy * 0.006 * gauss(nx, 0, 0.05) * gauss(ny, -0.33, 0.03);
    // Lips and mouth line.
    z += fy * 0.012 * gauss(nx, 0, 0.22) * gauss(ny, -0.44, 0.045);
    z += fy * 0.015 * gauss(nx, 0, 0.20) * gauss(ny, -0.57, 0.055);
    z -= fy * 0.006 * gauss(nx, 0, 0.30) * gauss(ny, -0.50, 0.022);
    // Chin.
    z += fy * 0.016 * gauss(nx, 0, 0.22) * gauss(ny, -0.82, 0.11);
    // Jaw: narrow the lower face, keep the jaw corners, give the chin more width.
    const low = Math.max(0, Math.min(1, (-ny - 0.15) / 0.8));
    x *= 1 - 0.22 * low * low;
    for (const s of [-1, 1]) x += s * 0.013 * gauss(ny, -0.62, 0.14) * gauss(Math.abs(nx), 0.55, 0.25) * Math.max(0, nz + 0.3);
    if (ny < -0.9) y += 0.008;
    pos.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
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

function makeBladeGeo(): THREE.ExtrudeGeometry {
  const sh = new THREE.Shape();
  sh.moveTo(-0.105, 0); sh.lineTo(0.105, 0); sh.lineTo(0.095, 1.7); sh.lineTo(0, 2.18); sh.lineTo(-0.095, 1.7); sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.024, bevelSize: 0.022, bevelSegments: 2, curveSegments: 4 });
  g.translate(0, 0, -0.025);
  g.computeVertexNormals();
  return g;
}
let bladeGeo: THREE.ExtrudeGeometry | null = null;
let lashMat: THREE.MeshStandardMaterial | null = null;
function getLashMat(): THREE.MeshStandardMaterial {
  if (!lashMat) lashMat = new THREE.MeshStandardMaterial({ color: 0x2b221e, roughness: 0.65, metalness: 0.0 });
  return lashMat;
}

function lipGeo(upper: boolean): THREE.ExtrudeGeometry {
  const sh = new THREE.Shape();
  if (upper) {
    sh.moveTo(-0.046, -0.006); sh.quadraticCurveTo(-0.024, 0.009, 0, 0.003); sh.quadraticCurveTo(0.024, 0.009, 0.046, -0.006);
    sh.quadraticCurveTo(0.022, -0.015, 0, -0.016); sh.quadraticCurveTo(-0.022, -0.015, -0.046, -0.006);
  } else {
    sh.moveTo(-0.042, 0); sh.quadraticCurveTo(0, 0.012, 0.042, 0); sh.quadraticCurveTo(0.03, -0.024, 0, -0.026); sh.quadraticCurveTo(-0.03, -0.024, -0.042, 0);
  }
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.004, bevelSegments: 2, curveSegments: 6 });
  g.translate(0, 0, -0.004);
  g.computeVertexNormals();
  return g;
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

  private lids: { mesh: THREE.Mesh; baseY: number }[] = [];
  private hairBack = new THREE.Group();
  private hairFront = new THREE.Group();
  private tabard = new THREE.Group();
  private capeMesh: THREE.Mesh | null = null;
  private capeBase: Float32Array | null = null;
  private blinkT = 2.2;
  private blink = 0;
  private torsoBaseY = 1.28;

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

    // ============================================================ PELVIS, BELT, TASSETS
    const pel = new Bin();
    // Gambeson hips under the belt.
    pel.add(sphereGeo(20, 14), m.leather, 0, 1.11, 0, 0, 0, 0, 0.19, 0.15, 0.15);
    pel.add(sphereGeo(18, 12), m.dark, 0, 1.2, 0, 0, 0, 0, 0.178, 0.1, 0.145);
    // Wide leather belt with a gold buckle, bronze rivets and keeper loops.
    pel.add(cylGeo(0.186, 0.19, 0.085, 28, true), m.leather, 0, 1.245, 0, 0, 0, 0, 1, 1, 0.82);
    pel.add(cylGeo(0.192, 0.192, 0.014, 28, true), m.bronze, 0, 1.286, 0, 0, 0, 0, 1, 1, 0.82);
    pel.add(cylGeo(0.192, 0.192, 0.014, 28, true), m.bronze, 0, 1.204, 0, 0, 0, 0, 1, 1, 0.82);
    pel.add(rboxGeo(0.082, 0.085, 0.03, 0.012), m.gold, 0, 1.245, 0.158);
    pel.add(rboxGeo(0.05, 0.052, 0.036, 0.008), m.bronze, 0, 1.245, 0.162);
    pel.add(octGeo, m.gem, 0.01, 1.245, 0.172, 0, 0, 0, 0.022, 0.026, 0.016);
    for (let i = 0; i < 12; i++) {
      const a = -1.05 + (i / 11) * 2.1;
      pel.add(sphereGeo(8, 6), m.bronze, Math.sin(a) * 0.163, 1.245, Math.cos(a) * 0.152, 0, 0, 0, 0.011);
    }
    for (const sx of [-1, 1]) {
      pel.add(rboxGeo(0.03, 0.1, 0.014, 0.006), m.gold, sx * 0.115, 1.245, 0.143, 0, sx * 0.62, 0);
    }
    // Tassets: layered hip plates, beveled, with bronze edge strips and rivets.
    for (const sx of [-1, 1]) {
      pel.add(rboxGeo(0.17, 0.25, 0.035, 0.014), m.gold, sx * 0.115, 1.07, 0.138, 0.14, 0, sx * 0.13);
      pel.add(rboxGeo(0.175, 0.045, 0.04, 0.012), m.bronze, sx * 0.13, 0.95, 0.158, 0.14, 0, sx * 0.13);
      pel.add(rboxGeo(0.15, 0.035, 0.04, 0.012), m.bronze, sx * 0.108, 1.185, 0.118, 0.14, 0, sx * 0.13);
      pel.add(sphereGeo(8, 6), m.bronze, sx * 0.074, 1.175, 0.132, 0, 0, 0, 0.012);
      pel.add(sphereGeo(8, 6), m.bronze, sx * 0.158, 1.17, 0.1, 0, 0, 0, 0.012);
      // Side tasset.
      pel.add(rboxGeo(0.15, 0.23, 0.04, 0.014), m.gold, sx * 0.205, 1.07, 0.005, 0, sx * 1.57, sx * 0.08);
      pel.add(rboxGeo(0.155, 0.04, 0.045, 0.012), m.bronze, sx * 0.213, 0.955, 0.005, 0, sx * 1.57, sx * 0.08);
      // Rear plate.
      pel.add(rboxGeo(0.19, 0.22, 0.035, 0.014), m.dark, sx * 0.11, 1.08, -0.14, -0.12, 0, sx * 0.1);
    }
    pel.build(this.body);

    // ============================================================ TORSO
    this.torso.position.set(0, this.torsoBaseY, 0);
    const t = new Bin();
    // Padded gambeson under the plate.
    t.add(sphereGeo(22, 16), m.dark, 0, 0.2, 0, 0, 0, 0, 0.185, 0.24, 0.135);
    t.add(sphereGeo(20, 14), m.dark, 0, 0.52, -0.01, 0, 0, 0, 0.2, 0.2, 0.14);
    // Breastplate: sculpted cuirass with raised pectoral swell and a central keel.
    t.add(sphereGeo(32, 24), m.gold, 0, 0.44, 0.02, 0, 0, 0, 0.235, 0.24, 0.175);
    for (const sx of [-1, 1]) t.add(sphereGeo(20, 14), m.gold, sx * 0.085, 0.5, 0.135, 0.12, 0, sx * -0.12, 0.1, 0.08, 0.066);
    t.add(sphereGeo(24, 18), m.gold, 0, 0.24, 0.03, 0, 0, 0, 0.2, 0.15, 0.176);
    // Keel ridge and bronze trim bands.
    t.add(rboxGeo(0.022, 0.3, 0.03, 0.01), m.bronze, 0, 0.47, 0.203, -0.06, 0, 0);
    t.add(rboxGeo(0.36, 0.03, 0.025, 0.01), m.bronze, 0, 0.285, 0.19, 0.1, 0, 0);
    t.add(rboxGeo(0.3, 0.024, 0.022, 0.008), m.bronze, 0, 0.635, 0.14, -0.25, 0, 0);
    // Fauld: three overlapping lames around the waist.
    for (let i = 0; i < 3; i++) {
      t.add(cylGeo(0.198 + i * 0.012, 0.208 + i * 0.012, 0.058, 30, true), m.gold, 0, 0.115 - i * 0.062, 0.005, 0, 0, 0, 1, 1, 0.8);
      t.add(cylGeo(0.2 + i * 0.012, 0.2 + i * 0.012, 0.012, 30, true), m.bronze, 0, 0.084 - i * 0.062, 0.005, 0, 0, 0, 1, 1, 0.8);
    }
    // Backplate and spine ridge.
    t.add(sphereGeo(24, 18), m.gold, 0, 0.43, -0.07, 0, 0, 0, 0.205, 0.24, 0.155);
    t.add(rboxGeo(0.035, 0.36, 0.03, 0.01), m.bronze, 0, 0.42, -0.2);
    // Side leaves and buckles.
    for (const sx of [-1, 1]) {
      t.add(rboxGeo(0.035, 0.2, 0.16, 0.012), m.dark, sx * 0.2, 0.36, 0, 0, 0, sx * 0.05);
      t.add(rboxGeo(0.045, 0.055, 0.04, 0.01), m.bronze, sx * 0.115, 0.63, 0.128, -0.3, 0, sx * 0.5);
    }
    // Cross emblem with gem and rivets.
    t.add(rboxGeo(0.05, 0.25, 0.026, 0.01), m.emblem, 0, 0.47, 0.213, -0.05, 0, 0);
    t.add(rboxGeo(0.185, 0.042, 0.026, 0.01), m.emblem, 0, 0.515, 0.212, -0.05, 0, 0);
    t.add(octGeo, m.gem, 0, 0.515, 0.232, 0, 0, 0, 0.034, 0.04, 0.03);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) t.add(sphereGeo(8, 6), m.bronze, sx * 0.1, 0.515 + sy * 0.115, 0.213, 0, 0, 0, 0.012);
    // Gorget and neck.
    t.add(cylGeo(0.12, 0.145, 0.11, 24, true), m.gold, 0, 0.755, 0.005);
    t.add(torGeo(0.123, 0.018, 24, 8), m.bronze, 0, 0.805, 0.005, Math.PI / 2, 0, 0);
    t.add(torGeo(0.145, 0.014, 24, 8), m.bronze, 0, 0.705, 0.005, Math.PI / 2, 0, 0);
    t.add(cylGeo(0.068, 0.078, 0.2, 18), m.skin, 0, 0.82, 0.004);
    // Fur mantle across the back of the shoulders (kept low so it never reads as a beard).
    t.add(torGeo(0.23, 0.05, 32, 10), m.fur, 0, 0.675, -0.075, Math.PI / 2, 0, 0.04, 1.28, 0.72, 0.95);
    t.add(torGeo(0.2, 0.038, 28, 8), m.fur, 0, 0.7, -0.12, Math.PI / 2, 0, -0.05, 1.3, 0.7, 0.9);

    // Layered pauldrons: dome, two lames, crest fin, gem and rivets.
    for (const sx of [-1, 1]) {
      const px = sx * 0.35, py = 0.63;
      t.add(sphereGeo(28, 20), m.gold, px + sx * 0.075, py + 0.065, 0.0, 0.1, 0, sx * -0.32, 0.15, 0.125, 0.175);
      t.add(sphereGeo(24, 16), m.gold, px + sx * 0.155, py - 0.01, 0.0, 0.08, 0, sx * -0.42, 0.14, 0.105, 0.168);
      t.add(rboxGeo(0.13, 0.085, 0.3, 0.03), m.bronze, px + sx * 0.215, py - 0.09, 0.0, 0, 0, sx * -0.5);
      t.add(rboxGeo(0.1, 0.07, 0.27, 0.026), m.gold, px + sx * 0.26, py - 0.155, 0.0, 0, 0, sx * -0.56);
      // Bronze edge bands.
      t.add(torGeo(0.145, 0.012, 22, 8), m.bronze, px + sx * 0.16, py - 0.05, 0.0, 0.1, 0, sx * -0.42, 1, 0.78, 1.15);
      // Crest fin and ridge.
      t.add(rboxGeo(0.036, 0.2, 0.22, 0.014), m.gold, px + sx * 0.095, py + 0.2, 0.0, 0, 0, sx * -0.38);
      t.add(rboxGeo(0.026, 0.1, 0.26, 0.01), m.bronze, px + sx * 0.06, py + 0.235, -0.01, 0, 0, sx * -0.2);
      // Front ornament with gem.
      t.add(rboxGeo(0.07, 0.07, 0.028, 0.012), m.emblem, px + sx * 0.16, py + 0.045, 0.165, 0.15, 0, sx * -0.4);
      t.add(octGeo, m.gem, px + sx * 0.165, py + 0.05, 0.185, 0, 0, 0, 0.03, 0.036, 0.026);
      // Rivets along the lames.
      for (let i = 0; i < 4; i++) {
        t.add(sphereGeo(8, 6), m.bronze, px + sx * (0.11 + i * 0.052), py + 0.02 - i * 0.055, 0.138 - i * 0.006, 0, 0, 0, 0.011);
      }
      for (let i = 0; i < 3; i++) t.add(sphereGeo(8, 6), m.bronze, px + sx * (0.13 + i * 0.06), py + 0.05 - i * 0.02, -0.155 + i * 0.01, 0, 0, 0, 0.011);
    }
    t.build(this.torso);

    // ============================================================ HEAD (scaled: 7.5-head heroic proportion)
    this.head.position.set(0, 0.92, 0.012);
    this.torso.add(this.head);
    const headCore = new THREE.Group();
    headCore.position.set(0, 0.07, 0.0);
    headCore.scale.setScalar(0.72);
    this.head.add(headCore);
    const h = new Bin();
    h.add(makeHeadGeo(), m.skin, 0, 0, 0);
    // Ears with inner bowl.
    for (const sx of [-1, 1]) {
      h.add(sphereGeo(14, 10), m.skin, sx * 0.17, 0.022, -0.015, 0, sx * 0.35, sx * 0.1, 0.016, 0.05, 0.032);
      h.add(sphereGeo(10, 8), m.lip, sx * 0.175, 0.019, -0.004, 0, sx * 0.35, 0, 0.008, 0.03, 0.017);
    }
    // Lower eyelids (upper ones are separate so they can blink).
    for (const sx of [-1, 1]) {
      h.add(new THREE.SphereGeometry(0.0345, 18, 8, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5), m.skin, sx * 0.065, 0.031, 0.131, 0.1, 0, 0, 1.06, 0.6, 1.02);
      // Sclera and iris.
      h.add(sphereGeo(20, 14), m.eyeWhite, sx * 0.065, 0.036, 0.132, 0, 0, 0, 0.031, 0.031, 0.03);
      h.add(new THREE.CircleGeometry(0.019, 28), m.iris, sx * 0.065, 0.036, 0.1632);
      // Upper lash line: a thin dark arc over the eye that gives the lid a readable edge.
      const lash = new THREE.TorusGeometry(0.0318, 0.002, 5, 16, Math.PI * 0.95);
      h.add(lash, getLashMat(), sx * 0.065, 0.034, 0.1595, 0.1, 0, 0.03);
      // Brows: two solid, slightly arched strips per side (inner low, outer high).
      h.add(rboxGeo(0.038, 0.0068, 0.009, 0.003), m.brow, sx * 0.038, 0.075, 0.179, -0.12, sx * -0.22, sx * 0.04);
      h.add(rboxGeo(0.04, 0.0052, 0.009, 0.0028), m.brow, sx * 0.082, 0.081, 0.166, -0.12, sx * -0.44, sx * 0.2);
    }
    // Lips.
    h.add(lipGeo(true), m.lip, 0, -0.094, 0.173, -0.12, 0, 0, 0.84);
    h.add(lipGeo(false), m.lip, 0, -0.118, 0.169, 0.06, 0, 0, 0.84);
    h.build(headCore);

    // Blinking upper eyelids.
    for (const sx of [-1, 1]) {
      const geo = new THREE.SphereGeometry(0.0345, 18, 8, 0, Math.PI * 2, 0, Math.PI * 0.5);
      const lid = new THREE.Mesh(geo, m.skin);
      lid.position.set(sx * 0.065, 0.062, 0.131);
      lid.scale.set(1.06, 0.86, 1.02);
      lid.rotation.x = 0.16;
      lid.castShadow = false;
      headCore.add(lid);
      this.lids.push({ mesh: lid, baseY: 0.062 });
    }

    // ---------- Hair: solid cap + layered alpha strand cards
    const hairRoot = new THREE.Group();
    hairRoot.position.set(0, 0.07, 0.0);
    hairRoot.scale.setScalar(0.72);
    this.head.add(hairRoot);
    const hb = new Bin();
    // Top cap with a swept-back hairline.
    hb.add(new THREE.SphereGeometry(1, 36, 24, 0, Math.PI * 2, 0, Math.PI * 0.64), m.hair, 0, 0.1, -0.018, -0.55, 0, 0, 0.186, 0.194, 0.2);
    // Nape volume behind the skull.
    hb.add(sphereGeo(24, 18), m.hair, 0, -0.055, -0.088, 0.25, 0, 0, 0.16, 0.17, 0.125);
    hb.build(hairRoot);

    this.hairBack.position.set(0, 0.1, -0.02);
    hairRoot.add(this.hairBack);
    const cards: THREE.BufferGeometry[] = [];
    // Long back locks: two layers around the back arc.
    const backA = [2.08, 2.32, 2.56, 2.8, 3.05, 3.3, 3.54, 3.78, 4.02, 4.2];
    for (let i = 0; i < backA.length; i++) {
      const a = backA[i];
      const len = 0.62 + Math.sin(i * 1.7) * 0.07 + (i < 3 || i > 6 ? 0.05 : 0);
      const g = lock(0.12 + (i % 2) * 0.025, len, 0.05 + (i % 3) * 0.012, 0.4).clone();
      g.applyMatrix4(new THREE.Matrix4().compose(
        new THREE.Vector3(Math.sin(a) * 0.148, 0.115, Math.cos(a) * 0.155),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.1, a, 0)),
        new THREE.Vector3(1, 1, 1)));
      cards.push(g);
    }
    for (let i = 0; i < 7; i++) {
      const a = 2.28 + (i / 6) * 1.72;
      const g = lock(0.095, 0.46 + (i % 2) * 0.07, 0.04, 0.45).clone();
      g.applyMatrix4(new THREE.Matrix4().compose(
        new THREE.Vector3(Math.sin(a) * 0.168, 0.14, Math.cos(a) * 0.172),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.16, a, 0)),
        new THREE.Vector3(1, 1, 1)));
      cards.push(g);
    }
    const backMesh = new THREE.Mesh(mergeGeometries(cards, false)!, m.hairCard);
    backMesh.castShadow = false; backMesh.receiveShadow = true;
    this.hairBack.add(backMesh);
    // Combed strands laid over the crown from the hairline back to the top.
    const topCards: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 9; i++) {
      const u = (i - 4) / 4;
      const x = u * 0.135;
      const y = 0.112 - u * u * 0.028;
      const z = 0.168 - u * u * 0.075;
      topCards.push(lock(0.07, 0.31, 0.1, 0.3).clone().applyMatrix4(new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(2.32, 0, -u * 1.15)),
        new THREE.Vector3(1, 1, 1))));
      topCards.push(lock(0.06, 0.2, 0.07, 0.4).clone().applyMatrix4(new THREE.Matrix4().compose(
        new THREE.Vector3(x * 0.8, 0.12, z + 0.012),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(2.42, 0, -u * 1.3)),
        new THREE.Vector3(1, 1, 1))));
    }
    const topMesh = new THREE.Mesh(mergeGeometries(topCards, false)!, m.hairCard);
    topMesh.castShadow = false; topMesh.receiveShadow = true;
    this.hairBack.add(topMesh);

    // Side locks and swept crown strands framing the face.
    this.hairFront.position.copy(hairRoot.position);
    this.hairFront.scale.copy(hairRoot.scale);
    this.head.add(this.hairFront);
    const front: THREE.BufferGeometry[] = [];
    for (const sx of [-1, 1]) {
      front.push(lock(0.085, 0.47, 0.05, 0.5).clone().applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(sx * 0.142, 0.13, 0.045), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.06, sx * 1.2, sx * 0.06)), new THREE.Vector3(1, 1, 1))));
      front.push(lock(0.065, 0.33, 0.035, 0.55).clone().applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(sx * 0.128, 0.14, 0.085), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.08, sx * 0.92, sx * 0.1)), new THREE.Vector3(1, 1, 1))));
      // Swept crown strands from the hairline back over the top.
      for (let k = 0; k < 2; k++) {
        front.push(lock(0.07, 0.24, 0.028, 0.3).clone().applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(sx * (0.04 + k * 0.05), 0.2, 0.095 - k * 0.03), new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.78 + k * 0.1, 0, sx * -0.24)), new THREE.Vector3(1, 1, 1))));
      }
    }
    // Side-swept fringe over the forehead: breaks the hairline and frames the brow.
    front.push(lock(0.085, 0.2, 0.035, 0.55).clone().applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(-0.05, 0.152, 0.208), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.12, 0.1, 0.38)), new THREE.Vector3(1, 1, 1))));
    front.push(lock(0.075, 0.17, 0.03, 0.55).clone().applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(0.028, 0.155, 0.214), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.1, -0.08, -0.28)), new THREE.Vector3(1, 1, 1))));
    front.push(lock(0.075, 0.2, 0.03, 0.55).clone().applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(0.105, 0.146, 0.19), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.12, -0.3, -0.5)), new THREE.Vector3(1, 1, 1))));
    front.push(lock(0.08, 0.22, 0.03, 0.55).clone().applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(-0.12, 0.14, 0.168), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.12, 0.42, 0.58)), new THREE.Vector3(1, 1, 1))));
    const frontMesh = new THREE.Mesh(mergeGeometries(front, false)!, m.hairCard);
    frontMesh.castShadow = false; frontMesh.receiveShadow = true;
    this.hairFront.add(frontMesh);

    // Gold circlet with a small gem on the brow.
    const hc = new Bin();
    hc.add(torGeo(0.178, 0.011, 32, 8), m.gold, 0, 0.135, -0.005, Math.PI / 2 - 0.14, 0, 0, 1, 1, 1);
    hc.add(rboxGeo(0.035, 0.045, 0.02, 0.008), m.gold, 0, 0.15, 0.186, -0.2, 0, 0);
    hc.add(octGeo, m.gem, 0, 0.152, 0.198, 0, 0, 0, 0.016, 0.02, 0.014);
    hc.build(hairRoot, false);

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
      const ab = new Bin();
      // Shoulder ball and padded upper arm.
      ab.add(sphereGeo(18, 14), m.dark, sx * 0.015, -0.01, 0, 0, 0, 0, 0.105, 0.105, 0.105);
      ab.add(cylGeo(0.098, 0.08, 0.34, 18), m.gold, 0, -0.21, 0, 0, 0, 0, 1, 1, 0.95);
      // Rerebrace plates with bronze bands.
      ab.add(sphereGeo(18, 14), m.gold, sx * 0.012, -0.1, 0.008, 0, 0, sx * -0.05, 0.11, 0.125, 0.105);
      ab.add(rboxGeo(0.148, 0.16, 0.142, 0.04), m.gold, 0, -0.22, 0.008);
      ab.add(torGeo(0.094, 0.012, 20, 8), m.bronze, 0, -0.3, 0, Math.PI / 2, 0, 0);
      ab.add(torGeo(0.104, 0.012, 20, 8), m.bronze, 0, -0.14, 0, Math.PI / 2, 0, 0);
      ab.build(arm);

      fore.position.set(0, -0.44, 0);
      arm.add(fore);
      const fb = new Bin();
      // Couter (elbow cop) with a small wing.
      fb.add(sphereGeo(18, 14), m.gold, 0, 0.005, 0.005, 0, 0, sx * 0.1, 0.097, 0.096, 0.101);
      fb.add(rboxGeo(0.05, 0.07, 0.05, 0.016), m.bronze, 0, 0.01, 0.082);
      fb.add(coneGeo(0.04, 0.1, 10), m.gold, sx * 0.07, 0.03, -0.03, 0, 0, sx * 2.2);
      // Vambrace.
      fb.add(cylGeo(0.086, 0.068, 0.3, 18), m.dark, 0, -0.16, 0);
      fb.add(rboxGeo(0.136, 0.27, 0.132, 0.035), m.gold, 0, -0.165, 0.012);
      fb.add(torGeo(0.075, 0.012, 20, 8), m.bronze, 0, -0.305, 0, Math.PI / 2, 0, 0);
      fb.add(torGeo(0.088, 0.011, 20, 8), m.bronze, 0, -0.045, 0, Math.PI / 2, 0, 0);
      fb.add(rboxGeo(0.045, 0.07, 0.02, 0.008), m.bronze, 0, -0.17, 0.082);
      fb.add(sphereGeo(8, 6), m.bronze, 0, -0.17, 0.094, 0, 0, 0, 0.013);
      // Gauntlet hand: palm, back plate, knuckle bar.
      const hy = -0.4;
      fb.add(rboxGeo(0.09, 0.095, 0.105, 0.026), m.leather, 0, hy, 0.014);
      fb.add(rboxGeo(0.096, 0.078, 0.032, 0.014), m.gold, 0, hy + 0.005, 0.068);
      fb.add(rboxGeo(0.102, 0.024, 0.108, 0.01), m.bronze, 0, hy - 0.048, 0.022);
      // Articulated fingers: four fingers with three segments, plus a two-segment thumb.
      const grip = sx > 0 ? 1 : 0.45;
      const fx = [-0.034, -0.011, 0.012, 0.035];
      for (let f = 0; f < 4; f++) {
        const len = f === 0 ? 0.9 : f === 3 ? 0.82 : 1;
        let py = hy - 0.05, pz = 0.036 + (f === 0 ? 0.004 : 0);
        let ang = 0;
        const segs = [0.036, 0.028, 0.022];
        for (let j = 0; j < 3; j++) {
          ang += (j === 0 ? 0.55 : 0.7) * grip * (0.9 + j * 0.08);
          const L = segs[j] * len;
          const cy = py - Math.cos(ang) * L * 0.5, cz = pz + Math.sin(ang) * L * 0.5;
          fb.add(rboxGeo(0.017, L, 0.019, 0.007), j === 2 ? m.bronze : m.gold, fx[f], cy, cz, ang, 0, 0);
          py -= Math.cos(ang) * L; pz += Math.sin(ang) * L;
        }
      }
      // Thumb on the inner side.
      const tx = sx > 0 ? -0.052 : 0.052;
      fb.add(rboxGeo(0.022, 0.042, 0.024, 0.008), m.gold, tx, hy - 0.016, 0.03, 0.5 * grip, sx * 0.5, 0);
      fb.add(rboxGeo(0.02, 0.036, 0.022, 0.008), m.bronze, tx + sx * -0.004, hy - 0.05, 0.052, 1.1 * grip, sx * 0.5, 0);
      fb.build(fore);
    }

    // ============================================================ LEGS
    for (const [leg, shin, sx] of [[this.legL, this.shinL, -1], [this.legR, this.shinR, 1]] as [THREE.Group, THREE.Group, number][]) {
      leg.position.set(sx * 0.16, 1.12, 0);
      this.body.add(leg);
      const lb = new Bin();
      lb.add(sphereGeo(18, 14), m.dark, 0, -0.02, 0, 0, 0, 0, 0.118, 0.118, 0.115);
      lb.add(cylGeo(0.118, 0.098, 0.38, 20), m.gold, 0, -0.24, 0, 0, 0, 0, 1, 1, 0.95);
      // Cuisse: shaped thigh plate with bronze trim.
      lb.add(sphereGeo(22, 16), m.gold, sx * 0.004, -0.16, 0.05, 0.06, 0, sx * -0.03, 0.128, 0.16, 0.12);
      lb.add(rboxGeo(0.19, 0.2, 0.045, 0.035), m.gold, 0, -0.27, 0.088, 0.08, 0, 0);
      lb.add(rboxGeo(0.195, 0.038, 0.05, 0.012), m.bronze, 0, -0.365, 0.096, 0.08, 0, 0);
      lb.add(torGeo(0.106, 0.014, 20, 8), m.bronze, 0, -0.09, 0, Math.PI / 2, 0, 0);
      lb.build(leg);

      shin.position.set(0, -0.5, 0);
      leg.add(shin);
      const sb = new Bin();
      // Poleyn (knee cop) with side fan and bronze band.
      sb.add(sphereGeo(20, 14), m.gold, 0, 0.0, 0.05, 0, 0, 0, 0.104, 0.102, 0.102);
      sb.add(rboxGeo(0.135, 0.048, 0.045, 0.014), m.bronze, 0, -0.04, 0.098);
      sb.add(coneGeo(0.045, 0.1, 10), m.gold, sx * 0.108, -0.01, 0.02, 0, 0, sx * 1.9);
      // Greave.
      sb.add(cylGeo(0.09, 0.07, 0.4, 20), m.gold, 0, -0.26, 0);
      sb.add(rboxGeo(0.142, 0.38, 0.056, 0.035), m.gold, 0, -0.26, 0.06);
      sb.add(rboxGeo(0.15, 0.034, 0.062, 0.012), m.bronze, 0, -0.09, 0.064);
      sb.add(rboxGeo(0.15, 0.034, 0.062, 0.012), m.bronze, 0, -0.43, 0.06);
      sb.add(rboxGeo(0.028, 0.3, 0.032, 0.01), m.bronze, 0, -0.26, 0.09);
      sb.add(torGeo(0.076, 0.012, 20, 8), m.bronze, 0, -0.455, 0, Math.PI / 2, 0, 0);
      // Sabaton: heel, instep, toe cap and dark sole. The sole sits on y = 0 in world space.
      sb.add(rboxGeo(0.12, 0.15, 0.15, 0.032), m.gold, 0, -0.545, -0.028);
      sb.add(rboxGeo(0.125, 0.11, 0.18, 0.032), m.gold, 0, -0.566, 0.068, 0.1, 0, 0);
      sb.add(sphereGeo(20, 14), m.gold, 0, -0.59, 0.175, 0, 0, 0, 0.108, 0.064, 0.12);
      sb.add(rboxGeo(0.12, 0.038, 0.065, 0.012), m.bronze, 0, -0.562, 0.12, 0.25, 0, 0);
      sb.add(rboxGeo(0.132, 0.05, 0.105, 0.014), m.bronze, 0, -0.5, 0.022);
      sb.add(rboxGeo(0.128, 0.03, 0.37, 0.012), m.dark, 0, -0.606, 0.065);
      sb.build(shin);
    }

    // ============================================================ CAPE (cloth that moves)
    this.cape.position.set(0, 0.6, -0.195);
    this.torso.add(this.cape);
    {
      const cg = new THREE.PlaneGeometry(0.76, 1.5, 8, 16);
      cg.translate(0, -0.75, 0);
      // Shape the top narrower so it sits on the shoulders, and give the bottom a soft curve.
      const cp = cg.attributes.position;
      for (let i = 0; i < cp.count; i++) {
        const x = cp.getX(i), y = cp.getY(i);
        const t = Math.max(0, Math.min(1, -y / 1.5));
        cp.setX(i, x * (0.62 + 0.38 * Math.min(1, t * 2.2)));
        cp.setZ(i, cp.getZ(i) - 0.02 * t - 0.05 * t * t);
      }
      cg.computeVertexNormals();
      const cm = new THREE.Mesh(cg, m.cape);
      cm.castShadow = true; cm.receiveShadow = true;
      this.cape.add(cm);
      this.capeMesh = cm;
      this.capeBase = new Float32Array(cg.attributes.position.array);
      const cb = new Bin();
      cb.add(rboxGeo(0.78, 0.065, 0.035, 0.014), m.gold, 0, -1.485, -0.07);
      cb.add(rboxGeo(0.05, 1.42, 0.03, 0.012), m.bronze, 0, -0.74, -0.055);
      cb.build(this.cape, false);
    }

    // ============================================================ TABARD
    this.tabard.position.set(0, 0.02, 0.172);
    this.torso.add(this.tabard);
    {
      const tg = new THREE.PlaneGeometry(0.2, 0.5, 3, 8);
      tg.translate(0, -0.25, 0);
      const tm = new THREE.Mesh(tg, m.cloth);
      tm.castShadow = true; tm.receiveShadow = true;
      this.tabard.add(tm);
      const tb = new Bin();
      tb.add(rboxGeo(0.21, 0.05, 0.022, 0.01), m.gold, 0, -0.48, 0.004);
      tb.add(rboxGeo(0.03, 0.3, 0.016, 0.008), m.gold, 0, -0.22, 0.006);
      tb.build(this.tabard, false);
    }

    // ============================================================ WEAPONS
    const wgroup = new THREE.Group();
    const wb = new Bin();
    if (weapon === 'greatsword') {
      // Huge ornate greatsword: wrapped grip, gem pommel, winged crossguard and a runed blade.
      wb.add(cylGeo(0.031, 0.034, 0.34, 16), m.leather, 0, 0.07, 0);
      for (let i = 0; i < 6; i++) wb.add(torGeo(0.033, 0.007, 16, 6), m.bronze, 0, -0.05 + i * 0.052, 0, Math.PI / 2, 0, 0.2);
      wb.add(sphereGeo(18, 14), m.gold, 0, -0.125, 0, 0, 0, 0, 0.058, 0.062, 0.058);
      wb.add(torGeo(0.05, 0.012, 20, 8), m.bronze, 0, -0.125, 0, Math.PI / 2, 0, 0);
      wb.add(octGeo, m.gem, 0, -0.128, 0.052, 0, 0, 0, 0.026, 0.032, 0.022);
      // Guard block and gem.
      wb.add(rboxGeo(0.115, 0.085, 0.095, 0.026), m.gold, 0, 0.265, 0);
      wb.add(rboxGeo(0.07, 0.05, 0.02, 0.01), m.bronze, 0, 0.265, 0.052);
      wb.add(octGeo, m.gem, 0, 0.265, 0.068, 0, 0, 0, 0.032, 0.04, 0.024);
      for (const sx of [-1, 1]) {
        // Quillons: long, slightly swept, with gold end balls and wing fins.
        wb.add(rboxGeo(0.34, 0.058, 0.07, 0.022), m.bronze, sx * 0.205, 0.275, 0, 0, 0, sx * 0.1);
        wb.add(sphereGeo(16, 12), m.gold, sx * 0.385, 0.293, 0, 0, 0, 0, 0.048);
        wb.add(octGeo, m.gem, sx * 0.405, 0.295, 0, 0, 0, 0, 0.02, 0.024, 0.02);
        wb.add(rboxGeo(0.055, 0.19, 0.064, 0.02), m.gold, sx * 0.115, 0.35, 0, 0, 0, sx * 0.52);
        wb.add(sphereGeo(8, 6), m.bronze, sx * 0.05, 0.3, 0.04, 0, 0, 0, 0.012);
      }
      if (!bladeGeo) bladeGeo = makeBladeGeo();
      wb.add(bladeGeo, m.blade, 0, 0.31, 0);
      wb.add(rboxGeo(0.02, 1.2, 0.066, 0.008), m.bladeCore, 0, 1.02, 0);
      wb.add(rboxGeo(0.046, 0.14, 0.072, 0.012), m.gold, 0, 0.36, 0);
    } else if (weapon === 'bow') {
      const arc = Math.PI * 1.15;
      const bowGeo = new THREE.TorusGeometry(0.72, 0.045, 10, 36, arc);
      bowGeo.rotateZ(-arc / 2);
      wb.add(bowGeo, m.gold, -0.55, 0, 0);
      for (let i = 0; i < 5; i++) wb.add(torGeo(0.05, 0.012, 16, 6), m.bronze, -0.55 + Math.cos(-arc / 2 + (i + 1) * arc / 6) * 0.72, Math.sin(-arc / 2 + (i + 1) * arc / 6) * 0.72, 0, 0, 0, -arc / 2 + (i + 1) * arc / 6);
      wb.add(cylGeo(0.032, 0.036, 0.22, 12), m.leather, -0.55, 0, 0);
      wb.add(sphereGeo(14, 10), m.gem, -0.55, 0, 0.04, 0, 0, 0, 0.055);
      const tipY = Math.sin(arc / 2) * 0.72, tipX = -0.55 + Math.cos(arc / 2) * 0.72;
      wb.add(cylGeo(0.008, 0.008, tipY * 2, 6), m.bladeCore, tipX, 0, 0);
    } else {
      const isOrb = weapon === 'orb';
      const isScepter = weapon === 'scepter';
      const len = isScepter ? 1.5 : 2.2;
      wb.add(cylGeo(0.04, 0.046, len, 14), m.dark, 0, len * 0.28, 0);
      for (let i = 0; i < 5; i++) wb.add(torGeo(0.058, 0.012, 18, 6), m.bronze, 0, -0.15 + i * (len * 0.17), 0, Math.PI / 2, 0, 0);
      wb.add(sphereGeo(16, 12), m.gold, 0, -0.25, 0, 0, 0, 0, 0.075);
      wb.add(octGeo, m.gem, 0, -0.33, 0, 0, 0, 0, 0.03, 0.04, 0.03);
      const top = len * 0.78;
      wb.add(torGeo(0.23, 0.032, 28, 10), m.gold, 0, top + 0.22, 0);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        wb.add(coneGeo(0.055, 0.4, 10), m.gold, Math.cos(a) * 0.21, top + 0.36, Math.sin(a) * 0.21, 0.25 * Math.sin(a), 0, -0.25 * Math.cos(a));
      }
      wb.add(octGeo, m.blade, 0, top + 0.24, 0, 0, 0, 0, isOrb ? 0.25 : 0.2, isOrb ? 0.25 : 0.2, isOrb ? 0.25 : 0.2);
      wb.add(sphereGeo(14, 10), m.bladeCore, 0, top + 0.24, 0.16, 0, 0, 0, 0.07);
    }
    wb.build(wgroup);
    this.weapon = wgroup;
    this.foreR.add(wgroup);
    wgroup.position.set(0.0, -0.46, 0.055);
    wgroup.rotation.set(this.ranged ? -1.05 : 2.95, 0, 0);

    // ============================================================ SHIELD
    if (weapon === 'greatsword' || weapon === 'scepter') {
      const sh = new THREE.Group();
      const radius = weapon === 'scepter' ? 0.46 : 0.635;
      const sbin = new Bin();
      // Domed dark face, gold rim, inner ring, boss with a glowing red gem, ray ornaments and rivets.
      sbin.add(sphereGeo(32, 20), m.dark, 0, 0, -0.035, 0, 0, 0, radius * 0.95, radius * 0.95, 0.11);
      sbin.add(torGeo(radius * 0.95, radius * 0.08, 40, 12), m.gold, 0, 0, 0.0);
      sbin.add(torGeo(radius * 0.98, radius * 0.022, 40, 8), m.bronze, 0, 0, 0.035);
      sbin.add(torGeo(radius * 0.66, radius * 0.04, 36, 10), m.gold, 0, 0, 0.045);
      sbin.add(torGeo(radius * 0.4, radius * 0.028, 32, 8), m.bronze, 0, 0, 0.065);
      sbin.add(cylGeo(radius * 0.24, radius * 0.28, 0.07, 24), m.gold, 0, 0, 0.075, Math.PI / 2, 0, 0);
      sbin.add(torGeo(radius * 0.24, radius * 0.03, 24, 8), m.bronze, 0, 0, 0.1);
      sbin.add(octGeo, m.gem, 0, 0, 0.125, 0, 0, 0, radius * 0.17, radius * 0.21, radius * 0.12);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        sbin.add(coneGeo(radius * 0.055, radius * 0.22, 8), m.gold, Math.cos(a) * radius * 0.52, Math.sin(a) * radius * 0.52, 0.055, 0, 0, a - Math.PI / 2);
        sbin.add(sphereGeo(8, 6), m.bronze, Math.cos(a + Math.PI / 8) * radius * 0.82, Math.sin(a + Math.PI / 8) * radius * 0.82, 0.045, 0, 0, 0, radius * 0.028);
      }
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        sbin.add(sphereGeo(8, 6), m.bronze, Math.cos(a) * radius * 0.95, Math.sin(a) * radius * 0.95, 0.05, 0, 0, 0, radius * 0.026);
      }
      // Leather straps on the back.
      sbin.add(rboxGeo(radius * 0.9, 0.05, 0.03, 0.012), m.leather, 0, radius * 0.18, -0.12);
      sbin.add(rboxGeo(radius * 0.9, 0.05, 0.03, 0.012), m.leather, 0, -radius * 0.2, -0.12);
      sbin.build(sh);
      this.foreL.add(sh);
      sh.position.set(-0.11, -0.44, 0.175);
      sh.rotation.set(Math.PI / 2 + 0.12, -0.2, 0.2);
      this.shield = sh;
    }

    // ============================================================ AURA (celestial +10)
    this.aura.position.set(0, 0.04, 0);
    this.root.add(this.aura);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffe6a0, transparent: true, opacity: 0.62, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    this.auraRing = new THREE.Mesh(new THREE.RingGeometry(0.72, 0.92, 40), ringMat);
    this.auraRing.rotation.x = -Math.PI / 2;
    this.aura.add(this.auraRing);
    const glowMat = new THREE.SpriteMaterial({ map: getTextures().glow, color: 0xffe6a0, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false });
    this.auraGlow = new THREE.Sprite(glowMat);
    // Small soft halo (about a head wide), not a ball: the ground ring carries the celestial aura.
    this.auraGlow.scale.set(1.25, 1.25, 1);
    this.auraGlow.position.set(0, 1.15, 0);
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
    const run = anim.state === 'run' ? Math.min(1, anim.move) : 0;
    // Idle breathing only ever lifts the body, so the soles never dip under the ground line.
    const idle = Math.abs(Math.sin(time * 2.1)) * 0.022;
    const bob = run > 0 ? Math.abs(Math.sin(time * 9.5)) * 0.065 * run + idle * 0.4 : idle;
    this.body.position.y = bob;
    // Idle weight shift: small hip sway when standing still.
    this.body.position.x = run > 0 ? 0 : Math.sin(time * 0.65) * 0.012;
    this.body.rotation.z = run > 0 ? 0 : Math.sin(time * 0.65) * 0.012;
    this.torso.rotation.x = run * 0.12;
    this.torso.rotation.y = 0;
    this.torso.rotation.z = run > 0 ? 0 : Math.sin(time * 0.65 + 0.6) * 0.014;
    // Breathing lifts the chest a little.
    this.torso.position.y = this.torsoBaseY + Math.sin(time * 1.5) * 0.005;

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
    this.cape.rotation.x = 0.08 + run * 0.28 + Math.sin(time * 3.2) * 0.04;
    this.cape.rotation.z = Math.sin(time * 2.4) * 0.03 + run * Math.sin(time * 10.5) * 0.06;
    if (this.halo) this.halo.rotation.z += dt * 0.8;

    // Cape cloth wave.
    if (this.capeMesh && this.capeBase) {
      const pos = this.capeMesh.geometry.attributes.position as THREE.BufferAttribute;
      const base = this.capeBase;
      for (let i = 0; i < pos.count; i++) {
        const x = base[i * 3], y = base[i * 3 + 1];
        const k = Math.max(0, Math.min(1, -y / 1.5));
        const w = Math.sin(time * 2.1 + y * 4.4 + x * 3.1) * 0.036 + Math.sin(time * 3.7 + x * 6.0 + y * 2.0) * 0.014;
        pos.setZ(i, base[i * 3 + 2] - (w + run * 0.08) * k * k);
      }
      pos.needsUpdate = true;
      this.capeMesh.geometry.computeVertexNormals();
    }
    // Tabard sway.
    this.tabard.rotation.x = 0.05 + run * 0.2 + Math.sin(time * 2.6) * 0.035;
    this.tabard.rotation.z = Math.sin(time * 1.8) * 0.025 + run * Math.sin(time * 10.5) * 0.04;
    // Hair sway.
    this.hairBack.rotation.x = Math.sin(time * 1.3) * 0.025 + run * 0.07;
    this.hairBack.rotation.z = Math.sin(time * 0.9) * 0.018 + run * Math.sin(time * 10.5) * 0.03 + this.body.rotation.z * 0.6;
    this.hairFront.rotation.z = Math.sin(time * 0.8) * 0.006;

    // Blink every few seconds.
    this.blinkT -= dt;
    if (this.blinkT <= 0) { this.blinkT = 3.2 + Math.random() * 2.4; this.blink = 1; }
    if (this.blink > 0) {
      this.blink = Math.max(0, this.blink - dt * 7.5);
      const k = Math.sin(Math.min(1, 1 - this.blink) * Math.PI);
      const amt = this.blink > 0 || k > 0.01 ? Math.max(k, this.blink * 0.6) : 0;
      for (const l of this.lids) l.mesh.position.y = l.baseY - amt * 0.034;
    }

    if (this.aura.visible) {
      const pulse = 0.5 + Math.sin(time * 3.2) * 0.12;
      const rm = this.auraRing.material as THREE.MeshBasicMaterial;
      rm.opacity = 0.45 + pulse * 0.25;
      this.auraRing.rotation.z += dt * 0.9;
      this.auraRing.scale.setScalar(0.9 + Math.sin(time * 2.2) * 0.08);
      const gm = this.auraGlow.material as THREE.SpriteMaterial;
      gm.opacity = 0.1 + pulse * 0.08;
      this.auraGlow.scale.setScalar(1.15 + Math.sin(time * 2.6) * 0.12);
    }
  }

  dispose(): void {
    this.root.removeFromParent();
  }
}
