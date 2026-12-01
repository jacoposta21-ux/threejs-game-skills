import { SR, biquad, make, modes, noiseGen } from './dsp.js';

// Street music and city sounds for each court, synthesised on demand (original
// patterns written for this game; no samples). Each loop is a whole number of
// bars and notes that ring past the end wrap round to the start, so it loops
// without a seam.

const midi = (m) => 440 * 2 ** ((m - 69) / 12);

/** A loop under construction: `len` seconds, notes added with wrap-around. */
function loop(seconds) {
  const out = new Float32Array(Math.round(seconds * SR));
  return {
    out,
    /** fn(x, i): sample at x seconds into the note. */
    add(t0, dur, fn, gain = 1) {
      const s0 = Math.round(t0 * SR);
      const n = Math.round(dur * SR);
      for (let i = 0; i < n; i += 1) out[(s0 + i) % out.length] += fn(i / SR, i) * gain;
    },
    /** A pre-rendered note buffer. */
    addBuf(t0, buf, gain = 1) {
      const s0 = Math.round(t0 * SR);
      for (let i = 0; i < buf.length; i += 1) out[(s0 + i) % out.length] += buf[i] * gain;
    },
    finish(level = 0.85) {
      let peak = 0;
      for (let i = 0; i < out.length; i += 1) peak = Math.max(peak, Math.abs(out[i]));
      if (peak > 0) for (let i = 0; i < out.length; i += 1) out[i] *= level / peak;
      return out;
    },
  };
}

// ------------------------------------------------------------------ voices

function drums(N) {
  return {
    kick: (amp = 1, tight = 8) => (x) => (Math.sin(2 * Math.PI * (46 + 95 * Math.exp(-x * 32)) * x) * Math.exp(-x * tight) + (x < 0.004 ? N() * 0.3 : 0)) * amp,
    snare: (amp = 1, tone = 190) => {
      const bp = biquad('bp', 1900, 0.7);
      return (x) => (bp(N()) * 1.4 * Math.exp(-x * 22) + Math.sin(2 * Math.PI * tone * x) * 0.45 * Math.exp(-x * 30)) * amp;
    },
    clap: (amp = 1) => {
      const bp = biquad('bp', 1250, 1.1);
      return (x) => {
        const burst = x < 0.03 ? Math.exp(-((x % 0.01) * 300)) : Math.exp(-(x - 0.03) * 18);
        return bp(N()) * burst * 1.6 * amp;
      };
    },
    hat: (amp = 1, open = false) => {
      const hp = biquad('hp', 7200, 0.8);
      return (x) => hp(N()) * Math.exp(-x * (open ? 11 : 75)) * amp;
    },
  };
}

/** FM electric piano note. */
const epiano = (f, amp = 1) => (x) => Math.sin(2 * Math.PI * f * x + 1.6 * Math.exp(-x * 4) * Math.sin(2 * Math.PI * f * x)) * Math.exp(-x * 2.2) * Math.min(1, x / 0.004) * amp;

/** Low-passed saw note with a short release. */
function sawNote(f, dur, cutoff, amp = 1, detune = 0) {
  const lp = biquad('lp', cutoff, 0.9);
  return (x) => {
    let s = ((f * x) % 1) * 2 - 1;
    if (detune) s = (s + (((f * (1 + detune) * x) % 1) * 2 - 1)) * 0.5;
    const env = Math.min(1, x / 0.006) * Math.min(1, Math.max(0, (dur - x) / 0.03));
    return lp(s) * env * amp;
  };
}

/** Plucked nylon string (Karplus–Strong). */
function pluck(f, seconds, rng, bright = 0.5) {
  const n = Math.round(seconds * SR);
  const out = new Float32Array(n);
  const period = Math.max(2, Math.round(SR / f));
  const line = new Float32Array(period);
  let prev = 0;
  for (let i = 0; i < period; i += 1) {
    // A soft pick: low-passed noise in the delay line.
    prev = prev * (1 - bright) + (rng() * 2 - 1) * bright;
    line[i] = prev;
  }
  let idx = 0;
  for (let i = 0; i < n; i += 1) {
    const a = line[idx];
    const b = line[(idx + 1) % period];
    const v = (a + b) * 0.5 * 0.996;
    line[idx] = v;
    out[i] = a;
    idx = (idx + 1) % period;
  }
  return out;
}

