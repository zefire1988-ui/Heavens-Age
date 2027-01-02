// 4K biome and sub-biome material sets.
//
// Every look set in shared/biomeLook.ts is turned into a tiling ground material: a colour map (albedo, with the
// roughness packed in its alpha channel) and an OpenGL tangent-space normal map. The maps are generated in code
// on demand (no files, no downloads) and cached per material id with an LRU budget, so the 9 continent sets and
// 45 sub-biome sets are never all in memory at once. The terrain shader samples the active continent set and the
// active sub-biome sets through the existing splat; props and trees reuse the very same texture objects.
//
// Quality tiers cap the texture size and anisotropy:
//   low (phone)    512 px, anisotropy 2, 3 sets   (~2.6 MB texture data)
//   medium (phone) 512 px, anisotropy 4, 3 sets   (~2.6 MB; fast enough to build on a phone core)
//   high (desktop) 2048 px, anisotropy 8, 3 sets  (~42 MB)
//   ultra          4096 px, anisotropy 8, 2 sets  (~168 MB)
// The full 4096 look is available on the opt-in ultra preset; high stays at 2048 so the lazy build on entering a
// sub-biome costs well under a frame budget on desktop and phones stay light.
import * as THREE from 'three';
import type { QualityName } from '../../shared/constants';
import {
  BIOME_TEX_TIERS, biomeTexTierFor, biomeTexSetBytes, materialSpecFor,
  type BiomeMaterialSpec
} from '../../shared/biomeLook';

export { biomeTexTierFor, BIOME_TEX_TIERS };
export type BiomeTexTier = { size: number; anisotropy: number; maxSets: number };

export function biomeTexSizeFor(quality: QualityName): number {
  return biomeTexTierFor(quality).size;
}
export function biomeTexBudgetBytes(quality: QualityName): number {
  const t = biomeTexTierFor(quality);
  return biomeTexSetBytes(t.size) * t.maxSets;
}

import { generateBiomeMaps, type BiomeMapsData } from './biomeTexGen';
export { generateBiomeMaps };
export type { BiomeMapsData };

function makeTexture(data: Uint8Array, size: number, srgb: boolean, anisotropy: number): THREE.DataTexture {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = anisotropy;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

export interface BiomeTexSet {
  id: string;
  quality: QualityName;
  size: number;
  bytes: number;
  spec: BiomeMaterialSpec;
  /** Colour map, roughness packed in alpha. */
  albedo: THREE.DataTexture;
  /** Tangent-space normal map. */
  normal: THREE.DataTexture;
  /** Shared ground material (props, trees and tools); terrain samples the textures through its shader. */
  material: THREE.MeshStandardMaterial;
  /** Tile size in metres. */
  tile: number;
}

const cache = new Map<string, BiomeTexSet>();
const stats = { built: 0, hits: 0, evictions: 0, bytes: 0 };
let materialSeed = 0;
// Keys the world is currently drawing (continent + active sub-biome pair). They are evicted last, so a border
// crossing drops the old neighbour instead of reloading the continent or a set that is still on screen.
let pinned = new Set<string>();

// The key includes the tier name, not only the pixel size: medium now shares 512 px with low, and the two
// tiers still differ in anisotropy and cache quality, so their sets must never alias each other.
function setKey(id: string, quality: QualityName): string {
  return `${id}@${quality}`;
}

function disposeSet(s: BiomeTexSet): void {
  cache.delete(setKey(s.id, s.quality));
  s.albedo.dispose();
  s.normal.dispose();
  s.material.dispose();
  stats.bytes -= s.bytes;
  if (stats.bytes < 0) stats.bytes = 0;
}

/** Builds a set (or returns the cached one). Safe to call every frame: it is a cache lookup when warm. */
/** Evicts the oldest set that is not pinned (or the oldest other set when every entry is pinned). */
function evictOne(keepKey: string): boolean {
  for (const s of cache.values()) {
    if (setKey(s.id, s.quality) !== keepKey && !pinned.has(setKey(s.id, s.quality))) { disposeSet(s); return true; }
  }
  for (const s of cache.values()) {
    if (setKey(s.id, s.quality) !== keepKey) { disposeSet(s); return true; }
  }
  return false;
}

/** Sets the texture keys the world is drawing now; they stay resident across LRU eviction. */
export function setBiomeTexPins(ids: readonly (string | null | undefined)[], quality: QualityName): void {
  pinned = new Set<string>();
  for (const id of ids) if (id) pinned.add(setKey(id, quality));
}

export function requestBiomeTex(id: string, quality: QualityName): BiomeTexSet | null {
  const spec = materialSpecFor(id);
  if (!spec) return null;
  const tier = biomeTexTierFor(quality);
  const key = setKey(id, quality);
  const hit = cache.get(key);
  if (hit) {
    // Touch for LRU: reinsert at the newest end.
    cache.delete(key); cache.set(key, hit);
    stats.hits++;
    return hit;
  }
  // Evict sets from another tier first (the player changed preset), then the oldest until the tier budget fits.
  for (const s of [...cache.values()]) if (s.quality !== quality) { disposeSet(s); stats.evictions++; }
  const bytes = biomeTexSetBytes(tier.size);
  while (cache.size > 0 && (cache.size >= tier.maxSets || stats.bytes + bytes > bytes * tier.maxSets)) {
    if (!evictOne(key)) break;
    stats.evictions++;
  }
  const data = generateBiomeMaps(spec, tier.size);
  const set = registerBiomeTex(id, quality, data);
  stats.built++;
  return set;
}

/** Turns generated pixel data into textures, the shared material and a cache entry (evicting old sets first). */
function registerBiomeTex(id: string, quality: QualityName, data: BiomeMapsData): BiomeTexSet {
  const spec = materialSpecFor(id)!;
  const tier = biomeTexTierFor(quality);
  const key = setKey(id, quality);
  const existing = cache.get(key);
  if (existing) return existing;
  for (const s of [...cache.values()]) if (s.quality !== quality) { disposeSet(s); stats.evictions++; }
  const bytes = biomeTexSetBytes(tier.size);
  while (cache.size > 0 && (cache.size >= tier.maxSets || stats.bytes + bytes > bytes * tier.maxSets)) {
    if (!evictOne(key)) break;
    stats.evictions++;
  }
  const albedo = makeTexture(data.albedo, tier.size, true, tier.anisotropy);
  const normal = makeTexture(data.normal, tier.size, false, tier.anisotropy);
  albedo.name = `${id}_d`; normal.name = `${id}_n`;
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: spec.rough, metalness: spec.metallic * 0.5,
    map: albedo, normalMap: normal, normalScale: new THREE.Vector2(spec.normal, spec.normal),
    vertexColors: true, envMapIntensity: 0.6
  });
  material.name = `biome_${id}_${materialSeed++}`;
  const set: BiomeTexSet = { id, quality, size: tier.size, bytes, spec, albedo, normal, material, tile: spec.tile };
  cache.set(key, set);
  stats.bytes += bytes;
  return set;
}

