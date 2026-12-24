"""黒竜を彫る。使い方: python dragon.py body|head [draft]"""
import sys, os, json, math, random, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
from mathutils import kdtree, Matrix
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, '..', 'models'); TMP = os.environ.get('TMPD', '/tmp')
G = json.load(open(os.path.join(HERE, 'dragon_guide.json'))); A3 = lambda p: np.array(p, float)
SP = {k: np.array([s[k] for s in G['spine']], float) for k in 'csut'}; SR = np.array([s['r'] for s in G['spine']]); SL = np.r_[0, np.cumsum(np.linalg.norm(np.diff(SP['c'], axis=0), axis=1))]
B = {k: np.array(v).reshape(4, 4).T for k, v in G['bones'].items()}; pos = lambda k: B[k][:3, 3]
b3 = lambda P: [T(*p) for p in np.asarray(P, float).reshape(-1, 3)]       # three → blender
def at(t):
    f = t * (len(SR) - 1); i = min(int(f), len(SR) - 2); k = f - i; g = lambda a: a[i] * (1 - k) + a[i + 1] * k
    return g(SP['c']), g(SP['s']), g(SP['u']), g(SP['t']), g(SR), g(SL)
def tb(name, P, R, side=(1, 0, 0), **k): return tube(name, b3(P), R, side=T(*side), **k)
class Parts(list):
    "部品と、その素材の番号（0 皮膚 1 角・爪 2 歯 3 口の中 4 鱗板）"
    def put(s, o, lab=0): s.append((o, lab)); return o
    def merge(s, name, voxel, smooth):
        kd = kdtree.KDTree(sum(len(o.data.vertices) for o, _ in s)); L = []; n = 0
        for o, l in s:
            M = o.matrix_world
            for v in o.data.vertices: kd.insert(M @ v.co, n); L.append(l); n += 1
        kd.balance(); o = join_remesh([o for o, _ in s], name, voxel, smooth); L = np.array(L); lab = np.array([L[kd.find(v.co)[1]] for v in o.data.vertices]); s.lab = lab; return o
