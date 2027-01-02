// Shared kit for the 4K creature rigs: cached primitives, a per-node geometry bag that merges primitives per
// material (so every animated node costs only 1-3 draw calls), the 4K material set and reusable detail helpers
// (heads with jaw and teeth, horns, weapons with a real hand grip, shields, wings, armour, family accents).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bindMonsterMaterial, bindClothMaterial, type MonsterFamily, type MonsterBody } from '../core/monsterTex4k';

export type Slot = 'skin' | 'hide' | 'dark' | 'metal' | 'bronze' | 'cloth' | 'bone' | 'glow';

// Polyhedron primitives (octahedron, icosahedron) are non-indexed; give them an index so every primitive merges
// cleanly into one geometry per material slot.
function indexed(g: THREE.BufferGeometry): THREE.BufferGeometry {
  if (!g.index) {
    const n = g.attributes.position.count;
    const idx = new Uint32Array(n);
    for (let i = 0; i < n; i++) idx[i] = i;
    g.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  return g;
}
// Low-poly bases keep each creature under a few thousand triangles while the 4K normal maps carry the fine detail.
const P = {
  box: new THREE.BoxGeometry(1, 1, 1),
  sph: new THREE.SphereGeometry(1, 8, 6),
  sphLo: new THREE.SphereGeometry(1, 6, 4),
  cone: new THREE.ConeGeometry(1, 1, 8, 1),
  cyl: new THREE.CylinderGeometry(0.82, 1, 1, 8, 1),
  tor: new THREE.TorusGeometry(1, 0.12, 4, 8),
  oct: indexed(new THREE.OctahedronGeometry(1, 0)),
  ico: indexed(new THREE.IcosahedronGeometry(1, 0))
};
export type SocketKind = 'horn' | 'antler' | 'claw' | 'wing';
export interface SocketRecord { kind: SocketKind; slot: Slot; x: number; y: number; z: number; r: number; attach?: string; }
export type PrimName = keyof typeof P;

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _sv = new THREE.Vector3();
function mat4(x: number, y: number, z: number, rx: number, ry: number, rz: number, sx: number, sy: number, sz: number): THREE.Matrix4 {
  _p.set(x, y, z); _q.setFromEuler(_e.set(rx, ry, rz)); _sv.set(sx, sy, sz);
  return _m.compose(_p, _q, _sv);
}

/** Accumulates transformed primitives per material slot and merges them into one mesh per slot on build. */
export class PartBag {
  private items = new Map<Slot, THREE.BufferGeometry[]>();
  readonly sockets: SocketRecord[] = [];
  constructor(public readonly mats: KitMats, public readonly parent: THREE.Object3D) {}
  /** Tapered cylinder between two points (no caps: the ends sit inside neighbouring segments or the socket). */
  seg(slot: Slot, ax: number, ay: number, az: number, bx: number, by: number, bz: number, ra: number, rb: number): this {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-5) return this;
    const g = new THREE.CylinderGeometry(rb, ra, len, 8, 1, true);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / len, dy / len, dz / len));
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2), q, new THREE.Vector3(1, 1, 1)));
    let list = this.items.get(slot);
    if (!list) { list = []; this.items.set(slot, list); }
    list.push(g);
    return this;
  }
  /** Sockets a horn, antler, claw or wing root into the bone/hide: adds a real raised socket collar and records the anchor. */
  socket(kind: SocketKind, slot: Slot, x: number, y: number, z: number, r: number, attach?: string): this {
    this.ico(slot, r * 1.9, r * 1.5, r * 1.9, x, y - r * 0.1, z, 0, 0, 0);
    this.sockets.push({ kind, slot, x, y, z, r, attach });
    return this;
  }
  add(slot: Slot, prim: PrimName, sx: number, sy: number, sz: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): this {
    const g = P[prim].clone();
    g.applyMatrix4(mat4(x, y, z, rx, ry, rz, sx, sy, sz));
    let list = this.items.get(slot);
    if (!list) { list = []; this.items.set(slot, list); }
    list.push(g);
    return this;
  }
  ell(slot: Slot, sx: number, sy: number, sz: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): this { return this.add(slot, 'sph', sx, sy, sz, x, y, z, rx, ry, rz); }
  ellLo(slot: Slot, sx: number, sy: number, sz: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): this { return this.add(slot, 'sphLo', sx, sy, sz, x, y, z, rx, ry, rz); }
  box(slot: Slot, sx: number, sy: number, sz: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): this { return this.add(slot, 'box', sx, sy, sz, x, y, z, rx, ry, rz); }
  cone(slot: Slot, sx: number, sy: number, sz: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): this { return this.add(slot, 'cone', sx, sy, sz, x, y, z, rx, ry, rz); }
  cyl(slot: Slot, sx: number, sy: number, sz: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): this { return this.add(slot, 'cyl', sx, sy, sz, x, y, z, rx, ry, rz); }
  tor(slot: Slot, sx: number, sy: number, sz: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): this { return this.add(slot, 'tor', sx, sy, sz, x, y, z, rx, ry, rz); }
  oct(slot: Slot, sx: number, sy: number, sz: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): this { return this.add(slot, 'oct', sx, sy, sz, x, y, z, rx, ry, rz); }
  ico(slot: Slot, sx: number, sy: number, sz: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): this { return this.add(slot, 'ico', sx, sy, sz, x, y, z, rx, ry, rz); }
  build(): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const [slot, list] of this.items) {
      const geo = list.length === 1 ? list[0] : (mergeGeometries(list, false) ?? list[0]);
      const mesh = new THREE.Mesh(geo, this.mats[slot]);
      mesh.name = `${this.parent.name || 'part'}_${slot}`;
      mesh.castShadow = true; mesh.receiveShadow = true;
      this.parent.add(mesh);
      out.push(mesh);
    }
    this.items.clear();
    if (this.sockets.length) {
      const prev = (this.parent.userData.sockets as SocketRecord[] | undefined) ?? [];
      this.parent.userData.sockets = prev.concat(this.sockets.map((s) => ({ ...s, node: this.parent.name || 'root' })));
    }
    return out;
  }
}

