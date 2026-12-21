import { h, svg, ICONS, iconButton } from './dom';
import type { GameController } from '../core/GameController';
import type { SceneManager } from '../rendering/SceneManager';
import { rgbToHex, labToLch, type Lab } from '../colors/ColorMath';
import { formatAccuracy } from '../colors/ColorAccuracy';
import { PIGMENTS } from '../colors/Pigments';
import { mixCached, mixPigments } from '../colors/PigmentMixer';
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

const PURE_HEX = PIGMENTS.map((p) => {
  const a = [0, 0, 0, 0, 0];
  a[p.id] = 1;
  return rgbToHex(mixPigments(a).rgb);
});

/**
 * Plain-language nudge comparing the current mixture to the target, without
 * revealing the recipe. Picks the single most important perceptual difference.
 */
export function mixAdvice(mix: Lab, target: Lab): string {
  const [mL, mC] = labToLch(mix);
  const [tL, tC] = labToLch(target);
  const dL = mL - tL;
  const dC = mC - tC;
  // Warmth axis: reds/yellows (+a, +b) vs greens/blues (−a, −b), relative to the target.
  const dW = (mix[1] - target[1]) * 0.45 + (mix[2] - target[2]) * 0.55;
  const sL = Math.abs(dL), sC = Math.abs(dC) * 0.75, sW = Math.abs(dW) * 0.8;
  const top = Math.max(sL, sC, sW);
  if (top < 1.6) return 'Almost there';
  if (top === sL) return dL > 0 ? 'Too light' : 'Too dark';
  if (top === sW) return dW > 0 ? 'Too warm' : 'Too cool';
  return dC > 0 ? 'Too saturated' : 'Not saturated enough';
}

interface Cmp {
  root: HTMLDivElement;
  mix: HTMLDivElement;
  match: HTMLSpanElement;
  vol: HTMLSpanElement;
  fill: HTMLSpanElement;
  advice: HTMLDivElement;
}

interface TubeLabel {
  top: HTMLDivElement | null;
  bottom: HTMLDivElement;
  cue: HTMLDivElement;
}

/**
 * Gameplay HUD: a quiet header, the TARGET | YOUR MIX comparison panel,
 * labels pinned to tubes (units, symbols, valid-destination cues) and the
 * first-level gesture guide.
 */
