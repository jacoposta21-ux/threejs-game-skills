import * as THREE from 'three';
import { clamp } from '../core/math';

export interface CameraBounds { minX: number; maxX: number; minZ: number; maxZ: number }

/**
 * Orthographic isometric camera with smooth pan / zoom / yaw. Pointer and keyboard input is
 * interpreted here; taps and hovers are forwarded to the game as screen coordinates.
 *  Desktop: left click = interact, left/middle drag = pan, right drag = rotate, wheel = zoom, WASD/arrows = pan.
 *  Touch: tap = interact, one-finger drag = pan, pinch = zoom, two-finger twist = rotate.
 */
export class CameraController {
  readonly camera: THREE.OrthographicCamera;
  target = new THREE.Vector2(0, 0);
  private goal = new THREE.Vector2(0, 0);
  yaw = Math.PI / 4;
  private goalYaw = Math.PI / 4;
  pitch = 0.74; // elevation angle (rad)
  zoom = 42; // half of the visible world height
  private goalZoom = 42;
  minZoom = 14;
  maxZoom = 95;
  bounds: CameraBounds = { minX: -80, maxX: 80, minZ: -80, maxZ: 80 };
  enabled = true;
  inputEnabled = true;
  autoOrbit = 0; // rad/s, used on the main menu
  private keys = new Set<string>();
  private pointers = new Map<number, { x: number; y: number; sx: number; sy: number; button: number }>();
  private dragMode: 'none' | 'pan' | 'rotate' = 'none';
  private moved = 0;
  private pinch: { d: number; a: number; zoom: number; yaw: number; cx: number; cy: number } | null = null;
  private shakeT = 0;
  private shakeAmp = 0;
  private w = 1;
  private h = 1;
  onTap: ((x: number, y: number, touch: boolean) => void) | null = null;
  onHover: ((x: number, y: number) => void) | null = null;
  onUserMove: (() => void) | null = null;
  private listeners: [EventTarget, string, EventListener, AddEventListenerOptions?][] = [];

