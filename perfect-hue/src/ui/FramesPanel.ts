import { h, svg, ICONS } from './dom';
import { Modal } from './Modal';
import { frameUrl } from './kit';
import { FRAMES, frameLeft, frameOpen, type FrameGoal } from '../art/Frames';
import { MOODS } from '../art/Moods';

/** The player's collection: frames for the museum, moods found, days painted. */
export function openFramesPanel(parent: HTMLElement, have: FrameGoal, current: string, found: readonly string[], choose: (id: string) => void): void {
  const m = new Modal(parent, 'Frames & moods', 'frames-panel');
  const list = h('div', { class: 'fr-grid', role: 'group', 'aria-label': 'Frames' });
  const cards = FRAMES.map((f) => {
    const open = frameOpen(f, have), left = frameLeft(f, have);
    const b = h('button', { class: `fr-card${open ? '' : ' closed'}`, 'aria-pressed': String(f.id === current), 'aria-label': `${f.name} frame${open ? '' : `, opens after ${left}`}`, onClick: () => {
      if (!open) return;
      choose(f.id);
      cards.forEach((c, i) => {
        c.setAttribute('aria-pressed', String(c === b));
        if (frameOpen(FRAMES[i], have)) c.querySelector('small')!.textContent = c === b ? 'On show' : 'Hang';
      });
    } },
      h('span', { class: 'fr-pic', style: `--f:url("${frameUrl(f.id)}")` }, open ? null : svg(ICONS.lock)),
      h('b', {}, f.name), h('small', {}, open ? (f.id === current ? 'On show' : 'Hang') : left));
    if (!open) b.setAttribute('aria-disabled', 'true');
    return b;
  });
  list.append(...cards);
  m.card.append(h('div', { class: 'scrollable' },
    h('p', { class: 'fr-sum' }, `${have.paintings} painted · ${have.days} ${have.days === 1 ? 'day' : 'days'} of painting · ${found.length} of ${MOODS.length} moods`),
    list,
    h('h4', {}, 'Moods'),
    h('ul', { class: 'fr-moods' }, ...MOODS.map((x) => h('li', { class: found.includes(x.id) ? 'on' : '' }, h('i', { style: `--c:${x.color}` }), h('b', {}, x.name), h('span', {}, x.idea))))));
  m.onClose = () => setTimeout(() => m.destroy(), 300);
  m.open();
}
