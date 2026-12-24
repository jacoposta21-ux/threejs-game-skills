/** Tiny DOM helpers — no framework, no runtime dependencies. */
type Attrs = Record<string, string | number | boolean | EventListener | undefined>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: (Node | string | null | undefined | false)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (k === 'html') el.innerHTML = String(v);
    else if (k === 'style') el.setAttribute('style', String(v));
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

export function svg(markup: string, cls = 'icon'): HTMLSpanElement {
  const s = document.createElement('span');
  s.className = cls;
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = markup;
  return s;
}

/**
 * Perfect Hue's own icon set: drawn on a 24-unit grid with a 1.8 rounded stroke and
 * a soft "duo" fill (currentColor at low opacity) so every icon has the same hand.
 */
const I = (d: string, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;
const D = (d: string) => `<path class="duo" d="${d}"/>`;

export const ICONS = {
  // Curved return arrow with a solid head.
  undo: I(`${D('M9.5 4.5 4 9.5l5.5 5z')}<path d="M9.5 4.5 4 9.5l5.5 5"/><path d="M4.5 9.5h9.5a5.5 5.5 0 0 1 0 11h-3"/>`),
  restart: I(`<path d="M4 12a8 8 0 1 0 2.6-5.9L4 8.5"/><path d="M4 3.5v5h5"/>`),
  // Lamp-bulb with a glowing glass.
  hint: I(`${D('M12 2.8a6.2 6.2 0 0 0-3.7 11.2c.7.5 1.1 1.3 1.1 2.2h5.2c0-.9.4-1.7 1.1-2.2A6.2 6.2 0 0 0 12 2.8z')}<path d="M12 2.8a6.2 6.2 0 0 0-3.7 11.2c.7.5 1.1 1.3 1.1 2.2h5.2c0-.9.4-1.7 1.1-2.2A6.2 6.2 0 0 0 12 2.8z"/><path d="M9.6 19h4.8M10.6 21.4h2.8"/><path d="M12 6.5a2.6 2.6 0 0 0-2.6 2.6"/>`),
  // Gear with eight rounded teeth and a filled hub ring.
  settings: I(`${D('M12 8.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8z')}<path d="M10.3 2.8h3.4l.5 2.4 1.9.8 2-1.4 2.4 2.4-1.4 2 .8 1.9 2.4.5v3.4l-2.4.5-.8 1.9 1.4 2-2.4 2.4-2-1.4-1.9.8-.5 2.4h-3.4l-.5-2.4-1.9-.8-2 1.4-2.4-2.4 1.4-2-.8-1.9-2.4-.5v-3.4l2.4-.5.8-1.9-1.4-2 2.4-2.4 2 1.4 1.9-.8z"/><circle cx="12" cy="12" r="3.4"/>`),
  back: I('<path d="m14.5 18.5-6.5-6.5 6.5-6.5"/>'),
  chev: I('<path d="m9.5 18.5 6.5-6.5-6.5-6.5"/>'),
  home: I(`${D('M5 10.5 12 5l7 5.5V20h-4.5v-5.5h-5V20H5z')}<path d="M3 11.5 12 4l9 7.5"/><path d="M5 10v10h4.5v-5.5h5V20H19V10"/>`),
  plusTube: I('<path d="M9 3h6"/><path d="M10 3v13a2 2 0 0 0 4 0V3"/><path d="M19 8v6"/><path d="M16 11h6"/>'),
  star: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 2.4c.4 0 .7.2.9.6l2.4 5 5.4.8c.9.1 1.2 1.2.6 1.8l-3.9 3.8.9 5.4c.2.9-.8 1.5-1.5 1.1L12 18.3l-4.8 2.6c-.8.4-1.7-.2-1.5-1.1l.9-5.4L2.7 10.6c-.6-.6-.3-1.7.6-1.8l5.4-.8 2.4-5c.2-.4.5-.6.9-.6z"/></svg>',
  lock: I(`${D('M5 11h14v9.5H5z')}<rect x="4.5" y="10.5" width="15" height="10.5" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/><path d="M12 14.5v2.5"/>`),
  play: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M8 5.2v13.6c0 .9 1 1.4 1.7.9l10-6.8c.6-.4.6-1.4 0-1.8l-10-6.8C9 3.8 8 4.3 8 5.2z"/></svg>',
  infinity: I('<path d="M12 12c-2-2.7-4-4-6-4a4 4 0 0 0 0 8c2 0 4-1.3 6-4zm0 0c2 2.7 4 4 6 4a4 4 0 0 0 0-8c-2 0-4 1.3-6 4z"/>'),
  calendar: I('<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>'),
  flask: I(`${D('M7 15h10l2.3 3.9a1.6 1.6 0 0 1-1.4 2.4H6.1a1.6 1.6 0 0 1-1.4-2.4z')}<path d="M9 3h6"/><path d="M10 3v6.2L4.6 18.8a1.6 1.6 0 0 0 1.4 2.5h12a1.6 1.6 0 0 0 1.4-2.5L14 9.2V3"/>`),
  // Artist's palette with three paint dabs and a thumb hole.
  palette: I(`${D('M12 3a9 9 0 0 0 0 18c1.3 0 1.9-.9 1.9-1.8 0-1.2-1.1-1.4-1.1-2.6 0-1 .8-1.6 1.8-1.6h2.1A4.3 4.3 0 0 0 21 10.7C21 6.4 17 3 12 3z')}<path d="M12 3a9 9 0 0 0 0 18c1.3 0 1.9-.9 1.9-1.8 0-1.2-1.1-1.4-1.1-2.6 0-1 .8-1.6 1.8-1.6h2.1A4.3 4.3 0 0 0 21 10.7C21 6.4 17 3 12 3z"/><circle cx="8" cy="10" r="1.4" fill="currentColor"/><circle cx="11.5" cy="6.8" r="1.4" fill="currentColor"/><circle cx="16" cy="8" r="1.4" fill="currentColor"/>`),
  // Round brush laying a stroke.
  brush: I(`${D('M4 20.5c2.6 0 5-1.1 5-3.9a2.6 2.6 0 0 0-5 .6c0 1.6-1 2.6-2 3.3z')}<path d="m9.6 13.2 9-9a2 2 0 0 1 2.8 2.8l-9 9"/><path d="M8.2 12.2a3.2 3.2 0 0 1 4.6 4.5C11.6 19.6 8 21 3 20.6c1.4-1 2.2-2.4 2.3-4.2a3.3 3.3 0 0 1 2.9-4.2z"/>`),
  grid: I(`${D('M4 4h6v6H4zM14 14h6v6h-6z')}<rect x="3.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.8"/>`),
  close: I('<path d="M17.5 6.5l-11 11M6.5 6.5l11 11"/>'),
  heart: I('<path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z"/>'),
  save: I(`${D('M7 13h10v7.5H7z')}<path d="M18.5 21h-13A2.5 2.5 0 0 1 3 18.5v-13A2.5 2.5 0 0 1 5.5 3h10.5l5 5v10.5a2.5 2.5 0 0 1-2.5 2.5z"/><path d="M7 21v-7.5h10V21M7.5 3v4.5h7"/>`),
  // Empty the jar: a jar with the paint pouring out of its lip.
  drain: I(`${D('M6.5 14h9v4.5a2.5 2.5 0 0 1-2.5 2.5H9a2.5 2.5 0 0 1-2.5-2.5z')}<path d="M5.5 5.5h11"/><path d="M6.5 5.5v13A2.5 2.5 0 0 0 9 21h4a2.5 2.5 0 0 0 2.5-2.5v-13"/><path d="M16.5 5.5c2 .2 3 1.4 3 3.5v3"/><path d="M19.5 14.5v.5"/>`),
  ad: I('<rect x="2" y="5" width="20" height="14" rx="3"/><path d="m10 9 5 3-5 3z"/>'),
  check: I('<path d="M19.5 6.5 9.5 17l-5-5"/>'),
  next: I('<path d="M4.5 12h14"/><path d="m12.5 5.5 6.5 6.5-6.5 6.5"/>'),
  frame: I(`${D('M7 7h10v10H7z')}<rect x="3" y="3" width="18" height="18" rx="2"/><rect x="7" y="7" width="10" height="10" rx="0.8"/>`),
  book: I(`${D('M5.5 3.5H19v14H5.5A1.5 1.5 0 0 0 4 19V5a1.5 1.5 0 0 1 1.5-1.5z')}<path d="M4 19V5a1.5 1.5 0 0 1 1.5-1.5H19v14H5.5A1.5 1.5 0 0 0 4 19a1.5 1.5 0 0 0 1.5 1.5H19"/><path d="M8.5 7.5h6"/>`),
  download: I('<path d="M12 3.5v11.5"/><path d="m7 10.5 5 5 5-5"/><path d="M4.5 20.5h15"/>'),
  refill: I('<path d="M10 3v6L4.5 18.5A2 2 0 0 0 6.2 21.5h11.6a2 2 0 0 0 1.7-3L14 9V3"/><path d="M12 12v5"/><path d="M9.5 14.5h5"/>'),
  info: I(`${D('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z')}<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><path d="M12 7.4v.2"/>`),
  plus: I('<path d="M12 5v14M5 12h14"/>'),
  minus: I('<path d="M5 12h14"/>'),
  // "Fit painting" (reset zoom): a small framed landscape, deliberately not the four-corner fullscreen glyph.
  fit: I(`${D('M5 15.5l4-4.5 3 3.5 2.5-2.5L19 16v3.5H5z')}<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M5 15.5l4-4.5 3 3.5 2.5-2.5L19 16"/><circle cx="15.5" cy="8.5" r="1.4"/>`),
  eye: I(`${D('M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z')}<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>`),
  // Live preview: the eye with a sparkle (the mix shown on the painting).
  preview: I(`${D('M10.5 10a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6z')}<path d="M2 12.8s3.2-6 8.5-6c1.5 0 2.8.4 4 1.1"/><path d="M19 12.8s-3.2 6-8.5 6S2 12.8 2 12.8"/><circle cx="10.5" cy="12.8" r="2.8"/><path d="M18.5 3v4M16.5 5h4"/>`),
  // Classical museum facade.
  museum: I(`${D('M3.5 9.5 12 4l8.5 5.5z')}<path d="M3.5 9.5 12 4l8.5 5.5z"/><path d="M6 12v6M10 12v6M14 12v6M18 12v6"/><path d="M3 20.5h18M4.5 12h15"/>`),
  edit: I(`${D('M5 15.5 15.8 4.7l3.5 3.5L8.5 19 4.2 19.8z')}<path d="M5 15.5 15.8 4.7l3.5 3.5L8.5 19l-4.3.8z"/><path d="m13.6 6.9 3.5 3.5"/>`),
  trash: I('<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/>'),
  sound: I('<path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/>'),
  // More tools: three dots.
  more: '<svg viewBox="0 0 24 24"><circle cx="5.5" cy="12" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="18.5" cy="12" r="2" fill="currentColor"/></svg>',
  zoomIn: I(`${D('M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z')}<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/><path d="M10.5 7.8v5.4M7.8 10.5h5.4"/>`),
  zoomOut: I(`${D('M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z')}<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/><path d="M7.8 10.5h5.4"/>`),
};

export function stars(n: number, max = 3, cls = 'stars'): HTMLSpanElement {
  const s = h('span', { class: cls, 'aria-label': `${n} of ${max} stars` });
  for (let i = 0; i < max; i++) s.append(svg(ICONS.star, i < n ? 'star on' : 'star'));
  return s;
}

export function iconButton(icon: string, label: string, onClick: () => void, cls = 'icon-btn'): HTMLButtonElement {
  return h('button', { class: cls, 'aria-label': label, title: label, onClick: () => onClick() }, svg(icon));
}

export function appendAll(parent: HTMLElement, ...children: (Node | string | null | undefined | false)[]): void {
  for (const c of children) if (c !== null && c !== undefined && c !== false) parent.append(c);
}
