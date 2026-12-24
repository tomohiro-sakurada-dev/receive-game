"""造形の共通道具（Blender を Python から使う）。
流れ: 部品を作る → join_remesh でひとつの塊にして彫る → 低ポリにして UV → 高精細の凹凸・陰影・色を焼き付け → GLB に書き出す
単位はメートル。Blender 内は Z が上。書き出すと three.js の Y が上になる（blender(x,y,z) → three(x,z,-y)）。
three.js の座標で考えたいときは T(x,y,z) を通す。"""
import bpy, math, os
import numpy as np
from mathutils import Vector, noise

def T(x, y, z):
    "three.js 座標 → Blender 座標"
    return (x, -z, y)

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'; s.cycles.samples = 16; s.cycles.use_denoising = False
    s.render.threads_mode = 'AUTO'
    return s

def obj(name, verts, faces, smooth=True):
    m = bpy.data.meshes.new(name); m.from_pydata([tuple(v) for v in verts], [], [tuple(int(i) for i in f) for f in faces]); m.validate(); m.update()
    o = bpy.data.objects.new(name, m); bpy.context.collection.objects.link(o)
    if smooth: m.shade_smooth()
    return o

def active(o, others=()):
    bpy.ops.object.select_all(action='DESELECT')
    for x in others: x.select_set(True)
    o.select_set(True); bpy.context.view_layer.objects.active = o
    return o

def curve(P, n):
    "制御点を通るなめらかな線（Catmull-Rom）。P: (k,3) か (k,)"
    P = np.asarray(P, float); one = P.ndim == 1
    if one: P = P[:, None]
    k = len(P) - 1; t = np.linspace(0, k, n); i = np.minimum(t.astype(int), k - 1); f = (t - i)[:, None]
    g = lambda j: P[np.clip(j, 0, k)]
    a, b, c, d = g(i - 1), g(i), g(i + 1), g(i + 2)
    r = .5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f**2 + (3 * b - a - 3 * c + d) * f**3)
    return r[:, 0] if one else r

def tube(name, P, R, rings=40, seg=24, side=(1, 0, 0), wide=1., top=1., bottom=1., fn=None):
    """骨の線 P に太さ R の筒を張る（両端は閉じる）。fn(t, angle)->倍率 で筋肉やひだを足せる。side は横方向の基準。"""
    C = curve(P, rings); r = np.maximum(1e-4, curve(R, rings)); D = np.gradient(C, axis=0); D /= np.linalg.norm(D, axis=1)[:, None] + 1e-9
    S = np.asarray(side, float); V = []; F = []
    for i in range(rings):
        S = S - D[i] * S.dot(D[i]); S /= np.linalg.norm(S) + 1e-9; U = np.cross(D[i], S)
        for j in range(seg):
            a = 2 * math.pi * j / seg; c, s = math.cos(a), math.sin(a); k = r[i] * (fn(i / (rings - 1), a) if fn else 1)
            V.append(C[i] + S * c * k * wide + U * s * k * (top if s > 0 else bottom))
    for i in range(rings - 1):
        for j in range(seg):
            a, b = i * seg + j, i * seg + (j + 1) % seg; F.append((a, b, b + seg, a + seg))
    V += [C[0], C[-1]]; n = rings * seg
    for j in range(seg): F.append((n, (j + 1) % seg, j)); F.append((n + 1, n - seg + j, n - seg + (j + 1) % seg))
    return obj(name, V, F)

def ball(name, c, r, seg=24):
    "楕円体。r は (x,y,z) の半径"
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=seg // 2, location=c); o = bpy.context.object; o.name = name; o.scale = r if hasattr(r, '__len__') else (r, r, r); bpy.ops.object.transform_apply(location=False); return o

def join(objs, name):
    active(objs[0], objs); bpy.ops.object.join(); o = bpy.context.object; o.name = name; bpy.ops.object.transform_apply(); return o

def apply_mods(o):
    active(o)
    for m in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
    return o

def join_remesh(objs, name, voxel=.04, smooth=6):
    "重なった部品を溶かして、ひとつの連続した塊にする"
    o = join(objs, name) if len(objs) > 1 else objs[0]; m = o.modifiers.new('r', 'REMESH'); m.mode = 'VOXEL'; m.voxel_size = voxel; m.use_smooth_shade = True
    if smooth: s = o.modifiers.new('s', 'CORRECTIVE_SMOOTH'); s.iterations = smooth; s.use_only_smooth = True; s.rest_source = 'ORCO'; o.modifiers.remove(s); s = o.modifiers.new('s', 'SMOOTH'); s.iterations = smooth; s.factor = .5
    return apply_mods(o)

