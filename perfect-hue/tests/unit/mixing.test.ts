import { describe, it, expect } from 'vitest';
import { mixPigments } from '../../src/colors/PigmentMixer';
import { labToLch, deltaE2000 } from '../../src/colors/ColorMath';
import { P } from '../../src/colors/Pigments';
import { accuracyFromDeltaE, starsFor } from '../../src/colors/ColorAccuracy';

const mix = (u: number[]) => mixPigments(u);
const hue = (u: number[]) => labToLch(mix(u).lab)[2];
const L = (u: number[]) => mix(u).lab[0];
const C = (u: number[]) => labToLch(mix(u).lab)[1];
const v = (r = 0, y = 0, b = 0, w = 0, k = 0) => [r, y, b, w, k];

describe('pigment mixing (Kubelka–Munk)', () => {
  it('red + yellow → orange', () => {
    const h = hue(v(1, 1));
    expect(h).toBeGreaterThan(35);
    expect(h).toBeLessThan(70);
    expect(C(v(1, 1))).toBeGreaterThan(50);
  });
  it('yellow + blue → green', () => {
    const h = hue(v(0, 1, 1));
    expect(h).toBeGreaterThan(120);
    expect(h).toBeLessThan(180);
  });
  it('red + blue → purple', () => {
    const h = hue(v(1, 0, 1));
    expect(h).toBeGreaterThan(285);
    expect(h).toBeLessThan(345);
  });
  it('is not RGB averaging (yellow+blue would be gray in RGB)', () => {
    expect(C(v(0, 1, 1))).toBeGreaterThan(30);
  });
  it('white lightens and desaturates', () => {
    expect(L(v(1, 0, 0, 1))).toBeGreaterThan(L(v(1)) + 8);
    expect(C(v(0, 0, 1, 2))).toBeLessThan(C(v(0, 0, 1)));
  });
  it('black darkens', () => {
    expect(L(v(3, 0, 0, 0, 1))).toBeLessThan(L(v(1)) - 10);
  });
  it('proportions shift hue progressively (more yellow → more yellow-orange)', () => {
    const h1 = hue(v(3, 1)), h2 = hue(v(1, 1)), h3 = hue(v(1, 3));
    expect(h1).toBeLessThan(h2);
    expect(h2).toBeLessThan(h3);
  });
  it('three primaries make a muted colour', () => {
    expect(C(v(1, 1, 1))).toBeLessThan(25);
  });
  it('depends only on proportions and is deterministic', () => {
    expect(mix(v(2, 6)).rgb).toEqual(mix(v(1, 3)).rgb);
    expect(mix(v(1, 3, 2, 1)).rgb).toEqual(mix(v(1, 3, 2, 1)).rgb);
  });
  it('pure pigments are distinct', () => {
    const pure = [P.Red, P.Yellow, P.Blue, P.White, P.Black].map((p) => { const a = [0, 0, 0, 0, 0]; a[p] = 1; return mix(a).lab; });
    for (let i = 0; i < pure.length; i++) for (let j = i + 1; j < pure.length; j++) expect(deltaE2000(pure[i], pure[j])).toBeGreaterThan(20);
  });
});

describe('CIEDE2000 + accuracy', () => {
  it('matches Sharma reference pairs', () => {
    expect(deltaE2000([50, 2.6772, -79.7751], [50, 0, -82.7485])).toBeCloseTo(2.0425, 3);
    expect(deltaE2000([50, -1.3802, -84.2814], [50, 0, -82.7485])).toBeCloseTo(1.0, 3);
    expect(deltaE2000([50, 2.5, 0], [73, 25, -18])).toBeCloseTo(27.1492, 3);
    expect(deltaE2000([60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387])).toBeCloseTo(1.2644, 3);
  });
  it('maps ΔE to calibrated percentages and stars', () => {
    expect(accuracyFromDeltaE(0)).toBe(100);
    expect(accuracyFromDeltaE(0.1)).toBeGreaterThanOrEqual(99.9);
    expect(accuracyFromDeltaE(2)).toBeCloseTo(98, 0);
    expect(accuracyFromDeltaE(5)).toBeGreaterThan(95);
    expect(accuracyFromDeltaE(30)).toBeLessThan(65);
    expect(starsFor(99.95)).toBe(3);
    expect(starsFor(98.5)).toBe(2);
    expect(starsFor(96)).toBe(1);
    expect(starsFor(90)).toBe(0);
  });
});
