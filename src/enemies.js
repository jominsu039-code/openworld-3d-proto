import * as THREE from 'three';
import { groundHeight, heightAt, TEX } from './world.js';

/* ═══════════════════════════════════════════════════════════════
   적 — 타락한 수호자 · 그림자 창병 · 제단의 수호신
   순찰 → 감지 → 접근 → 전조(빨간 텔레그래프) → 타격 → 경직
   ═══════════════════════════════════════════════════════════════ */
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
const TAU = Math.PI * 2;

const M = {
  stone: new THREE.MeshStandardMaterial({ color: 0x4d4a45, roughness: 0.9, flatShading: true }),
  stoneDark: new THREE.MeshStandardMaterial({ color: 0x35322e, roughness: 0.94, flatShading: true }),
  cloth: new THREE.MeshStandardMaterial({ color: 0x2b2b36, roughness: 0.95, side: THREE.DoubleSide }),
  clothRed: new THREE.MeshStandardMaterial({ color: 0x6d241f, roughness: 0.92, side: THREE.DoubleSide }),
  bone: new THREE.MeshStandardMaterial({ color: 0xb9ac92, roughness: 0.85 }),
  metal: new THREE.MeshStandardMaterial({ color: 0x8e959c, roughness: 0.42, metalness: 0.8 }),
  rust: new THREE.MeshStandardMaterial({ color: 0x6e5344, roughness: 0.7, metalness: 0.45 }),
  glowRed: new THREE.MeshStandardMaterial({ color: 0x2a0b08, emissive: 0xff3b1e, emissiveIntensity: 2.4, roughness: 0.5 }),
  glowEye: new THREE.MeshStandardMaterial({ color: 0x0a0a0a, emissive: 0xff5522, emissiveIntensity: 3.2 }),
  gold: new THREE.MeshStandardMaterial({ color: 0x9b7b3c, roughness: 0.4, metalness: 0.75 }),
};

const ENEMY_TYPES = {
  guardian: {
    name: '타락한 수호자', hp: 95, speed: 2.0, chaseSpeed: 3.5, damage: 14,
    windup: 0.78, active: 0.16, recover: 0.62, reach: 3.1, arc: 1.0, aggro: 24,
    radius: 0.55, height: 2.1, xp: 45, color: 0xff4a2a, scale: 1.0,
  },
  spear: {
    name: '그림자 창병', hp: 62, speed: 2.6, chaseSpeed: 4.9, damage: 11,
    windup: 0.54, active: 0.14, recover: 0.5, reach: 3.9, arc: 0.5, aggro: 27,
    radius: 0.48, height: 1.95, xp: 32, color: 0x77c8ff, scale: 1.0,
  },
  boss: {
    name: '제단의 수호신', hp: 420, speed: 2.2, chaseSpeed: 3.6, damage: 26,
    windup: 1.05, active: 0.26, recover: 0.95, reach: 5.8, arc: 1.6, aggro: 40,
    radius: 1.3, height: 3.6, xp: 260, color: 0xff3322, scale: 1.0, boss: true,
  },
};

