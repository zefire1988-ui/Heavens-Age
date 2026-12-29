// Shared medieval building kit for towns, citadel houses and monuments.
// Every wall, plinth, gable, timber frame, roof, door and window uses the CC0 stone, slate and timber maps
// (with the built-in fallback on every preset). Lanterns are small iron frames with a warm core and a small glow.
import * as THREE from 'three';
import { stdMat, glowSpriteMat } from '../core/materials';
import { getTextures } from '../core/textures';
import { useSurface, markPlain, type WorldMapName } from '../core/worldTex';

// Window glass materials, so the day-night clock can light them up from dusk to dawn (emissive rises with night).
const glassMats = new Set<THREE.MeshStandardMaterial>();
export function registerWindowGlass(m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  glassMats.add(m);
  return m;
}
let lastGlassNight = -1;
/** Sets the window glow for the current night factor (0 day, 1 deep night). Cheap: only uniform values change. */
export function setWindowGlow(night: number): void {
  if (Math.abs(night - lastGlassNight) < 0.01) return;
  lastGlassNight = night;
  const k = Math.max(0, Math.min(1, night));
  const ei = 0.45 + 2.9 * k * k + 0.5 * k;
  for (const m of glassMats) m.emissiveIntensity = ei;
}
// Shared wind time for the hanging cloth (banners). World copies its clock in every frame.
const bannerTime = { value: 0 };
const bannerWind = { value: 1 };
export function setBannerWind(timeU: { value: number }, windU: { value: number }): void {
  bannerTime.value = timeU.value;
  bannerWind.value = windU.value;
}

export interface MonHelpers {
  mat: (key: string, color: number, roughness?: number, metalness?: number, emissive?: number, emissiveIntensity?: number, extra?: any) => THREE.MeshStandardMaterial;
  glowSprite: (parent: THREE.Object3D, color: number, scale: number, x: number, y: number, z: number, opacity?: number) => THREE.Sprite;
  box: (parent: THREE.Object3D, m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, ry?: number, rx?: number, rz?: number, shadow?: boolean) => THREE.Mesh;
  cyl: (parent: THREE.Object3D, m: THREE.Material, rt: number, rb: number, h: number, x: number, y: number, z: number, seg?: number, rx?: number, ry?: number, rz?: number, shadow?: boolean) => THREE.Mesh;
  sphere: (parent: THREE.Object3D, m: THREE.Material, r: number, x: number, y: number, z: number, sx?: number, sy?: number, sz?: number, shadow?: boolean) => THREE.Mesh;
}
export interface SpinItem { obj: THREE.Object3D; sx: number; sy: number; sz: number; baseY: number; bob: number; }

/** The same helpers that World uses, built from the shared material cache (also used by the building tests). */
export function makeHelpers(): MonHelpers {
  const mat: MonHelpers['mat'] = (key, color, roughness = 0.8, metalness = 0.1, emissive = 0x000000, emissiveIntensity = 0, extra = {}) =>
    stdMat(`w_${key}_${color}_${roughness}_${metalness}_${emissive}_${emissiveIntensity}`, { color, roughness, metalness, emissive, emissiveIntensity, envMapIntensity: 0.8, ...extra });
  const glowSprite: MonHelpers['glowSprite'] = (parent, color, scale, x, y, z, opacity = 0.8) => {
    const s = new THREE.Sprite(glowSpriteMat(color, opacity));
    s.position.set(x, y, z); s.scale.set(scale, scale, 1);
    parent.add(s);
    return s;
  };
  const box: MonHelpers['box'] = (parent, m, w, h, d, x, y, z, ry = 0, rx = 0, rz = 0, shadow = true) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, rz); mesh.castShadow = shadow; mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const cyl: MonHelpers['cyl'] = (parent, m, rt, rb, h, x, y, z, seg = 12, rx = 0, ry = 0, rz = 0, shadow = true) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
    mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, rz); mesh.castShadow = shadow; mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const sphere: MonHelpers['sphere'] = (parent, m, r, x, y, z, sx = 1, sy = 1, sz = 1, shadow = true) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 10), m);
    mesh.position.set(x, y, z); mesh.scale.set(sx, sy, sz); mesh.castShadow = shadow; mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  return { mat, glowSprite, box, cyl, sphere };
}

