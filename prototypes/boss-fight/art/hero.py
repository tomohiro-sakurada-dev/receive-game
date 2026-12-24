"""主人公サルサ: 形を彫る → 焼き付け → hero.glb
  bl/bin/python hero.py geo        布の計算と彫刻（高精細の形）
  bl/bin/python hero.py look [n..] 高精細の確認画像
  bl/bin/python hero.py bake [px]  軽いモデル・展開・焼き付け
  bl/bin/python hero.py glb        骨と重みを付けて GLB に書き出し
  bl/bin/python hero.py sword / cloth  剣 / 布のタイル画像
布はすべて格子(縦 nv × 横 nu)で作り、自前の布計算で縮み・たるみのしわを出す。座標は three.js（Y上・前+Z・左+X）。"""
import sys, os, math, pickle, json, struct
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
W = '/tmp/claude-0/s/291814177897/scratchpad/hero/'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'models') + '/'
os.makedirs(W, exist_ok=True)
sm = lambda x, a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((np.asarray(x, float) - a) / (b - a), 0, 1))
sp = lambda x, e: np.sign(x) * np.abs(x) ** e
nrm = lambda v: v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-12)

# ───────── ノイズ・補間 ─────────
_R = np.random.default_rng(7).random((64, 64, 64)) * 2 - 1
def vn(p):
    i = np.floor(p).astype(int); f = p - i; f = f * f * f * (f * (f * 6 - 15) + 10); r = 0
    for a in (0, 1):
        for b in (0, 1):
            for c in (0, 1):
                r = r + _R[(i[..., 0] + a) & 63, (i[..., 1] + b) & 63, (i[..., 2] + c) & 63] * np.where(a, f[..., 0], 1 - f[..., 0]) * np.where(b, f[..., 1], 1 - f[..., 1]) * np.where(c, f[..., 2], 1 - f[..., 2])
    return r
def fb(p, s=1., o=4, seed=0.):
    r = 0; a = 1; t = 0
    for k in range(o): r = r + a * vn(p * s + seed * 13.7 + k * 5.3); t += a; a *= .5; s *= 2.03
    return r / t * 1.6
def ridge(p, s=1., o=3, seed=0.): return 1 - np.abs(fb(p, s, o, seed)) * 2
def cr(P, n):
    "Catmull-Rom"
    P = np.asarray(P, float); one = P.ndim == 1; P = P[:, None] if one else P
    k = len(P) - 1; t = np.linspace(0, k, n); i = np.minimum(t.astype(int), k - 1); f = (t - i)[:, None]; g = lambda j: P[np.clip(j, 0, k)]
    a, b, c, d = g(i - 1), g(i), g(i + 1), g(i + 2); r = .5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f**2 + (3 * b - a - 3 * c + d) * f**3)
    return r[:, 0] if one else r
def up(X, k, closed):
    "格子をなめらかに k 倍"
    if k == 1: return X
    def ax(A, wrap):
        n = len(A); m = n * k if wrap else (n - 1) * k + 1; t = np.arange(m) / k; i = np.minimum(t.astype(int), n - 1 if wrap else n - 2); f = (t - i).reshape(-1, *[1] * (A.ndim - 1))
        g = (lambda j: A[j % n]) if wrap else (lambda j: A[np.clip(j, 0, n - 1)]); a, b, c, d = g(i - 1), g(i), g(i + 1), g(i + 2)
        return .5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f**2 + (3 * b - a - 3 * c + d) * f**3)
    return np.swapaxes(ax(np.swapaxes(ax(X, False), 0, 1), closed), 0, 1)
def gn(X, closed):
    "格子の外向き法線"
    du = (np.roll(X, -1, 1) - np.roll(X, 1, 1)) if closed else np.gradient(X, axis=1); return nrm(np.cross(np.gradient(X, axis=0), du))

# ───────── 体の断面表（布や装甲はこの外側に置く） ─────────
class Prof:
    def __init__(s, rows): r = np.array(rows, float); r = r[np.argsort(r[:, 0])]; s.y = np.linspace(r[0, 0], r[-1, 0], 200); k = cr(r, 800); s.t = [np.interp(s.y, k[:, 0], k[:, i]) for i in range(1, 5)]
    def __call__(s, y): return [np.interp(y, s.y, t) for t in s.t]   # cx, cz, a, b
    def P(s, th, y, off=0., e=1.): cx, cz, a, b = s(y); return np.stack([cx + (a + off) * sp(np.sin(th), e), y + 0 * th, cz + (b + off) * sp(np.cos(th), e)], -1)
TORSO = Prof([(.78, 0, -.004, .142, .108), (.86, 0, -.006, .150, .114), (.94, 0, -.006, .146, .108), (1.02, 0, 0, .122, .091), (1.09, 0, .004, .113, .086), (1.18, 0, .008, .138, .100), (1.28, 0, .006, .164, .113), (1.36, 0, -.004, .172, .110), (1.42, 0, -.014, .156, .096), (1.455, 0, -.020, .118, .080), (1.49, 0, -.017, .080, .068), (1.56, 0, -.006, .058, .060), (1.62, 0, .0, .055, .058)])
def LEG(s): return Prof([(1.0, s*.078, -.002, .070, .094), (.93, s*.083, 0, .076, .095), (.86, s*.087, .004, .076, .090), (.74, s*.090, .010, .069, .080), (.62, s*.089, .010, .058, .066), (.52, s*.088, .006, .049, .057), (.45, s*.088, -.004, .047, .054), (.36, s*.089, -.014, .050, .057), (.26, s*.088, -.012, .040, .046), (.14, s*.088, -.006, .034, .038), (.05, s*.088, 0, .036, .042)])
def ARM(s): return Prof([(1.485, s*.150, -.008, .022, .030), (1.462, s*.157, -.008, .042, .047), (1.42, s*.163, -.007, .054, .056), (1.36, s*.166, -.006, .054, .056), (1.29, s*.166, -.004, .047, .051), (1.20, s*.165, -.008, .038, .042), (1.157, s*.165, -.010, .037, .041), (1.09, s*.165, -.006, .041, .042), (1.0, s*.165, -.003, .034, .034), (.92, s*.165, -.004, .027, .031), (.86, s*.165, -.004, .027, .034)])

