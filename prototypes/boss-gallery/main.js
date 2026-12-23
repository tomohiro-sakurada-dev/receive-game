import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Dragon } from './dragon.js';
import { Hero } from './hero.js';
import { World } from './world.js';
import { time } from './skin.js';
import { V, smooth } from './shape.js';

const $ = s => document.querySelector(s), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const BOSS = [
  { id: 'A', name: '剣冠の黒竜', line: '背に門を開き、無数の剣を従える竜。仕様書の「ゲートの剣」と「地面の棘」がそのまま似合う。', act: '剣と棘を放つ' },
  { id: 'B', name: '熔岩の巨竜', line: '岩の鎧の割れ目から溶岩がのぞく重量級。一撃が重く、動きを読んで避ける戦いになる。', act: '炎を吐く' },
  { id: 'C', name: '雷雲の龍', line: '空を泳ぐ東洋の龍。長い体で囲い、雷を落とす。和風の舞台にいちばん合う。', act: '雷を落とす' },
  { id: 'D', name: '骸の竜', line: '死んでなお動く骨の竜。胸の奥で燃える魂が弱点に見える。不気味さはいちばん。', act: '魂の炎を吐く' }
];
const HERO = [
  { id: '1', name: '疾風', line: '身軽な上着に、長く流れる紅い首巻き。走ると尾を引くので、速さがいちばん伝わる。', act: '斬る' },
  { id: '2', name: '外套', line: '破れた紺のマントで体を包む。輪郭が大きく、剣士としての重みと渋さが出る。', act: '斬る' },
  { id: '3', name: '悪魔憑き', line: '黒い布に赤いひびが走る覚醒の姿。通常を1か2にして、第2形態でこれに変えられる。', act: '斬る' }
];
const renderer = new THREE.WebGLRenderer({ canvas: $('#c'), antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(38, 1, .05, 700), ctl = new OrbitControls(cam, renderer.domElement);
Object.assign(ctl, { enableDamping: true, dampingFactor: .07, enablePan: false, maxPolarAngle: 1.62, minPolarAngle: .5 });
const world = new World(renderer, scene), composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), .5, .6, .85); composer.addPass(new RenderPass(scene, cam)); composer.addPass(bloom); composer.addPass(new OutputPass());

let mode = 'boss', pick = { boss: 0, hero: 0 }, view = 'all', dragon = null, hero = null, shake = 0, act = null, ratio = Math.min(devicePixelRatio || 1, 2), W = 1, H = 1;
const drop = o => { scene.remove(o.g); o.g.traverse(m => { if (m.geometry) m.geometry.dispose(); }); };
const extra = new Hero(0); extra.g.scale.setScalar(1.2); // 竜の前に立つサルサ
extra.g.position.set(0, 0, 15.5); extra.g.rotation.y = Math.PI - .25;

