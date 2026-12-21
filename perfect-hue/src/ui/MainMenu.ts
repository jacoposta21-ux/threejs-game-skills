import { h, svg, ICONS } from './dom';

export interface MenuHooks {
  play(): void;
  world(): void;
  lab(): void;
  daily(): void;
  levels(): void;
  endless(): void;
  collection(): void;
  gallery(): void;
  customize(): void;
  settings(): void;
}

export interface MenuInfo {
  level: number;
  campaignDone: boolean;
  stars: number;
  colors: number;
  dailyDone: boolean;
  dailyStreak: number;
  worldDone: number;
  worldTotal: number;
}

/**
 * Title screen: one primary action (Continue), three modes, and a quiet
 * secondary row. The decorative 3D shelf is placed in the space it leaves free.
 */
export class MainMenu {
  readonly root: HTMLDivElement;
  readonly col: HTMLDivElement;
  private contLabel = h('small', {}, 'Level 1');
  private dailyPill = h('span', { class: 'pill' }, 'New');
  private worldNote = h('small', {}, '');
  private dailyNote = h('small', {}, 'One shared puzzle a day');
  private stats = h('div', { class: 'menu-stats' });

  constructor(parent: HTMLElement, hooks: MenuHooks) {
    const row = (icon: string, title: string, note: HTMLElement, fn: () => void, pill?: HTMLElement) =>
      h('button', { class: 'mode-row', onClick: fn }, svg(icon), h('span', {}, h('b', {}, title), note), pill ?? svg(ICONS.next, 'icon chev'));
    const sec = (icon: string, label: string, fn: () => void) => h('button', { onClick: fn }, svg(icon), label);
    const mark = h('div', { class: 'mark', 'aria-hidden': 'true' }, ...['#C8372D', '#E8B21C', '#1F4FA0', '#F2EEE6', '#242424'].map((c) => h('span', { style: `background:${c}` })));
    this.col = h('div', { class: 'menu-col' },
      h('div', { class: 'brand' }, mark, h('h1', {}, 'Perfect ', h('em', {}, 'Hue')), h('div', { class: 'tag' }, 'A quiet colour-mixing puzzle')),
      h('button', { class: 'continue', onClick: () => hooks.play() }, h('span', {}, 'Continue', this.contLabel), svg(ICONS.play)),
      h('nav', { class: 'mode-list', 'aria-label': 'Modes' },
        row(ICONS.frame, 'Color the World', this.worldNote, () => hooks.world()),
        row(ICONS.flask, 'Creative Lab', h('small', {}, 'Mix freely, save your colours'), () => hooks.lab()),
        row(ICONS.calendar, 'Daily Challenge', this.dailyNote, () => hooks.daily(), this.dailyPill),
      ),
      h('nav', { class: 'sec-nav', 'aria-label': 'More' },
        sec(ICONS.grid, 'Levels', () => hooks.levels()),
        sec(ICONS.infinity, 'Endless', () => hooks.endless()),
        sec(ICONS.book, 'Collection', () => hooks.collection()),
        sec(ICONS.palette, 'Gallery', () => hooks.gallery()),
        sec(ICONS.brush, 'Studio', () => hooks.customize()),
        sec(ICONS.settings, 'Settings', () => hooks.settings()),
      ),
      this.stats,
    );
    this.root = h('div', { class: 'screen menu-screen' }, this.col);
    parent.append(this.root);
  }

  update(i: MenuInfo): void {
    this.contLabel.textContent = i.campaignDone ? 'All 300 levels complete · replay any' : `Level ${i.level}`;
    this.dailyPill.textContent = i.dailyDone ? 'Done' : 'New';
    this.dailyPill.classList.toggle('done', i.dailyDone);
    this.dailyNote.textContent = i.dailyStreak > 0 ? `Streak ${i.dailyStreak} day${i.dailyStreak === 1 ? '' : 's'}` : 'One shared puzzle a day';
    this.worldNote.textContent = i.worldDone ? `${i.worldDone} of ${i.worldTotal} illustrations painted` : 'Paint illustrations with your mixes';
    this.stats.innerHTML = '';
    this.stats.append(h('span', {}, h('b', {}, String(i.stars)), ' stars'), h('span', {}, h('b', {}, String(i.colors)), ' colours'));
  }

  show(on: boolean): void {
    this.root.classList.toggle('show', on);
  }
}
