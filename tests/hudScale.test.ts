// Regression test for the HUD size rules:
// - the HUD scale follows the screen size and the small / normal / large choice;
// - every value stays inside safe bounds;
// - a phone gets a smaller HUD than a PC, and the PC size is still below the old HUD (1.0);
// - the minimum touch buttons (60 HUD px wide) stay at or above ~44 real px at the smallest phone scale;
// - a missing or bad saved choice falls back to normal.
import test from 'node:test';
import assert from 'node:assert/strict';
import { hudBaseScale, hudScaleFor, HUD_SCALE_MIN, HUD_SCALE_MAX, HUD_SCALE_NAMES } from '../shared/hudScale';

const PHONE = [390, 844] as const;
const SMALL_PHONE = [320, 568] as const;
const LARGE_PHONE = [430, 932] as const;
const PC = [1280, 720] as const;

test('hud scale: small phone < phone < large phone', () => {
  const a = hudBaseScale(...SMALL_PHONE), b = hudBaseScale(...PHONE), c = hudBaseScale(...LARGE_PHONE);
  assert.ok(a < b, `small phone ${a} must be below phone ${b}`);
  assert.ok(b <= c, `phone ${b} must not exceed large phone ${c}`);
});

test('hud scale: phone layout is smaller than the PC layout', () => {
  assert.ok(hudScaleFor(...PHONE, 'normal') < hudScaleFor(...PC, 'normal'));
});

test('hud scale: PC gets a comfortable size below the old HUD', () => {
  const pc = hudScaleFor(...PC, 'normal');
  assert.ok(pc >= 0.85 && pc < 1.0, `PC normal ${pc} must be in [0.85, 1.0)`);
  assert.ok(hudScaleFor(...PC, 'large') <= 1.0);
});

test('hud scale: the three steps are ordered and inside the bounds on every screen', () => {
  for (const [vw, vh] of [SMALL_PHONE, PHONE, LARGE_PHONE, [768, 1024], [1024, 768], PC, [1920, 1080]]) {
    const s = HUD_SCALE_NAMES.map((n) => hudScaleFor(vw, vh, n));
    assert.ok(s[0] < s[1] && s[1] < s[2], `steps must grow at ${vw}x${vh}: ${s.join(', ')}`);
    for (const v of s) assert.ok(v >= HUD_SCALE_MIN && v <= HUD_SCALE_MAX, `${v} out of bounds at ${vw}x${vh}`);
  }
});

test('hud scale: missing or unknown saved choice behaves like normal', () => {
  for (const bad of [undefined, '', 'huge', 'NORMAL']) {
    assert.equal(hudScaleFor(...PHONE, bad), hudScaleFor(...PHONE, 'normal'));
  }
});

test('hud scale: touch buttons stay at 44 real px or more', () => {
  // On phones the CSS lays every control the thumb presses out at 60 HUD px (skills, attack, roll, interact, potion,
  // orbs, MENU, helper and quest buttons, menu items; small icon buttons get an invisible 60 px hit area).
  const minScale = Math.min(...[SMALL_PHONE, PHONE, LARGE_PHONE].flatMap(([w, h]) => HUD_SCALE_NAMES.map((n) => hudScaleFor(w, h, n))));
  assert.ok(minScale >= 0.74, `smallest phone scale ${minScale} must not drop below 0.74`);
  assert.ok(60 * minScale >= 44, `60 HUD px x ${minScale} = ${(60 * minScale).toFixed(1)} real px must be >= 44`);
  // PC mouse targets (60 HUD px hotbar slots, 84 x 60 MENU, 54 HUD px menu items) at the smallest PC scale.
  const pcMin = hudScaleFor(...PC, 'small');
  assert.ok(60 * pcMin >= 44, `PC hotbar slot ${(60 * pcMin).toFixed(1)} real px must be >= 44`);
  assert.ok(54 * pcMin >= 44, `PC menu item ${(54 * pcMin).toFixed(1)} real px must be >= 44`);
  assert.ok(84 * pcMin >= 44 && 60 * pcMin >= 44, `PC MENU button ${(84 * pcMin).toFixed(1)} x ${(60 * pcMin).toFixed(1)} real px`);
});