/** Textured "building" material: standard material + CC0 map + built-in fallback map. */
export function surfaceMat(H: MonHelpers, key: string, color: number, rough: number, metal: number, kind: WorldMapName, repeat: number, ns: number, emissive = 0x000000, ei = 0): THREE.MeshStandardMaterial {
  const m = H.mat(key, color, rough, metal, emissive, ei);
  useSurface(m, kind, repeat, ns);
  return m;
}

export interface BuildMats {
  wall: THREE.MeshStandardMaterial; stone: THREE.MeshStandardMaterial; roof: THREE.MeshStandardMaterial;
  timber: THREE.MeshStandardMaterial; door: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial; iron: THREE.MeshStandardMaterial; gold?: THREE.MeshStandardMaterial;
  fire?: THREE.MeshStandardMaterial;
}

export interface BuildColours { wall: number; stone: number; roof: number; timber?: number; door?: number; glassGlow?: number; fire?: number; gold?: number; }

/** Full set of house materials: textured wall, stone, slate roof, timber and door; colour-only glass, iron and gold trim. */
export function makeBuildingMats(H: MonHelpers, prefix: string, c: BuildColours, rep: Partial<Record<'wall' | 'stone' | 'roof' | 'timber' | 'door', number>> = {}): BuildMats {
  return {
    wall: surfaceMat(H, `${prefix}_wall`, c.wall, 0.88, 0.03, 'wall', rep.wall ?? 4.0, 0.9),
    stone: surfaceMat(H, `${prefix}_stone`, c.stone, 0.9, 0.06, 'cliff', rep.stone ?? 3.6, 0.9),
    roof: surfaceMat(H, `${prefix}_roof`, c.roof, 0.7, 0.12, 'roof', rep.roof ?? 3.2, 0.95),
    timber: surfaceMat(H, `${prefix}_timber`, c.timber ?? 0x4a3424, 0.86, 0.04, 'wood', rep.timber ?? 2.2, 0.85),
    door: surfaceMat(H, `${prefix}_door`, c.door ?? 0x3a2a1c, 0.8, 0.05, 'wood', rep.door ?? 1.4, 0.85),
    glass: registerWindowGlass(markPlain(H.mat(`${prefix}_glass`, 0x2c2118, 0.35, 0.1, c.glassGlow ?? 0xffb050, 0.6))),
    iron: markPlain(H.mat('bld_iron', 0x1c1e24, 0.55, 0.72)),
    ...(c.gold !== undefined ? { gold: markPlain(H.mat(`${prefix}_gold`, c.gold, 0.3, 0.9, 0x2a1a00, 0.2)) } : {}),
    ...(c.fire !== undefined ? { fire: markPlain(H.mat(`${prefix}_fire`, c.fire, 0.4, 0.1, c.fire, 2.4)) } : {})
  };
}

let lampMatCache: { iron: THREE.MeshStandardMaterial; core: THREE.MeshStandardMaterial } | null = null;
function lampMats(H: MonHelpers): { iron: THREE.MeshStandardMaterial; core: THREE.MeshStandardMaterial } {
  if (!lampMatCache) lampMatCache = { iron: markPlain(H.mat('lamp_iron', 0x1c1e24, 0.55, 0.72)), core: markPlain(H.mat('lamp_core', 0xffe2a8, 0.4, 0.0, 0xffb050, 2.0)) };
  return lampMatCache;
}

/** Low-poly glowing lamp core (same extents as the old 16x10 sphere, about a third of the triangles). */
function lampCore(g: THREE.Group, mat: THREE.Material, r: number, sy: number, y = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), mat);
  mesh.position.set(0, y, 0); mesh.scale.set(1, sy, 1); mesh.castShadow = false; mesh.receiveShadow = false;
  g.add(mesh);
  return mesh;
}

/** Distance from a lantern group origin down to the underside of its base plate at scale 1. Place a standing
 *  lantern at surfaceY + LANTERN_FOOT * s so its base plate rests flush on the stone or paving. */
export const LANTERN_FOOT = 0.445;

