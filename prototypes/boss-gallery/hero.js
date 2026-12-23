// 主人公サルサ。顔は描かない。フードの奥は闇で、輪郭・布の流れ・逆光で見せる。八頭身、およそ1.8m。
import * as THREE from 'three';
import { V, clamp, smooth, rng, Tube, tube, loft, merge, mirror } from './shape.js';
import { NOISE, time } from './skin.js';
const P = a => a.map(p => V(...p));
const K = g => { if (!g.index) { const n = g.attributes.position.count; g.setIndex([...Array(n).keys()]); } if (!g.attributes.aK) g.setAttribute('aK', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); return g; };
const up = g => g.rotateX(-Math.PI / 2); // 断面を下から上へ積む。上=背中、下=胸
const LOOK = [
  { cloth: 0x18233f, deep: 0x090f24, leather: 0x231b1d, steel: 0x5b6576, trim: 0xb08d3c, hair: 0x7a0b1c, scarf: 0x8e1024, rim: [.10, .16, .34], k: .5 },
  { cloth: 0x131c33, deep: 0x0a1026, leather: 0x1e1819, steel: 0x4a525f, trim: 0x94753a, hair: 0x5e0a18, scarf: 0x16213f, rim: [.10, .15, .30], k: .45 },
  { cloth: 0x090a12, deep: 0x050509, leather: 0x0b090c, steel: 0x1a1214, trim: 0x5a0a14, hair: 0x6e0a18, scarf: 0x14060a, rim: [1.0, .06, .10], k: .9 }
];

