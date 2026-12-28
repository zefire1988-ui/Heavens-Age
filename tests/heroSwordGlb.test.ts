// Hero greatsword asset tests: the committed GLB is a valid glTF 2.0 binary, low-poly, with PBR materials,
// emissive teal gems, small embedded textures and five primitives (one draw call per material). The rig attaches
// the same five-part sword to the right-hand socket, keeps its length in the greatsword range, and loads the GLB
// through GLTFLoader with a fallback.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

// Minimal canvas / image stub for the generated hero maps.
const ctx2d: any = new Proxy({}, {
  get: (_t, k) => {
    if (k === 'createImageData') return (w: number, h: number) => ({ data: new Uint8ClampedArray((w || 1) * (h || 1) * 4) });
    if (k === 'getImageData') return (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray((w || 1) * (h || 1) * 4) });
    if (k === 'createRadialGradient' || k === 'createLinearGradient' || k === 'createPattern') return () => ({ addColorStop: () => {} });
    if (k === 'measureText') return () => ({ width: 0 });
    return () => {};
  },
  set: () => true
});
(globalThis as any).document = {
  createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => ctx2d }),
  createElementNS: () => ({ style: {}, addEventListener: () => {}, removeEventListener: () => {} })
};
(globalThis as any).Image = class { addEventListener() {} removeEventListener() {} };

import * as THREE from 'three';
import { HeroRig, weaponMount } from '../src/entities/rig';
import {
  HERO_SWORD, HERO_SWORD_GLB_URL, SWORD_MAT_KEYS, swordGeometries, swordTriangleCount, getSwordFallbackMats
} from '../src/entities/heroSword';

interface ParsedGLB {
  magic: string; version: number; length: number;
  json: any; bin: Buffer;
}

function parseGLB(file: string | URL): ParsedGLB {
  const buf = readFileSync(file);
  const magic = buf.toString('ascii', 0, 4);
  const version = buf.readUInt32LE(4);
  const length = buf.readUInt32LE(8);
  let off = 12; let json: any = null; let bin: Buffer | null = null;
  while (off < buf.length) {
    const clen = buf.readUInt32LE(off), ctype = buf.readUInt32LE(off + 4);
    const data = buf.subarray(off + 8, off + 8 + clen);
    if (ctype === 0x4e4f534a) json = JSON.parse(data.toString('utf8'));
    else if (ctype === 0x004e4942) bin = data;
    off += 8 + clen;
  }
  return { magic, version, length, json, bin: bin! };
}

