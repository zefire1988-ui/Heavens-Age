// 4K town look: procedural high-resolution PBR maps for the nine continent citadels.
// The maps live in public/town4k/4k (4096 px, desktop high/ultra) and public/town4k/1k (1024 px light set for
// phones and low/medium tiers). They load lazily when the hero comes near a capital, so the first load stays lean.
// One shared texture per map name and channel (repeat is fixed per material kind), never a clone per material:
// the whole 4K set costs 21 GPU textures in total, not one set per building material.
import * as THREE from 'three';
import type { QualityName } from '../../shared/constants';

export type TownTexName = 'stone' | 'paving' | 'roof' | 'wood' | 'plaster' | 'metal' | 'cloth';
export const TOWN_TEX_NAMES: readonly TownTexName[] = ['stone', 'paving', 'roof', 'wood', 'plaster', 'metal', 'cloth'];
export type TownTexTier = '4k' | '1k';
export type TownTexMaterial = THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial;

export interface TownTexMaps { d?: THREE.Texture; n?: THREE.Texture; r?: THREE.Texture; }
export interface TownTexUse {
  mat: TownTexMaterial;
  name: TownTexName;
  normalScale: number;
  /** Keep the material's own colour map (the woven banner emblem) and only add the cloth normal and roughness. */
  keepColour: boolean;
  repeat: number;
}

/** Texture repeat: 1, because merged citadel geometry bakes world-scale UVs (metres per tile below). */
const TOWN_TEX_REPEAT: Record<TownTexName, number> = {
  stone: 1, paving: 1, roof: 1, wood: 1, plaster: 1, metal: 1, cloth: 1
};
/**
 * Size of one texture tile in metres for the merged citadel geometry. mergeCitadel box-projects the UVs in
 * citadel space at this scale, so every wall, roof, floor and prop gets the same sharp texel density and no
 * long box face is stretched. Cloth (banners) keeps its own emblem UVs, so 0 = keep the original UVs.
 */
export const TOWN_TEX_METRES: Record<TownTexName, number> = {
  stone: 5, paving: 4, roof: 3.2, wood: 2.4, plaster: 5, metal: 1.6, cloth: 0
};
const DEFAULT_NORMAL_SCALE: Record<TownTexName, number> = {
  stone: 1.05, paving: 1.0, roof: 1.0, wood: 0.95, plaster: 0.6, metal: 0.85, cloth: 0.9
};
/** The detail maps are built with mean luminance 0.75, the same as the world detail maps. */
const DETAIL_MEAN = 0.75;
/** Max anisotropy for each tier (three clamps it to the GPU limit). */
const TIER_ANISOTROPY: Record<TownTexTier, number> = { '4k': 8, '1k': 4 };

const maps: Partial<Record<TownTexName, TownTexMaps>> = {};
const uses: TownTexUse[] = [];
let loadingTier: TownTexTier | null = null;
let loadedTier: TownTexTier | null = null;
let pending = 0;

/** Desktop high/ultra get the 4096 set; phones and the low/medium tiers get the 1024 light set. */
export function townTexTierFor(quality: QualityName): TownTexTier {
  return quality === 'high' || quality === 'ultra' ? '4k' : '1k';
}

export function townTexLoadedTier(): TownTexTier | null { return loadedTier; }
export function townTexPiecesLeft(): number { return pending; }

function baseUrl(): string {
  return (import.meta as any).env?.BASE_URL || '/';
}

function prep(t: THREE.Texture, name: TownTexName, tier: TownTexTier): THREE.Texture {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  const r = TOWN_TEX_REPEAT[name];
  t.repeat.set(r, r);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = TIER_ANISOTROPY[tier];
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/**
 * Applies a town map set to one registered material. The detail map replaces the 512 world map (same 0.75 mean, so
 * a material that already has a world map keeps its colour brightness); materials that had no detail map (iron,
 * gold trim) get the same one-time 1/0.75 compensation the world maps use. Normal and roughness maps are shared.
 */
export function applyTownTexMaps(u: TownTexUse, m: TownTexMaps): void {
  const mat = u.mat;
  if (!u.keepColour && m.d) {
    if (mat.map && mat.map !== m.d) mat.map.dispose();
    mat.map = m.d;
    if (!mat.userData.__wsurf && !mat.userData.__townComp) {
      mat.color.multiplyScalar(1 / DETAIL_MEAN);
      mat.userData.__townComp = true;
    }
  }
  if (m.n) {
    if (mat.normalMap && mat.normalMap !== m.n) mat.normalMap.dispose();
    mat.normalMap = m.n;
    mat.normalScale.set(u.normalScale, u.normalScale);
  }
  if (m.r) mat.roughnessMap = m.r;
  mat.userData.__townTex = u.name;
  mat.needsUpdate = true;
}

/** Registers a citadel material for the town map set `name`. Applies the maps at once if they are already loaded. */
export function useTownTex(mat: TownTexMaterial, name: TownTexName, opts: { normalScale?: number; keepColour?: boolean } = {}): void {
  if (uses.some((u) => u.mat === mat && u.name === name)) return;
  const u: TownTexUse = {
    mat, name, normalScale: opts.normalScale ?? DEFAULT_NORMAL_SCALE[name],
    keepColour: !!opts.keepColour, repeat: TOWN_TEX_REPEAT[name]
  };
  uses.push(u);
  // Mark the material now so the 512 world maps never overwrite the town maps when one arrives late.
  mat.userData.__townTex = name;
  mat.userData.townUvMetres = TOWN_TEX_METRES[name];
  const m = maps[name];
  if (m) applyTownTexMaps(u, m);
}

function disposeMaps(): void {
  for (const name of TOWN_TEX_NAMES) {
    const m = maps[name];
    if (!m) continue;
    for (const k of ['d', 'n', 'r'] as const) { const t = m[k]; if (t) t.dispose(); delete m[k]; }
    delete maps[name];
  }
  loadedTier = null;
}

/**
 * Starts loading the town maps for `tier`. Safe to call every frame: it does nothing when that tier is loading or
 * loaded. A tier change (the player picks another preset) disposes the old set and loads the new one.
 */
export function ensureTownTexLoad(tier: TownTexTier): void {
  if (loadingTier === tier || loadedTier === tier) return;
  disposeMaps();
  loadingTier = tier;
  const folder = tier === '4k' ? '4k' : '1k';
  const loader = new THREE.TextureLoader();
  pending = TOWN_TEX_NAMES.length * 3;
  const done = (): void => {
    pending--;
    if (pending <= 0) { loadedTier = tier; loadingTier = null; }
  };
  for (const name of TOWN_TEX_NAMES) {
    const entry: TownTexMaps = (maps[name] ||= {});
    for (const k of ['d', 'n', 'r'] as const) {
      loader.load(`${baseUrl()}town4k/${folder}/${name}_${k}.webp`,
        (t) => {
          if (loadingTier !== tier) { t.dispose(); return; }
          entry[k] = prep(t, name, tier);
          for (const u of uses) if (u.name === name) applyTownTexMaps(u, entry);
          done();
        },
        undefined,
        () => { console.warn(`[townTex4k] ${folder}/${name}_${k}.webp did not load; the 512 town maps stay on.`); done(); });
    }
  }
}
