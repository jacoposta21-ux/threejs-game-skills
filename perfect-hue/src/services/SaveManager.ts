/**
 * Versioned, validated persistence. Every field is sanitised on load so corrupt
 * or partial saves degrade to defaults instead of crashing; unknown future fields
 * are ignored. Writes are debounced and mirrored to the CrazyGames data module
 * when available (cloud progress), with localStorage as the always-on fallback.
 */
import type { CrazyGamesService } from './CrazyGamesService';
import { DEFAULT_COSMETICS, LEGACY_COSMETIC_IDS } from './Cosmetics';

export const SAVE_KEY = 'perfect-hue.save';
export const SAVE_VERSION = 3;

export interface LevelRecord {
  stars: number;
  accuracy: number;
}

export interface ColorEntry {
  id: string;
  hex: string;
  name: string;
  customName?: string;
  category: string;
  recipe: number[]; // pigment fractions (0..1), length 5
  date: string; // ISO date
  lab: [number, number, number];
  favorite?: boolean;
  /** Deliberately saved from the Lab (named recipe, palette member). */
  saved?: boolean;
  source: 'campaign' | 'endless' | 'daily' | 'lab' | 'world';
}

export interface Settings {
  sfx: number;
  music: number;
  reducedMotion: boolean;
  highContrast: boolean;
  showNumbers: boolean;
  pigmentLabels: boolean;
  quality: 'auto' | 'low' | 'medium' | 'high';
  holdToPour: boolean;
  /** Interface appearance. 'auto' follows the system preference. */
  appearance: 'light' | 'dark' | 'auto';
  /** Gentle textual mixing hints (too dark, too warm…) under the comparison swatches. */
  colorHints: boolean;
}

export interface SaveData {
  version: number;
  campaign: { unlocked: number; levels: Record<string, LevelRecord> };
  cosmetics: { selected: Record<string, string> };
  collection: ColorEntry[];
  daily: { results: Record<string, LevelRecord & { moves: number }>; streak: number; lastDate: string };
  endless: { bestStreak: number; solved: number; runSeed: number; step: number; streak: number };
  settings: Settings;
  hints: number;
  stats: { pours: number; levelsCompleted: number; tutorialSeen: boolean };
  /** Color the World: regions filled per illustration, completion dates (gallery). */
  world: { progress: Record<string, number>; completed: Record<string, string> };
  /** Lab palettes: named lists of collection entry ids. */
  palettes: { name: string; ids: string[] }[];
}

export function defaultSave(): SaveData {
  return {
    version: SAVE_VERSION,
    campaign: { unlocked: 1, levels: {} },
    cosmetics: { selected: { ...DEFAULT_COSMETICS } },
    collection: [],
    daily: { results: {}, streak: 0, lastDate: '' },
    endless: { bestStreak: 0, solved: 0, runSeed: 1, step: 0, streak: 0 },
    settings: { sfx: 0.8, music: 0.45, reducedMotion: false, highContrast: false, showNumbers: true, pigmentLabels: false, quality: 'auto', holdToPour: true, appearance: 'light', colorHints: true },
    hints: 5,
    stats: { pours: 0, levelsCompleted: 0, tutorialSeen: false },
    world: { progress: {}, completed: {} },
    palettes: [],
  };
}

