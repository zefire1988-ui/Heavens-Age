// Layout rules for the slim HUD:
// - no persistent HUD block and no pressable target sits inside the central clear band (phone portrait,
//   phone landscape, PC);
// - every pressable target is at least 44 real px on every screen and every HUD size;
// - no two HUD blocks overlap;
// - the touch action buttons keep a wide gap between their visible rings (attack / roll);
// - the CSS custom properties match the layout model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { hudScaleFor, HUD_SCALE_NAMES, HUD_SCALE_MIN } from '../shared/hudScale';
import {
  hudModeFor, hudLayoutFor, hudBlocks, hudPressables, rectOf, inClearBand, overlaps,
  targetMinPx, layoutCssVars, TOUCH, BTN_GAP, CLEAR_BAND, hudPressables as pressables
} from '../shared/hudLayout';

const SCREENS: [number, number][] = [[390, 844], [844, 390], [1280, 720]];
const ALL_SCREENS: [number, number][] = [...SCREENS, [430, 932], [1920, 1080], [360, 640], [320, 568]];
const fmt = (r: { x: number; y: number; w: number; h: number }) => `(${r.x.toFixed(1)}, ${r.y.toFixed(1)}) ${r.w.toFixed(1)}x${r.h.toFixed(1)}`;

test('hud layout: the phone portrait and landscape and the PC use the right layout', () => {
  assert.equal(hudModeFor(390, 844), 'phone');
  assert.equal(hudModeFor(844, 390), 'phoneLandscape');
  assert.equal(hudModeFor(1280, 720), 'pc');
});

test('hud layout: no HUD block sits inside the central clear band', () => {
  for (const [vw, vh] of SCREENS) {
    const mode = hudModeFor(vw, vh);
    for (const name of HUD_SCALE_NAMES) {
      const hs = hudScaleFor(vw, vh, name);
      for (const b of hudBlocks(mode)) {
        const r = rectOf(b.anchor, vw, vh, hs);
        assert.ok(!inClearBand(r, vw, vh), `${b.id} at ${vw}x${vh} (${name}, hs ${hs}) is in the clear band: ${fmt(r)}`);
      }
    }
  }
});

test('hud layout: no pressable target sits inside the central clear band', () => {
  for (const [vw, vh] of SCREENS) {
    const mode = hudModeFor(vw, vh);
    const hs = hudScaleFor(vw, vh, 'small');
    for (const p of pressables(mode)) {
      const r = rectOf(p.anchor, vw, vh, hs);
      assert.ok(!inClearBand(r, vw, vh), `${p.id} at ${vw}x${vh} is in the clear band: ${fmt(r)}`);
    }
  }
});

test('hud layout: every pressable target is at least 44 real px', () => {
  for (const [vw, vh] of ALL_SCREENS) {
    const mode = hudModeFor(vw, vh);
    for (const name of HUD_SCALE_NAMES) {
      const hs = hudScaleFor(vw, vh, name);
      const min = targetMinPx(mode, vw, vh, hs);
      assert.ok(min >= 44, `smallest target at ${vw}x${vh} (${name}, hs ${hs}) is ${min.toFixed(1)} px`);
      assert.ok(TOUCH * HUD_SCALE_MIN >= 44, '60 HUD px must stay >= 44 real px at the smallest scale');
    }
  }
});

test('hud layout: no two HUD blocks overlap', () => {
  for (const [vw, vh] of [[390, 844], [844, 390], [1280, 720]]) {
    const mode = hudModeFor(vw, vh);
    const hs = hudScaleFor(vw, vh, 'normal');
    const blocks = hudBlocks(mode).map((b) => ({ id: b.id, r: rectOf(b.anchor, vw, vh, hs) }));
    // The quest tracker and the quest chip share the same spot: one is shown, the other is hidden.
    const alt = (a: string, b: string) => (a === 'quest-open' && b === 'quest-tracker') || (a === 'quest-tracker' && b === 'quest-open');
    for (let i = 0; i < blocks.length; i++) for (let j = i + 1; j < blocks.length; j++) {
      if (alt(blocks[i].id, blocks[j].id)) continue;
      assert.ok(!overlaps(blocks[i].r, blocks[j].r), `${blocks[i].id} ${fmt(blocks[i].r)} overlaps ${blocks[j].id} ${fmt(blocks[j].r)} at ${vw}x${vh}`);
    }
  }
});

test('hud layout: touch rings keep a wide gap between attack and roll', () => {
  // Hit boxes are 60 HUD px with a 14 HUD px gap; the visible rings are 46 HUD px (7 px inset each side),
  // so the visible gap between two rings is 14 + 2 x 7 = 28 HUD px (>= 20 real px on the smallest phone).
  const ring = 46, inset = (TOUCH - ring) / 2;
  const visibleGap = BTN_GAP + 2 * inset;
  assert.ok(visibleGap >= 28, `visible ring gap ${visibleGap} HUD px`);
  assert.ok(visibleGap * HUD_SCALE_MIN >= 20, `visible ring gap ${(visibleGap * HUD_SCALE_MIN).toFixed(1)} real px`);
  const ringBtn = pressables('phone').find((p) => p.id === 'touch-attack')!;
  const rollBtn = pressables('phone').find((p) => p.id === 'touch-dodge')!;
  const landBtn = pressables('phoneLandscape').find((p) => p.id === 'touch-attack')!;
  assert.equal(landBtn.anchor.w, TOUCH, 'landscape keeps the same touch targets');
  assert.equal(rollBtn.anchor.b! - ringBtn.anchor.b!, TOUCH + BTN_GAP, 'centre distance between attack and roll');
  assert.equal(hudLayoutFor('phone')['touch-actions'].h, 4 * TOUCH + 3 * BTN_GAP);
});

test('hud layout: clear band keeps the middle of the screen free', () => {
  assert.ok(CLEAR_BAND.x0 < CLEAR_BAND.x1 && CLEAR_BAND.y0 < CLEAR_BAND.y1);
  assert.ok(CLEAR_BAND.x0 <= 0.26 && CLEAR_BAND.x1 >= 0.74, 'clear band covers the centre half of the width');
  assert.ok(CLEAR_BAND.y0 <= 0.27 && CLEAR_BAND.y1 >= 0.70, 'clear band covers the middle of the height');
});

test('hud layout: CSS custom properties match the layout model', () => {
  for (const mode of ['phone', 'phoneLandscape', 'pc'] as const) {
    const vars = layoutCssVars(mode);
    for (const b of hudBlocks(mode)) {
      for (const v of Object.values(vars)) assert.ok(/^-?[\d.]+px$/.test(v), `bad CSS var value ${v}`);
    }
    assert.ok(Object.keys(vars).some((k) => k.startsWith('--pf-')), `${mode} has player frame vars`);
  }
  const pc = layoutCssVars('pc');
  assert.equal(pc['--pf-l'], '12px'); assert.equal(pc['--pf-t'], '10px'); assert.equal(pc['--pf-w'], '236px'); assert.equal(pc['--pf-h'], '58px');
  const phone = layoutCssVars('phone');
  assert.equal(phone['--pf-l'], '8px'); assert.equal(phone['--pf-t'], '8px'); assert.equal(phone['--pf-w'], '196px'); assert.equal(phone['--pf-h'], '56px');
  assert.equal(phone['--menu-w'], '84px'); assert.equal(phone['--menu-h'], '60px');
});
