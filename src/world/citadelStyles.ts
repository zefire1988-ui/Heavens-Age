// Central monuments (skyline centerpieces) for the nine biome citadels. Each continent gets a unique silhouette.
// Stone, timber and roof materials carry the CC0 maps (with the built-in fallback); glow sprites stay small and
// each light is a small iron lantern or brazier instead of a big flat glow disc.
import * as THREE from 'three';
import { markPlain } from '../core/worldTex';
import { useTownTex } from '../core/townTex4k';
import { addLantern, addBrazier, addGableRoof, addWindow, surfaceMat, type MonHelpers, type SpinItem, type BuildMats } from './buildings';
export type { MonHelpers, SpinItem };

export function buildMonument(g: THREE.Object3D, continent: number, H: MonHelpers, spin: SpinItem[]): void {
  const gold = markPlain(H.mat('mon_gold', 0xffc23a, 0.25, 0.95, 0x4a2c00, 0.3));
  const glowWarm = markPlain(H.mat('mon_glow_warm', 0xffd58a, 0.4, 0.1, 0xffb050, 2.2));
  const glowCool = markPlain(H.mat('mon_glow_cool', 0x8fd8ff, 0.4, 0.1, 0x6ac8ff, 2.2));
  const glowViolet = markPlain(H.mat('mon_glow_violet', 0xbca8ff, 0.4, 0.1, 0x9a80ff, 2.4));
  const lava = markPlain(H.mat('mon_lava', 0xff7a2a, 0.4, 0.1, 0xff5a1a, 3.0));
  const crystal = markPlain(H.mat('mon_crystal', 0x9ad8ff, 0.2, 0.5, 0x5ab8ff, 1.4));
  const P = <T extends THREE.Material>(m: T): T => markPlain(m);

  switch (continent) {
    case 0: {
      // Vardfjell: a real Nordic great hall on a stepped stone plinth. Textured stone walls with corner stones,
      // timber frame (posts, studs, plates), recessed plank door with iron straps under a slate porch roof,
      // framed recessed windows, slate gable roof with king posts, collar beams and bargeboards, gilded dragon prows
      // and four small iron lanterns. The old row of plain brown pillars and the flat gold discs are gone.
      const stone = surfaceMat(H, 'mon_stone', 0x4a5462, 0.9, 0.05, 'cliff', 5.0, 0.9);
      const wallM = surfaceMat(H, 'mon_wall', 0x9a8468, 0.88, 0.03, 'wall', 5.5, 0.9);
      const timber = surfaceMat(H, 'mon_wood', 0x6a4a2c, 0.86, 0.05, 'wood', 3.0, 0.85);
      const roofM = surfaceMat(H, 'mon_roof', 0x2e4a6a, 0.7, 0.12, 'roof', 4.0, 0.95);
      const pillarM = surfaceMat(H, 'mon_pillar', 0x8a5a32, 0.82, 0.05, 'wood', 1.4, 0.85);
      const doorM = surfaceMat(H, 'mon_door', 0x3a2a1c, 0.8, 0.05, 'wood', 1.6, 0.85);
      const ironM = P(H.mat('mon_iron', 0x1c1e24, 0.55, 0.72));
      useTownTex(stone, 'stone', { normalScale: 1.1 }); useTownTex(wallM, 'plaster', { normalScale: 0.8 });
      useTownTex(timber, 'wood', { normalScale: 0.95 }); useTownTex(pillarM, 'wood', { normalScale: 0.9 }); useTownTex(doorM, 'wood', { normalScale: 0.8 });
      useTownTex(roofM, 'roof', { normalScale: 1.0 }); useTownTex(ironM, 'metal', { normalScale: 0.6 });
      const glassM = P(H.mat('mon_glass', 0x2c2118, 0.35, 0.1, 0xffb050, 0.6));
      const st: BuildMats = { wall: wallM, stone, roof: roofM, timber, door: doorM, glass: glassM, iron: ironM, gold };
      const W = 22, D = 15, wallH = 9.6, floorY = 2.0, eaveY = floorY + wallH, rise = 7.2;
      // Stepped stone plinth.
      H.box(g, stone, 27, 0.6, 19.4, 0, 0.3, 0);
      H.box(g, stone, 26, 0.7, 18.4, 0, 0.95, 0);
      H.box(g, stone, 25, 0.7, 17.4, 0, 1.65, 0);
      // Hall walls.
      H.box(g, wallM, W, wallH, D, 0, floorY + wallH / 2, 0);
      // Alternating stone corner blocks on the four hall corners.
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (let k = 0; k < 5; k++) {
        const long = k % 2 === 0;
        H.box(g, stone, long ? 1.3 : 0.72, 0.95, long ? 0.72 : 1.3, sx * (W / 2 + 0.03 - (long ? 0.35 : 0.15)), floorY + 0.62 + k * 1.95, sz * (D / 2 + 0.03 - (long ? 0.15 : 0.35)), 0, 0, 0, false);
      }
      // Timber frame: top plate, corner posts, sill pieces either side of the door and side sills, studs.
      H.box(g, timber, W + 0.34, 0.44, D + 0.34, 0, eaveY - 0.24, 0);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) H.box(g, timber, 0.5, wallH, 0.5, sx * (W / 2 - 0.05), floorY + wallH / 2, sz * (D / 2 - 0.05));
      for (const sx of [-1, 1]) H.box(g, timber, W / 2 - 2.0, 0.42, 0.36, sx * (W / 4 + 1.0), floorY + 0.24, D / 2 + 0.04, 0, 0, 0, false);
      for (const sx of [-1, 1]) H.box(g, timber, 0.36, 0.42, D + 0.08, sx * (W / 2 + 0.04), floorY + 0.24, 0, 0, 0, 0, false);
      const studH = wallH - 1.1, studY = floorY + wallH / 2;
      for (const sz of [-1, 1]) for (const x of [-9.0, -2.9, 2.9, 9.0]) H.box(g, timber, 0.36, studH, 0.36, x, studY, sz * (D / 2 + 0.04), 0, 0, 0, false);
      for (const sx of [-1, 1]) for (const z of [-5.2, 0, 5.2]) H.box(g, timber, 0.36, studH, 0.36, sx * (W / 2 + 0.04), studY, z, 0, 0, 0, false);
      // Windows: two each on the front and back, two per side, framed and recessed.
      for (const sz of [-1, 1]) for (const sx of [-1, 1]) addWindow(g, H, st, sx * 6.2, floorY + 5.4, sz * (D / 2 + 0.01), sz > 0 ? 0 : Math.PI, 1.3, 1.9);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) addWindow(g, H, st, sx * (W / 2 + 0.01), floorY + 5.4, sz * 2.6, sx * Math.PI / 2, 1.2, 1.9);
      // Door: stone jambs and lintel proud of the wall, two recessed plank leaves with iron straps.
      const dw = 3.2, dh = 4.2, face = D / 2;
      for (const sx of [-1, 1]) H.box(g, stone, 0.55, dh + 0.14, 0.82, sx * (dw / 2 + 0.27), floorY + dh / 2, face + 0.16);
      H.box(g, stone, dw + 1.4, 0.62, 0.92, 0, floorY + dh + 0.31, face + 0.18, 0, 0, 0, false);
      for (const sx of [-1, 1]) H.box(g, doorM, dw / 2 - 0.03, dh, 0.18, sx * dw / 4, floorY + dh / 2, face + 0.03, 0, 0, 0, false);
      for (const k of [0.14, 0.38, 0.62, 0.86]) H.box(g, ironM, dw - 0.16, 0.14, 0.06, 0, floorY + dh * k, face + 0.13, 0, 0, 0, false);
      // Lean-to slate porch roof over the door on two carved posts and a heavy beam.
      for (const sx of [-1, 1]) {
        H.cyl(g, stone, 0.42, 0.52, 0.45, sx * 2.7, floorY + 0.22, 8.2, 8);
        H.box(g, pillarM, 0.5, 4.7, 0.5, sx * 2.7, floorY + 0.45 + 2.35, 8.2);
      }
      H.box(g, timber, 6.6, 0.5, 0.7, 0, floorY + 5.2, 8.2);
      H.box(g, roofM, 7.4, 0.24, 2.6, 0, floorY + 6.02, 8.4, 0, 0.52, 0);
      H.box(g, timber, 7.5, 0.26, 0.3, 0, floorY + 5.38, 9.55, 0, 0, 0, false);
      // Slate gable roof with textured gable walls, king posts, collar beams and bargeboards.
      addGableRoof(g, H, st, { w: W, d: D, eaveY, rise, over: 0.65, overZ: 0.7 });
      // Gilded boss on the front gable and the two dragon-head prow beams at the ridge ends.
      H.cyl(g, gold, 0.3, 0.3, 0.14, 0, eaveY + rise * 0.36, face + 0.14, 16, Math.PI / 2, 0, 0, false);
      for (const sx of [-1, 1]) {
        H.cyl(g, gold, 0.26, 0.38, 6.5, sx * (W / 2 + 0.9), eaveY + rise + 1.3, 0, 8, 0, 0, sx * 0.62);
        H.sphere(g, gold, 0.62, sx * (W / 2 + 2.75), eaveY + rise + 3.15, 0, 1.35, 0.9, 0.8);
        H.box(g, gold, 1.5, 0.3, 0.42, sx * (W / 2 + 3.3), eaveY + rise + 3.75, 0, 0, 0, sx * 0.5, false);
      }
      // Four small iron lanterns on brackets: two beside the door, two near the front corners.
      for (const sx of [-1, 1]) {
        H.box(g, ironM, 0.08, 0.08, 0.66, sx * 3.9, 5.62, face + 0.3, 0, 0, 0, false);
        addLantern(g, H, sx * 3.9, 4.56, face + 0.62, 1.6, 0xffc878);
        H.box(g, ironM, 0.08, 0.08, 0.5, sx * 9.6, 9.2, face + 0.22, 0, 0, 0, false);
        addLantern(g, H, sx * 9.6, 8.55, face + 0.5, 1.25, 0xffc878);
      }
      break;
    }
    case 1: {
      // Sylvanor: Eldroot spire grown into a living tower with spiral canopy and hanging lanterns.
      const bark = surfaceMat(H, 'mon_bark', 0x5a4228, 0.92, 0.02, 'bark', 3.5, 0.9);
      const leaf = P(H.mat('mon_leaf', 0x2f6b3a, 0.85, 0.02, 0x143a1a, 0.25));
      const leafLight = P(H.mat('mon_leaf2', 0x6aa244, 0.85, 0.02, 0x2a5a20, 0.3));
      H.cyl(g, bark, 5.5, 8.5, 26, 0, 13, 0, 14);
      for (let i = 0; i < 6; i++) {
        const a = i * 1.05; const y = 6 + i * 4.2;
        H.cyl(g, bark, 0.9 - i * 0.08, 1.5, 13, Math.cos(a) * 6.5, y + 2, Math.sin(a) * 6.5, 7, 0.5, 0, 0.55);
      }
      H.sphere(g, leaf, 15, 0, 31, 0, 1.25, 0.62, 1.25);
      H.sphere(g, leafLight, 10, 6, 35, -3, 1.2, 0.55, 1.2);
      H.sphere(g, leaf, 9, -8, 33, 5, 1.15, 0.6, 1.15);
      H.sphere(g, leafLight, 6, 0, 40, 0, 1, 0.7, 1);
      for (let i = 0; i < 8; i++) {
        const a = i / 8 * Math.PI * 2;
        H.cyl(g, gold, 0.1, 0.1, 1.4, Math.cos(a) * 9, 23.2, Math.sin(a) * 9, 6, 0, 0, 0, false);
        addLantern(g, H, Math.cos(a) * 9, 21.9, Math.sin(a) * 9, 0.9, 0xffe08a);
      }
      const ring = new THREE.Mesh(new THREE.TorusGeometry(11, 0.35, 8, 32), gold);
      ring.position.set(0, 25.5, 0); ring.rotation.x = Math.PI / 2; g.add(ring);
      spin.push({ obj: ring, sx: 0, sy: 0.25, sz: 0, baseY: 25.5, bob: 0 });
      H.glowSprite(g, 0xa7d86a, 8, 0, 30, 0, 0.35);
      break;
    }
    case 2: {
      // Mirefen: crooked stilted swamp palisade with rotting totem and glowing fen lamps.
      const bogWood = surfaceMat(H, 'mon_bogwood', 0x3a3a2c, 0.95, 0.02, 'wood', 3.0, 0.85);
      useTownTex(bogWood, 'wood', { normalScale: 0.9 });
      const moss = surfaceMat(H, 'mon_moss', 0x4f6a36, 0.93, 0.02, 'bark', 3.0, 0.85);
      const lamp = P(H.mat('mon_lamp', 0x9cff6a, 0.4, 0.1, 0x7aff4a, 2.4));
      for (let i = 0; i < 9; i++) H.cyl(g, bogWood, 0.7, 0.95, 9, -14 + i * 3.5, 4.5, 8 + (i % 2 ? 1.5 : 0), 6);
      H.box(g, bogWood, 31, 1.2, 12, 0, 9, 4);
      H.box(g, bogWood, 24, 8, 10, 2, 13.6, 0, 0.06);
      const crooked = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 4), moss);
      crooked.scale.set(17, 9, 10); crooked.position.set(1, 22, 0); crooked.rotation.set(0.08, Math.PI / 4 + 0.15, -0.1); g.add(crooked);
      // Totem pillar with stacks of carved heads.
      for (let i = 0; i < 6; i++) {
        H.box(g, i % 2 ? moss : bogWood, 3.4 - i * 0.25, 3, 3.0 - i * 0.2, -13, 3 + i * 3.0, -10, i * 0.2);
        H.sphere(g, lamp, 0.38, -13 + Math.sin(i) * 0.9, 4 + i * 3.0, -8.3, 1, 1, 0.6, false);
      }
      H.glowSprite(g, 0x9cff6a, 5, -13, 18, -9, 0.4);
      for (let i = 0; i < 6; i++) {
        const a = i / 6 * Math.PI * 2;
        H.cyl(g, bogWood, 0.14, 0.18, 3.6, Math.cos(a) * 15, 6.2, Math.sin(a) * 12, 6, 0.12);
        addLantern(g, H, Math.cos(a) * 15 + 0.8, 4.6, Math.sin(a) * 12, 0.9, 0x9cff6a);
      }
      H.glowSprite(g, 0x8ac86a, 6, 0, 17, 0, 0.3);
      break;
    }
    case 3: {
      // Solmara: sun-baked sandstone ziggurat crowned by a gold sun disc and flanked by obelisks.
      const sand = surfaceMat(H, 'mon_sand', 0xd2a35a, 0.9, 0.04, 'wall', 5.0, 0.9);
      const sandDark = surfaceMat(H, 'mon_sand2', 0xa8783e, 0.9, 0.04, 'cliff', 4.0, 0.9);
      useTownTex(sand, 'plaster', { normalScale: 0.8 }); useTownTex(sandDark, 'stone', { normalScale: 1.1 });
      for (let i = 0; i < 5; i++) H.box(g, i % 2 ? sandDark : sand, 30 - i * 5, 3.2, 24 - i * 4, 0, 1.6 + i * 3.2, 0);
      H.box(g, sand, 11, 6, 9, 0, 19, 0);
      H.box(g, gold, 12.5, 0.8, 10.5, 0, 22.3, 0);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 5.2, 0.8, 28), gold);
      disc.position.set(0, 29, 0); disc.rotation.x = Math.PI / 2; g.add(disc);
      spin.push({ obj: disc, sx: 0, sy: 0.35, sz: 0, baseY: 29, bob: 0 });
      for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; H.box(g, gold, 0.5, 2.0, 0.5, Math.cos(a) * 6.4, 29, Math.sin(a) * 6.4, -a, 0, 0, false); }
      for (const sx of [-1, 1]) {
        H.box(g, sandDark, 2.6, 16, 2.6, sx * 14.5, 8, 8);
        const tip = new THREE.Mesh(new THREE.ConeGeometry(1.85, 3.4, 4), gold); tip.position.set(sx * 14.5, 17.7, 8); tip.rotation.y = Math.PI / 4; tip.castShadow = true; g.add(tip);
        H.box(g, glowWarm, 0.5, 9, 0.5, sx * 14.5, 9.5, 9.4, 0, 0, 0, false);
      }
      const door3 = surfaceMat(H, 'mon_door', 0x3a2a1a, 0.9, 0.05, 'wood', 1.5, 0.85); useTownTex(door3, 'wood', { normalScale: 0.8 });
      H.box(g, door3, 4.5, 6, 0.4, 0, 3.4, 12.1, 0, 0, 0, false);
      H.glowSprite(g, 0xffd27a, 7, 0, 26, 0, 0.4);
      H.glowSprite(g, 0xffe8a0, 5, 0, 29, 2, 0.35);
      break;
    }
    case 4: {
      // Frostspine: a palace of blue ice spires and frozen arches around a glowing heart crystal.
      const ice = P(H.mat('mon_ice', 0xa8d8f4, 0.18, 0.35, 0x3a8ac8, 0.5));
      const iceDeep = P(H.mat('mon_ice2', 0x5a94c8, 0.25, 0.4, 0x1e5a9a, 0.45));
      H.cyl(g, iceDeep, 12, 14, 3, 0, 1.5, 0, 10);
      const heights = [22, 30, 36, 30, 22];
      for (let i = 0; i < 5; i++) {
        const x = (i - 2) * 6.2, h = heights[i];
        H.cyl(g, i % 2 ? ice : iceDeep, 0.5, 2.6, h, x, 3 + h / 2, -2 - Math.abs(i - 2) * 1.6, 6);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(1.4, 6, 6), ice); cap.position.set(x, 3 + h + 2.6, -2 - Math.abs(i - 2) * 1.6); cap.castShadow = true; g.add(cap);
      }
      H.cyl(g, P(H.mat('mon_heart', 0xd8f4ff, 0.15, 0.2, 0x8fd8ff, 2.2)), 2.2, 2.2, 0.6, 0, 18, 8, 16, Math.PI / 2);
      for (const sx of [-1, 1]) {
        const arch = new THREE.Mesh(new THREE.TorusGeometry(7, 1.0, 8, 20, Math.PI), ice); arch.position.set(sx * 13, 3, 6); arch.rotation.y = sx * 0.5; g.add(arch);
      }
      H.glowSprite(g, 0x8fd8ff, 8, 0, 26, 0, 0.4);
      H.glowSprite(g, 0xe0f4ff, 5, 0, 18, 8, 0.4);
      break;
    }
    case 5: {
      // Emberreach: basalt forge monolith with chimneys, molten channels and a monumental anvil.
      const basalt = surfaceMat(H, 'mon_basalt', 0x2e2a2c, 0.9, 0.08, 'cliff', 4.0, 0.9);
      const basalt2 = surfaceMat(H, 'mon_basalt2', 0x4a3a36, 0.9, 0.08, 'cliff', 4.0, 0.9);
      useTownTex(basalt, 'stone', { normalScale: 1.1 }); useTownTex(basalt2, 'stone', { normalScale: 1.1 });
      const ironM = P(H.mat('mon_iron', 0x22262e, 0.35, 0.95)); useTownTex(ironM, 'metal', { normalScale: 0.6 });
      H.box(g, basalt, 26, 12, 18, 0, 6, 0);
      H.box(g, basalt2, 16, 14, 12, 0, 19, -1);
      H.box(g, basalt, 8, 12, 8, -9, 27, -2);
      H.box(g, basalt, 8, 16, 8, 9, 29, -2);
      for (const [x, h] of [[-9, 33], [9, 37]] as [number, number][]) {
        H.cyl(g, basalt2, 2.2, 2.8, 4, x, h + 1, -2, 8);
        H.cyl(g, lava, 1.8, 1.8, 0.4, x, h + 3.1, -2, 8, 0, 0, 0, false);
        H.glowSprite(g, 0xff7a2a, 3.5, x, h + 4, -2, 0.6);
      }
      for (const sx of [-1, 1]) H.box(g, lava, 1.4, 14, 0.5, sx * 4.5, 10, 9.1, 0, 0, 0, false);
      H.box(g, lava, 10, 0.8, 0.5, 0, 7.4, 9.1, 0, 0, 0, false);
      // Giant anvil.
      H.box(g, ironM, 9, 2.6, 4.4, 0, 4, 13);
      H.box(g, ironM, 5.5, 2.2, 3.6, 0, 6.2, 13);
      H.box(g, lava, 3.4, 0.4, 0.8, 0, 7.4, 13, 0, 0, 0, false);
      H.glowSprite(g, 0xff8a3a, 8, 0, 20, 2, 0.35);
      H.glowSprite(g, 0xffc23a, 6, 0, 8, 13, 0.35);
      break;
    }
    case 6: {
      // Stormreach: round harbor keep with a tall lighthouse, iron chains and storm lanterns.
      const rock = surfaceMat(H, 'mon_keep', 0x48545f, 0.9, 0.08, 'cliff', 5.0, 0.9);
      useTownTex(rock, 'stone', { normalScale: 1.1 });
      const iron = P(H.mat('mon_iron2', 0x2a3038, 0.5, 0.85)); useTownTex(iron, 'metal', { normalScale: 0.6 });
      const lamp = P(H.mat('mon_stormlamp', 0xbfe8ff, 0.3, 0.1, 0x8fd8ff, 2.6));
      H.cyl(g, rock, 12, 14, 10, 0, 5, 0, 16);
      H.cyl(g, rock, 7.5, 9.5, 22, 0, 21, 0, 14);
      H.cyl(g, iron, 10.5, 9, 1.4, 0, 33, 0, 14);
      H.cyl(g, rock, 6.5, 7.5, 6, 0, 36.5, 0, 12);
      H.cyl(g, lamp, 3.2, 3.2, 3.4, 0, 41.2, 0, 12, 0, 0, 0, false);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(4.4, 5, 12), iron); cap.position.set(0, 45.6, 0); cap.castShadow = true; g.add(cap);
      H.glowSprite(g, 0xbfe8ff, 7, 0, 41.5, 0, 0.45);
      // Great chains strung from keep to side pylons.
      for (const sx of [-1, 1]) {
        H.cyl(g, rock, 2.2, 3.2, 14, sx * 17, 7, 8, 8);
        for (let i = 0; i < 7; i++) {
          const t = i / 6;
          const x = sx * (10 + t * 6.2), y = 24 - Math.sin(t * Math.PI) * 3.4 + 2;
          H.box(g, iron, 1.2, 0.7, 0.7, x, y, 0.5 + t * 8, 0, 0, sx * 0.5, false);
        }
      }
      const door6 = surfaceMat(H, 'mon_door2', 0x1a2028, 0.8, 0.1, 'wood', 1.5, 0.85); useTownTex(door6, 'wood', { normalScale: 0.8 });
      H.box(g, door6, 5, 7, 0.6, 0, 3.6, 12.6, 0, 0, 0, false);
      H.glowSprite(g, 0x8fd8ff, 8, 0, 24, 0, 0.35);
      break;
    }
    case 7: {
      // Sah'Rim: white domed palace with slender minarets, gold crescents and a reflecting pool.
      const white = surfaceMat(H, 'mon_white', 0xe8dcc4, 0.85, 0.05, 'wall', 5.0, 0.9);
      const white2 = surfaceMat(H, 'mon_white2', 0xcdb894, 0.85, 0.05, 'wall', 4.0, 0.9);
      useTownTex(white, 'plaster', { normalScale: 0.75 }); useTownTex(white2, 'plaster', { normalScale: 0.8 });
      const domeM = P(H.mat('mon_dome', 0x2e8a9a, 0.35, 0.3, 0x0e4a5a, 0.25));
      H.box(g, white2, 24, 8, 18, 0, 4, 0);
      H.box(g, white, 15, 6, 13, 0, 11, 0);
      H.sphere(g, domeM, 8.2, 0, 14, 0, 1, 0.95, 1);
      H.cyl(g, gold, 0.35, 0.6, 4.5, 0, 23.2, 0, 8);
      const cres = new THREE.Mesh(new THREE.TorusGeometry(1.8, 0.42, 8, 18, Math.PI * 1.3), gold);
      cres.position.set(0, 26, 0); cres.rotation.z = 0.5; g.add(cres);
      for (const sx of [-1, 1]) {
        H.sphere(g, domeM, 4.4, sx * 13.5, 8, 6, 1, 1, 1);
        for (const zz of [-6, 2]) {
          H.cyl(g, white, 1.4, 2.2, 26, sx * 15.5, 13, zz, 10);
          H.cyl(g, gold, 2.4, 2.4, 0.7, sx * 15.5, 25.6, zz, 10);
          const mcap = new THREE.Mesh(new THREE.ConeGeometry(2.4, 5, 10), domeM); mcap.position.set(sx * 15.5, 28.9, zz); mcap.castShadow = true; g.add(mcap);
          addLantern(g, H, sx * 15.5, 27.2, zz + 1.9, 0.9, 0xffe8b0);
        }
      }
      const glass7 = P(H.mat('mon_glass7', 0x2c2118, 0.35, 0.1, 0xffb050, 0.6));
      const frame7 = surfaceMat(H, 'mon_window_wood', 0x4a3424, 0.86, 0.04, 'wood', 1.4, 0.85); useTownTex(frame7, 'wood', { normalScale: 0.9 });
      for (let i = -2; i <= 2; i++) {
        H.box(g, frame7, 2.04, 4.84, 0.24, i * 4.2, 8.6, 9.2, 0, 0, 0, false);
        H.box(g, glass7, 1.8, 4.6, 0.16, i * 4.2, 8.6, 9.26, 0, 0, 0, false);
      }
      H.box(g, P(H.mat('mon_pool', 0x3ab0c0, 0.15, 0.5, 0x1a6a7a, 0.5)), 14, 0.3, 7, 0, 0.5, 13, 0, 0, 0, false);
      H.glowSprite(g, 0xffd27a, 8, 0, 18, 0, 0.35);
      H.glowSprite(g, 0x9ae8f0, 5, 0, 3, 13, 0.3);
      break;
    }
    default: {
      // Aetheris: crystal spires ringing a floating shattered-moon shard under violet aurora light.
      const spire = P(H.mat('mon_spire', 0x4a4480, 0.25, 0.45, 0x2a2470, 0.5));
      const spire2 = P(H.mat('mon_spire2', 0x8a82c8, 0.2, 0.5, 0x5a54b0, 0.6));
      H.cyl(g, spire, 9, 12, 3, 0, 1.5, 0, 8);
      for (let i = 0; i < 6; i++) {
        const a = i / 6 * Math.PI * 2; const h = 18 + (i % 3) * 6;
        H.cyl(g, i % 2 ? spire : spire2, 0.5, 2.6, h, Math.cos(a) * 11, 3 + h / 2, Math.sin(a) * 11, 6);
        H.glowSprite(g, 0xbfb0ff, 2.4, Math.cos(a) * 11, 3 + h, Math.sin(a) * 11, 0.5);
      }
      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(6.5, 0), crystal); shard.position.set(0, 27, 0); shard.scale.set(1, 1.9, 1); shard.castShadow = true; g.add(shard);
      spin.push({ obj: shard, sx: 0.05, sy: 0.3, sz: 0.03, baseY: 27, bob: 2.4 });
      const halo = new THREE.Mesh(new THREE.TorusGeometry(9.5, 0.32, 8, 40), gold); halo.position.set(0, 27, 0); halo.rotation.x = Math.PI / 2.3; g.add(halo);
      spin.push({ obj: halo, sx: 0.1, sy: -0.2, sz: 0, baseY: 27, bob: 1.2 });
      H.box(g, glowViolet, 3.2, 12, 3.2, -13, 8, 6, 0.3, 0, 0, false);
      H.box(g, glowCool, 2.4, 9, 2.4, 14, 6.5, 4, -0.3, 0, 0, false);
      H.glowSprite(g, 0xbca8ff, 8, 0, 27, 0, 0.4);
      H.glowSprite(g, 0x8fe8ff, 5, 0, 8, 8, 0.35);
      break;
    }
  }
  void glowCool; void glowWarm; void addBrazier;
}
