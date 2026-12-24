// Biome citadels: one unique fortified capital per continent, with every service NPC housed inside the walls.
import * as THREE from 'three';
import type { TownDef } from '../../shared/types';
import type { ContinentDef } from '../../shared/types-extra';
import type { NpcInfo } from './world';
import { buildMonument, type MonHelpers, type SpinItem } from './citadelStyles';
import { useSurface } from '../core/worldTex';
import { woodPropGeo } from './props';
import { CITADEL_FLOOR_Y, CITADEL_GATE, worldHeight } from '../../shared/world-data';

/** Stone slab whose top follows terrain + offset (the same height groundHeight returns), with a skirt down into the ground. */
function terrainSlab(parent: THREE.Object3D, mat: THREE.Material, t: TownDef, z0: number, z1: number, halfW: number, offset: number, nx: number, nz: number, skirt = 0.45): void {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const px = (ix: number): number => -halfW + (ix / nx) * halfW * 2;
  const pz = (iz: number): number => z0 + (iz / nz) * (z1 - z0);
  const top = (ix: number, iz: number): number => worldHeight(t.x + px(ix), t.z + pz(iz)) - t.y + offset;
  for (let iz = 0; iz <= nz; iz++) for (let ix = 0; ix <= nx; ix++) {
    const lx = px(ix), lz = pz(iz); pos.push(lx, top(ix, iz), lz); uv.push(lx * 0.22, lz * 0.22);
  }
  const vi = (ix: number, iz: number): number => iz * (nx + 1) + ix;
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
    const a = vi(ix, iz), b = vi(ix + 1, iz), c = vi(ix, iz + 1), d = vi(ix + 1, iz + 1);
    idx.push(a, c, b, b, c, d);
  }
  // Skirt walls along the four edges so the slab never shows a gap above the ground.
  const wall = (pts: [number, number][]): void => {
    const base = pos.length / 3;
    for (const [x, z] of pts) {
      const y = worldHeight(t.x + x, t.z + z) - t.y + offset;
      pos.push(x, y, z); uv.push((x + z) * 0.22, y * 0.22);
      pos.push(x, y - skirt, z); uv.push((x + z) * 0.22, (y - skirt) * 0.22);
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const a = base + i * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, b, c, c, b, d, a, c, b, b, c, d);
    }
  };
  const south: [number, number][] = [], north: [number, number][] = [], west: [number, number][] = [], east: [number, number][] = [];
  for (let ix = 0; ix <= nx; ix++) { south.push([px(ix), z0]); north.push([px(ix), z1]); }
  for (let iz = 0; iz <= nz; iz++) { west.push([-halfW, pz(iz)]); east.push([halfW, pz(iz)]); }
  wall(south); wall(north); wall(west); wall(east);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx); geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh);
}

interface Style { wall: number; stone: number; roof: number; trim: number; glow: number; banner: number; roofKind: 'gable' | 'dome' | 'spire' | 'flat'; }
// One style per continent id 0..8: Vardfjell, Sylvanor, Mirefen, Solmara, Frostspine, Emberreach, Stormreach, Sah'Rim, Aetheris.
export const CITADEL_STYLES: Style[] = [
  { wall: 0x8a6a4a, stone: 0x5a6674, roof: 0x2e4a6a, trim: 0xffc23a, glow: 0xffd58a, banner: 0x1e3a6a, roofKind: 'gable' },
  { wall: 0x7a6a4a, stone: 0x5a6a54, roof: 0x2f6b3a, trim: 0xc8b060, glow: 0xffe6a0, banner: 0x2a5a34, roofKind: 'gable' },
  { wall: 0x4a4a3a, stone: 0x454a44, roof: 0x3a4a34, trim: 0x9cff6a, glow: 0x9cff6a, banner: 0x2a3a2a, roofKind: 'gable' },
  { wall: 0xd2a35a, stone: 0xa8783e, roof: 0xb8863e, trim: 0xffd75a, glow: 0xffd27a, banner: 0x9a5a2a, roofKind: 'flat' },
  { wall: 0xa8c0d6, stone: 0x5a768e, roof: 0x4a7aa8, trim: 0xd8f0ff, glow: 0x8fd8ff, banner: 0x2a5a8a, roofKind: 'spire' },
  { wall: 0x4a3a36, stone: 0x362d2e, roof: 0x2a2224, trim: 0xff9a4a, glow: 0xff8a3a, banner: 0x8a2a1a, roofKind: 'gable' },
  { wall: 0x56745a, stone: 0x48545f, roof: 0x2e3e4e, trim: 0xbfe8ff, glow: 0xbfe8ff, banner: 0x1e3a5a, roofKind: 'spire' },
  { wall: 0xe8dcc4, stone: 0xcdb894, roof: 0x2e8a9a, trim: 0xffc23a, glow: 0xffe8b0, banner: 0x2a6a8a, roofKind: 'dome' },
  { wall: 0x5a54a0, stone: 0x413c70, roof: 0x6a62b8, trim: 0xffe08a, glow: 0xbca8ff, banner: 0x3a2a8a, roofKind: 'spire' }
];

