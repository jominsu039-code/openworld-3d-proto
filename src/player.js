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
function buildSwordsman() {
  const skin = new THREE.MeshStandardMaterial({ color: 0xd9a97f, roughness: 0.74 });
  const skinDark = new THREE.MeshStandardMaterial({ color: 0xb98a66, roughness: 0.78 });
  const robe = pbrMat('wood', { repeat: 3, color: 0x35526f, roughness: 0.95 });
  const robeLight = new THREE.MeshStandardMaterial({ color: 0x466284, roughness: 0.92 });
  const robeInner = new THREE.MeshStandardMaterial({ color: 0xd7cdb8, roughness: 0.95 });
  const sash = new THREE.MeshStandardMaterial({ color: 0x9c3a2c, roughness: 0.9, side: THREE.DoubleSide });
  const hair = new THREE.MeshStandardMaterial({ color: 0x131419, roughness: 0.62 });
  const leather = new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 0.78 });
  const leatherDark = new THREE.MeshStandardMaterial({ color: 0x2d2018, roughness: 0.82 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xaeb9c6, roughness: 0.34, metalness: 0.82 });
  const edge = new THREE.MeshStandardMaterial({ color: 0xdfeaf5, emissive: 0x8fc4ff, emissiveIntensity: 0.18, roughness: 0.16, metalness: 0.9 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xa8842f, roughness: 0.32, metalness: 0.88 });
  const wrap = new THREE.MeshStandardMaterial({ color: 0x2b2f38, roughness: 0.92 });
  const lacquer = new THREE.MeshStandardMaterial({ color: 0x161a22, roughness: 0.28, metalness: 0.35 });
  const straw = new THREE.MeshStandardMaterial({ color: 0x6a5730, roughness: 0.97, side: THREE.DoubleSide });

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const hips = new THREE.Group();
  hips.position.y = 0.94;
  body.add(hips);

  /* 골반 · 허리 */
  const pelvis = capsule(0.145, 0.1, robe);
  pelvis.scale.set(1.2, 1, 0.9);
  hips.add(pelvis);
  const belt = cyl(0.235, 0.225, 0.13, 14, sash, 0, 0.075, 0);
  hips.add(belt);
  const beltKnot = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), sash);
  beltKnot.position.set(0.13, 0.05, 0.17);
  beltKnot.scale.set(1, 0.8, 0.7);
  hips.add(beltKnot);
  hips.add(box(0.06, 0.1, 0.02, brass, 0, 0.075, 0.23));

  /* 도포 자락 — 천 셰이더 */
  const skirt = new THREE.Group();
  skirt.position.y = 0.02;
  hips.add(skirt);
  const skirtGeo = new THREE.CylinderGeometry(0.215, 0.315, 0.72, 22, 12, true);
  {
    const p = skirtGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const a = Math.atan2(z, x);
      const pleat = 1 + Math.cos(a * 14) * 0.045;
      const drop = clamp((0.36 - y) / 0.72, 0, 1);
      // 앞은 살짝 갈라지고 뒤는 길게 늘어진다
      const front = Math.max(0, Math.sin(a)) * 0.07 * drop;
      const back = Math.max(0, -Math.sin(a)) * 0.05 * drop;
      p.setXYZ(i, x * pleat * (1 + drop * 0.1), y - back * 0.6, z * pleat + front - back);
    }
    skirtGeo.computeVertexNormals();
  }
  const robeCloth = clothMaterial(robe, { color: 0x33506c, roughness: 0.95, hem: 0.86, key: 'robe' });
  const skirtMesh = new THREE.Mesh(skirtGeo, robeCloth);
  skirtMesh.position.y = -0.36;
  skirtMesh.castShadow = true;
  skirt.add(skirtMesh);
  const hemBand = new THREE.Mesh(new THREE.CylinderGeometry(0.318, 0.322, 0.055, 22, 1, true), new THREE.MeshStandardMaterial({ color: 0x8d3428, roughness: 0.9, side: THREE.DoubleSide }));
  hemBand.position.y = -0.71;
  skirt.add(hemBand);
  // 도포 뒷자락 — 더 길게 떨어지는 천
  {
    const backGeo = new THREE.PlaneGeometry(0.44, 0.5, 6, 8);
    backGeo.translate(0, -0.25, 0);
    const back = new THREE.Mesh(backGeo, clothMaterial(robe, { color: 0x2f4a64, roughness: 0.95, hem: 0.55, key: 'backskirt' }));
    back.position.set(0, -0.62, -0.14);
    back.rotation.x = 0.1;
    back.castShadow = true;
    skirt.add(back);
  }
  // 앞섶 — 좌우 겹치는 깃자락
  for (const sx of [-1, 1]) {
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.66, 4, 8), robeLight);
    panel.position.set(sx * 0.055, -0.36, 0.19);
    panel.rotation.set(0.02, sx * 0.32, sx * 0.03);
    panel.material.side = THREE.DoubleSide;
    skirt.add(panel);
  }
  // 안감 (밝은 속옷 자락)
  const innerGeo = new THREE.CylinderGeometry(0.19, 0.27, 0.6, 16, 4, true);
  const inner = new THREE.Mesh(innerGeo, robeInner);
  inner.position.y = -0.33;
  inner.material.side = THREE.DoubleSide;
  skirt.add(inner);

  /* 허리 끈 — 두 가닥이 흐른다 */
  const sashes = [];
  for (const [sx, len] of [[-0.09, 0.95], [0.11, 1.15]]) {
    const g = new THREE.PlaneGeometry(0.1, len, 3, 10);
    g.translate(0, -len / 2, 0);
    const m = new THREE.Mesh(g, sash);
    m.position.set(sx, 0.02, 0.2);
    m.rotation.set(0.1, 0, sx * 0.6);
    m.castShadow = true;
    skirt.add(m);
    sashes.push(m);
  }

  /* 상체 */
  const torso = new THREE.Group();
  torso.position.y = 0.10;
  hips.add(torso);
  const chestGeo = new THREE.CylinderGeometry(0.235, 0.19, 0.5, 14, 4);
  {
    const p = chestGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const z = p.getZ(i);
      p.setZ(i, z * (0.76 + Math.max(0, y) * 0.08));
    }
    chestGeo.computeVertexNormals();
  }
  const chest = new THREE.Mesh(chestGeo, robe);
  chest.position.y = 0.25;
  chest.castShadow = true;
  torso.add(chest);
  // 깃 (여밀)
  for (const sx of [-1, 1]) {
    const lapel = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.4, 0.03), robeLight);
    lapel.position.set(sx * 0.075, 0.3, 0.19);
    lapel.rotation.set(0.06, 0, sx * 0.34);
    torso.add(lapel);
  }
  torso.add(box(0.05, 0.34, 0.02, robeInner, 0, 0.3, 0.205));
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.028, 6, 16, Math.PI * 1.2), robeInner);
  collar.position.set(0, 0.5, 0.03);
  collar.rotation.set(Math.PI / 2.1, 0, Math.PI * 0.1);
  torso.add(collar);
  // 흉갑 (가죽)
  const chestPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.245, 0.215, 0.24, 12, 1, true, -1.1, 2.2), leather);
  chestPlate.position.set(0, 0.32, 0);
  chestPlate.material.side = THREE.DoubleSide;
  torso.add(chestPlate);
  const trim = new THREE.Mesh(new THREE.TorusGeometry(0.225, 0.014, 6, 18), brass);
  trim.rotation.x = Math.PI / 2;
  trim.position.y = 0.19;
  trim.scale.z = 0.8;
  torso.add(trim);
  // 어깨 천
  // 어깨에서 흘러내리는 소매 자락
  for (const sx of [-1, 1]) {
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.092, 0.34, 10, 1, true), robe);
    sleeve.position.set(sx * 0.225, 0.18, 0);
    sleeve.rotation.z = sx * 0.08;
    sleeve.material.side = THREE.DoubleSide;
    sleeve.castShadow = true;
    torso.add(sleeve);
  }

  /* 목덜미에 두른 어깨 전대 — 도포 위 겹침 */
  {
    const drapeGeo = new THREE.CylinderGeometry(0.245, 0.29, 0.3, 16, 2, true, -0.5, 3.2);
    const drapeCloth = clothMaterial(robe, { color: 0x2d4863, roughness: 0.94, hem: 0.4, key: 'drape' });
    const drape = new THREE.Mesh(drapeGeo, drapeCloth);
    drape.position.set(0, 0.42, -0.01);
    drape.castShadow = true;
    torso.add(drape);
    // 전대 금장 고리
    for (const sx of [-1, 1]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.008, 4, 10), brass);
      ring.position.set(sx * 0.19, 0.38, 0.19);
      ring.rotation.y = sx * 0.5;
      torso.add(ring);
    }
  }

  /* 목 · 머리 */
  const neck = cyl(0.058, 0.072, 0.12, 10, skin, 0, 0.52, 0);
  torso.add(neck);
  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.035, 6, 14), sash);
  scarf.position.set(0, 0.56, 0.01);
  scarf.rotation.x = Math.PI / 2.2;
  torso.add(scarf);
  const head = new THREE.Group();
  head.position.y = 0.6;
  torso.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.132, 20, 14), skin);
  skull.position.y = 0.07;
  skull.scale.set(0.92, 1.08, 0.98);
  skull.castShadow = true;
  head.add(skull);
  const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 10), skin);
  jaw.position.set(0, 0.005, 0.03);
  jaw.scale.set(0.86, 0.95, 0.9);
  head.add(jaw);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.06, 6), skinDark);
  nose.rotation.x = 1.35;
  nose.position.set(0, 0.045, 0.128);
  head.add(nose);
  // 눈 — 가는 검객의 눈매
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.019, 8, 6), new THREE.MeshStandardMaterial({ color: 0x1b1c22, roughness: 0.3 }));
    eye.position.set(sx * 0.05, 0.075, 0.115);
    eye.scale.set(1.2, 0.7, 0.6);
    head.add(eye);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.008, 0.012), hair);
    brow.position.set(sx * 0.052, 0.1, 0.118);
    brow.rotation.z = -sx * 0.16;
    head.add(brow);
  }
  // 머리카락
  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.138, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.62), hair);
  hairCap.position.y = 0.085;
  hairCap.scale.set(0.98, 1.06, 1.02);
  head.add(hairCap);
  const bun = new THREE.Mesh(new THREE.SphereGeometry(0.058, 12, 10), hair);
  bun.position.set(0, 0.2, -0.03);
  bun.castShadow = true;
  head.add(bun);
  const bunTie = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.01, 5, 12), brass);
  bunTie.position.set(0, 0.165, -0.028);
  bunTie.rotation.x = Math.PI / 2.3;
  head.add(bunTie);
  // 머리띠
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.136, 0.136, 0.03, 18, 1, true), sash);
  band.position.y = 0.135;
  head.add(band);
  for (const [sx, rz] of [[1, 0.4], [-1, -0.2]]) {
    const tail = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.42, 2, 6), sash);
    tail.position.set(sx * 0.06, 0.0, -0.14);
    tail.rotation.set(-0.5, sx * 0.2, rz * 0.4);
    tail.material.side = THREE.DoubleSide;
    head.add(tail);
  }
  // 옆머리
  for (const sx of [-1, 1]) {
    const strand = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.16, 4, 6), hair);
    strand.position.set(sx * 0.11, 0.03, 0.03);
    strand.rotation.z = sx * 0.12;
    head.add(strand);
  }

  /* 삿갓 — 머리에 쓴 넓은 챙 짚모자 (무명 검객의 실루엣) */
  const hatStraw = new THREE.MeshStandardMaterial({
    map: TEX.straw, color: 0xd9bc82, roughness: 0.96, side: THREE.DoubleSide,
    emissive: 0x2a1d0c, emissiveIntensity: 0.35,
  });
  const hatRimMat = new THREE.MeshStandardMaterial({ color: 0x8a6a3c, roughness: 0.9 });
  const hat = new THREE.Group();
  hat.position.set(0, 0.175, -0.005);
  hat.rotation.set(-0.07, 0.12, 0.03);
  {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.395, 0.24, 26, 2, true), hatStraw);
    cone.position.y = 0.1;
    cone.castShadow = true;
    hat.add(cone);
    const brim = new THREE.Mesh(new THREE.TorusGeometry(0.392, 0.016, 4, 26), hatRimMat);
    brim.rotation.x = Math.PI / 2;
    hat.add(brim);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 6), hatRimMat);
    knob.position.y = 0.226;
    hat.add(knob);
    // 챙 안쪽 그릇
    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.02, 24, 1, true), hatRimMat);
    inner.position.y = 0.03;
    hat.add(inner);
  }
  head.add(hat);
  // 턱끈
  for (const sx of [-1, 1]) {
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.2, 4), hatRimMat);
    cord.position.set(sx * 0.1, -0.06, 0.06);
    cord.rotation.z = sx * 0.18;
    head.add(cord);
  }

  /* 팔 */
  const makeArm = (side) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.235, 0.42, 0);
    torso.add(shoulder);
    const pad = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), leather);
    pad.scale.set(0.95, 0.8, 0.95);
    pad.castShadow = true;
    shoulder.add(pad);
    const upper = capsule(0.052, 0.19, robe);
    upper.position.y = -0.13;
    shoulder.add(upper);
    const elbow = new THREE.Group();
    elbow.position.y = -0.27;
    shoulder.add(elbow);
    const fore = capsule(0.045, 0.18, wrap);
    fore.position.y = -0.12;
    elbow.add(fore);
    // 팔목 보호대
    const bracer = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.052, 0.16, 10), leather);
    bracer.position.y = -0.2;
    elbow.add(bracer);
    for (let k = 0; k < 3; k++) {
      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.006, 4, 10), brass);
      strap.rotation.x = Math.PI / 2;
      strap.position.y = -0.15 - k * 0.045;
      elbow.add(strap);
    }
    const hand = new THREE.Group();
    hand.position.y = -0.245;
    elbow.add(hand);
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.09, 0.05), skin);
    palm.position.y = -0.02;
    hand.add(palm);
    for (let f = 0; f < 3; f++) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.05, 0.016), skin);
      fin.position.set(-0.02 + f * 0.02, -0.075, 0.015);
      hand.add(fin);
    }
    return { shoulder, elbow, hand };
  };
  const armR = makeArm(1);
  const armL = makeArm(-1);

  /* 검 — 발광 검신 · 룬 · 코등이 */
  const sword = new THREE.Group();
  armR.hand.add(sword);
  sword.rotation.x = Math.PI;
  sword.position.y = -0.03;
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.2, 10), wrap);
  grip.position.y = -0.02;
  grip.castShadow = true;
  sword.add(grip);
  for (let k = 0; k < 5; k++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.005, 4, 10), brass);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -0.08 + k * 0.035;
    sword.add(ring);
  }
  const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 6), brass);
  pommel.position.y = -0.115;
  sword.add(pommel);
  const guard = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.018, 14), brass);
  guard.position.y = 0.09;
  sword.add(guard);
  // 검신 — 살짝 휜 형태 (곡선)
  {
    const bladeShape = new THREE.Shape();
    const L = 1.04;
    bladeShape.moveTo(-0.026, 0);
    bladeShape.lineTo(-0.022, L * 0.92);
    bladeShape.quadraticCurveTo(-0.012, L * 1.0, 0.012, L * 0.99);
    bladeShape.lineTo(0.026, 0.01);
    bladeShape.quadraticCurveTo(0.0, -0.02, -0.026, 0);
    const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, { depth: 0.008, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 1, curveSegments: 6 });
    bladeGeo.translate(0, 0.1, -0.004);
    const blade = new THREE.Mesh(bladeGeo, steel);
    blade.castShadow = true;
    sword.add(blade);
    // 날 — 발광
    const edgeGeo = new THREE.BoxGeometry(0.005, 0.98, 0.012);
    const edgeMesh = new THREE.Mesh(edgeGeo, edge);
    edgeMesh.position.set(0.021, 0.6, 0);
    sword.add(edgeMesh);
    // 룬 새김
    for (let k = 0; k < 7; k++) {
      const rune = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.03, 0.004), new THREE.MeshStandardMaterial({
        color: 0x2a3a4a, emissive: 0x7ec8ff, emissiveIntensity: 0.7, roughness: 0.4,
      }));
      rune.position.set(-0.008, 0.22 + k * 0.1, 0.006);
      sword.add(rune);
    }
  }

  /* 다리 */
  const makeLeg = (side) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.105, -0.04, 0);
    hips.add(hip);
    const thigh = capsule(0.072, 0.26, robe);
    thigh.position.y = -0.19;
    hip.add(thigh);
    const knee = new THREE.Group();
    knee.position.y = -0.4;
    hip.add(knee);
    const shin = capsule(0.06, 0.24, wrap);
    shin.position.y = -0.18;
    knee.add(shin);
    for (let k = 0; k < 3; k++) {
      const wrapBand = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.058, 0.05, 8), leatherDark);
      wrapBand.position.y = -0.1 - k * 0.09;
      knee.add(wrapBand);
    }
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.07, 0.24), leatherDark);
    foot.position.set(0, -0.36, 0.055);
    foot.castShadow = true;
    knee.add(foot);
    const toe = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.06), leather);
    toe.position.set(0, -0.365, 0.17);
    knee.add(toe);
    return { hip, knee, foot };
  };
  const legR = makeLeg(1);
  const legL = makeLeg(-1);

  /* 허리 칼집 — 휘어진 자루 · 금장 · 새끼줄 */
  const scabbard = new THREE.Group();
  scabbard.position.set(-0.2, 0.05, 0.05);
  scabbard.rotation.set(0.34, 0.14, 0.44);
  {
    const s1 = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.5, 0.034), lacquer);
    s1.position.y = -0.34;
    s1.rotation.x = -0.06;
    scabbard.add(s1);
    const s2 = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.46, 0.03), lacquer);
    s2.position.set(0.012, -0.78, 0.02);
    s2.rotation.set(-0.12, 0, 0.03);
    scabbard.add(s2);
    // 코등이 쪽 입구 · 끝 장식
    scabbard.add(box(0.068, 0.06, 0.048, brass, 0, -0.05, 0));
    scabbard.add(box(0.062, 0.05, 0.044, brass, 0.014, -0.58, 0.01));
    scabbard.add(box(0.058, 0.05, 0.04, brass, 0.02, -0.99, 0.03));
    // 패용 고리
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.006, 4, 10), brass);
    ring.position.set(0.03, -0.18, 0.02);
    ring.rotation.y = Math.PI / 2;
    scabbard.add(ring);
    // 새끼줄 (사게오)
    const cordPts = [
      new THREE.Vector3(0.03, -0.18, 0.02),
      new THREE.Vector3(0.1, -0.3, 0.06),
      new THREE.Vector3(0.06, -0.46, 0.1),
      new THREE.Vector3(-0.02, -0.52, 0.08),
    ];
    const cordMat = new THREE.MeshStandardMaterial({ color: 0x9c8a5e, roughness: 0.95 });
    scabbard.add(tube(cordPts, 0.008, cordMat, 4, 12));
    // 칼자루 (허리에서 비어져 나온 손잡이)
    const hilt = new THREE.Group();
    hilt.position.set(0, 0.16, 0);
    hilt.rotation.x = 0.1;
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.22, 8), wrap);
    grip.position.y = 0.11;
    hilt.add(grip);
    for (let k = 0; k < 5; k++) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.029, 0.005, 4, 8), brass);
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.02 + k * 0.045;
      hilt.add(band);
    }
    const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), brass);
    pommel.position.y = 0.225;
    pommel.scale.set(1, 0.8, 1);
    hilt.add(pommel);
    const tsuba = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.012, 12), leatherDark);
    tsuba.position.y = 0.0;
    hilt.add(tsuba);
    scabbard.add(hilt);
  }
  hips.add(scabbard);

  /* 허리 장식 — 패영 끈과 노리개 */
  {
    const knot = new THREE.Group();
    knot.position.set(0.16, 0.02, 0.16);
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.012, 4, 12), sash);
    loop.rotation.set(0.4, 0.3, 0.2);
    knot.add(loop);
    for (const [dx, len] of [[-0.03, 0.3], [0.03, 0.24]]) {
      const strand = new THREE.Mesh(new THREE.PlaneGeometry(0.035, len, 2, 6), sash);
      strand.position.set(dx, -len / 2 - 0.02, 0.01);
      strand.rotation.set(0.15, 0, dx * 2);
      strand.material.side = THREE.DoubleSide;
      knot.add(strand);
    }
    const jade = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), new THREE.MeshStandardMaterial({ color: 0x4f8a6a, roughness: 0.35, metalness: 0.2 }));
    jade.position.set(0.03, -0.3, 0.02);
    knot.add(jade);
    hips.add(knot);
  }

  root.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });

  // 정적 부위 병합 (팔다리는 관절 그룹별로)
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
    this.fx.taiji(p, 6.5);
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

    const target = this.targetPose(dt, input);
    const stiff = this.state === 'attack' ? 26 : this.state === 'dash' ? 18 : 12;
    this.applyPose(target, stiff, dt);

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
      if (d.heavy) {
        this.fx.slashArc(this.pos.clone().setY(this.pos.y + 1.15), this.yaw, {
          radius: d.reach * 0.7, color: 0xffc070, heavy: true, index: a.index,
        });
      }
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
    this.pitch = 0.16;
    this.dist = 6.2;
    this.targetDist = 6.2;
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
