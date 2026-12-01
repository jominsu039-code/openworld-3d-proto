import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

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
      0.45,   // strength
      0.55,   // radius
      1.0,    // threshold (HDR emissive 이상만)
    );
    this.composer.addPass(this.bloom);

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
  }

  render() {
    if (this.enabled) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }
}
