import { h, svg, ICONS } from './dom';
import { SLOT_ITEMS, SLOT_LABELS, GLASS_ITEMS, SUPPORT_ITEMS, themeById, type CosmeticSlot } from '../services/Cosmetics';

const STROKE = 'fill="none" stroke="%236E665D" stroke-width="2.2" stroke-linejoin="round"';
const SHAPE_SVG: Record<string, string> = {
  classic: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 100"><path ${STROKE} d="M12 6h16M13 6v76a7 7 0 0 0 14 0V6"/><path fill="%23C8372D" d="M14 50h12v32a6 6 0 0 1-12 0z"/></svg>`,
  slim: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 100"><path ${STROKE} d="M14 6h12M15 6v80a5 5 0 0 0 10 0V6"/><path fill="%231F4FA0" d="M16 46h8v40a4 4 0 0 1-8 0z"/></svg>`,
  round: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 100"><path ${STROKE} d="M14 6h12M16 6v44a14 14 0 1 0 8 0V6"/><path fill="%23E8B21C" d="M9 66a11 11 0 0 0 22 0z"/></svg>`,
  beaker: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 100"><path ${STROKE} d="M8 10h44M11 10v76a4 4 0 0 0 4 4h30a4 4 0 0 0 4-4V10"/><path fill="%23D9822B" d="M12 56h36v30a3 3 0 0 1-3 3H15a3 3 0 0 1-3-3z"/></svg>`,
};
const AMBIENT_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 30"><path fill="none" stroke="%236E665D" stroke-width="2" stroke-linecap="round" d="M2 15h4M10 9v12M16 4v22M22 11v8M28 6v18M34 12v6M40 8v14M46 13v4M52 10v10M58 15h0"/></svg>`;

/** Aesthetic unlocks (environments, surfaces, glassware…), earned by total stars; nothing is spent. */
export class CustomizeScreen {
  readonly root: HTMLDivElement;
  private tabs = h('div', { class: 'chapter-tabs' });
  private grid = h('div', { class: 'shop-grid' });
  private slot: CosmeticSlot = 'theme';
  private starsEl = h('span', { style: 'font-weight:800;color:var(--ink-soft)' });
  private stars = 0;
  private selected: Record<string, string> = {};
  dark = false;

  constructor(parent: HTMLElement, onBack: () => void, private onSelect: (slot: CosmeticSlot, id: string) => void) {
    this.root = h('div', { class: 'screen dim' },
      h('div', { class: 'screen-header' }, h('button', { class: 'icon-btn', 'aria-label': 'Back', onClick: () => onBack() }, svg(ICONS.back)), h('h2', {}, 'Studio'), this.starsEl),
      this.tabs,
      h('div', { class: 'scrollable', style: 'width:100%;display:flex;justify-content:center;flex:1' }, this.grid),
    );
    parent.append(this.root);
  }

  open(stars: number, selected: Record<string, string>): void {
    this.stars = stars;
    this.selected = selected;
    this.render();
    this.root.classList.add('show');
  }

  close(): void {
    this.root.classList.remove('show');
  }

  /** Small, honest previews drawn from the item's real parameters. */
  private preview(slot: CosmeticSlot, id: string): string {
    if (slot === 'theme') {
      const p = themeById(id)[this.dark ? 'dark' : 'light'];
      return `background: radial-gradient(ellipse 60% 70% at 50% 35%, ${p.wall}, ${p.wallLow}); box-shadow: inset 0 -16px 0 ${p.surface2}, inset 0 0 0 1px rgba(0,0,0,.06)`;
    }
    if (slot === 'support') {
      const s = SUPPORT_ITEMS.find((x) => x.id === id)!;
      const grain = s.grain === 1 ? `repeating-linear-gradient(90deg, rgba(0,0,0,.05) 0 2px, transparent 2px 9px),` : s.grain === 2 ? `radial-gradient(ellipse 40% 12% at 30% 60%, rgba(120,120,120,.18), transparent),` : s.grain === 3 ? `repeating-linear-gradient(90deg, rgba(255,255,255,.18) 0 1px, transparent 1px 3px),` : '';
      return `background: ${grain} linear-gradient(180deg, transparent 0 46%, ${s.top} 46% 74%, ${s.front} 74%), var(--wall)`;
    }
    if (slot === 'glass') {
      const g = GLASS_ITEMS.find((x) => x.id === id)!;
      const tint = g.tintMix ? 'rgba(190,120,40,.35)' : g.smoke ? 'rgba(40,40,44,.35)' : g.frost ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.18)';
      return `background: linear-gradient(90deg, transparent 30%, ${tint} 30% 70%, transparent 70%), linear-gradient(90deg, transparent 33%, rgba(255,255,255,.7) 33% 35%, transparent 35%), var(--surface-2)`;
    }
    if (slot === 'mixing') {
      const swirl: Record<string, string> = {
        silk: 'radial-gradient(ellipse 70% 30% at 40% 45%, #C8372D 0 30%, transparent 60%), radial-gradient(ellipse 50% 60% at 60% 60%, #E8B21C, #F0A22A)',
        marble: 'repeating-linear-gradient(115deg, #1F4FA0 0 3px, #F2EEE6 3px 7px, #1F4FA0 7px 9px, #E8E2D6 9px 16px)',
        bloom: 'radial-gradient(circle at 40% 40%, #242424 0 8%, rgba(36,36,36,.45) 18%, transparent 36%), radial-gradient(circle at 62% 62%, #3a3a3a 0 6%, transparent 28%), #E6D9C3',
      };
      return `background: ${swirl[id] ?? 'var(--surface-2)'}`;
    }
    if (slot === 'shape') return `background: var(--surface-2) center/auto 80% no-repeat url("data:image/svg+xml,${encodeURIComponent(SHAPE_SVG[id] ?? SHAPE_SVG.classic)}")`;
    return `background: var(--surface-2) center/auto 56% no-repeat url("data:image/svg+xml,${encodeURIComponent(AMBIENT_SVG)}")`;
  }

  private render(): void {
    this.starsEl.textContent = `${this.stars} stars`;
    this.tabs.innerHTML = '';
    for (const s of Object.keys(SLOT_LABELS) as CosmeticSlot[]) {
      this.tabs.append(h('button', { 'aria-pressed': String(s === this.slot), onClick: () => { this.slot = s; this.render(); } }, SLOT_LABELS[s]));
    }
    this.grid.innerHTML = '';
    for (const item of SLOT_ITEMS[this.slot]) {
      const locked = this.stars < item.cost;
      const sel = this.selected[this.slot] === item.id;
      this.grid.append(h('button', {
        class: `shop-item panel${locked ? ' locked' : ''}${sel ? ' selected' : ''}`,
        'aria-label': `${item.name}${locked ? `, needs ${item.cost} stars` : sel ? ', selected' : ''}`,
        disabled: locked,
        onClick: () => { this.onSelect(this.slot, item.id); this.selected[this.slot] = item.id; this.render(); },
      },
        h('div', { class: 'preview', style: this.preview(this.slot, item.id) }),
        h('span', { class: 'iname' }, item.name),
        h('span', { class: 'cost' }, locked ? svg(ICONS.lock) : sel ? svg(ICONS.check) : null, locked ? `${item.cost} ` : sel ? 'Selected' : item.cost ? 'Unlocked' : 'Free', locked ? svg(ICONS.star, 'star') : null),
      ));
    }
  }
}