/* ── 모델 ───────────────────────────────────────────── */
function makeGuardian() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const hips = new THREE.Group(); hips.position.y = 1.02; body.add(hips);
  hips.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 0.16, 4, 8), M.stoneDark));
  const torso = new THREE.Group(); torso.position.y = 0.12; hips.add(torso);
  const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.28, 0.72, 8), M.stone);
  chest.position.y = 0.34; chest.castShadow = true; torso.add(chest);
  // 갈라진 틈 (발광)
  for (let i = 0; i < 4; i++) {
    const crack = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.24 + Math.random() * 0.2, 0.02), M.glowRed);
    crack.position.set((Math.random() - 0.5) * 0.4, 0.2 + i * 0.13, 0.30);
    crack.rotation.z = (Math.random() - 0.5) * 0.8;
    torso.add(crack);
  }
  // 어깨
  for (const sx of [-1, 1]) {
    const pad = new THREE.Mesh(new THREE.DodecahedronGeometry(0.19, 0), M.stoneDark);
    pad.position.set(sx * 0.34, 0.62, 0);
    pad.castShadow = true;
    torso.add(pad);
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.28, 4), M.bone);
    spike.position.set(sx * 0.40, 0.78, 0);
    spike.rotation.z = sx * 0.5;
    torso.add(spike);
  }
  // 목·머리
  const head = new THREE.Group(); head.position.y = 0.78; torso.add(head);
  const skull = new THREE.Mesh(new THREE.IcosahedronGeometry(0.21, 0), M.bone);
  skull.scale.set(1, 1.05, 1.05); skull.castShadow = true; head.add(skull);
  const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.1, 0.2), M.stoneDark);
  jaw.position.set(0, -0.14, 0.04); head.add(jaw);
  for (const sx of [-1, 1]) {
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.34, 5), M.bone);
    horn.position.set(sx * 0.16, 0.14, -0.02);
    horn.rotation.z = sx * 0.55; horn.rotation.x = -0.15;
    head.add(horn);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 6), M.glowEye);
    eye.position.set(sx * 0.085, 0.02, 0.185);
    head.add(eye);
  }
  // 팔
  const makeArm = (sx) => {
    const sh = new THREE.Group(); sh.position.set(sx * 0.38, 0.56, 0); torso.add(sh);
    const up = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.3, 4, 6), M.stone);
    up.position.y = -0.2; up.castShadow = true; sh.add(up);
    const el = new THREE.Group(); el.position.y = -0.38; sh.add(el);
    const fo = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.28, 4, 6), M.stoneDark);
    fo.position.y = -0.18; fo.castShadow = true; el.add(fo);
    const hand = new THREE.Group(); hand.position.y = -0.36; el.add(hand);
    hand.add(new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.13, 0.10), M.bone));
    return { sh, el, hand };
  };
  const armR = makeArm(1), armL = makeArm(-1);
  // 대검
  const sword = new THREE.Group(); armR.hand.add(sword);
  sword.rotation.x = Math.PI;
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.30, 6), M.rust);
  sword.add(grip);
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.06, 0.08), M.rust);
  guard.position.y = 0.16; sword.add(guard);
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.20, 1.35, 0.045), M.metal);
  blade.position.y = 0.86; blade.castShadow = true; sword.add(blade);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.10, 0.2, 4), M.metal);
  tip.position.y = 1.62; tip.rotation.y = Math.PI / 4; sword.add(tip);
  // 다리
  const makeLeg = (sx) => {
    const hip = new THREE.Group(); hip.position.set(sx * 0.16, -0.06, 0); hips.add(hip);
    const th = new THREE.Mesh(new THREE.CapsuleGeometry(0.115, 0.34, 4, 6), M.stoneDark);
    th.position.y = -0.24; th.castShadow = true; hip.add(th);
    const kn = new THREE.Group(); kn.position.y = -0.5; hip.add(kn);
    const sh = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.32, 4, 6), M.stone);
    sh.position.y = -0.22; sh.castShadow = true; kn.add(sh);
    const ft = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.11, 0.30), M.stoneDark);
    ft.position.set(0, -0.44, 0.06); kn.add(ft);
    return { hip, kn };
  };
  const legR = makeLeg(1), legL = makeLeg(-1);
  // 허리 천
  const skirt = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.62, 8, 1, true), M.clothRed);
  skirt.position.y = -0.32; skirt.material.side = THREE.DoubleSide; hips.add(skirt);
  // 가슴 발광 코어
  const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.glow, color: 0xff4a2a, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false }));
  core.position.set(0, 0.42, 0.36); core.scale.setScalar(0.95);
  torso.add(core);
  return { root, body, hips, torso, head, armR, armL, legR, legL, sword, core, skirt };
}

