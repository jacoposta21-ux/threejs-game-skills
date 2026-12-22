import { h } from './dom';

export class Toasts {
  readonly root = h('div', { class: 'toasts', 'aria-live': 'polite' });
  constructor(parent: HTMLElement) {
    parent.append(this.root);
  }
  /** Returns a function that dismisses this toast early. */
  show(text: string, color?: string, ms = 2600): () => void {
    while (this.root.children.length > 2) this.root.firstElementChild?.remove();
    const t = h('div', { class: 'toast panel' }, color ? h('span', { class: 'swatch', style: `background:${color}` }) : null, h('span', {}, text));
    if (!color) t.style.paddingLeft = '16px';
    this.root.append(t);
    let gone = false;
    const hide = () => {
      if (gone) return;
      gone = true;
      t.classList.add('out');
      setTimeout(() => t.remove(), 450);
    };
    setTimeout(hide, ms);
    return hide;
  }
}
