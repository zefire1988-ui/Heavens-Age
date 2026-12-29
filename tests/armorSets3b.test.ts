// Armor batch 3b tests: the last two pictures of the batch 3 message (two heavy plate sets, levels 264 and 318).
// Checks the defs, the items, the drop sources (existing high-tier monsters in the band and existing bosses at or
// above the item level, no new monsters or bosses), the GLB budget and the rig and inventory equip paths.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';

// Minimal canvas stub for the generated hero maps.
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
import {
  ARMOR_SETS, ARMOR_SETS_B2, ARMOR_SETS_B3, ARMOR_SETS_B3B, ALL_ARMOR_SETS, ARMOR_BY_ID, ARMOR_MODELS_DIR, armorGlbPath,
  armorBandForLevel, armorDefense, armorPrice, rarityForArmorLevel, monsterArmorChance, bossArmorChance,
  armorDropsForMonsterLevel, armorDropsForBossLevel
} from '../shared/armorSets';
import { armorDropEntries, rollArmorDrop, isArmorDropBaseId } from '../server/armorLoot';
import {
  ARMOR_MAT_KEYS, ARMOR_MAT_NAMES, ARMOR_PIECES, ARMOR_PIECE_OFFSET, ARMOR_SOLE_Y, ARMOR_B3B_STYLES, armorTriangleCount, armorBounds, armorGeometries
} from '../src/entities/armorBuilder';
import { keyForArmorMaterial, armorPieceForNodeName } from '../src/entities/armorSets';
import { HeroRig } from '../src/entities/rig';
import { newSave } from '../src/systems/save';
import { equipFromInventory, unequipToInventory } from '../src/systems/inventory';
import { computeStats } from '../shared/formulas';
import { loadContent } from '../src/data';

const itemsRaw = JSON.parse(readFileSync('src/data/generated/items.json', 'utf8'));
const itemMap = new Map((itemsRaw.items as any[]).map((i) => [i.id, i]));
const monsters = JSON.parse(readFileSync('src/data/generated/monsters.json', 'utf8')).monsters;
const world = JSON.parse(readFileSync('src/data/generated/world.json', 'utf8'));
const B3A = [...ARMOR_SETS_B3];
const B3B_IDS = new Set(ARMOR_SETS_B3B.map((a) => a.id));

function parseGLB(file: string): { magic: string; version: number; length: number; json: any; bin: Buffer } {
  const buf = readFileSync(file);
  const magic = buf.toString('ascii', 0, 4), version = buf.readUInt32LE(4), length = buf.readUInt32LE(8);
  let off = 12; let json: any = null; let bin: Buffer = Buffer.alloc(0);
  while (off < buf.length) {
    const clen = buf.readUInt32LE(off), ctype = buf.readUInt32LE(off + 4);
    const data = buf.subarray(off + 8, off + 8 + clen);
    if (ctype === 0x4e4f534a) json = JSON.parse(data.toString('utf8'));
    else if (ctype === 0x004e4942) bin = data;
    off += 8 + clen;
  }
  return { magic, version, length, json, bin };
}

