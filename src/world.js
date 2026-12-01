import * as THREE from 'three';
import {
  mergeGroup, box, cyl, tube, plate, displaceGeometry, curvedRoofSurface, curvedRoofSoffit, valueNoise3,
} from './util.js';
import {
  PBR, TEX, U, pbrMat, terrainMaterial, rockMaterial, windMaterial, mossStoneMaterial,
} from './pbr.js';

export { TEX, PBR, U } from './pbr.js';

/* ═══════════════════════════════════════════════════════════════
   세계 — 지형 · 하늘 · 사원 · 제단 · 숲 · 물 · 대기
   ═══════════════════════════════════════════════════════════════ */

export const WORLD_SIZE = 660;
const HALF = WORLD_SIZE / 2;

export const TEMPLE = new THREE.Vector3(0, 0, 0);
export const ALTAR = new THREE.Vector3(0, 0, -136);
export const POND = new THREE.Vector3(63, 0, 47);
export const RUINS = new THREE.Vector3(-94, 0, 30);
export const BAMBOO = new THREE.Vector3(88, 0, 18);
export const SPAWN = new THREE.Vector3(0, 0, 18);

export const SUN_DIR = new THREE.Vector3(-0.55, 0.52, 0.66).normalize();

/* ── 노이즈 ─────────────────────────────────────────── */
export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
const smooth = (t) => t * t * (3 - 2 * t);
export function noise2(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = smooth(xf), v = smooth(yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}
export function fbm(x, y, oct = 4) {
  let v = 0, amp = 0.5, fx = x, fy = y, norm = 0;
  for (let i = 0; i < oct; i++) {
    v += (noise2(fx, fy) * 2 - 1) * amp;
    norm += amp;
    fx *= 2.03; fy *= 2.01; amp *= 0.5;
  }
  return v / norm;
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

/* ── 지형 ───────────────────────────────────────────── */
export const PLATEAU_Y = 6.5;
export const ALTAR_Y = 16.0;
export const TEMPLE_FLOOR = PLATEAU_Y + 1.05;
export const DAIS_Y = ALTAR_Y + 0.66;
export const POND_Y = -1.35;

export function heightAt(x, z) {
  let h = fbm(x * 0.0042, z * 0.0042, 4) * 13.5 + fbm(x * 0.018, z * 0.018, 2) * 1.15;
  const rim = smoothstep(150, 322, Math.hypot(x, z));
  h += rim * (26 + Math.abs(fbm(x * 0.0072, z * 0.0072, 3)) * 46);
  const rTemple = Math.hypot(x, z);
  h = lerp(h, PLATEAU_Y, (1 - smoothstep(20, 58, rTemple)));
  h = lerp(h, PLATEAU_Y, (1 - smoothstep(34, 150, rTemple)) * 0.86);
  const rAltar = Math.hypot(x, z + 136);
  h = lerp(h, ALTAR_Y - 0.25, (1 - smoothstep(16, 24, rAltar)));
  h = lerp(h, ALTAR_Y - 0.6, (1 - smoothstep(22, 60, rAltar)) * 0.92);
  // 제단 앞 진입로 — 남쪽 완만한 오르막
  const approach = Math.exp(-Math.pow(x / 16, 2)) * smoothstep(-150, -118, z) * smoothstep(-96, -118, z);
  h = lerp(h, Math.max(h, ALTAR_Y - 1.4 - Math.abs(z + 120) * 0.05), approach * 0.55);
  // 연못 — 지형을 파내 물 높이 아래로 확실히 가라앉힌 그릇형
  const pd = Math.hypot(x - POND.x, z - POND.z);
  if (pd < 62) {
    const t = clamp(pd / 26, 0, 1);
    const bowl = POND_Y - 2.6 + 4.0 * t * t + Math.max(0, pd - 26) * 0.18;
    h = lerp(h, bowl, 1 - smoothstep(19, 58, pd));
  }
  // 고갯길 — 사원에서 제단으로 이어지는 능선
  const saddle = Math.exp(-Math.pow((x + 4) / 26, 2) - Math.pow((z + 62) / 44, 2));
  h -= saddle * 4.6;
  // 미세 요철 — 바닥이 완전히 평평해 보이지 않게
  h += fbm(x * 0.09, z * 0.09, 2) * 0.22 + fbm(x * 0.31, z * 0.31, 2) * 0.06;
  return h;
}

const _n = new THREE.Vector3();
export function normalAt(x, z, out = new THREE.Vector3()) {
  const e = 1.2;
  const hL = heightAt(x - e, z), hR = heightAt(x + e, z);
  const hD = heightAt(x, z - e), hU = heightAt(x, z + e);
  return out.set(hL - hR, 2 * e, hD - hU).normalize();
}
export function slopeAt(x, z) {
  const n = normalAt(x, z, _n);
  return 1 - n.y;
}
export function groundHeight(x, z) {
  let y = heightAt(x, z);
  if (Math.hypot(x, z) < 21.6) y = Math.max(y, TEMPLE_FLOOR);
  const ad = Math.hypot(x - ALTAR.x, z - ALTAR.z);
  if (ad < 15.2) y = Math.max(y, DAIS_Y);
  else if (ad < 17.2) y = Math.max(y, ALTAR_Y + 0.34);
  // 물 — 수면 아래로는 빠지지 않고 얕게 잠기며 걷는다
  if (Math.hypot(x - POND.x, z - POND.z) < 30) y = Math.max(y, POND_Y - 0.55);
  return y;
}

/* ── 길 ─────────────────────────────────────────────── */
const PATH = [
  [[0, 52], [0, 21]],
  [[8, 10], [42, 14], [74, 18], [106, 28]],
  [[-8, 10], [-46, 17], [-80, 26], [-110, 38]],
  [[0, -19], [2, -60], [0, -104]],
];
function distToSeg(px, pz, ax, az, bx, bz) {
  const vx = bx - ax, vz = bz - az;
  const wx = px - ax, wz = pz - az;
  const t = clamp((wx * vx + wz * vz) / (vx * vx + vz * vz || 1), 0, 1);
  return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
}
export function pathDist(x, z) {
  let d = 1e9;
  for (const line of PATH) {
    for (let i = 0; i < line.length - 1; i++) {
      d = Math.min(d, distToSeg(x, z, line[i][0], line[i][1], line[i + 1][0], line[i + 1][1]));
    }
  }
  return d;
}

/* ── 재질 ───────────────────────────────────────────── */
export const MAT = {};
export const POINT_LIGHTS = [];

function makeMaterials() {
  MAT.terrain = terrainMaterial();
  MAT.stoneMoss = mossStoneMaterial('stone2', { repeat: 5.0, color: 0xb4babd, low: 1.0, high: 6.0 });
  MAT.moss = new THREE.MeshStandardMaterial({ color: 0x47612f, roughness: 0.98 });
  MAT.mossDark = new THREE.MeshStandardMaterial({ color: 0x3b5730, roughness: 0.98 });

  MAT.stone = pbrMat('stone2', { repeat: 1.5, color: 0xd8dde0, normalScale: 1.1, roughness: 0.93 });
  MAT.stoneDrum = pbrMat('stone2', { repeat: 7.0, color: 0xc4cacd, normalScale: 1.35, roughness: 0.95 });
  MAT.stoneWarm = pbrMat('stone2', { repeat: 1.1, color: 0xf0efe8, normalScale: 0.95 });
  MAT.stoneDark = pbrMat('stone2', { repeat: 2.0, color: 0xa8adb2, normalScale: 1.2 });
  MAT.paving = pbrMat('roof2', { repeat: 2.0, color: 0xc2c8c8, normalScale: 1.0 });
  MAT.pavingBig = pbrMat('roof2', { repeat: 3.2, color: 0xb8c0c2, normalScale: 1.1 });
  MAT.roof = pbrMat('roof2', { repeat: 3.2, color: 0xb6bec6, normalScale: 1.5, roughness: 0.7, metalness: 0.14 });
  MAT.roofUnder = pbrMat('wood', { repeat: 3, color: 0x6b4c31, side: THREE.DoubleSide });
  MAT.roofUnder.emissive = new THREE.Color(0x2a1608);
  MAT.roofUnder.emissiveIntensity = 0.55;
  MAT.rafter = pbrMat('wood', { repeat: 4.0, color: 0xa87a49, normalScale: 1.2 });
  MAT.rafter.emissive = new THREE.Color(0x321b09);
  MAT.rafter.emissiveIntensity = 0.8;
  MAT.rafterEnd = new THREE.MeshStandardMaterial({
    map: TEX.rafterEnd, color: 0xffffff, roughness: 0.78,
    emissive: 0x3a2410, emissiveIntensity: 0.75,
  });
  MAT.soffitWarm = new THREE.MeshBasicMaterial({
    map: TEX.eaveGlow, transparent: true, opacity: 0.5, depthWrite: false,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  MAT.eaveTile = new THREE.MeshStandardMaterial({
    map: TEX.eaveTile, transparent: true, alphaTest: 0.45, side: THREE.DoubleSide,
    color: 0xcfd6de, roughness: 0.55, metalness: 0.25,
  });
  MAT.roofRidge = new THREE.MeshStandardMaterial({ color: 0x2e3439, roughness: 0.45, metalness: 0.55 });
  MAT.wood = pbrMat('wood', { repeat: 2.2, color: 0xd6b183, normalScale: 1.1 });
  MAT.woodDark = pbrMat('wood', { repeat: 2.6, color: 0x7a5238, normalScale: 1.2 });
  MAT.woodRed = pbrMat('wood', { repeat: 1.4, color: 0x9c4433, normalScale: 0.8, roughness: 0.82 });
  MAT.woodRed.emissive = new THREE.Color(0x2c1009);
  MAT.woodRed.emissiveIntensity = 0.5;
  MAT.dancheong = new THREE.MeshStandardMaterial({ map: TEX.dancheong, roughness: 0.72, color: 0xd9d9d9 });
  MAT.dancheong.map.repeat.set(3, 1);
  MAT.gold = new THREE.MeshStandardMaterial({ color: 0xc9a24a, roughness: 0.3, metalness: 0.92 });
  MAT.bronze = new THREE.MeshStandardMaterial({ color: 0x8a6a3c, roughness: 0.42, metalness: 0.82 });
  MAT.paper = new THREE.MeshStandardMaterial({
    map: TEX.paper, emissive: 0xffa552, emissiveIntensity: 1.5, roughness: 0.9, side: THREE.DoubleSide,
  });
  MAT.lanternGlow = new THREE.MeshStandardMaterial({
    color: 0xffc178, emissive: 0xffa04a, emissiveIntensity: 2.6, roughness: 0.7,
  });
  MAT.clothRed = pbrMat('wood', { repeat: 2, color: 0x8f2f26, side: THREE.DoubleSide });
  MAT.clothDark = new THREE.MeshStandardMaterial({ color: 0x1d2531, roughness: 0.95, side: THREE.DoubleSide });
  MAT.rope = new THREE.MeshStandardMaterial({ color: 0x8a7550, roughness: 0.95 });
  MAT.rock = rockMaterial();
  MAT.bark = pbrMat('bark', { repeat: 1.4, color: 0x6a5643, normalScale: 1.3 });
  MAT.pineNeedle = windMaterial(new THREE.MeshStandardMaterial({
    map: TEX.pineNeedle, color: 0x9fb46e, roughness: 0.95, metalness: 0.0,
    emissive: 0x121a0c, emissiveIntensity: 0.8,
    polygonOffset: true, polygonOffsetFactor: 1,
  }), { strength: 0.045, freq: 1.15, base: 0.0, key: 'pine' });
  MAT.pineCanopy = windMaterial(new THREE.MeshStandardMaterial({
    color: 0x4d6b36, roughness: 0.94, metalness: 0.0,
    emissive: 0x101a0b, emissiveIntensity: 0.75,
  }), { strength: 0.035, freq: 1.1, base: 0.0, key: 'pinec' });
  MAT.bambooStalk = new THREE.MeshStandardMaterial({ color: 0x8d9460, roughness: 0.72 });
  MAT.mapleLeaf = windMaterial(new THREE.MeshStandardMaterial({
    map: TEX.mapleLeaf, color: 0xffffff, roughness: 0.86,
    transparent: true, alphaTest: 0.42, side: THREE.DoubleSide,
    emissive: 0x1c0e06, emissiveIntensity: 0.7,
  }), { strength: 0.06, freq: 1.3, base: 0.0, key: 'maple' });
  MAT.mapleTrunk = pbrMat('bark', { repeat: 1.8, color: 0x7a5c48, normalScale: 1.25 });
  MAT.bambooLeaf = windMaterial(new THREE.MeshStandardMaterial({
    map: TEX.bambooLeaf, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide,
    color: 0xdce6a0, roughness: 0.86,
    emissive: 0x1c2913, emissiveIntensity: 1.0,
  }), { strength: 0.075, freq: 1.45, base: 0.0, key: 'bamboo' });
  MAT.grass = windMaterial(new THREE.MeshStandardMaterial({
    map: TEX.grassTuft, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide,
    color: 0xaecb6e, roughness: 0.9,
    emissive: 0x24331a, emissiveIntensity: 1.25,
  }), { strength: 0.17, freq: 2.0, base: 0.0, key: 'grass' });
  MAT.reed = windMaterial(new THREE.MeshStandardMaterial({
    map: TEX.reed, transparent: true, alphaTest: 0.28, side: THREE.DoubleSide,
    color: 0xcfc084, roughness: 0.95,
    emissive: 0x1e2213, emissiveIntensity: 0.8,
  }), { strength: 0.13, freq: 1.5, base: 0.0, key: 'reed' });
  MAT.lattice = new THREE.MeshStandardMaterial({
    map: TEX.lattice, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide, color: 0x3a2a1e, roughness: 0.9,
  });
  MAT.runeGlow = new THREE.MeshStandardMaterial({
    color: 0x2a0d06, emissive: 0xff5522, emissiveIntensity: 3.4, roughness: 0.5,
  });
  MAT.iceGlow = new THREE.MeshStandardMaterial({
    color: 0x0a1a20, emissive: 0x66c8ff, emissiveIntensity: 2.6, roughness: 0.4,
  });
}

/* ── 하늘 · 원경 산맥 · 조명 ────────────────────────── */
function buildSky(scene) {
  const uniforms = {
    uSunDir: { value: SUN_DIR.clone() },
    uTime: U.time,
    uZenith: { value: new THREE.Color(0x080f22) },
    uMid: { value: new THREE.Color(0x27405f) },
    uHorizon: { value: new THREE.Color(0xe8965a) },
    uHaze: { value: new THREE.Color(0xffc98d) },
    uGround: { value: new THREE.Color(0x40403c) },
    uSunColor: { value: new THREE.Color(0xffd2a0) },
    uCloud: { value: new THREE.Color(0xefd0b4) },
    uMoonDir: { value: new THREE.Vector3(-0.42, 0.38, -0.82).normalize() },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main(){
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      precision highp float;
      uniform vec3 uSunDir, uZenith, uMid, uHorizon, uHaze, uGround, uSunColor, uCloud, uMoonDir;
      uniform float uTime;
      varying vec3 vDir;

      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
      float vnoise(vec2 p){
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      float fbm5(vec2 p){
        float v = 0.0, a = 0.5;
        for(int i = 0; i < 5; i++){ v += a * vnoise(p); p *= 2.03; a *= 0.5; }
        return v;
      }
      float fbm3(vec2 p){
        float v = 0.0, a = 0.5;
        for(int i = 0; i < 3; i++){ v += a * vnoise(p); p *= 2.11; a *= 0.5; }
        return v;
      }

      void main(){
        vec3 dir = normalize(vDir);
        float y = dir.y;
        float t = pow(clamp(y, 0.0, 1.0), 0.55);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.22, t));
        col = mix(col, uZenith, smoothstep(0.16, 0.95, t));
        col = mix(col, uHaze, smoothstep(0.18, -0.04, y) * 0.95);
        // 지평선 근처 넓은 노을 띠
        col += uSunColor * smoothstep(0.30, 0.0, abs(y - 0.03)) * 0.14;

        // 태양 — 지평선에 걸린 노을
        float sd = max(dot(dir, normalize(uSunDir)), 0.0);
        col += uSunColor * pow(sd, 9000.0) * 4.2;
        col += uSunColor * pow(sd, 110.0) * 0.75;
        col += uSunColor * pow(sd, 7.0) * 0.18;

        // 달 — 큰 원반 + 푸른 후광 + 구름에 스민 빛
        vec3 mdir = normalize(uMoonDir);
        float md = max(dot(dir, mdir), 0.0);
        float moonDisc = smoothstep(0.99936, 0.99975, md);
        col += vec3(1.0, 0.98, 0.9) * moonDisc * 6.2;
        col += vec3(0.72, 0.82, 1.0) * pow(md, 1600.0) * 1.5;
        col += vec3(0.45, 0.58, 0.86) * pow(md, 160.0) * 0.3;
        col += vec3(0.28, 0.36, 0.6) * pow(md, 24.0) * 0.1;
        float starField = fbm3(dir.xz * 84.0 + dir.y * 27.0);
        float stars = smoothstep(0.74, 0.98, starField) * smoothstep(0.05, 0.62, y);
        float twinkle = 0.72 + 0.28 * sin(uTime * 2.3 + starField * 90.0);
        col += vec3(0.88, 0.93, 1.0) * stars * 0.75 * twinkle;
        float starBig = smoothstep(0.9, 1.0, fbm3(dir.xz * 21.0 - 9.0));
        col += vec3(0.95, 0.97, 1.0) * starBig * smoothstep(0.1, 0.7, y) * 0.55;
        // 달 주변 얇은 고리 (무리)
        col += vec3(0.6, 0.72, 0.95) * smoothstep(0.0025, 0.0004, abs(md - 0.99986)) * 0.5;

        // 성운 띠
        float band = exp(-pow(dot(dir, normalize(vec3(0.32, 0.34, -0.88))) * 3.1, 2.0));
        float neb = fbm5(dir.xz * 6.0 + dir.y * 3.0);
        col += vec3(0.24, 0.28, 0.46) * band * smoothstep(0.35, 0.95, neb) * smoothstep(0.05, 0.6, y) * 0.5;

        // 구름 — 긴 층운 + 얇은 권운, 해를 향해 물드는 빛
        vec2 cuv = dir.xz / max(y, 0.10) * 0.42 + vec2(uTime * 0.0045, uTime * 0.0015);
        float cl = fbm5(cuv * 1.05 + vec2(0.0, uTime * 0.002));
        cl = smoothstep(0.52, 0.9, cl) * smoothstep(0.012, 0.16, y) * smoothstep(0.95, 0.3, y);
        vec3 cloudCol = mix(uCloud, uSunColor, pow(sd, 4.0) * 0.8);
        cloudCol = mix(cloudCol, vec3(0.42, 0.48, 0.66), smoothstep(0.35, 0.9, y) * 0.7);
        col = mix(col, cloudCol, cl * 0.5);
        // 구름 아랫면 그림자
        vec2 cuv2 = cuv * 1.9 + 13.0;
        float cl2 = smoothstep(0.62, 0.98, fbm5(cuv2));
        col = mix(col, cloudCol * vec3(0.62, 0.66, 0.8), cl2 * 0.2 * smoothstep(0.05, 0.35, y));
        // 지평선에 늘어진 얇은 띠구름
        float lowBand = smoothstep(0.06, 0.0, abs(y - 0.055)) * smoothstep(0.45, 0.85, fbm5(cuv * 2.4 + 3.0));
        col = mix(col, mix(uSunColor, uCloud, 0.4), lowBand * 0.32);

        col = mix(col, uGround, smoothstep(0.0, -0.12, y));
        // 하단 지평선은 안개색으로
        col = mix(col, uHaze * 0.9, smoothstep(0.02, -0.02, y) * 0.8);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1200, 64, 32), mat);
  sky.frustumCulled = false;
  sky.renderOrder = -20;
  scene.add(sky);

  /* 원경 산맥 — 수묵 화법 4겹 + 산허리 운해 띠
     겹겹의 능선이 겹칠수록 짙어지고, 산 아래는 안개로 풀린다. */
  const rings = [];
  const layers = [
    { R: 1180, base: -60, h: 300, low: 0x93a1b3, high: 0x7c8b9f, seed: 1.7, rough: 0.6, alpha: 1 },
    { R: 980, base: -60, h: 262, low: 0x7d8c9f, high: 0x5f6d82, seed: 4.9, rough: 0.95, alpha: 1 },
    { R: 820, base: -60, h: 222, low: 0x637182, high: 0x465264, seed: 9.3, rough: 1.3, alpha: 1 },
    { R: 680, base: -60, h: 182, low: 0x4c5765, high: 0x333d4a, seed: 15.1, rough: 1.7, alpha: 1 },
  ];
  {
    // 네 겹을 한 지오메트리로 병합 (먼 겹부터 그려 겹침이 자연스럽게)
    const allPos = [], allCol = [], allIdx = [];
    let vOff = 0;
    for (const L of layers) {
      const seg = 384;
      const base = L.base;
      const lowC = new THREE.Color(L.low);
      const highC = new THREE.Color(L.high);
      const p1 = L.seed * 2.1, p2 = L.seed * 5.3, p3 = L.seed * 1.3, p4 = L.seed * 3.7;
      const ridgeAt = (a) => {
        const s1 = Math.sin(a * 2.0 + p1) * 0.20 + Math.sin(a * 3.7 + p2) * 0.13;
        const s2 = Math.sin(a * 6.1 + p3) * 0.085 + Math.sin(a * 9.7 + p4) * 0.05;
        const n = fbm(Math.cos(a) * 2.6 + L.seed, Math.sin(a) * 2.6 - L.seed, 3) * 0.2;
        const s3 = Math.pow(Math.abs(Math.sin(a * 4.3 + p2 * 0.7)), 9) * 0.30 * L.rough;
        const s4 = Math.pow(Math.abs(Math.sin(a * 7.9 + p1 * 1.7)), 13) * 0.22 * L.rough;
        return Math.max(0.06, 0.44 + s1 + s2 + n + s3 + s4);
      };
      for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        const y = L.h * ridgeAt(a);
        const x = Math.cos(a) * L.R, z = Math.sin(a) * L.R;
        allPos.push(x, base, z, x, y, z);
        const r = ridgeAt(a) / 0.9;
        const cLow = lowC.clone().lerp(new THREE.Color(0xd8cfbe), 0.5);
        const cHigh = highC.clone().multiplyScalar(0.94 + Math.min(0.2, r * 0.16));
        allCol.push(cLow.r, cLow.g, cLow.b, cHigh.r, cHigh.g, cHigh.b);
      }
      for (let i = 0; i < seg; i++) {
        const a = vOff + i * 2, b = a + 1, c = a + 2, d = a + 3;
        allIdx.push(a, c, b, b, c, d);
      }
      vOff += (seg + 1) * 2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(allPos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(allCol, 3));
    geo.setIndex(allIdx);
    const m = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide, depthWrite: false });
    const mesh = new THREE.Mesh(geo, m);
    mesh.renderOrder = -16;
    mesh.frustumCulled = false;
    scene.add(mesh);
    rings.push(mesh);
  }

  /* 산허리 운해 — 능선 사이로 흐르는 안개 띠 (겹마다 다른 고도) */
  const mistBands = [];
  for (const m of [
    { R: 700, y: 44, h: 74, col: 0xd9d3c6, a: 0.5, sp: 0.006 },
    { R: 860, y: 62, h: 96, col: 0xcfcac0, a: 0.42, sp: -0.004 },
    { R: 1030, y: 84, h: 120, col: 0xc7c6c2, a: 0.34, sp: 0.003 },
  ]) {
    const geo = new THREE.CylinderGeometry(m.R, m.R, m.h, 128, 1, true);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
      uniforms: {
        uColor: { value: new THREE.Color(m.col) }, uTime: U.time, uAlpha: { value: m.a },
        uSpeed: { value: m.sp }, uSun: { value: new THREE.Color(0xffc48c) },
      },
      vertexShader: `varying vec2 vUv; varying vec3 vP; void main(){ vUv = uv; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform vec3 uColor; uniform vec3 uSun; uniform float uTime, uAlpha, uSpeed; varying vec2 vUv; varying vec3 vP;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
        float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
        float fbm(vec2 p){ float v=0.0,a=0.5; for(int i=0;i<4;i++){v+=a*noise(p);p*=2.03;a*=0.5;} return v; }
        void main(){
          float a = vUv.y;
          float shape = smoothstep(0.0, 0.28, a) * smoothstep(1.0, 0.55, a);
          float n = fbm(vec2(vUv.x * 22.0 + uTime * uSpeed, a * 4.0 + uTime * uSpeed * 0.5));
          float n2 = fbm(vec2(vUv.x * 58.0 - uTime * uSpeed * 1.7, a * 9.0));
          float dens = smoothstep(0.34, 0.86, n * 0.72 + n2 * 0.42);
          vec3 col = mix(uColor, uSun, smoothstep(0.2, 1.0, n) * 0.22);
          gl_FragColor = vec4(col, shape * dens * uAlpha);
        }`,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = m.y;
    mesh.renderOrder = -14;
    mesh.frustumCulled = false;
    scene.add(mesh);
    mistBands.push(mesh);
  }

  /* 지평선 안개 띠 — 대기 산란 (낮게 깔린 먼지빛) */
  {
    const geo = new THREE.CylinderGeometry(560, 560, 150, 96, 1, true);
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.BackSide, fog: false,
      uniforms: { uColor: { value: new THREE.Color(0xf0bf92) }, uTime: U.time },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform vec3 uColor; uniform float uTime; varying vec2 vUv;
        void main(){
          float a = smoothstep(0.30, 0.0, vUv.y) * smoothstep(0.0, 0.06, vUv.y);
          gl_FragColor = vec4(uColor, a * 0.38);
        }`,
    });
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.y = 18;
    mesh.renderOrder = -12;
    mesh.frustumCulled = false;
    scene.add(mesh);
  }

  /* 조명 — 그림자 태양 1 + 반구광 + 카메라 보조광 */
  const sun = new THREE.DirectionalLight(0xffd7b0, 3.5);
  sun.position.copy(SUN_DIR).multiplyScalar(170);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 460;
  const S = 22;
  sun.shadow.camera.left = -S; sun.shadow.camera.right = S;
  sun.shadow.camera.top = S; sun.shadow.camera.bottom = -S;
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.05;
  sun.shadow.radius = 2.4;
  scene.add(sun);
  scene.add(sun.target);

  const hemi = new THREE.HemisphereLight(0x9cbbdf, 0x5d5142, 1.02);
  scene.add(hemi);

  const ambient = new THREE.AmbientLight(0x7b8fac, 0.36);
  scene.add(ambient);

  const fill = new THREE.DirectionalLight(0x9fb6d6, 0.52);
  fill.position.set(0.5, 0.4, 0.8).multiplyScalar(100);
  scene.add(fill);
  scene.add(fill.target);

  // 달빛 — 달 쪽에서 오는 차가운 윤곽광 (캐릭터·적 실루엣을 살린다)
  const moon = new THREE.DirectionalLight(0xa8c4f0, 0.5);
  moon.position.copy(uniforms.uMoonDir.value).multiplyScalar(150);
  scene.add(moon);
  scene.add(moon.target);

  return { sky, sun, hemi, fill, ambient, moon, uniforms, rings, mistBands };
}

/* ── 지형 메쉬 ──────────────────────────────────────── */
function buildTerrain(scene) {
  const seg = 208;
  const step = WORLD_SIZE / seg;
  const n = seg + 1;

  const H = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    const z = -HALF + j * step;
    for (let i = 0; i < n; i++) H[j * n + i] = heightAt(-HALF + i * step, z);
  }

  const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const normals = new Float32Array(pos.count * 3);
  const tangents = new Float32Array(pos.count * 3);
  const splat = new Float32Array(pos.count * 4);

  for (let j = 0; j < n; j++) {
    const z = -HALF + j * step;
    for (let i = 0; i < n; i++) {
      const idx = j * n + i;
      const x = -HALF + i * step;
      const h = H[idx];
      pos.setY(idx, h);

      const hL = H[j * n + Math.max(0, i - 1)];
      const hR = H[j * n + Math.min(n - 1, i + 1)];
      const hD = H[Math.max(0, j - 1) * n + i];
      const hU = H[Math.min(n - 1, j + 1) * n + i];
      let nx = hL - hR, ny = 2 * step, nz = hD - hU;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      normals[idx * 3] = nx; normals[idx * 3 + 1] = ny; normals[idx * 3 + 2] = nz;
      // 탄젠트 (X축을 법선 평면에 투영)
      let tx = 1 - nx * nx, ty = -nx * ny, tz = -nx * nz;
      const tl = Math.hypot(tx, ty, tz) || 1;
      tangents[idx * 3] = tx / tl; tangents[idx * 3 + 1] = ty / tl; tangents[idx * 3 + 2] = tz / tl;
      const slope = 1 - ny;

      const pd = pathDist(x, z);
      const pondD = Math.hypot(x - POND.x, z - POND.z);
      const templeD = Math.hypot(x, z);
      const altarD = Math.hypot(x - ALTAR.x, z - ALTAR.z);
      const bambooD = Math.hypot(x - BAMBOO.x, z - BAMBOO.z);
      const biome = fbm(x * 0.011 + 20, z * 0.011, 3);

      // 가중치: grass / forest(낙엽) / trail(흙길) / cliff(바위)
      let wGrass = 1.05 + biome * 0.3;
      let wForest = smoothstep(30, 78, bambooD) * -1 + 1; // 대나무숲 근처 ↑
      wForest = clamp(1 - smoothstep(34, 92, bambooD), 0, 1) * 0.85 + clamp(biome + 0.35, 0, 1) * 0.35;
      let wTrail = 1 - smoothstep(2.0, 5.4 + biome * 2.2, pd);
      let wCliff = smoothstep(0.18, 0.55, slope) * 1.25 + smoothstep(20, 40, h) * 0.55;
      if (pondD < 34) {
        const shore = 1 - smoothstep(8, 32, pondD);
        wCliff += shore * 0.28;
        wForest += shore * 0.3;
      }
      if (templeD < 40) wTrail += (1 - smoothstep(18, 40, templeD)) * 0.3;
      if (altarD < 60) {
        wCliff += (1 - smoothstep(16, 60, altarD)) * 0.5;
        wTrail += (1 - smoothstep(14, 34, altarD)) * 0.35;
      }
      wForest *= 0.85;
      wGrass = Math.max(wGrass, 0.08);
      const sum = wGrass + wForest + wTrail + wCliff || 1;
      splat[idx * 4] = wGrass / sum;
      splat[idx * 4 + 1] = wForest / sum;
      splat[idx * 4 + 2] = wTrail / sum;
      splat[idx * 4 + 3] = wCliff / sum;
    }
  }
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('aTangent', new THREE.BufferAttribute(tangents, 3));
  geo.setAttribute('aSplat', new THREE.BufferAttribute(splat, 4));
  geo.attributes.position.needsUpdate = true;

  const mesh = new THREE.Mesh(geo, MAT.terrain);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  scene.add(mesh);
  return mesh;
}

/* 원형으로 깔린 석판 한 줄 */
function stoneRing(group, { cx = 0, cz = 0, r = 18, count = 28, y = 0, w, d = 2.2, h = 0.22, mat, jitter = 0.02 }) {
  const arc = (Math.PI * 2 * r) / count;
  const ww = w ?? arc * 1.1;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const px = cx + Math.cos(a) * r;
    const pz = cz + Math.sin(a) * r;
    const b = box(ww, h, d, mat, px, y + (Math.random() - 0.5) * jitter, pz, -a + Math.PI / 2);
    group.add(b);
  }
}

/* ── 사원 ───────────────────────────────────────────── */
function plaqueTexture(text) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 160;
  const g = c.getContext('2d');
  g.fillStyle = '#1b1410'; g.fillRect(0, 0, 512, 160);
  const grad = g.createLinearGradient(0, 0, 0, 160);
  grad.addColorStop(0, 'rgba(90,70,40,0.5)');
  grad.addColorStop(1, 'rgba(20,14,10,0.2)');
  g.fillStyle = grad; g.fillRect(0, 0, 512, 160);
  g.strokeStyle = '#c9a24a'; g.lineWidth = 8;
  g.strokeRect(10, 10, 492, 140);
  g.fillStyle = '#e8c877';
  g.font = '700 84px "Batang","바탕",serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 256, 88);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/* ── 처마 밑 — 서까래 · 도리 · 등불 반사광 ───────────────────────── */
function buildEaves(group, surf, roofY, opt = {}) {
  const per = opt.rafters ?? 24;
  const drop = opt.drop ?? 0.26;
  const sides = opt.sides ?? 4;
  const lamps = opt.lights ?? false;

  const soffit = new THREE.Mesh(curvedRoofSoffit(surf, drop), MAT.roofUnder);
  soffit.position.y = roofY;
  soffit.receiveShadow = true;
  group.add(soffit);

  // 처마 밑으로 번지는 따뜻한 등불 빛 (나무 결 위 가산 발광)
  const glow = new THREE.Mesh(curvedRoofSoffit(surf, drop + 0.06), MAT.soffitWarm);
  glow.position.y = roofY;
  glow.userData.noMerge = true;
  glow.renderOrder = 1;
  group.add(glow);

  const defs = [{ fn: (t) => [t, 1], n: per }, { fn: (t) => [t, -1], n: per }];
  if (sides >= 4) {
    defs.push({ fn: (t) => [1, t], n: Math.round(per * 0.7) }, { fn: (t) => [-1, t], n: Math.round(per * 0.7) });
  }

  for (const d of defs) {
    for (let i = 0; i < d.n; i++) {
      const t = -0.97 + (1.94 * i) / (d.n - 1);
      const [u, v] = d.fn(t);
      const [ex, ey, ez] = surf.P(u * 0.985, v * 0.985);
      const [ix, iy, iz] = surf.P(u * 0.38, v * 0.38);
      const a = new THREE.Vector3(ex, ey + roofY - drop * 0.92, ez);
      const b = new THREE.Vector3(ix, iy + roofY - drop * 0.18, iz);
      const len = a.distanceTo(b);
      if (len < 0.22) continue;
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.115, len), MAT.rafter);
      beam.position.copy(a).lerp(b, 0.5);
      beam.lookAt(a);
      group.add(beam);
      // 서까래 끝 — 단청 문양 마구리
      const cap = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.15), MAT.rafterEnd);
      cap.position.copy(a).lerp(b, 0.015);
      const outward = a.clone().sub(b).normalize();
      cap.lookAt(a.clone().add(outward));
      group.add(cap);
    }
  }

  // 도리 — 처마 안쪽 두 줄의 가로재
  const loopAt = (f, seg = 30) => {
    const pts = [];
    for (let k = 0; k < seg; k++) {
      const u = -f + (2 * f * k) / seg;
      const [x, y, z] = surf.P(u, f);
      pts.push(new THREE.Vector3(x, y + roofY - drop * 0.45, z));
    }
    for (let k = 0; k < seg; k++) {
      const v = -f + (2 * f * k) / seg;
      const [x, y, z] = surf.P(f, v);
      pts.push(new THREE.Vector3(x, y + roofY - drop * 0.45, z));
    }
    for (let k = seg; k > 0; k--) {
      const u = -f + (2 * f * k) / seg;
      const [x, y, z] = surf.P(u, -f);
      pts.push(new THREE.Vector3(x, y + roofY - drop * 0.45, z));
    }
    for (let k = seg; k > 0; k--) {
      const v = -f + (2 * f * k) / seg;
      const [x, y, z] = surf.P(-f, v);
      pts.push(new THREE.Vector3(x, y + roofY - drop * 0.45, z));
    }
    return pts;
  };
  for (const [f, r] of [[0.9, 0.075], [0.66, 0.06]]) {
    const pts = loopAt(f);
    group.add(tube([...pts, pts[0]], r, MAT.woodDark, 5, 150));
  }

  // 공포 — 기둥머리 위 반복 목조 장식
  {
    const pts = loopAt(0.5, 18);
    for (let i = 0; i < pts.length; i += 2) {
      const p = pts[i];
      group.add(box(0.26, 0.12, 0.26, MAT.woodDark, p.x, p.y - 0.12, p.z));
      group.add(box(0.4, 0.1, 0.4, MAT.dancheong, p.x, p.y - 0.24, p.z));
    }
  }

  if (lamps) {
    for (const [lx, lz] of (opt.lampPos || [[0, 0]])) {
      const pl = new THREE.PointLight(0xffa860, 9, 15, 1.9);
      pl.position.set(lx, roofY - 0.55, lz);
      group.add(pl);
      POINT_LIGHTS.push(pl);
    }
  }
}

/* ── 다층 석탑 원형 — 기단 · 탑신 · 옥개 · 상륜 ─────────── */
function buildPagodaProto(tiers = 3) {
  const P = new THREE.Group();
  const add = (m, w, h, d, x, y, z, ry = 0) => P.add(box(w, h, d, m, x, y, z, ry));

  // 기단 — 3단
  add(MAT.stoneDark, 3.5, 0.34, 3.5, 0, 0.17, 0);
  add(MAT.stoneWarm, 3.05, 0.3, 3.05, 0, 0.47, 0);
  add(MAT.stone, 2.66, 0.26, 2.66, 0, 0.74, 0);
  // 연화 대석
  const lotus = new THREE.Mesh(new THREE.CylinderGeometry(1.02, 1.16, 0.26, 18), MAT.stoneWarm);
  lotus.position.y = 1.0;
  P.add(lotus);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const petal = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), MAT.stoneWarm);
    petal.scale.set(1, 0.42, 0.68);
    petal.position.set(Math.cos(a) * 0.98, 1.0, Math.sin(a) * 0.98);
    petal.rotation.y = -a;
    P.add(petal);
  }

  let y = 1.13;
  for (let t = 0; t < tiers; t++) {
    const w = 1.44 - t * 0.2;
    const h = 1.02 - t * 0.1;
    const bw = w * 0.94;
    add(MAT.stoneWarm, bw, h, bw, 0, y + h / 2, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      add(MAT.stone, 0.13, h * 0.92, 0.13, sx * (bw / 2 - 0.02), y + h / 2, sz * (bw / 2 - 0.02));
    }
    // 창호 홈 — 앞뒷면
    add(MAT.stoneDark, bw * 0.46, h * 0.52, 0.05, 0, y + h * 0.5, bw / 2 + 0.005);
    add(MAT.stoneDark, bw * 0.46, h * 0.52, 0.05, 0, y + h * 0.5, -bw / 2 - 0.005);

    const rs = curvedRoofSurface({ W: w * 1.55, D: w * 1.55, H: 0.44, lift: 0.3, ridge: 0.12, segU: 26, segV: 12, shrink: 0.5 });
    const rm = new THREE.Mesh(rs.geo, MAT.roof);
    rm.position.y = y + h;
    rm.castShadow = true; rm.receiveShadow = true;
    P.add(rm);
    const sf = new THREE.Mesh(curvedRoofSoffit(rs, 0.09), MAT.roofUnder);
    sf.position.y = y + h;
    P.add(sf);
    const eave = rs.eave.map((p) => p.clone().setY(p.y + y + h - 0.035));
    P.add(tube([...eave, eave[0]], 0.034, MAT.roofRidge, 4, 72));
    // 모서리 풍탁
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const bell = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.14, 5), MAT.bronze);
      bell.position.set(sx * w * 0.72, y + h + 0.1, sz * w * 0.72);
      P.add(bell);
    }
    y += h + 0.42;
  }

  // 상륜부 — 노반 · 복발 · 보륜 · 보주
  add(MAT.bronze, 0.52, 0.1, 0.52, 0, y + 0.05, 0);
  add(MAT.bronze, 0.34, 0.16, 0.34, 0, y + 0.18, 0);
  P.add(cyl(0.05, 0.065, 0.72, 8, MAT.bronze, 0, y + 0.6, 0));
  for (let k = 0; k < 4; k++) {
    const r = 0.18 - k * 0.03;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.026, 5, 14), MAT.bronze);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = y + 0.34 + k * 0.13;
    P.add(ring);
  }
  const jewel = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 10), MAT.gold);
  jewel.position.y = y + 0.9;
  jewel.scale.set(1, 1.25, 1);
  P.add(jewel);

  mergeGroup(P, { castShadow: true, receiveShadow: true });
  return P;
}

/* ── 석등 원형 ─────────────────────────────────────── */
function buildLanternProto() {
  const P = new THREE.Group();
  P.add(cyl(0.72, 0.86, 0.3, 8, MAT.stoneDark, 0, 0.15, 0));
  P.add(cyl(0.62, 0.7, 0.16, 8, MAT.stone, 0, 0.38, 0));
  P.add(cyl(0.24, 0.3, 1.45, 8, MAT.stoneWarm, 0, 1.16, 0));
  for (let k = 0; k < 3; k++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.022, 5, 10), MAT.stone);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.8 + k * 0.42;
    P.add(ring);
  }
  P.add(cyl(0.58, 0.42, 0.2, 8, MAT.stone, 0, 1.98, 0));
  // 화사 — 발광 심지
  P.add(cyl(0.4, 0.4, 0.14, 8, MAT.lanternGlow, 0, 2.12, 0));
  for (const [dx, dz, w, d] of [[0.36, 0, 0.05, 0.62], [-0.36, 0, 0.05, 0.62], [0, 0.36, 0.62, 0.05], [0, -0.36, 0.62, 0.05]]) {
    P.add(box(w, 0.62, d, MAT.stoneDark, dx, 2.44, dz));
  }
  P.add(box(0.9, 0.1, 0.9, MAT.stone, 0, 2.78, 0));
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.82, 0.62, 4), MAT.stoneDark);
  cap.position.y = 3.14;
  cap.rotation.y = Math.PI / 4;
  cap.castShadow = true;
  P.add(cap);
  P.add(cyl(0.09, 0.05, 0.22, 6, MAT.bronze, 0, 3.5, 0));
  const bead = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), MAT.bronze);
  bead.position.y = 3.64;
  P.add(bead);
  mergeGroup(P, { castShadow: true, receiveShadow: true });
  return P;
}

/* ── 석계단 난간 — 동자기둥 · 돌난대 · 연화 머리 ───────── */
function buildStairRail(g, { x, y0, y1, z0, z1, n = 4 }) {
  const posts = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const z = lerp(z0, z1, t);
    const y = lerp(y0, y1, t);
    g.add(box(0.3, 0.78, 0.3, MAT.stoneWarm, x, y + 0.39, z));
    g.add(box(0.36, 0.1, 0.36, MAT.stone, x, y + 0.82, z));
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), MAT.stoneWarm);
    head.position.set(x, y + 0.94, z);
    g.add(head);
    posts.push(new THREE.Vector3(x, y + 0.78, z));
  }
  g.add(tube(posts, 0.075, MAT.stone, 6, 18));
  // 아래 대들보
  g.add(tube(posts.map((p) => p.clone().setY(p.y - 0.42)), 0.055, MAT.stoneDark, 5, 18));
  // 끝의 소맷돌
  const end = posts[posts.length - 1];
  const curl = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), MAT.stone);
  curl.position.copy(end).setY(end.y + 0.16);
  curl.scale.set(1, 0.8, 1);
  g.add(curl);
}

/* ── 청동 향로 + 연기 ─────────────────────────────── */
function buildIncenseBurner(g, x, y, z) {
  const B = new THREE.Group();
  B.position.set(x, y, z);
  // 다리 3개
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 0.55, 6), MAT.bronze);
    leg.position.set(Math.cos(a) * 0.34, 0.27, Math.sin(a) * 0.34);
    leg.rotation.set(Math.sin(a) * 0.22, 0, -Math.cos(a) * 0.22);
    B.add(leg);
    const paw = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), MAT.bronze);
    paw.position.set(Math.cos(a) * 0.4, 0.06, Math.sin(a) * 0.4);
    paw.scale.set(1, 0.6, 1.2);
    B.add(paw);
  }
  // 몸체 — 둥근 향로
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.52, 18, 14), MAT.bronze);
  body.position.y = 0.82;
  body.scale.set(1, 0.85, 1);
  body.castShadow = true;
  B.add(body);
  B.add(cyl(0.56, 0.5, 0.1, 18, MAT.bronze, 0, 1.24, 0));
  // 손잡이 2개
  for (const sx of [-1, 1]) {
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.03, 5, 10, Math.PI * 1.2), MAT.bronze);
    handle.position.set(sx * 0.5, 1.2, 0);
    handle.rotation.set(Math.PI / 2, 0, sx * 0.5);
    B.add(handle);
  }
  // 뚜껑 + 연기 구멍
  const lid = new THREE.Mesh(new THREE.ConeGeometry(0.52, 0.42, 16), MAT.bronze);
  lid.position.y = 1.48;
  lid.castShadow = true;
  B.add(lid);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const hole = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 0.02), MAT.runeGlow);
    hole.position.set(Math.cos(a) * 0.2, 1.45, Math.sin(a) * 0.2);
    hole.lookAt(new THREE.Vector3(Math.cos(a) * 2, 1.6, Math.sin(a) * 2));
    B.add(hole);
  }
  B.add(cyl(0.07, 0.09, 0.2, 8, MAT.gold, 0, 1.74, 0));
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), MAT.gold);
  knob.position.y = 1.88;
  B.add(knob);
  g.add(B);
  return new THREE.Vector3(x, y + 1.66, z);
}

/* 펄럭이는 천 — 기·번 (정점 파동, 교체 가능한 셰이더) */
function flutterMaterial(color, key, height = 2.2, amp = 0.22, freq = 2.4) {
  const mat = new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: 0.9, metalness: 0.0 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = U.time;
    shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        float hang = clamp(-transformed.y / ${height.toFixed(2)}, 0.0, 1.0);
        float k = 0.32 + 0.68 * hang;
        float w1 = sin(uTime * ${freq.toFixed(2)} - transformed.y * 2.7 + transformed.x * 1.6);
        float w2 = cos(uTime * ${(freq * 0.71).toFixed(2)} + transformed.x * 3.1);
        float w3 = sin(uTime * ${(freq * 1.9).toFixed(2)} + transformed.y * 5.1);
        transformed.z += (w1 * 0.72 + w2 * 0.28 + w3 * 0.18) * ${amp.toFixed(3)} * k;
        transformed.x -= hang * hang * 0.04;
      }`);
  };
  mat.customProgramCacheKey = () => `flutter_${key}_${amp}_${freq}`;
  return mat;
}

function buildTemple(scene) {
  const g = new THREE.Group();
  const dyn = new THREE.Group();
  const baseY = PLATEAU_Y;
  const F = TEMPLE_FLOOR;

  /* ── 3단 석조 대지 — 다단 석축 · 이끼 · 조경 ───────────── */
  g.add(cyl(21.7, 23.4, 7.4, 88, MAT.stoneMoss, 0, F - 3.7 - 0.7, 0));
  g.add(cyl(21.9, 22.3, 0.42, 88, MAT.stoneDark, 0, F - 0.7, 0));
  g.add(cyl(19.6, 20.4, 0.42, 88, MAT.stoneWarm, 0, F - 0.28, 0));
  g.add(cyl(18.9, 19.4, 0.3, 88, MAT.stoneDark, 0, F - 0.22, 0));
  // 석축 코스 — 0.72m 마다 가로 줄눈, 코스마다 어긋난 세로 이음
  {
    const COURSES = 9;
    for (let c = 0; c < COURSES; c++) {
      const yy = F - 6.95 + c * 0.74;
      const r = 21.78 + (COURSES - c) * 0.012;
      g.add(cyl(r + 0.05, r + 0.08, 0.085, 88, MAT.stoneDark, 0, yy, 0));
      const n = 30 + (c % 3) * 4;
      for (let i = 0; i < n; i++) {
        const a = ((i + (c % 2) * 0.5) / n) * Math.PI * 2;
        g.add(box(0.14, 0.6, 0.09, MAT.stoneDark, Math.cos(a) * (r + 0.02), yy + 0.36, Math.sin(a) * (r + 0.02), -a + Math.PI / 2));
      }
    }
    // 큰 버팀 기둥 (buttress) — 20° 간격으로 벽면을 분절
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + 0.06;
      const x = Math.cos(a) * 22.05, z = Math.sin(a) * 22.05;
      g.add(box(1.0, 6.1, 0.5, MAT.stoneWarm, x, F - 3.6, z, -a + Math.PI / 2));
      g.add(box(1.22, 0.24, 0.66, MAT.stoneDark, x, F - 0.72, z, -a + Math.PI / 2));
      g.add(box(1.3, 0.3, 0.72, MAT.stoneDark, x, F - 6.55, z, -a + Math.PI / 2));
      // 기둥 면의 세로 홈
      g.add(box(0.1, 5.6, 0.56, MAT.stoneDark, x, F - 3.6, z, -a + Math.PI / 2));
    }
    // 이끼 덩어리 · 풀포기 · 바위 — 아래로 갈수록 짙게
    const rnd2 = mulberry32(77123);
    for (let i = 0; i < 120; i++) {
      const a = rnd2() * Math.PI * 2;
      const hFac = Math.pow(rnd2(), 1.7);
      const yy = F - 6.6 + hFac * 5.2;
      const r = 21.72 + rnd2() * 0.12;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (rnd2() > 0.55) {
        const moss = new THREE.Mesh(new THREE.SphereGeometry(0.35 + rnd2() * 0.6, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.5), rnd2() > 0.5 ? MAT.moss : MAT.mossDark);
        moss.scale.set(1, 0.28 + rnd2() * 0.25, 1);
        moss.position.set(x, yy, z);
        moss.rotation.y = rnd2() * 6.28;
        g.add(moss);
      } else {
        const rock = new THREE.Mesh(displaceGeometry(new THREE.IcosahedronGeometry(0.4 + rnd2() * 0.5, 0), 0.3, 2.1, i), MAT.rock);
        rock.position.set(x, yy, z);
        rock.scale.y = 0.7;
        g.add(rock);
      }
    }
    // 기단 밑 조경 — 낮은 관목과 잡초
    for (let i = 0; i < 46; i++) {
      const a = rnd2() * Math.PI * 2;
      const r = 23.6 + rnd2() * 2.6;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const y = heightAt(x, z);
      const bush = new THREE.Mesh(new THREE.SphereGeometry(0.32 + rnd2() * 0.45, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.5), rnd2() > 0.4 ? MAT.moss : MAT.mossDark);
      bush.scale.set(1.15, 0.36 + rnd2() * 0.22, 1.15);
      bush.position.set(x, y - 0.1, z);
      bush.rotation.y = rnd2() * 6.28;
      g.add(bush);
    }
  }
  stoneRing(g, { r: 21.0, count: 44, y: F - 0.03, d: 1.9, h: 0.18, mat: MAT.paving });
  stoneRing(g, { r: 19.2, count: 40, y: F - 0.03, d: 2.0, h: 0.2, mat: MAT.pavingBig });
  stoneRing(g, { r: 17.2, count: 32, y: F - 0.02, d: 2.4, h: 0.2, mat: MAT.pavingBig });
  stoneRing(g, { r: 15.0, count: 28, y: F - 0.01, d: 2.2, h: 0.2, mat: MAT.pavingBig });
  stoneRing(g, { r: 12.9, count: 24, y: F - 0.005, d: 2.2, h: 0.2, mat: MAT.pavingBig });
  stoneRing(g, { r: 11.0, count: 20, y: F, d: 2.2, h: 0.2, mat: MAT.pavingBig });
  // 바깥 테두리 — 낮은 돌담 · 갑석
  {
    const n = 60;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const gap = Math.abs(((a - Math.PI / 2 + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      if (gap < 0.30) continue;
      const px = Math.cos(a) * 21.55, pz = Math.sin(a) * 21.55;
      g.add(box(2.3, 0.44, 0.65, MAT.stoneWarm, px, F + 0.16, pz, -a + Math.PI / 2));
      g.add(box(2.5, 0.12, 0.8, MAT.stone, px, F + 0.44, pz, -a + Math.PI / 2));
    }
  }

  /* 연화문 바닥 장식 */
  {
    const mat = new THREE.MeshStandardMaterial({ color: 0x8d8778, roughness: 0.85 });
    const m = new THREE.Mesh(new THREE.RingGeometry(7.4, 7.9, 64), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.y = F + 0.012;
    m.receiveShadow = true;
    g.add(m);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const petal = new THREE.Mesh(new THREE.CircleGeometry(1.0, 12, 0, Math.PI), mat);
      petal.rotation.x = -Math.PI / 2;
      petal.rotation.z = a + Math.PI / 2;
      petal.position.set(Math.cos(a) * 9.0, F + 0.014, Math.sin(a) * 9.0);
      g.add(petal);
    }
  }

  /* 남쪽 계단 + 소맷돌 */
  for (let i = 0; i < 6; i++) {
    const w = 12.6 - i * 0.1;
    g.add(box(w, 0.34, 1.15, MAT.paving, 0, baseY + 0.04 + i * 0.19, 20.3 + i * 1.02));
  }
  for (const sx of [-1, 1]) {
    const cheek = new THREE.Mesh(new THREE.BoxGeometry(1.0, 2.3, 7.0), MAT.stoneWarm);
    cheek.position.set(sx * 6.9, baseY + 0.75, 23.6);
    cheek.rotation.x = -0.18;
    cheek.castShadow = true; cheek.receiveShadow = true;
    g.add(cheek);
    g.add(box(1.2, 0.42, 1.2, MAT.stone, sx * 6.9, baseY + 1.85, 26.8));
    const lotus = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), MAT.stoneWarm);
    lotus.position.set(sx * 6.9, baseY + 2.1, 26.8);
    g.add(lotus);
  }

  /* 난간 — 기둥 · 가로대 */
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2 + Math.PI / 28;
    const gap = Math.abs(((a - Math.PI / 2 + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
    if (gap < 0.42) continue;
    const x = Math.cos(a) * 18.3, z = Math.sin(a) * 18.3;
    g.add(box(0.3, 0.95, 0.3, MAT.stoneWarm, x, F + 0.48, z, -a));
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.19, 8, 6), MAT.stone);
    cap.position.set(x, F + 1.02, z);
    cap.castShadow = true;
    g.add(cap);
    const a2 = ((i + 0.5) / 28) * Math.PI * 2 + Math.PI / 28;
    const gap2 = Math.abs(((a2 - Math.PI / 2 + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
    if (gap2 > 0.42) {
      g.add(box(2.1, 0.13, 0.13, MAT.stone, Math.cos(a2) * 18.3, F + 0.82, Math.sin(a2) * 18.3, -a2));
    }
  }

  /* ── 본당 (앞이 트인 5칸) ───────────────────── */
  const hall = new THREE.Group();
  hall.position.set(0, F, -7.0);
  const HW = 8.0, HD = 4.2;
  const plinth = 0.9;

  hall.add(box(HW * 2 + 1.4, 0.44, HD * 2 + 1.4, MAT.stoneDark, 0, 0.22, 0));
  hall.add(box(HW * 2 + 0.8, 0.42, HD * 2 + 0.8, MAT.paving, 0, 0.62, 0));
  for (let i = 0; i < 3; i++) {
    hall.add(box(7.2, 0.3, 0.9, MAT.paving, 0, 0.15 + i * 0.3, HD + 1.5 - i * 0.42));
  }
  // 마루
  hall.add(box(HW * 2 - 0.4, 0.16, HD * 2 - 0.3, MAT.wood, 0, plinth + 0.02, 0));

  // 기둥 — 앞 6 · 뒤 6
  const colR = 0.32;
  const bay = (HW * 2) / 5;
  const colX = [];
  for (let i = -3; i <= 3; i++) colX.push(i * (HW / 3));
  for (const zz of [HD - 0.3, -HD + 0.3]) {
    for (const x of colX) {
      hall.add(cyl(colR * 0.9, colR, 4.5, 14, MAT.woodRed, x, plinth + 2.25, zz));
      hall.add(cyl(colR * 1.4, colR * 1.25, 0.2, 14, MAT.stoneWarm, x, plinth + 0.1, zz));
      hall.add(box(1.05, 0.24, 1.05, MAT.woodDark, x, plinth + 4.55, zz, Math.PI / 4));
    }
  }
  // 옆 기둥
  for (const xx of [HW - 0.3, -HW + 0.3]) {
    for (const zz of [1.4, -1.4]) {
      hall.add(cyl(colR * 0.9, colR, 4.5, 14, MAT.woodRed, xx, plinth + 2.25, zz));
      hall.add(cyl(colR * 1.4, colR * 1.25, 0.2, 14, MAT.stoneWarm, xx, plinth + 0.1, zz));
    }
  }

  // 벽 — 뒤 · 좌우 (앞은 트임)
  hall.add(box(HW * 2, 4.2, 0.24, MAT.woodDark, 0, plinth + 2.1, -HD + 0.1));
  for (const sx of [-1, 1]) {
    hall.add(box(0.24, 4.2, HD * 2 - 0.4, MAT.woodDark, sx * (HW - 0.1), plinth + 2.1, 0));
    // 옆면 창살
    for (const zz of [-1.8, 0.2, 2.0]) {
      hall.add(box(0.05, 1.5, 1.3, MAT.lattice, sx * (HW + 0.02), plinth + 2.5, zz));
    }
  }
  // 뒷벽 창살 + 금장
  for (let i = -1; i <= 1; i++) {
    hall.add(box(2.0, 3.1, 0.04, MAT.lattice, i * 2.6, plinth + 2.2, -HD + 0.23));
  }
  // 내부 — 어둠 + 불단 + 금빛 상
  {
    const altar = new THREE.Group();
    altar.position.set(0, plinth, -2.2);
    altar.add(box(3.4, 0.7, 1.5, MAT.woodDark, 0, 0.35, 0));
    altar.add(box(3.7, 0.12, 1.7, MAT.bronze, 0, 0.74, 0));
    const idol = new THREE.Mesh(new THREE.SphereGeometry(0.72, 18, 14), new THREE.MeshStandardMaterial({
      color: 0xb08a3a, roughness: 0.38, metalness: 0.85, emissive: 0x3a2508, emissiveIntensity: 0.4,
    }));
    idol.position.set(0, 1.5, 0);
    idol.scale.set(1, 1.15, 0.9);
    idol.castShadow = true;
    altar.add(idol);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.05, 6, 32), MAT.bronze);
    halo.position.set(0, 1.62, -0.25);
    altar.add(halo);
    for (const sx of [-1, 1]) {
      const candle = new THREE.Sprite(new THREE.SpriteMaterial({
        map: TEX.glow, color: 0xffb060, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      candle.position.set(sx * 1.3, 1.05, 0.5);
      candle.scale.setScalar(1.6);
      altar.add(candle);
    }
    const inner = new THREE.PointLight(0xffa860, 16, 14, 1.7);
    inner.position.set(0, 2.0, 0.4);
    altar.add(inner);
    POINT_LIGHTS.push(inner);
    hall.add(altar);
  }

  // 단청 띠 · 창방 · 금장
  const bandMesh = new THREE.Mesh(new THREE.BoxGeometry(HW * 2 + 0.55, 0.6, HD * 2 + 0.55), MAT.dancheong);
  bandMesh.position.set(0, plinth + 4.62, 0);
  bandMesh.castShadow = true;
  hall.add(bandMesh);
  hall.add(box(HW * 2 + 0.75, 0.14, HD * 2 + 0.75, MAT.bronze, 0, plinth + 4.98, 0));
  hall.add(box(HW * 2 + 0.75, 0.12, HD * 2 + 0.75, MAT.woodDark, 0, plinth + 4.3, 0));

  // 공포 — 기둥 위 반복 구조
  for (const zz of [HD - 0.3, -HD + 0.3]) {
    for (const x of colX) {
      hall.add(box(1.2, 0.2, 0.7, MAT.woodDark, x, plinth + 5.12, zz));
      hall.add(box(0.9, 0.18, 0.5, MAT.dancheong, x, plinth + 5.32, zz));
      hall.add(box(0.55, 0.16, 0.34, MAT.woodDark, x, plinth + 5.48, zz));
    }
  }
  for (const xx of [HW - 0.3, -HW + 0.3]) {
    for (const zz of [1.4, -1.4, 3.0, -3.0]) {
      hall.add(box(0.7, 0.2, 1.2, MAT.woodDark, xx, plinth + 5.12, zz));
      hall.add(box(0.5, 0.18, 0.9, MAT.dancheong, xx, plinth + 5.32, zz));
    }
  }

  // 현판
  {
    const plaque = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 0.94), new THREE.MeshStandardMaterial({
      map: plaqueTexture('無 名 堂'), roughness: 0.6, metalness: 0.1,
    }));
    plaque.position.set(0, plinth + 4.62, HD - 0.22 + 0.02);
    hall.add(plaque);
  }

  /* 곡면 기와지붕 */
  const roofY = plinth + 5.62;
  const surf = curvedRoofSurface({ W: HW + 1.5, D: HD + 3.0, H: 4.5, lift: 1.65, ridge: 0.3, segU: 56, segV: 32, shrink: 0.40 });
  const roof = new THREE.Mesh(surf.geo, MAT.roof);
  roof.position.y = roofY;
  roof.castShadow = true; roof.receiveShadow = true;
  hall.add(roof);
  buildEaves(hall, surf, roofY, {
    rafters: 24, drop: 0.26, sides: 4, lights: true,
    lampPos: [[0, HD + 1.2], [0, -HD - 1.2], [HW + 0.6, 0], [-HW - 0.6, 0]],
  });

  // 처마 테두리 · 용마루 · 내림마루
  const eavePts = surf.eave.map((p) => p.clone().setY(p.y + roofY - 0.1));
  hall.add(tube([...eavePts, eavePts[0]], 0.1, MAT.woodDark, 5, 170));
  const ridgePts = surf.ridgePts.map((p) => p.clone().setY(p.y + roofY + 0.16));
  hall.add(tube(ridgePts, 0.24, MAT.roofRidge, 7, 30));
  hall.add(box(0.55, 0.6, 0.55, MAT.bronze, 0, roofY + 4.72, 0));
  for (let k = 0; k < 2; k++) {
    const fish = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.7, 5), MAT.bronze);
    fish.position.set((k ? 1 : -1) * 0.75, roofY + 4.6, 0);
    fish.rotation.z = (k ? -1 : 1) * 0.9;
    hall.add(fish);
  }
  for (const pts of surf.corners) {
    const cp = pts.map((p) => p.clone().setY(p.y + roofY + 0.06));
    hall.add(tube(cp, 0.13, MAT.roofRidge, 6, 26));
    const tip = cp[cp.length - 1];
    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.52, 5), MAT.bronze);
    fin.position.copy(tip).add(new THREE.Vector3(0, 0.3, 0));
    fin.rotation.x = -0.45;
    fin.castShadow = true;
    hall.add(fin);
  }
  g.add(hall);

  /* ── 다층석탑 2기 (인스턴스) ─────────────────── */
  {
    const proto = buildPagodaProto(3);
    const spots = [[-12.4, 11.6, 1.0, 0.18], [12.4, 11.6, 1.0, -0.3]];
    const dummy = new THREE.Object3D();
    for (const m of [...proto.children]) {
      const im = new THREE.InstancedMesh(m.geometry, m.material, spots.length);
      im.castShadow = true;
      im.receiveShadow = true;
      spots.forEach(([x, z, s, ry], i) => {
        dummy.position.set(x, F, z);
        dummy.rotation.set(0, ry, 0);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
      });
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      g.add(im);
    }
  }

  /* ── 석등 (인스턴스) — 발광 화사 ─────────────────── */
  const lanternSpots = [[7.6, 20.0], [-7.6, 20.0], [14.6, 3.0], [-14.6, 3.0], [11.4, -12.4], [-11.4, -12.4]];
  {
    const proto = buildLanternProto();
    const dummy = new THREE.Object3D();
    for (const m of [...proto.children]) {
      const im = new THREE.InstancedMesh(m.geometry, m.material, lanternSpots.length);
      im.castShadow = true;
      im.receiveShadow = true;
      lanternSpots.forEach(([x, z], i) => {
        dummy.position.set(x, groundHeight(x, z), z);
        dummy.rotation.set(0, Math.atan2(-x, -z) + Math.PI, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
      });
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      g.add(im);
    }
  }
  let lanternGlow = null;
  {
    const pos = new Float32Array(lanternSpots.length * 3);
    lanternSpots.forEach(([x, z], i) => {
      pos[i * 3] = x;
      pos[i * 3 + 1] = groundHeight(x, z) + 2.44;
      pos[i * 3 + 2] = z;
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    lanternGlow = new THREE.Points(geo, new THREE.PointsMaterial({
      size: 1.45, map: TEX.glow, color: 0xffb46a, transparent: true, opacity: 0.8,
      depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
    }));
    lanternGlow.frustumCulled = false;
    dyn.add(lanternGlow);
  }
  const shrineLight = new THREE.PointLight(0xffa860, 30, 32, 1.9);
  shrineLight.position.set(0, F + 4.0, 0.5);
  g.add(shrineLight);
  POINT_LIGHTS.push(shrineLight);
  const gateLight = new THREE.PointLight(0xff9a4a, 18, 24, 2);
  gateLight.position.set(0, F + 3.0, 26);
  g.add(gateLight);
  POINT_LIGHTS.push(gateLight);

  /* ── 일주문 — 곡면 기둥 · 측면 보강 · 공포 · 처마 ───────── */
  {
    const gate = new THREE.Group();
    const gy = groundHeight(0, 31);
    gate.position.set(0, gy, 31);
    const COLX = 3.9;
    for (const sx of [-1, 1]) {
      const cx = sx * COLX;
      // 주춧돌 — 2단 돌기단
      gate.add(cyl(1.18, 1.32, 0.22, 16, MAT.stoneDark, cx, 0.11, 0));
      gate.add(cyl(0.98, 1.08, 0.26, 16, MAT.stoneWarm, cx, 0.34, 0));
      gate.add(cyl(0.86, 0.92, 0.16, 16, MAT.stone, cx, 0.55, 0));
      // 기둥 — 아래가 굵고 위로 가늘어지는 곡면 (entasis)
      {
        const prof = [
          [0.0, 0.6], [0.52, 0.6], [0.5, 0.9], [0.465, 1.6], [0.44, 2.6],
          [0.425, 3.6], [0.415, 4.5], [0.41, 5.6], [0.40, 6.0],
        ];
        const g2 = new THREE.LatheGeometry(prof.map((p) => new THREE.Vector2(p[0], p[1])), 20);
        g2.computeVertexNormals();
        const col = new THREE.Mesh(g2, MAT.woodRed);
        col.position.x = cx;
        col.castShadow = true; col.receiveShadow = true;
        gate.add(col);
      }
      // 기둥 받침 금장 띠 · 매듭
      for (const yy of [0.78, 2.55, 4.55]) {
        gate.add(cyl(0.5, 0.5, 0.09, 20, MAT.bronze, cx, yy, 0));
      }
      // 창방(가로보)이 기둥을 뚫고 나온 머리
      for (const zz of [-0.28, 0.28]) {
        gate.add(box(0.62, 0.4, 0.2, MAT.woodDark, cx, 4.72, zz));
      }
      // 기둥 위 대들보 — 지붕 폭 방향으로 지붕을 받치는 보
      gate.add(box(0.5, 0.46, 3.1, MAT.woodRed, cx, 6.0, 0));
      gate.add(box(0.44, 0.3, 2.7, MAT.woodDark, cx, 6.34, 0));
      for (const zz of [-1.35, 1.35]) {
        gate.add(box(0.6, 0.34, 0.42, MAT.bronze, cx, 6.0, zz));
      }
      // 공포 — 기둥머리 위 3단 포작 (측면에서도 보이게)
      for (let k = 0; k < 3; k++) {
        const w = 0.86 - k * 0.1;
        gate.add(box(w, 0.14, w * 0.62, k ? MAT.woodDark : MAT.woodRed, cx, 5.72 + k * 0.24, 0));
        gate.add(box(w * 0.72, 0.1, w * 0.42, MAT.dancheong, cx, 5.82 + k * 0.24, 0));
        // 좌우로 뻗는 살미
        for (const ax of [-1, 1]) {
          gate.add(box(0.2, 0.11, w * 0.5, MAT.woodDark, cx + ax * (w * 0.52), 5.74 + k * 0.24, 0));
        }
      }
    }
    // 창방 · 평방 — 기둥 사이를 가로지르는 보 (기둥 밖으로 0.5씩 내밀어 측면에서도 두께가 보인다)
    gate.add(box(9.6, 0.44, 0.54, MAT.woodRed, 0, 4.62, 0));
    gate.add(box(9.9, 0.16, 0.6, MAT.dancheong, 0, 4.86, 0));
    gate.add(box(9.7, 0.1, 0.62, MAT.bronze, 0, 4.44, 0));
    // 측면 보강 — 기둥에서 비스듬히 뻗는 버팀목 (앞뒤 양쪽)
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const brace = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.9, 0.22), MAT.woodRed);
        brace.position.set(sx * (COLX + 0.36), 3.72, sz * 0.28);
        brace.rotation.z = sx * -0.34;
        gate.add(brace);
        const brace2 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.2, 0.16), MAT.woodDark);
        brace2.position.set(sx * (COLX + 0.22), 4.16, sz * 0.42);
        brace2.rotation.z = sx * -0.6;
        gate.add(brace2);
      }
    }
    // 평방 위 소로 · 포벽
    gate.add(box(7.6, 0.34, 0.44, MAT.woodRed, 0, 5.42, 0));
    gate.add(box(7.9, 0.14, 0.5, MAT.dancheong, 0, 5.62, 0));
    // 현판
    gate.add(box(2.5, 1.0, 0.2, MAT.woodDark, 0, 5.12, 0.36));
    gate.add(box(2.16, 0.12, 0.24, MAT.gold, 0, 5.58, 0.38));
    {
      const plaque = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.72), new THREE.MeshStandardMaterial({
        map: plaqueTexture('無 名 門'), roughness: 0.55, metalness: 0.1,
      }));
      plaque.position.set(0, 5.12, 0.47);
      gate.add(plaque);
    }
    // 지붕
    const rs = curvedRoofSurface({ W: 5.3, D: 2.95, H: 1.45, lift: 0.8, ridge: 0.26, segU: 34, segV: 16, shrink: 0.5 });
    const rm = new THREE.Mesh(rs.geo, MAT.roof);
    rm.position.y = 6.02;
    rm.castShadow = true; rm.receiveShadow = true;
    gate.add(rm);
    buildEaves(gate, rs, 6.02, { rafters: 16, drop: 0.2, sides: 4 });
    const eave = rs.eave.map((p) => p.clone().setY(p.y + 5.94));
    gate.add(tube([...eave, eave[0]], 0.1, MAT.woodDark, 5, 130));
    gate.add(tube(rs.ridgePts.map((p) => p.clone().setY(p.y + 6.14)), 0.14, MAT.roofRidge, 6, 20));
    for (const pts of rs.corners) {
      const cp = pts.map((p) => p.clone().setY(p.y + 6.06));
      gate.add(tube(cp, 0.09, MAT.roofRidge, 5, 22));
      const tip = cp[cp.length - 1];
      const fin = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.36, 5), MAT.bronze);
      fin.position.copy(tip).add(new THREE.Vector3(0, 0.22, 0));
      fin.rotation.x = -0.4;
      gate.add(fin);
    }
    // 앞 계단 · 판석
    for (let i = 0; i < 3; i++) {
      gate.add(box(6.4, 0.16, 0.8, MAT.paving, 0, 0.08 + i * 0.13, 2.2 + i * 0.55));
    }
    // 문 위 등롱
    for (const sx of [-1, 1]) {
      const holder = new THREE.Group();
      holder.position.set(sx * 2.9, 5.55, 0);
      holder.add(cyl(0.012, 0.012, 0.5, 4, MAT.rope, 0, -0.25, 0));
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.19, 10, 8), MAT.lanternGlow);
      lamp.scale.set(1, 1.25, 1);
      lamp.position.y = -0.62;
      holder.add(lamp);
      gate.add(holder);
    }
    g.add(gate);
  }

  /* ── 석계단 난간 ─────────────────────────────── */
  for (const sx of [-1, 1]) {
    buildStairRail(g, { x: sx * 6.9, y0: baseY + 1.95, y1: baseY + 0.45, z0: 20.0, z1: 26.4, n: 4 });
  }

  /* ── 흔들리는 등롱 ───────────────────────────── */
  const hanging = [];
  const lanternPos = [
    [-5.2, F + 5.2, 2.6], [0, F + 5.4, 2.8], [5.2, F + 5.2, 2.6],
    [-5.2, F + 5.2, -11.0], [5.2, F + 5.2, -11.0],
  ];
  for (const [x, y, z] of lanternPos) {
    const holder = new THREE.Group();
    holder.position.set(x, y, z);
    holder.add(cyl(0.012, 0.012, 0.62, 4, MAT.rope, 0, -0.31, 0));
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), MAT.lanternGlow);
    body.scale.set(1, 1.3, 1);
    body.position.y = -0.8;
    holder.add(body);
    holder.add(cyl(0.13, 0.13, 0.09, 8, MAT.woodDark, 0, -0.52, 0));
    holder.add(cyl(0.09, 0.09, 0.09, 8, MAT.woodDark, 0, -1.12, 0));
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: TEX.glow, color: 0xffb060, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    glow.position.y = -0.8;
    glow.scale.setScalar(2.4);
    holder.add(glow);
    dyn.add(holder);
    hanging.push({ obj: holder, ph: Math.random() * 6.28 });
  }

  // 기(旗) — 펄럭이는 천
  const flags = [];
  for (const [x, z, ry] of [[-9.6, 15.0, 0.3], [9.6, 15.0, -0.3], [-16.4, -3.0, 1.2], [16.4, -3.0, -1.2]]) {
    const pole = new THREE.Group();
    const y = groundHeight(x, z);
    pole.position.set(x, y, z);
    pole.add(cyl(0.085, 0.1, 7.2, 8, MAT.woodDark, 0, 3.6, 0));
    pole.add(cyl(0.12, 0.12, 0.1, 8, MAT.bronze, 0, 0.1, 0));
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), MAT.bronze);
    finial.position.y = 7.3;
    pole.add(finial);
    const geo = new THREE.PlaneGeometry(1.4, 2.2, 12, 10);
    geo.translate(0.7, -1.1, 0);
    const flag = new THREE.Mesh(geo, flutterMaterial(0x9c2f28, 'flag', 2.2, 0.24, 2.6));
    flag.position.set(0.09, 6.75, 0);
    flag.rotation.y = ry;
    flag.castShadow = true;
    pole.add(flag);
    // 기폭 끝 술
    for (let i = 0; i < 3; i++) {
      pole.add(box(0.02, 0.22, 0.02, MAT.gold, 0.09 + Math.cos(ry) * 1.35, 4.45 - i * 0.06, -Math.sin(ry) * 1.35 + (i - 1) * 0.16));
    }
    flags.push({ mesh: flag });
    g.add(pole);
  }

  /* 긴 번(幡) — 사원 앞 양쪽에 늘어진 기
     시대 분위기를 위해 장생·구름 결의 금장 천 */
  for (const [x, z, ry, hgt] of [[-11.6, 8.2, 0.12, 4.6], [11.6, 8.2, -0.12, 4.6], [-13.2, -3.2, 1.5, 3.9], [13.2, -3.2, -1.5, 3.9]]) {
    const y = groundHeight(x, z);
    const pole = new THREE.Group();
    pole.position.set(x, y, z);
    pole.rotation.y = ry;
    pole.add(cyl(0.075, 0.09, 8.0, 8, MAT.woodDark, 0, 4.0, 0));
    pole.add(box(1.5, 0.08, 0.08, MAT.woodDark, 0.7, 7.75, 0));
    pole.add(cyl(0.1, 0.1, 0.08, 8, MAT.bronze, 0.7, 7.79, 0));
    const fGeo = new THREE.PlaneGeometry(0.86, hgt, 8, 20);
    fGeo.translate(0, -hgt / 2, 0);
    const cloth = new THREE.Mesh(fGeo, flutterMaterial(0x9b2a22, 'banner', hgt, 0.14, 1.7));
    cloth.position.set(0.72, 7.72, 0);
    cloth.castShadow = true;
    pole.add(cloth);
    // 금장 테두리 · 하단 보주
    pole.add(box(0.06, hgt * 0.98, 0.02, MAT.gold, 0.72 + 0.44, 7.72 - hgt / 2, 0));
    pole.add(box(0.06, hgt * 0.98, 0.02, MAT.gold, 0.72 - 0.44, 7.72 - hgt / 2, 0));
    const drop = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), MAT.gold);
    drop.position.set(0.72, 7.72 - hgt - 0.06, 0);
    pole.add(drop);
    g.add(pole);
  }

  /* 청동 향로 2기 — 연기 피어오름 */
  const smoke = [];
  {
    const emitters = [buildIncenseBurner(g, 5.9, F, 12.6), buildIncenseBurner(g, -5.9, F, 12.6)];
    const N = 30;
    const pos = new Float32Array(N * 2 * 3);
    const data = [];
    for (let e = 0; e < 2; e++) {
      for (let i = 0; i < N; i++) {
        data.push({
          e, ph: Math.random() * 6.28, sp: 0.35 + Math.random() * 0.5,
          off: (Math.random() - 0.5) * 0.16, lift: Math.random(), wob: 0.1 + Math.random() * 0.25,
        });
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const points = new THREE.Points(geo, new THREE.PointsMaterial({
      size: 1.15, map: TEX.smoke, color: 0xcfc8b8, transparent: true, opacity: 0.3,
      depthWrite: false, sizeAttenuation: true,
    }));
    points.frustumCulled = false;
    g.add(points);
    smoke.push({ points, data, emitters });
  }

  /* 화로 */
  for (const [x, z] of [[9.8, -14.4], [-9.8, -14.4]]) {
    const y = groundHeight(x, z);
    g.add(cyl(1.0, 0.8, 0.95, 14, MAT.stoneDark, x, y + 0.48, z));
    g.add(cyl(1.06, 1.0, 0.16, 14, MAT.bronze, x, y + 0.97, z));
    const flame = new THREE.Sprite(new THREE.SpriteMaterial({
      map: TEX.glow, color: 0xff8a3a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    flame.position.set(x, y + 1.5, z);
    flame.scale.setScalar(2.4);
    dyn.add(flame);
  }

  mergeGroup(g);
  // 그림자 캐스터 정리 — 기와·주요 목조만 남기고 소품은 제외 (드로우콜 절감)
  for (const m of g.children) {
    if (m.isMesh && m.material !== MAT.roof && m.material !== MAT.roofUnder) m.castShadow = false;
    if (m.isInstancedMesh) m.castShadow = false;
  }
  scene.add(g);
  scene.add(dyn);
  return { group: g, dyn, hanging, flags, smoke, lanternGlow };
}

/* ── 고대 유적 ──────────────────────────────────────── */
function buildRuins(scene) {
  const g = new THREE.Group();
  const rnd = mulberry32(9102);
  const cx = RUINS.x, cz = RUINS.z;

  for (let i = 0; i < 16; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 6 + rnd() * 38;
    const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    const y = heightAt(x, z);
    const h = 2.2 + rnd() * 5.4;
    const c = cyl(0.5, 0.64, h, 12, rnd() > 0.5 ? MAT.stoneWarm : MAT.stone, x, y + h / 2 - 0.35, z);
    c.rotation.z = (rnd() - 0.5) * 0.14;
    c.rotation.x = (rnd() - 0.5) * 0.08;
    g.add(c);
    g.add(box(1.5, 0.28, 1.5, MAT.stoneDark, x, y + h - 0.24, z, rnd() * 3));
    // 이끼 낀 주춧돌
    g.add(box(1.6, 0.34, 1.6, MAT.stoneDark, x, y + 0.1, z, rnd() * 3));
  }

  // 아치문
  {
    const y = heightAt(cx + 5, cz + 11);
    const arch = new THREE.Group();
    arch.position.set(cx + 5, y, cz + 11);
    arch.rotation.y = 0.42;
    for (const sx of [-1, 1]) {
      arch.add(box(1.4, 7.4, 1.4, MAT.stone, sx * 3.5, 3.7, 0));
      arch.add(box(1.9, 0.5, 1.9, MAT.stoneWarm, sx * 3.5, 7.6, 0));
      arch.add(box(1.9, 0.4, 1.9, MAT.stoneDark, sx * 3.5, 0.2, 0));
    }
    const lintel = curvedRoofSurface({ W: 4.9, D: 1.0, H: 0.9, lift: 0.5, ridge: 0.3, segU: 26, segV: 8, shrink: 0.7 });
    const lm = new THREE.Mesh(lintel.geo, MAT.stoneWarm);
    lm.position.y = 7.85;
    arch.add(lm);
    arch.add(box(2.2, 0.9, 0.3, MAT.iceGlow, 0, 8.1, 0.4));
    g.add(arch);
  }

  // 쓰러진 벽 · 돌무더기
  for (let i = 0; i < 7; i++) {
    const x = cx - 18 + i * 7 + (rnd() - 0.5) * 3;
    const z = cz - 16 + (rnd() - 0.5) * 8;
    const y = heightAt(x, z);
    const w = box(6.8, 1.0, 1.2, MAT.stoneDark, x, y + 0.45, z, (rnd() - 0.5) * 1.1);
    w.rotation.x = (rnd() - 0.5) * 0.16;
    g.add(w);
  }
  // 부러진 석상
  {
    const x = cx - 7, z = cz - 27;
    const y = heightAt(x, z);
    const head = new THREE.Mesh(displaceGeometry(new THREE.DodecahedronGeometry(2.4, 1), 0.18, 1.4, 3), MAT.stoneWarm);
    head.position.set(x, y + 1.5, z);
    head.rotation.set(0.42, 0.9, 0.22);
    head.castShadow = true; head.receiveShadow = true;
    g.add(head);
    g.add(box(0.8, 0.55, 0.8, MAT.stoneDark, x - 2.0, y + 2.2, z + 0.6, 0.4));
    const shard = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.8, 5), MAT.stone);
    shard.position.set(x + 2.6, y + 0.7, z - 1.4);
    shard.rotation.z = 1.2;
    g.add(shard);
  }

  mergeGroup(g);
  scene.add(g);
  return g;
}

/* ── 제단 (보스 투기장) ─────────────────────────────── */
function buildAltar(scene) {
  const g = new THREE.Group();
  const cx = ALTAR.x, cz = ALTAR.z;

  // 3단 석조 단 — 층마다 석판
  const tiers = [
    { r: 17.0, y: ALTAR_Y - 0.55, h: 0.9, mat: MAT.stoneDark },
    { r: 14.0, y: ALTAR_Y + 0.1, h: 0.8, mat: MAT.stone },
    { r: 11.2, y: ALTAR_Y + 0.6, h: 0.7, mat: MAT.stoneWarm },
  ];
  for (const t of tiers) {
    g.add(cyl(t.r, t.r + 0.55, t.h, 64, t.mat, cx, t.y, cz));
    stoneRing(g, { cx, cz, r: t.r - 1.2, count: Math.round(t.r * 1.6), y: t.y + t.h * 0.5 + 0.02, d: 2.0, h: 0.16, mat: MAT.pavingBig });
  }

  // 남쪽 대계단
  for (let i = 0; i < 7; i++) {
    g.add(box(11.0 - i * 0.12, 0.32, 1.25, MAT.pavingBig, cx, ALTAR_Y - 1.35 + i * 0.26, cz + 22.4 - i * 1.15));
  }
  for (const sx of [-1, 1]) {
    const cheek = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.2, 8.0), MAT.stoneWarm);
    cheek.position.set(cx + sx * 6.2, ALTAR_Y - 0.2, cz + 18.6);
    cheek.rotation.x = -0.24;
    cheek.castShadow = true; cheek.receiveShadow = true;
    g.add(cheek);
    g.add(box(1.3, 0.4, 1.3, MAT.stone, cx + sx * 6.2, ALTAR_Y + 0.85, cz + 22.4));
  }

  // 중앙 봉인석
  g.add(cyl(5.2, 6.0, 0.9, 40, MAT.stoneWarm, cx, ALTAR_Y + 1.4, cz));
  g.add(cyl(4.6, 5.0, 0.35, 40, MAT.pavingBig, cx, ALTAR_Y + 2.0, cz));
  const sealRing = new THREE.Mesh(new THREE.RingGeometry(5.0, 6.1, 48), new THREE.MeshStandardMaterial({ color: 0x8a8378, roughness: 0.8 }));
  sealRing.rotation.x = -Math.PI / 2;
  sealRing.position.set(cx, ALTAR_Y + 2.19, cz);
  g.add(sealRing);
  const runeDisc = new THREE.Mesh(new THREE.CircleGeometry(5.6, 48), new THREE.MeshBasicMaterial({
    map: TEX.runeRing, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, color: 0xff5a30,
  }));
  runeDisc.rotation.x = -Math.PI / 2;
  runeDisc.position.set(cx, ALTAR_Y + 2.2, cz);
  runeDisc.userData.noMerge = true;
  g.add(runeDisc);

  // 오벨리스크 4기
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const x = cx + Math.cos(a) * 12.6, z = cz + Math.sin(a) * 12.6;
    const y = ALTAR_Y + 0.95;
    const ob = new THREE.Group();
    ob.position.set(x, y, z);
    ob.rotation.y = -a;
    ob.add(box(2.3, 0.55, 2.3, MAT.stoneDark, 0, 0.27, 0));
    ob.add(box(1.7, 0.42, 1.7, MAT.stoneWarm, 0, 0.72, 0));
    ob.add(box(1.25, 7.2, 1.25, MAT.stone, 0, 4.4, 0));
    for (let k = 0; k < 4; k++) {
      ob.add(box(1.33, 0.12, 1.33, MAT.stoneWarm, 0, 1.4 + k * 1.6, 0, Math.PI / 4));
    }
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.95, 1.5, 4), MAT.stoneWarm);
    tip.position.set(0, 8.6, 0); tip.rotation.y = Math.PI / 4;
    tip.castShadow = true;
    ob.add(tip);
    for (let k = 0; k < 4; k++) {
      ob.add(box(0.2, 0.62, 0.06, MAT.runeGlow, 0, 2.0 + k * 1.5, 0.65));
      ob.add(box(0.2, 0.62, 0.06, MAT.runeGlow, 0, 2.0 + k * 1.5, -0.65));
    }
    ob.add(box(1.45, 0.16, 1.45, MAT.bronze, 0, 8.0, 0));
    g.add(ob);
  }

  // 화로 4기
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const x = cx + Math.cos(a) * 9.2, z = cz + Math.sin(a) * 9.2;
    const y = ALTAR_Y + 1.0;
    g.add(cyl(0.85, 0.62, 1.1, 12, MAT.stoneDark, x, y + 0.55, z));
    g.add(cyl(0.9, 0.86, 0.16, 12, MAT.bronze, x, y + 1.16, z));
    const flame = new THREE.Sprite(new THREE.SpriteMaterial({
      map: TEX.glow, color: 0xff7a30, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    flame.position.set(x, y + 1.8, z);
    flame.scale.setScalar(2.2);
    g.add(flame);
  }
  const fireLight = new THREE.PointLight(0xff7a3a, 24, 30, 1.8);
  fireLight.position.set(cx, ALTAR_Y + 3.0, cz + 3);
  g.add(fireLight);
  POINT_LIGHTS.push(fireLight);

  // 결계
  const barrierMat = new THREE.ShaderMaterial({
    transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: U.time, uColor: { value: new THREE.Color(0xff6a3c) }, uRune: { value: TEX.runeBand }, uOp: { value: 1 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      uniform float uTime, uOp; uniform vec3 uColor; uniform sampler2D uRune;
      varying vec2 vUv;
      void main(){
        float v = vUv.y;
        vec2 ruv = vec2(vUv.x * 5.0 + uTime * 0.02, v * 0.9 - uTime * 0.02);
        float rune = texture2D(uRune, fract(ruv)).a;
        float scan = smoothstep(0.46, 0.5, abs(fract(v * 4.0 - uTime * 0.2) - 0.5));
        float edge = smoothstep(0.0, 0.22, v) * smoothstep(1.0, 0.74, v);
        float a = (rune * 0.5 + scan * 0.08) * edge * uOp;
        a += pow(1.0 - abs(v - 0.02), 18.0) * 0.3 * uOp;
        gl_FragColor = vec4(uColor * (0.4 + rune * 0.7), a * 0.7);
      }`,
  });
  const barrier = new THREE.Mesh(new THREE.CylinderGeometry(13.6, 13.6, 12, 72, 1, true), barrierMat);
  barrier.position.set(cx, ALTAR_Y + 7.4, cz);
  barrier.renderOrder = 4;
  barrier.userData.noMerge = true;
  g.add(barrier);

  const groundRune = new THREE.Mesh(new THREE.CircleGeometry(17, 64), new THREE.MeshBasicMaterial({
    map: TEX.runeRing, transparent: true, opacity: 0.45, color: 0xff6a3a, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  groundRune.rotation.x = -Math.PI / 2;
  groundRune.position.set(cx, ALTAR_Y + 0.58, cz);
  groundRune.userData.noMerge = true;
  g.add(groundRune);

  // 주변 절벽 바위 · 부러진 석주
  {
    const rnd = mulberry32(7788);
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2 + rnd() * 0.2;
      const south = Math.abs(((a - Math.PI / 2 + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      if (south < 0.62) continue;
      const rr = 29 + rnd() * 11;
      const x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr;
      const y = heightAt(x, z);
      const sz = 1.0 + rnd() * 2.2;
      const rock = new THREE.Mesh(displaceGeometry(new THREE.IcosahedronGeometry(1, 2), 0.35, 1.4, i * 2.3), MAT.rock);
      rock.position.set(x, y + sz * 0.22, z);
      rock.scale.set(sz * 1.25, sz * (0.7 + rnd() * 0.5), sz * 1.15);
      rock.rotation.set(rnd() * 0.4, rnd() * 6.28, rnd() * 0.3);
      rock.castShadow = true; rock.receiveShadow = true;
      g.add(rock);
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.72;
      const south = Math.abs(((a - Math.PI / 2 + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      if (south < 0.5) continue;
      const rr = 27 + rnd() * 6;
      const x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr;
      const y = heightAt(x, z);
      const h = 2.0 + rnd() * 3.6;
      const c = cyl(0.48, 0.6, h, 10, MAT.stone, x, y + h / 2 - 0.2, z);
      c.rotation.z = (rnd() - 0.5) * 0.2;
      g.add(c);
      g.add(box(1.3, 0.26, 1.3, MAT.stoneDark, x, y + h - 0.1, z, rnd() * 3));
    }
  }

  mergeGroup(g);
  scene.add(g);
  return { group: g, barrier, barrierMat, runeDisc, groundRune };
}

/* ── 연못 — 지형을 따라 깎은 수면 · 돌 테두리 · 물결 ─────── */
function buildWater(scene) {
  const SEG = 112, RINGS = 10;
  const shoreR = new Float32Array(SEG);
  for (let i = 0; i < SEG; i++) {
    const a = (i / SEG) * Math.PI * 2;
    let r = 4;
    for (; r < 38; r += 0.4) {
      const x = POND.x + Math.cos(a) * r, z = POND.z + Math.sin(a) * r;
      if (heightAt(x, z) > POND_Y - 0.06) break;
    }
    shoreR[i] = Math.max(4, r - 0.3);
  }
  // 굴곡 스무딩 — 자연스러운 물가선
  const sm = new Float32Array(SEG);
  for (let i = 0; i < SEG; i++) {
    let acc = 0;
    for (let k = -3; k <= 3; k++) acc += shoreR[(i + k + SEG) % SEG];
    sm[i] = acc / 7;
  }
  for (let i = 0; i < SEG; i++) {
    const j = (i + 1) % SEG;
    sm[i] = sm[i] * 0.8 + (sm[(i + SEG - 1) % SEG] + sm[j]) * 0.1;
  }

  const pos = [], uvs = [], dep = [], idx = [];
  pos.push(POND.x, POND_Y, POND.z);
  uvs.push(POND.x, POND.z);
  dep.push(3.4);
  for (let ring = 1; ring <= RINGS; ring++) {
    const t = ring / RINGS;
    for (let i = 0; i < SEG; i++) {
      const a = (i / SEG) * Math.PI * 2;
      const r = sm[i] * Math.pow(t, 0.9);
      const x = POND.x + Math.cos(a) * r, z = POND.z + Math.sin(a) * r;
      pos.push(x, POND_Y, z);
      uvs.push(x, z);
      dep.push(clamp(POND_Y - heightAt(x, z), 0, 3.4));
    }
  }
  for (let i = 0; i < SEG; i++) idx.push(0, 1 + i, 1 + ((i + 1) % SEG));
  for (let ring = 1; ring < RINGS; ring++) {
    const base = 1 + (ring - 1) * SEG, next = 1 + ring * SEG;
    for (let i = 0; i < SEG; i++) {
      const i2 = (i + 1) % SEG;
      idx.push(base + i, next + i, next + i2);
      idx.push(base + i, next + i2, base + i2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aDepth', new THREE.Float32BufferAttribute(dep, 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();

  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: {
      uTime: U.time,
      uShallow: { value: new THREE.Color(0x486b5c) },
      uDeep: { value: new THREE.Color(0x0c1e24) },
      uSky: { value: new THREE.Color(0xffc79a) },
      uSkyHi: { value: new THREE.Color(0x7f9ec9) },
      uSunDir: { value: SUN_DIR.clone() },
      uFog: { value: new THREE.Color(0xc3ae92) },
    },
    vertexShader: `varying vec3 vWPos; varying float vDepth;
      attribute float aDepth;
      void main(){
        vDepth = aDepth;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `
      uniform float uTime; uniform vec3 uShallow, uDeep, uSky, uSkyHi, uSunDir, uFog;
      varying vec3 vWPos; varying float vDepth;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
      float fbm(vec2 p){ float v=0.0,a=0.5; for(int i=0;i<4;i++){v+=a*noise(p);p*=2.03;a*=0.5;} return v; }
      void main(){
        vec2 gp = vWPos.xz;
        float t = uTime;
        // 잔물결 법선 — 해석적 파동
        float dhx = 0.9*0.030*cos(0.9*gp.x + t*1.1)*cos(0.75*gp.y - t*0.9)
                  + 1.7*0.022*cos((gp.x+gp.y)*1.7 - t*1.6)
                  + 2.6*0.010*cos(gp.x*2.6 + gp.y*1.1 - t*2.4);
        float dhz = -0.75*0.030*sin(0.9*gp.x + t*1.1)*sin(0.75*gp.y - t*0.9)
                  + 1.7*0.022*cos((gp.x+gp.y)*1.7 - t*1.6)
                  + 1.1*0.010*cos(gp.x*2.6 + gp.y*1.1 - t*2.4);
        // 잔물결 — 노이즈로 규칙적인 줄무늬를 깬다
        float nn1 = fbm(gp * 1.1 + vec2(t * 0.11, -t * 0.09));
        float nn2 = fbm(gp * 2.3 + vec2(-t * 0.07, t * 0.13) + 4.0);
        dhx += (nn1 - 0.5) * 0.34 + (nn2 - 0.5) * 0.2;
        dhz += (nn2 - 0.5) * 0.34 + (nn1 - 0.5) * 0.2;
        vec3 N = normalize(vec3(-dhx, 1.0, -dhz));
        vec3 V = normalize(cameraPosition - vWPos);
        float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 4.0);

        float w = fbm(gp * 0.34 + vec2(t*0.05, t*0.04)) * 0.6 + fbm(gp * 1.2 - vec2(t*0.08, t*0.06)) * 0.4;
        vec3 base = mix(uShallow, uDeep, smoothstep(0.05, 1.5, vDepth));
        base = mix(base, base * 1.35, w * 0.25);
        vec3 skyCol = mix(uSky, uSkyHi, 0.25) * 0.42;
        vec3 col = mix(base, skyCol, clamp(fres * 0.34 + 0.03, 0.0, 0.34));
        // 태양 길 — 반짝임
        vec3 R = reflect(-V, N);
        float spec = pow(max(dot(R, normalize(uSunDir)), 0.0), 130.0);
        col += vec3(1.0, 0.87, 0.66) * spec * 0.55;
        float glint = smoothstep(0.74, 0.99, w) * pow(max(dot(R, normalize(uSunDir)), 0.0), 22.0);
        col += vec3(1.0, 0.9, 0.72) * glint * 0.28;
        // 물가 거품 · 젖은 돌빛
        float foam = smoothstep(0.34, 0.0, vDepth) * (0.55 + 0.45 * sin(gp.x * 2.4 + gp.y * 1.7 + t * 1.5));
        col = mix(col, vec3(0.8, 0.8, 0.72), clamp(foam, 0.0, 1.0) * 0.3);
        float a = mix(0.6, 0.94, smoothstep(0.0, 0.9, vDepth));
        a = max(a, foam * 0.75);
        // 거리 안개
        float fogF = 1.0 - exp(-pow(length(cameraPosition - vWPos) * 0.0016, 2.0));
        col = mix(col, uFog, clamp(fogF, 0.0, 1.0) * 0.18);
        gl_FragColor = vec4(col, a);
      }`,
  });
  const water = new THREE.Mesh(geo, mat);
  water.renderOrder = 2;
  water.frustumCulled = false;
  scene.add(water);

  /* 돌 테두리 — 물가선을 따라 놓인 납작한 돌 (인스턴스) */
  const rimGeo = displaceGeometry(new THREE.IcosahedronGeometry(1, 1), 0.24, 2.0, 4.2);
  const rimCount = 54;
  const rim = new THREE.InstancedMesh(rimGeo, MAT.rock, rimCount);
  const dummy = new THREE.Object3D();
  const rnd = mulberry32(9021);
  for (let i = 0; i < rimCount; i++) {
    const a = (i / rimCount) * Math.PI * 2 + (rnd() - 0.5) * 0.06;
    const seg = Math.round((a / (Math.PI * 2)) * SEG) % SEG;
    const rr = sm[seg] + 0.45 + rnd() * 0.5;
    const x = POND.x + Math.cos(a) * rr, z = POND.z + Math.sin(a) * rr;
    const y = heightAt(x, z);
    dummy.position.set(x, y + 0.02, z);
    dummy.rotation.set((rnd() - 0.5) * 0.3, rnd() * 6.28, (rnd() - 0.5) * 0.3);
    const s = 0.55 + rnd() * 0.65;
    dummy.scale.set(s * (1.0 + rnd() * 0.5), s * (0.32 + rnd() * 0.2), s * (0.9 + rnd() * 0.4));
    dummy.updateMatrix();
    rim.setMatrixAt(i, dummy.matrix);
  }
  rim.instanceMatrix.needsUpdate = true;
  rim.receiveShadow = true;
  rim.computeBoundingSphere();
  scene.add(rim);

  /* 수면 위 연잎 */
  {
    const padGeo = new THREE.CircleGeometry(0.46, 12);
    padGeo.rotateX(-Math.PI / 2);
    const padMat = new THREE.MeshStandardMaterial({ color: 0x53703c, roughness: 0.82, side: THREE.DoubleSide });
    const pads = new THREE.InstancedMesh(padGeo, padMat, 18);
    for (let i = 0; i < 18; i++) {
      const a = rnd() * Math.PI * 2;
      const rr = 3 + rnd() * 13;
      const x = POND.x + Math.cos(a) * rr, z = POND.z + Math.sin(a) * rr;
      const dep2 = POND_Y - heightAt(x, z);
      dummy.position.set(x, POND_Y + 0.02 + (dep2 < 0.4 ? 0.3 : 0), z);
      dummy.rotation.set(0, rnd() * 6.28, 0);
      dummy.scale.setScalar(0.7 + rnd() * 0.7);
      dummy.updateMatrix();
      pads.setMatrixAt(i, dummy.matrix);
    }
    pads.instanceMatrix.needsUpdate = true;
    pads.computeBoundingSphere();
    scene.add(pads);
  }
  return water;
}

/* ── 숲 · 바위 · 풀 (인스턴스) ─────────────────────── */
function buildInstanced(scene) {
  const rnd = mulberry32(20261201);

  /* 지오메트리 준비 */
  const pine = buildPineGeo();
  const maple = buildMapleGeo();
  const bamboo = buildBambooGeo();
  const rockGeos = [1, 1, 2].map((d, k) => displaceGeometry(new THREE.IcosahedronGeometry(1, d), 0.34, 1.5, k * 7.7));
  const grassGeo = crossPlanes(0.72, 0.6, TEX.grassTuft);
  const reedGeo = crossPlanes(0.95, 1.5, TEX.reed);

  const buckets = new Map();
  const push = (type, x, y, z, sx, sy, sz, ry, color) => {
    const q = 0;
    const key = `${type}|${q}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push({ x, y, z, sx, sy, sz, ry, color });
  };
  const tint = (r, g, b) => new THREE.Color(r, g, b);

  /* 소나무 */
  let pineCount = 0;
  for (let i = 0; i < 2600 && pineCount < 330; i++) {
    const x = (rnd() * 2 - 1) * 300, z = (rnd() * 2 - 1) * 300;
    const dTemple = Math.hypot(x, z), dAltar = Math.hypot(x - ALTAR.x, z - ALTAR.z);
    if (dTemple < 33 || dAltar < 30) continue;
    if (pathDist(x, z) < 5.0) continue;
    if (Math.hypot(x - POND.x, z - POND.z) < 25) continue;
    if (Math.hypot(x - RUINS.x, z - RUINS.z) < 17) continue;
    if (Math.hypot((x - BAMBOO.x) / 1.25, (z - BAMBOO.z)) < 56) continue;
    const dens = fbm(x * 0.012 + 5, z * 0.012, 3);
    if (dens < -0.16 && rnd() > 0.4) continue;
    const sl = slopeAt(x, z);
    if (sl > 0.45) continue;
    const y = heightAt(x, z);
    const s = 0.75 + rnd() * 0.7;
    const ry = rnd() * Math.PI * 2;
    const t = 0.8 + rnd() * 0.42;
    push('pineTrunk', x, y - 0.15, z, s, s, s, ry, tint(0.72 * t, 0.6 * t, 0.48 * t));
    push('pineCanopy', x, y - 0.15, z, s, s * (0.9 + rnd() * 0.28), s, ry, tint(0.8 * t, 1.0 * t, 0.72 * t));
    if (rnd() > 0.72) push('pineCanopy', x + 0.6, y - 0.15, z - 0.4, s * 0.72, s * 0.8, s * 0.72, ry + 1.4, tint(0.9 * t, 1.05 * t, 0.8 * t));
    pineCount++;
  }

  /* 대나무 */
  for (let i = 0; i < 1350; i++) {
    const a = rnd() * Math.PI * 2, r = Math.pow(rnd(), 0.6);
    const x = BAMBOO.x + Math.cos(a) * r * 58, z = BAMBOO.z + Math.sin(a) * r * 44;
    if (Math.hypot(x, z) < 34) continue;
    if (pathDist(x, z) < 3.6) continue;
    if (Math.hypot(x - POND.x, z - POND.z) < 24) continue;
    if (Math.abs(x) > 300 || Math.abs(z) > 300) continue;
    const y = heightAt(x, z);
    const s = 0.8 + rnd() * 0.55;
    const t = 0.85 + rnd() * 0.3;
    push('bambooStalk', x, y - 0.1, z, s, s * (0.9 + rnd() * 0.4), s, rnd() * 6.28, tint(0.85 * t, 0.9 * t, 0.62 * t));
    push('bambooLeaf', x, y - 0.1, z, s, s * (0.86 + rnd() * 0.4), s, rnd() * 6.28, tint(0.9 * t, 1.0 * t, 0.72 * t));
  }

  /* 단풍나무 — 가을빛 잎 군집 */
  {
    let mapleCount = 0;
    for (let i = 0; i < 1400 && mapleCount < 120; i++) {
      const x = (rnd() * 2 - 1) * 240, z = (rnd() * 2 - 1) * 240;
      if (Math.hypot(x, z) < 30) continue;
      if (Math.hypot(x - ALTAR.x, z - ALTAR.z) < 28) continue;
      if (pathDist(x, z) < 4.2) continue;
      if (Math.hypot(x - POND.x, z - POND.z) < 27) continue;
      if (Math.hypot((x - BAMBOO.x) / 1.3, (z - BAMBOO.z)) < 50) continue;
      const sl = slopeAt(x, z);
      if (sl > 0.4) continue;
      const dens = fbm(x * 0.02 + 31, z * 0.02, 2);
      if (dens < 0.02 && rnd() > 0.35) continue;
      const y = heightAt(x, z);
      const s = 0.85 + rnd() * 0.5;
      const t = 0.85 + rnd() * 0.35;
      push('mapleTrunk', x, y - 0.1, z, s, s * (0.95 + rnd() * 0.2), s, rnd() * 6.28, tint(0.7 * t, 0.55 * t, 0.45 * t));
      push('mapleLeaf', x, y - 0.1, z, s, s * (0.9 + rnd() * 0.25), s, rnd() * 6.28, tint(t, 0.92 * t, 0.72 * t));
      mapleCount++;
    }
  }

  /* 바위 */
  for (let i = 0; i < 900; i++) {
    const x = (rnd() * 2 - 1) * 300, z = (rnd() * 2 - 1) * 300;
    if (Math.hypot(x, z) < 26) continue;
    if (Math.hypot(x - ALTAR.x, z - ALTAR.z) < 21) continue;
    if (Math.hypot(x - RUINS.x, z - RUINS.z) < 12) continue;
    if (pathDist(x, z) < 3.0) continue;
    const sl = slopeAt(x, z);
    if (sl < 0.08 && rnd() > 0.4) continue;
    if (Math.hypot(x - POND.x, z - POND.z) < 22) continue;
    const y = heightAt(x, z);
    const s = 0.5 + Math.pow(rnd(), 2.3) * 2.7;
    const v = Math.floor(rnd() * 3);
    push('rock' + v, x, y - s * 0.34, z, s * (0.85 + rnd() * 0.5), s * (0.6 + rnd() * 0.55), s * (0.85 + rnd() * 0.5), rnd() * 6.28,
      tint(0.85 + rnd() * 0.25, 0.85 + rnd() * 0.2, 0.8 + rnd() * 0.2));
  }

  /* 풀 */
  for (let i = 0; i < 70000; i++) {
    const x = (rnd() * 2 - 1) * 270, z = (rnd() * 2 - 1) * 270;
    if (pathDist(x, z) < 1.9) continue;
    if (Math.hypot(x, z) < 23.5) continue;
    if (Math.hypot(x - ALTAR.x, z - ALTAR.z) < 16) continue;
    if (Math.hypot(x - POND.x, z - POND.z) < 20) continue;
    const sl = slopeAt(x, z);
    if (sl > 0.40) continue;
    const y = heightAt(x, z);
    const s = 0.42 + Math.pow(rnd(), 1.6) * 0.95;
    const t = 0.68 + rnd() * 0.44;
    push('grass', x, y - 0.06, z, s * (0.85 + rnd() * 0.4), s * (0.7 + rnd() * 0.6), s * (0.85 + rnd() * 0.4), rnd() * 6.28, tint(0.82 * t, 0.94 * t, 0.62 * t));
  }

  /* 물가 갈대 — 물가선 바로 바깥에만 */
  for (let i = 0; i < 1400; i++) {
    const a = rnd() * Math.PI * 2, r = 20 + Math.pow(rnd(), 0.7) * 10;
    const x = POND.x + Math.cos(a) * r, z = POND.z + Math.sin(a) * r;
    const y = heightAt(x, z);
    if (y < POND_Y + 0.02 || y > POND_Y + 1.6) continue;
    const s = 0.6 + rnd() * 0.5;
    push('reed', x, y - 0.06, z, s, s * (0.8 + rnd() * 0.55), s, rnd() * 6.28, tint(0.86, 0.88, 0.66));
  }

  const specs = {
    pineTrunk: { geo: pine.trunk, mat: MAT.bark, shadow: true },
    pineCanopy: { geo: pine.needle, mat: MAT.pineCanopy, shadow: false },
    mapleTrunk: { geo: maple.trunk, mat: MAT.mapleTrunk, shadow: false },
    mapleLeaf: { geo: maple.leaf, mat: MAT.mapleLeaf, shadow: false },
    bambooStalk: { geo: bamboo.stalk, mat: MAT.bambooStalk, shadow: false },
    bambooLeaf: { geo: bamboo.leaf, mat: MAT.bambooLeaf, shadow: false },
    rock0: { geo: rockGeos[0], mat: MAT.rock, shadow: false },
    rock1: { geo: rockGeos[1], mat: MAT.rock, shadow: false },
    rock2: { geo: rockGeos[2], mat: MAT.rock, shadow: false },
    grass: { geo: grassGeo, mat: MAT.grass, shadow: false },
    reed: { geo: reedGeo, mat: MAT.reed, shadow: false },
  };

  const dummy = new THREE.Object3D();
  const meshes = [];
  for (const [key, list] of buckets) {
    const [type] = key.split('|');
    const spec = specs[type];
    if (!spec || !list.length) continue;
    const im = new THREE.InstancedMesh(spec.geo, spec.mat, list.length);
    im.castShadow = spec.shadow;
    im.receiveShadow = spec.shadow;
    im.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(0, it.ry, 0);
      dummy.scale.set(it.sx, it.sy, it.sz);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
      if (it.color) im.setColorAt(i, it.color);
    }
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere();
    scene.add(im);
    meshes.push(im);
  }
  return meshes;
}

/* 소나무 — 굽은 줄기 + 다층 잎 군집 (solid 재질 + 노이즈 변형) */
function buildPineGeo() {
  const trunkParts = [];
  const canopyParts = [];
  const rnd = mulberry32(5522);
  const TAU = Math.PI * 2;

  const bend = (y) => Math.sin(y * 0.7) * 0.22 + y * y * 0.012;

  const trunk = new THREE.CylinderGeometry(0.1, 0.34, 4.2, 7, 6);
  trunk.translate(0, 2.1, 0);
  {
    const p = trunk.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      p.setX(i, p.getX(i) + bend(y));
      p.setZ(i, p.getZ(i) + Math.cos(y * 0.55) * 0.08);
    }
    trunk.computeVertexNormals();
  }
  trunkParts.push(trunk);

  // 잎 군집 — 여러 높이의 가지 끝에 큰 덩어리 + 작은 덩어리
  const blob = (cx, cy, cz, size, flat = 0.5, seed = 0, detail = 1) => {
    const g = new THREE.IcosahedronGeometry(size, detail);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
      const n = valueNoise3(vx * 2.6 + seed, vy * 2.6, vz * 2.6 - seed);
      const n2 = valueNoise3(vx * 6.1, vy * 6.1 + seed, vz * 6.1);
      const k = 0.82 + n * 0.34 + n2 * 0.14;
      p.setXYZ(i, vx * k, vy * flat * k, vz * k);
    }
    g.computeVertexNormals();
    g.translate(cx, cy, cz);
    canopyParts.push(g);
  };

  const layers = 5;
  for (let L = 0; L < layers; L++) {
    const h = 1.45 + L * 0.6;
    const len = 1.62 - L * 0.24;
    const nBranch = L < 2 ? 3 : 4;
    for (let b = 0; b < nBranch; b++) {
      const a = (b / nBranch) * TAU + L * 0.85 + rnd() * 0.35;
      const sx = bend(h);
      const start = new THREE.Vector3(sx, h, Math.cos(h * 0.55) * 0.08);
      const end = start.clone().add(new THREE.Vector3(Math.cos(a) * len, 0.06 + L * 0.05, Math.sin(a) * len));
      const mid = start.clone().lerp(end, 0.5).add(new THREE.Vector3(0, 0.08, 0));
      trunkParts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([start, mid, end]), 3, 0.05, 4, false));

      const size = 0.86 - L * 0.1 + rnd() * 0.2;
      blob(end.x, end.y + 0.12, end.z, size, 0.5, L + b);
      // 다층 — 작은 군집으로 잎 결을 살린다
      blob(end.x + (rnd() - 0.5) * 0.5, end.y + 0.28, end.z + (rnd() - 0.5) * 0.5, size * 0.6, 0.55, L * 3 + b, 0);
      if (rnd() > 0.5) {
        blob(end.x - (rnd() - 0.5) * 0.4, end.y - 0.02, end.z - (rnd() - 0.5) * 0.4, size * 0.48, 0.45, b * 2 + L, 0);
      }
    }
  }
  // 꼭대기 — 위로 좁혀지는 군집
  for (let k = 0; k < 3; k++) {
    const s = 0.8 - k * 0.14;
    blob(bend(4.2) + (rnd() - 0.5) * 0.24, 4.35 + k * 0.34, (rnd() - 0.5) * 0.24, s, 0.62, 20 + k, 0);
  }

  return { trunk: mergeSimple(trunkParts), needle: mergeSimple(canopyParts) };
}

/* 단풍나무 — 굽은 줄기 + 층진 잎 카드 */
function buildMapleGeo() {
  const trunkParts = [];
  const leafParts = [];
  const rnd = mulberry32(7734);
  const TAU = Math.PI * 2;
  const H = 3.1;

  const trunk = new THREE.CylinderGeometry(0.09, 0.26, H, 7, 5);
  trunk.translate(0, H / 2, 0);
  {
    const p = trunk.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      p.setX(i, p.getX(i) + Math.sin(y * 0.9) * 0.2);
      p.setZ(i, p.getZ(i) + Math.sin(y * 0.5 + 1.2) * 0.12);
    }
    trunk.computeVertexNormals();
  }
  trunkParts.push(trunk);

  const branch = (from, to, r) => {
    const mid = from.clone().lerp(to, 0.55).add(new THREE.Vector3(0, 0.12, 0));
    trunkParts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([from, mid, to]), 3, r, 4, false));
  };

  for (let L = 0; L < 3; L++) {
    const h = 1.5 + L * 0.72;
    const n = L === 0 ? 4 : 5;
    for (let b = 0; b < n; b++) {
      const a = (b / n) * TAU + L * 1.1 + rnd() * 0.5;
      const len = 0.95 + rnd() * 0.5 - L * 0.12;
      const from = new THREE.Vector3(Math.sin(h * 0.9) * 0.2, h, Math.sin(h * 0.5 + 1.2) * 0.12);
      const to = from.clone().add(new THREE.Vector3(Math.cos(a) * len, 0.5 + rnd() * 0.3, Math.sin(a) * len));
      branch(from, to, 0.045);
      // 잎 카드 — 여러 방향으로 기울인 판
      const cards = 3;
      for (let c = 0; c < cards; c++) {
        const size = 1.15 + rnd() * 0.5;
        const plane = new THREE.PlaneGeometry(size, size * 0.95, 2, 2);
        plane.rotateY(rnd() * Math.PI);
        plane.rotateX(-0.5 + rnd() * 1.0);
        plane.translate(to.x + (rnd() - 0.5) * 0.4, to.y + (rnd() - 0.5) * 0.3, to.z + (rnd() - 0.5) * 0.4);
        leafParts.push(plane);
      }
    }
  }
  return { trunk: mergeSimple(trunkParts), leaf: mergeSimple(leafParts) };
}

/* 대나무 — 3대 클러스터 + 마디 + 잎 */
function buildBambooGeo() {
  const stalkParts = [];
  const leafParts = [];
  const rnd = mulberry32(8811);
  for (let c = 0; c < 3; c++) {
    const a = rnd() * Math.PI * 2;
    const off = new THREE.Vector3(Math.cos(a) * (0.25 + rnd() * 0.4), 0, Math.sin(a) * (0.25 + rnd() * 0.4));
    const height = 5.4 + rnd() * 3.6;
    const lean = (rnd() - 0.5) * 0.16;
    const segs = 4;
    for (let i = 0; i < segs; i++) {
      const t0 = i / segs, t1 = (i + 1) / segs;
      const r = 0.075 * (1 - t0 * 0.35);
      const cylG = new THREE.CylinderGeometry(r * 0.92, r, height / segs * 0.94, 4);
      const y = height * (t0 + t1) * 0.5;
      cylG.translate(0, y, 0);
      const p = cylG.attributes.position;
      for (let k = 0; k < p.count; k++) {
        const py = p.getY(k);
        p.setX(k, p.getX(k) + lean * py * py * 0.06 + off.x);
        p.setZ(k, p.getZ(k) + off.z + lean * py * 0.3);
      }
      cylG.computeVertexNormals();
      stalkParts.push(cylG);
      // 마디
      const node = new THREE.CylinderGeometry(r * 1.14, r * 1.14, 0.03, 4);
      node.translate(off.x + lean * y * y * 0.06, y, off.z + lean * y * 0.3);
      stalkParts.push(node);
    }
    // 잎 클러스터
    const leafN = 4;
    for (let k = 0; k < leafN; k++) {
      const size = 1.5 + rnd() * 0.9;
      const plane = new THREE.PlaneGeometry(size, size * 0.85);
      const hy = height * (0.55 + k * 0.11);
      plane.translate(0, 0, 0);
      plane.rotateY(rnd() * Math.PI * 2);
      plane.rotateX(-0.34 + rnd() * 0.5);
      plane.translate(off.x + lean * hy * hy * 0.06, hy, off.z + lean * hy * 0.3);
      leafParts.push(plane);
    }
  }
  return { stalk: mergeSimple(stalkParts), leaf: mergeSimple(leafParts) };
}

function mergeSimple(geos) {
  const out = [];
  for (const g of geos) {
    const gg = g.index ? g.toNonIndexed() : g;
    if (!gg.attributes.normal) gg.computeVertexNormals();
    if (!gg.attributes.uv) {
      gg.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(gg.attributes.position.count * 2), 2));
    }
    for (const name of Object.keys(gg.attributes)) {
      if (!['position', 'normal', 'uv'].includes(name)) gg.deleteAttribute(name);
    }
    out.push(gg);
  }
  let total = 0;
  for (const g of out) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  let o3 = 0, o2 = 0;
  for (const g of out) {
    pos.set(g.attributes.position.array, o3);
    nor.set(g.attributes.normal.array, o3);
    uv.set(g.attributes.uv.array, o2);
    o3 += g.attributes.position.count * 3;
    o2 += g.attributes.position.count * 2;
    g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

function crossPlanes(w, h, tex) {
  const parts = [];
  for (let i = 0; i < 3; i++) {
    const p = new THREE.PlaneGeometry(w, h);
    p.translate(0, h / 2, 0);
    p.rotateY((i / 3) * Math.PI);
    parts.push(p);
  }
  return mergeSimple(parts);
}

/* ── 대기 — 안개 · 반딧불 · 불씨 · 낙엽 ───────────── */
function buildAtmosphere(scene) {
  const rnd = mulberry32(4242);

  const mists = [];
  for (let i = 0; i < 6; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: TEX.smoke, color: 0xc9c3b4, transparent: true,
      opacity: 0.10 + rnd() * 0.09, depthWrite: false, blending: THREE.NormalBlending,
    }));
    const x = (rnd() * 2 - 1) * 190;
    const z = (rnd() * 2 - 1) * 190;
    const y = heightAt(x, z) + 2 + rnd() * 7;
    sp.position.set(x, y, z);
    sp.scale.setScalar(52 + rnd() * 62);
    sp.userData = { baseX: x, baseY: y, baseZ: z, ph: rnd() * 6.28, sp: 0.5 + rnd() * 0.9 };
    mists.push(sp);
    scene.add(sp);
  }

  // 반딧불 — 플레이어 주변을 떠도는 점광
  const flyCount = 120;
  const fp = new Float32Array(flyCount * 3);
  const flyData = [];
  for (let i = 0; i < flyCount; i++) {
    flyData.push({
      x: (rnd() * 2 - 1) * 46, y: 0.6 + rnd() * 6, z: (rnd() * 2 - 1) * 46,
      ph: rnd() * 6.28, sp: 0.3 + rnd() * 0.7,
    });
  }
  const fgeo = new THREE.BufferGeometry();
  fgeo.setAttribute('position', new THREE.BufferAttribute(fp, 3));
  const fireflies = new THREE.Points(fgeo, new THREE.PointsMaterial({
    size: 0.3, map: TEX.glow, color: 0xffdf9a, transparent: true, opacity: 0.62,
    depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
  }));
  fireflies.frustumCulled = false;
  scene.add(fireflies);

  // 낙엽
  const leafCount = 520;
  const lp = new Float32Array(leafCount * 3);
  const lc = new Float32Array(leafCount * 3);
  const leafData = [];
  for (let i = 0; i < leafCount; i++) {
    leafData.push({
      x: (rnd() * 2 - 1) * 55, y: rnd() * 20, z: (rnd() * 2 - 1) * 55,
      vx: 0.35 + rnd() * 0.7, vy: -0.32 - rnd() * 0.45, vz: (rnd() - 0.5) * 0.45,
      ph: rnd() * 6.28, s: 0.6 + rnd() * 0.8,
    });
    const c = new THREE.Color().setHSL(0.085 + rnd() * 0.06, 0.5, 0.55 + rnd() * 0.2);
    lc[i * 3] = c.r; lc[i * 3 + 1] = c.g; lc[i * 3 + 2] = c.b;
  }
  const lgeo = new THREE.BufferGeometry();
  lgeo.setAttribute('position', new THREE.BufferAttribute(lp, 3));
  lgeo.setAttribute('color', new THREE.BufferAttribute(lc, 3));
  const leaves = new THREE.Points(lgeo, new THREE.PointsMaterial({
    size: 0.42, map: TEX.glow, vertexColors: true, transparent: true, opacity: 0.9,
    depthWrite: false, sizeAttenuation: true, alphaTest: 0.15,
  }));
  leaves.frustumCulled = false;
  scene.add(leaves);

  // 검기 먼지 — 플레이어 주변을 천천히 떠도는 미세 입자
  const dustCount = 260;
  const dp = new Float32Array(dustCount * 3);
  const dc = new Float32Array(dustCount * 3);
  const dustData = [];
  for (let i = 0; i < dustCount; i++) {
    dustData.push({
      x: (rnd() * 2 - 1) * 30, y: 0.4 + rnd() * 9, z: (rnd() * 2 - 1) * 30,
      ph: rnd() * 6.28, sp: 0.15 + rnd() * 0.5, a: 0.3 + rnd() * 0.7,
    });
    const c = new THREE.Color().setHSL(0.11 + rnd() * 0.05, 0.45, 0.72 + rnd() * 0.2);
    dc[i * 3] = c.r; dc[i * 3 + 1] = c.g; dc[i * 3 + 2] = c.b;
  }
  const dgeo = new THREE.BufferGeometry();
  dgeo.setAttribute('position', new THREE.BufferAttribute(dp, 3));
  dgeo.setAttribute('color', new THREE.BufferAttribute(dc, 3));
  const dust = new THREE.Points(dgeo, new THREE.PointsMaterial({
    size: 0.14, map: TEX.glow, vertexColors: true, transparent: true, opacity: 0.75,
    depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
  }));
  dust.frustumCulled = false;
  scene.add(dust);

  // 제단 불씨
  const emberCount = 110;
  const ep = new Float32Array(emberCount * 3);
  const emberData = [];
  for (let i = 0; i < emberCount; i++) {
    emberData.push({
      x: ALTAR.x + (rnd() * 2 - 1) * 14, y: ALTAR_Y + rnd() * 9, z: ALTAR.z + (rnd() * 2 - 1) * 14,
      vy: 0.5 + rnd() * 1.5, ph: rnd() * 6.28,
    });
  }
  const egeo = new THREE.BufferGeometry();
  egeo.setAttribute('position', new THREE.BufferAttribute(ep, 3));
  const embers = new THREE.Points(egeo, new THREE.PointsMaterial({
    size: 0.5, map: TEX.glow, color: 0xff8a4a, transparent: true, opacity: 0.9,
    depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
  }));
  embers.frustumCulled = false;
  scene.add(embers);

  return { mists, fireflies, flyData, leaves, leafData, dust, dustData, embers, emberData };
}

/* ═══════════════════════════════════════════════════════ */
export class World {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    makeMaterials();

    const fogCol = new THREE.Color(0xa99b86);
    scene.fog = new THREE.FogExp2(fogCol, 0.0021);
    U.fogColor.value.copy(fogCol);

    const lights = buildSky(scene);
    lights.points = POINT_LIGHTS;
    this.lights = lights;
    this.sky = lights.sky;
    this.sun = lights.sun;

    this.terrain = buildTerrain(scene);
    const temple = buildTemple(scene);
    this.templeGroup = temple.group;
    this.templeDyn = temple.dyn;
    this.templeHanging = temple.hanging;
    this.templeFlags = temple.flags;
    this.incense = temple.smoke;
    this.lanternGlow = temple.lanternGlow;
    this.ruins = buildRuins(scene);
    const altar = buildAltar(scene);
    this.altar = { ...altar, unlocked: false };
    this.water = buildWater(scene);
    this.instanced = buildInstanced(scene);
    this.atmo = buildAtmosphere(scene);

    this.colliders = [];
    // 본당
    this.colliders.push({ x: 0, z: -7.2, r: 7.4 });
    // 일주문 기둥
    this.colliders.push({ x: -4.1, z: 31, r: 0.8 }, { x: 4.1, z: 31, r: 0.8 });
    // 석탑
    this.colliders.push({ x: -12.6, z: 12.4, r: 2.0 }, { x: 12.6, z: 12.4, r: 2.0 });
    // 제단 오벨리스크 · 중앙
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      this.colliders.push({ x: ALTAR.x + Math.cos(a) * 12.6, z: ALTAR.z + Math.sin(a) * 12.6, r: 1.7 });
    }
    this.colliders.push({ x: ALTAR.x, z: ALTAR.z, r: 5.4 });
    // 유적 아치
    this.colliders.push({ x: RUINS.x + 5 - 3.5, z: RUINS.z + 11, r: 1.1 });
    this.colliders.push({ x: RUINS.x + 5 + 3.5, z: RUINS.z + 11, r: 1.1 });

    this.regions = [
      { id: 'temple', name: '시작 사원', x: 0, z: 0, r: 46 },
      { id: 'bamboo', name: '대나무 숲', x: BAMBOO.x, z: BAMBOO.z, r: 84 },
      { id: 'ruins', name: '고대 유적', x: RUINS.x, z: RUINS.z, r: 66 },
      { id: 'altar', name: '봉인된 제단', x: ALTAR.x, z: ALTAR.z, r: 54 },
    ];
    this.time = 0;
    this._tmp = new THREE.Vector3();
  }

  regionAt(x, z) {
    let best = null, bestD = 1e9;
    for (const r of this.regions) {
      const d = Math.hypot(x - r.x, z - r.z) / r.r;
      if (d < 1 && d < bestD) { best = r; bestD = d; }
    }
    return best;
  }

  setAltarUnlocked(v) {
    this.altar.unlocked = v;
    this.altar.barrier.visible = !v;
  }

  resolveCollision(pos, radius = 0.42) {
    for (const c of this.colliders) {
      const dx = pos.x - c.x, dz = pos.z - c.z;
      const d = Math.hypot(dx, dz);
      const min = c.r + radius;
      if (d < min && d > 1e-4) {
        const push = (min - d) / d;
        pos.x += dx * push;
        pos.z += dz * push;
      }
    }
  }

  update(dt, elapsed, playerPos, camera) {
    this.time += dt;
    U.time.value = elapsed;

    const sun = this.sun;
    sun.position.set(playerPos.x + SUN_DIR.x * 120, playerPos.y + SUN_DIR.y * 120 + 40, playerPos.z + SUN_DIR.z * 120);
    sun.target.position.set(playerPos.x, playerPos.y, playerPos.z);
    sun.target.updateMatrixWorld();

    this.sky.position.copy(camera.position);
    for (const r of this.lights.rings) r.position.set(camera.position.x, 0, camera.position.z);

    this.lights.fill.position.copy(camera.position).add(this._tmp.set(0, 12, 0));
    this.lights.fill.target.position.set(playerPos.x, playerPos.y + 1.2, playerPos.z);
    this.lights.fill.target.updateMatrixWorld();

    // 흔들리는 등롱 — 가까이 있을 때만 그린다
    for (const h of this.templeHanging) {
      const d = h.obj.position.distanceTo(playerPos);
      h.obj.visible = d < 26;
      if (!h.obj.visible) continue;
      h.obj.rotation.z = Math.sin(elapsed * 1.1 + h.ph) * 0.08;
      h.obj.rotation.x = Math.cos(elapsed * 0.9 + h.ph) * 0.06;
    }

    const A = this.atmo;
    // 향로 연기
    if (this.incense) {
      for (const S of this.incense) {
        const pa = S.points.geometry.attributes.position;
        for (let i = 0; i < S.data.length; i++) {
          const d = S.data[i];
          const e = S.emitters[d.e];
          const t = (elapsed * d.sp * 0.20 + d.lift) % 1;
          const sway = Math.sin(elapsed * 0.9 + d.ph + t * 4.2) * (0.1 + t * 0.75);
          pa.setXYZ(i, e.x + d.off + sway, e.y + t * 3.6, e.z + d.off * 0.7 + Math.cos(elapsed * 0.7 + d.ph) * (0.08 + t * 0.5));
        }
        pa.needsUpdate = true;
      }
    }
    if (this.lanternGlow) {
      this.lanternGlow.material.opacity = 0.7 + Math.sin(elapsed * 3.1) * 0.07 + Math.sin(elapsed * 7.7) * 0.04;
    }
    for (const m of A.mists) {
      const u = m.userData;
      m.position.x = u.baseX + Math.sin(elapsed * 0.042 * u.sp + u.ph) * 20;
      m.position.z = u.baseZ + Math.cos(elapsed * 0.033 * u.sp + u.ph) * 20;
      m.material.opacity = 0.07 + Math.sin(elapsed * 0.22 + u.ph) * 0.03 + 0.05;
    }

    const fp = A.fireflies.geometry.attributes.position;
    for (let i = 0; i < A.flyData.length; i++) {
      const d = A.flyData[i];
      const x = d.x + Math.sin(elapsed * 0.5 * d.sp + d.ph) * 3.4;
      const y = d.y + Math.sin(elapsed * 0.8 * d.sp + d.ph * 1.7) * 1.1;
      const z = d.z + Math.cos(elapsed * 0.43 * d.sp + d.ph) * 3.4;
      const rx = x + playerPos.x, rz = z + playerPos.z;
      const ry = heightAt(rx, rz) + y;
      fp.setXYZ(i, rx, ry, rz);
    }
    fp.needsUpdate = true;

    const lp = A.leaves.geometry.attributes.position;
    for (let i = 0; i < A.leafData.length; i++) {
      const d = A.leafData[i];
      d.x += Math.sin(elapsed * 0.7 + d.ph) * 0.02 + d.vx * dt * 0.6;
      d.y += d.vy * dt + Math.sin(elapsed * 1.6 + d.ph) * 0.004;
      d.z += d.vz * dt + Math.cos(elapsed * 0.5 + d.ph) * 0.02;
      if (d.y < -1) d.y = 20 + Math.random() * 6;
      lp.setXYZ(i, d.x + playerPos.x, playerPos.y + d.y, d.z + playerPos.z);
    }
    lp.needsUpdate = true;

    const dp = A.dust.geometry.attributes.position;
    for (let i = 0; i < A.dustData.length; i++) {
      const d = A.dustData[i];
      const x = d.x + Math.sin(elapsed * 0.22 * d.sp + d.ph) * 2.6;
      const y = d.y + Math.sin(elapsed * 0.31 * d.sp + d.ph * 1.4) * 1.3;
      const z = d.z + Math.cos(elapsed * 0.19 * d.sp + d.ph) * 2.6;
      dp.setXYZ(i, playerPos.x + x, playerPos.y + y, playerPos.z + z);
    }
    dp.needsUpdate = true;

    const ep = A.embers.geometry.attributes.position;
    for (let i = 0; i < A.emberData.length; i++) {
      const e = A.emberData[i];
      e.y += e.vy * dt;
      if (e.y > ALTAR_Y + 15) { e.y = ALTAR_Y + 0.4; e.x = ALTAR.x + (Math.random() * 2 - 1) * 13; e.z = ALTAR.z + (Math.random() * 2 - 1) * 13; }
      ep.setXYZ(i, e.x + Math.sin(elapsed * 1.3 + e.ph) * 0.8, e.y, e.z + Math.cos(elapsed * 1.1 + e.ph) * 0.8);
    }
    ep.needsUpdate = true;

    if (this.altar.barrier.visible) {
      this.altar.barrierMat.uniforms.uTime.value = elapsed;
      this.altar.runeDisc.rotation.z = elapsed * 0.12;
    }
    this.altar.groundRune.rotation.z = -elapsed * 0.03;
  }
}
