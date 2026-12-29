// Walk-surface tests for the capital citadels: the analytic floor field must match the drawn stone every place the
// hero can walk, especially the gate aprons and outer steps (14 m and 10 m wide, while the passage is 8 m wide), the
// curtain-wall base course, the gatehouse and corner tower plinths and the terrace back-edge parapets. The drawn
// top surface is measured from the real citadel meshes; the field is the same one the game walks on. Also checks the
// no-cache headers for index.html and the inline version guard in index.html.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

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
  createElementNS: () => ({ style: {}, addEventListener: () => {} })
};

import * as THREE from 'three';
import { buildCitadel } from '../src/world/citadel';
import { makeHelpers } from '../src/world/buildings';
import { CONTINENTS, TOWN_PLACES, townWorld } from '../shared/constants';
import { CITADEL_SPEC, TERRACES } from '../shared/citadelSpec';
import { buildCitadelField, CitadelFloorField } from '../src/world/citadelField';
import { groundHeight } from '../shared/world-data';
import { stepOnFloor, applyFloorSurface, CLIMB_LIMIT, STEP_LIMIT, type FloorMoveResult, type FallState, type FloorSample } from '../src/world/floorField';

const F = CITADEL_SPEC.floorY;
const DIRS = [
  { id: 'south', dx: 0, dz: 1, lx: 1, lz: 0 },
  { id: 'north', dx: 0, dz: -1, lx: 1, lz: 0 },
  { id: 'east', dx: 1, dz: 0, lx: 0, lz: 1 },
  { id: 'west', dx: -1, dz: 0, lx: 0, lz: 1 }
] as const;

interface UpTri { ax: number; ay: number; az: number; bx: number; by: number; bz: number; cx: number; cy: number; cz: number; minx: number; maxx: number; minz: number; maxz: number; }
interface Built { field: CitadelFloorField; tris: UpTri[]; t: { x: number; y: number; z: number } }

/** Builds capital citadel `cid` and collects its upward-facing drawn triangles in citadel-local space. */
function buildOne(cid: number): Built {
  const place = TOWN_PLACES.filter((p) => p.capital)[cid];
  const pos = townWorld(place.ox, place.oz, place.continent);
  const t = { id: place.id, name: place.name, continent: cid, capital: true, x: pos.x, y: place.y, z: pos.z, desc: '' } as any;
  const root = new THREE.Group();
  root.position.set(t.x, t.y, t.z);
  const ctx: any = { helpers: makeHelpers(), spin: [], npcs: [], ownedTownId: null, owner: null, event: null, conifer: () => {} };
  buildCitadel(root, t, CONTINENTS[cid], ctx);
  root.updateMatrixWorld(true);
  const origin = new THREE.Vector3(t.x, t.y, t.z);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), nrm = new THREE.Vector3();
  const inDecor = (o: THREE.Object3D): boolean => { let p: THREE.Object3D | null = o; while (p && p !== root) { if (p.userData && p.userData.decor) return true; p = p.parent; } return false; };
  const tris: UpTri[] = [];
  root.traverse((o: any) => {
    if (!o.isMesh || !o.geometry) return;
    if (o.userData && o.userData.noFloor) return;
    if (inDecor(o)) return;
    const mat = Array.isArray(o.material) ? o.material[0] : o.material;
    if (mat && mat.transparent && (mat.opacity ?? 1) < 0.9) return;
    const geo = o.geometry as THREE.BufferGeometry;
    const p = geo.attributes.position;
    if (!p || p.count < 3) return;
    const idx = geo.index;
    const n = idx ? Math.floor(idx.count / 3) : Math.floor(p.count / 3);
    const m = o.matrixWorld;
    for (let i = 0; i < n; i++) {
      const i0 = idx ? idx.getX(i * 3) : i * 3, i1 = idx ? idx.getX(i * 3 + 1) : i * 3 + 1, i2 = idx ? idx.getX(i * 3 + 2) : i * 3 + 2;
      a.fromBufferAttribute(p, i0).applyMatrix4(m).sub(origin);
      b.fromBufferAttribute(p, i1).applyMatrix4(m).sub(origin);
      c.fromBufferAttribute(p, i2).applyMatrix4(m).sub(origin);
      if (Math.max(a.y, b.y, c.y) < -1.5 || Math.min(a.y, b.y, c.y) > 5.5) continue;
      e1.subVectors(b, a); e2.subVectors(c, a); nrm.crossVectors(e1, e2);
      const len = nrm.length();
      if (len < 1e-9 || Math.abs(nrm.y) / len < 0.6) continue;
      const minx = Math.min(a.x, b.x, c.x), maxx = Math.max(a.x, b.x, c.x);
      const minz = Math.min(a.z, b.z, c.z), maxz = Math.max(a.z, b.z, c.z);
      if (maxx < -270 || minx > 270 || maxz < -270 || minz > 270) continue;
      tris.push({ ax: a.x, ay: a.y, az: a.z, bx: b.x, by: b.y, bz: b.z, cx: c.x, cy: c.y, cz: c.z, minx, maxx, minz, maxz });
    }
  });
  const field = buildCitadelField({ x: t.x, y: t.y, z: t.z });
  return { field, tris, t };
}

