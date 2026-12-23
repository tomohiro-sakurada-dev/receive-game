// 主人公サルサ。顔は描かない。フードの奥は闇で、輪郭・布の流れ・逆光で見せる。八頭身、およそ1.8m。
import * as THREE from 'three';
import { V, clamp, smooth, rng, Tube, tube, loft, merge, mirror } from './shape.js';
import { NOISE, time } from './skin.js';
const P = a => a.map(p => V(...p));
const K = g => { if (!g.index) { const n = g.attributes.position.count; g.setIndex([...Array(n).keys()]); } if (!g.attributes.aK) g.setAttribute('aK', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); return g; };
const up = g => g.rotateX(-Math.PI / 2); // 断面を下から上へ積む。上=背中、下=胸
const LOOK = [
  { cloth: 0x18233f, deep: 0x090f24, leather: 0x231b1d, steel: 0x5b6576, trim: 0xb08d3c, hair: 0xb00f28, scarf: 0x8e1024, rim: [.10, .16, .34], k: .5 },
  { cloth: 0x131c33, deep: 0x0a1026, leather: 0x1e1819, steel: 0x4a525f, trim: 0x94753a, hair: 0x9a0d22, scarf: 0x16213f, rim: [.10, .15, .30], k: .45 },
  { cloth: 0x090a12, deep: 0x050509, leather: 0x0b090c, steel: 0x1a1214, trim: 0x5a0a14, hair: 0xc01024, scarf: 0x14060a, rim: [1.0, .06, .10], k: .9 }
];