test('public/models/sword_hero.glb is a valid glTF 2.0 binary within the phone budget', () => {
  const file = new URL('../public/models/sword_hero.glb', import.meta.url);
  assert.ok(existsSync(file), 'public/models/sword_hero.glb is committed');
  const glb = parseGLB(file);
  assert.equal(glb.magic, 'glTF', 'GLB magic');
  assert.equal(glb.version, 2, 'glTF 2.0');
  assert.equal(glb.length, readFileSync(file).length, 'header length matches the file size');
  assert.ok(glb.bin && glb.bin.length > 0, 'binary chunk exists');
  const j = glb.json;
  assert.equal(j.asset.version, '2.0');
  assert.equal(j.buffers.length, 1);
  assert.equal(j.buffers[0].byteLength, glb.bin.length, 'buffer length matches BIN chunk');

  // One mesh, one node, one material per primitive: five primitives = five draw calls at most.
  assert.equal(j.meshes.length, 1, 'one sword mesh');
  assert.equal(j.nodes.length, 1, 'one sword node');
  assert.equal(j.meshes[0].primitives.length, 5, 'five primitives (steel, edge, gold, grip, gem)');
  const matIdx = j.meshes[0].primitives.map((p: any) => p.material);
  assert.equal(new Set(matIdx).size, 5, 'one material per primitive, no material shared across primitives');
  assert.equal(j.materials.length, 5, 'five materials');
  const names = j.materials.map((m: any) => m.name).sort();
  assert.deepEqual(names, ['SwordGem', 'SwordGold', 'SwordGrip', 'SwordSteel', 'SwordSteelEdge']);

  // PBR materials: metalness/roughness present; steel and gold are metallic; gems are emissive.
  const byName = Object.fromEntries(j.materials.map((m: any) => [m.name, m]));
  for (const key of ['SwordSteel', 'SwordSteelEdge', 'SwordGold', 'SwordGrip', 'SwordGem']) {
    const pbr = byName[key].pbrMetallicRoughness;
    assert.ok(pbr && typeof pbr.metallicFactor === 'number' && typeof pbr.roughnessFactor === 'number', `${key}: PBR factors`);
    assert.ok(Array.isArray(pbr.baseColorFactor) && pbr.baseColorFactor.length === 4, `${key}: base colour`);
  }
  assert.ok(byName.SwordSteel.pbrMetallicRoughness.metallicFactor >= 0.9, 'steel is metal');
  assert.ok(byName.SwordGold.pbrMetallicRoughness.metallicFactor >= 0.9, 'gold is metal');
  assert.ok(byName.SwordSteel.pbrMetallicRoughness.baseColorTexture, 'steel carries a textured base colour');
  assert.ok(byName.SwordSteel.pbrMetallicRoughness.metallicRoughnessTexture, 'steel carries a roughness map');
  const gem = byName.SwordGem;
  const gemEmissive = gem.emissiveFactor ?? [0, 0, 0];
  assert.ok(gemEmissive[1] > 0.2 && gemEmissive[2] > 0.2, 'teal gems are emissive');
  assert.ok(gem.extensions?.KHR_materials_emissive_strength?.emissiveStrength > 1, 'gem emissive strength above 1');
  assert.ok((j.extensionsUsed ?? []).includes('KHR_materials_emissive_strength'));

  // Small embedded textures only (phone-safe): 256 px, PNG, inside the BIN chunk.
  assert.equal(j.images.length, 2);
  for (const img of j.images) {
    assert.equal(img.mimeType, 'image/png');
    const view = j.bufferViews[img.bufferView];
    const png = glb.bin.subarray(view.byteOffset, view.byteOffset + view.byteLength);
    assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a', 'PNG signature');
    const w = png.readUInt32BE(16), h = png.readUInt32BE(20);
    assert.ok(w <= 512 && h <= 512, `${img.name}: texture ${w}x${h} must be 512 or smaller`);
  }

  // Triangle budget and sword length from the real accessors.
  let tris = 0; let minY = Infinity, maxY = -Infinity;
  for (const p of j.meshes[0].primitives) {
    const idx = j.accessors[p.indices];
    assert.equal(p.mode, 4, 'triangles');
    tris += idx.count / 3;
    const pos = j.accessors[p.attributes.POSITION];
    assert.ok(pos.min && pos.max, 'POSITION has min/max');
    minY = Math.min(minY, pos.min[1]); maxY = Math.max(maxY, pos.max[1]);
    for (const [k, comps] of [['POSITION', 3], ['NORMAL', 3], ['TEXCOORD_0', 2]] as const) {
      const a = j.accessors[p.attributes[k]];
      assert.equal(a.count * comps * 4, j.bufferViews[a.bufferView].byteLength, `${k} accessor size`);
    }
  }
  assert.ok(tris <= 8000, `sword has ${tris} tris (phone budget under 8000)`);
  assert.ok(tris >= 1500, `sword has ${tris} tris (real detail, not a box)`);
  assert.ok(maxY - minY >= 1.30 && maxY - minY <= 1.50, `sword length ${(maxY - minY).toFixed(3)} m must be 1.3-1.5 m`);
  assert.equal(Math.round(tris), swordTriangleCount(), 'GLB matches the shared geometry builder');
  const glbSize = readFileSync(file).length;
  assert.ok(glbSize < 1024 * 1024, `GLB is ${(glbSize / 1024).toFixed(0)} KB (under 1 MB)`);
});

