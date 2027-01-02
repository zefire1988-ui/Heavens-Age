// Class look tests: all 15 Heavens Age classes (5 lines x 3 tiers), each with its own look, weapon and glow.
// 1. Data: 15 looks that match JOB_LINES (ids, names, line, tier, colour), unique silhouette, weapon, glow and background.
// 2. Tier mapping: classLookFor(line, tier) gives the class of that line and tier, clamped; no line gives the adventurer.
// 3. Rig: every class builds on the shared body rig with its look and its weapon kind, with no halo; budgets hold per class.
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
import { HeroRig, handFrameFor, weaponMount, HAND_FRAME, type RigAnim } from '../src/entities/rig';
import { FACE } from '../src/core/heroTex';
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
  // Glow (trim / gem) colours differ between all 15 classes.
  const glows = CLASS_LOOKS.map((l) => l.colors.glow);
  assert.equal(new Set(glows).size, glows.length, 'glow colour must be unique per class');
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
    assert.equal(new Set(looks.map((l) => `${l.pauldron}/${l.mantle}/${l.head}/${l.cape}`)).size, 3, `${line.id} line silhouettes`);
  }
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

test('every class builds on the shared body rig with its own look and weapon, and no class has a halo', () => {
  const weapons = new Set<number>();
  const tris: number[] = [];
  for (const look of CLASS_LOOKS) {
    const rig = new HeroRig(look.lineId, look.tier, null, { detail: 'low' });
    try {
      rig.update(1 / 60, 0.4, { state: 'idle', move: 0, attack: -1, cast: -1 });
      assert.equal(rig.look.id, look.id, `${look.id}: rig look`);
      assert.equal(rig.weaponKind, look.weapon, `${look.id}: weapon kind`);
      // No halo: no halo group, no halo handle and nothing glowing above the head.
      let halos = 0; rig.root.traverse((o: any) => { if (/halo/i.test(o.name || '')) halos++; });
      assert.equal(halos, 0, `${look.id}: no halo object`);
      assert.equal((rig as any).halo, undefined, `${look.id}: no halo handle`);
      assert.ok(rig.stats.triangles <= 27000, `${look.id}: low triangle budget (${rig.stats.triangles})`);
      assert.ok(rig.stats.meshDraws <= 43, `${look.id}: low draw budget (${rig.stats.meshDraws})`);
      tris.push(rig.stats.triangles);
      // Weapon shapes differ: the rounded triangle count of the low rig separates the 15 weapon builds.
      weapons.add(rig.stats.triangles);
    } finally { rig.dispose(); }
  }
  assert.ok(new Set(tris).size >= 12, 'low rig triangle counts separate the class builds');
  // High detail stays inside the hero budget too.
  const high = new HeroRig('elemental_keeper', 1, null, { detail: 'high' });
  try {
    assert.ok(high.stats.triangles <= 56000, `high triangle budget (${high.stats.triangles})`);
    assert.ok(high.stats.meshDraws <= 45, `high draw budget (${high.stats.meshDraws})`);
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
        // Staffs hold the shaft low enough that the butt reaches the ground (the Stormfork is the longest shaft).
        const maxGripY = look.weapon === 'fork' ? 0.4 : 0.3;
        assert.ok(at.y > -0.12 && at.y < maxGripY, `${look.id} ${tag}: fist grips outside the handle (${at.y.toFixed(3)})`);
        // The weapon stays on or above the pedestal in the idle pose (no tip through the floor, none lying across the legs).
        let minY = Infinity; const v = new THREE.Vector3();
        w.traverse((o: any) => { if (!o.isMesh) return; const p = o.geometry.attributes.position; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); minY = Math.min(minY, v.y); } });
        assert.ok(minY > 0.02, `${look.id} ${tag}: weapon dips under the pedestal (${minY.toFixed(3)})`);
      };
      check(rig.weapon, handFrameFor(look.weapon, 'R'), rig.foreR, 'right');
      if (rig.offhand) check(rig.offhand, handFrameFor(look.weapon, 'L'), rig.foreL, 'left');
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

