import * as THREE from 'three';
import { groundHeight, heightAt, TEX } from './world.js';
import { clothMaterial } from './pbr.js';
import { mergeDirect, mergeSubtree, capsule, box, cyl, plate, tube, displaceGeometry, valueNoise3, bakeMerged } from './util.js';

/* ═══════════════════════════════════════════════════════════════
   적 — 타락한 수호자 · 그림자 창병 · 제단의 수호신
   순찰 → 감지 → 접근 → 전조(빨간 텔레그래프) → 타격 → 경직
   ═══════════════════════════════════════════════════════════════ */
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
const TAU = Math.PI * 2;

const M = {
  stone: new THREE.MeshStandardMaterial({ color: 0x93918a, roughness: 0.82, metalness: 0.08 }),
  stoneDark: new THREE.MeshStandardMaterial({ color: 0x605d57, roughness: 0.86 }),
  plate: new THREE.MeshStandardMaterial({ color: 0x8d949d, roughness: 0.42, metalness: 0.62 }),
  plateDark: new THREE.MeshStandardMaterial({ color: 0x585f6a, roughness: 0.5, metalness: 0.6 }),
  cloth: new THREE.MeshStandardMaterial({ color: 0x2e3140, roughness: 0.95, side: THREE.DoubleSide }),
  clothRed: new THREE.MeshStandardMaterial({ color: 0x74281f, roughness: 0.93, side: THREE.DoubleSide }),
  bone: new THREE.MeshStandardMaterial({ color: 0xd8cbb0, roughness: 0.76 }),
  metal: new THREE.MeshStandardMaterial({ color: 0x9aa3ab, roughness: 0.3, metalness: 0.9 }),
  rust: new THREE.MeshStandardMaterial({ color: 0x6b4a35, roughness: 0.7, metalness: 0.4 }),
  glowRed: new THREE.MeshStandardMaterial({ color: 0x2a0b08, emissive: 0xff3b1e, emissiveIntensity: 3.4, roughness: 0.45 }),
  glowEye: new THREE.MeshStandardMaterial({ color: 0x0a0a0a, emissive: 0xff5a26, emissiveIntensity: 5.0, roughness: 0.3 }),
  glowCyan: new THREE.MeshStandardMaterial({ color: 0x061018, emissive: 0x66d8ff, emissiveIntensity: 4.6, roughness: 0.3 }),
  gold: new THREE.MeshStandardMaterial({ color: 0xc09a4c, roughness: 0.3, metalness: 0.9 }),
  boneDark: new THREE.MeshStandardMaterial({ color: 0x8d8069, roughness: 0.85 }),
};

/* 재질 통합 — 드로우콜 감축 (비슷한 재질은 하나로) */
function consolidate(root) {
  const map = new Map([
    [M.gold, M.bone],
    [M.rust, M.metal],
    [M.glowEye, M.glowRed],
    [M.boneDark, M.bone],
    [M.clothRed, M.cloth],
    [M.stone, M.plate],
    [M.stoneDark, M.plateDark],
  ]);
  root.traverse((o) => {
    if (!o.isMesh) return;
    const rep = map.get(o.material);
    if (rep) o.material = rep;
  });
}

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

/* ── 공통 몸체 ──────────────────────────────────────── */
/* 회전체 — (반지름, 높이) 프로필로 곡면 몸통·팔다리를 만든다 */
function latheBody(pts, seg, mat, sx = 1, sz = 1) {
  const v = pts.map((p) => new THREE.Vector2(Math.max(0.001, p[0]), p[1]));
  const g = new THREE.LatheGeometry(v, seg);
  g.scale(sx, 1, sz);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
/* 곡면 갑주 판 — 원통 일부를 잘라 겹친다 (어깨·허리·정강이) */
function lamePlate(r, h, mat, arc = 2.2, seg = 14, thick = 0) {
  const g = new THREE.CylinderGeometry(r, r * (1 + thick * 0.12), h, seg, 1, true, -arc / 2, arc);
  const m = new THREE.Mesh(g, mat);
  m.material.side = THREE.DoubleSide;
  m.castShadow = true;
  return m;
}

function makeFrame({ hipY = 1.02, hipR = 0.24, chestR1 = 0.36, chestR2 = 0.27, chestH = 0.72, headR = 0.19 }) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const hips = new THREE.Group();
  hips.position.y = hipY;
  body.add(hips);
  // 골반 — 곡면
  hips.add(latheBody([[hipR * 0.82, -0.13], [hipR, -0.04], [hipR * 1.02, 0.07], [hipR * 0.86, 0.16]], 16, M.plateDark, 1, 0.86));
  const torso = new THREE.Group();
  torso.position.y = 0.1;
  hips.add(torso);
  // 흉갑 — 허리가 잘록하고 가슴이 벌어진 회전체
  const chest = latheBody([
    [chestR2 * 0.9, 0.0], [chestR2, chestH * 0.16], [chestR1 * 0.9, chestH * 0.46],
    [chestR1, chestH * 0.76], [chestR1 * 0.94, chestH * 0.94], [chestR1 * 0.55, chestH * 1.02],
  ], 18, M.stone, 1, 0.82);
  torso.add(chest);
  // 허리 받침 갑주 (tasset)
  const waist = lamePlate(chestR2 * 1.12, chestH * 0.2, M.plateDark, 3.4, 16);
  waist.position.y = chestH * 0.04;
  torso.add(waist);
  const head = new THREE.Group();
  head.position.y = chestH + 0.14;
  torso.add(head);
  return { root, body, hips, torso, head };
}