/**
 * Small iron lantern: hipped cap, base plate, four corner bars and two hoops around a warm glass core,
 * plus a small warm glow. Size at s = 1 is about 0.6 x 1.04 x 0.6 m (frame) with a 0.27 m core.
 * It is always on, so it looks the same by day and by night. The origin is the lantern centre.
 */
export function addLantern(parent: THREE.Object3D, H: MonHelpers, x: number, y: number, z: number, s = 1, color = 0xffc878): THREE.Group {
  const lm = lampMats(H);
  const g = new THREE.Group(); g.position.set(x, y, z); g.scale.setScalar(s); g.userData.lantern = true; parent.add(g);
  const fr = (m: THREE.Mesh): THREE.Mesh => { m.userData.lampPart = 'frame'; m.castShadow = false; return m; };
  fr(H.cyl(g, lm.iron, 0.05, 0.3, 0.24, 0, 0.47, 0, 4, 0, Math.PI / 4, 0, false));
  fr(H.cyl(g, lm.iron, 0.2, 0.26, 0.09, 0, -0.4, 0, 6, 0, 0, 0, false));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) fr(H.box(g, lm.iron, 0.045, 0.74, 0.045, sx * 0.21, 0, sz * 0.21, 0, 0, 0, false));
  for (const sy of [-1, 1]) for (const sz of [-1, 1]) fr(H.box(g, lm.iron, 0.5, 0.05, 0.05, 0, sy * 0.31, sz * 0.21, 0, 0, 0, false));
  for (const sy of [-1, 1]) for (const sx of [-1, 1]) fr(H.box(g, lm.iron, 0.05, 0.05, 0.5, sx * 0.21, sy * 0.31, 0, 0, 0, 0, false));
  const core = lampCore(g, lm.core, 0.135, 1.15); core.userData.lampPart = 'core';
  const glow = H.glowSprite(g, color, 1.9, 0, 0.0, 0, 0.5); glow.userData.lampPart = 'glow';
  return g;
}

/** Iron fire stand (brazier): foot, post and bowl with a small ember core and a small warm glow. Always on. */
export function addBrazier(parent: THREE.Object3D, H: MonHelpers, x: number, y: number, z: number, s = 1, color = 0xffb060): THREE.Group {
  const lm = lampMats(H);
  const g = new THREE.Group(); g.position.set(x, y, z); g.scale.setScalar(s); g.userData.brazier = true; parent.add(g);
  const fr = (m: THREE.Mesh): THREE.Mesh => { m.userData.lampPart = 'frame'; m.castShadow = false; return m; };
  fr(H.cyl(g, lm.iron, 0.26, 0.34, 0.1, 0, 0.05, 0, 8, 0, 0, 0, false));
  fr(H.cyl(g, lm.iron, 0.1, 0.16, 0.95, 0, 0.57, 0, 8, 0, 0, 0, false));
  fr(H.cyl(g, lm.iron, 0.64, 0.34, 0.42, 0, 1.22, 0, 10, 0, 0, 0, false));
  const core = lampCore(g, lm.core, 0.24, 0.6, 1.27); core.userData.lampPart = 'core';
  const glow = H.glowSprite(g, color, 2.2, 0, 1.36, 0, 0.5); glow.userData.lampPart = 'glow';
  return g;
}

