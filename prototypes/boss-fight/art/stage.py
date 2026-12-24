"""舞台と小道具の制作。形は距離場（SDF）で彫り、kit で低ポリに焼き付ける。
使い方: python stage.py <spikes|sword|bits|props|ground|detail|ruins|stage|look> [--fast]
距離場の中は three.js 座標（Y上）で考え、メッシュにするとき Blender 座標へ直す。
余分に要る部品: numba / scipy / scikit-image / pillow（LIB に置く）"""
import sys, os, math, time
LIB = '/tmp/claude-0/s/291814177897/scratchpad/stage/lib'; sys.path.append(LIB); sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.setdefault('NUMBA_NUM_THREADS', '3'); os.environ.setdefault('NUMBA_CACHE_DIR', '/tmp/claude-0/s/291814177897/scratchpad/stage/nb')
import numpy as np, bpy, warnings; warnings.filterwarnings('ignore', category=DeprecationWarning)
np.seterr(over='ignore')
from numba import njit, prange
from scipy import ndimage as ndi
from skimage.measure import marching_cubes
from PIL import Image
import kit
W = '/tmp/claude-0/s/291814177897/scratchpad/stage/'; OUT = '/home/user/receive-game/prototypes/boss-fight/models/'
FAST = '--fast' in sys.argv

# ───────── ノイズ
@njit(cache=True, inline='always')
def _h(i, j, k, s):
    n = (i * 374761393 + j * 668265263 + k * 2147483647 + s * 1274126177) & 0xffffffff
    n = ((n ^ (n >> 13)) * 1274126177) & 0xffffffff; n = ((n ^ (n >> 15)) * 2246822519) & 0xffffffff
    return n ^ (n >> 16)
@njit(cache=True, inline='always')
def _g(h, x, y, z):
    a = (h & 1023) * .006135923; c = ((h >> 10) & 1023) / 511.5 - 1; r = math.sqrt(max(0., 1 - c * c)); return r * math.cos(a) * x + r * math.sin(a) * y + c * z
@njit(cache=True)
def _p1(x, y, z, s):
    i, j, k = math.floor(x), math.floor(y), math.floor(z); x -= i; y -= j; z -= k; i, j, k = int(i), int(j), int(k)
    u = x * x * x * (x * (x * 6 - 15) + 10); v = y * y * y * (y * (y * 6 - 15) + 10); w = z * z * z * (z * (z * 6 - 15) + 10); r = 0.
    for a in range(2):
        for b in range(2):
            for c in range(2): r += (u if a else 1 - u) * (v if b else 1 - v) * (w if c else 1 - w) * _g(_h(i + a, j + b, k + c, s), x - a, y - b, z - c)
    return r * 1.5
@njit(parallel=True, cache=True)
def _fb(P, sx, sy, sz, o, s, ridge):
    r = np.empty(len(P), np.float32)
    for q in prange(len(P)):
        a, f, t = 1., 1., 0.
        for i in range(o):
            n = _p1(P[q, 0] * sx * f + i * 3.7, P[q, 1] * sy * f + i * 9.1, P[q, 2] * sz * f, s + i); t += a * ((1 - 2 * abs(n)) if ridge else n); a *= .5; f *= 2.03
        r[q] = t
    return r
def fb(P, scale=1., o=4, seed=0, ridge=False):
    s = scale if hasattr(scale, '__len__') else (scale,) * 3; return _fb(np.asarray(P, np.float32), s[0], s[1], s[2], o, seed, ridge)
@njit(parallel=True, cache=True)
def _wo(P, s, seed):
    n = len(P); A = np.empty((n, 3), np.float32)
    for q in prange(n):
        x, y, z = P[q, 0] * s, P[q, 1] * s, P[q, 2] * s; i, j, k = int(math.floor(x)), int(math.floor(y)), int(math.floor(z)); f1 = f2 = 9.; m = 0
        for a in range(-1, 2):
            for b in range(-1, 2):
                for c in range(-1, 2):
                    h = _h(i + a, j + b, k + c, seed); dx = i + a + (h & 1023) / 1023 - x; dy = j + b + ((h >> 10) & 1023) / 1023 - y; dz = k + c + ((h >> 20) & 1023) / 1023 - z; d = math.sqrt(dx * dx + dy * dy + dz * dz)
                    if d < f1: f2 = f1; f1 = d; m = h
                    elif d < f2: f2 = d
        A[q, 0] = f1; A[q, 1] = f2; A[q, 2] = (m >> 7 & 4095) / 4095
    return A
def wo(P, scale, seed=0): A = _wo(np.asarray(P, np.float32), scale, seed); return A[:, 0], A[:, 1], A[:, 2]
def hsh(i, j=0, s=0): # 整数配列 → 0..1
    n = (np.asarray(i, np.int64) * 374761393 + np.asarray(j, np.int64) * 668265263 + s * 1274126177) & 0xffffffff; n = ((n ^ (n >> 13)) * 1274126177) & 0xffffffff; n = ((n ^ (n >> 15)) * 2246822519) & 0xffffffff; return ((n ^ (n >> 16)) & 65535) / 65535.
def ss(x, a, b): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def smin(a, b, k): h = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b + (a - b) * h - k * h * (1 - h)
def smax(a, b, k): return -smin(-a, -b, k)
def rot(ax, ay, az):
    c, s = math.cos, math.sin; X = np.array([[1, 0, 0], [0, c(ax), -s(ax)], [0, s(ax), c(ax)]]); Y = np.array([[c(ay), 0, s(ay)], [0, 1, 0], [-s(ay), 0, c(ay)]]); Z = np.array([[c(az), -s(az), 0], [s(az), c(az), 0], [0, 0, 1]]); return Y @ X @ Z
def box(P, c, h, R=None, r=0.):
    q = P - np.asarray(c); q = q @ R if R is not None else q; q = np.abs(q) - np.asarray(h) + r; return np.linalg.norm(np.maximum(q, 0), axis=1) + np.minimum(q.max(1), 0) - r

# ───────── 距離場 → メッシュ
def solid(name, fn, lo, hi, h, margin=.12, keep=1, soft=0):
    "fn(P)->(d, {属性}) 。粗く調べて表面の近くだけ細かく計算する"
    t0 = time.time(); lo = np.asarray(lo, float); hi = np.asarray(hi, float); k = 4; n = np.ceil((hi - lo) / (h * k)).astype(int) + 1
    ax = [lo[i] + np.arange(n[i]) * h * k for i in range(3)]; C = np.stack(np.meshgrid(*ax, indexing='ij'), -1).reshape(-1, 3).astype(np.float32); dc = fn(C)[0].reshape(n)
    near = np.abs(dc) < h * k * 1.8 + margin; near = near | (ndi.maximum_filter(dc, 3) > 0) & (ndi.minimum_filter(dc, 3) < 0); N = (n - 1) * k + 1
    D = ndi.zoom(dc, k, order=0, grid_mode=True, mode='nearest')[:N[0], :N[1], :N[2]].astype(np.float32); M = ndi.zoom(near.astype(np.uint8), k, order=0, grid_mode=True, mode='nearest')[:N[0], :N[1], :N[2]] > 0
    I = np.argwhere(M)
    for s in range(0, len(I), 1500000): i = I[s:s + 1500000]; D[i[:, 0], i[:, 1], i[:, 2]] = fn((lo + i * h).astype(np.float32))[0]
    D[[0, -1]] = np.maximum(D[[0, -1]], h); D[:, [0, -1]] = np.maximum(D[:, [0, -1]], h); D[:, :, [0, -1]] = np.maximum(D[:, :, [0, -1]], h)
    if soft: D = ndi.gaussian_filter(np.clip(D, -3 * h, 3 * h), soft) # 格子より薄い縁のギザギザを消す
    if keep: # 浮いた欠片を捨てる
        L, c = ndi.label(D < 0); z = ndi.sum_labels(np.ones_like(D), L, range(1, c + 1)); big = np.argsort(z)[::-1][:keep] + 1; D[(D < 0) & ~np.isin(L, big)] = h
    v, f, _, _ = marching_cubes(D, 0., spacing=(h,) * 3); v = v + lo; A = fn(v.astype(np.float32))[1]
    o = mk(name, v, f[:, ::-1], A); print(name, 'tris', len(f), 'pts', len(I), f'{time.time() - t0:.1f}s', flush=True); return o
def mk(name, v, f, A={}):
    "three.js 座標の頂点・三角形 → Blender の物"
    v = np.asarray(v, np.float32); f = np.asarray(f, np.int32); m = bpy.data.meshes.new(name); m.vertices.add(len(v)); m.vertices.foreach_set('co', np.stack([v[:, 0], -v[:, 2], v[:, 1]], 1).ravel())
    m.loops.add(len(f) * 3); m.polygons.add(len(f)); m.polygons.foreach_set('loop_start', np.arange(len(f), dtype=np.int32) * 3); m.loops.foreach_set('vertex_index', f.ravel()); m.update(calc_edges=True); m.validate()
    for k, a in A.items(): x = m.attributes.new(k, 'FLOAT', 'POINT'); x.data.foreach_set('value', np.asarray(a, np.float32))
    o = bpy.data.objects.new(name, m); bpy.context.collection.objects.link(o); m.shade_smooth()
    s = np.einsum('ij,ij->', v[f[:, 0]], np.cross(v[f[:, 1]], v[f[:, 2]])); 
    if s < 0: m.flip_normals()
    return o
def dec(o, tris, name):
    kit.active(o); bpy.ops.object.duplicate(); l = bpy.context.object; l.name = name; l.hide_render = False; n = len(l.data.polygons)
    if n > tris: m = l.modifiers.new('d', 'DECIMATE'); m.ratio = tris / n; m.use_collapse_triangulate = True; kit.apply_mods(l)
    for a in [a.name for a in l.data.attributes if a.data_type == 'FLOAT' and a.domain == 'POINT']: l.data.attributes.remove(l.data.attributes[a])
    return l
def unwrap(o, angle=60, margin=.003):
    kit.active(o); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(angle), island_margin=margin); bpy.ops.object.mode_set(mode='OBJECT'); o.data.shade_smooth()
def dup(o, name):
    n = o.copy(); n.data = o.data.copy(); n.name = name; n.hide_render = False; bpy.context.collection.objects.link(n); return n
def attr(N, k): return N.n('ShaderNodeAttribute', attribute_name=k).outputs['Fac']
def split(o, names):
    "tag 面属性で分ける → {名前: 物}"
    tag = np.empty(len(o.data.polygons), np.int32); o.data.attributes['tag'].data.foreach_get('value', tag); r = {}
    for i, n in enumerate(names):
        c = dup(o, n); import bmesh; b = bmesh.new(); b.from_mesh(c.data); L = b.faces.layers.int['tag']; bmesh.ops.delete(b, geom=[f for f in b.faces if f[L] != i], context='FACES'); b.to_mesh(c.data); b.free(); c.data.attributes.remove(c.data.attributes['tag']); r[n] = c
    return r
def tagjoin(lows, name):
    for i, l in enumerate(lows): a = l.data.attributes.new('tag', 'INT', 'FACE'); a.data.foreach_set('value', np.full(len(l.data.polygons), i, np.int32))
    return kit.join(lows, name) if len(lows) > 1 else lows[0]
def shift(o, v):
    "頂点ごと動かす（three.js 座標）"
    from mathutils import Matrix; o.data.transform(Matrix.Translation(kit.T(*v))); o.data.update()
