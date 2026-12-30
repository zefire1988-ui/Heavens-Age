// Sword collection tests: 34 sheet swords as real equipment items, 1-100 item levels, 3 legendaries,
// monster and boss drop tables with level-appropriate chances, server-side roll helper, and one valid GLB per sword.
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
  SWORD_COLLECTION, AXE_COLLECTION, ALL_COLLECTION_WEAPONS, SWORD_BY_ID, LEGENDARY_SWORDS, SWORD_MODELS_DIR,
  swordGlbPath, swordAttack, rarityForSwordLevel, monsterSwordChance, bossSwordChance,
  swordDropsForMonsterLevel, swordDropsForBossLevel
} from '../shared/swordCollection';
import { swordDropEntries, rollSwordDrop, isSwordDropBaseId } from '../server/swordLoot';
import { collectionSwordGeometries, collectionSwordTriangleCount, collectionSwordBounds, collectionSwordFallbackMats, COLLECTION_MAT_KEYS, SWORD_GRIP_Y } from '../src/entities/swordBuilder';
import { keyForSwordMaterial } from '../src/entities/swordCollection';
import { HeroRig, weaponMount } from '../src/entities/rig';
import { newSave } from '../src/systems/save';
import { equipFromInventory, unequipToInventory } from '../src/systems/inventory';
import { computeStats } from '../shared/formulas';
import { loadContent } from '../src/data';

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

test('sword collection covers both sheets: 14 cream + 20 dark = 34 swords, ids and names unique', () => {
  assert.equal(SWORD_COLLECTION.length, 34, '34 swords in the collection');
  assert.equal(SWORD_COLLECTION.filter((s) => s.sheet === 'cream').length, 14, '14 swords from the cream sheet');
  assert.equal(SWORD_COLLECTION.filter((s) => s.sheet === 'dark').length, 20, '20 swords from the dark sheet');
  assert.equal(new Set(SWORD_COLLECTION.map((s) => s.id)).size, 34, 'unique ids');
  assert.equal(new Set(SWORD_COLLECTION.map((s) => s.name)).size, 34, 'unique names');
  for (const s of SWORD_COLLECTION) assert.ok(s.id.startsWith('sw_'), `${s.id} uses the sw_ item id`);
});

test('rarity spread: exactly 3 legendary swords, all others common/uncommon/rare by item level', () => {
  const byRarity = Object.fromEntries(['common', 'uncommon', 'rare', 'legendary'].map((r) => [r, SWORD_COLLECTION.filter((s) => s.rarity === r).length]));
  assert.equal(byRarity.legendary, 3, 'exactly three legendary swords');
  assert.ok(byRarity.common >= 5 && byRarity.uncommon >= 5 && byRarity.rare >= 5, 'all three normal rarities are used');
  assert.equal(byRarity.common + byRarity.uncommon + byRarity.rare + byRarity.legendary, 34);
  assert.deepEqual(LEGENDARY_SWORDS.map((s) => s.id).sort(), ['sw_frostspine', 'sw_pyreheart', 'sw_sovereigns_heart'], 'the three legendary swords');
  for (const s of SWORD_COLLECTION) if (s.rarity !== 'legendary') assert.equal(s.rarity, rarityForSwordLevel(s.level), `${s.id}: rarity suits item level ${s.level}`);
  const levels = SWORD_COLLECTION.map((s) => s.level);
  assert.equal(Math.min(...levels), 1, 'lowest item level is 1');
  assert.equal(Math.max(...levels), 100, 'highest item level is 100');
  assert.ok(levels.every((l) => Number.isInteger(l) && l >= 1 && l <= 100), 'every item level is in 1..100');
  for (let level = 1; level <= 100; level++) {
    assert.ok(swordDropsForMonsterLevel(level).length > 0, `monster level ${level} has a sword drop`);
    assert.ok(swordDropsForBossLevel(level).length > 0, `boss level ${level} has a sword drop`);
  }
});

test('sword items exist in the shared item table as greatsword equipment with level-scaled attack', () => {
  const itemMap = new Map((itemsRaw.items as any[]).map((i) => [i.id, i]));
  for (const s of SWORD_COLLECTION) {
    const it: any = itemMap.get(s.id);
    assert.ok(it, `${s.id} is in items.json`);
    assert.equal(it.kind, 'weapon');
    assert.equal(it.slot, 'weapon');
    assert.equal(it.weaponType, 'greatsword');
    assert.equal(it.rarity, s.rarity);
    assert.equal(it.level, s.level);
    assert.equal(it.name, s.name);
    assert.equal(it.stack, false);
    assert.equal(it.stats.attack, swordAttack(s.level, s.rarity), `${s.id}: attack matches the level formula`);
  }
  const sorted = [...SWORD_COLLECTION].sort((a, b) => a.level - b.level);
  const common = sorted.filter((s) => s.rarity === 'common');
  for (let i = 1; i < common.length; i++) assert.ok(swordAttack(common[i].level, 'common') > swordAttack(common[i - 1].level, 'common'), 'attack grows with item level');
  assert.ok(itemMap.has('adv_sword') && itemMap.has('reg_mercenary_t0_v0_weapon'), 'old items stay in the table');
});

