// Regression tests for the creature art pass: socketed horns/antlers/claws/wings, full-resolution surface detail
// and cloth weave, texture cap limits, phone draw-call and triangle budget, and holiday bosses on the shared rigs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import {
  MONSTER_TEX_TIERS, monsterSurfaceSpec, monsterFamilyFor, MONSTER_BODIES, type SurfacePattern
} from '../shared/monsterLook';
import {
  generateMonsterMaps, clearMonsterTexCache, setMonsterTexQuality, clothWeaveSizeFor
} from '../src/core/monsterTex4k';
import { getMonsterTemplate, clearMonsterTemplates, type CreatureRefs } from '../src/entities/creatures';
import { makeKitMats } from '../src/entities/creatureKitBase';
import { getHolidayTemplate } from '../src/entities/holidayBosses';
import { HOLIDAY_BOSSES } from '../shared/holidayBosses';

const mons = JSON.parse(readFileSync(new URL('../src/data/generated/monsters.json', import.meta.url), 'utf8')).monsters as any[];
const bits = (s: number): string => Math.round(s * 1000).toString(36);
function specFor(m: any) {
  const family = monsterFamilyFor(m.continent, m.habitat);
  return {
    family,
    spec: { body: m.body, parts: m.parts, palette: m.palette, scale: m.scale, family, role: m.role, continent: m.continent, habitat: m.habitat }
  };
}
function keyFor(m: any) {
  const { family } = specFor(m);
  return `art|${family}|${m.body}|${m.role}|${m.parts.slice().sort().join(',')}|${m.palette.join(',')}|${bits(m.scale)}`;
}
interface Sock { kind: string; slot: string; x: number; y: number; z: number; r: number; node: string; attach?: string; }
function count(tpl: CreatureRefs) {
  let meshes = 0, tris = 0;
  const mats = new Set<THREE.Material>();
  tpl.group.traverse((o) => {
    const me = o as THREE.Mesh;
    if (!me.isMesh) return;
    meshes++; mats.add(me.material as THREE.Material);
    const g = me.geometry;
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
  });
  return { meshes, tris, mats: mats.size };
}
/** Every socket record must sit on a real node that owns geometry for that material slot. */
function assertSeated(tpl: CreatureRefs, s: Sock, label: string): void {
  const node = s.node === 'root' ? tpl.group : tpl.group.getObjectByName(s.node);
  assert.ok(node, `${label}: socket node "${s.node}" exists`);
  const slotMesh = node!.children.find((c) => c.name === `${node!.name}_${s.slot}` && (c as THREE.Mesh).isMesh) as THREE.Mesh | undefined;
  assert.ok(slotMesh, `${label}: ${s.kind} socket on ${s.node} has a real ${s.slot} collar mesh`);
  slotMesh!.geometry.computeBoundingBox();
  const bb = slotMesh!.geometry.boundingBox!;
  const pad = 0.08;
  assert.ok(
    s.x >= bb.min.x - pad && s.x <= bb.max.x + pad && s.y >= bb.min.y - pad && s.y <= bb.max.y + pad && s.z >= bb.min.z - pad && s.z <= bb.max.z + pad,
    `${label}: ${s.kind} socket at (${s.x.toFixed(2)}, ${s.y.toFixed(2)}, ${s.z.toFixed(2)}) sits inside its collar geometry`
  );
}

