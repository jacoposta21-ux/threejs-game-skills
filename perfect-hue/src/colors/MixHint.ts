/**
 * Free three-step hint, computed from the jar's real contents (pigment units):
 *   1. direction  — which way the mix is off (or which pigment family to start with)
 *   2. pigment    — the single pour that brings the mix closest to the target,
 *                   or, if every pour makes it worse, which excess to clear
 *   3. recipe     — exactly what to add now (or empty and pour) to reach the recipe
 * A hint never recommends a step that makes the mix worse.
 */
import { mixPigments } from './PigmentMixer';
import { deltaE2000, type Lab } from './ColorMath';
import { PIGMENTS } from './Pigments';
import { mixAdvice } from './MixAdvice';

export type HintLevel = 1 | 2 | 3;
export interface Hint {
  level: HintLevel;
  text: string;
  /** Pigment to pour next (levels 2–3), when there is one. */
  pigment?: number;
  /** Units to add per pigment to complete the recipe (level 3). */
  add?: number[];
  /** True when the best advice is to empty the jar and start again. */
  restart?: boolean;
}

const sum = (u: number[]) => u.reduce((a, b) => a + b, 0);
const dEof = (u: number[], target: Lab) => (sum(u) > 0 ? deltaE2000(mixPigments(u).lab, target) : Infinity);

/**
 * Smallest multiple of the recipe that already contains everything in the jar
 * and still fits; null when the jar holds something the recipe cannot absorb.
 */
export function completeRecipe(jar: number[], recipe: number[], capacity: number): number[] | null {
  const rt = sum(recipe);
  if (rt <= 0) return null;
  for (let k = 1; k * rt <= capacity; k++) {
    if (jar.every((u, i) => u <= recipe[i] * k)) return recipe.map((r, i) => r * k - jar[i]);
  }
  return null;
}

/** Best single pour among the available pigments; null if no pour improves the mix. */
export function bestPour(jar: number[], target: Lab, kit: number[], capacity: number): { pigment: number; dE: number } | null {
  if (sum(jar) >= capacity) return null;
  const now = dEof(jar, target);
  let best: { pigment: number; dE: number } | null = null;
  for (const p of kit) {
    const u = jar.slice();
    u[p]++;
    const d = dEof(u, target);
    if (d < now - 0.05 && (!best || d < best.dE)) best = { pigment: p, dE: d };
  }
  return best;
}

const list = (u: number[]) =>
  u
    .map((n, p) => [p, n] as const)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([p, n]) => `${n} ${PIGMENTS[p].name}`)
    .join(', ');

export function mixHint(level: HintLevel, jar: number[], recipe: number[], target: Lab, kit: number[], capacity: number): Hint {
  const empty = sum(jar) === 0;
  const add = completeRecipe(jar, recipe, capacity);
  // The pigment the recipe uses most, as a starting point for an empty jar.
  const main = recipe.indexOf(Math.max(...recipe));
  if (level === 1) {
    if (empty) return { level, text: `This colour is mostly ${PIGMENTS[main].name}: start there.` };
    const word = mixAdvice(mixPigments(jar).lab, target);
    return { level, text: word === 'Almost there' ? 'Almost there: one small pour should do it.' : `${word}.` };
  }
  if (level === 2) {
    if (empty) return { level, text: `Pour ${PIGMENTS[main].name} first.`, pigment: main };
    const pour = bestPour(jar, target, kit, capacity);
    // Prefer the pour that also follows the recipe, if it helps as much.
    if (add) {
      const next = add.indexOf(Math.max(...add));
      if (add[next] > 0) {
        const u = jar.slice();
        u[next]++;
        const d = dEof(u, target);
        if (d < dEof(jar, target) - 0.05 && (!pour || d <= pour.dE + 0.5)) return { level, text: `Add a little ${PIGMENTS[next].name}.`, pigment: next };
      }
    }
    if (pour) return { level, text: `Add a little ${PIGMENTS[pour.pigment].name}.`, pigment: pour.pigment };
    const over = jar.map((u, i) => u - (recipe[i] * sum(jar)) / Math.max(1, sum(recipe)));
    const worst = over.indexOf(Math.max(...over));
    return { level, text: `There is too much ${PIGMENTS[worst].name}. Undo or empty the jar.`, restart: true };
  }
  if (add && sum(add) > 0) {
    const first = add.indexOf(Math.max(...add));
    return { level, text: empty ? `Recipe: ${list(add)}.` : `Add ${list(add)}.`, add, pigment: first };
  }
  if (add) return { level, text: 'Your mix already follows the recipe.', add };
  return { level, text: `Empty the jar, then pour ${list(recipe)}.`, add: recipe.slice(), restart: true, pigment: main };
}
