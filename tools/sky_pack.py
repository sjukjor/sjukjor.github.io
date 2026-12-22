# Turns an HDR panorama into what the page needs: a small grey picture for reflections, and nine numbers for soft light from all sides.
#   python sky_pack.py sunset.npy assets/sky.webp      (sunset.npy: grey radiance, rows from the top down)
# Source: "sunset" in the npm package @pmndrs/assets (CC0), a quay in Venice from Poly Haven.
import sys
import numpy as np
from PIL import Image

SUN = np.array([-.66, .4, .5]); BRIGHT = .63                       # the sun in app/camera.js, and where the picture is brightest (0 to 1 across)
g = np.nan_to_num(np.load(sys.argv[1]), nan=0, posinf=20).clip(0, 20); h, w = g.shape
u = np.arctan2(SUN[0], SUN[2]) / (2 * np.pi) + .5
g = np.roll(g, int(round((u - BRIGHT) * w)), axis=1)               # across the picture: atan(x, z), so the bright water ends up under our sun
a = ((np.arange(w) + .5) / w - .5) * 2 * np.pi; t = (.5 - (np.arange(h) + .5) / h) * np.pi
D = np.stack([np.sin(a)[None] * np.cos(t)[:, None], np.repeat(np.sin(t)[:, None], w, 1), np.cos(a)[None] * np.cos(t)[:, None]], -1).reshape(-1, 3)
W = (np.cos(t)[:, None] * np.ones(w)).reshape(-1) * (np.pi / h) * (2 * np.pi / w); L = g.reshape(-1)
r = np.random.default_rng(1).normal(size=(600, 3)); N = r / np.linalg.norm(r, axis=1)[:, None]
E = np.array([(np.clip(D @ n, 0, 1) * W * L).sum() for n in N]); up = (np.clip(D[:, 1], 0, 1) * W * L).sum()
x, y, z = N.T; A = np.stack([np.ones(600), x, y, z, x * y, y * z, 3 * z * z - 1, x * z, x * x - y * y], 1)
print('light per direction, straight up = 1:', ', '.join(f'{c:.3f}' for c in np.linalg.lstsq(A, E / up, rcond=None)[0]))
k = g / (up / np.pi); img = Image.fromarray((255 * np.sqrt(k / (k + 1))).round().astype('uint8')).resize((256, 128), Image.LANCZOS); img.save(sys.argv[2], quality=82, method=6)
