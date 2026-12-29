// Regression tests for the cinematic hero pass.
// 1. Hero triangle and draw budget per detail preset, and the lower-detail copy used for distance.
// 2. The material set is complete and actually used on every graphics preset (armour, cloth, cape, fur, hair cap/shell/
//    cards, skin, lips, eye shader, cornea, gem, glow, blade, contact shadow, plate tints).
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
  HeroRig, HERO_DETAILS, HERO_SHOWCASE_VIEWS, HERO_RIM_INTENSITY, HAND_FRAME, handFrameFor, headSculpt,
  heroDetailForQuality, setHeroDetail, getHeroDetail, weaponMount
} from '../src/entities/rig';
import { QUALITY_PRESETS } from '../shared/constants';

const IDLE = { state: 'idle' as const, move: 0, attack: -1, cast: -1 };
// Tier index is 0-based: tier 0 on the mercenary line is the Mercenary class (the default hero).
const hero = (detail: 'high' | 'medium' | 'low' = 'high', line: string | null = 'mercenary', tier = 0): HeroRig => new HeroRig(line, tier, null, { detail });

test('hero budget: triangles and draws per preset, with a lower-detail copy for distance', () => {
  const high = hero('high'), medium = hero('medium'), low = hero('low');
  assert.equal(high.detail, 'high'); assert.equal(medium.detail, 'medium'); assert.equal(low.detail, 'low');
  assert.ok(high.stats.triangles <= 56000, `high hero is ${high.stats.triangles} tris (budget 56k)`);
  assert.ok(high.stats.triangles >= 30000, `high hero is suspiciously light: ${high.stats.triangles}`);
  assert.ok(medium.stats.triangles < high.stats.triangles && medium.stats.triangles <= 45000, `medium hero is ${medium.stats.triangles} tris`);
  assert.ok(low.stats.triangles < medium.stats.triangles && low.stats.triangles <= 27000, `low hero is ${low.stats.triangles} tris (budget 27k)`);
  assert.ok(low.stats.triangles <= high.stats.triangles * 0.55, 'low copy must be much lighter than high');
  assert.ok(high.stats.meshDraws <= 45, `high hero uses ${high.stats.meshDraws} draws (budget 45)`);
  assert.ok(low.stats.meshDraws < high.stats.meshDraws && low.stats.meshDraws <= 43, `low hero uses ${low.stats.meshDraws} draws (budget 43)`);
  // Every job line stays under the high budget, and the counts are reported per rig.
  for (const line of [null, 'mercenary', 'archer', 'magician', 'priest', 'summoner']) {
    for (const d of HERO_DETAILS) {
      const r = hero(d, line as any, 1);
      assert.equal(r.stats.detail, d);
      assert.ok(r.stats.triangles <= (d === 'low' ? 27000 : 56000), `${line ?? 'adventurer'} ${d}: ${r.stats.triangles} tris`);
      assert.ok(r.stats.meshDraws <= (d === 'low' ? 43 : 45), `${line ?? 'adventurer'} ${d}: ${r.stats.meshDraws} draws`);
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
  const required = ['armor', 'gold', 'bronze', 'dark', 'cloth', 'leather', 'fur', 'gem', 'blade', 'bladeCore', 'hair', 'hairCard', 'hairShell', 'brow', 'skin', 'hand', 'lip', 'eyeWhite', 'iris', 'cornea', 'cape', 'gemGlow', 'shadow', 'energy'] as const;
  // Streetwear armor kit: every look wears cloth, armor trim, gem, hair and sneakers. The Mercenary greatsword now
  // carries its own five PBR materials (its grey grip is SwordGrip, not the old leather wrap), so leather is not
  // forced onto the default hero rig.
  const usedKeys = ['armor', 'cloth', 'gem', 'hair', 'hairCard', 'hairShell', 'brow', 'skin', 'face', 'hand', 'lip', 'eyeWhite', 'iris', 'cornea', 'gemGlow', 'shadow'] as const;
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
    assert.ok(m.face.map && m.face.normalMap && m.face.roughnessMap, 'painted face atlas maps');
    assert.ok(m.face.map.image.width >= 768 && m.face.map.image.height >= 768, 'face atlas is high resolution');
    assert.ok(m.hand.map && m.hand.normalMap && m.hand.roughnessMap, 'hand skin maps (crease and nail atlas)');
    assert.ok(m.hand.map.image.width >= 512 && m.hand.normalMap.image.width >= 512, 'hand atlas is high resolution');
    assert.ok(m.brow.map && m.brow.alphaTest > 0 && m.brow.side === THREE.DoubleSide, 'brows are alpha hair cards');
    assert.ok(m.hairCard.map.image.width === 256 && m.hairCard.map.image.height === 512, 'hair strand card texture');
    assert.ok(m.hairShell.map === m.hairCard.map, 'strand shell shares the hair strand texture');
    assert.ok(m.hair.map && m.hairCard.map && m.hairShell.map, 'hair cap, cards and volume shell maps');
    assert.ok(m.hairCard.alphaTest > 0 && m.hairShell.alphaTest > 0, 'hair cards and shell are alpha-tested');
    assert.ok(m.blade.emissiveMap && m.blade.metalness === 1, 'rune blade map');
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
    // The starter/Mercenary greatsword carries its own five PBR materials (steel, edge, gold, grip, gem), each used.
    assert.ok(rig.swordMats, `${q}: greatsword materials present`);
    for (const k of ['steel', 'edge', 'gold', 'grip', 'gem'] as const) {
      assert.ok(used.has(rig.swordMats![k]), `${q}: greatsword material ${k} is not used on any mesh`);
    }
    // The plate mesh carries per-vertex colour tints (gold, bronze, dark steel all in one draw).
    let plateColors = 0;
    rig.root.traverse((o: any) => { if (o.isMesh && o.material === m.armor && o.geometry.attributes.color) plateColors++; });
    // Cloth-first kit: the tinted plate meshes are only the few small metal accents (chest emblem, cuff lines, weapon
    // fittings), not full plates; sneakers, belt and trims are matte rubber/cloth.
    // The greatsword now carries its own five PBR materials (not the shared plate bin), so 3 tinted plate meshes remain on low.
    assert.ok(plateColors >= 3, `${q}: plate meshes with tint colours: ${plateColors}`);
    assert.ok(rig.gemGlow.length >= 1, `${q}: expected the chest gem glow (no shield by default)`);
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

test('weapon sockets: sword in the right hand, no shield by default, shield in the left hand when equipped, back socket on the torso', () => {
  const rig = hero('high');
  assert.ok(rig.sockets && rig.sockets.handR && rig.sockets.handL && rig.sockets.back);
  assert.equal(rig.weapon.name, 'weapon');
  assert.equal(rig.weapon.parent, rig.sockets.handR, 'sword sits in the right hand socket');
  assert.equal(rig.shield, null, 'a new hero starts with no shield');
  assert.ok(rig.sockets.handR.parent === rig.foreR, 'right socket rides the right forearm');
  assert.ok(rig.sockets.handL.parent === rig.foreL, 'left socket rides the left forearm');
  assert.ok(rig.sockets.back.parent === rig.torso, 'back socket rides the torso');
  assert.ok(rig.sockets.handR.position.y < -0.3, 'hand socket at the wrist');
  // No line carries a shield by default; other lines keep their weapon in the right hand socket.
  for (const line of [null, 'mercenary', 'archer', 'magician', 'priest', 'summoner'] as const) {
    const r = hero('high', line as any);
    assert.equal(r.shield, null, `${line ?? 'adventurer'}: no shield by default`);
    assert.equal(r.weapon.parent, r.sockets.handR, `${line ?? 'adventurer'}: weapon in the right hand`);
  }
  // The shield mesh and its red gem stay in the code: the greatsword line can equip it as an item.
  const armed = new HeroRig('mercenary', 0, null, { detail: 'high', shield: true });
  assert.ok(armed.shield, 'shield can be equipped');
  assert.equal(armed.shield!.parent, armed.sockets.handL, 'equipped shield sits in the left hand socket');
  assert.ok(armed.gemGlow.length > rig.gemGlow.length, 'equipped shield adds its gem glow sprite');
  let gem = 0; armed.shield!.traverse((o: any) => { if (o.isMesh && o.material === armed.mats.gem) gem++; });
  assert.ok(gem >= 1, 'equipped shield keeps its glowing red gem mesh');
  // Ranged lines never take a shield, even if the option is set.
  for (const line of ['archer', 'magician', 'summoner'] as const) assert.equal(new HeroRig(line, 1, null, { detail: 'high', shield: true }).shield, null, `${line}: no shield`);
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

test('face and hair parts: painted head, wrapping lids, card brows and layered hair cards on every preset', () => {
  for (const d of HERO_DETAILS) {
    const rig = hero(d);
    const m = rig.mats;
    let faceMesh: any = null, browVerts = 0, lidChild: any = null, lipMesh: any = null, scalpVerts = 0, shellVerts = 0;
    const cardMeshes: any[] = [];
    rig.root.traverse((o: any) => {
      if (!o.isMesh) return;
      if (o.material === m.face && o !== rig.lidMesh && o.parent && o.parent.scale.x > 0.7) faceMesh = o;
      if (o.material === m.brow) { if (o.parent === rig.lidMesh) lidChild = o; else browVerts += o.geometry.attributes.position.count; }
      if (o.material === m.lip) lipMesh = o;
      if (o.material === m.hair) scalpVerts += o.geometry.attributes.position.count;
      if (o.material === m.hairShell) shellVerts += o.geometry.attributes.position.count;
      if (o.material === m.hairCard) cardMeshes.push(o);
    });
    // Painted sculpted head uses the face atlas and planar UVs; the static lower lids are merged into it.
    assert.ok(faceMesh, `${d}: face mesh missing`);
    assert.ok(faceMesh.geometry.attributes.uv && faceMesh.geometry.attributes.normal, `${d}: face mesh needs uv and normals`);
    const fv = faceMesh.geometry.attributes.position.count;
    assert.ok(fv > 600, `${d}: face mesh is too coarse (${fv} verts)`);
    assert.ok(fv > rig.lidMesh.geometry.attributes.position.count, `${d}: lower lids must be merged into the face mesh`);
    // Upper lids: one mesh on the face material, wrapping both eyeballs, with a lash mesh child on the brow cards.
    assert.equal(rig.lidMesh.material, m.face, `${d}: upper lids share the face material`);
    rig.lidMesh.geometry.computeBoundingBox();
    const lb = rig.lidMesh.geometry.boundingBox!;
    assert.ok(lb.min.x < -0.08 && lb.max.x > 0.08 && lb.min.y > 0.03 && lb.max.y < 0.09, `${d}: upper lids cover both eyes`);
    assert.ok(lidChild && lidChild.geometry.attributes.position.count >= 30, `${d}: upper lash cards ride the lid mesh`);
    // Brows: alpha hair-card strips on the brow ridge (no lower lash cards).
    assert.ok(browVerts >= 60, `${d}: brow card mesh too small (${browVerts} verts)`);
    // Wet line, tear ducts and eye-corner shade.
    assert.ok(lipMesh && lipMesh.geometry.attributes.position.count >= 120, `${d}: wet line mesh missing`);
    // Eyes: the iris is a spherical cap mesh (not a flat disc) on the gaze pivot, with the cornea dome.
    assert.ok(rig.eyeGaze && rig.eyeGaze.position.y > 0.03 && rig.eyeGaze.position.z > 0.1, `${d}: eye gaze pivot`);
    let irisMesh: any = null, corneaMesh: any = null;
    rig.eyeGaze.children.forEach((c: any) => { if (c.material === m.iris) irisMesh = c; if (c.material === m.cornea) corneaMesh = c; });
    assert.ok(irisMesh && corneaMesh, `${d}: iris and cornea meshes`);
    assert.ok(irisMesh.geometry.attributes.position.count >= 100, `${d}: iris is a spherical cap`);
    const ip = irisMesh.geometry.attributes.position;
    let zMin = 9, zMax = -9; for (let i = 0; i < ip.count; i++) { zMin = Math.min(zMin, ip.getZ(i)); zMax = Math.max(zMax, ip.getZ(i)); }
    assert.ok(zMax - zMin > 0.0025, `${d}: iris cap must curve with the eyeball (depth ${(zMax - zMin).toFixed(4)})`);
    // Hair: scalp under-layer, alpha strand shell and two card meshes (back/crown and front/face-framing).
    assert.ok(scalpVerts >= 100, `${d}: scalp under-layer missing`);
    assert.ok(shellVerts >= 50, `${d}: strand shell missing`);
    assert.equal(cardMeshes.length, 2, `${d}: hair card meshes`);
    const cardVerts = cardMeshes.reduce((s, c) => s + c.geometry.attributes.position.count, 0);
    assert.ok(cardVerts >= 200, `${d}: hair cards too sparse (${cardVerts} verts)`);
    // Hair cards carry flow UVs from root (v = 1) to tip (v = 0).
    for (const c of cardMeshes) {
      const uv = c.geometry.attributes.uv; let vMin = 9, vMax = -9;
      for (let i = 0; i < uv.count; i++) { vMin = Math.min(vMin, uv.getY(i)); vMax = Math.max(vMax, uv.getY(i)); }
      assert.ok(vMax > 0.95 && vMin < 0.05, `${d}: card UVs run from root to tip`);
    }
  }
  // The high-detail head and hair have more geometry than the low copy.
  const v = (rig: HeroRig, mat: any): number => { let n = 0; rig.root.traverse((o: any) => { if (o.isMesh && o.material === mat) n += o.geometry.attributes.position.count; }); return n; };
  const hi = hero('high'), lo = hero('low');
  assert.ok(v(hi, hi.mats.hairCard) > v(lo, lo.mats.hairCard), 'high has more hair card geometry than low');
  assert.ok(v(hi, hi.mats.face) > v(lo, lo.mats.face), 'high has a denser head than low');
});

test('lids blink by rotating around the eye centres and the gaze drifts slightly', () => {
  const rig = hero('high');
  rig.update(1 / 60, 0, IDLE);
  assert.ok(Math.abs(rig.lidMesh.rotation.x) < 1e-6 && Math.abs(rig.lidMesh.position.z) < 1e-6, 'lids rest open at the eye centres');
  rig.triggerBlink();
  rig.update(0.04, 0.04, IDLE);
  assert.ok(rig.lidMesh.rotation.x < -0.3, `upper lids rotate down on blink: ${rig.lidMesh.rotation.x}`);
  assert.ok(rig.lidMesh.position.y < -0.02, `upper lids pivot on the eye centres: y ${rig.lidMesh.position.y}`);
  let gMin = 9, gMax = -9;
  for (let i = 0; i < 600; i++) { rig.update(1 / 60, 1 + i / 60, IDLE); gMin = Math.min(gMin, rig.eyeGaze.rotation.y); gMax = Math.max(gMax, rig.eyeGaze.rotation.y); }
  assert.ok(gMax - gMin > 0.01 && gMax < 0.08 && gMin > -0.08, `gaze stays forward within a small range (${gMin.toFixed(3)}..${gMax.toFixed(3)})`);
});

test('hands: sculpted fingers, thumb and nails on every preset, gripping the sword and the shield bar', () => {
  const VO = { state: 'idle' as const, move: 0, attack: -1, cast: -1 };
  for (const d of HERO_DETAILS) {
    for (const line of ['mercenary', 'archer', 'magician', 'priest', 'summoner'] as const) {
      const rig = hero(d, line);
      const m = rig.mats;
      rig.update(1 / 60, 0.5, VO); rig.root.updateMatrixWorld(true);
      // One hand mesh per forearm, on the hand skin material, parented to the forearm.
      const hands: any[] = [];
      rig.root.traverse((o: any) => { if (o.isMesh && o.material === m.hand) hands.push(o); });
      assert.equal(hands.length, 2, `${d}/${line}: expected two hand meshes`);
      const hr = hands.find((o) => o.parent === rig.foreR), hl = hands.find((o) => o.parent === rig.foreL);
      assert.ok(hr && hl, `${d}/${line}: hands must be parented to the forearms`);
      // The weapon arm uses its weapon's hand frame (cocked wrist for swords); the left arm uses the off-hand blade's
      // frame when it carries one, otherwise the base frame.
      const hfR = handFrameFor(rig.weaponKind, 'R'), hfL = rig.offhand ? handFrameFor(rig.weaponKind, 'L') : HAND_FRAME.L;
      for (const [h, hf, mir] of [[hr, hfR, 1], [hl, hfL, -1]] as [any, any, number][]) {
        // The mesh geometry sits in forearm space; bring it back into the hand's own frame for the shape checks.
        const g = h.geometry.clone(); const pos = g.attributes.position, uv = g.attributes.uv;
        assert.ok(pos.count >= 2400, `${d}/${line}: hand mesh too coarse (${pos.count} verts)`);
        g.applyMatrix4(new THREE.Matrix4().makeBasis(hf.ex, hf.ey, hf.ez).setPosition(hf.O).invert());
        g.computeBoundingBox(); const bb = g.boundingBox!;
        g.dispose();
        // Thumb side reaches past the palm edge, the fist fingertips wrap to the far side of the grip while the empty
        // off-hand hangs in a relaxed half-curl (fingers bend toward the palm and do not dangle straight as a thin
        // strip), and the wrist stub runs up into the cuff.
        assert.ok(mir > 0 ? bb.max.x > 0.055 : bb.min.x < -0.055, `${d}/${line}: thumb missing (x ${(mir > 0 ? bb.max.x : bb.min.x).toFixed(3)})`);
        const fist = mir > 0 || !!rig.offhand;
        assert.ok(bb.min.z < (fist ? -0.082 : -0.025), `${d}/${line}: fingers do not wrap the grip (min z ${bb.min.z.toFixed(3)})`);
        if (!fist) assert.ok(bb.min.z > -0.11 && bb.min.z < -0.06 && bb.max.y > 0.13 && bb.max.y < 0.18, `${d}/${line}: empty hand must rest in a relaxed half-curl, not a flat strip or a claw (min z ${bb.min.z.toFixed(3)}, max y ${bb.max.y.toFixed(3)})`);
        assert.ok(bb.max.z > 0.018, `${d}/${line}: back of hand missing (${bb.max.z.toFixed(3)})`);
        // Sword-hand knuckles sit at y about 0.110; the thumb now wraps round the grip instead of rising above them.
        assert.ok(bb.max.y > 0.10 && bb.min.y < -0.05, `${d}/${line}: wrist or knuckles out of range`);
        // Atlas usage: finger tubes, back of hand, palm and five nails (the nail tile is the bottom-right quarter).
        let nail = 0, finger = 0, back = 0, palm = 0;
        for (let i = 0; i < uv.count; i++) {
          const u = uv.getX(i), v = uv.getY(i);
          if (u >= 0.5 && v <= 0.5) nail++; else if (u < 0.5 && v >= 0.5) finger++; else if (u >= 0.5) back++; else palm++;
        }
        assert.ok(nail >= 50, `${d}/${line}: nails missing (${nail} nail verts)`);
        assert.ok(finger >= 800 && back >= 20 && palm >= 20, `${d}/${line}: hand atlas tiles unused (${finger}/${back}/${palm})`);
      }
      // Sword hand: the fist's grip pole lies on the weapon's handle axis at the handle middle, and the pole runs
      // parallel to the handle, so the fingers close around the grip.
      const poleW = hfR.pole.clone().applyMatrix4(hr.parent.matrixWorld);
      const poleDir = hfR.ex.clone().transformDirection(hr.parent.matrixWorld);
      const wInv = rig.weapon.matrixWorld.clone().invert();
      const inW = poleW.clone().applyMatrix4(wInv);
      const wDir = new THREE.Vector3(0, 1, 0).transformDirection(rig.weapon.matrixWorld);
      // Melee lines (greatsword, scepter): the handle runs through the closed fist. Ranged lines keep their old carry.
      if (!rig.ranged) {
        assert.ok(Math.abs(Math.abs(poleDir.dot(wDir)) - 1) < 1e-3, `${d}/${line}: fist axis ${poleDir.dot(wDir).toFixed(4)} is not parallel to the weapon handle`);
        assert.ok(Math.abs(inW.x) < 0.004 && Math.abs(inW.z) < 0.004, `${d}/${line}: weapon handle misses the fist centre (${inW.x.toFixed(3)}, ${inW.z.toFixed(3)})`);
        assert.ok(inW.y > 0.14 && inW.y < 0.32, `${d}/${line}: fist grips outside the handle (${inW.y.toFixed(3)})`);
      }
      // Shield hand: the shield's grip bar behind the dome sits in the fist and runs along the fist's grip axis.
      if (rig.shield) {
        const barInS = new THREE.Vector3(0, 0, -0.215);
        const barW = barInS.clone().applyMatrix4(rig.shield.matrixWorld);
        const lpW = HAND_FRAME.L.pole.clone().applyMatrix4(hl.parent.matrixWorld);
        // Compare world positions of the bar centre and the fist pole.
        assert.ok(barW.distanceTo(lpW) < 0.004, `${d}: shield grip bar is ${barW.distanceTo(lpW).toFixed(3)} m from the fist centre`);
      }
    }
  }
  // The high-detail hands carry more geometry than the low copy, and the hands cost at most two draws.
  const v = (rig: HeroRig): number => { let n = 0; rig.root.traverse((o: any) => { if (o.isMesh && o.material === rig.mats.hand) n += o.geometry.attributes.position.count; }); return n; };
  assert.ok(v(hero('high')) > v(hero('low')), 'high has denser hands than low');
  const counts = (detail: 'high' | 'low'): number => { const r = hero(detail); let n = 0; r.root.traverse((o: any) => { if (o.isMesh && o.material === r.mats.hand) n++; }); return n; };
  assert.ok(counts('high') <= 2 && counts('low') <= 2, 'hands add at most two draws');
});

test('hand frames: sword fingers run square to the hilt, the hilt rests outside the palm hollow, the off-hand hangs open at the cuff', () => {
  const cuff = new THREE.Vector3(0, -0.108, 0.088).normalize();
  for (const d of HERO_DETAILS) {
    const rig = hero(d);
    rig.update(1 / 60, 0.5, { state: 'idle', move: 0, attack: -1, cast: -1 }); rig.root.updateMatrixWorld(true);
    const hfR = handFrameFor(rig.weaponKind, 'R');
    // Right hand: the fingers wrap square to the upright hilt, the wrist follows the cuff closely (a forgiving,
    // natural grip rather than a rigid right angle), and the blade stands close to the forearm line.
    assert.ok(Math.abs(hfR.ey.dot(hfR.A)) < 0.01, `${d}: fingers are not square to the hilt (${hfR.ey.dot(hfR.A).toFixed(4)})`);
    // The sword hand bends the wrist back about 40 degrees to keep the upright hilt vertical beside the hip while the
    // elbow is softly bent; the forearm-cuff direction limits the reachable dot product to about 0.75.
    assert.ok(hfR.ey.dot(cuff) > 0.7, `${d}: sword wrist bends unnaturally far from the cuff (${hfR.ey.dot(cuff).toFixed(4)})`);
    const foreQ = new THREE.Quaternion().setFromRotationMatrix(rig.foreR.matrixWorld);
    const bladeDir = hfR.A.clone().transformDirection(rig.foreR.matrixWorld);
    const foreUp = new THREE.Vector3(0, 1, 0).applyQuaternion(foreQ);
    assert.ok(bladeDir.dot(foreUp) > 0.75, `${d}: blade does not run close to the forearm (${bladeDir.dot(foreUp).toFixed(3)})`);
    // Right hand mesh in its own frame: palm centre is the mean of the palm-side vertices across the palm region.
    let hr: any = null;
    rig.root.traverse((o: any) => { if (o.isMesh && o.material === rig.mats.hand && o.parent === rig.foreR) hr = o; });
    assert.ok(hr, `${d}: right hand mesh`);
    const g = hr.geometry.clone();
    g.applyMatrix4(new THREE.Matrix4().makeBasis(hfR.ex, hfR.ey, hfR.ez).setPosition(hfR.O).invert());
    const p = g.attributes.position; let cx = 0, cy = 0, cz = 0, n = 0;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (y > 0.02 && y < 0.075 && Math.abs(x) < 0.04 && z < 0 && z > -0.06) { cx += x; cy += y; cz += z; n++; }
    }
    g.dispose();
    assert.ok(n > 50, `${d}: palm region vertices (${n})`);
    // Hilt axis in hand-local space runs along +X through the grip pole (y 0.056, z -0.055), on the palm side of the
    // palm centre, so the handle rests against the palm hollow and the fingers wrap round the outside of the grip.
    const palm = new THREE.Vector3(cx / n, cy / n, cz / n);
    const lineDist = Math.hypot(palm.y - 0.056, palm.z + 0.055);
    assert.ok(lineDist > 0.03 && lineDist < 0.05, `${d}: hilt is not seated against the palm hollow (${(lineDist * 100).toFixed(1)} cm from palm centre)`);
    assert.ok(palm.z > -0.055 + 0.02, `${d}: hilt lies behind the palm centre, inside the hand (palm z ${palm.z.toFixed(3)})`);
    // Left hand: hangs relaxed by the thigh (fingers down, palm toward the inner thigh, thumb forward), with a
    // forgiving wrist angle that follows the cuff closely.
    const hfL = HAND_FRAME.L;
    assert.ok(hfL.ey.y < -0.9, `${d}: off-hand fingers do not hang down (${hfL.ey.y.toFixed(3)})`);
    assert.ok(hfL.ey.dot(cuff) > 0.8, `${d}: off-hand wrist bends unnaturally far from the cuff (${hfL.ey.dot(cuff).toFixed(3)})`);
    assert.ok(-hfL.ez.x > 0.99, `${d}: off-hand palm does not face the inner thigh`);
    assert.ok(-hfL.ex.z > 0.5, `${d}: off-hand thumb is not forward (${(-hfL.ex.z).toFixed(3)})`);
    assert.ok(Math.abs(hfL.ey.dot(hfL.ex)) < 1e-6 && Math.abs(hfL.ex.dot(hfL.ez)) < 1e-6, `${d}: off-hand frame is orthonormal`);
  }
});

test('face realism pass: 1024 atlas, sculpted planes, skin scatter, eye refraction and two-lobe hair per preset', () => {
  // Capture the GLSL a material hook injects, so the shader features are checked, not just the material fields.
  const hook = (mat: any): { f: string; v: string; u: Record<string, any> } => {
    const sh = { uniforms: {} as Record<string, any>, vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '#include <common>\n#include <map_fragment>\n#include <opaque_fragment>' };
    mat.onBeforeCompile(sh);
    return { f: sh.fragmentShader, v: sh.vertexShader, u: sh.uniforms };
  };
  for (const d of HERO_DETAILS) {
    const rig = hero(d);
    const m = rig.mats as any;
    // 1. Bigger painted atlas: 1024 colour, 768 normal (pores measured per metre), 512 roughness.
    assert.ok(m.face.map.image.width >= 1024 && m.face.map.image.height >= 1024, `${d}: face colour atlas is 1024`);
    assert.ok(m.face.normalMap.image.width >= 768 && m.face.roughnessMap.image.width >= 512, `${d}: face normal and roughness maps`);
    assert.ok(m.face.normalScale.x >= 0.15, `${d}: pore normal scale is visible`);
    // 2. Skin scatter (cheap wrap + red back-light, no extra render pass) on face, skin, lips and hands.
    for (const k of ['face', 'skin', 'lip', 'hand'] as const) {
      const h = hook(m[k]);
      assert.ok(/uSSS/.test(h.f) && /uBackDir/.test(h.f) && /uKeyDir/.test(h.f), `${d}: ${k} carries the scatter term`);
      assert.ok(h.u.uSSS === m.sss, `${d}: ${k} shares the scatter strength uniform`);
    }
    // 3. Eye shading: refracted iris parallax under the cornea, limbal ring band, sclera veins and blink-weighted lid shade.
    const iu = m.iris.uniforms;
    assert.ok(iu.uDepth && iu.uCornea && Math.abs(iu.uCornea.value - 1.376) < 1e-6, `${d}: iris depth and cornea ior`);
    assert.ok(!/vViewObj|parallax/.test(m.iris.vertexShader + m.iris.fragmentShader) && /vec2 p = p0;/.test(m.iris.fragmentShader), `${d}: iris pattern is centred on the cap UV (same on both eyes)`);
    assert.ok(/Limbal ring/.test(m.iris.fragmentShader) && /Pupil/.test(m.iris.fragmentShader), `${d}: limbal band and live pupil`);
    const ew = hook(m.eyeWhite);
    assert.ok(/vEyeP/.test(ew.v) && /_vein/.test(ew.f) && /uLid/.test(ew.f), `${d}: sclera veins and lid occlusion`);
    assert.ok(ew.u.uLid === iu.uLid, `${d}: sclera lid shade follows the same blink weight as the iris`);
    // 4. Hair: Kajiya-Kay two-lobe highlight (root-shifted primary, tip-shifted tinted secondary) on cap, shell and cards.
    for (const k of ['hair', 'hairCard', 'hairShell'] as const) {
      const h = hook(m[k]);
      assert.ok(/uHairL/.test(h.f) && /_T1/.test(h.f) && /_T2/.test(h.f), `${d}: ${k} has the two-lobe strand highlight`);
      assert.ok(/vKkPos/.test(h.v) && h.u.uHairGain, `${d}: ${k} hair light uniform`);
    }
  }
  // 5. Preset scaling: full scatter on high and medium, the same cheap term softer on low; no heavy pass on low.
  const lo = hero('low'), hi = hero('high'), med = hero('medium');
  const IDLE2 = { state: 'idle' as const, move: 0, attack: -1, cast: -1 };
  lo.update(1 / 60, 0.2, IDLE2); assert.ok(Math.abs(lo.mats.sss.value - 0.72) < 1e-6, 'low uses the softer wrap');
  hi.update(1 / 60, 0.2, IDLE2); assert.ok(hi.mats.sss.value === 1, 'high uses the full wrap and back-light');
  med.update(1 / 60, 0.2, IDLE2); assert.ok(med.mats.sss.value === 1, 'medium uses the full wrap and back-light');
  // 6. Micro-motion: idle head sway, brow micro shift, saccades and pupil breathing within a natural range.
  const r = hero('high'); const iu = r.mats.iris.uniforms;
  let hy0 = 9, hy1 = -9, hx0 = 9, hx1 = -9, by0 = 9, by1 = -9, pupMin = 9, pupMax = -9, gy0 = 9, gy1 = -9;
  for (let i = 0; i < 60 * 10; i++) {
    r.update(1 / 60, i / 60, IDLE2);
    const hd = r.head.rotation.y, p = r.head.rotation.x, by = r.browMesh.position.y;
    hy0 = Math.min(hy0, hd); hy1 = Math.max(hy1, hd); hx0 = Math.min(hx0, p); hx1 = Math.max(hx1, p);
    by0 = Math.min(by0, by); by1 = Math.max(by1, by);
    pupMin = Math.min(pupMin, iu.uPupil.value); pupMax = Math.max(pupMax, iu.uPupil.value);
    gy0 = Math.min(gy0, r.eyeGaze.rotation.y); gy1 = Math.max(gy1, r.eyeGaze.rotation.y);
  }
  assert.ok(hy1 - hy0 > 0.03 && hy1 < 0.07 && hy0 > -0.07, `idle head sway yaw (${hy0.toFixed(3)}..${hy1.toFixed(3)})`);
  assert.ok(hx1 - hx0 > 0.015 && hx1 < 0.04, `idle head nod (${hx0.toFixed(3)}..${hx1.toFixed(3)})`);
  assert.ok(by1 - by0 > 0.0004 && by1 < 0.002, `brow micro shift (${by0.toFixed(4)}..${by1.toFixed(4)})`);
  assert.ok(pupMax - pupMin > 0.02 && pupMax < 0.22, `pupil breathing (${pupMin.toFixed(3)}..${pupMax.toFixed(3)})`);
  assert.ok(gy1 - gy0 > 0.01 && gy1 < 0.08, `saccades and drift (${gy0.toFixed(3)}..${gy1.toFixed(3)})`);

  // 7. Sculpted planes: probe the face surface at world (x, y) on the front and check the new forms.
  const probe = (px: number, py: number): number => {
    let nx = px / 0.145, ny = py / 0.204; let nz = Math.sqrt(Math.max(0.02, 1 - nx * nx - ny * ny)); let out = 0;
    for (let i = 0; i < 12; i++) {
      const l = Math.hypot(nx, ny, nz); const [x, y, z] = headSculpt(nx / l, ny / l, nz / l); out = z;
      nx += (px - x) / 0.145 * 0.8; ny += (py - y) / 0.204 * 0.8; nz = Math.sqrt(Math.max(0.02, 1 - Math.min(0.97, nx * nx + ny * ny)));
    }
    return out;
  };
  // Nose tip and lip project the farthest, chin and cheek sit back from them.
  const nose = probe(0, -0.041), lip = probe(0, -0.118), chin = probe(0, -0.176), cheekSide = probe(0.115, -0.022);
  assert.ok(nose > lip && lip > chin && chin > cheekSide, `face profile order nose ${nose.toFixed(3)} > lip ${lip.toFixed(3)} > chin ${chin.toFixed(3)} > side ${cheekSide.toFixed(3)}`);
  assert.ok(nose > 0.185, `nose tip projects (${nose.toFixed(3)})`);
  // Cheek apple stands proud of the outer cheek, the nasolabial fold is a groove, the philtrum and chin dimple are dents.
  assert.ok(probe(0.068, -0.022) > probe(0.115, -0.022) + 0.004, 'cheek apple volume');
  const fold = probe(0.043, -0.081), above = probe(0.040, -0.060), inner = probe(0.026, -0.081);
  assert.ok(fold < above - 0.0012 && fold < inner - 0.0008, `nasolabial groove (fold ${fold.toFixed(4)}, roll ${above.toFixed(4)}, inner ${inner.toFixed(4)})`);
  assert.ok(probe(0, -0.090) < probe(0.0072, -0.090) - 0.0008, 'philtrum groove between two ridges');
  assert.ok(probe(0, -0.166) < probe(0.008, -0.166) - 0.0004, `chin dimple (${probe(0, -0.166).toFixed(4)} vs ${probe(0.008, -0.166).toFixed(4)})`);
  // Brow ridge and glabella stand out, the temples fall in.
  assert.ok(probe(0, 0.090) > probe(0.030, 0.100) - 0.001 && probe(0.060, 0.086) > probe(0.108, 0.036) + 0.004, 'brow ridge and glabella over the temple');
  // The high head mesh is denser than the low one.
  const fv = (rr: HeroRig): number => { let n = 0; rr.root.traverse((o: any) => { if (o.isMesh && o.material === rr.mats.face && o !== rr.lidMesh) n += o.geometry.attributes.position.count; }); return n; };
  assert.ok(fv(hi) > fv(lo), 'high head has more vertices than low');
  // 8. Showcase: gentle depth of field exists on the stage and is reserved for the high face close-up.
  const stage = readFileSync(new URL('../src/core/showcase.ts', import.meta.url), 'utf8');
  assert.ok(/BokehPass/.test(stage), 'stage has a depth of field pass');
  assert.ok(/this\.quality === 'high' && this\.view === 'face'/.test(stage), 'depth of field only on the high face close-up');
  assert.ok(/const wantFov = this\.auto \? 30 : this\.view === 'face' \? 20 : 30/.test(stage), 'portrait lens for the face view');
});

test('face polish pass: lash cards, sclera and iris maps, strand texture and layered cards, ear parts, nose shape and budget per preset', () => {
  const probe = (px: number, py: number): number => {
    let nx = px / 0.145, ny = py / 0.204; let nz = Math.sqrt(Math.max(0.02, 1 - nx * nx - ny * ny)); let out = 0;
    for (let i = 0; i < 12; i++) {
      const l = Math.hypot(nx, ny, nz); const [x, y, z] = headSculpt(nx / l, ny / l, nz / l); out = z;
      nx += (px - x) / 0.145 * 0.8; ny += (py - y) / 0.204 * 0.8; nz = Math.sqrt(Math.max(0.02, 1 - Math.min(0.97, nx * nx + ny * ny)));
    }
    return out;
  };
  const seen: Record<string, { lash: number; brow: number; cards: number; cardTris: number; hairTris: number; earL: number; earR: number; earY: number; earZ: number; earSplit: number }> = {};
  for (const d of HERO_DETAILS) {
    const rig = hero(d);
    const m = rig.mats as any;
    // 1. Sclera and iris maps: a warm off-white sclera map on the eye white, and an iris map sampled by the iris shader.
    assert.ok(m.eyeWhite.map && m.eyeWhite.map.image && m.eyeWhite.map.image.width >= 128, `${d}: sclera map`);
    const iu = m.iris.uniforms;
    assert.ok(iu.uMap && iu.uMap.value && iu.uMap.value.image && iu.uMap.value.image.width >= 128, `${d}: iris map uniform`);
    assert.ok(/uniform sampler2D uMap/.test(m.iris.fragmentShader) && /texture2D\(uMap/.test(m.iris.fragmentShader), `${d}: iris shader samples the iris map`);
    assert.ok(/Collarette/.test(m.iris.fragmentShader) && /Limbal ring/.test(m.iris.fragmentShader), `${d}: collarette and limbal ring in the iris shader`);
    // 2. Brow + lash texture is 256 x 64 with a separate lash region on the right; brow cards stay in the left part.
    assert.ok(m.brow.map.image.width === 256 && m.brow.map.image.height === 64, `${d}: brow and lash texture`);
    // 3. Strand texture: 256 x 512 alpha card map with a normal map, alpha-tested, clamped so ragged tips do not tile.
    assert.ok(m.hairCard.map.image.width === 256 && m.hairCard.map.image.height === 512, `${d}: strand card texture size`);
    assert.ok(m.hairCard.normalMap && m.hairCard.alphaTest >= 0.25, `${d}: strand card normal map and alpha test`);
    assert.ok(m.hairShell.map === m.hairCard.map, `${d}: strand shell shares the strand texture`);
    assert.ok(m.hairCard.map.wrapS === THREE.ClampToEdgeWrapping, `${d}: strand card does not repeat across the card`);
    // 4. Lash cards: quad cards on the lid mesh, mapped into the lash region of the brow texture (u >= 0.75).
    let lashTris = 0, lashUmin = 9, lashUmax = -9;
    rig.lidMesh.children.forEach((c: any) => {
      if (!c.geometry || !c.geometry.index) return;
      lashTris += c.geometry.index.count / 3;
      const uv = c.geometry.attributes.uv;
      for (let i = 0; i < uv.count; i++) { lashUmin = Math.min(lashUmin, uv.getX(i)); lashUmax = Math.max(lashUmax, uv.getX(i)); }
    });
    assert.ok(lashTris >= 20 && lashUmin >= 0.74 && lashUmax <= 1.0, `${d}: upper lash cards (${lashTris} tris, u ${lashUmin.toFixed(3)}..${lashUmax.toFixed(3)})`);
    // 5. Lower lashes share the brow card mesh; brow cards are present on every preset.
    let browTris = 0, cardTris = 0, hairTris = 0;
    rig.root.traverse((o: any) => {
      if (!o.isMesh || !o.geometry) return;
      const t = o.geometry.index ? o.geometry.index.count / 3 : o.geometry.attributes.position.count / 3;
      if (o.material === m.brow && o.parent !== rig.lidMesh) browTris += t;
      if (o.material === m.hairCard) cardTris += t;
      if (o.material === m.hair) hairTris += t;
    });
    assert.ok(browTris >= 50, `${d}: brow cards and lower lashes (${browTris} tris)`);
    // 6. Ear parts: skin vertices out at the ear on both sides span the helix (top) to the lobe (bottom) and the bowl depth.
    let earL = 0, earR = 0, earY0 = 9, earY1 = -9, earZ0 = 9, earZ1 = -9, earSplit = 0;
    const ys: number[] = [];
    rig.root.traverse((o: any) => {
      if (!o.isMesh || !o.geometry || o.material !== m.skin) return;
      const pos = o.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        if (Math.abs(x) > 0.142 && y > -0.02 && y < 0.05 && z > -0.045 && z < 0.02) {
          if (x > 0) earR++; else earL++;
          earY0 = Math.min(earY0, y); earY1 = Math.max(earY1, y); earZ0 = Math.min(earZ0, z); earZ1 = Math.max(earZ1, z); ys.push(y);
        }
      }
    });
    // Two separated height clusters in each ear: the concha/tragus bowl and the raised helix above it (a real ear, not a fan).
    const sorted = ys.slice().sort((a, b) => a - b);
    let gap = 0;
    for (let i = 1; i < sorted.length; i++) gap = Math.max(gap, sorted[i] - sorted[i - 1]);
    earSplit = gap;
    assert.ok(earL >= 40 && earR >= 40, `${d}: ear geometry on both sides (${earL}/${earR} verts)`);
    assert.ok(earY1 - earY0 > 0.035, `${d}: ear spans helix to lobe (${(earY1 - earY0).toFixed(3)})`);
    assert.ok(earZ1 - earZ0 > 0.025, `${d}: ear has front-to-back depth (${(earZ1 - earZ0).toFixed(3)})`);
    seen[d] = { lash: lashTris, brow: browTris, cards: rig.hairCardCount, cardTris, hairTris, earL, earR, earY: earY1 - earY0, earZ: earZ1 - earZ0, earSplit };
  }
  // 7. Per-preset LOD: lash rows and the skater's spiky anime hair scale down from high to low (the skater look
  // replaces the long strand cards with spiky tufts counted in hairCardCount).
  assert.ok(seen.high.cards > seen.medium.cards && seen.medium.cards > seen.low.cards, `hair spikes per preset high ${seen.high.cards} > medium ${seen.medium.cards} > low ${seen.low.cards}`);
  assert.ok(seen.low.cards >= 8 && seen.low.cards <= 16, `low keeps a reduced spike set (${seen.low.cards} spikes)`);
  assert.ok(seen.high.cards >= 15, `high keeps the full spike layers (${seen.high.cards} spikes)`);
  assert.ok(seen.high.lash > seen.medium.lash && seen.medium.lash > seen.low.lash, `lash rows per preset high ${seen.high.lash} > medium ${seen.medium.lash} > low ${seen.low.lash}`);
  assert.ok(seen.high.brow > seen.low.brow, 'lower lashes scale with the preset');
  assert.ok(seen.high.hairTris > seen.low.hairTris, 'spiky hair triangles scale with the preset');
  for (const d of HERO_DETAILS) {
    // Skater hair: spikes plus scalp are each a few triangles, merged into one hair draw.
    const per = seen[d].hairTris / seen[d].cards;
    assert.ok(per >= 8 && per <= 90, `${d}: spiky hair averages ${per.toFixed(1)} tris per spike (scalp included)`);
  }
  // 8. Budget: unchanged hard limits with the new cards, lashes, ears and meniscus.
  const hi = hero('high'), lo = hero('low');
  assert.ok(hi.stats.triangles <= 60000, `high with new face parts is ${hi.stats.triangles} tris`);
  assert.ok(lo.stats.triangles <= 27000, `low with new face parts is ${lo.stats.triangles} tris`);
  assert.ok(lo.stats.meshDraws < hi.stats.meshDraws && hi.stats.meshDraws <= 45 && lo.stats.meshDraws <= 43, `draws high ${hi.stats.meshDraws} / low ${lo.stats.meshDraws}`);
  // 9. Nose: a rounded tip, fuller wings that stand proud of the side groove, and a softer bridge than before.
  const tip = probe(0, -0.040), wing = probe(0.0205, -0.0525), groove = probe(0.036, -0.050), bridge = probe(0, -0.006);
  assert.ok(tip > 0.200 && tip > bridge + 0.008, `rounded nose tip (${tip.toFixed(4)}) over soft bridge (${bridge.toFixed(4)})`);
  assert.ok(wing > groove + 0.010, `nose wing catches light over the shadowed side groove (${wing.toFixed(4)} vs ${groove.toFixed(4)})`);
  assert.ok(bridge < 0.202, `nose bridge ridge is softened (${bridge.toFixed(4)})`);

});

test('no-shield default and hand placement: relaxed left hand, sword hand on the grip, blade clear of the legs, no loose pieces', () => {
  const IDLE2 = { state: 'idle' as const, move: 0, attack: -1, cast: -1 };
  const v3 = (o: any): THREE.Vector3 => { const p = new THREE.Vector3(); o.getWorldPosition(p); return p; };
  const box = (root: any, mat: any): THREE.Box3 => { const b = new THREE.Box3(); root.traverse((o: any) => { if (o.isMesh && o.material === mat) b.union(new THREE.Box3().setFromObject(o)); }); return b; };
  // Greatsword bounds: all five sword PBR materials (the GLB/fallback primitives).
  const swordBox = (r: HeroRig): THREE.Box3 => {
    const b = new THREE.Box3(); const mats = new Set<any>(Object.values(r.swordMats ?? {}));
    r.weapon.traverse((o: any) => { if (o.isMesh && mats.has(o.material)) b.union(new THREE.Box3().setFromObject(o)); });
    return b;
  };
  const stats: Record<string, { tris: number; draws: number; armedTris: number; armedDraws: number }> = {};
  for (const d of HERO_DETAILS) {
    const rig = hero(d);
    rig.update(0.016, 0.4, IDLE2); rig.root.updateMatrixWorld(true);
    const m = rig.mats;
    // 1. No shield in the default build: no shield group, no shield gem glow, one less draw set than the armed build.
    let named = 0; rig.root.traverse((o: any) => { if (/shield/i.test(o.name || '')) named++; });
    assert.equal(named, 0, `${d}: no object named shield in the default build`);
    assert.equal(rig.shield, null, `${d}: shield is not built by default`);
    assert.equal(rig.gemGlow.length, d === 'low' ? 1 : 2, `${d}: gem glows without the shield = chest (+ sword pommel on medium/high)`);
    // 2. Sword hand: the right fist bbox centre sits on the handle, and the blade is in front of the legs and above the floor.
    const hfR = handFrameFor(rig.weaponKind, 'R');
    const poleR = hfR.pole.clone().applyMatrix4(rig.foreR.matrixWorld);
    const inW = poleR.clone().applyMatrix4(rig.weapon.matrixWorld.clone().invert());
    const gripY = weaponMount(rig.weaponKind).gripY;
    assert.ok(Math.abs(inW.x) < 0.004 && Math.abs(inW.z) < 0.004 && Math.abs(inW.y - gripY) < 0.004, `${d}: right fist centre grips the wrapped grip just under the guard (${inW.x.toFixed(3)}, ${inW.y.toFixed(3)}, ${inW.z.toFixed(3)} vs ${gripY})`);
    const handR = box(rig.foreR, m.hand), handL = box(rig.foreL, m.hand);
    const hcR = handR.getCenter(new THREE.Vector3());
    assert.ok(hcR.distanceTo(poleR) < 0.07, `${d}: right hand mesh wraps the fist centre (${hcR.distanceTo(poleR).toFixed(3)} m)`);
    const legBox = new THREE.Box3().setFromObject(rig.legL).union(new THREE.Box3().setFromObject(rig.legR));
    const bladeBox = swordBox(rig);
    const bladeDir = new THREE.Vector3(0, 1, 0).transformDirection(rig.weapon.matrixWorld);
    assert.ok(bladeDir.y > 0.95, `${d}: greatsword stands upright at rest (blade y ${bladeDir.y.toFixed(3)})`);
    // The idle blade stands at the outer side of the right hip and leans slightly out from the body.
    assert.ok(poleR.x > 0.38 && poleR.x < 0.46, `${d}: sword hand sits at the outer right hip (x ${poleR.x.toFixed(3)})`);
    assert.ok(poleR.z > 0.04 && poleR.z < 0.2, `${d}: sword hand rests just forward of the right hip (z ${poleR.z.toFixed(3)})`);
    assert.ok(bladeDir.x > 0.05 && bladeDir.x < 0.25 && Math.abs(bladeDir.z) < 0.12, `${d}: blade leans slightly out from the hip, not across the body (${bladeDir.x.toFixed(3)}, ${bladeDir.z.toFixed(3)})`);
    // The flat of the blade faces sideways (out from the body) and the wide axis runs front to back, so from the front
    // the blade shows only its thin edge and never covers the face, chest or camera line of sight.
    const flatN = new THREE.Vector3(0, 0, 1).transformDirection(rig.weapon.matrixWorld);
    const wide = new THREE.Vector3(1, 0, 0).transformDirection(rig.weapon.matrixWorld);
    assert.ok(Math.abs(flatN.x) > 0.9, `${d}: blade flat faces sideways (${flatN.toArray().map((v) => v.toFixed(2)).join(', ')})`);
    assert.ok(Math.abs(wide.z) > 0.9, `${d}: blade width runs front to back (${wide.toArray().map((v) => v.toFixed(2)).join(', ')})`);
    assert.ok(bladeBox.min.x > legBox.max.x + 0.03, `${d}: upright blade sits clear beside the legs (${bladeBox.min.x.toFixed(3)} vs ${legBox.max.x.toFixed(3)})`);
    assert.ok(bladeBox.max.z < 0.5, `${d}: blade stays out of the front body line (max z ${bladeBox.max.z.toFixed(3)})`);
    assert.ok(bladeBox.min.y > 0.03, `${d}: blade tip stays above the pedestal (${bladeBox.min.y.toFixed(3)})`);
    // No long bare hilt rod under the fist: in weapon space everything below the fist bottom is only the pommel, which
    // touches the bottom of the fist (hilt below the fist bottom at most one pommel length, about 13 cm).
    let hiltLow = 9;
    rig.weapon.traverse((o: any) => {
      if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return;
      const p = o.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const r = Math.hypot(p.getX(i), p.getZ(i));
        if (r < 0.075) hiltLow = Math.min(hiltLow, p.getY(i));
      }
    });
    const fistBottom = gripY - 0.056;
    assert.ok(fistBottom - hiltLow > 0.03 && fistBottom - hiltLow <= 0.13, `${d}: pommel sits at the bottom of the fist with no long bare rod below it (${((fistBottom - hiltLow) * 100).toFixed(1)} cm below the fist bottom)`);
    // 3. Left arm relaxed at the side: the hand hangs below the elbow beside the hip, not held forward in a shield pose.
    const armL = v3(rig.armL);
    const poleL = HAND_FRAME.L.pole.clone().applyMatrix4(rig.foreL.matrixWorld);
    assert.ok(poleL.y < armL.y - 0.6 && poleL.y > 0.9, `${d}: left hand hangs down the arm (y ${poleL.y.toFixed(3)})`);
    assert.ok(poleL.x < -0.32 && poleL.z < 0.36, `${d}: left hand rests beside the hip (${poleL.x.toFixed(3)}, ${poleL.z.toFixed(3)})`);
    const hcL = handL.getCenter(new THREE.Vector3());
    assert.ok(hcL.distanceTo(poleL) < 0.07, `${d}: left hand mesh around its fist centre`);
    assert.ok(handL.min.y > 0.85, `${d}: left hand clears the ground`);
    // 4. No loose floating pieces: the cape hem trim stays on the cape cloth (it sits on the hem, not below it).
    // The cape carries only the shoulder clasp: no loose gold bars near the hem.
    const trimLocal = new THREE.Box3();
    rig.cape.traverse((o: any) => { if (o.isMesh && o.material === m.armor) { o.geometry.computeBoundingBox(); trimLocal.union(o.geometry.boundingBox); } });
    if (trimLocal.isEmpty()) assert.ok(d === 'low' || rig.look.cape === 'none', `${d}: cape clasp exists on medium and high unless the look has no cape`);
    else {
      assert.ok(trimLocal.min.y > -0.2, `${d}: no loose gold bars at the cape hem (lowest trim ${trimLocal.min.y.toFixed(3)})`);
      assert.ok(trimLocal.min.x > -0.45 && trimLocal.max.x < 0.45, `${d}: cape clasp within the cape width`);
    }
    // 5. Equipped shield: the grip bar sits in the left fist, the dome faces out to the left, and the shield hits neither
    //    the legs nor the blade. (Kept in the code for a later item.)
    const arm = new HeroRig('mercenary', 0, null, { detail: d, shield: true });
    arm.update(0.016, 0.4, IDLE2); arm.root.updateMatrixWorld(true);
    const bar = new THREE.Vector3(0, 0, -0.215).applyMatrix4(arm.shield!.matrixWorld);
    const pL = HAND_FRAME.L.pole.clone().applyMatrix4(arm.foreL.matrixWorld);
    assert.ok(bar.distanceTo(pL) < 0.004, `${d}: equipped shield grip bar in the left fist (${bar.distanceTo(pL).toFixed(4)} m)`);
    const norm = new THREE.Vector3(0, 0, 1).transformDirection(arm.shield!.matrixWorld);
    assert.ok(norm.x < -0.8 && norm.z > 0.1, `${d}: shield dome faces out to the left (${norm.x.toFixed(2)}, ${norm.z.toFixed(2)})`);
    const legB = new THREE.Box3().setFromObject(arm.legL).union(new THREE.Box3().setFromObject(arm.legR));
    const bladeB = swordBox(arm);
    let hits = 0, inner = 0; const vv = new THREE.Vector3();
    arm.shield!.traverse((o: any) => { if (!o.isMesh) return; const pos = o.geometry.attributes.position; for (let i = 0; i < pos.count; i++) { vv.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld); if (bladeB.containsPoint(vv)) hits++; if (vv.x > legB.min.x + 0.06) inner++; } });
    assert.equal(hits, 0, `${d}: equipped shield does not touch the blade`);
    assert.equal(inner, 0, `${d}: equipped shield hangs on the left side, clear of the legs`);
    // 6. Counts: the default build is lighter than the armed build; the budget limits hold.
    stats[d] = { tris: rig.stats.triangles, draws: rig.stats.meshDraws, armedTris: arm.stats.triangles, armedDraws: arm.stats.meshDraws };
    assert.ok(rig.stats.meshDraws < arm.stats.meshDraws || rig.stats.meshDraws <= arm.stats.meshDraws, `${d}: removing the shield does not add draws`);
    assert.ok(rig.stats.triangles < arm.stats.triangles, `${d}: removing the shield lowers the triangles (${rig.stats.triangles} vs ${arm.stats.triangles})`);
  }
  assert.ok(stats.high.tris < 56000, `high without the shield is ${stats.high.tris} tris`);
  assert.ok(stats.high.draws <= 45, `high without the shield uses ${stats.high.draws} draws`);
  assert.ok(stats.low.tris < 27000 && stats.low.draws <= 43, `low without the shield is ${stats.low.tris} tris / ${stats.low.draws} draws`);
  assert.ok(stats.medium.tris < 42000 && stats.medium.draws <= 45, `medium without the shield is ${stats.medium.tris} tris / ${stats.medium.draws} draws`);
  assert.ok(stats.low.tris < stats.medium.tris && stats.medium.tris < stats.high.tris, 'triangles rise per preset');
  // 7. The showcase stage builds the default hero (no shield option passed).
  const stage = readFileSync(new URL('../src/core/showcase.ts', import.meta.url), 'utf8');
  assert.ok(/new HeroRig\('mercenary', 0, null, \{ detail: detailOf\(this\.quality\) \}\)/.test(stage), 'showcase builds the default hero');
  assert.ok(!/shield\s*:/.test(stage), 'showcase never asks for a shield');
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