test('adventurer skater light-armor look: taller hero, teal hooded jacket, separate gold light armor, beanie and sneakers, inside budget', () => {
  for (const detail of ['high', 'low'] as const) {
    const rig = new HeroRig(null, 0, null, { detail });
    try {
      assert.equal(rig.look.id, 'adventurer', 'starter look is the adventurer');
      assert.equal(rig.weaponKind, 'vow', 'adventurer keeps the ring-guard greatsword');
      assert.equal(rig.look.pauldron, 'none', 'no house plate pauldrons on the skater look');
      assert.equal(rig.look.mantle, 'none', 'no fur or half mantle on the skater look');
      assert.equal(rig.look.cape, 'none', 'no cloak on the skater look');
      assert.equal(rig.look.head, 'none', 'no circlet: the beanie is built by the skater kit');
      assert.equal((rig as any).capeMesh, null, 'no cape mesh');
      // Slightly taller than the base hero: the rig is scaled up about the soles (5.5% taller, 3.5% wider).
      assert.ok(Math.abs(rig.root.scale.y - 1.055) < 1e-6 && Math.abs(rig.root.scale.x - 1.035) < 1e-6, `root scale ${rig.root.scale.toArray().join(', ')}`);
      rig.update(1 / 60, 0.5, { state: 'idle', move: 0, attack: -1, cast: -1 });
      rig.root.updateMatrixWorld(true);
      let top = -9; const v = new THREE.Vector3();
      rig.root.traverse((o: any) => {
        if (!o.isMesh || !o.geometry || !o.geometry.attributes.position || o === rig.contactShadow) return;
        const p = o.geometry.attributes.position;
        for (let i = 0; i < p.count; i += 3) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); if (v.y > top) top = v.y; }
      });
      assert.ok(top > 2.3, `taller hero stands over 2.3 m with the beanie (top ${top.toFixed(3)})`);
      // Soft clothes first: one cloth jacket on the torso with a flat gold emblem and gem; plain cloth sleeves with a
      // slim gold cuff ring and no shoulder plates; loose cloth jogger thighs and shins with no armor at all (just a
      // soft doubled-cloth knee patch); the chunky sneaker carries the cream midsole and gold laces.
      // Direct child meshes only: each body part's merged bins, without the child groups (head, arms, weapon).
      const matsIn = (parent: any): Set<any> => { const s = new Set<any>(); for (const c of parent.children) if (c.isMesh) s.add(c.material); return s; };
      const tm = matsIn(rig.torso), am = matsIn(rig.armR), fm = matsIn(rig.foreR), lm = matsIn(rig.legR), sm = matsIn(rig.shinR);
      for (const [name, set] of [['torso', tm], ['forearm', fm]] as [string, Set<any>][]) {
        assert.ok(set.has(rig.mats.armor), `${detail}: ${name} carries small flat armor trim`);
      }
      assert.ok(!am.has(rig.mats.armor), `${detail}: plain cloth upper sleeve carries no armor plate`);
      assert.ok(!lm.has(rig.mats.armor), `${detail}: loose cloth jogger thigh carries no armor`);
      assert.ok(!sm.has(rig.mats.armor), `${detail}: sneakers and shin carry no metal`);
      for (const [name, set] of [['torso', tm], ['upper arm', am], ['forearm', fm]] as [string, Set<any>][]) {
        assert.ok(set.has(rig.mats.cloth), `${detail}: ${name} carries the teal cloth`);
      }
      // Joggers use the darker, cooler trouser shade; the sneakers are matte rubber (cream soles, coloured upper).
      assert.ok(lm.has(rig.mats.pants), `${detail}: jogger trousers use the darker pants material`);
      assert.ok(sm.has(rig.mats.pants), `${detail}: jogger shin uses the darker pants material`);
      assert.ok(sm.has(rig.mats.matte), `${detail}: sneaker rubber parts are matte`);
      assert.ok(rig.mats.pants.color.getHSL({ h: 0, s: 0, l: 0 }).l < rig.mats.cloth.color.getHSL({ h: 0, s: 0, l: 0 }).l, `${detail}: trousers are darker than the jacket`);
      assert.ok(tm.has(rig.mats.gem), `${detail}: chest gem on the chest plate`);
      // Beanie: a teal cloth cap with a cream cuff sits on the head above the brow.
      const hm = matsIn(rig.head);
      assert.ok(hm.has(rig.mats.cloth), `${detail}: beanie knit cap on the head`);
      if (detail === 'high') assert.ok(hm.has(rig.mats.matte), `${detail}: cream beanie cuff trim on the head`);
      // Clothes over plate: the torso has no fur mantle and no leather belt / tasset band (the old full plate kit).
      assert.ok(!tm.has(rig.mats.fur) && !tm.has(rig.mats.leather), `${detail}: no fur mantle or leather plate belt on the skater jacket`);
      const torsoMats = [...tm].length;
      assert.ok(torsoMats <= 5, `${detail}: torso uses ${torsoMats} materials (cloth, plate, gem, skin, cape-free)`);
      // Budget: the high skater hero stays inside the hero limits.
      if (detail === 'high') {
        assert.ok(rig.stats.triangles <= 56000, `high adventurer is ${rig.stats.triangles} tris`);
        assert.ok(rig.stats.meshDraws <= 45, `high adventurer uses ${rig.stats.meshDraws} draws`);
      } else {
        assert.ok(rig.stats.triangles <= 27000, `low adventurer is ${rig.stats.triangles} tris`);
        assert.ok(rig.stats.meshDraws <= 43, `low adventurer uses ${rig.stats.meshDraws} draws`);
      }
    } finally { rig.dispose(); }
  }
});

