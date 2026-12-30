// Elemental glow for the weapon collection: per-weapon glow geometry and ONE shared glow material per element.
// The glow geometry carries its own colour and a kind/phase in the UV channel. The shared shader pulses softly,
// makes fire embers (and storm sparks) rise and fade, and keeps frost mist / leaf light slow. It adds one draw
// call per weapon (the glow primitive) and a few shared uniforms per frame; there are no lights and no per-weapon
// particle systems. Six shared materials exist in total: fire, frost, storm, verdant, shadow and radiant.
import * as THREE from 'three';
import { swordElement, swordGlowColors, type SwordDef, type SwordElement } from '../../shared/swordCollection';
import { GUARD_TOP_Y, profileAt } from './swordShape';

const KIND_STATIC = 0;
const KIND_RISE = 1;
const KIND_SOFT = 2;

interface GlowBuilder { pos: number[]; uv: number[]; col: number[]; }

const rgbOf = (hex: number): [number, number, number] => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
const mix = (a: [number, number, number], b: [number, number, number], k: number): [number, number, number] =>
  [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const scale = (a: [number, number, number], k: number): [number, number, number] => [a[0] * k, a[1] * k, a[2] * k];

function tri(b: GlowBuilder, p: number[][], uv: number[][], c: [number, number, number]): void {
  for (let i = 0; i < 3; i++) {
    b.pos.push(p[i][0], p[i][1], p[i][2]);
    b.uv.push(uv[i][0], uv[i][1]);
    b.col.push(c[0], c[1], c[2]);
  }
}

/** A small double-sided diamond (spark, ember, mist puff, leaf). */
function diamond(b: GlowBuilder, x: number, y: number, z: number, w: number, h: number, phase: number, kind: number, c: [number, number, number]): void {
  const top = [x, y + h, z], bot = [x, y - h, z], l = [x - w, y, z], r = [x + w, y, z];
  const u = [phase, kind];
  tri(b, [top, l, bot], [u, u, u], c);
  tri(b, [top, bot, r], [u, u, u], c);
}

/** A thin ribbon following the blade between t0..t1, on both faces (front and back copy). */
function faceStrip(b: GlowBuilder, def: SwordDef, t0: number, t1: number, steps: number, half: number,
  offset: (t: number) => number, phase: number, kind: number, c: [number, number, number]): void {
  const len = def.length - GUARD_TOP_Y;
  const left: number[][] = [], right: number[][] = [], zs: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = t0 + (i / steps) * (t1 - t0);
    const p = profileAt(def, t);
    const x = p.x + offset(t);
    const y = GUARD_TOP_Y + t * len;
    left.push([x - half, y]); right.push([x + half, y]); zs.push(p.z * 1.14 + 0.008);
  }
  for (const sgn of [1, -1]) {
    for (let i = 0; i < steps; i++) {
      const z0 = sgn * zs[i], z1 = sgn * zs[i + 1];
      const a = [left[i][0], left[i][1], z0], bq = [right[i][0], right[i][1], z0];
      const cq = [left[i + 1][0], left[i + 1][1], z1], d = [right[i + 1][0], right[i + 1][1], z1];
      const u = [phase, kind];
      tri(b, [a, bq, cq], [u, u, u], c);
      tri(b, [bq, d, cq], [u, u, u], c);
    }
  }
}

