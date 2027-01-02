// Open world: streaming terrain, sky, water, weather, instanced scenery, landmarks, towns, NPCs and dungeon portals.
import * as THREE from 'three';
import { CONTINENTS, CONTINENT_NAME, QUALITY_PRESETS, WORLD, continentCenter, type QualityName } from '../../shared/constants';
import { TOWN_FLATS, CAPITAL_PLATEAU, worldHeight, groundHeight, slopeAt, continentAt, fbm2, hexToLinear, TOWN_FLOOR_Y, townFloorAt, TERRAIN_CHUNK, terrainSegFor, terrainSurfaceY } from '../../shared/world-data';
import { CITADEL_SPEC, COURT_PROPS } from '../../shared/citadelSpec';
import { anyBlockerContains, type CamBlocker } from '../../shared/cameraBlock';
import { hash2, clamp, smoothstep, lerp } from '../../shared/rng';
import type { ContinentDef } from '../../shared/types-extra';
import type { DungeonDef, LandmarkDef, TownDef } from '../../shared/types';
import type { Content } from '../data';
import { getTextures } from '../core/textures';
import type { EngineRenderer } from '../core/renderer';
import { stdMat, glowSpriteMat, basicMat } from '../core/materials';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { onWorldMaps, getWorldMap, useSurface, markPlain, type WorldMapName } from '../core/worldTex';
import { woodPropGeo } from './props';
import { buildCitadel } from './citadel';
import { buildHouse, addLantern, makeBuildingMats, auditBuildingMaterials, auditLanterns, auditGlows, bannerMaterial, setWindowGlow, setBannerWind, type BuildMats } from './buildings';
import { joinTitleName } from '../../shared/npcPrompt';
import { addNpcFigure, NpcRig } from '../entities/npcRig';
import { buildFloorField, pickFloorField, seatNpcsOnFloor, type FloorField, type FloorSample } from './floorField';
import { buildCitadelField } from './citadelField';
import { collectCamBlockers, pickTownArrivalIn, type TownArrival } from './townClear';
import { safeZoneRadius, inTownTreeClear } from '../core/spawnRules';
import { ensureTownTexLoad, townTexTierFor } from '../core/townTex4k';
import { ensureCrystalTexLoad, crystalTexTierFor } from '../core/crystalTex4k';
import { animateTeleportCrystal, CRYSTAL_NODE } from './teleportCrystal';
import { applyGateOpenings, fieldHalfForTown } from './townGates';
import { buildTownWilds } from './wildsBuild';
import { landFieldAt } from '../../shared/continentShapes';
import { subBiomeAt, subBiomeBlendAt, subBiomesForContinent, type SubBiomeDef } from '../../shared/biomes';
import { continentLookFor, subBiomeLookOf, type ContinentLook, type SubBiomeLook } from '../../shared/biomeLook';
import { biomeTexTierFor, getBiomeTex, prefetchBiomeTex, requestBiomeTex, setBiomeTexPins, setBiomeTexQuality, type BiomeTexSet } from '../core/biomeTex4k';
import { setMonsterTexQuality } from '../core/monsterTex4k';

/**
 * Soft pale-gold ground ribbon on the terrain at a town's safe-zone edge (built-up edge + 75 ft). One mesh per town,
 * no light, no per-frame cost, visible on every quality tier. It reads as a safe boundary, not a glowing wall.
 */
export function buildSafeZoneRing(t: { x: number; z: number; y: number; capital?: boolean }): THREE.Mesh {
  const radius = safeZoneRadius(t), halfWidth = 0.28, segs = 96;
  const pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    for (let k = 0; k < 2; k++) {
      const r = radius + (k === 0 ? -halfWidth : halfWidth);
      const wx = t.x + ca * r, wz = t.z + sa * r;
      pos.push(ca * r, worldHeight(wx, wz) - t.y + 0.14, sa * r);
    }
    if (i < segs) { const b = i * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffe6b0, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'town_safe_zone_ring';
  mesh.renderOrder = 1;
  mesh.userData.decor = true;
  mesh.userData.noCamBlock = true;
  mesh.userData.safeZoneRing = true;
  return mesh;
}

const CHUNK = TERRAIN_CHUNK;
const MAX_TREES = 1600;
const MAX_ROCKS = 900;
const MAX_GRASS = 8000;
const _dummy = new THREE.Object3D();
const _col = new THREE.Color();
const _subCol = new THREE.Color();
// Scratch objects for the water reflection camera (no per-frame allocation).
const _vN = new THREE.Vector3(), _vM = new THREE.Vector3(), _vC = new THREE.Vector3(), _vV = new THREE.Vector3(), _vL = new THREE.Vector3(), _vT = new THREE.Vector3();
const _rot = new THREE.Matrix4();
const _plane = new THREE.Plane(), _clip = new THREE.Vector4(), _q = new THREE.Vector4();
const _cDuskSun = new THREE.Color(0xff9550), _cMoon = new THREE.Color(0x9fb8ff), _cDuskFog = new THREE.Color(0xffb07a), _cNightFog = new THREE.Color(0x0c1424);
const _cWhite = new THREE.Color(0xffffff), _cBird = new THREE.Color(0x1c2430);

/** Drawn plaza floor of a plain town: raised stone disc (top TOWN_FLOOR_Y, sloped outer rim to the terrain), flush
 *  inner inlay. Shared by buildTown and the walkable floor field tests so both sample the same real meshes. */
export function addTownFloor(g: THREE.Group, c: ContinentDef): void {
  // Plaza slab top sits exactly at TOWN_FLOOR_Y, the height the player ground function uses (shared/world-data.ts).
  const plazaM = wetStone('town_plaza_' + c.id, c.ground.rock); useSurface(plazaM, 'wall', 20, 0.9);
  const plaza = new THREE.Mesh(new THREE.CylinderGeometry(42, 44, 0.6, 36), plazaM);
  plaza.position.y = TOWN_FLOOR_Y - 0.3; plaza.receiveShadow = true; g.add(plaza);
  const plaza2M = wetStone('town_plaza2_' + c.id, new THREE.Color(c.ground.rock).lerp(new THREE.Color(0xdfe6ee), 0.35).getHex()); useSurface(plaza2M, 'cliff', 7, 0.8);
  const plazaInner = new THREE.Mesh(new THREE.CylinderGeometry(15, 15, 0.12, 32), plaza2M);
  // Inlay ring is flush with the slab top (1 mm proud so it never z-fights, and the player's soles stay on the floor).
  plazaInner.position.y = TOWN_FLOOR_Y - 0.06 + 0.001; plazaInner.receiveShadow = true; g.add(plazaInner);
}

export interface NpcInfo { id: string; name: string; type: 'job' | 'forge' | 'bank' | 'shop' | 'guild' | 'arena' | 'healer' | 'stones' | 'equipment' | 'mailbox' | 'quest' | 'daily' | 'holiday'; x: number; y: number; z: number; townId: string; group: THREE.Group; rig?: NpcRig; }
export interface PortalInfo { id: string; name: string; x: number; y: number; z: number; tier: number; def: DungeonDef; }
export interface TownInfo { id: string; name: string; x: number; z: number; y: number; capital: boolean; }

interface ChunkEntry { mesh: THREE.Mesh; cx: number; cz: number; seg: number; }
interface ChunkReq { key: string; gen: number; x0: number; z0: number; size: number; seg: number; cx: number; cz: number; dist: number; }
interface PendingEntry { cx: number; cz: number; }

const SKY_VERT = `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_Position.z = gl_Position.w; }`;
// Hero-tight sun shadow cascade: distance of the sun from the hero, and the ambient/environment balance.
const SUN_DIST = 80;
const HEMI_SCALE = 0.48;
const ENV_DAY = 0.7;
// Town look: inside a citadel the sun and sky fill rise a little, haze drops and reflections grow, so the 4K
// stone, slate and paving read clean and cinematic. One smooth 0..1 factor, only uniform values change per frame.
const TOWN_SUN_BOOST = 0.06, TOWN_AMB_BOOST = 0.08, TOWN_FOG_CUT = 0.28, TOWN_ENV_BOOST = 0.12;

const SKY_FRAG = `uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uSunColor; uniform vec3 uSunDir; uniform vec3 uMoonDir; uniform float uNight; uniform float uTime; varying vec3 vDir;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(hash(i), hash(i+vec2(1.0,0.0)), f.x), mix(hash(i+vec2(0.0,1.0)), hash(i+vec2(1.0,1.0)), f.x), f.y); }
float fbm(vec2 p){ float s = 0.0; float a = 0.5; for (int i = 0; i < 4; i++) { s += noise(p) * a; p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return s; }
void main(){
  vec3 d = normalize(vDir);
  float h = clamp(d.y, 0.0, 1.0);
  vec3 nightTop = vec3(0.012, 0.022, 0.07); vec3 nightHor = vec3(0.06, 0.09, 0.19);
  vec3 top = mix(uTop, nightTop, uNight); vec3 hor = mix(uHorizon, nightHor, uNight);
  float sunUp = smoothstep(-0.08, 0.12, uSunDir.y);
  // Three stop horizon gradient: dense haze low, saturated mid sky, deep zenith.
  vec3 mid = mix(hor, top, 0.55) * (1.0 + 0.14 * (1.0 - uNight));
  vec3 col = mix(hor, mid, smoothstep(0.0, 0.24, h));
  col = mix(col, top, smoothstep(0.2, 0.9, pow(h, 0.75)));
  vec3 sf = normalize(vec3(uSunDir.x, 0.0, uSunDir.z) + vec3(1e-5));
  vec3 df = normalize(vec3(d.x, 0.0, d.z) + vec3(1e-5));
  float az = max(dot(df, sf), 0.0);
  float low = 1.0 - smoothstep(0.0, 0.42, uSunDir.y);
  float hz = 1.0 - smoothstep(0.0, 0.42, h);
  // Low sun: warm sunrise and sunset band hugging the horizon on the sun side.
  col = mix(col, vec3(0.95, 0.4, 0.17), low * 0.46 * (1.0 - uNight * 0.6) * (0.22 + 0.78 * pow(az, 4.0)) * hz);
  col += uSunColor * low * 0.2 * pow(az, 8.0) * (1.0 - uNight) * hz;
  float sd = max(dot(d, normalize(uSunDir)), 0.0);
  col += uSunColor * sunUp * (pow(sd, 420.0) * 3.2 + pow(sd, 24.0) * 0.42 + pow(sd, 4.0) * 0.16);
  // Moon disc and halo at night.
  float md = max(dot(d, normalize(uMoonDir)), 0.0);
  col += vec3(0.75, 0.84, 1.0) * uNight * (pow(md, 900.0) * 2.6 + pow(md, 42.0) * 0.22 + pow(md, 6.0) * 0.06);
  // Stars fade in as the sun drops.
  float sfade = smoothstep(0.12, 0.8, uNight);
  if (sfade > 0.01 && d.y > -0.02) {
    vec2 sp = d.xz / (d.y + 0.42) * 46.0;
    vec2 cell = floor(sp); vec2 f = fract(sp) - 0.5;
    float rnd = hash(cell);
    float star = step(0.986, rnd) * smoothstep(0.14, 0.0, length(f - (vec2(hash(cell + 3.1), hash(cell + 7.7)) - 0.5) * 0.5));
    float tw = 0.65 + 0.35 * sin(uTime * 2.2 + rnd * 90.0);
    col += vec3(0.85, 0.9, 1.0) * star * tw * sfade * 1.5 * smoothstep(0.0, 0.28, d.y);
  }
  // Two cloud decks drift at different speeds: soft banded layers with parallax and sun-lit tops.
  float ch = max(d.y + 0.05, 0.0);
  vec2 cuv = d.xz / (ch + 0.24);
  vec2 cp1 = cuv * 0.85 + vec2(uTime * 0.0032, uTime * 0.0011);
  vec2 cp2 = cuv * 1.75 + vec2(-uTime * 0.0055, uTime * 0.0021);
  float w1 = fbm(cp1);
  float w2 = fbm(cp2 + w1 * 0.9);
  float cover = smoothstep(0.46, 0.8, w1 * 0.66 + w2 * 0.34) * smoothstep(-0.02, 0.24, d.y);
  float lit = pow(max(dot(df, sf), 0.0), 2.0) * sunUp;
  vec3 cloudLit = mix(hor, vec3(1.0, 0.97, 0.93), 0.62) + uSunColor * lit * 0.32;
  vec3 cloudDark = mix(mix(hor, top, 0.55) * 0.76, vec3(0.22, 0.28, 0.46), uNight * 0.7);
  vec3 cloudCol = mix(cloudDark, cloudLit, smoothstep(0.32, 0.82, w2));
  col = mix(col, cloudCol, cover * (0.74 - 0.3 * uNight));
  if (d.y < 0.0) col = mix(hor, hor * 0.5, clamp(-d.y * 3.0, 0.0, 1.0));
  // Fine dither removes 8-bit banding in the sky gradient and horizon glow.
  col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}`;

const WATER_VERT = `varying vec3 vWorld; varying vec2 vUv; void main(){ vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vWorld = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`;
const WATER_FRAG = `uniform vec3 uDeep; uniform vec3 uShallow; uniform vec3 uSky; uniform vec3 uTop; uniform vec3 uSunColor; uniform vec3 uSunDir; uniform vec3 uMoonDir; uniform vec3 uFogColor; uniform float uFogDensity; uniform float uTime; uniform float uNight; uniform float uUseRefl; uniform sampler2D uNorm; uniform sampler2D uRefl; uniform mat4 uReflMatrix; varying vec3 vWorld; varying vec2 vUv;
float wave(vec2 p){ return sin(p.x*0.09 + uTime*0.8) * 0.5 + sin(p.y*0.13 - uTime*0.6) * 0.5 + sin((p.x+p.y)*0.21 + uTime*1.3) * 0.25; }
void main(){
  vec2 p = vWorld.xz;
  float h0 = wave(p); float e = 2.0;
  float hx = wave(p + vec2(e, 0.0)); float hz = wave(p + vec2(0.0, e));
  vec3 swell = vec3(h0 - hx, 0.0, h0 - hz) * 0.42;
  // Scrolling ripple normal map in three layers: slow swell, wind chop and fine cross ripples.
  vec2 uv = p * 0.03;
  vec3 n1 = texture2D(uNorm, uv + vec2(uTime * 0.013, uTime * 0.008)).xyz * 2.0 - 1.0;
  vec3 n2 = texture2D(uNorm, uv * 2.6 + vec2(-uTime * 0.021, uTime * 0.012)).xyz * 2.0 - 1.0;
  vec3 n3 = texture2D(uNorm, uv * 0.42 + vec2(uTime * 0.0035, -uTime * 0.0028)).xyz * 2.0 - 1.0;
  vec3 n = normalize(vec3(swell.x + n1.xy * 0.5 + n2.xy * 0.36 + n3.xy * 0.5, 0.8));
  vec3 v = normalize(cameraPosition - vWorld);
  float fres = clamp(pow(1.0 - max(dot(n, v), 0.0), 4.0) * 1.15 + 0.05, 0.0, 0.94);
  // Reflection: sky gradient, replaced on the high tier by the planar reflection (mirrored scene render:
  // sky, mountains, town and hero), distorted by the ripple normal.
  vec3 refl = reflect(-v, n);
  vec3 skyR = mix(uSky, uTop, clamp(pow(max(refl.y, 0.0), 0.55), 0.0, 1.0));
  float sg = pow(max(dot(refl, normalize(uSunDir)), 0.0), 9.0);
  skyR += uSunColor * sg * 0.35 * (1.0 - uNight);
  if (uUseRefl > 0.5) {
    vec4 rp = uReflMatrix * vec4(vWorld, 1.0);
    vec2 ruv = rp.xy / max(rp.w, 1e-4);
    ruv += n.xz * 0.05 + n.xy * 0.02;
    vec3 rt = texture2D(uRefl, clamp(ruv, 0.002, 0.998)).rgb;
    // Fade the real reflection toward the sky colour at grazing angles so the far lake blends into the horizon.
    skyR = mix(skyR, rt, 0.88 * (1.0 - 0.45 * pow(1.0 - fres, 2.0)));
  }
  float bodyMix = clamp(0.26 + 0.3 * h0 + 0.34 * n2.z + 0.2 * n3.y, 0.0, 1.0);
  vec3 body = mix(uDeep, uShallow, bodyMix);
  vec3 col = mix(body, skyR, fres);
  vec3 hv = normalize(v + normalize(uSunDir));
  float spec = max(dot(n, hv), 0.0);
  col += uSunColor * (pow(spec, 260.0) * 3.0 + pow(spec, 28.0) * 0.28) * (1.0 - uNight * 0.65);
  vec3 mhv = normalize(v + normalize(uMoonDir));
  col += vec3(0.7, 0.8, 1.0) * uNight * pow(max(dot(n, mhv), 0.0), 110.0) * 1.5;
  // Foam: drifting bands, wave crests and fine scud on the ripples.
  float band = sin(p.x * 0.07 + p.y * 0.05 + uTime * 0.4) * 0.5 + 0.5;
  float crest = sin(p.x * 0.43 - p.y * 0.31 + uTime * 1.1) * sin(p.y * 0.37 + uTime * 0.7) * 0.5 + 0.5;
  float scud = length(n1.xy) * (0.55 + 0.45 * crest);
  float foam = smoothstep(0.9, 1.0, band) * 0.15 + smoothstep(0.88, 1.0, crest) * 0.09 + smoothstep(0.7, 0.96, scud) * 0.12;
  foam *= 0.3 + fres * 1.25;
  col = mix(col, mix(vec3(0.9, 0.95, 1.0), uSky, 0.35), clamp(foam, 0.0, 0.55));
  col = mix(col, col * vec3(0.34, 0.42, 0.58), uNight * 0.55);
  // Depth fog: the lake melts into the valley haze at a distance (cold blue mountain air).
  float wf = length(cameraPosition - vWorld);
  float fogK = 1.0 - exp(-uFogDensity * uFogDensity * wf * wf * 1.2);
  col = mix(col, uFogColor, clamp(fogK, 0.0, 0.92));
  gl_FragColor = vec4(col, 1.0);
}`;

const WEATHER_VERT = `attribute vec3 aOffset; attribute float aSeed; uniform float uTime; uniform vec3 uCenter; uniform vec3 uBox; uniform vec3 uDrift; uniform float uSize; varying float vAlpha;
void main(){
  vec3 p = aOffset + uDrift * uTime;
  p.x += sin(uTime * 0.7 + aSeed * 6.28) * 1.5;
  p.z += cos(uTime * 0.5 + aSeed * 6.28) * 1.5;
  p = mod(p - uCenter + uBox * 0.5, uBox) - uBox * 0.5 + uCenter;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(uSize * (150.0 / max(1.0, -mv.z)), 1.0, 7.0);
  vAlpha = smoothstep(1.2, 6.5, -mv.z) * (0.55 + 0.45 * sin(aSeed * 30.0 + uTime));
}`;
const WEATHER_FRAG = `uniform vec3 uColor; uniform float uOpacity; varying float vAlpha;
void main(){ float d = length(gl_PointCoord - vec2(0.5)); float a = smoothstep(0.5, 0.08, d) * vAlpha * uOpacity; if (a < 0.01) discard; gl_FragColor = vec4(uColor, a); }`;

// Low ground mist: soft camera-facing sheets instanced around the player (one draw call).
const MIST_VERT = `uniform float uTime; varying vec2 vUv; varying float vFade;
void main(){
  vUv = uv;
  vec3 c = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float sx = length(instanceMatrix[0].xyz); float sy = length(instanceMatrix[1].xyz);
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 wp = c + right * position.x * sx + up * position.y * sy;
  float dc = distance(wp, cameraPosition);
  vFade = smoothstep(5.0, 24.0, dc) * (1.0 - smoothstep(75.0, 135.0, dc));
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`;
const MIST_FRAG = `uniform vec3 uColor; uniform vec3 uSunColor; uniform float uSunTint; uniform float uOpacity; uniform float uTime; varying vec2 vUv; varying float vFade;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(hash(i), hash(i+vec2(1.0,0.0)), f.x), mix(hash(i+vec2(0.0,1.0)), hash(i+vec2(1.0,1.0)), f.x), f.y); }
void main(){
  vec2 q = vUv - 0.5;
  float a = smoothstep(0.5, 0.03, length(q * vec2(1.0, 2.2)));
  float n1 = noise(vUv * vec2(2.6, 1.3) + vec2(uTime * 0.022, 0.0));
  float n2 = noise(vUv * vec2(6.0, 3.0) + vec2(-uTime * 0.015, uTime * 0.006));
  a *= 0.32 + 0.68 * (0.65 * n1 + 0.35 * n2);
  // Brighter top edge (sunlit mist over the valley), denser base.
  a *= mix(1.15, 0.65, smoothstep(0.25, 0.85, vUv.y));
  a *= vFade * uOpacity;
  if (a < 0.004) discard;
  vec3 col = mix(uColor, uColor * 0.75 + uSunColor * uSunTint, 0.55);
  gl_FragColor = vec4(col, a);
}`;

// Drifting dust / ice motes around the player (soft additive points, one draw call).
const MOTE_VERT = `attribute vec3 aOffset; attribute float aSeed; uniform float uTime; uniform vec3 uCenter; uniform vec3 uBox; varying float vAlpha;
void main(){
  vec3 p = aOffset;
  p.x += sin(uTime * 0.21 + aSeed * 6.28) * 2.2;
  p.y += sin(uTime * 0.35 + aSeed * 11.0) * 1.4 - mod(uTime * (0.25 + aSeed * 0.4), 1.0) * 1.0;
  p.z += cos(uTime * 0.18 + aSeed * 4.7) * 2.2;
  p = mod(p - uCenter + uBox * 0.5, uBox) - uBox * 0.5 + uCenter;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp((2.2 + aSeed * 3.4) * (60.0 / max(1.0, -mv.z)), 1.0, 5.0);
  vAlpha = smoothstep(0.5, 4.0, -mv.z) * (1.0 - smoothstep(30.0, 46.0, -mv.z)) * (0.5 + 0.5 * sin(uTime * 0.9 + aSeed * 40.0));
}`;
const MOTE_FRAG = `uniform vec3 uColor; uniform float uOpacity; varying float vAlpha;
void main(){ float d = length(gl_PointCoord - vec2(0.5)); float a = smoothstep(0.5, 0.05, d) * vAlpha * uOpacity; if (a < 0.01) discard; gl_FragColor = vec4(uColor, a); }`;

// Birds far off: two wing triangles per bird, flapping in the vertex shader from the instance transform (one draw call).
const BIRD_VERT = `attribute float aWing; uniform float uTime; varying float vShade;
void main(){
  vec3 p = position;
  float seed = instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.17;
  float flap = sin(uTime * 6.5 + seed * 12.0);
  p.y += aWing * flap * 0.75;
  p.x *= 1.0 - abs(aWing) * 0.18 * (1.0 - flap) * 0.5;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  vShade = 0.7 + 0.3 * flap * abs(aWing);
}`;
const BIRD_FRAG = `uniform vec3 uColor; varying float vShade; void main(){ gl_FragColor = vec4(uColor * vShade, 1.0); }`;

// Window / gate light shafts: crossed additive planes streaming out of the citadel openings in the morning sun.
const SHAFT_VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const SHAFT_FRAG = `uniform vec3 uColor; uniform float uTime; uniform float uStrength; varying vec2 vUv;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(hash(i), hash(i+vec2(1.0,0.0)), f.x), mix(hash(i+vec2(0.0,1.0)), hash(i+vec2(1.0,1.0)), f.x), f.y); }
void main(){
  // u along the beam (0 at the window, 1 far), v across.
  float along = vUv.x, across = abs(vUv.y - 0.5) * 2.0;
  float beam = smoothstep(1.0, 0.0, along) * smoothstep(1.0, 0.15, across);
  beam *= 0.55 + 0.45 * noise(vec2(along * 4.0 - uTime * 0.12, vUv.y * 2.0 + along * 1.5));
  beam *= smoothstep(0.0, 0.12, along);
  float a = beam * uStrength;
  if (a < 0.002) discard;
  gl_FragColor = vec4(uColor * (0.6 + 0.4 * along), a);
}`;

const NIGHT_HOR = new THREE.Color(0.06, 0.09, 0.19);
const NIGHT_TOP = new THREE.Color(0.012, 0.022, 0.07);

function mat(key: string, color: number, roughness = 0.8, metalness = 0.1, emissive = 0x000000, emissiveIntensity = 0, extra: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial {
  return stdMat(`w_${key}_${color}_${roughness}_${metalness}_${emissive}_${emissiveIntensity}`, { color, roughness, metalness, emissive, emissiveIntensity, envMapIntensity: 0.8, ...extra });
}
// Wet flagstone: a glossy clearcoat layer over the stone map so the plaza catches lantern and sky light after rain.
const wetCache = new Map<string, THREE.MeshPhysicalMaterial>();
function wetStone(key: string, color: number): THREE.MeshPhysicalMaterial {
  const k = `wet_${key}_${color}`;
  let m = wetCache.get(k);
  if (!m) {
    m = new THREE.MeshPhysicalMaterial({ color, roughness: 0.5, metalness: 0.05, clearcoat: 0.55, clearcoatRoughness: 0.24, envMapIntensity: 0.95 });
    wetCache.set(k, m);
  }
  return m;
}
function glowSprite(parent: THREE.Object3D, color: number, scale: number, x: number, y: number, z: number, opacity = 0.8): THREE.Sprite {
  const s = new THREE.Sprite(glowSpriteMat(color, opacity));
  s.position.set(x, y, z); s.scale.set(scale, scale, 1);
  parent.add(s);
  return s;
}
function box(parent: THREE.Object3D, m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, ry = 0, rx = 0, rz = 0, shadow = true): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, rz); mesh.castShadow = shadow; mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
function cyl(parent: THREE.Object3D, m: THREE.Material, rt: number, rb: number, h: number, x: number, y: number, z: number, seg = 12, rx = 0, ry = 0, rz = 0, shadow = true): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
  mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, rz); mesh.castShadow = shadow; mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