test('every class wears the streetwear-as-armor kit: same tall skater body, clothes carry the armor, own palette, tier layers', () => {
  const IDLE = { state: 'idle' as const, move: 0, attack: -1, cast: -1 };
  for (const look of CLASS_LOOKS) {
    const rig = new HeroRig(look.lineId, look.tier, null, { detail: 'low' });
    try {
      // Same taller starter-hero proportions on every look.
      assert.ok(Math.abs(rig.root.scale.y - 1.055) < 1e-6 && Math.abs(rig.root.scale.x - 1.035) < 1e-6, `${look.id}: taller rig`);
      // Cloth first: every look has a cloth jacket on the torso, cloth sleeves and loose cloth joggers, with armor
      // only as small flat details (emblem + gem, slim shoulder/cuff trim, one slim knee patch, sneakers).
      const matsIn = (parent: any): Set<any> => { const s = new Set<any>(); for (const c of parent.children) if (c.isMesh) s.add(c.material); return s; };
      for (const [name, part] of [['torso', rig.torso], ['arm', rig.armR], ['fore', rig.foreR]] as [string, any][]) {
        assert.ok(matsIn(part).has(rig.mats.cloth), `${look.id}: ${name} carries cloth`);
      }
      for (const [name, part] of [['torso', rig.torso], ['fore', rig.foreR]] as [string, any][]) {
        assert.ok(matsIn(part).has(rig.mats.armor), `${look.id}: ${name} carries small armor accents`);
      }
      assert.ok(!matsIn(rig.armR).has(rig.mats.armor), `${look.id}: plain cloth upper sleeve carries no armor plate`);
      // Loose joggers are the darker trouser shade and the sneakers are matte rubber; the thigh carries no armor at all.
      for (const [name, part] of [['thigh', rig.legR], ['shin', rig.shinR]] as [string, any][]) {
        assert.ok(matsIn(part).has(rig.mats.pants), `${look.id}: ${name} carries darker cloth joggers`);
      }
      assert.ok(matsIn(rig.shinR).has(rig.mats.matte), `${look.id}: sneakers are matte rubber`);
      assert.ok(!matsIn(rig.shinR).has(rig.mats.armor), `${look.id}: no metal on the shin or sneaker`);
      assert.ok(!matsIn(rig.legR).has(rig.mats.armor), `${look.id}: no armor mesh on the loose jogger thigh`);
      assert.ok(matsIn(rig.torso).has(rig.mats.gem), `${look.id}: chest gem`);
      // No fur mantle and no leather belt on the streetwear (leather is only the weapon grip on medium/high); the one
      // fur piece left is the Beastmaster's low fur bomber collar.
      if (look.id === 'beastmaster') assert.ok(matsIn(rig.torso).has(rig.mats.fur), 'beastmaster: fur bomber collar');
      else assert.ok(!matsIn(rig.torso).has(rig.mats.fur), `${look.id}: no fur mantle on the torso`);
      // Spiky hair (or a raised hood that hides it) and no bulky plate pauldrons: the arm bin holds one armor mesh only.
      if (look.head !== 'hood' && look.mantle !== 'hood') assert.ok(rig.hairCardCount >= 8, `${look.id}: spiky hair tufts (${rig.hairCardCount})`);
      // Tier layers: tier 1+ has a cloth capelet, tall collar or hood; tier 2 adds a cape or long coat, antlers or crown.
      if (look.tier >= 1) assert.ok(look.mantle !== 'none' || look.head !== 'none' || look.cape !== 'none', `${look.id}: tier 1+ layer`);
      // Weapons gripped: every fist holds its weapon (the grip tests cover the alignment).
      rig.update(1 / 60, 0.5, IDLE);
      assert.equal(rig.weapon.parent, rig.sockets.handR, `${look.id}: weapon in the right fist`);
      const dual = look.weapon === 'twin' || look.weapon === 'sunblade';
      assert.equal(rig.offhand !== null, dual, `${look.id}: dual blades only on the twin-blade looks`);
    } finally { rig.dispose(); }
  }
});

