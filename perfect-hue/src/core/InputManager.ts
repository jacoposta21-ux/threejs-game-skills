import type { SceneManager } from '../rendering/SceneManager';

export interface InputTarget {
  tubeDown(i: number): void;
  release(): void;
  hover(i: number): void;
  key(action: 'undo' | 'restart' | 'hint' | 'back' | 'extra'): void;
}

/**
 * Pointer (mouse/touch/pen) and keyboard input mapped to game intents. Hold is
 * released on pointerup, pointercancel, lostpointercapture, window blur and tab
 * hide so a pour can never get stuck on.
 */
export class InputManager {
  target: InputTarget | null = null;
  enabled = true;
  private heldKey: string | null = null;

  constructor(private canvas: HTMLCanvasElement, private scene: SceneManager) {
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onUp);
    canvas.addEventListener('lostpointercapture', this.onUp);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('blur', this.onUp);
    document.addEventListener('visibilitychange', () => document.hidden && this.onUp());
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKeyUp);
    // Stop page scroll / zoom gestures from stealing play input on mobile.
    document.addEventListener('touchmove', (e) => {
      if ((e.target as HTMLElement)?.closest?.('.scrollable')) return;
      e.preventDefault();
    }, { passive: false });
    document.addEventListener('gesturestart', (e) => e.preventDefault());
  }

  private onDown = (e: PointerEvent) => {
    if (!this.enabled || !this.target) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const i = this.scene.hitTest(e.clientX, e.clientY);
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    if (i >= 0) this.target.tubeDown(i);
    else this.target.tubeDown(-1);
  };

  private onMove = (e: PointerEvent) => {
    if (!this.enabled || !this.target || e.pointerType !== 'mouse') return;
    this.target.hover(this.scene.hitTest(e.clientX, e.clientY));
    this.canvas.style.cursor = this.scene.hitTest(e.clientX, e.clientY) >= 0 ? 'pointer' : 'default';
  };

  private onUp = () => {
    this.target?.release();
  };

  private onKey = (e: KeyboardEvent) => {
    if (!this.enabled || !this.target) return;
    const el = document.activeElement as HTMLElement | null;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return;
    if (document.querySelector('.modal.open')) return;
    const keys = '1234567890-=';
    const idx = keys.indexOf(e.key);
    if (idx >= 0) {
      if (e.repeat) return;
      this.heldKey = e.key;
      this.target.tubeDown(idx);
      e.preventDefault();
      return;
    }
    const k = e.key.toLowerCase();
    if (k === 'z' || k === 'backspace' || k === 'u') this.target.key('undo');
    else if (k === 'r') this.target.key('restart');
    else if (k === 'h') this.target.key('hint');
    else if (k === 'escape') this.target.key('back');
    else if (k === 'e') this.target.key('extra');
    else return;
    e.preventDefault();
  };

  private onKeyUp = (e: KeyboardEvent) => {
    if (this.heldKey === e.key) {
      this.heldKey = null;
      this.target?.release();
    }
  };
}
