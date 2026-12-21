import { h, svg, ICONS } from './dom';
import { Modal } from './Modal';
import type { GameController } from '../core/GameController';
import { mixCached } from '../colors/PigmentMixer';
import { rgbToHex } from '../colors/ColorMath';
import { nameColor } from '../colors/ColorNaming';
import { fractions, compTotal } from '../core/Liquid';
import { recipeText } from '../colors/ColorCollection';
import { recipeBar } from './CollectionScreen';

/**
 * Creative Lab overlay. Dispensers never run out, there is no failure state.
 * Inspect the last touched beaker, save it to the palette with a custom name,
 * or empty it.
 */
export class CreativeLab {
  readonly root: HTMLDivElement;
  private swatch = h('div', { class: 'swatch' });
  private name = h('div', { class: 'lname' });
  private rec = h('div', { class: 'lrec' });
  private focus = 5;
  private saveBtn: HTMLButtonElement;
  private emptyBtn: HTMLButtonElement;

  constructor(private parent: HTMLElement, private ctrl: GameController, private hooks: { save(i: number, name: string): void; palette(): void }) {
    this.saveBtn = h('button', { class: 'btn small primary', onClick: () => this.saveDialog() }, svg(ICONS.save), 'Save');
    this.emptyBtn = h('button', { class: 'icon-btn', 'aria-label': 'Empty beaker', title: 'Empty beaker', onClick: () => this.ctrl.labEmpty(this.focus) }, svg(ICONS.drain));
    this.root = h('div', { class: 'lab-panel panel' },
      this.swatch,
      h('div', { class: 'linfo' }, this.name, this.rec),
      this.saveBtn,
      this.emptyBtn,
      h('button', { class: 'icon-btn', 'aria-label': 'My palette', title: 'My palette', onClick: () => hooks.palette() }, svg(ICONS.palette)),
    );
    this.root.style.display = 'none';
    parent.append(this.root);
  }

  show(on: boolean): void {
    this.root.style.display = on ? '' : 'none';
  }

  setFocus(i: number): void {
    if (i >= 5) this.focus = i;
    this.refresh();
  }

  refresh(): void {
    const t = this.ctrl.state?.tubes[this.focus];
    if (!t) return;
    const has = compTotal(t.comp) > 0;
    this.saveBtn.disabled = !has;
    this.emptyBtn.disabled = !has;
    if (!has) {
      this.swatch.style.background = 'transparent';
      this.name.textContent = `Beaker ${this.focus - 4}`;
      this.rec.textContent = 'Pour pigments in to mix';
      return;
    }
    const m = mixCached(t.comp);
    this.swatch.style.background = rgbToHex(m.rgb);
    this.name.textContent = `${nameColor(m.lab)} · ${rgbToHex(m.rgb)}`;
    this.rec.textContent = recipeText(fractions(t.comp));
  }

  private saveDialog(): void {
    const t = this.ctrl.state.tubes[this.focus];
    const m = mixCached(t.comp);
    const modal = new Modal(this.parent, 'Save colour');
    const input = h('input', { type: 'text', placeholder: nameColor(m.lab), maxlength: 40, 'aria-label': 'Colour name' }) as HTMLInputElement;
    modal.card.append(
      h('div', { class: 'detail-head' }, h('div', { class: 'swatch', style: `background:${rgbToHex(m.rgb)}` }), h('div', { style: 'font-weight:800' }, rgbToHex(m.rgb), h('div', { style: 'color:var(--ink-soft);font-size:.85rem' }, recipeText(fractions(t.comp))))),
      recipeBar(fractions(t.comp)),
      input,
      h('div', { class: 'modal-actions' }, h('button', { class: 'btn primary', onClick: () => { this.hooks.save(this.focus, input.value.trim()); modal.close(); } }, svg(ICONS.save), 'Save to palette')),
    );
    modal.onClose = () => setTimeout(() => modal.destroy(), 300);
    modal.open();
  }
}
