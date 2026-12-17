/**
 * Procedural Web Audio: everything is synthesized at runtime (no audio files). Separate buses
 * for music, effects and ambience. The context only starts after a user gesture (autoplay rules).
 */
export class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private musicBus!: GainNode;
  private sfxBus!: GainNode;
  private ambBus!: GainNode;
  private noise!: AudioBuffer;
  private vol = { music: 0.45, sfx: 0.8, ambience: 0.6 };
  private muted = false;
  private externalMute = false;
  private paused = false;
  // ambience
  private hum: { src: AudioBufferSourceNode; filter: BiquadFilterNode; gain: GainNode } | null = null;
  private rainN: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private crowd: { src: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode } | null = null;
  private engineOsc: { osc: OscillatorNode; osc2: OscillatorNode; gain: GainNode; filter: BiquadFilterNode } | null = null;
  private sirens = new Map<number, { osc: OscillatorNode; lfo: OscillatorNode; lfoGain: GainNode; gain: GainNode; pan: StereoPannerNode; kind: string }>();
  private recentHonks: number[] = [];
  private music: { timer: number; step: number; next: number; playing: boolean } = { timer: 0, step: 0, next: 0, playing: false };
  private birdT = 2;
  theme = 'suburb';

  /** Must be called from a user gesture handler. */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      const c = this.ctx;
      this.master = c.createGain();
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 4;
      this.master.connect(comp).connect(c.destination);
      this.musicBus = c.createGain();
      this.sfxBus = c.createGain();
      this.ambBus = c.createGain();
      this.musicBus.connect(this.master);
      this.sfxBus.connect(this.master);
      this.ambBus.connect(this.master);
      const len = c.sampleRate * 2;
      this.noise = c.createBuffer(1, len, c.sampleRate);
      const d = this.noise.getChannelData(0);
      let b = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b = 0.98 * b + 0.02 * w; // mix of white + brown-ish
        d[i] = w * 0.6 + b * 3;
      }
      this.applyVolumes();
      this.startAmbience();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  get ready() { return !!this.ctx && this.ctx.state === 'running'; }

  setVolumes(music: number, sfx: number, ambience: number) {
    this.vol = { music, sfx, ambience };
    this.applyVolumes();
  }

  /** Platform mute (CrazyGames settings) or ad playback. */
  setExternalMute(m: boolean) {
    this.externalMute = m;
    this.applyVolumes();
  }

  setPaused(p: boolean) {
    this.paused = p;
    this.applyVolumes();
  }

  private applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const m = this.muted || this.externalMute ? 0 : 1;
    this.master.gain.setTargetAtTime(m, t, 0.05);
    this.musicBus.gain.setTargetAtTime(this.vol.music * 0.5, t, 0.1);
    this.sfxBus.gain.setTargetAtTime(this.vol.sfx * (this.paused ? 0.25 : 1), t, 0.05);
    this.ambBus.gain.setTargetAtTime(this.vol.ambience * (this.paused ? 0.3 : 1), t, 0.1);
  }

  private noiseSrc(loop = false): AudioBufferSourceNode {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise;
    s.loop = loop;
    if (loop) s.loopStart = Math.random();
    return s;
  }

  private startAmbience() {
    const c = this.ctx!;
    // traffic hum: low-passed noise
    {
      const src = this.noiseSrc(true);
      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 260;
      const gain = c.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(this.ambBus);
      src.start();
      this.hum = { src, filter, gain };
    }
    // idling engines chorus
    {
      const osc = c.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 42;
      const osc2 = c.createOscillator();
      osc2.type = 'sawtooth';
      osc2.frequency.value = 47.5;
      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 180;
      const gain = c.createGain();
      gain.gain.value = 0;
      osc.connect(filter);
      osc2.connect(filter);
      filter.connect(gain).connect(this.ambBus);
      osc.start();
      osc2.start();
      this.engineOsc = { osc, osc2, gain, filter };
    }
    // rain
    {
      const src = this.noiseSrc(true);
      const f = c.createBiquadFilter();
      f.type = 'highpass';
      f.frequency.value = 1400;
      const gain = c.createGain();
      gain.gain.value = 0;
      src.connect(f).connect(gain).connect(this.ambBus);
      src.start();
      this.rainN = { src, gain };
    }
    // crowd murmur: band-passed noise with slow wobble
    {
      const src = this.noiseSrc(true);
      const filter = c.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 520;
      filter.Q.value = 0.8;
      const gain = c.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(this.ambBus);
      src.start();
      this.crowd = { src, gain, filter };
    }
  }

  /** Per-frame ambience mix from what's on screen. */
  updateAmbience(dt: number, p: { moving: number; idle: number; rain: number; peds: number; zoom: number }) {
    if (!this.ctx || !this.hum) return;
    const t = this.ctx.currentTime;
    const zoomF = Math.max(0.35, Math.min(1.2, 30 / p.zoom));
    this.hum.gain.gain.setTargetAtTime(Math.min(0.5, 0.04 + p.moving * 0.012) * zoomF, t, 0.3);
    this.hum.filter.frequency.setTargetAtTime(180 + Math.min(500, p.moving * 12), t, 0.4);
    if (this.engineOsc) {
      this.engineOsc.gain.gain.setTargetAtTime(Math.min(0.12, p.idle * 0.006) * zoomF, t, 0.3);
      this.engineOsc.osc.frequency.setTargetAtTime(38 + Math.min(20, p.moving * 0.4), t, 0.5);
      this.engineOsc.osc2.frequency.setTargetAtTime(43.5 + Math.min(22, p.moving * 0.45), t, 0.5);
    }
    this.rainN?.gain.gain.setTargetAtTime(p.rain * 0.35, t, 0.5);
    if (this.crowd) {
      this.crowd.gain.gain.setTargetAtTime(Math.min(0.12, p.peds * 0.004) * zoomF, t, 0.5);
      this.crowd.filter.frequency.setTargetAtTime(480 + Math.sin(t * 0.7) * 120, t, 0.3);
    }
    // birdsong in leafy themes
    this.birdT -= dt;
    if (this.birdT <= 0 && p.rain < 0.2 && (this.theme === 'suburb' || this.theme === 'school' || this.theme === 'commuter')) {
      this.birdT = 3 + Math.random() * 6;
      this.chirp();
    }
  }

  private env(g: GainNode, t: number, a: number, peak: number, d: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  private out(pan = 0, bus: AudioNode = this.sfxBus): AudioNode {
    const c = this.ctx!;
    if (!pan) return bus;
    const p = c.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    p.connect(bus);
    return p;
  }

  private tone(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, pan = 0, delay = 0, bus?: AudioNode) {
    if (!this.ctx) return;
    const c = this.ctx;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = c.createGain();
    this.env(g, t, 0.008, vol, dur);
    o.connect(g).connect(this.out(pan, bus));
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private burst(dur: number, vol: number, f: number, q: number, type: BiquadFilterType, pan = 0, delay = 0, sweepTo?: number) {
    if (!this.ctx) return;
    const c = this.ctx;
    const t = c.currentTime + delay;
    const s = this.noiseSrc();
    const fl = c.createBiquadFilter();
    fl.type = type;
    fl.frequency.setValueAtTime(f, t);
    if (sweepTo) fl.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    fl.Q.value = q;
    const g = c.createGain();
    this.env(g, t, 0.005, vol, dur);
    s.connect(fl).connect(g).connect(this.out(pan));
    s.start(t, Math.random());
    s.stop(t + dur + 0.05);
  }

  // ------------------------------------------------------------------ one-shots
  uiClick() { this.tone('triangle', 900, 600, 0.06, 0.12); }
  uiHover() { this.tone('sine', 1300, 1300, 0.03, 0.03); }
  uiBack() { this.tone('triangle', 600, 380, 0.08, 0.1); }
  error() { this.tone('square', 200, 150, 0.15, 0.06); }

  /** Relay click of a traffic light changing; pitch encodes the new state. */
  lightSwitch(state: 'red' | 'yellow' | 'green', pan = 0) {
    this.burst(0.03, 0.25, 2400, 2, 'bandpass', pan);
    const f = state === 'green' ? 880 : state === 'yellow' ? 660 : 440;
    this.tone('sine', f, f, 0.09, 0.08, pan, 0.02);
    if (state === 'green') this.tone('sine', f * 1.5, f * 1.5, 0.1, 0.05, pan, 0.07);
  }

  honk(vol: number, pan: number, pitch = 1) {
    if (!this.ctx || vol < 0.04) return;
    const now = this.ctx.currentTime;
    this.recentHonks = this.recentHonks.filter((t) => now - t < 2.5);
    if (this.recentHonks.length >= 3) return; // no honk spam
    this.recentHonks.push(now);
    const dur = 0.18 + Math.random() * 0.25;
    const f = 380 * pitch;
    this.tone('square', f, f, dur, 0.05 * vol, pan);
    this.tone('square', f * 1.26, f * 1.26, dur, 0.04 * vol, pan);
    if (Math.random() < 0.3) { this.tone('square', f, f, 0.14, 0.05 * vol, pan, dur + 0.08); this.tone('square', f * 1.26, f * 1.26, 0.14, 0.04 * vol, pan, dur + 0.08); }
  }

  skid(vol: number, pan: number) {
    if (vol < 0.05) return;
    this.burst(0.5, 0.14 * vol, 2800, 6, 'bandpass', pan, 0, 1800);
  }

  brake(vol: number, pan: number) {
    if (vol < 0.05) return;
    this.burst(0.25, 0.05 * vol, 3500, 9, 'bandpass', pan, 0, 3000);
  }

  crash(intensity: number, vol: number, pan: number) {
    if (!this.ctx || vol < 0.03) return;
    const k = Math.min(1.5, intensity / 8);
    this.burst(0.35 + k * 0.4, 0.55 * vol * (0.5 + k), 900, 0.7, 'lowpass', pan, 0, 120);
    this.burst(0.12, 0.4 * vol, 3200, 1.2, 'bandpass', pan);
    this.tone('sine', 110, 40, 0.3, 0.45 * vol * (0.5 + k), pan);
    // glass tinkles and a metallic ring
    for (let i = 0; i < 3 + Math.round(k * 4); i++) this.tone('sine', 2400 + Math.random() * 2400, 2000, 0.08, 0.035 * vol, pan, 0.05 + Math.random() * 0.35);
    this.tone('triangle', 520, 470, 0.6, 0.05 * vol, pan, 0.02);
  }

  delivered(pitchStep = 0) {
    const f = 660 * Math.pow(2, (pitchStep % 5) / 12);
    this.tone('triangle', f, f, 0.08, 0.05);
    this.tone('sine', f * 2, f * 2, 0.08, 0.025, 0, 0.04);
  }

  coin() {
    this.tone('square', 988, 988, 0.06, 0.04);
    this.tone('square', 1319, 1319, 0.14, 0.04, 0, 0.06);
  }

  warning() {
    this.tone('triangle', 740, 740, 0.12, 0.09);
    this.tone('triangle', 554, 554, 0.18, 0.09, 0, 0.14);
  }

  objective() {
    [523, 659, 784, 1047].forEach((f, i) => this.tone('triangle', f, f, 0.16, 0.08, 0, i * 0.08));
  }

  levelComplete() {
    [523, 659, 784, 1047, 784, 1047].forEach((f, i) => this.tone('triangle', f, f, 0.22, 0.09, 0, i * 0.11));
    [262, 330, 392].forEach((f) => this.tone('sine', f, f, 1.0, 0.05, 0, 0.55));
  }

  fail() {
    [392, 370, 349, 262].forEach((f, i) => this.tone('triangle', f, f * 0.98, 0.3, 0.08, 0, i * 0.2));
  }

  star(i: number) {
    const f = 784 * Math.pow(2, i * 4 / 12);
    this.tone('triangle', f, f, 0.25, 0.1);
    this.tone('sine', f * 2, f * 2, 0.3, 0.04, 0, 0.05);
  }

  pedYelp(pan: number, vol: number) {
    if (vol < 0.05) return;
    this.tone('sine', 700, 1100, 0.12, 0.06 * vol, pan);
    this.tone('sine', 1000, 600, 0.12, 0.05 * vol, pan, 0.13);
  }

  quack(pan: number) {
    this.burst(0.08, 0.15, 900, 4, 'bandpass', pan);
    this.tone('sawtooth', 520, 380, 0.09, 0.04, pan);
  }

  whoosh() { this.burst(0.4, 0.12, 400, 1, 'bandpass', 0, 0, 2000); }

  combo(n: number) {
    const f = 440 * Math.pow(2, Math.min(n, 12) / 12);
    this.tone('square', f, f * 1.5, 0.12, 0.05);
  }

  private chirp() {
    const base = 2600 + Math.random() * 1600;
    const n = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) this.tone('sine', base, base * 1.35, 0.07, 0.012, (Math.random() - 0.5) * 1.2, i * 0.11, this.ambBus);
  }

  // ------------------------------------------------------------------ sirens
  /** Keeps up to two positional siren voices for the nearest emergency vehicles. */
  updateSirens(list: { id: number; vol: number; pan: number; kind: string }[]) {
    if (!this.ctx) return;
    const c = this.ctx;
    const keep = new Set<number>();
    const sorted = list.filter((s) => s.vol > 0.03).sort((a, b) => b.vol - a.vol).slice(0, 2);
    for (const s of sorted) {
      keep.add(s.id);
      let v = this.sirens.get(s.id);
      if (!v) {
        const osc = c.createOscillator();
        osc.type = s.kind === 'police' ? 'square' : 'triangle';
        osc.frequency.value = 800;
        const lfo = c.createOscillator();
        lfo.frequency.value = s.kind === 'police' ? 4 : s.kind === 'firetruck' ? 0.35 : 0.9;
        if (s.kind === 'ambulance') lfo.type = 'square';
        const lfoGain = c.createGain();
        lfoGain.gain.value = s.kind === 'firetruck' ? 320 : 260;
        lfo.connect(lfoGain).connect(osc.frequency);
        const gain = c.createGain();
        gain.gain.value = 0;
        const pan = c.createStereoPanner();
        const f = c.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = 2400;
        osc.connect(f).connect(gain).connect(pan).connect(this.sfxBus);
        osc.start();
        lfo.start();
        v = { osc, lfo, lfoGain, gain, pan, kind: s.kind };
        this.sirens.set(s.id, v);
      }
      v.gain.gain.setTargetAtTime(0.045 * s.vol, c.currentTime, 0.15);
      v.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, s.pan)), c.currentTime, 0.1);
    }
    for (const [id, v] of this.sirens) {
      if (keep.has(id)) continue;
      v.gain.gain.setTargetAtTime(0, c.currentTime, 0.2);
      const t = c.currentTime + 0.8;
      v.osc.stop(t);
      v.lfo.stop(t);
      this.sirens.delete(id);
    }
  }

  // ------------------------------------------------------------------ music
  /** Lightweight generative groove: electric-piano chords, bass and soft drums. */
  startMusic() {
    if (!this.ctx || this.music.playing) return;
    this.music.playing = true;
    this.music.step = 0;
    this.music.next = this.ctx.currentTime + 0.1;
    this.music.timer = window.setInterval(() => this.scheduleMusic(), 90);
  }

  stopMusic() {
    if (!this.music.playing) return;
    this.music.playing = false;
    clearInterval(this.music.timer);
  }

  private scheduleMusic() {
    if (!this.ctx) return;
    const c = this.ctx;
    const bpm = 96;
    const stepDur = 60 / bpm / 2; // eighth notes
    const chords = [[60, 64, 67, 71], [57, 60, 64, 67], [62, 65, 69, 72], [55, 59, 62, 65]];
    const bass = [36, 33, 38, 31];
    while (this.music.next < c.currentTime + 0.25) {
      const t = this.music.next;
      const s = this.music.step;
      const bar = Math.floor(s / 8) % 4;
      const beat = s % 8;
      const mf = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
      if (beat === 0 || beat === 3 || beat === 6) {
        for (const m of chords[bar]) this.musicNote(mf(m), t, beat === 0 ? 0.9 : 0.35, beat === 0 ? 0.018 : 0.01);
      }
      if (beat === 0 || beat === 4 || (beat === 7 && bar % 2)) this.bassNote(mf(bass[bar] + (beat === 7 ? 7 : 0)), t, stepDur * 1.8);
      if (beat % 2 === 1) this.hat(t, beat === 3 || beat === 7 ? 0.02 : 0.012);
      if (beat === 0 || beat === 4) this.kick(t);
      if (beat === 4) this.snare(t);
      if (Math.random() < 0.18 && beat % 2 === 0) this.musicNote(mf(chords[bar][Math.floor(Math.random() * 4)] + 12), t, 0.3, 0.012);
      this.music.next += stepDur;
      this.music.step++;
    }
  }

  private musicNote(f: number, t: number, dur: number, vol: number) {
    const c = this.ctx!;
    const o = c.createOscillator();
    o.type = 'triangle';
    o.frequency.value = f;
    const o2 = c.createOscillator();
    o2.type = 'sine';
    o2.frequency.value = f * 2.001;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const fl = c.createBiquadFilter();
    fl.type = 'lowpass';
    fl.frequency.value = 2200;
    o.connect(fl);
    o2.connect(fl);
    fl.connect(g).connect(this.musicBus);
    o.start(t); o2.start(t);
    o.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
  }

  private bassNote(f: number, t: number, dur: number) {
    const c = this.ctx!;
    const o = c.createOscillator();
    o.type = 'triangle';
    o.frequency.value = f;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.07, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.musicBus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private hat(t: number, vol: number) {
    const c = this.ctx!;
    const s = this.noiseSrc();
    const f = c.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 7000;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    s.connect(f).connect(g).connect(this.musicBus);
    s.start(t, Math.random());
    s.stop(t + 0.08);
  }

  private kick(t: number) {
    const c = this.ctx!;
    const o = c.createOscillator();
    o.frequency.setValueAtTime(120, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    const g = c.createGain();
    g.gain.setValueAtTime(0.12, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    o.connect(g).connect(this.musicBus);
    o.start(t);
    o.stop(t + 0.2);
  }

  private snare(t: number) {
    const c = this.ctx!;
    const s = this.noiseSrc();
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1800;
    const g = c.createGain();
    g.gain.setValueAtTime(0.035, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    s.connect(f).connect(g).connect(this.musicBus);
    s.start(t, Math.random());
    s.stop(t + 0.15);
  }

  dispose() {
    this.stopMusic();
    void this.ctx?.close();
    this.ctx = null;
  }
}
