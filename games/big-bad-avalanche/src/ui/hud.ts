import { MOUNTAINS, MOUNTAIN_LENGTH, ZONES, ZONE_START } from '../sim/config';
import { fmt, MISSIONS, missionProgress } from '../sim/progress';
import type { Save } from '../sim/progress';
import type { RunSim } from '../sim/run';
import { fmtSize } from '../view/stage';
import { button, el, setText } from './dom';
import { ICON } from './icons';

const SEG_COLORS = ['#ffffff', '#4fb58d', '#ff8a7a', '#ffd36b', '#9be07a', '#7ab8ff'];

export interface HudActions { pause: () => void; sound: () => void; surge: () => void }

/** Everything drawn over the slope while playing. */
export class Hud {
  readonly root = el('div', 'off');
  private readonly coins = el('div', 'coins num', `<i class="ic">${ICON.coin}</i><b class="ol">0</b>`);
  private readonly coinsN: HTMLElement;
  private readonly track = el('div', 'track');
  private readonly segs: HTMLElement[] = [];
  private readonly gates: HTMLElement[] = [];
  private readonly me = el('i', 'me', ICON.flake);
  private readonly best = el('i', 'best', ICON.flag);
  private readonly temp = el('div', 'temp num');
  private readonly soundBtn: HTMLButtonElement;
  private readonly size = el('div', 'size', '<div class="ball"><span>SIZE</span><b class="num"></b></div><div class="need"><div class="cap"></div><div class="meter"><i></i></div></div>');
  private readonly sizeN: HTMLElement;
  private readonly cap: HTMLElement;
  private readonly meter: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly surge: HTMLButtonElement;
  private readonly combo = el('div', 'combo hide', '<b class="num ol"></b><span class="num ol"></span><i></i>');
  private readonly comboN: HTMLElement;
  private readonly comboB: HTMLElement;
  private readonly comboC: HTMLElement;
  private readonly todo = el('div', 'todo');
  private readonly pops = el('div');
  private readonly banner = el('div', 'banner num ol');
  private readonly toastEl = el('div', 'toast num');
  private readonly tip = el('div', 'tip hide');
  private readonly hot = el('div', 'edge hot');
  private readonly fast = el('div', 'edge fast');
  private readonly cold = el('div', 'edge cold');
  private readonly free: HTMLElement[] = [];
  private toasts: string[] = [];
  private toastBusy = false;
  private lastCombo = 0;
  private lastCoins = -1;
  private bumpAt = 0;
  private todoFor = 0;
  private live = 0;

  constructor(parent: HTMLElement, a: HudActions) {
    this.root.id = 'hud';
    this.pops.id = 'pops';
    this.coinsN = this.coins.querySelector('b')!;
    const bar = el('div', 'bar');
    ZONES.forEach((z, i) => {
      const s = el('div', 'seg', '<i></i>');
      s.style.flex = String(z.length);
      s.style.setProperty('--c', SEG_COLORS[i]);
      bar.append(s);
      this.segs.push(s.firstElementChild as HTMLElement);
      const g = el('div', 'gate num');
      g.style.left = `${((ZONE_START[i] + z.length) / MOUNTAIN_LENGTH) * 100}%`;
      this.gates.push(g);
    });
    this.track.append(bar, ...this.gates, this.best, this.me);
    const corner = el('div', 'corner');
    this.soundBtn = button('sq', ICON.sound, 'Sound', a.sound);
    corner.append(this.temp, this.soundBtn, button('sq', ICON.pause, 'Pause', a.pause));
    this.sizeN = this.size.querySelector('b')!;
    this.cap = this.size.querySelector('.cap')!;
    this.meter = this.size.querySelector('.meter')!;
    this.fill = this.size.querySelector('.meter i')!;
    this.surge = button('surge', `<div class="in"><i class="ic">${ICON.surge}</i></div><span class="key num"></span>`, 'Surge', a.surge);
    this.comboN = this.combo.querySelector('b')!;
    this.comboC = this.combo.querySelector('span')!;
    this.comboB = this.combo.querySelector('i')!;
    for (let i = 0; i < 12; i += 1) { const p = el('div', 'pop num ol'); p.style.opacity = '0'; this.pops.append(p); this.free.push(p); }
    this.root.append(this.hot, this.fast, this.cold, this.pops, this.coins, this.todo, this.track, corner, this.size, this.surge, this.combo, this.banner, this.toastEl, this.tip);
    parent.append(this.root);
  }

