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
        h('div', { style: 'font-weight:800;color:var(--ink-faint);letter-spacing:.12em;text-transform:uppercase;font-size:.78rem' }, today),
        h('div', { style: 'font-weight:800;color:var(--ink-soft)' }, 'One shared puzzle for everyone, every day.'),
        res ? h('div', {}, stars(res.stars), h('div', { style: 'font-weight:800;margin-top:6px' }, `Best: ${formatAccuracy(res.accuracy)} in ${res.moves} pours`)) : null,
        h('div', { class: 'menu-stats' }, `Streak: ${save.daily.streak} day${save.daily.streak === 1 ? '' : 's'}`),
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
        h('div', { style: 'font-weight:800;color:var(--ink-soft)' }, 'Unlimited fresh puzzles. Difficulty rises as your run goes on.'),
        h('div', { class: 'result-row', style: 'width:100%' },
          h('div', {}, h('b', { class: 'big-number' }, String(e.streak)), h('span', {}, 'Current run')),
          h('div', {}, h('b', { class: 'big-number' }, String(e.bestStreak)), h('span', {}, 'Best run')),
          h('div', {}, h('b', { class: 'big-number' }, String(e.solved)), h('span', {}, 'Solved')),
        ),
        h('div', { class: 'modal-actions' },
          e.step > 0 ? h('button', { class: 'btn primary big', onClick: () => this.hooks.playEndless(false) }, svg(ICONS.play), `Continue · #${e.step + 1}`) : null,
          h('button', { class: e.step > 0 ? 'btn' : 'btn primary big', onClick: () => this.hooks.playEndless(true) }, svg(ICONS.infinity), 'New run'),
        ),
      ),
    );
    this.root.classList.add('show');
  }
}