const num = (v: unknown, d: number, min = -Infinity, max = Infinity) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d);
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
const str = (v: unknown, d: string) => (typeof v === 'string' && v.length < 200 ? v : d);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Upgrade older versions, then sanitise every field. Never throws. */
export function sanitize(raw: unknown): SaveData {
  const d = defaultSave();
  const r = obj(raw);
  // v1 → v2: v1 stored `stars` per level as a plain number map.
  if (r.version === 1 && obj(r.campaign).stars) {
    const legacy = obj(obj(r.campaign).stars);
    const levels: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(legacy)) levels[k] = { stars: v, accuracy: 0 };
    r.campaign = { ...obj(r.campaign), levels };
  }
  const c = obj(r.campaign);
  d.campaign.unlocked = Math.floor(num(c.unlocked, 1, 1, 100000));
  for (const [k, v] of Object.entries(obj(c.levels))) {
    if (!/^\d+$/.test(k)) continue;
    const lv = obj(v);
    d.campaign.levels[k] = { stars: Math.floor(num(lv.stars, 0, 0, 3)), accuracy: num(lv.accuracy, 0, 0, 100) };
  }
  const sel = obj(obj(r.cosmetics).selected);
  for (const key of Object.keys(d.cosmetics.selected)) {
    let v = str(sel[key], d.cosmetics.selected[key]);
    // v2 → v3: the neon/space looks were retired; map them to the closest neutral studio items.
    const legacy = LEGACY_COSMETIC_IDS[key];
    if (legacy && legacy[v]) v = legacy[v];
    d.cosmetics.selected[key] = v;
  }
  if (Array.isArray(r.collection)) {
    for (const e of r.collection.slice(0, 600)) {
      const o = obj(e);
      if (typeof o.hex !== 'string' || !/^#[0-9A-F]{6}$/i.test(o.hex)) continue;
      const lab = Array.isArray(o.lab) && o.lab.length === 3 && o.lab.every((x) => typeof x === 'number') ? (o.lab as [number, number, number]) : null;
      if (!lab) continue;
      d.collection.push({
        id: str(o.id, o.hex),
        hex: o.hex.toUpperCase(),
        name: str(o.name, 'Color'),
        customName: typeof o.customName === 'string' ? o.customName.slice(0, 40) : undefined,
        category: str(o.category, 'warm'),
        recipe: Array.isArray(o.recipe) ? o.recipe.slice(0, 5).map((x) => num(x, 0, 0, 1)) : [0, 0, 0, 0, 0],
        date: str(o.date, new Date(0).toISOString()),
        lab,
        favorite: bool(o.favorite, false),
        saved: o.saved === true || undefined,
        source: (['campaign', 'endless', 'daily', 'lab', 'world'].includes(o.source as string) ? o.source : 'campaign') as ColorEntry['source'],
      });
    }
  }
  const dl = obj(r.daily);
  for (const [k, v] of Object.entries(obj(dl.results))) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) continue;
    const o = obj(v);
    d.daily.results[k] = { stars: Math.floor(num(o.stars, 0, 0, 3)), accuracy: num(o.accuracy, 0, 0, 100), moves: Math.floor(num(o.moves, 0, 0, 1e6)) };
  }
  d.daily.streak = Math.floor(num(dl.streak, 0, 0, 1e5));
  d.daily.lastDate = str(dl.lastDate, '');
  const en = obj(r.endless);
  d.endless = {
    bestStreak: Math.floor(num(en.bestStreak, 0, 0, 1e6)),
    solved: Math.floor(num(en.solved, 0, 0, 1e7)),
    runSeed: Math.floor(num(en.runSeed, 1, 1, 2 ** 31)),
    step: Math.floor(num(en.step, 0, 0, 1e6)),
    streak: Math.floor(num(en.streak, 0, 0, 1e6)),
  };
  const s = obj(r.settings);
  const q = s.quality;
  d.settings = {
    sfx: num(s.sfx, d.settings.sfx, 0, 1),
    music: num(s.music, d.settings.music, 0, 1),
    reducedMotion: bool(s.reducedMotion, d.settings.reducedMotion),
    highContrast: bool(s.highContrast, false),
    showNumbers: bool(s.showNumbers, true),
    pigmentLabels: bool(s.pigmentLabels, false),
    quality: q === 'low' || q === 'medium' || q === 'high' || q === 'auto' ? q : 'auto',
    holdToPour: bool(s.holdToPour, true),
    appearance: s.appearance === 'dark' || s.appearance === 'auto' ? s.appearance : 'light',
    colorHints: bool(s.colorHints, true),
  };
  d.hints = Math.floor(num(r.hints, d.hints, 0, 99));
  const st = obj(r.stats);
  d.stats = { pours: Math.floor(num(st.pours, 0, 0, 1e9)), levelsCompleted: Math.floor(num(st.levelsCompleted, 0, 0, 1e7)), tutorialSeen: bool(st.tutorialSeen, false) };
  const w = obj(r.world);
  for (const [k, v] of Object.entries(obj(w.progress))) if (/^[a-z0-9-]{1,40}$/.test(k)) d.world.progress[k] = Math.floor(num(v, 0, 0, 64));
  for (const [k, v] of Object.entries(obj(w.completed))) if (/^[a-z0-9-]{1,40}$/.test(k) && typeof v === 'string') d.world.completed[k] = v.slice(0, 40);
  if (Array.isArray(r.palettes)) {
    for (const p of r.palettes.slice(0, 50)) {
      const o = obj(p);
      if (!Array.isArray(o.ids)) continue;
      d.palettes.push({ name: str(o.name, 'Palette').slice(0, 40), ids: o.ids.filter((x): x is string => typeof x === 'string').slice(0, 24) });
    }
  }
  return d;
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
        return (obj(a.campaign).unlocked as number ?? 0) >= (obj(b.campaign).unlocked as number ?? 0) ? cloud : local;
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

  get totalStars(): number {
    return Object.values(this.data.campaign.levels).reduce((a, l) => a + l.stars, 0);
  }
}