  show(on: boolean): void { this.root.classList.toggle('off', !on); }
  setTouch(touch: boolean): void { setText(this.surge.querySelector('.key')!, touch ? 'TAP' : 'CLICK'); }
  setSound(on: boolean): void { this.soundBtn.innerHTML = on ? ICON.sound : ICON.mute; }

  start(sim: RunSim, save: Save): void {
    this.lastCoins = -1;
    this.lastCombo = 0;
    this.toasts = [];
    this.live = 0;
    this.combo.classList.add('hide');
    this.hideTip();
    ZONES.forEach((z, i) => setText(this.gates[i], fmtSize(z.wallReq * sim.scale)));
    const b = save.best[sim.cfg.mountain];
    this.best.style.display = b > 60 ? '' : 'none';
    this.best.style.left = `${Math.min(100, (b / MOUNTAIN_LENGTH) * 100)}%`;
    this.todo.innerHTML = '';
    if (save.runs > 0) for (const m of save.missions) {
      const d = MISSIONS[m.id];
      const have = missionProgress(m);
      this.todo.append(el('div', '', `<span>${d.text(sim.cfg.mountain)}${d.scope === 'total' && d.goal > 1 ? ` (${fmt(have)}/${fmt(d.goal)})` : ''}</span><em>+${fmt(d.reward)}</em>`));
    }
    this.todo.classList.toggle('away', save.runs === 0);
    this.todoFor = 6;
  }

  frame(dt: number, sim: RunSim): void {
    this.live += dt;
    const s = sim.stats;
    const c = Math.floor(s.coins);
    if (c !== this.lastCoins) {
      setText(this.coinsN, fmt(c));
      if (c > this.lastCoins && this.live - this.bumpAt > 0.25) { this.bumpAt = this.live; this.coins.classList.remove('bump'); void this.coins.offsetWidth; this.coins.classList.add('bump'); }
      this.lastCoins = c;
    }
    if (this.todoFor > 0) { this.todoFor -= dt; if (this.todoFor <= 0) this.todo.classList.add('away'); }
    const d = sim.stats.dist;
    this.me.style.left = `${(d / MOUNTAIN_LENGTH) * 100}%`;
    let next = -1;
    const bite = sim.biteSize;
    ZONES.forEach((z, i) => {
      const k = Math.max(0, Math.min(1, (d - ZONE_START[i]) / z.length));
      this.segs[i].style.transform = `scaleX(${k.toFixed(3)})`;
      const passed = d >= ZONE_START[i] + z.length - 5;
      this.gates[i].classList.toggle('done', passed);
      if (!passed && next < 0) next = i;
      this.gates[i].classList.toggle('next', next === i);
      this.gates[i].classList.toggle('ok', next === i && bite >= z.wallReq);
    });
    const T = sim.temp;
    setText(this.temp, `${T > 0 ? '+' : ''}${T}°C`);
    this.temp.style.setProperty('--tc', T < -8 ? '#2f8be8' : T < 0 ? '#38a6c6' : T < 8 ? '#e8a100' : '#e8542b');
    setText(this.sizeN, fmtSize(sim.size));
    if (next >= 0) {
      const need = ZONES[next].wallReq * sim.scale;
      const have = sim.biteSize * sim.scale;
      const ok = have >= need;
      setText(this.cap, ok ? 'Wall? No problem!' : `Next wall needs ${fmtSize(need)}`);
      this.fill.style.transform = `scaleX(${Math.min(1, have / need).toFixed(3)})`;
      this.meter.classList.toggle('ok', ok);
    } else setText(this.cap, 'Into the sea!');
    const low = sim.vs < 1.75 && s.time > 3 && !sim.over;
    this.size.classList.toggle('low', low);
    this.hot.style.opacity = low ? String(0.45 + 0.4 * Math.sin(this.live * 9)) : '0';
    this.fast.style.opacity = sim.surging ? '1' : '0';
    this.cold.style.opacity = sim.freezeLeft > 0 ? String(Math.min(1, sim.freezeLeft)) : '0';
    this.surge.style.setProperty('--v', sim.surging ? '1' : sim.surgeMeter.toFixed(3));
    this.surge.classList.toggle('ready', sim.surgeMeter >= 1 && !sim.surging);
    this.surge.classList.toggle('on', sim.surging);
    const n = Math.floor(sim.combo);
    if (n >= 5) {
      this.combo.classList.remove('hide');
      setText(this.comboN, `x${n}`);
      setText(this.comboC, `coins ${sim.comboMult.toFixed(1)}x`);
      this.comboB.style.transform = `scaleX(${Math.max(0, sim.comboLeft / 1.25).toFixed(2)})`;
      if (n !== this.lastCombo) this.comboN.animate([{ transform: 'scale(1.35)' }, { transform: 'scale(1)' }], { duration: 160 });
      this.lastCombo = n;
    } else this.combo.classList.add('hide');
  }

