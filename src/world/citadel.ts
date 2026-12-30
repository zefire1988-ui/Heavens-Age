// Biome citadels: one unique fortified capital per continent, built as a real medieval castle-town.
// Each continent maps to a different real medieval tradition (see ART_DIRECTION.md): stone keep and stave spire
// (Vardfjell), hilltop castle of round towers (Sylvanor), harbour fortress with a chain gate (Mirefen),
// mud-brick kasbah with a wind tower (Solmara), ice-blue highland castle (Frostspine), basalt fortress with iron
// and a lava bridge (Emberreach), cliff monastery with a great bell tower (Stormreach), desert palace with a
// great pishtaq gate and minarets (Sah'Rim), arcane gate citadel with crystal spires and floating rings (Aetheris).
// Every citadel stays a working city: service houses, market square, well, chapel, waystone, all service NPCs.
import * as THREE from 'three';
import type { TownDef } from '../../shared/types';
import type { ContinentDef } from '../../shared/types-extra';
import type { NpcInfo } from './world';
import { addNpcFigure } from '../entities/npcRig';
import { buildMagnoliaTree } from './magnoliaTree';
import { buildCitadelLayout, buildAvenueStatues } from './citadelLayout';
import { buildTownManors } from './townManors';
import { buildMonument, type MonHelpers, type SpinItem } from './citadelStyles';
import { markPlain, useSurface } from '../core/worldTex';
import { useTownTex } from '../core/townTex4k';
import { addLantern, addBrazier, buildHouse, makeBuildingMats, surfaceMat, bannerMaterial, signBoardTexture, registerWindowGlass, type BuildMats } from './buildings';
import { joinTitleName } from '../../shared/npcPrompt';
import { woodPropGeo } from './props';
import { CITADEL_FLOOR_Y, worldHeight } from '../../shared/world-data';
import { CITADEL_SPEC, CITADEL_APRON_END, citadelSurfaceTop } from '../../shared/citadelSpec';
import { groundProp, auditGroundProps } from './townGround';
import { addTeleportCrystal } from './teleportCrystal';
import { applyCamFade } from './camFade';
import {
  mergeCitadel, towerRound, towerSquare, gateBlock, keepTower, chapel, timberHouse, kasbahHouse,
  marketStall, townWell, waystone, dome, windTower, minaret, pishtaq, crystalCluster, floatRing,
  gableRoof, merlonRun, chainSpan, type KitMats, type RoofKind
} from './citadelKit';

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

/** Straight curtain/ wing wall along a line: battered base, body, string course and merlons. */
function wallRun(H: MonHelpers, M: KitMats, parent: THREE.Object3D, x0: number, z0: number, x1: number, z1: number, h: number, t: number, o: { baseH?: number; merlonH?: number; mat?: THREE.Material; y?: number; merlonW?: number; merlonGap?: number } = {}): void {
  const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz), ang = Math.atan2(-dz, dx), mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
  const baseH = o.baseH ?? 1.3, mat = o.mat ?? M.stone, y = o.y ?? 0;
  H.box(parent, mat, len + 0.6, baseH + 1.2, t + 1.1, mx, y + (baseH - 1.2) / 2, mz, ang);
  H.box(parent, mat, len + 0.4, h - baseH, t, mx, y + baseH + (h - baseH) / 2, mz, ang);
  H.box(parent, mat, len + 0.5, 0.36, t + 0.36, mx, y + h - 0.1, mz, ang);
  merlonRun(H, mat, parent, x0, z0, x1, z1, y + h, { h: o.merlonH ?? 0.9, w: o.merlonW ?? 0.95, gap: o.merlonGap ?? 0.8, t: 0.5, base: 0.36 });
}

/** Square 500 m curtain wall at +/- wallCenter with four gate gaps and large, cheap crenellations. */
function squareCurtain(H: MonHelpers, M: KitMats, g: THREE.Group, o: { h: number; t: number; mat: THREE.Material; stone: THREE.Material; gap: number; corner: number; merlonW: number; merlonGap: number }): void {
  const R = CITADEL_SPEC.wallCenter, edge = R - o.corner;
  for (const s of [-1, 1]) {
    // North and south walls (along X).
    wallRun(H, M, g, s * o.gap, s * R, s * edge, s * R, o.h, o.t, { mat: o.mat, baseH: 1.6, merlonH: 1.05, merlonW: o.merlonW, merlonGap: o.merlonGap });
    wallRun(H, M, g, s * o.gap, -s * R, s * edge, -s * R, o.h, o.t, { mat: o.mat, baseH: 1.6, merlonH: 1.05, merlonW: o.merlonW, merlonGap: o.merlonGap });
    // East and west walls (along Z).
    wallRun(H, M, g, s * R, s * o.gap, s * R, s * edge, o.h, o.t, { mat: o.mat, baseH: 1.6, merlonH: 1.05, merlonW: o.merlonW, merlonGap: o.merlonGap });
    wallRun(H, M, g, -s * R, s * o.gap, -s * R, s * edge, o.h, o.t, { mat: o.mat, baseH: 1.6, merlonH: 1.05, merlonW: o.merlonW, merlonGap: o.merlonGap });
  }
}

/** Low outer gate: two piers, a lintel with a decorative arch ring, battlements. Open under |x| < hw (local z). */
function outerGate(H: MonHelpers, M: KitMats, parent: THREE.Object3D, o: { z: number; hw: number; h: number; d?: number; span?: number; wallMat?: THREE.Material; archMat?: THREE.Material; snow?: boolean; y?: number }): void {
  const d = o.d ?? 2.6, hw = o.hw, h = o.h, wall = o.wallMat ?? M.wall, stone = M.stone, span = o.span ?? hw + 2.4, lintelY = h - 1.2, y = o.y ?? 0;
  for (const sx of [-1, 1]) {
    H.box(parent, stone, span - hw, 1.4, d + 0.7, sx * (hw + (span - hw) / 2), y + 0.3, o.z);
    H.box(parent, wall, span - hw, h - 0.6, d, sx * (hw + (span - hw) / 2), y + 0.8 + (h - 0.6) / 2, o.z);
  }
  H.box(parent, wall, hw * 2 + 0.2, 1.2, d, 0, y + lintelY, o.z);
  for (let i = 0; i < 5; i++) { const t = (i + 0.5) / 5 * Math.PI; H.box(parent, o.archMat ?? stone, 1.35, 0.62, d + 0.36, Math.cos(t) * (hw + 0.1), y + lintelY - 0.62 + Math.sin(t) * 0.85, o.z, 0, 0, t - Math.PI / 2, false); }
  merlonRun(H, stone, parent, -span, o.z, span, o.z, y + lintelY + 0.6, { h: 0.9, w: 0.9, gap: 0.75, t: 0.5, base: 0.3 });
  if (o.snow) H.box(parent, M.snow, span * 2, 0.2, 0.62, 0, y + lintelY + 0.86, o.z, 0, 0, 0, false);
}

