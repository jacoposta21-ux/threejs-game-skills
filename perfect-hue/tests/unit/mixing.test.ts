import { describe, it, expect } from 'vitest';
import { mixPigments } from '../../src/colors/PigmentMixer';
import { labToLch, deltaE2000 } from '../../src/colors/ColorMath';
import { P, PIGMENTS, PIGMENT_COUNT, PIGMENT_UNLOCK_ORDER } from '../../src/colors/Pigments';
import { accuracyFromDeltaE } from '../../src/colors/ColorAccuracy';

/** Mix by pigment → parts, e.g. m({ [P.CadmiumYellow]: 1, [P.Ultramarine]: 1 }). */
const m = (parts: Partial<Record<P, number>>) => {
  const u = new Array(PIGMENT_COUNT).fill(0);
  for (const [k, v] of Object.entries(parts)) u[+k] = v;
  return mixPigments(u);
};
const hue = (parts: Partial<Record<P, number>>) => labToLch(m(parts).lab)[2];
const chroma = (parts: Partial<Record<P, number>>) => labToLch(m(parts).lab)[1];
const L = (parts: Partial<Record<P, number>>) => m(parts).lab[0];

describe('named pigments', () => {
  it('has 14 distinct, usable pigments in a complete unlock order', () => {
    expect(PIGMENTS).toHaveLength(14);
    expect(new Set(PIGMENT_UNLOCK_ORDER).size).toBe(PIGMENT_COUNT);
    expect(PIGMENT_UNLOCK_ORDER.slice(0, 2)).toEqual([P.TitaniumWhite, P.IvoryBlack]);
    const labs = PIGMENTS.map((p) => m({ [p.id]: 1 }).lab);
    for (let i = 0; i < labs.length; i++) {
      for (const v of labs[i]) expect(Number.isFinite(v)).toBe(true);
      for (let j = i + 1; j < labs.length; j++) expect(deltaE2000(labs[i], labs[j]), `${PIGMENTS[i].name} vs ${PIGMENTS[j].name}`).toBeGreaterThan(5);
    }
    for (const p of PIGMENTS) {
      expect(p.name.length).toBeGreaterThan(3);
      expect(p.symbol.length).toBeGreaterThan(0);
    }
  });

  it('white is the lightest and black the darkest pigment', () => {
    const Ls = PIGMENTS.map((p) => L({ [p.id]: 1 }));
    expect(Math.max(...Ls)).toBe(Ls[P.TitaniumWhite]);
    expect(Math.min(...Ls)).toBe(Ls[P.IvoryBlack]);
    expect(Ls[P.TitaniumWhite]).toBeGreaterThan(93);
    expect(Ls[P.IvoryBlack]).toBeLessThan(25);
  });
});

describe('subtractive mixing (Kubelka–Munk)', () => {
  it('yellow + blue → green, not grey (not RGB averaging)', () => {
    const h = hue({ [P.CadmiumYellow]: 1, [P.Ultramarine]: 1 });
    expect(h).toBeGreaterThan(110);
    expect(h).toBeLessThan(200);
    expect(chroma({ [P.CadmiumYellow]: 1, [P.Ultramarine]: 1 })).toBeGreaterThan(15);
  });
  it('yellow + vermilion → orange', () => {
    const h = hue({ [P.CadmiumYellow]: 1, [P.Vermilion]: 1 });
    expect(h).toBeGreaterThan(hue({ [P.Vermilion]: 1 }));
    expect(h).toBeLessThan(hue({ [P.CadmiumYellow]: 1 }));
  });
  it('crimson + ultramarine → violet-purple', () => {
    const h = hue({ [P.Crimson]: 1, [P.Ultramarine]: 1 });
    expect(h > 270 || h < 10).toBe(true);
  });
  it('white lightens and desaturates, black darkens', () => {
    expect(L({ [P.Vermilion]: 1, [P.TitaniumWhite]: 1 })).toBeGreaterThan(L({ [P.Vermilion]: 1 }) + 8);
    expect(chroma({ [P.Ultramarine]: 1, [P.TitaniumWhite]: 3 })).toBeLessThan(chroma({ [P.Ultramarine]: 1 }));
    expect(L({ [P.YellowOchre]: 3, [P.IvoryBlack]: 1 })).toBeLessThan(L({ [P.YellowOchre]: 1 }) - 10);
  });
  it('proportions shift the hue progressively', () => {
    const a = hue({ [P.Vermilion]: 3, [P.CadmiumYellow]: 1 });
    const b = hue({ [P.Vermilion]: 1, [P.CadmiumYellow]: 1 });
    const c = hue({ [P.Vermilion]: 1, [P.CadmiumYellow]: 3 });
    expect(a).toBeLessThan(b);
    expect(b).toBeLessThan(c);
  });
  it('depends only on proportions and is deterministic', () => {
    expect(m({ [P.BurntSienna]: 2, [P.TitaniumWhite]: 6 }).rgb).toEqual(m({ [P.BurntSienna]: 1, [P.TitaniumWhite]: 3 }).rgb);
    expect(m({ [P.Viridian]: 1, [P.RawUmber]: 2 }).rgb).toEqual(m({ [P.Viridian]: 1, [P.RawUmber]: 2 }).rgb);
  });
});

describe('CIEDE2000 + match percentage', () => {
  it('matches Sharma reference pairs', () => {
    expect(deltaE2000([50, 2.6772, -79.7751], [50, 0, -82.7485])).toBeCloseTo(2.0425, 3);
    expect(deltaE2000([50, -1.3802, -84.2814], [50, 0, -82.7485])).toBeCloseTo(1.0, 3);
    expect(deltaE2000([50, 2.5, 0], [73, 25, -18])).toBeCloseTo(27.1492, 3);
    expect(deltaE2000([60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387])).toBeCloseTo(1.2644, 3);
  });
  it('maps ΔE to the documented thresholds (90 valid / 95 great / 99 excellent)', () => {
    expect(accuracyFromDeltaE(0)).toBe(100);
    expect(accuracyFromDeltaE(1)).toBeCloseTo(99, 0);
    expect(accuracyFromDeltaE(5)).toBeCloseTo(95, 0);
    expect(accuracyFromDeltaE(10)).toBeCloseTo(90, 0);
    expect(accuracyFromDeltaE(30)).toBeLessThan(65);
  });
});
