// Armor boot shape, dark sole and seated clasps/hems, checked on every set (all 39 GLB sources in the shared builder).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ALL_ARMOR_SETS } from '../shared/armorSets';
import {
  armorGeometries, armorFitFeatures, armorFitStandoff, ARMOR_SOLE_Y,
  type ArmorMatKey
} from '../src/entities/armorBuilder';

const MAX_STANDOFF = 0.006;        // 6 mm: a hem or clasp must sit on / into its plate, not float
const MAX_BAND_BRIGHTNESS = 0.30;  // linear luminance limit for any material touching the bottom 21 mm of the boot
const MIN_SOLE_THICKNESS = 0.030;  // m, forefoot sole line thickness
const MIN_HEEL_THICKNESS = 0.045;  // m, raised heel block thickness (above the forefoot sole)

type V = { x: number; y: number; z: number; r: number };
type Def = (typeof ALL_ARMOR_SETS)[number];

function shinVerts(def: Def, part: 'shin_l' | 'shin_r', key: ArmorMatKey): V[] {
  const g = armorGeometries(def)[part]?.[key];
  if (!g) return [];
  const p = g.attributes.position, c = g.attributes.color;
  const out: V[] = [];
  for (let i = 0; i < p.count; i++) out.push({ x: p.getX(i), y: p.getY(i), z: p.getZ(i), r: c.getX(i) });
  return out;
}

function bootVerts(def: Def, part: 'shin_l' | 'shin_r', key: ArmorMatKey): V[] {
  // The boot upper is every non-sole vertex below the shin shaft: -0.597 <= y <= -0.385 (above that are cuff trims).
  return shinVerts(def, part, key).filter((v) => v.y <= -0.385 && !(key === 'cloth' && v.r < 0.45));
}

