// Cinematic post-processing chain. Loaded lazily after the first world frame so the first load stays lean.
// Order (linear HDR): scene -> camera motion blur (high) -> far depth blur (+ cinematic shallow DoF) -> bloom
// (full mip bloom on medium/high, cheap quarter-res bloom on low) -> tone map (OutputPass) -> colour grade
// (cool blue shadows / warm highlights, filmic S-curve, vignette, film grain, chromatic edge on bright glow).
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { AfterimagePass } from 'three/addons/postprocessing/AfterimagePass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { QUALITY_PRESETS, type QualityName } from '../../shared/constants';

const FS_VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

// ---------------------------------------------------------------- Far depth blur (gentle far DoF) + cinematic shallow DoF
// Renders a half-resolution depth map with a depth-material override, then blurs only what sits beyond the far focus
// distance (normal play) or around the cinematic focus distance (showcase / boss cut-ins).
const DOF_FRAG = `
  varying vec2 vUv;
  uniform sampler2D tColor; uniform sampler2D tDepth;
  uniform float uNear; uniform float uFar;
  uniform float uFarFocus; uniform float uFarRange; uniform float uFarBlur; uniform float uAspect;
  uniform float uFocus; uniform float uAperture; uniform float uMaxBlur; uniform float uCinematic;
  #include <packing>
  void main(){
    float depth = unpackRGBAToDepth(texture2D(tDepth, vUv));
    float viewZ = perspectiveDepthToViewZ(depth, uNear, uFar);
    float dist = -viewZ;
    float farK = smoothstep(uFarFocus, uFarFocus + uFarRange, dist);
    float blur = farK * uFarBlur;
    if (uCinematic > 0.5) {
      blur = clamp(abs(dist - uFocus) * uAperture, 0.0, uMaxBlur);
    }
    if (blur < 0.00025) { gl_FragColor = vec4(texture2D(tColor, vUv).rgb, 1.0); return; }
    vec2 r = vec2(blur / max(uAspect, 0.2), blur);
    vec3 sum = texture2D(tColor, vUv).rgb * 0.2;
    sum += texture2D(tColor, vUv + vec2( 1.0,  0.0) * r).rgb * 0.1;
    sum += texture2D(tColor, vUv + vec2(-1.0,  0.0) * r).rgb * 0.1;
    sum += texture2D(tColor, vUv + vec2( 0.0,  1.0) * r).rgb * 0.1;
    sum += texture2D(tColor, vUv + vec2( 0.0, -1.0) * r).rgb * 0.1;
    sum += texture2D(tColor, vUv + vec2( 0.707,  0.707) * r).rgb * 0.1;
    sum += texture2D(tColor, vUv + vec2(-0.707,  0.707) * r).rgb * 0.1;
    sum += texture2D(tColor, vUv + vec2( 0.707, -0.707) * r).rgb * 0.1;
    sum += texture2D(tColor, vUv + vec2(-0.707, -0.707) * r).rgb * 0.1;
    gl_FragColor = vec4(sum, 1.0);
  }`;

class DepthOfFieldPass extends Pass {
  scene: THREE.Scene;
  camera: THREE.Camera;
  private depthRT: THREE.WebGLRenderTarget;
  private depthMat: THREE.MeshDepthMaterial;
  private quad: FullScreenQuad;
  private mat: THREE.ShaderMaterial;
  private oldClear = new THREE.Color();
  cinematic = false;

