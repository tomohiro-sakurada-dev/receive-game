// 黒竜の骨格と動き。形は持たず、骨の行列だけを毎コマ計算する。
// 初期姿勢を art/dragon.py に渡して彫り、同じ骨で動かす。
import * as THREE from 'three';
import { V, clamp, smooth, spline, spline1 } from './shape.js';

export const fnoise = t => { const i = Math.floor(t), f = t - i, h = n => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); }, u = f * f * (3 - 2 * f); return h(i) + (h(i + 1) - h(i)) * u; };
export const sig = t => (fnoise(t) - .5) * 1.4 + (fnoise(t * 2.3 + 31) - .5) * .5;
export const spr = (o, k, goal, w, z, dt) => { const s = o[k] ??= { x: goal, v: 0 }, n = Math.ceil(dt / .012), h = dt / n; for (let i = 0; i < n; i++) { s.v += (w * w * (goal - s.x) - 2 * z * w * s.v) * h; s.x += s.v * h; } return s.x; };
const key = (q, K) => { let i = 0; while (i < K.length - 1 && q >= K[i + 1][0]) i++; const a = K[i], b = K[Math.min(i + 1, K.length - 1)], t = b === a ? 0 : smooth(a[0], b[0], q); return a.slice(1).map((v, n) => v + (b[n + 1] - v) * t); };
const P = a => a.map(p => V(...p)), Y = V(0, 1, 0), X = V(1, 0, 0), Z = V(0, 0, 1);

// 尾の先 → 頭の付け根。低く構え、首は S 字に起こして前へ
export const SPINE = P([[9.5, .45, -13.5], [8, .5, -17], [3.4, 1.0, -17.4], [.6, 2.6, -12.8], [0, 4.9, -7.4], [0, 5.7, -2.8], [0, 6.5, 1.6], [0, 8.7, 4.7], [0, 10.3, 5.9], [0, 10.4, 8.0]]);
export const RAD = [.05, .22, .46, .8, 1.32, 1.3, 1.72, 1.02, .72, .6];
export const NS = 22;            // 背骨の骨の数
const RINGS = 126; export const HEAD = 1.28;   // 頭の倍率
export const LEGS = [
  { n: 'B', t: .44, hip: [1.0, .1, 0], pts: [[2.35, 3.7, -4.6], [2.5, 2.0, -8.0]], end: [2.7, .55, -6.3] },
  { n: 'F', t: .68, hip: [1.35, -.35, 0], pts: [[2.7, 4.5, .4], [2.9, 1.75, 2.0]], end: [2.95, .55, 3.0] }
];
const FING = [[9.6, 12.8, -4.2], [13.2, 6.6, -6.6], [11.6, .6, -8.6], [6.6, -2.6, -9.0]];

const segM = (a, e, front, out = new THREE.Matrix4()) => { const y = a.clone().sub(e).normalize(), z = front.clone().addScaledVector(y, -front.dot(y)).normalize(); return out.makeBasis(V().crossVectors(y, z), y, z).setPosition(a); };

export class Rig {
  constructor() {
    this.b = {}; this.C = []; this.T = []; this.S = []; this.U = []; for (let i = 0; i <= RINGS; i++) { this.C.push(V()); this.T.push(V()); this.S.push(V()); this.U.push(V()); }
    this.sp = SPINE.map(p => p.clone()); this.m = {}; this.body = V(); this.look = V(0, 3, 22); this.act = null; this.roar = this.atk = 0; this.mouth = V(); this.dir = V(0, 0, 1); this.hq = null; this.calm = false; this.wing = [];
    this.legLen = null; this.rest();
  }
  /** 何も動いていない初期姿勢。彫るときの基準 */
  rest() { this.calm = true; this.m = {}; this.act = null; this.wh = null; this.th = null; this.hq = null; this.look.set(0, 9, 60); this.update(0, .016); this.calm = false; this.restM = {}; for (const k in this.b) this.restM[k] = this.b[k].clone(); this.m = {}; this.wh = null; this.th = null; this.hq = null; }
  play(k) { this.act = { k, t: 0, d: { roar: 4.4, atk: 5.0, fly: 7.8 }[k] }; }

