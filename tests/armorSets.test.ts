// Armor batch 1 tests: six full-body armor sets (levels 1-100) as real chest armor items, monster and boss drops,
// server-side roll helper, valid GLB per set within the phone budget, and the rig swap that hides the skater outfit
// and binds the armor onto the same body groups (head, face, hair, hands, greatsword untouched, feet on the ground).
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
  ARMOR_SETS, ARMOR_BY_ID, ARMOR_MODELS_DIR, armorGlbPath, armorDefense, armorPrice, rarityForArmorLevel,
  monsterArmorChance, bossArmorChance, armorDropsForMonsterLevel, armorDropsForBossLevel, rollArmorDropChance
} from '../shared/armorSets';
import { armorDropEntries, rollArmorDrop, isArmorDropBaseId } from '../server/armorLoot';
import {
  ARMOR_MAT_KEYS, ARMOR_MAT_NAMES, ARMOR_PIECES, ARMOR_PIECE_OFFSET, ARMOR_SOLE_Y,
  armorTriangleCount, armorBounds, armorGeometries, armorFallbackMats
} from '../src/entities/armorBuilder';
import { keyForArmorMaterial, armorPieceForNodeName, loadArmorGLB, armorGLBLoaded, clearArmorCache } from '../src/entities/armorSets';
import { HeroRig } from '../src/entities/rig';
import { newSave } from '../src/systems/save';
import { equipFromInventory, unequipToInventory } from '../src/systems/inventory';
import { computeStats } from '../shared/formulas';
import { loadContent } from '../src/data';
import { SWORD_COLLECTION, LEGENDARY_SWORDS } from '../shared/swordCollection';

const itemsRaw = JSON.parse(readFileSync('src/data/generated/items.json', 'utf8'));
const monsters = JSON.parse(readFileSync('src/data/generated/monsters.json', 'utf8')).monsters;
const world = JSON.parse(readFileSync('src/data/generated/world.json', 'utf8'));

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

test('armor batch 1: six unique sets, levels 1-100, rarity spread, none legendary', () => {
  assert.equal(ARMOR_SETS.length, 6, 'six armor sets in batch 1');
  assert.equal(new Set(ARMOR_SETS.map((a) => a.id)).size, 6, 'unique ids');
  assert.equal(new Set(ARMOR_SETS.map((a) => a.name)).size, 6, 'unique names');
  assert.equal(ARMOR_BY_ID.size, 39); // batch 1 (6) + batch 2 (15) + batch 3 (16 + 2)
  for (const a of ARMOR_SETS) {
    assert.ok(a.id.startsWith('arm_'), `${a.id} uses the arm_ item id`);
    assert.notEqual(a.rarity as string, 'legendary', `${a.id} must not be legendary`);
    assert.equal(a.rarity, rarityForArmorLevel(a.level), `${a.id}: rarity suits item level ${a.level}`);
    assert.ok(Number.isInteger(a.level) && a.level >= 1 && a.level <= 100, `${a.id}: level in 1..100`);
    assert.ok(a.name.length > 3 && a.desc.length > 20, `${a.id}: has a name and description`);
  }
  const byRarity = { common: ARMOR_SETS.filter((a) => a.rarity === 'common').length, uncommon: ARMOR_SETS.filter((a) => a.rarity === 'uncommon').length, rare: ARMOR_SETS.filter((a) => a.rarity === 'rare').length };
  assert.deepEqual(byRarity, { common: 2, uncommon: 2, rare: 2 }, 'rarity spread: 2 common, 2 uncommon, 2 rare');
  const levels = ARMOR_SETS.map((a) => a.level);
  assert.equal(Math.min(...levels), 1, 'lowest item level is 1');
  assert.equal(Math.max(...levels), 100, 'highest item level is 100');
  for (let level = 1; level <= 100; level++) {
    assert.ok(armorDropsForMonsterLevel(level).length > 0, `monster level ${level} has an armor drop candidate`);
    assert.ok(armorDropsForBossLevel(level).length > 0, `boss level ${level} has an armor drop candidate`);
  }
  assert.equal(armorDropsForMonsterLevel(0).length, 0, 'no armor from level 0 monsters');
  assert.equal(armorDropsForMonsterLevel(101).length, 0, 'batch 1 armor stops at monster level 100');
  // Defense and price scale with item level and rarity.
  assert.ok(armorDefense(50, 'common') > armorDefense(20, 'common'), 'defense grows with level');
  assert.ok(armorDefense(50, 'rare') > armorDefense(50, 'common'), 'rare armor has more defense at the same level');
  assert.ok(armorPrice(50, 'common') > armorPrice(20, 'common'), 'price grows with level');
  assert.ok(armorPrice(50, 'rare') > armorPrice(50, 'common'), 'rare armor costs more at the same level');
  assert.ok(monsterArmorChance(50, 'rare') < monsterArmorChance(50, 'common'), 'rare drops are rarer from monsters');
  assert.ok(bossArmorChance(50, 'common') > monsterArmorChance(50, 'common'), 'boss chance beats monster chance');
  // The sword collection and its exactly 3 legendary weapons are untouched.
  assert.equal(SWORD_COLLECTION.length, 34, '34 swords stay');
  assert.equal(LEGENDARY_SWORDS.length, 3, 'still exactly 3 legendary swords');
});