# ───────── 布計算（位置ベース。静止長を伸ばして座屈させ、しわを出す） ─────────
def sim(X, closed, su, sv, pin, coll, steps=150, it=8, g=.00004, bend=.12, skip=3, seed=1., amp=.003, damp=.93, slack=None):
    nv, nu, _ = X.shape; id_ = np.arange(nv * nu).reshape(nv, nu); su = np.broadcast_to(np.asarray(su, float).reshape(-1, 1) if np.ndim(su) < 2 else su, (nv, nu)); sv = np.broadcast_to(np.asarray(sv, float).reshape(-1, 1) if np.ndim(sv) < 2 else sv, (nv, nu)); C = []
    F = X.reshape(-1, 3).copy()
    def add(a, b, sc, k, col):
        a = a.ravel(); b = b.ravel(); sc = np.broadcast_to(sc, a.shape) if np.ndim(sc) == 0 else sc.ravel(); L = np.linalg.norm(F[a] - F[b], axis=1); col = col.ravel()
        for c in np.unique(col): m = col == c; C.append((a[m], b[m], L[m], sc[m], k))
    I, J = np.meshgrid(np.arange(nv), np.arange(nu), indexing='ij')
    def link(di, dj, sc, k, color):
        ok = I + di < nv
        if not closed: ok &= J + dj < nu
        a = id_[I[ok], J[ok]]; b = id_[I[ok] + di, (J[ok] + dj) % nu]; add(a, b, sc[ok], k, color[ok])
    link(1, 0, sv, 1., I % 2); link(0, 1, su, 1., J % 2); sd = (su + sv) / 2; link(1, 1, sd, .35, I % 2)
    ok = (I + 1 < nv) & ((J > 0) | closed); add(id_[I[ok], J[ok]], id_[I[ok] + 1, (J[ok] - 1) % nu], sd[ok], .35, I[ok] % 2)
    link(skip, 0, sv, bend, (I // skip) % 2); link(0, skip, su, bend, (J // skip) % 2 if nu % (2 * skip) == 0 or not closed else (J // skip) % 2 + 2 * (J >= nu - nu % (2 * skip)))
    w = 1 - np.clip(np.broadcast_to(np.asarray(pin, float).reshape(-1, 1) if np.ndim(pin) < 2 else pin, (nv, nu)), 0, 1).ravel()
    P0 = F.copy(); N0 = gn(X, closed).reshape(-1, 3); F += (N0 * (fb(F, 28, 3, seed) * amp)[:, None]) * w[:, None]; V = np.zeros_like(F)
    for st in range(steps):
        r = min(1, (st + 1) / (steps * .4)); V *= damp; V[:, 1] -= g; prev = F.copy(); F = F + V * w[:, None]
        for _ in range(it):
            for a, b, L, sc, k in C:
                d = F[b] - F[a]; l = np.linalg.norm(d, axis=1) + 1e-9; ws = w[a] + w[b] + 1e-9; q = (k * (l - L * (1 + (sc - 1) * r)) / l / ws)[:, None] * d; F[a] += q * w[a][:, None]; F[b] -= q * w[b][:, None]
            F = coll(F.reshape(nv, nu, 3), r).reshape(-1, 3)
        F = P0 + (F - P0) * np.where(w > 0, 1, 0)[:, None]; V = np.clip(F - prev, -.006, .006)
    return F.reshape(nv, nu, 3)
def keep(prof, lo=.004, hi=None, e=1.):
    "断面表の外側 lo 以上（hi 以下）に押しとどめる"
    def f(X, r):
        cx, cz, a, b = prof(X[..., 1]); dx, dz = X[..., 0] - cx, X[..., 2] - cz; l = lo(X) if callable(lo) else lo; q = np.sqrt((dx / (a + l)) ** 2 + (dz / (b + l)) ** 2) + 1e-9; k = np.maximum(1, 1 / q)
        if hi is not None: h = hi(X) if callable(hi) else hi; q2 = np.sqrt((dx / (a + h)) ** 2 + (dz / (b + h)) ** 2) + 1e-9; k = np.where(q2 > 1, 1 / q2, k)
        X = X.copy(); X[..., 0] = cx + dx * k; X[..., 2] = cz + dz * k; return X
    return f
def keep_ball(c, r):
    c = np.array(c); r = np.array(r, float)
    def f(X, _): d = (X - c) / r; q = np.linalg.norm(d, axis=-1, keepdims=True) + 1e-9; return np.where(q < 1, c + d / q * r, X)
    return f
def both(*fs):
    def f(X, r):
        for q in fs: X = q(X, r)
        return X
    return f

# ───────── 部品 ─────────
PARTS = []   # {name, hi:[mesh], lo:mesh, tris, w, uv}
def shell(X, closed, thick=0., rim=(), lip=0, rk=3, lipd=0.):
    """格子 → 頂点・面・UV・属性。rim に挙げた縁('v0','v1','u0','u1')を丸く折り返して厚みを付ける。属性 g=(横m, 縦m, 縁からの距離m)"""
    nv, nu, _ = X.shape; du = np.linalg.norm(np.roll(X, -1, 1) - X, axis=2); du = du if closed else du[:, :-1]; dv = np.linalg.norm(np.diff(X, axis=0), axis=2); cir = du.sum(1); k = np.ones(9) / 9
    if nv > 24: cir = np.convolve(np.pad(cir, 4, 'edge'), k, 'valid')
    v = np.concatenate([[0], np.cumsum(dv.mean(1))]); s = np.linspace(-.5, .5, nu + 1)[:nu] if closed else np.linspace(-.5, .5, nu)
    U = np.repeat(s[None], nv, 0) * cir[:, None]; Vv = np.repeat(v[:, None], nu, 1); ed = np.full((nv, nu), 9.)
    if 'v0' in rim: ed = np.minimum(ed, Vv)
    if 'v1' in rim: ed = np.minimum(ed, v[-1] - Vv)
    if 'u0' in rim: ed = np.minimum(ed, U + .5 * cir[:, None])
    if 'u1' in rim: ed = np.minimum(ed, .5 * cir[:, None] - U)
    N = gn(X, closed); A = np.concatenate([X, U[..., None], Vv[..., None], ed[..., None]], 2)
    def pad(A, N, axis, end):
        A = np.swapaxes(A, 0, axis); N = np.swapaxes(N, 0, axis); A = A[::-1] if end else A; N = N[::-1] if end else N; e, n = A[0, :, :3], N[0]; t = nrm(A[0, :, :3] - A[1, :, :3]); t = nrm(t - n * (t * n).sum(-1, keepdims=True)); r = thick / 2; uvd = A[0, :, 3:5] - A[1, :, 3:5]; uvd = nrm(uvd); rows = []; nn = []
        for i in range(1, rk + 1): a = math.pi * i / rk; rows.append(np.concatenate([e + t * r * math.sin(a) - n * r * (1 - math.cos(a)), A[0, :, 3:5] + uvd * r * a, np.full((len(e), 1), -r * a)], 1)); nn.append(n)
        for i in range(1, lip + 1): q = A[min(i * (4 if len(A) > 60 else 1), len(A) - 1)]; d = np.linalg.norm(q[:, 3:5] - A[0, :, 3:5], axis=1)[:, None]; rows.append(np.concatenate([q[:, :3] - N[min(i, len(A) - 1)] * thick * (1 + (lipd * i)), A[0, :, 3:5] + uvd * (r * math.pi + d), -r * math.pi - d], 1)); nn.append(n)
        A = np.concatenate([np.stack(rows[::-1]), A]); N = np.concatenate([np.stack(nn[::-1]), N]); A = A[::-1] if end else A; N = N[::-1] if end else N; return np.swapaxes(A, 0, axis), np.swapaxes(N, 0, axis)
    n0 = 0
    for k_, ax, en in (('v0', 0, 0), ('v1', 0, 1), ('u0', 1, 0), ('u1', 1, 1)):
        if k_ in rim: b4 = len(A); A, N = pad(A, N, ax, en); n0 = len(A) - b4 if k_ == 'v0' else n0
    nv, nu, _ = A.shape; I, J = np.meshgrid(np.arange(nv - 1), np.arange(nu if closed else nu - 1), indexing='ij'); I = I.ravel(); J = J.ravel(); J2 = (J + 1) % nu; F = np.stack([I * nu + J, (I + 1) * nu + J, (I + 1) * nu + J2, I * nu + J2], 1)
    uv = A[..., 3:5].reshape(-1, 2)[F].copy()   # 面の角ごとの UV（閉じた筒の継ぎ目を直す）
    if closed: seam = J == nu - 1; full = cir[np.clip(I[seam] - n0, 0, len(cir) - 1)]; uv[seam, 2, 0] += full; uv[seam, 3, 0] += full
    return dict(v=A[..., :3].reshape(-1, 3), f=F, uv=uv, g=A[..., 3:6].reshape(-1, 3))
def mesh(v, f, g=None): v = np.asarray(v, float); return dict(v=v, f=np.asarray(f), uv=None, g=np.zeros((len(v), 3)) + (0, 0, 1) if g is None else g)
def grid(name, X, mat, w, tris, closed=False, k=3, thick=0., rim=(), lip=2, det=None, extra=(), lok=1, uv='grid', lo=None, lipd=0.):
    fl = False
    if closed:    # 面の向きを外へ（闇の面だけは前へ）
        N = gn(X, True)[1:-1]; d = N[..., 2].sum() if name == 'void' else (N * (X - X.mean(1, keepdims=True))[1:-1]).sum()
        fl = d < 0; X = X[:, ::-1] if fl else X
    k = {4: 3, 5: 4, 6: 4}.get(k, k); hi = up(X, k, closed); H = shell(hi, closed)['g'].reshape(*hi.shape[:2], 3) if det else None
    # 縁からの距離は折り返す縁だけで数える
    if det:
        E = shell(hi, closed, 1e-6, rim, 0, 1); n0 = 1 if 'v0' in rim else 0; m0 = 1 if 'u0' in rim else 0; nn = (hi.shape[0] + n0 + ('v1' in rim), hi.shape[1] + m0 + ('u1' in rim)); G = E['g'].reshape(*nn, 3)[n0:n0 + hi.shape[0], m0:m0 + hi.shape[1]]
        d = det(hi, G); hi = hi + (gn(hi, closed) * d[..., None] if d.ndim == 2 else d)
    h = shell(hi, closed, thick, rim, lip * k if lip else 0, 6, lipd / k); h['mat'] = mat; lo = shell(lo[:, ::-1] if fl else lo, closed) if lo is not None else shell(up(X, lok, closed), closed, thick, rim, min(lip, 1) if mat in ('steel', 'leather', 'dleather') else min(lip, 3), 2, lipd); PARTS.append(dict(name=name, hi=[h, *extra], lo=lo, tris=tris, w=w, uv=uv))
def spin(prof, n=24, c=(0, 0, 0), ax=(0, 1, 0), scale=(1, 1, 1), sq=1.):
    "回転体。prof: [(半径, 高さ)…]"
    p = np.array(prof, float); a = np.arange(n) * 2 * math.pi / n; ax = nrm(np.array(ax, float)); s = nrm(np.cross(ax, (0.3, .1, 1) if abs(ax[2]) < .9 else (1, 0, 0))); u = np.cross(ax, s); X = np.array(c) + (np.cos(a)[None, :, None] * s + np.sin(a)[None, :, None] * u) * p[:, 0, None, None] + ax * p[:, 1, None, None]; return X
def simple(X, mat, closed=True): h = shell(X, closed); h['mat'] = mat; fixn(h); return h
def fixn(h):
    "閉じた小物の面の向きを外へそろえる"
    c = h['v'].mean(0); a, b, d = h['v'][h['f'][:, 0]], h['v'][h['f'][:, 1]], h['v'][h['f'][:, 2]]
    if (np.cross(b - a, d - a) * (a - c)).sum() < 0: h['f'] = h['f'][:, ::-1]; h['uv'] = h['uv'][:, ::-1]
def rivet(p, n, r=.0035, mat='brass'): p = np.array(p); n = nrm(np.array(n, float)); return simple(spin([(r, -r * .4), (r * .98, r * .2), (r * .75, r * .6), (r * .4, r * .82), (1e-5, r * .9)], 12, p, n), mat)
def bar(P, wd, th, mat, n=40, m=16, nr=None, e=.6):
    "帯や棒: 中心線 P に沿って角丸断面 (wd×th)。nr は幅に直交する向き"
    C = cr(P, n); D = nrm(np.gradient(C, axis=0)); Nn = cr(nr, n) if nr is not None and np.ndim(nr) == 2 else np.repeat(np.array([nr if nr is not None else (0, 0, 1)], float), n, 0); Nn = nrm(Nn - D * (Nn * D).sum(1, keepdims=True)); S = np.cross(Nn, D); a = np.arange(m) * 2 * math.pi / m; wd = np.broadcast_to(wd, n)[:, None, None] if np.ndim(wd) < 1 else cr(wd, n)[:, None, None]; th = np.broadcast_to(th, n)[:, None, None] if np.ndim(th) < 1 else cr(th, n)[:, None, None]
    X = C[:, None] + S[:, None] * sp(np.cos(a), e)[None, :, None] * wd / 2 + Nn[:, None] * sp(np.sin(a), e)[None, :, None] * th / 2; X[0] = X[0].mean(0) + (X[0] - X[0].mean(0)) * .02; X[-1] = X[-1].mean(0) + (X[-1] - X[-1].mean(0)) * .02; return X if mat is None else simple(X, mat)

# ───────── 彫りの部品 ─────────
def cloth_d(seams=(), a=1., hem=True, seed=0.):
    "布: 細かいしわ、縫い目(横方向の位置 m)、縁の折り返し"
    def f(X, G):
        d = a * (.0011 * fb(X, 38, 3, seed) + .0010 * (ridge(X * (1, .6, 1), 55, 2, seed + 2) - .5) + .00035 * fb(X, 210, 2, seed + 4))
        for s in seams: q = G[..., 0] - s; d += .0012 * np.exp(-(q / .0045) ** 2) * (1 + .5 * np.sin(G[..., 1] * 420)) - .0016 * np.exp(-(q / .0011) ** 2) + .0006 * np.exp(-(q / .02) ** 2) * fb(X, 90, 2, 9)
        if hem: e = G[..., 2]; d += .0011 * (1 - sm(e, .012, .0145)) - .0010 * np.exp(-((e - .0145) / .0011) ** 2) + .0007 * np.exp(-((e - .010) / .008) ** 2) * fb(X, 110, 2, 3)
        return d
    return f
def leather_d(seed=0., a=1., edge=True):
    def f(X, G):
        d = a * (.0014 * fb(X, 30, 3, seed) + .0007 * fb(X, 130, 3, seed + 1)); e = G[..., 2]
        if edge: d += -.0011 * np.exp(-((e - .0085) / .0013) ** 2) - .0005 * np.exp(-((e - .0115) / .001) ** 2) - .0015 * np.clip(fb(X, 85, 2, seed + 5) - .25, 0, 1) * np.exp(-e / .006)
        return d
    return f
def steel_d(seed=0., a=1., engrave=True, notch=1.):
    "鋼: 槌目、打ち傷、縁の刃こぼれ、縁飾り"
    def f(X, G):
        d = a * (.0008 * fb(X, 34, 2, seed) - .0011 * np.clip(fb(X, 48, 2, seed + 3) - .44, 0, 1) * 2.2); e = G[..., 2]; rng = np.random.default_rng(int(seed * 10) + 5); f_ = X.reshape(-1, 3)
        for _ in range(7):    # 斬り傷
            c = f_[rng.integers(len(f_))]; n = nrm(rng.normal(size=3)); t = nrm(np.cross(n, rng.normal(size=3))); q = X - c; d -= .0013 * np.exp(-((q @ n) / .0009) ** 2) * (1 - sm(np.abs(q @ t), .008, .02))
        if engrave: d += .0010 * (1 - sm(e, .0055, .0068)) - .0007 * np.exp(-((e - .0078) / .0009) ** 2) - .0004 * np.exp(-((e - .0115) / .0007) ** 2)
        return d - notch * .003 * np.clip(fb(X, 70, 2, seed + 8) - .30, 0, 1) * np.exp(-e / .004)
    return f
def on(prof, th, y, off): return prof.P(np.asarray(th, float), np.asarray(y, float), off)
def pn(prof, th, y): cx, cz, a, b = prof(y); return nrm(np.array([np.sin(th) / a, 0., np.cos(th) / b]))

# ───────── 重み（three座標の頂点 → {骨: 重み}） ─────────
from functools import partial
def _rigid(b, P): return {b: np.ones(len(P))}
rigid = lambda b: partial(_rigid, b)
def w_hand(c, P): t = sm(-P[:, 1], -.940, -.890); return {'A' + c: 1 - t, 'H' + c: t}
def w_boot(c, P): t = sm(-P[:, 1] + .25 * np.maximum(0, P[:, 2] - .03), -.145, -.070); return {'S' + c: 1 - t, 'F' + c: t}
def w_scarf(P): h = .45 * sm(P[:, 1], 1.545, 1.62); return {'torso': 1 - h, 'head': h}
def w_leg(s): return partial(_w_leg, s)
def _w_leg(s, P):
        c = 'L' if s > 0 else 'R'; y = P[:, 1]; hip = sm(y + .25 * np.maximum(0, -.02 - (P[:, 0] * s - .088)), .90, 1.02); kn = sm(-y, -.585, -.455); an = sm(-y, -.135, -.065); r = 1 - hip; return {'torso': hip, 'T' + c: r * (1 - kn), 'S' + c: r * kn * (1 - an), 'F' + c: r * kn * an}
def w_arm(s, hand=True): return partial(_w_arm, s, hand)
def _w_arm(s, hand, P):
        c = 'L' if s > 0 else 'R'; x = P[:, 0] * s; y = P[:, 1]; u = sm(x + .35 * np.maximum(0, 1.40 - y), .085, .175); el = sm(-y, -1.215, -1.100); wr = sm(-y, -.945, -.890) * hand; return {'torso': 1 - u, 'U' + c: u * (1 - el), 'A' + c: u * el * (1 - wr), 'H' + c: u * el * wr}
def w_coat(P):
    x, y = P[:, 0], P[:, 1]; l = .97 * (1 - sm(y, .90, 1.02)); r = sm(x, -.035, .035); u = .38 * sm(np.abs(x), .115, .19) * sm(y, 1.22, 1.36); return {'torso': (1 - l) * (1 - u), 'TL': l * r, 'TR': l * (1 - r), 'UL': (1 - l) * u * (x > 0), 'UR': (1 - l) * u * (x < 0)}
def w_mantle(P): x = P[:, 0]; u = .8 * sm(np.abs(x), .085, .20); return {'torso': 1 - u, 'UL': u * (x > 0), 'UR': u * (x < 0)}
def w_hood(P): h = sm(P[:, 1] + .35 * np.maximum(0, P[:, 2]), 1.545, 1.645); return {'head': h, 'torso': 1 - h}

# ───────── 組み立て ─────────
def relax(X, closed, n):
    "細かすぎる折れ重なりをならす"
    for _ in range(n):
        A = X.copy(); A[1:-1] += (X[:-2] + X[2:] - 2 * X[1:-1]) * .22; B = np.pad(X, ((0, 0), (1, 1), (0, 0)), 'wrap' if closed else 'edge'); d = (B[:, :-2] + B[:, 2:] - 2 * X) * .22
        if not closed: d[:, [0, -1]] = 0
        X = A + d
    return X
def untuck(X, prof, k=.35):
    "手足の布: めくれて裏返った所を開く（高さと角度の並びを保つ）"
    cx, cz, _, _ = prof(X[..., 1]); d = np.stack([X[..., 0] - cx, X[..., 2] - cz], -1); R = np.linalg.norm(d, axis=-1); a = np.unwrap(np.arctan2(d[..., 0], d[..., 1]), axis=1); sg = np.sign(a[:, -1].mean() - a[:, 0].mean()); nu = a.shape[1]; st = 2 * math.pi / nu
    da = np.maximum(np.concatenate([np.diff(a, axis=1), a[:, :1] + sg * 2 * math.pi - a[:, -1:]], 1) * sg, k * st); da *= 2 * math.pi / da.sum(1, keepdims=True); a2 = np.concatenate([np.zeros((len(a), 1)), np.cumsum(da, 1)[:, :-1]], 1) * sg; a2 += (a - a2).mean(1, keepdims=True)
    y = X[..., 1]; m = (y[0] - y[-1]) / (len(y) - 1); dy = np.maximum(-np.diff(y, axis=0), k * m); dy *= (y[0] - y[-1]) / dy.sum(0); y2 = np.concatenate([y[:1], y[:1] - np.cumsum(dy, 0)]); cx, cz, _, _ = prof(y2); return np.stack([cx + np.sin(a2) * R, y2, cz + np.cos(a2) * R], -1)
def cached(name, fn):
    p = W + 'sim_' + name + '.npy'
    if os.path.exists(p): return np.load(p)
    import time; t = time.time(); X = relax(fn(), name != 'skirt', 3 if name == 'mantle' else 2)
    if name[:-1] in ('sleeve', 'trouser'): X = relax(untuck(X, (ARM if name[0] == 's' else LEG)(1 if name[-1] == 'L' else -1)), True, 1)
    np.save(p, X); print('布', name, X.shape, round(time.time() - t, 1), 's', flush=True); return X
def thg(n, a=-math.pi, b=math.pi, closed=True): return np.linspace(a, b, n + 1)[:n] if closed else np.linspace(a, b, n)

def coat():
    nu, nv = 156, 106; y = np.linspace(1.535, .985, nv); th = thg(nu); X = np.stack([TORSO.P(th, q, .011) for q in y])
    pin = np.zeros(nv); pin[:3] = 1; pin[np.abs(y - 1.015) < .012] = .9
    hi = lambda X: np.where((X[..., 1] > 1.07), .0058 + .0157 * sm(np.abs(np.arctan2(X[..., 0], X[..., 2])), 1.65, 1.8) * (1 - sm(np.abs(np.arctan2(X[..., 0], X[..., 2])), 1.9, 2.05)), np.where(np.abs(X[..., 1] - 1.012) < .045, .010, .06)); lg = [keep(LEG(q), .013) for q in (1, -1)]
    return sim(X, True, 1.10, 1.13, pin, both(*lg, keep(TORSO, .0045, hi)), steps=170, seed=2)
def skirt():
    "前で割れた上着のすそ"
    nu, nv = 196, 60; t = np.linspace(0, 1, nv); f = np.linspace(-1, 1, nu); X = []
    for q in t: th = f * (math.pi + .16 - .78 * q) + math.pi; lo = .742 - .020 * np.abs(np.sin(th)) + .040 * np.exp(-((1 - np.abs(f)) / .10) ** 2); y = 1.030 + (lo - 1.030) * q; Y = np.minimum(y, 1.02); X.append(TORSO.P(th, y, .009 + .030 * q ** 1.2 * (1 + .30 * np.sin(th * 7 + 2.4 * np.sin(th * 2 + 1))) + .006 * f * (1 - q)))
    X = np.stack(X); pin = np.zeros(nv); pin[:6] = 1; lg = [keep(LEG(q), .014) for q in (1, -1)]; su = 1.02 + .10 * t[:, None] * (1 + .5 * np.sin(f * 9 + 1))[None]
    return sim(X, False, su, 1.04, pin, both(*lg, keep(TORSO, .006)), steps=150, seed=3, bend=.12, g=.00020, amp=.004)
def sleeve(s):
    nu, nv = 60, 118; y = np.linspace(1.484, .925, nv); th = thg(nu) + (math.pi if 0 else 0); P = ARM(s); X = np.stack([P.P(th, q, .008) for q in y]); X[0] = X[0].mean(0) + (X[0] - X[0].mean(0)) * .3
    pin = np.zeros(nv); pin[:4] = 1; pin[-6:] = 1; hi = lambda X: .0050 + .025 * sm(X[..., 1], 1.115, 1.185)
    return sim(X, True, 1.13, 1.24, pin, keep(P, .003, hi), steps=160, seed=4 + s, bend=.07)
def trouser(s):
    nu, nv = 72, 176; y = np.linspace(.985, .235, nv); th = thg(nu) - s * math.pi / 2; P = LEG(s); X = np.stack([P.P(th, q, .009) for q in y]); pin = np.zeros(nv); pin[:4] = 1; pin[-4:] = 1
    sv = 1.10 + .22 * np.exp(-((y - .50) / .07) ** 2) + .20 * sm(-y, -.42, -.32); 
    def hi(X): y, a = X[..., 1], np.abs(np.arctan2(X[..., 0] - s * .088, X[..., 2])); lo_ = .024 - .0190 * (1 - sm(a, 1.25, 1.9)) - .010 * sm(-y, -.27, -.24); return np.where(y > .60, lo_ + (.016 - lo_) * sm(y, .60, .66), lo_) * (1 - sm(y, .70, .78)) + .0065 * sm(y, .70, .78)
    return sim(X, True, 1.11, sv, pin, keep(P, .003, hi), steps=170, seed=7 + s, bend=.07)
def mantle():
    nu, nv = 200, 46; th = thg(nu); t = np.linspace(0, 1, nv); X = []
    for q in t: a = .078 + .165 * q ** .8; b = .070 + .078 * q ** .85; y = 1.512 - .030 * q - .105 * q ** 2.0 - (.022 * np.cos(th) ** 2 * (1 + .3 * np.cos(th))) * q - .060 * q ** 2 * sm(-np.sin(th + .35), .1, 1.); X.append(np.stack([a * np.sin(th), y, -.014 + b * np.cos(th)], -1))
    X = np.stack(X); pin = np.zeros(nv); pin[:3] = 1
    c = both(keep(TORSO, lambda X: .034 - .024 * sm(X[..., 1], 1.39, 1.46)), keep_ball((.160, 1.375, -.006), (.070, .078, .074)), keep_ball((-.160, 1.375, -.006), (.070, .078, .074)))
    return sim(X, True, 1.0 + .18 * t[:, None] ** 1.5 * (1 + 0 * th), 1.05, pin, c, steps=150, seed=11, bend=.10, amp=.006, g=.00016)
EAR = [(s * .066, 1.822, -.030) for s in (1, -1)]
def hood_base(nu, nv):
    t = np.linspace(0, 1, nv); z = cr([-.150, -.142, -.112, -.060, .0, .055, .100, .128], nv); a = cr([.004, .058, .096, .116, .121, .117, .105, .090], nv); tp = cr([.004, .060, .100, .122, .129, .128, .119, .104], nv); bt = cr([.004, .075, .130, .165, .172, .165, .150, .132], nv); cy = cr([1.690, 1.690, 1.690, 1.690, 1.692, 1.694, 1.694, 1.690], nv); th = thg(nu); X = []
    for i in range(nv):
        c, s = np.cos(th), np.sin(th); upy = np.maximum(c, 0); x = a[i] * sp(s, .9) * (1 - .20 * upy ** 2 * sm(t[i], .55, 1)) * (1 - .22 * np.maximum(-c, 0) ** 2); y = cy[i] + np.where(c > 0, tp[i], bt[i]) * sp(c, .92); zz = z[i] + sm(t[i], .45, 1) * (.040 * upy ** 1.5 - .055 * np.maximum(-c, 0) ** 1.2); X.append(np.stack([x, y, zz], -1))
    X = np.stack(X); return X
def ears(X, h=.066, R=.054):
    X = X.copy(); m = np.zeros(X.shape[:2])
    for i, e in enumerate(EAR):
        s = 1 if i == 0 else -1; q = X - np.array(e); d = np.sqrt((q[..., 0] / 1.0) ** 2 + (q[..., 2] / 1.05) ** 2 + (q[..., 1] / 1.3) ** 2) / R; k = np.clip(1 - d, 0, 1) ** 1.45 * (X[..., 1] > 1.70); X += k[..., None] * h * nrm(np.array([s * .30, 1., -.62])) * 1.25; m = np.maximum(m, k)
    return X, m
def hood():
    nu, nv = 168, 78; X, m = ears(hood_base(nu, nv)); pin = np.zeros((nv, nu)); pin[:2] = 1; pin = np.maximum(pin, sm(m, .35, .6)); th = thg(nu); pin[-3:] = np.maximum(pin[-3:], .75); pin = np.maximum(pin, .9 * sm(-np.cos(th), .85, .97)[None] * sm(np.linspace(0, 1, nv), .45, .65)[:, None])
    t = np.linspace(0, 1, nv); su = 1.04 + .07 * np.sin(np.pi * t)[:, None] * (1 + 0 * th); sv = 1.09 + .05 * np.cos(th * 1)[None] * (1 + 0 * t[:, None])
    return sim(X, True, su, sv, pin, keep_ball((0, 1.700, -.012), (.098, .118, .112)), steps=120, seed=21, bend=.10, amp=.004, g=.00005)
def scarf(k):
    "首に巻いた布: ひだの付いた輪を重ねる"
    nv, nu = 220, 64; f = thg(nv + 1, closed=True)[:nv + 1]; f = np.linspace(0, 2 * math.pi, nv + 1); r, h, y0, tilt, ph, wd = [(.094, .034, 1.548, .016, .4, 1.0), (.106, .036, 1.512, -.020, 2.1, 1.05), (.090, .030, 1.578, -.010, 4.0, .85)][k]
    a = thg(nu); X = []
    for q in f:
        C = np.array([math.sin(q) * r * 1.02, y0 + tilt * math.sin(q + ph) - .022 * math.cos(q) * (1 if k else .7), -.008 + math.cos(q) * r * .94]); R = np.array([math.sin(q), 0, math.cos(q)]); lump = 1 + .16 * math.sin(q * 3 + ph) + .10 * math.sin(q * 7 + ph * 2); p3 = np.array([math.cos(q), math.sin(q), .3 * k]); dr = 1.2 * vn(p3 * 1.6 + 3 * k)
        fold = 1 + .20 * (np.abs(np.sin(a * 2.5 + dr * 3 + q * 1.0)) - .6) + .10 * np.sin(a * 7 + dr * 9 - q * 2)
        X.append(C + R * (np.cos(a) * .021 * wd * lump * fold)[:, None] + np.array([0, 1, 0]) * (np.sin(a) * h * wd * lump * fold)[:, None])
    X = np.stack(X); X[-1] = X[0]; return X

def glove(s, fist):
    "手袋: 指を筒で作って溶かし合わせる。戻り値は blender のオブジェクト"
    import bpy, kit; T = kit.T; o = []; wx = s * .165; ins = -s
    def tb(P, R, wide=1., side=(0, 0, 1)): o.append(kit.tube('f', [T(*p) for p in P], R, 26, 18, side=T(*side), wide=wide))
    tb([(wx, .945, -.004), (wx, .915, -.004), (wx + s * .001, .888, -.002), (wx + s * .002, .855, 0), (wx + s * .002, .826, 0), (wx + s * .001, .812, 0)], [.024, .0225, .0215, .021, .0185, .012], 1.62)
    FZ = [(.0315, .0098, 1.0), (.0108, .0103, 1.08), (-.0105, .0098, 1.0), (-.0300, .0088, .82)]
    if fist:
        hx, hy = wx + ins * .018, .912 - .098
        for z, r, l in FZ:
            z *= .98; R = .0135 + r * .92; A = [math.radians(q) for q in (128, 172, 222, 275, 325, 378, 420)]; P = [(wx + s * .004, .862, z)] + [(hx + s * -math.cos(q) * R * (1.12 if i < 2 else 1), hy + math.sin(q) * -R * (-1) * 1.0, z) for i, q in enumerate(A)]
            tb(P, [r * 1.15, r * 1.22, r * 1.12, r * 1.05, r, r * .96, r * .92, r * .72])
        tb([(wx, .893, .022), (wx + ins * .013, .868, .043), (hx + ins * .016, .842, .046), (hx + ins * .027, .822, .036), (hx + ins * .029, .806, .022)], [.014, .0145, .0122, .0112, .0085])
    else:
        for i, (z, r, l) in enumerate(FZ):
            c = (.012, .015, .019, .021)[i]; P = [(wx + s * .003, .860, z * .9), (wx + s * .004, .826, z), (wx + ins * c * .35, .826 - .030 * l, z * 1.06), (wx + ins * c * 1.15, .826 - .055 * l, z * 1.05), (wx + ins * c * 2.0, .826 - .077 * l, z * 1.0)]; tb(P, [r * 1.12, r * 1.18, r * 1.03, r * .95, r * .72])
        tb([(wx, .895, .020), (wx + ins * .010, .872, .042), (wx + ins * .018, .846, .054), (wx + ins * .021, .820, .057)], [.0135, .0140, .0115, .0082])
    h = kit.join_remesh(o, 'glove', .0011, 5); return h
def boot(s):
    import kit; T = kit.T; x = s * .088; o = []
    def tb(P, R, wide=1., **k): o.append(kit.tube('b', [T(x + s * p[0], p[1], p[2]) for p in P], R, 34, 26, side=(1, 0, 0), wide=wide, **k))
    tb([(0, .285, -.012), (0, .235, -.012), (0, .17, -.008), (0, .115, -.004), (0, .07, -.004), (0, .035, -.004)], [.053, .051, .044, .043, .041, .036], .92)          # 筒
    tb([(0, .055, -.052), (0, .062, -.03), (0, .072, .005), (.002, .064, .055), (.004, .047, .105), (.004, .036, .150), (.003, .031, .180)], [.022, .036, .043, .041, .035, .030, .017], 1.08)   # 甲
    tb([(.001, .030, -.055), (.001, .030, -.02), (.003, .029, .06), (.005, .028, .12), (.004, .028, .176)], [.026, .036, .040, .045, .026], .98, top=.8, bottom=.72)
    return kit.join_remesh(o, 'boot', .0016, 8)
def vox(o, name, mat, w, tris, fn, extra=()):
    import kit
    def f(co, no): P = np.stack([co[:, 0], co[:, 2], -co[:, 1]], 1); return fn(P)
    kit.sculpt(o, f); h = tomesh(o); h['mat'] = mat; kit.active(o); PARTS.append(dict(name=name, hi=[h, *extra], lo=None, tris=tris, w=w, uv='smart'))
def solid(name, hs, w, tris):
    "いくつかの小物をまとめて立体のまま残す"
    n = np.cumsum([0] + [len(h['v']) for h in hs]); m = mesh(np.concatenate([h['v'] for h in hs]), np.concatenate([np.concatenate([h['f'][:, [0, 1, 2]], h['f'][:, [0, 2, 3]]]) + n[i] for i, h in enumerate(hs)])); m['mat'] = hs[0]['mat']; PARTS.append(dict(name=name, hi=[m], lo=None, tris=tris, w=w, uv='smart'))
def tomesh(o):
    m = o.data; v = np.empty(len(m.vertices) * 3); m.vertices.foreach_get('co', v); v = v.reshape(-1, 3); m.calc_loop_triangles(); f = np.empty(len(m.loop_triangles) * 3, int); m.loop_triangles.foreach_get('vertices', f); return mesh(np.stack([v[:, 0], v[:, 2], -v[:, 1]], 1), f.reshape(-1, 3))

def geo():
    import bpy, kit; kit.reset(); PARTS.clear(); L = np.linspace
    # ── 布 ──
    C = cached('coat', coat); nr = np.random.default_rng(3); S_ = cached('skirt', skirt); S_[-6:, :, 1] += (.010 * fb(S_[-1], 24, 3, 1))[None] * np.linspace(0, 1, 6)[:, None]
    grid('coat', C, 'coat', w_coat, 1100, True, 4, det=cloth_d((-.18, .18), 1.0, False)); grid('skirt', S_, 'coat', w_coat, 1800, False, 4, .0045, ('v1', 'u0', 'u1'), 5, cloth_d((-.22, .22), 1.0))
    for s in (1, -1):
        c = 'L' if s > 0 else 'R'; grid('sleeve' + c, cached('sleeve' + c, lambda: sleeve(s)), 'coat', w_arm(s), 1150, True, 4, .0035, ('v1',), 3, det=cloth_d((0,), 1., False, s + 2)); grid('trouser' + c, cached('trouser' + c, lambda: trouser(s)), 'pants', w_leg(s), 1500, True, 4, det=cloth_d((0, .13 * s), 1., False, s + 5))
    X = np.stack([[(x * .098, .985 - .12 * v, z * .088) for x, z in zip(np.sin(thg(32)), np.cos(thg(32)))] for v in L(0, 1, 8)]); X[-1] = X[-1] * (.05, 1, .05); X[-2] = X[-2] * (.7, 1, .7); grid('pelvis', X, 'pants', rigid('torso'), 120, True, 3)
    M = cached('mantle', mantle); b = np.linspace(0, 1, 9) ** 1.5; e = M[-1]; notch = -.020 * np.clip(fb(e, 26, 2, 5) - .22, 0, 1) * 3 + .006 * fb(e, 55, 2, 6); M[-9:] += (nrm(M[-1] - M[-6]) * -notch[:, None])[None] * -b[:, None, None]
    grid('mantle', M, 'mantle', w_mantle, 1900, True, 4, .0045, ('v1',), 5, cloth_d((-.30, .30), .9))
    H = cached('hood', hood); grid('hood', H, 'hood', w_hood, 3300, True, 4, .006, ('v1',), 3, cloth_d((0,), .9), lipd=.8)
    # 頭巾の中の闇
    q = L(0, 1, 7); X = np.stack([H[-10].mean(0) * (0, 1, 0) + (0, 0, .046 - .045 * (1 - r ** 2)) + (H[-10] - H[-10].mean(0)) * (1, 1, .35) * max(r, .01) * 1.03 for r in q]); X = X[:, ::6]; grid('void', X, 'void', w_hood, 110, True, 1)
    for k in range(3):
        X = scarf(k); grid(f'scarf{k}', X, 'red', w_scarf, (520, 560, 400)[k], True, 3, det=lambda X, G: .0014 * fb(X, 45, 3, k) + .0011 * (ridge(X * (1, 1.6, 1), 50, 2, k + 2) - .5) + .0003 * fb(X, 220, 2))
    hair(L)
    # ── 胸当て（革の重ね板） ──
    def lame(name, y0, y1, th0, th1, o0, o1, vee, tris, mat='leather', seed=1., extra=(), th=.0055, nv=16, nu=70, keel=.004):
        t = L(0, 1, nv); X = [];
        for q in t:
            a = th0 + (th1 - th0) * q ** .8; h = L(-a, a, nu); y = y0 + (y1 - y0) * q - vee * np.exp(-(h / .55) ** 2) * (.35 + .65 * q) + .010 * (np.abs(h) / 2) ** 2; X.append(on(TORSO, h, y, o0 + (o1 - o0) * q ** 1.3 + keel * np.exp(-(h / .22) ** 2)))
        grid(name, np.stack(X), mat, rigid('torso'), tris, False, 6, th, ('v0', 'v1', 'u0', 'u1'), 2, leather_d(seed), extra)
        return np.stack(X)
    def rv(X, js, i, r=.0038, m='brass'): N = gn(X, False); return [rivet(X[i, j] + N[i, j] * .001, N[i, j], r, m) for j in js]
    ys = [(1.405, 1.272, .80, 1.42, .012, .021, .020), (1.300, 1.216, 1.55, 1.66, .0095, .021, .022), (1.244, 1.164, 1.70, 1.74, .0095, .021, .021), (1.192, 1.114, 1.76, 1.78, .0095, .021, .019), (1.140, 1.060, 1.78, 1.72, .0095, .021, .018)]
    for i, (a, b_, t0, t1, o0, o1, v) in enumerate(ys):
        X = lame(f'lame{i}', a, b_, t0, t1, o0, o1, v, 420 if i == 0 else 250, seed=i + 1.); PARTS[-1]['hi'] += rv(X, (3, 9, 60, 66) if i else (4, 65), 11)
    # 背中の革板と編み上げ
    X = np.stack([on(TORSO, math.pi + L(-.95 - .25 * q, .95 + .25 * q, 50), 1.415 - .36 * q + .012 * np.cos(L(-3, 3, 50)), .016 + .004 * np.sin(q * 3)) for q in L(0, 1, 40)]); lace = []
    for i in range(7):
        y = 1.375 - i * .042
        for sgn in (1, -1): p = [on(TORSO, math.pi + sgn * .16 * (1 - 2 * q), y - .036 * q, .022 + .003 * math.sin(q * math.pi)) for q in L(0, 1, 6)]; lace.append(bar(p, .0055, .003, 'dleather', 14, 8, nrm(np.array(p) - (0, y, 0)))); lace.append(rivet(p[0], pn(TORSO, math.pi + sgn * .16, y), .0045, 'brass'))
    grid('backplate', X, 'leather', rigid('torso'), 560, False, 6, .005, ('v0', 'v1', 'u0', 'u1'), 2, lambda X, G: leather_d(8.)(X, G) - .0030 * np.exp(-(G[..., 0] / .004) ** 2), lace)
    # ── 帯 ──
    def belt(name, y0, wd, off, tilt, mat, tris, nv=9, seed=1., extra=()):
        h = thg(150); X = np.stack([on(TORSO, h, y0 + wd * (.5 - q) + tilt * np.sin(h + .5) + .003 * np.sin(h * 3 + seed), off + .003 * np.sin(q * math.pi)) for q in L(0, 1, nv)]); grid(name, X, mat, rigid('torso'), tris, True, 5, .006, ('v0', 'v1'), 2, leather_d(seed), extra)
    def buckle(th, y, off, w, h, prof=TORSO, m='brass', tiltz=0.):
        c = on(prof, th, y, off); n = pn(prof, th, y); u = nrm(np.cross((0, 1, 0), n)); v = np.cross(n, u); ct, st = math.cos(tiltz), math.sin(tiltz); u, v = u * ct + v * st, v * ct - u * st; r = []
        P = [c + u * w * a / 2 + v * h * b_ / 2 for a, b_ in ((0, 1), (.92, .96), (1, .8), (1, 0), (1, -.8), (.92, -.96), (0, -1), (-.92, -.96), (-1, -.8), (-1, 0), (-1, .8), (-.92, .96), (0, 1))]; r.append(bar(P, .0082, .0065, m, 60, 10, n)); r.append(bar([c - u * w * .5 + n * .002, c + n * .005, c + u * w * .52 + n * .002], .0045, .004, m, 12, 8, n)); return r
    belt('sash', 1.018, .092, .0165, .0, 'sash', 520, 14, 3.)
    belt('belt', 1.022, .046, .0235, -.006, 'leather', 420, 9, 4.); solid('buckle0', buckle(.0, 1.019, .034, .050, .058), rigid('torso'), 190)
    belt('belt2', .985, .026, .030, .024, 'dleather', 300, 6, 5.); solid('buckle1', buckle(.75, .985 + .024 * math.sin(1.25), .038, .030, .036), rigid('torso'), 130)
    # 斜めの革帯
    F = [(-.078, 1.372, .3), (-.035, 1.32, .3), (.030, 1.20, .3), (.090, 1.10, .3), (.138, 1.03, .1), (.150, 1.02, -.02), (.120, 1.05, -.3), (.055, 1.17, -.3), (-.005, 1.29, -.3), (-.040, 1.372, -.3)]; P = []
    for x, y, z in F:
        cx, cz, a, b_ = TORSO(y); o = .029 - .016 * sm(y, 1.31, 1.37); P.append((x, y, z) if abs(z) < .05 else (x, y, cz + math.copysign((b_ + o) * math.sqrt(max(.02, 1 - (x / (a + o)) ** 2)), z)) if abs(z) > .15 else (x + .02, y, cz + .06))
    P = cr(P, 130); Dn = nrm(np.gradient(P, axis=0)); N = P - np.stack([0 * P[:, 0], P[:, 1], 0 * P[:, 0] - .005], 1); N[:, 1] = np.where(P[:, 1] > 1.44, .12 * sm(P[:, 1], 1.44, 1.49), 0); N = nrm(N - Dn * (N * Dn).sum(1, keepdims=True)); S = np.cross(N, Dn); X = P[None] + S[None] * (L(.5, -.5, 8) * .040)[:, None, None]
    if (gn(X, False)[4] * N).sum() < 0: X = X[::-1]
    i = 26; c0 = P[i] + N[i] * .0075; bk = [bar([c0 + S[i] * a * .027 + Dn[i] * b_ * .02 for a, b_ in ((0, 1), (.95, .95), (1, 0), (.95, -.95), (0, -1), (-.95, -.95), (-1, 0), (-.95, .95), (0, 1))], .006, .005, 'brass', 50, 10, N[i]), bar([c0 - Dn[i] * .02, c0 + N[i] * .003, c0 + Dn[i] * .021], .0045, .004, 'brass', 12, 8, N[i])]
    grid('strap', X, 'dleather', rigid('torso'), 420, False, 5, .005, ('v0', 'v1'), 2, leather_d(6., .8)); solid('buckle2', bk, rigid('torso'), 170)
    # 小袋
    for i, (th, y, w, h, d) in enumerate(((-1.22, .955, .068, .078, .036), (-1.95, .965, .056, .066, .032), (1.95, .955, .080, .070, .036))):
        c = on(TORSO, th, y, .034 + d / 2); n = pn(TORSO, th, y); u = nrm(np.cross((0, 1, 0), n)); a = L(0, math.pi, 22); f = thg(48); B = lambda a, f, k=1.: c + u * (sp(np.sin(a), .45) * sp(np.sin(f), .5))[..., None] * w / 2 * k + np.array([0, 1, 0]) * (sp(np.cos(a), .6) * (1))[..., None] * h / 2 + n * (sp(np.sin(a), .45) * sp(np.cos(f), .6))[..., None] * d / 2 * k * (1 + .25 * (1 - np.cos(a)[..., None]) * .5)
        A, Ff = np.meshgrid(a, f, indexing='ij'); X = B(A, Ff); A2, F2 = np.meshgrid(L(.35, 1.62, 26), L(-1.45, 1.45, 34), indexing='ij'); fl = B(A2, F2, 1.10) + n * .004; fl[..., 1] -= .012 * np.cos(F2) * sm(A2, 1.2, 1.6); fh = up(fl, 3, False); G = np.zeros(fh.shape[:2] + (3,)); E = np.minimum(L(1, 0, fh.shape[0])[:, None] * h * .7, .5); G[..., 2] = np.minimum(E, (1 - np.abs(L(-1, 1, fh.shape[1])))[None] * w * .6); fh = fh + gn(fh, False) * leather_d(i + 3.)(fh, G)[..., None]; fs = shell(fh, False, .004, ('v1', 'u0', 'u1'), 3, 5); fs['mat'] = 'leather'; ln = shell(fl, False, .004, ('v1', 'u0', 'u1'), 1, 2)
        grid(f'pouch{i}', X, 'dleather', rigid('torso'), 130, True, 4, det=lambda X, G: leather_d(i + 2., 1.3, False)(X, G), uv='smart'); PARTS.append(dict(name=f'flap{i}', hi=[fs, rivet(B(np.array(1.45), np.array(0.)) + n * .009, n, .006)], lo=ln, tris=110, w=rigid('torso'), uv='grid'))
    armor(L, buckle)
    pickle.dump(PARTS, open(W + 'parts.pkl', 'wb')); print('部品', len(PARTS), '高精細の三角形', sum(len(h['f']) * (h['f'].shape[1] - 2) for p in PARTS for h in p['hi']), flush=True)

def hair(L):
    r = np.random.default_rng(12); n = 0
    for s in (1, -1):
        for i in range(7):
            a = i / 6; ln = (.120, .185, .235, .165, .215, .130, .175)[i] * (.88 + .24 * r.random()) * (1 if s > 0 else .9); x = s * (.074 - .020 * a + .004 * r.random()); z = .074 + .030 * a; y = 1.715 - .016 * i + .02 * r.random(); o, q = r.random(2); w = (.011, .017, .021, .014, .018, .009, .012)[i]
            P = [(s * .104, y + .012, z - .022), (s * (.088 - .008 * a), y - .010, z + .004), (x * 1.05 - s * .004 * i, y - .34 * ln, z + .024 + .010 * o), (x * .96 - s * .010 * q, y - .68 * ln, z + .036 + .012 * o), (x * .92 + s * (.030 * o - .012), y - ln, z + .020 + .040 * q)]
            X = bar(P, [w * .7, w * 1.1, w, w * .62, .0008], [.0045, .0068, .0062, .0042, .0006], None, 29, 15, [(s * .8, 0, .6), (s * .7, 0, .7), (s * (.4 + .4 * o), 0, .9), (s * (.2 + .7 * q), 0, .7), (s * .9, 0, .3)], .9)
            grid(f'hair{n}', X, 'hair', rigid('head'), 99, True, 5, lo=X[::4, ::3], det=lambda X, G: .0011 * np.abs(np.sin(G[..., 0] * 1100 + 3.5 * vn(np.stack([G[..., 1] * 14, 0 * G[..., 1], G[..., 0] * 60], -1)))) - .0008 + .0005 * np.sin(G[..., 0] * 3100)); n += 1

def armor(L, buckle):
    import kit
    # ── 左肩の重ね肩当て ──
    c = np.array([.165, 1.428, -.006]); cap = []
    for i, (e0, e1, r0, r1, sq) in enumerate(((-.25, 1.02, .088, .096, 0), (.86, 1.42, .097, .103, .012), (1.28, 1.62, .101, .106, .040), (1.42, 1.66, .102, .107, .078))):
        nv, nu = 22 if i == 0 else 12, 64; X = []
        for q in L(0, 1, nv):
            e = e0 + (e1 - e0) * q; r = r0 + (r1 - r0) * q ** 1.5; span = 1.72 - .10 * i if i else 1.25 + .45 * sm(q, 0, .8); h = L(-span, span, nu); k = .006 * np.exp(-(h / .16) ** 2)   # 中央の稜線
            d = np.stack([np.sin(e) * np.cos(h) * 1.0, np.cos(e) + 0 * h, np.sin(e) * np.sin(h) * -.96], -1); X.append(c + d * (r + k)[:, None] * (1., .98, 1.) - np.array([0, 1, 0]) * (sq + .013 * q * np.exp(-(h / .5) ** 2))[:, None] + (.004 * i, 0, 0))
        X = np.stack(X); X = X if (gn(X, False) * (X - c)).sum() > 0 else X[:, ::-1]; N = gn(X, False); ii = nv - 4
        grid(f'pauldron{i}', X, 'steel', rigid('UL'), (520, 260, 230, 230)[i], False, 6, .0045, ('v0', 'v1', 'u0', 'u1'), 2, steel_d(i + 1.3), [rivet(X[ii, j] + N[ii, j] * .001, N[ii, j], .0048) for j in (4, 32, nu - 5)])
    # ── 籠手 ──
    for s in (1, -1):
        cc = 'L' if s > 0 else 'R'; A = ARM(s); th = thg(56) - s * math.pi / 2; y = L(1.128, .948, 34); X = np.stack([A.P(th, q, .0105 + .006 * sm(q, 1.09, 1.128) + .002 * sm(-q, -.965, -.948)) for q in y]); st = []
        for yy in (1.085, 1.030, .975): h = thg(41); h = L(-math.pi, math.pi, 41); p = A.P(h, yy, .0150); st.append(bar(p, .013, .004, 'dleather', 90, 10, nrm(p - p.mean(0)))); st += buckle(-s * 2.5, yy, .019, .016, .018, A)
        grid('bracer' + cc, X, 'leather', rigid('A' + cc), 380, True, 5, .005, ('v0', 'v1'), 2, leather_d(s + 3.), st)
        for i, (y0, y1, sp0, sp1, o0, o1) in enumerate(((1.150, 1.052, .75, 1.10, .024, .019), (1.074, 1.008, 1.12, 1.10, .0165, .0205), (1.030, .952, 1.12, 1.18, .0165, .0225))):
            X = []
            for q in L(0, 1, 14): h = L(-1, 1, 36); a = s * (math.pi / 2 - .25) + h * (sp0 + (sp1 - sp0) * q); yy = y0 + (y1 - y0) * q + (.022 * (1 - np.abs(h) ** 1.4) * (1 - q) if i == 0 else 0) - .010 * (1 - h ** 2) * q; X.append(A.P(a, yy, o0 + (o1 - o0) * q ** 1.4 + .004 * np.exp(-(h / .12) ** 2)))
            X = np.stack(X); N = gn(X, False); grid(f'vamb{cc}{i}', X, 'steel', rigid('A' + cc), 170, False, 6, .0036, ('v0', 'v1', 'u0', 'u1'), 2, steel_d(i + 4.1 + s), [rivet(X[10, j] + N[10, j] * .001, N[10, j], .0036) for j in (3, 32)])
        # 手
        def gd(P): b = fb(P, 60, 3, 1 + s); return .0007 * b + .0007 * (ridge(P * (1, 2.2, 1), 90, 2, 3) - .5) * (sm(-P[:, 1], -.93, -.85) + .4) + .0010 * sm(P[:, 1], .888, .893) * (1 - sm(P[:, 1], .902, .907))
        vox(glove(s, s < 0), 'glove' + cc, 'glove', partial(w_hand, cc), 1000 if s > 0 else 900, gd)
        X = []   # 手の甲の鋼板
        for q in L(0, 1, 12): h = L(-1, 1, 26); y_ = .900 - .064 * q - .010 * (1 - h ** 2) * q; X.append(np.stack([s * .165 + s * (.0245 + .003 * np.sin(q * 2.6) + .003 * np.exp(-(h / .25) ** 2) - .009 * np.abs(h) ** 2.5), y_ + 0 * h, h * (.029 + .008 * q) * -s], -1))
        X = np.stack(X); X = X if (gn(X, False)[..., 0].mean() * s) > 0 else X[:, ::-1]; grid('hplate' + cc, X, 'steel', rigid('H' + cc), 100, False, 6, .003, ('v0', 'v1', 'u0', 'u1'), 1, steel_d(9.2 + s, .8))
        # ── 脚 ──
        G = LEG(s); X = []
        for q in L(0, 1, 36): h = L(-1, 1, 44); y_ = .448 - .312 * q + (.030 * (1 - np.abs(h) ** 1.5) * (1 - q) ** 3 * .6) - .020 * (1 - h ** 2) * q ** 4; X.append(G.P(h * (1.42 - .22 * q), y_, .0130 + .008 * (1 - q) ** 5 + .006 * sm(q, .80, 1) + .015 * np.exp(-np.abs(h) / .22) - .004 * np.abs(h) ** 3))
        st = []
        for yy in (.395, .300, .205): p = G.P(L(-math.pi, math.pi, 41), yy, .021 if yy > .25 else .026); st.append(bar(p, .018, .005, 'dleather', 90, 10, nrm(p - p.mean(0)))); st += buckle(s * 1.9, yy, .027 if yy > .25 else .032, .020, .024, G)
        X = np.stack(X); N = gn(X, False); grid('greave' + cc, X, 'steel', rigid('S' + cc), 460, False, 6, .0042, ('v0', 'v1', 'u0', 'u1'), 2, steel_d(12.3 + s), [rivet(X[i, j] + N[i, j] * .001, N[i, j], .004) for i in (6, 18, 29) for j in (3, 40)])
        for i, yy in enumerate((.395, .300, .205)): h = L(1.25, 2 * math.pi - 1.25, 40); X = np.stack([G.P(h, yy + .010 - .020 * q, (.030, .026, .026)[i]) for q in L(0, 1, 5)]); X = X if (gn(X, False)[2] * (X[2] - X[2].mean(0))).sum() > 0 else X[:, ::-1]; grid(f'gstrap{cc}{i}', X, 'dleather', rigid('S' + cc), 90, False, 5, .004, ('v0', 'v1'), 1, leather_d(i + 2., .7), buckle(s * 1.9, yy, (.034, .030, .030)[i], .022, .026, G))
        for i, (e0, e1, r, dy, sp_) in enumerate(((-.95, .55, .066, 0., 1.15 ), (-1.22, -.46, .073, .008, 1.3), (.40, .98, .066, -.004, 1.25))):    # 膝: 中央の碗 + 上下の重ね板
            if i == 0: e0, e1 = -.74, .80
            c = np.array([s * .088, .522, -.004]); X = []
            for q in L(0, 1, 16): e = e0 + (e1 - e0) * q; h = L(-1, 1, 34) * sp_ * ((.72 + .62 * math.cos(e * 1.7) ** 2) if i == 0 else 1.); k = (.024 if i == 0 else .010) * np.exp(-np.abs(h) / .30) * np.exp(-(e / .55) ** 2 if i == 0 else 0.); R = (r + (.004 if i == 0 else -.004) + k); X.append(c + np.stack([np.sin(h) * R * .92, -math.sin(e) * (r + .012) * 1.12 + dy * -1 + 0 * h, np.cos(h) * R * math.cos(e * .42) + .003], -1))
            X = np.stack(X); X = X if gn(X, False)[..., 2].mean() > 0 else X[:, ::-1]; grid(f'knee{cc}{i}', X, 'steel', rigid('S' + cc), (240, 130, 130)[i], False, 6, .004, ('v0', 'v1', 'u0', 'u1'), 2, steel_d(15.4 + i + 3 * s), [])
        X = np.stack([G.P(L(1.1, 2 * math.pi - 1.1, 40), .500 + .011 - .022 * q, .026) for q in L(0, 1, 5)]); X = X if (gn(X, False)[2] * (X[2] - X[2].mean(0))).sum() > 0 else X[:, ::-1]; grid('kstrap' + cc, X, 'dleather', rigid('S' + cc), 90, False, 5, .004, ('v0', 'v1'), 1, leather_d(3., .7))
        # 靴
        def bd(P, s=s): x, y, z = P[:, 0] - s * .088, P[:, 1], P[:, 2]; so = 1 - sm(y, .0215, .0235); w_ = np.exp(-((y - .095 - .25 * np.maximum(0, z)) / .040) ** 2) + .7 * np.exp(-((z - .098) / .022) ** 2) * sm(y, .035, .05) + .5 * sm(y, .16, .20); return .0030 * so - .0016 * np.exp(-((y - .025) / .0012) ** 2) + .0012 * fb(P, 34, 3, s + 2) + w_ * (.0034 * (ridge(P * (.7, 1.9, 1.2), 26, 2, s + 6) - .5) + .0012 * fb(P * (.6, 2, 1), 60, 2, 4)) + .0013 * (1 - sm(np.abs(z - .118 + 1.1 * np.maximum(0, y - .03)), .0, .002)) * -1 * sm(y, .028, .034) + .0012 * sm(-(z + 1.0 * np.abs(y - .05)), -.0, .002) * (y < .11) * (z < -.02)
        o = boot(s); import numpy as _n; m = o.data; co = np.empty(len(m.vertices) * 3); m.vertices.foreach_get('co', co); co = co.reshape(-1, 3); co[:, 2] = np.maximum(co[:, 2], .002 + .004 * sm(-co[:, 1], .14, .19)); arch = np.exp(-((-co[:, 1] - .025) / .022) ** 2) * (1 - sm(co[:, 2], .010, .022)); co[:, 2] += .010 * arch; m.vertices.foreach_set('co', co.ravel()); m.update()
        ex = []
        for yy, zz, o_ in ((.105, .0, .012), (.245, -.012, .013)): h = L(0, 2 * math.pi, 41); p = np.stack([s * .088 + np.sin(h) * (.042 + (yy > .2) * .008 + .004), yy + .016 * np.cos(h) * (yy < .2), zz + np.cos(h) * (.047 + (yy > .2) * .008 + .003)], -1); ex.append(bar(p, .017, .006, 'dleather', 90, 10, nrm(p - p.mean(0))))
        vox(o, 'boot' + cc, 'boot', partial(w_boot, cc), 900, bd, ex)
# ───────── 組み立てて見る ─────────
def bmesh_(name, hs, mats, off=(0, 0, 0)):
    "複数の部品を 1 つのメッシュに（three → blender 座標）。属性 P0,g,m(ao,出っ張り,部品番号)"
    import bpy
    V = np.concatenate([h['v'] + off_ for h, off_ in zip(hs, np.broadcast_to(off, (len(hs), 3)))]); m = bpy.data.meshes.new(name); n = np.cumsum([0] + [len(h['v']) for h in hs]); Vb = np.stack([V[:, 0], -V[:, 2], V[:, 1]], 1)
    lt = np.concatenate([np.full(len(h['f']), h['f'].shape[1]) for h in hs]); li = np.concatenate([(h['f'] + n[i]).ravel() for i, h in enumerate(hs)]); ls = np.concatenate([[0], np.cumsum(lt)[:-1]])
    m.vertices.add(len(Vb)); m.vertices.foreach_set('co', Vb.ravel()); m.loops.add(len(li)); m.loops.foreach_set('vertex_index', li); m.polygons.add(len(lt)); m.polygons.foreach_set('loop_start', ls); m.polygons.foreach_set('material_index', np.concatenate([np.full(len(h['f']), mats.index(h['mat']) if mats else 0) for h in hs])); m.update(calc_edges=True); m.shade_smooth()
    for k in ('P0', 'g', 'm'):
        if all(k in h for h in hs): a = m.attributes.new(k, 'FLOAT_VECTOR', 'POINT'); a.data.foreach_set('vector', np.concatenate([h[k] for h in hs]).ravel())
    o = bpy.data.objects.new(name, m); bpy.context.collection.objects.link(o); return o
VIEWS = dict(front=((0, .0, .93), (0, -5.2, 1.15), 22, (560, 1000)), quarter=((0, 0, .93), (2.7, -4.4, 1.25), 22, (560, 1000)), back=((0, 0, .93), (-1.6, 4.9, 1.3), 22, (560, 1000)), top=((0, 0, 1.45), (.75, -1.9, 1.6), 24, (800, 800)), legs=((0, 0, .32), (.9, -1.9, .6), 24, (700, 800)), side=((0, 0, .93), (5.2, 0, 1.1), 22, (560, 1000)), hand=((-.16, 0, .9), (-.8, -1.0, 1.0), 20, (700, 700)), handi=((0, 0, .86), (.0, -1.5, .9), 24, (900, 500)), topb=((0, 0, 1.45), (-.75, 1.9, 1.7), 24, (800, 800)))
ORI = dict(torso=(0, .98, 0), head=(0, 1.635, .03))
for s_, c_ in ((1, 'L'), (-1, 'R')): ORI.update({'T' + c_: (s_ * .088, .96, 0), 'S' + c_: (s_ * .088, .52, 0), 'F' + c_: (s_ * .088, .10, 0), 'U' + c_: (s_ * .165, 1.432, -.005), 'A' + c_: (s_ * .165, 1.157, -.005), 'H' + c_: (s_ * .165, .912, -.005)})
BONES = ['torso', 'head', 'TL', 'SL', 'FL', 'TR', 'SR', 'FR', 'UL', 'AL', 'HL', 'UR', 'AR', 'HR']; PAR = dict(head='torso', TL='torso', TR='torso', UL='torso', UR='torso', SL='TL', SR='TR', FL='SL', FR='SR', AL='UL', AR='UR', HL='AL', HR='AR')
def rot(ax, deg): a = math.radians(deg); c, s = math.cos(a), math.sin(a); return np.array(dict(x=[[1, 0, 0], [0, c, -s], [0, s, c]], y=[[c, 0, s], [0, 1, 0], [-s, 0, c]], z=[[c, -s, 0], [s, c, 0], [0, 0, 1]])[ax], float)
def world(pose):
    M = {}
    for b in BONES:
        R = np.eye(3)
        for ax, d in pose.get(b, ()): R = R @ rot(ax, d)
        o = np.array(ORI[b], float)
        if b in PAR: Rp, tp = M[PAR[b]]; M[b] = (Rp @ R, Rp @ o + tp - Rp @ R @ o)
        else: M[b] = (R, o - R @ o)
    return M
def skin(v, w, M):
    r = 0; tot = 0
    for b, k in w(v).items(): R, t = M[b]; r = r + (v @ R.T + t) * k[:, None]; tot = tot + k
    return r / tot[:, None]
APOSE = dict(UL=[('z', 24)], UR=[('z', -24)], TL=[('z', 4)], TR=[('z', -4)], AL=[('x', -14)], AR=[('x', -14)])
def clay(names):
    import bpy, kit; kit.reset(); P = pickle.load(open(W + 'parts.pkl', 'rb')); hs = [h for p in P for h in p['hi']]; M = world(APOSE)
    for p in P:
        for h in p['hi']: h['v'] = skin(h['v'], p['w'], M)
    ms = sorted({h['mat'] for h in hs}); o = bmesh_('hi', hs, ms); C = dict(steel=(.35, .36, .38), leather=(.10, .055, .03), dleather=(.05, .035, .025), red=(.14, .012, .014), hair=(.16, .012, .015), void=(0, 0, 0), brass=(.35, .22, .08), pants=(.05, .05, .055), boot=(.06, .04, .03), glove=(.06, .04, .03))
    for k in ms: m = bpy.data.materials.new(k); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*C.get(k, (.035, .045, .08)), 1); b.inputs['Roughness'].default_value = .45 if k == 'steel' else .8; b.inputs['Metallic'].default_value = float(k in ('steel', 'brass')); o.data.materials.append(m)
    for n in names: t, c, f, sz = VIEWS[n]; kit.preview(W + f'clay_{n}.png', t, c, f, sz, 12, 5.)
# ───────── 質感 ─────────
def mats(names):
    import kit
    class M(kit.Nodes):
        def __init__(s, name):
            super().__init__(name); at = lambda k: s.n('ShaderNodeAttribute', attribute_name=k).outputs['Vector']; s.co = at('P0'); s.gv = at('g'); x = s.n('ShaderNodeSeparateXYZ', {0: s.gv}).outputs; s.u, s.v, s.e = x[0], x[1], x[2]; x = s.n('ShaderNodeSeparateXYZ', {0: at('m')}).outputs; s.oc, s.cv, s.rn = x[0], x[1], x[2]; s.y = s.n('ShaderNodeSeparateXYZ', {0: s.co}).outputs[2]; s.HH = None
        def vec(s, su, sv, sw=0.): return s.n('ShaderNodeVectorMath', {0: s.gv, 1: (su, sv, sw)}, operation='MULTIPLY').outputs[0]
        def pv(s, a, b, c): return s.n('ShaderNodeVectorMath', {0: s.co, 1: (a, b, c)}, operation='MULTIPLY').outputs[0]
        def add(s, h, k): h = s.math('MULTIPLY', h, k); s.HH = h if s.HH is None else s.math('ADD', s.HH, h)
        def mul(s, *a):
            r = a[0]
            for b in a[1:]: r = s.math('MULTIPLY', r, b)
            return r
        def inv(s, a): return s.math('SUBTRACT', 1., a)
        def band(s, a, b, w=.0008): return s.mul(s.ramp(s.e, a - w, a), s.ramp(s.e, b, b + w, 1., 0.))
        def fin(s, col, r, mt=0., k=.5): s.bump(s.HH, .001, 1.); return s.done(col, r, mt, s.oc, k)
        def mud(s, col, r, top=.30, amt=.8):
            f = s.mul(s.ramp(s.math('ADD', s.y, s.math('MULTIPLY', s.noise(9, 5), -.30)), -.13, top - .13, 1., 0.), s.ramp(s.noise(26, 6, .65), .38, .62), amt); g = s.noise(160, 4); return s.mix(f, col, s.mix(g, (.050, .037, .025), (.105, .082, .058))), s.mix(f, (r,) * 3 if isinstance(r, float) else r, (.95,) * 3)
    def cloth(name, base, fade, dust=(.12, .115, .11), trim=True, thread=1., mudt=.42):
        s = M(name); big = s.noise(5, 5, .6); mid = s.noise(24, 5, .6); warp = s.noise(1., 3, .6, s.vec(620, 26)); weft = s.noise(1., 3, .6, s.vec(26, 620)); tw = s.math('SINE', s.math('MULTIPLY', s.math('ADD', s.u, s.v), 1350.))
        c = s.mix(s.ramp(big, .36, .66), base, fade); c = s.mix(s.mul(s.ramp(mid, .35, .7), .45), c, tuple(q * .55 for q in base)); t = s.math('ADD', s.math('MULTIPLY', warp, .5), s.math('MULTIPLY', weft, .5)); c = s.mix(.75, c, s.mix(s.ramp(t, .36, .64), (.62, .62, .62), (1.35, 1.35, 1.35)), 'MULTIPLY')
        c = s.mix(s.mul(s.ramp(s.cv, .66, .98), s.ramp(mid, .35, .65), .42), c, dust); c = s.mix(s.mul(s.ramp(s.cv, .08, .40, 1., 0.), .50), c, tuple(q * .30 for q in base))
        c = s.mix(s.mul(s.ramp(s.noise(13, 6, .7, distort=.6), .60, .70), .5), c, (.030, .024, .018))    # しみ
        if trim:
            wear = s.ramp(s.noise(60, 5, .7), .40, .56, .15, 1.); d = s.math('SINE', s.math('MULTIPLY', s.math('SUBTRACT', s.u, s.math('MULTIPLY', s.v, 1.)), 1900.)); zz = s.math('ABSOLUTE', s.math('SINE', s.math('MULTIPLY', s.math('ADD', s.u, s.v), 262.))); zz = s.math('ADD', .0225, s.math('MULTIPLY', zz, .0065)); wv = s.ramp(s.math('ABSOLUTE', s.math('SUBTRACT', s.e, zz)), .0007, .0014, 1., 0.); b = s.math('MAXIMUM', s.math('MAXIMUM', s.band(.0165, .0195), s.band(.0320, .0332)), wv); b = s.mul(b, wear); c = s.mix(b, c, s.mix(s.ramp(d, -1, 1), (.060, .038, .015), (.150, .100, .042))); s.add(s.mul(b, s.ramp(d, -1, 1, .3, 1.)), 1.1)
            fr = s.mul(s.ramp(s.e, .0, .010, 1., 0.), s.ramp(s.noise(75, 4, .7), .42, .6)); c = s.mix(s.mul(fr, .7), c, dust)
        if name == 'hood': c = s.mix(s.ramp(s.e, -.022, -.004, 1., 0.), c, (.0006, .0006, .0008))
        s.add(t, 1.5 * thread); s.add(tw, .05 * thread); s.add(s.noise(130, 5, .65), 1.0); c, r = s.mud(c, .88, mudt, .75); return s.fin(c, r)
    def leather(name, base, dark, worn, stitch=True, mudt=.0, gloss=.52, sc=150):
        s = M(name); d = s.noise(30, 3); vv = s.n('ShaderNodeVectorMath', {0: s.co, 1: s.n('ShaderNodeVectorMath', {0: s.n('ShaderNodeTexNoise', {'Vector': s.co, 'Scale': 60., 'Detail': 3.}).outputs['Color'], 1: (.012, .012, .012)}, operation='MULTIPLY').outputs[0]}, operation='ADD').outputs[0]; cr_ = s.ramp(s.voronoi(sc, 'DISTANCE_TO_EDGE', vv)[0], .0, .09, 1., 0.); cr_ = s.mul(cr_, s.ramp(s.noise(11, 4), .46, .66, .05, .8)); big = s.noise(9, 6, .65); fine = s.noise(260, 4, .7)
        c = s.mix(s.ramp(big, .34, .66), dark, base); c = s.mix(s.mul(s.ramp(s.noise(15, 6, .7), .54, .74), .30), c, worn); c = s.mix(.5, c, s.mix(s.ramp(fine, .3, .7), (.55, .55, .55), (1.45, 1.45, 1.45)), 'MULTIPLY'); c = s.mix(s.mul(cr_, .7), c, tuple(q * .3 for q in dark))
        ew = s.math('MAXIMUM', s.mul(s.ramp(s.cv, .70, .97), s.ramp(s.noise(22, 5, .7), .40, .62), .7), s.mul(s.ramp(s.e, -.002, .0055, 1., 0.), s.ramp(s.noise(55, 5, .7), .38, .58))); c = s.mix(s.mul(ew, .85), c, worn); c = s.mix(s.mul(s.ramp(s.cv, .05, .38, 1., 0.), .6), c, tuple(q * .25 for q in dark))
        scr = s.mul(s.ramp(s.noise(1., 2, .5, s.pv(30, 30, 420)), .66, .70), s.ramp(s.noise(14, 3), .5, .6)); c = s.mix(s.mul(scr, .6), c, worn)
        if stitch: dd = s.ramp(s.math('SINE', s.math('MULTIPLY', s.math('ADD', s.u, s.v), 1050.)), .0, .3); b = s.mul(s.band(.0112, .0128), dd); c = s.mix(s.mul(b, s.ramp(s.noise(35, 4), .35, .5)), c, (.115, .082, .046)); s.add(b, 1.4)
        s.add(cr_, -.9); s.add(s.noise(120, 5, .7), 1.6); s.add(fine, .5); s.add(scr, -.5); r = s.mix(s.ramp(big, .3, .7), (gloss + .18,) * 3, (gloss - .04,) * 3); r = s.mix(ew, r, (.72,) * 3)
        if mudt: c, r = s.mud(c, r, mudt, .42)
        return s.fin(c, r)
    def metal(name, base, dark, rust, trim=None, r0=.40, hl=(.40, .395, .385)):
        s = M(name); big = s.noise(11, 6, .65); fine = s.noise(210, 4, .7); sc = 0.
        for k, (a, b, c_) in enumerate(((26, 40, 640), (600, 60, 38), (420, 90, 420))): q = s.ramp(s.noise(1., 2, .5, s.pv(a, b, c_)), .665, .70); q = s.mul(q, s.ramp(s.noise(16 + k * 3, 3), .46, .6)); sc = q if k == 0 else s.math('MAXIMUM', sc, q)
        c = s.mix(s.ramp(big, .32, .68), dark, base); c = s.mix(.45, c, s.mix(s.ramp(fine, .3, .7), (.6, .6, .6), (1.4, 1.4, 1.4)), 'MULTIPLY'); tm = None
        if trim: tm = s.mul(s.ramp(s.e, .0058, .0066, 1., 0.), s.ramp(s.noise(50, 5, .7), .36, .52)); 
        hi = s.mul(s.ramp(s.cv, .57, .82), s.ramp(s.noise(38, 4, .7), .30, .5)); c = s.mix(s.mul(hi, .8), c, hl); c = s.mix(s.mul(sc, .5), c, tuple(q * .85 for q in hl))
        if trim: c = s.mix(s.mul(tm, .9), c, s.mix(fine, tuple(q * .45 for q in trim), trim))
        rs = s.math('MAXIMUM', s.mul(s.ramp(s.cv, .18, .44, 1., 0.), s.ramp(s.noise(28, 5, .7), .34, .6)), s.mul(s.ramp(s.noise(17, 7, .72, distort=.4), .585, .68), .9)); c = s.mix(s.mul(rs, .85), c, s.mix(s.noise(140, 4), rust, tuple(q * .35 for q in rust)))
        s.add(fine, .5); s.add(sc, -.7); s.add(rs, .5); s.add(s.noise(75, 4), .9); r = s.mix(s.ramp(s.noise(20, 5, .65), .35, .68), (r0,) * 3, (r0 + .24,) * 3); r = s.mix(rs, r, (.86,) * 3); r = s.mix(s.mul(hi, .7), r, (r0 - .05,) * 3); mt = s.math('SUBTRACT', 1., s.mul(rs, .75)); return s.fin(c, r, mt, .55)
    def blade(name):
        s = M(name); x = s.n('ShaderNodeSeparateXYZ', {0: s.co}).outputs[0]; w = s.noise(1., 5, .6, s.pv(60, 60, 9), 1.8); fold = s.ramp(s.math('SINE', s.math('MULTIPLY', w, 46.)), -.8, .8); big = s.noise(9, 6, .7); fine = s.noise(1., 3, .6, s.pv(700, 700, 40)); c = s.mix(fold, (.200, .205, .215), (.330, .335, .345)); c = s.mix(s.ramp(big, .34, .62, .7, 0.), c, (.070, .068, .070)); c = s.mix(s.mul(s.ramp(fine, .5, .7), .4), c, (.42, .42, .42)); ed = s.ramp(s.cv, .62, .95); c = s.mix(s.mul(ed, .8), c, (.58, .58, .57)); st = s.mul(s.ramp(s.noise(24, 6, .75, distort=.5), .57, .68), .75); c = s.mix(st, c, (.055, .030, .019)); s.add(fold, .22); s.add(fine, .5); s.add(st, -.6)
        r = s.mix(fold, (.40,) * 3, (.30,) * 3); r = s.mix(s.ramp(big, .34, .62, .8, 0.), r, (.58,) * 3); r = s.mix(st, r, (.8,) * 3); return s.fin(c, r, s.math('SUBTRACT', 1., s.mul(st, .6)))
    def hair(name):
        s = M(name); st = s.noise(1., 4, .6, s.vec(1500, 9)); c = s.mix(s.ramp(st, .32, .68), (.013, .002, .0026), (.088, .0095, .011)); c = s.mix(s.mul(s.ramp(s.v, .02, .10, 1., 0.), .75), c, (.012, .003, .004)); s.add(st, 2.2); return s.fin(c, .50)
    def void(name): s = M(name); s.add(s.noise(1), 0.); return s.fin((0., 0., 0.), 1.)
    mk = dict(coat=lambda: cloth('coat', (.0085, .0115, .0205), (.0200, .0250, .0365), (.050, .052, .056)), hood=lambda: cloth('hood', (.0062, .0078, .0135), (.0145, .0175, .0250), (.044, .045, .048)), mantle=lambda: cloth('mantle', (.0068, .0088, .0155), (.0165, .0200, .0290), (.047, .048, .052)), pants=lambda: cloth('pants', (.0125, .0120, .0125), (.029, .027, .026), (.060, .055, .050), False, mudt=.62), sash=lambda: cloth('sash', (.050, .010, .011), (.095, .024, .022), (.13, .08, .07), False), red=lambda: cloth('red', (.060, .0055, .0075), (.130, .017, .018), (.21, .075, .065), False, 1.2),
        leather=lambda: leather('leather', (.042, .0215, .012), (.018, .010, .0065), (.120, .072, .040)), dleather=lambda: leather('dleather', (.034, .021, .014), (.012, .008, .006), (.130, .085, .052), gloss=.48), glove=lambda: leather('glove', (.036, .023, .016), (.014, .010, .008), (.125, .083, .052), False, sc=190), boot=lambda: leather('boot', (.034, .021, .014), (.012, .0085, .007), (.110, .074, .046), False, .22, sc=130),
        steel=lambda: metal('steel', (.235, .240, .250), (.095, .097, .105), (.085, .042, .020), (.215, .140, .052)), steel2=lambda: metal('steel2', (.150, .150, .155), (.050, .050, .055), (.060, .032, .018)), blade=lambda: blade('blade'), brass=lambda: metal('brass', (.300, .205, .090), (.120, .078, .032), (.050, .036, .022), r0=.42, hl=(.42, .30, .14)), hair=lambda: hair('hair'), void=lambda: void('void'))
    return [mk[n]() for n in names]

# ───────── 遮蔽と出っ張りを頂点へ ─────────
def curv(h):
    v = h['v']; f = h['f']; n = len(v); a = np.concatenate([f[:, i] for i in range(f.shape[1])]); b = np.concatenate([np.roll(f, -1, 1)[:, i] for i in range(f.shape[1])]); a, b = np.concatenate([a, b]), np.concatenate([b, a]); dg = np.bincount(a, minlength=n) + 1e-9
    N = np.zeros((n, 3)); t = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    for i in range(f.shape[1]):
        for k in range(3): N[:, k] += np.bincount(f[:, i], t[:, k], n)
    N = nrm(N); s = v; out = 0
    for it in range(1, 13):
        s = np.stack([np.bincount(a, s[b, k], n) for k in range(3)], 1) / dg[:, None]
        if it in (3, 12): d = ((v - s) * N).sum(1); out = out + d / (.00022 if it == 3 else .0007)
    return .5 + .5 * np.tanh(out * .45)
def vnorm(h):
    f = h['f']; n = len(h['v']); v = h['v']; t = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]]); N = np.zeros((n, 3))
    for i in range(f.shape[1]):
        for k in range(3): N[:, k] += np.bincount(f[:, i], t[:, k], n)
    return nrm(N)
