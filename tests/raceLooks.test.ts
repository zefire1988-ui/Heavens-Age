// New playable race tests: race ids round-trip through raceById and a save load; every race renders on all 16 class
// looks with no missing head part and no extra draw call; human and the four original races keep their exact look
// (human head, face and gear triangle counts match the recorded baseline).
import test from 'node:test';
import assert from 'node:assert/strict';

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

// Node has no localStorage; a simple map backs the save fallback path.
const ls = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (ls.has(k) ? ls.get(k)! : null),
  setItem: (k: string, v: string) => { ls.set(k, String(v)); },
  removeItem: (k: string) => { ls.delete(k); },
  clear: () => { ls.clear(); }
};

import * as THREE from 'three';
import { HeroRig } from '../src/entities/rig';
import { CLASS_LOOKS, ADVENTURER_LOOK } from '../src/entities/classLook';
import { RACES, raceById, type RaceId } from '../shared/races';
import { RACE_VISUALS, NEW_RACES } from '../src/entities/raceLook';
import { newSave, saveGame, loadSave, normalizeSave } from '../src/systems/save';

const ALL_LOOKS = [...CLASS_LOOKS, ADVENTURER_LOOK];
const OLD_RACES = ['human', 'stonekin', 'frostborn', 'skyborn'] as const;

// Recorded on main 4f8769e before the race work: human total triangles and draw calls per class look.
const HUMAN_BASE: Record<'high' | 'low', Record<string, [number, number]>> = {
  high: {
    mercenary: [34005, 39], blademaster: [34595, 42], master_swordsman: [38555, 43], magician: [32323, 38],
    elemental_keeper: [32957, 40], ascended_druid: [34385, 35], archer: [31674, 38], ranger: [33067, 40],
    grove_keeper: [33779, 39], priest: [32925, 36], caelum: [33189, 40], noctis: [33040, 38],
    summoner: [33081, 38], beastmaster: [35899, 40], celestial_herder: [33873, 39], adventurer: [34005, 39]
  },
  low: {
    mercenary: [17458, 38], blademaster: [16716, 41], master_swordsman: [18406, 40], magician: [14620, 36],
    elemental_keeper: [15476, 37], ascended_druid: [16202, 34], archer: [14520, 37], ranger: [15640, 39],
    grove_keeper: [15778, 37], priest: [14826, 35], caelum: [15476, 37], noctis: [15350, 37],
    summoner: [14622, 36], beastmaster: [16582, 38], celestial_herder: [15164, 36], adventurer: [17458, 38]
  }
};

function makeRig(look: typeof ALL_LOOKS[number], detail: 'high' | 'low', race: string): HeroRig {
  return new HeroRig(look.id === 'adventurer' ? null : look.lineId, look.id === 'adventurer' ? 0 : look.tier, null, { detail, race });
}

