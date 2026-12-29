// Armor batch 2 tests: fifteen sets (levels 130-200) as real chest armor items, drop tables in their band,
// server roll helper, valid GLB per set within the phone budget, and the rig swap on the same body groups.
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
  ARMOR_SETS, ARMOR_SETS_B2, ALL_ARMOR_SETS, ARMOR_BY_ID, ARMOR_MODELS_DIR, armorGlbPath, armorBandForLevel,
  armorDefense, armorPrice, rarityForArmorLevel, monsterArmorChance, bossArmorChance, armorDropsForMonsterLevel,
  armorDropsForBossLevel, type ArmorDef
} from '../shared/armorSets';
import { armorDropEntries, rollArmorDrop, isArmorDropBaseId } from '../server/armorLoot';
import {
  ARMOR_MAT_KEYS, ARMOR_MAT_NAMES, ARMOR_PIECES, ARMOR_PIECE_OFFSET, ARMOR_SOLE_Y, armorTriangleCount, armorBounds, armorGeometries
} from '../src/entities/armorBuilder';
import { keyForArmorMaterial, armorPieceForNodeName } from '../src/entities/armorSets';
import { HeroRig } from '../src/entities/rig';
import { newSave } from '../src/systems/save';
import { equipFromInventory, unequipToInventory } from '../src/systems/inventory';
import { computeStats } from '../shared/formulas';
import { loadContent } from '../src/data';
import { SWORD_COLLECTION, LEGENDARY_SWORDS } from '../shared/swordCollection';

const itemsRaw = JSON.parse(readFileSync('src/data/generated/items.json', 'utf8'));
const monsters = JSON.parse(readFileSync('src/data/generated/monsters.json', 'utf8')).monsters;
const world = JSON.parse(readFileSync('src/data/generated/world.json', 'utf8'));
const B2_IDS = new Set(ARMOR_SETS_B2.map((a) => a.id));
const B1_IDS = new Set(ARMOR_SETS.map((a) => a.id));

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

