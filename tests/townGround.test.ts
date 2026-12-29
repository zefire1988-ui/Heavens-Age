// Regression tests for "objects sunk under the stone and paving" in the nine citadels.
// 1. citadelSurfaceTop matches the real drawn stone/paving top (independent downward raycast on the merged meshes):
//    terrace tops, the 1 mm raised paving (court, avenues, plazas, training yard, bailey) and the main stone slab.
// 2. Ground flush audit: every tagged citadel prop (benches, planters, banner poles, stalls, well, waystone,
//    statues, standing lanterns, braziers, training fence (and dummies outside the first citadel), wood props, festival lantern posts and
//    centrepiece) has its real mesh base on the surface under its footprint, in all nine citadels and for every
//    festival event - none sits below the surface.
// 3. Hero and NPC feet stand flush on the same drawn surfaces (within the 1 mm paving lift, never below the stone).
import test from 'node:test';
import assert from 'node:assert/strict';

// Minimal 2D canvas / image stub for the generated hero and fallback maps.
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
import { HeroRig } from '../src/entities/rig';
import { buildCitadel } from '../src/world/citadel';
import { makeHelpers } from '../src/world/buildings';
import { buildCitadelField } from '../src/world/citadelField';
import { seatNpcsOnFloor, NPC_MODEL_FEET_Y, FLOOR_MAX_RISE, FLOOR_MIN_AREA, FLOOR_MIN_NY } from '../src/world/floorField';
import { GROUND_FLUSH_TOL, type GroundPropAudit } from '../src/world/townGround';
import { CONTINENTS, TOWN_PLACES, townWorld } from '../shared/constants';
import { worldHeight } from '../shared/world-data';
import { CITADEL_SPEC, CITADEL_PAVING_TOP, TERRACES, citadelSurfaceTop } from '../shared/citadelSpec';

const WINTER = { id: 'winter', name: 'Winter Holidays', icon: 'x', palette: [0xeaf6ff, 0xffd75a, 0xb83a2a] };

interface Built {
  id: number; t: any; root: THREE.Group; field: ReturnType<typeof buildCitadelField>; ctx: any;
}

function buildCapital(id: number, event: any = null): Built {
  const place = TOWN_PLACES.find((p) => p.continent === id && p.capital)!;
  const pos = townWorld(place.ox, place.oz, place.continent);
  const t = { id: place.id, name: place.name, continent: id, capital: true, x: pos.x, y: place.y, z: pos.z, desc: '' } as any;
  const root = new THREE.Group(); root.position.set(t.x, t.y, t.z);
  const ctx: any = { helpers: makeHelpers(), spin: [], npcs: [], ownedTownId: null, owner: null, event };
  buildCitadel(root, t, CONTINENTS[id], ctx);
  root.updateMatrixWorld(true);
  const field = buildCitadelField({ x: t.x, z: t.z, y: t.y });
  return { id, t, root, field, ctx };
}

const built = Array.from({ length: 9 }, (_, id) => buildCapital(id, WINTER));

function inDecor(root: THREE.Object3D, o: THREE.Object3D): boolean {
  let p: THREE.Object3D | null = o;
  while (p && p !== root) { if (p.userData && p.userData.decor) return true; p = p.parent; }
  return false;
}

/** Independent check: topmost drawn standing surface at local (x, z) (top of the merged citadel meshes, decor
 *  excluded), below the floor-rise band, by a downward THREE.Raycaster. */
function drawnTop(root: THREE.Group, lx: number, lz: number): number | null {
  root.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  root.traverse((o: any) => {
    if (!o.isMesh || !o.geometry || inDecor(root, o)) return;
    const m = Array.isArray(o.material) ? o.material[0] : o.material;
    if (m && m.transparent && (m.opacity ?? 1) < 0.9) return;
    meshes.push(o);
  });
  const x = root.position.x + lx, z = root.position.z + lz;
  const base = worldHeight(x, z);
  const ray = new THREE.Raycaster(new THREE.Vector3(x, base + FLOOR_MAX_RISE + 4, z), new THREE.Vector3(0, -1, 0), 0, FLOOR_MAX_RISE + 8);
  const hits = ray.intersectObjects(meshes, false);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (const h of hits) {
    if (!h.face) continue;
    const n = h.face.normal.clone().transformDirection(h.object.matrixWorld);
    if (Math.abs(n.y) < FLOOR_MIN_NY) continue;
    if (h.point.y > base + FLOOR_MAX_RISE || h.point.y < base - 0.6) continue;
    const geo = (h.object as THREE.Mesh).geometry as THREE.BufferGeometry;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const idx = geo.index;
    const tri = h.faceIndex ?? 0;
    const i0 = idx ? idx.getX(tri * 3) : tri * 3, i1 = idx ? idx.getX(tri * 3 + 1) : tri * 3 + 1, i2 = idx ? idx.getX(tri * 3 + 2) : tri * 3 + 2;
    a.fromBufferAttribute(pos, i0).applyMatrix4(h.object.matrixWorld);
    b.fromBufferAttribute(pos, i1).applyMatrix4(h.object.matrixWorld);
    c.fromBufferAttribute(pos, i2).applyMatrix4(h.object.matrixWorld);
    const area = Math.abs((b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z)) * 0.5;
    if (area < FLOOR_MIN_AREA) continue;
    return h.point.y;
  }
  return null;
}

