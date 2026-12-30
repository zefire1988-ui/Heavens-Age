// Regression tests for tap / click to interact with NPCs and the citadel teleport crystal:
// - one pointer ray checks NPCs and the crystal first, then monsters, then the ground;
// - only a target inside the prompt range reacts; an out of range hit does nothing;
// - tap and click call the one existing interact() path (same as the E key and the prompt button);
// - the pick ray runs once on a short tap or click release only (no per-frame raycast, drag and hold unchanged).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { pickTapInteract, NPC_TALK_RANGE, type CrystalPick } from '../src/core/tapInteract';
import { COURT_PROPS } from '../shared/citadelSpec';
import type { NpcInfo } from '../src/world/world';

const srcGame = readFileSync(new URL('../src/core/game.ts', import.meta.url), 'utf8');
const srcPick = readFileSync(new URL('../src/core/tapInteract.ts', import.meta.url), 'utf8');
const srcInput = readFileSync(new URL('../src/core/input.ts', import.meta.url), 'utf8');
const srcUi = readFileSync(new URL('../src/ui/ui.ts', import.meta.url), 'utf8');
const srcWorld = readFileSync(new URL('../src/world/world.ts', import.meta.url), 'utf8');
const srcCrystal = readFileSync(new URL('../src/world/teleportCrystal.ts', import.meta.url), 'utf8');

const W = 1000, H = 1000;
const fnBody = (src: string, signature: string): string => {
  const at = src.indexOf(signature);
  assert.ok(at >= 0, `source has ${signature}`);
  const open = src.indexOf('{', at + signature.length - 1);
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(open, i + 1); }
  }
  throw new Error(`unclosed body for ${signature}`);
};

function setup() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 200);
  camera.position.set(0, 5, 12); camera.lookAt(0, 1.5, 0); camera.updateMatrixWorld(true);
  const raycaster = new THREE.Raycaster();
  const screen = (x: number, y: number, z: number): { sx: number; sy: number } => {
    const v = new THREE.Vector3(x, y, z).project(camera);
    return { sx: (v.x * 0.5 + 0.5) * W, sy: (-v.y * 0.5 + 0.5) * H };
  };
  return { scene, camera, raycaster, screen };
}
function npcAt(x: number, z: number, y = 1.5): NpcInfo {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.2, 1.0), new THREE.MeshBasicMaterial());
  body.position.y = y;
  group.add(body);
  return { id: `n_${x}_${z}`, name: 'Smith', type: 'forge', x, y: 0, z, townId: 't', group };
}
function crystalAt(x: number, z: number, y = 1.5): CrystalPick {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  const shell = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.2, 1.0), new THREE.MeshBasicMaterial());
  shell.position.y = y;
  group.add(shell);
  return { group, townId: 't', x, z };
}

test('pick: a tap on an NPC in talk range returns that NPC; a tap on the crystal in range returns the crystal', () => {
  const { scene, camera, raycaster, screen } = setup();
  const npc = npcAt(0, 0); const crystal = crystalAt(0, 0);
  scene.add(npc.group, crystal.group); scene.updateMatrixWorld(true);
  const p = screen(0, 1.5, 0);
  // Only the NPC is in the ray.
  let r = pickTapInteract(raycaster, camera, p.sx, p.sy, [npc], [], 3.0, 0, W, H);
  assert.equal(r.hit, true); assert.equal(r.npc, npc); assert.equal(r.crystal, null, 'NPC hit, hero 3.0 m away');
  // Only the crystal is in the ray.
  r = pickTapInteract(raycaster, camera, p.sx, p.sy, [], [crystal], 5.0, 0, W, H);
  assert.equal(r.hit, true); assert.equal(r.crystal, crystal); assert.equal(r.npc, null, 'crystal hit, hero 5.0 m away');
  // The prompt ranges are the shared ones: NPC 4.0 m, crystal 5.5 m.
  assert.equal(NPC_TALK_RANGE, 4.0, 'NPC talk range matches the prompt');
  assert.equal(COURT_PROPS.teleportCrystal.interactRadius, 5.5, 'crystal interact radius matches the prompt');
  r = pickTapInteract(raycaster, camera, p.sx, p.sy, [npc], [], 3.99, 0, W, H);
  assert.equal(r.npc, npc, 'just inside NPC talk range');
  r = pickTapInteract(raycaster, camera, p.sx, p.sy, [], [crystal], 5.49, 0, W, H);
  assert.equal(r.crystal, crystal, 'just inside crystal range');
});

