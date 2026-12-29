// Builds public/models/armor/<id>.glb: one valid glTF 2.0 binary per armor set (batch 1: six sets lv 1-100, batch 2: fifteen sets lv 130-200).
// Run with: npm run armor:build  (tsx scripts/build-armor-glb.ts)
// Geometry comes from src/entities/armorBuilder.ts (the same builder used for the in-game fallback).
// Layout: a root node per set with one child node per armor part at the hero rig's rest offset (body, torso, head,
// arms, forearms, legs, shins). Each part node has one primitive per PBR material it uses: cloth, accent cloth,
// metal, trim and emissive glow (gems + wisps share the glow material). Vertex colours carry soft shading, no textures.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { ALL_ARMOR_SETS as ARMOR_SETS, armorGlbPath, type ArmorDef } from '../shared/armorSets';
import {
  ARMOR_MAT_KEYS, ARMOR_MAT_NAMES, ARMOR_PIECES, ARMOR_PIECE_OFFSET, ARMOR_SOLE_Y,
  armorGeometries, armorTriangleCount, armorBounds, type ArmorMatKey
} from '../src/entities/armorBuilder';

const PUBLIC = resolve(dirname(fileURLToPath(import.meta.url)), '../public');
const TRI_MIN = 4000, TRI_MAX = 10500, SIZE_MAX = 512 * 1024;

const linear = (hex: number): [number, number, number, number] => { const c = new THREE.Color(hex); return [c.r, c.g, c.b, 1]; };
const emissive = (hex: number, strength: number): [number, number, number] => {
  const c = new THREE.Color(hex); const k = 0.62;
  void strength;
  return [c.r * k, c.g * k, c.b * k];
};