/** Cached set for an id and quality, or null when it is not built yet (does not trigger a build). */
export function getBiomeTex(id: string, quality: QualityName): BiomeTexSet | null {
  return cache.get(setKey(id, quality)) ?? null;
}

/** Drops cached sets built for another tier (called when the player changes quality preset). */
export function setBiomeTexQuality(quality: QualityName): void {
  pinned = new Set<string>();
  for (const s of [...cache.values()]) if (s.quality !== quality) disposeSet(s);
}

/** Drops every cached set (tests and quality switches). */
export function clearBiomeTexCache(): void {
  for (const s of [...cache.values()]) {
    s.albedo.dispose(); s.normal.dispose(); s.material.dispose();
  }
  cache.clear();
  pinned = new Set<string>();
  stats.bytes = 0;
}

// ---- Lazy background builds (browser) ----
// On desktop high/ultra a set is generated in a dedicated worker so entering a new sub-biome never stalls a frame.
// When Worker is not available (Node tests, old browsers) the call falls back to the synchronous path above.
type ReadyFn = (set: BiomeTexSet) => void;
let texWorker: Worker | null = null;
let workerBroken = false;
let activeJobs = 0;
const waiting = new Map<string, ReadyFn[]>();
const jobQueue: { key: string; id: string; quality: QualityName }[] = [];

function finishJob(key: string, set: BiomeTexSet): void {
  const cbs = waiting.get(key) ?? [];
  waiting.delete(key);
  for (const cb of cbs) cb(set);
}

function fallbackJobs(): void {
  workerBroken = true; activeJobs = 0;
  for (const job of jobQueue.splice(0)) {
    const set = requestBiomeTex(job.id, job.quality);
    if (set) finishJob(job.key, set);
  }
}

function pumpJobs(): void {
  if (workerBroken || activeJobs > 0 || jobQueue.length === 0) return;
  if (!texWorker) {
    try {
      texWorker = new Worker(new URL('./biomeTex.worker.ts', import.meta.url), { type: 'module' });
      texWorker.onmessage = (ev: MessageEvent<{ key: string; id: string; quality: QualityName; size: number; albedo: ArrayBuffer; normal: ArrayBuffer }>) => {
        activeJobs--;
        const d = ev.data;
        const set = registerBiomeTex(d.id, d.quality, { size: d.size, albedo: new Uint8Array(d.albedo), normal: new Uint8Array(d.normal) });
        stats.built++;
        finishJob(d.key, set);
        pumpJobs();
      };
      texWorker.onerror = () => fallbackJobs();
    } catch {
      fallbackJobs();
      return;
    }
  }
  const job = jobQueue.shift()!;
  activeJobs++;
  texWorker.postMessage(job);
}

/** Starts a lazy background build for an id when it is not cached yet. Calls back when the set is ready. */
export function prefetchBiomeTex(id: string, quality: QualityName, onReady?: ReadyFn): void {
  const cached = getBiomeTex(id, quality);
  if (cached) { if (onReady) onReady(cached); return; }
  if (!materialSpecFor(id)) return;
  if (typeof Worker === 'undefined' || workerBroken) {
    const set = requestBiomeTex(id, quality);
    if (set && onReady) onReady(set);
    return;
  }
  const key = setKey(id, quality);
  const list = waiting.get(key);
  if (list) { if (onReady) list.push(onReady); return; }
  waiting.set(key, onReady ? [onReady] : []);
  jobQueue.push({ key, id, quality });
  pumpJobs();
}

export function biomeTexStats(): { sets: number; bytes: number; built: number; hits: number; evictions: number; ids: string[] } {
  return { sets: cache.size, bytes: stats.bytes, built: stats.built, hits: stats.hits, evictions: stats.evictions, ids: [...cache.values()].map((s) => s.id) };
}
