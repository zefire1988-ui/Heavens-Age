// Visual pass 1 tests: graphics tier picker rules, forced ?perf= tiers, preset budgets and the post/world look
// features that must exist (far depth blur, cheap low bloom, cool/warm grade, chromatic glow, water reflection).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { QUALITY_PRESETS, QUALITY_TIERS } from '../shared/constants';
import {
  cappedPixelRatio, forcedPerf, isPhoneHints, msaaFor, PHONE_PIXEL_RATIO_CAP, pickQualityFromHints, resolveQualityOnLoad,
  type DeviceHints
} from '../shared/quality';

const src = (p: string): string => readFileSync(new URL(p, import.meta.url), 'utf8');

const hints = (over: Partial<DeviceHints> = {}): DeviceHints => ({
  touch: false, dpr: 1, shortSide: 900, cores: 8, memoryGB: 8, gpu: 'nvidia geforce rtx 3060', ...over
});
const phone = (over: Partial<DeviceHints> = {}): DeviceHints => ({ touch: true, dpr: 2.75, shortSide: 412, cores: 8, memoryGB: 6, gpu: 'mali-g68', ...over });

test('tier picker: device clues choose low, medium or high, never ultra', () => {
  assert.deepEqual([...QUALITY_TIERS], ['low', 'medium', 'high']);
  // Software rasterisers (headless browser, remote desktop) get low.
  assert.equal(pickQualityFromHints(hints({ gpu: 'google swiftshader' })), 'low');
  assert.equal(pickQualityFromHints(hints({ gpu: 'llvmpipe (llvm 15)' })), 'low');
  // Mid-range phone: medium. Small or old phone: low. A phone never gets high by itself.
  assert.equal(pickQualityFromHints(phone()), 'medium');
  assert.equal(pickQualityFromHints(phone({ cores: 4 })), 'low');
  assert.equal(pickQualityFromHints(phone({ memoryGB: 2 })), 'low');
  assert.equal(pickQualityFromHints(phone({ gpu: 'adreno (tm) 610' })), 'low');
  assert.equal(pickQualityFromHints(phone({ gpu: 'powervr sgx 544' })), 'low');
  for (const gpu of ['mali-g77', 'mali-g78', 'adreno (tm) 740', 'apple gpu']) assert.notEqual(pickQualityFromHints(phone({ gpu })), 'high');
  // Desktop: high for a modern GPU, medium for a weak integrated one.
  assert.equal(pickQualityFromHints(hints()), 'high');
  assert.equal(pickQualityFromHints(hints({ cores: 2 })), 'medium');
  assert.equal(pickQualityFromHints(hints({ memoryGB: 2 })), 'medium');
  for (const h of [hints(), hints({ cores: 64, memoryGB: 64, gpu: 'nvidia rtx 4090' })]) assert.notEqual(pickQualityFromHints(h), 'ultra');
});