  pop(x: number, y: number, text: string, cls = ''): void {
    const p = this.free.shift();
    if (!p) return;
    this.free.push(p);
    p.className = `pop num ol ${cls}`;
    p.textContent = text;
    const big = cls !== '';
    const j = (Math.random() - 0.5) * 40;
    p.getAnimations().forEach((q) => q.cancel());
    p.animate([
      { transform: `translate(${x}px, ${y}px) translate(-50%, -50%) scale(.4)`, opacity: 1 },
      { transform: `translate(${x + j * 0.4}px, ${y - 34}px) translate(-50%, -50%) scale(${big ? 1.2 : 1.05})`, opacity: 1, offset: 0.22 },
      { transform: `translate(${x + j}px, ${y - (big ? 100 : 76)}px) translate(-50%, -50%) scale(1)`, opacity: 1, offset: 0.7 },
      { transform: `translate(${x + j}px, ${y - (big ? 116 : 90)}px) translate(-50%, -50%) scale(.7)`, opacity: 0 },
    ], { duration: big ? 1000 : 700, easing: 'ease-out' });
  }

  bannerShow(big: string, small = '', ms = 1700): void {
    this.banner.innerHTML = `${big}${small ? `<small>${small}</small>` : ''}`;
    this.banner.getAnimations().forEach((q) => q.cancel());
    this.banner.animate([{ transform: 'scale(1.9)', opacity: 0 }, { transform: 'scale(1)', opacity: 1, offset: 0.13 }, { transform: 'scale(1.02)', opacity: 1, offset: 0.8 }, { transform: 'scale(1.02) translateY(-2rem)', opacity: 0 }], { duration: ms, easing: 'ease-out' });
  }

  /** Drop banners and pop-ups left over from before a jump (test and capture hooks). */
  clearText(): void { for (const e of [this.banner, ...this.free]) e.getAnimations().forEach((q) => q.cancel()); }

  toast(html: string): void { this.toasts.push(html); this.nextToast(); }
  private nextToast(): void {
    if (this.toastBusy || !this.toasts.length) return;
    this.toastBusy = true;
    this.toastEl.innerHTML = this.toasts.shift()!;
    const up = 'translate(-50%, -14rem)';
    const a = this.toastEl.animate([{ transform: up }, { transform: 'translate(-50%, 0)', offset: 0.1 }, { transform: 'translate(-50%, 0)', offset: 0.88 }, { transform: up }], { duration: 2300, easing: 'ease-out' });
    a.onfinish = () => { this.toastBusy = false; this.nextToast(); };
  }

  showTip(icon: string, text: string, sway = false): void {
    this.tip.innerHTML = `<i class="ic${sway ? ' sway' : ''}">${ICON[icon]}</i><span>${text}</span>`;
    this.tip.classList.remove('hide');
  }
  hideTip(): void { this.tip.classList.add('hide'); }

  mountainName(m: number, zone: number): string { return MOUNTAINS[m].zoneNames[zone]; }
}
