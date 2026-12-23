// Dungeon interiors. Built on demand from a seed and theme, loaded only while the player is inside.
import * as THREE from 'three';
import { CONTINENTS, type QualityName } from '../../shared/constants';
import type { DungeonDef } from '../../shared/types';
import { hash2 } from '../../shared/rng';
import { getTextures } from '../core/textures';
import { glowSpriteMat } from '../core/materials';

export interface DungeonRuntime {
  def: DungeonDef;
  scene: THREE.Scene;
  root: THREE.Group;
  playerStart: { x: number; z: number; yaw: number };
  bossPos: { x: number; z: number };
  exitPos: { x: number; z: number };
  spawnPoints: { x: number; z: number }[];
  update(dt: number, time: number): void;
  dispose(): void;
}

function colorLerp(a: number, b: number, t: number): number {
  return new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();
}

export function createDungeon(def: DungeonDef, _quality: QualityName): DungeonRuntime {
  const c = CONTINENTS[def.continent];
  const accent = c.ground.accent;
  const baseDark = colorLerp(c.ground.rock, 0x0e1118, 0.72);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(baseDark);
  scene.fog = new THREE.FogExp2(baseDark, 0.017);
  scene.environmentIntensity = 0.45;
  const root = new THREE.Group();
  scene.add(root);

  const hemi = new THREE.HemisphereLight(new THREE.Color(accent).lerp(new THREE.Color(0x8a9ab8), 0.5).getHex(), 0x080a10, 1.0);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xd8e4ff, 1.9);
  key.position.set(14, 34, 18); key.target.position.set(0, 0, -8);
  key.castShadow = true; key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.left = -30; key.shadow.camera.right = 30; key.shadow.camera.top = 46; key.shadow.camera.bottom = -46; key.shadow.camera.near = 4; key.shadow.camera.far = 90;
  key.shadow.bias = -0.001;
  scene.add(key, key.target);
  const rim = new THREE.PointLight(accent, 90, 60, 1.8);
  rim.position.set(0, 10, -27); scene.add(rim);

  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];
  const floorTex = getTextures().terrainNormal.clone(); floorTex.needsUpdate = true; floorTex.repeat.set(6, 10);
  const mkMat = (color: number, rough: number, metal: number, emissive = 0x000000, ei = 0, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => {
    const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, emissive, emissiveIntensity: ei, envMapIntensity: 0.7, ...extra });
    ownedMats.push(m); return m;
  };
  const stoneM = mkMat(colorLerp(c.ground.rock, 0x20242e, 0.55), 0.82, 0.14);
  const stoneDark = mkMat(colorLerp(c.ground.rock, 0x0a0c12, 0.7), 0.86, 0.12);
  const trimM = mkMat(accent, 0.35, 0.65, accent, 0.55);
  const glowM = mkMat(accent, 0.3, 0.3, accent, 2.6);
  const goldM = mkMat(0xd9a83a, 0.25, 0.92, 0x4a2c00, 0.3);
  const woodM = mkMat(0x3a2a1e, 0.86, 0.06);
  const floorMat = new THREE.MeshStandardMaterial({ color: colorLerp(c.ground.rock, 0x2a2e3a, 0.5), roughness: 0.8, metalness: 0.16, normalMap: floorTex, normalScale: new THREE.Vector2(0.9, 0.9), envMapIntensity: 0.6 });
  ownedMats.push(floorMat);

  const addBox = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material, ry = 0, shadow = true): THREE.Mesh => {
    const g = new THREE.BoxGeometry(w, h, d); ownedGeos.push(g);
    const mesh = new THREE.Mesh(g, m); mesh.position.set(x, y, z); mesh.rotation.y = ry; mesh.castShadow = shadow; mesh.receiveShadow = true; root.add(mesh); return mesh;
  };
  const addCyl = (rt: number, rb: number, h: number, x: number, y: number, z: number, m: THREE.Material, seg = 14): THREE.Mesh => {
    const g = new THREE.CylinderGeometry(rt, rb, h, seg); ownedGeos.push(g);
    const mesh = new THREE.Mesh(g, m); mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true; root.add(mesh); return mesh;
  };
  const addGlow = (x: number, y: number, z: number, color: number, scale: number, opacity = 0.85): void => {
    const s = new THREE.Sprite(glowSpriteMat(color, opacity)); s.position.set(x, y, z); s.scale.set(scale, scale, 1); root.add(s);
  };

  // Floor, runner, walls.
  const floorGeo = new THREE.PlaneGeometry(44, 78, 1, 1); floorGeo.rotateX(-Math.PI / 2); ownedGeos.push(floorGeo);
  const floor = new THREE.Mesh(floorGeo, floorMat); floor.position.set(0, 0, 0); floor.receiveShadow = true; root.add(floor);
  addBox(4.6, 0.06, 72, 0, 0.035, 0, mkMat(colorLerp(c.ground.mid, 0x1a1c26, 0.5), 0.85, 0.1, accent, 0.05), 0, false);
  for (const sx of [-1, 1]) {
    addBox(2, 15, 80, sx * 21.5, 7.5, 0, stoneDark);
    addBox(0.5, 3.6, 80, sx * 20.4, 1.8, 0, stoneM);
    addBox(0.5, 0.5, 80, sx * 20.2, 3.7, 0, trimM, 0, false);
    addBox(1.2, 1.2, 78, sx * 21.4, 14.6, 0, stoneM);
  }
  addBox(45, 16, 2, 0, 8, -39, stoneDark);
  addBox(45, 16, 2, 0, 8, 39, stoneDark);
  addBox(16, 12, 2.4, 0, 6, -37.6, stoneM);
  addBox(11, 0.7, 0.3, 0, 8.6, -36.2, trimM, 0, false);
  addBox(0.7, 6, 0.3, 0, 5.2, -36.2, trimM, 0, false);

  // Pillars, torches, banners (layout and seed change the arrangement).
  const seed = def.seed;
  const layout = def.layout;
  const pillarZ: number[] = [];
  for (let z = 20; z >= -17; z -= 7.5) pillarZ.push(z);
  for (const z of pillarZ) {
    for (const sx of [-1, 1]) {
      const broken = layout === 'gauntlet' && hash2(z * 3, sx, seed) > 0.72;
      const h = broken ? 4.5 + hash2(z, sx, seed + 3) * 3 : 13.5;
      addCyl(1.25, 1.6, h, sx * (layout === 'ring' ? 13 : 11.5), h / 2, z, stoneM, 8);
      addBox(3.4, 1.0, 3.4, sx * (layout === 'ring' ? 13 : 11.5), 0.5, z, stoneDark);
      if (!broken) {
        addBox(3.2, 0.8, 3.2, sx * (layout === 'ring' ? 13 : 11.5), 13.8, z, stoneM);
        addCyl(1.65, 1.65, 0.22, sx * (layout === 'ring' ? 13 : 11.5), 4.6, z, trimM, 10);
      }
      const tx = sx * 19.6, tz = z;
      addBox(0.35, 1.4, 0.35, sx * 20.0, 5.0, z, woodM);
      addBox(0.8, 0.5, 0.8, tx, 5.8, tz, goldM);
      const torchColor = def.tier === 2 ? 0xffd27a : def.tier === 1 ? 0xb07aff : 0x6ad8ff;
      addBox(0.55, 0.9, 0.55, tx, 6.2, tz, mkMat(torchColor, 0.4, 0.2, torchColor, 3.2), 0, false);
      addGlow(tx, 6.6, tz, torchColor, 8.5, 0.6);
    }
  }
  // Side braziers.
  for (const [bx, bz] of [[-8, 10], [8, 10], [-8, -4], [8, -4], [-15, -18], [15, -18]] as [number, number][]) {
    addCyl(0.9, 0.5, 1.8, bx, 0.9, bz, stoneDark, 8);
    addCyl(1.05, 0.7, 0.5, bx, 1.95, bz, goldM, 10);
    addBox(0.8, 0.7, 0.8, bx, 2.35, bz, mkMat(0xff8a3a, 0.4, 0.1, 0xff6a2a, 3.2), 0, false);
    addGlow(bx, 2.9, bz, 0xff9a4a, 7, 0.6);
  }
  // Additional layout shapes.
  if (layout === 'cross' || layout === 'branching') {
    for (const sx of [-1, 1]) { addBox(7, 5.5, 2.2, sx * 8.5, 2.75, -1, stoneM, 0.3); addBox(0.5, 2.4, 2.4, sx * 8.5, 6.7, -1, trimM, 0.3, false); }
  } else if (layout === 'linear' || layout === 'gauntlet') {
    for (const sx of [-1, 1]) for (let k = 0; k < 2; k++) { addCyl(0.7, 0.9, 2.6, sx * 6.5, 1.3, 2 - k * 11, stoneDark, 6); addBox(0.4, 2.0, 0.4, sx * 6.5, 3.4, 2 - k * 11, glowM, 0, false); }
  } else {
    for (let i = 0; i < 6; i++) { const a = i * 1.047; addCyl(0.8, 1.0, 3.0, Math.cos(a) * 6.5, 1.5, 1 + Math.sin(a) * 6.5, stoneM, 6); addGlow(Math.cos(a) * 6.5, 3.6, 1 + Math.sin(a) * 6.5, accent, 4, 0.45); }
  }
  // Banners on the walls.
  for (const sx of [-1, 1]) for (let i = 0; i < 4; i++) {
    const z = 17 - i * 12.5;
    addBox(0.14, 4.2, 1.7, sx * 20.55, 8.6, z, mkMat(colorLerp(c.ground.mid, 0x161822, 0.4), 0.85, 0.08, accent, 0.12), 0, false);
    addBox(0.18, 4.5, 0.3, sx * 20.5, 8.6, z, goldM, 0, false);
  }

  // Boss dais.
  const dais = addCyl(12.5, 13.5, 0.4, 0, 0.2, -27, stoneM, 36);
  void dais;
  addCyl(8.2, 8.2, 0.5, 0, 0.42, -27, stoneDark, 36);
  const runeGeo = new THREE.RingGeometry(9.2, 10.2, 64); runeGeo.rotateX(-Math.PI / 2); ownedGeos.push(runeGeo);
  const runeMat = new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.7, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }); ownedMats.push(runeMat);
  const runeRing = new THREE.Mesh(runeGeo, runeMat); runeRing.position.set(0, 0.48, -27); root.add(runeRing);
  const rune2 = new THREE.Mesh(runeGeo, runeMat); rune2.position.set(0, 0.46, 2); rune2.scale.setScalar(0.56); root.add(rune2);
  for (let i = 0; i < 4; i++) { const a = i * 1.5708 + 0.4; addCyl(0.8, 0.9, 4.6, Math.cos(a) * 16, 2.3, -27 + Math.sin(a) * 14, stoneDark, 8); addBox(0.55, 0.8, 0.55, Math.cos(a) * 16, 5.0, -27 + Math.sin(a) * 14, glowM, 0, false); addGlow(Math.cos(a) * 16, 5.5, -27 + Math.sin(a) * 14, accent, 9, 0.65); }
  addGlow(0, 8, -27, accent, 22, 0.3);

  // Exit portal.
  const exitPos = { x: 0, z: 31 };
  const torusG = new THREE.TorusGeometry(2.4, 0.25, 10, 36); ownedGeos.push(torusG);
  const exitRing = new THREE.Mesh(torusG, trimM); exitRing.position.set(exitPos.x, 3.0, exitPos.z); root.add(exitRing);
  const discG = new THREE.CircleGeometry(2.15, 32); ownedGeos.push(discG);
  const discMat = new THREE.MeshBasicMaterial({ color: 0x8fe8ff, transparent: true, opacity: 0.42, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }); ownedMats.push(discMat);
  const exitDisc = new THREE.Mesh(discG, discMat); exitDisc.position.set(exitPos.x, 3.0, exitPos.z - 0.05); root.add(exitDisc);
  addGlow(exitPos.x, 3.2, exitPos.z, 0x8fe8ff, 12, 0.7);
  void woodM;

  const spawnPoints: { x: number; z: number }[] = [];
  const centers: [number, number][] = [[-5, 15], [5, 14], [-6, 7], [6, 6], [-8, -4], [8, -5], [-6, -14], [6, -14], [0, -18]];
  for (let i = 0; i < centers.length; i++) {
    const [cx, cz] = centers[i];
    spawnPoints.push({ x: cx + (hash2(i, 3, seed) - 0.5) * 3, z: cz + (hash2(i, 7, seed) - 0.5) * 3 });
  }

  let runeSpin = 0;
  const dispose = (): void => {
    scene.remove(root);
    for (const g of ownedGeos) g.dispose();
    for (const m of ownedMats) m.dispose();
    floorTex.dispose();
    scene.remove(hemi, key, key.target, rim);
  };
  const update = (dt: number, time: number): void => {
    runeSpin += dt;
    runeRing.rotation.y = runeSpin * 0.25; rune2.rotation.y = -runeSpin * 0.4; exitRing.rotation.z = Math.sin(time * 0.7) * 0.08; discMat.opacity = 0.36 + Math.sin(time * 2.2) * 0.1;
    rim.intensity = 80 + Math.sin(time * 2.4) * 14;
  };
  return { def, scene, root, playerStart: { x: 0, z: 26, yaw: Math.PI }, bossPos: { x: 0, z: -27 }, exitPos, spawnPoints, update, dispose };
}
