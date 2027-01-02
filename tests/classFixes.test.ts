// Class look fit tests: hood clearance, tiara side spikes and left-hand glove colour.
// 1. Hood (Archer, Noctis): the hood clears the skull by a set gap; the face opening keeps the ears and jaw free; the
//    cowl sits below the jaw. Proved from the real head mesh bounds and the hood shell geometry.
// 2. Tiara (Elemental Keeper, Caelum, Celestial Herder): each side spike starts on the band ring, overlaps the band
//    with its base, and tapers along the band line to one point. The gem stays at its approved spot.
// 3. Hands: in idle, walk, run, attack and cast no cloth-coloured (teal) face sits on the hand of any class look.
// 4. Budget: high and low detail draw calls and triangles stay at or below the recorded "before" counts.
import test from 'node:test';
import assert from 'node:assert/strict';

// Minimal canvas / image stub for the generated hero maps.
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
import { HeroRig, makeClassHoodGeo, HOOD_FIT, TIARA_FIT, tiaraSideSpikes } from '../src/entities/rig';
import { CLASS_LOOKS, ADVENTURER_LOOK } from '../src/entities/classLook';

const MIN_HOOD_CROWN_GAP = 0.03;
const MIN_HOOD_FACE_CLEARANCE = 0.03;
const MIN_COWL_GAP = 0.005;
const MIN_JAW_OPEN_SHARE = 0.8;

const HOOD_LOOKS = CLASS_LOOKS.filter((l) => l.head === 'hood' || l.mantle === 'hood');
const TIARA_LOOKS = CLASS_LOOKS.filter((l) => l.head === 'tiara');
const ALL_LOOKS = [...CLASS_LOOKS, ADVENTURER_LOOK];

function toTorso(rig: HeroRig, mesh: any, v: THREE.Vector3): THREE.Vector3 {
  mesh.updateWorldMatrix(true, false);
  rig.root.updateMatrixWorld(true);
  const world = v.clone().applyMatrix4(mesh.matrixWorld);
  return rig.torso.worldToLocal(world);
}

function meshPoints(rig: HeroRig, mesh: any): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  const p = mesh.geometry.attributes.position;
  for (let i = 0; i < p.count; i++) out.push(toTorso(rig, mesh, new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i))));
  return out;
}