def labels(o, lab): [attr(o, f'l{k}', lab == k) for k in (1, 2, 3, 4)]
def attr(o, name, v): a = o.data.attributes.new(name, 'FLOAT', 'POINT'); a.data.foreach_set('value', np.asarray(v, 'f'))
def verts(o): c = np.empty(len(o.data.vertices) * 3); o.data.vertices.foreach_get('co', c); return c.reshape(-1, 3)
def to3(c): return np.stack([c[:, 0], c[:, 2], -c[:, 1]], 1)
def smooth(a, b, x): x = np.clip((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x)

def horn(P, r, rings=60, grow=26, flat=1., side=(1, 0, 0), rough=.13, seed=0):
    "成長輪のある角。先はすり減って鋭い"
    rnd = random.Random(seed); ph = rnd.random() * 9
    fn = lambda t, a: 1 + rough * (abs(math.sin(t * grow * math.pi + .5 * math.sin(a * 2 + ph))) ** .5 - .7) * (1 - t) ** .5 + .05 * math.sin(a * 3 + t * 7 + ph)
    return tb('horn', P, r, side=side, rings=rings, seg=18, wide=flat, fn=fn)

def body(draft):
    random.seed(4); ps = Parts(); put = ps.put
    n = 90; ts = np.linspace(0, 1, n); C = np.array([at(t)[0] for t in ts])
    R = np.array([at(t)[4] for t in ts])
    def fn(t, a):  # a=0 右, pi/2 上（three の u 方向）
        up = math.sin(a); s = abs(math.cos(a)); k = 1.
        k += .10 * math.exp(-((t - .67) / .07) ** 2) * (-up) + .10 * math.exp(-((t - .44) / .06) ** 2) * s          # 胸の深さ・腰
        k -= .13 * math.exp(-((t - .555) / .05) ** 2) * (1 if up < .2 else .3)                                        # 脇腹のくびれ
        k += .035 * math.sin(t * 190) * math.exp(-((t - .60) / .06) ** 2) * s * (up < .5)                             # あばら
        k += .10 * math.exp(-((a - math.pi / 2) / .5) ** 2)                                                            # 背の稜線
        return k
    put(tb('spine', C, R, rings=n, seg=44, wide=.93, top=1.03, bottom=1.02, fn=fn))
    # 首の腱
    for s in (1, -1):
        for a0, a1, r in ((.5, 1.1, .2), (-.3, .25, .2), (1.15, 1.35, .15)):
            P = []
            for t in np.linspace(.70, .985, 9): c, S, U, D, rr, _ = at(t); q = (t - .7) / .285; a = a0 + (a1 - a0) * q; P.append(c + (S * s * math.cos(a) + U * math.sin(a)) * rr * .86)
            put(tb('tendon', P, [.12, r * 1.25, r, r, .1], rings=30, seg=10))
    for s, N in ((1, 'L'), (-1, 'R')):
        # 脚
        for l, m in (('F', 1.), ('B', 1.06)):
            J = [pos(f'l{l}{N}{i}') for i in range(4)]; h, k, a, f = J; d = np.array([s, 0, 0.])
            fw = np.array([0, 0, 1.])
            put(tb('thigh', [h - (k - h) * .12 + d * -.35, h * .65 + k * .35 + d * .12 - fw * .1, h * .3 + k * .7 + d * .06, k], [1.05 * m, 1.12 * m, .8 * m, .5 * m], rings=30, seg=26, wide=.82))
            put(tb('quad', [h + np.array([0, .3, .5]), h * .5 + k * .5 + np.array([s * .28, .1, .42]), k + np.array([0, .12, .12])], [.35, .5 * m, .25], rings=20, seg=16))
            put(tb('shin', [k, k * .7 + a * .3 - fw * .14, k * .35 + a * .65, a], [.5 * m, .56 * m, .36 * m, .33 * m], rings=26, seg=20))
            put(tb('meta', [a, a * .5 + f * .5, f + np.array([0, .05, 0])], [.34 * m, .27 * m, .36 * m], rings=16, seg=18)); put(ball('knee', T(*(k + fw * .12)), .42 * m)); put(ball('hock', T(*(a - fw * .1)), (.3 * m, .34 * m, .3 * m)))
            put(horn([a - fw * .15, a - fw * .75 + np.array([0, .25, 0]), a - fw * 1.25 + np.array([0, .7, 0])], [.2, .13, .01], 24, 8), 1)
            # 足。四本の指と鉤爪
            put(ball('foot', T(*(f + np.array([0, -.08, .12]))), (.5 * m, .62 * m, .32 * m)))
            for i, (an, L) in enumerate(((-.62, 1.05), (-.16, 1.3), (.3, 1.22), (2.75, .8))):
                an = an * s + s * .2; q = np.array([math.sin(an), 0, math.cos(an)]); y = np.array([0, 1., 0]); L *= m
                put(tb('toe', [f + y * -.12, f + q * L * .42 + y * .06, f + q * L * .75 - y * .02, f + q * L - y * .22], [.27 * m, .24 * m, .2 * m, .17 * m], rings=20, seg=14, fn=lambda t, a: 1 + .13 * abs(math.sin(t * 10)) ** 2))
                put(horn([f + q * L * .9 - y * .1, f + q * (L + .36) + y * .02, f + q * (L + .72) - y * .22, f + q * (L + .9) - y * .5], [.17 * m, .15 * m, .085 * m, .008], 26, 6, .75), 1)
        # 翼の腕と指
        w = G['wings'][0 if s > 0 else 1]; b, E, W = map(A3, (w['base'], w['E'], w['W']))
        put(tb('wa', [b - (E - b) * .15, b * .5 + E * .5 + np.array([0, .1, .1]), E], [.8, .66, .42], rings=26, seg=20)); put(tb('wb', [E, E * .6 + W * .4, W], [.42, .46, .3], rings=26, seg=18)); put(ball('we', T(*E), .46)); put(ball('ww', T(*W), .38))
        put(tb('pec', [b + np.array([-s * .3, -.4, .6]), b * .6 + E * .4 + np.array([0, -.45, .35]), E * .75 + b * .25], [.3, .42, .15], rings=18, seg=14)); put(tb('lat', [b + np.array([-s * .2, -.5, -1.6]), b + (E - b) * .3 + np.array([0, -.2, -.5]), E * .6 + b * .4], [.3, .5, .2], rings=18, seg=14))
        for i, (tip, mid) in enumerate(zip(w['tips'], w['mids'])): tip, mid = A3(tip), A3(mid); r = .23 - .02 * i; put(tb('fing', [W, W * .5 + mid * .5, mid, mid * .5 + tip * .5, tip], [r * 1.15, r * .85, r * .92, r * .5, .03], rings=34, seg=12)); put(ball('fj', T(*mid), r * 1.05, 12))
        up = np.array([0, 1., 0]); put(horn([W, W + np.array([s * .15, .75, .55]), W + np.array([s * .1, 1.25, 1.35]), W + np.array([0, 1.2, 1.95])], [.3, .25, .15, .01], 34, 12, .8), 1); put(horn([E, E + np.array([s * .35, .35, -.5]), E + np.array([s * .45, .8, -1.1])], [.26, .18, .01], 26, 9), 1)
    # 背の棘。大小不ぞろいで、いくつかは折れている
    i = 0; t = .05
    while t < .955:
        c, S, U, D, r, _ = at(t); big = math.sin(min(1, t * 1.15) * math.pi) ** .55; h = (.7 + .55 * random.random()) * big * (1.55 if .55 < t < .8 else 1.12) * (1 if i % 3 else .6); br = random.random() < .14
        for x in ((0,) if not .56 < t < .76 else (.3, -.3)):
            base = c + U * r * .92 + S * x * r; ln = U * h + S * x * h * .7; P = [base, base + ln * .45 - D * h * .28, base + ln * .85 - D * h * .8, base + ln * 1.02 - D * h * 1.35]; rr = [.3 * big + .06, .25 * big, .15 * big, .008]
            if br: P = P[:3]; rr = [rr[0], rr[1], .13]
            put(horn(P, rr, 26, 9, .42, side=S, rough=.1, seed=i), 1)
        i += 1; t += (.0135 + .012 * big) * (1.25 if .56 < t < .76 else 1)
    # 重なる鱗の板。背から脇腹へ小さくなる
    for row, (a, sz) in enumerate(((.38, 1.), (.72, .95), (1.05, .82), (1.38, .62))):
        t = .16 + .004 * row
        while t < .972:
            c, S, U, D, r, _ = at(t)
            for s in (1, -1):
                aa = a + random.uniform(-.07, .07); N = (S * s * math.sin(aa) * .93 + U * math.cos(aa)); N /= np.linalg.norm(N); k = sz * (.34 + .30 * min(1.6, r)) * random.uniform(.82, 1.15); p = c + N * r * 1.0; back = -D * math.cos(.34) + N * math.sin(.34); X = np.cross(N, D); L = k * 1.25
                P = [p - back * L * .45, p + N * k * .06, p + back * L * .5 + N * k * .05, p + back * L * .98]
                put(tube('scute', b3(P), [k * .22, k * .56, k * .42, .015], rings=12, seg=14, side=T(*X), top=.42, bottom=.25, fn=lambda t, a: 1 + .3 * math.exp(-((abs(a - math.pi / 2)) / .35) ** 2) + .25 * math.exp(-((abs(a - math.pi * 1.5)) / .35) ** 2)), 4)
            t += (.021 + .008 * row * .3) * (.75 + .3 * min(1.4, r))
    h = ps.merge('body', .075 if draft else .038, 1); lab = ps.lab
    # 細部を彫る：腹の蛇腹、関節と首のしわ、皮膚のうねり
    p3 = to3(verts(h)); su = np.empty(len(p3)); an = su.copy(); dr = su.copy()
    for a in range(0, len(p3), 20000):
        q = p3[a:a + 20000]; d = ((q[:, None] - SP['c'][None]) ** 2).sum(2); i = d.argmin(1); v = q - SP['c'][i]; su[a:a + 20000] = SL[i] + (v * SP['t'][i]).sum(1); an[a:a + 20000] = np.arctan2((v * SP['u'][i]).sum(1), (v * SP['s'][i]).sum(1)); dr[a:a + 20000] = np.sqrt((v ** 2).sum(1)) / SR[i]
    belly = smooth(.95, .62, np.abs(an + math.pi / 2)) * smooth(1.35, 1.15, dr) * (lab == 0); f = (su / .46) % 1
    def carve(co, no):
        skin = (lab == 0); w = fbm(co, .55, 3, 2); fold = np.sin(su * 9 + w * 5) * smooth(.12, .5, fbm(co, .4, 2, 5) + .15)
        return belly * (.075 * (f ** 1.6) - .05 * smooth(.9, 1, f)) + skin * (1 - belly) * (.022 * fold + .035 * w) + (lab == 4) * .012 * fbm(co, 5, 3, 8) + (lab == 1) * .012 * fbm(co, 7, 3, 1)
    sculpt(h, carve); labels(h, lab); attr(h, 'belly', belly); return h

def lerp(N, f, a, b): return N.math('ADD', N.math('MULTIPLY', N.math('SUBTRACT', 1., f), a), N.math('MULTIPLY', f, b))
def skin_nodes(name, scale=6.):
    "黒い竜の質感。鱗の目・傷・油染み・骨色にすり減った角"
    N = Nodes(name); at_ = lambda k: N.n('ShaderNodeAttribute', attribute_name=k).outputs['Fac']; bel = at_('belly'); horn_, teeth, mouth, plate = (N.ramp(at_(f'l{k}'), .35, .65) for k in (1, 2, 3, 4))
    warp = N.n('ShaderNodeVectorMath', {0: N.co, 1: N.n('ShaderNodeVectorMath', {0: N.n('ShaderNodeTexNoise', {'Vector': N.co, 'Scale': 1.4}).outputs['Color'], 1: (.16, .16, .16)}, operation='MULTIPLY').outputs[0]}, operation='ADD').outputs[0]
    v1 = N.voronoi(scale, 'DISTANCE_TO_EDGE', warp, .85)['Distance']; c1 = N.voronoi(scale, 'F1', warp, .85); v2 = N.voronoi(scale * 2.7, 'DISTANCE_TO_EDGE', warp)['Distance']
    dome = N.math('POWER', N.ramp(v1, -.02, .30), .6); small = N.ramp(v2, 0, .1); pat = N.ramp(N.noise(.7, 3), .42, .6); sc = N.math('ADD', N.math('MULTIPLY', dome, N.math('ADD', .55, N.math('MULTIPLY', pat, .45))), N.math('MULTIPLY', small, .22))
    fine = N.noise(38, 6, .7); mid = N.noise(9, 7, .62); streak = N.noise(7, 6, .7, N.n('ShaderNodeVectorMath', {0: N.co, 1: (6, 6, 1.2)}, operation='MULTIPLY').outputs[0])
    scr = N.ramp(N.noise(2.2, 8, .75, None, 2.5), .585, .6); scr = N.math('MULTIPLY', scr, N.ramp(N.noise(.9, 2), .5, .62))  # 古傷
    hs = lerp(N, N.math('MAXIMUM', horn_, N.math('MAXIMUM', teeth, mouth)), lerp(N, plate, lerp(N, bel, sc, N.math('MULTIPLY', small, .35)), N.math('ADD', N.math('MULTIPLY', mid, .8), N.math('MULTIPLY', small, .12))), N.math('ADD', N.math('MULTIPLY', streak, .5), N.math('MULTIPLY', fine, .16)))
    H = N.math('SUBTRACT', N.math('ADD', hs, N.math('MULTIPLY', fine, .16)), N.math('MULTIPLY', scr, .5)); N.bump(H, .035, 1.)
    e = N.edge(); wear = N.ramp(N.math('ADD', e, N.math('MULTIPLY', N.math('SUBTRACT', mid, .5), .10)), .505, .60); cav = N.ramp(e, .40, .50)
    base = N.mix(N.ramp(N.noise(.5, 4), .35, .65), (.020, .019, .021), (.045, .038, .036)); base = N.mix(N.math('MULTIPLY', dome, .55), N.mix(.6, base, (.006, .006, .007)), base); base = N.mix(N.math('MULTIPLY', c1['Color'], .35), base, N.mix(1., base, (1.9, 1.75, 1.6), 'MULTIPLY'))
    base = N.mix(bel, base, N.mix(N.ramp(mid, .3, .7), (.075, .058, .048), (.13, .10, .08))); pl = N.mix(N.ramp(mid, .35, .7), (.016, .016, .018), (.05, .046, .045)); base = N.mix(plate, base, pl)
    hc = N.mix(N.ramp(streak, .3, .72), (.035, .028, .023), (.20, .165, .125)); base = N.mix(horn_, base, hc); base = N.mix(teeth, base, N.mix(N.ramp(mid, .3, .7), (.23, .16, .09), (.55, .47, .34))); base = N.mix(mouth, base, N.mix(mid, (.06, .012, .012), (.13, .03, .028)))
    col = N.mix(N.math('MULTIPLY', wear, .75), base, N.mix(horn_, (.17, .155, .14), (.48, .42, .33))); col = N.mix(N.math('MULTIPLY', scr, .7), col, (.13, .085, .075)); col = N.mix(cav, N.mix(1., col, (.35, .33, .32), 'MULTIPLY'), col)
    rough = N.math('ADD', lerp(N, plate, .56, .42), N.math('MULTIPLY', N.math('SUBTRACT', mid, .5), .55)); rough = N.math('ADD', rough, N.math('MULTIPLY', N.math('SUBTRACT', 1., dome), .22)); rough = lerp(N, teeth, rough, .3); rough = lerp(N, mouth, rough, .25)
    N.done(col, N.math('MINIMUM', N.math('MAXIMUM', rough, .24), .95), 0., N.ao(1.2), .75); return N

def head(draft):
    random.seed(9); ps = Parts(); put = ps.put; q = lambda P: np.asarray(P, float); mx = lambda P: [q(p) * (-1, 1, 1) for p in P]
    def both(f, P, *a, lab=0, **k):
        for p in (P, mx(P)): put(f('p', p, *a, **k) if f is tb else f(p, *a, **k), lab)
    # 頭骨。低く長いくさび形。目の上が張り出し、鼻先へ絞れる
    put(tb('skull', [[0, -.02, -.95], [0, .05, -.4], [0, .1, .3], [0, .08, .95], [0, .05, 1.7], [0, .02, 2.4], [0, -.04, 2.88], [0, -.12, 3.08]], [.5, .58, .6, .52, .41, .36, .29, .08], rings=60, seg=40, wide=1., top=.74, bottom=.42))
    both(tb, [[.10, .20, 2.05], [.27, .30, 1.5], [.50, .48, .95], [.68, .62, .3], [.74, .70, -.45]], [.06, .15, .215, .2, .1], rings=30, seg=14)            # 眉の骨
    both(tb, [[.2, -.1, 2.5], [.33, -.06, 1.7], [.5, -.02, 1.0], [.64, .0, .35], [.66, .06, -.35]], [.05, .11, .15, .2, .12], rings=30, seg=14)              # ほお骨
    both(tb, [[.42, -.05, .55], [.52, -.1, .05], [.46, -.1, -.5]], [.2, .34, .3], rings=16, seg=16)                                                          # あごの筋
    both(tb, [[.06, .17, 2.95], [.17, .2, 2.72], [.22, .19, 2.4], [.18, .22, 2.0]], [.05, .1, .09, .03], rings=16, seg=12)                                   # 鼻の張り
    both(tb, [[.1, -.17, 2.92], [.24, -.19, 2.4], [.32, -.18, 1.7], [.42, -.17, 1.1], [.5, -.2, .55]], [.05, .085, .085, .085, .07], rings=30, seg=10)      # 唇の縁
    for i in range(9): z = 2.65 - i * .235; y = .245 + .016 * i + (.1 if i > 5 else 0); r = .085 + .012 * i; put(tube('nas', b3([[0, y - .03, z + .13], [0, y + .05, z], [0, y + .085, z - .2]]), [r * .7, r, .02], rings=10, seg=10, side=(1, 0, 0), top=.6, bottom=.6), 4)
    # 角。後ろへ流れる主角二本と、折れや欠けのある副角
    both(horn, [[.40, .48, -.12], [.72, .92, -.85], [1.05, 1.18, -1.95], [1.12, 1.62, -3.2], [.86, 2.35, -4.25]], [.3, .27, .21, .13, .01], 90, 40, lab=1, seed=1)
    both(horn, [[.58, .25, -.35], [1.08, .42, -1.0], [1.55, .52, -1.9], [1.75, .9, -2.75]], [.2, .17, .11, .008], 60, 26, lab=1, seed=2)
    both(horn, [[.60, -.05, -.3], [1.0, -.12, -.85], [1.32, -.08, -1.6]], [.16, .12, .007], 40, 16, lab=1, seed=3)
    both(horn, [[.24, .5, .1], [.36, .82, -.35], [.42, 1.0, -.95]], [.13, .09, .006], 30, 12, lab=1, seed=5); both(horn, [[.6, .58, .55], [.78, .74, .2], [.9, .82, -.22]], [.1, .07, .005], 24, 9, lab=1, seed=6); both(horn, [[.4, .5, 1.15], [.5, .64, .92], [.57, .7, .62]], [.075, .055, .005], 20, 7, lab=1, seed=7)
    put(horn([[0, .3, 2.62], [0, .5, 2.55], [0, .74, 2.3]], [.12, .085, .006], 24, 8, .8, seed=8), 1)
    for i in range(26): z = random.uniform(-.7, 1.9); a = random.uniform(.25, 1.1); r = .5 if z < 1 else .33; x, y = math.sin(a) * r, .06 + math.cos(a) * r * .74; k = random.uniform(.06, .12); both(tb, [[x, y - .02, z + k], [x * 1.05, y + .02, z], [x * 1.1, y + .05, z - k * 1.4]], [k * .5, k * .7, .01], rings=8, seg=8, lab=4)
    def tooth(P, l, u, lab=2):
        x, y, z = P; both(tb, [[x, y, z], [x * 1.03, y + u * l * .5, z + .03], [x * .97, y + u * l, z - .16 * l]], [l * .17 + .012, l * .13 + .008, .004], rings=14, seg=10, lab=lab)
    for i in range(15): z = 2.86 - i * .155; tooth((.1 + (2.95 - z) * .165, -.2, z), (.27, .17, .36, .2, .15, .3, .2, .16, .22, .14, .18, .12, .13, .1, .1)[i], -1)
    put(tb('palate', [[0, -.15, 2.7], [0, -.13, 1.6], [0, -.14, .5], [0, -.2, -.3]], [.12, .25, .36, .4], rings=20, seg=16, top=.3, bottom=.25), 3)
    h = ps.merge('head', .03 if draft else .0145, 2); lab = ps.lab
    eye = q([.47, .27, 1.02])
    def carve(co, no):
        p = to3(co); ax = np.abs(p[:, 0]); d = np.sqrt(((np.c_[ax, p[:, 1], p[:, 2]] - eye) / (.14, .085, .21)) ** 2 @ np.ones(3)); sk = (lab == 0) | (lab == 4)
        nos = np.sqrt(((np.c_[ax, p[:, 1], p[:, 2]] - (.21, .13, 2.74)) / (.09, .05, .13)) ** 2 @ np.ones(3)); w = fbm(co, 1.6, 3, 3); fold = np.sin(p[:, 2] * 24 + w * 6) * smooth(-.1, .4, fbm(co, 1.1, 2, 6))
        return -.17 * np.exp(-d ** 2) - .10 * np.exp(-nos ** 2) + sk * (.012 * w + .007 * fold * smooth(1.9, .6, np.abs(p[:, 2] - .3))) + (lab == 1) * .006 * fbm(co, 14, 3, 1)
    sculpt(h, carve); labels(h, lab); attr(h, 'belly', np.zeros(len(lab)))
    # 下あご
    ps = Parts(); put = ps.put
    put(tb('jawb', [[0, .04, -.55], [0, .0, .1], [0, -.05, 1.0], [0, -.04, 1.9], [0, .02, 2.55], [0, .06, 2.78]], [.36, .46, .36, .24, .16, .04], rings=44, seg=30, top=.3, bottom=.62))
    both(tb, [[.08, .02, 2.66], [.2, -.02, 1.95], [.34, -.03, 1.1], [.46, .0, .3], [.5, .06, -.35]], [.04, .085, .10, .15, .12], rings=30, seg=12); both(horn, [[.46, -.08, .1], [.72, -.22, -.4], [.95, -.25, -1.0]], [.14, .1, .006], 30, 12, lab=1, seed=11)
    for z, l in ((2.2, .22), (1.6, .34), (.95, .48)): put(horn([[0, -.12, z + .1], [0, -.18 - l * .55, z], [0, -.14 - l, z - .3 * l - .1]], [.09, .06, .005], 20, 7, .7, seed=int(z * 9)), 1)
    for i in range(6): z = 1.9 - i * .33; both(horn, [[.24 + .045 * i, -.12, z], [.31 + .05 * i, -.24, z - .1], [.34 + .055 * i, -.34, z - .27]], [.055, .04, .004], 14, 5, lab=1, seed=20 + i)
    for i in range(13): z = 2.58 - i * .155; tooth((.075 + (2.7 - z) * .165, .05, z), (.36, .16, .22, .26, .14, .18, .13, .16, .12, .13, .1, .1, .08)[i], 1)
    put(tb('tongue', [[0, .02, .1], [0, .1, .9], [0, .12, 1.6], [0, .17, 2.15]], [.2, .19, .13, .02], rings=24, seg=14, top=.45, bottom=.4), 3)
    j = ps.merge('jaw', .03 if draft else .0145, 2); lab = ps.lab
    sculpt(j, lambda co, no: ((lab == 0) * (.014 * fbm(co, 1.6, 3, 3) + .008 * np.sin(to3(co)[:, 2] * 24 + 5 * fbm(co, 1.6, 2, 4))) + (lab == 1) * .006 * fbm(co, 14, 3, 1))); labels(j, lab); attr(j, 'belly', np.zeros(len(lab))); return h, j

def segs():
    "骨ごとの線分（端点a,b, 太さr）。重みの計算に使う"
    o = []; n = 22
    for i in range(n): k = i / (n - 1); a, b = at(max(0, k - .5 / (n - 1))), at(min(1, k + .5 / (n - 1))); o.append((f's{i}', a[0], b[0], max(.25, at(k)[4])))
    for l in 'BF':
        for N_ in 'LR':
            J = [pos(f'l{l}{N_}{i}') for i in range(4)]; R = (1.0, .5, .32)
            for i in range(3): o.append((f'l{l}{N_}{i}', J[i], J[i + 1], R[i]))
            o.append((f'l{l}{N_}3', J[3] + (0, -.2, -.3), J[3] + (0, -.35, 1.3), .5))
    for w, N_ in zip(G['wings'], 'LR'):
        b, E, W = map(A3, (w['base'], w['E'], w['W'])); o += [(f'w{N_}0', b, E, .55), (f'w{N_}1', E, W, .4)]
        for i in range(4): t, m = A3(w['tips'][i]), A3(w['mids'][i]); o += [(f'f{N_}{i}0', W, m, .22), (f'f{N_}{i}1', m, t, .18)]
    return o
def weights(o):
    p = to3(verts(o)); S_ = segs(); D = np.empty((len(p), len(S_)))
    for k, (_, a, b, r) in enumerate(S_): d = b - a; t = np.clip(((p - a) @ d) / (d @ d), 0, 1); D[:, k] = np.linalg.norm(p - a - t[:, None] * d, axis=1) / r
    side = np.array([(1 if n[-2 if n[0] == 'f' and len(n) == 4 else 1] == 'L' or 'L' in n[1:] else -1 if 'R' in n[1:] else 0) for n, *_ in S_]); D += 9 * ((side[None] * p[:, :1]) < -.35)
    W = np.exp(-((D - D.min(1, keepdims=True)) * 3.4) ** 2) * (D < D.min(1, keepdims=True) + 1.2); W /= W.sum(1, keepdims=True); e = np.array([x.vertices[:] for x in o.data.edges]); deg = np.bincount(e.ravel(), minlength=len(p))[:, None]
    for _ in range(5): A = np.zeros_like(W); np.add.at(A, e[:, 0], W[e[:, 1]]); np.add.at(A, e[:, 1], W[e[:, 0]]); W = .5 * W + .5 * A / np.maximum(deg, 1)
    ix = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, ix, 1); return ix, w / w.sum(1, keepdims=True), [n for n, *_ in S_]