interface Style {
  wall: number; stone: number; roof: number; trim: number; glow: number; banner: number; roofKind: 'gable' | 'dome' | 'spire' | 'flat';
  tower?: 'round' | 'square'; wallH?: number; towerR?: number; towerH?: number; towerRoof?: RoofKind; towerRoofH?: number;
  keep?: 'square' | 'round' | 'tapered'; keepRoof?: RoofKind; keepH?: number; keepW?: number; keepD?: number; keepRoofH?: number;
  cloth?: number[]; tile?: number; crystal?: number; snow?: boolean; rock?: number; timber?: number; door?: number;
  extra?: 'timber' | 'wharf' | 'kasbah' | 'palace';
}
// One style per continent id 0..8: Vardfjell, Sylvanor, Mirefen, Solmara, Frostspine, Emberreach, Stormreach, Sah'Rim, Aetheris.
export const CITADEL_STYLES: Style[] = [
  { wall: 0x9a8c78, stone: 0x5a6674, roof: 0x2e4a6a, trim: 0xffc23a, glow: 0xffd58a, banner: 0x1e3a6a, roofKind: 'gable', tower: 'square', wallH: 11.5, towerR: 4.1, towerH: 18, towerRoof: 'pyramid', towerRoofH: 7, keep: 'square', keepRoof: 'gable', keepH: 22, keepW: 12.5, keepD: 10.5, keepRoofH: 5.2, cloth: [0xc0392b, 0x2e4a6a, 0xe8dcc0], snow: true, extra: 'timber' },
  { wall: 0x8a8f7a, stone: 0x5a6a54, roof: 0x2f6b3a, trim: 0xc8b060, glow: 0xffe6a0, banner: 0x2a5a34, roofKind: 'gable', tower: 'round', wallH: 12, towerR: 4.2, towerH: 19, towerRoof: 'cone', towerRoofH: 8.5, keep: 'round', keepH: 24, keepW: 13, keepRoof: 'battlement', cloth: [0x3a7a3a, 0xc8b060, 0xe8e0c8], extra: 'timber' },
  { wall: 0x5a5f52, stone: 0x454a44, roof: 0x3a4a34, trim: 0xb8a868, glow: 0x9cff6a, banner: 0x2a3a2a, roofKind: 'gable', tower: 'square', wallH: 10.5, towerR: 4.0, towerH: 18, towerRoof: 'gable', towerRoofH: 5.5, keep: 'square', keepRoof: 'gable', keepH: 19, keepW: 12, extra: 'wharf', cloth: [0x3a6a4a, 0x8a8a4a, 0x2a3a44] },
  { wall: 0xd2a35a, stone: 0xa8783e, roof: 0xb8863e, trim: 0xffd75a, glow: 0xffd27a, banner: 0x9a5a2a, roofKind: 'flat', tower: 'round', wallH: 10, towerR: 4.0, towerH: 17, towerRoof: 'flat', keep: 'tapered', keepRoof: 'dome', keepH: 20, keepW: 13, keepD: 12, extra: 'kasbah', cloth: [0xb84a2a, 0xe8c070, 0x2e8a9a], tile: 0x2e8a9a },
  { wall: 0xb8c8d8, stone: 0x5a768e, roof: 0x4a7aa8, trim: 0xd8f0ff, glow: 0x8fd8ff, banner: 0x2a5a8a, roofKind: 'spire', tower: 'round', wallH: 12, towerR: 4.2, towerH: 20, towerRoof: 'cone', towerRoofH: 9.5, keep: 'round', keepH: 24, keepW: 13, keepRoof: 'cone', keepRoofH: 12, cloth: [0x4a7aa8, 0xd8f0ff, 0x2a4a7a], crystal: 0xa8e0ff, snow: true, extra: 'timber' },
  { wall: 0x4a3f3c, stone: 0x2f2829, roof: 0x2a2224, trim: 0xff9a4a, glow: 0xff8a3a, banner: 0x8a2a1a, roofKind: 'gable', tower: 'square', wallH: 11.5, towerR: 4.2, towerH: 19, towerRoof: 'battlement', keep: 'square', keepRoof: 'battlement', keepH: 23, keepW: 13, keepD: 11, extra: 'timber', cloth: [0x8a2a1a, 0xff8a3a, 0x3a3030] },
  { wall: 0x6a7a74, stone: 0x48545f, roof: 0x2e3e4e, trim: 0xbfe8ff, glow: 0xbfe8ff, banner: 0x1e3a5a, roofKind: 'spire', tower: 'round', wallH: 12.5, towerR: 4.3, towerH: 20, towerRoof: 'cone', towerRoofH: 8.5, keep: 'square', keepRoof: 'battlement', keepH: 17, keepW: 11, keepD: 10, rock: 0x3e4a52, extra: 'timber', cloth: [0x1e3a5a, 0xbfe8ff, 0x8a9aa8] },
  { wall: 0xe8dcc4, stone: 0xcdb894, roof: 0x2e8a9a, trim: 0xffc23a, glow: 0xffe8b0, banner: 0x2a6a8a, roofKind: 'dome', tower: 'round', wallH: 11, towerR: 4.2, towerH: 18, towerRoof: 'dome', keep: 'tapered', keepRoof: 'dome', keepH: 17, keepW: 14, keepD: 11, extra: 'palace', cloth: [0x2e8a9a, 0xffc23a, 0x2a6a8a], tile: 0x2a6a8a },
  { wall: 0x6a62a8, stone: 0x413c70, roof: 0x5a52b0, trim: 0xffe08a, glow: 0xbca8ff, banner: 0x3a2a8a, roofKind: 'spire', tower: 'round', wallH: 12, towerR: 4.2, towerH: 22, towerRoof: 'spire', towerRoofH: 11, keep: 'square', keepRoof: 'spire', keepH: 21, keepW: 12, keepD: 11, keepRoofH: 9, cloth: [0x8fe8ff, 0xbca8ff, 0xffe08a], crystal: 0x9fe8ff, extra: 'timber' }
];

