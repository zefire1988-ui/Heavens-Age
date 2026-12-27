// Near-camera screen-door fade for solid town and citadel buildings.
//
// Rule: when the camera sits close to (or inside) a wall or roof, the near surfaces of that building fade out
// with a stable screen-door pattern so the hero stays visible. It is a pure shader test on the already-built
// vertex world position against the built-in cameraPosition uniform: no extra meshes, no extra lights and no
// per-frame JavaScript work that grows with building count. The boom collision still stops the camera short
// of solid geometry; this fade is the safety net for roofs, eaves and fast camera moves on low-tier phones.
import * as THREE from 'three';

/** Fade starts at this camera distance (metres) and is fully open at CAM_FADE_FAR. */
export const CAM_FADE_NEAR = 0.55;
export const CAM_FADE_FAR = 2.4;

/** Stable pattern threshold for a screen pixel; deterministic so the fade never flickers between frames. */
export function camFadeThreshold(px: number, py: number): number {
  const s = Math.sin(px * 12.9898 + py * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/** True when a surface point at distance d from the camera is drawn for screen pixel (px, py). */
export function camFadeVisible(d: number, px: number, py: number): boolean {
  if (d >= CAM_FADE_FAR) return true;
  if (d <= CAM_FADE_NEAR) return false;
  const keep = (d - CAM_FADE_NEAR) / (CAM_FADE_FAR - CAM_FADE_NEAR);
  return camFadeThreshold(px, py) <= keep;
}

const NEAR = CAM_FADE_NEAR.toFixed(2);
const SPAN = (CAM_FADE_FAR - CAM_FADE_NEAR).toFixed(2);

/** Injects the near-camera fade into a standard material once (idempotent). */
export function applyCamFade<T extends THREE.Material>(mat: T): T {
  if (mat.userData && mat.userData.camFade) return mat;
  mat.userData.camFade = true;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCamFadeWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCamFadeWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCamFadeWorld;\nfloat camFadeHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n{ float fd = distance(vCamFadeWorld, cameraPosition); float ff = clamp((fd - ' + NEAR + ') / ' + SPAN + ', 0.0, 1.0); if (ff < 1.0 && camFadeHash(gl_FragCoord.xy) > ff) discard; }');
  };
  mat.customProgramCacheKey = () => 'camfade-v1';
  mat.needsUpdate = true;
  return mat;
}

/** True when a material carries the near-camera fade shader hook. */
export function hasCamFade(mat: THREE.Material | null | undefined): boolean {
  return !!(mat && mat.userData && mat.userData.camFade);
}
