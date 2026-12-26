import { RATE, rumbleLoop, SFX } from './synth';
import type { SfxId } from './synth';

interface PlayOpts { vol?: number; rate?: number; pan?: number; gap?: number }

/** One context, two buses. Sounds are synthesised on first use; music streams in after the first tap. */
export class AudioMan {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private rumble: { src: AudioBufferSourceNode; gain: GainNode; lp: BiquadFilterNode } | null = null;
  private readonly bufs = new Map<string, AudioBuffer>();
  private readonly last = new Map<string, number>();
  private voices = 0;
  private musicSrc: AudioBufferSourceNode | null = null;
  private musicAsked = false;
  private musicTries = 0;
  private readonly mutes = new Set<string>();
  sfxOn = true;
  musicOn = true;
  private duck = 1;

  /** Must run inside a user gesture at least once; safe to call on every one. */
  unlock(): void {
    if (!this.ctx) {
      const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!C) return;
      this.ctx = new C({ latencyHint: 'interactive' });
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 5;
      comp.attack.value = 0.003;
      comp.release.value = 0.16;
      this.master = this.ctx.createGain();
      this.sfxBus = this.ctx.createGain();
      this.musicBus = this.ctx.createGain();
      this.sfxBus.connect(comp);
      this.musicBus.connect(comp);
      comp.connect(this.master);
      this.master.connect(this.ctx.destination);
      this.apply();
      this.warm();
    }
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => undefined);
    if (!this.musicAsked && this.musicOn) void this.loadMusic();
  }

  /** Mute reasons stack: ads, the portal's own switch, a hidden tab. */
  mute(reason: string, on: boolean): void {
    if (on) this.mutes.add(reason); else this.mutes.delete(reason);
    this.apply();
  }
  setPrefs(music: boolean, sfx: boolean): void {
    this.musicOn = music;
    this.sfxOn = sfx;
    this.apply();
    if (music && this.ctx && !this.musicAsked) void this.loadMusic();
  }
  duckMusic(v: number): void { if (v !== this.duck) { this.duck = v; this.apply(); } }

  get state(): { ctx: string; muted: string[]; music: boolean; voices: number } {
    return { ctx: this.ctx?.state ?? 'none', muted: [...this.mutes], music: this.musicSrc !== null, voices: this.voices };
  }

  private apply(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.mutes.size ? 0 : 0.9, t, 0.02);
    this.sfxBus.gain.setTargetAtTime(this.sfxOn ? 0.85 : 0, t, 0.02);
    this.musicBus.gain.setTargetAtTime(this.musicOn ? 0.5 * this.duck : 0, t, 0.15);
  }

  /** Render sounds in small slices so the first bites never hitch. */
  private warm(): void {
    const ids = Object.keys(SFX) as SfxId[];
    const step = (): void => {
      const id = ids.shift();
      if (!id) { this.startRumble(); return; }
      this.buffer(id);
      setTimeout(step, 24);
    };
    step();
  }

  private buffer(id: SfxId): AudioBuffer {
    let b = this.bufs.get(id);
    if (!b) {
      const d = SFX[id]();
      b = this.ctx!.createBuffer(1, d.length, RATE);
      b.getChannelData(0).set(d);
      this.bufs.set(id, b);
    }
    return b;
  }

  play(id: SfxId, o: PlayOpts = {}): void {
    const c = this.ctx;
    if (!c || !this.sfxOn || this.mutes.size || c.state !== 'running') return;
    const now = c.currentTime;
    if (now - (this.last.get(id) ?? -1) < (o.gap ?? 0.03) || this.voices > 22) return;
    this.last.set(id, now);
    const s = c.createBufferSource();
    s.buffer = this.buffer(id);
    s.playbackRate.value = (o.rate ?? 1) * (0.96 + Math.random() * 0.08);
    const g = c.createGain();
    g.gain.value = o.vol ?? 1;
    s.connect(g);
    if (o.pan && c.createStereoPanner) {
      const p = c.createStereoPanner();
      p.pan.value = Math.max(-0.8, Math.min(0.8, o.pan));
      g.connect(p).connect(this.sfxBus);
    } else g.connect(this.sfxBus);
    this.voices += 1;
    s.onended = () => { this.voices -= 1; g.disconnect(); };
    s.start();
  }

  private startRumble(): void {
    const c = this.ctx!;
    const d = rumbleLoop();
    const b = c.createBuffer(1, d.length, RATE);
    b.getChannelData(0).set(d);
    const src = c.createBufferSource();
    src.buffer = b;
    src.loop = true;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 400;
    const gain = c.createGain();
    gain.gain.value = 0;
    src.connect(lp).connect(gain).connect(this.sfxBus);
    src.start();
    this.rumble = { src, gain, lp };
  }

  /** Bigger and faster means deeper and louder. */
  setRumble(level: number, size: number): void {
    if (!this.rumble || !this.ctx) return;
    const t = this.ctx.currentTime;
    this.rumble.gain.gain.setTargetAtTime(level, t, 0.12);
    this.rumble.src.playbackRate.setTargetAtTime(1.25 - Math.min(0.6, size * 0.018), t, 0.3);
    this.rumble.lp.frequency.setTargetAtTime(320 + level * 900, t, 0.12);
  }

  private async loadMusic(): Promise<void> {
    // Two tries, then play on without music instead of downloading again on every tap.
    if (this.musicTries >= 2) return;
    this.musicTries += 1;
    this.musicAsked = true;
    try {
      const r = await fetch('audio/music.mp3');
      if (!r.ok) throw new Error(String(r.status));
      const b = await this.ctx!.decodeAudioData(await r.arrayBuffer());
      const s = this.ctx!.createBufferSource();
      s.buffer = b;
      s.loop = true;
      s.connect(this.musicBus);
      s.start();
      this.musicSrc = s;
    } catch {
      this.musicAsked = false;
    }
  }
}
