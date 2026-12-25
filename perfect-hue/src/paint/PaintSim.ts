import { DataUtils } from 'three';
import { FastKM } from './FastKM';

/**
 * Paint on the palette, as a height field of real pigment quantities.
 *
 * Every cell stores how much of each of the level's pigments lies there (the
 * same units the colour engine mixes). Colour = Kubelka–Munk mix of the cell's
 * composition, height = total amount. Nothing is ever blended in RGB: streaks,
 * marbling and the slow turn to an even tone all come from moving quantities
 * around, so the look of a mix always matches what the engine would compute
 * for the paint that is actually there.
 *
 * The palette knife is a blade of `SLOTS` little scoops. Each scoop lifts part of
 * the paint under it and lays part of what it carries just behind it, so paint
 * is dragged, smeared and folded along the stroke while neighbouring scoops
 * keep their own colour (striations); a little exchange between scoops evens the
 * mix with every pass. Mass is conserved exactly: whatever the blade still
 * carries when lifted goes back onto the palette.
 */
export const SLOTS = 13;
const NICKS = Array.from({ length: SLOTS }, (_, i) => 1.05 + 0.36 * Math.sin(i * 2.4 + 0.6));
/** Each scoop bites a little differently, so two colours come away in veins before they blend. */
const BITES = Array.from({ length: SLOTS }, (_, i) => 1 + 0.5 * Math.sin(i * 1.9 + 2) * Math.cos(i * 4.3));

export interface SpatulaTuning {
  pick: number;
  /** Paint film (amount per cell) the blade leaves behind. */
  film: number;
  deposit: number;
  lateral: number;
  bladeLen: number;
  /** Share of the paint standing above the film that a scoop lifts at every half cell. */
  lift: number;
}

export class PaintSim {
  readonly W: number;
  readonly H: number;
  readonly K: number;
  readonly km: FastKM;
  /** Pigment amounts, cell-major: [(y*W + x)*K + p]. */
  readonly amt: Float32Array;
  readonly total: Float32Array;
  readonly mask: Uint8Array;
  /** RGBA8: KM colour + coverage alpha (texture data). */
  readonly color: Uint8Array;
  /**
   * RGBA8 texture data: x and y of the tangent-space normal, then the mark of the
   * knife: how far along the edge the scoop was that laid this paint, and how
   * clearly the stroke shows. The shader cuts the fine grooves from the last two.
   */
  readonly normal: Uint8Array;
  /** Height in world units as half floats (displacement texture data). */
  readonly height: Uint16Array;
  /** World height of one unit of paint in one cell. */
  hScale = 34;
  /** World size of one cell (for normals). */
  cellWorld = 0.02;
  tune: SpatulaTuning = { pick: 0.42, film: 0.00105, deposit: 0.006, lateral: 0.034, bladeLen: 26, lift: 0.36 };
  private dx0 = Infinity; private dy0 = Infinity; private dx1 = -Infinity; private dy1 = -Infinity;
  version = 0;

  // Blade state.
  private load: Float64Array;
  private bladeOn = false;
  private bx = 0; private by = 0;
  private ax = 1; private ay = 0;
  private haste = 0;
  private run = 0;
  private dirx = 0; private diry = 1;
  /** How much the knife carries (sum of all scoops). */
  get carried(): number {
    let s = 0;
    for (let i = 0; i < this.load.length; i++) s += this.load[i];
    return s;
  }

