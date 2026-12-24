import type { ArtworkDef } from '../art/ArtworkTypes';
import type { ArtworkAssets } from '../art/ArtworkAssets';
import { fidelityOf } from '../art/Progression';
import { recipeUnits } from '../art/ArtworkDB';
import { download, toPng } from '../art/TintRenderer';
import { mixPigments } from '../colors/PigmentMixer';
import { mixAdvice } from '../colors/MixAdvice';
import { paletteHint } from '../colors/PaletteHint';
import { nameColor } from '../colors/ColorNaming';
import { PIGMENTS } from '../colors/Pigments';
import { hexToRgb, rgbToHex, rgbToLab, type RGB } from '../colors/ColorMath';
import { accuracy, formatAccuracy } from '../colors/ColorAccuracy';
import type { AudioManager } from '../services/AudioManager';
import type { WebGLRenderer } from 'three';
import { h, svg, ICONS } from '../ui/dom';
import { Modal } from '../ui/Modal';
import { viewport } from '../ui/viewport';
import { PaintLayer } from './PaintLayer';
import { StudioScene, createRenderer, type ToolKind } from './StudioScene';

const KNIFE_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 20.5c3.5-.6 8.4-3.6 11.2-6.4l1.6-1.6-2.8-2.8-1.6 1.6C9.1 14.1 4.1 17 3.5 20.5z" fill="currentColor" fill-opacity="0.18"/><path d="M3.5 20.5c3.5-.6 8.4-3.6 11.2-6.4l1.6-1.6-2.8-2.8-1.6 1.6C9.1 14.1 4.1 17 3.5 20.5z"/><path d="m15.2 10.9 2.3-2.3"/><path d="m17.2 8.9 3.3-3.3"/></svg>`;
const FILL_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m5 11 7-7 7 7-7 7z" fill="currentColor" fill-opacity="0.18"/><path d="m5 11 7-7 7 7-7 7z"/><path d="M5 11h14"/><path d="M20 15.5s1.6 2 1.6 3.1a1.6 1.6 0 0 1-3.2 0c0-1.1 1.6-3.1 1.6-3.1z" fill="currentColor"/></svg>`;

export interface PaintStudioDeps {
  audio: AudioManager;
  toast(text: string, color?: string, ms?: number): void;
  back(): void;
  info(a: ArtworkDef): void;
  settings(): void;
  /** The canvas changed (region painted, repainted or undone): record it. */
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
  /** Colours already on the canvas (hex per region). */
  tints: Record<string, string>;
  /** Unfinished mixes from the earlier version (units per pigment id): they start on the palette. */
  mixes: number[][];
  /** Show the four first steps. */
  tutorial: boolean;
  /** An idea to try, shown for a moment. */
  idea?: string;
}

type Drag =
  | { kind: 'carry'; tool: ToolKind; index: number; hold?: number }
  | { kind: 'squeeze'; index: number; x: number; y: number; hold: number; laid: number }
  | { kind: 'knife'; x: number; y: number }
  | { kind: 'dip'; x: number; y: number }
  | { kind: 'stroke'; u: number; v: number; r: number; dist: number };

type Step = { on: 'canvas' } | { on: 'palette'; amt: Float32Array };

/** A colour the player is working with, and the paint it is made of (all 14 pigments). */
interface Swatch { rgb: RGB; mix: number[]; where: string }

const BRUSHES = [{ name: 'S', px: 11 }, { name: 'M', px: 19 }, { name: 'L', px: 32 }];
const MAX_PALETTE_STEPS = 10;
/** Holding a resting tube this long squeezes it straight onto the palette. */
const HOLD_MS = 280;
const SPOTS = [[86, 62], [108, 62], [97, 80], [120, 78], [76, 80], [130, 60], [98, 44], [120, 44], [78, 46], [140, 78]].map(([x, y]) => ({ x, y }));
const HAND_ICON = '<svg viewBox="0 0 48 56"><path d="M17 30V8.5a4.5 4.5 0 0 1 9 0V24l12.4 3.1A6 6 0 0 1 43 33l-1.6 12.2A9 9 0 0 1 32.500 53H25a10 10 0 0 1-8-4L6.200 34.600a4.300 4.300 0 0 1 6.400-5.700z" fill="#FFF8EA" stroke="#3A2614" stroke-width="2.600" stroke-linejoin="round"/></svg>';