/** Design record per continent: name, medieval tradition, shape, colour set and the far landmark. */
export interface CitadelDesign { id: number; citadel: string; epithet: string; tradition: string; shape: string; landmark: string; colours: string[]; }
export const CITADEL_DESIGNS: CitadelDesign[] = [
  { id: 0, citadel: 'Hragnstad Hold', epithet: 'The Dragon-Roofed Hold', tradition: 'Norse stone keep and timber great hall (Bergenhus, Borgund stave church)', shape: 'Square curtain wall with crenellations, square machicolated corner towers, square keep with a steep slate gable, square-towered barbican gate', landmark: 'Dragon-roofed stave spire rising behind the keep', colours: ['#9a8c78 stone', '#2e4a6a slate', '#4a3424 tarred timber', '#ffc23a gold', '#ffd58a lantern'] },
  { id: 1, citadel: 'Eldcrown', epithet: 'The Green Crown', tradition: 'Welsh hilltop castle of round towers (Conwy, Caerphilly, Beaumaris)', shape: 'Round curtain wall, eight round machicolated wall towers with conical green-slate roofs, round donjon, twin round gate towers, twin round barbican turrets', landmark: 'The Green Crown: a 45 m round tower flanked by two lesser round towers', colours: ['#8a8f7a moss-grey stone', '#2f6b3a forest slate', '#c8b060 gold leaf', '#ffe6a0 lantern'] },
  { id: 2, citadel: 'Chainharbour', epithet: 'The Chain Gate', tradition: 'Harbour fortress with a chain boom and tall timber wharf houses (Kyrenia chain tower, Bryggen in Bergen)', shape: 'Low square-towered curtain wall, square gabled gate towers, round chain towers with a sagging iron chain over the causeway, breakwater walls, jettied wharf houses on the wall line', landmark: 'Chain gate and the Beacon Light on the harbour mole', colours: ['#5a5f52 tarred stone', '#3a4a34 lichen slate', '#2e3a32 black timber', '#9cff6a fen glow', '#b8a868 brass'] },
  { id: 3, citadel: 'Kasbah of Sunspire', epithet: 'The Wind-Tower Kasbah', tradition: 'Berber mud-brick ksar and kasbah with domes and a wind tower (Ait-Ben-Haddou, badgir wind catchers)', shape: 'Tapering mud-brick curtain wall with round crenellated towers, tapered keep with gold dome, flat-roofed kasbah houses with small domes and roof beams, pointed-arch kasbah gate', landmark: 'The great wind tower (badgir) with timber beams and gold wind vanes, on a skyline of domes', colours: ['#d2a35a sun-baked ochre', '#a8783e mud brick', '#b8863e earth roof', '#2e8a9a turquoise', '#ffd75a gold'] },
  { id: 4, citadel: 'Frostcrown Keep', epithet: 'The Ice-Crowned Castle', tradition: 'Highland snow castle of pale stone with blue-slate spires (Mont-Saint-Michel silhouette, Kemi snow castle)', shape: 'Pale stone curtain wall, round machicolated towers with tall blue-slate conical spires, round keep with a steep cone, crystal-topped outer gate pylons, snow-capped battlements', landmark: 'The Frost Crown: a 45 m round tower crowned with blue ice crystals', colours: ['#b8c8d8 pale ice stone', '#4a7aa8 blue slate', '#2a5a8a deep blue', '#d8f0ff frost', '#a8e0ff crystal'] },
  { id: 5, citadel: 'Basalt Gate', epithet: 'The Cinder Spire', tradition: 'Volcanic basalt fortress with iron bands and bridges (Qasr Azraq, Ursino, Dunluce)', shape: 'Black basalt curtain wall, square battlemented corner towers, square gate towers banded in iron, a basalt bridge over a glowing lava trench with iron rail chains, forge chimneys', landmark: 'The Cinder Spire: a 40 m basalt forge chimney with iron rings, glowing vents and fire bowls', colours: ['#4a3f3c basalt', '#2f2829 black rock', '#1c1e24 iron', '#ff8a3a ember', '#ff7a2a lava'] },
  { id: 6, citadel: 'Cloister on the Crag', epithet: 'The Lantern Bell Tower', tradition: 'Cliff monastery with a great bell tower (Mont-Saint-Michel abbey, Haghpat, Rock of Cashel)', shape: 'A citadel raised on a tall rock plinth, buttressed curtain wall, round gate towers, buttressed chapel and cloister, square keep with battlements', landmark: 'The Lantern Bell Tower: a 49 m open-belfry tower with a needle spire above the chapel on the crag', colours: ['#6a7a74 storm stone', '#48545f slate', '#1e3a5a storm blue', '#bfe8ff salt light'] },
  { id: 7, citadel: 'Palace of Qasr Aman', epithet: 'The Great Pishtaq', tradition: 'Desert palace with a great pishtaq gate, iwan, domes and minarets (Ribat-i Sharaf, Aq Saray, Timurid palaces)', shape: 'Pale sandstone curtain wall, tower ring, an open pointed-arch great gate with glazed tile bands and flanking minarets, an outer pishtaq gateway with a courtyard, domed palace block with corner minarets', landmark: 'The Great Pishtaq: a 22 m glazed-tile portal between twin 36 m minarets and a turquoise dome', colours: ['#e8dcc4 pale sand', '#cdb894 sandstone', '#2e8a9a turquoise dome', '#2a6a8a blue tile', '#ffc23a gold'] },
  { id: 8, citadel: 'Astral Gate', epithet: 'The Astral Needle', tradition: 'Arcane gate citadel of pointed Gothic arches and crystal spires (Torres de Serranos, Porte Bergere, Metz, Gothic spires)', shape: 'Pale violet curtain wall, round towers with slender spires, twin tall gate towers with a pointed-arch passage, crystal-topped pylons, crystal-shard skyline', landmark: 'The Astral Needle: a 48 m crystal spire between two slowly turning floating rings', colours: ['#6a62a8 pale violet stone', '#413c70 deep violet', '#5a52b0 slate', '#9fe8ff crystal', '#bca8ff glow'] }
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
  /** NPC figure detail: 'low' on the low graphics tier, 'high' otherwise. */
  npcDetail?: 'low' | 'high';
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

/** The far-off landmark of each continent citadel (unique silhouette piece behind or above the keep). */
function buildLandmark(H: MonHelpers, M: KitMats, g: THREE.Group, id: number, ctx: CitadelCtx, t: TownDef): void {
  // North landmark plaza: anchor clear of the north avenue (|x| <= 12) and the north gate (z=-247).
  const root = new THREE.Group(); root.position.set(CITADEL_SPEC.landmark.x, 0, CITADEL_SPEC.landmark.z + 63); g.add(root);
  switch (id) {
    case 0: {
      // Vardfjell: dragon-roofed stave spire behind the keep (stone base, stave tower, three stacked shingle roofs, crossed gable horns).
      H.box(root, M.stone, 10.6, 7.4, 10.6, 0, 2.6, -63);
      H.box(root, M.stone, 9.2, 0.7, 9.2, 0, 6.6, -63);
      H.box(root, M.timber, 6.6, 17, 6.6, 0, 6.9 + 8.5, -63);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) H.box(root, M.timber, 0.72, 17, 0.72, sx * 3.25, 15.4, -63 + sz * 3.25);
      for (const sz of [-1, 1]) for (const k of [-1.6, 0, 1.6]) H.box(root, M.timber, 0.4, 16, 0.34, k, 15.4, -63 + sz * 3.42, 0, 0, 0, false);
      for (const [r, h, y] of [[5.9, 6.6, 24.3], [4.3, 5.4, 29.1], [2.8, 6.0, 33.4]] as [number, number, number][]) {
        const c = new THREE.Mesh(new THREE.ConeGeometry(r, h, 4), M.roof); c.rotation.y = Math.PI / 4; c.position.set(0, y, -63); c.castShadow = true; c.receiveShadow = true; root.add(c);
      }
      // crossed dragon-head gable horns with gold eyes
      for (const sx of [-1, 1]) {
        H.box(root, M.timber, 2.8, 0.44, 0.44, sx * 4.7, 24.9, -63 + sx * 2.7, sx * 0.5, 0, sx * 0.32, false);
        H.box(root, M.timber, 2.6, 0.42, 0.42, sx * 4.7, 27.9, -63 - sx * 2.7, -sx * 0.5, 0, sx * 0.32, false);
        H.sphere(root, M.trim, 0.3, sx * 5.5, 25.4, -63 + sx * 3.1, 1, 0.8, 1, false);
        H.sphere(root, M.trim, 0.28, sx * 5.5, 28.4, -63 - sx * 3.1, 1, 0.8, 1, false);
      }
      H.cyl(root, M.iron, 0.06, 0.12, 2.4, 0, 37.2, -63, 6, 0, 0, 0, false);
      break;
    }
    case 1: {
      // Sylvanor: the Green Crown, a tall round tower flanked by two lesser round towers with conical green-slate roofs.
      towerRound(H, M, root, 0, -63, { r: 5.2, h: 34, baseY: 0, roof: 'cone', roofH: 11.5, machicolation: true, slits: 8, bands: 4, seg: 12 });
      for (const sx of [-1, 1]) towerRound(H, M, root, sx * 13, -59.5, { r: 3.5, h: 26, baseY: 0, roof: 'cone', roofH: 8.5, machicolation: true, slits: 4, bands: 3, seg: 10 });
      // green timber hoarding gallery on the main tower
      H.cyl(root, M.timber, 6.4, 5.4, 1.5, 0, 29.5, -63, 12);
      H.cyl(root, M.roof, 7.6, 6.4, 0.9, 0, 30.7, -63, 12);
      break;
    }
    case 2: {
      // Mirefen: the Beacon Light on a harbour mole outside the east gate.
      const bx = 208, bz = 115, by = worldHeight(t.x + 272, t.z + 82) - t.y - 1.4;
      towerRound(H, M, root, bx, bz, { r: 3.3, h: 25, baseY: by, roof: 'battlement', machicolation: true, slits: 5, bands: 4, seg: 10 });
      H.cyl(root, M.timber, 4.1, 3.5, 0.55, bx, by + 24.4, bz, 10);
      addBrazier(root, H, bx, by + 25.3, bz, 3.0, 0xffd27a);
      H.sphere(root, M.glow, 0.55, bx, by + 30.2, bz, 1, 1.3, 1, false);
      break;
    }
    case 3: {
      // Solmara: the great wind tower (badgir) on a skyline of lesser wind towers.
      windTower(H, M, root, 0, -63, { w: 9, h: 31, roofMat: M.roof, cap: 'flat' });
      windTower(H, M, root, 10.5, -58, { w: 5.5, h: 19, roofMat: M.roof, cap: 'flat' });
      windTower(H, M, root, -10.5, -58, { w: 5.5, h: 16, roofMat: M.roof, cap: 'flat' });
      break;
    }
    case 4: {
      // Frostspine: the Frost Crown tower, crowned with blue ice crystals.
      const ty = towerRound(H, M, root, 0, -63, { r: 4.6, h: 32, baseY: 0, roof: 'battlement', machicolation: true, slits: 6, bands: 4, seg: 12 });
      crystalCluster(H, M, root, 0, ty - 0.5, -63, 13, 2.7, 5, 0.5);
      H.cyl(root, M.snow, 5.4, 5.4, 0.5, 0, ty, -63, 12);
      break;
    }
    case 5: {
      // Emberreach: the Cinder Spire, a basalt forge chimney with iron rings, glowing vents and fire bowls.
      H.cyl(root, M.stone, 5.8, 7.2, 3.2, 0, 1.2, -63, 8);
      H.cyl(root, M.stone, 2.0, 4.4, 36, 0, 3.0 + 18, -63, 8);
      for (const y of [12, 21, 30]) { const rr = 4.4 - (y - 3) / 36 * 2.4; H.cyl(root, M.iron, rr + 0.35, rr + 0.35, 0.62, 0, y, -63, 8); }
      for (const y of [14, 17, 24, 27]) { const a = y * 1.3, rr = 4.4 - (y - 3) / 36 * 2.4 + 0.12; H.box(root, M.fire, 1.0, 2.4, 0.7, Math.cos(a) * rr, y, -63 + Math.sin(a) * rr, Math.PI / 2 - a, 0, 0, false); }
      H.cyl(root, M.iron, 2.6, 2.1, 1.1, 0, 39.4, -63, 8);
      H.cyl(root, M.fire, 2.1, 2.2, 0.9, 0, 40.3, -63, 8, 0, 0, 0, false);
      for (const sx of [-1, 1]) { H.cyl(root, M.stone, 1.5, 2.5, 20, sx * 9.5, 9.6, -60, 8); H.cyl(root, M.iron, 1.9, 1.6, 0.6, sx * 9.5, 19.9, -60, 8); addBrazier(root, H, sx * 9.5, 20.2, -60, 2.4, 0xff8a3a); }
      break;
    }
    case 6: {
      // Stormreach: the rock-crag plinth steps are built in the main builder; add the lantern posts of the abbey cloister wall.
      for (const sx of [-1, 1]) { H.cyl(root, M.stone, 1.7, 2.3, 6.0, sx * 7.4, 8.0, -52.6, 8); addBrazier(root, H, sx * 7.4, 11.0, -52.6, 1.7, 0xbfe8ff); }
      break;
    }
    case 7: {
      // Qasr Aman: palace minarets at the corners of the domed palace block.
      for (const sx of [-1, 1]) minaret(H, M, root, sx * 10.2, -45.2, { w: 3.0, h: 24, roofMat: M.roof, base: false });
      break;
    }
    case 8: {
      // Aetheris: the Astral Needle, a crystal spire between two slowly turning floating rings.
      const ty = towerRound(H, M, root, 0, -63, { r: 4.4, h: 31, baseY: 0, roof: 'flat', machicolation: true, slits: 6, bands: 5, seg: 8 });
      for (const y of [14, 22, 29]) H.cyl(root, M.crystal, 4.5, 4.5, 0.42, 0, y, -63, 8);
      crystalCluster(H, M, root, 0, ty - 0.6, -63, 15, 3.0, 6, 0.4);
      floatRing(M, root, 11, 0.5, 0, 34, -63, ctx.spin);
      floatRing(M, root, 7.5, 0.4, 0, 41, -63, ctx.spin);
      for (let i = 0; i < 4; i++) {
        const a = i * 1.57 + 0.4; const sh = new THREE.Mesh(new THREE.OctahedronGeometry(0.9, 0), M.crystal);
        sh.position.set(Math.cos(a) * 9, 30 + i * 3, -63 + Math.sin(a) * 9); sh.userData.spin = true; root.add(sh);
        ctx.spin.push({ obj: sh, sx: 0.1, sy: 0.35, sz: 0.08, baseY: sh.position.y, bob: 1.2 });
      }
      break;
    }
  }
}

