import { h, svg, ICONS } from './dom';
import { kitImg } from './kit';
import type { ArtworkDef } from '../art/ArtworkTypes';
import { artThumb } from './MuseumScreen';
import type { ArtProgress, ArtStatus } from '../art/Progression';

export interface MenuHooks {
  play(): void;
  museum(): void;
  studio(): void;
  /** The new paint studio (vertical slice). */
  paint(): void;
  settings(): void;
}

export interface MenuInfo {
  next: ArtworkDef | null;
  nextStatus: ArtStatus;
  nextPercent: number;
  nextProgress?: ArtProgress;
  restored: number;
  total: number;
  studioOpen: boolean;
}

/** The painted logo stroke: one sweep through the colours of the pigment set. */
const LOGO_STROKE = `<svg viewBox="0 0 420 70" preserveAspectRatio="none" aria-hidden="true">
  <defs><linearGradient id="lg-stroke" x1="0" x2="1">
    <stop offset="0" stop-color="#C3462F"/><stop offset="0.26" stop-color="#E2A93A"/><stop offset="0.5" stop-color="#5E9A4E"/>
    <stop offset="0.74" stop-color="#2E6FA6"/><stop offset="1" stop-color="#7A4E9C"/></linearGradient></defs>
  <path d="M8 40C60 20 140 16 220 20s150 6 192 14c6 2 6 10 0 12-50 10-120 12-200 10S60 52 14 54C2 54 0 44 8 40z" fill="url(#lg-stroke)"/>
  <path d="M30 34c60-8 120-8 180-6M240 30c50 0 100 4 150 10" stroke="#fff" stroke-opacity="0.25" stroke-width="3" fill="none" stroke-linecap="round"/>
  <path d="M404 30c6 0 10 6 8 10M6 52c-4 0-6-4-4-8" stroke="url(#lg-stroke)" stroke-width="3" fill="none" stroke-linecap="round"/>
</svg>`;

/** Title screen: the logo, Play / Continue, Museum and Creative Studio, a gear for settings, and the easel with the work in progress. */
export class MainMenu {
  readonly root: HTMLDivElement;
  readonly col: HTMLDivElement;
  private playTitle = h('span', { class: 'pb-title' }, 'Play');
  private playSub = h('small', {}, '');
  private studioNote = h('small', {}, '');
  private museumNote = h('small', {}, '');
  readonly easel = h('figure', { class: 'menu-easel', 'aria-hidden': 'true' });
  private studioBtn: HTMLButtonElement;
  private playBtn: HTMLButtonElement;

  constructor(parent: HTMLElement, hooks: MenuHooks) {
    const row = (icon: string, title: string, note: HTMLElement, fn: () => void) =>
      h('button', { class: 'menu-btn', onClick: fn }, svg(icon), h('span', { class: 'mb-text' }, h('b', {}, title), note));
    this.studioBtn = row(ICONS.palette, 'Creative Studio', this.studioNote, () => hooks.studio());
    this.playBtn = h('button', { class: 'play-btn', onClick: () => hooks.play() }, svg(ICONS.play), h('span', { class: 'pb-text' }, this.playTitle, this.playSub));
    this.col = h('div', { class: 'menu-col' },
      h('div', { class: 'logo' },
        h('h1', {}, h('span', { class: 'logo-stroke' }), 'Perfect ', h('em', {}, 'Hue')),
        h('div', { class: 'logo-sub' }, 'Art Restoration')),
      this.playBtn,
      h('nav', { class: 'menu-nav', 'aria-label': 'Main menu' },
        row(ICONS.museum, 'Museum', this.museumNote, () => hooks.museum()),
        this.studioBtn,
        row(ICONS.brush, 'Paint Studio · New', h('small', {}, 'Squeeze, mix and paint freely'), () => hooks.paint())),
    );
    (this.col.querySelector('.logo-stroke') as HTMLElement).innerHTML = LOGO_STROKE;
    const gear = h('button', { class: 'icon-btn gear', 'aria-label': 'Settings', title: 'Settings', onClick: () => hooks.settings() }, kitImg('iconSettings', 'kit-ico'));
    this.root = h('div', { class: 'screen menu-screen' }, this.col, this.easel, gear);
    parent.append(this.root);
  }

  update(i: MenuInfo): void {
    if (i.next) {
      const started = i.nextStatus === 'in-progress' || i.restored > 0;
      this.playTitle.textContent = started ? 'Continue' : 'Play';
      this.playSub.textContent = `${i.next.title}${i.nextStatus === 'in-progress' ? ` · ${i.nextPercent}%` : ''}`;
      this.playBtn.setAttribute('aria-label', `${started ? 'Continue' : 'Play'}: ${i.next.title}`);
      this.easel.innerHTML = '';
      // The painting in its real current state, framed, resting on the kit easel.
      this.easel.append(
        h('div', { class: 'me-stand' }, kitImg('easel', 'easel-img'), artThumb(i.next, i.nextStatus, i.nextPercent, i.nextProgress)),
        h('figcaption', { class: 'me-plaque' }, h('em', {}, i.next.title), h('span', {}, i.next.artist)));
      this.easel.style.display = '';
    } else {
      this.playTitle.textContent = 'Museum';
      this.playSub.textContent = 'Every painting is restored';
      this.playBtn.setAttribute('aria-label', 'Visit the Museum');
      this.easel.style.display = 'none';
    }
    this.museumNote.textContent = `${i.restored} / ${i.total} restored`;
    this.studioNote.textContent = i.studioOpen ? 'Paint your own versions' : 'Opens after your first restoration';
    this.studioBtn.classList.toggle('muted', !i.studioOpen);
  }

  show(on: boolean): void {
    this.root.classList.toggle('show', on);
  }
}