test('armor batch 2: fifteen unique sets, item levels 130-200, five per rarity, none legendary', () => {
  assert.equal(ARMOR_SETS_B2.length, 15, 'fifteen armor sets in batch 2');
  assert.equal(ARMOR_SETS.length, 6, 'batch 1 keeps its six sets');
  assert.equal(ALL_ARMOR_SETS.length, 21, '21 armor sets in total');
  assert.equal(ARMOR_BY_ID.size, 21);
  assert.equal(new Set(ARMOR_SETS_B2.map((a) => a.id)).size, 15, 'unique ids');
  assert.equal(new Set(ARMOR_SETS_B2.map((a) => a.name)).size, 15, 'unique names');
  assert.equal(new Set(ARMOR_SETS_B2.map((a) => a.style)).size, 15, 'each set has its own style');
  for (const a of ARMOR_SETS_B2) {
    assert.ok(a.id.startsWith('arm_'), `${a.id} uses the arm_ item id`);
    assert.ok(!B1_IDS.has(a.id), `${a.id} does not collide with batch 1`);
    assert.notEqual(a.rarity as string, 'legendary', `${a.id} must not be legendary`);
    assert.equal(a.rarity, rarityForArmorLevel(a.level), `${a.id}: rarity suits item level ${a.level}`);
    assert.ok(Number.isInteger(a.level) && a.level >= 130 && a.level <= 200, `${a.id}: level in 130..200`);
    assert.ok(a.picture >= 1 && a.picture <= 6, `${a.id}: has a reference picture`);
    assert.ok(a.name.length > 3 && a.desc.length > 20, `${a.id}: has a name and description`);
  }
  const byRarity = { common: ARMOR_SETS_B2.filter((a) => a.rarity === 'common').length, uncommon: ARMOR_SETS_B2.filter((a) => a.rarity === 'uncommon').length, rare: ARMOR_SETS_B2.filter((a) => a.rarity === 'rare').length };
  assert.deepEqual(byRarity, { common: 5, uncommon: 5, rare: 5 }, 'rarity spread: five common, five uncommon, five rare');
  const levels = ARMOR_SETS_B2.map((a) => a.level);
  assert.equal(Math.min(...levels), 130, 'lowest item level is 130');
  assert.equal(Math.max(...levels), 200, 'highest item level is 200');
  for (const [lo, hi] of [[130, 153], [154, 176], [177, 200]] as [number, number][]) {
    const inBand = ARMOR_SETS_B2.filter((a) => a.level >= lo && a.level <= hi);
    assert.ok(inBand.length >= 3, `levels ${lo}-${hi} are covered`);
  }
  // Band helpers.
  assert.equal(armorBandForLevel(129), null, 'no band between 101 and 129');
  assert.equal(armorBandForLevel(201), null, 'no batch 2 band above 200');
  assert.equal(armorBandForLevel(130)?.batch, 2);
  assert.equal(armorBandForLevel(200)?.batch, 2);
  assert.equal(armorBandForLevel(100)?.batch, 1);
  for (let level = 130; level <= 200; level++) {
    const m = armorDropsForMonsterLevel(level);
    assert.ok(m.length > 0, `monster level ${level} has an armor drop candidate`);
    assert.ok(m.every((a) => B2_IDS.has(a.id) && a.rarity === rarityForArmorLevel(level)), `monster level ${level}: only batch 2 sets of its rarity band`);
    const b = armorDropsForBossLevel(level);
    assert.ok(b.length > 0, `boss level ${level} has an armor drop candidate`);
    assert.ok(b.every((a) => B2_IDS.has(a.id)), `boss level ${level}: only batch 2 sets`);
  }
  for (let level = 1; level <= 100; level++) {
    assert.ok(armorDropsForMonsterLevel(level).every((a) => B1_IDS.has(a.id)), `batch 1 band ${level}: unchanged, only batch 1 sets`);
    assert.ok(armorDropsForBossLevel(level).every((a) => B1_IDS.has(a.id)), `batch 1 boss band ${level}: unchanged, only batch 1 sets`);
  }
  for (const level of [0, 101, 110, 129, 201, 250]) {
    assert.equal(armorDropsForMonsterLevel(level).length, 0, `monster level ${level} has no armor candidates`);
    assert.equal(armorDropsForBossLevel(level).length, 0, `boss level ${level} has no armor candidates`);
  }
  for (const a of ARMOR_SETS_B2) assert.ok(armorDropsForMonsterLevel(a.level).some((x) => x.id === a.id), `${a.id} is a candidate at its own item level`);
  assert.ok(armorDefense(200, 'rare') > armorDefense(130, 'common'), 'defense grows with level');
  assert.ok(armorDefense(150, 'rare') > armorDefense(150, 'common'), 'rare armor has more defense at the same level');
  assert.ok(armorPrice(200, 'rare') > armorPrice(130, 'common'), 'price grows with level');
  assert.ok(monsterArmorChance(160, 'rare') < monsterArmorChance(160, 'common'), 'rare drops are rarer from monsters');
  assert.ok(bossArmorChance(160, 'common') > monsterArmorChance(160, 'common'), 'boss chance beats monster chance');
  assert.equal(SWORD_COLLECTION.length, 34, '34 swords stay');
  assert.equal(LEGENDARY_SWORDS.length, 3, 'still exactly 3 legendary swords');
});

test('batch 2 armor items exist in items.json as real chest armor with level-scaled defense and price', () => {
  const itemMap = new Map((itemsRaw.items as any[]).map((i) => [i.id, i]));
  for (const a of ARMOR_SETS_B2) {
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
  }
  assert.equal((itemsRaw.items as any[]).length, 476, 'items.json keeps 476 items (461 + 15 batch 2 armor sets)');
  for (const a of ARMOR_SETS) {
    const it: any = itemMap.get(a.id);
    assert.ok(it && it.stats.defense === armorDefense(a.level, a.rarity) && it.price === armorPrice(a.level, a.rarity), `${a.id}: batch 1 item unchanged`);
  }
  const legendary = (itemsRaw.items as any[]).filter((i) => i.rarity === 'legendary');
  assert.equal(legendary.length, 74, 'existing legendary items are unchanged (no armor set is legendary)');
  assert.ok(ALL_ARMOR_SETS.every((a) => !legendary.some((i: any) => i.id === a.id)), 'no armor set is in the legendary pool');
});

