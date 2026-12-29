// Grounding rule and flush audit for citadel props, lamps and decorations.
//
// Bug it fixes: many citadel props were placed at citadel-local y = 0 (the town plateau) while the paved floor is
// at CITADEL_SPEC.floorY (0.6 m), so benches, planters, banner poles, festival lantern posts, statues and the
// market stalls/well/waystone had their bases buried under the stone or paving. Every prop now sits on the drawn
// surface top (citadelSurfaceTop) and is tagged here before the merge pass; auditGroundProps measures each tagged
// prop's real mesh base against that surface, so a prop that sinks below it fails the citadel tests.
import * as THREE from 'three';
import { citadelSurfaceTop } from '../../shared/citadelSpec';

/** A prop may sit at most this far (metres) below the stone or paving top and still count as flush. */
export const GROUND_FLUSH_TOL = 0.002;

export interface GroundPropAudit {
  /** Prop kind (for example 'bench', 'market-stall', 'festival-post'). */
  name: string;
  /** Centre of the prop's mesh footprint in citadel-local coordinates. */
  x: number; z: number;
  /** Lowest mesh vertex of the prop in citadel-local y. */
  base: number;
  /** Highest stone or paving top under the prop's footprint (citadelSurfaceTop over a 3 x 3 grid). */
  surface: number;
  /** base - surface: 0 for a prop resting flush on the stone, negative when its base is below the surface. */
  gap: number;
}

/** Tags a prop group (before the citadel merge pass) for the flush audit. Returns the same object. */
export function groundProp<T extends THREE.Object3D>(o: T, name: string): T {
  o.userData.groundProp = name;
  return o;
}

/**
 * Measures every tagged prop under `root` (a citadel group positioned at its world origin). The base is the lowest
 * real mesh vertex of the prop in citadel-local space (sprites and lamps' glow planes are ignored). The surface is
 * the highest drawn stone or paving top under its footprint. Runs once at build time, before mergeCitadel folds
 * the pieces away.
 */
export function auditGroundProps(root: THREE.Group): GroundPropAudit[] {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const v = new THREE.Vector3();
  const out: GroundPropAudit[] = [];
  root.traverse((o) => {
    const name = o.userData && (o.userData.groundProp as string | undefined);
    if (!name) return;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, minZ = Infinity, maxZ = -Infinity;
    o.traverse((c: any) => {
      if (!c.isMesh || !c.geometry) return;
      const pos = c.geometry.attributes && c.geometry.attributes.position;
      if (!pos || pos.count === 0) return;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(c.matrixWorld).applyMatrix4(inv);
        if (v.x < minX) minX = v.x; if (v.x > maxX) maxX = v.x;
        if (v.y < minY) minY = v.y;
        if (v.z < minZ) minZ = v.z; if (v.z > maxZ) maxZ = v.z;
      }
    });
    if (!isFinite(minY)) return;
    let surface = -Infinity;
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        const top = citadelSurfaceTop(minX + (maxX - minX) * (i / 2), minZ + (maxZ - minZ) * (j / 2));
        if (top > surface) surface = top;
      }
    }
    out.push({ name, x: (minX + maxX) / 2, z: (minZ + maxZ) / 2, base: minY, surface, gap: minY - surface });
  });
  return out;
}
