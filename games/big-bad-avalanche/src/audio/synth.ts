import { createRng } from '../sim/rng.ts';

/** Every sound effect in the game, computed from scratch. Nothing to download, nothing to license. */
export const RATE = 32000;
const TAU = Math.PI * 2;
type Fn = (t: number, i: number) => number;

const make = (sec: number, f: Fn): Float32Array => {
  const n = Math.floor(sec * RATE);
  const b = new Float32Array(n);
  for (let i = 0; i < n; i += 1) b[i] = f(i / RATE, i);
  return b;
};
const mix = (a: Float32Array, b: Float32Array, at = 0, g = 1): Float32Array => {
  const o = Math.floor(at * RATE);
  const out = a.length >= b.length + o ? a : (() => { const z = new Float32Array(b.length + o); z.set(a); return z; })();
  for (let i = 0; i < b.length; i += 1) out[i + o] += b[i] * g;
  return out;
};
const env = (t: number, a: number, d: number): number => (t < a ? t / a : Math.exp(-(t - a) / d));

/** Two-pole low/band/high-pass with a cutoff that can move. */
function filt(b: Float32Array, kind: 'lp' | 'bp' | 'hp', fc: number | ((t: number) => number), q = 0.8): Float32Array {
  let lo = 0;
  let bd = 0;
  const damp = 1 / q;
  for (let i = 0; i < b.length; i += 1) {
    const f = Math.min(1.2, 2 * Math.sin((Math.PI * Math.min(RATE * 0.22, typeof fc === 'number' ? fc : fc(i / RATE))) / RATE));
    const hi = b[i] - lo - damp * bd;
    bd += f * hi;
    lo += f * bd;
    b[i] = kind === 'lp' ? lo : kind === 'bp' ? bd * damp : hi;
  }
  return b;
}
const norm = (b: Float32Array, peak = 0.9): Float32Array => {
  let m = 1e-6;
  for (const v of b) m = Math.max(m, Math.abs(v));
  const n = Math.min(260, b.length);
  for (let i = 0; i < b.length; i += 1) b[i] = (b[i] / m) * peak * Math.min(1, (b.length - i) / n);
  return b;
};
const drive = (b: Float32Array, k: number): Float32Array => { for (let i = 0; i < b.length; i += 1) b[i] = Math.tanh(b[i] * k); return b; };

/** Cheap room: a few feedback combs. */
function room(b: Float32Array, wet: number, tail: number): Float32Array {
  const out = new Float32Array(b.length + Math.floor(tail * RATE));
  out.set(b);
  for (const [ms, g] of [[29.7, 0.74], [37.1, 0.71], [41.1, 0.69], [43.7, 0.67]]) {
    const d = Math.floor((ms / 1000) * RATE);
    const c = new Float32Array(out.length);
    for (let i = 0; i < out.length; i += 1) { c[i] = (i < b.length ? b[i] : 0) + (i >= d ? c[i - d] * g : 0); if (i >= d) out[i] += c[i - d] * wet * 0.25; }
  }
  return out;
}

function noise(sec: number, seed: number, e: (t: number) => number): Float32Array {
  const r = createRng(seed);
  return make(sec, (t) => (r() * 2 - 1) * e(t));
}
/** Scattered little impacts: gravel, splinters, broken snow. */
function grains(sec: number, seed: number, n: number, dec: number, fall: number): Float32Array {
  const r = createRng(seed);
  const b = new Float32Array(Math.floor(sec * RATE));
  for (let k = 0; k < n; k += 1) {
    const at = Math.floor(r() ** fall * (sec - 0.03) * RATE);
    const g = (0.3 + r() * 0.7) * (1 - at / b.length);
    const len = Math.floor((0.004 + r() * dec) * RATE);
    for (let i = 0; i < len && at + i < b.length; i += 1) b[at + i] += (r() * 2 - 1) * g * Math.exp((-4 * i) / len);
  }
  return b;
}
const tone = (sec: number, f: number | ((t: number) => number), a: number, d: number, harm: number[] = [1]): Float32Array => {
  let ph = 0;
  return make(sec, (t) => {
    ph += (typeof f === 'number' ? f : f(t)) / RATE;
    let s = 0;
    for (let h = 0; h < harm.length; h += 1) s += harm[h] * Math.sin(TAU * ph * (h + 1));
    return s * env(t, a, d);
  });
};
const thump = (sec: number, f0: number, f1: number, d: number): Float32Array => tone(sec, (t) => f1 + (f0 - f1) * Math.exp(-t * 26), 0.002, d);
/** Buzzy source through three vowel bands: goats, cows and startled skiers. */
function voice(sec: number, pitch: (t: number) => number, formants: [number, number, number], e: (t: number) => number): Float32Array {
  let ph = 0;
  const src = make(sec, (t) => { ph += pitch(t) / RATE; ph -= Math.floor(ph); return (2 * ph - 1) * e(t); });
  const out = new Float32Array(src.length);
  formants.forEach((f, i) => mix(out, filt(src.slice(), 'bp', f, 7), 0, [1, 0.6, 0.35][i]));
  return out;
}
const semi = (n: number): number => 2 ** (n / 12);
const BRASS = [1, 0.62, 0.5, 0.3, 0.2, 0.11, 0.07];
function chordHit(notes: number[], sec: number, d: number, harm = BRASS): Float32Array {
  const b = new Float32Array(Math.floor(sec * RATE));
  notes.forEach((n, i) => mix(b, tone(sec, 220 * semi(n) * (1 + (i - 1) * 0.0018), 0.012, d, harm)));
  return b;
}

