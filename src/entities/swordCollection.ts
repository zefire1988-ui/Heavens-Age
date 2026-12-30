// Runtime loader for the sword collection GLBs. Lazy, cached, one model loaded at a time: the rig only asks for
// the currently equipped sword, and a failed load keeps the in-memory fallback mesh from the shared builder.
import * as THREE from 'three';
import { swordGlbPath, swordElement, type SwordDef } from '../../shared/swordCollection';
import { swordGlowMaterial } from './swordGlow';
import {
  COLLECTION_MAT_KEYS, COLLECTION_MAT_NAMES,
  buildCollectionSwordFallbackMeshes, makeCollectionSwordMesh,
  collectionSwordFallbackMats, type CollectionMatKey, type CollectionSwordMeshPart, type CollectionSwordMaterialSet
} from './swordBuilder';

export type { CollectionSwordMeshPart, CollectionSwordMaterialSet };

const partCache = new Map<string, CollectionSwordMeshPart[]>();
const pending = new Map<string, Promise<CollectionSwordMeshPart[] | null>>();

const MAT_TO_KEY: { prefix: string; key: CollectionMatKey }[] = [
  { prefix: COLLECTION_MAT_NAMES.blade, key: 'blade' },
  { prefix: COLLECTION_MAT_NAMES.edge, key: 'edge' },
  { prefix: COLLECTION_MAT_NAMES.trim, key: 'trim' },
  { prefix: COLLECTION_MAT_NAMES.grip, key: 'grip' },
  { prefix: COLLECTION_MAT_NAMES.gem, key: 'gem' },
  { prefix: COLLECTION_MAT_NAMES.glow, key: 'glow' }
];

export function keyForSwordMaterial(name: string): CollectionMatKey | null {
  for (const m of MAT_TO_KEY) if (name === m.prefix || name.startsWith(m.prefix + '_')) return m.key;
  return null;
}

/** Fallback parts built in memory (same geometry and triangle count as the GLB). */
export function collectionSwordFallbackParts(def: SwordDef): CollectionSwordMeshPart[] {
  return buildCollectionSwordFallbackMeshes(def);
}

/** Loads and caches one sword GLB with GLTFLoader. Resolves null on any failure so the fallback stays. */
export function loadCollectionSwordGLB(def: SwordDef): Promise<CollectionSwordMeshPart[] | null> {
  const hit = partCache.get(def.id);
  if (hit) return Promise.resolve(hit);
  const old = pending.get(def.id);
  if (old) return old;
  if (typeof window === 'undefined' || typeof fetch !== 'function') return Promise.resolve(null);
  const p = (async () => {
    try {
      const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync(swordGlbPath(def.id));
      const parts: CollectionSwordMeshPart[] = [];
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse((o: any) => {
        if (!o.isMesh || !o.geometry || !o.material) return;
        const mat = o.material as THREE.MeshStandardMaterial;
        const key = keyForSwordMaterial(mat.name || '');
        if (!key) return;
        if (key === 'glow') {
          // One shared additive glow material per element, never a new material per weapon.
          parts.push({ key, geometry: o.geometry, material: swordGlowMaterial(swordElement(def)) });
          return;
        }
        mat.vertexColors = true;
        mat.envMapIntensity = key === 'grip' ? 0.5 : 1.4;
        parts.push({ key, geometry: o.geometry, material: mat });
      });
      if (parts.length === 0) return null;
      parts.sort((a, b) => COLLECTION_MAT_KEYS.indexOf(a.key) - COLLECTION_MAT_KEYS.indexOf(b.key));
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

/** True once this sword's GLB is in the session cache. */
export function collectionSwordGLBLoaded(id: string): boolean { return partCache.has(id); }
export function collectionSwordCacheSize(): number { return partCache.size; }
export function clearCollectionSwordCache(): void { partCache.clear(); pending.clear(); }

/** Maps loaded parts to the shared material set used for glow updates. */
export function materialsFromParts(def: SwordDef, parts: CollectionSwordMeshPart[]): CollectionSwordMaterialSet {
  const fallback = collectionSwordFallbackMats(def);
  const set: CollectionSwordMaterialSet = { ...fallback };
  for (const p of parts) set[p.key] = p.material as THREE.MeshStandardMaterial;
  return set;
}

export { makeCollectionSwordMesh };
