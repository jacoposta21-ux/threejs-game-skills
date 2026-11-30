// Stylised top-down island map baked from the real terrain; colours bloom per district progress.
import type { World } from '../world/World';
import { DISTRICTS, LANDMARKS, STATIONS, districtAt, type DistrictId } from '../world/layout';
import { inlandDistance } from '../world/terrain';

const SIZE = 400; // 1 px = 1 m (world -200..200)

export class MapView {
  readonly canvas = document.createElement('canvas');
  private grey: Uint8ClampedArray;
  private color: Uint8ClampedArray;
  private district: Uint8Array;
  private img: ImageData;
  private ctx2d: CanvasRenderingContext2D;
  private lastProgress = '';

  constructor(world: World) {
    this.canvas.width = SIZE;
    this.canvas.height = SIZE;
    this.ctx2d = this.canvas.getContext('2d')!;
    this.img = this.ctx2d.createImageData(SIZE, SIZE);
    this.grey = new Uint8ClampedArray(SIZE * SIZE * 4);
    this.color = new Uint8ClampedArray(SIZE * SIZE * 4);
    this.district = new Uint8Array(SIZE * SIZE);
    const t = world.terrain;
    const ids = DISTRICTS.map((d) => d.id);
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const wx = x - 200, wz = y - 200;
        const h = t.height(wx, wz);
        const i = (y * SIZE + x) * 4;
        let r: number, g: number, b: number;
        const shade = 0.85 + Math.max(-0.25, Math.min(0.25, (t.height(wx - 1, wz - 1) - h) * 0.25));
        if (h < 0) {
          const depth = Math.min(1, -h / 8);
          r = 70 - depth * 40; g = 190 - depth * 70; b = 200 - depth * 30;
          if (inlandDistance(wx, wz) > -3) { r = 150; g = 225; b = 220; }
        } else if (t.waterDistance(wx, wz) < 0) {
          r = 70; g = 175; b = 205;
        } else if (t.roadDistance(wx, wz) < 0) {
          r = 205; g = 180; b = 140;
        } else if (h < 1.6) {
          r = 236; g = 217; b = 160;
        } else if (h > 40) {
          const k = Math.min(1, (h - 40) / 20);
          r = 150 + k * 60; g = 145 + k * 60; b = 140 + k * 70;
        } else {
          const d = districtAt(wx, wz).id;
          const pal: Record<DistrictId, [number, number, number]> = {
            village: [140, 200, 106], farm: [196, 200, 90], forest: [70, 150, 80], harbor: [170, 210, 140], city: [150, 160, 180], industry: [181, 162, 122], mountain: [127, 174, 106],
          };
          [r, g, b] = pal[d];
        }
        r *= shade; g *= shade; b *= shade;
        this.color[i] = r; this.color[i + 1] = g; this.color[i + 2] = b; this.color[i + 3] = 255;
        const l = r * 0.3 + g * 0.59 + b * 0.11;
        this.grey[i] = l * 0.95; this.grey[i + 1] = l * 0.97; this.grey[i + 2] = l * 1.02; this.grey[i + 3] = 255;
        this.district[y * SIZE + x] = h < 0 ? 255 : ids.indexOf(districtAt(wx, wz).id);
      }
    }
  }

  /** Recompose map colours from district progress (cheap; called every couple of seconds). */
  compose(progress: Record<DistrictId, number>, island: number): void {
    const key = DISTRICTS.map((d) => progress[d.id].toFixed(3)).join(',');
    if (key === this.lastProgress) return;
    this.lastProgress = key;
    const p = DISTRICTS.map((d) => Math.min(1, progress[d.id] * 1.1));
    const data = this.img.data;
    for (let i = 0, j = 0; i < SIZE * SIZE; i++, j += 4) {
      const di = this.district[i];
      const k = di === 255 ? Math.min(1, 0.25 + island) : p[di];
      data[j] = this.grey[j] + (this.color[j] - this.grey[j]) * k;
      data[j + 1] = this.grey[j + 1] + (this.color[j + 1] - this.grey[j + 1]) * k;
      data[j + 2] = this.grey[j + 2] + (this.color[j + 2] - this.grey[j + 2]) * k;
      data[j + 3] = 255;
    }
    this.ctx2d.putImageData(this.img, 0, 0);
  }

  /** Minimap: rotated around the player. */
  drawMini(target: HTMLCanvasElement, px: number, pz: number, yaw: number, waypoint: { x: number; z: number } | null): void {
    const c = target.getContext('2d')!;
    const W = target.width;
    const scale = W / 120; // 120 m across
    c.save();
    c.fillStyle = '#2a6a90';
    c.fillRect(0, 0, W, W);
    c.translate(W / 2, W / 2);
    c.rotate(yaw);
    c.scale(scale, scale);
    c.translate(-(px + 200), -(pz + 200));
    c.imageSmoothingEnabled = true;
    c.drawImage(this.canvas, 0, 0);
    // stations & towers
    for (const s of STATIONS) this.dot(c, s.pos.x + 200, s.pos.z + 200, s.kind === 'refill' ? '#ff7a59' : '#ffd166', 2.2 / 1, s.kind === 'refill' ? 'R' : 'W', scale, yaw);
    for (const d of DISTRICTS) this.dot(c, d.tower.x + 200, d.tower.z + 200, d.color, 2.4, 'T', scale, yaw);
    if (waypoint) this.dot(c, waypoint.x + 200, waypoint.z + 200, '#ffffff', 2.4, '★', scale, yaw);
    c.restore();
    // player arrow (always up)
    c.save();
    c.translate(W / 2, W / 2);
    c.fillStyle = '#ffffff';
    c.strokeStyle = '#1a1f2e';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(0, -14);
    c.lineTo(10, 12);
    c.lineTo(0, 6);
    c.lineTo(-10, 12);
    c.closePath();
    c.stroke();
    c.fill();
    c.restore();
  }

  private dot(c: CanvasRenderingContext2D, x: number, y: number, color: string, r: number, label: string, scale: number, yaw: number): void {
    c.save();
    c.translate(x, y);
    c.rotate(-yaw);
    c.fillStyle = color;
    c.strokeStyle = '#ffffff';
    c.lineWidth = 0.8;
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.fillStyle = '#1a1f2e';
    c.font = `bold ${Math.round(2.6)}px sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(label, 0, 0.2);
    c.restore();
    void scale;
  }

  /** Full map with labels, markers and player. */
  drawFull(target: HTMLCanvasElement, px: number, pz: number, yaw: number, progress: Record<DistrictId, number>, towersActive: Partial<Record<DistrictId, boolean>>, waypoint: { x: number; z: number } | null, crystalsFound: number): void {
    const c = target.getContext('2d')!;
    const W = target.width;
    const k = W / SIZE;
    c.fillStyle = '#2a6a90';
    c.fillRect(0, 0, W, W);
    c.imageSmoothingEnabled = true;
    c.drawImage(this.canvas, 0, 0, W, W);
    const P = (x: number, z: number) => [(x + 200) * k, (z + 200) * k] as const;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const s of STATIONS) {
      const [x, y] = P(s.pos.x, s.pos.z);
      c.fillStyle = s.kind === 'refill' ? '#ff7a59' : '#ffd166';
      c.beginPath();
      c.arc(x, y, 7, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = '#fff';
      c.lineWidth = 2;
      c.stroke();
      c.fillStyle = '#1a1f2e';
      c.font = 'bold 9px sans-serif';
      c.fillText(s.kind === 'refill' ? 'R' : 'W', x, y + 0.5);
    }
    for (const l of LANDMARKS) {
      const [x, y] = P(l.pos.x, l.pos.z);
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.moveTo(x, y - 6);
      c.lineTo(x + 5, y);
      c.lineTo(x, y + 6);
      c.lineTo(x - 5, y);
      c.fill();
      c.font = '600 11px sans-serif';
      c.fillStyle = 'rgba(20,24,36,0.85)';
      c.fillText(l.name, x + 1, y + 15);
      c.fillStyle = '#ffffff';
      c.fillText(l.name, x, y + 14);
    }
    for (const d of DISTRICTS) {
      const [x, y] = P(d.tower.x, d.tower.z);
      c.fillStyle = towersActive[d.id] ? d.color : '#9a9a9a';
      c.beginPath();
      c.moveTo(x, y - 10);
      c.lineTo(x + 6, y + 6);
      c.lineTo(x - 6, y + 6);
      c.closePath();
      c.fill();
      c.strokeStyle = '#fff';
      c.lineWidth = 2;
      c.stroke();
      const [lx, ly] = P(d.center.x, d.center.z - d.radius * 0.55);
      c.font = '900 16px sans-serif';
      c.lineWidth = 4;
      c.strokeStyle = 'rgba(20,24,36,0.8)';
      const label = `${d.name}  ${Math.floor(progress[d.id] * 100)}%`;
      c.strokeText(label, lx, ly);
      c.fillStyle = d.color;
      c.fillText(label, lx, ly);
    }
    if (waypoint) {
      const [x, y] = P(waypoint.x, waypoint.z);
      c.fillStyle = '#ffd166';
      c.beginPath();
      c.arc(x, y, 9, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#1a1f2e';
      c.font = 'bold 12px sans-serif';
      c.fillText('★', x, y + 1);
    }
    const [x, y] = P(px, pz);
    c.save();
    c.translate(x, y);
    c.rotate(-yaw);
    c.fillStyle = '#fff';
    c.strokeStyle = '#1a1f2e';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(0, -13);
    c.lineTo(9, 10);
    c.lineTo(0, 5);
    c.lineTo(-9, 10);
    c.closePath();
    c.stroke();
    c.fill();
    c.restore();
    c.font = '700 13px sans-serif';
    c.textAlign = 'left';
    c.fillStyle = '#fff';
    c.fillText(`Crystals ${crystalsFound}/30`, 12, W - 16);
  }
}
