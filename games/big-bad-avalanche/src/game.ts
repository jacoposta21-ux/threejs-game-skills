import { AudioMan } from './audio/audio';
import type { SfxId } from './audio/synth';
import { Input } from './input';
import { ADS_BUILD } from './platform/crazygames';
import type { Platform } from './platform/crazygames';
import { Bot } from './sim/bot';
import { MOUNTAINS, MOUNTAIN_LENGTH, PROPS, UPGRADES, ZONES, ZONE_START } from './sim/config';
import type { UpgradeId } from './sim/config';
import { applyRun, buyRider, buyUpgrade, claimDaily, completion, dailyReady, fmt, loadSave, MISSIONS, missionProgress, offlineSnow, payTotal } from './sim/progress';
import type { Save } from './sim/progress';
import { createRng } from './sim/rng';
import { RunSim } from './sim/run';
import type { RunEvent } from './sim/run';
import { Hud } from './ui/hud';
import { ICON } from './ui/icons';
import { Screens } from './ui/screens';
import type { Payday } from './ui/screens';
import { PALETTES } from './view/palette';
import { fmtSize, Stage } from './view/stage';
import { Thumbs } from './view/thumbs';

const STEP = 1 / 60;
const HOOKS = import.meta.env.DEV || import.meta.env.VITE_HOOKS === '1';
type State = 'run' | 'over' | 'shop';
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];

/** Owns the loop and glues simulation, view, sound, menus and portal together. */
export class Game {
  readonly stage: Stage;
  readonly audio = new AudioMan();
  private readonly platform: Platform;
  private readonly hud: Hud;
  private readonly screens: Screens;
  private readonly input: Input;
  private readonly thumbs: Thumbs;
  private readonly touch: boolean;
  private save: Save;
  private sim!: RunSim;
  private state: State = 'shop';
  private paused = false;
  private acc = 0;
  private t = 0;
  private last = 0;
  private frames = 0;
  private timeScale = 1;
  private overFor = 0;
  private fail: { need: number; had: number; zone: number } | null = null;
  private freshPowder = 0;
  private revived = false;
  private skipAd = true;
  private lastPay: { total: number } | null = null;
  private seedNext: number | null = null;
  private frozen = false;
  /** Capture mode: frames advance only when the film script asks. */
  private filming = false;
  private filmHold = 0;
  private hidden = false;
  private missionsShown = new Set<number>();
  private missionTick = 0;
  private coinPile = 0;
  private coinPileFor = 0;
  private comboWord = 0;
  private tut = { step: 0, t: 0, drifts: 0, ring: false, surge: 0, wall: false };
  private bot: Bot | null = null;

