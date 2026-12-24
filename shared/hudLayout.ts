// Slim HUD layout: one source of truth for where every main-screen HUD block sits and how big every
// pressable target is. All values are in "HUD px" (the .hud element is scaled by --hs from shared/hudScale).
// The CSS reads the same numbers as custom properties (layoutCssVars), so the tests and the screen cannot drift.
export type HudMode = 'phone' | 'phoneLandscape' | 'pc';

/** Every pressable target is at least this many HUD px (60 x 0.74 = 44.4 real px). */
export const TOUCH = 60;
/** Gap between the round touch action buttons (attack / roll / interact / potion), HUD px. */
export const BTN_GAP = 14;
/** Gap between hotbar slots, HUD px. */
export const SLOT_GAP = 4;
/** Share of the viewport that stays free of persistent HUD (the hero and the fight area). */
export const CLEAR_BAND = { x0: 0.24, x1: 0.76, y0: 0.26, y1: 0.72 };

export interface HudAnchor {
  /** left edge, HUD px */ l?: number;
  /** right edge, HUD px */ r?: number;
  /** top edge, HUD px */ t?: number;
  /** bottom edge, HUD px */ b?: number;
  /** centre-x offset from the middle of the screen, HUD px (0 = centred) */ cx?: number;
  w: number; h: number;
}
export type HudSide = Record<string, HudAnchor>;
export interface HudRect { x: number; y: number; w: number; h: number; }
export interface HudItem { id: string; anchor: HudAnchor; }

/** Same rule as the phone media query in styles.css: narrow or short screens use the phone layout.
 *  A phone turned sideways gets its own left-column variant so the helper chip clears the quest list. */
export function hudModeFor(vw: number, vh: number): HudMode {
  if (vw <= 900 || vh <= 640) return vw > vh ? 'phoneLandscape' : 'phone';
  return 'pc';
}

const PHONE: HudSide = {
  'player-frame': { l: 8, t: 8, w: 196, h: 56 },
  'currency-row': { l: 8, t: 68, w: 190, h: 18 },
  'quest-tracker': { l: 8, t: 92, w: 172, h: 152 },
  'quest-open': { l: 8, t: 92, w: 104, h: 60 },
  'minimap-wrap': { r: 8, t: 8, w: 116, h: 92 },
  'helper-open': { l: 8, b: 264, w: 84, h: 60 },
  'action-bar': { l: 8, b: 8, w: 252, h: 60 },
  'hp-orb': { l: 8, b: 76, w: 60, h: 60 },
  'mp-orb': { r: 8, b: 76, w: 60, h: 60 },
  'menu-tab-btn': { r: 8, b: 8, w: 84, h: 60 },
  'touch-actions': { r: 8, b: 144, w: 60, h: 282 },
  'joystick': { l: 8, b: 152, w: 88, h: 88 },
  'loot-feed': { r: 76, b: 144, w: 150, h: 60 },
  'toasts': { r: 8, t: 104, w: 150, h: 60 }
};

// Phone turned sideways: same as portrait, but the helper chip sits beside the joystick (left bottom).
const PHONE_LANDSCAPE: HudSide = {
  ...PHONE,
  'helper-open': { l: 100, b: 152, w: 84, h: 60 },
  // The bottom edge is short sideways: the ring buttons move down and the orbs sit left of MENU.
  'touch-actions': { r: 8, b: 76, w: 60, h: 282 },
  'hp-orb': { r: 164, b: 14, w: 60, h: 60 },
  'mp-orb': { r: 100, b: 14, w: 60, h: 60 },
  'toasts': { r: 76, t: 104, w: 150, h: 60 }
};

const PC: HudSide = {
  'player-frame': { l: 12, t: 10, w: 236, h: 58 },
  'currency-row': { l: 12, t: 74, w: 180, h: 18 },
  'quest-tracker': { l: 12, t: 100, w: 190, h: 152 },
  'quest-open': { l: 12, t: 100, w: 104, h: 60 },
  'minimap-wrap': { r: 12, t: 10, w: 132, h: 100 },
  'helper-open': { l: 12, b: 146, w: 96, h: 60 },
  'action-bar': { cx: 0, b: 14, w: 586, h: 60 }, // attack + dodge + 6 skill slots + potion (9 buttons, 2 dividers)
  'hp-orb': { cx: -333, b: 14, w: 60, h: 60 },
  'mp-orb': { cx: 333, b: 14, w: 60, h: 60 },
  'menu-tab-btn': { r: 12, b: 14, w: 84, h: 60 },
  'chat-box': { l: 14, b: 14, w: 246, h: 126 },
  'loot-feed': { r: 80, b: 146, w: 150, h: 60 },
  'toasts': { r: 12, t: 140, w: 150, h: 60 }
};

/** Blocks that are themselves a press target. */
const PRESS_BLOCKS = ['quest-open', 'helper-open', 'action-bar', 'hp-orb', 'mp-orb', 'menu-tab-btn', 'joystick'];

