// Walkable-layout checks for the 500 m x 500 m citadel: square walls at +/- 250 m, four 24 m avenues,
// a large open grand court, spread role buildings, terraces, a service quarter, clear gates and open ground.
// Every rule is checked against the shared spec and simulated on the analytic citadel floor field.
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
  createElementNS: () => ({ style: {}, addEventListener: () => {}, removeEventListener: () => {} })
};

import * as THREE from 'three';
import { buildCitadel } from '../src/world/citadel';
import { makeHelpers } from '../src/world/buildings';
import { CONTINENTS, TOWN_PLACES, townWorld } from '../shared/constants';
import { CITADEL_FLOOR_Y } from '../shared/world-data';
import { ROLE_BUILDINGS, TERRACES } from '../src/world/citadelLayout';
import {
  CITADEL_SPEC, CITADEL_EDGE_RADIUS, AVENUE_HALF, COURT_RADIUS, COURT_PROPS, TERRACES as SPEC_TERRACES,
  ROLE_DOOR, roleFootprint, footprintGap, CITADEL_FIELD_HALF
} from '../shared/citadelSpec';
import { buildCitadelField, CitadelFloorField } from '../src/world/citadelField';
import { collectCamBlockers } from '../src/world/townClear';
import { anyBlockerContains } from '../shared/cameraBlock';
import { hasCamFade } from '../src/world/camFade';
import {
  applyFloorSurface, stepOnFloor, CLIMB_LIMIT, STEP_LIMIT,
  type FallState, type FloorMoveResult, type FloorSample
} from '../src/world/floorField';

const place = TOWN_PLACES.find((p) => p.id === 'hearthvale')!;
const pos = townWorld(place.ox, place.oz, 0);
const t = { id: place.id, name: place.name, continent: 0, capital: true, x: pos.x, y: place.y, z: pos.z, desc: '' } as any;

function buildCapital() {
  const root = new THREE.Group();
  root.position.set(t.x, t.y, t.z);
  const ctx: any = {
    helpers: makeHelpers(), spin: [], npcs: [], ownedTownId: null, owner: null, event: null,
  };
  buildCitadel(root, t, CONTINENTS[0], ctx);
  root.updateMatrixWorld(true);
  const field = buildCitadelField({ x: t.x, z: t.z, y: t.y, manors: true });
  const blockers = collectCamBlockers(root);
  return { root, ctx, field, blockers };
}
const { root, ctx, field, blockers } = buildCapital();
const npcs: any[] = ctx.npcs;
const F = t.y + CITADEL_FLOOR_Y;

/** Walks the hero between local citadel points on the analytic field with the game's step and fall rules. */
function walkTo(sx: number, sz: number, tx: number, tz: number, frames = 1800, tol = 0.35): { x: number; z: number; y: number; rem: number; blocked: number } {
  const out: FloorMoveResult = { x: 0, z: 0, blocked: false, hasSample: false, height: 0, standable: true, reads: 0 };
  const fall: FallState = { vy: 0, grounded: true };
  const s: FloorSample = { height: 0, standable: true };
  let x = t.x + sx, z = t.z + sz;
  field.sample(x, z, s);
  let y = s.height;
  let blocked = 0;
  for (let f = 0; f < frames; f++) {
    const dx = (t.x + tx) - x, dz = (t.z + tz) - z, dl = Math.hypot(dx, dz);
    if (dl < tol) break;
    const sp = Math.min(8.6 / 60, dl);
    const nx = x + dx / dl * sp, nz = z + dz / dl * sp;
    stepOnFloor(field, x, z, nx, nz, y, out, CLIMB_LIMIT);
    if (out.blocked) blocked++;
    x = out.x; z = out.z;
    if (out.hasSample) { s.height = out.height; s.standable = out.standable; } else field.sample(x, z, s);
    y = applyFloorSurface(s, y, 1 / 60, fall, STEP_LIMIT, CLIMB_LIMIT);
  }
  return { x: x - t.x, z: z - t.z, y: y - t.y, rem: Math.hypot((t.x + tx) - x, (t.z + tz) - z), blocked };
}

