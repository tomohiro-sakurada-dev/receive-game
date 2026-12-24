"""翼膜の色・法線・透け。u=指の間 v=付け根→縁。血管・しわ・古傷・破れ"""
import numpy as np, os
from PIL import Image, ImageFilter, ImageDraw
N = 1024; r = np.random.default_rng(5); O = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'models')
def noise(fx, fy, oct=5, seed=0):
    g = np.random.default_rng(seed); out = np.zeros((N, N)); a = 1; s = 0
    for o in range(oct): h = g.random((max(2, fy * 2**o) + 1, max(2, fx * 2**o) + 1)); im = Image.fromarray((h * 255).astype('u1')).resize((N, N), Image.BICUBIC); out += a * np.asarray(im, float) / 255; s += a; a *= .5
    return out / s
vein = Image.new('L', (N * 2, N * 2)); d = ImageDraw.Draw(vein)
def grow(x, y, ang, w, n):
    for i in range(n):
        ang += r.normal(0, .10); x2, y2 = x + np.cos(ang) * 15, y + np.sin(ang) * 15; d.line((x, y, x2, y2), fill=int(min(255, 95 + w * 20)), width=max(1, int(w))); x, y = x2, y2; w *= .988
        if w > 1.6 and r.random() < .085: grow(x, y, ang + r.choice([-1, 1]) * r.uniform(.35, .9), w * .62, int(n * .55))
        if not (0 < x < N * 2 and 0 < y < N * 2): return
for x in np.linspace(.04, .96, 9): grow(x * N * 2, 0, np.pi / 2 + r.normal(0, .12), r.uniform(6, 11), 150)
V = np.asarray(vein.filter(ImageFilter.GaussianBlur(2.2)).resize((N, N), Image.LANCZOS), float) / 255
y, x = np.mgrid[0:N, 0:N] / N
wr = noise(26, 5, 5, 1); fold = .5 + .5 * np.sin((x * 9 + noise(4, 3, 3, 2) * 3.5) * 6.283); fold = fold ** 3 * np.clip(y * 1.8, 0, 1) * (1 - y * .4); fine = noise(90, 90, 3, 3); big = noise(5, 5, 5, 4)
H = V * .9 + wr * .7 + fold * .8 + fine * .28 + big * .4
gx, gy = np.gradient(H, axis=1) * 60, np.gradient(H, axis=0) * 60; n = np.stack([-gx, gy, np.ones_like(gx)], 2); n /= np.linalg.norm(n, axis=2, keepdims=True); Image.fromarray(((n * .5 + .5) * 255).astype('u1')).save(f'{O}/wing_normal.jpg', quality=90)
base = np.array([34, 28, 27.]) * (.55 + .9 * big[..., None]) + np.array([26, 9, 6.]) * (wr[..., None] - .35); base *= (1 - .45 * V[..., None]); st = np.clip(noise(7, 3, 4, 8) - .55, 0, 1)[..., None] * 3; base = base * (1 - st * .5) + np.array([60, 48, 40]) * st * .5
edge = np.minimum(x, 1 - x); torn = (1 - y) * 1.05 + .02 - (.10 * noise(9, 2, 5, 11) + .34 * np.clip(noise(6, 2, 4, 12) - .56, 0, 1) * 3) ; hole = noise(9, 9, 4, 21) + .25 * (1 - y) ; A = (torn > 0) & ~((hole < .335) & (edge > .06))
A = Image.fromarray((A * 255).astype('u1')).filter(ImageFilter.GaussianBlur(1.1)); sc = np.asarray(A.filter(ImageFilter.GaussianBlur(9)), float)[..., None] / 255; base = base * (.35 + .65 * sc)
thin = np.clip((1 - V * .85) * (.35 + .75 * big) * (.55 + .55 * y), 0, 1)
Image.fromarray(np.clip(base, 0, 255).astype('u1')).save(f'{O}/wing_color.jpg', quality=88); Image.merge('RGB', [Image.fromarray((thin * 255).astype('u1')), A, Image.fromarray((np.clip(.5 + .4 * (fine - .5) + .2 * V, 0, 1) * 255).astype('u1'))]).save(f'{O}/wing_mask.jpg', quality=90)