test('drop tables: every sword drops from monsters (non-legendary) and bosses, with level-appropriate chances', () => {
  const monsterDrops = new Map<string, { count: number; minLevel: number; maxLevel: number; maxChance: number }>();
  for (const m of monsters) {
    for (const d of m.drops) {
      if (!d.baseId.startsWith('sw_')) continue;
      const def = SWORD_BY_ID.get(d.baseId);
      assert.ok(def, `${m.id}: drop ${d.baseId} is a real sword`);
      assert.ok(m.level >= 1 && m.level <= 100, `${m.id}: sword drop only on level 1-100 monsters`);
      assert.notEqual(def!.rarity, 'legendary', `${m.id}: monsters never drop legendary swords`);
      assert.ok(def!.level <= m.level + 6, `${m.id} level ${m.level} drops ${def!.id} item level ${def!.level} too high`);
      const cur = monsterDrops.get(d.baseId) ?? { count: 0, minLevel: Infinity, maxLevel: -Infinity, maxChance: 0 };
      cur.count++; cur.minLevel = Math.min(cur.minLevel, m.level); cur.maxLevel = Math.max(cur.maxLevel, m.level); cur.maxChance = Math.max(cur.maxChance, d.chance);
      monsterDrops.set(d.baseId, cur);
      assert.ok(d.chance > 0 && d.chance < 0.2, `${d.baseId} monster chance ${d.chance} is a rare drop`);
      assert.ok(Math.abs(d.chance - monsterSwordChance(m.level, def!.rarity)) < 1e-9, `${m.id}: chance suits level ${m.level}`);
    }
  }
  for (const s of SWORD_COLLECTION.filter((x) => x.rarity !== 'legendary')) {
    assert.ok(monsterDrops.has(s.id), `${s.id} has a monster drop entry`);
  }
  for (const s of LEGENDARY_SWORDS) assert.ok(!monsterDrops.has(s.id), `${s.id} is boss-only (legendary)`);

  const bossDrops = new Map<string, number>();
  for (const b of world.worldBosses) {
    for (const l of b.loot) {
      if (!l.baseId.startsWith('sw_')) continue;
      const def = SWORD_BY_ID.get(l.baseId);
      assert.ok(def, `${b.id}: loot ${l.baseId} is a real sword`);
      bossDrops.set(l.baseId, (bossDrops.get(l.baseId) ?? 0) + 1);
      assert.ok(l.chance > 0 && l.chance <= 0.5, `${l.baseId} boss chance ${l.chance} is sensible`);
      assert.ok(Math.abs(l.chance - bossSwordChance(b.level, def!.rarity)) < 1e-9, `${b.id}: boss chance suits level ${b.level}`);
      assert.ok(def!.level <= b.level, `${b.id} level ${b.level} drops ${def!.id} item level ${def!.level} too high`);
    }
  }
  for (const s of SWORD_COLLECTION) assert.ok(bossDrops.has(s.id), `${s.id} has a boss loot entry`);
  const legBossLevels = WORLD_BOSS_LEVELS_FOR_TEST();
  for (const s of LEGENDARY_SWORDS) {
    const bosses = world.worldBosses.filter((b: any) => b.loot.some((l: any) => l.baseId === s.id));
    assert.ok(bosses.length >= 1, `${s.id} drops from a boss`);
    assert.ok(bosses.every((b: any) => b.level >= s.level), `${s.id} only from bosses at or above its item level ${s.level}`);
  }
  void legBossLevels;
  // Bosses carry the higher rarities: legendary and rare swords appear in boss loot.
  const bossRarities = new Set([...bossDrops.keys()].map((id) => SWORD_BY_ID.get(id)!.rarity));
  assert.ok(bossRarities.has('legendary') && bossRarities.has('rare'), 'bosses drop the higher rarities');
  // Boss chance is always above the monster chance for the same sword.
  for (const [id, stats] of monsterDrops) {
    const def = SWORD_BY_ID.get(id)!;
    assert.ok(bossSwordChance(stats.maxLevel, def.rarity) > monsterSwordChance(stats.maxLevel, def.rarity), `${id}: boss chance beats monster chance`);
  }
});
function WORLD_BOSS_LEVELS_FOR_TEST(): number { return world.worldBosses.length; }

