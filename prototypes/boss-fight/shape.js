// 形づくりの道具。骨の線に沿って太さを変えた筒を張り、毎コマ曲げ直す。
import * as THREE from 'three';
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const smooth = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
export function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
/** 制御点を通るなめらかな線の上の点 */
export function spline(P, t, out) {
  const n = P.length - 1, f = clamp(t) * n, i = Math.min(n - 1, Math.floor(f)), k = f - i;
  const a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(n, i + 2)];
  return out.set(cr(a.x, b.x, c.x, d.x, k), cr(a.y, b.y, c.y, d.y, k), cr(a.z, b.z, c.z, d.z, k));
}
export function spline1(R, t) {
  const n = R.length - 1, f = clamp(t) * n, i = Math.min(n - 1, Math.floor(f));
  return Math.max(0.004, cr(R[Math.max(0, i - 1)], R[i], R[i + 1], R[Math.min(n, i + 2)], f - i));
}

/** 筒。pts は制御点、radii は太さ。wide/top/bottom で断面をつぶす。frames には各輪の向きが残る。 */
export class Tube {
  constructor(rings, seg, { cells = 14, belly = 0, wide = 1, top = 1, bottom = 1, mid = 0, upright = false } = {}) {
    Object.assign(this, { rings, seg, wide, top, bottom, mid, upright });
    const n = (rings + 1) * (seg + 1), g = this.geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(n * 3); this.nor = new Float32Array(n * 3); this.uv = new Float32Array(n * 2);
    const k = new Float32Array(n * 2), idx = [];
    for (let i = 0; i < n; i++) { k[i * 2] = cells; k[i * 2 + 1] = belly; }
    for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) {
      const a = i * (seg + 1) + j, b = a + 1, c = a + seg + 1, d = c + 1; idx.push(a, b, c, b, d, c);
    }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2));
    g.setAttribute('aK', new THREE.BufferAttribute(k, 2));
    g.setIndex(idx);
    this.C = []; this.T = []; this.S = []; this.U = []; this.R = [];
    for (let i = 0; i <= rings; i++) { this.C.push(V()); this.T.push(V()); this.S.push(V()); this.U.push(V()); this.R.push(0); }
    this.cos = []; this.sin = [];
    for (let j = 0; j <= seg; j++) { const a = -Math.PI / 2 + j / seg * Math.PI * 2; this.cos.push(Math.cos(a)); this.sin.push(Math.sin(a)); }
  }
  set(pts, radii, side = Tube.X) {
    const { rings, seg, C, T, S, U, R, pos, nor, uv } = this;
    for (let i = 0; i <= rings; i++) { spline(pts, i / rings, C[i]); R[i] = spline1(radii, i / rings); }
    for (let i = 0; i <= rings; i++) T[i].subVectors(C[Math.min(rings, i + 1)], C[Math.max(0, i - 1)]).normalize();
    const m = Math.round(this.mid * rings);
    const fix = (i, ref) => { S[i].copy(ref).addScaledVector(T[i], -ref.dot(T[i])); if (S[i].lengthSq() < 1e-5) S[i].set(T[i].y, -T[i].x, 0.01); S[i].normalize(); U[i].crossVectors(T[i], S[i]); };
    fix(m, side);
    for (let i = m + 1; i <= rings; i++) fix(i, S[i - 1]);
    for (let i = m - 1; i >= 0; i--) fix(i, S[i + 1]);
    if (this.upright) for (let i = 0; i <= rings; i++) { S[i].set(T[i].z, 0, -T[i].x).normalize(); U[i].crossVectors(T[i], S[i]); }
    let len = 0, p = 0, q = 0;
    for (let i = 0; i <= rings; i++) {
      if (i) len += C[i].distanceTo(C[i - 1]);
      const c = C[i], s = S[i], u = U[i], t = T[i], r = R[i], a = Math.max(0, i - 1), b = Math.min(rings, i + 1);
      const slope = (R[b] - R[a]) / Math.max(1e-4, C[b].distanceTo(C[a]));
      for (let j = 0; j <= seg; j++) {
        const co = this.cos[j], si = this.sin[j], w = r * this.wide, h = r * (si > 0 ? this.top : this.bottom);
        pos[p] = c.x + s.x * co * w + u.x * si * h; pos[p + 1] = c.y + s.y * co * w + u.y * si * h; pos[p + 2] = c.z + s.z * co * w + u.z * si * h;
        let nx = co / this.wide, ny = si / (si > 0 ? this.top : this.bottom); const l = 1 / Math.hypot(nx, ny, slope); nx *= l; ny *= l; const nz = -slope * l;
        nor[p] = s.x * nx + u.x * ny + t.x * nz; nor[p + 1] = s.y * nx + u.y * ny + t.y * nz; nor[p + 2] = s.z * nx + u.z * ny + t.z * nz;
        uv[q] = j / seg; uv[q + 1] = len; p += 3; q += 2;
      }
    }
    const A = this.geo.attributes; A.position.needsUpdate = A.normal.needsUpdate = A.uv.needsUpdate = true;
    return this;
  }
}
Tube.X = V(1, 0, 0);
export const tube = (pts, radii, rings = 14, seg = 8, o) => new Tube(rings, seg, { belly: -1, ...o }).set(pts, radii, o && o.side).geo;

