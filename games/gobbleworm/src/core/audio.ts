/** Fully synthesized audio: no downloads, no licensing. */
let ctx: AudioContext | null = null;
let master: GainNode, sfx: GainNode, music: GainNode, rumble: GainNode, rumbleF: BiquadFilterNode;
let noise: AudioBuffer;
let userMute = false, portalMute = false, adMute = false, hidden = false;
let last: Record<string, number> = {};

export function setMute(o: { user?: boolean; portal?: boolean; ad?: boolean; hidden?: boolean }): void {
  if (o.user !== undefined) userMute = o.user;
  if (o.portal !== undefined) portalMute = o.portal;
  if (o.ad !== undefined) adMute = o.ad;
  if (o.hidden !== undefined) hidden = o.hidden;
  if (ctx) master.gain.setTargetAtTime(userMute || portalMute || adMute || hidden ? 0 : 0.8, ctx.currentTime, 0.02);
}
export const isUserMuted = (): boolean => userMute;

export function unlock(): void {
  if (ctx) { if (ctx.state !== 'running') void ctx.resume(); return; }
  try { ctx = new AudioContext(); } catch { return; }
  const c = ctx;
  master = c.createGain(); master.gain.value = 0;
  const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 5;
  master.connect(comp).connect(c.destination);
  sfx = c.createGain(); sfx.gain.value = 0.75; sfx.connect(master);
  music = c.createGain(); music.gain.value = 0.26; music.connect(master);
  noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const n = c.createBufferSource(); n.buffer = noise; n.loop = true;
  rumbleF = c.createBiquadFilter(); rumbleF.type = 'lowpass'; rumbleF.frequency.value = 120;
  rumble = c.createGain(); rumble.gain.value = 0;
  n.connect(rumbleF).connect(rumble).connect(sfx); n.start();
  setMute({});
  nextT = c.currentTime + 0.1;
  setInterval(schedule, 60);
}

function tone(f0: number, f1: number, dur: number, vol: number, type: OscillatorType = 'sine', at = 0, out: AudioNode = sfx): void {
  if (!ctx) return;
  const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.02);
}
function burst(freq: number, f1: number, dur: number, vol: number, type: BiquadFilterType = 'bandpass', at = 0, q = 1): void {
  if (!ctx) return;
  const t = ctx.currentTime + at, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noise; f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(sfx); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
}
function limit(k: string, gap: number): boolean {
  if (!ctx || ctx.state !== 'running') return false;
  if (ctx.currentTime - (last[k] ?? -9) < gap) return false;
  last[k] = ctx.currentTime; return true;
}
const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
const hz = (m: number): number => 440 * 2 ** ((m - 69) / 12);

