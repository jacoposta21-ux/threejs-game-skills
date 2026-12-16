import { Platform } from '../platform/Platform';

const KEY = 'shell-switch-2-save';

export interface LevelRecord {
  done: boolean;
  /** [complete, no full alarm, secret star] — each is kept once earned. */
  stars: [boolean, boolean, boolean];
  best: number;
  solutions: string[];
  postcards: string[];
  costume: boolean;
  bits: number;
  plays: number;
  /** Postcards in the level (known after the first play). */
  pcTotal?: number;
}

interface SaveShape {
  version: 2;
  levels: Record<string, LevelRecord>;
  coins: number;
  costumes: string[];
  costume: string;
  discovered: string[];
  achievements: string[];
  stats: Record<string, number>;
  chaosBest: Record<string, number>;
  daily: { date: string; done: boolean; streak: number };
  seen: string[];
  playTime: number;
}

/** Everything that survives between levels and sessions. */
export class Save {
  levels: Record<string, LevelRecord> = {};
  coins = 0;
  costumes = new Set<string>(['classic']);
  costume = 'classic';
  discovered = new Set<string>(['alien']);
  achievements = new Set<string>();
  stats: Record<string, number> = {};
  chaosBest: Record<string, number> = {};
  daily = { date: '', done: false, streak: 0 };
  seen = new Set<string>();
  playTime = 0;
  private dirty = false;
  private timer = 0;

  level(id: string): LevelRecord {
    let r = this.levels[id];
    if (!r) {
      r = { done: false, stars: [false, false, false], best: 0, solutions: [], postcards: [], costume: false, bits: 0, plays: 0 };
      this.levels[id] = r;
    }
    return r;
  }

  starCount(id?: string): number {
    if (id) return this.level(id).stars.filter(Boolean).length;
    let n = 0;
    for (const r of Object.values(this.levels)) n += r.stars.filter(Boolean).length;
    return n;
  }

  bump(stat: string, by = 1): number {
    this.stats[stat] = (this.stats[stat] ?? 0) + by;
    this.touch();
    return this.stats[stat];
  }

  stat(name: string): number {
    return this.stats[name] ?? 0;
  }

  touch(): void {
    this.dirty = true;
  }

  /** Throttled save: call every frame, writes at most every few seconds. */
  tick(dt: number): void {
    this.timer += dt;
    if (this.dirty && this.timer > 4) this.write();
  }

  write(): void {
    const d: SaveShape = {
      version: 2,
      levels: this.levels,
      coins: this.coins,
      costumes: [...this.costumes],
      costume: this.costume,
      discovered: [...this.discovered],
      achievements: [...this.achievements],
      stats: this.stats,
      chaosBest: this.chaosBest,
      daily: this.daily,
      seen: [...this.seen],
      playTime: Math.round(this.playTime),
    };
    Platform.write(KEY, JSON.stringify(d));
    this.dirty = false;
    this.timer = 0;
  }

  get hasProgress(): boolean {
    return Object.values(this.levels).some((r) => r.plays > 0);
  }

  static load(): Save {
    const s = new Save();
    const raw = Platform.read(KEY);
    if (!raw) return s;
    try {
      const d = JSON.parse(raw) as SaveShape;
      if (d.version !== 2) return s;
      s.levels = d.levels ?? {};
      for (const r of Object.values(s.levels)) {
        r.solutions ??= [];
        r.postcards ??= [];
        r.stars ??= [false, false, false];
      }
      s.coins = d.coins ?? 0;
      s.costumes = new Set(d.costumes ?? ['classic']);
      s.costumes.add('classic');
      s.costume = d.costume ?? 'classic';
      s.discovered = new Set(d.discovered ?? ['alien']);
      s.achievements = new Set(d.achievements ?? []);
      s.stats = d.stats ?? {};
      s.chaosBest = d.chaosBest ?? {};
      s.daily = d.daily ?? { date: '', done: false, streak: 0 };
      s.seen = new Set(d.seen ?? []);
      s.playTime = d.playTime ?? 0;
    } catch {
      /* corrupt save: start fresh */
    }
    return s;
  }

  static wipe(): Save {
    Platform.remove(KEY);
    return new Save();
  }
}