function sphere(parent: THREE.Object3D, m: THREE.Material, r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, shadow = true): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 10), m);
  mesh.position.set(x, y, z); mesh.scale.set(sx, sy, sz); mesh.castShadow = shadow;
  parent.add(mesh);
  return mesh;
}

// ---- Detail helpers: water ripples, needle and leaf cards, fractured rock ----
function hashf(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = (h ^ (h >>> 13)) * 1274126177; h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function makeWaterNormal(): THREE.DataTexture {
  const S = 64; const data = new Uint8Array(S * S * 4); const h = new Float32Array(S * S); const T = Math.PI * 2;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    h[y * S + x] = Math.sin(T * (u * 2 + v * 1)) * 0.45 + Math.sin(T * (u * 3 - v * 2)) * 0.3 + Math.sin(T * (u * 5 + v * 4)) * 0.16 + Math.sin(T * (u - v * 3)) * 0.25;
  }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = h[y * S + ((x + 1) % S)] - h[y * S + ((x + S - 1) % S)];
    const dy = h[((y + 1) % S) * S + x] - h[((y + S - 1) % S) * S + x];
    const nx = -dx * 1.6, ny = -dy * 1.6, l = Math.hypot(nx, ny, 1); const i = (y * S + x) * 4;
    data[i] = (nx / l * 0.5 + 0.5) * 255; data[i + 1] = (ny / l * 0.5 + 0.5) * 255; data[i + 2] = (1 / l * 0.5 + 0.5) * 255; data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}