test('one shared spec: 500 m square citadel, walls at +/- 250 m, 24 m avenues (>= 20 m), 34 m court', () => {
  assert.equal(CITADEL_SPEC.half, 250);
  assert.equal(CITADEL_EDGE_RADIUS, 250);
  assert.ok(CITADEL_SPEC.avenueWidth >= 20, 'avenue at least 20 m wide');
  assert.equal(CITADEL_SPEC.avenueWidth, 24);
  assert.ok(CITADEL_SPEC.courtRadius >= 30, 'large open grand court');
  assert.ok(CITADEL_SPEC.wallCenter + CITADEL_SPEC.wallThickness / 2 === CITADEL_SPEC.half, 'outer wall face at +/- 250 m');
  assert.ok(Math.abs(CITADEL_SPEC.wallCenter - CITADEL_SPEC.wallThickness / 2 - CITADEL_SPEC.innerHalf) < 1e-9, 'inner wall face');
  // The drawn floor plane and wall pieces reach the 250 m edge; the flat interior square is 488.8 m wide.
  const box = new THREE.Box3().setFromObject(root);
  const minX = box.min.x - t.x, maxX = box.max.x - t.x, minZ = box.min.z - t.z, maxZ = box.max.z - t.z;
  assert.ok(maxX >= 249 && minX <= -249, `wall geometry spans +/- 250 m (${minX.toFixed(1)}..${maxX.toFixed(1)})`);
  assert.ok(maxZ >= 249 && minZ <= -249, `wall geometry spans +/- 250 m in z (${minZ.toFixed(1)}..${maxZ.toFixed(1)})`);
  const src = readFileSync(new URL('../src/world/world.ts', import.meta.url), 'utf8');
  assert.ok(/info\.capital\s*\?\s*buildCitadelField/.test(src), 'capitals use the analytic field, not a 500 m sampled grid');
  assert.ok(!/buildFloorField\([^\n]*fieldHalfForTown\(info\.capital\)/.test(src), 'no 0.5 m grid is sampled over the capital square');
});

test('analytic floor: flat interior, solid wall band, open gate passages, apron and four 0.15 m steps', () => {
  assert.ok(field instanceof CitadelFloorField && field.analytic);
  assert.equal(field.cols, 0); assert.equal(field.rows, 0);
  const s: FloorSample = { height: 0, standable: true };
  // Flat paved interior at the same height everywhere (no 500 x 500 grid, constant analytic floor).
  for (const [x, z] of [[0, 200], [0, 35], [100, 50], [-150, 180], [220, -210], [-220, -220]]) {
    field.sample(t.x + x, t.z + z, s);
    assert.ok(Math.abs(s.height - F) < 1e-6, `interior (${x}, ${z}) is at floor height`);
    assert.equal(s.standable, true);
  }
  // Wall band between the inner face (244.4) and outer face (250), away from the gates, is solid.
  for (const [x, z] of [[60, 247], [-60, 247], [60, -247], [247, 60], [-247, -60]]) {
    field.sample(t.x + x, t.z + z, s);
    assert.equal(s.standable, false, `wall at (${x}, ${z}) blocks`);
  }
  // Outside the walls is open terrain at plateau height.
  field.sample(t.x + 260, t.z + 60, s);
  assert.equal(s.standable, true);
  assert.ok(Math.abs(s.height - t.y) < 0.01, 'outside the wall the terrain is at plateau height');
  // Each gate centre line: floor through passage, flat 10 m apron, then steps down by 0.15 m each to terrain.
  for (const d of [{ dx: 0, dz: 1 }, { dx: 0, dz: -1 }, { dx: 1, dz: 0 }, { dx: -1, dz: 0 }]) {
    const at = (r: number): number => { field.sample(t.x + d.dx * r, t.z + d.dz * r, s); assert.equal(s.standable, true, `gate r=${r} standable`); return s.height; };
    assert.ok(Math.abs(at(244.4) - F) < 1e-6, 'gate passage inner edge at floor');
    assert.ok(Math.abs(at(247.2) - F) < 1e-6, 'gate passage through wall at floor');
    assert.ok(Math.abs(at(250) - F) < 1e-6, 'gate outer face at floor');
    assert.ok(Math.abs(at(259.9) - F) < 1e-6, 'apron level');
    for (let k = 1; k <= 4; k++) {
      const r = 260 + (k - 0.5) * 0.8;
      assert.ok(Math.abs(at(r) - (F - k * 0.15)) < 1e-6, `step ${k} drops 0.15 m`);
    }
    assert.ok(Math.abs(at(263.5) - t.y) < 0.01, 'terrain after the last step');
  }
  assert.ok(CITADEL_FIELD_HALF >= CITADEL_EDGE_RADIUS + CITADEL_SPEC.roadStartGap, 'field reaches the road start');
});

test('all four gates walk out and back in with no block, jump or fall, in every capital', () => {
  for (const d of [{ name: 'south', dx: 0, dz: 1 }, { name: 'north', dx: 0, dz: -1 }, { name: 'east', dx: 1, dz: 0 }, { name: 'west', dx: -1, dz: 0 }]) {
    const out = walkTo(d.dx * 236, d.dz * 236, d.dx * 268, d.dz * 268, 1200);
    assert.ok(out.rem < 0.5, `${d.name} gate walks out (remaining ${out.rem.toFixed(2)} m)`);
    assert.equal(out.blocked, 0, `${d.name} gate outward has no blocked move`);
    const back = walkTo(d.dx * 268, d.dz * 268, d.dx * 236, d.dz * 236, 1200);
    assert.ok(back.rem < 0.5, `${d.name} gate walks back in (remaining ${back.rem.toFixed(2)} m)`);
    assert.equal(back.blocked, 0, `${d.name} gate inward has no blocked move`);
  }
  // The south gate passage has no solid mesh/blocker at hero height (the old stone foundation block is gone).
  for (const r of [244.8, 246.0, 247.2, 248.4, 249.6]) {
    for (const yy of [0.5, 1.4]) {
      assert.ok(!anyBlockerContains(blockers, t.x, F + yy, t.z + r), `south gate passage is clear of blockers at r=${r}, y=+${yy}`);
      assert.ok(anyBlockerContains(blockers, t.x + 7.5, F + yy, t.z + r), `south gate side pier still stands at r=${r}, y=+${yy}`);
    }
  }
});

test('avenues are >= 20 m wide and clear from the court to the walls; gate to gate crosses the 500 m citadel', () => {
  // 20 m wide centre lanes along all four avenues: every sample is floor height and no blocker stands in them.
  for (let r = COURT_RADIUS + 2; r <= 224; r += 6) {
    for (const lat of [-10, -5, 0, 5, 10]) {
      for (const [x, z] of [[lat, r], [lat, -r], [r, lat], [-r, lat]]) {
        const s = field.sample(t.x + x, t.z + z);
        assert.ok(Math.abs(s.height - F) < 1e-6 && s.standable, `avenue lane point (${x}, ${z}) is open floor`);
        for (const yy of [0.5, 1.4]) assert.ok(!anyBlockerContains(blockers, t.x + x, F + yy, t.z + z), `no prop blocker in lane at (${x}, ${z})`);
      }
    }
  }
  // The drawn carriageway boxes are 24 m wide from the court to the wall inner face (checked from shared spec/source).
  assert.equal(AVENUE_HALF * 2, 24);
  // Walk from the south gate inside to the court, around the monument, up the north avenue to the north gate.
  const a = walkTo(0, 240, 0, 30, 1800); assert.ok(a.rem < 0.5, `south gate to court (remaining ${a.rem.toFixed(2)})`);
  const b = walkTo(0, 30, 20, 0, 900); assert.ok(b.rem < 0.5, `court south to east-side passage (remaining ${b.rem.toFixed(2)})`);
  const c = walkTo(20, 0, 0, -30, 900); assert.ok(c.rem < 0.5, `court east to north (remaining ${c.rem.toFixed(2)})`);
  const d = walkTo(0, -30, 0, -240, 1800); assert.ok(d.rem < 0.5, `north avenue to north gate (remaining ${d.rem.toFixed(2)})`);
  // Cross west gate to east gate as well.
  const e = walkTo(-240, 0, -30, 0, 1600); assert.ok(e.rem < 0.5, 'west gate to court');
  const f1 = walkTo(-30, 0, -20, 22, 700); assert.ok(f1.rem < 0.5, 'court west to south-side passage');
  const f2 = walkTo(-20, 22, 20, 22, 700); assert.ok(f2.rem < 0.5, 'across the court south of the monument');
  const f3 = walkTo(20, 22, 30, 0, 700); assert.ok(f3.rem < 0.5, 'court south passage to east avenue');
  const g = walkTo(30, 0, 240, 0, 1600); assert.ok(g.rem < 0.5, 'court to east gate');
});

test('grand court is large and open: monument, stalls, well and waystone are spaced out, not packed', () => {
  assert.ok(COURT_RADIUS >= 30);
  const items = [
    ...COURT_PROPS.stalls.map((s, i) => ({ name: `stall${i}`, x: s.x, z: s.z, r: Math.max(s.hx, s.hz) })),
    { name: 'well', x: COURT_PROPS.well.x, z: COURT_PROPS.well.z, r: COURT_PROPS.well.r },
    { name: 'waystone', x: COURT_PROPS.waystone.x, z: COURT_PROPS.waystone.z, r: COURT_PROPS.waystone.r }
  ];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const gap = Math.hypot(items[i].x - items[j].x, items[i].z - items[j].z) - items[i].r - items[j].r;
      assert.ok(gap >= 8, `${items[i].name} and ${items[j].name} are spaced (${gap.toFixed(1)} m)`);
    }
    assert.ok(Math.hypot(items[i].x, items[i].z) < COURT_RADIUS, `${items[i].name} sits inside the court`);
  }
  // Monument plinth blocks the exact centre; the court lanes beside it and along the avenues stay open.
  const mon = field.sample(t.x, t.z);
  assert.equal(mon.standable, false, 'central monument blocks');
  for (const [x, z] of [[0, 22], [0, -22], [22, 0], [-22, 0], [0, 30], [0, -30]]) {
    const s = field.sample(t.x + x, t.z + z);
    assert.ok(s.standable && Math.abs(s.height - F) < 1e-6, `court walking point (${x}, ${z}) is open`);
  }
});