test('hero greatsword rig: five sword materials, attached to the right hand socket, with a GLB loader and fallback', () => {
  const rig = new HeroRig('mercenary', 0, null, { detail: 'high' });
  assert.equal(rig.weaponKind, 'vow');
  assert.equal(rig.weapon.parent, rig.sockets.handR, 'greatsword in the right-hand socket');
  assert.ok(rig.swordMats, 'sword materials set');
  const mats = rig.swordMats!;
  const used = new Set<any>();
  rig.weapon.traverse((o: any) => { if (o.isMesh) used.add(o.material); });
  for (const k of SWORD_MAT_KEYS) assert.ok(used.has(mats[k]), `sword primitive ${k} rendered`);
  // Five sword meshes in the weapon group (one per material), plus the optional gem glow sprite above the guard.
  const swordMeshes: any[] = [];
  rig.weapon.traverse((o: any) => { if (o.isMesh && o.name.startsWith('sword_')) swordMeshes.push(o); });
  assert.equal(swordMeshes.length, 5, 'five sword draw calls at most (one per material)');
  assert.equal(new Set(swordMeshes.map((m) => m.material)).size, 5, 'each sword material used once');
  for (const m of swordMeshes) { assert.ok(m.castShadow, `${m.name}: casts shadow`); }
  // Weapon-local bounds: 1.3-1.5 m long, pommel below the fist, blade rising above the guard.
  const v = new THREE.Vector3(); let minY = Infinity, maxY = -Infinity, maxRad = 0;
  const geo = swordGeometries();
  for (const k of SWORD_MAT_KEYS) {
    const p = geo[k].attributes.position;
    for (let i = 0; i < p.count; i++) { minY = Math.min(minY, p.getY(i)); maxY = Math.max(maxY, p.getY(i)); }
  }
  assert.ok(maxY - minY >= 1.30 && maxY - minY <= 1.50, `rig sword length ${(maxY - minY).toFixed(3)} m`);
  assert.ok(Math.abs(minY - HERO_SWORD.pommelBottomY) < 0.01, 'pommel bottom height');
  assert.ok(maxY > HERO_SWORD.guardTopY + 0.9, 'blade extends well above the guard');
  // Grip radius fits the fist: the wrapped grip stays slim (no thick club), pommel cap narrow.
  const grip = geo.grip.attributes.position;
  for (let i = 0; i < grip.count; i++) maxRad = Math.max(maxRad, Math.hypot(grip.getX(i), grip.getZ(i)));
  assert.ok(maxRad <= 0.031, `ribbed grip radius ${maxRad.toFixed(4)} m fits the closed fist (wrap radius 0.035)`);
  // The grip pole at weaponMount('vow').gripY lies on the wrapped grip span.
  const gripY = weaponMount('vow').gripY;
  assert.ok(gripY > HERO_SWORD.gripBottomY && gripY < HERO_SWORD.gripTopY, 'fist sits on the wrapped grip');
  assert.equal(gripY, HERO_SWORD.gripY);
  // Fallback materials are the same five PBR materials; the loader source uses GLTFLoader and the committed GLB path.
  const fb = getSwordFallbackMats();
  for (const k of SWORD_MAT_KEYS) {
    assert.equal(fb[k].metalness !== undefined, true);
    assert.equal(fb[k].roughness !== undefined, true);
  }
  assert.ok(fb.gem.emissiveIntensity > 1, 'fallback gem glows');
  const src = readFileSync(new URL('../src/entities/heroSword.ts', import.meta.url), 'utf8');
  assert.ok(/import\(['"]three\/addons\/loaders\/GLTFLoader\.js['"]\)/.test(src), 'GLTFLoader is imported lazily');
  assert.ok(src.includes("loader.loadAsync(HERO_SWORD_GLB_URL)"), 'the GLB is loaded with GLTFLoader.loadAsync');
  assert.ok(src.includes(HERO_SWORD_GLB_URL), 'GLB URL constant');
  assert.ok(src.includes("catch {") && src.includes('return null;'), 'load failure falls back to the built-in mesh');
  const rigSrc = readFileSync(new URL('../src/entities/rig.ts', import.meta.url), 'utf8');
  assert.ok(rigSrc.includes('loadHeroSwordGLB()'), 'rig swaps in the loaded GLB');
  assert.ok(rigSrc.includes('buildFallbackSwordMeshes()'), 'rig shows the fallback until the GLB arrives');
  void v; void mats;
  rig.dispose();
});
