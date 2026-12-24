import { mixPigments } from './PigmentMixer';
import { deltaE2000, type Lab } from './ColorMath';
import { PIGMENTS } from './Pigments';

export interface PaletteHint {
  text: string;
  /** Pigment to add, when one brings the mix closer to the original. */
  pigment?: number;
  /** Amount of it, as a share of the mix. */
  share?: number;
}

const SHARES: [number, string][] = [[0.04, 'A tiny touch of'], [0.12, 'A little'], [0.3, 'Some'], [0.7, 'A good amount of'], [1.5, 'Plenty of']];

/**
 * A suggestion for players who want to come close to the original colour. It
 * looks at the paint they really have and finds the one pigment that brings it
 * nearest; with no paint yet, it names the pigments of a known recipe. Nothing
 * in the game asks for it to be followed.
 */
export function paletteHint(mix: readonly number[] | null, recipe: readonly number[], original: Lab, available: readonly number[]): PaletteHint {
  const total = mix ? mix.reduce((s, v) => s + v, 0) : 0;
  if (!mix || total <= 0) {
    const parts = recipe.map((u, p) => [u, p] as const).filter(([u]) => u > 0).sort((a, b) => b[0] - a[0]);
    return { text: `To come close to the original: ${parts.map(([u, p]) => `${u} ${PIGMENTS[p].name}`).join(' + ')}.`, pigment: parts[0]?.[1] };
  }
  const base = deltaE2000(mixPigments(mix as number[]).lab, original);
  if (base < 1.5) return { text: 'This is already almost the original colour.' };
  let best = base, pigment = -1, word = '', share = 0;
  for (const p of available) for (const [f, w] of SHARES) {
    const m = mix.slice();
    m[p] += total * f;
    const d = deltaE2000(mixPigments(m).lab, original);
    if (d < best - 0.15) { best = d; pigment = p; word = w; share = f; }
  }
  if (pigment < 0) {
    const parts = recipe.map((u, p) => [u, p] as const).filter(([u]) => u > 0).sort((a, b) => b[0] - a[0]);
    return { text: `For the original colour, a fresh mix works better: ${parts.map(([u, p]) => `${u} ${PIGMENTS[p].name}`).join(' + ')}.`, pigment: parts[0]?.[1] };
  }
  return { text: `${word} ${PIGMENTS[pigment].name} would bring it closer to the original.`, pigment, share };
}
