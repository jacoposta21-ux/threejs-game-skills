/**
 * Versioned, validated persistence. Every field is sanitised on load so corrupt
 * or partial saves degrade to defaults instead of crashing; unknown future fields
 * are ignored. Writes are debounced and mirrored to the CrazyGames data module
 * when available (cloud progress), with localStorage as the always-on fallback.
 */
import type { CrazyGamesService } from './CrazyGamesService';
import type { ArtProgress } from '../art/Progression';
import { PIGMENT_COUNT } from '../colors/Pigments';

export const SAVE_KEY = 'perfect-hue.save';
/** v4: Art Restoration. Earlier versions belonged to the colour-puzzle game. */
export const SAVE_VERSION = 4;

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

export interface SaveData {
  version: number;
  restoration: Record<string, ArtProgress>;
  lastArt: string;
  creations: Creation[];
  settings: Settings;
  stats: { pours: number; colorsRestored: number; tutorialSeen: boolean };
}

export function defaultSave(): SaveData {
  return {
    version: SAVE_VERSION,
    restoration: {},
    lastArt: '',
    creations: [],
    settings: { sfx: 0.8, music: 0.4, reducedMotion: false, highContrast: false, showNumbers: true, quality: 'auto', holdToPour: true, appearance: 'light', colorHints: true, livePreview: true },
    stats: { pours: 0, colorsRestored: 0, tutorialSeen: false },
  };
}

const num = (v: unknown, d: number, min = -Infinity, max = Infinity) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d);
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
const str = (v: unknown, d: string) => (typeof v === 'string' && v.length < 200 ? v : d);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const ID = /^[a-z0-9-]{1,48}$/;
const HEX = /^#[0-9A-F]{6}$/i;

/**
 * Upgrade older versions, then sanitise every field. Never throws.
 * v1–v3 (the colour-puzzle game): their levels, modes and collection no longer
 * exist, so only audio/accessibility/graphics settings carry over.
 */
export function sanitize(raw: unknown): SaveData {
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
  if (typeof r.version !== 'number' || r.version < 4) return d;
  for (const [id, v] of Object.entries(obj(r.restoration))) {
    if (!ID.test(id)) continue;
    const o = obj(v);
    const p: ArtProgress = { groups: {}, jars: {}, current: Math.floor(num(o.current, 0, 0, 63)), started: str(o.started, new Date(0).toISOString()).slice(0, 40) };
    for (const [k, a] of Object.entries(obj(o.groups))) if (/^\d{1,2}$/.test(k)) p.groups[k] = num(a, 0, 0, 100);
    for (const [k, a] of Object.entries(obj(o.jars))) {
      if (!/^\d{1,2}$/.test(k) || !Array.isArray(a)) continue;
      const units = Array.from({ length: PIGMENT_COUNT }, (_x, i) => Math.floor(num(a[i], 0, 0, 64)));
      if (units.some((u) => u > 0)) p.jars[k] = units;
    }
    if (typeof o.completed === 'string') p.completed = o.completed.slice(0, 40);
    d.restoration[id] = p;
  }
  d.lastArt = ID.test(str(r.lastArt, '')) ? (r.lastArt as string) : '';
  if (Array.isArray(r.creations)) {
    for (const c of r.creations.slice(0, 200)) {
      const o = obj(c);
      if (!ID.test(str(o.art, ''))) continue;
      const tints: Record<string, string> = {};
      for (const [k, v] of Object.entries(obj(o.tints))) if (/^\d{1,2}$/.test(k) && typeof v === 'string' && HEX.test(v)) tints[k] = v.toUpperCase();
      d.creations.push({ id: str(o.id, `c-${d.creations.length}`).slice(0, 40), art: o.art as string, name: str(o.name, 'Untitled').slice(0, 40), tints, date: str(o.date, new Date(0).toISOString()).slice(0, 40) });
    }
  }
  const st = obj(r.stats);
  d.stats = { pours: Math.floor(num(st.pours, 0, 0, 1e9)), colorsRestored: Math.floor(num(st.colorsRestored, 0, 0, 1e7)), tutorialSeen: bool(st.tutorialSeen, false) };
  return d;
}

/** Amount of restoration progress in a raw save (to choose between cloud and local copies). */
function progressScore(raw: unknown): number {
  const r = obj(raw);
  let n = 0;
  for (const v of Object.values(obj(r.restoration))) n += Object.keys(obj(obj(v).groups)).length;
  return n;
}

export class SaveManager {
  data: SaveData;
  private timer: number | null = null;
  corrupted = false;

  constructor(private cg: CrazyGamesService | null = null, private storage: Storage | null = typeof localStorage !== 'undefined' ? localStorage : null) {
    this.data = this.load();
  }

  private readRaw(): string | null {
    const cloud = this.cg?.dataGet(SAVE_KEY) ?? null;
    let local: string | null = null;
    try {
      local = this.storage?.getItem(SAVE_KEY) ?? null;
    } catch {
      local = null;
    }
    // Prefer whichever has more campaign progress (handles first-time cloud migration).
    if (cloud && local) {
      try {
        const a = JSON.parse(cloud), b = JSON.parse(local);
        return progressScore(a) >= progressScore(b) ? cloud : local;
      } catch {
        return cloud ?? local;
      }
    }
    return cloud ?? local;
  }

  load(): SaveData {
    const raw = this.readRaw();
    if (!raw) return defaultSave();
    try {
      return sanitize(JSON.parse(raw));
    } catch {
      this.corrupted = true;
      // Keep the unreadable blob for support/debugging, then start fresh.
      try {
        this.storage?.setItem(SAVE_KEY + '.corrupt', raw.slice(0, 100000));
      } catch {
        /* ignore */
      }
      return defaultSave();
    }
  }

  /** Re-read after the SDK becomes available (cloud save may be newer). */
  reloadFromCloud(): void {
    this.data = this.load();
  }

  save(immediate = false): void {
    if (this.timer !== null) clearTimeout(this.timer);
    const write = () => {
      this.timer = null;
      const json = JSON.stringify(this.data);
      try {
        this.storage?.setItem(SAVE_KEY, json);
      } catch {
        /* storage full or disabled: keep playing */
      }
      if (json.length < 1_000_000) this.cg?.dataSet(SAVE_KEY, json);
    };
    if (immediate) write();
    else this.timer = window.setTimeout(write, 400);
  }

  reset(): void {
    this.data = defaultSave();
    this.save(true);
  }
}