def sculpt(o, fn):
    """頂点を法線方向へ動かして彫る。fn(co(N,3), no(N,3)) -> 高さ(N,)（メートル）"""
    m = o.data; n = len(m.vertices); co = np.empty(n * 3); no = np.empty(n * 3); m.vertices.foreach_get('co', co); m.vertices.foreach_get('normal', no)
    co = co.reshape(-1, 3); no = no.reshape(-1, 3); co = co + no * np.asarray(fn(co, no))[:, None]; m.vertices.foreach_set('co', co.ravel()); m.update(); return o

def fbm(p, scale=1., octaves=4, seed=0.):
    "ノイズ -1..1。p:(N,3)"
    o = Vector((seed * 17.3, seed * 5.1, seed * 9.7)); return np.array([noise.fractal(Vector(q) * scale + o, 1.0, 2.0, octaves) for q in p])

def low(high, tris, name=None, angle=66, margin=.004):
    "焼き付け先の軽いモデル。UV も切る"
    active(high); bpy.ops.object.duplicate(); o = bpy.context.object; o.name = name or high.name + '_low'; n = sum(len(p.vertices) - 2 for p in o.data.polygons)
    if n > tris: m = o.modifiers.new('d', 'DECIMATE'); m.ratio = tris / n; m.use_collapse_triangulate = True; apply_mods(o)
    active(o); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(angle), island_margin=margin); bpy.ops.object.mode_set(mode='OBJECT'); o.data.shade_smooth(); return o

class Nodes:
    "質感を組む小道具。色・粗さ・金属・凹凸を式のように書く"
    def __init__(s, name):
        s.m = bpy.data.materials.new(name); s.m.use_nodes = True; s.t = s.m.node_tree; s.t.nodes.clear(); s.co = s.n('ShaderNodeNewGeometry').outputs['Position']
    def n(s, k, inp={}, **a):
        x = s.t.nodes.new(k)
        for p, v in a.items(): setattr(x, p, v)
        for p, v in inp.items(): s.put(x.inputs[p], v)
        return x
    def put(s, sock, v):
        if isinstance(v, bpy.types.NodeSocket): s.t.links.new(v, sock)
        elif sock.type == 'RGBA' and len(v) == 3: sock.default_value = (*v, 1)
        else: sock.default_value = v
    def math(s, op, a, b=0., clamp=False): x = s.n('ShaderNodeMath', {0: a, 1: b}, operation=op); x.use_clamp = clamp; return x.outputs[0]
    def noise(s, scale, detail=6, rough=.55, vec=None, distort=0.): return s.n('ShaderNodeTexNoise', {'Vector': vec or s.co, 'Scale': scale, 'Detail': detail, 'Roughness': rough, 'Distortion': distort}).outputs['Fac']
    def voronoi(s, scale, feature='F1', vec=None, rand=1.): x = s.n('ShaderNodeTexVoronoi', feature=feature); s.put(x.inputs['Vector'], vec or s.co); s.put(x.inputs['Scale'], scale); s.put(x.inputs['Randomness'], rand); return x.outputs
    def ramp(s, v, a, b, lo=0., hi=1.): return s.n('ShaderNodeMapRange', {'Value': v, 'From Min': a, 'From Max': b, 'To Min': lo, 'To Max': hi}, interpolation_type='SMOOTHSTEP').outputs[0]
    def mix(s, f, a, b, mode='MIX'): x = s.n('ShaderNodeMixRGB', {'Fac': f, 'Color1': a, 'Color2': b}, blend_type=mode); return x.outputs[0]
    def edge(s): "出っ張り=1 / へこみ=0 に近い値（高精細モデル側で有効）"; return s.n('ShaderNodeNewGeometry').outputs['Pointiness']
    def ao(s, dist=.5): return s.n('ShaderNodeAmbientOcclusion', {'Distance': dist}, samples=8).outputs['AO']
    def bump(s, h, dist=.02, strength=1.): s.h = s.n('ShaderNodeBump', {'Height': h, 'Distance': dist, 'Strength': strength}).outputs['Normal']; return s.h
    def done(s, color, rough=.6, metal=0., ao=None, ao_in_color=.5):
        """色・粗さ・金属・遮蔽を登録。bake() が順に焼く"""
        s.out = s.n('ShaderNodeOutputMaterial'); s.ao_ = ao or s.ao(); s.color = s.mix(ao_in_color, color, s.mix(1., color, s.ao_, 'MULTIPLY')); s.r, s.mt = rough, metal
        s.bs = s.n('ShaderNodeBsdfPrincipled', {'Base Color': s.color, 'Roughness': rough, 'Metallic': metal}); 
        if hasattr(s, 'h'): s.put(s.bs.inputs['Normal'], s.h)
        s.em = s.n('ShaderNodeEmission'); s.orm = s.n('ShaderNodeCombineColor', {0: s.ao_, 1: rough, 2: metal}).outputs[0]; s.use('bsdf'); return s
    def use(s, k):
        if k == 'bsdf': s.put(s.out.inputs[0], s.bs.outputs[0])
        else: s.put(s.em.inputs['Color'], s.color if k == 'color' else s.orm); s.put(s.out.inputs[0], s.em.outputs[0])

