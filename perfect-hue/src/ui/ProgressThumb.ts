import type { ArtworkDef } from '../art/ArtworkTypes';
import { artUrl } from '../art/ArtworkDB';
import type { ArtProgress } from '../art/Progression';

/**
 * A thumbnail that shows the real state of a restoration: groups already
 * restored in their original colours, the rest in the aged grey the workspace
 * uses. Built from the work's own thumbnail and colour-group mask, on demand
 * (menu easel and in-progress museum frames only), and cached per state.
 */
const cache = new Map<string, Promise<string>>();

function img(url: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const i = new Image();
    i.decoding = 'async';
    i.onload = () => res(i);
    i.onerror = () => rej(new Error(`Could not load ${url}`));
    i.src = url;
  });
}

export function progressThumbUrl(a: ArtworkDef, p: ArtProgress | undefined): Promise<string> {
  const done = a.groups.map((_g, i) => (p && p.groups[i] !== undefined ? 1 : 0));
  const key = `${a.id}:${done.join('')}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = (async () => {
      const [thumb, labels] = await Promise.all([img(artUrl(a, 'thumb.webp')), img(artUrl(a, 'labels.png'))]);
      const w = thumb.naturalWidth, h = thumb.naturalHeight;
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(labels, 0, 0, w, h);
      const lab = ctx.getImageData(0, 0, w, h).data;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(thumb, 0, 0, w, h);
      const im = ctx.getImageData(0, 0, w, h);
      const px = im.data;
      const max = a.groups.length - 1;
      for (let i = 0; i < px.length; i += 4) {
        const g = Math.min(max, Math.round(lab[i] / a.labelScale));
        if (done[g]) continue;
        // Aged grey: luminance with a faint warm varnish, as in the workspace.
        const y = px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11;
        px[i] = Math.min(255, y * 0.97 + 10);
        px[i + 1] = Math.min(255, y * 0.94 + 8);
        px[i + 2] = Math.min(255, y * 0.86 + 4);
      }
      ctx.putImageData(im, 0, 0);
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/webp', 0.86));
      return blob ? URL.createObjectURL(blob) : c.toDataURL();
    })();
    hit.catch(() => cache.delete(key));
    cache.set(key, hit);
  }
  return hit;
}