export const SFX = {
  snow1: () => norm(mix(filt(grains(0.2, 3, 42, 0.012, 1.3), 'bp', 1900, 0.8), filt(noise(0.2, 4, (t) => env(t, 0.004, 0.05)), 'lp', 900), 0, 1.3), 0.7),
  snow2: () => norm(mix(filt(grains(0.22, 13, 50, 0.012, 1.2), 'bp', 1500, 0.8), filt(noise(0.2, 14, (t) => env(t, 0.004, 0.055)), 'lp', 760), 0, 1.3), 0.7),
  scoop: () => norm(mix(mix(filt(noise(0.6, 24, (t) => env(t, 0.03, 0.17)), 'lp', (t) => 500 + 2400 * Math.exp(-t * 6)), filt(grains(0.5, 23, 90, 0.014, 1.2), 'bp', 1700, 0.8), 0, 0.8), thump(0.3, 150, 60, 0.1), 0, 0.9)),
  wood: () => norm(mix(mix(filt(noise(0.1, 31, (t) => env(t, 0.001, 0.016)), 'bp', 2300, 0.9), tone(0.2, (t) => 240 - 220 * t, 0.001, 0.04, [1, 0.5, 0.3]), 0, 0.8), filt(grains(0.32, 33, 26, 0.008, 1.7), 'bp', 2700, 1), 0.02, 0.9)),
  bigwood: () => norm(mix(mix(filt(noise(0.2, 41, (t) => env(t, 0.001, 0.035)), 'bp', 1300, 0.8), thump(0.35, 190, 70, 0.09), 0, 1), filt(grains(0.6, 43, 70, 0.012, 1.5), 'bp', 1900, 0.9), 0.03, 1)),
  rock: () => norm(mix(mix(thump(0.3, 170, 62, 0.08), filt(noise(0.12, 51, (t) => env(t, 0.001, 0.025)), 'bp', 900, 0.9), 0, 0.9), filt(grains(0.45, 53, 44, 0.014, 1.5), 'bp', 1100, 0.9), 0.03, 0.9)),
  metal: () => {
    const b = new Float32Array(Math.floor(0.6 * RATE));
    for (const [f, g, d] of [[412, 1, 0.12], [893, 0.8, 0.16], [1370, 0.6, 0.1], [2210, 0.5, 0.08], [3170, 0.35, 0.06]]) mix(b, tone(0.6, f, 0.001, d), 0, g);
    return norm(mix(mix(b, filt(grains(0.4, 61, 40, 0.007, 1.5), 'bp', 3400, 1.2), 0.02, 1.2), thump(0.3, 150, 60, 0.08), 0, 1.3), 0.8);
  },
  glass: () => {
    const r = createRng(71);
    const b = filt(grains(0.7, 72, 60, 0.006, 1.6), 'hp', 3600);
    for (let i = 0; i < 16; i += 1) mix(b, tone(0.25, 2400 + r() * 4600, 0.001, 0.03 + r() * 0.05), r() ** 1.6 * 0.4, 0.12 + r() * 0.12);
    return norm(b, 0.7);
  },
  crumble: () => norm(mix(mix(thump(0.7, 120, 42, 0.2), filt(noise(0.9, 81, (t) => env(t, 0.006, 0.22)), 'lp', (t) => 500 + 1500 * Math.exp(-t * 7)), 0, 1.1), filt(grains(0.9, 83, 120, 0.02, 1.3), 'bp', 1000, 0.8), 0.03, 0.9)),
  tower: () => norm(room(drive(mix(mix(thump(1, 105, 34, 0.34), filt(noise(1.3, 91, (t) => env(t, 0.008, 0.36)), 'lp', (t) => 420 + 1700 * Math.exp(-t * 5)), 0, 1.3), filt(grains(1.3, 93, 220, 0.024, 1.2), 'bp', 850, 0.8), 0.05, 0.9), 1.3), 0.5, 0.5)),
  smash: () => norm(room(drive(mix(mix(mix(thump(1, 150, 36, 0.3), filt(noise(0.2, 101, (t) => env(t, 0.001, 0.03)), 'hp', 1500), 0, 0.9), filt(noise(1.3, 102, (t) => env(t, 0.004, 0.3)), 'lp', (t) => 500 + 3800 * Math.exp(-t * 8)), 0, 1.4), filt(grains(1.4, 103, 260, 0.022, 1.3), 'bp', 1150, 0.8), 0.03, 1), 1.7), 0.55, 0.7), 0.95),
  bonk: () => norm(mix(mix(thump(0.4, 210, 58, 0.11), filt(noise(0.3, 111, (t) => env(t, 0.002, 0.06)), 'lp', 1300), 0, 1.1), tone(0.42, (t) => 150 + 55 * Math.sin(t * 58) * Math.exp(-t * 6), 0.004, 0.14, [1, 0.4, 0.2]), 0.02, 0.55)),
  boom: () => norm(room(drive(mix(thump(1.3, 130, 30, 0.45), filt(noise(1.3, 121, (t) => env(t, 0.003, 0.34)), 'lp', (t) => 250 + 3200 * Math.exp(-t * 7)), 0, 1.5), 2), 0.6, 0.8), 0.95),
  coin: () => norm(mix(tone(0.09, 1318, 0.002, 0.05, [1, 0.3, 0.22]), tone(0.3, 1760, 0.002, 0.085, [1, 0.3, 0.22]), 0.05), 0.55),
  tick: () => norm(tone(0.14, 880, 0.002, 0.036, [1, 0.25, 0.12]), 0.5),
  click: () => norm(tone(0.07, (t) => 520 + 2600 * t, 0.002, 0.02, [1, 0.3]), 0.5),
  deny: () => norm(mix(tone(0.12, 196, 0.004, 0.05, [1, 0.5, 0.35]), tone(0.16, 165, 0.004, 0.06, [1, 0.5, 0.35]), 0.09), 0.5),
  buy: () => norm(room([0, 4, 7, 12].reduce<Float32Array>((b, n, i) => mix(b, tone(0.32, 523 * semi(n), 0.003, 0.09, [1, 0.35, 0.25, 0.1]), i * 0.055, 0.8), new Float32Array(1)), 0.3, 0.15), 0.6),
  ready: () => norm(room([0, 7, 12, 19].reduce<Float32Array>((b, n, i) => mix(b, tone(0.4, 440 * semi(n), 0.004, 0.13, [1, 0.5, 0.3, 0.15]), i * 0.07, 0.7), new Float32Array(1)), 0.4, 0.3), 0.6),
  surge: () => norm(mix(filt(noise(1.1, 131, (t) => Math.min(1, t * 9) * Math.exp(-Math.max(0, t - 0.25) * 3.6)), 'bp', (t) => 320 + 2700 * Math.sin(Math.min(1, t * 1.7) * Math.PI * 0.5) * Math.exp(-t * 0.8), 0.9), thump(0.9, 140, 40, 0.3), 0, 0.7)),
  freeze: () => { const r = createRng(141); let b: Float32Array = new Float32Array(1); for (let i = 0; i < 12; i += 1) b = mix(b, tone(0.5, 1174 * semi([0, 3, 7, 10, 12, 15, 19][Math.floor(r() * 7)]), 0.002, 0.13, [1, 0.1, 0.24]), i * 0.045, 0.5); return norm(room(b, 0.6, 0.6), 0.6); },
  mission: () => norm(room([[0, 4, 7], [5, 9, 12], [7, 11, 14, 19]].reduce<Float32Array>((b, c, i) => mix(b, chordHit(c.map((n) => n + 7), i === 2 ? 0.6 : 0.16, i === 2 ? 0.2 : 0.1), i * 0.12, 0.6), new Float32Array(1)), 0.35, 0.3), 0.6),
  win: () => norm(room([[0, 4, 7], [0, 4, 7], [0, 4, 7], [5, 9, 12], [7, 11, 14], [12, 16, 19, 24]].reduce<Float32Array>((b, c, i) => mix(b, chordHit(c, i === 5 ? 1.5 : 0.2, i === 5 ? 0.6 : 0.12), [0, 0.13, 0.26, 0.42, 0.6, 0.84][i], 0.6), new Float32Array(1)), 0.45, 0.6), 0.75),
  fail: () => { let b: Float32Array = new Float32Array(1); [7, 6, 5].forEach((n, i) => { b = mix(b, tone(0.24, 196 * semi(n), 0.02, 0.2, BRASS), i * 0.24, 0.6); }); b = mix(b, tone(0.9, (t) => 196 * semi(4) * (1 + 0.03 * Math.sin(t * 38)) * (1 - t * 0.09), 0.02, 0.4, BRASS), 0.72, 0.7); return norm(filt(b, 'lp', 1700), 0.6); },
  splash: () => norm(room(mix(filt(noise(1.8, 151, (t) => env(t, 0.03, 0.5)), 'lp', (t) => 900 + 4200 * Math.exp(-t * 3)), thump(0.8, 110, 40, 0.24), 0, 0.8), 0.4, 0.5)),
  goat: () => norm(voice(0.62, (t) => 330 - 60 * t + 26 * Math.sin(t * 62), [760, 1720, 2600], (t) => Math.min(1, t * 24) * Math.exp(-Math.max(0, t - 0.32) * 9) * (0.72 + 0.28 * Math.sin(t * 62))), 0.6),
  cow: () => norm(voice(0.9, (t) => 128 + 34 * Math.sin(Math.min(1, t * 1.3) * Math.PI), [380, 820, 2300], (t) => Math.min(1, t * 10) * Math.exp(-Math.max(0, t - 0.55) * 7)), 0.7),
  yelp1: () => norm(voice(0.36, (t) => 420 + 330 * Math.sin(Math.min(1, t * 3.4) * Math.PI * 0.7), [820, 1300, 2700], (t) => Math.min(1, t * 30) * Math.exp(-Math.max(0, t - 0.18) * 13)), 0.5),
  yelp2: () => norm(voice(0.44, (t) => 620 - 460 * t, [520, 1050, 2600], (t) => Math.min(1, t * 30) * Math.exp(-Math.max(0, t - 0.24) * 12)), 0.5),
  roar: () => norm(drive(voice(1.1, (t) => 96 + 40 * Math.sin(Math.min(1, t * 1.4) * Math.PI) + 9 * Math.sin(t * 190), [520, 1050, 2200], (t) => Math.min(1, t * 9) * Math.exp(-Math.max(0, t - 0.6) * 6)), 2.4), 0.75),
  horn: () => norm(room([0, 3, 7, 10].reduce<Float32Array>((b, n) => mix(b, tone(0.9, 311 * semi(n - 5), 0.03, 0.55, [1, 0.6, 0.55, 0.3, 0.22]), 0, 0.5), new Float32Array(1)), 0.4, 0.4), 0.6),
  whistle: () => norm(tone(0.4, (t) => 2300 + 90 * Math.sin(t * 180), 0.01, 0.2, [1, 0.1]), 0.4),
} satisfies Record<string, () => Float32Array>;
export type SfxId = keyof typeof SFX;

/** Four seconds of rolling thunder whose end meets its start. */
export function rumbleLoop(): Float32Array {
  const sec = 4;
  const x = 0.6;
  const b = filt(noise(sec + x, 201, () => 1), 'lp', 240, 0.7);
  const g = filt(grains(sec + x, 203, 620, 0.03, 1), 'bp', 420, 0.8);
  for (let i = 0; i < b.length; i += 1) b[i] = b[i] * (0.75 + 0.25 * Math.sin((i / RATE) * TAU * 0.5)) + g[i] * 0.4;
  const n = Math.floor(sec * RATE);
  const xn = Math.floor(x * RATE);
  const out = b.slice(0, n);
  for (let i = 0; i < xn; i += 1) { const k = i / xn; out[i] = out[i] * Math.sqrt(k) + b[n + i] * Math.sqrt(1 - k); }
  let m = 0;
  for (const v of out) m = Math.max(m, Math.abs(v));
  for (let i = 0; i < n; i += 1) out[i] = (out[i] / m) * 0.9;
  return out;
}