// Press targets inside a block (quest tools, "Show all", chat Send, touch buttons).
const PHONE_PRESS: HudSide = {
  'interact-prompt': { cx: 0, b: 84, w: 230, h: 60 },
  'quest-expand': { l: 60, t: 75, w: TOUCH, h: TOUCH },
  'quest-close': { l: 120, t: 75, w: TOUCH, h: TOUCH },
  'quest-more': { l: 8, t: 180, w: 172, h: TOUCH },
  'touch-attack': { r: 8, b: 144, w: TOUCH, h: TOUCH },
  'touch-dodge': { r: 8, b: 144 + (TOUCH + BTN_GAP), w: TOUCH, h: TOUCH },
  'touch-interact': { r: 8, b: 144 + 2 * (TOUCH + BTN_GAP), w: TOUCH, h: TOUCH },
  'touch-potion': { r: 8, b: 144 + 3 * (TOUCH + BTN_GAP), w: TOUCH, h: TOUCH }
};
const PC_PRESS: HudSide = {
  'interact-prompt': { cx: 0, b: 84, w: 230, h: 54 },
  'quest-expand': { l: 82, t: 83, w: TOUCH, h: TOUCH },
  'quest-close': { l: 142, t: 83, w: TOUCH, h: TOUCH },
  'quest-more': { l: 12, t: 188, w: 190, h: TOUCH },
  'chat-send': { l: 204, b: 14, w: 56, h: 56 }
};

export function hudLayoutFor(mode: HudMode): HudSide { return mode === 'phone' ? PHONE : mode === 'phoneLandscape' ? PHONE_LANDSCAPE : PC; }

/** All persistent HUD blocks (overlays such as the helper panel, MENU popup, duels, party and reward windows are not part of it). */
export function hudBlocks(mode: HudMode): HudItem[] {
  const side = hudLayoutFor(mode);
  return Object.keys(side).map((id) => ({ id, anchor: side[id] }));
}

/** Every pressable target of the HUD, in HUD px. */
export function hudPressables(mode: HudMode): HudItem[] {
  const side = hudLayoutFor(mode);
  const extra = mode === 'pc' ? PC_PRESS : PHONE_PRESS;
  const out: HudItem[] = [];
  for (const id of PRESS_BLOCKS) if (side[id]) out.push({ id, anchor: side[id] });
  for (const id of Object.keys(extra)) out.push({ id, anchor: extra[id] });
  return out;
}

/** Screen rectangle (real px) of an anchor at the given viewport size and HUD scale. */
export function rectOf(a: HudAnchor, vw: number, vh: number, hs: number): HudRect {
  const W = vw / hs, H = vh / hs;
  const x = a.l !== undefined ? a.l : a.r !== undefined ? W - a.r - a.w : W / 2 + (a.cx ?? 0) - a.w / 2;
  const y = a.t !== undefined ? a.t : H - (a.b ?? 0) - a.h;
  return { x: x * hs, y: y * hs, w: a.w * hs, h: a.h * hs };
}

export function clearBandRect(vw: number, vh: number): HudRect {
  return { x: CLEAR_BAND.x0 * vw, y: CLEAR_BAND.y0 * vh, w: (CLEAR_BAND.x1 - CLEAR_BAND.x0) * vw, h: (CLEAR_BAND.y1 - CLEAR_BAND.y0) * vh };
}

export function overlaps(a: HudRect, b: HudRect, eps = 0.01): boolean {
  return a.x < b.x + b.w - eps && b.x < a.x + a.w - eps && a.y < b.y + b.h - eps && b.y < a.y + a.h - eps;
}

/** True when any part of the rect sits inside the central clear band. */
export function inClearBand(r: HudRect, vw: number, vh: number): boolean { return overlaps(r, clearBandRect(vw, vh)); }

/** Smallest real-px side of any pressable target at the given viewport size and HUD scale. */
export function targetMinPx(mode: HudMode, vw: number, vh: number, hs: number): number {
  let min = Infinity;
  for (const p of hudPressables(mode)) { min = Math.min(min, p.anchor.w * hs, p.anchor.h * hs); }
  return min;
}

const VAR_PREFIX: Record<string, string> = {
  'player-frame': 'pf', 'currency-row': 'cur', 'quest-tracker': 'quest', 'quest-open': 'qopen', 'minimap-wrap': 'map',
  'helper-open': 'helper', 'action-bar': 'hot', 'hp-orb': 'hp', 'mp-orb': 'mp', 'menu-tab-btn': 'menu',
  'touch-actions': 'touch', 'joystick': 'joy', 'interact-prompt': 'prompt', 'loot-feed': 'loot', 'toasts': 'toasts',
  'chat-box': 'chat', 'boss-bar': 'boss'
};

/** CSS custom properties for the layout of a mode (e.g. --pf-l: 8px; --pf-t: 8px; --pf-w: 196px; --pf-h: 56px). */
export function layoutCssVars(mode: HudMode): Record<string, string> {
  const out: Record<string, string> = {};
  const side = hudLayoutFor(mode);
  for (const id of Object.keys(side)) {
    const p = VAR_PREFIX[id]; if (!p) continue;
    const a = side[id];
    out[`--${p}-w`] = `${a.w}px`;
    out[`--${p}-h`] = `${a.h}px`;
    if (a.l !== undefined) out[`--${p}-l`] = `${a.l}px`;
    if (a.r !== undefined) out[`--${p}-r`] = `${a.r}px`;
    if (a.t !== undefined) out[`--${p}-t`] = `${a.t}px`;
    if (a.b !== undefined) out[`--${p}-b`] = `${a.b}px`;
    if (a.cx !== undefined) out[`--${p}-cx`] = `${a.cx}px`;
  }
  return out;
}
