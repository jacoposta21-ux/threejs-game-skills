import { h, svg, ICONS } from './dom';
import { Modal } from './Modal';
import { ARTWORKS, type Artwork } from '../world/Illustrations';
import { artworkHexes, artworkDifficulty } from '../world/WorldLevels';
import { nameColor } from '../colors/ColorNaming';
import { rgbToLab, hexToRgb } from '../colors/ColorMath';
import { recipeText } from '../colors/ColorCollection';

const NS = 'http://www.w3.org/2000/svg';
const PAPER = '#F1ECE3';
const LINE = '#3A332C';
let uid = 0;

/** Static SVG markup (thumbnails, gallery): the first `filled` colours painted. */
export function artMarkup(art: Artwork, filled: number, now = -1): string {
  const hex = artworkHexes(art);
  const body = art.regions.map(([k, el]) => `<g fill="${k < filled ? hex[k] : PAPER}"${k === now ? ' class="now"' : ''}>${el}</g>`).join('');
  const lines = (art.lines ?? []).map((d) => `<path d="${d}"/>`).join('');
  return `<svg xmlns="${NS}" viewBox="0 0 400 300" role="img" aria-label="${art.name}"><g stroke="${LINE}" stroke-opacity="${filled >= art.colors.length ? 0.18 : 0.45}" stroke-width="1.3" stroke-linejoin="round">${body}</g><g fill="none" stroke="${LINE}" stroke-opacity="0.55" stroke-width="1.6" stroke-linecap="round">${lines}</g></svg>`;
}

/**
 * Live illustration used while painting. Each region has a clip path; a
 * colour fills by a circle growing from the region's centre, so paint spreads
 * inside the outline and never crosses into neighbours.
 */
export class ArtView {
  readonly el: SVGSVGElement;
  private groups: { k: number; base: SVGGElement; disc: SVGCircleElement; shape: SVGGraphicsElement }[] = [];
  private outline: SVGGElement;
  private hatch: string;

  constructor(readonly art: Artwork, filled: number) {
    const id = `art${++uid}`;
    const hex = artworkHexes(art);
    const host = document.createElement('div');
    const defs = art.regions.map(([, el], i) => `<clipPath id="${id}-${i}">${el}</clipPath>`).join('');
    const pattern = `<pattern id="${id}-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" fill="${PAPER}"/><line x1="0" y1="0" x2="0" y2="7" stroke="${LINE}" stroke-opacity="0.28" stroke-width="2"/></pattern>`;
    const body = art.regions.map(([k, el], i) => `<g data-k="${k}"><g class="base">${el}</g><g clip-path="url(#${id}-${i})" stroke="none"><circle r="0" fill="${hex[k]}"/></g></g>`).join('');
    const lines = (art.lines ?? []).map((d) => `<path d="${d}"/>`).join('');
    host.innerHTML = `<svg xmlns="${NS}" viewBox="0 0 400 300" role="img" aria-label="${art.name}"><defs>${defs}${pattern}</defs><g class="regions" stroke="${LINE}" stroke-width="1.3" stroke-linejoin="round">${body}</g><g class="ink" fill="none" stroke="${LINE}" stroke-opacity="0.55" stroke-width="1.6" stroke-linecap="round">${lines}</g></svg>`;
    this.el = host.firstElementChild as SVGSVGElement;
    this.outline = this.el.querySelector('.regions') as SVGGElement;
    this.el.querySelectorAll<SVGGElement>('g[data-k]').forEach((g) => {
      const base = g.querySelector('.base') as SVGGElement;
      this.groups.push({ k: Number(g.dataset.k), base, disc: g.querySelector('circle') as SVGCircleElement, shape: base.firstElementChild as SVGGraphicsElement });
    });
    this.hatch = `url(#${id}-hatch)`;
    this.setState(filled, filled);
  }

  /** Paint colours < filled; regions of colour `now` are hatched to show where the next colour goes. */
  setState(filled: number, now: number): void {
    const hex = artworkHexes(this.art);
    for (const g of this.groups) {
      g.base.setAttribute('fill', g.k === now && this.hatch ? this.hatch : PAPER);
      g.disc.setAttribute('r', g.k < filled ? '600' : '0');
      g.disc.setAttribute('fill', hex[g.k]);
    }
    this.outline.setAttribute('stroke-opacity', filled >= this.art.colors.length ? '0.18' : '0.45');
  }