test('new race ids round-trip through raceById and raceById falls back to human', () => {
  assert.deepEqual([...NEW_RACES], ['starlit', 'vashkari', 'cairnfolk']);
  for (const id of ['starlit', 'vashkari', 'cairnfolk'] as RaceId[]) {
    const r = raceById(id);
    assert.equal(r.id, id);
    assert.ok(RACES.some((x) => x.id === id));
    assert.ok(r.name.length > 2 && r.home.length > 2 && r.desc.length > 20, `${id} text`);
    assert.ok(/^#[0-9a-f]{6}$/i.test(r.accent), `${id} accent`);
  }
  assert.equal(raceById('starlit').name, 'Starlit');
  assert.equal(raceById('vashkari').name, 'Vashkari');
  assert.equal(raceById('cairnfolk').name, 'Cairnfolk');
  assert.equal(raceById('old_unknown').id, 'human');
  assert.equal(raceById('').id, 'human');
  assert.equal(raceById(null).id, 'human');
  assert.equal(raceById(42).id, 'human');
  for (const id of OLD_RACES) assert.equal(raceById(id).id, id, `${id} stays`);
});

test('each new race id survives a real save load; old and bad saves fall back to human', async () => {
  for (const id of NEW_RACES) {
    const save = newSave('Nova');
    assert.equal(save.race, 'human', 'new save defaults to human');
    save.race = id;
    await saveGame(save);
    const loaded = await loadSave();
    assert.equal(loaded?.race, id, `${id} round-trips through save load`);
    assert.equal(loaded?.name, 'Nova');
  }
  const raw = JSON.parse(JSON.stringify(newSave('Old Hero')));
  delete raw.race;
  const oldLoaded = normalizeSave(raw)!;
  assert.equal(oldLoaded.race, 'human', 'old save without race loads as human');
  const bad = { ...newSave('Bad Race'), race: 'nobody' };
  await saveGame(bad);
  assert.equal((await loadSave())?.race, 'human', 'unknown race id loads as human');
});

test('human and the four original races keep the base look and the exact baseline triangle and draw counts', () => {
  for (const id of OLD_RACES) assert.equal(RACE_VISUALS[id], null, `${id} is still label-only`);
  for (const detail of ['high', 'low'] as const) {
    for (const look of ALL_LOOKS) {
      const base = HUMAN_BASE[detail][look.id];
      assert.ok(base, `missing human baseline for ${detail}/${look.id}`);
      const rig = makeRig(look, detail, 'human');
      assert.equal(rig.stats.triangles, base[0], `human ${detail}/${look.id} triangles`);
      assert.equal(rig.stats.meshDraws, base[1], `human ${detail}/${look.id} draws`);
      // Human head and face stay untouched: face mesh 831 triangles, head skin bin 712 triangles on the high rig.
      if (detail === 'high' && look.id === 'mercenary') {
        const core = (rig as any).headCoreGroup as THREE.Group;
        const faceMesh = core.children.find((c) => (c as THREE.Mesh).isMesh && (c as THREE.Mesh).material === rig.mats.face) as THREE.Mesh;
        const skinMesh = core.children.find((c) => (c as THREE.Mesh).isMesh && (c as THREE.Mesh).material === rig.mats.skin) as THREE.Mesh;
        assert.equal(faceMesh.geometry.attributes.position.count / 3, 831, 'human face triangles');
        assert.equal(skinMesh.geometry.attributes.position.count / 3, 712, 'human head skin triangles');
      }
      rig.dispose();
    }
  }
  // The old label-only races also render the exact human geometry and draws on every look.
  for (const race of ['stonekin', 'frostborn', 'skyborn'] as const) {
    for (const detail of ['high', 'low'] as const) {
      for (const look of ALL_LOOKS) {
        const rig = makeRig(look, detail, race);
        const base = HUMAN_BASE[detail][look.id];
        assert.equal(rig.stats.triangles, base[0], `${race} ${detail}/${look.id} triangles unchanged`);
        assert.equal(rig.stats.meshDraws, base[1], `${race} ${detail}/${look.id} draws unchanged`);
        rig.dispose();
      }
    }
  }
});

test('every race renders under all 16 class looks with no missing part and no new draw call', () => {
  const races = RACES.map((r) => r.id);
  assert.equal(races.length, 7);
  for (const race of races) {
    for (const look of ALL_LOOKS) {
      const rig = makeRig(look, 'high', race);
      const tag = `${race}/${look.id}`;
      const human = makeRig(look, 'high', 'human');
      assert.equal(rig.race, race, `${tag} race kept`);
      assert.equal(rig.stats.meshDraws, human.stats.meshDraws, `${tag} has no extra draw call`);
      assert.ok(rig.stats.triangles > 15000, `${tag} renders the full hero`);

      // Head parts: face, head skin, sclera, iris, cornea, brows, lips and hair must all be present and finite.
      const headMats = new Set<THREE.Material>();
      let headVerts = 0;
      rig.head.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        headMats.add(mesh.material as THREE.Material);
        const pos = mesh.geometry.attributes.position;
        if (pos) {
          headVerts += pos.count;
          for (let i = 0; i < Math.min(pos.count, 24); i++) {
            assert.ok(Number.isFinite(pos.getX(i)) && Number.isFinite(pos.getY(i)) && Number.isFinite(pos.getZ(i)), `${tag} finite head vertex`);
          }
        }
      });
      assert.ok(headVerts > 500, `${tag} head geometry present`);
      for (const m of [rig.mats.face, rig.mats.skin, rig.mats.eyeWhite, rig.mats.iris, rig.mats.cornea, rig.mats.brow, rig.mats.lip]) {
        assert.ok(headMats.has(m), `${tag} head part with material ${(m as any).name || m.type} present`);
      }
      let hasHair = false;
      rig.root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh && (mesh.material === rig.mats.hair || mesh.material === rig.mats.hairCard || mesh.material === rig.mats.hairShell)) hasHair = true;
      });
      assert.ok(hasHair, `${tag} hair present`);

      const core = (rig as any).headCoreGroup as THREE.Group;
      const faceMesh = core.children.find((c) => (c as THREE.Mesh).isMesh && (c as THREE.Mesh).material === rig.mats.face) as THREE.Mesh;
      const skinMesh = core.children.find((c) => (c as THREE.Mesh).isMesh && (c as THREE.Mesh).material === rig.mats.skin) as THREE.Mesh;
      assert.ok(faceMesh && faceMesh.geometry.attributes.position.count > 0, `${tag} sculpted face mesh`);
      assert.ok(skinMesh && skinMesh.geometry.attributes.position.count > 0, `${tag} head skin mesh`);

      const rv = RACE_VISUALS[race];
      if (rv) {
        assert.equal(rig.mats.iris.uniforms.uInner.value.getHex(), rv.irisInner, `${tag} race iris colour`);
        assert.equal(rig.mats.iris.uniforms.uLid, human.mats.iris.uniforms.uLid, `${tag} iris shares the sclera blink uniform`);
        assert.ok(rig.stats.triangles > human.stats.triangles, `${tag} race marks merged into the skin bin`);
        const color = skinMesh.geometry.attributes.color;
        assert.ok(color, `${tag} skin vertex colours present for marks`);
        let marked = 0;
        for (let i = 0; i < color.count; i++) {
          if (Math.abs(color.getX(i) - 1) > 1e-4 || Math.abs(color.getY(i) - 1) > 1e-4 || Math.abs(color.getZ(i) - 1) > 1e-4) marked++;
        }
        assert.ok(marked > 0, `${tag} has tinted race marks (${marked})`);
      } else {
        assert.equal(rig.mats, human.mats, `${tag} shares the untouched base materials`);
        assert.equal(rig.stats.triangles, human.stats.triangles, `${tag} geometry unchanged`);
      }
      human.dispose();
      rig.dispose();
    }
  }
});