function buildGlow(def: SwordDef): THREE.BufferGeometry {
  const b: GlowBuilder = { pos: [], uv: [], col: [] };
  const el = swordElement(def);
  const glow = swordGlowColors(def);
  const edge = rgbOf(glow.edge), gem = rgbOf(glow.gem);
  const hot = mix(edge, [1, 0.96, 0.82], 0.45);
  const strong = def.rarity === 'legendary';
  const k = strong ? 1.22 : 1.0;
  const g = def.guard;
  const len = def.length - GUARD_TOP_Y;
  const yAt = (t: number): number => GUARD_TOP_Y + t * len;
  const seed = def.sheetNo * 1.37;
  const rnd = (n: number): number => { const v = Math.sin((seed + n) * 127.1 + n * 311.7) * 43758.5453; return v - Math.floor(v); };
  const count = (n: number, boost: number): number => Math.round(n * (strong ? boost : 1));

  if (el === 'fire') {
    // Molten cracks in the blade faces + a few rising embers.
    const cracks = strong ? 3 : 2;
    for (let i = 0; i < cracks; i++) {
      const t0 = 0.18 + i * 0.13 + rnd(i) * 0.05, t1 = Math.min(0.78, t0 + 0.24 + rnd(i + 3) * 0.1);
      const amp = (i === 0 ? 0.28 : 0.42);
      faceStrip(b, def, t0, t1, 12, 0.0065, (t) => {
        const p = profileAt(def, t);
        const f = ((t - t0) / (t1 - t0));
        return p.w * amp * (Math.sin(f * Math.PI * 5 + i * 1.7) > 0 ? 0.9 : -0.9);
      }, i * 0.31, KIND_STATIC, mix(edge, hot, 0.35));
    }
    if (strong) faceStrip(b, def, 0.22, 0.72, 10, 0.005, () => 0, 0.6, KIND_STATIC, hot);
    const embers = count(5, 1.8);
    for (let i = 0; i < embers; i++) {
      const t = 0.22 + rnd(i + 10) * 0.72;
      const p = profileAt(def, t);
      const side = i % 2 === 0 ? 1 : -1;
      const x = p.x + side * (p.w + 0.035 + rnd(i + 20) * 0.14);
      const y = yAt(t) + (rnd(i + 30) - 0.5) * 0.12;
      const z = (rnd(i + 40) - 0.5) * 0.16;
      const size = 0.011 + rnd(i + 50) * 0.011;
      diamond(b, x, y, z, size, size * 1.35, i / embers, KIND_RISE, scale(mix(hot, gem, 0.45), k + 0.15));
    }
  } else if (el === 'frost') {
    // Cold mist: low, wide wisps hugging the guard and pale glints along the blade edges.
    const puffs = count(7, 1.5);
    for (let i = 0; i < puffs; i++) {
      const sx = i % 2 === 0 ? 1 : -1;
      const x = sx * g * (0.12 + rnd(i + 4) * 0.62);
      const y = 0.385 + (rnd(i + 9) - 0.5) * 0.07;
      const z = 0.045 + rnd(i + 14) * 0.02;
      const w = 0.026 + rnd(i + 19) * 0.026;
      for (const zs of [1, -1]) diamond(b, x, y, zs * z, w, 0.007 + rnd(i + 23) * 0.005, i / puffs, KIND_SOFT, mix(edge, [0.82, 0.94, 1], 0.3));
    }
    const glints = count(4, 1.6);
    for (let i = 0; i < glints; i++) {
      const t = 0.3 + (i / glints) * 0.58;
      const p = profileAt(def, t);
      const side = i % 2 === 0 ? 1 : -1;
      diamond(b, p.x + side * p.w * 0.72, yAt(t), p.z * 1.14 + 0.012, 0.008, 0.02, i / glints, KIND_SOFT, hot);
    }
  } else if (el === 'storm') {
    // Blue-white arcs along the blade and a few sparks.
    const arcs = strong ? 4 : 3;
    for (let i = 0; i < arcs; i++) {
      const side = i === 0 ? 0 : (i % 2 === 0 ? 1 : -1);
      const t0 = 0.1 + rnd(i + 1) * 0.12, t1 = 0.92 - rnd(i + 4) * 0.12;
      faceStrip(b, def, t0, t1, 12, 0.0055, (t) => {
        const p = profileAt(def, t);
        const f = ((t - t0) / (t1 - t0));
        const zig = (Math.sin(f * Math.PI * 7 + i * 2.1) > 0 ? 0.62 : -0.62) * (side === 0 ? 0.14 : 0.36);
        return side === 0 ? p.w * zig : side * p.w * (0.4 + zig);
      }, i * 0.27, KIND_STATIC, mix(edge, [0.94, 0.98, 1], 0.4));
    }
    const sparks = count(4, 1.7);
    for (let i = 0; i < sparks; i++) {
      const t = 0.25 + rnd(i + 12) * 0.65;
      const p = profileAt(def, t);
      const side = i % 2 === 0 ? 1 : -1;
      diamond(b, p.x + side * (p.w + 0.03 + rnd(i + 18) * 0.09), yAt(t), (rnd(i + 22) - 0.5) * 0.12, 0.009, 0.017, i / sparks, KIND_RISE, hot);
    }
  } else if (el === 'verdant') {
    // Green sap vein with two branches and leaf light at the guard.
    faceStrip(b, def, 0.1, 0.82, 14, 0.007, () => 0, 0, KIND_SOFT, edge);
    faceStrip(b, def, 0.22, 0.46, 6, 0.005, (t) => { const p = profileAt(def, t); return p.w * Math.sin(((t - 0.22) / 0.24) * Math.PI) * 0.55; }, 0.3, KIND_SOFT, mix(edge, gem, 0.4));
    faceStrip(b, def, 0.3, 0.58, 6, 0.005, (t) => { const p = profileAt(def, t); return -p.w * Math.sin(((t - 0.3) / 0.28) * Math.PI) * 0.45; }, 0.65, KIND_SOFT, mix(edge, gem, 0.4));
    const leaves = count(5, 1.6);
    for (let i = 0; i < leaves; i++) {
      const sx = i % 2 === 0 ? 1 : -1;
      const nearGuard = i < 3;
      const t = nearGuard ? 0.06 + i * 0.05 : 0.35 + rnd(i + 3) * 0.35;
      const p = profileAt(def, t);
      const x = p.x + sx * (nearGuard ? g * (0.35 + i * 0.18) : p.w * 0.65);
      const y = nearGuard ? 0.4 + (i - 1) * 0.035 : yAt(t);
      const w = 0.013 + rnd(i + 7) * 0.012;
      diamond(b, x, y, (rnd(i + 11) - 0.5) * 0.07, w, w * 2.1, i / leaves, KIND_SOFT, i % 2 === 0 ? edge : hot);
    }
  } else if (el === 'shadow') {
    // Slow shimmer wisps along the blade and violet/red glimmers at the guard.
    const wisps = strong ? 4 : 3;
    for (let i = 0; i < wisps; i++) {
      const side = i === 0 ? 0 : (i % 2 === 0 ? 1 : -1);
      const t0 = 0.14 + rnd(i + 2) * 0.1, t1 = 0.86 - rnd(i + 5) * 0.08;
      faceStrip(b, def, t0, t1, 12, 0.006, (t) => {
        const p = profileAt(def, t);
        const f = ((t - t0) / (t1 - t0));
        const wave = Math.sin(f * Math.PI * 4 + i * 1.9) * 0.5;
        return side === 0 ? p.w * wave * 0.32 : side * p.w * (0.45 + wave * 0.28);
      }, i * 0.33, KIND_SOFT, mix(edge, gem, 0.35));
    }
    const glimmers = count(4, 1.7);
    for (let i = 0; i < glimmers; i++) {
      const t = 0.2 + rnd(i + 14) * 0.65;
      const p = profileAt(def, t);
      const side = i % 2 === 0 ? 1 : -1;
      diamond(b, p.x + side * (p.w * 0.82), yAt(t), p.z * 1.14 + 0.012, 0.006 + rnd(i + 31) * 0.004, 0.018, i / glimmers, KIND_SOFT, i % 2 === 0 ? gem : edge);
    }
  } else {
    // Radiant (Sovereign's Heart): gold and pink rays along the blade with bright sparkles.
    faceStrip(b, def, 0.1, 0.92, 16, 0.008, () => 0, 0, KIND_SOFT, mix(hot, gem, 0.5));
    for (const side of [1, -1] as const) {
      faceStrip(b, def, 0.14, 0.78, 12, 0.005, (t) => { const p = profileAt(def, t); return side * p.w * 0.52; }, side > 0 ? 0.25 : 0.75, KIND_SOFT, mix(edge, [1, 0.95, 0.72], 0.45));
    }
    const sparkles = 10;
    for (let i = 0; i < sparkles; i++) {
      const nearGuard = i < 4;
      const t = nearGuard ? 0.02 + i * 0.04 : 0.2 + rnd(i + 5) * 0.7;
      const p = profileAt(def, t);
      const sx = i % 2 === 0 ? 1 : -1;
      const x = p.x + sx * (nearGuard ? g * (0.28 + i * 0.12) : p.w + 0.03 + rnd(i + 9) * 0.08);
      const y = nearGuard ? 0.4 + (i - 1.5) * 0.022 : yAt(t);
      const w = 0.01 + rnd(i + 13) * 0.01;
      diamond(b, x, y, (rnd(i + 17) - 0.5) * 0.14, w, w * 1.8, i / sparkles, i % 3 === 0 ? KIND_RISE : KIND_SOFT, mix(gem, hot, (i % 2) * 0.7));
    }
  }
  void k;

  const g3 = new THREE.BufferGeometry();
  g3.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  g3.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
  g3.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
  g3.computeVertexNormals();
  return g3;
}

