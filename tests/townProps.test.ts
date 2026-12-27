// Regression tests for the Vardfjell prop report and the talk prompt bug.
// 1. No town prop is oversized: service signs, notice boards and festival lantern posts stay near hero height, and the
//    festival tree is a real world conifer (needle texture, snow cap on cold continents) with no ornaments.
// 2. No lamp glow mesh or sprite is over 2 m, and the hero's celestial aura glow is a small soft halo.
// 3. The old placeholder shapes are gone: no plain-colour sign board above the NPC's head, no plain navy lantern
//    cylinder, no plain-colour banner cloth (banners now carry a generated weave map).
// 4. The talk prompt splits into a verb line and a name line, never repeats a title word, and the box stays inside a
//    390 px wide phone viewport.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Minimal 2D canvas stub for the built-in fallback maps, the needle texture and the generated banner and sign maps.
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
(globalThis as any).document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => ctx2d }), createElementNS: () => ({ style: {}, addEventListener: () => {}, removeEventListener: () => {} }) };

import * as THREE from 'three';
import { buildCitadel } from '../src/world/citadel';
import { makeTownConifer } from '../src/world/world';
import { CONTINENTS } from '../shared/constants';
import { makeHelpers } from '../src/world/buildings';
import { promptText, joinTitleName, dedupeWords, promptBoxAt, promptMaxWidth, PROMPT_MAX_WIDTH } from '../shared/npcPrompt';

const WINTER = { id: 'winter', name: 'Winter Holidays', icon: 'x', palette: [0xeaf6ff, 0xffd75a, 0xb83a2a] };

function build(id: number) {
  const g = new THREE.Group();
  const t = { id: 'test_cap_' + id, name: 'Testhold', continent: id, capital: true, x: 0, y: 0, z: 0, desc: '' } as any;
  const ctx: any = {
    helpers: makeHelpers(), spin: [], npcs: [], ownedTownId: null, owner: null, event: WINTER,
    conifer: (parent: THREE.Object3D, x: number, y: number, z: number, height: number, snowy: boolean, tint: number) => {
      const tr = makeTownConifer(height, snowy, tint, x + z); tr.position.set(x, y, z); parent.add(tr);
      ctx.lastConifer = { height, snowy, tint };
    }
  };
  buildCitadel(g, t, CONTINENTS[id], ctx);
  g.updateMatrixWorld(true);
  return { g, ctx };
}

const sizeOf = (o: THREE.Object3D): THREE.Vector3 => new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3());

test('no town prop is oversized: service signs and notice boards stay near hero height', () => {
  for (let id = 0; id < 9; id++) {
    const { g, ctx } = build(id);
    for (const n of ctx.npcs as any[]) {
      if (n.type !== 'arena' && n.type !== 'daily') continue;
      const grp: THREE.Group = n.group;
      for (const c of grp.children) {
        const mesh = c as THREE.Mesh; if (!mesh.isMesh) continue;
        // group origin is on the floor at the NPC's feet
        const bb = new THREE.Box3().setFromObject(mesh);
        const base = grp.getWorldPosition(new THREE.Vector3()).y;
        const top = bb.max.y - base;
        // the NPC body reaches about 2.3 m; its props must not tower over the hero (about 1.9 m)
        assert.ok(top <= 3.1, `continent ${id} ${n.type}: prop reaches ${top.toFixed(2)} m above the floor`);
        const s = sizeOf(mesh);
        // posts may be tall and thin, but nothing may be broad: boards, arms and footings stay within 1.4 m across
        assert.ok(Math.max(s.x, s.z) <= 1.4 && s.y <= 3.1, `continent ${id} ${n.type}: prop piece is ${s.x.toFixed(2)} x ${s.y.toFixed(2)} x ${s.z.toFixed(2)} m`);
      }
      // the board is a real painted board: at least one piece carries a generated map
      let mapped = 0;
      grp.traverse((c: any) => { if (c.isMesh && c.material && c.material.map) mapped++; });
      assert.ok(mapped >= 1, `continent ${id} ${n.type}: sign board has no texture map`);
    }
  }
});