def attr():
    "粗い格子に光線を飛ばして遮蔽を求め、高精細の頂点へ配る"
    import time, bpy; from mathutils.bvhtree import BVHTree; from mathutils import Vector
    P = pickle.load(open(W + 'parts.pkl', 'rb')); M = world(APOSE); r = np.random.default_rng(1); T0 = time.time(); V = []; F = []; n = 0
    for p in P:
        q = p['lo']
        if q is None: h = p['hi'][0]; key = np.unique(np.floor(h['v'] / .004).astype(int), axis=0, return_inverse=True)[1].ravel(); c = np.bincount(key); v = np.stack([np.bincount(key, h['v'][:, k]) / c for k in range(3)], 1); f = key[h['f']]; f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])]
        else: v, f = q['v'], q['f']
        V.append(skin(v, p['w'], M)); F += (f + n).tolist(); n += len(v)
    B = BVHTree.FromPolygons(np.concatenate(V).tolist(), F); nd = 20; g = (np.arange(nd) + .5) / nd; ph = np.arange(nd) * 2.39996; D = np.stack([np.sqrt(g) * np.cos(ph), np.sqrt(g) * np.sin(ph), np.sqrt(1 - g)], 1); print('BVH', len(F), round(time.time() - T0), flush=True); tot = 0
    for p in P:
        for h in p['hi']:
            x = skin(h['v'], p['w'], M); N = vnorm(dict(v=x, f=h['f'])); key = np.unique(np.concatenate([np.floor(x / .006), np.round(N * 1.0)], 1).astype(int), axis=0, return_inverse=True)[1].ravel(); c = np.bincount(key).astype(float); av = lambda a: np.stack([np.bincount(key, a[:, k]) / c for k in range(3)], 1); cx, cn = av(x), nrm(av(N)); a = nrm(np.cross(cn, np.where(np.abs(cn[:, 1:2]) < .9, (0, 1, 0), (1, 0, 0)))); b = np.cross(cn, a); o = (cx + cn * .0045).tolist(); ao = np.zeros(len(cx)); tot += len(cx)
            for d in D:
                R = (a * d[0] + b * d[1] + cn * d[2]).tolist(); ao += [1. if (q := B.ray_cast(Vector(o_), Vector(r_), .18)[3]) is None else min(1., (q / .18) ** .6 * .8) for o_, r_ in zip(o, R)]
            ao = (ao / nd)[key]; f = h['f']; e0 = f.ravel(); e1 = np.roll(f, -1, 1).ravel(); dg = np.bincount(e0, minlength=len(x)) + 1.
            for _ in range(8): ao = (ao + np.bincount(e0, ao[e1], len(x))) / dg
            h['P0'] = np.stack([h['v'][:, 0], -h['v'][:, 2], h['v'][:, 1]], 1).astype('f4'); h['m'] = np.stack([(.08 + .92 * ao) * (h['mat'] != 'void'), curv(h), np.full(len(x), r.random())], 1).astype('f4')
    print('遮蔽', tot, '点', round(time.time() - T0), 's', flush=True); pickle.dump(P, open(W + 'parts2.pkl', 'wb'))