test('sockets: horns, antlers, claws and wings attach to skull, paws and back with a seat record', () => {
  setMonsterTexQuality('low');
  clearMonsterTemplates();
  const picks: [string, string][] = [
    ['biped', 'mon_10'], ['undead', 'mon_401'], ['quad', 'mon_30'], ['flyer', 'mon_64'],
    ['serpent', 'mon_402'], ['golem', 'mon_19'], ['elemental', 'mon_49'], ['insect', 'mon_53']
  ];
  for (const [body, id] of picks) {
    const m = mons.find((x) => x.id === id)!;
    assert.ok(m, `${id} exists`);
    const { spec } = specFor(m);
    const tpl = getMonsterTemplate(keyFor(m), spec);
    const sockets = (tpl.group.userData.sockets ?? []) as Sock[];
    assert.ok(sockets.length > 0, `${id}: has socket records`);
    const kinds = new Set(sockets.map((s) => s.kind));
    assert.ok(kinds.has('claw'), `${id}: claws are socketed`);
    for (const s of sockets) assertSeated(tpl, s, `${id}/${body}`);
    // Horns and antlers root only on the head node.
    for (const s of sockets.filter((x) => x.kind === 'horn' || x.kind === 'antler')) {
      assert.equal(s.node, 'head', `${id}: ${s.kind} socket is on the head`);
    }
    if (m.parts.includes('horns')) {
      const horns = sockets.filter((x) => x.kind === 'horn' || x.kind === 'antler');
      assert.ok(horns.length >= 2, `${id}: both horns/antlers have sockets (${horns.length})`);
    }
    // Wing sockets sit exactly at the wing pivot on the back.
    for (const s of sockets.filter((x) => x.kind === 'wing')) {
      assert.equal(s.node, 'body', `${id}: wing socket is on the body`);
      const wing = tpl.wings.find((w) => w.name === s.attach);
      assert.ok(wing, `${id}: wing socket points at ${s.attach}`);
      const d = Math.hypot(wing!.position.x - s.x, wing!.position.y - s.y, wing!.position.z - s.z);
      assert.ok(d < 0.001, `${id}: wing pivot sits in its socket (gap ${d.toFixed(4)})`);
    }
  }
  // Antlers: a horned guardian quad uses the branching antler socket, not a horn socket.
  const stag = mons.find((x) => x.body === 'quad' && x.role === 'guardian' && x.parts.includes('horns'))!;
  const stagTpl = getMonsterTemplate(keyFor(stag), specFor(stag).spec);
  const stagKinds = new Set(((stagTpl.group.userData.sockets ?? []) as Sock[]).map((s) => s.kind));
  assert.ok(stagKinds.has('antler'), `${stag.id}: guardian quad gets antler sockets`);
  // Winged creatures get two wing sockets, one per pivot.
  const winged = mons.find((x) => x.body === 'flyer' && x.parts.includes('wings'))!;
  const wingSocks = ((getMonsterTemplate(keyFor(winged), specFor(winged).spec).group.userData.sockets ?? []) as Sock[]).filter((s) => s.kind === 'wing');
  assert.deepEqual(wingSocks.map((s) => s.attach).sort(), ['wing0', 'wing1']);
  clearMonsterTemplates();
});

