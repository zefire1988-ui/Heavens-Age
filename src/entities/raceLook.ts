// Light race looks on the approved hero head. The four original races stay label-only (human look); the three newer
// races tint the shared face/skin/iris materials and add small marking shapes into the existing head skin bins, so
// no race adds a draw call.
import type { RaceId } from '../../shared/races';

export type RaceMarkKind = 'none' | 'stars' | 'ridges' | 'cairn';

export interface RaceVisual {
  kind: RaceMarkKind;
  /** Linear RGB multipliers on the painted face atlas. */
  faceMul: [number, number, number];
  /** Linear RGB multipliers on the tiled skin map (neck and ears). */
  skinMul: [number, number, number];
  /** Small self-light tint on face and skin (0 = none). */
  emissive: number;
  emissiveFace: number;
  emissiveSkin: number;
  sheen: number;
  /** Iris inner and limbal ring colours. */
  irisInner: number;
  irisRim: number;
  /** Vertex-colour multipliers for marking geometry merged into the skin bins (linear RGB, may exceed 1). */
  markLight: [number, number, number];
  markDark: [number, number, number];
}

const NONE: RaceVisual | null = null;

export const RACE_VISUALS: Record<RaceId, RaceVisual | null> = {
  human: NONE,
  stonekin: NONE,
  frostborn: NONE,
  skyborn: NONE,
  starlit: {
    kind: 'stars',
    faceMul: [0.34, 0.66, 1.32],
    skinMul: [0.32, 0.64, 1.3],
    emissive: 0x3a6aa8,
    emissiveFace: 0.14,
    emissiveSkin: 0.16,
    sheen: 0xcfe6ff,
    irisInner: 0xbfe0ff,
    irisRim: 0x5276b0,
    markLight: [1.5, 1.95, 2.6],
    markDark: [0.22, 0.28, 0.38]
  },
  vashkari: {
    kind: 'ridges',
    faceMul: [0.42, 0.23, 0.16],
    skinMul: [0.4, 0.22, 0.15],
    emissive: 0x3a140c,
    emissiveFace: 0.07,
    emissiveSkin: 0.08,
    sheen: 0xf0a07a,
    irisInner: 0xe0a040,
    irisRim: 0x4a2410,
    markLight: [1.5, 1.15, 0.95],
    markDark: [0.16, 0.075, 0.06]
  },
  cairnfolk: {
    kind: 'cairn',
    faceMul: [0.25, 0.4, 0.53],
    skinMul: [0.24, 0.39, 0.52],
    emissive: 0x2c3238,
    emissiveFace: 0.05,
    emissiveSkin: 0.06,
    sheen: 0xd4dde6,
    irisInner: 0xa9b8b4,
    irisRim: 0x2f3a3c,
    markLight: [1.22, 1.28, 1.32],
    markDark: [0.36, 0.4, 0.44]
  }
};

export const NEW_RACES: RaceId[] = ['starlit', 'vashkari', 'cairnfolk'];
