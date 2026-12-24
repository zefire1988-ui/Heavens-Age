// Class look tests: all 15 Heavens Age classes (5 lines x 3 tiers), each with its own look, weapon and glow.
// 1. Data: 15 looks that match JOB_LINES (ids, names, line, tier, colour), unique silhouette, weapon, glow and background.
// 2. Tier mapping: classLookFor(line, tier) gives the class of that line and tier, clamped; no line gives the adventurer.
// 3. Rig: every class builds on the shared body rig with its look, its weapon kind and its halo; budgets hold per class.
// 4. Gallery: ?classes=1 page source shows all 15 classes as cards with a colour background, name and tier.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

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
import { HeroRig, HAND_FRAME } from '../src/entities/rig';
import { CLASS_LOOKS, ADVENTURER_LOOK, classLookFor, cardBackground, lookById } from '../src/entities/classLook';
import { JOB_LINES } from '../shared/constants';

test('15 class looks: one per class, in line order, with the game names, lines, tiers and colours', () => {
  assert.equal(CLASS_LOOKS.length, 15);
  let k = 0;
  for (const line of JOB_LINES) {
    for (let t = 0; t < 3; t++) {
      const look = CLASS_LOOKS[k++];
      const tier = line.tiers[t];
      assert.equal(look.id, tier.id, 'look id');
      assert.equal(look.name, tier.name, 'look name');
      assert.equal(look.lineId, line.id, 'look line');
      assert.equal(look.lineName, line.name, 'look line name');
      assert.equal(look.tier, t, 'look tier');
      assert.equal(lookById(look.id), look);
    }
  }
});