// ------------------------------------------------------------------ loops

/**
 * Rio: a four-bar samba batucada (104 BPM): surdo on 2 and 4 with muted
 * strokes on 1 and 3, caixa sixteenths with accents, a telecoteco tamborim,
 * agogô bells and a ganzá shaker, lightly humanised.
 */
function batucada(rng, N) {
  const six = 60 / 104 / 4;
  const L = loop(six * 64);
  const hum = () => (rng() - 0.5) * 0.008;
  const snareBp = biquad('bp', 2200, 0.8);
  const shakerHp = biquad('hp', 6000, 0.7);
  const tamborim = [0, 2, 4, 5, 7, 9, 11, 12, 14];
  const caixaAccents = new Set([0, 3, 6, 8, 11, 14]);
  const agogo = [[0, 0], [2, 1], [4, 0], [6, 1], [7, 1], [10, 0], [12, 1], [14, 0]];
  for (let bar = 0; bar < 4; bar += 1) {
    const b0 = bar * 16 * six;
    for (let beat = 0; beat < 4; beat += 1) {
      const open = beat % 2 === 1;
      const amp = (open ? 1 : 0.35) * (0.9 + rng() * 0.2);
      L.add(b0 + beat * 4 * six + hum(), open ? 0.45 : 0.15, (x) => Math.sin(2 * Math.PI * (52 + 30 * Math.exp(-x * 20)) * x) * Math.exp(-x * (open ? 7 : 22)) * amp);
    }
    for (let s = 0; s < 16; s += 1) {
      const t = b0 + s * six + hum();
      const acc = caixaAccents.has(s) ? 0.55 : 0.18;
      L.add(t, 0.07, (x) => (snareBp(N()) * 1.6 + Math.sin(2 * Math.PI * 210 * x) * 0.2) * Math.exp(-x * 55) * acc);
      L.add(t, 0.05, (x) => shakerHp(N()) * Math.exp(-x * 70) * (s % 2 ? 0.16 : 0.08));
    }
    for (const s of tamborim) {
      if (bar % 2 === 1 && s === 14) continue;
      L.add(b0 + s * six + hum(), 0.05, (x) => Math.sin(2 * Math.PI * 2300 * x) * Math.exp(-x * 90) * 0.35);
    }
    for (const [s, hi] of agogo) {
      const f = hi ? 1320 : 880;
      L.add(b0 + s * six + hum(), 0.25, (x) => (Math.sin(2 * Math.PI * f * x) + 0.4 * Math.sin(2 * Math.PI * f * 2.76 * x)) * Math.exp(-x * 14) * 0.14);
    }
  }
  return L.finish();
}

