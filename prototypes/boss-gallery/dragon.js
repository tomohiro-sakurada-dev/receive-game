// ラスボス候補のドラゴン。4体とも同じ骨組みの仕組みを使い、体型・頭・質感・技を変える。
import * as THREE from 'three';
import { V, clamp, smooth, rng, spline, Tube, tube, loft, mirror, merge, plateGeo, spikeGeo, swordGeo } from './shape.js';
import { skin, membrane, time } from './skin.js';

const Y = V(0, 1, 0), v1 = V(), v2 = V(), v3 = V(), v4 = V(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const P = a => a.map(p => V(...p));
const sphere = (r, x, y, z, sx = 1, sy = 1, sz = 1) => { const g = new THREE.SphereGeometry(r, 14, 10); g.scale(sx, sy, sz); g.translate(x, y, z); g.setAttribute('aK', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); return g; };

export const KINDS = {
  A: {
    glow: 0x9a4dff, body: { color: 0x14121c, tip: 0x4a4560, belly: 0x2a2338, metal: .35, rough: .5, amt: .75 }, plate: { color: 0x1a1824, tip: 0x5b5674, metal: .75, rough: .3 },
    horn: { color: 0x0c0b10, tip: 0x6d6880, metal: .5, rough: .3, style: 2 }, wing: { color: 0x1c1226, lit: 0x5a2488, amt: .22, tear: .16 }, eye: 0xc79bff,
    spine: P([[7.5, .35, -13], [5.6, .4, -14.6], [2.2, .8, -13.4], [.2, 2.2, -9.6], [0, 4.6, -5.4], [0, 6.2, -2.2], [0, 8.1, .6], [0, 10.6, 1.9], [0, 12.4, 2.6], [0, 13.2, 4.2]]),
    rad: [.05, .24, .5, .85, 1.35, 1.35, 1.75, .98, .72, .62], head: 1.0, legs: 'biped', plates: 'blade', wings: 1.12
  },
  B: {
    glow: 0xff5a12, body: { color: 0x1b1614, tip: 0x4a3a32, belly: 0x5a2410, metal: .05, rough: .85, amt: 2.0, style: 1, deep: .2 }, plate: { color: 0x1d1917, tip: 0x55463d, metal: .05, rough: .9, style: 1, amt: .5, deep: .12 },
    horn: { color: 0x2a211c, tip: 0x7a5c48, metal: .1, rough: .6, style: 2 }, wing: { color: 0x3a1408, lit: 0xd23a08, amt: .3, tear: .1 }, eye: 0xffc04a,
    spine: P([[-7, .5, -13], [-5, .5, -15], [-1.4, 1.0, -14], [0, 2.4, -9.8], [0, 4.6, -5.6], [0, 5.3, -1.6], [0, 6.2, 2.2], [0, 8.2, 5.0], [0, 9.2, 6.6], [0, 9.3, 8.4]]),
    rad: [.35, .5, .8, 1.35, 2.15, 2.3, 2.5, 1.65, 1.2, 1.0], head: 1.35, legs: 'quad', plates: 'rock', wings: .95
  },
  C: {
    glow: 0x6fe3ff, body: { color: 0x1d4a5c, tip: 0x9fd8d8, belly: 0xd9cfa8, metal: .45, rough: .3, amt: .9, size: .34 }, plate: { color: 0xb08a3a, tip: 0xffe3a0, metal: .85, rough: .28 },
    horn: { color: 0xb9ab84, tip: 0x5b4a2c, metal: .15, rough: .4, style: 2 }, mane: { color: 0xe9f3f2, tip: 0x5fb3c4, metal: .1, rough: .5 }, eye: 0xfff2a8,
    spine: P([[15, 16.5, -12], [9.5, 15, -13.5], [2, 17.6, -12.5], [-7, 17.4, -10.5], [-12, 12.4, -7.5], [-7.5, 7.4, -6], [.5, 6.6, -6.4], [8.4, 8.4, -6], [11.6, 5.4, -1.6], [7, 2.9, 2.2], [.4, 3.2, 1.8], [-4.4, 6.4, -.6], [-2.6, 10.6, -1.4], [0, 12.3, 1.4], [0, 11.2, 4.6]]),
    rad: [.05, .4, .66, .86, 1.0, 1.1, 1.18, 1.24, 1.28, 1.26, 1.2, 1.1, 1.0, .88, .74], head: 1.12, legs: 'claws', plates: 'fin', wings: 0
  },
  D: {
    glow: 0x35ffc0, body: { color: 0x0d1412, tip: 0x1c2a26, belly: 0x0d1412, metal: 0, rough: .8, amt: 2.6, size: .3 }, plate: { color: 0xb8ae98, tip: 0x4c4436, metal: 0, rough: .72, style: 2, amt: .7, deep: .1 },
    horn: { color: 0xa79c84, tip: 0x3a3226, metal: 0, rough: .7, style: 2, deep: .09 }, wing: { color: 0x18211e, lit: 0x2a7a64, amt: .14, tear: .42 }, eye: 0x8affe0,
    spine: P([[6.5, .5, -13.5], [4.4, .5, -15], [1.2, 1.0, -13.4], [0, 2.8, -9.4], [0, 5.0, -5.2], [0, 6.3, -1.8], [0, 7.9, 1.2], [0, 9.8, 3.4], [0, 10.7, 5.0], [0, 10.6, 6.8]]),
    rad: [.04, .1, .2, .32, .42, .46, .5, .36, .3, .3], head: 1.22, legs: 'quad', plates: 'bone', wings: 1.05, bone: 1
  }
};

export class Dragon {
  constructor(id) {
    const k = this.k = KINDS[id]; this.id = id; this.g = new THREE.Group(); this.roar = 0; this.atk = 0; this.look = V(0, 3, 20);
    const ks = k.body.glow = k.plate.glow = k.horn.glow = k.glow; void ks;
    this.mBody = skin(k.body); this.mPlate = skin({ ...k.plate, flat: k.plates !== 'bone' }); this.mHorn = skin(k.horn);
    this.mGlow = new THREE.MeshBasicMaterial({ color: new THREE.Color(k.eye).multiplyScalar(3.2) });
    this.sp = k.spine.map(p => p.clone()); const long = id === 'C';
    this.spine = new Tube(long ? 280 : 130, 30, { cells: long ? 26 : 30, belly: 1, wide: k.bone ? .9 : id === 'B' ? 1.12 : .94, top: 1, bottom: 1, mid: .55, upright: long });
    this.add(this.spine.geo, this.mBody);
    this.updaters = [];
    this.buildHead(); this.buildPlates(); this.buildLegs(); if (k.wings) this.buildWings(); if (k.bone) this.buildRibs(); if (long) this.buildMane(); if (id === 'A') this.buildGates();
    this.mouth = V(); this.dir = V(0, 0, 1); this.update(0, 0.016);
  }
  add(geo, mat, parent = this.g, shadow = true) { const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; m.receiveShadow = shadow; m.frustumCulled = false; parent.add(m); return m; }

  // ---- 頭 ----
  buildHead() {
    const { id, k } = this, H = this.head = new THREE.Group(); H.scale.setScalar(k.head * 1.25); this.g.add(H);
    const bone = k.bone, long = id === 'C', heavy = id === 'B', w = heavy ? 1.18 : long ? .95 : bone ? .92 : .9, L = long ? 1.06 : heavy ? .92 : 1.04;
    const st = [[-.7, .58, .5, -.5], [-.1, .74, .66, -.44], [.45, .84, .74, -.3], [.95, .66, .6, -.22], [1.45, .47, .38, -.2], [1.95, .42, .32, -.2], [2.4, .43, .35, -.22], [2.78, .33, .26, -.27], [2.98, .1, .0, -.34]].map(s => [s[0] * L, s[1] * w, s[2], s[3]]);
    const carve = (v, t, c, s) => { // 眼窩とほおをえぐり、鼻筋を立てる
      const ex = Math.abs(v.x), d = Math.hypot(v.z - .92 * L, v.y - .3) / .36; if (ex > .2) v.x *= 1 - (bone ? .5 : .24) * Math.exp(-d * d);
      const n = Math.hypot(v.z - 1.75 * L, v.y - .08) / .4; if (ex > .15) v.x *= 1 - (bone ? .38 : .14) * Math.exp(-n * n);
      if (s > 0) v.y += .1 * Math.max(0, 1 - ex * 5) * smooth(-.1, .9, v.z) * smooth(2.8, 2.0, v.z);
    };
    const skull = loft(st, 56, 36, bone ? .72 : .8, 26, carve), skinM = bone ? this.mPlate : heavy ? skin({ ...k.body, deep: .07, amt: 1.3 }) : this.mBody;
    const both = a => [a, mirror(a)], hard = [], soft = [skull], teeth = [], lowT = [];
    soft.push(...both(tube(P([[.34 * w, .5, 1.6 * L], [.62 * w, .66, 1.05], [.86 * w, .74, .45], [1.02 * w, .86, -.35]]), [.05, .17, .2, .05], 18, 8, { cells: 8 })));
    soft.push(...both(tube(P([[.36 * w, -.1, 2.1 * L], [.62 * w, -.06, 1.3], [.84 * w, .0, .5], [1.12 * w, .12, -.55]]), [.05, .15, .22, .05], 18, 8, { cells: 8 })));
    soft.push(...both(sphere(.13, .2 * w, .26, 2.62 * L, 1.1, .8, 1.5)));
    const horn = (pts, r, n = 26) => hard.push(...both(tube(P(pts), r, n, 9, { cells: 7 })));
    if (id === 'A') { // 冠のように並ぶ刃の角
      horn([[.42, .62, .1], [.72, 1.25, -.7], [.95, 1.7, -1.9], [.8, 2.5, -3.1]], [.27, .24, .16, .02]);
      horn([[.7, .42, -.1], [1.3, .7, -.9], [1.75, .75, -1.9], [1.8, 1.15, -2.8]], [.2, .17, .1, .015]);
      horn([[.72, -.05, -.2], [1.2, -.15, -.9], [1.5, -.35, -1.7]], [.15, .1, .01]); horn([[.18, .74, .5], [.24, 1.2, .1], [.26, 1.75, -.55]], [.12, .08, .01]);
    } else if (id === 'B') { // 前へ突き出す雄牛の角
      horn([[.62, .5, .05], [1.5, .95, -.35], [2.2, .85, .35], [2.35, .75, 1.5], [2.0, 1.05, 2.35]], [.4, .4, .32, .18, .02], 32);
      horn([[.75, .15, -.3], [1.4, .1, -.9], [1.9, .25, -1.6]], [.26, .18, .02]); horn([[.5, -.35, .2], [.95, -.7, -.1], [1.2, -1.2, .1]], [.16, .11, .01]);
      hard.push(tube(P([[0, .4, 2.35], [0, .75, 2.5], [0, 1.2, 2.35]]), [.2, .13, .01], 14, 8, { cells: 6 }));
    } else if (id === 'C') { // 枝分かれした鹿の角
      horn([[.34, .66, .15], [.6, 1.4, -.5], [.95, 2.0, -1.4], [1.05, 2.9, -2.2]], [.15, .13, .1, .015]);
      horn([[.62, 1.45, -.55], [.95, 1.75, -.35], [1.1, 2.2, -.3]], [.1, .07, .01], 12); horn([[.88, 1.9, -1.2], [1.35, 2.15, -1.3], [1.6, 2.6, -1.5]], [.09, .06, .01], 12); horn([[.98, 2.2, -1.65], [.85, 2.7, -1.5], [.9, 3.1, -1.45]], [.07, .05, .01], 10);
    } else { // 後ろへ流れる長い四本角
      horn([[.4, .58, .0], [.75, 1.0, -.9], [1.05, .9, -2.1], [1.0, 1.35, -3.3]], [.24, .2, .13, .015]); horn([[.66, .3, -.1], [1.35, .35, -.7], [1.8, -.1, -1.4], [1.75, -.75, -1.7]], [.22, .19, .12, .015]);
      horn([[.2, .72, .4], [.3, 1.05, .0], [.36, 1.2, -.6]], [.1, .07, .01]);
    }
    const r = rng(7), tooth = (x, y, z, l, up, out) => tube(P([[x, y, z], [x + out * .05, y + up * l * .55, z - .02], [x - out * .01, y + up * l, z - .1 * l]]), [l * .19, l * .13, .004], 6, 6, { cells: 0 });
    for (let i = 0; i < 13; i++) { const t = i / 12, z = (.85 + 1.98 * t) * L, x = (.6 - .22 * t - .16 * smooth(.85, 1, t)) * w, big = (i === 10 || i === 6) ? 2.1 : 1; teeth.push(...both(tooth(x, -.2, z, (.17 + .12 * r()) * big, -1, 1))); lowT.push(...both(tooth(x * .88, -.04, z - .08, (.15 + .1 * r()) * (i === 9 ? 2.2 : 1), 1, 1))); }
    this.add(merge(soft), skinM, H); this.add(merge(hard), this.mHorn, H);
    const mT = this.mTooth = new THREE.MeshStandardMaterial({ color: 0xe6dcc4, roughness: .35 }), mIn = new THREE.MeshStandardMaterial({ color: 0x3a0d10, roughness: .35 });
    this.add(merge(teeth), mT, H);
    this.add(merge(both(sphere(.13, .5 * w, .33, .98 * L, .55, .62, 1.25))), this.mGlow, H, false);
    // 下あご
    const J = this.jaw = new THREE.Group(); J.position.set(0, -.3, .0); H.add(J);
    const jl = loft([[-.35, .5, .12, -.2], [.1, .7 * w, .1, -.36], [.8, .56 * w, -.02, -.34], [1.6, .38 * w, -.04, -.26], [2.3, .34 * w, -.02, -.24], [2.68 * L, .2 * w, .02, -.18], [2.8 * L, .05, -.02, -.1]], 36, 24, .8, 18);
    const jh = []; for (const [x, z, l] of heavy ? [[.42, .7, .7], [.32, 1.5, .55], [.2, 2.3, .5]] : [[.4, .6, .5], [.26, 1.7, .32]]) jh.push(...both(tube(P([[x, -.2, z], [x * 1.25, -.2 - l * .6, z - .15], [x * 1.3, -.2 - l, z - .55]]), [.12, .08, .01], 10, 7, { cells: 6 })));
    this.add(jl, skinM, J); this.add(merge(jh), this.mHorn, J); this.add(merge(lowT), mT, J);
    if (!bone) this.add(tube(P([[0, .0, .2], [0, .08, 1.0], [0, .1, 1.7], [0, .16, 2.25]]), [.24, .24, .19, .03], 16, 10, { cells: 0, wide: 1.2 }), mIn, J);
    this.throat = this.add(sphere(.42, 0, -.12, .25, 1, .7, 1.2), new THREE.MeshBasicMaterial({ color: k.glow }), H, false);
    this.mouthLight = new THREE.PointLight(k.glow, 0, 40, 1.6); this.mouthLight.position.set(0, -.3, 3.2); H.add(this.mouthLight);
    if (long) { // なびく髭
      this.whisk = [1, -1].map(s => { const t = new Tube(34, 6, { cells: 0 }); this.add(t.geo, this.mWh ??= new THREE.MeshStandardMaterial({ color: 0xffdf96, roughness: .4, metalness: .5, emissive: 0x4a3206 })); return { t, s }; });
    }
  }

  // ---- 背の刃・岩・ひれ・背骨 ----
  buildPlates() {
    const { k, spine } = this, r = rng(3), L = this.plates = [], long = this.id === 'C', n = spine.rings;
    const put = (t, ang, w, l, d, tilt, roll = 0) => L.push({ t, ang, w, l, d, tilt, roll });
    if (k.plates === 'blade') {
      for (let i = 0; i < 46; i++) { const t = .06 + .9 * i / 45, b = Math.sin(t * Math.PI) ** .6, c = 1 + .5 * smooth(.5, .75, t) * smooth(.98, .8, t); put(t, 0, .8 * b, (.65 + (i % 2) * .5) * b * c * 1.35, .85, .75); }
      for (let i = 0; i < 40; i++) for (const s of [-1, 1]) for (const a of [.42, .84, 1.24]) { const t = .2 + .77 * (i + (a > .8 ? .5 : 0)) / 40; put(t, a * s, .62, .72, .8, .16); }
    } else if (k.plates === 'rock') {
      for (let i = 0; i < 30; i++) { const t = .05 + .9 * i / 29, b = Math.sin(t * Math.PI) ** .7; for (const s of [-1, 1]) put(t, s * .24, 1.5 * b, (1.3 + r()) * b * 1.35, 1.3, .8 + r() * .2, r() - .5); }
      for (let i = 0; i < 24; i++) for (const s of [-1, 1]) for (const a of [.62, 1.0, 1.4]) { const t = .2 + .76 * (i + r() * .6) / 24; put(t, a * s, 1.1 + r() * .6, 1.0 + r() * .5, 1.5, .2 + r() * .25, r() * .8 - .4); }
    } else if (k.plates === 'fin') {
      for (let i = 0; i < 110; i++) { const t = .02 + .93 * i / 109; put(t, 0, .5, .75 + .35 * Math.sin(i * 1.3) ** 2, 1, .55); }
    } else {
      for (let i = 0; i < 62; i++) { const t = .02 + .95 * i / 61, b = .35 + .75 * Math.sin(t * Math.PI) ** .7; put(t, 0, .75 * b, 1.15 * b, 1.2, .85); for (const s of [-1, 1]) put(t, s * 1.45, .5 * b, .8 * b, 1, .5); }
    }
    const spike = k.plates === 'blade' || k.plates === 'bone' || long, G = [];
    const mk = (geo, list, mat) => { if (!list.length) return; const m = new THREE.InstancedMesh(geo, mat, list.length); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; this.g.add(m); G.push({ m, list }); };
    mk(spike ? spikeGeo() : plateGeo(), L.filter(p => p.ang === 0 || k.plates === 'rock' || k.bone), long ? skin({ ...k.plate, glow: k.glow, flat: 1 }) : k.bone ? skin({ ...k.plate, flat: 1 }) : this.mPlate);
    if (k.plates === 'blade') mk(plateGeo(), L.filter(p => p.ang !== 0), this.mPlate);
    if (k.bone) { const v = L.filter(p => p.ang === 0).map(p => ({ ...p, vert: 1 })); const g = sphere(.5, 0, 0, 0, 1.05, .8, .62); mk(g, v, this.mPlate); }
    this.plateSets = G;
    this.updaters.push(() => { for (const { m, list } of G) { for (let i = 0; i < list.length; i++) { this.onSpine(list[i], M); m.setMatrixAt(i, M); } m.instanceMatrix.needsUpdate = true; } });
  }
  onSpine(p, out) {
    const s = this.spine, i = Math.round(p.t * s.rings), c = Math.sin(p.ang), a = Math.cos(p.ang), R = s.R[i];
    const n = v1.copy(s.S[i]).multiplyScalar(c).addScaledVector(s.U[i], a).normalize();
    if (p.vert) { const w = p.w * 1.35; out.makeBasis(v2.copy(s.S[i]).multiplyScalar(w), v3.copy(s.U[i]).multiplyScalar(w), v4.copy(s.T[i]).multiplyScalar(w)); return out.setPosition(s.C[i]); }
    const dir = v2.copy(s.T[i]).multiplyScalar(-Math.cos(p.tilt * 1.35)).addScaledVector(n, Math.sin(p.tilt * 1.35)).normalize();
    const x = v3.crossVectors(dir, n).normalize(); if (p.roll) x.applyAxisAngle(dir, p.roll);
    const z = v4.crossVectors(x, dir).normalize(), k = 1 + this.bristle * .25;
    out.makeBasis(x.multiplyScalar(p.w), dir.multiplyScalar(p.l * k), z.multiplyScalar(p.d));
    return out.setPosition(s.C[i].x + (s.S[i].x * c * s.wide + s.U[i].x * a) * R * .93, s.C[i].y + (s.S[i].y * c * s.wide + s.U[i].y * a) * R * .93, s.C[i].z + (s.S[i].z * c * s.wide + s.U[i].z * a) * R * .93);
  }
  at(t) { return Math.round(t * this.spine.rings); }

  // ---- 脚 ----
  buildLegs() {
    const { k, id } = this, L = this.legs = [], thin = k.bone ? .34 : 1;
    const leg = (o) => { for (const s of [1, -1]) { const t = new Tube(34, 18, { cells: k.bone ? 10 : id === 'B' ? 24 : id === 'A' ? 40 : 26 }); this.add(t.geo, k.bone ? this.mPlate : this.mBody); const f = new THREE.Group(); this.g.add(f); this.foot(f, o.fs * (id === 'B' ? 1.15 : 1), s); L.push({ ...o, s, tube: t, foot: f }); } };
    const R = a => a.map(x => x * thin);
    if (k.legs === 'biped') leg({ t: .47, hip: [.95, -.1, 0], pts: [[1.75, 3.7, 2.0], [1.95, 2.1, -1.7]], end: [2.2, .55, .2], r: [.95, .8, .5, .36, .3], fs: 1.05 });
    if (k.legs === 'quad') {
      const b = id === 'B' ? 1.25 : 1;
      leg({ t: .46, hip: [1.1 * thin ** .4, .1, 0], pts: [[2.7 * b, 3.4, -3.6], [2.7 * b, 1.7, -6.2]], end: [2.9 * b, .5, -4.4], r: R([1.15 * b, 1.3 * b, .7 * b, .5 * b, .5 * b]), fs: 1.0 * b });
      leg({ t: .7, hip: [1.2 * thin ** .4, -.3, 0], pts: [[2.9 * b, 4.4, .9], [3.1 * b, 2.0, 2.9]], end: [3.1 * b, .5, 3.4], r: R([1.2 * b, 1.1 * b, .66 * b, .5 * b, .48 * b]), fs: 1.0 * b, front: 1 });
    }
    if (k.legs === 'claws') { leg({ t: .5, float: 1, r: [.5, .5, .34, .25, .25], fs: .75 }); leg({ t: .755, float: 1, r: [.5, .5, .34, .25, .25], fs: .8, front: 1 }); }
    this.updaters.push((T) => {
      for (const l of L) {
        const i = this.at(l.t), S = this.spine, c = S.C[i];
        if (l.float) { // 宙に浮く龍の手足
          const r = S.R[i], sw = Math.sin(T * 1.3 + l.t * 9 + l.s) * .35, side = v1.copy(S.S[i]).multiplyScalar(l.s), dn = v2.copy(S.U[i]).multiplyScalar(-1), fw = S.T[i], at = (a, b, d) => c.clone().addScaledVector(side, a).addScaledVector(dn, b).addScaledVector(fw, d);
          const e = at(r + 1.7, 1.5 + sw, 1.5); l.tube.set([at(r * .6, .3, 0), at(r + .9, .7, -.7), at(r + 1.5, 1.6 + sw * .5, .2), at(r + 1.7, 1.55 + sw, 1.0), e], l.r);
          l.foot.position.copy(e); v3.copy(fw).multiplyScalar(.7).addScaledVector(dn, .5).add(e); l.foot.up.copy(S.U[i]); l.foot.lookAt(v3); continue;
        }
        const hip = c.clone().addScaledVector(S.S[i], l.hip[0] * l.s).addScaledVector(S.U[i], l.hip[1]);
        const p = l.pts.map(q => V(q[0] * l.s, q[1], q[2])), e = V(l.end[0] * l.s, l.end[1], l.end[2]);
        if (l.front && this.atk > 0 && id === 'B') { const a = Math.sin(clamp(this.atk * 1.3) * Math.PI) * (l.s > 0 ? 1.4 : 0); e.y += a; p[1].y += a; }
        l.tube.set([hip, p[0], p[0].clone().lerp(p[1], .62), p[1], e], l.r);
        l.foot.position.set(e.x, e.y - .1, e.z); l.foot.rotation.set(0, l.s * .18, 0);
      }
    });
  }
  foot(f, s, side) {
    const k = this.k, soft = [sphere(.55 * s, 0, -.05 * s, .1 * s, 1, .72, 1.15)], hard = [], claws = this.id === 'C', n = 4;
    for (let i = 0; i < n; i++) {
      const back = i === 3, a = back ? Math.PI : (i - 1) * .48, l = (back ? .75 : 1.25 - Math.abs(i - 1) * .12) * s, x = Math.sin(a), z = Math.cos(a), at = (d, y) => V(x * d * s, y * s, z * d * s), q = l / s;
      soft.push(tube([at(.2, .1), at(.55 * q, .3), at(q, .02)], [.3 * s, .27 * s, .2 * s], 12, 9, { cells: 8 }));
      hard.push(tube([at(q * .92, .08), at(q + .4, .16), at(q + .85, claws ? -.5 : -.38)], [.19 * s, .15 * s, .01], 12, 7, { cells: 6 }));
    }
    void side; this.add(merge(soft), k.bone ? this.mPlate : this.mBody, f); this.add(merge(hard), this.mHorn, f);
  }

  // ---- 翼 ----
  buildWings() {
    const k = this.k, mat = membrane(k.wing), N = 9, K = 9, F = [[8.6, 13.6, -3.4], [11.6, 7.4, -5.4], [9.8, 1.4, -7.0], [5.6, -1.8, -7.6]];
    this.wing = [1, -1].map(s => {
      const w = { s, arm: new Tube(34, 14, { cells: 18 }), fin: F.map(() => new Tube(22, 8, { cells: 8 })) }; const bm = k.bone ? this.mPlate : this.mBody;
      this.add(w.arm.geo, bm); w.fin.forEach(f => this.add(f.geo, k.bone ? this.mPlate : this.mHorn));
      const g = w.geo = new THREE.BufferGeometry(), n = 4 * (N + 1) * (K + 1), uv = new Float32Array(n * 2), ix = []; let o = 0;
      w.p = new Float32Array(n * 3);
      for (let f = 0; f < 4; f++) for (let i = 0; i <= N; i++) for (let j = 0; j <= K; j++) { const a = f * (N + 1) * (K + 1) + i * (K + 1) + j; uv[o++] = f + j / K * .999; uv[o++] = i / N; if (i < N && j < K) ix.push(a, a + 1, a + K + 1, a + 1, a + K + 2, a + K + 1); }
      g.setAttribute('position', new THREE.BufferAttribute(w.p, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(ix); this.add(g, mat);
      w.claw = this.add(spikeGeo().scale(1.3, 1.5, 1.3), this.mHorn); return w;
    });
    const Z = V(0, 0, 1), X = V(1, 0, 0);
    this.updaters.push(T => {
      const i = this.at(.67), S = this.spine, sc = k.wings, spread = this.roar, br = Math.sin(T * 1.1);
      for (const w of this.wing) {
        const base = S.C[i].clone().addScaledVector(S.S[i], w.s * S.R[i] * .7).addScaledVector(S.U[i], S.R[i] * .55);
        const L = (x, y, z, lag) => { const a = br * .055 * lag + spread * .2 * lag - this.atk * .12 * lag, v = V(x * sc, y * sc, z * sc); v.applyAxisAngle(Z, a - .1).applyAxisAngle(X, -spread * .12 * lag); v.x *= w.s * (1 + spread * .1); return v.add(base); };
        const E = L(3.0, 3.6, -1.6, .6), W = L(5.4, 8.2, -.2, .9);
        w.arm.set([base, base.clone().lerp(E, .55), E, E.clone().lerp(W, .5), W], k.bone ? [.3, .24, .28, .18, .22] : [.75, .62, .46, .34, .3].map(x => x * (this.id === 'B' ? 1.35 : 1)));
        const tips = F.map((f, n) => L(f[0], f[1], f[2] + Math.sin(T * 1.1 - .7 - n * .25) * .5, 1.15 + n * .06));
        const fp = tips.map((t, n) => { const m = W.clone().lerp(t, .5); m.x += w.s * (.9 - n * .3); m.y += .5; m.z += .7; return [W, m, t]; });
        w.fin.forEach((f, n) => f.set(fp[n], [.22, .15, .03].map(x => x * (k.bone ? .8 : 1.1))));
        const tail = S.C[this.at(.47)].clone().addScaledVector(S.S[this.at(.47)], w.s * S.R[this.at(.47)] * .8), root = [base, base.clone().lerp(tail, .5), tail]; root[1].x += w.s * .4;
        const bulge = E.clone().sub(W.clone().add(base).multiplyScalar(.5)); let o = 0; const a = V(), b = V();
        for (let f = 0; f < 4; f++) { const A = fp[f], B = f < 3 ? fp[f + 1] : root; for (let n = 0; n <= N; n++) for (let j = 0; j <= K; j++) {
          const t = j / K, q = 4 * t * (1 - t), s = n / N * (1 - q * .2 * n / N); spline(A, s, a); spline(B, s, b); a.lerp(b, t); if (f === 3) a.addScaledVector(bulge, q * (1 - s) ** 1.5);
          a.z -= q * s * (.75 + .3 * Math.sin(T * 1.6 + f + s * 3)); w.p[o++] = a.x; w.p[o++] = a.y; w.p[o++] = a.z; } }
        w.geo.attributes.position.needsUpdate = true; w.geo.computeVertexNormals();
        w.claw.position.copy(W); w.claw.rotation.set(.9, 0, -w.s * .2);
      }
    });
  }

  // ---- 骸の竜のあばらと魂の火 ----
  buildRibs() {
    const R = []; for (let i = 0; i < 11; i++) for (const s of [1, -1]) { const t = new Tube(18, 7, { cells: 8 }); this.add(t.geo, this.mPlate); R.push({ t, s, u: .475 + i * .024, k: Math.sin((i + 2.5) / 13 * Math.PI) }); }
    this.soul = this.add(new THREE.IcosahedronGeometry(1, 4), new THREE.ShaderMaterial({ uniforms: { uT: time, c: { value: new THREE.Color(this.k.glow) } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: 'varying vec3 n,e;uniform float uT;void main(){vec3 p=position*(1.+.16*sin(position.y*6.+uT*4.)*sin(position.x*5.+uT*3.));vec4 m=modelViewMatrix*vec4(p,1.);n=normalMatrix*normal;e=-m.xyz;gl_Position=projectionMatrix*m;}', fragmentShader: 'varying vec3 n,e;uniform vec3 c;void main(){float f=pow(max(0.,dot(normalize(n),normalize(e))),2.2);gl_FragColor=vec4(c*f*1.6,f);}' }), this.g, false);
    const pl = this.soulLight = new THREE.PointLight(this.k.glow, 60, 18, 1.7); this.g.add(pl);
    this.updaters.push(T => {
      const S = this.spine;
      for (const r of R) { const i = this.at(r.u), w = 1.75 * r.k * (1 + .04 * Math.sin(T * 1.1)), h = 2.7 * r.k, q = (a, b, c) => S.C[i].clone().addScaledVector(S.S[i], a * r.s).addScaledVector(S.U[i], b).addScaledVector(S.T[i], c); r.t.set([q(.2, .1, 0), q(w * .85, -.1, -.3), q(w, -h * .5, -.35), q(w * .7, -h * .88, .05), q(w * .14, -h, .5)], [.17, .19, .17, .13, .05]); }
      const i = this.at(.6); this.soul.position.copy(S.C[i]).addScaledVector(S.U[i], -1.25); this.soul.scale.setScalar(1.25 + .12 * Math.sin(T * 2.3) + this.roar * .5); pl.position.copy(this.soul.position); pl.intensity = 60 + 20 * Math.sin(T * 7) + this.roar * 160;
    });
  }

  // ---- 龍のたてがみ ----
  buildMane() {
    const r = rng(11), L = []; for (let i = 0; i < 190; i++) { const t = .86 + .135 * r(); L.push({ t, ang: (r() - .5) * 3.6, w: .32 + r() * .2, l: 1.3 + r() * 1.7, d: .5, tilt: .22 + r() * .3, ph: r() * 6 }); }
    for (let i = 0; i < 40; i++) L.push({ t: .012 + .05 * r(), ang: (r() - .5) * 5, w: .4, l: 1.4 + r() * 1.6, d: .5, tilt: .1 + r() * .25, ph: r() * 6 });
    const m = new THREE.InstancedMesh(spikeGeo(), skin({ ...this.k.mane, glow: this.k.glow }), L.length); m.castShadow = true; m.frustumCulled = false; this.g.add(m);
    this.updaters.push(T => { L.forEach((p, i) => { this.onSpine({ ...p, tilt: p.tilt + .13 * Math.sin(T * 2.4 + p.ph) + this.roar * .25 }, M); m.setMatrixAt(i, M); }); m.instanceMatrix.needsUpdate = true;
      this.head.updateWorldMatrix(true, false);
      for (const w of this.whisk) { const p = []; for (let i = 0; i < 6; i++) { const q = i / 5; p.push(this.head.localToWorld(V(w.s * (.35 + 2.6 * q ** .7), .15 - .9 * q + Math.sin(T * 1.8 - i * 1.1 + w.s) * .55 * q, 2.6 + .5 * Math.sin(q * 3) - 3.2 * q * q))); } this.g.worldToLocal; w.t.set(p, [.09, .07, .055, .04, .025, .006]); } });
  }

  // ---- 剣冠の黒竜：背に浮かぶ門と剣 ----
  buildGates() {
    this.gates = []; const c = this.k.glow, sg = swordGeo(4.6, .3), steel = new THREE.MeshStandardMaterial({ color: 0xc9c4dc, metalness: .95, roughness: .22, emissive: c, emissiveIntensity: .12, flatShading: true });
    const disc = new THREE.ShaderMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false, uniforms: { uT: time, c: { value: new THREE.Color(c) } }, vertexShader: 'varying vec2 v;void main(){v=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 v;uniform float uT;uniform vec3 c;void main(){float r=length(v),a=atan(v.y,v.x);float s=.5+.5*sin(a*3.+r*9.-uT*2.4);float ring=smoothstep(.12,.0,abs(r-.84));float e=ring*2.6+s*(1.-r)*.55;gl_FragColor=vec4(c*e*1.1+vec3(.01,.0,.02),smoothstep(.97,.9,r)*(.72+ring*.3));}' });
    for (let i = 0; i < 9; i++) { const g = new THREE.Group(), d = this.add(new THREE.CircleGeometry(1.55, 40), disc, g, false), s = this.add(sg, steel, g); s.rotation.x = Math.PI / 2; void d; this.g.add(g); this.gates.push({ g, s, a: (i - 4) / 4 }); }
    this.updaters.push(T => { for (const q of this.gates) { const a = q.a * 1.42, r = 12.6 + Math.abs(q.a) * .8; q.g.position.set(Math.sin(a) * r, 8.4 + Math.cos(a) * 9.6 + Math.sin(T * .9 + q.a * 5) * .25, -4.2 - Math.abs(q.a) * .8); v1.set(this.look.x * .4, 2, 15); q.g.lookAt(v1);
      const f = clamp((this.atk - .22 - Math.abs(q.a) * .22) * 4.2); q.s.position.z = -1.2 + .35 * Math.sin(T * 1.4 + q.a * 9) + smooth(0, .25, this.atk) * 1.6 + f * f * 27; q.s.visible = f < .98; q.g.scale.setScalar(1 + .15 * this.roar); } });
  }

  update(T, dt) {
    const { k, id, sp } = this, long = id === 'C', ro = this.roar, at = this.atk; this.bristle = ro + at * .4;
    const n = sp.length - 1, br = Math.sin(T * 1.1);
    for (let i = 0; i <= n; i++) {
      const b = k.spine[i], q = i / n, tail = smooth(.42, 0, q), neck = smooth(.68, 1, q), p = sp[i].copy(b);
      if (long) { const w = .75 * (1 - neck * .75); p.x += Math.sin(T * .9 - i * .85) * w; p.y += Math.cos(T * .8 - i * .9) * w * .9; p.z += Math.sin(T * .6 - i * .7) * w * .6; }
      else { p.x += Math.sin(T * .8 + i * .75) * tail * 1.0; p.y += tail * .25 * (1 + Math.sin(T * 1.1 + i)); if (i > 2) p.y += br * .1 * (1 - neck); p.x += Math.sin(T * .55) * neck * .45; }
      p.y += neck * (br * .16 + ro * 1.1 - at * (long ? 1.6 : 1.3)); p.z += neck * (at * 1.5 - ro * .5); p.x += neck * clamp(this.look.x * .035, -1, 1);
    }
    this.spine.set(sp, k.rad); if (!long && !k.bone) for (const i of [0]) void i;
    const S = this.spine, e = S.rings, H = this.head; H.position.copy(S.C[e]).addScaledVector(S.T[e], .35 * k.head);
    v1.copy(this.look); const m = M.lookAt(v1, H.position, Y); Q.setFromRotationMatrix(m); v2.set(clamp(this.look.x * .03, -.4, .4), -.18 + ro * .62 - at * .06, 1).add(H.position);
    M.lookAt(v2, H.position, Y); const q2 = new THREE.Quaternion().setFromRotationMatrix(M); H.quaternion.copy(q2).slerp(Q, .55 * (1 - ro)); H.rotateZ(Math.sin(T * .5) * .05 + Math.sin(T * 31) * .02 * ro);
    const open = .09 + .05 * br + ro * .72 + smooth(.1, .3, at) * smooth(1, .85, at) * (id === 'A' ? .3 : .6); this.jaw.rotation.x = open;
    const hot = Math.max(ro * .55, smooth(.05, .3, at)); this.throat.material.color.set(k.glow).multiplyScalar(.25 + hot * (id === 'C' ? 1.2 : 2.2) + (k.bone ? .8 : 0)); this.mouthLight.intensity = hot * (id === 'C' ? 40 : 130);
    this.mBody.userData.u.uAmt.value = (k.body.amt ?? 0) * (1 + ro * 1.6 + at * 1.2);
    H.updateMatrixWorld(true); H.localToWorld(this.mouth.set(0, -.35, 2.6)); this.dir.set(0, -.12, 1).applyQuaternion(H.quaternion).normalize();
    for (const f of this.updaters) f(T, dt);
  }
}