/* 타락한 수호자 — 갑주 · 투구 · 대검 */
function makeGuardian() {
  const F = makeFrame({ hipY: 1.04, hipR: 0.25, chestR1: 0.37, chestR2: 0.29, chestH: 0.76, headR: 0.21 });
  const { root, body, hips, torso, head } = F;

  // 흉갑 판
  const chestPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.32, 0.5, 12, 1, true, -1.2, 2.4), M.plate);
  chestPlate.position.set(0, 0.5, 0.02);
  chestPlate.material.side = THREE.DoubleSide;
  torso.add(chestPlate);
  for (let i = 0; i < 3; i++) {
    const lam = plate(0.66 - i * 0.05, 0.16, 0.05, M.plate, 0.04);
    lam.position.set(0, 0.32 + i * 0.16, 0.28);
    lam.rotation.x = 0.14;
    torso.add(lam);
    const trim = box(0.66 - i * 0.05, 0.02, 0.06, M.gold, 0, 0.4 + i * 0.16, 0.3);
    torso.add(trim);
  }
  // 흉갑 문양 — 금장 원형 문장 + 발광 룬
  {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.03, 18), M.gold);
    disc.rotation.x = Math.PI / 2;
    disc.position.set(0, 0.56, 0.325);
    torso.add(disc);
    const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.035, 16), M.plateDark);
    inner.rotation.x = Math.PI / 2;
    inner.position.set(0, 0.56, 0.336);
    torso.add(inner);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + 0.4;
      const spoke = box(0.022, 0.11, 0.02, M.glowRed, Math.cos(a) * 0.06, 0.56 + Math.sin(a) * 0.06, 0.35);
      spoke.rotation.z = a;
      torso.add(spoke);
    }
    const gem = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8), M.glowRed);
    gem.position.set(0, 0.56, 0.355);
    torso.add(gem);
    // 어깨에서 가슴으로 이어지는 금장 띠
    for (const sx of [-1, 1]) {
      const strap = box(0.05, 0.34, 0.03, M.gold, sx * 0.16, 0.52, 0.30);
      strap.rotation.z = sx * 0.35;
      torso.add(strap);
    }
  }
  // 갈라진 틈 — 발광
  for (let i = 0; i < 7; i++) {
    const crack = box(0.022, 0.16 + Math.random() * 0.26, 0.02, M.glowRed,
      (Math.random() - 0.5) * 0.34, 0.2 + i * 0.1, 0.31);
    crack.rotation.z = (Math.random() - 0.5) * 0.9;
    torso.add(crack);
  }
  // 투구 갈기 · 코받이 — 상징적인 실루엣
  {
    const crest = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.05, 0.4, 5), M.bone);
    crest.position.set(0, 0.2, -0.02);
    crest.rotation.x = -0.16;
    head.add(crest);
    for (let k = 0; k < 5; k++) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.16 + k * 0.02, 4), M.bone);
      spike.position.set(0, 0.2 + k * 0.055, -0.03 - k * 0.02);
      spike.rotation.x = -0.5 - k * 0.16;
      head.add(spike);
    }
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.19, 0.05), M.plateDark);
    nose.position.set(0, -0.02, 0.2);
    head.add(nose);
  }
  // 어깨 갑주 — 겹겹이 포개진 곡면 판 (다층 견갑)
  for (const sx of [-1, 1]) {
    const pad = new THREE.Group();
    pad.position.set(sx * 0.315, 0.615, 0);
    pad.rotation.set(0.04, 0, sx * -0.24);
    torso.add(pad);
    // 어깨를 감싸는 둥근 덮개
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.225, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), M.plate);
    dome.scale.set(1.15, 0.85, 1.05);
    dome.castShadow = true;
    pad.add(dome);
    // 아래로 흐르는 3장의 곡면 판
    for (let k = 0; k < 3; k++) {
      const r = 0.215 + k * 0.012;
      const lame = lamePlate(r, 0.135, k % 2 ? M.plateDark : M.plate, Math.PI * 1.25, 18, 0.04);
      lame.position.set(sx * k * 0.028, 0.015 - k * 0.105, 0);
      lame.rotation.z = sx * (0.12 + k * 0.06);
      pad.add(lame);
      // 판 끝 금장 띠
      const band = new THREE.Mesh(new THREE.TorusGeometry(r * 0.995, 0.009, 4, 20, Math.PI * 1.25), M.gold);
      band.rotation.set(Math.PI / 2, 0, Math.PI / 2 - Math.PI * 0.625);
      band.position.copy(lame.position);
      band.position.y -= 0.062;
      pad.add(band);
    }
    // 어깨 뿔 — 바깥으로 솟은 뼈 장식
    for (let k = 0; k < 3; k++) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.30 + k * 0.07, 6), M.bone);
      spike.position.set(sx * (0.08 + k * 0.03), 0.16 + k * 0.03, -0.08 + k * 0.10);
      spike.rotation.set(-0.2 - k * 0.1, 0, sx * (0.45 + k * 0.16));
      pad.add(spike);
    }
  }
  // 목 가리개 (gorget)
  {
    const gorget = lamePlate(0.19, 0.11, M.plate, Math.PI * 1.5, 16);
    gorget.position.y = 0.76;
    torso.add(gorget);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.012, 4, 20, Math.PI * 1.5), M.gold);
    rim.rotation.set(Math.PI / 2, 0, Math.PI * 0.25);
    rim.position.y = 0.805;
    torso.add(rim);
  }
  // 목 · 투구
  torso.add(cyl(0.075, 0.09, 0.12, 8, M.stoneDark, 0, 0.78, 0));
  const helm = new THREE.Mesh(new THREE.SphereGeometry(0.215, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.72), M.plate);
  helm.position.y = 0.06;
  helm.scale.set(1, 1.08, 1.02);
  head.add(helm);
  // 얼굴 — 어둠 + 발광 눈
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.185, 12, 10), new THREE.MeshStandardMaterial({ color: 0x08070a, roughness: 0.6 }));
  face.position.set(0, 0.015, 0.045);
  face.scale.set(0.92, 1, 0.8);
  head.add(face);
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 6), M.glowEye);
    eye.position.set(sx * 0.072, 0.03, 0.17);
    eye.scale.set(1.25, 0.8, 0.8);
    head.add(eye);
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.36, 6), M.bone);
    horn.position.set(sx * 0.16, 0.16, -0.01);
    horn.rotation.z = sx * 0.62;
    horn.rotation.x = -0.2;
    head.add(horn);
  }
  // 투구 뺨가리개
  for (const sx of [-1, 1]) {
    const cheek = plate(0.11, 0.2, 0.03, M.plateDark, 0.02);
    cheek.position.set(sx * 0.15, -0.05, 0.1);
    cheek.rotation.set(0.1, sx * 0.5, sx * 0.2);
    head.add(cheek);
  }
  head.add(box(0.05, 0.36, 0.06, M.glowRed, 0, 0.04, 0.19));

  // 팔
  const makeArm = (sx) => {
    const sh = new THREE.Group(); sh.position.set(sx * 0.375, 0.55, 0); torso.add(sh);
    const up = latheBody([[0.082, -0.36], [0.098, -0.2], [0.09, -0.05], [0.078, 0.03]], 12, M.stone);
    sh.add(up);
    const el = new THREE.Group(); el.position.y = -0.38; sh.add(el);
    const fo = latheBody([[0.072, -0.34], [0.082, -0.2], [0.074, -0.04], [0.066, 0.02]], 12, M.plateDark);
    el.add(fo);
    // 팔 갑주 — 곡면 판 2장
    for (let k = 0; k < 2; k++) {
      const bracer = lamePlate(0.086 - k * 0.004, 0.1, k ? M.plate : M.plateDark, Math.PI * 1.35, 12);
      bracer.position.y = -0.09 - k * 0.12;
      el.add(bracer);
    }
    const hand = new THREE.Group(); hand.position.y = -0.36; el.add(hand);
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.072, 10, 8), M.bone);
    palm.scale.set(0.9, 1.05, 0.75);
    hand.add(palm);
    for (let f = 0; f < 3; f++) {
      const fin = new THREE.Mesh(new THREE.CapsuleGeometry(0.016, 0.05, 3, 6), M.bone);
      fin.position.set(-0.028 + f * 0.026, -0.075, 0.012);
      fin.rotation.x = 0.3;
      hand.add(fin);
    }
    return { sh, el, hand };
  };
  const armR = makeArm(1), armL = makeArm(-1);

  // 대검 — 홈이 파인 검신 · 뿔 코등이 · 발광 룬
  const sword = new THREE.Group();
  armR.hand.add(sword);
  sword.rotation.x = Math.PI;
  // 자루 — 감긴 손잡이 + 금장 고리
  sword.add(cyl(0.036, 0.042, 0.34, 8, M.rust, 0, -0.02, 0));
  for (let k = 0; k < 5; k++) {
    const wrapRing = new THREE.Mesh(new THREE.TorusGeometry(0.041, 0.008, 4, 9), M.gold);
    wrapRing.rotation.x = Math.PI / 2;
    wrapRing.position.y = -0.15 + k * 0.06;
    sword.add(wrapRing);
  }
  const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), M.bone);
  pommel.position.y = -0.2;
  pommel.scale.set(1, 0.8, 1);
  sword.add(pommel);
  // 코등이 — 좌우로 뻗은 뿔 + 중앙 보주
  sword.add(box(0.46, 0.055, 0.1, M.gold, 0, 0.15, 0));
  for (const sx of [-1, 1]) {
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.3, 5), M.bone);
    horn.position.set(sx * 0.24, 0.23, 0);
    horn.rotation.z = sx * -0.85;
    sword.add(horn);
  }
  sword.add(box(0.09, 0.09, 0.09, M.glowRed, 0, 0.15, 0.055));

  // 검신 — 테이퍼진 날 + 홈 + 발광 룬
  {
    const L = 1.62, W0 = 0.135, W1 = 0.09;
    const shape = new THREE.Shape();
    shape.moveTo(-W0, 0);
    shape.lineTo(-W1, L * 0.86);
    shape.lineTo(-W1 * 0.35, L * 0.985);
    shape.lineTo(0, L);
    shape.lineTo(W1 * 0.35, L * 0.985);
    shape.lineTo(W1, L * 0.86);
    shape.lineTo(W0, 0);
    shape.lineTo(W0 * 0.55, -0.05);
    shape.lineTo(-W0 * 0.55, -0.05);
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: 0.036, bevelEnabled: true, bevelSize: 0.01, bevelThickness: 0.008, bevelSegments: 1, curveSegments: 2,
    });
    g.translate(0, 0.18, -0.018);
    const blade = new THREE.Mesh(g, M.metal);
    blade.castShadow = true;
    sword.add(blade);
    // 중앙 홈 — 어두운 골 + 발광 심
    sword.add(box(0.05, L * 0.72, 0.03, M.plateDark, 0, 0.2 + L * 0.42, 0));
    sword.add(box(0.022, L * 0.68, 0.036, M.glowRed, 0, 0.22 + L * 0.42, 0));
    // 날 끝 발광
    sword.add(box(0.02, L * 0.55, 0.012, M.glowRed, W1 * 0.8, 0.2 + L * 0.45, 0));
    sword.add(box(0.02, L * 0.55, 0.012, M.glowRed, -W1 * 0.8, 0.2 + L * 0.45, 0));
    // 룬 새김 — 검신 아래쪽
    for (let k = 0; k < 5; k++) {
      const rune = box(0.016, 0.07, 0.045, M.glowRed, (k % 2 ? 1 : -1) * 0.05, 0.32 + k * 0.07, 0);
      rune.rotation.z = (k % 2 ? 1 : -1) * 0.3;
      sword.add(rune);
    }
  }

  // 다리
  const makeLeg = (sx) => {
    const hip = new THREE.Group(); hip.position.set(sx * 0.155, -0.06, 0); hips.add(hip);
    const th = latheBody([[0.098, -0.4], [0.118, -0.26], [0.108, -0.1], [0.096, 0.02]], 12, M.plateDark);
    hip.add(th);
    const kn = new THREE.Group(); kn.position.y = -0.5; hip.add(kn);
    const sh2 = latheBody([[0.082, -0.38], [0.098, -0.26], [0.09, -0.1], [0.08, 0.02]], 12, M.stone);
    kn.add(sh2);
    // 정강이 갑주 — 곡면 판
    const greave = lamePlate(0.108, 0.28, M.plate, Math.PI * 1.1, 12);
    greave.position.set(0, -0.2, 0.012);
    kn.add(greave);
    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.6), M.plateDark);
    knee.position.set(0, -0.03, 0.04);
    knee.rotation.x = 0.4;
    kn.add(knee);
    // 발 — 둥근 장화
    const ankle = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.16, 4, 10), M.plateDark);
    ankle.rotation.x = Math.PI / 2;
    ankle.scale.set(1.05, 1, 0.78);
    ankle.position.set(0, -0.44, 0.06);
    kn.add(ankle);
    const toe = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), M.plate);
    toe.scale.set(1, 0.6, 1.25);
    toe.position.set(0, -0.45, 0.19);
    kn.add(toe);
    return { hip, kn };
  };
  const legR = makeLeg(1), legL = makeLeg(-1);

  // 도포 자락 (천 셰이더)
  const skirtGeo = new THREE.CylinderGeometry(0.3, 0.52, 0.9, 16, 4, true);
  const skirtMat = clothMaterial(new THREE.MeshStandardMaterial(), { color: 0x541d18, roughness: 0.95, hem: 0.9, key: 'guardian' });
  const skirt = new THREE.Mesh(skirtGeo, skirtMat);
  skirt.position.y = -0.42;
  skirt.castShadow = true;
  hips.add(skirt);
  // 넝마
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    const rag = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.42 + Math.random() * 0.2), M.clothRed);
    rag.position.set(Math.cos(a) * 0.4, -0.7, Math.sin(a) * 0.4);
    rag.rotation.y = -a;
    hips.add(rag);
  }
  // 허리띠 — 가죽 + 금장 버클
  {
    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.11, 14), M.rust);
    belt.position.y = 0.02;
    hips.add(belt);
    hips.add(box(0.16, 0.13, 0.06, M.gold, 0, 0.02, 0.3));
    const gem = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), M.glowRed);
    gem.position.set(0, 0.02, 0.34);
    hips.add(gem);
    // 허리 갑옷 조각 (테셋) — 둘레로 늘어뜨린 판
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + 0.4;
      const lame = plate(0.22, 0.4, 0.035, M.plateDark, 0.02);
      lame.position.set(Math.cos(a) * 0.3, -0.24, Math.sin(a) * 0.3);
      lame.rotation.set(0.16, -a + Math.PI / 2, 0);
      hips.add(lame);
    }
  }
  // 망토 — 등 뒤로 흐르는 천
  {
    const capeGeo = new THREE.PlaneGeometry(0.9, 1.5, 7, 12);
    capeGeo.translate(0, -0.75, 0);
    {
      const p = capeGeo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i);
        const hang = Math.max(0, -y / 1.5);
        const tear = Math.abs(Math.sin(x * 22.0)) * 0.16 + Math.sin(x * 7.0) * 0.1;
        p.setY(i, y + (hang > 0.82 ? tear * (hang - 0.82) / 0.18 : 0));
        p.setZ(i, p.getZ(i) + Math.sin(y * 3.1 + x * 2.0) * 0.03 * hang);
      }
      capeGeo.computeVertexNormals();
    }
    const capeMat = clothMaterial(new THREE.MeshStandardMaterial(), { color: 0x4c1a15, roughness: 0.95, hem: 1.4, key: 'gcape' });
    const cape = new THREE.Mesh(capeGeo, capeMat);
    cape.position.set(0, 0.72, -0.22);
    cape.rotation.x = 0.12;
    cape.castShadow = false;
    torso.add(cape);
  }

  // 가슴 코어
  const core = new THREE.Sprite(new THREE.SpriteMaterial({
    map: TEX.glow, color: 0xff4a2a, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  core.position.set(0, 0.5, 0.38);
  core.scale.setScalar(1.1);
  torso.add(core);

  consolidate(root);
  mergeSubtree(hips, [torso, legR.hip, legL.hip, skirt]);
  mergeSubtree(torso, [head, armR.sh, armL.sh]);
  mergeSubtree(head, []);
  for (const a of [armR, armL]) { mergeSubtree(a.sh, [a.el]); mergeSubtree(a.el, []); }
  for (const l of [legR, legL]) { mergeSubtree(l.hip, [l.kn]); mergeSubtree(l.kn, []); }
  // 팔·다리는 그림자 제외 (실루엣만 본체가 만든다)
  for (const a of [armR, armL]) { a.sh.traverse((o) => { if (o.isMesh) o.castShadow = false; }); }
  for (const l of [legR, legL]) { l.hip.traverse((o) => { if (o.isMesh) o.castShadow = false; }); }
  return { root, body, hips, torso, head, armR, armL, legR, legL, sword, core, skirt };
}

/* 그림자 창병 — 후드 · 장창 */
function makeSpear() {
  const F = makeFrame({ hipY: 0.96, hipR: 0.18, chestR1: 0.23, chestR2: 0.19, chestH: 0.62, headR: 0.17 });
  const { root, body, hips, torso, head } = F;

  const cloak = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.44, 1.15, 14, 6, true), M.cloth);
  cloak.position.y = 0.1;
  cloak.material.side = THREE.DoubleSide;
  cloak.castShadow = true;
  torso.add(cloak);

  // 후드
  const hood = latheBody([[0.235, -0.02], [0.245, 0.06], [0.21, 0.16], [0.13, 0.24], [0.03, 0.28]], 16, M.cloth, 1, 1.02);
  hood.position.y = 0.03;
  head.add(hood);
  const hoodPeak = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.24, 8), M.cloth);
  hoodPeak.position.set(0, 0.24, -0.02);
  hoodPeak.rotation.x = -0.3;
  head.add(hoodPeak);
  const mask = plate(0.19, 0.25, 0.04, M.bone, 0.03);
  mask.position.set(0, -0.03, 0.13);
  head.add(mask);
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.014, 0.02), M.glowCyan);
    eye.position.set(sx * 0.05, 0.005, 0.17);
    head.add(eye);
  }
  head.add(box(0.03, 0.08, 0.02, M.glowCyan, 0, -0.1, 0.17));

  const makeArm = (sx) => {
    const sh = new THREE.Group(); sh.position.set(sx * 0.245, 0.5, 0); torso.add(sh);
    const up = latheBody([[0.048, -0.32], [0.06, -0.18], [0.056, -0.04], [0.05, 0.02]], 10, M.cloth);
    sh.add(up);
    const el = new THREE.Group(); el.position.y = -0.32; sh.add(el);
    const fo = latheBody([[0.04, -0.3], [0.05, -0.16], [0.046, -0.02], [0.042, 0.02]], 10, M.cloth);
    el.add(fo);
    // 손목 감개
    const wrapB = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.047, 0.09, 10, 1, true), M.boneDark);
    wrapB.position.y = -0.24;
    el.add(wrapB);
    const hand = new THREE.Group(); hand.position.y = -0.32; el.add(hand);
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), M.boneDark);
    palm.scale.set(0.85, 1.1, 0.7);
    hand.add(palm);
    return { sh, el, hand };
  };
  const armR = makeArm(1), armL = makeArm(-1);

  // 장창
  const spear = new THREE.Group();
  armR.hand.add(spear);
  spear.rotation.x = Math.PI;
  spear.add(cyl(0.026, 0.03, 3.1, 8, M.rust, 0, 0.55, 0));
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.5, 5), M.metal);
  tip.position.y = 2.32; spear.add(tip);
  const blade = box(0.13, 0.34, 0.02, M.glowCyan, 0, 2.1, 0);
  spear.add(blade);
  const tassel = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.26, 6, 1, true), M.clothRed);
  tassel.position.y = 1.98;
  spear.add(tassel);
  for (let k = 0; k < 3; k++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.008, 4, 8), M.gold);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.2 + k * 0.6;
    spear.add(ring);
  }

  const makeLeg = (sx) => {
    const hip = new THREE.Group(); hip.position.set(sx * 0.095, -0.04, 0); hips.add(hip);
    const th = latheBody([[0.058, -0.36], [0.075, -0.22], [0.07, -0.06], [0.062, 0.02]], 10, M.cloth);
    hip.add(th);
    const kn = new THREE.Group(); kn.position.y = -0.45; hip.add(kn);
    const sh3 = latheBody([[0.045, -0.36], [0.058, -0.22], [0.052, -0.04], [0.048, 0.02]], 10, M.cloth);
    kn.add(sh3);
    const ft = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.15, 4, 8), M.stoneDark);
    ft.rotation.x = Math.PI / 2;
    ft.scale.set(1, 1, 0.7);
    ft.position.set(0, -0.38, 0.06);
    kn.add(ft);
    return { hip, kn };
  };
  const legR = makeLeg(1), legL = makeLeg(-1);

  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.44, 0.86, 14, 3, true), M.cloth);
  skirt.position.y = -0.4;
  skirtside(skirt);
  hips.add(skirt);

  consolidate(root);
  mergeSubtree(hips, [torso, legR.hip, legL.hip, skirt]);
  mergeSubtree(torso, [head, armR.sh, armL.sh]);
  mergeSubtree(head, []);
  for (const a of [armR, armL]) { mergeSubtree(a.sh, [a.el]); mergeSubtree(a.el, []); }
  for (const l of [legR, legL]) { mergeSubtree(l.hip, [l.kn]); mergeSubtree(l.kn, []); }
  for (const a of [armR, armL]) { a.sh.traverse((o) => { if (o.isMesh) o.castShadow = false; }); }
  for (const l of [legR, legL]) { l.hip.traverse((o) => { if (o.isMesh) o.castShadow = false; }); }
  return { root, body, hips, torso, head, armR, armL, legR, legL, sword: spear, skirt };
}
function skirtside(m) { m.material.side = THREE.DoubleSide; }

