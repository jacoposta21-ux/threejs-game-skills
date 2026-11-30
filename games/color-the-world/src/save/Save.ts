// Versioned persistence: JSON state in localStorage (with backup slot), paint masks compressed in IndexedDB.
import { LAYOUT_VERSION, migrate, type GameState } from '../game/State';

const KEY = 'ctw.save';
const BACKUP = 'ctw.save.bak';
const DB = 'ctw-db';
const STORE = 'blobs';

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPut(key: string, value: Blob | Uint8Array): Promise<boolean> {
  const db = await openDb();
  if (!db) return false;
  return new Promise((resolve) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => resolve(false);
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).get(key);
    req.onsuccess = () => resolve((req.result as T) ?? null);
    req.onerror = () => resolve(null);
  });
}

async function idbClear(): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

/** Run-length encode bytes (masks are dominated by long 0 / 255 runs). Fallback when CompressionStream is missing. */
export function rleEncode(data: Uint8Array): Uint8Array {
  const out: number[] = [];
  let i = 0;
  while (i < data.length) {
    const v = data[i];
    let run = 1;
    while (i + run < data.length && data[i + run] === v && run < 65535) run++;
    out.push(v, run & 255, run >> 8);
    i += run;
  }
  return new Uint8Array(out);
}

export function rleDecode(src: Uint8Array, length: number): Uint8Array {
  const out = new Uint8Array(length);
  let o = 0;
  for (let i = 0; i + 2 < src.length && o < length; i += 3) {
    const run = src[i + 1] | (src[i + 2] << 8);
    out.fill(src[i], o, Math.min(length, o + run));
    o += run;
  }
  return out;
}

async function compress(data: Uint8Array): Promise<{ codec: 'deflate' | 'rle'; bytes: Uint8Array }> {
  if (typeof CompressionStream !== 'undefined') {
    try {
      const cs = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'));
      const buf = new Uint8Array(await new Response(cs).arrayBuffer());
      return { codec: 'deflate', bytes: buf };
    } catch {
      /* fall through */
    }
  }
  return { codec: 'rle', bytes: rleEncode(data) };
}

async function decompress(codec: string, bytes: Uint8Array, length: number): Promise<Uint8Array> {
  if (codec === 'deflate') {
    const ds = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'));
    const raw = new Uint8Array(await new Response(ds).arrayBuffer());
    if (raw.length !== length) throw new Error('mask size mismatch');
    return raw;
  }
  return rleDecode(bytes, length);
}

export interface MaskPayload {
  atlas: Uint8Array;
  restorables: Uint8Array;
}

export class SaveManager {
  private saving = false;
  lastSaveAt = 0;
  lastMaskBytes = 0;

  hasSave(): boolean {
    try {
      return !!localStorage.getItem(KEY) || !!localStorage.getItem(BACKUP);
    } catch {
      return false;
    }
  }

  loadState(): GameState | null {
    for (const k of [KEY, BACKUP]) {
      try {
        const raw = localStorage.getItem(k);
        if (!raw) continue;
        const parsed = JSON.parse(raw) as Partial<GameState>;
        if (typeof parsed !== 'object' || parsed === null || typeof parsed.coins !== 'number') continue;
        return migrate(parsed);
      } catch {
        /* corrupted → try backup */
      }
    }
    return null;
  }

  async loadMasks(atlasLen: number, restLen: number): Promise<MaskPayload | null> {
    try {
      const meta = await idbGet<{ codec: string; layout: number; restorables: number[] }>('meta');
      if (!meta || meta.layout !== LAYOUT_VERSION) return null;
      const bytes = await idbGet<Uint8Array>('atlas');
      if (!bytes) return null;
      const atlas = await decompress(meta.codec, new Uint8Array(bytes), atlasLen);
      const rest = new Uint8Array(restLen);
      rest.set(meta.restorables.slice(0, restLen));
      return { atlas, restorables: rest };
    } catch {
      return null;
    }
  }

  /** Save state synchronously (small) and masks asynchronously (large, compressed off the hot path). */
  async save(state: GameState, masks: MaskPayload | null): Promise<void> {
    if (this.saving) return;
    this.saving = true;
    try {
      const json = JSON.stringify(state);
      try {
        const prev = localStorage.getItem(KEY);
        if (prev) localStorage.setItem(BACKUP, prev);
        localStorage.setItem(KEY, json);
      } catch {
        /* quota — masks still go to IDB */
      }
      if (masks) {
        const { codec, bytes } = await compress(masks.atlas);
        this.lastMaskBytes = bytes.byteLength;
        await idbPut('atlas', bytes);
        await idbPut('meta', { codec, layout: LAYOUT_VERSION, restorables: Array.from(masks.restorables) } as unknown as Uint8Array);
      }
      this.lastSaveAt = performance.now();
    } finally {
      this.saving = false;
    }
  }

  async wipe(): Promise<void> {
    try {
      localStorage.removeItem(KEY);
      localStorage.removeItem(BACKUP);
    } catch {
      /* ignore */
    }
    await idbClear();
  }
}
