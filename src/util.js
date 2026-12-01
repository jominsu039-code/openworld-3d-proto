import * as THREE from 'three';

/* ═══════════════════════════════════════════════════════════════
   기하 유틸 — 병합 · 곡면 지붕 · 판금 · 노이즈 변형
   ═══════════════════════════════════════════════════════════════ */

/* 정적 그룹을 재질별 메쉬 몇 개로 병합 (드로우콜 절감) */
export function mergeGroup(root, { castShadow = true, receiveShadow = true } = {}) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map();
  const picked = [];
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh) return;
    if (o.userData.noMerge) return;
    if (Array.isArray(o.material)) return;
    picked.push(o);
  });
  for (const o of picked) {
    let g = o.geometry;
    g = g.index ? g.toNonIndexed() : g.clone();
    const keep = ['position', 'normal', 'uv'];
    if (o.material.vertexColors) keep.push('color');
    for (const name of Object.keys(g.attributes)) {
      if (!keep.includes(name)) g.deleteAttribute(name);
    }
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    }
    const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    g.applyMatrix4(m);
    const key = o.material.uuid;
    if (!buckets.has(key)) buckets.set(key, { mat: o.material, geos: [] });
    buckets.get(key).geos.push(g);
    o.parent?.remove(o);
  }
  for (const { mat, geos } of buckets.values()) {
    const merged = mergeBufferGeometries(geos);
    for (const g of geos) g.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    root.add(mesh);
  }
  return root;
}

/* BufferGeometryUtils 없이 단순 병합 (position/normal/uv/color) */
export function mergeBufferGeometries(geos) {
  if (!geos.length) return null;
  if (geos.length === 1) return geos[0];
  const hasColor = geos.every((g) => !!g.attributes.color);
  let total = 0;
  for (const g of geos) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  const col = hasColor ? new Float32Array(total * 3) : null;
  let o3 = 0, o2 = 0;
  for (const g of geos) {
    const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv, c = g.attributes.color;
    pos.set(p.array.subarray(0, p.count * 3), o3);
    if (n) nor.set(n.array.subarray(0, n.count * 3), o3);
    if (u) uv.set(u.array.subarray(0, u.count * 2), o2);
    if (col && c) col.set(c.array.subarray(0, c.count * 3), o3);
    o3 += p.count * 3;
    o2 += p.count * 2;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (col) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}


/* 하위 트리를 재질별로 병합하되, 관절 그룹은 경계로 남긴다 */
export function mergeSubtree(group, keepGroups = [], opts = {}) {
  group.updateMatrixWorld(true);
  const keep = new Set(keepGroups);
  const buckets = new Map();
  const picked = [];
  const walk = (node) => {
    for (const child of node.children) {
      if (keep.has(child)) continue;
      if (child.isGroup) { walk(child); continue; }
      if (child.isMesh && !child.isInstancedMesh && !child.userData.noMerge && !Array.isArray(child.material)) picked.push(child);
    }
  };
  walk(group);
  if (window.__MERGE_DEBUG__) console.log('[mergeSubtree]', group.type, 'picked', picked.length);
  if (picked.length < 2) return group;
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  for (const o of picked) {
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    const attrs = ['position', 'normal', 'uv'];
    if (o.material.vertexColors) attrs.push('color');
    for (const name of Object.keys(g.attributes)) if (!attrs.includes(name)) g.deleteAttribute(name);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    const key = o.material.uuid;
    if (!buckets.has(key)) buckets.set(key, { mat: o.material, geos: [] });
    buckets.get(key).geos.push(g);
    o.parent.remove(o);
  }
  for (const { mat, geos } of buckets.values()) {
    const merged = mergeBufferGeometries(geos);
    for (const g of geos) g.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = opts.castShadow ?? true;
    mesh.receiveShadow = opts.receiveShadow ?? false;
    group.add(mesh);
  }
  return group;
}

/* 그룹의 직계 자식 메쉬만 병합 (관절 그룹은 건드리지 않음) */
export function mergeDirect(group, { castShadow = true, receiveShadow = true } = {}) {
  group.updateMatrixWorld(true);
  const kids = group.children.filter((o) => o.isMesh && !o.isInstancedMesh && !o.userData.noMerge && !Array.isArray(o.material));
  if (kids.length < 2) return group;
  const buckets = new Map();
  for (const o of kids) {
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    const keep = ['position', 'normal', 'uv'];
    if (o.material.vertexColors) keep.push('color');
    for (const name of Object.keys(g.attributes)) if (!keep.includes(name)) g.deleteAttribute(name);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.applyMatrix4(o.matrix);
    const key = o.material.uuid;
    if (!buckets.has(key)) buckets.set(key, { mat: o.material, geos: [] });
    buckets.get(key).geos.push(g);
    group.remove(o);
  }
  for (const { mat, geos } of buckets.values()) {
    const merged = mergeBufferGeometries(geos);
    for (const g of geos) g.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    group.add(mesh);
  }
  return group;
}


/* 정지 자세를 한 번 구워 재질별 메쉬 몇 개로 만든다 — 원거리 LOD 프록시 */
export function bakeMerged(group, { castShadow = false } = {}) {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const buckets = new Map();
  group.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh) return;
    if (Array.isArray(o.material)) return;
    if (!o.geometry) return;
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    const keep = ['position', 'normal', 'uv'];
    if (o.material.vertexColors) keep.push('color');
    for (const name of Object.keys(g.attributes)) if (!keep.includes(name)) g.deleteAttribute(name);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    const key = o.material.uuid;
    if (!buckets.has(key)) buckets.set(key, { mat: o.material, geos: [] });
    buckets.get(key).geos.push(g);
  });
  const out = new THREE.Group();
  for (const { mat, geos } of buckets.values()) {
    const merged = mergeBufferGeometries(geos);
    for (const g of geos) g.dispose();
    if (!merged) continue;
    const m = new THREE.Mesh(merged, mat);
    m.castShadow = castShadow;
    m.receiveShadow = false;
    m.userData.isProxy = true;
    out.add(m);
  }
  return out;
}