test('drop tables: batch 2 armor drops from monsters level 130-200 and from bosses in that band', () => {
  const bandMonsters = monsters.filter((m: any) => m.level >= 130 && m.level <= 200);
  assert.ok(bandMonsters.length > 0, 'monsters exist in the 130-200 band');
  let withArmor = 0;
  const monsterDrops = new Map<string, { count: number; minLevel: number; maxLevel: number }>();
  for (const m of monsters) {
    const hits = m.drops.filter((d: any) => B2_IDS.has(d.baseId));
    if (hits.length > 0) withArmor++;
    for (const d of hits) {
      const def = ARMOR_BY_ID.get(d.baseId)!;
      assert.ok(m.level >= 130 && m.level <= 200, `${m.id}: batch 2 armor drops only from level 130-200 monsters`);
      assert.equal(def.rarity, rarityForArmorLevel(m.level), `${m.id}: drop rarity suits the monster's band`);
      const bandFloor = Math.min(...ARMOR_SETS_B2.filter((a) => a.rarity === def.rarity).map((a) => a.level));
      assert.ok(def.level <= Math.max(m.level + 6, bandFloor), `${m.id} level ${m.level} drops ${def.id} item level ${def.level} too high`);
      assert.ok(Math.abs(d.chance - monsterArmorChance(m.level, def.rarity)) < 1e-9, `${m.id}: chance suits level ${m.level}`);
      assert.ok(d.chance > 0 && d.chance < 0.2, `${d.baseId} monster chance ${d.chance} is a rare drop`);
      const cur = monsterDrops.get(d.baseId) ?? { count: 0, minLevel: Infinity, maxLevel: -Infinity };
      cur.count++; cur.minLevel = Math.min(cur.minLevel, m.level); cur.maxLevel = Math.max(cur.maxLevel, m.level);
      monsterDrops.set(d.baseId, cur);
    }
  }
  assert.equal(withArmor, bandMonsters.length, 'every monster in the 130-200 band has at least one batch 2 armor drop entry');
  for (const a of ARMOR_SETS_B2) {
    const hits = monsterDrops.get(a.id);
    if (a.rarity === 'common') {
      // Common sets (130-150) are in the live monster tables: every set at or below the highest monster level (150)
      // drops from a monster at or above its item level; the 150 set falls back to the top band monsters (146),
      // inside the same six-level rule the helper uses.
      assert.ok(hits, `${a.id} has a monster drop entry`);
      assert.ok(a.level > 150 ? hits!.maxLevel >= a.level - 6 : hits!.maxLevel >= Math.min(a.level, 145), `${a.id}: drops from monsters near or above its item level`);
      assert.ok(hits!.minLevel >= Math.min(a.level - 6, 130), `${a.id}: no monster far below its item level drops it`);
    } else {
      // The generated world has no monster at or above level 154 yet (highest monster is 150), so uncommon and rare
      // sets get no monster entry; the drop helper still offers each one at its own level for future monsters.
      assert.ok(!hits || hits.maxLevel < a.level, `${a.id}: only monsters below its item level exist so far`);
      assert.ok(armorDropsForMonsterLevel(a.level).some((x) => x.id === a.id), `${a.id}: the drop helper offers it at level ${a.level}`);
    }
  }
  assert.ok(monsters.filter((m: any) => !(m.level >= 130 && m.level <= 200)).every((m: any) => m.drops.every((d: any) => !B2_IDS.has(d.baseId))), 'no batch 2 armor outside the 130-200 band');

  const bandBosses = world.worldBosses.filter((b: any) => b.level >= 130 && b.level <= 200);
  assert.ok(bandBosses.length > 0, 'bosses exist in the 130-200 band');
  const maxBandBossLevel = Math.max(...bandBosses.map((b: any) => b.level));
  const bossDrops = new Map<string, number[]>();
  for (const b of world.worldBosses) {
    for (const l of b.loot) {
      if (!B2_IDS.has(l.baseId)) continue;
      const def = ARMOR_BY_ID.get(l.baseId)!;
      assert.ok(b.level >= 130 && b.level <= 200, `${b.id}: batch 2 armor only from bosses level 130-200`);
      assert.ok(Math.abs(l.chance - bossArmorChance(b.level, def.rarity)) < 1e-9, `${b.id}: boss chance suits level ${b.level}`);
      assert.ok(l.chance > 0 && l.chance <= 0.5, `${l.baseId} boss chance ${l.chance} is sensible`);
      assert.equal(l.count, 1);
      if (def.level <= maxBandBossLevel) assert.ok(b.level >= def.level, `${b.id} level ${b.level} drops ${def.id} item level ${def.level}`);
      else assert.equal(b.level, maxBandBossLevel, `${def.id} (level ${def.level}) sits on the highest band boss until higher bosses exist`);
      bossDrops.set(def.id, [...(bossDrops.get(def.id) ?? []), b.level]);
    }
  }
  for (const a of ARMOR_SETS_B2) assert.ok(bossDrops.has(a.id), `${a.id} has a boss loot entry in the band`);
  for (const a of ARMOR_SETS_B2) {
    const minLv = 130;
    assert.ok(bossArmorChance(minLv, a.rarity) > monsterArmorChance(minLv, a.rarity), `${a.id}: boss chance beats monster chance`);
  }
  for (const b of bandBosses) assert.ok(b.loot.some((l: any) => B2_IDS.has(l.baseId)), `${b.id} level ${b.level} drops a batch 2 armor set`);
  assert.ok(bossDrops.has('arm_elderbough') && bossDrops.get('arm_elderbough')!.includes(130), 'the level 130 boss drops the level 130 set');
  // Batch 1 and batch 2 drop tables stay separate.
  assert.ok(bandBosses.every((b: any) => b.loot.every((l: any) => !B1_IDS.has(l.baseId))), 'band 2 bosses carry no batch 1 sets');
  assert.ok(world.worldBosses.filter((b: any) => b.level <= 100).every((b: any) => b.loot.every((l: any) => !B2_IDS.has(l.baseId))), 'batch 1 bosses carry no batch 2 sets');
});

