"""Write a review sheet per artwork: original | groups painted with their colour."""
import json, os, sys
import numpy as np
from PIL import Image
root, out = sys.argv[1], sys.argv[2]; os.makedirs(out, exist_ok=True)
seg = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'segments.json')))
for aid in sys.argv[3:] or seg:
    s = seg[aid]
    im = Image.open(f'{root}/{aid}/image.webp').convert('RGB')
    lab = np.asarray(Image.open(f'{root}/{aid}/labels.png')).astype(int) // s['labelScale']
    pal = np.array([[int(g['hex'][i:i+2], 16) for i in (1, 3, 5)] for g in s['groups']], np.uint8)
    post = Image.fromarray(pal[lab])
    W, H = im.size; sheet = Image.new('RGB', (W * 2 + 10, H + 40), 'white')
    sheet.paste(im, (0, 0)); sheet.paste(post, (W + 10, 0))
    for i, c in enumerate(pal):
        sheet.paste(Image.new('RGB', (36, 36), tuple(int(v) for v in c)), (i * 40, H + 2))
    sheet.thumbnail((1600, 900)); sheet.save(f'{out}/{aid}.jpg', quality=82)