test('armor batch 3b: two unique sets in the batch 3 band with original names, levels 264 and 318 and no legendary', () => {
  assert.equal(ARMOR_SETS_B3B.length, 2, 'two armor sets in the second batch 3 message');
  assert.equal(ARMOR_SETS_B3.length, 16, 'batch 3a keeps its sixteen sets');
  assert.equal(ALL_ARMOR_SETS.length, 39, '39 armor sets in total (6 + 15 + 16 + 2)');
  assert.equal(ARMOR_BY_ID.size, 39);
  assert.deepEqual([...ARMOR_B3B_STYLES], ARMOR_SETS_B3B.map((a) => a.style), 'each new set has its own builder style');
  assert.equal(new Set(ALL_ARMOR_SETS.map((a) => a.id)).size, 39, 'unique ids across every batch');
  assert.equal(new Set(ALL_ARMOR_SETS.map((a) => a.name)).size, 39, 'unique names across every batch');
  assert.equal(new Set(ALL_ARMOR_SETS.map((a) => a.style)).size, 39, 'unique styles across every batch');
  const takenLevels = new Set(B3A.map((a) => a.level));
  const levels = ARMOR_SETS_B3B.map((a) => a.level);
  assert.equal(new Set(levels).size, 2, 'the two new sets use different levels');
  for (const a of ARMOR_SETS_B3B) {
    assert.ok(a.id.startsWith('arm_'), `${a.id} uses the arm_ item id`);
    assert.notEqual(a.rarity as string, 'legendary', `${a.id} must not be legendary`);
    assert.equal(a.rarity, rarityForArmorLevel(a.level), `${a.id}: rarity suits item level ${a.level}`);
    assert.ok(a.level >= 230 && a.level <= 350, `${a.id}: level in the batch 3 band 230-350`);
    assert.ok(!takenLevels.has(a.level), `${a.id}: level ${a.level} is not used by a batch 3a set`);
    assert.ok(a.name.length > 3 && a.desc.length > 20, `${a.id}: has a name and description`);
    assert.ok(!/death\s*knight|skycrash|warcraft|world of|blizzard|runescape|final fantasy/i.test(`${a.id} ${a.name} ${a.desc}`), `${a.id}: original name, no copied game title or character name`);
  }
  const byRarity = { common: ARMOR_SETS_B3B.filter((a) => a.rarity === 'common').length, uncommon: ARMOR_SETS_B3B.filter((a) => a.rarity === 'uncommon').length, rare: ARMOR_SETS_B3B.filter((a) => a.rarity === 'rare').length };
  assert.deepEqual(byRarity, { common: 1, uncommon: 0, rare: 1 }, 'one common and one rare set');
  for (const a of ARMOR_SETS_B3B) {
    assert.equal(armorBandForLevel(a.level)?.batch, 3, `${a.id}: in the batch 3 band`);
    assert.ok(armorDropsForMonsterLevel(a.level).some((x) => x.id === a.id), `${a.id}: monster candidate at its own item level`);
    assert.ok(armorDropsForBossLevel(a.level).some((x) => x.id === a.id), `${a.id}: boss candidate at its own item level`);
  }
  // The batch 3 band helpers keep batch 3a sets and now include the two new ones, and nothing from other batches.
  const batch3Ids = new Set([...ARMOR_SETS_B3, ...ARMOR_SETS_B3B].map((a) => a.id));
  for (let level = 230; level <= 350; level++) {
    assert.ok(armorDropsForMonsterLevel(level).every((a) => batch3Ids.has(a.id)), `monster level ${level}: only batch 3 sets`);
    assert.ok(armorDropsForBossLevel(level).every((a) => batch3Ids.has(a.id)), `boss level ${level}: only batch 3 sets`);
  }
  for (let level = 1; level <= 100; level++) assert.ok(armorDropsForMonsterLevel(level).every((a) => ARMOR_SETS.includes(a)), `batch 1 band ${level} keeps batch 1 sets`);
  for (let level = 130; level <= 200; level++) assert.ok(armorDropsForMonsterLevel(level).every((a) => ARMOR_SETS_B2.includes(a)), `batch 2 band ${level} keeps batch 2 sets`);
  assert.ok(armorDefense(318, 'rare') > armorDefense(264, 'common'), 'defense grows with level');
  assert.ok(armorPrice(318, 'rare') > armorPrice(264, 'common'), 'price grows with level');
});