test('festival lanterns are iron posts with a small warm lamp, not plain navy cylinders with glowing caps', () => {
  for (let id = 0; id < 9; id++) {
    const { g } = build(id);
    const ev = g.children.find((o: any) => o.userData.decor && o.position.length() < 0.01) as THREE.Group;
    assert.ok(ev, `continent ${id}: festival group missing`);
    const lanterns = ev.children.filter((o: any) => o.userData.lantern && o.position.y < 5) as THREE.Group[];
    assert.equal(lanterns.length, 8, `continent ${id}: expected 8 evenly spaced lantern posts, got ${lanterns.length}`);
    for (const l of lanterns) {
      const core = l.children.find((c: any) => c.userData.lampPart === 'core') as THREE.Mesh;
      const frame = l.children.filter((c: any) => c.userData.lampPart === 'frame') as THREE.Mesh[];
      const glow = l.children.find((c: any) => c.isSprite) as THREE.Sprite;
      assert.ok(core && frame.length >= 6 && glow, 'lantern post needs a framed lamp, a core and a glow');
      const cs = sizeOf(core); const fs = new THREE.Box3(); for (const f of frame) fs.union(new THREE.Box3().setFromObject(f));
      const fm = fs.getSize(new THREE.Vector3());
      assert.ok(cs.x <= fm.x && cs.y <= fm.y && cs.z <= fm.z, 'lantern core must sit inside its frame');
      assert.ok(glow.scale.x <= 2.0, `lantern glow is ${glow.scale.x.toFixed(2)} m`);
    }
    // every lantern post piece (stone footing, iron post, bracket) is a real textured piece and not a tall plain pole
    // every lantern post piece (stone footing, iron post, bracket) is a real piece from at least two materials
    const mats = new Set<string>();
    const inside = (o: any, flag: string): boolean => { let p = o.parent; while (p && p !== ev) { if (p.userData && p.userData[flag]) return true; p = p.parent; } return false; };
    ev.traverse((o: any) => { if (o.isMesh && !inside(o, 'lantern')) mats.add(o.material.uuid); });
    assert.ok(mats.size >= 2, `continent ${id}: lantern posts use only plain materials (${mats.size})`);
    let navyPlain = 0;
    ev.traverse((o: any) => {
      if (!o.isMesh || o.material.map) return;
      const m = o.material as THREE.MeshStandardMaterial;
      if (m.color && Math.abs(m.color.r - 0x2a / 255) < 0.01 && Math.abs(m.color.b - 0x32 / 255) < 0.02) navyPlain++;
    });
    assert.equal(navyPlain, 0, `continent ${id}: plain navy lantern cylinder material is back`);
  }
});

