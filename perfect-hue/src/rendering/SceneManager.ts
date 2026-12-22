import * as THREE from 'three';
import { TubeView, type GlassStyle } from './GlassTube';
import { PouringAnimation } from './PouringAnimation';
import { ParticleSystem } from './ParticleSystem';
import { backgroundVertex, backgroundFragment } from './shaders/background';
import type { ShapeId } from './TubeShape';
import type { Palette, SupportKind } from '../services/Cosmetics';

export type Quality = 'low' | 'medium' | 'high';

export interface TubeSpec {
  capacity: number;
  isTarget: boolean;
}

export interface Insets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface ScreenRect {
  x: number;
  y: number;
  w: number;
  h: number;
  topX: number;
  topY: number;
  bottomY: number;
}

const FOV = 30;
const ELEVATION = 0.16; // camera looks slightly down so liquid surfaces read

function makeShadowTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,0.9)');
  grd.addColorStop(0.5, 'rgba(255,255,255,0.35)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Owns the WebGL renderer, camera, theme background, tube views, shelves,
 * pouring animation and particles. Lays tubes out in one or more rows and fits
 * the camera to the space left between the HUD insets.
 */
export class SceneManager {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);
  readonly pour = new PouringAnimation();
  readonly particles = new ParticleSystem();
  tubes: TubeView[] = [];
  private bg: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private shelves = new THREE.Group();
  private tubeRoot = new THREE.Group();
  private shadowTex = makeShadowTexture();
  private glass: GlassStyle = {
    tint: new THREE.Color(1, 1, 1), frost: 0, smoke: 0, wall: new THREE.Color('#F3EEE6'), wallLow: new THREE.Color('#E6DDCF'),
    dark: 0, ink: new THREE.Color('#2A2622'), shadow: new THREE.Color('#5A4A38'), mixStyle: 0, mixSpeed: 1,
  };
  private support = { kind: 'oak' as SupportKind, top: new THREE.Color('#C9A57A'), front: new THREE.Color('#A9845A'), grain: 1 };
  /** Set while the WebGL context is lost; rendering resumes when it is restored. */
  contextLost = false;
  private shapeId: ShapeId = 'classic';
  private insets: Insets = { top: 0, bottom: 0, left: 0, right: 0 };
  /** Portrait lab: sit the station on the bottom of its box instead of centring it. */
  anchorBottom = false;
  private bounds = new THREE.Box3();
  private time = 0;
  private lastFrame = performance.now();
  private running = true;
  private frame = 0;
  private quality: Quality = 'high';
  private dprCap = 2;
  private adaptiveScale = 1;
  private slowFrames = 0;
  private fastFrames = 0;
  private frameTimes: number[] = [];
  reducedMotion = false;
  paused = false;
  onFrame: ((dt: number) => void) | null = null;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance', stencil: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping; // liquids must show their true colour
    // Transparent: the atelier (wall, window, table) is a static DOM layer behind the canvas.
    this.renderer.setClearColor(0x000000, 0);
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
    });
    // Any input wakes the lab to full frame rate (see loop()).
    for (const ev of ['pointerdown', 'pointermove', 'keydown', 'resize', 'wheel'] as const) window.addEventListener(ev, () => this.poke(), { passive: true });
    canvas.addEventListener('webglcontextrestored', () => {
      // three.js re-uploads geometry, programs and textures lazily on the next render.
      this.contextLost = false;
      this.resize();
    });

    this.bg = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        vertexShader: backgroundVertex,
        fragmentShader: backgroundFragment,
        depthWrite: false,
        depthTest: false,
        uniforms: {
          uWall: { value: new THREE.Color() },
          uWallLow: { value: new THREE.Color() },
          uAspect: { value: 1 },
          uDark: { value: 0 },
          uHorizon: { value: 0.3 },
        },
      }),
    );
    this.bg.frustumCulled = false;
    this.bg.renderOrder = -100;
    this.bg.visible = false;
    this.scene.add(this.bg, this.particles.group, this.shelves, this.tubeRoot, this.pour.stream);
    this.pour.particles = this.particles;

    window.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      this.running = !document.hidden;
      if (this.running) {
        this.lastFrame = performance.now();
        // Exactly one frame chain: drop the callback queued before the tab was hidden.
        cancelAnimationFrame(this.rafId);
        this.loop();
      }
    });
    this.resize();
    this.loop();
  }

  // ---------------------------------------------------------------- settings
  setTheme(p: Palette, dark: boolean): void {
    const u = this.bg.material.uniforms;
    u.uWall.value.set(p.wall);
    u.uWallLow.value.set(p.wallLow);
    u.uDark.value = dark ? 1 : 0;
    this.renderer.setClearColor(0x000000, 0);
    this.particles.setTheme(p.ink, !dark);
    this.glass.wall.set(p.wall);
    this.glass.wallLow.set(p.wallLow);
    this.glass.dark = dark ? 1 : 0;
    this.glass.ink.set(dark ? '#F4F0EA' : p.ink);
    this.glass.shadow.set(p.shadow);
    this.restyle();
  }

  setGlass(frost: number, smoke: number, amber: boolean): void {
    this.glass.frost = frost;
    this.glass.smoke = smoke;
    this.glass.tint.set(amber ? '#ffd9a0' : '#ffffff');
    this.restyle();
  }

  setMixing(style: number, speed: number): void {
    this.glass.mixStyle = style;
    this.glass.mixSpeed = speed;
    this.restyle();
  }

  setSupport(kind: SupportKind, top: string, front: string, grain: number): void {
    this.support.kind = kind;
    this.support.top.set(top);
    this.support.front.set(front);
    this.support.grain = grain;
    this.rebuildShelves();
  }

  private restyle(): void {
    for (const t of this.tubes) t.setStyle(this.glass);
    this.rebuildShelves();
  }

  setShape(shape: ShapeId): void {
    this.shapeId = shape;
  }

  /** Atelier set: pigment jars, and a larger mixing vessel for the last container. */
  private shapeFor(mixing: boolean): ShapeId {
    if (this.shapeId === 'jar') return mixing ? 'vessel' : 'jar';
    return this.shapeId;
  }

  setQuality(q: Quality): void {
    this.quality = q;
    this.dprCap = q === 'low' ? 1 : q === 'medium' ? 1.5 : 2;
    this.adaptiveScale = 1;
    this.particles.density = q === 'low' ? 0.4 : q === 'medium' ? 0.7 : 1;
    for (const t of this.tubes) t.detail = q === 'low' ? 0 : 1;
    this.resize();
  }

  setReducedMotion(on: boolean): void {
    this.reducedMotion = on;
    this.particles.reducedMotion = on;
    this.pour.speed = on ? 0.5 : 1;
    for (const t of this.tubes) t.reducedMotion = on;
  }

  /** Show or hide the shelf and its tubes (the background wall stays). */
  setPropsVisible(v: boolean): void {
    this.tubeRoot.visible = v;
    this.propsOn = v;
    this.shelves.visible = v && !this.kitRacks;
    this.onLayout?.();
  }

  /** The art kit's wooden racks (DOM, behind the canvas) replace the 3D shelves. */
  kitRacks = true;
  private propsOn = true;
  /** Called after every layout / camera fit, e.g. to align the kit racks. */
  onLayout: (() => void) | null = null;
  private rackSpans: { x0: number; x1: number; baseY: number; rowH: number }[] = [];

  /**
   * Screen rectangles (CSS px) for the pigment racks: one per row, from the left edge
   * of the first dispenser to the right edge of the last, standing on the row's base.
   * `base` is the y where the dispensers' feet are; `rowH` the row pitch in pixels.
   */
  rackRects(): { left: number; right: number; base: number; rowH: number }[] {
    if (!this.propsOn || !this.tubeRoot.visible || !this.tubes.length) return [];
    const { w, h } = this.viewSize();
    const pr = (x: number, y: number) => {
      const v = new THREE.Vector3(x, y, 0).project(this.camera);
      return { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h };
    };
    return this.rackSpans.map((r) => {
      const a = pr(r.x0, r.baseY), b = pr(r.x1, r.baseY), c = pr(r.x0, r.baseY + r.rowH);
      return { left: a.x, right: b.x, base: a.y, rowH: a.y - c.y };
    });
  }

  setInsets(i: Insets): void {
    this.insets = i;
    if (this.tubes.length) this.layout();
    else this.fitCamera();
  }

  // ---------------------------------------------------------------- tubes
  buildTubes(specs: TubeSpec[]): void {
    this.pour.cancel();
    for (const t of this.tubes) {
      this.tubeRoot.remove(t.group);
      this.tubeRoot.remove(t.shadow);
      t.dispose();
    }
    this.tubes = specs.map((s, i) => {
      const v = new TubeView(i, this.shapeFor(i === specs.length - 1 && specs.length > 1), s.capacity, s.isTarget, this.glass, this.shadowTex);
      v.reducedMotion = this.reducedMotion;
      v.detail = this.quality === 'low' ? 0 : 1;
      this.tubeRoot.add(v.shadow, v.group);
      return v;
    });
    this.layout();
  }

  addTube(spec: TubeSpec): TubeView {
    const v = new TubeView(this.tubes.length, this.shapeFor(false), spec.capacity, spec.isTarget, this.glass, this.shadowTex);
    v.reducedMotion = this.reducedMotion;
    this.tubes.push(v);
    this.tubeRoot.add(v.shadow, v.group);
    this.layout();
    return v;
  }

  private rows: number[][] = [];
  /** With many dispensers the mixing jar stands in its own column beside all rows. */
  private sideJar = false;
  private shelfSpans: { x: number; w: number; y: number }[] = [];

  /** Choose 1–3 rows (jar inline, or in a side column) to maximise container size. */
  layout(): void {
    this.poke();
    const n = this.tubes.length;
    if (!n) return;
    const { w, h } = this.viewSize();
    const availW = Math.max(100, w - this.insets.left - this.insets.right);
    const availH = Math.max(100, h - this.insets.top - this.insets.bottom);
    const aspect = availW / availH;
    let best: { rows: number[][]; side: boolean; score: number } | null = null;
    this.spread = 1;
    // Targets prefer the last row; others fill earlier rows.
    const order = this.tubes.map((_t, i) => i).sort((a, b) => Number(this.tubes[a].isTarget) - Number(this.tubes[b].isTarget));
    for (const side of [false, true]) {
      if (side && n < 5) continue;
      const items = side ? order.slice(0, -1) : order;
      for (let r = 1; r <= Math.min(3, items.length); r++) {
        if (side && r === 1) continue;
        const per = Math.ceil(items.length / r);
        const rows: number[][] = [];
        for (let k = 0; k < r; k++) rows.push(items.slice(k * per, (k + 1) * per));
        if (rows.some((x) => x.length === 0)) continue;
        if (side) rows[rows.length - 1].push(order[order.length - 1]);
        const size = this.measure(rows, side);
        // Scale factor that fits the content into the available aspect.
        const scale = Math.min(aspect / size.w, 1 / size.h);
        // Touch first: dispensers narrower than a comfortable finger lose.
        const touchPx = this.spacing() * scale * availH;
        const score = scale * Math.min(1, touchPx / 44) ** 2;
        if (!best || score > best.score * 1.04) best = { rows, side, score };
      }
    }
    this.rows = best!.rows;
    this.sideJar = best!.side;
    // When height is the limit, spread the dispensers into the spare width:
    // same size, wider gaps, so every dispenser gets a broader touch area.
    this.spread = 1;
    const size = this.measure(this.rows, this.sideJar);
    const room = (aspect * size.h) / size.w;
    this.spread = Math.max(1, Math.min(1.6, room * 0.92));
    this.placeRows();
    this.rebuildShelves();
    this.fitCamera();
  }

  /**
   * Pixel height the pigment station needs when given `widthPx` of width, using the
   * row split the layout would choose for a tall-enough box (portrait phones).
   */
  stationHeightFor(widthPx: number): number {
    const n = this.tubes.length;
    if (!n) return 0;
    const saved = this.spread;
    this.spread = 1;
    const order = this.tubes.map((_t, i) => i);
    // Keep each dispenser at least ~52px wide: as many per row as fit.
    const perMax = Math.max(2, Math.floor(widthPx / 58));
    const r = Math.min(3, Math.ceil(n / perMax));
    const per = Math.ceil(n / r);
    const rows: number[][] = [];
    for (let k = 0; k < r; k++) rows.push(order.slice(k * per, (k + 1) * per));
    const size = this.measure(rows.filter((x) => x.length), false);
    this.spread = saved;
    // Perspective and labels: ~12% on top of the flat measure.
    return (widthPx * size.h) / size.w * 1.12;
  }

  /** Screen y (CSS px) of the top of the pigment station as currently framed. */
  stationScreenTop(): number {
    if (this.bounds.isEmpty()) return 0;
    const { h } = this.viewSize();
    const v = new THREE.Vector3(0, this.bounds.max.y, 0).project(this.camera);
    return (-v.y * 0.5 + 0.5) * h;
  }

  private spread = 1;
  private spacing(): number {
    return (this.tubes[0].shape.spec.radius * 2 + 0.42) * this.spread;
  }

  private rowHeight(row: number[], side: boolean, last: boolean): number {
    const ids = side && last ? row.slice(0, -1) : row;
    return Math.max(...ids.map((i) => this.tubes[i].shape.height)) + 1.05; // labels above/below
  }

  private measure(rows: number[][], side = false): { w: number; h: number } {
    const sp = this.spacing();
    let w = 0, h = 0;
    rows.forEach((row, r) => {
      const last = r === rows.length - 1;
      w = Math.max(w, (side && last ? row.length - 1 : row.length) * sp);
      h += this.rowHeight(row, side, last);
    });
    if (side) {
      const jar = rows[rows.length - 1][rows[rows.length - 1].length - 1];
      w += sp * 1.15;
      h = Math.max(h, this.tubes[jar].shape.height + 1.05);
    }
    return { w: w + 0.3, h };
  }

  private placeRows(): void {
    const sp = this.spacing();
    const side = this.sideJar;
    const rows = this.rows;
    const size = this.measure(rows, side);
    const heights = rows.map((row, r) => this.rowHeight(row, side, r === rows.length - 1));
    const per = Math.max(...rows.map((row, r) => (side && r === rows.length - 1 ? row.length - 1 : row.length)));
    const blockW = side ? per * sp + sp * 1.15 : 0;
    this.bounds.makeEmpty();
    this.shelfSpans = [];
    this.rackSpans = [];
    // Stack rows from the bottom of the content box upwards.
    let base = -size.h / 2;
    for (let r = rows.length - 1; r >= 0; r--) {
      const row = rows[r];
      const last = r === rows.length - 1;
      const baseY = base + 0.45; // room for the label under the tube
      const disp = side && last ? row.slice(0, -1) : row;
      const width = (disp.length - 1) * sp;
      const x0 = side ? -blockW / 2 + sp / 2 + ((per - disp.length) * sp) / 2 : -width / 2;
      disp.forEach((idx, k) => this.placeTube(idx, x0 + k * sp, baseY, sp));
      if (disp.length) this.rackSpans.push({ x0: x0 - sp / 2, x1: x0 + (disp.length - 1) * sp + sp / 2, baseY, rowH: heights[r] });
      let sx = side ? -blockW / 2 + (per * sp) / 2 : 0, sw = disp.length * sp + 0.5;
      if (side && last) {
        const jar = row[row.length - 1];
        const jx = blockW / 2 - (sp * 1.15) / 2;
        this.placeTube(jar, jx, baseY, sp);
        const left = Math.min(x0 - sp / 2, jx - sp / 2) - 0.25, right = jx + sp / 2 + 0.25;
        sx = (left + right) / 2;
        sw = right - left;
      }
      this.shelfSpans.push({ x: sx, w: sw, y: baseY });
      base += heights[r];
    }
  }

  private placeTube(idx: number, x: number, baseY: number, sp: number): void {
    this.tubes[idx].setHome(x, baseY, 0);
    this.bounds.expandByPoint(new THREE.Vector3(x - sp / 2, baseY - 0.42, 0));
    this.bounds.expandByPoint(new THREE.Vector3(x + sp / 2, baseY + this.tubes[idx].shape.height + 0.55, 0));
  }

  private rebuildShelves(): void {
    for (const c of [...this.shelves.children]) {
      this.shelves.remove(c);
      const m = c as THREE.Mesh;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    for (const span of this.shelfSpans) {
      const y = span.y;
      const width = span.w;
      const geo = new THREE.BoxGeometry(width, 0.16, 1.1, 1, 1, 1);
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTop: { value: this.support.top.clone() },
          uFront: { value: this.support.front.clone() },
          uW: { value: width },
          uGrain: { value: this.support.grain },
          uSeed: { value: y * 3.1 },
        },
        vertexShader: /* glsl */ `varying vec3 vN; varying vec3 vP; void main(){ vN = normal; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: /* glsl */ `uniform vec3 uTop; uniform vec3 uFront; uniform float uW; uniform float uGrain; uniform float uSeed; varying vec3 vN; varying vec3 vP;
          float h1(float x){ return fract(sin(x * 127.1 + uSeed) * 43758.5); }
          float n1(float x){ float i = floor(x); float f = fract(x); return mix(h1(i), h1(i + 1.0), f * f * (3.0 - 2.0 * f)); }
          void main(){
            bool top = vN.y > 0.5; bool front = vN.z > 0.5;
            vec3 c = top ? uTop : (front ? uFront : uFront * 0.86);
            float x = vP.x, z = vP.z;
            // Material grain: 1 wood, 2 marble veins, 3 brushed metal.
            if (uGrain > 0.5 && uGrain < 1.5) { float a = top ? z : vP.y * 6.0; float g = n1(a * 9.0 + n1(x * 0.6) * 3.0) * 0.6 + n1(a * 31.0 + x * 0.3) * 0.4; float rings = 0.5 + 0.5 * sin(a * 40.0 + n1(x * 0.9) * 6.0 + n1(x * 3.1) * 1.5); c *= 0.84 + g * 0.22 + rings * 0.08; }
            else if (uGrain > 1.5 && uGrain < 2.5) { float v = abs(sin(x * 1.7 + z * 2.3 + n1(x * 2.0 + z) * 4.0)); c *= 1.0 - smoothstep(0.08, 0.0, v) * 0.12; }
            else if (uGrain > 2.5) { c *= 0.95 + n1(z * 140.0 + x * 0.2) * 0.1; }
            // Soft studio light: the top catches the softbox toward the back, a thin bright bevel on the front edge.
            if (top) c *= mix(0.94, 1.06, smoothstep(0.55, -0.55, z));
            if (front) { c *= mix(0.88, 1.0, smoothstep(-0.08, 0.08, vP.y)); c = mix(c, vec3(1.0), smoothstep(0.05, 0.08, vP.y) * 0.18); }
            // Ends fade softly into the backdrop.
            float edge = smoothstep(uW * 0.5, uW * 0.5 - 0.7, abs(x));
            gl_FragColor = vec4(c, 1.0);
            gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * 0.97, 1.0 - edge);
          #include <colorspace_fragment>
          }`,
      });
      const shelf = new THREE.Mesh(geo, mat);
      shelf.position.set(span.x, y - 0.085, 0.05);
      shelf.renderOrder = -2;
      this.shelves.add(shelf);
    }
    this.shelves.visible = this.propsOn && !this.kitRacks;
  }

  /** The backdrop sweep curves into the table just behind the lowest shelf. */
  private updateHorizon(): void {
    let low = -1;
    if (this.rows.length && this.tubes.length) low = this.tubes[this.rows[this.rows.length - 1][0]].home.y;
    const v = new THREE.Vector3(0, low, -0.5).project(this.camera);
    this.bg.material.uniforms.uHorizon.value = THREE.MathUtils.clamp(v.y * 0.5 + 0.5, 0.05, 0.8);
  }

  private viewSize(): { w: number; h: number } {
    return { w: Math.max(1, this.canvas.clientWidth), h: Math.max(1, this.canvas.clientHeight) };
  }

  fitCamera(): void {
    const { w, h } = this.viewSize();
    this.camera.aspect = w / h;
    const availW = Math.max(80, w - this.insets.left - this.insets.right);
    const availH = Math.max(80, h - this.insets.top - this.insets.bottom);
    if (this.bounds.isEmpty()) this.bounds.set(new THREE.Vector3(-2, -1, 0), new THREE.Vector3(2, 3, 0));
    const size = this.bounds.getSize(new THREE.Vector3());
    const center = this.bounds.getCenter(new THREE.Vector3());
    const vFov = (FOV * Math.PI) / 180;
    // Distance so the content fits the available pixel box.
    const needH = size.y / (availH / h);
    const needW = size.x / (availW / w) / this.camera.aspect;
    const dist = (Math.max(needH, needW) / 2 / Math.tan(vFov / 2)) * 1.04;
    this.camera.position.set(center.x, center.y + dist * ELEVATION, dist);
    this.camera.lookAt(center.x, center.y, 0);
    let dy = (this.insets.top - this.insets.bottom) / 2;
    if (this.anchorBottom) {
      // Width-limited station: rest it on the bottom of its box (on the table, by the controls).
      const visibleH = 2 * dist * Math.tan(vFov / 2);
      const contentPx = (size.y / visibleH) * h;
      dy += Math.max(0, availH - contentPx) / 2;
    }
    const dx = (this.insets.left - this.insets.right) / 2;
    this.camera.setViewOffset(w, h, -dx, -dy, w, h);
    this.camera.updateProjectionMatrix();
    this.bg.material.uniforms.uAspect.value = w / h;
    this.updateHorizon();
    this.onLayout?.();
  }

  resize(): void {
    const { w, h } = this.viewSize();
    const dpr = Math.min(window.devicePixelRatio || 1, this.dprCap) * this.adaptiveScale;
    this.renderer.setPixelRatio(Math.max(0.6, dpr));
    this.renderer.setSize(w, h, false);
    this.particles.setPixelRatio(this.renderer.getPixelRatio());
    if (this.tubes.length) this.layout();
    else this.fitCamera();
  }

  // ---------------------------------------------------------------- queries
  /** Screen-space rectangle of a tube at its home position (generous hit area). */
  tubeScreenRect(i: number): ScreenRect {
    const t = this.tubes[i];
    const { w, h } = this.viewSize();
    const r = t.shape.spec.radius;
    const project = (x: number, y: number) => {
      const v = new THREE.Vector3(x, y, 0).project(this.camera);
      return { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h };
    };
    const bl = project(t.home.x - r, t.home.y);
    const tr = project(t.home.x + r, t.home.y + t.shape.height);
    const top = project(t.home.x, t.home.y + t.shape.height);
    const bottom = project(t.home.x, t.home.y);
    const sp = this.spacing();
    const padX = (project(t.home.x + sp / 2, t.home.y).x - project(t.home.x + r, t.home.y).x) * 0.92;
    return { x: bl.x - padX, y: tr.y - 24, w: tr.x - bl.x + padX * 2, h: bl.y - tr.y + 40, topX: top.x, topY: top.y, bottomY: bottom.y };
  }

  hitTest(clientX: number, clientY: number): number {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left, y = clientY - rect.top;
    let best = -1, bestD = Infinity;
    for (let i = 0; i < this.tubes.length; i++) {
      const r = this.tubeScreenRect(i);
      // Generous touch target: slender tubes on phones still get a finger-sized hit area.
      const px = Math.max(10, (48 - r.w) / 2), py = 18;
      if (x >= r.x - px && x <= r.x + r.w + px && y >= r.y - py && y <= r.y + r.h + py) {
        const d = Math.abs(x - (r.x + r.w / 2));
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
    }
    return best;
  }

  private ray = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);

  /** Pointer position projected onto the tube plane (z = 0) in world units. */
  screenToWorld(clientX: number, clientY: number, target: THREE.Vector3): THREE.Vector3 | null {
    const rect = this.canvas.getBoundingClientRect();
    this.ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera);
    return this.ray.ray.intersectPlane(this.plane, target);
  }

  worldTop(i: number): THREE.Vector3 {
    const t = this.tubes[i];
    return new THREE.Vector3(t.home.x, t.home.y + t.shape.height, 0);
  }

  // ---------------------------------------------------------------- loop
  private loop = (): void => {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this.loop);
    const now = performance.now();
    this.frame++;
    if (this.pour.busy || this.paused) this.lastActivity = now;
    // At rest (no pour, drag or input for a few seconds) the liquids only sway
    // gently: draw every third frame (~20 fps) and let the GPU idle in between.
    const resting = now - this.lastActivity > 2500 && !document.hidden;
    if (resting && this.frame % 3 !== 0) return;
    if (!resting) this.adapt(now);
    else this.frameTimes.length = 0;
    let dt = Math.min(0.07, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    if (this.paused) dt = 0;
    this.time += dt;
    this.onFrame?.(dt);
    this.pour.update(dt, this.time);
    for (const t of this.tubes) t.update(dt, this.time, this.camera);
    this.particles.update(dt, this.time);
    if (this.contextLost) return;
    this.renderer.render(this.scene, this.camera);
    this.publishDiagnostics();
  };

  /** Any interaction or state change: render at full rate for a while. */
  poke(): void {
    this.lastActivity = performance.now();
  }
  private lastActivity = 0;
  private rafId = 0;

  /** Adaptive resolution: drop the pixel ratio when frames are consistently slow. */
  private adapt(now: number): void {
    this.frameTimes.push(now);
    if (this.frameTimes.length < 31) return;
    const span = (this.frameTimes[30] - this.frameTimes[0]) / 30;
    this.frameTimes.length = 0;
    if (document.hidden) return;
    if (span > 22) {
      this.slowFrames++;
      this.fastFrames = 0;
    } else if (span < 14) {
      this.fastFrames++;
      this.slowFrames = 0;
    }
    if (this.slowFrames >= 3 && this.adaptiveScale > 0.6) {
      this.adaptiveScale = Math.max(0.6, this.adaptiveScale - 0.15);
      this.slowFrames = 0;
      this.resize();
    } else if (this.fastFrames >= 8 && this.adaptiveScale < 1) {
      this.adaptiveScale = Math.min(1, this.adaptiveScale + 0.1);
      this.fastFrames = 0;
      this.resize();
    }
  }

  private publishDiagnostics(): void {
    if (this.frame % 10 !== 0) return;
    const info = this.renderer.info;
    (window as unknown as Record<string, unknown>).__THREE_GAME_DIAGNOSTICS__ = {
      frame: this.frame,
      quality: this.quality,
      pixelRatio: this.renderer.getPixelRatio(),
      adaptiveScale: this.adaptiveScale,
      tubes: this.tubes.length,
      pouring: this.pour.busy,
      particles: this.particles.activeCount,
      renderer: { calls: info.render.calls, triangles: info.render.triangles, geometries: info.memory.geometries, textures: info.memory.textures, programs: info.programs?.length ?? 0 },
    };
  }

  get frameCount(): number {
    return this.frame;
  }
}