def finish(mat, small=()):
    "書き出しを軽くする: 名前の末尾が small の画像を半分に"
    for n in mat.node_tree.nodes:
        if n.type == 'TEX_IMAGE' and n.image and any(n.image.name.endswith(s) for s in small): n.image.scale(n.image.size[0] // 2, n.image.size[1] // 2)
def export(objs, path, q=86):
    for o in objs: o.hide_set(False)
    kit.active(objs[0], objs); bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_format='GLB', export_image_format='JPEG', export_jpeg_quality=q, export_image_quality=q, export_yup=True, export_tangents=False, export_animations=False); print('GLB', path, os.path.getsize(path) // 1024, 'KB')
def repack(path, q):
    "GLB の中の画像を種類別の画質で詰め直す"
    import json, struct, io
    b = open(path, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; J = json.loads(b[20:20 + n]); B = b[28 + n:]; V = J['bufferViews']; iv = {im['bufferView']: im for im in J['images']}; out = bytearray()
    for i, v in enumerate(V):
        d = B[v.get('byteOffset', 0):][:v['byteLength']]
        if i in iv:
            k = next(k for k in ('color', 'normal', 'orm') if k in iv[i].get('name', '')); im = Image.open(io.BytesIO(d)).convert('RGB'); s = io.BytesIO(); im.save(s, 'JPEG', quality=q[k], subsampling=0 if k == 'normal' else 2, optimize=True, progressive=True); d = s.getvalue(); print(iv[i]['name'], im.size, len(d) // 1024, 'KB')
        out += b'\0' * (-len(out) % 4); v['byteOffset'] = len(out); v['byteLength'] = len(d); out += d
    out += b'\0' * (-len(out) % 4); J['buffers'][0]['byteLength'] = len(out); j = json.dumps(J, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4); open(path, 'wb').write(struct.pack('<III', 0x46546C67, 2, 28 + len(j) + len(out)) + struct.pack('<II', len(j), 0x4E4F534A) + j + struct.pack('<II', len(out), 0x004E4942) + out); print(path, os.path.getsize(path) // 1024, 'KB')
def save(k): bpy.ops.wm.save_as_mainfile(filepath=W + k + '.blend', check_existing=False)
def fog(k=.0, col=(.02, .024, .032)):
    "確認用: 材質に距離の霧を足す"
    for m in bpy.data.materials:
        if not m.use_nodes: continue
        t = m.node_tree; o = next((n for n in t.nodes if n.type == 'OUTPUT_MATERIAL'), None)
        if not o or not o.inputs[0].links: continue
        s = o.inputs[0].links[0].from_socket; c = t.nodes.new('ShaderNodeCameraData'); a = t.nodes.new('ShaderNodeMath'); a.operation = 'MULTIPLY'; a.inputs[1].default_value = k; t.links.new(c.outputs['View Distance'], a.inputs[0]); p = t.nodes.new('ShaderNodeMath'); p.operation = 'POWER'; p.inputs[1].default_value = 1.6; t.links.new(a.outputs[0], p.inputs[0]); e = t.nodes.new('ShaderNodeMath'); e.operation = 'MULTIPLY'; e.inputs[1].default_value = -1; t.links.new(p.outputs[0], e.inputs[0]); x = t.nodes.new('ShaderNodeMath'); x.operation = 'EXPONENT'; t.links.new(e.outputs[0], x.inputs[0])
        em = t.nodes.new('ShaderNodeEmission'); em.inputs[0].default_value = (*col, 1); mx = t.nodes.new('ShaderNodeMixShader'); t.links.new(x.outputs[0], mx.inputs[0]); t.links.new(em.outputs[0], mx.inputs[1]); t.links.new(s, mx.inputs[2]); t.links.new(mx.outputs[0], o.inputs[0])

def plane(y=0.):
    "確認用の地面"
    o = kit.obj('pl', [kit.T(*q) for q in ((-60, y, 60), (60, y, 60), (60, y, -60), (-60, y, -60))], [(0, 1, 2, 3)]); m = bpy.data.materials.new('pl'); m.use_nodes = True; b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); b.inputs['Base Color'].default_value = (.07, .068, .066, 1); b.inputs['Roughness'].default_value = .9; o.data.materials.append(m); return o
# ───────── 棘: 黒曜石の刃が束で裂け出る
class Blade:
    cuts = [.16, .3, .45, .62]
    def __init__(s, rng, base, lean, L, w, th, yaw, twist, bend, scoops=26, tip=None):
        s.b = np.array(base, float); a = np.array([math.sin(lean[0]), 1., math.sin(lean[1])]); s.a = a / np.linalg.norm(a); s.L, s.w, s.th, s.twist = L, w, th, twist
        S = np.array([math.cos(yaw), 0, math.sin(yaw)]); S -= s.a * S.dot(s.a); s.S = S / np.linalg.norm(S); s.N = np.cross(s.a, s.S); s.bend = np.array(bend, float); s.sd = int(rng.integers(1e6)); s.k = rng.uniform(.75, 1.25, 8)
        s.tip = tip if tip is not None else rng.choice([-1, 1]) * rng.uniform(1.1, 2.4); s.cut = rng.choice(Blade.cuts) * rng.uniform(.9, 1.1); K = []
        g = lambda h, u, v: s.sect(np.array([h]), np.array([u]), np.array([v]))[0]
        for i in range(int(scoops * 3.4)): # 面の上に点を取り、浅く広い貝殻状の割れ口を重ねる
            t = rng.uniform(.05, 1.) ** .7; wt = s.width(np.array([t]))[0]; h = t * L; u = wt * (rng.uniform(.35, .95) if rng.random() < .6 else rng.uniform(-.5, .5)); sg = rng.choice([-1., 1.]); lo, hi = 0., th * 1.5
            if g(h, u, 0.) > 0: continue
            for _ in range(18):
                m = (lo + hi) / 2
                if g(h, u, sg * m) < 0: lo = m
                else: hi = m
            v = sg * lo; q = .01; n = np.array([g(h + q, u, v) - g(h - q, u, v), g(h, u + q, v) - g(h, u - q, v), g(h, u, v + q) - g(h, u, v - q)]) / (2 * q); n += rng.normal(0, .16, 3); n /= np.linalg.norm(n)
            c = wt * (.24 + .62 * rng.random()**1.3); dep = min(c * rng.uniform(.10, .22), lo * .46 + .003)
            if rng.random() < .16: v = 0.; u = wt * .90; n = np.array([rng.normal(0, .3), 1., sg * rng.uniform(.2, .6)]); n /= np.linalg.norm(n); c = wt * rng.uniform(.14, .42); dep = c * rng.uniform(.2, .42) # 刃先の欠け
            R = (c * c + dep * dep) / (2 * dep); p = np.array([h, u, v]) + n * (R - dep); K.append((p[0], p[1], p[2], R, rng.uniform(1., 1.7), rng.uniform(-.8, .8) * c, rng.uniform(9, 17), h, u))
        s.K = np.array(K).reshape(-1, 9)
    def width(s, t): return s.w * np.maximum(.1, 1.08 - .34 * t - .12 * np.clip(t, 0, 1.2)**3)
    def local(s, P):
        q = P - s.b; h = q @ s.a; t = h / s.L; q = q - s.bend * (np.clip(t, 0, 1.3)**2)[:, None]; h = q @ s.a; t = h / s.L; u = q @ s.S; v = q @ s.N; a = s.twist * t; c, sn = np.cos(a), np.sin(a); return t, h, u * c - v * sn, u * sn + v * c
    def sdf(s, P): t, h, u, v = s.local(P); return t, h, u, v, s.sect(h, u, v)
    def sect(s, h, u, v):
        w = s.width(h / s.L); T = s.th * (w / s.w)**.7; g = s.k
        d = np.maximum.reduce([(v + (u - w) * T / (w * 1.25) * g[0]) * .93, (-v + (u - w) * T / (w * 1.45) * g[1]) * .93, (-u * .8 + v * .55 - w * .58 * g[2]), (-u * .72 - v * .69 - w * .52 * g[3]), v * .985 - u * .17 - T * .62 * g[4], -v * .985 - u * .1 - T * .6 * g[5]])
        c = s.cut; m = 1.5 * s.w / (c * s.L); n = 1 / math.sqrt(1 + m * m) # 刃側から峰の先へ長く斜めに割れて尖る
        for q, (o, e) in enumerate(((0., .10), (.07, -.55), (.09, .6))): d = np.maximum(d, ((h - s.L * (1 + o)) * m + (u * (1. if s.tip > 0 else -1.) + s.w * .52) + v * e - .10 * s.w * np.sin(np.clip((h / s.L - 1 + c) / c, 0, 1) * math.pi) * (q == 0)) * n)
        return np.maximum(np.maximum(d, u - w * (.90 + .02 * np.sin(h * 5 + s.k[6] * 9))), (h - s.L * .965 + v * .9 + u * .4) * .7)
@njit(parallel=True, cache=True)
def _scoop(d, h, u, v, K, g, core):
    for q in prange(len(d)):
        d0 = d[q]; rf = min(1., max(0., (-d0 - .008) / .05))
        for i in range(len(K)):
            y = (h[q] - K[i, 0]) / K[i, 4]; x = u[q] - K[i, 1]; z = v[q] - K[i, 2]; r = math.sqrt(x * x + y * y + z * z); e = K[i, 3] - r
            if e > -.02 and y * y < 1.5 * K[i, 3]**2 and v[q] * K[i, 2] > -.02:
                s = math.sqrt((h[q] - K[i, 7] - K[i, 5] * 1.5)**2 + (u[q] - K[i, 8] - .5 * K[i, 5])**2); e += .0019 * math.sin(s * K[i, 6] * 3.3) * min(1., s * 6) * rf # 貝殻状の波
                if e > d[q]: d[q] = e; g[q] = 1.
        c = d0 + core[q] # 芯は残す（穴をあけない）
        if c < d[q]: d[q] = c
def spike_fn(blades, chunks, seed, dirt_r):
    def fn(P):
        P0 = P; wv = np.stack([fb(P, .9, 3, seed + 1), fb(P, .7, 2, seed + 2) * .5, fb(P, .9, 3, seed + 3)], 1); P = P + wv * .035
        D = np.full(len(P), 9., np.float32); gl = np.zeros(len(P), np.float32); cr = np.zeros_like(gl)
        for i, b in enumerate(blades):
            t, h, u, v, d = b.sdf(P); m = d < .16
            if not m.any(): continue
            Q = np.stack([u, h, v], 1)[m]; dd = d[m].astype(np.float32); g = np.zeros(len(dd), np.float32); r = (.36 * b.th * (b.width(t[m]) / b.w)**.7).astype(np.float32)
            dd += .005 * fb(Q, (15, .8, 15), 3, b.sd) + .013 * fb(Q, 4, 5, b.sd + 5) - .004 # 皮: 縦の筋とざらつき
            
            _scoop(dd, h[m], u[m], v[m], b.K, g, r)
            f = np.abs(fb(Q, (2.6, .42, 2.6), 3, b.sd + 9)); c = ss(f, .035, .0) * ss(fb(Q, .8, 2, b.sd + 11), -.12, .15); dd += np.minimum(.035, r * .6) * c # 縦割れ
            e = np.full(len(P), 9., np.float32); e[m] = dd; e[~m] = d[~m]; w = e < D; G = np.zeros_like(gl); G[m] = g; C = np.zeros_like(gl); C[m] = c; gl = np.where(w, G, gl); cr = np.where(w, C, cr); 
            seam = ss(np.abs(e - D), .022, 0.) * ss(np.minimum(e, D), .03, 0.); D = np.minimum(D, e); cr = np.maximum(cr, seam * .8)
        st = np.zeros_like(gl); fa = wo(P0, 3.1, seed + 40)[2]; fbb = wo(P0, 2.3, seed + 41)[2]; facet = np.stack([fa - .5, fbb - .5, (fa * 7.3) % 1 - .5], 1) * .07; n1 = fb(P0, 7, 4, seed + 20); n2 = fb(P0, 2.2, 3, seed + 21); tone = np.zeros_like(gl)
        for i, (c, hh, R) in enumerate(chunks):
            e = box(P0 + facet * min(1.2, hh[0] * 4), c, hh, R, .006) + .010 * n1 + .018 * n2; w = e < D; st = np.where(w, 1., st); tone = np.where(w, hsh(i, 0, seed), tone); gl = np.where(w, 0, gl); cr = np.where(w, 0, cr); D = np.minimum(D, e)
        r = np.hypot(P0[:, 0] * .8, P0[:, 2]); ang = np.arctan2(P0[:, 2], P0[:, 0]); R = dirt_r * (1 + .25 * np.sin(ang * 2 + seed) + .5 * n2); hgt = .20 * ss(r, R, R * .3) - .13 + .05 * n2 + .02 * n1 + .03 * (fb(P0, 16, 2, seed + 30) > .28)
        e = np.maximum((P0[:, 1] - hgt) * .8, -.62 - P0[:, 1]); e = np.maximum(e, r - R * 1.02); w = e < D; dirt = np.where(w, 1., 0.); D = smin(D, e, .02); st = np.where(w, 0, st); gl = np.where(w, 0, gl); cr = np.where(w, 0, cr)
        D = np.maximum(D, -.62 - P0[:, 1]); dust = ss(P0[:, 1], .9, .1)
        return D, dict(gloss=gl, crack=cr, stone=st, dirt=dirt, dust=dust, tone=tone)
    return fn
def spike(kind, h):
    rng = np.random.default_rng({'a': 11, 'b': 31, 'c': 43}[kind]); pi = math.pi
    # (x,z), 傾き(x,z), 長さ, 幅, 厚み, 向き, ねじれ, 曲がり — 一本の裂け目に沿って同じ側へ傾く
    B = {'a': [((-.05, 0), (.13, .03), 5.95, .74, .30, .25, .75, (.22, 0, .1), 30), ((.34, .16), (.27, .08), 4.3, .62, .24, .75, -.6, (.2, 0, .15), 26), ((-.36, -.12), (.04, -.06), 4.05, .58, .26, -.3, .7, (.12, 0, -.1), 22), ((.16, -.30), (.24, -.16), 3.1, .52, .2, .5, .6, (.1, 0, -.1), 16), ((-.52, .24), (-.05, .14), 2.5, .50, .22, .1, -.5, (0, 0, .1), 14), ((.74, .02), (.46, .04), 2.45, .48, .18, .3, .4, (.12, 0, 0), 14), ((.12, .40), (.16, .28), 1.9, .5, .2, .4, .3, (0, 0, .1), 12), ((-.8, -.05), (-.2, -.05), 1.7, .42, .18, -.2, .3, (0, 0, 0), 10)],
         'b': [((.05, .05), (-.24, .06), 4.9, .68, .27, 3.0, -.8, (-.25, 0, .05), 28), ((-.34, -.12), (-.36, -.06), 3.75, .60, .23, 2.6, .6, (-.2, 0, -.1), 22), ((.36, -.06), (-.12, -.08), 3.0, .54, .22, 3.3, -.6, (-.15, 0, 0), 18), ((-.1, .30), (-.24, .24), 2.35, .5, .19, 2.8, .5, (0, 0, .1), 14), ((-.72, .1), (-.54, .08), 2.1, .46, .18, 3.0, .4, (-.1, 0, 0), 12), ((.60, .12), (-.20, .04), 1.7, .42, .18, 3.4, .4, (0, 0, 0), 10)],
         'c': [((0, 0), (.30, -.03), 3.95, .60, .23, .1, .7, (.25, 0, 0), 24), ((.32, .10), (.50, .06), 3.0, .52, .19, .4, -.5, (.15, 0, .05), 18), ((-.30, .06), (.12, .08), 2.6, .52, .20, -.3, .6, (.1, 0, .1), 14), ((.05, -.26), (.28, -.24), 1.95, .46, .17, .3, .4, (.05, 0, -.1), 12), ((-.50, -.1), (.16, -.06), 1.6, .42, .17, .2, .3, (0, 0, 0), 10)]}[kind]
    bl = []
    for i, (p, l, L, w, t, y, tw, be, sc) in enumerate(B): Blade.cuts = [[.40], [.62], [.3]][i] if kind == 'a' and i < 3 else [.38, .5, .62, .8] if i < 3 else [.10, .17]; bl.append(Blade(rng, (p[0], -.75, p[1]), l, L, w, t * (1.15 if kind == 'a' else 1.4), y + (0 if kind == 'a' else -.55), tw, be, sc)) # 小さい刃は途中でへし折れた口に（葉に見せない）
    ch = []
    n = {'a': 9, 'b': 11, 'c': 9}[kind]; R0 = {'a': 1.12, 'b': .98, 'c': .84}[kind]
    for i in range(n): # 押し割られた石畳: 薄い板が外へ跳ね上がる。数と大きさは片寄らせる
        a = rng.choice([.5, 2.4, 4.3]) + rng.normal(0, .42); r = R0 * rng.uniform(.72, 1.15); tilt = rng.uniform(.3, 1.2); s = (.45 + .75 * rng.random()**1.5) * R0; Ry = rot(0, -a + pi / 2, 0) @ rot(-tilt, 0, 0) @ rot(0, rng.uniform(-.7, .7), 0); ch.append(((math.cos(a) * r * 1.1, .02 + .20 * math.sin(tilt) * s, math.sin(a) * r), (.32 * s, .05 * s + .02, .27 * s), Ry))
    for i in range(n * 2): a = rng.uniform(0, 2 * pi); r = R0 * rng.uniform(.9, 1.4); s = rng.uniform(.035, .12); ch.append(((math.cos(a) * r, .0, math.sin(a) * r), (s, s * .6, s * .85), rot(*rng.uniform(-2, 2, 3))))
    H = {'a': 5.4, 'b': 4.4, 'c': 3.5}[kind]; return solid('hs_' + kind, spike_fn(bl, ch, {'a': 5, 'b': 6, 'c': 7}[kind] * 100, R0 * 1.3), (-2.4, -.7, -2.), (2.9, H, 2.), h, .05, soft=.5)
def spike_mat():
    N = kit.Nodes('spike'); g, c, st, di, du, to = (attr(N, k) for k in ('gloss', 'crack', 'stone', 'dirt', 'dust', 'tone')); fine = N.noise(38, 8, .65); mid = N.noise(6, 6, .6); ed = N.ramp(N.edge(), .53, .64); str_ = N.noise(9, 5, .6, vec=N.n('ShaderNodeMapping', {'Vector': N.co, 'Scale': (4., 4., .35)}).outputs[0])
    skin = N.mix(N.ramp(mid, .35, .68), (.012, .012, .014), (.036, .035, .037)); skin = N.mix(N.math('MULTIPLY', N.ramp(fine, .5, .72), .55), skin, (.07, .068, .07)); glass = N.mix(N.ramp(str_, .3, .75), (.006, .006, .0075), (.020, .0195, .023)); col = N.mix(g, skin, glass); col = N.mix(N.math('MULTIPLY', ed, .55), col, (.12, .118, .126)); col = N.mix(N.ramp(c, .25, .95), col, (.034, .0028, .015))
    dustm = N.math('MULTIPLY', du, N.ramp(N.noise(5, 6, .7), .42, .62)); col = N.mix(N.math('MULTIPLY', dustm, .7), col, (.115, .110, .105)); stone = N.mix(to, (.085, .085, .088), (.155, .153, .152)); stone = N.mix(N.ramp(mid, .4, .7), stone, (.085, .085, .088)); stone = N.mix(N.math('MULTIPLY', N.ramp(N.edge(), .52, .6), .5), stone, (.25, .247, .245)); col = N.mix(st, col, stone); dirt = N.mix(N.ramp(fine, .35, .7), (.045, .042, .040), (.125, .118, .112)); col = N.mix(di, col, dirt)
    r = N.mix(g, N.ramp(fine, .3, .7, .66, .92), N.ramp(str_, .3, .75, .17, .36)); r = N.mix(N.math('MULTIPLY', ed, .6), r, (.33,) * 3); r = N.mix(N.math('MAXIMUM', N.math('MAXIMUM', st, di), N.math('MULTIPLY', dustm, .8)), r, (.93,) * 3); ro = N.n('ShaderNodeSeparateColor', {0: r}).outputs[0]
    rough = N.math('SUBTRACT', 1., g); h = N.math('ADD', N.math('MULTIPLY', fine, N.math('ADD', N.math('MULTIPLY', rough, .9), .05)), N.math('MULTIPLY', str_, .10)); N.bump(h, .014, .75); return N.done(col, ro, 0., N.ao(.35), .75)

def do_spikes(only='abc'):
    kit.reset(); h = .024 if FAST else .0135; lows = {}; hs = {}; M = spike_mat()
    for i, k in enumerate(only):
        f = W + f'hs_{k}.blend'
        if '--reuse' in sys.argv and os.path.exists(f):
            with bpy.data.libraries.load(f) as (a, b): b.objects = ['hs_' + k]
            o = b.objects[0]; bpy.context.collection.objects.link(o)
        else: o = spike(k, h); bpy.data.libraries.write(f, {o})
        o.data.materials.append(M.m); hs[k] = o; shift(o, ('abc'.index(k) * 7, 0, 0))
    if '--sculpt' in sys.argv:
        plane()
        for i, k in enumerate(only):
            H = {'a': 5.1, 'b': 4.1, 'c': 3.1}[k]
            for j, cam in enumerate([(3.2, 1.7, 8.2), (-6.4, 1.5, -5.4)]): kit.preview(W + f'spk_{k}{j}.png', kit.T('abc'.index(k) * 7 + .25, H * .45, 0), kit.T('abc'.index(k) * 7 + cam[0], cam[1], cam[2]), 41, (620, 900), 24)
        return
    size = 512 if FAST else 1024
    for grp in ('a', 'bc'):
        L = [dec(hs[k], 2480, 'l' + k) for k in grp]; l = tagjoin(L, 'spk' + grp); unwrap(l, 58, .004); hi = [hs[k] for k in grp]; H = kit.join([dup(o, 'x') for o in hi], 'H' + grp)
        for o in hs.values(): o.hide_render = True
        m = kit.bake(l, H, [M], W + 'spike_' + grp, size, .07, 8); bpy.data.objects.remove(H)
        for k, o in split(l, ['spike_' + k for k in grp]).items(): shift(o, (-7 * 'abc'.index(k[-1]), 0, 0)); lows[k] = o
        bpy.data.objects.remove(l)
    for o in hs.values(): bpy.data.objects.remove(o)
    save('spikes'); return lows

# ───────── 大剣
def tubes(P, pts, r):
    d = np.full(len(P), 9., np.float32)
    for a, b in zip(pts[:-1], pts[1:]): a = np.asarray(a, float); b = np.asarray(b, float); ab = b - a; t = np.clip((P - a) @ ab / (ab @ ab), 0, 1); d = np.minimum(d, np.linalg.norm(P - a - t[:, None] * ab, axis=1))
    return d - r
def sword_fn():
    rng = np.random.default_rng(8); nick = [(rng.uniform(.5, 4.0), rng.choice([-1, 1]), rng.uniform(.018, .075), rng.uniform(-.3, .3)) for _ in range(20)] + [(2.75, 1, .24, 0), (1.35, -1, .19, 0), (3.55, -1, .16, 0)]
    def fn(P):
        x, y, z = P.T; w = np.interp(y, [.1, .35, .6, 1.6, 2.8, 3.5, 4.3], [.34, .30, .245, .235, .28, .315, .30]); w = w + .006 * np.sin(y * 5); cx = .012 * np.sin(y * 1.3)
        u = x - cx; au = np.abs(u); T = .078 - .008 * np.clip(y, 0, 4)
        n5 = fb(P, 5, 4, 3); n20 = fb(P, 22, 4, 9)
        d = np.maximum((np.abs(z) - T), (au - w + (np.abs(z)) * 1.55 - .004 * n5) * .54) # 分厚い身と荒い刃
        d = np.maximum(d, (y - 4.22 + (u + .30) * .82) * .77); d = np.maximum(d, (y - 4.30 - (u + .1) * 1.9) * .46); d = np.maximum(d, .0 - y) # 片寄った切っ先
        for yy, sd, r, o in nick: # 刃こぼれ
            c = np.interp(yy, [.35, .6, 1.6, 2.8, 3.5, 4.3], [.30, .245, .235, .28, .315, .30]); q = np.stack([u - sd * (c + r * .45), (y - yy) * .75 + o * z, z * .4 + (u - sd * c) * o * 3], 1); d = np.maximum(d, r - np.linalg.norm(q, axis=1) + .012 * n20)
        f = np.maximum(np.maximum(au - .072 + .012 * (y / 4), .32 - y), y - 3.25 - .1 * n5); g1 = ss(f, .012, -.02); d = d + .026 * g1 # 樋
        k = np.floor(y / .155); ky = (y / .155) % 1 - .5; hh = hsh(k.astype(int), 0, 4); gx = np.abs(u) + np.where(hh > .5, 1, -1) * ky * .05; gl = np.minimum(np.abs(gx - .028 - .02 * hh) , np.abs(ky * .155 + .3 * u * (hh - .5)) + .02 * (hh > .6)); mark = ss(gl, .010, .003) * (f < -.012) * (np.abs(ky) < .40) * ss(n5, .35, -.15) * (y < 3.); d = d + .012 * mark # 樋の中の刻み
        pit = ss(fb(P, 9, 5, 31), .12, .5); d = d + .0035 * pit + .0010 * n20 + .0022 * n5; metal = np.ones_like(d); cloth = np.zeros_like(d); wrap = np.zeros_like(d)
        # 鍔: 下がり気味の重い腕、片方は折れている
        def guard(sg, L):
            t = np.clip(x * sg / L, 0, 1); h = .115 - .030 * t + .05 * ss(t, .72, 1.); c = -.03 - .17 * t**2; return np.maximum(smax(np.abs(y - c) - h, np.abs(z) - (.115 - .035 * t), .03), np.maximum(x * sg - L, -x * sg - .02))
        gR = guard(1, .82); gL = np.maximum(guard(-1, .60), (-x - .50 + y * .7 + z * .9) * .75); g = np.minimum(gR, gL); core = smax(np.abs(x) + np.abs(y + .02) * .75 - .235, np.abs(z) - .15, .03); core = core + .018 * ss(np.abs(np.abs(x) + np.abs(y + .02) * .75 - .15), .014, .004); g = smin(g, core, .03) + .009 * ss(np.abs(np.abs(y + .03 + .17 * (x / .8)**2) - .05), .010, .003) + .003 * n5 + .0012 * n20 + .0035 * pit; d = np.minimum(d, g)
        # 柄: 麻布を巻く
        r = np.hypot(x, z * 1.12); a = np.arctan2(z, x); yy = y + .012 * np.sin(a * 2 + 1); ph = (yy * 15 + a / math.pi * (1 + .35 * np.sin(y * 9))); fr = ph % 1; tn = np.floor(ph); rad = .078 + .010 * np.cos((y + .45) * 6.5) +   .011 * fr**1.5 + .007 * hsh(tn.astype(int), 0, 2) + .0035 * np.sin(a * 7 + tn * 2 + y * 30) * fb(P, 9, 2, 5); grip = np.maximum(r - rad, np.maximum(y - .0 + .05, -.86 - y)) * .8
        tail = np.minimum(tubes(P * (1, 1, 1), [(.06, -.62, .06), (.13, -.74, .09), (.15, -.92, .07), (.21, -1.08, .10)], .0) , 9); q = np.abs(z - .085 - .03 * np.sin(y * 14)) ; tail = np.maximum(tubes(P * (1, 1, .0) + (0, 0, 0), [(.05, -.60, 0), (.12, -.74, 0), (.14, -.92, 0), (.20, -1.10 , 0)], .034 + .012 * np.sin(y * 23) - .012 * (y < -1.0)), q - .011); tail2 = np.maximum(tubes(P * (1, 1, 0), [(-.05, -.30, 0), (-.13, -.42, 0), (-.12, -.58, 0)], .027), np.abs(z + .075 + .02 * np.sin(y * 17)) - .010); cl = np.minimum(grip, np.minimum(tail, tail2) * .8)
        w = cl < d; cloth = np.where(w, 1., 0.); wrap = np.where(w, fr, 0.); d = np.minimum(d, cl)
        # 柄頭: 割れた錘
        q = P - (0, -.95, 0); po = np.maximum.reduce([np.abs(q[:, 0]) * .8 + np.abs(q[:, 1]) * .6 - .108, np.abs(q[:, 0]) * .55 + np.abs(q[:, 2]) * .83 - .10, np.abs(q[:, 1]) - .088, np.abs(q[:, 2]) - .095]); po = np.maximum(po, (q @ np.array([.7, -.5, .5]) - .085)) + .003 * n5 + .001 * n20 + .003 * pit; w = po < d; cloth = np.where(w, 0, cloth); d = np.minimum(d, po)
        edge = ss(au - w_edge(y), -.115, -.095) * (y > .35) * (1 - cloth)
        return d.astype(np.float32), dict(cloth=cloth, wrap=wrap, groove=np.maximum(g1 * .5, mark) * (y > .3), pit=pit * (1 - cloth), edge=edge)
    return fn
def w_edge(y): return np.interp(y, [.35, .6, 1.6, 2.8, 3.5, 4.3], [.30, .245, .235, .28, .315, .30])
def sword_mat():
    N = kit.Nodes('sword'); c, wr, g, pi, e = (attr(N, k) for k in ('cloth', 'wrap', 'groove', 'pit', 'edge')); fine = N.noise(60, 8, .65); mid = N.noise(7, 8, .62); big = N.noise(1.8, 6, .6); ed = N.ramp(N.edge(), .52, .62)
    rust = N.math('MULTIPLY', N.ramp(mid, .46, .60), N.ramp(big, .40, .66, .25, 1.)); rust = N.math('MAXIMUM', rust, N.math('MULTIPLY', pi, .75)); grind = N.noise(30, 4, .6, vec=N.n('ShaderNodeMapping', {'Vector': N.co, 'Scale': (3, 1, .25)}).outputs[0])
    steel = N.mix(N.ramp(mid, .3, .7), (.085, .086, .092), (.19, .19, .20)); steel = N.mix(N.math('MULTIPLY', N.math('MAXIMUM', N.math('MULTIPLY', e, N.ramp(grind, .35, .65)), N.math('MULTIPLY', ed, .8)), .85), steel, (.50, .50, .52)); col = N.mix(rust, steel, N.mix(fine, (.022, .017, .016), (.082, .058, .049))); col = N.mix(N.math('MULTIPLY', g, .85), col, (.012, .011, .012))
    weave = N.noise(140, 3, .5, vec=N.n('ShaderNodeMapping', {'Vector': N.co, 'Scale': (1, 1, .3)}).outputs[0]); cl = N.mix(N.ramp(mid, .3, .7), (.040, .034, .032), (.135, .118, .108)); cl = N.mix(N.math('MULTIPLY', N.ramp(wr, .35, .0), .7), cl, (.014, .012, .012)); cl = N.mix(N.math('MULTIPLY', N.ramp(weave, .5, .75), .4), cl, (.20, .18, .165)); col = N.mix(c, col, cl)
    r = N.math('ADD', N.math('MULTIPLY', rust, .48), N.ramp(grind, .3, .7, .27, .46)); r = N.math('ADD', r, N.math('MULTIPLY', g, .2)); r = N.math('MINIMUM', N.math('MAXIMUM', r, N.math('MULTIPLY', c, .92)), .95); mt = N.math('MULTIPLY', N.math('SUBTRACT', 1., c), N.math('SUBTRACT', 1., N.math('MULTIPLY', rust, .85)))
    h = N.math('ADD', N.math('MULTIPLY', fine, N.math('ADD', .25, rust)), N.math('ADD', N.math('MULTIPLY', grind, .25), N.math('MULTIPLY', N.math('MULTIPLY', weave, c), .8))); N.bump(h, .004, .8); return N.done(col, r, mt, N.ao(.12), .7)
def do_sword():
    kit.reset(); o = solid('hsw', sword_fn(), (-.75, -1.2, -.26), (.95, 4.35, .26), .014 if FAST else .0062, .03); M = sword_mat(); o.data.materials.append(M.m)
    if '--sculpt' not in sys.argv: l = dec(o, 2480, 'bigsword'); unwrap(l, 60, .004); kit.bake(l, o, [M], W + 'sword', 512 if FAST else 1024, .03, 8); bpy.data.objects.remove(o); save('sword')
    kit.preview(W + 'sw0.png', kit.T(0, 1.6, 0), kit.T(1.6, 1.8, 7), 48, (520, 1000), 24); kit.preview(W + 'sw1.png', kit.T(.05, -.1, 0), kit.T(1.2, .5, 2.6), 42, (700, 1000), 24)

# ───────── 瓦礫と石畳の板
def bits():
    def slab(P):
        f = wo(P, 2.6, 5)[2]; q = P + np.stack([f - .5, (f * 5.1 % 1) - .5, (f * 9.7 % 1) - .5], 1) * .10; d = box(q, (0, 0, 0), (.80, .15, .68), rot(0, .12, 0), .015); 
        for n, o in (((.8, .15, .6), .74), ((-.95, .1, .3), .70), ((.2, -.1, -.97), .56), ((-.6, .2, -.75), .80)): n = np.array(n) / np.linalg.norm(n); d = np.maximum(d, q @ n - o)
        c = np.abs(fb(P * (1, .3, 1), 1.3, 3, 8)); cr = ss(c, .05, 0.); d = d + .05 * cr + .012 * fb(P, 4, 4, 2) + .006 * fb(P, 18, 3, 3); top = ss(P[:, 1], .10, .14); r = np.maximum(np.abs(P[:, 0]), np.abs(P[:, 2])); d = d + .018 * ss(np.abs(np.hypot(P[:, 0] + 1.6, P[:, 2]) - 1.75), .03, .01) * top; return d, dict(joint=cr, tone=np.full(len(P), .5), frac=1 - top)
    def deb(seed, s):
        def f(P):
            P = P / s; g = wo(P, 1.7, seed)[2]; q = P + np.stack([g - .5, (g * 5.1 % 1) - .5, (g * 9.7 % 1) - .5], 1) * .26; rng = np.random.default_rng(seed); d = box(q, (0, 0, 0), (.5, .36, .42), rot(.3, .5, .2), .02)
            for i in range(6): n = rng.normal(size=3); n /= np.linalg.norm(n); d = np.maximum(d, q @ n - rng.uniform(.30, .44))
            return (d + .02 * fb(P, 5, 4, seed) + .01 * fb(P, 17, 3, seed)) * s, dict(joint=np.zeros(len(P)), tone=np.full(len(P), .6), frac=np.ones(len(P)))
        return f
    return [solid('slab', slab, (-1, -.35, -1), (1, .35, 1), .018, .08, soft=.9), solid('debris_a', deb(3, .6), (-.5,) * 3, (.5,) * 3, .010, .06, soft=.9), solid('debris_b', deb(12, .33), (-.3,) * 3, (.3,) * 3, .006, .04, soft=.9)]
def stone_mat(name, scale=1., crag=None):
    N = kit.Nodes(name); j, to, fr = (attr(N, k) for k in ('joint', 'tone', 'frac')); s = scale; fine = N.noise(14 * s, 9, .68); mid = N.noise(1.6 * s, 8, .62); big = N.noise(.28 * s, 5, .6); ed = N.ramp(N.edge(), .515, .60); up = N.n('ShaderNodeSeparateXYZ', {0: N.n('ShaderNodeNewGeometry').outputs['Normal']}).outputs[2]
    streak = N.noise(1.5 * s, 6, .65, vec=N.n('ShaderNodeMapping', {'Vector': N.co, 'Scale': (1.6, 1.6, .16)}).outputs[0]); col = N.mix(to, (.075, .076, .080), (.165, .164, .163)); col = N.mix(N.ramp(mid, .35, .7, 0, .7), col, (.060, .061, .065)); col = N.mix(N.math('MULTIPLY', fr, .4), col, (.17, .168, .165)); col = N.mix(N.math('MULTIPLY', N.ramp(fine, .54, .72), .45), col, (.22, .218, .215))
    col = N.mix(N.math('MULTIPLY', ed, .5), col, (.27, .267, .262)); soot = N.math('MULTIPLY', N.ramp(streak, .46, .66), N.ramp(big, .3, .6)); col = N.mix(N.math('MULTIPLY', soot, .82), col, (.020, .020, .022)); ash = N.math('MULTIPLY', N.ramp(up, .55, .92), N.ramp(N.noise(2.4 * s, 6, .7), .3, .55)); col = N.mix(N.math('MULTIPLY', ash, .7), col, (.20, .198, .195)); col = N.mix(N.math('MULTIPLY', j, .85), col, (.018, .018, .019))
    if crag: col = N.mix(1., col, (.62, .63, .67), 'MULTIPLY')
    r = N.ramp(N.math('ADD', N.math('MULTIPLY', fine, .5), N.math('MULTIPLY', mid, .5)), .3, .7, .66, .94); r = N.math('SUBTRACT', r, N.math('MULTIPLY', N.math('MULTIPLY', soot, N.ramp(mid, .5, .6)), .26)); r = N.math('MAXIMUM', r, N.math('MULTIPLY', ash, .93)); pits = N.ramp(N.voronoi(7. * s)['Distance'], .22, .0); pits = N.math('MULTIPLY', pits, N.ramp(N.noise(1.1 * s, 4), .42, .6)); N.bump(N.math('SUBTRACT', N.math('ADD', N.math('MULTIPLY', fine, 1.3), N.math('MULTIPLY', mid, .7)), N.math('MULTIPLY', pits, .8)), .055 / s, 1.); return N.done(col, r, 0., N.ao(.9 / s), .8)
def do_bits():
    kit.reset(); hs = bits(); M = stone_mat('bits', 3.2); [shift(o, (i * 3, 0, 0)) for i, o in enumerate(hs)]; [o.data.materials.append(M.m) for o in hs]
    l = tagjoin([dec(o, t, o.name + '_l') for o, t in zip(hs, (290, 200, 120))], 'bitsl'); unwrap(l, 60, .006); H = kit.join(hs, 'H'); kit.bake(l, H, [M], W + 'bits', 512, .11, 10); bpy.data.objects.remove(H)
    for i, (k, o) in enumerate(split(l, ['slab', 'debris_a', 'debris_b']).items()): shift(o, (-i * 3, 0, 0)); o.location.x = i * 1.6
    bpy.data.objects.remove(l); kit.preview(W + 'bits.png', (1.4, 0, 0), (2.4, -4, 2.2), 45, (900, 500), 24)
    for o in bpy.data.objects: o.location = (0, 0, 0)
    save('bits')
def do_props():
    kit.reset(); names = ['bigsword', 'spike_a', 'spike_b', 'spike_c', 'slab', 'debris_a', 'debris_b']
    for f in ('sword', 'spikes', 'bits'):
        with bpy.data.libraries.load(W + f + '.blend') as (a, b): b.objects = [n for n in a.objects if n in names]
        for o in b.objects: bpy.context.collection.objects.link(o)
    os.makedirs(OUT, exist_ok=True); export([bpy.data.objects[n] for n in names], OUT + 'props.glb'); repack(OUT + 'props.glb', dict(color=86, normal=84, orm=82))

# ───────── 地面: 高さの絵を直接計算する
GR = 46.; GS = 25.; GZ = 9.
def gw(u, r=GR): return GS * np.sinh(u * math.asinh(r / GS))           # -1..1 → m（中央ほど細かい）
def gi(x, r=GR): return np.arcsinh(np.asarray(x) / GS) / math.asinh(r / GS)
def gworld(n): u = (np.arange(n) + .5) / n * 2 - 1; return gw(u), GZ + gw(-u, GR + GZ)   # 列→x, 行(下から上)→z
def macro(x, z):
    P = np.stack([x, np.zeros_like(x), z], -1).reshape(-1, 3); rr = np.hypot(x, np.where(z > 0, z * .56, z)).ravel(); X = x.ravel(); Z = z.ravel()
    m = ss(rr, 20.5, 40); f = 1 - ss(np.abs(X), 9, 20) * 1.; f = 1 - .97 * f * ss(Z, 8, 18); rid = fb(P, .11, 5, 71, True); lump = fb(P, .22, 4, 72); w = np.stack([fb(P, .5, 4, 74), 0 * X, fb(P, .5, 4, 75)], 1) * .9; a1, a2, i1 = wo(P + w, .20, 76); b1, b2, i2 = wo(P + w * .7, .42, 77); tl = lambda i, k: (np.stack([np.sin(i * 77), 0 * i, np.cos(i * 91)], 1) * P).sum(1) * k % 1.7
    h = m * f * (.35 + .9 * np.maximum(0, rid) + .6 * lump + 1.7 * i1 * ss(a2 - a1, .0, .16) + .75 * i2 * ss(b2 - b1, 0., .14)); h += .030 * fb(P, .17, 3, 70); return h.reshape(x.shape), (m * f).reshape(x.shape)
def ground_maps(n):
    gx, gz = gworld(n); dx = np.gradient(gx); dz = np.gradient(gz); out = {}; X, Z = np.meshgrid(gx, gz); sh = X.shape; mac, m = macro(X, Z); P = np.stack([X, np.zeros_like(X), Z], -1).reshape(-1, 3).astype(np.float32); X = X.ravel(); Z = Z.ravel(); m = m.ravel()
    wx = fb(P, .9, 4, 1); wz = fb(P, .9, 4, 2); x = X + .035 * wx; z = Z + .035 * wz; r = np.hypot(x, z); a = np.arctan2(z, x)
    # 中央は輪に敷いた大板、外は身廊の列
    R = np.array([0, 1.9, 4.1, 6.6, 9.2, 10.1, 12.9, 15.8, 18.6]); k = np.clip(np.searchsorted(R, r, 'right') - 1, 0, len(R) - 1); r0 = R[k]; r1 = np.append(R, 99)[k + 1]; nn = np.array([1, 7, 11, 15, 44, 21, 25, 29, 1])[k]; th = (a / (2 * math.pi) + hsh(k, 3, 1)) * nn; th += .0; c = np.floor(th); fr = th - c; rm = np.maximum(r, .5); jd = np.minimum(np.minimum(fr, 1 - fr) * 2 * math.pi * rm / nn, np.minimum(r - r0, r1 - r)); jd = np.where(k == 0, 1.9 - r, jd); idr = k * 131 + c.astype(int) % np.maximum(nn, 1)
    ch = 2.3; row = np.floor(z / ch); L = 2.6 + 1.3 * hsh(row.astype(int), 0, 6); s = x / L + hsh(row.astype(int), 0, 7); c2 = np.floor(s); f2 = s - c2; fz = z / ch - row; jr = np.minimum(np.minimum(f2, 1 - f2) * L, np.minimum(fz, 1 - fz) * ch); idq = (row * 977 + c2).astype(int) + 50000; ring = r < 18.6; jd = np.where(ring, jd, np.minimum(jr, np.abs(r - 18.6))); ID = np.where(ring, idr, idq)
    h1, h2, h3, h4 = (hsh(ID, 0, q) for q in (11, 12, 13, 14)); f1, ff2, cid = wo(P * (1, 0, 1) + np.stack([wx, 0 * wx, wz], 1) * .16, .62, 40); crk = (ff2 - f1); broken = h3 < .46; piece = np.where(broken, cid, .5); cj = np.where(broken, crk * .8, 9.)
    j = np.minimum(jd, cj + .012 + .0 * jd); chip = fb(P, 2.6, 4, 50); jj = j - .055 * np.maximum(0, chip) - .02 * np.maximum(0, fb(P, 9, 3, 51)); body = ss(jj, .0, .065); fine = fb(P, 5.5, 5, 52); vf = fb(P, 24, 3, 53)
    tx = (h1 - .5) * .05 + (piece - .5) * .055; tz = (h2 - .5) * .05 + ((piece * 7.7) % 1 - .5) * .055; lx = np.sin(X * 1.1 + h1 * 9); lz = np.sin(Z * 1.1 + h2 * 9); out_ = ss(r, 14, 30); slab = .035 + (h4 - .5) * .07 * (1 + out_) + (piece - .5) * .045 + (tx * lx + tz * lz) * (.8 + 1.5 * out_) - .20 * (1 - body) + .007 * fine + .0022 * vf; slab = np.where(h3 > .90, slab - .11, slab)
    band = (k == 4) & ring; q = (r - 9.65) / .45; t = fr - .5; gl = np.minimum(np.abs(np.abs(q) - .74) * .45, np.minimum(np.abs(np.abs(t * 1.3 * 1.3) - .28 * (1 - np.abs(q + .2)) - .06), np.abs(q) * .45 + 9 * (np.abs(t) > .13))); worn = ss(fb(P, .5, 3, 60), .30, -.15); carve = ss(gl, .036, .012) * band * worn * (np.abs(q) < .85); ringc = (ss(np.abs(r - 2.1), .05, .02) + ss(np.abs(r - 6.9), .045, .018) * (np.abs(fr - .5) < .42)) * worn; carve = np.clip(carve + ringc * ring, 0, 1); slab -= .022 * carve
    slab = np.where(m > 0, slab - m * .5 * ss(fb(P, .35, 3, 61), -.3, .4), slab); dn = fb(P, .26, 5, 62); d2 = fb(P, 1.7, 4, 63); peb = wo(P * (1, 0, 1), 7.5, 64); pebm = ss(peb[0], .36, .12) * (peb[2] > .55); peb2 = wo(P * (1, 0, 1), 2.7, 65); p2 = ss(peb2[0] + .10 * fine, .34, .22) * (peb2[2] > .80 - .42 * ss(fb(P, .3, 3, 68), .0, .4)); p3 = wo(P * (1, 0, 1) + np.stack([wx, 0 * wx, wz], 1) * .06, 1.35, 69); p2 = np.maximum(p2, 1.5 * ss(p3[0] + .08 * fine, .25, .17) * (p3[2] > .90)); dirt = -.032 + .135 * dn + .018 * d2 + .006 * fine + .003 * vf + .05 * ss(r, 12, 26) + .024 * pebm + .05 * p2
    rk = m > .02; rid = fb(P, .55, 6, 66, True); f3, f4, rid3 = wo(P + np.stack([wx, 0 * wx, wz], 1) * .35, .45, 67); rock = -.25 + .55 * m + .20 * rid * m + .5 * (rid3 - .5) * m - .22 * ss(f4 - f3, .12, 0) * m + .05 * fine * m
    H = np.maximum(slab, dirt); isd = ss(dirt - slab, -.012, .016); H = np.where(rk, np.maximum(H, rock), H); isr = np.where(rk, ss(rock - np.maximum(slab, dirt), -.02, .03), 0); isd = isd * (1 - isr)
    # 平均を0へ、中央の高低差を制限
    H = H.reshape(sh); H = np.where(np.hypot(*np.meshgrid(gx, gz)) < 23, np.clip(H, -.11, .10), H); cen = np.hypot(*np.meshgrid(gx, gz)) < 20; H -= H[cen].mean(); full = mac + H
    def bl(A, sm): px = np.interp(np.arange(n), np.arange(n), 1 / dx); return ndi.gaussian_filter(A, sm * n / 92. / 1.0, mode='nearest')
    lowf = mac + bl(H, .55); dhx = np.gradient(H - bl(H, .55), axis=1) / dx[None]; dhz = np.gradient(H - bl(H, .55), axis=0) / np.abs(dz)[:, None]; mg = np.hypot(np.gradient(mac, axis=1) / dx[None], np.gradient(mac, axis=0) / dz[:, None]); nrm = np.stack([-dhx, -dhz, np.ones(sh)], -1); nrm /= np.linalg.norm(nrm, axis=-1, keepdims=True)
    ao = np.ones(sh)
    for sm, st in ((.05, 9), (.16, 5), (.5, 2.2), (1.4, .8)): ao *= 1 - np.clip((bl(full, sm) - full) * st, 0, .62)
    v = lambda A: A.reshape(sh)[..., None]; tone = v(hsh(ID, 0, 20)); pt = v(piece); C = np.array([.044, .045, .048]) + tone * .046 + (pt - .5) * .022; bgn = v(fb(P, .12, 4, 80)); md = v(fb(P, .8, 5, 81)); C = C * (1 + .38 * md) * (1 + .3 * v(fine)); C = C * (1 - .45 * v(carve)); e = v(ss(jj, .035, .075) * (1 - ss(jj, .09, .2))) * v(ss(chip, -.1, .4)); C = C + e * .045; C = C + .035 * v(ss(vf, .25, .6))
    D = np.array([.036, .034, .033]) * (1 + .5 * v(d2)) + v(pebm + 1.4 * p2) * .034 + .016 * v(vf) + .012 * v(fine); ash = v(ss(fb(P, .33, 5, 82), .05, .5)); D = D + ash * np.array([.075, .0745, .074]); C = C * (1 - v(isd)) + D * v(isd); RK = (np.array([.038, .039, .042]) + .035 * v(rid3)) * (1 + .5 * v(fine) + .3 * v(rid)); C = C * (1 - v(isr)) + RK * v(isr); dust = v(ss(fb(P, .55, 5, 83), .0, .5)) * .28 * (1 - v(isd)); C = C * (1 - dust) + np.array([.088, .0875, .087]) * dust
    scorch = v(ss(fb(P, .09, 4, 84), .12, .5)); C = C * (1 - .68 * scorch); C = C * (1 - .62 * v(ss(j, .11, .015)) * (1 - v(isr))) * (1 + .22 * v(vf)); C = np.clip(C, .006, .4) * (.30 + .70 * ao[..., None]); wet = ss(fb(P, .16, 4, 85), .02, .25) * ss(H.ravel(), .03, -.02) * (1 - .55 * isd); ro = .74 + .14 * fine + .08 * vf; ro = ro * (1 - isd) + .93 * isd; ro = ro * (1 - .60 * wet); C = C * (1 - .4 * wet.reshape(sh)[..., None]); edge = ss(np.hypot(X, Z - 0), 34, 45).reshape(sh)[..., None]; C = C * (1 - .6 * edge)
    return C, nrm, np.stack([ao, np.clip(ro, .24, .97).reshape(sh), np.zeros(sh)], -1), lowf, full
def srgb(c): return np.where(c < .0031308, c * 12.92, 1.055 * np.maximum(c, 1e-6)**(1 / 2.4) - .055)
def jpg(A, path, n, q): im = Image.fromarray((np.clip(A[::-1], 0, 1) * 255 + .5).astype(np.uint8)); im = im.resize((n, n), Image.LANCZOS) if im.width != n else im; im.save(path, quality=q, subsampling=0 if 'normal' in path else 2); print(path, os.path.getsize(path) // 1024, 'KB')
def img_mat(name, base):
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; b = next(n for n in t.nodes if n.type == 'BSDF_PRINCIPLED'); I = {}
    for k in ('color', 'normal', 'orm'): i = t.nodes.new('ShaderNodeTexImage'); i.image = bpy.data.images.load(f'{base}_{k}.jpg'); i.image.colorspace_settings.name = 'sRGB' if k == 'color' else 'Non-Color'; I[k] = i
    t.links.new(I['color'].outputs[0], b.inputs['Base Color']); nm = t.nodes.new('ShaderNodeNormalMap'); t.links.new(I['normal'].outputs[0], nm.inputs['Color']); t.links.new(nm.outputs[0], b.inputs['Normal']); s = t.nodes.new('ShaderNodeSeparateColor'); t.links.new(I['orm'].outputs[0], s.inputs[0]); t.links.new(s.outputs[1], b.inputs['Roughness']); t.links.new(s.outputs[2], b.inputs['Metallic']); return m
def do_ground():
    n = 1024 if FAST else 3072; C, N, O, low, full = ground_maps(n); s = 1024 if FAST else 2048; b = W + 'ground'; jpg(srgb(C), b + '_color.jpg', s, 86); jpg(N * .5 + .5, b + '_normal.jpg', s, 84); jpg(O, b + '_orm.jpg', s // 2, 86)
    gx, gz = gworld(n); r = np.hypot(*np.meshgrid(gx, gz)); print('中央22m 高さ', full[r < 22].min(), full[r < 22].max(), full[r < 22].mean(), 'メッシュ', low[r < 22].min(), low[r < 22].max()); np.savez_compressed(W + 'ground.npz', low=low[::2, ::2].astype(np.float32), gx=gx[::2], gz=gz[::2])
    kit.reset(); ground_mesh(img_mat('ground_mat', b)); save('ground'); plane_cam('gr')
def ground_mesh(mat, tris=11500):
    from scipy.interpolate import RegularGridInterpolator as RG
    d = np.load(W + 'ground.npz'); I = RG((d['gz'][::-1], d['gx']), d['low'][::-1], bounds_error=False, fill_value=None); n = 330; u = np.linspace(-1, 1, n); x = gw(u) * .999; z = GZ + gw(-u, GR + GZ); X, Z = np.meshgrid(x, z); Y = I(np.stack([Z, X], -1)); V = np.stack([X, Y, Z], -1).reshape(-1, 3); i = np.arange(n - 1)[None] + np.arange(n - 1)[:, None] * n; i = i.ravel(); F = np.concatenate([np.stack([i, i + 1, i + n + 1], 1), np.stack([i, i + n + 1, i + n], 1)])
    c = V[F].mean(1); F = F[np.hypot(c[:, 0], c[:, 2]) < 45.5 + 1.2 * np.sin(np.arctan2(c[:, 2], c[:, 0]) * 9)]; use, inv = np.unique(F, return_inverse=True); V = V[use]; F = inv.reshape(-1, 3); w = np.hypot(V[:, 0], V[:, 2]); V[:, 1] -= 2.5 * ss(w, 42, 47)
    o = mk('ground', V, F); m = o.modifiers.new('d', 'DECIMATE'); m.ratio = tris / len(F); kit.apply_mods(o); me = o.data; co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3); uv = me.uv_layers.new(name='UVMap'); vi = np.empty(len(me.loops), np.int32); me.loops.foreach_get('vertex_index', vi); q = co[vi]; U = gi(q[:, 0]) * .5 + .5; Vv = .5 - gi(-q[:, 1] - GZ, GR + GZ) * .5; uv.data.foreach_set('uv', np.stack([U, Vv], 1).ravel()); me.shade_smooth(); me.materials.append(mat); print('ground tris', len(me.polygons)); return o
def plane_cam(k): kit.preview(W + k + '0.png', kit.T(0, 3, 0), kit.T(3, 2.6, 34), 50, (1200, 675), 24); kit.preview(W + k + '1.png', kit.T(-1, 0, 8), kit.T(-1, 3.2, 20), 50, (1200, 675), 24); kit.preview(W + k + '2.png', kit.T(0, 0, 1), kit.T(0, 75, 22), 62, (900, 900), 24)

# ───────── 近くで見る用の法線タイル（継ぎ目なし）
def do_detail():
    n = 1024; rng = np.random.default_rng(4); f = np.fft.fftfreq(n) * n; K = np.hypot(*np.meshgrid(f, f)) + 1e-6
    def nz(b, lo, hi): F = np.fft.fft2(rng.normal(size=(n, n))) * K**(-b) * (K > lo) * np.exp(-(K / hi)**4); a = np.fft.ifft2(F).real; return a / a.std()
    H = nz(1.5, 3, 400) * .8 + .9 * np.maximum(0, nz(1.1, 10, 200)) ; w1, w2 = nz(1.7, 2, 60), nz(1.7, 2, 60); cr = np.exp(-(nz(1.9, 2, 90) / .035)**2) * (nz(2, 1, 10) > .2); H -= 1.6 * ndi.gaussian_filter(cr, .8, mode='wrap')
    sand = nz(.35, 90, 330) * .32; msk = 1 / (1 + np.exp(-nz(1.8, 1, 14) * 3)); H = H * (1 - .45 * msk) + sand * (.5 + msk); peb = np.zeros((n, n)) # 砂利
    for i in range(2600):
        r = 2.5 + 7.5 * rng.random()**4; cx, cy = rng.uniform(0, n, 2)
        if msk[int(cy), int(cx)] < .5 * rng.random() + .15: continue
        q = int(r * 1.8) + 2; yy, xx = np.mgrid[-q:q + 1, -q:q + 1]; a = rng.uniform(0, 3.14); u = (xx * math.cos(a) + yy * math.sin(a)) / r; v = (yy * math.cos(a) - xx * math.sin(a)) / (r * rng.uniform(.6, .95)); A = rng.uniform(0, 6.28, 6); b = np.clip((1 - np.max([u * np.cos(t) + v * np.sin(t) + rng.uniform(-.1, .25) for t in A + np.arange(6)], 0)) * 1.5, 0, .55) * 1.3 * (1 + .25 * u * rng.uniform(-1, 1) + .25 * v * rng.uniform(-1, 1)) * r * .26; I = (int(cy) + yy) % n, (int(cx) + xx) % n; peb[I] = np.maximum(peb[I], b)
    H = np.maximum(H, peb + H * .25 - .3 * (peb == 0)); gx = (np.roll(H, -1, 1) - np.roll(H, 1, 1)) / 2; gy = (np.roll(H, -1, 0) - np.roll(H, 1, 0)) / 2; N = np.stack([-gx * 1.1, gy * 1.1, np.ones((n, n))], -1); N /= np.linalg.norm(N, axis=-1, keepdims=True); os.makedirs(OUT, exist_ok=True); Image.fromarray(((N * .5 + .5) * 255 + .5).astype(np.uint8)).save(OUT + 'detail_normal.jpg', quality=88, subsampling=0); print('detail KB', os.path.getsize(OUT + 'detail_normal.jpg') // 1024)

# ───────── 聖堂跡
def mason(a, y, ch, L, sd):
    "石積み。目地までの距離・石の番号・石の中心"
    row = np.floor(y / ch).astype(int); o = hsh(row, 0, sd) * L; q = (a + o) / L; c = np.floor(q); f = q - c; fy = y / ch - row; e = np.minimum(np.minimum(f, 1 - f) * L, np.minimum(fy, 1 - fy) * ch); i = row * 733 + c.astype(int) + 9000; return e, i, (c + .5) * L - o, (row + .5) * ch
def arch(x, y, a, ys, R): c = R - a; up = np.maximum(np.hypot(x - c, y - ys), np.hypot(x + c, y - ys)) - R; return np.where(y > ys, up, np.abs(x) - a)
def rough(P, sd): return .035 * fb(P, 1.1, 4, sd) + .020 * fb(P, 4.5, 4, sd + 1)
def snap(P, d, top, sd, amp=1.):
    "石の途中で割れた口。段々の積み木に見えないように"
    g = wo(P, .75, sd)[2]; h = wo(P, 1.9, sd + 1)[2]; return np.maximum(d, (P[:, 1] - top - amp * ((g - .5) * 1.5 + (h - .5) * .55 + .5 * fb(P, .5, 3, sd))) * .6)
def bite(P, d, L):
    "角ばった大きな欠け L: (中心, 大きさ)"
    w = np.stack([fb(P, .8, 3, 91), fb(P, .8, 3, 92), fb(P, .8, 3, 93)], 1) * .4; hit = np.zeros(len(P)); fc = (wo(P, 1.5, 95)[2] - .5) * .34 + (wo(P, 3.6, 96)[2] - .5) * .14
    for n, (c, r) in enumerate(L): R = rot(n * 1.7, n * 2.3, n * .9); q = np.abs((P + w - np.asarray(c)) @ R) / np.asarray([1, 1.35, .8]); e = r + fc - np.maximum(q.max(1), q.sum(1) * .62); hit = np.where(e > d, 1, hit); d = np.maximum(d, e)
    return d, hit
def cracks(P, sd, th=.035): f = np.abs(fb(P * (1, .35, 1), .33, 4, sd)); return ss(f, th, .004) * ss(fb(P, .22, 2, sd + 3), -.05, .15)
def seal(P, d, e, ids, removed, hit, sd):
    "共通の仕上げ: 目地・石ごとの出入り・崩れ・ひび"
    lone = ss(e, .075, .012); d = d + .055 * lone + (hsh(ids, 0, sd) - .5) * .075 + rough(P, sd); cr = cracks(P, sd + 5); d = d + .11 * cr; d = np.where(removed, np.maximum(d, np.minimum(e, .4) + .004), d); return d, dict(joint=np.maximum(lone * .9, cr), tone=hsh(ids, 1, sd), frac=np.maximum(hit, 0))
def rwall(P):
    x, y, z = P.T; az = np.abs(z); a = arch(x, y, 2.7, 13., 6.6); op = np.maximum(a, 4.6 - y); prof = np.interp(x, [-7, -4.6, -2.4, -.4, 1.2, 2.7, 3.6, 5, 6.8], [25.6, 26.3, 23.4, 20.6, 18.9, 15.6, 14.4, 10.6, 8.8]); e, i, bx, by = mason(x, y, .92, 1.75, 21); pb = np.interp(bx, [-7, -4.6, -2.4, -.4, 1.2, 2.7, 3.6, 5, 6.8], [25.6, 26.3, 23.4, 20.6, 18.9, 15.6, 14.4, 10.6, 8.8]); h = hsh(i, 0, 22); rem = by > pb + (h - .55) * 2.4
    face = (hsh(i, 0, 23) > .86 + .10 * ss(pb - by, 0, 9)); xe = 6.5 + .35 * (hsh(np.floor(y / .92).astype(int), 5, 2) - .5); d = np.maximum(az - .82 - .28 * ss(y, 1.5, 1.2), np.abs(x) - xe); d = np.where(face & (op > .9), np.maximum(d, np.minimum(e, az - .42)), d)
    d = np.maximum(d, -(op - np.where(az < .22, 0, np.where(az < .52, .32, .68)))) # 段になった窓のくり
    d = np.minimum(d, np.maximum(np.hypot(op - .52, az - .56) - .13, 4.7 - y)); d = np.minimum(d, np.maximum(np.hypot(op - .22, az - .30) - .10, 4.7 - y))
    d = np.minimum(d, np.maximum(np.maximum(az - 1.06 + .16 * ss(np.abs(y - 4.35), .05, .24), np.abs(y - 4.35) - .24), np.abs(x) - xe)); hood = np.maximum(np.maximum(np.abs(op - .98) - .13, az - 1.02), 13 - y); d = np.minimum(d, hood)
    for sx in (-5.35, 5.35): # 表は束ね柱と天井の付け根、裏は控え壁
        xx = x - sx; sh = np.minimum.reduce([np.hypot(xx - o, z - 1.02 - q) - r for o, q, r in ((0, .20, .30), (-.42, 0, .22), (.42, 0, .22))]); up = np.maximum(0, y - 14.8); sp = np.minimum.reduce([np.hypot(xx - k * up**1.7 * .10, z - 1.15 - .16 * up**1.6) - .40 + .02 * up for k in (-1, 0, 1)]); sp = np.where(y > 17.4 + .9 * np.sin(x * 5 + sx), 9, sp); sh = np.where(y < 14.8, sh, sp); cap = np.maximum(np.hypot(xx, z - 1.05) - .55 - .42 * ss(y, 13.5, 14.7) - .10 * fb(P, 2.6, 3, 8), np.abs(y - 14.15) - .68); base = np.maximum(np.hypot(xx, z - 1.05) - .62 - .25 * ss(y, 1.5, .4), y - 1.7); sh = np.minimum(np.minimum(sh, cap), base); d = np.minimum(d, sh)
        t = np.interp(y, [0, 6.9, 7.6, 12.8, 13.8, 18.5, 21], [2.9, 2.7, 2.1, 1.9, 1.3, 1.05, .1]); bt = np.maximum(np.maximum(np.abs(xx) - .85, -z - .8 - t), z); d = np.minimum(d, bt)
    s1 = np.minimum(arch(x - 1.38, y, 1.26, 12.6, 2.6), arch(x + 1.38, y, 1.26, 12.6, 2.6)); s1 = np.where(y > 12, np.abs(s1) - .17, 9); oc = np.hypot(x, y - 16.1); o1 = np.abs(oc - 1.02) - .17; an = np.arctan2(y - 16.1, x); o2 = np.maximum(np.abs(oc - .55 - .28 * np.abs(np.cos(an * 2))) - .12, oc - 1.05); mu = np.maximum(np.minimum(np.abs(x) - .17, np.abs(np.abs(x) - 1.38) - .10), y - 13); br = (fb(P * (1, 1, 0), .30, 3, 13) + (x * .17 - .42)) ; br = np.where(y < 9, np.where(x > .6, y - 7.2 - 2.4 * np.sin(x * 2.1 + 1), -1), br); tr = np.maximum.reduce([np.minimum.reduce([s1, o1, o2, mu]), np.abs(z) - .22, op - .3, np.where((y > 9) & (br > 0), .1, -1), np.where((y <= 9) & (br > 0), .1, -1)]); d = np.minimum(d, tr)
    d = snap(P, d, prof + .45, 25); d, hit = bite(P, d, [((6.6, 7.4, .6), 1.3), ((-6.7, 17.5, .8), 1.1), ((-2.9, 9.3, .9), .75), ((3.1, 3.4, .9), .8), ((-5.4, 24.5, -.6), 1.), ((5.3, 12.4, 1.2), .9), ((-6.5, 5.5, -3), 1.1), ((1.3, 18.6, .8), .8), ((6.3, .8, 1.2), .9)]); d, A = seal(P, d, e, i, rem, hit, 24); return d, A
def rarch(P):
    x, y, z = P.T; az = np.abs(z); ys = 11.; a = arch(x - 9.4, y, 7.6, ys, 12.4); c = 9.4 + 4.8; ang = np.arctan2(y - ys, c - x); onr = (a > -.05) & (a < 1.55) & (y > ys) & (x < 9.4); e, i, bx, by = mason(x + z * .0, y, .95, 1.7, 31); K = [-3, -1.6, 0, 2, 4, 6.5, 9]; Q = [21.8, 24.6, 26.6, 24.9, 23.6, 22.6, 21.8]; rem = by > np.interp(bx, K, Q) + (hsh(i, 0, 32) - .55) * 2.
    va = ang * 13.2 / 1.25; vk = np.floor(va); vf = va - vk; e2 = np.minimum(np.minimum(vf, 1 - vf) * 1.25, np.minimum(np.abs(a - 1.55), np.abs(a - .78) + .02)); i2 = (vk * 7 + (a > .78)).astype(int) + 777; e = np.where(onr, e2, e); i = np.where(onr, i2, i); rem = np.where(onr, x > 8.7 + (hsh((vk * 3 + (a > .78)).astype(int), 0, 5) - .5) * 1.3, rem | (x > 6.9))
    wall = np.maximum.reduce([az - .68, -a, -1.9 - x + .5 * np.sin(y * .5), (y - 27)]); ring = np.maximum.reduce([np.where(a < .78, az - .98, az - 1.12), -a, a - 1.55, ys - .3 - y]); d = np.minimum(wall, np.where(y > ys - .3, ring, 9)); d = np.minimum(d, np.maximum(np.hypot(a - .06, az - .80) - .16, ys - y)); d = np.minimum(d, np.maximum.reduce([np.abs(a - 1.68) - .15, az - 1.28, ys + .4 - y]))
    pier = np.maximum(np.abs(x - .2) - 1.55, az - 1.35); 
    for ox, oz, r in ((1.75, 0, .42), (1.45, 1.05, .30), (1.45, -1.05, .30), (.2, 1.5, .42), (.2, -1.5, .42), (-1.1, 1.15, .3), (-1.1, -1.15, .3)): pier = np.minimum(pier, np.hypot(x - ox, z - oz) - r)
    fl = .55 * ss(y, 9.6, 10.9); cap = np.maximum.reduce([np.abs(x - .25) - 1.95 - fl, az - 1.65 - fl, np.abs(y - 10.4) - .75, (np.abs(x - .25) + az - 3.1 - fl * 1.6) * .7]) + .10 * fb(P, 2.4, 3, 9) * ss(y, 11.1, 10.7); bs = np.maximum.reduce([np.abs(x - .25) - 2.05 - .3 * ss(y, 1.3, 1.), az - 1.85 - .3 * ss(y, 1.3, 1.), y - 1.9 + .25 * ss(np.abs(x - .25) + az, 2.6, 3.4), (np.abs(x - .25) + az - 3.3) * .7]); pier = np.where(y < 11, pier, 9); up = np.maximum(0, y - 11); rib = np.minimum(np.hypot(x - .2 - .10 * up**1.6, az - 1.5 - .13 * up**1.6) - .42, np.hypot(x - .2 + .12 * up**1.6, az - 1.4 - .10 * up**1.6) - .42); rib = np.where((y > 10.9) & (y < 14.6 + 1.3 * np.sign(z)), rib, 9); sup = np.where((y > 10.8) & (y < 24), np.maximum(np.abs(x - .1) - .55, az - 1.0), 9); d = np.minimum.reduce([d, pier, cap, bs, rib, sup])
    d = snap(P, d, np.interp(x, K, Q) + .4, 35); g = wo(P, .8, 36)[2]; d = np.maximum(d, (x - 8.6 - 1.5 * (g - .5) - .5 * fb(P, .7, 3, 37)) * .6); d, hit = bite(P, d, [((8.6, 21.6, 1), 1.), ((-1.9, 6.6, 1.2), 1.1), ((1.9, 2.8, 1.5), .9), ((-1.9, 19, .6), 1.2), ((3.6, 18.2, -1), .8), ((0, 26.4, .5), 1.1), ((-1.8, .8, -1.6), 1.)]); d, A = seal(P, d, e, i, rem, hit, 34); return d, A
def rpier(P):
    x, y, z = P.T; r = np.hypot(x, z); a = np.arctan2(z, x); core = r - 1.35; sh = 9 * np.ones(len(P))
    for k in range(8): t = k * math.pi / 4 + .39; sh = np.minimum(sh, np.hypot(x - 1.42 * math.cos(t), z - 1.42 * math.sin(t)) - (.40 if k % 2 else .28))
    oc = np.maximum.reduce([np.abs(x), np.abs(z), (np.abs(x) + np.abs(z)) * .7071]); d = np.minimum(core, sh)
    for yy in (7.6,): d = np.minimum(d, np.maximum(r - 1.98 + .5 * np.abs(y - yy), np.abs(y - yy) - .22))
    base = np.minimum(np.maximum(oc - 2.35 + .12 * ss(y, .9, 1.1), y - 1.15), np.maximum(oc - 2.08 + .9 * np.maximum(0, y - 1.5), y - 2.1)); cap = np.maximum(r - 1.65 - .95 * ss(y, 13.1, 14.9)**1.3 - .20 * fb(P, 2.0, 3, 7) * (y < 14.7) - .1 * np.sin(a * 8) * ss(y, 13, 14) * (y < 14.7), np.abs(y - 14.1) - 1.05); up = np.maximum(0, y - 15); d = np.where(y < 15, d, 9); d = np.minimum(d, np.minimum(base, cap)); d = np.minimum(d, np.where((y > 14.9), r - 1.05, 9))
    for k, H in zip(range(6), (18.6, 16.8, 19.4, 17.6, 16.2, 18.9)): t = k * math.pi / 3 + .5; q = 1.35 + .085 * up**1.75; d = np.minimum(d, np.where((y > 14.8) & (y < H), np.hypot(x - q * math.cos(t), z - q * math.sin(t)) - .50 + .03 * up, 9))
    e, i, bx, by = mason(a * 1.5, y, 1.05, 2.36, 41); rem = by > 19.6 + x * 1.7 + z * .8 + (hsh(i, 0, 4) - .5) * 1.8; rem &= r < 1.9; d = snap(P, d, 20.4 + x * 1.7 + z * .8, 45); d, hit = bite(P, d, [((1.6, 10.3, .9), .95), ((-1.7, 4.6, .6), 1.), ((.9, 15.2, 2.2), .9), ((-2, 14, -1.4), 1.), ((1.9, 1, 1.8), .8), ((.2, 21, 0), 1.2)]); return seal(P, d, e, i, rem, hit, 44)
def rcol(P):
    x, y, z = P.T; k = np.floor(y / 1.62).astype(int); x = x - .10 * (hsh(k, 0, 3) - .5) * (k > 0); z = z - .10 * (hsh(k, 1, 3) - .5) * (k > 0); r = np.hypot(x, z); a = np.arctan2(z, x) + hsh(k, 2, 3) * .1; fl = np.abs(np.sin(a * 9)); d = r - 1.06 + .012 * y + .085 * (1 - (1 - fl)**2) * (y > 1.1); d = np.where(y < 1.1, np.minimum(np.maximum(r - 1.40 + .14 * np.sin(np.clip(y * 6.5, 0, 7)), y - 1.08), np.maximum(np.maximum(np.abs(x), np.abs(z)) - 1.5, y - .42)), d); fy = y / 1.62 - k; e = np.minimum(fy, 1 - fy) * 1.62
    d = np.maximum(d, (y - 10.2 - x * 1.1 - z * .5 + .8 * (wo(P, .9, 6)[2] - .5)) * .7); d, hit = bite(P, d, [((1.1, 6.4, .5), .65), ((-1.1, 3.1, -.5), .7), ((.2, 9.6, 1.1), .7), ((-1.4, .5, 1.3), .6)]); return seal(P, d, e, k, np.zeros(len(P), bool), hit, 54)
def rpile(sd, R, hgt, n):
    rng = np.random.default_rng(sd); B = []
    for i in range(n): a = rng.uniform(0, 6.28); q = R * rng.random()**.62; s = (.22 + .62 * rng.random()**2.2) * R / 3.6; h = hgt * (1 - (q / R)**1.3); B.append(((math.cos(a) * q * 1.25, h - .1 * s, math.sin(a) * q * .8), (s * rng.uniform(.8, 1.5), s * rng.uniform(.45, .8), s * rng.uniform(.7, 1.)), rot(*rng.uniform(-.9, .9, 3)) if q > .3 * R else rot(rng.uniform(-.4, .4), rng.uniform(0, 3), rng.uniform(-.4, .4)), rng.random() < .16))
    def f(P):
        g = wo(P, 1.05, sd)[2]; W = np.stack([g - .5, (g * 5.1 % 1) - .5, (g * 9.7 % 1) - .5], 1) * .15; Q = P + W; q = np.hypot(P[:, 0] / 1.25, P[:, 2] / .8); d = (P[:, 1] - hgt * (1 - np.clip(q / R, 0, 2)**1.3) + .32 - .20 * fb(P, .9, 4, sd)) * .7; tone = np.full(len(P), .35); fr = np.zeros(len(P)); D2 = d.copy()
        for i, (c, h, M, cyl) in enumerate(B):
            m = np.abs(P - c).max(1) < max(h) * 1.9 + .3; o = np.full(len(P), 9.)
            if cyl: q_ = (Q[m] - c) @ M; r = np.hypot(q_[:, 0], q_[:, 1]); o[m] = np.maximum(r - .85 * R / 3.6 + .05 * np.abs(np.sin(np.arctan2(q_[:, 1], q_[:, 0]) * 9)), np.abs(q_[:, 2]) - .55 * R / 3.6)
            else: o[m] = box(Q[m], c, h, M, .02)
            w = o < d; tone = np.where(w, hsh(i, 0, sd), tone); D2 = np.where(w, d, np.minimum(D2, o)); d = np.minimum(d, o)
        return d + .035 * fb(P, 2.4, 4, sd) + .014 * fb(P, 8, 3, sd), dict(joint=ss(D2 - d, .10, 0) * .7, tone=tone, frac=fr + .4)
    return f
def rblock(sd, h, mould):
    def f(P):
        g = wo(P, 1.0, sd)[2]; q = P + np.stack([g - .5, (g * 5.1 % 1) - .5, (g * 9.7 % 1) - .5], 1) * .14; d = box(q, (0, 0, 0), h, None, .03); rng = np.random.default_rng(sd)
        if mould: r = np.hypot(q[:, 0], q[:, 1]); d = np.maximum(r - 1.0 + .08 * (1 - (1 - np.abs(np.sin(np.arctan2(q[:, 1], q[:, 0]) * 9)))**2), np.abs(q[:, 2]) - h[2])
        for i in range(4): n = rng.normal(size=3); n /= np.linalg.norm(n); d = np.maximum(d, q @ n - np.abs(n) @ np.array(h) * rng.uniform(.66, .82))
        return d + .03 * fb(P, 2.2, 4, sd) + .016 * fb(P, 8, 3, sd), dict(joint=cracks(P, sd), tone=np.full(len(P), hsh(sd)), frac=np.full(len(P), .3))
    return f
def crag(sd):
    "切り立った峰: 斜めの面で切った尖塔の重なり＋稜線"
    rng = np.random.default_rng(sd); n = (360, 230); x = np.linspace(-23, 23, n[0]); z = np.linspace(-14, 14, n[1]); X, Z = np.meshgrid(x, z, indexing='ij'); P = np.stack([X, 0 * X, Z], -1).reshape(-1, 3); wx = fb(P, .07, 5, sd) * 6; wz = fb(P, .07, 5, sd + 1) * 6; X_ = X.ravel() + wx; Z_ = Z.ravel() + wz; H = np.full(len(P), -9.)
    for i in range(17):
        cx = rng.normal(0, 9.5); cz = rng.normal(0, 3.4); h = (38 if i == 0 else rng.uniform(10, 31) * (1 - .3 * abs(cx) / 23)); cx = cx * .3 if i == 0 else cx; s = np.zeros(len(P)); a0 = rng.uniform(0, 6)
        for k in range(5): a = a0 + k * 1.257 + rng.uniform(-.4, .4); s = np.maximum(s, ((X_ - cx) * math.cos(a) + (Z_ - cz) * math.sin(a)) * rng.uniform(1.7, 5.6))
        H = np.maximum(H, h - s * (1 + .22 * np.sin(s * .55 + i)))
    rid = fb(P, .16, 6, sd + 5, True); g1 = wo(P + np.stack([wx, 0 * wx, wz], 1) * .5, .22, sd + 8); g2 = wo(P + np.stack([wx, 0 * wx, wz], 1) * .3, .55, sd + 9); H = H + rid * 4.2 + 2.0 * fb(P, .5, 5, sd + 6, True) + (g1[2] - .5) * 5 + (g2[2] - .5) * 2.6; ed = np.minimum(23 - np.abs(X.ravel()), (14 - np.abs(Z.ravel())) * 1.2); H = np.minimum(H, (ed + 2.2 * fb(P, .16, 4, sd + 12)) * 3.2 - 6); st = 2.6; H = H * .8 + .2 * (np.floor(H / st) + ss(H / st % 1, .3, .7)) * st; V = np.stack([X.ravel(), np.maximum(H, -6), Z.ravel()], 1); i = (np.arange(n[0] - 1)[:, None] * n[1] + np.arange(n[1] - 1)[None]).ravel(); F = np.concatenate([np.stack([i, i + 1, i + n[1] + 1], 1), np.stack([i, i + n[1] + 1, i + n[1]], 1)]); keep = V[F, 1].max(1) > -5; F = F[keep]; u, inv = np.unique(F, return_inverse=True); return mk('crag%d' % sd, V[u] * .125, inv.reshape(-1, 3), dict(joint=ss(rid[u], .1, -.5) * .6, tone=.3 + .3 * fb(P[u], .1, 3, 5), frac=.2 + 0 * u))
MOD = [ # 名前, 関数, 範囲, 刻み, 三角形
    ('wall', lambda: rwall, (-7.6, -1, -4.6), (7.6, 27.6, 3.9), .07, 3500), ('arch', lambda: rarch, (-3.2, -1, -3.6), (10.6, 28, 3.6), .07, 2900), ('pier', lambda: rpier, (-3.9, -1, -3.9), (3.9, 23, 3.9), .055, 1900), ('col', lambda: rcol, (-1.9, -1, -1.9), (1.9, 12, 1.9), .042, 800),
    ('pile', lambda: rpile(3, 3.6, 1.9, 60), (-6, -.6, -4.2), (6, 3.6, 4.2), .05, 1300), ('drum', lambda: rblock(4, (1.05, 1.05, .8), True), (-1.4,) * 3, (1.4,) * 3, .035, 150), ('blok', lambda: rblock(9, (.95, .5, .6), False), (-1.3,) * 3, (1.3,) * 3, .035, 110)]
MX = [0, 18, 32, 41, 52, 62, 67]
def do_mod(*names):
    "部品をひとつずつ彫って .npz に置く"
    kit.reset()
    for n, f, lo, hi, h, t in MOD:
        if names and n not in names: continue
        o = solid(n, f(), lo, hi, h * (1.7 if FAST else 1), .10, soft=.6); m = o.data; m.materials.append(stone_mat('st').m)
        kit.preview(W + f'mod_{n}.png', kit.T((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, 0), kit.T((hi[1] - lo[1]) * .55, (hi[1] - lo[1]) * .35, (hi[1] - lo[1]) * 1.5 + 2), 46, (700, 900), 12); bpy.data.libraries.write(W + f'mod_{n}.blend', {o}); bpy.data.objects.remove(o)
# 置き方: 部品, x, y, z, 向き(度), 大きさ(x,y,z), 傾き(x,z 度)
LAY = [('wall', -17, -.4, -36, 10, (1, 1, 1), (0, 0)), ('wall', -33, -1.2, -24, 48, (1, .86, 1), (0, 0)), ('wall', 32, -.8, -31, -30, (-1, .94, 1), (0, 0)),
    ('arch', 14.2, -.4, -29, 8, (-1.02, 1.0, 1.02), (0, 0)), ('arch', -25.5, -.8, -12, 80, (1, .82, 1), (0, 0)),
    ('pier', -17.8, -.3, -20, 30, (1, 1, 1), (0, 0)), ('pier', 23, -.3, -17, 160, (1, .84, 1), (1.5, -2)), ('pier', 9.5, -.6, -42, 80, (1, .74, 1), (0, 0)),
    ('col', 20.5, -.2, -5.5, 0, (1.1, 1.05, 1.1), (0, 2)), ('col', -20.5, -.2, -4, 120, (1.1, .66, 1.1), (0, 0)), ('col', -11.5, .85, -27, 60, (1.05, 1.0, 1.05), (0, 87)), ('col', 24.5, .95, 7.5, 115, (1.1, 1.0, 1.1), (4, 86)),
    ('pile', -18.5, -.35, -28, 20, (1.5, 1.35, 1.3), (0, 0)), ('pile', 17, -.35, -25, 200, (1.4, 1.2, 1.3), (0, 0)), ('pile', 27, -.3, -12, 100, (1.2, 1.1, 1.2), (0, 0)), ('pile', -26, -.3, -5, 280, (1.1, 1.0, 1.2), (0, 0)), ('pile', -6, -.4, -38, 150, (1.5, 1.0, 1.2), (0, 0)), ('pile', -27, -.2, 9, 60, (.9, .8, .9), (0, 0))]
def layout():
    rng = np.random.default_rng(12); L = list(LAY); spots = [(-17, -13), (17, -21), (22, -1), (-21, 0), (-13, -24), (12, -26), (25, 4), (-24, 6), (4, -36), (-28, -16), (28, -20), (19, 12), (-19, 11)]
    for i in range(44):
        c = spots[i % len(spots)]; x, z = c[0] + rng.normal(0, 2.6), c[1] + rng.normal(0, 2.2); k = 'drum' if rng.random() < .22 else 'blok'
        if abs(x) < 14.5 and z > -13: x = math.copysign(rng.uniform(14.8, 18), x)
        s = rng.uniform(.95, 1.25) if k == 'drum' else .35 + 1.0 * rng.random()**1.8; L.append((k, x, .20 * s if k == 'blok' else .5 * s, z, rng.uniform(0, 360), (s * rng.uniform(.8, 1.3), s, s), (rng.normal(0, 34), rng.normal(0, 34))))
    return L
CR = [(1, -62, -10, -72, 10, 1.15), (2, -92, -8, -62, 60, 1.05), (1, -34, -9, -92, 200, 1.12), (2, 34, -8, -88, 20, 1.22), (1, 62, -10, -74, 120, 1.05), (2, 94, -8, -64, 250, 1.1), (2, -8, -17, -106, 160, 1.0), (1, 12, -20, -98, 40, .85), (2, -50, -14, -104, 300, 1.3)]
def do_ruins():
    kit.reset(); M = stone_mat('ruin'); lows = []; hs = []; names = [m[0] for m in MOD]
    for (n, *_, t), x in zip(MOD, MX):
        with bpy.data.libraries.load(W + f'mod_{n}.blend') as (a, b): b.objects = [n]
        o = b.objects[0]; bpy.context.collection.objects.link(o); shift(o, (x, 0, 0)); o.data.materials.clear(); o.data.materials.append(M.m); hs.append(o)
    for i in (1, 2): o = crag(i); shift(o, (74 + i * 8, 0, 0)); o.data.materials.append(M.m); hs.append(o); names.append(f'crag{i}')
    for o, t in zip(hs, [m[5] for m in MOD] + [880, 880]): lows.append(dec(o, t, o.name + '_l')); print(o.name, len(o.data.polygons), flush=True)
    l = tagjoin(lows, 'ruinl'); unwrap(l, 62, .0015); H = kit.join(hs, 'H'); kit.bake(l, H, [M], W + 'ruins', 1024 if FAST else 2048, .16, 6); bpy.data.objects.remove(H); split(l, names); bpy.data.objects.remove(l); save('ruins')
def do_stage():
    from mathutils import Matrix, Euler
    kit.reset(); names = [m[0] for m in MOD] + ['crag1', 'crag2']; X0 = dict(zip(names, MX + [82, 90]))
    with bpy.data.libraries.load(W + 'ruins.blend') as (a, b): b.objects = [n for n in a.objects if n in names]
    for o in b.objects: bpy.context.collection.objects.link(o); shift(o, (-X0[o.name], 0, 0))
    g = np.load(W + 'ground.npz'); from scipy.interpolate import RegularGridInterpolator as RG; Y = RG((g['gz'][::-1], g['gx']), g['low'][::-1], bounds_error=False, fill_value=0.)
    def put(n, x, y, z, yaw, s, tilt=(0, 0)):
        o = dup(bpy.data.objects[n], n + '_i'); sx, sy, sz = s; m = Matrix.Translation(kit.T(x, y, z)) @ Euler((0, 0, math.radians(yaw))).to_matrix().to_4x4() @ Euler((math.radians(tilt[0]), math.radians(tilt[1]), 0)).to_matrix().to_4x4() @ Matrix.Diagonal((sx, sz, sy, 1)); o.data.transform(m)
        if sx < 0: o.data.flip_normals()
        return o
    R = [put(n, x, y + (min(1.6, float(Y((np.clip(z, -45, 45), np.clip(x, -45, 45))))) if n in ('blok', 'drum', 'pile') else 0), z, yw, s, t) for n, x, y, z, yw, s, t in layout()]; ru = kit.join(R, 'ruins'); C = [put(f'crag{k}', x, y, z, yw, (8 * s,) * 3) for k, x, y, z, yw, s in CR]; cr = kit.join(C, 'crags')
    for n in names: bpy.data.objects.remove(bpy.data.objects[n])
    m = ru.data.materials[0]; cr.data.materials.clear(); cr.data.materials.append(m)
    for n in m.node_tree.nodes:
        if n.type == 'TEX_IMAGE' and n.image.name.endswith('_orm'): n.image.scale(1024, 1024)
    gr = ground_mesh(img_mat('ground_mat', W + 'ground')); export([gr, ru, cr], OUT + 'stage.glb', 92); repack(OUT + 'stage.glb', dict(color=74, normal=66, orm=70)); print({o.name: len(o.data.polygons) for o in (gr, ru, cr)})
def do_look(tag='look', *cams):
    "GLB を読み直して実際の構図で確認（竜の大きさの目安つき）"
    kit.reset(); bpy.ops.import_scene.gltf(filepath=OUT + 'stage.glb'); info()
    for f, k in (('props.glb', 1),):
        if '--props' in sys.argv:
            bpy.ops.import_scene.gltf(filepath=OUT + f); at = dict(bigsword=(4, 1.6, 12), spike_a=(-7, 0, 6), spike_b=(6.5, 0, 9), spike_c=(-3.5, 0, 12), slab=(1.5, .3, 14), debris_a=(3, .15, 17), debris_b=(-1, .1, 18))
            for n, p in at.items(): bpy.data.objects[n].location = kit.T(*p)
    fog(.0105); C = {'a': ((0, 7.5, 0), (3, 2.4, 35), 52), 'b': ((-4, 5, 0), (5, 1.4, 31), 60), 'c': ((-14, 9, -20), (6, 2, 14), 60), 'd': ((16, 9, -20), (-6, 2, 14), 60), 't': ((0, 0, -8), (0, 95, 10), 62), 'f': ((-2, .5, 14), (0, 2.2, 21), 50), 'e': ((-1, 1.8, 8), (1, 1.6, 21), 46)}
    for k in (cams or 'ab'): t, c, f = C[k]; kit.preview(W + f'{tag}_{k}.png', kit.T(*t), kit.T(*c), f, (1100, 640) if k != 't' else (900, 900), 16)
def info():
    for o in bpy.data.objects:
        if o.type == 'MESH': c = np.array([o.matrix_world @ v.co for v in o.data.vertices]); lo, hi = c.min(0), c.max(0); print(o.name, 'tris', len(o.data.polygons), 'three x', (lo[0].round(2), hi[0].round(2)), 'y', (lo[2].round(2), hi[2].round(2)), 'z', ((-hi[1]).round(2), (-lo[1]).round(2)), [i.size[:] for i in {n.image for m in o.data.materials for n in m.node_tree.nodes if n.type == 'TEX_IMAGE'}])

if __name__ == '__main__':
    k = sys.argv[1]; t = time.time()
    a = [x for x in sys.argv[2:] if not x.startswith('--')]; globals()['do_' + k](*a); print('done', k, f'{time.time() - t:.0f}s')
