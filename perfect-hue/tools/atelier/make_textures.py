"""Original procedural textures for the atelier look (no external sources).

Every texture is tileable: noise is made by filtering white noise in the
frequency domain, which is periodic by construction.
Run: python3 tools/atelier/make_textures.py  -> src/assets/textures/*.webp
"""
import os
import numpy as np
from PIL import Image

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'src', 'assets', 'textures')
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(1876)


def periodic_noise(h, w, fx, fy, power=2.0):
    """Tileable noise; fx / fy are the characteristic frequencies (cycles per tile)."""
    n = rng.standard_normal((h, w))
    ky = np.fft.fftfreq(h)[:, None] * h
    kx = np.fft.fftfreq(w)[None, :] * w
    k = np.sqrt((kx / max(fx, 1e-3)) ** 2 + (ky / max(fy, 1e-3)) ** 2)
    f = 1.0 / (1.0 + k ** power)
    f[0, 0] = 0
    out = np.real(np.fft.ifft2(np.fft.fft2(n) * f))
    out -= out.mean()
    return out / (out.std() + 1e-9)


def save(name, arr, quality=82):
    img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
    img.save(os.path.join(OUT, name), 'WEBP', quality=quality, method=6)
    print(name, os.path.getsize(os.path.join(OUT, name)), 'bytes')


# ---- warm oak: horizontal planks with grain, rays and a few knots-free figure
H, W = 512, 1024
y = np.arange(H)[:, None]
x = np.arange(W)[None, :]
warp = periodic_noise(H, W, 3, 2) * 9 + periodic_noise(H, W, 12, 6) * 2.5
grain_fine = periodic_noise(H, W, 1.5, 90, 1.6)            # long thin fibres
rings = np.sin((y + warp) / H * 2 * np.pi * 22 + periodic_noise(H, W, 2, 3) * 1.4)
figure = periodic_noise(H, W, 4, 10)
plank = (y // (H // 4))                                       # four boards per tile
plank_tone = np.array([0.0, 0.05, -0.04, 0.03])[plank % 4]
seam = np.exp(-(((y % (H // 4)) - 0) ** 2) / 3.0) + np.exp(-(((y % (H // 4)) - (H // 4 - 1)) ** 2) / 3.0)
t = 0.5 + 0.11 * rings + 0.07 * grain_fine + 0.05 * figure + plank_tone
t = np.clip(t, 0, 1)
dark = np.array([110, 66, 38], float)
light = np.array([186, 128, 80], float)
rgb = dark[None, None, :] * (1 - t[..., None]) + light[None, None, :] * t[..., None]
rgb *= (1 - 0.35 * np.clip(seam, 0, 1))[..., None]
save('wood.webp', rgb, 80)

# ---- plaster: neutral luminance (used with a colour and soft-light blend)
H = W = 512
plaster = periodic_noise(H, W, 6, 6) * 0.55 + periodic_noise(H, W, 24, 24) * 0.3 + periodic_noise(H, W, 120, 120, 1.2) * 0.15
trowel = periodic_noise(H, W, 3, 9) * 0.35
v = 128 + (plaster + trowel) * 15
save('plaster.webp', np.repeat(v[..., None], 3, axis=2), 78)

# ---- paper: fine fibre grain for cream cards
H = W = 256
p = periodic_noise(H, W, 80, 80, 1.3) * 0.6 + periodic_noise(H, W, 10, 10) * 0.4
v = 128 + p * 9
save('paper.webp', np.repeat(v[..., None], 3, axis=2), 78)

# ---- canvas weave: for the empty easel canvas and studio cards
H = W = 128
yy, xx = np.mgrid[0:H, 0:W]
weave = np.sin(xx / W * 2 * np.pi * 32) * np.sin(yy / H * 2 * np.pi * 32)
v = 128 + weave * 10 + periodic_noise(H, W, 40, 40) * 6
save('canvas.webp', np.repeat(v[..., None], 3, axis=2), 80)