test('server-side armor roll helper covers levels 130-200 and never rolls outside the band', () => {
  const low = armorDropEntries(130, 'monster');
  assert.ok(low.length > 0 && low.every((e) => ARMOR_BY_ID.get(e.baseId)!.rarity === 'common' && B2_IDS.has(e.baseId)), 'level 130 monsters roll common batch 2 armor');
  assert.ok(low.every((e) => ARMOR_BY_ID.get(e.baseId)!.level <= 136), 'only sets within six levels of the monster');
  for (let level = 130; level <= 200; level++) {
    assert.ok(armorDropEntries(level, 'monster').length > 0, `level ${level} monster roll pool is not empty`);
    assert.ok(armorDropEntries(level, 'boss').length > 0, `level ${level} boss roll pool is not empty`);
    assert.ok(armorDropEntries(level, 'monster').every((e) => e.rarity !== ('legendary' as any) && e.chance > 0 && e.chance < 0.2), `level ${level} monster pool is sane`);
    assert.ok(armorDropEntries(level, 'boss').every((e) => e.chance > 0 && e.chance <= 0.5), `level ${level} boss pool is sane`);
  }
  assert.equal(armorDropEntries(129, 'monster').length, 0, 'no batch 2 armor below level 130');
  assert.equal(armorDropEntries(201, 'boss').length, 0, 'no batch 2 armor above level 200');
  assert.equal(rollArmorDrop(129, 'monster', () => 0), null, 'invalid band drops nothing');
  assert.equal(rollArmorDrop(250, 'boss', () => 0), null, 'batch 2 armor does not roll above level 200');
  assert.equal(rollArmorDrop(170, 'monster', () => 0.99), null, 'a high roll drops no armor');
  const hit = rollArmorDrop(170, 'monster', () => 0);
  assert.ok(hit && B2_IDS.has(hit.baseId) && ARMOR_BY_ID.get(hit.baseId)!.level <= 176, 'a zero roll drops an eligible set');
  const boss = armorDropEntries(200, 'boss');
  assert.ok(boss.some((e) => e.baseId === 'arm_ashen_veil'), 'level 200 bosses roll the level 200 set');
  const idx = boss.findIndex((e) => e.baseId === 'arm_ashen_veil');
  let i = 0;
  const rng = () => (i++ < idx ? 0.99 : 0);
  const lucky = rollArmorDrop(200, 'boss', rng);
  assert.ok(lucky && lucky.baseId === 'arm_ashen_veil', 'a lucky boss roll returns the level 200 set');
  assert.equal(isArmorDropBaseId('arm_cinderguard'), true);
  assert.equal(isArmorDropBaseId('arm_nope'), false);
  assert.equal(isArmorDropBaseId('sw_pyreheart'), false);
});

