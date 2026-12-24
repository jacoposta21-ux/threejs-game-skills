import { describe, expect, it } from 'vitest';
import { mixAdvice } from '../../src/colors/MixAdvice';
import { paletteHint } from '../../src/colors/PaletteHint';
import { mixPigments } from '../../src/colors/PigmentMixer';
import { deltaE2000 } from '../../src/colors/ColorMath';

const mix = (o: Record<number, number>) => Array.from({ length: 14 }, (_, i) => o[i] ?? 0);

describe('words and hints about a colour', () => {
  it('compare without judging', () => {
    expect(mixAdvice([50, 10, 10], [50, 10, 10])).toBe('Nearly the same');
    expect(mixAdvice([62, 10, 10], [50, 10, 10])).toBe('Lighter');
    expect(mixAdvice([20, 10, 10], [80, 10, 10])).toBe('Much darker');
    expect(mixAdvice([50, 0, 25], [50, 0, 5])).toMatch(/warmer|vivid/i);
  });

  it('suggest a pigment that really brings the paint closer, from the paint on the palette', () => {
    const goal = mix({ 0: 3, 3: 2 });
    const original = mixPigments(goal).lab;
    const now = mix({ 0: 1, 3: 3 });
    const h = paletteHint(now, goal, original, [0, 1, 2, 3, 4, 5]);
    expect(h.pigment).toBe(0);
    const after = now.slice();
    after[h.pigment!] += 4 * h.share!;
    expect(deltaE2000(mixPigments(after).lab, original)).toBeLessThan(deltaE2000(mixPigments(now).lab, original));
    expect(paletteHint(goal, goal, original, [0, 3]).text).toMatch(/already/);
    expect(paletteHint(null, goal, original, [0, 3]).text).toContain('3 Titanium White');
  });
});
