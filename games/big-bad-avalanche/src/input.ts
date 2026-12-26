import type { RunInput, RunSim } from './sim/run';
import { halfWidthAt } from './sim/terrain';
import { clamp } from './sim/rng';
import type { Stage } from './view/stage';

/** Mouse, touch and keys, all reduced to "where should the avalanche go". */
export class Input {
  private mode: 'mouse' | 'keys' | 'touch' = 'mouse';
  private ndc = 0;
  private left = false;
  private right = false;
  private surgeHit = false;
  private finger: number | null = null;
  private fromPx = 0;
  private fromX = 0;
  private touchX: number | null = null;
  private readonly el: HTMLElement;
  /** Total steering so far; the tutorial waits for it. */
  used = 0;
  active: () => boolean = () => false;
  simNow: () => RunSim | null = () => null;
  onGesture: () => void = () => undefined;
  onKey: (code: string) => void = () => undefined;

  constructor(el: HTMLElement, stage: Stage) {
    this.el = el;
    const world = (): number => Math.abs(stage.pointerToX(1, this.simNow()!) - stage.pointerToX(-1, this.simNow()!));
    el.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') {
        if (e.pointerId !== this.finger) return;
        const s = this.simNow();
        if (!s) return;
        const lim = halfWidthAt(s.d);
        const x = this.fromX + ((e.clientX - this.fromPx) / this.el.clientWidth) * world() * 1.35;
        this.touchX = clamp(x, -lim, lim);
        // Re-anchor at the edges so the way back responds at once.
        if (this.touchX !== x) { this.fromX = this.touchX; this.fromPx = e.clientX; }
        this.used += Math.abs(e.movementX || 0) + 1;
        return;
      }
      const n = (e.clientX / this.el.clientWidth) * 2 - 1;
      this.used += Math.abs(n - this.ndc) * 200;
      this.ndc = n;
      this.mode = 'mouse';
    });
    el.addEventListener('pointerdown', (e) => {
      this.onGesture();
      if ((e.target as HTMLElement).closest('button, .screen')) return;
      if (e.pointerType === 'touch') {
        if (this.finger !== null && this.finger !== e.pointerId) { this.surgeHit = true; return; }
        this.mode = 'touch';
        this.finger = e.pointerId;
        this.fromPx = e.clientX;
        this.fromX = this.touchX = this.simNow()?.x ?? 0;
      } else if (e.button === 0 && this.active()) this.surgeHit = true;
    });
    const up = (e: PointerEvent): void => { if (e.pointerId === this.finger) this.finger = null; };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    // iOS only unlocks audio from these two.
    window.addEventListener('touchend', () => this.onGesture(), { passive: true });
    window.addEventListener('click', () => this.onGesture());
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('wheel', (e) => { if (!(e.target as HTMLElement).closest?.('.snacks')) e.preventDefault(); }, { passive: false });
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const c = e.code;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(c)) e.preventDefault();
      this.onGesture();
      // Physical key codes: A/D on QWERTY are Q/D on AZERTY.
      if (c === 'ArrowLeft' || c === 'KeyA') { this.left = true; this.mode = 'keys'; }
      else if (c === 'ArrowRight' || c === 'KeyD') { this.right = true; this.mode = 'keys'; }
      if (e.repeat) return;
      if ((c === 'Space' || c === 'ArrowUp' || c === 'KeyW') && this.active()) this.surgeHit = true;
      this.onKey(c);
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') this.left = false;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') this.right = false;
    });
    window.addEventListener('blur', () => { this.left = this.right = false; this.finger = null; });
  }

  surge(): void { this.surgeHit = true; }
  reset(): void { this.surgeHit = false; this.touchX = null; this.used = 0; }

  read(stage: Stage, sim: RunSim): RunInput {
    const surge = this.surgeHit;
    this.surgeHit = false;
    if (this.mode === 'keys') {
      const dir = (this.right ? 1 : 0) - (this.left ? 1 : 0);
      if (dir) this.used += 3;
      return { targetX: null, dir, surge };
    }
    if (this.mode === 'touch') return { targetX: this.touchX, dir: 0, surge };
    return { targetX: stage.pointerToX(this.ndc, sim), dir: 0, surge };
  }
}