  constructor(canvas: HTMLCanvasElement, ui: HTMLElement, platform: Platform) {
    this.platform = platform;
    this.touch = platform.mobile;
    this.stage = new Stage(canvas, this.touch);
    this.thumbs = new Thumbs(this.stage.renderer, this.stage.propMat);
    this.save = loadSave(platform.load(), Date.now());
    this.input = new Input(document.getElementById('app')!, this.stage);
    this.input.active = () => this.state === 'run' && !this.paused;
    this.input.simNow = () => this.sim ?? null;
    this.input.onGesture = () => this.audio.unlock();
    this.input.onKey = (c) => this.key(c);
    this.hud = new Hud(ui, { pause: () => this.pauseMenu(), sound: () => this.toggleSound(), surge: () => this.input.surge() });
    this.hud.setTouch(this.touch);
    this.screens = new Screens(ui, {
      buy: (id) => this.buy(id),
      go: () => void this.again(),
      rider: (id) => {
        const had = this.save.riders.includes(id);
        const ok = buyRider(this.save, id);
        this.audio.play(ok ? (had ? 'click' : 'mission') : 'deny');
        if (ok) { this.stage.setRider(id); this.persist(); }
        return ok;
      },
      mountain: (i) => { this.audio.play('ready'); this.save.mountain = i; this.persist(); this.idleSim(); this.screens.shop(this.save, null); },
      setting: (k) => {
        const s = this.save.settings;
        s[k] = !s[k];
        this.applySettings();
        this.audio.play('click');
        this.persist();
        return s[k];
      },
      click: () => this.audio.play('click'),
      bonus: () => void this.bonus(),
      propImg: (id, m) => this.thumbs.prop(id, PALETTES[MOUNTAINS[m].key]),
      riderImg: (id) => this.thumbs.rider(id),
    });
    platform.onLateAd = (on) => { this.audio.mute('ad', on); if (on) this.pauseMenu(); };
    platform.onMute = (m) => this.audio.mute('portal', m);
    this.audio.mute('portal', platform.muted);
    this.applySettings();
    this.stage.setRider(this.save.rider);
    const fit = (): void => this.stage.resize(canvas.clientWidth || innerWidth, canvas.clientHeight || innerHeight);
    new ResizeObserver(fit).observe(canvas);
    fit();
    document.addEventListener('visibilitychange', () => {
      this.hidden = document.hidden;
      this.audio.mute('hidden', this.hidden);
      if (this.hidden) { if (this.state === 'run' && !this.paused) this.pauseMenu(); this.persist(); }
      this.last = 0;
    });
    // Test hooks stay out of the shipped game.
    this.installHooks();
  }

  /** New players land on the slope. Returning players land on their upgrades and presents. */
  start(): void {
    this.platform.loaded();
    if (this.save.runs === 0) this.startRun();
    else { this.idleSim(); this.openShop(null); this.welcome(); }
    requestAnimationFrame((n) => this.frame(n));
  }

  // ------------------------------------------------------------------ flow
  private newSim(seed: number): RunSim {
    return new RunSim({ mountain: this.save.mountain, levels: { ...this.save.levels }, rider: this.save.rider, seed, tutorial: this.save.runs === 0, freshPowder: this.freshPowder });
  }

  private idleSim(): void {
    this.sim = this.newSim(this.seedNext ?? 7);
    this.stage.setMountain(this.save.mountain);
    this.stage.startRun(this.sim, 0);
  }

  startRun(): void {
    this.screens.closeAll();
    const seed = this.seedNext ?? Math.floor(Math.random() * 1e9);
    this.sim = this.newSim(seed);
    this.freshPowder = 0;
    this.stage.setMountain(this.save.mountain);
    this.stage.startRun(this.sim, this.save.best[this.save.mountain]);
    this.hud.start(this.sim, this.save);
    this.hud.show(true);
    this.input.reset();
    this.state = 'run';
    this.paused = false;
    this.acc = 0;
    this.timeScale = 1;
    this.overFor = 0;
    this.fail = null;
    this.bot = null;
    this.missionsShown.clear();
    this.coinPile = 0;
    this.comboWord = 0;
    this.tut = { step: this.save.runs === 0 ? 0 : 9, t: 0, drifts: 0, ring: this.save.runs > 1, surge: 0, wall: this.save.wallsBroken[0] > 0 || this.save.runs > 5 };
    if (this.save.runs === 0) this.hud.showTip(this.touch ? 'hand' : 'mouse', this.touch ? 'Drag to steer' : 'Move to steer', true);
    else this.hud.bannerShow(MOUNTAINS[this.save.mountain].zoneNames[0], '', 1300);
    this.audio.duckMusic(1);
    this.platform.gameplay(true);
  }

  private async again(): Promise<void> {
    this.audio.play('click');
    if (this.paused) return;
    // One natural break: between pay-out and the next slide. The portal enforces its own cooldown.
    if (ADS_BUILD && !this.skipAd && this.save.runs >= 2) {
      this.paused = true;
      await this.platform.ad('midgame', () => this.audio.mute('ad', true), () => this.audio.mute('ad', false));
      this.paused = false;
    }
    this.skipAd = false;
    this.startRun();
  }

