/** Hand-drawn icon set: 32x32, thick navy outline, flat fills. */
const N = '#16233f';
const wrap = (inner: string): string => `<svg viewBox="0 0 32 32" aria-hidden="true"><g stroke="${N}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round">${inner}</g></svg>`;
const flake = (c: string, x: number, y: number, r: number): string => [0, 60, 120].map((a) => { const q = (a * Math.PI) / 180; const dx = Math.cos(q) * r; const dy = Math.sin(q) * r; return `<path d="M${x - dx} ${y - dy}L${x + dx} ${y + dy}" stroke="${c}" stroke-width="3" fill="none"/>`; }).join('');

export const ICON: Record<string, string> = {
  coin: wrap('<circle cx="16" cy="16" r="12.5" fill="#ffc52e"/><circle cx="16" cy="16" r="7.6" fill="#ffe07a" stroke="#d98a00" stroke-width="1.8"/><path d="M9.5 21.5l6.5-11 6.5 11z" fill="#fff" stroke="#d98a00" stroke-width="1.8"/>'),
  pack: wrap('<circle cx="20" cy="19" r="9.5" fill="#fff"/><circle cx="8.5" cy="23" r="5.2" fill="#dcebff"/><path d="M15 16c1.4-2.4 3.6-3.6 6.4-3.2" fill="none" stroke="#9cc3ea"/><path d="M4 9h8M8.5 4.500l4 4.500-4 4.500" fill="none"/>'),
  freeze: wrap(`<path d="M5 9l11-6 11 6v14l-11 6-11-6z" fill="#54c8ff"/>${flake('#fff', 16, 16, 7.5)}`),
  fluff: wrap('<path d="M7 25a6 6 0 0 1-.5-11.900A8.500 8.500 0 0 1 22.500 10 7.500 7.500 0 0 1 25 25z" fill="#fff"/><path d="M16 21.500v-7M12.600 17.600l3.400-3.400 3.400 3.400" fill="none" stroke="#2f8be8" stroke-width="3"/>'),
  greed: wrap('<path d="M11 10l-3-5h16l-3 5c5 3 7 8 6 13-.6 3-3 5-6 5H11c-3 0-5.400-2-6-5-1-5 1-10 6-13z" fill="#ffc52e"/><path d="M10.500 10.500h11" stroke="#d6432f" stroke-width="3"/><path d="M10.500 24l5.500-9 5.500 9z" fill="#fff"/>'),
  jaws: wrap('<path d="M3.500 15C4 8 9 4 16 4s12 4 12.500 11z" fill="#f0372f"/><path d="M3.500 18c.5 6 5.500 10 12.500 10s12-4 12.500-10z" fill="#c92820"/><path d="M6 14.500l2.500 5 2.500-5 2.500 5 2.500-5 2.500 5 2.500-5 2.500 5 2.500-5" fill="#fff"/>'),
  gravity: wrap('<path d="M3 27L29 9v18z" fill="#cfe3f8"/><path d="M8 6l9 0 0-3 7 6-7 6 0-3-9 0z" fill="#2f8be8" transform="rotate(35 16 9)"/>'),
  surge: wrap('<path d="M19 2.500L6 18h8l-2.500 11.500L26 13h-8.500z" fill="#ffc52e"/>'),
  reach: wrap('<path d="M2.500 16l7-7v4.500h13V9l7 7-7 7v-4.500h-13V23z" fill="#38c6c0"/>'),
  core: wrap('<path d="M16 3l11 4v9c0 6.500-4.500 11-11 13.500C9.500 27 5 22.500 5 16V7z" fill="#7a8df0"/><path d="M16 9l5 6-5 8-5-8z" fill="#d6f1ff"/>'),
  pause: wrap('<rect x="7" y="5" width="6.500" height="22" rx="2" fill="#fff"/><rect x="18.500" y="5" width="6.500" height="22" rx="2" fill="#fff"/>'),
  play: wrap('<path d="M9 4.500l17 11.500-17 11.500z" fill="#fff"/>'),
  sound: wrap('<path d="M4 12v8h5l8 6.500v-21L9 12z" fill="#fff"/><path d="M21.500 11.500c2.300 2.500 2.300 6.500 0 9M25 8c4 4.500 4 11.500 0 16" fill="none"/>'),
  mute: wrap('<path d="M4 12v8h5l8 6.500v-21L9 12z" fill="#fff"/><path d="M21 12l8 8M29 12l-8 8" fill="none" stroke="#f0372f" stroke-width="3.400"/>'),
  music: wrap('<path d="M11 24V7l15-3v17" fill="none"/><ellipse cx="8" cy="24" rx="4.200" ry="3.400" fill="#ffc52e"/><ellipse cx="23" cy="21" rx="4.200" ry="3.400" fill="#ffc52e"/>'),
  shake: wrap('<rect x="9" y="7" width="14" height="18" rx="2.500" fill="#38c6c0"/><path d="M4.500 11v10M27.500 11v10" fill="none"/>'),
  book: wrap('<path d="M5 5h17a4 4 0 0 1 4 4v18H9a4 4 0 0 1-4-4z" fill="#2fa36b"/><path d="M5 23a4 4 0 0 1 4-4h17" fill="#fff"/><path d="M11.500 10h9M11.500 14h6" stroke="#fff"/>'),
  rider: wrap('<circle cx="16" cy="10" r="6.500" fill="#fff"/><path d="M10 9.500h12v3H10z" fill="#ffb52e"/><path d="M5 28c0-7 4.500-10.500 11-10.500S27 21 27 28z" fill="#f0372f"/>'),
  mountain: wrap('<path d="M2.500 27L12 8l5 9 3.500-5L29.500 27z" fill="#7f9cc9"/><path d="M12 8l3.700 6.700-3.200 2-3.800-2.200z" fill="#fff"/>'),
  gear: wrap('<path d="M13.500 3h5l.8 3.700 2.600 1.100 3.200-2 3.500 3.500-2 3.200 1.100 2.600 3.300.9v4l-3.500.9-1 2.600 2 3.200-3.500 3.500-3.100-2-2.600 1.100-.8 3.200h-5l-.8-3.200-2.600-1.100-3.200 2-3.500-3.500 2-3.200-1-2.600L2 20v-4l3.300-.9 1.100-2.600-2-3.200L7.900 5.800l3.200 2 2.600-1.100z" fill="#c6d0de" transform="translate(1 -1) scale(.94)"/><circle cx="16" cy="16" r="4.500" fill="#fff"/>'),
  gift: wrap('<rect x="4.500" y="13" width="23" height="15" rx="2" fill="#f0372f"/><rect x="3" y="9" width="26" height="6" rx="1.500" fill="#ff6a5c"/><path d="M16 9v19" stroke="#ffc52e" stroke-width="4"/><path d="M16 9c-7-1-7-7-3-6.500 2.500.4 3 4 3 6.500zm0 0c7-1 7-7 3-6.500-2.500.4-3 4-3 6.500z" fill="#ffc52e"/>'),
  lock: wrap('<path d="M10 14v-4a6 6 0 0 1 12 0v4" fill="none"/><rect x="6.500" y="13.500" width="19" height="14.500" rx="3" fill="#ffc52e"/><path d="M16 19v4" stroke-width="3.400"/>'),
  check: wrap('<path d="M5 17l7 7L27 8" fill="none" stroke="#16233f" stroke-width="8"/><path d="M5 17l7 7L27 8" fill="none" stroke="#4cd07d" stroke-width="4"/>'),
  close: wrap('<path d="M7 7l18 18M25 7L7 25" fill="none" stroke-width="5"/>'),
  flag: wrap('<path d="M8 29V4" fill="none" stroke-width="3"/><path d="M8 4.500l17 5.500L8 16z" fill="#ffc52e"/>'),
  film: wrap('<rect x="3" y="7" width="26" height="18" rx="3" fill="#7c4a9c"/><path d="M13 11.500l8 4.500-8 4.500z" fill="#fff"/>'),
  flake: wrap(flake('#2f8be8', 16, 16, 11)),
  mouse: wrap('<rect x="9" y="4" width="14" height="24" rx="7" fill="#fff"/><path d="M16 4v8" fill="none"/><path d="M9 12h14" fill="none"/><path d="M9 11a7 7 0 0 1 7-7v8H9z" fill="#ffc52e"/>'),
  hand: wrap('<path d="M12 29c-3-3-6-7-7.500-9.500-1-1.800 1.300-3.300 2.800-2L10.500 20V6.500a2.300 2.300 0 0 1 4.600 0V14a2.200 2.200 0 0 1 4.300.6 2.200 2.200 0 0 1 4.200.9 2.100 2.100 0 0 1 3.900 1.200c0 6-1 9-3 12.300z" fill="#fff"/>'),
};
