"""Generate the mountain heightmap for sjur.me.

Ridged multifractal noise, shaped so the peaks rise toward the far right,
then particle-based hydraulic erosion (numba). Writes assets/height.bin:
little-endian uint16, N x N, row 0 = far edge (north).

    python3 tools/terrain.py
"""
import numpy as np
from numba import njit
from pathlib import Path

N = 1024
rng = np.random.default_rng(7)


def perlin(shape, res, seed):
    r = np.random.default_rng(seed)
    ang = r.uniform(0, 2 * np.pi, (res[0] + 1, res[1] + 1))
    g = np.dstack((np.cos(ang), np.sin(ang)))
    d = (shape[0] // res[0], shape[1] // res[1])
    gy, gx = np.mgrid[0:res[0]:res[0] / shape[0], 0:res[1]:res[1] / shape[1]]
    grid = np.dstack((gy % 1, gx % 1))
    g00 = g[:-1, :-1].repeat(d[0], 0).repeat(d[1], 1)
    g10 = g[1:, :-1].repeat(d[0], 0).repeat(d[1], 1)
    g01 = g[:-1, 1:].repeat(d[0], 0).repeat(d[1], 1)
    g11 = g[1:, 1:].repeat(d[0], 0).repeat(d[1], 1)
    n00 = (grid * g00).sum(2)
    n10 = (np.dstack((grid[..., 0] - 1, grid[..., 1])) * g10).sum(2)
    n01 = (np.dstack((grid[..., 0], grid[..., 1] - 1)) * g01).sum(2)
    n11 = (np.dstack((grid[..., 0] - 1, grid[..., 1] - 1)) * g11).sum(2)
    t = 6 * grid**5 - 15 * grid**4 + 10 * grid**3
    a = n00 * (1 - t[..., 0]) + t[..., 0] * n10
    b = n01 * (1 - t[..., 0]) + t[..., 0] * n11
    return np.sqrt(2) * ((1 - t[..., 1]) * a + t[..., 1] * b)


def ridged(seed0):
    h = np.zeros((N, N))
    amp, w = 1.0, np.ones((N, N))
    for o, res in enumerate([4, 8, 16, 32, 64, 128]):
        n = 1 - np.abs(perlin((N, N), (res, res), seed0 + o))
        n = n * n
        h += n * amp * w
        w = np.clip(n * 1.6, 0, 1)
        amp *= 0.5
    return h / h.max()


def smooth(seed0, ress):
    h = np.zeros((N, N)); amp = 1.0
    for o, res in enumerate(ress):
        h += perlin((N, N), (res, res), seed0 + o) * amp
        amp *= 0.5
    return (h - h.min()) / (h.max() - h.min())


yy, xx = np.mgrid[0:1:N * 1j, 0:1:N * 1j]          # yy=0 far, 1 near
mass = smooth(40, [2, 4, 8])                        # broad mountain bodies
r = ridged(11)                                      # aretes and gullies on top
# main massif right of centre, a back range along the far edge, low ground front-left
blob = np.exp(-(((xx - 0.72) / 0.30) ** 2 + ((yy - 0.42) / 0.30) ** 2))
back = np.exp(-((yy - 0.12) / 0.22) ** 2) * (0.45 + 0.55 * xx)
uplift = np.clip(blob * 1.0 + back * 0.75, 0, 1.2) * (1 - 0.8 * yy ** 2.2)
h = uplift * (0.35 + 0.65 * mass) * (0.55 + 0.45 * r)
h = (h - h.min()) / (h.max() - h.min())


@njit(cache=True)
def erode(h, iters, seed):
    np.random.seed(seed)
    n = h.shape[0]
    inertia, cap_k, min_slope = 0.05, 4.0, 0.01
    dep, ero, evap, grav, radius = 0.3, 0.3, 0.015, 4.0, 3
    # brush weights
    bw = np.zeros((2 * radius + 1, 2 * radius + 1))
    s = 0.0
    for i in range(-radius, radius + 1):
        for j in range(-radius, radius + 1):
            d = np.sqrt(i * i + j * j)
            if d <= radius:
                bw[i + radius, j + radius] = radius - d
                s += radius - d
    bw /= s
    for _ in range(iters):
        x = 8 + np.random.random() * (n - 18)
        y = 8 + np.random.random() * (n - 18)
        dx = 0.0; dy = 0.0; speed = 1.0; water = 1.0; sed = 0.0
        for _step in range(64):
            xi = int(x); yi = int(y)
            u = x - xi; v = y - yi
            h00 = h[yi, xi]; h10 = h[yi, xi + 1]; h01 = h[yi + 1, xi]; h11 = h[yi + 1, xi + 1]
            gx = (h10 - h00) * (1 - v) + (h11 - h01) * v
            gy = (h01 - h00) * (1 - u) + (h11 - h10) * u
            hc = h00 * (1 - u) * (1 - v) + h10 * u * (1 - v) + h01 * (1 - u) * v + h11 * u * v
            dx = dx * inertia - gx * (1 - inertia)
            dy = dy * inertia - gy * (1 - inertia)
            l = np.sqrt(dx * dx + dy * dy)
            if l == 0:
                break
            dx /= l; dy /= l
            nx = x + dx; ny = y + dy
            if nx < 1 or ny < 1 or nx >= n - 2 or ny >= n - 2:
                break
            nxi = int(nx); nyi = int(ny); nu = nx - nxi; nv = ny - nyi
            hn = (h[nyi, nxi] * (1 - nu) * (1 - nv) + h[nyi, nxi + 1] * nu * (1 - nv)
                  + h[nyi + 1, nxi] * (1 - nu) * nv + h[nyi + 1, nxi + 1] * nu * nv)
            dh = hn - hc
            cap = max(-dh, min_slope) * speed * water * cap_k
            if sed > cap or dh > 0:
                amt = min(dh, sed) if dh > 0 else (sed - cap) * dep
                sed -= amt
                h[yi, xi] += amt * (1 - u) * (1 - v)
                h[yi, xi + 1] += amt * u * (1 - v)
                h[yi + 1, xi] += amt * (1 - u) * v
                h[yi + 1, xi + 1] += amt * u * v
            else:
                amt = min((cap - sed) * ero, -dh)
                for i in range(-radius, radius + 1):
                    for j in range(-radius, radius + 1):
                        yy2 = yi + i; xx2 = xi + j
                        if 0 <= yy2 < n and 0 <= xx2 < n:
                            w = bw[i + radius, j + radius]
                            if w > 0:
                                d = min(h[yy2, xx2], amt * w)
                                h[yy2, xx2] -= d
                sed += amt
            speed = np.sqrt(max(speed * speed - dh * grav, 0.0))
            water *= 1 - evap
            x = nx; y = ny
    return h


RELIEF = 260.0  # height range in pixel units, so slopes are alpine
hs = erode(h.copy() * RELIEF, 1_600_000, 3)
hs = np.clip(hs, 0, None)
# drop the rim, where droplets leave the map and dig pits
B = 24
from PIL import Image as _I
hs = np.array(_I.fromarray(hs[B:-B, B:-B].astype(np.float32), mode='F').resize((N, N), _I.BICUBIC), dtype=np.float64)
hs = (hs - hs.min()) / (hs.max() - hs.min())
# soften single-texel needles left by the ridged noise
k = np.array([1, 4, 6, 4, 1], float); k /= k.sum()
for ax in (0, 1):
    hs = np.apply_along_axis(lambda m: np.convolve(np.pad(m, 2, mode='edge'), k, 'valid'), ax, hs)
hs = hs ** 1.15  # a little sharper at the top, flatter valley floors

out = Path(__file__).resolve().parent.parent / "assets"
out.mkdir(exist_ok=True)
(hs * 65535).astype("<u2").tofile(out / "height.bin")

# quick preview for checking by eye
from PIL import Image
gy, gx = np.gradient(hs * RELIEF)
shade = np.clip(0.55 + (-gx * 0.6 + gy * 0.6) * 0.35, 0, 1)
img = np.hstack([shade, hs])
Image.fromarray((img * 255).astype(np.uint8)).resize((1024, 512)).save(out.parent / "tools" / "preview.png")
print("ok", hs.shape, float(hs.mean()))
