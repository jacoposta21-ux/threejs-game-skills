// Keyboard/mouse (pointer lock) + touch input → game intents.
export class Input {
  readonly keys = new Set<string>();
  lookDX = 0;
  lookDY = 0;
  paintHeld = false;
  aimHeld = false;
  wheel = 0;
  /** one-shot actions consumed by the game each frame */
  readonly pressed = new Set<string>();
  moveX = 0; // touch stick
  moveY = 0;
  touchActive = false;
  locked = false;
  sensitivity = 1;
  autoPaint = false;
  private disposers: (() => void)[] = [];

  constructor(private readonly canvas: HTMLCanvasElement) {
    const on = <K extends keyof DocumentEventMap>(t: K, f: (e: DocumentEventMap[K]) => void, target: Window | Document | HTMLElement = window) => {
      target.addEventListener(t, f as EventListener, { passive: false } as AddEventListenerOptions);
      this.disposers.push(() => target.removeEventListener(t, f as EventListener));
    };
    on('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      this.pressed.add(e.code);
      if (['Tab', 'Space'].includes(e.code)) e.preventDefault();
    });
    on('keyup', (e) => this.keys.delete(e.code));
    on('blur', () => this.releaseAll());
    on('mousemove', (e) => {
      if (!this.locked) return;
      // drop pointer-lock warp spikes (seen in Chrome when the cursor is re-centred)
      if (Math.abs(e.movementX) > 250 || Math.abs(e.movementY) > 250) return;
      this.lookDX += e.movementX;
      this.lookDY += e.movementY;
    });
    on('mousedown', (e) => {
      if (!this.locked) return;
      if (e.button === 0) this.paintHeld = true;
      if (e.button === 2) {
        this.aimHeld = true;
        this.pressed.add('Aim');
      }
    });
    on('mouseup', (e) => {
      if (e.button === 0) this.paintHeld = false;
      if (e.button === 2) this.aimHeld = false;
    });
    on('contextmenu', (e) => e.preventDefault());
    on('wheel', (e) => {
      if (!this.locked) return;
      this.wheel += Math.sign(e.deltaY);
    });
    on('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (!this.locked) {
        this.paintHeld = false;
        this.aimHeld = false;
        this.pressed.add('Unlocked');
      }
    }, document);
  }

  requestLock(): void {
    if (this.touchActive) return;
    try {
      const p = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      /* ignore */
    }
  }

  exitLock(): void {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  releaseAll(): void {
    this.keys.clear();
    this.paintHeld = false;
    this.aimHeld = false;
    this.moveX = 0;
    this.moveY = 0;
  }

  consume(code: string): boolean {
    if (this.pressed.has(code)) {
      this.pressed.delete(code);
      return true;
    }
    return false;
  }

  axis(): { x: number; y: number } {
    let x = this.moveX;
    let y = this.moveY;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) y += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) y -= 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    const l = Math.hypot(x, y);
    if (l > 1) {
      x /= l;
      y /= l;
    }
    return { x, y };
  }

  endFrame(): void {
    this.lookDX = 0;
    this.lookDY = 0;
    this.wheel = 0;
    this.pressed.clear();
  }

  dispose(): void {
    for (const d of this.disposers) d();
  }
}
