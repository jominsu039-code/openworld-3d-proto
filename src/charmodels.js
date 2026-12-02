import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* ═══════════════════════════════════════════════════════════════
   실물 GLB 캐릭터 — 로드 · 스킨 병합 · 인스턴스 · 애니메이션
   KayKit (CC0) 리깅 모델을 로컬 GLB로 읽어 AnimationMixer로 재생한다.
   ═══════════════════════════════════════════════════════════════ */

const DEFS = {
  hero: {
    url: 'assets/models/hero_swordsman.glb',
    height: 1.8, tint: 0xaab6c6, eye: 0xbfe0ff, headScale: 0.82, shade: 0.78,
    hide: ['1H_Sword', '1H_Sword_Offhand', 'Badge_Shield', 'Rectangle_Shield', 'Round_Shield', 'Spike_Shield', 'Knight_Cape'],
    weapon: null,          // 모델 내장 2H 검 사용
    map: {
      idle: '2H_Melee_Idle', run: 'Running_A', walk: 'Walking_A',
      attack1: '2H_Melee_Attack_Slice', attack2: '2H_Melee_Attack_Chop', attack3: '2H_Melee_Attack_Spin',
      block: 'Blocking', parryHit: 'Block_Hit', hit: 'Hit_A', death: 'Death_A',
      jumpStart: 'Jump_Start', jumpIdle: 'Jump_Idle', jumpLand: 'Jump_Land',
      dodge: 'Dodge_Forward', cast: 'Spellcast_Raise', cheer: 'Cheer',
    },
  },
  guardian: {
    url: 'assets/models/foe_guardian.glb',
    height: 2.15, tint: 0x9aa4ae, eye: 0xff6a2a, shade: 0.86, eyeI: 0.85,
    weapon: 'dao',
    map: { idle: 'Idle', walk: 'Walking_A', run: 'Running_A', attack: '1H_Melee_Attack_Slice_Horizontal', hit: 'Hit_A', death: 'Death_A', block: 'Block', jumpIdle: 'Jump_Idle' },
  },
  spearman: {
    url: 'assets/models/foe_spearman.glb',
    height: 2.0, tint: 0x8fa8bb, eye: 0x9fd8ff,
    weapon: 'spear',
    map: { idle: 'Idle', walk: 'Walking_A', run: 'Running_A', attack: '1H_Melee_Attack_Stab', hit: 'Hit_A', death: 'Death_A', block: 'Block' },
  },
  boss: {
    url: 'assets/models/foe_guardian.glb',
    height: 3.7, tint: 0x8a7368, eye: 0xff2a18, shade: 0.84, eyeI: 1.3,
    weapon: 'greatsword', crown: true,
    map: { idle: 'Idle', walk: 'Walking_A', run: 'Running_A', attack: '1H_Melee_Attack_Slice_Horizontal', hit: 'Hit_A', death: 'Death_A' },
  },
};

/* ── 재질 팔레트 ─────────────────────────────────────── */
function propMat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color, roughness: opts.rough ?? 0.42, metalness: opts.metal ?? 0.72,
    emissive: opts.emissive ?? 0x000000, emissiveIntensity: opts.ei ?? 0,
  });
}

/* ── 절차적 무기 소품 (캐릭터가 아닌 장비) ───────────── */
function buildWeapon(kind) {
  const g = new THREE.Group();
  const steel = propMat(0xdde6ee, { rough: 0.42, metal: 0.35 });
  const dark = propMat(0x33383f, { rough: 0.65, metal: 0.2 });
  const gold = propMat(0xc9a04a, { rough: 0.38, metal: 0.55 });
  const glowEdge = new THREE.MeshStandardMaterial({
    color: 0xdff0ff, emissive: 0x7fc0ff, emissiveIntensity: 1.4, roughness: 0.2, metalness: 0.6,
  });

  const blade = (len, w, thick, mat = steel) => {
    // 폭이 있는 곡선 검신 — 납작한 상자 + 끝 쐐기
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, len * 0.82, thick), mat);
    body.position.y = len * 0.41;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(w * 0.52, len * 0.2, 4), mat);
    tip.position.y = len * 0.82 + len * 0.09;
    tip.scale.z = thick / (w * 0.6);
    tip.rotation.y = Math.PI / 4;
    const edge = new THREE.Mesh(new THREE.BoxGeometry(w * 0.14, len * 0.8, thick * 0.28), glowEdge);
    edge.position.set(w * 0.44, len * 0.41, 0);
    return [body, tip, edge];
  };

  if (kind === 'katana' || kind === 'dao') {
    const len = kind === 'katana' ? 1.16 : 1.06;
    for (const m of blade(len, 0.095, 0.026)) g.add(m);
    // 자루 + 코등이
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.26, 8), dark);
    grip.position.y = -0.14; g.add(grip);
    const guard = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.02, 12), gold);
    guard.position.y = 0; g.add(guard);
    g.userData.bladeLength = len;
    g.userData.bladeAxis = 'y';
  } else if (kind === 'spear') {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.034, 2.6, 8), propMat(0x3a2a1e, { rough: 0.8, metal: 0.15 }));
    shaft.position.y = 1.0; g.add(shaft);
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.44, 4), steel);
    head.position.y = 2.5; g.add(head);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.07, 8), gold);
    collar.position.y = 2.25; g.add(collar);
    g.userData.bladeLength = 2.7;
    g.userData.bladeAxis = 'y';
  } else if (kind === 'greatsword') {
    const len = 2.15;
    for (const m of blade(len, 0.22, 0.055)) g.add(m);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.42, 8), dark);
    grip.position.y = -0.24; g.add(grip);
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 0.08), gold);
    g.add(guard);
    g.userData.bladeLength = len;
    g.userData.bladeAxis = 'y';
  } else {
    const len = 0.42;
    for (const m of blade(len, 0.06, 0.02)) g.add(m);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.14, 6), dark);
    grip.position.y = -0.08; g.add(grip);
    g.userData.bladeLength = len;
    g.userData.bladeAxis = 'y';
  }

  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

