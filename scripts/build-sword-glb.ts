// Builds public/models/sword_hero.glb: the hero greatsword as a valid glTF 2.0 binary.
// Run with: npm run sword:build  (tsx scripts/build-sword-glb.ts)
// Geometry comes from src/entities/heroSword.ts (the same builder used for the in-game fallback).
// Five primitives, one per PBR material, two 256px textures embedded (steel colour + roughness).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { swordGeometries, swordTriangleCount, SWORD_MAT_KEYS, type SwordMatKey } from '../src/entities/heroSword';
import { ALL_COLLECTION_WEAPONS, swordGlbPath, swordGlowColors, type SwordDef } from '../shared/swordCollection';
import { COLLECTION_MAT_KEYS, COLLECTION_MAT_NAMES, collectionSwordGeometries, collectionSwordTriangleCount, collectionSwordBounds } from '../src/entities/swordBuilder';

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../public/models/sword_hero.glb');
const PUBLIC = resolve(dirname(fileURLToPath(import.meta.url)), '../public');
const SIZE = 256;

// ---------------------------------------------------------------- PNG writer (RGBA, 8-bit, filter 0)
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  Buffer.from(data).copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
function encodePNG(w: number, h: number, rgba: Uint8Array): Buffer {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr), pngChunk('IDAT', deflateSync(raw, { level: 9 })), pngChunk('IEND', new Uint8Array(0))
  ]);
}

// Deterministic value noise for the steel and roughness maps.
function hash2(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function smoothNoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed), c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function steelColorPNG(): Buffer {
  const rgba = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    // Brushed streaks run along V (the blade length): stretched noise plus fine scratches.
    const brushed = smoothNoise(x / 3.2, y / 34, 11) * 0.55 + smoothNoise(x / 1.6, y / 80, 23) * 0.45;
    const blotch = smoothNoise(x / 26, y / 26, 5);
    const grain = hash2(x, y, 7);
    let base = 0.78 + (brushed - 0.5) * 0.34 + (blotch - 0.5) * 0.20 + (grain - 0.5) * 0.10;
    // Sparse bright wear scratches and dark pits.
    const scratch = smoothNoise(x / 46, y / 2.2, 31);
    if (scratch > 0.83) base += (scratch - 0.83) * 1.8;
    const pit = hash2(x * 3 + 5, y * 3 + 1, 41);
    if (pit > 0.992) base -= 0.22;
    base = Math.max(0.35, Math.min(1.25, base));
    const i = (y * SIZE + x) * 4;
    // Dull gunmetal blue-grey: mid-dark steel so the facets and trim read under outdoor light.
    rgba[i] = Math.round(Math.min(255, 138 * base));
    rgba[i + 1] = Math.round(Math.min(255, 146 * base));
    rgba[i + 2] = Math.round(Math.min(255, 162 * base));
    rgba[i + 3] = 255;
  }
  return encodePNG(SIZE, SIZE, rgba);
}

function roughnessPNG(): Buffer {
  const rgba = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const n = smoothNoise(x / 9, y / 22, 13) * 0.6 + smoothNoise(x / 3, y / 3, 29) * 0.25 + hash2(x, y, 17) * 0.15;
    // G = roughness (dull range 0.24..0.54), B = metalness (full).
    const r = Math.round((0.24 + n * 0.30) * 255);
    const i = (y * SIZE + x) * 4;
    rgba[i] = 255; rgba[i + 1] = r; rgba[i + 2] = 255; rgba[i + 3] = 255;
  }
  return encodePNG(SIZE, SIZE, rgba);
}

// ---------------------------------------------------------------- GLB assembly
interface Prim { key: SwordMatKey; pos: Float32Array; nrm: Float32Array; uv: Float32Array; idx: Uint16Array; min: number[]; max: number[]; tris: number }

const matNames: Record<SwordMatKey, string> = { steel: 'SwordSteel', edge: 'SwordSteelEdge', gold: 'SwordGold', grip: 'SwordGrip', gem: 'SwordGem' };

function buildPrims(): Prim[] {
  const geos = swordGeometries();
  return SWORD_MAT_KEYS.map((key) => {
    // Weld identical vertices so the GLB is compact and indexed.
    const g = mergeVertices(geos[key].clone(), 1e-5);
    const pos = g.attributes.position.array as Float32Array;
    const nrm = g.attributes.normal.array as Float32Array;
    const uv = g.attributes.uv.array as Float32Array;
    const ix = g.index!;
    const idx = ix.array instanceof Uint32Array ? Uint16Array.from(ix.array) : (ix.array as Uint16Array);
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], pos[i + k]); max[k] = Math.max(max[k], pos[i + k]); }
    return { key, pos, nrm, uv, idx, min, max, tris: idx.length / 3 };
  });
}