function size() {
  W = innerWidth; H = innerHeight; renderer.setPixelRatio(ratio); renderer.setSize(W, H, false); composer.setPixelRatio(ratio); composer.setSize(W, H); cam.aspect = W / H; world.eu.px.value = world.bu.px.value = ratio * H / 900; frame(false);
}
/** 視点。縦長の画面でも主役が収まる距離をとる */
function frame(jump = true) {
  const a = W / H, tall = a < 1, t = Math.tan(cam.fov * Math.PI / 360), fit = (w, h) => Math.max(h / 2 / t, w / 2 / t / a), under = $('#panel').offsetHeight / H, d = V(), g = V(); let dist;
  const id = BOSS[pick.boss].id;
  if (mode === 'hero') { if (view === 'face') { g.copy(V(0, 1.5, .12)); dist = fit(.9, 1.0); d.set(.3, -.08, 1); } else if (view === 'back') { g.set(0, .95, 0); dist = fit(1.9, tall ? 2.75 : 2.4); d.set(-.45, .02, -1); } else { g.set(0, .92, 0); dist = fit(1.75, tall ? 2.6 : 2.4); d.set(.4, -.06, 1); } }
  else if (view === 'face') { g.copy(dragon.head.position).add(V(0, .1, 1.2)); dist = fit(id === 'C' ? 8.4 : 7.4, 7.5); d.set(.62, .02, 1); }
  else if (view === 'vs') { g.set(0, tall ? 8 : 9.2, 2); d.set(.12, -.02, 1); dist = Math.max(fit(tall ? 14 : 30, 27), 21); }
  else { g.set(0, id === 'C' ? 9.6 : 9.6, -2.5); dist = fit(tall ? (id === 'C' ? 31 : 25) : 34, 27); d.set(.46, tall ? .1 : -.02, 1); }
  const vh = 2 * dist * t; g.y -= vh * under * .4 * (view === 'vs' ? (tall ? 1 : 1.15) : mode === 'hero' ? .95 : 1); d.normalize().multiplyScalar(dist);
  if (jump) { ctl.target.copy(g); cam.position.copy(g).add(d); const low = mode === 'hero' ? .12 : .35; if (cam.position.y < low) cam.position.y = low; }
  ctl.minDistance = dist * .35; ctl.maxDistance = dist * 1.7; cam.near = mode === 'hero' ? .05 : .3; cam.updateProjectionMatrix(); ctl.update();
}
function show(jump = true) {
  const list = mode === 'boss' ? BOSS : HERO, i = pick[mode], k = list[i]; act = null;
  if (mode === 'boss') { if (hero) { drop(hero); hero = null; } if (!dragon || dragon.id !== k.id) { if (dragon) drop(dragon); dragon = new Dragon(k.id); scene.add(dragon.g); } world.theme(k.id); scene.add(extra.g); extra.g.visible = view === 'vs'; }
  else { if (dragon) { drop(dragon); dragon = null; } extra.g.visible = false; if (hero) drop(hero); hero = new Hero(i); scene.add(hero.g); world.theme('H'); }
  $('#letter').textContent = k.id; $('#name').textContent = k.name; $('#line').textContent = k.line; $('#act').textContent = k.act; $('#roar').hidden = mode === 'hero';
  $('#pick').replaceChildren(...list.map((o, n) => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-pressed', n === i); const s = document.createElement('b'); s.textContent = o.id; b.append(s, o.name); b.onclick = () => { pick[mode] = n; show(); }; return b; }));
  const V3 = mode === 'boss' ? [['all', '全身'], ['face', '顔'], ['vs', 'サルサと対峙']] : [['all', '正面'], ['face', '近くで'], ['back', '背中']]; if (!V3.some(v => v[0] === view)) view = 'all';
  $('#views').replaceChildren(...V3.map(([v, n]) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = n; b.setAttribute('aria-pressed', v === view); b.onclick = () => { view = v; show(); }; return b; }));
  document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-pressed', b.dataset.m === mode));
  if (dragon) dragon.update(time.value, .016); frame(jump);
}
document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => { mode = b.dataset.m; view = 'all'; show(); });
$('#roar').onclick = () => { act = { k: 'roar', t: 0, d: 3 }; }; $('#act').onclick = () => { act = mode === 'boss' ? { k: 'atk', t: 0, d: 4.2 } : { k: 'swing', t: 0, d: .5 }; };
let idle = 0; ctl.addEventListener('start', () => { idle = -1e9; }); ctl.addEventListener('end', () => { idle = 0; });
addEventListener('resize', size);

let last = 0, slow = 0, seen = 0; const save = V();
function step(dt) {
  time.value += dt; const T = time.value; let ro = 0, at = 0, sw = 0;
  if (act) { act.t += dt; const q = act.t / act.d; if (act.k === 'roar') ro = smooth(0, .2, q) * smooth(1, .75, q); if (act.k === 'atk') at = Math.min(1, q); if (act.k === 'swing') sw = q; if (q >= 1) act = null; }
  idle += dt; ctl.autoRotate = !calm && idle > 1.5 && view !== 'vs' && !act; ctl.autoRotateSpeed = .55; ctl.update();
  if (dragon) { dragon.roar = ro; dragon.atk = at; dragon.look.lerp(cam.position, .06); dragon.update(T, dt); if (view === 'vs') extra.update(T); }
  if (hero) { hero.swing = sw; hero.update(T); }
  world.update(T, dt, dragon); shake = calm ? 0 : Math.max(ro * .16, at > .15 && at < .85 ? .05 : 0);
  scene.fog.density = mode === 'hero' ? .05 : .52 / Math.max(30, cam.position.distanceTo(ctl.target)) * .8;
  bloom.strength = mode === 'hero' ? (pick.hero === 2 ? .55 : .18) : .5;
  save.copy(cam.position); if (shake) cam.position.add(V(Math.sin(T * 61) * shake, Math.sin(T * 73) * shake, 0)); composer.render(dt); cam.position.copy(save);
}
function loop(t) {
  requestAnimationFrame(loop); const raw = (t - last) / 1000, dt = Math.min(.05, raw || .016); last = t; if (document.hidden) return; step(dt);
  if (++seen > 20 && raw < .5) { slow = slow * .95 + raw * .05; if (slow > .034 && ratio > .9 && seen % 45 === 0) { ratio = Math.max(.85, ratio * .82); world.key.shadow.mapSize.set(1024, 1024); if (world.key.shadow.map) { world.key.shadow.map.dispose(); world.key.shadow.map = null; } size(); } } // 重い端末では解像度を下げる
}
size0(); function size0() { W = innerWidth; H = innerHeight; show(); size(); frame(); }
$('#wait').remove(); requestAnimationFrame(loop);
self.__t = { set(m, i, v) { mode = m; pick[m] = i; view = v; show(); }, go(k, q) { act = { k, t: 0, d: k === 'roar' ? 3 : k === 'atk' ? 4.2 : .5 }; const n = Math.round(q * act.d * 30); for (let i = 0; i < n; i++) step(1 / 30); }, info: () => renderer.info.render };
