// Central monuments (skyline centerpieces) for the nine biome citadels. Each continent gets a unique silhouette.
import * as THREE from 'three';

export interface MonHelpers {
  mat: (key: string, color: number, roughness?: number, metalness?: number, emissive?: number, emissiveIntensity?: number, extra?: any) => THREE.MeshStandardMaterial;
  glowSprite: (parent: THREE.Object3D, color: number, scale: number, x: number, y: number, z: number, opacity?: number) => THREE.Sprite;
  box: (parent: THREE.Object3D, m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, ry?: number, rx?: number, rz?: number, shadow?: boolean) => THREE.Mesh;
  cyl: (parent: THREE.Object3D, m: THREE.Material, rt: number, rb: number, h: number, x: number, y: number, z: number, seg?: number, rx?: number, ry?: number, rz?: number, shadow?: boolean) => THREE.Mesh;
  sphere: (parent: THREE.Object3D, m: THREE.Material, r: number, x: number, y: number, z: number, sx?: number, sy?: number, sz?: number, shadow?: boolean) => THREE.Mesh;
}
export interface SpinItem { obj: THREE.Object3D; sx: number; sy: number; sz: number; baseY: number; bob: number; }

export function buildMonument(g: THREE.Object3D, continent: number, H: MonHelpers, spin: SpinItem[]): void {
  const gold = H.mat('mon_gold', 0xffc23a, 0.25, 0.95, 0x4a2c00, 0.3);
  const darkStone = H.mat('mon_stone', 0x4a5462, 0.9, 0.05);
  const lightStone = H.mat('mon_light', 0xc8d2dc, 0.85, 0.05);
  const wood = H.mat('mon_wood', 0x6a4a2c, 0.85, 0.05);
  const roof = H.mat('mon_roof', 0x2e4a6a, 0.7, 0.12);
  const glowWarm = H.mat('mon_glow_warm', 0xffd58a, 0.4, 0.1, 0xffb050, 2.6);
  const glowCool = H.mat('mon_glow_cool', 0x8fd8ff, 0.4, 0.1, 0x6ac8ff, 2.6);
  const glowViolet = H.mat('mon_glow_violet', 0xbca8ff, 0.4, 0.1, 0x9a80ff, 2.8);
  const lava = H.mat('mon_lava', 0xff7a2a, 0.4, 0.1, 0xff5a1a, 3.4);
  const crystal = H.mat('mon_crystal', 0x9ad8ff, 0.2, 0.5, 0x5ab8ff, 1.4);

  switch (continent) {
    case 0: {
      // Vardfjell: vast Nordic great hall with steep gable, dragon-head prow beams and gilded shield racks.
      H.box(g, darkStone, 26, 2.2, 20, 0, 1.1, 0);
      H.box(g, wood, 22, 13, 15, 0, 8.6, 0);
      for (let i = -5; i <= 5; i++) H.box(g, H.mat('mon_pillar', 0x8a5a32, 0.8, 0.05), 0.9, 14, 0.9, i * 4.2, 9, 7.8);
      const gable = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 4), roof);
      gable.scale.set(19, 15, 13); gable.position.set(0, 22.5, 0); gable.rotation.y = Math.PI / 4; gable.castShadow = true; g.add(gable);
      H.box(g, gold, 26.5, 0.7, 0.7, 0, 29.8, 0, 0, 0, 0, false);
      for (const sx of [-1, 1]) {
        // Dragon-head prow beams crossing at the roof peaks.
        H.cyl(g, gold, 0.35, 0.5, 12, sx * 11, 32.5, 0, 8, 0, 0, sx * 0.5);
        H.sphere(g, gold, 1.0, sx * 14.2, 37.2, 0, 1.3, 0.9, 0.8);
        H.box(g, gold, 2.6, 0.5, 0.7, sx * 15.2, 38.4, 0, 0, 0, sx * 0.5);
      }
      for (let i = 0; i < 5; i++) {
        const sh = H.cyl(g, gold, 1.5, 1.5, 0.35, -8 + i * 4, 12, 8.3, 16, Math.PI / 2);
        void sh;
      }
      H.box(g, glowWarm, 5.5, 7, 0.4, 0, 5.5, 7.9, 0, 0, 0, false);
      H.glowSprite(g, 0xffd58a, 46, 0, 16, 6, 0.7);
      H.glowSprite(g, 0xffc23a, 24, 0, 36, 0, 0.55);
      break;
    }
    case 1: {
      // Sylvanor: Eldroot spire grown into a living tower with spiral canopy and hanging lanterns.
      const bark = H.mat('mon_bark', 0x5a4228, 0.92, 0.02);
      const leaf = H.mat('mon_leaf', 0x2f6b3a, 0.85, 0.02, 0x143a1a, 0.25);
      const leafLight = H.mat('mon_leaf2', 0x6aa244, 0.85, 0.02, 0x2a5a20, 0.3);
      H.cyl(g, bark, 5.5, 8.5, 26, 0, 13, 0, 14);
      for (let i = 0; i < 6; i++) {
        const a = i * 1.05; const y = 6 + i * 4.2;
        H.cyl(g, bark, 0.9 - i * 0.08, 1.5, 13, Math.cos(a) * 6.5, y + 2, Math.sin(a) * 6.5, 7, 0.5, 0, 0.55);
        void y;
      }
      H.sphere(g, leaf, 15, 0, 31, 0, 1.25, 0.62, 1.25);
      H.sphere(g, leafLight, 10, 6, 35, -3, 1.2, 0.55, 1.2);
      H.sphere(g, leaf, 9, -8, 33, 5, 1.15, 0.6, 1.15);
      H.sphere(g, leafLight, 6, 0, 40, 0, 1, 0.7, 1);
      for (let i = 0; i < 8; i++) {
        const a = i / 8 * Math.PI * 2;
        H.cyl(g, gold, 0.12, 0.12, 3.2, Math.cos(a) * 9, 24, Math.sin(a) * 9, 6, 0, 0, 0, false);
        H.sphere(g, glowWarm, 0.55, Math.cos(a) * 9, 22.2, Math.sin(a) * 9, 1, 1.2, 1, false);
        H.glowSprite(g, 0xffe08a, 5, Math.cos(a) * 9, 22.2, Math.sin(a) * 9, 0.7);
      }
      const ring = new THREE.Mesh(new THREE.TorusGeometry(11, 0.35, 8, 32), gold);
      ring.position.set(0, 25.5, 0); ring.rotation.x = Math.PI / 2; g.add(ring);
      spin.push({ obj: ring, sx: 0, sy: 0.25, sz: 0, baseY: 25.5, bob: 0 });
      H.glowSprite(g, 0xa7d86a, 58, 0, 30, 0, 0.6);
      break;
    }
    case 2: {
      // Mirefen: crooked stilted swamp palisade with rotting totem and glowing fen lamps.
      const bogWood = H.mat('mon_bogwood', 0x3a3a2c, 0.95, 0.02, 0x1a2a1a, 0.1);
      const moss = H.mat('mon_moss', 0x4f6a36, 0.95, 0.02);
      const lamp = H.mat('mon_lamp', 0x9cff6a, 0.4, 0.1, 0x7aff4a, 2.8);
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
      H.glowSprite(g, 0x9cff6a, 20, -13, 18, -9, 0.6);
      for (let i = 0; i < 6; i++) {
        const a = i / 6 * Math.PI * 2;
        H.cyl(g, bogWood, 0.14, 0.18, 4.5, Math.cos(a) * 15, 6.5, Math.sin(a) * 12, 6, 0.12);
        H.sphere(g, lamp, 0.5, Math.cos(a) * 15 + 0.8, 4.5, Math.sin(a) * 12, 1, 1.3, 1, false);
        H.glowSprite(g, 0x9cff6a, 5.5, Math.cos(a) * 15 + 0.8, 4.5, Math.sin(a) * 12, 0.75);
      }
      H.glowSprite(g, 0x8ac86a, 52, 0, 17, 0, 0.55);
      break;
    }
    case 3: {
      // Solmara: sun-baked sandstone ziggurat crowned by a gold sun disc and flanked by obelisks.
      const sand = H.mat('mon_sand', 0xd2a35a, 0.9, 0.04);
      const sandDark = H.mat('mon_sand2', 0xa8783e, 0.9, 0.04);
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
      H.box(g, H.mat('mon_door', 0x3a2a1a, 0.9, 0.05), 4.5, 6, 0.4, 0, 3.4, 12.1, 0, 0, 0, false);
      H.glowSprite(g, 0xffd27a, 56, 0, 26, 0, 0.7);
      H.glowSprite(g, 0xffe8a0, 26, 0, 29, 2, 0.6);
      break;
    }
    case 4: {
      // Frostspine: a palace of blue ice spires and frozen arches around a glowing heart crystal.
      const ice = H.mat('mon_ice', 0xa8d8f4, 0.18, 0.35, 0x3a8ac8, 0.5);
      const iceDeep = H.mat('mon_ice2', 0x5a94c8, 0.25, 0.4, 0x1e5a9a, 0.45);
      H.cyl(g, iceDeep, 12, 14, 3, 0, 1.5, 0, 10);
      const heights = [22, 30, 36, 30, 22];
      for (let i = 0; i < 5; i++) {
        const x = (i - 2) * 6.2, h = heights[i];
        H.cyl(g, i % 2 ? ice : iceDeep, 0.5, 2.6, h, x, 3 + h / 2, -2 - Math.abs(i - 2) * 1.6, 6);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(1.4, 6, 6), ice); cap.position.set(x, 3 + h + 2.6, -2 - Math.abs(i - 2) * 1.6); cap.castShadow = true; g.add(cap);
      }
      H.cyl(g, H.mat('mon_heart', 0xd8f4ff, 0.15, 0.2, 0x8fd8ff, 2.6), 2.2, 2.2, 0.6, 0, 18, 8, 16, Math.PI / 2);
      for (const sx of [-1, 1]) {
        const arch = new THREE.Mesh(new THREE.TorusGeometry(7, 1.0, 8, 20, Math.PI), ice); arch.position.set(sx * 13, 3, 6); arch.rotation.y = sx * 0.5; g.add(arch);
      }
      H.glowSprite(g, 0x8fd8ff, 60, 0, 26, 0, 0.75);
      H.glowSprite(g, 0xe0f4ff, 22, 0, 18, 8, 0.7);
      break;
    }
    case 5: {
      // Emberreach: basalt forge monolith with chimneys, molten channels and a monumental anvil.
      const basalt = H.mat('mon_basalt', 0x2e2a2c, 0.9, 0.08);
      const basalt2 = H.mat('mon_basalt2', 0x4a3a36, 0.9, 0.08);
      H.box(g, basalt, 26, 12, 18, 0, 6, 0);
      H.box(g, basalt2, 16, 14, 12, 0, 19, -1);
      H.box(g, basalt, 8, 12, 8, -9, 27, -2);
      H.box(g, basalt, 8, 16, 8, 9, 29, -2);
      for (const [x, h] of [[-9, 33], [9, 37]] as [number, number][]) {
        H.cyl(g, basalt2, 2.2, 2.8, 4, x, h + 1, -2, 8);
        H.cyl(g, lava, 1.8, 1.8, 0.4, x, h + 3.1, -2, 8, 0, 0, 0, false);
        H.glowSprite(g, 0xff7a2a, 16, x, h + 4, -2, 0.8);
      }
      for (const sx of [-1, 1]) H.box(g, lava, 1.4, 14, 0.5, sx * 4.5, 10, 9.1, 0, 0, 0, false);
      H.box(g, lava, 10, 0.8, 0.5, 0, 7.4, 9.1, 0, 0, 0, false);
      // Giant anvil.
      H.box(g, H.mat('mon_iron', 0x22262e, 0.35, 0.95), 9, 2.6, 4.4, 0, 4, 13);
      H.box(g, H.mat('mon_iron', 0x22262e, 0.35, 0.95), 5.5, 2.2, 3.6, 0, 6.2, 13);
      H.box(g, lava, 3.4, 0.4, 0.8, 0, 7.4, 13, 0, 0, 0, false);
      H.glowSprite(g, 0xff8a3a, 56, 0, 20, 2, 0.7);
      H.glowSprite(g, 0xffc23a, 26, 0, 8, 13, 0.6);
      break;
    }
    case 6: {
      // Stormreach: round harbor keep with a tall lighthouse, iron chains and storm lanterns.
      const rock = H.mat('mon_keep', 0x48545f, 0.9, 0.08);
      const iron = H.mat('mon_iron2', 0x2a3038, 0.5, 0.85);
      const lamp = H.mat('mon_stormlamp', 0xbfe8ff, 0.3, 0.1, 0x8fd8ff, 3.0);
      H.cyl(g, rock, 12, 14, 10, 0, 5, 0, 16);
      H.cyl(g, rock, 7.5, 9.5, 22, 0, 21, 0, 14);
      H.cyl(g, iron, 10.5, 9, 1.4, 0, 33, 0, 14);
      H.cyl(g, rock, 6.5, 7.5, 6, 0, 36.5, 0, 12);
      H.cyl(g, lamp, 5, 5, 4.2, 0, 41.5, 0, 12, 0, 0, 0, false);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(6.4, 6, 12), iron); cap.position.set(0, 46.6, 0); cap.castShadow = true; g.add(cap);
      H.glowSprite(g, 0xbfe8ff, 34, 0, 41.5, 0, 0.85);
      // Great chains strung from keep to side pylons.
      for (const sx of [-1, 1]) {
        H.cyl(g, rock, 2.2, 3.2, 14, sx * 17, 7, 8, 8);
        for (let i = 0; i < 7; i++) {
          const t = i / 6;
          const x = sx * (10 + t * 6.2), y = 24 - Math.sin(t * Math.PI) * 3.4 + 2;
          H.box(g, iron, 1.2, 0.7, 0.7, x, y, 0.5 + t * 8, 0, 0, sx * 0.5, false);
        }
      }
      H.box(g, H.mat('mon_door2', 0x1a2028, 0.8, 0.1), 5, 7, 0.6, 0, 3.6, 12.6, 0, 0, 0, false);
      H.glowSprite(g, 0x8fd8ff, 56, 0, 24, 0, 0.6);
      break;
    }
    case 7: {
      // Sah'Rim: white domed palace with slender minarets, gold crescents and a reflecting pool.
      const white = H.mat('mon_white', 0xe8dcc4, 0.85, 0.05);
      const white2 = H.mat('mon_white2', 0xcdb894, 0.85, 0.05);
      const domeM = H.mat('mon_dome', 0x2e8a9a, 0.35, 0.3, 0x0e4a5a, 0.25);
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
          H.glowSprite(g, 0xffe8b0, 10, sx * 15.5, 27, zz, 0.55);
        }
      }
      for (let i = -2; i <= 2; i++) H.box(g, glowWarm, 1.8, 4.6, 0.3, i * 4.2, 8.6, 9.2, 0, 0, 0, false);
      H.box(g, H.mat('mon_pool', 0x3ab0c0, 0.15, 0.5, 0x1a6a7a, 0.5), 14, 0.3, 7, 0, 0.5, 13, 0, 0, 0, false);
      H.glowSprite(g, 0xffd27a, 56, 0, 18, 0, 0.65);
      H.glowSprite(g, 0x9ae8f0, 16, 0, 3, 13, 0.5);
      break;
    }
    default: {
      // Aetheris: crystal spires ringing a floating shattered-moon shard under violet aurora light.
      const spire = H.mat('mon_spire', 0x4a4480, 0.25, 0.45, 0x2a2470, 0.5);
      const spire2 = H.mat('mon_spire2', 0x8a82c8, 0.2, 0.5, 0x5a54b0, 0.6);
      H.cyl(g, spire, 9, 12, 3, 0, 1.5, 0, 8);
      for (let i = 0; i < 6; i++) {
        const a = i / 6 * Math.PI * 2; const h = 18 + (i % 3) * 6;
        H.cyl(g, i % 2 ? spire : spire2, 0.5, 2.6, h, Math.cos(a) * 11, 3 + h / 2, Math.sin(a) * 11, 6);
        H.glowSprite(g, 0xbfb0ff, 9, Math.cos(a) * 11, 3 + h, Math.sin(a) * 11, 0.6);
      }
      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(6.5, 0), crystal); shard.position.set(0, 27, 0); shard.scale.set(1, 1.9, 1); shard.castShadow = true; g.add(shard);
      spin.push({ obj: shard, sx: 0.05, sy: 0.3, sz: 0.03, baseY: 27, bob: 2.4 });
      const halo = new THREE.Mesh(new THREE.TorusGeometry(9.5, 0.32, 8, 40), gold); halo.position.set(0, 27, 0); halo.rotation.x = Math.PI / 2.3; g.add(halo);
      spin.push({ obj: halo, sx: 0.1, sy: -0.2, sz: 0, baseY: 27, bob: 1.2 });
      H.box(g, glowViolet, 3.2, 12, 3.2, -13, 8, 6, 0.3, 0, 0, false);
      H.box(g, glowCool, 2.4, 9, 2.4, 14, 6.5, 4, -0.3, 0, 0, false);
      H.glowSprite(g, 0xbca8ff, 64, 0, 27, 0, 0.8);
      H.glowSprite(g, 0x8fe8ff, 30, 0, 8, 8, 0.55);
      break;
    }
  }
  void lightStone;
  void crystal;
}