  constructor(scene: THREE.Scene, camera: THREE.Camera) {
    super();
    this.scene = scene; this.camera = camera;
    this.depthRT = new THREE.WebGLRenderTarget(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, type: THREE.HalfFloatType });
    this.depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, blending: THREE.NoBlending });
    this.mat = new THREE.ShaderMaterial({
      vertexShader: FS_VERT, fragmentShader: DOF_FRAG,
      uniforms: {
        tColor: { value: null }, tDepth: { value: this.depthRT.texture },
        uNear: { value: 0.15 }, uFar: { value: 4200 },
        uFarFocus: { value: 38 }, uFarRange: { value: 210 }, uFarBlur: { value: 0.0026 }, uAspect: { value: 1.6 },
        uFocus: { value: 12 }, uAperture: { value: 0.00012 }, uMaxBlur: { value: 0.0045 }, uCinematic: { value: 0 }
      },
      depthTest: false, depthWrite: false
    });
    this.quad = new FullScreenQuad(this.mat);
    this.needsSwap = true;
  }

  setCinematic(on: boolean, focus: number, aperture: number): void {
    this.cinematic = on;
    this.mat.uniforms.uCinematic.value = on ? 1 : 0;
    if (on) { this.mat.uniforms.uFocus.value = focus; this.mat.uniforms.uAperture.value = aperture; }
  }

  setFar(focus: number, range: number, maxBlur: number): void {
    this.mat.uniforms.uFarFocus.value = focus;
    this.mat.uniforms.uFarRange.value = range;
    this.mat.uniforms.uFarBlur.value = maxBlur;
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    const cam = this.camera as THREE.PerspectiveCamera;
    if (cam.near !== undefined) { this.mat.uniforms.uNear.value = cam.near; this.mat.uniforms.uFar.value = cam.far; }
    // Half-resolution depth map.
    renderer.getClearColor(this.oldClear);
    const oldAlpha = renderer.getClearAlpha();
    const oldAuto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setClearColor(0xffffff, 1.0);
    renderer.setRenderTarget(this.depthRT);
    renderer.clear();
    this.scene.overrideMaterial = this.depthMat;
    renderer.render(this.scene, this.camera);
    this.scene.overrideMaterial = null;
    renderer.setClearColor(this.oldClear, oldAlpha);
    renderer.autoClear = oldAuto;

    this.mat.uniforms.tColor.value = readBuffer.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    if (!this.renderToScreen) renderer.clear();
    this.quad.render(renderer);
  }

  setSize(width: number, height: number): void {
    const w = Math.max(2, Math.floor(width * 0.5)), h = Math.max(2, Math.floor(height * 0.5));
    this.depthRT.setSize(w, h);
    this.mat.uniforms.uAspect.value = width / Math.max(1, height);
  }
  dispose(): void { this.depthRT.dispose(); this.depthMat.dispose(); this.mat.dispose(); this.quad.dispose(); }
}

// ---------------------------------------------------------------- Cheap bloom (low tier)
// Quarter-resolution bright pass + one separable blur pair + additive composite. Three small fragment passes, no mips.
// One quarter-res pass: 4-tap box average + soft threshold + a 5-tap cross blur, then one additive composite.
const BRIGHT_FRAG = `
  varying vec2 vUv; uniform sampler2D tColor; uniform float uThreshold; uniform float uKnee; uniform vec2 uTexel;
  vec3 pick(vec2 uv){
    vec3 c = (texture2D(tColor, uv + uTexel * vec2(-0.5, -0.5)).rgb + texture2D(tColor, uv + uTexel * vec2(0.5, -0.5)).rgb
            + texture2D(tColor, uv + uTexel * vec2(-0.5, 0.5)).rgb + texture2D(tColor, uv + uTexel * vec2(0.5, 0.5)).rgb) * 0.25;
    c = min(c, vec3(8.0));
    float l = max(c.r, max(c.g, c.b));
    float soft = clamp(l - uThreshold + uKnee, 0.0, 2.0 * uKnee);
    soft = soft * soft / (4.0 * uKnee + 1e-4);
    float w = max(soft, l - uThreshold) / max(l, 1e-4);
    return c * w;
  }
  void main(){
    vec2 d = uTexel * 2.5;
    vec3 s = pick(vUv) * 0.4;
    s += (pick(vUv + vec2(d.x, 0.0)) + pick(vUv - vec2(d.x, 0.0)) + pick(vUv + vec2(0.0, d.y)) + pick(vUv - vec2(0.0, d.y))) * 0.15;
    gl_FragColor = vec4(s, 1.0);
  }`;
const COMPOSITE_FRAG = `
  varying vec2 vUv; uniform sampler2D tColor; uniform sampler2D tBloom; uniform float uStrength;
  void main(){ vec3 c = texture2D(tColor, vUv).rgb; vec3 b = texture2D(tBloom, vUv).rgb; gl_FragColor = vec4(c + b * uStrength, 1.0); }`;

class CheapBloomPass extends Pass {
  private rtA: THREE.WebGLRenderTarget;
  private quad: FullScreenQuad;
  private matBright: THREE.ShaderMaterial;
  private matComp: THREE.ShaderMaterial;
  strength = 0.5;
  threshold = 1.0;