/** Builds one weapon's glow geometry (positions, normals, uv with kind/phase, vertex colours). Cached by id. */
const geoCache = new Map<string, THREE.BufferGeometry>();
export function collectionSwordGlowGeometry(def: SwordDef): THREE.BufferGeometry {
  const hit = geoCache.get(def.id);
  if (hit) return hit;
  const g = buildGlow(def);
  geoCache.set(def.id, g);
  return g;
}

// ---------------------------------------------------------------- shared glow material per element
const ELEMENT_TUNING: Record<SwordElement, { freq: number; rise: number; speed: number; intensity: number }> = {
  fire: { freq: 5.2, rise: 0.42, speed: 1, intensity: 1.5 },
  frost: { freq: 1.4, rise: 0, speed: 1, intensity: 1.35 },
  storm: { freq: 11.0, rise: 0.55, speed: 1, intensity: 1.55 },
  verdant: { freq: 1.8, rise: 0, speed: 1, intensity: 1.35 },
  shadow: { freq: 1.1, rise: 0, speed: 1, intensity: 1.35 },
  radiant: { freq: 2.4, rise: 0.3, speed: 1, intensity: 1.7 }
};

const VERT = `
uniform float uTime;
uniform float uFreq;
uniform float uRise;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vColor = color;
  vec3 p = position;
  float kind = uv.y;
  float phase = uv.x;
  float tw = 0.5 + 0.5 * sin(uTime * uFreq + phase * 6.2831853);
  if (kind > 0.5 && kind < 1.5) {
    float life = fract(uTime * uRise + phase);
    p.y += life * 0.24;
    p.x += sin(life * 6.2831853 + phase * 12.0) * 0.018;
    vAlpha = smoothstep(0.0, 0.16, life) * (1.0 - life) * (0.55 + 0.45 * tw);
  } else if (kind > 1.5) {
    vAlpha = 0.45 + 0.4 * tw;
  } else {
    vAlpha = 0.5 + 0.5 * tw;
  }
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const FRAG = `
uniform float uIntensity;
varying vec3 vColor;
varying float vAlpha;
void main() {
  gl_FragColor = vec4(vColor * uIntensity * vAlpha, 1.0);
}`;

const matCache = new Map<SwordElement, THREE.ShaderMaterial>();

/** ONE shared additive glow material for all weapons of this element. */
export function swordGlowMaterial(element: SwordElement): THREE.ShaderMaterial {
  const hit = matCache.get(element);
  if (hit) return hit;
  const t = ELEMENT_TUNING[element];
  const m = new THREE.ShaderMaterial({
    name: `SwordGlowShared_${element}`,
    vertexShader: VERT, fragmentShader: FRAG,
    uniforms: { uTime: { value: 0 }, uFreq: { value: t.freq }, uRise: { value: t.rise }, uIntensity: { value: t.intensity } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false
  });
  m.userData.sharedGlow = true;
  m.userData.swordElement = element;
  matCache.set(element, m);
  return m;
}

/** Shared glow material count (six elements, never more). */
export function swordGlowMaterialCount(): number { return matCache.size; }

/** Pulse speed of the shared elemental glow (used for edge/gem emissive breathing). */
export function swordGlowFreq(element: SwordElement): number { return ELEMENT_TUNING[element].freq; }

/** Advances the shared glow clock: a few uniform writes per frame, no per-weapon updates. */
export function updateSwordGlowTime(time: number): void {
  for (const m of matCache.values()) m.uniforms.uTime.value = time;
}
