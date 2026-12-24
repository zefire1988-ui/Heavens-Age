// Cinematic post-processing chain. Loaded lazily after the first world frame so the first load stays lean.
// Order (linear HDR): scene -> motion blur (camera) -> depth of field -> bloom -> tone map (OutputPass) -> colour grade, vignette, grain.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { AfterimagePass } from 'three/addons/postprocessing/AfterimagePass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { QUALITY_PRESETS, type QualityName } from '../../shared/constants';

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uVignette: { value: 0.42 },
    uGrain: { value: 0.035 },
    uSat: { value: 1.12 },
    uContrast: { value: 1.06 },
    uWarm: { value: 0.035 },
    uFade: { value: 0 },
    uNight: { value: 0 },
    uHurt: { value: 0 }
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime; uniform float uVignette; uniform float uGrain; uniform float uSat; uniform float uContrast; uniform float uWarm; uniform float uFade; uniform float uNight; uniform float uHurt;
    varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      // Filmic contrast curve + saturation.
      c = (c - 0.5) * uContrast + 0.5;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, uSat);
      // Split tone: warm highlights, cool shadows. Shift cooler at night.
      vec3 warm = vec3(1.0 + uWarm, 1.0 + uWarm * 0.45, 1.0 - uWarm * 0.6);
      vec3 cool = vec3(1.0 - uWarm * 0.5, 1.0, 1.0 + uWarm * 0.9);
      c *= mix(cool, warm, smoothstep(0.08, 0.75, l));
      c = mix(c, c * vec3(0.88, 0.94, 1.12), uNight * 0.6);
      // Vignette.
      vec2 q = vUv - 0.5;
      float vig = smoothstep(0.82, 0.22, length(q) * (1.0 + uVignette));
      c *= mix(1.0 - uVignette * 0.55, 1.0, vig);
      // Film grain.
      float g = hash(vUv * vec2(1920.0, 1080.0) + fract(uTime) * 91.7) - 0.5;
      c += g * uGrain * (1.0 - 0.55 * l);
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
  private dof: BokehPass;
  private blur: AfterimagePass;
  private output: OutputPass;
  private grade: ShaderPass;
  private scene: THREE.Scene;
  private camera: THREE.Camera;
  quality: QualityName = 'high';
  private time = 0;
  dofActive = false;

  constructor(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, w: number, h: number) {
    this.scene = scene; this.camera = camera;
    this.composer = new EffectComposer(gl);
    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);

    this.blur = new AfterimagePass(0.62);
    this.blur.enabled = false;
    this.composer.addPass(this.blur);

    this.dof = new BokehPass(scene, camera, { focus: 12, aperture: 0.00012, maxblur: 0.0045 });
    this.dof.enabled = false;
    this.composer.addPass(this.dof);

    this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.55, 0.62, 0.8);
    this.composer.addPass(this.bloom);

    this.output = new OutputPass();
    this.composer.addPass(this.output);

    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
  }

  setScene(scene: THREE.Scene): void {
    this.scene = scene;
    this.renderPass.scene = scene;
    // BokehPass keeps its own scene reference for the depth pre-pass.
    (this.dof as any).scene = scene;
  }

  setSize(w: number, h: number, pixelRatio: number): void {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(w, h);
    this.bloom.setSize(w, h);
  }

  setQuality(q: QualityName): void {
    this.quality = q;
    const preset = QUALITY_PRESETS[q];
    this.bloom.enabled = preset.bloom;
    // Low strength and a high threshold keep bloom on gems, runes and magic instead of washing out the whole sky.
    // Additive lamps and god rays sit in the scene, so keep the bloom narrow and high-threshold; otherwise the veil washes the image out.
    this.bloom.strength = q === 'ultra' ? 0.12 : q === 'high' ? 0.09 : 0.07;
    this.bloom.radius = q === 'ultra' ? 0.25 : 0.2;
    this.bloom.threshold = q === 'low' ? 2.6 : q === 'medium' ? 2.4 : q === 'high' ? 2.2 : 2.0;
    this.blur.enabled = preset.motionBlur;
    this.blur.damp = q === 'ultra' ? 0.35 : 0.4;
    const gr = this.grade.uniforms;
    gr.uVignette.value = preset.post === 'full' ? 0.44 : 0.34;
    gr.uGrain.value = preset.post === 'full' ? 0.034 : 0.02;
    gr.uSat.value = q === 'low' ? 1.04 : 1.12;
    if (preset.post === 'none') this.bloom.enabled = false;
  }

  /** Depth of field is switched on by the cinematic camera (showcase and boss cut-ins) and kept off in normal play. */
  setDepthOfField(on: boolean, focus = 12, aperture = 0.00012): void {
    const allow = QUALITY_PRESETS[this.quality].dof;
    const en = on && allow;
    this.dof.enabled = en;
    this.dofActive = en;
    if (en) {
      const u = (this.dof as any).uniforms;
      if (u && u.focus && u.aperture) { u.focus.value = focus; u.aperture.value = aperture; }
    }
  }

  setNight(night: number, fade = 0, hurt = 0): void {
    this.grade.uniforms.uNight.value = night;
    this.grade.uniforms.uFade.value = fade;
    this.grade.uniforms.uHurt.value = hurt;
  }

  render(dt: number): void {
    this.time += dt;
    this.grade.uniforms.uTime.value = this.time;
    this.composer.render();
  }
}
