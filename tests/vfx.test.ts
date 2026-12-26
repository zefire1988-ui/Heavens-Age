// Visual pass 2 tests: effect budgets per tier (caps are fixed and honoured, the update path allocates nothing),
// slow motion that always returns to 1 and never sticks, and the camera shake scale setting that is saved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_SETTINGS } from '../shared/constants';
import { VFX_BUDGETS, VFX_MAX_POOL, SlowMoTimer, bladeTrailSpan, elementForSkill, scaleCount, vfxBudget } from '../shared/vfx';
import { normalizeSave, newSave } from '../src/systems/save';

const src = (p: string): string => readFileSync(new URL(p, import.meta.url), 'utf8');

// Minimal canvas / image stub (the effects pools build sprites and popup canvases on construction).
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
import { Effects } from '../src/vfx/effects';

test('effect budget: every tier has fixed particle and slot caps, low is the cheap copy, medium/high add the rest', () => {
  const low = VFX_BUDGETS.low, med = VFX_BUDGETS.medium, high = VFX_BUDGETS.high, ultra = VFX_BUDGETS.ultra;
  // Hard particle caps, all under the fixed pool ceiling.
  assert.ok(low.maxParticles <= 160, 'low particle cap is phone friendly');
  assert.ok(low.maxParticles < med.maxParticles && med.maxParticles < high.maxParticles, 'particle caps rise with the tier');
  for (const b of [low, med, high, ultra]) assert.ok(b.maxParticles <= VFX_MAX_POOL, 'every tier fits the fixed pool');
  assert.equal(VFX_MAX_POOL, 1100);
  // Low gets a cheap version of every system and never slow motion.
  assert.equal(low.slowMo, false);
  assert.equal(med.slowMo, true);
  assert.equal(high.slowMo, true);
  assert.ok(low.burstScale < 0.5 && med.burstScale < high.burstScale, 'low and medium spawn fewer particles per hit');
  assert.ok(low.maxRings < med.maxRings && med.maxRings <= high.maxRings, 'ring slots capped per tier');
  assert.ok(low.maxGround < med.maxGround && med.maxGround <= high.maxGround, 'ground effect slots capped per tier');
  assert.ok(low.maxFlashes < med.maxFlashes && med.maxFlashes <= high.maxFlashes, 'flash slots capped per tier');
  assert.ok(low.maxTrails >= 1 && low.trailSegments < med.trailSegments && med.trailSegments <= high.trailSegments, 'low still gets a short blade trail');
  assert.ok(low.maxPopups < med.maxPopups && med.maxPopups <= high.maxPopups, 'popup slots capped per tier');
  assert.ok(low.shake < med.shake && med.shake <= high.shake, 'shake strength follows the tier');
  // scaleCount never exceeds the budget.
  for (const b of [low, med, high]) {
    assert.ok(scaleCount(10000, b) <= b.maxParticles);
    assert.ok(scaleCount(100, b) <= Math.max(1, Math.round(100 * b.burstScale)));
    assert.equal(scaleCount(0, b), 0);
  }
  // Unknown tier falls back to high.
  assert.equal(vfxBudget('nope').maxParticles, high.maxParticles);
  // No extra render targets and one shared instanced particle system in the effects module.
  const fx = src('../src/vfx/effects.ts');
  assert.ok(!/WebGLRenderTarget/.test(fx), 'effects create no render targets');
  assert.equal((fx.match(/new THREE\.InstancedBufferGeometry\(\)/g) || []).length, 1, 'one shared instanced particle system');
  assert.ok(/new THREE\.InstancedBufferAttribute\(this\.pPos/.test(fx), 'per-instance position attribute');
  const gm = src('../src/core/game.ts');
  assert.ok(/setVfxTier\(q: QualityName\)[\s\S]{0,160}setEnabled\(this\.effects\.budget\.slowMo\)/.test(gm), 'low tier turns slow motion off');
  assert.ok(/new Effects\(this\.scene, this\.renderer\.quality\)/.test(gm), 'effects follow the load-time tier');
});

test('effect budget: the update path allocates nothing', () => {
  const fx = src('../src/vfx/effects.ts');
  const start = fx.indexOf('  update(dt: number): void {');
  assert.ok(start > 0, 'update method found');
  // Grab the whole update method up to the next class member (reset).
  const end = fx.indexOf('\n  reset(): void', start);
  assert.ok(end > start);
  const body = fx.slice(start, end);
  assert.ok(body.length > 2000, 'update body scanned');
  // No heap allocations in the update loop: no object / array / closure literals, no string building, no map/filter/slice.
  assert.ok(!/\bnew\s+[A-Z]/.test(body), 'no new objects in update');
  // Subscript assignments to the preallocated typed arrays are fine; array literals are not.
  const stripped = body.replace(/[\w.$]+\[[^\]]*\]/g, 'X');
  assert.ok(!/=\s*\[/.test(stripped), 'no array literals in update');
  assert.ok(!/\)\s*=>/.test(stripped), 'no closures in update');
  assert.ok(!/`/.test(body), 'no template strings in update');
  assert.ok(!/\.(map|filter|slice|concat|forEach|reduce)\(/.test(body), 'no array helpers that allocate in update');
  assert.ok(!/Object\.(assign|keys|values|entries)\(/.test(body), 'no object helpers in update');
  assert.ok(!/new\s+THREE\./.test(body), 'no THREE objects created in update');
  assert.ok(!/document\.createElement|new CanvasTexture/.test(body), 'no canvas or texture creation in update');
  // Damage popup drawing is the only trigger-time canvas work (outside update).
  assert.ok(/damageNumber\(/.test(fx) && fx.indexOf('damageNumber(') < start, 'popup canvas is drawn on trigger only');
});

test('effect budget: runtime caps hold under a flood of effects and the pools are reused (no reallocation)', () => {
  for (const tier of ['low', 'medium', 'high'] as const) {
    const scene = new THREE.Scene();
    const effects = new Effects(scene, tier);
    const b = VFX_BUDGETS[tier];
    const pts: any = (effects as any).pts;
    const geo = pts.geometry as THREE.InstancedBufferGeometry;
    const posArr = (geo.getAttribute('aPos') as THREE.InstancedBufferAttribute).array;
    const prArr = (geo.getAttribute('aParams') as THREE.InstancedBufferAttribute).array;
    assert.equal(geo.instanceCount, b.maxParticles, `${tier}: instance count is the tier particle cap`);
    // Flood every system many times over.
    for (let i = 0; i < 30; i++) {
      effects.burst(0, 1, 0, 0xffaa55, 400, 5);
      effects.sparks(0, 1, 0, 0xffeecc, 200, 6);
      effects.embers(0, 1, 0, 0xff8844, 200);
      effects.puffs(0, 1, 0, 0x333333, 200, 1, 1, 1, 1);
      effects.lootSparkle(0, 1, 0, 100);
      effects.shockwave(0, 0, 0, 0xffcc88, 5, 0.6, 0, 0.6);
      effects.hitFlash(0, 1, 0, 1.4, 0xffffff, true);
      effects.damageNumber(0, 2, 0, '1234', '#ffe27a', true);
      effects.groundEffect('rune', 0, 0, 0, 0xffcc88, 2.2, 2.0);
      effects.groundEffect('fire', 0, 0, 0, 0xff7a3a, 2.2, 2.0);
      effects.groundEffect('frost', 0, 0, 0, 0x9fd8ff, 2.2, 2.0);
      effects.enemyDissolve(0, 0, 0, 1.2, true, false);
      effects.bladeSwing(true, 0xbfe0ff, i * 0.1, 1, 0, i * 0.1 + 0.5, 2.5, 0.5);
      effects.update(1 / 60);
    }
    const c = effects.counts();
    assert.ok(c.particles <= b.maxParticles, `${tier}: live particles ${c.particles} <= ${b.maxParticles}`);
    assert.ok(c.maxParticles === b.maxParticles);
    assert.ok(c.rings <= b.maxRings, `${tier}: rings ${c.rings} <= ${b.maxRings}`);
    assert.ok(c.ground <= b.maxGround, `${tier}: ground ${c.ground} <= ${b.maxGround}`);
    assert.ok(c.flashes <= b.maxFlashes, `${tier}: flashes ${c.flashes} <= ${b.maxFlashes}`);
    assert.ok(c.popups <= b.maxPopups, `${tier}: popups ${c.popups} <= ${b.maxPopups}`);
    assert.ok(c.trails <= b.maxTrails, `${tier}: trails ${c.trails} <= ${b.maxTrails}`);
    // Update many frames: no reallocation (same typed arrays and geometry), and every effect drains to zero.
    for (let f = 0; f < 480; f++) effects.update(1 / 60);
    assert.equal((geo.getAttribute('aPos') as THREE.InstancedBufferAttribute).array, posArr, `${tier}: particle buffer reused`);
    assert.equal((geo.getAttribute('aParams') as THREE.InstancedBufferAttribute).array, prArr, `${tier}: params buffer reused`);
    assert.equal((pts.geometry as THREE.InstancedBufferGeometry).instanceCount, b.maxParticles, `${tier}: instance count unchanged`);
    const end = effects.counts();
    assert.equal(end.particles, 0, `${tier}: particles drained`);
    assert.equal(end.rings, 0, `${tier}: rings drained`);
    assert.equal(end.ground, 0, `${tier}: ground effects drained`);
    assert.equal(end.flashes, 0, `${tier}: flashes drained`);
  }
});

test('slow motion returns to 1, never sticks, and is off on the low tier', () => {
  // 30 fps: returns to exactly 1 once 0.2 s of real time has passed, then stays 1.
  const t30 = new SlowMoTimer(true);
  assert.equal(t30.step(1 / 30), 1, 'inactive timer is exactly 1');
  assert.equal(t30.trigger(0.2, 0.3), true);
  let elapsed = 0, sawSlow = false, ended = false;
  const frames30 = Math.ceil((0.2 + 0.1) / (1 / 30));
  for (let i = 0; i < frames30; i++) {
    const sc = t30.step(1 / 30);
    elapsed += 1 / 30;
    assert.ok(sc >= 0.3 - 1e-9 && sc <= 1, 'scale stays between the slow factor and 1');
    if (sc < 1) { sawSlow = true; assert.ok(!ended, 'never dips below 1 after it ended'); }
    if (elapsed >= 0.2 + 1e-9) { assert.equal(sc, 1, 'exactly 1 after the duration'); ended = true; }
  }
  assert.ok(sawSlow && ended);
  assert.equal(t30.scale, 1); assert.equal(t30.active, false); assert.equal(t30.remainingSec, 0);
  // 60 fps gives the same timing (game clock driven, not frame count): active for ~0.2 s of real time.
  const t60 = new SlowMoTimer(true);
  t60.trigger(0.22, 0.3);
  let steps = 0;
  while (t60.active && steps < 1000) { t60.step(1 / 60); steps++; }
  assert.equal(steps, Math.ceil(0.22 * 60 - 1e-9), 'duration in real seconds, not frames');
  assert.equal(t60.step(1 / 60), 1);
  // Re-triggering while active never stacks: the remaining time is bounded by the longest duration.
  const tr = new SlowMoTimer(true);
  tr.trigger(0.16, 0.42);
  tr.step(0.1);
  tr.trigger(0.22, 0.3);
  assert.ok(tr.remainingSec <= 0.22 + 1e-9, 'does not stack');
  let n = 0; while (tr.active && n < 500) { tr.step(1 / 60); n++; }
  assert.equal(tr.step(1 / 60), 1, 'returns to 1 after re-trigger');
  assert.ok(n <= Math.ceil(0.22 * 60) + 1);
  // A shorter trigger during a longer one does not shorten it.
  const ts = new SlowMoTimer(true);
  ts.trigger(0.22, 0.3);
  ts.trigger(0.05, 0.3);
  assert.ok(ts.remainingSec > 0.2, 'longer slow motion is kept');
  // Disabled (low tier): trigger is refused and the scale is always 1.
  const off = new SlowMoTimer(false);
  assert.equal(off.trigger(0.22, 0.3), false);
  assert.equal(off.step(1 / 60), 1);
  assert.equal(off.active, false);
  off.setEnabled(true); off.trigger(0.2, 0.3); off.setEnabled(false);
  assert.equal(off.step(1 / 60), 1, 'switching to low mid-slow-mo returns to 1 at once');
  assert.equal(off.active, false);
  // Invalid triggers are ignored.
  const bad = new SlowMoTimer(true);
  assert.equal(bad.trigger(0, 0.3), false);
  assert.equal(bad.trigger(-1, 0.3), false);
  assert.equal(bad.trigger(0.2, 1), false);
  assert.equal(bad.trigger(0.2, 0), false);
  // Wiring: the game uses the timer, big kills use 0.15-0.25 s, and the boss kill moment no longer parks at 1.15 s.
  const gm = src('../src/core/game.ts');
  assert.ok(/private slowMo = new SlowMoTimer\(true\)/.test(gm), 'game uses the slow motion timer');
  assert.ok(/this\.slowMo\.step\(dt\)/.test(gm) && /else if \(sm < 1\) sdt = dt \* sm/.test(gm), 'simulation step follows the timer');
  const big = gm.match(/this\.slowMo\.trigger\(([\d.]+), ([\d.]+)\)/g) || [];
  assert.ok(big.length >= 2, 'big kill and boss kill both trigger slow motion');
  for (const call of big) {
    const m = call.match(/trigger\(([\d.]+),/);
    const dur = m ? Number(m[1]) : 0;
    assert.ok(dur >= 0.15 && dur <= 0.25, `slow motion lasts 0.15-0.25 s (got ${dur})`);
  }
  assert.ok(!/this\.slowMo = Math\.max\(/.test(gm), 'old 1.15 s slow motion is gone');
  assert.ok(/trigger\(0\.22, 0\.3\)/.test(gm), 'boss death uses the short heroic slow motion');
});

test('camera shake scale setting: default on, can be turned off, and is saved with the hero', () => {
  assert.equal((DEFAULT_SETTINGS as any).shakeScale, 1, 'shake is on by default');
  const save = newSave('ShakeTest');
  assert.equal(save.settings.shakeScale, 1);
  // Round trip through the save normaliser (what loads from IndexedDB / localStorage).
  save.settings.shakeScale = 0;
  const loaded = normalizeSave(JSON.parse(JSON.stringify(save)));
  assert.ok(loaded);
  assert.equal(loaded!.settings.shakeScale, 0, 'shake off is kept across save and load');
  save.settings.shakeScale = 0.5;
  assert.equal(normalizeSave(JSON.parse(JSON.stringify(save)))!.settings.shakeScale, 0.5, 'low shake is kept');
  save.settings.shakeScale = 1;
  assert.equal(normalizeSave(JSON.parse(JSON.stringify(save)))!.settings.shakeScale, 1);
  // Old saves without the field get the default (on), bad values are clamped to 0..1.
  const raw: any = JSON.parse(JSON.stringify(save));
  delete raw.settings.shakeScale;
  assert.equal(normalizeSave(raw)!.settings.shakeScale, 1, 'old saves default to full shake');
  raw.settings.shakeScale = 99; assert.equal(normalizeSave(raw)!.settings.shakeScale, 1, 'clamped to 1');
  raw.settings.shakeScale = -3; assert.equal(normalizeSave(raw)!.settings.shakeScale, 0, 'clamped to 0');
  raw.settings.shakeScale = 'x'; assert.equal(normalizeSave(raw)!.settings.shakeScale, 1, 'bad value falls back to 1');
  // Source wiring: menu buttons, handler and the effects scale.
  const panels = src('../src/ui/panels.ts');
  assert.ok(/data-a="shake" data-v="\$\{v\}"/.test(panels), 'menu buttons exist');
  assert.ok(panels.includes("sbtn(0, 'Off')}${sbtn(0.5, 'Low')}${sbtn(1, 'Full')"), 'Off / Low / Full choices');
  assert.ok(/case 'shake':[\s\S]{0,220}save\.settings\.shakeScale = v; g\.setShakeScale\(v\); g\.saveSoon\(\)/.test(panels), 'handler saves the choice and applies it');
  const gm = src('../src/core/game.ts');
  assert.ok(/setShakeScale\(v: number\): void \{ this\.effects\.setShakeScale\(v\); \}/.test(gm), 'game forwards the scale');
  assert.ok(/this\.effects\.setShakeScale\(this\.save\.settings\.shakeScale \?\? 1\)/.test(gm), 'saved scale applied on construction');
  const fx = src('../src/vfx/effects.ts');
  assert.ok(/addShake\(v: number\): void \{[\s\S]{0,220}this\.budget\.shake \* this\.shakeScale/.test(fx), 'shake strength uses the setting');
});

test('helpers: element detection, blade trail span and job skill names', () => {
  assert.equal(elementForSkill('fireball', 0xffaa55), 'fire');
  assert.equal(elementForSkill('meteor', 0xffaa55), 'fire');
  assert.equal(elementForSkill('frostNova', 0x9fd8ff), 'frost');
  assert.equal(elementForSkill('blizzard', 0xffffff), 'frost');
  assert.equal(elementForSkill('pillarGold', 0xffe08a), 'holy');
  assert.equal(elementForSkill('x', 0xff6a2a), 'fire', 'orange colour falls back to fire');
  assert.equal(elementForSkill('x', 0x6ab8ff), 'frost', 'blue colour falls back to frost');
  // Blade trail stays inside the blade models (unchanged): base below tip for every blade kind.
  for (const k of ['vow', 'twin', 'sunblade']) {
    const s = bladeTrailSpan(k);
    assert.ok(s.base > 0.5 && s.tip > s.base + 1.2 && s.tip < 2.7, `${k} span sits on the blade`);
  }
});