def bake(lowo, high, mats, out, size=2048, cage=.08, samples=12):
    """高精細 high（mats は Nodes のリスト）の色・法線・ORM を lowo に焼き、画像つき材質を付ける。out は拡張子なしのパス"""
    s = bpy.context.scene; s.cycles.samples = samples; mat = bpy.data.materials.new(lowo.name + '_mat'); mat.use_nodes = True; nt = mat.node_tree; bs = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'); lowo.data.materials.clear(); lowo.data.materials.append(mat); lowo.data.polygons.foreach_set('material_index', [0] * len(lowo.data.polygons)); img = {}
    s.render.bake.use_selected_to_active = True; s.render.bake.cage_extrusion = cage; s.render.bake.max_ray_distance = cage * 2.5; s.render.bake.margin = 12
    for k in ('color', 'normal', 'orm'):
        im = bpy.data.images.new(f'{lowo.name}_{k}', size, size, float_buffer=False); im.colorspace_settings.name = 'sRGB' if k == 'color' else 'Non-Color'; node = nt.nodes.new('ShaderNodeTexImage'); node.image = im; nt.nodes.active = node; img[k] = node
        for m in mats: m.use('bsdf' if k == 'normal' else k)
        active(lowo, [high]); bpy.ops.object.bake(type='NORMAL' if k == 'normal' else 'EMIT')
        im.filepath_raw = f'{out}_{k}.jpg'; im.file_format = 'JPEG'; s.render.image_settings.quality = 90; im.save(quality=90) if k != 'normal' else im.save(quality=93)
    nt.links.new(img['color'].outputs[0], bs.inputs['Base Color']); nm = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(img['normal'].outputs[0], nm.inputs['Color']); nt.links.new(nm.outputs[0], bs.inputs['Normal'])
    sp = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(img['orm'].outputs[0], sp.inputs[0]); nt.links.new(sp.outputs[1], bs.inputs['Roughness']); nt.links.new(sp.outputs[2], bs.inputs['Metallic'])
    return mat

def export(objs, path):
    active(objs[0], objs); bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_format='GLB', export_image_format='JPEG', export_jpeg_quality=88, export_yup=True, export_tangents=False, export_animations=False, export_apply=False); print('GLB', path, os.path.getsize(path) // 1024, 'KB')

def preview(path, target=(0, 0, 1), cam=(3, -5, 2), fov=35, size=(700, 700), samples=40, sun=3., hide=()):
    "確認用の静止画。月夜ふうの三灯照明"
    s = bpy.context.scene; c = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); bpy.context.collection.objects.link(c); c.location = cam; c.rotation_euler = (Vector(target) - Vector(cam)).to_track_quat('-Z', 'Y').to_euler(); c.data.angle = math.radians(fov); s.camera = c; L = []
    d = (Vector(cam) - Vector(target)).length
    for loc, col, e in (((.7, -.6, 1.1), (1, .95, .88), sun), ((-.9, .9, .7), (.55, .7, 1), sun * 2.2), ((-1, -.4, .2), (.5, .55, .7), sun * .25)):
        l = bpy.data.objects.new('l', bpy.data.lights.new('l', 'SUN')); l.data.energy = e; l.data.color = col; l.data.angle = .08; l.rotation_euler = (-Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); bpy.context.collection.objects.link(l); L.append(l)
    w = s.world or bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True; bg = next((n for n in w.node_tree.nodes if n.type == 'BACKGROUND'), None)
    if bg: bg.inputs[0].default_value = (.035, .04, .055, 1); bg.inputs[1].default_value = 1
    for o in hide: o.hide_render = True
    s.render.resolution_x, s.render.resolution_y = size; s.cycles.samples = samples; s.cycles.use_denoising = True; s.render.image_settings.file_format = 'PNG'; s.view_settings.view_transform = 'AgX'; s.render.filepath = path; bpy.ops.render.render(write_still=True)
    for o in hide: o.hide_render = False
    for x in [c, *L]: bpy.data.objects.remove(x)
