import * as THREE from 'three';
import { groundHeight, heightAt, POND, POND_Y } from './world.js';

/* ═══════════════════════════════════════════════════════════════
   검객 — 절차적 무사 모델 + 3C 컨트롤러 + 프레임 데이터 전투
   ═══════════════════════════════════════════════════════════════ */

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));

export const ATTACKS = [
  { name: '가로 베기', startup: 0.14, active: 0.10, recover: 0.26, damage: 17, reach: 3.0, arc: 1.30, lunge: 1.8, shake: 0.10 },
  { name: '역 베기', startup: 0.11, active: 0.09, recover: 0.28, damage: 19, reach: 3.1, arc: 1.40, lunge: 2.2, shake: 0.12 },
  { name: '내려 베기', startup: 0.20, active: 0.12, recover: 0.44, damage: 36, reach: 3.3, arc: 1.55, lunge: 3.4, shake: 0.26, heavy: true },
];

const BASE_POSE = {
  bob: 0, lean: 0, side: 0,
  hx: 0, hy: 0, hz: 0,
  tx: 0, ty: 0, tz: 0,
  ndx: 0, ndy: 0, ndz: 0,
  arx: 0, ary: 0, arz: 0.10, frx: -0.20,
  alx: 0, aly: 0, alz: -0.10, flx: -0.20,
  trx: 0, trz: 0.02, srx: 0.06,
  tlx: 0, tlz: -0.02, slx: 0.06,
};

/* ── 절차적 검객 모델 ───────────────────────────────── */
function buildSwordsman() {
  const skin = new THREE.MeshStandardMaterial({ color: 0xe0b591, roughness: 0.8 });
  const robe = new THREE.MeshStandardMaterial({ color: 0x3b5273, roughness: 0.86 });
  const robeDark = new THREE.MeshStandardMaterial({ color: 0x27313f, roughness: 0.9 });
  const sash = new THREE.MeshStandardMaterial({ color: 0xb54b33, roughness: 0.84, side: THREE.DoubleSide });
  const hair = new THREE.MeshStandardMaterial({ color: 0x15181e, roughness: 0.72 });
  const leather = new THREE.MeshStandardMaterial({ color: 0x4a3728, roughness: 0.82 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xc9d2da, roughness: 0.24, metalness: 0.92 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xa8842f, roughness: 0.35, metalness: 0.8 });
  const wrap = new THREE.MeshStandardMaterial({ color: 0x2a2f38, roughness: 0.9 });

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const hips = new THREE.Group();
  hips.position.y = 0.94;
  body.add(hips);

  // 골반
  const pelvis = new THREE.Mesh(new THREE.CapsuleGeometry(0.155, 0.1, 4, 10), robe);
  pelvis.scale.set(1.15, 1, 0.85);
  pelvis.castShadow = true;
  hips.add(pelvis);

  // 허리띠
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.245, 0.235, 0.11, 12), sash);
  belt.position.y = 0.08;
  belt.castShadow = true;
  hips.add(belt);

  // 치마
  const skirt = new THREE.Group();
  skirt.position.y = 0.03;
  hips.add(skirt);
  const skirtMesh = new THREE.Mesh(new THREE.ConeGeometry(0.30, 0.62, 12, 1, true), robeDark);
  skirtMesh.position.y = -0.30;
  skirtMesh.material.side = THREE.DoubleSide;
  skirtMesh.castShadow = true;
  skirt.add(skirtMesh);
  // 치마 갈라진 자락
  for (const sx of [-1, 1]) {
    const flap = new THREE.Mesh(new THREE.PlaneGeometry(0.20, 0.52), robeDark);
    flap.position.set(sx * 0.13, -0.32, 0.16);
    flap.rotation.set(0.14, sx * 0.22, sx * 0.10);
    flap.material.side = THREE.DoubleSide;
    flap.castShadow = true;
    skirt.add(flap);
  }

  // 상체
  const torso = new THREE.Group();
  torso.position.y = 0.10;
  hips.add(torso);
  const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.235, 0.20, 0.50, 10), robe);
  chest.position.y = 0.25;
  chest.scale.z = 0.78;
  chest.castShadow = true;
  torso.add(chest);
  // 흉갑
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.243, 0.215, 0.28, 10, 1, true), leather);
  plate.position.y = 0.30;
  plate.scale.z = 0.80;
  plate.material.side = THREE.DoubleSide;
  torso.add(plate);
  // 금 장식
  const trim = new THREE.Mesh(new THREE.TorusGeometry(0.225, 0.012, 6, 16, Math.PI * 2), brass);
  trim.rotation.x = Math.PI / 2;
  trim.position.y = 0.16;
  trim.scale.z = 0.82;
  torso.add(trim);
  // 어깨 천
  for (const sx of [-1, 1]) {
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.30, 0.55), robe);
    cloth.position.set(sx * 0.22, 0.22, 0.02);
    cloth.rotation.set(0, sx * 0.15, sx * 0.06);
    cloth.material.side = THREE.DoubleSide;
    cloth.castShadow = true;
    torso.add(cloth);
  }

  // 목 · 머리
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, 0.11, 8), skin);
  neck.position.y = 0.52;
  neck.castShadow = true;
  torso.add(neck);

  const head = new THREE.Group();
  head.position.y = 0.60;
  torso.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.135, 16, 12), skin);
  skull.position.y = 0.06;
  skull.scale.set(0.94, 1.06, 0.98);
  skull.castShadow = true;
  head.add(skull);
  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.141, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), hair);
  hairCap.position.y = 0.075;
  hairCap.scale.set(0.98, 1.06, 1.02);
  head.add(hairCap);
  const bun = new THREE.Mesh(new THREE.SphereGeometry(0.062, 10, 8), hair);
  bun.position.set(0, 0.185, -0.035);
  bun.castShadow = true;
  head.add(bun);
  const bunTie = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.010, 5, 12), brass);
  bunTie.position.set(0, 0.155, -0.03);
  bunTie.rotation.x = Math.PI / 2.3;
  head.add(bunTie);
  // 눈선
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.010, 0.006), new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.5 }));
    eye.position.set(sx * 0.048, 0.058, 0.128);
    head.add(eye);
  }
  // 머리띠
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.139, 0.139, 0.028, 16, 1, true), sash);
  band.position.y = 0.125;
  head.add(band);
  const bandTail = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.34), sash);
  bandTail.position.set(0.03, 0.02, -0.15);
  bandTail.rotation.set(-0.4, 0, 0.2);
  bandTail.material.side = THREE.DoubleSide;
  head.add(bandTail);

  // 팔
  const makeArm = (side) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.225, 0.42, 0);
    torso.add(shoulder);
    const pad = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), leather);
    pad.scale.set(1, 0.8, 1);
    pad.castShadow = true;
    shoulder.add(pad);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.19, 4, 8), robe);
    upper.position.y = -0.13;
    upper.castShadow = true;
    shoulder.add(upper);
    const elbow = new THREE.Group();
    elbow.position.y = -0.27;
    shoulder.add(elbow);
    const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.046, 0.18, 4, 8), wrap);
    fore.position.y = -0.12;
    fore.castShadow = true;
    elbow.add(fore);
    const hand = new THREE.Group();
    hand.position.y = -0.245;
    elbow.add(hand);
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.10, 0.055), skin);
    palm.position.y = -0.02;
    palm.castShadow = true;
    hand.add(palm);
    return { shoulder, elbow, hand };
  };
  const armR = makeArm(1);
  const armL = makeArm(-1);

  // 검
  const sword = new THREE.Group();
  armR.hand.add(sword);
  sword.rotation.x = Math.PI;
  sword.position.y = -0.03;
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.024, 0.20, 8), wrap);
  grip.position.y = -0.02;
  grip.castShadow = true;
  sword.add(grip);
  const guard = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.016, 12), brass);
  guard.position.y = 0.09;
  sword.add(guard);
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.045, 1.02, 0.011), steel);
  blade.position.y = 0.61;
  blade.castShadow = true;
  sword.add(blade);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.023, 0.09, 4), steel);
  tip.position.y = 1.16;
  sword.add(tip);
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.008, 1.0, 0.016), new THREE.MeshStandardMaterial({ color: 0xeef3f7, roughness: 0.15, metalness: 0.95 }));
  ridge.position.y = 0.61;
  sword.add(ridge);

  // 다리
  const makeLeg = (side) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.105, -0.04, 0);
    hips.add(hip);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.24, 4, 8), robeDark);
    thigh.position.y = -0.19;
    thigh.castShadow = true;
    hip.add(thigh);
    const knee = new THREE.Group();
    knee.position.y = -0.40;
    hip.add(knee);
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.24, 4, 8), wrap);
    shin.position.y = -0.18;
    shin.castShadow = true;
    knee.add(shin);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.075, 0.22), leather);
    foot.position.set(0, -0.36, 0.05);
    foot.castShadow = true;
    knee.add(foot);
    return { hip, knee, foot };
  };
  const legR = makeLeg(1);
  const legL = makeLeg(-1);

  // 검은 발광하지 않게 — 금속 반사용 환경은 하늘광으로 충분
  root.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });

  return { root, body, hips, torso, head, armR, armL, legR, legL, sword, skirt, parts: { blade, skirtMesh } };
}

