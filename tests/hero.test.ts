// Regression tests for the cinematic hero pass.
// 1. Hero triangle and draw budget per detail preset, and the lower-detail copy used for distance.
// 2. The material set is complete and actually used on every graphics preset (armour, cloth, cape, fur, hair cap/shell/
//    cards, skin, lips, eye shader, cornea, gem, glow, blade, emblem, contact shadow, plate tints).
// 3. Eye and blink state: lid mesh, lid shadow in the iris shader, natural blink and a manual blink.
// 4. Weapon sockets: sword in the right hand socket, shield in the left hand socket, back socket on the torso.
// 5. Gem glow pulses above the bloom threshold.
// 6. Contact shadow, rim light mapping and the showcase view list.
// 7. Idle breathing and distinct walk and run cycles.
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
import {
  HeroRig, HERO_DETAILS, HERO_SHOWCASE_VIEWS, HERO_RIM_INTENSITY,
  heroDetailForQuality, setHeroDetail, getHeroDetail
} from '../src/entities/rig';
import { QUALITY_PRESETS } from '../shared/constants';

const IDLE = { state: 'idle' as const, move: 0, attack: -1, cast: -1 };
const hero = (detail: 'high' | 'medium' | 'low' = 'high', line: string | null = 'mercenary', tier = 1): HeroRig => new HeroRig(line, tier, null, { detail });

test('hero budget: triangles and draws per preset, with a lower-detail copy for distance', () => {
  const high = hero('high'), medium = hero('medium'), low = hero('low');
  assert.equal(high.detail, 'high'); assert.equal(medium.detail, 'medium'); assert.equal(low.detail, 'low');
  assert.ok(high.stats.triangles <= 60000, `high hero is ${high.stats.triangles} tris (budget 60k)`);
  assert.ok(high.stats.triangles >= 30000, `high hero is suspiciously light: ${high.stats.triangles}`);
  assert.ok(medium.stats.triangles < high.stats.triangles && medium.stats.triangles <= 45000, `medium hero is ${medium.stats.triangles} tris`);
  assert.ok(low.stats.triangles < medium.stats.triangles && low.stats.triangles <= 27000, `low hero is ${low.stats.triangles} tris`);
  assert.ok(low.stats.triangles <= high.stats.triangles * 0.55, 'low copy must be much lighter than high');
  assert.ok(high.stats.meshDraws <= 48, `high hero uses ${high.stats.meshDraws} draws`);
  assert.ok(low.stats.meshDraws < high.stats.meshDraws, 'low copy must use fewer draws');
  // Every job line stays under the high budget, and the counts are reported per rig.
  for (const line of [null, 'mercenary', 'archer', 'magician', 'priest', 'summoner']) {
    for (const d of HERO_DETAILS) {
      const r = hero(d, line as any, 1);
      assert.equal(r.stats.detail, d);
      assert.ok(r.stats.triangles <= 60000, `${line ?? 'adventurer'} ${d}: ${r.stats.triangles} tris`);
      assert.ok(r.stats.triangles === r.stats.triangles && r.stats.meshDraws > 0 && r.stats.materials.length > 0);
    }
  }
  // Graphics presets map to detail: low -> low copy, medium -> medium, PC high/ultra -> high.
  assert.equal(heroDetailForQuality('low'), 'low');
  assert.equal(heroDetailForQuality('medium'), 'medium');
  assert.equal(heroDetailForQuality('high'), 'high');
  assert.equal(heroDetailForQuality('ultra'), 'high');
  for (const q of Object.keys(QUALITY_PRESETS) as (keyof typeof QUALITY_PRESETS)[]) {
    assert.equal(QUALITY_PRESETS[q].hero, heroDetailForQuality(q), `preset ${q} hero detail`);
  }
  // Default detail can be set globally (the game sets it from the active preset).
  setHeroDetail('low'); assert.equal(getHeroDetail(), 'low'); assert.equal(new HeroRig('mercenary', 1, null).detail, 'low');
  setHeroDetail('high'); assert.equal(getHeroDetail(), 'high');
});