for (const def of ALL_ARMOR_SETS) {
  test(`${def.id}: boot has heel, toe box, ankle bulge, greave joint and a thick sole line`, () => {
    for (const part of ['shin_l', 'shin_r'] as const) {
      const keys: ArmorMatKey[] = ['cloth', 'accent', 'metal', 'trim', 'glow'];
      const sole = keys.flatMap((k) => shinVerts(def, part, k)).filter((v) => v.y < -0.55 && v.r < 0.45);
      assert.ok(sole.length > 20, `${def.id} ${part}: dark sole geometry present`);

      // Flat sole on the ground plane, from heel to toe.
      const bottom = sole.filter((v) => v.y <= ARMOR_SOLE_Y + 0.002);
      assert.ok(Math.min(...bottom.map((v) => v.z)) <= -0.15, `${def.id} ${part}: flat heel contact`);
      assert.ok(Math.max(...bottom.map((v) => v.z)) >= 0.31, `${def.id} ${part}: flat toe contact`);
      assert.ok(Math.min(...bottom.map((v) => v.x)) < -0.04 && Math.max(...bottom.map((v) => v.x)) > 0.04, `${def.id} ${part}: sole width`);

      // Sole line: straight forefoot sole thickness above the set minimum.
      const fore = sole.filter((v) => v.z > -0.07);
      const foreTop = Math.max(...fore.map((v) => v.y));
      const foreThickness = foreTop - ARMOR_SOLE_Y;
      assert.ok(foreThickness >= MIN_SOLE_THICKNESS, `${def.id} ${part}: forefoot sole thickness ${foreThickness.toFixed(4)}`);

      // Defined heel: a raised heel block at the back, thicker than the forefoot sole, with a heel counter above it.
      const heel = sole.filter((v) => v.z < -0.085);
      const heelTop = Math.max(...heel.map((v) => v.y));
      assert.ok(heelTop - ARMOR_SOLE_Y >= MIN_HEEL_THICKNESS, `${def.id} ${part}: heel block thickness`);
      assert.ok(heelTop - foreTop >= 0.01, `${def.id} ${part}: heel block stands proud of the sole line`);
      const uppers = keys.flatMap((k) => bootVerts(def, part, k));
      const heelCounter = uppers.filter((v) => v.z < -0.12);
      assert.ok(heelCounter.length > 0, `${def.id} ${part}: heel counter vertices`);
      const heelCounterTop = Math.max(...heelCounter.map((v) => v.y));
      assert.ok(heelCounterTop >= -0.515 && heelCounterTop <= -0.45, `${def.id} ${part}: heel counter top ${heelCounterTop.toFixed(3)}`);

      // Toe box: broad, flat-topped, blunt front, above the sole line.
      const toe = uppers.filter((v) => v.z > 0.22);
      const toeTop = Math.max(...toe.map((v) => v.y));
      assert.ok(toeTop >= -0.50 && toeTop <= -0.46, `${def.id} ${part}: toe box top ${toeTop.toFixed(3)}`);
      assert.ok(Math.max(...toe.map((v) => v.z)) >= 0.30, `${def.id} ${part}: toe reach`);
      const toeBox = uppers.filter((v) => v.z > 0.18 && v.z < 0.27);
      assert.ok(Math.max(...toeBox.map((v) => Math.abs(v.x))) >= 0.09, `${def.id} ${part}: toe box width`);

      // Ankle bulge rises above the greave bottom (-0.50) so the shin plate meets the boot with no gap.
      const ankle = uppers.filter((v) => v.z > -0.02 && v.z < 0.08);
      const ankleTop = Math.max(...ankle.map((v) => v.y));
      assert.ok(ankleTop >= -0.40 && ankleTop <= -0.38, `${def.id} ${part}: ankle bulge top ${ankleTop.toFixed(3)}`);
    }
  });

  test(`${def.id}: no boot material is bright at the lowest band (white midsole bloom fixed)`, () => {
    const colors: Record<ArmorMatKey, number> = {
      cloth: def.cloth, accent: def.accent, metal: def.metal, trim: def.trim, glow: def.glow
    };
    const bandY = ARMOR_SOLE_Y + 0.021; // bottom 21 mm of the boot
    for (const part of ['shin_l', 'shin_r'] as const) {
      let checked = 0;
      for (const key of Object.keys(colors) as ArmorMatKey[]) {
        const c = new THREE.Color(colors[key]); // linear working-space base colour (same as GLB baseColorFactor)
        const baseMax = Math.max(c.r, c.g, c.b);
        for (const v of shinVerts(def, part, key)) {
          if (v.y > bandY) continue;
          checked++;
          assert.notEqual(key, 'glow', `${def.id} ${part}: glowing material reaches the boot sole band`);
          assert.ok(baseMax * v.r <= MAX_BAND_BRIGHTNESS,
            `${def.id} ${part} ${key}: lowest-band brightness ${(baseMax * v.r).toFixed(3)} <= ${MAX_BAND_BRIGHTNESS}`);
        }
      }
      assert.ok(checked > 0, `${def.id} ${part}: sole vertices in the lowest band`);
    }
  });

  test(`${def.id}: every clasp and hem sits on its plate (gap <= ${MAX_STANDOFF * 1000} mm)`, () => {
    const fits = armorFitFeatures(def);
    assert.ok(fits.filter((f) => f.kind === 'clasp').length > 0, `${def.id}: has at least one clasp`);
    for (const f of fits) {
      const gap = armorFitStandoff(f);
      assert.ok(gap <= MAX_STANDOFF, `${def.id} ${f.kind} ${f.label} gap ${(gap * 1000).toFixed(1)} mm`);
    }
  });
}

test('covers all 39 sets; every set has clasps and 21 sets have hem pieces', () => {
  assert.equal(ALL_ARMOR_SETS.length, 39);
  let claspSets = 0, hemSets = 0;
  for (const def of ALL_ARMOR_SETS) {
    const fits = armorFitFeatures(def);
    if (fits.some((f) => f.kind === 'clasp')) claspSets++;
    if (fits.some((f) => f.kind === 'hem')) hemSets++;
  }
  assert.equal(claspSets, 39);
  assert.equal(hemSets, 21);
});
