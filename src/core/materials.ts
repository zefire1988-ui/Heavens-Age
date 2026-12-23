// Shared PBR material factory. Materials are cached by key and reused everywhere.
import * as THREE from 'three';
import { getTextures } from './textures';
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
  skin: THREE.MeshStandardMaterial;
  eye: THREE.MeshStandardMaterial;
  emblem: THREE.MeshStandardMaterial;
  cape: THREE.MeshStandardMaterial;
  energy: THREE.MeshStandardMaterial;
  glowHex: number;
}

const armorCache = new Map<string, ArmorMats>();

const ADVENTURER = { primary: 0x9aa4b2, trim: 0x8a6a3a, dark: 0x2e3642, cloth: 0x27364e, gem: 0x8fd8ff, glow: 0xffd9a0, accent: 0xe8eef6 };

function metal(color: number, roughness: number, emissive = 0x000000, emissiveIntensity = 0, normalScale = 0.55): THREE.MeshStandardMaterial {
  const tex = getTextures();
  const m = new THREE.MeshStandardMaterial({
    color, metalness: 1.0, roughness, envMapIntensity: 1.9,
    normalMap: tex.metalNormal, normalScale: new THREE.Vector2(normalScale, normalScale),
    roughnessMap: tex.metalRough,
    emissive, emissiveIntensity
  });
  return m;
}

export function getArmorMats(lineId: string | null, tier = 0, fashion?: { id: string; colors: { primary: number; trim: number; dark: number; cloth: number; gem: number; glow: number; accent: number }; glowStrength: number } | null): ArmorMats {
  const key = `${lineId ?? 'adventurer'}_${tier}_${fashion?.id ?? ''}`;
  const cached = armorCache.get(key);
  if (cached) return cached;
  const tex = getTextures();
  const line = JOB_LINES.find((l) => l.id === lineId);
  const c = fashion ? fashion.colors : (line ? line.colors : ADVENTURER);
  const t = Math.max(0, Math.min(2, tier));
  const boost = fashion ? 0.4 + fashion.glowStrength * 0.5 : 1 + t * 0.12;
  const gold = metal(c.primary, 0.16, c.primary, 0.10 * boost + (fashion ? 0 : t * 0.06), 0.5);
  const bronze = metal(c.trim, 0.3, c.trim, 0.03, 0.7);
  const dark = metal(c.dark, 0.42, 0x000000, 0, 0.8);
  const cloth = new THREE.MeshStandardMaterial({ color: c.cloth, roughness: 0.82, metalness: 0.15, normalMap: tex.clothNormal, normalScale: new THREE.Vector2(0.35, 0.35), envMapIntensity: 0.6 });
  const capeMat = new THREE.MeshStandardMaterial({ color: c.cloth, roughness: 0.75, metalness: 0.2, side: THREE.DoubleSide, normalMap: tex.clothNormal, normalScale: new THREE.Vector2(0.4, 0.4), envMapIntensity: 0.7 });
  const leather = new THREE.MeshStandardMaterial({ color: 0x3a2618, roughness: 0.72, metalness: 0.15, normalMap: tex.clothNormal, normalScale: new THREE.Vector2(0.6, 0.6) });
  const fur = new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.95, metalness: 0.0 });
  const gem = new THREE.MeshStandardMaterial({ color: c.gem, roughness: 0.12, metalness: 0.3, emissive: c.gem, emissiveIntensity: 1.6 + t * 0.5, envMapIntensity: 1.5 });
  const blade = new THREE.MeshStandardMaterial({
    color: c.primary, metalness: 1.0, roughness: 0.12, envMapIntensity: 2.4,
    emissive: c.glow, emissiveIntensity: 0.9 + t * 0.25,
    emissiveMap: tex.rune, normalMap: tex.metalNormal, normalScale: new THREE.Vector2(0.3, 0.3)
  });
  const bladeCore = new THREE.MeshBasicMaterial({ color: 0xfff2c0 }) as unknown as THREE.MeshStandardMaterial;
  const hair = new THREE.MeshStandardMaterial({ color: 0xf2f6fb, roughness: 0.32, metalness: 0.08, emissive: 0x7a94b8, emissiveIntensity: 0.22, envMapIntensity: 0.8 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xe8b894, roughness: 0.62, metalness: 0.0 });
  const eye = new THREE.MeshStandardMaterial({ color: 0x1c2a3a, roughness: 0.25, metalness: 0.2, emissive: c.glow, emissiveIntensity: 0.35 });
  const emblem = metal(c.accent, 0.14, c.glow, 1.4 + t * 0.4, 0.35);
  const energy = new THREE.MeshBasicMaterial({ color: c.glow }) as unknown as THREE.MeshStandardMaterial;
  const mats: ArmorMats = { gold, bronze, dark, cloth, leather, fur, gem, blade, bladeCore, hair, skin, eye, emblem, cape: capeMat, energy, glowHex: c.glow };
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