test('armor items exist in items.json as real chest armor with level-scaled defense and price', () => {
  const itemMap = new Map((itemsRaw.items as any[]).map((i) => [i.id, i]));
  for (const a of ARMOR_SETS) {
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
    assert.ok(it.price > 0, `${a.id}: has a price`);
    assert.ok(it.icon && it.glow !== undefined, `${a.id}: has an icon and glow colour`);
    assert.ok(String(it.desc).includes('Item level') && String(it.desc).includes('Drops from monsters and bosses'), `${a.id}: desc mentions item level and drops`);
  }
  assert.equal((itemsRaw.items as any[]).length, 494, 'items.json keeps 494 items (420 + 34 swords + 1 axe + 6 batch 1, 15 batch 2 and 18 batch 3 armor sets)');
  const legendary = (itemsRaw.items as any[]).filter((i) => i.rarity === 'legendary');
  assert.equal(legendary.length, 74, 'existing legendary items are unchanged (no armor set is legendary)');
  assert.ok(ARMOR_SETS.every((a) => !legendary.some((i: any) => i.id === a.id)), 'no armor set is in the legendary pool');
  assert.ok(itemMap.has('adv_armor') && itemMap.has('reg_mercenary_t0_v0_chest'), 'old armor items stay in the table');
});

test('drop tables: armor drops from every monster level 1-100 and from bosses in that band, level-appropriate chances', () => {
  const armorIds = new Set(ARMOR_SETS.map((a) => a.id));
  const monsterDrops = new Map<string, { count: number; minLevel: number; maxLevel: number }>();
  let monstersWithArmor = 0;
  for (const m of monsters) {
    const hits = m.drops.filter((d: any) => armorIds.has(d.baseId));
    if (hits.length > 0) monstersWithArmor++;
    for (const d of hits) {
      const def = ARMOR_BY_ID.get(d.baseId)!;
      assert.ok(m.level >= 1 && m.level <= 100, `${m.id}: armor drops only from level 1-100 monsters`);
      // Same rule as the swords: the set suits the monster's rarity band and is at most six levels above the monster.
      // When a band has no set that low yet (uncommon starts at 46, rare at 82) monsters at the start of the band
      // fall back to the band's lowest set, exactly like the sword helper does.
      const bandFloor = Math.min(...ARMOR_SETS.filter((a) => a.rarity === rarityForArmorLevel(m.level)).map((a) => a.level));
      assert.ok(def.level <= Math.max(m.level + 6, bandFloor), `${m.id} level ${m.level} drops ${def.id} item level ${def.level} too high`);
      assert.equal(def.rarity, rarityForArmorLevel(m.level), `${m.id}: drop rarity suits the monster's band`);
      assert.ok(Math.abs(d.chance - monsterArmorChance(m.level, def.rarity)) < 1e-9, `${m.id}: chance suits level ${m.level}`);
      assert.ok(d.chance > 0 && d.chance < 0.2, `${d.baseId} monster chance ${d.chance} is a rare drop`);
      const cur = monsterDrops.get(d.baseId) ?? { count: 0, minLevel: Infinity, maxLevel: -Infinity };
      cur.count++; cur.minLevel = Math.min(cur.minLevel, m.level); cur.maxLevel = Math.max(cur.maxLevel, m.level);
      monsterDrops.set(d.baseId, cur);
    }
  }
  const lowMonsters = monsters.filter((m: any) => m.level >= 1 && m.level <= 100);
  assert.equal(monstersWithArmor, lowMonsters.length, 'every monster level 1-100 has at least one armor drop entry');
  assert.ok(monsters.filter((m: any) => m.level > 100).every((m: any) => m.drops.every((d: any) => !armorIds.has(d.baseId))), 'monsters above level 100 do not drop batch 1 armor');
  for (const a of ARMOR_SETS) {
    assert.ok(monsterDrops.has(a.id), `${a.id} has a monster drop entry`);
    const bandStart = a.rarity === 'common' ? 1 : a.rarity === 'uncommon' ? 31 : 61;
    assert.ok(monsterDrops.get(a.id)!.minLevel >= Math.min(a.level - 6, bandStart), `${a.id}: no monster far below its item level drops it`);
    assert.ok(monsterDrops.get(a.id)!.maxLevel >= a.level, `${a.id}: drops from monsters at or above its item level`);
  }

  const bossDrops = new Map<string, number>();
  for (const b of world.worldBosses) {
    for (const l of b.loot) {
      if (!armorIds.has(l.baseId)) continue;
      const def = ARMOR_BY_ID.get(l.baseId)!;
      assert.ok(b.level >= 1 && b.level <= 100, `${b.id}: batch 1 armor only from bosses level 1-100`);
      assert.ok(def.level <= b.level, `${b.id} level ${b.level} drops ${def.id} item level ${def.level} too high`);
      assert.ok(Math.abs(l.chance - bossArmorChance(b.level, def.rarity)) < 1e-9, `${b.id}: boss chance suits level ${b.level}`);
      assert.ok(l.chance > 0 && l.chance <= 0.5, `${l.baseId} boss chance ${l.chance} is sensible`);
      assert.equal(l.count, 1);
      bossDrops.set(l.baseId, (bossDrops.get(l.baseId) ?? 0) + 1);
    }
  }
  for (const a of ARMOR_SETS) assert.ok(bossDrops.has(a.id), `${a.id} has a boss loot entry`);
  for (const a of ARMOR_SETS) {
    const minLv = monsterDrops.get(a.id)?.minLevel ?? 1;
    assert.ok(bossArmorChance(minLv, a.rarity) > monsterArmorChance(minLv, a.rarity), `${a.id}: boss chance beats monster chance`);
  }
  // Bosses in the 1-100 band carry the higher rarities; every boss in the band has at least one armor entry.
  const bandBosses = world.worldBosses.filter((b: any) => b.level >= 1 && b.level <= 100);
  for (const b of bandBosses) assert.ok(b.loot.some((l: any) => armorIds.has(l.baseId)), `${b.id} level ${b.level} drops an armor set`);
  const bossRarities = new Set([...bossDrops.keys()].map((id) => ARMOR_BY_ID.get(id)!.rarity));
  assert.ok(bossRarities.has('rare') && bossRarities.has('uncommon') && bossRarities.has('common'), 'bosses in the band cover all three armor rarities');
});