  constructor(W: number, H: number, pigments: readonly number[], inside: (u: number, v: number) => boolean) {
    this.W = W;
    this.H = H;
    this.K = pigments.length;
    this.km = new FastKM(pigments);
    this.amt = new Float32Array(W * H * this.K);
    this.total = new Float32Array(W * H);
    this.mask = new Uint8Array(W * H);
    this.color = new Uint8Array(W * H * 4);
    this.normal = new Uint8Array(W * H * 4);
    this.height = new Uint16Array(W * H);
    this.load = new Float64Array(SLOTS * this.K);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) this.mask[y * W + x] = inside((x + 0.5) / W, (y + 0.5) / H) ? 1 : 0;
    for (let i = 0; i < W * H; i++) {
      this.normal[i * 4] = 128;
      this.normal[i * 4 + 1] = 128;
    }
  }

  inside(x: number, y: number): boolean {
    const ix = Math.floor(x), iy = Math.floor(y);
    return ix >= 0 && iy >= 0 && ix < this.W && iy < this.H && this.mask[iy * this.W + ix] === 1;
  }

  private touch(x0: number, y0: number, x1: number, y1: number): void {
    this.dx0 = Math.min(this.dx0, x0);
    this.dy0 = Math.min(this.dy0, y0);
    this.dx1 = Math.max(this.dx1, x1);
    this.dy1 = Math.max(this.dy1, y1);
  }

  /** Sum of every pigment on the palette and on the knife (conservation checks, saves). */
  totals(): number[] {
    const t = new Array<number>(this.K).fill(0);
    for (let i = 0; i < this.W * this.H; i++) for (let p = 0; p < this.K; p++) t[p] += this.amt[i * this.K + p];
    for (let s = 0; s < SLOTS; s++) for (let p = 0; p < this.K; p++) t[p] += this.load[s * this.K + p];
    return t;
  }

  /**
   * Lay `units` of pigment `p` (index into the level's pigments) as a soft round
   * dollop of radius `r` cells at (x, y). Only palette cells receive paint; the
   * profile is renormalised over them so exactly `units` arrive.
   */
  deposit(p: number, x: number, y: number, units: number, r: number): number {
    const v = new Float64Array(this.K);
    v[p] = units;
    return this.depositMix(v, x, y, r);
  }

  /** Lay a composition (amounts per pigment) as a soft dollop. Returns the amount laid. */
  depositMix(v: ArrayLike<number>, x: number, y: number, r: number): number {
    const R = Math.ceil(r * 1.8);
    const x0 = Math.max(0, Math.floor(x - R)), x1 = Math.min(this.W - 1, Math.ceil(x + R));
    const y0 = Math.max(0, Math.floor(y - R)), y1 = Math.min(this.H - 1, Math.ceil(y + R));
    const s2 = 2 * (r * 0.62) ** 2;
    // Thick paint never lands as a perfect disc: the outline wanders a little, differently every time.
    const seed = x * 0.37 + y * 0.61 + this.total[Math.max(0, Math.min(this.total.length - 1, Math.floor(y) * this.W + Math.floor(x)))] * 900;
    const away = (ix: number, iy: number) => {
      const dx = ix + 0.5 - x, dy = iy + 0.5 - y, a = Math.atan2(dy, dx);
      return (dx * dx + dy * dy) * (1 + 0.24 * Math.sin(a * 3 + seed) + 0.18 * Math.sin(a * 5 - seed * 1.7) + 0.12 * Math.sin(a * 9 + seed * 2.3));
    };
    let sum = 0;
    for (let iy = y0; iy <= y1; iy++) for (let ix = x0; ix <= x1; ix++) {
      const i = iy * this.W + ix;
      if (!this.mask[i]) continue;
      const d2 = away(ix, iy);
      if (d2 > R * R) continue;
      sum += Math.exp(-d2 / s2);
    }
    if (sum <= 0) return 0;
    let laid = 0;
    for (let iy = y0; iy <= y1; iy++) for (let ix = x0; ix <= x1; ix++) {
      const i = iy * this.W + ix;
      if (!this.mask[i]) continue;
      const d2 = away(ix, iy);
      if (d2 > R * R) continue;
      const cover = Math.exp(-d2 / s2), w = cover / sum;
      this.normal[i * 4 + 3] *= 1 - cover;
      for (let p = 0; p < this.K; p++) {
        const a = v[p] * w;
        if (a > 0) {
          this.amt[i * this.K + p] += a;
          this.total[i] += a;
          laid += a;
        }
      }
    }
    this.touch(x0, y0, x1, y1);
    return laid;
  }

  /**
   * Lift a little paint with the brush tip: a weighted share of everything within
   * `r` cells. Returns the composition taken (amounts per pigment), or null when
   * there is (almost) no paint there.
   */
  pickup(x: number, y: number, r: number, fraction: number): Float64Array | null {
    const R = Math.ceil(r);
    const x0 = Math.max(0, Math.floor(x - R)), x1 = Math.min(this.W - 1, Math.ceil(x + R));
    const y0 = Math.max(0, Math.floor(y - R)), y1 = Math.min(this.H - 1, Math.ceil(y + R));
    const got = new Float64Array(this.K);
    let any = 0;
    for (let iy = y0; iy <= y1; iy++) for (let ix = x0; ix <= x1; ix++) {
      const i = iy * this.W + ix;
      const d = Math.hypot(ix + 0.5 - x, iy + 0.5 - y);
      if (d > r || this.total[i] <= 1e-6) continue;
      const w = fraction * (1 - d / r) ** 0.6;
      for (let p = 0; p < this.K; p++) {
        const a = this.amt[i * this.K + p] * w;
        this.amt[i * this.K + p] -= a;
        got[p] += a;
        any += a;
      }
      this.total[i] *= 1 - w;
    }
    if (any < 1e-4) return null;
    this.touch(x0, y0, x1, y1);
    return got;
  }

  /** Paint composition under (x, y) without taking any (weighted average in radius r). */
  sample(x: number, y: number, r: number): Float64Array | null {
    const R = Math.ceil(r);
    const out = new Float64Array(this.K);
    let any = 0;
    for (let iy = Math.max(0, Math.floor(y - R)); iy <= Math.min(this.H - 1, Math.ceil(y + R)); iy++)
      for (let ix = Math.max(0, Math.floor(x - R)); ix <= Math.min(this.W - 1, Math.ceil(x + R)); ix++) {
        const d = Math.hypot(ix + 0.5 - x, iy + 0.5 - y);
        if (d > r) continue;
        const i = iy * this.W + ix;
        const w = 1 - d / r;
        for (let p = 0; p < this.K; p++) out[p] += this.amt[i * this.K + p] * w;
        any += this.total[i] * w;
      }
    return any > 1e-4 ? out : null;
  }

  amountAt(x: number, y: number): number {
    const ix = Math.floor(x), iy = Math.floor(y);
    if (ix < 0 || iy < 0 || ix >= this.W || iy >= this.H) return 0;
    return this.total[iy * this.W + ix];
  }

  // ---------------------------------------------------------------- knife
  bladeDown(x: number, y: number): void {
    this.bladeOn = true;
    this.bx = x;
    this.by = y;
    this.load.fill(0);
  }

  /** Blade orientation (unit vector along the edge) for drawing the knife. */
  get bladeAxis(): [number, number] {
    return [this.ax, this.ay];
  }

  /**
   * Drag the knife to (x, y). `haste` (0–1): a slow blade folds the colours
   * together, a fast one draws long separate veins and skips here and there.
   * Returns the distance actually travelled (cells).
   */
  bladeMove(x: number, y: number, haste = 0): number {
    if (!this.bladeOn) return 0;
    this.haste = Math.min(1, Math.max(0, haste));
    const dx = x - this.bx, dy = y - this.by;
    const len = Math.hypot(dx, dy);
    if (len < 1e-3) return 0;
    const steps = Math.min(600, Math.ceil(len / 0.5));
    const sx = dx / steps, sy = dy / steps;
    const ux = dx / len, uy = dy / len;
    // The edge turns to face the motion (perpendicular), keeping its handedness.
    let px = -uy, py = ux;
    if (px * this.ax + py * this.ay < 0) { px = -px; py = -py; }
    this.dirx = ux;
    this.diry = uy;
    for (let k = 0; k < steps; k++) {
      this.bx += sx;
      this.by += sy;
      // Turning a little at every step keeps the edge of the smear clean on tight curves.
      this.ax += (px - this.ax) * 0.16;
      this.ay += (py - this.ay) * 0.16;
      const al = Math.hypot(this.ax, this.ay) || 1;
      this.ax /= al;
      this.ay /= al;
      this.bladeStep();
    }
    return len;
  }

  private slotCenter(s: number): [number, number] {
    const f = s / (SLOTS - 1) - 0.5;
    return [this.bx + this.ax * f * this.tune.bladeLen, this.by + this.ay * f * this.tune.bladeLen];
  }

  private bladeStep(): void {
    const K = this.K, W = this.W;
    const { pick, bladeLen } = this.tune, haste = this.haste;
    const lateral = this.tune.lateral * (1.5 - 1.1 * haste);
    const film = this.tune.film * (1 - 0.3 * haste);
    this.run += 0.5;
    const rs = (bladeLen / (SLOTS - 1)) * 0.85;
    const R = Math.ceil(rs + 1);
    for (let s = 0; s < SLOTS; s++) {
      const [cx, cy] = this.slotCenter(s);
      const off = s * K;
      // 1) scrape: the blade lifts what stands above a thin film, and a share of the film itself.
      for (let iy = Math.max(0, Math.floor(cy - R)); iy <= Math.min(this.H - 1, Math.ceil(cy + R)); iy++)
        for (let ix = Math.max(0, Math.floor(cx - R)); ix <= Math.min(W - 1, Math.ceil(cx + R)); ix++) {
          const i = iy * W + ix;
          const t = this.total[i];
          if (t <= 1e-7) continue;
          const d = Math.hypot(ix + 0.5 - cx, iy + 0.5 - cy);
          if (d >= rs) continue;
          const w = 1 - d / rs;
          const lift = (Math.max(0, t - film) * this.tune.lift + Math.min(t, film) * pick) * w * BITES[s];
          const f = Math.min(1, lift / t);
          let got = 0;
          for (let p = 0; p < K; p++) {
            const a = this.amt[i * K + p] * f;
            this.amt[i * K + p] -= a;
            this.load[off + p] += a;
            got += a;
          }
          this.total[i] = Math.max(0, t - got);
        }
      // 2) lay a film of the carried paint just behind the edge; the ends squeeze out a little ridge.
      let carried = 0;
      for (let p = 0; p < K; p++) carried += this.load[off + p];
      if (carried <= 1e-7) continue;
      const end = s === 0 ? -1 : s === SLOTS - 1 ? 1 : 0;
      const back = rs + 0.7;
      const lx = cx - this.dirx * back + this.ax * end * 0.9;
      const ly = cy - this.diry * back + this.ay * end * 0.9;
      const rr = rs * 0.8;
      // Every scoop has its own nick in the edge: the smear shows the lines of the stroke.
      const want = film * (end ? 1.7 : NICKS[s]) * (1 + (0.12 + 0.3 * haste) * Math.sin(this.run * 0.55 + s * 2.1) * Math.sin(this.run * 0.13 + s)) * Math.min(1, 0.45 + carried * 14);
      let room = 0;
      const cells: number[] = [];
      const needs: number[] = [];
      for (let iy = Math.max(0, Math.floor(ly - rr)); iy <= Math.min(this.H - 1, Math.ceil(ly + rr)); iy++)
        for (let ix = Math.max(0, Math.floor(lx - rr)); ix <= Math.min(W - 1, Math.ceil(lx + rr)); ix++) {
          const i = iy * W + ix;
          if (!this.mask[i]) continue;
          const d = Math.hypot(ix + 0.5 - lx, iy + 0.5 - ly);
          if (d > rr) continue;
          const need = Math.max(0, want * (1 - 0.4 * d / rr) - this.total[i]) + carried * this.tune.deposit * 0.25 * (1 - d / rr);
          if (need <= 0) continue;
          cells.push(i);
          needs.push(need);
          room += need;
        }
      if (room <= 0) continue;
      const give = Math.min(carried, room);
      for (let c = 0; c < cells.length; c++) {
        const i = cells[c];
        const share = (needs[c] / room) * give / carried;
        let t = 0;
        for (let p = 0; p < K; p++) {
          const a = this.load[off + p] * share;
          this.amt[i * K + p] += a;
          t += a;
        }
        this.total[i] += t;
        if (t > film * 0.02) {
          const at = (((i % W) + 0.5 - this.bx) * this.ax + (Math.floor(i / W) + 0.5 - this.by) * this.ay) / bladeLen + 0.5;
          this.normal[i * 4 + 2] = Math.max(0, Math.min(255, at * 255));
          this.normal[i * 4 + 3] = 255;
        }
      }
      const keep = 1 - give / carried;
      for (let p = 0; p < K; p++) this.load[off + p] *= keep;
    }
    // 3) neighbouring scoops exchange a little paint (folding): the mix evens out pass after pass.
    if (lateral > 0) {
      for (let s = 0; s < SLOTS - 1; s++) for (let p = 0; p < K; p++) {
        const a = this.load[s * K + p], b = this.load[(s + 1) * K + p];
        const m = (b - a) * lateral;
        this.load[s * K + p] += m;
        this.load[(s + 1) * K + p] -= m;
      }
    }
    const [ex0, ey0] = this.slotCenter(0), [ex1, ey1] = this.slotCenter(SLOTS - 1);
    const M = R + 3;
    this.touch(Math.floor(Math.min(ex0, ex1) - M), Math.floor(Math.min(ey0, ey1) - M), Math.ceil(Math.max(ex0, ex1) + M), Math.ceil(Math.max(ey0, ey1) + M));
  }

  /** Lift the knife: whatever it still carries is laid back under the blade. */
  bladeUp(): void {
    if (!this.bladeOn) return;
    this.bladeOn = false;
    const rs = (this.tune.bladeLen / (SLOTS - 1)) * 2.2;
    for (let s = 0; s < SLOTS; s++) {
      const [cx, cy] = this.slotCenter(s);
      const v = this.load.subarray(s * this.K, (s + 1) * this.K);
      let c = 0;
      for (let p = 0; p < this.K; p++) c += v[p];
      if (c > 0) {
        const laid = this.depositMix(v, cx, cy, rs);
        if (laid <= 0) {
          // Blade off the palette: put it back at the nearest palette cell instead of losing it.
          const [nx, ny] = this.nearestInside(cx, cy);
          this.depositMix(v, nx, ny, rs);
        }
      }
    }
    this.load.fill(0);
  }

  private nearestInside(x: number, y: number): [number, number] {
    let best = Infinity, bx = this.W / 2, by = this.H / 2;
    for (let iy = 0; iy < this.H; iy += 2) for (let ix = 0; ix < this.W; ix += 2) {
      if (!this.mask[iy * this.W + ix]) continue;
      const d = (ix - x) ** 2 + (iy - y) ** 2;
      if (d < best) { best = d; bx = ix + 0.5; by = iy + 0.5; }
    }
    return [bx, by];
  }

  /** Wipe the palette clean. */
  clear(): void {
    this.amt.fill(0);
    this.total.fill(0);
    this.load.fill(0);
    this.touch(0, 0, this.W - 1, this.H - 1);
  }

  /**
   * Recompute colour, height and normals of the cells touched since the last
   * call. Returns true when the textures need re-uploading.
   */
  flush(): boolean {
    if (this.dx1 < this.dx0) return false;
    const W = this.W, H = this.H, K = this.K;
    const x0 = Math.max(0, this.dx0 - 1), y0 = Math.max(0, this.dy0 - 1);
    const x1 = Math.min(W - 1, this.dx1 + 1), y1 = Math.min(H - 1, this.dy1 + 1);
    this.dx0 = this.dy0 = Infinity;
    this.dx1 = this.dy1 = -Infinity;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * W + x;
      const t = this.total[i];
      if (t > 1e-5) {
        this.km.mixTo(this.amt, i * K, this.color, i * 4);
        // Even a thin smear reads as paint; only a faint film fades out.
        const a = Math.min(1, Math.max(0, (t - 0.00005) / 0.0006));
        this.color[i * 4 + 3] = Math.round(a * a * (3 - 2 * a) * 255);
      } else {
        this.color[i * 4 + 3] = 0;
      }
      this.height[i] = DataUtils.toHalfFloat(this.heightOf(t));
    }
    // Empty cells next to paint borrow its colour (alpha stays 0), so filtering never drags
    // black or stale colour into the soft edge of a smear.
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * W + x;
      if (this.total[i] > 1e-5) continue;
      let r = 0, g = 0, b = 0, n = 0;
      for (let v = Math.max(0, y - 2); v <= Math.min(H - 1, y + 2); v++) for (let u = Math.max(0, x - 2); u <= Math.min(W - 1, x + 2); u++) {
        const j = v * W + u;
        if (this.total[j] <= 1e-5) continue;
        r += this.color[j * 4];
        g += this.color[j * 4 + 1];
        b += this.color[j * 4 + 2];
        n++;
      }
      if (!n) continue;
      this.color[i * 4] = r / n;
      this.color[i * 4 + 1] = g / n;
      this.color[i * 4 + 2] = b / n;
    }
    const hx = (x: number, y: number) => this.heightOf(this.total[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))]);
    const inv = 1 / (2 * this.cellWorld);
    for (let y = Math.max(0, y0 - 1); y <= Math.min(H - 1, y1 + 1); y++) for (let x = Math.max(0, x0 - 1); x <= Math.min(W - 1, x1 + 1); x++) {
      const i = y * W + x;
      const gx = (hx(x + 1, y) - hx(x - 1, y)) * inv;
      const gy = (hx(x, y + 1) - hx(x, y - 1)) * inv;
      const l = Math.hypot(gx, gy, 1);
      this.normal[i * 4] = Math.round((-gx / l * 0.5 + 0.5) * 255);
      this.normal[i * 4 + 1] = Math.round((-gy / l * 0.5 + 0.5) * 255);
    }
    this.version++;
    return true;
  }

  /** Copy of every quantity on the palette (undo). The knife must be up. */
  snapshot(): Float32Array {
    return this.amt.slice();
  }

  restore(a: Float32Array): void {
    this.amt.set(a);
    this.load.fill(0);
    this.bladeOn = false;
    for (let i = 0; i < this.W * this.H; i++) {
      let t = 0;
      for (let p = 0; p < this.K; p++) t += this.amt[i * this.K + p];
      this.total[i] = t;
    }
    this.touch(0, 0, this.W - 1, this.H - 1);
  }

  /** True when there is no paint left on the palette. */
  get empty(): boolean {
    for (let i = 0; i < this.total.length; i++) if (this.total[i] > 1e-5) return false;
    return true;
  }

  /** Highest paint under the blade (world height), so the drawn knife rides on it. */
  bladeHeight(): number {
    let t = 0;
    for (let s = 0; s < SLOTS; s++) {
      const [x, y] = this.slotCenter(s);
      for (let k = -3; k <= 3; k += 1.5) t = Math.max(t, this.amountAt(x + this.dirx * k, y + this.diry * k));
    }
    return this.heightOf(t);
  }

  /** Paint thickness: rises fast for thin films, then gently (thick dollops don't tower). */
  heightOf(t: number): number {
    // Linear for films, levelling off: a big dollop stands about 0.2 units proud, never a tower.
    const h = this.hScale * t;
    return h / (1 + h * 3.2);
  }
}
