"""Prepares the pictures of the "visual assets" and "gameplay lighting" kits for the game.

    python3 -I tools/atelier/prepare_lighting_kit.py <visual-assets dir> <gameplay-lighting dir> public/atelier

* desks: small unfinished paint flecks in a corner are covered with the wood next to them;
* tube: one neutral tube with a mask of its painted parts (next to it in the same picture), so that every
  pigment of the game gets a tube in its own colour;
* brush and knife: turned upright, tip at the top, the way the table draws them;
* impasto: the light and shade of the kit's thick paint as a seamless grey tile (mean = flat paint);
* buttons: trimmed and scaled.
"""
import sys
import numpy as np
from PIL import Image, ImageFilter

A, B, OUT = sys.argv[1].rstrip('/'), sys.argv[2].rstrip('/'), sys.argv[3].rstrip('/')


def sprite(n):
    """A kit sprite with its cut-out edge smoothed: the pixels of the rim are ragged and dark."""
    im = Image.open(f'{A}/sprites/{n}.webp').convert('RGBA')
    a = np.asarray(im.split()[3].filter(ImageFilter.GaussianBlur(2.2))).astype(float) / 255
    a = np.clip((a - 0.6) / 0.3, 0, 1)
    im.putalpha(Image.fromarray((a * a * (3 - 2 * a) * 255).astype('uint8')))
    return im



def save(im, name, q=84, **k):
    im.save(f'{OUT}/{name}', quality=q, method=6, **k)
    print(name, im.size)


def bleed(im):
    """Colour under transparent pixels: the nearest opaque one's, so that no dark or light rim shows when scaled."""
    a = np.asarray(im).astype(float)
    rgb, al = a[..., :3].copy(), a[..., 3]
    w = (al > 250).astype(float)
    acc, wt = rgb * w[..., None], w.copy()
    for _ in range(14):
        n = wt < 0.5
        s, c = np.zeros_like(acc), np.zeros_like(wt)
        for dy, dx in ((0, 1), (1, 0), (0, -1), (-1, 0)):
            s += np.roll(acc, (dy, dx), (0, 1)) * np.roll(wt, (dy, dx), (0, 1))[..., None]
            c += np.roll(wt, (dy, dx), (0, 1))
        f = n & (c > 0)
        acc[f] = s[f] / c[f][..., None]
        wt[f] = 1
    return Image.fromarray(np.dstack([np.where((wt > 0)[..., None], acc, rgb), al]).clip(0, 255).astype('uint8'), 'RGBA')


def trim(im):
    return im.crop(im.split()[3].point(lambda v: 255 if v > 24 else 0).getbbox())


# ------------------------------------------------------------ desks
def cover(im, box, dx, dy=0):
    x0, y0, x1, y1 = box
    m = Image.new('L', im.size, 0)
    m.paste(255, box)
    m = m.filter(ImageFilter.GaussianBlur(7))
    return Image.composite(im.transform(im.size, Image.AFFINE, (1, 0, dx, 0, 1, dy)), im, m)


desk = cover(Image.open(f'{B}/backgrounds/desk-landscape.webp').convert('RGB'), (6, 850, 104, 930), 128)
save(desk, 'table/desk-landscape.webp', 76)
save(Image.open(f'{B}/backgrounds/desk-portrait.webp').convert('RGB'), 'table/desk-portrait.webp', 74)

# ------------------------------------------------------------ tube
t = bleed(trim(sprite('tube-blue'))).resize((268, 486), Image.LANCZOS)
a = np.asarray(t).astype(float)
r, g, b = a[..., 0], a[..., 1], a[..., 2]
mask = np.clip((b - np.maximum(r, g) - 2) / 16, 0, 1)
mask = np.asarray(Image.fromarray((mask * 255).astype('uint8')).filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.GaussianBlur(0.8))).astype(float) / 255
# Relief of the painted parts: brightness against its own average (128 = the plain colour).
lum = a[..., :3] @ np.array([0.25, 0.45, 0.3])
k = lum / np.median(lum[mask > 0.9]) * 128
grey = np.dstack([k] * 3)
# What is not paint keeps no blue cast.
free = np.dstack([r, g, np.minimum(b, np.maximum(r, g))])
rgb = free * (1 - mask[..., None]) + grey * mask[..., None]
w, h = t.size
out = np.zeros((h, w * 2, 4))
out[:, :w, :3], out[:, :w, 3] = rgb, a[..., 3]
out[:, w:, :3], out[:, w:, 3] = (mask * 255)[..., None], 255
save(Image.fromarray(out.clip(0, 255).astype('uint8'), 'RGBA'), 'props/tube.webp', 88, alpha_quality=92)

