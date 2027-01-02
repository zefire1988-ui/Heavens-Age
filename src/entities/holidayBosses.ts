// Holiday boss models, built on the same 8 creature rigs as world and dungeon bosses: same geometry helpers,
// same socketed horns/antlers/claws/wings, same 4K material sets, plus each boss's signature prop and one glowing
// 'weak' mesh. Every kit exposes named 'body', 'leg*', 'arm*', optional 'wing*' / 'tail' nodes.
import * as THREE from 'three';
import { CONE, OCT, collectRefs, type CreatureRefs } from './creatures';
import { makeKitMats, PartBag, type Slot } from './creatureKitBase';
import { buildCreatureRig } from './creatureKits';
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

interface HolidayLook { body: MonsterBody; family: MonsterFamily; role: string; parts: string[]; height: number; }
// Each holiday kit maps onto one of the eight world-boss rigs, so it gets the full geometry treatment.
const HOLIDAY_LOOK: Record<string, HolidayLook> = {
  stag: { body: 'quad', family: 'frost', role: 'guardian', parts: ['horns', 'spikes', 'crystals', 'mane'], height: 3.7 },
  clockdrake: { body: 'flyer', family: 'astral', role: 'caster', parts: ['wings', 'horns', 'tail', 'spikes'], height: 3.9 },
  rosegolem: { body: 'golem', family: 'forest', role: 'guardian', parts: ['armor', 'spikes', 'crystals'], height: 4.2 },
  eggtortoise: { body: 'quad', family: 'forest', role: 'guardian', parts: ['armor', 'crystals', 'tail'], height: 3.4 },
  bellgolem: { body: 'golem', family: 'ember', role: 'guardian', parts: ['armor', 'spikes'], height: 4.0 },
  suncrab: { body: 'insect', family: 'sun', role: 'guardian', parts: ['crystals', 'armor', 'tail'], height: 3.2 },
  lanternwyrm: { body: 'serpent', family: 'astral', role: 'caster', parts: ['spikes', 'crystals', 'tail'], height: 3.9 },
  starjelly: { body: 'elemental', family: 'astral', role: 'caster', parts: ['crown', 'crystals', 'tail'], height: 3.4 },
  scarecrow: { body: 'biped', family: 'forest', role: 'caster', parts: ['crown', 'weapon', 'spikes'], height: 3.5 },
  jackolantern: { body: 'golem', family: 'ember', role: 'brute', parts: ['spikes', 'crystals', 'armor'], height: 3.9 },
  frostwolf: { body: 'quad', family: 'frost', role: 'skirmisher', parts: ['spikes', 'crystals', 'mane', 'tail'], height: 3.6 }
};
const FALLBACK_LOOK: HolidayLook = { body: 'golem', family: 'astral', role: 'guardian', parts: ['armor'], height: 3.6 };