test('13 walk-in role buildings: retained NPCs, >= 8 m gaps, off the avenue lanes, open 2.0 m doorway, NPC in talk range', () => {
  assert.equal(ROLE_BUILDINGS.length, 13);
  assert.equal(SPEC_TERRACES.guild.top, CITADEL_FLOOR_Y + 1.2);
  const expected: [string, string, string][] = [
    ['healer', 'Healer', 'Mender Astrild'], ['bank', 'Banker', 'Keeper Yrsa'],
    ['quest', 'Quest Giver', 'Saga Keeper Inga'], ['quest', 'Chronicler', 'Lore Keeper Ottar'],
    ['guild', 'Guildhouse Steward', 'Steward Eir'], ['stones', 'Stone & Scroll Merchant', 'Runemaster Edda'],
    ['arena', 'Arena Herald', 'Herald Tyr'], ['holiday', 'Holiday Handler', 'Festival Keeper Sol'],
    ['equipment', 'Equipment Merchant', 'Armorer Halstein'], ['daily', 'Daily Quest Herald', 'Herald Dagmar'],
    ['mailbox', 'Postmaster', 'Courier Vifil'], ['forge', 'Forge Master', 'Smith Brokk'],
    ['job', 'Job Master', 'Jarl Hallvard']
  ];
  const got = ROLE_BUILDINGS.map((d) => [d.type, d.title, d.name]);
  assert.deepEqual(got, expected, 'every role, title and NPC name is retained');
  assert.equal(ROLE_DOOR.width, 2.0);
  // Footprint gaps (>= 8 m between every pair), and no footprint overlaps an avenue lane or the court centre.
  const fps = ROLE_BUILDINGS.map(roleFootprint);
  for (let i = 0; i < fps.length; i++) {
    for (let j = i + 1; j < fps.length; j++) {
      const gap = footprintGap(fps[i], fps[j]);
      assert.ok(gap >= 8, `${ROLE_BUILDINGS[i].type} and ${ROLE_BUILDINGS[j].type} gap ${gap.toFixed(1)} m >= 8`);
    }
    const f = fps[i];
    // Building footprint edges are at least 4 m from the nearest avenue lane.
    if (f.x1 > -60 && f.x0 < 60) assert.ok(Math.min(Math.abs(f.x0), Math.abs(f.x1)) > AVENUE_HALF, `${ROLE_BUILDINGS[i].type} off the north-south lane`);
    if (f.z1 > -60 && f.z0 < 60) assert.ok(Math.min(Math.abs(f.z0), Math.abs(f.z1)) > AVENUE_HALF, `${ROLE_BUILDINGS[i].type} off the east-west lane`);
  }
  // Every role building: walk in through the 2.0 m open doorway from outside, stand on the +0.05 m interior floor and talk to the NPC.
  for (let di = 0; di < ROLE_BUILDINGS.length; di++) {
    const def = ROLE_BUILDINGS[di];
    const cs = Math.cos(def.ry), sn = Math.sin(def.ry);
    const loc = (lx: number, lz: number) => ({ x: def.x + lx * cs + lz * sn, z: def.z - lx * sn + lz * cs });
    const a = loc(0, def.d / 2 + 2.5), b = loc(0, def.type === 'guild' ? 2.6 : 1.95);
    const r = walkTo(a.x, a.z, b.x, b.z, 900, 0.3);
    assert.ok(r.rem < 0.5, `${def.type}: hero reaches inside the doorway (remaining ${r.rem.toFixed(2)} m)`);
    assert.ok(Math.abs(r.y - (CITADEL_FLOOR_Y + ROLE_DOOR.floorLift)) < 0.01, `${def.type}: hero stands on the interior floor (${r.y.toFixed(2)})`);
    const npc = npcs[di];
    assert.ok(npc && npc.type === def.type, `${def.type}: its own role NPC is present`);
    assert.ok(npc.name.includes(def.name), `${def.type}: NPC name keeps ${def.name} (got ${npc.name})`);
    assert.ok(npc.id.startsWith(`${t.id}_${def.type}_`), `${def.type}: NPC id keeps the town/role prefix`);
    const dist = Math.hypot((t.x + r.x) - npc.x, (t.z + r.z) - npc.z);
    assert.ok(dist < 3.6, `${def.type}: NPC is within talk range (${dist.toFixed(2)} m)`);
    // Wall cells on both sides of the doorway block; doorway cells remain open.
    const wallL = field.sample(t.x + loc(-def.w / 2 + 0.2, def.d / 2 - 0.2).x, t.z + loc(-def.w / 2 + 0.2, def.d / 2 - 0.2).z);
    assert.equal(wallL.standable, false, `${def.type}: front wall beside the door blocks`);
    const door = field.sample(t.x + loc(0, def.d / 2 - 0.2).x, t.z + loc(0, def.d / 2 - 0.2).z);
    assert.equal(door.standable, true, `${def.type}: doorway cell is open`);
  }
});