test('pick: out of range does nothing (hit is true, no target), and a ray that misses both lets monsters and ground run', () => {
  const { scene, camera, raycaster, screen } = setup();
  const npc = npcAt(0, 0); const crystal = crystalAt(0, 0);
  scene.add(npc.group, crystal.group); scene.updateMatrixWorld(true);
  const p = screen(0, 1.5, 0);
  // Out of range: the ray touched the interactable, so the caller must stop (no move, no attack, no prompt action).
  let r = pickTapInteract(raycaster, camera, p.sx, p.sy, [npc], [], 4.01, 0, W, H);
  assert.equal(r.hit, true, 'ray touched the NPC'); assert.equal(r.npc, null, 'NPC out of talk range gives no target');
  assert.equal(r.crystal, null);
  r = pickTapInteract(raycaster, camera, p.sx, p.sy, [], [crystal], 5.51, 0, W, H);
  assert.equal(r.hit, true, 'ray touched the crystal'); assert.equal(r.crystal, null, 'crystal out of range gives no target');
  assert.equal(r.npc, null);
  // A tap on empty ground does not hit an interactable, so monsters and the ground are checked next.
  const empty = screen(0, 0, 0);
  r = pickTapInteract(raycaster, camera, empty.sx, empty.sy + 120, [npc], [crystal], 0, 0, W, H);
  assert.equal(r.hit, false, 'no NPC or crystal on the ray'); assert.equal(r.npc, null); assert.equal(r.crystal, null);
  // Corner pixel: misses every interactable too.
  r = pickTapInteract(raycaster, camera, 5, 5, [npc], [crystal], 0, 0, W, H);
  assert.equal(r.hit, false, 'corner tap misses NPC and crystal');
});

test('pick order: the nearest NPC or crystal along the one ray wins; NPCs and crystal are checked before monsters and ground', () => {
  const { scene, camera, raycaster, screen } = setup();
  // Camera at +z looks toward -z: the object at z = +1 is nearer than the one at z = -1.
  const frontNpc = npcAt(0, 1); const backCrystal = crystalAt(0, -1);
  scene.add(frontNpc.group, backCrystal.group); scene.updateMatrixWorld(true);
  const p = screen(0, 1.5, 0);
  let r = pickTapInteract(raycaster, camera, p.sx, p.sy, [frontNpc], [backCrystal], 0, 0, W, H);
  assert.equal(r.hit, true); assert.equal(r.npc, frontNpc, 'near NPC in front of crystal wins'); assert.equal(r.crystal, null);
  // Swap depth: crystal in front of NPC.
  scene.clear();
  const frontCrystal = crystalAt(0, 1); const backNpc = npcAt(0, -1);
  scene.add(frontCrystal.group, backNpc.group); scene.updateMatrixWorld(true);
  r = pickTapInteract(raycaster, camera, p.sx, p.sy, [backNpc], [frontCrystal], 0, 0, W, H);
  assert.equal(r.hit, true); assert.equal(r.crystal, frontCrystal, 'near crystal in front of NPC wins'); assert.equal(r.npc, null);
  // Pick order in the click handler: pick ray, then monsters, then the ground.
  const click = fnBody(srcGame, 'private handleClick(sx: number, sy: number): void');
  const iPick = click.indexOf('pickTapInteract('), iMob = click.indexOf('this.mobAtScreen(sx, sy)'), iGround = click.indexOf('this.groundPointAt(sx, sy)');
  assert.ok(iPick >= 0 && iMob > iPick && iGround > iMob, 'handleClick checks NPCs and crystal, then monsters, then ground');
  assert.ok(/if \(pick\.hit\) \{[\s\S]*?return;[\s\S]*?\}\s*\}/.test(click), 'a hit on an interactable returns before monsters and ground (out of range does nothing)');
  assert.ok(click.indexOf('this.interact()') > iPick && click.indexOf('this.interact()') < iMob, 'in range calls interact() before monsters and ground');
});

