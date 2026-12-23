// 主人公サルサ。形は1つ、描き方を3通り切り替える。身長およそ1.75m。
import * as THREE from 'three';
import { V, clamp, Tube, tube, loft, mirror, merge, swordGeo } from './shape.js';
import { NOISE, time } from './skin.js';
const P = a => a.map(p => V(...p)), HOOD = '#233a74', DARK = '#182850', HAIR = '#c3112f', TRIM = '#b39e4b', SKIN = '#f3d5c0';
const withK = g => { if (!g.attributes.aK) g.setAttribute('aK', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); return g; };
const ball = (r, x, y, z, a = 1, b = 1, c = 1) => withK(new THREE.SphereGeometry(r, 20, 16).scale(a, b, c).translate(x, y, z));

// 顔。キャラクターデザイン初案の線をそのまま描く
function faceTexture(style) {
  const c = document.createElement('canvas'); c.width = c.height = 1024; const x = c.getContext('2d');
  x.fillStyle = style === 2 ? '#3a2b30' : SKIN; x.fillRect(0, 0, 1024, 1024);
  x.setTransform(6.4, 0, 0, 6.4, 512 - 200 * 6.4, 540 - 222 * 6.4);
  const p = (d, f, s, w) => { const q = new Path2D(d); if (f) { x.fillStyle = f; x.fill(q); } if (s) { x.strokeStyle = s; x.lineWidth = w; x.lineCap = 'round'; x.stroke(q); } }, dot = (a, b, r, f) => { x.fillStyle = f; x.beginPath(); x.arc(a, b, r, 0, 7); x.fill(); };
  if (style !== 2) { const g = x.createRadialGradient(200, 200, 30, 200, 215, 78); g.addColorStop(0, 'rgba(180,90,70,0)'); g.addColorStop(1, 'rgba(150,70,60,.38)'); x.fillStyle = g; x.fillRect(100, 100, 200, 200); }
  p('M147,196 L191,205', 0, '#3a1016', 4.4); p('M253,196 L209,205', 0, '#3a1016', 4.4);
  for (const [d, a, b] of [['M150,222 Q170,208 192,216 L190,228 Q172,234 152,226 Z', 173, 'M145,223 Q170,204 196,216'], ['M250,222 Q230,208 208,216 L210,228 Q228,234 248,226 Z', 227, 'M255,223 Q230,204 204,216']]) {
    x.save(); x.clip(new Path2D(d)); x.fillStyle = style === 2 ? '#1a0508' : '#fff'; x.fillRect(140, 200, 120, 40); dot(a, 221, 9.4, style === 2 ? '#ff2a3c' : HAIR); dot(a, 221, 4.7, style === 2 ? '#ffd0c8' : '#120608'); dot(a + 3, 217.5, 2.3, '#fff'); x.fillStyle = 'rgba(40,10,20,.3)'; x.fillRect(140, 206, 120, 9); x.restore(); p(b, 0, '#160c10', 4.6);
  }
  p('M199,241 L196.5,251 L201,252', 0, 'rgba(160,95,75,.75)', 1.8); p('M188,268 Q200,270 212,266', 0, '#8d463c', 2.6);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
// 上着。縁に黄色の線
function coatTexture(style) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const x = c.getContext('2d'); x.fillStyle = style === 2 ? '#0d1020' : HOOD; x.fillRect(0, 0, 1024, 512);
  const g = x.createLinearGradient(0, 0, 0, 512); g.addColorStop(0, 'rgba(0,0,10,.35)'); g.addColorStop(.4, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(5,8,30,.4)'); x.fillStyle = g; x.fillRect(0, 0, 1024, 512);
  if (style === 1) for (let i = 0; i < 5000; i++) { x.fillStyle = `rgba(${Math.random() > .5 ? '255,255,255' : '0,0,0'},.035)`; x.fillRect(Math.random() * 1024, Math.random() * 512, 2, 12); }
  x.strokeStyle = style === 2 ? '#e0283c' : style === 1 ? '#a5894a' : TRIM; x.lineWidth = 16; x.strokeRect(20, -40, 984, 526); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.flipY = false; return t;
}

export class Hero {
  constructor(style = 0) {
    this.style = style; this.g = new THREE.Group(); this.swing = 0;
    const toon = style === 0, ink = style === 2, map = {};
    if (toon) { const d = new Uint8Array([92, 92, 92, 255, 176, 176, 176, 255, 255, 255, 255, 255]); this.ramp = new THREE.DataTexture(d, 3, 1); this.ramp.magFilter = this.ramp.minFilter = THREE.NearestFilter; this.ramp.needsUpdate = true; }
    const mat = (color, o = {}) => { if (style === 1 && !o.keep && o.cloth) color = new THREE.Color(color).multiplyScalar(.55);
      if (toon) return new THREE.MeshToonMaterial({ color, gradientMap: this.ramp, map: o.map ?? null, side: o.side ?? 0, emissive: o.em ?? 0 });
      const m = new THREE.MeshStandardMaterial({ color: ink && !o.map && !o.keep ? new THREE.Color(color).multiplyScalar(.16) : color, map: o.map ?? null, side: o.side ?? 0, roughness: ink ? .55 : o.rough ?? .8, metalness: o.metal ?? 0, emissive: o.em ?? 0, emissiveIntensity: o.ei ?? 1 });
      m.onBeforeCompile = s => { s.uniforms.uT = time; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vO;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvO=position;');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vO;uniform float uT;${NOISE}`).replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + (ink ? 'float fr=pow(1.-abs(dot(normal,normalize(vViewPosition))),2.6);totalEmissiveRadiance+=vec3(.95,.07,.12)*fr*(.55+.8*n3(vO*9.-vec3(0,uT*1.6,0)));' : o.cloth ? 'diffuseColor.rgb*=.78+.4*fbm(vO*22.);float fz=pow(1.-abs(dot(normal,normalize(vViewPosition))),3.);diffuseColor.rgb+=vec3(.05,.07,.13)*fz;' : '')); };
      m.customProgramCacheKey = () => 'h' + style + (o.cloth ? 1 : 0); return m;
    };
    const DS = THREE.DoubleSide, mCoat = mat('#ffffff', { map: coatTexture(style), side: DS, cloth: 1 }), mHood = mat(HOOD, { side: DS, cloth: 1 }), mDark = mat(DARK, { side: DS, cloth: 1 }), mHair = mat(HAIR, { rough: .45, side: DS, em: toon ? 0x2a0006 : 0x180003 }), mTrim = mat(style === 1 ? '#a5894a' : ink ? '#ff3348' : TRIM, { keep: 1, metal: .7, rough: .35, em: ink ? 0xd01028 : 0, ei: 1.6 }), mPants = mat('#20222e', { cloth: 1 }), mBoot = mat('#2b2024', { rough: .5 }), mSkin = mat(ink ? '#7a5a58' : SKIN, { rough: .55 }), mFace = mat('#ffffff', { map: faceTexture(style), rough: .6, em: ink ? 0xffffff : 0, ei: .9 });
    if (ink) mFace.emissiveMap = (() => { const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, 256, 256); for (const a of [173, 227]) { const X = 128 + (a - 200) * 1.6, Yy = 135 + (221 - 222) * 1.6, g = x.createRadialGradient(X, Yy, 1, X, Yy, 17); g.addColorStop(0, '#ff5a50'); g.addColorStop(.5, '#d0101e'); g.addColorStop(1, '#000'); x.globalCompositeOperation = 'lighter'; x.fillStyle = g; x.fillRect(0, 0, 256, 256); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
    const line = toon ? new THREE.MeshBasicMaterial({ color: 0x10131f, side: THREE.BackSide }) : null;
    if (line) line.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed=position+normalize(normal)*.0065;').replace('void main() {', 'void main() {\n#ifndef USE_ENVMAP\n#endif\n'); };
    const add = (g, m, par = this.g, o = 1) => { const e = new THREE.Mesh(g, m); e.castShadow = true; e.receiveShadow = !toon; e.frustumCulled = false; par.add(e); if (line && o) { const l = new THREE.Mesh(g, line); l.frustumCulled = false; par.add(l); } return e; };
    const both = g => [g, mirror(g)]; void clamp; void map;

    // 脚。左足を前に出した構え
    const leg = (hip, knee, ank) => [tube(P([hip, knee, [ank[0], ank[1] + .2, ank[2]], ank]), [.1, .092, .07, .062], 18, 14), ank];
    const legs = [leg([.095, .92, 0], [.17, .52, .13], [.2, .12, .1]), leg([-.095, .92, 0], [-.18, .52, -.02], [-.26, .12, -.22])];
    add(merge(legs.map(l => l[0])), mPants);
    const boot = (a, r) => { const g = merge([tube(P([[0, .32, 0], [0, .16, 0], [0, .05, 0]]), [.085, .072, .07], 8, 14), loft([[-.09, .045, .1, -.0], [-.03, .06, .13, 0], [.08, .062, .09, 0], [.17, .055, .06, 0], [.215, .02, .03, 0]], 16, 14, .75)]); g.rotateY(r); g.translate(a[0], a[1] - .115, a[2]); return g; };
    add(merge([boot(legs[0][1], .25), boot(legs[1][1], -.65)]), mBoot); add(merge([legs[0], legs[1]].map(l => withK(new THREE.TorusGeometry(.084, .009, 6, 24).rotateX(Math.PI / 2).translate(l[1][0], l[1][1] + .2, l[1][2])))), mTrim, this.g, 0);

    const T = this.torso = new THREE.Group(); this.g.add(T);
    add(tube(P([[0, .9, 0], [0, 1.02, .005], [0, 1.2, .015], [0, 1.36, .005], [0, 1.47, 0]]), [.135, .112, .15, .14, .052], 22, 22, { wide: 1.12, top: .78, bottom: .78 }), mHood, T);
    add(merge([tube(P([[0, 1.0, .118], [0, 1.12, .125], [0, 1.24, .14]]), [.007, .007, .007], 10, 6)]), mTrim, T, 0);
    const belt = withK(new THREE.TorusGeometry(.142, .02, 8, 40).rotateX(Math.PI / 2).scale(1.08, 1.5, .82).translate(0, 1.0, .004)); add(belt, mBoot, T); add(withK(new THREE.BoxGeometry(.06, .05, .02).translate(0, 1.0, .125)), mTrim, T, 0);
    // 腕。右手に剣を低く引き、左手は前へ
    const arm = (s, e, w) => { const S = V(...s), E = V(...e), W = V(...w); return { sl: tube([S, S.clone().lerp(E, .5).add(V(Math.sign(E.x) * .025, .035, 0)), E, E.clone().lerp(W, .55), W], [.045, .066, .05, .054, .07], 22, 16), W, d: W.clone().sub(E).normalize() }; };
    const aR = arm([-.09, 1.365, 0], [-.36, 1.15, -.1], [-.42, .93, .09]), aL = arm([.09, 1.365, 0], [.34, 1.14, -.05], [.43, .94, .12]);
    add(merge([aR.sl, aL.sl]), mHood, T);
    for (const a of [aR, aL]) { const q = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), a.d); const c = withK(new THREE.TorusGeometry(.071, .008, 8, 28).applyQuaternion(q).translate(a.W.x, a.W.y, a.W.z)); add(c, mTrim, T, 0); // 手。右は柄を握り、左は指を開く
      const fist = a === aR, hs = [loft([[-.03, .026, .024, -.024], [.02, .036, .022, -.022], [.075, .042, .02, -.022], [.09, .03, .012, -.014]], 14, 14, .7)];
      for (let i = 0; i < 4; i++) { const x = (i - 1.5) * .02, l = [.8, 1, .95, .75][i]; hs.push(tube(P(fist ? [[x, .004, .08], [x, .0, .118], [x, -.034, .118], [x, -.044, .082]] : [[x, 0, .08], [x * 1.25, -.004, .08 + .034 * l], [x * 1.5, -.022, .08 + .064 * l], [x * 1.6, -.045, .08 + .078 * l]]), [.0115, .011, .0095, .007], 10, 8)); }
      hs.push(tube(P(fist ? [[.03, -.004, .03], [.045, -.03, .07], [.01, -.052, .098]] : [[.03, -.004, .03], [.058, -.02, .055], [.07, -.03, .09]]), [.014, .012, .008], 10, 8)); const h = merge(hs); h.applyQuaternion(q).translate(a.W.x + a.d.x * .035, a.W.y + a.d.y * .035, a.W.z + a.d.z * .035); add(h, mBoot, T); }
    // 肩のマント
    add(tube(P([[0, 1.25, -.01], [0, 1.34, -.005], [0, 1.41, 0], [0, 1.465, 0]]), [.238, .212, .13, .07], 14, 32, { wide: 1.06, top: .82, bottom: .82 }), mHood, T); add(withK(new THREE.TorusGeometry(.239, .008, 6, 48).rotateX(Math.PI / 2).scale(1.06, 1, .82).translate(0, 1.25, -.01)), mTrim, T, 0);

    // 頭とフード
    const H = this.head = new THREE.Group(); H.position.set(0, 1.625, .012); T.add(H);
    const f = new THREE.SphereGeometry(.128, 40, 32), fp = f.attributes.position, fu = f.attributes.uv; for (let i = 0; i < fp.count; i++) { let x = fp.getX(i), y = fp.getY(i), z = fp.getZ(i); const j = clamp(-y / .128); x *= .98 - .3 * j * j; y *= 1.13; z *= .96 - .1 * j; if (z > 0) z += .012 * Math.exp(-((x * 60) ** 2) - ((y + .02) * 32) ** 2); fp.setXYZ(i, x, y, z); fu.setXY(i, .5 + x * 3.05, .5 + y * 3.05 + .035); } f.computeVertexNormals(); add(withK(f), mFace, H);
    const shell = (r, open, sc) => { const g = new THREE.SphereGeometry(r, 48, 26, 0, Math.PI * 2, open, Math.PI - open).rotateX(Math.PI / 2).scale(...sc); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i), z = p.getZ(i); if (y > 0) p.setY(i, y * (1 + .1 * Math.max(0, -z) / r)); if (y < -.09) { p.setX(i, p.getX(i) * (1 - (-.09 - y) * 1.2)); } } g.computeVertexNormals(); return withK(g); };
    const sc = [1.0, 1.1, 1.02], open = .98; add(shell(.186, open, sc), mHood, H); add(shell(.176, open + .03, sc), mDark, H, 0);
    const rim = withK(new THREE.TorusGeometry(.186 * Math.sin(open), .0085, 8, 60).scale(sc[0], sc[1], 1).translate(0, 0, .186 * Math.cos(open) * sc[2])); add(rim, mTrim, H, 0);
    const ear = (k, z) => { const t = new Tube(12, 12, { cells: 0, wide: 1, top: .42, bottom: .42 }).set(P([[.075, .13, -.01 + z], [.112, .2, -.015 + z], [.142, .285, -.03 + z]]), [.075 * k, .055 * k, .003]).geo; return t; };
    add(merge(both(ear(1, 0))), mHood, H); add(merge(both(ear(.66, .017))), mDark, H, 0);
    // 髪
    const L = [], lock = (a, b, c, r) => L.push(new Tube(12, 7, { cells: 0, wide: 1, top: .45, bottom: .45 }).set(P([a, b, c]), [r * .7, r, .002]).geo);
    for (const [x, tx, ty, r] of [[-.072, -.1, .022, .026], [-.045, -.058, .012, .028], [-.016, -.024, .004, .029], [.012, .018, .012, .028], [.04, .05, .002, .028], [.07, .098, .02, .026]]) lock([x * .9, .142, .068], [(x + tx) / 2, .088, .13], [tx, ty, .128], r);
    for (const s of [1, -1]) for (const [y, x, ty, z, r] of [[.09, .145, -.0, .13, .026], [.06, .162, -.045, .132, .027], [.02, .158, -.092, .135, .027], [-.015, .14, -.128, .132, .026], [.03, .122, -.06, .146, .022], [-.03, .118, -.112, .132, .022]]) lock([s * .108, y, .062], [s * (x * .55 + .06), (y + ty) / 2 + .01, z - .006], [s * x, ty, z + .012], r);
    add(merge(L), mHair, H);

    // 上着の裾。風で揺れる
    const N = 48, K = 14; this.sk = { N, K, p: new Float32Array((N + 1) * (K + 1) * 3), g: new THREE.BufferGeometry() }; const uv = [], ix = []; for (let i = 0; i <= N; i++) for (let j = 0; j <= K; j++) { uv.push(i / N, j / K); if (i < N && j < K) { const a = i * (K + 1) + j; ix.push(a, a + 1, a + K + 1, a + 1, a + K + 2, a + K + 1); } }
    this.sk.g.setAttribute('position', new THREE.BufferAttribute(this.sk.p, 3)); this.sk.g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); this.sk.g.setIndex(ix); this.sk.g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.sk.p.length), 3)); add(this.sk.g, mCoat, T);

    // 剣
    const W = this.sword = new THREE.Group(); W.position.copy(aR.W).addScaledVector(aR.d, .125); T.add(W); const blade = toon ? 0xe8f0ff : ink ? 0x120408 : 0xb9c1cc;
    if (style === 1) { // 反りのある片刃
      const b = new Tube(30, 8, { cells: 0, wide: .22, top: 1, bottom: 1 }).set(P([[0, .06, 0], [0, .45, .0], [0, .85, .035], [0, 1.18, .1]]), [.03, .029, .026, .002]).geo; add(b, new THREE.MeshStandardMaterial({ color: blade, metalness: .95, roughness: .2 }), W); add(tube(P([[0, -.2, 0], [0, .05, 0]]), [.019, .018], 6, 10), mBoot, W); add(withK(new THREE.CylinderGeometry(.05, .05, .012, 24).translate(0, .055, 0)), mTrim, W);
    } else { const g = swordGeo(1.25, ink ? .062 : .05); add(g, toon ? new THREE.MeshToonMaterial({ color: blade, gradientMap: this.ramp, emissive: 0x24406e }) : new THREE.MeshStandardMaterial({ color: blade, metalness: .9, roughness: .25, emissive: 0xff1430, emissiveIntensity: .5, flatShading: true }), W); if (ink) { add(swordGeo(1.3, .018), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, .35, .5) }), W, this.g, 0); } }
    W.rotation.set(2.02, -.42, .25); this.baseRot = W.rotation.clone(); this.update(0);
  }
  update(T) {
    const { N, K, p, g } = this.sk; let o = 0;
    for (let i = 0; i <= N; i++) { const a = .5 + (i / N) * (Math.PI * 2 - 1.0); for (let j = 0; j <= K; j++) { const v = j / K, back = .5 - .5 * Math.cos(a), r = .148 + v * (.16 + .15 * back) + Math.sin(a * 9 + 1) * .022 * v, w = Math.sin(T * 2.6 - v * 2.4 + a * 1.4) * .05 * v * v + Math.sin(T * 4.3 + a * 3 - v * 4) * .016 * v; p[o++] = Math.sin(a) * r * 1.05 + w * .5 + .05 * v * v; p[o++] = 1.0 - v * (.62 - .07 * back) + back * v * v * .12 * (1 + .5 * Math.sin(T * 1.7)); p[o++] = Math.cos(a) * r * .88 - back * v * v * .2 + w; } }
    g.attributes.position.needsUpdate = true; g.computeVertexNormals();
    this.torso.position.y = Math.sin(T * 2) * .006; this.torso.rotation.y = -.12 + Math.sin(T * 1) * .015; this.head.rotation.set(.05 + Math.sin(T * 1.3) * .012, .13 + Math.sin(T * .7) * .05, 0);
    const s = this.swing, k = Math.sin(clamp(s) * Math.PI); this.sword.rotation.set(this.baseRot.x - k * 2.6, this.baseRot.y + k * .9, this.baseRot.z); this.torso.rotation.y += k * .7;
  }
}