function hoodRayClearance(hood: THREE.BufferGeometry, p: THREE.Vector3): number {
  const C = new THREE.Vector3(HOOD_FIT.cx, HOOD_FIT.cy, HOOD_FIT.cz);
  const dir = p.clone().sub(C);
  const dist = dir.length();
  dir.normalize();
  const mesh = new THREE.Mesh(hood, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  mesh.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(C.clone().addScaledVector(dir, 0.001), dir, 0, 5);
  const hits = ray.intersectObject(mesh, false);
  if (!hits.length) return Infinity; // the ray leaves through the face opening
  return hits[hits.length - 1].distance - dist;
}

test('hood clears the skull by a set gap and its face opening keeps ears and jaw free (all hood looks, high and low)', () => {
  assert.equal(HOOD_LOOKS.length, 2, 'two class looks wear the raised hood (Archer and Noctis)');
  for (const detail of ['high', 'low'] as const) {
    const hood = makeClassHoodGeo(HOOD_FIT, detail === 'low');
    let hoodTop = -Infinity;
    const hp = hood.attributes.position;
    for (let i = 0; i < hp.count; i++) hoodTop = Math.max(hoodTop, hp.getY(i));
    for (const look of HOOD_LOOKS) {
      const rig = new HeroRig(look.lineId, look.tier, null, { detail });
      try {
        rig.root.updateMatrixWorld(true);
        const hc = (rig as any).headCoreGroup as THREE.Group;
        const face = hc.children.find((c: any) => c.isMesh && c.material === rig.mats.face) as any;
        const ears = hc.children.find((c: any) => c.isMesh && c.material === rig.mats.skin) as any;
        assert.ok(face && ears, `${look.id}: head face and ear meshes exist`);
        const facePts = meshPoints(rig, face);
        const earPts = meshPoints(rig, ears);
        const faceTop = Math.max(...facePts.map((v) => v.y));
        const faceBottom = Math.min(...facePts.map((v) => v.y));
        const crownGap = hoodTop - faceTop;
        assert.ok(crownGap >= MIN_HOOD_CROWN_GAP, `${look.id} ${detail}: crown gap ${crownGap.toFixed(4)} m >= ${MIN_HOOD_CROWN_GAP} m`);

        // The hood is part of the built torso, not only a helper geometry: the torso cloth mesh reaches the hood top.
        const torsoCloth = rig.torso.children.find((c: any) => c.isMesh && c.material === rig.mats.cloth) as any;
        assert.ok(torsoCloth, `${look.id}: torso cloth mesh`);
        const tp = torsoCloth.geometry.attributes.position;
        let torsoTop = -Infinity;
        for (let i = 0; i < tp.count; i++) torsoTop = Math.max(torsoTop, tp.getY(i));
        assert.ok(torsoTop >= hoodTop - 0.01, `${look.id} ${detail}: torso cloth reaches the hood crown (${torsoTop.toFixed(3)} vs ${hoodTop.toFixed(3)})`);

        // Face opening: the jaw is in the open arch (rays pass through the opening) and every ear or jaw point that
        // is under cloth has at least the set clearance to the hood shell.
        const earPtsOuter = earPts.filter((v) => v.y > 0.94 && v.y < 1.03 && Math.abs(v.x) > 0.09);
        const jawPts = facePts.filter((v) => v.y <= 0.93 && v.z > 0.02);
        assert.ok(earPtsOuter.length > 0 && jawPts.length > 0, `${look.id}: ear and jaw sample points`);
        let jawOpen = 0;
        for (const p of jawPts) {
          const gap = hoodRayClearance(hood, p);
          if (gap === Infinity) jawOpen++;
          else assert.ok(gap >= MIN_HOOD_FACE_CLEARANCE, `${look.id} ${detail}: jaw clearance ${gap.toFixed(4)} m >= ${MIN_HOOD_FACE_CLEARANCE} m`);
        }
        assert.ok(jawOpen / jawPts.length >= MIN_JAW_OPEN_SHARE, `${look.id} ${detail}: jaw sits in the face opening (${jawOpen}/${jawPts.length} open rays)`);
        for (const p of earPtsOuter) {
          const gap = hoodRayClearance(hood, p);
          if (gap !== Infinity) assert.ok(gap >= MIN_HOOD_FACE_CLEARANCE, `${look.id} ${detail}: ear clearance ${gap.toFixed(4)} m >= ${MIN_HOOD_FACE_CLEARANCE} m`);
        }
        // Shoulder cowl sits below the chin so the jaw stays free.
        assert.ok(HOOD_FIT.cowlTop <= faceBottom - MIN_COWL_GAP, `${look.id}: cowl top ${HOOD_FIT.cowlTop} below chin ${faceBottom.toFixed(4)}`);
      } finally { rig.dispose(); }
    }
  }
});

test('each tiara side spike starts on the band, overlaps it and tapers along the band line to a point (all tiara looks)', () => {
  assert.equal(TIARA_LOOKS.length, 3, 'three class looks wear the tiara');
  const f = TIARA_FIT;
  for (const look of TIARA_LOOKS) {
    const rig = new HeroRig(look.lineId, look.tier, null, { detail: 'high' });
    try {
      rig.root.updateMatrixWorld(true);
      const hc = (rig as any).headCoreGroup as THREE.Group;
      const armor = [...hc.children, ...rig.head.children].find((c: any) => c.isMesh && c.material === rig.mats.armor) as any;
      assert.ok(armor, `${look.id}: headgear armor mesh exists`);
      const pos = armor.geometry.attributes.position;
      const spikes = tiaraSideSpikes();
      assert.deepEqual(spikes.map((s) => s.sx), [-1, 1], `${look.id}: two side spikes`);
      for (const sp of spikes) {
        const side = sp.sx < 0 ? 'left' : 'right';
        // Base centre sits on the band centre line.
        const baseR = Math.hypot(sp.base.x, sp.base.z - f.bandZ);
        assert.ok(Math.abs(baseR - f.bandRadius) < 1e-6, `${look.id} ${side}: base on band ring`);
        assert.ok(Math.abs(sp.base.y - f.bandY) < 1e-6, `${look.id} ${side}: base at band height`);
        // Base is wider than the band tube so the point grows out of the band with no bead gap.
        assert.ok(sp.baseRadius > f.bandTube, `${look.id} ${side}: base radius ${sp.baseRadius} overlaps band tube ${f.bandTube}`);
        // Slender point: long against its base width, pointing up and outward along the band line.
        assert.ok(sp.height >= 0.12 && sp.height / (2 * sp.baseRadius) >= 3.5, `${look.id} ${side}: tapered point ratio`);
        assert.ok(Math.abs(sp.axis.length() - 1) < 1e-6, `${look.id} ${side}: axis normalised`);
        assert.ok(sp.axis.y > 0.6 && sp.sx * sp.axis.x > 0.4, `${look.id} ${side}: spike flows up and outward from the band`);
        const tipR = Math.hypot(sp.tip.x, sp.tip.z - f.bandZ);
        assert.ok(tipR > baseR + 0.05, `${look.id} ${side}: tip continues the band line outward (${tipR.toFixed(3)} > ${baseR.toFixed(3)})`);
        const expectTip = sp.base.clone().addScaledVector(sp.axis, sp.height - f.spikeSink);
        assert.ok(sp.tip.distanceTo(expectTip) < 1e-9, `${look.id} ${side}: tip sits on the spike axis`);

        // The built mesh has a real apex at the tip and a ring of base vertices of the spike radius.
        let apex = 0, baseRing = 0, offCone = 0;
        const tipProj = sp.height - f.spikeSink;
        for (let i = 0; i < pos.count; i++) {
          const v = new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i));
          const d = v.clone().sub(sp.base);
          const proj = d.dot(sp.axis);
          const rad = d.addScaledVector(sp.axis, -proj).length();
          if (v.distanceTo(sp.tip) < 0.002) apex++;
          if (Math.abs(proj + f.spikeSink) < 0.002 && Math.abs(rad - sp.baseRadius) < 0.002) baseRing++;
          // Vertices belonging to this cone (inside its narrow region) never exceed the taper cone radius.
          if (proj >= -f.spikeSink - 0.001 && proj <= tipProj + 0.001 && rad <= sp.baseRadius + 0.002) {
            const limit = sp.baseRadius * Math.max(0, (tipProj - proj) / (tipProj + f.spikeSink));
            if (proj > 0.02 && rad > limit + 0.003) offCone++;
          }
        }
        assert.ok(apex >= 6, `${look.id} ${side}: cone apex vertices (${apex})`);
        assert.ok(baseRing >= 6, `${look.id} ${side}: cone base ring vertices (${baseRing})`);
        assert.equal(offCone, 0, `${look.id} ${side}: vertices stay inside the taper cone`);
      }
      // Gem placement is kept: the gem mesh still sits front centre on the band.
      const gem = [...hc.children, ...rig.head.children].find((c: any) => c.isMesh && c.material === rig.mats.gem) as any;
      assert.ok(gem, `${look.id}: tiara gem mesh exists`);
      const gb = new THREE.Box3().setFromBufferAttribute(gem.geometry.attributes.position as THREE.BufferAttribute);
      const gc = gb.getCenter(new THREE.Vector3());
      assert.ok(Math.abs(gc.x) < 0.002 && Math.abs(gc.y - 0.182) < 0.01 && Math.abs(gc.z - 0.124) < 0.01, `${look.id}: gem centre kept at the front of the band (${gc.toArray().map((v) => v.toFixed(3))})`);
    } finally { rig.dispose(); }
  }
});

