import { UPGRADES, type UpgradeId } from '../game/Upgrades';
import { LANGS, type Lang } from '../i18n';

export type Quality = 'auto' | 'low' | 'medium' | 'high';

export interface Settings {
  music: number;
  sfx: number;
  ambience: number;
  quality: Quality;
  showFps: boolean;
  reducedMotion: boolean;
  colorAssist: boolean; // adds shape cues to light states
  edgePan: boolean;
  /** 'auto' follows the CrazyGames locale, then the browser language. */
  lang: Lang | 'auto';
}

export interface LevelRecord {
  stars: number;
  bestScore: number;
  bestEfficiency: number;
  bestDelivered: number;
  bestAvgWait: number;
  completed: boolean;
}

export interface SaveData {
  version: number;
  money: number;
  totalEarned: number;
  levels: Record<number, LevelRecord>;
  upgrades: Partial<Record<UpgradeId, number>>;
  settings: Settings;
  tutorialDone: boolean;
  chaosBest: number;
  emergencyBest: number;
  stats: { delivered: number; crashes: number; playSeconds: number; lightsSwitched: number };
  lastLevel: number;
  hasSession: boolean;
}

const KEY = 'red-means-stop.save.v1';
export const SAVE_VERSION = 1;

export const DEFAULT_SETTINGS: Settings = {
  music: 0.45, sfx: 0.8, ambience: 0.6, quality: 'auto', showFps: false, reducedMotion: false, colorAssist: false, edgePan: false, lang: 'auto',
};

export function defaultSave(): SaveData {
  return {
    version: SAVE_VERSION,
    money: 0,
    totalEarned: 0,
    levels: {},
    upgrades: {},
    settings: { ...DEFAULT_SETTINGS },
    tutorialDone: false,
    chaosBest: 0,
    emergencyBest: 0,
    stats: { delivered: 0, crashes: 0, playSeconds: 0, lightsSwitched: 0 },
    lastLevel: 1,
    hasSession: false,
  };
}

const num = (v: unknown, d: number, lo = -Infinity, hi = Infinity) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);

/** Validates untrusted JSON into a SaveData, keeping whatever fields are sound. */
export function sanitize(raw: unknown): SaveData {
  const d = defaultSave();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Record<string, unknown>;
  d.money = Math.floor(num(r.money, 0, 0, 1e9));
  d.totalEarned = Math.floor(num(r.totalEarned, d.money, 0, 1e10));
  d.tutorialDone = bool(r.tutorialDone, false);
  d.chaosBest = Math.floor(num(r.chaosBest, 0, 0, 1e10));
  d.emergencyBest = Math.floor(num(r.emergencyBest, 0, 0, 1e10));
  d.lastLevel = Math.floor(num(r.lastLevel, 1, 1, 10));
  d.hasSession = bool(r.hasSession, false);
  if (r.levels && typeof r.levels === 'object') {
    for (const [k, v] of Object.entries(r.levels as Record<string, unknown>)) {
      const id = Number(k);
      if (!Number.isInteger(id) || id < 1 || id > 50 || !v || typeof v !== 'object') continue;
      const lv = v as Record<string, unknown>;
      d.levels[id] = {
        stars: Math.floor(num(lv.stars, 0, 0, 3)),
        bestScore: Math.floor(num(lv.bestScore, 0, 0, 1e10)),
        bestEfficiency: num(lv.bestEfficiency, 0, 0, 100),
        bestDelivered: Math.floor(num(lv.bestDelivered, 0, 0, 1e7)),
        bestAvgWait: num(lv.bestAvgWait, 0, 0, 1e5),
        completed: bool(lv.completed, false),
      };
    }
  }
  if (r.upgrades && typeof r.upgrades === 'object') {
    for (const [k, v] of Object.entries(r.upgrades as Record<string, unknown>)) {
      const n = Math.floor(num(v, 0, 0, 5));
      if (n > 0 && UPGRADES.some((u) => u.id === k)) (d.upgrades as Record<string, number>)[k] = n;
    }
  }
  if (r.settings && typeof r.settings === 'object') {
    const s = r.settings as Record<string, unknown>;
    d.settings = {
      music: num(s.music, DEFAULT_SETTINGS.music, 0, 1),
      sfx: num(s.sfx, DEFAULT_SETTINGS.sfx, 0, 1),
      ambience: num(s.ambience, DEFAULT_SETTINGS.ambience, 0, 1),
      quality: (['auto', 'low', 'medium', 'high'] as const).includes(s.quality as Quality) ? (s.quality as Quality) : 'auto',
      showFps: bool(s.showFps, false),
      reducedMotion: bool(s.reducedMotion, false),
      colorAssist: bool(s.colorAssist, false),
      edgePan: bool(s.edgePan, false),
      lang: s.lang === 'auto' || LANGS.some((l) => l.id === s.lang) ? (s.lang as Lang | 'auto') : 'auto',
    };
  }
  if (r.stats && typeof r.stats === 'object') {
    const s = r.stats as Record<string, unknown>;
    d.stats = {
      delivered: Math.floor(num(s.delivered, 0, 0, 1e9)),
      crashes: Math.floor(num(s.crashes, 0, 0, 1e9)),
      playSeconds: num(s.playSeconds, 0, 0, 1e9),
      lightsSwitched: Math.floor(num(s.lightsSwitched, 0, 0, 1e9)),
    };
  }
  return d;
}

