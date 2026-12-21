import { h, svg, ICONS, iconButton } from './dom';
import type { GameController } from '../core/GameController';
import type { SceneManager } from '../rendering/SceneManager';
import { rgbToHex } from '../colors/ColorMath';
import { formatAccuracy } from '../colors/ColorAccuracy';
import { PIGMENTS } from '../colors/Pigments';
import { compTotal, UNIT } from '../core/Liquid';
import type { Settings } from '../services/SaveManager';

export interface GameplayUIHooks {
  menu(): void;
  restart(): void;
  settings(): void;
  undo(): void;
  hint(): void;
  extra(): void;
}


/** Gameplay HUD: header, target swatches, world-anchored accuracy chips, bottom actions. */
export class GameplayUI {
  readonly root: HTMLDivElement;
  private title = h('div', { class: 'lvl' });
  private chapter = h('div', { class: 'chap' });
  private targetsBar = h('div', { class: 'targets-bar' });
  private labels = h('div', { class: 'labels' });
  private undoBtn: HTMLButtonElement;
  private hintBtn: HTMLButtonElement;
  private hintBadge = h('span', { class: 'badge' }, '0');
  private extraBtn: HTMLButtonElement;
  private extraBadge = h('span', { class: 'badge' }, '1');
  private movesEl = h('b', {}, '0');
  private tip = h('div', { class: 'tip panel hide' });
  private tipTimer: number | null = null;
  readonly top: HTMLDivElement;
  readonly bottom: HTMLDivElement;
  private tubeLabels: { top: HTMLDivElement | null; bottom: HTMLDivElement }[] = [];
  private targetCards: HTMLDivElement[] = [];
  settings!: Settings;
  bottomExtra: HTMLElement | null = null;

  constructor(parent: HTMLElement, private ctrl: GameController, private scene: SceneManager, hooks: GameplayUIHooks) {
    this.undoBtn = iconButton(ICONS.undo, 'Undo (Z)', () => hooks.undo());
    this.hintBtn = iconButton(ICONS.hint, 'Hint (H)', () => hooks.hint());
    this.hintBtn.append(this.hintBadge);
    this.extraBtn = iconButton(ICONS.plusTube, 'Extra mixing tube (E)', () => hooks.extra());
    this.extraBtn.append(this.extraBadge);
    this.top = h('div', { class: 'hud-top' },
      h('div', { class: 'hud-btns' }, iconButton(ICONS.home, 'Menu', () => hooks.menu())),
      h('div', { class: 'hud-title' }, this.title, this.chapter),
      h('div', { class: 'hud-btns' }, iconButton(ICONS.restart, 'Restart (R)', () => hooks.restart()), iconButton(ICONS.settings, 'Settings', () => hooks.settings())),
      this.targetsBar,
    );
    this.bottom = h('div', { class: 'hud-bottom' },
      this.undoBtn,
      h('div', { class: 'moves' }, this.movesEl, 'pours'),
      this.hintBtn,
      this.extraBtn,
    );
    this.root = h('div', { class: 'hud screen' }, this.labels, this.top, this.bottom, this.tip);
    parent.append(this.root);
  }

  show(on: boolean): void {
    this.root.classList.toggle('show', on);
  }

  /** Rebuild per-level elements. */
  setup(title: string, chapter: string, lab: boolean): void {
    this.title.textContent = title;
    this.chapter.textContent = chapter;
    this.targetsBar.innerHTML = '';
    this.targetCards = [];
    for (const t of this.ctrl.level.targets) {
      const card = h('div', { class: 'target-card panel' },
        h('div', { class: 'swatch', style: `background:${t.hex}` }, h('span', { class: 'tick' }, svg(ICONS.check))),
        h('div', { class: 'target-info' }, h('span', { class: 'tname' }, t.name), h('span', { class: 'tvol' }, ''), h('span', { class: 'tacc' }, '')),
      );
      card.setAttribute('aria-label', `Target ${t.name}, ${t.volume} units`);
      this.targetCards.push(card);
      this.targetsBar.append(card);
    }
    this.hintBtn.style.display = lab ? 'none' : '';
    this.extraBtn.style.display = lab ? 'none' : '';
    this.rebuildLabels();
    this.refresh();
    requestAnimationFrame(() => this.applyInsets());
  }