/* 제단의 수호신 — 거대 갑주 · 부유 룬 링 · 오라 */
function makeBoss() {
  const F = makeFrame({ hipY: 1.78, hipR: 0.46, chestR1: 0.74, chestR2: 0.52, chestH: 1.34, headR: 0.34 });
  const { root, body, hips, torso, head } = F;

  // 흉갑
  const chestPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.6, 0.9, 14, 1, true, -1.15, 2.3), M.plate);
  chestPlate.position.set(0, 0.86, 0.02);
  chestPlate.material.side = THREE.DoubleSide;
  torso.add(chestPlate);
  for (let i = 0; i < 4; i++) {
    const lam = plate(1.25 - i * 0.06, 0.2, 0.06, M.plateDark, 0.05);
    lam.position.set(0, 0.4 + i * 0.22, 0.6);
    lam.rotation.x = 0.1;
    torso.add(lam);
    torso.add(box(1.25 - i * 0.06, 0.025, 0.07, M.gold, 0, 0.5 + i * 0.22, 0.62));
  }
  // 룬 균열
  for (let i = 0; i < 12; i++) {
    const c = box(0.03, 0.2 + Math.random() * 0.4, 0.03, M.glowRed,
      (Math.random() - 0.5) * 0.9, 0.3 + i * 0.08, 0.58);
    c.rotation.z = (Math.random() - 0.5) * 0.8;
    torso.add(c);
  }
  // 어깨
  for (const sx of [-1, 1]) {
    const pad = new THREE.Mesh(new THREE.SphereGeometry(0.36, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), M.plateDark);
    pad.position.set(sx * 0.76, 1.1, 0);
    pad.scale.set(1.2, 0.95, 1.15);
    pad.castShadow = true;
    torso.add(pad);
    for (let k = 0; k < 3; k++) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.5 + k * 0.14, 5), M.bone);
      spike.position.set(sx * (0.86 + k * 0.09), 1.34 + k * 0.06, -0.1 + k * 0.16);
      spike.rotation.z = sx * (0.5 + k * 0.15);
      torso.add(spike);
    }
    // 부유 파편
    for (let k = 0; k < 3; k++) {
      const shard = new THREE.Mesh(displaceGeometry(new THREE.TetrahedronGeometry(0.14 + Math.random() * 0.1, 0), 0.3, 2.2, k * 3), M.stoneDark);
      shard.position.set(sx * (1.05 + k * 0.14), 1.0 + k * 0.24, (k - 1) * 0.26);
      shard.userData.float = { ph: Math.random() * TAU, amp: 0.08 + Math.random() * 0.08, sp: 0.6 + Math.random() };
      torso.add(shard);
    }
  }
  // 목 · 머리
  torso.add(cyl(0.14, 0.16, 0.2, 10, M.stoneDark, 0, 1.4, 0));
  const helm = new THREE.Mesh(new THREE.SphereGeometry(0.35, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.7), M.plate);
  helm.position.y = 0.1;
  helm.scale.set(1, 1.05, 1.03);
  head.add(helm);
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.31, 14, 12), new THREE.MeshStandardMaterial({ color: 0x07070a, roughness: 0.55 }));
  face.position.set(0, 0.05, 0.08);
  face.scale.set(0.92, 1, 0.78);
  head.add(face);
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.058, 10, 8), M.glowEye);
    eye.position.set(sx * 0.12, 0.07, 0.29);
    eye.scale.set(1.3, 0.85, 0.7);
    head.add(eye);
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.085, 1.0, 6), M.bone);
    horn.position.set(sx * 0.28, 0.34, -0.04);
    horn.rotation.z = sx * 0.6;
    horn.rotation.x = -0.26;
    head.add(horn);
  }
  // 이빨
  for (let i = 0; i < 6; i++) {
    const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.13, 4), M.bone);
    tooth.position.set(-0.12 + i * 0.05, -0.1, 0.27);
    tooth.rotation.x = Math.PI;
    head.add(tooth);
  }
  // 왕관 룬
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU;
    head.add(box(0.05, 0.22, 0.03, M.glowRed, Math.cos(a) * 0.28, 0.3, Math.sin(a) * 0.28 + 0.06));
  }

  const makeArm = (sx) => {
    const sh = new THREE.Group(); sh.position.set(sx * 0.75, 1.0, 0); torso.add(sh);
    const up = latheBody([[0.17, -0.6], [0.195, -0.36], [0.18, -0.1], [0.16, 0.04]], 14, M.plateDark);
    sh.add(up);
    const el = new THREE.Group(); el.position.y = -0.62; sh.add(el);
    const fo = latheBody([[0.14, -0.56], [0.165, -0.36], [0.15, -0.1], [0.135, 0.04]], 14, M.plate);
    el.add(fo);
    for (let k = 0; k < 2; k++) {
      const b = lamePlate(0.178 - k * 0.006, 0.15, k ? M.plate : M.plateDark, Math.PI * 1.4, 14);
      b.position.y = -0.16 - k * 0.2;
      el.add(b);
    }
    const hand = new THREE.Group(); hand.position.y = -0.64; el.add(hand);
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), M.boneDark);
    palm.scale.set(1, 1.05, 0.8);
    hand.add(palm);
    return { sh, el, hand };
  };
  const armR = makeArm(1), armL = makeArm(-1);

  // 대부 (거대 도끼)
  const axe = new THREE.Group();
  armR.hand.add(axe);
  axe.rotation.x = Math.PI;
  axe.add(cyl(0.075, 0.085, 2.5, 8, M.rust, 0, 0.45, 0));
  const headBlade = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 0.1, 3, 1, false, 0, Math.PI * 0.62), M.metal);
  headBlade.position.set(0, 1.65, 0.05);
  headBlade.rotation.z = Math.PI;
  headBlade.rotation.x = Math.PI / 2;
  headBlade.castShadow = true;
  axe.add(headBlade);
  axe.add(box(0.9, 0.06, 0.06, M.glowRed, 0, 1.65, 0.72));
  const spur = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.6, 4), M.metal);
  spur.position.set(0, 1.65, -0.5);
  spur.rotation.x = -Math.PI / 2;
  axe.add(spur);

  const makeLeg = (sx) => {
    const hip = new THREE.Group(); hip.position.set(sx * 0.27, -0.1, 0); hips.add(hip);
    const th = latheBody([[0.17, -0.72], [0.21, -0.44], [0.195, -0.12], [0.18, 0.04]], 14, M.plateDark);
    hip.add(th);
    const kn = new THREE.Group(); kn.position.y = -0.82; hip.add(kn);
    const sh4 = latheBody([[0.14, -0.66], [0.17, -0.42], [0.155, -0.1], [0.145, 0.04]], 14, M.plate);
    kn.add(sh4);
    const greave = lamePlate(0.18, 0.42, M.plateDark, Math.PI * 1.1, 14);
    greave.position.set(0, -0.34, 0.02);
    kn.add(greave);
    const ft = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.3, 4, 10), M.plateDark);
    ft.rotation.x = Math.PI / 2;
    ft.scale.set(1.1, 1, 0.8);
    ft.position.set(0, -0.68, 0.1);
    kn.add(ft);
    return { hip, kn };
  };
  const legR = makeLeg(1), legL = makeLeg(-1);

  // 망토
  const capeGeo = new THREE.PlaneGeometry(1.7, 2.3, 10, 14);
  capeGeo.translate(0, -1.15, 0);
  {
    const p = capeGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i);
      const hang = Math.max(0, -y / 2.3);
      const tear = Math.abs(Math.sin(x * 14.0)) * 0.3 + Math.sin(x * 5.0) * 0.14;
      p.setY(i, y + (hang > 0.78 ? tear * (hang - 0.78) / 0.22 : 0));
      p.setZ(i, p.getZ(i) + Math.sin(y * 2.6 + x * 1.6) * 0.05 * hang);
    }
    capeGeo.computeVertexNormals();
  }
  const capeMat = clothMaterial(new THREE.MeshStandardMaterial(), { color: 0x5d1c18, roughness: 0.95, hem: 2.2, key: 'bosscape' });
  const cape = new THREE.Mesh(capeGeo, capeMat);
  cape.position.set(0, 1.5, -0.55);
  cape.rotation.x = 0.1;
  cape.castShadow = true;
  torso.add(cape);

  // 부유 룬 링
  const ring = new THREE.Group();
  ring.position.y = 1.9;
  root.add(ring);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    const tab = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.5, 0.06), M.stoneDark);
    tab.position.set(Math.cos(a) * 2.15, Math.sin(i * 1.3) * 0.14, Math.sin(a) * 2.15);
    tab.rotation.y = -a;
    ring.add(tab);
    const rune = box(0.09, 0.16, 0.02, M.glowRed, Math.cos(a) * 2.15, Math.sin(i * 1.3) * 0.14, Math.sin(a) * 2.15);
    rune.rotation.y = -a;
    ring.add(rune);
  }
  const aura = new THREE.Sprite(new THREE.SpriteMaterial({
    map: TEX.glow, color: 0xff4422, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  aura.position.y = 1.6;
  aura.scale.setScalar(7.5);
  root.add(aura);

  consolidate(root);
  mergeSubtree(hips, [torso, legR.hip, legL.hip]);
  mergeSubtree(torso, [head, armR.sh, armL.sh, cape]);
  mergeSubtree(head, []);
  for (const a of [armR, armL]) { mergeSubtree(a.sh, [a.el]); mergeSubtree(a.el, []); }
  for (const l of [legR, legL]) { mergeSubtree(l.hip, [l.kn]); mergeSubtree(l.kn, []); }
  return { root, body, hips, torso, head, armR, armL, legR, legL, sword: axe, skirt: cape, runeRing: ring, aura };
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

    const built = this.mgr.chars ? this.mountGlb() : (type === 'boss' ? makeBoss() : type === 'spear' ? makeSpear() : makeGuardian());
    this.rig = built;
    this.root = built.root;
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
    // 적은 발밑 블롭 그림자를 쓰므로 실시간 그림자 캐스터에서 제외 (드로우콜 절감)
    this.root.traverse((o) => { if (o.isMesh) o.castShadow = false; });
    // 원거리 LOD — GLB 캐릭터는 메쉬가 스킨 공유이므로 프록시를 만들지 않는다
    if (!this.char) {
      this.farProxy = bakeMerged(this.root, { castShadow: false });
      this.farProxy.visible = false;
      this.root.add(this.farProxy);
    } else {
      this.farProxy = null;
    }
    this.farMode = false;
    manager.scene.add(this.root);

    this.shadow = new THREE.Mesh(
      new THREE.CircleGeometry(this.isBoss ? 1.8 : 0.72, 20),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.26, depthWrite: false }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.copy(this.pos).setY(this.pos.y + 0.02);
    manager.scene.add(this.shadow);

    const tg = new THREE.RingGeometry(cfg.reach * 0.22, cfg.reach * 0.94, 28, 1, -cfg.arc / 2, cfg.arc);
    const tm = new THREE.MeshBasicMaterial({ color: 0xff2a12, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    this.tele = new THREE.Mesh(tg, tm);
    this.tele.rotation.x = -Math.PI / 2;
    this.tele.position.copy(this.pos).setY(this.pos.y + 0.06);
    this.tele.visible = false;
    manager.scene.add(this.tele);

    // 전조 보강 — 바닥에 회전하는 룬 링
    const rg = new THREE.RingGeometry(cfg.reach * 0.34, cfg.reach * 0.98, 48);
    const rm = new THREE.MeshBasicMaterial({
      map: TEX.runeRing, color: 0xff6a2a, transparent: true, opacity: 0, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.teleRune = new THREE.Mesh(rg, rm);
    this.teleRune.rotation.x = -Math.PI / 2;
    this.teleRune.position.copy(this.pos).setY(this.pos.y + 0.09);
    this.teleRune.visible = false;
    manager.scene.add(this.teleRune);

    // 무기 충전 발광 — 전조가 깊어질수록 무기 끝이 타오른다
    this.chargeGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: TEX.glow, color: this.isBoss ? 0xff4422 : 0xff8a3a, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.chargeGlow.scale.setScalar(0.01);
    this.chargeGlow.position.set(0, this.isBoss ? 1.75 : 1.42, 0);
    this.chargeGlow.userData.noMerge = true;
    if (built.sword) {
      // GLB 무기는 손 소켓 로컬 좌표라 검끝 위치로 옮긴다
      if (this.char) this.chargeGlow.position.set(0, (built.sword.userData.bladeLength || 1.1) * 0.86, 0);
      built.sword.add(this.chargeGlow);
    }

    this.barPos = new THREE.Vector3();
    this._v = new THREE.Vector3();
    this._dir = new THREE.Vector3();
  }

  /* ── 실물 GLB 적 장착 ─────────────────────────────── */
  mountGlb() {
    const kind = this.type === 'boss' ? 'boss' : this.type === 'spear' ? 'spearman' : 'guardian';
    const ch = this.mgr.chars.create(kind);
    this.char = ch;
    this.animKey = '';
    const body = new THREE.Group();
    body.add(ch.root);
    const root = new THREE.Group();
    root.add(body);
    ch.play('idle', { fade: 0, restart: true });
    return { root, body, core: null, sword: ch.weapon || null, char: ch };
  }

  animateChar(dt, moveSpeed) {
    const c = this.char;
    const moving = moveSpeed > 0.25;
    const spd = moveSpeed / Math.max(0.1, this.cfg.chaseSpeed);
    let name = 'idle';
    let rate = 1;
    let once = false;
    let fade = 0.16;

    if (!this.alive) { name = 'death'; once = true; rate = 0.9; fade = 0.08; }
    else if (this.stagger > 0) { name = 'hit'; once = true; rate = 1.5; fade = 0.06; }
    else if (this.state === 'windup' || this.state === 'strike') {
      name = 'attack';
      const total = this.cfg.windup + this.cfg.active + this.cfg.recover;
      const cd = c.clipOf(name) ? c.clipOf(name).duration : total;
      rate = cd / Math.max(0.35, total);
      once = true;
      fade = 0.1;
    } else if (moving) {
      name = spd > 0.62 ? 'run' : 'walk';
      rate = clamp(moveSpeed / (spd > 0.62 ? 4.2 : 1.6), 0.6, 1.8);
    }
    if (this.phase2 && this.alive && !once) rate *= 1.18;

    if (name !== this.animKey || (once && this.state === 'windup' && this._lastState !== 'windup')) {
      c.play(name, { fade, once, timeScale: rate, restart: true, clamp: once });
      this.animKey = name;
    } else if (c.actionOf(name)) {
      c.actionOf(name).timeScale = rate;
    }
    this._lastState = this.state;
    c.update(dt);

    // 피격 섬광 — 인스턴스 재질의 발광만 잠깐 올린다
    if (this.hitFlash > 0 && c.mats) {
      const f = this.hitFlash;
      for (const m of c.mats) {
        const base = m.userData.baseEmissive;
        if (!base) continue;
        m.emissive.copy(base).lerp(new THREE.Color(0xff4a2a), f * 0.38);
        m.emissiveIntensity = (m.userData.baseEI || 0) + f * 0.55;
      }
    } else if (this._flashOff !== true && c.mats) {
      for (const m of c.mats) {
        if (m.userData.baseEmissive) { m.emissive.copy(m.userData.baseEmissive); m.emissiveIntensity = m.userData.baseEI || 0; }
      }
      this._flashOff = true;
    }
    if (this.hitFlash > 0) this._flashOff = false;
  }

  dispose() {
    this.mgr.scene.remove(this.root);
    this.mgr.scene.remove(this.shadow);
    this.mgr.scene.remove(this.tele);
    this.mgr.scene.remove(this.teleRune);
    if (this.char) {
      // 스킨 메쉬 지오메트리는 프로토타입 공유 — 재질만 정리하고 믹서 정지
      if (this.char.mixer) this.char.mixer.stopAllAction();
      this.root.traverse((o) => { if (o.isMesh && o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose()); } });
    } else {
      this.root.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); } });
    }
    this.teleRune.geometry.dispose();
    this.teleRune.material.dispose();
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
    const p = this.pos.clone().setY(this.pos.y + this.cfg.height * 0.6);
    this.mgr.fx.hitSpark(p, this.isBoss ? 0xff8855 : 0xffd2a0, heavy ? 14 : 8, heavy ? 1.2 : 0.9);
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
    this.teleRune.visible = false;
    if (this.chargeGlow) this.chargeGlow.material.opacity = 0;
    this.mgr.onEnemyKilled?.(this);
  }

  update(dt, player) {
    if (this.removed) return;
    const cfg = this.cfg;

    if (!this.alive) {
      this.deadT += dt;
      const p = clamp(this.deadT / 2.4, 0, 1);
      if (!this.char) {
        this.root.rotation.x = -Math.min(1.3, this.deadT * 2.2);
        this.root.position.y = this.pos.y - p * 0.8;
      } else {
        this.root.position.y = this.pos.y;
        this.root.position.x = this.pos.x;
        this.root.position.z = this.pos.z;
        this.animateChar(dt, 0);
      }
      this.root.traverse((o) => {
        if (o.isMesh && o.material && o.material.transparent !== undefined) {
          if (!o.material.__cloned) { o.material = o.material.clone(); o.material.__cloned = true; }
          o.material.transparent = true;
          o.material.opacity = 1 - p * 0.95;
        }
      });
      this.shadow.material.opacity = 0.26 * (1 - p);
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

    // 원거리 LOD 전환 — 46m 밖은 프록시 1세트로
    const wantFar = dist > 36 && this.state !== 'windup' && this.state !== 'strike';
    if (wantFar !== this.farMode) {
      this.farMode = wantFar;
      if (this.char) {
        // 근접 LOD — 애니메이션 갱신만 멈추고 모델은 유지
        this.rig.body.visible = true;
      } else {
        this.rig.body.visible = !wantFar;
        this.farProxy.visible = wantFar;
        if (this.rig.core) this.rig.core.visible = !wantFar;
      }
    }
    const inAggro = dist < cfg.aggro && player.alive;
    if (inAggro) this.engaged = true;

    if (this.stagger > 0) {
      this.stagger -= dt;
      this.state = 'stagger';
      this.vel.multiplyScalar(1 - Math.min(1, dt * 3));
    } else if (this.state === 'stagger') {
      this.state = 'chase';
      this.stateT = 0;
    }
    if (this.state !== 'windup') {
      if (this.teleRune) { this.teleRune.visible = false; this.teleRune.material.opacity = 0; }
      if (this.chargeGlow) this.chargeGlow.material.opacity = Math.max(0, this.chargeGlow.material.opacity - dt * 4);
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
      this.tele.material.opacity = (0.22 + p * 0.62) * (0.62 + Math.sin(this.stateT * 22) * 0.25);
      this.tele.position.set(this.pos.x, this.pos.y + 0.06, this.pos.z);
      this.tele.rotation.set(-Math.PI / 2, 0, -this.yaw + Math.PI / 2);
      // 룬 링 — 빠르게 돌며 밝아진다
      this.teleRune.visible = true;
      this.teleRune.position.set(this.pos.x, this.pos.y + 0.09, this.pos.z);
      this.teleRune.rotation.z = -this.yaw + this.stateT * (2.2 + p * 5.0);
      this.teleRune.material.opacity = (0.10 + p * 0.62) * (0.7 + Math.sin(this.stateT * 14) * 0.3);
      this.teleRune.scale.setScalar(0.72 + p * 0.36);
      // 무기 충전
      this.chargeGlow.material.opacity = Math.min(1, p * 1.5) * (0.55 + Math.sin(this.stateT * 18) * 0.2);
      this.chargeGlow.scale.setScalar((0.25 + p * 1.5) * (this.isBoss ? 1.9 : 1));
      if (p >= 1) {
        this.state = 'strike';
        this.stateT = 0;
        this.tele.visible = false;
        this.teleRune.visible = false;
        this.chargeGlow.material.opacity = 0;
        this.mgr.onStrike?.(this);
      }
    } else if (this.state === 'strike') {
      const strikeDur = cfg.active;
      if (!this.hasHit) {
        this.hasHit = true;
        const facing = this._dir.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
        const dot = toP.clone().normalize().dot(facing);
        if (dist < cfg.reach + 0.6 && dot > Math.cos(cfg.arc / 2)) {
          player.takeDamage(cfg.damage * (this.phase2 ? 1.2 : 1), this.pos.clone(), { knock: this.isBoss ? 8 : 4.5 });
        }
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

    if (moveSpeed > 0) {
      const dir = this._dir.set(Math.sin(targetYaw), 0, Math.cos(targetYaw));
      this.vel.x = damp(this.vel.x, dir.x * moveSpeed, 5, dt);
      this.vel.z = damp(this.vel.z, dir.z * moveSpeed, 5, dt);
    } else {
      this.vel.x = damp(this.vel.x, 0, 6, dt);
      this.vel.z = damp(this.vel.z, 0, 6, dt);
    }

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

    let dyaw = ((targetYaw - this.yaw + Math.PI * 3) % TAU) - Math.PI;
    this.yaw += dyaw * Math.min(1, dt * (this.state === 'chase' ? 7 : 4));
    this.root.rotation.y = this.yaw;
    this.root.position.copy(this.pos);
    this.shadow.position.set(this.pos.x, this.pos.y + 0.02, this.pos.z);
    this.tele.position.set(this.pos.x, this.pos.y + 0.06, this.pos.z);

    if (!this.farMode) this.animate(dt, moveSpeed);
    else if (this.char) this.char.update(dt * 0.35);

    this.barPos.set(this.pos.x, this.pos.y + cfg.height + 0.45, this.pos.z);
    this.viewDist = dist;
  }

  animate(dt, moveSpeed) {
    if (this.char) { this.animateChar(dt, moveSpeed); return; }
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

    if (this.hitFlash > 0) lean += Math.sin(this.hitFlash * 40) * 0.05;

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
    R.head.rotation.x = damp(R.head.rotation.x, this.state === 'windup' ? -0.12 : 0, 6, dt);

    if (R.core) {
      R.core.material.color.setHex(this.state === 'windup' ? 0xff2a10 : 0xff4a2a);
      R.core.scale.setScalar(1.0 + Math.sin(ph * 2) * 0.1);
    }
    if (R.runeRing) {
      R.runeRing.rotation.y += dt * (this.phase2 ? 1.6 : 0.7);
      R.runeRing.rotation.z = Math.sin(this.mgr.time * 0.7) * 0.08;
      R.runeRing.position.y = 1.9 + Math.sin(this.mgr.time * 0.9) * 0.12;
    }
    if (R.aura) {
      R.aura.material.opacity = 0.28 + Math.sin(this.mgr.time * 2.1) * 0.08 + (this.phase2 ? 0.12 : 0);
      R.aura.scale.setScalar(7.5 + Math.sin(this.mgr.time * 1.7) * 0.5);
    }
  }
}

/* ═══════════════════════════════════════════════════════ */
export class EnemyManager {
  constructor({ scene, world, fx, hud, audio, player, chars }) {
    this.scene = scene;
    this.world = world;
    this.fx = fx;
    this.hud = hud;
    this.audio = audio;
    this.player = player;
    this.chars = chars || null;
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
      ['guardian', 31, 27], ['guardian', -68, 36], ['guardian', -98, 12],
      ['spear', 68, 8], ['spear', 98, 32], ['spear', -30, 44],
    ];
    for (const [type, x, z] of S) this.list.push(new Enemy(this, type, x, z));
    this.guardianTotal = this.list.filter((e) => e.type === 'guardian').length;

    this.boss = new Enemy(this, 'boss', 0, -136);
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
    this.fx.beamPillar(new THREE.Vector3(0, 16, -136), 0xffd9a0);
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
      this.fx.hitSpark(new THREE.Vector3(e.pos.x, e.pos.y + e.cfg.height * 0.55, e.pos.z), heavy ? 0xffc078 : 0xffe6c0, heavy ? 18 : 10, heavy ? 1.4 : 0.9);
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
