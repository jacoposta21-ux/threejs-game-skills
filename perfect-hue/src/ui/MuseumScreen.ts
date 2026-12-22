import { h, svg, ICONS } from './dom';
import { Modal } from './Modal';
import type { ArtworkDef } from '../art/ArtworkTypes';
import { ARTWORKS, HALLS, artUrl } from '../art/ArtworkDB';
import { artStatus, restoredPercent, averageAccuracy, paintingStars, type ArtProgress, type ArtStatus } from '../art/Progression';
import lampUrl from '../assets/atelier/picture-light.webp';
import { kitImg, kitUrl } from './kit';
import { formatAccuracy } from '../colors/ColorAccuracy';
import { PIGMENTS } from '../colors/Pigments';
import { progressThumbUrl } from './ProgressThumb';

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

/**
 * Framed thumbnail that looks as restored as the work is: grey until colours
 * come back. With the work's progress, a painting in progress shows exactly the
 * colour groups already restored (composited from its own mask).
 */
export function artThumb(a: ArtworkDef, status: ArtStatus, pct: number, p?: ArtProgress): HTMLElement {
  const img = h('img', { src: artUrl(a, 'thumb.webp'), alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' }) as HTMLImageElement;
  const done = status === 'restored' || status === 'mastered';
  if (!done) img.style.filter = `grayscale(1) sepia(0.16)${status === 'locked' ? ' brightness(0.8) contrast(0.75)' : ''}`;
  if (status === 'in-progress' && p) {
    progressThumbUrl(a, p).then((url) => {
      img.style.filter = '';
      img.src = url;
    }).catch(() => (img.style.filter = `grayscale(${(1 - pct / 100).toFixed(2)})`));
  }
  // Art-kit badges: wax seal for restored works (gold-ringed when mastered), padlock for locked.
  const mark = status === 'locked' ? h('span', { class: 'lock' }, kitImg('badgeLocked', 'kit-badge'))
    : status === 'restored' ? h('span', { class: 'seal ok', title: 'Restored' }, kitImg('badgeRestored', 'kit-badge'))
    : status === 'mastered' ? h('span', { class: 'seal gold', title: 'Mastered' }, kitImg('badgeRestored', 'kit-badge'), h('span', { class: 'seal-star' }, kitImg('starOn', 'kit-badge')))
    : null;
  return h('div', { class: `thumb-frame st-${status}` }, img, mark);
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
  /** Works shown by the viewer, and the one on screen (Gallery View steps through them). */
  private tour: ArtworkDef[] = [];
  private tourAt = 0;
  private btnGallery: HTMLButtonElement;
  private btnLayout: HTMLButtonElement;
  private tabs = h('nav', { class: 'hall-tabs', 'aria-label': 'Museum halls' });
  /** One hall is on show at a time (with its neighbours a tap away). */
  private hallAt = 0;
  compact = false;

  constructor(parent: HTMLElement, private hooks: MuseumHooks) {
    this.btnGallery = h('button', { class: 'chip-toggle', 'aria-label': 'Gallery View: your restored works, full screen', title: 'Gallery View', onClick: () => this.gallery() }, svg(ICONS.frame), h('span', {}, 'Gallery View'));
    this.btnLayout = h('button', { class: 'chip-toggle', 'aria-pressed': 'false', 'aria-label': 'Compact view', title: 'Compact view', onClick: () => {
      this.compact = !this.compact;
      this.btnLayout.setAttribute('aria-pressed', String(this.compact));
      this.root.classList.toggle('compact', this.compact);
    } }, svg(ICONS.grid), h('span', {}, 'Compact'));
    this.root = h('div', { class: 'screen museum', role: 'region', 'aria-label': 'Museum' },
      h('header', { class: 'screen-head' },
        h('button', { class: 'icon-btn', 'aria-label': 'Back', onClick: () => hooks.back() }, svg(ICONS.back)),
        h('h1', {}, 'Your Museum'), h('span', { class: 'grow' }), this.count, this.btnLayout, this.btnGallery),
      this.tabs,
      this.body);
    this.viewer = h('div', { class: 'viewer', role: 'dialog', 'aria-label': 'Painting viewer', tabindex: '-1' });
    // Gallery View has no controls: tap the right/left side (or use the arrow keys) to walk, Escape or the top area closes.
    this.viewer.addEventListener('click', (e) => {
      if (this.tour.length < 2) return this.closeViewer();
      const r = this.viewer.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      if (y < 0.12) return this.closeViewer();
      this.step(x < 0.35 ? -1 : 1);
    });
    this.viewer.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.closeViewer();
      else if (e.key === 'ArrowRight' || e.key === ' ') this.step(1);
      else if (e.key === 'ArrowLeft') this.step(-1);
    });
    this.root.append(this.viewer);
    parent.append(this.root);
    // Swipe the wall sideways to walk to the next hall (touch).
    let sx = 0, sy = 0, sid = -1;
    this.body.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return;
      sx = e.clientX;
      sy = e.clientY;
      sid = e.pointerId;
    });
    this.body.addEventListener('pointerup', (e) => {
      if (e.pointerId !== sid) return;
      sid = -1;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (Math.abs(dx) > 70 && Math.abs(dy) < Math.abs(dx) * 0.5) this.goHall(this.hallAt + (dx < 0 ? 1 : -1));
    });
  }

  open(progress: Record<string, ArtProgress>, focusId?: string): void {
    this.progress = progress;
    // Open on the hall of the work in focus, else the hall where restoration continues.
    const focus = (focusId && ARTWORKS.find((a) => a.id === focusId)) || ARTWORKS.find((a) => ['in-progress', 'available'].includes(artStatus(a, ARTWORKS, progress)));
    const halls = this.halls();
    this.hallAt = Math.max(0, focus ? halls.indexOf(focus.hall) : 0);
    this.render();
    this.root.classList.add('show');
    const el = focusId ? this.body.querySelector<HTMLElement>(`[data-id="${focusId}"]`) : null;
    requestAnimationFrame(() => (el ? el.scrollIntoView({ block: 'center' }) : (this.body.scrollTop = 0)));
  }

  close(): void {
    this.root.classList.remove('show');
    this.closeViewer();
  }

  private closeViewer(): void {
    this.viewer.classList.remove('open');
    this.tour = [];
  }

  private restoredWorks(): ArtworkDef[] {
    return ARTWORKS.filter((a) => ['restored', 'mastered'].includes(artStatus(a, ARTWORKS, this.progress)));
  }

  /** Gallery View: the restored collection, one work at a time, no interface. */
  gallery(): void {
    const works = this.restoredWorks();
    if (!works.length) return;
    this.tour = works;
    this.tourAt = 0;
    this.show(works[0], true);
  }

  private step(d: number): void {
    if (!this.tour.length) return;
    this.tourAt = (this.tourAt + d + this.tour.length) % this.tour.length;
    this.show(this.tour[this.tourAt], true);
  }

  private halls(): string[] {
    return HALLS.filter((hall) => ARTWORKS.some((a) => a.hall === hall));
  }

  /** Show another hall (tabs, arrows or keyboard). */
  goHall(i: number): void {
    const halls = this.halls();
    this.hallAt = (i + halls.length) % halls.length;
    this.render();
    this.body.scrollTop = 0;
  }

  private render(): void {
    const isDone = (a: ArtworkDef) => ['restored', 'mastered'].includes(artStatus(a, ARTWORKS, this.progress));
    const done = ARTWORKS.filter(isDone).length;
    this.count.textContent = `${done} / ${ARTWORKS.length} restored`;
    this.btnGallery.disabled = done === 0;
    const halls = this.halls();
    this.tabs.innerHTML = '';
    halls.forEach((hall, i) => {
      const works = ARTWORKS.filter((a) => a.hall === hall);
      const r = works.filter(isDone).length;
      const open = works.some((a) => artStatus(a, ARTWORKS, this.progress) !== 'locked');
      this.tabs.append(h('button', { class: `hall-tab${i === this.hallAt ? ' on' : ''}${open ? '' : ' closed'}`, 'aria-pressed': String(i === this.hallAt), 'aria-label': `${hall}, ${r} of ${works.length} restored`, onClick: () => this.goHall(i) },
        h('span', { class: 'ht-name' }, hall), h('span', { class: 'ht-count' }, `${r}/${works.length}`)));
    });
    requestAnimationFrame(() => {
      // Centre the current hall's tab without scrolling anything else.
      const on = this.tabs.querySelector<HTMLElement>('.on');
      if (on) this.tabs.scrollLeft = on.offsetLeft - (this.tabs.clientWidth - on.offsetWidth) / 2;
    });
    this.body.innerHTML = '';
    const hall = halls[this.hallAt];
    const works = ARTWORKS.filter((a) => a.hall === hall);
    const restored = works.filter(isDone).length;
    const wall = h('div', { class: 'wall' });
    for (const a of works) wall.append(this.card(a));
    // Halls are chosen from the tabs (or by swiping the wall): the hall name is a brass sign, not a second navigator.
    wall.classList.add(works.length <= 3 ? 'few' : works.length <= 6 ? 'some' : 'many');
    this.body.append(h('section', { class: `hall gallery-hall tone-${this.hallAt % 4}` },
      h('div', { class: 'hall-sign' }, h('h2', {}, hall), h('span', { class: 'meta' }, `${restored} / ${works.length} restored`)),
      wall));
  }

  private card(a: ArtworkDef): HTMLElement {
    const st = artStatus(a, ARTWORKS, this.progress);
    const p = this.progress[a.id];
    const pct = restoredPercent(a, p);
    const badge = st === 'in-progress' ? `In progress · ${pct}%` : STATUS_TEXT[st];
    const n = paintingStars(a, p);
    const done = st === 'restored' || st === 'mastered';
    const starRow = done ? h('span', { class: 'pl-stars', 'aria-hidden': 'true' },
      ...[0, 1, 2].map((i) => h('img', { src: kitUrl(i < n ? 'starOn' : 'starOff'), alt: '', draggable: 'false' }))) : null;
    const b = h('button', { class: `art-card st-${st}`, 'data-id': a.id, 'aria-label': `${a.title}, ${a.artist}. ${badge}${done ? `, ${n} of 3 stars` : ''}`, onClick: () => this.detail(a) },
      // Each work has its own brass picture light and pool of warm light on the wall.
      h('span', { class: 'pl-glow', 'aria-hidden': 'true' }),
      h('img', { class: 'pl-lamp', src: lampUrl, alt: '', 'aria-hidden': 'true', draggable: 'false' }),
      artThumb(a, st, pct, p),
      h('div', { class: 'art-card-text' },
        h('div', { class: 'ac-title' }, st === 'locked' ? 'Awaiting restoration' : a.title),
        h('div', { class: 'ac-sub' }, st === 'locked' ? `No. ${a.order + 1}` : `${a.artist} · ${a.year}`),
        h('div', { class: 'pl-foot' }, starRow, h('span', { class: `ac-badge b-${st}` }, badge))));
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
      const thumb = artThumb(a, st, pct, p);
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
    this.tour = [];
    this.show(a, false);
  }

  private show(a: ArtworkDef, tour: boolean): void {
    this.viewer.innerHTML = '';
    const img = h('img', { src: artUrl(a, 'image.webp'), alt: `${a.title} by ${a.artist}` });
    const hint = tour ? `${this.tourAt + 1} / ${this.tour.length} · tap the sides or use the arrow keys · Esc to leave` : 'Tap anywhere to close';
    this.viewer.append(h('figure', { class: 'viewer-fig' }, h('div', { class: 'viewer-frame' }, img), h('figcaption', {}, h('strong', {}, a.title), ` — ${a.artist}, ${a.year}`, h('small', {}, hint))));
    this.viewer.classList.toggle('tour', tour);
    this.viewer.classList.add('open');
    this.viewer.focus({ preventScroll: true });
  }
}