  /** Spread colour `k` through its regions. Resolves when the paint has settled. */
  fill(k: number, reduced: boolean): Promise<void> {
    const targets = this.groups.filter((g) => g.k === k);
    for (const g of targets) g.base.setAttribute('fill', PAPER);
    if (reduced) {
      for (const g of targets) g.disc.setAttribute('r', '600');
      return Promise.resolve();
    }
    const starts = targets.map((g) => {
      let b = { x: 0, y: 0, width: 400, height: 300 };
      try {
        b = g.shape.getBBox();
      } catch {
        /* not rendered: use frame */
      }
      g.disc.setAttribute('cx', String(b.x + b.width / 2));
      g.disc.setAttribute('cy', String(b.y + b.height / 2));
      return Math.hypot(b.width, b.height) * 0.6 + 4;
    });
    const t0 = performance.now(), dur = 1100;
    return new Promise((resolve) => {
      const step = () => {
        const t = Math.min(1, (performance.now() - t0) / dur);
        const e = 1 - Math.pow(1 - t, 3);
        targets.forEach((g, i) => g.disc.setAttribute('r', String(starts[i] * e)));
        if (t < 1) requestAnimationFrame(step);
        else {
          targets.forEach((g) => g.disc.setAttribute('r', '600'));
          resolve();
        }
      };
      requestAnimationFrame(step);
    });
  }
}

/** The artwork panel shown beside the shelf while painting. */
export class WorldStage {
  readonly root: HTMLDivElement;
  private frame = h('div', { class: 'art-frame' });
  private palette = h('div', { class: 'art-palette', 'aria-label': 'Palette' });
  view: ArtView | null = null;

  constructor(parent: HTMLElement) {
    this.root = h('div', { class: 'world-stage' }, this.frame, this.palette);
    this.root.style.display = 'none';
    parent.append(this.root);
  }

  show(on: boolean): void {
    this.root.style.display = on ? '' : 'none';
  }

  setArtwork(art: Artwork, filled: number): void {
    if (!this.view || this.view.art !== art) {
      this.view = new ArtView(art, filled);
      this.frame.innerHTML = '';
      this.frame.append(this.view.el);
    }
    this.setProgress(filled);
  }

  setProgress(filled: number): void {
    const art = this.view?.art;
    if (!art) return;
    this.view!.setState(filled, filled);
    const hex = artworkHexes(art);
    this.palette.innerHTML = '';
    hex.forEach((c, k) => {
      const chip = h('span', { class: `pc${k < filled ? ' done' : ''}${k === filled ? ' now' : ''}`, style: `background:${c}`, title: `${nameColor(rgbToLab(hexToRgb(c)))} ${c}` });
      if (k < filled) chip.append(svg(ICONS.check));
      this.palette.append(chip);
    });
  }

  /** Place the panel: left column in landscape, a band under the header in portrait. */
  layout(top: number, bottom: number): void {
    const W = window.innerWidth, H = window.innerHeight;
    const s = this.root.style;
    const room = Math.max(80, bottom - top);
    if (W / H > 1.05) {
      const w = Math.min(W * 0.4, (room - 60) * (4 / 3), 560);
      s.left = `calc(${Math.round(W * 0.03)}px + var(--sal))`;
      s.top = `${Math.round(top + Math.max(0, (room - w * 0.75 - 50) / 2))}px`;
      s.width = `${Math.round(w)}px`;
      s.transform = '';
    } else {
      const w = Math.min(W * 0.84, H * 0.27 * (4 / 3), 460);
      s.left = '50%';
      s.transform = 'translateX(-50%)';
      s.top = `${Math.round(top)}px`;
      s.width = `${Math.round(w)}px`;
    }
  }

  fill(k: number, reduced: boolean): Promise<void> {
    return this.view ? this.view.fill(k, reduced) : Promise.resolve();
  }
}

export interface WorldSave {
  progress: Record<string, number>;
  completed: Record<string, string>;
}

export function isArtUnlocked(w: WorldSave, index: number): boolean {
  if (index < 2) return true;
  const a = ARTWORKS[index];
  return !!w.completed[ARTWORKS[index - 1].id] || (w.progress[a.id] ?? 0) > 0 || !!w.completed[a.id];
}

/** Color the World hub (all illustrations) and the gallery of finished works. */
export class GalleryScreen {
  readonly root: HTMLDivElement;
  private tabs = h('div', { class: 'filter-chips' });
  private grid = h('div', { class: 'gallery-grid' });
  private count = h('span', { class: 'meta' });
  private tab: 'all' | 'done' = 'all';
  private save!: WorldSave;

