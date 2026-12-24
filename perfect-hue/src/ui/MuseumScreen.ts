import { h, svg, ICONS } from './dom';
import { Modal, confirmDialog } from './Modal';
import type { ArtworkDef } from '../art/ArtworkTypes';
import { ARTWORKS, HALLS, artUrl } from '../art/ArtworkDB';
import { artStatus, canvasFull, canvasTints, fidelityOf, restoredPercent, type ArtProgress, type ArtStatus } from '../art/Progression';
import lampUrl from '../assets/atelier/picture-light.webp';
import { kitImg } from './kit';
import { formatAccuracy } from '../colors/ColorAccuracy';
import { PIGMENTS } from '../colors/Pigments';
import { loadArtwork } from '../art/ArtworkAssets';
import { renderVersion, versionThumb } from '../art/TintRenderer';
import type { Creation } from '../services/SaveManager';

const STATUS_TEXT: Record<ArtStatus, string> = {
  locked: 'Locked',
  available: 'Available',
  'in-progress': 'In progress',
  completed: 'Finished',
};

export interface MuseumHooks {
  back(): void;
  /** Put the work on the easel: the canvas in progress, or a saved version. */
  paint(a: ArtworkDef, version: Creation | null): void;
  /** Start the work again on a bare canvas. */
  fresh(a: ArtworkDef): void;
  exportPng(a: ArtworkDef, tints: Record<string, string>, name: string): void;
  rename(c: Creation, name: string): void;
  remove(c: Creation): void;
  /** Choose the frames of the museum. */
  frames(): void;
}