/** Top drawn surface at local (x, z), or null when no drawn upward face covers it. */
function drawnTop(b: Built, x: number, z: number, maxY = Infinity): number | null {
  let top: number | null = null;
  for (const tr of b.tris) {
    if (x < tr.minx || x > tr.maxx || z < tr.minz || z > tr.maxz) continue;
    const area2 = (tr.bx - tr.ax) * (tr.cz - tr.az) - (tr.cx - tr.ax) * (tr.bz - tr.az);
    if (Math.abs(area2) < 1e-9) continue;
    const inv = 1 / area2;
    const w1 = ((x - tr.ax) * (tr.cz - tr.az) - (tr.cx - tr.ax) * (z - tr.az)) * inv;
    const w2 = ((tr.bx - tr.ax) * (z - tr.az) - (x - tr.ax) * (tr.bz - tr.az)) * inv;
    const w0 = 1 - w1 - w2;
    if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
    const y = w0 * tr.ay + w1 * tr.by + w2 * tr.cy;
    if (y > maxY) continue;
    if (top === null || y > top) top = y;
  }
  return top;
}

const built = TOWN_PLACES.filter((p) => p.capital).map((_, i) => buildOne(i));

test('gate aprons (14 m wide) and outer steps (10 m wide) match the drawn stone on all four gates of all nine citadels', () => {
  const s: FloorSample = { height: 0, standable: true };
  for (let cid = 0; cid < built.length; cid++) {
    const b = built[cid];
    for (const d of DIRS) {
      const at = (t: number, r: number) => ({ x: d.lx * t + d.dx * r, z: d.lz * t + d.dz * r });
      // Apron flank: 4.0 m < |lateral| <= 7 m, past the outer wall face (some flank cells sit under the south
      // gatehouse tower plinths and are solid by design, so only standable cells are compared).
      for (const t of [4.5, 5.5, 6.5]) {
        for (const r of [250.8, 252, 254, 256, 258, 259.5]) {
          const p0 = at(t, r);
          b.field.sample(b.t.x + p0.x, b.t.z + p0.z, s);
          if (!s.standable) continue;
          const top = drawnTop(b, p0.x, p0.z, s.height - b.t.y + 2); // ignore overhead arches
          assert.ok(top !== null, `cid ${cid} ${d.id} apron flank (${p0.x.toFixed(1)}, ${p0.z.toFixed(1)}) has drawn stone`);
          assert.ok(Math.abs(s.height - (b.t.y + top)) < 0.06, `cid ${cid} ${d.id} apron flank (${p0.x.toFixed(1)}, ${p0.z.toFixed(1)}): field ${(s.height - b.t.y).toFixed(2)} vs drawn ${top.toFixed(2)}`);
        }
      }
      // Step flank: 4.0 m < |lateral| <= 5 m, on each of the four drawn steps.
      for (const t of [4.3]) { // the outer 0.7 m strip carries gate-frame pedestals on Sunspire, Elderwood and Qasr Aman (prop bases)

        for (const r of [260.4, 261.2, 262.0]) { // the three drawn steps above the terrain; the fourth step is flush with the terrain

          const p0 = at(t, r);
          b.field.sample(b.t.x + p0.x, b.t.z + p0.z, s);
          if (!s.standable) continue;
          const top = drawnTop(b, p0.x, p0.z, s.height - b.t.y + 2); // ignore overhead arches
          assert.ok(top !== null, `cid ${cid} ${d.id} step flank (${p0.x.toFixed(1)}, ${p0.z.toFixed(1)}) has drawn stone`);
          assert.ok(Math.abs(s.height - (b.t.y + top)) < 0.06, `cid ${cid} ${d.id} step flank (${p0.x.toFixed(1)}, ${p0.z.toFixed(1)}): field ${(s.height - b.t.y).toFixed(2)} vs drawn ${top.toFixed(2)}`);
        }
      }
    }
  }
});

