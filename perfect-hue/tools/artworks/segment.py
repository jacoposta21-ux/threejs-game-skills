"""Perfect Hue — Art Restoration: colour segmentation pipeline.

For every artwork in catalog.json this script
  1. loads the downloaded original and applies an optional manual crop,
  2. writes the play image (WebP, long side IMAGE_SIZE) and a museum thumbnail,
  3. clusters perceptually similar colours in CIELAB (k-means, deterministic),
  4. assigns every pixel to a group, smooths the label map with a majority
     filter and dissolves tiny islands so masks are made of meaningful regions
     (one group may still span many separate areas of the painting),
  5. measures each group: representative colour (Lab median), mean luminance,
     area and a seed point deep inside its largest region,
  6. writes a lossless label map (PNG, value = group * LABEL_SCALE) and
     segments.json for the recipe fitter (tools/artworks/fit.ts).

Usage: python3 -I segment.py <download dir> <out public/art dir> [id ...]
Manual review: catalog.json accepts per-artwork "crop": [l, t, r, b] fractions,
"colors" (group count) and "merge": [[a, b], ...] (merge groups after review).
"""
import json, os, sys
import numpy as np
import cv2
from PIL import Image

IMAGE_SIZE = 1400
THUMB_SIZE = 480
LABEL_SCALE = 12
# Groups closer than this (CIELAB distance) would be indistinguishable to play: merge them.
MIN_SEP = 7.0
HERE = os.path.dirname(os.path.abspath(__file__))


def srgb_to_lab(rgb):
    c = rgb.astype(np.float32) / 255.0
    lin = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    m = np.array([[0.4124564, 0.3575761, 0.1804375], [0.2126729, 0.7151522, 0.072175], [0.0193339, 0.119192, 0.9503041]], np.float32)
    xyz = lin @ m.T
    xyz /= np.array([0.95047, 1.0, 1.08883], np.float32)
    f = np.where(xyz > 216 / 24389, np.cbrt(xyz), (24389 / 27 * xyz + 16) / 116)
    L = 116 * f[..., 1] - 16
    a = 500 * (f[..., 0] - f[..., 1])
    b = 200 * (f[..., 1] - f[..., 2])
    return np.stack([L, a, b], -1), lin


def lab_to_hex(lab):
    L, a, b = lab
    fy = (L + 16) / 116; fx = fy + a / 500; fz = fy - b / 200
    def inv(t): return t ** 3 if t ** 3 > 216 / 24389 else (116 * t - 16) / (24389 / 27)
    x, y, z = inv(fx) * 0.95047, inv(fy), inv(fz) * 1.08883
    r = 3.2404542 * x - 1.5371385 * y - 0.4985314 * z
    g = -0.969266 * x + 1.8760108 * y + 0.041556 * z
    bb = 0.0556434 * x - 0.2040259 * y + 1.0572252 * z
    def enc(c):
        c = min(1, max(0, c))
        return 12.92 * c if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055
    return '#' + ''.join(f'{round(enc(v) * 255):02X}' for v in (r, g, bb))


def majority(labels, k, win, valid=None):
    """Majority filter: each pixel takes the most common label in a win×win box."""
    best = np.full(labels.shape, -1.0, np.float32)
    out = labels.copy()
    for g in range(k):
        m = (labels == g).astype(np.float32)
        if valid is not None: m *= valid
        s = cv2.boxFilter(m, -1, (win, win), normalize=False, borderType=cv2.BORDER_REFLECT)
        upd = s > best
        best[upd] = s[upd]; out[upd] = g
    return out, best


def dissolve_islands(labels, k, min_area):
    """Reassign connected components smaller than min_area to surrounding groups."""
    for _ in range(4):
        hole = np.zeros(labels.shape, np.uint8)
        for g in range(k):
            m = (labels == g).astype(np.uint8)
            n, cc, stats, _ = cv2.connectedComponentsWithStats(m, connectivity=8)
            small = np.where(stats[1:, cv2.CC_STAT_AREA] < min_area)[0] + 1
            if len(small): hole[np.isin(cc, small)] = 1
        if not hole.any(): return labels
        valid = (1 - hole).astype(np.float32)
        win = 9
        while hole.any() and win < 400:
            filled, score = majority(labels, k, win, valid)
            ok = (hole == 1) & (score > 0)
            labels[ok] = filled[ok]; hole[ok] = 0; valid[ok] = 1
            win *= 2
    return labels