  plan(T, dt) {
    const g = { hx: 0, hy: 0, hz: 0, pitch: 0, roll: 0, jaw: .05, rear: 0, y: 0, z: 0, wing: [.78, 0, 0], w: 3, hot: 0, air: 0 }, a = this.act; this.roar = this.atk = 0; let imp = 0; if (this.calm) { g.wing = [0, 0, 0]; g.jaw = 0; return g; }
    this.gz ??= { t: 0, x: 0, y: 0, r: 0 }; this.gz.t -= dt; if (this.gz.t < 0) this.gz = { t: 2.4 + Math.random() * 3.6, x: (Math.random() - .5) * 2.6, y: -Math.random() * 2.6, r: (Math.random() - .5) * .24 };
    g.hx = this.gz.x; g.hy = this.gz.y - .8; g.roll = this.gz.r; g.hz = .4 - g.hy * .25;
    if (a) {
      const q = a.t += dt, p = q / a.d; g.roll = 0; g.hx = 0;
      if (a.k === 'roar') {
        [g.hy, g.hz, g.pitch, g.jaw, g.rear, g.wing[0], g.w] = key(q, [[0, -.8, 0, 0, .05, 0, .78, 4], [.9, 1.2, -2.8, -.1, .04, .06, 1, 3.6], [1.08, -1.6, 3.0, -.1, .5, .05, .1, 12], [2.8, -1.2, 2.4, -.05, .45, .05, .05, 5.5], [3.5, -.8, .3, 0, .12, 0, .6, 3], [4.4, -.8, .4, 0, .05, 0, .78, 3]]);
        this.roar = smooth(.98, 1.16, q) * smooth(3.4, 2.7, q); g.hx = Math.sin(clamp((q - 1.2) / 1.7) * 6.283) * 1.4 * this.roar; g.wing[1] = .16 * this.roar; g.hot = this.roar * .7; if (q > 1.06 && !a.i) { a.i = 1; imp = .7; }
      } else if (a.k === 'atk') { // 前脚を上げて立ち、剣を引き絞り、地面を叩き割る
        this.atk = Math.min(1, p);
        [g.hy, g.hz, g.pitch, g.jaw, g.rear, g.wing[0], g.wing[1], g.w, g.hot] = key(q, [[0, -.8, 0, 0, .05, 0, .78, 0, 4, 0], [1.3, .9, -2.6, .1, .1, .25, .1, .3, 3.4, .3], [1.62, 1.0, -3.0, .12, .14, .28, .05, .34, 4, .5], [1.82, -3.4, 2.6, -.1, .4, -.08, .15, -.55, 13, .8], [2.9, -2.8, 2.0, -.05, .28, -.03, .35, -.3, 4.5, .6], [3.9, -1, .3, 0, .06, 0, .7, 0, 2.8, 0], [5, -.8, .4, 0, .05, 0, .78, 0, 3, 0]]); if (q > 1.86 && !a.i) { a.i = 1; imp = 1.25; }
      } else {
        const H = 9.5; g.w = 6;
        if (q < .85) { g.y = -1.5 * smooth(0, .7, q); g.wing = [.1, .5 * smooth(.1, .8, q), 0]; g.hy = -1.4; g.w = 4.6; }
        else if (q < 5.6) { const c = q - .85, per = 1.18, ph = (c / per) % 1, n = Math.floor(c / per), down = ph < .36 ? smooth(0, .36, ph) : 1 - smooth(.42, 1, ph); g.wing = [0, .6 - 1.3 * down, .18 - .36 * down]; g.y = H * (1 - Math.exp(-c * 1.3)) + .8 * Math.sin((ph - .22) * 6.283) * clamp(c * 2); g.air = smooth(0, .3, c); g.w = 13; g.hy = -2 - .5 * Math.sin((ph - .1) * 6.283); g.hz = .6; if (this.flapN !== n && ph > .12) { this.flapN = n; imp = n ? .25 : .9; } }
        else if (q < 6.15) { const c = (q - 5.6) / .55; g.y = H * (1 - c * c); g.air = 1 - smooth(.8, 1, c); g.wing = [.5, .45, -.2]; g.w = 16; g.hy = -1.6; g.hz = 1; }
        else { [g.y, g.hy, g.wing[0], g.wing[1], g.jaw, g.w] = key(q, [[6.15, -2.3, -3.8, .1, -.4, .3, 16], [6.6, -1.8, -2.6, .3, -.15, .15, 4.6], [7.8, 0, -.8, .78, 0, .05, 2.6]]); if (!a.i) { a.i = 1; imp = 1.6; } }
      }
      if (a.t >= a.d) { this.act = null; this.flapN = -1; }
    }
    this.impact = Math.max(imp, (this.impact ?? 0) - dt * 1.5); if (imp > .5) this.shock = imp; return g;
  }