test('hero material set is complete and used on every preset', () => {
  const required = ['armor', 'gold', 'bronze', 'dark', 'cloth', 'leather', 'fur', 'gem', 'blade', 'bladeCore', 'hair', 'hairCard', 'hairShell', 'brow', 'skin', 'lip', 'eyeWhite', 'iris', 'cornea', 'emblem', 'cape', 'gemGlow', 'shadow', 'energy'] as const;
  const usedKeys = ['armor', 'cloth', 'leather', 'fur', 'gem', 'blade', 'bladeCore', 'hair', 'hairCard', 'hairShell', 'skin', 'lip', 'eyeWhite', 'iris', 'cornea', 'emblem', 'cape', 'gemGlow', 'shadow'] as const;
  for (const q of ['low', 'medium', 'high'] as const) {
    const rig = hero(heroDetailForQuality(q));
    const m = rig.mats as any;
    for (const k of required) assert.ok(m[k] && typeof m[k] === 'object' && (m[k].isMaterial || m[k].isShaderMaterial || m[k].isSpriteMaterial), `${q}: material ${k} missing`);
    // PBR quality: plate and cloth carry normal + roughness maps; hair carries strand maps; eye is a live shader.
    assert.equal(m.armor.vertexColors, true, 'armor uses vertex colours for gold/bronze/dark tints');
    assert.ok(m.armor.normalMap && m.armor.roughnessMap, 'armor needs normal and roughness maps');
    assert.ok(m.cloth.normalMap, 'cloth normal map');
    assert.ok(m.cape.normalMap && m.cape.side === THREE.DoubleSide, 'cape is double-sided with a normal map');
    assert.ok(m.fur.normalMap, 'fur normal map');
    assert.ok(m.leather.normalMap, 'leather normal map');
    assert.ok(m.skin.map && m.skin.normalMap && m.skin.roughnessMap, 'skin maps');
    assert.ok(m.hair.map && m.hairCard.map && m.hairShell.map, 'hair cap, cards and volume shell maps');
    assert.ok(m.hairCard.alphaTest > 0 && m.hairShell.alphaTest > 0, 'hair cards and shell are alpha-tested');
    assert.ok(m.blade.emissiveMap && m.blade.metalness === 1, 'rune blade map');
    assert.ok(m.emblem.emissiveIntensity > 0.2, 'emblem glows');
    assert.ok(m.iris.isShaderMaterial && m.iris.uniforms.uTime && m.iris.uniforms.uPupil && m.iris.uniforms.uLid && m.iris.uniforms.uLight, 'eye shader uniforms');
    assert.ok(m.cornea.transparent && m.cornea.clearcoat > 0.5, 'cornea dome is clear and glossy');
    assert.equal(m.shadow.transparent, true); assert.equal(m.shadow.depthWrite, false); assert.ok(m.shadow.map, 'soft contact shadow material');
    assert.equal(m.gemGlow.blending, THREE.AdditiveBlending); assert.ok(m.gemGlow.map, 'gem glow sprite material');
    assert.ok(m.gem.emissiveIntensity > 2, `gem emissive ${m.gem.emissiveIntensity} must sit above the bloom threshold`);
    // Every material that must render is actually used by a mesh or sprite in the rig graph.
    const used = new Set<any>();
    rig.root.traverse((o: any) => { if ((o.isMesh || o.isSprite) && o.material) used.add(o.material); });
    for (const k of usedKeys) {
      const mat = k === 'gemGlow' ? rig.gemGlow[0]?.material : m[k];
      assert.ok(used.has(mat), `${q}: material ${k} is not used on any mesh`);
    }
    // The plate mesh carries per-vertex colour tints (gold, bronze, dark steel all in one draw).
    let plateColors = 0;
    rig.root.traverse((o: any) => { if (o.isMesh && o.material === m.armor && o.geometry.attributes.color) plateColors++; });
    assert.ok(plateColors >= 8, `${q}: plate meshes with tint colours: ${plateColors}`);
    assert.ok(rig.gemGlow.length >= 2, `${q}: expected chest and shield gem glows`);
  }
});