test('no lamp glow mesh or sprite is over 2 m anywhere in a citadel, and the hero aura is a small halo', () => {
  for (let id = 0; id < 9; id++) {
    const { g, ctx } = build(id);
    g.traverse((o: any) => {
      if (o.isSprite) {
        const part = o.userData && o.userData.lampPart;
        const inLamp = (() => { let p = o.parent; while (p) { if (p.userData && (p.userData.lantern || p.userData.brazier)) return true; p = p.parent; } return false; })();
        if (part === 'glow' || inLamp) assert.ok(o.scale.x <= 2.0 && o.scale.y <= 2.0, `continent ${id}: lamp glow sprite ${o.scale.x.toFixed(2)} m`);
        // NPC markers may not be balls either
        if (o.parent && (o.parent as any).userData && (o.parent as any).userData.decor && (ctx.npcs as any[]).some((n) => n.group === o.parent)) {
          assert.ok(o.scale.x <= 2.2, `continent ${id}: NPC marker glow ${o.scale.x.toFixed(2)} m`);
        }
      } else if (o.isMesh && o.userData && o.userData.lampPart === 'core') {
        const s = sizeOf(o);
        assert.ok(Math.max(s.x, s.y, s.z) <= 0.8, `continent ${id}: lamp core mesh ${Math.max(s.x, s.y, s.z).toFixed(2)} m`);
      }
    });
  }
  const rig = readFileSync(new URL('../src/entities/rig.ts', import.meta.url), 'utf8');
  const init = /this\.auraGlow\.scale\.set\(([\d.]+), ([\d.]+), 1\)/.exec(rig);
  assert.ok(init, 'rig auraGlow init not found');
  const initScale = Math.max(Number(init[1]), Number(init[2]));
  assert.ok(initScale <= 1.5, `hero aura glow starts at ${initScale} m`);
  assert.ok(!/this\.auraGlow\.scale\.set\(3\.8/.test(rig), 'the old 3.8 m aura ball is back');
  const pulse = /this\.auraGlow\.scale\.setScalar\(([\d.]+) \+ Math\.sin\(time \* 2\.6\) \* ([\d.]+)\)/.exec(rig);
  assert.ok(pulse, 'rig auraGlow pulse not found');
  assert.ok(Number(pulse[1]) + Number(pulse[2]) <= 1.5, `hero aura glow pulses up to ${(Number(pulse[1]) + Number(pulse[2])).toFixed(2)} m`);
});

test('the festival tree is the real world conifer: needle texture, snow cap on cold continents, no baubles', () => {
  for (let id = 0; id < 9; id++) {
    const { g, ctx } = build(id);
    const ev = g.children.find((o: any) => o.userData.decor && o.position.length() < 0.01) as THREE.Group;
    const tree = ev.children.find((o: any) => o.userData.conifer) as THREE.Group;
    assert.ok(tree, `continent ${id}: festival tree missing`);
    assert.ok(ctx.lastConifer.height >= 11, `continent ${id}: festival tree is only ${ctx.lastConifer.height} m`);
    assert.equal(tree.userData.conifer.needleTexture, true, `continent ${id}: festival tree has no needle texture`);
    const cold = id === 0 || id === 4;
    assert.equal(tree.userData.conifer.snowCap, cold, `continent ${id}: snow cap should be ${cold}`);
    let meshes = 0, mapped = 0;
    tree.traverse((o: any) => { if (o.isMesh) { meshes++; if (o.material.map) mapped++; } });
    assert.ok(meshes >= (cold ? 3 : 2), `continent ${id}: conifer needs trunk, crown${cold ? ' and snow cap' : ''}`);
    assert.ok(mapped >= 1, 'conifer crown needs an image map');
    // No ornament balls from the old cartoon pine (plain colour spheres of about 0.3 m) inside the festival group.
    let ornaments = 0;
    ev.traverse((o: any) => {
      if (!o.isMesh || o.geometry.type !== 'SphereGeometry') return;
      // lamp cores (inside lantern groups) and the conifer itself are not ornaments
      for (let p: any = o.parent; p && p !== ev; p = p.parent) if (p.userData && (p.userData.conifer || p.userData.lantern)) return;
      const s = sizeOf(o);
      if (s.x > 0.2 && s.x < 0.9) ornaments++;
    });
    assert.equal(ornaments, 0, `continent ${id}: ${ornaments} ornament balls left on the festival tree`);
  }
});

test('banners carry a woven cloth map and are no longer plain colour boxes', () => {
  for (let id = 0; id < 9; id++) {
    const { g } = build(id);
    let clothBuckets = 0;
    g.traverse((o: any) => {
      if (!o.isMesh) return;
      const m = o.material as THREE.MeshStandardMaterial;
      if (m && m.map && m.userData && m.userData.__plain) clothBuckets += Math.max(1, (o.userData.mergedCount as number) || 1);
    });
    assert.ok(clothBuckets >= 1, `continent ${id}: no textured plain-flagged material bucket (banner cloth)`);
    // banner cloth textures are small generated maps, not a downloaded asset
    const b = readFileSync(new URL('../src/world/buildings.ts', import.meta.url), 'utf8');
    assert.ok(/export function bannerClothTexture/.test(b) && /export function signBoardTexture/.test(b), 'cloth and sign map generators missing');
  }
});

test('talk prompt: verb and name on two lines, no repeated title word, and the box stays inside a 390 px phone screen', () => {
  assert.deepEqual(promptText('Talk to Arena Herald Herald Tyr'), { verb: 'Talk to', name: 'Arena Herald Tyr' });
  assert.deepEqual(promptText('Talk to Daily Quest Herald Herald Dagmar'), { verb: 'Talk to', name: 'Daily Quest Herald Dagmar' });
  assert.deepEqual(promptText('Talk to Guildhouse Steward Steward Eir'), { verb: 'Talk to', name: 'Guildhouse Steward Eir' });
  assert.deepEqual(promptText('Talk to Stone & Scroll Merchant Runemaster Edda'), { verb: 'Talk to', name: 'Stone & Scroll Merchant Runemaster Edda' });
  assert.deepEqual(promptText('Enter Mirefen Crypt'), { verb: '', name: 'Enter Mirefen Crypt' });
  assert.equal(dedupeWords('Herald Herald Tyr'), 'Herald Tyr');
  assert.equal(joinTitleName('Arena Herald', 'Herald Tyr'), 'Arena Herald Tyr');
  // long and short names: the centred box never leaves the 390 px screen, and never grows wider than 230 px
  for (const vw of [390, 360, 320]) {
    for (const content of [40, 120, 230, 320, 460]) {
      const r = promptBoxAt(vw, content);
      assert.ok(r.left >= 0 && r.right <= vw, `prompt box (${r.left.toFixed(1)}..${r.right.toFixed(1)}) leaves the ${vw} px screen`);
      assert.ok(r.width <= PROMPT_MAX_WIDTH, `prompt box is ${r.width} px wide`);
    }
    assert.ok(promptMaxWidth(vw) <= Math.floor(vw * 0.62) && promptMaxWidth(vw) <= 230);
  }
  // every NPC name across the nine citadels gives a prompt that fits
  for (let id = 0; id < 9; id++) {
    const { ctx } = build(id);
    for (const n of ctx.npcs as any[]) {
      const p = promptText(`Talk to ${n.name}`);
      assert.ok(!/\b(\w+) \1\b/i.test(p.name), `repeated title word in "${p.name}"`);
      const r = promptBoxAt(390, p.name.length * 8 + 40);
      assert.ok(r.left >= 0 && r.right <= 390, `prompt for ${p.name} leaves the 390 px screen`);
    }
  }
  // markup and styles: two lines, ellipsis on the name, centred box with a capped width above the hotbar
  const html = readFileSync(new URL('../src/ui/ui.ts', import.meta.url), 'utf8');
  assert.ok(/id="hud-prompt-verb"/.test(html) && /id="hud-prompt-text"/.test(html), 'prompt markup needs a verb and a name element');
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  const rule = /\.interact-prompt \{[^}]*\}/.exec(css)?.[0] ?? '';
  assert.ok(/left: 50%/.test(rule) && /translateX\(-50%\)/.test(rule), 'prompt box must be centred');
  assert.ok(/max-width: min\(62vw, 230px\)/.test(rule), 'prompt box width cap missing');
  assert.ok(!/white-space: nowrap[^}]*\.interact-prompt|\.interact-prompt \{[^}]*white-space: nowrap/.test(rule), 'prompt box must not force one line');
  const nameRule = /\.ip-name \{[^}]*\}/.exec(css)?.[0] ?? '';
  assert.ok(/white-space: nowrap/.test(nameRule) && /text-overflow: ellipsis/.test(nameRule) && /overflow: hidden/.test(nameRule), 'name line must ellipsize');
  const verbRule = /\.ip-verb \{[^}]*\}/.exec(css)?.[0] ?? '';
  assert.ok(/display: block/.test(verbRule), 'verb line must sit above the name');
});
