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
# portrait: the cliff on the right, extra fog above
cw = int(W * 0.66); crop = full.crop((W - cw, 0, W, H))
PW, PH = 1290, 2796
ch = round(PW * H / cw); crop = crop.resize((PW, ch), Image.LANCZOS)
canvas = Image.new('RGB', (PW, PH), tuple(int(c * 255) for c in fog)); top = PH - ch
canvas.paste(crop, (0, top))
c = np.asarray(canvas).astype(np.float32)
for i in range(450):
    t = (i / 450) ** 1.5; c[top + i] = c[top + i] * t + fog * 255 * (1 - t)
Image.fromarray(c.round().astype(np.uint8)).save(f'{out}/header-portrait.webp', quality=82, method=6)
print('ok', W, H, 'portrait top', top)