/** Woven cloth map for banners and pennants (generated in code, no download): base colour, weave, hanging folds, trim border and a diamond emblem. */
export function bannerClothTexture(base: number, trim: number, seed = 0): THREE.CanvasTexture {
  const S = 512; const cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d')!;
  const b = new THREE.Color(base), t = new THREE.Color(trim);
  g.fillStyle = `#${b.getHexString()}`; g.fillRect(0, 0, S, S);
  // Warp and weft threads in alternating bands, then soft hanging folds.
  for (let y = 0; y < S; y += 2) { g.fillStyle = `rgba(0,0,0,${0.05 + 0.03 * ((y * 7 + seed) % 3 === 0 ? 1 : 0)})`; g.fillRect(0, y, S, 1); }
  for (let x = 0; x < S; x += 3) { g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(x, 0, 1, S); }
  for (let x = 0; x < S; x++) { const f = 0.5 + 0.5 * Math.sin((x / S) * Math.PI * 6 + seed * 1.7); g.fillStyle = `rgba(0,0,0,${(0.18 * (1 - f)).toFixed(3)})`; g.fillRect(x, 0, 1, S); }
  // Fine embroidery border and woven diamond emblem.
  g.strokeStyle = `#${t.getHexString()}`; g.lineWidth = 26; g.strokeRect(22, 22, S - 44, S - 44);
  g.lineWidth = 5; g.strokeRect(42, 42, S - 84, S - 84);
  g.fillStyle = `#${t.getHexString()}`; g.beginPath(); g.moveTo(S / 2, 116); g.lineTo(S - 132, S / 2); g.lineTo(S / 2, S - 116); g.lineTo(132, S / 2); g.closePath(); g.fill();
  g.fillStyle = `#${b.clone().multiplyScalar(0.72).getHexString()}`; g.beginPath(); g.moveTo(S / 2, 180); g.lineTo(S - 196, S / 2); g.lineTo(S / 2, S - 180); g.lineTo(196, S / 2); g.closePath(); g.fill();
  g.fillStyle = `#${t.getHexString()}`; g.beginPath(); g.arc(S / 2, S / 2, 38, 0, Math.PI * 2); g.fill();
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.needsUpdate = true; return tex;
}

/** Painted wooden board map for service signs (generated in code): planks, a paint coat and a simple emblem per role. */
export function signBoardTexture(kind: 'arena' | 'daily' | 'general', seed = 0): THREE.CanvasTexture {
  const S = 128; const cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d')!;
  // planks
  const plank = 32;
  for (let i = 0; i < 4; i++) {
    const l = 0.82 + 0.1 * Math.abs(Math.sin(i * 2.3 + seed));
    g.fillStyle = `rgb(${(132 * l) | 0},${(96 * l) | 0},${(58 * l) | 0})`; g.fillRect(0, i * plank, S, plank);
    g.fillStyle = 'rgba(28,18,10,0.85)'; g.fillRect(0, i * plank, S, 2);
    for (let k = 0; k < 9; k++) { g.fillStyle = `rgba(40,26,14,${0.12 + 0.1 * ((k + i) % 2)})`; g.fillRect(((k * 37 + i * 11 + seed * 13) % S), i * plank + 5 + (k % 3) * 7, 22, 1); }
  }
  const px = 14, py = 14, pw = S - 28, ph = S - 28;
  if (kind === 'arena') {
    g.fillStyle = '#5a1c18'; g.fillRect(px, py, pw, ph);
    g.strokeStyle = '#e0b04a'; g.lineWidth = 6; g.strokeRect(px + 4, py + 4, pw - 8, ph - 8);
    // crossed swords
    g.strokeStyle = '#f0d080'; g.lineWidth = 7; g.lineCap = 'round';
    g.beginPath(); g.moveTo(34, 34); g.lineTo(S - 34, S - 34); g.stroke();
    g.beginPath(); g.moveTo(S - 34, 34); g.lineTo(34, S - 34); g.stroke();
    g.strokeStyle = '#b8862a'; g.lineWidth = 5;
    g.beginPath(); g.moveTo(30, 44); g.lineTo(44, 30); g.stroke(); g.beginPath(); g.moveTo(S - 44, 30); g.lineTo(S - 30, 44); g.stroke();
  } else if (kind === 'daily') {
    g.fillStyle = '#e6d8b4'; g.fillRect(px, py, pw, ph);
    g.fillStyle = '#3a2a1a'; g.font = 'bold 18px serif'; g.fillText('NOTICES', 26, 36);
    g.fillStyle = 'rgba(52,36,20,0.8)';
    for (let i = 0; i < 5; i++) g.fillRect(24, 48 + i * 13, S - 48 - (i % 2) * 18, 4);
    g.fillStyle = '#9a2a22'; g.fillRect(24, 24, 74, 6);
  } else {
    g.fillStyle = '#3a2e22'; g.fillRect(px, py, pw, ph);
    g.strokeStyle = '#c8a45a'; g.lineWidth = 5; g.strokeRect(px + 4, py + 4, pw - 8, ph - 8);
  }
  // weathering specs
  for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(20,12,6,${0.08 + 0.1 * ((i * 7) % 3) / 3})`; g.fillRect((i * 53 + seed * 17) % S, (i * 29 + seed * 11) % S, 2, 2); }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.needsUpdate = true; return tex;
}

/** Cloth banner material: woven map in the continent banner colour with the trim colour emblem, a soft cloth sheen and
 *  a vertex-shader wind ripple that moves the hanging end. Marked plain for the audit (the woven map is its texture). */
export function bannerMaterial(H: MonHelpers, key: string, base: number, trim: number, glow = 0, glowInt = 0.12, seed = 0): THREE.MeshStandardMaterial {
  void H; void key;
  const m = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0.82, metalness: 0.02, emissive: glow, emissiveIntensity: glowInt,
    map: bannerClothTexture(base, trim, seed), normalMap: getTextures().clothNormal, normalScale: new THREE.Vector2(0.9, 0.9),
    sheen: 0.55, sheenRoughness: 0.48, sheenColor: new THREE.Color(trim).lerp(new THREE.Color(0xffffff), 0.55), envMapIntensity: 0.35
  });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uBTime = bannerTime; sh.uniforms.uBWind = bannerWind;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uBTime; uniform float uBWind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float bHang = smoothstep(0.05, 0.95, 1.0 - uv.y);
        transformed.z += sin(uBTime * 1.9 + position.x * 1.6 + position.y * 0.7) * 0.085 * uBWind * bHang;
        transformed.x += cos(uBTime * 1.35 + position.y * 1.3) * 0.032 * uBWind * bHang;`);
  };
  m.customProgramCacheKey = () => 'banner-wind';
  return markPlain(m);
}