# ------------------------------------------------------------ hand tools
for name, src, turn, height in (('brush', 'brush-round', -45.6, 640), ('knife', 'palette-knife', -45.0, 600)):
    im = bleed(sprite(src))
    big = Image.new('RGBA', (900, 900))
    big.paste(im, ((900 - im.width) // 2, (900 - im.height) // 2))
    # Along the main axis of the silhouette.
    ys, xs = np.nonzero(np.asarray(big)[..., 3] > 128)
    ev, vec = np.linalg.eigh(np.cov(xs, ys))
    v = vec[:, 1] * np.sign(vec[1, 1])
    ang = np.degrees(np.arctan2(v[0], v[1]))
    up = trim(bleed(big).rotate(-ang, Image.BICUBIC, expand=True))
    up = up.resize((round(up.width * height / up.height), height), Image.LANCZOS)
    print(name, 'axis', round(ang, 1))
    save(up, f'props/{name}.webp', 86, alpha_quality=92)

# ------------------------------------------------------------ cleaning cloth
c = bleed(trim(sprite('cleaning-cloth')))
save(c.resize((340, round(c.height * 340 / c.width)), Image.LANCZOS), 'props/cloth.webp', 80, alpha_quality=88)

# ------------------------------------------------------------ impasto tile
im = sprite('paint-white').convert('RGB').convert('L')
p = np.asarray(im.crop((78, 84, 398, 404))).astype(float)
broad = np.asarray(Image.fromarray(p.astype('uint8')).filter(ImageFilter.GaussianBlur(60))).astype(float)
p = p - broad
n, e = 256, 64
c = p[:n + e, :n + e]
u = np.linspace(0, 1, e)
u = u * u * (3 - 2 * u)
c = np.concatenate([c[:, n:n + e] * (1 - u) + c[:, :e] * u, c[:, e:n]], 1)
c = np.concatenate([c[n:n + e] * (1 - u[:, None]) + c[:e] * u[:, None], c[e:n]], 0)
c = (c - c.mean()) / c.std() * 40 + 128
save(Image.fromarray(c.clip(0, 255).astype('uint8')).convert('RGB'), 'table/impasto.webp', 82)

# ------------------------------------------------------------ buttons
for shape, size in (('pill', (420, None)), ('round', (240, None))):
    for tone in ('cream', 'green', 'amber'):
        im = bleed(trim(sprite(f'button-{shape}-{tone}')))
        im = im.resize((size[0], round(im.height * size[0] / im.width)), Image.LANCZOS)
        save(im, f'ui/{shape}-{tone}.webp', 86, alpha_quality=92)

# ------------------------------------------------------------ things on the menu's table
# Palette, cloth and tubes of the kits seen from the chair: laid out from above, then tipped back.
W, H = 1500, 1000
plan, dark = Image.new('RGBA', (W, H)), Image.new('L', (W, H), 0)


def lay(im, x, y, width, turn=0, deep=9):
    im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS).rotate(turn, Image.BICUBIC, expand=True)
    p = (round(x - im.width / 2), round(y - im.height / 2))
    # The menu's window is on the right: shadows fall to the left.
    for d, blur, k in ((deep // 3, 4, 0.4), (deep, 13, 0.34)):
        m = Image.new('L', (W, H), 0)
        m.paste(im.split()[3], (p[0] - d, p[1] + d))
        m = np.asarray(m.filter(ImageFilter.GaussianBlur(blur))).astype(float) * k
        a = np.asarray(plan).astype(float)
        # Darkens what already lies there, and the table under it.
        s = m[..., None] / 255
        a[..., :3] = a[..., :3] * (1 - s) + np.array([24, 12, 5]) * s
        a[..., 3] = 255 - (255 - a[..., 3]) * (1 - s[..., 0])
        plan.paste(Image.fromarray(a.clip(0, 255).astype('uint8'), 'RGBA'))
    plan.alpha_composite(im, p)


kit = lambda n: bleed(trim(sprite(n)))
board = np.asarray(Image.open(f'{OUT}/props/palette-oak.webp').convert('RGBA')).astype(float)
grey = (board[..., :3] @ np.array([0.3, 0.59, 0.11]))[..., None]
board[..., :3] = (grey + (board[..., :3] - grey) * 0.75) * np.array([1.02, 1.06, 0.95])
lay(kit('cleaning-cloth'), 1165, 560, 560, 8, 14)
lay(Image.fromarray(board.clip(0, 255).astype('uint8'), 'RGBA'), 520, 500, 900, 4, 22)
for n, x, y, w in (('white', 330, 300, 150), ('yellow', 500, 235, 140), ('red', 670, 250, 150), ('blue', 815, 335, 150)):
    lay(kit(f'paint-{n}'), x, y, w, x, 9)
lay(kit('tube-red'), 1080, 480, 170, 58, 16)
lay(kit('tube-blue'), 1230, 660, 170, 74, 16)
lay(kit('brush-round'), 700, 560, 470, 14, 16)

size = (620, 210)
# Where the corners of the plan land: far edge shorter than the near one.
src = [(0, 0), (W, 0), (W, H), (0, H)]
dst = [(90, 0), (530, 0), (620, 210), (0, 210)]
m = []
for (X, Y), (x, y) in zip(src, dst):
    m += [[x, y, 1, 0, 0, 0, -X * x, -X * y], [0, 0, 0, x, y, 1, -Y * x, -Y * y]]
k = np.linalg.solve(np.array(m, float), np.array(src, float).ravel())
save(plan.transform((size[0] * 2, size[1] * 2), Image.PERSPECTIVE, [k[0] / 2, k[1] / 2, k[2], k[3] / 2, k[4] / 2, k[5], k[6] / 2, k[7] / 2], Image.BICUBIC).resize(size, Image.LANCZOS), 'props/table-set.webp', 84, alpha_quality=88)