/* ═══════════════════════════════════════════════════════════════ */
export class Player {
  constructor({ scene, world, fx, hud, camera, audio, ctx }) {
    this.scene = scene;
    this.world = world;
    this.fx = fx;
    this.hud = hud;
    this.camRig = camera;
    this.audio = audio;
    this.ctx = ctx;

    const R = buildSwordsman();
    this.rig = R;
    this.root = R.root;
    this.root.position.set(0, groundHeight(0, 17), 17);
    scene.add(this.root);

    this.pos = this.root.position;
    this.vel = new THREE.Vector3();
    this.yaw = Math.PI;      // 북쪽(-Z)을 바라봄
    this.vy = 0;
    this.onGround = true;

    this.hp = 120; this.hpMax = 120;
    this.stamina = 100; this.staminaMax = 100;
    this.staminaDelay = 0;
    this.level = 1;
    this.xp = 0;
    this.alive = true;

    this.state = 'idle';
    this.stateT = 0;
    this.attack = null;
    this.combo = 0;
    this.comboTimer = 0;
    this.maxCombo = 0;
    this.kills = 0;
    this.hitDone = false;
    this.queued = false;
    this.parryWindow = 0;
    this.parryHold = 0;
    this.dashCd = 0;
    this.skillCd = { q: 0, e: 0 };
    this.iframe = 0;
    this.speed = 0;

    this.pose = { ...BASE_POSE };
    this.bobPhase = 0;
    this.bladeBase = new THREE.Vector3();
    this.bladeTip = new THREE.Vector3();
    this.trailOn = 0;

    this.mixer = null;
    this.glb = null;
    this.modelRoot = new THREE.Group();
    this.root.add(this.modelRoot);

    this._v1 = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this.spawn = new THREE.Vector3(0, 0, 17);
  }

  reset() {
    this.hp = this.hpMax;
    this.stamina = this.staminaMax;
    this.alive = true;
    this.state = 'idle';
    this.stateT = 0;
    this.attack = null;
    this.combo = 0;
    this.maxCombo = 0;
    this.kills = 0;
    this.xp = 0;
    this.level = 1;
    this.vy = 0;
    this.vel.set(0, 0, 0);
    this.pos.copy(this.spawn);
    this.pos.y = groundHeight(this.pos.x, this.pos.z);
    this.yaw = Math.PI;
    this.rig.root.visible = true;
    if (this.glb) this.setModel(null);
    this.hud.setLevel(1);
    this.hud.setHP(this.hp, this.hpMax);
    this.hud.setStamina(this.stamina, this.staminaMax);
  }

