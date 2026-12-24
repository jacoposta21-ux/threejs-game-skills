import type { ArtworkDef } from '../art/ArtworkTypes';
import type { ArtworkAssets } from '../art/ArtworkAssets';
import { fidelityOf } from '../art/Progression';
import { recipeUnits } from '../art/ArtworkDB';
import { download, toPng } from '../art/TintRenderer';
import { mixPigments } from '../colors/PigmentMixer';
import { mixAdvice } from '../colors/MixAdvice';
import { paletteHint } from '../colors/PaletteHint';
import { nameColor } from '../colors/ColorNaming';
import { hexToRgb, rgbToHex, rgbToLab, type RGB } from '../colors/ColorMath';
import { accuracy, formatAccuracy } from '../colors/ColorAccuracy';
import type { AudioManager } from '../services/AudioManager';
import type { WebGLRenderer } from 'three';
import { h, svg, ICONS } from '../ui/dom';
import { kitImg } from '../ui/kit';
import { Modal } from '../ui/Modal';
import { viewport } from '../ui/viewport';
import { PaintLayer, type CanvasStep } from './PaintLayer';
import { StudioScene, createRenderer, loadPictures } from './StudioScene';

export { loadPictures };

const MIX_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 19.500c4.500-.4 9.200-3 12-5.800l1.500-1.500-2.900-2.900-1.500 1.500C9.300 13.600 4.600 16.500 3 19.500z" fill="currentColor" fill-opacity="0.22"/><path d="m15.300 10.500 5-5a1.700 1.700 0 0 0-2.400-2.400l-5 5"/><path d="M11 20.800c2.600.9 5.200-.6 7.600-.2 1 .2 1.700.6 2.400 1"/></svg>`;

export interface PaintStudioDeps {
  audio: AudioManager;
  toast(text: string, color?: string, ms?: number): void;
  back(): void;
  info(a: ArtworkDef): void;
  settings(): void;
  /** The canvas changed (once per gesture or undo): record it. */
  changed(a: ArtworkDef, tints: Record<string, string>): void;
  /** Name of the saved version this canvas belongs to, if any. */
  versionName(a: ArtworkDef): string | null;
  /** Keep the canvas in the museum. Returns false when it could not be kept. */
  save(a: ArtworkDef, tints: Record<string, string>, asNew: boolean): boolean;
  next(a: ArtworkDef): void;
  museum(a: ArtworkDef): void;
  /** The first steps are done (or skipped). */
  guided(): void;
  /** A finished canvas is being looked at: what it brought, and what comes next. */
  finished(a: ArtworkDef, tints: Record<string, string>): FinishInfo;
}

export interface FinishInfo {
  moods: { name: string; color: string; fresh: boolean }[];
  lines: { icon: string; text: string; good?: boolean }[];
  next: { title: string; thumb: HTMLElement } | null;
}

export interface OpenOptions {
  pigments: readonly number[];
  /** Colours already on the canvas (hex per group or zone). */
  tints: Record<string, string>;
  /** Unfinished mixes from the earlier version (units per pigment id): they start on the palette. */
  mixes: number[][];
  /** Show the first steps. */
  tutorial: boolean;
  /** An idea to try, shown for a moment. */
  idea?: string;
}

type Point = { x: number; y: number };
type Drag =
  /** On a tube: a tap lays a portion, holding lays more, dragging chooses the place. */
  | { kind: 'tube'; index: number; x: number; y: number; t: number; out: boolean }
  /** On the palette, not yet moved: a tap picks the colour, a drag mixes. */
  | { kind: 'touch'; x: number; y: number; gx: number; gy: number }
  | { kind: 'mix'; at: Point | null; path: Point[]; moved: number }
  /** On the painting. `last` is null while the pointer is off the canvas. */
  | { kind: 'stroke'; last: (Point & { u: number; v: number }) | null; inside: Map<number, number> }
  /** On the desk: whatever it reaches first. */
  | { kind: 'desk' };

/** Paint coming out of a tube. It goes on by itself until a whole portion is laid. */
interface Pour { index: number; x: number; y: number; laid: number; t: number; held: boolean }

type Step = { on: 'canvas'; zones: CanvasStep } | { on: 'palette'; amt: Float32Array };

/** The colour in use, and the paint it is made of (all 14 pigments). */
interface Swatch { rgb: RGB; hex: string; mix: number[] }

export type Mode = 'mix' | 'paint';

const MAX_PALETTE_STEPS = 10;
const MAX_CANVAS_STEPS = 80;
/** Paint units one tap of a tube lays. */
export const PORTION = 2.4;
const POUR_S = 0.36;
/** Holding a tube this long starts pouring before the finger is lifted. */
const HOLD_MS = 260;
/** Where the colours go, in the order they are used: so that each pair lies side by side along the upper edge (grid cells, y up). */
const SPOTS: Point[] = [[90, 113], [120, 115], [148, 108], [170, 88], [63, 101], [40, 84], [178, 61], [164, 38], [130, 32], [98, 34]].map(([x, y]) => ({ x, y }));
/** Seconds a colour takes to spread over a zone. */
const SPREAD = 0.3;
/** Screen pixels a gesture must run inside a zone to paint it: grazing a corner does nothing. */
const GRAZE = 5;
const HAND_ICON = '<svg viewBox="0 0 48 56"><path d="M17 30V8.5a4.5 4.5 0 0 1 9 0V24l12.4 3.1A6 6 0 0 1 43 33l-1.6 12.2A9 9 0 0 1 32.500 53H25a10 10 0 0 1-8-4L6.200 34.600a4.300 4.300 0 0 1 6.400-5.700z" fill="#FFF8EA" stroke="#3A2614" stroke-width="2.600" stroke-linejoin="round"/></svg>';

/**
 * The studio. Tap a tube and paint lands on the palette; drag through the paint
 * to mix it; tap or drag over the painting to colour it. There is one colour in
 * use at any time, the last one touched: it is what the panel and the brush show
 * and exactly what the canvas gets. Any colour is welcome, the original is only a
 * guide, and a work is complete when every zone has paint.
 */
export class PaintStudio {
  readonly root: HTMLDivElement;
  private deps: PaintStudioDeps;
  private canvas: HTMLCanvasElement;
  private renderer: WebGLRenderer | null = null;
  private scene: StudioScene | null = null;
  private layer: PaintLayer | null = null;
  art: ArtworkDef | null = null;
  private assets: ArtworkAssets | null = null;
  private mode: Mode = 'mix';
  private colour: Swatch | null = null;
  private pour: Pour | null = null;
  private poured = 0;
  /** Tubes in the order they were first used on this palette. */
  private used: number[] = [];
  /** The zone the panel compares with. */
  private zone = -1;
  private drag: Drag | null = null;
  private pointer = -1;
  private touch = false;
  private loop: { set(l: number, s?: number): void; stop(): void } | null = null;
  private raf = 0;
  private last = 0;
  private sampleAt = 0;
  private hoverUntil = 0;
  private leftUntil = 0;
  private soundAt = 0;
  private visible = false;
  private finaleShown = false;
  private finale: Modal | null = null;
  private coach = -1;
  private tipTimer = 0;
  private origTimer = 0;
  private session = 0;
  private steps: Step[] = [];
  private slow = 0;
  private hand = h('div', { class: 'ps-hand', 'aria-hidden': 'true' }, svg(HAND_ICON));
  private handPose = '';
  /** Paint left on the palette, for coming back to the same work. */
  private stash: { id: string; pigments: string; amt: Float32Array; used: number[]; colour: Swatch | null } | null = null;