  rebuildLabels(): void {
    this.labels.innerHTML = '';
    this.tubeLabels = this.ctrl.state.tubes.map((t, i) => {
      const top = t.role === 'target' ? h('div', { class: 'tube-label acc-chip panel' }) : null;
      const bottom = h('div', { class: 'tube-label' });
      if (top) this.labels.append(top);
      this.labels.append(bottom);
      void i;
      return { top, bottom };
    });
  }

  applyInsets(): void {
    const tb = this.top.getBoundingClientRect();
    const bb = this.bottom.getBoundingClientRect();
    const er = this.bottomExtra?.getBoundingClientRect();
    const extra = er && er.height > 0 ? er : undefined;
    const bottomInset = Math.max(window.innerHeight - bb.top, extra ? window.innerHeight - extra.top : 0);
    this.scene.setInsets({ top: tb.bottom + 8, bottom: bottomInset + 6, left: 8, right: 8 });
    document.documentElement.style.setProperty('--toast-top', `${Math.round(tb.bottom + 10)}px`);
    document.documentElement.style.setProperty('--tip-bottom', `${Math.round(bottomInset + 4)}px`);
  }

  setHints(count: number, adAvailable: boolean): void {
    this.hintBadge.textContent = count > 0 ? String(count) : adAvailable ? '+' : '0';
    this.hintBadge.classList.toggle('ad', count <= 0 && adAvailable);
  }

  setExtra(available: boolean, label: string, ad: boolean): void {
    this.extraBtn.disabled = !available;
    this.extraBadge.textContent = label;
    this.extraBadge.classList.toggle('ad', ad);
  }

  refresh(): void {
    const ctrl = this.ctrl;
    this.undoBtn.disabled = !ctrl.canUndo();
    this.movesEl.textContent = String(ctrl.moves);
    if (this.tubeLabels.length !== ctrl.state.tubes.length) this.rebuildLabels();
    const statuses = ctrl.targets();
    for (const s of statuses) {
      const card = this.targetCards[s.index];
      if (!card) continue;
      card.classList.toggle('done', s.matched);
      (card.querySelector('.tvol') as HTMLElement).textContent = `${s.volume} / ${s.required} units`;
      const acc = card.querySelector('.tacc') as HTMLElement;
      acc.textContent = s.volume > 0 ? (this.settings.showNumbers ? `${formatAccuracy(s.accuracy)} match` : s.matched ? 'Matched' : '') : 'Empty';
      acc.style.color = s.matched ? 'var(--gold)' : 'var(--ink-soft)';
    }
    ctrl.state.tubes.forEach((t, i) => {
      const lab = this.tubeLabels[i];
      if (!lab) return;
      const units = compTotal(t.comp) / UNIT;
      const rgb = ctrl.tubeColor(i);
      if (lab.top) {
        const st = statuses.find((s) => s.tube === i);
        const acc = st?.accuracy ?? 0;
        const deg = Math.round((acc / 100) * 360);
        const ringCol = st?.matched ? 'var(--gold)' : acc > 90 ? '#6ff0b4' : acc > 70 ? '#ffd36e' : '#ff8fa8';
        lab.top.classList.toggle('ok', !!st?.matched);
        lab.top.innerHTML = '';
        const target = ctrl.level.targets[t.target ?? 0];
        lab.top.append(
          h('span', { class: 'ring', style: `background:conic-gradient(${ringCol} ${deg}deg, rgba(255,255,255,0.15) ${deg}deg);${rgb ? `--mix:${rgbToHex(rgb)}` : `--tgt:${target.hex}`}` }),
          h('span', {}, units > 0 ? (this.settings.showNumbers ? formatAccuracy(acc) : st?.matched ? '✓' : '…') : h('span', { class: 'swatch', style: `display:inline-block;width:16px;height:16px;border-radius:5px;border-width:1px;vertical-align:middle;background:${target.hex}` })),
          h('span', { class: 'vol' }, `${units}/${t.capacity}`),
        );
      }
      lab.bottom.innerHTML = '';
      const role = t.role === 'target' ? 'Target' : t.role === 'mix' ? 'Mixing' : 'Tube';
      lab.bottom.setAttribute('aria-label', `${role} ${i + 1}, ${units} of ${t.capacity} units`);
      if (this.settings.pigmentLabels && units > 0) {
        const total = compTotal(t.comp);
        const bar = h('div', { class: 'comp-chip' });
        let sym = '';
        t.comp.forEach((v, p) => {
          if (v <= 0) return;
          const pig = PIGMENTS[p];
          const hex = rgbToHex(mixHex(p));
          bar.append(h('span', { style: `width:${(v / total) * 100}%;background:${hex}` }));
          const share = Math.round((v / UNIT) * 10) / 10;
          sym += `${pig.symbol}${share % 1 === 0 ? share : share.toFixed(1)} `;
        });
        lab.bottom.append(bar, h('div', { class: 'sym-row' }, sym.trim()));
      }
      if (this.settings.showNumbers) lab.bottom.append(h('div', { class: 'units-chip' }, `${units}`, h('span', { class: 'cap' }, `/${t.capacity}`)));
    });
  }

