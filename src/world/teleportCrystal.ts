// Citadel teleport crystal: one shared look for all nine citadels.
// A tall slim double-terminated crystal (3.8 m, 10 sides, many flat facets) with a pale cyan glassy shell, a deep
// blue inner core with a bright centre, a soft halo and a light pool on the paving. Original artwork built from
// code: no downloads, no text or logos.
//
// Cost rules: the geometry, materials and glow texture are shared singletons (built once, reused in every town);
// the animated crystal is a decor group with 4 draw calls (outer shell, inner core, halo sprite, light pool) and
// about 240 triangles. The per-frame animation writes scalar rotations/opacities only (no allocations).
import * as THREE from 'three';
import { COURT_PROPS, CITADEL_PAVING_TOP } from '../../shared/citadelSpec';
import { useCrystalTex } from '../core/crystalTex4k';

export const CRYSTAL_NODE = 'teleport-crystal';
export const CRYSTAL_SHAPE = {
  height: COURT_PROPS.teleportCrystal.height,
  halfWidth: 0.74,
  halfDepth: 0.62,
  floatY: 0.55,
  sides: 12,
  twist: 0.24,
  seed: 7
} as const;

/** Colours of the crystal (pale cyan shell, deep blue core, bright inner glow, soft halo). */
export const CRYSTAL_PALETTE = {
  shell: 0x70ccff,
  rim: 0xc4f1ff,
  deep: 0x051f66,
  mid: 0x1a62e0,
  hot: 0x8feaff,
  halo: 0x6ad2ff,
  pool: 0x50c4ff
} as const;

export interface CrystalShape {
  height: number; halfWidth: number; halfDepth: number; sides: number; twist: number; seed: number;
  /** Profile rings from bottom (y = 0) to top (y = 1); radius 1 is the widest ring half-width. */
  rings: readonly (readonly [number, number])[];
}

/** Main crystal profile: pointed bottom, long taper to the widest shoulder ~70% up, short crown to the top point. */
export const OUTER_RINGS: readonly (readonly [number, number])[] = [
  [0.00, 0.00], [0.045, 0.16], [0.14, 0.34], [0.29, 0.58], [0.46, 0.80], [0.545, 0.88],
  [0.62, 0.95], [0.70, 1.00], [0.79, 0.86], [0.88, 0.58], [0.95, 0.30], [1.00, 0.00]
];

/** Inner core profile: a small elongated crystal floating inside the shell. */
export const CORE_RINGS: readonly (readonly [number, number])[] = [
  [0.00, 0.00], [0.14, 0.46], [0.38, 0.78], [0.58, 1.00], [0.76, 0.70], [0.90, 0.34], [1.00, 0.00]
];