// Weapon attachment: every weapon piece stays on its weapon root and touches the rest of the weapon.
// A piece parented elsewhere (stray mesh in another bin) or placed at a distance from the shaft (a floating ornament,
// a loose spike) fails here, so the detached-head look cannot come back.
test('every weapon piece is attached: weapon meshes are under the weapon root and every part touches the weapon body', () => {
  const IDLE = { state: 'idle' as const, move: 0, attack: -1, cast: -1 };
  const weaponMats = (rig: HeroRig): Set<any> => new Set([rig.mats.blade, rig.mats.bladeCore, ...Object.values(rig.swordMats ?? {})]);
  // Sample every triangle edge of a group at 2 cm spacing (group-local space) and cluster points within 6 cm.
  const clusters = (g: THREE.Group): number => {
    g.updateMatrixWorld(true);
    const inv = g.matrixWorld.clone().invert();
    const pts: number[] = [];
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    g.traverse((o: any) => {
      if (!o.isMesh || !o.geometry.attributes.position) return;
      const p = o.geometry.attributes.position; const idx = o.geometry.index;
      const m = inv.clone().multiply(o.matrixWorld);
      const tri = idx ? idx.count / 3 : p.count / 3;
      const P = (k: number, out: THREE.Vector3): void => { out.fromBufferAttribute(p, idx ? idx.getX(k) : k).applyMatrix4(m); };
      for (let t = 0; t < tri; t++) {
        P(t * 3, a); P(t * 3 + 1, b); P(t * 3 + 2, c);
        for (const [p0, p1] of [[a, b], [b, c], [c, a]] as [THREE.Vector3, THREE.Vector3][]) {
          const len = p0.distanceTo(p1); const n = Math.max(1, Math.ceil(len / 0.02));
          for (let i = 0; i <= n; i++) { const u = i / n; pts.push(p0.x + (p1.x - p0.x) * u, p0.y + (p1.y - p0.y) * u, p0.z + (p1.z - p0.z) * u); }
        }
      }
    });
    const n = pts.length / 3; const parent = Array.from({ length: n }, (_, i) => i);
    const find = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
    const cell = 0.06; const grid = new Map<string, number[]>();
    const key = (x: number, y: number, z: number): string => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
    for (let i = 0; i < n; i++) { const k = key(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]); const list = grid.get(k); if (list) list.push(i); else grid.set(k, [i]); }
    for (let i = 0; i < n; i++) {
      const x = pts[i * 3], y = pts[i * 3 + 1], z = pts[i * 3 + 2];
      const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        const list = grid.get(`${cx + dx},${cy + dy},${cz + dz}`); if (!list) continue;
        for (const j of list) {
          if (j <= i) continue;
          const ddx = pts[j * 3] - x, ddy = pts[j * 3 + 1] - y, ddz = pts[j * 3 + 2] - z;
          if (ddx * ddx + ddy * ddy + ddz * ddz <= cell * cell) { const ra = find(i), rb = find(j); if (ra !== rb) parent[ra] = rb; }
        }
      }
    }
    const roots = new Set<number>(); for (let i = 0; i < n; i++) roots.add(find(i));
    return roots.size;
  };
  for (const look of CLASS_LOOKS) {
    const rig = new HeroRig(look.lineId, look.tier, null, { detail: 'low' });
    try {
      rig.update(1 / 60, 0.5, IDLE);
      rig.root.updateMatrixWorld(true);
      const weapons = [rig.weapon, rig.offhand].filter(Boolean) as THREE.Group[];
      // Every blade / blade-core mesh in the whole rig lives under a weapon root, never on the body or a limb.
      const inWeapon = new Set<any>();
      for (const w of weapons) w.traverse((o: any) => { if (o.isMesh) inWeapon.add(o); });
      const wm = weaponMats(rig);
      rig.root.traverse((o: any) => {
        if (o.isMesh && wm.has(o.material)) assert.ok(inWeapon.has(o), `${look.id}: ${o.material.name || 'blade'} mesh is not under the weapon root`);
      });
      // Each weapon (and the off-hand blade) is one connected object: shaft, collar, head and finial all touch.
      for (const w of weapons) {
        assert.equal(w.parent!.parent === rig.foreR || w.parent!.parent === rig.foreL, true, `${look.id}: ${w.name} rides a forearm socket`);
        const c = clusters(w);
        assert.equal(c, 1, `${look.id}: ${w.name} has ${c} detached parts (a piece floats free of the weapon)`);
      }
    } finally { rig.dispose(); }
  }
});


