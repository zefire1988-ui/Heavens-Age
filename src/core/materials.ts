// Shared PBR material factory. Materials are cached by key and reused everywhere.
import * as THREE from 'three';
import { getTextures } from './textures';
import { getProcTextures, onHeroMaps } from './heroTex';
import { JOB_LINES } from '../../shared/constants';

export interface ArmorMats {
  gold: THREE.MeshStandardMaterial;
  bronze: THREE.MeshStandardMaterial;
  dark: THREE.MeshStandardMaterial;
  cloth: THREE.MeshStandardMaterial;
  leather: THREE.MeshStandardMaterial;
  fur: THREE.MeshStandardMaterial;
  gem: THREE.MeshStandardMaterial;
  blade: THREE.MeshStandardMaterial;
  bladeCore: THREE.MeshStandardMaterial;
  hair: THREE.MeshStandardMaterial;
  hairCard: THREE.MeshStandardMaterial;
  brow: THREE.MeshStandardMaterial;
  skin: THREE.MeshStandardMaterial;
  lip: THREE.MeshStandardMaterial;
  eye: THREE.MeshStandardMaterial;
  eyeWhite: THREE.MeshStandardMaterial;
  iris: THREE.MeshBasicMaterial;
  emblem: THREE.MeshStandardMaterial;
  cape: THREE.MeshStandardMaterial;
  energy: THREE.MeshStandardMaterial;
  glowHex: number;
}

const armorCache = new Map<string, ArmorMats>();

const ADVENTURER = { primary: 0x9aa4b2, trim: 0x8a6a3a, dark: 0x2e3642, cloth: 0x27364e, gem: 0x8fd8ff, glow: 0xffd9a0, accent: 0xe8eef6 };

function metal(color: number, roughness: number, emissive = 0x000000, emissiveIntensity = 0, normalScale = 0.7): THREE.MeshPhysicalMaterial {
  const tex = getTextures();
  const m = new THREE.MeshPhysicalMaterial({
    color, metalness: 1.0, roughness, envMapIntensity: 1.55,
    normalMap: tex.metalNormal, normalScale: new THREE.Vector2(normalScale, normalScale),
    roughnessMap: tex.metalRough,
    clearcoat: 0.08, clearcoatRoughness: 0.4,
    emissive, emissiveIntensity
  });
  // Worn plate maps from ambientCG: seams, dents and scratches. They replace the flat procedural roughness when they load.
  onHeroMaps((p) => {
    if (p.metalN) { m.normalMap = p.metalN; m.needsUpdate = true; }
    if (p.metalR) { m.roughnessMap = p.metalR; m.needsUpdate = true; }
  });
  return m;
}

