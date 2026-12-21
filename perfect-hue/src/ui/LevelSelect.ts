import { h, svg, ICONS, stars } from './dom';
import { CHAPTERS, getCampaignLevel } from '../levels/Campaign';
import type { LevelRecord } from '../services/SaveManager';

export class LevelSelect {
  readonly root: HTMLDivElement;
  private tabs = h('div', { class: 'chapter-tabs', role: 'tablist' });
  private grid = h('div', { class: 'level-grid' });
  private note = h('div', { class: 'chapter-note' });
  private chapter = 1;
  private unlocked = 1;
  private records: Record<string, LevelRecord> = {};

  constructor(parent: HTMLElement, private onPick: (i: number) => void, onBack: () => void) {
    this.root = h('div', { class: 'screen dim' },
      h('div', { class: 'screen-header' }, h('button', { class: 'icon-btn', 'aria-label': 'Back', onClick: () => onBack() }, svg(ICONS.back)), h('h2', {}, 'Levels')),
      this.tabs,
      this.note,
      h('div', { class: 'scrollable', style: 'width:100%;display:flex;justify-content:center;flex:1' }, this.grid),
    );
    parent.append(this.root);
  }

  open(unlocked: number, records: Record<string, LevelRecord>): void {
    this.unlocked = unlocked;
    this.records = records;
    this.chapter = CHAPTERS.find((c) => unlocked >= c.range[0] && unlocked <= c.range[1])?.id ?? CHAPTERS[CHAPTERS.length - 1].id;
    this.render();
    this.root.classList.add('show');
  }

  close(): void {
    this.root.classList.remove('show');
  }

  private render(): void {
    this.tabs.innerHTML = '';
    for (const c of CHAPTERS) {
      const locked = this.unlocked < c.range[0];
      let earned = 0;
      for (let i = c.range[0]; i <= c.range[1]; i++) earned += this.records[i]?.stars ?? 0;
      const b = h('button', { role: 'tab', 'aria-pressed': String(c.id === this.chapter), onClick: () => { this.chapter = c.id; this.render(); } }, `${c.id} · ${c.name}${locked ? '' : ` · ${earned}★`}`);
      this.tabs.append(b);
    }
    this.grid.innerHTML = '';
    const ch = CHAPTERS.find((c) => c.id === this.chapter)!;
    this.note.textContent = `Levels ${ch.range[0]}–${ch.range[1]} · ${ch.note}`;
    for (let i = ch.range[0]; i <= ch.range[1]; i++) {
      const locked = i > this.unlocked;
      const rec = this.records[i];
      let swatch = 'transparent';
      if (!locked && i <= this.unlocked) swatch = rec ? getCampaignLevel(i).targets.map((t) => t.hex).join(',') : 'transparent';
      const grad = swatch.includes(',') ? `linear-gradient(90deg, ${swatch})` : swatch;
      const btn = h('button', { class: `level-btn panel${locked ? ' locked' : ''}${i === this.unlocked ? ' current' : ''}`, 'aria-label': `Level ${i}${locked ? ', locked' : rec ? `, ${rec.stars} stars` : ''}`, disabled: locked, onClick: () => this.onPick(i) },
        locked ? svg(ICONS.lock) : h('span', {}, String(i)),
        locked ? null : stars(rec?.stars ?? 0),
        h('span', { class: 'lvl-swatch', style: `background:${grad}` }),
      );
      this.grid.append(btn);
    }
  }
}
