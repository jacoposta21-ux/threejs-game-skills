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
import { StudioScene, SIZES, createRenderer, loadPictures, type Box } from './StudioScene';

export { loadPictures };

const PIPETTE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m12.500 7.500 4 4-7.800 7.800c-1.300 1.300-3.200 1-4.700 1.700.7-1.500.4-3.400 1.700-4.700z" fill="currentColor" fill-opacity="0.2"/><path d="m11 6 7 7"/><path d="m14.500 9.500 3.200-3.200a2.260 2.260 0 1 0-3.200-3.200l-3.200 3.200" transform="translate(1 .8)"/></svg>';
const BARE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3.500" y="4.500" width="17" height="15" rx="2"/><path d="m4 12 7-7M4 18.500 17.500 5M9 19 20 8M15.500 19l4.500-4.500"/></svg>';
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
  /** The marks on what is still bare were turned on or off. */
  marks(on: boolean): void;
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
  | { kind: 'mix'; at: Point | null; path: (Point & { v: number })[]; moved: number; clock: Point & { t: number; v: number } }
  /** On the painting. `last` is null while the pointer is off the canvas. */
  | { kind: 'stroke'; last: (Point & { u: number; v: number }) | null; inside: Map<number, number>; still: number }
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
/** Seconds a colour takes to run from the brush marks to the rest of a zone. */
const SPREAD = 0.3;
/** Screen pixels a gesture must run inside a zone to paint it: grazing a corner does nothing. */
const GRAZE = 5;
/** Half width of the bristles, in screen pixels. */
const BRISTLES = 15;
/** A brush held still this long (ms) lets its colour run without waiting for the finger to lift. */
const STILL = 320;
/** Similarity (%) worth a word of praise. */
const CLOSE = 92;
/** World units of the tube row, the palette and the block they form. */
const { BLOCK, ROW, PAL_W, PAL_D } = SIZES;
const HAND_ICON = '<svg viewBox="0 0 48 56"><path d="M17 30V8.5a4.5 4.5 0 0 1 9 0V24l12.4 3.1A6 6 0 0 1 43 33l-1.6 12.2A9 9 0 0 1 32.500 53H25a10 10 0 0 1-8-4L6.200 34.600a4.300 4.300 0 0 1 6.400-5.700z" fill="#FFF8EA" stroke="#3A2614" stroke-width="2.600" stroke-linejoin="round"/></svg>';

