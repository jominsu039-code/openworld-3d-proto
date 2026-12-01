import * as THREE from 'three';

/* ═══════════════════════════════════════════════════════════════
   PBR 자산 · 절차 텍스처 · 셰이더 확장
   - Poly Haven CC0 텍스처(512px, albedo/normal/roughness/AO)
   - 지형 4종 멀티 스플래팅 (경사·고도·길·습지 가중치)
   - 바람·천 셰이더, 암석 이끼 블렌딩
   ═══════════════════════════════════════════════════════════════ */

export const U = {
  time: { value: 0 },
  sway: { value: new THREE.Vector3() },
  sunDir: { value: new THREE.Vector3(-0.4, 0.55, -0.7) },
  sunColor: { value: new THREE.Color(0xffd2a0) },
  fogColor: { value: new THREE.Color(0xc9b393) },
};

export const TEX = {};
export const PBR = {};

const texLoader = new THREE.TextureLoader();
const BASE = './assets/tex/';

function mkTex(file, srgb) {
  return new Promise((resolve) => {
    texLoader.load(
      BASE + file,
      (t) => {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = 8;
        t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        t.generateMipmaps = true;
        t.minFilter = THREE.LinearMipmapLinearFilter;
        resolve(t);
      },
      undefined,
      () => resolve(null),
    );
  });
}

const SETS = ['grass', 'forest', 'trail', 'cliff', 'stone', 'stone2', 'roof', 'roof2', 'wood', 'bark'];

export async function loadAssets(onProgress = () => {}) {
  makeProceduralTextures();
  let done = 0;
  await Promise.all(SETS.map(async (name) => {
    const [diff, nor, rgh, ao] = await Promise.all([
      mkTex(`${name}_diff.jpg`, true),
      mkTex(`${name}_nor.jpg`, false),
      mkTex(`${name}_rgh.jpg`, false),
      mkTex(`${name}_ao.jpg`, false),
    ]);
    PBR[name] = { map: diff, normalMap: nor, roughnessMap: rgh, aoMap: ao };
    done++;
    onProgress(done / SETS.length);
  }));
  return PBR;
}

/* 텍스처 사본 (반복 수 조정용) */
export function pbrMat(name, opts = {}) {
  const set = PBR[name] || {};
  const rep = opts.repeat ?? 1;
  const clone = (t) => {
    if (!t) return null;
    const c = t.clone();
    c.wrapS = c.wrapT = THREE.RepeatWrapping;
    c.repeat.set(rep, rep);
    c.needsUpdate = true;
    return c;
  };
  const m = new THREE.MeshStandardMaterial({
    map: clone(set.map),
    normalMap: clone(set.normalMap),
    roughnessMap: clone(set.roughnessMap),
    aoMap: clone(set.aoMap),
    color: opts.color ?? 0xffffff,
    roughness: opts.roughness ?? 1.0,
    metalness: opts.metalness ?? 0.0,
    normalScale: new THREE.Vector2(opts.normalScale ?? 1, opts.normalScale ?? 1),
    side: opts.side ?? THREE.FrontSide,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    depthWrite: opts.depthWrite ?? true,
  });
  if (m.aoMap) m.aoMap.channel = 0;
  if (m.roughnessMap) m.roughnessMap.channel = 0;
  if (m.normalMap) m.normalMap.channel = 0;
  if (m.map) m.map.channel = 0;
  return m;
}

/* ── 절차 텍스처 ─────────────────────────────────────── */
function canvas(size = 512) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}
function rng(seed) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/* 알파를 칼같이 정리 — 밉맵에서 잎이 사라지는 현상 방지 */
function crispAlpha(c, thr = 56) {
  const g = c.getContext('2d');
  const d = g.getImageData(0, 0, c.width, c.height);
  const a = d.data;
  for (let i = 3; i < a.length; i += 4) a[i] = a[i] >= thr ? 255 : 0;
  g.putImageData(d, 0, 0);
}

function toTex(c, { srgb = true, repeat = 1, clamp = false } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 8;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return t;
}