// ------------------------------------------------------------------ Surface function vs drawn mesh

test('citadelSurfaceTop equals the drawn stone or paving top in all nine citadels', () => {
  const spots: [string, number, number, number][] = [
    ['court paving', 18, 14, CITADEL_PAVING_TOP],
    ['avenue paving', 0, 150, CITADEL_PAVING_TOP],
    ['stone slab', 60, 60, CITADEL_SPEC.floorY],
    ['guild terrace', 95, -145, TERRACES.guild.top],
    ['temple low terrace', -130, -80, TERRACES.templeLow.top],
    ['temple high terrace', -148, -95, TERRACES.templeHigh.top],
    ['training yard pad', 158, -70, CITADEL_PAVING_TOP],
    ['outer bailey pad', 180, 185, CITADEL_PAVING_TOP],
    ['open plaza', 86, 68, CITADEL_PAVING_TOP]
  ];
  for (const { id, t, root } of built) {
    for (const [name, lx, lz, expect] of spots) {
      const fn = citadelSurfaceTop(lx, lz);
      const drawn = drawnTop(root, lx, lz);
      assert.ok(drawn !== null, `citadel ${id} ${name}: drawn surface found`);
      assert.ok(Math.abs(fn - expect) < 1e-9, `citadel ${id} ${name}: surface fn ${fn} vs spec ${expect}`);
      assert.ok(Math.abs(drawn! - (t.y + fn)) < 0.002, `citadel ${id} ${name}: drawn ${(drawn! - t.y).toFixed(4)} vs surface fn ${fn}`);
    }
  }
});

// ------------------------------------------------------------------ Ground flush audit

test('every citadel prop base sits flush on the stone or paving surface, in all nine citadels', () => {
  for (const { id, root } of built) {
    const props = root.userData.groundProps as GroundPropAudit[];
    assert.ok(Array.isArray(props) && props.length >= 60, `citadel ${id}: expected a full prop audit, got ${props?.length}`);
    const kinds = new Set(props.map((p) => p.name));
    // 'training-dummy' is not in the list: the first citadel (Vardfjell) no longer has the round-topped target posts.
    for (const k of ['bench', 'planter', 'banner-pole', 'market-stall', 'well', 'waystone', 'avenue-statue',
      'avenue-lantern', 'brazier', 'training-fence', 'wood-props', 'festival-post', 'festival-centrepiece']) {
      assert.ok(kinds.has(k), `citadel ${id}: prop kind '${k}' missing from the flush audit`);
    }
    let flush = 0;
    for (const p of props) {
      assert.ok(p.gap >= -GROUND_FLUSH_TOL, `citadel ${id} ${p.name} at (${p.x.toFixed(2)}, ${p.z.toFixed(2)}): base ${p.base.toFixed(3)} is ${(-p.gap * 1000).toFixed(1)} mm below the surface ${p.surface.toFixed(3)}`);
      assert.ok(p.gap <= 0.01, `citadel ${id} ${p.name} at (${p.x.toFixed(2)}, ${p.z.toFixed(2)}): base sits ${(p.gap * 1000).toFixed(1)} mm above the surface`);
      if (Math.abs(p.gap) <= 0.002) flush++;
    }
    assert.ok(flush >= props.length - 1, `citadel ${id}: only ${flush}/${props.length} props flush`);
  }
});

