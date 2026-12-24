import { h, svg, ICONS } from './dom';

/** Accessible modal: focus trap-lite, Escape closes, restores focus. */
export class Modal {
  readonly root: HTMLDivElement;
  readonly card: HTMLDivElement;
  private prevFocus: HTMLElement | null = null;
  onClose: (() => void) | null = null;
  /** Number of open modals, and a listener told whenever it changes (pauses gameplay reporting). */
  static openCount = 0;
  static onCountChange: ((n: number) => void) | null = null;

  /** Escape pressed before the focus has moved in (it does on the next frame), or after it was lost. */
  private readonly early = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || (e.target !== document.body && e.target !== this.prevFocus)) return;
    e.stopImmediatePropagation();
    if (this.closable) this.close();
  };

  constructor(parent: HTMLElement, title: string, cls = '', private readonly closable = true) {
    this.card = h('div', { class: `modal-card panel ${cls}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
    if (title) {
      const head = h('div', { style: 'display:flex;align-items:center;gap:8px' }, h('h3', { style: 'flex:1' }, title));
      if (closable) head.append(h('button', { class: 'icon-btn', 'aria-label': 'Close', onClick: () => this.close() }, svg(ICONS.close)));
      this.card.append(head);
    }
    this.root = h('div', { class: 'modal' }, this.card);
    this.root.addEventListener('pointerdown', (e) => {
      if (e.target === this.root && closable) this.close();
    });
    this.root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && closable) {
        e.stopPropagation();
        this.close();
      }
    });
    parent.append(this.root);
  }

  open(): void {
    if (this.root.classList.contains('open')) return;
    this.prevFocus = document.activeElement as HTMLElement;
    this.root.classList.add('open');
    window.addEventListener('keydown', this.early, true);
    Modal.openCount++;
    Modal.onCountChange?.(Modal.openCount);
    requestAnimationFrame(() => (this.card.querySelector('.btn.primary, input, button, [tabindex]') as HTMLElement | null)?.focus({ preventScroll: true }));
  }

  close(): void {
    if (!this.root.classList.contains('open')) return;
    this.root.classList.remove('open');
    window.removeEventListener('keydown', this.early, true);
    Modal.openCount = Math.max(0, Modal.openCount - 1);
    Modal.onCountChange?.(Modal.openCount);
    this.prevFocus?.focus?.({ preventScroll: true });
    this.onClose?.();
  }

  get isOpen(): boolean {
    return this.root.classList.contains('open');
  }

  destroy(): void {
    if (this.root.classList.contains('open')) {
      this.root.classList.remove('open');
      window.removeEventListener('keydown', this.early, true);
      Modal.openCount = Math.max(0, Modal.openCount - 1);
      Modal.onCountChange?.(Modal.openCount);
    }
    this.root.remove();
  }
}

export function confirmDialog(parent: HTMLElement, title: string, text: string, ok: string, onOk: () => void): void {
  const m = new Modal(parent, title);
  m.card.append(
    h('p', { style: 'margin:0;text-align:center;color:var(--ink-soft);font-weight:700' }, text),
    h('div', { class: 'modal-actions' },
      h('button', { class: 'btn', onClick: () => m.close() }, 'Cancel'),
      h('button', { class: 'btn primary', onClick: () => { m.close(); onOk(); } }, ok)),
  );
  m.onClose = () => setTimeout(() => m.destroy(), 300);
  m.open();
}