/** Gable triangle wall (in the local XY plane at depth z), textured with the wall material. */
function gableTri(parent: THREE.Object3D, mat: THREE.Material, w: number, rise: number, eaveY: number, z: number, back: boolean): THREE.Mesh {
  const geo = new THREE.BufferGeometry();
  const x0 = -w / 2, x1 = w / 2, zz = back ? z - 0.02 : z + 0.02;
  const pos = back ? [x1, eaveY, zz, x0, eaveY, zz, 0, eaveY + rise, zz] : [x0, eaveY, zz, x1, eaveY, zz, 0, eaveY + rise, zz];
  const uv = back ? [1, 0, 0, 0, 0.5, 1] : [0, 0, 1, 0, 0.5, 1];
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; parent.add(m);
  return m;
}

/** Framed, recessed window unit facing local +z: timber frame bars proud of the wall, dark pane set back, mullion and sill. */
export function addWindow(parent: THREE.Object3D, H: MonHelpers, st: BuildMats, x: number, y: number, z: number, ry = 0, ww = 0.95, wh = 1.4): THREE.Group {
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; parent.add(g);
  const ft = 0.2;
  H.box(g, st.timber, ww + ft * 2, ft, 0.3, 0, wh / 2 + ft / 2, 0.05);
  H.box(g, st.timber, ww + ft * 2, ft, 0.3, 0, -wh / 2 - ft / 2, 0.05);
  H.box(g, st.timber, ft, wh, 0.3, -ww / 2 - ft / 2, 0, 0.05, 0, 0, 0, false);
  H.box(g, st.timber, ft, wh, 0.3, ww / 2 + ft / 2, 0, 0.05, 0, 0, 0, false);
  H.box(g, st.glass, ww, wh, 0.06, 0, 0, 0.0, 0, 0, 0, false);
  H.box(g, st.timber, 0.08, wh, 0.1, 0, 0, 0.05, 0, 0, 0, false);
  H.box(g, st.timber, ww, 0.08, 0.1, 0, 0.06, 0.05, 0, 0, 0, false);
  H.box(g, st.timber, ww + 0.56, 0.1, 0.42, 0, -wh / 2 - ft - 0.05, 0.1, 0, 0, 0, false);
  return g;
}