function makeSpear() {
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const hips = new THREE.Group(); hips.position.y = 0.96; body.add(hips);
  hips.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.1, 4, 8), M.cloth));
  const torso = new THREE.Group(); torso.position.y = 0.1; hips.add(torso);
  const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.19, 0.62, 7), M.cloth);
  chest.position.y = 0.28; chest.castShadow = true; torso.add(chest);
  // 후드
  const head = new THREE.Group(); head.position.y = 0.66; torso.add(head);
  const hood = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.55, 7, 1, true), M.cloth);
  hood.position.y = 0.06; hood.material.side = THREE.DoubleSide; head.add(hood);
  const mask = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.26, 0.10), M.bone);
  mask.position.set(0, -0.04, 0.10); head.add(mask);
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.012, 0.02), M.glowEye);
    eye.position.set(sx * 0.05, 0.0, 0.16);
    head.add(eye);
  }
  const makeArm = (sx) => {
    const sh = new THREE.Group(); sh.position.set(sx * 0.26, 0.5, 0); torso.add(sh);
    const up = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.28, 4, 6), M.cloth);
    up.position.y = -0.17; sh.add(up);
    const el = new THREE.Group(); el.position.y = -0.32; sh.add(el);
    const fo = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.26, 4, 6), M.cloth);
    fo.position.y = -0.16; el.add(fo);
    const hand = new THREE.Group(); hand.position.y = -0.32; el.add(hand);
    return { sh, el, hand };
  };
  const armR = makeArm(1), armL = makeArm(-1);
  // 창
  const spear = new THREE.Group(); armR.hand.add(spear);
  spear.rotation.x = Math.PI;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 3.0, 6), M.rust);
  shaft.position.y = 0.6; spear.add(shaft);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.46, 4), M.metal);
  tip.position.y = 2.32; spear.add(tip);
  const tassel = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.22, 5, 1, true), M.clothRed);
  tassel.position.y = 2.02; tassel.material.side = THREE.DoubleSide; spear.add(tassel);
  const makeLeg = (sx) => {
    const hip = new THREE.Group(); hip.position.set(sx * 0.10, -0.04, 0); hips.add(hip);
    const th = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.3, 4, 6), M.cloth);
    th.position.y = -0.22; hip.add(th);
    const kn = new THREE.Group(); kn.position.y = -0.45; hip.add(kn);
    const sh = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.3, 4, 6), M.cloth);
    sh.position.y = -0.2; kn.add(sh);
    const ft = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.24), M.stoneDark);
    ft.position.set(0, -0.4, 0.05); kn.add(ft);
    return { hip, kn };
  };
  const legR = makeLeg(1), legL = makeLeg(-1);
  const skirt = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.7, 8, 1, true), M.cloth);
  skirt.position.y = -0.36; skirt.material.side = THREE.DoubleSide; hips.add(skirt);
  return { root, body, hips, torso, head, armR, armL, legR, legL, sword: spear, skirt };
}

function makeBoss() {
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const hips = new THREE.Group(); hips.position.y = 1.75; body.add(hips);
  hips.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.5, 0.3, 4, 10), M.stoneDark));
  const torso = new THREE.Group(); torso.position.y = 0.15; hips.add(torso);
  const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.5, 1.3, 9), M.stone);
  chest.position.y = 0.6; chest.castShadow = true; torso.add(chest);
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.2, 9), M.gold);
  belt.position.y = 0.02; torso.add(belt);
  for (let i = 0; i < 5; i++) {
    const crack = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.4 + Math.random() * 0.3, 0.03), M.glowRed);
    crack.position.set((Math.random() - 0.5) * 0.9, 0.3 + i * 0.18, 0.6);
    crack.rotation.z = (Math.random() - 0.5) * 0.9;
    torso.add(crack);
  }
  // 어깨 (거대)
  for (const sx of [-1, 1]) {
    const pad = new THREE.Mesh(new THREE.DodecahedronGeometry(0.34, 0), M.stoneDark);
    pad.position.set(sx * 0.72, 1.1, 0);
    pad.scale.set(1.2, 0.9, 1.1);
    pad.castShadow = true;
    torso.add(pad);
    for (let k = 0; k < 2; k++) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.10, 0.55, 4), M.bone);
      spike.position.set(sx * (0.80 + k * 0.1), 1.36, -0.06 + k * 0.14);
      spike.rotation.z = sx * (0.5 + k * 0.2);
      torso.add(spike);
    }
  }
  const head = new THREE.Group(); head.position.y = 1.42; torso.add(head);
  const skull = new THREE.Mesh(new THREE.DodecahedronGeometry(0.34, 0), M.bone);
  skull.scale.set(1, 1.1, 1.05); skull.castShadow = true; head.add(skull);
  const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.14, 0.26), M.stoneDark);
  jaw.position.set(0, -0.24, 0.10); head.add(jaw);
  for (let i = 0; i < 5; i++) {
    const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.12, 4), M.bone);
    tooth.position.set(-0.13 + i * 0.065, -0.18, 0.20);
    tooth.rotation.x = Math.PI;
    head.add(tooth);
  }
  for (const sx of [-1, 1]) {
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.85, 5), M.bone);
    horn.position.set(sx * 0.27, 0.36, -0.04);
    horn.rotation.z = sx * 0.62; horn.rotation.x = -0.28;
    head.add(horn);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.062, 8, 6), M.glowEye);
    eye.position.set(sx * 0.14, 0.04, 0.30);
    head.add(eye);
  }
  const makeArm = (sx) => {
    const sh = new THREE.Group(); sh.position.set(sx * 0.76, 1.0, 0); torso.add(sh);
    const up = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.5, 4, 7), M.stone);
    up.position.y = -0.32; up.castShadow = true; sh.add(up);
    const el = new THREE.Group(); el.position.y = -0.62; sh.add(el);
    const fo = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.48, 4, 7), M.stoneDark);
    fo.position.y = -0.30; fo.castShadow = true; el.add(fo);
    const hand = new THREE.Group(); hand.position.y = -0.62; el.add(hand);
    hand.add(new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.26, 0.22), M.bone));
    return { sh, el, hand };
  };
  const armR = makeArm(1), armL = makeArm(-1);
  // 대부
  const axe = new THREE.Group(); armR.hand.add(axe);
  axe.rotation.x = Math.PI;
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 2.3, 7), M.rust);
  handle.position.y = 0.5; axe.add(handle);
  const headBlade = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.09, 3, 1, false, 0, Math.PI * 0.66), M.metal);
  headBlade.position.set(0, 1.55, 0);
  headBlade.rotation.z = Math.PI;
  headBlade.rotation.x = Math.PI / 2;
  headBlade.castShadow = true;
  axe.add(headBlade);
  const spur = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.5, 4), M.metal);
  spur.position.set(0, 1.55, -0.45);
  spur.rotation.x = -Math.PI / 2;
  axe.add(spur);
  const makeLeg = (sx) => {
    const hip = new THREE.Group(); hip.position.set(sx * 0.28, -0.1, 0); hips.add(hip);
    const th = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.55, 4, 7), M.stoneDark);
    th.position.y = -0.4; th.castShadow = true; hip.add(th);
    const kn = new THREE.Group(); kn.position.y = -0.82; hip.add(kn);
    const sh = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.55, 4, 7), M.stone);
    sh.position.y = -0.36; sh.castShadow = true; kn.add(sh);
    const ft = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.5), M.stoneDark);
    ft.position.set(0, -0.68, 0.1); kn.add(ft);
    return { hip, kn };
  };
  const legR = makeLeg(1), legL = makeLeg(-1);
  const cape = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 2.0), M.clothRed);
  cape.position.set(0, 0.5, -0.5);
  cape.rotation.x = 0.1;
  cape.material.side = THREE.DoubleSide;
  torso.add(cape);
  return { root, body, hips, torso, head, armR, armL, legR, legL, sword: axe, skirt: cape };
}

