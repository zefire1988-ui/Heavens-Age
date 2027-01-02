// Serpent, golem, elemental and insect creature rigs: layered scales and belly scutes, stone and gold-bronze
// construct plates, a crystal-cored floating being with ornate mask and rings, and a chitin-plated insect.
import { addClaws, addCrown, addFamilyAccents, addHead, buildShield, buildWeapon, horn, wingSocket, type Kit, weaponKindForRole } from './creatureKitBase';

export function buildSerpent(K: Kit): void {
  const body = K.bodyBag;
  // Coiled base on the ground, then a raised neck, so the silhouette reads as a rearing snake from every side.
  const N = 18;
  let hx = 0, hy = 3.12, hz = 0.28;
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    let x: number, y: number, z: number, r: number;
    if (t < 0.55) {
      const u = t / 0.55;
      const a = u * Math.PI * 2 * 1.35 + 0.6;
      x = Math.cos(a) * 0.62 * (1 - u * 0.25);
      z = -0.55 + Math.sin(a) * 0.62 * (1 - u * 0.2);
      y = 0.34 + u * 0.34;
      r = 0.34 + 0.1 * u;
    } else {
      const u = (t - 0.55) / 0.45;
      x = Math.sin(u * 2.6) * 0.2 * (1 - u * 0.4);
      z = 0.08 - u * 0.3;
      y = 0.78 + u * 2.34;
      r = 0.36 - u * 0.1;
    }
    body.ell('skin', r, r * 0.95, r * 1.12, x, y, z);
    body.ell('hide', r * 0.74, r * 0.66, r * 0.5, x, y - r * 0.08, z + r * 0.74); // belly scutes
    if (i % 2 === 0) body.cone('hide', 0.1, 0.3, 0.17, x, y + r * 0.74, z - r * 0.4, -0.55, 0, 0);
    if (i % 3 === 0 && i > 3) body.box('bronze', r * 1.55, 0.06, r * 0.42, x, y + r * 0.16, z + r * 0.62);
    hx = x; hy = y; hz = z;
  }
  // Cobra hood flaps either side of the raised neck.
  for (const sx of [-1, 1]) {
    body.ell('hide', 0.2, 0.46, 0.13, sx * 0.32, 2.8, 0.0, 0, sx * -0.35, sx * 0.28);
    body.box('bronze', 0.05, 0.5, 0.16, sx * 0.42, 2.8, -0.02, 0, sx * -0.35, sx * 0.28);
  }
  body.oct('glow', 0.1, 0.15, 0.07, 0, 2.68, 0.32);
  const { head } = addHead(K, K.body, hx, hy + 0.06, hz + 0.3, { scale: 1.15, ears: 'none' });
  // Forked tongue.
  head.cone('glow', 0.022, 0.26, 0.018, 0.035, -0.12, 0.7, Math.PI / 2 + 0.1, 0, 0.25);
  head.cone('glow', 0.022, 0.26, 0.018, -0.035, -0.12, 0.7, Math.PI / 2 + 0.1, 0, -0.25);
  if (K.has('horns')) for (const sx of [-1, 1]) horn(head, 'bone', sx * 0.18, 0.26, 0.02, 0.6, 0.075, sx, 0.55, 0.4);
  if (K.has('crown')) addCrown(head, 1.05, 0.3, 0.0);
  if (K.has('wings')) {
    for (const side of [-1, 1]) {
      wingSocket(K, side, side * 0.44, 2.42, -0.42, 0.24);
      const wing = K.node('wing' + (side < 0 ? 0 : 1), K.body, side * 0.44, 2.42, -0.42);
      wing.cyl('dark', 0.06, 0.9, 0.06, side * 0.36, 0.4, -0.08, -0.35, 0, side * -0.6);
      for (let i = 0; i < 3; i++) {
        wing.cyl('dark', 0.035, 0.95, 0.035, side * (0.56 + i * 0.08), 0.48 - i * 0.12, -0.28 - i * 0.08, -0.5, 0, side * -(0.45 + i * 0.3));
        wing.ell('hide', 0.34, 0.08, 0.44, side * (0.68 + i * 0.08), 0.44 - i * 0.12, -0.38, -0.35, 0, side * -0.42);
      }
      wing.ell('hide', 0.5, 0.1, 0.52, side * 0.92, 0.5, -0.32, -0.3, 0, side * -0.46);
    }
  }
  // Arms for weapon/shield-bearing serpents (world bosses and casters).
  for (const side of [-1, 1]) {
    const idx = side < 0 ? 0 : 1;
    const arm = K.node('arm' + idx, K.body, side * 0.44, 2.34, 0.18);
    arm.ell('hide', 0.2, 0.2, 0.2, 0, 0, 0);
    arm.ell('hide', 0.16, 0.3, 0.17, 0, -0.28, 0.02, 0.2, 0, 0);
    arm.ell('hide', 0.15, 0.3, 0.16, 0, -0.56, 0.2, -0.5, 0, 0);
    arm.ell('hide', 0.17, 0.15, 0.18, 0, -0.72, 0.42);
    addClaws(arm, 0, -0.73, 0.56, 3, 0.22, 0.16, 0.05, 1);
    arm.tor('metal', 0.17, 0.17, 0.18, 0, -0.1, 0.08, 0.3, 0, 0);
    if (side > 0 && K.has('weapon')) {
      const wb = K.node('weapon', K.nodes.get('arm1')!.group, 0, -0.74, 0.42);
      const kind = K.role === 'guardian' || K.role === 'brute' ? 'sword' : weaponKindForRole(K.role);
      buildWeapon(wb, kind, K.has('shield'));
      K.nodes.get('weapon')!.group.rotation.x = -0.22;
    }
    if (side < 0 && K.has('shield')) {
      const sb = K.node('shield', K.nodes.get('arm0')!.group, -0.06, -0.56, 0.5);
      buildShield(sb);
      K.nodes.get('shield')!.group.rotation.y = 0.3;
    }
  }
  const tail = K.node('tail', K.g, 0, 0.42, -1.1);
  for (let i = 0; i < 5; i++) tail.ell('hide', 0.3 - i * 0.045, 0.26 - i * 0.04, 0.34, 0, 0.02 + i * 0.02, -0.24 - i * 0.36, 0.08, 0, 0);
  tail.cone('bone', 0.14, 0.5, 0.09, 0, 0.14, -2.0, -1.25, 0, 0);
  if (K.has('spikes')) for (let i = 0; i < 5; i++) { const t = 0.25 + i * 0.14; body.cone('bone', 0.085, 0.32, 0.085, Math.sin(t * 3.5) * 0.36, 0.78 + t * 2.3, 0.06 - t * 0.3, -0.9, 0, 0); }
  if (K.has('crystals')) for (let i = 0; i < 4; i++) { const t = 0.3 + i * 0.17; body.oct('glow', 0.09, 0.22, 0.09, 0.22, 0.86 + t * 2.2, 0.0 - t * 0.28, -0.3, 0, 0.5); }
  if (K.has('tentacles')) for (const side of [-1, 1]) for (let i = 0; i < 4; i++) body.ell('hide', 0.09 - i * 0.01, 0.12, 0.14, side * (0.42 + i * 0.07), 1.7 - i * 0.16, -0.46 - i * 0.16, 0.2, 0, 0);
  addFamilyAccents(K, body, 0, 1.9, -0.1, 0.42, 4);
  K.height = 3.85;
  K.floats = true;
  K.baseY = 0;
}