export function makeProceduralTextures() {
  /* 발광 글로우 */
  {
    const c = canvas(128), g = c.getContext('2d');
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.18, 'rgba(255,255,255,0.72)');
    grad.addColorStop(0.46, 'rgba(255,255,255,0.18)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    TEX.glow = toTex(c, { clamp: true });
  }
  /* 연기·안개 덩어리 */
  {
    const c = canvas(256), g = c.getContext('2d');
    const r = rng(991);
    for (let i = 0; i < 42; i++) {
      const x = 40 + r() * 176, y = 40 + r() * 176, rad = 26 + r() * 78;
      const grad = g.createRadialGradient(x, y, 0, x, y, rad);
      grad.addColorStop(0, 'rgba(255,255,255,0.10)');
      grad.addColorStop(0.5, 'rgba(255,255,255,0.05)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
    }
    TEX.smoke = toTex(c, { clamp: true });
  }
  /* 소나무 잎 클러스터 (알파 컷아웃, 촘촘한 바늘 다발) */
  {
    const c = canvas(512), g = c.getContext('2d');
    const r = rng(1234);
    g.clearRect(0, 0, 512, 512);
    // 바늘 다발을 원판 전체에 조밀하게
    for (let i = 0; i < 5200; i++) {
      const ang = r() * Math.PI * 2;
      const rad = Math.pow(r(), 0.62) * 250;
      const cx = 256 + Math.cos(ang) * rad;
      const cy = 256 + Math.sin(ang) * rad * 0.78;
      const len = 26 + r() * 46;
      const a = ang + (r() - 0.5) * 2.4;
      const ex = cx + Math.cos(a) * len;
      const ey = cy + Math.sin(a) * len;
      const lum = 0.55 + r() * 0.55;
      g.strokeStyle = `rgba(${Math.round(46 * lum)},${Math.round(92 * lum)},${Math.round(48 * lum)},${0.75 + r() * 0.25})`;
      g.lineWidth = 1.6 + r() * 2.0;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(cx, cy);
      g.quadraticCurveTo((cx + ex) / 2 + (r() - 0.5) * 7, (cy + ey) / 2 + (r() - 0.5) * 7, ex, ey);
      g.stroke();
    }
    // 가지 골격
    for (let i = 0; i < 26; i++) {
      const a = r() * Math.PI * 2;
      g.strokeStyle = `rgba(${Math.round(70 + r() * 30)},${Math.round(56 + r() * 24)},${Math.round(38)},0.9)`;
      g.lineWidth = 2.2 + r() * 2.4;
      g.beginPath();
      g.moveTo(256, 256);
      g.quadraticCurveTo(256 + Math.cos(a) * 110, 256 + Math.sin(a) * 88, 256 + Math.cos(a) * 232, 256 + Math.sin(a) * 186);
      g.stroke();
    }
    crispAlpha(c, 70);
    TEX.pineNeedle = toTex(c);
  }

  /* 대나무 잎 클러스터 */
  {
    const c = canvas(512), g = c.getContext('2d');
    const r = rng(7777);
    g.clearRect(0, 0, 512, 512);
    const leaf = (x, y, len, ang, w) => {
      g.save();
      g.translate(x, y); g.rotate(ang);
      const grad = g.createLinearGradient(0, 0, len, 0);
      const lum = 0.7 + r() * 0.5;
      grad.addColorStop(0, `rgba(${Math.round(52 * lum)},${Math.round(96 * lum)},${Math.round(40 * lum)},1)`);
      grad.addColorStop(0.55, `rgba(${Math.round(86 * lum)},${Math.round(134 * lum)},${Math.round(56 * lum)},1)`);
      grad.addColorStop(1, `rgba(${Math.round(118 * lum)},${Math.round(158 * lum)},${Math.round(72 * lum)},1)`);
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(0, 0);
      g.quadraticCurveTo(len * 0.45, -w, len, w * 0.15);
      g.quadraticCurveTo(len * 0.4, w * 0.6, 0, 0);
      g.fill();
      g.strokeStyle = 'rgba(150,180,90,0.5)';
      g.lineWidth = 0.9;
      g.beginPath(); g.moveTo(0, 0); g.lineTo(len * 0.92, w * 0.1); g.stroke();
      g.restore();
    };
    for (let s2 = 0; s2 < 26; s2++) {
      const bx = 90 + r() * 340, by = 60 + r() * 390;
      const baseA = -1.6 + r() * 3.2;
      for (let k = 0; k < 9; k++) {
        leaf(bx, by, 46 + r() * 62, baseA + (r() - 0.5) * 1.3, 10 + r() * 7);
      }
    }
    // 줄기 몇 가닥
    for (let i = 0; i < 8; i++) {
      g.strokeStyle = 'rgba(120,150,70,0.85)';
      g.lineWidth = 2 + r() * 2;
      const x = 80 + r() * 350;
      g.beginPath(); g.moveTo(x, 512); g.quadraticCurveTo(x + 20, 300, x + (r() - 0.5) * 80, 60); g.stroke();
    }
    crispAlpha(c, 64);
    TEX.bambooLeaf = toTex(c);
  }

  /* 풀 포기 */
  {
    const c = canvas(256), g = c.getContext('2d');
    const r = rng(515);
    g.clearRect(0, 0, 256, 256);
    for (let i = 0; i < 96; i++) {
      const x = 128 + (r() - 0.5) * 170;
      const h = 80 + r() * 160;
      const bend = (r() - 0.5) * 70;
      const lum = 0.6 + r() * 0.6;
      const grad = g.createLinearGradient(0, 256, 0, 256 - h);
      grad.addColorStop(0, `rgba(${Math.round(34 * lum)},${Math.round(58 * lum)},${Math.round(26 * lum)},1)`);
      grad.addColorStop(0.55, `rgba(${Math.round(66 * lum)},${Math.round(100 * lum)},${Math.round(40 * lum)},1)`);
      grad.addColorStop(1, `rgba(${Math.round(126 * lum)},${Math.round(150 * lum)},${Math.round(72 * lum)},0.85)`);
      g.strokeStyle = grad;
      g.lineWidth = 3.4 + r() * 4.2;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(x, 256);
      g.quadraticCurveTo(x + bend * 0.35, 256 - h * 0.55, x + bend, 256 - h);
      g.stroke();
    }
    crispAlpha(c, 70);
    TEX.grassTuft = toTex(c);
  }
  /* 갈대 */
  {
    const c = canvas(256), g = c.getContext('2d');
    const r = rng(8123);
    g.clearRect(0, 0, 256, 256);
    for (let i = 0; i < 26; i++) {
      const x = 40 + r() * 176;
      const h = 160 + r() * 90;
      const bend = (r() - 0.5) * 60;
      g.strokeStyle = `rgba(${130 + r() * 50},${120 + r() * 40},${70 + r() * 30},0.95)`;
      g.lineWidth = 1.6 + r() * 1.6;
      g.beginPath();
      g.moveTo(x, 256);
      g.quadraticCurveTo(x + bend * 0.3, 256 - h * 0.6, x + bend, 256 - h);
      g.stroke();
      if (r() > 0.45) {
        g.fillStyle = `rgba(${180 + r() * 40},${160 + r() * 30},${110 + r() * 30},0.9)`;
        g.beginPath();
        g.ellipse(x + bend, 256 - h - 6, 3.2, 12, bend * 0.006, 0, Math.PI * 2);
        g.fill();
      }
    }
    crispAlpha(c, 64);
    TEX.reed = toTex(c);
  }
  /* 제단 룬 링 */
  {
    const c = canvas(512), g = c.getContext('2d');
    g.clearRect(0, 0, 512, 512);
    g.strokeStyle = 'rgba(255,255,255,0.95)';
    g.lineWidth = 2.5;
    for (const r of [92, 136, 186, 242]) {
      g.beginPath(); g.arc(256, 256, r, 0, Math.PI * 2); g.stroke();
    }
    g.lineWidth = 1.4;
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      g.beginPath();
      g.moveTo(256 + Math.cos(a) * 190, 256 + Math.sin(a) * 190);
      g.lineTo(256 + Math.cos(a) * 238, 256 + Math.sin(a) * 238);
      g.stroke();
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      g.save();
      g.translate(256 + Math.cos(a) * 160, 256 + Math.sin(a) * 160);
      g.rotate(a);
      g.strokeStyle = 'rgba(255,255,255,0.9)';
      g.lineWidth = 2.2;
      g.beginPath();
      g.moveTo(-16, -22); g.lineTo(0, -2); g.lineTo(16, -22);
      g.moveTo(0, -2); g.lineTo(0, 22);
      g.moveTo(-11, 12); g.lineTo(11, 12);
      g.stroke();
      g.restore();
    }
    TEX.runeRing = toTex(c, { clamp: true });
  }
  /* 결계용 룬 띠 (가로 타일) */
  {
    const c = canvas(512), g = c.getContext('2d');
    g.clearRect(0, 0, 512, 512);
    g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.lineWidth = 3;
    const r = rng(3311);
    for (let col = 0; col < 8; col++) {
      const cx = col * 64 + 32;
      g.beginPath(); g.moveTo(cx, 40); g.lineTo(cx, 472); g.stroke();
      for (let row = 0; row < 5; row++) {
        const cy = 100 + row * 84;
        g.lineWidth = 2.4;
        g.beginPath();
        g.moveTo(cx - 16, cy - 20);
        g.lineTo(cx + 16, cy - 20);
        g.lineTo(cx + 4, cy + 6);
        g.lineTo(cx + 18, cy + 30);
        g.moveTo(cx - 14, cy + 14);
        g.lineTo(cx + 2, cy + 2);
        g.stroke();
        if (r() > 0.5) {
          g.beginPath(); g.arc(cx, cy + 44, 6, 0, Math.PI * 2); g.stroke();
        }
      }
    }
    // 위아래 띠
    g.lineWidth = 5;
    g.beginPath(); g.moveTo(0, 24); g.lineTo(512, 24); g.stroke();
    g.beginPath(); g.moveTo(0, 488); g.lineTo(512, 488); g.stroke();
    TEX.runeBand = toTex(c);
  }
  /* 태극 문양 (가산 혼합용) */
  {
    const c = canvas(512), g = c.getContext('2d');
    g.clearRect(0, 0, 512, 512);
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    g.lineWidth = 6;
    g.beginPath(); g.arc(256, 256, 236, 0, Math.PI * 2); g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.88)';
    g.beginPath();
    g.arc(256, 256, 200, Math.PI / 2, Math.PI * 1.5);
    g.arc(256, 156, 100, Math.PI * 1.5, Math.PI * 0.5, true);
    g.arc(256, 356, 100, Math.PI * 1.5, Math.PI * 0.5);
    g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,0)';
    g.globalCompositeOperation = 'destination-out';
    g.beginPath(); g.arc(256, 156, 34, 0, Math.PI * 2); g.fill();
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = 'rgba(255,255,255,0.95)';
    g.beginPath(); g.arc(256, 356, 30, 0, Math.PI * 2); g.fill();
    for (const [x, y, a] of [[256 - 150, 256 - 95, -0.5], [256 + 150, 256 + 95, 2.6]]) {
      g.save(); g.translate(x, y); g.rotate(a);
      g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 9;
      for (let k = 0; k < 3; k++) {
        g.beginPath(); g.moveTo(-22 + k * 20, -26); g.lineTo(-22 + k * 20, 26); g.stroke();
      }
      g.restore();
    }
    TEX.taiji = toTex(c, { clamp: true });
  }
  /* 땅갈림 — 방사형 균열 (발광 지면 균열용) */
  {
    const c = canvas(512), g = c.getContext('2d');
    const r = rng(9091);
    g.clearRect(0, 0, 512, 512);
    g.lineCap = 'round';
    const branch = (x, y, ang, len, w, depth) => {
      if (depth <= 0 || len < 4) return;
      const x2 = x + Math.cos(ang) * len, y2 = y + Math.sin(ang) * len;
      g.strokeStyle = `rgba(255,255,255,${0.95 - depth * 0.08})`;
      g.lineWidth = w;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo((x + x2) / 2 + (r() - 0.5) * len * 0.35, (y + y2) / 2 + (r() - 0.5) * len * 0.35);
      g.lineTo(x2, y2);
      g.stroke();
      branch(x2, y2, ang + (r() - 0.5) * 0.7, len * (0.55 + r() * 0.2), w * 0.7, depth - 1);
      if (r() > 0.55) branch(x2, y2, ang + (r() - 0.5) * 1.5, len * 0.45, w * 0.55, depth - 1);
    };
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + r() * 0.5;
      branch(256, 256, a, 70 + r() * 60, 5 + r() * 4, 4);
    }
    // 중심 용융부
    const grd = g.createRadialGradient(256, 256, 0, 256, 256, 90);
    grd.addColorStop(0, 'rgba(255,255,255,0.95)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.beginPath(); g.arc(256, 256, 90, 0, Math.PI * 2); g.fill();
    TEX.crack = toTex(c, { clamp: true });
  }
  /* 그을린 자국 */
  {
    const c = canvas(256), g = c.getContext('2d');
    const r = rng(4242);
    const grad = g.createRadialGradient(128, 128, 4, 128, 128, 124);
    grad.addColorStop(0, 'rgba(14,10,8,0.92)');
    grad.addColorStop(0.45, 'rgba(28,20,16,0.72)');
    grad.addColorStop(1, 'rgba(40,32,26,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 26; i++) {
      const a = r() * Math.PI * 2, len = 30 + r() * 92;
      g.strokeStyle = `rgba(12,9,7,${0.18 + r() * 0.28})`;
      g.lineWidth = 1 + r() * 3;
      g.beginPath();
      g.moveTo(128, 128);
      g.lineTo(128 + Math.cos(a) * len, 128 + Math.sin(a) * len);
      g.stroke();
    }
    TEX.scorch = toTex(c, { clamp: true });
  }
  /* 단청 띠 — 파랑 바탕에 초록·주홍 연화 문양 */
  {
    const c = canvas(256), g = c.getContext('2d');
    g.fillStyle = '#25405e'; g.fillRect(0, 0, 256, 256);
    const r = rng(2024);
    for (let i = 0; i < 2; i++) {
      const y = 64 + i * 128;
      for (let k = 0; k < 4; k++) {
        const x = 32 + k * 64;
        g.fillStyle = '#2f6a52';
        g.beginPath(); g.arc(x, y, 26, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#b8452f';
        g.beginPath(); g.arc(x, y, 15, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#d9b45c';
        g.beginPath(); g.arc(x, y, 6, 0, Math.PI * 2); g.fill();
        g.strokeStyle = 'rgba(217,180,92,0.55)';
        g.lineWidth = 2;
        g.beginPath(); g.arc(x, y, 26, 0, Math.PI * 2); g.stroke();
      }
    }
    for (let k = 0; k < 40; k++) {
      g.fillStyle = `rgba(217,180,92,${0.05 + r() * 0.07})`;
      g.fillRect(r() * 256, r() * 256, 2, 2);
    }
    TEX.dancheong = toTex(c);
  }
  /* 창살 (알파) */
  {
    const c = canvas(256), g = c.getContext('2d');
    g.clearRect(0, 0, 256, 256);
    g.strokeStyle = 'rgba(46,32,22,0.95)';
    g.lineWidth = 7;
    for (let i = 0; i <= 8; i++) {
      const p = (i / 8) * 256;
      g.beginPath(); g.moveTo(p, 0); g.lineTo(p, 256); g.stroke();
      g.beginPath(); g.moveTo(0, p); g.lineTo(256, p); g.stroke();
    }
    crispAlpha(c, 40);
    TEX.lattice = toTex(c);
  }
  /* 기와 골 (노멀 대용 — 알파 아님, 그레이스케일) */
  {
    const c = canvas(256), g = c.getContext('2d');
    const img = g.createImageData(256, 256);
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        const wave = 0.5 + 0.5 * Math.sin((x / 256) * Math.PI * 2 * 6);
        const row = 0.5 + 0.5 * Math.sin((y / 256) * Math.PI * 2 * 5);
        const v = Math.round(120 + wave * 80 + row * 30);
        const i = (y * 256 + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
        img.data[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    TEX.tileRibs = toTex(c);
  }
  /* 처마 밑 따뜻한 반사광 — 서까래에 번지는 등불 빛 */
  {
    const c = canvas(256), g = c.getContext('2d');
    const r = rng(6789);
    g.fillStyle = '#000000';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 16; i++) {
      const x = 20 + r() * 216, y = 20 + r() * 216, rad = 40 + r() * 90;
      const grad = g.createRadialGradient(x, y, 0, x, y, rad);
      grad.addColorStop(0, 'rgba(255,196,120,0.55)');
      grad.addColorStop(0.45, 'rgba(255,150,70,0.18)');
      grad.addColorStop(1, 'rgba(255,120,50,0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
    }
    TEX.eaveGlow = toTex(c, { clamp: true });
  }
  /* 기와 처마 끝 — 둥근 막새 문양 */
  {
    const c = canvas(128), g = c.getContext('2d');
    g.clearRect(0, 0, 128, 128);
    g.fillStyle = 'rgba(60,62,66,1)';
    g.beginPath(); g.arc(64, 64, 56, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(180,186,196,0.85)';
    g.lineWidth = 5;
    g.beginPath(); g.arc(64, 64, 44, 0, Math.PI * 2); g.stroke();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      g.beginPath();
      g.moveTo(64 + Math.cos(a) * 18, 64 + Math.sin(a) * 18);
      g.lineTo(64 + Math.cos(a) * 40, 64 + Math.sin(a) * 40);
      g.lineWidth = 4;
      g.stroke();
    }
    g.fillStyle = 'rgba(210,215,224,0.9)';
    g.beginPath(); g.arc(64, 64, 12, 0, Math.PI * 2); g.fill();
    crispAlpha(c, 90);
    TEX.eaveTile = toTex(c, { clamp: true });
  }
  /* 단청 — 처마 서까래 끝 문양 (청록 바탕 황금 연화) */
  {
    const c = canvas(128), g = c.getContext('2d');
    g.fillStyle = '#1f4e46'; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = 'rgba(217,180,92,0.9)'; g.lineWidth = 6;
    g.strokeRect(6, 6, 116, 116);
    g.fillStyle = '#b8452f';
    g.beginPath(); g.arc(64, 64, 26, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#d9b45c';
    g.beginPath(); g.arc(64, 64, 13, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(217,180,92,0.8)'; g.lineWidth = 4;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      g.beginPath();
      g.moveTo(64 + Math.cos(a) * 28, 64 + Math.sin(a) * 28);
      g.lineTo(64 + Math.cos(a) * 46, 64 + Math.sin(a) * 46);
      g.stroke();
    }
    TEX.rafterEnd = toTex(c, { clamp: true });
  }
  /* 짚 — 삿갓 챙의 결 */
  {
    const c = canvas(256), g = c.getContext('2d');
    const r = rng(3312);
    g.fillStyle = '#c8a86a';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 260; i++) {
      const y = r() * 256;
      const lum = 0.7 + r() * 0.6;
      g.strokeStyle = `rgba(${Math.round(176 * lum)},${Math.round(146 * lum)},${Math.round(92 * lum)},0.55)`;
      g.lineWidth = 0.8 + r() * 1.8;
      g.beginPath();
      g.moveTo(-4, y);
      g.bezierCurveTo(80, y + (r() - 0.5) * 10, 170, y + (r() - 0.5) * 10, 260, y + (r() - 0.5) * 6);
      g.stroke();
    }
    // 엮은 줄 — 원형 결
    for (let k = 0; k < 7; k++) {
      g.strokeStyle = 'rgba(120,92,52,0.35)';
      g.lineWidth = 2.2;
      g.beginPath();
      g.moveTo(0, 18 + k * 36);
      g.lineTo(256, 18 + k * 36);
      g.stroke();
    }
    TEX.straw = toTex(c);
  }
  /* 단풍 잎 카드 (알파) */
  {
    const c = canvas(256), g = c.getContext('2d');
    const r = rng(5521);
    g.clearRect(0, 0, 256, 256);
    const leaf = (x, y, s, hue) => {
      g.save();
      g.translate(x, y);
      g.rotate(r() * Math.PI * 2);
      const grad = g.createLinearGradient(-s, -s, s, s);
      grad.addColorStop(0, `rgba(${hue[0]},${hue[1]},${hue[2]},1)`);
      grad.addColorStop(1, `rgba(${hue[0] * 0.7 | 0},${hue[1] * 0.6 | 0},${hue[2] * 0.5 | 0},1)`);
      g.fillStyle = grad;
      // 단풍잎 5갈래
      g.beginPath();
      for (let k = 0; k < 5; k++) {
        const a = -Math.PI / 2 + (k - 2) * 0.62;
        const rr = s * (k === 2 ? 1.0 : 0.78);
        g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
        const a2 = a + 0.31;
        g.lineTo(Math.cos(a2) * rr * 0.42, Math.sin(a2) * rr * 0.42);
      }
      g.closePath();
      g.fill();
      g.strokeStyle = 'rgba(255,220,170,0.35)';
      g.lineWidth = 1;
      g.beginPath(); g.moveTo(0, s * 0.2); g.lineTo(0, s * 0.95); g.stroke();
      g.restore();
    };
    const hues = [[214, 120, 46], [176, 74, 40], [232, 168, 58], [150, 96, 40]];
    for (let i = 0; i < 190; i++) {
      const a = r() * Math.PI * 2, rad = Math.pow(r(), 0.7) * 108;
      leaf(128 + Math.cos(a) * rad, 128 + Math.sin(a) * rad * 0.85, 14 + r() * 18, hues[(r() * hues.length) | 0]);
    }
    crispAlpha(c, 80);
    TEX.mapleLeaf = toTex(c);
  }
  /* 등롱(종이) */
  {
    const c = canvas(128), g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, '#ffe0ae');
    grad.addColorStop(0.5, '#ffb972');
    grad.addColorStop(1, '#f08a44');
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = 'rgba(120,50,26,0.35)';
    for (let i = 0; i < 6; i++) {
      g.beginPath(); g.moveTo(0, 12 + i * 21); g.lineTo(128, 12 + i * 21); g.stroke();
    }
    TEX.paper = toTex(c);
  }
}

/* ── 바람 셰이더 (잎·풀·갈대) ───────────────────────── */
export function windMaterial(mat, { strength = 0.2, freq = 1.6, base = 0, key = 'w' } = {}) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = U.time;
    shader.uniforms.uWindDir = { value: new THREE.Vector2(0.86, 0.5) };
    shader.vertexShader = 'uniform float uTime;\nuniform vec2 uWindDir;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       #ifdef USE_INSTANCING
         vec3 iw = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
       #else
         vec3 iw = vec3(0.0);
       #endif
       float ph = uTime * ${freq.toFixed(2)} + iw.x * 0.42 + iw.z * 0.31;
       float amp = max(transformed.y - ${base.toFixed(2)}, 0.0) * ${strength.toFixed(3)};
       float gust = 0.62 + 0.38 * sin(uTime * 0.41 + iw.x * 0.05);
       transformed.x += (sin(ph) * 0.8 + sin(ph * 2.31) * 0.32) * amp * gust;
       transformed.z += (cos(ph * 0.87) * 0.7 + sin(ph * 1.73) * 0.25) * amp * gust * 0.8;`,
    );
  };
  mat.customProgramCacheKey = () => `wind_${key}_${strength}_${freq}_${base}`;
  return mat;
}

/* 흐르는 천 (도포 자락·망토) */
export function clothMaterial(mat, { color = 0x223347, roughness = 0.92, hem = 1.0, key = 'c', emissive = 0x000000 } = {}) {
  const m = new THREE.MeshStandardMaterial({
    color, roughness, metalness: 0.0, side: THREE.DoubleSide, emissive,
  });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = U.time;
    shader.uniforms.uSway = U.sway;
    shader.vertexShader = 'uniform float uTime;\nuniform vec3 uSway;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       float drop = clamp(-transformed.y / ${hem.toFixed(2)}, 0.0, 1.0);
       float w = pow(drop, 1.6);
       transformed.z += -uSway.z * w * 0.55;
       transformed.x += -uSway.x * w * 0.55;
       transformed.x += sin(uTime * 2.1 + transformed.y * 3.4) * 0.035 * w;
       transformed.z += cos(uTime * 1.7 + transformed.y * 2.6) * 0.05 * w;
       transformed.y += abs(uSway.x) * w * 0.05;`,
    );
  };
  m.customProgramCacheKey = () => `cloth_${key}_${hem}`;
  return m;
}

