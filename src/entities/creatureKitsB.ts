// Quadruped and flyer creature rigs: layered chest, belly and hindquarters with fur and hide tufts, a wolf-like
// head with jaw and teeth, four jointed legs with claws, a bushy tail, feathered wings with finger bones and a
// detailed chest/neck for flyers.
import { addClaws, addCrown, addFamilyAccents, addHead, antler, horn, wingSocket, type Kit } from './creatureKitBase';

export function buildQuad(K: Kit): void {
  const body = K.bodyBag;
  const armor = K.has('armor');
  const fur = K.role === 'guardian' || K.role === 'brute';
  // ---------------- Torso: chest, belly, hindquarters, spine ridge ----------------
  body.ell('skin', 0.43, 0.44, 0.68, 0, 1.6, 0.42);
  body.ell('hide', 0.37, 0.33, 0.6, 0, 1.43, 0.16);
  body.ell('skin', 0.45, 0.46, 0.6, 0, 1.57, -0.6);
  body.ell('hide', 0.2, 0.15, 1.0, 0, 2.0, -0.08);
  // Shoulder and haunch muscles with hard scapula and hip-crest planes for a readable silhouette.
  for (const sx of [-1, 1]) {
    body.ell('hide', 0.24, 0.34, 0.36, sx * 0.4, 1.66, 0.46);
    body.ell('hide', 0.24, 0.34, 0.36, sx * 0.42, 1.6, -0.62);
    body.box('hide', 0.16, 0.42, 0.3, sx * 0.48, 1.78, 0.42, 0.2, 0, sx * 0.34); // shoulder blade plane
    body.box('hide', 0.14, 0.36, 0.32, sx * 0.5, 1.74, -0.62, -0.15, 0, sx * 0.3); // hip crest
    body.ell('skin', 0.2, 0.26, 0.24, sx * 0.3, 2.12, 0.36); // trapezius
    body.cone('hide', 0.13, 0.3, 0.12, sx * 0.34, 1.16, 0.28, 0.5, 0, sx * 0.4); // chest fur tufts
  }
  // Neck (sloping forward) and a mane ruff that frames the cheeks instead of burying the face.
  body.ell('skin', 0.28, 0.3, 0.44, 0, 1.98, 1.0, 0.45, 0, 0);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    body.cone('hide', 0.12, 0.32, 0.1, Math.cos(a) * 0.31, 1.96 + Math.sin(a) * 0.22, 0.9 + Math.abs(Math.cos(a)) * 0.08, 0.45, 0, -Math.cos(a) * 0.6);
  }
  // Fur tufts along the back.
  for (let i = 0; i < 7; i++) body.cone('hide', 0.11, 0.28, 0.13, 0, 2.11 - Math.abs(i - 3) * 0.015, 0.84 - i * 0.28, -0.5, 0, 0);
  // Scar lines on the flank.
  body.box('dark', 0.02, 0.22, 0.035, 0.42, 1.56, 0.16, 0, 0, 0.35);
  body.box('dark', 0.02, 0.19, 0.035, -0.43, 1.52, -0.18, 0, 0, -0.3);
  body.box('dark', 0.02, 0.2, 0.035, 0.4, 1.6, -0.44, 0, 0, 0.25);
  // Harness straps with gold buckles and gems.
  body.tor('cloth', 0.44, 0.42, 0.46, 0, 1.58, 0.42, 0, 0, 0);
  body.box('bronze', 0.18, 0.11, 0.1, 0, 2.06, 0.42);
  body.oct('glow', 0.07, 0.06, 0.05, 0, 2.13, 0.42);
  body.tor('cloth', 0.46, 0.42, 0.44, 0, 1.54, -0.62, 0, 0, 0);
  body.box('bronze', 0.16, 0.1, 0.1, 0, 2.02, -0.62);
  if (armor) {
    // Layered gold-and-steel barding: saddle plate, chest plate, side plates, pauldron rims.
    body.ell('metal', 0.47, 0.2, 0.72, 0, 2.04, -0.1);
    body.ell('metal', 0.34, 0.34, 0.18, 0, 1.6, 1.02);
    body.box('bronze', 0.76, 0.07, 0.14, 0, 2.19, 0.04);
    body.box('bronze', 0.72, 0.07, 0.14, 0, 2.19, -0.52);
    for (const sx of [-1, 1]) {
      body.ell('metal', 0.13, 0.34, 0.46, sx * 0.51, 1.6, 0.28);
      body.ell('metal', 0.12, 0.28, 0.38, sx * 0.51, 1.55, -0.6);
      body.box('bronze', 0.05, 0.32, 0.46, sx * 0.56, 1.6, 0.28);
      body.tor('bronze', 0.25, 0.25, 0.25, sx * 0.39, 1.8, 0.96, 0.3, 0.6, 0);
      body.oct('glow', 0.08, 0.11, 0.05, sx * 0.24, 2.24, 0.3);
    }
    body.oct('glow', 0.09, 0.11, 0.06, 0, 2.2, 0.76);
    body.box('bronze', 0.1, 0.46, 0.09, 0, 1.6, 1.16);
  }

  // ---------------- Head (horns, crown, ears) ----------------
  const { head } = addHead(K, K.body, 0, 2.14, 1.36, { scale: 1.02, ears: 'wolf' });
  if (K.has('horns')) {
    for (const sx of [-1, 1]) {
      if (K.role === 'guardian' || K.role === 'brute') antler(head, 'bone', sx * 0.1, 0.14, 0.0, 0.95, 0.08, sx);
      else horn(head, 'bone', sx * 0.12, 0.16, 0.02, 0.62, 0.09, sx, 0.5, 0.3);
    }
  }
  if (K.has('crown')) addCrown(head, 1.05, 0.32, 0.04);

  // ---------------- Legs: leg0/1 front, leg2/3 back (long wolf legs clear the belly) ----------------
  const legPos: [number, number, number][] = [[-0.32, 1.42, 0.66], [0.32, 1.42, 0.66], [-0.36, 1.4, -0.68], [0.36, 1.4, -0.68]];
  for (let i = 0; i < 4; i++) {
    const side = i % 2 ? 1 : -1;
    const leg = K.node('leg' + i, K.g, legPos[i][0], legPos[i][1], legPos[i][2]);
    leg.ell('hide', 0.18, 0.42, 0.23, 0, -0.36, 0);
    leg.ell('hide', 0.15, 0.16, 0.17, 0, -0.72, 0.04);
    leg.ell('hide', 0.12, 0.36, 0.14, 0, -0.98, 0.02);
    leg.ell('hide', 0.17, 0.11, 0.29, 0, -1.25, 0.11);
    addClaws(leg, 0, -1.24, 0.33, 4, 0.27, 0.19, 0.055);
    leg.cone('hide', 0.13, 0.3, 0.12, side * 0.08, -0.36, -0.11, 0.6, 0, side * 0.45);
    if (armor) {
      leg.ell('metal', 0.15, 0.3, 0.13, 0, -0.98, 0.12);
      leg.box('metal', 0.2, 0.06, 0.22, 0, -0.74, 0.04);
    }
  }

  // ---------------- Tail ----------------
  const tail = K.node('tail', K.g, 0, 1.62, -1.08);
  tail.ell('hide', 0.18, 0.18, 0.34, 0, 0.08, -0.26, 0.55, 0, 0);
  tail.ell('hide', 0.16, 0.16, 0.3, 0, 0.24, -0.56, 0.6, 0, 0);
  tail.ell('hide', 0.13, 0.14, 0.28, 0, 0.34, -0.84, 0.7, 0, 0);
  tail.cone('bone', 0.1, 0.42, 0.11, 0, 0.4, -1.12, 1.5, 0, 0);
  if (K.has('spikes')) for (let i = 0; i < 4; i++) body.cone('bone', 0.1, 0.44, 0.1, 0, 2.2 + (i > 1 ? 0.02 : 0), 0.74 - i * 0.38, -0.9, 0, 0);
  if (K.has('crystals')) {
    for (let i = 0; i < 4; i++) {
      const sx = i % 2 ? 1 : -1;
      body.oct('glow', 0.1, 0.26, 0.1, sx * 0.34, 2.08, 0.56 - i * 0.36, -0.25, 0, sx * 0.35);
      body.tor('bronze', 0.11, 0.11, 0.11, sx * 0.34, 1.98, 0.56 - i * 0.36, 0.3, 0, sx * 0.35);
    }
  }
  if (K.has('wings')) {
    for (const side of [-1, 1]) {
      wingSocket(K, side, side * 0.4, 1.96, 0.12, 0.22);
      const wing = K.node('wing' + (side < 0 ? 0 : 1), K.body, side * 0.4, 1.96, 0.12);
      wing.cyl('dark', 0.06, 0.9, 0.06, side * 0.36, 0.46, -0.1, -0.4, 0, side * -0.6);
      for (let i = 0; i < 3; i++) {
        wing.cyl('dark', 0.035, 0.9, 0.035, side * (0.56 + i * 0.1), 0.52 - i * 0.14, -0.26 - i * 0.06, -0.5, 0, side * -(0.45 + i * 0.25));
        wing.ell('hide', 0.3, 0.08, 0.42, side * (0.66 + i * 0.08), 0.5 - i * 0.12, -0.36, -0.35, 0, side * -0.42);
      }
      wing.ell('hide', 0.44, 0.1, 0.5, side * 0.86, 0.58, -0.3, -0.3, 0, side * -0.46);
    }
  }
  if (K.has('tentacles')) {
    for (const side of [-1, 1]) {
      const t = K.bag(K.g);
      for (let i = 0; i < 5; i++) t.ell('hide', 0.12 - i * 0.015, 0.15, 0.16, side * (0.4 + i * 0.07), 1.2 - i * 0.14, -0.9 - i * 0.18, 0.2, 0, 0);
    }
  }
  addFamilyAccents(K, body, 0, 2.08, 0.1, 0.55, 5);
  K.height = 2.8;
  K.floats = false;
  K.baseY = 0;
}

