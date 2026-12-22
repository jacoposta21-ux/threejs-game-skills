import * as THREE from 'three';
import { h, svg, ICONS } from './dom';
import type { ArtworkDef } from '../art/ArtworkTypes';
import { ArtworkRenderer } from '../art/ArtworkRenderer';
import type { SceneManager } from '../rendering/SceneManager';
import type { GameController } from '../core/GameController';
import { compTotal, UNIT } from '../core/Liquid';
import { PIGMENTS } from '../colors/Pigments';
import { mixCached } from '../colors/PigmentMixer';
import { rgbToHex, hexToRgb, rgbToLab, type RGB } from '../colors/ColorMath';
import { accuracy, formatAccuracy, starsFor } from '../colors/ColorAccuracy';
import { mixAdvice } from '../colors/MixAdvice';
import { nameColor } from '../colors/ColorNaming';
import { EXCELLENT, GREAT, gradeFor } from '../art/Progression';

export type ChipState = 'todo' | 'working' | 'done';

export interface RestoreHooks {
  back(): void;
  info(): void;
  select(g: number): void;
  undo(): void;
  reset(): void;
  /** Restore mode: apply the matched mix. Studio: apply any mix to the group. */
  apply(): void;
  togglePreview(on: boolean): void;
  /** Free hint, one step more explicit per press (direction → pigment → recipe). */
  hint(): void;
  /** Paint Reserve: keep the current mix aside, or pour the kept mix into an empty jar. */
  reserve(): void;
  /** Studio only. */
  revertGroup?(): void;
  saveCreation?(): void;
  exportPng?(): void;
  /** Completion card actions. */
  museum(): void;
  next(): void;
}

export interface MatchInfo {
  accuracy: number;
  mix: RGB | null;
  units: number;
  capacity: number;
}

/**
 * The restoration workspace: the painting (always visible, large) beside — or,
 * on portrait screens, above — the 3D mixing lab. The 3D canvas fills the
 * window behind this DOM layer; `layout()` tells the scene which rectangle the
 * lab may use.
 */
export class RestoreScreen {
  readonly root: HTMLDivElement;
  readonly renderer = new ArtworkRenderer();
  mode: 'restore' | 'studio' = 'restore';
  art: ArtworkDef | null = null;
  selected: number | null = null;
  previewOn = true;
  hintsOn = true;
  showNumbers = true;
  private artPanel = h('section', { class: 'art-panel', 'aria-label': 'Painting' });
  private labPanel = h('section', { class: 'lab-panel', 'aria-label': 'Mixing lab' });
  private title = h('h2', { class: 'art-title' });
  private sub = h('div', { class: 'art-sub' });
  private pctNum = h('span', { class: 'pct-num' });
  private pctBar = h('span', { class: 'pct-fill' });
  private pctBox = h('div', { class: 'art-pct', role: 'status' }, this.pctNum, h('span', { class: 'pct-bar' }, this.pctBar));
  private stage = h('div', { class: 'art-stage' });
  private frame = h('div', { class: 'art-frame' });
  /** Wooden easel around the frame: mast, legs and the ledge carrying the title plaque. */
  private easel = h('div', { class: 'easel' });
  private plaqueDots = h('span', { class: 'plq-dots', 'aria-hidden': 'true' });
  private plaqueCount = h('span', { class: 'plq-count' });
  private plaque = h('div', { class: 'plaque' });
  private ledge = h('div', { class: 'easel-ledge' });
  private palette = h('div', { class: 'palette', role: 'toolbar', 'aria-label': 'Colours to restore' });
  private chips: HTMLButtonElement[] = [];
  private swTarget = h('div', { class: 'sw sw-target' });
  private swMix = h('div', { class: 'sw sw-mix' });
  private swTargetLabel = h('div', { class: 'sw-cap' }, 'Target color');
  private swMixLabel = h('div', { class: 'sw-cap' }, 'Your mix');
  private swTargetName = h('div', { class: 'sw-name' });
  private swMixName = h('div', { class: 'sw-name' });
  private matchNum = h('div', { class: 'match-num' });
  private matchGrade = h('div', { class: 'match-grade' });
  private matchFill = h('span', { class: 'mb-fill' });
  private matchPass = h('span', { class: 'mb-pass' });
  private advice = h('div', { class: 'advice' });
  private score = h('div', { class: 'score', role: 'status', 'aria-live': 'polite' });
  private tags = h('div', { class: 'lab-tags', 'aria-hidden': 'true' });
  private tagEls: HTMLDivElement[] = [];
  private btnUndo: HTMLButtonElement;
  private btnReset: HTMLButtonElement;
  private btnApply: HTMLButtonElement;
  private btnPreview: HTMLButtonElement;
  private btnHint: HTMLButtonElement;
  private hintText = h('div', { class: 'hint-line', role: 'status', 'aria-live': 'polite' });
  private reserveSw = h('span', { class: 'reserve-sw' });
  private reserveLbl = h('span', {}, 'Keep mix');
  private btnReserve = h('button', { class: 'reserve-btn', title: 'Paint Reserve: keep this mix as a base for another colour' }, this.reserveSw, this.reserveLbl) as HTMLButtonElement;
  private studioBar = h('div', { class: 'studio-bar' });
  private labTop = h('div', { class: 'lab-top' });
  private actions = h('div', { class: 'lab-actions' });
  private coach = h('div', { class: 'coach', role: 'status', 'aria-live': 'polite' });
  private card = h('div', { class: 'finale-card', role: 'dialog', 'aria-label': 'Painting restored' });
  private chipColors: string[] = [];
  private uvTmp = new THREE.Vector2();
  private finale = false;