def names_(P): return sorted({h['mat'] for p in P for h in p['hi']})
def look(names):
    import kit; kit.reset(); P = pickle.load(open(W + 'parts2.pkl', 'rb')); M = world(APOSE); hs = []
    for p in P:
        for h in p['hi']: h['v'] = skin(h['v'], p['w'], M); hs.append(h)
    ms = names_(P); o = bmesh_('hi', hs, ms); [o.data.materials.append(m.m) for m in mats(ms)]
    for n in names: t, c, f, sz = VIEWS[n]; kit.preview(W + f'look_{n}.png', t, c, f, sz, 14, 5.)

# ───────── 軽いモデルと焼き付け ─────────
DENS = dict(hood=1.25, scarf0=1.25, scarf1=1.25, scarf2=1.2, lame0=1.2, lame1=1.2, pelvis=.3, void=.12, trouserL=.85, trouserR=.85, backplate=.9, coat=.75)
TRI = .86
def lows(P, exp):
    import bpy, kit; L = []
    for i, p in enumerate(P):
        off = exp[i]
        if p['lo'] is None: h = p['hi'][0]; o = bmesh_(p['name'], [dict(v=h['v'], f=h['f'], mat=0)], None, off)
        else:
            q = p['lo']; o = bmesh_(p['name'], [dict(v=q['v'], f=q['f'], mat=0)], None, off); uv = o.data.uv_layers.new(name='UVMap'); uv.data.foreach_set('uv', q['uv'].reshape(-1).astype('f4'))
        n = sum(len(f.vertices) - 2 for f in o.data.polygons); kit.active(o); m = o.modifiers.new('t', 'TRIANGULATE'); d = o.modifiers.new('d', 'DECIMATE'); d.ratio = min(1, TRI * p['tris'] / n); kit.apply_mods(o)
        if p['uv'] == 'smart': kit.active(o); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(72), island_margin=.01); bpy.ops.object.mode_set(mode='OBJECT')
        me = o.data; u = np.empty(len(me.loops) * 2, 'f4'); me.uv_layers[0].data.foreach_get('uv', u); u = u.reshape(-1, 3, 2).astype(float); co = np.empty(len(me.vertices) * 3, 'f4'); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3); vi = np.empty(len(me.loops), int); me.loops.foreach_get('vertex_index', vi); t = co[vi].reshape(-1, 3, 3)
        ar = np.linalg.norm(np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]), axis=1).sum(); e1, e2 = u[:, 1] - u[:, 0], u[:, 2] - u[:, 0]; au = np.abs(e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]).sum(); u *= math.sqrt(ar / au) * DENS.get(p['name'], 1.); u[..., 0] *= dict(blade=2.7, grip=1.6).get(p['name'], 1.); me.uv_layers[0].name = 'UVMap'; me.uv_layers[0].data.foreach_set('uv', u.ravel().astype('f4')); a = me.attributes.new('part', 'INT', 'POINT'); a.data.foreach_set('value', np.full(len(me.vertices), i)); L.append(o)
    o = L[0]; kit.active(o, L); bpy.ops.object.join(); o.name = 'hero_low'; bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.pack_islands(udim_source='CLOSEST_UDIM', rotate=True, scale=True, margin_method='FRACTION', margin=.0025, shape_method='CONCAVE'); bpy.ops.object.mode_set(mode='OBJECT'); o.data.shade_smooth(); print('軽いモデル', len(o.data.polygons), '三角形', flush=True); return o