export function buildFlyer(K: Kit): void {
  const body = K.bodyBag;
  body.ell('skin', 0.52, 0.5, 0.72, 0, 2.26, 0.1);
  body.ell('hide', 0.44, 0.4, 0.58, 0, 2.05, 0.26);
  body.ell('hide', 0.4, 0.36, 0.6, 0, 2.42, -0.1);
  // Shoulder, hip and neck mass under the feather ruff.
  for (const sx of [-1, 1]) {
    body.ell('skin', 0.28, 0.3, 0.34, sx * 0.42, 2.3, 0.16);
    body.ell('hide', 0.24, 0.26, 0.3, sx * 0.34, 2.04, -0.24);
    body.box('hide', 0.15, 0.36, 0.26, sx * 0.48, 2.36, 0.1, 0.15, 0, sx * 0.3);
  }
  body.ell('skin', 0.3, 0.3, 0.3, 0, 2.34, 0.58);
  // Feathered neck ruff.
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    body.cone('hide', 0.13, 0.36, 0.11, Math.cos(a) * 0.36, 2.38 + Math.sin(a) * 0.24, 0.52, 0.4, 0, -Math.cos(a) * 0.5);
  }
  for (let i = 0; i < 6; i++) body.cone('hide', 0.1, 0.3, 0.12, 0, 2.76 - i * 0.02, 0.24 - i * 0.24, -0.6, 0, 0);
  // Neck.
  body.cyl('skin', 0.2, 0.66, 0.22, 0, 2.54, 0.56, 0.55, 0, 0);
  for (let i = 0; i < 3; i++) body.tor('bronze', 0.23, 0.23, 0.24, 0, 2.5 + i * 0.06, 0.56 + i * 0.04, Math.PI / 2 + 0.4, 0, 0);
  const { head } = addHead(K, K.body, 0, 2.86, 0.88, { scale: 1.0, beak: true, ears: 'none' });
  for (let i = 0; i < 3; i++) head.cone('hide', 0.075, 0.38, 0.07, 0, 0.36 - Math.abs(i - 1) * 0.04, -0.06 - i * 0.08, -0.7, 0, 0); // crest feathers
  if (K.has('horns')) for (const sx of [-1, 1]) horn(head, 'bone', sx * 0.2, 0.26, 0.0, 0.66, 0.08, sx, 0.55, 0.45);
  if (K.has('crown')) addCrown(head, 1, 0.3, 0.02);
  // Chest armour.
  if (K.has('armor')) {
    body.ell('metal', 0.48, 0.4, 0.2, 0, 2.24, 0.74);
    body.tor('metal', 0.36, 0.36, 0.4, 0, 2.58, 0.46, Math.PI / 2 + 0.5, 0, 0);
    for (const sx of [-1, 1]) { body.ell('metal', 0.26, 0.18, 0.3, sx * 0.46, 2.48, 0.14); body.tor('bronze', 0.22, 0.22, 0.24, sx * 0.48, 2.46, 0.14, 0.2, 0, sx * 0.3); body.oct('glow', 0.07, 0.1, 0.06, sx * 0.44, 2.34, 0.72); }
    body.box('bronze', 0.08, 0.44, 0.09, 0, 2.2, 0.86);
    body.oct('glow', 0.1, 0.12, 0.07, 0, 2.3, 0.9);
  }
  // Wings: bone arms, four finger bones, layered membranes and feathers.
  for (const side of [-1, 1]) {
    wingSocket(K, side, side * 0.42, 2.42, 0.06, 0.26);
    const wing = K.node('wing' + (side < 0 ? 0 : 1), K.body, side * 0.42, 2.42, 0.06);
    wing.cyl('dark', 0.075, 0.95, 0.07, side * 0.34, 0.3, -0.04, 0, 0, side * -0.7);
    wing.ell('dark', 0.12, 0.12, 0.12, side * 0.7, 0.6, -0.04);
    for (let i = 0; i < 4; i++) {
      const sweep = 0.2 + i * 0.3;
      wing.cyl('dark', 0.045, 0.92 - i * 0.1, 0.04, side * (0.58 + i * 0.07), 0.56 - i * 0.11, -0.22 - i * 0.07, -0.15, 0, side * -(0.95 + sweep * 0.32));
      wing.ell('hide', 0.44 - i * 0.05, 0.06, 0.32, side * (0.76 + i * 0.09), 0.52 - i * 0.1, -0.38 - i * 0.06, -0.2, side * (0.1 + i * 0.1), side * -0.3);
      wing.cone('hide', 0.08, 0.36, 0.06, side * (1.0 + i * 0.075), 0.42 - i * 0.09, -0.5 - i * 0.06, -0.3, 0, side * -1.0);
    }
    wing.ell('hide', 0.54, 0.08, 0.5, side * 0.86, 0.48, -0.32, -0.25, 0, side * -0.34);
    wing.cone('bone', 0.065, 0.28, 0.065, side * 0.68, 0.68, 0.04, -0.2, 0, side * -0.5);
    if (K.has('spikes')) { wing.cone('bone', 0.07, 0.3, 0.07, side * 0.9, 0.7, -0.14, -0.2, 0, side * -0.4); wing.oct('glow', 0.07, 0.12, 0.07, side * 1.0, 0.48, -0.5); }
  }
  // Legs dangling under the body.
  for (const side of [-1, 1]) {
    const leg = K.node('leg' + (side < 0 ? 0 : 1), K.g, side * 0.24, 1.96, 0.24);
    leg.ell('hide', 0.13, 0.26, 0.16, 0, -0.22, 0.02);
    leg.ell('hide', 0.09, 0.09, 0.09, 0, -0.44, 0.04);
    leg.cyl('bone', 0.07, 0.3, 0.07, 0, -0.58, 0.03);
    leg.ell('hide', 0.11, 0.07, 0.2, 0, -0.75, 0.1);
    addClaws(leg, 0, -0.74, 0.24, 3, 0.2, 0.22, 0.055);
    addClaws(leg, side * 0.1, -0.72, 0.06, 1, 0.06, 0.18, 0.04, -1);
    if (K.has('armor')) { leg.ell('metal', 0.12, 0.18, 0.12, 0, -0.24, 0.04); leg.tor('metal', 0.1, 0.1, 0.1, 0, -0.42, 0.04, Math.PI / 2, 0, 0); }
  }
  // Tail with fan feathers.
  const tail = K.node('tail', K.g, 0, 2.22, -0.82);
  for (let i = 0; i < 4; i++) tail.ell('hide', 0.2 - i * 0.03, 0.16 - i * 0.025, 0.3, 0, -0.04 - i * 0.08, -0.28 - i * 0.32, -0.25, 0, 0);
  for (let i = 0; i < 5; i++) {
    const a = (i - 2) * 0.34;
    tail.cone('hide', 0.11, 0.8, 0.07, Math.sin(a) * 0.5, 0.06 + Math.cos(a) * 0.12, -1.48, -Math.PI / 2 - 0.25, 0, -a * 0.9);
    tail.ell('hide', 0.16, 0.05, 0.46, Math.sin(a) * 0.66, 0.02 + Math.cos(a) * 0.14, -1.8, -0.25, 0, -a * 0.9);
  }
  tail.cone('bone', 0.1, 0.4, 0.1, 0, -0.06, -1.52, -1.55, 0, 0);
  if (K.has('crystals')) {
    for (let i = 0; i < 4; i++) {
      const sx = i % 2 ? 1 : -1;
      body.oct('glow', 0.1, 0.26, 0.1, sx * 0.32, 2.54, -0.18 - i * 0.14, -0.3, 0, sx * 0.35);
      body.tor('bronze', 0.11, 0.11, 0.11, sx * 0.32, 2.44, -0.18 - i * 0.14, 0.3, 0, sx * 0.35);
    }
  }
  if (K.has('spikes')) for (let i = 0; i < 4; i++) body.cone('bone', 0.09, 0.36, 0.09, 0, 2.68 - i * 0.06, 0.1 - i * 0.3, -0.9, 0, 0);
  addFamilyAccents(K, body, 0, 2.3, 0, 0.5, 5);
  K.height = 3.5;
  K.floats = true;
  K.baseY = 1.15;
  K.g.position.y = 0;
}
