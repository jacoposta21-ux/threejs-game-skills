import type { ArtworkDef } from './ArtworkTypes';
import type { ArtworkAssets } from './ArtworkAssets';
import { artUrl } from './ArtworkDB';
import { hexToRgb, srgbToLinear } from '../colors/ColorMath';

/**
 * A player's version of a painting, drawn without the GPU: the museum, the list
 * of versions and the PNG export all use it. The maths is the one of the canvas
 * in the studio (PaintLayer): the colour of a region carries the original's own
 * light, shade and local variation, and a region painted in its original colour
 * gives back the original pixels.
 */
const LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) LIN[i] = srgbToLinear(i / 255);
const ENC = new Uint8ClampedArray(4097);
for (let i = 0; i <= 4096; i++) {
  const v = i / 4096;
  ENC[i] = Math.round((v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) * 255);
}
const enc = (v: number) => (v <= 0 ? 0 : v >= 1 ? 255 : ENC[(v * 4096 + 0.5) | 0]);

/** How regions without a colour of their own look. */
export type Blank = 'original' | 'grey';

/**
 * Recolour RGBA pixels in place. `label(i)` gives the region of pixel i.
 * Regions missing from `tints` stay as the original, or as the bare grey canvas.
 */
export function tintPixels(px: Uint8ClampedArray, label: (i: number) => number, a: ArtworkDef, tints: Record<string, string>, blank: Blank): void {
  const info = a.groups.map((g, i) => {
    const hex = tints[String(i)];
    if (!hex || hex.toUpperCase() === g.original.toUpperCase()) return hex ? 'same' as const : null;
    const lin = (h: string) => hexToRgb(h).map(srgbToLinear);
    return { c: lin(hex), m: lin(g.original), lum: Math.max(0.004, g.lum) };
  });
  for (let i = 0, j = 0; j < px.length; i++, j += 4) {
    const t = info[label(i)];
    if (t === 'same' || (t === null && blank === 'original')) continue;
    const r = LIN[px[j]], g = LIN[px[j + 1]], b = LIN[px[j + 2]];
    const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (t === null || t === undefined) {
      const y = L * 0.94 + 0.012;
      px[j] = enc(y * 1.03);
      px[j + 1] = enc(y);
      px[j + 2] = enc(y * 0.93);
      continue;
    }
    let s = Math.min(3, L / t.lum);
    if (s > 1) s = 1 + (s - 1) * 0.55;
    px[j] = enc(t.c[0] * s + r - t.m[0] * s);
    px[j + 1] = enc(t.c[1] * s + g - t.m[1] * s);
    px[j + 2] = enc(t.c[2] * s + b - t.m[2] * s);
  }
}

/** The full-resolution version of a loaded painting. */
export function renderVersion(a: ArtworkDef, assets: ArtworkAssets, tints: Record<string, string>, blank: Blank = 'original'): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = assets.width;
  c.height = assets.height;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(assets.image, 0, 0);
  const im = ctx.getImageData(0, 0, c.width, c.height);
  tintPixels(im.data, (i) => assets.labels[i], a, tints, blank);
  ctx.putImageData(im, 0, 0);
  return c;
}

export function toPng(c: HTMLCanvasElement): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('PNG export failed'))), 'image/png'));
}

/** Offer a blob as a file. */
export function download(b: Blob, name: string): void {
  const url = URL.createObjectURL(b);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function img(url: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const i = new Image();
    i.decoding = 'async';
    i.onload = () => res(i);
    i.onerror = () => rej(new Error(`Could not load ${url}`));
    i.src = url;
  });
}

/** Bounded LRU of rendered thumbnails: each entry owns one object URL. */
export const THUMB_CACHE_LIMIT = 40;
const cache = new Map<string, Promise<string>>();

function drop(key: string): void {
  const hit = cache.get(key);
  cache.delete(key);
  // Revoked after a delay so an <img> still decoding it is not cut off.
  hit?.then((u) => { if (u.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(u), 8000); }, () => undefined);
}

export function thumbCacheSize(): number {
  return cache.size;
}

/** Thumbnail of a version (object URL), built from the work's own thumbnail and region mask. */
export function versionThumb(a: ArtworkDef, tints: Record<string, string>, blank: Blank): Promise<string> {
  const key = `${a.id}:${blank}:${a.groups.map((_g, i) => tints[String(i)] ?? '').join(',')}`;
  let hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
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
    const max = a.groups.length - 1;
    tintPixels(im.data, (i) => Math.min(max, Math.round(lab[i * 4] / a.labelScale)), a, tints, blank);
    ctx.putImageData(im, 0, 0);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/webp', 0.88));
    return blob ? URL.createObjectURL(blob) : c.toDataURL();
  })();
  hit.catch(() => cache.delete(key));
  cache.set(key, hit);
  while (cache.size > THUMB_CACHE_LIMIT) drop(cache.keys().next().value as string);
  return hit;
}
