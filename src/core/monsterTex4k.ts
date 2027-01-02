// 4K monster and boss material sets: cache, quality tiers, lazy worker build and material binding.
//
// Sets are shared per habitat family and body plan (see shared/monsterLook.ts). Each set has an albedo map
// (neutral detail, tinted per monster by the material colour), a tangent-space normal map and a quarter-size
// roughness map. Builds happen in a Web Worker when available and fall back to the synchronous path in Node tests.
import * as THREE from 'three';
import type { QualityName } from '../../shared/constants';
import {
  MONSTER_TEX_TIERS, monsterTexTierFor, monsterTexSetBytes, monsterTexBudgetBytes,
  monsterSurfaceSpec, monsterSurfaceById, monsterTexId, type MonsterFamily, type MonsterBody, type MonsterSurfaceSpec
} from '../../shared/monsterLook';
import { generateMonsterMaps, type MonsterMapsData } from './monsterTexGen';

export { MONSTER_TEX_TIERS, monsterTexTierFor, monsterTexSetBytes, monsterTexBudgetBytes, monsterSurfaceSpec, monsterSurfaceById, monsterTexId };
export type { MonsterFamily, MonsterBody, MonsterSurfaceSpec, MonsterMapsData };
export { generateMonsterMaps };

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

export interface MonsterTexSet {
  id: string; family: MonsterFamily; body: MonsterBody; quality: QualityName; size: number; bytes: number;
  spec: MonsterSurfaceSpec;
  albedo: THREE.DataTexture;
  normal: THREE.DataTexture;
  roughness: THREE.DataTexture;
}

const cache = new Map<string, MonsterTexSet>();
const stats = { built: 0, hits: 0, evictions: 0, bytes: 0 };
let qualityNow: QualityName = 'low';

function tierKey(id: string, quality: QualityName): string { return `${id}@${monsterTexTierFor(quality).size}`; }
function disposeSet(s: MonsterTexSet): void {
  cache.delete(tierKey(s.id, s.quality));
  s.albedo.dispose(); s.normal.dispose(); s.roughness.dispose();
  stats.bytes -= s.bytes; if (stats.bytes < 0) stats.bytes = 0;
}

function registerMonsterTex(id: string, quality: QualityName, data: MonsterMapsData): MonsterTexSet | null {
  const spec = monsterSurfaceById(id);
  if (!spec) return null;
  const tier = monsterTexTierFor(quality);
  const key = tierKey(id, quality);
  const existing = cache.get(key);
  if (existing) return existing;
  for (const s of [...cache.values()]) if (s.size !== tier.size) { disposeSet(s); stats.evictions++; }
  const bytes = monsterTexSetBytes(tier.size);
  while (cache.size > 0 && (cache.size >= tier.maxSets || stats.bytes + bytes > bytes * tier.maxSets)) {
    const oldest = cache.values().next().value as MonsterTexSet | undefined;
    if (!oldest) break;
    disposeSet(oldest); stats.evictions++;
  }
  const albedo = makeTexture(data.albedo, tier.size, true, tier.anisotropy);
  const normal = makeTexture(data.normal, tier.size, false, tier.anisotropy);
  const roughness = makeTexture(data.roughness, data.roughSize, false, tier.anisotropy);
  albedo.name = `${id}_d`; normal.name = `${id}_n`; roughness.name = `${id}_r`;
  // Denser tiling than the terrain sets: creatures are small and seen close up.
  albedo.repeat.set(2, 2); normal.repeat.set(2, 2); roughness.repeat.set(2, 2);
  const set: MonsterTexSet = { id, family: spec.family, body: spec.body, quality, size: tier.size, bytes, spec, albedo, normal, roughness };
  cache.set(key, set);
  stats.bytes += bytes;
  return set;
}

/** Builds a set synchronously (or returns the cached one). Used by tests and as the no-worker fallback. */
export function requestMonsterTex(id: string, quality: QualityName = qualityNow): MonsterTexSet | null {
  const spec = monsterSurfaceById(id);
  if (!spec) return null;
  const key = tierKey(id, quality);
  const hit = cache.get(key);
  if (hit) { cache.delete(key); cache.set(key, hit); stats.hits++; return hit; }
  const tier = monsterTexTierFor(quality);
  const data = generateMonsterMaps(spec, tier.size);
  const set = registerMonsterTex(id, quality, data);
  if (set) stats.built++;
  return set;
}

export function getMonsterTex(id: string, quality: QualityName = qualityNow): MonsterTexSet | null {
  return cache.get(tierKey(id, quality)) ?? null;
}
export function setMonsterTexQuality(quality: QualityName): void {
  qualityNow = quality;
  const size = monsterTexTierFor(quality).size;
  for (const s of [...cache.values()]) if (s.size !== size) disposeSet(s);
}
export function currentMonsterTexQuality(): QualityName { return qualityNow; }
/** Texture edge in pixels for a quality tier (256 / 512 / 2048 / 4096). */
export function monsterTexSizeFor(quality: QualityName = qualityNow): number { return monsterTexTierFor(quality).size; }
export function clearMonsterTexCache(): void {
  for (const s of [...cache.values()]) { s.albedo.dispose(); s.normal.dispose(); s.roughness.dispose(); }
  cache.clear(); stats.bytes = 0;
  clearClothWeaveCache();
}

// ---- Worker-backed lazy builds ----
type ReadyFn = (set: MonsterTexSet) => void;
let texWorker: Worker | null = null;
let workerBroken = false;
let activeJobs = 0;
const waiting = new Map<string, ReadyFn[]>();
const jobQueue: { key: string; id: string; quality: QualityName }[] = [];