/** New York: a dusty boom-bap beat (92 BPM, swung) with sub bass and electric-piano chords. */
function boomBap(rng, N) {
  const six = 60 / 92 / 4;
  const swing = (s) => s * six + (s % 2 ? six * 0.22 : 0);
  const L = loop(six * 64);
  const D = drums(N);
  // Am7 | Fmaj7 | Dm7 | E7
  const chords = [[57, 60, 64, 67], [53, 57, 60, 64], [50, 53, 57, 60], [52, 56, 59, 62]];
  const roots = [33, 29, 26, 28];
  const kicks = [[0, 7, 10], [0, 3, 10, 13], [0, 7, 10], [0, 3, 8, 10]];
  const crackle = biquad('hp', 2500, 0.7);
  for (let bar = 0; bar < 4; bar += 1) {
    const b0 = bar * 16 * six;
    for (const s of kicks[bar]) L.add(b0 + swing(s), 0.4, D.kick(s ? 0.8 : 1, 9));
    for (const s of [4, 12]) L.add(b0 + swing(s), 0.3, D.snare(0.75, 180));
    if (bar === 3) L.add(b0 + swing(15), 0.15, D.snare(0.25, 200));
    for (let s = 0; s < 16; s += 2) L.add(b0 + swing(s), 0.06, D.hat(s % 4 ? 0.22 : 0.32));
    if (bar % 2) L.add(b0 + swing(11), 0.05, D.hat(0.12));
    const f = midi(roots[bar]);
    for (const s of kicks[bar]) {
      const dur = 0.5;
      L.add(b0 + swing(s), dur, (x) => Math.tanh(Math.sin(2 * Math.PI * f * 2 * x) * 1.6) * Math.min(1, x / 0.01) * Math.min(1, (dur - x) / 0.06) * 0.5);
    }
    // Chord on the one, a pushed stab before the next bar.
    for (const m of chords[bar]) L.add(b0 + swing(0) + 0.012 * (m % 3), 1.6, epiano(midi(m), 0.16));
    for (const m of chords[(bar + 1) % 4]) L.add(b0 + swing(14), 0.5, epiano(midi(m), 0.08));
  }
  // Vinyl dust.
  L.add(0, L.out.length / SR, () => (rng() < 0.0009 ? (rng() - 0.5) * 3 : 0) + crackle(N()) * 0.012);
  return L.finish();
}

/** London: a UK garage 2-step (132 BPM): skipping kicks, shuffled hats, a wobbling bass and organ stabs. */
function twoStep(rng, N) {
  const six = 60 / 132 / 4;
  const swing = (s) => s * six + (s % 2 ? six * 0.28 : 0);
  const L = loop(six * 128);
  const D = drums(N);
  // Fm9 | Fm9 | Dbmaj7 | Eb6
  const roots = [29, 29, 25, 27];
  const chords = [[56, 60, 63, 67], [56, 60, 63, 67], [53, 56, 60, 63], [55, 58, 60, 63]];
  for (let bar = 0; bar < 8; bar += 1) {
    const b0 = bar * 16 * six;
    const ci = Math.floor(bar / 2) % 4;
    for (const s of bar % 2 ? [0, 9, 11] : [0, 10]) L.add(b0 + swing(s), 0.35, D.kick(0.9, 10));
    for (const s of [4, 12]) {
      L.add(b0 + swing(s), 0.25, D.snare(0.55, 230));
      L.add(b0 + swing(s), 0.25, D.clap(0.35));
    }
    for (let s = 0; s < 16; s += 1) {
      const off = s % 4 === 2;
      L.add(b0 + swing(s), off ? 0.18 : 0.05, D.hat(off ? 0.2 : s % 2 ? 0.09 : 0.05, off));
    }
    // Bass: two detuned saws through a wobbling filter.
    const f = midi(roots[ci] + 12);
    for (const [s, len] of [[0, 5], [6, 3], [10, 4]]) {
      const dur = len * six;
      const lp = biquad('lp', 380, 1.6);
      L.add(b0 + swing(s), dur, (x) => {
        const a = ((f * x) % 1) * 2 - 1;
        const b = ((f * 1.007 * x) % 1) * 2 - 1;
        return Math.tanh(lp((a + b) * 0.5) * 2.2) * Math.min(1, x / 0.01) * Math.min(1, (dur - x) / 0.03) * 0.42;
      });
    }
    // Short organ stabs on the offbeats.
    for (const s of [3, 7, 13]) {
      for (const m of chords[ci]) {
        const fm = midi(m);
        L.add(b0 + swing(s), 0.14, (x) => (Math.sin(2 * Math.PI * fm * x) + 0.5 * Math.sin(4 * Math.PI * fm * x) + 0.25 * Math.sin(6 * Math.PI * fm * x)) * Math.exp(-x * 16) * 0.07);
      }
    }
  }
  return L.finish();
}

