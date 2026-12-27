// Drawn wilderness exits for a town: one merged dirt-road mesh (all four gates) and one merged signpost mesh
// (all four gates, one shared sign texture for the town). Both are static decor, excluded from the floor field and
// camera blockers, and visible on every quality tier.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { worldHeight } from '../../shared/world-data';
import { roadPlans, signEntriesFor } from '../core/wilds';
import { EXIT_DIRECTIONS } from './townGates';

/** Road ribbon half-width (m), road height above the terrain (m), and sign placement offsets. */
export const ROAD_HALF_WIDTH = 1.9;
export const ROAD_LIFT = 0.16;
const SIGN_SIDE = 6.0;
const SIGN_RADIAL = { capital: 56.5, town: 46.0 };
const BOARD_W = 3.6, BOARD_H = 0.9, POST_H = 2.9;

let roadMat: THREE.MeshStandardMaterial | null = null;
function getRoadMat(): THREE.MeshStandardMaterial {
  if (!roadMat) {
    roadMat = new THREE.MeshStandardMaterial({
      color: 0x6f5a3e, roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3
    });
  }
  return roadMat;
}

const signTextures = new Map<string, THREE.CanvasTexture>();
const signMaterials = new Map<string, THREE.MeshStandardMaterial>();

/** One 256x256 sign atlas per town: four 256x64 rows (one per exit) with road name and hunting ground. */
function makeSignTexture(townId: string): THREE.CanvasTexture | null {
  const entries = signEntriesFor(townId);
  if (entries.length === 0 || typeof document === 'undefined') return null;
  const cached = signTextures.get(townId);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#3d2b1b'; ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < EXIT_DIRECTIONS.length; i++) {
    const entry = entries.find((e) => e.dir === EXIT_DIRECTIONS[i].id);
    const y = i * 128;
    ctx.fillStyle = i % 2 ? '#46311e' : '#3d2b1b'; ctx.fillRect(0, y, 512, 128);
    ctx.strokeStyle = '#c9a25a'; ctx.lineWidth = 6; ctx.strokeRect(8, y + 8, 496, 112);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe7b0'; ctx.font = '700 42px Georgia, serif';
    ctx.fillText(entry?.line1 ?? '', 256, y + 56);
    ctx.fillStyle = '#f1e5cd'; ctx.font = '600 28px Inter, sans-serif';
    ctx.fillText(entry?.line2 ?? '', 256, y + 99);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace; tex.needsUpdate = true;
  signTextures.set(townId, tex);
  return tex;
}

function getSignMat(townId: string): THREE.MeshStandardMaterial | null {
  const cached = signMaterials.get(townId);
  if (cached) return cached;
  const map = makeSignTexture(townId);
  if (!map) return null;
  const m = new THREE.MeshStandardMaterial({ map, roughness: 0.88, metalness: 0, side: THREE.DoubleSide });
  signMaterials.set(townId, m);
  return m;
}

/** One merged dirt-road mesh for all four gates of a town, following the terrain from the apron into the wilds. */
export function buildRoadMesh(t: { id: string; x: number; z: number; y: number; capital?: boolean }): THREE.Mesh {
  const capital = !!t.capital;
  const pos: number[] = [], idx: number[] = [];
  const step = 2;
  for (const plan of roadPlans(t.id, capital)) {
    const perpX = -plan.dz, perpZ = plan.dx;
    const base = pos.length / 3;
    const segments = Math.max(1, Math.ceil((plan.endR - plan.startR) / step));
    for (let i = 0; i <= segments; i++) {
      const r = plan.startR + (i / segments) * (plan.endR - plan.startR);
      for (const side of [-1, 1]) {
        const lx = plan.dx * r + perpX * side * ROAD_HALF_WIDTH;
        const lz = plan.dz * r + perpZ * side * ROAD_HALF_WIDTH;
        const y = worldHeight(t.x + lx, t.z + lz) - t.y + ROAD_LIFT;
        pos.push(lx, y, lz);
      }
      if (i < segments) { const b = base + i * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  const mesh = new THREE.Mesh(geo, getRoadMat());
  mesh.name = 'town_roads';
  mesh.receiveShadow = true;
  mesh.userData.decor = true; mesh.userData.noFloor = true; mesh.userData.noCamBlock = true; mesh.userData.townRoads = true;
  return mesh;
}

/** Quad with explicit UVs (u 0..1, v from v0 to v1) lying in the local XY plane, facing +Z. */
function boardQuad(w: number, h: number, v0: number, v1: number): THREE.BufferGeometry {
  const x = w / 2, y = h / 2;
  const p = [-x, y, 0, x, y, 0, x, -y, 0, -x, -y, 0];
  const uv = [0, v0, 1, v0, 1, v1, 0, v1];
  const n = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g.toNonIndexed();
}

/** One merged signpost mesh for the four gates of a town (one post and one two-line board per gate). */
export function buildSignMesh(t: { id: string; x: number; z: number; y: number; capital?: boolean }): THREE.Mesh | null {
  const mat = getSignMat(t.id);
  if (!mat) return null;
  const capital = !!t.capital;
  const radial = capital ? SIGN_RADIAL.capital : SIGN_RADIAL.town;
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < EXIT_DIRECTIONS.length; i++) {
    const d = EXIT_DIRECTIONS[i];
    const perpX = -d.dz, perpZ = d.dx;
    const lx = d.dx * radial + perpX * SIGN_SIDE;
    const lz = d.dz * radial + perpZ * SIGN_SIDE;
    const baseY = worldHeight(t.x + lx, t.z + lz) - t.y;
    // Post: a slim wooden box. Its UVs sample the dark wood corner of the atlas (u/v near 0).
    const post = new THREE.BoxGeometry(0.14, POST_H, 0.14).toNonIndexed();
    const uv = post.getAttribute('uv') as THREE.BufferAttribute;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, 0.004, 0.004);
    post.applyMatrix4(new THREE.Matrix4().makeRotationY(Math.atan2(d.dx, d.dz)));
    post.applyMatrix4(new THREE.Matrix4().makeTranslation(lx, baseY + POST_H / 2, lz));
    parts.push(post);
    // Board: faces along the road so a traveller reads it.
    const board = boardQuad(BOARD_W, BOARD_H, i / 4, (i + 1) / 4);
    board.applyMatrix4(new THREE.Matrix4().makeRotationY(Math.atan2(d.dx, d.dz)));
    board.applyMatrix4(new THREE.Matrix4().makeTranslation(lx, baseY + POST_H - BOARD_H / 2 - 0.02, lz));
    parts.push(board);
  }
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) return null;
  merged.computeBoundingSphere();
  const mesh = new THREE.Mesh(merged, mat);
  mesh.name = 'town_signposts';
  mesh.castShadow = false;
  mesh.userData.decor = true; mesh.userData.noFloor = true; mesh.userData.noCamBlock = true; mesh.userData.townSigns = true;
  return mesh;
}

/** Group with the town's merged road mesh and merged signpost mesh, ready to add to the town root. */
export function buildTownWilds(t: { id: string; x: number; z: number; y: number; capital?: boolean }): THREE.Group {
  const g = new THREE.Group();
  g.name = 'town_wilds';
  g.add(buildRoadMesh(t));
  const signs = buildSignMesh(t);
  if (signs) g.add(signs);
  return g;
}

