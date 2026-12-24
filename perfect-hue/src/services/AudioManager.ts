/**
 * Procedural ASMR audio built entirely with the Web Audio API (no audio files,
 * no network). Every one-shot gets small random pitch/level/timbre variation so
 * repeated actions never sound identical. Separate music and SFX buses, a soft
 * generated-impulse reverb, autoplay-safe unlock, and global mute for ads,
 * hidden tabs and the CrazyGames `muteAudio` setting.
 */

type MusicTheme = 'calm' | 'ocean' | 'star' | 'zen' | 'rain';

const SCALES: Record<MusicTheme, { root: number; scale: number[]; wave: OscillatorType; tempo: number; pad: number }> = {
  calm: { root: 57, scale: [0, 2, 4, 7, 9, 12, 14], wave: 'sine', tempo: 2.6, pad: 0.05 },
  ocean: { root: 55, scale: [0, 3, 5, 7, 10, 12, 15], wave: 'triangle', tempo: 3.2, pad: 0.06 },
  star: { root: 62, scale: [0, 2, 7, 9, 11, 14, 16], wave: 'sine', tempo: 2.2, pad: 0.045 },
  zen: { root: 60, scale: [0, 2, 5, 7, 9, 12], wave: 'triangle', tempo: 3.6, pad: 0.04 },
  rain: { root: 57, scale: [0, 2, 4, 7, 9, 12], wave: 'sine', tempo: 3.4, pad: 0.035 },
};

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
const rand = (a: number, b: number) => a + Math.random() * (b - a);

export class AudioManager {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private reverb!: ConvolverNode;
  private reverbSend!: GainNode;
  private noiseBuf!: AudioBuffer;
  private pourNodes: { src: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode; lfo: OscillatorNode } | null = null;
  private musicTimer: number | null = null;
  private padNodes: { osc: OscillatorNode[]; gain: GainNode } | null = null;
  private theme: MusicTheme = 'calm';
  private chordIdx = 0;
  sfxVolume = 0.8;
  musicVolume = 0.5;
  private muted = { user: false, ad: false, platform: false, hidden: false };