def dump(objs, name):
    "三角形・UV・重みを、そのまま読める形で書き出す"
    man = {'bones': None, 'meshes': []}; buf = b''
    def add(a): nonlocal buf; o = len(buf); buf += a.tobytes(); buf += b'\0' * (-len(buf) % 4); return o
    for o, rigid in objs:
        m = o.data; m.calc_loop_triangles(); L = np.array([l for t in m.loop_triangles for l in t.loops]); vi = np.empty(len(m.loops), 'i'); m.loops.foreach_get('vertex_index', vi); uv = np.empty(len(m.loops) * 2, 'f'); m.uv_layers.active.data.foreach_get('uv', uv); uv = uv.reshape(-1, 2); cn = np.empty(len(m.loops) * 3, 'f'); m.corner_normals.foreach_get('vector', cn); cn = cn.reshape(-1, 3)
        key_ = np.c_[vi[L], np.round(uv[L] * 65535).astype('i')]; u, first, inv = np.unique(key_, axis=0, return_index=True, return_inverse=True); c = L[first]; p = to3(verts(o))[vi[c]]; n = to3(cn[c]); d = {'name': o.name, 'count': len(c), 'tris': len(L) // 3, 'pos': add(p.astype('<f4')), 'nor': add(np.clip(np.round(n * 32767), -32767, 32767).astype('<i2').repeat(1, 1).reshape(-1, 3)), 'uv': add(np.round(uv[c] * 65535).astype('<u2')), 'idx': add(inv.ravel().astype('<u4')), 'ni': len(L)}
        if rigid: d['bone'] = rigid
        else: ix, w, names = weights(o); man['bones'] = names; w8 = np.round(w * 255).astype(int); w8[:, 0] += 255 - w8.sum(1); d['ji'] = add(ix[vi[c]].astype('u1')); d['jw'] = add(w8[vi[c]].astype('u1'))
        man['meshes'].append(d)
    open(f'{OUT}/{name}.bin', 'wb').write(buf); json.dump(man, open(f'{OUT}/{name}.json', 'w')); print(name, len(buf) // 1024, 'KB', [(d['name'], d['tris']) for d in man['meshes']])

if __name__ == '__main__':
    what, draft = sys.argv[1], 'draft' in sys.argv; t0 = time.time(); reset(); os.makedirs(OUT, exist_ok=True); lap = lambda *a: print(*a, round(time.time() - t0, 1), flush=True)
    if what == 'body':
        h = body(draft); lap('hi', len(h.data.polygons)); N = skin_nodes('skin', 6.2); h.data.materials.append(N.m)
        if draft: preview(TMP + '/d_body.png', T(0, 7, -2), T(17, 5, 32), 40, (900, 700), 8)
        l = low(h, 9000 if draft else 26000, 'body', margin=.002); lap('low'); dump([(l, None)], 'dragon_body'); bake(l, h, [N], f'{OUT}/dragon_body', 512 if draft else 3072, .10, 4 if draft else 8); lap('bake')
    else:
        h, j = head(draft); lap('hi', len(h.data.polygons), len(j.data.polygons)); N = skin_nodes('skinh', 15.); [o.data.materials.append(N.m) for o in (h, j)]
        if draft: j.location = T(0, -.26, .05); preview(TMP + '/d_head.png', T(0, .3, .2), T(5.2, .9, 6.6), 32, (900, 700), 12); preview(TMP + '/d_head2.png', T(0, .3, .6), T(1.2, -.4, 8), 32, (700, 700), 10); sys.exit()
        a, b = low(h, 13000, 'head', margin=.002), low(j, 6000, 'jaw', margin=.003); dump([(a, 'head'), (b, 'jaw')], 'dragon_head'); bake(a, h, [N], f'{OUT}/dragon_head', 2048, .03, 10); lap('head'); bake(b, j, [N], f'{OUT}/dragon_jaw', 1024, .03, 10); lap('jaw')
