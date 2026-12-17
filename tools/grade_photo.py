import sys, numpy as np
from PIL import Image, ImageOps
src, out = sys.argv[1], sys.argv[2]
im = Image.open(src).convert("RGB")
a = np.asarray(im).astype(np.float32) / 255
H, W, _ = a.shape
lum = a @ np.array([0.2126, 0.7152, 0.0722], np.float32)
g = lum[..., None] * 0.9 + a * 0.1
g = g * np.array([0.975, 0.99, 1.015], np.float32)
fog = np.array([0.827, 0.827, 0.816], np.float32)
# soften contrast: lift shadows toward fog, more on the left where the text sits
x = np.linspace(0, 1, W, dtype=np.float32)[None, :, None]
y = np.linspace(0, 1, H, dtype=np.float32)[:, None, None]
k = 0.35 + 0.55 * np.clip((x - 0.2) / 0.4, 0, 1)   # how much of the photo shows (left 42%, right 72%)
k = k * 1.0                            # a bit more mist at the top
g = np.clip(g / np.percentile(g, 99.5), 0, 1)
g = fog * (1 - k) + g * k
full = Image.fromarray((np.clip(g, 0, 1) * 255).round().astype(np.uint8))
full.resize((2560, round(2560 * H / W)), Image.LANCZOS).save(f'{out}/header-landscape.webp', quality=82, method=6)
# portrait: the cliff's left ridge climbs from lower left to upper right,
# under the text on a phone. Map two points on the ridge (src px) to two
# points on the phone (image px); slightly steeper vertical scale.
PW, PH = 1290, 2796
a_src, b_src = (0.46 * W, 0.71 * H), (0.75 * W, 0.16 * H)
a_dst, b_dst = (0.24 * PW, None), (0.97 * PW, 0.29 * PH)
sx = (b_dst[0] - a_dst[0]) / (b_src[0] - a_src[0]); sy = sx * 1.18
x0 = b_src[0] - b_dst[0] / sx; y0 = b_src[1] - b_dst[1] / sy   # src px at image (0, 0)
g8 = (np.clip(g, 0, 1) * 255).astype(np.float32)
xs = x0 + np.arange(PW) / sx; ys = y0 + np.arange(PH) / sy
big = Image.fromarray(g8.round().astype(np.uint8)).resize((round(W * sx), round(H * sy)), Image.LANCZOS)
c = np.empty((PH, PW, 3), np.float32); c[:] = fog * 255
ox, oy = round(-x0 * sx), round(-y0 * sy)          # where the photo's top-left lands
bx0, by0 = max(0, -ox), max(0, -oy)
px0, py0 = max(0, ox), max(0, oy)
w = min(big.width - bx0, PW - px0); h = min(big.height - by0, PH - py0)
c[py0:py0 + h, px0:px0 + w] = np.asarray(big)[by0:by0 + h, bx0:bx0 + w]
# fade the photo's top and bottom edges into fog
for edge, rng in ((py0, range(0, 300)), (py0 + h - 1, range(0, 300))):
    for i in rng:
        t = (i / 300) ** 1.5; r = edge + i if edge == py0 else edge - i
        if 0 <= r < PH: c[r] = c[r] * t + fog * 255 * (1 - t)
Image.fromarray(c.round().astype(np.uint8)).save(f'{out}/header-portrait.webp', quality=60, method=6)
print('ok', W, H, 'portrait offset', ox, oy, 'scale', round(sx, 3), round(sy, 3))
# AVIF copies (served first, WebP is the fallback): about a third of the size
import subprocess
for n in ('header-landscape', 'header-portrait'):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', f'{out}/{n}.webp', '-frames:v', '1', '-c:v', 'libsvtav1',
                    '-crf', '34', '-preset', '4', '-pix_fmt', 'yuv420p10le', f'{out}/{n}.avif'], check=True)
