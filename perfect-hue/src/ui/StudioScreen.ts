import { h, svg, ICONS } from './dom';
import { confirmDialog } from './Modal';
import type { ArtworkDef } from '../art/ArtworkTypes';
import { ARTWORKS, artworkById } from '../art/ArtworkDB';
import { isComplete, type ArtProgress } from '../art/Progression';
import { artThumb } from './MuseumScreen';
import type { Creation } from '../services/SaveManager';

export interface StudioHooks {
  back(): void;
  open(a: ArtworkDef, creation: Creation | null): void;
  remove(c: Creation): void;
}

/** Creative Studio hub: restored works to reinterpret, and saved versions (kept apart from faithful restorations). */
export class StudioScreen {
  readonly root: HTMLDivElement;
  private body = h('div', { class: 'museum-body scrollable' });

  constructor(parent: HTMLElement, private hooks: StudioHooks) {
    this.root = h('div', { class: 'screen museum studio-screen', role: 'region', 'aria-label': 'Creative Studio' },
      h('header', { class: 'screen-head' },
        h('button', { class: 'icon-btn', 'aria-label': 'Back', onClick: () => hooks.back() }, svg(ICONS.back)),
        h('h1', {}, 'Creative Studio')),
      this.body);
    parent.append(this.root);
  }

  open(progress: Record<string, ArtProgress>, creations: Creation[]): void {
    this.body.innerHTML = '';
    const done = ARTWORKS.filter((a) => isComplete(a, progress[a.id]));
    this.body.append(h('p', { class: 'studio-intro' }, 'Choose any colour group of a restored painting and give it a colour of your own. The brushwork, light and shade stay the artist’s. Your versions are saved here, separate from the faithful restorations.'));
    if (!done.length) {
      this.body.append(h('div', { class: 'empty-note' }, 'Restore your first painting to open the Studio.'));
    } else {
      const wall = h('div', { class: 'wall' });
      for (const a of done) {
        wall.append(h('button', { class: 'art-card st-restored', 'aria-label': `Reinterpret ${a.title}`, onClick: () => this.hooks.open(a, null) },
          artThumb(a, 'restored', 100),
          h('div', { class: 'art-card-text' }, h('div', { class: 'ac-title' }, a.title), h('div', { class: 'ac-sub' }, `${a.artist} · ${a.year}`), h('div', { class: 'ac-badge' }, svg(ICONS.palette), 'New version'))));
      }
      this.body.append(h('section', { class: 'hall' }, h('div', { class: 'hall-head' }, h('h2', {}, 'Restored works')), wall));
    }
    if (creations.length) {
      const list = h('div', { class: 'creations' });
      for (const c of [...creations].reverse()) {
        const a = artworkById(c.art);
        if (!a) continue;
        const sw = h('span', { class: 'cr-swatches' }, ...Object.values(c.tints).slice(0, 8).map((hex) => h('i', { style: `background:${hex}` })));
        list.append(h('div', { class: 'creation' },
          h('button', { class: 'cr-open', onClick: () => this.hooks.open(a, c) }, h('b', {}, c.name), h('small', {}, `${a.title} · ${new Date(c.date).toLocaleDateString()}`), sw),
          h('button', { class: 'icon-btn', 'aria-label': `Delete ${c.name}`, title: 'Delete', onClick: () => confirmDialog(this.root, 'Delete this version?', `“${c.name}” will be removed. The restored painting is not affected.`, 'Delete', () => {
            this.hooks.remove(c);
          }) }, svg(ICONS.trash))));
      }
      this.body.append(h('section', { class: 'hall' }, h('div', { class: 'hall-head' }, h('h2', {}, 'Your versions'), h('span', { class: 'meta' }, String(creations.length))), list));
    }
    this.root.classList.add('show');
  }

  close(): void {
    this.root.classList.remove('show');
  }
}
