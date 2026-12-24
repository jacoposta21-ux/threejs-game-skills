import { h, svg, ICONS } from './dom';
import type { ArtworkDef } from '../art/ArtworkTypes';
import { artworkById } from '../art/ArtworkDB';
import { fidelityOf, type ArtProgress } from '../art/Progression';
import { formatAccuracy } from '../colors/ColorAccuracy';
import { artThumb } from './MuseumScreen';
import type { Creation } from '../services/SaveManager';

export interface VersionsHooks {
  back(): void;
  /** Open the page of a work, where its versions are viewed and edited. */
  open(a: ArtworkDef): void;
  play(): void;
}

/** Every version the player has saved, newest first, whatever the painting and the colours. */
export class VersionsScreen {
  readonly root: HTMLDivElement;
  private body = h('div', { class: 'museum-body scrollable' });
  private count = h('span', { class: 'meta' });

  constructor(parent: HTMLElement, private hooks: VersionsHooks) {
    this.root = h('div', { class: 'screen museum versions-screen', role: 'region', 'aria-label': 'My Versions' },
      h('header', { class: 'screen-head' },
        h('button', { class: 'icon-btn', 'aria-label': 'Back', onClick: () => hooks.back() }, svg(ICONS.back)),
        h('h1', {}, 'My Versions'), h('span', { class: 'grow' }), this.count),
      this.body);
    parent.append(this.root);
  }

  open(_progress: Record<string, ArtProgress>, creations: Creation[]): void {
    this.count.textContent = `${creations.length} saved`;
    this.body.replaceChildren();
    if (!creations.length) {
      this.body.append(h('div', { class: 'empty-note' }, h('p', {}, 'Finish a painting and save it to the museum: it will hang here, in your own colours.'), h('button', { class: 'btn primary', onClick: () => this.hooks.play() }, svg(ICONS.brush), 'Paint')));
    } else {
      const wall = h('div', { class: 'wall many' });
      for (const c of [...creations].sort((x, y) => y.date.localeCompare(x.date))) {
        const a = artworkById(c.art);
        if (!a) continue;
        const thumb = artThumb(a, 'completed', c.tints);
        thumb.querySelector('.seal')?.remove();
        const full = Object.fromEntries(a.groups.map((g, i) => [String(i), c.tints[String(i)] ?? g.original]));
        wall.append(h('button', { class: 'art-card st-completed', 'aria-label': `${c.name}, ${a.title}`, onClick: () => this.hooks.open(a) }, thumb,
          h('div', { class: 'art-card-text' }, h('div', { class: 'ac-title' }, c.name), h('div', { class: 'ac-sub' }, a.title),
            h('div', { class: 'pl-foot' }, h('span', { class: 'ac-badge b-completed' }, `Fidelity ${formatAccuracy(fidelityOf(a, full).total)}`)))));
      }
      this.body.append(h('section', { class: 'hall gallery-hall tone-1' }, wall));
    }
    this.root.classList.add('show');
    this.body.scrollTop = 0;
  }

  close(): void {
    this.root.classList.remove('show');
  }
}
