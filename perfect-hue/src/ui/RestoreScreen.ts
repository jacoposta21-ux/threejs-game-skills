import * as THREE from 'three';
import { kitImg, kitUrl } from './kit';
import { viewport } from './viewport';
import { h, svg, ICONS } from './dom';
import type { ArtworkDef } from '../art/ArtworkTypes';
import { ArtworkRenderer } from '../art/ArtworkRenderer';
import { LABEL_PX, type SceneManager } from '../rendering/SceneManager';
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
  /** The kit's wooden easel stands behind the frame; its crossbar carries the painting. */
  private easel = h('div', { class: 'easel' });
  private easelImg = kitImg('easel', 'easel-img');
  private plaqueCount = h('span', { class: 'plq-count' });
  private plaque = h('div', { class: 'plaque' });
  /** Wooden plaque on the table: title, progress and the colour-group chips. */
  private foot = h('div', { class: 'art-foot' });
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
  private btnMore = h('button', { class: 'kit-sq more-btn', 'aria-label': 'More tools', title: 'More tools', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, svg(ICONS.more), h('span', { class: 'lbl' }, 'More')) as HTMLButtonElement;
  private moreMenu = h('div', { class: 'more-menu', role: 'menu', 'aria-label': 'More tools' });
  private moreWrap = h('div', { class: 'more-wrap' });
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
    const zoomOut = h('button', { class: 'tool', 'aria-label': 'Zoom out', title: 'Zoom out', onClick: () => this.renderer.setZoom(this.renderer.zoom / 1.5) }, svg(ICONS.zoomOut));
    const zoomIn = h('button', { class: 'tool', 'aria-label': 'Zoom in', title: 'Zoom in', onClick: () => this.renderer.setZoom(this.renderer.zoom * 1.5) }, svg(ICONS.zoomIn));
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
    zoomOut.classList.add('zoom-step');
    zoomIn.classList.add('zoom-step');
    const tools = h('div', { class: 'art-tools' }, compare, h('span', { class: 'grow' }), zoomOut, zoomIn, fit, info);
    head.append(tools);
    this.frame.append(this.renderer.canvas);
    this.plaque.append(
      h('div', { class: 'art-meta' }, this.title, this.sub),
      h('span', { class: 'plq-sep', 'aria-hidden': 'true' }),
      h('div', { class: 'plq-progress' }, this.plaqueCount),
      this.pctBox);
    this.foot.append(this.plaque, this.palette);
    this.easel.append(this.easelImg, this.frame);
    const motes = h('div', { class: 'finale-motes', 'aria-hidden': 'true' });
    for (let i = 0; i < 14; i++) motes.append(h('i', { style: `--x:${(8 + ((i * 37) % 84)).toFixed(0)}%;--d:${(i * 0.53) % 4}s;--s:${0.6 + ((i * 7) % 5) * 0.12}` }));
    this.stage.append(h('div', { class: 'finale-light', 'aria-hidden': 'true' }), motes, this.easel);
    this.artPanel.append(head, this.stage, this.foot);
    this.bindCanvas();

    this.btnUndo = h('button', { class: 'kit-sq', 'aria-label': 'Undo', title: 'Undo last pour', onClick: () => hooks.undo() }, kitImg('iconUndo', 'kit-ico'), h('span', { class: 'lbl' }, 'Undo'));
    this.btnReset = h('button', { class: 'menu-item', role: 'menuitem', 'aria-label': 'Reset', title: 'Empty the jar', onClick: () => {
      this.closeMore();
      hooks.reset();
    } }, svg(ICONS.drain), h('span', {}, 'Empty the jar'));
    this.btnPreview = h('button', { class: 'menu-item', role: 'menuitemcheckbox', 'aria-checked': 'true', 'aria-label': 'Live preview', title: 'Preview the mix on the painting', onClick: () => {
      this.previewOn = !this.previewOn;
      this.btnPreview.setAttribute('aria-checked', String(this.previewOn));
      hooks.togglePreview(this.previewOn);
    } }, svg(ICONS.preview), h('span', {}, 'Live preview'), h('span', { class: 'switch', 'aria-hidden': 'true' }));
    this.btnHint = h('button', { class: 'kit-sq hint-btn', 'aria-label': 'Hint', title: 'Free hint: each press tells a little more', onClick: () => hooks.hint() }, kitImg('iconHint', 'kit-ico'), h('span', { class: 'lbl' }, 'Hint'));
    this.btnApply = h('button', { class: 'btn primary', onClick: () => hooks.apply() }, kitImg('iconRestore', 'kit-ico'), h('span', { class: 'apply-text' }, 'Restore'));
    // Secondary tools live behind one "More" button: Undo and Hint stay one tap away,
    // RESTORE dominates the bar.
    this.moreMenu.append(this.btnReset, this.btnPreview);
    this.btnMore.addEventListener('click', (e) => {
      e.stopPropagation();
      this.moreWrap.classList.contains('open') ? this.closeMore() : this.openMore();
    });
    this.moreWrap.append(this.btnMore, this.moreMenu);
    document.addEventListener('pointerdown', (e) => {
      if (this.moreWrap.classList.contains('open') && !this.moreWrap.contains(e.target as Node)) this.closeMore();
    });
    this.moreWrap.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this.closeMore();
        this.btnMore.focus();
      }
    });
    this.actions.append(this.btnUndo, this.btnHint, this.moreWrap, h('span', { class: 'grow' }), this.btnApply);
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
    this.stage.classList.remove('lit');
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
    this.btnPreview.setAttribute('aria-checked', String(this.previewOn));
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
    const W = viewport().w;
    const w = Math.min(320, W - 24);
    s.width = `${w}px`;
    s.left = `${Math.max(12, Math.min(W - w - 12, r.left + r.width / 2 - w / 2))}px`;
    if (anchor === 'apply') s.bottom = `${viewport().h - r.top + 12}px`;
    else if (anchor === 'lab') s.top = `${Math.max(12, r.top + 8)}px`;
    else s.top = `${r.bottom + 10}px`;
    if (anchor === 'palette' && r.bottom + 90 > viewport().h) {
      s.top = '';
      s.bottom = `${viewport().h - r.top + 10}px`;
    }
  }

  private openMore(): void {
    this.moreWrap.classList.add('open');
    this.btnMore.setAttribute('aria-expanded', 'true');
    (this.moreMenu.querySelector('button:not([disabled])') as HTMLButtonElement | null)?.focus({ preventScroll: true });
  }

  private closeMore(): void {
    this.moreWrap.classList.remove('open');
    this.btnMore.setAttribute('aria-expanded', 'false');
  }

  // ------------------------------------------------------------ layout
  get portrait(): boolean {
    return viewport().w / viewport().h < 0.95;
  }

  /** Size the painting panel, fit the frame to the painting's aspect and hand the rest to the 3D lab. */
  layout(): void {
    if (!this.art || this.root.style.display === 'none') return;
    const { w: W, h: H } = viewport();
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
      // The station needs: comparison panel + jars at a touch-friendly size + bottom bar.
      // Everything else goes to the painting, so no empty band is left between panel and jars.
      const labTopH = this.labTop.offsetHeight || 96;
      const barH = this.actions.offsetHeight || 56;
      const jarsH = this.scene.stationHeightFor(W - 16);
      const need = labTopH + 12 + jarsH + LABEL_PX + 18 + barH + 10;
      // Short phones: the tall test-tube rack needs its room, the painting yields a little.
      const lo = H * (H < 700 ? (this.art.groups.length > 8 ? 0.5 : 0.44) : 0.5), hi = H * 0.62;
      rs.setProperty('--art-h', `${Math.round(Math.max(lo, Math.min(hi, H - need)))}px`);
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
    // Frame moulding (nine-slice kit frame): thick enough to read as wood at any size.
    const pad = Math.round(Math.max(8, Math.min(28, Math.min(st.width, st.height) * 0.036)));
    const admire = this.root.classList.contains('admire');
    const above = admire ? 0 : Math.min(10, st.height * 0.02);
    // The easel's legs reach below the frame; they may pass behind the plaque on the
    // table (foot) but their feet must stay on screen.
    const footRoom = admire || this.finale ? 0 : this.foot.offsetHeight;
    const aw = Math.max(40, st.width - pad * 2 - 8 - 16);
    let ah = Math.max(40, st.height - pad * 2 - 4 - above);
    const ar = this.art.width / this.art.height;
    let cw = aw, ch = aw / ar;
    for (let k = 0; k < 4; k++) {
      cw = aw;
      ch = aw / ar;
      if (ch > ah) {
        ch = ah;
        cw = ah * ar;
      }
      // Only the crossbar and the upper legs must show: the feet may pass behind the
      // plaque on the table and the bottom edge, as an easel standing on the floor would.
      const legs = admire ? 0 : RestoreScreen.easelSize(cw + pad * 2, ch + pad * 2).legs * 0.42;
      const over = legs - footRoom - (st.height - (ch + pad * 2) - above);
      if (over <= 1) break;
      ah = Math.max(40, ah - over);
    }
    this.frame.style.setProperty('--frame', `${pad}px`);
    this.renderer.resize(cw, ch);
    this.placeEasel(cw + pad * 2, ch + pad * 2, admire);
    if (this.finale) return;
    // Portrait: the comparison panel rests right above the jars (one station block);
    // any slack the width-limited painting leaves goes between easel and station.
    this.labTop.style.top = '';
    if (portrait) {
      const artH = parseFloat(rs.getPropertyValue('--art-h')) || H * 0.5;
      const actTop = this.actions.getBoundingClientRect().top;
      const jarsH = this.scene.stationHeightFor(W - 16);
      const want = actTop - 14 - LABEL_PX - jarsH - 6 - this.labTop.offsetHeight - artH;
      this.labTop.style.top = `${Math.round(Math.max(4, want))}px`;
    }
    const top = this.labTop.getBoundingClientRect();
    const act = this.actions.getBoundingClientRect();
    const lab = this.labPanel.getBoundingClientRect();
    const insets = {
      top: top.bottom + 10,
      // The station stands on the table: its lowest label just above the controls.
      bottom: H - act.top + (portrait ? 14 : 12) + LABEL_PX,
      left: lab.left + 12,
      right: W - lab.right + 12,
    };
    this.scene.anchorBottom = true;
    this.scene.setInsets(insets);
    if (portrait) {
      // Close any band left between the panel and the jars by sliding the panel down.
      // The station is width-limited and rests on the bottom of its box, so moving the
      // panel does not change its framing. The label band above the jars is empty space.
      const n = this.ctrl.state?.tubes.length ?? 0;
      let stationTop = this.scene.stationScreenTop();
      // Never cover a dispenser's touch area.
      for (let i = 0; i < n; i++) stationTop = Math.min(stationTop, this.scene.tubeScreenRect(i).y);
      const slack = stationTop - 4 - top.bottom;
      if (slack > 4) {
        const cur = parseFloat(this.labTop.style.top) || 4;
        this.labTop.style.top = `${Math.round(cur + slack)}px`;
      }
    }
    if (this.coach.classList.contains('on')) this.placeCoach(this.coach.dataset.anchor || null);
  }

  /**
   * Kit easel (352×485): crossbar 14–335 px wide at y 328–368, feet at 485. Its width
   * follows the frame (capped for very wide works so the legs stay short).
   */
  private static easelSize(fw: number, fh: number): { w: number; h: number; legs: number } {
    const w = Math.min(fw * 0.7, fh * 0.95);
    const hgt = (w * 485) / 352;
    return { w, h: hgt, legs: hgt * (1 - 328 / 485) };
  }

  /** Stand the easel behind the frame: the painting rests on its crossbar. */
  private placeEasel(fw: number, fh: number, hidden: boolean): void {
    const e = RestoreScreen.easelSize(fw, fh);
    const st = this.easelImg.style;
    st.display = hidden ? 'none' : '';
    st.width = `${Math.round(e.w)}px`;
    st.height = `${Math.round(e.h)}px`;
    st.left = `${Math.round((fw - e.w) / 2)}px`;
    // Crossbar top sits a few pixels under the frame's bottom edge (hidden behind it).
    st.top = `${Math.round(fh - (e.h * 328) / 485 - Math.min(6, fh * 0.01))}px`;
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
      // Front tier and beaker: label on the rack's front edge / under the beaker; rear tier: above the tube.
      const tf = r.tagAbove ? `translate(${Math.round(r.topX)}px, ${Math.round(r.bottomY)}px) translate(-50%, -100%)` : `translate(${Math.round(r.topX)}px, ${Math.round(r.bottomY + 6)}px) translateX(-50%)`;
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
  async playFinale(a: ArtworkDef, avg: number, hasNext: boolean, alive: () => boolean = () => true, mastered = false, starCount?: number): Promise<void> {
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
    // Warm gallery light falls on the restored painting, with slow golden motes.
    this.stage.classList.add('lit');
    await this.renderer.beforeAfter();
    if (!alive()) return;
    this.card.innerHTML = '';
    const admire = h('button', { class: 'btn', onClick: () => {
      this.root.classList.add('admire');
      this.layout();
    } }, svg(ICONS.eye), 'Admire');
    const museum = h('button', { class: 'btn', onClick: () => this.hooks.museum() }, svg(ICONS.museum), 'Museum');
    const next = hasNext ? h('button', { class: 'btn primary', onClick: () => this.hooks.next() }, 'Next painting', svg(ICONS.next)) : null;
    // Stars come from paintingStars(): a valid completion earns at least one, three exactly when Mastered.
    const stars = starCount ?? (mastered ? 3 : Math.max(1, Math.min(2, starsFor(avg))));
    const starRow = h('div', { class: 'finale-stars', role: 'img', 'aria-label': `${stars} of 3 stars` });
    // Rendered gold / cream stars (3D sprites from the prop pipeline) pop in one by one.
    for (let i = 0; i < 3; i++) starRow.append(h('img', { class: `fstar${i < stars ? ' on' : ''}`, src: kitUrl(i < stars ? 'starOn' : 'starOff'), alt: '', draggable: 'false' }));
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
    this.stage.classList.remove('lit');
    this.card.classList.remove('on');
    this.card.innerHTML = '';
    this.root.classList.remove('finale', 'admire');
    this.scene.setPropsVisible(true);
  }

  get inFinale(): boolean {
    return this.finale;
  }
}