  // Settings (applied by the app)
  quality: 'low' | 'medium' | 'high' = 'high';
  showSimilarity = true;
  hints = true;
  reducedMotion = false;
  /** Lower the resolution when the device cannot keep a smooth frame rate. */
  adaptive = true;

  // DOM
  private titleEl = h('span', { class: 'ps-title' });
  private progEl = h('span', { class: 'ps-prog' }, h('i'));
  private progTxt = h('span', { class: 'ps-prog-txt' });
  private head: HTMLButtonElement;
  private origSw = h('span', { class: 'ps-sw' });
  private yourSw = h('span', { class: 'ps-sw' });
  private origName = h('small', {});
  private yourName = h('small', {});
  private simEl = h('b', { class: 'ps-sim-val' });
  private simWord = h('small', {});
  private simBox: HTMLDivElement;
  private coachMsg = h('span', {});
  private skipBtn = h('button', { class: 'ps-skip', onClick: () => this.setCoach(-1) }, 'Skip');
  private coachEl = h('div', { class: 'ps-coach', 'aria-live': 'polite' }, this.coachMsg, this.skipBtn);
  private badge = h('div', { class: 'ps-orig-tag', 'aria-hidden': 'true' }, 'Original');
  private finishBtn: HTMLButtonElement;
  private hintBtn: HTMLButtonElement;
  private top: HTMLDivElement;
  private info: HTMLDivElement;
  private bar: HTMLDivElement;
  private btn: Record<string, HTMLButtonElement> = {};

  constructor(parent: HTMLElement, canvas: HTMLCanvasElement, deps: PaintStudioDeps) {
    this.deps = deps;
    this.canvas = canvas;
    const round = (key: string, icon: Node, label: string, fn: () => void, title: string) =>
      (this.btn[key] = h('button', { class: `ps-tool t-${key}`, 'aria-label': title, title, onClick: fn }, h('span', { class: 'face' }, icon), h('span', { class: 'lbl' }, label)));
    const pill = (key: string, icon: string, label: string, fn: () => void, title: string) =>
      (this.btn[key] = h('button', { class: `ps-pill t-${key}`, 'aria-label': title, title, onClick: fn }, svg(icon), h('span', { class: 'lbl' }, label)));
    this.finishBtn = h('button', { class: 'ps-finish', onClick: () => this.showFinale() }, svg(ICONS.check), 'Finish');
    this.head = h('button', { class: 'ps-head panel', title: 'Show what is still to paint', onClick: () => this.showLeft() }, this.titleEl, h('span', { class: 'ps-progrow' }, this.progEl, this.progTxt));
    this.top = h('div', { class: 'ps-top' },
      h('button', { class: 'icon-btn', 'aria-label': 'Back', title: 'Back', onClick: () => this.leave() }, svg(ICONS.back)),
      this.head,
      h('button', { class: 'icon-btn', 'aria-label': 'About this painting', title: 'About this painting', onClick: () => this.art && deps.info(this.art) }, svg(ICONS.info)),
      h('button', { class: 'icon-btn', 'aria-label': 'Settings', title: 'Settings', onClick: () => deps.settings() }, svg(ICONS.settings)),
      this.finishBtn);
    this.simBox = h('div', { class: 'ps-sim' }, h('span', { class: 'ps-cap' }, 'Similarity'), this.simEl, this.simWord);
    this.hintBtn = h('button', { class: 'ps-hint', 'aria-label': 'Suggest a pigment to come closer to the original', title: 'How do I get closer to the original?', onClick: () => this.hint() }, svg(ICONS.hint));
    this.info = h('div', { class: 'ps-info panel' },
      h('button', { class: 'ps-swbox ps-orig', 'aria-label': 'Original colour of the marked area. Press for the next area', title: 'Next area', onClick: () => this.nextZone(true) }, h('span', { class: 'ps-cap' }, 'Original'), this.origSw, this.origName),
      h('div', { class: 'ps-swbox' }, h('span', { class: 'ps-cap' }, 'Your colour'), this.yourSw, this.yourName),
      this.simBox,
      this.hintBtn);
    const original = pill('compare', ICONS.eye, 'Original', () => undefined, 'Original: hold to compare');
    let since = 0;
    original.addEventListener('pointerdown', () => {
      since = performance.now();
      this.showOriginal(true);
    });
    const off = () => {
      if (!since) return;
      // A quick tap shows it for a moment; holding shows it for as long as the finger stays.
      const quick = performance.now() - since < 350;
      since = 0;
      if (quick) this.origTimer = window.setTimeout(() => this.showOriginal(false), 1600);
      else this.showOriginal(false);
    };
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel', 'blur', 'keyup']) original.addEventListener(ev, off);
    original.addEventListener('keydown', (e) => {
      if ((e.key !== ' ' && e.key !== 'Enter') || e.repeat) return;
      since = performance.now();
      this.showOriginal(true);
    });
    this.bar = h('div', { class: 'ps-bar', role: 'toolbar', 'aria-label': 'Tools' },
      round('mix', svg(MIX_ICON), 'Mix', () => this.pickMode('mix'), 'Mix: drag through the paint on the palette (M)'),
      round('paint', svg(ICONS.brush), 'Paint', () => this.pickMode('paint'), 'Paint: tap or drag on the painting (P)'),
      round('undo', kitImg('iconUndo', 'kit-ico'), 'Undo', () => this.undo(), 'Undo (Z)'),
      h('span', { class: 'ps-more' },
        pill('clean', ICONS.trash, 'Clean', () => this.clean(), 'Clean the palette'),
        original));
    this.btn.paint.querySelector('.face')!.append(h('i', { class: 'ps-drop' }));
    this.root = h('div', { class: 'screen paint-screen' }, this.top, this.info, this.badge, this.coachEl, this.bar, this.hand);
    parent.append(this.root);
    this.root.prepend(canvas);
    this.bindPointer(canvas);
    this.syncButtons();
    window.addEventListener('keydown', (e) => this.onKey(e));
  }

