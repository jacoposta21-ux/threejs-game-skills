/**
 * Versioned, validated persistence. Every field is sanitised against the shipped
 * catalogue on load, so corrupt, partial or outdated saves degrade to defaults
 * instead of crashing. On CrazyGames the Data Module is the source of truth;
 * localStorage is the standalone store and a same-lineage safety copy.
 */
import type { CrazyGamesService } from './CrazyGamesService';
import type { ArtProgress } from '../art/Progression';
import { PIGMENT_COUNT } from '../colors/Pigments';

export const SAVE_KEY = 'perfect-hue.save';
/** v4–v5: Art Restoration (v5 adds save lineage/revision). Earlier versions belonged to the colour-puzzle game. */
export const SAVE_VERSION = 5;

export interface Settings {
  sfx: number;
  music: number;
  reducedMotion: boolean;
  highContrast: boolean;
  showNumbers: boolean;
  quality: 'auto' | 'low' | 'medium' | 'high';
  holdToPour: boolean;
  /** Interface appearance. 'auto' follows the system preference. */
  appearance: 'light' | 'dark' | 'auto';
  /** Gentle textual mixing hints (too dark, too warm…) under the comparison swatches. */
  colorHints: boolean;
  /** Tint the selected area of the painting with the current mix while mixing. */
  livePreview: boolean;
}

/** A Creative Studio reinterpretation: replacement colours per group. Saved apart from faithful restorations. */
export interface Creation {
  id: string;
  art: string;
  name: string;
  tints: Record<string, string>;
  date: string;
}

export interface SaveMeta {
  /** Wall-clock time of the last write (ms). */
  savedAt: number;
  /** Monotonic write counter within one lineage. */
  rev: number;
  /** Random id fixed when a save is first created; copies of it share the lineage. */
  lineage: string;
}

export interface SaveData {
  version: number;
  meta: SaveMeta;
  restoration: Record<string, ArtProgress>;
  lastArt: string;
  creations: Creation[];
  settings: Settings;
  stats: { pours: number; colorsRestored: number; tutorialSeen: boolean; hintsUsed: number; paintingsCompleted: number };
}

/** What the validator needs to know about the shipped catalogue. */
export interface CatalogInfo {
  /** artwork id → number of colour groups */
  groups: Record<string, number>;
  jarCapacity: number;
}

const newLineage = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

export function defaultSave(): SaveData {
  return {
    version: SAVE_VERSION,
    meta: { savedAt: 0, rev: 0, lineage: newLineage() },
    restoration: {},
    lastArt: '',
    creations: [],
    settings: { sfx: 0.8, music: 0.4, reducedMotion: false, highContrast: false, showNumbers: true, quality: 'auto', holdToPour: true, appearance: 'light', colorHints: true, livePreview: true },
    stats: { pours: 0, colorsRestored: 0, tutorialSeen: false, hintsUsed: 0, paintingsCompleted: 0 },
  };
}

const num = (v: unknown, d: number, min = -Infinity, max = Infinity) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d);
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
const str = (v: unknown, d: string) => (typeof v === 'string' && v.length < 200 ? v : d);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const ID = /^[a-z0-9-]{1,48}$/;
const HEX = /^#[0-9A-F]{6}$/i;
const GKEY = /^\d{1,2}$/;

/** Sanitise one jar (pigment units). Returns null if empty or impossible. */
function cleanJar(a: unknown, capacity: number): number[] | null {
  if (!Array.isArray(a)) return null;
  const units = Array.from({ length: PIGMENT_COUNT }, (_x, i) => Math.floor(num(a[i], 0, 0, capacity)));
  const total = units.reduce((s, x) => s + x, 0);
  if (total === 0 || total > capacity) return null;
  return units;
}

/**
 * Upgrade older versions, then sanitise every field against the real catalogue.
 * Never throws.
 *  - v1–v3 (the colour-puzzle game): their levels no longer exist; settings carry over.
 *  - v4 → v5: adds meta (save lineage/revision) and new stats; progress is kept.
 * Unknown artworks, group indices beyond a painting's groups and jars holding more
 * than the jar can contain are dropped.
 */