def bake(px, name='hero'):
    import bpy, kit; kit.reset(); P = pickle.load(open(W + ('parts2.pkl' if name == 'hero' else 'sword.pkl'), 'rb')); exp = np.array([((i % 9) * 1.3, (i // 9) * 1.6 - 7, 0.) for i in range(len(P))]); lo = lows(P, exp); me = lo.data
    co = np.empty(len(me.vertices) * 3, 'f4'); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3); no = np.empty_like(co); me.vertices.foreach_get('normal', no.ravel()) if 0 else None; no = np.array([v.normal[:] for v in me.vertices]); vi = np.empty(len(me.loops), int); me.loops.foreach_get('vertex_index', vi); uv = np.empty(len(me.loops) * 2, 'f4'); me.uv_layers[0].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2); part = np.empty(len(me.vertices), 'i4'); me.attributes['part'].data.foreach_get('value', part)
    v3 = np.stack([co[:, 0], co[:, 2], -co[:, 1]], 1) - exp[part]; n3 = np.stack([no[:, 0], no[:, 2], -no[:, 1]], 1); np.savez(W + name + '_low.npz', v=v3, n=n3, vi=vi, uv=uv, part=part); q = uv.reshape(-1, 3, 2); e1, e2 = q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]; print('UV 充填率', np.abs(e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]).sum() / 2, flush=True)
    hs = [h for p in P for h in p['hi']]; off = [exp[i] for i, p in enumerate(P) for h in p['hi']]; ms = names_(P); hi = bmesh_('hi', hs, ms, off); N = mats(ms); [hi.data.materials.append(m.m) for m in N]; hs = P = None
    kit.bake(lo, hi, N, W + name, px, .009, 4); print('焼き付け 済')

