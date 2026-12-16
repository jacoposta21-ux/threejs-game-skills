"""Trailer end card: slow push-in on the cover plus a 'Play free' badge.
usage: python3 endcard.py <covers_dir> <trailer_dir>"""
import os
import sys
from PIL import Image, ImageDraw, ImageFont

COV, OUT = sys.argv[1], sys.argv[2]
FONT = '/usr/share/fonts/opentype/inter/Inter-Black.otf'
N = 75
TXT = 'PLAY FREE IN YOUR BROWSER'


def make(src, W, H, out, fs, ypos):
    os.makedirs(out, exist_ok=True)
    base = Image.open(src).convert('RGB').resize((W, H), Image.LANCZOS)
    for i in range(N):
        z = 1 + 0.05 * i / (N - 1)
        w, h = int(W * z), int(H * z)
        im = base.resize((w, h), Image.BICUBIC).crop(((w - W) // 2, (h - H) // 2, (w - W) // 2 + W, (h - H) // 2 + H))
        t = min(1, max(0, (i - 6) / 10))
        if t > 0:
            s = 0.6 + 0.4 * min(1, t * 1.15)
            f2 = ImageFont.truetype(FONT, int(fs * s))
            d = ImageDraw.Draw(im)
            tw = d.textbbox((0, 0), TXT, font=f2)[2]
            bw, bh = tw + int(80 * s), int((fs + 46) * s)
            cx, cy = W // 2, int(H * ypos) - int((1 - t) * 40)
            lay = Image.new('RGBA', (W, H), (0, 0, 0, 0))
            ld = ImageDraw.Draw(lay)
            a = int(255 * t)
            ld.rounded_rectangle((cx - bw // 2, cy - bh // 2 + 10, cx + bw // 2, cy + bh // 2 + 10), radius=int(26 * s), fill=(36, 29, 56, a))
            ld.rounded_rectangle((cx - bw // 2, cy - bh // 2, cx + bw // 2, cy + bh // 2), radius=int(26 * s), fill=(255, 226, 122, a), outline=(36, 29, 56, a), width=6)
            ld.text((cx, cy + 2), TXT, font=f2, fill=(47, 42, 82, a), anchor='mm')
            im = Image.alpha_composite(im.convert('RGBA'), lay).convert('RGB')
        im.save(f'{out}/e{i:03d}.jpg', quality=92)


make(f'{COV}/landscape@2x.png', 1920, 1080, f'{OUT}/end_land', 50, 0.935)
make(f'{COV}/portrait@2x.png', 1080, 1620, f'{OUT}/end_port', 50, 0.30)