test('material sets: full-resolution fine detail at 512 and 2048, cloth weave map and texture caps', () => {
  // Caps must not grow: high and ultra stay at 2048 / 4096 or lower, and phone tiers stay at 256 / 512 or lower.
  assert.ok(MONSTER_TEX_TIERS.low.size <= 256 && MONSTER_TEX_TIERS.low.maxSets <= 4 && MONSTER_TEX_TIERS.low.anisotropy <= 2);
  assert.ok(MONSTER_TEX_TIERS.medium.size <= 512 && MONSTER_TEX_TIERS.medium.maxSets <= 4 && MONSTER_TEX_TIERS.medium.anisotropy <= 4);
  assert.ok(MONSTER_TEX_TIERS.high.size <= 2048 && MONSTER_TEX_TIERS.high.maxSets <= 4 && MONSTER_TEX_TIERS.high.anisotropy <= 8);
  assert.ok(MONSTER_TEX_TIERS.ultra.size <= 4096 && MONSTER_TEX_TIERS.ultra.maxSets <= 2 && MONSTER_TEX_TIERS.ultra.anisotropy <= 8);
  assert.equal(clothWeaveSizeFor('low'), 256, 'cloth weave fits the low cap');
  assert.equal(clothWeaveSizeFor('medium'), 512, 'cloth weave capped at 512');
  assert.equal(clothWeaveSizeFor('high'), 512, 'cloth weave stays at 512 on high');
  assert.equal(clothWeaveSizeFor('ultra'), 512, 'cloth weave stays at 512 on ultra');

  // Every pattern gets real pixel-scale relief at 512 (not just a smooth upscale), including cloth weave.
  const pats: SurfacePattern[] = ['fur', 'leather', 'bone', 'stone', 'crystal', 'scale', 'chitin', 'feather', 'cloth'];
  for (const pat of pats) {
    const spec = monsterSurfaceSpec('alpine', 'quad');
    spec.pattern = pat; spec.tint = [1, 1, 1]; spec.overlay = 'none';
    const maps = generateMonsterMaps(spec, 512);
    let nDev = 0, aDev = 0, n = 0;
    for (let y = 1; y < 511; y++) for (let x = 1; x < 511; x++) {
      const o = (y * 512 + x) * 4;
      nDev += Math.abs(maps.normal[o] - 128) + Math.abs(maps.normal[o + 1] - 128);
      aDev += Math.abs(maps.albedo[o] - maps.albedo[o - 4]);
      n++;
    }
    assert.ok(nDev / n > 4, `${pat}: normal map carries fine relief at 512 (${(nDev / n).toFixed(2)})`);
    assert.ok(aDev / n > 2, `${pat}: albedo carries fine grain at 512 (${(aDev / n).toFixed(2)})`);
  }
  // Cloth weave at full 2048 resolution stays inside the texture cap and keeps crisp thread contrast.
  const weave = monsterSurfaceSpec('alpine', 'biped');
  weave.pattern = 'cloth'; weave.tint = [1, 1, 1]; weave.overlay = 'none';
  const w2048 = generateMonsterMaps(weave, 2048);
  assert.equal(w2048.size, 2048);
  assert.equal(w2048.albedo.length, 2048 * 2048 * 4);
  assert.equal(w2048.roughSize, 512);
  let contrast = 0, samples = 0;
  for (let y = 200; y < 2048 && samples < 4000; y += 31) for (let x = 100; x < 2048 && samples < 4000; x += 29) {
    const o = (y * 2048 + x) * 4;
    contrast += Math.abs(w2048.albedo[o + 0] - w2048.albedo[o + 4 + 0]);
    samples++;
  }
  assert.ok(contrast / samples > 2, 'cloth weave has visible thread contrast at 2048');

  // Cloth material binds the shared weave tile, not the skin/fur set, and respects the tier cap.
  clearMonsterTexCache();
  setMonsterTexQuality('low');
  const lowMats = makeKitMats([0x8899aa, 0x556677, 0x66ccff], 'frost', 'quad');
  assert.ok(lowMats.cloth.map && lowMats.cloth.normalMap && lowMats.cloth.roughnessMap, 'cloth gets a weave map set');
  assert.notEqual(lowMats.cloth.map, lowMats.skin.map, 'cloth has its own weave map, separate from skin');
  assert.ok((lowMats.cloth.map as THREE.DataTexture).image.width <= MONSTER_TEX_TIERS.low.size, 'low cloth weave fits low cap');
  assert.equal((lowMats.cloth.map as THREE.DataTexture).image.width, 256);
  clearMonsterTexCache();
  setMonsterTexQuality('medium');
  const medMats = makeKitMats([0x8899aa, 0x556677, 0x66ccff], 'frost', 'quad');
  assert.equal((medMats.cloth.map as THREE.DataTexture).image.width, 512, 'medium cloth weave is 512');
  assert.ok((medMats.skin.map as THREE.DataTexture).image.width <= MONSTER_TEX_TIERS.medium.size, 'skin map fits medium cap');
  setMonsterTexQuality('low');
  clearMonsterTexCache();
});

test('phone budget: 508 monsters stay at or under 30 draw calls and 6,912 triangles on average', () => {
  assert.equal(mons.length, 508);
  setMonsterTexQuality('low');
  clearMonsterTemplates();
  let meshSum = 0, triSum = 0, maxMeshes = 0, maxTris = 0;
  let horned = 0, winged = 0, clawed = 0;
  for (let mi = 0; mi < mons.length; mi++) {
    const m = mons[mi];
    if (mi % 12 === 0) clearMonsterTemplates();
    const { spec } = specFor(m);
    const tpl = getMonsterTemplate(keyFor(m), spec);
    const c = count(tpl);
    meshSum += c.meshes; triSum += c.tris;
    maxMeshes = Math.max(maxMeshes, c.meshes); maxTris = Math.max(maxTris, c.tris);
    assert.ok(c.meshes <= 60, `${m.id}: ${c.meshes} draw calls stays under the per-creature ceiling`);
    assert.ok(c.tris <= 13000, `${m.id}: ${c.tris} triangles stays under the per-creature ceiling`);
    const sockets = (tpl.group.userData.sockets ?? []) as Sock[];
    assert.ok(sockets.some((s) => s.kind === 'claw'), `${m.id}: has socketed claws`);
    if (sockets.some((s) => s.kind === 'claw')) clawed++;
    if (m.parts.includes('horns')) {
      assert.ok(sockets.filter((s) => s.kind === 'horn' || s.kind === 'antler').length >= 2, `${m.id}: horn sockets`);
      horned++;
    }
    if (m.parts.includes('wings') && m.body !== 'elemental') {
      // Elemental wing0/wing1 are orbiting rune rings, not wing membranes; all other wing rigs seat them on the back.
      const w = sockets.filter((s) => s.kind === 'wing').map((s) => s.attach).sort();
      assert.deepEqual(w, ['wing0', 'wing1'], `${m.id}: two wing sockets`);
      winged++;
    }
    const rig = tpl.group.userData.rig;
    assert.ok(rig && (MONSTER_BODIES as readonly string[]).includes(rig.bodyPlan), `${m.id}: rig metadata recorded`);
  }
  const avgMeshes = meshSum / mons.length, avgTris = triSum / mons.length;
  assert.ok(avgMeshes <= 30, `average draw calls ${avgMeshes.toFixed(2)} <= 30`);
  assert.ok(avgTris <= 6912, `average triangles ${avgTris.toFixed(0)} <= 6912`);
  assert.ok(horned > 20 && winged > 20 && clawed === mons.length, 'socket coverage across the roster');
  assert.ok(maxMeshes <= 60 && maxTris <= 13000, `worst creature ${maxMeshes} draw calls / ${maxTris} tris`);
  clearMonsterTemplates();
});

