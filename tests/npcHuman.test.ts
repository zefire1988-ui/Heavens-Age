// Regression tests for the human service NPC figures.
// 1. Every service NPC is a skinned human skeleton (pelvis, spine, chest, neck, head, shoulders, upper and lower
//    arms, hands, thighs, shins, feet) with the height and proportions of a person at hero scale.
// 2. The old placeholder body (robe cylinder, ball head, trim ring, gem) is gone from both the citadel and town
//    builders; each NPC keeps only small glow marker above the head.
// 3. Each role has its own readable outfit, held props, gender and build; low tier is lighter.
// 4. Every NPC stays one skeleton with a few shared-material draws, feet on the floor, turns to the player when
//    close and settles back when the player leaves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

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

import * as THREE from 'three';
import { buildCitadel } from '../src/world/citadel';
import { makeTownConifer } from '../src/world/world';
import { CONTINENTS } from '../shared/constants';
import { makeHelpers } from '../src/world/buildings';
import { NPC_MODEL_FEET_Y } from '../src/world/floorField';
import { NpcRig, addNpcFigure, npcLookFor, npcLookKey, npcGenderFor, BONE_NAMES, NPC_FEET_OFFSET } from '../src/entities/npcRig';

const ROLES = ['job', 'healer', 'forge', 'bank', 'shop', 'equipment', 'stones', 'mailbox', 'quest', 'guild', 'arena', 'daily', 'holiday'] as const;
const NAMES = ['Jarl Hallvard', 'Mender Astrild', 'Smith Brokk', 'Keeper Yrsa', 'Trader Orin', 'Armorer Halstein', 'Runemaster Edda', 'Courier Vifil', 'Saga Keeper Inga', 'Steward Eir', 'Herald Tyr', 'Herald Dagmar', 'Festival Keeper Sol'];

function buildCitadelAt(id: number) {
  const g = new THREE.Group();
  const t = { id: 'test_cap_' + id, name: 'Testhold', continent: id, capital: true, x: 0, y: 0, z: 0, desc: '' } as any;
  const ctx: any = {
    helpers: makeHelpers(), spin: [], npcs: [], ownedTownId: null, owner: null, event: null,
    conifer: (parent: THREE.Object3D, x: number, y: number, z: number, height: number, snowy: boolean, tint: number) => {
      const tr = makeTownConifer(height, snowy, tint, x + z); tr.position.set(x, y, z); parent.add(tr);
    }
  };
  buildCitadel(g, t, CONTINENTS[id], ctx);
  g.updateMatrixWorld(true);
  return { g, ctx };
}

test('NPC figure is a real human skeleton with human proportions at hero scale', () => {
  for (let i = 0; i < ROLES.length; i++) {
    const rig = new NpcRig(ROLES[i], NAMES[i], 'high');
    // Human joint chain: pelvis, spine, chest, neck, head; arms; legs.
    for (const b of ['pelvis', 'spine', 'chest', 'neck', 'head', 'shoulderL', 'upperArmL', 'lowerArmL', 'handL', 'shoulderR', 'upperArmR', 'lowerArmR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR']) {
      assert.ok(rig.bones[b as keyof typeof rig.bones] instanceof THREE.Bone, `${ROLES[i]}: missing joint ${b}`);
    }
    assert.equal(rig.skeleton.bones.length, BONE_NAMES.length);
    assert.equal(rig.bones.head.parent, rig.bones.neck);
    assert.equal(rig.bones.neck.parent, rig.bones.chest);
    assert.equal(rig.bones.chest.parent, rig.bones.spine);
    assert.equal(rig.bones.spine.parent, rig.bones.pelvis);
    assert.equal(rig.bones.handR.parent, rig.bones.lowerArmR);
    assert.equal(rig.bones.footL.parent, rig.bones.shinL);
    // Height: head top (without hat) sits at 1.7-1.95 m, the whole figure (hat/staff) stays under 2.4 m.
    let allTop = 0, bottom = 1e9;
    for (const m of rig.meshes) {
      m.geometry.computeBoundingBox();
      const bb = m.geometry.boundingBox!;
      allTop = Math.max(allTop, bb.max.y); bottom = Math.min(bottom, bb.min.y);
    }
    const s = rig.look.height;
    assert.ok(s >= 0.96 && s <= 1.08, `${ROLES[i]}: height ${s}`);
    // Head joint sits on the skeleton chain (no scaling): ~1.58 m on a person, so the crown is ~1.7-1.95 m.
    const headY = rig.bones.pelvis.position.y + rig.bones.spine.position.y + rig.bones.chest.position.y + rig.bones.neck.position.y + rig.bones.head.position.y;
    assert.ok(headY * s >= 1.48 && headY * s <= 1.72, `${ROLES[i]}: head joint at ${(headY * s).toFixed(2)} m`);
    assert.ok(allTop * s <= 2.5, `${ROLES[i]}: figure with hat/prop reaches ${(allTop * s).toFixed(2)} m`);
    assert.ok(bottom * s >= -0.02 && bottom * s <= 0.03, `${ROLES[i]}: lowest point ${(bottom * s).toFixed(3)} m (feet must rest on the floor)`);
    // Few draws: one shared-material skinned mesh per material (face, skin, cloth, metal, hair).
    assert.ok(rig.meshes.length >= 4 && rig.meshes.length <= 5, `${ROLES[i]}: ${rig.meshes.length} skinned draws`);
    assert.ok(rig.meshes.every((m) => m instanceof THREE.SkinnedMesh), 'figure parts must be skinned meshes');
    const st = rig.statsOf();
    assert.ok(st.draws <= 5, `${ROLES[i]}: ${st.draws} draws`);
    assert.ok(st.bones === 19, 'figure needs the 19 human joints');
  }
});

