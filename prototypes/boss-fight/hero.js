// 主人公サルサ。彫った模型（models/hero.glb）を、ばねで動く骨と布の計算で動かす。
import * as THREE from 'three';
import { V, clamp, smooth } from './shape.js';
const REST = { torso: [0, .98, 0], head: [0, 1.635, .03] }; for (const [s, g] of [['L', 1], ['R', -1]]) Object.assign(REST, { ['T' + s]: [g * .088, .96, 0], ['S' + s]: [g * .088, .52, 0], ['F' + s]: [g * .088, .10, 0], ['U' + s]: [g * .165, 1.432, -.005], ['A' + s]: [g * .165, 1.157, -.005], ['H' + s]: [g * .165, .912, -.005] });

export class Hero {
  constructor(gltf, tex) {
    this.g = new THREE.Group(); this.bones = {}; this.head = new THREE.Object3D(); this.head.position.set(0, .655, .03); this.torso = new THREE.Object3D(); this.cloths = []; for (const k in REST) this.bones[k] = new THREE.Matrix4();
    let src; gltf.scene.traverse(o => { if (o.isSkinnedMesh) src = o; }); const names = src.skeleton.bones.map(b => b.name.replace(/[^A-Za-z]/g, ''));
    this.inv = names.map(n => { const m = new THREE.Matrix4(), p = REST[n]; if (n[0] === 'H') { const L = n === 'HL' ? -1 : 1; m.makeBasis(V(0, 0, L), V(-L, 0, 0), V(0, -1, 0)); } return m.setPosition(...p).invert(); }); this.names = names;
    // 頂点を模型の置き場所へ直してから、自前の骨で動かす
    const list = names.map(() => { const b = new THREE.Bone(); b.matrixAutoUpdate = false; b.matrixWorldAutoUpdate = false; return b; }), sk = this.sk = new THREE.Skeleton(list, names.map(() => new THREE.Matrix4())), geo = src.geometry; src.updateWorldMatrix(true, false);
    const mt = src.material; mt.envMapIntensity = 1.5; mt.color.setScalar(1.5); mt.normalScale?.set(1.2, 1.2); mt.map && (mt.map.anisotropy = 4); this.mat = mt; const mesh = this.mesh = new THREE.SkinnedMesh(geo, mt); mesh.bindMode = 'detached'; mesh.bind(sk, new THREE.Matrix4()); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; this.g.add(mesh);
    this.sword = new THREE.Group(); let sw; gltf.scene.traverse(o => { if (o.isMesh && !o.isSkinnedMesh && /sword/i.test(o.name + (o.parent?.name ?? ''))) sw = o; }); if (sw) { const m = new THREE.Mesh(sw.geometry, sw.material); sw.updateWorldMatrix(true, false); m.applyMatrix4(sw.matrixWorld); m.castShadow = true; m.frustumCulled = false; sw.material.envMapIntensity = 1.3; this.sword.add(m); } this.g.add(this.sword);
    this.buildCloth(tex); this.buildTrail();
    this.x = POSE.idle.slice(); this.v = this.x.map(() => 0); this.jump = 0; this.off = V(); this.seq = null; this.land = 0; this.air = 0; this.spin = 0; for (let i = 0; i < 80; i++) this.update(i / 60 - 2, 1 / 60);
  }
  skin() { this.sk.bones.forEach((b, i) => { b.matrixWorld.multiplyMatrices(this.bones[this.names[i]], this.inv[i]); }); }
  buildCloth(tex) {
    const mk = (color, tear, rep) => { const map = tex.color.clone(), nm = tex.normal.clone(); for (const t of [map, nm]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep * 2.2); t.needsUpdate = true; } const m = new THREE.MeshStandardMaterial({ color, map, normalMap: nm, normalScale: new THREE.Vector2(1.3, 1.3), roughness: .93, side: THREE.DoubleSide, envMapIntensity: .6 });
      m.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vQ;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvQ=uv;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vQ;float hh(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5);}float nn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hh(i),hh(i+vec2(1,0)),f.x),mix(hh(i+vec2(0,1)),hh(i+1.),f.x),f.y);}`).replace('#include <map_fragment>', `#include <map_fragment>\nfloat e=nn(vec2(vQ.x*7.,vQ.y*2.))*.6+nn(vec2(vQ.x*31.,vQ.y*4.))*.3+nn(vec2(vQ.x*90.,1.))*.1;if(vQ.y>1.-${tear.toFixed(2)}*e)discard;if(nn(vQ*vec2(6.,9.)+3.)<${(tear * .8).toFixed(2)}*smoothstep(.45,1.,vQ.y))discard;float sd=min(vQ.x,1.-vQ.x);if(sd<.03*nn(vec2(vQ.y*40.,2.)))discard;diffuseColor.rgb*=mix(1.,.42,smoothstep(.35,1.,vQ.y))*(.75+.5*nn(vQ*vec2(4.,6.)));`); }; m.customProgramCacheKey = () => 'cl' + tear; return m; };
    const coat = mk(0x39435e, .3, 1.4), scarf = mk(0x8a2028, .34, .8);
    const cloth = (N, Q, len, anchor, spread, m, o = {}) => { const g = new THREE.BufferGeometry(), n = (N + 1) * (Q + 1), p = new Float32Array(n * 3), uv = [], ix = []; for (let i = 0; i <= N; i++) for (let j = 0; j <= Q; j++) { uv.push(i / N, j / Q); if (i < N && j < Q) { const a = i * (Q + 1) + j; ix.push(a, a + 1, a + Q + 1, a + 1, a + Q + 2, a + Q + 1); } } g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); const e = new THREE.Mesh(g, m); e.castShadow = e.receiveShadow = true; e.frustumCulled = false; this.g.add(e); const A = []; for (let i = 0; i <= N; i++) A.push(anchor(i / N)); this.cloths.push({ g, p, q: new Float32Array(n * 3), N, Q, A, dl: len / Q, w0: A[0].distanceTo(A[1]), spread, wind: o.wind ?? 1, grav: o.grav ?? 1, fresh: true }); };
    const ring = (a0, a1) => u => { const a = a0 + (a1 - a0) * u; return V(Math.sin(a) * .158, .03, Math.cos(a) * .128); };
    cloth(7, 13, .80, ring(.75, 1.8), .7, coat); cloth(7, 13, .76, ring(-1.8, -.7), .7, coat); cloth(8, 14, .92, ring(1.7, 3.12), .7, coat); cloth(8, 14, .88, ring(3.16, 4.6), .7, coat); cloth(5, 10, .56, ring(-.5, .5), .3, coat, { wind: .5, grav: 1.3 });
    cloth(4, 22, 1.3, u => V(-.04 + u * .03, .54 - u * .13, -.12), .1, scarf, { wind: 2.1, grav: .45 }); cloth(4, 16, .85, u => V(.05, .53 - u * .11, -.12), .1, scarf, { wind: 1.8, grav: .6 });
  }
  buildTrail() {
    this.trail = { n: 72, a: [], p: new Float32Array(72 * 6), c: new Float32Array(72 * 2), g: new THREE.BufferGeometry() }; const tr = this.trail, ti = []; for (let i = 0; i < 71; i++) ti.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); tr.g.setAttribute('position', new THREE.BufferAttribute(tr.p, 3)); tr.g.setAttribute('k', new THREE.BufferAttribute(tr.c, 1)); tr.g.setIndex(ti);
    const m = new THREE.Mesh(tr.g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: 2, blending: THREE.AdditiveBlending, vertexShader: 'attribute float k;varying float v;void main(){v=k;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying float v;void main(){gl_FragColor=vec4(vec3(.62,.72,.85)*v*v*1.5,v);}' })); m.frustumCulled = false; this.g.add(m);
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
        if ((t > .16 && t < .31) || (t > .86 && t < 1.01)) { s.g = (s.g ?? 0) + dt;  } J = .1 * (Math.sin(a * Math.PI) + Math.sin(b * Math.PI)); if (t > 1.9) this.seq = null;
      } else if (s.k === 'brace') { pose = POSE.brace; w = 13; this.off.z = -.25 * smooth(.2, .9, t); if (t > 1.9) this.seq = null; }
    }
    this.cut = cut; return { pose, w, z, J };
  }
  update(T, dt = .016) {
    dt = clamp(dt, .001, .05); const X = this.x, Vv = this.v, { pose, w, z, J } = this.plan(T, dt), idle = pose === POSE.idle, br = Math.sin(T * 1.7), sway = Math.sin(T * .53) * .6 + Math.sin(T * .91 + 2) * .4;
    // ばねで目標の姿勢へ。硬さで緩急、減衰で余韻が決まる
    const sd = dt * (this.seq ? this.slow ?? 1 : 1), nn = Math.ceil(sd / .009), h = sd / nn; for (let s = 0; s < nn; s++) for (let i = 0; i < X.length; i++) { let g = pose[i]; if (idle) { if (i === 0) g += sway * .022; if (i === 1) g += br * .009 - .012; if (i === 5) g += br * .022; if (i === 7) g += sway * .03; if (i === 9) g += sway * .1; if (i > 20 && i < 27) g += br * .008; } Vv[i] += (w * w * (g - X[i]) - 2 * z * w * Vv[i]) * h; X[i] += Vv[i] * h; }
    const dj = (J - this.jump) / dt; this.jump = J; this.vy = dj; this.air = J > .02 ? 1 : 0; this.land = Math.max(0, this.land - dt * 2.4);
    const O = V(this.off.x, J, this.off.z), Ry = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), this.spin), G = v => v.applyQuaternion(Ry).add(O);
    const T0 = this.torso; const pel = G(V(X[0], X[1], X[2])), pq = Ry.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(X[4], X[3], 0, 'YXZ')));
    T0.position.copy(pel); T0.quaternion.copy(Ry).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(X[5], X[6], X[7], 'YXZ'))); this.head.rotation.set(X[8], X[9], X[10], 'YXZ'); T0.updateMatrix(); this.head.updateMatrix(); this.bones.torso.copy(T0.matrix); this.bones.head.multiplyMatrices(T0.matrix, this.head.matrix);
    const B = this.bones, limb = (a, b, l1, l2, pole, n1, n2, arm) => { const d = b.clone().sub(a), L = Math.min(d.length(), (l1 + l2) * .998); d.normalize(); const c = clamp((l1 * l1 + L * L - l2 * l2) / (2 * l1 * L), -1, 1), p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize(), m = a.clone().addScaledVector(d, l1 * c).addScaledVector(p, l1 * Math.sqrt(1 - c * c)), e = a.clone().addScaledVector(d, L); const fr = arm ? p.clone().negate() : p; seg(B[n1], a, m, fr); seg(B[n2], m, e, fr); return { m, e, p }; };
    const col = this.col = [[pel.clone().add(V(0, .02, 0)), .135], [V(0, .3, 0).applyMatrix4(T0.matrix), .15], [V(.17, .42, 0).applyMatrix4(T0.matrix), .1], [V(-.17, .42, 0).applyMatrix4(T0.matrix), .1]];
    for (const [s, sg, o] of [['L', 1, 11], ['R', -1, 16]]) {
      const hip = V(sg * .088, -.02, 0).applyQuaternion(pq).add(pel), foot = G(V(X[o], X[o + 1], X[o + 2])), fy = X[o + 4]; const pole = V(Math.sin(fy) * .6 + sg * .12, .25, 1).applyQuaternion(Ry);
      const k = limb(hip, foot, .44, .42, pole, 'T' + s, 'S' + s), F = B['F' + s]; F.compose(k.e, Ry.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(X[o + 3], fy, 0, 'YXZ'))), V(1, 1, 1));
      col.push([hip.clone().lerp(k.m, .4), .105], [hip.clone().lerp(k.m, .8), .085], [k.m.clone().lerp(k.e, .3), .08], [k.m.clone().lerp(k.e, .75), .07]);
    }
    for (const [s, sg, o] of [['L', 1, 21], ['R', -1, 24]]) {
      const sh = V(sg * .165, .452, -.005).applyMatrix4(T0.matrix), hd = V(X[o], X[o + 1], X[o + 2]).applyMatrix4(T0.matrix), pole = V(sg * .75, -.55, -.7).applyQuaternion(T0.quaternion), k = limb(sh, hd, .275, .245, pole, 'U' + s, 'A' + s, true);
      const d = k.e.clone().sub(k.m).normalize(), H = B['H' + s]; let x; if (s === 'R') { // 剣の向きに合わせて手首を返す
        const sd = V(X[27], X[28], X[29]).normalize().applyQuaternion(T0.quaternion), z2 = d.clone().addScaledVector(sd, -d.dot(sd)).normalize(); x = sd; H.makeBasis(x, V().crossVectors(z2, x), z2).setPosition(k.e); this.sword.position.copy(V(0, -.018, .098).applyMatrix4(H)); this.sword.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V().crossVectors(sd, z2), sd, z2)); this.sword.updateMatrix();
      } else { x = V(-.3, -.8, -.15).applyQuaternion(T0.quaternion); x.addScaledVector(d, -x.dot(d)).normalize(); H.makeBasis(x, V().crossVectors(d, x), d).setPosition(k.e); }
    }
    // 太刀筋
    const tr = this.trail; tr.T = (tr.T ?? 0) + dt; const sp0 = this.sword.position.clone(), sd0 = V(0, 1, 0).applyQuaternion(this.sword.quaternion); tr.a.unshift([sp0, sd0, this.cut, tr.T]); while (tr.a.length > 2 && tr.T - tr.a[tr.a.length - 1][3] > .17) tr.a.pop();
    for (let i = 0; i < tr.n; i++) { const m = tr.a.length - 1, f = i / (tr.n - 1) * m, k = Math.min(m - 1, Math.floor(f)), u = f - k, A = tr.a[Math.max(0, k)], B2 = tr.a[Math.min(m, k + 1)], q = i / (tr.n - 1), e = A[2] * (1 - u) + B2[2] * u, fade = e * (1 - q) ** 1.3, c = A[0].clone().lerp(B2[0], u), d = A[1].clone().lerp(B2[1], u).normalize(), inn = 1.13 - .40 * Math.sin(Math.min(1, q * 1.15 + .06) * Math.PI) ** .8; tr.p.set([c.x + d.x * inn, c.y + d.y * inn, c.z + d.z * inn, c.x + d.x * 1.14, c.y + d.y * 1.14, c.z + d.z * 1.14], i * 6); tr.c[i * 2] = 0; tr.c[i * 2 + 1] = fade; } tr.g.attributes.position.needsUpdate = tr.g.attributes.k.needsUpdate = true;
    this.cloth(T, dt);
    this.skin();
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
const seg = (b, a, e, front) => { const y = a.clone().sub(e).normalize(), z = front.clone().addScaledVector(y, -front.dot(y)).normalize(); b.makeBasis(V().crossVectors(y, z), y, z).setPosition(a); };
const link = (p, a, b, l, wa, k = 1) => { const x = p[b] - p[a], y = p[b + 1] - p[a + 1], z = p[b + 2] - p[a + 2], d = Math.sqrt(x * x + y * y + z * z) || 1e-6, f = (d - l) / d * k, u = f * (wa === 1 ? 0 : .5), v = f * (wa === 1 ? 1 : .5); p[a] += x * u; p[a + 1] += y * u; p[a + 2] += z * u; p[b] -= x * v; p[b + 1] -= y * v; p[b + 2] -= z * v; };
/** なめらかで繰り返しの見えない揺らぎ 0〜1 */
function fnoise(t) { const i = Math.floor(t), f = t - i, h = n => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); }, u = f * f * (3 - 2 * f); return h(i) + (h(i + 1) - h(i)) * u; }
