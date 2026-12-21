import { h, svg, ICONS } from './dom';

export interface MenuHooks {
  play(): void;
  levels(): void;
  endless(): void;
  daily(): void;
  lab(): void;
  collection(): void;
  customize(): void;
  settings(): void;
}

export class MainMenu {
  readonly root: HTMLDivElement;
  private playLabel = h('span', {}, 'Play');
  private starsEl = h('span', {}, '0');
  private colorsEl = h('span', {}, '0');
  private dailyNote = h('small', {}, '');

  constructor(parent: HTMLElement, hooks: MenuHooks) {
    const tile = (icon: string, label: string, fn: () => void, note?: HTMLElement) =>
      h('button', { class: 'menu-tile panel', onClick: fn }, svg(icon), h('span', {}, label), note ?? null);
    this.root = h('div', { class: 'screen menu-screen' },
      h('div', { class: 'logo' },
        h('div', { class: 'logo-drops' }, h('span'), h('span'), h('span')),
        h('h1', {}, 'Perfect Hue'),
        h('div', { class: 'sub' }, 'Color mixing puzzle'),
      ),
      h('div', { class: 'menu-main' },
        h('div', { class: 'menu-stats' }, svg(ICONS.star, 'star'), this.starsEl, h('span', { style: 'opacity:.4' }, '·'), svg(ICONS.palette, 'icon'), this.colorsEl),
        h('button', { class: 'btn primary big', style: 'width:min(100%,360px)', onClick: () => hooks.play() }, svg(ICONS.play), this.playLabel),
        h('div', { class: 'menu-grid' },
          tile(ICONS.grid, 'Levels', () => hooks.levels()),
          tile(ICONS.calendar, 'Daily', () => hooks.daily(), this.dailyNote),
          tile(ICONS.infinity, 'Endless', () => hooks.endless()),
          tile(ICONS.flask, 'Creative Lab', () => hooks.lab()),
          tile(ICONS.palette, 'Collection', () => hooks.collection()),
          tile(ICONS.brush, 'Customize', () => hooks.customize()),
        ),
        h('div', { class: 'menu-footer' }, h('button', { class: 'btn small', onClick: () => hooks.settings() }, svg(ICONS.settings), 'Settings')),
      ),
    );
    parent.append(this.root);
  }

  update(level: number, stars: number, colors: number, dailyDone: boolean): void {
    this.playLabel.textContent = level > 300 ? 'Play' : `Play · Level ${level}`;
    this.starsEl.textContent = String(stars);
    this.colorsEl.textContent = `${colors} colours`;
    this.dailyNote.textContent = dailyDone ? 'Completed ✓' : 'New puzzle';
  }

  show(on: boolean): void {
    this.root.classList.toggle('show', on);
  }
}
