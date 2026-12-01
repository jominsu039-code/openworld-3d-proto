import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* ═══════════════════════════════════════════════════════════════
   세계 좌표 · 지형 · 하늘 · 구조물 · 인스턴스 배치
   결정론적 노이즈로 생성. 지면 높이는 heightAt/groundHeight로 통일.
   ═══════════════════════════════════════════════════════════════ */

export const WORLD_SIZE = 640;
const HALF = WORLD_SIZE / 2;

export const TEMPLE = new THREE.Vector3(0, 0, 0);
export const ALTAR = new THREE.Vector3(0, 0, -135);
export const POND = new THREE.Vector3(62, 0, 46);
export const RUINS = new THREE.Vector3(-92, 0, 28);
export const BAMBOO = new THREE.Vector3(86, 0, 20);
export const SPAWN = new THREE.Vector3(0, 0, 17);

export const SUN_DIR = new THREE.Vector3(-0.44, 0.62, -0.66).normalize();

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
export const TEMPLE_FLOOR = PLATEAU_Y + 0.34;
export const DAIS_Y = ALTAR_Y + 0.66;
export const POND_Y = -1.4;

export function heightAt(x, z) {
  let h = fbm(x * 0.0042, z * 0.0042, 4) * 12.5 + fbm(x * 0.019, z * 0.019, 2) * 1.1;
  const rim = smoothstep(158, 330, Math.hypot(x, z));
  h += rim * (30 + Math.abs(fbm(x * 0.0075, z * 0.0075, 3)) * 56);
  const rTemple = Math.hypot(x, z);
  h = lerp(h, PLATEAU_Y, (1 - smoothstep(23, 34, rTemple)) );
  h = lerp(h, PLATEAU_Y, (1 - smoothstep(26, 128, rTemple)) * 0.86);
  const rAltar = Math.hypot(x, z + 135);
  h = lerp(h, ALTAR_Y, (1 - smoothstep(17, 29, rAltar)));
  h = lerp(h, ALTAR_Y, (1 - smoothstep(24, 74, rAltar)) * 0.72);
  const pd = Math.hypot(x - POND.x, z - POND.z);
  h -= (1 - smoothstep(6, 27, pd)) * 7.0;
  return h;
}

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
const _n = new THREE.Vector3();

/* 구조물 바닥 보정 */
export function groundHeight(x, z) {
  let y = heightAt(x, z);
  if (Math.hypot(x, z) < 20.6) y = Math.max(y, TEMPLE_FLOOR);
  const ad = Math.hypot(x - ALTAR.x, z - ALTAR.z);
  if (ad < 15.2) y = Math.max(y, DAIS_Y);
  else if (ad < 17.0) y = Math.max(y, ALTAR_Y + 0.34);
  return y;
}

/* ── 길 ─────────────────────────────────────────────── */
const PATH = [
  [[0, 46], [0, 19]],
  [[7, 9], [40, 11], [72, 15], [104, 25]],
  [[-7, 9], [-44, 15], [-78, 23], [-108, 35]],
  [[0, -17], [2, -58], [0, -103]],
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

/* ── 캔버스 텍스처 ───────────────────────────────────── */
function canvasOf(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}
function texOf(canvas, repeat = 1) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 4;
  return t;
}

export const TEX = {};

function makeTextures() {
  {
    // 사원 바닥 석판 (줄눈 + 얼룩 + 이끼)
    const c = canvasOf(256), g = c.getContext('2d');
    g.fillStyle = '#5f584c'; g.fillRect(0, 0, 256, 256);
    const rnd = mulberry32(8081);
    const N = 4, S = 256 / N;
    for (let yy = 0; yy < N; yy++) {
      for (let xx = 0; xx < N; xx++) {
        const inset = 3;
        const tint = 152 + rnd() * 42;
        g.fillStyle = `rgb(${Math.round(tint)},${Math.round(tint * 0.975)},${Math.round(tint * 0.9)})`;
        g.fillRect(xx * S + inset, yy * S + inset, S - inset * 2, S - inset * 2);
        for (let k = 0; k < 30; k++) {
          const px = xx * S + inset + rnd() * (S - inset * 2);
          const py = yy * S + inset + rnd() * (S - inset * 2);
          const r = 2 + rnd() * 10;
          g.fillStyle = `rgba(${Math.round(tint - 30)},${Math.round(tint - 26)},${Math.round(tint - 34)},${0.05 + rnd() * 0.1})`;
          g.beginPath(); g.arc(px, py, r, 0, Math.PI * 2); g.fill();
        }
        if (rnd() > 0.55) {
          g.fillStyle = `rgba(96,118,74,${0.08 + rnd() * 0.14})`;
          g.fillRect(xx * S + inset, yy * S + inset + rnd() * (S - 8), (S - inset * 2) * (0.3 + rnd() * 0.6), 2 + rnd() * 4);
        }
      }
    }
    TEX.paving = texOf(c, 9);
    TEX.paving.colorSpace = THREE.SRGBColorSpace;
  }
  {
    const c = canvasOf(256), g = c.getContext('2d');
    const img = g.createImageData(256, 256);
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        const n = fbm(x * 0.075, y * 0.075, 3) * 0.55 + fbm(x * 0.3, y * 0.3, 2) * 0.45;
        const v = clamp(220 + n * 46, 150, 255);
        const i = (y * 256 + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
        img.data[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    TEX.ground = texOf(c, 58);
    TEX.ground.colorSpace = THREE.SRGBColorSpace;
    // 같은 노이즈에서 노멀맵 생성 (미세 요철)
    const nc = canvasOf(256), ng = nc.getContext('2d');
    const nimg = ng.createImageData(256, 256);
    const hAt = (x, y) => fbm(((x + 256) % 256) * 0.075, ((y + 256) % 256) * 0.075, 3) * 0.6
      + fbm(((x + 256) % 256) * 0.3, ((y + 256) % 256) * 0.3, 2) * 0.4;
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        const dx = (hAt(x + 1, y) - hAt(x - 1, y)) * 3.2;
        const dy = (hAt(x, y + 1) - hAt(x, y - 1)) * 3.2;
        const len = Math.hypot(dx, dy, 1);
        const i = (y * 256 + x) * 4;
        nimg.data[i] = ((-dx / len) * 0.5 + 0.5) * 255;
        nimg.data[i + 1] = ((dy / len) * 0.5 + 0.5) * 255;
        nimg.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
        nimg.data[i + 3] = 255;
      }
    }
    ng.putImageData(nimg, 0, 0);
    TEX.groundNormal = texOf(nc, 58);
  }
  {
    const c = canvasOf(128), g = c.getContext('2d');
    g.clearRect(0, 0, 128, 128);
    const rnd = mulberry32(7717);
    for (let i = 0; i < 52; i++) {
      const x = 10 + rnd() * 108;
      const h = 36 + rnd() * 84;
      const w = 1.2 + rnd() * 1.9;
      const bend = (rnd() - 0.5) * 36;
      const lum = 88 + rnd() * 70;
      const grad = g.createLinearGradient(0, 128 - h, 0, 128);
      grad.addColorStop(0, `rgba(${lum + 14},${lum + 20},${lum - 30},0.5)`);
      grad.addColorStop(1, `rgba(${lum - 22},${lum - 2},${lum - 40},1)`);
      g.strokeStyle = grad; g.lineWidth = w; g.lineCap = 'round';
      g.beginPath(); g.moveTo(x, 128);
      g.quadraticCurveTo(x + bend * 0.4, 128 - h * 0.55, x + bend, 128 - h);
      g.stroke();
    }
    TEX.grass = texOf(c);
    TEX.grass.colorSpace = THREE.SRGBColorSpace;
  }
  {
    const c = canvasOf(128), g = c.getContext('2d');
    g.clearRect(0, 0, 128, 128);
    const rnd = mulberry32(30311);
    for (let i = 0; i < 30; i++) {
      const x = 6 + rnd() * 116, y = 4 + rnd() * 108;
      const ang = -1.0 + rnd() * 2.0;
      const len = 15 + rnd() * 26;
      const lum = 70 + rnd() * 56;
      g.save(); g.translate(x, y); g.rotate(ang);
      g.fillStyle = `rgba(${lum - 14},${lum + 22},${lum - 40},0.95)`;
      g.beginPath();
      g.moveTo(0, 0);
      g.quadraticCurveTo(len * 0.5, -4.2, len, 0.6);
      g.quadraticCurveTo(len * 0.5, 3.2, 0, 0);
      g.fill(); g.restore();
    }
    TEX.bambooLeaf = texOf(c);
    TEX.bambooLeaf.colorSpace = THREE.SRGBColorSpace;
  }
  {
    const c = canvasOf(128), g = c.getContext('2d');
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.3, 'rgba(255,255,255,0.5)');
    grad.addColorStop(0.65, 'rgba(255,255,255,0.14)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    TEX.glow = texOf(c);
    TEX.glow.wrapS = TEX.glow.wrapT = THREE.ClampToEdgeWrapping;
  }
  {
    const c = canvasOf(256), g = c.getContext('2d');
    g.clearRect(0, 0, 256, 256);
    const rnd = mulberry32(5150);
    for (let i = 0; i < 30; i++) {
      const x = 52 + rnd() * 152, y = 52 + rnd() * 152;
      const r = 24 + rnd() * 56;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, 'rgba(255,255,255,0.11)');
      grad.addColorStop(0.55, 'rgba(255,255,255,0.05)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    TEX.smoke = texOf(c);
    TEX.smoke.wrapS = TEX.smoke.wrapT = THREE.ClampToEdgeWrapping;
  }
  {
    const c = canvasOf(256), g = c.getContext('2d');
    const img = g.createImageData(256, 256);
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        const n = fbm(x * 0.035, y * 0.035, 4);
        const moss = Math.max(0, fbm(x * 0.014 + 13, y * 0.014 + 5, 3) * 1.6);
        const base = 186 + n * 30;
        const i = (y * 256 + x) * 4;
        img.data[i] = clamp(base - moss * 26, 110, 240);
        img.data[i + 1] = clamp(base + moss * 14, 110, 240);
        img.data[i + 2] = clamp(base - moss * 40, 100, 235);
        img.data[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    TEX.stone = texOf(c, 2);
    TEX.stone.colorSpace = THREE.SRGBColorSpace;
  }
  {
    // 원형 룬 문양 (제단 결계)
    const c = canvasOf(512), g = c.getContext('2d');
    g.clearRect(0, 0, 512, 512);
    g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.lineWidth = 2;
    for (let ring = 0; ring < 3; ring++) {
      g.beginPath(); g.arc(256, 256, 96 + ring * 58, 0, Math.PI * 2); g.stroke();
    }
    g.lineWidth = 1;
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      g.beginPath();
      g.moveTo(256 + Math.cos(a) * 100, 256 + Math.sin(a) * 100);
      g.lineTo(256 + Math.cos(a) * 300, 256 + Math.sin(a) * 300);
      g.stroke();
    }
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      g.save(); g.translate(256 + Math.cos(a) * 214, 256 + Math.sin(a) * 214);
      g.rotate(a + Math.PI / 2);
      g.strokeRect(-13, -20, 26, 40);
      g.beginPath(); g.moveTo(-13, -6); g.lineTo(13, -6); g.moveTo(0, -20); g.lineTo(0, 20); g.stroke();
      g.restore();
    }
    TEX.rune = texOf(c);
    TEX.rune.wrapS = TEX.rune.wrapT = THREE.ClampToEdgeWrapping;
  }
}