export interface KitMats {
  skin: THREE.MeshStandardMaterial; hide: THREE.MeshStandardMaterial; dark: THREE.MeshStandardMaterial;
  metal: THREE.MeshStandardMaterial; bronze: THREE.MeshStandardMaterial; cloth: THREE.MeshStandardMaterial;
  bone: THREE.MeshStandardMaterial; glow: THREE.MeshStandardMaterial;
}
export type { MonsterFamily, MonsterBody };

const hexMix = (a: number, b: number, t: number): number => new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();
const hexShade = (c: number, k: number): number => new THREE.Color(c).multiplyScalar(k).getHex();

/** Creates one shared 4K-material set per creature template: organic mats take the family+body maps, metal stays shiny. */
export function makeKitMats(palette: number[], family: MonsterFamily, body: MonsterBody, metalOverride?: number): KitMats {
  const base = palette[0], glow = palette[2];
  // Many monsters use a one-colour palette; derive a warm undercoat so hide, straps and skin still read as layers.
  const mono = Math.abs((palette[0] & 0xff) - (palette[1] & 0xff)) < 12 && Math.abs(((palette[0] >> 8) & 0xff) - ((palette[1] >> 8) & 0xff)) < 12 && Math.abs(((palette[0] >> 16) & 0xff) - ((palette[1] >> 16) & 0xff)) < 12;
  const sec = mono ? hexMix(base, 0x8a7757, 0.42) : palette[1];
  const dark = hexShade(base, 0.42);
  // Gold and bronze stay warm on every monster, with only a whisper of the palette so heavy plate always reads as
  // gold-and-bronze metal (as on the hero's armour) rather than taking the creature's hue.
  const gold = metalOverride ?? hexMix(0xd9a641, sec, 0.1);
  const bronze = hexMix(0x9a6028, base, 0.1);
  // Snow light and bloom wash near-white palettes out into a flat slab. Cap the linear luminance of the organic
  // colours (hue kept) so the 4K albedo detail, normal and roughness maps stay readable on pale monsters in snow.
  const litColor = (color: number): THREE.Color => {
    const c = new THREE.Color(color);
    const lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    if (lum > 0.6) c.multiplyScalar(0.6 / lum);
    return c;
  };
  const std = (color: number, roughness: number, metalness: number, ei = 0.75): THREE.MeshStandardMaterial =>
    new THREE.MeshStandardMaterial({ color: litColor(color), roughness, metalness, envMapIntensity: ei });
  const skin = std(hexMix(base, 0xffffff, 0.07), 1, 0.06);
  const hide = std(hexMix(base, sec, 0.62), 1, 0.05);
  const darkM = std(dark, 1, 0.08);
  const cloth = std(mono ? hexMix(base, 0x3a2c20, 0.55) : hexMix(sec, 0x2b2420, 0.3), 1, 0.02);
  const bone = std(0xe4d6b8, 1, 0.04);
  const metal = std(gold, 0.24, 0.96, 1.75);
  const bronzeM = std(bronze, 0.34, 0.9, 1.5);
  const glowM = new THREE.MeshStandardMaterial({ color: glow, emissive: glow, emissiveIntensity: 1.05, roughness: 0.3, metalness: 0.2, envMapIntensity: 1.4 });
  bindMonsterMaterial(skin, { map: true, normal: true, rough: true, normalScale: 0.85 }, family, body);
  bindMonsterMaterial(hide, { map: true, normal: true, rough: true, normalScale: 0.85 }, family, body);
  bindMonsterMaterial(darkM, { map: true, normal: true, rough: true, normalScale: 0.7 }, family, body);
  bindMonsterMaterial(cloth, { map: true, normal: true, rough: true, normalScale: 0.55 }, family, body);
  bindClothMaterial(cloth);
  bindMonsterMaterial(bone, { map: true, normal: true, rough: true, normalScale: 0.6 }, family, body);
  bindMonsterMaterial(metal, { normal: true, normalScale: 0.16 }, family, body);
  bindMonsterMaterial(bronzeM, { normal: true, normalScale: 0.16 }, family, body);
  return { skin, hide, dark: darkM, metal, bronze: bronzeM, cloth, bone, glow: glowM };
}