test('server-side sword roll helper: deterministic odds, legendaries only from bosses', () => {
  const lowIds = new Set(swordDropEntries(5, 'monster').map((e) => e.baseId));
  assert.ok(lowIds.size > 0, 'level 5 monster has a sword drop pool');
  assert.ok([...lowIds].every((id) => SWORD_BY_ID.get(id)!.rarity === 'common'), 'low-level monsters drop common swords');
  assert.equal(rollSwordDrop(5, 'monster', () => 0.99), null, 'a high roll drops no sword');
  const hit = rollSwordDrop(5, 'monster', () => 0);
  assert.ok(hit && SWORD_BY_ID.get(hit.baseId)!.level <= 11, 'a zero roll drops an eligible low-level sword');
  assert.ok(swordDropEntries(100, 'monster').every((e) => e.rarity !== 'legendary'), 'monsters never roll legendaries');
  const bossEntries = swordDropEntries(100, 'boss');
  assert.ok(bossEntries.some((e) => e.rarity === 'legendary'), 'boss tables include legendaries at level 100');
  assert.ok(bossEntries.some((e) => e.rarity === 'rare'), 'boss tables include rare swords');
  assert.ok(bossEntries.every((e) => e.chance > 0 && e.chance <= 0.5), 'server-side boss drop rates are server-owned and bounded');
  assert.ok(bossSwordChance(100, 'legendary') < bossSwordChance(100, 'rare'), 'legendary drops are rarer than rare drops');
  // Deterministic roll over the boss table: find a sequence that reaches a legendary entry.
  const legIndex = bossEntries.findIndex((e) => e.rarity === 'legendary');
  let i = 0;
  const rng = () => (i++ < legIndex ? 0.99 : 0);
  const legRoll = rollSwordDrop(100, 'boss', rng);
  assert.ok(legRoll && legRoll.rarity === 'legendary', 'a lucky boss roll returns a legendary sword');
  assert.equal(isSwordDropBaseId('sw_frostspine'), true);
  assert.equal(isSwordDropBaseId('not_a_sword'), false);
});

