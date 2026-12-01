// Shared synthesis helpers: fixed sample rate, RBJ biquads, one-shot buffers.

// The sample rate is fixed so buffers are the same on every machine.
export const SR = 32000;

export function biquad(type, freq, q) {
  // RBJ cookbook coefficients.
  const w = (2 * Math.PI * freq) / SR;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  let b0;
  let b1;
  let b2;
  if (type === 'lp') {
    b0 = (1 - cos) / 2;
    b1 = 1 - cos;
    b2 = b0;
  } else if (type === 'hp') {
    b0 = (1 + cos) / 2;
    b1 = -(1 + cos);
    b2 = b0;
  } else {
    b0 = alpha;
    b1 = 0;
    b2 = -alpha;
  }
  const a0 = 1 + alpha;
  const a1 = -2 * cos;
  const a2 = 1 - alpha;
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  return (x) => {
    const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    return y;
  };
}

export function make(seconds, fn) {
  const n = Math.floor(seconds * SR);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i += 1) out[i] = fn(i / SR, i);
  // Normalise to -1 dBFS.
  let peak = 0;
  for (let i = 0; i < n; i += 1) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > 0) for (let i = 0; i < n; i += 1) out[i] *= 0.89 / peak;
  return out;
}

export function noiseGen(rng) {
  return () => rng() * 2 - 1;
}

/** Damped sinusoid bank: metallic/woody resonances. */
export function modes(t, list) {
  let s = 0;
  for (const [f, a, d] of list) s += Math.sin(2 * Math.PI * f * t) * a * Math.exp(-t * d);
  return s;
}