/** One creature rig under construction: root group, named animated nodes and their geometry bags. */
export class Kit {
  readonly g = new THREE.Group();
  readonly body: THREE.Group;
  readonly bodyBag: PartBag;
  readonly bags: PartBag[] = [];
  readonly nodes = new Map<string, { group: THREE.Group; bag: PartBag }>();
  height = 2.4;
  floats = false;
  baseY = 0;
  constructor(public readonly mats: KitMats, public readonly family: MonsterFamily, public readonly bodyPlan: MonsterBody, public readonly parts: Set<string>, public readonly role: string, public readonly palette: number[], public readonly scale: number) {
    this.body = new THREE.Group(); this.body.name = 'body'; this.g.add(this.body);
    this.bodyBag = this.bag(this.body);
  }
  bag(parent: THREE.Object3D): PartBag { const b = new PartBag(this.mats, parent); this.bags.push(b); return b; }
  /** Creates (or returns) a named animated node under a parent. */
  node(name: string, parent: THREE.Object3D, x: number, y: number, z: number): PartBag {
    const ex = this.nodes.get(name);
    if (ex) return ex.bag;
    const group = new THREE.Group(); group.name = name; group.position.set(x, y, z); parent.add(group);
    const bag = this.bag(group);
    this.nodes.set(name, { group, bag });
    return bag;
  }
  has(part: string): boolean { return this.parts.has(part); }
  finish(): { group: THREE.Group; height: number; floats: boolean; baseY: number } {
    for (const b of this.bags) b.build();
    const sockets: (SocketRecord & { node: string })[] = [];
    for (const b of this.bags) {
      const node = b.parent.name || 'root';
      for (const s of b.sockets) sockets.push({ ...s, node });
    }
    this.g.userData.sockets = sockets;
    this.g.userData.rig = { bodyPlan: this.bodyPlan, family: this.family, parts: [...this.parts], role: this.role };
    this.g.scale.setScalar(this.scale);
    return { group: this.g, height: this.height, floats: this.floats, baseY: this.baseY };
  }
}