  // ------------------------------------------------------------ lifecycle
  open(a: ArtworkDef, assets: ArtworkAssets, o: OpenOptions): void {
    this.close();
    const sid = ++this.session;
    this.art = a;
    this.assets = assets;
    this.steps = [];
    this.slow = 0;
    this.titleEl.replaceChildren(h('b', {}, a.title), h('span', {}, ` · ${a.artist}`));
    if (!this.renderer) {
      this.renderer = createRenderer(this.canvas);
      // Registered after the renderer's own listener: it must have its new context before we repaint.
      this.canvas.addEventListener('webglcontextrestored', () => this.scene?.contextRestored());
    }
    const scene = new StudioScene(this.renderer, o.pigments, this.quality);
    scene.still = this.reducedMotion;
    this.scene = scene;
    // Work in progress comes back exactly as it was left.
    const layer = new PaintLayer(this.renderer, a, assets, o.tints);
    this.layer = layer;
    scene.setPainting(layer.material, assets.width / assets.height);
    this.finaleShown = layer.complete;
    const st = this.stash?.id === a.id && this.stash.pigments === o.pigments.join() ? this.stash : null;
    this.used = [];
    this.colour = null;
    if (st) {
      scene.sim.restore(st.amt);
      this.used = st.used;
      this.colour = st.colour;
    } else this.layMixes(o.mixes);
    this.stash = null;
    this.zone = this.nextBare(-1);
    this.coach = -1;
    this.coachEl.classList.remove('show');
    this.hand.classList.remove('show');
    this.skipBtn.style.display = 'none';
    this.root.classList.remove('coaching');
    this.setMode('mix');
    scene.setActive(null);
    if (this.colour) this.setColour(this.colour);
    this.setCoach(o.tutorial ? 0 : -1);
    this.updateHud();
    this.layout();
    if (o.idea && !o.tutorial) setTimeout(() => sid === this.session && this.coach < 0 && this.tip(o.idea!, 5200), 400);
    this.last = performance.now();
    if (this.visible && !this.raf) this.tick();
  }

  /** Mixes kept in jars by the earlier version of the game: dollops along the lower part of the palette. */
  private layMixes(mixes: number[][]): void {
    const s = this.scene!;
    mixes.slice(0, 4).forEach((units, i) => {
      const v = s.pigments.map((id) => (units[id] ?? 0) * 0.16);
      if (v.some((x) => x > 0)) s.sim.depositMix(v, 84 + i * 26, 66, 8);
    });
  }

  show(on: boolean): void {
    this.visible = on;
    this.root.classList.toggle('show', on);
    if (!on) {
      this.interrupt();
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    } else if (this.scene && !this.raf) {
      this.last = performance.now();
      this.tick();
    }
  }

  /** The page is hidden, an ad starts, the player leaves: the gesture under way ends here, once, and is recorded. */
  interrupt(): void {
    this.endDrag();
    this.finishPour();
    this.showOriginal(false);
  }

  /** Put the table away: frees the painting's GPU memory and keeps the paint left on the palette. */
  close(): void {
    this.interrupt();
    this.session++;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    clearTimeout(this.tipTimer);
    this.tipTimer = 0;
    this.finale?.close();
    this.finale = null;
    if (this.scene && this.art) {
      if (!this.scene.sim.empty) this.stash = { id: this.art.id, pigments: this.scene.pigments.join(), amt: this.scene.sim.snapshot(), used: this.used, colour: this.colour };
      this.layer?.dispose();
      this.scene.dispose();
      this.renderer?.renderLists.dispose();
    }
    this.scene = null;
    this.layer = null;
    this.assets = null;
    this.steps = [];
  }

  private leave(): void {
    this.interrupt();
    this.deps.back();
  }

  /**
   * One framing per window size. Nothing here depends on the tool in use or on
   * messages, so the painting never moves while playing.
   */
  layout(): void {
    const s = this.scene, a = this.assets;
    if (!s || !a) return;
    this.breakSegment();
    const { w, h: H } = viewport(), cls = this.root.classList;
    const portrait = w / H < 1, side = !portrait && H < 520;
    cls.toggle('portrait', portrait);
    // Phones on their side: the tools stand at the right, the height goes to the table.
    cls.toggle('side', side);
    cls.remove('column');
    // Upright phones keep the look at the original in the header, away from the paint.
    if (portrait) this.top.insertBefore(this.btn.compare, this.head.nextSibling);
    else this.bar.lastElementChild!.append(this.btn.compare);
    const top = Math.max(this.top.getBoundingClientRect().bottom, this.info.getBoundingClientRect().bottom) + 6;
    if (portrait) {
      // The tools stand beside the palette unless the screen is so tall that a row under it costs the painting nothing.
      const bar = this.bar.getBoundingClientRect().height + 8, px = (w - 12) / 4.1, art = Math.min(4.1 / (a.width / a.height), 3.4);
      const column = (H - top - bar) / px < art + 2.83 + 1.02 + 0.3;
      cls.toggle('column', column);
      const safe = H - this.root.getBoundingClientRect().height;
      s.resize(w, H, { top, left: 6, right: 6, bottom: (column ? 6 : bar) + Math.max(0, safe) }, true, column ? this.bar.getBoundingClientRect().width + 6 : 0);
      if (column) {
        const p = s.paletteRect(), b = this.bar.getBoundingClientRect().height;
        this.bar.style.top = `${Math.round(Math.max(s.paintingRect().y + s.paintingRect().h + 3, p.y + p.h / 2 - b / 2))}px`;
      } else this.bar.style.top = '';
    } else {
      this.bar.style.top = '';
      const b = this.bar.getBoundingClientRect();
      s.resize(w, H, side ? { top, left: 10, right: w - b.left + 6, bottom: 8 } : { top: top + 4, left: 18, right: 18, bottom: H - b.top + 8 }, false);
    }
    const r = s.paintingRect();
    this.badge.style.transform = `translate(${Math.round(r.x + r.w / 2)}px, ${Math.round(r.y + 12)}px) translateX(-50%)`;
  }

  // ------------------------------------------------------------ frame loop
  private tick = (): void => {
    const s = this.scene, layer = this.layer;
    if (!this.visible || !s || !layer) {
      this.raf = 0;
      return;
    }
    this.raf = requestAnimationFrame(this.tick);
    const now = performance.now(), raw = now - this.last, dt = Math.min(0.05, raw / 1000);
    this.last = now;
    const d = this.drag;
    if (d?.kind === 'tube' && !d.out && !this.pour && now - d.t > HOLD_MS) this.startPour(d.index, this.home(d.index), true);
    // Pouring follows real time: slow frames must not starve the flow.
    if (this.pour) this.flow(this.pour, Math.min(0.25, raw / 1000));
    if (d?.kind === 'mix') this.stir(d, 220);
    this.guide(now);
    if (layer.update(this.reducedMotion ? 9 : dt)) s.invalidate();
    // The outline breathes for a moment, then goes: a still table draws nothing.
    if (this.hoverUntil && now > this.hoverUntil) {
      this.hoverUntil = 0;
      layer.setHover(-1);
      s.invalidate();
    }
    if (this.leftUntil) {
      const k = Math.max(0, (this.leftUntil - now) / 1500);
      layer.setLeft(this.reducedMotion ? +(k > 0) : Math.sin(k * Math.PI * 3) ** 2);
      if (!k) this.leftUntil = 0;
      s.invalidate();
    }
    const wasDrawn = s.drawn;
    s.frame(dt);
    if (this.adaptive && wasDrawn && s.drawn && raw < 1000) {
      this.slow = raw > 30 ? this.slow + 1 : Math.max(0, this.slow - 0.5);
      if (this.slow > 24) {
        this.slow = 0;
        if (!s.scaleDown()) this.slow = -1e6;
      }
    }
  };

  // ------------------------------------------------------------ tools
  private setMode(m: Mode): void {
    this.mode = m;
    this.scene?.setActive(m === 'mix' ? 'knife' : 'brush');
    this.syncButtons();
  }

