/**
 * The atelier backdrop: the art kit's painted room (wall, shelves, window and the
 * work table) as one opaque layer behind the transparent 3D canvas, plus a few
 * table decorations on the menu. Static DOM: it costs nothing per frame.
 *
 * The backdrop is cropped like `object-fit: cover`, but placed here in JS so the
 * table's front edge is known in screen pixels after the crop. It is published as
 * --table-y (from the top) and --table-h (from the bottom) for every layout that
 * stands something on the table: easel feet, pigment rack, decorations.
 */
import { kitImg } from './kit';
import { viewport } from './viewport';

const BG = {
  land: { w: 1672, h: 941, table: 0.78 },
  port: { w: 941, h: 1672, table: 0.8 },
};

let tableY = 0;
/** Screen y of the table's front edge (top of the table surface). */
export function tableLine(): number {
  return tableY;
}

export function createAtelier(): HTMLDivElement {
  const root = document.createElement('div');
  root.id = 'atelier';
  root.setAttribute('aria-hidden', 'true');
  const bg = document.createElement('div');
  bg.className = 'at-bg';
  const deco = (cls: string, img: HTMLImageElement) => {
    const d = document.createElement('div');
    d.className = `at-deco ${cls}`;
    d.append(img);
    return d;
  };
  root.append(bg, deco('at-pot', kitImg('brushPot')), deco('at-plant', kitImg('plant')), deco('at-set', kitImg('tableSet')));

  const place = () => {
    const { w: W, h: H } = viewport();
    const kind = W / H < 0.8 ? 'port' : 'land';
    const b = BG[kind];
    const scale = Math.max(W / b.w, H / b.h);
    const rw = b.w * scale, rh = b.h * scale;
    const left = (W - rw) / 2;
    // Crop more of the ceiling than of the table when the screen is wider than the art.
    const top = rh > H ? (H - rh) * 0.72 : 0;
    bg.className = `at-bg ${kind}`;
    Object.assign(bg.style, { left: `${left}px`, top: `${top}px`, width: `${rw}px`, height: `${rh}px` });
    tableY = Math.round(top + rh * b.table);
    const r = document.documentElement.style;
    r.setProperty('--table-y', `${tableY}px`);
    r.setProperty('--table-h', `${Math.max(0, H - tableY)}px`);
    // How far "into" the table a prop's foot sits (the visible table depth, scaled).
    r.setProperty('--table-depth', `${Math.round(Math.min(H - tableY, rh * 0.07))}px`);
  };
  place();
  window.visualViewport?.addEventListener('resize', place);
  window.addEventListener('resize', place);
  window.addEventListener('orientationchange', () => setTimeout(place, 250));
  return root;
}