export function buildHolidayBoss(kit: string, palette: [number, number, number], scale: number): CreatureRefs {
  const look = HOLIDAY_LOOK[kit] ?? FALLBACK_LOOK;
  const [c0, c1, c2] = palette;
  const km = makeKitMats([c0, c1, c2], look.family, look.body);
  const built = buildCreatureRig(
    { body: look.body, parts: look.parts, palette: [c0, c1, c2], scale: 1, family: look.family, role: look.role },
    km
  );
  const g = built.group;
  const mWeak = weakMat(c1, c2);
  const body = g.getObjectByName('body') as THREE.Object3D;
  const head = (g.getObjectByName('head') as THREE.Object3D | undefined) ?? body;
  const tail = g.getObjectByName('tail') as THREE.Object3D | undefined;

  // Accessories are built with the same PartBag helpers as the rig, using the rig's own material slots.
  const accessory = (node: THREE.Object3D, fill: (b: PartBag) => void): void => {
    const b = new PartBag(km, node);
    fill(b);
    b.build();
  };
  const weak = (geo: THREE.BufferGeometry, sx: number, sy: number, sz: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, parent: THREE.Object3D = body): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mWeak);
    m.name = 'weak';
    m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.rotation.set(rx, ry, rz);
    m.castShadow = false; m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const glowOct = (b: PartBag, sx: number, sy: number, sz: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, slot: Slot = 'glow'): void => {
    b.oct(slot, sx, sy, sz, x, y, z, rx, ry, rz);
  };

  switch (kit) {
    // ---------------- Winter: Frostmane, the Ice-Antler Stag ----------------
    case 'stag': {
      accessory(body, (b) => {
        b.ell('hide', 0.5, 0.15, 0.72, 0, 2.08, -0.06); // snow blanket on the back
        for (let i = 0; i < 4; i++) glowOct(b, 0.11, 0.27, 0.11, (i - 1.5) * 0.24, 2.2, 0.46 - Math.abs(i - 1.5) * 0.22, -0.3, 0, 0.15);
        for (let i = 0; i < 4; i++) b.oct('bronze', 0.07, 0.12, 0.07, 0, 2.22, 0.32 - i * 0.28);
      });
      weak(OCT, 0.3, 0.34, 0.24, 0, 1.9, 1.26); // Frost Heart in the chest
      break;
    }
    // ---------------- New Year: Chronos, the Midnight Clock-Drake ----------------
    case 'clockdrake': {
      accessory(body, (b) => {
        b.tor('metal', 0.42, 0.42, 0.46, 0, 2.3, 0.84);
        b.cyl('dark', 0.37, 0.06, 0.37, 0, 2.3, 0.82, Math.PI / 2, 0, 0);
        b.box('bronze', 0.05, 0.28, 0.04, 0, 2.41, 0.87);
        b.box('bronze', 0.2, 0.05, 0.04, 0.08, 2.32, 0.87, 0, 0, 0.35);
        b.oct('bronze', 0.07, 0.07, 0.05, 0, 2.3, 0.88);
        for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; glowOct(b, 0.045, 0.06, 0.04, Math.cos(a) * 0.39, 2.3 + Math.sin(a) * 0.39, 0.87); }
      });
      weak(OCT, 0.22, 0.28, 0.14, 0, 2.3, 0.92); // Midnight Dial
      break;
    }
    // ---------------- Spring: Rosalind, the Rose Golem ----------------
    case 'rosegolem': {
      accessory(body, (b) => {
        // Rose bloom carved into the chest, layered petals with a glowing heart.
        b.ell('hide', 0.46, 0.4, 0.2, 0, 2.34, 0.48);
        for (let i = 0; i < 6; i++) {
          const a = i * Math.PI / 3;
          b.cone(i % 2 ? 'hide' : 'skin', 0.17, 0.36, 0.1, Math.cos(a) * 0.36, 2.34 + Math.sin(a) * 0.3, 0.58, 0.45, 0, a - Math.PI / 2);
        }
        for (const sx of [-1, 1]) {
          b.cone('hide', 0.12, 0.32, 0.08, sx * 0.68, 2.5, 0.28, 0.2, 0, sx * 0.9);
        }
        b.tor('bronze', 0.32, 0.32, 0.32, 0, 2.34, 0.56, 0.1, 0, 0);
      });
      weak(OCT, 0.26, 0.28, 0.2, 0, 2.34, 0.66); // Rose Heart
      break;
    }
    // ---------------- Easter: Shellby, the Golden Egg Tortoise ----------------
    case 'eggtortoise': {
      accessory(body, (b) => {
        b.ell('metal', 0.7, 0.52, 0.86, 0, 2.2, -0.14); // golden egg shell on the back
        b.tor('bronze', 0.66, 0.5, 0.62, 0, 2.24, -0.14, Math.PI / 2, 0, 0);
        overShell(b, glowOct);
      });
      weak(OCT, 0.28, 0.36, 0.26, 0, 2.66, 0.18, 0.15, 0, 0); // Golden Egg
      break;
    }
    // ---------------- Summer: Bellringer, the Sun Bell Golem ----------------
    case 'bellgolem': {
      accessory(body, (b) => {
        b.ell('metal', 0.3, 0.34, 0.26, 0, 2.22, 0.68); // bronze bell in the chest
        b.tor('bronze', 0.3, 0.3, 0.3, 0, 2.04, 0.7, Math.PI / 2, 0, 0);
        b.cone('bronze', 0.1, 0.18, 0.1, 0, 1.94, 0.7);
        b.tor('metal', 0.46, 0.46, 0.5, 0, 2.22, 0.5, 0.1, 0, 0);
        for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; glowOct(b, 0.07, 0.11, 0.06, Math.cos(a) * 0.44, 2.42 + Math.sin(a) * 0.3, 0.54); }
      });
      weak(OCT, 0.2, 0.24, 0.16, 0, 2.2, 0.82); // Bell Clapper
      break;
    }
    // ---------------- Midsummer: Solara, the Sun Wheel Crab ----------------
    case 'suncrab': {
      accessory(body, (b) => {
        b.tor('metal', 0.62, 0.62, 0.62, 0, 1.84, -0.48, 0.22, 0, 0);
        b.tor('bronze', 0.4, 0.4, 0.4, 0, 1.84, -0.56, 0.22, 0, 0);
        for (let i = 0; i < 8; i++) {
          const a = i * Math.PI / 4;
          b.cone('bronze', 0.08, 0.34, 0.08, Math.cos(a) * 0.78, 1.84 + Math.sin(a) * 0.68, -0.52, 0.22, 0, a - Math.PI / 2);
        }
      });
      weak(OCT, 0.24, 0.28, 0.16, 0, 1.84, -0.62, 0.22, 0, 0); // Sun Hub
      break;
    }
    // ---------------- Autumn: Lumen, the Lantern Wyrm ----------------
    case 'lanternwyrm': {
      accessory(body, (b) => {
        for (let i = 0; i < 4; i++) {
          const sx = i % 2 ? 1 : -1;
          const x = sx * 0.34, y = 1.24 + i * 0.46, z = 0.02;
          b.tor('bronze', 0.11, 0.11, 0.11, x, y, z + 0.05);
          glowOct(b, 0.13, 0.17, 0.13, x, y - 0.02, z + 0.09);
          b.box('bronze', 0.03, 0.2, 0.03, x, y + 0.2, z);
        }
        b.tor('bronze', 0.22, 0.22, 0.22, 0, 2.6, 0.36, 0.2, 0, 0);
      });
      weak(OCT, 0.25, 0.32, 0.23, 0, 2.58, 0.46, 0.15, 0, 0); // Heart Lantern
      break;
    }
    // ---------------- Starfall: Comet, the Star Jelly ----------------
    case 'starjelly': {
      accessory(body, (b) => {
        for (let i = 0; i < 6; i++) {
          const a = i * Math.PI / 3;
          b.oct('bronze', 0.08, 0.14, 0.08, Math.cos(a) * 0.86, 2.26 + Math.sin(a * 2) * 0.26, Math.sin(a) * 0.78);
          glowOct(b, 0.07, 0.11, 0.07, Math.cos(a) * 0.86, 2.3 + Math.sin(a * 2) * 0.26, Math.sin(a) * 0.78, 0, a, 0.2);
        }
        b.tor('bronze', 0.5, 0.5, 0.54, 0, 2.24, 0.1, Math.PI / 2 + 0.2, 0, 0);
        for (let i = 0; i < 5; i++) {
          const a = i * Math.PI * 2 / 5;
          b.oct('glow', 0.1, 0.16, 0.1, Math.cos(a) * 0.9, 1.72, Math.sin(a) * 0.7, 0.2, a, 0.2);
        }
      });
      weak(OCT, 0.26, 0.3, 0.22, 0, 2.24, 0.6); // Comet Core
      break;
    }
    // ---------------- Harvest: Cornucopia, the Straw-Hat Scarecrow ----------------
    case 'scarecrow': {
      accessory(head, (b) => {
        // Wide straw hat with a woven brim.
        b.cyl('hide', 0.72, 0.12, 0.72, 0, 0.48, 0);
        b.cyl('hide', 0.38, 0.1, 0.38, 0, 0.58, 0, 0, 0, 0);
        b.cone('hide', 0.36, 0.42, 0.36, 0, 0.8, 0);
        b.tor('cloth', 0.4, 0.4, 0.42, 0, 0.62, 0, Math.PI / 2, 0, 0);
        b.tor('cloth', 0.7, 0.7, 0.72, 0, 0.49, 0, Math.PI / 2, 0, 0);
        for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; b.box('hide', 0.05, 0.05, 0.34, Math.cos(a) * 0.5, 0.5, Math.sin(a) * 0.5, 0, a, 0.18); }
      });
      accessory(body, (b) => {
        for (const sx of [-1, 1]) b.cone('hide', 0.2, 0.4, 0.16, sx * 0.5, 2.32, 0.02, 0.3, 0, sx * 0.7); // straw shoulders
      });
      weak(OCT, 0.25, 0.28, 0.18, 0, 2.08, 0.54); // Grain Heart
      break;
    }
    // ---------------- Halloween: Hollow, the Great Jack-o'-Lantern ----------------
    case 'jackolantern': {
      accessory(head, (b) => {
        // Carved pumpkin shell around the skull, with glowing eyes and a jagged grin.
        b.ell('skin', 0.44, 0.4, 0.42, 0, 0.18, 0.04);
        for (const sx of [-1, 1]) {
          b.ell('hide', 0.16, 0.4, 0.42, sx * 0.24, 0.18, 0.04);
          b.oct('glow', 0.1, 0.12, 0.05, sx * 0.17, 0.24, 0.44, 0.1, 0, sx * -0.35);
        }
        b.ell('dark', 0.14, 0.1, 0.06, 0, 0.08, 0.44);
        for (let i = 0; i < 4; i++) b.box('glow', 0.11, 0.07, 0.05, -0.18 + i * 0.12, 0.02 + (i % 2) * 0.03, 0.45, 0, 0, (i - 1.5) * 0.15);
        b.cone('dark', 0.06, 0.2, 0.06, 0, 0.62, -0.02, 0.15, 0, 0.2); // stem
      });
      weak(CONE, 0.16, 0.34, 0.16, 0, 0.86, 0.02, 0, 0, 0, head); // Candle Flame
      break;
    }
    // ---------------- First Frost: Rimeclaw, the Frost Wolf ----------------
    case 'frostwolf': {
      accessory(body, (b) => {
        for (let i = 0; i < 5; i++) glowOct(b, 0.1, 0.26, 0.1, 0, 2.24, 0.66 - i * 0.36, -0.35, 0, 0);
        b.ell('hide', 0.42, 0.13, 0.62, 0, 2.06, -0.1);
      });
      const tailNode = tail ?? body;
      accessory(tailNode, (b) => {
        for (let i = 0; i < 3; i++) glowOct(b, 0.11, 0.22, 0.11, 0, 0.22 + i * 0.1, -0.5 - i * 0.22, -0.4, 0, 0);
      });
      weak(OCT, 0.3, 0.44, 0.3, 0, 0.44, -1.14, 0, 0, 0, tailNode); // Frost Tail Tip
      break;
    }
    default: {
      weak(OCT, 0.3, 0.3, 0.24, 0, 2.2, 0.6); // fallback weak point
      break;
    }
  }

  g.scale.setScalar(scale);
  g.userData.holidayKit = kit;
  g.userData.rig = { ...(g.userData.rig ?? {}), holidayKit: kit };
  const refs = collectRefs(g, built.floats, look.height);
  refs.floatBase = built.baseY;
  return refs;
}

// Painted golden-egg spots on the tortoise shell (kept as a small helper so the case stays readable).
function overShell(b: PartBag, glowOct: (b: PartBag, sx: number, sy: number, sz: number, x: number, y: number, z: number, rx?: number, ry?: number, rz?: number, slot?: Slot) => void): void {
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3;
    glowOct(b, 0.1, 0.13, 0.06, Math.cos(a) * 0.44, 2.22 + Math.sin(a) * 0.32, -0.14 + Math.sin(a) * 0.3, 0.2, 0, 0);
  }
}
