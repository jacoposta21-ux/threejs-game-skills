import { h, svg, ICONS } from './dom';
import { Modal } from './Modal';
import type { ColorEntry } from '../services/SaveManager';
import { CATEGORY_LABELS, type ColorCategory } from '../colors/ColorNaming';
import { recipeText } from '../colors/ColorCollection';
import { PIGMENTS } from '../colors/Pigments';
import { mixPigments } from '../colors/PigmentMixer';
import { rgbToHex } from '../colors/ColorMath';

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

/** Colour encyclopedia: categories, bottles, details, rename, favourites. */
export class CollectionScreen {
  readonly root: HTMLDivElement;
  private chips = h('div', { class: 'filter-chips' });
  private grid = h('div', { class: 'bottle-grid' });
  private count = h('span', { style: 'font-weight:800;color:var(--ink-soft)' });
  private filter: ColorCategory | 'all' | 'fav' = 'all';
  private entries: ColorEntry[] = [];

  constructor(private parent: HTMLElement, onBack: () => void, private onChange: () => void) {
    this.root = h('div', { class: 'screen dim' },
      h('div', { class: 'screen-header' }, h('button', { class: 'icon-btn', 'aria-label': 'Back', onClick: () => onBack() }, svg(ICONS.back)), h('h2', {}, 'Colour Collection'), this.count),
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
    const cats: [typeof this.filter, string][] = [['all', 'All'], ['fav', '♥ Favourites'], ...(Object.entries(CATEGORY_LABELS) as [ColorCategory, string][])];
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
    for (const e of [...list].sort((a, b) => a.lab[0] - b.lab[0] || a.hex.localeCompare(b.hex)).reverse()) {
      this.grid.append(h('button', { class: 'bottle panel', 'aria-label': e.customName ?? e.name, onClick: () => this.detail(e) },
        h('div', { class: 'vial', style: `--c:${e.hex}` }),
        h('span', { class: 'bname' }, (e.favorite ? '♥ ' : '') + (e.customName ?? e.name))));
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
        h('span', {}, 'HEX'), h('span', {}, e.hex),
        h('span', {}, 'Type'), h('span', {}, CATEGORY_LABELS[e.category as ColorCategory] ?? e.category),
        h('span', {}, 'Found'), h('span', {}, new Date(e.date).toLocaleDateString()),
      )),
      h('div', { style: 'font-weight:800' }, 'Recipe'),
      recipeBar(e.recipe),
      h('div', { style: 'font-weight:800;color:var(--ink-soft);font-size:.9rem' }, recipeText(e.recipe)),
      nameInput,
      h('div', { class: 'modal-actions' }, fav, h('button', { class: 'btn primary small', onClick: () => { e.customName = nameInput.value.trim() || undefined; this.onChange(); m.close(); } }, svg(ICONS.save), 'Save name')),
    );
    m.onClose = () => {
      setTimeout(() => m.destroy(), 300);
      this.render();
    };
    m.open();
  }
}