/* ── 재질 ───────────────────────────────────────────── */
export const MAT = {};
const uTime = { value: 0 };

function windMaterial(mat, strength, freq) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWind = uTime;
    shader.vertexShader = 'uniform float uWind;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       #ifdef USE_INSTANCING
         vec3 ipos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
       #else
         vec3 ipos = vec3(0.0);
       #endif
       float ph = uWind * ${freq.toFixed(2)} + ipos.x * 0.31 + ipos.z * 0.23;
       float amp = max(transformed.y, 0.0) * ${strength.toFixed(3)};
       transformed.x += sin(ph) * amp * 0.8;
       transformed.z += cos(ph * 0.77) * amp * 0.45;`
    );
  };
  mat.customProgramCacheKey = () => `wind_${strength}_${freq}`;
  return mat;
}

function makeMaterials() {
  MAT.terrain = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.97, metalness: 0.0, map: TEX.ground,
    normalMap: TEX.groundNormal, normalScale: new THREE.Vector2(0.55, 0.55),
  });
  MAT.stone = new THREE.MeshStandardMaterial({ color: 0xe8e2d6, map: TEX.stone, roughness: 0.92, metalness: 0.02 });
  MAT.stoneDark = new THREE.MeshStandardMaterial({ color: 0xb4aea2, map: TEX.stone, roughness: 0.95 });
  MAT.stoneWarm = new THREE.MeshStandardMaterial({ color: 0xf6ede0, map: TEX.stone, roughness: 0.9 });
  MAT.paving = new THREE.MeshStandardMaterial({ color: 0xd2c8b6, map: TEX.paving, roughness: 0.93 });
  MAT.pavingWarm = new THREE.MeshStandardMaterial({ color: 0xdfd4bf, map: TEX.paving, roughness: 0.9 });
  MAT.roofRidge = new THREE.MeshStandardMaterial({ color: 0x2f353a, roughness: 0.55, metalness: 0.25 });
  MAT.torii = new THREE.MeshStandardMaterial({ color: 0xa03d2c, roughness: 0.78 });
  MAT.lampGlow = new THREE.MeshStandardMaterial({ color: 0xe0aa54, emissive: 0xffb45a, emissiveIntensity: 1.8, roughness: 0.5 });
  MAT.wood = new THREE.MeshStandardMaterial({ color: 0x7d4a33, roughness: 0.8 });
  MAT.woodDark = new THREE.MeshStandardMaterial({ color: 0x3f2a22, roughness: 0.86 });
  MAT.roof = new THREE.MeshStandardMaterial({ color: 0x4c565f, roughness: 0.62, metalness: 0.16, side: THREE.DoubleSide });
  MAT.gold = new THREE.MeshStandardMaterial({ color: 0xbf9a54, roughness: 0.34, metalness: 0.85 });
  MAT.clothRed = new THREE.MeshStandardMaterial({ color: 0x8d3229, roughness: 0.9, side: THREE.DoubleSide });
  MAT.bark = new THREE.MeshStandardMaterial({ color: 0x4b3a2c, roughness: 0.95, flatShading: true });
  MAT.pine = new THREE.MeshStandardMaterial({ color: 0x3d5a3a, roughness: 0.94, flatShading: true });
  MAT.bamboo = new THREE.MeshStandardMaterial({ color: 0x78814f, roughness: 0.78 });
  MAT.bambooLeaf = windMaterial(new THREE.MeshStandardMaterial({
    map: TEX.bambooLeaf, transparent: true, alphaTest: 0.42, side: THREE.DoubleSide,
    color: 0xa8bd72, roughness: 0.9, depthWrite: true,
  }), 0.16, 1.25);
  MAT.grass = windMaterial(new THREE.MeshStandardMaterial({
    map: TEX.grass, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide,
    color: 0xb2bd7e, roughness: 0.95,
  }), 0.22, 2.1);
  MAT.rock = new THREE.MeshStandardMaterial({ color: 0x8a857b, roughness: 0.96, flatShading: true });
}

/* ── 정적 구조물 병합 (드로우콜 절감) ───────────────── */
function mergeStatic(group) {
  group.updateMatrixWorld(true);
  const byMat = new Map();
  const remove = [];
  group.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.userData.noMerge) return;
    let gg = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const name of Object.keys(gg.attributes)) {
      if (!['position', 'normal', 'uv'].includes(name)) gg.deleteAttribute(name);
    }
    if (!gg.attributes.normal) gg.computeVertexNormals();
    if (!gg.attributes.uv) {
      gg.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(gg.attributes.position.count * 2), 2));
    }
    gg.applyMatrix4(o.matrixWorld);
    const key = o.material.uuid;
    if (!byMat.has(key)) byMat.set(key, { mat: o.material, geos: [] });
    byMat.get(key).geos.push(gg);
    remove.push(o);
  });
  for (const o of remove) o.parent.remove(o);
  const merged = new THREE.Group();
  for (const { mat, geos } of byMat.values()) {
    const g = mergeGeometries(geos, false);
    for (const x of geos) x.dispose();
    if (!g) continue;
    const m = new THREE.Mesh(g, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    merged.add(m);
  }
  group.add(merged);
  return group;
}

/* ── 하늘 ───────────────────────────────────────────── */
function buildSky(scene) {
  const uniforms = {
    uSunDir: { value: SUN_DIR.clone() },
    uTime: uTime,
    uZenith: { value: new THREE.Color(0x3d739f) },
    uHorizon: { value: new THREE.Color(0xf0d3a5) },
    uHaze: { value: new THREE.Color(0xfae6c4) },
    uGround: { value: new THREE.Color(0x6e6a55) },
    uSunColor: { value: new THREE.Color(0xffd9a8) },
    uCloud: { value: new THREE.Color(0xf3e3c6) },
    uRidge1: { value: new THREE.Color(0x8b9aad) },
    uRidge2: { value: new THREE.Color(0x66798c) },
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
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      precision highp float;
      uniform vec3 uSunDir, uZenith, uHorizon, uHaze, uGround, uSunColor, uCloud, uRidge1, uRidge2;
      uniform float uTime;
      varying vec3 vDir;

      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
      float vnoise(vec2 p){
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      float fbm(vec2 p){
        float v = 0.0, a = 0.5;
        for(int i = 0; i < 5; i++){ v += a * vnoise(p); p *= 2.03; a *= 0.5; }
        return v;
      }

      void main(){
        vec3 dir = normalize(vDir);
        float y = dir.y;
        float t = pow(clamp(y, 0.0, 1.0), 0.42);
        vec3 col = mix(uHorizon, uZenith, t);
        col = mix(col, uHaze, smoothstep(0.15, -0.05, y) * 0.85);

        float sd = max(dot(dir, normalize(uSunDir)), 0.0);
        col += uSunColor * pow(sd, 24000.0) * 10.0;
        col += uSunColor * pow(sd, 160.0) * 0.85;
        col += uSunColor * pow(sd, 8.0) * 0.14;

        // 구름 — 얇은 층운 두 겹
        vec2 cuv = dir.xz / max(y, 0.09) * 0.38 + vec2(uTime * 0.005, uTime * 0.0016);
        float cl = fbm(cuv * 1.25);
        cl = smoothstep(0.56, 0.92, cl) * smoothstep(0.02, 0.22, y) * smoothstep(0.90, 0.30, y);
        vec3 cloudCol = mix(uCloud, uSunColor, pow(sd, 5.0) * 0.55);
        col = mix(col, cloudCol, cl * 0.42);
        float cl2 = smoothstep(0.68, 0.98, fbm(cuv * 3.4 + 9.0));
        col = mix(col, cloudCol * 1.05, cl2 * 0.16 * smoothstep(0.05, 0.32, y));

        // 원경 산맥 두 겹
        float az = atan(dir.z, dir.x);
        float r1 = fbm(vec2(az * 2.6, 11.0)) * 0.075 + 0.014;
        float b1 = smoothstep(r1, r1 - 0.013, y) * smoothstep(-0.01, 0.02, y);
        col = mix(col, uRidge1, b1 * 0.78);
        float r2 = fbm(vec2(az * 5.4 + 41.0, 3.0)) * 0.045 + 0.006;
        float b2 = smoothstep(r2, r2 - 0.008, y) * smoothstep(-0.01, 0.02, y);
        col = mix(col, uRidge2, b2 * 0.55);

        col = mix(col, uGround, smoothstep(0.0, -0.10, y));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), mat);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  scene.add(sky);

  // 태양 방향 조명
  const sun = new THREE.DirectionalLight(0xffdcb4, 3.4);
  sun.position.copy(SUN_DIR).multiplyScalar(160);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 420;
  const S = 62;
  sun.shadow.camera.left = -S; sun.shadow.camera.right = S;
  sun.shadow.camera.top = S; sun.shadow.camera.bottom = -S;
  sun.shadow.bias = -0.0009;
  sun.shadow.normalBias = 0.045;
  sun.shadow.radius = 2.2;
  scene.add(sun);
  scene.add(sun.target);

  const hemi = new THREE.HemisphereLight(0xc6dcf0, 0x7a6f58, 1.75);
  scene.add(hemi);

  const ambient = new THREE.AmbientLight(0xb4c4d4, 0.30);
  scene.add(ambient);

  const fill = new THREE.DirectionalLight(0xa8bdd4, 1.05);
  fill.position.set(0.5, 0.35, 0.75).multiplyScalar(100);
  scene.add(fill);
  scene.add(fill.target);

  return { sky, sun, hemi, fill, uniforms };
}

/* ── 지형 메쉬 ──────────────────────────────────────── */
function buildTerrain(scene) {
  const seg = 200;
  const step = WORLD_SIZE / seg;
  const n = seg + 1;

  // 높이 그리드를 한 번만 계산 (정점당 heightAt 1회)
  const H = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    const z = -HALF + j * step;
    for (let i = 0; i < n; i++) {
      H[j * n + i] = heightAt(-HALF + i * step, z);
    }
  }

  const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const normals = new Float32Array(pos.count * 3);

  const c = new THREE.Color();
  const cGrass = new THREE.Color(0x7d8c52);
  const cGrassDry = new THREE.Color(0xa19a64);
  const cDirt = new THREE.Color(0x907252);
  const cRock = new THREE.Color(0x968e7f);
  const cSand = new THREE.Color(0xa89a76);
  const cMoss = new THREE.Color(0x607745);

  for (let j = 0; j < n; j++) {
    const z = -HALF + j * step;
    for (let i = 0; i < n; i++) {
      const idx = j * n + i;
      const x = -HALF + i * step;
      const h = H[idx];
      pos.setY(idx, h);

      // 주변 높이로 법선
      const hL = H[j * n + Math.max(0, i - 1)];
      const hR = H[j * n + Math.min(n - 1, i + 1)];
      const hD = H[Math.max(0, j - 1) * n + i];
      const hU = H[Math.min(n - 1, j + 1) * n + i];
      let nx = hL - hR, ny = 2 * step, nz = hD - hU;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      normals[idx * 3] = nx; normals[idx * 3 + 1] = ny; normals[idx * 3 + 2] = nz;
      const slope = 1 - ny;

      const pd = pathDist(x, z);
      const pondD = Math.hypot(x - POND.x, z - POND.z);
      const tint = fbm(x * 0.03, z * 0.03, 3);
      c.copy(cGrass).lerp(cGrassDry, clamp(0.45 + tint * 0.5, 0, 1));
      c.lerp(cMoss, clamp(fbm(x * 0.011 + 20, z * 0.011, 3) * 1.1, 0, 0.55));
      const pathMask = 1 - smoothstep(1.5, 3.6 + tint * 1.2, pd);
      c.lerp(cDirt, pathMask * 0.86);
      c.lerp(cRock, smoothstep(0.30, 0.60, slope));
      if (pondD < 30) c.lerp(cSand, (1 - smoothstep(9, 28, pondD)) * 0.85);
      const templeD = Math.hypot(x, z);
      if (templeD < 40) c.lerp(cDirt, (1 - smoothstep(24, 40, templeD)) * 0.55);
      if (h > 20) c.lerp(cRock, smoothstep(20, 34, h) * 0.6);

      const shade = 0.78 + (fbm(x * 0.085, z * 0.085, 2) * 0.5 + 0.5) * 0.34;
      colors[idx * 3] = c.r * shade;
      colors[idx * 3 + 1] = c.g * shade;
      colors[idx * 3 + 2] = c.b * shade;
    }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.attributes.position.needsUpdate = true;

  const mesh = new THREE.Mesh(geo, MAT.terrain);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  scene.add(mesh);
  return mesh;
}

/* ── 구조물 헬퍼 ────────────────────────────────────── */
function box(w, h, d, mat, x, y, z, ry = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.rotation.y = ry;
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function cyl(rt, rb, h, seg, mat, x, y, z, ry = 0) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  m.position.set(x, y, z); m.rotation.y = ry;
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

function buildTemple(scene) {
  const g = new THREE.Group();
  const baseY = PLATEAU_Y;

  // 석조 단벽 (언덕 위 대지)
  g.add(cyl(20.7, 21.9, 5.4, 72, MAT.stone, 0, TEMPLE_FLOOR - 2.7, 0));
  g.add(cyl(20.9, 21.0, 0.34, 72, MAT.stoneWarm, 0, TEMPLE_FLOOR - 0.15, 0));

  // 돌 바닥 (2단)
  const floor1 = cyl(20.0, 20.7, 0.40, 72, MAT.paving, 0, baseY + 0.18, 0);
  floor1.receiveShadow = true;
  g.add(floor1);
  const floor2 = cyl(16.4, 17.0, 0.28, 64, MAT.pavingWarm, 0, baseY + 0.50, 0);
  g.add(floor2);
  // 중앙 문양
  const motifMat = new THREE.MeshStandardMaterial({ color: 0x7d7263, roughness: 0.8 });
  const motif = new THREE.Mesh(new THREE.RingGeometry(7.2, 7.9, 72), motifMat);
  motif.rotation.x = -Math.PI / 2;
  motif.position.set(0, TEMPLE_FLOOR + 0.012, 0);
  motif.receiveShadow = true;
  g.add(motif);
  const motif2 = new THREE.Mesh(new THREE.RingGeometry(4.0, 4.16, 64), motifMat);
  motif2.rotation.x = -Math.PI / 2;
  motif2.position.set(0, TEMPLE_FLOOR + 0.012, 0);
  g.add(motif2);

  // 계단 (남쪽)
  for (let i = 0; i < 5; i++) {
    const w = 12 - i * 0.5;
    g.add(box(w, 0.30, 1.4, MAT.paving, 0, baseY - 0.02 + i * 0.115, 20.4 + i * 1.3));
  }

  // 난간 — 12기둥 + 가로대
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + Math.PI / 12;
    if (Math.abs(a - Math.PI / 2) < 0.3) continue; // 계단 자리 비움
    const x = Math.cos(a) * 18.4, z = Math.sin(a) * 18.4;
    g.add(box(0.34, 0.95, 0.34, MAT.stone, x, TEMPLE_FLOOR + 0.48, z, -a));
    g.add(box(0.5, 0.14, 0.5, MAT.stoneWarm, x, TEMPLE_FLOOR + 1.0, z, -a));
  }

  // 팔주
  const pillarGeo = new THREE.CylinderGeometry(0.66, 0.78, 5.8, 16);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const x = Math.cos(a) * 15.2, z = Math.sin(a) * 15.2;
    const p = new THREE.Mesh(pillarGeo, MAT.stoneWarm);
    p.position.set(x, TEMPLE_FLOOR + 2.9, z);
    p.castShadow = true; p.receiveShadow = true;
    g.add(p);
    g.add(box(1.8, 0.36, 1.8, MAT.stone, x, TEMPLE_FLOOR + 0.18, z));
    g.add(box(1.7, 0.32, 1.7, MAT.stoneDark, x, TEMPLE_FLOOR + 5.9, z, Math.PI / 4));
    // 주두
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.66, 0.34, 8), MAT.stone);
    cap.position.set(x, TEMPLE_FLOOR + 5.62, z);
    g.add(cap);
  }

  // 사당
  const shrine = new THREE.Group();
  shrine.position.set(0, TEMPLE_FLOOR, -8.5);
  shrine.add(box(12.2, 0.75, 8.8, MAT.stoneDark, 0, 0.37, 0));
  shrine.add(box(11.0, 3.6, 7.4, MAT.wood, 0, 2.55, 0));
  shrine.add(box(11.4, 0.36, 7.8, MAT.woodDark, 0, 4.32, 0));
  // 기둥
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      shrine.add(box(0.5, 3.7, 0.5, MAT.woodDark, sx * 5.2, 2.55, sz * 3.4));
    }
  }
  // 문
  shrine.add(box(4.8, 3.0, 0.24, MAT.woodDark, 0, 2.2, 3.76));
  shrine.add(box(0.16, 3.0, 0.32, MAT.gold, 0, 2.2, 3.82));
  shrine.add(box(5.2, 0.18, 0.4, MAT.gold, 0, 3.78, 3.8));
  // 지붕 (곡선 라테스 · 4면)
  const roofPts = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const r = 13.2 * Math.pow(1 - t, 0.88) + 0.30;
    const y = 5.2 * Math.pow(t, 1.12);
    roofPts.push(new THREE.Vector2(r, y));
  }
  const roofGeo = new THREE.LatheGeometry(roofPts, 4);
  const roof = new THREE.Mesh(roofGeo, MAT.roof);
  roof.rotation.y = Math.PI / 4;
  roof.position.set(0, 4.34, 0);
  roof.scale.set(1.0, 1.0, 0.80);
  roof.castShadow = true; roof.receiveShadow = true;
  shrine.add(roof);
  // 용마루 · 취두
  shrine.add(box(0.46, 0.42, 9.6, MAT.roofRidge, 0, 9.82, 0));
  for (const sz of [-1, 1]) {
    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.30, 0.9, 4), MAT.gold);
    fin.position.set(0, 10.25, sz * 4.8);
    fin.rotation.x = -sz * 0.45;
    shrine.add(fin);
  }
  // 처마 금장 · 모서리
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + k * Math.PI / 2;
    const cx = Math.cos(a) * 13.4, cz = Math.sin(a) * 13.4 * 0.80;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.20, 1.0, 4), MAT.gold);
    tip.position.set(cx, 4.9, cz);
    tip.rotation.z = -Math.cos(a) * 0.55;
    tip.rotation.x = Math.sin(a) * 0.55;
    shrine.add(tip);
  }
  // 등롱 (사당 입구 양옆)
  for (const sx of [-1, 1]) {
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 0.75, 8), MAT.lampGlow);
    lamp.position.set(sx * 2.9, 3.3, 4.2);
    shrine.add(lamp);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: TEX.glow, color: 0xffb066, transparent: true, opacity: 0.6,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    glow.position.set(sx * 2.9, 3.3, 4.3);
    glow.scale.setScalar(3.6);
    shrine.add(glow);
  }
  g.add(shrine);

  // 토리이 (남쪽 입구)
  const torii = new THREE.Group();
  torii.position.set(0, 0, 30);
  const ty = heightAt(0, 30);
  const postGeo = new THREE.CylinderGeometry(0.48, 0.58, 7.0, 12);
  for (const sx of [-3.6, 3.6]) {
    const p = new THREE.Mesh(postGeo, MAT.torii);
    p.position.set(sx, ty + 3.2, 0);
    p.castShadow = true; p.receiveShadow = true;
    torii.add(p);
    torii.add(box(0.95, 0.32, 0.95, MAT.stoneDark, sx, ty + 6.6, 0));
  }
  torii.add(box(10.0, 0.44, 0.55, MAT.torii, 0, ty + 6.2, 0));
  torii.add(box(8.6, 0.32, 0.38, MAT.torii, 0, ty + 5.4, 0));
  torii.add(box(1.6, 1.2, 0.22, MAT.woodDark, 0, ty + 5.8, 0));
  g.add(torii);

  // 석등
  const lanternSpots = [[6.4, 22.5], [-6.4, 22.5], [12.4, 12], [-12.4, 12], [14.6, -4], [-14.6, -4]];
  for (const [x, z] of lanternSpots) {
    const y = groundHeight(x, z);
    const L = new THREE.Group();
    L.position.set(x, y, z);
    L.add(cyl(0.58, 0.72, 0.32, 8, MAT.stoneDark, 0, 0.16, 0));
    L.add(cyl(0.22, 0.28, 1.45, 8, MAT.stoneWarm, 0, 1.05, 0));
    L.add(box(0.9, 0.34, 0.9, MAT.stone, 0, 1.88, 0));
    L.add(box(0.78, 0.66, 0.78, MAT.lampGlow, 0, 2.38, 0));
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.78, 0.55, 4), MAT.stone);
    cap.position.set(0, 2.95, 0); cap.rotation.y = Math.PI / 4;
    cap.castShadow = true;
    L.add(cap);
    g.add(L);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: TEX.glow, color: 0xffb066, transparent: true, opacity: 0.55,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    glow.position.set(x, y + 2.38, z);
    glow.scale.setScalar(4.4);
    g.add(glow);
  }

  // 화로
  for (const [x, z] of [[8.5, -16], [-8.5, -16]]) {
    const y = groundHeight(x, z);
    g.add(cyl(1.0, 0.78, 0.95, 12, MAT.stoneDark, x, y + 0.48, z));
    g.add(cyl(1.05, 1.0, 0.16, 12, MAT.gold, x, y + 0.96, z));
    const flame = new THREE.Sprite(new THREE.SpriteMaterial({
      map: TEX.glow, color: 0xff8a3a, transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    flame.position.set(x, y + 1.5, z);
    flame.scale.setScalar(2.8);
    g.add(flame);
  }

  // 사당 · 화로의 따뜻한 불빛
  const shrineLight = new THREE.PointLight(0xffa757, 22, 26, 1.8);
  shrineLight.position.set(0, TEMPLE_FLOOR + 3.2, -6.4);
  g.add(shrineLight);
  for (const [x, z] of [[8.5, -16], [-8.5, -16]]) {
    const fl = new THREE.PointLight(0xff8a3a, 9, 14, 2);
    fl.position.set(x, groundHeight(x, z) + 1.6, z);
    g.add(fl);
  }

  mergeStatic(g);
  scene.add(g);
  return g;
}

function buildRuins(scene) {
  const g = new THREE.Group();
  const rnd = mulberry32(9102);
  const base = RUINS;
  const cx = base.x, cz = base.z;

  // 무너진 석주들
  for (let i = 0; i < 12; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 6 + rnd() * 34;
    const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    const y = heightAt(x, z);
    const h = 2.0 + rnd() * 5.0;
    const c = cyl(0.55, 0.65, h, 10, rnd() > 0.5 ? MAT.stoneWarm : MAT.stone, x, y + h / 2 - 0.3, z, rnd() * 3);
    c.rotation.z = (rnd() - 0.5) * 0.12;
    g.add(c);
    if (rnd() > 0.45) g.add(box(1.6, 0.3, 1.6, MAT.stoneDark, x, y + h - 0.2, z, rnd() * 3));
  }
  // 아치
  {
    const y = heightAt(cx + 4, cz + 10);
    const arch = new THREE.Group();
    arch.position.set(cx + 4, y, cz + 10);
    arch.rotation.y = 0.4;
    arch.add(box(1.2, 7.0, 1.2, MAT.stone, -3.4, 3.5, 0));
    arch.add(box(1.2, 7.0, 1.2, MAT.stone, 3.4, 3.5, 0));
    arch.add(box(8.4, 1.1, 1.4, MAT.stoneWarm, 0, 7.4, 0));
    arch.add(box(1.5, 0.5, 1.5, MAT.gold, -3.4, 7.9, 0));
    arch.add(box(1.5, 0.5, 1.5, MAT.gold, 3.4, 7.9, 0));
    g.add(arch);
  }
  // 쓰러진 벽
  for (let i = 0; i < 5; i++) {
    const x = cx - 16 + i * 8 + (rnd() - 0.5) * 3;
    const z = cz - 14 + (rnd() - 0.5) * 6;
    const y = heightAt(x, z);
    const w = box(6.5, 0.9, 1.1, MAT.stoneDark, x, y + 0.42, z, (rnd() - 0.5) * 0.9);
    w.rotation.x = (rnd() - 0.5) * 0.14;
    g.add(w);
  }
  // 부러진 거대 석상 머리
  {
    const x = cx - 6, z = cz - 26;
    const y = heightAt(x, z);
    const head = new THREE.Mesh(new THREE.DodecahedronGeometry(2.2, 0), MAT.stoneWarm);
    head.position.set(x, y + 1.4, z);
    head.rotation.set(0.4, 0.9, 0.2);
    head.castShadow = true; head.receiveShadow = true;
    g.add(head);
    g.add(box(0.7, 0.5, 0.7, MAT.stoneDark, x - 1.9, y + 2.1, z + 0.6, 0.4));
  }
  mergeStatic(g);
  scene.add(g);
  return g;
}

function buildAltar(scene) {
  const g = new THREE.Group();
  const cx = ALTAR.x, cz = ALTAR.z;

  // 제단 단
  g.add(cyl(17.4, 18.0, 0.7, 48, MAT.stoneDark, cx, ALTAR_Y + 0.15, cz));
  const d2 = cyl(14.6, 15.2, 1.0, 48, MAT.stone, cx, ALTAR_Y + 0.55, cz);
  g.add(d2);
  // 중앙 봉인석
  g.add(cyl(4.2, 4.8, 0.9, 24, MAT.stoneWarm, cx, DAIS_Y + 0.1, cz));
  const sealRing = new THREE.Mesh(new THREE.RingGeometry(4.8, 5.6, 48), new THREE.MeshStandardMaterial({ color: 0x8a8378, roughness: 0.8 }));
  sealRing.rotation.x = -Math.PI / 2;
  sealRing.position.set(cx, DAIS_Y + 0.012, cz);
  g.add(sealRing);

  // 오벨리스크 4기
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const x = cx + Math.cos(a) * 11.5, z = cz + Math.sin(a) * 11.5;
    const y = DAIS_Y;
    const ob = new THREE.Group();
    ob.position.set(x, y, z);
    ob.rotation.y = -a;
    ob.add(box(1.9, 0.5, 1.9, MAT.stoneDark, 0, 0.25, 0));
    ob.add(box(1.3, 6.2, 1.3, MAT.stone, 0, 3.4, 0));
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.94, 1.3, 4), MAT.stoneWarm);
    tip.position.set(0, 7.15, 0); tip.rotation.y = Math.PI / 4;
    tip.castShadow = true;
    ob.add(tip);
    // 룬
    const runeMat = new THREE.MeshStandardMaterial({ color: 0x1a1410, emissive: 0xff5c33, emissiveIntensity: 2.2, roughness: 0.5 });
    for (let k = 0; k < 3; k++) ob.add(box(0.22, 0.5, 0.06, runeMat, 0, 1.6 + k * 1.3, 0.68));
    g.add(ob);
  }

  // 봉인 결계 (실린더 셰이더)
  const barrierGeo = new THREE.CylinderGeometry(14.2, 14.2, 11, 64, 1, true);
  const barrierMat = new THREE.ShaderMaterial({
    transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: uTime, uColor: { value: new THREE.Color(0xff5533) }, uRune: { value: TEX.rune }, uOp: { value: 1 } },
    vertexShader: /* glsl */`
      varying vec2 vUv; varying vec3 vPos;
      void main(){ vUv = uv; vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uOp; uniform vec3 uColor; uniform sampler2D uRune;
      varying vec2 vUv; varying vec3 vPos;
      void main(){
        float v = vUv.y;
        vec2 ruv = vUv * vec2(2.0, 1.0) + vec2(uTime * 0.02, -uTime * 0.035);
        float rune = texture2D(uRune, fract(ruv)).r;
        float scan = smoothstep(0.42, 0.5, abs(fract(v * 3.0 - uTime * 0.22) - 0.5));
        float edge = smoothstep(0.0, 0.18, v) * smoothstep(1.0, 0.82, v);
        float a = (rune * 0.55 + scan * 0.14) * edge * uOp;
        a += pow(1.0 - abs(v - 0.02), 24.0) * 0.35 * uOp;
        gl_FragColor = vec4(uColor * (0.7 + rune * 0.7), a);
      }`,
  });
  const barrier = new THREE.Mesh(barrierGeo, barrierMat);
  barrier.position.set(cx, ALTAR_Y + 5.5, cz);
  barrier.renderOrder = 4;
  barrier.userData.noMerge = true;
  g.add(barrier);

  mergeStatic(g);
  scene.add(g);
  return { group: g, barrier, barrierMat };
}

/* ── 인스턴스 배치 ──────────────────────────────────── */
function buildInstanced(scene) {
  const rnd = mulberry32(20261201);
  const buckets = new Map();
  const push = (type, x, y, z, sx, sy, sz, ry, color) => {
    const q = (x < 0 ? 0 : 1) + (z < 0 ? 0 : 2);
    const key = `${type}|${q}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push({ x, y, z, sx, sy, sz, ry, color });
  };

  // 소나무
  const pineCount = 620;
  for (let i = 0; i < pineCount; i++) {
    const x = (rnd() * 2 - 1) * 285, z = (rnd() * 2 - 1) * 285;
    const dTemple = Math.hypot(x, z), dAltar = Math.hypot(x - ALTAR.x, z - ALTAR.z);
    if (dTemple < 34 || dAltar < 30) continue;
    if (pathDist(x, z) < 5.5) continue;
    if (Math.hypot(x - POND.x, z - POND.z) < 26) continue;
    if (Math.hypot(x - RUINS.x, z - RUINS.z) < 16) continue;
    const dens = fbm(x * 0.012 + 5, z * 0.012, 3);
    if (dens < -0.18 && rnd() > 0.35) continue;
    if (Math.hypot(x - BAMBOO.x, z - BAMBOO.z) < 55 && rnd() > 0.18) continue;
    const y = heightAt(x, z);
    const s = 0.72 + rnd() * 0.85;
    const ry = rnd() * Math.PI * 2;
    const tint = 0.8 + rnd() * 0.4;
    push('pineTrunk', x, y - 0.2, z, s, s, s, ry, new THREE.Color(0.62 * tint, 0.52 * tint, 0.42 * tint));
    push('pineCanopy', x, y - 0.2, z, s, s * (0.9 + rnd() * 0.3), s, ry, new THREE.Color(0.72 * tint, 0.92 * tint, 0.76 * tint));
  }

  // 대나무
  for (let i = 0; i < 760; i++) {
    const a = rnd() * Math.PI * 2, r = Math.pow(rnd(), 0.65) * 82;
    const x = BAMBOO.x + Math.cos(a) * r * 1.25, z = BAMBOO.z + Math.sin(a) * r;
    if (Math.hypot(x, z) < 36) continue;
    if (pathDist(x, z) < 4.0) continue;
    if (Math.hypot(x - POND.x, z - POND.z) < 25) continue;
    if (Math.abs(x) > 290 || Math.abs(z) > 290) continue;
    if (fbm(x * 0.03, z * 0.03, 2) < -0.35 && rnd() > 0.4) continue;
    const y = heightAt(x, z);
    const s = 0.75 + rnd() * 0.7;
    push('bambooStalk', x, y - 0.1, z, s, s, s, rnd() * 3, new THREE.Color(0.86 + rnd() * 0.2, 0.88 + rnd() * 0.16, 0.72 + rnd() * 0.2));
    push('bambooLeaf', x, y - 0.1, z, s, s, s, rnd() * 3, new THREE.Color(1, 1, 1));
  }

  // 바위
  for (let i = 0; i < 520; i++) {
    const x = (rnd() * 2 - 1) * 290, z = (rnd() * 2 - 1) * 290;
    if (Math.hypot(x, z) < 27) continue;
    if (Math.hypot(x - ALTAR.x, z - ALTAR.z) < 22) continue;
    if (pathDist(x, z) < 3.2) continue;
    const sl = slopeAt(x, z);
    if (sl < 0.06 && rnd() > 0.35) continue;
    const y = heightAt(x, z);
    const s = 0.55 + Math.pow(rnd(), 2.2) * 2.4;
    push('rock', x, y - s * 0.32, z, s * (0.8 + rnd() * 0.6), s * (0.55 + rnd() * 0.5), s * (0.8 + rnd() * 0.6), rnd() * 6, new THREE.Color(0.82 + rnd() * 0.26, 0.82 + rnd() * 0.2, 0.78 + rnd() * 0.2));
  }

  // 풀
  for (let i = 0; i < 9200; i++) {
    const x = (rnd() * 2 - 1) * 255, z = (rnd() * 2 - 1) * 255;
    if (pathDist(x, z) < 2.4) continue;
    if (Math.hypot(x, z) < 21.2) continue;
    if (Math.hypot(x - ALTAR.x, z - ALTAR.z) < 15) continue;
    if (Math.hypot(x - POND.x, z - POND.z) < 12) continue;
    const sl = slopeAt(x, z);
    if (sl > 0.42) continue;
    const y = heightAt(x, z);
    const s = 0.55 + rnd() * 0.75;
    push('grass', x, y - 0.06, z, s, s * (0.9 + rnd() * 0.7), s, rnd() * Math.PI, new THREE.Color(0.85 + rnd() * 0.35, 0.88 + rnd() * 0.28, 0.66 + rnd() * 0.3));
  }

  // 지오메트리
  const gTrunk = new THREE.CylinderGeometry(0.16, 0.34, 4.2, 6);
  gTrunk.translate(0, 2.1, 0);
  const gCanopy = new THREE.ConeGeometry(2.35, 2.9, 7);
  const canopies = [];
  for (let i = 0; i < 3; i++) {
    const c = gCanopy.clone();
    c.scale(1 - i * 0.23, 0.86 - i * 0.06, 1 - i * 0.23);
    c.translate(0, 3.4 + i * 1.55, 0);
    canopies.push(c);
  }
  const gPineCanopy = canopies[0];
  {
    // 병합
    const pos = [], nor = [], idx = [];
    let off = 0;
    for (const c of canopies) {
      const p = c.attributes.position, n = c.attributes.normal;
      for (let i = 0; i < p.count; i++) {
        pos.push(p.getX(i), p.getY(i), p.getZ(i));
        nor.push(n.getX(i), n.getY(i), n.getZ(i));
      }
      const ind = c.index ? c.index.array : null;
      if (ind) for (let i = 0; i < ind.length; i++) idx.push(ind[i] + off);
      else for (let i = 0; i < p.count; i++) idx.push(i + off);
      off += p.count;
    }
    gPineCanopy.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    gPineCanopy.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    gPineCanopy.setIndex(idx);
  }
  const gBambooStalk = new THREE.CylinderGeometry(0.038, 0.055, 8.4, 5);
  gBambooStalk.translate(0, 4.2, 0);
  const gBambooLeaf = new THREE.PlaneGeometry(3.2, 4.6);
  gBambooLeaf.translate(0, 4.9, 0);
  const gBambooLeaf2 = gBambooLeaf.clone();
  gBambooLeaf2.rotateY(Math.PI / 2);
  const gBambooLeaf3 = gBambooLeaf.clone();
  gBambooLeaf3.rotateY(Math.PI / 4);
  gBambooLeaf3.translate(0, 1.6, 0);
  gBambooLeaf3.scale(0.8, 0.8, 0.8);
  {
    const pos = [], nor = [], uv = [], idx = [];
    let off = 0;
    for (const c of [gBambooLeaf, gBambooLeaf2, gBambooLeaf3]) {
      const p = c.attributes.position, n = c.attributes.normal, u = c.attributes.uv;
      for (let i = 0; i < p.count; i++) {
        pos.push(p.getX(i), p.getY(i), p.getZ(i));
        nor.push(n.getX(i), n.getY(i), n.getZ(i));
        uv.push(u.getX(i), u.getY(i));
      }
      for (let i = 0; i < p.count; i++) idx.push(i + off);
      off += p.count;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    gBambooLeaf.userData.merged = g;
  }
  const leafGeo = gBambooLeaf.userData.merged;
  // 풀 지오메트리 (교차 3장)
  let grassGeo;
  {
    const planes = [];
    for (let i = 0; i < 3; i++) {
      const p = new THREE.PlaneGeometry(1.5, 1.25);
      p.translate(0, 0.62, 0);
      p.rotateY((i / 3) * Math.PI);
      planes.push(p);
    }
    const pos = [], uv = [], idx = [];
    let off = 0;
    for (const c of planes) {
      const p = c.attributes.position, u = c.attributes.uv;
      for (let i = 0; i < p.count; i++) {
        pos.push(p.getX(i), p.getY(i), p.getZ(i));
        uv.push(u.getX(i), u.getY(i));
      }
      for (let i = 0; i < p.count; i++) idx.push(i + off);
      off += p.count;
    }
    grassGeo = new THREE.BufferGeometry();
    grassGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    grassGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    grassGeo.setIndex(idx);
    grassGeo.computeVertexNormals();
  }
  const gRock = new THREE.IcosahedronGeometry(1, 0);
  {
    const p = gRock.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i));
      v.multiplyScalar(0.8 + hash2(i * 3.7, i * 1.3) * 0.5);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    gRock.computeVertexNormals();
  }

  const meshes = [];
  const dummy = new THREE.Object3D();
  const specs = {
    pineTrunk: { geo: gTrunk, mat: MAT.bark, shadow: true },
    pineCanopy: { geo: gPineCanopy, mat: MAT.pine, shadow: true },
    bambooStalk: { geo: gBambooStalk, mat: MAT.bamboo, shadow: true },
    bambooLeaf: { geo: leafGeo, mat: MAT.bambooLeaf, shadow: false },
    rock: { geo: gRock, mat: MAT.rock, shadow: true },
    grass: { geo: grassGeo, mat: MAT.grass, shadow: false },
  };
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

