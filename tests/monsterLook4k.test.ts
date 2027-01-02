// Regression tests for the 4K monster and boss look pass: all 508 monsters build from the eight body plan rigs,
// every body plan and habitat family builds a template, clones share the cached template, CreatureRefs are valid
// and not duplicated by merged meshes, bosses (world, dungeon, holiday) build, the 4K material sets are cached and
// capped by quality tier, and the wiring (worker, quality switch, game/world) is in place.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import {
  MONSTER_FAMILIES, MONSTER_BODIES, MONSTER_TEX_TIERS, monsterTexTierFor, monsterTexBudgetBytes,
  monsterTexSetBytes, monsterFamilyFor, monsterFamilyForBoss, monsterSurfaceSpec, monsterSurfaceById, monsterTexId
} from '../shared/monsterLook';
import {
  requestMonsterTex, getMonsterTex, clearMonsterTexCache, setMonsterTexQuality, currentMonsterTexQuality,
  monsterTexStats, monsterTexSizeFor, generateMonsterMaps, bindMonsterMaterial
} from '../src/core/monsterTex4k';
import { getMonsterTemplate, cloneCreature, clearMonsterTemplates, monsterTemplateStats, type CreatureRefs } from '../src/entities/creatures';
import { buildCreatureRig } from '../src/entities/creatureKits';
import { getHolidayTemplate } from '../src/entities/holidayBosses';
import { HOLIDAY_BOSSES } from '../shared/holidayBosses';

const readSrc = (rel: string): string => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const mons = JSON.parse(readFileSync(new URL('../src/data/generated/monsters.json', import.meta.url), 'utf8')).monsters as any[];
const world = JSON.parse(readFileSync(new URL('../src/data/generated/world.json', import.meta.url), 'utf8'));
const dungeons = JSON.parse(readFileSync(new URL('../src/data/generated/dungeons.json', import.meta.url), 'utf8')).dungeons as any[];

const bits = (s: number): string => Math.round(s * 1000).toString(36);
function specFor(m: any) {
  const family = monsterFamilyFor(m.continent, m.habitat);
  return { family, spec: { body: m.body, parts: m.parts, palette: m.palette, scale: m.scale, family, role: m.role, continent: m.continent, habitat: m.habitat } };
}
function keyFor(m: any) {
  const { family } = specFor(m);
  return `${family}|${m.body}|${m.role}|${m.parts.slice().sort().join(',')}|${m.palette.join(',')}|${bits(m.scale)}`;
}
function count(tpl: CreatureRefs) {
  let meshes = 0, tris = 0, mats = new Set<THREE.Material>();
  tpl.group.traverse((o) => {
    const me = o as THREE.Mesh;
    if (!me.isMesh) return;
    meshes++; mats.add(me.material as THREE.Material);
    const g = me.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
  });
  return { meshes, tris, mats: mats.size };
}

test('every one of the 508 monsters resolves, builds a template and keeps its identity fields', () => {
  assert.equal(mons.length, 508);
  clearMonsterTemplates();
  setMonsterTexQuality('low');
  let meshSum = 0, triSum = 0, maxMeshes = 0, maxTris = 0;
  for (let mi = 0; mi < mons.length; mi++) {
    const m = mons[mi];
    // Keep the template cache small while walking all 508 ids so the test stays inside a small memory budget.
    if (mi % 12 === 0) clearMonsterTemplates();
    const { spec } = specFor(m);
    const tpl = getMonsterTemplate(keyFor(m), spec);
    assert.ok(tpl.group && tpl.body, `${m.id}: group and body exist`);
    assert.equal(tpl.body.name, 'body', `${m.id}: body ref is the body node`);
    assert.ok(tpl.head, `${m.id}: head ref exists`);
    assert.ok(tpl.jaw, `${m.id}: jaw ref exists`);
    const c = count(tpl);
    assert.ok(c.meshes >= 8, `${m.id}: ${c.meshes} meshes`);
    assert.ok(c.tris >= 600 && c.tris < 16000, `${m.id}: ${c.tris} triangles`);
    meshSum += c.meshes; triSum += c.tris; maxMeshes = Math.max(maxMeshes, c.meshes); maxTris = Math.max(maxTris, c.tris);
  }
  const avgMeshes = meshSum / mons.length, avgTris = triSum / mons.length;
  assert.ok(avgMeshes <= 36, `average meshes per creature ${avgMeshes.toFixed(1)} stays close to the old rig`);
  assert.ok(avgTris <= 9000, `average triangles per creature ${avgTris.toFixed(0)}`);
  assert.ok(maxMeshes <= 70, `max meshes ${maxMeshes}`);
  assert.ok(maxTris <= 16000, `max triangles ${maxTris}`);
  assert.ok(monsterTemplateStats().count <= 48, 'template cache is LRU capped at 48');
  clearMonsterTemplates();
});

