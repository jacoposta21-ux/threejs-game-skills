import { h, svg, ICONS } from './dom';
import { Modal, confirmDialog } from './Modal';
import type { GameController } from '../core/GameController';
import { mixCached } from '../colors/PigmentMixer';
import { rgbToHex, hexToRgb } from '../colors/ColorMath';
import { nameColor } from '../colors/ColorNaming';
import { fractions, compTotal } from '../core/Liquid';
import { recipeText } from '../colors/ColorCollection';
import { recipeBar } from './CollectionScreen';
import type { ColorEntry } from '../services/SaveManager';

export interface LabHooks {
  save(i: number, name: string): void;
  saved(): ColorEntry[];
  palettes(): { name: string; ids: string[] }[];
  persist(): void;
  mixAgain(e: ColorEntry): void;
}

const rgbText = (hex: string) => hexToRgb(hex).map((v) => Math.round(v * 255)).join(', ');

/**
 * Creative Lab overlay. Dispensers never run out and there is no failure state.
 * Inspect the last touched beaker (HEX/RGB/recipe), save it with a name,
 * build palettes, export them as PNG and re-mix any saved recipe.
 */
export class CreativeLab {
  readonly root: HTMLDivElement;
  private swatch = h('div', { class: 'swatch' });
  private name = h('div', { class: 'lname' });
  private codes = h('div', { class: 'lrec' });
  private rec = h('div', { class: 'lrec' });
  private focus = 5;
  private saveBtn: HTMLButtonElement;
  private emptyBtn: HTMLButtonElement;

  constructor(private parent: HTMLElement, private ctrl: GameController, private hooks: LabHooks) {
    this.saveBtn = h('button', { class: 'btn small primary', onClick: () => this.saveDialog() }, svg(ICONS.save), 'Save');
    this.emptyBtn = h('button', { class: 'icon-btn', 'aria-label': 'Empty beaker', title: 'Empty beaker', onClick: () => this.ctrl.labEmpty(this.focus) }, svg(ICONS.drain));
    this.root = h('div', { class: 'lab-panel panel' },
      this.swatch,
      h('div', { class: 'linfo' }, this.name, this.codes, this.rec),
      this.saveBtn,
      this.emptyBtn,
      h('button', { class: 'icon-btn', 'aria-label': 'Palettes', title: 'Palettes', onClick: () => this.palettes() }, svg(ICONS.palette)),
    );
    this.root.style.display = 'none';
    parent.append(this.root);
  }

  show(on: boolean): void {
    this.root.style.display = on ? '' : 'none';
  }

  get focused(): number {
    return this.focus;
  }

  setFocus(i: number): void {
    if (!this.ctrl.isDispenser(i)) this.focus = i;
    this.refresh();
  }

  refresh(): void {
    const t = this.ctrl.state?.tubes[this.focus];
    if (!t) return;
    const has = compTotal(t.comp) > 0;
    this.saveBtn.disabled = !has;
    this.emptyBtn.disabled = !has;
    const beaker = this.ctrl.state.tubes.slice(0, this.focus + 1).filter((_, k) => !this.ctrl.isDispenser(k)).length;
    if (!has) {
      this.swatch.style.background = 'transparent';
      this.name.textContent = `Beaker ${beaker}`;
      this.codes.textContent = 'Empty';
      this.rec.textContent = 'Drag or tap a pigment, then this beaker';
      return;
    }
    const m = mixCached(t.comp);
    const hex = rgbToHex(m.rgb);
    this.swatch.style.background = hex;
    this.name.textContent = nameColor(m.lab);
    this.codes.textContent = `${hex} · RGB ${rgbText(hex)}`;
    this.rec.textContent = recipeText(fractions(t.comp));
  }

  private saveDialog(): void {
    const t = this.ctrl.state.tubes[this.focus];
    const m = mixCached(t.comp);
    const hex = rgbToHex(m.rgb);
    const modal = new Modal(this.parent, 'Save colour');
    const input = h('input', { type: 'text', placeholder: nameColor(m.lab), maxlength: 40, 'aria-label': 'Colour name' }) as HTMLInputElement;
    const commit = () => {
      this.hooks.save(this.focus, input.value.trim());
      modal.close();
    };
    input.addEventListener('keydown', (e) => e.key === 'Enter' && commit());
    modal.card.append(
      h('div', { class: 'detail-head' }, h('div', { class: 'swatch', style: `background:${hex}` }), h('div', { class: 'kv' },
        h('span', {}, 'HEX'), h('span', { class: 'mono' }, hex),
        h('span', {}, 'RGB'), h('span', { class: 'mono' }, rgbText(hex)),
        h('span', {}, 'Recipe'), h('span', {}, recipeText(fractions(t.comp))),
      )),
      recipeBar(fractions(t.comp)),
      input,
      h('div', { class: 'modal-actions' }, h('button', { class: 'btn primary', onClick: commit }, svg(ICONS.save), 'Save colour')),
    );
    modal.onClose = () => setTimeout(() => modal.destroy(), 300);
    modal.open();
  }

