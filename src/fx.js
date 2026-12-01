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
  constructor(scene, camera = null) {
    this.scene = scene;
    this.camera = camera;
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

  /* 검기 초승달 — 세 겹의 곡면 궤적 (Slash Arc Mesh) + 베기 스파크 */
  slashArc(pos, yaw, { radius = 3, color = 0xd8ecff, heavy = false, index = 0 } = {}) {
    radius *= 0.38;
    const group = new THREE.Group();
    const layers = [];
    const ARCS = [1.0, 1.035, 1.07];
    for (let L = 0; L < 3; L++) {
      const R = radius * ARCS[L];
      const inner = R * (heavy ? 0.78 : 0.84);
      const span = (heavy ? 1.30 : 1.02) * (1 - L * 0.02);
      const start = heavy ? -span / 2 + 0.42 : -span / 2;
      const geo = new THREE.RingGeometry(inner, R, 72, 3, start, span);
      // 정점 색 — 양 끝은 사라지고 가운데가 밝은 검기
      const p = geo.attributes.position;
      const colors = new Float32Array(p.count * 3);
      const base = new THREE.Color(color);
      const white = new THREE.Color(0xffffff);
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i);
        const rr = Math.hypot(x, y);
        const ang = Math.atan2(y, x);
        const k = clamp((ang + span * 0.62) / (span * 1.24), 0, 1);
        const fade = Math.pow(Math.sin(k * Math.PI), L === 2 ? 0.45 : 0.8);
        const edge = clamp((rr - inner) / Math.max(0.001, R - inner), 0, 1);
        const c = base.clone().lerp(white, L === 2 ? 0.55 + edge * 0.45 : edge * 0.35);
        colors[i * 3] = c.r * (0.3 + fade * 0.7);
        colors[i * 3 + 1] = c.g * (0.3 + fade * 0.7);
        colors[i * 3 + 2] = c.b * (0.3 + fade * 0.7);
      }
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      const mat = new THREE.MeshBasicMaterial({
        vertexColors: true, transparent: true,
        opacity: L === 0 ? 0.30 : L === 1 ? 0.36 : 0.48,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
      });
      const m = new THREE.Mesh(geo, mat);
      // 가로 베기 — 수평 검기 고리 / 내려 베기 — 카메라 평면의 세로 초승달
      if (heavy) {
        const roll = Math.PI * (0.5 + L * 0.03);
        if (this.camera) {
          m.quaternion.copy(this.camera.quaternion)
            .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), roll));
        } else {
          m.rotation.set(0, yaw, roll);
        }
      } else {
        const facing = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
        const side = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
        const up = new THREE.Vector3(0, 1, 0);
        const b = new THREE.Matrix4().makeBasis(facing, side.multiplyScalar(index === 1 ? -1 : 1), up.clone().applyAxisAngle(facing, 0.18 + L * 0.05));
        m.quaternion.setFromRotationMatrix(b);
      }
      // 플레이어 앞쪽으로 살짝 밀어 검 끝 궤적에 맞춘다
      const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
      m.position.copy(pos).addScaledVector(fwd, radius * 0.55).setY(pos.y + (heavy ? 0.12 : 0.10) + L * 0.04);
      m.renderOrder = 7 + L;
      group.add(m);
      layers.push({ m, mat, geo, L });
    }
    this.scene.add(group);
    // 궤적을 따라 튀는 스파크
    const dir = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const side = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    for (let s = 0; s < (heavy ? 4 : 3); s++) {
      const a = (s / 3 - 0.5) * (heavy ? 1.3 : 0.9);
      const p = pos.clone()
        .addScaledVector(dir, Math.cos(a) * radius * 0.75)
        .addScaledVector(side, Math.sin(a) * radius * 0.75);
      p.y += (heavy ? 0.3 : 0.15) + Math.random() * 0.6;
      this.pool.burst(p, heavy ? 0xffd9a0 : 0xcfe8ff, heavy ? 9 : 5, heavy ? 7 : 4.5, 0.26);
    }
    const life = heavy ? 0.3 : 0.2;
    this.effects.push({
      obj: group, t: 0, life,
      update(e) {
        const q = e.t / e.life;
        for (const { m, mat, L } of layers) {
          m.scale.setScalar(0.86 + q * (0.36 + L * 0.05));
          mat.opacity = (1 - q) * (L === 0 ? 0.3 : L === 1 ? 0.38 : 0.52);
        }
      },
      dispose: () => {
        this.scene.remove(group);
        for (const { mat, geo } of layers) { geo.dispose(); mat.dispose(); }
      },
    });
  }

  /* 패링 — 황금빛 원형 파동 · 충격 별 · 카메라 펀치 */
  parryFlash(pos, yaw) {
    const group = new THREE.Group();
    const parts = [];
    // 1) 정면으로 터지는 황금 반원 파동
    for (const [r0, r1, op, life] of [[0.34, 0.66, 0.9, 0.32], [0.6, 0.82, 0.55, 0.40], [0.14, 0.36, 1.0, 0.2]]) {
      const geo = new THREE.RingGeometry(r0, r1, 40, 1, -1.05, 2.1);
      const mat = new THREE.MeshBasicMaterial({
        color: r1 > 1 ? 0xffdf9a : 0xfff2c8, transparent: true, opacity: op,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
      });
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(pos);
      m.rotation.set(-0.18, yaw, 0);
      m.rotation.order = 'YXZ';
      m.renderOrder = 8;
      group.add(m);
      parts.push({ m, mat, geo, op, life });
    }
    // 2) 수평으로 퍼지는 금빛 고리
    {
      const geo = new THREE.RingGeometry(0.7, 1.0, 56);
      const mat = new THREE.MeshBasicMaterial({
        map: softRing(), color: 0xffca66, transparent: true, opacity: 0.9,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(pos).setY(pos.y - 0.25);
      m.rotation.x = -Math.PI / 2;
      group.add(m);
      parts.push({ m, mat, geo, op: 0.9, life: 0.5 });
    }
    // 3) 충격 별 — 십자 섬광
    {
      const g = new THREE.PlaneGeometry(1.15, 1.15);
      const mat = new THREE.MeshBasicMaterial({
        map: TEX.glow, color: 0xfff0c0, transparent: true, opacity: 1,
        blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const m = new THREE.Mesh(g, mat);
      m.position.copy(pos);
      m.lookAt(pos.clone().add(new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw))));
      group.add(m);
      parts.push({ m, mat, geo: g, op: 1, life: 0.18, star: true });
    }
    this.scene.add(group);
    this.effects.push({
      obj: group, t: 0, life: 0.5,
      update(e) {
        const q = e.t / e.life;
        for (const P of parts) {
          if (P.star) {
            P.m.scale.setScalar(0.6 + q * 2.4);
            P.mat.opacity = Math.max(0, 1 - q * 3);
          } else {
            P.m.scale.setScalar(1 + q * 1.15);
            P.mat.opacity = Math.max(0, P.op * (1 - q));
          }
        }
      },
      dispose: () => {
        this.scene.remove(group);
        for (const P of parts) { P.geo.dispose(); P.mat.dispose(); }
      },
    });
    this.pool.burst(pos, 0xffd27a, 26, 8, 0.4, 1.1);
    this.pool.burst(pos, 0xfff6dc, 16, 13, 0.24, 0.6);
    this.groundRing(pos.clone().setY(pos.y - 1.2), 1.7, 0xffc56a, 0.45);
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
    this.pool.burst(pos, color, Math.round(count * 0.7), 6 * power, 0.28);
    this.pool.burst(pos, 0xffffff, Math.round(count * 0.25), 3.4 * power, 0.15);
    const g = new THREE.RingGeometry(0.12, 0.36, 20);
    const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    const ring = new THREE.Mesh(g, m);
    ring.position.copy(pos);
    ring.lookAt(pos.clone().add(new THREE.Vector3(0, 0.2, 1)));
    this.scene.add(ring);
    this.effects.push({
      obj: ring, t: 0, life: 0.2,
      update(e) { const p = e.t / e.life; ring.scale.setScalar(1 + p * 2.4); m.opacity = (1 - p) * 0.7; },
      dispose: () => { this.scene.remove(ring); g.dispose(); m.dispose(); },
    });
    // 파편
    const flash = new THREE.Sprite(new THREE.SpriteMaterial({
      map: TEX.glow, color, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    flash.position.copy(pos);
    flash.scale.setScalar(0.42 * power);
    this.scene.add(flash);
    this.effects.push({
      obj: flash, t: 0, life: 0.14,
      update(e) { const p = e.t / e.life; flash.scale.setScalar(0.62 + p * 1.0); flash.material.opacity = (1 - p) * 0.5; },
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

  /* 뇌명 참 — 굵은 3D 지그재그 번개 아크 + 가지 · 착탄 충격파 */
  lightning(from, to) {
    const group = new THREE.Group();
    const mats = [];
    const geos = [];
    const boltMat = (color, op) => {
      const m = new THREE.MeshBasicMaterial({
        color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false,
      });
      m.userData.baseOpacity = op;
      mats.push(m);
      return m;
    };
    const jaggedPath = (a, b, segs, spread, jitter = 1) => {
      const pts = [];
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const p = new THREE.Vector3().lerpVectors(a, b, t);
        const s2 = Math.sin(t * Math.PI) * spread + 0.12;
        const zig = (i % 2 === 0 ? 1 : -1) * jitter * (spread * 0.42);
        p.x += rnd(-1, 1) * s2 + zig;
        p.z += rnd(-1, 1) * s2 - zig * 0.6;
        pts.push(p);
      }
      return pts;
    };
    const addBolt = (pts, radius, color, opacity) => {
      const curve = new THREE.CatmullRomCurve3(pts);
      const g = new THREE.TubeGeometry(curve, Math.max(10, pts.length * 2), radius, 6, false);
      const m = new THREE.Mesh(g, boltMat(color, opacity));
      m.renderOrder = 9;
      group.add(m);
      geos.push(g);
    };
    // 본 줄기 — 굵고 푸른 심 + 주변 광
    const main = jaggedPath(from, to, 26, 2.4, 1);
    addBolt(main, 0.46, 0x4a8fe0, 0.12);
    addBolt(main, 0.20, 0x9fd0ff, 0.32);
    addBolt(main, 0.075, 0xe8f6ff, 0.55);
    addBolt(main, 0.028, 0xffffff, 0.92);
    // 곁가지 — 줄기에서 뻗어 나가는 잔불
    for (let k = 0; k < 7; k++) {
      const i0 = 3 + Math.floor(rnd(0, 18));
      const start = main[i0].clone();
      const dir = new THREE.Vector3(rnd(-1, 1), rnd(-0.3, 0.6), rnd(-1, 1)).normalize().multiplyScalar(rnd(2.5, 7));
      const branch = jaggedPath(start, start.clone().add(dir), 8, 0.9, 1.6);
      addBolt(branch, 0.045, 0xbfe2ff, 0.62);
    }
    this.scene.add(group);
    this.effects.push({
      obj: group, t: 0, life: 0.42,
      update(e) {
        const p = e.t / e.life;
        const k = Math.max(0, 1 - p * 1.6);
        for (const m of mats) m.opacity = m.userData.baseOpacity * k;
      },
      dispose: () => { this.scene.remove(group); for (const g of geos) g.dispose(); for (const m of mats) m.dispose(); },
    });
    // 착탄 — 섬광 기둥 · 충격파 링 · 지면 균열
    const fm = new THREE.SpriteMaterial({
      map: TEX.glow, color: 0xd6ecff, transparent: true, opacity: 1,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const fl = new THREE.Sprite(fm);
    fl.position.copy(to).setY(to.y + 1.0);
    fl.scale.setScalar(3.2);
    this.scene.add(fl);
    this.effects.push({
      obj: fl, t: 0, life: 0.30,
      update(e) { const p = e.t / e.life; fm.opacity = 0.85 * (1 - p); fl.scale.setScalar(3.2 + p * 2.6); },
      dispose: () => { this.scene.remove(fl); fm.dispose(); },
    });
    this.groundCracks(to, 5.2, 0x9fd8ff, 0.9);
    this.groundRing(to.clone().setY(to.y + 0.08), 2.2, 0xcfe8ff, 0.35);
    this.pool.burst(to.clone().setY(to.y + 0.3), 0xbfe4ff, 34, 10, 0.45, 1.4);
  }

  /* 지면 균열 — 발광하는 방사형 갈림 (검진·낙뢰의 여파) */
  groundCracks(pos, radius = 4, color = 0xffb066, dur = 1.4) {
    const geo = new THREE.PlaneGeometry(radius * 2, radius * 2);
    const mat = new THREE.MeshBasicMaterial({
      map: TEX.crack, color, transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = Math.random() * Math.PI * 2;
    m.position.copy(pos).setY(pos.y + 0.07);
    m.renderOrder = 3;
    this.scene.add(m);
    this.effects.push({
      obj: m, t: 0, life: dur,
      update(e) {
        const p = e.t / e.life;
        const grow = Math.min(1, p * 4);
        m.scale.setScalar(0.45 + grow * 0.65);
        mat.opacity = Math.pow(1 - p, 1.6) * 0.95;
      },
      dispose: () => { this.scene.remove(m); geo.dispose(); mat.dispose(); },
    });
    // 파편이 튀어 오르는 흙먼지
    this.pool.burst(pos.clone().setY(pos.y + 0.2), 0x9a8567, 26, 5.5, 0.7, 1.6);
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
    mat.color.setHex(0x7ff0d0);
    this.scene.add(m);
    this.effects.push({
      obj: m, t: 0, life: 1.5,
      update(e) {
        const p = e.t / e.life;
        m.rotation.z = -p * Math.PI * 1.6;
        m.scale.setScalar(0.35 + p * 0.6);
        mat.opacity = Math.sin(Math.min(1, p * 1.4) * Math.PI) * 0.55;
      },
      dispose: () => { this.scene.remove(m); geo.dispose(); mat.dispose(); },
    });
  }

  /* 태극 검진 — 음양 회전 + 룬 링 + 지면 균열 + 검기 기둥 */
  taijiBurst(pos) {
    // 땅에서 솟는 룬 문자 고리
    {
      const geo = new THREE.PlaneGeometry(15, 15);
      const mat = new THREE.MeshBasicMaterial({
        map: TEX.runeRing, color: 0x9fffe0, transparent: true, opacity: 0.7,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      });
      const m = new THREE.Mesh(geo, mat);
      m.rotation.x = -Math.PI / 2;
      m.position.copy(pos).setY(pos.y + 0.16);
      m.renderOrder = 4;
      this.scene.add(m);
      this.effects.push({
        obj: m, t: 0, life: 0.9,
        update(e) {
          const p = e.t / e.life;
          m.rotation.z = -p * 2.6;
          m.scale.setScalar(0.5 + p * 0.85);
          mat.opacity = Math.sin(Math.min(1, p * 1.3) * Math.PI) * 0.8;
        },
        dispose: () => { this.scene.remove(m); geo.dispose(); mat.dispose(); },
      });
    }
    this.groundCracks(pos, 7.5, 0x8fffd0, 1.6);
    this.groundRing(pos.clone().setY(pos.y + 0.1), 3.2, 0xbfffe8, 0.5);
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
