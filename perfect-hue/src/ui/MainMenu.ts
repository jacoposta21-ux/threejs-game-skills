import { h, svg, ICONS } from './dom';
import type { ArtworkDef } from '../art/ArtworkTypes';
import { artThumb } from './MuseumScreen';
import type { ArtStatus } from '../art/Progression';

export interface MenuHooks {
  play(): void;
  museum(): void;
  studio(): void;
  settings(): void;
}

export interface MenuInfo {
  next: ArtworkDef | null;
  nextStatus: ArtStatus;
  nextPercent: number;
  restored: number;
  total: number;
  studioOpen: boolean;
}

/** Title screen: Continue Restoration first, then Museum, Creative Studio and Settings. */
export class MainMenu {
  readonly root: HTMLDivElement;
  readonly col: HTMLDivElement;
  private contLabel = h('small', {}, '');
  private contTitle = h('span', {}, 'Continue Restoration');
  private studioNote = h('small', {}, '');
  private museumNote = h('small', {}, '');
  readonly easel = h('figure', { class: 'menu-easel', 'aria-hidden': 'true' });
  private studioBtn: HTMLButtonElement;

  constructor(parent: HTMLElement, hooks: MenuHooks) {
    const row = (icon: string, title: string, note: HTMLElement, fn: () => void) =>
      h('button', { class: 'mode-row', onClick: fn }, svg(icon), h('span', {}, h('b', {}, title), note), svg(ICONS.next, 'icon chev'));
    this.studioBtn = row(ICONS.palette, 'Creative Studio', this.studioNote, () => hooks.studio());
    this.col = h('div', { class: 'menu-col' },
      h('div', { class: 'brand' },
        h('div', { class: 'eyebrow' }, 'Perfect Hue'),
        h('h1', {}, 'Art ', h('em', {}, 'Restoration')),
        h('div', { class: 'tag' }, 'Mix the pigments. Bring masterpieces back to colour.')),
      h('button', { class: 'continue', onClick: () => hooks.play() }, h('span', {}, this.contTitle, this.contLabel), svg(ICONS.play)),
      h('nav', { class: 'mode-list', 'aria-label': 'Main menu' },
        row(ICONS.museum, 'Museum', this.museumNote, () => hooks.museum()),
        this.studioBtn,
        row(ICONS.settings, 'Settings', h('small', {}, 'Sound, accessibility, graphics'), () => hooks.settings())),
    );
    this.root = h('div', { class: 'screen menu-screen' }, this.col, this.easel);
    parent.append(this.root);
  }

  update(i: MenuInfo): void {
    if (i.next) {
      this.contTitle.textContent = i.nextStatus === 'in-progress' ? 'Continue Restoration' : i.restored === 0 ? 'Begin Restoration' : 'Continue Restoration';
      this.contLabel.textContent = `${i.next.title} · ${i.next.artist}${i.nextStatus === 'in-progress' ? ` · ${i.nextPercent}%` : ''}`;
      this.easel.innerHTML = '';
      this.easel.append(artThumb(i.next, i.nextStatus, i.nextPercent), h('figcaption', {}, h('em', {}, i.next.title), h('span', {}, `${i.next.artist}, ${i.next.year}`)));
      this.easel.style.display = '';
    } else {
      this.contTitle.textContent = 'Visit the Museum';
      this.contLabel.textContent = 'Every painting is restored';
      this.easel.style.display = 'none';
    }
    this.museumNote.textContent = `${i.restored} of ${i.total} paintings restored`;
    this.studioNote.textContent = i.studioOpen ? 'Reinterpret the works you restored' : 'Opens after your first restoration';
    this.studioBtn.classList.toggle('muted', !i.studioOpen);
  }

  show(on: boolean): void {
    this.root.classList.toggle('show', on);
  }
}