test('every collection sword has a valid glTF 2.0 binary GLB within the phone budget', () => {
  const matNames = ['SwordBlade', 'SwordEdge', 'SwordTrim', 'SwordGrip', 'SwordGem', 'SwordGlow'];
  for (const def of SWORD_COLLECTION) {
    const rel = `public${swordGlbPath(def.id)}`;
    assert.ok(swordGlbPath(def.id).startsWith(`/${SWORD_MODELS_DIR}/`), `${def.id}: path under public/models/swords/`);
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
    assert.equal(j.meshes.length, 1, `${def.id}: one mesh`);
    assert.equal(j.nodes.length, 1, `${def.id}: one node`);
    assert.equal(j.meshes[0].primitives.length, 6, `${def.id}: six primitives (five PBR parts + glow)`);
    assert.equal(j.materials.length, 6, `${def.id}: six materials`);
    const matIdx = j.meshes[0].primitives.map((p: any) => p.material);
    assert.equal(new Set(matIdx).size, 6, `${def.id}: one draw call per material`);
    const byName = Object.fromEntries(j.materials.map((m: any) => [m.name, m]));
    for (const name of matNames) {
      const m = byName[name];
      assert.ok(m, `${def.id}: material ${name}`);
      const pbr = m.pbrMetallicRoughness;
      assert.ok(pbr && typeof pbr.metallicFactor === 'number' && typeof pbr.roughnessFactor === 'number', `${def.id}: ${name} is PBR`);
      assert.ok(Array.isArray(pbr.baseColorFactor) && pbr.baseColorFactor.length === 4, `${def.id}: ${name} base colour`);
    }
    const gem = byName.SwordGem;
    assert.ok(gem.emissiveFactor && gem.emissiveFactor.some((v: number) => v > 0.05), `${def.id}: gem is emissive`);
    assert.ok(gem.extensions?.KHR_materials_emissive_strength?.emissiveStrength > 1, `${def.id}: gem glows above 1`);
    assert.ok((j.extensionsUsed ?? []).includes('KHR_materials_emissive_strength'));
    if (def.glowEdge !== undefined) assert.ok(byName.SwordEdge.emissiveFactor, `${def.id}: glowing blade edge is emissive`);
    assert.ok(byName.SwordGlow && byName.SwordGlow.emissiveFactor, `${def.id}: elemental glow material present`);
    // Vertex colours (no image textures) and no oversized textures.
    assert.ok(!j.images || j.images.length === 0, `${def.id}: no image textures needed (vertex colours)`);
    let tris = 0; let minY = Infinity, maxY = -Infinity;
    for (const p of j.meshes[0].primitives) {
      assert.equal(p.mode, 4, 'triangles');
      const idx = j.accessors[p.indices];
      tris += idx.count / 3;
      const pos = j.accessors[p.attributes.POSITION];
      assert.ok(pos.min && pos.max, 'POSITION min/max');
      minY = Math.min(minY, pos.min[1]); maxY = Math.max(maxY, pos.max[1]);
      const col = j.accessors[p.attributes.COLOR_0];
      assert.ok(col && col.type === 'VEC3', `${def.id}: vertex colours (COLOR_0)`);
      for (const [k, comps] of [['POSITION', 3], ['NORMAL', 3], ['TEXCOORD_0', 2], ['COLOR_0', 3]] as const) {
        const a = j.accessors[p.attributes[k]];
        assert.equal(a.count * comps * 4, j.bufferViews[a.bufferView].byteLength, `${def.id}: ${k} accessor size`);
      }
    }
    assert.ok(tris >= 1500 && tris <= 4000, `${def.id}: ${tris} tris in the 1,500-4,000 budget`);
    assert.equal(Math.round(tris), collectionSwordTriangleCount(def), `${def.id}: GLB matches the shared builder`);
    assert.ok(maxY - minY >= 1.15 && maxY - minY <= 1.5, `${def.id}: length ${(maxY - minY).toFixed(2)} m`);
    assert.ok(Math.abs(minY - 0.042) < 0.02, `${def.id}: pommel bottom at ${minY.toFixed(3)}`);
    assert.ok(statSync(rel).size < 512 * 1024, `${def.id}: GLB under 512 KB`);
  }
  console.log(`sword GLBs: ${SWORD_COLLECTION.length} files, tris ${Math.min(...SWORD_COLLECTION.map(collectionSwordTriangleCount))}..${Math.max(...SWORD_COLLECTION.map(collectionSwordTriangleCount))}`);
});

test('equipping a collection sword uses the real inventory/equipment system and keeps old saves working', async () => {
  const content = await loadContent();
  const save = newSave('SwordTester');
  save.lineId = 'mercenary';
  // Old save with the starter greatsword still loads and computes stats.
  const before = computeStats(10, save.lineId, save.equipment, content.items, content.sets);
  assert.ok((save.equipment.weapon as any)?.baseId === 'adv_sword', 'old starter sword is equipped');
  // Add a collection sword to the bag and equip it through the normal inventory path.
  const inst = { uid: 'sw-test-1', baseId: 'sw_dawnbreak', plus: 0, count: 1 };
  save.inventory.push(inst);
  const res = equipFromInventory(save, inst.uid, content.items);
  assert.equal(res.ok, true, 'collection sword equips into the weapon slot');
  assert.equal(save.equipment.weapon?.baseId, 'sw_dawnbreak', 'equipped base id is the sword item');
  assert.equal(res.swapped?.baseId, 'adv_sword', 'old weapon moved to the bag');
  const after = computeStats(10, save.lineId, save.equipment, content.items, content.sets);
  assert.ok(after.attack > before.attack, `equipping the sword raises attack (${before.attack} -> ${after.attack})`);
  // Unequip returns it to the bag and restores the old weapon.
  assert.equal(unequipToInventory(save, 'weapon').ok, true);
  assert.equal(save.equipment.weapon, undefined);
  assert.ok(save.inventory.some((i) => i.baseId === 'sw_dawnbreak'), 'sword returns to the bag');
});

