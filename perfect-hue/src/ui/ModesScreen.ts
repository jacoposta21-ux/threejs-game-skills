import { h, svg, ICONS, stars } from './dom';
import type { SaveData } from '../services/SaveManager';
import { todayKey } from '../levels/ProceduralModes';
import { formatAccuracy } from '../colors/ColorAccuracy';

/** Daily Challenge and Endless Mode landing panels. */
export class ModesScreen {
  readonly root: HTMLDivElement;
  private body = h('div', { style: 'display:flex;flex:1;align-items:center;justify-content:center;width:100%' });
  private heading = h('h2', {}, '');

  constructor(parent: HTMLElement, private hooks: { playDaily(): void; playEndless(fresh: boolean): void; back(): void }) {
    this.root = h('div', { class: 'screen dim' },
      h('div', { class: 'screen-header' }, h('button', { class: 'icon-btn', 'aria-label': 'Back', onClick: () => hooks.back() }, svg(ICONS.back)), this.heading),
      this.body,
    );
    parent.append(this.root);
  }

  close(): void {
    this.root.classList.remove('show');
  }

  openDaily(save: SaveData): void {
    this.heading.textContent = 'Daily Challenge';
    const today = todayKey();
    const res = save.daily.results[today];
    const cal = h('div', { class: 'cal' });
    const d = new Date();
    for (let k = 13; k >= 0; k--) {
      const day = new Date(d.getFullYear(), d.getMonth(), d.getDate() - k);
      const key = todayKey(day);
      const r = save.daily.results[key];
      cal.append(h('div', { class: `${r ? 'done' : ''}${k === 0 ? ' today' : ''}`, title: key }, String(day.getDate()), r ? `${'★'.repeat(r.stars)}` : ''));
    }
    this.body.innerHTML = '';
    this.body.append(
      h('div', { class: 'mode-card panel' },
        h('div', { class: 'eyebrow' }, today),
        h('p', { class: 'modal-text' }, 'The same puzzle for every player today, built from the date.'),
        h('div', { class: 'stat-row' },
          h('div', { class: 'stat' }, h('b', {}, res ? formatAccuracy(res.accuracy) : '—'), h('span', {}, 'Best match')),
          h('div', { class: 'stat' }, h('b', {}, String(save.daily.streak)), h('span', {}, 'Day streak')),
          h('div', { class: 'stat' }, h('b', {}, String(Object.keys(save.daily.results).length)), h('span', {}, 'Solved')),
        ),
        res ? stars(res.stars) : null,
        cal,
        h('button', { class: 'btn primary big', onClick: () => this.hooks.playDaily() }, svg(ICONS.play), res ? 'Play again' : 'Play today'),
      ),
    );
    this.root.classList.add('show');
  }

  openEndless(save: SaveData): void {
    this.heading.textContent = 'Endless Mode';
    const e = save.endless;
    this.body.innerHTML = '';
    this.body.append(
      h('div', { class: 'mode-card panel' },
        h('p', { class: 'modal-text' }, 'Fresh puzzles without end. Each run is new, and the puzzles grow richer as the run goes on.'),
        h('div', { class: 'stat-row' },
          h('div', { class: 'stat' }, h('b', {}, String(e.streak)), h('span', {}, 'This run')),
          h('div', { class: 'stat' }, h('b', {}, String(e.bestStreak)), h('span', {}, 'Best run')),
          h('div', { class: 'stat' }, h('b', {}, String(e.solved)), h('span', {}, 'Solved')),
        ),
        h('div', { class: 'modal-actions' },
          e.step > 0 ? h('button', { class: 'btn primary big', onClick: () => this.hooks.playEndless(false) }, svg(ICONS.play), `Continue · puzzle ${e.step + 1}`) : null,
          h('button', { class: e.step > 0 ? 'btn' : 'btn primary big', onClick: () => this.hooks.playEndless(true) }, svg(ICONS.infinity), 'New run'),
        ),
      ),
    );
    this.root.classList.add('show');
  }
}
