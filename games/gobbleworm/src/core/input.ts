/** Emits a steering direction and a leap intent from keyboard, mouse or touch. */
export class Input {
  x = 0; z = 0;
  mode: 'keys' | 'mouse' | 'touch' = 'keys';
  used = false;
  private keys = new Set<string>();
  private leapQ = false;
  private px = 0; private py = 0;
  private touchId = -1; private ox = 0; private oy = 0;
  private stick: HTMLElement; private knob: HTMLElement;

  constructor(surface: HTMLElement, private headScreen: () => { x: number; y: number }) {
    this.stick = document.querySelector<HTMLElement>('#stick')!;
    this.knob = document.querySelector<HTMLElement>('#knob')!;
    addEventListener('keydown', (e) => {
      if (/^(Arrow|Space)/.test(e.code)) e.preventDefault();
      if (e.code === 'Space' && !e.repeat) this.leapQ = true;
      if (KEYMAP[e.code]) { this.keys.add(e.code); this.mode = 'keys'; }
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    const clear = (): void => { this.keys.clear(); this.endTouch(); };
    addEventListener('blur', clear);
    document.addEventListener('visibilitychange', clear);
    surface.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') { if (e.button === 0) { this.setMouse(e); this.leapQ = true; } return; }
      this.mode = 'touch';
      if (this.touchId !== -1) { this.leapQ = true; return; } // second finger anywhere = leap
      this.touchId = e.pointerId; this.ox = e.clientX; this.oy = e.clientY;
      surface.setPointerCapture(e.pointerId);
      this.stick.style.cssText = `display:block;left:${e.clientX}px;top:${e.clientY}px`;
      this.knob.style.transform = '';
    });
    addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse') { if (Math.abs(e.movementX) + Math.abs(e.movementY) > 1) this.setMouse(e); return; }
      if (e.pointerId !== this.touchId) return;
      let dx = e.clientX - this.ox, dy = e.clientY - this.oy;
      const l = Math.hypot(dx, dy), R = 46;
      if (l > R) { this.ox += dx * (1 - R / l); this.oy += dy * (1 - R / l); dx *= R / l; dy *= R / l;
        this.stick.style.left = `${this.ox}px`; this.stick.style.top = `${this.oy}px`; }
      this.knob.style.transform = `translate(${dx}px,${dy}px)`;
      if (l > 6) { this.x = dx / Math.max(l, 1); this.z = dy / Math.max(l, 1); const n = Math.hypot(this.x, this.z) || 1; this.x /= n; this.z /= n; this.used = true; }
    });
    const up = (e: PointerEvent): void => { if (e.pointerId === this.touchId) this.endTouch(); };
    addEventListener('pointerup', up); addEventListener('pointercancel', up);
    surface.addEventListener('lostpointercapture', up);
    surface.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  private setMouse(e: PointerEvent): void { this.px = e.clientX; this.py = e.clientY; this.mode = 'mouse'; this.used = true; }
  private endTouch(): void { this.touchId = -1; this.stick.style.display = 'none'; if (this.mode === 'touch') this.x = this.z = 0; }
  leap(): void { this.leapQ = true; }
  takeLeap(): boolean { const l = this.leapQ; this.leapQ = false; return l; }
  update(): void {
    if (this.mode === 'keys') {
      let x = 0, z = 0;
      for (const k of this.keys) { x += KEYMAP[k][0]; z += KEYMAP[k][1]; }
      const l = Math.hypot(x, z); this.x = l ? x / l : 0; this.z = l ? z / l : 0;
      if (l) this.used = true;
    } else if (this.mode === 'mouse') {
      const h = this.headScreen(), dx = this.px - h.x, dy = (this.py - h.y) * 1.25, l = Math.hypot(dx, dy);
      if (l > 26) { this.x = dx / l; this.z = dy / l; } else this.x = this.z = 0;
    }
  }
}
// event.code is physical, so this is WASD on QWERTY and ZQSD on AZERTY.
const KEYMAP: Record<string, [number, number]> = {
  KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};
