// World texture pack: CC0 PBR sources from ambientCG and Poly Haven, stored in public/world as small WebP files.
// Detail maps are luminance-only (mean 0.75) so the game's biome colours tint them. Normal maps are tangent-space GL.
// Everything loads after boot, one small file at a time, so the first load stays lean.
import * as THREE from 'three';

export type WorldMapName = 'terrain_grass' | 'terrain_soil' | 'terrain_rock' | 'terrain_sand' | 'terrain_snow' | 'terrain_ice' | 'cliff' | 'bark' | 'wall' | 'roof' | 'wood';
export const WORLD_MAP_NAMES: WorldMapName[] = ['terrain_grass', 'terrain_soil', 'terrain_rock', 'terrain_sand', 'terrain_snow', 'terrain_ice', 'cliff', 'bark', 'wall', 'roof', 'wood'];
export interface WorldMap { d?: THREE.Texture; n?: THREE.Texture; }

const maps: Partial<Record<WorldMapName, WorldMap>> = {};
type Sink = (m: Partial<Record<WorldMapName, WorldMap>>) => void;
const sinks: Sink[] = [];
let loadStarted = false;

function baseUrl(): string {
  return (import.meta as any).env?.BASE_URL || '/';
}

function prep(t: THREE.Texture): THREE.Texture {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Subscribe to world maps. The callback fires now with what is ready and again as each map arrives. */
export function onWorldMaps(cb: Sink): void {
  sinks.push(cb);
  if (Object.keys(maps).length) cb(maps);
  if (loadStarted) return;
  loadStarted = true;
  const loader = new THREE.TextureLoader();
  for (const name of WORLD_MAP_NAMES) {
    for (const k of ['d', 'n'] as const) {
      loader.load(`${baseUrl()}world/${name}_${k}.webp`, (t) => {
        const e = (maps[name] ||= {});
        e[k] = prep(t);
        for (const s of sinks) s(maps);
      }, undefined, () => { /* missing map is fine: material falls back to flat values */ });
    }
  }
}

export function getWorldMap(name: WorldMapName): WorldMap | undefined {
  return maps[name];
}

// ---- Standard material hookup for walls, roofs, wood and rock ----
interface Surf { m: THREE.MeshStandardMaterial; kind: WorldMapName; repeat: number; ns: number; }
const surfs: Surf[] = [];

function applySurf(s: Surf): void {
  const e = maps[s.kind];
  if (!e || !e.d || !e.n) return;
  if (s.m.userData.__wsurf === s.kind) return;
  const d = e.d.clone(); d.wrapS = d.wrapT = THREE.RepeatWrapping; d.repeat.set(s.repeat, s.repeat); d.needsUpdate = true;
  const n = e.n.clone(); n.wrapS = n.wrapT = THREE.RepeatWrapping; n.repeat.set(s.repeat, s.repeat); n.needsUpdate = true;
  s.m.map = d; s.m.normalMap = n; s.m.normalScale.set(s.ns, s.ns);
  s.m.color.multiplyScalar(1 / 0.75);
  s.m.userData.__wsurf = s.kind;
  s.m.needsUpdate = true;
}

/** Adds the PBR detail and normal map for a surface kind to a standard material. Safe to call before the maps load. */
export function useSurface(m: THREE.MeshStandardMaterial, kind: WorldMapName, repeat = 2, normalScale = 0.8): void {
  if (surfs.some((s) => s.m === m)) return;
  const s: Surf = { m, kind, repeat, ns: normalScale };
  surfs.push(s);
  applySurf(s);
}

sinks.push(() => { for (const s of surfs) applySurf(s); });
