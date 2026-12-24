// Shared PBR material factory. Materials are cached by key and reused everywhere.
import * as THREE from 'three';
import { getTextures } from './textures';
import { getProcTextures, onHeroMaps } from './heroTex';
import { JOB_LINES } from '../../shared/constants';

export interface ArmorMats {
  /** One vertex-coloured PBR plate material for all armour metals (gold, bronze, dark steel) so a body part is one draw. */
  armor: THREE.MeshPhysicalMaterial;
  gold: THREE.MeshStandardMaterial;
  bronze: THREE.MeshStandardMaterial;
  dark: THREE.MeshStandardMaterial;
  cloth: THREE.MeshStandardMaterial;
  leather: THREE.MeshStandardMaterial;
  fur: THREE.MeshStandardMaterial;
  gem: THREE.MeshStandardMaterial;
  blade: THREE.MeshStandardMaterial;
  bladeCore: THREE.MeshStandardMaterial;
  hair: THREE.MeshStandardMaterial;
  hairCard: THREE.MeshStandardMaterial;
  brow: THREE.MeshStandardMaterial;
  skin: THREE.MeshStandardMaterial;
  /** Painted face atlas material for the head and lids (skin tone, lips, stubble, socket shading, pores). */
  face: THREE.MeshPhysicalMaterial;
  /** Painted hand atlas material (joint creases, tendons, veins, nail beds, pores) with the same skin tone and scatter. */
  hand: THREE.MeshPhysicalMaterial;
  lip: THREE.MeshStandardMaterial;
  eye: THREE.MeshStandardMaterial;
  eyeWhite: THREE.MeshStandardMaterial;
  iris: THREE.ShaderMaterial;
  cornea: THREE.MeshPhysicalMaterial;
  hairShell: THREE.MeshPhysicalMaterial;
  gemGlow: THREE.SpriteMaterial;
  shadow: THREE.MeshBasicMaterial;
  emblem: THREE.MeshStandardMaterial;
  cape: THREE.MeshStandardMaterial;
  energy: THREE.MeshStandardMaterial;
  glowHex: number;
}

const armorCache = new Map<string, ArmorMats>();

const ADVENTURER = { primary: 0x9aa4b2, trim: 0x8a6a3a, dark: 0x2e3642, cloth: 0x27364e, gem: 0x8fd8ff, glow: 0xffd9a0, accent: 0xe8eef6 };

function metal(color: number, roughness: number, emissive = 0x000000, emissiveIntensity = 0, normalScale = 0.7): THREE.MeshPhysicalMaterial {
  const tex = getTextures();
  const m = new THREE.MeshPhysicalMaterial({
    color, metalness: 1.0, roughness, envMapIntensity: 1.55,
    normalMap: tex.metalNormal, normalScale: new THREE.Vector2(normalScale, normalScale),
    roughnessMap: tex.metalRough,
    clearcoat: 0.08, clearcoatRoughness: 0.4,
    emissive, emissiveIntensity
  });
  // Worn plate maps from ambientCG: seams, dents and scratches. They replace the flat procedural roughness when they load.
  onHeroMaps((p) => {
    if (p.metalN) { m.normalMap = p.metalN; m.needsUpdate = true; }
    if (p.metalR) { m.roughnessMap = p.metalR; m.needsUpdate = true; }
  });
  return m;
}