test('tap and click share the one interact path (E key and prompt button), with no second copy of the talk or crystal logic', () => {
  const click = fnBody(srcGame, 'private handleClick(sx: number, sy: number): void');
  // Same targets and same interact() call as the prompt button and the E key.
  assert.ok(/if \(pick\.npc\) \{ this\.interactTarget = this\.npcTarget\(pick\.npc\); this\.interact\(\); \}/.test(click), 'NPC tap sets the NPC target and calls interact()');
  assert.ok(/else if \(pick\.crystal\) \{ this\.interactTarget = this\.crystalTarget\(pick\.crystal\.townId\); this\.interact\(\); \}/.test(click), 'crystal tap sets the crystal target and calls interact()');
  assert.equal((srcGame.match(/this\.interact\(\)/g) ?? []).length, 3, 'three callers only: E key, handleClick NPC/crystal pick (2 calls in one block)');
  const interact = fnBody(srcGame, 'interact(): void');
  assert.ok(/if \(t\.type === 'crystal'\) \{ this\.ui\?\.openService\('teleport', 'Teleport Crystal', ''\); return; \}/.test(interact), 'interact() still opens the teleport panel in one place');
  assert.ok(/if \(t\.npcType === 'job'\) this\.openJobMaster\(t\.npcName \?\? 'Job Master'\);\s*this\.ui\?\.openService\(t\.npcType, t\.npcName \?\? '', t\.townId \?\? ''\);/.test(interact), 'interact() still opens the NPC service in one place');
  assert.ok(!/openService|openJobMaster|teleportToCrystal|\.ui\b/.test(srcPick), 'the pick helper has no talk, teleport or UI logic of its own');
  assert.ok(!/openService|openJobMaster/.test(click), 'handleClick has no second copy of the NPC or crystal logic');
  // Prompt and E key are unchanged.
  assert.ok(/if \(this\.input\.keyPressed\('KeyE'\)\) this\.interact\(\);/.test(srcGame), 'E key still calls interact()');
  assert.ok(/this\.elPrompt\.addEventListener\('click', \(\) => \{ this\.game\?\.interact\(\); \}\);/.test(srcUi), 'prompt button still calls interact()');
  assert.ok(/q\('touch-interact'\)\.addEventListener\('click', \(\) => this\.game\?\.interact\(\)\);/.test(srcUi), 'touch interact button still calls interact()');
  // Prompt range is the same one used for taps: NPC range constant and shared crystal radius.
  assert.ok(/nearestNpc\(this\.pos\.x, this\.pos\.z, NPC_TALK_RANGE\)/.test(srcGame), 'prompt uses NPC_TALK_RANGE');
  assert.ok(/nearestCrystal\(this\.pos\.x, this\.pos\.z, COURT_PROPS\.teleportCrystal\.interactRadius\)/.test(srcGame), 'prompt uses the crystal interact radius');
  assert.ok(/<= NPC_TALK_RANGE/.test(srcPick) && /<= COURT_PROPS\.teleportCrystal\.interactRadius/.test(srcPick), 'tap pick uses the same two ranges');
});

test('one pointer raycast only on a short tap or click release; drag, hold and per-frame updates stay unchanged', () => {
  // One reused raycaster, one ray per pick, no raycast in the frame update.
  assert.equal((srcGame.match(/new THREE\.Raycaster\(/g) ?? []).length, 1, 'one reused raycaster field');
  assert.equal((srcPick.match(/intersectObjects\(/g) ?? []).length, 1, 'one intersectObjects call in the pick helper');
  assert.ok(!/Raycaster|intersectObjects/.test(fnBody(srcGame, 'private handleClick(sx: number, sy: number): void')), 'handleClick itself makes no extra raycast');
  assert.ok(!/Raycaster|intersectObjects|pickTapInteract/.test(fnBody(srcGame, 'private updatePlayer(dt: number, time: number): void')), 'no pick in updatePlayer');
  assert.ok(!/Raycaster|intersectObjects|pickTapInteract/.test(fnBody(srcGame, 'private updateInteraction(): void')), 'no pick in updateInteraction (prompt stays distance based)');
  assert.equal((srcGame.match(/pickTapInteract\(/g) ?? []).length, 1, 'the pick runs from one place only');
  // The click handler runs on the same short tap/click signal as before, which is set on release only.
  assert.ok(/if \(this\.input\.attackPressed\) \{\s*if \(this\.input\.clickX >= 0\) this\.handleClick\(this\.input\.clickX, this\.input\.clickY\); else this\.basicAttack\(\);/.test(fnBody(srcGame, 'update(dt: number, time: number, frameNo: number): void')), 'tap and click use the same short tap/click signal');
  assert.ok(/if \(this\.leftDown && this\.dragMoved < 6 && this\.enabled\) \{ this\.attackPressed = true; this\.clickX = e\.clientX; this\.clickY = e\.clientY; \}/.test(srcInput), 'desktop click still fires only on a short left-button release');
  assert.ok(/if \(this\.touchCount === 1 && this\.tapMoved < 12 && performance\.now\(\) - this\.tapStart < 380 && this\.enabled\) \{\s*this\.attackPressed = true; this\.clickX = this\.tapX; this\.clickY = this\.tapY;/.test(srcInput), 'phone tap still fires only on a short one-finger release');
  assert.ok(/this\.mouseDX \+= dx \* 1\.7; this\.mouseDY \+= dy \* 1\.7;/.test(srcInput), 'touch drag still orbits the camera');
  // Crystal glow pool and halo are not tap targets, so a tap on the paving near the crystal still moves the hero.
  assert.ok(/pool\.userData\.noPick = true;/.test(srcCrystal) && /halo\.userData\.noPick = true;/.test(srcCrystal), 'crystal pool and halo are skipped by the pick');
  assert.ok(/if \(obj\.userData && obj\.userData\.noPick\) continue;/.test(srcPick), 'pick helper skips noPick objects');
  // World exposes the crystal groups for the pick.
  assert.ok(/crystalTargets\(\): \{ group: THREE\.Group; townId: string; x: number; z: number \}\[\]/.test(srcWorld), 'world exposes crystal groups with town and position');
});
