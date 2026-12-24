import { BANDS, WX, WY, WZ, WHITE_XYZ, rFromKS } from '../colors/Spectral';
import { PIGMENTS } from '../colors/Pigments';
import { linearToSrgb } from '../colors/ColorMath';

/**
 * Allocation-free Kubelka–Munk mixer for a fixed subset of pigments: exactly the
 * maths of `mixPigments` (PigmentMixer.ts), specialised so a palette of thousands
 * of cells can be recoloured every frame. Same inputs → same colour as the
 * gameplay engine (unit-tested), so what the player sees on the palette is the
 * colour the engine records.
 */
export class FastKM {
  readonly ids: readonly number[];
  private ks: Float64Array[];
  private strength: Float64Array;
  private w: Float64Array;

  constructor(ids: readonly number[]) {
    this.ids = ids;
    this.ks = ids.map((id) => PIGMENTS[id].ks);
    this.strength = Float64Array.from(ids.map((id) => PIGMENTS[id].strength));
    this.w = new Float64Array(ids.length);
  }

  /**
   * Mix `amounts[off .. off+ids.length)` into gamma-encoded sRGB bytes at
   * `out[o..o+3)` (clipped like the engine's display colour). Returns false
   * (and writes nothing) when there is no paint.
   */
  mixTo(amounts: ArrayLike<number>, off: number, out: Uint8Array | Uint8ClampedArray, o: number): boolean {
    const n = this.ids.length;
    let total = 0;
    for (let p = 0; p < n; p++) {
      const a = amounts[off + p];
      const v = a > 0 ? a * this.strength[p] : 0;
      this.w[p] = v;
      total += v;
    }
    if (total <= 0) return false;
    for (let p = 0; p < n; p++) this.w[p] /= total;
    let x = 0, y = 0, z = 0;
    for (let i = 0; i < BANDS; i++) {
      let ks = 0;
      for (let p = 0; p < n; p++) {
        const wp = this.w[p];
        if (wp > 0) ks += wp * this.ks[p][i];
      }
      const r = rFromKS(ks);
      x += r * WX[i];
      y += r * WY[i];
      z += r * WZ[i];
    }
    x = (x / WHITE_XYZ[0]) * 0.95047;
    y = y / WHITE_XYZ[1];
    z = (z / WHITE_XYZ[2]) * 1.08883;
    const lr = 3.2404542 * x - 1.5371385 * y - 0.4985314 * z;
    const lg = -0.969266 * x + 1.8760108 * y + 0.041556 * z;
    const lb = 0.0556434 * x - 0.2040259 * y + 1.0572252 * z;
    out[o] = Math.round(Math.min(1, Math.max(0, linearToSrgb(lr))) * 255);
    out[o + 1] = Math.round(Math.min(1, Math.max(0, linearToSrgb(lg))) * 255);
    out[o + 2] = Math.round(Math.min(1, Math.max(0, linearToSrgb(lb))) * 255);
    return true;
  }

  /** Subset amounts → the engine's full 14-pigment amount vector. */
  full(amounts: ArrayLike<number>, off = 0): number[] {
    const v = new Array<number>(PIGMENTS.length).fill(0);
    this.ids.forEach((id, p) => (v[id] = Math.max(0, amounts[off + p])));
    return v;
  }
}