  constructor(private dom: HTMLElement) {
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.5, 900);
    this.bind();
  }

  private on<K extends string>(t: EventTarget, type: K, fn: (e: any) => void, opts?: AddEventListenerOptions) {
    t.addEventListener(type, fn as EventListener, opts);
    this.listeners.push([t, type, fn as EventListener, opts]);
  }

  private bind() {
    const el = this.dom;
    this.on(el, 'contextmenu', (e: Event) => e.preventDefault());
    this.on(el, 'pointerdown', (e: PointerEvent) => {
      if (!this.inputEnabled) return;
      el.setPointerCapture?.(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, button: e.button });
      this.moved = 0;
      if (this.pointers.size === 1) {
        this.dragMode = e.button === 2 ? 'rotate' : 'pan';
      } else if (this.pointers.size === 2) {
        this.dragMode = 'none';
        const [a, b] = [...this.pointers.values()];
        this.pinch = {
          d: Math.hypot(a.x - b.x, a.y - b.y), a: Math.atan2(b.y - a.y, b.x - a.x),
          zoom: this.goalZoom, yaw: this.goalYaw, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2,
        };
        this.moved = 99;
      }
    });
    this.on(el, 'pointermove', (e: PointerEvent) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) {
        if (e.pointerType === 'mouse') this.onHover?.(e.clientX, e.clientY);
        return;
      }
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      this.moved = Math.max(this.moved, Math.hypot(e.clientX - p.sx, e.clientY - p.sy));
      if (this.pointers.size >= 2 && this.pinch) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        this.goalZoom = clamp(this.pinch.zoom * (this.pinch.d / Math.max(20, d)), this.minZoom, this.maxZoom);
        let da = ang - this.pinch.a;
        while (da > Math.PI) da -= Math.PI * 2;
        while (da < -Math.PI) da += Math.PI * 2;
        if (Math.abs(da) > 0.12) this.goalYaw = this.pinch.yaw - (da - Math.sign(da) * 0.12);
        const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
        this.panPixels(cx - this.pinch.cx, cy - this.pinch.cy);
        this.pinch.cx = cx; this.pinch.cy = cy;
        this.onUserMove?.();
        return;
      }
      const threshold = e.pointerType === 'touch' ? 10 : 5;
      if (this.moved < threshold) return;
      if (this.dragMode === 'rotate') {
        this.goalYaw -= dx * 0.008;
        this.pitch = clamp(this.pitch + dy * 0.003, 0.5, 1.1);
        this.onUserMove?.();
      } else if (this.dragMode === 'pan') {
        this.panPixels(dx, dy);
        this.onUserMove?.();
      }
    });
    const up = (e: PointerEvent) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinch = null;
      const threshold = e.pointerType === 'touch' ? 12 : 6;
      if (this.pointers.size === 0 && this.moved < threshold && p.button === 0 && e.type === 'pointerup') {
        this.onTap?.(e.clientX, e.clientY, e.pointerType === 'touch');
      }
      if (this.pointers.size === 0) this.dragMode = 'none';
    };
    this.on(el, 'pointerup', up);
    this.on(el, 'pointercancel', up);
    this.on(el, 'wheel', (e: WheelEvent) => {
      if (!this.inputEnabled) return;
      e.preventDefault();
      const f = Math.exp(clamp(e.deltaY, -120, 120) * 0.0012);
      this.goalZoom = clamp(this.goalZoom * f, this.minZoom, this.maxZoom);
      this.onUserMove?.();
    }, { passive: false });
    this.on(window, 'keydown', (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      this.keys.add(e.code);
    });
    this.on(window, 'keyup', (e: KeyboardEvent) => this.keys.delete(e.code));
    this.on(window, 'blur', () => { this.keys.clear(); this.pointers.clear(); this.pinch = null; });
  }

  /** Pans so the ground point under the cursor follows the drag. */
  panPixels(dx: number, dy: number) {
    const wpp = (this.zoom * 2) / this.h;
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    const along = (dy * wpp) / Math.sin(this.pitch);
    // camera right on the ground = (cos yaw, -sin yaw); forward (away from viewer) = (-sin yaw, -cos yaw)
    this.goal.x += -c * dx * wpp - s * along;
    this.goal.y += s * dx * wpp - c * along;
    this.clampGoal();
  }

  setBounds(b: CameraBounds) {
    this.bounds = b;
    this.clampGoal();
  }

  private clampGoal() {
    const b = this.bounds;
    this.goal.x = clamp(this.goal.x, b.minX, b.maxX);
    this.goal.y = clamp(this.goal.y, b.minZ, b.maxZ);
  }

  jumpTo(x: number, z: number, zoom?: number, yaw?: number) {
    this.goal.set(x, z);
    this.target.set(x, z);
    if (zoom !== undefined) this.zoom = this.goalZoom = zoom;
    if (yaw !== undefined) this.yaw = this.goalYaw = yaw;
    this.clampGoal();
  }

  focus(x: number, z: number, zoom?: number) {
    this.goal.set(x, z);
    if (zoom !== undefined) this.goalZoom = clamp(zoom, this.minZoom, this.maxZoom);
    this.clampGoal();
  }

  /** Scripted camera move (trailer / capture hooks): eases to the goal unless snap is set. */
  shot(o: { x?: number; z?: number; zoom?: number; yaw?: number; snap?: boolean }) {
    const x = o.x ?? this.goal.x, z = o.z ?? this.goal.y;
    if (o.snap) this.jumpTo(x, z, o.zoom, o.yaw);
    else { this.focus(x, z, o.zoom); if (o.yaw !== undefined) this.goalYaw = o.yaw; }
    return { x: this.goal.x, z: this.goal.y, zoom: this.goalZoom, yaw: this.goalYaw };
  }

  zoomBy(f: number) { this.goalZoom = clamp(this.goalZoom * f, this.minZoom, this.maxZoom); }
  rotateBy(a: number) { this.goalYaw += a; }

  shake(amp: number) {
    this.shakeAmp = Math.max(this.shakeAmp, amp);
    this.shakeT = 0.45;
  }

  resize(w: number, h: number) {
    this.w = w;
    this.h = h;
  }

  update(dt: number) {
    if (this.inputEnabled) {
      const k = this.keys;
      let mx = 0, my = 0;
      if (k.has('KeyW') || k.has('ArrowUp')) my += 1;
      if (k.has('KeyS') || k.has('ArrowDown')) my -= 1;
      if (k.has('KeyA') || k.has('ArrowLeft')) mx -= 1;
      if (k.has('KeyD') || k.has('ArrowRight')) mx += 1;
      if (k.has('KeyQ')) this.goalYaw += dt * 1.6;
      if (k.has('KeyE')) this.goalYaw -= dt * 1.6;
      if (mx || my) {
        const sp = this.zoom * 1.4 * dt;
        this.panPixels((-mx * sp * this.h) / (this.zoom * 2), (my * sp * this.h * Math.sin(this.pitch)) / (this.zoom * 2));
        this.onUserMove?.();
      }
    }
    if (this.autoOrbit) this.goalYaw += this.autoOrbit * dt;
    const t = 1 - Math.exp(-dt * 9);
    this.target.lerp(this.goal, t);
    this.zoom += (this.goalZoom - this.zoom) * t;
    this.yaw += (this.goalYaw - this.yaw) * (1 - Math.exp(-dt * 10));
    this.apply(dt);
  }

  private apply(dt: number) {
    const aspect = this.w / Math.max(1, this.h);
    const cam = this.camera;
    cam.left = -this.zoom * aspect;
    cam.right = this.zoom * aspect;
    cam.top = this.zoom;
    cam.bottom = -this.zoom;
    cam.updateProjectionMatrix();
    const dist = 260;
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    let tx = this.target.x, tz = this.target.y;
    if (this.shakeT > 0) {
      this.shakeT -= dt;
      const a = this.shakeAmp * Math.max(0, this.shakeT / 0.45);
      tx += (Math.random() - 0.5) * a;
      tz += (Math.random() - 0.5) * a;
      if (this.shakeT <= 0) this.shakeAmp = 0;
    }
    cam.position.set(tx + Math.sin(this.yaw) * cp * dist, sp * dist, tz + Math.cos(this.yaw) * cp * dist);
    cam.lookAt(tx, 0, tz);
    cam.updateMatrixWorld();
  }

  /** Ground point (y = 0) under a screen position. */
  groundAt(clientX: number, clientY: number, rect: DOMRect, out = new THREE.Vector3()): THREE.Vector3 {
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -((clientY - rect.top) / rect.height) * 2 + 1;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
    const t = -ray.ray.origin.y / ray.ray.direction.y;
    return out.copy(ray.ray.origin).addScaledVector(ray.ray.direction, t);
  }

  /** Visible ground half-extent (approx radius) for shadow fitting. */
  get visibleRadius() {
    const aspect = this.w / Math.max(1, this.h);
    return Math.hypot(this.zoom * aspect, this.zoom / Math.sin(this.pitch));
  }

  dispose() {
    for (const [t, type, fn, opts] of this.listeners) t.removeEventListener(type, fn, opts);
    this.listeners = [];
  }
}
