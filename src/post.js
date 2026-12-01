import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

/* 색 보정 — 비네트 · 채도 · 따뜻한 하이라이트 · 미세 입자 (상용 화면 느낌) */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uVignette: { value: 0.30 },
    uSat: { value: 1.06 },
    uContrast: { value: 1.02 },
    uWarm: { value: 0.03 },
    uTime: { value: 0 },
    uGrain: { value: 0.008 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uVignette, uSat, uContrast, uWarm, uTime, uGrain;
    varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      // 채도
      float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(lum), c, uSat);
      // 콘트라스트 (필름 S커브)
      c = mix(vec3(0.5), c, uContrast);
      c = c * (1.0 + uWarm) - vec3(uWarm * 0.55, uWarm * 0.5, uWarm * 0.6) * (1.0 - lum);
      // 비네트
      vec2 d = vUv - 0.5;
      float vig = 1.0 - dot(d, d) * uVignette * 1.9;
      c *= clamp(vig, 0.0, 1.0);
      // 미세 입자
      float g = hash(vUv * 1024.0 + fract(uTime) * 63.0) - 0.5;
      c += g * uGrain;
      gl_FragColor = vec4(max(c, 0.0), 1.0);
    }`,
};

/* ═══════════════════════════════════════════════════════════════
   후처리 — ACES 톤매핑 + 언리얼 블룸 + 출력 변환
   ═══════════════════════════════════════════════════════════════ */
export class Post {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    const size = new THREE.Vector2();
    renderer.getSize(size);
    const dpr = renderer.getPixelRatio();
    const rt = new THREE.WebGLRenderTarget(size.x * dpr, size.y * dpr, {
      type: THREE.HalfFloatType,
      samples: 2,
      depthBuffer: true,
      stencilBuffer: false,
    });
    this.composer = new EffectComposer(renderer, rt);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(size.x, size.y);

    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);

    // 블룸은 절반 해상도에서 계산 — 시각 차이는 거의 없고 비용은 1/4
    this.bloom = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, size.x * 0.5), Math.max(1, size.y * 0.5)),
      0.48,   // strength
      0.62,   // radius
      0.96,   // threshold (HDR emissive 이상만)
    );
    this.composer.addPass(this.bloom);

    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);

    this.output = new OutputPass();
    this.composer.addPass(this.output);

    this.enabled = true;
  }

  setSize(w, h) {
    const dpr = this.renderer.getPixelRatio();
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    this.bloom.setSize(Math.max(1, w * 0.5), Math.max(1, h * 0.5));
  }

  setLow(low) {
    this.enabled = !low;
    this.bloom.enabled = !low;
    if (this.grade) this.grade.enabled = !low;
  }

  render() {
    if (this.grade) this.grade.uniforms.uTime.value = performance.now() * 0.001;
    if (this.enabled) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }
}