test('every class has its own silhouette, armour and robe mix, weapon, glow colour and card background', () => {
  const uniq = (xs: string[], label: string): void => { assert.equal(new Set(xs).size, 15, `${label} must be unique per class`); };
  uniq(CLASS_LOOKS.map((l) => l.id), 'id');
  uniq(CLASS_LOOKS.map((l) => l.name), 'name');
  uniq(CLASS_LOOKS.map((l) => l.blurb), 'blurb');
  uniq(CLASS_LOOKS.map((l) => l.weapon), 'weapon');
  uniq(CLASS_LOOKS.map((l) => cardBackground(l)), 'card background');
  // Glow (halo / gem) colours differ between all classes except the one class that carries its glow on the weapon only.
  const glows = CLASS_LOOKS.filter((l) => l.halo !== 'none').map((l) => l.colors.glow);
  assert.equal(new Set(glows).size, glows.length, 'glow colour must be unique per halo');
  for (const l of CLASS_LOOKS) {
    assert.ok(l.blurb.length > 12 && l.blurb.length < 70, `${l.id} blurb length`);
    assert.ok(l.bg[0] !== l.bg[1] && /^#[0-9a-f]{6}$/i.test(l.bg[0]) && /^#[0-9a-f]{6}$/i.test(l.bg[1]), `${l.id} card colours`);
  }
  // Robe and plate mix: the mercenary line stays full plate, the archer line stays light armour, the caster lines have robed forms;
  // the magician and priest lines stay robed, the summoner line mixes a robed form with a plated one.
  assert.ok(CLASS_LOOKS.filter((l) => l.robe).length >= 7 && CLASS_LOOKS.filter((l) => !l.robe).length >= 4, 'gallery robe / plate mix');
  for (const line of JOB_LINES) {
    const looks = CLASS_LOOKS.filter((l) => l.lineId === line.id);
    assert.equal(looks.length, 3);
    if (line.id === 'mercenary') assert.ok(looks.every((l) => !l.robe), 'mercenary line is plate');
    if (line.id === 'archer') assert.ok(looks.every((l) => !l.robe), 'archer line is light armour');
    if (line.id === 'magician' || line.id === 'priest') assert.ok(looks.every((l) => l.robe), `${line.id} line is robed`);
    if (line.id === 'summoner') assert.ok(looks.some((l) => l.robe) && looks.some((l) => !l.robe), 'summoner line mixes robe and plate');
    assert.equal(new Set(looks.map((l) => l.weapon)).size, 3, `${line.id} line weapons`);
    assert.equal(new Set(looks.map((l) => l.colors.glow)).size, 3, `${line.id} line glow colours`);
    assert.equal(new Set(looks.map((l) => `${l.pauldron}/${l.mantle}/${l.head}/${l.halo}/${l.cape}`)).size, 3, `${line.id} line silhouettes`);
  }
  // Halo shapes vary across the gallery, and one class keeps its shoulders bare of a halo.
  assert.ok(new Set(CLASS_LOOKS.map((l) => l.halo)).size >= 10, 'halo shapes');
});

test('classLookFor maps line and tier to the right class and clamps bad input to the adventurer look', () => {
  assert.equal(classLookFor('mercenary', 0).id, 'mercenary');
  assert.equal(classLookFor('mercenary', 1).id, 'blademaster');
  assert.equal(classLookFor('mercenary', 2).id, 'master_swordsman');
  assert.equal(classLookFor('magician', 1).id, 'elemental_keeper');
  assert.equal(classLookFor('archer', 2).id, 'grove_keeper');
  assert.equal(classLookFor('priest', 0).id, 'priest');
  assert.equal(classLookFor('summoner', 2).id, 'celestial_herder');
  assert.equal(classLookFor('mercenary', 9).id, 'master_swordsman', 'tier clamps high');
  assert.equal(classLookFor('mercenary', -3).id, 'mercenary', 'tier clamps low');
  for (const bad of [null, undefined, 'nobody']) assert.equal(classLookFor(bad as any, 1), ADVENTURER_LOOK);
  assert.equal(lookById('nobody'), ADVENTURER_LOOK);
});

test('every class builds on the shared body rig with its own look, weapon and halo', () => {
  const weapons = new Set<number>();
  const tris: number[] = [];
  for (const look of CLASS_LOOKS) {
    const rig = new HeroRig(look.lineId, look.tier, null, { detail: 'low' });
    try {
      rig.update(1 / 60, 0.4, { state: 'idle', move: 0, attack: -1, cast: -1 });
      assert.equal(rig.look.id, look.id, `${look.id}: rig look`);
      assert.equal(rig.weaponKind, look.weapon, `${look.id}: weapon kind`);
      // The halo is on the head for every class that has one, and the rig has no halo when the look has none.
      assert.equal(rig.halo !== null, look.halo !== 'none', `${look.id}: halo presence`);
      if (rig.halo) {
        const world = new (rig.halo.position.constructor as any)();
        rig.halo.getWorldPosition(world);
        assert.ok(world.y > 1.6, `${look.id}: halo sits around the head`);
      }
      assert.ok(rig.stats.triangles < 28000, `${look.id}: low triangle budget (${rig.stats.triangles})`);
      assert.ok(rig.stats.meshDraws <= 46, `${look.id}: low draw budget (${rig.stats.meshDraws})`);
      tris.push(rig.stats.triangles);
      // Weapon shapes differ: the rounded triangle count of the low rig separates the 15 weapon builds.
      weapons.add(rig.stats.triangles);
    } finally { rig.dispose(); }
  }
  assert.ok(new Set(tris).size >= 12, 'low rig triangle counts separate the class builds');
  // High detail stays inside the hero budget too.
  const high = new HeroRig('elemental_keeper', 1, null, { detail: 'high' });
  try {
    assert.ok(high.stats.triangles < 60000, `high triangle budget (${high.stats.triangles})`);
    assert.ok(high.stats.meshDraws <= 48, `high draw budget (${high.stats.meshDraws})`);
  } finally { high.dispose(); }
});

test('every class weapon sits in its fist: the handle runs through the closed hand at the grip point and clears the pedestal', () => {
  const IDLE = { state: 'idle' as const, move: 0, attack: -1, cast: -1 };
  for (const look of CLASS_LOOKS) {
    const rig = new HeroRig(look.lineId, look.tier, null, { detail: 'low' });
    try {
      rig.update(1 / 60, 0.5, IDLE);
      rig.root.updateMatrixWorld(true);
      // One blade per fist: BladeMaster and Master Swordsman carry a second blade in the left fist, the rest carry one.
      const dual = look.weapon === 'twin' || look.weapon === 'sunblade';
      assert.equal(rig.offhand !== null, dual, `${look.id}: second blade in the left fist`);
      if (rig.offhand) assert.ok(rig.offhand.parent!.parent === rig.foreL, `${look.id}: off-hand blade rides the left forearm`);
      const check = (w: THREE.Group, hf: { pole: THREE.Vector3; A: THREE.Vector3 }, fore: THREE.Group, tag: string): void => {
        const poleW = hf.pole.clone().applyMatrix4(fore.matrixWorld);
        const dirW = hf.A.clone().transformDirection(fore.matrixWorld);
        const at = poleW.clone().applyMatrix4(w.matrixWorld.clone().invert());
        const wDir = new THREE.Vector3(0, 1, 0).transformDirection(w.matrixWorld);
        assert.ok(Math.abs(Math.abs(dirW.dot(wDir)) - 1) < 1e-3, `${look.id} ${tag}: handle is not on the fist grip axis (${dirW.dot(wDir).toFixed(4)})`);
        assert.ok(Math.abs(at.x) < 0.004 && Math.abs(at.z) < 0.004, `${look.id} ${tag}: handle misses the fist centre (${at.x.toFixed(3)}, ${at.z.toFixed(3)})`);
        assert.ok(at.y > -0.12 && at.y < 0.3, `${look.id} ${tag}: fist grips outside the handle (${at.y.toFixed(3)})`);
        // The weapon stays on or above the pedestal in the idle pose (no tip through the floor, none lying across the legs).
        let minY = Infinity; const v = new THREE.Vector3();
        w.traverse((o: any) => { if (!o.isMesh) return; const p = o.geometry.attributes.position; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); minY = Math.min(minY, v.y); } });
        assert.ok(minY > 0.02, `${look.id} ${tag}: weapon dips under the pedestal (${minY.toFixed(3)})`);
      };
      check(rig.weapon, HAND_FRAME.R, rig.foreR, 'right');
      if (rig.offhand) check(rig.offhand, HAND_FRAME.L, rig.foreL, 'left');
    } finally { rig.dispose(); }
  }
  // A shield fills the left fist: a dual-wield class then carries only its right-hand blade.
  for (const tier of [1, 2]) {
    const armed = new HeroRig('mercenary', tier, null, { detail: 'low', shield: true });
    try { assert.ok(armed.shield && armed.offhand === null, `mercenary tier ${tier}: shield takes the left fist`); } finally { armed.dispose(); }
  }
});