test('server-side armor roll helper: deterministic odds, eligible sets only, no legendaries', () => {
  const low = armorDropEntries(5, 'monster');
  assert.ok(low.length > 0 && low.every((e) => e.rarity === 'common' && ARMOR_BY_ID.has(e.baseId)), 'level 5 monsters roll common armor');
  assert.ok(low.every((e) => ARMOR_BY_ID.get(e.baseId)!.level <= 11), 'only sets within six levels of the monster');
  assert.equal(rollArmorDrop(5, 'monster', () => 0.99), null, 'a high roll drops no armor');
  const hit = rollArmorDrop(5, 'monster', () => 0);
  assert.ok(hit && ARMOR_BY_ID.get(hit.baseId)!.level <= 11, 'a zero roll drops an eligible low-level set');
  const boss = armorDropEntries(100, 'boss');
  assert.ok(boss.some((e) => e.baseId === 'arm_thornwarden'), 'level 100 bosses roll the level 100 set');
  assert.ok(boss.every((e) => e.chance > 0 && e.chance <= 0.5), 'server-side boss rates are bounded');
  assert.ok(boss.every((e) => e.rarity !== ('legendary' as any)), 'no legendary armor exists');
  assert.equal(rollArmorDrop(0, 'monster', () => 0), null, 'invalid level drops nothing');
  assert.equal(rollArmorDrop(101, 'monster', () => 0), null, 'batch 1 armor does not roll above level 100');
  // Deterministic roll over the boss table: find the index of the target entry and make only that roll succeed.
  const idx = boss.findIndex((e) => e.baseId === 'arm_thornwarden');
  let i = 0;
  const rng = () => (i++ < idx ? 0.99 : 0);
  const legRoll = rollArmorDrop(100, 'boss', rng);
  assert.ok(legRoll && legRoll.baseId === 'arm_thornwarden', 'a lucky boss roll returns the level 100 set');
  assert.equal(isArmorDropBaseId('arm_violet_aegis'), true);
  assert.equal(isArmorDropBaseId('arm_nope'), false);
  assert.equal(rollArmorDropChance(50, 'rare', 'monster', () => 0), true);
  assert.equal(rollArmorDropChance(50, 'rare', 'monster', () => 0.5), false);
});