  /* ── GLB 교체 ─────────────────────────────────────── */
  setModel(object, animations) {
    if (!object) {
      if (this.glb) {
        this.modelRoot.remove(this.glb);
        this.glb.traverse((o) => { if (o.isMesh) { o.geometry?.dispose?.(); } });
      }
      this.glb = null;
      this.modelRoot.clear();
      this.rig.root.visible = true;
      if (this.mixer) { this.mixer.stopAllAction(); this.mixer = null; }
      return;
    }
    this.modelRoot.clear();
    this.rig.root.visible = false;
    const obj = object;
    // 크기·발 기준 정렬
    const box = new THREE.Box3().setFromObject(obj);
    const size = new THREE.Vector3(); box.getSize(size);
    const h = Math.max(size.y, 0.001);
    const s = 1.78 / h;
    obj.scale.setScalar(s);
    const box2 = new THREE.Box3().setFromObject(obj);
    obj.position.y -= box2.min.y;
    obj.position.x -= (box2.min.x + box2.max.x) / 2;
    obj.position.z -= (box2.min.z + box2.max.z) / 2;
    obj.rotation.y = Math.PI;   // GLB 정면(+Z)을 모델 정면과 일치
    obj.traverse((o) => {
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; }
    });
    this.modelRoot.add(obj);
    this.glb = obj;
    if (animations && animations.length) {
      this.mixer = new THREE.AnimationMixer(obj);
      this.glbClips = {};
      for (const clip of animations) {
        const n = clip.name.toLowerCase();
        if (n.includes('idle') || n.includes('stand')) this.glbClips.idle ??= clip;
        else if (n.includes('run') || n.includes('walk')) this.glbClips.run ??= clip;
        else if (n.includes('attack') || n.includes('slash')) this.glbClips.attack ??= clip;
        else if (n.includes('jump')) this.glbClips.jump ??= clip;
      }
      this.glbClips.idle ??= animations[0];
      this.glbAction = this.mixer.clipAction(this.glbClips.idle);
      this.glbAction.play();
    } else {
      this.mixer = null;
      this.glbClips = null;
    }
    this.glbHeight = h;
  }

  bladePosition(out = new THREE.Vector3()) {
    this.rig.sword.localToWorld(out.set(0, 0.2, 0));
    return out;
  }
  bladeTipPosition(out = new THREE.Vector3()) {
    this.rig.sword.localToWorld(out.set(0, 1.2, 0));
    return out;
  }

  /* ── 피해 ─────────────────────────────────────────── */
  takeDamage(amount, fromPos, opts = {}) {
    if (!this.alive || this.iframe > 0) return;
    // 패링 판정
    if (this.state === 'parry' && this.parryWindow > 0) {
      const toAttacker = this._v1.copy(fromPos).sub(this.pos);
      const facing = this._v2.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      toAttacker.y = 0;
      if (toAttacker.normalize().dot(facing) > 0.25) {
        this.parryWindow = 0;
        this.stamina = clamp(this.stamina + 18, 0, this.staminaMax);
        this.fx.parryFlash(this.pos.clone().setY(this.pos.y + 1.2), Math.atan2(toAttacker.x, toAttacker.z));
        this.audio.parry();
        this.camRig.shake(0.22);
        this.hud.flash('#bfe9ff', 0.16);
        this.hud.damageNumber(this.pos.clone().setY(this.pos.y + 2.0), '패링!', 'parry');
        this.ctx.onParry?.();
        return;
      }
    }
    const dmg = Math.round(amount * (this.state === 'parry' ? 0.25 : 1));
    this.hp = Math.max(0, this.hp - dmg);
    this.hud.setHP(this.hp, this.hpMax);
    this.hud.damageNumber(this._v1.copy(this.pos).setY(this.pos.y + 1.9), '-' + dmg, 'hurt');
    this.hud.hurt();
    this.audio.hurt();
    this.camRig.shake(0.34);
    this.fx.hitSpark(this._v1.copy(this.pos).setY(this.pos.y + 1.1), 0xd25a4a, 10);
    this.iframe = 0.55;
    this.combo = 0;

    if (this.hp <= 0) {
      this.alive = false;
      this.state = 'dead';
      this.stateT = 0;
      this.audio.death();
      this.ctx.onDeath?.();
      return;
    }
    // 넉백
    const kb = this._v2.copy(this.pos).sub(fromPos).setY(0);
    if (kb.lengthSq() < 1e-4) kb.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    kb.normalize().multiplyScalar(opts.knock ?? 4.2);
    this.vel.x += kb.x; this.vel.z += kb.z;
    this.vy = Math.max(this.vy, 1.6);
    this.state = 'hurt';
    this.stateT = 0;
    this.attack = null;
  }

  heal(n) {
    this.hp = Math.min(this.hpMax, this.hp + n);
    this.hud.setHP(this.hp, this.hpMax);
  }

  /* ── 스킬 ─────────────────────────────────────────── */
  castQ() {
    if (this.skillCd.q > 0 || this.stamina < 28 || this.state === 'dead') return;
    this.stamina -= 28;
    this.skillCd.q = 6.5;
    this.state = 'skill_q';
    this.stateT = 0;
    this.hitDone = false;
    this.audio.skillQ();
    this.fx.shockwave(this.pos.clone().setY(this.pos.y + 0.1), 7.5, 0x9fd8c8);
    this.ctx.screenPulse?.(0.2);
  }
  castE() {
    if (this.skillCd.e > 0 || this.stamina < 34 || this.state === 'dead') return;
    this.stamina -= 34;
    this.skillCd.e = 9.0;
    this.state = 'skill_e';
    this.stateT = 0;
    this.hitDone = false;
    this.audio.skillE();
    this.hud.flash('#dff3ff', 0.1);
  }

  /* ── 업데이트 ─────────────────────────────────────── */
  update(dt, input) {
    if (this.state === 'dead') {
      this.stateT += dt;
      this.yaw += dt * 0.05;
      this.root.rotation.y = this.yaw;
      this.applyPose(this.targetDead(this.stateT), 6, dt);
      if (this.mixer) this.mixer.update(dt);
      return;
    }
    this.stateT += dt;
    this.iframe = Math.max(0, this.iframe - dt);
    this.dashCd = Math.max(0, this.dashCd - dt);
    this.skillCd.q = Math.max(0, this.skillCd.q - dt);
    this.skillCd.e = Math.max(0, this.skillCd.e - dt);
    this.comboTimer = Math.max(0, this.comboTimer - dt);
    if (this.comboTimer <= 0) this.combo = 0;

    const mv = input.move;
    const camYaw = this.camRig.yaw;
    const fwd = this._v1.set(-Math.sin(camYaw), 0, -Math.cos(camYaw));
    const right = this._v2.set(Math.cos(camYaw), 0, -Math.sin(camYaw));
    const wish = new THREE.Vector3().addScaledVector(fwd, mv.z).addScaledVector(right, mv.x);
    const wishLen = wish.length();
    if (wishLen > 1) wish.normalize();

    const grounded = this.onGround;
    let targetSpeed = 0;
    const locked = ['attack', 'skill_q', 'skill_e', 'hurt', 'dash', 'parry'].includes(this.state);

    // 스킬 입력
    if (input.pressed('KeyQ')) this.castQ();
    if (input.pressed('KeyE')) this.castE();

    // 점프
    if (input.pressed('Space') && grounded && !locked && this.stamina >= 8) {
      this.vy = 8.4;
      this.stamina -= 8;
      this.staminaDelay = 0.7;
      this.onGround = false;
      this.state = 'jump';
      this.stateT = 0;
      this.audio.jump();
      this.fx.dustBurst(this.pos, 0.8);
    }
    // 공중 대시
    if (input.pressed('ShiftLeft') || input.pressed('ShiftRight')) {
      if (!grounded && this.dashCd <= 0 && this.stamina >= 15 && this.state !== 'dash') {
        this.startDash(wish.lengthSq() > 0.01 ? wish.clone().normalize() : new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)));
      }
    }

    // 공격 입력
    if (input.pressed('Mouse0') && !this.attack && this.stamina >= 5 && !['dash', 'hurt', 'skill_q', 'skill_e'].includes(this.state)) {
      this.startAttack(0);
    } else if (input.pressed('Mouse0') && this.attack && this.attack.t > this.attack.data.startup * 0.45 && this.attack.index < 2) {
      this.queued = true;
    }

    // 패링
    const wantParry = input.parryHeld && this.stamina > 4;
    if (wantParry && !this.attack && !['dash', 'hurt', 'skill_q', 'skill_e'].includes(this.state)) {
      if (this.state !== 'parry') {
        this.state = 'parry';
        this.stateT = 0;
        this.parryWindow = 0.42;
        this.audio.parryReady();
      }
      this.parryWindow = Math.max(0, this.parryWindow - dt);
      this.stamina -= dt * 3;
    } else if (this.state === 'parry') {
      this.state = grounded ? 'idle' : 'fall';
      this.stateT = 0;
    }

    // 상태별 속도
    if (!locked) {
      if (mv.mag > 0.05) {
        targetSpeed = input.sprint && this.stamina > 1 ? 7.6 : 4.35;
        // 이동 방향으로 회전
        const targetYaw = Math.atan2(wish.x, wish.z);
        let d = ((targetYaw - this.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        this.yaw += d * Math.min(1, dt * 12);
      }
      if (input.sprint && mv.mag > 0.05 && grounded) {
        this.stamina -= dt * 9;
        this.staminaDelay = 0.6;
      }
    } else if (this.state === 'dash') {
      targetSpeed = 16.5;
    } else if (this.state === 'attack') {
      targetSpeed = 0;
    }

    // 가감속
    const accel = grounded ? (this.state === 'dash' ? 26 : 16) : 7;
    const vx = Math.sin(this.yaw) * targetSpeed;
    const vz = Math.cos(this.yaw) * targetSpeed;
    if (this.state === 'dash') {
      const dir = this.dashDir;
      this.vel.x = damp(this.vel.x, dir.x * 17.5, 14, dt);
      this.vel.z = damp(this.vel.z, dir.z * 17.5, 14, dt);
    } else if (this.state === 'attack') {
      this.vel.x = damp(this.vel.x, 0, 12, dt);
      this.vel.z = damp(this.vel.z, 0, 12, dt);
    } else {
      this.vel.x = damp(this.vel.x, vx * (mv.mag > 0.05 ? 1 : 0), accel, dt);
      this.vel.z = damp(this.vel.z, vz * (mv.mag > 0.05 ? 1 : 0), accel, dt);
    }

    // 이동 적용
    const before = this.pos.clone();
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.world.resolveCollision(this.pos, 0.45);

    // 경계
    const rr = Math.hypot(this.pos.x, this.pos.z);
    if (rr > 275) {
      const k = 275 / rr;
      this.pos.x *= k; this.pos.z *= k;
    }

    // 중력
    this.vy -= 27 * dt;
    this.pos.y += this.vy * dt;
    const gh = groundHeight(this.pos.x, this.pos.z);
    if (this.pos.y <= gh) {
      if (!this.onGround && this.vy < -6) {
        this.fx.dustBurst(this.pos, Math.min(1.6, -this.vy / 14));
        this.audio.land();
      }
      this.pos.y = gh;
      this.vy = 0;
      this.onGround = true;
    } else {
      this.onGround = this.pos.y - gh < 0.16 && this.vy <= 0.2;
    }
    // 물에 들어가면 느리게
    const inPond = Math.hypot(this.pos.x - POND.x, this.pos.z - POND.z) < 24 && this.pos.y < POND_Y + 0.4;
    if (inPond) {
      this.vel.multiplyScalar(0.55);
      if (this.pos.y < POND_Y - 1.1) this.pos.y = POND_Y - 1.1;
    }

    // 속도/상태 갱신
    this.speed = Math.hypot(this.vel.x, this.vel.z);

    if (this.state === 'dash') {
      if (this.stateT > 0.27) {
        this.state = this.onGround ? 'idle' : 'fall';
        this.stateT = 0;
        this.vy = Math.min(this.vy, 0);
      }
    } else if (this.state === 'attack') {
      this.updateAttack(dt);
    } else if (this.state === 'skill_q') {
      this.updateSkillQ(dt);
    } else if (this.state === 'skill_e') {
      this.updateSkillE(dt);
    } else if (this.state === 'hurt') {
      if (this.stateT > 0.34) { this.state = this.onGround ? 'idle' : 'fall'; this.stateT = 0; }
    } else {
      if (!this.onGround) { this.state = this.vy > 1 ? 'jump' : 'fall'; this.stateT = this.state === 'jump' && this.stateT < 0.1 ? this.stateT : this.stateT; }
      else if (this.speed > 6.2) this.state = 'sprint';
      else if (this.speed > 0.6) this.state = 'move';
      else if (this.state !== 'parry') this.state = 'idle';
    }

    // 기력 회복
    this.staminaDelay = Math.max(0, this.staminaDelay - dt);
    if (this.staminaDelay <= 0 && !input.sprint) {
      this.stamina = Math.min(this.staminaMax, this.stamina + dt * 22);
    }
    this.stamina = clamp(this.stamina, 0, this.staminaMax);

    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;

    // 포즈
    const target = this.targetPose(dt, input);
    const stiff = this.state === 'attack' ? 26 : this.state === 'dash' ? 18 : 12;
    this.applyPose(target, stiff, dt);

    // GLB 믹서
    if (this.mixer) {
      const wantRun = this.speed > 1.2 && this.onGround;
      const clip = wantRun ? this.glbClips.run : this.glbClips.idle;
      if (clip && this.glbAction && this.glbAction.getClip() !== clip) {
        this.glbAction.fadeOut(0.2);
        this.glbAction = this.mixer.clipAction(clip);
        this.glbAction.reset().fadeIn(0.2).play();
      }
      this.mixer.update(dt * (wantRun ? clamp(this.speed / 4.5, 0.6, 1.7) : 1));
      this.modelRoot.position.y = 0;
    }

    // 검 궤적
    this.bladePosition(this.bladeBase);
    this.bladeTipPosition(this.bladeTip);
    this.trailOn = Math.max(0, this.trailOn - dt);
    this.fx.swordTrail(this.bladeBase, this.bladeTip, this.trailOn > 0 || this.state === 'attack');
  }

  startAttack(index) {
    const data = ATTACKS[index];
    this.attack = { index, t: 0, data, hitDone: false };
    this.state = 'attack';
    this.stateT = 0;
    this.queued = false;
    this.stamina -= index === 2 ? 10 : 5;
    this.staminaDelay = 0.5;
    this.audio.swing(index);
    this.camRig.shake(0.04);
    this.trailOn = 0.3;
  }

  updateAttack(dt) {
    const a = this.attack;
    if (!a) { this.state = 'idle'; return; }
    a.t += dt;
    const d = a.data;
    const activeStart = d.startup;
    const activeEnd = d.startup + d.active;
    const total = activeEnd + d.recover;

    if (a.t >= activeStart && !a.hitDone) {
      a.hitDone = true;
      // 전방 대시
      const dir = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      this.vel.addScaledVector(dir, d.lunge * (d.heavy ? 1 : 0.6));
      this.camRig.kick(d.heavy ? 0.5 : 0.25);
      const color = d.heavy ? 0xffd090 : 0xa8d8ff;
      this.fx.slashArc(this.pos.clone().setY(this.pos.y + 1.15), this.yaw, {
        radius: d.reach, color, heavy: !!d.heavy, index: a.index,
      });
      this.audio.slash(a.index);
      const hits = this.ctx.enemies?.hitArc(this.pos, d.reach, d.arc, d.damage, this.yaw, d.heavy ? 7.5 : 4.2, d.heavy);
      if (hits && hits.count > 0) {
        this.ctx.onHit?.(hits, d);
        this.combo++;
        this.maxCombo = Math.max(this.maxCombo, this.combo);
        this.comboTimer = 2.6;
      }
    }

    if (a.t >= activeStart + 0.02 && this.queued && a.index < 2 && a.t > activeStart + d.active * 0.4) {
      this.startAttack(a.index + 1);
      return;
    }
    if (a.t >= total) {
      this.attack = null;
      this.state = this.onGround ? 'idle' : 'fall';
      this.stateT = 0;
    }
  }

  updateSkillQ(dt) {
    // 태극 검진 — 360° 회전 베기
    const T = 0.75;
    if (this.stateT > 0.12 && !this.hitDone) {
      this.hitDone = true;
      const hits = this.ctx.enemies?.hitArc(this.pos, 7.5, Math.PI, 46, this.yaw, 9, true, true);
      this.camRig.shake(0.3);
      this.fx.shockwave(this.pos.clone().setY(this.pos.y + 0.15), 8.5, 0x9fffd8);
      this.audio.boom();
      this.ctx.onHit?.(hits, { heavy: true, skill: 'q' });
    }
    if (this.stateT > T) { this.state = 'idle'; this.stateT = 0; }
  }

  updateSkillE(dt) {
    // 뇌명 참 — 전방 낙뢰
    const T = 0.9;
    if (this.stateT > 0.30 && !this.hitDone) {
      this.hitDone = true;
      const dir = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      const target = this.pos.clone().addScaledVector(dir, 9.0);
      target.y = groundHeight(target.x, target.z);
      this.fx.lightning(target.clone().setY(target.y + 22), target);
      this.fx.shockwave(target, 4.2, 0xa8d8ff);
      this.audio.thunder();
      this.camRig.shake(0.5);
      this.hud.flash('#dff3ff', 0.22);
      const hits = this.ctx.enemies?.hitSphere(target, 4.6, 58, true);
      this.ctx.onHit?.(hits, { heavy: true, skill: 'e' });
    }
    if (this.stateT > T) { this.state = 'idle'; this.stateT = 0; }
  }

  startDash(dir) {
    this.state = 'dash';
    this.stateT = 0;
    this.dashDir = dir.clone();
    this.stamina -= 15;
    this.staminaDelay = 0.8;
    this.dashCd = 0.75;
    this.vy = 2.2;
    this.onGround = false;
    this.yaw = Math.atan2(dir.x, dir.z);
    this.audio.dash();
    this.fx.dashTrail(this.pos.clone().setY(this.pos.y + 0.9));
    this.camRig.kick(0.4);
  }

  /* ── 포즈 ─────────────────────────────────────────── */
  targetPose(dt, input) {
    const t = performance.now() / 1000;
    const P = { ...BASE_POSE };
    const st = this.state;
    const spd = clamp(this.speed / 7.6, 0, 1);

    if (st === 'idle' || st === 'parry') {
      const breathe = Math.sin(t * 1.8) * 0.5 + 0.5;
      P.bob = breathe * 0.012;
      P.lean = 0.012;
      P.tx = 0.02 + breathe * 0.012;
      P.arx = -0.16; P.arz = 0.16; P.frx = -0.62;
      P.alx = -0.06; P.alz = -0.16; P.flx = -0.34;
      P.ndx = Math.sin(t * 0.7) * 0.04;
      P.trx = 0.02; P.tlx = -0.02;
      if (st === 'parry') {
        P.arx = -1.62; P.arz = 0.30; P.frx = -1.45;
        P.alx = -1.20; P.alz = -0.34; P.flx = -0.95;
        P.tx = 0.12; P.ty = 0.10;
        P.trx = -0.16; P.tlx = 0.2; P.srx = 0.28; P.slx = 0.2;
        P.bob = -0.03;
      }
    } else if (st === 'move' || st === 'sprint') {
      const freq = 4.0 + spd * 6.0;
      this.bobPhase += dt * freq * (st === 'sprint' ? 1.15 : 1);
      const ph = this.bobPhase;
      const amp = 0.55 + spd * 0.35;
      P.trx = -Math.sin(ph) * amp;
      P.tlx = Math.sin(ph) * amp;
      P.srx = Math.max(0, Math.sin(ph + 1.1)) * (0.7 + spd * 0.5);
      P.slx = Math.max(0, Math.sin(ph + 1.1 + Math.PI)) * (0.7 + spd * 0.5);
      P.arx = -0.30 - Math.sin(ph) * 0.42;
      P.frx = -0.55 - spd * 0.35;
      P.alx = -0.30 + Math.sin(ph) * 0.42;
      P.flx = -0.55 - spd * 0.35;
      P.lean = 0.10 + spd * 0.20;
      P.tx = 0.06 + spd * 0.14;
      P.ty = -Math.sin(ph) * 0.12;
      P.bob = Math.abs(Math.sin(ph)) * 0.045 - 0.01;
      P.hy = -Math.sin(ph) * 0.06;
    } else if (st === 'jump' || st === 'fall') {
      const rising = this.vy > 0;
      P.trx = rising ? -0.85 : -0.35;
      P.tlx = rising ? -0.55 : -0.15;
      P.srx = rising ? 1.30 : 0.55;
      P.slx = rising ? 0.95 : 0.35;
      P.arx = rising ? -1.35 : -0.75;
      P.arz = 0.45; P.frx = -0.55;
      P.alx = rising ? -1.15 : -0.6; P.alz = -0.45; P.flx = -0.5;
      P.lean = 0.08;
      P.bob = 0;
    } else if (st === 'dash') {
      P.lean = 0.62;
      P.tx = 0.20;
      P.trx = -0.95; P.srx = 0.5;
      P.tlx = 0.55; P.slx = 1.15;
      P.arx = 0.55; P.arz = 0.55; P.frx = -0.35;
      P.alx = 0.75; P.alz = -0.5; P.flx = -0.3;
      P.bob = -0.10;
    } else if (st === 'hurt') {
      P.lean = -0.28;
      P.tx = -0.24;
      P.arx = 0.35; P.arz = 0.75; P.frx = -0.7;
      P.alx = 0.35; P.alz = -0.75; P.flx = -0.7;
      P.ndx = -0.2;
      P.bob = -0.05;
    } else if (st === 'attack' && this.attack) {
      const d = this.attack.data;
      const total = d.startup + d.active + d.recover;
      const p = clamp(this.attack.t / total, 0, 1);
      Object.assign(P, this.attackPose(this.attack.index, p, d));
    } else if (st === 'skill_q') {
      const p = clamp(this.stateT / 0.75, 0, 1);
      P.lean = 0.15 + Math.sin(p * Math.PI) * 0.2;
      P.hy = p * Math.PI * 2;
      P.arx = -1.4; P.arz = 0.9; P.frx = -0.15;
      P.alx = -0.6; P.alz = -0.9; P.flx = -0.4;
      P.trx = -0.3; P.tlx = 0.3; P.srx = 0.35; P.slx = 0.35;
      P.bob = Math.sin(p * Math.PI) * 0.06;
    } else if (st === 'skill_e') {
      const p = clamp(this.stateT / 0.9, 0, 1);
      P.arx = -2.75 + Math.max(0, p - 0.35) * 3.2;
      P.arz = 0.16; P.frx = -0.08;
      P.alx = -2.4 + Math.max(0, p - 0.35) * 3.0; P.alz = -0.2; P.flx = -0.1;
      P.lean = -0.12 + Math.max(0, p - 0.35) * 0.6;
      P.trx = -0.25; P.tlx = 0.35; P.srx = 0.3; P.slx = 0.5;
      P.ndx = -0.15;
    }
    return P;
  }

  attackPose(index, p, d) {
    // 0: 가로, 1: 역, 2: 내려
    const K = index === 0 ? [
      { p: 0.00, arx: -0.35, ary: -0.2, arz: 0.9, frx: -1.1, ty: -0.15, hy: -0.1, lean: 0.1, tx: 0.05 },
      { p: 0.34, arx: -1.55, ary: -0.15, arz: 1.25, frx: -1.5, ty: -0.55, hy: -0.35, lean: 0.05, tx: 0.02, trx: -0.25, tlx: 0.25 },
      { p: 0.50, arx: -1.25, ary: 1.5, arz: -0.15, frx: -0.25, ty: 0.55, hy: 0.35, lean: 0.22, tx: 0.12, trx: -0.4, tlx: 0.3 },
      { p: 0.68, arx: -0.95, ary: 2.0, arz: -0.5, frx: -0.2, ty: 0.75, hy: 0.45, lean: 0.16, tx: 0.08 },
      { p: 1.00, arx: -0.25, ary: 0.1, arz: 0.2, frx: -0.6, ty: 0.2, hy: 0.1, lean: 0.06, tx: 0.04 },
    ] : index === 1 ? [
      { p: 0.00, arx: -1.0, ary: 2.0, arz: -0.4, frx: -0.4, ty: 0.5, hy: 0.3, lean: 0.12, tx: 0.1 },
      { p: 0.30, arx: -1.75, ary: 2.3, arz: -0.75, frx: -0.9, ty: 0.8, hy: 0.45, lean: 0.05, tx: 0.05, trx: 0.3, tlx: -0.3 },
      { p: 0.48, arx: -1.15, ary: -1.2, arz: 0.55, frx: -0.2, ty: -0.6, hy: -0.4, lean: 0.26, tx: 0.15, trx: 0.35, tlx: -0.35 },
      { p: 0.66, arx: -0.85, ary: -1.7, arz: 0.8, frx: -0.18, ty: -0.75, hy: -0.5, lean: 0.2, tx: 0.1 },
      { p: 1.00, arx: -0.3, ary: -0.2, arz: 0.25, frx: -0.55, ty: -0.15, hy: -0.1, lean: 0.06, tx: 0.04 },
    ] : [
      { p: 0.00, arx: -0.5, ary: 0, arz: 0.3, frx: -0.8, ty: 0, hy: 0, lean: 0.1, tx: 0.05 },
      { p: 0.40, arx: -3.1, ary: 0, arz: 0.05, frx: -0.15, ty: 0, hy: 0, lean: -0.22, tx: -0.18, trx: -0.1, tlx: 0.2, ndx: -0.2 },
      { p: 0.56, arx: -0.35, ary: 0, arz: 0.02, frx: -0.05, ty: 0, hy: 0, lean: 0.45, tx: 0.3, trx: -0.55, tlx: 0.55, srx: 0.5, slx: 0.5, ndx: 0.25 },
      { p: 0.72, arx: 0.15, ary: 0, arz: 0.0, frx: -0.02, ty: 0, hy: 0, lean: 0.38, tx: 0.26, trx: -0.5, tlx: 0.5, srx: 0.6, slx: 0.6, ndx: 0.2 },
      { p: 1.00, arx: -0.2, ary: 0, arz: 0.2, frx: -0.45, ty: 0, hy: 0, lean: 0.1, tx: 0.05 },
    ];
    // 보간
    let a = K[0], b = K[K.length - 1];
    for (let i = 0; i < K.length - 1; i++) {
      if (p >= K[i].p && p <= K[i + 1].p) { a = K[i]; b = K[i + 1]; break; }
    }
    const span = Math.max(1e-4, b.p - a.p);
    let tt = clamp((p - a.p) / span, 0, 1);
    tt = tt * tt * (3 - 2 * tt);
    const out = { ...BASE_POSE };
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    keys.delete('p');
    for (const k of keys) {
      const va = a[k] ?? BASE_POSE[k] ?? 0;
      const vb = b[k] ?? BASE_POSE[k] ?? 0;
      out[k] = lerp(va, vb, tt);
    }
    // 왼팔 기본값 (검을 든 오른팔과 균형)
    out.alx = -0.55 - Math.sin(p * Math.PI) * 0.5;
    out.alz = -0.35;
    out.flx = -0.7;
    out.srx = (out.srx || 0) + 0.25;
    out.slx = (out.slx || 0) + 0.2;
    // 발
    return out;
  }

  targetDead(t) {
    const P = { ...BASE_POSE };
    P.lean = -Math.min(1.45, t * 1.4);
    P.bob = -Math.min(0.55, t * 0.6);
    P.tx = -0.3;
    P.arx = 0.6; P.arz = 0.9; P.frx = -0.2;
    P.alx = 0.6; P.alz = -0.9; P.flx = -0.2;
    P.trx = 0.3; P.tlx = 0.1; P.srx = 0.4; P.slx = 0.3;
    return P;
  }

  applyPose(target, stiff, dt) {
    const pose = this.pose;
    for (const k in target) {
      if (pose[k] === undefined) pose[k] = target[k];
      pose[k] = damp(pose[k], target[k], stiff, dt);
    }
    const R = this.rig;
    R.body.position.y = pose.bob;
    R.body.rotation.set(pose.lean, 0, pose.side);
    R.hips.rotation.set(pose.hx, pose.hy, pose.hz);
    R.torso.rotation.set(pose.tx, pose.ty, pose.tz);
    R.head.rotation.set(pose.ndx, pose.ndy, pose.ndz);
    R.armR.shoulder.rotation.set(pose.arx, pose.ary, pose.arz);
    R.armR.elbow.rotation.set(pose.frx, 0, 0);
    R.armL.shoulder.rotation.set(pose.alx, pose.aly, pose.alz);
    R.armL.elbow.rotation.set(pose.flx, 0, 0);
    R.legR.hip.rotation.set(pose.trx, 0, pose.trz);
    R.legR.knee.rotation.set(pose.srx, 0, 0);
    R.legL.hip.rotation.set(pose.tlx, 0, pose.tlz);
    R.legL.knee.rotation.set(pose.slx, 0, 0);
    // 치마 흔들림
    R.skirt.rotation.x = -pose.lean * 0.35 + Math.sin(performance.now() * 0.004) * 0.02;
  }
}

