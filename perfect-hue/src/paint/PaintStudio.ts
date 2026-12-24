import type { ArtworkDef } from '../art/ArtworkTypes';
import { loadArtwork, pinArtwork, type ArtworkAssets } from '../art/ArtworkAssets';
import { mixPigments } from '../colors/PigmentMixer';
import { PIGMENTS } from '../colors/Pigments';
import { hexToRgb, rgbToHex, rgbToLab, type RGB } from '../colors/ColorMath';
import { accuracy, formatAccuracy } from '../colors/ColorAccuracy';
import type { AudioManager } from '../services/AudioManager';
import { h, svg, ICONS } from '../ui/dom';
import { Modal } from '../ui/Modal';
import { viewport } from '../ui/viewport';
import { PaintLayer } from './PaintLayer';
import { StudioScene, type ToolKind } from './StudioScene';

const KNIFE_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 20.5c3.5-.6 8.4-3.6 11.2-6.4l1.6-1.6-2.8-2.8-1.6 1.6C9.1 14.1 4.1 17 3.5 20.5z" fill="currentColor" fill-opacity="0.18"/><path d="M3.5 20.5c3.5-.6 8.4-3.6 11.2-6.4l1.6-1.6-2.8-2.8-1.6 1.6C9.1 14.1 4.1 17 3.5 20.5z"/><path d="m15.2 10.9 2.3-2.3"/><path d="m17.2 8.9 3.3-3.3"/></svg>`;
const FILL_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m5 11 7-7 7 7-7 7z" fill="currentColor" fill-opacity="0.18"/><path d="m5 11 7-7 7 7-7 7z"/><path d="M5 11h14"/><path d="M20 15.5s1.6 2 1.6 3.1a1.6 1.6 0 0 1-3.2 0c0-1.1 1.6-3.1 1.6-3.1z" fill="currentColor"/></svg>`;
const GUIDE_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6.5c3-2 6-2 8 0s5 2 8 0v11c-3 2-6 2-8 0s-5-2-8 0z" stroke-dasharray="2.5 2.5"/><path d="M8 13.5c2-2 5-2 8-1"/></svg>`;
const STORE_KEY = 'perfect-hue.paint-slice';

export interface PaintStudioDeps {
  audio: AudioManager;
  toast(text: string, color?: string, ms?: number): void;
  back(): void;
  /** Finished work goes to the museum (and counts as completed, whatever its fidelity). */
  saveToMuseum(a: ArtworkDef, tints: Record<string, string>, similarity: Record<string, number>): void;
  next(a: ArtworkDef): void;
}

type Drag =
  | { kind: 'carry'; tool: ToolKind; index: number }
  | { kind: 'squeeze'; index: number; x: number; y: number; hold: number; laid: number }
  | { kind: 'knife'; x: number; y: number }
  | { kind: 'dip'; x: number; y: number }
  | { kind: 'stroke'; u: number; v: number; r: number; dist: number };

/**
 * The new studio: squeeze paint onto a wooden palette, mix it with a palette
 * knife, load a brush and paint the canvas. Any colour is welcome: similarity to
 * the original is shown for information only, and a work is complete when every
 * region has paint, whatever its colours.
 */
