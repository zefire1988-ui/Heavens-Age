// Shared PBR material factory. Materials are cached by key and reused everywhere.
import * as THREE from 'three';
import { getTextures } from './textures';
import { getProcTextures, onHeroMaps, FACE } from './heroTex';
import { classLookFor } from '../entities/classLook';
import { raceById } from '../../shared/races';
import { RACE_VISUALS } from '../entities/raceLook';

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
  /** Skin scatter strength shared by the face, skin, lip and hand shaders; driven per preset by the rig. */
  sss: { value: number };
  lip: THREE.MeshStandardMaterial;
  eye: THREE.MeshStandardMaterial;
  eyeWhite: THREE.MeshStandardMaterial;
  iris: THREE.ShaderMaterial;
  cornea: THREE.MeshPhysicalMaterial;
  hairShell: THREE.MeshPhysicalMaterial;
  gemGlow: THREE.SpriteMaterial;
  shadow: THREE.MeshBasicMaterial;
  cape: THREE.MeshStandardMaterial;
  /** Trousers: a clearly darker, cooler shade of the line cloth so jacket and legs never read as one piece. */
  pants: THREE.MeshStandardMaterial;
  /** Matte rubber / canvas with per-part vertex tints: sneakers, belt, cloth trims (no metal shine). */
  matte: THREE.MeshStandardMaterial;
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
  // Class palette: each class (line x tier) has its own colours from the class look (line colours shifted per tier).
  // A fashion item overrides the colours. Textures and maps are shared by every class.
  const look = classLookFor(lineId, tier);
  const c = fashion ? fashion.colors : look.colors;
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
    color: 0xffffff, vertexColors: true, metalness: 1.0, roughness: 0.44, envMapIntensity: 1.4,
    normalMap: tex.metalNormal, normalScale: new THREE.Vector2(1.3, 1.3), roughnessMap: tex.metalRough,
    clearcoat: 0.16, clearcoatRoughness: 0.2
  });
  onHeroMaps((p) => {
    if (p.metalN) { armor.normalMap = p.metalN; armor.needsUpdate = true; }
    if (p.metalR) { armor.roughnessMap = p.metalR; armor.needsUpdate = true; }
  });

  // Cloth: weave normal, colour and roughness from Fabric030 (ambientCG CC0).
  const cloth = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(c.cloth).lerp(new THREE.Color(0xffffff), 0.04).multiplyScalar(0.82), vertexColors: true, roughness: 0.86, metalness: 0.0,
    normalMap: tex.clothNormal, normalScale: new THREE.Vector2(1.0, 1.0),
    sheen: 0.08, sheenRoughness: 0.8, sheenColor: new THREE.Color(c.glow).lerp(new THREE.Color(0xffffff), 0.2),
    envMapIntensity: 0.22
  });
  // Cape: deep saturated wool, low sheen (a high sheen plus bright ambient washed it to flat pink), strong weave normal.
  const capeMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(c.cloth).lerp(new THREE.Color(0xffffff), 0.03).multiplyScalar(0.62), roughness: 0.82, metalness: 0.0, side: THREE.DoubleSide,
    normalMap: tex.clothNormal, normalScale: new THREE.Vector2(1.35, 1.35),
    sheen: 0.1, sheenRoughness: 0.7, sheenColor: new THREE.Color(c.cloth).lerp(new THREE.Color(0xcfd8ea), 0.3), envMapIntensity: 0.2
  });
  // Trousers: the line cloth pushed to a much darker, cooler shade (hue moves toward blue, lightness about half).
  const clothHSL = { h: 0, s: 0, l: 0 };
  new THREE.Color(c.cloth).getHSL(clothHSL, THREE.SRGBColorSpace);
  let dHue = 0.6 - clothHSL.h;
  if (dHue > 0.5) dHue -= 1; else if (dHue < -0.5) dHue += 1;
  const pantsColor = new THREE.Color().setHSL((clothHSL.h + dHue * 0.35 + 1) % 1, Math.max(0.26, Math.min(1, clothHSL.s * 0.85)), Math.max(0.1, clothHSL.l * 0.42), THREE.SRGBColorSpace);
  const pantsMat = new THREE.MeshPhysicalMaterial({
    color: pantsColor, roughness: 0.88, metalness: 0.0,
    normalMap: tex.clothNormal, normalScale: new THREE.Vector2(1.2, 1.2),
    sheen: 0.06, sheenRoughness: 0.8, sheenColor: new THREE.Color(c.glow).lerp(new THREE.Color(0xffffff), 0.15), envMapIntensity: 0.18
  });
  onHeroMaps((p) => {
    if (p.fabricN) { pantsMat.normalMap = p.fabricN; pantsMat.needsUpdate = true; }
    if (p.fabricR) { pantsMat.roughnessMap = p.fabricR; pantsMat.needsUpdate = true; }
  });
  // Matte rubber / canvas: non-metal parts (sneaker sole, rubber caps, upper, laces, belt, cloth trims) with vertex tints.
  const matteMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.92, metalness: 0.0 });
  const leather = new THREE.MeshPhysicalMaterial({
    color: 0x6a4630, roughness: 0.6, metalness: 0.0, normalMap: proc.leatherNormal, normalScale: new THREE.Vector2(1.1, 1.1), envMapIntensity: 0.4
  });
  onHeroMaps((p) => {
    if (p.fabricN) { cloth.normalMap = p.fabricN; cloth.needsUpdate = true; capeMat.normalMap = p.fabricN; capeMat.needsUpdate = true; }
    if (p.fabricR) { cloth.roughnessMap = p.fabricR; cloth.needsUpdate = true; capeMat.roughnessMap = p.fabricR; capeMat.needsUpdate = true; }
    if (p.leatherN) { leather.normalMap = p.leatherN; leather.needsUpdate = true; }
    if (p.leatherR) { leather.roughnessMap = p.leatherR; leather.needsUpdate = true; }
  });

  const fur = new THREE.MeshStandardMaterial({ color: 0x9aa2b2, roughness: 0.95, metalness: 0.0, normalMap: proc.leatherNormal, normalScale: new THREE.Vector2(1.8, 1.8) });
  const gem = new THREE.MeshPhysicalMaterial({ color: c.gem, roughness: 0.08, metalness: 0.2, emissive: c.gem, emissiveIntensity: 2.8 + t * 0.25 + (fashion ? fashion.glowStrength * 0.5 : 0), envMapIntensity: 1.8, clearcoat: 1.0, clearcoatRoughness: 0.05, ior: 1.8 });
  const blade = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(c.primary).lerp(new THREE.Color(0xb9c2cc), 0.45), metalness: 1.0, roughness: 0.24, envMapIntensity: 1.6,
    emissive: c.glow, emissiveIntensity: 0.22 + t * 0.1,
    emissiveMap: tex.rune, normalMap: tex.metalNormal, normalScale: new THREE.Vector2(0.45, 0.45),
    clearcoat: 0.35, clearcoatRoughness: 0.2
  });
  const bladeCore = new THREE.MeshBasicMaterial({ color: 0xfff2c0 }) as unknown as THREE.MeshStandardMaterial;

  // Skin scatter shared state. The cheap wrap + back-light model runs on every preset; the rig scales it down on low.
  const sss = { value: 1 };
  // Hair: dark-rooted scalp under-layer (strand tile), plus alpha strand cards and a strand shell for the layered locks.
  const hairHex = look.colors.hair ?? 0xaab4c6;
  const hair = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(hairHex).multiplyScalar(0.9), map: proc.hairTile, roughness: 0.62, metalness: 0.0, emissive: 0x141c2e, emissiveIntensity: 0.12,
    normalMap: proc.hairNormal, normalScale: new THREE.Vector2(1.2, 1.2),
    sheen: 0.38, sheenRoughness: 0.35, sheenColor: new THREE.Color(0xe8f0ff), envMapIntensity: 0.4
  });
  const hairCard = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(hairHex).lerp(new THREE.Color(0xffffff), 0.2), map: proc.hair, alphaTest: 0.32, transparent: false, side: THREE.DoubleSide, roughness: 0.46, metalness: 0.0,
    normalMap: proc.hairNormal, normalScale: new THREE.Vector2(0.9, 0.9),
    emissive: 0x1c263c, emissiveIntensity: 0.2, sheen: 0.38, sheenRoughness: 0.3, sheenColor: new THREE.Color(0xe8f0ff), envMapIntensity: 0.4
  });
  // Alpha strand shell just above the scalp under-layer: adds strand break-up and depth between the cards.
  const hairShell = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(hairHex).lerp(new THREE.Color(0xffffff), 0.08), map: proc.hair, alphaTest: 0.26, transparent: false, side: THREE.DoubleSide, roughness: 0.52, metalness: 0.0,
    normalMap: proc.hairNormal, normalScale: new THREE.Vector2(0.7, 0.7),
    emissive: 0x161f34, emissiveIntensity: 0.16, sheen: 0.38, sheenRoughness: 0.34, sheenColor: new THREE.Color(0xe8f0ff), envMapIntensity: 0.38
  });
  // Kajiya-Kay style two-lobe strand highlight on the hair cap, shell and cards: a white primary lobe shifted toward the
  // root and a colour-tinted secondary lobe shifted toward the tip. The strand tangent comes from the card UVs (V runs
  // root to tip), so the highlight slides along the strands as the camera or light moves.
  const hairLight = { value: new THREE.Vector3(0.32, 0.5, 0.8).normalize() };
  const kkPatch = (m: THREE.MeshPhysicalMaterial, key: string, gain: number): void => {
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uHairL = hairLight;
      shader.uniforms.uHairGain = { value: gain };
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vKkPos;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvKkPos = vViewPosition;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uHairL; uniform float uHairGain; varying vec3 vKkPos;')
        .replace('#include <opaque_fragment>', `{
          vec2 _du = dFdx(vMapUv), _dv = dFdy(vMapUv);
          vec3 _dpx = dFdx(vKkPos), _dpy = dFdy(vKkPos);
          float _det = _du.x * _dv.y - _du.y * _dv.x;
          vec3 _T = (_dpy * _du.x - _dpx * _du.y) / (_det + (_det >= 0.0 ? 1e-9 : -1e-9));
          float _tl = length(_T);
          if (_tl > 1e-5) {
            _T /= _tl;
            vec3 _N = normalize(normal); vec3 _V = normalize(vViewPosition); vec3 _H = normalize(normalize(uHairL) + _V);
            vec3 _T1 = normalize(_T + _N * 0.30);
            vec3 _T2 = normalize(_T - _N * 0.40);
            float _d1 = dot(_T1, _H), _d2 = dot(_T2, _H);
            float _s1 = sqrt(max(0.0, 1.0 - _d1 * _d1));
            float _s2 = sqrt(max(0.0, 1.0 - _d2 * _d2));
            float _mask = smoothstep(0.05, 0.6, _tl) * uHairGain;
            outgoingLight += (vec3(0.80, 0.86, 1.0) * pow(_s1, 110.0) * 0.55 + diffuseColor.rgb * vec3(1.55, 1.6, 1.75) * pow(_s2, 22.0) * 0.5) * _mask;
          }
        }
        #include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => key;
  };
  kkPatch(hair, 'hero_hair_kk', 0.55);
  kkPatch(hairCard, 'hero_hairCard_kk', 1.0);
  kkPatch(hairShell, 'hero_hairShell_kk', 0.7);

  // Cornea dome: clear, glossy shell over the iris that catches the environment and the key highlight.
  const cornea = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0.02, metalness: 0.0, transparent: true, opacity: 0.05, depthWrite: false,
    clearcoat: 1.0, clearcoatRoughness: 0.04, envMapIntensity: 0.9, ior: 1.376
  });
  // Eyebrows and upper lashes: alpha-tested hair cards (dark ash-brown strands with soft edges).
  const brow = new THREE.MeshStandardMaterial({ map: proc.brow, alphaTest: 0.28, side: THREE.DoubleSide, roughness: 0.7, metalness: 0.0, color: 0xffffff });
  // Skin scatter patch (cheap, no extra render pass): a wrapped warm terminator, a red back-light term on grazes
  // (ears, nose wings, lips glow when lit from behind) and the warm forward-scatter rim. Red travels furthest, blue
  // least, after the layered skin look of GPU Gems 3 ch. 14 / Jimenez et al. 2015. uSSS scales the whole term by preset.
  const keyDirU = { value: new THREE.Vector3(0.32, 0.5, 0.8).normalize() };
  const backDirU = { value: new THREE.Vector3(-0.25, 0.35, -0.9).normalize() };
  const sssPatch = (m: THREE.MeshPhysicalMaterial, key: string, warm: number, red: number, graz: number): void => {
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uSSS = sss; shader.uniforms.uKeyDir = keyDirU; shader.uniforms.uBackDir = backDirU;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uSSS; uniform vec3 uKeyDir; uniform vec3 uBackDir;')
        .replace('#include <opaque_fragment>', `{
          vec3 _N = normalize(normal); vec3 _V = normalize(vViewPosition);
          float _nv = saturate(dot(_N, _V));
          float _nl = dot(_N, normalize(uKeyDir));
          float _wrap = saturate((_nl + 0.5) / 1.5);
          float _soft = (1.0 - _wrap) * saturate(0.35 + 0.65 * saturate(-_nl));
          float _rim = pow(1.0 - _nv, 2.0);
          float _back = pow(saturate(dot(normalize(uBackDir), -_V)), 1.5);
          float _thin = 0.25 + 0.75 * _rim;
          outgoingLight += diffuseColor.rgb * uSSS * (
            vec3(0.95, 0.42, 0.24) * _soft * ${warm.toFixed(2)} +
            vec3(1.00, 0.20, 0.08) * _back * _thin * ${red.toFixed(2)} +
            vec3(0.64, 0.22, 0.11) * _rim * ${graz.toFixed(2)});
        }
        #include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => key;
  };

  // Painted face atlas: pore and crease normal map, glossy lips and oily T-zone in the roughness map, no plastic look.
  const face = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, map: proc.faceMap, normalMap: proc.faceNormal, normalScale: new THREE.Vector2(0.36, 0.36),
    roughness: 1.0, roughnessMap: proc.faceRough, metalness: 0.0,
    sheen: 0.08, sheenRoughness: 0.6, sheenColor: new THREE.Color(0xffc4a6),
    clearcoat: 0.03, clearcoatRoughness: 0.5, emissive: 0x3a1a12, emissiveIntensity: 0.05, envMapIntensity: 0.28
  });
  sssPatch(face, 'hero_face_sss2', 0.16, 0.34, 0.26);
  // Hand atlas: same skin tone and warm scatter term, stronger crease normal, matte creases and glossy nails from the map.
  const hand = new THREE.MeshPhysicalMaterial({
    color: 0xe0c4ae, map: proc.handMap, normalMap: proc.handNormal, normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 1.0, roughnessMap: proc.handRough, metalness: 0.0,
    sheen: 0.06, sheenRoughness: 0.65, sheenColor: new THREE.Color(0xffc4a6),
    clearcoat: 0.04, clearcoatRoughness: 0.55, emissive: 0x3a1a12, emissiveIntensity: 0.03, envMapIntensity: 0.24
  });
  sssPatch(hand, 'hero_hand_sss2', 0.14, 0.2, 0.22);

  // Skin: soft physical material with pore normal, oily roughness variation, sheen and the same scatter (ears, neck).
  const skin = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    vertexColors: true, map: proc.skinMap, normalMap: proc.skinNormal, normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.62, roughnessMap: proc.skinRough, metalness: 0.0,
    sheen: 0.1, sheenRoughness: 0.55, sheenColor: new THREE.Color(0xffc8ae),
    clearcoat: 0.04, clearcoatRoughness: 0.5,
    emissive: 0x3c1c14, emissiveIntensity: 0.08, envMapIntensity: 0.3
  });
  skin.map!.repeat.set(2, 2);
  skin.normalMap!.repeat.set(4, 4);
  sssPatch(skin, 'hero_skin_sss2', 0.16, 0.42, 0.24);
  // Wet line of the lids, tear ducts and canthus shade (lips are painted on the face atlas).
  const lip = new THREE.MeshPhysicalMaterial({
    color: 0xd6a49b, roughness: 0.2, metalness: 0.0, clearcoat: 0.7, clearcoatRoughness: 0.12,
    sheen: 0.2, sheenColor: new THREE.Color(0xffc0b0), emissive: 0x3a1614, emissiveIntensity: 0.1, envMapIntensity: 0.4
  });
  sssPatch(lip, 'hero_lip_sss2', 0.08, 0.24, 0.14);
  // Sclera: warm off-white with fine veins only on the bare sclera (away from the iris) and a lid shadow that follows
  // the blink weight (uLid is the same uniform object as the iris shader's).
  const eyePreset = { uLid: { value: 0 } };
  const eyeWhite = new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: proc.sclera, roughness: 0.44, metalness: 0.0, clearcoat: 0.06, clearcoatRoughness: 0.25, envMapIntensity: 0.16 });
  eyeWhite.onBeforeCompile = (shader) => {
    shader.uniforms.uLid = eyePreset.uLid;
    shader.uniforms.uEye = { value: new THREE.Vector4(FACE.eyeX, FACE.eyeY, FACE.eyeZ, FACE.eyeR) };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vEyeP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvEyeP = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uLid; uniform vec4 uEye; varying vec3 vEyeP;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          float _sx = vEyeP.x > 0.0 ? 1.0 : -1.0;
          vec3 _d = normalize((vEyeP - vec3(_sx * uEye.x, uEye.y, uEye.z)) / uEye.w);
          // Soft shade where the eyeball tucks under the lids and into the corners (veins come from the sclera map).
          float _top = smoothstep(-0.10, 0.80, _d.y);
          float _corner = smoothstep(-0.55, -0.95, _d.y);
          float _vein = _top * 0.16 + _corner * 0.22;
          diffuseColor.rgb *= 1.0 - _vein - 0.5 * uLid * smoothstep(-0.25, 0.5, _d.y);
        }`);
  };
  eyeWhite.customProgramCacheKey = () => 'hero_eyeWhite2';
  // Eye shader: procedural iris (fibres, collarette, limbal ring band, live pupil) with a centred iris disc sampled straight
  // from the cap UV, so both eyes show the same round iris and pupil (no view-dependent slide), lid shadow that follows
  // the blink weight and one fixed upper-left cornea catchlight that sits in the same spot on both eyes.
  const eyeCol = new THREE.Color(0x4c6a7c).lerp(new THREE.Color(c.glow), 0.07);
  const iris = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uPupil: { value: 0.17 }, uLid: eyePreset.uLid, uLight: { value: new THREE.Vector3(0.34, 0.40, 0.82).normalize() },
      uInner: { value: eyeCol }, uRim: { value: new THREE.Color(0x0b1a33) }, uSclera: { value: new THREE.Color(0xf4efe8) },
      uDepth: { value: 0.06 }, uCornea: { value: 1.376 }, uMap: { value: proc.iris }
    },
    vertexShader: `varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform float uTime; uniform float uPupil; uniform float uLid; uniform vec3 uLight; uniform vec3 uInner; uniform vec3 uRim;
      uniform sampler2D uMap;
      varying vec2 vUv;
      float hash(float n){ return fract(sin(n) * 43758.5453); }
      void main(){
        vec2 p0 = vUv * 2.0 - 1.0; if (length(p0) > 1.0) discard;
        // Centred iris: the pattern comes straight from the cap UV, so the iris and pupil are round and the same on both eyes.
        vec2 p = p0;
        float r = length(p0);
        float a = atan(p.y, p.x);
        float fib = 0.5 + 0.5 * sin(a * 46.0 + sin(r * 9.0 + uTime * 0.25) * 1.4 + hash(floor(a * 23.0)) * 3.0);
        float fib2 = 0.5 + 0.5 * sin(a * 92.0 - r * 14.0 + 1.7);
        // Iris map: radial fibres from the pupil outward, a darker collarette ring and a ragged limbal ring.
        vec3 mapc = texture2D(uMap, vec2(0.5 + 0.5 * p.x, 0.5 + 0.5 * p.y)).rgb;
        vec3 col = mix(mix(uRim, uInner, smoothstep(0.98, 0.42, r)) * (0.70 + 0.30 * fib + 0.10 * fib2 * smoothstep(0.35, 0.7, r)), mapc, 0.65) * 0.92;
        // Collarette: a darker scalloped ring around the pupil.
        col *= 1.0 - 0.32 * smoothstep(0.30, 0.37, r) * smoothstep(0.52, 0.42, r);
        // Limbal ring: a soft, slightly ragged dark edge (the map carries the ragged inner boundary).
        float limb = smoothstep(0.82, 0.93, r) * smoothstep(1.0, 0.94, r);
        col = mix(col, uRim * 0.4, limb * 0.6);
        col *= mix(0.58, 1.0, smoothstep(1.0, 0.86, r));
        // Pupil (breathes a little), always at the centre of the iris.
        float pr = uPupil * (1.0 + 0.055 * sin(uTime * 0.7) + 0.02 * sin(uTime * 1.9 + 1.0));
        col = mix(col, vec3(0.008, 0.012, 0.022), smoothstep(pr + 0.025, pr - 0.015, r));
        // Upper lid shadow: a soft constant shade under the lid plus the blink shade.
        col *= (0.80 + 0.20 * smoothstep(0.9, 0.15, p0.y)) * (0.86 + 0.14 * smoothstep(0.72, 0.30, r)) * (1.0 - uLid * smoothstep(-0.1, 0.95, p0.y));
        // Cornea highlight: one soft catchlight at the upper left of the iris, the same spot on both eyes.
        col += vec3(1.0, 0.98, 0.94) * smoothstep(0.30, 0.10, length(p0 - vec2(-0.30, 0.32))) * 0.50;
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.DoubleSide
  });
  const eye = eyeWhite;
  const energy = new THREE.MeshBasicMaterial({ color: c.glow }) as unknown as THREE.MeshStandardMaterial;
  const gemGlow = new THREE.SpriteMaterial({
    map: tex.glow, color: new THREE.Color(c.gem).multiplyScalar(1.05), transparent: true, opacity: 0.4,
    blending: THREE.AdditiveBlending, depthWrite: false
  });
  // Contact shadow map: a private radial blob canvas. The shared texture-pack blob sampled as fully transparent in
  // the main game renderer (no contact shadow under the hero at all); a fresh canvas texture drawn here renders.
  const blobC = document.createElement('canvas'); blobC.width = 128; blobC.height = 128;
  const bg = blobC.getContext('2d')!;
  const bgrad = bg.createRadialGradient(64, 64, 4, 64, 64, 64);
  bgrad.addColorStop(0, 'rgba(0,0,0,0.85)'); bgrad.addColorStop(0.45, 'rgba(0,0,0,0.5)'); bgrad.addColorStop(0.8, 'rgba(0,0,0,0.12)'); bgrad.addColorStop(1, 'rgba(0,0,0,0)');
  bg.fillStyle = bgrad; bg.fillRect(0, 0, 128, 128);
  const shadow = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(blobC), transparent: true, opacity: 0.66, depthWrite: false, color: 0xffffff, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const mats: ArmorMats = { armor, gold, bronze, dark, cloth, leather, fur, gem, blade, bladeCore, hair, hairCard, hairShell, brow, skin, face, hand, sss, lip, eye, eyeWhite, iris, cornea, cape: capeMat, pants: pantsMat, matte: matteMat, energy, gemGlow, shadow, glowHex: c.glow };
  armorCache.set(key, mats);
  return mats;
}