/* ── 왕관 (보스 장식) ────────────────────────────────── */
function buildCrown() {
  const g = new THREE.Group();
  const iron = propMat(0x3b3530, { rough: 0.45, metal: 0.85 });
  const ember = new THREE.MeshStandardMaterial({ color: 0x2a0a06, emissive: 0xff3a18, emissiveIntensity: 3.2, roughness: 0.4 });
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.29, 0.1, 10, 1, true), iron);
  ring.material.side = THREE.DoubleSide;
  g.add(ring);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.3 + (i % 2) * 0.16, 4), iron);
    spike.position.set(Math.cos(a) * 0.26, 0.18 + (i % 2) * 0.08, Math.sin(a) * 0.26);
    g.add(spike);
  }
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), ember);
  gem.position.set(0, 0.06, 0.27);
  g.add(gem);
  return g;
}

/* ── 고아 관절 편입 ───────────────────────────────────
   KayKit GLB의 스킨에는 씬 그래프 밖에 있는 IK 관절이 포함된다.
   SkeletonUtils.clone은 트리 안의 본만 매핑하므로, 그대로 두면
   skeleton.bones에 undefined가 생겨 경계구체 계산이 터진다. */
function adoptOrphanBones(root) {
  const present = new Set();
  root.traverse((o) => present.add(o));
  const orphans = new Set();
  root.traverse((o) => {
    if (!o.isSkinnedMesh || !o.skeleton) return;
    for (const b of o.skeleton.bones) if (b && !present.has(b)) orphans.add(b);
  });
  for (const b of orphans) root.add(b);
  return orphans.size;
}

/* ── 정확한 바인드 포즈 경계 ───────────────────────────
   SkinnedMesh의 setFromObject는 본 변환까지 계산해 자세에 따라
   값이 흔들린다. 지오메트리 바인드 경계로 모델 키를 잰다. */
function measureBounds(root) {
  const box = new THREE.Box3();
  const tmp = new THREE.Box3();
  const m = new THREE.Matrix4();
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry || o.visible === false) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    tmp.copy(o.geometry.boundingBox);
    m.identity();
    let p = o;
    const chain = [];
    while (p && p !== root) { chain.push(p); p = p.parent; }
    for (let i = chain.length - 1; i >= 0; i--) { chain[i].updateMatrix(); m.multiply(chain[i].matrix); }
    tmp.applyMatrix4(m);
    box.union(tmp);
  });
  return box;
}