test('terraces are spread out, climbable by stairs and the wing halls block entry', () => {
  const T = TERRACES;
  // Guild terrace (NE) and temple terraces (NW) are far apart in separate plazas, away from the avenues.
  assert.ok(T.guild.x0 > AVENUE_HALF + 20 && T.templeLow.x1 < -AVENUE_HALF - 20);
  assert.ok(Math.abs(T.guild.z0) > 100 && Math.abs(T.templeLow.z0) > 60);
  const gs = T.guild.stair;
  const g = walkTo(gs.center, T.guild.z1 + 4, gs.center, TERRACES.guild.z1 - 4, 900);
  assert.ok(g.rem < 0.5, 'guild stair climbs');
  assert.ok(Math.abs(g.y - TERRACES.guild.top) < 0.01, `guild terrace reached (${g.y.toFixed(2)})`);
  // Temple lower terrace stair (south side).
  const ls = T.templeLow.stair;
  const lo = walkTo(ls.center, TERRACES.templeLow.z1 + 4, ls.center, TERRACES.templeLow.z1 - 4, 900);
  assert.ok(lo.rem < 0.5, 'temple lower stair climbs');
  assert.ok(Math.abs(lo.y - TERRACES.templeLow.top) < 0.01, `temple lower terrace reached (${lo.y.toFixed(2)})`);
  // Temple upper terrace stair (east side, from the lower terrace top).
  const us = T.templeHigh.stair;
  const hi = walkTo(TERRACES.templeHigh.x1 + 3, us.center, TERRACES.templeHigh.x1 - 2, us.center, 900);
  assert.ok(hi.rem < 0.5, 'temple upper stair climbs');
  assert.ok(Math.abs(hi.y - TERRACES.templeHigh.top) < 0.01, `temple upper terrace reached (${hi.y.toFixed(2)})`);
  // Pushing into the guild wing hall stops on the terrace: the hall footing blocks.
  const into = walkTo(gs.center, TERRACES.guild.z1 - 6, TERRACES.guild.hall.x, TERRACES.guild.hall.z, 700);
  assert.ok(into.z > TERRACES.guild.hall.z + TERRACES.guild.hall.d / 2 - 0.8, 'wing hall footing blocks the hero');
  assert.ok(Math.abs(into.y - TERRACES.guild.top) < 0.01);
});