function buildGLB(): Buffer {
  const prims = buildPrims();
  const totalTris = prims.reduce((s, p) => s + p.tris, 0);
  if (totalTris !== swordTriangleCount()) throw new Error(`triangle count mismatch: ${totalTris} vs ${swordTriangleCount()}`);
  if (totalTris >= 8000) throw new Error(`sword is ${totalTris} tris (target under 8000)`);

  const chunks: Buffer[] = [];
  let offset = 0;
  const views: any[] = [];
  const accessors: any[] = [];
  const pushView = (data: Buffer, target?: number): number => {
    const pad = (4 - (offset % 4)) % 4;
    if (pad) { chunks.push(Buffer.alloc(pad)); offset += pad; }
    const view: any = { buffer: 0, byteOffset: offset, byteLength: data.length };
    if (target) view.target = target;
    views.push(view);
    chunks.push(data); offset += data.length;
    return views.length - 1;
  };
  const f32 = (arr: ArrayLike<number>): Buffer => Buffer.from(new Float32Array(arr).buffer);

  // Textures first (embedded PNGs).
  const colorPNG = steelColorPNG();
  const roughPNG = roughnessPNG();
  const colorView = pushView(colorPNG);
  const roughView = pushView(roughPNG);

  const primitives: any[] = [];
  for (const p of prims) {
    const vPos = pushView(f32(p.pos), 34962);
    const vNrm = pushView(f32(p.nrm), 34962);
    const vUv = pushView(f32(p.uv), 34962);
    const vIdx = pushView(Buffer.from(p.idx.buffer, p.idx.byteOffset, p.idx.byteLength), 34963);
    const aPos = accessors.push({ bufferView: vPos, componentType: 5126, count: p.pos.length / 3, type: 'VEC3', min: p.min, max: p.max }) - 1;
    const aNrm = accessors.push({ bufferView: vNrm, componentType: 5126, count: p.nrm.length / 3, type: 'VEC3' }) - 1;
    const aUv = accessors.push({ bufferView: vUv, componentType: 5126, count: p.uv.length / 2, type: 'VEC2' }) - 1;
    const aIdx = accessors.push({ bufferView: vIdx, componentType: 5123, count: p.idx.length, type: 'SCALAR' }) - 1;
    primitives.push({
      attributes: { POSITION: aPos, NORMAL: aNrm, TEXCOORD_0: aUv },
      indices: aIdx, material: SWORD_MAT_KEYS.indexOf(p.key), mode: 4
    });
  }

  const materials = [
    { // steel: dark gunmetal with the embedded worn-steel colour and roughness maps
      name: matNames.steel,
      pbrMetallicRoughness: {
        baseColorTexture: { index: 0 }, baseColorFactor: [1, 1, 1, 1],
        metallicRoughnessTexture: { index: 1 }, metallicFactor: 1.0, roughnessFactor: 0.9
      },
      doubleSided: false
    },
    { // worn bright edges
      name: matNames.edge,
      pbrMetallicRoughness: { baseColorFactor: [0.60, 0.65, 0.72, 1], metallicFactor: 1.0, roughnessFactor: 0.26 },
      doubleSided: false
    },
    { // warm gold trim
      name: matNames.gold,
      pbrMetallicRoughness: {
        baseColorFactor: [0.84, 0.58, 0.22, 1], metallicRoughnessTexture: { index: 1 },
        metallicFactor: 1.0, roughnessFactor: 0.78
      },
      doubleSided: false
    },
    { // grey ribbed grip
      name: matNames.grip,
      pbrMetallicRoughness: { baseColorFactor: [0.25, 0.26, 0.28, 1], metallicFactor: 0.05, roughnessFactor: 0.86 },
      doubleSided: false
    },
    { // teal gems, slightly emissive so they pop
      name: matNames.gem,
      pbrMetallicRoughness: { baseColorFactor: [0.04, 0.70, 0.74, 1], metallicFactor: 0.08, roughnessFactor: 0.07 },
      emissiveFactor: [0.02, 0.36, 0.40],
      extensions: { KHR_materials_emissive_strength: { emissiveStrength: 1.7 } },
      doubleSided: false
    }
  ];

  const gltf: any = {
    asset: { version: '2.0', generator: 'Heavens Age scripts/build-sword-glb.ts' },
    scene: 0,
    scenes: [{ name: 'HeroGreatswordScene', nodes: [0] }],
    nodes: [{ name: 'HeroGreatsword', mesh: 0 }],
    meshes: [{ name: 'HeroGreatsword', primitives }],
    materials,
    textures: [{ sampler: 0, source: 0 }, { sampler: 0, source: 1 }],
    images: [{ bufferView: colorView, mimeType: 'image/png', name: 'steel_basecolor' }, { bufferView: roughView, mimeType: 'image/png', name: 'steel_roughness' }],
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: offset }],
    extensionsUsed: ['KHR_materials_emissive_strength']
  };

  // Pad BIN to 4 bytes.
  const binPad = (4 - (offset % 4)) % 4;
  if (binPad) { chunks.push(Buffer.alloc(binPad)); offset += binPad; }
  const bin = Buffer.concat(chunks);
  gltf.buffers[0].byteLength = bin.length;
  let json = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = (4 - (json.length % 4)) % 4;
  if (jsonPad) json = Buffer.concat([json, Buffer.alloc(jsonPad, 0x20)]);

  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // 'glTF'
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + json.length + 8 + bin.length, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(json.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, jh, json, bh, bin]);
}