export function buildGolem(K: Kit): void {
  const body = K.bodyBag;
  const armor = K.has('armor');
  // ---------------- Legs ----------------
  for (const side of [-1, 1]) {
    const leg = K.node('leg' + (side < 0 ? 0 : 1), K.g, side * 0.46, 1.36, 0);
    leg.ico('hide', 0.33, 0.4, 0.35, 0, -0.32, 0);
    leg.ell('hide', 0.28, 0.28, 0.29, 0, -0.68, 0.03);
    leg.ico('hide', 0.29, 0.4, 0.31, 0, -0.94, 0.02);
    leg.ell('hide', 0.35, 0.18, 0.46, 0, -1.24, 0.1);
    leg.box('dark', 0.6, 0.08, 0.66, 0, -1.36, 0.1);
    for (let i = 0; i < 3; i++) leg.box('dark', 0.17, 0.16, 0.2, (i - 1) * 0.2, -1.28, 0.4);
    leg.cone('hide', 0.16, 0.3, 0.18, side * 0.28, -0.5, -0.12, 0.5, 0, side * 0.5);
    if (armor) {
      leg.ell('metal', 0.3, 0.36, 0.18, 0, -0.94, 0.22);
      leg.box('metal', 0.46, 0.08, 0.42, 0, -0.68, 0.08);
    } else {
      leg.box('metal', 0.5, 0.07, 0.44, 0, -0.64, 0.04);
    }
  }
  // ---------------- Torso rock/ore layers ----------------
  body.ico('hide', 0.62, 0.36, 0.48, 0, 1.46, 0);
  body.ico('skin', 0.56, 0.36, 0.44, 0, 1.78, 0);
  body.ico('hide', 0.82, 0.62, 0.56, 0, 2.26, 0.02);
  body.ico('skin', 0.62, 0.5, 0.34, 0, 2.3, -0.28);
  // Layered stone slabs across the chest and hips.
  body.box('skin', 0.7, 0.26, 0.2, 0, 2.06, 0.42, 0.1, 0, 0);
  body.box('hide', 0.56, 0.22, 0.18, 0, 2.4, 0.4, -0.15, 0, 0);
  body.box('dark', 0.86, 0.14, 0.62, 0, 1.52, 0);
  // Glowing rune core in a bronze ring.
  body.tor('bronze', 0.3, 0.3, 0.3, 0, 2.24, 0.5, 0.1, 0, 0);
  for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; body.box('bronze', 0.09, 0.09, 0.1, Math.cos(a) * 0.34, 2.24 + Math.sin(a) * 0.34, 0.52); }
  body.oct('glow', 0.17, 0.26, 0.12, 0, 2.24, 0.55);
  body.oct('glow', 0.07, 0.12, 0.06, 0.3, 1.86, 0.46);
  body.oct('glow', 0.07, 0.12, 0.06, -0.32, 2.52, 0.4);
  if (armor) {
    body.ell('metal', 0.78, 0.52, 0.26, 0, 2.3, 0.32);
    body.box('bronze', 1.1, 0.1, 0.16, 0, 2.66, 0.2, -0.2, 0, 0);
    body.box('bronze', 0.1, 0.62, 0.12, 0, 2.26, 0.56);
    for (const sx of [-1, 1]) {
      body.ell('metal', 0.42, 0.3, 0.44, sx * 0.88, 2.68, 0.02);
      body.ell('metal', 0.34, 0.2, 0.38, sx * 0.98, 2.48, 0.02);
      body.tor('bronze', 0.3, 0.3, 0.33, sx * 0.94, 2.6, 0.02, 0.2, 0, sx * 0.28);
      body.oct('glow', 0.1, 0.14, 0.07, sx * 0.9, 2.72, 0.38);
      body.ell('metal', 0.3, 0.36, 0.2, sx * 0.44, 1.3, 0.32, -0.1, 0, 0);
      body.box('bronze', 0.36, 0.08, 0.24, sx * 0.44, 1.0, 0.34);
    }
    body.oct('glow', 0.12, 0.15, 0.08, 0, 2.72, 0.38);
  } else {
    // Rough bronze rivets and a heavy chain across the shoulders.
    for (const sx of [-1, 1]) { body.ell('hide', 0.36, 0.24, 0.38, sx * 0.8, 2.62, 0.02); body.tor('bronze', 0.3, 0.2, 0.3, sx * 0.78, 2.64, 0.02, 0.3, 0, sx * 0.4); }
    for (let i = 0; i < 6; i++) body.tor('bronze', 0.1, 0.1, 0.1, -0.42 + i * 0.17, 2.62 - Math.abs(i - 2.5) * 0.05, 0.34, 0.4, 0.4, 0);
  }
  // Neck and shoulder mass so the stone head sits on a real neck instead of floating on the torso.
  body.ell('hide', 0.34, 0.3, 0.34, 0, 2.86, 0.04);
  for (const sx of [-1, 1]) {
    body.box('skin', 0.4, 0.34, 0.42, sx * 0.74, 2.52, 0.04, 0.1, 0, sx * 0.28);
    body.box('hide', 0.34, 0.3, 0.38, sx * 0.52, 1.62, -0.1, -0.12, 0, sx * 0.22);
  }
  // ---------------- Head ----------------
  const { head } = addHead(K, K.body, 0, 3.12, 0.1, { scale: 1.08, ears: 'none' });
  // Helmet plates over the stone head.
  head.ell('metal', 0.34, 0.28, 0.32, 0, 0.2, -0.02);
  head.box('bronze', 0.62, 0.09, 0.5, 0, 0.2, 0.1);
  head.box('bronze', 0.1, 0.4, 0.1, 0, 0.02, 0.48);
  for (const sx of [-1, 1]) { head.ell('metal', 0.14, 0.2, 0.16, sx * 0.27, 0.0, 0.1); head.cone('bronze', 0.08, 0.3, 0.08, sx * 0.34, 0.46, 0.0, 0, 0, sx * -0.5); }
  if (K.has('horns')) for (const sx of [-1, 1]) horn(head, 'bone', sx * 0.22, 0.3, 0.0, 0.8, 0.1, sx, 0.55, 0.35);
  if (K.has('crown')) addCrown(head, 1.05, 0.32, 0.02);
  // ---------------- Arms ----------------
  for (const side of [-1, 1]) {
    const idx = side < 0 ? 0 : 1;
    const arm = K.node('arm' + idx, K.body, side * 1.0, 2.62, 0.02);
    arm.ell('hide', 0.38, 0.36, 0.38, 0, -0.02, 0);
    arm.ico('hide', 0.29, 0.42, 0.31, 0, -0.46, 0.02);
    arm.ell('hide', 0.28, 0.28, 0.29, 0, -0.84, 0.04);
    arm.ico('hide', 0.31, 0.44, 0.33, 0, -1.18, 0.06);
    arm.ico('hide', 0.38, 0.34, 0.4, 0, -1.6, 0.1);
    for (let i = 0; i < 3; i++) arm.box('bone', 0.17, 0.2, 0.2, (i - 1) * 0.22, -1.64, 0.44);
    addClaws(arm, 0, -1.68, 0.36, 3, 0.3, 0.3, 0.085, 1);
    arm.box('metal', 0.5, 0.1, 0.5, 0, -1.0, 0.06);
    if (armor) { arm.ell('metal', 0.33, 0.4, 0.24, 0, -1.18, 0.24); arm.box('metal', 0.5, 0.08, 0.48, 0, -0.86, 0.08); arm.ell('metal', 0.4, 0.3, 0.22, 0, -1.6, 0.3); }
    if (side > 0 && K.has('weapon')) {
      const wb = K.node('weapon', K.nodes.get('arm1')!.group, 0, -1.62, 0.28);
      buildWeapon(wb, 'hammer', K.has('shield'));
      K.nodes.get('weapon')!.group.rotation.x = -0.18;
    }
    if (side < 0 && K.has('shield')) {
      const sb = K.node('shield', K.nodes.get('arm0')!.group, -0.1, -1.28, 0.42);
      buildShield(sb);
      K.nodes.get('shield')!.group.scale.setScalar(1.25);
      K.nodes.get('shield')!.group.rotation.y = 0.3;
    }
  }
  // ---------------- Back parts ----------------
  if (K.has('crystals')) {
    for (let i = 0; i < 5; i++) {
      const sx = i % 2 ? 1 : -1;
      body.oct('glow', 0.14, 0.36, 0.14, sx * 0.38, 2.7 - i * 0.2, -0.34, -0.3, 0, sx * 0.35);
      body.tor('bronze', 0.15, 0.15, 0.15, sx * 0.38, 2.56 - i * 0.2, -0.34, 0.3, 0, sx * 0.35);
    }
  }
  if (K.has('spikes')) for (let i = 0; i < 4; i++) body.cone('bone', 0.14, 0.55, 0.16, 0, 2.78 - i * 0.14, -0.36 - i * 0.04, -0.9, 0, 0);
  if (K.has('wings')) {
    for (const side of [-1, 1]) {
      wingSocket(K, side, side * 0.56, 2.62, -0.34, 0.3);
      const wing = K.node('wing' + (side < 0 ? 0 : 1), K.body, side * 0.56, 2.62, -0.34);
      wing.cyl('dark', 0.09, 1.25, 0.09, side * 0.46, 0.56, -0.14, -0.4, 0, side * -0.6);
      for (let i = 0; i < 3; i++) wing.ell(i === 1 ? 'metal' : 'hide', 0.5, 0.11, 0.6, side * (0.9 + i * 0.05), 0.66 - i * 0.18, -0.42, -0.35, 0, side * -0.42);
      wing.oct('glow', 0.11, 0.18, 0.11, side * 0.5, 0.76, -0.24);
    }
  }
  if (K.has('tail') || K.has('tentacles')) {
    const tail = K.node('tail', K.g, 0, 1.36, -0.42);
    for (let i = 0; i < 4; i++) tail.ico(i % 2 ? 'hide' : 'skin', 0.28 - i * 0.04, 0.26 - i * 0.035, 0.36, 0, -0.22 - i * 0.12, -0.38 - i * 0.34, -0.3, 0, 0);
    tail.cone('bone', 0.16, 0.5, 0.16, 0, -0.62, -1.78, -1.25, 0, 0);
  }
  addFamilyAccents(K, body, 0, 2.34, 0, 0.86, 6);
  K.height = 4.2;
  K.floats = false;
  K.baseY = 0;
}

