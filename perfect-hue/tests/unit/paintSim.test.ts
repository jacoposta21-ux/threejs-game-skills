import { describe, expect, it } from 'vitest';
import { FastKM } from '../../src/paint/FastKM';
import { PaintSim } from '../../src/paint/PaintSim';
import { mixPigments } from '../../src/colors/PigmentMixer';

const PIGS = [0, 1, 2, 3, 4, 5];
const ellipse = (u: number, v: number) => (u - 0.5) ** 2 / 0.25 + (v - 0.5) ** 2 / 0.25 < 1;

describe('FastKM', () => {
  it('matches the gameplay mixer exactly', () => {
    const km = new FastKM(PIGS);
    const out = new Uint8Array(4);
    for (let t = 0; t < 200; t++) {
      const a = PIGS.map(() => (Math.random() < 0.5 ? 0 : Math.random() * 3));
      if (a.every((x) => x === 0)) continue;
      km.mixTo(a, 0, out, 0);
      const ref = mixPigments(km.full(a)).rgb.map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255));
      expect([out[0], out[1], out[2]]).toEqual(ref);
    }
  });
});

describe('PaintSim', () => {
  it('a squeeze lays exactly the units requested, on the palette only', () => {
    const s = new PaintSim(96, 64, PIGS, ellipse);
    s.deposit(2, 48, 32, 1.5, 4);
    s.deposit(4, 48, 2, 1, 4); // on the rim: only the palette part receives it
    const t = s.totals();
    expect(t[2]).toBeCloseTo(1.5, 5);
    expect(t[4]).toBeCloseTo(1, 5);
    for (let i = 0; i < 96 * 64; i++) if (!s.mask[i]) expect(s.total[i]).toBe(0);
  });

  it('the knife conserves every pigment while it smears and mixes', () => {
    const s = new PaintSim(96, 64, PIGS, ellipse);
    s.deposit(2, 40, 32, 2, 4);
    s.deposit(4, 56, 32, 1, 4);
    const before = s.totals();
    s.bladeDown(30, 32);
    // Stir in circles over both dollops, as a painter does.
    for (let k = 0; k < 160; k++) s.bladeMove(48 + Math.cos(k / 10) * 10, 32 + Math.sin(k / 10) * 8);
    expect(s.carried).toBeGreaterThan(0);
    s.bladeUp();
    const after = s.totals();
    before.forEach((v, p) => expect(after[p]).toBeCloseTo(v, 4));
    // Yellow and blue now share cells: somewhere the knife made green.
    let shared = 0;
    for (let i = 0; i < 96 * 64; i++) {
      const t = s.total[i];
      if (t > 0.002 && s.amt[i * 6 + 2] > 0.15 * t && s.amt[i * 6 + 4] > 0.15 * t) shared++;
    }
    expect(shared).toBeGreaterThan(100);
  });

  it('the brush lifts the composition that is there', () => {
    const s = new PaintSim(96, 64, PIGS, ellipse);
    s.deposit(0, 48, 32, 2, 5);
    s.deposit(4, 48, 32, 1, 5);
    const got = s.pickup(48, 32, 4, 0.3)!;
    expect(got).not.toBeNull();
    expect(got[0] / got[4]).toBeCloseTo(2, 1);
    const t = s.totals();
    expect(t[0] + got[0]).toBeCloseTo(2, 5);
  });

  it('flush produces the KM colour and a coverage alpha', () => {
    const s = new PaintSim(64, 64, PIGS, ellipse);
    s.deposit(3, 32, 32, 2, 4);
    expect(s.flush()).toBe(true);
    const i = (32 * 64 + 32) * 4;
    const ref = mixPigments(s.km.full([0, 0, 0, 1, 0, 0])).rgb.map((c) => Math.round(c * 255));
    expect([s.color[i], s.color[i + 1], s.color[i + 2]]).toEqual(ref);
    expect(s.color[i + 3]).toBe(255);
    expect(s.flush()).toBe(false);
  });
});

describe('the hand on the knife', () => {
  const stroke = (haste: number) => {
    const s = new PaintSim(96, 64, [0, 1, 2, 3, 4], () => true);
    s.deposit(2, 30, 26, 2, 5);
    s.deposit(4, 30, 38, 2, 5);
    s.bladeDown(24, 32);
    for (let x = 24; x <= 74; x += 2) s.bladeMove(x, 32, haste);
    s.bladeUp();
    return s;
  };
  it('a quick sweep keeps the colours in longer veins than a slow one, and neither loses paint', () => {
    const slow = stroke(0), fast = stroke(1);
    // How different the two sides of the smear still are, half way along.
    const apart = (s: PaintSim) => {
      const share = (y: number) => { const m = s.sample(56, y, 4)!; return m[2] / (m[2] + m[4]); };
      return Math.abs(share(25) - share(39));
    };
    expect(apart(fast)).toBeGreaterThan(apart(slow) * 1.05);
    for (const s of [slow, fast]) expect(s.totals().reduce((a, b) => a + b, 0)).toBeCloseTo(4, 3);
  });
  it('a dollop is not a perfect disc', () => {
    const s = new PaintSim(96, 64, [0, 1], () => true);
    s.deposit(0, 48, 32, 2.4, 9);
    const reach = Array.from({ length: 24 }, (_, k) => {
      const a = (k / 24) * Math.PI * 2;
      let r = 0;
      while (r < 24 && s.amountAt(48 + Math.cos(a) * r, 32 + Math.sin(a) * r) > 0.002) r += 0.25;
      return r;
    });
    expect(Math.max(...reach) / Math.min(...reach)).toBeGreaterThan(1.12);
  });
});

describe('undo on the palette', () => {
  it('restores a snapshot exactly and knows when the palette is empty', () => {
    const s = new PaintSim(96, 64, [0, 1, 2, 3, 4], () => true);
    expect(s.empty).toBe(true);
    s.deposit(1, 40, 30, 1.5, 4);
    const before = s.totals();
    const snap = s.snapshot();
    s.bladeDown(36, 30);
    s.bladeMove(60, 30);
    s.bladeUp();
    s.deposit(2, 60, 30, 1, 4);
    s.restore(snap);
    expect(s.totals()).toEqual(before);
    expect(s.empty).toBe(false);
    s.clear();
    expect(s.empty).toBe(true);
  });
});
