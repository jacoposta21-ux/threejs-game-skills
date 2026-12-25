/**
 * Versioned, validated persistence. Every field is sanitised against the shipped
 * catalogue on load, so corrupt, partial or outdated saves degrade to defaults
 * instead of crashing. On CrazyGames the Data Module is the source of truth;
 * localStorage is the standalone store and a same-lineage safety copy.
 */
import type { Daily } from '../art/Daily';
import { frameById } from '../art/Frames';
import { moodById } from '../art/Moods';
import type { CrazyGamesService } from './CrazyGamesService';
import type { ArtProgress } from '../art/Progression';
import { PIGMENT_COUNT } from '../colors/Pigments';

export const SAVE_KEY = 'perfect-hue.save';
/**
 * v4–v5: Art Restoration (v5 adds save lineage/revision). v6: free painting — the canvas
 * colours are saved with the work and any similarity counts as painted.
 * v7: colours can also be saved per zone ("g.k"), next to the whole groups ("g") of v6.
 * Earlier versions belonged to the colour-puzzle game.
 */
export const SAVE_VERSION = 7;
export const MAX_CREATIONS = 200;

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
  /** Kept from v6 saves (strokes are always guided by the zones now). */
  guided: boolean;
  /** Marks on the areas still to paint. */
  marks: boolean;
}

/** A saved version of a painting: the player's colour per region (regions not listed keep the original). */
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
  /** The painting of the day, and tomorrow's. */
  daily: Daily | null;
  /** Calendar days on which a painting was finished, oldest first. They only add up: missing a day costs nothing. */
  days: string[];
  /** Moods found so far, once per painting: "art:mood". */
  moods: string[];
  /** Frame the museum hangs its paintings in. */
  frame: string;
  stats: { pours: number; colorsRestored: number; tutorialSeen: boolean; hintsUsed: number; paintingsCompleted: number };
}

/** What the validator needs to know about the shipped catalogue. */
export interface CatalogInfo {
  /** artwork id → number of colour groups */
  groups: Record<string, number>;
  /** artwork id → number of zones of each group */
  zones?: Record<string, readonly number[]>;
  jarCapacity: number;
  /** artwork id → pigments in that painting's kit (jars may hold only these) */
  pigments?: Record<string, readonly number[]>;
}

const newLineage = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

export function defaultSave(): SaveData {
  return {
    version: SAVE_VERSION,
    meta: { savedAt: 0, rev: 0, lineage: newLineage() },
    restoration: {},
    lastArt: '',
    creations: [],
    daily: null,
    days: [],
    moods: [],
    frame: 'oak',
    settings: { sfx: 0.8, music: 0.4, reducedMotion: false, highContrast: false, showNumbers: true, quality: 'auto', holdToPour: true, appearance: 'light', colorHints: true, livePreview: true, guided: true, marks: false },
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
/** "g" (a whole colour group) or "g.k" (its k-th zone). */
const ZKEY = /^\d{1,2}(\.\d{1,2})?$/;
const CID = /^[A-Za-z0-9_-]{1,40}$/;
/** An ISO-like date string that parses and is not absurd (2000 .. now + 1 day); else the fallback. */
function date(v: unknown, d: string): string {
  if (typeof v !== 'string' || v.length > 40) return d;
  const t = Date.parse(v);
  return Number.isFinite(t) && t >= 946684800000 && t <= Date.now() + 864e5 ? v : d;
}
/** Printable text only (no control characters), trimmed and bounded. */
function text(v: unknown, d: string, max: number): string {
  if (typeof v !== 'string') return d;
  // eslint-disable-next-line no-control-regex
  const t = v.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, '').trim().slice(0, max);
  return t || d;
}
const MAX_WORKS = 200;
const MAX_DAYS = 1000;
/** A calendar day that is not in the future (time zones aside). */
const isDay = (v: unknown): v is string => typeof v === 'string' && /^20\d\d-\d\d-\d\d$/.test(v) && date(v, '') === v;

/** Sanitise one jar (pigment units). Returns null if empty or impossible. */
function cleanJar(a: unknown, capacity: number, kit?: readonly number[]): number[] | null {
  if (!Array.isArray(a) || a.length > PIGMENT_COUNT) return null;
  // Whole, non-negative amounts only: a fractional, negative or non-numeric entry makes the jar illegal.
  for (let i = 0; i < a.length; i++) {
    const v = a[i];
    if (v === null || v === undefined || v === 0) continue;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > capacity) return null;
    if (kit && v > 0 && !kit.includes(i)) return null; // pigment not available for this painting
  }
  const units = Array.from({ length: PIGMENT_COUNT }, (_x, i) => (typeof a[i] === 'number' ? (a[i] as number) : 0));
  const total = units.reduce((s, x) => s + x, 0);
  if (total === 0 || total > capacity) return null;
  return units;
}

