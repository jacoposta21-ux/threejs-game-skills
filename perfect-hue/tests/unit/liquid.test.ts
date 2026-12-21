import { describe, it, expect } from 'vitest';
import { UNIT, compFromUnits, compTotal, portion, emptyComp } from '../../src/core/Liquid';
import { GameState } from '../../src/core/GameState';
import type { LevelDef } from '../../src/levels/LevelTypes';

/** Small deterministic PRNG for reproducible random pours. */
class Rng {
  constructor(private s: number) {}
  next(): number {
    this.s = (this.s * 1664525 + 1013904223) >>> 0;
    return this.s / 4294967296;
  }
  pick<T>(a: T[]): T {
    return a[Math.floor(this.next() * a.length)];
  }
}

function sandbox(): LevelDef {
  return {
    id: 't', seed: 1, index: 0, tier: 1, title: 't', minAccuracy: 95, solution: [], difficulty: 0, pigments: [0, 1, 2],
    tubes: [
      { role: 'source', capacity: 12, contents: compFromUnits([0, 3, 0, 0, 0]) },
      { role: 'source', capacity: 12, contents: compFromUnits([1, 0, 0, 0, 0]) },
      { role: 'source', capacity: 12, contents: compFromUnits([0, 0, 2, 0, 0]) },
      { role: 'mix', capacity: 12, contents: emptyComp() },
      { role: 'mix', capacity: 5, contents: emptyComp() },
      { role: 'target', capacity: 4, contents: emptyComp(), target: 0 },
    ],
    targets: [{ composition: compFromUnits([1, 3, 0, 0, 0]), hex: '#FF8000', volume: 4, name: 'x' }],
  };
}

describe('liquid transfers', () => {
  it('portion conserves exactly and keeps proportions', () => {
    const c = compFromUnits([1, 3, 0, 0, 0]);
    const p = portion(c, UNIT * 2);
    expect(compTotal(p)).toBe(UNIT * 2);
    expect(p[0]).toBe(UNIT / 2);
    expect(p[1]).toBe(UNIT * 1.5);
  });

  it('pours exactly one unit and transfers each pigment proportionally', () => {
    const g = new GameState(sandbox());
    g.pour(0, 3); g.pour(0, 3); g.pour(0, 3); g.pour(1, 3); // 3Y + 1R in mix
    g.pour(3, 4); g.pour(3, 4); // half of it
    expect(g.tubes[4].comp[1]).toBe(UNIT * 1.5);
    expect(g.tubes[4].comp[0]).toBe(UNIT * 0.5);
    expect(g.units(4)).toBe(2);
  });

  it('conserves volume and every pigment over thousands of random pours', () => {
    const g = new GameState(sandbox());
    const before = g.pigmentTotals();
    const rng = new Rng(42);
    for (let i = 0; i < 5000; i++) {
      const moves = g.legalMoves();
      const m = rng.pick(moves);
      g.pour(m.from, m.to);
      for (const t of g.tubes) for (const v of t.comp) { expect(Number.isInteger(v)).toBe(true); expect(v).toBeGreaterThanOrEqual(0); }
    }
    expect(g.pigmentTotals()).toEqual(before);
    for (let i = 0; i < g.tubes.length; i++) expect(compTotal(g.tubes[i].comp) % UNIT).toBe(0);
  });

  it('prevents illegal pours (empty, full, same)', () => {
    const g = new GameState(sandbox());
    expect(g.canPour(3, 0)).toBe('empty');
    expect(g.canPour(0, 0)).toBe('same');
    for (let i = 0; i < 2; i++) g.pour(2, 4);
    g.pour(0, 4); g.pour(0, 4); g.pour(0, 4);
    expect(g.canPour(1, 4)).toBe('full');
    expect(() => g.pour(1, 4)).toThrow();
  });

  it('undo restores the exact previous state, repeatedly', () => {
    const g = new GameState(sandbox());
    const records: ReturnType<GameState['pour']>[] = [];
    const rng = new Rng(7);
    const snapshots: string[] = [JSON.stringify(g.serialize())];
    for (let i = 0; i < 300; i++) {
      const m = rng.pick(g.legalMoves());
      records.push(g.pour(m.from, m.to));
      snapshots.push(JSON.stringify(g.serialize()));
    }
    for (let i = 300; i > 0; i--) {
      expect(JSON.stringify(g.serialize())).toBe(snapshots[i]);
      g.undoPour(records.pop()!);
    }
    expect(JSON.stringify(g.serialize())).toBe(snapshots[0]);
  });

  it('target needs both volume and accuracy (a tiny correct drop does not win)', () => {
    const g = new GameState(sandbox());
    g.pour(0, 3); g.pour(0, 3); g.pour(0, 3); g.pour(1, 3);
    g.pour(3, 5);
    const s = g.targetStatus()[0];
    expect(s.accuracy).toBeGreaterThan(99.9);
    expect(s.full).toBe(false);
    expect(g.isComplete()).toBe(false);
    g.pour(3, 5); g.pour(3, 5); g.pour(3, 5);
    expect(g.isComplete()).toBe(true);
    expect(g.result().stars).toBe(3);
  });

  it('wrong proportions fail even when full', () => {
    const g = new GameState(sandbox());
    g.pour(0, 5); g.pour(0, 5); g.pour(1, 5); g.pour(2, 5);
    expect(g.targetStatus()[0].full).toBe(true);
    expect(g.isComplete()).toBe(false);
  });

  it('cannot create liquid via rounding (repeated tiny splits across 7-unit tubes)', () => {
    const lvl = sandbox();
    lvl.tubes[3].contents = compFromUnits([1, 1, 1, 1, 3]);
    lvl.tubes[3].capacity = 12;
    const g = new GameState(lvl);
    const totals = g.pigmentTotals();
    for (let i = 0; i < 2000; i++) {
      if (!g.canPour(3, 4)) g.pour(3, 4);
      if (!g.canPour(4, 3)) g.pour(4, 3);
    }
    expect(g.pigmentTotals()).toEqual(totals);
  });
});
