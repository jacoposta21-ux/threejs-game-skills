import { labToLch, type Lab } from './ColorMath';

/**
 * How a colour differs from the original, in a word or two. A comparison, not a
 * correction: "Warmer" is as good an answer as "Nearly the same".
 */
export function mixAdvice(mix: Lab, original: Lab): string {
  const [mL, mC] = labToLch(mix);
  const [tL, tC] = labToLch(original);
  const dL = mL - tL;
  const dC = mC - tC;
  // Warmth axis: reds/yellows (+a, +b) vs greens/blues (−a, −b), relative to the original.
  const dW = (mix[1] - original[1]) * 0.45 + (mix[2] - original[2]) * 0.55;
  const sL = Math.abs(dL), sC = Math.abs(dC) * 0.75, sW = Math.abs(dW) * 0.8;
  const top = Math.max(sL, sC, sW);
  if (top < 1.6) return 'Nearly the same';
  const far = top > 34 ? 'Much ' : top < 5 ? 'A bit ' : '';
  const word = top === sL ? (dL > 0 ? 'lighter' : 'darker') : top === sW ? (dW > 0 ? 'warmer' : 'cooler') : dC > 0 ? 'more vivid' : 'softer';
  return far ? far + word : word[0].toUpperCase() + word.slice(1);
}
