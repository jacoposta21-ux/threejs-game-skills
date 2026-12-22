/**
 * The atelier backdrop: a sage plaster wall with a window, a shelf with a few
 * props, hanging and potted plants and the wooden work table. It is a static DOM
 * layer behind the (transparent) 3D canvas, so it costs nothing per frame; the
 * only motion is a slow CSS sway of the leaves and dust in the window light,
 * both off with Reduced Motion. Every drawing here is original vector art.
 */

const WINDOW = `<svg viewBox="0 0 200 300" preserveAspectRatio="xMidYMin meet">
  <defs>
    <linearGradient id="atg-sky" x1="0" y1="0" x2="0.4" y2="1">
      <stop offset="0" stop-color="#FFF6DF"/><stop offset="0.55" stop-color="#F6E7C4"/><stop offset="1" stop-color="#E9D7AE"/>
    </linearGradient>
    <linearGradient id="atg-sill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#E8DCC4"/><stop offset="1" stop-color="#B8A888"/></linearGradient>
  </defs>
  <path d="M14 300V96C14 46 52 10 100 10s86 36 86 86v204z" fill="#D9CDB4"/>
  <path d="M24 300V98c0-44 34-76 76-76s76 32 76 76v202z" fill="url(#atg-sky)"/>
  <g fill="#8FA77F" opacity="0.55">
    <ellipse cx="54" cy="236" rx="40" ry="26"/><ellipse cx="150" cy="250" rx="46" ry="30"/><ellipse cx="100" cy="270" rx="60" ry="26"/>
  </g>
  <g fill="#7E9670" opacity="0.5"><ellipse cx="70" cy="262" rx="30" ry="16"/><ellipse cx="160" cy="276" rx="30" ry="16"/></g>
  <g stroke="#CDBF9F" stroke-width="7" fill="none">
    <path d="M100 22v278"/><path d="M24 160h152"/><path d="M24 236h152"/><path d="M30 92h140"/>
  </g>
  <path d="M8 292h184v10H8z" fill="url(#atg-sill)"/>
</svg>`;

const SHELF = `<svg viewBox="0 0 320 120" preserveAspectRatio="xMidYMax meet">
  <defs><linearGradient id="atg-plank" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#B07A4A"/><stop offset="1" stop-color="#7C5030"/></linearGradient></defs>
  <g>
    <rect x="26" y="40" width="16" height="66" rx="2" fill="#7E3B2E"/><rect x="43" y="32" width="14" height="74" rx="2" fill="#3F5B4C"/>
    <rect x="58" y="46" width="18" height="60" rx="2" fill="#C49A4A"/><rect x="77" y="38" width="12" height="68" rx="2" fill="#2F4A63"/>
    <path d="M92 106l18-66 12 3-18 66z" fill="#9A6B4B"/>
    <g fill="#E8DEC9" opacity="0.7"><rect x="29" y="52" width="10" height="2"/><rect x="46" y="44" width="8" height="2"/><rect x="61" y="58" width="12" height="2"/></g>
  </g>
  <g>
    <path d="M150 64h40v38a6 6 0 0 1-6 6h-28a6 6 0 0 1-6-6z" fill="#E6DCC8"/><path d="M150 64h40v8h-40z" fill="#D2C5AC"/>
    <path d="M170 64c-4-18-18-26-30-26 4 10 14 22 30 26z" fill="#5E7F4E"/><path d="M170 64c2-20 16-32 30-34-2 14-14 28-30 34z" fill="#6F9159"/>
    <path d="M170 64c-1-22 4-40 12-50 4 16 0 36-12 50z" fill="#4E6E40"/>
  </g>
  <g>
    <path d="M222 56h28v48a4 4 0 0 1-4 4h-20a4 4 0 0 1-4-4z" fill="#C9DCD6" opacity="0.75"/><rect x="220" y="50" width="32" height="8" rx="2" fill="#8C6A48"/>
    <path d="M224 80h24v24a4 4 0 0 1-4 4h-16a4 4 0 0 1-4-4z" fill="#B0482F" opacity="0.85"/>
    <path d="M262 72h24v32a4 4 0 0 1-4 4h-16a4 4 0 0 1-4-4z" fill="#D8CFBE" opacity="0.8"/><rect x="260" y="66" width="28" height="8" rx="2" fill="#8C6A48"/>
    <path d="M264 90h20v14a4 4 0 0 1-4 4h-12a4 4 0 0 1-4-4z" fill="#2E5D8C" opacity="0.85"/>
  </g>
  <rect x="0" y="106" width="320" height="12" rx="2" fill="url(#atg-plank)"/>
  <path d="M30 118h10l-6 2zM280 118h10l-4 2z" fill="#5A3A22"/>
</svg>`;