/** Gatehouse and the outer defence of the south gate (barbican, chain gate, bridge, courtyard, outer arch). */
function buildGate(H: MonHelpers, M: KitMats, gate: THREE.Group, g: THREE.Group, id: number, S: Style, t: TownDef): void {
  const wallH = S.wallH ?? 11.5, glow = S.glow;
  // Terrain height at a point outside the gate, relative to the citadel floor (gate-local y).
  const gy = (lx: number, lz: number): number => worldHeight(t.x + lx, t.z + CITADEL_SPEC.wallCenter + lz) - t.y - CITADEL_FLOOR_Y;
  // short wing walls closing the corner between the curtain wall and the gate towers (on the landing)
  for (const sx of [-1, 1]) wallRun(H, M, gate, sx * 17.2, -2.8, sx * 12.4, -0.4, wallH - 0.6, 2.3, { mat: M.stone });
  // side wing walls of a barbican, running level along the hillside from the outer gate
  const wings = (zw: number, span: number, h: number, mat: THREE.Material, inner = 0): void => {
    for (const sx of [-1, 1]) {
      const x0 = sx * (span + inner), x1 = sx * (span + 9.5), yb = gy((x0 + x1) / 2, zw) - 1.1;
      wallRun(H, M, gate, x0, zw, x1, zw, h, 2.0, { mat, y: yb, merlonH: 0.8 });
    }
  };
  switch (id) {
    case 0: {
      gateBlock(H, M, gate, { halfBlock: 6.9, blockH: 15.5, towerType: 'square', towerGap: 11, towerW: 8.8, towerH: 21, towerRoof: 'pyramid', towerRoofH: 7, roofMat: M.roof, lanternColor: glow });
      // the ground falls away steeply outside this gate, so the gatehouse stands alone (no outer barbican)
      for (const sx of [-1, 1]) {
        const yb = gy(sx * 17.6, 1.6) - 1.0;
        H.box(gate, M.stone, 4.6, 9.4, 7.0, sx * 17.6, yb + 3.2, 1.4, 0, 0, 0);
        merlonRun(H, M.stone, gate, sx * 15.0, 4.9, sx * 20.2, 4.9, yb + 7.9, { h: 0.9, w: 0.95, gap: 0.8, t: 0.5, base: 0.3 });
        addLantern(gate, H, sx * 16.4, yb + 7.4, 5.2, 1.3, glow);
      }
      break;
    }
    case 1: {
      gateBlock(H, M, gate, { halfBlock: 6.9, blockH: 16.5, towerType: 'round', towerGap: 11.2, towerR: 4.4, towerH: 23.5, towerRoof: 'cone', towerRoofH: 9.5, roofMat: M.roof, lanternColor: glow });
      for (const sx of [-1, 1]) {
        const yb = gy(sx * 10.6, 15.2) - 1.0;
        towerRound(H, M, gate, sx * 10.6, 15.2, { r: 2.9, h: 9.5, baseY: yb, roof: 'cone', roofH: 4.2, slits: 3, bands: 2, seg: 10 });
        addLantern(gate, H, sx * 10.6, yb + 7.6, 15.2 + 3.0, 1.2, glow);
      }
      outerGate(H, M, gate, { z: 15.2, hw: 4.9, h: 7.0, span: 7.6, y: gy(0, 15.2) - 0.5 });
      wings(15.2, 7.6, 5.8, M.stone);
      break;
    }
    case 2: {
      gateBlock(H, M, gate, { halfBlock: 6.8, blockH: 15.0, towerType: 'square', towerGap: 11, towerW: 8.6, towerH: 19.5, towerRoof: 'gable', towerRoofH: 5.0, roofMat: M.roof, lanternColor: glow });
      for (const sx of [-1, 1]) {
        const yb = gy(sx * 11.0, 15.6) - 1.0;
        towerRound(H, M, gate, sx * 11.0, 15.6, { r: 3.0, h: 13.0, baseY: yb, roof: 'battlement', machicolation: true, slits: 3, bands: 2, seg: 10 });
        addLantern(gate, H, sx * 11.0, yb + 9.8, 15.6 + 3.0, 1.35, glow);
        // breakwater mole running out from the chain towers, following the shore
        const by = gy(sx * 21, 16.8);
        wallRun(H, M, gate, sx * 12.2, 16.4, sx * 31.0, 17.2, 4.0, 2.2, { mat: M.stone, merlonH: 0.8, y: by - 1.0 });
        for (const k of [0.35, 0.7]) { const px = sx * (14 + k * 16), py = gy(px, 16.4); H.cyl(gate, M.timber, 0.24, 0.32, 5.0, px, py + 1.6, 16.3, 8); addLantern(gate, H, px, py + 4.3, 16.9, 1.1, glow); }
      }
      // the chain boom across the causeway, hung between the chain towers
      chainSpan(H, M.iron, gate, -11.0, gy(0, 15.6) + 8.6, 15.6, 11.0, gy(0, 15.6) + 8.6, 15.6, 2.0, 14);
      chainSpan(H, M.iron, gate, -11.0, gy(0, 15.6) + 11.0, 15.6, 11.0, gy(0, 15.6) + 11.0, 15.6, 1.4, 14);
      break;
    }
    case 3: {
      gateBlock(H, M, gate, { halfBlock: 6.6, blockH: 14.5, towerType: 'round', towerGap: 10.8, towerR: 4.2, towerH: 18.5, towerRoof: 'flat', archShape: 'pointed', lanternColor: glow });
      for (const sx of [-1, 1]) {
        const yb = gy(sx * 10.2, 15.4) - 1.0;
        towerRound(H, M, gate, sx * 10.2, 15.4, { r: 2.8, h: 9.0, baseY: yb, roof: 'flat', slits: 2, bands: 2, seg: 8 });
        addLantern(gate, H, sx * 10.2, yb + 7.0, 15.4 + 2.8, 1.2, glow);
      }
      outerGate(H, M, gate, { z: 15.4, hw: 4.8, h: 6.2, span: 7.4, wallMat: M.wall, archMat: M.stone, y: gy(0, 15.4) - 0.5 });
      wings(15.4, 7.4, 4.6, M.wall);
      break;
    }
    case 4: {
      gateBlock(H, M, gate, { halfBlock: 6.9, blockH: 16.0, towerType: 'round', towerGap: 11.2, towerR: 4.3, towerH: 23, towerRoof: 'cone', towerRoofH: 10.5, roofMat: M.roof, lanternColor: glow });
      H.box(gate, M.snow, 14.2, 0.22, 7.2, 0, 17.26, 0, 0, 0, 0, false);
      // the glacier slope drops away outside this gate: crystal-crowned wing turrets instead of an outer barbican
      for (const sx of [-1, 1]) {
        const yb = gy(sx * 17.6, 1.6) - 1.0;
        H.box(gate, M.stone, 3.2, 8.0, 4.6, sx * 17.6, yb + 2.6, 1.2, 0, 0, 0);
        H.box(gate, M.stone, 3.8, 0.5, 5.2, sx * 17.6, yb + 6.8, 1.2);
        crystalCluster(H, M, gate, sx * 17.6, yb + 7.1, 1.2, 5.2, 1.25, 3, 0.6 + sx);
      }
      break;
    }
    case 5: {
      gateBlock(H, M, gate, { halfBlock: 7.0, blockH: 16.5, towerType: 'square', towerGap: 11.2, towerW: 9.0, towerH: 22, towerRoof: 'battlement', roofMat: M.roof, lanternColor: glow });
      // iron bands wrapping the gate towers and the gate block
      for (const sx of [-1, 1]) { H.box(gate, M.iron, 9.4, 0.5, 0.5, sx * 11.2, 6.5, 4.55); H.box(gate, M.iron, 9.4, 0.5, 0.5, sx * 11.2, 12.5, 4.55); }
      H.box(gate, M.iron, 14.6, 0.5, 0.36, 0, 9.2, 2.86);
      // basalt causeway over lava pools: the stone deck follows the terrain from the gate steps, with lantern piers and basalt pylons
      const z0 = CITADEL_SPEC.wallThickness / 2 + CITADEL_SPEC.apronLength;
      for (const sx of [-1, 1]) {
        for (const k of [1.6, 5.6, 9.6]) {
          const pz = z0 + k, py = worldHeight(t.x + sx * 5.2, t.z + CITADEL_SPEC.wallCenter + pz) - t.y + 0.16;
          H.box(g, M.stone, 1.1, 1.5, 1.1, sx * 5.2, py + 0.55, pz);
          H.box(g, M.stone, 1.35, 0.24, 1.35, sx * 5.2, py + 1.4, pz, 0, 0, 0, false);
          H.cyl(g, M.iron, 0.1, 0.14, 3.2, sx * 5.2, py + 3.0, pz, 6);
          addLantern(g, H, sx * 4.55, py + 4.9, pz, 1.15, glow);
          // lava pools and stone kerbs flanking the causeway
          H.box(g, M.fire, 2.2, 0.34, 3.0, sx * 8.0, worldHeight(t.x + sx * 8.0, t.z + CITADEL_SPEC.wallCenter + pz + 1.2) - t.y + 0.04, pz + 1.2, 0, 0, 0, false);
          H.box(g, M.stone, 0.55, 1.1, 3.2, sx * 6.5, worldHeight(t.x + sx * 6.5, t.z + CITADEL_SPEC.wallCenter + pz + 1.2) - t.y + 0.1, pz + 1.2);
        }
        // basalt pylon with a fire bowl at the far end of the causeway
        const pz = z0 + 12.6, py = worldHeight(t.x + sx * 7.2, t.z + CITADEL_SPEC.wallCenter + pz) - t.y;
        H.cyl(g, M.stone, 1.1, 1.7, 6.4, sx * 7.2, py + 2.4, pz, 6);
        addBrazier(g, H, sx * 7.2, py + 5.4, pz, 1.9, 0xff8a3a);
      }
      break;
    }
    case 6: {
      gateBlock(H, M, gate, { halfBlock: 6.9, blockH: 16.0, towerType: 'round', towerGap: 11.2, towerR: 4.4, towerH: 22, towerRoof: 'cone', towerRoofH: 8.5, roofMat: M.roof, lanternColor: glow });
      for (const sx of [-1, 1]) {
        const yb = gy(sx * 12.5, 8.6) - 1.0;
        H.box(gate, M.stone, 1.6, 7.2, 1.3, sx * 12.5, 3.4, 9.0);
        H.box(gate, M.stone, 1.7, 4.6, 1.4, sx * 12.5, yb + 1.8, 13.8);
      }
      outerGate(H, M, gate, { z: 15.2, hw: 4.9, h: 6.0, span: 7.4, y: gy(0, 15.2) - 0.5 });
      wings(15.2, 7.4, 4.6, M.stone);
      // small bell-cote over the outer gate arch
      const by = gy(0, 15.2) - 0.5;
      H.box(gate, M.stone, 1.7, 2.1, 0.9, 0, by + 6.85, 15.2);
      H.box(gate, M.dark, 0.8, 1.1, 0.3, 0, by + 6.9, 15.66, 0, 0, 0, false);
      gableRoof(H, M.roof, M.timber, gate, 2.1, 1.0, by + 7.9, 0.85, { over: 0.12, overZ: 0.12 });
      break;
    }
    case 7: {
      // great pishtaq gate (open passage) between twin minarets, with a courtyard and a smaller outer pishtaq
      pishtaq(H, M, gate, 0, 0, 0, { w: 27, h: 21.5, ow: 4.7, ah: 8.4, depth: 4.6, roofMat: M.roof, bandMat: M.tile, open: true });
      for (const sx of [-1, 1]) minaret(H, M, gate, sx * 16.2, 0, { w: 3.6, h: 31, roofMat: M.roof });
      for (const sx of [-1, 1]) {
        // courtyard side wall on the slope, and a domed corner pavilion at the outer gate
        const y0 = gy(sx * 12.4, 6.0) - 1.0, y1 = gy(sx * 12.2, 14.4) - 1.0;
        wallRun(H, M, gate, sx * 12.5, 6.0, sx * 12.2, 14.4, 9.2, 2.3, { mat: M.wall, merlonH: 0.75, y: (y0 + y1) / 2 });
        const yb = gy(sx * 12.0, 14.6) - 0.9;
        towerRound(H, M, gate, sx * 12.0, 14.6, { r: 2.7, h: 9.5, baseY: yb, roof: 'dome', roofMat: M.roof, slits: 2, bands: 2, seg: 8 });
      }
      pishtaq(H, M, gate, 0, 15.6, 0, { w: 16, h: 10.5, ow: 4.6, ah: 5.2, depth: 2.6, roofMat: M.roof, bandMat: M.tile, open: true, y: gy(0, 15.6) - 0.6 });
      break;
    }
    case 8: {
      gateBlock(H, M, gate, { halfBlock: 7.0, blockH: 17.5, towerType: 'round', towerGap: 11.4, towerR: 4.4, towerH: 25, towerRoof: 'spire', towerRoofH: 12, roofMat: M.roof, archShape: 'pointed', ow: 4.3, ah: 9.0, lanternColor: glow });
      for (const sx of [-1, 1]) {
        crystalCluster(H, M, gate, sx * 5.0, 19.3, 0, 5.6, 1.35, 3, 0.4 + sx);
        const yb = gy(sx * 9.6, 15.2) - 1.0;
        H.box(gate, M.stone, 2.4, 6.0, 2.4, sx * 9.6, yb + 3.0, 15.2);
        H.box(gate, M.stone, 2.8, 0.5, 2.8, sx * 9.6, yb + 6.1, 15.2);
        crystalCluster(H, M, gate, sx * 9.6, yb + 6.3, 15.2, 4.6, 1.15, 3, 0.9 + sx);
        addLantern(gate, H, sx * 9.6, yb + 2.4, 15.2 + 2.9, 1.3, glow);
      }
      outerGate(H, M, gate, { z: 15.2, hw: 4.8, h: 5.8, span: 7.4, archMat: M.stone, y: gy(0, 15.2) - 0.5 });
      wings(15.2, 7.4, 4.6, M.stone);
      break;
    }
  }
}