// ---------------- Reusable detail helpers ----------------

/** A curved horn growing out of a real socket on the skull: one connected chain of tapering segments (no gaps). */
export function horn(bag: PartBag, slot: Slot, x: number, y: number, z: number, len: number, r: number, side: number, curl = 0.55, back = 0.35): void {
  const s = side;
  bag.socket('horn', slot, x, y, z, r);
  const p0: [number, number, number] = [x, y, z];
  const p1: [number, number, number] = [x + s * 0.09, y + len * 0.28, z - back * 0.1];
  const p2: [number, number, number] = [x + s * (0.12 + curl * 0.26), y + len * 0.58, z - back * 0.28];
  const p3: [number, number, number] = [x + s * (0.16 + curl * 0.48), y + len * 0.9, z - back * 0.48];
  const p4: [number, number, number] = [x + s * (0.16 + curl * 0.64), y + len * 1.1, z - back * 0.7];
  bag.seg(slot, ...p0, ...p1, r, r * 0.86);
  bag.seg(slot, ...p1, ...p2, r * 0.86, r * 0.68);
  bag.seg(slot, ...p2, ...p3, r * 0.68, r * 0.42);
  bag.seg(slot, ...p3, ...p4, r * 0.42, r * 0.12);
}

/** A branching antler rooted in a skull socket: the beam is continuous and every tine starts inside the beam. */
export function antler(bag: PartBag, slot: Slot, x: number, y: number, z: number, len: number, r: number, side: number): void {
  const s = side;
  bag.socket('antler', slot, x, y, z, r);
  const p0: [number, number, number] = [x, y, z];
  const p1: [number, number, number] = [x + s * 0.1, y + len * 0.3, z];
  const p2: [number, number, number] = [x + s * 0.34, y + len * 0.62, z - 0.05];
  const p3: [number, number, number] = [x + s * 0.58, y + len * 0.94, z - 0.1];
  const p4: [number, number, number] = [x + s * 0.78, y + len * 1.22, z - 0.14];
  bag.seg(slot, ...p0, ...p1, r, r * 0.86);
  bag.seg(slot, ...p1, ...p2, r * 0.86, r * 0.64);
  bag.seg(slot, ...p2, ...p3, r * 0.64, r * 0.42);
  bag.seg(slot, ...p3, ...p4, r * 0.42, r * 0.14);
  // Tines branch from inside the beam so they never float.
  bag.seg(slot, ...p1, x + s * 0.04, y + len * 0.64, z + 0.18, r * 0.56, r * 0.1);
  bag.seg(slot, ...p2, x + s * 0.3, y + len * 1.0, z + 0.2, r * 0.5, r * 0.09);
  bag.seg(slot, ...p2, x + s * 0.98, y + len * 0.8, z - 0.02, r * 0.46, r * 0.08);
}

/** A row of teeth along x at height y, pointing down (dir = -1) or up (dir = 1). */
export function teeth(bag: PartBag, slot: Slot, count: number, width: number, height: number, y: number, z: number, dir: number, curve = 0): void {
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0 : (i / (count - 1)) * 2 - 1;
    const x = t * width * 0.5;
    const hh = height * (1 - Math.abs(t) * 0.35);
    bag.cone(slot, height * 0.2, hh, height * 0.2, x, y + dir * hh * 0.42, z - Math.abs(t) * curve, dir > 0 ? 0 : Math.PI, 0, 0);
  }
}

/** Seats a wing pivot into the back with a real hide socket and records the anchor for tests. */
export function wingSocket(K: Kit, side: number, x: number, y: number, z: number, r = 0.24): void {
  const slot: Slot = K.bodyPlan === 'undead' ? 'dark' : 'hide';
  K.bodyBag.socket('wing', slot, x, y, z, r, side < 0 ? 'wing0' : 'wing1');
}

