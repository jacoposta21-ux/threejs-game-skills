import { h, svg, ICONS, appendAll } from './dom';
import { Modal } from './Modal';
import { formatAccuracy } from '../colors/ColorAccuracy';

export interface VictoryInfo {
  title: string;
  stars: number;
  accuracy: number;
  moves: number;
  bestStars: number;
  targets: { hex: string; mixHex: string }[];
  nextLabel: string;
  hasNext: boolean;
  newUnlock?: string;
  hintEarned?: boolean;
}

/** Level complete: stars pop in quickly, no forced waiting. */
export function showVictory(parent: HTMLElement, info: VictoryInfo, actions: { next: () => void; replay: () => void; menu: () => void }, onStar: (i: number) => void): Modal {
  const m = new Modal(parent, '', 'victory', false);
  const starEls = [0, 1, 2].map((i) => svg(ICONS.star, 'star' + (i < info.stars ? ' on' : '')));
  const starRow = h('div', { class: 'stars' }, ...starEls);
  const msg = info.stars === 3 ? 'Perfect Hue!' : info.stars === 2 ? 'Beautiful mix!' : 'Well mixed!';
  appendAll(m.card,
    h('h3', {}, msg),
    h('div', { style: 'text-align:center;color:var(--ink-faint);font-weight:800;margin-top:-8px' }, info.title),
    starRow,
    h('div', { class: 'compare' }, ...info.targets.map((t) => h('div', { style: 'display:flex;flex-direction:column;align-items:center;gap:4px;font-size:.7rem;font-weight:800;color:var(--ink-faint)' },
      h('div', { style: 'display:flex' }, h('div', { class: 'swatch', style: `background:${t.hex};border-radius:14px 0 0 14px` }), h('div', { class: 'swatch', style: `background:${t.mixHex};border-radius:0 14px 14px 0` })), 'target · yours'))),
    h('div', { class: 'result-row' },
      h('div', {}, h('b', {}, formatAccuracy(info.accuracy)), h('span', {}, 'Accuracy')),
      h('div', {}, h('b', {}, String(info.moves)), h('span', {}, 'Pours')),
      h('div', {}, h('b', {}, `${info.bestStars}/3`), h('span', {}, 'Best')),
    ),
    info.newUnlock ? h('div', { style: 'text-align:center;font-weight:800;color:var(--gold)' }, `Unlocked: ${info.newUnlock}`) : null,
    info.hintEarned ? h('div', { style: 'text-align:center;font-weight:800;color:var(--ink-soft);font-size:.85rem' }, '+1 hint earned') : null,
    h('div', { class: 'modal-actions' },
      info.hasNext ? h('button', { class: 'btn primary big', onClick: () => { m.close(); actions.next(); } }, svg(ICONS.play), info.nextLabel) : null,
    ),
    h('div', { class: 'modal-actions' },
      h('button', { class: 'btn', onClick: () => { m.close(); actions.replay(); } }, svg(ICONS.restart), info.stars < 3 ? 'Improve accuracy' : 'Replay'),
      h('button', { class: 'btn', onClick: () => { m.close(); actions.menu(); } }, svg(ICONS.home), 'Menu'),
    ),
  );
  m.onClose = () => setTimeout(() => m.destroy(), 300);
  m.open();
  starEls.forEach((el, i) =>
    setTimeout(() => {
      el.classList.add('pop');
      if (i < info.stars) onStar(i);
    }, 220 + i * 230),
  );
  return m;
}