const HAND_CUTOFF = -0.40;
function isTeal(r: number, g: number, b: number): boolean {
  return g > 0.30 && b > 0.30 && r < 0.6 * Math.min(g, b);
}

test('no teal material appears on either hand mesh of any class look in idle, walk, run, attack and cast', () => {
  const poses: { name: string; t: number; anim: any }[] = [
    { name: 'idle', t: 0.4, anim: { state: 'idle', move: 0, attack: -1, cast: -1 } },
    { name: 'walk', t: 1.0, anim: { state: 'walk', move: 1, attack: -1, cast: -1, speed: 1.5 } },
    { name: 'run', t: 1.1, anim: { state: 'run', move: 1, attack: -1, cast: -1, speed: 8.6 } },
    { name: 'attack', t: 3.1, anim: { state: 'attack', move: 0, attack: 0.35, cast: -1 } },
    { name: 'cast', t: 3.2, anim: { state: 'cast', move: 0, attack: -1, cast: 0.4 } }
  ];
  for (const look of ALL_LOOKS) {
    const rig = new HeroRig(look.id === 'adventurer' ? null : look.lineId, look.id === 'adventurer' ? 0 : look.tier, null, { detail: 'high' });
    try {
      assert.equal(rig.mats.cloth.vertexColors, true, `${look.id}: cloth material carries vertex colours (glove tint)`);
      for (const pose of poses) {
        rig.update(1 / 60, pose.t, pose.anim);
        for (const side of ['L', 'R'] as const) {
          const fore = side === 'L' ? rig.foreL : rig.foreR;
          let handCloth = 0;
          const walk = (o: any): void => {
            if (/^socket/.test(o.name || '')) return; // weapon and shield sockets are not hand meshes
            if (!o.isMesh) { for (const c of o.children) walk(c); return; }
            const mat = o.material as any;
            const g = o.geometry;
            const pos = g.attributes.position;
            const col = g.attributes.color;
            if (mat === rig.mats.cloth) {
              assert.ok(col && col.count === pos.count, `${look.id} ${pose.name} ${side}: cloth mesh has vertex colours`);
              for (let i = 0; i < pos.count; i++) {
                if (pos.getY(i) <= HAND_CUTOFF) {
                  handCloth++;
                  const r = col.getX(i), gg = col.getY(i), b = col.getZ(i);
                  assert.ok(Math.max(r, gg, b) <= 0.35, `${look.id} ${pose.name} ${side}: glove vertex is dark slate (${r.toFixed(2)}, ${gg.toFixed(2)}, ${b.toFixed(2)})`);
                  assert.ok(!isTeal(r, gg, b), `${look.id} ${pose.name} ${side}: glove vertex is not teal`);
                }
              }
            } else {
              // Skin hand and cuff trim meshes: no teal material or vertex tint.
              if (col) for (let i = 0; i < col.count; i++) {
                const r = col.getX(i), gg = col.getY(i), b = col.getZ(i);
                assert.ok(!isTeal(r, gg, b), `${look.id} ${pose.name} ${side}: no teal vertex tint on a hand part`);
              }
              if (mat.color) {
                const c = mat.color;
                assert.ok(!isTeal(c.r, c.g, c.b), `${look.id} ${pose.name} ${side}: no teal hand material`);
              }
            }
          };
          for (const c of fore.children) walk(c);
          if (side === 'R') assert.equal(handCloth, 0, `${look.id} ${pose.name}: right hand stays bare (no cloth faces below the cuff)`);
          else assert.ok(handCloth > 0, `${look.id} ${pose.name}: left glove sits on the hand as dark slate`);
        }
      }
    } finally { rig.dispose(); }
  }
});