test('batch 3b armor items exist in items.json as real chest armor with level-scaled defense and price', () => {
  for (const a of ARMOR_SETS_B3B) {
    const it: any = itemMap.get(a.id);
    assert.ok(it, `${a.id} is in items.json`);
    assert.equal(it.kind, 'armor');
    assert.equal(it.slot, 'chest');
    assert.equal(it.rarity, a.rarity);
    assert.equal(it.level, a.level);
    assert.equal(it.name, a.name);
    assert.equal(it.stack, false);
    assert.equal(it.stats.defense, armorDefense(a.level, a.rarity), `${a.id}: defense matches the level formula`);
    assert.equal(it.price, armorPrice(a.level, a.rarity), `${a.id}: price matches the level formula`);
    assert.ok(it.icon && it.glow === a.glow, `${a.id}: has an icon and glow colour`);
    assert.ok(String(it.desc).includes('Item level') && String(it.desc).includes('Drops from monsters and bosses'), `${a.id}: desc mentions item level and drops`);
    assert.ok(it.desc.startsWith(a.desc), `${a.id}: desc starts from the set description`);
  }
  assert.equal((itemsRaw.items as any[]).length, 494, 'items.json keeps 494 items (492 + 2 batch 3b armor sets)');
  // Every earlier armor item is still untouched.
  for (const a of [...ARMOR_SETS, ...ARMOR_SETS_B2, ...ARMOR_SETS_B3]) {
    const it: any = itemMap.get(a.id);
    assert.ok(it && it.stats.defense === armorDefense(a.level, a.rarity) && it.price === armorPrice(a.level, a.rarity), `${a.id}: earlier armor item unchanged`);
  }
  const legendary = (itemsRaw.items as any[]).filter((i) => i.rarity === 'legendary');
  assert.equal(legendary.length, 74, 'existing legendary items are unchanged (no new legendary item)');
  assert.ok(ALL_ARMOR_SETS.every((a) => !legendary.some((i: any) => i.id === a.id)), 'no armor set is in the legendary pool');
});

test('drops: each batch 3b set drops from existing high-tier monsters in its band and from an existing boss at or above its level', () => {
  // No new monsters or bosses: same 508 monsters and 33 bosses as batch 3a.
  assert.equal(monsters.length, 508, 'monsters stay at 508 (no new monsters added)');
  assert.equal(world.worldBosses.length, 33, 'world bosses stay at 33 (no new bosses added)');
  for (const a of ARMOR_SETS_B3B) {
    const monstersWith = monsters.filter((m: any) => m.drops.some((d: any) => d.baseId === a.id));
    assert.ok(monstersWith.length > 0, `${a.id} (level ${a.level}) has monster drop entries`);
    for (const m of monstersWith) {
      const d = m.drops.find((x: any) => x.baseId === a.id);
      assert.equal(armorBandForLevel(m.level)?.batch, 3, `${m.id} level ${m.level}: only batch 3 band monsters drop ${a.id}`);
      assert.ok(m.level >= 155 && m.level <= 350, `${m.id}: high-tier monster only`);
      assert.ok(a.level <= m.level + 6, `${m.id} level ${m.level} drops ${a.id} level ${a.level}: at most six levels above the monster`);
      assert.equal(d.rarity ?? a.rarity, a.rarity);
      assert.ok(Math.abs(d.chance - monsterArmorChance(m.level, a.rarity)) < 1e-9, `${m.id}: chance suits level ${m.level}`);
      assert.ok(d.chance > 0 && d.chance < 0.2, `${a.id}: monster chance stays a rare drop`);
    }
    const bossesWith = world.worldBosses.filter((b: any) => b.loot.some((l: any) => l.baseId === a.id));
    assert.ok(bossesWith.length > 0, `${a.id} has a boss loot entry`);
    for (const b of bossesWith) {
      const l = b.loot.find((x: any) => x.baseId === a.id);
      assert.ok(b.id.startsWith('wbx_'), `${b.id}: only the batch 3a high-tier bosses carry ${a.id}`);
      assert.equal(armorBandForLevel(b.level)?.batch, 3, `${b.id}: boss in the batch 3 band`);
      assert.ok(b.level >= a.level, `${b.id} level ${b.level}: at or above ${a.id} item level ${a.level}`);
      assert.ok(b.level <= a.level + 24, `${b.id} level ${b.level}: close to ${a.id} item level ${a.level}`);
      assert.ok(Math.abs(l.chance - bossArmorChance(b.level, a.rarity)) < 1e-9, `${b.id}: boss chance suits level ${b.level}`);
      assert.ok(l.chance > 0 && l.chance <= 0.5 && l.count === 1, `${b.id}: boss chance and count`);
    }
  }
  // No monster or boss outside the batch 3 band carries a batch 3b set, and 3b ids never leaked into other batches.
  for (const m of monsters) {
    if (armorBandForLevel(m.level)?.batch === 3) continue;
    assert.ok(m.drops.every((d: any) => !B3B_IDS.has(d.baseId)), `${m.id}: no batch 3b drop outside the band`);
  }
  for (const b of world.worldBosses) {
    if (armorBandForLevel(b.level)?.batch === 3) continue;
    assert.ok(b.loot.every((l: any) => !B3B_IDS.has(l.baseId)), `${b.id}: no batch 3b loot outside the band`);
  }
  // The server-side roll helper offers the new sets for their bands and still returns nothing outside them.
  for (const a of ARMOR_SETS_B3B) {
    assert.ok(armorDropEntries(a.level, 'monster').some((e) => e.baseId === a.id), `${a.id} in the level ${a.level} monster pool`);
    assert.ok(armorDropEntries(a.level, 'boss').some((e) => e.baseId === a.id), `${a.id} in the level ${a.level} boss pool`);
    assert.equal(isArmorDropBaseId(a.id), true);
  }
  assert.equal(armorDropEntries(229, 'monster').length, 0, 'no armor between the bands');
  assert.equal(armorDropEntries(351, 'boss').length, 0, 'no armor above 350');
  assert.equal(rollArmorDrop(229, 'monster', () => 0), null);
  // A lucky boss roll at level 328 (the boss that carries the level 318 set) can return it.
  const pool = armorDropEntries(328, 'boss');
  const idx = pool.findIndex((e) => e.baseId === 'arm_crimsonsigil_bulwark');
  assert.ok(idx >= 0, 'the level 328 boss pool contains the level 318 set');
  let i = 0;
  const lucky = rollArmorDrop(328, 'boss', () => (i++ < idx ? 0.99 : 0));
  assert.ok(lucky && lucky.baseId === 'arm_crimsonsigil_bulwark', 'a lucky boss roll returns the new set');
});