/** Tokyo: bright night-drive electronica (118 BPM): four on the floor, octave bass, a square-wave arpeggio and a pad. */
function neon(rng, N) {
  const six = 60 / 118 / 4;
  const L = loop(six * 64);
  const D = drums(N);
  // Fmaj7 | Em7 | Dm7 | Cmaj7 (IV – iii – ii – I)
  const chords = [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]];
  for (let bar = 0; bar < 4; bar += 1) {
    const b0 = bar * 16 * six;
    const ch = chords[bar];
    for (let s = 0; s < 16; s += 4) L.add(b0 + s * six, 0.35, D.kick(0.95, 11));
    for (const s of [4, 12]) L.add(b0 + s * six, 0.25, D.clap(0.45));
    for (let s = 0; s < 16; s += 1) L.add(b0 + s * six, s % 4 === 2 ? 0.16 : 0.04, D.hat(s % 4 === 2 ? 0.22 : 0.06, s % 4 === 2));
    // Octave-jumping eighth-note bass on the root.
    const root = ch[0] - 24;
    for (let s = 0; s < 16; s += 2) {
      const f = midi(root + (s % 4 ? 12 : 0));
      L.add(b0 + s * six, six * 1.8, sawNote(f, six * 1.8, 700, 0.32));
    }
    // Arpeggio up and down the chord, an octave above.
    const arp = [0, 1, 2, 3, 2, 1, 2, 3];
    for (let s = 0; s < 16; s += 1) {
      const f = midi(ch[arp[s % 8]] + 12);
      const dur = six * 0.9;
      const lp = biquad('lp', 3200, 0.8);
      L.add(b0 + s * six, dur, (x) => lp(Math.sign(Math.sin(2 * Math.PI * f * x))) * Math.exp(-x * 9) * Math.min(1, (dur - x) / 0.01) * 0.07);
    }
    // Soft pad: slow attack, detuned saws, dark filter.
    const barLen = 16 * six;
    for (const m of ch) {
      const pad = sawNote(midi(m), barLen, 1100, 0.05, 0.006);
      L.add(b0, barLen, (x) => pad(x) * Math.min(1, x / 0.35));
    }
  }
  return L.finish();
}

/** Barcelona: a rumba (110 BPM) on nylon guitar with palmas and cajón, Andalusian cadence. */
function rumba(rng, N) {
  const six = 60 / 110 / 4;
  const L = loop(six * 64);
  const D = drums(N);
  // Am | G | F | E
  const chords = [[45, 52, 57, 60, 64], [43, 47, 50, 55, 59], [41, 48, 53, 57, 60], [40, 47, 52, 56, 59, 64]];
  const cache = new Map();
  const string = (m) => {
    if (!cache.has(m)) cache.set(m, pluck(midi(m), 0.9, rng, 0.45));
    return cache.get(m);
  };
  const muteBp = biquad('bp', 900, 1.2);
  // Down / up strums, with muted chucks on 2 and 4.
  const pattern = [[0, 'd'], [3, 'u'], [4, 'x'], [6, 'u'], [8, 'd'], [10, 'u'], [12, 'x'], [14, 'u']];
  for (let bar = 0; bar < 4; bar += 1) {
    const b0 = bar * 16 * six;
    const ch = chords[bar];
    for (const [s, kind] of pattern) {
      const t = b0 + s * six;
      if (kind === 'x') {
        L.add(t, 0.06, (x) => muteBp(N()) * Math.exp(-x * 60) * 0.5);
        continue;
      }
      const notes = kind === 'd' ? ch : [...ch].reverse().slice(0, 4);
      notes.forEach((m, i) => L.addBuf(t + i * 0.011, string(m), (kind === 'd' ? 0.34 : 0.22) * (0.9 + rng() * 0.2)));
    }
    // Palmas: on the backbeats, lighter on the offbeats.
    for (const s of [4, 12]) L.add(b0 + s * six, 0.15, D.clap(0.55));
    for (const s of [2, 6, 10, 14]) L.add(b0 + s * six, 0.1, D.clap(0.2));
    // Cajón: bass tone and slaps.
    for (const s of [0, 7, 8]) L.add(b0 + s * six, 0.3, (x) => Math.sin(2 * Math.PI * (75 + 40 * Math.exp(-x * 30)) * x) * Math.exp(-x * 13) * 0.7);
    for (const s of [4, 12]) L.add(b0 + s * six, 0.12, D.snare(0.3, 320));
  }
  return L.finish();
}