test('the gallery page shows all 15 classes as cards with colour background, name, tier and a phone / PC layout', () => {
  const gallery = readFileSync(new URL('../src/core/gallery.ts', import.meta.url), 'utf8');
  const portrait = readFileSync(new URL('../src/core/portrait.ts', import.meta.url), 'utf8');
  const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  assert.ok(/for \(const look of CLASS_LOOKS\)/.test(gallery), 'gallery loops over the 15 class looks');
  assert.ok(/cardBackground\(look\)/.test(gallery), 'each card gets its class colour background');
  assert.ok(/new HeroRig\(look\.lineId, look\.tier/.test(portrait), 'each card builds the class on the shared rig (portrait stage)');
  assert.ok(/stage\.render\(card\.canvas, look, this\.detail\)/.test(gallery), 'gallery draws each card on the shared portrait stage');
  assert.ok(/cls-name/.test(gallery) && /cls-sub/.test(gallery) && /TIER \$\{tierNo\}/.test(gallery), 'name and tier on the plate');
  assert.ok(/window\.innerWidth < 720\) \? 'low' : 'high'/.test(gallery), 'low detail on a phone, high on PC');
  assert.ok(/bootTarget\(window\.location\.search\)/.test(main) && /ClassGalleryPage/.test(main) && /function bootTarget\(search: string\)/.test(readFileSync(new URL('../src/core/bootRoutes.ts', import.meta.url), 'utf8')), '?classes=1 route');
  assert.ok(/\.cls-grid \{ display: grid; grid-template-columns: 1fr;/.test(css), 'single column on a phone');
  assert.ok(/@media \(min-width: 1100px\) \{ \.cls-grid \{ grid-template-columns: repeat\(5/.test(css), 'five-column grid on PC');
});