  /** Called every frame: keep labels pinned to their tubes. */
  updatePositions(): void {
    // Measure on-screen tube pitch so labels shrink instead of overlapping on tight layouts.
    let pitch = Infinity;
    for (let i = 1; i < this.scene.tubes.length; i++) {
      const a = this.scene.tubeScreenRect(i - 1), c = this.scene.tubeScreenRect(i);
      if (Math.abs(a.bottomY - c.bottomY) < 4) pitch = Math.min(pitch, Math.abs(c.topX - a.topX));
    }
    this.labels.classList.toggle('compact', pitch < 96);
    this.labels.classList.toggle('tight', pitch < 50);
    for (let i = 0; i < this.tubeLabels.length; i++) {
      if (!this.scene.tubes[i]) continue;
      const r = this.scene.tubeScreenRect(i);
      const lab = this.tubeLabels[i];
      if (lab.top) lab.top.style.transform = `translate(${r.topX}px, ${r.topY - 10}px) translate(-50%, -100%)`;
      lab.bottom.style.transform = `translate(${r.topX}px, ${r.bottomY + 6}px) translate(-50%, 0)`;
      lab.bottom.style.left = '0';
      lab.bottom.style.top = '0';
      if (lab.top) {
        lab.top.style.left = '0';
        lab.top.style.top = '0';
      }
    }
  }

  showTip(text: string, ms = 4200): void {
    this.tip.textContent = text;
    this.tip.classList.remove('hide');
    if (this.tipTimer) clearTimeout(this.tipTimer);
    this.tipTimer = window.setTimeout(() => this.tip.classList.add('hide'), ms);
  }

  hideTip(): void {
    this.tip.classList.add('hide');
  }

  pulseTarget(i: number): void {
    const c = this.targetCards[i];
    if (!c) return;
    c.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.08)' }, { transform: 'scale(1)' }], { duration: 450, easing: 'cubic-bezier(.2,1.6,.4,1)' });
  }
}

import { mixPigments } from '../colors/PigmentMixer';
const pureCache: Record<number, [number, number, number]> = {};
function mixHex(p: number): [number, number, number] {
  if (!pureCache[p]) {
    const a = [0, 0, 0, 0, 0];
    a[p] = 1;
    pureCache[p] = mixPigments(a).rgb;
  }
  return pureCache[p];
}