/* ── 스킨 메쉬 병합 — 드로우콜 절감 ──────────────────── */
function mergeSkinnedParts(root) {
  const groups = new Map();
  const sig = (g) => Object.keys(g.attributes).sort().map((k) => k + g.attributes[k].itemSize).join(',') + '|' + (g.index ? 'i' : 'n');
  root.traverse((o) => {
    if (!o.isSkinnedMesh || !o.geometry) return;
    const key = (o.material.name || o.material.uuid) + '|' + sig(o.geometry);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(o);
  });
  let merged = 0;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const clean = list.every((m) => m.position.lengthSq() < 1e-10
      && Math.abs(m.scale.x - 1) < 1e-6 && Math.abs(m.scale.y - 1) < 1e-6 && Math.abs(m.scale.z - 1) < 1e-6);
    if (!clean) continue;
    const geos = list.map((m) => m.geometry.clone());
    const mergedGeo = mergeGeometries(geos, false);
    if (!mergedGeo) { geos.forEach((g) => g.dispose()); continue; }
    geos.forEach((g) => g.dispose());
    const first = list[0];
    const mesh = new THREE.SkinnedMesh(mergedGeo, first.material);
    mesh.name = 'Merged_' + first.name;
    mesh.bind(first.skeleton, first.bindMatrix.clone());
    mesh.castShadow = first.castShadow;
    mesh.receiveShadow = first.receiveShadow;
    mesh.frustumCulled = false;
    first.parent.add(mesh);
    for (const m of list) { m.parent.remove(m); m.geometry.dispose(); }
    merged++;
  }
  return merged;
}

/* ── 캐릭터 인스턴스 ─────────────────────────────────── */
export class Character {
  constructor(kit, kind, def, root, mixer, clips) {
    this.kit = kit;
    this.kind = kind;
    this.def = def;
    this.root = root;
    this.mixer = mixer;
    this.clips = clips;
    this.actions = {};
    this.current = null;
    this.currentName = '';
    for (const clip of clips) {
      const a = mixer.clipAction(clip);
      a.enabled = true;
      this.actions[clip.name] = a;
    }
    this.weapon = null;
    this.bone = {};
    const norm = (n) => String(n || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    this.norm = norm;
    root.traverse((o) => { if (o.isBone) { this.bone[o.name] = o; this.bone[norm(o.name)] = o; } });
    this.hand = this.bone['handslotr'] || this.bone['handr'] || this.bone['righthand'] || null;
    this.head = this.bone['head'] || null;
    this._wp = new THREE.Vector3();
    this._wq = new THREE.Quaternion();
  }

  node(name) {
    const key = this.norm(name);
    let found = null;
    this.root.traverse((o) => { if (!found && this.norm(o.name) === key) found = o; });
    return found;
  }

  attachWeapon(kind) {
    if (!this.hand) return null;
    const w = buildWeapon(kind || this.def.weapon);
    // 손 소켓 기준 — 무기별로 검신 방향을 맞춘다
    const rot = { dao: [Math.PI / 2, 0, 0], greatsword: [-Math.PI / 2, 0, 0], spear: [-Math.PI / 2, 0, 0], katana: [-Math.PI / 2, 0, 0], dagger: [-Math.PI / 2, 0, 0] };
    const r = rot[kind || this.def.weapon] || [-Math.PI / 2, 0, 0];
    w.rotation.set(r[0], r[1], r[2]);
    w.position.set(0, 0, 0.02);
    this.hand.add(w);
    this.weapon = w;
    this.hand.updateWorldMatrix(true, true);
    return w;
  }

  attachCrown() {
    if (!this.head) return null;
    const c = buildCrown();
    c.position.set(0, 0.34, 0);
    c.scale.setScalar(0.9);
    this.head.add(c);
    this.crown = c;
    return c;
  }

  /* 클립 재생 — 이름이 없으면 무시 */
  play(logical, { fade = 0.18, once = false, timeScale = 1, restart = false, clamp = false } = {}) {
    const name = (this.def.map && this.def.map[logical]) || logical;
    const a = this.actions[name];
    if (!a) return false;
    if (this.current === a && !restart) { a.timeScale = timeScale; return true; }
    a.reset();
    a.timeScale = timeScale;
    a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    a.clampWhenFinished = !!clamp || once;
    a.enabled = true;
    a.setEffectiveWeight(1);
    if (this.current && this.current !== a) {
      a.crossFadeFrom(this.current, fade, false);
    }
    a.play();
    this.current = a;
    this.currentName = logical;
    return true;
  }

  update(dt) {
    if (this.mixer) this.mixer.update(dt);
    // 머리 비율 미세 조정 — 애니메이션이 본 스케일을 덮어쓴 뒤 적용
    const hk = this.def.headScale;
    if (hk && this.head) this.head.scale.set(hk, hk, hk);
  }

  clipOf(logical) {
    const name = (this.def.map && this.def.map[logical]) || logical;
    return this.actions[name] ? this.actions[name].getClip() : null;
  }

  actionOf(logical) {
    const name = (this.def.map && this.def.map[logical]) || logical;
    return this.actions[name] || null;
  }

  /* 검신 위치 — 트레일·파티클 기준점 */
  bladePoints(base, tip) {
    const src = this.weapon;
    if (!src) return false;
    src.updateWorldMatrix(true, false);
    base.setFromMatrixPosition(src.matrixWorld);
    tip.copy(base);
    const len = (src.userData.bladeLength || 1.0);
    this._wp.set(0, 1, 0).applyQuaternion(src.getWorldQuaternion(this._wq)).multiplyScalar(len);
    tip.add(this._wp);
    return true;
  }
}

/* ── 키트 — 로드 및 팩토리 ───────────────────────────── */
export class CharacterKit {
  constructor() {
    this.protos = {};
    this.ready = false;
    this.errors = [];
  }