export class Hero {
  constructor(kind = 0) {
    const L = LOOK[kind], S = this; this.kind = kind; this.g = new THREE.Group(); this.swing = 0; this.cloths = [];
    const mat = (color, { rough = .85, metal = 0, wrinkle = 0, tear = 0, side = 0, glow = 0, trim = 0 } = {}) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, side, envMapIntensity: metal ? 1.1 : .55 });
      const u = { uT: time, uR: { value: new THREE.Vector3(...L.rim).multiplyScalar(L.k) }, uW: { value: wrinkle }, uTear: { value: tear }, uG: { value: glow }, uTr: { value: new THREE.Color(L.trim) } };
      m.onBeforeCompile = s => {
        Object.assign(s.uniforms, u);
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vO;varying vec2 vQ;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvO=position;vQ=uv;');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vO;varying vec2 vQ;uniform float uT,uW,uTear,uG;uniform vec3 uR,uTr;${NOISE}
vec3 bN(vec3 p,vec3 N,float h){vec3 a=dFdx(p),b=dFdy(p),r=cross(b,N),q=cross(N,a);float d=dot(a,r);return normalize(abs(d)*N-sign(d)*(dFdx(h)*r+dFdy(h)*q));}`)
          .replace('#include <color_fragment>', `#include <color_fragment>
float wr=0.;
#ifdef CLOTH
float e=n3(vec3(vQ.x*26.,vQ.y*5.,2.))*.55+n3(vec3(vQ.x*70.,vQ.y*9.,5.))*.3; if(vQ.y>1.-uTear*e) discard; if(uTear>.2&&n3(vec3(vQ.x*9.,vQ.y*7.,8.))<.2*smoothstep(.55,1.,vQ.y)) discard;
diffuseColor.rgb*=mix(1.,.45,smoothstep(.5,1.,vQ.y)); float ed=min(vQ.x,1.-vQ.x); ${trim ? 'diffuseColor.rgb=mix(diffuseColor.rgb,uTr,step(.035,ed)*step(ed,.06)*(1.-smoothstep(.6,.8,vQ.y)));' : ''}
#endif
wr=fbm(vec3(vO.x*13.+vO.y*5.,vO.y*7.,vO.z*13.)); diffuseColor.rgb*=.7+.6*wr*smoothstep(0.,.01,uW+.004);`)
          .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif(uW>0.) normal=bN(-vViewPosition,normal,wr*uW);')
          .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
float fr=pow(1.-abs(dot(normal,normalize(vViewPosition))),3.2); totalEmissiveRadiance+=uR*fr*(.4+.6*smoothstep(-.4,.7,normal.y+normal.x*.4));
if(uG>0.) totalEmissiveRadiance+=vec3(2.6,.10,.14)*uG*smoothstep(.02,.0,abs(fbm(vO*vec3(9.,6.,9.)-vec3(0,uT*.12,0))-.5));`);
      };
      if (S._cl) m.defines = { ...m.defines, CLOTH: 1 }; m.customProgramCacheKey = () => 'hero' + trim; return m;
    };
    const cmat = (c, o) => { S._cl = 1; const m = mat(c, { side: THREE.DoubleSide, ...o }); S._cl = 0; return m; };
    const glow = kind === 2 ? .5 : 0;
    const mC = mat(L.cloth, { wrinkle: .035, side: THREE.DoubleSide }), mD = mat(L.deep, { wrinkle: .03, glow: glow * .5 }), mL = mat(L.leather, { rough: .74, wrinkle: .008 }), mS = mat(L.steel, { rough: .48, metal: .85, wrinkle: .006, glow }), mT = mat(L.trim, { rough: .35, metal: .85 }), mH = mat(L.hair, { rough: .5 });
    const add = (g, m, par) => { const e = new THREE.Mesh(g, m); e.castShadow = e.receiveShadow = true; e.frustumCulled = false; par.add(e); return e; };

    // ---- 脚：左足を踏み込み、右足で地面を蹴る低い構え ----
    const hip = [V(.085, .9, .0), V(-.085, .9, -.02)], knee = [V(.17, .56, .25), V(-.2, .47, -.06)], ank = [V(.2, .1, .2), V(-.29, .13, -.42)], turn = [.2, -.5], pants = [], boots = [], plates = [], cuffs = [];
    for (let i = 0; i < 2; i++) {
      const a = hip[i], k = knee[i], n = ank[i], back = k.clone().sub(a.clone().lerp(n, .5)).normalize();
      const mid = a.clone().lerp(k, .45).addScaledVector(back, .02), calf = k.clone().lerp(n, .35).addScaledVector(back, -.028);
      pants.push(tube([a, mid, k, calf, n], [.098, .088, .057, .056, .038], 34, 18));
      const sh = k.clone().lerp(n, .22); boots.push(tube([sh, calf.clone().lerp(n, .2), k.clone().lerp(n, .8), n], [.066, .066, .049, .046], 18, 18));
      const f = up2(loft([[-.075, .03, .075, -.0], [-.045, .04, .11, 0], [.02, .038, .1, .004], [.09, .044, .062, 0], [.15, .04, .044, 0], [.195, .024, .03, .004], [.21, .006, .016, .01]], 26, 18, .82));
      f.rotateX(i ? .42 : 0); f.rotateY(turn[i]); f.translate(n.x, n.y - (i ? .085 : .1), n.z); boots.push(f);
      // すね当てとひざ当て
      const dir = n.clone().sub(k).normalize(), q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V().crossVectors(dir, back).normalize(), dir.clone().negate(), back.clone().addScaledVector(dir, -back.dot(dir)).normalize()));
      const shin = shell(.062, .30, 1.25, .75); shin.applyQuaternion(q).translate(...k.clone().lerp(n, .5).toArray()); const kc = shell(.066, .13, 1.5, 1.05); kc.applyQuaternion(q).translate(...k.clone().addScaledVector(back, .006).toArray()); plates.push(shin, kc);
      cuffs.push(ringAt(sh, dir, .068, .008));
    }
    add(merge(pants), mD, this.g); add(merge(boots), mL, this.g); add(merge(plates), mS, this.g); add(merge(cuffs), mL, this.g);

    // ---- 胴：広い肩、締まった腰。前へ傾けてひねる ----
    const T = this.torso = new THREE.Group(); T.position.set(0, .9, -.01); this.g.add(T); this.lean = V(.2, -.28, .03);
    const st = [[-.07, .128, .1, -.09], [.02, .122, .092, -.088], [.12, .112, .08, -.085], [.24, .138, .09, -.108], [.36, .168, .098, -.122], [.46, .165, .092, -.105], [.53, .1, .07, -.066], [.6, .056, .055, -.05]];
    add(up(loft(st, 40, 32, .9)), mC, T); const mP = mat(new THREE.Color(L.leather).multiplyScalar(.8), { rough: .55, metal: .25, wrinkle: .01, side: THREE.DoubleSide });
    // 胸当て（前だけの装甲）と革帯
    const lam = []; for (let i = 0; i < 4; i++) { const g = shell(.184 - i * .007, .085, 1.2, .97); g.scale(.98, 1, .80); g.rotateX(-.16); g.translate(0, .44 - i * .058, .004 + (i ? -.004 * i : -.012)); lam.push(g); } this._lam = lam;
    const strap = (a, b, w, y, tilt, m) => { const pts = []; for (let i = 0; i <= 24; i++) { const t = i / 24 * Math.PI * 2; pts.push(V(Math.sin(t) * a, y + Math.sin(t) * tilt, Math.cos(t) * b + .008)); } add(new Tube(60, 6, { wide: 1, top: .28, bottom: .28, side: 0 }).set(pts, [w, w], V(0, 1, 0)).geo, m, T); };
    strap(.156, .156, .015, .33, .15, mL); add(merge(lam), mP, T); strap(.137, .108, .047, .045, .008, mD); strap(.142, .114, .02, .03, .02, mL); strap(.139, .112, .013, -.035, -.04, mL);
    add(merge([K(new THREE.BoxGeometry(.05, .044, .014).translate(0, .02, .118)), K(new THREE.BoxGeometry(.03, .03, .014).rotateZ(.6).translate(.07, .395, .155))]), mT, T);
    add(merge([K(new THREE.BoxGeometry(.05, .07, .035, 2, 2, 2).rotateY(1.2).translate(.135, -.03, .04)), K(new THREE.BoxGeometry(.045, .06, .035, 2, 2, 2).rotateY(1.7).translate(.14, -.03, -.03))]), mL, T);

    // ---- 腕：右は剣を後ろへ引き、左は間合いを測る ----
    const arms = [{ s: V(-.165, .455, -.01), e: V(-.35, .27, -.13), w: V(-.43, .06, -.03), r: 1 }, { s: V(.165, .455, .0), e: V(.345, .25, -.02), w: V(.40, .27, .24), r: 0 }], up1 = [], fore = [], glove = [], pl = [];
    for (const a of arms) {
      const d = a.w.clone().sub(a.e).normalize(), o = a.e.clone().sub(a.s.clone().lerp(a.w, .5)).normalize(); a.d = d;
      up1.push(tube([a.s.clone().multiply(V(.55, 1, 1)), a.s, a.s.clone().lerp(a.e, .5).addScaledVector(o, .01), a.e, a.e.clone().lerp(a.w, .35), a.w], [.05, .064, .054, .041, .046, .029], 32, 16));
      fore.push(tube([a.e.clone().lerp(a.w, .28), a.e.clone().lerp(a.w, .5), a.e.clone().lerp(a.w, .96)], [.05, .05, .037], 12, 14));
      const X = V().crossVectors(d, V(0, 1, .2)).normalize().multiplyScalar(-1), Yy = V().crossVectors(d, X).normalize(), B = new THREE.Matrix4().makeBasis(X, Yy, d).setPosition(a.w);
      const h = [loft([[-.02, .023, .019, -.019], [.02, .03, .018, -.018], [.07, .04, .016, -.018], [.095, .034, .012, -.014]], 14, 16, .75)];
      for (let i = 0; i < 4; i++) { const x = (i - 1.5) * .019, l = [.85, 1, .96, .78][i]; h.push(tube(P(a.r ? [[x, .004, .085], [x, -.004, .118], [x, -.036, .112], [x, -.042, .08]] : [[x, .002, .085], [x * 1.25, .002, .085 + .036 * l], [x * 1.4, -.012, .085 + .066 * l], [x * 1.45, -.03, .085 + .084 * l]]), [.0105, .010, .009, .006], 12, 8)); }
      h.push(tube(P(a.r ? [[.03, -.004, .035], [.042, -.03, .07], [.008, -.05, .1]] : [[.028, -.004, .03], [.05, -.018, .06], [.058, -.026, .095]]), [.013, .011, .007], 10, 8)); glove.push(merge(h).applyMatrix4(B)); a.B = B;
      const F = new THREE.Matrix4().makeBasis(V().crossVectors(d.clone().negate(), Yy.clone().negate()).normalize(), d.clone().negate(), Yy.clone().negate()); pl.push(shell(.052, .17, 1.35, .8).applyMatrix4(F).translate(...a.e.clone().lerp(a.w, .62).toArray()));
      // 重ねた肩当て
      const s = Math.sign(a.s.x), big = a.r ? .85 : 1.1; for (let i = 0; i < 3; i++) { const c = new THREE.SphereGeometry(.088 * big - i * .007, 24, 10, 0, 6.283, 0, 1.12).scale(1, .72, 1.12); c.rotateZ(-s * (.55 + i * .34)); pl.push(K(c.translate(a.s.x + s * (.006 + i * .02), a.s.y - .012 - i * .036, a.s.z))); }
    }
    add(merge(up1), mC, T); add(merge(fore), mL, T); add(merge(glove), mL, T); mS.side = THREE.DoubleSide; add(merge(pl), mS, T);

    // ---- 首まわりの布。よじれた輪を重ねる ----
    const cowl = []; for (let j = 0; j < 4; j++) { const p = []; for (let i = 0; i <= 20; i++) { const t = i / 20 * Math.PI * 2, w = Math.sin(t * 3 + j * 1.9) * .009 + Math.sin(t * 5 + j) * .005; p.push(V(Math.sin(t) * (.128 - j * .019 + w), .47 + j * .03 - Math.cos(t) * (.035 - j * .006) + w * .8, Math.cos(t) * (.112 - j * .014 + w) + .006)); } cowl.push(tube(p, [.029, .034, .028, .033, .029], 64, 10, { top: .8, bottom: .8 })); }
    add(merge(cowl), kind === 0 ? mat(L.scarf, { wrinkle: .03 }) : mC, T);

    // ---- フード：前へ張り出し、後ろへとがる。中は闇 ----
    const H = this.head = new THREE.Group(); H.position.set(0, .655, .03); T.add(H);
    const hood = r => loft([[-.215, .008, -.008, -.03], [-.16, .058, .052, -.068], [-.09, .098, .104, -.1], [-.01, .108, .134, -.112], [.06, .1, .137, -.108], [.108, .084, .126, -.098]].map(s => [s[0], s[1] * r, s[2] * r, s[3] * r]), 44, 40, .96, 1, (v, t, c, s) => { // 額の庇・頬の絞り・頂の筋
      const f = smooth(-.02, .11, v.z); if (s > 0) { v.z += f * .042 * s * s; v.y += .011 * Math.max(0, 1 - Math.abs(v.x) * 26); } else v.x *= 1 - f * .42 * s * s; if (Math.abs(c) > .5) v.z -= f * .02; v.y += .006 * Math.sin(v.z * 40 + 1) * (1 - f); });
    add(hood(1), mC, H); const inner = add(hood(.93), new THREE.MeshBasicMaterial({ color: 0x010103, side: THREE.DoubleSide }), H); inner.castShadow = false; inner.geometry.scale(1, 1, .9); add(K(new THREE.SphereGeometry(.09, 20, 16).scale(.9, 1.1, .85).translate(0, .012, .0)), inner.material, H);
    const src = hood(1), pos = src.attributes.position, rimP = []; for (let j = 0; j <= 40; j++) { const i = 44 * 41 + j; rimP.push(V(pos.getX(i), pos.getY(i), pos.getZ(i))); } add(tube(rimP, [.0055, .0055], 90, 7), mT, H);
    // 猫耳。寝かせて鋭く
    const ear = (r, o) => { const g = tube(P([[.052, .108, -.0 + o], [.078, .168, -.032 + o], [.098, .238, -.088 + o]]), [.041 * r, .029 * r, .002], 14, 14, { top: .42, bottom: .3 }); return [g, mirror(g)]; }; add(merge(ear(1, 0)), mC, H); add(merge(ear(.62, .0135)), mD, H);

    // ---- 髪：風で流れる細い束 ----
    const r = rng(4), hair = this.hair = []; for (let i = 0; i < 12; i++) { const s = i % 2 ? 1 : -1, t = new Tube(16, 6, { top: .16, bottom: .16 }); add(t.geo, mH, H); hair.push({ t, s, y: .075 - r() * .02, l: .13 + r() * .13, o: r(), z: -.012 + r() * .03, x: .05 + .024 * ((i >> 1) / 5), w: .012 + r() * .007 }); }

    // ---- 布：上着の裾・マント・首巻きの端 ----
    const cloth = (N, Q, fn, m, par = T) => { const g = new THREE.BufferGeometry(), p = new Float32Array((N + 1) * (Q + 1) * 3), uv = [], ix = []; for (let i = 0; i <= N; i++) for (let j = 0; j <= Q; j++) { uv.push(i / N, j / Q); if (i < N && j < Q) { const a = i * (Q + 1) + j; ix.push(a, a + 1, a + Q + 1, a + 1, a + Q + 2, a + Q + 1); } } g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); add(g, m, par); this.cloths.push({ g, p, N, Q, fn }); };
    const mTail = cmat(L.cloth, { wrinkle: .03, tear: kind === 2 ? .5 : .16, trim: kind !== 2, glow: glow * .6 }), mScarf = cmat(L.scarf, { wrinkle: .02, tear: .3 }), mCape = cmat(kind === 2 ? L.deep : L.cloth, { wrinkle: .035, tear: kind === 2 ? .7 : .42, glow: glow * .6 });
    // 腰から割れて流れる裾。体に沿って落ち、先だけが風で跳ねる
    const tail = (a0, a1, len, lift, ph, wx = .16) => cloth(12, 20, (u, v, W, out) => { const a = a0 + (a1 - a0) * u, fl = Math.sin(u * 9 + ph) * .016 * v, rr = .142 + .062 * smooth(0, .22, v) + v * .05 + fl, w = v * v; return out.set(Math.sin(a) * rr * 1.02 + w * (wx + .05 * Math.sin(W * 2.1 + ph + u)) + Math.sin(W * 4.2 - v * 5 + ph) * .022 * v, .015 - v * len + w * lift * (1 + .25 * Math.sin(W * 1.9 + ph)), Math.cos(a) * rr * .82 - w * (.26 + .05 * Math.sin(W * 2.6 - v * 3 + ph))); }, mTail);
    tail(.85, 1.9, .7, .1, 0); tail(-1.95, -.75, .7, .06, 2, -.1); tail(1.8, 3.05, .78, .2, 4); tail(3.2, 4.45, .74, .16, 1);
    // 前垂れ。踏み込んだ膝にかかって割れる
    cloth(10, 20, (u, v, W, out) => out.set((u - .5) * (.17 + .05 * v) + v * v * (.09 + .03 * Math.sin(W * 2.3)) - .01, .02 - v * .56 + v * v * .05, .125 + .13 * smooth(0, .5, v) - .05 * v * v + Math.sin(u * 7 + W * 2 - v * 4) * .012 * v), mTail);
    if (kind) cloth(26, 26, (u, v, W, out) => { const a = 1.75 + u * 2.8, w = v * v, rr = .15 + v * (.12 + .16 * Math.sin(u * Math.PI)); return out.set(Math.sin(a) * rr * (1.12 - .12 * v) + w * (.34 + .07 * Math.sin(W * 1.7)) + Math.sin(u * 13 - W * 1.5) * .024 * v, .47 - v * 1.18 + w * (.34 + .06 * Math.sin(W * 1.5)) + Math.sin(u * 6.283 + W * 2) * .02 * w, Math.cos(a) * rr * .85 - w * (.5 + .06 * Math.sin(W * 2.2 - v * 3)) + Math.cos(u * 15 - W * 2.4 + v * 4) * .028 * v); }, mCape);
    if (kind !== 1) for (const [ph, len, wd] of [[0, 1.05, .062], [2.2, .8, .05]]) cloth(4, 34, (u, v, W, out) => { const b = (u - .5) * 2 * wd * (1 - v * .35), s = Math.sin(W * 3 - v * 7 + ph); return out.set(-.03 + ph * .02 + v * len * .62 + s * .02 * v, .5 + b * (.75 + .25 * s) - v * len * .1 + Math.sin(W * 2.3 - v * 5.5 + ph) * .1 * v + v * v * .16, -.12 - v * len * .72 + b * .5 * Math.cos(v * 5 + ph) + Math.cos(W * 2.7 - v * 6 + ph) * .05 * v); }, mScarf);

    // ---- 剣 ----
    const W = this.sword = new THREE.Group(); T.add(W); const hand = arms[0]; W.position.copy(V(0, -.018, .098).applyMatrix4(hand.B));
    const b = []; const n = 24, sec = (t, w, d) => [V(-w, t, 0), V(0, t, d), V(w, t, 0), V(0, t, -d)], R = []; for (let i = 0; i <= n; i++) { const k = i / n, jag = kind === 2 ? 1 + .35 * Math.sin(k * 34) * (1 - k) : 1; R.push(sec(.05 + k * 1.08, (.021 - .006 * k) * (k > .9 ? (1 - k) * 10 : 1) * jag + .0004, .0052 * (k > .9 ? (1 - k) * 10 : 1) + .0002)); }
    const tri = []; for (let i = 0; i < n; i++) for (let j = 0; j < 4; j++) { const a = R[i][j], c = R[i][(j + 1) % 4], d = R[i + 1][j], e = R[i + 1][(j + 1) % 4]; for (const v of [a, c, d, c, e, d]) tri.push(v.x, v.y, v.z); } const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.Float32BufferAttribute(tri, 3)); bg.computeVertexNormals(); void b;
    add(bg, new THREE.MeshStandardMaterial({ color: kind === 2 ? 0x1a0508 : 0xd4dbe6, metalness: .95, roughness: .2, side: 2, emissive: kind === 2 ? 0xff1a28 : 0x24344e, emissiveIntensity: kind === 2 ? 1.5 : .5 }), W);
    add(merge([tube(P([[-.075, .035, 0], [0, .05, 0], [.075, .035, 0]]), [.006, .012, .005], 14, 8), K(new THREE.SphereGeometry(.017, 12, 10).translate(0, -.185, 0))]), mT, W); add(tube(P([[0, -.18, 0], [0, -.05, 0], [0, .05, 0]]), [.0135, .0145, .013], 10, 10), mL, W);
    // 柄を握りに通し、切っ先は斜め後ろの下へ
    this.q0 = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), V(-.62, -.34, -.5).normalize()); this.update(0);
  }
  update(T) {
    const v = V(), k = Math.sin(clamp(this.swing) * Math.PI), br = Math.sin(T * 1.9);
    for (const c of this.cloths) { let o = 0; for (let i = 0; i <= c.N; i++) for (let j = 0; j <= c.Q; j++) { c.fn(i / c.N, j / c.Q, T, v); c.p[o++] = v.x; c.p[o++] = v.y; c.p[o++] = v.z; } c.g.attributes.position.needsUpdate = true; c.g.computeVertexNormals(); }
    for (const h of this.hair) { const p = []; for (let i = 0; i < 5; i++) { const q = i / 4, w = Math.sin(T * 2.6 - q * 2 + h.o * 9) * .012 * q; p.push(V(h.s * (h.x + .014 * Math.sin(q * 2.4)) + q * q * h.l * (.1 + .3 * h.o) + w, h.y - q * h.l, .085 + h.z + .03 * Math.sin(q * 1.9) - q * q * .03 * h.o)); } h.t.set(p, [h.w * .8, h.w, h.w, h.w * .6, .0006], Hero.side); }
    const L = this.lean; this.torso.rotation.set(L.x + br * .012 + k * .15, L.y + k * 1.15, L.z); this.torso.position.y = .9 + br * .004; this.head.rotation.set(-.14 - k * .1, .3 - k * .7 + Math.sin(T * .6) * .04, 0);
    this.sword.quaternion.setFromAxisAngle(V(.3, 1, .2).normalize(), k * 2.3).multiply(this.q0);
  }
}
Hero.side = V(.75, 0, .66);
function up2(g) { return g; } // 足は前が +Z、上が +Y のまま
/** 前半分だけの装甲板。縦が Y、表が +Z */
function shell(r, h, flare, taper) { const N = 14, Q = 8, p = [], ix = [], uv = []; for (let i = 0; i <= N; i++) for (let j = 0; j <= Q; j++) { const a = (i / N - .5) * 2.3, t = j / Q, y = (t - .5) * h * (1 - .22 * (Math.abs(i / N - .5) * 2) ** 2), w = r * (taper + (1 - taper) * t) * (1 + (flare - 1) * .12 * Math.cos(t * 6.283)); p.push(Math.sin(a) * w, y, Math.cos(a) * w + .006 * Math.max(0, 1 - Math.abs(a) * 3)); uv.push(i / N, t); if (i < N && j < Q) { const k = i * (Q + 1) + j; ix.push(k, k + Q + 1, k + 1, k + 1, k + Q + 1, k + Q + 2); } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals(); return K(g); }
function ringAt(c, d, r, w) { const g = new THREE.TorusGeometry(r, w, 8, 26); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), d)); g.translate(c.x, c.y, c.z); return K(g); }
