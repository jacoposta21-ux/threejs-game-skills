import { h, svg, ICONS } from './dom';
import { SLOT_ITEMS, SLOT_LABELS, THEMES, GLASS_ITEMS, type CosmeticSlot } from '../services/Cosmetics';

/** Cosmetic unlocks: earned by total stars (thresholds, nothing is spent). */
export class CustomizeScreen {
  readonly root: HTMLDivElement;
  private tabs = h('div', { class: 'chapter-tabs' });
  private grid = h('div', { class: 'shop-grid' });
  private slot: CosmeticSlot = 'theme';
  private starsEl = h('span', { style: 'font-weight:800;color:var(--ink-soft)' });
  private stars = 0;
  private selected: Record<string, string> = {};

  constructor(parent: HTMLElement, onBack: () => void, private onSelect: (slot: CosmeticSlot, id: string) => void) {
    this.root = h('div', { class: 'screen dim' },
      h('div', { class: 'screen-header' }, h('button', { class: 'icon-btn', 'aria-label': 'Back', onClick: () => onBack() }, svg(ICONS.back)), h('h2', {}, 'Customize'), this.starsEl),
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

  private preview(slot: CosmeticSlot, id: string): string {
    if (slot === 'theme') {
      const t = THEMES.find((x) => x.id === id)!;
      return `background: radial-gradient(circle at 30% 30%, ${t.glowA}, transparent 60%), linear-gradient(180deg, ${t.top}, ${t.bottom})`;
    }
    if (slot === 'glass') {
      const g = GLASS_ITEMS.find((x) => x.id === id)!;
      return g.iridescence ? 'background: linear-gradient(120deg,#ff9ad5,#9ad5ff,#b4ffcf,#fff59a)' : g.frost ? 'background: linear-gradient(180deg, rgba(255,255,255,.55), rgba(255,255,255,.25))' : g.tintMix ? 'background: linear-gradient(180deg, #ffd998, #e8a040)' : 'background: linear-gradient(90deg, rgba(255,255,255,.08), rgba(255,255,255,.4) 30%, rgba(255,255,255,.08) 45%)';
    }
    const palettes: Record<string, string> = {
      classic: 'linear-gradient(90deg,#ff6b6b,#ffe86b)', slim: 'linear-gradient(90deg,#6bb8ff,#b38cff)', round: 'linear-gradient(90deg,#6ff0b4,#6bb8ff)', beaker: 'linear-gradient(90deg,#ffb35c,#ff7a9a)',
      smooth: 'linear-gradient(180deg,#9d8cff,#6542e6)', sparkle: 'radial-gradient(circle,#fff 2px,transparent 3px) 0 0/12px 12px, linear-gradient(180deg,#9d8cff,#6542e6)',
      confetti: 'linear-gradient(45deg,#ff6b6b 25%,#ffe86b 25% 50%,#6bb8ff 50% 75%,#6ff0b4 75%)', petals: 'radial-gradient(circle at 30% 40%,#ffb7c5 20%,transparent 21%), radial-gradient(circle at 70% 60%,#ffd6e0 18%,transparent 19%), #3a2a5a', stars: 'radial-gradient(circle,#ffe7a0 3px,transparent 4px) 0 0/16px 16px, #2a1d5a',
      theme: 'linear-gradient(90deg,#4a2a92,#163c86)', calm: 'linear-gradient(90deg,#4a2a92,#9d8cff)', ocean: 'linear-gradient(90deg,#0d6e8e,#45d2f0)', star: 'linear-gradient(90deg,#120a2e,#c59bff)', zen: 'linear-gradient(90deg,#d9c8ab,#c4553f)', pulse: 'linear-gradient(90deg,#a0177a,#0d5aa8)',
    };
    return `background: ${palettes[id] ?? '#444'}`;
  }

  private render(): void {
    this.starsEl.textContent = `★ ${this.stars}`;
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