export class PaintStudio {
  readonly root: HTMLDivElement;
  private deps: PaintStudioDeps;
  private scene: StudioScene | null = null;
  private layer: PaintLayer | null = null;
  art: ArtworkDef | null = null;
  private assets: ArtworkAssets | null = null;
  private tool: ToolKind | null = null;
  private tubeIndex = 0;
  private fillMode = false;
  private guided = true;
  private showSimilarity = localStorage.getItem('perfect-hue.show-similarity') !== '0';
  /** Composition the brush carries (fractions per level pigment), or null when clean. */
  private brushLoad: Float64Array | null = null;
  private brushRgb: RGB | null = null;
  private charge = 0;
  private region = -1;
  private drag: Drag | null = null;
  private loop: { set(l: number, s?: number): void; stop(): void } | null = null;
  private raf = 0;
  private last = 0;
  private squeezeAt = 0;
  private visible = false;
  private finaleShown = false;
  private finale: Modal | null = null;
  private coach = 0;
  private session = 0;
  // DOM
  private titleEl = h('div', { class: 'ps-title' });
  private progEl = h('div', { class: 'ps-prog' }, h('i'));
  private progTxt = h('span', { class: 'ps-prog-txt' });
  private origSw = h('span', { class: 'ps-sw' });
  private yourSw = h('span', { class: 'ps-sw' });
  private origName = h('small', {});
  private yourName = h('small', {});
  private simEl = h('b', { class: 'ps-sim-val' });
  private simBox: HTMLDivElement;
  private dots = h('div', { class: 'ps-dots', role: 'group', 'aria-label': 'Regions of the painting' });
  private coachEl = h('div', { class: 'ps-coach', 'aria-live': 'polite' });
  private top: HTMLDivElement;
  private info: HTMLDivElement;
  private bar: HTMLDivElement;
  private btn: Record<string, HTMLButtonElement> = {};