  /** A tool button: the tool comes to hand, and a line says what it does. */
  private pickMode(m: Mode): void {
    const s = this.scene;
    if (!s) return;
    if (this.mode !== m) this.deps.audio.lift();
    this.setMode(m);
    if (m === 'mix') s.setHand('knife', s.gridToWorld(118, 66), false, false);
    else {
      const p = this.layer!.interiorPoint(Math.max(0, this.zone));
      s.setHand('brush', s.paintingToWorld(p.u, p.v), false, false);
    }
    if (this.coach >= 0) return;
    if (m === 'mix') this.tip(this.colours() ? 'Drag through the paint to mix it' : 'Tap a tube to lay some paint', 2200);
    else this.tip(this.colour ? 'Tap or drag on the painting' : 'Tap a tube first: its colour goes on the brush', 2200);
  }

  private clean(): void {
    const s = this.scene;
    if (!s || this.drag) return;
    this.finishPour();
    if (s.sim.empty) return;
    this.markPalette();
    s.sim.clear();
    this.used = [];
    s.invalidate();
    this.deps.audio.paint();
    this.deps.toast('Palette cleaned. Undo brings the paint back.', undefined, 1800);
  }

  private showOriginal(on: boolean): void {
    clearTimeout(this.origTimer);
    this.layer?.setOriginal(on ? 1 : 0);
    this.badge.classList.toggle('show', on);
    this.btn.compare.classList.toggle('on', on);
    this.scene?.invalidate();
  }

  private syncButtons(): void {
    for (const m of ['mix', 'paint'] as const) {
      this.btn[m].classList.toggle('on', this.mode === m);
      this.btn[m].setAttribute('aria-pressed', String(this.mode === m));
    }
    this.btn.undo.disabled = !this.steps.length;
  }

  // ------------------------------------------------------------ undo
  private push(s: Step): void {
    this.steps.push(s);
    const max = s.on === 'palette' ? MAX_PALETTE_STEPS : MAX_CANVAS_STEPS;
    if (this.steps.filter((x) => x.on === s.on).length > max) this.steps.splice(this.steps.findIndex((x) => x.on === s.on), 1);
    this.syncButtons();
  }

  private markPalette(): void {
    this.push({ on: 'palette', amt: this.scene!.sim.snapshot() });
  }

  undo(): void {
    const s = this.scene, layer = this.layer;
    if (!s || !layer || this.drag) return;
    this.finishPour();
    const step = this.steps.pop();
    if (!step) return;
    if (step.on === 'palette') s.sim.restore(step.amt);
    else {
      layer.undo(step.zones, this.reducedMotion ? 0 : 0.22);
      this.finaleShown = layer.complete;
      this.deps.changed(this.art!, layer.tints());
      this.zone = step.zones.keys().next().value ?? this.zone;
    }
    this.deps.audio.softClick(0.5);
    s.invalidate();
    this.syncButtons();
    this.updateHud();
  }