export interface SaveBackend {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function localBackend(): SaveBackend | null {
  try {
    const ls = window.localStorage;
    const t = '__rms_probe__';
    ls.setItem(t, '1');
    ls.removeItem(t);
    return ls;
  } catch {
    return null;
  }
}

/**
 * Persistent progress. Uses the CrazyGames data module when available (it syncs across devices for
 * logged-in players) and localStorage otherwise; falls back to memory if storage is blocked.
 * Corrupt data never crashes the game: it is sanitized field by field, and a backup is kept.
 */
export class SaveManager {
  data: SaveData;
  private backend: SaveBackend | null;
  private memory = new Map<string, string>();
  corruptRecovered = false;
  private dirty = false;
  private timer = 0;

  constructor(backend?: SaveBackend | null) {
    this.backend = backend ?? localBackend();
    this.data = this.read();
  }

  setBackend(b: SaveBackend) {
    // Prefer whichever store has more progress, then mirror into the new backend.
    const current = this.data;
    this.backend = b;
    const other = this.read();
    if (other.totalEarned > current.totalEarned || Object.keys(other.levels).length > Object.keys(current.levels).length) this.data = other;
    else this.data = current;
    this.flush();
  }

  private get(key: string): string | null {
    if (this.backend) {
      try { return this.backend.getItem(key); } catch { /* fall through */ }
    }
    return this.memory.get(key) ?? null;
  }

  private set(key: string, v: string) {
    if (this.backend) {
      try { this.backend.setItem(key, v); return; } catch { /* fall through */ }
    }
    this.memory.set(key, v);
  }

  private read(): SaveData {
    const raw = this.get(KEY);
    if (!raw) return defaultSave();
    try {
      return sanitize(JSON.parse(raw));
    } catch {
      this.corruptRecovered = true;
      this.set(KEY + '.corrupt', raw.slice(0, 100000));
      return defaultSave();
    }
  }

  /** Mark changed; writes are batched. */
  save() {
    this.dirty = true;
    if (!this.timer) this.timer = window.setTimeout(() => this.flush(), 400);
  }

  flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = 0; }
    this.dirty = false;
    this.set(KEY, JSON.stringify(this.data));
  }

  reset() {
    const settings = this.data.settings;
    this.data = defaultSave();
    this.data.settings = settings;
    this.flush();
  }

  get isDirty() { return this.dirty; }
}
