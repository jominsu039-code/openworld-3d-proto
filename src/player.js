import * as THREE from 'three';
import { groundHeight, heightAt, POND, POND_Y } from './world.js';
import { U, TEX, clothMaterial, pbrMat } from './pbr.js';
import { mergeDirect, mergeSubtree, capsule, box, cyl, tube } from './util.js';

/* ═══════════════════════════════════════════════════════════════
   검객 — 다관절 무사 모델 + 3C 컨트롤러 + 프레임 데이터 전투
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

/* ── 검객 모델 ─────────────────────────────────────── */
/* ── 검객 모델 — 곡면 인체 · 도포 · 삿갓 ───────────────────
   LatheGeometry(회전체)와 테이퍼 튜브로 어깨·가슴·허리·소매·자락의
   실루엣을 만들고, 관절은 그룹으로 남겨 포즈 애니메이션이 그대로 돈다. */
let _bladeGlowTex = null;
function bladeGlowTexture() {
  if (_bladeGlowTex) return _bladeGlowTex;
  const c = document.createElement('canvas');
  c.width = 32; c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, 'rgba(150,205,255,0)');
  grad.addColorStop(0.18, 'rgba(190,225,255,0.55)');
  grad.addColorStop(0.62, 'rgba(225,245,255,0.95)');
  grad.addColorStop(0.92, 'rgba(255,255,255,0.4)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 256);
  // 가로 방향 부드러운 감쇠
  const side = g.createLinearGradient(0, 0, 32, 0);
  side.addColorStop(0, 'rgba(0,0,0,0.75)');
  side.addColorStop(0.5, 'rgba(0,0,0,0)');
  side.addColorStop(1, 'rgba(0,0,0,0.75)');
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = side;
  g.fillRect(0, 0, 32, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  _bladeGlowTex = t;
  return t;
}

function buildSwordsman() {
  /* 재질 — 하나의 팔레트를 모든 부위가 공유한다 (드로우콜 절감) */
  const skin = new THREE.MeshStandardMaterial({ color: 0xcaa073, roughness: 0.7, emissive: 0x1a0e07, emissiveIntensity: 0.14 });
  const skinShade = new THREE.MeshStandardMaterial({ color: 0x9c6f4c, roughness: 0.78 });
  const robe = pbrMat('wood', { repeat: 2.6, color: 0x31506d, roughness: 0.95, normalScale: 0.7 });
  const robeLt = new THREE.MeshStandardMaterial({ color: 0x4b6c8e, roughness: 0.9, side: THREE.DoubleSide });
  const inner = new THREE.MeshStandardMaterial({ color: 0xd3cab5, roughness: 0.95, side: THREE.DoubleSide });
  const red = new THREE.MeshStandardMaterial({ color: 0x9e3527, roughness: 0.88, side: THREE.DoubleSide });
  const hair = new THREE.MeshStandardMaterial({ color: 0x15161c, roughness: 0.58 });
  const leather = new THREE.MeshStandardMaterial({ color: 0x574030, roughness: 0.74 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xb3becc, roughness: 0.3, metalness: 0.85 });
  const edge = new THREE.MeshStandardMaterial({ color: 0xdcecff, emissive: 0x8fc4ff, emissiveIntensity: 0.22, roughness: 0.14, metalness: 0.9 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xb08b3a, roughness: 0.3, metalness: 0.88 });
  const wrap = new THREE.MeshStandardMaterial({ color: 0x2b3038, roughness: 0.93 });
  const straw = new THREE.MeshStandardMaterial({
    map: TEX.straw, color: 0xd8bb84, roughness: 0.96, side: THREE.DoubleSide,
    emissive: 0x2a1d0c, emissiveIntensity: 0.3,
  });
      const cord = new THREE.MeshStandardMaterial({ color: 0x9c8a5e, roughness: 0.95 });
  const jade = new THREE.MeshStandardMaterial({ color: 0x4f8a6a, roughness: 0.3, metalness: 0.2 });
    const glowMat = new THREE.MeshBasicMaterial({
    map: bladeGlowTexture(), color: 0x9fd0ff, transparent: true, opacity: 0.34,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });

  /* 회전체 — (반지름, 높이) 목록 */
  const lathe = (pts, seg, mat, scaleZ = 1) => {
    const v = pts.map((p) => new THREE.Vector2(Math.max(0.0008, p[0]), p[1]));
    const g = new THREE.LatheGeometry(v, seg);
    if (scaleZ !== 1) g.scale(1, 1, scaleZ);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.castShadow = true; m.receiveShadow = true;
    return m;
  };
  /* 원뿔대 관 — 팔다리 */
  const limb = (r0, r1, len, mat, seg = 14) => lathe([[r1, -len], [r1 * 1.04, -len * 0.75], [(r0 + r1) * 0.5, -len * 0.4], [r0, 0]], seg, mat);

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const hips = new THREE.Group();
  hips.position.y = 0.93;
  body.add(hips);

  /* 골반 — 부드러운 곡면 */
  {
    const pelvis = lathe([[0.14, -0.1], [0.175, -0.02], [0.185, 0.07], [0.16, 0.14], [0.0, 0.16]], 18, robe, 0.82);
    hips.add(pelvis);
    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.183, 0.036, 8, 26), red);
    belt.rotation.x = Math.PI / 2;
    belt.scale.set(1, 0.84, 1);
    belt.position.y = 0.075;
    hips.add(belt);
    const buckle = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.02, 10), brass);
    buckle.rotation.x = Math.PI / 2;
    buckle.position.set(0, 0.075, 0.155);
    hips.add(buckle);
  }

  /* 도포 자락 — 12겹 주름이 흐르는 회전체 + 앞섶 */
  const skirt = new THREE.Group();
  skirt.position.y = 0.02;
  hips.add(skirt);
  const robeCloth = clothMaterial(robe, { color: 0x2f4d69, roughness: 0.95, hem: 0.95, key: 'robe4' });
  const skirtMesh = (() => {
    const PROFILE = [[0.345, -0.86], [0.322, -0.72], [0.295, -0.55], [0.262, -0.36], [0.232, -0.17], [0.208, -0.02], [0.195, 0.03]];
    const g = new THREE.LatheGeometry(PROFILE.map((p) => new THREE.Vector2(p[0], p[1])), 28);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const a = Math.atan2(z, x);
      const drop = clamp((0.03 - y) / 0.89, 0, 1);
      const pleat = 1 + Math.cos(a * 12) * 0.035 * (0.35 + drop);
      // 앞은 살짝 갈라지고 뒤는 길게 끌린다
      const front = Math.max(0, Math.sin(a)) * 0.085 * drop * drop;
      const back = Math.max(0, -Math.sin(a)) * 0.11 * drop * drop;
      const hemWave = Math.cos(a * 7 + 0.6) * 0.022 * drop;
      p.setXYZ(i, x * pleat + Math.sin(a) * front * 0.3, y + hemWave - back * 0.35, z * pleat + front - back);
    }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, robeCloth);
    m.castShadow = true;
    return m;
  })();
  skirt.add(skirtMesh);
  // 자락 끝 단 — 붉은 안단
  {
    const hem = new THREE.Mesh(new THREE.CylinderGeometry(0.352, 0.356, 0.05, 32, 1, true), red);
    hem.position.y = -0.845;
    hem.material.side = THREE.DoubleSide;
    skirt.add(hem);
  }
  // 앞섶 — 겹쳐 흐르는 두 자락
  for (const sx of [-1, 1]) {
    const g = new THREE.PlaneGeometry(0.19, 0.78, 4, 10);
    g.translate(0, -0.39, 0);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      p.setZ(i, p.getZ(i) + Math.pow(Math.max(0, -y / 0.78), 1.5) * 0.06 - 0.02);
    }
    g.computeVertexNormals();
    const panel = new THREE.Mesh(g, robeLt);
    panel.position.set(sx * 0.05, 0.0, 0.055);
    panel.rotation.set(0.02, sx * 0.35, sx * 0.02);
    skirt.add(panel);
  }
  // 안감 — 밝은 속자락
  {
    const g = new THREE.LatheGeometry([[0.24, -0.72], [0.21, -0.45], [0.185, -0.1], [0.17, 0.02]].map((p) => new THREE.Vector2(p[0], p[1])), 20);
    const m = new THREE.Mesh(g, inner);
    skirt.add(m);
  }
  // 허리 끈 — 두 가닥이 흐른다
  const sashes = [];
  for (const [sx, len] of [[-0.075, 0.98], [0.085, 1.16]]) {
    const g = new THREE.PlaneGeometry(0.095, len, 3, 12);
    g.translate(0, -len / 2, 0);
    const m = new THREE.Mesh(g, red);
    m.position.set(sx, 0.03, 0.19);
    m.rotation.set(0.08, 0, sx * 5.2);
    m.castShadow = true;
    skirt.add(m);
    sashes.push(m);
  }

  /* 상체 — 회전체 가슴 */
  const torso = new THREE.Group();
  torso.position.y = 0.10;
  hips.add(torso);
  {
    const chest = lathe([
      [0.163, -0.06], [0.187, 0.04], [0.205, 0.14], [0.222, 0.25],
      [0.234, 0.33], [0.231, 0.39], [0.212, 0.44], [0.17, 0.49], [0.115, 0.525], [0.08, 0.545],
    ], 22, robe, 0.74);
    torso.add(chest);
    // 여밀 깃 — 가슴에서 허리로 포개지는 옷깃
    for (const sx of [-1, 1]) {
      const g = new THREE.PlaneGeometry(0.105, 0.46, 2, 8);
      g.translate(0, -0.23, 0);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + Math.pow(Math.max(0, -p.getY(i) / 0.46), 1.4) * 0.03);
      g.computeVertexNormals();
      const lapel = new THREE.Mesh(g, robeLt);
      lapel.position.set(sx * 0.07, 0.5, 0.135);
      lapel.rotation.set(0.05, sx * 0.55, sx * 0.30);
      torso.add(lapel);
    }
    // 속옷 깃
    torso.add(box(0.055, 0.34, 0.02, inner, 0, 0.30, 0.155));
    // 목둘레
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.026, 7, 18, Math.PI * 1.25), inner);
    collar.position.set(0, 0.505, 0.01);
    collar.rotation.set(Math.PI / 2.05, 0, Math.PI * 0.12);
    torso.add(collar);
    // 가슴 가죽 흉갑
    const plateGeo = new THREE.CylinderGeometry(0.213, 0.2, 0.2, 16, 1, true, -0.85, 1.7);
    const plateMesh = new THREE.Mesh(plateGeo, leather);
    plateMesh.position.set(0, 0.315, 0.012);
    plateMesh.material.side = THREE.DoubleSide;
    plateMesh.scale.z = 0.9;
    torso.add(plateMesh);
    const trim = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.011, 6, 20), brass);
    trim.rotation.x = Math.PI / 2;
    trim.position.y = 0.185;
    trim.scale.z = 0.78;
    torso.add(trim);
    // 어깨에서 흐르는 천 — 전대
    {
      const drapeGeo = new THREE.CylinderGeometry(0.198, 0.252, 0.19, 22, 2, true, -0.5, 3.14);
      const drape = new THREE.Mesh(drapeGeo, robeCloth);
      drape.position.set(0, 0.435, 0);
      drape.material.side = THREE.DoubleSide;
      torso.add(drape);
      for (const sx of [-1, 1]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.008, 5, 12), brass);
        ring.position.set(sx * 0.165, 0.36, 0.155);
        ring.rotation.y = sx * 0.6;
        torso.add(ring);
      }
    }
  }

  /* 목 · 머리 */
  torso.add(lathe([[0.062, 0.50], [0.058, 0.56], [0.052, 0.60]], 12, skin));
  {
    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.093, 0.023, 7, 16), red);
    scarf.position.set(0, 0.528, 0.008);
    scarf.rotation.x = Math.PI / 2.35;
    torso.add(scarf);
  }
  const head = new THREE.Group();
  head.position.y = 0.60;
  torso.add(head);
  {
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.128, 22, 16), skin);
    skull.position.y = 0.075;
    skull.scale.set(0.9, 1.08, 0.98);
    skull.castShadow = true;
    head.add(skull);
    const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.096, 16, 12), skin);
    jaw.position.set(0, 0.012, 0.028);
    jaw.scale.set(0.82, 0.94, 0.92);
    head.add(jaw);
    const chin = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), skin);
    chin.position.set(0, -0.045, 0.072);
    chin.scale.set(1.0, 0.7, 0.8);
    head.add(chin);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.044, 7), skinShade);
    nose.rotation.x = 1.32;
    nose.position.set(0, 0.048, 0.122);
    head.add(nose);
    for (const sx of [-1, 1]) {
      const socket = new THREE.Mesh(new THREE.SphereGeometry(0.019, 10, 8), skinShade);
      socket.position.set(sx * 0.048, 0.079, 0.108);
      socket.scale.set(1.2, 0.5, 0.22);
      head.add(socket);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.019, 10, 8), hair);
      eye.position.set(sx * 0.048, 0.078, 0.114);
      eye.scale.set(1.3, 0.66, 0.55);
      head.add(eye);
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.008, 0.012), hair);
      brow.position.set(sx * 0.05, 0.103, 0.114);
      brow.rotation.z = -sx * 0.17;
      head.add(brow);
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), skinShade);
      ear.position.set(sx * 0.115, 0.055, 0.0);
      ear.scale.set(0.5, 1, 0.8);
      head.add(ear);
    }
    // 머리카락 · 상투 · 머리띠
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.133, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.46), hair);
    cap.position.y = 0.085;
    cap.scale.set(0.96, 1.06, 1.02);
    head.add(cap);
    const bun = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), hair);
    bun.position.set(0, 0.195, -0.035);
    head.add(bun);
    const bunTie = new THREE.Mesh(new THREE.TorusGeometry(0.047, 0.009, 5, 14), red);
    bunTie.position.set(0, 0.162, -0.032);
    bunTie.rotation.x = Math.PI / 2.3;
    head.add(bunTie);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.132, 0.133, 0.032, 20, 1, true), red);
    band.position.y = 0.132;
    head.add(band);
    // 붉은 머리끈 — 두 가닥이 뒤로 흐른다 (천 셰이더)
    const ribbonMat = clothMaterial(new THREE.MeshStandardMaterial({ color: 0x9c3527, side: THREE.DoubleSide, roughness: 0.9 }), { color: 0x9c3527, roughness: 0.9, hem: 0.6, key: 'ribbon4' });
    for (const [sx, len, rz] of [[1, 0.52, 0.35], [-1, 0.44, -0.22]]) {
      const g = new THREE.PlaneGeometry(0.042, len, 2, 8);
      g.translate(0, -len / 2, 0);
      const m = new THREE.Mesh(g, ribbonMat);
      m.position.set(sx * 0.055, 0.125, -0.115);
      m.rotation.set(-0.55, sx * 0.25, rz * 0.5);
      head.add(m);
    }
    // 옆머리
    for (const sx of [-1, 1]) {
      const strand = new THREE.Mesh(new THREE.CapsuleGeometry(0.019, 0.14, 4, 8), hair);
      strand.position.set(sx * 0.105, 0.03, 0.028);
      strand.rotation.z = sx * 0.12;
      head.add(strand);
    }
  }

  /* 삿갓 — 회전체 챙 · 금장 테두리 */
  {
    const hat = new THREE.Group();
    hat.position.set(0, 0.186, -0.012);
    hat.rotation.set(-0.16, 0.16, 0.05);
    const brim = lathe([
      [0.0, 0.196], [0.04, 0.184], [0.088, 0.158], [0.142, 0.120], [0.196, 0.080],
      [0.248, 0.046], [0.285, 0.028], [0.303, 0.024], [0.312, 0.033], [0.303, 0.041],
    ], 36, straw, 1);
    hat.add(brim);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.309, 0.011, 5, 36), leather);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.033;
    hat.add(rim);
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.010, 5, 20), brass);
    band.rotation.x = Math.PI / 2;
    band.position.y = 0.172;
    hat.add(band);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 8), brass);
    knob.position.y = 0.202;
    hat.add(knob);
    head.add(hat);
    // 턱끈
    for (const sx of [-1, 1]) {
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.19, 4), leather);
      cord.position.set(sx * 0.095, -0.05, 0.05);
      cord.rotation.z = sx * 0.2;
      head.add(cord);
    }
  }

  /* 팔 — 어깨 · 넓은 도포 소매 · 손 */
  const makeArm = (side) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.222, 0.40, 0);
    torso.add(shoulder);
    // 어깨 곡면
    const pad = new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), robe);
    pad.scale.set(1, 0.9, 1);
    pad.castShadow = true;
    shoulder.add(pad);
    // 상완
    shoulder.add(limb(0.062, 0.05, 0.27, robe));
    // 넓게 떨어지는 소매 — 회전체 관
    {
      const sleeve = lathe([[0.082, 0.035], [0.118, -0.08], [0.165, -0.22], [0.192, -0.33], [0.176, -0.38]], 18, robeCloth);
      shoulder.add(sleeve);
      // 소매 끝자락 — 손목 아래로 흐르는 천
      const cuff = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.34, 4, 6), robeCloth);
      cuff.position.set(side * 0.02, -0.34, -0.02);
      cuff.rotation.set(0.25, 0, side * 0.12);
      shoulder.add(cuff);
    }
    const elbow = new THREE.Group();
    elbow.position.y = -0.27;
    shoulder.add(elbow);
    elbow.add(limb(0.047, 0.038, 0.24, wrap));
    // 팔목 보호대
    {
      const bracer = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.046, 0.15, 14, 1, true), leather);
      bracer.position.y = -0.175;
      bracer.material.side = THREE.DoubleSide;
      elbow.add(bracer);
      for (let k = 0; k < 3; k++) {
        const strap = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.005, 4, 12), brass);
        strap.rotation.x = Math.PI / 2;
        strap.position.y = -0.125 - k * 0.042;
        elbow.add(strap);
      }
    }
    const hand = new THREE.Group();
    hand.position.y = -0.245;
    elbow.add(hand);
    {
      const palm = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), skin);
      palm.scale.set(0.9, 1.25, 0.62);
      palm.position.y = -0.02;
      hand.add(palm);
      for (let f = 0; f < 4; f++) {
        const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.009, 0.042, 3, 6), skin);
        finger.position.set(-0.024 + f * 0.016, -0.068, 0.008);
        finger.rotation.x = 0.25;
        hand.add(finger);
      }
      const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.032, 3, 6), skin);
      thumb.position.set(-0.033, -0.03, 0.022);
      thumb.rotation.set(0.3, 0, 0.9);
      hand.add(thumb);
    }
    return { shoulder, elbow, hand };
  };
  const armR = makeArm(1);
  const armL = makeArm(-1);

  /* 검 — 곡선 검신 · 룬 · 발광 */
  const sword = new THREE.Group();
  armR.hand.add(sword);
  sword.rotation.x = Math.PI;
  sword.position.y = -0.03;
  {
    const grip = lathe([[0.023, -0.14], [0.026, -0.06], [0.024, 0.0], [0.022, 0.06]], 10, wrap);
    sword.add(grip);
    for (let k = 0; k < 5; k++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0245, 0.0045, 4, 12), brass);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = -0.11 + k * 0.041;
      sword.add(ring);
    }
    const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.027, 10, 8), brass);
    pommel.position.y = -0.155;
    pommel.scale.set(1, 0.8, 1);
    sword.add(pommel);
    const guard = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.016, 10), brass);
    guard.position.y = 0.088;
    sword.add(guard);
    const guardRim = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.009, 5, 14), brass);
    guardRim.rotation.x = Math.PI / 2;
    guardRim.position.y = 0.088;
    sword.add(guardRim);
    // 검신 — 살짝 휜 날 (단면은 다면체)
    const L = 1.02;
    const shape = new THREE.Shape();
    shape.moveTo(-0.027, 0);
    shape.lineTo(-0.024, L * 0.9);
    shape.quadraticCurveTo(-0.014, L * 0.995, 0.012, L * 0.99);
    shape.lineTo(0.027, 0.012);
    shape.quadraticCurveTo(0.0, -0.018, -0.027, 0);
    const bladeGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.009, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.004, bevelSegments: 1, curveSegments: 8 });
    bladeGeo.translate(0, 0.1, -0.0045);
    const blade = new THREE.Mesh(bladeGeo, steel);
    blade.castShadow = true;
    sword.add(blade);
    // 날 — 얇은 발광 띠 (칼날 곡선을 따라)
    const edgeGeo = new THREE.BoxGeometry(0.004, 0.95, 0.013);
    const edgeMesh = new THREE.Mesh(edgeGeo, edge);
    edgeMesh.position.set(0.024, 0.6, 0);
    edgeMesh.rotation.z = -0.012;
    sword.add(edgeMesh);
    // 룬 새김
    for (let k = 0; k < 7; k++) {
      const rune = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.028, 0.004), edge);
      rune.position.set(-0.009, 0.22 + k * 0.1, 0.0065);
      sword.add(rune);
    }
    // 검기 — 검신을 감싸는 발광 (가독성)
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 1.06), glowMat);
    glow.position.set(0.0, 0.6, 0.0);
    glow.renderOrder = 4;
    sword.add(glow);
    const glow2 = glow.clone();
    glow2.rotation.y = Math.PI / 2;
    glow2.scale.set(0.7, 1, 1);
    sword.add(glow2);
    sword.userData.glow = [glow, glow2];
  }

  /* 다리 */
  const makeLeg = (side) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.1, -0.02, 0);
    hips.add(hip);
    hip.add(limb(0.088, 0.062, 0.4, robe));
    const knee = new THREE.Group();
    knee.position.y = -0.4;
    hip.add(knee);
    knee.add(limb(0.062, 0.044, 0.36, wrap));
    // 정강이 감개
    for (let k = 0; k < 3; k++) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.058 - k * 0.002, 0.054 - k * 0.002, 0.05, 12, 1, true), leather);
      b.position.y = -0.11 - k * 0.075;
      b.material.side = THREE.DoubleSide;
      knee.add(b);
    }
    // 발 — 둥근 신발
    const foot = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.13, 5, 12), leather);
    foot.rotation.x = Math.PI / 2;
    foot.scale.set(1.0, 1.0, 0.72);
    foot.position.set(0, -0.375, 0.05);
    foot.castShadow = true;
    knee.add(foot);
    const toe = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), leather);
    toe.scale.set(1, 0.62, 1.25);
    toe.position.set(0, -0.385, 0.155);
    knee.add(toe);
    // 발목 감개
    const ankle = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.048, 0.06, 12, 1, true), wrap);
    ankle.position.y = -0.335;
    ankle.material.side = THREE.DoubleSide;
    knee.add(ankle);
    return { hip, knee, foot };
  };
  const legR = makeLeg(1);
  const legL = makeLeg(-1);

  /* 허리 칼집 — 휘어진 자루 · 금장 · 새끼줄 */
  const scabbard = new THREE.Group();
  scabbard.position.set(-0.185, 0.03, 0.02);
  scabbard.rotation.set(0.3, 0.2, 0.5);
  {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.022, 0.95, 10), wrap);
    body.position.y = -0.42;
    body.rotation.x = -0.08;
    body.castShadow = true;
    scabbard.add(body);
    scabbard.add(cyl(0.034, 0.032, 0.05, 10, brass, 0, -0.03, 0));
    scabbard.add(cyl(0.031, 0.029, 0.045, 10, brass, 0, -0.62, 0.02));
    scabbard.add(cyl(0.029, 0.023, 0.05, 10, brass, 0, -0.88, 0.03));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.025, 0.006, 4, 10), brass);
    ring.position.set(0.03, -0.16, 0.01);
    ring.rotation.y = Math.PI / 2;
    scabbard.add(ring);
    const cordPts = [
      new THREE.Vector3(0.03, -0.16, 0.01),
      new THREE.Vector3(0.095, -0.28, 0.05),
      new THREE.Vector3(0.055, -0.44, 0.09),
      new THREE.Vector3(-0.02, -0.5, 0.07),
    ];
    scabbard.add(tube(cordPts, 0.008, cord, 4, 12));
    // 자루
    const hilt = new THREE.Group();
    hilt.position.set(0, 0.13, 0);
    hilt.rotation.x = 0.12;
    const grip = lathe([[0.024, 0], [0.028, 0.08], [0.026, 0.18], [0.024, 0.24]], 8, wrap);
    hilt.add(grip);
    for (let k = 0; k < 5; k++) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.0275, 0.0045, 4, 10), brass);
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.02 + k * 0.045;
      hilt.add(band);
    }
    const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 6), brass);
    pommel.position.y = 0.245;
    pommel.scale.set(1, 0.8, 1);
    hilt.add(pommel);
    scabbard.add(hilt);
  }
  hips.add(scabbard);

  /* 노리개 — 허리 장식 */
  {
    const knot = new THREE.Group();
    knot.position.set(0.15, 0.03, 0.14);
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.038, 0.011, 5, 14), red);
    loop.rotation.set(0.4, 0.3, 0.2);
    knot.add(loop);
    for (const [dx, len] of [[-0.028, 0.28], [0.028, 0.22]]) {
      const strand = new THREE.Mesh(new THREE.PlaneGeometry(0.032, len, 2, 6), red);
      strand.position.set(dx, -len / 2 - 0.02, 0.01);
      strand.rotation.set(0.15, 0, dx * 2);
      strand.material.side = THREE.DoubleSide;
      knot.add(strand);
    }
    const knotJade = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), jade);
    knotJade.position.set(0.02, -0.28, 0.02);
    knot.add(knotJade);
    hips.add(knot);
  }

  root.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });

  // 정적 부위 병합 (관절 그룹은 경계로 유지)
  mergeSubtree(hips, [torso, legR.hip, legL.hip, skirt, scabbard]);
  mergeSubtree(torso, [head, armR.shoulder, armL.shoulder]);
  mergeSubtree(head, []);
  for (const a of [armR, armL]) { mergeSubtree(a.shoulder, [a.elbow]); mergeSubtree(a.elbow, [a.hand]); mergeSubtree(a.hand, [sword]); }
  mergeSubtree(sword, []);
  for (const l of [legR, legL]) { mergeSubtree(l.hip, [l.knee]); mergeSubtree(l.knee, []); }

  return {
    root, body, hips, torso, head, armR, armL, legR, legL, sword, skirt, sashes,
    parts: { skirtMesh, robeCloth },
  };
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
    this.root.position.set(0, groundHeight(0, 18), 18);
    scene.add(this.root);

    this.pos = this.root.position;
    this.vel = new THREE.Vector3();
    this.yaw = Math.PI;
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
    this.spawn = new THREE.Vector3(0, 0, 18);

    /* ── 실물 GLB 검객 ─────────────────────────────── */
    this.charKit = ctx.chars || null;
    this.char = null;
    this.charState = '';
    this.animT = 0;
    if (this.charKit && this.charKit.ready) this.mountCharacter();
  }

  mountCharacter() {
    if (this.char || !this.charKit) return;
    const ch = this.charKit.create('hero');
    if (!ch) return;
    this.char = ch;
    this.modelRoot.add(ch.root);
    // 절차적 몸체만 숨긴다 — 루트를 끄면 그 아래 modelRoot까지 사라진다
    this.rig.body.visible = false;
    // 모델에 내장된 두 손 검을 검신 기준점으로 사용
    const sword = ch.node('2H_Sword');
    if (sword) {
      sword.userData.bladeLength = 1.28;
      ch.modelSword = sword;
      ch.weapon = sword;      // 검궤적 기준점
    }
    ch.play('idle', { fade: 0, restart: true });
    this.charState = 'idle';
  }

  /* 상태 → 클립 매핑 */
  charClipFor() {
    const st = this.state;
    if (st === 'dead') return 'death';
    if (st === 'attack') return ['attack1', 'attack2', 'attack3'][this.attack?.index ?? 0];
    if (st === 'skill_q') return 'attack3';
    if (st === 'skill_e') return 'cast';
    if (st === 'parry') return 'block';
    if (st === 'hurt') return 'hit';
    if (st === 'dash') return 'dodge';
    if (st === 'jump') return 'jumpStart';
    if (st === 'fall') return 'jumpIdle';
    if (st === 'sprint') return 'run';
    if (st === 'move') return this.speed > 3.2 ? 'run' : 'walk';
    return 'idle';
  }

  updateCharacterAnim(dt) {
    const c = this.char;
    if (!c) return;
    const name = this.charClipFor();
    const st = this.state;
    let rate = 1;
    let once = false;
    let dur = 0;

    if (st === 'attack' && this.attack) {
      const d = this.attack.data;
      dur = d.startup + d.active + d.recover;
      const cd = c.clipOf(name) ? c.clipOf(name).duration : dur;
      rate = cd / Math.max(0.2, dur);
      once = true;
    } else if (st === 'skill_q') {
      dur = 0.75; once = true;
      const cd = c.clipOf(name)?.duration ?? dur;
      rate = cd / dur;
    } else if (st === 'skill_e') {
      dur = 0.9; once = true;
      const cd = c.clipOf(name)?.duration ?? dur;
      rate = cd / dur;
    } else if (st === 'hurt') { once = true; rate = 1.9; }
    else if (st === 'dash') { once = true; rate = 1.7; }
    else if (st === 'jump') { once = true; rate = 1.45; }
    else if (st === 'dead') { once = true; rate = 0.8; }
    else if (st === 'move' || st === 'sprint') {
      rate = clamp(this.speed / (st === 'sprint' ? 6.2 : 3.2), 0.55, 1.75);
    }

    if (name !== this.charState || this.animForce) {
      c.play(name, { fade: st === 'dead' ? 0.12 : 0.1, once, timeScale: rate, restart: true, clamp: once });
      this.charState = name;
      this.animForce = false;
    } else if (c.actionOf(name)) {
      c.actionOf(name).timeScale = rate;
    }
    c.update(dt);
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
    if (this.char) {
      this.char.root.visible = true;
      this.char.play('idle', { fade: 0.1, restart: true });
      this.charState = 'idle';
      this.rig.body.visible = false;
    }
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
      if (this.char) { this.modelRoot.add(this.char.root); this.char.root.visible = true; this.rig.body.visible = false; }
      if (this.mixer) { this.mixer.stopAllAction(); this.mixer = null; }
      return;
    }
    this.modelRoot.clear();
    this.rig.body.visible = false;
    if (this.char) this.char.root.visible = false;
    const obj = object;
    const box3 = new THREE.Box3().setFromObject(obj);
    const size = new THREE.Vector3(); box3.getSize(size);
    const h = Math.max(size.y, 0.001);
    const s = 1.78 / h;
    obj.scale.setScalar(s);
    const box2 = new THREE.Box3().setFromObject(obj);
    obj.position.y -= box2.min.y;
    obj.position.x -= (box2.min.x + box2.max.x) / 2;
    obj.position.z -= (box2.min.z + box2.max.z) / 2;
    obj.rotation.y = Math.PI;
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
    if (this.char && this.char.modelSword) {
      this.char.modelSword.updateWorldMatrix(true, false);
      out.setFromMatrixPosition(this.char.modelSword.matrixWorld);
      return out;
    }
    this.rig.sword.localToWorld(out.set(0, 0.2, 0));
    return out;
  }
  bladeTipPosition(out = new THREE.Vector3()) {
    if (this.char) {
      if (this.char.bladePoints(this._v1, out)) return out;
    }
    this.rig.sword.localToWorld(out.set(0, 1.2, 0));
    return out;
  }

  /* ── 피해 ─────────────────────────────────────────── */
  takeDamage(amount, fromPos, opts = {}) {
    if (!this.alive || this.iframe > 0) return;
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
    const kb = this._v2.copy(this.pos).sub(fromPos).setY(0);
    if (kb.lengthSq() < 1e-4) kb.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    kb.normalize().multiplyScalar(opts.knock ?? 4.2);
    this.vel.x += kb.x; this.vel.z += kb.z;
    this.vy = Math.max(this.vy, 1.6);
    this.state = 'hurt';
    this.stateT = 0;
    this.attack = null;
    this.animForce = true;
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
    const p = this.pos.clone().setY(this.pos.y + 0.12);
    this.fx.shockwave(p, 7.5, 0x9fd8c8);
    this.fx.taiji(p, 4.6);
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
      if (!this.char) this.applyPose(this.targetDead(this.stateT), 6, dt);
      if (this.mixer) this.mixer.update(dt);
      this.updateCharacterAnim(dt);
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

    if (input.pressed('KeyQ')) this.castQ();
    if (input.pressed('KeyE')) this.castE();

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
    if (input.pressed('ShiftLeft') || input.pressed('ShiftRight')) {
      if (!grounded && this.dashCd <= 0 && this.stamina >= 15 && this.state !== 'dash') {
        this.startDash(wish.lengthSq() > 0.01 ? wish.clone().normalize() : new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)));
      }
    }

    if (input.pressed('Mouse0') && !this.attack && this.stamina >= 5 && !['dash', 'hurt', 'skill_q', 'skill_e'].includes(this.state)) {
      this.startAttack(0);
    } else if (input.pressed('Mouse0') && this.attack && this.attack.t > this.attack.data.startup * 0.45 && this.attack.index < 2) {
      this.queued = true;
    }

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

    if (!locked) {
      if (mv.mag > 0.05) {
        targetSpeed = input.sprint && this.stamina > 1 ? 7.6 : 4.35;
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

    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.world.resolveCollision(this.pos, 0.45);

    const rr = Math.hypot(this.pos.x, this.pos.z);
    if (rr > 275) {
      const k = 275 / rr;
      this.pos.x *= k; this.pos.z *= k;
    }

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
    const inPond = Math.hypot(this.pos.x - POND.x, this.pos.z - POND.z) < 24 && this.pos.y < POND_Y + 0.4;
    if (inPond) {
      this.vel.multiplyScalar(0.55);
      if (this.pos.y < POND_Y - 1.1) this.pos.y = POND_Y - 1.1;
    }

    this.speed = Math.hypot(this.vel.x, this.vel.z);

    // 천 흔들림 — 이동 방향으로 자락이 끌린다
    const cc = Math.cos(-this.yaw), ss = Math.sin(-this.yaw);
    U.sway.value.set(
      (this.vel.x * cc - this.vel.z * ss) * 0.075,
      0,
      (this.vel.x * ss + this.vel.z * cc) * 0.075,
    );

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
      if (!this.onGround) { this.state = this.vy > 1 ? 'jump' : 'fall'; }
      else if (this.speed > 6.2) this.state = 'sprint';
      else if (this.speed > 0.6) this.state = 'move';
      else if (this.state !== 'parry') this.state = 'idle';
    }

    this.staminaDelay = Math.max(0, this.staminaDelay - dt);
    if (this.staminaDelay <= 0 && !input.sprint) {
      this.stamina = Math.min(this.staminaMax, this.stamina + dt * 22);
    }
    this.stamina = clamp(this.stamina, 0, this.staminaMax);

    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;

    const target = this.char ? null : this.targetPose(dt, input);
    const stiff = this.state === 'attack' ? 26 : this.state === 'dash' ? 18 : 12;
    if (target) this.applyPose(target, stiff, dt);

    this.updateCharacterAnim(dt);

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

    this.bladePosition(this.bladeBase);
    this.bladeTipPosition(this.bladeTip);
    this.trailOn = Math.max(0, this.trailOn - dt);
    this.fx.swordTrail(this.bladeBase, this.bladeTip, this.trailOn > 0 || this.state === 'attack', dt);
  }

  startAttack(index) {
    this.animForce = true;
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
    const total = d.startup + d.active + d.recover;

    if (a.t >= activeStart && !a.hitDone) {
      a.hitDone = true;
      const dir = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      this.vel.addScaledVector(dir, d.lunge * (d.heavy ? 1 : 0.6));
      this.camRig.kick(d.heavy ? 0.5 : 0.25);
      this.fx.slashArc(this.pos.clone().setY(this.pos.y + (d.heavy ? 1.25 : 1.18)), this.yaw, {
        radius: d.reach * (d.heavy ? 0.78 : 0.92),
        color: d.heavy ? 0xffc070 : 0xcfe6ff,
        heavy: !!d.heavy, index: a.index,
      });
      this.audio.slash(a.index);
      const hits = this.ctx.enemies?.hitArc(this.pos, d.reach, d.arc, d.damage, this.yaw, d.heavy ? 7.5 : 4.2, d.heavy);
      if (hits && hits.count > 0) {
        this.ctx.onHit?.(hits, d);
        this.combo++;
        this.maxCombo = Math.max(this.maxCombo, this.combo);
        this.comboTimer = 2.6;
        if (d.heavy) this.fx.groundRing(this.pos.clone().setY(this.pos.y + 0.06), 1.7, 0xffd8a0, 0.5);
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
    const T = 0.75;
    if (this.stateT > 0.12 && !this.hitDone) {
      this.hitDone = true;
      const hits = this.ctx.enemies?.hitArc(this.pos, 7.5, Math.PI, 46, this.yaw, 9, true, true);
      this.camRig.shake(0.3);
      this.fx.shockwave(this.pos.clone().setY(this.pos.y + 0.15), 8.5, 0x9fffd8);
      this.fx.taijiBurst(this.pos.clone().setY(this.pos.y + 0.1));
      this.audio.boom();
      this.ctx.onHit?.(hits, { heavy: true, skill: 'q' });
    }
    if (this.stateT > T) { this.state = 'idle'; this.stateT = 0; }
  }

  updateSkillE(dt) {
    const T = 0.9;
    if (this.stateT > 0.30 && !this.hitDone) {
      this.hitDone = true;
      const dir = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      const target = this.pos.clone().addScaledVector(dir, 9.0);
      target.y = groundHeight(target.x, target.z);
      this.fx.lightning(target.clone().setY(target.y + 26), target);
      this.fx.scorch(target);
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
    this.animForce = true;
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
    out.alx = -0.55 - Math.sin(p * Math.PI) * 0.5;
    out.alz = -0.35;
    out.flx = -0.7;
    out.srx = (out.srx || 0) + 0.25;
    out.slx = (out.slx || 0) + 0.2;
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
    R.skirt.rotation.x = -pose.lean * 0.3 + Math.sin(performance.now() * 0.004) * 0.02;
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
    this.pitch = 0.13;
    this.dist = 5.2;
    this.targetDist = 5.2;
    this.pos = new THREE.Vector3(0, 12, 30);
    this.lookTarget = new THREE.Vector3();
    this.shakeAmt = 0;
    this.shakeT = 0;
    this.kickAmt = 0;
    this.idleTime = 0;
    this._v = new THREE.Vector3();
    this._desired = new THREE.Vector3();
    this._target = new THREE.Vector3();
    this.fovBase = 56;
    this.fov = 56;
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

    if (this.idleTime > 1.4 && playerState && playerState.moving) {
      let d = ((playerYaw + Math.PI - this.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      this.yaw += d * Math.min(1, dt * 0.9);
    }

    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const offX = Math.sin(this.yaw) * cp * this.dist;
    const offZ = Math.cos(this.yaw) * cp * this.dist;
    const offY = sp * this.dist + 0.9;

    this._target.set(playerPos.x, playerPos.y + 1.52, playerPos.z);
    this._desired.set(this._target.x + offX, this._target.y + offY, this._target.z + offZ);
    const gh = groundHeight(this._desired.x, this._desired.z) + 0.75;
    if (this._desired.y < gh) this._desired.y = gh;

    const k = this.mode === 'title' ? 2.2 : 9.5;
    this.pos.lerp(this._desired, 1 - Math.exp(-k * dt));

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

    const targetFov = this.fovBase + this.kickAmt * 6 + (playerState?.dashing ? 6 : 0);
    this.fov = damp(this.fov, targetFov, 6, dt);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  updateTitle(dt, center) {
    this.orbitT += dt * 0.05;
    const r = 33;
    const a = this.orbitT + 0.6;
    this._desired.set(center.x + Math.sin(a) * r, center.y + 8.5 + Math.sin(this.orbitT * 0.8) * 1.6, center.z + Math.cos(a) * r);
    this.pos.lerp(this._desired, 1 - Math.exp(-1.4 * dt));
    this.camera.position.copy(this.pos);
    this.camera.lookAt(center.x, center.y + 8.6, center.z);
    if (this.camera.fov !== 54) { this.camera.fov = 54; this.camera.updateProjectionMatrix(); }
  }

  applyToCamera() {}
}