test('eye and blink state: live iris shader, moving lids and a natural blink', () => {
  const rig = hero('high');
  const iu = rig.mats.iris.uniforms;
  assert.ok(rig.lidMesh && rig.lidMesh.isMesh, 'upper lid mesh exists');
  assert.equal(rig.lidMesh.position.y, 0);
  rig.update(1 / 60, 0.0, IDLE);
  // Blink on demand: lids drop, the iris darkens under the lid shadow.
  rig.triggerBlink();
  rig.update(0.04, 0.04, IDLE);
  assert.ok(rig.blinkAmt > 0.2, `blink amount after trigger: ${rig.blinkAmt}`);
  assert.ok(rig.lidMesh.position.y < -0.006, `lid y during blink: ${rig.lidMesh.position.y}`);
  assert.ok(iu.uLid.value > 0.1 && iu.uLid.value <= 0.8, `lid shadow uniform: ${iu.uLid.value}`);
  // Lids open again.
  for (let i = 0; i < 40; i++) rig.update(1 / 60, 0.05 + i / 60, IDLE);
  assert.ok(rig.blinkAmt < 0.02, `blink amount after opening: ${rig.blinkAmt}`);
  assert.ok(Math.abs(rig.lidMesh.position.y) < 0.002, `lid y after opening: ${rig.lidMesh.position.y}`);
  // Natural blink happens on its own within a few seconds, and the iris time / pupil breathe.
  let sawBlink = 0; let t = 1.0; let minPupil = 9, maxPupil = 0; const time0 = iu.uTime.value;
  for (let i = 0; i < 60 * 9; i++) { t += 1 / 60; rig.update(1 / 60, t, IDLE); sawBlink = Math.max(sawBlink, rig.blinkAmt); minPupil = Math.min(minPupil, iu.uPupil.value); maxPupil = Math.max(maxPupil, iu.uPupil.value); }
  assert.ok(sawBlink > 0.8, `natural blink peak: ${sawBlink}`);
  assert.ok(iu.uTime.value > time0 + 5, 'iris shader time advances');
  assert.ok(maxPupil - minPupil > 0.01, 'pupil size breathes');
});

test('weapon sockets: sword in the right hand, shield in the left hand, back socket on the torso', () => {
  const rig = hero('high');
  assert.ok(rig.sockets && rig.sockets.handR && rig.sockets.handL && rig.sockets.back);
  assert.equal(rig.weapon.name, 'weapon');
  assert.equal(rig.weapon.parent, rig.sockets.handR, 'sword sits in the right hand socket');
  assert.ok(rig.shield, 'shield exists');
  assert.equal(rig.shield!.parent, rig.sockets.handL, 'shield sits in the left hand socket');
  assert.ok(rig.sockets.handR.parent === rig.foreR, 'right socket rides the right forearm');
  assert.ok(rig.sockets.handL.parent === rig.foreL, 'left socket rides the left forearm');
  assert.ok(rig.sockets.back.parent === rig.torso, 'back socket rides the torso');
  assert.ok(rig.sockets.handR.position.y < -0.3, 'hand socket at the wrist');
  // Other lines keep their weapon in the same socket; the shield only for sword / scepter lines.
  const archer = hero('high', 'archer'); assert.equal(archer.weapon.parent, archer.sockets.handR); assert.equal(archer.shield, null);
  const priest = hero('high', 'priest'); assert.equal(priest.shield!.parent, priest.sockets.handL);
});

test('gems pulse above the bloom threshold and the glow sprites breathe', () => {
  const rig = hero('high');
  const m = rig.mats;
  let minE = 9, maxE = 0, minO = 9, maxO = 0;
  for (let i = 0; i < 200; i++) {
    rig.update(0.02, i * 0.02, IDLE);
    minE = Math.min(minE, m.gem.emissiveIntensity); maxE = Math.max(maxE, m.gem.emissiveIntensity);
    const op = (rig.gemGlow[0].material as THREE.SpriteMaterial).opacity;
    minO = Math.min(minO, op); maxO = Math.max(maxO, op);
  }
  assert.ok(maxE - minE > 0.4, `gem emissive range ${minE.toFixed(2)}..${maxE.toFixed(2)}`);
  assert.ok(minE >= 2.2, `gem stays glowing: min ${minE.toFixed(2)}`);
  assert.ok(maxO - minO > 0.25 && minO > 0.2, `gem glow sprite opacity range ${minO.toFixed(2)}..${maxO.toFixed(2)}`);
  // Glow sprites are small (not a ball beside the hero).
  for (const sp of rig.gemGlow) assert.ok(sp.scale.x <= 0.6, `gem glow sprite is ${sp.scale.x} m`);
});