test('festival decor sits on the surface for every event, and a citadel with no event still passes the audit', () => {
  const events: any[] = [null, WINTER,
    { id: 'halloween', name: 'Harvest Night', icon: 'x', palette: [0xff7a22, 0x2a2230, 0xffd27a] },
    { id: 'valentine', name: 'Hearts Day', icon: 'x', palette: [0xff5a7a, 0xffd27a, 0xffffff] },
    { id: 'summer', name: 'Summer Fair', icon: 'x', palette: [0xffd27a, 0x6fd8ff, 0x8fe0ff] },
    { id: 'harvest', name: 'Harvest Fair', icon: 'x', palette: [0xffc23a, 0x8a5a2a, 0xffffff] }];
  for (const ev of events) {
    const { root } = buildCapital(0, ev);
    const props = root.userData.groundProps as GroundPropAudit[];
    assert.ok(props.length >= 55, `event ${ev ? ev.id : 'none'}: only ${props.length} props audited`);
    const kinds = new Set(props.map((p) => p.name));
    assert.equal(kinds.has('festival-post'), !!ev, `event ${ev ? ev.id : 'none'}: festival posts presence`);
    assert.equal(kinds.has('festival-centrepiece'), !!ev, `event ${ev ? ev.id : 'none'}: centrepiece presence`);
    for (const p of props) {
      assert.ok(p.gap >= -GROUND_FLUSH_TOL, `event ${ev ? ev.id : 'none'} ${p.name}: base ${p.base.toFixed(3)} is below the surface ${p.surface.toFixed(3)}`);
      assert.ok(p.gap <= 0.01, `event ${ev ? ev.id : 'none'} ${p.name}: base sits ${(p.gap * 1000).toFixed(1)} mm above the surface`);
    }
  }
});

// ------------------------------------------------------------------ Hero and NPC feet on the same surfaces

test('hero feet and NPC feet stand flush on the drawn stone and paving in all nine citadels', () => {
  const rig = new HeroRig('mercenary', 0, null, { detail: 'high' });
  const v = new THREE.Vector3();
  const heroSpots: [number, number][] = [[18, 14], [0, 150], [95, -145]];
  for (const { id, root, field, ctx } of built) {
    // NPC feet: seated on the drawn interior floor (0.05 m role-room slab) by the floor field.
    seatNpcsOnFloor(ctx.npcs, [field], () => 0);
    root.updateMatrixWorld(true);
    for (const n of ctx.npcs as any[]) {
      const drawn = drawnTop(root, n.x - root.position.x, n.z - root.position.z);
      assert.ok(drawn !== null, `citadel ${id} ${n.id}: drawn surface under NPC`);
      const feet = root.position.y + n.group.position.y - NPC_MODEL_FEET_Y;
      assert.ok(feet >= drawn! - 0.002, `citadel ${id} ${n.id}: NPC feet sink ${((drawn! - feet) * 1000).toFixed(1)} mm into the floor`);
      assert.ok(Math.abs(feet - drawn!) <= 0.002, `citadel ${id} ${n.id}: NPC feet at ${feet.toFixed(4)} vs drawn ${drawn!.toFixed(4)}`);
    }
    // Hero floor height: the analytic field equals the drawn stone/paving top within the 1 mm paving lift.
    for (const [lx, lz] of heroSpots) {
      const drawn = drawnTop(root, lx, lz);
      assert.ok(drawn !== null, `citadel ${id}: drawn surface at (${lx}, ${lz})`);
      const s = field.sample(root.position.x + lx, root.position.z + lz);
      assert.ok(s.height >= drawn! - 0.002, `citadel ${id} (${lx}, ${lz}): hero floor sinks ${((drawn! - s.height) * 1000).toFixed(1)} mm into the surface`);
      assert.ok(Math.abs(s.height - drawn!) <= 0.002, `citadel ${id} (${lx}, ${lz}): hero floor ${(s.height - root.position.y).toFixed(4)} vs drawn ${(drawn! - root.position.y).toFixed(4)}`);
    }
  }
  // Hero boot soles on the drawn surfaces (court paving, avenue paving, terrace top) in the first citadel.
  const { root } = built[0];
  for (const [lx, lz] of heroSpots) {
    const drawn = drawnTop(root, lx, lz);
    assert.ok(drawn !== null);
    const x = root.position.x + lx, z = root.position.z + lz;
    const rootY = built[0].field.sample(x, z).height;
    let low = Infinity, high = -Infinity;
    for (let i = 0; i < 45; i++) {
      rig.root.position.set(x, rootY, z);
      rig.root.rotation.set(0, 0.4, 0);
      rig.update(1 / 60, i / 60, { state: 'idle', move: 0, attack: -1, cast: -1 });
      rig.root.updateMatrixWorld(true);
      let min = Infinity;
      for (const leg of [rig.legL, rig.legR]) leg.traverse((o: any) => {
        if (!o.isMesh || !o.geometry || !o.geometry.attributes || !o.geometry.attributes.position) return;
        const p = o.geometry.attributes.position;
        for (let k = 0; k < p.count; k++) { v.fromBufferAttribute(p, k).applyMatrix4(o.matrixWorld); if (v.y < min) min = v.y; }
      });
      low = Math.min(low, min - drawn!); high = Math.max(high, min - drawn!);
    }
    assert.ok(low >= -0.003, `hero sole sinks ${(-low * 1000).toFixed(1)} mm into the drawn surface at (${lx}, ${lz})`);
    assert.ok(high <= 0.003, `hero sole hovers ${(high * 1000).toFixed(1)} mm above the drawn surface at (${lx}, ${lz})`);
  }
});