/* ═══════════════════════════════════════════════════════════════
   3인칭 카메라
   ═══════════════════════════════════════════════════════════════ */
export class CameraRig {
  constructor(camera, dom) {
    this.camera = camera;
    this.dom = dom;
    this.yaw = 0;
    this.pitch = 0.16;
    this.dist = 7.0;
    this.targetDist = 7.0;
    this.pos = new THREE.Vector3(0, 12, 30);
    this.lookTarget = new THREE.Vector3();
    this.shakeAmt = 0;
    this.shakeT = 0;
    this.kickAmt = 0;
    this.idleTime = 0;
    this._v = new THREE.Vector3();
    this._desired = new THREE.Vector3();
    this._target = new THREE.Vector3();
    this.fovBase = 62;
    this.fov = 62;
    this.mode = 'follow';
    this.orbitT = 0;
  }

  shake(a) {
    this.shakeAmt = Math.min(1.2, this.shakeAmt + a);
    this.shakeT = 0.42;
  }
  kick(a) {
    this.kickAmt = Math.min(1.0, this.kickAmt + a);
  }

  update(dt, input, playerPos, playerYaw, playerState) {
    const look = input ? input.takeLook() : { x: 0, y: 0 };
    const zoom = input ? input.takeZoom() : 0;

    if (look.x || look.y) {
      this.yaw -= look.x * 0.0026;
      this.pitch = clamp(this.pitch + look.y * 0.0022, -0.42, 1.02);
      this.idleTime = 0;
    } else {
      this.idleTime += dt;
    }
    this.targetDist = clamp(this.targetDist + zoom * 0.9, 3.2, 13.5);
    this.dist = damp(this.dist, this.targetDist, 6, dt);

    // 이동 중 자동 정렬 (시점 입력이 없을 때만)
    if (this.idleTime > 1.4 && playerState && playerState.moving) {
      let d = ((playerYaw + Math.PI - this.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      this.yaw += d * Math.min(1, dt * 0.9);
    }

    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const offX = Math.sin(this.yaw) * cp * this.dist;
    const offZ = Math.cos(this.yaw) * cp * this.dist;
    const offY = sp * this.dist + 0.9;

    this._target.set(playerPos.x, playerPos.y + 1.52, playerPos.z);
    // 카메라가 지형에 파묻히지 않게
    this._desired.set(this._target.x + offX, this._target.y + offY, this._target.z + offZ);
    const gh = groundHeight(this._desired.x, this._desired.z) + 0.75;
    if (this._desired.y < gh) this._desired.y = gh;

    const k = this.mode === 'title' ? 2.2 : 9.5;
    this.pos.lerp(this._desired, 1 - Math.exp(-k * dt));

    // 흔들림
    this.shakeT = Math.max(0, this.shakeT - dt);
    this.shakeAmt = damp(this.shakeAmt, 0, 5.5, dt);
    this.kickAmt = damp(this.kickAmt, 0, 8, dt);
    const s = this.shakeAmt * (this.shakeT > 0 ? 1 : 0.2);
    const t = performance.now() / 1000;
    const sx = Math.sin(t * 61.0) * s * 0.16 + Math.sin(t * 37.3) * s * 0.08;
    const sy = Math.cos(t * 53.0) * s * 0.14 + Math.cos(t * 29.7) * s * 0.06;
    this.camera.position.set(this.pos.x + sx, this.pos.y + sy, this.pos.z);

    this.lookTarget.copy(this._target);
    this.lookTarget.y += 0.15;
    this.camera.lookAt(this.lookTarget);

    // FOV (질주·대시에서 살짝 넓게)
    const targetFov = this.fovBase + this.kickAmt * 6 + (playerState?.dashing ? 6 : 0);
    this.fov = damp(this.fov, targetFov, 6, dt);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  updateTitle(dt, center) {
    this.orbitT += dt * 0.06;
    const r = 47;
    const a = this.orbitT + 0.6;
    this._desired.set(center.x + Math.sin(a) * r, center.y + 17 + Math.sin(this.orbitT * 0.8) * 2.5, center.z + Math.cos(a) * r);
    this.pos.lerp(this._desired, 1 - Math.exp(-1.4 * dt));
    this.camera.position.copy(this.pos);
    this.camera.lookAt(center.x, center.y + 7.5, center.z);
    if (this.camera.fov !== 52) { this.camera.fov = 52; this.camera.updateProjectionMatrix(); }
  }

  applyToCamera() {}
}
