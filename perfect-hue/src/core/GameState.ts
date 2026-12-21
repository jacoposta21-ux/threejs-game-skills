import { UNIT, type Composition, compTotal, portion, addInto, subInto, emptyComp } from './Liquid';
import type { LevelDef, TubeRole, Move } from '../levels/LevelTypes';
import { mixCached } from '../colors/PigmentMixer';
import { accuracy, starsFor } from '../colors/ColorAccuracy';
import { rgbToLab, hexToRgb, type Lab } from '../colors/ColorMath';

export interface Tube {
  role: TubeRole;
  capacity: number;
  comp: Composition;
  target?: number;
  extra?: boolean;
  mystery?: boolean;
}

export interface TargetStatus {
  index: number;
  tube: number;
  volume: number; // current units in the target tube
  required: number;
  accuracy: number; // 0..100 of the current mixture vs target (0 when empty)
  full: boolean;
  matched: boolean;
  stars: number;
}

export interface PourRecord {
  from: number;
  to: number;
  moved: Composition;
}

export type PourError = 'same' | 'empty' | 'full' | 'invalid';

/** Pure, render-independent puzzle state. All mutation goes through `pour`/`undoPour`. */
export class GameState {
  tubes: Tube[];
  readonly targetLabs: Lab[];

  constructor(public readonly level: LevelDef) {
    this.tubes = level.tubes.map((t) => ({ role: t.role, capacity: t.capacity, comp: t.contents.slice(), target: t.target, mystery: t.mystery }));
    // Target colour is derived from the exact target composition (not the rounded hex).
    this.targetLabs = level.targets.map((t) => (compTotal(t.composition) > 0 ? mixCached(t.composition).lab : rgbToLab(hexToRgb(t.hex))));
  }

  clone(): GameState {
    const g = Object.create(GameState.prototype) as GameState;
    (g as { level: LevelDef }).level = this.level;
    (g as { targetLabs: Lab[] }).targetLabs = this.targetLabs;
    g.tubes = this.tubes.map((t) => ({ ...t, comp: t.comp.slice() }));
    return g;
  }

  units(i: number): number {
    return Math.round(compTotal(this.tubes[i].comp) / UNIT);
  }

  canPour(from: number, to: number): PourError | null {
    if (from === to) return 'same';
    const a = this.tubes[from], b = this.tubes[to];
    if (!a || !b) return 'invalid';
    if (compTotal(a.comp) < UNIT) return 'empty';
    if (compTotal(b.comp) + UNIT > b.capacity * UNIT) return 'full';
    return null;
  }

  /** Transfers exactly one unit of homogeneous mixture. Returns an undo record. */
  pour(from: number, to: number): PourRecord {
    const err = this.canPour(from, to);
    if (err) throw new Error(`Illegal pour ${from}->${to}: ${err}`);
    const moved = portion(this.tubes[from].comp, UNIT);
    subInto(this.tubes[from].comp, moved);
    addInto(this.tubes[to].comp, moved);
    return { from, to, moved };
  }

  /** Exact inverse of `pour` (restores the identical integer compositions). */
  undoPour(r: PourRecord): void {
    subInto(this.tubes[r.to].comp, r.moved);
    addInto(this.tubes[r.from].comp, r.moved);
  }

  addExtraTube(capacity = 12): number {
    this.tubes.push({ role: 'mix', capacity, comp: emptyComp(), extra: true });
    return this.tubes.length - 1;
  }

  legalMoves(): Move[] {
    const out: Move[] = [];
    for (let a = 0; a < this.tubes.length; a++) {
      if (compTotal(this.tubes[a].comp) < UNIT) continue;
      for (let b = 0; b < this.tubes.length; b++) if (a !== b && !this.canPour(a, b)) out.push({ from: a, to: b });
    }
    return out;
  }

  targetStatus(): TargetStatus[] {
    const out: TargetStatus[] = [];
    this.tubes.forEach((t, i) => {
      if (t.role !== 'target' || t.target === undefined) return;
      const total = compTotal(t.comp);
      const vol = Math.round(total / UNIT);
      const acc = total > 0 ? accuracy(mixCached(t.comp).lab, this.targetLabs[t.target]) : 0;
      const full = vol >= this.level.targets[t.target].volume;
      const matched = full && acc >= this.level.minAccuracy - 1e-9;
      out.push({ index: t.target, tube: i, volume: vol, required: this.level.targets[t.target].volume, accuracy: acc, full, matched, stars: matched ? Math.max(1, starsFor(acc)) : 0 });
    });
    return out.sort((a, b) => a.index - b.index);
  }

  isComplete(): boolean {
    const s = this.targetStatus();
    return s.length > 0 && s.every((t) => t.matched);
  }

  /** Overall level result: the weakest target decides the stars. */
  result(): { accuracy: number; stars: number } {
    const s = this.targetStatus();
    const acc = Math.min(...s.map((t) => t.accuracy));
    return { accuracy: acc, stars: s.every((t) => t.matched) ? Math.min(...s.map((t) => t.stars)) : 0 };
  }

  totalMicro(): number {
    let t = 0;
    for (const tube of this.tubes) t += compTotal(tube.comp);
    return t;
  }

  pigmentTotals(): number[] {
    const out = emptyComp();
    for (const tube of this.tubes) addInto(out, tube.comp);
    return out;
  }

  serialize(): number[][] {
    return this.tubes.map((t) => t.comp.slice());
  }
}