export interface CitadelCtx {
  helpers: MonHelpers;
  spin: SpinItem[];
  npcs: NpcInfo[];
  ownedTownId: string | null;
  owner?: { guildName: string; tax: number } | null;
  event?: { id: string; name: string; icon: string; palette: number[] } | null;
  /** Warm glows that switch on at night (windows, braziers). */
  lamps?: THREE.Sprite[];
}

/** Canvas-text sprite used for the owning guild's name above the citadel banner. */
function bannerTextSprite(text: string, color: string): THREE.Sprite {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 96;
  const c = cv.getContext('2d')!;
  c.font = '700 46px Cinzel, Georgia, serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.lineWidth = 8; c.strokeStyle = 'rgba(6,12,22,0.9)'; c.strokeText(text, 256, 50);
  c.fillStyle = color; c.fillText(text, 256, 50);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sp = new THREE.Sprite(mat); sp.scale.set(15, 2.8, 1); return sp;
}

export function buildCitadel(g: THREE.Group, t: TownDef, c: ContinentDef, ctx: CitadelCtx): void {
  const H = ctx.helpers; const S = CITADEL_STYLES[c.id] ?? CITADEL_STYLES[0];
  const wallM = H.mat('cit_wall_' + c.id, S.wall, 0.86, 0.04);
  const stoneM = H.mat('cit_stone_' + c.id, S.stone, 0.9, 0.06);
  const roofM = H.mat('cit_roof_' + c.id, S.roof, 0.68, 0.14);
  const trimM = H.mat('cit_trim_' + c.id, S.trim, 0.3, 0.9, 0x2a1a00, 0.2);
  const glowM = H.mat('cit_glow_' + c.id, S.glow, 0.4, 0.1, S.glow, 2.6);
  const bannerM = H.mat('cit_banner_' + c.id, S.banner, 0.8, 0.05, S.banner, 0.18);
  const winM = H.mat('cit_win_' + c.id, S.glow, 0.4, 0.0, S.glow, 2.4);
  const darkM = H.mat('cit_dark_' + c.id, 0x1a1c22, 0.8, 0.2);
  // CC0 PBR surfaces on the citadel stone, roof and timber.
  useSurface(wallM, 'wall', 1.8, 0.9); useSurface(stoneM, 'cliff', 1.2, 0.9); useSurface(roofM, 'roof', 2.4, 0.95);
  // Floor materials: the plaza top is one 100 m disc, so it needs its own high repeat to show paving stones.
  const plazaM = H.mat('cit_plaza_' + c.id, S.stone, 0.9, 0.06); useSurface(plazaM, 'wall', 24, 0.9);
  const inlayM = H.mat('cit_inlay_' + c.id, new THREE.Color(S.stone).lerp(new THREE.Color(S.glow), 0.22).getHex(), 0.7, 0.15); useSurface(inlayM, 'cliff', 9, 0.8);
  // Merged wooden props near the plaza edge: crates, barrels and fences (one draw call), turned away from the NPC ring.
  const propM = H.mat('cit_prop_wood', 0x9a7850, 0.86, 0.04); useSurface(propM, 'wood', 1.6, 0.85);
  const props = new THREE.Mesh(woodPropGeo(CITADEL_FLOOR_Y), propM); props.rotation.y = Math.PI; props.castShadow = true; props.receiveShadow = true; g.add(props);
  const lamp = (parent: THREE.Object3D, color: number, scale: number, x: number, y: number, z: number, opacity = 0.7): void => {
    const s = H.glowSprite(parent, color, scale, x, y, z, opacity);
    ctx.lamps?.push(s);
  };

  // Raised stone plaza with a ring inlay. The slab top is exactly CITADEL_FLOOR_Y, the height the player ground function uses.
  const plaza = new THREE.Mesh(new THREE.CylinderGeometry(CITADEL_GATE.radius, CITADEL_GATE.radius + 2, 0.8, 40), plazaM);
  plaza.position.y = CITADEL_FLOOR_Y - 0.4; plaza.receiveShadow = true; g.add(plaza);
  const inner = new THREE.Mesh(new THREE.CylinderGeometry(22, 22, 0.16, 36), inlayM);
  // Inlay ring is flush with the slab top (1 cm proud so it never z-fights).
  inner.position.y = CITADEL_FLOOR_Y - 0.08 + 0.01; inner.receiveShadow = true; g.add(inner);

  // Curtain wall ring (radius 50) with a wide gap at the south for the grand gate.
  const SEG = 18, R = 50;
  for (let i = 0; i < SEG; i++) {
    const a = (i + 0.5) / SEG * Math.PI * 2;
    if (Math.abs(a - Math.PI / 2) < 0.5) continue; // south gate gap
    const x = Math.cos(a) * R, z = Math.sin(a) * R;
    H.box(g, stoneM, 2.6, 9, 18.2, x, 4.7, z, -a - Math.PI / 2 + Math.PI / 2);
    H.box(g, wallM, 4.2, 6.5, 17.4, x, 5.6, z, -a);
    H.box(g, trimM, 4.6, 0.5, 17.8, x, 9.0, z, -a, 0, 0, false);
    if (i % 3 === 0) {
      // Tall watch tower with a battlement and a steep spire.
      const tall = 18 + (i % 2) * 6;
      H.cyl(g, stoneM, 3.4, 4.4, tall, x, tall * 0.5, z, 10);
      H.cyl(g, wallM, 4.4, 4.4, 1.4, x, tall, z, 10);
      for (let k = 0; k < 6; k++) { const a2 = k / 6 * Math.PI * 2; H.box(g, stoneM, 1.0, 1.6, 1.0, x + Math.cos(a2) * 3.7, tall + 1.3, z + Math.sin(a2) * 3.7, 0, 0, 0, false); }
      const cap = new THREE.Mesh(new THREE.ConeGeometry(4.4, 9, 10), i % 2 ? roofM : trimM); cap.position.set(x, tall + 5.6, z); cap.castShadow = true; g.add(cap);
      lamp(g, S.glow, 12, x, tall + 2.0, z, 0.65);
    }
  }
  // Inner skyline: a ring of tall slender towers behind the houses so the citadel reads as a real city silhouette from afar.
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.2;
    if (Math.abs(a - Math.PI / 2) < 0.75) continue;
    const r = 58 + (i % 2) * 6; const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const th = 26 + (i % 3) * 7;
    H.cyl(g, stoneM, 2.6, 3.6, th, x, th * 0.5 + 1, z, 9);
    const spike = new THREE.Mesh(new THREE.ConeGeometry(3.6, 12 + (i % 2) * 4, 8), i % 2 ? roofM : trimM); spike.position.set(x, th + 7 + (i % 2) * 2, z); spike.castShadow = true; g.add(spike);
    lamp(g, S.glow, 9, x, th - 2, z + 0.6, 0.5);
  }

  // Grand gate on the south side: twin towers, arch, portcullis, banners, braziers and guardian statues.
  const gate = new THREE.Group(); gate.position.set(0, CITADEL_FLOOR_Y, R); g.add(gate);
  // Stone landing under the gate and three front steps down to the terrain (top surfaces follow worldHeight,
  // the same heights townFloorAt/groundHeight return), so the player walks up onto the floor with no gap or sinking.
  {
    const G = CITADEL_GATE;
    terrainSlab(g, stoneM, t, G.z0, G.z1, G.halfW, CITADEL_FLOOR_Y, 8, 4);
    for (let k = 1; k <= G.steps; k++) {
      terrainSlab(g, wallM, t, G.z1 + (k - 1) * G.stepDepth, G.z1 + k * G.stepDepth, G.stepHalfW, CITADEL_FLOOR_Y - k * G.stepRise, 4, 1, 0.55);
    }
  }
  for (const sx of [-1, 1]) {
    H.box(gate, stoneM, 9, 20, 9, sx * 11, 10, 0);
    H.box(gate, wallM, 7, 15, 7.4, sx * 11, 9, 0.4);
    H.box(gate, trimM, 9.6, 0.8, 9.6, sx * 11, 20.2, 0);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(6.4, 8, 8), roofM); cap.position.set(sx * 11, 24.6, 0); cap.castShadow = true; gate.add(cap);
    H.glowSprite(gate, S.glow, 16, sx * 11, 27, 0, 0.6);
    H.box(gate, bannerM, 0.35, 9, 3.0, sx * 6.4, 13, 4.4, 0, 0, 0, false);
    H.box(gate, trimM, 0.45, 0.6, 3.4, sx * 6.4, 17.8, 4.4, 0, 0, 0, false);
    H.box(gate, winM, 1.4, 2.4, 0.3, sx * 11, 12, 4.8, 0, 0, 0, false);
  }
  H.box(gate, stoneM, 24, 4.5, 6, 0, 16.2, 0);
  H.box(gate, trimM, 25, 0.8, 6.6, 0, 18.7, 0);
  H.box(gate, glowM, 12, 0.7, 0.5, 0, 13.6, 3.2, 0, 0, 0, false);
  for (let i = -4; i <= 4; i++) H.box(gate, darkM, 0.55, 13.4, 0.55, i * 1.35, 7.2, 1.8, 0, 0, 0, false);
  for (const sx of [-1, 1]) {
    // Gate braziers.
    // Gate floor at this spot follows the landing top.
    const gateFloorLocal = worldHeight(t.x + sx * 4.2, t.z + 50 + 5.4) - t.y - CITADEL_FLOOR_Y;
    H.cyl(gate, darkM, 0.5, 0.8, 2.4, sx * 4.2, 1.2 + gateFloorLocal, 5.4, 8);
    H.cyl(gate, glowM, 1.0, 0.6, 0.9, sx * 4.2, 2.8 + gateFloorLocal, 5.4, 8, 0, 0, 0, false);
    lamp(gate, S.glow, 13, sx * 4.2, 3.6 + gateFloorLocal, 5.4, 0.85);
    // Guardian statues facing the road, standing on the gate landing.
    const st = new THREE.Group(); st.position.set(sx * 17.5, worldHeight(t.x + sx * 17.5, t.z + 50 + 5.5) - t.y - CITADEL_FLOOR_Y, 5.5); st.rotation.y = Math.PI + sx * 0.25; gate.add(st);
    H.box(st, stoneM, 3.6, 2.6, 3.6, 0, 1.3, 0);
    H.box(st, trimM, 4.0, 0.4, 4.0, 0, 2.8, 0);
    H.cyl(st, wallM, 1.1, 1.5, 4.8, 0, 5.4, 0, 8);
    H.sphere(st, wallM, 0.85, 0, 8.2, 0, 1, 1.1, 1);
    H.cyl(st, trimM, 0.75, 1.0, 0.55, 0, 8.75, 0, 8);
    H.box(st, trimM, 2.6, 3.2, 0.4, sx * 1.4, 5.8, 0.6, 0, 0, sx * 0.15);
    H.cyl(st, trimM, 0.14, 0.18, 8.5, -sx * 2.2, 6.2, 0.3, 6);
    H.box(st, glowM, 0.8, 1.0, 0.2, -sx * 2.2, 10.7, 0.3, 0, 0, 0, false);
  }

  // Central monument (unique per continent).
  const mon = new THREE.Group(); mon.position.y = 0.72; g.add(mon);
  buildMonument(mon, c.id, H, ctx.spin);

  // Ring of banners, braziers and buildings inside the walls.
  for (let i = 0; i < 10; i++) {
    const a = (i + 0.5) / 10 * Math.PI * 2 + 0.3;
    if (Math.abs(a - Math.PI / 2) < 0.6) continue;
    const r = 35; const x = Math.cos(a) * r, z = Math.sin(a) * r;
    // Banner pole.
    H.cyl(g, darkM, 0.16, 0.22, 11, x, 6.1, z, 6);
    H.box(g, bannerM, 0.14, 5.2, 2.4, x, 8.2, z + 1.3, 0, 0, 0, false);
    H.box(g, trimM, 0.2, 0.35, 2.7, x, 10.9, z + 1.3, 0, 0, 0, false);
    H.sphere(g, trimM, 0.28, x, 11.9, z, 1, 1.2, 1, false);
    H.glowSprite(g, S.glow, 5, x, 9.2, z + 1.3, 0.45);
  }
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2 + Math.PI / 8;
    const r = 24; const x = Math.cos(a) * r, z = Math.sin(a) * r;
    H.cyl(g, darkM, 0.42, 0.85, 1.9, x, 1.45, z, 8);
    H.cyl(g, glowM, 0.95, 0.55, 0.8, x, 3.0, z, 8, 0, 0, 0, false);
    lamp(g, S.glow, 10, x, 3.8, z, 0.8);
  }
  // Inner statue pairs on the main avenue.
  for (const sx of [-1, 1]) {
    const st = new THREE.Group(); st.position.set(sx * 8.5, 0.7, 30); st.rotation.y = sx * 0.2; g.add(st);
    H.box(st, stoneM, 2.8, 2.2, 2.8, 0, 1.1, 0);
    H.cyl(st, wallM, 0.85, 1.15, 4.2, 0, 4.4, 0, 8);
    H.sphere(st, wallM, 0.7, 0, 6.9, 0, 1, 1.1, 1);
    H.cyl(st, trimM, 0.62, 0.85, 0.5, 0, 7.4, 0, 8);
    H.box(st, trimM, 1.9, 2.6, 0.35, sx * 1.0, 4.8, 0.5, 0, 0, sx * 0.15);
    H.glowSprite(st, S.glow, 7, 0, 7.6, 0, 0.4);
  }

  // Service buildings around the plaza (radius 41), skipping the south avenue.
  const kinds: ('forge' | 'bank' | 'guild' | 'hall' | 'house')[] = ['forge', 'bank', 'guild', 'hall', 'house', 'hall'];
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2 + Math.PI / 8;
    if (Math.abs(a - Math.PI / 2) < 0.7) continue;
    const kind = kinds[i % kinds.length];
    const r = 41.5; const bx = Math.cos(a) * r, bz = Math.sin(a) * r;
    const house = new THREE.Group(); house.position.set(bx, 0.55, bz); house.rotation.y = -a - Math.PI / 2; g.add(house);
    const w = kind === 'house' ? 12 : 15, d = 10, h = kind === 'house' ? 6 : 7.5;
    H.box(house, stoneM, w + 1.4, 1.4, d + 1.4, 0, 0.7, 0);
    H.box(house, wallM, w, h, d, 0, 1.4 + h / 2, 0);
    H.box(house, trimM, w + 0.4, 0.5, d + 0.4, 0, 1.4 + h, 0, 0, 0, 0, false);
    for (const sx of [-1, 1]) H.box(house, darkM, 0.55, h, 0.55, sx * (w / 2 - 0.1), 1.4 + h / 2, d / 2 + 0.15, 0, 0, 0, false);
    const top = 1.4 + h;
    if (S.roofKind === 'gable') {
      const roof = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 4), roofM); roof.scale.set(w * 0.82, 5, d * 0.82); roof.position.y = top + 2.5; roof.rotation.y = Math.PI / 4; roof.castShadow = true; house.add(roof);
    } else if (S.roofKind === 'dome') {
      H.sphere(house, roofM, w * 0.36, 0, top, 0, 1, 0.72, 1);
      H.cyl(house, trimM, 0.18, 0.28, 2.4, 0, top + w * 0.27 + 1.0, 0, 6);
    } else if (S.roofKind === 'spire') {
      const roof = new THREE.Mesh(new THREE.ConeGeometry(w * 0.48, 11, 6), roofM); roof.position.y = top + 5.5; roof.castShadow = true; house.add(roof);
      H.cyl(house, trimM, w * 0.5, w * 0.5, 0.5, 0, top + 0.25, 0, 6);
      H.glowSprite(house, S.glow, 8, 0, top + 12, 0, 0.5);
    } else {
      H.box(house, wallM, w * 0.5, 3.2, d * 0.5, 0, top + 1.6, 0);
      H.sphere(house, roofM, w * 0.2, 0, top + 3.2, 0, 1, 0.8, 1);
      H.box(house, trimM, w + 0.6, 0.6, 1.0, 0, top + 0.5, d / 2 + 0.2, 0, 0, 0, false);
      for (let k = -2; k <= 2; k++) H.box(house, trimM, 0.6, 1.2, 0.6, k * (w / 4.5), top + 0.9, d / 2 + 0.2, 0, 0, 0, false);
    }
    // Door + lit windows + glow.
    H.box(house, darkM, 2.0, 3.0, 0.3, 0, 2.9, d / 2 + 0.05, 0, 0, 0, false);
    H.box(house, winM, 1.2, 1.7, 0.2, w / 2 - 2.4, 1.4 + h * 0.62, d / 2 + 0.04, 0, 0, 0, false);
    H.box(house, winM, 1.2, 1.7, 0.2, -w / 2 + 2.4, 1.4 + h * 0.62, d / 2 + 0.04, 0, 0, 0, false);
    lamp(house, S.glow, 6.5, 0, 3.6, d / 2 + 0.9, 0.5);
    lamp(house, 0xffc878, 5.0, w / 2 - 2.4, 1.4 + h * 0.62, d / 2 + 0.7, 0.6);
    if (kind === 'forge') {
      H.box(house, stoneM, 4, 7.5, 3.2, w / 2 + 1.6, 4.0, -1.2);
      H.box(house, H.mat('cit_fire', 0xff7a2a, 0.4, 0.1, 0xff5a1a, 3.2), 1.8, 1.6, 0.3, w / 2 + 1.6, 3.4, 0.45, 0, 0, 0, false);
      H.glowSprite(house, 0xff8a3a, 11, w / 2 + 1.6, 5.6, 1.2, 0.8);
    } else if (kind === 'bank') {
      H.box(house, trimM, w + 0.6, 0.5, d + 0.6, 0, top - 0.3, 0, 0, 0, 0, false);
      for (let k = -2; k <= 2; k++) { H.cyl(house, stoneM, 0.55, 0.65, 5.6, k * 3.2, 4.4, d / 2 + 1.6, 10); H.box(house, trimM, 1.5, 0.4, 1.5, k * 3.2, 7.4, d / 2 + 1.6); }
      H.box(house, trimM, 13.4, 0.7, 1.5, 0, 7.9, d / 2 + 1.6);
    } else if (kind === 'guild') {
      H.box(house, trimM, 2.2, 0.5, 0.3, 0, top + 1.6, d / 2 + 0.6, 0, 0, 0.6, false);
      H.box(house, trimM, 2.2, 0.5, 0.3, 0, top + 1.6, d / 2 + 0.6, 0, 0, -0.6, false);
    }
  }

  // Owned guildhouse door in the citadel.
  if (ctx.ownedTownId === t.id) {
    const gh = new THREE.Group(); gh.position.set(-30, CITADEL_FLOOR_Y - 0.2, -18); gh.rotation.y = 0.7; g.add(gh);
    H.box(gh, wallM, 11, 6, 8, 0, 3.2, 0); H.box(gh, roofM, 12, 2.2, 9, 0, 7.2, 0); H.box(gh, darkM, 2.2, 3.4, 0.3, 0, 1.9, 4.05); H.box(gh, trimM, 11.4, 0.5, 8.4, 0, 6.25, 0);
    H.glowSprite(gh, S.glow, 8, 0, 3.4, 5, 0.6);
  }

  // Every service NPC lives inside the citadel walls.
  const defs: { type: NpcInfo['type']; title: string; name: string; x: number; z: number; color: number }[] = [
    { type: 'job', title: 'Job Master', name: 'Jarl Hallvard', x: -7, z: -22, color: 0xffd24a },
    { type: 'healer', title: 'Healer', name: 'Mender Astrild', x: 7, z: -22, color: 0x9cffb0 },
    { type: 'forge', title: 'Forge Master', name: 'Smith Brokk', x: -17, z: -13, color: 0xff8a3a },
    { type: 'bank', title: 'Banker', name: 'Keeper Yrsa', x: 17, z: -13, color: 0x9ad8ff },
    { type: 'equipment', title: 'Equipment Merchant', name: 'Armorer Halstein', x: -21, z: -2, color: 0xffb070 },
    { type: 'stones', title: 'Stone & Scroll Merchant', name: 'Runemaster Edda', x: 21, z: -2, color: 0xc8a8ff },
    { type: 'mailbox', title: 'Postmaster', name: 'Courier Vifil', x: -22, z: 10, color: 0x9ae8f0 },
    { type: 'quest', title: 'Quest Giver', name: 'Saga Keeper Inga', x: -12, z: 17, color: 0xffe08a },
    { type: 'quest', title: 'Chronicler', name: 'Lore Keeper Ottar', x: 12, z: 17, color: 0xffe08a },
    { type: 'guild', title: 'Guildhouse Steward', name: 'Steward Eir', x: 22, z: 10, color: 0xd0b0ff },
    { type: 'arena', title: 'Arena Herald', name: 'Herald Tyr', x: 0, z: 24, color: 0xff7a7a },
    { type: 'daily', title: 'Daily Quest Herald', name: 'Herald Dagmar', x: -17, z: 17, color: 0xffc86a },
    { type: 'holiday', title: 'Holiday Handler', name: 'Festival Keeper Sol', x: 17, z: 17, color: 0xff8ac8 }
  ];
  for (let i = 0; i < defs.length; i++) {
    const d = defs[i];
    const ng = new THREE.Group(); ng.position.set(d.x, 0.9, d.z); g.add(ng);
    H.cyl(ng, H.mat('npc_robe_' + d.type, 0x3a4a5e, 0.8, 0.1), 0.34, 0.46, 1.35, 0, 0.9, 0, 8);
    H.sphere(ng, H.mat('npc_skin', 0xe8b894, 0.6, 0), 0.2, 0, 1.82, 0, 1, 1.08, 1);
    H.cyl(ng, H.mat('npc_trim_' + d.color, d.color, 0.5, 0.3, 0x000000, 0), 0.2, 0.5, 0.18, 0, 2.05, 0, 10);
    H.sphere(ng, H.mat('npc_gem_' + d.color, d.color, 0.4, 0.3, d.color, 0.4), 0.09, 0, 2.25, 0, 1, 1.3, 1, false);
    H.glowSprite(ng, d.color, 4.6, 0, 2.5, 0, 0.6);
    // Small prop per role so each service is readable at a glance.
    if (d.type === 'mailbox') { H.box(ng, H.mat('mailbox_red', 0xb83a2a, 0.6, 0.3), 1.0, 1.4, 0.9, 0.9, 2.0, 0.2); H.box(ng, trimM, 1.1, 0.25, 1.0, 0.9, 2.8, 0.2, 0, 0, 0, false); }
    else if (d.type === 'equipment') { H.cyl(ng, trimM, 0.7, 0.8, 0.35, 0.95, 2.2, 0.1, 10, Math.PI / 2); }
    else if (d.type === 'stones') { H.sphere(ng, glowM, 0.42, 0.95, 2.1, 0.1, 1, 1.2, 1, false); H.glowSprite(ng, S.glow, 5, 0.95, 2.2, 0.1, 0.7); }
    else if (d.type === 'quest') { H.cyl(ng, H.mat('quest_scroll', 0xf0e0b8, 0.8, 0.0), 0.18, 0.18, 1.4, -0.9, 1.8, 0.1, 8, 0, 0, 0.3); }
    else if (d.type === 'arena') { H.cyl(ng, trimM, 0.1, 0.14, 3.2, -0.9, 2.0, 0.1, 6); H.box(ng, trimM, 1.2, 0.8, 0.2, -0.9, 3.7, 0.1, 0, 0, 0, false); }
    else if (d.type === 'daily') { H.cyl(ng, trimM, 0.16, 0.2, 2.6, -0.9, 1.9, 0.1, 8); H.box(ng, H.mat('daily_board', 0xf0e0b8, 0.8, 0.0), 1.2, 1.0, 0.14, -0.9, 3.5, 0.1, 0, 0, 0, false); }
    else if (d.type === 'holiday') { H.cyl(ng, H.mat('holiday_pole', 0xffd27a, 0.4, 0.7, 0x4a2c00), 0.08, 0.1, 3.4, -0.9, 2.2, 0.1, 6); H.box(ng, H.mat('holiday_flag', 0xff5a8a, 0.7, 0.1, 0xff5a8a, 0.35), 1.1, 0.7, 0.12, -0.35, 3.5, 0.1, 0, 0, 0, false); }
    ng.rotation.y = Math.atan2(-d.x, -d.z);
    ctx.npcs.push({ id: `${t.id}_${d.type}_${i}`, name: `${d.title} ${d.name}`, type: d.type, x: t.x + d.x, y: t.y + 0.9, z: t.z + d.z, townId: t.id, group: ng });
  }

  // Owning guild: banner and name shown on the citadel (title only; the guild gets no other city control).
  if (ctx.owner) {
    const og = new THREE.Group(); og.position.set(0, 0.8, -30); g.add(og);
    const gm = H.mat('cit_owner_banner_' + S.banner, S.banner, 0.7, 0.1, S.banner, 0.3);
    for (const sx of [-1, 1]) {
      H.cyl(og, trimM, 0.18, 0.24, 11, sx * 4.2, 5.5, 0, 6);
      H.sphere(og, trimM, 0.34, sx * 4.2, 11.2, 0, 1, 1, 1);
    }
    H.box(og, gm, 8.0, 5.2, 0.3, 0, 7.4, 0);
    H.box(og, trimM, 8.6, 0.5, 0.5, 0, 10.2, 0, 0, 0, 0, false);
    H.box(og, trimM, 8.6, 0.5, 0.5, 0, 4.6, 0, 0, 0, 0, false);
    H.box(og, glowM, 2.2, 2.2, 0.2, 0, 7.4, 0.2, Math.PI / 4, 0, 0, false);
    H.glowSprite(og, S.glow, 9, 0, 7.6, 1.2, 0.5);
    const sp = bannerTextSprite(ctx.owner.guildName.slice(0, 22), '#ffe6a8'); sp.position.set(0, 12.6, 0.3); og.add(sp);
    const sp2 = bannerTextSprite(`Owns this citadel · ${ctx.owner.tax}% shop tax`, '#cfe6ff'); sp2.position.set(0, 2.6, 0.3); sp2.scale.set(13, 2.0, 1); og.add(sp2);
  }

  // Holiday decorations: lantern ring and a centrepiece, coloured by the active event.
  if (ctx.event) {
    const pal = ctx.event.palette?.length ? ctx.event.palette : [0xff5a7a, 0x8fd8ff, 0xffd27a];
    const eg = new THREE.Group(); g.add(eg);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2; const r = 35; const col = pal[i % pal.length];
      const lx = Math.cos(a) * r, lz = Math.sin(a) * r;
      H.cyl(eg, H.mat('hol_pole', 0x2a2a32, 0.8, 0.2), 0.14, 0.2, 6.2, lx, 3.6, lz, 6);
      H.sphere(eg, H.mat('hol_lantern_' + col, col, 0.5, 0.2, col, 1.6), 0.55, lx, 7.0, lz, 1, 1.25, 1);
      H.glowSprite(eg, col, 7, lx, 7.0, lz, 0.6);
    }
    // Event-specific topiary / centrepiece just north of the monument.
    const ex = 0, ez = -18, c1 = pal[0], c2 = pal[pal.length - 1];
    const matA = H.mat('hol_a_' + c1, c1, 0.5, 0.2, c1, 0.7), matB = H.mat('hol_b_' + c2, c2, 0.5, 0.2, c2, 0.7);
    if (ctx.event.id === 'winter' || ctx.event.id === 'newyear') {
      // Snow-covered tree with stars.
      H.cyl(eg, H.mat('hol_trunk', 0x4a3524, 0.9, 0.05), 0.5, 0.7, 2.2, ex, 1.8, ez, 8);
      for (let k = 0; k < 3; k++) { const cone = new THREE.Mesh(new THREE.ConeGeometry(4.2 - k * 1.0, 4.0, 10), H.mat('hol_pine_' + k, 0x2e6a4a, 0.8, 0.05)); cone.position.set(ex, 4.2 + k * 2.6, ez); cone.castShadow = true; eg.add(cone); }
      for (let k = 0; k < 6; k++) { const a = k * 1.05; H.sphere(eg, k % 2 ? matA : matB, 0.34, ex + Math.cos(a) * (2.6 - k * 0.28), 3.6 + k * 1.05, ez + Math.sin(a) * (2.6 - k * 0.28), 1, 1, 1); }
      H.box(eg, H.mat('hol_star', 0xffe27a, 0.3, 0.8, 0xffc23a, 1.8), 1.1, 1.1, 0.25, ex, 12.6, ez, 0, 0, Math.PI / 4, false);
      H.glowSprite(eg, 0xffe27a, 12, ex, 12.6, ez, 0.7);
    } else if (ctx.event.id === 'halloween') {
      for (let k = 0; k < 4; k++) {
        const a = k * 1.57 + 0.4; const px = ex + Math.cos(a) * 4.2, pz = ez + Math.sin(a) * 4.2, sz = 0.8 + (k % 2) * 0.3;
        H.sphere(eg, H.mat('hol_pumpkin_' + k, 0xff7a22, 0.6, 0.1, 0xff5a10, 0.6), sz, px, 1.1 + sz * 0.4, pz, 1, 0.8, 1);
        H.cyl(eg, H.mat('hol_stem', 0x3a5a2a, 0.9, 0.05), 0.14, 0.2, 0.5, px, 1.2 + sz * 1.3, pz, 6);
        H.glowSprite(eg, 0xff9a3a, 6, px, 1.3 + sz, pz, 0.6);
      }
      H.cyl(eg, H.mat('hol_arch', 0x2a2230, 0.85, 0.1), 0.5, 0.6, 7.5, ex - 4, 3.9, ez - 3, 8);
      H.cyl(eg, H.mat('hol_arch', 0x2a2230, 0.85, 0.1), 0.5, 0.6, 7.5, ex + 4, 3.9, ez - 3, 8);
      H.sphere(eg, matA, 0.6, ex, 8.0, ez - 3, 1, 0.9, 1); H.glowSprite(eg, c1, 10, ex, 8.0, ez - 3, 0.7);
    } else if (ctx.event.id === 'valentine') {
      for (let k = 0; k < 3; k++) {
        const a = k * 2.1 + 0.5; const px = ex + Math.cos(a) * 5, pz = ez + Math.sin(a) * 5;
        H.sphere(eg, matA, 1.5, px - 0.7, 2.2 + k, pz, 1, 1, 0.8); H.sphere(eg, matA, 1.5, px + 0.7, 2.2 + k, pz, 1, 1, 0.8);
        const cone = new THREE.Mesh(new THREE.ConeGeometry(1.45, 2.6, 12), matA); cone.rotation.z = Math.PI; cone.position.set(px, 0.9 + k, pz); eg.add(cone);
        H.glowSprite(eg, c1, 9, px, 2.2 + k, pz, 0.6);
      }
    } else if (ctx.event.id === 'summer' || ctx.event.id === 'spring' || ctx.event.id === 'midyear') {
      for (let k = 0; k < 5; k++) {
        const a = k * 1.26; const px = ex + Math.cos(a) * 4.6, pz = ez + Math.sin(a) * 4.6;
        H.cyl(eg, H.mat('hol_stemg', 0x3a7a3a, 0.8, 0.05), 0.16, 0.22, 3.2, px, 2.4, pz, 6);
        H.sphere(eg, H.mat('hol_flower_' + (k % 2 ? c1 : c2), k % 2 ? c1 : c2, 0.5, 0.2, k % 2 ? c1 : c2, 0.6), 0.95, px, 4.2, pz, 1, 0.7, 1);
        H.glowSprite(eg, k % 2 ? c1 : c2, 7, px, 4.2, pz, 0.55);
      }
      H.cyl(eg, H.mat('hol_fountain', 0xbcd2e6, 0.6, 0.2), 3.6, 0.4, 0.9, ex, 1.0, ez, 14);
      H.cyl(eg, H.mat('hol_water', 0x6fd8ff, 0.2, 0.1, 0x2a9aff, 0.8), 2.9, 2.9, 0.35, ex, 1.55, ez, 14);
      H.glowSprite(eg, 0x8fe0ff, 10, ex, 2.2, ez, 0.6);
    } else {
      H.cyl(eg, trimM, 0.5, 0.6, 6, ex, 3.6, ez, 8);
      H.sphere(eg, matA, 1.4, ex, 7.4, ez, 1, 1, 1); H.glowSprite(eg, c1, 14, ex, 7.4, ez, 0.8);
      H.sphere(eg, matB, 0.9, ex - 2.2, 6.4, ez + 0.5, 1, 1, 1); H.sphere(eg, matB, 0.9, ex + 2.2, 6.4, ez - 0.5, 1, 1, 1);
    }
  }
}