# ───────── 剣 ─────────
def sword():
    PARTS.clear(); L = np.linspace; nv, nu = 150, 48; y = L(1.15, .045, nv); a = thg(nu) ; X = []
    for q in y:
        t = (1.15 - q); w = (.0415 - .0135 * (q / 1.15)) * min(1, (t / .085 + 1e-3)) ** .62 / 2; th = .0062 - .0028 * (q / 1.15); full = .55 * sm(-q, -.74, -.60); c = np.sin(a); pr = (1 - np.abs(c)) ** .82; pr = pr * (1 - full * np.exp(-(c / .26) ** 4)); X.append(np.stack([c * w, q + 0 * a, np.sign(np.cos(a)) * pr * th / 2 * min(1, t / .02 + .15)], -1))
    X = np.stack(X)
    def det(X, G):
        e = sm(np.abs(X[..., 0]) / (np.abs(X[..., 0]).max(1, keepdims=True) + 1e-6), .80, 1.); n = np.clip(fb(np.stack([X[..., 1] * 34, 3 * np.sign(X[..., 0]), 0 * X[..., 0]], -1), 1, 3, 2) - .34, 0, 1) * 1.6; D = np.zeros(X.shape); D[..., 0] = -np.sign(X[..., 0]) * e * (n * .0042 + .0004 * np.abs(fb(X, 160, 2, 3))) * sm(X[..., 1], .10, .2); return D + gn(X, True) * (.00022 * fb(X * (1, .4, 1), 60, 3, 4))[..., None]
    grid('blade', X, 'blade', rigid('torso'), 520, True, 4, det=det)
    P = [(-.098, .062, 0), (-.070, .050, 0), (-.030, .044, 0), (0, .043, 0), (.030, .044, 0), (.070, .050, 0), (.098, .062, 0)]; ex = [simple(spin([(1e-4, -.0125), (.0085, -.0115), (.0115, -.009), (.0115, .009), (.0085, .0115), (1e-4, .0125)], 24, (0, .045, 0), (0, 0, 1)), 'brass')]
    grid('guard', bar(P, [.021, .015, .017, .027, .017, .015, .021], [.013, .011, .013, .020, .013, .011, .013], None, 40, 20, (0, 0, 1), .55), 'steel2', rigid('torso'), 330, True, 4, det=lambda X, G: steel_d(3., .8, False)(X, G), extra=ex)
    y = L(.036, -.150, 60); X = np.stack([np.stack([np.sin(thg(32)) * (.0138 + .0016 * math.sin((q + .15) / .186 * math.pi)), q + 0 * thg(32), np.cos(thg(32)) * (.0118 + .0014 * math.sin((q + .15) / .186 * math.pi))], -1) for q in y])
    def gr(X, G): th = np.arctan2(X[..., 0], X[..., 2]); h = X[..., 1] / .0125; f = np.abs(((h + th / 2 / math.pi) % 1) - .5) * 2; return .0016 * (1 - f ** 3) - .0008 + .0004 * fb(X, 160, 3, 2) + .0022 * (np.exp(-((X[..., 1] - .030) / .004) ** 2) + np.exp(-((X[..., 1] + .145) / .004) ** 2))
    grid('grip', X, 'glove', rigid('torso'), 380, True, 5, det=gr)
    X = spin([(1e-4, -.183), (.0075, -.182), (.0145, -.176), (.0180, -.166), (.0165, -.156), (.0120, -.150), (.0105, -.146), (1e-4, -.145)][::-1], 24); X = up(X, 2, True); X[..., 2] *= .72; X = X if (gn(X, True) * (X - (0, -.165, 0)))[4:-4].sum() > 0 else X[:, ::-1]
    grid('pommel', X, 'steel2', rigid('torso'), 200, True, 4, det=lambda X, G: steel_d(5., .7, False)(X, G), uv='smart')
    for p in PARTS:
        for h in p['hi']: h['P0'] = np.stack([h['v'][:, 0], -h['v'][:, 2], h['v'][:, 1] + .4], 1).astype('f4'); n = len(h['v']); yy = h['v'][:, 1]; ao = np.clip(.45 + np.abs(yy - .055) / .02, 0, 1) if p['name'] == 'blade' else np.full(n, .95); h['m'] = np.stack([ao, curv(h), np.zeros(n)], 1).astype('f4')
    pickle.dump(PARTS, open(W + 'sword.pkl', 'wb'))

