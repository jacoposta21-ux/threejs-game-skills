import type { ArtworkDef } from './ArtworkTypes';
import { artUrl } from './ArtworkDB';
import { buildZones, type ZoneMap } from './Zones';

export interface ArtworkAssets {
  id: string;
  image: ImageBitmap;
  /** One byte per pixel: colour group index (row 0 = top). */
  labels: Uint8Array;
  /** What one touch paints: connected pieces of the groups. */
  zones: ZoneMap;
  width: number;
  height: number;
}

const cache = new Map<string, Promise<ArtworkAssets>>();
const order: string[] = [];
const MAX_CACHED = 2;
/** The painting on screen: never evicted or closed (WebGL may need to re-upload it after a context loss). */
let pinned: string | null = null;

export function pinArtwork(id: string | null): void {
  pinned = id;
}

async function bitmap(url: string): Promise<ImageBitmap> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load ${url} (${res.status})`);
  const blob = await res.blob();
  // No colour management: the play image must keep its exact pixel values, and
  // the label map is data, not a picture.
  return createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
}

async function load(a: ArtworkDef): Promise<ArtworkAssets> {
  const [image, lab] = await Promise.all([bitmap(artUrl(a, 'image.webp')), bitmap(artUrl(a, 'labels.png'))]);
  const c = document.createElement('canvas');
  c.width = lab.width;
  c.height = lab.height;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(lab, 0, 0);
  const px = ctx.getImageData(0, 0, lab.width, lab.height).data;
  const labels = new Uint8Array(lab.width * lab.height);
  const max = a.groups.length - 1;
  for (let i = 0, j = 0; i < labels.length; i++, j += 4) labels[i] = Math.min(max, Math.round(px[j] / a.labelScale));
  const width = lab.width, height = lab.height;
  lab.close();
  return { id: a.id, image, labels, zones: buildZones(labels, width, height, a.groups.length), width, height };
}

/** Loads (and caches the two most recent) artworks; nothing is fetched until a work is opened. */
export function loadArtwork(a: ArtworkDef): Promise<ArtworkAssets> {
  let p = cache.get(a.id);
  if (!p) {
    p = load(a);
    p.catch(() => cache.delete(a.id));
    cache.set(a.id, p);
  }
  const k = order.indexOf(a.id);
  if (k >= 0) order.splice(k, 1);
  order.push(a.id);
  for (let i = 0; order.length > MAX_CACHED && i < order.length; ) {
    const old = order[i];
    if (old === pinned || old === a.id) {
      i++;
      continue;
    }
    order.splice(i, 1);
    const q = cache.get(old);
    cache.delete(old);
    // Close the bitmap a little later, and only if it has not been reopened/pinned meanwhile.
    q?.then((x) => setTimeout(() => !cache.has(old) && pinned !== old && x.image.close(), 2000)).catch(() => undefined);
  }
  return p;
}

/** Warm the network cache for the next work without decoding it. */
export function prefetchArtwork(a: ArtworkDef): void {
  for (const f of ['image.webp', 'labels.png'] as const) fetch(artUrl(a, f)).catch(() => undefined);
}