export function buildElemental(K: Kit): void {
  const body = K.bodyBag;
  // Floating crystal core with layered shell plates.
  body.ico('glow', 0.6, 0.72, 0.6, 0, 2.22, 0);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    body.oct('hide', 0.27, 0.62, 0.24, Math.cos(a) * 0.66, 2.22 + Math.sin(a * 2) * 0.24, Math.sin(a) * 0.62, 0.2, a, 0.3);
    body.oct('skin', 0.15, 0.42, 0.14, Math.cos(a + 0.4) * 0.86, 1.92 + (i % 3) * 0.26, Math.sin(a + 0.4) * 0.8, 0.3, a, -0.25);
  }
  // Shoulder crest and neck collar mass under the crystal shell.
  body.ell('hide', 0.34, 0.26, 0.32, 0, 2.74, 0.06);
  for (const sx of [-1, 1]) body.box('hide', 0.26, 0.36, 0.34, sx * 0.58, 2.2, 0.04, 0.1, 0, sx * 0.3);
  // Orbiting shards.
  for (let i = 0; i < 6; i++) {
    const a = i * 1.047 + 0.3;
    body.oct(i % 2 ? 'skin' : 'glow', 0.13, 0.3, 0.13, Math.cos(a) * 1.2, 2.0 + (i % 3) * 0.34, Math.sin(a) * 1.2, 0.2, a, 0.2);
  }
  // Bronze rune collar around the core.
  body.tor('bronze', 0.72, 0.72, 0.72, 0, 2.22, 0, Math.PI / 2 + 0.25, 0, 0);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    body.box('bronze', 0.12, 0.12, 0.1, Math.cos(a) * 0.72, 2.22 + Math.sin(a) * 0.2, Math.sin(a) * 0.72);
  }
  if (K.has('armor')) {
    body.ell('metal', 0.62, 0.4, 0.3, 0, 2.32, 0.42);
    body.box('bronze', 0.86, 0.09, 0.14, 0, 2.52, 0.3, -0.2, 0, 0);
    body.oct('glow', 0.12, 0.15, 0.08, 0, 2.42, 0.62);
    for (const sx of [-1, 1]) { body.ell('metal', 0.32, 0.24, 0.34, sx * 0.7, 2.46, 0.02); body.tor('bronze', 0.26, 0.26, 0.28, sx * 0.72, 2.44, 0.02, 0.2, 0, sx * 0.3); body.oct('glow', 0.08, 0.11, 0.06, sx * 0.68, 2.52, 0.3); }
  }
  // Head with an ornate mask.
  const { head } = addHead(K, K.body, 0, 2.94, 0.16, { scale: 1.02, ears: 'none' });
  head.ell('metal', 0.36, 0.3, 0.2, 0, 0.1, 0.16);
  head.ell('bronze', 0.32, 0.12, 0.18, 0, 0.26, 0.2);
  for (const sx of [-1, 1]) {
    head.ell('metal', 0.1, 0.26, 0.14, sx * 0.28, 0.02, 0.16);
    head.cone('bronze', 0.09, 0.34, 0.09, sx * 0.32, 0.42, 0.04, 0, 0, sx * -0.55);
  }
  head.cone('bronze', 0.07, 0.3, 0.07, 0, 0.44, 0.26, 0.1, 0, 0);
  head.oct('glow', 0.09, 0.13, 0.06, 0, 0.36, 0.32);
  if (K.has('horns')) for (const sx of [-1, 1]) horn(head, K.role === 'guardian' ? 'metal' : 'bone', sx * 0.22, 0.3, 0.0, 0.78, 0.085, sx, 0.6, 0.35);
  if (K.has('crown')) addCrown(head, 1.05, 0.3, 0.0);
  // Floating arms.
  for (const side of [-1, 1]) {
    const idx = side < 0 ? 0 : 1;
    const arm = K.node('arm' + idx, K.body, side * 0.92, 2.34, 0.06);
    arm.ell('hide', 0.22, 0.22, 0.22, 0, 0, 0);
    arm.oct('hide', 0.18, 0.28, 0.18, side * 0.06, -0.2, 0.02);
    arm.ico('hide', 0.22, 0.28, 0.22, side * 0.1, -0.46, 0.06);
    arm.ell('metal', 0.24, 0.16, 0.24, side * 0.1, -0.56, 0.08);
    arm.tor('metal', 0.2, 0.2, 0.22, side * 0.1, -0.5, 0.08, Math.PI / 2, 0, 0);
    arm.ell('hide', 0.19, 0.16, 0.2, side * 0.1, -0.74, 0.12);
    addClaws(arm, side * 0.1, -0.76, 0.26, 4, 0.24, 0.2, 0.05, 1);
    if (side > 0 && K.has('weapon')) {
      const wb = K.node('weapon', K.nodes.get('arm1')!.group, side * 0.1, -0.76, 0.14);
      buildWeapon(wb, weaponKindForRole(K.role) === 'claw' ? 'staff' : weaponKindForRole(K.role), K.has('shield'));
      K.nodes.get('weapon')!.group.rotation.x = -0.22;
    }
    if (side < 0 && K.has('shield')) {
      const sb = K.node('shield', K.nodes.get('arm0')!.group, side * 0.1, -0.58, 0.24);
      buildShield(sb);
      K.nodes.get('shield')!.group.rotation.y = 0.3;
    }
  }
  // Elemental vortex tail and the two orbiting rings (wing0 / wing1 for the shared spin animation).
  const tail = K.node('tail', K.g, 0, 1.66, -0.08);
  for (let i = 0; i < 5; i++) tail.cone(i % 2 ? 'hide' : 'skin', 0.34 - i * 0.05, 0.56, 0.3 - i * 0.04, Math.cos(i * 1.4) * 0.22, -0.22 - i * 0.2, Math.sin(i * 1.4) * 0.2, 0.15, i, 0.2);
  tail.cone('glow', 0.12, 0.36, 0.12, 0, -1.2, -0.06, Math.PI, 0, 0);
  // Floating rune shards and crystal motes orbit the core (wing0 / wing1 spin with the shared wing animation),
  // kept clear of the body so the silhouette stays readable.
  const r0 = K.node('wing0', K.g, 0, 2.3, 0);
  for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + 0.3; r0.oct('metal', 0.07, 0.16, 0.05, Math.cos(a) * 1.02, Math.sin(a * 2) * 0.18, Math.sin(a) * 0.78, 0.2, a, 0.35); r0.oct('glow', 0.05, 0.09, 0.05, Math.cos(a) * 1.02, Math.sin(a * 2) * 0.18 + 0.12, Math.sin(a) * 0.78); }
  const r1 = K.node('wing1', K.g, 0, 2.3, 0);
  for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + 1.0; r1.cone('bone', 0.06, 0.26, 0.06, Math.cos(a) * 1.18, Math.sin(a * 1.5) * 0.24 - 0.05, Math.sin(a) * 0.86, 0.4, a, 0.3); r1.oct('glow', 0.045, 0.08, 0.045, Math.cos(a) * 1.18, Math.sin(a * 1.5) * 0.24 + 0.08, Math.sin(a) * 0.86); }
  if (K.has('crystals')) for (let i = 0; i < 4; i++) { const a = i * 1.57 + 0.2; body.oct('glow', 0.12, 0.32, 0.12, Math.cos(a) * 0.46, 2.7 + (i % 2) * 0.1, Math.sin(a) * 0.38, 0.3, a, 0.25); }
  if (K.has('spikes')) for (let i = 0; i < 4; i++) { const a = i * 1.57 + 0.8; body.cone('bone', 0.09, 0.36, 0.09, Math.cos(a) * 0.62, 2.52, Math.sin(a) * 0.54, 0.2, a, 0.9); }
  addFamilyAccents(K, body, 0, 2.26, 0, 0.86, 6);
  K.height = 3.3;
  K.floats = true;
  K.baseY = 0.42;
  K.g.position.y = 0;
}