export interface HeadOpts {
  scale?: number; beak?: boolean; ears?: 'wolf' | 'long' | 'none'; skeletal?: boolean;
}
/** Adds a detailed creature head (skull, brow, muzzle or beak, eyes, teeth and a separate hinged jaw) to `parent`. */
export function addHead(K: Kit, parent: THREE.Object3D, x: number, y: number, z: number, opts: HeadOpts = {}): { head: PartBag; jaw: PartBag; group: THREE.Group } {
  const sc = opts.scale ?? 1;
  const group = new THREE.Group(); group.name = 'head'; group.position.set(x, y, z); parent.add(group);
  // The head bag is registered in K.bags so build() merges and attaches its meshes.
  const head = K.bag(group);
  K.nodes.set('head', { group, bag: head });
  const M = K.mats;
  void M;
  const skin: Slot = opts.skeletal ? 'bone' : 'skin';
  // Skull and cranium.
  head.ell(skin, 0.27 * sc, 0.3 * sc, 0.32 * sc, 0, 0.1 * sc, 0);
  head.ell(opts.skeletal ? 'bone' : 'hide', 0.23 * sc, 0.19 * sc, 0.2 * sc, 0, 0.02 * sc, 0.22 * sc);
  // Brow shelf, cheekbone wedge and snout bridge: hard planes that break the sphere silhouette.
  head.box('hide', 0.36 * sc, 0.075 * sc, 0.16 * sc, 0, 0.235 * sc, 0.17 * sc, 0.22, 0, 0);
  head.box(skin, 0.16 * sc, 0.095 * sc, 0.34 * sc, 0, 0.035 * sc, 0.33 * sc, 0.14, 0, 0);
  head.box('hide', 0.14 * sc, 0.075 * sc, 0.2 * sc, 0, -0.085 * sc, 0.33 * sc, -0.1, 0, 0);
  for (const sx of [-1, 1]) head.box('hide', 0.09 * sc, 0.11 * sc, 0.22 * sc, sx * 0.205 * sc, 0.04 * sc, 0.16 * sc, 0, sx * 0.34, sx * -0.18 * sc); // cheekbone plane
  head.ell('hide', 0.27 * sc, 0.07 * sc, 0.14 * sc, 0, 0.21 * sc, 0.23 * sc); // brow ridge
  head.ell(opts.skeletal ? 'bone' : 'skin', 0.17 * sc, 0.13 * sc, 0.28 * sc, 0, -0.05 * sc, 0.34 * sc); // muzzle
  if (opts.beak) {
    head.cone('bone', 0.13 * sc, 0.36 * sc, 0.11 * sc, 0, -0.04 * sc, 0.5 * sc, Math.PI / 2, 0, 0);
    head.cone('dark', 0.06 * sc, 0.16 * sc, 0.06 * sc, 0, 0.02 * sc, 0.62 * sc, Math.PI / 2, 0, 0);
  } else {
    head.ell('dark', 0.07 * sc, 0.05 * sc, 0.055 * sc, 0, -0.005 * sc, 0.6 * sc); // nose
  }
  for (const sx of [-1, 1]) {
    head.ell('hide', 0.12 * sc, 0.12 * sc, 0.14 * sc, sx * 0.2 * sc, -0.04 * sc, 0.17 * sc); // cheeks
    head.ell('dark', 0.095 * sc, 0.07 * sc, 0.06 * sc, sx * 0.135 * sc, 0.1 * sc, 0.29 * sc); // eye socket
    head.ell('glow', 0.07 * sc, 0.056 * sc, 0.05 * sc, sx * 0.14 * sc, 0.1 * sc, 0.32 * sc);
    head.ell('dark', 0.02 * sc, 0.05 * sc, 0.03 * sc, sx * 0.14 * sc, 0.1 * sc, 0.355 * sc); // slit pupil
    head.ell('hide', 0.085 * sc, 0.045 * sc, 0.08 * sc, sx * 0.15 * sc, 0.18 * sc, 0.28 * sc); // brow tuft
  }
  if (opts.ears === 'wolf') {
    for (const sx of [-1, 1]) { head.cone('hide', 0.11 * sc, 0.32 * sc, 0.07 * sc, sx * 0.22 * sc, 0.36 * sc, -0.02 * sc, -0.15, 0, sx * -0.35); head.cone('dark', 0.06 * sc, 0.2 * sc, 0.04 * sc, sx * 0.22 * sc, 0.34 * sc, 0.0 * sc, -0.15, 0, sx * -0.35); }
  } else if (opts.ears === 'long') {
    for (const sx of [-1, 1]) head.cone('hide', 0.08 * sc, 0.5 * sc, 0.05 * sc, sx * 0.2 * sc, 0.45 * sc, -0.06 * sc, -0.3, 0, sx * -0.45);
  }
  // Upper teeth along the muzzle.
  if (!opts.beak) {
    teeth(head, 'bone', 6, 0.26 * sc, 0.1 * sc, -0.105 * sc, 0.44 * sc, -1, 0.08);
    for (const sx of [-1, 1]) head.cone('bone', 0.04 * sc, 0.16 * sc, 0.04 * sc, sx * 0.125 * sc, -0.14 * sc, 0.4 * sc, Math.PI, 0, 0); // fangs
  }
  // Hinged lower jaw in its own node.
  const jawGroup = new THREE.Group(); jawGroup.name = 'jaw'; jawGroup.position.set(0, -0.12 * sc, 0.1 * sc); group.add(jawGroup);
  const jaw = K.bag(jawGroup);
  K.nodes.set('jaw', { group: jawGroup, bag: jaw });
  jaw.ell(opts.skeletal ? 'bone' : 'hide', 0.15 * sc, 0.08 * sc, 0.26 * sc, 0, -0.05 * sc, 0.22 * sc);
  jaw.ell('dark', 0.1 * sc, 0.045 * sc, 0.1 * sc, 0, -0.06 * sc, 0.4 * sc);
  if (!opts.beak) {
    teeth(jaw, 'bone', 5, 0.2 * sc, 0.085 * sc, 0.02 * sc, 0.3 * sc, 1, 0.07);
    for (const sx of [-1, 1]) jaw.cone('bone', 0.035 * sc, 0.14 * sc, 0.035 * sc, sx * 0.11 * sc, 0.06 * sc, 0.27 * sc);
  }
  return { head, jaw, group };
}