export function buildCitadel(g: THREE.Group, t: TownDef, c: ContinentDef, ctx: CitadelCtx): void {
  const H = ctx.helpers; const id = c.id; const S = CITADEL_STYLES[id] ?? CITADEL_STYLES[0];
  // Shared material set: house walls, stone, slate, timber and door carry the CC0 maps; trim, cloth, glass,
  // iron, embers, crystal and the magic glows stay colour-only. Everything is folded per material at the end.
  const house: BuildMats = makeBuildingMats(H, 'cit_h_' + id, { wall: S.wall, stone: S.stone, roof: S.roof, glassGlow: S.glow });
  // 4K look: lime-plastered town houses and halls (textured as 'wall'), dressed stone on every curtain wall, tower,
  // gate and keep (below). The plaster uses the same continent wall colour and the same 'wall' audit kind.
  const plasterM = surfaceMat(H, 'cit_plaster_' + id, S.wall, 0.94, 0.02, 'wall', 4.0, 0.7);
  house.wall = plasterM;
  const trimM = markPlain(H.mat('cit_trim_' + id, S.trim, 0.3, 0.9, 0x2a1a00, 0.2));
  const glowM = markPlain(H.mat('cit_glow_' + id, S.glow, 0.4, 0.1, S.glow, 2.2));
  // Woven cloth banner: generated weave map with a trim border and diamond emblem in the continent colours.
  const bannerM = bannerMaterial(H, 'cit_banner_' + id, S.banner, S.trim, S.banner, 0.1, id);
  const glassM = registerWindowGlass(markPlain(H.mat('cit_glass_' + id, 0x2c2118, 0.35, 0.1, S.glow, 0.6)));
  const fireM = markPlain(H.mat('cit_fire', 0xff7a2a, 0.4, 0.1, 0xff5a1a, 2.4));
  const darkM = markPlain(H.mat('cit_dark_' + id, 0x1a1c22, 0.8, 0.2));
  const timberM = surfaceMat(H, 'cit_timber', S.timber ?? 0x4a3424, 0.86, 0.04, 'wood', 2.4, 0.85);
  const doorM = surfaceMat(H, 'cit_door', S.door ?? 0x3a2a1c, 0.8, 0.05, 'wood', 1.5, 0.85);
  house.timber = timberM; house.door = doorM; house.glass = glassM; house.gold = trimM;
  const rockM = surfaceMat(H, 'cit_rock_' + id, S.rock ?? S.stone, 0.95, 0.02, 'cliff', 1.3, 1.0);
  const snowM = surfaceMat(H, 'cit_snow', 0xf2f7ff, 0.86, 0.0, 'cliff', 1.4, 0.6);
  const crystalM = markPlain(H.mat('cit_crystal_' + id, S.crystal ?? 0x9ad8ff, 0.15, 0.45, 0x6ac8ff, 1.4));
  const tileM = markPlain(H.mat('cit_tile_' + id, S.tile ?? 0x2e8a9a, 0.35, 0.35, S.tile ?? 0x2e8a9a, 0.25));
  const clothM = (S.cloth ?? [0xffd27a, 0xffffff, 0xc04a3a]).map((col, i) => markPlain(H.mat('cit_cloth_' + id + '_' + i, col, 0.85, 0.0)));
  const M: KitMats = { house, wall: house.stone, stone: house.stone, roof: house.roof, timber: timberM, door: doorM, glass: glassM, iron: house.iron, trim: trimM, glow: glowM, banner: bannerM, fire: fireM, dark: darkM, crystal: crystalM, snow: snowM, rock: rockM, tile: tileM, cloth: clothM };
  const wallH = S.wallH ?? 11.5, roofKind = S.roofKind;

  // Floor materials: the 500 m interior is one flat paved plane, so it needs its own high repeat.
  const plazaM = H.mat('cit_plaza_' + id, S.stone, 0.9, 0.06); useSurface(plazaM, 'wall', 24, 0.9);
  const inlayM = H.mat('cit_inlay_' + id, new THREE.Color(S.stone).lerp(new THREE.Color(S.glow), 0.22).getHex(), 0.7, 0.15); useSurface(inlayM, 'cliff', 9, 0.8);
  // Town 4K map set: plaster, stone, slate, timber, paving, forged iron, gold trim and woven banners.
  useTownTex(house.wall, 'plaster', { normalScale: 0.6 });
  useTownTex(house.stone, 'stone', { normalScale: 1.2 });
  useTownTex(house.roof, 'roof', { normalScale: 1.0 });
  useTownTex(timberM, 'wood', { normalScale: 0.95 });
  useTownTex(doorM, 'wood', { normalScale: 0.8 });
  useTownTex(plazaM, 'paving', { normalScale: 1.0 });
  useTownTex(inlayM, 'paving', { normalScale: 1.0 });
  useTownTex(rockM, 'stone', { normalScale: 1.2 });
  useTownTex(house.iron, 'metal', { normalScale: 0.8 });
  useTownTex(trimM, 'metal', { normalScale: 0.55 });
  useTownTex(bannerM as THREE.MeshPhysicalMaterial, 'cloth', { keepColour: true, normalScale: 0.9 });
  // Near-camera fade (one shader test, no extra meshes/lights) on every solid citadel material: if the camera
  // gets inside a wall or roof, the near surfaces fade so the hero stays visible.
  for (const m of [house.wall, house.stone, house.roof, house.timber, house.door, house.iron, house.glass, trimM, darkM, rockM, snowM, tileM, crystalM, plazaM, inlayM]) applyCamFade(m);
  // Merged wooden props near the plaza edge: crates, barrels and fences (folded into the timber bucket).
  const props = new THREE.Mesh(woodPropGeo(CITADEL_FLOOR_Y, true), timberM); props.castShadow = true; props.receiveShadow = true; g.add(props);
  groundProp(props, 'wood-props');

  // One flat paved interior plane: 496 m square (under the wall line), top exactly at CITADEL_FLOOR_Y.
  // No 500 x 500 m floor grid is sampled: the analytic citadel field (citadelField.ts) gives the height.
  const slab = new THREE.Mesh(new THREE.BoxGeometry(CITADEL_SPEC.wallCenter * 2, CITADEL_SPEC.floorSlabThickness, CITADEL_SPEC.wallCenter * 2), plazaM);
  slab.position.y = CITADEL_FLOOR_Y - CITADEL_SPEC.floorSlabThickness / 2; slab.receiveShadow = true; g.add(slab);

  // Rock base skirt under the citadel walls (tall cliff-crag skirt for Stormreach).
  const plinthH = id === 6 ? 5.2 : id === 4 || id === 8 ? 2.6 : 1.9;
  H.box(g, rockM, (CITADEL_SPEC.wallCenter + 2.6) * 2, plinthH, (CITADEL_SPEC.wallCenter + 2.6) * 2, 0, 0.1 - plinthH / 2, 0);

  // Square 500 m curtain wall at +/- wallCenter (outer face at +/- 250 m): four gate gaps and large cheap crenels.
  squareCurtain(H, M, g, { h: wallH, t: CITADEL_SPEC.wallThickness, mat: house.stone, stone: house.stone, gap: 6.6, corner: 2.8, merlonW: 5.5, merlonGap: 5.5 });
  // Four square corner towers; each wall's gatehouse supplies the twin gate towers and the vertical accents.
  const R = CITADEL_SPEC.wallCenter;
  const towerPts: [number, number][] = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) towerPts.push([sx * R, sz * R]);
  const seenTower = new Set<string>();
  for (const [x, z] of towerPts) {
    const key = `${x.toFixed(1)},${z.toFixed(1)}`; if (seenTower.has(key)) continue; seenTower.add(key);
    const th = (S.towerH ?? 18) + 2.0, r = S.towerR ?? 4.1;
    if (S.tower === 'square') towerSquare(H, M, g, x, z, { w: r * 1.9, h: th, baseY: -0.6, roof: S.towerRoof ?? 'battlement', roofH: S.towerRoofH, machicolation: true, quoins: true, slits: true, bands: 3 });
    else towerRound(H, M, g, x, z, { r, h: th, baseY: -0.6, roof: S.towerRoof ?? 'cone', roofH: S.towerRoofH ?? r * 2.1, machicolation: true, slits: 5, bands: 3 });
    const out = Math.hypot(x, z) || 1;
    addLantern(g, H, x + x / out * (r * 0.75 + 0.35), th * 0.62, z + z / out * (r * 0.75 + 0.35), 1.35, S.glow);
  }

  // Four gates: the south gate uses the full continent gatehouse; north, east and west use the side gatehouse builder.
  const gate = new THREE.Group(); gate.position.set(0, CITADEL_FLOOR_Y, R); g.add(gate);
  // Threshold slab under the gate passage (top flush with the floor, no block across the opening).
  H.box(gate, house.stone, (CITADEL_SPEC.gateOpeningHalf + 0.4) * 2, CITADEL_SPEC.floorSlabThickness, CITADEL_SPEC.gateDepth + 0.2, 0, -CITADEL_SPEC.floorSlabThickness / 2, 0);
  buildGate(H, M, gate, g, id, S, t);
  // Flat aprons (10 m) and outer steps (4 x 0.15 m) at all four gates; the plateau is flat at every gate (r <= 264 < 360).
  for (const dir of [{ dx: 0, dz: 1 }, { dx: 0, dz: -1 }, { dx: 1, dz: 0 }, { dx: -1, dz: 0 }]) {
    const alongX = dir.dx !== 0;
    H.box(g, house.stone, alongX ? CITADEL_SPEC.apronLength : 14, CITADEL_SPEC.floorSlabThickness, alongX ? 14 : CITADEL_SPEC.apronLength,
      dir.dx * (CITADEL_SPEC.half + CITADEL_SPEC.apronLength / 2), CITADEL_FLOOR_Y - CITADEL_SPEC.floorSlabThickness / 2, dir.dz * (CITADEL_SPEC.half + CITADEL_SPEC.apronLength / 2));
    for (let k = 1; k <= CITADEL_SPEC.stepCount; k++) {
      const top = CITADEL_FLOOR_Y - k * CITADEL_SPEC.stepRise;
      if (top <= 0.001) continue; // last step ends exactly at the terrain
      const r = CITADEL_SPEC.half + CITADEL_SPEC.apronLength + (k - 0.5) * CITADEL_SPEC.stepRun;
      H.box(g, house.stone, alongX ? CITADEL_SPEC.stepRun : 10, top, alongX ? 10 : CITADEL_SPEC.stepRun,
        dir.dx * r, top / 2, dir.dz * r, 0, 0, 0, false);
    }
  }

  // Central monument (unique per continent) in the open grand court.
  const mon = new THREE.Group(); mon.position.y = 0.72; g.add(mon);
  buildMonument(mon, id, H, ctx.spin);

  // Keep beside the north avenue (north-west of it), clear of the carriageway, terraces and landmark plaza.
  const keepW = S.keepW ?? 12, keepD = S.keepD ?? 10;
  keepTower(H, M, g, CITADEL_SPEC.keep.x, CITADEL_SPEC.keep.z, {
    shape: S.keep ?? 'square', w: keepW, d: keepD, h: S.keepH ?? 20, roof: S.keepRoof ?? 'battlement', roofH: S.keepRoofH,
    machicolation: true, cornerTurrets: id === 0, lanternColor: S.glow
  });
  buildLandmark(H, M, g, id, ctx, t);

  // Chapel beside the west avenue, clear of the carriageway and role buildings.
  if (id === 6) {
    chapel(H, M, g, CITADEL_SPEC.chapel.x, CITADEL_SPEC.chapel.z, Math.PI / 2, { w: 8, d: 12, h: 8, tower: 'belfry', towerH: 30, spireH: 15.5, lanternColor: S.glow });
  } else if (id === 7) {
    chapel(H, M, g, CITADEL_SPEC.chapel.x, CITADEL_SPEC.chapel.z, Math.PI / 2, { w: 6.6, d: 9.5, h: 6.2, roofMat: M.roof, tower: 'none', lanternColor: 0xffd58a });
    minaret(H, M, g, CITADEL_SPEC.chapel.x + 5.8, CITADEL_SPEC.chapel.z - 3.8, { w: 2.6, h: 16, roofMat: M.roof, base: false });
  } else {
    chapel(H, M, g, CITADEL_SPEC.chapel.x, CITADEL_SPEC.chapel.z, Math.PI / 2, { w: 6.6, d: 9.5, h: 6.4, roofMat: M.roof, snowMat: S.snow ? snowM : undefined, tower: 'spire', towerH: 8.6, spireH: 4.8, lanternColor: S.glow });
  }

  // New layout: four avenues and gates, octagonal grand court (stalls, well and waystone inside), terraces with
  // guild and temple wings, the service quarter and one walk-in building per service role. The keep, landmark and
  // monument above stay exactly where they were.
  const npcDefs = buildCitadelLayout(H, M, house, g, t, {
    inlayM, plazaM, roofMat: M.roof, wallM: house.wall, stoneM: house.stone, roofKind, snowMat: S.snow ? snowM : undefined,
    glow: S.glow, id
  });
  buildAvenueStatues(H, M, g, house.stone, house.stone, trimM);
  // First citadel (Vardfjell): medieval and Gothic manors line the avenues. Shared 4K materials, merged below.
  if (id === 0) {
    buildTownManors(H, M, g, S.snow ? snowM : undefined);
    // White peg square hero tree: cobalt-blue magnolia in a round stone ring planter, centred on the yard.
    g.add(buildMagnoliaTree());
  }

  // Owned guildhouse door in the citadel.
  if (ctx.ownedTownId === t.id) {
    const gh = new THREE.Group(); gh.position.set(-38, CITADEL_FLOOR_Y - 0.2, 150); gh.rotation.y = 0.7; g.add(gh);
    H.box(gh, house.wall, 11, 6, 8, 0, 3.2, 0); H.box(gh, house.roof, 12, 2.2, 9, 0, 7.2, 0); H.box(gh, darkM, 2.2, 3.4, 0.3, 0, 1.9, 4.05); H.box(gh, trimM, 11.4, 0.5, 8.4, 0, 6.25, 0);
    for (const sx of [-1, 1]) addLantern(gh, H, sx * 2.4, 3.4, 4.45, 1.1, S.glow);
  }

  // Every service NPC lives inside the citadel walls.
  // Every service NPC stands inside their own building at their station (placements from citadelLayout).
  for (let i = 0; i < npcDefs.length; i++) {
    const d = npcDefs[i];
    const ng = new THREE.Group(); ng.position.set(d.x, 0.9, d.z); g.add(ng);
    ng.userData.decor = true;
    // Real human figure (skinned skeleton, role outfit, face, held prop) plus a small glow marker above the head.
    const rig = addNpcFigure(ng, { type: d.type, name: d.name, color: d.color, detail: ctx.npcDetail });
    // Small prop per role so each service is readable at a glance.
    if (d.type === 'mailbox') { H.box(ng, M.timber, 0.16, 1.5, 0.16, 0.9, 0.75, 0.2); H.box(ng, M.iron, 0.8, 0.62, 0.6, 0.9, 1.72, 0.24); H.box(ng, trimM, 0.9, 0.1, 0.7, 0.9, 2.06, 0.24, 0, 0, 0, false); }
    else if (d.type === 'equipment') {
      // Wooden shield on an iron stand with a round iron boss and a gold rim.
      H.cyl(ng, M.iron, 0.05, 0.07, 1.9, 0.95, 0.95, 0.1, 6);
      H.cyl(ng, M.timber, 0.62, 0.62, 0.1, 0.95, 2.0, 0.14, 14, Math.PI / 2);
      H.cyl(ng, trimM, 0.66, 0.66, 0.05, 0.95, 2.0, 0.1, 14, Math.PI / 2, 0, 0, false);
      H.sphere(ng, M.iron, 0.12, 0.95, 2.0, 0.2, 1, 1, 0.6);
    }
    else if (d.type === 'stones') { H.cyl(ng, M.timber, 0.5, 0.56, 0.9, 0.95, 0.45, 0.1, 10); H.box(ng, M.stone, 1.0, 0.14, 0.9, 0.95, 0.97, 0.1); H.sphere(ng, glowM, 0.36, 0.95, 1.42, 0.1, 1, 1.2, 1, false); H.glowSprite(ng, S.glow, 1.6, 0.95, 1.5, 0.1, 0.6); }
    else if (d.type === 'quest') { H.cyl(ng, H.mat('quest_scroll', 0xf0e0b8, 0.8, 0.0), 0.18, 0.18, 1.4, -0.9, 1.8, 0.1, 8, 0, 0, 0.3); }
    else if (d.type === 'arena') {
      // Forge-iron sign post on a stone footing with a bracket arm and a hanging carved board (painted crossed-swords emblem). About hero height.
      const wood = H.mat('sign_wood_arena', 0xffffff, 0.82, 0.03, 0x000000, 0, { map: signBoardTexture('arena', id) });
      const px = -0.95, pz = 0.1;
      H.box(ng, M.stone, 0.56, 0.34, 0.56, px, 0.17, pz);
      H.cyl(ng, M.iron, 0.07, 0.11, 2.55, px, 0.34 + 1.275, pz, 8);
      H.box(ng, M.iron, 1.02, 0.075, 0.075, px - 0.48, 2.86, pz);
      H.box(ng, M.iron, 0.075, 0.2, 0.075, px - 0.28, 2.73, pz);
      H.box(ng, M.iron, 0.075, 0.2, 0.075, px - 0.82, 2.73, pz);
      H.box(ng, M.timber, 0.98, 0.72, 0.07, px - 0.52, 2.28, pz);
      H.box(ng, wood, 0.86, 0.6, 0.085, px - 0.52, 2.28, pz, 0, 0, 0, false);
    }
    else if (d.type === 'daily') {
      // Timber-framed notice board on two posts with a painted notices panel. About hero height.
      const wood = H.mat('sign_wood_daily', 0xffffff, 0.82, 0.03, 0x000000, 0, { map: signBoardTexture('daily', id) });
      const px = -0.95, pz = 0.1;
      for (const sx of [-0.52, 0.52]) { H.box(ng, M.timber, 0.12, 2.2, 0.12, px + sx, 1.1, pz); H.box(ng, M.stone, 0.24, 0.2, 0.24, px + sx, 0.1, pz); }
      H.box(ng, M.timber, 1.3, 0.1, 0.14, px, 2.16, pz);
      H.box(ng, M.timber, 1.22, 0.92, 0.07, px, 1.66, pz);
      H.box(ng, wood, 1.06, 0.78, 0.085, px, 1.66, pz, 0, 0, 0, false);
    }
    else if (d.type === 'holiday') { H.cyl(ng, M.timber, 0.06, 0.09, 2.5, -0.9, 1.25, 0.1, 8); H.box(ng, bannerM, 0.9, 0.62, 0.06, -0.47, 2.12, 0.1, 0, 0, 0, false); }
    ng.rotation.y = d.ry;
    ctx.npcs.push({ id: `${t.id}_${d.type}_${i}`, name: joinTitleName(d.title, d.name), type: d.type, x: t.x + d.x, y: t.y + 0.9, z: t.z + d.z, townId: t.id, group: ng, rig });
  }

  // Owning guild: banner and name shown on the citadel (title only; the guild gets no other city control).
  if (ctx.owner) {
    const og = new THREE.Group(); og.position.set(-21, 0.8, -30); og.userData.decor = true; g.add(og);
    const gm = H.mat('cit_owner_banner_' + S.banner, S.banner, 0.7, 0.1, S.banner, 0.3);
    for (const sx of [-1, 1]) {
      H.cyl(og, trimM, 0.18, 0.24, 11, sx * 4.2, 5.5, 0, 6);
      H.sphere(og, trimM, 0.34, sx * 4.2, 11.2, 0, 1, 1, 1);
    }
    H.box(og, gm, 8.0, 5.2, 0.3, 0, 7.4, 0);
    H.box(og, trimM, 8.6, 0.5, 0.5, 0, 10.2, 0, 0, 0, 0, false);
    H.box(og, trimM, 8.6, 0.5, 0.5, 0, 4.6, 0, 0, 0, 0, false);
    H.box(og, glowM, 2.2, 2.2, 0.2, 0, 7.4, 0.2, Math.PI / 4, 0, 0, false);
    H.glowSprite(og, S.glow, 3.5, 0, 7.6, 1.2, 0.4);
    const sp = bannerTextSprite(ctx.owner.guildName.slice(0, 22), '#ffe6a8'); sp.position.set(0, 12.6, 0.3); og.add(sp);
    const sp2 = bannerTextSprite(`Owns this citadel · ${ctx.owner.tax}% shop tax`, '#cfe6ff'); sp2.position.set(0, 2.6, 0.3); sp2.scale.set(13, 2.0, 1); og.add(sp2);
  }

  // Holiday decorations: lantern ring and a centrepiece, coloured by the active event.
  if (ctx.event) {
    const pal = ctx.event.palette?.length ? ctx.event.palette : [0xff5a7a, 0x8fd8ff, 0xffd27a];
    const eg = new THREE.Group(); eg.userData.decor = true; g.add(eg);
    for (let i = 0; i < 8; i++) {
      // Eight diagonal posts at 42 m: every post has both |x| and |z| > 12, so no avenue lane is blocked.
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8; const r = 42;
      const lx = Math.cos(a) * r, lz = Math.sin(a) * r;
      // Each post stands on the real stone surface under its footing (not the plateau); local y = 0 is that surface.
      const sy = citadelSurfaceTop(lx, lz);
      const post = new THREE.Group(); post.position.set(lx, sy, lz); groundProp(post, 'festival-post'); eg.add(post);
      // Festival lanterns are real lantern posts: stone footing, slim iron post, bracket arm and the shared iron lantern
      // (framed lamp with a small warm core and a 1.9 m soft glow) hanging from the arm.
      H.box(post, M.stone, 0.78, 0.46, 0.78, 0, 0.23, 0);
      H.box(post, M.stone, 0.6, 0.34, 0.6, 0, 0.62, 0);
      H.cyl(post, M.iron, 0.075, 0.12, 2.9, 0, 0.78 + 1.45, 0, 8);
      H.box(post, M.iron, 0.66, 0.075, 0.075, 0, 0.78 + 2.9 - 0.08, 0.3, 0, 0, 0, false);
      H.box(post, M.iron, 0.07, 0.3, 0.07, 0, 0.78 + 2.9 - 0.2, 0.56, 0, 0, 0, false);
      addLantern(eg, H, lx, sy + 0.78 + 2.9 - 0.62, lz + 0.56, 1.0, 0xffc878);
    }
    // Event-specific topiary / centrepiece just north of the monument. Local y = 0 of `cp` is the stone surface.
    const ex = 26, ez = -26, c1 = pal[0], c2 = pal[pal.length - 1];
    const sy = citadelSurfaceTop(ex, ez);
    const cp = new THREE.Group(); groundProp(cp, 'festival-centrepiece'); eg.add(cp);
    const matA = H.mat('hol_a_' + c1, c1, 0.5, 0.2, c1, 0.7), matB = H.mat('hol_b_' + c2, c2, 0.5, 0.2, c2, 0.7);
    if (ctx.event.id === 'winter' || ctx.event.id === 'newyear') {
      // Winter centrepiece with no tree (all citadels stay tree-free): stepped stone plinth, glowing ice crystal
      // cluster and a gold star lantern on top.
      H.box(cp, M.stone, 5.6, 0.6, 5.6, ex, sy + 0.3, ez);
      H.box(cp, M.stone, 3.8, 0.6, 3.8, ex, sy + 0.9, ez);
      crystalCluster(H, M, cp, ex, sy + 1.2, ez, 5.4, 1.25, 4, 0.5);
      H.box(cp, trimM, 0.44, 0.44, 0.1, ex, sy + 7.5, ez, 0, 0, Math.PI / 4, false);
      addLantern(cp, H, ex, sy + 8.1, ez, 1.1, 0xffd27a);
    } else if (ctx.event.id === 'halloween') {
      for (let k = 0; k < 4; k++) {
        const a = k * 1.57 + 0.4; const px = ex + Math.cos(a) * 4.2, pz = ez + Math.sin(a) * 4.2, sz = 0.8 + (k % 2) * 0.3;
        H.sphere(cp, H.mat('hol_pumpkin_' + k, 0xff7a22, 0.6, 0.1, 0xff5a10, 0.6), sz, px, sy + 0.5 + sz * 0.4, pz, 1, 0.8, 1);
        H.cyl(cp, H.mat('hol_stem', 0x3a5a2a, 0.9, 0.05), 0.14, 0.2, 0.5, px, sy + 0.6 + sz * 1.3, pz, 6);
        H.glowSprite(cp, 0xff9a3a, 1.8, px, sy + 0.7 + sz, pz, 0.5);
      }
      H.cyl(cp, H.mat('hol_arch', 0x2a2230, 0.85, 0.1), 0.5, 0.6, 7.5, ex - 4, sy + 3.75, ez - 3, 8);
      H.cyl(cp, H.mat('hol_arch', 0x2a2230, 0.85, 0.1), 0.5, 0.6, 7.5, ex + 4, sy + 3.75, ez - 3, 8);
      H.sphere(cp, matA, 0.6, ex, sy + 7.4, ez - 3, 1, 0.9, 1); H.glowSprite(cp, c1, 2.4, ex, sy + 7.4, ez - 3, 0.5);
    } else if (ctx.event.id === 'valentine') {
      for (let k = 0; k < 3; k++) {
        const a = k * 2.1 + 0.5; const px = ex + Math.cos(a) * 5, pz = ez + Math.sin(a) * 5;
        // Heart: two round lobes and an upside-down cone whose tip rests on the stone surface.
        const tipY = sy + 1.3 + k;
        H.sphere(cp, matA, 1.5, px - 0.7, tipY + 1.3, pz, 1, 1, 0.8); H.sphere(cp, matA, 1.5, px + 0.7, tipY + 1.3, pz, 1, 1, 0.8);
        const cone = new THREE.Mesh(new THREE.ConeGeometry(1.45, 2.6, 12), matA); cone.rotation.z = Math.PI; cone.position.set(px, tipY, pz); cp.add(cone);
        H.glowSprite(cp, c1, 2.2, px, tipY + 1.3, pz, 0.5);
      }
    } else if (ctx.event.id === 'summer' || ctx.event.id === 'spring' || ctx.event.id === 'midyear') {
      for (let k = 0; k < 5; k++) {
        const a = k * 1.26; const px = ex + Math.cos(a) * 4.6, pz = ez + Math.sin(a) * 4.6;
        H.cyl(cp, H.mat('hol_stemg', 0x3a7a3a, 0.8, 0.05), 0.16, 0.22, 3.2, px, sy + 1.8, pz, 6);
        H.sphere(cp, H.mat('hol_flower_' + (k % 2 ? c1 : c2), k % 2 ? c1 : c2, 0.5, 0.2, k % 2 ? c1 : c2, 0.6), 0.95, px, sy + 3.6, pz, 1, 0.7, 1);
        H.glowSprite(cp, k % 2 ? c1 : c2, 2.0, px, sy + 3.6, pz, 0.5);
      }
      // Fountain basin rests on the stone; water surface sits inside the rim.
      H.cyl(cp, H.mat('hol_fountain', 0xbcd2e6, 0.6, 0.2), 3.6, 0.4, 0.9, ex, sy + 0.45, ez, 14);
      H.cyl(cp, H.mat('hol_water', 0x6fd8ff, 0.2, 0.1, 0x2a9aff, 0.8), 2.9, 2.9, 0.35, ex, sy + 1.0, ez, 14);
      H.glowSprite(cp, 0x8fe0ff, 2.2, ex, sy + 1.6, ez, 0.5);
    } else {
      H.cyl(cp, trimM, 0.5, 0.6, 6, ex, sy + 3.0, ez, 8);
      H.sphere(cp, matA, 1.4, ex, sy + 6.8, ez, 1, 1, 1); H.glowSprite(cp, c1, 3.0, ex, sy + 6.8, ez, 0.55);
      H.sphere(cp, matB, 0.9, ex - 2.2, sy + 5.8, ez + 0.5, 1, 1, 1); H.sphere(cp, matB, 0.9, ex + 2.2, sy + 5.8, ez - 0.5, 1, 1, 1);
    }
  }

  // Ground audit: measure every tagged prop's real mesh base against the stone/paving surface under it before the
  // merge pass folds the pieces away. The result stays on the citadel root for the flush test.
  g.userData.groundProps = auditGroundProps(g);
  // Speed rule: fold every static piece into one mesh per material (lamps into two shared buckets).
  const stats = mergeCitadel(g, ctx.spin);
  // Every merged solid mesh (including monument materials) carries the near-camera fade shader.
  g.traverse((o: any) => {
    if (o.isMesh && o.userData.merged && o.material && o.material.isMeshStandardMaterial) applyCamFade(o.material);
  });
  // Teleport crystal in the grand court: a decor group, so the merge pass leaves it on its own. It uses the shared
  // geometry and materials, so the crystal looks identical in all nine citadels.
  g.add(addTeleportCrystal());
  g.userData.citadel = { id, name: CITADEL_DESIGNS[id].citadel, landmark: CITADEL_DESIGNS[id].landmark, sourceMeshes: stats.source, drawBuckets: stats.buckets, tris: stats.tris };
}