/* ── 지형 멀티 스플래팅 ─────────────────────────────── */
export function terrainMaterial() {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: false, roughness: 1.0, metalness: 0.0,
  });
  const pick = (n) => PBR[n] || {};
  const u = {
    uD0: { value: pick('grass').map }, uD1: { value: pick('forest').map },
    uD2: { value: pick('trail').map }, uD3: { value: pick('cliff').map },
    uN0: { value: pick('grass').normalMap }, uN1: { value: pick('forest').normalMap },
    uN2: { value: pick('trail').normalMap }, uN3: { value: pick('cliff').normalMap },
    uR0: { value: pick('grass').roughnessMap }, uR1: { value: pick('forest').roughnessMap },
    uR2: { value: pick('trail').roughnessMap }, uR3: { value: pick('cliff').roughnessMap },
    uScale: { value: 0.40 },
    uMacro: { value: 0.024 },
    uTintA: { value: new THREE.Color(0x9aa873) },
    uTintB: { value: new THREE.Color(0x6f7f55) },
  };
  for (const k of Object.keys(u)) if (u[k].value && u[k].value.isTexture) u[k].value.channel = 0;

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = 'attribute vec4 aSplat;\nattribute vec3 aTangent;\nvarying vec4 vSplat;\nvarying vec3 vWPos;\nvarying vec3 vTan;\nvarying vec3 vBit;\nvarying vec3 vNrm;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       vSplat = aSplat;
       vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
       vec3 nW0 = normalize(mat3(modelMatrix) * objectNormal);
       vec3 tW0 = normalize(mat3(modelMatrix) * aTangent);
       tW0 = normalize(tW0 - nW0 * dot(nW0, tW0));
       vec3 bW0 = normalize(cross(nW0, tW0));
       vNrm = normalize(mat3(viewMatrix) * nW0);
       vTan = normalize(mat3(viewMatrix) * tW0);
       vBit = normalize(mat3(viewMatrix) * bW0);`,
    );
    shader.fragmentShader = `
      uniform sampler2D uD0, uD1, uD2, uD3;
      uniform sampler2D uN0, uN1, uN2, uN3;
      uniform sampler2D uR0, uR1, uR2, uR3;
      uniform float uScale, uMacro;
      uniform vec3 uTintA, uTintB;
      varying vec4 vSplat;
      varying vec3 vWPos;
      varying vec3 vTan;
      varying vec3 vBit;
      varying vec3 vNrm;
    ` + shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `
      vec2 uvA = vWPos.xz * uScale;
      float rotA = 0.73;
      vec2 rp = mat2(cos(rotA), -sin(rotA), sin(rotA), cos(rotA)) * vWPos.xz;
      vec2 uvB = rp * uMacro + vec2(0.37, 0.61);
      vec4 w = max(vSplat, vec4(0.0));
      w /= max(1e-4, w.x + w.y + w.z + w.w);

      vec3 c0 = mix(texture2D(uD0, uvA).rgb, texture2D(uD0, uvB * 3.1).rgb, 0.4);
      vec3 c1 = mix(texture2D(uD1, uvA * 0.92).rgb, texture2D(uD1, uvB * 2.7 + 0.21).rgb, 0.4);
      vec3 c2 = mix(texture2D(uD2, uvA * 1.18).rgb, texture2D(uD2, uvB * 3.7 + 0.55).rgb, 0.4);
      vec3 c3 = mix(texture2D(uD3, uvA * 0.66).rgb, texture2D(uD3, uvB * 2.3 + 0.9).rgb, 0.42);
      // 사진 텍스처의 마른 풀을 초록 초지로 재색상 (휘도를 유지한 틴트)
      float lum0 = dot(c0, vec3(0.299, 0.587, 0.114));
      c0 = mix(c0, vec3(lum0 * 0.5, lum0 * 1.32, lum0 * 0.42), 0.78) * 1.42;
      float lum1 = dot(c1, vec3(0.299, 0.587, 0.114));
      c1 = mix(c1, vec3(lum1 * 0.78, lum1 * 0.96, lum1 * 0.60), 0.5) * 1.12;
      c2 *= vec3(1.04, 1.0, 0.94);
      c3 *= vec3(0.96, 0.99, 1.04);
      vec3 albedo = c0 * w.x + c1 * w.y + c2 * w.z + c3 * w.w;

      // 큰 스케일 얼룩 — 타일 반복감 제거 + 마른 풀·흙의 색 변화
      float macro = texture2D(uD0, vWPos.xz * 0.0042).r * 0.5 + texture2D(uD3, vWPos.xz * 0.0031 + 0.4).r * 0.5;
      albedo *= mix(0.74, 1.2, macro);
      float dry = texture2D(uD2, vWPos.xz * 0.0017 + 0.7).r;
      albedo = mix(albedo, albedo * vec3(1.18, 1.04, 0.74), smoothstep(0.45, 0.85, dry) * 0.45);
      float lush = texture2D(uD0, vWPos.xz * 0.0023 - 0.3).g;
      albedo = mix(albedo, albedo * vec3(0.82, 1.12, 0.7), smoothstep(0.4, 0.8, lush) * 0.4);
      albedo = mix(albedo, albedo * uTintA, 0.2) * mix(vec3(1.0), uTintB, 0.14);

      vec3 n0 = texture2D(uN0, uvA).xyz * 2.0 - 1.0;
      vec3 n1 = texture2D(uN1, uvA * 0.92).xyz * 2.0 - 1.0;
      vec3 n2 = texture2D(uN2, uvA * 1.18).xyz * 2.0 - 1.0;
      vec3 n3 = texture2D(uN3, uvA * 0.66).xyz * 2.0 - 1.0;
      vec3 nMix = normalize(n0 * w.x + n1 * w.y + n2 * w.z + n3 * w.w);

      float r0 = texture2D(uR0, uvA).g;
      float r1 = texture2D(uR1, uvA).g;
      float r2 = texture2D(uR2, uvA).g;
      float r3 = texture2D(uR3, uvA).g;
      float roughSplat = r0 * w.x + r1 * w.y + r2 * w.z + r3 * w.w;

      diffuseColor.rgb *= albedo * 1.02;
      `,
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      'float roughnessFactor = mix(roughness, roughSplat, 0.9);',
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      `
      {
        vec3 nV = normalize(vTan * nMix.x + vBit * nMix.y + vNrm * nMix.z);
        normal = normalize(nV);
      }
      `,
    );
  };
  mat.customProgramCacheKey = () => 'terrain_splat_v1';
  return mat;
}

/* ── 석축: 아래로 갈수록 이끼가 스며드는 돌 (사원 기단) ── */
export function mossStoneMaterial(name = 'stone2', opts = {}) {
  const m = pbrMat(name, { repeat: opts.repeat ?? 4.0, color: opts.color ?? 0xb9bfc2, normalScale: 1.25, roughness: 0.94 });
  const uMoss = { value: new THREE.Color(0x4d6636) };
  const uMoss2 = { value: new THREE.Color(0x6b7f45) };
  const uMossLo = { value: opts.low ?? 4.4 };
  const uMossHi = { value: opts.high ?? 7.4 };
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uMoss = uMoss;
    shader.uniforms.uMoss2 = uMoss2;
    shader.uniforms.uMossLo = uMossLo;
    shader.uniforms.uMossHi = uMossHi;
    shader.vertexShader = 'varying vec3 vWP;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
    );
    shader.fragmentShader = 'uniform vec3 uMoss; uniform vec3 uMoss2; uniform float uMossLo, uMossHi;\nvarying vec3 vWP;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
       // 높이에 따라 아래쪽에 이끼가 번지고, 노이즈로 얼룩진다
       float hFac = smoothstep(uMossHi, uMossLo, vWP.y);
       float n1 = fract(sin(dot(floor(vWP.xz * 2.3 + vWP.y * 0.7), vec2(12.9898, 78.233))) * 43758.5453);
       float n2 = fract(sin(dot(floor(vWP.xz * 7.1 - vWP.y * 1.3), vec2(39.346, 11.135))) * 24634.6345);
       float moss = smoothstep(0.25, 0.95, hFac * (0.55 + n1 * 0.6 + n2 * 0.28));
       vec3 mc = mix(uMoss2, uMoss, n2);
       diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.5 + mc * 0.9, moss * 0.62);`,
    );
  };
  m.customProgramCacheKey = () => 'moss_stone_v1';
  return m;
}