test('citadel and town builders use the human figure and the old placeholder body is gone', () => {
  const { ctx } = buildCitadelAt(0);
  assert.ok(ctx.npcs.length >= 13);
  for (const n of ctx.npcs) {
    assert.ok(n.rig instanceof NpcRig, `${n.id}: no human rig`);
    // No old robe cylinder (height 1.35), no ball head, no trim ring or gem sphere as direct children.
    let legacy = 0;
    for (const c of n.group.children) {
      const mesh = c as THREE.Mesh;
      if (!mesh.isMesh || (mesh as any).isSkinnedMesh) continue;
      const geo = mesh.geometry as THREE.CylinderGeometry;
      if (geo.type === 'CylinderGeometry' && Math.abs((geo.parameters?.height ?? 0) - 1.35) < 1e-6) legacy++;
      if (geo.type === 'SphereGeometry' && Math.abs(((geo.parameters as any)?.radius ?? 0) - 0.2) < 1e-6) legacy++;
    }
    assert.equal(legacy, 0, `${n.id}: old placeholder body piece is back`);
    // Small glow marker stays above the head and is never bigger than before.
    const sprites: THREE.Sprite[] = n.group.children.filter((c: any) => c.isSprite && c.userData.npcMarker);
    assert.equal(sprites.length, 1, `${n.id}: expected one glow marker`);
    assert.ok(sprites[0].scale.x <= 2.2, `${n.id}: marker glow ${sprites[0].scale.x.toFixed(2)} m`);
    const marker = sprites[0].position.y;
    const floor = n.y;
    assert.ok(n.group.position.y + marker > floor - 0.225 + 1.85, `${n.id}: marker is not above the head`);
    assert.ok(n.group.userData.decor === true, `${n.id}: NPC group must stay decor`);
    assert.ok(n.group.rotation.y !== undefined, `${n.id}: facing yaw missing`);
  }
  // Source: the old robe/sphere/gem body is removed from both files.
  const cit = readFileSync(new URL('../src/world/citadel.ts', import.meta.url), 'utf8');
  const wld = readFileSync(new URL('../src/world/world.ts', import.meta.url), 'utf8');
  assert.ok(!/npc_robe_/.test(cit) && !/npc_robe_/.test(wld), 'old npc_robe material is back');
  assert.ok(!/'npc_' \+ d\.type/.test(wld) && !/'npc_trim_'/.test(cit), 'old plain-colour NPC body material is back');
  assert.ok(/addNpcFigure\(/.test(cit) && /addNpcFigure\(/.test(wld), 'both builders must add the human figure');
  // Town builder pushes the rig as well.
  assert.ok(/this\.npcs\.push\(\{[\s\S]*?group: ng, rig \}\)/.test(wld), 'town NPCs must keep their rig for the idle / turn update');
  // Feet offset stays in step with the floor seating code.
  assert.ok(Math.abs(NPC_FEET_OFFSET - NPC_MODEL_FEET_Y) < 1e-9, 'npc figure feet offset drifted from floorField.NPC_MODEL_FEET_Y');
});

test('each service role looks different, women look like women and men like men', () => {
  const sigs = new Set<string>();
  const props = new Set<string>();
  const hats = new Set<string>();
  const cloths = new Set<number>();
  const tris: number[] = [];
  for (let i = 0; i < ROLES.length; i++) {
    const look = npcLookFor(ROLES[i], NAMES[i]);
    const sig = npcLookKey(look);
    assert.ok(!sigs.has(sig), `${ROLES[i]}: duplicate look signature`);
    sigs.add(sig);
    props.add(look.prop); hats.add(look.hat); cloths.add(look.cloth);
    const rig = new NpcRig(ROLES[i], NAMES[i], 'high');
    tris.push(rig.statsOf().triangles);
    assert.ok(rig.statsOf().triangles > 1500, `${ROLES[i]}: figure too simple (${rig.statsOf().triangles} tris)`);
  }
  assert.equal(sigs.size, ROLES.length);
  assert.ok(props.size >= 6, `expected several held props, got ${props.size}`);
  assert.ok(hats.size >= 6, `expected several hats/hoods, got ${hats.size}`);
  assert.equal(cloths.size, ROLES.length, 'every role needs its own main cloth colour');
  assert.ok(new Set(tris).size >= 10, 'role outfits should differ in geometry, not only colour');
  // Gender by name: the named women are women, the named men are men.
  for (const f of ['Mender Astrild', 'Keeper Yrsa', 'Runemaster Edda', 'Saga Keeper Inga', 'Steward Eir', 'Herald Dagmar', 'Festival Keeper Sol', 'Warden Sigrun']) {
    assert.equal(npcGenderFor(f), 'f', f);
    const look = npcLookFor('quest', f);
    assert.equal(look.gender, 'f'); assert.equal(look.beard, false);
    assert.ok(look.hairStyle !== 'short' && look.hairStyle !== 'bald', `${f}: woman should have long or tied hair`);
  }
  for (const m of ['Jarl Hallvard', 'Smith Brokk', 'Armorer Halstein', 'Courier Vifil', 'Herald Tyr', 'Lore Keeper Ottar', 'Trader Orin']) {
    assert.equal(npcGenderFor(m), 'm', m);
    const look = npcLookFor('forge', m);
    assert.equal(look.gender, 'm');
    assert.ok(look.build > 0.95, `${m}: man should have the broader build`);
  }
  assert.equal(npcLookFor('forge', 'Smith Brokk').beard, true, 'the smith should keep his beard');
  // The two quest NPCs (woman quest giver, man chronicler) read differently.
  assert.notEqual(npcLookKey(npcLookFor('quest', 'Saga Keeper Inga')), npcLookKey(npcLookFor('quest', 'Lore Keeper Ottar')));
  assert.ok(npcLookFor('quest', 'Lore Keeper Ottar').build > npcLookFor('quest', 'Saga Keeper Inga').build, 'men are broader than women');
});

test('low tier uses the same small draw count with much lighter geometry', () => {
  for (let i = 0; i < ROLES.length; i++) {
    const hi = new NpcRig(ROLES[i], NAMES[i], 'high');
    const lo = new NpcRig(ROLES[i], NAMES[i], 'low');
    assert.ok(lo.statsOf().triangles < hi.statsOf().triangles * 0.72, `${ROLES[i]}: low tier tris ${lo.statsOf().triangles} vs high ${hi.statsOf().triangles}`);
    assert.ok(lo.statsOf().draws <= hi.statsOf().draws && lo.statsOf().draws <= 5, `${ROLES[i]}: low tier draws ${lo.statsOf().draws}`);
  }
});

test('NPC idles, turns to face the player when close and settles back when the player leaves', () => {
  const g = new THREE.Group();
  g.rotation.y = 0.4;
  const rig = addNpcFigure(g, { type: 'holiday', name: 'Festival Keeper Sol', color: 0xff8ac8, detail: 'low' });
  assert.equal(rig.detail, 'low');
  // Idle: the chest bone moves over time.
  const chest = rig.bones.chest;
  rig.update(0.016, 1.0, 20, 20, g.rotation.y);
  const r1 = chest.rotation.x;
  rig.update(0.016, 2.2, 20, 20, g.rotation.y);
  assert.notEqual(chest.rotation.x, r1, 'idle breathing must move the chest');
  assert.equal(rig.group.rotation.y, 0, 'far player keeps the rest facing');
  // Player in front-left: the figure turns toward the player.
  for (let i = 0; i < 90; i++) rig.update(0.016, 5 + i * 0.016, -1.5, 2.0, g.rotation.y);
  const want = Math.atan2(-1.5, 2.0) - g.rotation.y;
  assert.ok(Math.abs(rig.group.rotation.y - want) < 0.08, `turn ${rig.group.rotation.y.toFixed(2)} vs ${want.toFixed(2)}`);
  // Player leaves: the figure settles back to its rest facing.
  for (let i = 0; i < 220; i++) rig.update(0.016, 9 + i * 0.016, 12, 12, g.rotation.y);
  assert.ok(Math.abs(rig.group.rotation.y) < 0.05, `settle ${rig.group.rotation.y.toFixed(3)}`);
  const src = readFileSync(new URL('../src/world/world.ts', import.meta.url), 'utf8');
  assert.ok(/rig\.update\(dt, time, px - n\.x, pz - n\.z, n\.group\.rotation\.y\)/.test(src), 'world update must drive the NPC rigs');
});