# ───────── 布のタイル ─────────
def cloth_tile(n=512):
    import bpy; r = np.random.default_rng(5)
    def pn2(k, o=4, ax=(1, 1), a=.5):
        R = np.zeros((n, n)); amp = 1; tot = 0
        for i in range(o):
            kx, ky = k * ax[0] * 2**i, k * ax[1] * 2**i
            if max(kx, ky) > n // 2: break
            g = r.random((ky, kx)); y = np.arange(n) * ky / n; x = np.arange(n) * kx / n; yi, xi = y.astype(int), x.astype(int); fy, fx = y - yi, x - xi; fy = (fy * fy * (3 - 2 * fy))[:, None]; fx = (fx * fx * (3 - 2 * fx))[None]; G = lambda a, b: g[(yi + a) % ky][:, (xi + b) % kx]; R += amp * ((G(0, 0) * (1 - fx) + G(0, 1) * fx) * (1 - fy) + (G(1, 0) * (1 - fx) + G(1, 1) * fx) * fy); tot += amp; amp *= a
        return R / tot * 2 - 1
    y, x = np.mgrid[0:n, 0:n] / n; N = 64; wx = x * N + .20 * pn2(8) ; wy = y * N + .20 * pn2(8); ix = np.floor(wx); iy = np.floor(wy); over = (ix + iy) % 2; cx = np.sin((wx % 1) * math.pi); cy = np.sin((wy % 1) * math.pi); tw = r.random((N + 2, 2)); wt = pn2(4, 6, (16, 1)); wf = pn2(4, 6, (1, 16))
    th = np.where(over > 0, cx ** .6 * (.55 + .45 * cy), cy ** .6 * (.55 + .45 * cx)); tone = np.where(over > 0, wt + (tw[ix.astype(int) % N, 0] - .5) * .5, wf + (tw[iy.astype(int) % N, 1] - .5) * .5); wr = 1 - np.abs(pn2(3, 4, (2, 1))) * 2; big = pn2(3, 5); fray = np.clip(pn2(24, 3) - .30, 0, 1) * 2.2; fuzz = pn2(64, 3, (1, 4)); H = th * 1.7 * (1 - fray * .8) + tone * .5 + wr * 3.2 + big * 5 + fuzz * .5
    c = .50 + .16 * (th - .6) + .13 * tone + .10 * big + .05 * wr + .05 * fuzz - .10 * fray; st = sm(pn2(3, 6, a=.62), .12, .34); c = c * (1 - .30 * st); col = np.stack([c * 1.02, c, c * .97], -1) * (1 - .05 * st[..., None] * (0, .4, 1)); gx = (np.roll(H, -1, 1) - np.roll(H, 1, 1)) / 2; gy = (np.roll(H, -1, 0) - np.roll(H, 1, 0)) / 2; nn = nrm(np.stack([-gx * .75, -gy * .75, np.ones((n, n))], -1)) * .5 + .5
    for a, k, q in ((np.clip(col, 0, 1), 'color', 88), (nn, 'normal', 88)):
        im = bpy.data.images.new(k, n, n); im.colorspace_settings.name = 'sRGB' if k == 'color' else 'Non-Color'; im.pixels = np.concatenate([a, np.ones((n, n, 1))], 2).astype('f4').ravel(); im.filepath_raw = OUT + f'cloth_{k}.jpg'; im.file_format = 'JPEG'; im.save(quality=q)