test('walk field blocks the drawn wall base, tower plinths and terrace parapets instead of sinking into them', () => {
  const s: FloorSample = { height: 0, standable: true };
  for (let cid = 0; cid < built.length; cid++) {
    const b = built[cid];
    const st = (x: number, z: number) => b.field.sample(b.t.x + x, b.t.z + z, s);
    // Curtain-wall base course (1.1 m thicker than the wall body) is solid on the inside face; the floor just inside it matches the drawn paving.
    for (const [x, z] of [[60, 243.95], [60, 250.4], [243.95, 60], [250.4, 60], [-60, -243.95], [-250.4, -60]]) {
      st(x, z);
      assert.equal(s.standable, false, `cid ${cid}: wall base at (${x}, ${z}) blocks`);
    }
    for (const [x, z] of [[60, 243.5], [243.5, 60], [-60, -243.5]]) {
      st(x, z);
      assert.ok(s.standable && Math.abs(s.height - (b.t.y + F)) < 0.02, `cid ${cid}: floor just inside the wall base at (${x}, ${z})`);
      const top = drawnTop(b, x, z);
      assert.ok(top !== null && Math.abs(s.height - (b.t.y + top)) < 0.06, `cid ${cid}: drawn paving inside the wall base at (${x}, ${z})`);
    }
    // Inner corner: the corner-tower plinth overlaps the walkable square.
    for (const [x, z] of [[243.2, 243.2], [246, 246], [-243.2, -243.2], [-246, -246]]) {
      st(x, z);
      assert.equal(s.standable, false, `cid ${cid}: corner tower plinth at (${x}, ${z}) blocks`);
    }
    // Outer corner plinth beside the wall.
    for (const [x, z] of [[251, 251], [-251, -251], [251, -251]]) {
      st(x, z);
      assert.equal(s.standable, false, `cid ${cid}: outer corner plinth at (${x}, ${z}) blocks`);
    }
    // South gatehouse towers: their plinths reach inside the wall and onto the apron flank.
    for (const [x, z] of [[11.5, 249], [-11.5, 249]]) {
      st(x, z);
      assert.equal(s.standable, false, `cid ${cid}: south gatehouse tower at (${x}, ${z}) blocks`);
      const top = drawnTop(b, x, z);
      assert.ok(top !== null && top > F + 0.5, `cid ${cid}: drawn tower plinth stands above the floor at (${x}, ${z})`);
    }
    for (const [x, z] of [[8.75, 250.75], [-8.75, 250.75]]) {
      st(x, z);
      assert.equal(s.standable, false, `cid ${cid}: south gatehouse tower plinth beside the apron at (${x}, ${z}) blocks`);
    }
    // Terrace back-edge parapets and edge trim are drawn stone above the terrace top.
    for (const T of [TERRACES.guild, TERRACES.templeLow, TERRACES.templeHigh]) {
      for (const x of [T.x0 + 1, T.x1 - 1]) {
        if (Math.abs(x - T.stair.center) < T.stair.width / 2 + 0.5) continue;
        st(x, T.z1 - 0.2);
        assert.equal(s.standable, false, `cid ${cid}: terrace parapet at (${x.toFixed(1)}, ${T.z1 - 0.2}) blocks`);
        const top = drawnTop(b, x, T.z1 - 0.2);
        assert.ok(top !== null && top > T.top + 0.02, `cid ${cid}: drawn terrace parapet stands above the terrace at (${x.toFixed(1)}, ${T.z1 - 0.2})`);
      }
    }
  }
});

