// Runtime loader for the armor batch 1 GLBs. Lazy, cached, one model loaded at a time: the rig only asks for the
// currently equipped armor set, and a failed load keeps the in-memory fallback meshes from the shared builder.
import * as THREE from 'three';
import { armorGlbPath, type ArmorDef, type ArmorPiece } from '../../shared/armorSets';
import {
  ARMOR_MAT_KEYS, ARMOR_MAT_NAMES, ARMOR_PIECES,
  buildArmorFallbackParts, makeArmorMesh, armorFallbackMats,
  makeArmorRibbonMaterial, addRibbonUVs, isArmorRibbonPart,
  type ArmorMatKey, type ArmorMeshPart, type ArmorMaterialSet
} from './armorBuilder';

export type { ArmorMeshPart, ArmorMaterialSet };

const partCache = new Map<string, ArmorMeshPart[]>();
const pending = new Map<string, Promise<ArmorMeshPart[] | null>>();

const MAT_TO_KEY: { prefix: string; key: ArmorMatKey }[] = ARMOR_MAT_KEYS.map((key) => ({ prefix: ARMOR_MAT_NAMES[key], key }));

export function keyForArmorMaterial(name: string): ArmorMatKey | null {
  for (const m of MAT_TO_KEY) if (name === m.prefix || name.startsWith(m.prefix + '_')) return m.key;
  return null;
}

/** Reads the armor piece name from a GLB node name (`armor_<setId>_<piece>`). */
export function armorPieceForNodeName(setId: string, name: string): ArmorPiece | null {
  const prefix = `armor_${setId}_`;
  if (!name.startsWith(prefix)) return null;
  const piece = name.slice(prefix.length) as ArmorPiece;
  return (ARMOR_PIECES as readonly string[]).includes(piece) ? piece : null;
}

/** Fallback parts built in memory (same geometry and triangle count as the GLB). */
export function armorFallbackParts(def: ArmorDef): ArmorMeshPart[] {
  return buildArmorFallbackParts(def);
}

/** Loads and caches one armor set GLB with GLTFLoader. Resolves null on any failure so the fallback stays. */
export function loadArmorGLB(def: ArmorDef): Promise<ArmorMeshPart[] | null> {
  const hit = partCache.get(def.id);
  if (hit) return Promise.resolve(hit);
  const old = pending.get(def.id);
  if (old) return old;
  if (typeof window === 'undefined' || typeof fetch !== 'function') return Promise.resolve(null);
  const p = (async () => {
    try {
      const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync(armorGlbPath(def.id));
      const parts: ArmorMeshPart[] = [];
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse((o: any) => {
        if (!o.isMesh || !o.geometry || !o.material) return;
        // Walk up to the armor piece node (the rig binds each piece to its own body group).
        let node: any = o;
        let piece: ArmorPiece | null = null;
        while (node) { piece = armorPieceForNodeName(def.id, String(node.name || '')); if (piece) break; node = node.parent; }
        if (!piece) return;
        const mat = o.material as THREE.MeshStandardMaterial;
        const key = keyForArmorMaterial(mat.name || '');
        if (!key) return;
        // Crownwarden side ribbons: soft physical cloth (weave normal/roughness + sheen) on one draw call.
        if (isArmorRibbonPart(def, piece, key)) {
          parts.push({ part: piece, key, geometry: addRibbonUVs(o.geometry), material: makeArmorRibbonMaterial(def, mat) });
          return;
        }
        mat.vertexColors = true;
        mat.envMapIntensity = key === 'cloth' || key === 'accent' ? 0.55 : 1.35;
        if (key === 'glow') {
          // Emissive strength from KHR_materials_emissive_strength; keep the pulse modest on phones.
          if (!mat.emissive || mat.emissive.getHex() === 0) mat.emissive = new THREE.Color(def.glow);
          mat.emissiveIntensity = Math.min(2.2, mat.emissiveIntensity || 1.6);
        }
        parts.push({ part: piece, key, geometry: o.geometry, material: mat });
      });
      if (parts.length === 0) return null;
      parts.sort((a, b) => ARMOR_PIECES.indexOf(a.part) - ARMOR_PIECES.indexOf(b.part) || ARMOR_MAT_KEYS.indexOf(a.key) - ARMOR_MAT_KEYS.indexOf(b.key));
      partCache.set(def.id, parts);
      return parts;
    } catch {
      return null;
    } finally {
      pending.delete(def.id);
    }
  })();
  pending.set(def.id, p);
  return p;
}

/** True once this armor set's GLB is in the session cache. */
export function armorGLBLoaded(id: string): boolean { return partCache.has(id); }
/** The cached GLB parts of a suit, or null when it is not loaded yet. */
export function armorCachedParts(id: string): ArmorMeshPart[] | null { return partCache.get(id) ?? null; }
export function armorCacheSize(): number { return partCache.size; }
export function clearArmorCache(): void { partCache.clear(); pending.clear(); }

/** Maps loaded parts to the shared material set (fallback material names kept for the keys not present). */
export function materialsFromArmorParts(def: ArmorDef, parts: ArmorMeshPart[]): ArmorMaterialSet {
  const set: ArmorMaterialSet = { ...armorFallbackMats(def) };
  for (const p of parts) set[p.key] = p.material as THREE.MeshStandardMaterial;
  return set;
}

export { makeArmorMesh };