test('every armor GLB is a valid glTF 2.0 binary within the phone budget, with the sole on the ground', () => {
  const matNames = Object.values(ARMOR_MAT_NAMES).sort();
  for (const def of ARMOR_SETS) {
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
    assert.equal(j.buffers.length, 1);
    assert.equal(j.buffers[0].byteLength, glb.bin.length);
    assert.ok(!j.images || j.images.length === 0, `${def.id}: no image textures (vertex colours + PBR factors)`);
    assert.ok((j.extensionsUsed ?? []).includes('KHR_materials_emissive_strength'));
    // Five shared PBR materials: cloth, accent cloth, metal, trim and emissive glow.
    assert.equal(j.materials.length, 5, `${def.id}: five materials`);
    assert.deepEqual(j.materials.map((m: any) => m.name).sort(), matNames, `${def.id}: material names`);
    const byName = Object.fromEntries(j.materials.map((m: any) => [m.name, m]));
    for (const name of matNames) {
      const m = byName[name];
      const pbr = m.pbrMetallicRoughness;
      assert.ok(pbr && typeof pbr.metallicFactor === 'number' && typeof pbr.roughnessFactor === 'number', `${def.id}: ${name} is PBR`);
      assert.ok(Array.isArray(pbr.baseColorFactor) && pbr.baseColorFactor.length === 4, `${def.id}: ${name} base colour`);
    }
    assert.equal(byName.ArmorCloth.doubleSided, true, 'cloth is double sided (open robes and skirts)');
    assert.equal(byName.ArmorAccent.doubleSided, true, 'accent cloth is double sided');
    assert.equal(byName.ArmorGlow.doubleSided, true, 'glow planes are double sided');
    assert.ok(byName.ArmorGlow.emissiveFactor && byName.ArmorGlow.emissiveFactor.some((v: number) => v > 0.05), `${def.id}: glow/gems are emissive`);
    const strength = byName.ArmorGlow.extensions?.KHR_materials_emissive_strength?.emissiveStrength;
    assert.ok(strength !== undefined && strength >= 1 && strength <= 2, `${def.id}: glow strength ${strength} stays cheap`);
    assert.ok(byName.ArmorMetal.pbrMetallicRoughness.metallicFactor > 0.5, 'metal is metallic');
    assert.ok(byName.ArmorTrim.pbrMetallicRoughness.metallicFactor > 0.8, 'trim is metallic');
    // Node layout: root + one node per armor piece at the hero rig rest offset.
    assert.equal(j.meshes.length, ARMOR_PIECES.length, `${def.id}: one mesh per armor piece`);
    assert.equal(j.nodes.length, ARMOR_PIECES.length + 1, `${def.id}: root plus 11 piece nodes`);
    const root = j.nodes[0];
    assert.equal(root.mesh, undefined, 'root is a pivot only');
    assert.equal(root.children.length, ARMOR_PIECES.length, 'root lists every piece node');
    const pieceOfMesh = new Map<number, string>();
    const offsetOfMesh = new Map<number, number[]>();
    for (const child of root.children) {
      const node = j.nodes[child];
      const piece = armorPieceForNodeName(def.id, node.name);
      assert.ok(piece, `${def.id}: node ${node.name} names an armor piece`);
      assert.deepEqual(node.translation, ARMOR_PIECE_OFFSET[piece!], `${def.id}/${piece}: rest offset matches the rig`);
      const mesh = j.meshes[node.mesh];
      assert.equal(mesh.name, `armor_${def.id}_${piece}`);
      assert.ok(mesh.primitives.length >= 2 && mesh.primitives.length <= 5, `${def.id}/${piece}: primitives per piece ${mesh.primitives.length}`);
      assert.equal(new Set(mesh.primitives.map((p: any) => p.material)).size, mesh.primitives.length, `${def.id}/${piece}: one draw per material`);
      for (const p of mesh.primitives) {
        const mn = j.materials[p.material];
        assert.ok(matNames.includes(mn.name), `${def.id}/${piece}: uses a shared material`);
        assert.equal(p.mode, 4, 'triangles');
        assert.equal(p.attributes.POSITION !== undefined, true);
        assert.equal(p.attributes.NORMAL !== undefined, true);
        assert.equal(p.attributes.COLOR_0 !== undefined, true, `${def.id}/${piece}: vertex colours`);
        assert.equal(p.attributes.TEXCOORD_0, undefined, 'no UVs or textures needed');
        for (const [k, comps] of [['POSITION', 3], ['NORMAL', 3], ['COLOR_0', 3]] as const) {
          const acc = j.accessors[p.attributes[k]];
          assert.equal(acc.componentType, 5126, `${k} float`);
          assert.equal(acc.count * comps * 4, j.bufferViews[acc.bufferView].byteLength, `${def.id}/${piece}: ${k} accessor size`);
        }
        const idxAcc = j.accessors[p.indices];
        assert.equal(idxAcc.componentType, 5123, '16-bit indices keep the file small');
        assert.ok(idxAcc.count % 3 === 0);
        const posAcc = j.accessors[p.attributes.POSITION];
        assert.ok(posAcc.min && posAcc.max, 'POSITION min/max');
      }
      pieceOfMesh.set(node.mesh, piece!);
      offsetOfMesh.set(node.mesh, node.translation);
    }
    // Budget, bounds and triangle count across the whole set.
    let tris = 0, minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity;
    for (const mesh of j.meshes) {
      const off = offsetOfMesh.get(j.meshes.indexOf(mesh))!;
      for (const p of mesh.primitives) {
        tris += j.accessors[p.indices].count / 3;
        const pos = j.accessors[p.attributes.POSITION];
        minY = Math.min(minY, pos.min[1] + off[1]); maxY = Math.max(maxY, pos.max[1] + off[1]);
        minX = Math.min(minX, pos.min[0] + off[0]); maxX = Math.max(maxX, pos.max[0] + off[0]);
      }
    }
    assert.ok(tris >= 4000 && tris <= 10500, `${def.id}: ${tris} tris in the 4,000-10,500 budget`);
    assert.equal(Math.round(tris), armorTriangleCount(def), `${def.id}: GLB triangle count matches the shared builder`);
    assert.ok(Math.abs(minY - (0.62 + ARMOR_SOLE_Y)) < 0.01, `${def.id}: boot sole at body y ${minY.toFixed(4)} (ground plane)`);
    assert.ok(maxY >= 2.4 && maxY <= 3.0, `${def.id}: armor top at ${maxY.toFixed(2)} m`);
    assert.ok(Math.abs(minX + maxX) < 0.12, `${def.id}: armor is centred on the body (${minX.toFixed(2)}..${maxX.toFixed(2)})`);
    assert.ok(statSync(rel).size < 512 * 1024, `${def.id}: GLB ${(statSync(rel).size / 1024).toFixed(0)} KB under 512 KB`);
    const b = armorBounds(def);
    assert.ok(Math.abs(b.min[1] - (0.62 + ARMOR_SOLE_Y)) < 0.01, `${def.id}: builder bounds agree on the sole`);
  }
  console.log(`armor GLBs: ${ARMOR_SETS.length} files, tris ${Math.min(...ARMOR_SETS.map(armorTriangleCount))}..${Math.max(...ARMOR_SETS.map(armorTriangleCount))}`);
});