test('every batch 2 armor GLB is a valid glTF 2.0 binary within the phone budget, with the sole on the ground', () => {
  const matNames = Object.values(ARMOR_MAT_NAMES).sort();
  for (const def of ARMOR_SETS_B2) {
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
    assert.ok(!j.images || j.images.length === 0, `${def.id}: no image textures`);
    assert.ok((j.extensionsUsed ?? []).includes('KHR_materials_emissive_strength'));
    assert.equal(j.materials.length, 5, `${def.id}: five materials`);
    assert.deepEqual(j.materials.map((m: any) => m.name).sort(), matNames, `${def.id}: material names`);
    const byName = Object.fromEntries(j.materials.map((m: any) => [m.name, m]));
    for (const name of matNames) {
      const m = byName[name];
      const pbr = m.pbrMetallicRoughness;
      assert.ok(pbr && typeof pbr.metallicFactor === 'number' && typeof pbr.roughnessFactor === 'number', `${def.id}: ${name} is PBR`);
      assert.ok(Array.isArray(pbr.baseColorFactor) && pbr.baseColorFactor.length === 4, `${def.id}: ${name} base colour`);
    }
    assert.equal(byName.ArmorCloth.doubleSided, true);
    assert.equal(byName.ArmorAccent.doubleSided, true);
    assert.equal(byName.ArmorGlow.doubleSided, true);
    assert.ok(byName.ArmorGlow.emissiveFactor && byName.ArmorGlow.emissiveFactor.some((v: number) => v > 0.05), `${def.id}: glow/gems are emissive`);
    const strength = byName.ArmorGlow.extensions?.KHR_materials_emissive_strength?.emissiveStrength;
    assert.ok(strength !== undefined && strength >= 1 && strength <= 2, `${def.id}: glow strength ${strength} stays cheap`);
    assert.ok(byName.ArmorMetal.pbrMetallicRoughness.metallicFactor > 0.5, 'metal is metallic');
    assert.ok(byName.ArmorTrim.pbrMetallicRoughness.metallicFactor > 0.8, 'trim is metallic');
    // Node layout: root + one node per armor piece at the hero rig rest offset.
    assert.equal(j.meshes.length, ARMOR_PIECES.length, `${def.id}: one mesh per armor piece`);
    assert.equal(j.nodes.length, ARMOR_PIECES.length + 1, `${def.id}: root plus 11 piece nodes`);
    const root = j.nodes[0];
    assert.equal(root.mesh, undefined);
    assert.equal(root.children.length, ARMOR_PIECES.length);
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
        assert.ok(matNames.includes(j.materials[p.material].name), `${def.id}/${piece}: uses a shared material`);
        assert.equal(p.mode, 4, 'triangles');
        assert.ok(p.attributes.POSITION !== undefined && p.attributes.NORMAL !== undefined && p.attributes.COLOR_0 !== undefined, `${def.id}/${piece}: positions, normals, vertex colours`);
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
      offsetOfMesh.set(node.mesh, node.translation);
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
    assert.ok(tris >= 4000 && tris <= 10500, `${def.id}: ${tris} tris in the 4,000-10,500 budget`);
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
  console.log(`armor batch 2 GLBs: ${ARMOR_SETS_B2.length} files, tris ${Math.min(...ARMOR_SETS_B2.map(armorTriangleCount))}..${Math.max(...ARMOR_SETS_B2.map(armorTriangleCount))}`);
});

test('rig: every batch 2 set binds on the same body groups, hides the class outfit, keeps face, hands and sword and stands on the ground', async () => {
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
  for (const def of ARMOR_SETS_B2) {
    rig.setEquippedArmor(def.id);
    assert.equal(rig.equippedArmorId, def.id);
    assert.ok(rig.armorEquipped());
    for (const c of rig.armorCover) assert.equal(c.mesh.visible, false, `${def.id}: class outfit mesh hidden`);
    for (const x of [...torsoCloth, ...legPants]) assert.equal(x.visible, false, `${def.id}: jacket and joggers hidden`);
    for (const g of [rig.body, rig.torso, rig.armL, rig.armR, rig.legL, rig.legR, rig.shinL, rig.shinR, rig.head, rig.cape]) {
      for (const c of g.children) {
        const mesh = c as THREE.Mesh;
        if (mesh.isMesh && coverMats.has(mesh.material as THREE.Material)) assert.equal(mesh.visible, false, `${def.id}: hidden outfit mesh on ${g === rig.cape ? 'cape' : 'body group'}`);
      }
    }
    for (const x of face) assert.equal(x.visible, true, `${def.id}: face stays visible`);
    assert.equal(hand[0].visible, true, `${def.id}: hand stays visible`);
    for (const c of weaponChildren) assert.equal((c as any).visible, true, `${def.id}: greatsword stays visible`);
    assert.ok(hand[0].parent === rig.foreR, 'hand stays in the forearm group');
    // Armor meshes sit on the right groups, cover all 11 pieces, carry vertex colours.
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
    // Rest pose: boots on the ground (root y = 0), armor top within height range.
    rig.root.updateMatrixWorld(true);
    let minY = Infinity, maxY = -Infinity;
    for (const mesh of rig.armorMeshes) {
      mesh.updateMatrixWorld(true);
      const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld); minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y); }
    }
    assert.ok(Math.abs(minY) <= 0.01, `${def.id}: armor sole rests on the ground at y ${minY.toFixed(4)}`);
    assert.ok(maxY > 2.4 && maxY < 3.2, `${def.id}: armor top at ${maxY.toFixed(2)} m in rig space`);
    // Idle pose keeps the armor at the ground line.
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
  // Unequip restores the class outfit; unknown id behaves like unequip.
  rig.setEquippedArmor('arm_does_not_exist');
  assert.equal(rig.equippedArmorId, null, 'unknown id clears the equipped set');
  assert.equal(rig.armorMeshes.length, 0);
  assert.ok(rig.armorCover.every((c) => c.mesh.visible === c.visible), 'class outfit restored');
  for (const x of [...torsoCloth, ...legPants]) assert.equal(x.visible, true, 'jacket and joggers visible again');
  rig.setEquippedArmor('arm_nope');
  assert.equal(rig.equippedArmorId, null);
  rig.dispose();
});

test('a batch 2 armor set equips through the real inventory system into the chest slot and raises defense', async () => {
  const content = await loadContent();
  const save = newSave('Armor2Tester');
  save.lineId = 'mercenary';
  const before = computeStats(60, save.lineId, save.equipment, content.items, content.sets);
  const inst = { uid: 'armor2-test-1', baseId: 'arm_cinderguard', plus: 0, count: 1 };
  save.inventory.push(inst);
  const res = equipFromInventory(save, inst.uid, content.items);
  assert.equal(res.ok, true, 'batch 2 armor set equips into the chest slot');
  assert.equal(save.equipment.chest?.baseId, 'arm_cinderguard', 'equipped chest base id is the armor set item');
  assert.equal(res.swapped?.baseId, 'adv_armor', 'the old chest item moves to the bag');
  const after = computeStats(60, save.lineId, save.equipment, content.items, content.sets);
  assert.ok(after.defense > before.defense, `equipping the armor set raises defense (${before.defense} -> ${after.defense})`);
  assert.equal(unequipToInventory(save, 'chest').ok, true, 'armor unequips back to the bag');
  assert.ok(save.inventory.some((i) => i.baseId === 'arm_cinderguard'), 'armor returns to the bag');
});
