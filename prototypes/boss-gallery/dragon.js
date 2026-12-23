// ラスボス候補のドラゴン。4体とも同じ骨組みの仕組みを使い、体型・頭・質感・技を変える。
import * as THREE from 'three';
import { V, clamp, smooth, rng, spline, Tube, tube, loft, mirror, merge, plateGeo, spikeGeo, swordGeo } from './shape.js';
import { skin, membrane, time } from './skin.js';
import { fnoise } from './hero.js';

const Y = V(0, 1, 0), v1 = V(), v2 = V(), v3 = V(), v4 = V(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const P = a => a.map(p => V(...p));
/** 面取りした刃。断面はひし形で、面ごとに光が切り替わる */
const flat = g => { const n = g.toNonIndexed(); n.computeVertexNormals(); n.setIndex([...Array(n.attributes.position.count).keys()]); return n; };
const blade = (pts, w, thick, side, rings = 12) => flat(new Tube(rings, 4, { cells: 0, belly: -1, top: thick, bottom: thick * .6 }).set(P(pts), w, V(...side)).geo);
const sig = t => (fnoise(t) - .5) * 1.4 + (fnoise(t * 2.3 + 31) - .5) * .5;
/** 重さのあるばね */
const spr = (o, k, goal, w, z, dt) => { const s = o[k] ??= { x: goal, v: 0 }, n = Math.ceil(dt / .012), h = dt / n; for (let i = 0; i < n; i++) { s.v += (w * w * (goal - s.x) - 2 * z * w * s.v) * h; s.x += s.v * h; } return s.x; };
const key = (q, K) => { let i = 0; while (i < K.length - 1 && q >= K[i + 1][0]) i++; const a = K[i], b = K[Math.min(i + 1, K.length - 1)], t = b === a ? 0 : smooth(a[0], b[0], q); return a.slice(1).map((v, n) => v + (b[n + 1] - v) * t); };
const sphere = (r, x, y, z, sx = 1, sy = 1, sz = 1) => { const g = new THREE.SphereGeometry(r, 14, 10); g.scale(sx, sy, sz); g.translate(x, y, z); g.setAttribute('aK', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); return g; };

export const KINDS = {
  A: {
    glow: 0x9a4dff, body: { color: 0x14121c, tip: 0x2c2940, belly: 0x1c1826, metal: .3, rough: .58, amt: .55 }, plate: { color: 0x1a1824, tip: 0x5b5674, metal: .75, rough: .3 },
    horn: { color: 0x0c0b10, tip: 0x6d6880, metal: .5, rough: .3, style: 2 }, wing: { color: 0x1c1226, lit: 0x5a2488, amt: .22, tear: .16 }, eye: 0xc79bff,
    spine: P([[7.5, .35, -13], [5.6, .4, -14.6], [2.2, .8, -13.4], [.2, 2.2, -9.6], [0, 4.6, -5.4], [0, 6.2, -2.2], [0, 8.1, .6], [0, 10.6, 1.9], [0, 12.4, 2.6], [0, 13.2, 4.2]]),
    rad: [.05, .24, .5, .85, 1.35, 1.35, 1.75, .98, .66, .5], head: 1.0, legs: 'biped', plates: 'blade', wings: 1.12
  },
  B: {
    glow: 0xff5a12, body: { color: 0x1b1614, tip: 0x4a3a32, belly: 0x5a2410, metal: .05, rough: .85, amt: 2.0, style: 1, deep: .2 }, plate: { color: 0x1d1917, tip: 0x55463d, metal: .05, rough: .9, style: 1, amt: .5, deep: .12 },
    horn: { color: 0x2a211c, tip: 0x7a5c48, metal: .1, rough: .6, style: 2 }, wing: { color: 0x3a1408, lit: 0xd23a08, amt: .3, tear: .1 }, eye: 0xffc04a,
    spine: P([[-7, .5, -13], [-5, .5, -15], [-1.4, 1.0, -14], [0, 2.4, -9.8], [0, 4.6, -5.6], [0, 5.3, -1.6], [0, 6.2, 2.2], [0, 8.2, 5.0], [0, 9.2, 6.6], [0, 9.3, 8.4]]),
    rad: [.35, .5, .8, 1.35, 2.15, 2.3, 2.5, 1.6, 1.1, .82], head: 1.35, legs: 'quad', plates: 'rock', wings: .95
  },
  C: {
    glow: 0x6fe3ff, body: { color: 0x1d4a5c, tip: 0x9fd8d8, belly: 0xd9cfa8, metal: .45, rough: .3, amt: .9, size: .34 }, plate: { color: 0xb08a3a, tip: 0xffe3a0, metal: .85, rough: .28 },
    horn: { color: 0xb9ab84, tip: 0x5b4a2c, metal: .15, rough: .4, style: 2 }, mane: { color: 0xe9f3f2, tip: 0x5fb3c4, metal: .1, rough: .5 }, eye: 0xfff2a8,
    spine: P([[15, 16.5, -12], [9.5, 15, -13.5], [2, 17.6, -12.5], [-7, 17.4, -10.5], [-12, 12.4, -7.5], [-7.5, 7.4, -6], [.5, 6.6, -6.4], [8.4, 8.4, -6], [11.6, 5.4, -1.6], [7, 2.9, 2.2], [.4, 3.2, 1.8], [-4.4, 6.4, -.6], [-2.6, 10.6, -1.4], [0, 12.3, 1.4], [0, 11.2, 4.6]]),
    rad: [.05, .4, .66, .86, 1.0, 1.1, 1.18, 1.24, 1.28, 1.26, 1.2, 1.1, 1.0, .86, .62], head: 1.12, legs: 'claws', plates: 'fin', wings: 0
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

  // ---- 頭。細いくさび形の頭骨に、刃のような装甲を重ねる ----
  buildHead() {
    const { id, k } = this, H = this.head = new THREE.Group(); H.scale.setScalar(k.head * 1.3); this.g.add(H);
    const bone = k.bone, long = id === 'C', heavy = id === 'B', w = heavy ? 1.22 : long ? .92 : 1, t = heavy ? 1.35 : 1, both = a => [a, mirror(a)], armor = [], hard = [], teeth = [], lowT = [], q = a => a.map(p => [p[0] * w, p[1], p[2]]);
    const base = skin({ ...k.body, deep: heavy ? .06 : .03, amt: heavy ? 2.6 : bone ? 1.4 : .5, tip: k.body.color, rough: .6 });
    this.add(loft([[-.75, .44, .42, -.42], [-.1, .56, .5, -.36], [.5, .57, .53, -.24], [1.0, .43, .40, -.17], [1.7, .31, .27, -.14], [2.4, .235, .19, -.14], [2.9, .13, .09, -.18], [3.08, .03, -.04, -.2]].map(a => [a[0], a[1] * w, a[2], a[3]]), 40, 24, 1.02, 16), base, H);
    // 鼻梁・額の稜線
    armor.push(blade([[0, .50, .35], [0, .50, .95], [0, .36, 1.7], [0, .235, 2.4], [0, .1, 2.9], [0, -.2, 3.2]], [.05, .23, .2, .165, .12, .01], .55 * t, [1, 0, 0], 16));
    armor.push(blade([[0, .42, 1.15], [0, .68, .5], [0, .98, -.35], [0, 1.2, -1.5]], [.02, .17, .13, .008], .9 * t, [1, 0, 0]));
    // 眉：鼻へ向かって鋭く下がり、後ろは角のように抜ける
    armor.push(...both(blade(q([[.13, .33, 1.95], [.36, .47, 1.25], [.6, .66, .5], [.86, .92, -.45], [1.0, 1.22, -1.55]]), [.015, .15, .215, .15, .006], .42 * t, [.86, -.5, 0], 16)));
    // ほお：口元から後ろへ流れる二枚の刃
    armor.push(...both(blade(q([[.2, .03, 2.55], [.37, .06, 1.6], [.6, .12, .7], [.88, .14, -.3], [1.28, .34, -1.55]]), [.015, .10, .19, .17, .006], .36 * t, [.32, .95, 0], 16)));
    armor.push(...both(blade(q([[.42, -.15, 1.25], [.62, -.17, .45], [.88, -.24, -.35], [1.1, -.2, -1.25]]), [.01, .10, .15, .006], .4 * t, [.3, .95, 0])));
    armor.push(...both(blade(q([[.05, .12, 3.02], [.17, .17, 2.75], [.25, .2, 2.35], [.24, .27, 1.95]]), [.01, .06, .055, .005], .7, [.8, .6, 0], 8))); // 鼻孔の縁
    const horn = (pts, rr, n = 18) => hard.push(...both(flat(new Tube(n, 6, { cells: 0, belly: -1, top: 1.25, bottom: .8 }).set(P(pts), rr).geo)));
    if (id === 'A') { // 剣の冠：後ろへ揃って流れる刃の角
      horn([[.34, .56, .1], [.55, 1.0, -.75], [.68, 1.42, -1.95], [.55, 2.15, -3.35]], [.2, .19, .13, .008], 24); horn([[.56, .4, -.2], [1.02, .72, -.95], [1.42, .95, -2.0], [1.55, 1.5, -3.0]], [.15, .14, .09, .006]); horn([[.55, .0, -.35], [1.05, .05, -1.1], [1.45, .1, -2.1]], [.12, .1, .006]);
    } else if (id === 'B') { // 前へ突く雄牛の角
      horn([[.55, .5, -.05], [1.35, .86, -.5], [2.1, .8, .05], [2.35, .74, 1.15], [2.1, 1.05, 2.25]], [.36, .37, .3, .17, .01], 28); horn([[.6, .2, -.35], [1.3, .3, -1.05], [1.7, .7, -1.9]], [.24, .18, .01]); hard.push(flat(new Tube(10, 6, { cells: 0, belly: -1 }).set(P([[0, .3, 2.35], [0, .62, 2.45], [0, 1.15, 2.2]]), [.17, .12, .006]).geo));
    } else if (id === 'C') { // 枝角
      horn([[.26, .56, .05], [.5, 1.15, -.65], [.85, 1.75, -1.5], [.95, 2.75, -2.3]], [.12, .11, .085, .006], 22); horn([[.52, 1.22, -.72], [.86, 1.55, -.45], [1.02, 2.05, -.35]], [.08, .06, .005], 10); horn([[.8, 1.66, -1.35], [1.25, 2.0, -1.4], [1.5, 2.5, -1.6]], [.075, .05, .005], 10);
    } else { // 後ろへ弧を描く長い角
      horn([[.36, .5, -.05], [.72, .95, -.9], [1.0, .95, -2.1], [.92, 1.5, -3.3]], [.2, .18, .12, .008], 24); horn([[.55, .15, -.3], [1.15, .3, -.95], [1.6, .05, -1.75], [1.65, -.45, -2.3]], [.16, .14, .09, .006]);
    }
    // 牙は少なく、揃えて、内へ反らせる
    const tooth = (x, y, z, l, up) => tube(P([[x, y, z], [x * 1.02, y + up * l * .55, z + .02], [x * .97, y + up * l, z - .16 * l]]), [l * .15, l * .11, .003], 7, 6, { cells: 0 });
    for (const [z, l] of [[2.72, .34], [2.42, .17], [2.12, .2], [1.8, .28], [1.5, .17], [1.22, .14]]) teeth.push(...both(tooth((.13 + (2.95 - z) * .125) * w, -.12, z, l * t, -1)));
    for (const [z, l] of [[2.52, .3], [2.26, .15], [1.96, .19], [1.64, .14], [1.36, .12]]) lowT.push(...both(tooth((.115 + (2.85 - z) * .115) * w, .0, z, l * t, 1)));
    const mA = this.mArmor = skin({ ...k.plate, style: bone ? 2 : 0, color: heavy ? 0x4a3b33 : k.plate.color, tip: heavy ? 0x7d6656 : k.plate.tip, amt: bone ? .25 : 0, deep: bone ? .04 : .03, metal: heavy ? .1 : bone ? 0 : long ? .35 : .3, rough: heavy ? .7 : bone ? .7 : long ? .58 : .46, env: .7 }), mH = skin({ ...k.horn, style: 0, deep: .02, metal: .1, rough: .55, env: .7 });
    this.add(merge(armor), mA, H); this.add(merge(hard), mH, H);
    const mT = new THREE.MeshStandardMaterial({ color: bone ? 0xb9ac90 : 0xd8cdb6, roughness: .3 }), mIn = new THREE.MeshStandardMaterial({ color: 0x2a080a, roughness: .4 }); this.add(merge(teeth), mT, H);
    // 眼：眉の影に細く光る切れ目
    const slit = blade(q([[.335, .245, 1.52], [.47, .30, 1.2], [.585, .40, .86], [.64, .50, .62]]), [.004, .042, .05, .004], .9, [-.2, 1, 0], 10); this.add(merge(both(slit)), this.mGlow, H, false);
    this.add(merge(both(blade(q([[.31, .24, 1.6], [.45, .30, 1.2], [.57, .41, .84], [.66, .54, .5]]), [.02, .1, .12, .02], .5, [-.2, 1, 0], 10))), new THREE.MeshBasicMaterial({ color: 0x020203 }), H, false);
    // 下あご
    const J = this.jaw = new THREE.Group(); J.position.set(0, -.2, .05); H.add(J);
    this.add(loft([[-.4, .4, .08, -.18], [.1, .52, .04, -.27], [.8, .4, -.02, -.24], [1.6, .27, -.03, -.19], [2.3, .2, -.01, -.17], [2.68, .11, .02, -.13], [2.8, .03, 0, -.07]].map(a => [a[0], a[1] * w, a[2], a[3]]), 30, 20, 1, 16), base, J);
    const ja = [...both(blade(q([[.07, -.06, 2.78], [.24, -.1, 1.85], [.42, -.12, .9], [.66, -.14, .0], [.95, -.3, -1.0]]), [.01, .095, .15, .14, .006], .4 * t, [.35, .94, 0], 14)), blade([[0, -.1, 2.72], [0, -.24, 2.1], [0, -.34, 1.4], [0, -.72, .75]], [.05, .12, .1, .005], .9, [1, 0, 0], 10)]; if (heavy) ja.push(...both(blade([[.4, -.25, 1.3], [.55, -.6, .95], [.6, -1.05, .85]], [.13, .09, .005], .8, [1, 0, 0], 8))); this.add(merge(ja), mA, J); this.add(merge(lowT), mT, J);
    if (!bone) this.add(tube(P([[0, -.02, .3], [0, .02, 1.0], [0, .03, 1.7], [0, .08, 2.2]]), [.17, .17, .12, .015], 16, 10, { cells: 0, wide: 1.2, top: .5, bottom: .5 }), mIn, J);
    this.throat = this.add(sphere(.3, 0, -.12, .35, 1, .6, 1.3), new THREE.MeshBasicMaterial({ color: k.glow }), H, false);
    this.mouthLight = new THREE.PointLight(k.glow, 0, 40, 1.6); this.mouthLight.position.set(0, -.3, 3.4); H.add(this.mouthLight);
    // 口角の筋。上下の顎をつなぐ
    if (!bone) { this.corner = [1, -1].map(s => { const t = new Tube(12, 8, { cells: 0, belly: -1, top: .22, bottom: .22 }); this.add(t.geo, base, H); return { t, s }; }); this.cw = w; }
    if (long) this.whisk = [1, -1].map(s => { const t = new Tube(34, 6, { cells: 0 }); this.add(t.geo, this.mWh ??= new THREE.MeshStandardMaterial({ color: 0xffdf96, roughness: .4, metalness: .5, emissive: 0x4a3206 })); return { t, s }; });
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
          const r = S.R[i], sw = sig(T * .5 + l.t * 9 + l.s * 3) * .6 - this.roar * .5, side = v1.copy(S.S[i]).multiplyScalar(l.s), dn = v2.copy(S.U[i]).multiplyScalar(-1), fw = S.T[i], at = (a, b, d) => c.clone().addScaledVector(side, a).addScaledVector(dn, b).addScaledVector(fw, d);
          const e = at(r + 1.7, 1.5 + sw, 1.5); l.tube.set([at(r * .6, .3, 0), at(r + .9, .7, -.7), at(r + 1.5, 1.6 + sw * .5, .2), at(r + 1.7, 1.55 + sw, 1.0), e], l.r);
          l.foot.position.copy(e); v3.copy(fw).multiplyScalar(.7).addScaledVector(dn, .5).add(e); l.foot.up.copy(S.U[i]); l.foot.lookAt(v3); continue;
        }
        const hip = c.clone().addScaledVector(S.S[i], l.hip[0] * l.s).addScaledVector(S.U[i], l.hip[1]), A = this.airF, sw = this.legLag, rest = k.spine[Math.round(l.t * (k.spine.length - 1))];
        const p = l.pts.map(q => V(q[0] * l.s, q[1], q[2])), e = V(l.end[0] * l.s, l.end[1], l.end[2]);
        const hang = v => V(v.x * .8, v.y, v.z).sub(rest).multiplyScalar(.86).add(hip).add(V(0, -.2 * sw, (rest.y - v.y) * (-.3 - .1 * sw)));
        if (l.front && this.rear > .02) { const a = this.rear * (l.s > 0 ? 5.2 : 4.2); e.y += a; e.z += a * .35; p[1].y += a * .9; p[1].z += a * .1; p[0].y += a * .5; }
        for (const v of [...p, e]) v.lerp(hang(v), A);
        l.tube.set([hip, p[0], p[0].clone().lerp(p[1], .62), p[1], e], l.r);
        l.foot.position.set(e.x, e.y - .1, e.z); l.foot.rotation.set(A * .9 + (l.front ? this.rear * .8 : 0), l.s * .18, 0);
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
      const i = this.at(.67), S = this.spine, sc = k.wings;
      for (const w of this.wing) {
        const base = S.C[i].clone().addScaledVector(S.S[i], w.s * S.R[i] * .7).addScaledVector(S.U[i], S.R[i] * .55);
        const L = (x, y, z, lag) => { // 羽ばたきは付け根から先へ遅れて伝わる。打ち下ろしは速く、引き上げはたたんで抜く
          const h = this.wh, at = n => h[Math.min(h.length - 1, Math.round(n))] ?? h[0], g = at(lag * 9), up = clamp((at(lag * 9 + 4)[1] - g[1]) * -6), f = clamp(g[0] + up * .5, 0, 1), v = V(x * sc * (1 - .38 * f), y * sc * (1 - .10 * f), (z - 2.2 * f * lag) * sc); v.applyAxisAngle(Z, (g[1] - .34 * f) * (.55 + .5 * lag)).applyAxisAngle(X, g[2] * lag); v.x *= w.s; v.y += sig(T * .4 + w.s * 7 + lag) * .16; return v.add(base); };
        const E = L(3.0, 3.6, -1.6, .6), W = L(5.4, 8.2, -.2, .9);
        w.arm.set([base, base.clone().lerp(E, .55), E, E.clone().lerp(W, .5), W], k.bone ? [.3, .24, .28, .18, .22] : [.75, .62, .46, .34, .3].map(x => x * (this.id === 'B' ? 1.35 : 1)));
        const tips = F.map((f, n) => L(f[0], f[1], f[2], 1.15 + n * .09));
        const fp = tips.map((t, n) => { const m = W.clone().lerp(t, .5); m.x += w.s * (.9 - n * .3); m.y += .5; m.z += .7; return [W, m, t]; });
        w.fin.forEach((f, n) => f.set(fp[n], [.22, .15, .03].map(x => x * (k.bone ? .8 : 1.1))));
        const tail = S.C[this.at(.47)].clone().addScaledVector(S.S[this.at(.47)], w.s * S.R[this.at(.47)] * .8), root = [base, base.clone().lerp(tail, .5), tail]; root[1].x += w.s * .4;
        const bulge = E.clone().sub(W.clone().add(base).multiplyScalar(.5)); let o = 0; const a = V(), b = V();
        for (let f = 0; f < 4; f++) { const A = fp[f], B = f < 3 ? fp[f + 1] : root; for (let n = 0; n <= N; n++) for (let j = 0; j <= K; j++) {
          const t = j / K, q = 4 * t * (1 - t), s = n / N * (1 - q * .2 * n / N); spline(A, s, a); spline(B, s, b); a.lerp(b, t); if (f === 3) a.addScaledVector(bulge, q * (1 - s) ** 1.5);
          a.z -= q * s * (.55 + this.gustW * 1.5 + (.1 + this.gustW * .4) * Math.sin(T * (2 + 5 * this.gustW) + f * 1.7 - s * 4)); a.y += q * s * this.gustW * .8; w.p[o++] = a.x; w.p[o++] = a.y; w.p[o++] = a.z; } }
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
      for (const r of R) { const i = this.at(r.u), w = 1.75 * r.k * (1 + .06 * this.breath), h = 2.7 * r.k, q = (a, b, c) => S.C[i].clone().addScaledVector(S.S[i], a * r.s).addScaledVector(S.U[i], b).addScaledVector(S.T[i], c); r.t.set([q(.2, .1, 0), q(w * .85, -.1, -.3), q(w, -h * .5, -.35), q(w * .7, -h * .88, .05), q(w * .14, -h, .5)], [.17, .19, .17, .13, .05]); }
      const i = this.at(.6); this.soul.position.copy(S.C[i]).addScaledVector(S.U[i], -1.25); this.soul.scale.setScalar(1.25 + .12 * Math.sin(T * 2.3) + this.roar * .5); pl.position.copy(this.soul.position); pl.intensity = 60 + 20 * Math.sin(T * 7) + this.roar * 160;
    });
  }

  // ---- 龍のたてがみ ----
  buildMane() {
    const r = rng(11), L = []; for (let i = 0; i < 190; i++) { const t = .86 + .135 * r(); L.push({ t, ang: (r() - .5) * 3.6, w: .32 + r() * .2, l: 1.3 + r() * 1.7, d: .5, tilt: .22 + r() * .3, ph: r() * 6 }); }
    for (let i = 0; i < 40; i++) L.push({ t: .012 + .05 * r(), ang: (r() - .5) * 5, w: .4, l: 1.4 + r() * 1.6, d: .5, tilt: .1 + r() * .25, ph: r() * 6 });
    const m = new THREE.InstancedMesh(spikeGeo(), skin({ ...this.k.mane, glow: this.k.glow }), L.length); m.castShadow = true; m.frustumCulled = false; this.g.add(m);
    this.updaters.push(T => { L.forEach((p, i) => { this.onSpine({ ...p, tilt: p.tilt + .2 * sig(T * .9 + p.ph) + this.roar * .35 }, M); m.setMatrixAt(i, M); }); m.instanceMatrix.needsUpdate = true;
      this.head.updateWorldMatrix(true, false);
      for (const w of this.whisk) { const p = []; for (let i = 0; i < 6; i++) { const q = i / 5; p.push(this.head.localToWorld(V(w.s * (.35 + 2.6 * q ** .7), .15 - .9 * q + Math.sin(T * 1.8 - i * 1.1 + w.s) * .55 * q, 2.6 + .5 * Math.sin(q * 3) - 3.2 * q * q))); } this.g.worldToLocal; w.t.set(p, [.09, .07, .055, .04, .025, .006]); } });
  }

  // ---- 剣冠の黒竜：背に浮かぶ門と剣 ----
  buildGates() {
    this.gates = []; const c = this.k.glow, sg = swordGeo(4.6, .3), steel = new THREE.MeshStandardMaterial({ color: 0xc9c4dc, metalness: .95, roughness: .22, emissive: c, emissiveIntensity: .12, flatShading: true });
    const disc = new THREE.ShaderMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false, uniforms: { uT: time, c: { value: new THREE.Color(c) } }, vertexShader: 'varying vec2 v;void main(){v=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 v;uniform float uT;uniform vec3 c;void main(){float r=length(v),a=atan(v.y,v.x);float s=.5+.5*sin(a*3.+r*9.-uT*2.4);float ring=smoothstep(.12,.0,abs(r-.84));float e=ring*2.6+s*(1.-r)*.55;gl_FragColor=vec4(c*e*1.1+vec3(.01,.0,.02),smoothstep(.97,.9,r)*(.72+ring*.3));}' });
    for (let i = 0; i < 9; i++) { const g = new THREE.Group(), d = this.add(new THREE.CircleGeometry(1.55, 40), disc, g, false), s = this.add(sg, steel, g); s.rotation.x = Math.PI / 2; void d; this.g.add(g); this.gates.push({ g, s, a: (i - 4) / 4 }); }
    this.updaters.push(T => { for (const q of this.gates) { const a = q.a * 1.42, r = 12.6 + Math.abs(q.a) * .8; q.g.position.set(Math.sin(a) * r, 8.4 + Math.cos(a) * 9.6 + sig(T * .3 + q.a * 9) * .7 + this.body.y * .8, -4.2 - Math.abs(q.a) * .8); v1.set(this.look.x * .4, 2, 15); q.g.lookAt(v1);
      const f = clamp((this.atk - .33 - Math.abs(q.a) * .2) * 6); q.s.position.z = -1.2 + .35 * Math.sin(T * 1.4 + q.a * 9) + smooth(0, .25, this.atk) * 1.6 + f * f * 27 - smooth(.18, .33, this.atk) * smooth(.5, .33, this.atk) * 1.6; q.s.visible = f < .98; q.g.scale.setScalar(1 + .15 * this.roar); } });
  }

  /** 動作を始める。roar / atk / fly */
  play(kind) { this.act = { k: kind, t: 0, d: { roar: 4.2, atk: this.id === 'A' ? 4.4 : 4.8, fly: this.id === 'C' ? 11 : 7.6 }[kind] }; }

  /** いまの動作から、体の各所の目標を決める。溜め→爆発→余韻 */
  plan(T, dt) {
    const g = { hx: 0, hy: 0, hz: 0, pitch: 0, jaw: .035, rear: 0, y: 0, z: 0, wing: [.62, 0, 0], w: 3.2, hot: 0, air: 0 }, id = this.id, a = this.act; this.roar = this.atk = 0; let imp = 0;
    // 平常：獲物を見すえ、ときどき首の構えを変える
    this.gz ??= { t: 0, x: 0, y: 0, r: 0 }; this.gz.t -= dt; if (this.gz.t < 0) { this.gz = { t: 2.2 + Math.random() * 3.4, x: (Math.random() - .5) * 2.4, y: -Math.random() * 1.5, r: (Math.random() - .5) * .28 }; } g.hx = this.gz.x; g.hy = this.gz.y; g.roll = this.gz.r; g.hz = .3 - g.hy * .4;
    if (a) {
      const q = a.t += dt, p = q / a.d; g.roll = 0; g.hx = 0;
      if (a.k === 'roar') { // 息を吸って首を引く → 突き出して吠える → 震えながら保つ → ゆっくり戻る
        [g.hy, g.hz, g.pitch, g.jaw, g.rear, g.wing[0], g.w] = key(q, [[0, 0, 0, 0, .03, 0, .6, 4], [.85, .5, -2.6, -.12, .02, .12, 1, 4], [1.0, -.7, 2.6, -.13, .6, .1, 0, 12], [2.6, -.4, 2.2, -.08, .54, .1, 0, 6], [3.2, 0, .4, 0, .1, 0, .4, 3], [4.2, 0, 0, 0, .03, 0, .62, 3]]);
        this.roar = smooth(.9, 1.08, q) * smooth(3.2, 2.5, q); g.hx = Math.sin(clamp((q - 1.1) / 1.5) * 6.283) * 1.1 * this.roar; g.wing[1] = .22 * this.roar; g.hot = this.roar * .6; if (q > 1 && !a.i) { a.i = 1; imp = .8; }
      } else if (a.k === 'atk') {
        this.atk = Math.min(1, p); const fire = id === 'B' || id === 'D';
        if (fire) { // 後ろ脚で立ち、胸に熱を溜め、叩きつけながら薙ぎ払う
          [g.hy, g.hz, g.pitch, g.jaw, g.rear, g.wing[0], g.w, g.hot] = key(q, [[0, 0, 0, 0, .03, 0, .6, 4, 0], [1.05, 1.2, -2.0, .25, .05, .42, .15, 3.6, .7], [1.3, 1.0, -2.2, .3, .1, .44, .1, 4, 1], [1.5, -1.6, 2.6, -.05, .4, 0, .3, 10, 1], [3.3, -1.7, 2.4, 0, .37, 0, .35, 4.5, .9], [3.8, -.6, .4, 0, .1, 0, .6, 3, .1], [4.8, 0, 0, 0, .03, 0, .62, 3, 0]]);
          g.hx = 3.4 * (smooth(1.35, 1.7, q) - 1.4 * smooth(1.85, 3.0, q) + .4 * smooth(3.3, 4.2, q)); this.fire = q > 1.5 && q < 3.35; if (q > 1.52 && !a.i) { a.i = 1; imp = 1; }
        } else if (id === 'A') { // 翼を掲げ、門に剣を引き絞り、打ち下ろしと同時に放つ
          [g.hy, g.hz, g.pitch, g.jaw, g.rear, g.wing[0], g.wing[1], g.w, g.hot] = key(q, [[0, 0, 0, 0, .03, 0, .6, 0, 4, 0], [1.25, 1.0, -1.7, .2, .04, .3, 0, .42, 3.6, .3], [1.42, 1.0, -1.8, .2, .1, .3, 0, .45, 4, .5], [1.6, -2.6, 2.6, -.05, .4, -.06, .1, -.75, 12, .8], [2.6, -2.2, 2.0, 0, .3, 0, .3, -.45, 5, .5], [3.4, 0, .2, 0, .04, 0, .6, 0, 3, 0], [4.4, 0, 0, 0, .03, 0, .62, 0, 3, 0]]); if (q > 1.58 && !a.i) { a.i = 1; imp = 1; }
        } else { [g.hy, g.hz, g.pitch, g.jaw, g.w, g.hot] = key(q, [[0, 0, 0, 0, .03, 3, 0], [1.0, 3.4, -3.4, .35, .06, 3.2, .4], [1.2, -3.4, 3.4, -.25, .46, 8, .9], [3.6, -2.6, 2.4, -.1, .36, 4, .7], [4.3, 0, .3, 0, .05, 2.6, 0], [4.8, 0, 0, 0, .03, 2.6, 0]]); g.hx = 3 * Math.sin(clamp((q - 1.2) / 2.4) * 6.283) * smooth(1.2, 1.7, q) * smooth(4, 3.4, q); if (q > 1.25 && !a.i) { a.i = 1; imp = .7; } }
      } else if (id !== 'C') { // 飛翔：沈む→翼を打って跳ぶ→宙で羽ばたく→落ちて踏みしめる
        const H = 9.5; g.w = 6;
        if (q < .75) { g.y = -1.35 * smooth(0, .6, q); g.wing = [.0, .55 * smooth(.1, .7, q), 0]; g.hy = -1; g.pitch = .1; g.w = 5; }
        else if (q < 5.4) { const c = q - .75, per = 1.12, ph = (c / per) % 1, n = Math.floor(c / per), down = ph < .38 ? smooth(0, .38, ph) : 1 - smooth(.42, 1, ph); g.wing = [0, .62 - 1.35 * down, .18 - .36 * down]; const rise = 1 - Math.exp(-c * 1.35); g.y = H * rise + .75 * Math.sin((ph - .22) * 6.283) * clamp(c * 2); g.air = smooth(0, .25, c); g.w = 14; g.hy = -1.4 - .5 * Math.sin((ph - .1) * 6.283); g.hz = .6; g.pitch = .05; this.flapN !== n && ph > .12 && (this.flapN = n, imp = n ? .28 : .9); }
        else if (q < 5.95) { const c = (q - 5.4) / .55; g.y = H * (1 - c * c); g.air = 1 - smooth(.8, 1, c); g.wing = [.55, .5, -.2]; g.w = 16; g.hy = -1.5; g.hz = 1; }
        else { [g.y, g.hy, g.wing[0], g.wing[1], g.jaw, g.w] = key(q, [[5.95, -2.5, -3.2, .1, -.45, .35, 17], [6.35, -2.0, -2.2, .2, -.2, .15, 5], [7.6, 0, 0, .62, 0, .03, 2.8]]); if (!a.i) { a.i = 1; imp = 1.6; } }
      } else { this.loopQ = q; g.w = 4; g.jaw = q > 9.4 && q < 10.6 ? .4 : .05; }
      if (a.t >= a.d) { this.act = null; this.fire = false; this.flapN = -1; }
    }
    this.impact = Math.max(imp, (this.impact ?? 0) - dt * 1.5); if (imp > .5) this.shock = imp; return g;
  }

  update(T, dt) {
    dt = clamp(dt, .001, .05); const { k, id, sp } = this, long = id === 'C', M0 = this.m ??= {}, g = this.plan(T, dt), n = sp.length - 1, B = this.body ??= V(), ro = this.roar, at = this.atk;
    const cyc = (T * .27) % 1, br = this.breath = cyc < .38 ? smooth(0, .38, cyc) : 1 - smooth(.42, .95, cyc); this.bristle = ro + at * .4;
    B.set(sig(T * .13) * .45, spr(M0, 'y', g.y, g.air || g.y ? 11 : 4, .8, dt), spr(M0, 'z', g.z, 4, .9, dt)); this.rear = spr(M0, 'rear', g.rear, g.w * .8, .85, dt); this.airF = spr(M0, 'air', g.air, 9, 1, dt); this.legLag = spr(M0, 'leg', clamp(M0.y.v * .12, -1.5, 1.5), 5, .5, dt);
    const hx = spr(M0, 'hx', g.hx, g.w, .8, dt), hy = spr(M0, 'hy', g.hy, g.w, .78, dt), hz = spr(M0, 'hz', g.hz, g.w, .78, dt), pit = spr(M0, 'p', g.pitch, g.w * 1.15, .7, dt), roll = spr(M0, 'r', g.roll, 2.6, .8, dt), jaw = spr(M0, 'jaw', g.jaw, g.w * 1.7, .72, dt), hot = spr(M0, 'hot', g.hot, 7, 1, dt);
    const wg = [spr(M0, 'w0', g.wing[0], g.w * .8, .85, dt), spr(M0, 'w1', g.wing[1], Math.max(4, g.w * .9), .8, dt), spr(M0, 'w2', g.wing[2], 6, .8, dt)]; this.wh ??= []; this.wa = (this.wa ?? 0) + dt; if (!this.wh.length) this.wh.unshift(wg); while (this.wa > .016) { this.wa -= .016; this.wh.unshift(wg); } this.wh[0] = wg; if (this.wh.length > 40) this.wh.length = 40; this.gustW = clamp(Math.abs(M0.w1.v) * .22 + ro * .6 + .06);
    // 尾は、体の動きが少しずつ遅れて伝わる
    const TH = this.th ??= []; TH.unshift([sig(T * .23) * 1.0 + hx * -.12 + ro * Math.sin(T * 5) * .12, B.y, T]); if (TH.length > 160) TH.pop(); const lag = s => { for (const h of TH) if (T - h[2] >= s) return h; return TH[TH.length - 1]; };
    if (long) this.swim(T, dt, hx, hy, hz);
    else {
      const hi = Math.round(n * .45), piv = k.spine[hi];
      for (let i = 0; i <= n; i++) {
        const b = k.spine[i], q = i / n, p = sp[i].copy(b), neck = smooth(.66, 1, q), tq = clamp((hi - i) / hi);
        if (i > hi) { const c = Math.cos(-this.rear), s = Math.sin(-this.rear), y = b.y - piv.y, z = b.z - piv.z; p.y = piv.y + y * c - z * s; p.z = piv.z + y * s + z * c; }
        const h = lag(tq * .75), amp = tq ** 1.4; p.x += h[0] * amp * 3.4 + B.x * (1 - tq); p.y += B.y * (1 - tq) + h[1] * tq * (1 - .15 * tq) + Math.max(0, lag(tq * .5)[0]) * amp * .8 + this.airF * -amp * 1.2 + (i > 2 ? br * .12 * (1 - neck) : 0); if (tq > .1) p.y = Math.max(p.y, k.rad[i] * .9 + .05); p.z += B.z;
        const nk = neck * neck, arc = Math.sin(neck * Math.PI); p.x += hx * nk + hx * .25 * arc; p.y += hy * nk - hz * .18 * arc; p.z += hz * nk - hy * .16 * arc; p.x += clamp(this.look.x * .03, -.9, .9) * nk;
      }
    }
    const rad = this.radN ??= k.rad.slice(); if (!k.bone) for (let i = 0; i <= n; i++) { const q = i / n, ch = Math.exp(-(((q - .64) / .13) ** 2)); rad[i] = k.rad[i] * (1 + ch * (.045 * br + .09 * hot) + (long ? .02 * Math.sin(T * .7 - i) : 0)); }
    this.spine.set(sp, rad);
    // 頭は相手から目を離さない。体が揺れても遅れて水平を保つ
    const S = this.spine, e = S.rings, H = this.head; H.position.copy(S.C[e]).addScaledVector(S.T[e], .3 * k.head); v2.copy(this.look).sub(H.position); const face = clamp((v2.dot(S.T[e]) / v2.length() + .35) * 1.6); v2.normalize().multiplyScalar(face * .8).addScaledVector(S.T[e], 1.02 - face * .8).normalize(); v2.y = clamp(v2.y, -.6, .5) - pit * .9 * (id === 'C' ? .6 : 1); v2.add(H.position);
    M.lookAt(v2, H.position, Y); const goal = new THREE.Quaternion().setFromRotationMatrix(M); this.hq ??= goal.clone(); this.hq.slerp(goal, 1 - Math.exp(-dt * (g.w * .9 + 1.5))); H.quaternion.copy(this.hq); H.rotateZ(roll + sig(T * .3 + 5) * .06); if (ro > 0) { H.rotateX(sig(T * 14) * .022 * ro); H.rotateY(sig(T * 13 + 9) * .02 * ro); }
    this.jaw.rotation.x = Math.max(0, jaw + br * .02 + ro * sig(T * 16) * .05);
    if (this.corner) for (const c of this.corner) { const a = this.jaw.rotation.x, w = this.cw, P2 = (x, y, z) => V(x * c.s * w, -.2 + y * Math.cos(a) - z * Math.sin(a), .05 + y * Math.sin(a) + z * Math.cos(a)); const A = V(.36 * c.s * w, -.12, 1.0), B2 = P2(.32, .0, 1.0); c.t.set([A, A.clone().lerp(B2, .5).add(V(-.05 * c.s, 0, -.32)), B2], [.3, .22, .3], V(0, .1, 1)); }
    this.throat.material.color.set(k.glow).multiplyScalar(.08 + hot * (long ? 1.2 : 2.4) + (k.bone ? .5 : 0)); this.mouthLight.intensity = hot * (long ? 40 : 130);
    this.mBody.userData.u.uAmt.value = (k.body.amt ?? 0) * (.85 + .3 * br + ro * 1.3 + hot * 1.4); this.mGlow.color.set(k.eye).multiplyScalar(2.6 + ro * 2.5 + hot * 1.5);
    H.updateMatrixWorld(true); H.localToWorld(this.mouth.set(0, -.24, 1.55)); this.dir.set(0, -.12, 1).applyQuaternion(H.quaternion).normalize();
    for (const f of this.updaters) f(T, dt);
  }

  /** 龍の泳ぎ。体は頭が通った道筋をそのままたどる */
  swim(T, dt, hx, hy, hz) {
    const k = this.k, sp = this.sp, n = sp.length - 1;
    if (!this.path) { const c = [...k.spine.map(p => p.clone()), V(-5, 9, 8.5), V(-13, 10, 5), V(-18, 14, -4), V(-17, 20, -14), V(-8, 24, -21), V(4, 24, -23), V(14, 20, -19)]; this.path = new THREE.CatmullRomCurve3(c, true, 'centripetal'); this.path.arcLengthDivisions = 600; this.plen = this.path.getLength(); let L = 0; const lens = this.path.getLengths(600), iN = Math.round(600 * n / c.length); this.p0 = lens[iN]; const it = i => lens[Math.round(600 * i / c.length)]; this.back = k.spine.map((_, i) => this.p0 - it(i)); void L; this.run = 0; this.vel = 0; }
    const q = this.act?.k === 'fly' ? this.act.t : -1; if (q >= 0) { const e = smooth(0, 1, clamp(q / 10.2)); this.run = this.plen * (.35 * e + .65 * smooth(.02, .98, clamp(q / 10.2))); } else this.run = 0;
    const drift = q < 0 ? 0 : Math.sin(clamp(q / 10.2) * Math.PI), P0 = (s, o) => this.path.getPointAt((((s % this.plen) + this.plen) % this.plen) / this.plen, o);
    for (let i = 0; i <= n; i++) { const d = this.back[i], u = d / this.back[0], p = P0(this.p0 + this.run - d, sp[i]), w = T * 1.05 - d * .17, A = (.12 + .95 * smooth(0, .35, u)) * (1 - .3 * drift); p.y += Math.sin(w) * A * .8; p.x += Math.sin(w * .8 + 1.3) * A * .7; p.z += Math.cos(w * .9) * A * .45; const nk = smooth(.17, 0, u) ** 1.4 * (1 - drift); p.x += hx * nk; p.y += hy * nk; p.z += hz * nk; }
  }
}
