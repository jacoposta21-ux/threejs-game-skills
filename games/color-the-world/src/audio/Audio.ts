// Fully procedural Web Audio: SFX synthesis, layered ambience that grows with restoration, calm generative music.
type Bus = 'music' | 'sfx' | 'ambience';

export class Audio {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private buses = {} as Record<Bus, GainNode>;
  private noise!: AudioBuffer;
  private volumes: Record<Bus, number> = { music: 0.5, sfx: 0.8, ambience: 0.7 };
  private muted = false;
  private amb: Record<string, { gain: GainNode; target: number }> = {};
  private musicTimer = 0;
  private birdTimer = 2;
  private clankTimer = 3;
  private chimeTimer = 5;
  private step = 0;
  private chordIdx = 0;
  started = false;

  /** Must be called from a user gesture (autoplay policy). */
  unlock(): void {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.9;
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 4;
      this.master.connect(comp).connect(this.ctx.destination);
      for (const b of ['music', 'sfx', 'ambience'] as Bus[]) {
        this.buses[b] = this.ctx.createGain();
        this.buses[b].gain.value = this.volumes[b];
        this.buses[b].connect(this.master);
      }
      const len = this.ctx.sampleRate * 2;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.startAmbience();
      this.started = true;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setVolume(bus: Bus, v: number): void {
    this.volumes[bus] = v;
    if (this.ctx) this.buses[bus].gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.05);
  }

  suspend(): void {
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend();
  }

  resume(): void {
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private noiseSource(): AudioBufferSourceNode {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    return s;
  }

  private startAmbience(): void {
    const ctx = this.ctx!;
    const make = (name: string, build: (out: GainNode) => void) => {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(this.buses.ambience);
      build(g);
      this.amb[name] = { gain: g, target: 0 };
    };
    // ocean: low-passed noise with slow swell
    make('ocean', (g) => {
      const n = this.noiseSource();
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 500;
      const swell = ctx.createGain();
      swell.gain.value = 0.5;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.12;
      const lg = ctx.createGain();
      lg.gain.value = 0.35;
      lfo.connect(lg).connect(swell.gain);
      n.connect(f).connect(swell).connect(g);
      n.start();
      lfo.start();
    });
    // wind: band-passed noise
    make('wind', (g) => {
      const n = this.noiseSource();
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 900;
      f.Q.value = 0.6;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.07;
      const lg = ctx.createGain();
      lg.gain.value = 400;
      lfo.connect(lg).connect(f.frequency);
      n.connect(f).connect(g);
      n.start();
      lfo.start();
    });
    // forest: soft high rustle
    make('forest', (g) => {
      const n = this.noiseSource();
      const f = ctx.createBiquadFilter();
      f.type = 'highpass';
      f.frequency.value = 3000;
      const v = ctx.createGain();
      v.gain.value = 0.25;
      n.connect(f).connect(v).connect(g);
      n.start();
    });
    // village: murmuring mid band (crowd-like)
    make('village', (g) => {
      const n = this.noiseSource();
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 450;
      f.Q.value = 2.5;
      const am = ctx.createGain();
      am.gain.value = 0.3;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 3.1;
      const lg = ctx.createGain();
      lg.gain.value = 0.2;
      lfo.connect(lg).connect(am.gain);
      n.connect(f).connect(am).connect(g);
      n.start();
      lfo.start();
    });
    // industrial hum
    make('industry', (g) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = 55;
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 180;
      const v = ctx.createGain();
      v.gain.value = 0.18;
      o.connect(f).connect(v).connect(g);
      o.start();
    });
  }