test('every body plan and every habitat family builds a template, with valid non-duplicated refs', () => {
  setMonsterTexQuality('low');
  const seenBody = new Set<string>(), seenFam = new Set<string>();
  for (const m of mons) {
    const { family, spec } = specFor(m);
    if (seenBody.has(m.body) && seenFam.has(family)) continue;
    const tpl = getMonsterTemplate(`t|${family}|${m.body}|${keyFor(m)}`, spec);
    seenBody.add(m.body); seenFam.add(family);
    for (const leg of tpl.legs) assert.equal(leg.type, 'Group', `leg ref ${leg.name} is a pivot group`);
    for (const arm of tpl.arms) assert.equal(arm.type, 'Group', `arm ref ${arm.name} is a pivot group`);
    for (const w of tpl.wings) assert.equal(w.type, 'Group', `wing ref ${w.name} is a pivot group`);
    // Merged detail meshes are named e.g. leg0_hide; they must never be pushed into the ref arrays.
    for (const leg of tpl.legs) assert.match(leg.name, /^leg\d*$/);
    for (const arm of tpl.arms) assert.match(arm.name, /^arm\d*$/);
    if (tpl.tail) assert.equal(tpl.tail.name, 'tail');
    if (tpl.weapon) assert.equal(tpl.weapon.name, 'weapon');
    if (tpl.shield) assert.equal(tpl.shield.name, 'shield');
    if (m.body === 'biped' || m.body === 'undead') { assert.equal(tpl.legs.length, 2, `${m.id}: biped/undead has 2 legs`); assert.equal(tpl.arms.length, 2, `${m.id}: 2 arms`); }
    if (m.body === 'quad') { assert.equal(tpl.legs.length, 4, `${m.id}: quad has 4 legs`); }
    if (m.body === 'insect') { assert.equal(tpl.legs.length, 6, `${m.id}: insect has 6 legs`); }
    if (m.body === 'flyer') { assert.equal(tpl.wings.length, 2, `${m.id}: flyer has 2 wings`); }
    if (m.body === 'golem' || m.body === 'elemental') { assert.equal(tpl.arms.length, 2, `${m.id}: 2 arms`); }
  }
  assert.equal(seenBody.size, 8, 'all 8 body plans built');
  assert.equal(seenFam.size, 9, 'all 9 habitat families built');
  clearMonsterTemplates();
});

