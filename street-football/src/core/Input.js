// Converts keyboard and touch into per-frame game intents (the mouse only focuses the game).
// Gameplay reads `intents` only; it never touches DOM events directly.

const MOVE_KEYS = {
  KeyW: [0, 1], ArrowUp: [0, 1],
  KeyS: [0, -1], ArrowDown: [0, -1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
};

// Two keyboard zones, no mouse. Left hand: WASD + Shift (sprint). Right hand:
//      U tackle   I flair   O switch
//      J shoot    K pass    L skill      H gamebreaker
// The older single-hand keys (Space, E, R, F, Q, G) still work as aliases.
const ACTION_KEYS = {
  KeyJ: 'shoot',
  KeyK: 'pass',
  KeyL: 'skill',
  KeyI: 'skill2',
  KeyU: 'tackle',
  KeyO: 'switch',
  KeyH: 'special',
  Space: 'pass',
  KeyE: 'skill',
  KeyR: 'skill2',
  KeyF: 'tackle',
  KeyQ: 'switch',
  KeyG: 'special',
  Escape: 'pause',
  KeyP: 'pause',
  KeyM: 'pause',
};

export class Input {
  constructor(canvas, touchRoot) {
    this.canvas = canvas;
    this.keys = new Set();
    this.held = { shoot: false, pass: false, sprint: false };
    this.pressed = new Set();
    this.released = new Set();
    this.touchMove = { x: 0, y: 0, active: false };
    this.touchHeld = { shoot: false, pass: false, sprint: false };
    this.enabled = true;
    this.lastDevice = 'keyboard';
    this.intents = {
      moveX: 0, moveY: 0, sprint: false,
      shootHeld: false, shootPressed: false, shootReleased: false,
      passPressed: false, passHeld: false, passReleased: false,
      skillPressed: false, skill2Pressed: false, specialPressed: false, switchPressed: false,
      tacklePressed: false, pausePressed: false, anyPressed: false,
    };
    this.disposers = [];
    this.bindKeyboard();
    this.bindMouse();
    if (touchRoot) this.bindTouch(touchRoot);
  }

  listen(target, type, fn, opts) {
    target.addEventListener(type, fn, opts);
    this.disposers.push(() => target.removeEventListener(type, fn, opts));
  }

  bindKeyboard() {
    this.listen(window, 'keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      const gameKey = MOVE_KEYS[e.code] || ACTION_KEYS[e.code] || e.code === 'ShiftLeft' || e.code === 'ShiftRight';
      if (gameKey) e.preventDefault();
      this.lastDevice = 'keyboard';
      if (e.repeat) return;
      this.keys.add(e.code);
      const action = ACTION_KEYS[e.code];
      if (action) {
        this.pressed.add(action);
        if (action in this.held) this.held[action] = true;
      }
      this.pressed.add('any');
    });
    this.listen(window, 'keyup', (e) => {
      this.keys.delete(e.code);
      const action = ACTION_KEYS[e.code];
      if (action) {
        // Two keys can share an action: it is released when the last of them comes up.
        for (const code of this.keys) if (ACTION_KEYS[code] === action) return;
        this.released.add(action);
        if (action in this.held) this.held[action] = false;
      }
    });
    // Losing focus must never leave a key stuck down.
    this.listen(window, 'blur', () => this.releaseAll());
  }

  bindMouse() {
    // Inside an iframe (CrazyGames) keys only arrive once the game has focus.
    this.listen(this.canvas, 'pointerdown', () => {
      this.canvas.focus({ preventScroll: true });
      this.pressed.add('any'); // a click or tap still skips the replay
    });
    this.listen(this.canvas, 'contextmenu', (e) => e.preventDefault());
  }

  bindTouch(root) {
    const zone = root.querySelector('#touch-zone');
    const stick = root.querySelector('#touch-stick');
    const knob = root.querySelector('#touch-knob');
    const hint = root.querySelector('#touch-hint');
    let stickPointer = null;
    let origin = { x: 0, y: 0 };
    const home = { left: stick.style.left, bottom: stick.style.bottom, top: stick.style.top };
    const radius = () => stick.getBoundingClientRect().width * 0.42;

    const moveKnob = (dx, dy) => {
      knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    };
    const endStick = () => {
      stickPointer = null;
      this.touchMove = { x: 0, y: 0, active: false };
      this.touchHeld.sprint = false;
      moveKnob(0, 0);
      stick.classList.remove('active', 'sprint');
      // Back to its resting spot.
      stick.style.left = home.left;
      stick.style.top = home.top;
      stick.style.bottom = home.bottom;
    };
    // Floating stick: it appears under the thumb wherever it lands on the left half.
    this.listen(zone, 'pointerdown', (e) => {
      if (stickPointer != null) return;
      e.preventDefault();
      this.lastDevice = 'touch';
      stickPointer = e.pointerId;
      zone.setPointerCapture(e.pointerId);
      const size = stick.offsetWidth;
      const x = Math.max(size / 2 + 8, e.clientX);
      const y = Math.min(window.innerHeight - size / 2 - 8, Math.max(size / 2 + 8, e.clientY));
      stick.style.left = `${x - size / 2}px`;
      stick.style.top = `${y - size / 2}px`;
      stick.style.bottom = 'auto';
      origin = { x, y };
      stick.classList.add('active');
      this.pressed.add('any');
    });
    this.listen(zone, 'pointermove', (e) => {
      if (e.pointerId !== stickPointer) return;
      const rad = radius();
      let dx = e.clientX - origin.x;
      let dy = e.clientY - origin.y;
      const len = Math.hypot(dx, dy);
      if (len > rad) {
        dx = (dx / len) * rad;
        dy = (dy / len) * rad;
      }
      moveKnob(dx, dy);
      const mag = Math.min(1, len / rad);
      const dead = 0.12;
      const scale = mag < dead ? 0 : (mag - dead) / (1 - dead) / Math.max(mag, 1e-6);
      this.touchMove = { x: (dx / rad) * scale, y: (-dy / rad) * scale, active: true };
      // Pushed to the rim: sprint (the stick turns orange).
      const sprint = mag > 0.92;
      if (sprint !== this.touchHeld.sprint) {
        this.touchHeld.sprint = sprint;
        stick.classList.toggle('sprint', sprint);
        if (sprint) hint?.classList.add('gone');
      }
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      this.listen(zone, type, (e) => {
        if (e.pointerId === stickPointer) endStick();
      });
    }

    for (const button of root.querySelectorAll('[data-action]')) {
      // A slot's action follows the play (shoot ↔ tackle...): read it when touched,
      // and release the same action that was pressed.
      let action = null;
      let pointer = null;
      const release = (e) => {
        if (e.pointerId !== pointer) return;
        pointer = null;
        button.classList.remove('flash');
        void button.offsetWidth;
        button.classList.add('flash');
        button.classList.remove('pressed');
        if (action in this.touchHeld) this.touchHeld[action] = false;
        this.released.add(action);
      };
      this.listen(button, 'pointerdown', (e) => {
        e.preventDefault();
        this.lastDevice = 'touch';
        action = button.dataset.action;
        if (!action) return; // a slot with nothing to do right now
        pointer = e.pointerId;
        button.setPointerCapture(e.pointerId);
        button.classList.add('pressed');
        navigator.vibrate?.(8);
        if (action in this.touchHeld) this.touchHeld[action] = true;
        this.pressed.add(action);
        this.pressed.add('any');
      });
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        this.listen(button, type, release);
      }
    }
  }

  releaseAll() {
    this.keys.clear();
    for (const k of Object.keys(this.held)) {
      if (this.held[k]) this.released.add(k);
      this.held[k] = false;
    }
    for (const k of Object.keys(this.touchHeld)) this.touchHeld[k] = false;
    this.touchMove = { x: 0, y: 0, active: false };
  }

  /** Build this frame's intents. Call once per rendered frame, before gameplay. */
  poll() {
    const it = this.intents;
    let x = 0;
    let y = 0;
    for (const code of this.keys) {
      const dir = MOVE_KEYS[code];
      if (dir) {
        x += dir[0];
        y += dir[1];
      }
    }
    if (this.touchMove.active) {
      x = this.touchMove.x;
      y = this.touchMove.y;
    }
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    const on = this.enabled;
    it.moveX = on ? x : 0;
    it.moveY = on ? y : 0;
    it.sprint = on && (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchHeld.sprint);
    it.shootHeld = on && (this.held.shoot || this.touchHeld.shoot);
    it.shootPressed = on && this.pressed.has('shoot');
    it.shootReleased = on && this.released.has('shoot');
    it.passPressed = on && this.pressed.has('pass');
    it.passHeld = on && (this.held.pass || this.touchHeld.pass);
    it.passReleased = on && this.released.has('pass');
    it.skill2Pressed = on && this.pressed.has('skill2');
    it.specialPressed = on && this.pressed.has('special');
    it.skillPressed = on && this.pressed.has('skill');
    it.switchPressed = on && this.pressed.has('switch');
    it.slidePressed = on && this.pressed.has('slide');
    it.tacklePressed = on && (this.pressed.has('tackle') || it.slidePressed);
    it.pausePressed = this.pressed.has('pause');
    it.anyPressed = this.pressed.has('any');
    this.pressed.clear();
    this.released.clear();
    return it;
  }

  dispose() {
    for (const d of this.disposers) d();
    this.disposers = [];
  }
}