/** 断面を並べて張る。st = [z, 半幅, 上, 下] */
export function loft(st, rings = 40, seg = 28, e = 0.85, cells = 12, shape) {
  const t = new Tube(rings, seg, { cells, belly: -1 }), P = t.pos, uv = t.uv; let p = 0, q = 0;
  for (let i = 0; i <= rings; i++) {
    const k = i / rings, g = c => { const R = st.map(s => s[c]), n = R.length - 1, f = k * n, a = Math.min(n - 1, Math.floor(f)); return cr(R[Math.max(0, a - 1)], R[a], R[a + 1], R[Math.min(n, a + 2)], f - a); };
    const z = g(0), w = Math.max(.01, g(1)), top = g(2), bot = g(3), my = (top + bot) / 2, h = Math.max(.01, (top - bot) / 2);
    for (let j = 0; j <= seg; j++) {
      const c = t.cos[j], s = t.sin[j]; let v = V(w * Math.sign(c) * Math.abs(c) ** e, my + h * Math.sign(s) * Math.abs(s) ** e, z);
      if (shape) shape(v, k, c, s);
      P[p++] = v.x; P[p++] = v.y; P[p++] = v.z; uv[q++] = j / seg; uv[q++] = z;
    }
  }
  t.geo.computeVertexNormals();
  const N = t.nor; for (let i = 0; i <= rings; i++) { const a = i * (seg + 1) * 3, b = a + seg * 3; for (let c = 0; c < 3; c++) N[a + c] = N[b + c] = (N[a + c] + N[b + c]) / 2; }
  return t.geo;
}

