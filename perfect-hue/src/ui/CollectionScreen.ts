import { h, svg, ICONS } from './dom';
import { Modal } from './Modal';
import type { ColorEntry } from '../services/SaveManager';
import { CATEGORY_LABELS, type ColorCategory } from '../colors/ColorNaming';
import { recipeText } from '../colors/ColorCollection';
import { PIGMENTS } from '../colors/Pigments';
import { mixPigments } from '../colors/PigmentMixer';
import { rgbToHex, hexToRgb } from '../colors/ColorMath';

const SOURCE_LABEL: Record<string, string> = { campaign: 'Campaign', endless: 'Endless', daily: 'Daily', lab: 'Creative Lab', world: 'Color the World' };

const PURE_HEX = PIGMENTS.map((p) => {
  const a = [0, 0, 0, 0, 0];
  a[p.id] = 1;
  return rgbToHex(mixPigments(a).rgb);
});

export function recipeBar(recipe: number[]): HTMLElement {
  const bar = h('div', { class: 'recipe-bar' });
  recipe.forEach((v, i) => v > 0.001 && bar.append(h('span', { style: `width:${v * 100}%;background:${PURE_HEX[i]}`, title: PIGMENTS[i].name })));
  return bar;
}

/** Swatch book of every colour discovered: categories, details, rename, favourites, remix in the Lab. */
export class CollectionScreen {
  readonly root: HTMLDivElement;
  private chips = h('div', { class: 'filter-chips' });
  private grid = h('div', { class: 'chip-grid' });
  private count = h('span', { class: 'meta' });
  private filter: ColorCategory | 'all' | 'fav' = 'all';
  private entries: ColorEntry[] = [];

  constructor(private parent: HTMLElement, onBack: () => void, private onChange: () => void, private onMix: (e: ColorEntry) => void) {
    this.root = h('div', { class: 'screen dim' },
      h('div', { class: 'screen-header' }, h('button', { class: 'icon-btn', 'aria-label': 'Back', onClick: () => onBack() }, svg(ICONS.back)), h('h2', {}, 'Collection'), this.count),
      this.chips,
      h('div', { class: 'scrollable', style: 'width:100%;display:flex;justify-content:center;flex:1' }, this.grid),
    );
    parent.append(this.root);
  }

  open(entries: ColorEntry[]): void {
    this.entries = entries;
    this.render();
    this.root.classList.add('show');
  }

  close(): void {
    this.root.classList.remove('show');
  }

  private render(): void {
    this.count.textContent = `${this.entries.length} discovered`;
    this.chips.innerHTML = '';
    const cats: [typeof this.filter, string][] = [['all', 'All'], ['fav', 'Favourites'], ...(Object.entries(CATEGORY_LABELS) as [ColorCategory, string][])];
    for (const [k, label] of cats) {
      const n = k === 'all' ? this.entries.length : k === 'fav' ? this.entries.filter((e) => e.favorite).length : this.entries.filter((e) => e.category === k).length;
      this.chips.append(h('button', { 'aria-pressed': String(this.filter === k), onClick: () => { this.filter = k; this.render(); } }, `${label} ${n}`));
    }
    this.grid.innerHTML = '';
    const list = this.entries.filter((e) => this.filter === 'all' || (this.filter === 'fav' ? e.favorite : e.category === this.filter));
    if (!list.length) {
      this.grid.append(h('div', { class: 'empty-note', style: 'grid-column:1/-1' }, this.entries.length ? 'No colours here yet.' : 'Pour and mix to discover new colours. Each distinct shade you create joins your collection.'));
      return;
    }
    // Swatch-book order: neutrals first, then hue families, light to dark within each.
    const key = (e: ColorEntry) => {
      const c = Math.hypot(e.lab[1], e.lab[2]);
      const hue = (Math.atan2(e.lab[2], e.lab[1]) * 180) / Math.PI + 360;
      return c < 8 ? -1 : Math.floor(((hue + 20) % 360) / 30);
    };
    for (const e of [...list].sort((a, b) => key(a) - key(b) || b.lab[0] - a.lab[0])) {
      this.grid.append(h('button', { class: 'chip-card', 'aria-label': `${e.customName ?? e.name}, ${e.hex}`, onClick: () => this.detail(e) },
        h('div', { class: 'block', style: `background:${e.hex}` }),
        h('div', { class: 'meta' }, h('span', { class: 'cname' }, (e.favorite ? '♥ ' : '') + (e.customName ?? e.name)), h('span', { class: 'chex' }, e.hex))));
    }
  }

  private detail(e: ColorEntry): void {
    const m = new Modal(this.parent, e.customName ?? e.name);
    const nameInput = h('input', { type: 'text', value: e.customName ?? '', placeholder: e.name, maxlength: 40, 'aria-label': 'Custom name' }) as HTMLInputElement;
    const fav = h('button', { class: 'btn small' }, svg(ICONS.heart), e.favorite ? 'Favourite' : 'Add to favourites');
    fav.addEventListener('click', () => {
      e.favorite = !e.favorite;
      fav.lastChild!.textContent = e.favorite ? 'Favourite' : 'Add to favourites';
      this.onChange();
    });
    m.card.append(
      h('div', { class: 'detail-head' }, h('div', { class: 'swatch', style: `background:${e.hex}` }), h('div', { class: 'kv' },
        h('span', {}, 'HEX'), h('span', { class: 'mono' }, e.hex),
        h('span', {}, 'RGB'), h('span', { class: 'mono' }, hexToRgb(e.hex).map((v) => Math.round(v * 255)).join(', ')),
        h('span', {}, 'Type'), h('span', {}, CATEGORY_LABELS[e.category as ColorCategory] ?? e.category),
        h('span', {}, 'Found'), h('span', {}, `${new Date(e.date).toLocaleDateString()} · ${SOURCE_LABEL[e.source] ?? e.source}`),
      )),
      h('div', { class: 'sub-h' }, 'Recipe'),
      recipeBar(e.recipe),
      h('div', { class: 'recipe-text' }, recipeText(e.recipe)),
      nameInput,
      h('div', { class: 'modal-actions' }, fav, h('button', { class: 'btn small', onClick: () => { m.close(); this.onMix(e); } }, svg(ICONS.flask), 'Mix in Lab'), h('button', { class: 'btn primary small', onClick: () => { e.customName = nameInput.value.trim() || undefined; this.onChange(); m.close(); } }, svg(ICONS.save), 'Save name')),
    );
    m.onClose = () => {
      setTimeout(() => m.destroy(), 300);
      this.render();
    };
    m.open();
  }
}