# ───────── GLB ─────────
def glb(q=(88, 84, 80)):
    import bpy; J = dict(asset=dict(version='2.0', generator='hero.py'), scene=0, scenes=[dict(nodes=[0])], nodes=[dict(name='root', children=[])], meshes=[], accessors=[], bufferViews=[], materials=[], textures=[], images=[], samplers=[dict(magFilter=9729, minFilter=9987, wrapS=10497, wrapT=10497)], skins=[]); B = bytearray()
    def view(b, tgt=None):
        while len(B) % 4: B.append(0)
        v = dict(buffer=0, byteOffset=len(B), byteLength=len(b)); B.extend(b); J['bufferViews'].append(v | (dict(target=tgt) if tgt else {})); return len(J['bufferViews']) - 1
    def acc(a, ct, ty, tgt=34962, norm=False, mm=False): a = np.ascontiguousarray(a); d = dict(bufferView=view(a.tobytes(), tgt), componentType=ct, count=len(a), type=ty); d |= dict(normalized=True) if norm else {}; d |= dict(min=a.min(0).tolist(), max=a.max(0).tolist()) if mm else {}; J['accessors'].append(d); return len(J['accessors']) - 1
    P = pickle.load(open(W + 'wfn.pkl', 'rb')); rep = {}
    for name in ('hero', 'sword'):
        z = np.load(W + name + '_low.npz'); vi, uv = z['vi'], z['uv']; key = np.concatenate([vi[:, None].astype(np.int64), np.round(uv * 16384).astype(np.int64)], 1); _, ix, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.ravel(); s = vi[ix]; v = z['v'][s].astype('f4'); n = nrm(z['n'][s]); t = uv[ix].astype('f4').copy(); t[:, 1] = 1 - t[:, 1]
        im = []
        for k, qq in zip(('color', 'normal', 'orm'), q):
            i = bpy.data.images.load(W + f'{name}_{k}.jpg'); i.colorspace_settings.name = 'Non-Color'; i.pixels[0]; i.filepath_raw = W + f'_{name}_{k}.jpg'; i.file_format = 'JPEG'; i.save(quality=qq); b = open(W + f'_{name}_{k}.jpg', 'rb').read(); rep[f'{name}_{k}'] = len(b) // 1024; J['images'].append(dict(name=f'{name}_{k}', mimeType='image/jpeg', bufferView=view(b))); J['textures'].append(dict(source=len(J['images']) - 1, sampler=0)); im.append(len(J['textures']) - 1)
        J['materials'].append(dict(name=name, doubleSided=name == 'hero', pbrMetallicRoughness=dict(baseColorTexture=dict(index=im[0]), metallicRoughnessTexture=dict(index=im[2]), metallicFactor=1, roughnessFactor=1), normalTexture=dict(index=im[1]), occlusionTexture=dict(index=im[2]))); at = dict(POSITION=acc(v, 5126, 'VEC3', mm=True), NORMAL=acc(n.astype('f4'), 5126, 'VEC3'), TEXCOORD_0=acc(t, 5126, 'VEC2'))
        if name == 'hero':
            Wt = np.zeros((len(v), len(BONES))); part = z['part'][s]
            for i, w in enumerate(P):
                m = part == i
                for b, k in w(v[m].astype(float)).items(): Wt[m, BONES.index(b)] += k
            o = np.argsort(-Wt, 1)[:, :4]; ww = np.take_along_axis(Wt, o, 1); ww[ww < .004] = 0; ww /= ww.sum(1, keepdims=True); wi = np.floor(ww * 255 + .5).astype(int); wi[:, 0] += 255 - wi.sum(1); o = np.where(wi > 0, o, 0); at |= dict(JOINTS_0=acc(o.astype('u1'), 5121, 'VEC4'), WEIGHTS_0=acc(wi.astype('u1'), 5121, 'VEC4', norm=True)); rep['最大骨数'] = int((wi > 0).sum(1).max())
        J['meshes'].append(dict(name=name, primitives=[dict(attributes=at, indices=acc(inv.astype('u2').reshape(-1, 1).ravel(), 5123, 'SCALAR', 34963), material=len(J['materials']) - 1)])); assert len(v) < 65536; rep[name] = (len(inv) // 3, '三角形', len(v), '頂点')
    N = J['nodes']; ids = []
    for b in BONES: N.append(dict(name=b, translation=[float(x) for x in ORI[b]])); ids.append(len(N) - 1)
    ibm = np.stack([np.array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, *(-np.array(ORI[b], float)), 1], 'f4') for b in BONES]); J['skins'].append(dict(name='hero', joints=ids, inverseBindMatrices=acc(ibm, 5126, 'MAT4', None), skeleton=0)); N += [dict(name='hero', mesh=0, skin=0), dict(name='sword', mesh=1)]; N[0]['children'] = [*ids, len(N) - 2, len(N) - 1]
    while len(B) % 4: B.append(0)
    J['buffers'] = [dict(byteLength=len(B))]; js = json.dumps(J, separators=(',', ':'), ensure_ascii=False).encode(); js += b' ' * (-len(js) % 4); open(OUT + 'hero.glb', 'wb').write(struct.pack('<4sIIII', b'glTF', 2, 28 + len(js) + len(B), len(js), 0x4E4F534A) + js + struct.pack('<II', len(B), 0x004E4942) + bytes(B)); print(rep, 'GLB', (28 + len(js) + len(B)) // 1024, 'KB')

if __name__ == '__main__':
    a = sys.argv[1:]
    if a[0] == 'geo': geo(); pickle.dump([p['w'] for p in PARTS], open(W + 'wfn.pkl', 'wb'))
    if a[0] == 'clay': clay(a[1:] or ['front', 'quarter', 'back', 'top'])
    if a[0] == 'attr': attr()
    if a[0] == 'look': look(a[1:] or ['front', 'quarter', 'back', 'top'])
    if a[0] == 'bake': bake(int((a + [2048])[1]))
    if a[0] == 'sword': sword(); bake(int((a + [1024])[1]), 'sword')
    if a[0] == 'cloth': cloth_tile()
    if a[0] == 'glb': glb()