/** Gold crown with glowing gems, sized for a head of scale sc. */
export function addCrown(bag: PartBag, sc: number, y: number, z: number): void {
  bag.tor('metal', 0.31 * sc, 0.31 * sc, 0.32 * sc, 0, y, z, Math.PI / 2, 0, 0);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    bag.cone('metal', 0.055 * sc, 0.26 * sc, 0.055 * sc, Math.cos(a) * 0.3 * sc, y + 0.15 * sc, z + Math.sin(a) * 0.3 * sc);
    bag.oct('glow', 0.05 * sc, 0.07 * sc, 0.05 * sc, Math.cos(a) * 0.3 * sc, y + 0.02 * sc, z + Math.sin(a) * 0.3 * sc);
  }
  bag.oct('glow', 0.08 * sc, 0.11 * sc, 0.06 * sc, 0, y + 0.04 * sc, z + 0.33 * sc);
}

export type WeaponKind = 'sword' | 'staff' | 'hammer' | 'sabre' | 'claw';
export function weaponKindForRole(role: string): WeaponKind {
  if (role === 'caster') return 'staff';
  if (role === 'guardian') return 'sword';
  if (role === 'brute') return 'hammer';
  if (role === 'skirmisher') return 'sabre';
  return 'claw';
}

/** Builds a detailed weapon around a grip centred at the origin, blade or head along +y. The hand sits at (0,0,0). */
export function buildWeapon(bag: PartBag, kind: WeaponKind, hasShield: boolean): void {
  if (kind === 'staff') {
    bag.cyl('dark', 0.045, 2.2, 0.045, 0, 0.35, 0);
    for (const y of [-0.42, 0.05, 0.7, 1.25]) bag.tor('bronze', 0.06, 0.06, 0.06, 0, y, 0, Math.PI / 2, 0, 0);
    bag.cyl('metal', 0.07, 0.2, 0.07, 0, 1.46, 0);
    bag.tor('metal', 0.24, 0.24, 0.24, 0, 1.86, 0, 0, 0, 0);
    for (let i = 0; i < 4; i++) { const a = i * 1.571 + 0.785; bag.cone('metal', 0.055, 0.26, 0.055, Math.cos(a) * 0.24, 1.86 + Math.sin(a) * 0.24, 0, 0, 0, a - Math.PI / 2); }
    bag.oct('glow', 0.15, 0.26, 0.15, 0, 1.86, 0);
    bag.oct('glow', 0.06, 0.09, 0.06, 0.15, 2.05, 0.04);
    bag.cone('metal', 0.06, 0.3, 0.06, 0, -0.95, 0, Math.PI, 0, 0);
    return;
  }
  if (kind === 'hammer') {
    bag.cyl('dark', 0.065, 1.55, 0.065, 0, 0.32, 0);
    bag.cyl('hide', 0.1, 0.32, 0.1, 0, -0.06, 0);
    for (const y of [-0.42, 0.55, 0.98]) bag.tor('bronze', 0.085, 0.085, 0.085, 0, y, 0, Math.PI / 2, 0, 0);
    bag.box('metal', 0.54, 0.34, 0.32, 0, 1.18, 0);
    bag.box('bronze', 0.6, 0.1, 0.36, 0, 1.18, 0);
    bag.box('bronze', 0.12, 0.38, 0.36, 0, 1.18, 0);
    for (const sx of [-1, 1]) { bag.cone('metal', 0.12, 0.24, 0.12, sx * 0.36, 1.18, 0, 0, 0, sx * -Math.PI / 2); bag.oct('glow', 0.07, 0.09, 0.05, sx * 0.17, 1.18, 0.17); }
    bag.cone('bronze', 0.075, 0.2, 0.075, 0, 1.44, 0);
    bag.cone('metal', 0.07, 0.26, 0.07, 0, -0.62, 0, Math.PI, 0, 0);
    return;
  }
  if (kind === 'sabre' || hasShield) {
    bag.cyl('hide', 0.055, 0.36, 0.055, 0, -0.04, 0);
    bag.tor('bronze', 0.07, 0.07, 0.07, 0, 0.14, 0, Math.PI / 2, 0, 0);
    bag.oct('glow', 0.06, 0.08, 0.05, 0, -0.26, 0);
    bag.box('metal', 0.42, 0.075, 0.11, 0, 0.17, 0);
    bag.box('bronze', 0.44, 0.03, 0.13, 0, 0.17, 0);
    bag.box('metal', 0.11, 0.92, 0.045, 0.06, 0.64, 0, 0, 0, -0.08);
    bag.box('bronze', 0.035, 0.8, 0.055, 0.02, 0.62, 0, 0, 0, -0.08);
    bag.cone('metal', 0.1, 0.28, 0.04, 0.15, 1.22, 0, 0, 0, -0.32);
    bag.oct('glow', 0.04, 0.3, 0.02, 0.075, 0.7, 0.045, 0, 0, -0.08);
    return;
  }
  // Sword: wide gold-and-steel blade with a fuller and rune gems.
  bag.cyl('hide', 0.06, 0.42, 0.06, 0, -0.06, 0);
  for (const y of [-0.24, 0.12]) bag.tor('bronze', 0.075, 0.075, 0.075, 0, y, 0, Math.PI / 2, 0, 0);
  bag.oct('glow', 0.075, 0.1, 0.06, 0, -0.32, 0);
  bag.box('metal', 0.64, 0.095, 0.14, 0, 0.18, 0);
  bag.box('bronze', 0.68, 0.035, 0.16, 0, 0.18, 0);
  for (const sx of [-1, 1]) { bag.cone('bronze', 0.075, 0.2, 0.075, sx * 0.36, 0.18, 0, 0, 0, sx * -Math.PI / 2); bag.oct('glow', 0.055, 0.07, 0.05, sx * 0.17, 0.18, 0.085); }
  bag.box('metal', 0.19, 1.15, 0.06, 0, 0.82, 0);
  bag.box('metal', 0.15, 0.26, 0.055, 0, 1.5, 0, 0, 0, 0);
  bag.cone('metal', 0.105, 0.34, 0.06, 0, 1.68, 0);
  bag.box('bronze', 0.05, 1.05, 0.07, 0, 0.82, 0);
  bag.box('bronze', 0.22, 0.06, 0.075, 0, 1.24, 0);
  bag.oct('glow', 0.04, 0.32, 0.02, 0, 0.74, 0.045);
}