  /** Must be called from a user gesture (pointerup/click/keydown). Safe to call repeatedly. */
  unlock(): void {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.build();
      this.applyVolumes();
      this.startMusic();
    }
    // 'suspended' after autoplay rules, or iOS's 'interrupted' after a call / app switch:
    // resume from this user gesture unless the game is hidden on purpose.
    if (this.ctx.state !== 'running' && this.ctx.state !== 'closed' && !this.muted.hidden) void this.ctx.resume();
  }

  get ready(): boolean {
    return !!this.ctx && this.ctx.state === 'running';
  }

  private build(): void {
    const ctx = this.ctx!;
    this.master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 3;
    this.master.connect(comp).connect(ctx.destination);
    this.sfxBus = ctx.createGain();
    this.musicBus = ctx.createGain();
    this.sfxBus.connect(this.master);
    this.musicBus.connect(this.master);
    // Generated stereo impulse response: soft, short "glass room".
    const len = Math.floor(ctx.sampleRate * 2.2);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = ir;
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.32;
    this.reverbSend.connect(this.reverb).connect(this.master);
    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const nd = this.noiseBuf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < nd.length; i++) {
      // Slightly pink noise (smoother, more "liquid").
      b = 0.97 * b + 0.03 * (Math.random() * 2 - 1);
      nd[i] = b * 3.2 + (Math.random() * 2 - 1) * 0.25;
    }
  }

  setVolumes(sfx: number, music: number): void {
    this.sfxVolume = sfx;
    this.musicVolume = music;
    this.applyVolumes();
  }

  setMute(kind: 'user' | 'ad' | 'platform' | 'hidden', on: boolean): void {
    this.muted[kind] = on;
    this.applyVolumes();
    if (this.ctx) {
      if (kind === 'hidden') {
        if (on) void this.ctx.suspend();
        else if (!this.muted.ad) void this.ctx.resume();
      }
    }
  }

  private get isMuted(): boolean {
    return this.muted.user || this.muted.ad || this.muted.platform || this.muted.hidden;
  }

  private applyVolumes(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.isMuted ? 0 : 1, t, 0.05);
    this.sfxBus.gain.setTargetAtTime(this.sfxVolume, t, 0.05);
    this.musicBus.gain.setTargetAtTime(this.musicVolume * 0.55, t, 0.3);
  }

  setMusicTheme(theme: string): void {
    const th = (theme in SCALES ? theme : 'calm') as MusicTheme;
    if (th === this.theme && this.musicTimer !== null) return;
    this.theme = th;
    if (this.ctx) {
      this.stopMusic();
      this.startMusic();
    }
  }

  // ------------------------------------------------------------------ SFX
  private out(gain: number, reverb = 0.3): GainNode {
    const g = this.ctx!.createGain();
    g.gain.value = gain;
    g.connect(this.sfxBus);
    if (reverb > 0) {
      const s = this.ctx!.createGain();
      s.gain.value = reverb;
      g.connect(s).connect(this.reverbSend);
    }
    return g;
  }

  /** Bell-like glass tap: inharmonic partials with fast decay. */
  glassTap(intensity = 1, pitch = 1): void {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const base = rand(1750, 2100) * pitch;
    const out = this.out(0.16 * intensity, 0.45);
    for (const [ratio, amp, dec] of [[1, 1, 0.5], [2.76, 0.45, 0.3], [5.4, 0.22, 0.18], [8.93, 0.1, 0.1]] as const) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = base * ratio * rand(0.995, 1.005);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(amp, t + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dec * rand(0.85, 1.15));
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + dec + 0.05);
    }
  }

  /** Picking a tube up: a light glass touch plus the soft scrape of the base leaving the shelf. */
  select(): void {
    this.glassTap(0.55, rand(0.95, 1.05));
    this.lift();
  }

  deselect(): void {
    this.setDown();
  }

  lift(): void {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(rand(900, 1200), t);
    f.frequency.exponentialRampToValueAtTime(rand(1800, 2300), t + 0.09);
    f.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.07, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
    src.connect(f).connect(g).connect(this.out(1, 0.15));
    src.start(t, rand(0, 1.5));
    src.stop(t + 0.13);
  }

  /** Glass base meeting the shelf: a muted knock with a faint ring. */
  setDown(): void {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(rand(190, 230), t);
    o.frequency.exponentialRampToValueAtTime(rand(120, 140), t + 0.08);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.12, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o.connect(g).connect(this.out(1, 0.12));
    o.start(t);
    o.stop(t + 0.14);
    this.glassTap(0.25, rand(0.7, 0.8));
  }

  /** A single drip landing in liquid: short rising 'plip'. */
  drip(): void {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const f0 = rand(700, 1100);
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f0 * rand(2.2, 2.8), t + 0.035);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(rand(0.03, 0.05), t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    o.connect(g).connect(this.out(1, 0.4));
    o.start(t);
    o.stop(t + 0.08);
  }

  softClick(level = 1): void {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = rand(2500, 3500);
    f.Q.value = 2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.25 * level, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    src.connect(f).connect(g).connect(this.out(0.6, 0.1));
    src.start(t, rand(0, 1.5));
    src.stop(t + 0.06);
  }

  uiClick(): void {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(rand(880, 940), t);
    o.frequency.exponentialRampToValueAtTime(rand(1300, 1400), t + 0.05);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.09, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o.connect(g).connect(this.out(1, 0.2));
    o.start(t);
    o.stop(t + 0.13);
  }

  invalid(): void {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    for (const [f, d] of [[330, 0], [262, 0.07]] as const) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + d);
      g.gain.linearRampToValueAtTime(0.07, t + d + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.16);
      o.connect(g).connect(this.out(1, 0.15));
      o.start(t + d);
      o.stop(t + d + 0.2);
    }
  }

  /** Continuous pour: band-passed noise with a gurgling LFO; pitch rises as the vessel fills. */
  pourStart(fill = 0.3): void {
    if (!this.ctx || this.pourNodes) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 3.5;
    filter.frequency.value = 500 + fill * 700;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = rand(9, 13);
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 160;
    lfo.connect(lfoGain).connect(filter.frequency);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.22, t + 0.06);
    src.connect(filter).connect(gain).connect(this.out(1, 0.25));
    src.start(t, rand(0, 1.5));
    lfo.start(t);
    this.pourNodes = { src, gain, filter, lfo };
  }

  pourFill(fill: number): void {
    if (!this.ctx || !this.pourNodes) return;
    this.pourNodes.filter.frequency.setTargetAtTime(480 + fill * 900, this.ctx.currentTime, 0.1);
  }

  pourStop(): void {
    if (!this.ctx || !this.pourNodes) return;
    const { src, gain, lfo } = this.pourNodes;
    const t = this.ctx.currentTime;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setValueAtTime(gain.gain.value, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    src.stop(t + 0.14);
    lfo.stop(t + 0.14);
    this.pourNodes = null;
  }

  /** A few randomised rising "bloop" bubbles. */
  bubbles(count = 4): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    for (let i = 0; i < count; i++) {
      const t = ctx.currentTime + rand(0.02, 0.5);
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      const f0 = rand(380, 900);
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f0 * rand(1.8, 2.6), t + 0.05);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(rand(0.03, 0.06), t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
      o.connect(g).connect(this.out(1, 0.35));
      o.start(t);
      o.stop(t + 0.09);
    }
  }

  /** Shimmering swirl when colours blend. */
  mixShimmer(): void {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const notes = [0, 4, 7, 12].map((n) => midi(SCALES[this.theme].root + 24 + n));
    notes.forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = f * rand(0.997, 1.003);
      const st = t + i * 0.045 + rand(0, 0.02);
      g.gain.setValueAtTime(0.0001, st);
      g.gain.linearRampToValueAtTime(0.018, st + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 0.5);
      o.connect(g).connect(this.out(1, 0.7));
      o.start(st);
      o.stop(st + 0.55);
    });
  }

  /** A colour matched: one soft, warm bell pair (no fanfare). */
  targetComplete(stars: number): void {
    if (!this.ctx) return;
    const root = SCALES[this.theme].root + 12;
    this.bell(midi(root + 7), 0.045, 0, 1.6);
    this.bell(midi(root + (stars >= 3 ? 14 : 12)), 0.035, 0.12, 1.8);
  }

  /** Level finished: a quiet three-note chord that rings out. */
  levelComplete(stars: number): void {
    if (!this.ctx) return;
    const root = SCALES[this.theme].root + 12;
    [0, 4, 7].forEach((n, i) => this.bell(midi(root + n), 0.04, 0.05 + i * 0.11, 2.4));
    if (stars >= 3) this.bell(midi(root + 14), 0.025, 0.45, 2.2);
  }

  star(i: number): void {
    if (!this.ctx) return;
    this.bell(midi(SCALES[this.theme].root + 24 + [0, 4, 7][i % 3]), 0.025, 0, 0.9);
  }

  /** A region of an illustration fills with colour: a soft brushed swell. */
  paint(): void {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(400, t);
    f.frequency.linearRampToValueAtTime(1600, t + 0.5);
    f.frequency.linearRampToValueAtTime(600, t + 1.0);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.09, t + 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
    src.connect(f).connect(g).connect(this.out(1, 0.4));
    src.start(t, rand(0, 0.8));
    src.stop(t + 1.15);
    this.bell(midi(SCALES[this.theme].root + 19), 0.025, 0.4, 1.6);
  }

  discovery(): void {
    if (!this.ctx) return;
    const r = SCALES[this.theme].root + 19;
    [0, 5, 9].forEach((n, i) => this.bell(midi(r + n), 0.035, i * 0.06, 0.9));
  }

  private bell(freq: number, amp: number, delay: number, dur: number): void {
    const ctx = this.ctx!, t = ctx.currentTime + delay;
    const out = this.out(1, 0.6);
    for (const [ratio, a] of [[1, 1], [2.0, 0.35], [3.01, 0.15], [4.2, 0.06]] as const) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = freq * ratio * rand(0.998, 1.002);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(amp * a, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur / ratio);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
  }

  // ------------------------------------------------------------------ music
  /** Generative ambient: slow evolving pad + sparse pentatonic plucks. Never loops audibly. */
  private startMusic(): void {
    if (!this.ctx || this.musicTimer !== null) return;
    const sc = SCALES[this.theme];
    const ctx = this.ctx;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    gain.connect(lp).connect(this.musicBus);
    const send = ctx.createGain();
    send.gain.value = 0.5;
    lp.connect(send).connect(this.reverbSend);
    const osc: OscillatorNode[] = [];
    for (let i = 0; i < 3; i++) {
      const o = ctx.createOscillator();
      o.type = i === 2 ? 'triangle' : 'sine';
      o.detune.value = rand(-6, 6);
      o.connect(gain);
      o.start();
      osc.push(o);
    }
    this.padNodes = { osc, gain };
    gain.gain.setTargetAtTime(sc.pad, ctx.currentTime, 2.5);
    const chords = [[0, 4, 7], [-3, 0, 4], [5, 9, 12], [2, 5, 9]];
    const tick = () => {
      if (!this.ctx || !this.padNodes) return;
      const now = this.ctx.currentTime;
      const ch = chords[this.chordIdx++ % chords.length];
      this.padNodes.osc.forEach((o, i) => o.frequency.setTargetAtTime(midi(sc.root - 12 + ch[i]), now, 1.6));
      // Sparse plucks.
      const plucks = Math.random() < 0.8 ? 1 + Math.floor(Math.random() * 3) : 0;
      for (let p = 0; p < plucks; p++) {
        const n = sc.scale[Math.floor(Math.random() * sc.scale.length)];
        const st = now + rand(0.2, sc.tempo * 2.5);
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        o.type = sc.wave === 'sawtooth' ? 'triangle' : sc.wave;
        o.frequency.value = midi(sc.root + 12 + n);
        g.gain.setValueAtTime(0.0001, st);
        g.gain.linearRampToValueAtTime(0.035, st + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, st + 2.2);
        o.connect(g).connect(lp);
        o.start(st);
        o.stop(st + 2.3);
      }
      this.musicTimer = window.setTimeout(tick, sc.tempo * 3000);
    };
    tick();
  }

  private stopMusic(): void {
    if (this.musicTimer !== null) clearTimeout(this.musicTimer);
    this.musicTimer = null;
    if (this.padNodes && this.ctx) {
      const { osc, gain } = this.padNodes;
      gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.4);
      osc.forEach((o) => o.stop(this.ctx!.currentTime + 2));
    }
    this.padNodes = null;
  }

  // ------------------------------------------------------------ paint studio
  /**
   * A continuous paint texture that follows the gesture: 'squeeze' (wet squelch
   * of a tube), 'knife' (the slick scrape of a palette knife through paint),
   * 'brush' (bristles on canvas). `set(level, speed)` each frame; `stop()` fades out.
   */
  paintLoop(kind: 'squeeze' | 'knife' | 'brush'): { set(level: number, speed?: number): void; stop(): void } {
    const none = { set: () => undefined, stop: () => undefined };
    if (!this.ctx) return none;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f1 = ctx.createBiquadFilter();
    const f2 = ctx.createBiquadFilter();
    const g = ctx.createGain();
    g.gain.value = 0.0001;
    let lfo: OscillatorNode | null = null;
    if (kind === 'squeeze') {
      f1.type = 'lowpass'; f1.frequency.value = 520; f1.Q.value = 6;
      f2.type = 'peaking'; f2.frequency.value = 260; f2.gain.value = 8;
      lfo = ctx.createOscillator();
      lfo.frequency.value = rand(5, 8);
      const lg = ctx.createGain();
      lg.gain.value = 180;
      lfo.connect(lg).connect(f1.frequency);
      lfo.start(t);
    } else if (kind === 'knife') {
      f1.type = 'bandpass'; f1.frequency.value = 1400; f1.Q.value = 0.9;
      f2.type = 'lowpass'; f2.frequency.value = 3200; f2.Q.value = 0.7;
    } else {
      f1.type = 'highpass'; f1.frequency.value = 2200; f1.Q.value = 0.5;
      f2.type = 'bandpass'; f2.frequency.value = 5200; f2.Q.value = 0.6;
    }
    src.connect(f1).connect(f2).connect(g).connect(this.out(1, kind === 'brush' ? 0.15 : 0.25));
    src.start(t, rand(0, 1.8));
    const peak = kind === 'squeeze' ? 0.5 : kind === 'knife' ? 0.32 : 0.16;
    let stopped = false;
    return {
      set: (level: number, speed = 1) => {
        if (stopped || !this.ctx) return;
        const now = ctx.currentTime;
        const v = Math.max(0.0001, Math.min(1, level) * peak);
        g.gain.setTargetAtTime(v, now, 0.04);
        if (kind === 'knife') f1.frequency.setTargetAtTime(900 + 1600 * Math.min(1, speed), now, 0.05);
        if (kind === 'brush') f2.frequency.setTargetAtTime(3800 + 2600 * Math.min(1, speed), now, 0.05);
      },
      stop: () => {
        if (stopped || !this.ctx) return;
        stopped = true;
        const now = ctx.currentTime;
        g.gain.cancelScheduledValues(now);
        g.gain.setTargetAtTime(0.0001, now, 0.06);
        src.stop(now + 0.4);
        lfo?.stop(now + 0.4);
      },
    };
  }

  /** A soft blob of paint landing on the palette. */
  plop(size = 1): void {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const f0 = rand(180, 240) / Math.sqrt(size);
    o.type = 'sine';
    o.frequency.setValueAtTime(f0 * 1.8, t);
    o.frequency.exponentialRampToValueAtTime(f0, t + 0.07);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.16, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    o.connect(g).connect(this.out(1, 0.2));
    o.start(t);
    o.stop(t + 0.18);
  }

  /** The brush dipping into paint: a tiny wet tick. */
  dip(): void {
    if (!this.ctx) return;
    this.plop(0.5);
    this.softClick(0.35);
  }
}