const glb = buildGLB();
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, glb);
const prims = buildPrims();
const minY = Math.min(...prims.map((p) => p.min[1])), maxY = Math.max(...prims.map((p) => p.max[1]));
console.log(`sword_hero.glb written: ${(glb.length / 1024).toFixed(1)} KB, ${prims.reduce((s, p) => s + p.tris, 0)} tris`);
console.log(`primitives: ${prims.map((p) => `${p.key}=${p.tris}`).join(' ')}`);
console.log(`length: ${(maxY - minY).toFixed(3)} m (y ${minY.toFixed(3)}..${maxY.toFixed(3)}), textures: ${SIZE}px x2`);

// ---------------------------------------------------------------- sword collection GLBs
// One valid glTF 2.0 binary per sheet sword under public/models/swords/<id>.glb.
// Five PBR primitives per sword (blade, edge, trim, grip, gem), vertex colours for forge shading, no image textures.
const linear = (hex: number): [number, number, number, number] => { const c = new THREE.Color(hex); return [c.r, c.g, c.b, 1]; };
const emissive = (hex: number, strength = 1): [number, number, number] => {
  const c = new THREE.Color(hex); const k = 0.7;
  return [c.r * k, c.g * k, c.b * k, strength] as any;
};
function buildCollectionGLB(def: SwordDef): { buffer: Buffer; tris: number; size: number } {
  const geos = collectionSwordGeometries(def);
  const chunks: Buffer[] = [];
  let offset = 0;
  const views: any[] = [];
  const accessors: any[] = [];
  const pushView = (data: Buffer, target?: number): number => {
    const pad = (4 - (offset % 4)) % 4;
    if (pad) { chunks.push(Buffer.alloc(pad)); offset += pad; }
    const view: any = { buffer: 0, byteOffset: offset, byteLength: data.length };
    if (target) view.target = target;
    views.push(view); chunks.push(data); offset += data.length;
    return views.length - 1;
  };
  const f32 = (arr: ArrayLike<number>): Buffer => {
    const out = Buffer.alloc(arr.length * 4);
    for (let i = 0; i < arr.length; i++) out.writeFloatLE(arr[i], i * 4);
    return out;
  };
  const primitives: any[] = [];
  let totalTris = 0;
  for (const key of COLLECTION_MAT_KEYS) {
    // Weld identical vertices so the GLB is compact and indexed.
    const g = mergeVertices(geos[key].clone(), 1e-5);
    const pos = g.attributes.position.array as Float32Array;
    const nrm = g.attributes.normal.array as Float32Array;
    const uv = g.attributes.uv.array as Float32Array;
    const col = g.attributes.color.array as Float32Array;
    const ix = g.index!;
    const idx = ix.array instanceof Uint32Array ? Uint16Array.from(ix.array) : (ix.array as Uint16Array);
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], pos[i + k]); max[k] = Math.max(max[k], pos[i + k]); }
    const vPos = pushView(f32(pos), 34962);
    const vNrm = pushView(f32(nrm), 34962);
    const vUv = pushView(f32(uv), 34962);
    const vCol = pushView(f32(col), 34962);
    const vIdx = pushView(Buffer.from(idx.buffer, idx.byteOffset, idx.byteLength), 34963);
    const aPos = accessors.push({ bufferView: vPos, componentType: 5126, count: pos.length / 3, type: 'VEC3', min, max }) - 1;
    const aNrm = accessors.push({ bufferView: vNrm, componentType: 5126, count: nrm.length / 3, type: 'VEC3' }) - 1;
    const aUv = accessors.push({ bufferView: vUv, componentType: 5126, count: uv.length / 2, type: 'VEC2' }) - 1;
    const aCol = accessors.push({ bufferView: vCol, componentType: 5126, count: col.length / 3, type: 'VEC3' }) - 1;
    const aIdx = accessors.push({ bufferView: vIdx, componentType: 5123, count: idx.length, type: 'SCALAR' }) - 1;
    primitives.push({ attributes: { POSITION: aPos, NORMAL: aNrm, TEXCOORD_0: aUv, COLOR_0: aCol }, indices: aIdx, material: COLLECTION_MAT_KEYS.indexOf(key), mode: 4 });
    totalTris += idx.length / 3;
  }
  const glowCol = swordGlowColors(def);
  const legendary = def.rarity === 'legendary';
  const edgeStrength = legendary ? 2.3 : 1.6;
  const gemStrength = legendary ? 2.5 : 1.9;
  const materials: any[] = [
    { name: COLLECTION_MAT_NAMES.blade, pbrMetallicRoughness: { baseColorFactor: linear(def.blade), metallicFactor: 1.0, roughnessFactor: 0.38 }, doubleSided: false },
    {
      name: COLLECTION_MAT_NAMES.edge,
      pbrMetallicRoughness: { baseColorFactor: linear(def.edge), metallicFactor: 1.0, roughnessFactor: 0.22 },
      emissiveFactor: emissive(glowCol.edge, edgeStrength).slice(0, 3),
      extensions: { KHR_materials_emissive_strength: { emissiveStrength: edgeStrength } },
      doubleSided: false
    },
    { name: COLLECTION_MAT_NAMES.trim, pbrMetallicRoughness: { baseColorFactor: linear(def.trim), metallicFactor: 0.95, roughnessFactor: 0.32 }, doubleSided: false },
    { name: COLLECTION_MAT_NAMES.grip, pbrMetallicRoughness: { baseColorFactor: linear(def.grip), metallicFactor: 0.06, roughnessFactor: 0.86 }, doubleSided: false },
    {
      name: COLLECTION_MAT_NAMES.gem,
      pbrMetallicRoughness: { baseColorFactor: linear(def.gem), metallicFactor: 0.1, roughnessFactor: 0.08 },
      emissiveFactor: emissive(glowCol.gem, gemStrength).slice(0, 3),
      extensions: { KHR_materials_emissive_strength: { emissiveStrength: gemStrength } },
      doubleSided: false
    },
    {
      // Placeholder PBR data; the runtime swaps this primitive to the ONE shared additive glow material per element.
      name: COLLECTION_MAT_NAMES.glow,
      pbrMetallicRoughness: { baseColorFactor: linear(glowCol.edge), metallicFactor: 0.0, roughnessFactor: 1.0 },
      emissiveFactor: emissive(glowCol.edge, 1.2).slice(0, 3),
      alphaMode: 'BLEND',
      doubleSided: true
    }
  ];
  const gltf: any = {
    asset: { version: '2.0', generator: 'Heavens Age scripts/build-sword-glb.ts' },
    scene: 0,
    scenes: [{ name: `${def.id}_scene`, nodes: [0] }],
    nodes: [{ name: def.id, mesh: 0 }],
    meshes: [{ name: def.id, primitives }],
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
  return { buffer: Buffer.concat([header, jh, json, bh, bin]), tris: Math.round(totalTris), size: 0 };
}

