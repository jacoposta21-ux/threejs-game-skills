import * as THREE from 'three';
import { TubeView, type GlassStyle } from './GlassTube';
import { PouringAnimation } from './PouringAnimation';
import { ParticleSystem } from './ParticleSystem';
import { backgroundVertex, backgroundFragment } from './shaders/background';
import type { ShapeId } from './TubeShape';
import type { Theme } from '../services/Cosmetics';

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
  private glass: GlassStyle = { tint: new THREE.Color(1, 1, 1), frost: 0, iridescence: 0 };
  private shapeId: ShapeId = 'classic';
  private insets: Insets = { top: 0, bottom: 0, left: 0, right: 0 };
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
  private shelfColor = new THREE.Color('#2a2470');
  private light = false;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping; // liquids must show their true colour
    this.renderer.setClearColor(0x080b24, 1);

    this.bg = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        vertexShader: backgroundVertex,
        fragmentShader: backgroundFragment,
        depthWrite: false,
        depthTest: false,
        uniforms: {
          uTop: { value: new THREE.Color() },
          uBottom: { value: new THREE.Color() },
          uGlowA: { value: new THREE.Color() },
          uGlowB: { value: new THREE.Color() },
          uTime: { value: 0 },
          uAspect: { value: 1 },
          uPattern: { value: 1 },
        },
      }),
    );
    this.bg.frustumCulled = false;
    this.bg.renderOrder = -100;
    this.scene.add(this.bg, this.particles.group, this.shelves, this.tubeRoot, this.pour.stream);

    window.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      this.running = !document.hidden;
      if (this.running) {
        this.lastFrame = performance.now();
        this.loop();
      }
    });
    this.resize();
    this.loop();
  }

  // ---------------------------------------------------------------- settings
  setTheme(theme: Theme): void {
    const u = this.bg.material.uniforms;
    u.uTop.value.set(theme.top);
    u.uBottom.value.set(theme.bottom);
    u.uGlowA.value.set(theme.glowA).multiplyScalar(theme.light ? 0.35 : 0.55);
    u.uGlowB.value.set(theme.glowB).multiplyScalar(theme.light ? 0.35 : 0.5);
    this.particles.setTheme(theme.particle, theme.light);
    this.shelfColor.set(theme.shelf);
    this.light = theme.light;
    this.glass.tint.set(theme.glassTint);
    for (const t of this.tubes) t.setStyle(this.glass);
    this.rebuildShelves();
  }

  setGlass(frost: number, iridescence: number, amber: boolean): void {
    this.glass.frost = frost;
    this.glass.iridescence = iridescence;
    if (amber) this.glass.tint.set('#ffcf8a');
    for (const t of this.tubes) t.setStyle(this.glass);
  }

  setShape(shape: ShapeId): void {
    this.shapeId = shape;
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

  setPourSparkle(v: number): void {
    this.pour.sparkle = v;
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
      const v = new TubeView(i, this.shapeId, s.capacity, s.isTarget, this.glass, this.shadowTex);
      v.reducedMotion = this.reducedMotion;
      v.detail = this.quality === 'low' ? 0 : 1;
      this.tubeRoot.add(v.shadow, v.group);
      return v;
    });
    this.layout();
  }

  addTube(spec: TubeSpec): TubeView {
    const v = new TubeView(this.tubes.length, this.shapeId, spec.capacity, spec.isTarget, this.glass, this.shadowTex);
    v.reducedMotion = this.reducedMotion;
    this.tubes.push(v);
    this.tubeRoot.add(v.shadow, v.group);
    this.layout();
    return v;
  }

  private rows: number[][] = [];

  /** Choose 1–3 rows to maximise tube size for the current viewport. */
  layout(): void {
    const n = this.tubes.length;
    if (!n) return;
    const { w, h } = this.viewSize();
    const availW = Math.max(100, w - this.insets.left - this.insets.right);
    const availH = Math.max(100, h - this.insets.top - this.insets.bottom);
    const aspect = availW / availH;
    let best: { rows: number[][]; score: number } | null = null;
    for (let r = 1; r <= Math.min(3, n); r++) {
      const per = Math.ceil(n / r);
      const rows: number[][] = [];
      // Targets prefer the last row; others fill earlier rows.
      const order = this.tubes.map((_t, i) => i).sort((a, b) => Number(this.tubes[a].isTarget) - Number(this.tubes[b].isTarget));
      for (let k = 0; k < r; k++) rows.push(order.slice(k * per, (k + 1) * per));
      if (rows.some((x) => x.length === 0)) continue;
      const size = this.measure(rows);
      // Scale factor that fits the content into the available aspect.
      const scale = Math.min(aspect / size.w, 1 / size.h);
      if (!best || scale > best.score * 1.04) best = { rows, score: scale };
    }
    this.rows = best!.rows;
    this.placeRows();
    this.rebuildShelves();
    this.fitCamera();
  }

  private spacing(): number {
    return this.tubes[0].shape.spec.radius * 2 + 0.42;
  }

  private measure(rows: number[][]): { w: number; h: number } {
    const sp = this.spacing();
    let w = 0, h = 0;
    for (const row of rows) {
      w = Math.max(w, row.length * sp);
      h += Math.max(...row.map((i) => this.tubes[i].shape.height)) + 1.05; // labels above/below
    }
    return { w: w + 0.3, h };
  }

  private placeRows(): void {
    const sp = this.spacing();
    let y = 0;
    const rowHeights = this.rows.map((row) => Math.max(...row.map((i) => this.tubes[i].shape.height)) + 1.05);
    const total = rowHeights.reduce((a, b) => a + b, 0);
    y = total / 2;
    this.bounds.makeEmpty();
    this.rows.forEach((row, r) => {
      const rh = rowHeights[r];
      const baseY = y - rh + 0.45; // room for the label under the tube
      const width = (row.length - 1) * sp;
      row.forEach((idx, k) => {
        const x = -width / 2 + k * sp;
        this.tubes[idx].setHome(x, baseY, 0);
        this.bounds.expandByPoint(new THREE.Vector3(x - sp / 2, baseY - 0.42, 0));
        this.bounds.expandByPoint(new THREE.Vector3(x + sp / 2, baseY + this.tubes[idx].shape.height + 0.55, 0));
      });
      y -= rh;
    });
  }

  private rebuildShelves(): void {
    for (const c of [...this.shelves.children]) {
      this.shelves.remove(c);
      const m = c as THREE.Mesh;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    if (!this.rows.length) return;
    const sp = this.spacing();
    for (const row of this.rows) {
      const y = this.tubes[row[0]].home.y;
      const width = row.length * sp + 0.25;
      const geo = new THREE.BoxGeometry(width, 0.09, 1.05);
      const top = this.shelfColor.clone().lerp(new THREE.Color(1, 1, 1), this.light ? 0.4 : 0.18);
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uTop: { value: top }, uFront: { value: this.shelfColor.clone() }, uW: { value: width } },
        vertexShader: /* glsl */ `varying vec3 vN; varying vec3 vP; void main(){ vN = normal; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: /* glsl */ `uniform vec3 uTop; uniform vec3 uFront; uniform float uW; varying vec3 vN; varying vec3 vP;
          void main(){ float edge = smoothstep(uW*0.5, uW*0.5-0.6, abs(vP.x));
            vec3 c = vN.y > 0.5 ? uTop : uFront * 0.8; float a = vN.y > 0.5 ? 0.55 : 0.85;
            if (vN.z > 0.5 && vP.y > 0.03) { c += vec3(0.35); a = 0.9; }
            gl_FragColor = vec4(c, a * edge);
          #include <colorspace_fragment>
          }`,
      });
      const shelf = new THREE.Mesh(geo, mat);
      shelf.position.set(0, y - 0.05, 0.05);
      shelf.renderOrder = -2;
      this.shelves.add(shelf);
    }
    for (const t of this.tubes) (t.shadow.material as THREE.MeshBasicMaterial).color.set(this.light ? 0x3a3050 : 0x000000);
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
    const dy = (this.insets.top - this.insets.bottom) / 2;
    const dx = (this.insets.left - this.insets.right) / 2;
    this.camera.setViewOffset(w, h, -dx, -dy, w, h);
    this.camera.updateProjectionMatrix();
    this.bg.material.uniforms.uAspect.value = w / h;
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
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
        const d = Math.abs(x - (r.x + r.w / 2));
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
    }
    return best;
  }

  worldTop(i: number): THREE.Vector3 {
    const t = this.tubes[i];
    return new THREE.Vector3(t.home.x, t.home.y + t.shape.height, 0);
  }

  // ---------------------------------------------------------------- loop
  private loop = (): void => {
    if (!this.running) return;
    requestAnimationFrame(this.loop);
    const now = performance.now();
    let dt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    if (this.paused) dt = 0;
    this.time += dt;
    this.frame++;
    this.adapt(now);
    this.onFrame?.(dt);
    this.pour.update(dt, this.time);
    for (const t of this.tubes) t.update(dt, this.time, this.camera);
    this.particles.update(dt, this.time);
    this.bg.material.uniforms.uTime.value = this.time;
    this.renderer.render(this.scene, this.camera);
    this.publishDiagnostics();
  };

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