  update(T, dt) {
    dt = clamp(dt, .001, .05); const { sp, b } = this, M0 = this.m, calm = this.calm ? 0 : 1, g = this.plan(T, dt), n = sp.length - 1, B = this.body, S1 = t => sig(t) * calm;
    const cyc = (T * .25) % 1, br = this.breath = calm * (cyc < .38 ? smooth(0, .38, cyc) : 1 - smooth(.42, .95, cyc)), ro = this.roar;
    B.set(S1(T * .13) * .4, spr(M0, 'y', g.y, g.air || g.y ? 11 : 4, .8, dt), 0); this.rear = spr(M0, 'rear', g.rear, g.w * .8, .85, dt); this.airF = spr(M0, 'air', g.air, 9, 1, dt); this.legLag = spr(M0, 'leg', clamp(M0.y.v * .12, -1.5, 1.5), 5, .5, dt);
    const hx = spr(M0, 'hx', g.hx, g.w, .8, dt), hy = spr(M0, 'hy', g.hy, g.w, .78, dt), hz = spr(M0, 'hz', g.hz, g.w, .78, dt), pit = spr(M0, 'p', g.pitch, g.w * 1.15, .7, dt), roll = spr(M0, 'r', g.roll, 2.4, .8, dt), jaw = this.jawA = spr(M0, 'jaw', g.jaw, g.w * 1.7, .72, dt); this.hot = spr(M0, 'hot', g.hot, 6, 1, dt);
    const wg = [spr(M0, 'w0', g.wing[0], g.w * .8, .85, dt), spr(M0, 'w1', g.wing[1], Math.max(4, g.w * .9), .8, dt), spr(M0, 'w2', g.wing[2], 6, .8, dt)]; this.wh ??= [wg]; this.wa = (this.wa ?? 0) + dt; while (this.wa > .016) { this.wa -= .016; this.wh.unshift(wg); } this.wh[0] = wg; if (this.wh.length > 40) this.wh.length = 40; this.gust = clamp(Math.abs(M0.w1.v) * .2 + ro * .55 + .05);
    const TH = this.th ??= []; TH.unshift([S1(T * .21) + hx * -.1 + ro * Math.sin(T * 5) * .1, B.y, T]); if (TH.length > 170) TH.pop(); const lag = s => { for (const h of TH) if (T - h[2] >= s) return h; return TH[TH.length - 1]; };
    const hi = 4, piv = SPINE[hi]; // 後ろ脚を軸に、前半身が起き上がる
    for (let i = 0; i <= n; i++) {
      const s = SPINE[i], q = i / n, p = sp[i].copy(s), neck = smooth(.66, 1, q), tq = clamp((hi - i) / hi);
      if (i > hi) { const c = Math.cos(-this.rear), k = Math.sin(-this.rear), y = s.y - piv.y, z = s.z - piv.z; p.y = piv.y + y * c - z * k; p.z = piv.z + y * k + z * c; }
      const h = lag(tq * .8), amp = tq ** 1.4; p.x += h[0] * amp * 3.6 + B.x * (1 - tq); p.y += B.y * (1 - tq) + h[1] * tq * (1 - .15 * tq) + Math.max(0, lag(tq * .5)[0]) * amp * .8 - this.airF * amp * 1.2 + (i > 3 ? br * .12 * (1 - neck) : 0); if (tq > .1) p.y = Math.max(p.y, RAD[i] * .85 + .05);
      const nk = neck * neck, arc = Math.sin(neck * Math.PI); p.x += hx * nk + hx * .3 * arc + calm * clamp(this.look.x * .03, -.9, .9) * nk; p.y += hy * nk - hz * .16 * arc; p.z += hz * nk - hy * .16 * arc;
    }
    this.frames();
    for (let i = 0; i < NS; i++) { const k = Math.round(i / (NS - 1) * RINGS), sw = 1 + (Math.exp(-((((i / (NS - 1)) - .66) / .1) ** 2)) * (.045 * br + .06 * this.hot)); (b['s' + i] ??= new THREE.Matrix4()).makeBasis(this.S[k].clone().multiplyScalar(sw), this.U[k].clone().multiplyScalar(sw), this.T[k]).setPosition(this.C[k]); }
    // 頭
    const E = RINGS, hp = this.C[E].clone().addScaledVector(this.T[E], -.05), v2 = this.look.clone().sub(hp), face = calm * clamp((v2.dot(this.T[E]) / v2.length() + .35) * 1.6); v2.normalize().multiplyScalar(face * .8).addScaledVector(this.T[E], 1.02 - face * .8).normalize(); v2.y = clamp(v2.y, -.62, .5) - pit * .9; v2.add(hp);
    const goal = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(v2, hp, Y)); this.hq ??= goal.clone(); this.hq.slerp(goal, 1 - Math.exp(-dt * (g.w * .9 + 1.5))); const hq = this.hq.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(S1(T * 14) * .02 * ro, S1(T * 13 + 9) * .02 * ro, roll + S1(T * .3 + 5) * .05)));
    const H = (b.head ??= new THREE.Matrix4()).compose(hp, hq, V(1, 1, 1)); (b.jaw ??= new THREE.Matrix4()).copy(H).multiply(new THREE.Matrix4().makeRotationX(Math.max(0, jaw + br * .015 + ro * S1(T * 16) * .04)).setPosition(0, -.26 * HEAD, .05 * HEAD));
    this.mouth.set(0, -.3, 2.4).applyMatrix4(H); this.dir.set(0, -.1, 1).applyQuaternion(hq).normalize();
    this.legs(T); this.wings(T, S1);
  }
  at(t) { return Math.round(t * RINGS); }
  frames() {
    const { C, T, S, U, sp } = this; for (let i = 0; i <= RINGS; i++) spline(sp, i / RINGS, C[i]); for (let i = 0; i <= RINGS; i++) T[i].subVectors(C[Math.min(RINGS, i + 1)], C[Math.max(0, i - 1)]).normalize();
    const m = Math.round(.55 * RINGS), fix = (i, r) => { S[i].copy(r).addScaledVector(T[i], -r.dot(T[i])).normalize(); U[i].crossVectors(T[i], S[i]); }; fix(m, X); for (let i = m + 1; i <= RINGS; i++) fix(i, S[i - 1]); for (let i = m - 1; i >= 0; i--) fix(i, S[i + 1]);
  }
  legs(T) {
    const A = this.airF, sw = this.legLag; this.feet = [];
    for (const l of LEGS) for (const s of [1, -1]) {
      const i = this.at(l.t), hip = this.C[i].clone().addScaledVector(this.S[i], l.hip[0] * s).addScaledVector(this.U[i], l.hip[1]), rest = SPINE[Math.round(l.t * 9)], p = l.pts.map(q => V(q[0] * s, q[1], q[2])), e = V(l.end[0] * s, l.end[1], l.end[2]);
      const hang = v => V(v.x * .82, v.y, v.z).sub(rest).multiplyScalar(.86).add(hip).add(V(0, -.2 * sw, (rest.y - v.y) * (-.3 - .1 * sw)));
      if (l.n === 'F' && this.rear > .01) { const a = this.rear * (s > 0 ? 9.5 : 8); e.y += a; e.z += a * .22; p[1].y += a * 1.02; p[1].z += a * .1; p[0].y += a * .62; p[0].z -= a * .1; }
      if (!this.calm) for (const v of [...p, e]) v.lerp(hang(v), A);
      // 骨の長さを保つ：付け根から順に、もとの長さへ戻す（足先は地面を優先）
      const N = l.n + (s > 0 ? 'L' : 'R'), L0 = (this.legLen ??= {})[N] ??= [hip.distanceTo(p[0]), p[0].distanceTo(p[1]), p[1].distanceTo(e)]; for (let it = 0; it < 6; it++) { p[1].sub(e).setLength(L0[2]).add(e); p[0].sub(p[1]).setLength(L0[1]).add(p[1]); p[0].sub(hip).setLength(L0[0]).add(hip); p[1].sub(p[0]).setLength(L0[1]).add(p[0]); if (A > .5 || this.rear > .15) e.sub(p[1]).setLength(L0[2]).add(p[1]); }
      const fr = V(s * .25, 0, 1), J = [hip, p[0], p[1], e]; for (let k = 0; k < 3; k++) segM(J[k], J[k + 1], fr, this.b['l' + N + k] ??= new THREE.Matrix4());
      (this.b['l' + N + 3] ??= new THREE.Matrix4()).makeRotationFromEuler(new THREE.Euler(A * .9 + (l.n === 'F' ? clamp(this.rear * 1.6, -.1, .9) : 0), s * .2, 0, 'YXZ')).setPosition(e); this.feet.push(e);
    }
  }
  wings(T, S1) {
    const i = this.at(.7), sc = 1.12; [1, -1].forEach((s, wi) => {
      const N = s > 0 ? 'L' : 'R', base = this.C[i].clone().addScaledVector(this.S[i], s * .85).addScaledVector(this.U[i], 1.0), h = this.wh, at = n => h[Math.min(h.length - 1, Math.round(n))];
      const L = (x, y, z, lag) => { const g = at(lag * 9), up = clamp((at(lag * 9 + 4)[1] - g[1]) * -6), f = clamp(g[0] + up * .5), v = V(x * sc * (1 - .42 * f), y * sc * (1 - .16 * f), (z - 3.4 * f * lag) * sc); v.applyAxisAngle(Z, (g[1] - .3 * f) * (.55 + .5 * lag)).applyAxisAngle(X, g[2] * lag); v.x *= s; v.y += S1(T * .4 + s * 7 + lag) * .14; return v.add(base); };
      const E = L(3.2, 3.3, -2.2, .6), W = L(5.6, 7.9, -.2, .9), tips = FING.map((f, n) => L(f[0], f[1], f[2], 1.15 + n * .09)), mids = tips.map((t, n) => { const m = W.clone().lerp(t, .5); m.x += s * (.9 - n * .3); m.y += .5; m.z += .7; return m; });
      const f = V(s * .2, 0, 1); segM(base, E, f, this.b['w' + N + 0] ??= new THREE.Matrix4()); segM(E, W, f, this.b['w' + N + 1] ??= new THREE.Matrix4()); tips.forEach((t, n) => { segM(W, mids[n], f, this.b[`f${N}${n}0`] ??= new THREE.Matrix4()); segM(mids[n], t, f, this.b[`f${N}${n}1`] ??= new THREE.Matrix4()); });
      const ti = this.at(.46), tail = this.C[ti].clone().addScaledVector(this.S[ti], s * 1.15).addScaledVector(this.U[ti], .35), rm = base.clone().lerp(tail, .5); rm.x += s * .45; this.wing[wi] = { s, base, E, W, tips, mids, root: [base, rm, tail] };
    });
  }
}
/** 彫るための案内図。three.js 座標 */
export function guide() { const r = new Rig(), v = p => [+p.x.toFixed(4), +p.y.toFixed(4), +p.z.toFixed(4)], bones = {}; for (const k in r.restM) bones[k] = r.restM[k].elements.map(x => +x.toFixed(5)); const o = { headScale: HEAD, spine: [], bones, legs: {}, wings: r.wing.map(w => ({ s: w.s, base: v(w.base), E: v(w.E), W: v(w.W), tips: w.tips.map(v), mids: w.mids.map(v), root: w.root.map(v) })) }; r.update; for (let i = 0; i <= RINGS; i += 3) o.spine.push({ c: v(r.C[i]), s: v(r.S[i]), u: v(r.U[i]), t: v(r.T[i]), r: +spline1(RAD, i / RINGS).toFixed(4) }); return o; }