const IVY = `<svg viewBox="0 0 160 360" preserveAspectRatio="xMidYMin meet">
  <g stroke="#7A6A50" stroke-width="1.4" fill="none"><path d="M80 0v62"/><path d="M80 18 52 70"/><path d="M80 18l28 52"/></g>
  <path d="M46 66h68l-8 40a8 8 0 0 1-8 6H62a8 8 0 0 1-8-6z" fill="#B86B45"/><path d="M44 62h72v10H44z" rx="2" fill="#C97C54"/>
  <g class="at-sway" style="transform-origin:62px 100px">
    <path d="M60 100c-10 40-18 90-12 160 3 30 0 60-8 90" stroke="#4F6B3E" stroke-width="2" fill="none"/>
    <g fill="#5E8448"><path d="M58 126c-12-4-18 6-12 14 8-2 12-8 12-14z"/><path d="M52 170c12-6 20 2 16 12-10 0-16-6-16-12z"/><path d="M48 214c-14-2-18 10-10 16 8-4 10-10 10-16z"/><path d="M50 262c12-4 20 6 14 14-10-2-14-8-14-14z"/><path d="M46 306c-12 0-14 12-6 16 6-4 8-10 6-16z"/></g>
    <g fill="#73995A"><path d="M56 146c10-8 20-2 18 8-10 2-16-2-18-8z"/><path d="M50 238c-12-6-20 4-14 12 8 0 14-6 14-12z"/><path d="M44 286c10-6 18 0 16 10-8 2-14-4-16-10z"/></g>
  </g>
  <g class="at-sway at-sway-b" style="transform-origin:98px 100px">
    <path d="M98 100c8 30 16 62 10 110-3 26 2 48 10 70" stroke="#4F6B3E" stroke-width="2" fill="none"/>
    <g fill="#5E8448"><path d="M100 124c12-4 18 6 12 14-8-2-12-8-12-14z"/><path d="M108 172c-12-6-20 2-16 12 10 0 16-6 16-12z"/><path d="M106 226c12 0 16 10 8 16-6-4-8-10-8-16z"/><path d="M112 262c-12 0-14 12-6 16 6-4 8-10 6-16z"/></g>
    <g fill="#73995A"><path d="M104 146c-10-8-20-2-18 8 10 2 16-2 18-8z"/><path d="M110 200c12-6 20 4 14 12-8 0-14-6-14-12z"/></g>
  </g>
</svg>`;