  private openShop(pay: Payday | null): void {
    this.state = 'shop';
    this.hud.show(false);
    this.hud.hideTip();
    this.platform.gameplay(false);
    this.audio.setRumble(0, 1);
    this.audio.duckMusic(0.7);
    this.screens.shop(this.save, pay);
  }

  private welcome(): void {
    const now = Date.now();
    const off = offlineSnow(this.save, now);
    const daily = (): void => {
      const d = dailyReady(this.save, Date.now());
      if (!d) return;
      this.screens.gift('Daily Snowglobe', d.day === 6 ? 'Seven days in a row. Jackpot!' : 'Come back tomorrow for a bigger one.', d.coins, d.day, () => { claimDaily(this.save, Date.now()); this.reward(); });
    };
    if (off) {
      this.freshPowder = off.powder;
      this.screens.gift('Fresh Powder!', `It snowed for ${off.hours < 1 ? `${Math.round(off.hours * 60)} minutes` : `${off.hours.toFixed(1)} hours`} while you were away. Your next slide starts ${Math.round(off.powder * 100)}% bigger.`, off.coins, null, () => { this.save.coins += off.coins; this.save.lifetimeCoins += off.coins; this.reward(); daily(); });
    } else daily();
    this.persist();
  }
  private reward(): void { this.audio.play('mission'); this.persist(); this.screens.shop(this.save, null); }

  private endRun(): void {
    const s = this.sim;
    const canRevive = this.platform.rewardedReady && !this.revived && s.reason !== 'clear' && s.stats.dist > 250;
    if (!canRevive) { this.bank(); return; }
    this.paused = true;
    this.platform.gameplay(false);
    this.screens.revive(fmtSize(Math.max(s.stats.maxSize, 3 * s.scale) * 0.62), async () => {
      this.screens.closeModal();
      const ok = await this.platform.ad('rewarded', () => this.audio.mute('ad', true), () => this.audio.mute('ad', false));
      this.paused = false;
      if (!ok) { this.bank(); return; }
      this.revived = true;
      this.skipAd = true;
      this.state = 'run';
      this.overFor = 0;
      s.revive();
      this.platform.gameplay(true);
    }, () => { this.screens.closeModal(); this.paused = false; this.bank(); });
  }

  private bank(): void {
    const s = this.sim;
    const firstClear = s.reason === 'clear' && this.save.cleared[this.save.mountain] === 0;
    const res = applyRun(this.save, s.stats, s.reason === 'clear');
    this.save.tutorialDone = true;
    const total = payTotal(res);
    this.lastPay = { total };
    this.persist();
    this.platform.completion(completion(this.save));
    if (firstClear || res.unlockedMountain !== null || (res.record && s.stats.dist > 600)) this.platform.happy();
    if (res.newRiders.length || s.reason === 'clear') this.audio.play('win'); else if (res.doneMissions.length || res.record) this.audio.play('mission'); else this.audio.play('coin');
    const f = this.fail ?? { need: 0, had: 0, zone: s.zone };
    this.openShop({ reason: s.reason, res, dist: s.stats.dist, size: s.stats.maxSize, need: f.need, had: f.had, zone: f.zone, eaten: s.stats.eatenTotal, bonusReady: this.platform.rewardedReady && total > 0 });
  }

  private async bonus(): Promise<void> {
    if (!this.lastPay || this.paused) return;
    const { total } = this.lastPay;
    this.paused = true;
    const ok = await this.platform.ad('rewarded', () => this.audio.mute('ad', true), () => this.audio.mute('ad', false));
    this.paused = false;
    if (!ok) { document.getElementById('bonus')?.remove(); return; }
    this.skipAd = true;
    this.save.coins += total;
    this.save.lifetimeCoins += total;
    this.lastPay = null;
    this.persist();
    this.audio.play('win');
    this.screens.bonusPaid(this.save, total);
  }

  private buy(id: UpgradeId): boolean {
    const ok = buyUpgrade(this.save, id);
    this.audio.play(ok ? 'buy' : 'deny', { rate: 1 + Math.min(0.5, this.save.levels[id] * 0.02) });
    if (ok) this.persist();
    return ok;
  }