test('class look budgets stay at or below the before counts for every class look (high and low detail)', () => {
  const before: Record<string, Record<string, [number, number]>> = {
    high: {
      mercenary: [34273, 39], blademaster: [34863, 42], master_swordsman: [38823, 43], magician: [32591, 38],
      elemental_keeper: [33225, 40], ascended_druid: [34653, 35], archer: [31954, 38], ranger: [33335, 40],
      grove_keeper: [34047, 39], priest: [33193, 36], caelum: [33457, 40], noctis: [33320, 38], summoner: [33349, 38],
      beastmaster: [36167, 40], celestial_herder: [34141, 39], adventurer: [34273, 39]
    },
    low: {
      mercenary: [17592, 38], blademaster: [16850, 41], master_swordsman: [18540, 40], magician: [14754, 36],
      elemental_keeper: [15610, 37], ascended_druid: [16336, 34], archer: [14738, 37], ranger: [15774, 39],
      grove_keeper: [15912, 37], priest: [14960, 35], caelum: [15610, 37], noctis: [15568, 37], summoner: [14756, 36],
      beastmaster: [16716, 38], celestial_herder: [15298, 36], adventurer: [17592, 38]
    }
  };
  for (const detail of ['high', 'low'] as const) {
    let totalTris = 0, totalDraws = 0;
    for (const look of ALL_LOOKS) {
      const rig = new HeroRig(look.id === 'adventurer' ? null : look.lineId, look.id === 'adventurer' ? 0 : look.tier, null, { detail });
      try {
        const [maxTris, maxDraws] = before[detail][look.id];
        assert.ok(rig.stats.triangles <= maxTris, `${look.id} ${detail}: triangles ${rig.stats.triangles} <= before ${maxTris}`);
        assert.ok(rig.stats.meshDraws <= maxDraws, `${look.id} ${detail}: draws ${rig.stats.meshDraws} <= before ${maxDraws}`);
        totalTris += rig.stats.triangles; totalDraws += rig.stats.meshDraws;
      } finally { rig.dispose(); }
    }
    assert.equal(totalTris, detail === 'high' ? 541352 : 254294, `${detail}: total triangles`);
    assert.equal(totalDraws, detail === 'high' ? 624 : 596, `${detail}: total draw calls`);
  }
});
