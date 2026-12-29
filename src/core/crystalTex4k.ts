// 4K crystal look for the citadel teleport crystals.
// Like the town 4K set, the maps live in public/crystal4k/4k (4096 px, desktop high/ultra) and
// public/crystal4k/1k (1024 px light set for phones and low/medium tiers). They load lazily when the hero comes
// near a capital. One shared detail map and one shared roughness map serve every crystal, so the whole set costs
// two GPU textures no matter how many citadels are visited.
import * as THREE from 'three';
import type { QualityName } from '../../shared/constants';

export type CrystalTexTier = '4k' | '1k';
export type CrystalTexMaterial = THREE.MeshStandardMaterial;

const maps: { d?: THREE.Texture; r?: THREE.Texture } = {};
const uses: CrystalTexMaterial[] = [];
let loadingTier: CrystalTexTier | null = null;
let loadedTier: CrystalTexTier | null = null;
let pending = 0;

/** The town 4K detail mean: the material colour is scaled by 1 / DETAIL_MEAN once when the detail map arrives. */
const DETAIL_MEAN = 0.75;
const TIER_ANISOTROPY: Record<CrystalTexTier, number> = { '4k': 8, '1k': 4 };

/** Desktop high/ultra get the 4096 set; phones and the low/medium tiers get the 1024 light set. */
export function crystalTexTierFor(quality: QualityName): CrystalTexTier {
  return quality === 'high' || quality === 'ultra' ? '4k' : '1k';
}
export function crystalTexLoadedTier(): CrystalTexTier | null { return loadedTier; }
export function crystalTexPiecesLeft(): number { return pending; }

function baseUrl(): string {
  return (import.meta as any).env?.BASE_URL || '/';
}

function prep(t: THREE.Texture, tier: CrystalTexTier): THREE.Texture {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = TIER_ANISOTROPY[tier];
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Applies the loaded 4K maps to one registered crystal material. */
export function applyCrystalTexMaps(mat: CrystalTexMaterial): void {
  if (maps.d) {
    if (mat.map && mat.map !== maps.d) mat.map.dispose();
    mat.map = maps.d;
    if (!mat.userData.__crystalComp) { mat.color.multiplyScalar(1 / DETAIL_MEAN); mat.userData.__crystalComp = true; }
  }
  if (maps.r) mat.roughnessMap = maps.r;
  mat.userData.__crystalTex = true;
  mat.needsUpdate = true;
}

/** Registers a crystal material for the shared 4K maps. Applies them at once when they are already loaded. */
export function useCrystalTex(mat: CrystalTexMaterial): void {
  if (uses.includes(mat)) return;
  uses.push(mat);
  if (maps.d || maps.r) applyCrystalTexMaps(mat);
}

function disposeMaps(): void {
  for (const k of ['d', 'r'] as const) { const t = maps[k]; if (t) t.dispose(); delete maps[k]; }
  loadedTier = null;
}

/**
 * Starts loading the crystal maps for `tier`. Safe to call every frame: it does nothing when that tier is loading
 * or loaded. A tier change (the player picks another preset) disposes the old set and loads the new one.
 */
export function ensureCrystalTexLoad(tier: CrystalTexTier): void {
  if (loadingTier === tier || loadedTier === tier) return;
  disposeMaps();
  loadingTier = tier;
  const folder = tier === '4k' ? '4k' : '1k';
  const loader = new THREE.TextureLoader();
  pending = 2;
  const done = (): void => {
    pending--;
    if (pending <= 0) { loadedTier = tier; loadingTier = null; }
  };
  const files = { d: 'crystal_d.webp', r: 'crystal_r.webp' } as const;
  for (const k of ['d', 'r'] as const) {
    loader.load(`${baseUrl()}crystal4k/${folder}/${files[k]}`,
      (t) => {
        if (loadingTier !== tier) { t.dispose(); return; }
        maps[k] = prep(t, tier);
        for (const mat of uses) applyCrystalTexMaps(mat);
        done();
      },
      undefined,
      () => { console.warn(`[crystalTex4k] ${folder}/${files[k]} did not load; the crystal keeps its flat colour.`); done(); });
  }
}