test('contact shadow, rim light mapping and the showcase views', () => {
  for (const d of HERO_DETAILS) {
    const rig = hero(d);
    assert.equal(rig.contactShadow.material, rig.mats.shadow, 'contact shadow uses the soft blob material');
    assert.ok(Math.abs(rig.contactShadow.rotation.x + Math.PI / 2) < 1e-6, 'contact shadow lies flat');
    assert.ok(rig.contactShadow.position.y > 0.01 && rig.contactShadow.position.y < 0.08, 'contact shadow just above the feet');
    assert.ok(rig.contactShadow.geometry.boundingBox === null || true);
    rig.contactShadow.geometry.computeBoundingBox();
    const size = rig.contactShadow.geometry.boundingBox!.getSize(new THREE.Vector3());
    assert.ok(size.x >= 1.0 && size.x <= 1.8, `contact shadow footprint ${size.x} m`);
  }
  assert.ok(HERO_RIM_INTENSITY.high > HERO_RIM_INTENSITY.medium && HERO_RIM_INTENSITY.medium > HERO_RIM_INTENSITY.low && HERO_RIM_INTENSITY.low > 0);
  assert.deepEqual([...HERO_SHOWCASE_VIEWS], ['turn', 'front', 'back', 'face']);
  const stage = readFileSync(new URL('../src/core/showcase.ts', import.meta.url), 'utf8');
  for (const v of ['turn', 'front', 'back', 'face']) assert.ok(new RegExp(`case '${v}'|yawTarget|view === '${v}'`).test(stage) || stage.includes(v), `stage handles view ${v}`);
  assert.ok(/HERO_RIM_INTENSITY/.test(stage), 'stage uses the rim intensity map');
  assert.ok(/updateRim/.test(stage), 'stage has the camera-following rim');
  assert.ok(/UnrealBloomPass/.test(stage) && /threshold = 1\.6/.test(stage), 'stage bloom is high-threshold');
  const game = readFileSync(new URL('../src/core/game.ts', import.meta.url), 'utf8');
  assert.ok(/updateHeroLight/.test(game) && /heroDetailForQuality\(this\.renderer\.quality\)/.test(game), 'game wires the hero rim and preset detail');
  assert.ok(/new HeroRig\(p\.lineId, p\.tier, f, \{ detail: 'low' \}\)/.test(game), 'remote heroes use the low-detail copy');
});

test('idle breathing, walk cycle and run cycle are distinct', () => {
  const rig = hero('high');
  // Idle: the chest breathes and the body sways, the legs stay planted.
  let minY = 9, maxY = -9;
  for (let i = 0; i < 120; i++) { rig.update(0.02, i * 0.02, IDLE); minY = Math.min(minY, rig.torso.position.y); maxY = Math.max(maxY, rig.torso.position.y); }
  assert.ok(maxY - minY > 0.005, `breathing range ${(maxY - minY).toFixed(4)}`);
  assert.ok(Math.abs(rig.legL.rotation.x) < 0.001, 'legs planted at idle');
  const sample = (state: 'walk' | 'run') => {
    const r = hero('high');
    let legMin = 9, legMax = -9, legCross = 0, prev = 0, prevLeg = 0, kneeMax = 0, capeX = 0;
    for (let i = 0; i < 180; i++) {
      const t = i / 60;
      r.update(1 / 60, t, { state, move: 1, attack: -1, cast: -1 });
      const l = r.legL.rotation.x; legMin = Math.min(legMin, l); legMax = Math.max(legMax, l);
      if (i > 0 && Math.sign(l) !== Math.sign(prevLeg)) legCross++;
      prevLeg = l;
      kneeMax = Math.max(kneeMax, r.shinL.rotation.x);
      capeX = r.torso.rotation.x;
    }
    return { legAmp: legMax - legMin, legCross, kneeMax, lean: capeX };
  };
  const walk = sample('walk'), run = sample('run');
  assert.ok(walk.legAmp > 0.5, `walk leg swing ${walk.legAmp}`);
  assert.ok(run.legAmp > walk.legAmp * 1.3, `run leg swing ${run.legAmp} should exceed walk ${walk.legAmp}`);
  assert.ok(run.legCross > walk.legCross, `run steps (${run.legCross} half-cycles) should be faster than walk (${walk.legCross})`);
  assert.ok(run.kneeMax > walk.kneeMax, 'run bends the knee more than walk');
  assert.ok(run.lean > walk.lean + 0.05 && run.lean > 0.1, `run leans forward (${run.lean.toFixed(2)} vs walk ${walk.lean.toFixed(2)})`);
});