/** Gable roof with two slate slabs, ridge beam, wall-material gable triangles, king posts, collar beams and bargeboards. Ridge runs along z. */
export function addGableRoof(parent: THREE.Object3D, H: MonHelpers, st: BuildMats, o: { w: number; d: number; eaveY: number; rise: number; over?: number; overZ?: number }): void {
  const over = o.over ?? 0.5, overZ = o.overZ ?? 0.6;
  const half = o.w / 2 + over, rise = o.rise, eaveY = o.eaveY;
  const ang = Math.atan2(rise, half), slope = Math.hypot(half, rise) + 0.3;
  for (const sx of [-1, 1]) H.box(parent, st.roof, slope, 0.3, o.d + overZ * 2, sx * half / 2, eaveY + rise / 2 + 0.2, 0, 0, 0, -sx * ang);
  H.box(parent, st.timber, 0.46, 0.4, o.d + overZ * 2 + 0.12, 0, eaveY + rise + 0.34, 0, 0, 0, 0, false);
  for (const sz of [-1, 1]) {
    const zf = sz * (o.d / 2);
    gableTri(parent, st.wall, o.w, rise, eaveY, zf, sz < 0);
    H.box(parent, st.timber, o.w * 0.52, 0.3, 0.32, 0, eaveY + rise * 0.42, zf + sz * 0.08, 0, 0, 0, false);
    H.box(parent, st.timber, 0.32, rise * 0.58, 0.3, 0, eaveY + rise * 0.42 + rise * 0.29, zf + sz * 0.08, 0, 0, 0, false);
    for (const sx of [-1, 1]) H.box(parent, st.timber, slope + 0.2, 0.34, 0.26, sx * half / 2, eaveY + rise / 2, zf + sz * 0.16, 0, 0, -sx * ang);
  }
  // Small framed window in the front gable.
  addWindow(parent, H, st, 0, eaveY + rise * 0.2, o.d / 2 + 0.02, 0, 0.6, 0.8);
}

export type RoofKind = 'gable' | 'dome' | 'spire' | 'flat';
export interface HouseOpts {
  w: number; d: number; h: number; roofKind?: RoofKind;
  special?: 'house' | 'forge' | 'bank' | 'guild' | 'inn' | 'hall';
  lanternScale?: number; lanternColor?: number; lanterns?: boolean;
}

/**
 * Real medieval house on local ground y = 0, front toward +z: stone plinth with a step, stone ground storey with
 * corner stones, timber-framed upper storey, recessed plank door with iron straps, framed recessed windows and a
 * slate gable roof (or the biome's dome / spire / flat roof). Two small door lanterns.
 */