export function sanitize(raw: unknown, catalog?: CatalogInfo): SaveData {
  const d = defaultSave();
  const r = obj(raw);
  const s = obj(r.settings);
  const q = s.quality;
  d.settings = {
    sfx: num(s.sfx, d.settings.sfx, 0, 1),
    music: num(s.music, d.settings.music, 0, 1),
    reducedMotion: bool(s.reducedMotion, d.settings.reducedMotion),
    highContrast: bool(s.highContrast, false),
    showNumbers: bool(s.showNumbers, true),
    quality: q === 'low' || q === 'medium' || q === 'high' || q === 'auto' ? q : 'auto',
    holdToPour: bool(s.holdToPour, true),
    appearance: s.appearance === 'dark' || s.appearance === 'auto' ? s.appearance : 'light',
    colorHints: bool(s.colorHints, true),
    livePreview: bool(s.livePreview, true),
  };
  const m = obj(r.meta);
  d.meta = {
    savedAt: num(m.savedAt, 0, 0, 1e14),
    rev: Math.floor(num(m.rev, 0, 0, 1e12)),
    lineage: typeof m.lineage === 'string' && /^[a-z0-9]{6,40}$/.test(m.lineage) ? m.lineage : d.meta.lineage,
  };
  if (typeof r.version !== 'number' || r.version < 4) return d;
  const cap = catalog?.jarCapacity ?? 16;
  for (const [id, v] of Object.entries(obj(r.restoration))) {
    if (!ID.test(id)) continue;
    const nGroups = catalog ? catalog.groups[id] : 64;
    if (nGroups === undefined) continue; // painting no longer in the catalogue
    const okGroup = (k: string) => GKEY.test(k) && +k < nGroups;
    const o = obj(v);
    const p: ArtProgress = { groups: {}, jars: {}, current: 0, started: str(o.started, new Date(0).toISOString()).slice(0, 40) };
    const cur = Math.floor(num(o.current, 0, 0, 63));
    p.current = cur < nGroups ? cur : 0;
    for (const [k, a] of Object.entries(obj(o.groups))) if (okGroup(k) && typeof a === 'number' && Number.isFinite(a)) p.groups[k] = num(a, 0, 0, 100);
    for (const [k, a] of Object.entries(obj(o.jars))) {
      if (!okGroup(k)) continue;
      const j = cleanJar(a, cap);
      if (j) p.jars[k] = j;
    }
    const res = cleanJar(o.reserve, cap);
    if (res) p.reserve = res;
    if (typeof o.completed === 'string' && (!catalog || Object.keys(p.groups).length === nGroups)) p.completed = o.completed.slice(0, 40);
    d.restoration[id] = p;
  }
  const last = str(r.lastArt, '');
  d.lastArt = ID.test(last) && (!catalog || catalog.groups[last] !== undefined) ? last : '';
  if (Array.isArray(r.creations)) {
    for (const c of r.creations.slice(0, 200)) {
      const o = obj(c);
      const art = str(o.art, '');
      if (!ID.test(art) || (catalog && catalog.groups[art] === undefined)) continue;
      const tints: Record<string, string> = {};
      for (const [k, v] of Object.entries(obj(o.tints))) if (GKEY.test(k) && (!catalog || +k < catalog.groups[art]) && typeof v === 'string' && HEX.test(v)) tints[k] = v.toUpperCase();
      d.creations.push({ id: str(o.id, `c-${d.creations.length}`).slice(0, 40), art, name: str(o.name, 'Untitled').slice(0, 40), tints, date: str(o.date, new Date(0).toISOString()).slice(0, 40) });
    }
  }
  const st = obj(r.stats);
  d.stats = {
    pours: Math.floor(num(st.pours, 0, 0, 1e9)),
    colorsRestored: Math.floor(num(st.colorsRestored, 0, 0, 1e7)),
    tutorialSeen: bool(st.tutorialSeen, false),
    hintsUsed: Math.floor(num(st.hintsUsed, 0, 0, 1e7)),
    paintingsCompleted: Math.floor(num(st.paintingsCompleted, 0, 0, 1e5)),
  };
  return d;
}

