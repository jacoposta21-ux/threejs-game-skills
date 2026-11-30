// Inline SVG tool icons (no external assets).
import type { ToolId } from '../config/economy';

const S = (body: string) => `<svg viewBox="0 0 40 40" fill="none" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const TOOL_ICONS: Record<ToolId, string> = {
  brush: S('<path d="M28 6 14 22" stroke="#c8915a" stroke-width="4"/><path d="M12 21l5 5-3 3c-3 3-8 4-9 3s1-5 3-8z" fill="#ff7a59"/><path d="M13 22l4 4" stroke="#dfe6ee" stroke-width="3"/>'),
  roller: S('<rect x="8" y="6" width="22" height="9" rx="4" fill="#5aa9e6"/><path d="M30 10h4v9H20v6" stroke="#dfe6ee" stroke-width="2.5"/><rect x="17" y="24" width="6" height="11" rx="2" fill="#2f3e46"/>'),
  spray: S('<rect x="10" y="12" width="16" height="9" rx="2" fill="#7fc97a"/><rect x="13" y="20" width="6" height="12" rx="2" fill="#2f3e46"/><rect x="14" y="5" width="9" height="7" rx="3" fill="#ffd166"/><path d="M28 14h3" stroke="#dfe6ee" stroke-width="2.5"/><circle cx="34" cy="10" r="1.4" fill="#7fc97a"/><circle cx="36" cy="15" r="1.4" fill="#7fc97a"/><circle cx="34" cy="20" r="1.4" fill="#7fc97a"/>'),
  paintball: S('<rect x="6" y="15" width="24" height="7" rx="3" fill="#b07de8"/><circle cx="16" cy="11" r="5" fill="#ffd166"/><rect x="10" y="21" width="5" height="11" rx="2" fill="#2f3e46"/><circle cx="35" cy="18" r="3" fill="#ff7a59"/>'),
  cannon: S('<rect x="6" y="12" width="22" height="12" rx="5" fill="#e46d4f"/><circle cx="29" cy="18" r="6" stroke="#dfe6ee" stroke-width="2.5"/><circle cx="13" cy="28" r="5" fill="#2f3e46"/><path d="M34 8l3-3M36 13l3-1M33 4l1-3" stroke="#ffd166" stroke-width="2"/>'),
  beam: S('<path d="M6 30 18 18" stroke="#ffd166" stroke-width="5"/><path d="M18 18 36 6" stroke="url(#g)" stroke-width="4"/><defs><linearGradient id="g" x1="18" y1="18" x2="36" y2="6"><stop stop-color="#ff7a59"/><stop offset=".5" stop-color="#7fc97a"/><stop offset="1" stop-color="#5aa9e6"/></linearGradient></defs><circle cx="18" cy="18" r="4" fill="#fff"/>'),
  drones: S('<ellipse cx="20" cy="21" rx="7" ry="4" fill="#59cd90"/><path d="M8 14h9M23 14h9" stroke="#dfe6ee" stroke-width="2.5"/><path d="M12 14l5 5M28 14l-5 5" stroke="#2f3e46" stroke-width="2"/><path d="M20 26v5" stroke="#ffd166" stroke-width="2.5"/><circle cx="20" cy="33" r="2" fill="#ffd166"/>'),
  wave: S('<circle cx="20" cy="20" r="4" fill="#fff"/><circle cx="20" cy="20" r="9" stroke="#3fb7c9" stroke-width="3"/><circle cx="20" cy="20" r="15" stroke="#b07de8" stroke-width="2.5" stroke-dasharray="4 3"/>'),
};