/**
 * The studio: squeeze paint onto a wooden palette, mix it with a palette knife,
 * load a brush and paint the canvas. Any colour is welcome: similarity to the
 * original is shown for information only, and a work is complete when every
 * region has paint, whatever its colours.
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
  private tool: ToolKind | null = null;
  private tubeIndex = 0;
  private fillMode = false;
  private brushSize = 1;
  /** What the brush carries, or null when it is clean. */
  private brush: Swatch | null = null;
  /** The mix last touched on the palette. */
  private mix: Swatch | null = null;
  private charge = 0;
  private region = -1;
  private drag: Drag | null = null;
  private pointer = -1;
  private loop: { set(l: number, s?: number): void; stop(): void } | null = null;
  private raf = 0;
  private last = 0;
  private squeezeAt = 0;
  private sampleAt = 0;
  private hoverUntil = 0;
  private visible = false;
  private finaleShown = false;
  private finale: Modal | null = null;
  private coach = -1;
  private tipTimer = 0;
  private session = 0;
  private steps: Step[] = [];
  private slow = 0;
  private coachRoom = 0;
  /** Where paint was last laid or worked on the palette (grid units): the guide points there. */
  private spot = { x: 99, y: 60 };
  private hand = h('div', { class: 'ps-hand', 'aria-hidden': 'true' }, svg(HAND_ICON));
  private handPose = '';
  /** Paint left on the palette, for coming back to the same work. */
  private stash: { id: string; pigments: string; amt: Float32Array } | null = null;

  // Settings (applied by the app)
  quality: 'low' | 'medium' | 'high' = 'high';
  guided = true;
  showSimilarity = true;
  hints = true;
  reducedMotion = false;
  /** Lower the resolution when the device cannot keep a smooth frame rate. */
  adaptive = true;

  // DOM
  private titleEl = h('div', { class: 'ps-title' });
  private progEl = h('div', { class: 'ps-prog' }, h('i'));
  private progTxt = h('span', { class: 'ps-prog-txt' });
  private origSw = h('span', { class: 'ps-sw' });
  private yourSw = h('span', { class: 'ps-sw' });
  private origName = h('small', {});
  private yourName = h('small', {});
  private simEl = h('b', { class: 'ps-sim-val' });
  private simWord = h('small', {});
  private simBox: HTMLDivElement;
  private dots = h('div', { class: 'ps-dots', role: 'group', 'aria-label': 'Regions of the painting' });
  private coachMsg = h('span', {});
  private skipBtn = h('button', { class: 'ps-skip', onClick: () => this.setCoach(-1) }, 'Skip');
  private coachEl = h('div', { class: 'ps-coach', 'aria-live': 'polite' }, this.coachMsg, this.skipBtn);
  private finishBtn: HTMLButtonElement;
  private hintBtn: HTMLButtonElement;
  private top: HTMLDivElement;
  private info: HTMLDivElement;
  private bar: HTMLDivElement;
  private btn: Record<string, HTMLButtonElement> = {};

  constructor(parent: HTMLElement, canvas: HTMLCanvasElement, deps: PaintStudioDeps) {
    this.deps = deps;
    this.canvas = canvas;
    const sq = (key: string, icon: string, label: string, fn: () => void, title = label) => {
      const b = h('button', { class: `kit-sq ps-tool t-${key}`, 'aria-label': title, title, onClick: fn }, svg(icon), h('span', { class: 'lbl' }, label));
      this.btn[key] = b;
      return b;
    };
    this.finishBtn = h('button', { class: 'btn primary small ps-finish', onClick: () => this.showFinale() }, svg(ICONS.check), 'Finish');
    this.top = h('div', { class: 'ps-top' },
      h('button', { class: 'icon-btn', 'aria-label': 'Back', title: 'Back', onClick: () => this.leave() }, svg(ICONS.back)),
      h('div', { class: 'ps-head panel' }, this.titleEl, h('div', { class: 'ps-progrow' }, this.progEl, this.progTxt)),
      h('button', { class: 'icon-btn', 'aria-label': 'About this painting', title: 'About this painting', onClick: () => this.art && deps.info(this.art) }, svg(ICONS.info)),
      h('button', { class: 'icon-btn', 'aria-label': 'Settings', title: 'Settings', onClick: () => deps.settings() }, svg(ICONS.settings)),
      this.finishBtn);
    this.simBox = h('div', { class: 'ps-sim' }, h('span', { class: 'ps-cap' }, 'Similarity'), this.simEl, this.simWord);
    this.hintBtn = h('button', { class: 'ps-hint', 'aria-label': 'Suggest a pigment to come closer to the original', title: 'How do I get closer to the original?', onClick: () => this.hint() }, svg(ICONS.hint));
    this.info = h('div', { class: 'ps-info panel' },
      h('div', { class: 'ps-cmp' },
        h('div', { class: 'ps-swbox' }, h('span', { class: 'ps-cap' }, 'Original'), this.origSw, this.origName),
        h('div', { class: 'ps-swbox' }, h('span', { class: 'ps-cap' }, 'Your colour'), this.yourSw, this.yourName),
        this.simBox,
        this.hintBtn),
      this.dots);
    const compare = sq('compare', ICONS.eye, 'Original', () => undefined, 'Hold to see the original painting');
    const original = (on: number) => () => {
      this.layer?.setOriginal(on);
      this.scene?.invalidate();
    };
    compare.addEventListener('pointerdown', original(1));
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) compare.addEventListener(ev, original(0));
    compare.addEventListener('keydown', (e) => (e.key === ' ' || e.key === 'Enter') && original(1)());
    compare.addEventListener('keyup', original(0));
    this.bar = h('div', { class: 'ps-bar', role: 'toolbar', 'aria-label': 'Tools' },
      sq('knife', KNIFE_ICON, 'Knife', () => this.select('knife'), 'Palette knife: drag on the palette to mix (K)'),
      sq('brush', ICONS.brush, 'Brush', () => this.brushButton(), 'Brush: dip it in paint, then paint the canvas. Press again to change size (B)'),
      sq('fill', FILL_ICON, 'Fill', () => this.toggleFill(), 'Fill: one tap paints a whole region (F)'),
      sq('undo', ICONS.undo, 'Undo', () => this.undo(), 'Undo (Z)'),
      sq('clean', ICONS.trash, 'Clean', () => this.clean(), 'Wipe the palette clean'),
      compare,
      sq('view', ICONS.fit, 'Canvas', () => this.toggleFocus(), 'Switch between palette and canvas view (V)'));
    this.root = h('div', { class: 'screen paint-screen' }, this.top, this.info, this.coachEl, this.bar, this.hand);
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
    this.brush = null;
    this.mix = null;
    this.region = -1;
    this.tool = null;
    this.fillMode = false;
    this.steps = [];
    this.slow = 0;
    this.titleEl.replaceChildren(h('b', {}, a.title), h('span', {}, ` · ${a.artist}`));
    if (!this.renderer) {
      this.renderer = createRenderer(this.canvas);
      // Registered after the renderer's own listener: it must have its new context before we repaint.
      this.canvas.addEventListener('webglcontextrestored', () => {
        this.scene?.contextRestored();
        this.layer?.rebuild();
        this.steps = this.steps.filter((s) => s.on === 'palette');
        this.syncButtons();
      });
    }
    const scene = new StudioScene(this.renderer, o.pigments, this.quality);
    scene.still = this.reducedMotion;
    this.scene = scene;
    const layer = new PaintLayer(this.renderer, a, assets);
    layer.maxSteps = this.quality === 'low' ? 4 : 8;
    this.layer = layer;
    scene.setPainting(layer.material, assets.width / assets.height);
    // Work in progress comes back exactly as it was left.
    for (const [g, hex] of Object.entries(o.tints)) if (+g < a.groups.length) layer.paintNow(+g, hexToRgb(hex));
    this.finaleShown = layer.complete;
    layer.onSettled = (g) => sid === this.session && this.onSettled(g);
    const key = o.pigments.join();
    if (this.stash?.id === a.id && this.stash.pigments === key) scene.sim.restore(this.stash.amt);
    else this.layMixes(o.mixes);
    this.stash = null;
    this.coach = -1;
    this.region = Math.max(0, layer.settled.findIndex((s) => s === null));
    this.buildDots();
    this.updateHud();
    this.select(null);
    this.coach = -1;
    this.setCoach(o.tutorial ? 0 : -1);
    this.layout();
    if (o.idea && !o.tutorial) this.tip(o.idea, 5200);
    this.last = performance.now();
    if (this.visible && !this.raf) this.tick();
  }

  /** Mixes kept in jars by the earlier version of the game: dollops along the top of the palette. */
  private layMixes(mixes: number[][]): void {
    const s = this.scene!;
    mixes.slice(0, 5).forEach((units, i) => {
      const v = s.pigments.map((id) => (units[id] ?? 0) * 0.16);
      if (v.some((x) => x > 0)) s.sim.depositMix(v, 66 + i * 22, 98 - Math.abs(i - 2) * 3, 6);
    });
  }

  show(on: boolean): void {
    this.visible = on;
    this.root.classList.toggle('show', on);
    if (!on) {
      this.endDrag();
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    } else if (this.scene && !this.raf) {
      this.last = performance.now();
      this.tick();
    }
  }

  /** Put the table away: frees the painting's GPU memory and keeps the paint left on the palette. */
  close(): void {
    this.endDrag();
    this.session++;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    clearTimeout(this.tipTimer);
    this.finale?.close();
    this.finale = null;
    if (this.scene && this.art) {
      if (!this.scene.sim.empty) this.stash = { id: this.art.id, pigments: this.scene.pigments.join(), amt: this.scene.sim.snapshot() };
      this.layer?.dispose();
      this.scene.dispose();
      this.renderer?.renderLists.dispose();
    }
    this.scene = null;
    this.layer = null;
    this.assets = null;
  }

  private leave(): void {
    this.endDrag();
    this.deps.back();
  }

  private insets(): { top: number; right: number; bottom: number; left: number } {
    const { w, h: H } = viewport();
    const topR = this.top.getBoundingClientRect(), infoR = this.info.getBoundingClientRect(), barR = this.bar.getBoundingClientRect();
    const side = this.root.classList.contains('side');
    let bottom = side ? 8 : H - barR.top + 6;
    // Only the steps of the tutorial make room for themselves (the roomiest one so far, so the
    // table does not shift at every step); passing tips float over the table.
    if (this.coach >= 0) bottom = this.coachRoom = Math.max(bottom, this.coachRoom, H - this.coachEl.getBoundingClientRect().top + 6);
    else this.coachRoom = 0;
    return { top: Math.max(topR.bottom, infoR.bottom) + 6, bottom, left: 8, right: side ? w - barR.left + 6 : 8 };
  }

  layout(): void {
    if (!this.scene) return;
    const { w, h: H } = viewport();
    const portrait = w / H < 1.0;
    this.coachRoom = 0;
    this.root.classList.toggle('portrait', portrait);
    // Phones on their side: the tools stand on the right, the height goes to the table.
    this.root.classList.toggle('side', !portrait && H < 520);
    this.scene.resize(w, H, this.insets());
  }

  /** The room left by the HUD changed (coach line shown or gone). Never while a gesture is under way. */
  private reframe(): void {
    if (!this.scene || this.drag) return;
    const n = this.insets(), o = this.scene.insets;
    if (Math.abs(n.top - o.top) + Math.abs(n.bottom - o.bottom) + Math.abs(n.right - o.right) > 2) this.scene.setInsets(n);
  }

  // ------------------------------------------------------------ frame loop
  private tick = (): void => {
    if (!this.visible || !this.scene || !this.layer) {
      this.raf = 0;
      return;
    }
    this.raf = requestAnimationFrame(this.tick);
    const now = performance.now();
    const raw = now - this.last;
    const dt = Math.min(0.05, raw / 1000);
    this.last = now;
    const d = this.drag;
    // Squeezing follows real time (slow frames must not starve the flow).
    if (d?.kind === 'squeeze') this.squeeze(d, Math.min(0.25, (now - (this.squeezeAt || now)) / 1000));
    else if (d?.kind === 'carry' && d.hold !== undefined && now - d.hold > HOLD_MS) this.squeezeFromRest(d.index);
    this.squeezeAt = now;
    this.guide();
    if (this.layer.update(this.reducedMotion ? 1 : dt)) this.scene.invalidate();
    // The outline breathes for a moment, then rests: a still table draws nothing.
    if (now < this.hoverUntil) this.scene.invalidate();
    const wasDrawn = this.scene.drawn;
    this.scene.frame(dt);
    if (this.adaptive && wasDrawn && this.scene.drawn && raw < 1000) {
      this.slow = raw > 30 ? this.slow + 1 : Math.max(0, this.slow - 0.5);
      if (this.slow > 24) {
        this.slow = 0;
        if (!this.scene.scaleDown()) this.slow = -1e6;
      }
    }
  };

  // ------------------------------------------------------------ tools
  select(kind: ToolKind | null, index = 0): void {
    if (!this.scene) return;
    if (this.tool === kind && kind === 'tube' && index === this.tubeIndex) kind = null;
    this.tool = kind;
    this.tubeIndex = index;
    this.scene.setActive(kind, index);
    if (kind === 'tube' || kind === 'knife') this.scene.setFocus('mix');
    this.layer?.setHover(null);
    this.syncButtons();
    if (kind) this.deps.audio.lift();
    if (kind === 'tube') {
      this.deps.audio.softClick(0.5);
      if (this.coach < 0) this.tip(PIGMENTS[this.scene.pigments[index]].name, 1600);
    }
    if (kind !== 'tube' && this.tipTimer) this.clearTip();
    if (kind === 'knife') this.setCoachIf(1, 1);
    if (kind === 'brush') this.setCoachIf(1, 2);
    this.updateHud();
  }

  private brushButton(): void {
    if (this.tool === 'brush' && !this.fillMode) {
      this.brushSize = (this.brushSize + 1) % BRUSHES.length;
      this.syncButtons();
      return;
    }
    this.fillMode = false;
    this.select('brush');
  }

  private toggleFill(): void {
    this.fillMode = !this.fillMode;
    if (this.tool !== 'brush') this.select('brush');
    if (this.fillMode && this.brush) this.scene?.setFocus('paint');
    this.syncButtons();
  }

  private toggleFocus(): void {
    this.scene?.setFocus(this.scene.focus === 'mix' ? 'paint' : 'mix');
    this.syncButtons();
  }

  private clean(): void {
    const s = this.scene;
    if (!s || s.sim.empty) return;
    this.markPalette();
    s.sim.clear();
    s.invalidate();
    this.deps.audio.paint();
    this.deps.toast('Palette wiped. Undo brings the paint back.', undefined, 1800);
  }

  private syncButtons(): void {
    const on = (k: string, v: boolean) => {
      this.btn[k]?.classList.toggle('on', v);
      this.btn[k]?.setAttribute('aria-pressed', String(v));
    };
    on('knife', this.tool === 'knife');
    on('brush', this.tool === 'brush' && !this.fillMode);
    on('fill', this.tool === 'brush' && this.fillMode);
    const paint = this.scene?.focus === 'paint';
    this.btn.view.querySelector('.lbl')!.textContent = paint ? 'Palette' : 'Canvas';
    this.btn.view.querySelector('.icon')!.innerHTML = paint ? ICONS.palette : ICONS.fit;
    this.btn.brush.querySelector('.lbl')!.textContent = `Brush ${BRUSHES[this.brushSize].name}`;
    this.btn.undo.disabled = !this.steps.length;
  }

  // ------------------------------------------------------------ undo
  private markPalette(): void {
    this.steps.push({ on: 'palette', amt: this.scene!.sim.snapshot() });
    const n = this.steps.filter((s) => s.on === 'palette').length;
    if (n > MAX_PALETTE_STEPS) this.steps.splice(this.steps.findIndex((s) => s.on === 'palette'), 1);
    this.syncButtons();
  }

  private markCanvas(): void {
    const layer = this.layer!;
    layer.mark();
    this.steps.push({ on: 'canvas' });
    const n = this.steps.filter((s) => s.on === 'canvas').length;
    if (n > layer.maxSteps) this.steps.splice(this.steps.findIndex((s) => s.on === 'canvas'), 1);
    this.syncButtons();
  }

  undo(): void {
    const s = this.scene, layer = this.layer;
    if (!s || !layer || this.drag) return;
    const step = this.steps.pop();
    if (!step) return;
    if (step.on === 'palette') s.sim.restore(step.amt);
    else if (layer.undo()) {
      this.deps.changed(this.art!, layer.tints());
      this.finaleShown = layer.complete;
      this.buildDots();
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
      this.deps.audio.unlock();
      c.setPointerCapture(e.pointerId);
      this.down(e.clientX, e.clientY);
    });
    c.addEventListener('pointermove', (e) => {
      if (this.pointer >= 0 && e.pointerId !== this.pointer) return;
      const evs = e.getCoalescedEvents?.() ?? [];
      if (evs.length > 1 && this.drag) for (const ce of evs) this.move(ce.clientX, ce.clientY, e.pointerType);
      else this.move(e.clientX, e.clientY, e.pointerType);
    });
    const up = (e: PointerEvent) => {
      if (e.pointerId !== this.pointer) return;
      this.pointer = -1;
      this.endDrag();
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('lostpointercapture', up);
    c.addEventListener('pointerleave', () => {
      if (this.drag || !this.layer) return;
      this.layer.setHover(null);
      this.scene?.invalidate();
    });
  }

  private down(cx: number, cy: number): void {
    const s = this.scene;
    if (!s) return;
    const hit = s.pickTool(cx, cy);
    if (hit) {
      const again = hit.kind === 'tube' && this.tool === 'tube' && this.tubeIndex === (hit.index ?? 0);
      this.select(hit.kind, hit.index ?? 0);
      if (this.tool || again) this.drag = { kind: 'carry', tool: hit.kind, index: hit.index ?? 0, hold: hit.kind === 'tube' ? performance.now() : undefined };
      return;
    }
    this.begin(cx, cy);
  }

  private startLoop(kind: 'squeeze' | 'knife' | 'brush'): void {
    this.loop?.stop();
    this.loop = this.deps.audio.paintLoop(kind);
  }

  private begin(cx: number, cy: number): void {
    const s = this.scene!, layer = this.layer!;
    const pal = s.pickPalette(cx, cy);
    if (pal) {
      if (this.tool === 'tube') {
        this.markPalette();
        this.drag = { kind: 'squeeze', index: this.tubeIndex, x: pal.x, y: pal.y, hold: 0, laid: 0 };
        s.setHand('tube', pal.world, this.tubeIndex);
        this.deps.audio.plop(1);
        this.startLoop('squeeze');
      } else if (this.tool === 'knife') {
        this.markPalette();
        s.sim.bladeDown(pal.x, pal.y);
        s.setHand('knife', pal.world);
        this.drag = { kind: 'knife', x: pal.x, y: pal.y };
        this.startLoop('knife');
      } else if (this.tool === 'brush') {
        s.setHand('brush', pal.world);
        this.drag = { kind: 'dip', x: pal.x, y: pal.y };
        this.dip(pal.x, pal.y, true);
      } else if (s.focus === 'paint') {
        // Touching the palette from the painting view brings the mixing table back.
        s.setFocus('mix');
        this.syncButtons();
      } else if (!this.look(pal.x, pal.y)) this.say('Pick a tube, the knife or the brush first.');
      return;
    }
    const pt = s.pickPainting(cx, cy);
    if (!pt) {
      // Started on the table: the tool in hand starts working as soon as it reaches paint or canvas.
      if (this.tool) this.drag = { kind: 'carry', tool: this.tool, index: this.tubeIndex };
      return;
    }
    const g = layer.groupAt(pt.u, pt.v);
    if (g >= 0) this.setRegion(g);
    if (this.tool !== 'brush') {
      if (!this.brush) {
        this.outline(g);
        return;
      }
      this.select('brush');
    }
    if (!this.brush) {
      this.outline(g);
      this.say('Dip the brush in paint on the palette first.');
      return;
    }
    s.setHand('brush', pt.world);
    if (this.fillMode) {
      this.fillRegion(g, pt.u, pt.v);
      return;
    }
    const rect = s.paintingRect();
    const r = Math.min(0.09, Math.max(0.008, BRUSHES[this.brushSize].px / Math.max(1, rect.w)));
    this.markCanvas();
    layer.setHover(null);
    layer.beginStroke(pt.u, pt.v, this.brush.rgb, this.guided, r);
    this.drag = { kind: 'stroke', u: pt.u, v: pt.v, r, dist: 0 };
    this.startLoop('brush');
    this.setCoachIf(3, -1);
    s.invalidate();
  }

  private fillRegion(g: number, u: number, v: number): void {
    const layer = this.layer!;
    if (g < 0 || !this.brush) return;
    const id = layer.settled[g];
    if (id !== null && rgbToHex(layer.colorOf(id)) === rgbToHex(this.brush.rgb)) return;
    this.markCanvas();
    layer.setHover(null);
    layer.fill(g, this.brush.rgb, u, v, this.reducedMotion ? 0 : 0.7);
    this.setCoachIf(3, -1);
    this.scene!.invalidate();
  }

  private move(cx: number, cy: number, type: string): void {
    const s = this.scene, layer = this.layer;
    if (!s || !layer) return;
    const d = this.drag;
    // The tool in hand follows the pointer.
    if (this.tool && (d || type === 'mouse')) {
      const pal = s.pickPalette(cx, cy);
      const w = pal?.world ?? s.pickPainting(cx, cy)?.world ?? s.pickPalette(cx, cy, true)?.world;
      if (w) s.setHand(this.tool, w, this.tubeIndex);
    }
    if (!d) {
      if (type !== 'mouse') return;
      const pt = s.pickPainting(cx, cy);
      this.outline(pt && (this.guided || this.fillMode || this.tool !== 'brush') ? layer.groupAt(pt.u, pt.v) : -1);
      return;
    }
    if (d.kind === 'carry') {
      if (s.pickPalette(cx, cy) || (d.tool === 'brush' && this.brush && s.pickPainting(cx, cy))) {
        this.drag = null;
        this.begin(cx, cy);
      }
    } else if (d.kind === 'squeeze') {
      const p = s.pickPalette(cx, cy);
      if (p) {
        d.x = p.x;
        d.y = p.y;
      }
    } else if (d.kind === 'knife') {
      const p = s.pickPalette(cx, cy, true);
      if (!p) return;
      const moved = s.sim.bladeMove(p.x, p.y);
      d.x = p.x;
      d.y = p.y;
      this.loop?.set(Math.min(1, moved / 3 + 0.15) * Math.min(1, s.sim.carried * 6 + 0.25), moved / 4);
      // The colour under the knife, compared live with the original while mixing.
      const now = performance.now();
      if (now - this.sampleAt > 90) {
        this.sampleAt = now;
        this.look(p.x, p.y);
      }
    } else if (d.kind === 'dip') {
      const p = s.pickPalette(cx, cy);
      if (p && Math.hypot(p.x - d.x, p.y - d.y) > 4) {
        d.x = p.x;
        d.y = p.y;
        this.dip(p.x, p.y, false);
      }
    } else {
      const pt = s.pickPainting(cx, cy);
      if (!pt) return;
      const len = Math.hypot(pt.u - d.u, pt.v - d.v);
      d.dist += len;
      d.u = pt.u;
      d.v = pt.v;
      this.charge = Math.max(0.3, this.charge - len * 0.2);
      layer.strokeTo(pt.u, pt.v, d.r, this.charge);
      this.loop?.set(Math.min(1, len * 60 + 0.1), len * 40);
      s.invalidate();
    }
  }

  private endDrag(): void {
    const d = this.drag;
    this.drag = null;
    this.pointer = -1;
    this.loop?.stop();
    this.loop = null;
    const s = this.scene;
    if (!d || !s) return;
    if (d.kind === 'squeeze') {
      s.setSqueeze(d.index, 0, null);
      this.look(d.x, d.y);
      if (d.laid > 0.05) {
        this.spot = { x: d.x, y: d.y };
        this.setCoachIf(0, 1);
        this.coachText();
      }
    } else if (d.kind === 'knife') {
      s.sim.bladeUp();
      this.look(d.x, d.y);
      this.spot = { x: d.x, y: d.y };
      this.setCoachIf(1, 2);
    } else if (d.kind === 'stroke') {
      this.layer?.endStroke();
      this.deps.audio.softClick(0.25);
      this.charge = Math.max(0.6, this.charge);
      this.updateHud();
    } else if (d.kind === 'dip' && this.brush && s.focus === 'mix') {
      // Brush loaded: bring the canvas forward (the palette stays in reach).
      s.setFocus('paint');
      this.syncButtons();
    }
    s.invalidate();
    this.reframe();
  }

  /** The tube is held where it lies: it goes to a free spot of the palette and squeezes there. */
  private squeezeFromRest(index: number): void {
    const s = this.scene!;
    if (this.tool !== 'tube') this.select('tube', index);
    const at = this.freeSpot(index);
    this.markPalette();
    this.drag = { kind: 'squeeze', index, x: at.x, y: at.y, hold: 0, laid: 0 };
    s.setHand('tube', s.gridToWorld(at.x, at.y), index);
    this.deps.audio.plop(1);
    this.startLoop('squeeze');
  }

  /** Where that colour already lies alone, else the emptiest place, near the middle first. */
  private freeSpot(index: number): { x: number; y: number } {
    const sim = this.scene!.sim;
    let best = SPOTS[0], bs = Infinity;
    for (const [i, p] of SPOTS.entries()) {
      const v = sim.sample(p.x, p.y, 6);
      let all = 0;
      if (v) for (const x of v) all += x;
      const score = v && all > 0 && v[index] / all > 0.95 ? -1 : all * 10 + i * 0.01;
      if (score < bs) {
        bs = score;
        best = p;
      }
    }
    return best;
  }

  /** Hold on the palette: the tube pinches and paint flows, faster the longer you hold. */
  private squeeze(d: Extract<Drag, { kind: 'squeeze' }>, dt: number): void {
    const s = this.scene!;
    const id = s.pigments[d.index];
    const ramp = Math.min(1, (d.hold + dt) / 1.3);
    const rate = 0.8 + 2.0 * ramp * ramp;
    // The rope of paint coils on itself as it lands: a dollop with real ridges, wider as it gets fuller.
    const n = Math.max(1, Math.ceil(dt / 0.02));
    for (let k = 0; k < n; k++) {
      d.hold += dt / n;
      const units = (rate * dt) / n;
      const rad = Math.min(5.2, d.laid * 2.6);
      const x = d.x + Math.cos(d.hold * 11) * rad, y = d.y + Math.sin(d.hold * 11) * rad * 0.9;
      s.sim.deposit(d.index, x, y, units, 3.1);
      d.laid += units;
    }
    s.setSqueeze(d.index, Math.min(1, 0.35 + d.hold * 1.4), mixPigments(PIGMENTS.map((_p, i) => (i === id ? 1 : 0))).rgb);
    s.setHand('tube', s.gridToWorld(d.x, d.y), d.index);
    this.loop?.set(0.35 + 0.65 * ramp, ramp);
  }

  private swatch(v: ArrayLike<number>, where: string): Swatch {
    const mix = this.scene!.sim.km.full(v);
    return { mix, where, rgb: mixPigments(mix).rgb.map((c) => Math.min(1, Math.max(0, c))) as RGB };
  }

  /** Show the paint at a point of the palette as "your colour". */
  private look(x: number, y: number): boolean {
    const got = this.scene?.sim.sample(x, y, 4);
    if (!got) return false;
    this.mix = this.swatch(got, 'On the palette');
    this.updateHud();
    return true;
  }

  /** Touch the palette with the brush: it lifts the paint that is there. */
  private dip(x: number, y: number, first: boolean): void {
    const s = this.scene!;
    const got = s.sim.pickup(x, y, 3.2, 0.1);
    if (!got) {
      if (first) this.say('No paint here yet: squeeze a tube onto the palette.');
      return;
    }
    let sum = 0;
    for (const v of got) sum += v;
    const comp = got.map((v) => v / sum);
    // Dragging on picks up more; the brush keeps part of what it already held.
    if (this.brush && !first) s.pigments.forEach((id, p) => (comp[p] = this.brush!.mix[id] * 0.35 + comp[p] * 0.65));
    this.brush = this.swatch(comp, 'On the brush');
    this.charge = 1;
    s.setBrushColor(this.brush.rgb);
    this.deps.audio.dip();
    this.setCoachIf(1, 3);
    this.setCoachIf(2, 3);
    this.updateHud();
  }

  private onKey(e: KeyboardEvent): void {
    if (!this.visible || !this.scene || Modal.openCount > 0 || e.ctrlKey && e.key !== 'z' || e.metaKey && e.key !== 'z' || e.altKey) return;
    if (e.target instanceof HTMLInputElement) return;
    const n = e.key === '0' ? 10 : parseInt(e.key, 10), k = e.key.toLowerCase();
    if (n >= 1 && n <= this.scene.pigments.length) this.select('tube', n - 1);
    else if (k === 'k') this.select('knife');
    else if (k === 'b') this.brushButton();
    else if (k === 'f') this.toggleFill();
    else if (k === 'v') this.toggleFocus();
    else if (k === 'z') this.undo();
    else if (k === 'h') this.hint();
    else if (e.key === 'Escape') this.leave();
    else return;
    e.preventDefault();
  }

  // ------------------------------------------------------------ painting state
  private onSettled(g: number): void {
    const layer = this.layer!, a = this.art!;
    this.deps.audio.paint();
    this.deps.changed(a, layer.tints());
    this.setRegion(g);
    this.buildDots();
    this.dots.children[g]?.classList.add('pop');
    this.updateHud();
    if (layer.complete && !this.finaleShown) {
      this.finaleShown = true;
      const sid = this.session;
      setTimeout(() => sid === this.session && this.visible && this.showFinale(), this.reducedMotion ? 200 : 1000);
    }
  }

  private outline(g: number): void {
    const layer = this.layer!;
    if (g === (layer.material.uniforms.uHoverOn.value ? layer.material.uniforms.uHover.value : -1)) return;
    layer.setHover(g >= 0 ? g : null);
    this.hoverUntil = this.reducedMotion ? 0 : performance.now() + 1600;
    if (g >= 0) this.setRegion(g);
    this.scene?.invalidate();
  }

  private setRegion(g: number): void {
    if (g === this.region) return;
    this.region = g;
    this.updateHud();
    this.dots.querySelectorAll('button').forEach((b, i) => b.classList.toggle('cur', i === g));
  }

  private buildDots(): void {
    const layer = this.layer, a = this.art;
    if (!layer || !a) return;
    this.dots.replaceChildren(...a.groups.map((_g, i) => {
      const id = layer.settled[i];
      return h('button', {
        class: `ps-dot${id !== null ? ' done' : ''}${i === this.region ? ' cur' : ''}`,
        style: id !== null ? `--c:${rgbToHex(layer.colorOf(id))}` : '',
        'aria-label': `Region ${i + 1} of ${a.groups.length}${id !== null ? ', painted' : ''}`,
        title: `Region ${i + 1}`,
        onClick: () => {
          // With Fill on and paint on the brush, the dot paints its region (also for tiny regions and keyboards).
          if (this.tool === 'brush' && this.fillMode && this.brush) {
            const p = layer.interiorPoint(i);
            this.setRegion(i);
            this.fillRegion(i, p.u, p.v);
            return;
          }
          this.setRegion(i);
          this.outline(i);
        },
      });
    }));
  }

  private updateHud(): void {
    const layer = this.layer, a = this.art;
    if (!layer || !a) return;
    const pct = layer.complete ? 100 : Math.min(99, Math.floor(layer.progress() * 100));
    (this.progEl.firstElementChild as HTMLElement).style.width = `${pct}%`;
    this.progTxt.textContent = `${pct}%`;
    this.progEl.setAttribute('aria-label', `${pct}% painted`);
    this.top.classList.toggle('done', layer.complete);
    const g = this.region;
    const orig = g >= 0 ? a.groups[g].original : null;
    this.origSw.style.background = orig ?? '';
    this.origName.textContent = orig ? nameColor(rgbToLab(hexToRgb(orig))) : '—';
    const you = this.tool === 'brush' ? this.brush : this.mix ?? this.brush;
    this.yourSw.style.background = you ? rgbToHex(you.rgb) : '';
    this.yourName.textContent = you ? nameColor(rgbToLab(you.rgb)) : this.tool === 'brush' ? 'Clean brush' : 'No paint yet';
    this.yourSw.title = you?.where ?? '';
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
    const s = this.scene, a = this.art;
    if (!s || !a || this.region < 0) return;
    const you = this.tool === 'brush' ? this.brush : this.mix ?? this.brush;
    const t = paletteHint(you?.mix ?? null, recipeUnits(a.groups[this.region].recipe), rgbToLab(hexToRgb(a.groups[this.region].original)), s.pigments);
    this.tip(t.text, 6000);
    if (t.pigment !== undefined) s.nudge(s.pigments.indexOf(t.pigment));
  }

  // ------------------------------------------------------------ coach
  /** What to do now, in as few words as possible: the hand shows the rest. */
  private coachLine(): string {
    if (this.coach === 0) return this.tool === 'tube' ? 'Now press and hold on the palette' : 'Press and hold a paint tube';
    if (this.coach === 1) {
      if (this.colours() < 2) return this.freshTube() ? 'Now press and hold on the palette' : 'Now hold another colour';
      return this.tool === 'knife' ? 'Drag through the paint to mix it' : 'Take the palette knife';
    }
    if (this.coach === 2) return this.tool === 'brush' ? 'Dip the brush in your colour' : 'Take the brush';
    if (this.coach === 3) return this.fillMode ? 'Tap a part of the picture' : 'Paint the picture, in any colour you like';
    return '';
  }

  /** A tube is in hand whose colour is not on the palette yet. */
  private freshTube(): boolean {
    return this.tool === 'tube' && (this.scene?.sim.totals()[this.tubeIndex] ?? 1) < 0.05;
  }

  /** How many pigments lie on the palette. */
  private colours(): number {
    return this.scene?.sim.totals().filter((x) => x > 0.05).length ?? 0;
  }

  private coachText(): void {
    if (this.tipTimer || this.coach < 0) return;
    const t = this.coachLine();
    if (t !== this.coachMsg.textContent) this.coachMsg.textContent = t;
  }

  private setCoach(i: number): void {
    const was = this.coach;
    this.coach = i;
    clearTimeout(this.tipTimer);
    this.tipTimer = 0;
    const text = this.coachLine();
    if (text) this.coachMsg.textContent = text;
    this.coachEl.classList.toggle('show', !!text);
    this.skipBtn.style.display = i >= 0 ? '' : 'none';
    if (i < 0) {
      this.hand.classList.remove('show');
      if (was >= 0) this.deps.guided();
    }
    this.reframe();
  }

  /**
   * The guide's hand: presses the tube, drags the knife, dips the brush, strokes the canvas.
   * It steps aside while the player is doing something.
   */
  private guide(): void {
    const s = this.scene, layer = this.layer;
    if (this.coach < 0 || !s || !layer) return;
    let at: { x: number; y: number } | null = null, pose = '';
    if (!this.drag && !s.transitioning && Modal.openCount === 0) {
      if (this.coach === 0 || (this.coach === 1 && this.colours() < 2)) {
        // The two main pigments of the region: the first mix already comes out close to the original.
        const want = Object.entries(this.art!.groups[Math.max(0, this.region)].recipe).sort((a, b) => b[1] - a[1]).map(([id]) => s.pigments.indexOf(+id)).filter((i) => i >= 0);
        const have = s.sim.totals();
        const next = want.find((i) => have[i] < 0.05) ?? have.findIndex((x) => x < 0.05);
        at = s.toolScreen('tube', Math.max(0, next));
        if (this.freshTube()) {
          const f = this.freeSpot(this.tubeIndex);
          at = s.gridToScreen(f.x, f.y);
        }
        pose = 'press';
      } else if (this.coach === 1 && this.tool !== 'knife') [at, pose] = [s.toolScreen('knife'), 'tap'];
      else if (this.coach === 2 && this.tool !== 'brush') [at, pose] = [s.toolScreen('brush'), 'tap'];
      else if (this.coach === 1) [at, pose] = [s.gridToScreen(this.spot.x, this.spot.y), 'stir'];
      else if (this.coach === 2) [at, pose] = [s.gridToScreen(this.spot.x, this.spot.y), 'tap'];
      else {
        const p = layer.interiorPoint(Math.max(0, this.region));
        [at, pose] = [s.toScreen(s.paintingToWorld(p.u, p.v)), this.fillMode ? 'tap' : 'stroke'];
      }
    }
    this.coachText();
    this.hand.classList.toggle('show', !!at);
    if (!at) return;
    if (pose !== this.handPose) {
      this.handPose = pose;
      this.hand.dataset.pose = pose;
    }
    const t = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)`;
    if (this.hand.style.transform !== t) this.hand.style.transform = t;
  }

  /** Move the coach on when the step it asks for has been done. */
  private setCoachIf(at: number, to: number): void {
    if (this.coach === at && to !== at) this.setCoach(to);
  }

  /** A line in the coach's place for a moment. It floats over the table edge: nothing moves. */
  private tip(text: string, ms: number): void {
    clearTimeout(this.tipTimer);
    this.coachMsg.textContent = text;
    this.coachEl.classList.add('show');
    this.tipTimer = window.setTimeout(() => this.clearTip(), ms);
  }

  private clearTip(): void {
    clearTimeout(this.tipTimer);
    this.tipTimer = 0;
    const text = this.coachLine();
    if (text) this.coachMsg.textContent = text;
    else this.coachEl.classList.remove('show');
  }

  private lastSaid = 0;
  private say(text: string): void {
    if (performance.now() - this.lastSaid < 1500) return;
    this.lastSaid = performance.now();
    this.deps.toast(text, undefined, 2200);
  }

  // ------------------------------------------------------------ finale
  private showFinale(): void {
    const layer = this.layer, a = this.art, assets = this.assets;
    if (!layer || !a || !assets || this.finale || !layer.complete) return;
    this.endDrag();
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
    const fig = (c: HTMLCanvasElement, cap: string) => h('figure', { class: 'pf-fig' }, c, h('figcaption', {}, cap));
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
      h('div', { class: 'pf-pair' }, fig(orig, 'Original'), fig(yours, name ?? 'Your version')),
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
      // The canvas exactly as painted, loose strokes included.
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
    const tubes = s.pigments.map((_id, i) => s.toolScreen('tube', i));
    return {
      ready: true,
      art: this.art?.id,
      tool: this.tool,
      focus: s.focus,
      moving: s.transitioning,
      fill: this.fillMode,
      guided: this.guided,
      coach: this.coach,
      guide: this.hand.classList.contains('show') ? this.handPose : '',
      undo: this.steps.length,
      tints: layer.tints(),
      pigments: s.pigments,
      dpr: s.renderer.getPixelRatio(),
      insets: s.insets,
      brush: this.brush ? rgbToHex(this.brush.rgb) : null,
      totals: s.sim.totals(),
      completion: layer.completion(),
      progress: layer.progress(),
      complete: layer.complete,
      settled: layer.settled.map((id) => (id === null ? null : rgbToHex(layer.colorOf(id)))),
      coverage: this.art!.groups.map((_g, i) => layer.coverage(i).painted),
      finale: !!this.finale,
      tubes,
      knife: s.toolScreen('knife'),
      knifeNow: s.toScreen(s.knife.group.position),
      brushAt: s.toolScreen('brush'),
      painting: s.paintingRect(),
      palette: { c: s.gridToScreen(96, 64), l: s.gridToScreen(40, 64), r: s.gridToScreen(152, 64), t: s.gridToScreen(96, 30), b: s.gridToScreen(96, 100) },
      region: this.region,
      fidelity: this.fidelity().total,
      calls: s.renderer.info.render.calls,
      triangles: s.renderer.info.render.triangles,
    };
  }

  /** Screen point of a pixel of the painting (image uv). */
  paintingPoint(u: number, v: number): { x: number; y: number } | null {
    return this.scene ? this.scene.toScreen(this.scene.paintingToWorld(u, v)) : null;
  }

  /** A point well inside region g (image uv), for tests. */
  regionPoint(g: number): { u: number; v: number } | null {
    return this.layer ? this.layer.interiorPoint(g) : null;
  }
}