function makeLeafTexture(): THREE.CanvasTexture {
  const S = 128; const c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d')!;
  g.clearRect(0, 0, S, S);
  for (let i = 0; i < 110; i++) {
    const a = hashf(i, 1, 31) * Math.PI * 2, r = Math.sqrt(hashf(i, 2, 31)) * S * 0.36;
    const x = S / 2 + Math.cos(a) * r, y = S / 2 + Math.sin(a) * r;
    const l = (170 + hashf(i, 3, 31) * 85) | 0;
    g.save(); g.translate(x, y); g.rotate(hashf(i, 4, 31) * Math.PI);
    g.fillStyle = `rgb(${l},${l},${l})`;
    g.beginPath(); g.ellipse(0, 0, 7 + hashf(i, 5, 31) * 6, 3.4 + hashf(i, 6, 31) * 2.2, 0, 0, Math.PI * 2); g.fill();
    g.restore();
  }
  // Solid centre patch so the dark core (uv 0.5, 0.5) stays opaque.
  g.fillStyle = 'rgb(150,150,150)'; g.beginPath(); g.arc(S / 2, S / 2, S * 0.2, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true; return t;
}
function makeNeedleTexture(): THREE.CanvasTexture {
  const S = 64; const c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d')!;
  g.fillStyle = 'rgb(196,196,196)'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 240; i++) {
    const x = hashf(i, 1, 47) * S, y = hashf(i, 2, 47) * S, len = 4 + hashf(i, 3, 47) * 7, l = (110 + hashf(i, 4, 47) * 120) | 0;
    g.strokeStyle = `rgba(${l},${l},${l},0.8)`; g.lineWidth = 1;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (hashf(i, 5, 47) - 0.5) * 4, y + len); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 2); t.anisotropy = 4; t.needsUpdate = true; return t;
}
function makeConiferGeo(): THREE.BufferGeometry {
  const geos: THREE.BufferGeometry[] = [];
  const tiers = [
    { y: 0.05, r: 0.5, h: 0.42, n: 10, dark: 0.6 }, { y: 0.31, r: 0.41, h: 0.37, n: 9, dark: 0.72 },
    { y: 0.55, r: 0.31, h: 0.33, n: 8, dark: 0.84 }, { y: 0.76, r: 0.2, h: 0.27, n: 7, dark: 0.95 }
  ];
  for (let ti = 0; ti < tiers.length; ti++) {
    const t = tiers[ti]; const g = new THREE.ConeGeometry(t.r, t.h, t.n, 1, false); g.translate(0, t.y + t.h * 0.5, 0);
    const pos = g.getAttribute('position') as THREE.BufferAttribute; const col = new Float32Array(pos.count * 3);
    for (let k = 0; k < pos.count; k++) {
      const px = pos.getX(k), py = pos.getY(k), pz = pos.getZ(k); const rad = Math.hypot(px, pz); const ang = Math.atan2(pz, px);
      if (rad > 0.01 && py < t.y + t.h * 0.6) {
        const j = 0.8 + 0.42 * Math.abs(Math.sin(ang * 3.1 + ti * 1.9 + 0.6));
        pos.setX(k, px * j); pos.setZ(k, pz * j); pos.setY(k, py - 0.04 * (j - 0.8) / 0.42);
      }
      const up = clamp((py - t.y) / t.h, 0, 1);
      const shade = t.dark * (0.72 + 0.46 * up) * (0.88 + 0.12 * Math.sin(ang * 5.0 + ti * 2.0));
      col[k * 3] = shade; col[k * 3 + 1] = shade; col[k * 3 + 2] = shade;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); geos.push(g);
  }
  const m = mergeGeometries(geos, false)!; for (const g of geos) g.dispose(); return m;
}
function makeSnowCapGeo(): THREE.BufferGeometry {
  // Sits on the top two conifer tiers; uses the same local height range so the shared wind sway matches.
  const g = new THREE.ConeGeometry(0.3, 0.44, 9, 1, false); g.translate(0, 0.62 + 0.22, 0);
  const pos = g.getAttribute('position') as THREE.BufferAttribute; const col = new Float32Array(pos.count * 3);
  for (let k = 0; k < pos.count; k++) {
    const px = pos.getX(k), py = pos.getY(k), pz = pos.getZ(k); const rad = Math.hypot(px, pz); const ang = Math.atan2(pz, px);
    if (rad > 0.01) { const j = 0.8 + 0.42 * Math.abs(Math.sin(ang * 3.1 + 3.7)); pos.setX(k, px * j); pos.setZ(k, pz * j); pos.setY(k, py - 0.035 * (j - 0.8) / 0.42); }
    const up = clamp((py - 0.62) / 0.44, 0, 1); const s = 0.72 + 0.3 * up;
    col[k * 3] = s * 0.95; col[k * 3 + 1] = s * 0.97; col[k * 3 + 2] = s;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); return g;
}
function makeRoundGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const paint = (g: THREE.BufferGeometry, fn: (x: number, y: number, z: number) => number): void => {
    const p = g.getAttribute('position') as THREE.BufferAttribute; const c = new Float32Array(p.count * 3);
    for (let k = 0; k < p.count; k++) { const s = fn(p.getX(k), p.getY(k), p.getZ(k)); c[k * 3] = s; c[k * 3 + 1] = s; c[k * 3 + 2] = s; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  };
  // Opaque dark interior: gives the crown depth and stops see-through gaps.
  const core = new THREE.IcosahedronGeometry(0.44, 1);
  const uv = new Float32Array(core.getAttribute('position').count * 2); for (let k = 0; k < uv.length / 2; k++) { uv[k * 2] = 0.5; uv[k * 2 + 1] = 0.5; }
  core.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  paint(core, (_x, y) => 0.3 + clamp(y, 0, 1) * 0.08); parts.push(core);
  // Layered leaf cards around the crown, each one tilted so the silhouette breaks up.
  for (let i = 0; i < 9; i++) {
    const s = 0.62 + hashf(i, 1, 61) * 0.34;
    const q = new THREE.PlaneGeometry(s, s).toNonIndexed(); // match the non-indexed core so the merge succeeds
    const a = hashf(i, 2, 61) * Math.PI * 2, el = (hashf(i, 3, 61) - 0.5) * 1.5, rr = 0.3 + hashf(i, 4, 61) * 0.24;
    q.rotateX((hashf(i, 5, 61) - 0.5) * 1.2 + (i % 2) * 1.4); q.rotateY(a + i * 0.7); q.rotateZ(hashf(i, 6, 61) * 0.8);
    q.translate(Math.cos(a) * Math.cos(el) * rr, Math.sin(el) * rr * 0.9 + 0.04, Math.sin(a) * Math.cos(el) * rr);
    paint(q, (_x, y) => 0.62 + clamp((y + 0.4) / 0.9, 0, 1) * 0.45);
    parts.push(q);
  }
  const m = mergeGeometries(parts, false)!; for (const p of parts) p.dispose(); return m;
}
function makeRockGeo(): THREE.BufferGeometry {
  const g0 = new THREE.IcosahedronGeometry(1, 2);
  const pos = g0.getAttribute('position') as THREE.BufferAttribute;
  // Hard fracture planes cut flat faces and sharp edges into the boulder.
  const planes: [number, number, number, number][] = [];
  for (let i = 0; i < 7; i++) {
    const a = hashf(i, 1, 777) * Math.PI * 2, e = (hashf(i, 2, 777) - 0.35) * 2.0;
    planes.push([Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e), 0.6 + hashf(i, 3, 777) * 0.32]);
  }
  for (let k = 0; k < pos.count; k++) {
    let x = pos.getX(k), y = pos.getY(k), z = pos.getZ(k);
    const n = 1 + (hashf(Math.round(x * 100), Math.round(y * 100) * 7 + Math.round(z * 100) * 3, 91) - 0.5) * 0.22;
    x *= n; y *= n * 0.86; z *= n;
    for (const [px, py, pz, c] of planes) {
      const d = x * px + y * py + z * pz;
      if (d > c) { const o = d - c; x -= px * o; y -= py * o; z -= pz * o; }
    }
    pos.setXYZ(k, x, y, z);
  }
  const g = g0.index ? g0.toNonIndexed() : g0.clone(); g0.dispose();
  g.computeVertexNormals();
  const p2 = g.getAttribute('position') as THREE.BufferAttribute;
  const col = new Float32Array(p2.count * 3); const uv = new Float32Array(p2.count * 2);
  for (let k = 0; k < p2.count; k++) {
    const x = p2.getX(k), y = p2.getY(k), z = p2.getZ(k);
    // Layered rock strata: wavy bands along the vertical axis.
    const band = Math.sin(y * 15.0 + Math.sin(x * 2.3 + z * 1.8) * 1.7 + (hashf(Math.floor((y + 1.5) * 9), 3, 5) - 0.5) * 2.2);
    const shade = 0.76 + 0.2 * band + (hashf(Math.round(x * 40), Math.round(z * 40), 9) - 0.5) * 0.14;
    const top = clamp((y + 1) * 0.5, 0, 1);
    col[k * 3] = shade * (0.86 + top * 0.16); col[k * 3 + 1] = shade * (0.88 + top * 0.16); col[k * 3 + 2] = shade * (0.9 + top * 0.18);
    uv[k * 2] = (x + z) * 0.55; uv[k * 2 + 1] = y * 0.7 + x * 0.2;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

export class World {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: EngineRenderer;
  content: Content;
  quality: QualityName;
  continentId = -1;
  ready = false;

  sun!: THREE.DirectionalLight;
  hemi!: THREE.HemisphereLight;
  sky!: THREE.Mesh;
  skyMat!: THREE.ShaderMaterial;
  water!: THREE.Mesh;
  waterMat!: THREE.ShaderMaterial;
  weather: THREE.Points | null = null;
  weatherMat: THREE.ShaderMaterial | null = null;
  weatherGen = 0;
  // Sub-biome local character: fog density multiplier, ambient ground tint and weather particle tint/opacity.
  private subKey = '';
  private subBiome: SubBiomeDef | null = null;
  private subLook: SubBiomeLook | null = null;
  private subFog = 1;
  private subLight = new THREE.Color(0xffffff);
  private subSunTint = new THREE.Color(0xffffff);
  private subFogTint = new THREE.Color(0xffffff);
  private subAmbient = 1;
  private subExposure = 1;
  private subWeatherTint = new THREE.Color(0xffffff);
  private subWeatherOpacity = 1;
  private weatherBaseColor = new THREE.Color(0xffffff);
  private weatherBaseOpacity = 0.6;
  private baseGroundLow = new THREE.Color(0x4a5a4a);
  // Active 4K biome and sub-biome material sets (terrain uniforms + shared prop material maps).
  private subSetAId = '';
  private subSetBId = '';
  private subBlendA = 0;
  private subBlendB = 1;
  private propMats: { trunk: THREE.MeshStandardMaterial; cone: THREE.MeshStandardMaterial; round: THREE.MeshStandardMaterial; rock: THREE.MeshStandardMaterial; snow: THREE.MeshStandardMaterial; grass: THREE.MeshStandardMaterial; leaf: THREE.Texture; needle: THREE.Texture } | null = null;
  sunDir = new THREE.Vector3(0.45, 0.62, 0.35).normalize();
  moonDir = new THREE.Vector3(-0.4, 0.55, -0.35).normalize();
  /** 0 = full day, 1 = deep night. Driven by the day-night clock below. */
  night = 0;
  /** Day-night clock in days. 0.25 = sunrise, 0.5 = noon, 0.75 = sunset, 0.0 = midnight. One day lasts about 8 minutes. */
  dayClock = 0.5;
  private dayLen = 480;
  private lamps: THREE.Sprite[] = [];
  private godRayGroup = new THREE.Group();
  private dayFog = new THREE.Color(0x9fbcd9);
  private dayTop = new THREE.Color(0x173f70);
  private dayHorizon = new THREE.Color(0xb8d4ee);
  private daySun = new THREE.Color(0xfff1d0);
  private baseFogDensity = 0.0014;
  private baseSunI = 3.2;
  private baseAmbI = 0.85;
  private sunTarget = new THREE.Object3D();
  private pmrem: THREE.PMREMGenerator | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private envNight = 0;
  private envSunDir = new THREE.Vector3(0, 1, 0);
  private _lr = new THREE.Vector3();
  private _lu = new THREE.Vector3();

  /**
   * Image based lighting. The environment is rendered from a small HDR scene: the live sky shader, a bright sun
   * card (so polished metal picks a sharp key highlight) and a dim ground disc (so the lower half of every
   * reflection is terrain bounce instead of pale sky). The result feeds PMREM and scene.environment.
   */
  private buildEnvironment(): void {
    if (!this.pmrem) return;
    try {
      const c = CONTINENTS[Math.max(0, this.continentId)];
      const envScene = new THREE.Scene();
      const envSky = new THREE.Mesh(new THREE.SphereGeometry(40, 24, 12), this.skyMat);
      envScene.add(envSky);
      const sunCol = new THREE.Color(c.sky.sun).multiplyScalar(18);
      const card = new THREE.Mesh(new THREE.SphereGeometry(1.7, 12, 8), new THREE.MeshBasicMaterial({ color: sunCol }));
      card.position.copy(this.sunDir).multiplyScalar(30);
      envScene.add(card);
      const groundCol = new THREE.Color(c.ground.mid).multiplyScalar(0.5).lerp(new THREE.Color(c.ground.low), 0.45);
      groundCol.lerp(new THREE.Color(c.sky.fog), 0.25);
      const ground = new THREE.Mesh(new THREE.CircleGeometry(38, 24), new THREE.MeshBasicMaterial({ color: groundCol }));
      ground.rotation.x = -Math.PI / 2; ground.position.y = -0.5;
      envScene.add(ground);
      // Town and cliff silhouette on the horizon (dark roofs, lit windows, warm lantern dots) so polished metal
      // and wet stone reflect the town, not only an empty sky.
      const townMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(c.ground.rock).lerp(new THREE.Color(0x141c28), 0.4) });
      const warm = new THREE.Color(c.id === 0 || c.id === 4 ? 0xffd9a0 : c.ground.accent);
      const winMat = new THREE.MeshBasicMaterial({ color: warm.clone().multiplyScalar(this.night > 0.3 ? 5.0 : 1.4) });
      const envBox = new THREE.BoxGeometry(1, 1, 1);
      const townParts: THREE.Mesh[] = [];
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 + 0.35;
        const r = 23 + (i % 3) * 2.2;
        const h = 2.4 + ((i * 7) % 5) * 0.9;
        const w = 3.2 + (i % 2) * 1.8;
        const b = new THREE.Mesh(envBox, townMat);
        b.position.set(Math.cos(a) * r, -0.4 + h * 0.5, Math.sin(a) * r);
        b.scale.set(w, h, w * 0.8); b.rotation.y = -a;
        envScene.add(b); townParts.push(b);
        if (i % 2 === 0) {
          const wm = new THREE.Mesh(envBox, winMat);
          wm.position.set(Math.cos(a) * (r - w * 0.42), 0.6 + h * 0.35, Math.sin(a) * (r - w * 0.42));
          wm.scale.set(0.9, 1.0, 0.2); wm.rotation.y = -a + Math.PI / 2;
          envScene.add(wm); townParts.push(wm);
        }
      }
      const rt = this.pmrem.fromScene(envScene, 0.035, 0.1, 80);
      if (this.envRT) this.envRT.dispose();
      this.envRT = rt;
      this.scene.environment = rt.texture;
      this.envNight = this.night;
      this.envSunDir.copy(this.sunDir);
      envSky.geometry.dispose(); card.geometry.dispose(); ground.geometry.dispose(); envBox.dispose();
      (card.material as THREE.Material).dispose(); (ground.material as THREE.Material).dispose(); townMat.dispose(); winMat.dispose();
    } catch { /* env reflections are optional */ }
  }
  private time = 0;
  /** 0..1 smooth factor: 1 while the hero stands inside a capital citadel (town light and 4K look). */
  private townLook = 0;

  terrainMat!: THREE.MeshStandardMaterial;
  private chunks = new Map<string, ChunkEntry>();
  private pending = new Map<string, PendingEntry>();
  private queue: ChunkReq[] = [];
  private workers: Worker[] = [];
  private workerBusy: boolean[] = [];
  private generation = 0;
  private lastChunkKey = '';
  private chunkRoot = new THREE.Group();

  private trunkMesh!: THREE.InstancedMesh;
  private coneMesh!: THREE.InstancedMesh;
  private roundMesh!: THREE.InstancedMesh;
  private rockMesh!: THREE.InstancedMesh;
  private snowMesh!: THREE.InstancedMesh;
  private grassMesh!: THREE.InstancedMesh;
  private sceneryKey = '';
  private terrainU: Record<string, THREE.IUniform> = {};
  private windU = { value: 1 };
  private timeU = { value: 0 };
  private mist!: THREE.InstancedMesh;
  private mistMat!: THREE.ShaderMaterial;
  private mistKey = '';
  // Planar water reflection (high tier): mirrored camera render into a half-res HDR target.
  private reflectRT: THREE.WebGLRenderTarget | null = null;
  private reflectCam: THREE.PerspectiveCamera | null = null;
  private reflectMatrix = new THREE.Matrix4();
  private reflectFrame = 0;
  private reflectOn = false;
  // Drifting motes, distant birds and citadel window shafts.
  private motePoints: THREE.Points | null = null;
  private moteMat: THREE.ShaderMaterial | null = null;
  private moteCount = 0;
  private birdMesh: THREE.InstancedMesh | null = null;
  private birdMat: THREE.ShaderMaterial | null = null;
  private birdCount = 0;
  private shaftMesh: THREE.Mesh | null = null;
  private shaftMat: THREE.ShaderMaterial | null = null;
  private shaftStrength = 0;

  private landmarkGroup = new THREE.Group();
  private townGroup = new THREE.Group();
  // Walkable floor height fields, one per built town/citadel on the current continent (built once in buildTowns).
  private floorFields: FloorField[] = [];
  // Solid town/citadel buildings for camera collision: oriented boxes that turn with the building (yaw only).
  private camBlockers: CamBlocker[] = [];
  private portalGroup = new THREE.Group();
  private backdrop = new THREE.Group();
  private spin: { obj: THREE.Object3D; sx: number; sy: number; sz: number; baseY: number; bob: number }[] = [];
  /** Citadel teleport crystals on the current continent (one per capital) and their animated groups. */
  private crystals: { townId: string; x: number; z: number }[] = [];
  private crystalGroups: THREE.Group[] = [];
  npcs: NpcInfo[] = [];
  portals: PortalInfo[] = [];
  townInfos: TownInfo[] = [];
  private ownedTownId = '';
  private citadelOwners: Record<number, { guildName: string; tax: number }> = {};
  private holidayEvent: { id: string; name: string; icon: string; palette: number[] } | null = null;

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera, renderer: EngineRenderer, content: Content, quality: QualityName) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.content = content;
    this.quality = quality;
    scene.fog = new THREE.FogExp2(0x9fbcd9, 0.0014);
    this.buildLights();
    this.buildSky();
    this.buildWater();
    this.buildPools();
    this.buildMist();
    this.buildMotes();
    this.buildBirds();
    scene.add(this.chunkRoot, this.landmarkGroup, this.townGroup, this.portalGroup, this.backdrop);
    onWorldMaps(() => this.applyWorldTextures());
    this.initWorkers();
    this.pmrem = new THREE.PMREMGenerator(renderer.gl);
    this.pmrem.compileCubemapShader();
  }

  private buildLights(): void {
    this.hemi = new THREE.HemisphereLight(0xa8c8e8, 0x4a5a4a, 0.4);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff1d0, 3.2);
    this.sun.castShadow = true;
    // The preset shadow size must be applied here: three's default is 512, and 512 over a wide box made the hero shadow a
    // sub-texel smear (nobody called setQuality at startup before).
    const shadowSize = QUALITY_PRESETS[this.quality].shadowSize;
    this.sun.shadow.mapSize.set(shadowSize, shadowSize);
    this.applyShadowFrustum();
    this.scene.add(this.sun, this.sunTarget);
    this.sun.target = this.sunTarget;
  }

  /** Shadow box half-size (metres) around the hero for the current preset: a tight cascade keeps the hero shadow crisp. */
  private shadowHalf(): number {
    const q = this.quality;
    return q === 'ultra' ? 26 : q === 'high' ? 20 : q === 'medium' ? 15 : 11;
  }

  /** Sun shadow frustum and depth range follow the preset (the shadow map covers a tight box around the hero). */
  private applyShadowFrustum(): void {
    const r = this.shadowHalf();
    const cam = this.sun.shadow.camera;
    cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r;
    cam.near = SUN_DIST - 46; cam.far = SUN_DIST + 52;
    cam.updateProjectionMatrix();
    this.sun.shadow.bias = -0.00035;
    this.sun.shadow.normalBias = 0.026;
    // Soft penumbra on the top tiers; the tight hero shadow box keeps contact crisp.
    this.sun.shadow.radius = this.quality === 'ultra' || this.quality === 'high' ? 2.4 : 1.5;
  }

  private buildSky(): void {
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
      uniforms: {
        uTop: { value: new THREE.Color(0x173f70) }, uHorizon: { value: new THREE.Color(0xb8d4ee) },
        uSunColor: { value: new THREE.Color(0xfff1d0) }, uSunDir: { value: this.sunDir },
        uMoonDir: { value: this.moonDir }, uNight: { value: 0 },
        uTime: { value: 0 }
      },
      side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), this.skyMat);
    this.sky.scale.setScalar(3500);
    this.sky.renderOrder = -100;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
    // Sun shafts (god rays): soft additive sprites that follow the sun. Hidden on low quality or at night.
    this.scene.add(this.godRayGroup);
    const glowTex = getTextures().glow;
    for (let i = 0; i < 5; i++) {
      // depthTest stays on so mountains and walls hide the shafts; otherwise the huge sprite washes the screen white.
      const m = new THREE.SpriteMaterial({ map: glowTex, color: 0xfff0c8, transparent: true, opacity: i === 0 ? 0.2 : 0.065, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true, fog: false });
      const s = new THREE.Sprite(m);
      const k = i === 0 ? 1 : 1.6 + i * 0.35;
      s.scale.set(i === 0 ? 150 : 48 * k, i === 0 ? 150 : 260 * k, 1);
      s.renderOrder = -50;
      this.godRayGroup.add(s);
    }
  }

  private buildWater(): void {
    this.waterMat = new THREE.ShaderMaterial({
      vertexShader: WATER_VERT, fragmentShader: WATER_FRAG,
      uniforms: {
        uDeep: { value: new THREE.Color(0x0e2a4a) }, uShallow: { value: new THREE.Color(0x3b7aa8) },
        uSky: { value: new THREE.Color(0xb8d4ee) }, uTop: { value: new THREE.Color(0x173f70) },
        uSunColor: { value: new THREE.Color(0xfff1d0) },
        uSunDir: { value: this.sunDir }, uMoonDir: { value: this.moonDir }, uNight: { value: 0 },
        uTime: { value: 0 }, uNorm: { value: makeWaterNormal() },
        uUseRefl: { value: 0 }, uRefl: { value: null as THREE.Texture | null }, uReflMatrix: { value: this.reflectMatrix },
        uFogColor: { value: new THREE.Color(0x9fbcd9) }, uFogDensity: { value: 0.0014 }
      }
    });
    const geo = new THREE.PlaneGeometry(5200, 5200, 1, 1);
    geo.rotateX(-Math.PI / 2);
    this.water = new THREE.Mesh(geo, this.waterMat);
    this.water.position.y = 1.4;
    this.water.renderOrder = 1;
    this.water.frustumCulled = false;
    this.scene.add(this.water);
    try {
      this.reflectCam = new THREE.PerspectiveCamera();
      this.reflectRT = new THREE.WebGLRenderTarget(2, 2, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, type: THREE.HalfFloatType, depthBuffer: true });
      this.reflectRT.texture.name = 'water.reflection';
    } catch { this.reflectRT = null; }
  }

  /** Mirrored-camera render of the scene into the water reflection target (high tier, every second frame). */
  private renderReflection(): void {
    if (!this.reflectOn || !this.reflectRT || !this.reflectCam) return;
    const gl = this.renderer.gl;
    const cam = this.camera;
    const wy = this.water.position.y;
    if (cam.position.y < wy + 0.05) { this.waterMat.uniforms.uUseRefl.value = 0; return; }
    const scale = QUALITY_PRESETS[this.quality].reflectionScale || 0.5;
    const pr = gl.getPixelRatio();
    const rw = Math.max(64, Math.round(this.renderer.width * pr * scale)), rh = Math.max(64, Math.round(this.renderer.height * pr * scale));
    if (this.reflectRT.width !== rw || this.reflectRT.height !== rh) this.reflectRT.setSize(rw, rh);
    const vc = this.reflectCam;
    const n = _vN.set(0, 1, 0);
    const mirror = _vM.set(this.water.position.x, wy, this.water.position.z);
    const cp = _vC.copy(cam.position);
    const view = _vV.subVectors(mirror, cp);
    view.reflect(n).negate().add(mirror);
    _rot.extractRotation(cam.matrixWorld);
    const lookAt = _vL.set(0, 0, -1).applyMatrix4(_rot).add(cp);
    const target = _vT.subVectors(mirror, lookAt);
    target.reflect(n).negate().add(mirror);
    vc.position.copy(view);
    vc.up.set(0, 1, 0).applyMatrix4(_rot).reflect(n);
    vc.lookAt(target);
    vc.near = cam.near; vc.far = cam.far; vc.aspect = cam.aspect; vc.fov = cam.fov;
    vc.updateMatrixWorld();
    vc.projectionMatrix.copy(cam.projectionMatrix);
    // Texture matrix: world position -> reflection texture uv.
    this.reflectMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.reflectMatrix.multiply(vc.projectionMatrix).multiply(vc.matrixWorldInverse);
    // Oblique near plane at the water surface so nothing under the water leaks into the reflection.
    _plane.setFromNormalAndCoplanarPoint(n, mirror).applyMatrix4(vc.matrixWorldInverse);
    _clip.set(_plane.normal.x, _plane.normal.y, _plane.normal.z, _plane.constant);
    const pm = vc.projectionMatrix;
    _q.x = (Math.sign(_clip.x) + pm.elements[8]) / pm.elements[0];
    _q.y = (Math.sign(_clip.y) + pm.elements[9]) / pm.elements[5];
    _q.z = -1.0;
    _q.w = (1.0 + pm.elements[10]) / pm.elements[14];
    _clip.multiplyScalar(2.0 / _clip.dot(_q));
    pm.elements[2] = _clip.x; pm.elements[6] = _clip.y; pm.elements[10] = _clip.z + 1.0 - 0.003; pm.elements[14] = _clip.w;
    vc.projectionMatrixInverse.copy(pm).invert();

    const prevTarget = gl.getRenderTarget();
    const prevAuto = gl.autoClear;
    const prevShadow = gl.shadowMap.autoUpdate;
    const wVis = this.water.visible, mVis = this.mist.visible, wmVis = this.weather ? this.weather.visible : false, gVis = this.godRayGroup.visible, sVis = this.shaftMesh ? this.shaftMesh.visible : false, mpVis = this.motePoints ? this.motePoints.visible : false;
    this.water.visible = false; this.mist.visible = false; if (this.weather) this.weather.visible = false; this.godRayGroup.visible = false; if (this.shaftMesh) this.shaftMesh.visible = false; if (this.motePoints) this.motePoints.visible = false;
    gl.shadowMap.autoUpdate = false;
    gl.autoClear = true;
    gl.setRenderTarget(this.reflectRT);
    gl.clear();
    gl.render(this.scene, vc);
    gl.setRenderTarget(prevTarget);
    gl.autoClear = prevAuto;
    gl.shadowMap.autoUpdate = prevShadow;
    this.water.visible = wVis; this.mist.visible = mVis; if (this.weather) this.weather.visible = wmVis; this.godRayGroup.visible = gVis; if (this.shaftMesh) this.shaftMesh.visible = sVis; if (this.motePoints) this.motePoints.visible = mpVis;
    this.waterMat.uniforms.uRefl.value = this.reflectRT.texture;
    this.waterMat.uniforms.uUseRefl.value = 1;
  }

  private buildPools(): void {
    const tex = getTextures();
    const white = new THREE.DataTexture(new Uint8Array([191, 191, 191, 255]), 1, 1); white.needsUpdate = true;
    // Safe neutral ground colour for the biome uniforms before a set is bound. It is never pure white, so a missing
    // or evicted texture can never flash a flat white sheet across the terrain.
    const groundFallback = new THREE.DataTexture(new Uint8Array([112, 124, 112, 255]), 1, 1); groundFallback.needsUpdate = true; groundFallback.name = 'ground_fallback';
    const flatN = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1); flatN.needsUpdate = true;
    this.terrainU = {
      uTGrass: { value: white }, uTSoil: { value: white }, uTRock: { value: white }, uTSnow: { value: white },
      uNDetail: { value: flatN },
      uLow: { value: this.quality === 'low' ? 1 : 0 },
      uSnowCol: { value: new THREE.Color(0.82, 0.87, 0.93) }, uSnowK: { value: 0.6 },
      // 4K biome and sub-biome material sets (albedo with roughness in alpha, plus normal maps).
      uBiomeAlbedo: { value: groundFallback }, uBiomeNormal: { value: flatN },
      uSubAAlbedo: { value: groundFallback }, uSubANormal: { value: flatN },
      uSubBAlbedo: { value: groundFallback }, uSubBNormal: { value: flatN },
      uSubAIdx: { value: 0 }, uSubBIdx: { value: 1 },
      uBiomeTile: { value: 20 }, uSubTile: { value: 16 }, uSubBTile: { value: 16 }, u4kOn: { value: 0 }
    };
    const terrainU = this.terrainU;
    this.terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.93, metalness: 0.02, envMapIntensity: 0.5,
      normalMap: tex.terrainNormal, normalScale: new THREE.Vector2(0.8, 0.8)
    });
    // Ground blend: the 4K biome set and the two nearest sub-biome sets are mixed with the per-vertex zone weights
    // from the terrain worker, then the four original splat detail maps add micro grain and rock/snow cover. The low
    // preset skips the normal and world detail taps and keeps a single fast albedo tap from the 512 px set.
    this.terrainMat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, terrainU);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aSplat; attribute vec4 aZone;\nvarying vec3 vWPos; varying vec4 vSplat; varying vec4 vZone;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(position, 1.0)).xyz;\nvSplat = aSplat; vZone = aZone;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uTGrass; uniform sampler2D uTSoil; uniform sampler2D uTRock; uniform sampler2D uTSnow; uniform sampler2D uNDetail; uniform float uLow; uniform vec3 uSnowCol; uniform float uSnowK;\nuniform sampler2D uBiomeAlbedo; uniform sampler2D uBiomeNormal; uniform sampler2D uSubAAlbedo; uniform sampler2D uSubANormal; uniform sampler2D uSubBAlbedo; uniform sampler2D uSubBNormal; uniform float uSubAIdx; uniform float uSubBIdx; uniform float uBiomeTile; uniform float uSubTile; uniform float uSubBTile; uniform float u4kOn;\nvarying vec3 vWPos; varying vec4 vSplat; varying vec4 vZone;')
        .replace('#include <map_fragment>', `
    vec4 wSp = vSplat; wSp /= max(wSp.x + wSp.y + wSp.z + wSp.w, 0.0001);
    float wDet = 0.6667;
    if (uLow < 0.5) {
      vec2 wP = vWPos.xz;
      wDet = dot(texture2D(uTGrass, wP * 0.085).rgb, vec3(0.3333)) * wSp.x
           + dot(texture2D(uTSoil, wP * 0.062).rgb, vec3(0.3333)) * wSp.y
           + dot(texture2D(uTRock, wP * 0.04).rgb, vec3(0.3333)) * wSp.z
           + dot(texture2D(uTSnow, wP * 0.055).rgb, vec3(0.3333)) * wSp.w;
    }
    float g4kRough = roughness;
    float g4kWa = 0.0; float g4kWb = 0.0;
    if (u4kOn > 0.5) {
      vec2 wUv = vWPos.xz;
      float wa = 0.0; float wb = 0.0;
      if (abs(vZone.z - uSubAIdx) < 0.25) wa += vZone.x;
      if (abs(vZone.w - uSubAIdx) < 0.25) wa += vZone.y;
      if (abs(vZone.z - uSubBIdx) < 0.25) wb += vZone.x;
      if (abs(vZone.w - uSubBIdx) < 0.25) wb += vZone.y;
      wa = clamp(wa, 0.0, 1.0); wb = clamp(wb, 0.0, 1.0);
      // The same sub-biome on both slots: fold B into A so no weight is counted twice.
      if (abs(uSubAIdx - uSubBIdx) < 0.25) { wa = clamp(wa + wb, 0.0, 1.0); wb = 0.0; }
      g4kWa = wa; g4kWb = wb;
      float wSum = wa + wb;
      float wMix = clamp(wSum, 0.0, 1.0);
      vec4 a4 = texture2D(uSubAAlbedo, wUv / uSubTile);
      vec4 b4s = texture2D(uSubBAlbedo, wUv / uSubBTile);
      vec4 b4 = texture2D(uBiomeAlbedo, wUv / uBiomeTile);
      // Weighted sub-biome colour. A missing set, the shoreline fade or a third sub-biome in the same chunk
      // leaves wMix below 1 and the vertex palette carries the rest, so no tier ever falls back to the
      // continent ice material under a sub-biome.
      vec3 subAlb = wSum > 0.0001 ? (a4.rgb * wa + b4s.rgb * wb) / wSum : vColor.rgb;
      float subRgh = wSum > 0.0001 ? (a4.a * wa + b4s.a * wb) / wSum : roughness;
      if (uLow < 0.5) {
        // Full path: the four detail maps add micro grain, the continent set is a luminance detail layer only
        // (never the base colour), and the sub-biome sets cross-fade over the vertex palette.
        vec3 pal = vColor.rgb * (0.55 + 0.6 * wDet);
        float cLum = dot(b4.rgb, vec3(0.3333));
        vec3 baseAlb = pal * clamp(0.6 + 1.4 * cLum, 0.65, 1.35);
        vec3 alb = mix(baseAlb, subAlb, wMix);
        alb = mix(alb, uSnowCol * (0.6 + 0.3 * alb), clamp(wSp.w * uSnowK * 0.35, 0.0, 0.55));
        diffuseColor.rgb = alb;
        g4kRough = clamp(mix(roughness, subRgh, wMix), 0.05, 1.0);
      } else {
        // Phone path: two texture taps, cross-faded by the zone weights over the vertex palette. Cheap
        // world-space grain keeps snow and rock from washing out to a flat sheet.
        vec3 alb = mix(vColor.rgb, subAlb, wMix);
        float g4kGrain = sin(wUv.x * 2.7 + sin(wUv.y * 1.9)) * sin(wUv.y * 2.3 + sin(wUv.x * 1.7));
        float g4kDrift = sin(wUv.x * 0.43 + wUv.y * 0.31) * sin(wUv.y * 0.37 - wUv.x * 0.29);
        alb *= 0.92 + 0.10 * g4kGrain + 0.06 * g4kDrift;
        alb = mix(alb, uSnowCol * (0.55 + 0.35 * alb), clamp(wSp.w * uSnowK * 0.2, 0.0, 0.4));
        diffuseColor.rgb = alb;
        g4kRough = clamp(mix(roughness, subRgh, wMix), 0.05, 1.0);
      }
    } else {
      diffuseColor.rgb *= (0.25 + wDet) * 1.06;
      // Snow cover tint: cold zones and high peaks pull the biome colour toward snow white.
      if (uLow < 0.5) {
        vec3 wTint = mix(vec3(1.0), uSnowCol / max(vColor.rgb, vec3(0.02)), clamp(wSp.w * uSnowK, 0.0, 1.0));
        diffuseColor.rgb *= wTint;
      }
    }
        `)
        .replace('#include <color_fragment>', `
    if (u4kOn > 0.5) {
      // The 4K texture already carries the palette; keep a light vertex tint so borders and fields still vary.
      float g4kTint = uLow > 0.5 ? 0.26 : 0.16;
      diffuseColor.rgb *= mix(vec3(1.0), vColor.rgb * 1.45 + 0.18, g4kTint);
    } else {
      diffuseColor *= vColor;
    }
        `)
        .replace('#include <roughnessmap_fragment>', `
    #include <roughnessmap_fragment>
    if (u4kOn > 0.5) roughnessFactor = mix(roughnessFactor, g4kRough, 0.92);
        `)
        .replace('#include <normal_fragment_maps>', `
    if (uLow < 0.5) {
      if (u4kOn > 0.5) {
        vec2 wUv = vWPos.xz;
        vec3 mapN = normalize(texture2D(uBiomeNormal, wUv / uBiomeTile).xyz * 2.0 - 1.0);
        vec3 nA = texture2D(uSubANormal, wUv / uSubTile).xyz * 2.0 - 1.0;
        vec3 nB = texture2D(uSubBNormal, wUv / uSubBTile).xyz * 2.0 - 1.0;
        mapN = normalize(mix(mapN, nA, clamp(g4kWa, 0.0, 1.0)));
        mapN = normalize(mix(mapN, nB, clamp(g4kWb, 0.0, 1.0)));
        mapN.xy *= normalScale * 0.9;
        normal = normalize(tbn * mapN);
      } else {
        // One shared detail normal instead of four: the terrain fragment stage must stay inside the 16
        // texture units WebGL guarantees, or the whole terrain program fails to link and the ground vanishes.
        vec2 wP = vWPos.xz;
        vec3 mapN = texture2D(uNDetail, wP * 0.052).xyz * 2.0 - 1.0;
        mapN.xy *= normalScale;
        normal = normalize(tbn * mapN);
      }
    }
        `);
    };
    this.terrainMat.customProgramCacheKey = () => 'terrain-splat-v4';

    // Wind sway: bend the top of the tree in the vertex shader from the instance position.
    const wind = this.windU, timeU = this.timeU;
    const sway = (m: THREE.MeshStandardMaterial, amount: number): void => {
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uWind = wind; sh.uniforms.uTime = timeU;
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nuniform float uWind; uniform float uTime;')
          .replace('#include <begin_vertex>', `#include <begin_vertex>
          #ifdef USE_INSTANCING
            float wPh = instanceMatrix[3].x * 0.35 + instanceMatrix[3].z * 0.27;
            float wAmt = uWind * ${amount.toFixed(3)} * max(position.y, 0.0) * max(position.y, 0.0);
            transformed.x += (sin(uTime * 1.45 + wPh) + 0.4 * sin(uTime * 3.1 + wPh * 1.7)) * wAmt;
            transformed.z += cos(uTime * 1.15 + wPh * 1.3) * wAmt * 0.6;
          #endif`);
      };
      m.customProgramCacheKey = () => 'sway-' + amount;
    };

    const leafTex = makeLeafTexture();
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0xc8a888, roughness: 0.92, metalness: 0.02 });
    useSurface(trunkMat, 'bark', 1.6, 0.9);
    const foliageMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0.02, vertexColors: true, map: makeNeedleTexture(), normalMap: tex.terrainNormal, normalScale: new THREE.Vector2(0.3, 0.3) });
    const roundMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, metalness: 0.02, vertexColors: true, map: leafTex, alphaTest: 0.42, side: THREE.DoubleSide });
    const rockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0.05, vertexColors: true, flatShading: true, envMapIntensity: 0.9 });
    useSurface(rockMat, 'cliff', 1.0, 1.0);
    const snowMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.0, vertexColors: true, envMapIntensity: 0.9 });
    const grassMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0.0, side: THREE.DoubleSide });
    sway(foliageMat, 0.055); sway(roundMat, 0.05); sway(snowMat, 0.055); sway(grassMat, 0.34);
    // Shared prop / tree materials keep their references so the active 4K biome and sub-biome maps can drive them
    // without adding a material or a draw call per prop.
    this.propMats = { trunk: trunkMat, cone: foliageMat, round: roundMat, rock: rockMat, snow: snowMat, grass: grassMat, leaf: leafTex, needle: foliageMat.map! };
    const trunkGeo = new THREE.CylinderGeometry(0.55, 1, 1, 7, 1); trunkGeo.translate(0, 0.5, 0);
    const coneGeo = makeConiferGeo();
    const roundGeo = makeRoundGeo();
    const rockGeo = makeRockGeo();
    const snowGeo = makeSnowCapGeo();
    const grassGeo = new THREE.ConeGeometry(0.09, 0.62, 4); grassGeo.translate(0, 0.31, 0);
    this.trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, MAX_TREES + 300);
    this.coneMesh = new THREE.InstancedMesh(coneGeo, foliageMat, MAX_TREES);
    this.roundMesh = new THREE.InstancedMesh(roundGeo, roundMat, MAX_TREES + 300);
    this.rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, MAX_ROCKS);
    this.snowMesh = new THREE.InstancedMesh(snowGeo, snowMat, MAX_TREES);
    this.grassMesh = new THREE.InstancedMesh(grassGeo, grassMat, MAX_GRASS);
    for (const m of [this.trunkMesh, this.coneMesh, this.roundMesh, this.rockMesh, this.snowMesh, this.grassMesh]) {
      m.frustumCulled = false; m.castShadow = false; m.receiveShadow = false; m.count = 0;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.scene.add(m);
    }
    this.trunkMesh.castShadow = true; this.coneMesh.castShadow = true; this.roundMesh.castShadow = true;
    this.roundMesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leafTex, alphaTest: 0.42 });
  }

  // ---------------- World texture set (loaded after boot) ----------------
  private applyTerrainTextures(): void {
    const c = CONTINENTS[Math.max(0, this.continentId)];
    const desert = c.id === 3 || c.id === 7;
    const slot1: WorldMapName = desert ? 'terrain_sand' : 'terrain_soil';
    this.terrainU.uSnowK.value = c.id === 0 || c.id === 4 ? 1 : 0.6;
    const pick = (name: WorldMapName, k: 'd' | 'n'): THREE.Texture | null => getWorldMap(name)?.[k] || null;
    const set = (key: string, t: THREE.Texture | null): void => { if (t && this.terrainU[key]) this.terrainU[key].value = t; };
    set('uTGrass', pick('terrain_grass', 'd')); set('uTSoil', pick(slot1, 'd')); set('uTRock', pick('terrain_rock', 'd')); set('uTSnow', pick('terrain_snow', 'd'));
    // One shared detail normal keeps the terrain fragment stage inside the 16 texture units WebGL guarantees.
    set('uNDetail', pick('terrain_rock', 'n') || pick('terrain_grass', 'n') || pick(slot1, 'n'));
  }
  private applyWorldTextures(): void {
    if (this.continentId >= 0) { this.applyTerrainTextures(); this.bindBiomeTextures(); this.auditTownLook(); }
  }

  // ---------------- 4K biome and sub-biome material sets ----------------
  /** Called when a background-generated set arrives: rebinds the active sets. */
  private onBiomeSetReady(): void {
    if (this.continentId >= 0) this.bindBiomeTextures();
  }

  /**
   * Binds the cached 4K continent set and the active 4K sub-biome sets to the terrain uniforms and prop maps.
   * A missing set is requested from the background builder; until it arrives the terrain keeps the vertex-colour
   * fallback or the continent set, so no frame waits on texture generation.
   */
  private bindBiomeTextures(): void {
    if (this.continentId < 0 || !this.terrainU.uBiomeAlbedo) return;
    const q = this.quality;
    const biomeId = `biome_${this.continentId}`;
    // Pin the three sets the active look needs before asking for new ones, so cache eviction drops the old
    // neighbour instead of the continent set or a set that is still on screen.
    setBiomeTexPins([biomeId, this.subSetAId, this.subSetBId], q);
    const biome = getBiomeTex(biomeId, q);
    if (!biome) {
      this.terrainU.u4kOn.value = 0;
      prefetchBiomeTex(biomeId, q, () => this.onBiomeSetReady());
      return;
    }
    const rawA = this.subSetAId ? getBiomeTex(this.subSetAId, q) : null;
    const rawB = this.subSetBId ? getBiomeTex(this.subSetBId, q) : null;
    const setA = rawA && rawA.size === biome.size ? rawA : null;
    const setB = rawB && rawB.size === biome.size ? rawB : null;
    if (this.subSetAId && !setA) { prefetchBiomeTex(this.subSetAId, q, () => this.onBiomeSetReady()); }
    if (this.subSetBId && !setB) { prefetchBiomeTex(this.subSetBId, q, () => this.onBiomeSetReady()); }
    // A missing sub-biome set is never replaced by white or by the continent texture under a sub-biome index:
    // its index is disabled (-999), so the shader falls back to the vertex palette until the set arrives.
    const a = setA ?? biome, b = setB ?? biome;
    this.terrainU.uBiomeAlbedo.value = biome.albedo;
    this.terrainU.uBiomeNormal.value = biome.normal;
    this.terrainU.uBiomeTile.value = biome.tile;
    this.terrainU.uSubAIdx.value = setA ? this.subBlendA : -999;
    this.terrainU.uSubBIdx.value = setB ? this.subBlendB : -999;
    this.terrainU.uSubAAlbedo.value = a.albedo; this.terrainU.uSubANormal.value = a.normal; this.terrainU.uSubTile.value = a.tile;
    this.terrainU.uSubBAlbedo.value = b.albedo; this.terrainU.uSubBNormal.value = b.normal; this.terrainU.uSubBTile.value = b.tile;
    this.terrainU.u4kOn.value = 1;
    this.applyPropLook(biome, a);
  }

  /** Reuses the same 4K texture objects on the shared prop and tree materials (no new material, no draw call). */
  private applyPropLook(biome: BiomeTexSet, sub: BiomeTexSet): void {
    const p = this.propMats;
    if (!p) return;
    const set = (m: THREE.MeshStandardMaterial, tex: THREE.Texture, nrm: THREE.Texture, rough: number, metal: number): void => {
      let dirty = false;
      if (m.map !== tex) { m.map = tex; dirty = true; }
      if (m.normalMap !== nrm) { m.normalMap = nrm; m.normalScale.set(0.75, 0.75); dirty = true; }
      m.roughness = rough; m.metalness = metal;
      m.userData.__biomeTex = true;
      if (dirty) m.needsUpdate = true;
    };
    set(p.trunk, biome.albedo, biome.normal, Math.min(0.95, biome.spec.rough), 0.02);
    set(p.rock, biome.albedo, biome.normal, Math.max(0.25, Math.min(0.95, biome.spec.rough - 0.06)), 0.05 + biome.spec.metallic * 0.3);
    set(p.snow, biome.albedo, biome.normal, Math.max(0.2, biome.spec.rough - 0.2), biome.spec.metallic * 0.2);
    set(p.grass, sub.albedo, sub.normal, Math.min(0.95, sub.spec.rough), 0);
    p.grass.normalScale.set(0.5, 0.5);
    // Foliage and round crowns keep their alpha-cutout leaf maps and take the 4K normal map for light response.
    p.cone.userData.__biomeTex = true; p.round.userData.__biomeTex = true;
    if (p.cone.normalMap !== sub.normal) { p.cone.normalMap = sub.normal; p.cone.normalScale.set(0.55, 0.55); p.cone.needsUpdate = true; }
    if (p.round.normalMap !== sub.normal) { p.round.normalMap = sub.normal; p.round.normalScale.set(0.6, 0.6); p.round.needsUpdate = true; }
  }

  /** Runtime check: logs any town or citadel building material left without a texture map (and any oversized lamp). */
  auditTownLook(): { materials: ReturnType<typeof auditBuildingMaterials>; lanterns: { count: number; issues: string[] }; glows: { count: number; issues: string[] } } {
    const materials = auditBuildingMaterials(this.townGroup);
    const lanterns = auditLanterns(this.townGroup);
    const glows = auditGlows(this.townGroup, 8);
    if (materials.issues.length) console.warn('[buildings] materials without a texture map:', materials.issues.slice(0, 8).join(' | '));
    if (lanterns.issues.length) console.warn('[buildings] lantern check:', lanterns.issues.slice(0, 6).join(' | '));
    if (glows.issues.length) console.warn('[buildings] glow check:', glows.issues.slice(0, 6).join(' | '));
    return { materials, lanterns, glows };
  }

  // ---------------- Volumetric ground fog in the valleys ----------------
  private buildMist(): void {
    const COUNT = 24;
    this.mistMat = new THREE.ShaderMaterial({
      vertexShader: MIST_VERT, fragmentShader: MIST_FRAG,
      uniforms: { uColor: { value: new THREE.Color(0x9fbcd9) }, uSunColor: { value: new THREE.Color(0xffe8c8) }, uSunTint: { value: 0.2 }, uOpacity: { value: 0.14 }, uTime: { value: 0 } },
      transparent: true, depthWrite: false, depthTest: true, fog: false, side: THREE.DoubleSide
    });
    this.mist = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), this.mistMat, COUNT);
    this.mist.frustumCulled = false; this.mist.renderOrder = 6; this.mist.count = Math.min(COUNT, QUALITY_PRESETS[this.quality].mistCount);
    this.mist.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.mist);
    // White placeholder instances so the first frame before updateMist never shows a stack at the origin.
    for (let i = 0; i < COUNT; i++) { _dummy.position.set(0, -999, 0); _dummy.scale.set(1, 1, 1); _dummy.updateMatrix(); this.mist.setMatrixAt(i, _dummy.matrix); }
    this.mist.instanceMatrix.needsUpdate = true;
  }
  private updateMist(px: number, pz: number): void {
    const key = `${Math.round(px / 8)}_${Math.round(pz / 8)}`;
    if (key === this.mistKey) return;
    this.mistKey = key;
    const COUNT = this.mist.count;
    for (let i = 0; i < COUNT; i++) {
      const a = (i / COUNT) * Math.PI * 2 + hash2(i, 3, 17) * 0.8;
      const r = 20 + hash2(i, 5, 17) * 78;
      const x = px + Math.cos(a) * r, z = pz + Math.sin(a) * r;
      // Valley sheets: sit low in the hollow, taller and wider than a ground-hugging strip.
      const th = worldHeight(x, z);
      const y = Math.max(th, 1.0) + 2.0 + hash2(i, 7, 17) * 6.5;
      _dummy.position.set(x, y, z); _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(38 + hash2(i, 9, 17) * 44, 9 + hash2(i, 11, 17) * 10, 1); _dummy.updateMatrix();
      this.mist.setMatrixAt(i, _dummy.matrix);
    }
    this.mist.instanceMatrix.needsUpdate = true;
  }

  // ---------------- Drifting dust / ice motes ----------------
  private buildMotes(): void {
    const MAX = 220;
    const offsets = new Float32Array(MAX * 3), seeds = new Float32Array(MAX);
    for (let i = 0; i < MAX; i++) {
      offsets[i * 3] = Math.random() * 44; offsets[i * 3 + 1] = Math.random() * 14; offsets[i * 3 + 2] = Math.random() * 44;
      seeds[i] = Math.random();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX * 3), 3));
    geo.setAttribute('aOffset', new THREE.BufferAttribute(offsets, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    this.moteMat = new THREE.ShaderMaterial({
      vertexShader: MOTE_VERT, fragmentShader: MOTE_FRAG,
      uniforms: { uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(44, 14, 44) }, uColor: { value: new THREE.Color(0xe8f2ff) }, uOpacity: { value: 0.55 } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false
    });
    this.motePoints = new THREE.Points(geo, this.moteMat);
    this.motePoints.frustumCulled = false;
    this.motePoints.renderOrder = 9;
    this.motePoints.visible = false;
    this.scene.add(this.motePoints);
  }

  // ---------------- Birds far off ----------------
  private buildBirds(): void {
    // A bird: two wing triangles joined along the body axis. aWing is 0 at the body and +-1 at the wing tips.
    const pos = new Float32Array([
      0, 0, 0.5, -1.25, 0, -0.15, 0, 0, -0.35,
      0, 0, 0.5, 0, 0, -0.35, 1.25, 0, -0.15,
      0, 0.06, 0.55, 0, 0, -0.35, 0, 0.06, 0.15
    ]);
    const wing = new Float32Array([0, 1, 0, 0, 0, 1, 0, 0, 0]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aWing', new THREE.BufferAttribute(wing, 1));
    geo.computeVertexNormals();
    this.birdMat = new THREE.ShaderMaterial({ vertexShader: BIRD_VERT, fragmentShader: BIRD_FRAG, uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(0x1c2430) } }, side: THREE.DoubleSide });
    const MAX = 20;
    this.birdMesh = new THREE.InstancedMesh(geo, this.birdMat, MAX);
    this.birdMesh.frustumCulled = false;
    for (let i = 0; i < MAX; i++) {
      const a = (i / MAX) * Math.PI * 2 + hash2(i, 3, 5) * 0.6;
      const r = 70 + hash2(i, 5, 5) * 130;
      const s = 1.6 + hash2(i, 7, 5) * 1.6;
      _dummy.position.set(Math.cos(a) * r, 46 + hash2(i, 9, 5) * 38, Math.sin(a) * r);
      _dummy.rotation.set(0, -a + Math.PI * 0.5, 0);
      _dummy.scale.set(s, s, s); _dummy.updateMatrix();
      this.birdMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.birdMesh.instanceMatrix.needsUpdate = true;
    this.birdMesh.count = MAX;
    this.birdCount = MAX;
    this.birdMesh.visible = false;
    this.scene.add(this.birdMesh);
  }

  // ---------------- Citadel light shafts through windows and the gate ----------------
  private buildWindowShafts(c: ContinentDef): void {
    if (this.shaftMesh) { this.scene.remove(this.shaftMesh); this.shaftMesh.geometry.dispose(); this.shaftMesh = null; }
    const t = this.content.towns.find((x) => x.continent === c.id && x.capital);
    if (!t) return;
    if (!this.shaftMat) {
      this.shaftMat = new THREE.ShaderMaterial({
        vertexShader: SHAFT_VERT, fragmentShader: SHAFT_FRAG,
        uniforms: { uColor: { value: new THREE.Color(1.0, 0.86, 0.62) }, uTime: { value: 0 }, uStrength: { value: 0 } },
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false
      });
    }
    // Shafts start at the keep windows (south face), the chapel side and the grand gate arch, and slant down into the ward.
    const dir = new THREE.Vector3(-0.72, -0.34, 0.6).normalize();
    const gateDir = new THREE.Vector3(-0.66, -0.3, -0.68).normalize();
    const quads: { x: number; y: number; z: number; len: number; w: number; dir: THREE.Vector3 }[] = [
      { x: -4.2, y: 15.5, z: -37.4, len: 22, w: 2.4, dir }, { x: 0.2, y: 15.5, z: -37.4, len: 24, w: 2.6, dir }, { x: 4.4, y: 15.5, z: -37.4, len: 22, w: 2.4, dir },
      { x: -3.4, y: 8.8, z: -37.4, len: 18, w: 2.2, dir }, { x: 3.6, y: 8.8, z: -37.4, len: 18, w: 2.2, dir },
      { x: -3.8, y: 15.0, z: 47.4, len: 20, w: 2.4, dir: gateDir }, { x: 0.2, y: 15.0, z: 47.4, len: 22, w: 2.6, dir: gateDir }, { x: 4.0, y: 15.0, z: 47.4, len: 20, w: 2.4, dir: gateDir },
      { x: -1.6, y: 6.0, z: 49.6, len: 20, w: 3.2, dir: gateDir }, { x: 2.0, y: 6.0, z: 49.6, len: 20, w: 3.2, dir: gateDir }
    ];
    const P: number[] = [], U: number[] = [], I: number[] = [];
    const right = new THREE.Vector3(), up = new THREE.Vector3(), wp = new THREE.Vector3();
    let vi = 0;
    for (const s of quads) {
      // Two crossed quads per shaft so it reads from any angle.
      for (let pass = 0; pass < 2; pass++) {
        right.crossVectors(s.dir, pass === 0 ? _vN.set(0, 1, 0) : _vN.set(1, 0, 0)).normalize();
        up.crossVectors(right, s.dir).normalize();
        const corners = [[0, -1], [0, 1], [1, 1], [1, -1]] as [number, number][];
        for (const [a, b] of corners) {
          wp.set(s.x, s.y, s.z).addScaledVector(s.dir, a * s.len).addScaledVector(up, b * s.w * (0.35 + 0.65 * a));
          P.push(wp.x, wp.y, wp.z); U.push(a, b * 0.5 + 0.5);
        }
        I.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3);
        vi += 4;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    geo.setIndex(I);
    this.shaftMesh = new THREE.Mesh(geo, this.shaftMat);
    this.shaftMesh.position.set(t.x, t.y, t.z);
    this.shaftMesh.frustumCulled = false;
    this.shaftMesh.renderOrder = 4;
    this.shaftMesh.visible = false;
    this.scene.add(this.shaftMesh);
  }

  private initWorkers(): void {
    const count = Math.min(3, Math.max(2, (navigator.hardwareConcurrency || 4) - 2));
    for (let i = 0; i < count; i++) {
      try {
        const w = new Worker(new URL('./terrain.worker.ts', import.meta.url), { type: 'module' });
        w.onmessage = (ev) => this.onChunk(ev.data);
        this.workers.push(w);
        this.workerBusy.push(false);
      } catch { /* fall back to synchronous terrain below */ }
    }
    if (this.workers.length === 0) this.pending.set('__noworker__', { cx: 0, cz: 0 });
  }

  setQuality(q: QualityName): void {
    this.quality = q;
    const preset = QUALITY_PRESETS[q];
    this.sun.shadow.mapSize.set(preset.shadowSize, preset.shadowSize);
    if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    this.applyShadowFrustum();
    if (this.weatherMat) this.weatherMat.uniforms.uSize.value = Math.max(1.1, CONTINENTS[Math.max(0, this.continentId)].weather.size * 0.62);
    this.godRayGroup.visible = preset.godRays && preset.godRayCount > 0;
    if (this.terrainU.uLow) this.terrainU.uLow.value = q === 'low' ? 1 : 0;
    // A new tier gets its own capped texture size: drop sets from the old tier and rebuild the active ones.
    setBiomeTexQuality(q);
    setMonsterTexQuality(q);
    this.subKey = '';
    this.bindBiomeTextures();
    this.windU.value = preset.wind;
    // Volumetric fog, motes, birds, reflection and window shafts follow the tier.
    if (this.mist) { this.mist.count = Math.min(24, preset.mistCount); this.mistKey = ''; }
    if (this.motePoints) { this.moteCount = preset.motes; this.motePoints.geometry.setDrawRange(0, preset.motes); this.motePoints.visible = preset.motes > 0; }
    if (this.birdMesh) this.birdMesh.visible = preset.birds;
    this.reflectOn = preset.reflections;
    if (this.waterMat) this.waterMat.uniforms.uUseRefl.value = 0;
    if (this.shaftMesh) this.shaftMesh.visible = false;
    this.applyTownDetail();
    this.applyNpcDetail();
    this.sceneryKey = '';
    // A new tier can change the terrain mesh grid: drop old chunks so every chunk and prop uses the same lattice.
    this.clearChunks();
    this.updateWeatherCount();
    if (this.continentId >= 0) {
      this.scene.fog = new THREE.FogExp2(CONTINENTS[this.continentId].sky.fog, CONTINENTS[this.continentId].sky.fogDensity);
      // Mountain layers scale with the preset, so rebuild the backdrop when quality changes.
      this.buildBackdrop(CONTINENTS[this.continentId]);
    }
  }

  /** Sets citadel owners and the active holiday event, then rebuilds the current continent's towns. */
  setCitadelState(owners: Record<number, { guildName: string; tax: number }> | undefined, event: { id: string; name: string; icon: string; palette: number[] } | null): void {
    const nextOwners = owners ?? {};
    const prev = this.citadelOwners;
    const evKey = (e: typeof this.holidayEvent): string => (e ? e.id : '');
    let changed = evKey(prev && this.holidayEvent) !== evKey(event);
    if (!changed) {
      const keys = new Set([...Object.keys(prev ?? {}), ...Object.keys(nextOwners)]);
      for (const k of keys) { const a = prev[Number(k)], b = nextOwners[Number(k)]; if (!a || !b || a.guildName !== b.guildName || a.tax !== b.tax) { changed = true; break; } }
    }
    this.citadelOwners = nextOwners; this.holidayEvent = event;
    if (changed && this.continentId >= 0) this.buildTowns(CONTINENTS[this.continentId]);
  }
  setOwnedTown(townId: string): void {
    if (this.ownedTownId === townId) return;
    this.ownedTownId = townId;
    if (this.continentId >= 0) this.buildTowns(CONTINENTS[this.continentId]);
  }

  setContinent(id: number): void {
    id = clamp(id, 0, 8);
    if (id === this.continentId) return;
    this.continentId = id;
    this.generation++;
    const c = CONTINENTS[id];
    const look: ContinentLook = continentLookFor(id);
    // Sky and fog come from the continent look set (richer, clearly distinct per biome).
    const s = look.sky;
    this.dayTop.setHex(s.top); this.dayHorizon.setHex(s.horizon); this.daySun.setHex(s.sun); this.dayFog.setHex(s.fog);
    this.baseFogDensity = s.fogDensity; this.baseSunI = s.sunI; this.baseAmbI = s.ambI;
    this.dayClock = 0.40 + ((id * 0.07) % 0.2);
    (this.skyMat.uniforms.uTop.value as THREE.Color).setHex(s.top);
    (this.skyMat.uniforms.uHorizon.value as THREE.Color).setHex(s.horizon);
    (this.skyMat.uniforms.uSunColor.value as THREE.Color).setHex(s.sun);
    (this.waterMat.uniforms.uDeep.value as THREE.Color).setHex(s.waterDeep);
    (this.waterMat.uniforms.uShallow.value as THREE.Color).setHex(s.waterShallow);
    (this.waterMat.uniforms.uSky.value as THREE.Color).setHex(s.horizon);
    (this.waterMat.uniforms.uSunColor.value as THREE.Color).setHex(s.sun);
    (this.waterMat.uniforms.uTop.value as THREE.Color).setHex(s.top);
    this.applyTerrainTextures();
    this.bindBiomeTextures();
    this.mistKey = '';
    this.scene.fog = new THREE.FogExp2(s.fog, s.fogDensity);
    (this.waterMat.uniforms.uFogColor.value as THREE.Color).setHex(s.fog);
    (this.waterMat.uniforms.uFogDensity.value as number) = s.fogDensity;
    this.baseGroundLow.setHex(look.dark);
    this.subKey = ''; this.subBiome = null; this.subLook = null; this.subFog = 1; this.subLight.setHex(0xffffff);
    this.subSunTint.setHex(0xffffff); this.subFogTint.setHex(0xffffff); this.subAmbient = 1; this.subExposure = 1;
    this.subWeatherTint.setHex(0xffffff); this.subWeatherOpacity = 1;
    this.subSetAId = ''; this.subSetBId = ''; this.subBlendA = 0; this.subBlendB = 1;
    this.hemi.color.setHex(s.horizon); this.hemi.groundColor.setHex(look.dark); this.hemi.intensity = s.ambI * HEMI_SCALE;
    this.sun.color.setHex(s.sun); this.sun.intensity = s.sunI;
    this.sunDir.set(0.45, 0.62, 0.35).normalize();
    this.scene.environmentIntensity = ENV_DAY;
    this.buildEnvironment();

    this.clearChunks();
    this.sceneryKey = '';
    this.lastChunkKey = '';
    this.ready = false;
    this.buildWeather(c);
    this.buildBackdrop(c);
    this.buildLandmarks(c);
    this.buildTowns(c);
    this.buildPortals(c);
    this.updateWeatherCount();
  }

  // ---------------- Weather ----------------
  private updateWeatherCount(): void {
    if (!this.weather || !this.weatherMat) return;
    const total = CONTINENTS[Math.max(0, this.continentId)].weather.count;
    const preset = QUALITY_PRESETS[this.quality];
    const count = Math.min(total, Math.round(preset.weather * Math.min(1.25, total / 380)));
    this.weather.geometry.setDrawRange(0, count);
  }

  private buildWeather(c: ContinentDef): void {
    this.weatherGen++;
    if (this.weather) {
      this.scene.remove(this.weather);
      this.weather.geometry.dispose();
      (this.weather.material as THREE.Material).dispose();
      this.weather = null;
    }
    const max = 640;
    const offsets = new Float32Array(max * 3);
    const seeds = new Float32Array(max);
    for (let i = 0; i < max; i++) {
      offsets[i * 3] = Math.random() * 64; offsets[i * 3 + 1] = Math.random() * 36; offsets[i * 3 + 2] = Math.random() * 64;
      seeds[i] = Math.random();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 3), 3));
    geo.setAttribute('aOffset', new THREE.BufferAttribute(offsets, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    const w = c.weather;
    this.weatherBaseColor.setHex(w.color);
    this.weatherBaseOpacity = w.type === 'rain' ? 0.5 : w.type === 'dust' || w.type === 'sand' ? 0.28 : 0.6;
    const fall = w.type === 'rain' ? w.speed : w.type === 'snow' ? w.speed * 0.45 : w.type === 'ember' ? -w.speed * 0.35 : w.type === 'star' ? w.speed * 0.3 : w.speed * 0.25;
    this.weatherMat = new THREE.ShaderMaterial({
      vertexShader: WEATHER_VERT, fragmentShader: WEATHER_FRAG,
      uniforms: {
        uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(64, 36, 64) },
        uDrift: { value: new THREE.Vector3(w.dirX, -fall, w.dirZ) }, uSize: { value: w.size * 0.62 },
        uColor: { value: new THREE.Color(w.color) }, uOpacity: { value: w.type === 'rain' ? 0.5 : w.type === 'dust' || w.type === 'sand' ? 0.28 : 0.6 }
      },
      transparent: true, depthWrite: false, blending: w.type === 'rain' || w.type === 'dust' || w.type === 'sand' ? THREE.NormalBlending : THREE.AdditiveBlending, fog: false
    });
    this.weather = new THREE.Points(geo, this.weatherMat);
    this.weather.frustumCulled = false;
    this.weather.renderOrder = 10;
    this.scene.add(this.weather);
  }

  // ---------------- Backdrop mountains ----------------
  private buildBackdrop(c: ContinentDef): void {
    this.disposeGroup(this.backdrop);
    const fogC = new THREE.Color(c.sky.fog);
    const preset = QUALITY_PRESETS[this.quality];
    const layers = Math.max(1, Math.min(3, preset.mountains));
    const geos: THREE.BufferGeometry[] = []; const mats: THREE.Material[] = [];
    const snowC = new THREE.Color(0xeaf4ff);
    const cold = c.id === 0 || c.id === 4;
    const hot = c.id === 3 || c.id === 5 || c.id === 7;
    // Three ridge curtains around the player: near range (rock and snow), middle ridge (hazed) and far wall (almost fog).
    // Each layer is one ridged mesh with a jagged skyline, snow above the snow line and haze blending the base into the ground fog.
    const cfg = [
      { r: 1450, rVar: 260, hBase: 240, hAmp: 520, haze: 0.34, y: -210, segs: 140, snow: cold ? 0.86 : hot ? 0.97 : 0.62, freq: 5 },
      { r: 2150, rVar: 300, hBase: 400, hAmp: 760, haze: 0.6, y: -260, segs: 140, snow: cold ? 0.82 : hot ? 0.97 : 0.55, freq: 7 },
      { r: 2950, rVar: 380, hBase: 580, hAmp: 1050, haze: 0.82, y: -320, segs: 140, snow: cold ? 0.8 : hot ? 0.97 : 0.5, freq: 9 }
    ];
    for (let L = 0; L < layers; L++) {
      const lc = cfg[L];
      const rockCol = new THREE.Color(L === 0 ? c.ground.rock : c.ground.high).lerp(fogC, lc.haze);
      const snowCol = snowC.clone().lerp(fogC, lc.haze * 0.85 + 0.05);
      const lowCol = fogC.clone().lerp(rockCol, 0.22);
      const segs = lc.segs; const rows = 5;
      const pos: number[] = [], col: number[] = [], idx: number[] = [];
      const ridge = (t: number): number => {
        const x = t * lc.freq; let p = 0, amp = 0.6, f = 1, norm = 0;
        for (let o = 0; o < 3; o++) {
          const s = x * f + c.seed * 0.013 + L * 3.7 + o * 11.3;
          const r = 1 - Math.abs(Math.sin(s * Math.PI));
          p += Math.pow(r, 1.4) * amp; norm += amp; amp *= 0.5; f *= 2.1;
        }
        const h = p / norm; return h * h * 0.75 + h * 0.25;
      };
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const hr = Math.min(1, ridge(i / segs) * 0.8 + hash2(i, L + 1, c.seed + 5) * 0.2);
        const topY = lc.y + lc.hBase + hr * lc.hAmp;
        for (let r = 0; r < rows; r++) {
          const f = r / (rows - 1);
          const y = lc.y + (topY - lc.y) * Math.pow(f, 0.8);
          const rad = lc.r + lc.rVar * hash2(i, L + 9, c.seed) * 0.5 + (1 - f) * 90 - f * 40;
          pos.push(Math.cos(a) * rad, y, Math.sin(a) * rad);
          const snowAmt = smoothstep(lc.snow, lc.snow + 0.14, hr) * smoothstep(0.3, 0.85, f);
          const cc = lowCol.clone().lerp(rockCol, smoothstep(0.0, 0.5, f)).lerp(snowCol, snowAmt);
          cc.multiplyScalar(0.86 + 0.14 * hash2(i, r * 7 + L, c.seed + 3));
          col.push(cc.r, cc.g, cc.b);
        }
      }
      for (let i = 0; i < segs; i++) {
        const i2 = (i + 1) % segs;
        for (let r = 0; r < rows - 1; r++) {
          const a0 = i * rows + r, b0 = i2 * rows + r;
          idx.push(a0, a0 + 1, b0, b0, a0 + 1, b0 + 1);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setIndex(idx);
      const m = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, transparent: true, opacity: 0.95 - L * 0.09, depthWrite: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(g, m); mesh.renderOrder = -20 - (2 - L); mesh.frustumCulled = false;
      this.backdrop.add(mesh); geos.push(g); mats.push(m);
    }
    this.backdrop.userData.dispose = () => { for (const g of geos) g.dispose(); for (const m of mats) m.dispose(); };
  }

  // ---------------- Landmarks + ruins ----------------
  private buildLandmarks(c: ContinentDef): void {
    this.disposeGroup(this.landmarkGroup);
    this.spin.length = 0;
    const list = this.content.landmarks.filter((l) => l.continent === c.id);
    for (const l of list) {
      if (l.type === 'ruin') this.buildRuin(l, c);
      else this.buildMainLandmark(l, c);
    }
  }
  private groundAt(x: number, z: number): number { return this.surfaceY(x, z); }

  /**
   * Height of the ground the player sees under (x, z): the town/citadel floor slab height inside towns, and the
   * actual drawn terrain mesh height outside them (bilinear on the chunk grid, same triangles as the worker mesh).
   * The analytic worldHeight can sit several centimetres away from the drawn mesh between grid points; standing on
   * the mesh height keeps both boot soles on the visible snow instead of sinking into it.
   */
  groundVisualY(x: number, z: number): number {
    return this.surfaceY(x, z);
  }

  /**
   * Standing height on the visible ground at (x, z): inside a town or citadel it is the flat analytic plateau plus
   * town floor; in the open world it is the exact triangle of the drawn terrain mesh at the active quality grid.
   * Every creature, prop and camera query uses this, so nothing floats over a coarser terrain chunk or sinks into it.
   */
  surfaceY(x: number, z: number): number {
    if (townFloorAt(x, z) > 0) return groundHeight(x, z);
    return terrainSurfaceY(x, z, terrainSegFor(this.quality));
  }

  private buildRuin(l: LandmarkDef, c: ContinentDef): void {
    const g = new THREE.Group();
    const y = this.groundAt(l.x, l.z);
    g.position.set(l.x, y - 0.4, l.z);
    const stone = mat('ruin', c.ground.rock, 0.9, 0.05);
    const stone2 = mat('ruin2', new THREE.Color(c.ground.rock).lerp(new THREE.Color(c.ground.high), 0.35).getHex(), 0.86, 0.05);
    const rune = mat('ruin_rune', c.ground.accent, 0.4, 0.3, c.ground.accent, 1.6);
    const seed = hash2(l.x | 0, l.z | 0, c.seed);
    for (let i = 0; i < 4; i++) {
      const a = i * 1.7 + seed * 3;
      const r = 7 + i * 1.5;
      const h = 5 + hash2(i, 2, c.seed) * 6;
      box(g, i % 2 ? stone : stone2, 1.8, h, 1.8, Math.cos(a) * r, h / 2, Math.sin(a) * r, a, (hash2(i, 7, c.seed) - 0.5) * 0.15, (hash2(i, 8, c.seed) - 0.5) * 0.15);
      box(g, stone, 2.3, 0.5, 2.3, Math.cos(a) * r, h + 0.2, Math.sin(a) * r, a);
    }
    box(g, stone, 7, 1.0, 1.8, 0, 5.5, 0, 0.5);
    box(g, stone2, 7, 1.0, 1.8, 0, 5.5, 0, 0.5 + Math.PI / 2);
    cyl(g, rune, 1.1, 1.3, 0.5, 0, 0.3, 0, 8);
    glowSprite(g, c.ground.accent, 8, 0, 2.0, 0, 0.5);
    this.landmarkGroup.add(g);
  }

  private buildMainLandmark(l: LandmarkDef, c: ContinentDef): void {
    const g = new THREE.Group();
    const y = this.groundAt(l.x, l.z);
    g.position.set(l.x, y - 0.5, l.z);
    const stone = mat('lm_stone', 0x8a8f98, 0.82, 0.08);
    const stoneDark = mat('lm_stone_d', 0x4d5560, 0.86, 0.08);
    const gold = mat('lm_gold', 0xffc23a, 0.22, 0.95, 0x4a2c00, 0.35);
    const accent = mat('lm_acc', c.ground.accent, 0.35, 0.3, c.ground.accent, 2.2);
    const ice = mat('lm_ice', 0xcfeaff, 0.14, 0.25, 0x7ac8ff, 0.7, { transparent: true, opacity: 0.92 });
    switch (l.type) {
      case 'titan_bridge': {
        for (const sx of [-1, 1]) {
          box(g, stone, 11, 58, 11, sx * 26, 29, 0);
          box(g, gold, 13, 2.4, 13, sx * 26, 58, 0);
          box(g, gold, 13, 2.4, 13, sx * 26, 8, 0);
          box(g, accent, 1.4, 34, 11.6, sx * 26, 33, 0);
          box(g, stoneDark, 14, 5, 14, sx * 26, 0.5, 0);
          glowSprite(g, 0xffd24a, 16, sx * 26, 60, 0, 0.6);
        }
        box(g, stone, 66, 4.2, 12, 0, 46, 0);
        box(g, gold, 66, 0.8, 12.8, 0, 48.4, 0);
        box(g, stoneDark, 66, 1.6, 1.2, 0, 52.5, 5.6); box(g, stoneDark, 66, 1.6, 1.2, 0, 52.5, -5.6);
        for (let i = -3; i <= 3; i++) { box(g, stoneDark, 1.4, 4.5, 1.4, i * 9, 50.8, 5.4); box(g, stoneDark, 1.4, 4.5, 1.4, i * 9, 50.8, -5.4); }
        for (const sx of [-1, 0, 1]) { box(g, accent, 9, 0.6, 12.4, sx * 17, 44.0, 0); }
        const ring = new THREE.Mesh(new THREE.TorusGeometry(9, 0.6, 8, 36), accent); ring.position.set(0, 60, 0); ring.rotation.x = Math.PI / 2; g.add(ring); this.spin.push({ obj: ring, sx: 0, sy: 0.18, sz: 0, baseY: 60, bob: 0 });
        glowSprite(g, 0xffe6a0, 30, 0, 64, 0, 0.55);
        break;
      }
      case 'world_tree': {
        cyl(g, mat('tree_bark', 0x4a3a2a, 0.95, 0.0), 5.5, 10, 96, 0, 48, 0, 12);
        for (let i = 0; i < 7; i++) { const a = i * 0.9; cyl(g, mat('tree_bark', 0x4a3a2a, 0.95, 0.0), 2.2, 4.6, 30, Math.cos(a) * 13, 4, Math.sin(a) * 13, 8, Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9); }
        const leafC = 0x3f8a46, leafD = 0x2c6a3a;
        for (let i = 0; i < 9; i++) {
          const a = i * 2.3; const rr = i === 0 ? 0 : 26 + (i % 3) * 8;
          sphere(g, mat('leaf' + (i % 2), i % 2 ? leafC : leafD, 0.9, 0.0), 25 + (i % 3) * 5, Math.cos(a) * rr, 92 + (i % 4) * 13, Math.sin(a) * rr, 1.15, 0.72, 1.15);
        }
        for (let i = 0; i < 8; i++) { const a = i * 1.9; glowSprite(g, i % 2 ? 0xa8ff9a : 0xfff0a0, 9 + (i % 3) * 3, Math.cos(a) * (25 + i * 3), 80 + (i % 5) * 14, Math.sin(a) * (25 + i * 2), 0.75); }
        box(g, accent, 2.2, 24, 1.2, 9.0, 30, 7.5, 0, 0, -0.1);
        break;
      }
      case 'colossus': {
        const bodyM = mat('col_body', 0x4a5652, 0.88, 0.1);
        box(g, bodyM, 34, 15, 22, 0, 4, 0, 0.2, 0, 0.14);
        sphere(g, bodyM, 9, 23, 9, 2, 1, 0.95, 1.05);
        box(g, bodyM, 8, 6, 8, 29, 8, 3, 0.2, 0, -0.3);
        box(g, bodyM, 28, 7, 8, -24, 2, 10, 0.5, 0.2, 0.1);
        box(g, bodyM, 18, 6, 7, -12, -1, 22, 0.9, 0, 0.1);
        for (const sx of [-1, 1]) { const e = sphere(g, mat('col_eye', 0x9affd8, 0.2, 0.4, 0x6affd0, 2.8), 1.2, 26 + sx * 2.4, 11, 8.6, 1, 0.6, 0.6, false); void e; }
        glowSprite(g, 0x7affd8, 26, 25, 11, 8, 0.55);
        for (let i = 0; i < 6; i++) sphere(g, mat('col_moss', 0x5a7a4a, 0.95, 0), 3 + (i % 3), -16 + i * 7, 12.5 + (i % 2) * 2, -6 + (i % 4) * 4, 1.3, 0.45, 1.2);
        break;
      }
      case 'sunspire': {
        cyl(g, stone, 6, 12, 8, 0, 4, 0, 8);
        cyl(g, gold, 2.2, 5.6, 86, 0, 50, 0, 4, 0, Math.PI / 4, 0);
        cyl(g, mat('spire_dark', 0x6a4a1a, 0.35, 0.9), 4.6, 6.2, 6, 0, 95, 0, 4, 0, Math.PI / 4, 0);
        for (let i = 0; i < 4; i++) { box(g, accent, 0.8, 62, 0.6, Math.sin(i * Math.PI / 2 + 0.78) * 3.4, 50, Math.cos(i * Math.PI / 2 + 0.78) * 3.4, i * Math.PI / 2 + 0.78); }
        const ring = new THREE.Mesh(new THREE.TorusGeometry(13, 0.9, 10, 40), gold); ring.position.set(0, 112, 0); ring.rotation.x = 1.1; g.add(ring); this.spin.push({ obj: ring, sx: 0, sy: 0.35, sz: 0.05, baseY: 112, bob: 0 });
        sphere(g, accent, 5.5, 0, 112, 0, 1, 1, 1, false);
        glowSprite(g, 0xffe0a0, 56, 0, 112, 0, 0.7);
        break;
      }
      case 'leviathan': {
        const bone = mat('bone', 0xe6eef8, 0.55, 0.1, 0x6a9ad0, 0.12);
        const boneD = mat('bone_d', 0x9ab4d0, 0.65, 0.12);
        for (let i = 0; i < 7; i++) {
          const z = -36 + i * 12; const h = 20 + Math.sin(i * 0.6) * 9;
          for (const sx of [-1, 1]) {
            const rib = new THREE.Mesh(new THREE.TorusGeometry(15 + h * 0.3, 1.5, 8, 22, Math.PI * 0.78), i % 2 ? bone : boneD);
            rib.position.set(sx * 15, 4, z); rib.rotation.set(0, sx > 0 ? 0 : Math.PI, Math.PI * 0.12); rib.scale.set(1, 1.15, 1); rib.castShadow = true; g.add(rib);
          }
        }
        box(g, bone, 7, 5, 66, 0, 2, -8);
        sphere(g, bone, 7.5, 0, 6, -46, 1, 0.8, 1.25);
        for (const sx of [-1, 1]) { sphere(g, accent, 1.0, sx * 3.2, 8, -52, 1, 1, 1, false); glowSprite(g, 0x8ad8ff, 11, sx * 3.2, 8, -52.5, 0.7); }
        glowSprite(g, 0x8ad8ff, 46, 0, 22, -10, 0.35);
        break;
      }
      case 'caldera': {
        const lava = mat('lava', 0xff7a2a, 0.3, 0.0, 0xff5a1a, 3.2);
        const basalt = mat('basalt', 0x2a2222, 0.92, 0.08);
        cyl(g, stoneDark, 62, 132, 58, 0, 29, 0, 18);
        cyl(g, basalt, 42, 56, 10, 0, 56, 0, 18);
        cyl(g, lava, 36, 40, 4, 0, 60.5, 0, 18, 0, 0, 0, false);
        glowSprite(g, 0xff8a3a, 120, 0, 72, 0, 0.8);
        for (let i = 0; i < 5; i++) { const a = i * 1.3; box(g, lava, 3.5, 1.2, 26, Math.cos(a) * 64, 24, Math.sin(a) * 64, -a, 0, 0, false); }
        for (let i = 0; i < 4; i++) { const a = i * 1.7 + 0.3; glowSprite(g, 0xffb050, 22, Math.cos(a) * 68, 56, Math.sin(a) * 68, 0.6); }
        break;
      }
      case 'sky_anchor': {
        const rockM = mat('sky_rock', 0x4a5866, 0.9, 0.08);
        const anchorG = mat('anchor_gold', 0xffc23a, 0.25, 0.95, 0x4a2c00, 0.3);
        for (let i = 0; i < 3; i++) {
          const a = i * 2.1 + 0.4, rad = 24 + i * 8, yy = 70 + i * 16;
          const isle = new THREE.Group(); isle.position.set(Math.cos(a) * rad, yy, Math.sin(a) * rad); g.add(isle);
          const rock = new THREE.Mesh(new THREE.ConeGeometry(13 + i * 2, 20, 7), rockM); rock.rotation.x = Math.PI; rock.position.y = -6; isle.add(rock);
          cyl(isle, anchorG, 1.2, 3.2, 34 + i * 6, 0, 16, 0, 6);
          cyl(isle, accent, 0.8, 0.8, 0.8, 0, 34 + i * 6, 0, 8);
          glowSprite(isle, i === 1 ? 0x9ad8ff : 0xffd24a, 22, 0, 36 + i * 6, 0, 0.7);
          cyl(g, mat('chain', 0x2e3842, 0.5, 0.85), 0.5, 0.5, yy - 6, Math.cos(a) * rad, (yy - 6) / 2, Math.sin(a) * rad, 6, 0, 0, 0, false);
          if (i === 0) this.spin.push({ obj: isle, sx: 0, sy: 0.12, sz: 0, baseY: yy, bob: 2.2 });
        }
        cyl(g, anchorG, 7, 11, 14, 0, 7, 0, 8);
        glowSprite(g, 0x9ad8ff, 44, 0, 22, 0, 0.5);
        break;
      }
      case 'pyramid': {
        const sandM = mat('pyr', 0xd2a45a, 0.82, 0.06);
        const sandD = mat('pyrD', 0xa8783e, 0.86, 0.06);
        for (let i = 0; i < 5; i++) { const w = 78 - i * 14; box(g, i % 2 ? sandM : sandD, w, 11, w, 0, 5.5 + i * 11, 0, i % 2 ? 0.04 : 0); }
        box(g, gold, 14, 2.2, 14, 0, 58.2, 0);
        sphere(g, accent, 4.6, 0, 65, 0, 1, 1.2, 1, false);
        glowSprite(g, 0xffe0a0, 42, 0, 65, 0, 0.7);
        for (const sx of [-1, 1]) box(g, accent, 2.2, 42, 1.4, sx * 24, 21, 39 - 7, 0, -0.28, 0);
        break;
      }
      case 'shattered_moon':
      default: {
        const moonM = mat('moon', 0x9a8ae8, 0.2, 0.55, 0x7a6ae0, 1.6);
        const moonD = mat('moonD', 0x3a3470, 0.4, 0.5);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(34, 4.2, 12, 48, Math.PI * 1.55), moonM); ring.position.set(0, 58, 0); ring.rotation.set(0.5, 0.3, 0.2); ring.castShadow = true; g.add(ring);
        this.spin.push({ obj: ring, sx: 0.02, sy: 0.16, sz: 0, baseY: 58, bob: 0 });
        const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(15, 0), moonM); crystal.position.set(0, 58, 0); crystal.scale.set(1, 1.5, 1); g.add(crystal);
        this.spin.push({ obj: crystal, sx: 0.05, sy: 0.22, sz: 0.03, baseY: 58, bob: 2.6 });
        for (let i = 0; i < 7; i++) {
          const a = i * 1.9; const sh = new THREE.Mesh(new THREE.OctahedronGeometry(2.4 + (i % 3), 0), i % 2 ? moonM : moonD);
          sh.position.set(Math.cos(a) * (34 + i * 3), 38 + (i % 5) * 11, Math.sin(a) * (30 + i * 2)); g.add(sh);
          this.spin.push({ obj: sh, sx: 0.2, sy: 0.5, sz: 0.1, baseY: sh.position.y, bob: 2 + (i % 3) });
        }
        glowSprite(g, 0xbca8ff, 110, 0, 58, 0, 0.75);
        glowSprite(g, 0x8fe8ff, 44, -30, 35, 20, 0.5);
        box(g, moonD, 34, 4, 34, 0, 2, 0);
        box(g, accent, 4, 20, 4, 0, 12, 22);
        break;
      }
    }
    this.landmarkGroup.add(g);
  }

  // ---------------- Towns + NPCs ----------------
  private buildTowns(c: ContinentDef): void {
    this.disposeGroup(this.townGroup);
    this.npcs = [];
    this.townInfos = [];
    this.crystals = [];
    this.crystalGroups = [];
    const towns = this.content.towns.filter((t) => t.continent === c.id);
    for (const t of towns) {
      if (t.capital) {
        // Capitals are unique biome citadels: one per continent, with every service NPC housed inside the walls.
        const g = new THREE.Group();
        g.position.set(t.x, t.y, t.z);
        this.townGroup.add(g);
        this.townInfos.push({ id: t.id, name: t.name, x: t.x, z: t.z, y: t.y, capital: true });
        buildCitadel(g, t, c, { helpers: { mat, glowSprite, box, cyl, sphere }, spin: this.spin, npcs: this.npcs, ownedTownId: this.ownedTownId, owner: this.citadelOwners[c.id] ?? null, event: this.holidayEvent, lamps: this.lamps, npcDetail: this.quality === 'low' ? 'low' : 'high' });
        const crystal = g.getObjectByName(CRYSTAL_NODE);
        if (crystal) this.crystalGroups.push(crystal as THREE.Group);
        const cc = COURT_PROPS.teleportCrystal;
        this.crystals.push({ townId: t.id, x: t.x + cc.x, z: t.z + cc.z });
        g.add(buildSafeZoneRing(t));
        g.add(buildTownWilds(t));
      } else this.buildTown(t, c);
    }
    this.buildWindowShafts(c);
    this.markLowDetail();
    this.applyTownDetail();
    this.rebuildCamBlockers();
    // Walkable floor field per town: sampled once from the real drawn floor meshes on a 0.5 m grid.
    this.floorFields = [];
    for (let i = 0; i < this.townGroup.children.length && i < this.townInfos.length; i++) {
      const root = this.townGroup.children[i];
      const info = this.townInfos[i];
      // Capitals use the analytic 500 m field (one flat plane + closed-form steps/terraces/rooms); small towns
      // keep the sampled field. No 500 x 500 m 0.5 m grid is ever built.
      const field: FloorField = info.capital
        ? buildCitadelField({ x: info.x, z: info.z, y: info.y, manors: c.id === 0 })
        : buildFloorField(root, info.x, info.z, fieldHalfForTown(false), info.y);
      applyGateOpenings(field, info.x, info.z, info.capital);
      this.floorFields.push(field);
    }
    // Service NPCs are decor (excluded from the floor field), so seat their feet on the drawn floor now that the
    // field exists: no gap above plinths, steps or the citadel plaza.
    seatNpcsOnFloor(this.npcs, this.floorFields, (x, z) => this.groundVisualY(x, z));
    this.auditTownLook();
  }

  /** Walkable floor field whose built-up area contains (x, z), or null in the open world. */
  floorFieldAt(x: number, z: number): FloorField | null {
    return pickFloorField(this.floorFields, x, z);
  }

  /** One-cell floor query at (x, z) inside a town/citadel, or null outside every built-up area. */
  floorSample(x: number, z: number, out?: FloorSample): FloorSample | null {
    const f = pickFloorField(this.floorFields, x, z);
    return f ? f.sample(x, z, out) : null;
  }

  /** Drawn standing surface height at (x, z): the town/citadel floor field inside a town, else the drawn terrain surface. */
  floorHeightAt(x: number, z: number): number {
    const f = pickFloorField(this.floorFields, x, z);
    return f ? f.sample(x, z).height : this.groundVisualY(x, z);
  }

  /** Flags small town/citadel decor (trim, window bars, small props, marker glows) as optional detail for the low tier. */
  private markLowDetail(): void {
    this.townGroup.traverse((o) => {
      const sp = o as THREE.Sprite;
      if (sp.isSprite) {
        o.userData.lowCull = true;
        return;
      }
      // NPC figure skinned meshes are never culled by the small-decor rule: the low tier already uses lighter geometry.
      if (o.userData.npcFigure) return;
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      const geo = mesh.geometry as THREE.BufferGeometry;
      if (!geo.boundingSphere) geo.computeBoundingSphere();
      const r = geo.boundingSphere ? geo.boundingSphere.radius : 0;
      const s = Math.max(mesh.scale.x, mesh.scale.y, mesh.scale.z);
      if (r * s < 1.25) o.userData.lowCull = true;
    });
  }

  /** Low tier hides the flagged small decor; the higher tiers show everything. */
  private applyTownDetail(): void {
    const low = this.quality === 'low';
    this.townGroup.traverse((o) => { if (o.userData.lowCull) o.visible = !low; });
  }

  /** Swaps every NPC figure to the current tier's detail level (lighter geometry on low). */
  private applyNpcDetail(): void {
    const detail = this.quality === 'low' ? 'low' : 'high';
    for (const n of this.npcs) {
      if (!n.rig || !n.group || n.rig.detail === detail) continue;
      n.rig.group.removeFromParent();
      const rig = new NpcRig(n.type, n.name, detail);
      n.group.add(rig.group);
      n.rig = rig;
    }
  }

  /** Collects tight boxes around the solid town and citadel buildings so the camera never sits inside a wall. */
  private rebuildCamBlockers(): void {
    this.camBlockers = collectCamBlockers(this.townGroup);
  }

  /** True when a point lies inside a solid town or citadel building (used by the camera boom). */
  cameraBlocked(x: number, y: number, z: number): boolean {
    return anyBlockerContains(this.camBlockers, x, y, z);
  }

  /** Clear, standable arrival point for respawn and fast travel in a town (drawn floor height, not inside a wall). */
  townArrival(townId: string): TownArrival | null {
    const info = this.townInfos.find((t) => t.id === townId);
    if (!info) return null;
    return pickTownArrivalIn(this.floorFields, info.x, info.z, info.y, this.camBlockers);
  }

  private buildTown(t: TownDef, c: ContinentDef): void {
    const g = new THREE.Group();
    g.position.set(t.x, t.y, t.z);
    this.townGroup.add(g);
    this.townInfos.push({ id: t.id, name: t.name, x: t.x, z: t.z, y: t.y, capital: t.capital });
    const isWinter = c.id === 0 || c.id === 4;
    const roofColor = c.id === 5 ? 0x3a2a2c : c.id === 8 ? 0x4a4480 : c.id === 7 ? 0x9a6238 : isWinter ? 0x5a3a2a : 0x4a3a34;
    const H = { mat, glowSprite, box, cyl, sphere };
    const wallColor = c.id === 4 ? 0xc8d8e8 : c.id === 7 ? 0xd8b888 : 0x8a7458;
    const wallM = mat('town_wall', wallColor, 0.88, 0.02);
    const beamM = mat('town_beam', 0x3a2a1e, 0.85, 0.05);
    const roofM = mat('town_roof', roofColor, 0.7, 0.12, 0x000000, 0, isWinter ? { normalMap: getTextures().terrainNormal, normalScale: new THREE.Vector2(0.4, 0.4) } : {});
    const stoneM = mat('town_stone', c.ground.rock, 0.9, 0.04);
    const goldM = markPlain(mat('town_gold', 0xffc23a, 0.25, 0.95, 0x4a2c00, 0.25));
    const glowHex = c.id === 8 ? 0xbca8ff : c.id === 0 || c.id === 4 ? 0x8fd8ff : 0xffd58a;
    const glowCol = glowHex;
    // CC0 PBR surfaces: stone walls, slate roofs, timber beams and rock plinths.
    useSurface(wallM, 'wall', 2.0, 0.85); useSurface(roofM, 'roof', 2.4, 0.9); useSurface(beamM, 'wood', 2.0, 0.8); useSurface(stoneM, 'cliff', 2.0, 0.85);
    const propWoodM = mat('town_prop_wood', 0x9a7850, 0.86, 0.04); useSurface(propWoodM, 'wood', 1.6, 0.85);
    // Town houses use the shared medieval house builder: textured walls, timber frame, slate gable roof, recessed door and windows, lanterns.
    const houseMats: BuildMats = makeBuildingMats(H, 'town_h_' + c.id, { wall: wallColor, stone: c.ground.rock, roof: roofColor, glassGlow: glowHex, gold: 0xffc23a });

    // Plaza disc slightly raised.
    addTownFloor(g, c);

    // Buildings around the plaza.
    const seed = hash2(t.x | 0, t.z | 0, c.seed);
    const buildingAngles = [0.35, 1.15, 1.95, 2.75, 3.55, 4.35, 5.15, 5.95];
    let bi = 0;
    for (const ang of buildingAngles) {
      const special = bi === 1 ? 'forge' : bi === 3 ? 'bank' : bi === 5 ? 'guild' : bi === 7 ? 'inn' : 'house';
      const rad = 29 + hash2(bi, 4, seed * 1000) * 5;
      const bx = Math.cos(ang + 0.1) * rad, bz = Math.sin(ang + 0.1) * rad;
      const house = new THREE.Group();
      house.position.set(bx, 0.5, bz); house.rotation.y = -ang - Math.PI / 2; g.add(house);
      const w = special === 'house' ? 10 + (bi % 2) * 2 : 13, d = 9, h = special === 'house' ? 5.8 : 6.4;
      buildHouse(house, H, houseMats, { w, d, h, roofKind: 'gable', special: special === 'house' ? 'house' : special, lanternScale: 0.9, lanternColor: 0xffc878 });
      const eave = 1.4 + h;
      if (special === 'forge') {
        const cx = w / 2 + 1.5;
        box(house, houseMats.stone, 2.8, eave + 2.2, 2.8, cx, (eave + 2.2) / 2, -1.3);
        box(house, houseMats.stone, 3.3, 0.45, 3.3, cx, eave + 2.4, -1.3);
        box(house, houseMats.iron, 1.7, 1.7, 0.2, cx, 2.7, 0.14, 0, 0, 0, false);
        box(house, markPlain(mat('forge_glow', 0xff7a2a, 0.4, 0.10, 0xff5a1a, 2.4)), 1.3, 1.3, 0.16, cx, 2.7, 0.24, 0, 0, 0, false);
        glowSprite(house, 0xff8a3a, 2.4, cx, 2.8, 0.7, 0.55);
      } else if (special === 'bank') {
        for (let k = -2; k <= 2; k++) { cyl(house, houseMats.stone, 0.42, 0.52, 4.6, k * 2.9, 2.5, d / 2 + 1.9, 10); box(house, goldM, 1.2, 0.32, 1.2, k * 2.9, 5.0, d / 2 + 1.9, 0, 0, 0, false); }
        box(house, houseMats.timber, 12.4, 0.55, 1.4, 0, 5.4, d / 2 + 1.9);
      } else if (special === 'guild') {
        box(house, goldM, 2.0, 0.45, 0.28, 0, 4.6, d / 2 + 0.5, 0, 0, 0.6, false);
        box(house, goldM, 2.0, 0.45, 0.28, 0, 4.6, d / 2 + 0.5, 0, 0, -0.6, false);
      }
      bi++;
    }

    // Waypoint stone with glowing rune ring.
    const way = new THREE.Group(); way.position.set(9, TOWN_FLOOR_Y, 9); g.add(way);
    box(way, stoneM, 2.4, 0.8, 2.4, 0, 0.4, 0); box(way, markPlain(mat('way_stone', 0x4a5866, 0.6, 0.2, c.ground.accent, 0.5)), 1.5, 4.8, 1.5, 0, 3.0, 0);
    const runeRing = new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.13, 8, 28), markPlain(mat('way_rune', c.ground.accent, 0.3, 0.3, c.ground.accent, 2.5)));
    runeRing.position.set(0, 3.2, 0); runeRing.rotation.x = Math.PI / 2; way.add(runeRing);
    this.spin.push({ obj: runeRing, sx: 0, sy: 0.9, sz: 0, baseY: 3.2, bob: 0 });
    glowSprite(way, glowCol, 4.5, 0, 4.4, 0, 0.5);

    // Forge anvil by the plaza.
    const forge = new THREE.Group(); forge.position.set(-14, TOWN_FLOOR_Y, 8); g.add(forge);
    box(forge, stoneM, 4.2, 1.4, 3.2, 0, 0.7, 0);
    const anvilM = markPlain(mat('anvil', 0x2a2e36, 0.35, 0.95));
    box(forge, anvilM, 1.8, 0.8, 0.8, 0, 1.9, 0);
    box(forge, anvilM, 0.9, 0.6, 1.5, 0, 2.3, 0);
    box(forge, markPlain(mat('forge_fire', 0xff7a2a, 0.4, 0.1, 0xff5a1a, 2.4)), 2.2, 0.6, 1.8, 0, 1.6, -2.8, 0, 0, 0, false);
    glowSprite(forge, 0xff8a3a, 2.6, 0, 1.9, -2.8, 0.55);

    // Banner poles with woven cloth banners (generated weave, trim border and emblem in the continent colours).
    const bannerCloth = bannerMaterial(H, 'town_banner_' + c.id, c.id === 0 ? 0x1e3a6a : c.ground.mid, 0xd8b45a, c.id === 0 ? 0x1e3a6a : c.ground.mid, 0.08, c.id);
    for (const [px, pz] of [[-20, -10], [20, -10], [-22, 18], [22, 18]] as [number, number][]) {
      cyl(g, beamM, 0.16, 0.2, 9, px, 5.1, pz, 6);
      box(g, bannerCloth, 0.8, 1.5, 2.6, px, 6.9, pz + 1.2);
      box(g, goldM, 1.1, 0.2, 2.9, px, 8.0, pz + 1.2);
      glowSprite(g, glowCol, 1.6, px, 9.4, pz + 1.2, 0.4);
    }

    // Merged props: crates, barrels and fences in matching weathered wood (one draw call).
    const props = new THREE.Mesh(woodPropGeo(TOWN_FLOOR_Y), propWoodM); props.castShadow = true; props.receiveShadow = true; g.add(props);

    // Town NPCs with markers.
    const defs: { type: NpcInfo['type']; title: string; name: string; x: number; z: number; color: number }[] = [
      { type: 'job', title: 'Job Master', name: t.capital ? 'Jarl Hallvard' : 'Warden Sigrun', x: 0, z: -9, color: 0xffd24a },
      { type: 'forge', title: 'Forge Master', name: 'Smith Brokk', x: -12, z: 7.5, color: 0xff8a3a },
      { type: 'bank', title: 'Banker', name: 'Keeper Yrsa', x: 10, z: 8, color: 0x9ad8ff },
      { type: 'shop', title: 'Merchant', name: 'Trader Orin', x: -6.5, z: 13, color: 0x9cff8a },
      { type: 'healer', title: 'Healer', name: 'Mender Astrild', x: 6.5, z: -13, color: 0x9cffb0 },
      { type: 'guild', title: 'Guildhouse Steward', name: 'Steward Eir', x: 17, z: -4, color: 0xc8a8ff },
      { type: 'quest', title: 'Quest Giver', name: 'Saga Keeper Inga', x: -10, z: -15, color: 0xffe08a },
      { type: 'mailbox', title: 'Postmaster', name: 'Courier Vifil', x: 13, z: -11, color: 0x9ae8f0 },
      { type: 'daily', title: 'Daily Quest Herald', name: 'Herald Dagmar', x: -15, z: 0, color: 0xffc86a },
      { type: 'holiday', title: 'Holiday Handler', name: 'Festival Keeper Sol', x: 15, z: 1, color: 0xff8ac8 }
    ];
    for (let i = 0; i < defs.length; i++) {
      const d = defs[i];
      const ng = new THREE.Group(); ng.position.set(d.x, 0.62, d.z); g.add(ng);
      ng.userData.decor = true;
      ng.rotation.y = Math.atan2(-d.x, -d.z);
      // Real human figure (skinned skeleton, role outfit, face, held prop) plus a small glow marker above the head.
      const rig = addNpcFigure(ng, { type: d.type, name: d.name, color: d.color, detail: this.quality === 'low' ? 'low' : 'high' });
      this.npcs.push({ id: `${t.id}_${d.type}`, name: joinTitleName(d.title, d.name), type: d.type, x: t.x + d.x, y: t.y + 0.62, z: t.z + d.z, townId: t.id, group: ng, rig });
    }
    // Owned guildhouse door.
    if (this.ownedTownId === t.id) {
      const gh = new THREE.Group(); gh.position.set(-25, TOWN_FLOOR_Y - 0.2, -3); gh.rotation.y = 1.2; g.add(gh);
      box(gh, wallM, 11, 6, 8, 0, 3.2, 0); box(gh, roofM, 12, 2.2, 9, 0, 7.2, 0); box(gh, beamM, 2.2, 3.4, 0.3, 0, 1.9, 4.05); box(gh, goldM, 11.4, 0.5, 8.4, 0, 6.25, 0);
      for (const sx of [-1, 1]) addLantern(gh, H, sx * 2.4, 3.4, 4.45, 0.95, glowHex);
    }
    g.add(buildSafeZoneRing(t));
    g.add(buildTownWilds(t));
  }

  // ---------------- Dungeon portals ----------------
  private buildPortals(c: ContinentDef): void {
    this.disposeGroup(this.portalGroup);
    this.portals = [];
    const colors = [0x6ad8ff, 0xb07aff, 0xffd75a];
    for (const d of this.content.dungeonsByContinent[c.id]) {
      const y = this.groundAt(d.pos.x, d.pos.z);
      const g = new THREE.Group(); g.position.set(d.pos.x, y, d.pos.z);
      const stone = mat('portal_stone', 0x555e6a, 0.7, 0.2);
      const col = colors[d.tier];
      const frame = mat('portal_frame_' + d.tier, col, 0.3, 0.5, col, 1.4);
      box(g, stone, 2.0, 6.4, 2.0, -3.1, 3.2, 0); box(g, stone, 2.0, 6.4, 2.0, 3.1, 3.2, 0);
      box(g, stone, 8.6, 1.2, 2.2, 0, 6.6, 0); box(g, frame, 6.2, 0.55, 2.3, 0, 6.1, 0);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(2.5, 0.24, 10, 36), frame); ring.position.set(0, 3.1, 0); g.add(ring);
      const disc = new THREE.Mesh(new THREE.CircleGeometry(2.25, 32), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.42, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
      disc.position.set(0, 3.1, 0.02); g.add(disc);
      glowSprite(g, col, 13, 0, 3.4, 0.6, 0.7);
      box(g, stone, 7.2, 0.7, 5.2, 0, 0.35, 0);
      this.portalGroup.add(g);
      this.portals.push({ id: d.id, name: d.name, x: d.pos.x, y, z: d.pos.z, tier: d.tier, def: d });
    }
  }

  // ---------------- Terrain streaming ----------------
  private clearChunks(): void {
    for (const [, c] of this.chunks) { this.chunkRoot.remove(c.mesh); c.mesh.geometry.dispose(); }
    this.chunks.clear();
    this.pending.clear();
    this.queue.length = 0;
    this.lastChunkKey = '';
  }

  private requestChunk(key: string, gen: number, cx: number, cz: number, seg: number, dist: number, x0: number, z0: number): void {
    this.pending.set(key, { cx, cz });
    this.queue.push({ key, gen, x0, z0, size: CHUNK, seg, cx, cz, dist });
  }

  private pumpQueue(): void {
    if (this.queue.length === 0) return;
    // Fallback: no workers available — build synchronously (still tiny first sector count).
    if (this.workers.length === 0) {
      const req = this.queue.shift()!;
      const n = req.seg + 1; const step = req.size / req.seg;
      const pos = new Float32Array(n * n * 3), col = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2), splats = new Float32Array(n * n * 4), zones = new Float32Array(n * n * 4);
      const rgb: [number, number, number] = [0, 0, 0], t1: [number, number, number] = [0, 0, 0], t2: [number, number, number] = [0, 0, 0];
      const cont = clamp(continentAt(req.x0 + req.size / 2, req.z0 + req.size / 2), 0, 8);
      const cCentre = continentCenter(cont);
      const skipSnow = cont === 3 || cont === 5 || cont === 7;
      const snowF = skipSnow ? 0 : cont === 4 ? 1 : cont === 0 ? 0.6 : 0;
      for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) {
        const wx = req.x0 + ix * step, wz = req.z0 + iz * step; const vi = iz * n + ix; const h = worldHeight(wx, wz);
        pos[vi * 3] = ix * step; pos[vi * 3 + 1] = h; pos[vi * 3 + 2] = iz * step;
        hexToLinear(0, t1); void t1; void t2;
        col[vi * 3] = 0.25; col[vi * 3 + 1] = 0.3; col[vi * 3 + 2] = 0.25;
        uv[vi * 2] = wx / 26; uv[vi * 2 + 1] = wz / 26;
        splats[vi * 4] = (skipSnow ? 1 : 1 - snowF); splats[vi * 4 + 1] = 0; splats[vi * 4 + 2] = 0; splats[vi * 4 + 3] = snowF;
        const lf = landFieldAt(wx, wz);
        if (lf < 0) { zones[vi * 4] = 0; zones[vi * 4 + 1] = 0; zones[vi * 4 + 2] = 0; zones[vi * 4 + 3] = 1; }
        else {
          const bl = subBiomeBlendAt(cont, wx - cCentre.x, wz - cCentre.z);
          const shore = smoothstep(0, 28, lf);
          zones[vi * 4] = bl.wa * shore; zones[vi * 4 + 1] = bl.wb * shore; zones[vi * 4 + 2] = bl.a; zones[vi * 4 + 3] = bl.b;
        }
      }
      const idx = new Uint32Array(req.seg * req.seg * 6); let k = 0;
      for (let iz = 0; iz < req.seg; iz++) for (let ix = 0; ix < req.seg; ix++) { const a = iz * n + ix, b = a + 1, c = a + n, d = c + 1; idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d; }
      this.onChunk({ key: req.key, gen: req.gen, x0: req.x0, z0: req.z0, positions: pos, colors: col, uvs: uv, splats, zones, indices: idx });
      return;
    }
    for (let i = 0; i < this.workers.length; i++) {
      if (!this.workerBusy[i] && this.queue.length > 0) {
        const req = this.queue.shift()!;
        this.workerBusy[i] = true;
        this.workers[i].postMessage({ key: req.key, gen: req.gen, x0: req.x0, z0: req.z0, size: req.size, seg: req.seg, cont: clamp(continentAt(req.x0 + req.size / 2, req.z0 + req.size / 2), 0, 8) });
      }
    }
  }

  private onChunk(data: { key: string; gen: number; x0: number; z0: number; positions: Float32Array; colors: Float32Array; uvs: Float32Array; splats?: Float32Array; zones?: Float32Array; indices: Uint32Array }): void {
    // Mark the least busy worker free (messages arrive in order per worker; a simple free flag is enough).
    for (let i = 0; i < this.workerBusy.length; i++) if (this.workerBusy[i]) { this.workerBusy[i] = false; break; }
    const p = this.pending.get(data.key);
    if (data.gen !== this.generation || !p) { this.pumpQueue(); return; }
    this.pending.delete(data.key);
    // Skip chunks that fell out of range while building.
    const preset = QUALITY_PRESETS[this.quality];
    const pcx = Math.floor(this.camera.position.x / CHUNK), pcz = Math.floor(this.camera.position.z / CHUNK);
    if (Math.max(Math.abs(p.cx - pcx), Math.abs(p.cz - pcz)) > preset.viewChunks + 1) { this.pumpQueue(); return; }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(data.colors, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(data.uvs, 2));
    let splats = data.splats;
    if (!splats) {
      splats = new Float32Array((data.positions.length / 3) * 4);
      for (let i = 0; i < splats.length; i += 4) splats[i] = 1;
    }
    geo.setAttribute('aSplat', new THREE.BufferAttribute(splats, 4));
    let zones = data.zones;
    if (!zones) {
      const verts = data.positions.length / 3;
      zones = new Float32Array(verts * 4);
      for (let i = 0; i < verts; i++) { zones[i * 4] = 1; zones[i * 4 + 1] = 0; zones[i * 4 + 2] = 0; zones[i * 4 + 3] = 1; }
    }
    geo.setAttribute('aZone', new THREE.BufferAttribute(zones, 4));
    geo.setIndex(new THREE.BufferAttribute(data.indices, 1));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, this.terrainMat);
    mesh.position.set(data.x0, 0, data.z0);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    this.chunkRoot.add(mesh);
    const gridN = Math.round(Math.sqrt(data.positions.length / 3));
    this.chunks.set(data.key, { mesh, cx: p.cx, cz: p.cz, seg: Math.max(1, gridN - 1) });
    this.pumpQueue();
  }

  private updateTerrain(px: number, pz: number): void {
    const preset = QUALITY_PRESETS[this.quality];
    const R = preset.viewChunks;
    const pcx = Math.floor(px / CHUNK), pcz = Math.floor(pz / CHUNK);
    const ckey = `${this.continentId}_${pcx}_${pcz}_${R}`;
    if (ckey !== this.lastChunkKey) {
      this.lastChunkKey = ckey;
      const gen = this.generation;
      // Evict far chunks.
      for (const [key, entry] of this.chunks) {
        if (Math.max(Math.abs(entry.cx - pcx), Math.abs(entry.cz - pcz)) > R + 1) {
          this.chunkRoot.remove(entry.mesh); entry.mesh.geometry.dispose(); this.chunks.delete(key);
        }
      }
      // Queue missing chunks sorted by distance.
      const want: ChunkReq[] = [];
      for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
        const cx = pcx + dx, cz = pcz + dz;
        const key = `${cx}_${cz}`;
        if (this.chunks.has(key) || this.pending.has(key)) continue;
        const dist = Math.max(Math.abs(dx), Math.abs(dz));
        // One grid per quality tier for every chunk: adjacent chunks share edge vertices exactly (no seam or step).
        const seg = terrainSegFor(this.quality);
        want.push({ key, gen, x0: cx * CHUNK, z0: cz * CHUNK, size: CHUNK, seg, cx, cz, dist });
        this.pending.set(key, { cx, cz });
      }
      want.sort((a, b) => a.dist - b.dist);
      // Drop stale queued requests, then append the new nearest ones first.
      this.queue.length = 0;
      this.queue.push(...want);
    }
    this.pumpQueue();
    if (!this.ready) {
      let near = 0;
      for (const [, c] of this.chunks) if (Math.abs(c.cx - pcx) <= 1 && Math.abs(c.cz - pcz) <= 1) near++;
      if (near >= Math.min(9, (2 * R + 1) * (2 * R + 1))) this.ready = true;
    }
  }

  // ---------------- Instanced scenery ----------------
  private rebuildScenery(px: number, pz: number): void {
    const c = CONTINENTS[Math.max(0, this.continentId)];
    const preset = QUALITY_PRESETS[this.quality];
    const R = preset.sceneryRadius;
    const CELL = 100;
    const ccx = Math.floor(px / CELL), ccz = Math.floor(pz / CELL);
    const key = `${c.id}_${ccx}_${ccz}_${R}`;
    if (key === this.sceneryKey) return;
    this.sceneryKey = key;
    let nTrunk = 0, nCone = 0, nRound = 0, nRock = 0, nSnow = 0, nGrass = 0;
    const maxTrunk = MAX_TREES + 300;
    const cold = c.id === 0 || c.id === 4;
    const desert = c.id === 3 || c.id === 7;
    const groundLow = new THREE.Color(c.ground.low), groundMid = new THREE.Color(c.ground.mid), groundHigh = new THREE.Color(c.ground.high);
    const groundRock = new THREE.Color(c.ground.rock), accent = new THREE.Color(c.ground.accent);
    const seed = c.seed;
    const treeKind = c.tree;
    // Props stand on the drawn terrain triangles (the same lattice the terrain worker builds), not on the analytic
    // height between grid points, so they never float above or sink below the visible ground.
    const seg = terrainSegFor(this.quality);
    const landY = (x: number, z: number): number => terrainSurfaceY(x, z, seg);
    // Low tier scatters fewer trees, rocks and grass tufts (same radius, lighter density).
    const lowScatter = this.quality === 'low';
    const treeCount = Math.round((2 + c.treeDensity * 5) * (lowScatter ? 0.72 : 1));
    const grassCount = Math.round(c.grassDensity * 26 * (lowScatter ? 0.55 : 1));
    const rockCount = Math.round((1 + c.rockDensity * 3) * (lowScatter ? 0.5 : 1));

    const nearTown = (x: number, z: number): boolean => {
      for (let i = 0; i < TOWN_FLATS.length; i++) { const t = TOWN_FLATS[i]; const dx = x - t.x, dz = z - t.z; if (dx * dx + dz * dz < 90 * 90) return true; }
      return false;
    };

    for (let dz = -R; dz <= R; dz++) {
      for (let dx = -R; dx <= R; dx++) {
        const cx = ccx + dx, cz = ccz + dz;
        const ox = cx * CELL, oz = cz * CELL;
        // Trees.
        for (let i = 0; i < treeCount; i++) {
          const h1 = hash2(cx * 7 + i, cz * 13 + i * 3, seed + 21), h2 = hash2(cx * 11 + i * 5, cz * 5 + i, seed + 22), h3 = hash2(cx + i * 17, cz + i * 23, seed + 23);
          const tx = ox + h1 * CELL, tz = oz + h2 * CELL;
          if (inTownTreeClear(tx, tz)) continue; // no tree inside a citadel or on the ground around its walls
          if (landFieldAt(tx, tz) < 25) continue; // keep the shore and the sea free of trees
          const tsub = subBiomeAt(tx, tz);
          if (h3 > Math.min(1, tsub.tree)) continue; // sub-biome tree density
          const th = landY(tx, tz);
          if (th < 2.5 || th > c.baseHeight + c.hillAmp * 0.9 + c.ridgeAmp * 0.5) continue;
          if (slopeAt(tx, tz) > 0.6) continue;
          if (nCone + nRound + nTrunk > MAX_TREES * 2) break;
          const isCone = treeKind === 'conifer' || treeKind === 'crystal';
          const isDead = treeKind === 'dead';
          const isRound = !isCone && !isDead;
          // Trunk.
          if (nTrunk < maxTrunk) {
            const h = isCone ? 4.5 + h3 * 4 : isDead ? 4 + h3 * 5 : 3 + h3 * 2.6;
            _dummy.position.set(tx, th - 0.2, tz); _dummy.rotation.set(0, h1 * 6.28, 0); _dummy.scale.set(isDead ? 0.38 : 0.42, h, isDead ? 0.38 : 0.42); _dummy.updateMatrix();
            this.trunkMesh.setMatrixAt(nTrunk, _dummy.matrix);
            _col.copy(groundLow).lerp(groundRock, 0.35).multiplyScalar(0.7 + h3 * 0.3);
            this.trunkMesh.setColorAt(nTrunk, _col); nTrunk++;
          }
          const snowy = cold && treeKind !== 'crystal';
          if (isCone && nCone < MAX_TREES) {
            const s = (treeKind === 'crystal' ? 1.15 : 1.55) + h3 * 0.6;
            const ch2 = 5.6 + h3 * 3.2;
            _dummy.position.set(tx, th + 1.2 + h3 * 0.9, tz); _dummy.rotation.set(0, h2 * 6.28, 0.03); _dummy.scale.set(s * 1.75, ch2, s * 1.75); _dummy.updateMatrix();
            this.coneMesh.setMatrixAt(nCone, _dummy.matrix);
            if (treeKind === 'crystal') _col.copy(accent).lerp(new THREE.Color(0xb46aff), 0.45).multiplyScalar(0.8 + h1 * 0.35);
            else _col.copy(groundLow).lerp(groundMid, 0.55).lerp(_subCol.setHex(tsub.ground.mid), 0.3).multiplyScalar(0.72 + h1 * 0.36);
            this.coneMesh.setColorAt(nCone, _col); nCone++;
            if (snowy && nSnow < MAX_TREES) {
              // Snow cap shares the canopy transform so it sways with the branches.
              this.snowMesh.setMatrixAt(nSnow, _dummy.matrix);
              _col.setRGB(0.86 + h1 * 0.1, 0.9 + h1 * 0.08, 0.96).multiplyScalar(0.82 + h3 * 0.16);
              this.snowMesh.setColorAt(nSnow, _col); nSnow++;
            }
          } else if (isRound && nRound < MAX_TREES + 300) {
            const flat = treeKind === 'acacia' || treeKind === 'palm';
            _dummy.position.set(tx, th + (flat ? 3.0 + h3 * 1.6 : 3.4 + h3 * 2.0), tz); _dummy.rotation.set(h1, h2 * 6.28, h3 * 0.5); _dummy.scale.set(flat ? 3.3 : 2.6 + h3 * 1.0, flat ? 1.35 : 2.7 + h1 * 0.9, flat ? 3.3 : 2.6 + h3 * 1.0); _dummy.updateMatrix();
            this.roundMesh.setMatrixAt(nRound, _dummy.matrix);
            _col.copy(groundMid).lerp(groundHigh, 0.3).lerp(_subCol.setHex(tsub.ground.high), 0.3).multiplyScalar(0.72 + h2 * 0.35);
            this.roundMesh.setColorAt(nRound, _col); nRound++;
          }
        }
        // Rocks.
        for (let i = 0; i < rockCount; i++) {
          if (nRock >= MAX_ROCKS) break;
          const h1 = hash2(cx * 19 + i * 3, cz * 7 + i, seed + 51), h2 = hash2(cx * 3 + i * 11, cz * 17 + i * 5, seed + 52), h3 = hash2(cx + i * 29, cz + i * 31, seed + 53);
          const rx = ox + h1 * CELL, rz = oz + h2 * CELL;
          if (nearTown(rx, rz)) continue;
          const rlf = landFieldAt(rx, rz); if (rlf < 8) continue;
          const rsub = subBiomeAt(rx, rz);
          const rh = landY(rx, rz); if (rh < 1.2) continue;
          const s = h3 < 0.32 ? 0.16 + h3 * 0.9 : 0.55 + (h3 - 0.32) * 2.6;
          _dummy.position.set(rx, rh + s * 0.2, rz); _dummy.rotation.set(h1 * 3, h2 * 6.28, h3 * 2); _dummy.scale.set(s * (0.8 + h1 * 0.5), s * (0.55 + h2 * 0.5), s * (0.85 + h3 * 0.3)); _dummy.updateMatrix();
          this.rockMesh.setMatrixAt(nRock, _dummy.matrix);
          _col.copy(groundRock).lerp(groundHigh, h2 * 0.35).lerp(_subCol.setHex(rsub.ground.rock), 0.45).multiplyScalar(0.85 + h3 * 0.25);
          this.rockMesh.setColorAt(nRock, _col); nRock++;
        }
        // Grass tufts (skip for high quality ultra? keep, instanced).
        if (grassCount > 0) {
          for (let i = 0; i < grassCount; i++) {
            if (nGrass >= MAX_GRASS) break;
            const h1 = hash2(cx * 23 + i, cz * 29 + i * 7, seed + 71), h2 = hash2(cx * 31 + i * 3, cz * 13 + i, seed + 72), h3 = hash2(cx + i * 37, cz + i * 41, seed + 73);
            const gx = ox + h1 * CELL, gz = oz + h2 * CELL;
            if (nearTown(gx, gz)) continue;
            if (landFieldAt(gx, gz) < 10) continue;
            const gsub = subBiomeAt(gx, gz);
            const gh = landY(gx, gz); if (gh < 2) continue;
            const tall = gsub.prop === 'reed' || gsub.prop === 'tallgrass' || gsub.prop === 'windgrass' || gsub.prop === 'dunegrass' || gsub.prop === 'palmgrass';
            const s = (0.7 + h3 * 1.3) * (tall ? 1.55 : 1);
            if (cold && gsub.splat[3] > 0.4) {
              // Cold snow sub-biomes: low snow drift patches instead of grass tufts.
              _dummy.position.set(gx, gh, gz); _dummy.rotation.set(0, h1 * 6.28, 0); _dummy.scale.set(s * 6.5, s * 0.34, s * 5.2); _dummy.updateMatrix();
              this.grassMesh.setMatrixAt(nGrass, _dummy.matrix);
              _col.setRGB(0.88, 0.92, 0.98).multiplyScalar(0.82 + h2 * 0.14);
            } else {
              _dummy.position.set(gx, gh, gz); _dummy.rotation.set(0, h1 * 6.28, 0); _dummy.scale.set(s * 1.5, s, s * 1.5); _dummy.updateMatrix();
              this.grassMesh.setMatrixAt(nGrass, _dummy.matrix);
              _col.copy(accent).lerp(groundMid, 0.55 - c.grassDensity * 0.2).lerp(_subCol.setHex(gsub.ground.accent), 0.4).multiplyScalar(0.75 + h2 * 0.3);
              if (desert) _col.lerp(groundHigh, 0.4);
            }
            this.grassMesh.setColorAt(nGrass, _col); nGrass++;
          }
        }
        // Small sub-biome props: a few cheap instances per cell drawn with the existing instanced meshes.
        for (let i = 0; i < 4; i++) {
          const p1 = hash2(cx * 37 + i * 5, cz * 41 + i, seed + 91), p2 = hash2(cx * 43 + i, cz * 47 + i * 3, seed + 92), p3 = hash2(cx + i * 53, cz + i * 59, seed + 93);
          const px2 = ox + p1 * CELL, pz2 = oz + p2 * CELL;
          if (inTownTreeClear(px2, pz2) || nearTown(px2, pz2)) continue;
          if (landFieldAt(px2, pz2) < 14) continue;
          const psub = subBiomeAt(px2, pz2);
          if (p3 > psub.propDensity * (lowScatter ? 0.6 : 0.85)) continue;
          const ph = landY(px2, pz2); if (ph < 2) continue;
          if (slopeAt(px2, pz2) > 0.55) continue;
          const prop = psub.prop;
          const grassProp = prop === 'reed' || prop === 'tallgrass' || prop === 'windgrass' || prop === 'dunegrass' || prop === 'palmgrass' || prop === 'flower' || prop === 'lilypad' || prop === 'snowdrift';
          if (grassProp) {
            if (nGrass >= MAX_GRASS) continue;
            const s = 0.9 + p3 * 1.1;
            _dummy.position.set(px2, ph, pz2); _dummy.rotation.set(0, p1 * 6.28, 0);
            _dummy.scale.set(s * (prop === 'snowdrift' ? 5.5 : 1.7), s * (prop === 'snowdrift' ? 0.3 : 1.65), s * (prop === 'snowdrift' ? 4.5 : 1.7)); _dummy.updateMatrix();
            this.grassMesh.setMatrixAt(nGrass, _dummy.matrix);
            _col.setHex(psub.ground.accent).lerp(groundMid, 0.3).multiplyScalar(0.8 + p1 * 0.3);
            this.grassMesh.setColorAt(nGrass, _col); nGrass++;
          } else if (prop === 'crystal' || prop === 'starshard' || prop === 'spire' || prop === 'ice') {
            if (nCone >= MAX_TREES) continue;
            const s = 0.35 + p3 * 0.5;
            // The shared cone geometry starts at y = 0.05 (of its unit height): put its base on the ground, not in the air.
            _dummy.position.set(px2, ph - s * 0.25, pz2); _dummy.rotation.set(0, p1 * 6.28, 0.08); _dummy.scale.set(s * 1.5, s * 4.2, s * 1.5); _dummy.updateMatrix();
            this.coneMesh.setMatrixAt(nCone, _dummy.matrix);
            _col.setHex(psub.ground.accent).lerp(_subCol.setHex(0xffffff), 0.25).multiplyScalar(0.8 + p2 * 0.3);
            this.coneMesh.setColorAt(nCone, _col); nCone++;
          } else if (prop === 'mushroom' || prop === 'root' || prop === 'deadwood' || prop === 'driftwood' || prop === 'pinecone' || prop === 'ruinstone') {
            if (nRound >= MAX_TREES + 300) continue;
            const s = 0.14 + p3 * 0.26;
            _dummy.position.set(px2, ph + s * 0.7, pz2); _dummy.rotation.set(p1, p2 * 6.28, p3 * 0.5); _dummy.scale.set(s * 2.2, s * (prop === 'mushroom' ? 1.4 : 1.8), s * 2.2); _dummy.updateMatrix();
            this.roundMesh.setMatrixAt(nRound, _dummy.matrix);
            _col.setHex(prop === 'mushroom' ? psub.ground.accent : psub.ground.rock).lerp(groundRock, 0.35).multiplyScalar(0.8 + p1 * 0.3);
            this.roundMesh.setColorAt(nRound, _col); nRound++;
          } else {
            if (nRock >= MAX_ROCKS) continue;
            const s = 0.5 + p3 * 1.3;
            _dummy.position.set(px2, ph + s * 0.2, pz2); _dummy.rotation.set(p1 * 3, p2 * 6.28, p3 * 2); _dummy.scale.set(s * (0.9 + p1 * 0.5), s * (0.6 + p2 * 0.5), s * (0.9 + p3 * 0.3)); _dummy.updateMatrix();
            this.rockMesh.setMatrixAt(nRock, _dummy.matrix);
            _col.setHex(prop === 'lava' || prop === 'emberrock' ? psub.ground.accent : psub.ground.rock).lerp(groundHigh, p2 * 0.3).multiplyScalar(0.85 + p3 * 0.25);
            this.rockMesh.setColorAt(nRock, _col); nRock++;
          }
        }
        // Sub-biome landmark touch (for example steam vents in Hot-Spring Hollow, ice shards in Frozen River Bank,
        // glowing mushrooms in Deep Canopy). Drawn with the existing instanced meshes: no new draw calls.
        for (let i = 0; i < 2; i++) {
          const q1 = hash2(cx * 61 + i * 7, cz * 67 + i, seed + 131), q2 = hash2(cx * 71 + i, cz * 73 + i * 5, seed + 132), q3 = hash2(cx + i * 79, cz + i * 83, seed + 133);
          const lx = ox + q1 * CELL, lz = oz + q2 * CELL;
          if (inTownTreeClear(lx, lz) || nearTown(lx, lz)) continue;
          if (landFieldAt(lx, lz) < 12) continue;
          const tlook = subBiomeLookOf(subBiomeAt(lx, lz));
          const touch = tlook.landmark;
          if (!touch || q3 > touch.density * 2.2 * (lowScatter ? 0.6 : 1)) continue;
          const ly = landY(lx, lz); if (ly < 2) continue;
          if (slopeAt(lx, lz) > 0.6) continue;
          const ts = touch.scale * (0.75 + q3 * 0.6);
          const kind = touch.kind;
          if (kind === 'iceShard' || kind === 'crystalSpire' || kind === 'starShard' || kind === 'emberCrack' || kind === 'lavaVent') {
            if (nCone >= MAX_TREES) continue;
            _dummy.position.set(lx, ly - ts * 0.1, lz); _dummy.rotation.set(0, q1 * 6.28, 0.05); _dummy.scale.set(ts * 0.85, ts * 3.1, ts * 0.85); _dummy.updateMatrix();
            this.coneMesh.setMatrixAt(nCone, _dummy.matrix);
            _col.setHex(touch.color).multiplyScalar(0.95 + q2 * 0.35);
            this.coneMesh.setColorAt(nCone, _col); nCone++;
            if (kind === 'lavaVent' && nRock < MAX_ROCKS) {
              _dummy.position.set(lx, ly + ts * 0.12, lz); _dummy.rotation.set(0, q2 * 6.28, 0); _dummy.scale.set(ts * 1.7, ts * 0.5, ts * 1.7); _dummy.updateMatrix();
              this.rockMesh.setMatrixAt(nRock, _dummy.matrix); _col.setHex(touch.color).multiplyScalar(0.35); this.rockMesh.setColorAt(nRock, _col); nRock++;
            }
          } else if (kind === 'steamVent') {
            if (nRock < MAX_ROCKS) {
              _dummy.position.set(lx, ly + ts * 0.18, lz); _dummy.rotation.set(q1 * 3, q2 * 6.28, q3 * 2); _dummy.scale.set(ts * 1.9, ts * 0.75, ts * 1.9); _dummy.updateMatrix();
              this.rockMesh.setMatrixAt(nRock, _dummy.matrix); _col.setHex(0x6a6658).lerp(_subCol.setHex(touch.color), 0.35); this.rockMesh.setColorAt(nRock, _col); nRock++;
            }
            if (nCone < MAX_TREES) {
              _dummy.position.set(lx, ly - ts * 0.05, lz); _dummy.rotation.set(0, q1 * 6.28, 0); _dummy.scale.set(ts * 0.5, ts * 1.5, ts * 0.5); _dummy.updateMatrix();
              this.coneMesh.setMatrixAt(nCone, _dummy.matrix); _col.setHex(touch.color).multiplyScalar(1.15); this.coneMesh.setColorAt(nCone, _col); nCone++;
            }
          } else if (kind === 'glowCap' || kind === 'mushroomRing') {
            if (nRound >= MAX_TREES + 300) continue;
            _dummy.position.set(lx, ly + ts * 0.35, lz); _dummy.rotation.set(0, q1 * 6.28, 0); _dummy.scale.set(ts * 0.75, ts * 0.5, ts * 0.75); _dummy.updateMatrix();
            this.roundMesh.setMatrixAt(nRound, _dummy.matrix); _col.setHex(touch.color).multiplyScalar(1.2 + q2 * 0.3); this.roundMesh.setColorAt(nRound, _col); nRound++;
          } else if (kind === 'lilyCluster' || kind === 'reeds' || kind === 'duneGrass' || kind === 'palmShoot') {
            if (nGrass >= MAX_GRASS) continue;
            const flat = kind === 'lilyCluster';
            _dummy.position.set(lx, ly, lz); _dummy.rotation.set(0, q1 * 6.28, 0); _dummy.scale.set(ts * (flat ? 2.2 : 1.5), ts * (flat ? 0.12 : 1.3), ts * (flat ? 2.2 : 1.5)); _dummy.updateMatrix();
            this.grassMesh.setMatrixAt(nGrass, _dummy.matrix); _col.setHex(touch.color).multiplyScalar(0.85 + q2 * 0.3); this.grassMesh.setColorAt(nGrass, _col); nGrass++;
          } else if (kind === 'rootArch' || kind === 'driftwood') {
            if (nRound >= MAX_TREES + 300) continue;
            _dummy.position.set(lx, ly + ts * 0.55, lz); _dummy.rotation.set(0, q1 * 6.28, 0.12); _dummy.scale.set(ts * 0.55, ts * 0.9, ts * 2.2); _dummy.updateMatrix();
            this.roundMesh.setMatrixAt(nRound, _dummy.matrix); _col.setHex(touch.color).multiplyScalar(0.8 + q2 * 0.3); this.roundMesh.setColorAt(nRound, _col); nRound++;
          } else if (nRock < MAX_ROCKS) {
            // standingStone, basaltPillar, graveMarker, mossStone, snowMound: a sculpted rock cluster.
            const flat = kind === 'snowMound';
            _dummy.position.set(lx, ly + ts * (flat ? 0.08 : 0.35), lz); _dummy.rotation.set(q1 * 2, q2 * 6.28, 0); _dummy.scale.set(ts * (flat ? 1.9 : 0.7), ts * (flat ? 0.32 : 1.5), ts * (flat ? 1.6 : 0.8)); _dummy.updateMatrix();
            this.rockMesh.setMatrixAt(nRock, _dummy.matrix); _col.setHex(touch.color).multiplyScalar(0.85 + q2 * 0.3); this.rockMesh.setColorAt(nRock, _col); nRock++;
          }
        }
      }
    }
    this.trunkMesh.count = nTrunk; this.trunkMesh.instanceMatrix.needsUpdate = true; if (this.trunkMesh.instanceColor) this.trunkMesh.instanceColor.needsUpdate = true;
    this.coneMesh.count = nCone; this.coneMesh.instanceMatrix.needsUpdate = true; if (this.coneMesh.instanceColor) this.coneMesh.instanceColor.needsUpdate = true;
    this.roundMesh.count = nRound; this.roundMesh.instanceMatrix.needsUpdate = true; if (this.roundMesh.instanceColor) this.roundMesh.instanceColor.needsUpdate = true;
    this.rockMesh.count = nRock; this.rockMesh.instanceMatrix.needsUpdate = true; if (this.rockMesh.instanceColor) this.rockMesh.instanceColor.needsUpdate = true;
    this.snowMesh.count = nSnow; this.snowMesh.instanceMatrix.needsUpdate = true; if (this.snowMesh.instanceColor) this.snowMesh.instanceColor.needsUpdate = true;
    this.grassMesh.count = nGrass; this.grassMesh.instanceMatrix.needsUpdate = true; if (this.grassMesh.instanceColor) this.grassMesh.instanceColor.needsUpdate = true;
  }

  // ---------------- Per-frame update ----------------
  /** Advances the day-night clock used by the sky, lights, fog and lamps. */
  updateDayNight(dt: number, px: number, py: number, pz: number): void {
    this.dayClock = (this.dayClock + dt / this.dayLen) % 1;
    const ang = (this.dayClock - 0.25) * Math.PI * 2;
    const elev = Math.sin(ang);
    const sx = Math.cos(ang) * 0.88, sy = Math.max(-1, elev), sz = 0.34 + Math.cos(ang * 0.6) * 0.18;
    this.sunDir.set(sx, sy, sz).normalize();
    this.moonDir.set(-sx * 0.8, 0.55 - sy * 0.25, -sz).normalize();
    // 0 in full day, 1 in deep night, smooth crossing at sunrise and sunset.
    const night = clamp((0.1 - elev) / 0.28, 0, 1);
    this.night = night;
    (this.skyMat.uniforms.uNight.value as number) = night;
    this.skyMat.uniforms.uSunDir.value.copy(this.sunDir);
    this.skyMat.uniforms.uMoonDir.value.copy(this.moonDir);
    const lightDir = elev > -0.02 ? this.sunDir : this.moonDir;
    // Tight shadow cascade that follows the hero. Snap the centre to the shadow map texel grid (in the light's own
    // frame) so shadow edges do not crawl when the hero moves.
    const half = this.shadowHalf();
    const texel = (2 * half) / Math.max(256, this.sun.shadow.mapSize.x);
    this._lr.set(0, 1, 0).cross(lightDir);
    if (this._lr.lengthSq() < 1e-6) this._lr.set(1, 0, 0);
    this._lr.normalize();
    this._lu.crossVectors(lightDir, this._lr).normalize();
    const su = px * this._lr.x + py * this._lr.y + pz * this._lr.z;
    const sv = px * this._lu.x + py * this._lu.y + pz * this._lu.z;
    const du = Math.round(su / texel) * texel - su;
    const dv = Math.round(sv / texel) * texel - sv;
    this.sunTarget.position.set(px, py, pz).addScaledVector(this._lr, du).addScaledVector(this._lu, dv);
    this.sun.position.copy(this.sunTarget.position).addScaledVector(lightDir, SUN_DIST);
    // Low sun: warm gold light and haze at dawn and dusk; moon-blue at night.
    const lowSun = clamp(1 - Math.abs(elev) * 3.2, 0, 1);
    const morning = clamp((this.dayClock - 0.22) / 0.08, 0, 1) * clamp((0.5 - this.dayClock) / 0.1, 0, 1);
    this.sun.intensity = lerp(this.baseSunI, this.baseSunI * 0.16, night) * (1 + TOWN_SUN_BOOST * this.townLook);
    this.sun.color.copy(this.daySun).lerp(_cDuskSun, lowSun * (1 - night) * 0.8).lerp(_cMoon, night);
    this.hemi.color.copy(this.dayHorizon).lerp(_cDuskSun, lowSun * (1 - night) * 0.35).lerp(_cMoon, night * 0.5);
    this.hemi.intensity = lerp(this.baseAmbI * HEMI_SCALE, this.baseAmbI * HEMI_SCALE * 0.38, night) * (1 + TOWN_AMB_BOOST * this.townLook);
    // Sub-biome local light: sun tint, ambient strength and exposure blend gently as the hero enters a new region.
    this.sun.color.lerp(this.subSunTint, 0.26 * (1 - night));
    this.hemi.color.lerp(this.subFogTint, 0.14 * (1 - night));
    this.sun.intensity *= lerp(1, this.subExposure, 0.55);
    this.hemi.intensity *= lerp(1, this.subAmbient, 0.55);
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.copy(this.dayFog).lerp(_cDuskFog, lowSun * (1 - night) * 0.4).lerp(_cNightFog, night).lerp(this.subFogTint, 0.2 * (1 - night));
      this.scene.fog.density = this.baseFogDensity * (1 - TOWN_FOG_CUT * this.townLook) * (1 + night * 0.5 + morning * 0.38);
    }
    this.scene.environmentIntensity = lerp(ENV_DAY, 0.3, night) * (1 + TOWN_ENV_BOOST * this.townLook);
    if (this.waterMat) {
      (this.waterMat.uniforms.uFogColor.value as THREE.Color).copy(this.scene.fog instanceof THREE.FogExp2 ? (this.scene.fog.color as THREE.Color) : this.dayFog);
      (this.waterMat.uniforms.uFogDensity.value as number) = this.baseFogDensity * (1 + night * 0.35);
    }
    // Lit windows and lanterns glow from dusk to dawn.
    setWindowGlow(night);
    setBannerWind(this.timeU, this.windU);
    // Backdrop mountain layers follow the day-night light (cold moon blue at night, warm at dusk).
    for (let i = 0; i < this.backdrop.children.length; i++) {
      const bm = (this.backdrop.children[i] as THREE.Mesh).material as THREE.MeshBasicMaterial;
      if (!bm || !bm.color) continue;
      const w = lowSun * (1 - night) * 0.22;
      bm.color.setRGB(lerp(1, 0.16, night) + w * 0.2, lerp(1, 0.21, night), lerp(1, 0.38, night) - w * 0.05);
    }
    // Refresh the IBL when the sun has moved on or night falls, so metal reflections follow the sky.
    if (this.envSunDir.dot(this.sunDir) < 0.965 || Math.abs(this.envNight - night) > 0.3) this.buildEnvironment();
    // Water sky reflection and mist follow the same day-night blend.
    const skyHor = (this.skyMat.uniforms.uHorizon.value as THREE.Color).clone().lerp(NIGHT_HOR, night);
    const skyTop = (this.skyMat.uniforms.uTop.value as THREE.Color).clone().lerp(NIGHT_TOP, night);
    (this.waterMat.uniforms.uSky.value as THREE.Color).copy(skyHor);
    (this.waterMat.uniforms.uTop.value as THREE.Color).copy(skyTop);
    (this.waterMat.uniforms.uNight.value as number) = night;
    (this.waterMat.uniforms.uMoonDir.value as THREE.Vector3).copy(this.moonDir);
    if (this.mistMat) {
      (this.mistMat.uniforms.uColor.value as THREE.Color).copy(this.scene.fog instanceof THREE.FogExp2 ? (this.scene.fog.color as THREE.Color) : this.dayFog);
      (this.mistMat.uniforms.uSunColor.value as THREE.Color).copy(this.sun.color);
      (this.mistMat.uniforms.uSunTint.value as number) = clamp(0.25 + lowSun * 0.75, 0, 1) * (1 - night);
      const preset = QUALITY_PRESETS[this.quality];
      const fogBoost = preset.volumetricFog ? 1 : 0.55;
      (this.mistMat.uniforms.uOpacity.value as number) = clamp((0.06 + this.baseFogDensity * 38 + night * 0.1 + lowSun * 0.07 + morning * 0.06) * fogBoost, 0.04, 0.36);
    }
    // God rays: follow the sun, strongest in the low morning sun; off on low tier and at night.
    const presetG = QUALITY_PRESETS[this.quality];
    const rays = presetG.godRays && presetG.godRayCount > 0 && night < 0.6 && elev > 0.04;
    this.godRayGroup.visible = rays;
    if (rays) {
      const k = (1 - night) * (0.72 + 0.55 * lowSun + morning * 0.35);
      const count = presetG.godRayCount;
      for (let i = 0; i < this.godRayGroup.children.length; i++) {
        const s = this.godRayGroup.children[i] as THREE.Sprite;
        s.visible = i < count;
        if (!s.visible) continue;
        const off = i === 0 ? 0 : (i * 37 - 80);
        s.position.set(px + this.sunDir.x * 900 + off * 0.8, py + this.sunDir.y * 900 - 40 + (i % 2) * 60, pz + this.sunDir.z * 900 + off * 0.3);
        (s.material as THREE.SpriteMaterial).opacity = (i === 0 ? 0.2 : 0.065) * k;
        (s.material as THREE.SpriteMaterial).color.copy(this.sun.color);
      }
    }
    // Citadel window and gate shafts: morning sun streams down through the openings.
    if (this.shaftMesh && this.shaftMat) {
      const st = presetG.windowShafts ? (0.2 + 0.8 * morning) * clamp(elev * 5.0, 0, 1) * (1 - night) : 0;
      this.shaftStrength = st;
      this.shaftMat.uniforms.uStrength.value = st * 0.42;
      this.shaftMat.uniforms.uTime.value = this.time;
      this.shaftMat.uniforms.uColor.value.copy(this.sun.color);
      this.shaftMesh.visible = st > 0.01;
    }
    // Lamps and lit windows switch on at dusk; their halos swell a little at night.
    const lampsOn = night > 0.22;
    for (let i = 0; i < this.lamps.length; i++) {
      const l = this.lamps[i];
      l.visible = lampsOn && this.quality !== 'low';
      if (lampsOn) { const m = l.material as THREE.SpriteMaterial; m.opacity = 0.45 + 0.3 * night; }
    }
  }

  /**
   * Local sub-biome character: as the hero walks into another sub-biome the 4K material set, ground light, fog
   * thickness, weather type/tint and landmark touch shift (one lookup per 12 m; the per-frame part is a few colour
   * lerps and no allocations).
   */
  private updateSubBiome(px: number, pz: number): void {
    const key = `${Math.round(px / 12)}_${Math.round(pz / 12)}`;
    if (key !== this.subKey) {
      this.subKey = key;
      const sb = subBiomeAt(px, pz);
      const look = subBiomeLookOf(sb);
      // Active 4K material sets: the continent set plus the two nearest sub-biome sets (current and border neighbour).
      const cid = Math.max(0, this.continentId);
      const centre = continentCenter(cid);
      const blend = subBiomeBlendAt(cid, px - centre.x, pz - centre.z);
      const subChanged = this.subBiome?.id !== sb.id;
      const setsChanged = subChanged || this.subBlendA !== blend.a || this.subBlendB !== blend.b;
      this.subBiome = sb;
      this.subLook = look;
      this.subFog = look.localLight.fogDensity;
      this.subLight.setHex(look.localLight.sunTint);
      this.subSunTint.setHex(look.localLight.sunTint);
      this.subFogTint.setHex(look.localLight.fogTint);
      this.subAmbient = look.localLight.ambient;
      this.subExposure = look.localLight.exposure;
      this.subWeatherTint.setHex(look.weather.tint);
      this.subWeatherOpacity = look.weather.opacity;
      this.subBlendA = blend.a; this.subBlendB = blend.b;
      if (setsChanged) {
        const list = subBiomesForContinent(cid);
        this.subSetAId = list[blend.a].id; this.subSetBId = list[blend.b].id;
        this.applySubBiomeWeather(look);
        this.bindBiomeTextures();
        // Re-scatter scenery only on a real sub-biome change, so the landmark touch and tree mix show at once.
        if (subChanged) this.sceneryKey = '';
      }
    }
    if (this.weatherMat) {
      (this.weatherMat.uniforms.uColor.value as THREE.Color).copy(this.weatherBaseColor).lerp(this.subWeatherTint, 0.55);
      this.weatherMat.uniforms.uOpacity.value = this.weatherBaseOpacity * this.subWeatherOpacity;
    }
    if (this.scene.fog instanceof THREE.FogExp2) this.scene.fog.density *= this.subFog;
    this.hemi.groundColor.copy(this.baseGroundLow).lerp(this.subLight, 0.3);
  }

  /** Applies the sub-biome weather character (type, drift, size, blending) to the existing particle material. */
  private applySubBiomeWeather(look: SubBiomeLook): void {
    if (!this.weatherMat) return;
    const c = CONTINENTS[Math.max(0, this.continentId)];
    const w = look.weather;
    const type = w.type;
    const fall = type === 'rain' ? 10 : type === 'snow' ? 2.0 : type === 'ember' ? -0.9 : type === 'star' ? 0.4 : type === 'ash' ? 0.8 : type === 'spore' || type === 'pollen' || type === 'mist' ? 0.2 : 0.5;
    (this.weatherMat.uniforms.uDrift.value as THREE.Vector3).set(c.weather.dirX * w.speed, -fall * w.speed, c.weather.dirZ * w.speed);
    this.weatherMat.uniforms.uSize.value = Math.max(1.1, c.weather.size * 0.62 * (type === 'snow' ? 1.1 : type === 'rain' ? 0.72 : type === 'mist' ? 1.3 : 1));
    this.weatherBaseOpacity = type === 'rain' ? 0.5 : type === 'dust' || type === 'sand' || type === 'ash' ? 0.3 : 0.6;
    const normalBlend = type === 'rain' || type === 'dust' || type === 'sand' || type === 'ash';
    const blending = normalBlend ? THREE.NormalBlending : THREE.AdditiveBlending;
    if (this.weatherMat.blending !== blending) { this.weatherMat.blending = blending; this.weatherMat.needsUpdate = true; }
  }

  /** True when (x, z) is inside a capital's curtain walls. */
  private inCitadelSquare(x: number, z: number): boolean {
    for (let i = 0; i < TOWN_FLATS.length; i++) {
      const t = TOWN_FLATS[i]; if (!t.capital) continue;
      if (Math.abs(x - t.x) <= CITADEL_SPEC.half && Math.abs(z - t.z) <= CITADEL_SPEC.half) return true;
    }
    return false;
  }

  /** True when (x, z) is within `radius` of a capital centre (streams the 4K town maps in before the gate). */
  private nearCapital(x: number, z: number, radius: number): boolean {
    for (let i = 0; i < TOWN_FLATS.length; i++) {
      const t = TOWN_FLATS[i]; if (!t.capital) continue;
      const dx = x - t.x, dz = z - t.z;
      if (dx * dx + dz * dz < radius * radius) return true;
    }
    return false;
  }

  private updateTownLook(dt: number, px: number, pz: number): void {
    const target = this.inCitadelSquare(px, pz) ? 1 : 0;
    this.townLook += (target - this.townLook) * Math.min(1, dt * 3.5);
    if (this.nearCapital(px, pz, CAPITAL_PLATEAU.r1)) {
      ensureTownTexLoad(townTexTierFor(this.quality));
      ensureCrystalTexLoad(crystalTexTierFor(this.quality));
    }
  }

  update(dt: number, time: number, px: number, py: number, pz: number, playerContin: number): void {
    this.time = time;
    if (playerContin !== this.continentId) this.setContinent(playerContin);
    this.updateTownLook(dt, px, pz);
    this.updateDayNight(dt, px, py, pz);
    this.updateSubBiome(px, pz);
    this.sky.position.set(px, py, pz);
    this.skyMat.uniforms.uTime.value = time;
    this.water.position.x = px; this.water.position.z = pz;
    this.waterMat.uniforms.uTime.value = time;
    this.timeU.value = time;
    if (this.mistMat) { this.mistMat.uniforms.uTime.value = time; this.updateMist(px, pz); }
    (this.waterMat.uniforms.uSunDir.value as THREE.Vector3).copy(this.sunDir);
    this.backdrop.position.set(px, 0, pz);
    if (this.weather && this.weatherMat) {
      this.weatherMat.uniforms.uTime.value = time;
      (this.weatherMat.uniforms.uCenter.value as THREE.Vector3).set(px, py + 16, pz);
    }
    // Drifting motes around the player.
    if (this.motePoints && this.moteMat && this.moteCount > 0) {
      this.moteMat.uniforms.uTime.value = time;
      (this.moteMat.uniforms.uCenter.value as THREE.Vector3).set(px, py + 5, pz);
      this.moteMat.uniforms.uColor.value.copy(this.sun.color).lerp(_cWhite, 0.55);
      this.moteMat.uniforms.uOpacity.value = lerp(0.42, 0.28, this.night);
    }
    // Distant birds wheel slowly around the player.
    if (this.birdMesh && this.birdMat && this.birdMesh.visible) {
      this.birdMesh.position.set(px, py, pz);
      this.birdMesh.rotation.y = time * 0.022;
      this.birdMat.uniforms.uTime.value = time;
      this.birdMat.uniforms.uColor.value.copy(_cBird).lerp(this.scene.fog instanceof THREE.FogExp2 ? (this.scene.fog.color as THREE.Color) : _cBird, 0.45);
    }
    // Water planar reflection (high tier): mirrored scene render every second frame.
    if (this.reflectOn && this.reflectRT) {
      this.reflectFrame++;
      if (this.reflectFrame % 2 === 0) this.renderReflection();
    } else if (this.waterMat) {
      this.waterMat.uniforms.uUseRefl.value = 0;
    }
    for (let i = 0; i < this.spin.length; i++) {
      const s = this.spin[i];
      s.obj.rotation.x += s.sx * dt; s.obj.rotation.y += s.sy * dt; s.obj.rotation.z += s.sz * dt;
      if (s.bob > 0) s.obj.position.y = s.baseY + Math.sin(time * 0.8 + i) * s.bob;
    }
    // Citadel teleport crystals: slow turn, slow float and a soft light pulse (scalars only, no allocations).
    for (let i = 0; i < this.crystalGroups.length; i++) animateTeleportCrystal(this.crystalGroups[i], time);
    // Service NPCs: gentle idle and turn to face the hero when close; far figures skip the work.
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      const rig = n.rig;
      if (rig) rig.update(dt, time, px - n.x, pz - n.z, n.group.rotation.y);
    }
    this.updateTerrain(px, pz);
    this.rebuildScenery(px, pz);
  }

  updateEnvironment(time: number): void {
    this.skyMat.uniforms.uTime.value = time;
  }

  // ---------------- Queries ----------------
  nearestNpc(x: number, z: number, maxDist = 3.6): NpcInfo | null {
    let best: NpcInfo | null = null; let bd = maxDist * maxDist;
    for (let i = 0; i < this.npcs.length; i++) { const n = this.npcs[i]; const dx = n.x - x, dz = n.z - z; const d = dx * dx + dz * dz; if (d < bd) { bd = d; best = n; } }
    return best;
  }
  nearestPortal(x: number, z: number, maxDist = 5.5): PortalInfo | null {
    let best: PortalInfo | null = null; let bd = maxDist * maxDist;
    for (let i = 0; i < this.portals.length; i++) { const n = this.portals[i]; const dx = n.x - x, dz = n.z - z; const d = dx * dx + dz * dz; if (d < bd) { bd = d; best = n; } }
    return best;
  }
  /** Nearest citadel teleport crystal on the current continent, or null when the hero is not close to one. */
  nearestCrystal(x: number, z: number, maxDist = 5.5): { townId: string; x: number; z: number } | null {
    let best: { townId: string; x: number; z: number } | null = null; let bd = maxDist * maxDist;
    for (let i = 0; i < this.crystals.length; i++) {
      const c = this.crystals[i]; const dx = c.x - x, dz = c.z - z; const d = dx * dx + dz * dz;
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }
  /** Crystal groups with their town id and world ground position, for the tap / click pick ray. */
  crystalTargets(): { group: THREE.Group; townId: string; x: number; z: number }[] {
    const out: { group: THREE.Group; townId: string; x: number; z: number }[] = [];
    const n = Math.min(this.crystalGroups.length, this.crystals.length);
    for (let i = 0; i < n; i++) {
      const c = this.crystals[i];
      out.push({ group: this.crystalGroups[i], townId: c.townId, x: c.x, z: c.z });
    }
    return out;
  }
  /**
   * Landing spot beside the citadel crystal of `townId` (world coordinates and facing yaw), or null. Reads the
   * shared town flats, so a crystal on any continent can be the destination before that continent is built.
   */
  crystalArrival(townId: string): { x: number; z: number; yaw: number } | null {
    const flat = TOWN_FLATS.find((t) => t.id === townId && t.capital);
    if (!flat) return null;
    const cc = COURT_PROPS.teleportCrystal;
    return { x: flat.x + cc.x + cc.arrivalDx, z: flat.z + cc.z + cc.arrivalDz, yaw: cc.arrivalYaw };
  }
  nearestTown(x: number, z: number, maxDist = 46): TownInfo | null {
    let best: TownInfo | null = null; let bd = maxDist * maxDist;
    for (let i = 0; i < this.townInfos.length; i++) { const t = this.townInfos[i]; const dx = t.x - x, dz = t.z - z; const d = dx * dx + dz * dz; if (d < bd) { bd = d; best = t; } }
    return best;
  }

  private disposeGroup(g: THREE.Group): void {
    const custom = g.userData.dispose as (() => void) | undefined;
    for (let i = g.children.length - 1; i >= 0; i--) {
      const child = g.children[i];
      child.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.geometry && !(mesh.geometry as any).__keep) mesh.geometry.dispose?.();
      });
    }
    g.clear();
    if (custom) custom();
    // Remove any spin entries that referenced objects inside this group.
    this.spin = this.spin.filter((s) => s.obj.parent !== null);
    this.lamps = this.lamps.filter((s) => s.parent !== null);
  }
}