/** A framed thumbnail in the player's colours: bare grey canvas where there is no paint yet. */
export function artThumb(a: ArtworkDef, status: ArtStatus, tints: Record<string, string>): HTMLElement {
  const img = h('img', { src: artUrl(a, 'thumb.webp'), alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' }) as HTMLImageElement;
  const done = status === 'completed';
  if (!done && !Object.keys(tints).length) img.style.filter = `grayscale(1) sepia(0.16)${status === 'locked' ? ' brightness(0.8) contrast(0.75)' : ''}`;
  else if (!done || a.groups.some((g, i) => tints[String(i)] && tints[String(i)].toUpperCase() !== g.original.toUpperCase())) {
    img.style.visibility = 'hidden';
    versionThumb(a, tints, done ? 'original' : 'grey').then((url) => (img.src = url)).catch(() => undefined).finally(() => (img.style.visibility = ''));
  }
  // Art-kit badges: wax seal for finished works, padlock for locked.
  const mark = status === 'locked' ? h('span', { class: 'lock' }, kitImg('badgeLocked', 'kit-badge'))
    : done ? h('span', { class: 'seal ok', title: 'Finished' }, kitImg('badgeRestored', 'kit-badge'))
    : null;
  return h('div', { class: `thumb-frame st-${status}` }, img, mark);
}

/** Whether two versions of a work look the same (regions not listed keep the original colour). */
export const sameColours = (a: ArtworkDef, x: Record<string, string>, y: Record<string, string>): boolean =>
  a.groups.every((g, i) => (x[String(i)] ?? g.original).toUpperCase() === (y[String(i)] ?? g.original).toUpperCase());

/** What a finished work hangs in the museum with: the canvas last painted, else the latest saved version. */
export function onShow(a: ArtworkDef, p: ArtProgress | undefined, all: readonly Creation[]): { tints: Record<string, string>; name: string; version: Creation | null } {
  const mine = all.filter((c) => c.art === a.id);
  const tints = canvasTints(a, p);
  if (p?.tints && canvasFull(a, tints)) {
    const v = mine.find((c) => c.id === p.version && sameColours(a, c.tints, tints)) ?? mine.find((c) => sameColours(a, c.tints, tints)) ?? null;
    return { tints, name: v?.name ?? 'Your canvas', version: v };
  }
  const v = [...mine].sort((x, y) => y.date.localeCompare(x.date))[0] ?? null;
  return v ? { tints: v.tints, name: v.name, version: v } : { tints: canvasFull(a, tints) ? tints : {}, name: 'Your canvas', version: null };
}

/** Shared "about this painting" card (museum and studio). */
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
  private creations: Creation[] = [];
  private opened: { a: ArtworkDef; m: Modal } | null = null;
  private viewer: HTMLDivElement;
  /** Works shown by the viewer, and the one on screen (Gallery View steps through them). */
  private tour: ArtworkDef[] = [];
  private tourAt = 0;
  private btnGallery: HTMLButtonElement;
  private btnFrames: HTMLButtonElement;
  private btnLayout: HTMLButtonElement;
  private tabs = h('nav', { class: 'hall-tabs', 'aria-label': 'Museum halls' });
  /** One hall is on show at a time (with its neighbours a tap away). */
  private hallAt = 0;
  compact = false;

  constructor(parent: HTMLElement, private hooks: MuseumHooks) {
    this.btnGallery = h('button', { class: 'chip-toggle', 'aria-label': 'Gallery View: your finished works, full screen', title: 'Gallery View', onClick: () => this.gallery() }, svg(ICONS.frame), h('span', {}, 'Gallery View'));
    this.btnFrames = h('button', { class: 'chip-toggle', 'aria-label': 'Frames and moods', title: 'Frames and moods', onClick: () => {
      this.newFrame(false);
      hooks.frames();
    } }, svg(ICONS.palette), h('span', {}, 'Frames'));
    this.btnLayout = h('button', { class: 'chip-toggle', 'aria-pressed': 'false', 'aria-label': 'Compact view', title: 'Compact view', onClick: () => {
      this.compact = !this.compact;
      this.btnLayout.setAttribute('aria-pressed', String(this.compact));
      this.root.classList.toggle('compact', this.compact);
    } }, svg(ICONS.grid), h('span', {}, 'Compact'));
    this.root = h('div', { class: 'screen museum', role: 'region', 'aria-label': 'Museum' },
      h('header', { class: 'screen-head' },
        h('button', { class: 'icon-btn', 'aria-label': 'Back', onClick: () => hooks.back() }, svg(ICONS.back)),
        h('h1', {}, 'Your Museum'), h('span', { class: 'grow' }), this.count, this.btnFrames, this.btnLayout, this.btnGallery),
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

  /** A dot on the button while a new frame has not been looked at. */
  newFrame(on: boolean): void {
    this.btnFrames.classList.toggle('has-new', on);
  }

  /** The save changed while the museum is open. */
  setData(progress: Record<string, ArtProgress>, creations: Creation[]): void {
    this.progress = progress;
    this.creations = creations;
    const top = this.body.scrollTop;
    this.render();
    this.body.scrollTop = top;
  }

  /** Open a work's page (from the list of versions). */
  focus(a: ArtworkDef): void {
    this.hallAt = Math.max(0, this.halls().indexOf(a.hall));
    this.render();
    this.detail(a);
  }

  open(progress: Record<string, ArtProgress>, creations: Creation[], focusId?: string): void {
    this.progress = progress;
    this.creations = creations;
    // Open on the hall of the work in focus, else the hall where painting continues.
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
    this.opened?.m.close();
    this.closeViewer();
  }

  private closeViewer(): void {
    this.viewer.classList.remove('open');
    this.tour = [];
  }

  private isDone = (a: ArtworkDef): boolean => artStatus(a, ARTWORKS, this.progress) === 'completed';

  /** Gallery View: the finished collection in the player's own colours, one work at a time, no interface. */
  gallery(): void {
    const works = ARTWORKS.filter(this.isDone);
    if (!works.length) return;
    this.tour = works;
    this.tourAt = 0;
    this.view(works[0]);
  }

  private step(d: number): void {
    if (!this.tour.length) return;
    this.tourAt = (this.tourAt + d + this.tour.length) % this.tour.length;
    this.view(this.tour[this.tourAt]);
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
    const isDone = this.isDone;
    const done = ARTWORKS.filter(isDone).length;
    this.count.replaceChildren(`${done} / ${ARTWORKS.length}`, h('span', { class: 'word' }, ' painted'));
    this.btnGallery.disabled = done === 0;
    const halls = this.halls();
    this.tabs.innerHTML = '';
    halls.forEach((hall, i) => {
      const works = ARTWORKS.filter((a) => a.hall === hall);
      const r = works.filter(isDone).length;
      const open = works.some((a) => artStatus(a, ARTWORKS, this.progress) !== 'locked');
      this.tabs.append(h('button', { class: `hall-tab${i === this.hallAt ? ' on' : ''}${open ? '' : ' closed'}`, 'aria-pressed': String(i === this.hallAt), 'aria-label': `${hall}, ${r} of ${works.length} painted`, onClick: () => this.goHall(i) },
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
      h('div', { class: 'hall-sign' }, h('h2', {}, hall), h('span', { class: 'meta' }, `${restored} / ${works.length} painted`)),
      wall));
  }

  private card(a: ArtworkDef): HTMLElement {
    const st = artStatus(a, ARTWORKS, this.progress);
    const p = this.progress[a.id];
    const pct = restoredPercent(a, p);
    const done = st === 'completed';
    const show = done ? onShow(a, p, this.creations) : null;
    const n = this.creations.filter((c) => c.art === a.id).length;
    const badge = st === 'in-progress' ? `In progress · ${pct}%` : STATUS_TEXT[st];
    const note = done && n > 1 ? h('span', { class: 'pl-count' }, `${n} versions`) : null;
    return h('button', { class: `art-card st-${st}`, 'data-id': a.id, 'aria-label': `${a.title}, ${a.artist}. ${badge}${n ? `, ${n} saved version${n > 1 ? 's' : ''}` : ''}`, onClick: () => this.detail(a) },
      // Each work has its own brass picture light and pool of warm light on the wall.
      h('span', { class: 'pl-glow', 'aria-hidden': 'true' }),
      h('img', { class: 'pl-lamp', src: lampUrl, alt: '', 'aria-hidden': 'true', draggable: 'false' }),
      artThumb(a, st, show ? show.tints : canvasTints(a, p)),
      h('div', { class: 'art-card-text' },
        h('div', { class: 'ac-title' }, st === 'locked' ? 'Awaiting your brush' : a.title),
        h('div', { class: 'ac-sub' }, st === 'locked' ? `No. ${a.order + 1}` : `${a.artist} · ${a.year}`),
        h('div', { class: 'pl-foot' }, h('span', { class: `ac-badge b-${st}` }, badge), note)));
  }

  private detail(a: ArtworkDef): void {
    const st = artStatus(a, ARTWORKS, this.progress);
    const p = this.progress[a.id];
    const locked = st === 'locked';
    const m = new Modal(this.root, locked ? 'Locked' : a.title, 'art-detail');
    this.opened = { a, m };
    if (locked) {
      m.card.append(h('p', { class: 'modal-text' }, 'Finish the paintings before this one to unlock it, in any colours you like. Two works are always open, so you can choose what to paint next.'));
      m.card.append(h('div', { class: 'modal-actions' }, h('button', { class: 'btn primary', onClick: () => m.close() }, 'OK')));
    } else {
      const done = st === 'completed';
      const pct = restoredPercent(a, p);
      const canvas = canvasTints(a, p);
      const show = done ? onShow(a, p, this.creations) : null;
      const thumb = artThumb(a, st, show ? show.tints : canvas);
      thumb.classList.add('detail-thumb');
      if (show) {
        thumb.setAttribute('role', 'button');
        thumb.setAttribute('tabindex', '0');
        thumb.setAttribute('aria-label', 'View full painting');
        const view = () => this.view(a, show.tints, show.name);
        thumb.addEventListener('click', view);
        thumb.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && view());
      }
      const sub = h('div', { class: 'detail-sub' }, `${a.artist} · ${a.year}`, h('span', { class: `ac-badge b-${st}` }, st === 'in-progress' ? `In progress · ${pct}%` : STATUS_TEXT[st]));
      const stats = h('div', { class: 'detail-stats' }, `${a.groups.length} colour regions · ${a.pigments.length} pigments`);
      m.card.append(h('div', { class: 'detail-grid' }, thumb, h('div', { class: 'detail-text scrollable' }, sub, stats, done ? this.versionList(a, p, m) : null, infoCard(a))));
      const act = (icon: string, label: string, fn: () => void, primary = false) => h('button', { class: `btn${primary ? ' primary' : ''}`, onClick: fn }, svg(icon), label);
      const leave = (fn: () => void) => () => { m.close(); fn(); };
      const actions = h('div', { class: 'modal-actions' });
      if (show) {
        const onEasel = Object.keys(canvas).length > 0 && !canvasFull(a, canvas);
        actions.append(
          act(ICONS.eye, 'View & compare', () => this.view(a, show.tints, show.name)),
          onEasel ? act(ICONS.brush, 'Continue canvas', leave(() => this.hooks.paint(a, null)), true) : act(ICONS.brush, 'Repaint', leave(() => this.hooks.paint(a, show.version))),
          act(ICONS.plus, 'New version', leave(() => this.hooks.fresh(a)), !onEasel));
      } else actions.append(act(ICONS.brush, st === 'in-progress' ? 'Continue painting' : 'Start painting', leave(() => this.hooks.paint(a, null)), true));
      m.card.append(actions);
    }
    m.onClose = () => {
      if (this.opened?.m === m) this.opened = null;
      setTimeout(() => m.destroy(), 300);
    };
    m.open();
  }

  /** The player's saved versions of a work: view, edit, rename, export, delete. */
  private versionList(a: ArtworkDef, p: ArtProgress | undefined, m: Modal): HTMLElement {
    const box = h('section', { class: 'versions', 'aria-label': 'Your versions' });
    const mine = this.creations.filter((c) => c.art === a.id).reverse();
    box.append(h('h4', {}, 'Your versions'));
    const show = onShow(a, p, this.creations);
    if (p?.tints && canvasFull(a, canvasTints(a, p)) && !show.version) box.append(h('p', { class: 'v-empty' }, 'The canvas on your easel is not saved as a version yet. Open it and press Finish to keep it.'));
    else if (!mine.length) box.append(h('p', { class: 'v-empty' }, 'Painted in its original colours. Make a version of your own whenever you like.'));
    for (const c of mine) {
      const ico = (icon: string, label: string, fn: () => void) => h('button', { class: 'v-act', 'aria-label': `${label} ${c.name}`, title: label, onClick: fn }, svg(icon));
      const pic = artThumb(a, 'completed', c.tints);
      pic.querySelector('.seal')?.remove();
      box.append(h('div', { class: 'version' },
        h('button', { class: 'v-open', 'aria-label': `View ${c.name}`, onClick: () => this.view(a, c.tints, c.name) }, pic,
          h('span', { class: 'v-text' }, h('b', {}, c.name), h('small', {}, `Fidelity ${formatAccuracy(fidelityOf(a, this.full(a, c.tints)).total)} · ${new Date(c.date).toLocaleDateString()}`))),
        ico(ICONS.brush, 'Edit', () => { m.close(); this.hooks.paint(a, c); }),
        ico(ICONS.edit, 'Rename', () => this.rename(c, () => box.replaceWith(this.versionList(a, p, m)))),
        ico(ICONS.download, 'Export PNG of', () => this.hooks.exportPng(a, c.tints, c.name)),
        ico(ICONS.trash, 'Delete', () => confirmDialog(this.root, 'Delete this version?', `“${c.name}” will be removed. The painting stays finished.`, 'Delete', () => {
          this.hooks.remove(c);
          m.close();
          this.detail(a);
        }))));
    }
    return box;
  }

  private full(a: ArtworkDef, tints: Record<string, string>): Record<string, string> {
    return Object.fromEntries(a.groups.map((g, i) => [String(i), tints[String(i)] ?? g.original]));
  }

  private rename(c: Creation, done: () => void): void {
    const m = new Modal(this.root, 'Rename version');
    const input = h('input', { class: 'text-input', type: 'text', maxlength: '40', value: c.name, 'aria-label': 'Version name' }) as HTMLInputElement;
    const ok = () => {
      const n = input.value.trim();
      if (n) {
        this.hooks.rename(c, n);
        done();
      }
      m.close();
    };
    input.addEventListener('keydown', (e) => e.key === 'Enter' && ok());
    m.card.append(input, h('div', { class: 'modal-actions' }, h('button', { class: 'btn', onClick: () => m.close() }, 'Cancel'), h('button', { class: 'btn primary', onClick: ok }, 'Save')));
    m.onClose = () => setTimeout(() => m.destroy(), 300);
    m.open();
    requestAnimationFrame(() => input.select());
  }

  private viewId = 0;
  /**
   * The full painting in the player's colours. On its own it can be compared with
   * the original: drag the brass line across the picture. In Gallery View it is a walk
   * from work to work, with no controls.
   */
  view(a: ArtworkDef, tints?: Record<string, string>, name?: string): void {
    const tour = this.tour.length > 0;
    const id = ++this.viewId;
    const show = tints ? { tints, name: name ?? '' } : onShow(a, this.progress[a.id], this.creations);
    const orig = h('img', { src: artUrl(a, 'image.webp'), alt: `${a.title} by ${a.artist}`, draggable: 'false', style: `aspect-ratio:${a.width}/${a.height}` });
    const frame = h('div', { class: 'viewer-pic' }, orig);
    const changed = a.groups.some((g, i) => show.tints[String(i)] && show.tints[String(i)].toUpperCase() !== g.original.toUpperCase());
    const hint = tour ? `${this.tourAt + 1} / ${this.tour.length} · tap the sides or use the arrow keys · Esc to leave` : changed ? 'Drag the line to compare. Tap outside the picture to close.' : 'Original colours. Tap anywhere to close.';
    this.viewer.replaceChildren(h('figure', { class: 'viewer-fig' }, h('div', { class: 'viewer-frame' }, frame), h('figcaption', {}, h('strong', {}, a.title), h('span', {}, `${a.artist}, ${a.year}`), h('small', {}, hint))));
    if (changed) {
      if (tour) orig.style.visibility = 'hidden';
      void loadArtwork(a).then((assets) => {
        if (id !== this.viewId) return;
        const mine = renderVersion(a, assets, show.tints);
        mine.className = 'viewer-mine';
        frame.append(mine);
        if (tour) return;
        // Left of the line: the player's version. Right: the original.
        const line = h('input', { class: 'cmp-range', type: 'range', min: 0, max: 100, value: 100, 'aria-label': 'Compare your version with the original' }) as HTMLInputElement;
        const bar = h('span', { class: 'cmp-line', 'aria-hidden': 'true' });
        const set = () => frame.style.setProperty('--cut', `${line.value}%`);
        line.addEventListener('input', set);
        for (const ev of ['click', 'pointerdown']) line.addEventListener(ev, (e) => e.stopPropagation());
        line.value = '50';
        set();
        frame.append(bar, h('span', { class: 'cmp-tag l' }, show.name), h('span', { class: 'cmp-tag r' }, 'Original'), line);
      }).catch(() => (orig.style.visibility = ''));
    }
    this.viewer.classList.toggle('tour', tour);
    this.viewer.classList.add('open');
    this.viewer.focus({ preventScroll: true });
  }
}
