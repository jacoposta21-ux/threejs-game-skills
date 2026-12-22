/**
 * The art kit's wooden pigment racks, drawn as DOM behind the transparent 3D canvas
 * and aligned every layout to the dispensers' real projected positions (one rack per
 * row; upper rows stand on the rack below). The dispensers themselves stay three.js
 * objects with their own picking, pours and animations.
 *
 * Kit rack (448×252): side posts and brackets in x 0–110 / 338–448 (kept unscaled,
 * nine-slice), lower plank top at y 198 (where the dispensers' feet go), feet at 252,
 * post tops at y 5.
 */
import type { SceneManager } from '../rendering/SceneManager';

const RW = 448, RH = 252, PLANK = 198, TOP = 5, SIDE = 110, POST = 60;

export class RackLayer {
  private root = document.createElement('div');
  private racks: HTMLDivElement[] = [];

  constructor(private scene: SceneManager) {
    this.root.className = 'at-racks';
    (document.getElementById('atelier') ?? document.body).append(this.root);
    scene.onLayout = () => this.update();
  }

  update(): void {
    const rows = this.scene.rackRects();
    while (this.racks.length < rows.length) {
      const d = document.createElement('div');
      d.className = 'at-rack';
      this.root.append(d);
      this.racks.push(d);
    }
    this.racks.forEach((d, i) => {
      const r = rows[i];
      d.style.display = r ? '' : 'none';
      if (!r) return;
      // Height so that stacked racks meet exactly: the upper rack's feet on the lower rack's posts.
      const hgt = r.rowH / ((PLANK - TOP) / RH + (RH - PLANK) / RH);
      const s = hgt / RH;
      const side = SIDE * s;
      const left = r.left - (POST - 10) * s;
      const width = Math.max(side * 2 + 4, r.right - r.left + (POST - 10) * s * 2);
      Object.assign(d.style, {
        left: `${Math.round(left)}px`,
        top: `${Math.round(r.base - (PLANK / RH) * hgt)}px`,
        width: `${Math.round(width)}px`,
        height: `${Math.round(hgt)}px`,
        borderWidth: `0 ${Math.round(side)}px`,
      });
    });
  }
}
export const RACK_SIZE = { w: RW, h: RH };