/**
 * The studio. Tap a tube and paint lands on the palette; drag through the paint
 * to mix it; tap or drag over the painting to colour it. There is one colour in
 * use at any time, the last one touched: it is what the panel and the brush show
 * and exactly what the canvas gets. Any colour is welcome, and a work is complete
 * when every zone has paint.
 *
 * The colour to aim for (`target`) is a separate matter: it is one of the
 * painting's original colours, chosen by the player and changed only by the player
 * (a chip, the pipette, or Next). Pointing, mixing, painting and undoing never
 * touch it.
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
  /** The original colour the player aims for (index of a colour group), or -1: the panel, the hints and the outline refer to it. */
  private target = -1;
  /** The zone Next and the keyboard point at. It says nothing about the target. */
  private zone = -1;
  /** The zone last painted. */
  private painted = -1;
  /** The pipette is in hand: a tap on the painting chooses its colour and paints nothing. */
  private picking = false;
  private drag: Drag | null = null;
  private pointer = -1;
  private touch = false;
  private loop: { set(l: number, s?: number): void; stop(): void } | null = null;
  private raf = 0;
  private last = 0;
  private sampleAt = 0;
  /** Until when the chosen colour is outlined even where it is painted. */
  private aimUntil = 0;
  private pinUntil = 0;
  private shine = 0;
  private near = 0;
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
  private stash: { id: string; pigments: string; amt: Float32Array; used: number[]; colour: Swatch | null; target: number } | null = null;

  // Settings (applied by the app)
  quality: 'low' | 'medium' | 'high' = 'high';
  showSimilarity = true;
  hints = true;
  reducedMotion = false;
  /** Marks on what is still bare. */
  marks = false;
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
  private chips: HTMLButtonElement[] = [];
  private chipRow = h('div', { class: 'ps-chips', role: 'group', 'aria-label': 'Original colours of this painting' });
  private strip: HTMLDivElement;
  private pinNum = h('b', {});
  private pin = h('div', { class: 'ps-pin', 'aria-hidden': 'true' }, h('i', {}), this.pinNum);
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
    this.head = h('button', { class: 'ps-head panel', title: 'Mark what is still to paint', onClick: () => this.setMarks(!this.marks) }, this.titleEl, h('span', { class: 'ps-progrow' }, this.progEl, this.progTxt));
    this.top = h('div', { class: 'ps-top' },
      h('button', { class: 'icon-btn', 'aria-label': 'Back', title: 'Back', onClick: () => this.leave() }, svg(ICONS.back)),
      this.head,
      h('button', { class: 'icon-btn', 'aria-label': 'About this painting', title: 'About this painting', onClick: () => this.art && deps.info(this.art) }, svg(ICONS.info)),
      h('button', { class: 'icon-btn', 'aria-label': 'Settings', title: 'Settings', onClick: () => deps.settings() }, svg(ICONS.settings)),
      this.finishBtn);
    this.simBox = h('div', { class: 'ps-sim' }, h('span', { class: 'ps-cap' }, 'Similarity'), this.simEl, this.simWord);
    this.hintBtn = h('button', { class: 'ps-hint', 'aria-label': 'Suggest a pigment to come closer to the target', title: 'How do I get closer to the target?', onClick: () => this.hint() }, svg(ICONS.hint));
    this.info = h('div', { class: 'ps-info panel' },
      h('div', { class: 'ps-swbox ps-orig' }, h('span', { class: 'ps-cap' }, 'Target'), this.origSw, this.origName),
      h('div', { class: 'ps-swbox ps-yours' }, h('span', { class: 'ps-cap' }, 'Your mix'), this.yourSw, this.yourName),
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
      round('undo', kitImg('iconUndo', 'kit-ico'), 'Undo', () => this.undo(), 'Undo (Z)'),
      round('paint', svg(ICONS.brush), 'Paint', () => this.pickMode('paint'), 'Paint: tap or drag on the painting (P)'),
      round('mix', svg(MIX_ICON), 'Mix', () => this.pickMode('mix'), 'Mix: drag through the paint on the palette (M)'),
      round('clean', svg(ICONS.trash), 'Clean', () => this.clean(), 'Clean the palette'));
    this.btn.paint.append(h('i', { class: 'ps-drop' }));
    const scroll = (dir: number) => h('button', { class: `ps-scroll ${dir < 0 ? 'l' : 'r'}`, tabindex: -1, 'aria-hidden': 'true', onClick: () => this.chipRow.scrollBy({ left: dir * this.chipRow.clientWidth * 0.7, behavior: this.reducedMotion ? 'auto' : 'smooth' }) }, svg(ICONS.back));
    const row = h('div', { class: 'ps-chipbox' }, this.chipRow, scroll(-1), scroll(1));
    const ends = () => {
      const c = this.chipRow;
      row.classList.toggle('more-l', c.scrollLeft > 4);
      row.classList.toggle('more-r', c.scrollLeft + c.clientWidth < c.scrollWidth - 4);
    };
    this.chipRow.addEventListener('scroll', ends, { passive: true });
    new ResizeObserver(ends).observe(this.chipRow);
    this.chipRow.addEventListener('wheel', (e) => {
      if (!e.deltaY || this.chipRow.scrollWidth <= this.chipRow.clientWidth) return;
      this.chipRow.scrollLeft += e.deltaY;
      e.preventDefault();
    }, { passive: false });
    this.chipRow.addEventListener('keydown', (e) => {
      const i = this.chips.indexOf(e.target as HTMLButtonElement), to = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? this.chips.length - 1 : -1;
      if (i < 0 || !this.chips[to]) return;
      this.chips[to].focus();
      e.preventDefault();
    });
    const look = h('div', { class: 'ps-look', role: 'toolbar', 'aria-label': 'Finding your way on the painting' },
      pill('pick', PIPETTE_ICON, 'Pick', () => this.setPicking(!this.picking), 'Pick a target from the painting (I)'),
      pill('left', BARE_ICON, 'Unpainted', () => this.setMarks(!this.marks), 'Show unpainted areas (U)'),
      pill('next', ICONS.next, 'Next', () => this.nextZone(), 'Next unpainted area (N)'),
      original);
    this.strip = h('div', { class: 'ps-strip' }, h('div', { class: 'ps-card panel' }, row), look);
    this.root = h('div', { class: 'screen paint-screen' }, this.top, this.info, this.strip, this.bar, this.pin, this.badge, this.coachEl, this.hand);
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
    this.near = 0;
    this.shine = 0;
    this.painted = -1;
    if (st) {
      scene.sim.restore(st.amt);
      this.used = st.used;
      this.colour = st.colour;
    } else this.layMixes(o.mixes);
    this.stash = null;
    this.zone = this.nextBare(-1);
    this.pinUntil = 0;
    this.pin.classList.remove('show');
    this.makeChips(a);
    this.setPicking(false);
    layer.setLeft(+this.marks);
    // Something to compare with from the start, unless the guide is about to ask for a choice.
    this.target = -1;
    this.setTarget(st?.target ?? (o.tutorial ? -1 : layer.groupOf(this.zone)), false);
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
      if (!this.scene.sim.empty) this.stash = { id: this.art.id, pigments: this.scene.pigments.join(), amt: this.scene.sim.snapshot(), used: this.used, colour: this.colour, target: this.target };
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
   *
   * Wide screens: painting and its colours on the left, table on the right.
   * Upright phones: painting on top, its colours right under it; a tall painting
   * has them beside it instead, so that it can use the height.
   */
  layout(): void {
    const s = this.scene, a = this.assets;
    if (!s || !a) return;
    this.breakSegment();
    const { w, h: H } = viewport(), cls = this.root.classList, asp = a.width / a.height;
    const portrait = w / H < 1, side = !portrait && H < 520, beside = portrait && asp < 0.98;
    cls.toggle('portrait', portrait);
    cls.toggle('side', side);
    cls.toggle('beside', beside);
    cls.remove('column');
    for (const e of [this.info, this.strip, this.bar]) e.style.cssText = '';
    // Phones keep the look at the original in the header, so that the colours get the room.
    if (portrait || side) this.top.insertBefore(this.btn.compare, this.head.nextSibling);
    else this.strip.lastElementChild!.append(this.btn.compare);
    const css = getComputedStyle(document.documentElement), inset = (k: string) => parseFloat(css.getPropertyValue(k)) || 0;
    const L = inset('--sal'), Rt = inset('--sar'), B = inset('--sab');
    const bottom = (e: HTMLElement) => e.getBoundingClientRect().bottom, size = (e: HTMLElement) => e.getBoundingClientRect();
    const place = (e: HTMLElement, x: number, y: number, ww?: number) => {
      e.style.left = `${Math.round(x)}px`;
      e.style.top = `${Math.round(y)}px`;
      e.style.right = e.style.bottom = 'auto';
      if (ww) e.style.width = `${Math.round(ww)}px`;
    };
    let art: Box, pal: Box, tubes: Box, line = 0;
    if (portrait) {
      const G = 6, ww = w - 2 * G, px = Math.min(ww / BLOCK, 150), row = Math.round(ROW * px * Math.min(1, 5.4 / s.tubes.length + 0.16, H < 700 ? 0.8 : 1));
      const foot = H - B - 4 - row, top = beside ? bottom(this.top) + G : bottom(this.info) + G;
      const strip = beside ? 0 : size(this.strip).height + 10;
      const full = Math.min(ww / asp, H * 0.62), bar = size(this.bar), least = Math.min(0.66 * ww, 380), tools = 4 * 44 + 3 * 4;
      // The tools go under the palette when the screen is tall enough for it, beside it otherwise.
      const under = !beside && foot - top - strip - full - (bar.height + 10) >= ((ww * 0.92) / PAL_W) * PAL_D;
      cls.toggle('column', !under);
      const tool = under ? 0 : size(this.bar).width + 4, room = foot - top - strip - (under ? bar.height + 10 : 0) - G;
      const across = beside ? ww - 138 : ww;
      const pw0 = ww - tool, ah = Math.max(Math.min(across / asp, room - Math.max((least / PAL_W) * PAL_D, under ? 0 : tools)), 90), aw = Math.min(across, ah * asp);
      const pw = Math.min(pw0, ((room - aw / asp) * PAL_W) / PAL_D, 620), pd = (pw / PAL_W) * PAL_D, spare = Math.max(0, room - aw / asp - pd);
      art = { x: beside ? G : (w - aw) / 2, y: top + spare * 0.3, w: aw, h: aw / asp };
      const y = art.y + art.h + strip + spare * 0.35;
      pal = { x: under ? (w - pw) / 2 : G, y, w: pw, h: pd };
      tubes = { x: G, y: foot, w: ww, h: row };
      if (beside) {
        const x = art.x + art.w + 6, cw = w - G - x;
        place(this.info, x, art.y, cw);
        const ih = size(this.info).height + 5, lh = size(this.strip.lastElementChild as HTMLElement).height + 5;
        this.chipRow.style.setProperty('--rows', String(Math.max(1, Math.floor((art.h - ih - lh - 8) / 47))));
        place(this.strip, x, art.y + ih, cw);
      } else place(this.strip, G, art.y + art.h + 5, ww);
      if (under) line = pal.y + pal.h + 2;
      if (under) place(this.bar, (w - size(this.bar).width) / 2, y + pd + 5);
      else {
        const low = art.y + art.h + strip + 2;
        this.bar.style.setProperty('--tool', `${Math.max(44, Math.min(54, Math.floor((foot - low - 14) / 4) - 1))}px`);
        const bh = size(this.bar).height;
        place(this.bar, w - G - size(this.bar).width + 2, Math.max(low, Math.min(foot - bh - 4, pal.y + pd / 2 - bh / 2)));
      }
    } else {
      const M = side ? 8 : 18, x0 = L + M, x1 = w - Rt - M, bar = size(this.bar), sh = size(this.strip).height;
      const tool = side ? bar.width + 6 : 0, low = H - B - (side ? 6 : 12), topL = bottom(this.top) + (side ? 5 : 12), topR = bottom(this.info) + (side ? 5 : 10);
      const block = PAL_D + 0.12 + ROW, ph = low - topR - (side ? 0 : bar.height + 12);
      // The painting has 55 to 60% of the width; the table takes the rest, as large as the height allows.
      const px = Math.min(ph / block, ((x1 - x0 - tool) * (side ? 0.46 : 0.405)) / BLOCK), rw = Math.max(px * BLOCK, side ? Math.min(s.tubes.length * 40, (x1 - x0 - tool) * 0.5) : 0), rx = x1 - tool - rw;
      const spare = Math.max(0, ph - px * block);
      pal = { x: rx + (rw - PAL_W * px) / 2, y: topR + spare * 0.3, w: PAL_W * px, h: PAL_D * px };
      tubes = { x: rx, y: pal.y + pal.h + 0.12 * px + spare * 0.3, w: rw, h: ROW * px };
      const lw = rx - x0 - (side ? 10 : 22), gap = side ? 6 : 14, lh = low - topL - sh - gap;
      const aw = Math.min(lw, lh * asp), ah = aw / asp, free = Math.max(0, lh - ah);
      art = { x: x0 + (lw - aw) / 2, y: topL + free * 0.42, w: aw, h: ah };
      const need = Math.max(Math.min(lw, this.chips.length * (side ? 47 : 58) + size(this.strip.lastElementChild as HTMLElement).width + 34), Math.min(aw, lw));
      place(this.strip, x0 + (lw - Math.min(need, lw)) / 2, art.y + ah + gap, Math.min(need, lw));
      if (side) place(this.bar, x1 - bar.width, topR + Math.max(0, (low - topR - bar.height) / 2));
      else place(this.bar, Math.min(rx + (rw - bar.width) / 2, x1 - bar.width), tubes.y + tubes.h + 10 + spare * 0.2);
    }
    s.resize(w, H, { art, pal, tubes }, portrait);
    const r = s.paintingRect();
    this.badge.style.transform = `translate(${Math.round(r.x + r.w / 2)}px, ${Math.round(r.y + 12)}px) translateX(-50%)`;
    // Messages go between the header's two halves when there is room, otherwise over the free lower edge of the palette.
    const wide = !portrait && w >= 1240;
    this.coachEl.classList.toggle('low', !wide);
    if (!wide) {
      this.coachEl.style.left = `${Math.round(pal.x + pal.w / 2)}px`;
      this.coachEl.style.top = `${Math.round(line || tubes.y - 6)}px`;
      this.coachEl.style.maxWidth = `${Math.round(Math.min(pal.w, 460))}px`;
    } else this.coachEl.style.cssText = '';
    this.movePin();
    this.showChip(false);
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
    if (d?.kind === 'stroke' && now - d.still > STILL) {
      d.still = Infinity;
      layer.flood(SPREAD);
    }
    if (this.aimUntil && now > this.aimUntil) {
      this.aimUntil = 0;
      layer.setAim(this.target);
      s.invalidate();
    }
    if (this.pinUntil && now > this.pinUntil) {
      this.pinUntil = 0;
      this.pin.classList.remove('show');
      if (layer.hover >= 0 && !this.picking) this.outline(-1);
    }
    if (this.shine) {
      const k = (now - this.shine) / 1000;
      layer.setShine(k < 1 ? Math.max(0.001, k) : 0);
      if (k >= 1) this.shine = 0;
      s.invalidate();
    }
    layer.setPixelRatio(s.renderer.getPixelRatio());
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
    if (this.picking) this.setPicking(false);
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
      // The brush waits loaded at the edge of the palette: an idle tool never lies over the painting.
      s.setHand('brush', s.gridToWorld(62, 104), false, false);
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
    s.wipe();
    s.invalidate();
    this.deps.audio.paint();
    this.deps.toast('Palette cleaned. Undo brings the paint back.', undefined, 1800);
  }

  private showOriginal(on: boolean): void {
    clearTimeout(this.origTimer);
    this.layer?.setOriginal(on ? 1 : 0);
    this.root.classList.toggle('original', on);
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
      this.updateChips();
    }
    this.deps.audio.softClick(0.5);
    s.invalidate();
    this.syncButtons();
    this.updateHud();
  }

  // ------------------------------------------------------------ input
  private bindPointer(c: HTMLCanvasElement): void {
    // Touch browsers move a touch towards the nearest thing that answers to a click. With this the canvas is one too, and a touch near its edge stays there.
    c.addEventListener('click', () => undefined);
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
    if (this.picking) {
      this.outline(pt ? layer.zoneAt(pt.u, pt.v) : -1);
      this.canvas.style.cursor = pt ? 'crosshair' : '';
      return;
    }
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
    if (this.picking) {
      const at = s.pickPainting(cx, cy), g = at ? this.layer!.groupOf(this.layer!.zoneAt(at.u, at.v)) : -1;
      this.setPicking(false);
      if (g >= 0) {
        this.deps.audio.softClick(0.7);
        this.setTarget(g, true, at!);
        return;
      }
      // Anywhere else the pipette is simply put down, and the touch does its usual work.
    }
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
        // Also when it had already begun to flow in its own place: a tube in the hand goes where the hand goes.
        if (p) {
          d.out = true;
          [this.pour.x, this.pour.y] = [p.x, p.y];
        }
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
      // How fast the hand goes, over stretches long enough to tell: 0 slow folding, 1 a quick sweep.
      const c = d.clock, now = performance.now();
      if (now - c.t > 24) {
        const v = Math.min(1, Math.max(0, ((Math.hypot(p.x - c.x, p.y - c.y) / (now - c.t)) * 1000 - 90) / 330));
        d.clock = { x: p.x, y: p.y, t: now, v: c.v + (v - c.v) * 0.5 };
      }
      d.path.push({ x: p.x, y: p.y, v: d.clock.v });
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
      this.praise();
      if (d.moved > 45 && this.colours() > 1) this.setCoachIf(2, 3);
    } else if (d.kind === 'stroke') {
      const zones = layer.end(this.reducedMotion ? 0 : SPREAD);
      if (zones) {
        this.push({ on: 'canvas', zones });
        this.deps.changed(this.art!, layer.tints());
        this.setCoach(-1);
        this.updateChips();
        this.finishedColours(zones);
        if (layer.complete && !this.finaleShown) {
          this.finaleShown = true;
          // The bar reaches 100% and the light runs over the wet canvas before the pictures come out.
          if (!this.reducedMotion) this.shine = performance.now() + 450;
          this.setPicking(false);
          const sid = this.session;
          setTimeout(() => sid === this.session && this.visible && !this.drag && this.showFinale(), this.reducedMotion ? 300 : 1750);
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
    // Pouring first is fine too: the guide goes on with the first colour as the target.
    if (this.coach === 0) this.setTarget(this.mainGroup(), false);
    this.setCoachIf(0, 1);
    this.pour = { index, x: at.x, y: at.y, laid: 0, t: 0, held };
    if (this.mode !== 'mix') this.setMode('mix');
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
    s.settle(p.x, p.y);
    this.poured = p.index;
    this.updateHud();
    if (this.colours() > 1) this.setCoachIf(1, 2);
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
    s.setHand('knife', s.gridToWorld(gx, gy), true, this.touch);
    this.drag = { kind: 'mix', at: null, path: [{ x: gx, y: gy, v: 0 }], moved: 0, clock: { x: gx, y: gy, t: performance.now(), v: 0 } };
    this.startLoop('knife');
    this.move(cx, cy);
  }

  /** Work through the recorded path, at most `budget` cells of it: a slow frame never drops a stretch, it finishes it in the next one. */
  private stir(d: Extract<Drag, { kind: 'mix' }>, budget: number): void {
    const s = this.scene!;
    let run = 0;
    while (d.path.length && run < budget) {
      const p = d.path.shift()!;
      if (d.at) run += s.sim.bladeMove(p.x, p.y, p.v);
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
    this.setCoachIf(2, this.colours() > 1 ? 3 : 2);
  }

  // ------------------------------------------------------------ paint on the canvas
  private beginStroke(cx: number, cy: number): void {
    const s = this.scene!, layer = this.layer!, pt = s.pickPainting(cx, cy)!;
    let z = layer.zoneAt(pt.u, pt.v);
    if (!this.colour) {
      this.drag = null;
      this.tip('Tap a tube first: its colour goes on the brush', 2400);
      return;
    }
    this.finishPour();
    if (this.mode !== 'paint') this.setMode('paint');
    s.setActive('brush');
    s.setHand('brush', pt.world, true, this.touch);
    this.outline(-1);
    this.hidePin();
    layer.begin();
    // A finger aiming at a sliver that is still bare gets it, instead of the finished zone beside it.
    if (this.touch && layer.colors[z] === this.colour.hex) {
      const near = layer.bareNear(pt.u, pt.v, 14 / Math.max(1, s.paintingRect().w));
      if (near >= 0) z = near;
    }
    this.drag = { kind: 'stroke', last: { x: cx, y: cy, u: pt.u, v: pt.v }, inside: new Map(), still: performance.now() };
    this.startLoop('brush');
    this.lay(z);
    layer.stamp(pt.u, pt.v, pt.u, pt.v, this.bristles());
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
      if (run >= GRAZE) this.lay(z);
    }
    if (len) {
      layer.stamp(from.u, from.v, pt.u, pt.v, this.bristles());
      d.still = performance.now();
      s.invalidate();
    }
    d.last = { x: cx, y: cy, u: pt.u, v: pt.v };
    this.loop?.set(Math.min(1, len / 14 + 0.1), len / 30);
  }

  private bristles(): number {
    return BRISTLES / Math.max(1, this.scene!.paintingRect().w);
  }

  private lay(z: number): void {
    const layer = this.layer!;
    if (z < 0 || !this.colour || !layer.paint(z, this.colour.hex, !this.reducedMotion)) return;
    this.painted = z;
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
    else if (k === 'n') this.nextZone();
    else if (k === 'u') this.setMarks(!this.marks);
    else if (k === 'i') this.setPicking(!this.picking);
    else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) this.paintZone(this.zone);
    else if (k === 'z') this.undo();
    else if (k === 'h') this.hint();
    else if (e.key === 'Escape') this.picking ? this.setPicking(false) : this.leave();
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
    this.praise();
    s.invalidate();
  }

  /** Paint one whole zone from its middle (keyboard). */
  paintZone(z: number): void {
    const layer = this.layer;
    if (!layer || !this.colour || z < 0 || this.drag) return;
    const p = layer.interiorPoint(z);
    this.setMode('paint');
    layer.begin();
    this.drag = { kind: 'stroke', last: null, inside: new Map(), still: 0 };
    this.lay(z);
    layer.stamp(p.u, p.v, p.u, p.v, this.bristles());
    this.endDrag(true);
  }

  // ------------------------------------------------------------ zones
  /** The next bare zone after z, or z itself when nothing is bare. */
  private nextBare(z: number): number {
    const c = this.layer!.colors, n = c.length;
    for (let k = 1; k <= n; k++) if (c[(z + k + n) % n] === null) return (z + k + n) % n;
    return Math.max(0, z);
  }

  /** Next unpainted area, on request only: first in the chosen colour, then anywhere (and then its colour becomes the target). */
  private nextZone(): void {
    const layer = this.layer;
    if (!layer) return;
    if (layer.complete) return this.tip('Every area has its colour', 2000);
    const c = layer.colors, n = c.length, from = this.zone, mine = (z: number) => c[z] === null && layer.zones[z].g === this.target;
    let z = -1;
    for (let k = 1; k <= n && z < 0; k++) if (mine((from + k + n) % n)) z = (from + k + n) % n;
    if (z < 0) z = this.nextBare(from);
    this.zone = z;
    if (layer.zones[z].g !== this.target) this.setTarget(layer.zones[z].g, false);
    const left = layer.left;
    this.tip(`${left} ${left === 1 ? 'area' : 'areas'} left to paint`, 2000);
    this.showPin(layer.interiorPoint(z), 3200);
    this.outline(z);
  }

  /** Choose the original colour to aim for. Only ever called for something the player did. */
  private setTarget(g: number, show = true, at?: { u: number; v: number }): void {
    const layer = this.layer;
    if (!layer) return;
    const was = this.target;
    this.target = g;
    this.chips.forEach((c, i) => {
      c.classList.toggle('on', i === g);
      c.setAttribute('aria-pressed', String(i === g));
    });
    if (g !== was) this.near = 0;
    const st = g >= 0 ? layer.groupState(g) : null, full = !!st && st.done === st.all;
    // A colour that is already painted shows its outline for a moment only.
    layer.setAim(g, show && full);
    this.aimUntil = show && full ? performance.now() + 2600 : 0;
    this.scene?.invalidate();
    this.updateHud();
    if (g < 0 || !show) return;
    this.setCoachIf(0, 1);
    this.showChip(true);
    // The pin goes to the largest part, bare if there is one.
    let best = -1;
    layer.zones.forEach((z, i) => z.g === g && (full || layer.colors[i] === null) && (best < 0 || z.n > layer.zones[best].n) && (best = i));
    if (best >= 0) this.zone = best;
    if (this.coach < 0) this.showPin(at ?? layer.interiorPoint(best), 2600);
  }

  // ------------------------------------------------------------ the original colours
  private makeChips(a: ArtworkDef): void {
    this.chips = a.groups.map((g, i) => h('button', { class: 'ps-chip', 'data-g': i, onClick: () => {
      this.deps.audio.softClick(0.7);
      if (this.picking) this.setPicking(false);
      this.setTarget(i);
    } }, h('b', { class: 'num' }, String(i + 1)), h('span', { class: 'dab', style: `--c:${g.original}` }), h('span', { class: 'st' })));
    this.chipRow.replaceChildren(...this.chips);
    this.chipRow.scrollLeft = 0;
    this.updateChips();
  }

  /** Counts come from the zones themselves: a colour is done when all of its areas have paint, whatever the paint. */
  private updateChips(): void {
    const layer = this.layer, a = this.art;
    if (!layer || !a) return;
    this.chips.forEach((c, i) => {
      const { done, all } = layer.groupState(i), full = done === all, st = c.lastElementChild as HTMLElement;
      c.classList.toggle('done', full);
      c.classList.toggle('part', done > 0 && !full);
      c.style.setProperty('--p', `${(done / all) * 100}%`);
      if (full) st.replaceChildren(svg(ICONS.check));
      else st.textContent = done ? `${done}/${all}` : '';
      const label = `Colour ${i + 1}, ${nameColor(rgbToLab(hexToRgb(a.groups[i].original)))}: ${full ? 'painted' : done ? `${done} of ${all} areas painted` : 'not started'}`;
      c.setAttribute('aria-label', label);
      c.title = label;
    });
  }

  /** Bring the chosen chip into view, sideways only. */
  private showChip(smooth: boolean, g = this.target): void {
    const c = this.chips[g], r = this.chipRow;
    if (c) r.scrollTo({ left: c.offsetLeft - (r.clientWidth - c.offsetWidth) / 2, behavior: smooth && !this.reducedMotion ? 'smooth' : 'auto' });
  }

  /** A gesture finished a colour: say so, and leave the choice of the next one to the player. */
  private finishedColours(step: CanvasStep): void {
    const layer = this.layer!;
    if (layer.complete || this.coach >= 0) return;
    const groups = new Set([...step].filter(([, was]) => was === null).map(([z]) => layer.zones[z].g));
    for (const g of groups) {
      const st = layer.groupState(g);
      if (st.done !== st.all) continue;
      const c = this.chips[g];
      c.classList.remove('pop');
      void c.offsetWidth;
      c.classList.add('pop');
      if (g === this.target) this.tip(`Colour ${g + 1} is all painted. Choose another one`, 2600);
    }
  }

  private setPicking(on: boolean): void {
    if (on === this.picking) return;
    this.picking = on;
    this.btn.pick.classList.toggle('on', on);
    this.btn.pick.setAttribute('aria-pressed', String(on));
    this.root.classList.toggle('picking', on);
    this.canvas.style.cursor = '';
    if (!on) return this.outline(-1);
    this.interrupt();
    this.scene?.setActive(null);
    this.hidePin();
    this.tip('Tap the painting to choose a target. Nothing gets painted', 3200);
  }

  /** Marks on everything still bare: they stay until they are turned off. */
  setMarks(on: boolean, told = true): void {
    this.marks = on;
    this.btn.left.classList.toggle('on', on);
    this.btn.left.setAttribute('aria-pressed', String(on));
    this.layer?.setLeft(+on);
    this.scene?.invalidate();
    if (!told) return;
    this.deps.marks(on);
    const n = this.layer?.left ?? 0;
    this.tip(!n ? 'Every area has its colour' : on ? `Striped: ${n} ${n === 1 ? 'area' : 'areas'} left to paint` : 'Marks hidden', 2200);
  }

  // ------------------------------------------------------------ pin and outline
  private pinAt: { u: number; v: number } | null = null;
  private showPin(at: { u: number; v: number }, ms: number): void {
    this.pinAt = at;
    this.pinNum.textContent = String(this.target + 1);
    this.pinUntil = performance.now() + ms;
    this.movePin();
    this.pin.classList.add('show');
  }
  private movePin(): void {
    if (!this.pinAt || !this.scene) return;
    const p = this.scene.toScreen(this.scene.paintingToWorld(this.pinAt.u, this.pinAt.v));
    this.pin.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`;
  }
  private hidePin(): void {
    this.pinUntil = 0;
    this.pin.classList.remove('show');
  }

  /** The thin outline of the zone under the pointer. A preview, nothing more. */
  private outline(z: number): void {
    const layer = this.layer;
    if (!layer || z === layer.hover) return;
    layer.setHover(z);
    this.scene?.invalidate();
  }

  /** A mix that comes very close gets a short word; it opens and closes nothing. */
  private praise(): void {
    if (!this.colour || this.target < 0 || !this.showSimilarity) return;
    const mine = rgbToLab(this.colour.rgb), goal = rgbToLab(hexToRgb(this.art!.groups[this.target].original));
    // CIEDE2000 forgives chroma in strong blues; the eye does not. Plain distance has a say too.
    const apart = Math.hypot(mine[0] - goal[0], mine[1] - goal[1], mine[2] - goal[2]);
    const sim = apart > 16 ? 0 : accuracy(mine, goal);
    if (sim >= CLOSE && this.near < CLOSE) {
      this.simBox.classList.remove('pop');
      void this.simBox.offsetWidth;
      this.simBox.classList.add('pop');
      this.deps.audio.star(1);
      if (this.coach < 0) this.tip('Lovely, that is very close', 1800);
    }
    this.near = sim;
  }

  private updateHud(): void {
    const layer = this.layer, a = this.art;
    if (!layer || !a) return;
    const pct = layer.complete ? 100 : Math.min(99, Math.floor(layer.progress() * 100));
    (this.progEl.firstElementChild as HTMLElement).style.width = `${pct}%`;
    const n = layer.left;
    this.progTxt.textContent = n ? `${n} ${n === 1 ? 'area' : 'areas'} left` : 'Finished';
    this.head.setAttribute('aria-label', `${a.title}: ${pct}% painted, ${n} areas left. Mark what is still to paint`);
    this.top.classList.toggle('done', layer.complete);
    const g = this.target, orig = g >= 0 ? a.groups[g].original : null, you = this.colour;
    this.origSw.style.background = orig ?? '';
    this.origName.textContent = orig ? nameColor(rgbToLab(hexToRgb(orig))) : 'Choose one';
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
    if (this.btn.left) this.setMarks(this.marks, false);
    if (this.scene) this.scene.still = this.reducedMotion;
    this.updateHud();
  }

  private hint(): void {
    const s = this.scene, a = this.art, g = this.target;
    if (!s || !a) return;
    if (g < 0) return this.tip('Choose a target colour first', 2400);
    const t = paletteHint(this.colours() ? this.colour?.mix ?? null : null, recipeUnits(a.groups[g].recipe), rgbToLab(hexToRgb(a.groups[g].original)), s.pigments);
    this.tip(t.text, 6000);
    if (t.pigment !== undefined) s.nudge(s.pigments.indexOf(t.pigment));
  }

  // ------------------------------------------------------------ coach
  /** What to do now, in as few words as possible: the hand shows the rest. */
  private coachLine(): string {
    if (this.coach === 0) return 'Choose a colour to aim for';
    if (this.coach === 1) return this.colours() ? 'Now another tube' : 'Tap a tube of paint';
    if (this.coach === 2) return 'Drag through the paint to mix it';
    if (this.coach === 3) return 'Tap the painting, or sweep across it';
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

  /** The colour with the largest share of the canvas. */
  private mainGroup(): number {
    const a = this.art!.groups.map((g) => g.area);
    return a.indexOf(Math.max(...a));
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
    if (i === 0) requestAnimationFrame(() => this.coach === 0 && this.showChip(false, this.mainGroup()));
    if (i < 0) {
      this.hand.classList.remove('show');
      if (this.target < 0 && this.layer) this.setTarget(this.mainGroup(), false);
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
        // The colour that covers most of the painting: the first stroke changes it at once. Any other will do.
        const r = this.chips[this.mainGroup()]?.getBoundingClientRect();
        if (r) at = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      } else if (this.coach === 1) {
        // The two main pigments of the target: the first mix already comes out close to it.
        const recipe = this.art!.groups[Math.max(0, this.target)].recipe;
        const want = Object.entries(recipe).sort((a, b) => b[1] - a[1]).map(([id]) => s.pigments.indexOf(+id)).filter((i) => i >= 0), have = s.sim.totals();
        at = s.tubeScreen(Math.max(0, want.find((i) => have[i] < 0.05) ?? have.findIndex((x) => x < 0.05)));
      } else if (this.coach === 2) {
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

  /** The first steps once more, from Settings. */
  replay(): void {
    if (!this.scene || this.layer?.complete) return;
    this.setTarget(-1, false);
    this.setCoach(0);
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
        this.showSimilarity ? h('div', {}, h('span', {}, fid.total < 70 ? 'Shared with the original' : 'Colour fidelity'), h('b', {}, formatAccuracy(fid.total))) : null),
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
      target: this.target,
      picking: this.picking,
      marks: layer.material.uniforms.uLeft.value,
      hover: layer.hover,
      painted: this.painted,
      groups: this.art!.groups.map((_g, i) => layer.groupState(i)),
      coach: this.coach,
      guide: this.hand.classList.contains('show') ? this.handPose : '',
      undo: this.steps.length,
      tints: layer.tints(),
      zones: layer.colors.slice(),
      left: layer.left,
      zone: this.zone,
      pigments: s.pigments,
      dpr: s.renderer.getPixelRatio(),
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