function finishJob(key: string, set: MonsterTexSet): void {
  const cbs = waiting.get(key) ?? [];
  waiting.delete(key);
  for (const cb of cbs) cb(set);
}
function fallbackJobs(): void {
  workerBroken = true; activeJobs = 0;
  for (const job of jobQueue.splice(0)) {
    const set = requestMonsterTex(job.id, job.quality);
    if (set) finishJob(job.key, set);
  }
}
function pumpJobs(): void {
  if (workerBroken || activeJobs > 0 || jobQueue.length === 0) return;
  if (!texWorker) {
    try {
      texWorker = new Worker(new URL('./monsterTex.worker.ts', import.meta.url), { type: 'module' });
      texWorker.onmessage = (ev: MessageEvent<{ key: string; id: string; quality: QualityName; data: MonsterMapsData }>) => {
        activeJobs--;
        const d = ev.data;
        const set = registerMonsterTex(d.id, d.quality, d.data);
        if (set) { stats.built++; finishJob(d.key, set); }
        pumpJobs();
      };
      texWorker.onerror = () => fallbackJobs();
    } catch { fallbackJobs(); return; }
  }
  const job = jobQueue.shift()!;
  activeJobs++;
  texWorker.postMessage(job);
}

/** Starts a lazy background build for a set when it is not cached yet; calls back when its textures are ready. */
export function prefetchMonsterTex(id: string, quality: QualityName = qualityNow, onReady?: ReadyFn): void {
  const cached = getMonsterTex(id, quality);
  if (cached) { if (onReady) onReady(cached); return; }
  if (!monsterSurfaceById(id)) return;
  if (typeof Worker === 'undefined' || workerBroken) {
    const set = requestMonsterTex(id, quality);
    if (set && onReady) onReady(set);
    return;
  }
  const key = tierKey(id, quality);
  const list = waiting.get(key);
  if (list) { if (onReady) list.push(onReady); return; }
  waiting.set(key, onReady ? [onReady] : []);
  jobQueue.push({ key, id, quality });
  pumpJobs();
}

/** Shared cloth weave tile (neutral detail, tinted by each cloth material colour). Capped at 512 px and shared
 *  by every cloth strap, tabard and robe, so it costs no per-creature texture set budget. */
let weaveCache: { key: string; albedo: THREE.DataTexture; normal: THREE.DataTexture; roughness: THREE.DataTexture } | null = null;
export function clothWeaveSizeFor(quality: QualityName = qualityNow): number { return Math.min(512, monsterTexTierFor(quality).size); }
export function bindClothMaterial(mat: THREE.MeshStandardMaterial): void {
  const q = qualityNow;
  const size = clothWeaveSizeFor(q);
  const key = `${q}:${size}`;
  if (!weaveCache || weaveCache.key !== key) {
    weaveCache?.albedo.dispose(); weaveCache?.normal.dispose(); weaveCache?.roughness.dispose();
    const spec: MonsterSurfaceSpec = {
      id: 'weave', family: 'alpine', body: 'biped', pattern: 'cloth', overlay: 'none',
      seed: 4177, tint: [1, 1, 1], rough: 0.95, normal: 0.95
    };
    const data = generateMonsterMaps(spec, size);
    const aniso = monsterTexTierFor(q).anisotropy;
    const albedo = makeTexture(data.albedo, size, true, aniso);
    const normal = makeTexture(data.normal, size, false, aniso);
    const roughness = makeTexture(data.roughness, data.roughSize, false, aniso);
    for (const t of [albedo, normal, roughness]) t.repeat.set(3, 3);
    albedo.name = 'cloth_weave_d'; normal.name = 'cloth_weave_n'; roughness.name = 'cloth_weave_r';
    weaveCache = { key, albedo, normal, roughness };
  }
  mat.map = weaveCache.albedo;
  mat.normalMap = weaveCache.normal;
  mat.roughnessMap = weaveCache.roughness;
  mat.normalScale.set(0.85, 0.85);
  mat.roughness = 1;
  mat.needsUpdate = true;
}
export function clearClothWeaveCache(): void {
  weaveCache?.albedo.dispose(); weaveCache?.normal.dispose(); weaveCache?.roughness.dispose();
  weaveCache = null;
}

export interface MonsterMapFlags { map?: boolean; normal?: boolean; rough?: boolean; normalScale?: number; }

/** Attaches the shared 4K maps to one material. If the set is still building, the material is upgraded when ready. */
export function bindMonsterMaterial(mat: THREE.MeshStandardMaterial, flags: MonsterMapFlags, family: MonsterFamily, body: MonsterBody): void {
  const id = monsterTexId(family, body);
  const q = qualityNow;
  const apply = (set: MonsterTexSet): void => {
    if (flags.map) mat.map = set.albedo;
    if (flags.normal) {
      mat.normalMap = set.normal;
      const s = flags.normalScale ?? 1;
      mat.normalScale.set(s, s);
    }
    if (flags.rough) { mat.roughnessMap = set.roughness; mat.roughness = 1; }
    mat.needsUpdate = true;
  };
  const hit = getMonsterTex(id, q);
  if (hit) { apply(hit); return; }
  prefetchMonsterTex(id, q, apply);
}

export function monsterTexStats(): { sets: number; bytes: number; built: number; hits: number; evictions: number; ids: string[] } {
  return { sets: cache.size, bytes: stats.bytes, built: stats.built, hits: stats.hits, evictions: stats.evictions, ids: [...cache.values()].map((s) => s.id) };
}