export function buildHouse(g: THREE.Group, H: MonHelpers, st: BuildMats, o: HouseOpts): void {
  const { w, d, h } = o; const roofKind = o.roofKind ?? 'gable';
  g.userData.house = true;
  const plinth = 1.4, baseH = Math.min(2.4, h * 0.38), upH = h - baseH, face = d / 2;
  const sillY = plinth + baseH, eaveY = plinth + h;
  // Plinth and stone ground storey with corner stones.
  H.box(g, st.stone, w + 1.0, plinth, d + 1.0, 0, plinth / 2, 0);
  H.box(g, st.stone, w + 0.16, baseH, d + 0.16, 0, plinth + baseH / 2, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) H.box(g, st.stone, 0.6, baseH + 0.06, 0.6, sx * (w / 2 - 0.1), plinth + baseH / 2, sz * (d / 2 - 0.1), 0, 0, 0, false);
  // Upper storey wall, sill beam and top plate.
  H.box(g, st.wall, w, upH, d, 0, sillY + upH / 2, 0);
  H.box(g, st.timber, w + 0.28, 0.4, d + 0.28, 0, sillY, 0);
  H.box(g, st.timber, w + 0.34, 0.42, d + 0.34, 0, eaveY - 0.21, 0);
  // Corner posts and studs.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) H.box(g, st.timber, 0.42, upH, 0.42, sx * (w / 2 - 0.02), sillY + upH / 2, sz * (d / 2 - 0.02));
  const studH = upH - 0.86, studY = sillY + upH / 2;
  for (const sz of [-1, 1]) for (const fx of [-0.2, 0, 0.2]) H.box(g, st.timber, 0.3, studH, 0.3, fx * w, studY, sz * (face + 0.03), 0, 0, 0, false);
  for (const sx of [-1, 1]) H.box(g, st.timber, 0.3, studH, 0.3, sx * (w / 2 + 0.03), studY, 0, 0, 0, 0, false);
  // Door: stone jambs and lintel proud of the wall, two recessed plank leaves with iron straps, stone step.
  const dw = Math.min(2.2, w * 0.2), dh = Math.max(1.9, baseH - 0.3);
  for (const sx of [-1, 1]) H.box(g, st.stone, 0.34, dh + 0.1, 0.56, sx * (dw / 2 + 0.17), plinth + dh / 2, face + 0.13);
  H.box(g, st.stone, dw + 1.0, 0.4, 0.68, 0, plinth + dh + 0.2, face + 0.15, 0, 0, 0, false);
  for (const sx of [-1, 1]) H.box(g, st.door, dw / 2 - 0.03, dh, 0.14, sx * dw / 4, plinth + dh / 2, face + 0.02, 0, 0, 0, false);
  for (const k of [0.26, 0.54, 0.82]) H.box(g, st.iron, dw - 0.14, 0.11, 0.05, 0, plinth + dh * k, face + 0.11, 0, 0, 0, false);
  H.box(g, st.stone, dw + 1.4, 0.26, 0.85, 0, 0.13, face + 0.85);
  // Windows: two on the front, one on each side, all in the upper storey.
  const wy = sillY + upH * 0.52, winX = w / 2 - 2.2;
  for (const sx of [-1, 1]) addWindow(g, H, st, sx * winX, wy, face + 0.01, 0);
  for (const sx of [-1, 1]) addWindow(g, H, st, sx * (w / 2 + 0.01), wy, 0, sx * Math.PI / 2);
  // Roof.
  if (roofKind === 'gable') addGableRoof(g, H, st, { w, d, eaveY, rise: w * 0.4, over: 0.5, overZ: 0.55 });
  else if (roofKind === 'dome') {
    H.sphere(g, st.roof, w * 0.36, 0, eaveY, 0, 1, 0.72, 1);
    H.cyl(g, st.timber, 0.14, 0.2, 1.6, 0, eaveY + w * 0.27 + 0.7, 0, 6);
  } else if (roofKind === 'spire') {
    const roof = new THREE.Mesh(new THREE.ConeGeometry(w * 0.5, 10, 6), st.roof); roof.position.y = eaveY + 5; roof.castShadow = true; g.add(roof);
    H.cyl(g, st.timber, w * 0.52, w * 0.52, 0.36, 0, eaveY + 0.18, 0, 6);
  } else {
    H.box(g, st.roof, w + 0.5, 0.36, d + 0.5, 0, eaveY + 0.18, 0);
    for (let k = -2; k <= 2; k++) for (const sz of [-1, 1]) H.box(g, st.timber, 0.5, 0.8, 0.5, k * (w / 5), eaveY + 0.7, sz * (face + 0.05), 0, 0, 0, false);
  }
  // Two small iron lanterns beside the door, on short iron arms.
  if (o.lanterns !== false) {
    const s = o.lanternScale ?? 1.0, lx = Math.min(dw / 2 + 1.0, w / 2 - 0.9), ly = plinth + 2.95, lz = face + 0.6;
    for (const sx of [-1, 1]) {
      H.box(g, st.iron, 0.07, 0.07, 0.62, sx * lx, ly + 0.66 * s, face + 0.32, 0, 0, 0, false);
      addLantern(g, H, sx * lx, ly, lz, s, o.lanternColor ?? 0xffc878);
    }
  }
}

// ---------------- Audits (run at runtime and in tests) ----------------
export interface MatRow { key: string; colour: string; kind: string | null; map: boolean; normalMap: boolean; meshes: number; plain: boolean; }
export interface BuildingAudit { rows: MatRow[]; issues: string[]; textured: number; plainMeshes: number; unregistered: number; }

function decor(o: THREE.Object3D): boolean {
  let p: THREE.Object3D | null = o;
  while (p) { if (p.userData && (p.userData.decor || p.userData.lantern || p.userData.brazier)) return true; p = p.parent; }
  return false;
}