test('walking over a gate apron flank and its steps keeps the feet on the drawn stone every frame', () => {
  for (const cid of [0, 7]) {
    const b = built[cid];
    const s: FloorSample = { height: 0, standable: true };
    const walk = (d: typeof DIRS[number], lat: number, r0: number, r1: number, label: string) => {
      let p = { x: b.t.x + d.lx * lat + d.dx * r0, z: b.t.z + d.lz * lat + d.dz * r0 };
      let y = b.field.sample(p.x, p.z, s).height;
      const res: FloorMoveResult = { x: 0, z: 0, blocked: false, hasSample: false, height: 0, standable: true, reads: 0 };
      const fall: FallState = { vy: 0, grounded: true };
      let blocked = 0, bad = 0, maxBad = 0;
      for (const outward of [true, false]) {
        const start = outward ? r0 : r1, end = outward ? r1 : r0;
        const sgn = outward ? 1 : -1;
        for (let frames = 0; frames < 400; frames++) {
          const r = (p.x - b.t.x) * d.dx + (p.z - b.t.z) * d.dz;
          if (outward ? r >= end : r <= end) break;
          const nx = p.x + d.dx * sgn * 8.6 / 60, nz = p.z + d.dz * sgn * 8.6 / 60;
          stepOnFloor(b.field, p.x, p.z, nx, nz, y, res, CLIMB_LIMIT);
          if (res.blocked) blocked++;
          p = { x: res.x, z: res.z };
          if (res.hasSample) { s.height = res.height; s.standable = res.standable; } else b.field.sample(p.x, p.z, s);
          y = applyFloorSurface(s, y, 1 / 60, fall, STEP_LIMIT, CLIMB_LIMIT);
          const top = drawnTop(b, p.x - b.t.x, p.z - b.t.z);
          // Past the last drawn step (r > 262.4) there is no drawn stone; the field height there is the terrain.
          const want = top === null ? groundHeight(p.x, p.z) : b.t.y + top;
          const gap = Math.abs(y - want);
          if (gap > 0.02 || !fall.grounded) { bad++; maxBad = Math.max(maxBad, gap); }
        }
      }
      assert.equal(blocked, 0, `cid ${cid} ${d.id} ${label}: no blocked move`);
      assert.equal(bad, 0, `cid ${cid} ${d.id} ${label}: feet stay on the drawn stone (${bad} bad frames, max gap ${maxBad.toFixed(2)} m)`);
    };
    for (const d of DIRS) {
      if (d.id === 'south') continue; // the south apron flank ends under the gatehouse tower plinths
      walk(d, 4.6, 250.8, 264.4, 'apron flank and 10 m steps');
      walk(d, 6.2, 250.8, 259.8, '14 m apron flank');
    }
  }
});

test('index.html is served without cache and carries an inline version guard that reloads a stale bundle', () => {
  const server = readFileSync(new URL('../server/index.ts', import.meta.url), 'utf8');
  assert.ok(/Cache-Control': 'no-store, max-age=0'/.test(server) && /'Pragma': 'no-cache'/.test(server) && /'Expires': '0'/.test(server), 'index.html is sent with no-store headers');
  assert.ok(/public, max-age=31536000, immutable/.test(server), 'hashed assets stay immutable');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(/update-banner/.test(html) && /New version/.test(html), 'a small New version button for players in the world');
  assert.ok(/location\.reload\(\)/.test(html) && /location\.pathname, \{ cache: 'no-store'/.test(html), 'guard fetches the page with no cache and reloads');
  assert.ok(/visibilitychange/.test(html) && /setInterval\(check, 60000\)/.test(html) && /'focus', check/.test(html), 'guard checks on visibility, focus and every minute');
  assert.ok(/\.sf-screen/.test(html), 'guard reloads by itself while a start menu screen is showing');
  assert.ok(/<script type="module" src="\/src\/main\.ts"><\/script>/.test(html), 'module entry stays');
});
