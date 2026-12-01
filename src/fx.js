import * as THREE from 'three';
import { TEX } from './world.js';

/* ═══════════════════════════════════════════════════════════════
   전투 이펙트 — 검기 아크 · 검 궤적 · 타격 스파크 · 충격파 · 낙뢰
   ═══════════════════════════════════════════════════════════════ */
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rnd = (a = 0, b = 1) => a + Math.random() * (b - a);

export class FX {
  constructor(scene) {
    this.scene = scene;
    this.effects = [];
    this.trail = null;
    this.trailPoints = [];
    this.maxTrail = 26;
    this.pool = new ParticlePool(scene, 900);
    this.buildTrail();
  }

  buildTrail() {
    const geo = new THREE.BufferGeometry();
    const count = this.maxTrail * 2;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const idx = [];
    for (let i = 0; i < this.maxTrail - 1; i++) {
      const a = i * 2, b = i * 2 + 1, c = (i + 1) * 2, d = (i + 1) * 2 + 1;
      idx.push(a, b, c, b, d, c);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;
    this.scene.add(mesh);
    this.trail = mesh;
  }

  swordTrail(base, tip, active) {
    const pts = this.trailPoints;
    if (active) {
      pts.push({ b: base.clone(), t: tip.clone(), life: 0.16 });
    }
    for (const p of pts) p.life -= 1 / 60;
    while (pts.length && pts[0].life <= 0) pts.shift();
    while (pts.length > this.maxTrail) pts.shift();

    const geo = this.trail.geometry;
    const pos = geo.attributes.position.array;
    const col = geo.attributes.color.array;
    const n = pts.length;
    for (let i = 0; i < this.maxTrail; i++) {
      const p = pts[Math.min(i, Math.max(0, n - 1))];
      const a = i < n ? clamp(p.life / 0.16, 0, 1) : 0;
      const b = p ? p.b : base, t = p ? p.t : tip;
      pos[i * 6 + 0] = b.x; pos[i * 6 + 1] = b.y; pos[i * 6 + 2] = b.z;
      pos[i * 6 + 3] = t.x; pos[i * 6 + 4] = t.y; pos[i * 6 + 5] = t.z;
      const f = i < n ? (i / Math.max(1, n - 1)) * a : 0;
      // 하늘색 → 흰색 검기
      col[i * 6 + 0] = 0.55 + f * 0.45;
      col[i * 6 + 1] = 0.78 + f * 0.22;
      col[i * 6 + 2] = 1.0 * f + 0.2;
      col[i * 6 + 3] = 0.55 + f * 0.45;
      col[i * 6 + 4] = 0.78 + f * 0.22;
      col[i * 6 + 5] = 1.0 * f + 0.2;
      if (i >= n) { col[i * 6] = col[i * 6 + 3] = 0; col[i * 6 + 1] = col[i * 6 + 4] = 0; col[i * 6 + 2] = col[i * 6 + 5] = 0; }
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;
    geo.setDrawRange(0, Math.max(0, (n - 1) * 6));
  }

  slashArc(pos, yaw, { radius = 3, color = 0xd8ecff, heavy = false, index = 0 } = {}) {
    const inner = heavy ? radius * 0.28 : radius * 0.45;
    const geo = new THREE.RingGeometry(inner, radius, 40, 1, -Math.PI * 0.62, Math.PI * 1.24);
    const mat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.55, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(pos);
    m.rotation.x = -Math.PI / 2 + (heavy ? -0.55 : 0.12);
    m.rotation.z = 0;
    m.rotation.y = yaw - Math.PI / 2 + (index === 1 ? Math.PI : 0);
    if (heavy) m.position.y += 0.5;
    this.scene.add(m);
    const life = heavy ? 0.34 : 0.22;
    this.effects.push({
      obj: m, t: 0, life,
      update(e, dt) {
        const p = e.t / e.life;
        m.scale.setScalar(0.72 + p * 0.55);
        mat.opacity = (1 - p) * (heavy ? 0.6 : 0.5);
        if (heavy) m.position.y += dt * 0.6;
      },
      dispose: () => { this.scene.remove(m); geo.dispose(); mat.dispose(); },
    });
    // 잔상 한 겹
    const geo2 = geo.clone();
    const mat2 = mat.clone();
    mat2.opacity = 0.16;
    const m2 = m.clone();
    m2.material = mat2; m2.geometry = geo2;
    m2.scale.setScalar(1.18);
    m2.rotation.y += 0.1;
    this.scene.add(m2);
    this.effects.push({
      obj: m2, t: 0, life: life * 1.5,
      update(e) { mat2.opacity = (1 - e.t / e.life) * 0.14; m2.scale.setScalar(1.18 + e.t * 1.2); },
      dispose: () => { this.scene.remove(m2); geo2.dispose(); mat2.dispose(); },
    });
  }

  parryFlash(pos, yaw) {
    const geo = new THREE.RingGeometry(0.55, 1.5, 28, 1, -0.9, 1.8);
    const mat = new THREE.MeshBasicMaterial({ color: 0xbfe9ff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(pos);
    m.rotation.y = yaw;
    m.rotation.x = -0.2;
    this.scene.add(m);
    this.effects.push({
      obj: m, t: 0, life: 0.34,
      update(e) { const p = e.t / e.life; mat.opacity = (1 - p) * 0.9; m.scale.setScalar(1 + p * 0.8); },
      dispose: () => { this.scene.remove(m); geo.dispose(); mat.dispose(); },
    });
    this.pool.burst(pos, 0xbfe9ff, 26, 7, 0.35);
  }

  shockwave(pos, radius, color = 0xa8e8d0) {
    const geo = new THREE.RingGeometry(0.6, 1.0, 64);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.copy(pos);
    m.position.y += 0.08;
    this.scene.add(m);
    this.effects.push({
      obj: m, t: 0, life: 0.5,
      update(e) {
        const p = e.t / e.life;
        const s = 0.5 + p * radius;
        m.scale.setScalar(s);
        mat.opacity = (1 - p) * 0.6;
      },
      dispose: () => { this.scene.remove(m); geo.dispose(); mat.dispose(); },
    });
    // 수직 기둥
    const cg = new THREE.CylinderGeometry(radius * 0.32, radius * 0.55, 4.2, 24, 1, true);
    const cm = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.10, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    const col = new THREE.Mesh(cg, cm);
    col.position.copy(pos);
    col.position.y += 2.0;
    this.scene.add(col);
    this.effects.push({
      obj: col, t: 0, life: 0.6,
      update(e) { const p = e.t / e.life; cm.opacity = (1 - p) * 0.13; col.scale.set(1 + p * 0.2, 1, 1 + p * 0.2); },
      dispose: () => { this.scene.remove(col); cg.dispose(); cm.dispose(); },
    });
    this.pool.burst(pos, color, 40, 10, 0.6);
  }

  hitSpark(pos, color = 0xffe0a0, count = 14, power = 1) {
    this.pool.burst(pos, color, count, 6 * power, 0.25);
    const g = new THREE.RingGeometry(0.1, 0.34, 16);
    const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    const ring = new THREE.Mesh(g, m);
    ring.position.copy(pos);
    ring.lookAt(pos.clone().add(new THREE.Vector3(0, 0.2, 1)));
    this.scene.add(ring);
    this.effects.push({
      obj: ring, t: 0, life: 0.18,
      update(e) { const p = e.t / e.life; ring.scale.setScalar(1 + p * 4); m.opacity = (1 - p); },
      dispose: () => { this.scene.remove(ring); g.dispose(); m.dispose(); },
    });
  }

  dustBurst(pos, power = 1) {
    this.pool.burst(pos.clone().setY(pos.y + 0.1), 0xa89a80, Math.round(10 * power) + 6, 2.6 * power, 0.7, 1.6);
  }

  dashTrail(pos) {
    for (let i = 0; i < 5; i++) {
      const mat = new THREE.SpriteMaterial({ map: TEX.smoke, color: 0xdfe6ec, transparent: true, opacity: 0.18, depthWrite: false });
      const s = new THREE.Sprite(mat);
      s.position.copy(pos).add(new THREE.Vector3(rnd(-0.3, 0.3), rnd(-0.4, 0.4), rnd(-0.3, 0.3)));
      s.scale.setScalar(1.4);
      this.scene.add(s);
      const delay = i * 0.03;
      this.effects.push({
        obj: s, t: -delay, life: 0.4,
        update(e) { const p = clamp(e.t / e.life, 0, 1); mat.opacity = (1 - p) * 0.22; s.scale.setScalar(1.2 + p * 2.2); },
        dispose: () => { this.scene.remove(s); mat.dispose(); },
      });
    }
  }

  lightning(from, to) {
    const group = new THREE.Group();
    const mat = new THREE.LineBasicMaterial({ color: 0xdff2ff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
    const segs = 26;
    const pts = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const p = new THREE.Vector3().lerpVectors(from, to, t);
      const spread = Math.sin(t * Math.PI) * 2.4;
      p.x += rnd(-1, 1) * spread;
      p.z += rnd(-1, 1) * spread;
      pts.push(p);
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    group.add(new THREE.Line(geo, mat));
    // 굵은 심
    const g2 = new THREE.BufferGeometry().setFromPoints(pts.map((p) => p.clone().add(new THREE.Vector3(rnd(-0.12, 0.12), 0, rnd(-0.12, 0.12)))));
    const m2 = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
    group.add(new THREE.Line(g2, m2));
    // 가지
    for (let k = 0; k < 3; k++) {
      const idx = Math.floor(rnd(4, segs - 4));
      const start = pts[idx];
      const dir = new THREE.Vector3(rnd(-1, 1), rnd(-0.2, 1), rnd(-1, 1)).normalize().multiplyScalar(rnd(3, 7));
      const bp = [start, start.clone().add(dir), start.clone().add(dir.clone().multiplyScalar(1.7)).add(new THREE.Vector3(rnd(-2, 2), rnd(-1, 1), rnd(-2, 2)))];
      const bg = new THREE.BufferGeometry().setFromPoints(bp);
      group.add(new THREE.Line(bg, mat.clone()));
    }
    this.scene.add(group);
    this.effects.push({
      obj: group, t: 0, life: 0.42,
      update(e) {
        const p = e.t / e.life;
        mat.opacity = Math.max(0, 1 - p * 1.6);
        m2.opacity = Math.max(0, 1 - p * 1.4);
      },
      dispose: () => {
        this.scene.remove(group);
        group.traverse((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
      },
    });
    // 착탄 섬광
    const fm = new THREE.SpriteMaterial({ map: TEX.glow, color: 0xcfe8ff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
    const fl = new THREE.Sprite(fm);
    fl.position.copy(to);
    fl.position.y += 1.0;
    fl.scale.setScalar(9);
    this.scene.add(fl);
    this.effects.push({
      obj: fl, t: 0, life: 0.35,
      update(e) { const p = e.t / e.life; fm.opacity = (1 - p); fl.scale.setScalar(9 + p * 6); },
      dispose: () => { this.scene.remove(fl); fm.dispose(); },
    });
  }

  beamPillar(pos, color = 0xffd9a0) {
    const g = new THREE.CylinderGeometry(2.4, 3.6, 60, 24, 1, true);
    const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    const mesh = new THREE.Mesh(g, m);
    mesh.position.copy(pos);
    mesh.position.y += 30;
    this.scene.add(mesh);
    this.effects.push({
      obj: mesh, t: 0, life: 1.8,
      update(e) { const p = e.t / e.life; m.opacity = Math.sin(Math.min(1, p) * Math.PI) * 0.6; mesh.rotation.y += 0.02; },
      dispose: () => { this.scene.remove(mesh); g.dispose(); m.dispose(); },
    });
    this.pool.burst(pos, color, 80, 12, 1.2);
  }

  soulBurst(pos, color = 0xffb066) {
    this.pool.burst(pos, color, 30, 4.5, 0.8, 2.2);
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
  }
}

/* ── 입자 풀 ────────────────────────────────────────── */
class ParticlePool {
  constructor(scene, count) {
    this.count = count;
    this.data = [];
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const size = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      this.data.push({ life: 0, max: 1, v: new THREE.Vector3(), p: new THREE.Vector3(), size: 0.3, color: new THREE.Color() });
      pos[i * 3 + 1] = -999;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('psize', new THREE.BufferAttribute(size, 1));
    const mat = new THREE.PointsMaterial({
      size: 0.42, map: TEX.glow, vertexColors: true, transparent: true,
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
      col[i * 3] = d.color.r * a;
      col[i * 3 + 1] = d.color.g * a;
      col[i * 3 + 2] = d.color.b * a;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }
}
