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

/**
 * Level complete: a compact sheet at the bottom of the screen. The shelf stays
 * visible above it, one tap continues; no forced waiting, no fanfare.
 */
export function showVictory(parent: HTMLElement, info: VictoryInfo, actions: { next: () => void; replay: () => void; menu: () => void }, onStar: (i: number) => void): Modal {
  const m = new Modal(parent, '', 'victory', false);
  m.root.classList.add('sheet');
  const starEls = [0, 1, 2].map((i) => svg(ICONS.star, 'star' + (i < info.stars ? ' on' : '')));
  const msg = info.stars === 3 ? 'Perfect hue' : info.stars === 2 ? 'Beautifully mixed' : 'Well mixed';
  const notes = [info.newUnlock ? `Unlocked: ${info.newUnlock}` : '', info.hintEarned ? '+1 hint' : ''].filter(Boolean).join(' · ');
  appendAll(m.card,
    h('div', { class: 'vhead' },
      h('div', {}, h('h3', {}, msg), h('small', {}, info.title)),
      h('div', { class: 'stars', 'aria-label': `${info.stars} of 3 stars` }, ...starEls),
    ),
    h('div', { class: 'result-row' },
      h('div', { class: 'swatches' }, ...info.targets.map((t) => h('span', { class: 'mini-pair', title: `Target ${t.hex} · Mix ${t.mixHex}` }, h('i', { style: `background:${t.hex}` }), h('i', { style: `background:${t.mixHex}` })))),
      h('div', {}, h('b', {}, formatAccuracy(info.accuracy)), h('span', {}, 'Match')),
      h('div', {}, h('b', {}, String(info.moves)), h('span', {}, 'Pours')),
    ),
    notes ? h('div', { class: 'note' }, notes) : null,
    h('div', { class: 'modal-actions' },
      h('button', { class: 'icon-btn', 'aria-label': 'Menu', title: 'Menu', onClick: () => { m.close(); actions.menu(); } }, svg(ICONS.home)),
      h('button', { class: 'icon-btn', 'aria-label': info.stars < 3 ? 'Try for a closer match' : 'Replay', title: info.stars < 3 ? 'Try for a closer match' : 'Replay', onClick: () => { m.close(); actions.replay(); } }, svg(ICONS.restart)),
      info.hasNext ? h('button', { class: 'btn primary grow', onClick: () => { m.close(); actions.next(); } }, info.nextLabel, svg(ICONS.next)) : h('button', { class: 'btn primary grow', onClick: () => { m.close(); actions.menu(); } }, 'Done'),
    ),
  );
  m.onClose = () => setTimeout(() => m.destroy(), 300);
  m.open();
  starEls.forEach((el, i) =>
    setTimeout(() => {
      el.classList.add('pop');
      if (i < info.stars) onStar(i);
    }, 160 + i * 160),
  );
  return m;
}