test('every batch 3b GLB is a valid glTF 2.0 binary within the phone budget, with the sole on the ground', () => {
  const matNames = Object.values(ARMOR_MAT_NAMES).sort();
  const trisAll: number[] = [];
  for (const def of ARMOR_SETS_B3B) {
    const rel = `public${armorGlbPath(def.id)}`;
    assert.ok(armorGlbPath(def.id).startsWith(`/${ARMOR_MODELS_DIR}/`), `${def.id}: path under public/models/armor/`);
    assert.ok(existsSync(rel), `${rel} is committed`);
    const buf = readFileSync(rel);
    const glb = parseGLB(rel);
    assert.equal(glb.magic, 'glTF', `${def.id}: magic`);
    assert.equal(glb.version, 2, `${def.id}: glTF 2.0`);
    assert.equal(glb.length, buf.length, `${def.id}: header length matches file size`);
    assert.ok(glb.bin.length > 0, `${def.id}: BIN chunk exists`);
    const j = glb.json;
    assert.equal(j.asset.version, '2.0');
    assert.equal(j.materials.length, 5, `${def.id}: five materials`);
    assert.deepEqual(j.materials.map((m: any) => m.name).sort(), matNames, `${def.id}: material names`);
    assert.ok(!j.images || j.images.length === 0, `${def.id}: no image textures`);
    const byName = Object.fromEntries(j.materials.map((m: any) => [m.name, m]));
    assert.ok(byName.ArmorGlow.emissiveFactor && byName.ArmorGlow.emissiveFactor.some((v: number) => v > 0.05), `${def.id}: glow/gems are emissive`);
    assert.ok((j.extensionsUsed ?? []).includes('KHR_materials_emissive_strength'));
    assert.equal(j.meshes.length, ARMOR_PIECES.length, `${def.id}: one mesh per armor piece`);
    assert.equal(j.nodes.length, ARMOR_PIECES.length + 1, `${def.id}: root plus 11 piece nodes`);
    const offsetOfMesh = new Map<number, number[]>();
    for (const child of j.nodes[0].children) {
      const node = j.nodes[child];
      const piece = armorPieceForNodeName(def.id, node.name);
      assert.ok(piece, `${def.id}: node ${node.name} names an armor piece`);
      assert.deepEqual(node.translation, ARMOR_PIECE_OFFSET[piece!], `${def.id}/${piece}: rest offset matches the rig`);
      offsetOfMesh.set(node.mesh, node.translation);
      for (const p of j.meshes[node.mesh].primitives) {
        assert.ok(matNames.includes(j.materials[p.material].name), `${def.id}/${piece}: uses a shared material`);
        assert.ok(p.attributes.POSITION !== undefined && p.attributes.NORMAL !== undefined && p.attributes.COLOR_0 !== undefined, `${def.id}/${piece}: positions, normals, vertex colours`);
        assert.equal(p.attributes.TEXCOORD_0, undefined, 'no UVs or textures needed');
      }
    }
    let tris = 0, minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity;
    for (let mi = 0; mi < j.meshes.length; mi++) {
      const off = offsetOfMesh.get(mi)!;
      for (const p of j.meshes[mi].primitives) {
        tris += j.accessors[p.indices].count / 3;
        const pos = j.accessors[p.attributes.POSITION];
        minY = Math.min(minY, pos.min[1] + off[1]); maxY = Math.max(maxY, pos.max[1] + off[1]);
        minX = Math.min(minX, pos.min[0] + off[0]); maxX = Math.max(maxX, pos.max[0] + off[0]);
      }
    }
    assert.ok(tris >= 6000 && tris <= 10000, `${def.id}: ${tris} tris in the batch 3 budget 6,000-10,000`);
    trisAll.push(tris);
    assert.equal(Math.round(tris), armorTriangleCount(def), `${def.id}: GLB triangle count matches the shared builder`);
    assert.ok(Math.abs(minY - (0.62 + ARMOR_SOLE_Y)) < 0.01, `${def.id}: boot sole at body y ${minY.toFixed(4)} (ground plane)`);
    assert.ok(maxY >= 2.4 && maxY <= 3.05, `${def.id}: armor top at ${maxY.toFixed(2)} m`);
    assert.ok(Math.abs(minX + maxX) < 0.3, `${def.id}: armor is centred on the body (${minX.toFixed(2)}..${maxX.toFixed(2)})`);
    assert.ok(statSync(rel).size < 512 * 1024, `${def.id}: GLB ${(statSync(rel).size / 1024).toFixed(0)} KB under 512 KB`);
    const b = armorBounds(def);
    assert.ok(Math.abs(b.min[1] - (0.62 + ARMOR_SOLE_Y)) < 0.01, `${def.id}: builder bounds agree on the sole`);
    const geos = armorGeometries(def);
    let primCount = 0;
    for (const piece of ARMOR_PIECES) primCount += Object.keys(geos[piece]).length;
    assert.equal(primCount, j.meshes.reduce((n: number, m: any) => n + m.primitives.length, 0), `${def.id}: GLB primitives match the in-memory fallback`);
  }
  console.log(`armor batch 3b GLBs: ${ARMOR_SETS_B3B.length} files, tris ${Math.min(...trisAll)}..${Math.max(...trisAll)}`);
});

