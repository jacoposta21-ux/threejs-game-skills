import { describe, it, expect } from 'vitest';
import { ARTWORKS, recipeUnits } from '../../src/art/ArtworkDB';
import { JAR_CAPACITY } from '../../src/art/ArtworkTypes';
import { mixHint, completeRecipe } from '../../src/colors/MixHint';
import { mixPigments } from '../../src/colors/PigmentMixer';
import { deltaE2000, rgbToLab } from '../../src/colors/ColorMath';
import { PIGMENT_COUNT } from '../../src/colors/Pigments';

const hexLab = (hex: string) => rgbToLab([parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255]);
const dE = (u: number[], t: ReturnType<typeof hexLab>) => deltaE2000(mixPigments(u).lab, t);

describe('three-step hints', () => {
  it('completes a partial recipe exactly', () => {
    const r = [2, 0, 0, 3, ...new Array(PIGMENT_COUNT - 4).fill(0)];
    const jar = [1, 0, 0, 1, ...new Array(PIGMENT_COUNT - 4).fill(0)];
    expect(completeRecipe(jar, r, 16)!.slice(0, 4)).toEqual([1, 0, 0, 2]);
    // 3 of pigment 0 needs the doubled recipe (4:6).
    jar[0] = 3;
    expect(completeRecipe(jar, r, 16)!.slice(0, 4)).toEqual([1, 0, 0, 5]);
    jar[1] = 1; // a pigment the recipe does not use
    expect(completeRecipe(jar, r, 16)).toBeNull();
  });

  it('never suggests a pour that makes the mix worse, on every colour of the first works', () => {
    let checked = 0;
    for (const a of ARTWORKS.slice(0, 8))
      for (const g of a.groups) {
        const recipe = recipeUnits(g.recipe);
        const t = hexLab(g.target);
        // A few realistic jars: empty, a wrong single pigment, half the recipe.
        const jars: number[][] = [new Array(PIGMENT_COUNT).fill(0)];
        for (const p of a.pigments) {
          const j = new Array(PIGMENT_COUNT).fill(0);
          j[p] = 2;
          jars.push(j);
        }
        jars.push(recipe.map((u) => Math.floor(u / 2)));
        for (const jar of jars) {
          const h2 = mixHint(2, jar, recipe, t, a.pigments, JAR_CAPACITY);
          if (jar.some((u) => u > 0) && h2.pigment !== undefined && !h2.restart) {
            const after = jar.slice();
            after[h2.pigment]++;
            expect(dE(after, t)).toBeLessThan(dE(jar, t));
          }
          const h3 = mixHint(3, jar, recipe, t, a.pigments, JAR_CAPACITY);
          const final = h3.restart ? h3.add! : jar.map((u, i) => u + (h3.add?.[i] ?? 0));
          if (final.some((u) => u > 0)) expect(dE(final, t)).toBeLessThan(1.2);
          expect(h3.text.length).toBeGreaterThan(5);
          checked++;
        }
      }
    expect(checked).toBeGreaterThan(100);
  });
});