/* ── 적 개체 ────────────────────────────────────────── */
export class Enemy {
  constructor(manager, type, x, z, opts = {}) {
    this.mgr = manager;
    this.type = type;
    const cfg = ENEMY_TYPES[type];
    this.cfg = cfg;
    this.isBoss = !!cfg.boss;
    this.name = cfg.name;
    this.hpMax = cfg.hp * (opts.hpScale || 1);
    this.hp = this.hpMax;
    this.alive = true;
    this.removed = false;
    this.state = 'patrol';
    this.stateT = 0;
    this.attackCd = 0;
    this.stagger = 0;
    this.flash = 0;
    this.deadT = 0;
    this.hitFlash = 0;
    this.vel = new THREE.Vector3();
    this.yaw = Math.random() * TAU;
    this.pos = new THREE.Vector3(x, groundHeight(x, z), z);
    this.home = new THREE.Vector3(x, 0, z);
    this.patrolAngle = Math.random() * TAU;
    this.bobPhase = Math.random() * TAU;
    this.phase2 = false;
    this.engaged = false;

    const built = type === 'boss' ? makeBoss() : type === 'spear' ? makeSpear() : makeGuardian();
    this.rig = built;
    this.root = built.root;
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
    this.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    manager.scene.add(this.root);

    // 그림자용 접지 원
    this.shadow = new THREE.Mesh(
      new THREE.CircleGeometry(this.isBoss ? 1.7 : 0.7, 16),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false })
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.copy(this.pos).setY(this.pos.y + 0.02);
    manager.scene.add(this.shadow);

