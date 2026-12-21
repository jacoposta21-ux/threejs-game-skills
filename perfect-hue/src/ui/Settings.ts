import { h } from './dom';
import { Modal, confirmDialog } from './Modal';
import type { Settings as S } from '../services/SaveManager';

export interface SettingsHooks {
  get(): S;
  change(patch: Partial<S>): void;
  resetProgress(): void;
}

function toggle(label: string, sub: string, value: boolean, onChange: (v: boolean) => void): HTMLElement {
  const t = h('button', { class: 'toggle', role: 'switch', 'aria-checked': String(value), 'aria-label': label });
  t.addEventListener('click', () => {
    const v = t.getAttribute('aria-checked') !== 'true';
    t.setAttribute('aria-checked', String(v));
    onChange(v);
  });
  return h('div', { class: 'setting' }, h('div', {}, label, sub ? h('small', {}, sub) : null), t);
}

function slider(label: string, value: number, onChange: (v: number) => void): HTMLElement {
  const r = h('input', { type: 'range', min: 0, max: 100, value: Math.round(value * 100), 'aria-label': label }) as HTMLInputElement;
  r.addEventListener('input', () => onChange(Number(r.value) / 100));
  return h('div', { class: 'setting' }, h('div', {}, label), r);
}

function segmented<T extends string>(label: string, options: [T, string][], value: T, onChange: (v: T) => void): HTMLElement {
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': label });
  for (const [v, text] of options) {
    const b = h('button', { 'aria-pressed': String(v === value) }, text);
    b.addEventListener('click', () => {
      seg.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', 'false'));
      b.setAttribute('aria-pressed', 'true');
      onChange(v);
    });
    seg.append(b);
  }
  return h('div', { class: 'setting' }, h('div', {}, label), seg);
}

/** Settings dialog: audio, accessibility, graphics. Every control applies immediately. */
export function openSettings(parent: HTMLElement, hooks: SettingsHooks, onClosed?: () => void): void {
  const s = hooks.get();
  const m = new Modal(parent, 'Settings');
  const body = h('div', { class: 'scrollable', style: 'display:flex;flex-direction:column;gap:2px;padding-right:4px' },
    slider('Sound effects', s.sfx, (v) => hooks.change({ sfx: v })),
    slider('Music', s.music, (v) => hooks.change({ music: v })),
    segmented('Appearance', [['light', 'Light'], ['dark', 'Dark'], ['auto', 'System']], s.appearance, (v) => hooks.change({ appearance: v })),
    toggle('Colour hints', 'Gentle words under the swatches: too dark, too warm…', s.colorHints, (v) => hooks.change({ colorHints: v })),
    toggle('Hold to keep pouring', 'Hold the jar (or hover a carried tube over it) to pour continuously', s.holdToPour, (v) => hooks.change({ holdToPour: v })),
    toggle('Match numbers', 'Show the match percentage', s.showNumbers, (v) => hooks.change({ showNumbers: v })),
    toggle('Live Preview', 'Tint the selected area of the painting with your current mix', s.livePreview, (v) => hooks.change({ livePreview: v })),
    toggle('Reduced motion', 'Shorter restoration and pouring animations, no pulsing', s.reducedMotion, (v) => hooks.change({ reducedMotion: v })),
    toggle('High contrast interface', '', s.highContrast, (v) => hooks.change({ highContrast: v })),
    segmented('Graphics', [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Med'], ['high', 'High']], s.quality, (v) => hooks.change({ quality: v })),
    h('div', { class: 'setting' }, h('div', {}, 'Reset progress', h('small', {}, 'Clears every restoration and saved version')),
      h('button', { class: 'btn small', onClick: () => confirmDialog(parent, 'Reset progress?', 'This cannot be undone.', 'Reset', () => hooks.resetProgress()) }, 'Reset')),
    h('p', { style: 'margin:8px 0 0;font-size:0.72rem;color:var(--ink-faint);text-align:center;font-weight:700' }, 'Drag a pigment onto the jar, or tap the pigment then the jar. Keys: 1–9 pick a pigment · Z undo · R reset jar · [ ] change colour · Esc back'),
  );
  m.card.append(body);
  m.onClose = () => {
    setTimeout(() => m.destroy(), 300);
    onClosed?.();
  };
  m.open();
}
