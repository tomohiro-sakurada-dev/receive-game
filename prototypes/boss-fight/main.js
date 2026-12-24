import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { loadDragon } from './dragon.js';
import { Hero } from './hero.js';
import { Stage, FOG } from './scene.js';
import { fnoise } from './rig.js';
import { V, clamp, smooth } from './shape.js';
const $ = s => document.querySelector(s), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
// ---- 読み込み。受け取った量をそのまま進みとして見せる ----
const FILES = window.FILES, total = Object.values(FILES).reduce((a, b) => a + b, 0); let got = 0;
const get = async n => { const r = await fetch('models/' + n); if (!r.ok) throw new Error(n + ' ' + r.status); if (!r.body) { const b = await r.arrayBuffer(); got += b.byteLength; return b; } const rd = r.body.getReader(), L = []; let len = 0; for (;;) { const { done, value } = await rd.read(); if (done) break; L.push(value); len += value.length; got += value.length; $('#bar i').style.width = Math.min(100, 100 * got / total) + '%'; $('#pct').textContent = Math.min(100, Math.round(100 * got / total)) + '%'; } const o = new Uint8Array(len); let p = 0; for (const c of L) { o.set(c, p); p += c.length; } return o.buffer; };
const texture = async (n, srgb) => { const b = await createImageBitmap(new Blob([await get(n)], { type: 'image/jpeg' }), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), t = new THREE.Texture(b); t.flipY = false; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true; return t; };
const glb = async n => new GLTFLoader().parseAsync(await get(n), '');

const renderer = new THREE.WebGLRenderer({ canvas: $('#c'), antialias: false, powerPreference: 'high-performance' }); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = 1.55; renderer.setClearColor(FOG);
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(34, 1, .1, 900), ctl = new OrbitControls(cam, renderer.domElement); Object.assign(ctl, { enableDamping: true, dampingFactor: .06, enablePan: false, maxPolarAngle: 1.62, minPolarAngle: .55 });
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 })), bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), .26, .75, .9);
// 仕上げ：周辺の落ち込み、わずかな色ずれ、粒子、冷たい影と淡い光
const grade = new ShaderPass({ uniforms: { tDiffuse: { value: null }, t: { value: 0 }, r: { value: new THREE.Vector2() }, k: { value: 0 }, f: { value: 1 } }, vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: `varying vec2 u;uniform sampler2D tDiffuse;uniform float t,k,f;uniform vec2 r;float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}void main(){vec2 d=u-.5;float l=dot(d,d);vec2 o=d*l*(.002+.009*k);vec3 c=vec3(texture2D(tDiffuse,u+o).r,texture2D(tDiffuse,u).g,texture2D(tDiffuse,u-o).b);vec3 b=(texture2D(tDiffuse,u+vec2(1.,0.)/r).rgb+texture2D(tDiffuse,u-vec2(1.,0.)/r).rgb+texture2D(tDiffuse,u+vec2(0.,1.)/r).rgb+texture2D(tDiffuse,u-vec2(0.,1.)/r).rgb)*.25;c+=(c-b)*.35;float g=dot(c,vec3(.3,.59,.11));c=mix(vec3(g),c,.92);c=mix(c*vec3(.93,.99,1.07),c*vec3(1.05,1.,.95),smoothstep(.15,.7,g));c=c*c*(3.-2.*c)*.45+c*.55;c*=1.-l*.95;c+=(h(u*r+fract(t)*91.)-.5)*.035*(1.-g*.6);gl_FragColor=vec4(c*f,1.);}` });
composer.addPass(new RenderPass(scene, cam)); composer.addPass(bloom); composer.addPass(new OutputPass()); composer.addPass(grade);