export class Hero {
  constructor(kind = 0) {
    const L = LOOK[kind], S = this; this.kind = kind; this.g = new THREE.Group(); this.swing = 0; this.cloths = [];
    const mat = (color, { rough = .85, metal = 0, wrinkle = 0, tear = 0, side = 0, glow = 0, trim = 0 } = {}) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, side, envMapIntensity: metal ? 1.1 : .55 });
      const u = { uT: time, uR: { value: new THREE.Vector3(...L.rim).multiplyScalar(L.k) }, uW: { value: wrinkle }, uTear: { value: tear }, uG: { value: glow }, uTr: { value: new THREE.Color(L.trim) } };
      m.userData.rim = u.uR; m.onBeforeCompile = s => {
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

    // ---- 脚。股・ひざ・足首で動く ----
    this.bones = {}; const bone = (n, ...parts) => { const b = new THREE.Group(); b.matrixAutoUpdate = false; for (const [g, m] of parts) add(g, m, b); this.g.add(b); return this.bones[n] = b; };
    for (const s of ['L', 'R']) {
      const thigh = tube([V(0, .05, -.01), V(0, -.1, .008), V(0, -.27, .008), V(0, -.42, .002), V(0, -.47, 0)], [.07, .094, .074, .057, .03], 26, 18);
      const calf = tube([V(0, .035, .004), V(0, -.02, .004), V(0, -.13, -.016), V(0, -.28, -.006), V(0, -.42, 0)], [.03, .056, .06, .045, .04], 24, 18);
      const boot = tube([V(0, -.08, -.01), V(0, -.16, -.014), V(0, -.3, -.004), V(0, -.42, 0), V(0, -.45, 0)], [.069, .067, .051, .047, .04], 20, 18);
      const shin = shell(.063, .30, 1.25, .78).translate(0, -.235, .004), knee = shell(.066, .13, 1.5, 1.05).translate(0, -.005, .006);
      bone('T' + s, [thigh, mD]); bone('S' + s, [calf, mD], [merge([boot, ringAt(V(0, -.085, -.01), V(0, 1, 0), .07, .008)]), mL], [merge([shin, knee]), mS]);
      const f = loft([[-.075, .03, .075, 0], [-.045, .04, .11, 0], [.02, .038, .1, .004], [.09, .044, .062, 0], [.15, .04, .044, 0], [.195, .024, .03, .004], [.21, .006, .016, .01]], 26, 18, .82); f.translate(0, -.1, 0); bone('F' + s, [f, mL]);
    }

    // ---- 胴：広い肩、締まった腰。前へ傾けてひねる ----
    const T = this.torso = new THREE.Group();  this.g.add(T); 
    const st = [[-.07, .128, .1, -.09], [.02, .122, .092, -.088], [.12, .112, .08, -.085], [.24, .138, .09, -.108], [.36, .168, .098, -.122], [.46, .165, .092, -.105], [.53, .1, .07, -.066], [.6, .056, .055, -.05]];
    add(up(loft(st, 40, 32, .9)), mC, T); const mP = mat(new THREE.Color(L.leather).multiplyScalar(.8), { rough: .55, metal: .25, wrinkle: .01, side: THREE.DoubleSide });
    // 胸当て（前だけの装甲）と革帯
    const lam = []; for (let i = 0; i < 4; i++) { const g = shell(.184 - i * .007, .085, 1.2, .97); g.scale(.98, 1, .80); g.rotateX(-.16); g.translate(0, .44 - i * .058, .004 + (i ? -.004 * i : -.012)); lam.push(g); } this._lam = lam;
    const strap = (a, b, w, y, tilt, m) => { const pts = []; for (let i = 0; i <= 24; i++) { const t = i / 24 * Math.PI * 2; pts.push(V(Math.sin(t) * a, y + Math.sin(t) * tilt, Math.cos(t) * b + .008)); } add(new Tube(60, 6, { wide: 1, top: .28, bottom: .28, side: 0 }).set(pts, [w, w], V(0, 1, 0)).geo, m, T); };
    strap(.156, .156, .015, .33, .15, mL); add(merge(lam), mP, T); strap(.137, .108, .047, .045, .008, mD); strap(.142, .114, .02, .03, .02, mL); strap(.139, .112, .013, -.035, -.04, mL);
    add(merge([K(new THREE.BoxGeometry(.05, .044, .014).translate(0, .02, .118)), K(new THREE.BoxGeometry(.03, .03, .014).rotateZ(.6).translate(.07, .395, .155))]), mT, T);
    add(merge([K(new THREE.BoxGeometry(.05, .07, .035, 2, 2, 2).rotateY(1.2).translate(.135, -.03, .04)), K(new THREE.BoxGeometry(.045, .06, .035, 2, 2, 2).rotateY(1.7).translate(.14, -.03, -.03))]), mL, T);

    // ---- 腕。肩・ひじ・手首で動く。肩当ては胴に付く ----
    mS.side = THREE.DoubleSide; const pl = [];
    for (const s of ['L', 'R']) {
      const right = s === 'R', sg = right ? -1 : 1, big = right ? .85 : 1.1;
      const ua = tube([V(0, .03, 0), V(0, -.04, 0), V(0, -.15, .004), V(0, -.27, 0), V(0, -.3, 0)], [.04, .06, .052, .042, .025], 22, 16), fa = tube([V(0, .025, 0), V(0, -.03, 0), V(0, -.1, -.004), V(0, -.24, 0)], [.024, .042, .046, .03], 20, 16), br = tube([V(0, -.07, 0), V(0, -.13, 0), V(0, -.235, 0)], [.051, .05, .037], 12, 14);
      bone('U' + s, [ua, mC]); bone('A' + s, [fa, mC], [br, mL], [shell(.052, .17, 1.35, .8).translate(0, -.15, 0).applyMatrix4(new THREE.Matrix4().makeRotationY(Math.PI)), mS]);
      const h = [loft([[-.02, .023, .019, -.019], [.02, .03, .018, -.018], [.07, .04, .016, -.018], [.095, .034, .012, -.014]], 14, 16, .75)];
      for (let i = 0; i < 4; i++) { const x = (i - 1.5) * .019, l = [.85, 1, .96, .78][i]; h.push(tube(P(right ? [[x, .004, .085], [x, -.004, .118], [x, -.036, .112], [x, -.042, .08]] : [[x, .002, .085], [x * 1.2, -.004, .085 + .034 * l], [x * 1.3, -.024, .085 + .058 * l], [x * 1.3, -.045, .085 + .066 * l]]), [.0105, .010, .009, .006], 12, 8)); }
      h.push(tube(P(right ? [[.03, -.004, .035], [.042, -.03, .07], [.008, -.05, .1]] : [[.028, -.004, .03], [.048, -.02, .06], [.052, -.032, .092]]), [.013, .011, .007], 10, 8)); bone('H' + s, [merge(h), mL]);
      for (let i = 0; i < 3; i++) { const c = new THREE.SphereGeometry(.088 * big - i * .007, 24, 10, 0, 6.283, 0, 1.12).scale(1, .72, 1.12); c.rotateZ(-sg * (.55 + i * .34)); pl.push(K(c.translate(sg * (.171 + i * .02), .443 - i * .036, -.005))); }
    }
    add(merge(pl), mS, T);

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
    const ear = (r, o) => { const g = tube(P(kind === 1 ? [[.056, .1, -.02 + o], [.1, .128, -.075 + o], [.135, .128, -.155 + o]] : [[.052, .108, -.0 + o], [.078, .168, -.032 + o], [.098, .238, -.088 + o]]), [.041 * r, .029 * r, .002], 14, 14, { top: .42, bottom: .3 }); return [g, mirror(g)]; }; add(merge(ear(1, 0)), mC, H); add(merge(ear(.62, .0135)), mD, H);

    // ---- 髪：風で流れる細い束 ----
    const r = rng(4), hair = this.hair = []; for (let i = 0; i < 8; i++) { const s = i % 2 ? 1 : -1, t = new Tube(16, 6, { top: .16, bottom: .16 }); add(t.geo, mH, H); hair.push({ t, s, y: .075 - r() * .02, l: .13 + r() * .13, o: r(), z: -.03 + r() * .02, x: .073 + .016 * ((i >> 1) / 3), w: .012 + r() * .007 }); }

    // ---- 布。粒をつないだ物理計算で、体の動きに遅れてついてくる ----
    const mTail = cmat(L.cloth, { wrinkle: .03, tear: kind === 2 ? .5 : .16, trim: kind !== 2, glow: glow * .6 }), mScarf = cmat(L.scarf, { wrinkle: .02, tear: .3 }), mCape = cmat(kind === 2 ? L.deep : L.cloth, { wrinkle: .035, tear: kind === 2 ? .7 : .42, glow: glow * .6 });
    const cloth = (N, Q, len, anchor, spread, m, o = {}) => { const g = new THREE.BufferGeometry(), n = (N + 1) * (Q + 1), p = new Float32Array(n * 3), uv = [], ix = []; for (let i = 0; i <= N; i++) for (let j = 0; j <= Q; j++) { uv.push(i / N, j / Q); if (i < N && j < Q) { const a = i * (Q + 1) + j; ix.push(a, a + 1, a + Q + 1, a + 1, a + Q + 2, a + Q + 1); } } g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); add(g, m, this.g).userData.cloth = 1; const A = []; for (let i = 0; i <= N; i++) A.push(anchor(i / N)); this.cloths.push({ g, p, q: new Float32Array(n * 3), N, Q, A, dl: len / Q, w0: A[0].distanceTo(A[1]), spread, wind: o.wind ?? 1, grav: o.grav ?? 1, fresh: true }); };
    const hipRing = (a0, a1) => u => { const a = a0 + (a1 - a0) * u; return V(Math.sin(a) * .15, .02, Math.cos(a) * .122); };
    cloth(6, 11, .74, hipRing(.8, 1.75), .75, mTail); cloth(6, 11, .7, hipRing(-1.75, -.7), .75, mTail); cloth(7, 12, .84, hipRing(1.78, 3.08), .8, mTail); cloth(7, 12, .8, hipRing(3.2, 4.5), .8, mTail); cloth(5, 10, .58, hipRing(-.55, .55), .35, mTail, { wind: .5, grav: 1.3 });
    if (kind) cloth(18, 16, kind === 1 ? 1.42 : 1.15, u => { const e = kind === 1 ? 1.0 : 1.7, a = e + u * (6.283 - 2 * e), q = Math.abs(Math.sin(a)); return V(Math.sin(a) * (kind === 1 ? .205 : .165), .5 - .035 * q, Math.cos(a) * .125 - .01); }, kind === 1 ? 1.9 : 1.3, mCape, { wind: kind === 1 ? 1.35 : 1.15, grav: .85 });
    if (kind !== 1) { cloth(3, 20, 1.35, u => V(-.03, .53 - u * .1, -.115), 0, mScarf, { wind: 2.3, grav: .35 }); cloth(3, 16, 1.0, u => V(.05, .52 - u * .09, -.115), 0, mScarf, { wind: 2.0, grav: .45 }); }

    // ---- 剣 ----
    const W = this.sword = new THREE.Group(); this.g.add(W);
    const b = []; const n = 24, sec = (t, w, d) => [V(-w, t, 0), V(0, t, d), V(w, t, 0), V(0, t, -d)], R = []; for (let i = 0; i <= n; i++) { const k = i / n, jag = kind === 2 ? 1 + .35 * Math.sin(k * 34) * (1 - k) : 1; R.push(sec(.05 + k * 1.08, (.021 - .006 * k) * (k > .9 ? (1 - k) * 10 : 1) * jag + .0004, .0052 * (k > .9 ? (1 - k) * 10 : 1) + .0002)); }
    const tri = []; for (let i = 0; i < n; i++) for (let j = 0; j < 4; j++) { const a = R[i][j], c = R[i][(j + 1) % 4], d = R[i + 1][j], e = R[i + 1][(j + 1) % 4]; for (const v of [a, c, d, c, e, d]) tri.push(v.x, v.y, v.z); } const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.Float32BufferAttribute(tri, 3)); bg.computeVertexNormals(); void b;
    add(bg, new THREE.MeshStandardMaterial({ color: kind === 2 ? 0x1a0508 : 0xd4dbe6, metalness: .95, roughness: .2, side: 2, emissive: kind === 2 ? 0xff1a28 : 0x24344e, emissiveIntensity: kind === 2 ? 1.5 : .5 }), W);
    add(merge([tube(P([[-.075, .035, 0], [0, .05, 0], [.075, .035, 0]]), [.006, .012, .005], 14, 8), K(new THREE.SphereGeometry(.017, 12, 10).translate(0, -.185, 0))]), mT, W); add(tube(P([[0, -.18, 0], [0, -.05, 0], [0, .05, 0]]), [.0135, .0145, .013], 10, 10), mL, W);
    // 太刀筋の光
    this.trail = { n: 72, a: [], p: new Float32Array(72 * 6), c: new Float32Array(72 * 2), g: new THREE.BufferGeometry() }; const tr = this.trail, ti = []; for (let i = 0; i < 71; i++) ti.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); tr.g.setAttribute('position', new THREE.BufferAttribute(tr.p, 3)); tr.g.setAttribute('k', new THREE.BufferAttribute(tr.c, 1)); tr.g.setIndex(ti);
    const tm = add(tr.g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: 2, blending: THREE.AdditiveBlending, uniforms: { c: { value: new THREE.Color(kind === 2 ? 0xff2030 : 0xa8ccff) } }, vertexShader: 'attribute float k;varying float v;void main(){v=k;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'uniform vec3 c;varying float v;void main(){gl_FragColor=vec4(c*v*4.,v);}' }), this.g); tm.castShadow = false;
    this.ghosts = []; this.gm = new THREE.MeshBasicMaterial({ color: kind === 2 ? 0xff2030 : 0x5f9cff, transparent: true, opacity: .3, blending: THREE.AdditiveBlending, depthWrite: false });
    this.x = POSE.idle.slice(); this.v = this.x.map(() => 0); this.jump = 0; this.off = V(); this.seq = null; this.hv = V(); this.hp = V(); this.hl = V(); this.land = 0; this.air = 0;
    for (let i = 0; i < 90; i++) this.update(i / 60 - 2, 1 / 60);
  }

  /** 動作を始める。jump / slash / dash / brace */
  play(k) { if (this.seq && this.seq.k === 'jump' && this.seq.t < .9 && k === 'jump') return; this.seq = { k, t: 0 }; }

  /** 時刻から、目標の姿勢・ばねの硬さ・宙に浮く高さを決める */
  plan(T, dt) {
    const s = this.seq; let pose = POSE.idle, w = 9, z = .85, J = 0, cut = 0; this.off.set(0, 0, 0); this.spin = 0;
    if (s) {
      const stop = s.k === 'slash' && [.236, .497, 1.092].some(h => s.t >= h && s.t < h + .009); this.slow = stop ? .16 : 1; const t = s.t += dt * this.slow;
      if (s.k === 'jump') { // 沈む→蹴る→ふわりと止まる→落ちる→膝で受ける
        const c = 1.0, half = .78, u = (t - c) / half; if (Math.abs(u) < 1) J = (this.jumpH ?? 2.7) * (1 - Math.abs(u) ** 2.5);
        this.spin = 6.2832 * smooth(.4, 1.24, t);
        if (t < c - half) { pose = POSE.crouch; w = 18; } else if (t < .56) { pose = POSE.launch; w = 19; } else if (t < 1.2) { pose = POSE.floaty; w = 7.5; } else if (t < c + half) { pose = POSE.fall; w = 11; }
        else if (t < 2.08) { pose = POSE.land; w = 25; z = .9; if (!s.hit) { s.hit = 1; this.land = 1; } } else { pose = POSE.idle; w = 5.5; if (t > 2.9) this.seq = null; }
      } else if (s.k === 'slash') { // 三段。溜めは短く、振りは一気に、振り抜きで止める
        const K = [[.0, 'a0', 16], [.16, 'a1', 40], [.215, 'a2', 34], [.42, 'b1', 38], [.475, 'b2', 32], [.74, 'c0', 15], [1.02, 'c1', 44], [1.07, 'c2', 36], [1.5, 'idle', 6]]; let k = K[0]; for (const q of K) if (t >= q[0]) k = q; pose = POSE[k[1]]; w = k[2]; z = .92; cut = (t > .15 && t < .34) || (t > .41 && t < .6) || (t > 1.0 && t < 1.2) ? 1 : 0;
        if (t > .74 && t < 1.07) J = .75 * Math.sin(clamp((t - .74) / .33) * Math.PI) ** .8; if (t > 1.07 && !s.hit) { s.hit = 1; this.land = .7; } this.off.z = .5 * smooth(.13, .22, t) + .45 * smooth(.4, .48, t) + .45 * smooth(.8, 1.05, t) - 1.4 * smooth(1.6, 2.3, t); if (t > 2.4) this.seq = null;
      } else if (s.k === 'dash') { // 沈んで消える。残像を残して横へ抜け、もう一度で戻る
        const D = 2.1, a = smooth(.16, .3, t), b = smooth(.86, 1.0, t); this.off.x = D * (a - b); pose = t < .16 ? POSE.crouch : t < .4 ? POSE.dash : t < .7 ? POSE.brake : t < .86 ? POSE.crouch : t < 1.08 ? POSE.dash : t < 1.4 ? POSE.brake : POSE.idle; w = t > 1.4 ? 7 : 26; this.spin = 1.35 * (smooth(.05, .16, t) - 2 * smooth(.6, .82, t) + smooth(1.15, 1.6, t));
        if ((t > .16 && t < .31) || (t > .86 && t < 1.01)) { s.g = (s.g ?? 0) + dt; if (s.g > .04) { s.g = 0; this.ghost(); } } J = .1 * (Math.sin(a * Math.PI) + Math.sin(b * Math.PI)); if (t > 1.9) this.seq = null;
      } else if (s.k === 'brace') { pose = POSE.brace; w = 13; this.off.z = -.25 * smooth(.2, .9, t); if (t > 1.9) this.seq = null; }
    }
    this.cut = cut; return { pose, w, z, J };
  }
  ghost() { this.g.updateMatrixWorld(true); const G = new THREE.Group(), inv = this.g.matrixWorld.clone().invert(); this.g.traverse(m => { if (!m.isMesh || m.material.isShaderMaterial || m.userData.ghost) return; const c = new THREE.Mesh(m.userData.cloth ? m.geometry.clone() : m.geometry, this.gm.clone()); c.userData.ghost = 1; c.userData.own = m.userData.cloth; c.matrixAutoUpdate = false; c.matrix.multiplyMatrices(inv, m.matrixWorld); c.frustumCulled = false; G.add(c); }); this.g.add(G); this.ghosts.push({ G, t: 0 }); }

  update(T, dt = .016) {
    dt = clamp(dt, .001, .05); const X = this.x, Vv = this.v, { pose, w, z, J } = this.plan(T, dt), idle = pose === POSE.idle, br = Math.sin(T * 1.7), sway = Math.sin(T * .53) * .6 + Math.sin(T * .91 + 2) * .4;
    // ばねで目標の姿勢へ。硬さで緩急、減衰で余韻が決まる
    const sd = dt * (this.seq ? this.slow ?? 1 : 1), nn = Math.ceil(sd / .009), h = sd / nn; for (let s = 0; s < nn; s++) for (let i = 0; i < X.length; i++) { let g = pose[i]; if (idle) { if (i === 0) g += sway * .022; if (i === 1) g += br * .009 - .012; if (i === 5) g += br * .022; if (i === 7) g += sway * .03; if (i === 9) g += sway * .1; if (i > 20 && i < 27) g += br * .008; } Vv[i] += (w * w * (g - X[i]) - 2 * z * w * Vv[i]) * h; X[i] += Vv[i] * h; }
    const dj = (J - this.jump) / dt; this.jump = J; this.vy = dj; this.air = J > .02 ? 1 : 0; this.land = Math.max(0, this.land - dt * 2.4);
    const O = V(this.off.x, J, this.off.z), Ry = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), this.spin), G = v => v.applyQuaternion(Ry).add(O);
    const T0 = this.torso; const pel = G(V(X[0], X[1], X[2])), pq = Ry.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(X[4], X[3], 0, 'YXZ')));
    T0.position.copy(pel); T0.quaternion.copy(Ry).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(X[5], X[6], X[7], 'YXZ'))); this.head.rotation.set(X[8], X[9], X[10], 'YXZ'); T0.updateMatrix();
    const B = this.bones, limb = (a, b, l1, l2, pole, n1, n2) => { const d = b.clone().sub(a), L = Math.min(d.length(), (l1 + l2) * .998); d.normalize(); const c = clamp((l1 * l1 + L * L - l2 * l2) / (2 * l1 * L), -1, 1), p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize(), m = a.clone().addScaledVector(d, l1 * c).addScaledVector(p, l1 * Math.sqrt(1 - c * c)), e = a.clone().addScaledVector(d, L); seg(B[n1], a, m, p); seg(B[n2], m, e, p); return { m, e, p }; };
    const col = this.col = [[pel.clone().add(V(0, .02, 0)), .135], [V(0, .3, 0).applyMatrix4(T0.matrix), .15], [V(.17, .42, 0).applyMatrix4(T0.matrix), .1], [V(-.17, .42, 0).applyMatrix4(T0.matrix), .1]];
    for (const [s, sg, o] of [['L', 1, 11], ['R', -1, 16]]) {
      const hip = V(sg * .088, -.02, 0).applyQuaternion(pq).add(pel), foot = G(V(X[o], X[o + 1], X[o + 2])), fy = X[o + 4]; const pole = V(Math.sin(fy) * .6 + sg * .12, .25, 1).applyQuaternion(Ry);
      const k = limb(hip, foot, .44, .42, pole, 'T' + s, 'S' + s), F = B['F' + s]; F.matrix.compose(k.e, Ry.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(X[o + 3], fy, 0, 'YXZ'))), V(1, 1, 1)); F.matrixWorldNeedsUpdate = true;
      col.push([hip.clone().lerp(k.m, .4), .105], [hip.clone().lerp(k.m, .8), .085], [k.m.clone().lerp(k.e, .3), .08], [k.m.clone().lerp(k.e, .75), .07]);
    }
    for (const [s, sg, o] of [['L', 1, 21], ['R', -1, 24]]) {
      const sh = V(sg * .165, .452, -.005).applyMatrix4(T0.matrix), hd = V(X[o], X[o + 1], X[o + 2]).applyMatrix4(T0.matrix), pole = V(sg * .75, -.55, -.7).applyQuaternion(T0.quaternion), k = limb(sh, hd, .275, .245, pole, 'U' + s, 'A' + s);
      const d = k.e.clone().sub(k.m).normalize(), H = B['H' + s]; let x; if (s === 'R') { // 剣の向きに合わせて手首を返す
        const sd = V(X[27], X[28], X[29]).normalize().applyQuaternion(T0.quaternion), z2 = d.clone().addScaledVector(sd, -d.dot(sd)).normalize(); x = sd; H.matrix.makeBasis(x, V().crossVectors(z2, x), z2).setPosition(k.e); this.sword.position.copy(V(0, -.018, .098).applyMatrix4(H.matrix)); this.sword.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V().crossVectors(sd, z2), sd, z2)); this.sword.updateMatrix();
      } else { x = V(sg * .3, .8, .1).applyQuaternion(T0.quaternion); x.addScaledVector(d, -x.dot(d)).normalize(); H.matrix.makeBasis(x, V().crossVectors(d, x), d).setPosition(k.e); } H.matrixWorldNeedsUpdate = true;
    }
    // 太刀筋
    const tr = this.trail; tr.T = (tr.T ?? 0) + dt; const sp0 = this.sword.position.clone(), sd0 = V(0, 1, 0).applyQuaternion(this.sword.quaternion); tr.a.unshift([sp0, sd0, this.cut, tr.T]); while (tr.a.length > 2 && tr.T - tr.a[tr.a.length - 1][3] > .17) tr.a.pop();
    for (let i = 0; i < tr.n; i++) { const m = tr.a.length - 1, f = i / (tr.n - 1) * m, k = Math.min(m - 1, Math.floor(f)), u = f - k, A = tr.a[Math.max(0, k)], B2 = tr.a[Math.min(m, k + 1)], q = i / (tr.n - 1), e = A[2] * (1 - u) + B2[2] * u, fade = e * (1 - q) ** 1.3, c = A[0].clone().lerp(B2[0], u), d = A[1].clone().lerp(B2[1], u).normalize(), inn = 1.13 - .40 * Math.sin(Math.min(1, q * 1.15 + .06) * Math.PI) ** .8; tr.p.set([c.x + d.x * inn, c.y + d.y * inn, c.z + d.z * inn, c.x + d.x * 1.14, c.y + d.y * 1.14, c.z + d.z * 1.14], i * 6); tr.c[i * 2] = 0; tr.c[i * 2 + 1] = fade; } tr.g.attributes.position.needsUpdate = tr.g.attributes.k.needsUpdate = true;
    for (const q of this.ghosts) { q.t += dt; const o = .26 * (1 - q.t / .55); q.G.children.forEach(m => { m.material.opacity = Math.max(0, o); }); if (q.t > .55) { this.g.remove(q.G); q.G.children.forEach(m => { m.material.dispose(); if (m.userData.own) m.geometry.dispose(); }); } } this.ghosts = this.ghosts.filter(q => q.t <= .55);
    this.cloth(T, dt);
    // 髪は頭の動きに遅れる
    const hp = V(0, .65, 0).applyMatrix4(T0.matrix), vel = hp.clone().sub(this.hp).divideScalar(dt); this.hp.copy(hp); if (vel.length() > 30) vel.set(0, 0, 0); const loc = vel.applyQuaternion(T0.quaternion.clone().invert()); this.hv.lerp(loc, 1 - Math.exp(-dt * 7)); this.hl.lerp(this.hv.clone().multiplyScalar(-.035).clampLength(0, .2), 1 - Math.exp(-dt * 9));
    for (const h2 of this.hair) { const p = []; for (let i = 0; i < 5; i++) { const q = i / 4, w2 = (fnoise(T * .9 + h2.o * 9 - q * .5) - .5) * .05 * q; p.push(V(h2.s * (h2.x + .014 * Math.sin(q * 2.4)) + q * q * h2.l * (.1 + .3 * h2.o) + w2 + this.hl.x * q * q, h2.y - q * h2.l + Math.max(0, this.hl.y) * q * q * 1.2, .085 + h2.z + .03 * Math.sin(q * 1.9) - q * q * .03 * h2.o + this.hl.z * q * q)); } h2.t.set(p, [h2.w * .8, h2.w, h2.w, h2.w * .6, .0006], Hero.side); }
  }

  cloth(T, dt) {
    const steps = Math.max(1, Math.round(dt / .0095)), h = dt / steps, a = V(), gust = .65 + .7 * fnoise(T * .45) + .35 * fnoise(T * 1.7 + 9), M = this.torso.matrix, cs = Math.cos(this.spin), sn = Math.sin(this.spin);
    for (const c of this.cloths) {
      const { p, q, N, Q, A, dl, w0 } = c, dr = this.spin - (c.sp ?? 0), ca = Math.cos(dr * .85), sa = Math.sin(dr * .85), _ = (c.sp = this.spin); if (Math.abs(dr) > 1e-4 && Math.abs(dr) < 2) for (const b of [p, q]) for (let o = 0; o < b.length; o += 3) { const x = b[o] - this.off.x, z = b[o + 2] - this.off.z; b[o] = this.off.x + x * ca + z * sa; b[o + 2] = this.off.z - x * sa + z * ca; } const R = Q + 1, at = c.A.map(v => v.clone().applyMatrix4(M));
      if (c.fresh) { for (let i = 0; i <= N; i++) for (let j = 0; j <= Q; j++) { const o = (i * R + j) * 3, k = j * dl; p[o] = q[o] = at[i].x + k * .3; p[o + 1] = q[o + 1] = at[i].y - k * .7; p[o + 2] = q[o + 2] = at[i].z - k * .5; } c.fresh = false; }
      for (let s = 0; s < steps; s++) {
        for (let i = 0; i <= N; i++) for (let j = 0; j <= Q; j++) { const o = (i * R + j) * 3; if (!j) { const f = (s + 1) / steps; for (let k = 0; k < 3; k++) { const t = at[i].getComponent(k); q[o + k] = p[o + k]; p[o + k] += (t - p[o + k]) * (1 / (steps - s)); } void f; continue; }
          const v = j / Q, tu = fnoise(T * 1.3 + i * .35 / N - v * 1.6 + c.dl * 90) - .5, tw = fnoise(T * 1.9 + 40 + i * .9 / N - v * 2.2) - .5, W = c.wind, wx = (1.25 + tu * 2.6) * gust * W, wy = (.25 + tw * 2.4) * gust * W * .7, wz = (-1.55 + tw * 2.0) * gust * W, d = 2.6, wX = wx * cs + wz * sn, wZ = -wx * sn + wz * cs;
          for (let k = 0; k < 3; k++) { const ve = clamp((p[o + k] - q[o + k]) / h, -14, 14), ac = ((k === 0 ? wX : k === 1 ? wy : wZ) - ve) * d - (k === 1 ? 7.2 * c.grav : 0); q[o + k] = p[o + k]; p[o + k] += ve * h * .995 + ac * h * h; } }
        for (let it = 0; it < 4; it++) {
          for (let i = 0; i <= N; i++) for (let j = 0; j < Q; j++) link(p, (i * R + j) * 3, (i * R + j + 1) * 3, dl, j ? .5 : 1);
          for (let j = 1; j <= Q; j++) { const wd = w0 * (1 + c.spread * j / Q); for (let i = 0; i < N; i++) link(p, (i * R + j) * 3, ((i + 1) * R + j) * 3, wd, .5); }
          if (it === 1) for (let i = 0; i <= N; i++) for (let j = 0; j < Q - 1; j++) link(p, (i * R + j) * 3, (i * R + j + 2) * 3, dl * 1.96, j ? .5 : 1, .25);
        }
        for (let i = 0; i <= N; i++) for (let j = 1; j <= Q; j++) { const o = (i * R + j) * 3; for (const [ce, r] of this.col) { const dx = p[o] - ce.x, dy = p[o + 1] - ce.y, dz = p[o + 2] - ce.z, l = dx * dx + dy * dy + dz * dz, rr = r + .012; if (l < rr * rr && l > 1e-6) { const f = rr / Math.sqrt(l); p[o] = ce.x + dx * f; p[o + 1] = ce.y + dy * f; p[o + 2] = ce.z + dz * f; } } if (p[o + 1] < .015) p[o + 1] = .015; }
      }
      void a; c.g.attributes.position.needsUpdate = true; c.g.computeVertexNormals();
    }
  }
}
// 姿勢: 骨盤xyz, 向き,前傾 | 胴 | 頭 | 左足xyz,つま先,向き | 右足 | 左手 | 右手 | 剣の向き
const POSE = {
  idle: [0, .87, 0, -.3, .05, .16, -.34, .03, -.1, .42, 0, .17, .1, .27, 0, .12, -.18, .1, -.27, 0, -.75, .33, .1, .2, -.36, .0, -.04, -.45, -.5, -.6],
  crouch: [0, .6, .02, -.1, .2, .62, -.18, 0, -.5, .2, 0, .15, .1, .2, 0, .15, -.17, .1, -.2, .25, -.4, .4, .05, -.18, -.42, .1, -.2, -.35, .1, -.9],
  launch: [0, .98, 0, -.2, -.1, .04, .16, .04, .3, -.1, 0, .12, .56, .2, .5, .1, -.1, .1, -.24, 1.15, -.1, .42, .46, .08, -.42, .1, -.22, -.35, -.55, -.75],
  floaty: [0, .95, 0, .3, -.05, -.12, .3, .1, .22, -.1, 0, .14, .5, .06, .7, .1, -.14, .34, -.36, 1.2, -.15, .54, .4, .02, -.5, .34, -.12, -.8, .3, -.5],
  fall: [0, .92, 0, -.2, .1, .3, -.15, .06, .02, .2, 0, .17, .36, .3, -.1, .1, -.16, .16, -.26, .75, -.3, .55, .2, .04, -.48, .16, -.24, -.6, .12, -.8],
  land: [0, .5, .02, -.15, .25, .66, -.3, .05, -.55, .3, 0, .22, .1, .3, 0, .25, -.24, .13, -.32, .55, -.4, .34, -.06, .36, -.5, .28, -.12, -.85, .3, -.4],
  dash: [0, .74, .06, 0, .35, .95, .08, 0, -.75, 0, 0, .1, .22, .42, .2, 0, -.1, .3, -.55, 1.2, 0, .3, .1, -.32, -.32, .1, -.34, -.2, .05, -1],
  brake: [0, .62, -.1, -.5, .05, .3, -.75, .06, -.2, .8, 0, .2, .1, .42, -.1, .3, -.24, .1, -.34, .1, -.9, .46, .3, .1, -.45, .1, -.14, -.7, -.1, -.7],
  brace: [0, .68, -.08, -.55, .05, .34, -.75, 0, -.1, .7, 0, .18, .1, .3, 0, .15, -.24, .1, -.4, 0, -.95, .12, .5, .3, -.38, .14, .0, -.35, .75, .5],
  a0: [-.02, .78, -.18, -.85, 0, .16, -1.2, -.08, 0, 1.0, 0, .2, .3, .12, -.3, 0, -.22, .1, -.36, .1, -.85, .3, .32, .3, -.36, .55, -.16, -.45, .55, -.7],
  a1: [.05, .62, .42, .15, .15, .4, .0, 0, -.28, .1, 0, .18, .1, .86, 0, .05, -.22, .16, -.4, .9, -.4, .36, .2, 0, -.1, .4, .44, -.25, .2, .95],
  a2: [.07, .56, .52, .75, .15, .42, 1.05, .08, -.34, -.8, 0, .18, .1, .86, 0, .05, -.22, .18, -.4, 1.1, -.2, .42, .15, -.16, .24, .14, .3, .85, -.45, .25],
  b1: [.02, .72, .5, 0, .08, .2, .1, 0, -.18, 0, 0, .2, .1, .72, 0, .1, -.24, .14, .5, .3, -.3, .36, .15, -.05, -.02, .28, .47, .15, -.05, 1],
  b2: [-.05, .8, .56, -.8, 0, -.08, -1.05, -.1, 0, .9, 0, .18, .12, .5, .3, .2, -.24, .1, .95, 0, -.4, .34, .1, .2, -.44, .5, .12, -.85, .6, .15],
  c0: [0, .95, .2, -.1, -.1, -.3, -.15, 0, .15, .1, 0, .14, .42, .34, .3, 0, -.14, .24, -.22, 1, -.1, .1, .78, .06, -.06, .8, -.02, 0, .35, -.95],
  c1: [0, .8, .3, 0, .2, .3, 0, 0, -.2, 0, 0, .16, .12, .6, 0, 0, -.18, .14, -.2, .7, -.1, .06, .42, .4, -.02, .5, .42, 0, .3, .95],
  c2: [0, .55, .36, 0, .3, .72, .05, 0, -.6, 0, 0, .18, .1, .62, 0, .1, -.2, .13, -.26, .7, -.2, .12, .1, .38, -.02, .12, .42, .05, -.5, .85]
};
const seg = (b, a, e, front) => { const y = a.clone().sub(e).normalize(), z = front.clone().addScaledVector(y, -front.dot(y)).normalize(); b.matrix.makeBasis(V().crossVectors(y, z), y, z).setPosition(a); b.matrixWorldNeedsUpdate = true; };
const link = (p, a, b, l, wa, k = 1) => { const x = p[b] - p[a], y = p[b + 1] - p[a + 1], z = p[b + 2] - p[a + 2], d = Math.sqrt(x * x + y * y + z * z) || 1e-6, f = (d - l) / d * k, u = f * (wa === 1 ? 0 : .5), v = f * (wa === 1 ? 1 : .5); p[a] += x * u; p[a + 1] += y * u; p[a + 2] += z * u; p[b] -= x * v; p[b + 1] -= y * v; p[b + 2] -= z * v; };
/** なめらかで繰り返しの見えない揺らぎ 0〜1 */
export function fnoise(t) { const i = Math.floor(t), f = t - i, h = n => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); }, u = f * f * (3 - 2 * f); return h(i) + (h(i + 1) - h(i)) * u; }
Hero.side = V(.75, 0, .66);
function up2(g) { return g; } // 足は前が +Z、上が +Y のまま
/** 前半分だけの装甲板。縦が Y、表が +Z */
function shell(r, h, flare, taper) { const N = 14, Q = 8, p = [], ix = [], uv = []; for (let i = 0; i <= N; i++) for (let j = 0; j <= Q; j++) { const a = (i / N - .5) * 2.3, t = j / Q, y = (t - .5) * h * (1 - .22 * (Math.abs(i / N - .5) * 2) ** 2), w = r * (taper + (1 - taper) * t) * (1 + (flare - 1) * .12 * Math.cos(t * 6.283)); p.push(Math.sin(a) * w, y, Math.cos(a) * w + .006 * Math.max(0, 1 - Math.abs(a) * 3)); uv.push(i / N, t); if (i < N && j < Q) { const k = i * (Q + 1) + j; ix.push(k, k + Q + 1, k + 1, k + 1, k + Q + 1, k + Q + 2); } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals(); return K(g); }
function ringAt(c, d, r, w) { const g = new THREE.TorusGeometry(r, w, 8, 26); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), d)); g.translate(c.x, c.y, c.z); return K(g); }