test('rig: equipping an armor set hides the skater outfit, binds armor to the body groups and keeps head, hands and sword', async () => {
  const rig = new HeroRig('mercenary', 0, null, { detail: 'high' });
  const m = rig.mats;
  const coverMats = new Set<THREE.Material>([m.cloth, m.pants, m.matte, m.armor, m.gem, m.leather, m.fur, m.cape]);
  const direct = (g: THREE.Object3D, mat: THREE.Material): THREE.Mesh[] => g.children.filter((c) => (c as THREE.Mesh).isMesh && (c as THREE.Mesh).material === mat) as THREE.Mesh[];
  const torsoCloth = direct(rig.torso, m.cloth);
  const legPants = direct(rig.legL, m.pants);
  const armCloth = direct(rig.armR, m.cloth);
  const shinShoe = direct(rig.shinL, m.matte);
  assert.ok(torsoCloth.length > 0 && torsoCloth.every((x) => x.visible), 'jacket cloth is visible before equipping');
  assert.ok(legPants.length > 0 && legPants.every((x) => x.visible), 'joggers are visible before equipping');
  assert.ok(armCloth.length > 0 && shinShoe.length > 0, 'sleeve and sneaker meshes exist');
  // Kept pieces: face, hair root, hands and the hero greatsword.
  const headCore = (rig as any).headCoreGroup as THREE.Group;
  assert.ok(headCore && headCore.parent === rig.head, 'head core group sits on the head');
  const face = direct(headCore, m.face);
  const hands = direct(rig.foreR, m.hand);
  assert.ok(face.length >= 1 && face.every((x) => x.visible), 'face mesh exists');
  assert.ok(hands.length === 1 && hands[0].visible, 'hand mesh exists');
  const keptBefore = { face: face[0], hand: hands[0], weapon: rig.weapon };
  const visibleMeshesBefore = rig.armorCover.filter((c) => c.mesh.visible).length;
  assert.ok(rig.armorCover.length >= 6, `class outfit meshes are tracked for hiding (${rig.armorCover.length})`);

  const def = ARMOR_BY_ID.get('arm_violet_aegis')!;
  rig.setEquippedArmor(def.id);
  assert.equal(rig.equippedArmorId, def.id);
  assert.ok(rig.armorEquipped());
  assert.equal(rig.armorCover.filter((c) => c.mesh.visible).length, 0, 'every tracked class-outfit mesh is hidden');
  for (const x of [...torsoCloth, ...legPants, ...armCloth, ...shinShoe]) assert.equal(x.visible, false, 'jacket, joggers, sleeve and sneakers are hidden');
  // No visible cloth/armor/leather/cape mesh remains on the covered groups (except the kept forearm sleeve and hands).
  for (const g of [rig.body, rig.torso, rig.armL, rig.armR, rig.legL, rig.legR, rig.shinL, rig.shinR, rig.head, rig.cape]) {
    for (const c of g.children) {
      const mesh = c as THREE.Mesh;
      if (mesh.isMesh && coverMats.has(mesh.material as THREE.Material)) assert.equal(mesh.visible, false, 'hidden outfit mesh');
    }
  }
  for (const c of headCore.children) {
    const mesh = c as THREE.Mesh;
    if (mesh.isMesh && (mesh.material === m.armor || mesh.material === m.gem)) assert.equal(mesh.visible, false, 'class circlet hidden');
  }
  // Kept look: head, face, hair, hands, underside skin and the greatsword stay visible and untouched.
  for (const mesh of face) assert.equal(mesh.visible, true, 'face stays visible');
  assert.equal(keptBefore.hand.visible, true, 'hand stays visible');
  assert.equal(keptBefore.weapon.visible, true, 'greatsword group stays visible');
  for (const c of rig.weapon.children) assert.equal((c as any).visible, true, 'greatsword mesh stays visible');
  assert.equal(rig.head.visible, true, 'head group stays visible');
  assert.ok(rig.torso.children.some((c) => (c as THREE.Mesh).isMesh && (c as THREE.Mesh).material === m.skin && (c as any).visible), 'under-body skin stays visible');
  const handsAfter = direct(rig.foreR, m.hand);
  assert.equal(handsAfter[0], keptBefore.hand, 'hand mesh is the same mesh, not a replacement');
  const faceAfter = direct(headCore, m.face);
  assert.deepEqual(faceAfter, face, 'face meshes are the same meshes, not replacements');

  // Armor meshes: one per (piece, material), attached to the matching rig group.
  assert.ok(rig.armorMeshes.length >= 30 && rig.armorMeshes.length <= 55, `${rig.armorMeshes.length} armor meshes`);
  const groupFor: Record<string, THREE.Object3D> = { body: rig.body, torso: rig.torso, head: rig.head, arm_l: rig.armL, arm_r: rig.armR, fore_l: rig.foreL, fore_r: rig.foreR, leg_l: rig.legL, leg_r: rig.legR, shin_l: rig.shinL, shin_r: rig.shinR };
  const parts = new Set<string>();
  for (const mesh of rig.armorMeshes) {
    const piece = mesh.userData.armorPart as string;
    parts.add(piece);
    assert.equal(mesh.parent, groupFor[piece], `${mesh.name} binds to the ${piece} group`);
    assert.ok(mesh.castShadow && mesh.receiveShadow, `${mesh.name} casts and receives shadow`);
    const mat = mesh.material as THREE.MeshStandardMaterial;
    assert.equal(mat.vertexColors, true, `${mesh.name}: vertex colours`);
    assert.ok(ARMOR_MAT_KEYS.includes(keyForArmorMaterial(mat.name) as any), `${mesh.name}: material maps to a shared key`);
  }
  assert.deepEqual([...parts].sort(), [...ARMOR_PIECES].sort(), 'all 11 body pieces are mounted');

  // Rest pose: the boots stand on the ground (root space y = 0 is the sole plane) and armor is centred.
  rig.root.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  let minY = Infinity, maxY = -Infinity;
  for (const mesh of rig.armorMeshes) {
    mesh.updateMatrixWorld(true);
    const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld); minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y); }
  }
  assert.ok(Math.abs(minY) <= 0.01, `armor sole rests on the ground at y ${minY.toFixed(4)}`);
  assert.ok(maxY > 2.4 && maxY < 3.1, `armor top at ${maxY.toFixed(2)} m in rig space`);
  // Walking/attacking keeps the feet on the ground: the idle pose never pushes the armor below the ground plane.
  rig.update(0.016, 0.5, { state: 'idle', move: 0, attack: -1, cast: -1, speed: 0 });
  rig.root.updateMatrixWorld(true);
  let idleMinY = Infinity;
  for (const mesh of rig.armorMeshes) {
    mesh.updateMatrixWorld(true);
    const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld); idleMinY = Math.min(idleMinY, v.y); }
  }
  assert.ok(idleMinY > -0.04 && idleMinY < 0.06, `idle pose keeps the armor at the ground line (${idleMinY.toFixed(3)})`);
  // The armor moves with the skeleton: the shin armor follows the shin group's knee rotation.
  const shinMesh = rig.armorMeshes.find((x) => x.userData.armorPart === 'shin_l')!;
  assert.equal(shinMesh.parent, rig.shinL);
  rig.legL.rotation.x = 0.7; rig.shinL.rotation.x = -1.1;
  rig.root.updateMatrixWorld(true);
  shinMesh.updateMatrixWorld(true);
  pos0: {
    const pos = shinMesh.geometry.attributes.position as THREE.BufferAttribute;
    let moved = 0;
    for (let i = 0; i < pos.count; i += 17) { v.fromBufferAttribute(pos, i).applyMatrix4(shinMesh.matrixWorld); moved = Math.max(moved, Math.abs(v.z)); }
    assert.ok(moved > 0.02, 'shin armor follows the bent knee (moves with the leg group)');
  }

  // Swapping sets removes the old armor meshes cleanly (no duplicates or orphans).
  rig.setEquippedArmor('arm_thornwarden');
  assert.equal(rig.equippedArmorId, 'arm_thornwarden');
  assert.equal(rig.root.getObjectsByProperty('userData', {}).length >= 0, true);
  let armorNodeCount = 0;
  rig.root.traverse((o: any) => { if (o.isMesh && String(o.name).startsWith('armor_') && o.userData.armorPart) { if (o.parent === rig.body || o.parent === rig.torso || o.parent === rig.head || [rig.armL, rig.armR, rig.foreL, rig.foreR, rig.legL, rig.legR, rig.shinL, rig.shinR].includes(o.parent)) armorNodeCount++; } });
  assert.equal(armorNodeCount, rig.armorMeshes.length, 'only the current set is mounted');
  assert.ok(rig.armorMeshes.every((x) => x.userData.armorPart && x.parent), 'every armor mesh has a parent');
  // Unknown id behaves like unequip.
  rig.setEquippedArmor('arm_does_not_exist');
  assert.equal(rig.equippedArmorId, null, 'unknown armor id clears the equipped set');
  assert.equal(rig.armorMeshes.length, 0, 'no armor meshes left');
  assert.equal(rig.armorCover.filter((c) => c.mesh.visible).length, visibleMeshesBefore, 'class outfit restored');
  for (const x of [...torsoCloth, ...legPants, ...armCloth, ...shinShoe]) assert.equal(x.visible, true, 'jacket, joggers and sneakers visible again');
  assert.equal(keptBefore.face.visible, true, 'face still visible');

  // In Node (no window/fetch) the GLB load resolves null and the in-memory fallback stays.
  assert.equal(await loadArmorGLB(def), null, 'no fetch: load resolves null');
  assert.equal(armorGLBLoaded(def.id), false, 'nothing cached from a failed load');
  clearArmorCache();
  rig.setEquippedArmor(def.id);
  assert.ok(rig.armorEquipped(), 'fallback armor stays after the failed GLB load');

  // Fallback materials are PBR with vertex colours; the glow material is emissive.
  const mats = armorFallbackMats(def);
  for (const key of ARMOR_MAT_KEYS) {
    assert.equal(mats[key].vertexColors, true, `${key}: vertex colours`);
    assert.ok(mats[key].metalness >= 0 && mats[key].roughness >= 0 && mats[key].roughness <= 1, `${key}: PBR factors`);
  }
  assert.ok(mats.glow.emissiveIntensity > 1 && mats.glow.emissive.getHex() !== 0, 'glow material is emissive');
  assert.equal(mats.cloth.side, THREE.DoubleSide, 'cloth fallback is double sided');
  for (const key of ARMOR_MAT_KEYS) assert.equal(keyForArmorMaterial(ARMOR_MAT_NAMES[key]), key);
  assert.equal(keyForArmorMaterial(`ArmorGlow_${def.id}`), 'glow');
  assert.equal(keyForArmorMaterial('SwordBlade'), null);
  assert.equal(armorPieceForNodeName(def.id, `armor_${def.id}_shin_r`), 'shin_r');
  assert.equal(armorPieceForNodeName(def.id, 'armor_other_shin_r'), null);
  assert.equal(armorPieceForNodeName(def.id, `armor_${def.id}_tail`), null);

  // Source checks: lazy GLTFLoader, cached per set, fallback on failure, game wiring.
  const src = readFileSync('src/entities/armorSets.ts', 'utf8');
  assert.ok(/import\(['"]three\/addons\/loaders\/GLTFLoader\.js['"]\)/.test(src), 'GLTFLoader imported lazily');
  assert.ok(src.includes('loader.loadAsync(armorGlbPath(def.id))'), 'loads the per-set GLB path');
  assert.ok(src.includes('partCache.set(def.id, parts)'), 'loaded GLBs are cached per set');
  assert.ok(src.includes('catch {') && src.includes('return null;'), 'load failure falls back to the built-in meshes');
  const rigSrc = readFileSync('src/entities/rig.ts', 'utf8');
  assert.ok(rigSrc.includes('loadArmorGLB(def)') && rigSrc.includes('armorFallbackParts(def)'), 'rig shows fallback parts, then the loaded GLB');
  assert.ok(rigSrc.includes('setEquippedArmor(armorId: string | null)'), 'rig exposes the armor swap');
  const game = readFileSync('src/core/game.ts', 'utf8');
  assert.ok(game.includes('ARMOR_BY_ID') && game.includes('applyEquippedArmor'), 'game applies the equipped armor set');
  assert.ok(game.includes('rig.setEquippedArmor(this.equippedArmorId())'), 'rig gets the equipped armor on rebuild');
  assert.ok(game.includes('this.applyEquippedArmor();'), 'equip and unequip refresh the armor look');
  // Fallback mesh counts match the GLB primitives (one mesh per piece + material).
  const geos = armorGeometries(def);
  let primCount = 0;
  for (const piece of ARMOR_PIECES) primCount += Object.keys(geos[piece]).length;
  assert.equal(primCount, 42, 'violet aegis has 42 primitives in both the GLB and the fallback');
  rig.dispose();
});

test('armor equips through the real inventory system into the chest slot and raises defense', async () => {
  const content = await loadContent();
  const save = newSave('ArmorTester');
  save.lineId = 'mercenary';
  const before = computeStats(30, save.lineId, save.equipment, content.items, content.sets);
  const inst = { uid: 'armor-test-1', baseId: 'arm_violet_aegis', plus: 0, count: 1 };
  save.inventory.push(inst);
  const res = equipFromInventory(save, inst.uid, content.items);
  assert.equal(res.ok, true, 'armor set equips into the chest slot');
  assert.equal(save.equipment.chest?.baseId, 'arm_violet_aegis', 'equipped chest base id is the armor set item');
  assert.equal(res.swapped?.baseId, 'adv_armor', 'the old chest item moves to the bag');
  const after = computeStats(30, save.lineId, save.equipment, content.items, content.sets);
  assert.ok(after.defense > before.defense, `equipping the armor set raises defense (${before.defense} -> ${after.defense})`);
  assert.equal(unequipToInventory(save, 'chest').ok, true, 'armor unequips back to the bag');
  assert.ok(save.inventory.some((i) => i.baseId === 'arm_violet_aegis'), 'armor returns to the bag');
});
