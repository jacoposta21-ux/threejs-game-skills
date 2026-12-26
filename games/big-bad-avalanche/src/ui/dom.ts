export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html) n.innerHTML = html;
  return n;
}

export function button(cls: string, html: string, label: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', cls, html);
  b.type = 'button';
  b.setAttribute('aria-label', label);
  b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
  // Keep Space for the game: a focused button would swallow it.
  b.addEventListener('pointerup', () => b.blur());
  return b;
}

/** Only touch the DOM when the text really changed. */
export function setText(n: HTMLElement, v: string): void { if (n.textContent !== v) n.textContent = v; }