  /** Saved colours and named palettes: re-mix, group, export. */
  palettes(): void {
    const modal = new Modal(this.parent, 'Palettes');
    const tabs = h('div', { class: 'filter-chips' });
    const list = h('div', { class: 'scrollable', style: 'max-height:52vh;padding-right:4px' });
    const actions = h('div', { class: 'modal-actions' });
    let current = -1; // -1 = all saved colours
    const render = () => {
      const saved = this.hooks.saved();
      const pals = this.hooks.palettes();
      if (current >= pals.length) current = -1;
      tabs.innerHTML = '';
      tabs.append(h('button', { 'aria-pressed': String(current === -1), onClick: () => { current = -1; render(); } }, `Saved ${saved.length}`));
      pals.forEach((p, k) => tabs.append(h('button', { 'aria-pressed': String(current === k), onClick: () => { current = k; render(); } }, `${p.name} ${p.ids.length}`)));
      tabs.append(h('button', { onClick: () => this.newPalette(() => { current = this.hooks.palettes().length - 1; render(); }) }, '+ New palette'));
      list.innerHTML = '';
      const pal = current >= 0 ? pals[current] : null;
      if (!saved.length) list.append(h('div', { class: 'empty-note' }, 'Save colours from your beakers, then group them into palettes.'));
      for (const e of saved) {
        const inPal = pal ? pal.ids.includes(e.id) : false;
        list.append(h('div', { class: 'palette-row' },
          h('div', { class: 'swatch', style: `background:${e.hex}` }),
          h('div', {}, h('b', {}, e.customName ?? e.name), h('small', {}, `${e.hex} · RGB ${rgbText(e.hex)}`), h('small', { style: 'display:block;font-family:var(--sans)' }, recipeText(e.recipe))),
          h('div', { style: 'display:flex;gap:6px' },
            pal ? h('button', { class: 'btn small', 'aria-pressed': String(inPal), onClick: () => {
              if (inPal) pal.ids.splice(pal.ids.indexOf(e.id), 1);
              else if (pal.ids.length < 24) pal.ids.push(e.id);
              this.hooks.persist();
              render();
            } }, inPal ? svg(ICONS.check) : null, inPal ? 'In palette' : 'Add') : null,
            h('button', { class: 'icon-btn', 'aria-label': `Mix ${e.customName ?? e.name} again`, title: 'Mix again', onClick: () => { modal.close(); this.hooks.mixAgain(e); } }, svg(ICONS.refill)),
          ),
        ));
      }
      actions.innerHTML = '';
      const members = pal ? saved.filter((e) => pal.ids.includes(e.id)) : saved;
      if (pal) actions.append(h('button', { class: 'btn small', onClick: () => confirmDialog(this.parent, `Delete “${pal.name}”?`, 'The colours stay saved.', 'Delete', () => { pals.splice(current, 1); current = -1; this.hooks.persist(); render(); }) }, 'Delete palette'));
      const exp = h('button', { class: 'btn small primary', onClick: () => exportPalettePng(pal?.name ?? 'My colours', members) }, svg(ICONS.download), 'Export PNG');
      exp.disabled = members.length === 0;
      actions.append(exp);
    };
    modal.card.append(tabs, list, actions);
    modal.onClose = () => setTimeout(() => modal.destroy(), 300);
    render();
    modal.open();
  }

  private newPalette(done: () => void): void {
    const m = new Modal(this.parent, 'New palette');
    const input = h('input', { type: 'text', placeholder: 'Palette name', maxlength: 40, 'aria-label': 'Palette name' }) as HTMLInputElement;
    const ok = () => {
      this.hooks.palettes().push({ name: input.value.trim() || `Palette ${this.hooks.palettes().length + 1}`, ids: [] });
      this.hooks.persist();
      m.close();
      done();
    };
    input.addEventListener('keydown', (e) => e.key === 'Enter' && ok());
    m.card.append(input, h('div', { class: 'modal-actions' }, h('button', { class: 'btn primary', onClick: ok }, 'Create')));
    m.onClose = () => setTimeout(() => m.destroy(), 300);
    m.open();
  }
}

/** Render a palette card (swatches + names + HEX/RGB + recipe) to PNG and download it. */
export function exportPalettePng(title: string, entries: ColorEntry[]): string | null {
  if (!entries.length) return null;
  const cols = Math.min(4, entries.length);
  const rows = Math.ceil(entries.length / cols);
  const cw = 300, ch = 330, pad = 48, head = 120;
  const c = document.createElement('canvas');
  c.width = pad * 2 + cols * cw;
  c.height = head + pad + rows * ch;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#F6F2EB';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#2A2622';
  g.font = '500 44px Georgia, "Times New Roman", serif';
  g.fillText(title, pad, 78);
  g.font = '400 18px system-ui, sans-serif';
  g.fillStyle = '#6E665D';
  g.textAlign = 'right';
  g.fillText('Perfect Hue', c.width - pad, 78);
  g.textAlign = 'left';
  entries.forEach((e, k) => {
    const x = pad + (k % cols) * cw, y = head + Math.floor(k / cols) * ch;
    g.fillStyle = '#FFFFFF';
    g.fillRect(x, y, cw - 24, ch - 30);
    g.fillStyle = e.hex;
    g.fillRect(x, y, cw - 24, 190);
    g.fillStyle = '#2A2622';
    g.font = '600 20px system-ui, sans-serif';
    g.fillText((e.customName ?? e.name).slice(0, 24), x + 14, y + 222);
    g.font = '400 15px ui-monospace, Menlo, monospace';
    g.fillStyle = '#4A443E';
    g.fillText(`${e.hex}   RGB ${rgbText(e.hex)}`, x + 14, y + 248);
    g.font = '400 14px system-ui, sans-serif';
    g.fillStyle = '#6E665D';
    g.fillText(recipeText(e.recipe).slice(0, 34), x + 14, y + 274);
  });
  const url = c.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = `${title.replace(/[^\w-]+/g, '-').toLowerCase() || 'palette'}.png`;
  document.body.append(a);
  a.click();
  a.remove();
  return url;
}