/** Round shield with a bronze rim, glowing boss and studs, strapped to an arm. */
export function buildShield(bag: PartBag): void {
  bag.cyl('metal', 0.44, 0.08, 0.44, 0, 0, 0, Math.PI / 2, 0, 0);
  bag.tor('bronze', 0.44, 0.44, 0.46, 0, 0, 0.025);
  bag.tor('metal', 0.3, 0.3, 0.32, 0, 0, 0.045);
  bag.ell('bronze', 0.15, 0.15, 0.08, 0, 0, 0.065);
  bag.oct('glow', 0.1, 0.12, 0.06, 0, 0, 0.105);
  for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; bag.ell('bronze', 0.042, 0.042, 0.03, Math.cos(a) * 0.36, Math.sin(a) * 0.36, 0.06); }
  bag.box('hide', 0.09, 0.38, 0.05, 0, 0, -0.055);
  bag.box('metal', 0.2, 0.055, 0.04, 0, 0.14, -0.045);
}

/** Clawed hand or paw: each curved bone claw is rooted in a raised knuckle socket on the paw. */
export function addClaws(bag: PartBag, x: number, y: number, z: number, count: number, spread: number, len: number, r: number, dirZ = 1): void {
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0 : (i / (count - 1)) * 2 - 1;
    const bx = x + t * spread * 0.5, bz = z + dirZ * len * 0.1;
    // Knuckle socket (bone, merged into the existing bone slot: no extra draw call).
    bag.socket('claw', 'bone', bx, y, bz, r, `claw${i}`);
    bag.cone('bone', r, len, r, bx, y - r * 0.15, z + dirZ * len * 0.4, dirZ > 0 ? Math.PI / 2 - 0.5 : -Math.PI / 2 + 0.5, 0, t * 0.16);
  }
}