test('?perf=low|medium|high forces the tier on load and wins over device and saved choice', () => {
  assert.equal(forcedPerf('?perf=low'), 'low');
  assert.equal(forcedPerf('?foo=1&perf=medium'), 'medium');
  assert.equal(forcedPerf('?perf=high'), 'high');
  assert.equal(forcedPerf('?perf=ultra'), null);
  assert.equal(forcedPerf('?perf=fast'), null);
  assert.equal(forcedPerf(''), null);
  // Forced value wins even on a phone or against a locked saved preset.
  assert.equal(resolveQualityOnLoad({ search: '?perf=high', hints: phone(), saved: 'low', locked: true }), 'high');
  assert.equal(resolveQualityOnLoad({ search: '?perf=low', hints: hints(), saved: 'high', locked: true }), 'low');
  // No query: the locked saved choice wins, an unlocked saved value is replaced by the device pick.
  assert.equal(resolveQualityOnLoad({ search: '', hints: phone(), saved: 'high', locked: true }), 'high');
  assert.equal(resolveQualityOnLoad({ search: '', hints: phone(), saved: 'high', locked: false }), 'medium');
  assert.equal(resolveQualityOnLoad({ search: '', hints: hints({ gpu: 'swiftshader' }), saved: 'high', locked: false }), 'low');
  assert.equal(resolveQualityOnLoad({ search: '', hints: hints(), saved: null }), 'high');
  // Load path in main.ts resolves the tier before the renderer is made.
  const main = src('../src/main.ts');
  assert.ok(/resolveQualityForLoad\(save, window\.location\.search\)/.test(main), 'main resolves the tier on load');
  assert.ok(/new EngineRenderer\(canvas, \{ antialias: msaaFor\(quality/.test(main), 'MSAA follows the tier and device');
});

test('phone pixel ratio cap and MSAA rules', () => {
  assert.equal(PHONE_PIXEL_RATIO_CAP, 1.5);
  assert.equal(cappedPixelRatio(2.0, 3, true), 1.5);
  assert.equal(cappedPixelRatio(1.35, 3, true), 1.35);
  assert.equal(cappedPixelRatio(0.75, 3, true), 0.75);
  assert.equal(cappedPixelRatio(1.35, 2, false), 1.35);
  assert.equal(cappedPixelRatio(0.75, 1, false), 0.75);
  assert.equal(isPhoneHints(phone()), true);
  assert.equal(isPhoneHints(hints()), false);
  assert.equal(msaaFor('low', false), false);
  assert.equal(msaaFor('high', true), false);
  assert.equal(msaaFor('high', false), true);
  assert.equal(msaaFor('medium', false), true);
});

test('tier presets: low drops to cheap bloom and cuts fog, particles, shadows, god rays and reflections', () => {
  const low = QUALITY_PRESETS.low, med = QUALITY_PRESETS.medium, high = QUALITY_PRESETS.high;
  // Low tier: cheap bloom on, heavy features off, lower counts than the higher tiers.
  assert.equal(low.post, 'cheap');
  assert.equal(low.bloom, true);
  assert.equal(low.bloomMode, 'cheap');
  assert.equal(low.shadows, false);
  assert.equal(low.farDof, false);
  assert.equal(low.dof, false);
  assert.equal(low.motionBlur, false);
  assert.equal(low.godRays, false);
  assert.equal(low.godRayCount, 0);
  assert.equal(low.reflections, false);
  assert.equal(low.volumetricFog, false);
  assert.equal(low.birds, false);
  assert.equal(low.motes, 0);
  assert.equal(low.windowShafts, false);
  assert.equal(low.wetStone, false);
  assert.equal(low.msaa, false);
  assert.ok(low.pixelRatio <= 1 && low.viewChunks < high.viewChunks);
  assert.ok(low.weather < med.weather && med.weather < high.weather);
  assert.ok(low.sceneryRadius < med.sceneryRadius && med.sceneryRadius < high.sceneryRadius);
  assert.ok(low.mistCount < med.mistCount && med.mistCount < high.mistCount);
  assert.ok(low.motes < med.motes && med.motes < high.motes);
  assert.ok(low.particles < med.particles && med.particles < high.particles);
  assert.ok(low.mountains < med.mountains && med.mountains < high.mountains);
  // Medium: bloom, far depth blur, shadows, god rays, valley fog and birds, but no water reflection or motion blur.
  assert.equal(med.post, 'bloom');
  assert.equal(med.bloomMode, 'normal');
  assert.equal(med.farDof, true);
  assert.equal(med.motionBlur, false);
  assert.equal(med.godRays, true);
  assert.equal(med.reflections, false);
  assert.equal(med.volumetricFog, true);
  assert.equal(med.birds, true);
  assert.ok(med.motes > 0 && med.windowShafts && med.wetStone);
  // High: full chain, planar water reflection, motion blur, window shafts, most particles.
  assert.equal(high.post, 'full');
  assert.equal(high.bloomMode, 'normal');
  assert.equal(high.farDof, true);
  assert.equal(high.dof, true);
  assert.equal(high.motionBlur, true);
  assert.equal(high.godRays, true);
  assert.equal(high.reflections, true);
  assert.ok(high.reflectionScale > 0 && high.windowShafts && high.birds && high.motes > 0 && high.wetStone);
  assert.ok(high.shadowSize >= 2048 && high.pixelRatio >= 1.3);
  // Every preset maps to a hero detail level the rig knows.
  for (const q of Object.keys(QUALITY_PRESETS) as (keyof typeof QUALITY_PRESETS)[]) assert.ok(['low', 'medium', 'high'].includes(QUALITY_PRESETS[q].hero));
});

test('post chain and world carry the look features of this pass', () => {
  const post = src('../src/core/postfx.ts');
  assert.ok(/class DepthOfFieldPass/.test(post), 'depth-based depth-of-field pass');
  assert.ok(/uFarFocus/.test(post) && /smoothstep\(uFarFocus/.test(post), 'far distance blur driven by depth');
  assert.ok(/class CheapBloomPass/.test(post), 'cheap bloom pass for low tier');
  assert.ok(/UnrealBloomPass/.test(post) && /this\.cheapBloom\.enabled = preset\.bloom && cheap/.test(post), 'bloom swaps per tier');
  assert.ok(/uniform float uCA/.test(post) && /c\.r = texture2D\(tDiffuse, vUv \+ off\)\.r/.test(post), 'chromatic edge on glow');
  assert.ok(/uniform float uGrain/.test(post) && /uniform float uVignette/.test(post), 'film grain and vignette');
  assert.ok(/icy blue-cyan shadows, warm pale-gold highlights/.test(post), 'cool shadow / warm highlight split tone');
  assert.ok(/OutputPass/.test(post), 'HDR tone map pass kept');
  const world = src('../src/world/world.ts');
  assert.ok(/renderReflection\(\)/.test(world) && /uUseRefl/.test(world) && /reflectRT/.test(world), 'planar water reflection');
  assert.ok(/MOTE_VERT/.test(world) && /BIRD_VERT/.test(world) && /SHAFT_FRAG/.test(world), 'motes, birds and window shafts');
  assert.ok(/sway\(grassMat/.test(world), 'grass sways in the wind');
  assert.ok(/setWindowGlow\(night\)/.test(world), 'windows light up at night');
  const buildings = src('../src/world/buildings.ts');
  assert.ok(/sheen: 0\.55/.test(buildings) && /bannerTime/.test(buildings), 'cloth sheen and banner wind');
});

test('reflection stays off on low and medium and the renderer caps the phone pixel ratio', () => {
  const world = src('../src/world/world.ts');
  assert.ok(/this\.reflectOn = preset\.reflections;/.test(world), 'reflection flag follows the tier');
  assert.ok(/if \(this\.reflectOn && this\.reflectRT\)/.test(world), 'reflection pass only renders when enabled');
  const renderer = src('../src/core/renderer.ts');
  assert.ok(/cappedPixelRatio\(preset\.pixelRatio, hints\.dpr, isPhoneHints\(hints\)\)/.test(renderer), 'phone pixel ratio cap applied');
});