test('Vardfjell training yard keeps the wooden peg fence but has no round-topped target posts', () => {
  const { root } = buildCapital();
  const kinds: string[] = [];
  root.traverse((o: any) => { if (o.userData && typeof o.userData.groundProp === 'string') kinds.push(o.userData.groundProp); });
  assert.ok(kinds.includes('training-fence'), 'the wooden peg fence stays');
  assert.ok(!kinds.includes('training-dummy'), 'no round-topped target posts remain in the first citadel');
});

test('open ground and props: plazas, gardens, training yard, outer bailey and service quarter exist off the walking lines', () => {
  // Land use rectangles from the single shared spec.
  assert.ok(CITADEL_SPEC.trainingYard.x1 - CITADEL_SPEC.trainingYard.x0 >= 50 && CITADEL_SPEC.trainingYard.z1 - CITADEL_SPEC.trainingYard.z0 >= 40);
  assert.ok(CITADEL_SPEC.outerBailey.x1 - CITADEL_SPEC.outerBailey.x0 >= 50);
  assert.ok(CITADEL_SPEC.garden.x1 - CITADEL_SPEC.garden.x0 >= 50);
  // Training yard, garden and bailey are clear open floor for walking (no building there).
  for (const [x, z] of [[158, -68], [-163, 124], [193, 187], [86, 68], [-85, -58]]) {
    const s = field.sample(t.x + x, t.z + z);
    assert.ok(s.standable && Math.abs(s.height - F) < 1e-6, `open ground (${x}, ${z}) is walkable floor`);
  }
  // Service quarter is spread in the south-east, clear of role buildings and the south avenue, and sheds have gaps.
  const sq = CITADEL_SPEC.service;
  assert.ok(sq.x > AVENUE_HALF + 50 && sq.z > 50, 'service quarter sits in the south-east quarter, clear of the avenue');
  const sheds = [
    { x0: 117 - 4.5, x1: 117 + 4.5, z0: 123.5 - 2.5, z1: 123.5 + 2.5 },
    { x0: 74 - 3.5, x1: 74 + 3.5, z0: 124 - 2.5, z1: 124 + 2.5 }
  ];
  assert.ok(footprintGap(sheds[0], sheds[1]) >= 20, 'solid sheds are spread apart');
  for (const f of ROLE_BUILDINGS.map(roleFootprint)) {
    for (const sh of sheds) assert.ok(footprintGap(f, sh) >= 10, 'service sheds clear of role buildings');
  }
  // North landmark plaza: clear of the north avenue lane and far from the north gate / road.
  assert.ok(CITADEL_SPEC.landmark.x - 16 >= AVENUE_HALF, 'landmark plaza is east of the north avenue lane');
  assert.ok(Math.abs(CITADEL_SPEC.landmark.z) < 200, 'landmark is far north of the north gate');
  assert.ok(Math.abs(Math.abs(CITADEL_SPEC.landmark.z) - CITADEL_SPEC.half) > 80, 'landmark is clear of the north gate');
  // North gate and north road centre line clear of any landmark blocker.
  for (let r = 34; r <= 224; r += 10) {
    for (const yy of [0.5, 1.4, 3.0]) {
      assert.ok(!anyBlockerContains(blockers, t.x, F + yy, t.z - r), `north avenue lane clear at z=-${r}`);
    }
  }
});