export const play = {
  chomp(combo: number): void {
    if (!limit('chomp', 0.045)) return;
    const v = 0.95 + Math.random() * 0.1;
    tone(320 * v, 110, 0.09, 0.3, 'triangle'); burst(1500 * v, 400, 0.06, 0.2);
    if (limit('coin', 0.07)) tone(hz(72 + PENTA[Math.min(10, combo >> 2)]), hz(72 + PENTA[Math.min(10, combo >> 2)]), 0.14, 0.12, 'square', 0.02);
  },
  gnaw(): void { if (limit('gnaw', 0.16)) burst(500 + Math.random() * 300, 180, 0.09, 0.3, 'bandpass', 0, 2); },
  crunch(big: number): void {
    if (!limit('crunch', 0.08)) return;
    burst(900, 80, 0.35 + big * 0.35, 0.5, 'lowpass'); tone(130 - big * 50, 36, 0.4 + big * 0.4, 0.6);
    for (let i = 0; i < 4; i++) burst(1800 - i * 300, 400, 0.06, 0.18, 'bandpass', 0.05 + i * 0.06, 3);
  },
  leap(): void { burst(300, 2200, 0.32, 0.35, 'bandpass', 0, 1.4); tone(140, 420, 0.28, 0.28, 'triangle'); },
  land(p: number): void { tone(110, 30, 0.45, 0.8); burst(500, 60, 0.4, 0.45 + p * 0.1, 'lowpass'); },
  grow(): void { [0, 4, 7, 12, 16].forEach((n, i) => tone(hz(64 + n), hz(64 + n), 0.22, 0.2, 'square', i * 0.06)); },
  power(): void { [0, 7, 12, 19].forEach((n, i) => tone(hz(67 + n), hz(67 + n), 0.16, 0.18, 'sawtooth', i * 0.045)); },
  star(): void { [0, 4, 7, 11, 14].forEach((n, i) => tone(hz(79 + n), hz(79 + n), 0.3, 0.16, 'sine', i * 0.07)); },
  hurt(): void { tone(260, 70, 0.35, 0.4, 'sawtooth'); burst(700, 100, 0.3, 0.5, 'lowpass'); },
  warn(): void { if (limit('warn', 0.3)) tone(880, 660, 0.16, 0.1, 'square'); },
  tick(): void { if (limit('tick', 0.5)) tone(1100, 1000, 0.06, 0.16, 'square'); },
  click(): void { tone(520, 760, 0.07, 0.2, 'triangle'); },
  buy(): void { [0, 5, 12].forEach((n, i) => tone(hz(69 + n), hz(69 + n), 0.13, 0.2, 'triangle', i * 0.05)); },
  deny(): void { tone(190, 140, 0.14, 0.2, 'square'); },
  over(): void { [12, 9, 5, 0].forEach((n, i) => tone(hz(57 + n), hz(57 + n), 0.3, 0.22, 'triangle', i * 0.13)); tone(95, 58, 0.5, 0.35, 'sawtooth', 0.6); },
  win(): void { [0, 4, 7, 12, 7, 12, 16, 19].forEach((n, i) => tone(hz(60 + n), hz(60 + n), 0.3, 0.22, 'square', i * 0.09)); },
};
export function setRumble(v: number, size: number): void {
  if (!ctx) return;
  rumble.gain.setTargetAtTime(v * 0.42, ctx.currentTime, 0.08);
  rumbleF.frequency.setTargetAtTime(170 - size * 12, ctx.currentTime, 0.2);
}

// --- generative marimba groove ---------------------------------------------
let nextT = 0, step = 0, intense = 0;
export function setIntensity(v: number): void { intense = v; }
const CHORDS = [[48, 60, 64, 67], [45, 57, 60, 64], [41, 57, 60, 65], [43, 59, 62, 67]];
const MEL = [7, -1, 9, 7, -1, 4, -1, 2, 4, -1, 7, -1, 12, 9, -1, 7, 4, -1, 2, 4, -1, 0, -1, 2, 4, 7, -1, 9, 7, -1, -1, -1];
function schedule(): void {
  if (!ctx || ctx.state !== 'running') { if (ctx) nextT = ctx.currentTime + 0.1; return; }
  if (nextT < ctx.currentTime - 0.5) nextT = ctx.currentTime + 0.05;
  const dt = 60 / (intense ? 118 : 100) / 4;
  while (nextT < ctx.currentTime + 0.2) {
    const at = Math.max(0, nextT - ctx.currentTime), bar = CHORDS[(step >> 4) % 4], i = step % 16;
    if (i % 8 === 0 || i === 6 || i === 11) tone(hz(bar[0] - 12), hz(bar[0] - 12), 0.22, 0.55, 'triangle', at, music);
    if (i % 4 === 2) for (const n of bar.slice(1)) tone(hz(n), hz(n), 0.12, 0.13, 'triangle', at, music);
    const m = MEL[step % 32];
    if (m >= 0 && (intense || (step >> 5) % 2 === 0)) tone(hz(72 + m), hz(72 + m), 0.2, 0.26, 'sine', at, music);
    if (intense && i % 4 === 0) tone(120, 42, 0.12, 0.6, 'sine', at, music);
    step++; nextT += dt;
  }
}
