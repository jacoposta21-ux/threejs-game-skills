"""PNG masters from render_props.cjs -> optimised WebP sprites in src/assets/atelier.
Also paints the window light that falls on the wall (sunlight.webp).
Usage: python3 tools/atelier/to_webp.py <png-folder>"""
import sys, os
import numpy as np
from PIL import Image, ImageFilter

SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'src', 'assets', 'atelier')
os.makedirs(OUT, exist_ok=True)
# name -> max width in px (about 2x the largest on-screen size)
SIZES = {'window': 560, 'shelf': 760, 'ivy': 300, 'monstera': 520, 'brushes': 220, 'palette': 380, 'books': 300,
         'table': 2200, 'easel-post': 40, 'easel-tray': 1600, 'easel-clamp': 180, 'star-on': 150, 'star-off': 150,
         'picture-light': 200}
total = 0
for name, maxw in SIZES.items():
    im = Image.open(os.path.join(SRC, name + '.png')).convert('RGBA')
    bb = im.getbbox()
    if bb and name not in ('table', 'easel-post', 'easel-tray'):
        im = im.crop(bb)
    if im.width > maxw:
        im = im.resize((maxw, round(im.height * maxw / im.width)), Image.LANCZOS)
    path = os.path.join(OUT, name + '.webp')
    im.save(path, 'WEBP', quality=84, method=6, alpha_quality=90)
    total += os.path.getsize(path)
    print(f'{name:14s} {im.width}x{im.height} {os.path.getsize(path)//1024} KB')

# Sunlight through the arched window, cast down-right on the wall: warm, soft, with mullion shadows.
W, H = 900, 1100
yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
# Undo a shear + stretch so the arch is drawn in its own (window) coordinates.
u = (xx - 0.28 * yy - 120) / 520.0          # 0..1 across the window
v = (yy - 60) / 900.0                        # 0..1 down
inside = (u > 0) & (u < 1) & (v < 1)
arch = np.where(v < 0.28, ((u - 0.5) ** 2 / 0.25 + ((v - 0.28) / 0.28) ** 2) <= 1, True)
mask = (inside & arch & (v > 0)).astype(np.float32)
bars = (np.abs(u - 0.5) < 0.03) | (np.abs(v - 0.42) < 0.022) | (np.abs(v - 0.68) < 0.022)
mask[bars] *= 0.25
fade = np.clip(1.15 - v * 0.75, 0, 1)
a = mask * fade
img = Image.fromarray((a * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(14))
alpha = np.asarray(img).astype(np.float32) / 255
rgba = np.zeros((H, W, 4), np.uint8)
rgba[..., 0], rgba[..., 1], rgba[..., 2] = 255, 226, 168
rgba[..., 3] = (alpha * 200).astype(np.uint8)
Image.fromarray(rgba, 'RGBA').resize((450, 550), Image.LANCZOS).save(os.path.join(OUT, 'sunlight.webp'), 'WEBP', quality=80, alpha_quality=80)
total += os.path.getsize(os.path.join(OUT, 'sunlight.webp'))
print('total', total // 1024, 'KB')