    // 텔레그래프 (공격 전조)
    const tg = new THREE.RingGeometry(cfg.reach * 0.25, cfg.reach * 0.92, 24, 1, -cfg.arc / 2, cfg.arc);
    const tm = new THREE.MeshBasicMaterial({ color: 0xff2a12, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    this.tele = new THREE.Mesh(tg, tm);
    this.tele.rotation.x = -Math.PI / 2;
    this.tele.position.copy(this.pos).setY(this.pos.y + 0.06);
    this.tele.visible = false;
    manager.scene.add(this.tele);

    this.barPos = new THREE.Vector3();
    this._v = new THREE.Vector3();
    this._dir = new THREE.Vector3();
  }

  dispose() {
    this.mgr.scene.remove(this.root);
    this.mgr.scene.remove(this.shadow);
    this.mgr.scene.remove(this.tele);
    this.root.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); } });
    this.tele.geometry.dispose();
    this.tele.material.dispose();
    this.shadow.geometry.dispose();
    this.shadow.material.dispose();
    this.removed = true;
  }

  takeHit(damage, yawFrom, knock = 4, heavy = false) {
    if (!this.alive) return false;
    this.hp -= damage;
    this.hitFlash = 1;
    this.engaged = true;
    const dir = this._dir.set(Math.sin(yawFrom), 0, Math.cos(yawFrom));
    this.vel.addScaledVector(dir, knock * (heavy ? 1.4 : 1));
    if (!this.isBoss) {
      this.stagger = heavy ? 0.55 : 0.3;
      this.state = 'stagger';
      this.stateT = 0;
    } else if (heavy) {
      this.stagger = Math.max(this.stagger, 0.22);
    }
    // 피 격발
    const p = this.pos.clone().setY(this.pos.y + this.cfg.height * 0.6);
    this.mgr.fx.hitSpark(p, this.isBoss ? 0xff8855 : 0xffd2a0, heavy ? 22 : 12, heavy ? 1.4 : 1);
    this.mgr.hud.damageNumber(p.clone().setY(p.y + 0.4), damage, heavy ? 'crit' : '');
    this.mgr.audio.hit(heavy);
    if (this.isBoss && !this.phase2 && this.hp < this.hpMax * 0.5) {
      this.phase2 = true;
      this.mgr.onBossPhase2?.(this);
    }
    if (this.hp <= 0) {
      this.die();
      return true;
    }
    return false;
  }

  die() {
    this.alive = false;
    this.state = 'dead';
    this.stateT = 0;
    this.tele.visible = false;
    this.mgr.onEnemyKilled?.(this);
  }

  update(dt, player) {
    if (this.removed) return;
    const cfg = this.cfg;
    const t = (this.mgr.time += 0);

    if (!this.alive) {
      this.deadT += dt;
      // 쓰러지며 잦아들다 사라짐
      const p = clamp(this.deadT / 2.4, 0, 1);
      this.root.rotation.x = -Math.min(1.3, this.deadT * 2.2);
      this.root.position.y = this.pos.y - p * 0.8;
      this.root.traverse((o) => {
        if (o.isMesh && o.material && o.material.transparent !== undefined) {
          if (!o.material.__cloned) { o.material = o.material.clone(); o.material.__cloned = true; }
          o.material.transparent = true;
          o.material.opacity = 1 - p * 0.95;
        }
      });
      this.shadow.material.opacity = 0.28 * (1 - p);
      this.tele.visible = false;
      if (this.deadT > 2.5) this.dispose();
      return;
    }

    this.hitFlash = Math.max(0, this.hitFlash - dt * 5);
    this.attackCd = Math.max(0, this.attackCd - dt);
    this.stateT += dt;

    const toP = this._v.copy(player.pos).sub(this.pos);
    toP.y = 0;
    const dist = toP.length();
    const inAggro = dist < (this.isBoss ? cfg.aggro : cfg.aggro) && player.alive;

    if (inAggro) this.engaged = true;

    // 상태 머신
    if (this.stagger > 0) {
      this.stagger -= dt;
      this.state = 'stagger';
      this.vel.multiplyScalar(1 - Math.min(1, dt * 3));
    } else if (this.state === 'stagger') {
      this.state = 'chase';
      this.stateT = 0;
    }

    let moveSpeed = 0;
    let targetYaw = this.yaw;

    if (this.state === 'dead') {
      // handled above
    } else if (this.state === 'patrol') {
      this.patrolAngle += dt * 0.35;
      const px = this.home.x + Math.cos(this.patrolAngle * 0.7) * 5;
      const pz = this.home.z + Math.sin(this.patrolAngle * 0.9) * 5;
      const d = this._dir.set(px - this.pos.x, 0, pz - this.pos.z);
      if (d.length() > 0.6) {
        targetYaw = Math.atan2(d.x, d.z);
        moveSpeed = cfg.speed * 0.55;
      }
      if (inAggro) {
        this.state = 'chase';
        this.stateT = 0;
        this.mgr.onAggro?.(this);
      }
    } else if (this.state === 'chase') {
      targetYaw = Math.atan2(toP.x, toP.z);
      const stopDist = cfg.reach * 0.78;
      if (dist > stopDist) moveSpeed = cfg.chaseSpeed * (this.phase2 ? 1.25 : 1);
      // 공격
      const attackRange = cfg.reach * 0.95;
      if (dist < attackRange && this.attackCd <= 0 && this.stagger <= 0) {
        this.state = 'windup';
        this.stateT = 0;
        this.hasHit = false;
        this.tele.visible = true;
        this.mgr.onWindup?.(this);
      }
      if (!inAggro && dist > cfg.aggro * 1.6) { this.state = 'patrol'; this.stateT = 0; this.engaged = false; }
    } else if (this.state === 'windup') {
      targetYaw = Math.atan2(toP.x, toP.z);
      const windup = cfg.windup * (this.phase2 ? 0.78 : 1);
      const p = clamp(this.stateT / windup, 0, 1);
      this.tele.material.opacity = (0.22 + p * 0.55) * (0.6 + Math.sin(this.stateT * 22) * 0.25);
      this.tele.position.set(this.pos.x, this.pos.y + 0.06, this.pos.z);
      this.tele.rotation.z = -this.yaw - Math.PI / 2 + Math.PI / 2;
      this.tele.rotation.y = 0;
      this.tele.rotation.set(-Math.PI / 2, 0, -this.yaw + Math.PI / 2);
      if (p >= 1) {
        this.state = 'strike';
        this.stateT = 0;
        this.tele.visible = false;
        this.mgr.onStrike?.(this);
      }
    } else if (this.state === 'strike') {
      const strikeDur = cfg.active;
      if (!this.hasHit) {
        this.hasHit = true;
        // 실제 판정
        const facing = this._dir.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
        const dot = toP.clone().normalize().dot(facing);
        if (dist < cfg.reach + 0.6 && dot > Math.cos(cfg.arc / 2)) {
          player.takeDamage(cfg.damage * (this.phase2 ? 1.2 : 1), this.pos.clone(), { knock: this.isBoss ? 8 : 4.5 });
        }
        // 휘두름 이펙트
        const hp = this.pos.clone().setY(this.pos.y + cfg.height * 0.55);
        this.mgr.fx.slashArc(hp, this.yaw, { radius: cfg.reach * 0.9, color: cfg.color, heavy: this.isBoss });
        this.mgr.audio.swing(0);
        if (this.isBoss) {
          this.mgr.fx.shockwave(this.pos.clone().setY(this.pos.y + 0.1), 8, 0xff7744);
          this.mgr.audio.boom();
        }
      }
      if (this.stateT > strikeDur) { this.state = 'recover'; this.stateT = 0; }
    } else if (this.state === 'recover') {
      if (this.stateT > cfg.recover) {
        this.state = 'chase';
        this.stateT = 0;
        this.attackCd = 0.35 + Math.random() * 0.5 + (this.phase2 ? 0 : 0.4);
      }
    }

    // 이동
    if (moveSpeed > 0) {
      const dir = this._dir.set(Math.sin(targetYaw), 0, Math.cos(targetYaw));
      this.vel.x = damp(this.vel.x, dir.x * moveSpeed, 5, dt);
      this.vel.z = damp(this.vel.z, dir.z * moveSpeed, 5, dt);
    } else {
      this.vel.x = damp(this.vel.x, 0, 6, dt);
      this.vel.z = damp(this.vel.z, 0, 6, dt);
    }

    // 적끼리 밀어내기
    for (const o of this.mgr.list) {
      if (o === this || !o.alive) continue;
      const dx = this.pos.x - o.pos.x, dz = this.pos.z - o.pos.z;
      const d = Math.hypot(dx, dz);
      const min = cfg.radius + o.cfg.radius;
      if (d < min && d > 0.001) {
        this.vel.x += (dx / d) * (min - d) * 4 * dt;
        this.vel.z += (dz / d) * (min - d) * 4 * dt;
      }
    }

    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.mgr.world.resolveCollision(this.pos, cfg.radius * 0.8);
    this.pos.y = damp(this.pos.y, groundHeight(this.pos.x, this.pos.z), 12, dt);

    // 회전
    let dyaw = ((targetYaw - this.yaw + Math.PI * 3) % TAU) - Math.PI;
    this.yaw += dyaw * Math.min(1, dt * (this.state === 'chase' ? 7 : 4));
    this.root.rotation.y = this.yaw;
    this.root.position.copy(this.pos);
    this.shadow.position.set(this.pos.x, this.pos.y + 0.02, this.pos.z);
    this.tele.position.set(this.pos.x, this.pos.y + 0.06, this.pos.z);

    // 애니메이션
    this.animate(dt, moveSpeed);

    // 표시용
    this.barPos.set(this.pos.x, this.pos.y + cfg.height + 0.45, this.pos.z);
    this.viewDist = dist;
  }

  animate(dt, moveSpeed) {
    const R = this.rig;
    const spd = moveSpeed / this.cfg.chaseSpeed;
    const moving = moveSpeed > 0.2;
    this.bobPhase += dt * (4 + spd * 7);

    let trx = 0, tlx = 0, srx = 0, slx = 0, arx = -0.2, alx = -0.2, frx = -0.5, flx = -0.5, lean = 0.03, bob = 0;
    const ph = this.bobPhase;

    if (moving) {
      trx = -Math.sin(ph) * 0.5 * (0.4 + spd);
      tlx = Math.sin(ph) * 0.5 * (0.4 + spd);
      srx = Math.max(0, Math.sin(ph + 1)) * 0.9;
      slx = Math.max(0, Math.sin(ph + 1 + Math.PI)) * 0.9;
      arx = -0.2 - Math.sin(ph) * 0.2;
      alx = -0.2 + Math.sin(ph) * 0.2;
      lean = 0.05 + spd * 0.1;
      bob = Math.abs(Math.sin(ph)) * 0.03;
    }

    if (this.state === 'windup') {
      const p = clamp(this.stateT / this.cfg.windup, 0, 1);
      arx = -0.4 - p * 2.4;
      frx = -0.3 - p * 0.5;
      alx = -0.5 - p * 1.2;
      lean = -0.12 - p * 0.1;
      trx = -0.3; tlx = 0.25;
    } else if (this.state === 'strike') {
      const p = clamp(this.stateT / this.cfg.active, 0, 1);
      arx = -2.8 + p * 2.9;
      frx = -0.8 + p * 0.6;
      alx = -1.7 + p * 1.6;
      lean = -0.22 + p * 0.5;
      trx = -0.45; tlx = 0.4;
    } else if (this.state === 'stagger') {
      lean = -0.3 * Math.min(1, this.stagger * 3);
      arx = 0.4; alx = 0.4;
      trx = 0.2; tlx = -0.2;
      bob = -0.04;
    } else if (this.state === 'dead') {
      lean = -1.2;
    }

    // 히트 플래시
    if (this.hitFlash > 0) {
      lean += Math.sin(this.hitFlash * 40) * 0.05;
    }

    R.body.position.y = bob;
    R.body.rotation.x = damp(R.body.rotation.x, lean, 12, dt);
    R.body.rotation.z = damp(R.body.rotation.z, this.hitFlash * 0.08, 10, dt);
    R.armR.sh.rotation.set(damp(R.armR.sh.rotation.x, arx, 14, dt), 0, 0.1);
    R.armR.el.rotation.x = damp(R.armR.el.rotation.x, frx, 12, dt);
    R.armL.sh.rotation.set(damp(R.armL.sh.rotation.x, alx, 14, dt), 0, -0.1);
    R.armL.el.rotation.x = damp(R.armL.el.rotation.x, flx, 12, dt);
    R.legR.hip.rotation.x = damp(R.legR.hip.rotation.x, trx, 12, dt);
    R.legL.hip.rotation.x = damp(R.legL.hip.rotation.x, tlx, 12, dt);
    R.legR.kn.rotation.x = damp(R.legR.kn.rotation.x, srx, 12, dt);
    R.legL.kn.rotation.x = damp(R.legL.kn.rotation.x, slx, 12, dt);
    R.torso.rotation.y = damp(R.torso.rotation.y, Math.sin(ph) * 0.06, 8, dt);

    if (this.isBoss && this.rig.core === undefined) {
      // 보스 상시 발광 흔들림
    }
    if (this.rig.core) {
      this.rig.core.material.color.setHex(this.state === 'windup' ? 0xff2a10 : 0xff4a2a);
      this.rig.core.scale.setScalar(1.0 + Math.sin(ph * 2) * 0.1);
    }
  }
}

