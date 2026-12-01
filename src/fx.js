import * as THREE from 'three';
import { TEX, U } from './world.js';

/* ═══════════════════════════════════════════════════════════════
   전투 이펙트 — 검기 아크 · 검 궤적 · 스파크 · 충격파 · 낙뢰
   HDR 발광(>1)으로 블룸에서 은은하게 번진다.
   ═══════════════════════════════════════════════════════════════ */
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rnd = (a = 0, b = 1) => a + Math.random() * (b - a);

/* 검궤적 단면 페이드 — 안쪽은 부드럽게 사라지고 바깥날만 남긴다 */
let _trailTex = null;
function trailGradient() {
  if (_trailTex) return _trailTex;
  const c = document.createElement('canvas');
  c.width = 64; c.height = 8;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 64, 0);
  grad.addColorStop(0.0, 'rgba(0,0,0,0)');
  grad.addColorStop(0.28, 'rgba(90,120,150,0.34)');
  grad.addColorStop(0.62, 'rgba(210,230,255,0.9)');
  grad.addColorStop(0.88, 'rgba(255,255,255,1)');
  grad.addColorStop(1.0, 'rgba(160,190,230,0.15)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 8);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  _trailTex = t;
  return t;
}

/* 링·검기용 부드러운 가장자리 — 하드한 원판 대신 에너지 띠 */
let _ringTex = null;
function softRing() {
  if (_ringTex) return _ringTex;
  const s = 128;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grad.addColorStop(0.00, 'rgba(255,255,255,0)');
  grad.addColorStop(0.66, 'rgba(255,255,255,0)');
  grad.addColorStop(0.84, 'rgba(255,255,255,0.62)');
  grad.addColorStop(0.93, 'rgba(255,255,255,1)');
  grad.addColorStop(1.00, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.beginPath();
  g.arc(s / 2, s / 2, s / 2, 0, Math.PI * 2);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  _ringTex = t;
  return t;
}

export class FX {
  constructor(scene) {
    this.scene = scene;
    this.effects = [];
    this.decals = [];
    this.trail = null;
    this.trailPoints = [];
    this.maxTrail = 16;
    this.pool = new ParticlePool(scene, 1400);
    this.buildTrail();
  }

  buildTrail() {
    const geo = new THREE.BufferGeometry();
    const count = this.maxTrail * 2;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const uv = new Float32Array(count * 2);
    const idx = [];
    for (let i = 0; i < this.maxTrail; i++) {
      const v = i / (this.maxTrail - 1);
      uv[i * 4 + 0] = 0; uv[i * 4 + 1] = v;
      uv[i * 4 + 2] = 1; uv[i * 4 + 3] = v;
    }
    for (let i = 0; i < this.maxTrail - 1; i++) {
      const a = i * 2, b = i * 2 + 1, c = (i + 1) * 2, d = (i + 1) * 2 + 1;
      idx.push(a, b, c, b, d, c);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicMaterial({
      map: trailGradient(), vertexColors: true, transparent: true, opacity: 1.0,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;
    this.scene.add(mesh);
    this.trail = mesh;
  }

  swordTrail(base, tip, active, dt = 0.016) {
    const pts = this.trailPoints;
    // 검끝 부근만 얇게 — 부채꼴 판이 아니라 칼날 궤적
    const dir = tip.clone().sub(base);
    const b0 = base.clone().addScaledVector(dir, 0.62);
    if (active) pts.push({ b: b0, t: tip.clone(), life: 0.16 });
    for (const p of pts) p.life -= dt;
    while (pts.length && pts[0].life <= 0) pts.shift();
    while (pts.length > this.maxTrail) pts.shift();

    const geo = this.trail.geometry;
    const pos = geo.attributes.position.array;
    const col = geo.attributes.color.array;
    const n = pts.length;
    for (let i = 0; i < this.maxTrail; i++) {
      const p = pts[Math.min(i, Math.max(0, n - 1))];
      const a = p ? clamp(p.life / 0.16, 0, 1) : 0;
      const b = p ? p.b : base, t = p ? p.t : tip;
      // 꼬리로 갈수록 폭을 줄여 칼날 궤적처럼
      const k = i / Math.max(1, n - 1);
      const taper = 0.22 + 0.78 * k;
      const bx = b.x + (t.x - b.x) * (1 - taper);
      const by = b.y + (t.y - b.y) * (1 - taper);
      const bz = b.z + (t.z - b.z) * (1 - taper);
      pos[i * 6 + 0] = bx; pos[i * 6 + 1] = by; pos[i * 6 + 2] = bz;
      pos[i * 6 + 3] = t.x; pos[i * 6 + 4] = t.y; pos[i * 6 + 5] = t.z;
      const f = (i / Math.max(1, n - 1)) * a;
      // 안쪽은 흰빛, 바깥으로 갈수록 푸른 검기
      const r = (0.4 + f * 0.6) * 0.55;
      const g = (0.6 + f * 0.4) * 0.62;
      const bl = (0.9 + f * 0.3) * 0.7;
      col[i * 6 + 0] = r * a; col[i * 6 + 1] = g * a; col[i * 6 + 2] = bl * a;
      col[i * 6 + 3] = r * a * 0.4; col[i * 6 + 4] = g * a * 0.5; col[i * 6 + 5] = bl * a * 0.6;
      if (i >= n) {
        col[i * 6] = col[i * 6 + 3] = 0;
        col[i * 6 + 1] = col[i * 6 + 4] = 0;
        col[i * 6 + 2] = col[i * 6 + 5] = 0;
      }
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;
    geo.setDrawRange(0, Math.max(0, (n - 1) * 6));
  }

  /* 검기 초승달 — 앞날이 밝고 꼬리로 갈수록 사라짐 */
  slashArc(pos, yaw, { radius = 3, color = 0xd8ecff, heavy = false, index = 0 } = {}) {    radius *= 0.44;
    const group = new THREE.Group();
    const inner = radius * (heavy ? 0.78 : 0.84);
    const geo = new THREE.RingGeometry(inner, radius, 64, 1, -Math.PI * 0.55, Math.PI * 1.1);
    // 정점 색 그라데이션
    const p = geo.attributes.position;
    const colors = new Float32Array(p.count * 3);
    const base = new THREE.Color(color);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i);
      const ang = Math.atan2(y, x);
      const k = clamp((ang + Math.PI * 0.78) / (Math.PI * 1.56), 0, 1);
      const fade = Math.pow(Math.sin(k * Math.PI), 1.3);
      colors[i * 3] = base.r * (0.25 + fade * 0.75);
      colors[i * 3 + 1] = base.g * (0.25 + fade * 0.8);
      colors[i * 3 + 2] = base.b * (0.25 + fade * 0.85);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const mat = new THREE.MeshBasicMaterial({
      map: softRing(), vertexColors: true, transparent: true, opacity: 0.36, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const m = new THREE.Mesh(geo, mat);
    if (heavy) {
      m.rotation.set(0, yaw - Math.PI / 2, 0);
      m.position.copy(pos).setY(pos.y + 0.18);
    } else {
      m.rotation.set(-Math.PI / 2 + 0.55, yaw - Math.PI / 2 + (index === 1 ? Math.PI : 0), 0);
      m.rotation.order = 'YXZ';
      m.position.copy(pos).setY(pos.y + 0.15);
    }
    m.renderOrder = 7;
    group.add(m);

    // 밝은 심
    const coreGeo = new THREE.RingGeometry(radius * 0.955, radius * 0.995, 64, 1, -Math.PI * 0.52, Math.PI * 1.04);
    const coreMat = new THREE.MeshBasicMaterial({
      map: softRing(), color: 0xdff0ff, transparent: true, opacity: 0.26, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const core = new THREE.Mesh(coreGeo, coreMat);
    core.rotation.copy(m.rotation);
    core.rotation.order = m.rotation.order;
    core.position.copy(m.position);
    core.renderOrder = 8;
    group.add(core);

    this.scene.add(group);
    const life = heavy ? 0.26 : 0.18;
    this.effects.push({
      obj: group, t: 0, life,
      update(e) {
        const q = e.t / e.life;
        m.scale.setScalar(0.84 + q * 0.42);
        core.scale.setScalar(0.84 + q * 0.42);
        mat.opacity = (1 - q) * 0.45;
        coreMat.opacity = (1 - q) * (heavy ? 0.4 : 0.2);
      },
      dispose: () => {
        this.scene.remove(group);
        geo.dispose(); mat.dispose(); coreGeo.dispose(); coreMat.dispose();
      },
    });
  }

  parryFlash(pos, yaw) {
    const geo = new THREE.RingGeometry(0.5, 1.55, 32, 1, -0.95, 1.9);
    const mat = new THREE.MeshBasicMaterial({ color: 0xcfeaff, transparent: true, opacity: 1, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(pos);
    m.rotation.y = yaw;
    m.rotation.x = -0.2;
    this.scene.add(m);
    this.effects.push({
      obj: m, t: 0, life: 0.36,
      update(e) { const p = e.t / e.life; mat.opacity = (1 - p); m.scale.setScalar(1 + p * 0.9); },
      dispose: () => { this.scene.remove(m); geo.dispose(); mat.dispose(); },
    });
    this.pool.burst(pos, 0xbfe9ff, 30, 8, 0.4);
  }

  shockwave(pos, radius, color = 0xa8e8d0) {
    const geo = new THREE.RingGeometry(0.78, 1.0, 72);
    const mat = new THREE.MeshBasicMaterial({ map: softRing(), color, transparent: true, opacity: 0.8, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.copy(pos);
    m.position.y += 0.08;
    this.scene.add(m);
    this.effects.push({
      obj: m, t: 0, life: 0.55,
      update(e) {
        const p = e.t / e.life;
        m.scale.setScalar(0.4 + p * radius);
        mat.opacity = (1 - p) * 0.7;
      },
      dispose: () => { this.scene.remove(m); geo.dispose(); mat.dispose(); },
    });
    this.pool.burst(pos, color, 46, 11, 0.65);
  }

  /* 지면 링 — 타격 순간의 짧은 파문 */
  groundRing(pos, radius = 2.4, color = 0xffffff, dur = 0.45) {
    const geo = new THREE.RingGeometry(radius * 0.78, radius, 48);
    const mat = new THREE.MeshBasicMaterial({ map: softRing(), color, transparent: true, opacity: 0.8, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.copy(pos);
    this.scene.add(m);
    this.effects.push({
      obj: m, t: 0, life: dur,
      update(e) {
        const p = e.t / e.life;
        m.scale.setScalar(0.5 + p * 1.6);
        mat.opacity = (1 - p) * 0.75;
      },
      dispose: () => { this.scene.remove(m); geo.dispose(); mat.dispose(); },
    });
  }

  hitSpark(pos, color = 0xffe0a0, count = 14, power = 1) {
    this.pool.burst(pos, color, count, 7 * power, 0.3);
    this.pool.burst(pos, 0xffffff, Math.round(count * 0.4), 4 * power, 0.16);
    const g = new THREE.RingGeometry(0.12, 0.36, 20);
    const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    const ring = new THREE.Mesh(g, m);
    ring.position.copy(pos);
    ring.lookAt(pos.clone().add(new THREE.Vector3(0, 0.2, 1)));
    this.scene.add(ring);
    this.effects.push({
      obj: ring, t: 0, life: 0.2,
      update(e) { const p = e.t / e.life; ring.scale.setScalar(1 + p * 4.5); m.opacity = (1 - p); },
      dispose: () => { this.scene.remove(ring); g.dispose(); m.dispose(); },
    });
    // 파편
    const flash = new THREE.Sprite(new THREE.SpriteMaterial({
      map: TEX.glow, color, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    flash.position.copy(pos);
    flash.scale.setScalar(0.9 * power);
    this.scene.add(flash);
    this.effects.push({
      obj: flash, t: 0, life: 0.14,
      update(e) { const p = e.t / e.life; flash.scale.setScalar(0.9 + p * 1.6); flash.material.opacity = (1 - p) * 0.75; },
      dispose: () => { this.scene.remove(flash); flash.material.dispose(); },
    });
  }

  dustBurst(pos, power = 1) {
    this.pool.burst(pos.clone().setY(pos.y + 0.1), 0xa89a80, Math.round(12 * power) + 6, 2.8 * power, 0.8, 1.4);
    this.groundRing(pos.clone().setY(pos.y + 0.05), 1.8 * power, 0xc9b896, 0.5);
  }

  dashTrail(pos) {
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.SpriteMaterial({ map: TEX.smoke, color: 0xdfe6ec, transparent: true, opacity: 0.2, depthWrite: false });
      const s = new THREE.Sprite(mat);
      s.position.copy(pos).add(new THREE.Vector3(rnd(-0.3, 0.3), rnd(-0.4, 0.4), rnd(-0.3, 0.3)));
      s.scale.setScalar(1.6);
      this.scene.add(s);
      const delay = i * 0.03;
      this.effects.push({
        obj: s, t: -delay, life: 0.45,
        update(e) { const p = clamp(e.t / e.life, 0, 1); mat.opacity = (1 - p) * 0.24; s.scale.setScalar(1.3 + p * 2.4); },
        dispose: () => { this.scene.remove(s); mat.dispose(); },
      });
    }
  }

  /* 뇌명 참 — 지그재그 번개 + 착탄 섬광 + 그을음 */
  lightning(from, to) {
    const group = new THREE.Group();
    const mat = new THREE.LineBasicMaterial({ color: 0xe8f6ff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
    const segs = 30;
    const pts = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const p = new THREE.Vector3().lerpVectors(from, to, t);
      const spread = Math.sin(t * Math.PI) * 2.2 + 0.15;
      // 지그재그 — 계단식 오프셋
      const jag = (i % 2 === 0 ? 1 : -1) * 0.6;
      p.x += rnd(-1, 1) * spread + jag;
      p.z += rnd(-1, 1) * spread - jag * 0.5;
      pts.push(p);
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    group.add(new THREE.Line(geo, mat));
    const g2 = new THREE.BufferGeometry().setFromPoints(pts.map((p) => p.clone().add(new THREE.Vector3(rnd(-0.1, 0.1), 0, rnd(-0.1, 0.1)))));
    const m2 = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
    group.add(new THREE.Line(g2, m2));
    // 가지
    for (let k = 0; k < 4; k++) {
      const idx = Math.floor(rnd(5, segs - 5));
      const start = pts[idx];
      const dir = new THREE.Vector3(rnd(-1, 1), rnd(-0.1, 1), rnd(-1, 1)).normalize().multiplyScalar(rnd(3, 8));
      const bp = [start, start.clone().add(dir), start.clone().add(dir.clone().multiplyScalar(1.6)).add(new THREE.Vector3(rnd(-2, 2), rnd(-1, 1), rnd(-2, 2)))];
      group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(bp), mat.clone()));
    }
    this.scene.add(group);
    const life = 0.46;
    this.effects.push({
      obj: group, t: 0, life,
      update(e) {
        const p = e.t / e.life;
        mat.opacity = Math.max(0, 1 - p * 1.5);
        m2.opacity = Math.max(0, 1 - p * 1.3);
      },
      dispose: () => {
        this.scene.remove(group);
        group.traverse((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
      },
    });
    const fm = new THREE.SpriteMaterial({ map: TEX.glow, color: 0xd6ecff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
    const fl = new THREE.Sprite(fm);
    fl.position.copy(to).setY(to.y + 1.2);
    fl.scale.setScalar(10);
    this.scene.add(fl);
    this.effects.push({
      obj: fl, t: 0, life: 0.38,
      update(e) { const p = e.t / e.life; fm.opacity = (1 - p); fl.scale.setScalar(10 + p * 8); },
      dispose: () => { this.scene.remove(fl); fm.dispose(); },
    });
  }

  /* 태극 문양 (회전) */
  taiji(pos, radius = 6) {
    const geo = new THREE.CircleGeometry(radius, 48);
    const mat = new THREE.MeshBasicMaterial({
      map: TEX.taiji, transparent: true, opacity: 0.9, color: 0x9fffe0,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.copy(pos).setY(pos.y + 0.05);
    m.renderOrder = 5;
    this.scene.add(m);
    this.effects.push({
      obj: m, t: 0, life: 1.5,
      update(e) {
        const p = e.t / e.life;
        m.rotation.z = -p * Math.PI * 1.6;
        m.scale.setScalar(0.35 + p * 0.9);
        mat.opacity = Math.sin(Math.min(1, p * 1.4) * Math.PI) * 0.95;
      },
      dispose: () => { this.scene.remove(m); geo.dispose(); mat.dispose(); },
    });
  }

  /* 태극 검진 — 음양 회전 + 검기 기둥 */
  taijiBurst(pos) {
    // 회전하는 음양 링 3겹
    for (let i = 0; i < 3; i++) {
      const geo = new THREE.RingGeometry(2.2 + i * 1.4, 2.7 + i * 1.4, 64);
      const mat = new THREE.MeshBasicMaterial({
        color: i === 1 ? 0x9ff2e2 : 0x6fc4b6, transparent: true, opacity: 0.5,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const m = new THREE.Mesh(geo, mat);
      m.rotation.x = -Math.PI / 2;
      m.position.copy(pos).setY(pos.y + 0.12 + i * 0.5);
      this.scene.add(m);
      const spin = (i % 2 ? -1 : 1) * 1.6;
      this.effects.push({
        obj: m, t: 0, life: 0.85,
        update(e) {
          const p = e.t / e.life;
          m.rotation.z += spin * 0.05;
          m.scale.setScalar(0.7 + p * 0.9);
          mat.opacity = (1 - p) * 0.5;
        },
        dispose: () => { this.scene.remove(m); geo.dispose(); mat.dispose(); },
      });
    }
    // 검기 기둥
    const geo = new THREE.CylinderGeometry(0.5, 1.9, 5.6, 20, 1, true);
    const mat = new THREE.ShaderMaterial({
      transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uT: { value: 0 }, uColor: { value: new THREE.Color(0x9fffe8) } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform float uT; uniform vec3 uColor; varying vec2 vUv;
        void main(){
          float a = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.6, vUv.y);
          a *= 0.55 + 0.45 * sin(vUv.y * 24.0 - uT * 9.0);
          gl_FragColor = vec4(uColor * 1.05, a * 0.42);
        }`,
    });
    const pillar = new THREE.Mesh(geo, mat);
    pillar.position.copy(pos).setY(pos.y + 2.8);
    this.scene.add(pillar);
    this.effects.push({
      obj: pillar, t: 0, life: 0.7,
      update(e) { const p = e.t / e.life; mat.uniforms.uT.value = p * 6; pillar.scale.setScalar(0.7 + p * 0.6); mat.uniforms.uColor.value.setHex(0x9fffe8); mat.opacity = 1; },
      dispose: () => { this.scene.remove(pillar); geo.dispose(); mat.dispose(); },
    });
  }

  /* 땅에 남는 그을음 */
  scorch(pos) {
    const geo = new THREE.CircleGeometry(3.6, 32);
    const mat = new THREE.MeshBasicMaterial({
      map: TEX.scorch, transparent: true, opacity: 0.85, depthWrite: false, color: 0x1a1410,
    });
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.copy(pos).setY(pos.y + 0.05);
    m.renderOrder = 1;
    this.scene.add(m);
    this.decals.push({ mesh: m, mat, geo, t: 0, life: 22 });
    if (this.decals.length > 6) {
      const old = this.decals.shift();
      this.scene.remove(old.mesh);
      old.geo.dispose(); old.mat.dispose();
    }
  }

  beamPillar(pos, color = 0xffd9a0) {
    const g = new THREE.CylinderGeometry(1.6, 2.8, 64, 24, 1, true);
    const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    const mesh = new THREE.Mesh(g, m);
    mesh.position.copy(pos);
    mesh.position.y += 32;
    this.scene.add(mesh);
    this.effects.push({
      obj: mesh, t: 0, life: 2.0,
      update(e) { const p = e.t / e.life; m.opacity = Math.sin(Math.min(1, p) * Math.PI) * 0.28; mesh.rotation.y += 0.02; },
      dispose: () => { this.scene.remove(mesh); g.dispose(); m.dispose(); },
    });
    this.pool.burst(pos, color, 54, 10, 1.2);
  }

  soulBurst(pos, color = 0xffb066) {
    this.pool.burst(pos, color, 34, 5, 0.9, 2.4);
    this.pool.burst(pos, 0xffffff, 10, 3, 0.5, 1.2);
  }

  update(dt) {
    this.pool.update(dt);
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i];
      e.t += dt;
      if (e.t < 0) continue;
      if (e.t >= e.life) {
        e.dispose();
        this.effects.splice(i, 1);
        continue;
      }
      e.update(e, dt);
    }
    for (let i = this.decals.length - 1; i >= 0; i--) {
      const d = this.decals[i];
      d.t += dt;
      const p = d.t / d.life;
      if (p > 0.75) d.mat.opacity = 0.85 * (1 - (p - 0.75) / 0.25);
      if (p >= 1) {
        this.scene.remove(d.mesh);
        d.geo.dispose(); d.mat.dispose();
        this.decals.splice(i, 1);
      }
    }
  }
}

/* ── 입자 풀 ────────────────────────────────────────── */
class ParticlePool {
  constructor(scene, count) {
    this.count = count;
    this.data = [];
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      this.data.push({ life: 0, max: 1, v: new THREE.Vector3(), p: new THREE.Vector3(), color: new THREE.Color() });
      pos[i * 3 + 1] = -999;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.5, map: TEX.glow, vertexColors: true, transparent: true,
      depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
    this.geo = geo;
    this.cursor = 0;
  }

  burst(pos, color, count, speed, life, gravity = 0.6) {
    const c = new THREE.Color(color);
    for (let i = 0; i < count; i++) {
      const d = this.data[this.cursor];
      this.cursor = (this.cursor + 1) % this.count;
      d.p.copy(pos);
      const dir = new THREE.Vector3(rnd(-1, 1), rnd(-0.4, 1.2), rnd(-1, 1)).normalize().multiplyScalar(rnd(0.35, 1) * speed);
      d.v.copy(dir);
      d.life = life * rnd(0.6, 1.2);
      d.max = d.life;
      d.g = gravity;
      d.color.copy(c).offsetHSL(rnd(-0.03, 0.03), 0, rnd(-0.1, 0.15));
    }
  }

  update(dt) {
    const pos = this.geo.attributes.position.array;
    const col = this.geo.attributes.color.array;
    for (let i = 0; i < this.count; i++) {
      const d = this.data[i];
      if (d.life <= 0) {
        if (pos[i * 3 + 1] !== -999) pos[i * 3 + 1] = -999;
        col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = 0;
        continue;
      }
      d.life -= dt;
      d.v.y -= d.g * dt;
      d.v.multiplyScalar(1 - 1.6 * dt);
      d.p.addScaledVector(d.v, dt);
      const a = clamp(d.life / d.max, 0, 1);
      pos[i * 3] = d.p.x; pos[i * 3 + 1] = d.p.y; pos[i * 3 + 2] = d.p.z;
      col[i * 3] = d.color.r * a * 1.3;
      col[i * 3 + 1] = d.color.g * a * 1.3;
      col[i * 3 + 2] = d.color.b * a * 1.3;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }
}