export function buildInsect(K: Kit): void {
  const body = K.bodyBag;
  const armor = K.has('armor');
  body.ell('hide', 0.5, 0.42, 0.58, 0, 1.0, 0.28);
  body.ell('hide', 0.62, 0.5, 0.85, 0, 0.98, -0.62);
  for (let i = 0; i < 4; i++) body.tor('dark', 0.56 - i * 0.04, 0.45 - i * 0.03, 0.5, 0, 0.96, -0.24 - i * 0.24, 0.1, 0, 0);
  body.ell('skin', 0.56, 0.18, 0.74, 0, 1.38, -0.56);
  body.ell('hide', 0.44, 0.16, 0.46, 0, 1.38, 0.28);
  for (const sx of [-1, 1]) {
    body.cone('hide', 0.14, 0.34, 0.1, sx * 0.42, 1.22, -0.2, 0.3, 0, sx * 0.9);
    // Shoulder and hip carapace plates (hard planes over the socket joints).
    body.box('hide', 0.3, 0.16, 0.36, sx * 0.4, 1.26, 0.42, 0.16, 0, sx * 0.28);
    body.box('hide', 0.1, 0.3, 0.42, sx * 0.56, 1.1, -0.36, 0, 0, sx * 0.2);
  }
  // Neck and head with mandibles and antennae.
  body.cyl('hide', 0.24, 0.3, 0.24, 0, 1.22, 0.66);
  const { head, jaw } = addHead(K, K.body, 0, 1.36, 0.84, { scale: 0.88, ears: 'none' });
  jaw.cone('bone', 0.07, 0.34, 0.06, -0.2, 0.02, 0.4, 0, 0.5, 0.7);
  jaw.cone('bone', 0.07, 0.34, 0.06, 0.2, 0.02, 0.4, 0, -0.5, -0.7);
  for (const sx of [-1, 1]) {
    head.ell('glow', 0.09, 0.13, 0.07, sx * 0.23, 0.12, 0.26);
    head.cone('hide', 0.055, 0.86, 0.055, sx * 0.18, 0.66, 0.22, 0.7, 0, sx * -0.35);
    head.ell('hide', 0.06, 0.08, 0.06, sx * 0.34, 0.86, 0.44);
  }
  if (K.has('horns')) {
    // Two socketed horns: a forward brow horn and a swept-back crest horn.
    horn(head, 'bone', 0, 0.38, 0.32, 0.52, 0.085, 1, 0.15, 0.2);
    horn(head, 'bone', 0, 0.46, 0.12, 0.56, 0.08, -1, 0.25, 0.1);
  }
  if (K.has('crown')) addCrown(head, 0.95, 0.28, 0.02);
  if (armor) {
    body.ell('metal', 0.44, 0.26, 0.42, 0, 1.2, 0.34);
    body.tor('bronze', 0.4, 0.3, 0.42, 0, 1.1, 0.32, Math.PI / 2, 0, 0);
    body.oct('glow', 0.11, 0.14, 0.08, 0, 1.36, 0.42);
    for (const sx of [-1, 1]) { body.ell('metal', 0.24, 0.16, 0.3, sx * 0.46, 1.44, 0.14); body.tor('bronze', 0.2, 0.2, 0.22, sx * 0.46, 1.42, 0.14, 0.2, 0, sx * 0.3); body.oct('glow', 0.07, 0.1, 0.06, sx * 0.42, 1.5, 0.32); }
    for (let i = 0; i < 3; i++) { body.ell('metal', 0.3, 0.2, 0.3, 0, 1.4 - i * 0.12, -0.42 - i * 0.24); body.box('bronze', 0.4, 0.06, 0.4, 0, 1.3 - i * 0.12, -0.42 - i * 0.24); }
  }
  // Six jointed legs.
  const lz = [0.48, 0.04, -0.46];
  for (let i = 0; i < 6; i++) {
    const side = i % 2 ? 1 : -1;
    const z = lz[Math.floor(i / 2)];
    const leg = K.node('leg' + i, K.body, side * 0.48, 0.92, z);
    // Muscled thigh, knee joint and shin with a hooked claw: no straight tube limb.
    leg.ell('hide', 0.14, 0.22, 0.14, side * 0.16, 0.02, 0, 0, 0, side * -0.85);
    leg.cyl('hide', 0.1, 0.56, 0.1, side * 0.28, 0.06, 0, 0, 0, side * -1.05);
    leg.ell('hide', 0.145, 0.145, 0.145, side * 0.6, -0.12, 0);
    leg.cyl('hide', 0.08, 0.62, 0.08, side * 0.76, -0.42, 0, 0, 0, side * 0.38);
    leg.ell('hide', 0.11, 0.085, 0.14, side * 0.86, -0.74, 0.02);
    leg.socket('claw', 'bone', side * 0.96, -0.79, 0.05, 0.055);
    leg.cone('bone', 0.06, 0.22, 0.05, side * 0.92, -0.8, 0.07, 0.2, 0, side * -1.4);
    if (armor) { leg.ell('metal', 0.12, 0.26, 0.12, side * 0.3, 0.06, 0, 0, 0, side * -1.05); leg.box('metal', 0.24, 0.06, 0.2, side * 0.62, -0.12, 0); }
  }
  // Arms: scythe claws or weapon and shield.
  for (const side of [-1, 1]) {
    const idx = side < 0 ? 0 : 1;
    const arm = K.node('arm' + idx, K.body, side * 0.4, 1.18, 0.56);
    arm.ell('hide', 0.19, 0.19, 0.19, 0, 0, 0);
    arm.cyl('hide', 0.13, 0.54, 0.13, side * 0.16, -0.22, 0.14, 0.5, 0, side * -0.5);
    arm.ell('hide', 0.15, 0.15, 0.15, side * 0.34, -0.4, 0.34);
    arm.cyl('hide', 0.11, 0.56, 0.11, side * 0.34, -0.46, 0.62, 1.0, 0, 0);
    arm.cone('bone', 0.11, 0.66, 0.09, side * 0.34, -0.44, 1.06, 1.7, 0, 0);
    arm.cone('bone', 0.07, 0.34, 0.06, side * 0.46, -0.44, 0.9, 1.2, 0, side * -0.5);
    if (armor) { arm.ell('metal', 0.2, 0.2, 0.22, 0, 0, 0); arm.tor('metal', 0.18, 0.18, 0.2, side * 0.16, -0.24, 0.16, 0.5, 0, side * -0.4); }
    if (side > 0 && K.has('weapon')) {
      const wb = K.node('weapon', K.nodes.get('arm1')!.group, side * 0.34, -0.42, 0.6);
      buildWeapon(wb, K.role === 'skirmisher' ? 'sabre' : 'staff', K.has('shield'));
      K.nodes.get('weapon')!.group.rotation.x = -0.35;
    }
    if (side < 0 && K.has('shield')) {
      const sb = K.node('shield', K.nodes.get('arm0')!.group, side * 0.34, -0.42, 0.56);
      buildShield(sb);
      K.nodes.get('shield')!.group.rotation.y = 0.3;
    }
  }
  // Wings or chitin wing covers.
  if (K.has('wings')) {
    for (const side of [-1, 1]) {
      wingSocket(K, side, side * 0.32, 1.36, -0.08, 0.15);
      const wing = K.node('wing' + (side < 0 ? 0 : 1), K.body, side * 0.32, 1.36, -0.08);
      wing.cyl('dark', 0.045, 0.72, 0.045, side * 0.28, 0.2, -0.08, -0.2, 0, side * -1.15);
      wing.ell('hide', 0.62, 0.05, 0.36, side * 0.64, 0.34, -0.2, 0, side * -0.25, side * -0.16);
      wing.ell('hide', 0.42, 0.045, 0.26, side * 0.92, 0.44, -0.34, 0, side * -0.35, side * -0.2);
      wing.cone('bone', 0.05, 0.26, 0.05, side * 0.28, 0.24, 0.02, 0, 0, side * -0.9);
    }
  } else {
    for (const side of [-1, 1]) body.ell('skin', 0.16, 0.3, 0.66, side * 0.4, 1.34, -0.44, 0.1, 0, side * 0.22);
  }
  // Stinger tail.
  const tail = K.node('tail', K.g, 0, 0.96, -1.42);
  tail.ell('hide', 0.2, 0.18, 0.34, 0, 0.05, -0.24, -0.35, 0, 0);
  tail.ell('hide', 0.15, 0.14, 0.28, 0, 0.24, -0.58, -0.15, 0, 0);
  tail.cone('bone', 0.12, 0.62, 0.12, 0, 0.34, -0.98, -1.55, 0, 0);
  tail.oct('glow', 0.08, 0.16, 0.08, 0, 0.44, -1.12, -0.5, 0, 0);
  if (K.has('spikes')) for (let i = 0; i < 3; i++) body.cone('bone', 0.1, 0.4, 0.1, 0, 1.5 - i * 0.06, 0.06 - i * 0.34, -0.78, 0, 0);
  if (K.has('crystals')) for (let i = 0; i < 4; i++) { const sx = i % 2 ? 1 : -1; body.oct('glow', 0.1, 0.26, 0.1, sx * 0.3, 1.5, 0.04 - i * 0.28, -0.3, 0, sx * 0.35); }
  addFamilyAccents(K, body, 0, 1.2, -0.1, 0.66, 5);
  K.height = 2.1;
  K.floats = false;
  K.baseY = 0;
}
