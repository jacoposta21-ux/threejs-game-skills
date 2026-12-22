/**
 * The atelier backdrop, in depth layers: plaster wall and the sunlight the window
 * casts on it (back), the window, shelves and hanging plant (middle), the work
 * table with its props and the monstera (front). Every prop is a WebP sprite
 * pre-rendered from a three.js model (tools/atelier/props.ts → to_webp.py), so the
 * layer is static DOM behind the transparent 3D canvas and costs nothing per frame.
 * The only motion is a slow sway of the plants and dust in the light, both off
 * with Reduced Motion.
 */
import windowUrl from '../assets/atelier/window.webp';
import shelfUrl from '../assets/atelier/shelf.webp';
import ivyUrl from '../assets/atelier/ivy.webp';
import monsteraUrl from '../assets/atelier/monstera.webp';
import brushesUrl from '../assets/atelier/brushes.webp';
import paletteUrl from '../assets/atelier/palette.webp';
import booksUrl from '../assets/atelier/books.webp';
import tableUrl from '../assets/atelier/table.webp';
import sunUrl from '../assets/atelier/sunlight.webp';

const img = (cls: string, src: string, eager = false) =>
  `<img class="${cls}" src="${src}" alt="" draggable="false" decoding="async"${eager ? '' : ' loading="lazy"'}>`;

export function createAtelier(): HTMLDivElement {
  const root = document.createElement('div');
  root.id = 'atelier';
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML = `
    <div class="at-wall"></div>
    <div class="at-sun" style="background-image:url(${sunUrl})"></div>
    <div class="at-window">${img('', windowUrl, true)}</div>
    <div class="at-beam"></div>
    <div class="at-dust"><i></i><i></i><i></i><i></i><i></i><i></i></div>
    <div class="at-shelf">${img('', shelfUrl, true)}</div>
    <div class="at-shelf2">${img('', shelfUrl)}</div>
    <div class="at-ivy"><div class="at-sway">${img('', ivyUrl, true)}</div></div>
    <div class="at-table" style="background-image:url(${tableUrl})"></div>
    <div class="at-books">${img('', booksUrl)}</div>
    <div class="at-brushes">${img('', brushesUrl)}</div>
    <div class="at-palette">${img('', paletteUrl)}</div>
    <div class="at-monstera"><div class="at-sway at-sway-c">${img('', monsteraUrl, true)}</div></div>
  `;
  return root;
}