  private persist(): void {
    this.save.lastSeen = Date.now();
    this.platform.save(JSON.stringify(this.save));
  }

  private applySettings(): void {
    const s = this.save.settings;
    this.audio.setPrefs(s.music, s.sfx);
    this.stage.shakeOn = s.shake;
    this.hud.setSound(s.music || s.sfx);
  }
  private toggleSound(): void {
    const s = this.save.settings;
    const on = !(s.music || s.sfx);
    s.music = s.sfx = on;
    this.applySettings();
    this.persist();
    this.audio.play('click');
  }

  private pauseMenu(): void {
    if (this.state !== 'run' || this.paused) return;
    this.paused = true;
    this.platform.gameplay(false);
    this.audio.setRumble(0, 1);
    this.audio.duckMusic(0.5);
    const resume = (): void => { this.screens.closeModal(); this.paused = false; this.acc = 0; this.audio.duckMusic(1); this.platform.gameplay(true); };
    this.screens.settings(this.save, resume, this.save.runs > 0 || this.sim.stats.time > 20 ? () => { this.screens.closeModal(); this.paused = false; this.sim.finish('melt'); this.sim.events.length = 0; this.state = 'over'; this.bank(); } : null);
  }

  private key(c: string): void {
    if (c === 'KeyP') {
      if (this.state === 'run' && this.paused && this.screens.modalOpen) (document.querySelector('#screens .box .go') as HTMLButtonElement | null)?.click();
      else this.pauseMenu();
    } else if (c === 'KeyM') this.toggleSound();
    else if (this.state === 'shop' && !this.paused) {
      if (this.screens.modalOpen) { if (c === 'Enter' || c === 'Space') (document.querySelector('#screens .box .go') as HTMLButtonElement | null)?.click(); return; }
      if (c === 'Space' || c === 'Enter') (document.getElementById('go') as HTMLButtonElement | null)?.click();
      else if (/^(Digit|Numpad)[1-9]$/.test(c)) this.screens.buyIndex(Number(c.slice(-1)) - 1);
    }
  }

  // ------------------------------------------------------------------ loop
  private frame(now: number): void {
    requestAnimationFrame((n) => this.frame(n));
    if (this.hidden || this.filming) return;
    const raw = this.last ? (now - this.last) / 1000 : STEP;
    this.last = now;
    const dt = Math.min(0.1, Math.max(0, raw));
    this.frames += 1;
    if (this.frozen) { this.draw(0, 1); return; }
    this.tick(dt);
    // Menus sit on a dimmed scene: half rate saves battery and heat.
    if (this.state === 'shop' && this.screens.open && this.frames % 2) return;
    this.draw(this.state === 'shop' ? dt * 2 : this.paused ? 0 : dt * this.timeScale, this.acc / STEP);
  }

  private tick(dt: number): void {
    if (this.state === 'shop' || this.paused) return;
    this.t += dt;
    if (this.stage.hitstop > 0) { this.stage.hitstop -= dt; return; }
    this.acc += dt * this.timeScale;
    let n = 0;
    while (this.acc >= STEP && n < 7) {
      this.acc -= STEP;
      n += 1;
      this.stepOnce();
      if (this.stage.hitstop > 0) { this.acc = 0; break; }
    }
    if (n >= 7) this.acc = 0;
    if (this.state === 'over') {
      this.overFor += dt;
      if (this.overFor > (this.sim.reason === 'clear' ? 2.2 : 1.15)) { this.overFor = -1e9; this.endRun(); }
      return;
    }
    this.hud.frame(dt, this.sim);
    this.tutorial(dt);
    this.missions(dt);
    if (this.coinPileFor > 0) { this.coinPileFor -= dt; if (this.coinPileFor <= 0 && this.coinPile >= 1) this.popAt(this.sim.x, this.sim.d, this.sim.radius * 1.9, `+${fmt(this.coinPile)}`); if (this.coinPileFor <= 0) this.coinPile = 0; }
    this.audio.setRumble(0.1 + Math.min(0.5, this.sim.vs * 0.018) + (this.sim.surging ? 0.25 : 0), this.sim.vs);
  }