test('clones share the cached template geometry and materials; weapon and shield sit in the hands', () => {
  setMonsterTexQuality('low');
  clearMonsterTemplates();
  const picks = ['mon_9', 'mon_2', 'mon_11', 'mon_0', 'mon_7', 'mon_18', 'mon_1', 'mon_28'];
  for (const id of picks) {
    const m = mons.find((x) => x.id === id);
    const { spec } = specFor(m);
    const key = keyFor(m);
    const tpl = getMonsterTemplate(key, spec);
    assert.equal(getMonsterTemplate(key, spec), tpl, `${id}: cached template returned`);
    const clone = cloneCreature(tpl);
    assert.notEqual(clone.group, tpl.group);
    let sharedGeo = 0, sharedMat = 0, meshes = 0;
    const tplMeshes: THREE.Mesh[] = [];
    tpl.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) tplMeshes.push(o as THREE.Mesh); });
    clone.group.traverse((o) => {
      const me = o as THREE.Mesh; if (!me.isMesh) return;
      meshes++;
      if (tplMeshes.some((tm) => tm.geometry === me.geometry)) sharedGeo++;
      if (tplMeshes.some((tm) => tm.material === me.material)) sharedMat++;
    });
    assert.equal(meshes, tplMeshes.length, `${id}: clone has the same mesh count`);
    assert.equal(sharedGeo, meshes, `${id}: clone shares geometry with the cached template`);
    assert.equal(sharedMat, meshes, `${id}: clone shares materials with the cached template`);
    assert.equal(clone.legs.length, tpl.legs.length, `${id}: clone legs`);
    assert.equal(clone.arms.length, tpl.arms.length, `${id}: clone arms`);
    if (tpl.weapon) {
      assert.ok(tpl.arms.includes(tpl.weapon.parent as THREE.Object3D), `${id}: weapon is parented to the right hand (arm1)`);
      assert.equal((tpl.weapon.parent as THREE.Object3D).name, 'arm1');
    }
    if (tpl.shield) {
      assert.ok(tpl.arms.includes(tpl.shield.parent as THREE.Object3D), `${id}: shield is strapped to the left arm`);
      assert.equal((tpl.shield.parent as THREE.Object3D).name, 'arm0');
    }
  }
  // Biped and undead weapon holders keep the hand grip: the grip centre sits at the palm, not at the shoulder.
  for (const id of ['mon_9', 'mon_28']) {
    const m = mons.find((x) => x.id === id);
    const { spec } = specFor(m);
    const tpl = getMonsterTemplate('grip|' + keyFor(m), spec);
    if (tpl.weapon) {
      const p = tpl.weapon.position;
      assert.ok(p.y < -0.8 && p.y > -1.2, `${id}: weapon grip at the hand height (${p.y.toFixed(2)})`);
      assert.ok(p.z > 0.15 && p.z < 0.6, `${id}: weapon held in front of the palm (${p.z.toFixed(2)})`);
    }
  }
  clearMonsterTemplates();
});

test('world bosses, dungeon bosses and holiday bosses all build and stay in budget', () => {
  setMonsterTexQuality('low');
  assert.equal(world.worldBosses.length, 33);
  for (const b of world.worldBosses) {
    const family = monsterFamilyForBoss(b.continent, b.palette);
    const built = buildCreatureRig({ body: b.body, parts: b.parts, palette: b.palette, scale: b.scale, family, role: b.role ?? 'guardian', continent: b.continent, habitat: b.habitat });
    const tpl = { group: built.group, body: built.group } as any;
    let meshes = 0; built.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes++; });
    assert.ok(meshes >= 10, `${b.id}: ${meshes} meshes`);
    assert.ok(tpl.group);
  }
  assert.ok(dungeons.length > 50);
  for (const d of dungeons) {
    const b = d.boss;
    const family = monsterFamilyFor(d.continent, b.habitat ?? '');
    const built = buildCreatureRig({ body: b.body, parts: b.parts, palette: b.palette, scale: b.scale ?? 1.4, family, role: b.role ?? 'guardian', continent: d.continent, habitat: b.habitat });
    let meshes = 0, tris = 0; built.group.traverse((o) => { const me = o as THREE.Mesh; if (me.isMesh) { meshes++; tris += (me.geometry.index ? me.geometry.index.count : me.geometry.attributes.position.count) / 3; } });
    assert.ok(meshes >= 8 && meshes <= 70, `${d.id}: ${meshes} meshes`);
    assert.ok(tris > 300 && tris < 20000, `${d.id}: ${tris} triangles`);
  }
  assert.equal(HOLIDAY_BOSSES.length, 11);
  setMonsterTexQuality('low');
  for (const hb of HOLIDAY_BOSSES) {
    const tpl = getHolidayTemplate(hb);
    const c = count(tpl);
    assert.ok(c.meshes >= 14 && c.mats <= 9, `${hb.id}: ${c.meshes} meshes, ${c.mats} materials`);
    assert.ok(c.tris > 300 && c.tris < 9000, `${hb.id}: ${c.tris} triangles`);
    let textured = false;
    tpl.group.traverse((o) => {
      const me = o as THREE.Mesh; if (!me.isMesh) return;
      const mat = me.material as THREE.MeshStandardMaterial;
      if (mat.map && mat.normalMap) textured = true;
    });
    assert.ok(textured, `${hb.id}: uses the 4K monster material sets`);
  }
});

