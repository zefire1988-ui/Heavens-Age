// Holiday boss models, built in code on the monster rig (same geometries, material helper and named parts as creatures.ts).
// Every kit exposes named 'body', 'leg*', 'arm*', optional 'wing*' / 'tail' nodes, and one glowing 'weak' mesh (the weak point).
import * as THREE from 'three';
import { BOX, SPH, CONE, CYL, OCT, TOR, GEO_ROUNDED, add, collectRefs, type CreatureRefs } from './creatures';
import { makeKitMats } from './creatureKitBase';
import type { MonsterFamily, MonsterBody } from '../../shared/monsterLook';
import type { HolidayBossDef } from '../../shared/holidayBosses';

// Cached templates keyed by kit + palette + scale, so every respawn reuses the same geometry/materials (cloneCreature shares them).
const holidayCache = new Map<string, CreatureRefs>();
export function getHolidayTemplate(def: HolidayBossDef): CreatureRefs {
  const key = `${def.kit}|${def.palette.join(',')}|${def.scale}`;
  let tpl = holidayCache.get(key);
  if (tpl) return tpl;
  if (holidayCache.size > 16) { const first = holidayCache.keys().next().value as string | undefined; if (first) { holidayCache.get(first)?.group.removeFromParent(); holidayCache.delete(first); } }
  tpl = buildHolidayBoss(def.kit, def.palette, def.scale);
  holidayCache.set(key, tpl);
  return tpl;
}

const weakMat = (c1: number, c2: number): THREE.MeshStandardMaterial =>
  new THREE.MeshStandardMaterial({ color: c1, emissive: c2, emissiveIntensity: 1.25, roughness: 0.22, metalness: 0.15 });

function leg(g: THREE.Group, i: number, x: number, y: number, z: number, len: number, thick: number, mat: THREE.Material, foot: THREE.Material, rz = 0): void {
  const l = new THREE.Group(); l.name = 'leg' + i; l.position.set(x, y, z); l.rotation.z = rz;
  add(l, CYL, mat, thick, len, thick, 0, -len / 2, 0);
  add(l, BOX, foot, thick * 1.7, thick * 1.0, thick * 2.2, 0, -len, thick * 0.3);
  g.add(l);
}
function armPivot(g: THREE.Group, i: number, x: number, y: number, z: number): THREE.Group {
  const a = new THREE.Group(); a.name = 'arm' + i; a.position.set(x, y, z); g.add(a); return a;
}
function tailPivot(g: THREE.Group, x: number, y: number, z: number): THREE.Group {
  const t = new THREE.Group(); t.name = 'tail'; t.position.set(x, y, z); g.add(t); return t;
}

const HOLIDAY_FAMILY: Record<string, MonsterFamily> = {
  stag: 'frost', clockdrake: 'astral', rosegolem: 'forest', eggtortoise: 'forest', bellgolem: 'ember', suncrab: 'sun',
  lanternwyrm: 'astral', starjelly: 'astral', scarecrow: 'forest', jackolantern: 'ember', frostwolf: 'frost'
};
const HOLIDAY_BODY: Record<string, MonsterBody> = {
  stag: 'quad', eggtortoise: 'quad', suncrab: 'quad', frostwolf: 'quad'
};
const HOLIDAY_METAL: Record<string, boolean> = { clockdrake: true, bellgolem: true, rosegolem: true };

