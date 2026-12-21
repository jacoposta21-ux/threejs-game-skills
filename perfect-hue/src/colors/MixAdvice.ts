import { labToLch, type Lab } from './ColorMath';

/** One gentle correction word for a mix compared with its target (never colour-only feedback).
 */
export function mixAdvice(mix: Lab, target: Lab): string {
  const [mL, mC] = labToLch(mix);
  const [tL, tC] = labToLch(target);
  const dL = mL - tL;
  const dC = mC - tC;
  // Warmth axis: reds/yellows (+a, +b) vs greens/blues (−a, −b), relative to the target.
  const dW = (mix[1] - target[1]) * 0.45 + (mix[2] - target[2]) * 0.55;
  const sL = Math.abs(dL), sC = Math.abs(dC) * 0.75, sW = Math.abs(dW) * 0.8;
  const top = Math.max(sL, sC, sW);
  if (top < 1.6) return 'Almost there';
  if (top === sL) return dL > 0 ? 'Too light' : 'Too dark';
  if (top === sW) return dW > 0 ? 'Too warm' : 'Too cool';
  return dC > 0 ? 'Too saturated' : 'Not saturated enough';
}