def process(aid, entry, src, out_root):
    im = Image.open(src).convert('RGB')
    if 'crop' in entry:
        l, t, r, b = entry['crop']; W, H = im.size
        im = im.crop((round(l * W), round(t * H), round(r * W), round(b * H)))
    sc = IMAGE_SIZE / max(im.size)
    if sc < 1: im = im.resize((round(im.width * sc), round(im.height * sc)), Image.LANCZOS)
    W, H = im.size
    out = os.path.join(out_root, aid); os.makedirs(out, exist_ok=True)
    im.save(os.path.join(out, 'image.webp'), 'WEBP', quality=84, method=6)
    th = im.copy(); th.thumbnail((THUMB_SIZE, THUMB_SIZE), Image.LANCZOS)
    th.save(os.path.join(out, 'thumb.webp'), 'WEBP', quality=80, method=6)

    rgb = np.asarray(im)
    lab, lin = srgb_to_lab(rgb)
    # Cluster on a smoothed, downsampled copy: brush noise should not create groups.
    small = cv2.resize(cv2.GaussianBlur(rgb, (0, 0), 2.0), (max(1, W // 4), max(1, H // 4)), interpolation=cv2.INTER_AREA)
    slab, _ = srgb_to_lab(small)
    data = slab.reshape(-1, 3).astype(np.float32)
    k = int(entry['colors']) + int(entry.get('extra', 2))
    cv2.setRNGSeed(1234)
    _, _, centers = cv2.kmeans(data, k, None, (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 60, 0.2), 6, cv2.KMEANS_PP_CENTERS)
    # Assign full-resolution pixels from a lightly smoothed image (keeps edges, drops grain).
    blab, _ = srgb_to_lab(cv2.bilateralFilter(rgb, 9, 40, 5))
    d = ((blab.reshape(-1, 1, 3) - centers.reshape(1, -1, 3)) ** 2).sum(-1)
    labels = d.argmin(1).reshape(H, W).astype(np.int32)
    for a, b in entry.get('merge', []): labels[labels == b] = a
    labels, _ = majority(labels, k, 7)
    labels = dissolve_islands(labels, k, max(60, int(W * H * 0.00012)))
    # Merge groups that ended up tiny or perceptually redundant until the target count.
    def stats():
        res = []
        for g in range(k):
            m = labels == g
            res.append((g, int(m.sum()), np.median(lab[m], 0) if m.any() else None))
        return res
    target = int(entry['colors'])
    while True:
        st = [s for s in stats() if s[1] > 0]
        def closest():
            return min(float(np.linalg.norm(st[i][2] - st[j][2])) for i in range(len(st)) for j in range(i + 1, len(st))) if len(st) > 1 else 99
        if len(st) <= target and min(s[1] for s in st) >= W * H * 0.006 and closest() >= MIN_SEP: break
        st.sort(key=lambda s: s[1])
        g, _, c = st[0]
        others = [s for s in st if s[0] != g]
        if len(st) > target or (st[0][1] >= W * H * 0.006 and closest() < MIN_SEP):
            # Merge the pair of groups that is closest in colour (area breaks ties).
            best = None
            for i in range(len(st)):
                for j in range(i + 1, len(st)):
                    dd = float(np.linalg.norm(st[i][2] - st[j][2])) * (1 + 0.15 * min(st[i][1], st[j][1]) / (W * H) * 10)
                    if best is None or dd < best[0]: best = (dd, st[i], st[j])
            _, a, b = best
            small_g, big_g = (a, b) if a[1] < b[1] else (b, a)
            labels[labels == small_g[0]] = big_g[0]
        else:
            near = min(others, key=lambda s: float(np.linalg.norm(s[2] - c)))
            labels[labels == g] = near[0]
    labels = dissolve_islands(labels, k, max(60, int(W * H * 0.00012)))
    used = [g for g in range(k) if (labels == g).any()]
    # Palette order: dark to light, so neighbouring chips read as a value scale.
    med = {g: np.median(lab[labels == g], 0) for g in used}
    used.sort(key=lambda g: (round(med[g][0] / 12), np.arctan2(med[g][2], med[g][1])))
    remap = np.zeros(k, np.int32)
    for i, g in enumerate(used): remap[g] = i
    labels = remap[labels]
    Y = lin @ np.array([0.2126729, 0.7151522, 0.072175], np.float32)
    groups = []
    for i, g in enumerate(used):
        m = (labels == i)
        n, cc, st, _ = cv2.connectedComponentsWithStats(m.astype(np.uint8), connectivity=8)
        big = 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))
        dist = cv2.distanceTransform((cc == big).astype(np.uint8), cv2.DIST_L2, 5)
        y, x = np.unravel_index(int(np.argmax(dist)), dist.shape)
        L = np.median(lab[m], 0)
        groups.append({
            'hex': lab_to_hex(L), 'lab': [round(float(v), 2) for v in L],
            'area': round(float(m.mean()), 5), 'lum': round(float(Y[m].mean()), 5),
            'regions': int(n - 1), 'seed': [round(x / W, 4), round(y / H, 4)],
        })
    Image.fromarray((labels * LABEL_SCALE).astype(np.uint8), 'L').save(os.path.join(out, 'labels.png'), optimize=True)
    return {'width': W, 'height': H, 'labelScale': LABEL_SCALE, 'groups': groups}


def main():
    dl, out_root = sys.argv[1], sys.argv[2]
    only = set(sys.argv[3:])
    cat = json.load(open(os.path.join(HERE, 'catalog.json')))
    seg_path = os.path.join(HERE, 'segments.json')
    seg = json.load(open(seg_path)) if os.path.exists(seg_path) else {}
    for e in cat['artworks']:
        aid = e['id']
        if only and aid not in only: continue
        src = os.path.join(dl, aid + '.img')
        if not os.path.exists(src): print('missing', aid); continue
        seg[aid] = process(aid, e, src, out_root)
        print(aid, len(seg[aid]['groups']), 'groups', flush=True)
        json.dump(seg, open(seg_path, 'w'), indent=1)


if __name__ == '__main__':
    main()