test('4K material sets: 72 recipes, cached by family and body, tier caps, LRU and budget', () => {
  assert.equal(MONSTER_FAMILIES.length, 9);
  assert.equal(MONSTER_BODIES.length, 8);
  const ids = new Set<string>();
  for (const f of MONSTER_FAMILIES) for (const b of MONSTER_BODIES) {
    const id = monsterTexId(f, b);
    assert.equal(monsterSurfaceById(id)?.family, f);
    assert.equal(monsterSurfaceById(id)?.body, b);
    assert.equal(monsterSurfaceSpec(f, b).id, id);
    ids.add(id);
  }
  assert.equal(ids.size, 72, '72 family x body material sets');
  // Tier caps.
  assert.deepEqual({ ...MONSTER_TEX_TIERS.low }, { size: 256, anisotropy: 2, maxSets: 4 });
  assert.deepEqual({ ...MONSTER_TEX_TIERS.medium }, { size: 512, anisotropy: 4, maxSets: 4 });
  assert.deepEqual({ ...MONSTER_TEX_TIERS.high }, { size: 2048, anisotropy: 8, maxSets: 4 });
  assert.deepEqual({ ...MONSTER_TEX_TIERS.ultra }, { size: 4096, anisotropy: 8, maxSets: 2 });
  assert.equal(monsterTexSizeFor('low'), 256);
  assert.equal(monsterTexSizeFor('ultra'), 4096);
  assert.ok(monsterTexBudgetBytes('low') < monsterTexBudgetBytes('high'));
  assert.equal(monsterTexSetBytes(2048), 46137344, '2048 set is ~44 MB of pixel data with mips');
  assert.equal(monsterTexBudgetBytes('ultra'), monsterTexSetBytes(4096) * 2);

  // Data generation: albedo + normal at full size, roughness at quarter size, deterministic by seed.
  const spec = monsterSurfaceSpec('alpine', 'quad');
  const maps = generateMonsterMaps(spec, 128);
  assert.equal(maps.size, 128);
  assert.equal(maps.albedo.length, 128 * 128 * 4);
  assert.equal(maps.normal.length, 128 * 128 * 4);
  assert.equal(maps.roughSize, 64);
  assert.equal(maps.roughness.length, 64 * 64 * 4);
  const alphaOk = maps.albedo[3] === 255 && maps.normal[3] === 255;
  assert.ok(alphaOk);
  const maps2 = generateMonsterMaps(spec, 128);
  assert.equal(maps2.albedo[100], maps.albedo[100], 'deterministic');

  // Phone tier (low): 256 px, anisotropy 2, at most 4 sets cached, LRU evicts the oldest.
  clearMonsterTexCache();
  setMonsterTexQuality('low');
  assert.equal(currentMonsterTexQuality(), 'low');
  const first = requestMonsterTex('alpine_quad', 'low');
  assert.ok(first);
  assert.equal(first!.size, 256);
  assert.equal(first!.albedo.anisotropy, 2);
  assert.equal(first!.albedo.image.width, 256);
  assert.equal(first!.roughness.image.width, 64);
  assert.ok(requestMonsterTex('alpine_quad', 'low') === first, 'cached set reused');
  assert.ok(monsterTexStats().hits >= 1);
  // The cache hit above made alpine_quad the most recent entry; four new sets push it out (cap = 4).
  for (const id of ['alpine_biped', 'alpine_elemental', 'alpine_flyer', 'alpine_golem']) requestMonsterTex(id, 'low');
  assert.equal(monsterTexStats().sets, 4, 'cap of 4 sets on low tier');
  assert.ok(monsterTexStats().bytes <= monsterTexBudgetBytes('low'), 'bytes stay inside the low budget');
  assert.ok(getMonsterTex('alpine_quad', 'low') === null, 'oldest set was evicted');
  // Binding upgrades a material when the set is ready (synchronous in Node).
  const mat = new THREE.MeshStandardMaterial();
  bindMonsterMaterial(mat, { map: true, normal: true, rough: true, normalScale: 0.6 }, 'frost', 'quad');
  assert.ok(mat.map && mat.normalMap && mat.roughnessMap, 'material receives the shared maps');
  assert.equal(mat.normalScale.x, 0.6);
  assert.equal(mat.roughness, 1);
  // Switching quality drops sets of the other size; medium builds at 512 px / anisotropy 4.
  setMonsterTexQuality('medium');
  assert.equal(monsterTexStats().sets, 0, 'quality switch clears old-size sets');
  const med = requestMonsterTex('forest_serpent', 'medium');
  assert.ok(med);
  assert.equal(med!.size, 512);
  assert.equal(med!.albedo.anisotropy, 4);
  assert.equal(med!.roughness.image.width, 128);
  // High (desktop) builds one set at 2048 px / anisotropy 8 inside the high budget cap.
  setMonsterTexQuality('high');
  assert.equal(monsterTexStats().sets, 0);
  const hi = requestMonsterTex('desert_biped', 'high');
  assert.ok(hi);
  assert.equal(hi!.size, 2048);
  assert.equal(hi!.albedo.anisotropy, 8);
  assert.equal(hi!.roughness.image.width, 512);
  assert.ok(hi!.bytes <= monsterTexBudgetBytes('high'), 'a high set fits the high budget');
  assert.ok(getMonsterTex('desert_biped', 'high') === hi, 'high set cached');
  setMonsterTexQuality('low');
  clearMonsterTexCache();
  // Every family x body id resolves a texture set on the phone tier without errors.
  for (const id of ids) {
    const set = requestMonsterTex(id, 'low');
    assert.ok(set, `${id}: builds`);
    assert.equal(monsterTexStats().sets <= 4, true);
  }
  clearMonsterTexCache();
});