/* ── 물 · 안개 · 낙엽 ───────────────────────────────── */
function buildWater(scene) {
  const geo = new THREE.CircleGeometry(24.5, 48);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: {
      uTime: uTime,
      uShallow: { value: new THREE.Color(0x6e8f7d) },
      uDeep: { value: new THREE.Color(0x2c4a4a) },
      uSky: { value: new THREE.Color(0xd9c3a0) },
      uSunDir: { value: SUN_DIR.clone() },
    },
    vertexShader: /* glsl */`
      varying vec2 vUv; varying vec3 vPos;
      void main(){ vUv = uv; vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */`
      uniform float uTime; uniform vec3 uShallow, uDeep, uSky, uSunDir;
      varying vec2 vUv; varying vec3 vPos;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
      void main(){
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float w = noise(p * 7.0 + vec2(uTime * 0.16, uTime * 0.11)) * 0.5
                + noise(p * 16.0 - vec2(uTime * 0.24, uTime * 0.2)) * 0.5;
        vec3 col = mix(uDeep, uShallow, clamp(0.35 + w * 0.5, 0.0, 1.0));
        float ripple = smoothstep(0.72, 0.98, w);
        col += uSky * ripple * 0.35;
        float fres = pow(1.0 - clamp(r, 0.0, 1.0), 2.0);
        col = mix(col, uSky, fres * 0.32);
        float a = smoothstep(1.0, 0.72, r) * 0.9;
        gl_FragColor = vec4(col, a);
      }`,
  });
  const water = new THREE.Mesh(geo, mat);
  water.position.set(POND.x, POND_Y, POND.z);
  water.renderOrder = 2;
  scene.add(water);
  return water;
}

function buildAtmosphere(scene) {
  const rnd = mulberry32(4242);

  // 안개 덩어리
  const mists = [];
  for (let i = 0; i < 16; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: TEX.smoke, color: 0xd9d2c0, transparent: true,
      opacity: 0.10 + rnd() * 0.1, depthWrite: false, blending: THREE.NormalBlending,
    }));
    const x = (rnd() * 2 - 1) * 200;
    const z = (rnd() * 2 - 1) * 200;
    const y = heightAt(x, z) + 2 + rnd() * 7;
    sp.position.set(x, y, z);
    sp.scale.setScalar(45 + rnd() * 60);
    sp.userData = { baseX: x, baseY: y, baseZ: z, ph: rnd() * 6.28, sp: 0.5 + rnd() * 0.9 };
    mists.push(sp);
    scene.add(sp);
  }

  // 낙엽 (플레이어 주변을 따라다니는 점무리)
  const leafCount = 420;
  const pos = new Float32Array(leafCount * 3);
  const col = new Float32Array(leafCount * 3);
  const data = [];
  for (let i = 0; i < leafCount; i++) {
    data.push({
      x: (rnd() * 2 - 1) * 60, y: rnd() * 22, z: (rnd() * 2 - 1) * 60,
      vx: 0.3 + rnd() * 0.6, vy: -0.35 - rnd() * 0.5, vz: (rnd() - 0.5) * 0.4,
      ph: rnd() * 6.28, s: 0.6 + rnd() * 0.8,
    });
    const c = new THREE.Color().setHSL(0.09 + rnd() * 0.05, 0.42, 0.55 + rnd() * 0.2);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const leafMat = new THREE.PointsMaterial({
    size: 0.3, map: TEX.glow, vertexColors: true, transparent: true, opacity: 0.9,
    depthWrite: false, sizeAttenuation: true, alphaTest: 0.2,
  });
  const leaves = new THREE.Points(geo, leafMat);
  leaves.frustumCulled = false;
  scene.add(leaves);

  // 제단 불씨
  const emberCount = 90;
  const ep = new Float32Array(emberCount * 3);
  const edata = [];
  for (let i = 0; i < emberCount; i++) {
    edata.push({
      x: ALTAR.x + (rnd() * 2 - 1) * 13, y: ALTAR_Y + rnd() * 9, z: ALTAR.z + (rnd() * 2 - 1) * 13,
      vy: 0.5 + rnd() * 1.4, ph: rnd() * 6.28,
    });
  }
  const egeo = new THREE.BufferGeometry();
  egeo.setAttribute('position', new THREE.BufferAttribute(ep, 3));
  const embers = new THREE.Points(egeo, new THREE.PointsMaterial({
    size: 0.55, map: TEX.glow, color: 0xff8a4a, transparent: true, opacity: 0.85,
    depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
  }));
  embers.frustumCulled = false;
  scene.add(embers);

  return { mists, leaves, leafData: data, embers, emberData: edata };
}

/* ═══════════════════════════════════════════════════════ */
export class World {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    makeTextures();
    makeMaterials();

    scene.fog = new THREE.FogExp2(0xd3c3a6, 0.0023);

    const lights = buildSky(scene);
    this.lights = lights;
    this.sky = lights.sky;
    this.sun = lights.sun;

    this.terrain = buildTerrain(scene);
    this.temple = buildTemple(scene);
    this.ruins = buildRuins(scene);
    const altar = buildAltar(scene);
    this.altar = { ...altar, unlocked: false };
    this.instanced = buildInstanced(scene);
    this.water = buildWater(scene);
    this.atmo = buildAtmosphere(scene);

    // 구조물 충돌체 (원기둥 근사)
    this.colliders = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      this.colliders.push({ x: Math.cos(a) * 15.2, z: Math.sin(a) * 15.2, r: 1.0 });
    }
    this.colliders.push({ x: -3.6, z: 30, r: 0.75 }, { x: 3.6, z: 30, r: 0.75 });
    this.colliders.push({ x: 0, z: -8.5, r: 6.6 });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      this.colliders.push({ x: ALTAR.x + Math.cos(a) * 11.5, z: ALTAR.z + Math.sin(a) * 11.5, r: 1.5 });
    }
    this.colliders.push({ x: RUINS.x + 4 - 3.4, z: RUINS.z + 10, r: 1.0 });
    this.colliders.push({ x: RUINS.x + 4 + 3.4, z: RUINS.z + 10, r: 1.0 });
    this.colliders.push({ x: ALTAR.x, z: ALTAR.z, r: 5.0 });

    this.regions = [
      { id: 'temple', name: '시작 사원', x: 0, z: 0, r: 44 },
      { id: 'bamboo', name: '대나무 숲', x: BAMBOO.x, z: BAMBOO.z, r: 78 },
      { id: 'ruins', name: '고대 유적', x: RUINS.x, z: RUINS.z, r: 66 },
      { id: 'altar', name: '봉인된 제단', x: ALTAR.x, z: ALTAR.z, r: 52 },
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

  /* 원기둥 충돌에서 밀어내기 */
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
    uTime.value = elapsed;

    // 그림자 카메라를 플레이어에게 고정
    const sun = this.sun;
    sun.position.set(playerPos.x + SUN_DIR.x * 110, playerPos.y + SUN_DIR.y * 110 + 40, playerPos.z + SUN_DIR.z * 110);
    sun.target.position.set(playerPos.x, playerPos.y, playerPos.z);
    sun.target.updateMatrixWorld();

    // 하늘은 카메라를 따라 (무한 원경)
    this.sky.position.copy(camera.position);

    // 카메라 쪽 보조광 — 캐릭터·구조물이 역광에 묻히지 않게
    this.lights.fill.position.copy(camera.position).add(this._tmp.set(0, 12, 0));
    this.lights.fill.target.position.set(playerPos.x, playerPos.y + 1.2, playerPos.z);
    this.lights.fill.target.updateMatrixWorld();

    const A = this.atmo;
    for (const m of A.mists) {
      const u = m.userData;
      m.position.x = u.baseX + Math.sin(elapsed * 0.045 * u.sp + u.ph) * 18;
      m.position.z = u.baseZ + Math.cos(elapsed * 0.036 * u.sp + u.ph) * 18;
      m.material.opacity = 0.08 + Math.sin(elapsed * 0.25 + u.ph) * 0.03 + 0.04;
    }

    // 낙엽
    const lp = A.leaves.geometry.attributes.position;
    for (let i = 0; i < A.leafData.length; i++) {
      const d = A.leafData[i];
      d.x += Math.sin(elapsed * 0.7 + d.ph) * 0.02 + d.vx * dt * 0.6;
      d.y += d.vy * dt + Math.sin(elapsed * 1.6 + d.ph) * 0.004;
      d.z += d.vz * dt + Math.cos(elapsed * 0.5 + d.ph) * 0.02;
      // 플레이어 주변 래핑
      const rx = d.x + playerPos.x, rz = d.z + playerPos.z;
      if (d.y < -1) { d.y = 20 + Math.random() * 6; }
      lp.setXYZ(i, rx, playerPos.y + d.y, rz);
    }
    lp.needsUpdate = true;

    // 불씨
    const ep = A.embers.geometry.attributes.position;
    for (let i = 0; i < A.emberData.length; i++) {
      const e = A.emberData[i];
      e.y += e.vy * dt;
      if (e.y > ALTAR_Y + 13) { e.y = ALTAR_Y + 0.4; e.x = ALTAR.x + (Math.random() * 2 - 1) * 12; e.z = ALTAR.z + (Math.random() * 2 - 1) * 12; }
      ep.setXYZ(i, e.x + Math.sin(elapsed * 1.3 + e.ph) * 0.7, e.y, e.z + Math.cos(elapsed * 1.1 + e.ph) * 0.7);
    }
    ep.needsUpdate = true;

    if (this.altar.barrier.visible) {
      this.altar.barrierMat.uniforms.uTime.value = elapsed;
    }
  }
}
