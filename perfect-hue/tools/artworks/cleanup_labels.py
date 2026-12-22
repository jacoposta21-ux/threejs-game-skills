"""
Mask cleanup for Perfect Hue — Art Restoration.

Merges tiny connected fragments of a colour group (smaller than MIN_PX, or
0.004 % of the image) into the neighbouring group they share the longest
border with. A group's largest component is never removed, so no colour group
disappears. Afterwards each group's area is recomputed in src/data/artworks.json.

The restored image is always the original photograph, so this changes only
which colour group a few pixels belong to, never the final picture.

Usage: python3 tools/artworks/cleanup_labels.py [--dry-run]
"""
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[2]
MIN_PX = 24

def clean(L: np.ndarray) -> tuple[np.ndarray, int]:
    L = L.copy()
    thr = max(MIN_PX, int(L.size * 0.00004))
    merged = 0
    for _ in range(3):  # a merged fragment can expose another tiny one
        changed = 0
        for g in np.unique(L):
            lab, n = ndimage.label(L == g)
            if n <= 1:
                continue
            sizes = np.bincount(lab.ravel())
            sizes[0] = 0
            keep = sizes.argmax()
            objs = ndimage.find_objects(lab)
            for cid in range(1, n + 1):
                if cid == keep or sizes[cid] >= thr:
                    continue
                sl = objs[cid - 1]
                y0, y1 = max(0, sl[0].start - 1), min(L.shape[0], sl[0].stop + 1)
                x0, x1 = max(0, sl[1].start - 1), min(L.shape[1], sl[1].stop + 1)
                m = lab[y0:y1, x0:x1] == cid
                ring = ndimage.binary_dilation(m) & ~m
                nb = L[y0:y1, x0:x1][ring]
                nb = nb[nb != g]
                if nb.size == 0:
                    continue
                L[y0:y1, x0:x1][m] = np.bincount(nb).argmax()
                changed += 1
        merged += changed
        if not changed:
            break
    return L, merged

def main():
    dry = '--dry-run' in sys.argv
    data_path = ROOT / 'src/data/artworks.json'
    data = json.loads(data_path.read_text())
    total = 0
    for a in data['artworks']:
        p = ROOT / 'public/art' / a['id'] / 'labels.png'
        im = Image.open(p)
        L = np.array(im)
        if L.ndim == 3:
            L = L[..., 0]
        C, n = clean(L)
        assert set(np.unique(C)) == set(np.unique(L)), a['id']
        total += n
        counts = np.bincount((C // a['labelScale']).ravel(), minlength=len(a['groups']))
        for gi, g in enumerate(a['groups']):
            g['area'] = round(float(counts[gi]) / C.size, 5)
        print(f"{a['id']:26s} merged {n:4d} fragments")
        if not dry:
            Image.fromarray(C.astype(np.uint8), mode='L').save(p, optimize=True)
    if not dry:
        data_path.write_text(json.dumps(data, separators=(',', ':'), ensure_ascii=False))
    print('total merged', total)

if __name__ == '__main__':
    main()