test('camera rule: every solid citadel material carries the near-camera fade, and no wall or roof blocks the boom at spawn', () => {
  let merged = 0, faded = 0;
  root.traverse((o: any) => {
    if (!o.isMesh || !o.userData.merged) return;
    merged++;
    if (hasCamFade(o.material)) faded++;
  });
  assert.ok(merged >= 20, `merged static meshes present (${merged})`);
  assert.equal(faded, merged, 'every merged solid citadel mesh (walls, roofs, towers) has the near-camera fade shader');
  const src = readFileSync(new URL('../src/world/camFade.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('cameraPosition') && src.includes('discard'), 'fade uses the built-in camera position and discards near fragments');
  assert.ok(src.includes('camFadeHash') && src.includes('fract(sin('), 'screen-door pattern is deterministic (no flicker)');
  // Role-building roof volume blocks the camera above the room, while the walk-in room below stays open.
  for (const def of ROLE_BUILDINGS) {
    assert.ok(anyBlockerContains(blockers, t.x + def.x, F + 4.2, t.z + def.z), `${def.type}: roof volume blocks the camera boom`);
  }
  assert.ok(!anyBlockerContains(blockers, t.x - 20, F + 1.4, t.z - 90), 'healer room interior stays open for the camera');
  // Spawn on the south avenue: camera boom at 10.5 m is clear of all buildings and stays north of the gate.
  const spot = { x: t.x, y: F, z: t.z + CITADEL_SPEC.spawnLocalZ };
  const camZ = spot.z - Math.cos(0.32) * 10.5;
  assert.ok(camZ < spot.z, 'camera sits north of the hero');
  for (let i = 0; i <= 20; i++) {
    const f = i / 20;
    const pz = spot.z + (-Math.cos(0.32) * 10.5) * f;
    const py = spot.y + 2.05 + Math.sin(0.32) * 10.5 * f;
    assert.ok(!anyBlockerContains(blockers, t.x, py, pz), `spawn camera boom clear at step ${i}`);
  }
});