  async load(onProgress) {
    const loader = new GLTFLoader();
    const urls = [...new Set(Object.values(DEFS).map((d) => d.url))];
    const cache = {};
    let done = 0;
    await Promise.all(urls.map(async (url) => {
      const gltf = await loader.loadAsync(url);
      // 씬 그래프 밖 IK 관절을 먼저 편입해야 SkeletonUtils 복제가 안전하다
      adoptOrphanBones(gltf.scene);
      cache[url] = gltf;
      done++;
      onProgress?.(done / urls.length);
    }));

    for (const [kind, def] of Object.entries(DEFS)) {
      const gltf = cache[def.url];
      // 같은 GLB를 쓰는 종류(수호자/보스)가 서로 씬을 뺏지 않도록 종류마다 복제
      const proto = cloneSkeleton(gltf.scene);
      proto.updateMatrixWorld(true);

      // 사용하지 않는 장비 숨김
      for (const name of def.hide || []) {
        const n = proto.getObjectByName(name);
        if (n) n.visible = false;
      }
      // 크기 정규화 — 발이 y=0에 닿도록 (바인드 포즈 지오메트리 경계 기준)
      const box = measureBounds(proto);
      const size = new THREE.Vector3(); box.getSize(size);
      const s = def.height / Math.max(size.y, 0.001);
      const holder = new THREE.Group();
      proto.scale.setScalar(s);
      proto.updateMatrixWorld(true);
      const box2 = measureBounds(proto);
      proto.position.y = -box2.min.y;
      proto.position.x = -(box2.min.x + box2.max.x) / 2;
      proto.position.z = -(box2.min.z + box2.max.z) / 2;
      holder.add(proto);
      holder.userData.scale = s;

      // 재질 준비 (인스턴스에서 clone)
      proto.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = kind !== 'hero';   // 적은 블롭 그림자 사용
          o.receiveShadow = false;
          o.frustumCulled = false;
          if (o.material) {
            o.material = o.material.clone();
            o.material.roughness = Math.min(1, (o.material.roughness ?? 0.6) * 1.05);
          }
        }
      });
      mergeSkinnedParts(proto);

      this.protos[kind] = { holder, def, clips: gltf.animations };
    }
    this.ready = true;
    return this;
  }

  create(kind) {
    const p = this.protos[kind];
    if (!p) return null;
    // 스킨 클론 — 원본 프로토타입을 직접 SkeletonUtils로 복제해야 본 매핑이 유지된다
    const cloned = cloneSkeleton(p.holder);
    const root = new THREE.Group();
    root.add(cloned);
    // 재질 인스턴스화 + 틴트
    cloned.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      o.material = Array.isArray(o.material) ? mats.map((m) => m.clone()) : mats[0].clone();
      const mm = Array.isArray(o.material) ? o.material : [o.material];
      const shade = p.def.shade ?? 1;
      for (const m of mm) {
        if (m.color) m.color.lerp(new THREE.Color(p.def.tint), 0.22).multiplyScalar(shade);
        if (m.emissive && /glow/i.test(m.name || '')) {
          m.emissive = new THREE.Color(p.def.eye);
          m.emissiveIntensity = p.def.eyeI ?? 0.9;
        }
        m.shadowSide = THREE.FrontSide;
      }
      o.castShadow = p.def.height > 1.6;
      o.receiveShadow = false;
      o.frustumCulled = false;
    });
    const mixer = new THREE.AnimationMixer(cloned);
    const ch = new Character(this, kind, p.def, root, mixer, p.clips);
    ch.mats = [];
    cloned.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      for (const m of (Array.isArray(o.material) ? o.material : [o.material])) {
        if (!m.userData.baseEmissive && m.emissive) {
          m.userData.baseEmissive = m.emissive.clone();
          m.userData.baseEI = m.emissiveIntensity ?? 1;
        }
        if (!ch.mats.includes(m)) ch.mats.push(m);
      }
    });
    if (p.def.weapon) ch.attachWeapon(p.def.weapon);
    if (p.def.crown) ch.attachCrown();
    root.scale.setScalar(1);
    return ch;
  }
}

export const CHAR_DEFS = DEFS;