test('rig: both batch 3b sets bind on the same body groups, keep face, hands and sword, and stand on the ground', async () => {
  const rig = new HeroRig('mercenary', 0, null, { detail: 'high' });
  const m = rig.mats;
  const coverMats = new Set<THREE.Material>([m.cloth, m.pants, m.matte, m.armor, m.gem, m.leather, m.fur, m.cape]);
  const direct = (g: THREE.Object3D, mat: THREE.Material): THREE.Mesh[] => g.children.filter((c) => (c as THREE.Mesh).isMesh && (c as THREE.Mesh).material === mat) as THREE.Mesh[];
  const headCore = (rig as any).headCoreGroup as THREE.Group;
  const face = direct(headCore, m.face);
  const hand = direct(rig.foreR, m.hand);
  assert.ok(face.length >= 1 && hand.length === 1, 'face and hand meshes exist');
  const torsoCloth = direct(rig.torso, m.cloth);
  const legPants = direct(rig.legL, m.pants);
  const weaponChildren = [...rig.weapon.children];
  const groupFor: Record<string, THREE.Object3D> = { body: rig.body, torso: rig.torso, head: rig.head, arm_l: rig.armL, arm_r: rig.armR, fore_l: rig.foreL, fore_r: rig.foreR, leg_l: rig.legL, leg_r: rig.legR, shin_l: rig.shinL, shin_r: rig.shinR };
  const v = new THREE.Vector3();
  for (const def of ARMOR_SETS_B3B) {
    rig.setEquippedArmor(def.id);
    assert.equal(rig.equippedArmorId, def.id);
    assert.ok(rig.armorEquipped());
    for (const c of rig.armorCover) assert.equal(c.mesh.visible, false, `${def.id}: class outfit mesh hidden`);
    for (const x of [...torsoCloth, ...legPants]) assert.equal(x.visible, false, `${def.id}: jacket and joggers hidden`);
    for (const x of face) assert.equal(x.visible, true, `${def.id}: face stays visible`);
    assert.equal(hand[0].visible, true, `${def.id}: hand stays visible`);
    for (const c of weaponChildren) assert.equal((c as any).visible, true, `${def.id}: greatsword stays visible`);
    assert.ok(hand[0].parent === rig.foreR, 'hand stays in the forearm group');
    const parts = new Set<string>();
    for (const mesh of rig.armorMeshes) {
      const piece = mesh.userData.armorPart as string;
      parts.add(piece);
      assert.equal(mesh.parent, groupFor[piece], `${def.id}: ${mesh.name} binds to the ${piece} group`);
      assert.ok(mesh.castShadow && mesh.receiveShadow);
      const mat = mesh.material as THREE.MeshStandardMaterial;
      assert.equal(mat.vertexColors, true, `${def.id}: ${mesh.name} uses vertex colours`);
      assert.ok(ARMOR_MAT_KEYS.includes(keyForArmorMaterial(mat.name) as any), `${def.id}: shared material key`);
    }
    assert.deepEqual([...parts].sort(), [...ARMOR_PIECES].sort(), `${def.id}: all 11 body pieces are mounted`);
    rig.root.updateMatrixWorld(true);
    let minY = Infinity, maxY = -Infinity;
    for (const mesh of rig.armorMeshes) {
      mesh.updateMatrixWorld(true);
      const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld); minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y); }
    }
    assert.ok(Math.abs(minY) <= 0.01, `${def.id}: armor sole rests on the ground at y ${minY.toFixed(4)}`);
    assert.ok(maxY > 2.4 && maxY < 3.2, `${def.id}: armor top at ${maxY.toFixed(2)} m in rig space`);
    rig.update(0.016, 0.5, { state: 'idle', move: 0, attack: -1, cast: -1, speed: 0 });
    rig.root.updateMatrixWorld(true);
    let idleMinY = Infinity;
    for (const mesh of rig.armorMeshes) {
      mesh.updateMatrixWorld(true);
      const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld); idleMinY = Math.min(idleMinY, v.y); }
    }
    assert.ok(idleMinY > -0.05 && idleMinY < 0.07, `${def.id}: idle pose keeps the armor at the ground line (${idleMinY.toFixed(3)})`);
  }
  rig.setEquippedArmor('arm_does_not_exist');
  assert.equal(rig.equippedArmorId, null, 'unknown id clears the equipped set');
  assert.equal(rig.armorMeshes.length, 0);
  assert.ok(rig.armorCover.every((c) => c.mesh.visible === c.visible), 'class outfit restored');
  for (const x of [...torsoCloth, ...legPants]) assert.equal(x.visible, true, 'jacket and joggers visible again');
  rig.dispose();
});

test('both batch 3b sets equip through the real inventory system into the chest slot and raise defense', async () => {
  const content = await loadContent();
  for (const a of ARMOR_SETS_B3B) {
    const save = newSave('Armor3bTester');
    save.lineId = 'mercenary';
    const before = computeStats(60, save.lineId, save.equipment, content.items, content.sets);
    const inst = { uid: `armor3b-test-${a.id}`, baseId: a.id, plus: 0, count: 1 };
    save.inventory.push(inst);
    const res = equipFromInventory(save, inst.uid, content.items);
    assert.equal(res.ok, true, `${a.id} equips into the chest slot`);
    assert.equal(save.equipment.chest?.baseId, a.id, 'equipped chest base id is the armor set item');
    assert.equal(res.swapped?.baseId, 'adv_armor', 'the old chest item moves to the bag');
    const after = computeStats(60, save.lineId, save.equipment, content.items, content.sets);
    assert.ok(after.defense > before.defense, `${a.id}: equipping raises defense (${before.defense} -> ${after.defense})`);
    assert.equal(unequipToInventory(save, 'chest').ok, true, 'armor unequips back to the bag');
    assert.ok(save.inventory.some((i) => i.baseId === a.id), 'armor returns to the bag');
  }
});