export function getArmorMats(lineId: string | null, tier = 0, fashion?: { id: string; colors: { primary: number; trim: number; dark: number; cloth: number; gem: number; glow: number; accent: number }; glowStrength: number } | null): ArmorMats {
  const key = `${lineId ?? 'adventurer'}_${tier}_${fashion?.id ?? ''}`;
  const cached = armorCache.get(key);
  if (cached) return cached;
  const tex = getTextures();
  const proc = getProcTextures();
  const line = JOB_LINES.find((l) => l.id === lineId);
  const c = fashion ? fashion.colors : (line ? line.colors : ADVENTURER);
  const t = Math.max(0, Math.min(2, tier));
  const boost = fashion ? 0.3 + fashion.glowStrength * 0.4 : 1 + t * 0.1;

  // Forged gold / bronze: worn plate normal + roughness, a little clearcoat for the deep polish.
  const gold = metal(c.primary, 0.52, c.primary, 0.02 * boost + (fashion ? 0 : t * 0.02), 1.25);
  gold.envMapIntensity = 0.9;
  const bronze = metal(c.trim, 0.6, c.trim, 0.01, 1.25);
  bronze.envMapIntensity = 0.9;
  const dark = metal(c.dark, 0.66, 0x000000, 0, 1.3);
  dark.envMapIntensity = 0.8;
  // Shared plate material: vertex colours carry the gold / bronze / dark steel tint; maps and env are shared.
  const armor = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, vertexColors: true, metalness: 1.0, roughness: 0.58, envMapIntensity: 1.05,
    normalMap: tex.metalNormal, normalScale: new THREE.Vector2(1.1, 1.1), roughnessMap: tex.metalRough,
    clearcoat: 0.06, clearcoatRoughness: 0.35
  });
  onHeroMaps((p) => {
    if (p.metalN) { armor.normalMap = p.metalN; armor.needsUpdate = true; }
    if (p.metalR) { armor.roughnessMap = p.metalR; armor.needsUpdate = true; }
  });

  // Cloth: weave normal, colour and roughness from Fabric030 (ambientCG CC0).
  const cloth = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(c.cloth).lerp(new THREE.Color(0xffffff), 0.04).multiplyScalar(0.82), roughness: 0.86, metalness: 0.0,
    normalMap: tex.clothNormal, normalScale: new THREE.Vector2(0.7, 0.7),
    sheen: 0.22, sheenRoughness: 0.8, sheenColor: new THREE.Color(c.glow).lerp(new THREE.Color(0xffffff), 0.3),
    envMapIntensity: 0.3
  });
  const capeMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(c.cloth).lerp(new THREE.Color(0xffffff), 0.03).multiplyScalar(0.78), roughness: 0.88, metalness: 0.0, side: THREE.DoubleSide,
    normalMap: tex.clothNormal, normalScale: new THREE.Vector2(0.9, 0.9),
    sheen: 0.28, sheenRoughness: 0.75, sheenColor: new THREE.Color(c.cloth).lerp(new THREE.Color(0xcfd8ea), 0.45), envMapIntensity: 0.3
  });
  const leather = new THREE.MeshPhysicalMaterial({
    color: 0x6a4630, roughness: 0.68, metalness: 0.0, normalMap: proc.leatherNormal, normalScale: new THREE.Vector2(1.0, 1.0), envMapIntensity: 0.5
  });
  onHeroMaps((p) => {
    if (p.fabricN) { cloth.normalMap = p.fabricN; cloth.needsUpdate = true; capeMat.normalMap = p.fabricN; capeMat.needsUpdate = true; }
    if (p.fabricR) { cloth.roughnessMap = p.fabricR; cloth.needsUpdate = true; capeMat.roughnessMap = p.fabricR; capeMat.needsUpdate = true; }
    if (p.leatherN) { leather.normalMap = p.leatherN; leather.needsUpdate = true; }
    if (p.leatherR) { leather.roughnessMap = p.leatherR; leather.needsUpdate = true; }
  });

  const fur = new THREE.MeshStandardMaterial({ color: 0x9aa2b2, roughness: 0.95, metalness: 0.0, normalMap: proc.leatherNormal, normalScale: new THREE.Vector2(1.8, 1.8) });
  const gem = new THREE.MeshPhysicalMaterial({ color: c.gem, roughness: 0.08, metalness: 0.2, emissive: c.gem, emissiveIntensity: 2.5 + t * 0.35 + (fashion ? fashion.glowStrength * 0.5 : 0), envMapIntensity: 1.8, clearcoat: 1.0, clearcoatRoughness: 0.05, ior: 1.8 });
  const blade = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(c.primary).lerp(new THREE.Color(0xb9c2cc), 0.45), metalness: 1.0, roughness: 0.3, envMapIntensity: 1.3,
    emissive: c.glow, emissiveIntensity: 0.22 + t * 0.1,
    emissiveMap: tex.rune, normalMap: tex.metalNormal, normalScale: new THREE.Vector2(0.45, 0.45),
    clearcoat: 0.35, clearcoatRoughness: 0.2
  });
  const bladeCore = new THREE.MeshBasicMaterial({ color: 0xfff2c0 }) as unknown as THREE.MeshStandardMaterial;

  // Hair: dark-rooted scalp under-layer (strand tile), plus alpha strand cards and a strand shell for the layered locks.
  const hair = new THREE.MeshPhysicalMaterial({
    color: 0xb9c3d6, map: proc.hairTile, roughness: 0.62, metalness: 0.0, emissive: 0x141c2e, emissiveIntensity: 0.16,
    normalMap: proc.hairNormal, normalScale: new THREE.Vector2(1.2, 1.2),
    sheen: 1.0, sheenRoughness: 0.35, sheenColor: new THREE.Color(0xe8f0ff), envMapIntensity: 0.8
  });
  const hairCard = new THREE.MeshPhysicalMaterial({
    map: proc.hair, alphaTest: 0.3, transparent: false, side: THREE.DoubleSide, roughness: 0.42, metalness: 0.0,
    normalMap: proc.hairNormal, normalScale: new THREE.Vector2(0.9, 0.9),
    emissive: 0x1c263c, emissiveIntensity: 0.3, sheen: 1.0, sheenRoughness: 0.28, sheenColor: new THREE.Color(0xe8f0ff), envMapIntensity: 0.85
  });
  // Alpha strand shell just above the scalp under-layer: adds strand break-up and depth between the cards.
  const hairShell = new THREE.MeshPhysicalMaterial({
    map: proc.hair, alphaTest: 0.26, transparent: false, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.0,
    normalMap: proc.hairNormal, normalScale: new THREE.Vector2(0.7, 0.7),
    emissive: 0x161f34, emissiveIntensity: 0.22, sheen: 1.0, sheenRoughness: 0.34, sheenColor: new THREE.Color(0xe8f0ff), envMapIntensity: 0.75
  });
  // Cornea dome: clear, glossy shell over the iris that catches the environment and the key highlight.
  const cornea = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0.02, metalness: 0.0, transparent: true, opacity: 0.045, depthWrite: false,
    clearcoat: 1.0, clearcoatRoughness: 0.02, envMapIntensity: 1.1, ior: 1.376
  });
  // Eyebrows and upper lashes: alpha-tested hair cards (dark ash-brown strands with soft edges).
  const brow = new THREE.MeshStandardMaterial({ map: proc.brow, alphaTest: 0.28, side: THREE.DoubleSide, roughness: 0.7, metalness: 0.0, color: 0xffffff });
  // Painted face atlas: pore and lip-line normal map, glossy lips and oily T-zone in the roughness map, no plastic look.
  const face = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, map: proc.faceMap, normalMap: proc.faceNormal, normalScale: new THREE.Vector2(0.16, 0.16),
    roughness: 1.0, roughnessMap: proc.faceRough, metalness: 0.0,
    sheen: 0.28, sheenRoughness: 0.6, sheenColor: new THREE.Color(0xffd2bc),
    clearcoat: 0.03, clearcoatRoughness: 0.55, emissive: 0x3a1a12, emissiveIntensity: 0.07, envMapIntensity: 0.5
  });
  // Soft subsurface-style terminator: warm forward scatter where the skin turns away from the viewer.
  face.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      { float _nv = saturate(dot(normalize(normal), normalize(vViewPosition)));
        float _w = pow(1.0 - _nv, 2.0);
        outgoingLight += vec3(0.62, 0.20, 0.11) * diffuseColor.rgb * _w * 0.42; }
      #include <opaque_fragment>`);
  };
  face.customProgramCacheKey = () => 'hero_face_sss';
  // Hand atlas: same skin tone and warm scatter term, stronger crease normal, matte creases and glossy nails from the map.
  const hand = new THREE.MeshPhysicalMaterial({
    color: 0xdcc9bb, map: proc.handMap, normalMap: proc.handNormal, normalScale: new THREE.Vector2(0.42, 0.42),
    roughness: 1.0, roughnessMap: proc.handRough, metalness: 0.0,
    sheen: 0.16, sheenRoughness: 0.65, sheenColor: new THREE.Color(0xffd2bc),
    clearcoat: 0.03, clearcoatRoughness: 0.55, emissive: 0x3a1a12, emissiveIntensity: 0.04, envMapIntensity: 0.38
  });
  hand.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      { float _nv = saturate(dot(normalize(normal), normalize(vViewPosition)));
        float _w = pow(1.0 - _nv, 2.0);
        outgoingLight += vec3(0.62, 0.20, 0.11) * diffuseColor.rgb * _w * 0.30; }
      #include <opaque_fragment>`);
  };
  hand.customProgramCacheKey = () => 'hero_hand_sss';

  // Skin: soft physical material with pore normal, oily roughness variation, sheen and a warm subsurface glow.
  const skin = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, map: proc.skinMap, normalMap: proc.skinNormal, normalScale: new THREE.Vector2(0.16, 0.16),
    roughness: 0.58, roughnessMap: proc.skinRough, metalness: 0.0,
    sheen: 0.35, sheenRoughness: 0.55, sheenColor: new THREE.Color(0xffd6c2),
    clearcoat: 0.05, clearcoatRoughness: 0.5,
    emissive: 0x3c1c14, emissiveIntensity: 0.12, envMapIntensity: 0.65
  });
  skin.map!.repeat.set(2, 2);
  skin.normalMap!.repeat.set(3, 3);
  // Wet line of the lids, tear ducts and canthus shade (lips are painted on the face atlas).
  const lip = new THREE.MeshPhysicalMaterial({
    color: 0xd6a49b, roughness: 0.2, metalness: 0.0, clearcoat: 0.7, clearcoatRoughness: 0.12,
    sheen: 0.4, sheenColor: new THREE.Color(0xffc0b0), emissive: 0x3a1614, emissiveIntensity: 0.1
  });
  const eyeWhite = new THREE.MeshPhysicalMaterial({ color: 0xc2b8ad, roughness: 0.26, metalness: 0.0, clearcoat: 0.45, clearcoatRoughness: 0.08, envMapIntensity: 0.4 });
  // Eye shader: procedural iris (fibres, limbal ring, live pupil), a dark lid shadow and a sharp key-light highlight
  // on the cornea. uLight is the key light direction in view space; uPupil scales the pupil; uTime animates the fibres.
  const eyeCol = new THREE.Color(0x3d7fca).lerp(new THREE.Color(c.glow), 0.14);
  const iris = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uPupil: { value: 0.2 }, uLid: { value: 0 }, uLight: { value: new THREE.Vector3(0.34, 0.40, 0.82).normalize() },
      uInner: { value: eyeCol }, uRim: { value: new THREE.Color(0x0b1a33) }, uSclera: { value: new THREE.Color(0xf4efe8) }
    },
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main(){ vUv = uv; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `
      uniform float uTime; uniform float uPupil; uniform float uLid; uniform vec3 uLight; uniform vec3 uInner; uniform vec3 uRim;
      varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      float hash(float n){ return fract(sin(n) * 43758.5453); }
      void main(){
        vec2 p = vUv * 2.0 - 1.0; float r = length(p); if (r > 1.0) discard;
        float a = atan(p.y, p.x);
        float fib = 0.5 + 0.5 * sin(a * 46.0 + sin(r * 9.0 + uTime * 0.25) * 1.4 + hash(floor(a * 23.0)) * 3.0);
        float fib2 = 0.5 + 0.5 * sin(a * 92.0 - r * 14.0 + 1.7);
        vec3 col = mix(uRim, uInner, smoothstep(0.98, 0.42, r));
        col *= 0.62 + 0.38 * fib + 0.16 * fib2 * smoothstep(0.35, 0.7, r);
        // Collarette (warm lighter ring around the pupil).
        col += uInner * 0.35 * smoothstep(0.14, 0.42, r) * smoothstep(0.55, 0.36, r);
        // Limbal ring.
        col *= mix(0.35, 1.0, smoothstep(1.0, 0.82, r));
        // Pupil (breathes a little).
        float pr = uPupil * (1.0 + 0.06 * sin(uTime * 0.9));
        col = mix(col, vec3(0.008, 0.012, 0.022), smoothstep(pr + 0.025, pr - 0.015, r));
        // Upper lid shadow: a soft constant shade under the lid plus the blink shade.
        col *= (0.68 + 0.32 * smoothstep(0.9, 0.15, p.y)) * (1.0 - uLid * smoothstep(-0.1, 0.95, p.y));
        // Cornea highlight: reflection of the key light.
        vec3 n = normalize(vN); vec3 v = normalize(vV);
        vec3 rfl = reflect(-v, n);
        float spec = pow(max(dot(rfl, normalize(uLight)), 0.0), 180.0);
        float soft = pow(max(dot(rfl, normalize(uLight)), 0.0), 18.0);
        col += vec3(1.0, 0.98, 0.94) * (spec * 1.6 + soft * 0.12);
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.DoubleSide
  });
  const eye = eyeWhite;
  const emblem = metal(c.accent, 0.22, c.glow, 1.1 + t * 0.3, 0.8);
  const energy = new THREE.MeshBasicMaterial({ color: c.glow }) as unknown as THREE.MeshStandardMaterial;
  const gemGlow = new THREE.SpriteMaterial({
    map: tex.glow, color: new THREE.Color(c.gem).multiplyScalar(2.0), transparent: true, opacity: 0.6,
    blending: THREE.AdditiveBlending, depthWrite: false
  });
  const shadow = new THREE.MeshBasicMaterial({ map: tex.blob, transparent: true, opacity: 0.66, depthWrite: false, color: 0xffffff, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const mats: ArmorMats = { armor, gold, bronze, dark, cloth, leather, fur, gem, blade, bladeCore, hair, hairCard, hairShell, brow, skin, face, hand, lip, eye, eyeWhite, iris, cornea, emblem, cape: capeMat, energy, gemGlow, shadow, glowHex: c.glow };
  armorCache.set(key, mats);
  return mats;
}

// General shared standard material cache for world and monsters.
const sharedCache = new Map<string, THREE.Material>();
export function stdMat(key: string, params: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
  let m = sharedCache.get(key) as THREE.MeshStandardMaterial | undefined;
  if (!m) {
    m = new THREE.MeshStandardMaterial(params);
    sharedCache.set(key, m);
  }
  return m;
}
export function basicMat(key: string, color: number, extra: Partial<THREE.MeshBasicMaterialParameters> = {}): THREE.MeshBasicMaterial {
  let m = sharedCache.get(key) as THREE.MeshBasicMaterial | undefined;
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color, ...extra });
    sharedCache.set(key, m);
  }
  return m;
}
export function glowSpriteMat(color: number, opacity = 1): THREE.SpriteMaterial {
  const key = `sprite_${color}_${opacity}`;
  let m = sharedCache.get(key) as THREE.SpriteMaterial | undefined;
  if (!m) {
    m = new THREE.SpriteMaterial({ map: getTextures().glow, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
    sharedCache.set(key, m);
  }
  return m;
}
export { THREE };