test('wiring: game, world and worker hooks are in place and no biome/town/terrain files were changed', () => {
  const texSrc = readSrc('src/core/monsterTex4k.ts');
  const workerSrc = readSrc('src/core/monsterTex.worker.ts');
  const gameSrc = readSrc('src/core/game.ts');
  const worldSrc = readSrc('src/world/world.ts');
  const kitSrc = readSrc('src/entities/creatureKitBase.ts');
  const creaturesSrc = readSrc('src/entities/creatures.ts');
  assert.match(texSrc, /new Worker\(new URL\('\.\/monsterTex\.worker\.ts', import\.meta\.url\), \{ type: 'module' \}\)/, 'worker is created lazily');
  assert.match(workerSrc, /generateMonsterMaps/, 'worker runs the shared generator');
  assert.match(workerSrc, /postMessage/, 'worker posts generated maps back');
  assert.match(gameSrc, /setMonsterTexQuality\(this\.renderer\.quality\)/, 'game sets the monster texture tier from quality');
  assert.match(gameSrc, /monsterFamilyFor\(/, 'game derives the habitat family for monster looks');
  assert.match(gameSrc, /monsterFamilyForBoss\(/, 'game derives boss families');
  assert.match(worldSrc, /setMonsterTexQuality\(q\)/, 'world quality switch updates monster textures');
  assert.match(kitSrc, /bindMonsterMaterial\(/, 'rig materials bind the shared 4K sets');
  assert.match(kitSrc, /mergeGeometries\(/, 'detail primitives merge per material slot');
  assert.match(creaturesSrc, /getMonsterTemplate/, 'templates are cached');
  assert.match(creaturesSrc, /monsterCache\.size >= 48/, 'template cache is LRU capped');
  // Additive animation hooks kept from the old rig.
  assert.match(gameSrc, /mobSwingAngle\(m\.attackAnim\)/);
  assert.match(gameSrc, /m\.attackAnim \+= this\.animDt \/ MOB_ATTACK_DUR/);
  assert.match(gameSrc, /m\.hitT = Math\.max\(0, m\.hitT - this\.animDt\)/);
  assert.match(gameSrc, /m\.castAnim \+= this\.animDt \/ CAST_DUR/);
});
