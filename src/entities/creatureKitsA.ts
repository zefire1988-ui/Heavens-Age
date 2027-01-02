// Biped and undead creature rigs: heavy gold-and-bronze plate, layered hide and cloth, a detailed head with jaw
// and teeth, jointed limbs with claws, a weapon held in a real hand grip and a strapped shield.
import { addClaws, addCrown, addFamilyAccents, addHead, buildShield, buildWeapon, horn, wingSocket, type Kit, type Slot, weaponKindForRole } from './creatureKitBase';

export function buildHumanoid(K: Kit, skeletal: boolean): void {
  const body = K.bodyBag;
  const armor = K.has('armor');
  const cloth = K.has('armor') || K.has('crown') || K.role === 'caster' || K.role === 'guardian';
  const skin: Slot = skeletal ? 'dark' : 'skin';
  const hasShield = K.has('shield');
  const wKind = K.has('weapon') ? weaponKindForRole(K.role) : 'claw';

  // ---------------- Legs (named leg0 left, leg1 right) ----------------
  for (const side of [-1, 1]) {
    const leg = K.node('leg' + (side < 0 ? 0 : 1), K.g, side * 0.26, 1.32, 0);
    if (skeletal) {
      leg.cyl('bone', 0.12, 0.62, 0.12, 0, -0.32, 0);
      leg.ell('bone', 0.15, 0.15, 0.15, 0, -0.64, 0.02);
      leg.cyl('bone', 0.095, 0.56, 0.095, 0, -0.95, 0.01);
      leg.ell('bone', 0.12, 0.07, 0.2, 0, -1.24, 0.09);
      leg.ell('dark', 0.16, 0.1, 0.24, 0, -1.28, 0.13);
      leg.tor('cloth', 0.12, 0.12, 0.12, 0, -1.02, 0.02, Math.PI / 2, 0, 0);
      addClaws(leg, 0, -1.27, 0.28, 3, 0.22, 0.17, 0.05);
      if (armor) { leg.ell('metal', 0.18, 0.28, 0.13, 0, -0.92, 0.11); leg.box('metal', 0.24, 0.06, 0.26, 0, -0.68, 0.03); }
    } else {
      leg.ell('hide', 0.23, 0.36, 0.25, 0, -0.32, 0);
      leg.ell('hide', 0.2, 0.2, 0.21, 0, -0.64, 0.03);
      leg.ell('hide', 0.18, 0.33, 0.2, 0, -0.94, 0.01);
      leg.ell('hide', 0.22, 0.13, 0.34, 0, -1.2, 0.1);
      leg.box('dark', 0.32, 0.05, 0.36, 0, -1.31, 0.1);
      addClaws(leg, 0, -1.23, 0.3, 3, 0.24, 0.16, 0.05);
      // Fur tufts on the thighs.
      leg.cone('hide', 0.14, 0.3, 0.12, side * 0.16, -0.34, -0.06, 0.4, 0, side * 0.35);
      if (armor) {
        leg.ell('metal', 0.2, 0.3, 0.15, 0, -0.94, 0.12);
        leg.box('metal', 0.26, 0.06, 0.3, 0, -0.7, 0.04);
        leg.ell('metal', 0.22, 0.18, 0.3, 0, -1.02, 0.06);
      }
    }
  }

  // ---------------- Pelvis, torso, spine ----------------
  if (skeletal) {
    body.ell('bone', 0.36, 0.2, 0.24, 0, 1.42, 0);
    for (const sx of [-1, 1]) body.ell('bone', 0.16, 0.16, 0.2, sx * 0.28, 1.42, 0);
    for (let i = 0; i < 5; i++) body.ell('bone', 0.1 - i * 0.008, 0.09, 0.1, 0, 1.55 + i * 0.16, -0.04);
    // Exposed ribcage.
    for (let i = 0; i < 4; i++) {
      const y = 1.78 + i * 0.14, w = 0.46 - i * 0.045;
      body.tor('bone', w, 0.22, 0.24, 0, y, 0.02, Math.PI / 2, 0, 0);
      body.ell('dark', 0.09, 0.08, 0.08, 0, y, 0.26);
    }
    body.ell('dark', 0.38, 0.36, 0.2, 0, 2.12, -0.16);
  } else {
    body.ell('hide', 0.4, 0.28, 0.32, 0, 1.42, 0);
    body.ell('skin', 0.38, 0.4, 0.32, 0, 1.78, 0.02);
    body.ell('skin', 0.5, 0.44, 0.38, 0, 2.12, 0.02);
    body.ell('hide', 0.44, 0.44, 0.26, 0, 2.12, -0.12);
    // Spine ridge plates.
    for (let i = 0; i < 4; i++) body.cone('hide', 0.09, 0.3, 0.12, 0, 1.68 + i * 0.2, -0.36, -0.5, 0, 0);
    // Scar lines across the flank.
    body.box('dark', 0.03, 0.26, 0.02, 0.3, 1.84, 0.29, 0, 0, 0.45);
    body.box('dark', 0.03, 0.2, 0.02, -0.33, 1.75, 0.24, 0, 0, -0.3);
    body.box('dark', 0.03, 0.22, 0.02, 0.2, 2.02, 0.37, 0, 0, -0.5);
  }
  // Readable shoulder, neck and hip mass: trapezius wedges, a thick neck root and glute/hip caps.
  if (skeletal) {
    for (const sx of [-1, 1]) body.ell('dark', 0.25, 0.15, 0.22, sx * 0.28, 2.34, -0.06);
    body.ell('dark', 0.25, 0.2, 0.24, 0, 2.4, -0.02);
    for (const sx of [-1, 1]) body.ell('dark', 0.22, 0.18, 0.24, sx * 0.3, 1.42, -0.04);
  } else {
    for (const sx of [-1, 1]) body.ell('hide', 0.27, 0.21, 0.27, sx * 0.3, 2.38, -0.04);
    body.ell('hide', 0.27, 0.22, 0.27, 0, 2.44, 0);
    for (const sx of [-1, 1]) { body.ell('skin', 0.25, 0.21, 0.27, sx * 0.53, 2.3, 0.02); body.ell('hide', 0.25, 0.22, 0.27, sx * 0.28, 1.42, -0.05); }
  }
  // Belt with a gold buckle and glowing gem.
  body.box('cloth', 0.8, 0.13, 0.58, 0, 1.52, 0);
  body.box('bronze', 0.2, 0.17, 0.08, 0, 1.52, 0.32);
  body.oct('glow', 0.08, 0.09, 0.05, 0, 1.52, 0.38);

  // ---------------- Chest armour or leather harness ----------------
  if (armor) {
    body.ell('metal', 0.49, 0.41, 0.25, 0, 2.12, 0.22);
    for (const sx of [-1, 1]) body.ell('metal', 0.26, 0.24, 0.16, sx * 0.21, 2.2, 0.31);
    body.box('bronze', 0.085, 0.44, 0.09, 0, 2.07, 0.4);
    body.box('bronze', 0.86, 0.075, 0.12, 0, 2.34, 0.28, -0.18, 0, 0);
    body.tor('metal', 0.27, 0.27, 0.32, 0, 2.54, 0.03, Math.PI / 2, 0, 0);
    body.oct('glow', 0.085, 0.1, 0.055, 0, 2.16, 0.45);
    // Layered pauldrons with bronze rims and gems.
    for (const sx of [-1, 1]) {
      body.ell('metal', 0.28, 0.23, 0.32, sx * 0.62, 2.36, 0);
      body.ell('metal', 0.24, 0.15, 0.28, sx * 0.69, 2.2, 0);
      body.tor('bronze', 0.23, 0.23, 0.25, sx * 0.67, 2.31, 0, 0.2, 0, sx * 0.25);
      body.oct('glow', 0.065, 0.09, 0.055, sx * 0.62, 2.4, 0.28);
      body.box('bronze', 0.22, 0.2, 0.24, sx * 0.63, 2.27, -0.13);
    }
    // Tassets and faulds.
    for (const sx of [-1, 1]) {
      body.ell('metal', 0.23, 0.3, 0.14, sx * 0.25, 1.22, 0.22, -0.12, 0, 0);
      body.box('bronze', 0.27, 0.06, 0.16, sx * 0.25, 0.95, 0.25, -0.12, 0, 0);
      body.ell('metal', 0.2, 0.26, 0.14, sx * 0.28, 1.24, -0.2, 0.12, 0, 0);
    }
  } else {
    // Leather cuirass and crossed straps.
    body.ell('hide', 0.52, 0.34, 0.14, 0, 2.1, 0.28);
    body.box('cloth', 0.1, 0.94, 0.07, 0.08, 2.05, 0.39, 0, 0, 0.6);
    body.box('cloth', 0.1, 0.94, 0.07, -0.08, 2.05, 0.39, 0, 0, -0.6);
    body.ell('bronze', 0.11, 0.11, 0.07, 0, 2.06, 0.43);
    body.oct('glow', 0.055, 0.07, 0.04, 0, 2.06, 0.47);
    for (const sx of [-1, 1]) body.ell('hide', 0.23, 0.14, 0.24, sx * 0.52, 2.36, 0.02);
  }
  if (cloth) {
    // Cloth tabard with a gold hem and rune.
    body.box('cloth', 0.38, 0.86, 0.06, 0, 1.02, 0.35);
    body.box('bronze', 0.42, 0.08, 0.07, 0, 0.56, 0.36);
    body.oct('glow', 0.055, 0.09, 0.03, 0, 1.12, 0.395);
    body.box('cloth', 0.44, 0.8, 0.06, 0, 1.04, -0.3);
    body.box('bronze', 0.46, 0.07, 0.07, 0, 0.62, -0.31);
  }
  if (K.role === 'caster' && !armor) {
    // Robe skirt panels around the hips.
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3;
      body.box('cloth', 0.24, 0.82, 0.05, Math.sin(a) * 0.36, 1.0, Math.cos(a) * 0.3 + 0.02, 0, a, 0);
    }
  }

  // ---------------- Neck and head ----------------
  body.cyl(skin, 0.2, 0.28, 0.2, 0, 2.5, 0.04);
  for (let i = 0; i < 5; i++) body.tor('bronze', 0.21, 0.21, 0.21, 0, 2.44 + i * 0.035, 0.04, Math.PI / 2, 0, 0);
  const { head } = addHead(K, K.body, 0, 2.78, 0.08, { skeletal, ears: skeletal ? 'none' : 'wolf', scale: 1.2 });
  if (K.has('horns')) {
    for (const sx of [-1, 1]) horn(head, 'bone', sx * 0.2, 0.28, 0.02, 0.78, 0.085, sx, 0.6, 0.4);
  }
  if (K.has('crown')) addCrown(head, 1.2, 0.3, 0.02);
  if (K.has('mane') || skeletal) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      body.cone('hide', 0.14, 0.34, 0.12, Math.cos(a) * 0.38, 2.5, 0.02 + Math.sin(a) * 0.28, 0.35 * Math.sin(a), 0, -0.5 * Math.cos(a));
    }
  }
  if (skeletal) {
    head.ell('dark', 0.07, 0.1, 0.05, 0.16, -0.06, 0.22); // decayed patches
    head.box('dark', 0.025, 0.2, 0.02, -0.12, 0.24, 0.28, 0, 0, 0.5); // skull crack
  }

  // ---------------- Arms (arm0 left, arm1 right) ----------------
  for (const side of [-1, 1]) {
    const idx = side < 0 ? 0 : 1;
    const arm = K.node('arm' + idx, K.body, side * 0.58, 2.26, 0.02);
    if (skeletal) {
      arm.ell('bone', 0.17, 0.17, 0.17, 0, 0, 0);
      arm.cyl('bone', 0.085, 0.5, 0.085, 0, -0.28, 0);
      arm.ell('bone', 0.115, 0.115, 0.115, 0, -0.55, 0.03);
      arm.cyl('bone', 0.075, 0.46, 0.075, 0, -0.78, 0.13, -0.3, 0, 0);
      arm.ell('bone', 0.13, 0.12, 0.15, 0, -1.02, 0.25);
      addClaws(arm, 0, -1.1, 0.33, 4, 0.24, 0.17, 0.05, 1);
      if (armor) { arm.ell('metal', 0.19, 0.15, 0.19, 0, 0.02, 0); arm.tor('metal', 0.18, 0.18, 0.2, 0, 0.02, 0, 0.3, 0, 0); arm.ell('metal', 0.17, 0.23, 0.18, 0, -0.78, 0.13); }
    } else {
      arm.ell('skin', 0.22, 0.22, 0.22, 0, 0, 0);
      arm.ell('hide', 0.18, 0.34, 0.18, 0, -0.26, 0);
      arm.cone('hide', 0.13, 0.28, 0.12, side * 0.06, -0.14, -0.12, 0.6, 0, side * 0.4);
      arm.ell('skin', 0.16, 0.16, 0.16, 0, -0.54, 0.03);
      arm.ell('hide', 0.155, 0.3, 0.165, 0, -0.78, 0.13, -0.3, 0, 0);
      arm.ell('skin', 0.18, 0.16, 0.2, 0, -1.0, 0.25);
      addClaws(arm, 0, -1.03, 0.4, 4, 0.24, 0.17, 0.05, 1);
      if (armor) {
        arm.ell('metal', 0.19, 0.25, 0.19, 0, -0.78, 0.13, -0.3, 0, 0);
        arm.tor('metal', 0.17, 0.17, 0.18, 0, -0.64, 0.07, Math.PI / 2 - 0.3, 0, 0);
        arm.ell('metal', 0.19, 0.12, 0.15, 0, -0.98, 0.3, -0.2, 0, 0);
      }
    }
    // Weapon in the right hand, held by fingers wrapped around the grip. The weapon node is a child of the arm
    // group so it swings with the hand.
    if (side > 0 && K.has('weapon')) {
      arm.ell(skeletal ? 'bone' : 'skin', 0.075, 0.07, 0.075, -0.02, -1.03, 0.33);
      arm.ell(skeletal ? 'bone' : 'skin', 0.065, 0.07, 0.075, 0.06, -1.05, 0.29);
      arm.ell(skeletal ? 'bone' : 'skin', 0.06, 0.07, 0.075, 0.08, -1.0, 0.37);
      const weaponBag = K.node('weapon', K.nodes.get('arm1')!.group, 0, -1.02, 0.33);
      buildWeapon(weaponBag, wKind, hasShield);
      K.nodes.get('weapon')!.group.rotation.x = -0.22;
    }
    if (side < 0 && hasShield) {
      const shieldBag = K.node('shield', K.nodes.get('arm0')!.group, -0.08, -0.8, 0.36);
      buildShield(shieldBag);
      K.nodes.get('shield')!.group.rotation.y = 0.28; K.nodes.get('shield')!.group.rotation.x = -0.12;
    }
  }

  // ---------------- Back parts: wings, tail, spikes, crystals ----------------
  if (K.has('wings')) {
    for (const side of [-1, 1]) {
      wingSocket(K, side, side * 0.34, 2.34, -0.24, 0.2);
      const wing = K.node('wing' + (side < 0 ? 0 : 1), K.body, side * 0.34, 2.34, -0.24);
      wing.cyl('dark', 0.05, 0.9, 0.05, side * 0.3, 0.38, -0.12, -0.35, 0, side * -0.65);
      for (let i = 0; i < 3; i++) {
        const a = 0.15 + i * 0.42;
        wing.cyl('dark', 0.035, 0.95, 0.035, side * (0.56 + Math.cos(a) * 0.42), 0.3 + Math.sin(a) * 0.3, -0.26 - i * 0.08, -0.5, 0, side * -(0.45 + a * 0.6));
        wing.ell('hide', 0.34, 0.09, 0.46, side * (0.62 + i * 0.06), 0.34 + Math.sin(a) * 0.26, -0.4 - i * 0.07, -0.35, 0, side * -0.4);
      }
      wing.ell('hide', 0.5, 0.12, 0.55, side * 0.9, 0.44, -0.36, -0.3, 0, side * -0.46);
      wing.oct('glow', 0.07, 0.13, 0.07, side * 0.42, 0.52, -0.2);
    }
  }
  if (K.has('tail') || K.has('tentacles')) {
    const tail = K.node('tail', K.g, 0, 1.36, -0.28);
    for (let i = 0; i < 4; i++) tail.ell('hide', 0.2 - i * 0.035, 0.18 - i * 0.03, 0.3, 0, -0.16 - i * 0.14, -0.3 - i * 0.32, -0.5, 0, 0);
    tail.cone('bone', 0.1, 0.34, 0.1, 0, -0.52, -1.5, -1.3, 0, 0);
    if (K.has('tentacles')) {
      for (const sx of [-1, 1]) {
        const t = K.bag(K.g);
        for (let i = 0; i < 5; i++) t.ell('hide', 0.1 - i * 0.012, 0.14, 0.14, sx * (0.36 + i * 0.06), 1.2 - i * 0.1, -0.24 - i * 0.2, 0.2, 0, 0);
      }
    }
  }
  if (K.has('spikes')) {
    for (let i = 0; i < 4; i++) body.cone('bone', 0.1, 0.42, 0.1, 0, 1.96 + i * 0.18, -0.34 - i * 0.02, -0.85, 0, 0);
    for (const sx of [-1, 1]) body.cone('bone', 0.09, 0.34, 0.09, sx * 0.56, 2.46, -0.1, -0.4, 0, sx * -0.5);
  }
  if (K.has('crystals')) {
    for (let i = 0; i < 4; i++) {
      const sx = i % 2 ? 1 : -1, y = 2.12 + i * 0.1;
      body.oct('glow', 0.11, 0.26, 0.11, sx * 0.42, y, -0.32, -0.3, 0, sx * 0.35);
      body.tor('bronze', 0.12, 0.12, 0.12, sx * 0.42, y - 0.1, -0.32, 0.4, 0, sx * 0.35);
    }
  }
  addFamilyAccents(K, body, 0, 2.28, 0.02, 0.55, 5);
  K.height = 3.3;
  K.floats = false;
  K.baseY = 0;
}