  constructor(private parent: HTMLElement, private hooks: { back(): void; paint(id: string, restart: boolean): void }) {
    this.root = h('div', { class: 'screen dim' },
      h('div', { class: 'screen-header' }, h('button', { class: 'icon-btn', 'aria-label': 'Back', onClick: () => hooks.back() }, svg(ICONS.back)), h('h2', {}, 'Color the World'), this.count),
      this.tabs,
      h('div', { class: 'scrollable', style: 'width:100%;display:flex;justify-content:center;flex:1' }, this.grid),
    );
    parent.append(this.root);
  }

  open(save: WorldSave, tab: 'all' | 'done'): void {
    this.save = save;
    this.tab = tab;
    this.render();
    this.root.classList.add('show');
  }

  close(): void {
    this.root.classList.remove('show');
  }

  private render(): void {
    const done = ARTWORKS.filter((a) => this.save.completed[a.id]).length;
    this.count.textContent = `${done} / ${ARTWORKS.length} painted`;
    this.tabs.innerHTML = '';
    for (const [k, label] of [['all', `Illustrations ${ARTWORKS.length}`], ['done', `Gallery ${done}`]] as const) {
      this.tabs.append(h('button', { 'aria-pressed': String(this.tab === k), onClick: () => { this.tab = k; this.render(); } }, label));
    }
    this.grid.innerHTML = '';
    const list = ARTWORKS.map((a, i) => ({ a, i })).filter(({ a }) => this.tab === 'all' || this.save.completed[a.id]);
    if (!list.length) this.grid.append(h('div', { class: 'empty-note', style: 'grid-column:1/-1' }, 'Finished illustrations are kept here. Paint your first one from the Illustrations tab.'));
    for (const { a, i } of list) {
      const unlocked = isArtUnlocked(this.save, i);
      const prog = this.save.progress[a.id] ?? 0;
      const complete = !!this.save.completed[a.id];
      const shown = complete && prog === 0 ? a.colors.length : prog;
      const thumb = h('div', { class: 'thumb', html: artMarkup(a, unlocked ? shown : 0) });
      const diff = artworkDifficulty(a);
      const card = h('button', {
        class: `art-card panel${unlocked ? '' : ' locked'}`,
        disabled: !unlocked,
        'aria-label': `${a.name}${unlocked ? '' : ', locked'}${complete ? ', completed' : prog ? `, ${prog} of ${a.colors.length} colours` : ''}`,
        onClick: () => (complete ? this.viewer(a) : this.hooks.paint(a.id, false)),
      },
        thumb,
        h('span', { class: 'aname' }, unlocked ? a.name : 'Locked'),
        h('span', { class: 'ameta' }, h('span', {}, `${a.colors.length} colours`), h('span', { 'aria-label': `difficulty ${diff} of 5` }, '●'.repeat(diff) + '○'.repeat(5 - diff))),
        h('span', { class: 'bar' }, h('span', { style: `width:${(shown / a.colors.length) * 100}%` })),
      );
      if (!unlocked) card.title = 'Finish the previous illustration to unlock';
      this.grid.append(card);
    }
  }

  /** Finished work: large view with its palette and recipes. */
  private viewer(a: Artwork): void {
    const m = new Modal(this.parent, a.name, 'art-viewer');
    const hex = artworkHexes(a);
    const prog = this.save.progress[a.id] ?? 0;
    m.card.append(
      h('div', { class: 'art-frame', html: artMarkup(a, a.colors.length) }),
      h('p', { class: 'art-blurb' }, `${a.blurb} Completed ${new Date(this.save.completed[a.id]).toLocaleDateString()}.`),
      h('div', { class: 'art-recipes' }, ...hex.map((c, k) => h('div', { class: 'palette-row' },
        h('div', { class: 'swatch', style: `background:${c}` }),
        h('div', {}, h('b', {}, nameColor(rgbToLab(hexToRgb(c)))), h('small', {}, c)),
        h('small', {}, recipeText(a.colors[k])),
      ))),
      h('div', { class: 'modal-actions' },
        prog > 0 && prog < a.colors.length ? h('button', { class: 'btn', onClick: () => { m.close(); this.hooks.paint(a.id, false); } }, 'Continue repainting') : null,
        h('button', { class: 'btn primary', onClick: () => { m.close(); this.hooks.paint(a.id, true); } }, svg(ICONS.brush), 'Paint again'),
      ),
    );
    m.onClose = () => setTimeout(() => m.destroy(), 300);
    m.open();
  }
}