function buildArmorGLB(def: ArmorDef): { buffer: Buffer; tris: number; prims: number; verts: number } {
  const geos = armorGeometries(def);
  const chunks: Buffer[] = [];
  let offset = 0;
  const views: any[] = [];
  const accessors: any[] = [];
  const pushView = (data: Buffer, target: number): number => {
    const pad = (4 - (offset % 4)) % 4;
    if (pad) { chunks.push(Buffer.alloc(pad)); offset += pad; }
    const view: any = { buffer: 0, byteOffset: offset, byteLength: data.length, target };
    views.push(view); chunks.push(data); offset += data.length;
    return views.length - 1;
  };
  const f32 = (arr: ArrayLike<number>): Buffer => {
    const out = Buffer.alloc(arr.length * 4);
    for (let i = 0; i < arr.length; i++) out.writeFloatLE(arr[i], i * 4);
    return out;
  };
  const materials: any[] = [
    { name: ARMOR_MAT_NAMES.cloth, pbrMetallicRoughness: { baseColorFactor: linear(def.cloth), metallicFactor: 0.0, roughnessFactor: 0.88 }, doubleSided: true },
    { name: ARMOR_MAT_NAMES.accent, pbrMetallicRoughness: { baseColorFactor: linear(def.accent), metallicFactor: 0.0, roughnessFactor: 0.92 }, doubleSided: true },
    { name: ARMOR_MAT_NAMES.metal, pbrMetallicRoughness: { baseColorFactor: linear(def.metal), metallicFactor: 0.86, roughnessFactor: 0.36 }, doubleSided: false },
    { name: ARMOR_MAT_NAMES.trim, pbrMetallicRoughness: { baseColorFactor: linear(def.trim), metallicFactor: 1.0, roughnessFactor: 0.26 }, doubleSided: false },
    {
      name: ARMOR_MAT_NAMES.glow,
      pbrMetallicRoughness: { baseColorFactor: linear(def.glow), metallicFactor: 0.1, roughnessFactor: 0.2 },
      emissiveFactor: emissive(def.glow, 1.15),
      extensions: { KHR_materials_emissive_strength: { emissiveStrength: 1.15 } },
      doubleSided: true
    }
  ];
  const meshes: any[] = [];
  const nodes: any[] = [{ name: `armor_${def.id}`, children: [] as number[] }];
  let totalTris = 0, totalPrims = 0, totalVerts = 0;
  for (const part of ARMOR_PIECES) {
    const primitives: any[] = [];
    for (const key of ARMOR_MAT_KEYS) {
      const src = geos[part]?.[key];
      if (!src) continue;
      // Weld identical vertices so the GLB stays indexed and compact.
      const g = mergeVertices(src.clone(), 1e-5);
      const pos = g.attributes.position.array as Float32Array;
      const nrm = g.attributes.normal.array as Float32Array;
      const col = g.attributes.color.array as Float32Array;
      const ix = g.index!;
      const n = pos.length / 3;
      if (n > 65535) throw new Error(`${def.id}/${part}/${key}: too many vertices for 16-bit indices`);
      const idx = ix.array instanceof Uint16Array ? ix.array : Uint16Array.from(ix.array as Uint32Array);
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], pos[i + k]); max[k] = Math.max(max[k], pos[i + k]); }
      const vPos = pushView(f32(pos), 34962);
      const vNrm = pushView(f32(nrm), 34962);
      const vCol = pushView(f32(col), 34962);
      const vIdx = pushView(Buffer.from(idx.buffer, idx.byteOffset, idx.byteLength), 34963);
      const aPos = accessors.push({ bufferView: vPos, componentType: 5126, count: n, type: 'VEC3', min, max }) - 1;
      const aNrm = accessors.push({ bufferView: vNrm, componentType: 5126, count: n, type: 'VEC3' }) - 1;
      const aCol = accessors.push({ bufferView: vCol, componentType: 5126, count: n, type: 'VEC3' }) - 1;
      const aIdx = accessors.push({ bufferView: vIdx, componentType: 5123, count: idx.length, type: 'SCALAR' }) - 1;
      primitives.push({
        attributes: { POSITION: aPos, NORMAL: aNrm, COLOR_0: aCol }, indices: aIdx,
        material: ARMOR_MAT_KEYS.indexOf(key as ArmorMatKey), mode: 4
      });
      totalTris += idx.length / 3; totalPrims++; totalVerts += n;
    }
    if (primitives.length === 0) continue;
    const mesh = meshes.push({ name: `armor_${def.id}_${part}`, primitives }) - 1;
    const [x, y, z] = ARMOR_PIECE_OFFSET[part];
    const node = nodes.push({ name: `armor_${def.id}_${part}`, mesh, translation: [x, y, z] }) - 1;
    nodes[0].children.push(node);
  }
  const gltf: any = {
    asset: { version: '2.0', generator: 'Heavens Age scripts/build-armor-glb.ts' },
    scene: 0,
    scenes: [{ name: `${def.id}_scene`, nodes: [0] }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: offset }],
    extensionsUsed: ['KHR_materials_emissive_strength']
  };
  const binPad = (4 - (offset % 4)) % 4;
  if (binPad) { chunks.push(Buffer.alloc(binPad)); offset += binPad; }
  const bin = Buffer.concat(chunks);
  gltf.buffers[0].byteLength = bin.length;
  let json = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = (4 - (json.length % 4)) % 4;
  if (jsonPad) json = Buffer.concat([json, Buffer.alloc(jsonPad, 0x20)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + json.length + 8 + bin.length, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(json.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  return { buffer: Buffer.concat([header, jh, json, bh, bin]), tris: Math.round(totalTris), prims: totalPrims, verts: totalVerts };
}

let built = 0;
const summary: string[] = [];
for (const def of ARMOR_SETS) {
  const { buffer, tris, prims, verts } = buildArmorGLB(def);
  if (tris !== armorTriangleCount(def)) throw new Error(`${def.id}: triangle mismatch ${tris}`);
  if (tris < TRI_MIN || tris > TRI_MAX) throw new Error(`${def.id}: ${tris} tris outside the ${TRI_MIN}-${TRI_MAX} budget`);
  if (buffer.length > SIZE_MAX) throw new Error(`${def.id}: ${(buffer.length / 1024).toFixed(1)} KB over the 512 KB budget`);
  const b = armorBounds(def);
  // Shin nodes sit at body y 0.62, so the boot sole (shin-local ARMOR_SOLE_Y) lands on the ground plane at body y 0.
  const soleBody = 0.62 + ARMOR_SOLE_Y;
  if (Math.abs(b.min[1] - soleBody) > 0.01) throw new Error(`${def.id}: sole at y ${b.min[1].toFixed(4)}, expected ${soleBody.toFixed(4)}`);
  if (b.max[1] < 2.3 || b.max[1] > 3.0) throw new Error(`${def.id}: top at y ${b.max[1].toFixed(3)}`);
  const out = resolve(PUBLIC, '.' + armorGlbPath(def.id));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, buffer);
  built++;
  const line = `${def.id}.glb: ${(buffer.length / 1024).toFixed(1)} KB, ${tris} tris, ${prims} prims, ${verts} verts, height ${b.max[1].toFixed(2)} m, sole ${b.min[1].toFixed(4)}`;
  summary.push(line);
  console.log(line);
}
const sizes = ARMOR_SETS.map((d) => readFileSync(resolve(PUBLIC, '.' + armorGlbPath(d.id))).length);
const trisAll = ARMOR_SETS.map((d) => armorTriangleCount(d));
console.log(`armor sets: ${built} GLBs in public/models/armor/ · tris ${Math.min(...trisAll)}..${Math.max(...trisAll)} · avg ${Math.round(sizes.reduce((a, b) => a + b, 0) / sizes.length / 1024)} KB · budget ${TRI_MIN}-${TRI_MAX} tris, <512 KB`);