/** Family-specific surface accents (rime shards, leaves, embers, star gems...), so two creatures of the same
 *  body plan in different habitats read as different animals. */
export function addFamilyAccents(K: Kit, bag: PartBag, x: number, y: number, z: number, spread: number, count: number): void {
  const fam = K.family;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + 0.4;
    const px = x + Math.cos(a) * spread * 0.6, pz = z + Math.sin(a) * spread * 0.45, py = y + (i % 2) * 0.08;
    switch (fam) {
      case 'frost': case 'alpine': bag.oct('glow', 0.06, 0.16, 0.06, px, py + 0.1, pz, 0.2 * (i % 2), 0, 0.3); break;
      case 'forest': case 'mire': bag.cone('hide', 0.11, 0.26, 0.09, px, py + 0.06, pz, 0.5, a, 0.2); bag.ell('dark', 0.1, 0.06, 0.1, px, py, pz); break;
      case 'ember': bag.oct('glow', 0.05, 0.1, 0.05, px, py + 0.04, pz); bag.ell('dark', 0.11, 0.07, 0.1, px, py - 0.02, pz); break;
      case 'storm': bag.cone('bronze', 0.04, 0.2, 0.04, px, py + 0.12, pz, 0, 0, 0.2 * (i % 2 ? 1 : -1)); break;
      case 'astral': bag.oct('glow', 0.07, 0.11, 0.07, px, py + 0.1, pz, 0, a, 0.2); break;
      case 'sun': case 'desert': bag.cone('bone', 0.06, 0.22, 0.06, px, py + 0.1, pz, 0.3, a, 0.5); break;
    }
  }
}