function cleanTints(v: unknown, ok: (k: string) => boolean): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, c] of Object.entries(obj(v))) if (ok(k) && typeof c === 'string' && HEX.test(c)) out[k] = c.toUpperCase();
  return out;
}

/**
 * Upgrade older versions, then sanitise every field against the real catalogue.
 * Never throws.
 *  - v1–v3 (the colour-puzzle game): their levels no longer exist; settings carry over.
 *  - v4 → v5: adds meta (save lineage/revision) and new stats; progress is kept.
 *  - v5 → v6: no pass mark any more; canvas colours (tints) and the version being edited are kept.
 *  - v6 → v7: nothing to convert, a group colour ("g") covers all of its zones.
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
    guided: bool(s.guided, true),
    marks: bool(s.marks, false),
  };
  const m = obj(r.meta);
  d.meta = {
    // A timestamp from the future (clock skew or tampering) must not win every later conflict.
    savedAt: Math.min(num(m.savedAt, 0, 0, 1e14), Date.now() + 864e5),
    rev: Math.floor(num(m.rev, 0, 0, 1e12)),
    lineage: typeof m.lineage === 'string' && /^[a-z0-9]{6,40}$/.test(m.lineage) ? m.lineage : d.meta.lineage,
  };
  if (typeof r.version !== 'number' || r.version < 4) return d;
  const okZone = (id: string, nGroups: number) => (key: string) => {
    if (!ZKEY.test(key)) return false;
    const [g, k] = key.split('.');
    const zones = catalog?.zones?.[id]?.[+g];
    return +g < nGroups && (k === undefined || zones === undefined || +k < zones);
  };
  const cap = catalog?.jarCapacity ?? 16;
  let works = 0;
  for (const [id, v] of Object.entries(obj(r.restoration))) {
    if (!ID.test(id) || Object.prototype.hasOwnProperty.call(d.restoration, id)) continue;
    if (++works > MAX_WORKS) break;
    const nGroups = catalog ? catalog.groups[id] : 64;
    if (nGroups === undefined) continue; // painting no longer in the catalogue
    const okGroup = (k: string) => GKEY.test(k) && +k < nGroups;
    const kit = catalog?.pigments?.[id];
    const o = obj(v);
    const p: ArtProgress = { groups: {}, jars: {}, current: 0, started: date(o.started, new Date(0).toISOString()) };
    const cur = Math.floor(num(o.current, 0, 0, 63));
    p.current = cur < nGroups ? cur : 0;
    // Any similarity counts as painted: the original is a reference, not a requirement.
    for (const [k, a] of Object.entries(obj(o.groups))) if (okGroup(k) && typeof a === 'number' && Number.isFinite(a) && a >= 0 && a <= 100 + 1e-9) p.groups[k] = Math.min(100, a);
    for (const [k, a] of Object.entries(obj(o.jars))) {
      if (!okGroup(k)) continue;
      const j = cleanJar(a, cap, kit);
      if (j) p.jars[k] = j;
    }
    const res = cleanJar(o.reserve, cap, kit);
    if (res) p.reserve = res;
    if (o.tints && typeof o.tints === 'object') p.tints = cleanTints(o.tints, okZone(id, nGroups));
    if (typeof o.version === 'string' && CID.test(o.version)) p.version = o.version;
    // "completed" only stands when every colour is really restored; a full painting without the date gets one.
    const full = catalog ? Object.keys(p.groups).length === nGroups : true;
    if (full && typeof o.completed === 'string') p.completed = date(o.completed, new Date(0).toISOString());
    else if (catalog && full) p.completed = new Date(0).toISOString();
    d.restoration[id] = p;
  }
  const last = str(r.lastArt, '');
  d.lastArt = ID.test(last) && (!catalog || catalog.groups[last] !== undefined) ? last : '';
  if (Array.isArray(r.creations)) {
    const seen = new Set<string>();
    for (const c of r.creations.slice(-MAX_CREATIONS)) {
      const o = obj(c);
      const art = str(o.art, '');
      if (!ID.test(art) || (catalog && catalog.groups[art] === undefined)) continue;
      const tints = cleanTints(o.tints, okZone(art, catalog ? catalog.groups[art] : 64));
      let cid = typeof o.id === 'string' && CID.test(o.id) ? o.id : `c-${d.creations.length}`;
      while (seen.has(cid)) cid = `${cid.slice(0, 34)}-${d.creations.length}`;
      seen.add(cid);
      d.creations.push({ id: cid, art, name: text(o.name, 'Untitled', 40), tints, date: date(o.date, new Date(0).toISOString()) });
    }
  }
  const known = (id: unknown): id is string => typeof id === 'string' && ID.test(id) && (!catalog || catalog.groups[id] !== undefined);
  const dl = obj(r.daily);
  if (isDay(dl.day) && known(dl.art) && known(dl.next)) d.daily = { day: dl.day, art: dl.art, next: dl.next };
  if (Array.isArray(r.days)) d.days = [...new Set(r.days.filter(isDay))].sort().slice(-MAX_DAYS);
  if (Array.isArray(r.moods)) {
    d.moods = [...new Set(r.moods.filter((m): m is string => {
      const [art, mood, more] = typeof m === 'string' ? m.split(':') : [];
      return more === undefined && known(art) && !!moodById(mood);
    }))];
  }
  if (typeof r.frame === 'string' && frameById(r.frame)) d.frame = r.frame;
  const st = obj(r.stats);
  d.stats = {
    pours: Math.floor(num(st.pours, 0, 0, 1e9)),
    colorsRestored: Math.floor(num(st.colorsRestored, 0, 0, 1e7)),
    tutorialSeen: bool(st.tutorialSeen, false),
    hintsUsed: Math.floor(num(st.hintsUsed, 0, 0, 1e7)),
    paintingsCompleted: Math.floor(num(st.paintingsCompleted, 0, 0, 1e5)),
  };
  // Counters can never be below what the progress itself proves.
  const restoredNow = Object.values(d.restoration).reduce((n, p) => n + Object.keys(p.groups).length, 0);
  const completedNow = Object.values(d.restoration).filter((p) => p.completed).length;
  d.stats.colorsRestored = Math.max(d.stats.colorsRestored, restoredNow);
  d.stats.paintingsCompleted = Math.max(d.stats.paintingsCompleted, completedNow);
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
    this.keepOld(lraw, lp?.data);
    const local = lp ? sanitize(lp.data, this.catalog) : null;
    const cloud = cp ? sanitize(cp.data, this.catalog) : null;
    const pick = chooseSave(this.cloudActive ? cloud : null, local);
    this.source = pick.source;
    const data = pick.data ?? defaultSave();
    data.version = SAVE_VERSION;
    if (this.cloudActive && pick.source === 'local') {
      // Local progress not yet in the Data Module (first run on the platform, or
      // the tab closed before the platform stored the last write): push it now.
      this.data = data;
      this.write();
    } else if (this.cloudActive && pick.source === 'cloud') {
      // The platform save wins. A local save from another lineage is kept aside,
      // never merged over the newer cloud progress; the local copy then mirrors the cloud.
      try {
        if (local && lraw && local.meta.lineage !== data.meta.lineage) this.storage?.setItem(SAVE_KEY + '.before-cloud', lraw.slice(0, 1_000_000));
        this.storage?.setItem(SAVE_KEY, JSON.stringify(data));
      } catch {
        /* storage full or disabled */
      }
    }
    return data;
  }

  /** The text of a save from an earlier version of the game is kept aside once, before it is rewritten. */
  private keepOld(raw: string | null, parsed: unknown): void {
    const v = obj(parsed).version;
    if (!raw || typeof v !== 'number' || v >= SAVE_VERSION || v < 4) return;
    try {
      const key = `${SAVE_KEY}.v${v}`;
      if (this.storage && !this.storage.getItem(key)) this.storage.setItem(key, raw.slice(0, 1_000_000));
    } catch {
      /* storage full or disabled */
    }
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