// Front fringe: no hair covers the eyes. The fringe locks sit on the forehead above the brow line; a ray from the
// camera through the eye area (front, three-quarter or side) must never hit a visible hair mesh, and no front hair
// vertex may drop below the brow line. This keeps the dark strands across the eyes from coming back.
test('no hair mesh covers the eyes or drops below the brow line from the front, three-quarter or side view', () => {
  const ALL = [{ ...ADVENTURER_LOOK }, ...CLASS_LOOKS];
  // Head-local points across the visible eye opening: centre, inner/outer corner, upper/lower lid.
  const eyePts: [number, number][] = [[0, 0], [0.018, 0], [-0.018, 0], [0, 0.018], [0, -0.014]];
  // Camera directions: front, both three-quarter views and both side views (0 rad = straight in front of the face).
  const yaws = [0, 0.6, -0.6, 1.0, -1.0];
  for (const detail of ['high', 'low'] as const) {
    for (const look of ALL) {
      const rig = new HeroRig(look.lineId, look.tier, null, { detail });
      try {
        rig.root.updateMatrixWorld(true);
        const hairMats = new Set([rig.mats.hair, rig.mats.hairShell, rig.mats.hairCard]);
        const shown = (o: THREE.Object3D): boolean => { let p: THREE.Object3D | null = o; while (p) { if (!p.visible) return false; p = p.parent; } return true; };
        const hair: THREE.Mesh[] = [];
        rig.root.traverse((o: any) => { if (o.isMesh && hairMats.has(o.material) && shown(o)) hair.push(o); });
        assert.ok(hair.length > 0, `${look.id} (${detail}): visible hair mesh`);
        const core = rig.eyeGaze.parent!;
        const rc = new THREE.Raycaster();
        for (const sx of [-1, 1]) for (const [ox, oy] of eyePts) {
          const p = new THREE.Vector3(sx * FACE.eyeX + ox, FACE.eyeY + oy, FACE.eyeZ).applyMatrix4(core.matrixWorld);
          for (const yaw of yaws) {
            const d = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).normalize();
            rc.set(p.clone().addScaledVector(d, 1), d.clone().negate()); rc.far = 1;
            const hit = rc.intersectObjects(hair, false);
            assert.equal(hit.length, 0, `${look.id} (${detail}): hair covers the eye (side ${sx}, offset ${ox}, ${oy}) from view yaw ${yaw} rad`);
          }
        }
        // Front hair (the fringe, in front of the face plane) stays at or above the brow line (brow cards top out at
        // head-local y 0.072); hair further back on the sides and back of the head is not part of this check.
        const inv = core.matrixWorld.clone().invert();
        const v = new THREE.Vector3();
        for (const h of hair) {
          const pos = h.geometry.attributes.position as THREE.BufferAttribute;
          const m = inv.clone().multiply(h.matrixWorld);
          for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i).applyMatrix4(m);
            if (v.z > 0.10 && Math.abs(v.x) < 0.13) assert.ok(v.y >= 0.075, `${look.id} (${detail}): front hair drops to y ${v.y.toFixed(3)} in front of the face (brow line is 0.072)`);
          }
        }
      } finally { rig.dispose(); }
    }
  }
});

// Weapon grip pass: the advanced-class weapon holds look human.
// 1. Magician staffs: shaft through the fist, upright in idle and every cast pose, butt on the ground beside the foot at idle.
// 2. Archer bows: grip in the middle of the palm, limbs vertical in idle, walk, run, aim and shot, string hand clear.
// 3. BladeMaster and Master Swordsman: one blade in each fist, symmetric in every clip, shield never shares a fist with a blade.
test('Magician line staffs stand upright through the fist in idle and every cast pose, with the butt on the ground at idle', () => {
  const IDLE = { state: 'idle' as const, move: 0, attack: -1, cast: -1 };
  const minWorldY = (w: THREE.Group): { y: number; p: THREE.Vector3 } => {
    let y = Infinity; const p = new THREE.Vector3(); const v = new THREE.Vector3();
    w.traverse((o: any) => {
      if (!o.isMesh || !o.geometry?.attributes?.position) return;
      const pos = o.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld); if (v.y < y) { y = v.y; p.copy(v); } }
    });
    return { y, p };
  };
  for (const id of ['magician', 'elemental_keeper', 'ascended_druid']) {
    const look = CLASS_LOOKS.find((l) => l.id === id)!;
    const rig = new HeroRig(look.lineId, look.tier, null, { detail: 'low' });
    try {
      const hf = handFrameFor(look.weapon, 'R');
      const gripY = weaponMount(look.weapon).gripY;
      const check = (tag: string, minYLimit: number): void => {
        rig.root.updateMatrixWorld(true);
        const dir = new THREE.Vector3(0, 1, 0).transformDirection(rig.weapon.matrixWorld).normalize();
        const deg = Math.acos(Math.min(1, Math.abs(dir.y))) * 180 / Math.PI;
        assert.ok(deg < 4, `${id} ${tag}: staff shaft tilts ${deg.toFixed(1)} deg from vertical`);
        // The shaft centre line (weapon local x = z = 0) passes through the fist pole at the grip height.
        const poleW = hf.pole.clone().applyMatrix4(rig.foreR.matrixWorld);
        const inW = poleW.clone().applyMatrix4(rig.weapon.matrixWorld.clone().invert());
        assert.ok(Math.hypot(inW.x, inW.z) < 0.004, `${id} ${tag}: shaft misses the fist centre (${inW.x.toFixed(3)}, ${inW.z.toFixed(3)})`);
        assert.ok(Math.abs(inW.y - gripY) < 0.004, `${id} ${tag}: fist is not on the staff grip (${inW.y.toFixed(3)} vs ${gripY.toFixed(3)})`);
        const low = minWorldY(rig.weapon);
        assert.ok(low.y > minYLimit, `${id} ${tag}: staff dips to y ${low.y.toFixed(3)}`);
        return;
      };
      // Idle: settle, then check the butt rests on the ground beside the right foot.
      for (let i = 0; i < 90; i++) rig.update(1 / 60, 0.5 + i / 60, IDLE);
      check('idle', 0.015);
      const low = minWorldY(rig.weapon);
      assert.ok(low.y < 0.07, `${id} idle: staff butt floats ${(low.y).toFixed(3)} m above the ground`);
      const foot = rig.legR.getWorldPosition(new THREE.Vector3());
      const xz = Math.hypot(low.p.x - foot.x, low.p.z - foot.z);
      assert.ok(xz < 0.38, `${id} idle: staff butt is ${xz.toFixed(2)} m from the right foot`);
      // Walk and run keep the shaft upright and the tip clear of the floor.
      for (const [name, anim] of [
        ['walk', { state: 'walk', move: 1, attack: -1, cast: -1, speed: 1.5 }],
        ['run', { state: 'run', move: 1, attack: -1, cast: -1, speed: 8.6 }]
      ] as [string, RigAnim][]) {
        for (let i = 0; i < 90; i++) rig.update(1 / 60, 1 + i / 60, anim);
        check(name, 0.004);
      }
      // Cast: every frame of the cast clip, blended in from idle, keeps the shaft through the fist and upright.
      for (let i = 0; i < 90; i++) rig.update(1 / 60, 2 + i / 60, IDLE);
      for (let i = 0; i < 75; i++) {
        rig.update(1 / 60, 3 + i / 60, { state: 'cast', move: 0, attack: -1, cast: i / 74 });
        check(`cast frame ${i}`, 0.004);
      }
    } finally { rig.dispose(); }
  }
});