  constructor(parent: HTMLElement, deps: PaintStudioDeps) {
    this.deps = deps;
    const sq = (key: string, icon: string, label: string, fn: () => void, title = label) => {
      const b = h('button', { class: 'kit-sq ps-tool', 'aria-label': title, title, onClick: fn }, svg(icon), h('span', { class: 'lbl' }, label));
      this.btn[key] = b;
      return b;
    };
    this.top = h('div', { class: 'ps-top' },
      h('button', { class: 'icon-btn', 'aria-label': 'Back', title: 'Back', onClick: () => this.leave() }, svg(ICONS.back)),
      h('div', { class: 'ps-head panel' }, this.titleEl, h('div', { class: 'ps-progrow' }, this.progEl, this.progTxt)));
    this.simBox = h('div', { class: 'ps-sim' }, h('span', {}, 'Similarity'), this.simEl);
    this.info = h('div', { class: 'ps-info panel' },
      h('div', { class: 'ps-cmp' },
        h('div', { class: 'ps-swbox' }, h('span', { class: 'ps-cap' }, 'Original colour'), this.origSw, this.origName),
        h('div', { class: 'ps-swbox' }, h('span', { class: 'ps-cap' }, 'Your colour'), this.yourSw, this.yourName),
        this.simBox,
        h('button', { class: 'ps-eye', 'aria-label': 'Show or hide similarity', title: 'Show or hide similarity', onClick: () => this.toggleSimilarity() }, svg(ICONS.eye))),
      this.dots);
    const compare = sq('compare', ICONS.eye, 'Original', () => undefined, 'Hold to see the original painting');
    compare.addEventListener('pointerdown', () => this.layer?.setOriginal(1));
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) compare.addEventListener(ev, () => this.layer?.setOriginal(0));
    this.bar = h('div', { class: 'ps-bar' },
      sq('knife', KNIFE_ICON, 'Knife', () => this.select('knife'), 'Palette knife: drag on the palette to mix'),
      sq('brush', ICONS.brush, 'Brush', () => this.select('brush'), 'Brush: dip it in paint, then paint the canvas'),
      sq('fill', FILL_ICON, 'Fill', () => this.toggleFill(), 'Fill: one tap paints a whole region'),
      sq('guide', GUIDE_ICON, 'Guided', () => this.toggleGuided(), 'Guided strokes stay inside the region you start in'),
      sq('clean', ICONS.trash, 'Clean', () => this.clean(), 'Wipe the palette clean'),
      compare,
      sq('view', ICONS.fit, 'View', () => this.toggleFocus(), 'Switch between palette and canvas view'));
    this.root = h('div', { class: 'screen paint-screen' }, this.top, this.info, this.coachEl, this.bar);
    parent.append(this.root);
    this.syncButtons();
    window.addEventListener('keydown', (e) => this.onKey(e));
  }

  // ------------------------------------------------------------ lifecycle
  /** Graphics quality from the settings, applied when a painting opens. */
  quality: 'low' | 'medium' | 'high' = 'high';

  async open(a: ArtworkDef, pigments: readonly number[]): Promise<void> {
    const sid = ++this.session;
    this.close3d();
    this.art = a;
    this.finaleShown = false;
    this.brushLoad = null;
    this.brushRgb = null;
    this.region = -1;
    this.tool = null;
    this.fillMode = false;
    this.titleEl.textContent = '';
    this.titleEl.append(h('b', {}, a.title), h('span', {}, ` · ${a.artist}`));
    pinArtwork(a.id);
    const assets = await loadArtwork(a);
    if (sid !== this.session) return;
    this.assets = assets;
    const scene = new StudioScene(pigments, this.quality);
    this.scene = scene;
    this.root.prepend(scene.canvas);
    this.layer = new PaintLayer(scene.renderer, a, assets);
    scene.setPainting(this.layer.material, assets.width / assets.height);
    // Work in progress comes back exactly as it was left.
    const saved = this.loadProgress()[a.id] ?? {};
    for (const [g, hex] of Object.entries(saved)) if (+g < a.groups.length && /^#[0-9a-f]{6}$/i.test(hex)) this.layer.paintNow(+g, hexToRgb(hex));
    this.finaleShown = this.layer.complete;
    this.layer.onSettled = (g) => this.onSettled(g);
    this.bindPointer(scene.canvas);
    this.buildDots();
    this.coach = Object.keys(saved).length ? 4 : 0;
    this.layout();
    this.select(null);
    this.syncButtons();
    this.updateHud();
    this.setCoach(this.coach);
    this.last = performance.now();
    this.tick();
  }

  show(on: boolean): void {
    this.visible = on;
    this.root.classList.toggle('show', on);
    if (!on) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
      this.loop?.stop();
      this.loop = null;
    } else if (this.scene && !this.raf) {
      this.last = performance.now();
      this.tick();
    }
  }

  private close3d(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.finale?.close();
    this.finale = null;
    if (this.scene) {
      this.layer?.dispose();
      this.scene.canvas.remove();
      this.scene.renderer.forceContextLoss();
      this.scene.dispose();
    }
    this.scene = null;
    this.layer = null;
  }

  private leave(): void {
    this.endDrag();
    this.close3d();
    this.deps.back();
  }

  layout(): void {
    if (!this.scene) return;
    const { w, h: H } = viewport();
    const portrait = w / H < 1.0;
    this.root.classList.toggle('portrait', portrait);
    const topR = this.top.getBoundingClientRect();
    const infoR = this.info.getBoundingClientRect();
    const barR = this.bar.getBoundingClientRect();
    const top = portrait ? Math.max(topR.bottom, infoR.bottom) + 4 : Math.max(topR.bottom, infoR.bottom) + 4;
    this.scene.resize(w, H, { top, bottom: H - barR.top + 4, left: 8, right: 8 });
  }

  // ------------------------------------------------------------ frame loop
  private tick = (): void => {
    if (!this.visible || !this.scene || !this.layer) {
      this.raf = 0;
      return;
    }
    this.raf = requestAnimationFrame(this.tick);
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const d = this.drag;
    // Squeezing follows real time (slow frames must not starve the flow).
    if (d?.kind === 'squeeze') this.squeeze(d, Math.min(0.25, (now - (this.squeezeAt || now)) / 1000));
    this.squeezeAt = now;
    if (this.layer.update(dt)) this.scene.invalidate();
    if (this.layer.material.uniforms.uHoverOn.value) this.scene.invalidate();
    this.scene.frame(dt);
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
      const p = PIGMENTS[this.scene.pigments[index]];
      this.yourName.textContent = '';
      this.setCoachIf(0, 0);
      this.deps.audio.softClick(0.5);
      this.announce(`${p.name} in hand. Press and hold on the palette to squeeze.`);
    }
    if (kind === 'knife') this.setCoachIf(1, 1);
    if (kind === 'brush') this.setCoachIf(2, 2);
  }

  private toggleFill(): void {
    this.fillMode = !this.fillMode;
    if (this.tool !== 'brush') this.select('brush');
    this.syncButtons();
  }

  private toggleGuided(): void {
    this.guided = !this.guided;
    this.syncButtons();
    this.deps.toast(this.guided ? 'Guided strokes: paint stays inside the region you start in' : 'Free strokes: paint goes wherever the brush goes', undefined, 2000);
  }

  private toggleFocus(): void {
    this.scene?.setFocus(this.scene.focus === 'mix' ? 'paint' : 'mix');
    this.syncButtons();
  }

  private toggleSimilarity(): void {
    this.showSimilarity = !this.showSimilarity;
    localStorage.setItem('perfect-hue.show-similarity', this.showSimilarity ? '1' : '0');
    this.updateHud();
  }

  private clean(): void {
    if (!this.scene) return;
    this.scene.sim.clear();
    this.scene.invalidate();
    this.deps.audio.paintLoop('knife').stop();
    this.deps.audio.softClick(0.6);
  }

  private syncButtons(): void {
    const on = (k: string, v: boolean) => {
      this.btn[k]?.classList.toggle('on', v);
      this.btn[k]?.setAttribute('aria-pressed', String(v));
    };
    on('knife', this.tool === 'knife');
    on('brush', this.tool === 'brush' && !this.fillMode);
    on('fill', this.tool === 'brush' && this.fillMode);
    on('guide', this.guided);
    on('view', this.scene?.focus === 'paint');
  }

  // ------------------------------------------------------------ input
  private bindPointer(c: HTMLCanvasElement): void {
    c.style.touchAction = 'none';
    c.addEventListener('pointerdown', (e) => {
      this.deps.audio.unlock();
      c.setPointerCapture(e.pointerId);
      this.down(e.clientX, e.clientY);
    });
    c.addEventListener('pointermove', (e) => {
      const evs = (e as PointerEvent).getCoalescedEvents?.() ?? [];
      if (evs.length > 1 && this.drag) for (const ce of evs) this.move(ce.clientX, ce.clientY);
      else this.move(e.clientX, e.clientY);
    });
    const up = () => this.endDrag();
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('lostpointercapture', up);
  }

  private down(cx: number, cy: number): void {
    const s = this.scene;
    if (!s || this.layer?.animating === undefined) return;
    const hit = s.pickTool(cx, cy);
    if (hit) {
      this.select(hit.kind, hit.index ?? 0);
      if (this.tool) this.drag = { kind: 'carry', tool: hit.kind, index: hit.index ?? 0 };
      return;
    }
    this.begin(cx, cy);
  }

  private begin(cx: number, cy: number): void {
    const s = this.scene!, layer = this.layer!;
    const pal = s.pickPalette(cx, cy);
    const pt = pal ? null : s.pickPainting(cx, cy);
    if (pal) {
      if (this.tool === 'tube') {
        this.drag = { kind: 'squeeze', index: this.tubeIndex, x: pal.x, y: pal.y, hold: 0, laid: 0 };
        s.setHand('tube', pal.world, this.tubeIndex);
        this.deps.audio.plop(1);
        this.loop?.stop();
        this.loop = this.deps.audio.paintLoop('squeeze');
      } else if (this.tool === 'knife') {
        s.sim.bladeDown(pal.x, pal.y);
        s.setHand('knife', pal.world);
        this.drag = { kind: 'knife', x: pal.x, y: pal.y };
        this.loop?.stop();
        this.loop = this.deps.audio.paintLoop('knife');
      } else if (this.tool === 'brush') {
        s.setHand('brush', pal.world);
        this.drag = { kind: 'dip', x: pal.x, y: pal.y };
        this.dip(pal.x, pal.y, true);
      } else if (s.focus === 'paint') {
        // Touching the palette from the painting view brings the mixing table back.
        s.setFocus('mix');
        this.syncButtons();
      } else {
        this.announce('Pick a tube, the knife or the brush first.');
      }
      return;
    }
    if (!pt) {
      // Started on the table: the tool in hand starts working as soon as it reaches paint or canvas.
      if (this.tool) this.drag = { kind: 'carry', tool: this.tool, index: this.tubeIndex };
      return;
    }
    {
      const g = layer.groupAt(pt.u, pt.v);
      if (g >= 0) this.setRegion(g);
      if (this.tool !== 'brush') {
        if (this.brushLoad) this.select('brush');
        else {
          this.setCoach(Math.max(this.coach, 2));
          this.announce('Take the brush and dip it in your mix to paint here.', true);
          return;
        }
      }
      if (!this.brushLoad || !this.brushRgb) {
        this.announce('Dip the brush in paint on the palette first.', true);
        return;
      }
      s.setHand('brush', pt.world);
      if (this.fillMode) {
        layer.fill(g, this.brushRgb, pt.u, pt.v);
        this.deps.audio.paint();
        this.charge = Math.max(0.4, this.charge - 0.2);
        this.setCoachIf(3, 4);
        s.invalidate();
        return;
      }
      const rect = s.paintingRect();
      const r = Math.min(0.04, Math.max(0.012, 15 / Math.max(1, rect.w)));
      layer.beginStroke(pt.u, pt.v, this.brushRgb, this.guided, r);
      this.drag = { kind: 'stroke', u: pt.u, v: pt.v, r, dist: 0 };
      this.loop?.stop();
      this.loop = this.deps.audio.paintLoop('brush');
      this.setCoachIf(3, 4);
      s.invalidate();
    }
  }

  private move(cx: number, cy: number): void {
    const s = this.scene, layer = this.layer;
    if (!s || !layer) return;
    const d = this.drag;
    // The tool in hand follows the pointer.
    if (this.tool) {
      const onPal = s.pickPalette(cx, cy, true);
      const onArt = s.pickPainting(cx, cy);
      const w = onArt && (!onPal || !s.pickPalette(cx, cy)) ? onArt.world : onPal?.world;
      if (w && (d || matchMedia('(hover: hover)').matches)) s.setHand(this.tool, w, this.tubeIndex);
    }
    if (!d) {
      if (this.tool === 'brush' && this.guided) {
        const pt = s.pickPainting(cx, cy);
        const g = pt ? layer.groupAt(pt.u, pt.v) : -1;
        layer.setHover(g >= 0 ? g : null);
        if (g >= 0 && g !== this.region) this.setRegion(g);
        s.invalidate();
      }
      return;
    }
    if (d.kind === 'carry') {
      if (s.pickPalette(cx, cy) || (d.tool === 'brush' && this.brushLoad && s.pickPainting(cx, cy))) {
        this.drag = null;
        this.begin(cx, cy);
      }
      return;
    }
    if (d.kind === 'squeeze') {
      const p = s.pickPalette(cx, cy);
      if (p) {
        d.x = p.x;
        d.y = p.y;
      }
      return;
    }
    if (d.kind === 'knife') {
      const p = s.pickPalette(cx, cy, true);
      if (!p) return;
      const moved = s.sim.bladeMove(p.x, p.y);
      d.x = p.x;
      d.y = p.y;
      this.loop?.set(Math.min(1, moved / 3 + 0.15) * Math.min(1, s.sim.carried * 6 + 0.25), moved / 4);
      if (moved > 0.5) this.setCoachIf(1, 2);
      return;
    }
    if (d.kind === 'dip') {
      const p = s.pickPalette(cx, cy);
      if (p && Math.hypot(p.x - d.x, p.y - d.y) > 5) {
        d.x = p.x;
        d.y = p.y;
        this.dip(p.x, p.y, false);
      }
      return;
    }
    if (d.kind === 'stroke') {
      const pt = s.pickPainting(cx, cy);
      if (!pt) return;
      const len = Math.hypot(pt.u - d.u, pt.v - d.v);
      d.dist += len;
      d.u = pt.u;
      d.v = pt.v;
      this.charge = Math.max(0.25, this.charge - len * 0.25);
      layer.strokeTo(pt.u, pt.v, d.r, this.charge);
      this.loop?.set(Math.min(1, len * 60 + 0.1), len * 40);
      s.invalidate();
    }
  }

  private endDrag(): void {
    const d = this.drag;
    this.drag = null;
    this.loop?.stop();
    this.loop = null;
    const s = this.scene;
    if (!d || !s) return;
    if (d.kind === 'squeeze') {
      s.setSqueeze(d.index, 0, null);
      if (d.laid > 0.05) this.setCoachIf(0, 1);
    } else if (d.kind === 'knife') {
      s.sim.bladeUp();
    } else if (d.kind === 'stroke') {
      this.layer?.endStroke();
      this.deps.audio.softClick(0.25);
    } else if (d.kind === 'dip' && this.brushLoad && s.focus === 'mix') {
      // Brush loaded: bring the canvas forward (the palette stays in reach).
      s.setFocus('paint');
      this.syncButtons();
    }
    s.invalidate();
  }

  /** Hold on the palette: the tube pinches and paint flows, faster the longer you hold. */
  private squeeze(d: Extract<Drag, { kind: 'squeeze' }>, dt: number): void {
    const s = this.scene!;
    d.hold += dt;
    const ramp = Math.min(1, d.hold / 1.3);
    const rate = 0.8 + 2.0 * ramp * ramp;
    const units = rate * dt;
    // A fresh dollop grows wider as it gets fuller.
    const r = 4 + Math.min(3.5, d.laid * 2.2);
    s.sim.deposit(d.index, d.x, d.y, units, r);
    d.laid += units;
    const id = s.pigments[d.index];
    const rgb = mixPigments(Array.from({ length: 14 }, (_, i) => (i === id ? 1 : 0))).rgb;
    s.setSqueeze(d.index, Math.min(1, 0.35 + d.hold * 1.4), rgb);
    s.setHand('tube', s.gridToWorld(d.x, d.y), d.index);
    this.loop?.set(0.35 + 0.65 * ramp, ramp);
  }

  /** Touch the palette with the brush: it lifts the paint that is there. */
  private dip(x: number, y: number, first: boolean): void {
    const s = this.scene!;
    const got = s.sim.pickup(x, y, 3.2, 0.1);
    if (!got) {
      if (first) this.announce('No paint here yet: squeeze a tube onto the palette.', true);
      return;
    }
    let sum = 0;
    for (const v of got) sum += v;
    const comp = got.map((v) => v / sum);
    if (this.brushLoad && !first) for (let p = 0; p < comp.length; p++) comp[p] = this.brushLoad[p] * 0.35 + comp[p] * 0.65;
    this.brushLoad = Float64Array.from(comp);
    this.charge = 1;
    const full = s.sim.km.full(this.brushLoad);
    this.brushRgb = mixPigments(full).rgb.map((c) => Math.min(1, Math.max(0, c))) as RGB;
    s.setBrushColor(this.brushRgb);
    this.deps.audio.dip();
    this.setCoachIf(2, 3);
    this.updateHud();
  }

  private onKey(e: KeyboardEvent): void {
    if (!this.visible || !this.scene || Modal.openCount > 0) return;
    if (e.target instanceof HTMLInputElement) return;
    const n = parseInt(e.key, 10);
    if (n >= 1 && n <= this.scene.pigments.length) this.select('tube', n - 1);
    else if (e.key === 'k' || e.key === 'K') this.select('knife');
    else if (e.key === 'b' || e.key === 'B') this.select('brush');
    else if (e.key === 'f' || e.key === 'F') this.toggleFill();
    else if (e.key === 'v' || e.key === 'V') this.toggleFocus();
    else return;
    e.preventDefault();
  }

  // ------------------------------------------------------------ painting state
  private onSettled(g: number): void {
    const layer = this.layer!, a = this.art!;
    this.deps.audio.paint();
    this.saveProgress(a.id, layer.tints());
    this.setRegion(g);
    this.buildDots();
    this.updateHud();
    if (layer.complete && !this.finaleShown) {
      this.finaleShown = true;
      setTimeout(() => this.showFinale(), 900);
    }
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
    this.dots.innerHTML = '';
    a.groups.forEach((_g, i) => {
      const id = layer.settled[i];
      const col = id !== null ? rgbToHex(layer.colorOf(id)) : '';
      const b = h('button', {
        class: `ps-dot${id !== null ? ' done' : ''}${i === this.region ? ' cur' : ''}`,
        style: col ? `--c:${col}` : '',
        'aria-label': `Region ${i + 1}${id !== null ? ', painted' : ''}`,
        title: `Region ${i + 1}`,
        onClick: () => {
          this.setRegion(i);
          layer.setHover(i);
          this.scene?.invalidate();
          setTimeout(() => {
            if (this.region === i && !(this.tool === 'brush' && this.guided)) layer.setHover(null);
            this.scene?.invalidate();
          }, 1600);
        },
      });
      this.dots.append(b);
    });
  }

  private updateHud(): void {
    const layer = this.layer, a = this.art;
    if (!layer || !a) return;
    const pct = Math.round(layer.completion() * 100);
    (this.progEl.firstElementChild as HTMLElement).style.width = `${pct}%`;
    this.progTxt.textContent = `${pct}% painted`;
    const g = this.region;
    if (g >= 0) {
      this.origSw.style.background = a.groups[g].original;
      this.origName.textContent = `Region ${g + 1}`;
    } else {
      this.origSw.style.background = '';
      this.origName.textContent = 'Touch the canvas';
    }
    if (this.brushRgb) {
      this.yourSw.style.background = rgbToHex(this.brushRgb);
      this.yourSw.classList.remove('empty');
      this.yourName.textContent = 'On the brush';
    } else {
      this.yourSw.style.background = '';
      this.yourSw.classList.add('empty');
      this.yourName.textContent = 'Brush is clean';
    }
    this.simBox.style.display = this.showSimilarity ? '' : 'none';
    if (g >= 0 && this.brushRgb) {
      const acc = accuracy(rgbToLab(this.brushRgb), rgbToLab(hexToRgb(a.groups[g].original)));
      this.simEl.textContent = formatAccuracy(acc);
    } else this.simEl.textContent = '—';
  }

  /** Area-weighted similarity of the painted colours to the original. */
  fidelity(): { total: number; perGroup: Record<string, number> } {
    const layer = this.layer!, a = this.art!;
    let s = 0, t = 0;
    const per: Record<string, number> = {};
    a.groups.forEach((g, i) => {
      const id = layer.settled[i];
      if (id === null) return;
      const acc = accuracy(rgbToLab(layer.colorOf(id)), rgbToLab(hexToRgb(g.original)));
      per[String(i)] = Math.round(acc * 10) / 10;
      s += acc * g.area;
      t += g.area;
    });
    return { total: t > 0 ? s / t : 0, perGroup: per };
  }

  // ------------------------------------------------------------ coach
  private readonly COACH = [
    'Tap a paint tube, then press and hold on the palette to squeeze out colour.',
    'Pick up the palette knife and drag it through the paint to mix.',
    'Take the brush and touch your mix on the palette to load it.',
    'Paint over the canvas. Any colour is welcome. Fill paints a whole region with one tap.',
    '',
  ];

  private setCoach(i: number): void {
    this.coach = i;
    this.coachEl.textContent = this.COACH[i] ?? '';
    this.coachEl.classList.toggle('show', !!this.COACH[i]);
  }

  /** Move the coach on when the step it asks for has been done. */
  private setCoachIf(at: number, to: number): void {
    if (this.coach === at && to !== at) this.setCoach(to);
  }

  private lastAnnounce = 0;
  private announce(text: string, toast = false): void {
    if (toast && performance.now() - this.lastAnnounce > 1800) {
      this.lastAnnounce = performance.now();
      this.deps.toast(text, undefined, 2200);
    }
    this.coachEl.setAttribute('aria-label', text);
  }

  // ------------------------------------------------------------ finale
  private showFinale(): void {
    const layer = this.layer, a = this.art, assets = this.assets;
    if (!layer || !a || !assets) return;
    const fid = this.fidelity();
    const tints = layer.tints();
    const yours = layer.snapshot(900);
    yours.className = 'pf-img';
    const orig = document.createElement('canvas');
    orig.width = yours.width;
    orig.height = yours.height;
    orig.getContext('2d')!.drawImage(assets.image, 0, 0, orig.width, orig.height);
    orig.className = 'pf-img';
    this.deps.audio.levelComplete(3);
    const m = new Modal(this.root.parentElement ?? this.root, '', 'paint-finale', true);
    this.finale = m;
    const fig = (c: HTMLCanvasElement, cap: string) => h('figure', { class: 'pf-fig' }, c, h('figcaption', {}, cap));
    let saved = false;
    m.card.append(
      h('h3', { class: 'pf-title' }, a.title),
      h('div', { class: 'pf-sub' }, `${a.artist} · ${a.year}`),
      h('div', { class: 'pf-pair' }, fig(orig, 'Original'), fig(yours, 'Your version')),
      h('div', { class: 'pf-stats' },
        h('div', {}, h('span', {}, 'Completion'), h('b', {}, '100%')),
        h('div', {}, h('span', {}, 'Colour fidelity'), h('b', {}, formatAccuracy(fid.total)))),
      h('p', { class: 'pf-note' }, 'Faithful or reinvented, every finished painting counts the same.'),
      h('div', { class: 'pf-actions' },
        h('button', { class: 'btn primary', onClick: (e: Event) => {
          if (!saved) {
            saved = true;
            this.deps.saveToMuseum(a, tints, fid.perGroup);
            (e.currentTarget as HTMLButtonElement).textContent = 'Saved to Museum';
            (e.currentTarget as HTMLButtonElement).disabled = true;
          }
        } }, svg(ICONS.museum), 'Save to Museum'),
        h('button', { class: 'btn', onClick: () => {
          if (!saved) this.deps.saveToMuseum(a, tints, fid.perGroup);
          saved = true;
          m.close();
          this.deps.next(a);
        } }, svg(ICONS.next), 'Next Painting'),
        h('button', { class: 'btn', onClick: () => m.close() }, svg(ICONS.brush), 'Keep Painting'),
        h('button', { class: 'btn', onClick: () => this.exportPng() }, svg(ICONS.download), 'Export PNG')),
    );
    m.onClose = () => {
      this.finale = null;
      setTimeout(() => m.destroy(), 300);
    };
    m.open();
  }

  exportPng(): void {
    const layer = this.layer, a = this.art;
    if (!layer || !a) return;
    const c = layer.snapshot();
    c.toBlob((b) => {
      if (!b) return;
      const url = URL.createObjectURL(b);
      const link = h('a', { href: url, download: `${a.id}-my-version.png` });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      this.deps.toast('PNG exported');
    }, 'image/png');
  }

  // ------------------------------------------------------------ persistence (slice)
  private loadProgress(): Record<string, Record<string, string>> {
    try {
      const v = JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}');
      return v && typeof v === 'object' ? v : {};
    } catch {
      return {};
    }
  }

  private saveProgress(id: string, tints: Record<string, string>): void {
    const all = this.loadProgress();
    all[id] = Object.fromEntries(Object.entries(tints).filter(([, v]) => /^#[0-9a-f]{6}$/i.test(v)));
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(all));
    } catch {
      /* storage full or blocked: progress stays for this session */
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
      brush: this.brushRgb ? rgbToHex(this.brushRgb) : null,
      paletteTotals: s.sim.totals(),
      completion: layer.completion(),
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