// Race look materials reuse the cached base set and only clone the three head materials that change. Human and the
// four original races receive the base set untouched, so their look and triangle/draw counts stay exactly as before.
const raceMatCache = new WeakMap<ArmorMats, Map<string, ArmorMats>>();

export function getRaceMats(base: ArmorMats, race: string | undefined): ArmorMats {
  const id = raceById(race).id;
  const rv = RACE_VISUALS[id];
  if (!rv) return base;
  let byRace = raceMatCache.get(base);
  if (!byRace) { byRace = new Map(); raceMatCache.set(base, byRace); }
  const hit = byRace.get(id);
  if (hit) return hit;
  const face = base.face.clone();
  face.color.setRGB(rv.faceMul[0], rv.faceMul[1], rv.faceMul[2]);
  face.emissive.setHex(rv.emissive);
  face.emissiveIntensity = rv.emissiveFace;
  face.sheenColor.setHex(rv.sheen);
  face.onBeforeCompile = base.face.onBeforeCompile;
  face.customProgramCacheKey = base.face.customProgramCacheKey;
  const skin = base.skin.clone();
  skin.color.setRGB(rv.skinMul[0], rv.skinMul[1], rv.skinMul[2]);
  skin.emissive.setHex(rv.emissive);
  skin.emissiveIntensity = rv.emissiveSkin;
  (skin as THREE.MeshPhysicalMaterial).sheenColor.setHex(rv.sheen);
  skin.vertexColors = true;
  skin.onBeforeCompile = base.skin.onBeforeCompile;
  skin.customProgramCacheKey = base.skin.customProgramCacheKey;
  const iris = base.iris.clone();
  // Keep the same blink-weight uniform object as the shared sclera material so lid shade stays in step.
  iris.uniforms.uLid = base.iris.uniforms.uLid;
  iris.uniforms.uInner.value.setHex(rv.irisInner);
  iris.uniforms.uRim.value.setHex(rv.irisRim);
  const out: ArmorMats = { ...base, face, skin, iris };
  byRace.set(id, out);
  return out;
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
