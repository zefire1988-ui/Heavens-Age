// Armory gallery tests: the in-game Armory panel (MENU -> Armory, V) shows every armor set and every weapon that was
// added to the game on the hero. Checks the catalog, that every entry has its GLB on disk, that every entry binds on
// the hero rig through the existing armor / sword loaders, and the menu, hotkey, panel and CSS wiring.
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

import { ALL_ARMOR_SETS, armorGlbPath } from '../shared/armorSets';
import { ALL_COLLECTION_WEAPONS, LEGENDARY_SWORDS, swordGlbPath } from '../shared/swordCollection';
import { COLLECTION_ENTRIES, HERO_SWORD_ENTRY, collectionEntry } from '../shared/collectionCatalog';
import { HeroRig } from '../src/entities/rig';
import { COLLECTION_SNAP_W, COLLECTION_SNAP_H } from '../src/core/collectionStage';

const read = (rel: string): string => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const exists = (rel: string): boolean => existsSync(new URL('../' + rel, import.meta.url));
const glbMagic = (rel: string): string => { const b = readFileSync(new URL('../' + rel, import.meta.url)); return b.subarray(0, 4).toString('ascii'); };

test('armory catalog: 39 armor sets, 35 collection weapons and the hero greatsword, in display order', () => {
  const armor = COLLECTION_ENTRIES.filter((e) => e.group === 'armor');
  const weapons = COLLECTION_ENTRIES.filter((e) => e.group === 'weapon');
  assert.equal(armor.length, 39, 'all 39 armor sets (batches 1, 2, 3a and 3b)');
  assert.equal(weapons.length, 36, '34 swords + grey chopper axe + hero greatsword');
  assert.equal(COLLECTION_ENTRIES.length, 75, '75 entries in total');
  assert.deepEqual(armor.map((e) => e.id), ALL_ARMOR_SETS.map((a) => a.id), 'armor entries follow ALL_ARMOR_SETS');
  assert.deepEqual(weapons.map((e) => e.id), [...ALL_COLLECTION_WEAPONS.map((s) => s.id), HERO_SWORD_ENTRY.id], 'weapon entries follow ALL_COLLECTION_WEAPONS then the hero sword');
  for (const id of ['arm_dawnshepherd', 'arm_elderbough', 'arm_stormfang_reaver', 'arm_emberplume_aegis', 'arm_crimsonsigil_bulwark']) {
    assert.ok(armor.some((e) => e.id === id), `${id} is in the gallery`);
  }
  for (const s of LEGENDARY_SWORDS) assert.ok(weapons.some((e) => e.id === s.id && e.rarity === 'legendary'), `${s.name} is in the gallery`);
  assert.ok(weapons.some((e) => e.id === 'ax_grey_chopper'), 'the grey chopper axe is in the gallery');
  assert.equal(HERO_SWORD_ENTRY.group, 'weapon'); assert.equal(HERO_SWORD_ENTRY.heroSword, true); assert.equal(HERO_SWORD_ENTRY.id, 'sword_hero');
  assert.equal(COLLECTION_ENTRIES[COLLECTION_ENTRIES.length - 1], HERO_SWORD_ENTRY, 'hero greatsword is the last entry');
  assert.equal(new Set(COLLECTION_ENTRIES.map((e) => e.key)).size, 75, 'unique keys');
  assert.equal(new Set(COLLECTION_ENTRIES.map((e) => e.group + '|' + e.id)).size, 75, 'unique group + id');
  for (const e of COLLECTION_ENTRIES) {
    assert.ok(e.name.length > 0, `${e.key} has a name`);
    assert.ok(Number.isFinite(e.level) && e.level >= 1, `${e.key} has a level`);
    assert.ok(e.desc.length > 10, `${e.key} has a description`);
    assert.ok(['armor', 'weapon'].includes(e.group), `${e.key} is grouped as Armor or Weapons`);
  }
  assert.equal(collectionEntry('armor:arm_emberplume_aegis')?.name, 'Emberplume Aegis');
  assert.equal(collectionEntry('weapon:sw_pyreheart')?.name, 'Pyreheart');
  assert.equal(collectionEntry('hero_sword')?.id, 'sword_hero');
  assert.equal(collectionEntry('nope'), null);
});

test('armory catalog: every entry has its GLB under the existing public/models paths', () => {
  for (const e of COLLECTION_ENTRIES) {
    const rel = e.heroSword ? 'public/models/sword_hero.glb' : 'public' + (e.group === 'armor' ? armorGlbPath(e.id) : swordGlbPath(e.id));
    assert.ok(exists(rel), `${e.key}: ${rel} exists`);
    assert.ok(statSync(new URL('../' + rel, import.meta.url)).size > 10000, `${e.key}: GLB is not empty`);
    assert.equal(glbMagic(rel), 'glTF', `${e.key}: valid GLB header`);
  }
});