/* ═══════════════════════════════════════════════════════ */
export class EnemyManager {
  constructor({ scene, world, fx, hud, audio, player }) {
    this.scene = scene;
    this.world = world;
    this.fx = fx;
    this.hud = hud;
    this.audio = audio;
    this.player = player;
    this.list = [];
    this.time = 0;
    this.guardianKills = 0;
    this.guardianTotal = 0;
    this.bossUnsealed = false;
    this.boss = null;
    this.bossAwake = false;
    this.onEnemyKilled = null;
    this.onAggro = null;
    this.onWindup = null;
    this.onStrike = null;
    this.onBossPhase2 = null;
  }

  spawnAll() {
    const S = [
      ['guardian', 31, 27], ['guardian', -68, 36], ['guardian', -98, 12], ['guardian', -58, 62],
      ['spear', 68, 8], ['spear', 96, 34], ['spear', 116, 10], ['spear', -30, 44],
    ];
    for (const [type, x, z] of S) this.list.push(new Enemy(this, type, x, z));
    this.guardianTotal = this.list.filter((e) => e.type === 'guardian').length;

    this.boss = new Enemy(this, 'boss', 0, -135);
    this.boss.root.visible = false;
    this.boss.shadow.visible = false;
    this.list.push(this.boss);
  }