test('holiday bosses use the shared rigs, sockets and 4K material pipeline, and keep the weak point', () => {
  setMonsterTexQuality('low');
  assert.equal(HOLIDAY_BOSSES.length, 11);
  for (const hb of HOLIDAY_BOSSES) {
    const tpl = getHolidayTemplate(hb);
    assert.equal(getHolidayTemplate(hb), tpl, `${hb.id}: cached template`);
    const rig = tpl.group.userData.rig;
    assert.ok(rig && (MONSTER_BODIES as readonly string[]).includes(rig.bodyPlan), `${hb.id}: built on one of the 8 creature rigs`);
    assert.equal(rig.holidayKit, hb.kit, `${hb.id}: rig records its holiday kit`);
    assert.ok(tpl.head && tpl.jaw, `${hb.id}: has the shared detailed head and jaw`);
    const sockets = (tpl.group.userData.sockets ?? []) as Sock[];
    assert.ok(sockets.some((s) => s.kind === 'claw'), `${hb.id}: socketed claws from the shared rig`);
    for (const s of sockets) assertSeated(tpl, s, `${hb.id}/holiday`);
    const weak = tpl.group.getObjectByName('weak') as THREE.Mesh;
    assert.ok(weak && weak.isMesh, `${hb.id}: has a glowing "weak" mesh`);
    const wm = weak.material as THREE.MeshStandardMaterial;
    assert.ok(wm.emissive && wm.emissiveIntensity > 1, `${hb.id}: weak point glows`);
    const c = count(tpl);
    assert.ok(c.meshes >= 14 && c.mats <= 9, `${hb.id}: ${c.meshes} meshes, ${c.mats} materials`);
    assert.ok(c.tris > 300 && c.tris < 9000, `${hb.id}: ${c.tris} triangles`);
    let textured = false;
    tpl.group.traverse((o) => {
      const me = o as THREE.Mesh;
      if (!me.isMesh) return;
      const mat = me.material as THREE.MeshStandardMaterial;
      if (mat.map && mat.normalMap) textured = true;
    });
    assert.ok(textured, `${hb.id}: uses the 4K monster material sets`);
    assert.ok(tpl.height >= 2.5 && tpl.height <= 4.5, `${hb.id}: height ${tpl.height}`);
  }
  // Signature pieces keep their themed sockets: stag antlers, clockdrake wings + horns.
  const stag = getHolidayTemplate(HOLIDAY_BOSSES.find((b) => b.kit === 'stag')!);
  const stagKinds = new Set(((stag.group.userData.sockets ?? []) as Sock[]).map((s) => s.kind));
  assert.ok(stagKinds.has('antler'), 'stag holiday boss has socketed antlers');
  const drake = getHolidayTemplate(HOLIDAY_BOSSES.find((b) => b.kit === 'clockdrake')!);
  const drakeKinds = ((drake.group.userData.sockets ?? []) as Sock[]).map((s) => s.kind);
  assert.ok(drakeKinds.filter((k) => k === 'wing').length === 2, 'clockdrake has two socketed wings');
  assert.ok(drakeKinds.filter((k) => k === 'horn').length >= 2, 'clockdrake has socketed horns');
  assert.ok(drake.floats, 'clockdrake hovers on the flyer rig');
});