export class GameplayUI {
  readonly root: HTMLDivElement;
  private title = h('div', { class: 'lvl' });
  private chapter = h('div', { class: 'chap' });
  private compare = h('div', { class: 'compare-bar', role: 'status', 'aria-live': 'polite' });
  private labels = h('div', { class: 'labels' });
  private undoBtn: HTMLButtonElement;
  private hintBtn: HTMLButtonElement;
  private hintBadge = h('span', { class: 'badge' }, '0');
  private extraBtn: HTMLButtonElement;
  private extraBadge = h('span', { class: 'badge' }, '1');
  private movesEl = h('b', {}, '0');
  private tip = h('div', { class: 'tip panel hide' });
  private hand = h('div', { class: 'tut-hand', 'aria-hidden': 'true' });
  private tipTimer: number | null = null;
  readonly top: HTMLDivElement;
  readonly bottom: HTMLDivElement;
  private tubeLabels: TubeLabel[] = [];
  private cmps: Cmp[] = [];
  settings!: Settings;
  bottomExtra: HTMLElement | null = null;
  /** Extra element (Color the World artwork) whose box the 3D view must avoid. */
  sideExtra: HTMLElement | null = null;
  /** Called before insets are measured so side panels can position themselves. */
  beforeInsets: ((top: number, bottom: number) => void) | null = null;
  /** First-level guide: animate a tap on `from`, then on `to`, until the first pour. */
  tutorial: { from: number; to: number } | null = null;
  private tutPhase = -1;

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
      this.compare,
    );
    this.bottom = h('div', { class: 'hud-bottom' },
      this.undoBtn,
      h('div', { class: 'moves' }, this.movesEl, 'pours'),
      this.hintBtn,
      this.extraBtn,
    );
    this.root = h('div', { class: 'hud screen' }, this.labels, this.hand, this.top, this.bottom, this.tip);
    parent.append(this.root);
  }

  show(on: boolean): void {
    this.root.classList.toggle('show', on);
  }

  /** Rebuild per-level elements. `assists` = hint and extra-tube buttons. */
  setup(title: string, chapter: string, assists: boolean): void {
    this.title.textContent = title;
    this.chapter.textContent = chapter;
    this.compare.innerHTML = '';
    this.cmps = [];
    const targets = this.ctrl.level.targets;
    this.compare.classList.toggle('multi', targets.length > 1);
    this.compare.style.display = targets.length ? '' : 'none';
    for (const t of targets) {
      const mix = h('div', { class: 'sw empty' }, h('span', { class: 'sw-label' }, 'Your mix'));
      const fill = h('span', { class: 'fill' });
      const need = h('span', { class: 'need', style: `left:${this.ctrl.level.minAccuracy}%` });
      const match = h('span', { class: 'match' });
      const vol = h('span', { class: 'vol' });
      const advice = h('div', { class: 'advice' });
      const root = h('div', { class: 'cmp panel', 'aria-label': `Target ${t.name}` },
        h('div', { class: 'pair' },
          h('div', { class: 'sw', style: `background:${t.hex}` }, h('span', { class: 'sw-label' }, 'Target')),
          mix,
          h('span', { class: 'check' }, svg(ICONS.check)),
        ),
        h('div', { class: 'info' },
          h('div', { class: 'tname' }, t.name),
          h('div', { class: 'row' }, match, vol),
        ),
        h('div', { class: 'info' }, h('div', { class: 'prec', title: `Needs ${this.ctrl.level.minAccuracy}%` }, fill, need), advice),
      );
      this.cmps.push({ root, mix, match, vol, fill, advice });
      this.compare.append(root);
    }
    this.hintBtn.style.display = assists ? '' : 'none';
    this.extraBtn.style.display = assists ? '' : 'none';
    this.rebuildLabels();
    this.refresh();
    requestAnimationFrame(() => this.applyInsets());
  }

  rebuildLabels(): void {
    this.labels.innerHTML = '';
    this.tubeLabels = this.ctrl.state.tubes.map((t) => {
      const top = t.role === 'target' ? h('div', { class: 'tube-label tag-chip' }) : null;
      const bottom = h('div', { class: 'tube-label' });
      const cue = h('div', { class: 'dest-cue', 'aria-hidden': 'true' }, svg('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>'));
      if (top) this.labels.append(top);
      this.labels.append(bottom, cue);
      return { top, bottom, cue };
    });
  }

  applyInsets(): void {
    const tb = this.top.getBoundingClientRect();
    const bb = this.bottom.getBoundingClientRect();
    this.beforeInsets?.(tb.bottom + 8, bb.top - 8);
    const er = this.bottomExtra?.getBoundingClientRect();
    const extra = er && er.height > 0 ? er : undefined;
    const W = window.innerWidth, H = window.innerHeight;
    let bottomInset = Math.max(H - bb.top, extra ? H - extra.top : 0);
    let left = 8, right = 8, top = tb.bottom + 8;
    const side = this.sideExtra?.getBoundingClientRect();
    if (side && side.width > 0) {
      // Artwork sits beside the shelf in landscape, above it in portrait.
      if (W / H > 1.05) left = side.right + 8;
      else top = Math.max(top, side.bottom + 6);
    }
    if (H - bottomInset - top < 140) bottomInset = Math.max(40, H - top - 140);
    this.scene.setInsets({ top, bottom: bottomInset + 6, left, right });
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
    const min = ctrl.level.minAccuracy;
    for (const s of statuses) {
      const c = this.cmps[s.index];
      if (!c) continue;
      const comp = ctrl.state.tubes[s.tube].comp;
      const has = compTotal(comp) > 0;
      // The swatch shows exactly the colour that is scored (same KM mix as the liquid).
      const mix = has ? mixCached(comp) : null;
      c.mix.classList.toggle('empty', !has);
      c.mix.style.background = mix ? rgbToHex(mix.rgb) : '';
      c.root.classList.toggle('matched', s.matched);
      c.match.innerHTML = '';
      if (has) c.match.append(this.settings.showNumbers ? formatAccuracy(s.accuracy) : s.matched ? 'Matched' : '·', h('small', {}, this.settings.showNumbers ? 'match' : ''));
      else c.match.textContent = '—';
      c.vol.textContent = s.volume >= s.required ? `${s.required}/${s.required}` : `${s.volume}/${s.required} units`;
      c.fill.style.width = `${has ? Math.max(2, s.accuracy) : 0}%`;
      c.fill.style.background = s.matched ? '' : has && s.accuracy >= min ? 'var(--ink)' : '';
      let advice = '';
      if (s.matched) advice = s.stars >= 3 ? 'Perfect match' : 'Matched';
      else if (!has) advice = 'Pour into the flask';
      else if (this.settings.colorHints && mix) {
        advice = s.accuracy >= min && !s.full ? `Colour is right · fill to ${s.required}` : mixAdvice(mix.lab, ctrl.state.targetLabs[s.index]);
      } else if (!s.full) advice = `Fill to ${s.required} units`;
      c.advice.textContent = advice;
      c.root.setAttribute('aria-label', `Target ${ctrl.level.targets[s.index].name}: ${has ? formatAccuracy(s.accuracy) + ' match' : 'empty'}, ${s.volume} of ${s.required} units. ${advice}`);
    }
    ctrl.state.tubes.forEach((t, i) => {
      const lab = this.tubeLabels[i];
      if (!lab) return;
      const units = compTotal(t.comp) / UNIT;
      if (lab.top) {
        const st = statuses.find((x) => x.tube === i);
        const target = ctrl.level.targets[t.target ?? 0];
        lab.top.classList.toggle('ok', !!st?.matched);
        lab.top.innerHTML = '';
        lab.top.append(
          h('span', { class: 'dot', style: `background:${target.hex}` }),
          h('span', { class: 'txt' }, st?.matched ? 'Done' : ctrl.level.targets.length > 1 ? target.name.split(' ').slice(-1)[0] : 'Target'),
        );
      }
      lab.bottom.innerHTML = '';
      const role = t.role === 'target' ? 'Target flask' : t.role === 'mix' ? 'Mixing tube' : t.mystery ? 'Mystery pigment' : 'Pigment';
      lab.bottom.setAttribute('aria-label', `${role} ${i + 1}, ${units} of ${t.capacity} units`);
      if (t.mystery && units > 0) lab.bottom.append(h('div', { class: 'sym-row', title: 'Mystery pigment: recipe hidden' }, '?'));
      else if (this.settings.pigmentLabels && units > 0) {
        const total = compTotal(t.comp);
        const bar = h('div', { class: 'comp-chip' });
        let sym = '';
        t.comp.forEach((v, p) => {
          if (v <= 0) return;
          bar.append(h('span', { style: `width:${(v / total) * 100}%;background:${PURE_HEX[p]}` }));
          const share = Math.round((v / UNIT) * 10) / 10;
          sym += `${PIGMENTS[p].symbol}${share % 1 === 0 ? share : share.toFixed(1)} `;
        });
        lab.bottom.append(bar, h('div', { class: 'sym-row' }, sym.trim()));
      }
      if (this.settings.showNumbers && !this.ctrl.isDispenser(i)) lab.bottom.append(h('div', { class: 'units-chip' }, `${units}`, h('span', { class: 'cap' }, `/${t.capacity}`)));
    });
  }

  /** Called every frame: keep labels pinned to their tubes and animate the guide. */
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
      const v = this.scene.tubes[i];
      if (!v) continue;
      const r = this.scene.tubeScreenRect(i);
      const lab = this.tubeLabels[i];
      if (lab.top) lab.top.style.transform = `translate(${r.topX}px, ${r.topY - 8}px) translate(-50%, -100%)`;
      lab.bottom.style.transform = `translate(${r.topX}px, ${r.bottomY + 6}px) translate(-50%, 0)`;
      const on = v.valid && !this.ctrl.isDragging;
      lab.cue.classList.toggle('on', on || (this.ctrl.isDragging && v.valid));
      lab.cue.style.transform = `translate(${r.topX}px, ${r.topY - (lab.top ? 30 : 6)}px)`;
    }
    this.updateTutorial();
  }

  private updateTutorial(): void {
    const t = this.tutorial;
    if (!t || !this.scene.tubes[t.from] || !this.scene.tubes[t.to]) {
      this.hand.style.opacity = '0';
      this.tutPhase = -1;
      return;
    }
    const a = this.scene.tubeScreenRect(t.from), b = this.scene.tubeScreenRect(t.to);
    const ax = a.topX, ay = (a.topY + a.bottomY) / 2, bx = b.topX, by = (b.topY + b.bottomY) / 2;
    const cycle = 2.6;
    const time = (performance.now() / 1000) % cycle;
    // The guide follows the real interaction: tap source (if not selected yet), then tap destination.
    const sel = this.ctrl.selected === t.from;
    let x = ax, y = ay, phase = 0;
    if (sel) {
      x = bx;
      y = by;
      phase = time < 1.3 ? 1 : 3;
    } else if (time < 0.9) phase = 0;
    else if (time < 1.6) {
      const k = (time - 0.9) / 0.7;
      const e = k * k * (3 - 2 * k);
      x = ax + (bx - ax) * e;
      y = ay + (by - ay) * e - Math.sin(k * Math.PI) * 40;
      phase = 2;
    } else {
      x = bx;
      y = by;
      phase = 3;
    }
    this.hand.style.opacity = time > cycle - 0.25 ? '0' : '1';
    this.hand.style.transform = `translate(${x}px, ${y}px)`;
    if (phase !== this.tutPhase) {
      if (phase === 0 || phase === 3 || phase === 1) {
        this.hand.classList.remove('tap');
        void this.hand.offsetWidth;
        this.hand.classList.add('tap');
      }
      this.tutPhase = phase;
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

  /** Target reached: the two swatches slide together into one. */
  pulseTarget(i: number): void {
    const c = this.cmps[i];
    if (!c) return;
    c.root.classList.remove('merge');
    void c.root.offsetWidth;
    c.root.classList.add('merge');
  }
}