export function place(geo, m) { return geo.applyMatrix4(m); }
export function mirror(geo) {
  const g = geo.clone(), p = g.attributes.position.array, n = g.attributes.normal.array, x = g.index.array;
  for (let i = 0; i < p.length; i += 3) { p[i] *= -1; n[i] *= -1; }
  for (let i = 0; i < x.length; i += 3) { const a = x[i]; x[i] = x[i + 1]; x[i + 1] = a; }
  return g;
}
/** 同じ材質の部品をひとつにまとめて、描画回数を減らす */
export function merge(list) {
  const out = new THREE.BufferGeometry(), names = { position: 3, normal: 3, uv: 2, aK: 2 }; const idx = []; let base = 0;
  for (const g of list) { if (g.index) for (const i of g.index.array) idx.push(i + base); else for (let i = 0; i < g.attributes.position.count; i++) idx.push(i + base); base += g.attributes.position.count; }
  for (const k in names) { const a = new Float32Array(base * names[k]); let o = 0; for (const g of list) { const s = g.attributes[k], n = g.attributes.position.count * names[k]; if (s) a.set(s.array.subarray(0, n), o); o += n; } out.setAttribute(k, new THREE.BufferAttribute(a, names[k])); }
  out.setIndex(idx); return out;
}
function poly(tris) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tris.flat(2)), 3)); g.computeVertexNormals(); const n = g.attributes.position.count; g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2)); g.setAttribute('aK', new THREE.BufferAttribute(new Float32Array(n * 2), 2)); return g; }
/** 鱗の板。根元が原点、先が +Y、表が +Z */
export function plateGeo() {
  const L = [-.5, .32, 0], Rr = [.5, .32, 0], T = [0, 1.15, .1], B = [0, -.1, .02], M = [0, .36, .26], K = [0, .36, -.05];
  return poly([[B, Rr, M], [Rr, T, M], [T, L, M], [L, B, M], [Rr, B, K], [T, Rr, K], [L, T, K], [B, L, K]]);
}
/** 反った刃のような棘 */
export function spikeGeo() {
  const P = [], n = 5, ring = (y, z, w, d) => [[-w, y, z], [0, y, z + d], [w, y, z], [0, y, z - d]], S = [];
  for (let i = 0; i < n; i++) { const k = i / n; S.push(ring(k * 1.0, -.32 * k * k, .17 * (1 - k * .9), .30 * (1 - k * .8))); }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < 4; j++) { const a = S[i][j], b = S[i][(j + 1) % 4], c = S[i + 1][j], d = S[i + 1][(j + 1) % 4]; P.push([a, b, c].reverse().map(x => x), [b, d, c].reverse()); }
  const tip = [0, 1.08, -.40]; for (let j = 0; j < 4; j++) P.push([S[n - 1][(j + 1) % 4], S[n - 1][j], tip].reverse());
  const g = poly(P);
  // 面の向きを外へそろえる
  const p = g.attributes.position.array; for (let i = 0; i < p.length; i += 9) { const a = V(p[i], p[i + 1], p[i + 2]), b = V(p[i + 3], p[i + 4], p[i + 5]), c = V(p[i + 6], p[i + 7], p[i + 8]), m = a.clone().add(b).add(c).divideScalar(3), f = b.clone().sub(a).cross(c.clone().sub(a)), o = V(m.x, 0, m.z + .32 * m.y * m.y); if (f.dot(o) < 0) { for (let k = 0; k < 3; k++) { const s = p[i + 3 + k]; p[i + 3 + k] = p[i + 6 + k]; p[i + 6 + k] = s; } } }
  g.computeVertexNormals(); return g;
}
/** 剣。切っ先が +Y、鍔が原点 */
export function swordGeo(len = 5, w = .34) {
  const t = w * .28, a = [-w, 0, 0], b = [w, 0, 0], f = [0, 0, t], k = [0, 0, -t], h = len * .84, A = [-w * .72, h, 0], B = [w * .72, h, 0], F = [0, h, t * .8], K = [0, h, -t * .8], T = [0, len, 0];
  const G = [[a, b, f], [b, a, k]], q = (p, r, s, u) => G.push([p, r, s], [p, s, u]);
  q(a, f, F, A); q(f, b, B, F); q(b, k, K, B); q(k, a, A, K); G.push([A, F, T], [F, B, T], [B, K, T], [K, A, T]);
  const box = (x, y, z, dx, dy, dz) => { const g = new THREE.BoxGeometry(dx, dy, dz).toNonIndexed(); const p = g.attributes.position.array; for (let i = 0; i < p.length; i += 9) G.push([[p[i] + x, p[i + 1] + y, p[i + 2] + z], [p[i + 3] + x, p[i + 4] + y, p[i + 5] + z], [p[i + 6] + x, p[i + 7] + y, p[i + 8] + z]]); };
  box(0, -.06 * w * 4, 0, w * 4.4, w * .5, w * .7); box(0, -w * 2.3, 0, w * .55, w * 4, w * .55); box(0, -w * 4.5, 0, w * .9, w * .7, w * .9);
  return poly(G);
}