/* ── 암석: 이끼 블렌딩 + 노멀 ──────────────────────── */
export function rockMaterial() {
  const set = PBR.cliff || {};
  const m = new THREE.MeshStandardMaterial({
    map: set.map || null,
    normalMap: set.normalMap || null,
    roughnessMap: set.roughnessMap || null,
    color: 0xffffff, roughness: 1.0, metalness: 0.0,
    normalScale: new THREE.Vector2(1.1, 1.1),
  });
  for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t) t.channel = 0;
  const uMoss = { value: new THREE.Color(0x5c6f3c) };
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = U.time;
    shader.uniforms.uMoss = uMoss;
    shader.vertexShader = 'varying vec3 vWN;\nvarying vec3 vWP;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       #ifdef USE_INSTANCING
         vWN = normalize(mat3(instanceMatrix) * objectNormal);
         vWP = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
       #else
         vWN = normalize(mat3(modelMatrix) * objectNormal);
         vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;
       #endif`,
    );
    shader.fragmentShader = 'uniform vec3 uMoss;\nvarying vec3 vWN;\nvarying vec3 vWP;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
       float up = smoothstep(0.25, 0.85, normalize(vWN).y);
       float n = fract(sin(dot(floor(vWP.xz * 1.7), vec2(12.9898, 78.233))) * 43758.5453);
       float moss = smoothstep(0.35, 0.9, up * (0.55 + n * 0.75));
       diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * uMoss * 1.65, moss * 0.55);`,
    );
  };
  m.customProgramCacheKey = () => 'rock_moss_v1';
  return m;
}