  private stepOnce(): void {
    const s = this.sim;
    if (s.over) return;
    if (this.filmHold && !s.over) s.mass = Math.max(s.mass, this.filmHold ** 2);
    s.step(STEP, this.bot ? this.bot.think(s, STEP) : this.input.read(this.stage, s));
    for (const e of s.events) { this.stage.event(e, s); this.react(e); }
    s.events.length = 0;
  }

  private draw(dt: number, alpha: number): void {
    this.stage.render(dt, Math.min(1, alpha), this.sim, this.t, this.state === 'shop');
    if (this.state === 'shop') this.t += dt;
    this.diagnostics();
  }

  private popAt(x: number, d: number, up: number, text: string, cls = ''): void {
    const p = this.stage.project(x, d, up);
    if (p.ok) this.hud.pop(p.x, p.y, text, cls);
  }

  private react(ev: RunEvent): void {
    const s = this.sim;
    const a = this.audio;
    switch (ev.t) {
      case 'drift':
        this.tut.drifts += 1;
        if (ev.e.type === 'cornice') { a.play('scoop'); this.popAt(s.x, s.d, s.radius * 2, 'FLUFFY!', 'big'); } else a.play(Math.random() < 0.5 ? 'snow1' : 'snow2', { vol: 0.5, gap: 0.05, rate: 1.1 - Math.min(0.4, s.vs * 0.012) });
        break;
      case 'eat': {
        const e = ev.e;
        const def = PROPS[e.type];
        const pan = (e.x - s.x) / 18;
        const rate = Math.max(0.6, 1.25 - e.req * 0.018);
        const v = (id: SfxId, vol = 0.7, gap = 0.045): void => a.play(id, { vol, rate, pan, gap });
        if (e.type === 'golden') { a.play('mission'); this.popAt(e.x, e.d, 3, `GOLD! +${fmt(ev.coins)}`, 'big'); }
        else if (e.type === 'goat') v('goat', 0.6, 0.3);
        else if (e.type === 'cow') v('cow', 0.7, 0.3);
        else if (e.type === 'bear') v('roar', 0.6, 0.3);
        else if (e.type === 'train') { a.play('horn', { vol: 0.6, gap: 1.2 }); v('metal', 0.8); }
        else if (e.type === 'snowman') v('scoop', 0.5);
        else if (def.kind === 'person') { a.play(Math.random() < 0.5 ? 'yelp1' : 'yelp2', { vol: 0.45, rate: 0.9 + Math.random() * 0.5, pan, gap: 0.12 }); v('snow1', 0.4); }
        else if (def.kind === 'nature') v(e.req >= 4 ? 'bigwood' : 'wood', 0.55);
        else if (def.kind === 'rock' ) v(e.type === 'icespike' ? 'glass' : 'rock', 0.6);
        else if (def.kind === 'vehicle' || ['lamp', 'pylon', 'cannon', 'billboard'].includes(e.type)) v('metal', 0.6);
        else if (def.kind === 'building' || e.req > 10) { v(e.req < 9 ? 'bigwood' : e.req < 20 ? 'crumble' : 'tower', 0.8, 0.06); if (e.req >= 8) v('glass', 0.3, 0.1); } else v('wood', 0.6);
        if (e.coins > 0) {
          const step = Math.min(SCALE.length * 2 - 1, Math.floor(ev.combo / 3));
          a.play('tick', { vol: 0.3, rate: 2 ** (SCALE[step % SCALE.length] / 12) * (step >= SCALE.length ? 1.5 : 1), gap: 0.05 });
        }
        if (ev.big) { a.play('coin', { vol: 0.5, gap: 0.08 }); this.popAt(e.x, e.d, def.h * 0.7 + 2, `+${fmt(ev.coins)}`, e.req >= s.vs * 0.9 ? 'big' : ''); }
        else { this.coinPile += ev.coins; if (this.coinPileFor <= 0) this.coinPileFor = 0.4; }
        const words: [number, string][] = [[12, 'TASTY!'], [25, 'GREEDY!'], [50, 'UNSTOPPABLE!'], [90, 'MOUNTAIN MUNCHER!'], [140, 'LEGENDARY!'], [200, 'PLANET EATER!']];
        const w = words[this.comboWord];
        if (w && ev.combo >= w[0]) { this.comboWord += 1; this.hud.bannerShow(w[1], `x${w[0]} combo`, 1200); a.play('ready', { vol: 0.8 }); }
        break;
      }
      case 'comboEnd': this.comboWord = 0; break;
      case 'bonk':
        this.comboWord = 0;
        a.play('bonk');
        this.popAt(s.x, s.d, s.radius * 2, `OUCH! -${Math.round(ev.loss * 100)}%`, 'bad');
        break;
      case 'wall':
        this.comboWord = 0;
        if (ev.smashed) {
          a.play('smash');
          a.play('coin', { vol: 0.7 });
          this.hud.bannerShow('SMASH!', `${ZONES[ev.e.zone].wallName} +${fmt(ev.coins)}`, 1700);
          if (this.save.wallsBroken[this.save.mountain] < s.stats.walls) this.platform.happy();
        } else {
          a.play('boom', { vol: 0.8 });
          a.play('bonk');
          this.fail = { need: ev.need, had: ev.had, zone: ev.e.zone };
          this.hud.bannerShow('TOO SMALL!', `Needs size ${fmtSize(ev.need)}`, 1500);
        }
        break;
      case 'zone':
        this.fail = null;
        // Let the smash banner have its moment first.
        setTimeout(() => { if (this.state === 'run' && this.sim === s) this.hud.bannerShow(MOUNTAINS[this.save.mountain].zoneNames[ev.zone], `${s.temp > 0 ? '+' : ''}${s.temp}°C`, 1600); }, 1300);
        break;
      case 'surgeReady':
        a.play('ready', { vol: 0.7 });
        if (!this.save.surgeTaught) { this.tut.surge = 3.5; this.timeScale = 0.3; this.hud.showTip(this.touch ? 'hand' : 'mouse', this.touch ? 'Tap SURGE!' : 'Click to SURGE!', true); }
        break;
      case 'surge':
        a.play('surge');
        a.play('roar', { vol: 0.5 });
        if (this.tut.surge > 0) { this.tut.surge = 0; this.timeScale = 1; this.hud.hideTip(); }
        if (!this.save.surgeTaught) this.save.surgeTaught = true;
        break;
      case 'surgeEnd': break;
      case 'freeze': a.play('freeze'); this.hud.bannerShow('COLD SNAP!', 'No melting for 5 seconds', 1200); break;
      case 'tnt': a.play('boom'); this.hud.bannerShow('KABOOM!', '', 1100); break;
      case 'splash': a.play('splash'); a.play('win'); this.hud.bannerShow('SPLASH!', `You ate ${MOUNTAINS[this.save.mountain].name}`, 2600); break;
      case 'end':
        this.state = 'over';
        this.timeScale = 1;
        this.hud.hideTip();
        a.setRumble(0, 1);
        if (ev.reason !== 'clear') { a.play('fail', { vol: 0.8 }); a.duckMusic(0.35); this.hud.bannerShow(ev.reason === 'melt' ? 'MELTED!' : ev.reason === 'wall' ? 'SPLAT!' : 'CRUNCH!', '', 1300); }
        break;
    }
  }