test('armory catalog: every entry binds on the hero rig through the existing armor and sword loaders', () => {
  for (const e of COLLECTION_ENTRIES) {
    const rig = new HeroRig('mercenary', 0, null, { detail: 'low' });
    try {
      if (e.group === 'armor') {
        rig.setEquippedArmor(e.id);
        assert.equal(rig.equippedArmorId, e.id, `${e.key}: armor set equipped`);
        assert.ok(rig.armorEquipped(), `${e.key}: armor parts bound`);
      } else if (e.heroSword) {
        rig.setEquippedSword(null);
        assert.equal(rig.weaponKind, 'vow', `${e.key}: hero greatsword is the mercenary default weapon`);
        assert.equal(rig.equippedSwordId, null);
      } else {
        rig.setEquippedSword(e.id);
        assert.equal(rig.equippedSwordId, e.id, `${e.key}: weapon mounted in the right hand`);
      }
    } finally { rig.dispose(); }
  }
});

test('armory panel wiring: MENU entry, V hotkey, panel actions and phone / PC layout', () => {
  const ui = read('src/ui/ui.ts');
  const panels = read('src/ui/panels.ts');
  const stage = read('src/core/collectionStage.ts');
  const css = read('src/styles.css');
  assert.ok(/data-ui="panel" data-panel="collection">[^<]*<kbd>V<\/kbd>/.test(ui), 'MENU tab has the Armory button with the V hotkey');
  assert.ok(/KeyV: 'collection'/.test(ui), 'V opens and closes the Armory (same hotkey map as the other menus)');
  assert.ok(/activePanel === 'collection' && \(e\.code === 'ArrowLeft' \|\| e\.code === 'ArrowRight'\)/.test(ui), 'arrow keys step through the entries');
  assert.ok(/k === 'collection'\) html = this\.renderCollection\(\)/.test(panels), 'panels dispatch the collection kind');
  assert.ok(/k === 'collection'\) this\.setupCollection\(\)/.test(panels), 'snapshot starts after the panel renders');
  assert.ok(/this\.colStage\.stop\(\); this\.colStage = null;/.test(panels), 'closing the panel frees the stage');
  for (const a of ['colPick', 'colPrev', 'colNext']) assert.ok(new RegExp(`case '${a}'`).test(panels), `${a} action handled`);
  assert.ok(/data-a="colPrev"/.test(panels) && /data-a="colNext"/.test(panels), 'Prev and Next buttons');
  assert.ok(/data-a="colPick" data-key=/.test(panels), 'clickable entry list');
  assert.ok(/list\('armor', 'Armor', armor\)\}\$\{list\('weapon', 'Weapons', weapons\)/.test(panels), 'grouped as Armor and Weapons');
  assert.ok(/Loading \$\{escapeHtml\(sel\.name\)\}…/.test(panels), 'placeholder text while a model loads');
  assert.ok(/window\.innerWidth < 720 \? 'low' : 'high'/.test(panels), 'low detail on a phone, high on PC');
  // Stage: existing rig loaders only, one rig per snapshot, freed in finally, no per-frame loop.
  assert.ok(/new HeroRig\('mercenary', 0, null, \{ detail \}\)/.test(stage), 'default hero on the shared rig');
  assert.ok(/rig\.setEquippedArmor\(entry\.id\)/.test(stage) && /await loadArmorGLB\(def\)/.test(stage), 'armor uses the existing armor loader');
  assert.ok(/rig\.setEquippedSword\(entry\.id\)/.test(stage) && /await loadCollectionSwordGLB\(def\)/.test(stage), 'weapons use the existing sword loader');
  assert.ok(/loadHeroSwordGLB\(\)/.test(stage), 'hero greatsword uses its existing loader');
  assert.ok(/renderToTarget\(this\.target, this\.scene, this\.camera\)/.test(stage), 'draws with the main game renderer');
  assert.ok(/finally \{[\s\S]*?if \(rig\) \{ this\.scene\.remove\(rig\.root\); rig\.dispose\(\); \}/.test(stage), 'the hero rig is freed after each snapshot');
  assert.ok(/stop\(\): void \{[\s\S]*this\.target\.dispose\(\)[\s\S]*this\.envRT\?\.dispose\(\)/.test(stage), 'render target and env map freed on close');
  assert.ok(!/requestAnimationFrame/.test(stage), 'no per-frame loop: one snapshot per selection');
  assert.ok(!/['"][^'"]*\.glb['"]/.test(stage) && !/['"][^'"]*\.glb['"]/.test(read('shared/collectionCatalog.ts')), 'no hard-coded model paths (existing shared loaders only)');
  assert.ok(/COLLECTION_SNAP_W = 600/.test(stage) && /COLLECTION_SNAP_H = 750/.test(stage) && COLLECTION_SNAP_W / COLLECTION_SNAP_H === 0.8, '4:5 snapshot');
  // CSS: two columns on PC, one column on a phone, placeholder and list styles.
  assert.ok(/\.col-layout \{ display: grid; grid-template-columns: minmax\(0, 330px\) minmax\(0, 1fr\)/.test(css), 'PC layout: stage beside the lists');
  assert.ok(/@media \(max-width: 760px\) \{\s*\.col-layout \{ grid-template-columns: 1fr;/.test(css), 'phone layout: one column');
  assert.ok(/\.col-loading\.hidden \{ display: none; \}/.test(css) && /\.col-item\.active \{/.test(css), 'placeholder and active entry styles');
  assert.ok(/\.col-item \{[^}]*min-height: 44px/.test(css), 'tap targets at least 44 px on a phone');
});