export function buildHolidayBoss(kit: string, palette: [number, number, number], scale: number): CreatureRefs {
  const g = new THREE.Group();
  const [c0, c1, c2] = palette;
  // Same 4K procedural material sets as the regular monsters: organic skin/hide/bone, gold metal trims and a shared glow.
  const km = makeKitMats([c0, c1, c2], HOLIDAY_FAMILY[kit] ?? 'astral', HOLIDAY_BODY[kit] ?? 'biped');
  const mMain = km.skin;
  const mSec = HOLIDAY_METAL[kit] ? km.metal : kit === 'stag' ? km.bone : km.hide;
  const mDark = km.dark;
  const mLight = km.bone;
  const mGlow = km.glow; mGlow.emissiveIntensity = 1.5;
  const mEye = new THREE.MeshBasicMaterial({ color: c2 });
  const mWeak = weakMat(c1, c2);
  let height = 3.2; let floats = false;

  const weak = (geo: THREE.BufferGeometry, sx: number, sy: number, sz: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Mesh => {
    const m = add(g, geo, mWeak, sx, sy, sz, x, y, z, rx, ry, rz, 'weak'); m.castShadow = false; return m;
  };
  const eyes = (parent: THREE.Object3D, x: number, y: number, z: number, r = 0.09, sx = 1) => {
    add(parent, SPH, mEye, r, r * 1.1, r * 0.6, -x, y, z); add(parent, SPH, mEye, r, r * 1.1, r * 0.6, x, y, z);
    void sx;
  };

  switch (kit) {
    // ---------------- Winter: Frostmane, the Ice-Antler Stag ----------------
    case 'stag': {
      const b = new THREE.Group(); b.name = 'body'; g.add(b);
      add(b, SPH, mMain, 0.8, 0.86, 1.38, 0, 1.92, -0.1);
      add(b, SPH, mSec, 0.7, 0.62, 0.86, 0, 1.62, 0.28); // icy belly
      add(b, SPH, mMain, 0.66, 0.7, 0.68, 0, 1.98, 0.86);
      add(b, SPH, mLight, 0.52, 0.22, 0.76, 0, 2.62, 0.18); // snow on the back
      for (let i = 0; i < 4; i++) add(b, OCT, mSec, 0.12, 0.24, 0.12, 0, 2.6, 0.72 - i * 0.5); // ice crystals along the spine
      add(b, CYL, mMain, 0.3, 1.05, 0.3, 0, 2.56, 1.06, 0.55, 0, 0);
      add(b, SPH, mMain, 0.36, 0.34, 0.52, 0, 3.0, 1.42);
      add(b, BOX, mDark, 0.26, 0.2, 0.34, 0, 2.86, 1.82);
      eyes(b, 0.17, 3.08, 1.78, 0.07);
      for (const sx of [-1, 1]) {
        add(b, CONE, mMain, 0.11, 0.36, 0.08, sx * 0.3, 3.28, 1.3, -0.4, 0, sx * -0.5);
        // branching ice antlers (ice blue beams with gold-lit tips)
        add(b, CYL, mSec, 0.085, 1.2, 0.085, sx * 0.26, 3.72, 1.26, -0.32, 0, sx * 0.5);
        add(b, CYL, mSec, 0.065, 0.85, 0.065, sx * 0.66, 4.12, 1.16, -0.2, 0, sx * 0.85);
        add(b, CONE, mSec, 0.07, 0.72, 0.07, sx * 0.44, 4.36, 1.46, -0.6, 0, sx * 0.3);
        add(b, CONE, mSec, 0.065, 0.68, 0.065, sx * 0.9, 4.5, 0.9, 0.1, 0, sx * 0.95);
        add(b, OCT, mGlow, 0.11, 0.17, 0.11, sx * 0.42, 4.72, 1.62, 0, 0, sx * 0.3);
        add(b, OCT, mGlow, 0.1, 0.15, 0.1, sx * 1.06, 4.8, 0.82);
        add(b, CONE, mSec, 0.06, 0.62, 0.06, sx * 0.16, 4.1, 1.66, 0.75, 0, sx * -0.2);
        add(b, CONE, mSec, 0.055, 0.5, 0.055, sx * 0.5, 3.56, 1.5, 0.9, 0, sx * 0.3);
      }
      for (let i = 0; i < 4; i++) add(b, OCT, mSec, 0.11, 0.2, 0.11, (i - 1.5) * 0.28, 2.74, 0.5 - Math.abs(i - 1.5) * 0.16);
      leg(g, 0, -0.44, 1.34, 0.74, 1.34, 0.21, mMain, mDark);
      leg(g, 1, 0.44, 1.34, 0.74, 1.34, 0.21, mMain, mDark);
      leg(g, 2, -0.46, 1.34, -0.84, 1.36, 0.22, mMain, mDark);
      leg(g, 3, 0.46, 1.34, -0.84, 1.36, 0.22, mMain, mDark);
      const t = tailPivot(g, 0, 2.42, -1.34); add(t, CONE, mLight, 0.2, 0.55, 0.2, 0, 0.16, -0.18, -1.0, 0, 0); add(t, SPH, mGlow, 0.14, 0.14, 0.14, 0, 0.34, -0.34);
      weak(GEO_ROUNDED, 0.3, 0.34, 0.22, 0, 1.98, 1.36); // Frost Heart in the chest
      height = 3.7;
      break;
    }
    // ---------------- New Year: Chronos, the Midnight Clock-Drake ----------------
    case 'clockdrake': {
      floats = true;
      const b = new THREE.Group(); b.name = 'body'; g.add(b);
      add(b, SPH, mMain, 0.72, 0.78, 1.18, 0, 2.2, -0.05);
      add(b, CYL, mMain, 0.28, 1.0, 0.28, 0, 2.82, 0.86, 0.6, 0, 0);
      add(b, SPH, mMain, 0.4, 0.36, 0.56, 0, 3.32, 1.22);
      add(b, BOX, mDark, 0.3, 0.18, 0.36, 0, 3.2, 1.62);
      eyes(b, 0.19, 3.4, 1.6, 0.08);
      for (const sx of [-1, 1]) {
        add(b, CONE, mSec, 0.09, 0.62, 0.09, sx * 0.22, 3.62, 1.02, -0.6, 0, sx * -0.4);
        add(b, CONE, mSec, 0.06, 0.4, 0.06, sx * 0.34, 3.44, 1.02, -0.6, 0, sx * -0.9);
        // clock rim + hour markers
        add(b, TOR, mSec, 0.62, 0.62, 0.62, 0, 2.24, 1.1, 0, 0, 0);
      }
      add(b, BOX, mDark, 0.06, 0.44, 0.05, 0.1, 2.42, 1.14, 0, 0, -0.5); // hour hand
      add(b, BOX, mDark, 0.05, 0.32, 0.05, -0.09, 2.16, 1.15, 0, 0, 1.1); // minute hand
      for (let i = 0; i < 4; i++) add(b, OCT, mSec, 0.06, 0.09, 0.05, Math.cos(i * 1.571 + 0.785) * 0.48, 2.24 + Math.sin(i * 1.571 + 0.785) * 0.48, 1.12);
      weak(CYL, 0.56, 0.08, 0.56, 0, 2.24, 1.08, Math.PI / 2, 0, 0); // Midnight Dial
      for (const sx of [-1, 1]) {
        const w = new THREE.Group(); w.name = 'wing' + (sx < 0 ? 0 : 1); w.position.set(sx * 0.58, 2.62, 0.05); b.add(w);
        add(w, BOX, mMain, 1.95, 0.09, 1.05, sx * 0.92, 0.06, -0.12);
        add(w, BOX, mSec, 1.2, 0.05, 0.72, sx * 1.28, 0.02, -0.3, 0, sx * 0.18, 0);
        add(w, OCT, mGlow, 0.15, 0.15, 0.15, sx * 1.85, 0.1, -0.16);
        add(w, CONE, mSec, 0.1, 0.55, 0.1, sx * 0.8, 0.16, 0.4, 0, 0, sx * -0.6);
      }
      leg(g, 0, -0.3, 1.56, 0.24, 0.62, 0.12, mDark, mSec); leg(g, 1, 0.3, 1.56, 0.24, 0.62, 0.12, mDark, mSec);
      leg(g, 2, -0.34, 1.5, -0.6, 0.6, 0.12, mDark, mSec); leg(g, 3, 0.34, 1.5, -0.6, 0.6, 0.12, mDark, mSec);
      const t = tailPivot(g, 0, 2.0, -1.1);
      add(t, CYL, mMain, 0.16, 1.7, 0.16, 0, -0.05, -0.78, -Math.PI / 2 - 0.18, 0, 0);
      add(t, CONE, mSec, 0.16, 0.5, 0.16, 0, 0.14, -1.72, -2.1, 0, 0);
      for (let i = 0; i < 3; i++) { add(t, CONE, [mSec, mGlow, mSec][i], 0.07, 0.55, 0.07, (i - 1) * 0.24, 0.44 + (i === 1 ? 0.18 : 0), -1.5, -0.5, 0, (i - 1) * 0.8); add(t, SPH, mGlow, 0.09, 0.09, 0.09, (i - 1) * 0.36, 0.72 + (i === 1 ? 0.18 : 0), -1.44); }
      height = 3.9;
      break;
    }
    // ---------------- Valentine: Thornheart, the Rosevine Golem ----------------
    case 'rosegolem': {
      const b = new THREE.Group(); b.name = 'body'; g.add(b);
      add(b, BOX, mMain, 1.05, 1.35, 0.72, 0, 2.1, 0);
      for (let i = 0; i < 4; i++) add(b, BOX, mDark, 0.07, 1.35, 0.78, -0.42 + i * 0.28, 2.1, 0.0);
      for (let i = 0; i < 3; i++) add(b, BOX, mDark, 1.09, 0.07, 0.78, 0, 1.6 + i * 0.45, 0.0);
      add(b, SPH, mMain, 0.36, 0.36, 0.36, 0, 2.98, 0.06);
      add(b, BOX, mDark, 0.4, 0.16, 0.3, 0, 2.86, 0.24);
      eyes(b, 0.14, 3.02, 0.38, 0.065);
      // rose crown
      for (let i = 0; i < 5; i++) add(b, SPH, i % 2 ? mSec : mGlow, 0.15, 0.14, 0.15, Math.cos(i * 1.257) * 0.3, 3.32, 0.06 + Math.sin(i * 1.257) * 0.3);
      // rose ring around the heart and open petals
      add(b, TOR, mSec, 0.42, 0.42, 0.42, 0, 2.12, 0.4);
      for (let i = 0; i < 6; i++) add(b, CONE, mSec, 0.2, 0.42, 0.08, Math.cos(i * 1.047) * 0.44, 2.12 + Math.sin(i * 1.047) * 0.44, 0.42, 0, 0, i * 1.047 - Math.PI / 2);
      weak(GEO_ROUNDED, 0.26, 0.3, 0.17, 0, 2.12, 0.52); // Heart-Rose
      // rose clusters on the shoulders and thorns on the vines
      for (let i = 0; i < 5; i++) { add(b, BOX, mMain, 0.06, 0.5, 0.06, -0.7, 2.5 + i * 0.1, 0.3 - i * 0.14, 0, 0, 0.35); add(b, CONE, mSec, 0.07, 0.2, 0.07, -0.86, 2.6 + i * 0.1, 0.3 - i * 0.14, 0.6, 0, -0.8); }
      leg(g, 0, -0.36, 1.44, 0, 1.44, 0.2, mDark, mMain); leg(g, 1, 0.36, 1.44, 0, 1.44, 0.2, mDark, mMain);
      for (const sx of [-1, 1]) {
        const a = armPivot(g, sx < 0 ? 0 : 1, sx * 0.78, 2.62, 0);
        add(a, SPH, mMain, 0.4, 0.36, 0.4, 0, 0.02, 0);
        add(a, SPH, mSec, 0.3, 0.26, 0.3, sx * 0.16, 0.2, 0.06);
        add(a, SPH, mGlow, 0.12, 0.11, 0.12, sx * 0.24, 0.28, 0.16);
        add(a, CYL, mMain, 0.16, 1.15, 0.16, 0, -0.58, 0);
        for (let i = 0; i < 3; i++) add(a, CONE, mSec, 0.08, 0.3, 0.08, sx * (0.16 + i * 0.03), -0.42 - i * 0.28, 0.05, 0, 0, sx * 1.2);
        add(a, SPH, mDark, 0.22, 0.2, 0.22, 0, -1.2, 0);
        add(a, SPH, mSec, 0.2, 0.18, 0.2, 0, -1.34, 0.08);
      }
      height = 3.5;
      break;
    }
    // ---------------- Spring: Bloomback, the Eggshell Tortoise ----------------
    case 'eggtortoise': {
      const b = new THREE.Group(); b.name = 'body'; g.add(b);
      add(b, SPH, mMain, 1.16, 0.78, 1.4, 0, 1.5, -0.1);
      add(b, BOX, mDark, 2.2, 0.16, 2.6, 0, 1.06, -0.1);
      add(b, SPH, mMain, 0.44, 0.4, 0.52, 0, 1.46, 1.5);
      add(b, BOX, mDark, 0.34, 0.16, 0.3, 0, 1.3, 1.86);
      eyes(b, 0.2, 1.58, 1.92, 0.075);
      for (const sx of [-1, 1]) add(b, CONE, mMain, 0.1, 0.3, 0.12, sx * 0.3, 1.78, 1.36, -0.4, 0, sx * -0.4);
      // painted golden egg on the shell
      weak(SPH, 0.62, 0.82, 0.62, 0, 2.5, -0.1); // Golden Egg
      add(b, TOR, mSec, 0.6, 0.48, 0.6, 0, 2.28, -0.1, Math.PI / 2, 0, 0);
      add(b, TOR, mMain, 0.52, 0.6, 0.52, 0, 2.72, -0.1, Math.PI / 2, 0, 0);
      for (let i = 0; i < 7; i++) add(b, SPH, i % 2 ? mSec : mGlow, 0.13, 0.1, 0.13, Math.cos(i * 0.898) * 0.42, 2.32, -0.1 + Math.sin(i * 0.898) * 0.52);
      for (let i = 0; i < 6; i++) add(b, OCT, mSec, 0.1, 0.16, 0.1, Math.cos(i * 1.047 + 0.5) * 0.5, 3.28, -0.1 + Math.sin(i * 1.047 + 0.5) * 0.5, 0.3, 0, 0);
      leg(g, 0, -0.86, 1.05, 0.82, 0.98, 0.26, mDark, mSec); leg(g, 1, 0.86, 1.05, 0.82, 0.98, 0.26, mDark, mSec);
      leg(g, 2, -0.88, 1.05, -0.95, 1.0, 0.27, mDark, mSec); leg(g, 3, 0.88, 1.05, -0.95, 1.0, 0.27, mDark, mSec);
      const t = tailPivot(g, 0, 1.3, -1.42); add(t, CONE, mMain, 0.22, 0.7, 0.22, 0, 0.05, -0.3, -Math.PI / 2, 0, 0); add(t, SPH, mSec, 0.14, 0.14, 0.14, 0, 0.05, -0.66);
      height = 3.4;
      break;
    }
    // ---------------- Founders' Day: Bellwether, the Banner-Bearer Golem ----------------
    case 'bellgolem': {
      const b = new THREE.Group(); b.name = 'body'; g.add(b);
      add(b, BOX, mMain, 1.45, 1.3, 0.95, 0, 2.2, 0);
      add(b, BOX, mDark, 1.5, 0.14, 1.0, 0, 1.66, 0);
      add(b, BOX, mDark, 1.5, 0.14, 1.0, 0, 2.44, 0);
      add(b, BOX, mDark, 0.14, 1.3, 1.0, -0.36, 2.2, 0); add(b, BOX, mDark, 0.14, 1.3, 1.0, 0.36, 2.2, 0);
      add(b, BOX, mMain, 0.56, 0.52, 0.56, 0, 3.2, 0.04);
      add(b, BOX, mGlow, 0.4, 0.1, 0.06, 0, 3.26, 0.33);
      add(b, BOX, mDark, 0.62, 0.12, 0.62, 0, 3.5, 0.02);
      // bronze bell in the chest with a glowing rim; the clapper is the weak point
      add(b, CONE, mSec, 0.5, 0.7, 0.5, 0, 2.34, 0.56);
      add(b, TOR, mGlow, 0.5, 0.5, 0.5, 0, 1.99, 0.56, Math.PI / 2, 0, 0);
      add(b, CYL, mSec, 0.1, 0.22, 0.1, 0, 2.72, 0.56);
      weak(SPH, 0.19, 0.19, 0.19, 0, 1.86, 0.62); // Bronze Clapper
      for (let i = 0; i < 5; i++) add(b, BOX, mSec, 0.3, 0.3, 0.08, -0.5 + i * 0.25, 2.95 - Math.abs(i - 2) * 0.08, -0.42); // carved town crest
      leg(g, 0, -0.46, 1.16, 0, 1.16, 0.34, mDark, mMain); leg(g, 1, 0.46, 1.16, 0, 1.16, 0.34, mDark, mMain);
      for (const sx of [-1, 1]) {
        const a = armPivot(g, sx < 0 ? 0 : 1, sx * 1.02, 2.66, 0);
        add(a, BOX, mMain, 0.72, 0.62, 0.72, 0, 0.04, 0);
        add(a, CYL, mMain, 0.24, 1.0, 0.24, 0, -0.62, 0);
        add(a, BOX, mDark, 0.5, 0.44, 0.5, 0, -1.2, 0.04);
        if (sx > 0) { // tower banner in the right fist
          add(a, CYL, mDark, 0.07, 2.9, 0.07, 0.16, -0.1, 0.2, 0, 0, -0.08);
          add(a, BOX, mSec, 1.0, 0.72, 0.06, 0.62, 1.02, 0.26);
          add(a, BOX, mGlow, 0.84, 0.08, 0.08, 0.62, 1.16, 0.28); add(a, OCT, mGlow, 0.16, 0.2, 0.08, 0.62, 0.92, 0.3);
          add(a, CONE, mSec, 0.14, 0.3, 0.06, 0.62, 1.5, 0.26, 0, 0, 0);
        } else add(a, SPH, mGlow, 0.12, 0.12, 0.12, -0.12, -1.2, 0.32);
      }
      height = 3.7;
      break;
    }
    // ---------------- Summer: Solclaw, the Sunwheel Crab ----------------
    case 'suncrab': {
      const b = new THREE.Group(); b.name = 'body'; g.add(b);
      add(b, SPH, mMain, 1.52, 0.6, 1.08, 0, 1.42, 0);
      add(b, BOX, mSec, 1.8, 0.22, 1.3, 0, 1.2, 0.06);
      for (const sx of [-1, 1]) {
        add(b, CYL, mDark, 0.07, 0.72, 0.07, sx * 0.38, 2.06, 0.8, 0.2, 0, 0);
        add(b, SPH, mEye, 0.13, 0.14, 0.1, sx * 0.38, 2.44, 0.86);
        add(b, SPH, mGlow, 0.07, 0.07, 0.05, sx * 0.38, 2.46, 0.94);
        add(b, CONE, mSec, 0.12, 0.4, 0.12, sx * 0.16, 1.4, 1.04, 1.2, 0, sx * -0.5);
      }
      // golden sun wheel on its back, hub is the weak point
      add(b, TOR, mSec, 0.98, 0.98, 0.98, 0, 2.32, -0.16, Math.PI / 2, 0, 0);
      for (let i = 0; i < 10; i++) add(b, CONE, i % 2 ? mGlow : mSec, 0.11, 0.46, 0.11, Math.cos(i * 0.628) * 1.14, 2.32, -0.16 + Math.sin(i * 0.628) * 1.14, Math.PI / 2, -i * 0.628, 0);
      for (let i = 0; i < 4; i++) add(b, BOX, mSec, 0.1, 0.1, 1.8, Math.cos(i * 0.785) * 0.0, 2.32, -0.16, 0, i * 0.785, 0);
      weak(GEO_ROUNDED, 0.36, 0.3, 0.36, 0, 2.5, -0.16); // Sun Hub
      for (let i = 0; i < 6; i++) {
        const sx = i % 2 === 0 ? -1 : 1; const z = 0.55 - Math.floor(i / 2) * 0.58;
        leg(g, i, sx * 1.32, 1.22, z, 1.2, 0.11, mMain, mDark, sx * -0.85);
        add(g.children[g.children.length - 1], CONE, mDark, 0.09, 0.36, 0.09, sx * 0.82, -1.16, 0, 0, 0, sx * 0.85);
      }
      for (const sx of [-1, 1]) {
        const a = armPivot(g, sx < 0 ? 0 : 1, sx * 1.42, 1.66, 0.42);
        add(a, CYL, mMain, 0.2, 0.56, 0.2, sx * 0.24, -0.1, 0.06, 0, 0, sx * 1.15);
        add(a, SPH, mSec, 0.56, 0.38, 0.72, sx * 0.72, 0.1, 0.3);
        add(a, CONE, mSec, 0.3, 0.62, 0.26, sx * 0.72, 0.36, 0.9, 1.25, 0, 0);
        add(a, CONE, mMain, 0.24, 0.56, 0.22, sx * 0.86, -0.04, 0.94, 1.35, 0, 0);
        add(a, SPH, mGlow, 0.1, 0.1, 0.1, sx * 0.62, 0.42, 0.56);
      }
      height = 2.9;
      break;
    }
    // ---------------- Mid-Year: Lanternfall, the Sky-Kite Wyrm ----------------
    case 'lanternwyrm': {
      floats = true;
      const b = new THREE.Group(); b.name = 'body'; g.add(b);
      const seg: [number, number, number, THREE.Material][] = [
        [0, 3.36, 1.05, mMain], [0, 3.5, 0.3, mSec], [0, 3.2, -0.42, mMain], [0, 2.72, -1.06, mSec], [0, 2.22, -1.6, mMain],
      ];
      seg.forEach(([x, y, z, mat], i) => {
        add(b, SPH, mat, 0.52 - i * 0.04, 0.58 - i * 0.04, 0.52 - i * 0.04, x, y, z);
        add(b, CYL, mDark, 0.14, 0.16, 0.14, x, y + 0.56 - i * 0.04, z);
        add(b, OCT, mGlow, 0.09, 0.13, 0.09, x, y - 0.58 + i * 0.04, z);
      });
      // head
      add(b, SPH, mMain, 0.52, 0.44, 0.64, 0, 3.38, 1.66);
      add(b, BOX, mDark, 0.3, 0.16, 0.34, 0, 3.24, 2.16);
      eyes(b, 0.24, 3.48, 2.06, 0.085);
      for (const sx of [-1, 1]) {
        add(b, CONE, mSec, 0.1, 0.62, 0.1, sx * 0.26, 3.84, 1.44, -0.5, 0, sx * -0.35);
        add(b, CONE, mGlow, 0.07, 0.5, 0.07, sx * 0.34, 3.66, 1.44, -0.4, 0, sx * -0.8);
        add(b, CYL, mSec, 0.045, 0.9, 0.045, sx * 0.4, 3.28, 2.06, 1.05, 0, sx * -0.55, ); // whiskers
        add(b, SPH, mGlow, 0.08, 0.08, 0.08, sx * 0.66, 3.05, 2.38);
        const w = new THREE.Group(); w.name = 'wing' + (sx < 0 ? 0 : 1); w.position.set(sx * 0.5, 3.3, 0.3); b.add(w);
        add(w, BOX, mSec, 0.95, 0.05, 0.62, sx * 0.46, 0.02, -0.06, 0, sx * 0.2, 0);
        add(w, BOX, mGlow, 0.5, 0.04, 0.34, sx * 0.7, 0.02, -0.14, 0, sx * 0.2, 0);
      }
      weak(SPH, 0.76, 0.84, 0.76, 0, 2.76, 0.7); // Heart Lantern
      add(b, CYL, mDark, 0.2, 0.2, 0.2, 0, 2.76, 0.7); add(b, CYL, mSec, 0.28, 0.14, 0.28, 0, 3.58, 0.7);
      const t = tailPivot(g, 0, 2.1, -2.05);
      for (let i = 0; i < 4; i++) add(t, BOX, i % 2 ? mSec : mGlow, 0.34 - i * 0.05, 0.05, 0.4, 0, 0.12 - i * 0.2, -0.24 - i * 0.3, 0.5, 0, 0);
      add(t, CONE, mGlow, 0.14, 0.6, 0.14, 0, -0.86, -1.44, 2.6, 0, 0);
      height = 3.9;
      break;
    }
    // ---------------- Starlight: Astralyn, the Starfall Jelly ----------------
    case 'starjelly': {
      floats = true;
      const b = new THREE.Group(); b.name = 'body'; g.add(b);
      add(b, SPH, mMain, 1.22, 0.92, 1.22, 0, 2.92, 0);
      add(b, CYL, mDark, 1.08, 0.16, 1.08, 0, 2.42, 0);
      add(b, TOR, mSec, 1.16, 1.16, 1.0, 0, 2.42, 0, Math.PI / 2, 0, 0);
      for (let i = 0; i < 8; i++) add(b, OCT, i % 2 ? mGlow : mSec, 0.12, 0.16, 0.12, Math.cos(i * 0.785) * 1.22, 2.42, Math.sin(i * 0.785) * 1.22);
      for (let i = 0; i < 5; i++) {
        const a = i * 1.257;
        add(b, OCT, mGlow, 0.17, 0.24, 0.17, Math.cos(a) * 0.56, 3.9 + (i % 2) * 0.16, Math.sin(a) * 0.56);
        add(b, CONE, mSec, 0.1, 0.72, 0.1, Math.cos(a) * 0.76, 4.24 + (i % 2) * 0.16, Math.sin(a) * 0.76, 0, 0, Math.cos(a) * 0.5);
      }
      add(b, CONE, mSec, 0.2, 0.9, 0.2, 0, 4.1, 0, 0, 0, 0);
      for (let i = 0; i < 6; i++) add(b, SPH, mLight, 0.18, 0.14, 0.18, Math.cos(i * 1.047) * 0.72, 3.0 + (i % 2) * 0.14, Math.sin(i * 1.047) * 0.72);
      // glowing eyes on the bell
      eyes(b, 0.34, 2.98, 1.02, 0.12);
      weak(GEO_ROUNDED, 0.5, 0.56, 0.5, 0, 2.28, 0); // Comet Core
      for (const sx of [-1, 1]) {
        const w = new THREE.Group(); w.name = 'wing' + (sx < 0 ? 0 : 1); w.position.set(sx * 1.1, 2.86, 0);
        add(w, BOX, mSec, 0.8, 0.06, 0.5, sx * 0.4, 0.1, 0, 0, 0, sx * 0.35);
        add(w, OCT, mGlow, 0.12, 0.12, 0.12, sx * 0.74, 0.05, 0);
      }
      const t = tailPivot(g, 0, 2.36, 0);
      for (let i = 0; i < 6; i++) {
        const a = i * 1.047 + 0.3;
        add(t, CYL, i % 2 ? mSec : mMain, 0.085, 1.42 - (i % 2) * 0.24, 0.085, Math.cos(a) * 0.6, -0.7, Math.sin(a) * 0.6, Math.sin(a) * 0.22, 0, Math.cos(a) * 0.22);
        add(t, OCT, mGlow, 0.11, 0.16, 0.11, Math.cos(a) * 0.78, -1.46 + (i % 2) * 0.16, Math.sin(a) * 0.78);
      }
      height = 4.2;
      break;
    }
    // ---------------- Harvest: Cornucopia, the Straw-Hat Scarecrow ----------------
    case 'scarecrow': {
      const b = new THREE.Group(); b.name = 'body'; g.add(b);
      add(b, BOX, mMain, 0.98, 1.28, 0.56, 0, 2.14, 0);
      add(b, BOX, mSec, 0.72, 0.74, 0.62, 0, 1.86, 0.02);
      add(b, BOX, mDark, 1.02, 0.12, 0.6, 0, 1.48, 0);
      for (const sx of [-1, 1]) add(b, BOX, mSec, 0.1, 0.86, 0.62, sx * 0.26, 2.06, 0.01);
      for (const sx of [-1, 1]) add(b, SPH, mGlow, 0.07, 0.07, 0.05, sx * 0.26, 2.28, 0.34);
      // husk ring around the glowing grain heart
      for (let i = 0; i < 7; i++) add(b, CONE, i % 2 ? mMain : mSec, 0.15, 0.42, 0.08, Math.cos(i * 0.898) * 0.36, 2.12 + Math.sin(i * 0.898) * 0.36, 0.34, 0, 0, i * 0.898 - Math.PI / 2 + Math.PI);
      weak(GEO_ROUNDED, 0.27, 0.31, 0.16, 0, 2.12, 0.42); // Grain Heart
      // straw tufts at the collar and hem
      for (let i = 0; i < 9; i++) { add(b, CONE, mSec, 0.08, 0.3, 0.08, -0.44 + i * 0.11, 1.38, 0, Math.PI, 0, (i - 4) * 0.12); add(b, CONE, mSec, 0.07, 0.26, 0.07, -0.4 + i * 0.1, 2.74, 0, 0, 0, (i - 4) * 0.1); }
      // pumpkin head
      add(b, SPH, mSec, 0.52, 0.46, 0.5, 0, 3.06, 0.02);
      add(b, CYL, mDark, 0.08, 0.24, 0.08, 0, 3.52, 0.02);
      for (const sx of [-1, 1]) add(b, CONE, mGlow, 0.13, 0.2, 0.07, sx * 0.2, 3.12, 0.46, 0, 0, Math.PI);
      for (let i = 0; i < 3; i++) add(b, BOX, mGlow, 0.16, 0.12, 0.06, -0.22 + i * 0.22, 2.88 + (i % 2) * 0.05, 0.46);
      // straw hat
      add(b, CYL, mMain, 0.96, 0.07, 0.96, 0, 3.36, 0.02);
      add(b, CONE, mMain, 0.56, 0.5, 0.56, 0, 3.62, 0.02);
      add(b, TOR, mSec, 0.52, 0.52, 0.52, 0, 3.44, 0.02, Math.PI / 2, 0, 0);
      leg(g, 0, -0.3, 1.42, 0, 1.42, 0.13, mDark, mSec); leg(g, 1, 0.3, 1.42, 0, 1.42, 0.13, mDark, mSec);
      for (const sx of [-1, 1]) {
        const a = armPivot(g, sx < 0 ? 0 : 1, sx * 0.68, 2.6, 0);
        add(a, BOX, mMain, 0.34, 0.3, 0.36, 0, 0, 0);
        add(a, CYL, mMain, 0.16, 0.9, 0.16, 0, -0.52, 0);
        for (let i = 0; i < 4; i++) add(a, CONE, mSec, 0.08, 0.34, 0.08, sx * (-0.12 + i * 0.08), -1.02, 0, 2.8 + i * 0.2, 0, 0);
        if (sx > 0) { // pitchfork in the right hand
          add(a, CYL, mDark, 0.06, 2.6, 0.06, 0.16, -0.5, 0.3, -0.25, 0, 0);
          add(a, BOX, mDark, 0.5, 0.1, 0.1, 0.16, 0.64, 1.02, -0.25, 0, 0);
          for (let i = 0; i < 3; i++) add(a, CONE, mSec, 0.07, 0.56, 0.07, 0.16 + (i - 1) * 0.2, 0.92, 1.14, -0.25, 0, 0);
        } else add(a, SPH, mSec, 0.18, 0.18, 0.18, 0, -1.06, 0);
      }
      height = 3.9;
      break;
    }
    // ---------------- Halloween: Hollow, the Great Jack-o'-Lantern ----------------
    case 'jackolantern': {
      const b = new THREE.Group(); b.name = 'body'; g.add(b);
      add(b, SPH, mMain, 1.38, 1.12, 1.28, 0, 1.86, 0);
      add(b, SPH, mSec, 1.3, 1.04, 1.2, 0, 1.86, -0.06);
      add(b, BOX, mDark, 2.2, 0.14, 2.0, 0, 2.72, 0);
      // carved face (glowing)
      for (const sx of [-1, 1]) {
        add(b, CONE, mGlow, 0.26, 0.36, 0.1, sx * 0.46, 2.16, 1.14, 0, 0, Math.PI);
        add(b, CONE, mGlow, 0.12, 0.18, 0.08, sx * 0.46, 2.36, 1.12);
      }
      add(b, SPH, mGlow, 0.12, 0.1, 0.08, 0, 2.02, 1.24);
      for (let i = 0; i < 5; i++) add(b, BOX, mGlow, i === 2 ? 0.34 : 0.24, 0.18, 0.08, -0.6 + i * 0.3, 1.62 + (i % 2) * 0.12, 1.16, 0, (i - 2) * -0.12, 0);
      // ribs
      for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) add(b, BOX, mMain, 0.34, 0.1, 1.7, sx * (0.42 + i * 0.32), 2.58 - i * 0.1, 0, 0, 0, sx * -0.25);
      // lifted lid, candle and flame (weak point)
      add(b, CYL, mLight, 0.26, 0.5, 0.26, 0, 2.9, 0);
      weak(CONE, 0.26, 0.6, 0.26, 0, 3.36, 0); // Candle Flame
      add(b, CONE, mMain, 0.86, 0.4, 0.86, 0, 3.74, -0.2, 0.18, 0, 0);
      add(b, CYL, mSec, 0.12, 0.4, 0.12, 0, 4.06, -0.32, 0.18, 0, 0);
      for (let i = 0; i < 4; i++) { const sx = i % 2 === 0 ? -1 : 1, z = i < 2 ? 0.5 : -0.5; leg(g, i, sx * 0.72, 0.82, z, 0.86, 0.14, mDark, mSec, sx * 0.22); }
      for (const sx of [-1, 1]) {
        const a = armPivot(g, sx < 0 ? 0 : 1, sx * 1.24, 2.1, 0.1);
        add(a, CYL, mMain, 0.15, 1.1, 0.15, sx * 0.14, -0.5, 0.08, 0, 0, sx * 0.35);
        add(a, SPH, mGlow, 0.16, 0.14, 0.16, sx * 0.34, -1.04, 0.14);
        add(a, SPH, mSec, 0.22, 0.1, 0.3, sx * 0.5, -0.62, 0.1, 0, 0, sx * 0.5);
        for (let i = 0; i < 3; i++) add(a, CONE, mDark, 0.07, 0.24, 0.07, sx * (0.24 + i * 0.1), -0.3 - i * 0.3, 0.12, 0, 0, sx * -1.0);
      }
      height = 3.9;
      break;
    }
    // ---------------- First Frost: Rimeclaw, the Frost Wolf ----------------
    case 'frostwolf': {
      const b = new THREE.Group(); b.name = 'body'; g.add(b);
      add(b, SPH, mMain, 0.76, 0.8, 1.4, 0, 1.9, -0.1);
      add(b, SPH, mLight, 0.68, 0.72, 0.56, 0, 1.94, 0.82);
      add(b, CYL, mMain, 0.34, 0.8, 0.34, 0, 2.42, 1.1, 0.6, 0, 0);
      add(b, SPH, mMain, 0.4, 0.36, 0.52, 0, 2.72, 1.48);
      add(b, BOX, mDark, 0.28, 0.2, 0.4, 0, 2.58, 1.88);
      add(b, BOX, mLight, 0.24, 0.12, 0.3, 0, 2.46, 1.9);
      eyes(b, 0.19, 2.82, 1.86, 0.08);
      for (const sx of [-1, 1]) {
        add(b, CONE, mMain, 0.13, 0.46, 0.1, sx * 0.26, 3.06, 1.36, -0.25, 0, sx * -0.35);
        add(b, CONE, mSec, 0.07, 0.3, 0.07, sx * 0.26, 3.02, 1.42, -0.25, 0, sx * -0.35);
        add(b, CONE, mLight, 0.045, 0.2, 0.045, sx * 0.12, 2.42, 2.0, 2.6, 0, 0);
      }
      for (let i = 0; i < 5; i++) { add(b, CONE, mSec, 0.14, 0.5, 0.14, 0, 2.68 - Math.abs(i - 2) * 0.04, 0.66 - i * 0.36, -0.35, 0, 0); add(b, OCT, mGlow, 0.08, 0.14, 0.08, 0, 2.98 - Math.abs(i - 2) * 0.04, 0.6 - i * 0.36); }
      leg(g, 0, -0.44, 1.28, 0.82, 1.3, 0.18, mMain, mDark); leg(g, 1, 0.44, 1.28, 0.82, 1.3, 0.18, mMain, mDark);
      leg(g, 2, -0.48, 1.28, -0.86, 1.32, 0.19, mMain, mDark); leg(g, 3, 0.48, 1.28, -0.86, 1.32, 0.19, mMain, mDark);
      const t = tailPivot(g, 0, 2.04, -1.4);
      add(t, CYL, mMain, 0.2, 0.95, 0.2, 0, 0.3, -0.3, 0.85, 0, 0);
      add(t, SPH, mLight, 0.2, 0.24, 0.2, 0, 0.74, -0.58);
      add(t, OCT, mSec, 0.16, 0.3, 0.16, 0, 1.0, -0.7); add(t, OCT, mSec, 0.12, 0.24, 0.12, 0.16, 0.9, -0.86);
      weak(OCT, 0.3, 0.46, 0.3, 0, 1.24, -0.78); // Frost Tail Tip
      height = 3.6;
      break;
    }
    default: { // safe fallback: a simple ice golem so an unknown kit still renders
      const b = new THREE.Group(); b.name = 'body'; g.add(b);
      add(b, BOX, mMain, 1.4, 1.3, 0.95, 0, 2.2, 0); add(b, BOX, mMain, 0.56, 0.52, 0.56, 0, 3.2, 0.04);
      add(b, BOX, mEye, 0.4, 0.1, 0.06, 0, 3.26, 0.33);
      weak(GEO_ROUNDED, 0.3, 0.3, 0.2, 0, 2.2, 0.52);
      leg(g, 0, -0.46, 1.16, 0, 1.16, 0.34, mDark, mMain); leg(g, 1, 0.46, 1.16, 0, 1.16, 0.34, mDark, mMain);
      break;
    }
  }
  g.scale.setScalar(scale);
  const refs = collectRefs(g, floats, height);
  refs.floatBase = g.position.y;
  return refs;
}