/** Lists every material used by building meshes and reports walls, roofs, gables or trims left without a map. */
export function auditBuildingMaterials(root: THREE.Object3D): BuildingAudit {
  const byMat = new Map<THREE.Material, MatRow>();
  const issues: string[] = [];
  let textured = 0, plainMeshes = 0, unregistered = 0;
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material || Array.isArray(mesh.material)) return;
    if (decor(mesh)) return;
    const m = mesh.material as THREE.MeshStandardMaterial;
    if (!m.color) return;
    const kind: string | null = m.userData.__bld || null;
    const plain = !!m.userData.__plain;
    let row = byMat.get(m);
    if (!row) {
      row = { key: `${m.type} #${m.color.getHexString()}${kind ? ' [' + kind + ']' : ''}${plain ? ' (plain)' : ''}`, colour: '#' + m.color.getHexString(), kind, map: !!m.map, normalMap: !!m.normalMap, meshes: 0, plain };
      byMat.set(m, row);
    }
    // Merged citadel meshes stand for all the pieces that were folded into them.
    const pieces = Math.max(1, (mesh.userData.mergedCount as number) || 1);
    row.meshes += pieces;
    if (kind) {
      textured += pieces;
    } else if (plain) plainMeshes += pieces;
    else { unregistered++; if (unregistered <= 6) issues.push(`unregistered colour-only material ${row.key} on ${mesh.geometry.type}`); }
  });
  for (const row of byMat.values()) {
    if (row.kind && (!row.map || !row.normalMap)) issues.push(`building material ${row.key} has no ${row.map ? 'normal map' : 'colour map'} (${row.meshes} meshes)`);
  }
  return { rows: [...byMat.values()].sort((a, b) => b.meshes - a.meshes), issues, textured, plainMeshes, unregistered };
}

/** Checks every lantern and brazier group: the glowing core mesh must fit inside its iron frame, and its glow stays small. */
export function auditLanterns(root: THREE.Object3D): { count: number; issues: string[] } {
  root.updateMatrixWorld(true);
  const issues: string[] = [];
  let count = 0;
  root.traverse((o) => {
    if (!(o.userData && (o.userData.lantern || o.userData.brazier))) return;
    count++;
    // Merged citadels fold lamp frames and cores into two shared buckets; the group keeps the count and was audited before merging.
    if (o.userData.lanternMerged) return;
    const fb = new THREE.Box3(), cb = new THREE.Box3(); let hasFrame = false, hasCore = false, glow = 0;
    o.traverse((c) => {
      const part = c.userData?.lampPart as string | undefined;
      if (part === 'frame') { fb.union(new THREE.Box3().setFromObject(c)); hasFrame = true; }
      else if (part === 'core') { cb.union(new THREE.Box3().setFromObject(c)); hasCore = true; }
      else if ((c as THREE.Sprite).isSprite) glow = Math.max(glow, c.scale.x);
    });
    const label = o.userData.lantern ? 'lantern' : 'brazier';
    if (!hasFrame || !hasCore) { issues.push(`${label}: missing frame or core mesh`); return; }
    const fs = fb.getSize(new THREE.Vector3());
    const fits = cb.min.x >= fb.min.x - 1e-3 && cb.max.x <= fb.max.x + 1e-3 && cb.min.y >= fb.min.y - 1e-3 && cb.max.y <= fb.max.y + 1e-3 && cb.min.z >= fb.min.z - 1e-3 && cb.max.z <= fb.max.z + 1e-3;
    if (!fits) issues.push(`${label}: glowing core is bigger than its frame (core ${cb.getSize(new THREE.Vector3()).toArray().map((v) => v.toFixed(2))}, frame ${fs.toArray().map((v) => v.toFixed(2))})`);
    if (glow > Math.max(fs.x, fs.y, fs.z) * 2.5 + 1e-3) issues.push(`${label}: glow sprite ${glow.toFixed(2)} m is much bigger than its frame ${Math.max(fs.x, fs.y).toFixed(2)} m`);
  });
  return { count, issues };
}

/** Reports glow sprites that are large enough to read as a flat yellow disc (a lamp halo should stay small). */
export function auditGlows(root: THREE.Object3D, maxScale = 8): { count: number; issues: string[] } {
  let count = 0; const issues: string[] = [];
  root.traverse((o) => {
    const sp = o as THREE.Sprite;
    if (!sp.isSprite || decor(o)) return;
    count++;
    const s = o.scale.x;
    if (s > maxScale) issues.push(`glow sprite ${s.toFixed(1)} m (colour #${sp.material.color.getHexString()})`);
  });
  return { count, issues };
}