test('rig: collection sword sits in the right-hand socket with the hero grip, lazy GLB loader, and fallback', async () => {
  const rig = new HeroRig('mercenary', 0, null, { detail: 'high' });
  assert.equal(rig.weapon.parent, rig.sockets.handR, 'weapon stays in the right-hand socket');
  assert.equal(rig.equippedSwordId, null, 'default hero greatsword has no collection id');
  const def = SWORD_BY_ID.get('sw_frostspine')!;
  rig.setEquippedSword(def.id);
  assert.equal(rig.equippedSwordId, def.id);
  assert.equal(rig.weapon.parent, rig.sockets.handR, 'collection sword uses the same right-hand socket');
  // Aligned with the hero greatsword mount: same grip point and blade axis for the greatsword socket.
  const g = rig.weapon.getObjectByName('collection_sword')!;
  assert.ok(g, 'collection sword group exists');
  assert.ok(g.position.length() < 1e-6, 'same grip point as the hero greatsword');
  assert.ok(Math.abs(g.quaternion.w) > 0.9999, 'same blade mount orientation as the hero greatsword');
  const meshes: any[] = [];
  g.traverse((o: any) => { if (o.isMesh) meshes.push(o); });
  assert.equal(meshes.length, 6, 'six fallback primitives (five PBR parts + glow)');
  assert.equal(new Set(meshes.map((m) => m.material)).size, 6, 'six materials, one draw each (glow is a shared material per element)');
  assert.deepEqual(meshes.map((m) => m.name).sort(), ['sword_blade', 'sword_edge', 'sword_gem', 'sword_glow', 'sword_grip', 'sword_trim']);
  for (const m of meshes) assert.equal(m.castShadow, m.name !== 'sword_glow', `${m.name}: PBR parts cast shadows, additive glow does not`);
  // Hero greatsword meshes are hidden while the collection sword is shown.
  for (const c of rig.weapon.children) if (c !== g) assert.equal((c as any).visible, false, 'old weapon hidden');
  // Grip fits the closed fist and the guard sits above the hand.
  assert.equal(weaponMount('vow').gripY, SWORD_GRIP_Y, 'fist sits on the collection sword grip');
  for (const d of SWORD_COLLECTION) {
    const geos = collectionSwordGeometries(d);
    const gp = geos.grip.attributes.position;
    let maxR = 0;
    for (let i = 0; i < gp.count; i++) maxR = Math.max(maxR, Math.hypot(gp.getX(i), gp.getZ(i)));
    assert.ok(maxR <= 0.042, `${d.id}: grip radius ${maxR.toFixed(3)} m fits the closed fist`);
    const bounds = collectionSwordBounds(d);
    assert.ok(bounds.maxY > SWORD_GRIP_Y + 0.8, `${d.id}: blade rises above the fist`);
  }
  // Fallback materials are PBR with vertex colours (plus the shared glow shader); GLB material names map to the six keys.
  const mats = collectionSwordFallbackMats(def);
  for (const key of COLLECTION_MAT_KEYS) {
    if (key === 'glow') { assert.equal((mats[key] as any).userData.sharedGlow, true, 'glow uses the shared elemental shader material'); continue; }
    const std = mats[key] as THREE.MeshStandardMaterial;
    assert.equal(std.metalness >= 0 && std.roughness >= 0, true, `${key}: PBR factors`);
    assert.equal(std.vertexColors, true, `${key}: vertex colours`);
  }
  assert.ok(mats.gem.emissiveIntensity > 1, 'fallback gem glows');
  for (const key of COLLECTION_MAT_KEYS) assert.equal(keyForSwordMaterial(`Sword${key[0].toUpperCase()}${key.slice(1)}`), key);
  // Swapping to another sword and back restores the hero greatsword.
  rig.setEquippedSword('sw_pyreheart');
  assert.equal(rig.weapon.children.filter((c) => c.name === 'collection_sword').length, 1, 'only one collection sword group');
  assert.equal(rig.weapon.getObjectByName('collection_sword')!.children.filter((o: any) => o.isMesh).length, 6);
  rig.setEquippedSword(null);
  assert.equal(rig.equippedSwordId, null);
  assert.equal(rig.weapon.getObjectByName('collection_sword'), undefined, 'collection sword removed');
  assert.ok(rig.weapon.children.every((c) => c.visible), 'hero greatsword visible again');
  // In Node (no fetch) the GLTF load resolves null and the fallback mesh stays.
  const { loadCollectionSwordGLB } = await import('../src/entities/swordCollection');
  assert.equal(await loadCollectionSwordGLB(def), null, 'no fetch: load resolves null');
  assert.equal(rig.weapon.getObjectByName('collection_sword'), undefined);
  // Source check: lazy GLTFLoader, cached by sword id, fallback construction present.
  const src = readFileSync('src/entities/swordCollection.ts', 'utf8');
  assert.ok(/import\(['"]three\/addons\/loaders\/GLTFLoader\.js['"]\)/.test(src), 'GLTFLoader imported lazily');
  assert.ok(src.includes('loader.loadAsync(swordGlbPath(def.id))'), 'loads the per-sword GLB path');
  assert.ok(src.includes('partCache.set(def.id, parts)'), 'loaded GLBs are cached per sword');
  assert.ok(src.includes('catch {') && src.includes('return null;'), 'load failure falls back to the built-in mesh');
  const game = readFileSync('src/core/game.ts', 'utf8');
  assert.ok(game.includes('SWORD_BY_ID') && game.includes('applyEquippedSword'), 'game applies the equipped sword');
  assert.ok(game.includes('rig.setEquippedSword(this.equippedSwordId())'), 'rig gets the equipped sword on rebuild');
  const rigSrc = readFileSync('src/entities/rig.ts', 'utf8');
  assert.ok(rigSrc.includes('loadCollectionSwordGLB(def)'), 'rig requests only the equipped sword GLB');
  assert.ok(rigSrc.includes('collectionSwordFallbackParts(def)'), 'rig shows the fallback until the GLB arrives');
  void THREE;
  rig.dispose();
});

// ---------------------------------------------------------------- grey chopper axe
// The bottom-right chopper on the cream sheet: one real axe weapon, non-legendary, same GLB style and loot route
// as the 34 swords. The sword collection itself stays at 34 items and exactly 3 legendaries.
test('grey chopper axe is one non-legendary axe item and the collection keeps exactly 3 legendary swords', () => {
  assert.equal(AXE_COLLECTION.length, 1, 'one axe in the axe collection');
  const axe = AXE_COLLECTION[0];
  assert.equal(axe.id, 'ax_grey_chopper');
  assert.ok(axe.id.startsWith('ax_'), 'axe uses the ax_ item id');
  assert.notEqual(axe.rarity, 'legendary', 'the axe is not legendary');
  assert.equal(axe.rarity, rarityForSwordLevel(axe.level), 'axe rarity suits its item level');
  assert.equal(axe.shape, 'axe');
  assert.equal(SWORD_COLLECTION.length, 34, '34 swords stay in the sword collection');
  assert.equal(SWORD_COLLECTION.filter((s) => s.rarity === 'legendary').length, 3, 'still exactly 3 legendary swords');
  assert.equal(LEGENDARY_SWORDS.length, 3, 'LEGENDARY_SWORDS still has 3 entries');
  assert.ok(!LEGENDARY_SWORDS.some((s) => s.id === axe.id), 'the axe is not in the legendary list');
  assert.ok(!SWORD_COLLECTION.some((s) => s.id === axe.id), 'the axe is separate from the 34 sword sheet items');
  assert.equal(ALL_COLLECTION_WEAPONS.length, 35, '34 swords + 1 axe');
  assert.equal(new Set(ALL_COLLECTION_WEAPONS.map((s) => s.id)).size, 35, 'all weapon ids unique');
  assert.equal(new Set(ALL_COLLECTION_WEAPONS.map((s) => s.name)).size, 35, 'all weapon names unique');

  const itemMap = new Map((itemsRaw.items as any[]).map((i) => [i.id, i]));
  const it: any = itemMap.get(axe.id);
  assert.ok(it, 'ax_grey_chopper is in items.json');
  assert.equal(it.kind, 'weapon');
  assert.equal(it.slot, 'weapon');
  assert.equal(it.weaponType, 'axe', 'the item carries weapon type axe');
  assert.equal(it.rarity, axe.rarity);
  assert.equal(it.level, axe.level);
  assert.equal(it.name, axe.name);
  assert.equal(it.stack, false);
  assert.equal(it.stats.attack, swordAttack(axe.level, axe.rarity), 'attack matches the level formula');
  assert.ok(it.icon && it.icon.length > 0, 'axe has an icon');
});

test('grey chopper axe drops from monsters level 1-100 and bosses with level-appropriate chances', () => {
  const axe = AXE_COLLECTION[0];
  const monsterHits: { level: number; chance: number }[] = [];
  for (const m of monsters) {
    for (const d of m.drops) {
      if (d.baseId !== axe.id) continue;
      assert.ok(m.level >= 1 && m.level <= 100, `${m.id}: axe drops only from level 1-100 monsters`);
      assert.ok(axe.level <= m.level + 6, `${m.id} level ${m.level}: axe item level ${axe.level} too high`);
      assert.ok(Math.abs(d.chance - monsterSwordChance(m.level, axe.rarity)) < 1e-9, `${m.id}: monster chance suits the level`);
      monsterHits.push({ level: m.level, chance: d.chance });
    }
  }
  assert.ok(monsterHits.length >= 1, 'the axe has a monster drop entry');
  assert.ok(monsterHits.every((h) => h.chance > 0 && h.chance < 0.2), 'axe monster chance is a rare drop');
  const bossHits: { level: number; chance: number }[] = [];
  for (const b of world.worldBosses) {
    for (const l of b.loot) {
      if (l.baseId !== axe.id) continue;
      assert.ok(b.level >= axe.level, `${b.id} level ${b.level}: boss too low for axe item level ${axe.level}`);
      assert.ok(Math.abs(l.chance - bossSwordChance(b.level, axe.rarity)) < 1e-9, `${b.id}: boss chance suits the level`);
      bossHits.push({ level: b.level, chance: l.chance });
    }
  }
  assert.ok(bossHits.length >= 1, 'the axe has a boss loot entry');
  assert.ok(bossHits.every((h) => h.chance > 0 && h.chance <= 0.5), 'axe boss chance is sensible');
  // Server-side roll helper sees the axe and never offers it as legendary.
  assert.equal(isSwordDropBaseId(axe.id), true, 'server accepts the axe base id');
  assert.ok(swordDropEntries(axe.level, 'monster').some((e) => e.baseId === axe.id), 'level 35 monsters roll the axe');
  assert.ok(swordDropEntries(40, 'boss').some((e) => e.baseId === axe.id), 'level 40 bosses roll the axe');
  assert.ok(swordDropsForBossLevel(40).some((s) => s.id === axe.id), 'boss drop pool for level 40 has the axe');
  const axeRoll = rollSwordDrop(axe.level, 'boss', () => 0);
  assert.ok(axeRoll && SWORD_BY_ID.has(axeRoll.baseId), 'a zero boss roll returns a real collection weapon');
  for (let level = 1; level <= 100; level++) {
    assert.ok(swordDropEntries(level, 'monster').every((e) => e.baseId !== axe.id || e.rarity !== 'legendary'), `level ${level}: axe never rolls as legendary`);
  }
});

test('grey chopper axe GLB is a valid glTF 2.0 binary in the same six-part style (five PBR parts + glow) and budget', () => {
  const axe = AXE_COLLECTION[0];
  const rel = `public${swordGlbPath(axe.id)}`;
  assert.equal(swordGlbPath(axe.id), '/models/swords/ax_grey_chopper.glb', 'GLB sits on the shared collection route');
  assert.ok(existsSync(rel), `${rel} is committed`);
  const buf = readFileSync(rel);
  const glb = parseGLB(rel);
  assert.equal(glb.magic, 'glTF');
  assert.equal(glb.version, 2);
  assert.equal(glb.length, buf.length);
  assert.ok(glb.bin.length > 0);
  const j = glb.json;
  assert.equal(j.asset.version, '2.0');
  assert.equal(j.buffers.length, 1);
  assert.equal(j.buffers[0].byteLength, glb.bin.length);
  assert.equal(j.meshes.length, 1);
  assert.equal(j.nodes.length, 1);
  assert.equal(j.meshes[0].primitives.length, 6, 'six primitives (five PBR parts + glow)');
  assert.equal(j.materials.length, 6, 'six materials');
  assert.equal(new Set(j.meshes[0].primitives.map((p: any) => p.material)).size, 6, 'one draw call per material');
  const byName = Object.fromEntries(j.materials.map((m: any) => [m.name, m]));
  for (const name of ['SwordBlade', 'SwordEdge', 'SwordTrim', 'SwordGrip', 'SwordGem', 'SwordGlow']) {
    const m = byName[name];
    assert.ok(m, `material ${name}`);
    const pbr = m.pbrMetallicRoughness;
    assert.ok(pbr && typeof pbr.metallicFactor === 'number' && typeof pbr.roughnessFactor === 'number', `${name} is PBR`);
    assert.ok(Array.isArray(pbr.baseColorFactor) && pbr.baseColorFactor.length === 4, `${name} base colour`);
  }
  const gem = byName.SwordGem;
  assert.ok(gem.emissiveFactor && gem.emissiveFactor.some((v: number) => v > 0.05), 'gem is emissive');
  assert.ok(gem.extensions?.KHR_materials_emissive_strength?.emissiveStrength > 1, 'gem glows above 1');
  assert.ok((j.extensionsUsed ?? []).includes('KHR_materials_emissive_strength'));
  assert.ok(!j.images || j.images.length === 0, 'vertex colours only, no image textures');
  let tris = 0; let minY = Infinity, maxY = -Infinity;
  for (const p of j.meshes[0].primitives) {
    assert.equal(p.mode, 4, 'triangles');
    tris += j.accessors[p.indices].count / 3;
    const pos = j.accessors[p.attributes.POSITION];
    assert.ok(pos.min && pos.max, 'POSITION min/max');
    minY = Math.min(minY, pos.min[1]); maxY = Math.max(maxY, pos.max[1]);
    const col = j.accessors[p.attributes.COLOR_0];
    assert.ok(col && col.type === 'VEC3', 'vertex colours (COLOR_0)');
    for (const [k, comps] of [['POSITION', 3], ['NORMAL', 3], ['TEXCOORD_0', 2], ['COLOR_0', 3]] as const) {
      const a = j.accessors[p.attributes[k]];
      assert.equal(a.count * comps * 4, j.bufferViews[a.bufferView].byteLength, `${k} accessor size`);
    }
  }
  assert.ok(tris >= 1500 && tris <= 4000, `${tris} tris in the 1,500-4,000 budget`);
  assert.equal(Math.round(tris), collectionSwordTriangleCount(axe), 'GLB matches the shared builder');
  assert.ok(maxY - minY >= 1.15 && maxY - minY <= 1.5, `length ${(maxY - minY).toFixed(2)} m`);
  assert.ok(Math.abs(minY - 0.042) < 0.02, `pommel bottom at ${minY.toFixed(3)}`);
  assert.ok(statSync(rel).size < 512 * 1024, 'GLB under 512 KB');
});

test('grey chopper axe equips in the weapon slot and sits in the right-hand socket with the shared grip and fallback', async () => {
  const axe = AXE_COLLECTION[0];
  const content = await loadContent();
  const save = newSave('AxeTester');
  save.lineId = 'mercenary';
  const before = computeStats(10, save.lineId, save.equipment, content.items, content.sets);
  const inst = { uid: 'axe-test-1', baseId: axe.id, plus: 0, count: 1 };
  save.inventory.push(inst);
  const res = equipFromInventory(save, inst.uid, content.items);
  assert.equal(res.ok, true, 'axe equips into the weapon slot');
  assert.equal(save.equipment.weapon?.baseId, axe.id);
  assert.equal(res.swapped?.baseId, 'adv_sword', 'old weapon moved to the bag');
  const after = computeStats(10, save.lineId, save.equipment, content.items, content.sets);
  assert.ok(after.attack > before.attack, 'equipping the axe raises attack');
  assert.equal(unequipToInventory(save, 'weapon').ok, true, 'axe unequips back to the bag');

  const rig = new HeroRig('mercenary', 0, null, { detail: 'high' });
  assert.ok(SWORD_BY_ID.has(axe.id), 'the rig lookup includes the axe');
  rig.setEquippedSword(axe.id);
  assert.equal(rig.equippedSwordId, axe.id);
  assert.equal(rig.weapon.parent, rig.sockets.handR, 'axe sits in the right-hand socket');
  const g = rig.weapon.getObjectByName('collection_sword')!;
  assert.ok(g, 'axe group exists');
  assert.ok(g.position.length() < 1e-6, 'same grip point as the hero greatsword');
  assert.ok(Math.abs(g.quaternion.w) > 0.9999, 'same mount orientation as the hero greatsword');
  const meshes: any[] = [];
  g.traverse((o: any) => { if (o.isMesh) meshes.push(o); });
  assert.equal(meshes.length, 6, 'six fallback primitives');
  assert.equal(new Set(meshes.map((m) => m.material)).size, 6, 'six materials');
  for (const c of rig.weapon.children) if (c !== g) assert.equal((c as any).visible, false, 'old weapon hidden');
  // The axe head rises above the fist and the grip fits the closed hand.
  const geos = collectionSwordGeometries(axe);
  const gp = geos.grip.attributes.position;
  let maxR = 0;
  for (let i = 0; i < gp.count; i++) maxR = Math.max(maxR, Math.hypot(gp.getX(i), gp.getZ(i)));
  assert.ok(maxR <= 0.042, `grip radius ${maxR.toFixed(3)} m fits the closed fist`);
  const bounds = collectionSwordBounds(axe);
  assert.ok(bounds.maxY > SWORD_GRIP_Y + 0.8, 'axe head rises above the fist');
  assert.ok(bounds.minY >= 0.035, 'pommel stays above the grip bottom');
  // Fallback works in Node (no fetch -> GLB load resolves null, built mesh stays).
  const { loadCollectionSwordGLB } = await import('../src/entities/swordCollection');
  assert.equal(await loadCollectionSwordGLB(axe), null, 'no fetch: load resolves null');
  assert.ok(rig.weapon.getObjectByName('collection_sword'), 'fallback mesh stays in hand');
  rig.setEquippedSword(null);
  assert.equal(rig.weapon.getObjectByName('collection_sword'), undefined, 'axe removed on unequip');
  assert.ok(rig.weapon.children.every((c) => c.visible), 'hero greatsword visible again');
  rig.dispose();
});