test('Archer line bows: grip in the middle of the palm, limbs vertical in idle, walk, run, aim and shot, string hand clear', () => {
  const IDLE = { state: 'idle' as const, move: 0, attack: -1, cast: -1 };
  // String line in bow-local space: x at the string, y from -half to +half (from the bow limb arcs).
  const stringLine = (kind: string): { x: number; half: number } => {
    if (kind === 'eaglebow') { const arc = Math.PI * 1.05, R = 0.86; const tipY = Math.sin(arc / 2) * R; return { x: -R + Math.cos(arc / 2) * R - 0.01, half: tipY + 0.07 }; }
    if (kind === 'grovebow') { const arc = Math.PI * 1.1, R = 0.82; const tipY = Math.sin(arc / 2) * R; return { x: -R + Math.cos(arc / 2) * R + 0.01, half: tipY + 0.07 }; }
    const arc = Math.PI * 1.15, R = 0.72; const tipY = Math.sin(arc / 2) * R; return { x: -R + Math.cos(arc / 2) * R + 0.012, half: tipY + 0.07 };
  };
  const segDist = (a: THREE.Vector3, b: THREE.Vector3, p: THREE.Vector3): number => {
    const ab = b.clone().sub(a); const t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / Math.max(1e-9, ab.lengthSq())));
    return p.distanceTo(a.clone().addScaledVector(ab, t));
  };
  for (const id of ['archer', 'ranger', 'grove_keeper']) {
    const look = CLASS_LOOKS.find((l) => l.id === id)!;
    const rig = new HeroRig(look.lineId, look.tier, null, { detail: 'low' });
    try {
      const hf = handFrameFor(look.weapon, 'R');
      const str = stringLine(look.weapon);
      // Closed right hand mesh bounds in forearm space; the grip point must sit inside the fist.
      const handBox = new THREE.Box3();
      rig.foreR.traverse((o: any) => {
        if (!o.isMesh || o.material !== rig.mats.hand) return;
        const pos = o.geometry.attributes.position; const v = new THREE.Vector3();
        for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i); handBox.expandByPoint(v); }
      });
      assert.ok(!handBox.isEmpty(), `${id}: right hand mesh bounds`);
      const check = (tag: string): void => {
        rig.root.updateMatrixWorld(true);
        // Bow limbs (local +Y) vertical.
        const limb = new THREE.Vector3(0, 1, 0).transformDirection(rig.weapon.matrixWorld).normalize();
        const deg = Math.acos(Math.min(1, Math.abs(limb.y))) * 180 / Math.PI;
        assert.ok(deg < 4, `${id} ${tag}: bow limbs tilt ${deg.toFixed(1)} deg from vertical`);
        // Grip point (bow local origin, the middle of the riser) sits on the fist pole, inside the palm / fist mesh.
        const gripW = new THREE.Vector3(0, 0, 0).applyMatrix4(rig.weapon.matrixWorld);
        const poleW = hf.pole.clone().applyMatrix4(rig.foreR.matrixWorld);
        assert.ok(gripW.distanceTo(poleW) < 0.004, `${id} ${tag}: bow grip is ${gripW.distanceTo(poleW).toFixed(3)} m from the fist pole`);
        const gripFore = rig.foreR.worldToLocal(gripW.clone());
        assert.ok(handBox.containsPoint(gripFore), `${id} ${tag}: bow grip point is outside the closed hand`);
        // String hand (relaxed left fist) stays clear of the bow arm and the string.
        const lh = HAND_FRAME.L.pole.clone().applyMatrix4(rig.foreL.matrixWorld);
        const shoulder = rig.armR.getWorldPosition(new THREE.Vector3());
        const elbow = rig.foreR.getWorldPosition(new THREE.Vector3());
        const wrist = poleW;
        const dArm = Math.min(segDist(shoulder, elbow, lh), segDist(elbow, wrist, lh));
        const s0 = new THREE.Vector3(str.x, -str.half, 0).applyMatrix4(rig.weapon.matrixWorld);
        const s1 = new THREE.Vector3(str.x, str.half, 0).applyMatrix4(rig.weapon.matrixWorld);
        const dStr = segDist(s0, s1, lh);
        assert.ok(dArm > 0.12, `${id} ${tag}: string hand passes within ${dArm.toFixed(3)} m of the bow arm`);
        assert.ok(dStr > 0.12, `${id} ${tag}: string hand passes within ${dStr.toFixed(3)} m of the string`);
        // The lower limb stays clear of the floor in every pose.
        let minY = Infinity; const v = new THREE.Vector3();
        rig.weapon.traverse((o: any) => {
          if (!o.isMesh || !o.geometry?.attributes?.position) return;
          const pos = o.geometry.attributes.position;
          for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld); if (v.y < minY) minY = v.y; }
        });
        assert.ok(minY > 0.015, `${id} ${tag}: bow dips to y ${minY.toFixed(3)}`);
      };
      const clips: [string, RigAnim, number][] = [
        ['idle', IDLE, 60],
        ['walk', { state: 'walk', move: 1, attack: -1, cast: -1, speed: 1.5 }, 90],
        ['run', { state: 'run', move: 1, attack: -1, cast: -1, speed: 8.6 }, 90]
      ];
      for (const [name, anim, frames] of clips) {
        for (let i = 0; i < frames; i++) { rig.update(1 / 60, 0.5 + i / 60, anim); check(`${name} frame ${i}`); }
        for (let i = 0; i < 90; i++) rig.update(1 / 60, 2 + i / 60, IDLE);
      }
      // Aim and shot: the full ranged attack clip (windup, draw, release, recover).
      for (let i = 0; i < 75; i++) {
        rig.update(1 / 60, 3 + i / 60, { state: 'attack', move: 0, attack: i / 74, cast: -1 });
        check(`aim/shot frame ${i}`);
      }
      // Cast clip too, so no pose tilts the bow or swings the string hand into it.
      for (let i = 0; i < 90; i++) rig.update(1 / 60, 4 + i / 60, IDLE);
      for (let i = 0; i < 75; i++) {
        rig.update(1 / 60, 5 + i / 60, { state: 'cast', move: 0, attack: -1, cast: i / 74 });
        check(`cast frame ${i}`);
      }
    } finally { rig.dispose(); }
  }
});