  /** Set ambience layer targets (0..1) — called a few times per second. */
  ambience(levels: Partial<Record<'ocean' | 'wind' | 'forest' | 'village' | 'industry' | 'birds' | 'life', number>>, dt: number): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const [k, v] of Object.entries(levels)) {
      const a = this.amb[k];
      if (a) a.gain.gain.setTargetAtTime(v * 0.35, now, 0.8);
    }
    // birds: random chirps scaled by "birds" level
    const birds = levels.birds ?? 0;
    this.birdTimer -= dt;
    if (birds > 0.05 && this.birdTimer <= 0) {
      this.birdTimer = 0.6 + Math.random() * (4 / (0.2 + birds));
      this.chirp(birds);
    }
    const ind = levels.industry ?? 0;
    this.clankTimer -= dt;
    if (ind > 0.2 && this.clankTimer <= 0) {
      this.clankTimer = 1.5 + Math.random() * 4;
      this.tone(140 + Math.random() * 80, 0.25, 'square', 0.04 * ind, 'ambience', 0.002, 0.2);
    }
    const life = levels.life ?? 0;
    this.chimeTimer -= dt;
    if (life > 0.3 && this.chimeTimer <= 0) {
      this.chimeTimer = 8 + Math.random() * 10;
      [0, 4, 7].forEach((s, i) => setTimeout(() => this.tone(523.25 * Math.pow(2, s / 12), 1.4, 'sine', 0.025 * life, 'ambience'), i * 220));
    }
  }

  private chirp(level: number): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    const f0 = 2200 + Math.random() * 1800;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f0 * (1.3 + Math.random() * 0.4), t + 0.06);
    o.frequency.exponentialRampToValueAtTime(f0 * 0.9, t + 0.12);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.05 * level, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
    o.connect(g).connect(this.buses.ambience);
    o.start(t);
    o.stop(t + 0.2);
    if (Math.random() < 0.6) setTimeout(() => this.ctx && this.chirp(level * 0.8), 140 + Math.random() * 120);
  }

  tone(freq: number, dur: number, type: OscillatorType, vol: number, bus: Bus = 'sfx', attack = 0.01, release = dur): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(attack + 0.01, release));
    o.connect(g).connect(this.buses[bus]);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private noiseBurst(dur: number, freq: number, q: number, vol: number, type: BiquadFilterType = 'bandpass', sweep = 1): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const n = ctx.createBufferSource();
    n.buffer = this.noise;
    n.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * sweep), t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    n.connect(f).connect(g).connect(this.buses.sfx);
    n.start(t, Math.random());
    n.stop(t + dur + 0.05);
  }

  sfx(name: string, intensity = 1): void {
    if (!this.ctx) return;
    switch (name) {
      case 'brush': this.noiseBurst(0.18, 1800 + Math.random() * 600, 1.2, 0.09 * intensity, 'bandpass', 0.7); break;
      case 'roller': this.noiseBurst(0.28, 500 + Math.random() * 200, 0.8, 0.13 * intensity, 'lowpass', 0.8); this.noiseBurst(0.2, 2400, 3, 0.03, 'bandpass'); break;
      case 'spray': this.noiseBurst(0.16, 5200, 0.7, 0.06, 'highpass'); break;
      case 'beam': this.tone(660 + Math.random() * 40, 0.2, 'sawtooth', 0.025); this.tone(990, 0.2, 'sine', 0.03); break;
      case 'pop': this.tone(320, 0.12, 'sine', 0.12, 'sfx', 0.003, 0.1); this.noiseBurst(0.08, 1200, 2, 0.08); break;
      case 'cannon': this.tone(70, 0.5, 'sine', 0.35, 'sfx', 0.005, 0.45); this.noiseBurst(0.45, 600, 0.8, 0.25, 'lowpass', 0.3); break;
      case 'splat': this.noiseBurst(0.22, 900 + Math.random() * 500, 1.4, 0.18 * intensity, 'bandpass', 0.4); this.tone(180 + Math.random() * 60, 0.12, 'sine', 0.08 * intensity, 'sfx', 0.002, 0.1); break;
      case 'boom': this.tone(55, 0.9, 'sine', 0.4, 'sfx', 0.005, 0.8); this.noiseBurst(0.8, 400, 0.7, 0.3, 'lowpass', 0.25); break;
      case 'coin': { const f = 1046 + Math.random() * 40; this.tone(f, 0.12, 'triangle', 0.06 * intensity, 'sfx', 0.003, 0.11); setTimeout(() => this.tone(f * 1.5, 0.16, 'triangle', 0.05 * intensity, 'sfx', 0.003, 0.15), 60); break; }
      case 'complete': [0, 4, 7, 12].forEach((s, i) => setTimeout(() => this.tone(523.25 * Math.pow(2, s / 12), 0.35, 'triangle', 0.08, 'sfx', 0.005, 0.32), i * 70)); break;
      case 'upgrade': [0, 7, 12, 16, 19].forEach((s, i) => setTimeout(() => this.tone(392 * Math.pow(2, s / 12), 0.4, 'square', 0.04, 'sfx', 0.005, 0.38), i * 60)); break;
      case 'denied': this.tone(180, 0.18, 'square', 0.05); setTimeout(() => this.tone(140, 0.2, 'square', 0.05), 90); break;
      case 'refill': this.noiseBurst(0.3, 300, 1, 0.06, 'lowpass', 2.5); this.tone(440 + Math.random() * 200, 0.1, 'sine', 0.03); break;
      case 'equip': this.noiseBurst(0.12, 2600, 2, 0.05, 'bandpass', 0.5); this.tone(700, 0.06, 'triangle', 0.04); break;
      case 'ping': this.tone(1320, 0.25, 'sine', 0.06); this.tone(1980, 0.3, 'sine', 0.03); break;
      case 'tower': {
        const base = 261.63;
        [0, 7, 12, 16, 19, 24].forEach((s, i) => setTimeout(() => this.tone(base * Math.pow(2, s / 12), 3.2, 'sine', 0.07, 'sfx', 0.6, 3), i * 180));
        this.noiseBurst(2.5, 200, 0.5, 0.15, 'lowpass', 20);
        break;
      }
      case 'milestone': [0, 4, 7, 11, 14].forEach((s, i) => setTimeout(() => this.tone(587.33 * Math.pow(2, s / 12), 0.8, 'sine', 0.06, 'sfx', 0.02, 0.7), i * 110)); break;
      case 'crystal': [0, 12, 7, 19].forEach((s, i) => setTimeout(() => this.tone(880 * Math.pow(2, s / 12), 0.6, 'sine', 0.06, 'sfx', 0.005, 0.55), i * 90)); break;
      case 'click': this.tone(900, 0.05, 'triangle', 0.04); break;
      case 'nopaint': this.tone(220, 0.2, 'sine', 0.06); this.noiseBurst(0.2, 400, 1, 0.04, 'lowpass', 0.5); break;
      case 'jump': this.noiseBurst(0.1, 700, 1, 0.03); break;
      case 'drone': this.tone(180 + Math.random() * 30, 0.3, 'sawtooth', 0.015); break;
    }
  }

  /** Calm generative music: slow pentatonic pads + plucks, intensity grows with restoration. */
  updateMusic(dt: number, restoration: number, night: number): void {
    if (!this.ctx) return;
    this.musicTimer -= dt;
    if (this.musicTimer > 0) return;
    const beat = 0.62;
    this.musicTimer += beat;
    const chords = [[0, 4, 7, 11], [5, 9, 12, 16], [9, 12, 16, 19], [7, 11, 14, 17]];
    const root = night > 0.5 ? 196 : 220;
    const ch = chords[this.chordIdx % chords.length];
    if (this.step % 8 === 0) {
      for (const s of ch) this.tone(root * Math.pow(2, s / 12) / 2, beat * 8, 'sine', 0.022, 'music', 1.2, beat * 8);
      this.chordIdx++;
    }
    const pent = [0, 2, 4, 7, 9, 12, 14, 16];
    const density = 0.25 + restoration * 0.5;
    if (Math.random() < density) {
      const s = pent[Math.floor(Math.random() * pent.length)];
      this.tone(root * 2 * Math.pow(2, s / 12), 1.2, 'triangle', 0.018 + restoration * 0.012, 'music', 0.01, 1.1);
    }
    this.step++;
  }
}