/** Parse without throwing; null when unreadable. */
function parse(raw: string | null): { data: unknown } | null {
  if (!raw) return null;
  try {
    return { data: JSON.parse(raw) };
  } catch {
    return null;
  }
}

/**
 * Choose between the platform copy and the local copy.
 *  - On CrazyGames the Data Module is authoritative (per the SDK docs).
 *  - The local copy only wins if it is the *same save lineage* and strictly newer
 *    (e.g. the tab closed inside the Data Module's write debounce). A local save
 *    from another lineage (an older guest session, another account) never
 *    overwrites the platform save.
 *  - With no platform copy yet, an existing local save is migrated into it.
 */
export function chooseSave(cloud: SaveData | null, local: SaveData | null): { data: SaveData | null; source: 'cloud' | 'local' | 'none'; migrate: boolean } {
  if (cloud && local) {
    const sameLine = cloud.meta.lineage === local.meta.lineage;
    if (sameLine && (local.meta.rev > cloud.meta.rev || (local.meta.rev === cloud.meta.rev && local.meta.savedAt > cloud.meta.savedAt))) return { data: local, source: 'local', migrate: false };
    return { data: cloud, source: 'cloud', migrate: false };
  }
  if (cloud) return { data: cloud, source: 'cloud', migrate: false };
  if (local) return { data: local, source: 'local', migrate: true };
  return { data: null, source: 'none', migrate: false };
}

export class SaveManager {
  data: SaveData;
  private timer: ReturnType<typeof setTimeout> | null = null;
  corrupted = false;
  source: 'cloud' | 'local' | 'none' = 'none';

  constructor(
    private cg: CrazyGamesService | null = null,
    private storage: Storage | null = typeof localStorage !== 'undefined' ? localStorage : null,
    private catalog?: CatalogInfo,
  ) {
    this.data = this.load();
  }

  private localRaw(): string | null {
    try {
      return this.storage?.getItem(SAVE_KEY) ?? null;
    } catch {
      return null;
    }
  }

  /** True when the CrazyGames Data Module is usable: then it is the source of truth. */
  get cloudActive(): boolean {
    return !!this.cg && this.cg.active && this.cg.dataAvailable;
  }

  load(): SaveData {
    const lraw = this.localRaw();
    const craw = this.cloudActive ? this.cg!.dataGet(SAVE_KEY) : null;
    const lp = parse(lraw), cp = parse(craw);
    if ((lraw && !lp) || (craw && !cp)) {
      this.corrupted = true;
      // Keep unreadable blobs for support, then carry on with whatever is readable.
      try {
        if (lraw && !lp) this.storage?.setItem(SAVE_KEY + '.corrupt', lraw.slice(0, 100000));
        if (craw && !cp) this.storage?.setItem(SAVE_KEY + '.corrupt-cloud', craw.slice(0, 100000));
      } catch {
        /* ignore */
      }
    }
    const local = lp ? sanitize(lp.data, this.catalog) : null;
    const cloud = cp ? sanitize(cp.data, this.catalog) : null;
    const pick = chooseSave(this.cloudActive ? cloud : null, local);
    this.source = pick.source;
    const data = pick.data ?? defaultSave();
    data.version = SAVE_VERSION;
    if (pick.migrate && this.cloudActive) {
      this.data = data;
      this.write(); // copy existing local progress into the Data Module once
    }
    return data;
  }

  /** Re-read once the SDK is ready (the Data Module is authoritative there). */
  reloadFromCloud(): void {
    this.data = this.load();
  }

  private write(): void {
    this.timer = null;
    this.data.meta.rev++;
    this.data.meta.savedAt = Date.now();
    const json = JSON.stringify(this.data);
    try {
      this.storage?.setItem(SAVE_KEY, json);
    } catch {
      /* storage full or disabled: keep playing */
    }
    if (this.cloudActive && json.length < 1_000_000) this.cg!.dataSet(SAVE_KEY, json);
  }

  save(immediate = false): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    if (immediate) this.write();
    else this.timer = setTimeout(() => this.write(), 400);
  }

  reset(): void {
    const meta = this.data.meta;
    this.data = defaultSave();
    this.data.meta = { ...meta };
    this.save(true);
  }
}