  private missions(dt: number): void {
    this.missionTick -= dt;
    if (this.missionTick > 0) return;
    this.missionTick = 0.25;
    for (const m of this.save.missions) {
      if (this.missionsShown.has(m.id)) continue;
      const def = MISSIONS[m.id];
      if (missionProgress(m, this.sim.stats) < def.goal) continue;
      this.missionsShown.add(m.id);
      this.hud.toast(`<i class="ic">${ICON.check}</i>${def.text(this.save.mountain)} +${fmt(def.reward)}`);
      this.audio.play('mission', { vol: 0.8 });
    }
  }

  /** Teaches by playing: each tip leaves as soon as the player has done the thing. */
  private tutorial(dt: number): void {
    const u = this.tut;
    const s = this.sim;
    if (u.surge > 0) { u.surge -= dt; if (u.surge <= 0) { this.timeScale = 1; this.hud.hideTip(); } return; }
    u.t += dt;
    if (u.step === 0 && ((this.input.used > 260 && u.t > 2) || u.t > 7)) { u.step = 1; u.t = 0; u.drifts = 0; this.hud.showTip('fluff', 'Eat snow to grow!'); }
    else if (u.step === 1 && ((u.drifts >= 4 && u.t > 2) || u.t > 7)) { u.step = 2; u.t = 0; this.hud.hideTip(); }
    else if (u.step === 2 || u.step === 9) {
      if (!u.ring) {
        for (const e of s.ents) if (e.state === 0 && e.type !== 'wall' && e.req > s.biteSize && e.d - s.d < 46 && e.d > s.d && Math.abs(e.x - s.x) < 16) { u.ring = true; u.step = 3; u.t = 0; this.hud.showTip('close', 'Red ring? Too big. Dodge!'); break; }
      } else if (!u.wall && s.zone === 0 && ZONES[0].length - s.d < 150) { u.wall = true; u.step = 3; u.t = 0; this.hud.showTip('jaws', `Reach size ${fmtSize(ZONES[0].wallReq * s.scale)} to smash the wall!`); }
    } else if (u.step === 3 && u.t > 3.2) { u.step = 2; this.hud.hideTip(); }
  }