let built = 0;
for (const def of ALL_COLLECTION_WEAPONS) {
  const { buffer, tris } = buildCollectionGLB(def);
  if (tris !== collectionSwordTriangleCount(def)) throw new Error(`${def.id}: triangle mismatch ${tris}`);
  if (tris < 1500 || tris > 4000) throw new Error(`${def.id}: ${tris} tris outside the 1,500-4,000 budget`);
  const bounds = collectionSwordBounds(def);
  if (bounds.minY < 0.02 || bounds.minY > 0.08) throw new Error(`${def.id}: pommel bottom ${bounds.minY}`);
  const out = resolve(PUBLIC, '.' + swordGlbPath(def.id));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, buffer);
  built++;
  if (def.rarity === 'legendary' || def.sheetNo <= 2) console.log(`${def.id}.glb: ${(buffer.length / 1024).toFixed(1)} KB, ${tris} tris, length ${bounds.length.toFixed(3)} m`);
}
const sizes = ALL_COLLECTION_WEAPONS.map((d) => readFileSync(resolve(PUBLIC, '.' + swordGlbPath(d.id))).length);
const trisAll = ALL_COLLECTION_WEAPONS.map((d) => collectionSwordTriangleCount(d));
console.log(`weapon collection: ${built} GLBs in public/models/swords/ · tris ${Math.min(...trisAll)}..${Math.max(...trisAll)} · avg ${Math.round(sizes.reduce((a, b) => a + b, 0) / sizes.length / 1024)} KB`);