export function getArmorMats(lineId: string | null, tier = 0, fashion?: { id: string; colors: { primary: number; trim: number; dark: number; cloth: number; gem: number; glow: number; accent: number }; glowStrength: number } | null): ArmorMats {
  const key = `${lineId ?? 'adventurer'}_${tier}_${fashion?.id ?? ''}`;
  const cached = armorCache.get(key);
  if (cached) return cached;
  const tex = getTextures();
  const proc = getProcTextures();
  const line = JOB_LINES.find((l) => l.id === lineId);
  const c = fashion ? fashion.colors : (line ? line.colors : ADVENTURER);
  const t = Math.max(0, Math.min(2, tier));
  const boost = fashion ? 0.3 + fashion.glowStrength * 0.4 : 1 + t * 0.1;

  // Forged gold / bronze: worn plate normal + roughness, a little clearcoat for the deep polish.
  const gold = metal(c.primary, 0.38, c.primary, 0.03 * boost + (fashion ? 0 : t * 0.02), 1.35);
  gold.envMapIntensity = 1.6;
  const bronze = metal(c.trim, 0.48, c.trim, 0.01, 1.35);
  const dark = metal(c.dark, 0.55, 0x000000, 0, 1.4);

  // Cloth: weave normal, colour and roughness from Fabric030 (ambientCG CC0).
  const cloth = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(c.cloth).lerp(new THREE.Color(0xffffff), 0.14), roughness: 0.86, metalness: 0.0,
    normalMap: tex.clothNormal, normalScale: new THREE.Vector2(0.7, 0.7),
    sheen: 0.6, sheenRoughness: 0.75, sheenColor: new THREE.Color(c.glow).lerp(new THREE.Color(0xffffff), 0.6),
    envMapIntensity: 0.45
  });
  const capeMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(c.cloth).lerp(new THREE.Color(0xffffff), 0.16), roughness: 0.82, metalness: 0.0, side: THREE.DoubleSide,
    normalMap: tex.clothNormal, normalScale: new THREE.Vector2(0.8, 0.8),
    sheen: 0.7, sheenRoughness: 0.7, sheenColor: new THREE.Color(0xcfd8ea), envMapIntensity: 0.5
  });
  const leather = new THREE.MeshPhysicalMaterial({
    color: 0x6a4630, roughness: 0.68, metalness: 0.0, normalMap: proc.leatherNormal, normalScale: new THREE.Vector2(1.0, 1.0), envMapIntensity: 0.5
  });
  onHeroMaps((p) => {
    if (p.fabricN) { cloth.normalMap = p.fabricN; cloth.needsUpdate = true; capeMat.normalMap = p.fabricN; capeMat.needsUpdate = true; }
    if (p.fabricR) { cloth.roughnessMap = p.fabricR; cloth.needsUpdate = true; capeMat.roughnessMap = p.fabricR; capeMat.needsUpdate = true; }
    if (p.leatherN) { leather.normalMap = p.leatherN; leather.needsUpdate = true; }
    if (p.leatherR) { leather.roughnessMap = p.leatherR; leather.needsUpdate = true; }
  });

  const fur = new THREE.MeshStandardMaterial({ color: 0x9aa2b2, roughness: 0.95, metalness: 0.0, normalMap: proc.leatherNormal, normalScale: new THREE.Vector2(1.8, 1.8) });
  const gem = new THREE.MeshPhysicalMaterial({ color: c.gem, roughness: 0.08, metalness: 0.2, emissive: c.gem, emissiveIntensity: 1.05 + t * 0.3, envMapIntensity: 1.8, clearcoat: 1.0, clearcoatRoughness: 0.05, ior: 1.8 });
  const blade = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(c.primary).lerp(new THREE.Color(0xdfe6ee), 0.35), metalness: 1.0, roughness: 0.16, envMapIntensity: 2.3,
    emissive: c.glow, emissiveIntensity: 0.35 + t * 0.14,
    emissiveMap: tex.rune, normalMap: tex.metalNormal, normalScale: new THREE.Vector2(0.45, 0.45),
    clearcoat: 0.35, clearcoatRoughness: 0.2
  });
  const bladeCore = new THREE.MeshBasicMaterial({ color: 0xfff2c0 }) as unknown as THREE.MeshStandardMaterial;

  // Hair: solid cap with soft sheen, plus alpha strand cards for the layered locks.
  const hair = new THREE.MeshPhysicalMaterial({
    color: 0xe2e8f2, map: proc.hairTile, roughness: 0.5, metalness: 0.0, emissive: 0x1a2438, emissiveIntensity: 0.22,
    normalMap: proc.hairNormal, normalScale: new THREE.Vector2(1.2, 1.2),
    sheen: 1.0, sheenRoughness: 0.35, sheenColor: new THREE.Color(0xe8f0ff), envMapIntensity: 0.8
  });
  const hairCard = new THREE.MeshPhysicalMaterial({
    map: proc.hair, alphaTest: 0.38, transparent: false, side: THREE.DoubleSide, roughness: 0.44, metalness: 0.0,
    normalMap: proc.hairNormal, normalScale: new THREE.Vector2(0.8, 0.8),
    emissive: 0x141c30, emissiveIntensity: 0.25, sheen: 1.0, sheenRoughness: 0.3, sheenColor: new THREE.Color(0xe8f0ff), envMapIntensity: 0.7
  });
  // Eyebrows are solid sculpted strips; a soft grey-white tone keeps them visible on pale skin.
  const brow = new THREE.MeshStandardMaterial({ roughness: 0.68, metalness: 0.0, color: 0x9aa5b8 });

  // Skin: soft physical material with pore normal, oily roughness variation, sheen and a warm subsurface glow.
  const skin = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, map: proc.skinMap, normalMap: proc.skinNormal, normalScale: new THREE.Vector2(0.16, 0.16),
    roughness: 0.58, roughnessMap: proc.skinRough, metalness: 0.0,
    sheen: 0.35, sheenRoughness: 0.55, sheenColor: new THREE.Color(0xffd6c2),
    clearcoat: 0.05, clearcoatRoughness: 0.5,
    emissive: 0x3c1c14, emissiveIntensity: 0.12, envMapIntensity: 0.65
  });
  skin.map!.repeat.set(2, 2);
  skin.normalMap!.repeat.set(3, 3);
  const lip = new THREE.MeshPhysicalMaterial({
    color: 0xbc8279, normalMap: proc.skinNormal, normalScale: new THREE.Vector2(0.12, 0.12),
    roughness: 0.36, metalness: 0.0, clearcoat: 0.35, clearcoatRoughness: 0.3,
    sheen: 0.4, sheenColor: new THREE.Color(0xffc0b0), emissive: 0x3a1210, emissiveIntensity: 0.12
  });
  const eyeWhite = new THREE.MeshPhysicalMaterial({ color: 0xf2ede6, roughness: 0.12, metalness: 0.0, clearcoat: 1.0, clearcoatRoughness: 0.03, envMapIntensity: 1.1 });
  const iris = new THREE.MeshBasicMaterial({ map: proc.iris, transparent: true, toneMapped: true });
  const eye = eyeWhite;
  const emblem = metal(c.accent, 0.22, c.glow, 1.1 + t * 0.3, 0.8);
  const energy = new THREE.MeshBasicMaterial({ color: c.glow }) as unknown as THREE.MeshStandardMaterial;
  const mats: ArmorMats = { gold, bronze, dark, cloth, leather, fur, gem, blade, bladeCore, hair, hairCard, brow, skin, lip, eye, eyeWhite, iris, emblem, cape: capeMat, energy, glowHex: c.glow };
  armorCache.set(key, mats);
  return mats;
}

// General shared standard material cache for world and monsters.
const sharedCache = new Map<string, THREE.Material>();
export function stdMat(key: string, params: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
  let m = sharedCache.get(key) as THREE.MeshStandardMaterial | undefined;
  if (!m) {
    m = new THREE.MeshStandardMaterial(params);
    sharedCache.set(key, m);
  }
  return m;
}
export function basicMat(key: string, color: number, extra: Partial<THREE.MeshBasicMaterialParameters> = {}): THREE.MeshBasicMaterial {
  let m = sharedCache.get(key) as THREE.MeshBasicMaterial | undefined;
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color, ...extra });
    sharedCache.set(key, m);
  }
  return m;
}
export function glowSpriteMat(color: number, opacity = 1): THREE.SpriteMaterial {
  const key = `sprite_${color}_${opacity}`;
  let m = sharedCache.get(key) as THREE.SpriteMaterial | undefined;
  if (!m) {
    m = new THREE.SpriteMaterial({ map: getTextures().glow, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
    sharedCache.set(key, m);
  }
  return m;
}
export { THREE };