  reset() {
    for (const e of [...this.list]) { if (!e.removed) e.dispose(); }
    this.list.length = 0;
    this.guardianKills = 0;
    this.bossUnsealed = false;
    this.bossAwake = false;
    this.spawnAll();
  }

  aliveGuardians() {
    return this.list.filter((e) => e.type === 'guardian' && e.alive);
  }

  unsealBoss() {
    if (this.bossUnsealed) return;
    this.bossUnsealed = true;
    this.boss.root.visible = true;
    this.boss.shadow.visible = true;
    this.world.setAltarUnlocked(true);
    this.fx.beamPillar(new THREE.Vector3(0, 16, -135), 0xffd9a0);
    this.audio.unlock();
    this.audio.roar();
  }

  wakeBoss() {
    if (this.bossAwake || !this.bossUnsealed) return;
    this.bossAwake = true;
    this.boss.engaged = true;
    this.boss.state = 'chase';
    this.audio.roar();
    this.hud.showBoss(this.boss);
  }

  /* 전방 부채꼴 판정 */
  hitArc(origin, radius, halfAngle, damage, yaw, knockback = 4, heavy = false, allAround = false) {
    const facing = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    let count = 0;
    const hits = [];
    for (const e of this.list) {
      if (!e.alive) continue;
      const dx = e.pos.x - origin.x, dz = e.pos.z - origin.z;
      const d = Math.hypot(dx, dz);
      if (d > radius + e.cfg.radius) continue;
      if (!allAround) {
        const dot = (dx * facing.x + dz * facing.z) / (d || 1);
        if (dot < Math.cos(halfAngle)) continue;
      }
      const killed = e.takeHit(damage, yaw, knockback, heavy);
      count++;
      hits.push({ enemy: e, killed });
      this.fx.hitSpark(new THREE.Vector3(e.pos.x, e.pos.y + e.cfg.height * 0.55, e.pos.z), heavy ? 0xffc078 : 0xffe6c0, heavy ? 16 : 9, heavy ? 1.4 : 0.9);
    }
    return { count, hits };
  }

  hitSphere(center, radius, damage, heavy = false) {
    let count = 0;
    const hits = [];
    for (const e of this.list) {
      if (!e.alive) continue;
      const d = Math.hypot(e.pos.x - center.x, e.pos.z - center.z);
      if (d > radius + e.cfg.radius) continue;
      const yaw = Math.atan2(e.pos.x - center.x, e.pos.z - center.z);
      const killed = e.takeHit(damage, yaw, 9, heavy);
      count++; hits.push({ enemy: e, killed });
    }
    return { count, hits };
  }

  update(dt) {
    this.time += dt;
    for (const e of this.list) e.update(dt, this.player);
    // 제단 근처에 오면 보스 각성
    if (this.bossUnsealed && !this.bossAwake && this.player.alive) {
      if (Math.hypot(this.player.pos.x - this.boss.pos.x, this.player.pos.z - this.boss.pos.z) < 34) this.wakeBoss();
    }
    if (this.bossAwake && this.boss.alive) this.hud.showBoss(this.boss);
    if (this.bossAwake && !this.boss.alive) this.hud.hideBoss();
  }

  get bossRatio() {
    return this.boss ? clamp(this.boss.hp / this.boss.hpMax, 0, 1) : 1;
  }
}