const HP = V(-2, 0, 21); let stage, dragon, hero, W = 1, H = 1, ratio = Math.min(devicePixelRatio || 1, 1.75), view = 'vs', film = null, T = 0, cue = [], idle = 0, shake = 0, lift = 0, pull = 1;
const fitD = (h, w) => { const t = Math.tan(cam.fov * Math.PI / 360); return Math.max(h / 2 / t, w / 2 / t / (W / H)); };
/** 視点。縦長の画面でも主役が収まる距離をとる */
const VIEWS = {
  vs: () => { const tall = W < H, d = Math.max(fitD(tall ? 20 : 17, tall ? 14.5 : 30), 25); return [V(tall ? -.5 : .4, tall ? 4.3 : 5.0, 6), V(.03, tall ? -.028 : -.07, 1), d]; },
  face: () => [dragon.H.matrix.elements.slice(12, 15).reduce((v, x, i) => v.setComponent(i, x), V()).add(V(0, 0, 1.2)), V(.55, -.06, 1), fitD(8, 7.4)],
  all: () => [V(0, W < H ? 8.6 : 8.2, -1), V(.62, .08, 1), fitD(W < H ? 27 : 24, W < H ? 27 : 40)],
  hero: () => [HP.clone().add(V(0, 1.2, 0)), V(.42, .02, 1), fitD(3.1, 2.3)]
};
function size() { W = innerWidth; H = innerHeight; renderer.setPixelRatio(ratio); renderer.setSize(W, H, false); composer.setPixelRatio(ratio); composer.setSize(W, H); grade.uniforms.r.value.set(W * ratio, H * ratio); cam.aspect = W / H; cam.updateProjectionMatrix(); if (stage) stage.px.value = stage.spx.value = ratio * H / 900; if (dragon) frame(); }
function frame() { const [t, d, k] = VIEWS[view](); ctl.target.copy(t); cam.position.copy(t).addScaledVector(d.clone().normalize(), k); if (cam.position.y < .55) cam.position.y = .55; ctl.minDistance = k * .35; ctl.maxDistance = k * 1.5; ctl.update(); document.querySelectorAll('#views button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === view)); }
function start(a) { if (['jump', 'slash', 'dash'].includes(a)) { hero.play(a); return; } if (a === 'film') { film = { t: 0, i: -1 }; return; } film = null; dragon.play(a); cue = view === 'hero' ? [] : [{ roar: ['brace', .95], atk: ['jump', 2.02], fly: ['brace', 5.9] }[a]]; }

// ---- 通し。六つのカットで見せる ----
const L = (a, b, t) => a.clone().lerp(b, t), E = t => t * t * (3 - 2 * t), head = () => V().setFromMatrixPosition(dragon.b.head);
const SHOTS = [
  { d: 5.2, on: () => { cam.fov = 30; }, f: t => [L(V(-2.7, 1.25, 26.5), V(-3.1, 1.5, 24.6), E(t)), L(V(-1.2, 3.0, 8), V(0, 7.4, 4), E(t)), 1] },
  { d: 3.4, on: () => { cam.fov = 27; dragon.play('roar'); }, f: t => { const h = head(); return [h.clone().add(V(6.2 - t * 1.2, -1.6, 9.5 - t * 1.6)), h.add(V(.2, -.1, 1.3)), 1.05]; } },
  { d: 2.2, on: () => { cam.fov = 34; hero.play('brace'); }, f: t => [V(-.6, 1.1, 27.5 + t * 1.4), V(-1.1, 5.6, 6), 1.1] },
  { d: 2.05, on: () => { cam.fov = 40; dragon.play('atk'); }, f: t => [V(-3.6 + t * .8, 1.0, 27.5), V(-1.1, 6.6 - t, 5), 1.1] },
  { d: 3.5, on: () => { cam.fov = 36; hero.play('jump'); }, f: t => [V(.9 - t * 1.4, 1.2 + t * .5, 30.5), V(-1.5, 3.9 + hero.jump * .35, 12), 1.1] },
  { d: 1.8, on: () => { cam.fov = 30; hero.play('slash'); }, f: t => [V(-.2, .7, 24.6 - t * .6), hero.g.localToWorld(hero.off.clone()).add(V(.25, 1.2 + hero.jump * .6, 0)), 1] },
  { d: 7.6, on: () => { cam.fov = 36; dragon.play('fly'); cue = [['brace', 5.7]]; }, f: t => [V(4, 1.3, 36 - t * 3), V(0, 7 + Math.max(0, dragon.body.y) * .5, 0), 1.18] }
];
function direct(dt) { film.t += dt; let t = film.t, i = 0; while (i < SHOTS.length && t >= SHOTS[i].d) { t -= SHOTS[i].d; i++; } if (i >= SHOTS.length) { film = null; cam.fov = 34; cam.updateProjectionMatrix(); view = 'vs'; frame(); return false; } const s = SHOTS[i]; if (film.i !== i) { film.i = i; s.on(); cam.updateProjectionMatrix(); film.cut = .001; } const [p, q, wide] = s.f(clamp(t / s.d)), k = W < H ? 1 + (Math.min(1.9, 1.05 * H / W * .72) - 1) * (i === 1 || i === 5 ? .35 : .55) * wide : 1; cam.position.copy(q).add(p.sub(q).multiplyScalar(k)); if (cam.position.y < .5) cam.position.y = .5; cam.lookAt(q); film.cut += dt; grade.uniforms.f.value = i === 0 ? smooth(0, 1.2, t) : 1; return true; }

const follow = V(), save = V(), sq = new THREE.Quaternion(), v0 = V();
function step(dt) {
  T += dt; idle += dt; cue = cue.filter(c => c && ((c[1] -= dt) > 0 || (hero.play(c[0]), false))); const tall = W < H;
  dragon.look.lerp(view === 'face' && !film ? cam.position : v0.copy(HP).setY(1.6 + hero.jump), 1 - Math.exp(-dt * 2.2)); dragon.tick(T, dt); hero.update(T, dt); hero.skin(); stage.update(T, dt, dragon, hero); dragon.wu.sun.value.copy(stage.moon.position);
  grade.uniforms.f.value = 1; const on = film && direct(dt), busy = dragon.act || film; document.body.classList.toggle('play', !!busy); document.body.classList.toggle('film', !!film);
  if (!on) { if (view === 'face') { const h = head(), g = follow.subVectors(h.add(V(0, 0, 1.2)), ctl.target).multiplyScalar(1 - Math.exp(-dt * 3)); ctl.target.add(g); cam.position.add(g); } ctl.autoRotate = !calm && idle > 2 && !busy && view !== 'vs'; ctl.autoRotateSpeed = .4; ctl.update(); }
  const imp = Math.max(dragon.impact * dragon.impact * .5, (stage.jolt ?? 0) * .22, dragon.roar * .13, hero.land * .02) * (calm ? 0 : 1); shake = Math.max(imp, shake * Math.exp(-dt * 9)); grade.uniforms.k.value = Math.min(1, shake * 1.6);
  const near = view === 'hero' && !film, up = on ? 0 : near ? hero.jump * .8 : Math.max(0, dragon.body.y) * .4 + dragon.rear * 1.5; lift += (up - lift) * (1 - Math.exp(-dt * 4)); const out = on ? 1 : near ? (hero.seq ? 1.45 : 1) : dragon.act ? (dragon.act.k === 'fly' ? 1.22 : 1.07) : 1; pull += (out - pull) * (1 - Math.exp(-dt * 2.6));
  save.copy(cam.position); sq.copy(cam.quaternion); if (!on) { cam.position.sub(ctl.target).multiplyScalar(pull).add(ctl.target); cam.position.y += lift; } const sc = on && (film.i === 1 || film.i === 5) || near ? .25 : 1, hh = calm ? 0 : .07 * sc; cam.position.add(V((fnoise(T * .5) - .5) * hh * 2 + (fnoise(T * 23) - .5) * shake * sc, (fnoise(T * .43 + 7) - .5) * hh * 2 + (fnoise(T * 26 + 5) - .5) * shake * sc, 0)); cam.rotateZ((fnoise(T * 19 + 3) - .5) * shake * .03 + (calm ? 0 : (fnoise(T * .3 + 11) - .5) * .008)); void tall;
  grade.uniforms.t.value = T; composer.render(dt); cam.position.copy(save); cam.quaternion.copy(sq);
}
let last = 0, slow = .016, seen = 0;
function loop(t) { requestAnimationFrame(loop); const raw = (t - last) / 1000; last = t; if (document.hidden) return; step(Math.min(.05, raw || .016)); if (++seen > 30 && raw < .5) { slow = slow * .95 + raw * .05; if (slow > .036 && ratio > .75 && seen % 50 === 0) { ratio = Math.max(.72, ratio * .84); if (stage.moon.shadow.mapSize.x > 1024) { stage.moon.shadow.mapSize.set(1024, 1024); stage.moon.shadow.map?.dispose(); stage.moon.shadow.map = null; } size(); } } }

const has = n => n in FILES, [dr, hg, sg, pg, dn, cc, cn] = await Promise.all([loadDragon(get, texture), has('hero.glb') ? glb('hero.glb') : null, has('stage.glb') ? glb('stage.glb') : null, has('props.glb') ? glb('props.glb') : null, has('detail_normal.jpg') ? texture('detail_normal.jpg') : null, has('cloth_color.jpg') ? texture('cloth_color.jpg', true) : null, has('cloth_normal.jpg') ? texture('cloth_normal.jpg') : null]);
size(); stage = new Stage(renderer, scene); dragon = dr; scene.add(dragon.g); if (sg) stage.add(sg, dn); if (pg) stage.props(pg, dn); stage.cam = cam; if (stage.sp?.c) stage.sp.c.castShadow = false; hero = hg ? new Hero(hg, { color: cc, normal: cn }) : { g: new THREE.Group(), update() {}, skin() {}, play() {}, land: 0, jump: 0, seq: null, off: V() }; hero.g.position.copy(HP); hero.g.rotation.y = Math.PI - .12; hero.jumpH = 2.7; scene.add(hero.g); size();
document.querySelectorAll('[data-a]').forEach(b => b.onclick = () => start(b.dataset.a)); document.querySelectorAll('[data-v]').forEach(b => b.onclick = () => { film = null; cam.fov = 34; cam.updateProjectionMatrix(); view = b.dataset.v; frame(); }); ctl.addEventListener('start', () => { idle = -1e9; }); ctl.addEventListener('end', () => { idle = 0; }); addEventListener('resize', size); renderer.domElement.addEventListener('pointerdown', () => { if (film) { film = null; cam.fov = 34; cam.updateProjectionMatrix(); frame(); } });
self.__t = { set(v) { film = null; view = v; frame(); }, go(k, sec) { if (k !== 'none') start(k); const n = Math.round(sec * 30), r = composer.render; for (let i = 0; i < n; i++) { composer.render = i === n - 1 ? r : () => {}; step(1 / 30); } composer.render = r; }, info: () => { renderer.info.autoReset = false; renderer.info.reset(); composer.render(0); const i = renderer.info.render, o = { calls: i.calls, tris: i.triangles }; renderer.info.autoReset = true; return o; } };
$('#wait').classList.add('gone'); setTimeout(() => $('#wait').remove(), 900); if (!window.__still) { if (!calm) start('film'); requestAnimationFrame(loop); }
