import { h, svg, ICONS } from './dom';
import { Modal } from './Modal';
import type { ArtworkDef } from '../art/ArtworkTypes';
import { ARTWORKS, HALLS, artUrl } from '../art/ArtworkDB';
import { artStatus, restoredPercent, averageAccuracy, type ArtProgress, type ArtStatus } from '../art/Progression';
import { formatAccuracy } from '../colors/ColorAccuracy';
import { PIGMENTS } from '../colors/Pigments';

const STATUS_TEXT: Record<ArtStatus, string> = {
  locked: 'Locked',
  available: 'Available',
  'in-progress': 'In progress',
  restored: 'Restored',
  mastered: 'Mastered',
};

export interface MuseumHooks {
  back(): void;
  restore(a: ArtworkDef): void;
  studio(a: ArtworkDef): void;
}

/** Thumbnail that looks as restored as the work is: grey until colours come back. */
export function artThumb(a: ArtworkDef, status: ArtStatus, pct: number): HTMLElement {
  const img = h('img', { src: artUrl(a, 'thumb.webp'), alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' }) as HTMLImageElement;
  const grey = status === 'restored' || status === 'mastered' ? 0 : 1 - pct / 100;
  img.style.filter = `grayscale(${grey.toFixed(2)}) sepia(${(grey * 0.18).toFixed(2)})${status === 'locked' ? ' brightness(0.92) contrast(0.8)' : ''}`;
  return h('div', { class: `thumb-frame st-${status}` }, img, status === 'locked' ? h('span', { class: 'lock' }, svg(ICONS.lock)) : null);
}

/** Shared "about this painting" card (museum and restoration screen). */
export function infoCard(a: ArtworkDef): HTMLElement {
  const row = (k: string, v: string) => h('div', { class: 'info-row' }, h('dt', {}, k), h('dd', {}, v));
  return h('div', { class: 'info-card' },
    h('p', { class: 'info-desc' }, a.description),
    h('dl', { class: 'info-list' },
      row('Artist', a.artist), row('Date', a.year), row('Movement', a.movement), row('Technique', a.technique), row('Collection', a.museum),
      row('Pigments in your kit', a.pigments.map((p) => PIGMENTS[p].name).join(', '))),
    h('p', { class: 'info-fact' }, h('strong', {}, 'Did you know? '), a.fact),
    h('p', { class: 'info-credit' }, `Image: ${a.credit.source}, “${a.credit.file.replace(/_/g, ' ')}”. ${a.credit.license} — ${a.credit.note}`),
  );
}

export class MuseumScreen {
  readonly root: HTMLDivElement;
  private body = h('div', { class: 'museum-body scrollable' });
  private count = h('span', { class: 'meta' });
  private progress: Record<string, ArtProgress> = {};
  private viewer: HTMLDivElement;

  constructor(parent: HTMLElement, private hooks: MuseumHooks) {
    this.root = h('div', { class: 'screen museum', role: 'region', 'aria-label': 'Museum' },
      h('header', { class: 'screen-head' },
        h('button', { class: 'icon-btn', 'aria-label': 'Back', onClick: () => hooks.back() }, svg(ICONS.back)),
        h('h1', {}, 'Your Museum'), this.count),
      this.body);
    this.viewer = h('div', { class: 'viewer', role: 'dialog', 'aria-label': 'Painting viewer', tabindex: '-1' });
    this.viewer.addEventListener('click', () => this.viewer.classList.remove('open'));
    this.viewer.addEventListener('keydown', (e) => e.key === 'Escape' && this.viewer.classList.remove('open'));
    this.root.append(this.viewer);
    parent.append(this.root);
  }

  open(progress: Record<string, ArtProgress>, focusId?: string): void {
    this.progress = progress;
    this.render();
    this.root.classList.add('show');
    const el = focusId ? this.body.querySelector<HTMLElement>(`[data-id="${focusId}"]`) : null;
    requestAnimationFrame(() => (el ? el.scrollIntoView({ block: 'center' }) : (this.body.scrollTop = 0)));
  }

  close(): void {
    this.root.classList.remove('show');
    this.viewer.classList.remove('open');
  }

  private render(): void {
    const done = ARTWORKS.filter((a) => ['restored', 'mastered'].includes(artStatus(a, ARTWORKS, this.progress))).length;
    this.count.textContent = `${done} of ${ARTWORKS.length} restored`;
    this.body.innerHTML = '';
    for (const hall of HALLS) {
      const works = ARTWORKS.filter((a) => a.hall === hall);
      if (!works.length) continue;
      const restored = works.filter((a) => ['restored', 'mastered'].includes(artStatus(a, ARTWORKS, this.progress))).length;
      const wall = h('div', { class: 'wall' });
      for (const a of works) wall.append(this.card(a));
      this.body.append(h('section', { class: 'hall' }, h('div', { class: 'hall-head' }, h('h2', {}, hall), h('span', { class: 'meta' }, `${restored} / ${works.length}`)), wall));
    }
  }

  private card(a: ArtworkDef): HTMLElement {
    const st = artStatus(a, ARTWORKS, this.progress);
    const p = this.progress[a.id];
    const pct = restoredPercent(a, p);
    const badge = st === 'in-progress' ? `In progress · ${pct}%` : STATUS_TEXT[st];
    const b = h('button', { class: `art-card st-${st}`, 'data-id': a.id, 'aria-label': `${a.title}, ${a.artist}. ${badge}`, onClick: () => this.detail(a) },
      artThumb(a, st, pct),
      h('div', { class: 'art-card-text' },
        h('div', { class: 'ac-title' }, st === 'locked' ? 'Awaiting restoration' : a.title),
        h('div', { class: 'ac-sub' }, st === 'locked' ? `No. ${a.order + 1}` : `${a.artist} · ${a.year}`),
        h('div', { class: `ac-badge b-${st}` }, st === 'mastered' ? svg(ICONS.star) : st === 'restored' ? svg(ICONS.check) : null, badge)));
    return b;
  }

  private detail(a: ArtworkDef): void {
    const st = artStatus(a, ARTWORKS, this.progress);
    const p = this.progress[a.id];
    const locked = st === 'locked';
    const m = new Modal(this.root, locked ? 'Locked' : a.title, 'art-detail');
    if (locked) {
      m.card.append(h('p', { class: 'modal-text' }, 'Restore the paintings before this one to open it. Two works are always available, so you can choose your next restoration.'));
      m.card.append(h('div', { class: 'modal-actions' }, h('button', { class: 'btn primary', onClick: () => m.close() }, 'OK')));
    } else {
      const done = st === 'restored' || st === 'mastered';
      const pct = restoredPercent(a, p);
      const thumb = artThumb(a, st, pct);
      thumb.classList.add('detail-thumb');
      if (done) {
        thumb.setAttribute('role', 'button');
        thumb.setAttribute('tabindex', '0');
        thumb.setAttribute('aria-label', 'View full painting');
        const view = () => this.view(a);
        thumb.addEventListener('click', view);
        thumb.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && view());
      }
      const sub = h('div', { class: 'detail-sub' }, `${a.artist} · ${a.year}`, h('span', { class: `ac-badge b-${st}` }, st === 'in-progress' ? `In progress · ${pct}%` : STATUS_TEXT[st]));
      const stats = done ? h('div', { class: 'detail-stats' }, `Average match ${formatAccuracy(averageAccuracy(a, p))} · ${a.groups.length} colours`) : h('div', { class: 'detail-stats' }, `${a.groups.length} colours to restore`);
      m.card.append(h('div', { class: 'detail-grid' }, thumb, h('div', { class: 'detail-text scrollable' }, sub, stats, infoCard(a))));
      const actions = h('div', { class: 'modal-actions' });
      if (done) {
        actions.append(
          h('button', { class: 'btn', onClick: () => this.view(a) }, svg(ICONS.eye), 'View'),
          h('button', { class: 'btn', onClick: () => { m.close(); this.hooks.restore(a); } }, svg(ICONS.brush), 'Improve colours'),
          h('button', { class: 'btn primary', onClick: () => { m.close(); this.hooks.studio(a); } }, svg(ICONS.palette), 'Creative Studio'));
      } else {
        actions.append(h('button', { class: 'btn primary', onClick: () => { m.close(); this.hooks.restore(a); } }, svg(ICONS.brush), st === 'in-progress' ? 'Continue restoration' : 'Start restoration'));
      }
      m.card.append(actions);
    }
    m.onClose = () => setTimeout(() => m.destroy(), 300);
    m.open();
  }

  /** Look at a restored work without entering the lab. */
  view(a: ArtworkDef): void {
    this.viewer.innerHTML = '';
    const img = h('img', { src: artUrl(a, 'image.webp'), alt: `${a.title} by ${a.artist}` });
    this.viewer.append(h('figure', {}, img, h('figcaption', {}, h('strong', {}, a.title), ` — ${a.artist}, ${a.year}`, h('small', {}, 'Tap anywhere to close'))));
    this.viewer.classList.add('open');
    this.viewer.focus({ preventScroll: true });
  }
}