  constructor() {
    super();
    const opts = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, type: THREE.HalfFloatType, depthBuffer: false };
    this.rtA = new THREE.WebGLRenderTarget(1, 1, opts);
    this.matBright = new THREE.ShaderMaterial({ vertexShader: FS_VERT, fragmentShader: BRIGHT_FRAG, uniforms: { tColor: { value: null }, uThreshold: { value: 1.0 }, uKnee: { value: 0.5 }, uTexel: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false });
    this.matComp = new THREE.ShaderMaterial({ vertexShader: FS_VERT, fragmentShader: COMPOSITE_FRAG, uniforms: { tColor: { value: null }, tBloom: { value: null }, uStrength: { value: 0.5 } }, depthTest: false, depthWrite: false });
    this.quad = new FullScreenQuad(this.matBright);
    this.needsSwap = true;
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    const oldAuto = renderer.autoClear;
    renderer.autoClear = false;
    this.matBright.uniforms.tColor.value = readBuffer.texture;
    this.matBright.uniforms.uThreshold.value = this.threshold;
    this.matBright.uniforms.uTexel.value.set(1 / Math.max(1, this.rtA.width), 1 / Math.max(1, this.rtA.height));
    this.quad.material = this.matBright;
    renderer.setRenderTarget(this.rtA); this.quad.render(renderer);
    this.quad.material = this.matComp;
    this.matComp.uniforms.tColor.value = readBuffer.texture;
    this.matComp.uniforms.tBloom.value = this.rtA.texture;
    this.matComp.uniforms.uStrength.value = this.strength;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    if (!this.renderToScreen) renderer.clear();
    this.quad.render(renderer);
    renderer.autoClear = oldAuto;
  }

  setSize(width: number, height: number): void {
    const w = Math.max(2, Math.floor(width * 0.25)), h = Math.max(2, Math.floor(height * 0.25));
    this.rtA.setSize(w, h);
  }
  dispose(): void { this.rtA.dispose(); this.matBright.dispose(); this.matComp.dispose(); this.quad.dispose(); }
}