const MONSTERA = `<svg viewBox="0 0 220 260" preserveAspectRatio="xMidYMax meet">
  <g class="at-sway at-sway-c" style="transform-origin:110px 190px">
    <g stroke="#3F5B33" stroke-width="3" fill="none"><path d="M110 192C96 150 70 120 40 100"/><path d="M110 192c4-50 0-96-10-130"/><path d="M110 192c18-40 46-66 80-80"/><path d="M110 192c-20-24-50-36-86-34"/><path d="M110 192c26-20 58-28 92-22"/></g>
    <path d="M40 100C10 92 0 60 14 40c26 0 46 18 52 42-6 10-14 16-26 18z" fill="#4E7A3F"/>
    <path d="M100 62C76 52 70 20 88 0c24 10 34 34 26 58-4 4-8 5-14 4z" fill="#5A8A48"/>
    <path d="M190 112c28-6 36-36 22-58-26 2-44 22-46 46 6 8 14 12 24 12z" fill="#4E7A3F"/>
    <path d="M24 158c-26 6-30 30-18 44 22-2 36-18 40-36-6-6-14-9-22-8z" fill="#5A8A48"/>
    <path d="M202 170c26 8 28 34 14 46-22-4-34-22-36-40 6-5 14-7 22-6z" fill="#466E38"/>
    <g stroke="#2F4A26" stroke-width="1.2" opacity="0.5" fill="none"><path d="M18 54l40 36"/><path d="M92 10l12 48"/><path d="M208 62l-26 42"/><path d="M12 196l24-26"/><path d="M214 208l-26-30"/></g>
  </g>
  <path d="M66 186h88l-10 66a8 8 0 0 1-8 7H84a8 8 0 0 1-8-7z" fill="#C58357"/>
  <path d="M62 180h96v14H62z" fill="#D49468"/><path d="M76 200h68" stroke="#A86A42" stroke-width="2"/>
</svg>`;

const BRUSHES = `<svg viewBox="0 0 90 170" preserveAspectRatio="xMidYMax meet">
  <g stroke-linecap="round">
    <path d="M30 112 18 14" stroke="#9A6B42" stroke-width="5"/><path d="M18 14l-2-12" stroke="#2E5D8C" stroke-width="7"/>
    <path d="M44 112 46 8" stroke="#B07A4C" stroke-width="5"/><path d="M46 8v-6" stroke="#C3462F" stroke-width="7"/>
    <path d="M56 112 70 22" stroke="#7E5534" stroke-width="5"/><path d="M70 22l2-10" stroke="#E2B53A" stroke-width="8"/>
    <path d="M38 112 30 34" stroke="#6E4A2E" stroke-width="4"/><path d="M30 34l-1-8" stroke="#3F7A5A" stroke-width="6"/>
  </g>
  <g stroke="#B9AE98" stroke-width="2"><path d="M18 18l4 34M46 12v36M68 26l-5 32"/></g>
  <path d="M16 100h58v58a10 10 0 0 1-10 10H26a10 10 0 0 1-10-10z" fill="#9EB7B1" opacity="0.55"/>
  <path d="M16 100h58v8H16z" fill="#DCE7E3" opacity="0.6"/><path d="M22 116v40" stroke="#fff" stroke-width="3" opacity="0.45"/>
</svg>`;

const PALETTE_BOARD = `<svg viewBox="0 0 200 110" preserveAspectRatio="xMidYMax meet">
  <path d="M10 70C10 30 60 8 112 10c50 2 80 26 78 54-2 22-26 22-38 18-14-5-26 6-22 18 3 9-10 10-28 10C50 110 10 98 10 70z" fill="#C9965E"/>
  <ellipse cx="128" cy="88" rx="12" ry="8" fill="#5A3A22" opacity="0.6"/>
  <circle cx="50" cy="52" r="10" fill="#C3462F"/><circle cx="80" cy="34" r="10" fill="#E2B53A"/><circle cx="116" cy="30" r="10" fill="#2E5D8C"/>
  <circle cx="150" cy="40" r="9" fill="#F1EBDD"/><circle cx="42" cy="82" r="9" fill="#3F7A5A"/><circle cx="74" cy="72" r="8" fill="#7E3B2E"/>
</svg>`;

export function createAtelier(): HTMLDivElement {
  const root = document.createElement('div');
  root.id = 'atelier';
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML = `
    <div class="at-wall"></div>
    <div class="at-window">${WINDOW}</div>
    <div class="at-beam"></div>
    <div class="at-dust"><i></i><i></i><i></i><i></i><i></i><i></i></div>
    <div class="at-shelf">${SHELF}</div>
    <div class="at-ivy">${IVY}</div>
    <div class="at-table"><div class="at-table-top"></div><div class="at-table-edge"></div></div>
    <div class="at-monstera">${MONSTERA}</div>
    <div class="at-brushes">${BRUSHES}</div>
    <div class="at-palette">${PALETTE_BOARD}</div>
  `;
  return root;
}