  constructor(parent: HTMLElement, private scene: SceneManager, private ctrl: GameController, private hooks: RestoreHooks) {
    const back = h('button', { class: 'icon-btn', 'aria-label': 'Back to museum', title: 'Museum', onClick: () => hooks.back() }, svg(ICONS.back));
    const info = h('button', { class: 'icon-btn', 'aria-label': 'About this painting', title: 'About this painting', onClick: () => hooks.info() }, svg(ICONS.info));
    const head = h('header', { class: 'art-head' }, back);
    const zoomOut = h('button', { class: 'tool', 'aria-label': 'Zoom out', title: 'Zoom out', onClick: () => this.renderer.setZoom(this.renderer.zoom / 1.5) }, svg(ICONS.minus));
    const zoomIn = h('button', { class: 'tool', 'aria-label': 'Zoom in', title: 'Zoom in', onClick: () => this.renderer.setZoom(this.renderer.zoom * 1.5) }, svg(ICONS.plus));
    const fit = h('button', { class: 'tool', 'aria-label': 'Fit painting', title: 'Fit', onClick: () => this.renderer.resetView() }, svg(ICONS.fit));
    const compare = h('button', { class: 'tool tool-wide', 'aria-label': 'Hold to compare with the original', title: 'Hold to see the original' }, svg(ICONS.eye), h('span', {}, 'Original'));
    const hold = (on: boolean) => {
      compare.classList.toggle('on', on);
      this.renderer.setOriginal(on);
    };
    compare.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      compare.setPointerCapture(e.pointerId);
      hold(true);
    });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) compare.addEventListener(ev, () => hold(false));
    compare.addEventListener('keydown', (e) => (e.key === ' ' || e.key === 'Enter') && hold(true));
    compare.addEventListener('keyup', () => hold(false));
    const tools = h('div', { class: 'art-tools' }, compare, h('span', { class: 'grow' }), zoomOut, zoomIn, fit, info);
    head.append(tools);
    this.frame.append(this.renderer.canvas);
    this.plaque.append(
      h('div', { class: 'art-meta' }, this.title, this.sub),
      h('span', { class: 'plq-sep', 'aria-hidden': 'true' }),
      h('div', { class: 'plq-progress' }, this.plaqueDots, this.plaqueCount),
      this.pctBox);
    this.ledge.append(this.plaque);
    this.easel.append(
      h('span', { class: 'easel-mast', 'aria-hidden': 'true' }),
      h('span', { class: 'easel-leg l', 'aria-hidden': 'true' }),
      h('span', { class: 'easel-leg r', 'aria-hidden': 'true' }),
      h('span', { class: 'easel-leg b', 'aria-hidden': 'true' }),
      this.frame, this.ledge);
    this.stage.append(this.easel);
    this.artPanel.append(head, this.stage, this.palette);
    this.bindCanvas();

    this.btnUndo = h('button', { class: 'btn', 'aria-label': 'Undo', title: 'Undo last pour', onClick: () => hooks.undo() }, svg(ICONS.undo), h('span', {}, 'Undo'));
    this.btnReset = h('button', { class: 'btn', 'aria-label': 'Reset', title: 'Empty the jar', onClick: () => hooks.reset() }, svg(ICONS.drain), h('span', {}, 'Reset'));
    this.btnPreview = h('button', { class: 'chip-toggle', 'aria-pressed': 'true', 'aria-label': 'Live preview', title: 'Preview the mix on the painting', onClick: () => {
      this.previewOn = !this.previewOn;
      this.btnPreview.setAttribute('aria-pressed', String(this.previewOn));
      hooks.togglePreview(this.previewOn);
    } }, svg(ICONS.eye), h('span', {}, 'Live preview'));
    this.btnHint = h('button', { class: 'chip-toggle hint-btn', 'aria-label': 'Hint', title: 'Free hint: each press tells a little more', onClick: () => hooks.hint() }, svg(ICONS.info), h('span', { class: 'lbl' }, 'Hint'));
    this.btnApply = h('button', { class: 'btn primary', onClick: () => hooks.apply() }, svg(ICONS.brush), h('span', { class: 'apply-text' }, 'Restore'));
    this.actions.append(this.btnUndo, this.btnReset, this.btnPreview, this.btnHint, h('span', { class: 'grow' }), this.btnApply);
    const bar = h('span', { class: 'match-bar' }, this.matchFill, this.matchPass);
    this.btnReserve.addEventListener('click', () => hooks.reserve());
    this.score.append(this.matchNum, this.matchGrade, bar, this.advice, this.hintText, this.btnReserve);
    this.labTop.append(
      h('div', { class: 'swatches' },
        h('div', { class: 'sw-col' }, this.swTargetLabel, this.swTarget, this.swTargetName),
        h('div', { class: 'sw-col' }, this.swMixLabel, this.swMix, this.swMixName)),
      this.score, this.studioBar);
    this.labPanel.append(this.labTop, this.tags, this.actions);
    this.root = h('div', { class: 'restore' }, this.artPanel, this.labPanel, this.coach, this.card);
    // The comparison panel changes height (hint line, Paint Reserve): re-fit the lab.
    if (typeof ResizeObserver !== 'undefined') {
      let last = 0;
      new ResizeObserver(() => {
        const hgt = Math.round(this.labTop.getBoundingClientRect().height);
        if (hgt !== last && this.root.style.display !== 'none') {
          last = hgt;
          this.layout();
        }
      }).observe(this.labTop);
    }
    this.root.style.display = 'none';
    parent.append(this.root);
  }

  // ------------------------------------------------------------ canvas input: tap to pick, drag to pan, wheel / pinch to zoom
  private bindCanvas(): void {
    const c = this.renderer.canvas;
    const pts = new Map<number, { x: number; y: number }>();
    let moved = 0;
    let pinch = 0;
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      moved = 0;
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = Math.hypot(a.x - b.x, a.y - b.y);
      }
    });
    c.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId);
      if (!p) {
        this.hoverAt(e.clientX, e.clientY);
        return;
      }
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch > 0) {
          const anchor = this.renderer.uvAt((a.x + b.x) / 2, (a.y + b.y) / 2, this.uvTmp);
          this.renderer.setZoom(this.renderer.zoom * (d / pinch), anchor ?? undefined);
        }
        pinch = d;
        moved += 20;
      } else if (this.renderer.zoom > 1.01 && moved > 6) this.renderer.pan(dx, dy);
    });
    const end = (e: PointerEvent) => {
      const had = pts.delete(e.pointerId);
      if (pts.size < 2) pinch = 0;
      // In "admire" mode a tap on the painting brings the card back.
      if (had && this.finale && moved < 8 && this.root.classList.contains('admire')) {
        this.root.classList.remove('admire');
        this.layout();
      }
      if (had && pts.size === 0 && moved < 8 && !this.finale) {
        const g = this.renderer.pick(e.clientX, e.clientY);
        if (g !== null && this.art && g < this.art.groups.length) this.hooks.select(g);
      }
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', (e) => {
      pts.delete(e.pointerId);
      pinch = 0;
    });
    c.addEventListener('pointerleave', () => (c.style.cursor = ''));
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const anchor = this.renderer.uvAt(e.clientX, e.clientY, this.uvTmp);
      this.renderer.setZoom(this.renderer.zoom * Math.exp(-e.deltaY * 0.0015), anchor ?? undefined);
    }, { passive: false });
    c.addEventListener('dblclick', () => (this.renderer.zoom > 1.01 ? this.renderer.resetView() : this.renderer.setZoom(2.2)));
  }

  private hoverAt(x: number, y: number): void {
    const g = this.renderer.pick(x, y);
    this.renderer.canvas.style.cursor = g !== null ? 'pointer' : '';
    this.renderer.canvas.title = g !== null && this.art ? `Colour ${g + 1} · ${nameColor(rgbToLab(hexToRgb(this.art.groups[g].target)))}` : '';
  }

  // ------------------------------------------------------------ setup
  show(on: boolean): void {
    this.root.style.display = on ? '' : 'none';
    this.renderer.paused = !on;
    if (on) this.renderer.invalidate();
  }

  setArtwork(a: ArtworkDef, mode: 'restore' | 'studio'): void {
    this.art = a;
    this.mode = mode;
    this.finale = false;
    this.selected = null;
    this.root.classList.remove('finale', 'admire');
    this.scene.setPropsVisible(true);
    this.root.classList.toggle('studio', mode === 'studio');
    this.card.innerHTML = '';
    this.title.textContent = a.title;
    this.sub.textContent = `${a.artist} · ${a.year}`;
    this.swTargetLabel.textContent = mode === 'studio' ? 'Original' : 'Target color';
    this.btnApply.querySelector('.apply-text')!.textContent = mode === 'studio' ? 'Apply' : 'Restore';
    this.btnPreview.style.display = mode === 'studio' ? 'none' : '';
    this.score.style.display = mode === 'studio' ? 'none' : '';
    this.studioBar.style.display = mode === 'studio' ? '' : 'none';
    this.studioBar.innerHTML = '';
    if (mode === 'studio') {
      this.studioBar.append(
        h('button', { class: 'btn small', onClick: () => this.hooks.revertGroup?.() }, svg(ICONS.undo), 'Original colour'),
        h('button', { class: 'btn small', onClick: () => this.hooks.saveCreation?.() }, svg(ICONS.save), 'Save version'),
        h('button', { class: 'btn small', onClick: () => this.hooks.exportPng?.() }, svg(ICONS.download), 'Export PNG'));
    }
    this.palette.innerHTML = '';
    this.palette.classList.toggle('many', a.groups.length > 8);
    this.chips = a.groups.map((g, i) => {
      const b = h('button', { class: 'pchip', 'data-g': String(i), onClick: () => this.hooks.select(i) },
        h('span', { class: 'pswatch', style: `background:${g.target}` }), h('span', { class: 'pnum' }, String(i + 1)), h('span', { class: 'pstate' }));
      this.palette.append(b);
      return b;
    });
    this.chipColors = a.groups.map((g) => g.target);
    this.btnPreview.setAttribute('aria-pressed', String(this.previewOn));
  }

  /** Palette chip states (restore) or current colours (studio). */
  setChips(states: ChipState[], scores: (number | undefined)[], colors?: string[]): void {
    if (!this.art) return;
    if (colors) this.chipColors = colors;
    this.chips.forEach((b, i) => {
      const st = states[i];
      b.dataset.state = st;
      b.classList.toggle('sel', i === this.selected);
      (b.querySelector('.pswatch') as HTMLElement).style.background = this.chipColors[i];
      const icon = b.querySelector('.pstate') as HTMLElement;
      icon.innerHTML = st === 'done' ? ICONS.check : st === 'working' ? '<i></i>' : '';
      const name = nameColor(rgbToLab(hexToRgb(this.chipColors[i])));
      const what = this.mode === 'studio' ? (colors && colors[i] !== this.art!.groups[i].target ? 'reinterpreted' : 'original') : st === 'done' ? `restored, ${formatAccuracy(scores[i] ?? 0)} match` : st === 'working' ? 'mix in progress' : 'not restored';
      b.setAttribute('aria-label', `Colour ${i + 1} of ${states.length}: ${name}, ${what}${i === this.selected ? ', selected' : ''}`);
      b.setAttribute('aria-pressed', String(i === this.selected));
      b.title = `${i + 1}. ${name} — ${what}`;
    });
  }

  setSelected(g: number | null): void {
    this.selected = g;
    this.renderer.setSelected(g);
    this.chips.forEach((b, i) => {
      b.classList.toggle('sel', i === g);
      b.setAttribute('aria-pressed', String(i === g));
    });
    if (g !== null) this.chips[g]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (this.art && g !== null) {
      const hex = this.mode === 'studio' ? this.art.groups[g].original : this.art.groups[g].target;
      this.swTarget.style.background = hex;
      this.swTargetName.textContent = nameColor(rgbToLab(hexToRgb(hex)));
    }
  }

  setPercent(pct: number, done: number, total: number): void {
    this.pctNum.textContent = this.mode === 'studio' ? 'Creative Studio' : `${pct}% restored`;
    this.pctBar.style.width = `${this.mode === 'studio' ? 100 : pct}%`;
    this.pctBox.title = `${done} of ${total} colours restored`;
    this.pctBox.setAttribute('aria-label', this.mode === 'studio' ? 'Creative Studio' : `${pct}% restored, ${done} of ${total} colours`);
    this.plaqueCount.textContent = this.mode === 'studio' ? 'Your version' : `${done} / ${total} colours`;
    this.plaqueDots.innerHTML = '';
    if (this.mode === 'restore' && total <= 12) {
      for (let i = 0; i < total; i++) this.plaqueDots.append(h('i', { class: i < done ? 'on' : '' }));
    }
  }

  /** Refresh the comparison swatches, match and buttons from the jar. */
  setMatch(m: MatchInfo, pass: number, canApply: boolean, canUndo: boolean): void {
    const empty = m.mix === null;
    this.swMix.classList.toggle('empty', empty);
    this.swMix.style.background = empty ? '' : rgbToHex(m.mix!);
    this.swMixName.textContent = empty ? 'Empty jar' : nameColor(rgbToLab(m.mix!));
    if (this.mode === 'restore' && this.art && this.selected !== null) {
      const acc = empty ? 0 : m.accuracy;
      this.matchNum.textContent = empty ? '—' : `${this.showNumbers ? formatAccuracy(acc) : ''} match`.trim();
      const grade = empty ? 'Pour pigments into the jar' : acc >= pass ? gradeFor(acc) + (acc >= EXCELLENT ? '' : acc >= GREAT ? ' · aim for 99%' : ' · ready to restore') : `Reach ${pass}% to restore`;
      this.matchGrade.textContent = grade;
      this.matchGrade.dataset.ok = String(!empty && acc >= pass);
      // Bar spans 70–100 % where the meaningful differences live.
      const k = (v: number) => Math.max(0, Math.min(1, (v - 70) / 30)) * 100;
      this.matchFill.style.width = `${k(acc)}%`;
      this.matchPass.style.left = `${k(pass)}%`;
      this.matchFill.dataset.ok = String(acc >= pass);
      const tl = rgbToLab(hexToRgb(this.art.groups[this.selected].target));
      this.advice.textContent = !empty && this.hintsOn && acc < EXCELLENT ? mixAdvice(rgbToLab(m.mix!), tl) : '';
    }
    this.btnApply.disabled = !canApply;
    this.btnApply.classList.toggle('ready', canApply && this.mode === 'restore');
    this.labTop.classList.toggle('ready', canApply && this.mode === 'restore');
    this.btnUndo.disabled = !canUndo;
    this.btnReset.disabled = empty;
  }

  /** Show (or clear) the current hint; level 1–3 drives the button label. */
  setHint(text: string | null, level = 0): void {
    this.hintText.textContent = text ?? '';
    this.hintText.classList.toggle('on', !!text);
    const label = this.btnHint.querySelector('.lbl')!;
    label.textContent = level >= 3 ? 'Recipe' : level >= 1 ? 'More help' : 'Hint';
    this.btnHint.style.display = this.mode === 'restore' ? '' : 'none';
  }

  /** Paint Reserve button: what it would do now, and the kept colour. */
  setReserve(state: 'keep' | 'use' | 'replace' | 'hidden', color: string | null, units = 0): void {
    this.btnReserve.style.display = state === 'hidden' || this.mode !== 'restore' ? 'none' : '';
    this.reserveSw.style.background = color ?? 'transparent';
    this.reserveSw.style.display = color ? '' : 'none';
    this.reserveLbl.textContent = state === 'use' ? `Use kept mix (${units})` : state === 'replace' ? 'Keep this mix instead' : 'Keep mix as a base';
    this.btnReserve.setAttribute('aria-label', this.reserveLbl.textContent);
  }

  /** Mix accuracy of the jar against the selected group's target. */
  static jarMatch(ctrl: GameController, art: ArtworkDef | null, g: number | null): MatchInfo {
    const jarIdx = ctrl.state.tubes.length - 1;
    const jar = ctrl.state.tubes[jarIdx];
    const total = compTotal(jar.comp);
    const mix = total > 0 ? mixCached(jar.comp) : null;
    const acc = mix && art && g !== null ? accuracy(mix.lab, rgbToLab(hexToRgb(art.groups[g].target))) : 0;
    return { accuracy: acc, mix: mix ? mix.rgb : null, units: Math.round(total / UNIT), capacity: jar.capacity };
  }

  // ------------------------------------------------------------ tutorial coach
  coachText(text: string | null, anchor: 'palette' | 'lab' | 'apply' | 'score' | null = null): void {
    this.coach.textContent = text ?? '';
    this.coach.classList.toggle('on', !!text);
    this.coach.dataset.anchor = anchor ?? '';
    this.root.querySelectorAll('.coach-target').forEach((e) => e.classList.remove('coach-target'));
    if (text && anchor === 'palette') this.palette.classList.add('coach-target');
    if (text && anchor === 'apply') this.btnApply.classList.add('coach-target');
    if (text && anchor === 'score') this.labTop.classList.add('coach-target');
    this.placeCoach(anchor);
  }

  private placeCoach(anchor: string | null): void {
    const s = this.coach.style;
    s.left = s.top = s.bottom = s.right = '';
    const target = anchor === 'palette' ? this.palette : anchor === 'apply' ? this.btnApply : anchor === 'score' ? this.labTop : anchor === 'lab' ? this.tags : null;
    if (!target) return;
    const r = target.getBoundingClientRect();
    const W = window.innerWidth;
    const w = Math.min(320, W - 24);
    s.width = `${w}px`;
    s.left = `${Math.max(12, Math.min(W - w - 12, r.left + r.width / 2 - w / 2))}px`;
    if (anchor === 'apply') s.bottom = `${window.innerHeight - r.top + 12}px`;
    else if (anchor === 'lab') s.top = `${Math.max(12, r.top + 8)}px`;
    else s.top = `${r.bottom + 10}px`;
    if (anchor === 'palette' && r.bottom + 90 > window.innerHeight) {
      s.top = '';
      s.bottom = `${window.innerHeight - r.top + 10}px`;
    }
  }

  // ------------------------------------------------------------ layout
  get portrait(): boolean {
    return window.innerWidth / window.innerHeight < 0.95;
  }

  /** Size the painting panel, fit the frame to the painting's aspect and hand the rest to the 3D lab. */
  layout(): void {
    if (!this.art || this.root.style.display === 'none') return;
    const W = window.innerWidth, H = window.innerHeight;
    const portrait = this.portrait;
    this.root.classList.toggle('portrait', portrait);
    this.root.classList.toggle('compact', !portrait && H < 560);
    const rs = this.root.style;
    if (this.finale) {
      // Landscape: the easel keeps the left and the closing card stands beside it.
      // Portrait: a quiet strip under the painting holds the card. Admire: painting only.
      const admire = this.root.classList.contains('admire');
      rs.setProperty('--art-w', `${admire || portrait ? W : Math.round(W * (W < 900 ? 0.56 : 0.6))}px`);
      rs.setProperty('--art-h', `${admire || !portrait ? H : Math.max(H * 0.5, H - 330)}px`);
    } else if (portrait) {
      rs.setProperty('--art-w', `${W}px`);
      rs.setProperty('--art-h', `${Math.round(H * (H > 760 ? 0.52 : H < 700 && this.art.groups.length > 8 ? 0.54 : 0.5))}px`);
    } else {
      rs.setProperty('--art-w', `${Math.round(W * (W < 900 ? 0.57 : 0.62))}px`);
      rs.setProperty('--art-h', `${H}px`);
    }
    // Fit the frame inside the stage keeping the painting's proportions. The panel
    // may still be animating towards its new size, so derive the stage from the
    // target panel size minus the (constant) space taken by header and palette.
    const panel = this.artPanel.getBoundingClientRect();
    const cur = this.stage.getBoundingClientRect();
    const targetW = parseFloat(rs.getPropertyValue('--art-w')) || panel.width;
    const targetH = parseFloat(rs.getPropertyValue('--art-h')) || panel.height;
    const cs = getComputedStyle(this.stage);
    const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    const st = { width: cur.width - padX + (targetW - panel.width), height: cur.height - padY + (targetH - panel.height) };
    const pad = Math.max(6, Math.min(16, Math.min(st.width, st.height) * 0.025));
    // Room for the easel: the mast above the frame and the ledge with its plaque below.
    const admire = this.root.classList.contains('admire');
    const below = admire ? 0 : this.ledge.offsetHeight + 4;
    const above = admire ? 0 : Math.min(18, st.height * 0.03);
    const aw = Math.max(40, st.width - pad * 2 - 8 - 16), ah = Math.max(40, st.height - pad * 2 - 8 - below - above);
    const ar = this.art.width / this.art.height;
    let cw = aw, ch = aw / ar;
    if (ch > ah) {
      ch = ah;
      cw = ah * ar;
    }
    this.frame.style.setProperty('--frame', `${pad}px`);
    this.renderer.resize(cw, ch);
    if (this.finale) return;
    const top = this.labTop.getBoundingClientRect();
    const act = this.actions.getBoundingClientRect();
    const lab = this.labPanel.getBoundingClientRect();
    this.scene.setInsets({
      top: top.bottom + 10,
      bottom: H - act.top + (portrait ? 24 : 34),
      left: lab.left + 12,
      right: W - lab.right + 12,
    });
    if (this.coach.classList.contains('on')) this.placeCoach(this.coach.dataset.anchor || null);
  }

  /** Per frame: keep pigment name tags pinned under their dispensers. */
  updateTags(): void {
    if (!this.art || this.finale) return;
    const tubes = this.ctrl.state?.tubes;
    if (!tubes) return;
    while (this.tagEls.length < tubes.length) {
      const el = h('div', { class: 'ptag' });
      this.tags.append(el);
      this.tagEls.push(el);
    }
    // When the dispensers stand close together, use the short pigment symbols.
    const gap = tubes.length > 1 && this.scene.tubes[1] ? Math.abs(this.scene.tubeScreenRect(1).topX - this.scene.tubeScreenRect(0).topX) : 999;
    const narrow = gap < 54;
    this.tags.classList.toggle('tight', !narrow && gap < 70);
    this.tags.classList.toggle('tiny', gap < 34);
    this.tagEls.forEach((el, i) => {
      if (i >= tubes.length || !this.scene.tubes[i]) {
        el.style.display = 'none';
        return;
      }
      el.style.display = '';
      const r = this.scene.tubeScreenRect(i);
      const isJar = i === tubes.length - 1;
      const p = isJar ? -1 : tubes[i].comp.findIndex((v) => v > 0);
      const units = Math.round(compTotal(tubes[i].comp) / UNIT);
      const text = isJar ? (narrow ? `${units}/${tubes[i].capacity}` : `Mixing jar · ${units}/${tubes[i].capacity}`) : p >= 0 ? (narrow ? PIGMENTS[p].symbol : PIGMENTS[p].name) : '';
      if (p >= 0 && narrow) el.title = PIGMENTS[p].name;
      if (el.textContent !== text) el.textContent = text;
      el.classList.toggle('jar', isJar);
      // Touch the DOM only when something moved (this runs every lab frame).
      const tf = `translate(${Math.round(r.topX)}px, ${Math.round(r.bottomY + 6)}px) translateX(-50%)`;
      if (el.style.transform !== tf) el.style.transform = tf;
      const mw = `${Math.round(Math.max(56, r.w))}px`;
      if (el.style.maxWidth !== mw) el.style.maxWidth = mw;
    });
  }

  /** Briefly highlight a dispenser's name tag (used by hints). */
  flashTag(i: number): void {
    const el = this.tagEls[i];
    if (!el) return;
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 2400);
  }

  clearTags(): void {
    this.tags.innerHTML = '';
    this.tagEls = [];
  }

  // ------------------------------------------------------------ finale
  async playFinale(a: ArtworkDef, avg: number, hasNext: boolean, alive: () => boolean = () => true, mastered = false): Promise<void> {
    this.finale = true;
    this.coachText(null);
    this.root.classList.add('finale');
    this.scene.setPropsVisible(false);
    this.renderer.setSelected(null);
    this.renderer.setPreview(null, null);
    this.renderer.resetView();
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    await wait(450);
    if (!alive()) return;
    this.renderer.showBefore();
    await wait(250);
    if (!alive()) return;
    this.layout();
    await wait(500);
    if (!alive()) return;
    await this.renderer.beforeAfter();
    if (!alive()) return;
    this.card.innerHTML = '';
    const admire = h('button', { class: 'btn', onClick: () => {
      this.root.classList.add('admire');
      this.layout();
    } }, svg(ICONS.eye), 'Admire');
    const museum = h('button', { class: 'btn', onClick: () => this.hooks.museum() }, svg(ICONS.museum), 'Museum');
    const next = hasNext ? h('button', { class: 'btn primary', onClick: () => this.hooks.next() }, 'Next painting', svg(ICONS.next)) : null;
    // Stars use the game's existing accuracy bands (95 / 98 / 99.9 %) on the average match.
    const stars = starsFor(avg);
    const starRow = h('div', { class: 'finale-stars', role: 'img', 'aria-label': `${stars} of 3 stars` });
    for (let i = 0; i < 3; i++) starRow.append(svg(ICONS.star, `icon fstar${i < stars ? ' on' : ''}`));
    const n = a.groups.length;
    if (mastered) this.card.append(h('div', { class: 'finale-kicker' }, 'Mastered · every colour 99%+'));
    this.card.append(
      h('h2', { class: 'finale-title' }, 'Masterpiece Restored!'),
      starRow,
      h('div', { class: 'finale-work' }, h('em', {}, a.title), h('span', {}, `${a.artist} · ${a.year}`)),
      h('div', { class: 'finale-stats' },
        h('div', { class: 'fst' }, h('b', {}, formatAccuracy(avg)), h('small', {}, 'Accuracy')),
        h('div', { class: 'fst' }, h('b', {}, `${n} / ${n}`), h('small', {}, 'Colours')),
        h('div', { class: 'fst' }, h('b', {}, gradeFor(avg)), h('small', {}, 'Grade'))),
      h('div', { class: 'finale-note' }, 'Added to your museum.'),
      h('div', { class: 'finale-actions' }, ...(next ? [next] : []), museum, admire),
    );
    this.card.classList.add('on');
    (next ?? museum).focus({ preventScroll: true });
  }

  /** A colour went back onto the canvas: a short warm glow on the frame (gold for an excellent match). */
  celebrate(acc: number): void {
    const f = this.frame;
    f.classList.remove('glow', 'glow-gold');
    void f.offsetWidth;
    f.classList.add(acc >= EXCELLENT ? 'glow-gold' : 'glow');
    setTimeout(() => f.classList.remove('glow', 'glow-gold'), 1600);
  }

  /** Leaving the workspace: drop finale state so nothing from it lingers. */
  leave(): void {
    this.finale = false;
    this.card.classList.remove('on');
    this.card.innerHTML = '';
    this.root.classList.remove('finale', 'admire');
    this.scene.setPropsVisible(true);
  }

  get inFinale(): boolean {
    return this.finale;
  }
}
