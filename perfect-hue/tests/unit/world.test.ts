import { describe, it, expect } from 'vitest';
import { ARTWORKS } from '../../src/world/Illustrations';
import { worldLevel, artworkHexes, recipeHex } from '../../src/world/WorldLevels';
import { validateLevel } from '../../src/levels/LevelValidator';
import { GameState } from '../../src/core/GameState';
import { mixPigments } from '../../src/colors/PigmentMixer';
import { deltaE2000 } from '../../src/colors/ColorMath';
import { compFromUnits } from '../../src/core/Liquid';

describe('Color the World', () => {
  it('ships at least 20 original illustrations with 3–12 colour palettes', () => {
    expect(ARTWORKS.length).toBeGreaterThanOrEqual(20);
    expect(new Set(ARTWORKS.map((a) => a.id)).size).toBe(ARTWORKS.length);
    for (const a of ARTWORKS) {
      expect(a.colors.length, a.id).toBeGreaterThanOrEqual(3);
      expect(a.colors.length, a.id).toBeLessThanOrEqual(12);
      // Every palette colour is used by at least one region, every region uses a palette colour.
      for (let k = 0; k < a.colors.length; k++) expect(a.regions.some(([c]) => c === k), `${a.id} colour ${k}`).toBe(true);
      for (const [c] of a.regions) expect(c).toBeLessThan(a.colors.length);
    }
    // Difficulty never drops sharply: palettes grow along the list.
    for (let i = 1; i < ARTWORKS.length; i++) expect(ARTWORKS[i].colors.length).toBeGreaterThanOrEqual(ARTWORKS[i - 1].colors.length - 1);
  });

  it('palette colours are clearly distinct and recipes fit the flask', () => {
    for (const a of ARTWORKS) {
      const labs = a.colors.map((rc) => mixPigments(compFromUnits(rc)).lab);
      for (let i = 0; i < labs.length; i++) {
        const units = a.colors[i].reduce((x, y) => x + y, 0);
        expect(units, `${a.id} ${i}`).toBeGreaterThanOrEqual(2);
        expect(units, `${a.id} ${i}`).toBeLessThanOrEqual(8);
        for (let j = i + 1; j < labs.length; j++) expect(deltaE2000(labs[i], labs[j]), `${a.id} ${i}/${j}`).toBeGreaterThan(7);
      }
    }
  });

  it('every colour step is a valid, exactly solvable level whose swatch equals the scored mix', () => {
    for (const a of ARTWORKS) {
      const hex = artworkHexes(a);
      a.colors.forEach((rc, k) => {
        const lvl = worldLevel(a, k);
        const res = validateLevel(lvl);
        expect(res.ok, `${a.id} ${k}: ${res.errors.join(', ')}`).toBe(true);
        const g = new GameState(lvl);
        for (const m of lvl.solution) g.pour(m.from, m.to);
        expect(g.result().stars).toBe(3);
        expect(lvl.targets[0].hex).toBe(hex[k]);
        expect(recipeHex(rc)).toBe(hex[k]);
      });
    }
  });
});