// ---------------------------------------------------------------- Colour grade (LDR, after tone map)
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uVignette: { value: 0.5 },
    uGrain: { value: 0.032 },
    uSat: { value: 1.17 },
    uContrast: { value: 1.1 },
    uWarm: { value: 0.07 },
    uCA: { value: 0.0032 },
    uFade: { value: 0 },
    uNight: { value: 0 },
    uHurt: { value: 0 }
  },
  vertexShader: FS_VERT,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime; uniform float uVignette; uniform float uGrain; uniform float uSat; uniform float uContrast; uniform float uWarm; uniform float uCA; uniform float uFade; uniform float uNight; uniform float uHurt;
    varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      // Chromatic edge: bright glow fringes outward with red on one side and cyan on the other.
      float glow = smoothstep(0.62, 0.98, max(c.r, max(c.g, c.b)));
      if (glow > 0.004) {
        vec2 dir = (vUv - 0.5) * (0.55 + 0.9 * length(vUv - 0.5));
        vec2 off = dir * uCA * glow;
        c.r = texture2D(tDiffuse, vUv + off).r;
        c.b = texture2D(tDiffuse, vUv - off).b;
      }
      // Filmic S-curve + contrast.
      c = clamp(c, 0.0, 1.0);
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.2);
      c = (c - 0.5) * uContrast + 0.5;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, uSat);
      // Split tone: icy blue-cyan shadows, warm pale-gold highlights (the cold mountain mood).
      vec3 cool = vec3(1.0 - uWarm * 0.78, 1.0 - uWarm * 0.12, 1.0 + uWarm * 1.3);
      vec3 warm = vec3(1.0 + uWarm, 1.0 + uWarm * 0.42, 1.0 - uWarm * 0.68);
      c *= mix(cool, warm, smoothstep(0.05, 0.66, l));
      // Slight teal lift in the deepest shadows for depth.
      c += vec3(-0.002, 0.004, 0.012) * (1.0 - smoothstep(0.0, 0.35, l)) * (1.0 - uNight * 0.5);
      // Night: push toward moon blue and pull saturation down a little.
      c = mix(c, c * vec3(0.84, 0.93, 1.14) + vec3(0.0, 0.004, 0.014), uNight * 0.62);
      // Vignette (soft, slightly biased to the corners).
      vec2 q = vUv - 0.5;
      float vig = smoothstep(0.86, 0.22, length(q * vec2(1.05, 1.0)) * (1.0 + uVignette));
      c *= mix(1.0 - uVignette * 0.52, 1.0, vig);
      // Film grain (finer in the highlights).
      float g = hash(vUv * vec2(1920.0, 1080.0) + fract(uTime) * 91.7) - 0.5;
      c += g * uGrain * (1.0 - 0.6 * clamp(l, 0.0, 1.0));
      // Damage pulse + fade (death / transitions).
      c = mix(c, vec3(0.55, 0.06, 0.05), clamp(uHurt, 0.0, 0.5));
      c = mix(c, vec3(0.02, 0.025, 0.04), clamp(uFade, 0.0, 1.0));
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`
};

export class CinematicPost {
  readonly composer: EffectComposer;
  private renderPass: RenderPass;
  private bloom: UnrealBloomPass;
  private cheapBloom: CheapBloomPass;
  private dof: DepthOfFieldPass;
  private blur: AfterimagePass;
  private output: OutputPass;
  private grade: ShaderPass;
  private scene: THREE.Scene;
  private camera: THREE.Camera;
  quality: QualityName = 'high';
  private time = 0;
  private resetNext = false;
  dofActive = false;

  constructor(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, w: number, h: number) {
    this.scene = scene; this.camera = camera;
    this.composer = new EffectComposer(gl);
    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);

    this.blur = new AfterimagePass(0.62);
    this.blur.enabled = false;
    this.composer.addPass(this.blur);

    this.dof = new DepthOfFieldPass(scene, camera);
    this.dof.enabled = false;
    this.composer.addPass(this.dof);

    this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.36, 0.62, 1.0);
    this.composer.addPass(this.bloom);

    this.cheapBloom = new CheapBloomPass();
    this.cheapBloom.enabled = false;
    this.composer.addPass(this.cheapBloom);

    this.output = new OutputPass();
    this.composer.addPass(this.output);

    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
  }

  setScene(scene: THREE.Scene): void {
    this.scene = scene;
    this.renderPass.scene = scene;
    this.dof.scene = scene;
  }

  setSize(w: number, h: number, pixelRatio: number): void {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(w, h);
    this.bloom.setSize(w * pixelRatio, h * pixelRatio);
  }

  setQuality(q: QualityName): void {
    this.quality = q;
    const preset = QUALITY_PRESETS[q];
    const cheap = preset.bloomMode === 'cheap';
    this.bloom.enabled = preset.bloom && !cheap;
    this.cheapBloom.enabled = preset.bloom && cheap;
    // Soft high-threshold bloom: only sun glints, snow sheen, lamps, runes and magic cross the knee.
    this.bloom.threshold = q === 'medium' ? 1.08 : q === 'high' ? 1.0 : 0.95;
    this.bloom.strength = q === 'medium' ? 0.3 : q === 'high' ? 0.38 : 0.42;
    this.bloom.radius = q === 'medium' ? 0.55 : q === 'high' ? 0.64 : 0.68;
    this.cheapBloom.threshold = 1.15;
    this.cheapBloom.strength = 0.42;
    this.blur.enabled = preset.motionBlur;
    this.blur.damp = q === 'ultra' ? 0.35 : 0.42;
    this.dof.enabled = preset.farDof || (preset.dof && this.dofActive);
    this.dof.setFar(q === 'medium' ? 46 : 38, q === 'medium' ? 230 : 210, q === 'medium' ? 0.0019 : 0.0026);
    const gr = this.grade.uniforms;
    gr.uVignette.value = cheap ? 0.4 : 0.5;
    gr.uGrain.value = cheap ? 0.02 : 0.032;
    gr.uSat.value = cheap ? 1.12 : 1.17;
    gr.uContrast.value = cheap ? 1.06 : 1.1;
    gr.uWarm.value = cheap ? 0.05 : 0.07;
    gr.uCA.value = cheap ? 0.0018 : 0.0032;
  }

  /** Depth of field is switched on by the cinematic camera (showcase and boss cut-ins); the far blur is always on for medium/high. */
  setDepthOfField(on: boolean, focus = 12, aperture = 0.00012): void {
    const preset = QUALITY_PRESETS[this.quality];
    const allow = preset.dof;
    const en = on && allow;
    this.dofActive = en;
    this.dof.setCinematic(en, focus, aperture);
    this.dof.enabled = preset.farDof || en;
  }

  setNight(night: number, fade = 0, hurt = 0): void {
    this.grade.uniforms.uNight.value = night;
    this.grade.uniforms.uFade.value = fade;
    this.grade.uniforms.uHurt.value = hurt;
  }

  /** Drops the motion-blur history so a cut (scene change, cinematic cut, teleport) starts clean. */
  resetHistory(): void {
    this.resetNext = true;
  }

  render(dt: number): void {
    this.time += dt;
    this.grade.uniforms.uTime.value = this.time;
    if (this.resetNext) {
      this.resetNext = false;
      const damp = this.blur.damp;
      this.blur.damp = 0;
      this.composer.render();
      this.blur.damp = damp;
      return;
    }
    this.composer.render();
  }
}