const LOOPS = { brazil: batucada, newyork: boomBap, london: twoStep, tokyo: neon, barcelona: rumba };

/** The court's music loop as raw samples at SR. */
export function venueMusic(id, rng) {
  return (LOOPS[id] ?? batucada)(rng, noiseGen(rng));
}

// ------------------------------------------------------------------ city sounds

/** Occasional far-off sounds that place each court: one-shot buffers. */
export function venueSounds(id, rng) {
  const N = noiseGen(rng);
  switch (id) {
    case 'newyork': {
      // A distant siren wailing past.
      const lp = biquad('lp', 1800, 0.7);
      let ph = 0;
      return [make(7, (t) => {
        const f = 760 + 380 * Math.sin(2 * Math.PI * 0.33 * t - Math.PI / 2);
        ph += f / SR;
        const env = Math.sin(Math.PI * (t / 7)) ** 2;
        return lp(Math.sin(2 * Math.PI * ph) + 0.3 * Math.sin(4 * Math.PI * ph)) * env * 0.6;
      })];
    }
    case 'london': {
      // A train crossing the arches: rumble swelling and fading, wheels over the rail joints.
      const lp = biquad('lp', 180, 0.8);
      const bp = biquad('bp', 1600, 3);
      return [make(9, (t) => {
        const env = Math.sin(Math.PI * (t / 9)) ** 1.5;
        let s = lp(N()) * 2.2 * env;
        // Bogies: pairs of clacks every 0.62 s.
        const c = t % 0.62;
        for (const at of [0, 0.09]) if (c > at && c < at + 0.04) s += Math.sin(2 * Math.PI * 140 * (c - at)) * Math.exp(-(c - at) * 90) * env * 0.9;
        s += bp(N()) * env * 0.05 * (0.5 + 0.5 * Math.sin(t * 1.3));
        return s;
      })];
    }
    case 'tokyo': {
      // A pedestrian crossing signal: little two-note chirps.
      return [make(4.2, (t) => {
        const c = t % 0.6;
        const chirp = c < 0.11 ? Math.sin(2 * Math.PI * (2600 - 900 * (c / 0.11)) * c) : c > 0.15 && c < 0.24 ? Math.sin(2 * Math.PI * (2000 + 600 * ((c - 0.15) / 0.09)) * (c - 0.15)) : 0;
        return chirp * Math.min(1, t / 0.2) * Math.min(1, (4.2 - t) / 0.4) * 0.5;
      })];
    }
    case 'barcelona': {
      // Church bells striking the hour, three strokes.
      const f = 330;
      const partials = [[f * 0.5, 0.5, 0.5], [f, 1, 0.9], [f * 1.19, 0.45, 1.2], [f * 1.5, 0.35, 1.4], [f * 2, 0.4, 1.8], [f * 2.61, 0.2, 2.5]];
      return [make(8, (t) => {
        let s = 0;
        for (let k = 0; k < 3; k += 1) {
          const x = t - k * 2.1;
          if (x > 0) s += modes(x, partials) * 0.55;
        }
        return s;
      })];
    }
    default: {
      // Rio: a moped buzzing up the hill.
      const lp = biquad('lp', 1400, 0.8);
      return [make(5, (t) => {
        const env = Math.sin(Math.PI * (t / 5)) ** 2;
        const f = 95 + 25 * Math.sin(t * 0.9) + 8 * Math.sin(t * 7);
        return lp((((f * t) % 1) * 2 - 1)) * env * 0.5;
      })];
    }
  }
}