  // ------------------------------------------------------------ input
  private bindPointer(c: HTMLCanvasElement): void {
    c.style.touchAction = 'none';
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (e) => {
      // One hand at a time: a second finger must not break the gesture under way.
      if (this.pointer >= 0 || e.button > 0) return;
      this.pointer = e.pointerId;
      this.touch = e.pointerType === 'touch';
      this.deps.audio.unlock();
      try {
        c.setPointerCapture(e.pointerId);
      } catch {
        /* the pointer is already gone */
      }
      this.down(e.clientX, e.clientY);
    });
    c.addEventListener('pointermove', (e) => {
      if (this.pointer >= 0 && e.pointerId !== this.pointer) return;
      if (!this.drag) {
        if (e.pointerType === 'mouse') this.hover(e.clientX, e.clientY);
        return;
      }
      // Every position the browser recorded since the last event, where it can tell.
      const evs = e.getCoalescedEvents?.() ?? [];
      for (const p of evs.length ? evs : [e]) this.move(p.clientX, p.clientY);
    });
    c.addEventListener('pointerup', (e) => {
      if (e.pointerId !== this.pointer) return;
      // The place where the finger lifts counts too: a fast flick may end between two moves.
      this.move(e.clientX, e.clientY);
      this.endDrag(true);
    });
    const cancel = (e: PointerEvent) => e.pointerId === this.pointer && this.endDrag();
    c.addEventListener('pointercancel', cancel);
    c.addEventListener('lostpointercapture', cancel);
    c.addEventListener('pointerleave', () => {
      if (!this.drag && this.layer) this.outline(-1);
    });
  }

  private hover(cx: number, cy: number): void {
    const s = this.scene, layer = this.layer;
    if (!s || !layer) return;
    const pt = s.pickPainting(cx, cy);
    if (pt) {
      const z = layer.zoneAt(pt.u, pt.v);
      this.outline(z);
      // Over the painting the brush comes to hand by itself, once there is a colour to use.
      if (this.colour && this.mode !== 'paint') this.setMode('paint');
    } else this.outline(-1);
    const kind = this.mode === 'mix' ? 'knife' : 'brush', at = pt?.world ?? s.pickPalette(cx, cy)?.world;
    s.setActive(at ? kind : null);
    if (at) s.setHand(kind, at, false, false);
    this.canvas.style.cursor = at ? 'none' : s.pickTube(cx, cy) >= 0 || s.pickTool(cx, cy) ? 'pointer' : '';
  }

  private down(cx: number, cy: number): void {
    const s = this.scene;
    if (!s) return;
    const tube = s.pickTube(cx, cy);
    if (tube >= 0) {
      this.finishPour();
      s.hopTube(tube);
      this.drag = { kind: 'tube', index: tube, x: cx, y: cy, t: performance.now(), out: false };
      return;
    }
    const pt = s.pickPainting(cx, cy);
    if (pt) return this.beginStroke(cx, cy);
    const pal = s.pickPalette(cx, cy);
    if (pal) {
      this.finishPour();
      this.drag = { kind: 'touch', x: cx, y: cy, gx: pal.x, gy: pal.y };
      return;
    }
    const tool = s.pickTool(cx, cy);
    if (tool) return this.pickMode(tool === 'knife' ? 'mix' : 'paint');
    this.drag = { kind: 'desk' };
  }

  private startLoop(kind: 'squeeze' | 'knife' | 'brush'): void {
    this.loop?.stop();
    this.loop = this.deps.audio.paintLoop(kind);
  }

  private move(cx: number, cy: number): void {
    const s = this.scene, d = this.drag;
    if (!s || !d) return;
    if (d.kind === 'tube') {
      const far = Math.hypot(cx - d.x, cy - d.y) > 12;
      if (!far && !d.out) return;
      const p = s.pickPalette(cx, cy);
      if (this.pour) {
        if (p && d.out) [this.pour.x, this.pour.y] = [p.x, p.y];
        return;
      }
      // Dragged off its place: it pours where it reaches the palette.
      d.out = true;
      if (p) this.startPour(d.index, p, true);
    } else if (d.kind === 'touch') {
      if (Math.hypot(cx - d.x, cy - d.y) > (this.touch ? 7 : 4)) this.beginMix(d.gx, d.gy, cx, cy);
    } else if (d.kind === 'mix') {
      const p = s.pickPalette(cx, cy, true);
      if (!p) return;
      d.path.push({ x: p.x, y: p.y });
      if (s.pickPalette(cx, cy)) s.setHand('knife', s.gridToWorld(p.x, p.y), true, this.touch);
    } else if (d.kind === 'stroke') this.strokeTo(d, cx, cy);
    else if (s.pickPainting(cx, cy)) this.beginStroke(cx, cy);
    else {
      const p = s.pickPalette(cx, cy);
      if (p) this.beginMix(p.x, p.y, cx, cy);
    }
  }

  /** Layout or zoom changed under the finger: go on from the new place, without joining the two. */
  private breakSegment(): void {
    const d = this.drag;
    if (d?.kind === 'stroke') d.last = null;
    else if (d?.kind === 'mix') {
      this.stir(d, Infinity);
      this.scene!.sim.bladeUp();
      d.at = null;
    }
  }

  /** The gesture is over. `lifted`: by the player; otherwise it was interrupted, and only what is already done stays. */
  private endDrag(lifted = false): void {
    const d = this.drag, s = this.scene, layer = this.layer;
    this.drag = null;
    this.pointer = -1;
    this.loop?.stop();
    this.loop = null;
    if (!d || !s || !layer) return;
    s.release();
    if (d.kind === 'tube') {
      if (this.pour) this.pour.held = false;
      else if (lifted && !d.out) this.startPour(d.index, this.home(d.index), false);
    } else if (d.kind === 'touch') {
      if (lifted) this.pick(d.gx, d.gy);
    } else if (d.kind === 'mix') {
      this.stir(d, Infinity);
      s.sim.bladeUp();
      if (d.at) this.look(d.at.x, d.at.y, 5);
      if (d.moved > 45 && this.colours() > 1) this.setCoachIf(1, 2);
    } else if (d.kind === 'stroke') {
      const zones = layer.end();
      if (zones) {
        this.push({ on: 'canvas', zones });
        this.deps.changed(this.art!, layer.tints());
        this.setCoach(-1);
        if (layer.complete && !this.finaleShown) {
          this.finaleShown = true;
          const sid = this.session;
          setTimeout(() => sid === this.session && this.visible && !this.drag && this.showFinale(), this.reducedMotion ? 200 : 1100);
        }
      }
      this.updateHud();
    }
    // A finger leaves nothing in hand to hover.
    if (this.touch && !s.portrait) s.setActive(null);
    s.invalidate();
  }

  // ------------------------------------------------------------ paint on the palette
  /** The place of a colour on the palette: kept while it is in use, next to the previous one. */
  private home(index: number): Point {
    let k = this.used.indexOf(index);
    if (k < 0) k = this.used.push(index) - 1;
    return SPOTS[k % SPOTS.length];
  }

  private startPour(index: number, at: Point, held: boolean): void {
    const s = this.scene!;
    this.finishPour();
    this.markPalette();
    this.pour = { index, x: at.x, y: at.y, laid: 0, t: 0, held };
    if (this.mode !== 'mix') this.setMode('mix');
    this.nextZone(false);
    s.setTube(index, s.gridToWorld(at.x, at.y), 1);
    this.deps.audio.plop(1);
    this.loop?.stop();
    this.loop = this.deps.audio.paintLoop('squeeze');
    this.loop.set(0.8, 0.6);
    this.setColour(this.pure(index));
    if (this.reducedMotion && !held) this.finishPour();
  }

  /** Lay the paint of one stretch of time: a rope that coils into a round, ridged dollop. */
  private flow(p: Pour, dt: number): void {
    const s = this.scene!;
    // The tube has to get there first.
    if (!this.reducedMotion && p.t === 0 && s.tubes[p.index].lift < 0.6 && dt < 1) return;
    let left = p.laid < PORTION ? (PORTION / POUR_S) * dt : p.held ? 2.6 * dt : 0;
    if (p.laid < PORTION && !p.held) left = Math.min(left, PORTION - p.laid);
    p.t += dt;
    while (left > 1e-6) {
      const u = Math.min(left, 0.03), k = p.laid / PORTION, rad = 11.5 * Math.sqrt(k <= 1 ? k : Math.abs(((k - 1) % 2) - 1)), a = (rad / 4.4) * Math.PI * 2 + (k > 1 ? k * 9 : 0);
      s.sim.deposit(p.index, p.x + Math.cos(a) * rad * 1.08, p.y + Math.sin(a) * rad * 0.94, u, 3.1 + 0.5 * Math.sin(a * 2.3));
      p.laid += u;
      left -= u;
    }
    s.setTube(p.index, s.gridToWorld(p.x, p.y), 0.75 + 0.25 * Math.sin(p.t * 9));
    if (!p.held && p.laid >= PORTION - 1e-3) this.endPour();
  }

  private endPour(): void {
    const p = this.pour, s = this.scene;
    this.pour = null;
    if (!this.drag || this.drag.kind === 'tube') {
      this.loop?.stop();
      this.loop = null;
    }
    if (!p || !s) return;
    s.setTube(p.index, null);
    this.poured = p.index;
    this.updateHud();
    if (this.colours() > 1) this.setCoachIf(0, 1);
    this.coachText();
  }

  /** Whatever is still to come out of the tube lands at once. */
  private finishPour(): void {
    const p = this.pour;
    if (!p || !this.scene) return;
    p.held = false;
    p.t ||= 1e-3;
    this.flow(p, 9);
    if (this.pour) this.endPour();
  }

  private beginMix(gx: number, gy: number, cx: number, cy: number): void {
    const s = this.scene!;
    this.finishPour();
    this.markPalette();
    if (this.mode !== 'mix') this.setMode('mix');
    s.setActive('knife');
    this.nextZone(false);
    s.setHand('knife', s.gridToWorld(gx, gy), true, this.touch);
    this.drag = { kind: 'mix', at: null, path: [{ x: gx, y: gy }], moved: 0 };
    this.startLoop('knife');
    this.move(cx, cy);
  }

  /** Work through the recorded path, at most `budget` cells of it: a slow frame never drops a stretch, it finishes it in the next one. */
  private stir(d: Extract<Drag, { kind: 'mix' }>, budget: number): void {
    const s = this.scene!;
    let run = 0;
    while (d.path.length && run < budget) {
      const p = d.path.shift()!;
      if (d.at) run += s.sim.bladeMove(p.x, p.y);
      else s.sim.bladeDown(p.x, p.y);
      d.at = p;
    }
    if (!run) return;
    d.moved += run;
    this.loop?.set(Math.min(1, run / 6 + 0.15) * Math.min(1, s.sim.carried * 3 + 0.25), run / 8);
    // The colour under the knife is the colour in use, compared live with the original.
    const now = performance.now();
    if (d.at && now - this.sampleAt > 70) {
      this.sampleAt = now;
      this.look(d.at.x, d.at.y, 4);
    }
  }

  private pure(index: number): Swatch {
    const v = new Float64Array(this.scene!.pigments.length);
    v[index] = 1;
    return this.swatch(v);
  }

  private swatch(v: ArrayLike<number>): Swatch {
    const mix = this.scene!.sim.km.full(v);
    const rgb = mixPigments(mix).rgb.map((c) => Math.min(1, Math.max(0, c))) as RGB;
    return { mix, rgb, hex: rgbToHex(rgb).toUpperCase() };
  }

  /** The one colour in use: panel, brush and canvas all read it from here. */
  private setColour(c: Swatch): void {
    this.colour = c;
    this.scene?.setToolPaint('brush', c.rgb);
    this.scene?.setToolPaint('knife', c.rgb);
    this.updateHud();
  }

  /** Take the paint at a point of the palette as the colour in use. */
  private look(x: number, y: number, r: number): boolean {
    const got = this.scene?.sim.sample(x, y, r);
    if (!got) return false;
    this.setColour(this.swatch(got));
    return true;
  }

  /** A tap on the palette: that paint, and nothing else, goes on the brush. */
  private pick(x: number, y: number): void {
    const s = this.scene!;
    if (!this.look(x, y, 2.5) && !this.look(x, y, 10)) {
      this.tip(this.colours() ? 'Tap the paint to take its colour' : 'Tap a tube to lay some paint', 2200);
      return;
    }
    s.sim.pickup(x, y, 3, 0.12);
    this.setMode('paint');
    s.setHand('brush', s.gridToWorld(x, y), false, this.touch);
    this.deps.audio.dip();
    this.yourSw.classList.remove('pop');
    void this.yourSw.offsetWidth;
    this.yourSw.classList.add('pop');
    this.setCoachIf(1, this.colours() > 1 ? 2 : 1);
  }

  // ------------------------------------------------------------ paint on the canvas
  private beginStroke(cx: number, cy: number): void {
    const s = this.scene!, layer = this.layer!, pt = s.pickPainting(cx, cy)!;
    let z = layer.zoneAt(pt.u, pt.v);
    if (!this.colour) {
      this.drag = null;
      this.setZone(z);
      this.outline(z, 1600);
      this.tip('Tap a tube first: its colour goes on the brush', 2400);
      return;
    }
    this.finishPour();
    if (this.mode !== 'paint') this.setMode('paint');
    s.setActive('brush');
    s.setHand('brush', pt.world, true, this.touch);
    this.outline(-1);
    layer.begin();
    // A finger aiming at a sliver that is still bare gets it, instead of the finished zone beside it.
    if (this.touch && layer.colors[z] === this.colour.hex) {
      const near = layer.bareNear(pt.u, pt.v, 14 / Math.max(1, s.paintingRect().w));
      if (near >= 0) z = near;
    }
    this.drag = { kind: 'stroke', last: { x: cx, y: cy, u: pt.u, v: pt.v }, inside: new Map() };
    this.startLoop('brush');
    this.lay(z, pt.u, pt.v);
  }

  /**
   * Follow the pointer over the painting. Every zone crossed takes the colour, once
   * per gesture; the path between two events is walked in small steps, so a fast
   * swipe misses nothing. Off the canvas the line breaks, and starts afresh on the
   * way back in.
   */
  private strokeTo(d: Extract<Drag, { kind: 'stroke' }>, cx: number, cy: number): void {
    const s = this.scene!, layer = this.layer!, pt = s.pickPainting(cx, cy);
    if (!pt) {
      d.last = null;
      return;
    }
    s.setHand('brush', pt.world, true, this.touch);
    const from = d.last ?? { x: cx, y: cy, u: pt.u, v: pt.v }, len = Math.hypot(cx - from.x, cy - from.y), n = Math.max(1, Math.ceil(len / 1.5));
    for (let k = 1; k <= n; k++) {
      const f = k / n, u = from.u + (pt.u - from.u) * f, v = from.v + (pt.v - from.v) * f, z = layer.zoneAt(u, v);
      const run = (d.inside.get(z) ?? 0) + len / n;
      d.inside.set(z, run);
      if (run >= GRAZE) this.lay(z, u, v);
    }
    d.last = { x: cx, y: cy, u: pt.u, v: pt.v };
    this.loop?.set(Math.min(1, len / 14 + 0.1), len / 30);
  }

  private lay(z: number, u: number, v: number): void {
    const layer = this.layer!;
    if (z < 0 || !this.colour) return;
    this.setZone(z);
    const big = layer.zones[z].n / (layer.W * layer.H);
    if (!layer.paint(z, this.colour.hex, u, v, this.reducedMotion ? 0 : SPREAD * (0.75 + Math.min(0.4, big)))) return;
    const now = performance.now();
    if (now - this.soundAt > 90) {
      this.soundAt = now;
      this.deps.audio.paint();
    }
    this.updateHud();
    this.scene!.invalidate();
  }

  private onKey(e: KeyboardEvent): void {
    if (!this.visible || !this.scene || Modal.openCount > 0 || e.ctrlKey && e.key !== 'z' || e.metaKey && e.key !== 'z' || e.altKey) return;
    if (e.target instanceof HTMLInputElement || this.drag) return;
    const n = e.key === '0' ? 10 : parseInt(e.key, 10), k = e.key.toLowerCase();
    if (n >= 1 && n <= this.scene.pigments.length) {
      if (e.repeat) return;
      this.startPour(n - 1, this.home(n - 1), false);
    } else if (k === 'm') this.stirByKey();
    else if (k === 'p' || k === 'b') this.pickMode('paint');
    else if (k === 'n') this.nextZone(true);
    else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) this.paintZone(this.zone);
    else if (k === 'z') this.undo();
    else if (k === 'h') this.hint();
    else if (e.key === 'Escape') this.leave();
    else return;
    e.preventDefault();
  }

  /** Keyboard mixing: a few turns of the knife through everything laid so far, ending in the middle. */
  private stirByKey(): void {
    const s = this.scene!, on = this.used.map((_i, k) => SPOTS[k % SPOTS.length]);
    if (this.mode !== 'mix') this.setMode('mix');
    this.finishPour();
    if (!on.length || s.sim.empty) return this.pickMode('mix');
    this.markPalette();
    const c = { x: 108, y: 68 };
    s.sim.bladeDown(on[0].x, on[0].y);
    for (const p of on) {
      s.sim.bladeMove(p.x, p.y);
      for (let a = 0; a < 7; a++) s.sim.bladeMove(p.x + Math.cos(a) * 6, p.y + Math.sin(a) * 6);
      s.sim.bladeMove(c.x, c.y);
    }
    for (let a = 0; a < 40; a += 0.4) s.sim.bladeMove(c.x + Math.cos(a) * (18 - a * 0.3), c.y + Math.sin(a) * (13 - a * 0.2));
    s.sim.bladeUp();
    this.look(c.x, c.y, 6);
    s.invalidate();
  }

  /** Paint one whole zone from its middle (keyboard). */
  paintZone(z: number): void {
    const layer = this.layer;
    if (!layer || !this.colour || z < 0 || this.drag) return;
    const p = layer.interiorPoint(z);
    this.setMode('paint');
    layer.begin();
    this.drag = { kind: 'stroke', last: null, inside: new Map() };
    this.lay(z, p.u, p.v);
    this.endDrag(true);
  }

  // ------------------------------------------------------------ zones
  /** The next bare zone after z, or z itself when nothing is bare. */
  private nextBare(z: number): number {
    const c = this.layer!.colors, n = c.length;
    for (let k = 1; k <= n; k++) if (c[(z + k + n) % n] === null) return (z + k + n) % n;
    return Math.max(0, z);
  }

  /** Move the comparison on: after painting an area, to one that is still bare; on request, to the next one. */
  private nextZone(asked: boolean): void {
    const layer = this.layer;
    if (!layer) return;
    if (!asked && layer.colors[this.zone] === null) return;
    this.setZone(asked && layer.complete ? (this.zone + 1) % layer.zones.length : this.nextBare(this.zone));
    if (asked) this.outline(this.zone, 2200);
  }

  private setZone(z: number): void {
    if (z < 0 || z === this.zone) return;
    this.zone = z;
    this.updateHud();
  }

  private outline(z: number, ms = 0): void {
    const layer = this.layer!;
    this.hoverUntil = z >= 0 && ms ? performance.now() + ms : 0;
    if (z === layer.hover) return;
    layer.setHover(z);
    if (z >= 0) this.setZone(z);
    this.scene?.invalidate();
  }

  /** Light up everything that is still bare. */
  private showLeft(): void {
    const layer = this.layer;
    if (!layer) return;
    const n = layer.left;
    if (n) this.leftUntil = performance.now() + 1500;
    this.tip(n ? `${n} ${n === 1 ? 'area' : 'areas'} left to paint` : 'Every area has its colour', 2000);
  }

  private updateHud(): void {
    const layer = this.layer, a = this.art;
    if (!layer || !a) return;
    const pct = layer.complete ? 100 : Math.min(99, Math.floor(layer.progress() * 100));
    (this.progEl.firstElementChild as HTMLElement).style.width = `${pct}%`;
    this.progTxt.textContent = `${pct}%`;
    this.head.setAttribute('aria-label', `${a.title}: ${pct}% painted. Show what is still to paint`);
    this.top.classList.toggle('done', layer.complete);
    const g = layer.groupOf(this.zone), orig = g >= 0 ? a.groups[g].original : null, you = this.colour;
    this.origSw.style.background = orig ?? '';
    this.origName.textContent = orig ? nameColor(rgbToLab(hexToRgb(orig))) : '—';
    this.yourSw.style.background = you?.hex ?? '';
    this.yourName.textContent = you ? nameColor(rgbToLab(you.rgb)) : 'No paint yet';
    this.root.style.setProperty('--loaded', you?.hex ?? 'transparent');
    this.root.classList.toggle('loaded', !!you);
    this.simBox.style.display = this.showSimilarity || this.hints ? '' : 'none';
    this.simEl.style.display = this.showSimilarity ? '' : 'none';
    this.hintBtn.style.display = this.hints ? '' : 'none';
    if (orig && you) {
      const o = rgbToLab(hexToRgb(orig)), y = rgbToLab(you.rgb);
      this.simEl.textContent = `${Math.round(accuracy(y, o))}%`;
      this.simWord.textContent = this.hints ? mixAdvice(y, o) : '';
    } else {
      this.simEl.textContent = '–';
      this.simWord.textContent = '';
    }
  }

  fidelity(): { total: number; perGroup: Record<string, number> } {
    return fidelityOf(this.art!, this.layer!.tints());
  }

  /** Settings changed while the studio is open. */
  settingsChanged(): void {
    if (this.scene) this.scene.still = this.reducedMotion;
    this.updateHud();
  }

  private hint(): void {
    const s = this.scene, a = this.art, g = this.layer?.groupOf(this.zone) ?? -1;
    if (!s || !a || g < 0) return;
    const t = paletteHint(this.colours() ? this.colour?.mix ?? null : null, recipeUnits(a.groups[g].recipe), rgbToLab(hexToRgb(a.groups[g].original)), s.pigments);
    this.outline(this.zone, 1600);
    this.tip(t.text, 6000);
    if (t.pigment !== undefined) s.nudge(s.pigments.indexOf(t.pigment));
  }

  // ------------------------------------------------------------ coach
  /** What to do now, in as few words as possible: the hand shows the rest. */
  private coachLine(): string {
    if (this.coach === 0) return this.colours() ? 'Now another colour' : 'Tap a tube of paint';
    if (this.coach === 1) return 'Drag through the paint to mix it';
    if (this.coach === 2) return 'Tap the painting, in any colour you like';
    return '';
  }

  /** How many pigments lie on the palette. */
  private colours(): number {
    return this.scene?.sim.totals().filter((x) => x > 0.05).length ?? 0;
  }

  private coachText(): void {
    if (this.tipTimer || this.coach < 0) return;
    this.coachMsg.textContent = this.coachLine();
  }

  private setCoach(i: number): void {
    const was = this.coach;
    if (i === was && i < 0) return;
    this.coach = i;
    clearTimeout(this.tipTimer);
    this.tipTimer = 0;
    const text = this.coachLine();
    if (text) this.coachMsg.textContent = text;
    this.coachEl.classList.toggle('show', !!text);
    this.skipBtn.style.display = i >= 0 ? '' : 'none';
    this.root.classList.toggle('coaching', i >= 0);
    if (i < 0) {
      this.hand.classList.remove('show');
      if (was >= 0) this.deps.guided();
    }
  }

  /** The guide's hand taps the tubes, stirs the paint, taps the painting. It steps aside while the player acts. */
  private guide(now: number): void {
    const s = this.scene, layer = this.layer;
    if (this.coach < 0 || !s || !layer) return;
    let at: Point | null = null, pose = 'tap';
    if (!this.drag && !this.pour && Modal.openCount === 0) {
      if (this.coach === 0) {
        // The two main pigments of the area: the first mix already comes out close to the original.
        const recipe = this.art!.groups[Math.max(0, layer.groupOf(this.zone))].recipe;
        const want = Object.entries(recipe).sort((a, b) => b[1] - a[1]).map(([id]) => s.pigments.indexOf(+id)).filter((i) => i >= 0), have = s.sim.totals();
        at = s.tubeScreen(Math.max(0, want.find((i) => have[i] < 0.05) ?? have.findIndex((x) => x < 0.05)));
      } else if (this.coach === 1) {
        // From one dollop to the other and round the middle, where the mix belongs.
        const a = SPOTS[0], b = SPOTS[1], t = this.reducedMotion ? 0.4 : (now / 2600) % 1, c = { x: 106, y: 78 };
        const k = Math.min(1, t / 0.4), e = k * k * (3 - 2 * k), th = Math.max(0, t - 0.4) * 21 + 1.2;
        const p = t < 0.4 ? { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e } : { x: c.x + Math.cos(th) * 16, y: c.y + Math.sin(th) * 14 + 8 * (1 - (t - 0.4) / 0.6) };
        at = s.gridToScreen(p.x, p.y);
        pose = 'stir';
      } else {
        const p = layer.interiorPoint(Math.max(0, this.zone));
        at = s.toScreen(s.paintingToWorld(p.u, p.v));
      }
    }
    this.hand.classList.toggle('show', !!at);
    if (!at) return;
    if (pose !== this.handPose) this.hand.dataset.pose = this.handPose = pose;
    const t = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)`;
    if (this.hand.style.transform !== t) this.hand.style.transform = t;
  }

  /** Move the coach on when the step it asks for has been done. */
  private setCoachIf(at: number, to: number): void {
    if (this.coach === at && to !== at) this.setCoach(to);
  }

  /** A line in the coach's place for a moment. Nothing moves to make room for it. */
  private tip(text: string, ms: number): void {
    clearTimeout(this.tipTimer);
    this.coachMsg.textContent = text;
    this.coachEl.classList.add('show');
    this.tipTimer = window.setTimeout(() => {
      this.tipTimer = 0;
      const line = this.coachLine();
      if (line) this.coachMsg.textContent = line;
      else this.coachEl.classList.remove('show');
    }, ms);
  }

  // ------------------------------------------------------------ finale
  private showFinale(): void {
    const layer = this.layer, a = this.art, assets = this.assets;
    if (!layer || !a || !assets || this.finale || !layer.complete) return;
    this.interrupt();
    const fid = this.fidelity();
    const yours = layer.snapshot(900);
    yours.className = 'pf-img';
    yours.setAttribute('role', 'img');
    yours.setAttribute('aria-label', 'Your version');
    const orig = document.createElement('canvas');
    orig.width = yours.width;
    orig.height = yours.height;
    orig.getContext('2d')!.drawImage(assets.image, 0, 0, orig.width, orig.height);
    orig.className = 'pf-img';
    orig.setAttribute('role', 'img');
    orig.setAttribute('aria-label', 'The original');
    this.deps.audio.levelComplete(3);
    const end = this.deps.finished(a, layer.tints());
    const m = new Modal(this.root.parentElement ?? this.root, '', 'paint-finale', false);
    m.card.setAttribute('aria-label', `${a.title}: finished`);
    this.finale = m;
    const fig = (c: HTMLElement, cap: string) => h('figure', { class: 'pf-fig' }, c, h('figcaption', {}, cap));
    // The bare canvas the player started from is wiped away: before, then after.
    const bare = document.createElement('canvas');
    bare.width = yours.width;
    bare.height = yours.height;
    bare.getContext('2d')!.drawImage(assets.image, 0, 0, bare.width, bare.height);
    bare.className = 'pf-bare';
    const reveal = h('div', { class: 'pf-reveal' }, yours, bare);
    const name = this.deps.versionName(a);
    let saved = false;
    const keep = (asNew: boolean) => {
      if (saved) return true;
      saved = this.deps.save(a, layer.tints(), asNew);
      if (saved) {
        save.replaceChildren(svg(ICONS.museum), 'See in Museum');
        saveNew?.remove();
      }
      return saved;
    };
    const save = h('button', { class: 'btn', onClick: () => {
      if (!saved) return void keep(false);
      m.close();
      this.deps.museum(a);
    } }, svg(ICONS.museum), name ? 'Update saved version' : 'Save to Museum');
    const saveNew = name ? h('button', { class: 'btn', onClick: () => keep(true) }, svg(ICONS.plus), 'Save as new version') : null;
    m.card.append(
      h('h3', { class: 'pf-title' }, a.title),
      h('div', { class: 'pf-sub' }, `${a.artist} · ${a.year}`),
      h('div', { class: 'pf-pair' }, fig(orig, 'Original'), fig(reveal, name ?? 'Your version')),
      h('div', { class: 'pf-stats' },
        h('div', {}, h('span', {}, 'Completion'), h('b', {}, '100%')),
        this.showSimilarity ? h('div', {}, h('span', {}, 'Colour fidelity'), h('b', {}, formatAccuracy(fid.total))) : null),
      end.moods.length ? h('div', { class: 'pf-moods' }, h('span', {}, 'Mood'), ...end.moods.map((x) => h('b', { class: x.fresh ? 'new' : '', style: `--c:${x.color}` }, x.name, x.fresh ? h('i', {}, 'New') : null)))
        : h('p', { class: 'pf-note' }, 'Faithful or reinvented, every finished painting counts the same.'),
      end.lines.length ? h('ul', { class: 'pf-lines' }, ...end.lines.map((l) => h('li', { class: l.good ? 'good' : '' }, svg(l.icon), h('span', {}, l.text)))) : '',
      h('div', { class: 'pf-actions' },
        save, saveNew,
        h('button', { class: `btn primary${end.next ? ' pf-next' : ''}`, 'aria-label': `Next Painting${end.next ? `: ${end.next.title}` : ''}`, onClick: () => {
          // A first version is kept without asking; an existing one is only changed on request.
          if (!name) keep(false);
          m.close();
          this.deps.next(a);
        } }, end.next?.thumb ?? svg(ICONS.next), h('span', { class: 'pf-nx' }, 'Next Painting', end.next ? h('small', {}, end.next.title) : null)),
        h('button', { class: 'btn', onClick: () => m.close() }, svg(ICONS.brush), 'Keep Painting'),
        h('button', { class: 'btn', onClick: () => this.exportPng() }, svg(ICONS.download), 'Export PNG')));
    m.onClose = () => {
      this.finale = null;
      setTimeout(() => m.destroy(), 300);
    };
    m.open();
  }

  async exportPng(): Promise<void> {
    const layer = this.layer, a = this.art;
    if (!layer || !a) return;
    try {
      // The canvas exactly as painted.
      download(await toPng(layer.snapshot()), `${a.id}-my-version.png`);
      this.deps.toast('PNG exported');
    } catch {
      this.deps.toast('Export is not available in this browser.');
    }
  }

  // ------------------------------------------------------------ test hooks
  debug(): Record<string, unknown> {
    const s = this.scene, layer = this.layer;
    if (!s || !layer) return { ready: false };
    return {
      ready: true,
      art: this.art?.id,
      mode: this.mode,
      colour: this.colour?.hex ?? null,
      pouring: !!this.pour,
      drag: this.drag?.kind ?? null,
      coach: this.coach,
      guide: this.hand.classList.contains('show') ? this.handPose : '',
      undo: this.steps.length,
      tints: layer.tints(),
      zones: layer.colors.slice(),
      left: layer.left,
      zone: this.zone,
      pigments: s.pigments,
      dpr: s.renderer.getPixelRatio(),
      insets: s.insets,
      totals: s.sim.totals(),
      progress: layer.progress(),
      complete: layer.complete,
      animating: layer.animating,
      finale: !!this.finale,
      tubes: s.pigments.map((_id, i) => s.tubeScreen(i)),
      spots: SPOTS.map((p) => s.gridToScreen(p.x, p.y)),
      middle: s.gridToScreen(108, 68),
      hole: s.gridToScreen(39.5, 26.5),
      painting: s.paintingRect(),
      palette: s.paletteRect(),
      brushTip: s.toScreen(s.brush.group.position),
      knifeTip: s.toScreen(s.knife.group.position),
      fidelity: this.fidelity().total,
      poured: this.poured,
      memory: { ...s.renderer.info.memory },
      calls: s.renderer.info.render.calls,
      triangles: s.renderer.info.render.triangles,
    };
  }

  /** Screen point of a pixel of the painting (image uv). */
  paintingPoint(u: number, v: number): Point | null {
    return this.scene ? this.scene.toScreen(this.scene.paintingToWorld(u, v)) : null;
  }

  /** A point well inside zone z (image uv), for tests. */
  zonePoint(z: number): { u: number; v: number } | null {
    return this.layer ? this.layer.interiorPoint(z) : null;
  }
}