test('BladeMaster and Master Swordsman: one blade in each fist in every clip, symmetric carry, shield never shares a fist with a blade', () => {
  const IDLE = { state: 'idle' as const, move: 0, attack: -1, cast: -1 };
  const clips: [string, RigAnim][] = [
    ['idle', IDLE],
    ['walk', { state: 'walk', move: 1, attack: -1, cast: -1, speed: 1.5 }],
    ['run', { state: 'run', move: 1, attack: -1, cast: -1, speed: 8.6 }],
    ['attack', { state: 'attack', move: 0, attack: 0.5, cast: -1 }],
    ['cast', { state: 'cast', move: 0, attack: -1, cast: 0.6 }]
  ];
  for (const id of ['blademaster', 'master_swordsman']) {
    const look = CLASS_LOOKS.find((l) => l.id === id)!;
    const rig = new HeroRig(look.lineId, look.tier, null, { detail: 'low' });
    try {
      const hfR = handFrameFor(look.weapon, 'R'), hfL = handFrameFor(look.weapon, 'L');
      const gripY = weaponMount(look.weapon).gripY;
      for (const [name, anim] of clips) {
        for (let i = 0; i < 90; i++) rig.update(1 / 60, 0.5 + i / 60, anim);
        rig.root.updateMatrixWorld(true);
        // One blade in each fist: right blade in the right fist, off-hand blade in the left fist, never the shield socket.
        assert.equal(rig.weapon.parent, rig.sockets.handR, `${id} ${name}: right blade in the right fist`);
        assert.ok(rig.offhand, `${id} ${name}: second blade exists`);
        assert.equal(rig.offhand!.parent!.parent, rig.foreL, `${id} ${name}: off-hand blade rides the left forearm`);
        assert.notEqual(rig.offhand!.parent, rig.sockets.handL, `${id} ${name}: off-hand blade is not in the shield socket`);
        assert.ok(rig.offhand!.visible, `${id} ${name}: off-hand blade is drawn`);
        const checkGrip = (w: THREE.Group, hf: typeof hfR, tag: string): void => {
          const poleW = hf.pole.clone().applyMatrix4((tag === 'right' ? rig.foreR : rig.foreL).matrixWorld);
          const inW = poleW.clone().applyMatrix4(w.matrixWorld.clone().invert());
          assert.ok(Math.hypot(inW.x, inW.z) < 0.004 && Math.abs(inW.y - gripY) < 0.004, `${id} ${name} ${tag}: blade grip misses the fist (${inW.x.toFixed(3)}, ${inW.y.toFixed(3)}, ${inW.z.toFixed(3)})`);
        };
        checkGrip(rig.weapon, hfR, 'right');
        checkGrip(rig.offhand!, hfL, 'left');
        // Both blades point the same way in the torso frame: the left blade mirrors the right blade.
        const invTorso = rig.torso.getWorldQuaternion(new THREE.Quaternion()).invert();
        const rDir = new THREE.Vector3(0, 1, 0).transformDirection(rig.weapon.matrixWorld).applyQuaternion(invTorso);
        const lDir = new THREE.Vector3(0, 1, 0).transformDirection(rig.offhand!.matrixWorld).applyQuaternion(invTorso);
        const rEdge = new THREE.Vector3(1, 0, 0).transformDirection(rig.weapon.matrixWorld).applyQuaternion(invTorso);
        const lEdge = new THREE.Vector3(1, 0, 0).transformDirection(rig.offhand!.matrixWorld).applyQuaternion(invTorso);
        const err = Math.max(Math.abs(lDir.x + rDir.x), Math.abs(lDir.y - rDir.y), Math.abs(lDir.z - rDir.z), Math.abs(lEdge.x + rEdge.x), Math.abs(lEdge.y - rEdge.y), Math.abs(lEdge.z - rEdge.z));
        assert.ok(err < 0.03, `${id} ${name}: left blade is not the mirror of the right blade (${err.toFixed(3)})`);
        if (name === 'idle') {
          assert.ok(Math.abs(rDir.y) > 0.95 && Math.abs(lDir.y) > 0.95, `${id} idle: both blades point up (${rDir.y.toFixed(2)}, ${lDir.y.toFixed(2)})`);
        }
        if (name === 'attack') {
          assert.ok(rDir.y > 0.35 && lDir.y > 0.35 && rDir.z > 0.1 && lDir.z > 0.1, `${id} attack: both blades point up and forward (${rDir.toArray().map((v) => v.toFixed(2))}, ${lDir.toArray().map((v) => v.toFixed(2))})`);
        }
      }
    } finally { rig.dispose(); }
    // Shield equipped: the shield fills the left fist, so no off-hand blade exists or sits in that fist in any clip.
    const armed = new HeroRig(look.lineId, look.tier, null, { detail: 'low', shield: true });
    try {
      assert.ok(armed.shield, `${id} shield: shield mounted`);
      assert.equal(armed.offhand, null, `${id} shield: no off-hand blade`);
      assert.equal(armed.shield!.parent, armed.sockets.handL, `${id} shield: shield sits in the left fist socket`);
      assert.equal(armed.weapon.parent, armed.sockets.handR, `${id} shield: right blade stays in the right fist`);
      assert.equal(armed.root.getObjectByName('weapon_off'), undefined, `${id} shield: no off-hand weapon group exists`);
      const bladeMats = new Set<any>([armed.mats.blade, armed.mats.bladeCore, ...Object.values(armed.swordMats ?? {})]);
      for (const [name, anim] of clips) {
        for (let i = 0; i < 60; i++) armed.update(1 / 60, 0.5 + i / 60, anim);
        armed.root.updateMatrixWorld(true);
        let inLeftFist = 0;
        armed.sockets.handL.traverse((o: any) => { if (o.isMesh && bladeMats.has(o.material)) inLeftFist++; });
        assert.equal(inLeftFist, 0, `${id} shield ${name}: a blade mesh shares the left fist with the shield`);
        assert.equal(armed.offhand, null, `${id} shield ${name}: no off-hand blade during the clip`);
      }
    } finally { armed.dispose(); }
  }
});