/* ── 기본 도형 ─────────────────────────────────────── */
export function box(w, h, d, mat, x = 0, y = 0, z = 0, ry = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.rotation.y = ry;
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
export function cyl(rt, rb, h, seg, mat, x = 0, y = 0, z = 0, open = false) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg, 1, open), mat);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
export function capsule(r, len, mat) {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 6, 12), mat);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
export function tube(points, radius, mat, radial = 6, tubular) {
  const curve = new THREE.CatmullRomCurve3(points);
  const g = new THREE.TubeGeometry(curve, tubular ?? Math.max(8, points.length * 2), radius, radial, false);
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
/* 판금 — 둥근 모서리 돌출로 갑주·기와 느낌 */
export function plate(w, h, t, mat, radius = 0.05) {
  const s = new THREE.Shape();
  const r = Math.min(radius, w * 0.45, h * 0.45);
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: t, bevelEnabled: true, bevelSize: Math.min(0.012, t * 0.4),
    bevelThickness: Math.min(0.012, t * 0.4), bevelSegments: 1, curveSegments: 4,
  });
  g.translate(0, 0, -t / 2);
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

/* ── 노이즈 ─────────────────────────────────────────── */
export function hash3(x, y, z) {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
}
export function valueNoise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const L = (a, b, t) => a + (b - a) * t;
  const c = (i, j, k) => hash3(xi + i, yi + j, zi + k);
  return L(
    L(L(c(0, 0, 0), c(1, 0, 0), u), L(c(0, 1, 0), c(1, 1, 0), u), v),
    L(L(c(0, 0, 1), c(1, 0, 1), u), L(c(0, 1, 1), c(1, 1, 1), u), v),
    w,
  );
}
/* 정점 노이즈 변형 — 바위·절벽 스컬프팅 */
export function displaceGeometry(geo, amp = 0.2, freq = 1.6, seed = 0) {
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = valueNoise3(v.x * freq + seed, v.y * freq + seed * 1.7, v.z * freq - seed * 0.5);
    const n2 = valueNoise3(v.x * freq * 2.7 - seed, v.y * freq * 2.7, v.z * freq * 2.7);
    v.multiplyScalar(1 + (n - 0.5) * amp * 2 + (n2 - 0.5) * amp * 0.7);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

/* ── 곡면 지붕 (동양식 처마) ─────────────────────────
   처마가 휘어 오르고, 용마루에서 내려올수록 완만해지는 곡선.
   W·D 는 처마 기준 반폭, H 는 용마루 높이, lift 는 처마 들림. */
export function curvedRoofSurface({ W = 6, D = 5, H = 3.0, lift = 1.1, ridge = 0.26, segU = 40, segV = 26, shrink = 0.55 }) {
  const pos = [];
  const uv = [];
  const idx = [];
  const P = (u, v) => {
    const a = Math.abs(u), b = Math.abs(v);
    const uf = Math.max(0, (a - ridge) / (1 - ridge));
    const s = Math.min(1, Math.max(b, uf));
    const profile = 1 - Math.pow(s, 1.5);
    let y = H * profile;
    // 처마 끝 들림 — 모서리로 갈수록 강하게
    const corner = Math.pow(a * b, 2.4);
    y += lift * (corner * Math.pow(s, 2.6) + 0.42 * Math.pow(b, 4.5) * Math.pow(a, 2.0));
    const spread = shrink + (1 - shrink) * Math.pow(s, 0.75);
    let x = u * W * spread + Math.sign(u) * lift * 0.22 * Math.pow(s * b, 4.0);
    let z = v * D * spread + Math.sign(v) * lift * 0.22 * Math.pow(s * a, 4.0);
    return [x, y, z, s];
  };
  for (let j = 0; j <= segV; j++) {
    const v = -1 + (2 * j) / segV;
    for (let i = 0; i <= segU; i++) {
      const u = -1 + (2 * i) / segU;
      const [x, y, z, s] = P(u, v);
      pos.push(x, y, z);
      uv.push(((u + 1) / 2) * (W / 0.62), s * (D / 0.62));
    }
  }
  const row = segU + 1;
  for (let j = 0; j < segV; j++) {
    for (let i = 0; i < segU; i++) {
      const a = j * row + i, b = a + 1, c = a + row, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();

  // 처마 둘레 점들 (장식 테두리·기와 끝)
  const loop = (fn, n = 64) => {
    const pts = [];
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const [x, y, z] = fn(t);
      pts.push(new THREE.Vector3(x, y, z));
    }
    return pts;
  };
  const eave = [];
  for (let k = 0; k < segU; k++) { const u = -1 + (2 * k) / segU; const [x, y, z] = P(u, 1); eave.push(new THREE.Vector3(x, y, z)); }
  for (let k = 0; k < segV; k++) { const v = -1 + (2 * k) / segV; const [x, y, z] = P(1, v); eave.push(new THREE.Vector3(x, y, z)); }
  for (let k = segU; k > 0; k--) { const u = -1 + (2 * k) / segU; const [x, y, z] = P(u, -1); eave.push(new THREE.Vector3(x, y, z)); }
  for (let k = segV; k > 0; k--) { const v = -1 + (2 * k) / segV; const [x, y, z] = P(-1, v); eave.push(new THREE.Vector3(x, y, z)); }

  // 용마루 선
  const ridgePts = [];
  for (let k = 0; k <= 24; k++) {
    const u = -ridge + (2 * ridge * k) / 24;
    const [x, y, z] = P(u, 0);
    ridgePts.push(new THREE.Vector3(x, y, z));
  }

  // 네 모서리 곡선 (취두 장식 방향)
  const corners = [
    [1, 1], [1, -1], [-1, 1], [-1, -1],
  ].map(([su, sv]) => {
    const pts = [];
    for (let k = 0; k <= 16; k++) {
      const s = k / 16;
      const u = su * (ridge + (1 - ridge) * s), v = sv;
      const [x, y, z] = P(u, v);
      pts.push(new THREE.Vector3(x, y, z));
    }
    return pts;
  });

  return { geo, eave, ridgePts, corners, P };
}

/* 지붕 밑면(천장) — 위 곡면을 아래로 오프셋해 뒤집은 것 */
export function curvedRoofSoffit(surface, drop = 0.34, segments = { segU: 40, segV: 26 }) {
  const src = surface.geo.attributes.position;
  const srcUv = surface.geo.attributes.uv;
  const count = src.count;
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = src.getX(i);
    pos[i * 3 + 1] = src.getY(i) - drop;
    pos[i * 3 + 2] = src.getZ(i);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(srcUv.array.slice(), 2));
  const idx = Array.from(surface.geo.index.array);
  for (let i = 0; i < idx.length; i += 3) { const t = idx[i]; idx[i] = idx[i + 2]; idx[i + 2] = t; }
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/* 곡면 위의 3D 텍스트 없이 — 금장 띠 (지붕 마감) */
export function bandAlong(points, radius, mat, closed = false) {
  const pts = closed ? [...points, points[0]] : points;
  return tube(pts, radius, mat, 5, pts.length * 2);
}