function hash(seed: number, a: number, b: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7 + seed * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

interface Pt { x: number; y: number; z: number; u: number; v: number; }

/**
 * Builds a faceted double-terminated crystal as a non-indexed BufferGeometry with flat face normals.
 * Every ring has `sides` corners with a small deterministic angle and radius jitter, so the facets are irregular
 * like a real quartz point. The winding of each triangle is fixed from its own face normal, so normals always
 * point outwards.
 */
export function buildCrystalGeometry(shape: CrystalShape): THREE.BufferGeometry {
  const { height: H, halfWidth: W, halfDepth: D, sides: n, twist, seed, rings } = shape;
  const ringPts: Pt[][] = [];
  const tips: Pt[] = [];
  for (let i = 0; i < rings.length; i++) {
    const [fy, fr] = rings[i];
    const y = fy * H;
    if (fr <= 0) {
      // Tip vertex: slightly off axis for an organic cut.
      const px = (hash(seed, i, 91) - 0.5) * 0.07 * W * 2;
      const pz = (hash(seed, i, 93) - 0.5) * 0.07 * D * 2;
      tips[i] = { x: px, y, z: pz, u: 0, v: fy * 2 };
      ringPts[i] = [];
      continue;
    }
    const row: Pt[] = [];
    for (let j = 0; j < n; j++) {
      const ang = twist * fy + (j / n) * Math.PI * 2 + (hash(seed, i, j) - 0.5) * 0.17;
      const rad = fr * (0.93 + hash(seed + 5, i, j) * 0.14);
      const x = Math.cos(ang) * rad * W;
      const z = Math.sin(ang) * rad * D;
      const yy = y + (hash(seed + 11, i, j) - 0.5) * 0.016 * H;
      row.push({ x, y: yy, z, u: (j / n) * 2, v: fy * 2 });
    }
    ringPts[i] = row;
  }

  const pos: number[] = [];
  const uv: number[] = [];
  const pushTri = (a: Pt, b: Pt, c: Pt): void => {
    // Face normal from the triangle; flip the winding when it points towards the crystal axis.
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
    const vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const cx = (a.x + b.x + c.x) / 3, cz = (a.z + b.z + c.z) / 3;
    const outward = nx * cx + nz * cz;
    const p1 = outward >= 0 ? b : c, p2 = outward >= 0 ? c : b;
    pos.push(a.x, a.y, a.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
    uv.push(a.u, a.v, p1.u, p1.v, p2.u, p2.v);
  };

  for (let i = 0; i + 1 < rings.length; i++) {
    const A = ringPts[i], B = ringPts[i + 1];
    const tipA = tips[i], tipB = tips[i + 1];
    for (let j = 0; j < n; j++) {
      const j2 = (j + 1) % n;
      if (tipA) {
        pushTri(tipA, B[j], B[j2]);
      } else if (tipB) {
        pushTri(A[j], A[j2], tipB);
      } else if ((i + j) & 1) {
        // Alternate diagonal gives irregular triangular facets instead of a regular grid of quads.
        pushTri(A[j], B[j], A[j2]);
        pushTri(A[j2], B[j], B[j2]);
      } else {
        pushTri(A[j], B[j], B[j2]);
        pushTri(A[j], B[j2], A[j2]);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}

// ---------------- Shared look: geometry, materials, glow texture (built once) ----------------

interface CrystalKit {
  outerGeo: THREE.BufferGeometry;
  coreGeo: THREE.BufferGeometry;
  poolGeo: THREE.BufferGeometry;
  glowTex: THREE.Texture;
  outerMat: THREE.MeshStandardMaterial;
  coreMat: THREE.ShaderMaterial;
  haloMat: THREE.SpriteMaterial;
  poolMat: THREE.MeshBasicMaterial;
}

let kit: CrystalKit | null = null;
/** Shared pulse uniform (0..1) read by the outer shell shader; driven by animateTeleportCrystal. */
const pulseUniform = { value: 0.5 };

function makeGlowTexture(): THREE.Texture {
  // Soft radial falloff: bright pale core, wide transparent skirt.
  const size = 128;
  const cv = document.createElement('canvas');
  cv.width = size; cv.height = size;
  const ctx = cv.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.55)');
    g.addColorStop(0.30, 'rgba(200,240,255,0.28)');
    g.addColorStop(0.66, 'rgba(120,210,255,0.08)');
    g.addColorStop(1, 'rgba(90,190,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function getKit(): CrystalKit {
  if (kit) return kit;
  const outerGeo = buildCrystalGeometry({
    height: CRYSTAL_SHAPE.height, halfWidth: CRYSTAL_SHAPE.halfWidth, halfDepth: CRYSTAL_SHAPE.halfDepth,
    sides: CRYSTAL_SHAPE.sides, twist: CRYSTAL_SHAPE.twist, seed: CRYSTAL_SHAPE.seed, rings: OUTER_RINGS
  });
  const coreGeo = buildCrystalGeometry({
    height: CRYSTAL_SHAPE.height * 0.68, halfWidth: CRYSTAL_SHAPE.halfWidth * 0.46, halfDepth: CRYSTAL_SHAPE.halfDepth * 0.44,
    sides: 7, twist: -0.3, seed: CRYSTAL_SHAPE.seed + 3, rings: CORE_RINGS
  });
  // Shared geometries live for the whole session and are reused by every citadel: never dispose them per town.
  (outerGeo as any).__keep = true;
  (coreGeo as any).__keep = true;
  const poolGeo = new THREE.CircleGeometry(4.0, 28);
  (poolGeo as any).__keep = true;
  const glowTex = makeGlowTexture();

  // Outer shell: pale cyan glass with flat facets, a 4K detail map and roughness map, and a pale cyan rim glow.
  const outerMat = new THREE.MeshStandardMaterial({
    color: CRYSTAL_PALETTE.shell, roughness: 0.16, metalness: 0.0,
    emissive: 0x0d3552, emissiveIntensity: 0.40, envMapIntensity: 1.4,
    transparent: true, opacity: 0.74, depthWrite: false, side: THREE.DoubleSide
  });
  useCrystalTex(outerMat);
  outerMat.onBeforeCompile = (shader) => {
    shader.uniforms.uCrystalPulse = pulseUniform;
    shader.fragmentShader = 'uniform float uCrystalPulse;\n' + shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      {
        // Pale cyan light rims on the grazing facets plus a soft body glow that breathes with the pulse.
        float crFres = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 3.0);
        totalEmissiveRadiance += vec3(0.55, 0.88, 1.00) * crFres * (0.68 + 0.42 * uCrystalPulse);
        totalEmissiveRadiance += vec3(0.05, 0.18, 0.32) * (0.14 + 0.14 * uCrystalPulse);
      }`
    );
  };
  outerMat.customProgramCacheKey = () => 'teleport-crystal-outer';

  // Inner core: deep blue faceted crystal with bright cyan tips and a soft centre band.
  const coreMat = new THREE.ShaderMaterial({
    uniforms: {
      uPulse: pulseUniform,
      uDeep: { value: new THREE.Color(CRYSTAL_PALETTE.deep) },
      uMid: { value: new THREE.Color(CRYSTAL_PALETTE.mid) },
      uHot: { value: new THREE.Color(CRYSTAL_PALETTE.hot) }
    },
    vertexShader: `
      varying vec3 vN;
      varying vec3 vV;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float uPulse;
      uniform vec3 uDeep;
      uniform vec3 uMid;
      uniform vec3 uHot;
      varying vec3 vN;
      varying vec3 vV;
      varying vec2 vUv;
      void main() {
        vec3 n = normalize(vN);
        float fr = pow(1.0 - abs(dot(n, normalize(vV))), 1.8);
        float y = clamp(vUv.y * 0.5, 0.0, 1.0);
        // Flat facets of the inner crystal catch different amounts of the inner light.
        float fl = 0.5 + 0.5 * dot(n, normalize(vec3(0.35, 0.85, 0.40)));
        vec3 col = mix(uDeep, uMid, clamp(fl * 0.55 + fr * 0.60 + y * 0.22, 0.0, 1.0));
        float band = smoothstep(0.24, 0.52, y) * (1.0 - smoothstep(0.56, 0.84, y));
        col += uHot * band * 0.24;
        col = mix(col, uHot, smoothstep(0.66, 1.0, y) * 0.36 + fr * 0.26);
        col *= 0.58 + 0.28 * uPulse;
        gl_FragColor = vec4(col, 1.0);
      }`
  });

  const haloMat = new THREE.SpriteMaterial({
    map: glowTex, color: CRYSTAL_PALETTE.halo, transparent: true, opacity: 0.54,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false
  });
  const poolMat = new THREE.MeshBasicMaterial({
    map: glowTex, color: CRYSTAL_PALETTE.pool, transparent: true, opacity: 0.56,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide
  });

  kit = { outerGeo, coreGeo, poolGeo, glowTex, outerMat, coreMat, haloMat, poolMat };
  return kit;
}

/** The shared outer shell material (used by tests and the 4K map audit). */
export function crystalOuterMaterial(): THREE.MeshStandardMaterial { return getKit().outerMat; }
/** Shared triangle count of the crystal group (outer shell + inner core + light pool; sprites are 2 triangles). */
export function crystalTriangleCount(): number {
  const k = getKit();
  return k.outerGeo.attributes.position.count / 3 + k.coreGeo.attributes.position.count / 3 + k.poolGeo.index!.count / 3;
}

export interface CrystalAnim {
  spinner: THREE.Object3D;
  haloMat: THREE.SpriteMaterial;
  poolMat: THREE.MeshBasicMaterial;
  baseY: number;
}

/**
 * Adds one teleport crystal at the grand-court spot from the shared spec. The returned group sits on the paving
 * top (y = 0) and is marked decor so the citadel merge and the material audits leave it alone.
 */
export function addTeleportCrystal(): THREE.Group {
  const k = getKit();
  const c = COURT_PROPS.teleportCrystal;
  const root = new THREE.Group();
  root.name = CRYSTAL_NODE;
  root.userData.decor = true;
  root.position.set(c.x, CITADEL_PAVING_TOP, c.z);

  // Light pool on the paving: flat additive disc just above the stone.
  const pool = new THREE.Mesh(k.poolGeo, k.poolMat);
  pool.name = 'teleport-crystal-pool';
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.02;
  pool.renderOrder = 1;
  pool.userData.noPick = true; // the flat light pool is not a tap target; the crystal body is
  root.add(pool);

  // Floating, turning part: outer shell, inner core and halo sprite.
  const spinner = new THREE.Group();
  spinner.name = 'teleport-crystal-spinner';
  spinner.position.y = CRYSTAL_SHAPE.floatY;
  root.add(spinner);

  const outer = new THREE.Mesh(k.outerGeo, k.outerMat);
  outer.name = 'teleport-crystal-shell';
  outer.castShadow = false; outer.receiveShadow = false;
  outer.renderOrder = 3;
  spinner.add(outer);

  const core = new THREE.Mesh(k.coreGeo, k.coreMat);
  core.name = 'teleport-crystal-core';
  core.position.y = CRYSTAL_SHAPE.height * 0.14;
  core.castShadow = false; core.receiveShadow = false;
  core.renderOrder = 2;
  spinner.add(core);

  const halo = new THREE.Sprite(k.haloMat);
  halo.name = 'teleport-crystal-halo';
  halo.position.y = CRYSTAL_SHAPE.height * 0.55;
  halo.scale.set(6.2, 6.2, 1);
  halo.renderOrder = 4;
  halo.userData.noPick = true; // the halo is not a tap target; the crystal body is
  spinner.add(halo);

  const anim: CrystalAnim = { spinner, haloMat: k.haloMat, poolMat: k.poolMat, baseY: CRYSTAL_SHAPE.floatY };
  root.userData.crystalAnim = anim;
  // Shared materials mean only one crystal is on stage at a time (one capital per continent); start at rest.
  animateTeleportCrystal(root, 0);
  return root;
}

/** Slow float, slow turn and a soft light pulse. Writes scalars only (no allocations, no draw calls). */
export function animateTeleportCrystal(root: THREE.Object3D, time: number): void {
  const a = root.userData.crystalAnim as CrystalAnim | undefined;
  if (!a) return;
  a.spinner.rotation.y = time * 0.22;
  a.spinner.position.y = a.baseY + Math.sin(time * 0.9) * 0.11;
  const pulse = 0.5 + 0.5 * Math.sin(time * 1.6);
  pulseUniform.value = pulse;
  a.haloMat.opacity = 0.48 + 0.16 * pulse;
  a.poolMat.opacity = 0.50 + 0.18 * pulse;
}