  // ------------------------------------------------------------------ tests
  private diagnostics(): void {
    if (!HOOKS) return;
    const s = this.sim;
    const i = this.stage.renderer.info;
    const c = this.stage.renderer.domElement;
    window.__THREE_GAME_DIAGNOSTICS__ = {
      frame: this.frames, elapsed: this.t, score: Math.round(s.stats.coins), targetScore: MOUNTAIN_LENGTH, complete: s.over && s.reason === 'clear', state: this.state, paused: this.paused,
      quality: this.stage.qualityLevel, size: s.size, surge: s.surgeMeter, audio: this.audio.state, sdk: this.platform.connected,
      player: { position: { x: s.x, y: 0, z: -s.d }, speed: s.speed },
      renderer: { calls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures },
      canvas: { clientWidth: c.clientWidth, clientHeight: c.clientHeight, width: c.width, height: c.height, dpr: this.stage.renderer.getPixelRatio() },
    };
  }

  private installHooks(): void {
    if (!HOOKS) return;
    const at = (m: number, zone: number, off: number, size: number): void => {
      this.save.mountain = m;
      this.save.unlocked = Math.max(this.save.unlocked, m);
      this.save.runs = Math.max(this.save.runs, 6);
      this.save.best[m] = Math.max(this.save.best[m], ZONE_START[zone] + 300);
      this.startRun();
      const s = this.sim;
      s.d = s.prevD = Math.max(0, ZONE_START[zone] + off);
      s.mass = size ** 2;
      s.surgeMeter = 0.7;
      s.stats.coins = 40 * (zone + 1) ** 3;
      this.hud.clearText();
      this.hooksAdvance(1.6, 0.9, size);
    };
    const states: Record<string, () => void> = {
      'active-play': () => at(0, 1, 260, 8), start: () => { this.save = loadSave(null, Date.now()); this.startRun(); },
      summit: () => at(0, 0, 150, 4.2), forest: () => at(0, 1, 260, 8), resort: () => at(0, 2, 300, 12.5), village: () => at(0, 3, 330, 19), town: () => at(0, 4, 330, 25), city: () => at(0, 5, 400, 31), sea: () => at(0, 5, 800, 36),
      sugar: () => at(1, 3, 330, 18), magma: () => at(2, 5, 300, 31), 'sugar-forest': () => at(1, 1, 260, 8), 'magma-forest': () => at(2, 1, 260, 8),
      shop: () => { this.save.runs = 6; this.save.coins = 900; for (const u of UPGRADES) this.save.levels[u.id] = 4; at(0, 1, 200, 7); this.sim.finish('melt'); this.sim.events.length = 0; this.bank(); },
      riders: () => { states.shop(); this.screens.riders(); }, book: () => { states.shop(); this.screens.book(); }, peaks: () => { states.shop(); this.screens.peaks(); },
      settings: () => { at(0, 1, 260, 8); this.pauseMenu(); },
      gift: () => { states.shop(); this.screens.gift('Daily Snowglobe', 'Come back tomorrow for a bigger one.', 640, 2, () => undefined); },
      revive: () => { at(0, 1, 260, 8); this.paused = true; this.screens.revive('6.1', () => undefined, () => undefined); },
    };
    window.__THREE_GAME_TEST_HOOKS__ = {
      seed: (v) => { this.seedNext = v; },
      setState: (name) => {
        const f = states[name];
        if (!f) throw new Error(`Unknown state: ${name}`);
        this.stage.autoQuality = false;
        this.frozen = false;
        this.seedNext ??= 5;
        f();
        return { state: name };
      },
      setPausedForScreenshot: (p) => { this.frozen = p; },
      setReducedMotion: (v) => this.stage.setReducedMotion(v),
      hideDebugUi: () => undefined,
      advance: (sec, skill = 0.8) => { this.hooksAdvance(sec, skill); return { distance: this.sim.d, size: this.sim.size, over: this.sim.over }; },
      save: () => structuredClone(this.save),
      filmStart: (m, zone, off, size) => {
        this.filming = true;
        this.stage.autoQuality = false;
        this.save.surgeTaught = true;
        this.seedNext ??= 5;
        at(m, zone, off, size);
        this.filmHold = size;
        this.hud.clearText();
        this.bot = new Bot(1, createRng(4));
      },
      filmFrame: (dt) => { this.filmHold *= 1 + dt * 0.018; this.tick(dt); this.draw(this.paused ? 0 : dt * this.timeScale, this.acc / STEP); },
      runAt: (fps, sec) => {
        // Drives the real frame loop at a chosen refresh rate; everything else is identical.
        this.frozen = true;
        this.stage.autoQuality = false;
        this.save = loadSave(null, 0);
        this.save.runs = 9;
        this.save.surgeTaught = true;
        this.seedNext = 5;
        this.startRun();
        this.bot = new Bot(0.95, createRng(3));
        const n = Math.round(sec * fps);
        for (let i = 0; i < n; i += 1) { this.tick(1 / fps); this.stage.hitstop = 0; }
        return { distance: this.sim.d, size: this.sim.size, x: this.sim.x, simTime: this.sim.stats.time };
      },
    };
  }

  private hooksAdvance(sec: number, skill: number, hold = 0): void {
    const bot = new Bot(skill, createRng(11));
    const n = Math.round(sec / STEP);
    for (let i = 0; i < n && !this.sim.over; i += 1) {
      if (hold) this.sim.mass = Math.max(this.sim.mass, hold ** 2);
      this.sim.step(STEP, bot.think(this.sim, STEP));
      this.t += STEP;
      for (const e of this.sim.events) { this.stage.event(e, this.sim); if (n - i < 90 || e.t === 'end') this.react(e); }
      this.sim.events.length = 0;
      this.stage.hitstop = 0;
      if (n - i < 50 && i % 2 === 0) this.stage.render(STEP * 2, 1, this.sim, this.t, false);
      if (n - i < 90) this.hud.frame(STEP, this.sim);
    }
  }
}
