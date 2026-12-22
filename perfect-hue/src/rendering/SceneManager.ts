import * as THREE from 'three';
import { TubeView, type GlassStyle } from './GlassTube';
import { PouringAnimation } from './PouringAnimation';
import { ParticleSystem } from './ParticleSystem';
import { backgroundVertex, backgroundFragment } from './shaders/background';
import type { ShapeId } from './TubeShape';
import { StationRack, type RackSpec, type RackTier } from './StationRack';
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
  /** Rear-tier tube: its label goes above it (bottomY is then the label anchor). */
  tagAbove?: boolean;
}

interface Plan {
  tiers: number;
  pos: THREE.Vector3[];
  pts: THREE.Vector3[];
  rack: RackSpec;
  tagBelow: boolean[];
  pitch: number;
}

const FOV = 30;
/** Pixel height of a name label under the rack / beaker (callers reserve it in their bottom inset). */
export const LABEL_PX = 26;
const ELEVATION = 0.3; // radians: the camera looks down on the table, into the beaker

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
 * Owns the WebGL renderer, camera, theme background, tube views, the wooden rack,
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
  private tubeRoot = new THREE.Group();
  private shadowTex = makeShadowTexture();
  private rack = new StationRack(this.shadowTex);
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
    this.scene.add(this.bg, this.particles.group, this.rack.group, this.tubeRoot, this.pour.stream);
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
    this.rack.setColors(this.support.top, this.support.front);
  }

  private restyle(): void {
    for (const t of this.tubes) t.setStyle(this.glass);
  }

  setShape(shape: ShapeId): void {
    this.shapeId = shape;
  }

  /** Atelier set ('jar'): open test tubes in the rack, a wide mixing beaker in front. */
  private shapeFor(mixing: boolean): ShapeId {
    if (this.shapeId === 'jar') return mixing ? 'mixbeaker' : 'testtube';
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

  /** Show or hide the station (rack, tubes, beaker); the DOM atelier stays. */
  setPropsVisible(v: boolean): void {
    this.tubeRoot.visible = v;
    this.rack.group.visible = v;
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

  // ---------------------------------------------------------------- station layout
  /** World positions chosen by the last layout, the points the camera must frame and the rack. */
  private plan: Plan | null = null;
  /** Rack pitch multiplier: when height is the limit the tubes spread into the spare width. */
  private spread = 1;
  private fitPts: THREE.Vector3[] = [];
  private scratchCam = new THREE.PerspectiveCamera(FOV, 1, 0.1, 200);

  private isBeaker(i: number): boolean {
    return this.tubes[i].shape.spec.id === 'mixbeaker' || (this.shapeId !== 'jar' && i === this.tubes.length - 1 && this.tubes.length > 1);
  }

  /**
   * Arrange the station for `tiers` rows of holes: every pigment tube in one wooden
   * rack standing on the table, the mixing beaker in front of the rack's left end.
   */
  private makePlan(tiers: number, spread: number): Plan {
    const n = this.tubes.length;
    const beaker = n > 1 ? [...Array(n).keys()].filter((i) => this.isBeaker(i)) : [];
    const pig = [...Array(n).keys()].filter((i) => !beaker.includes(i));
    const pos: THREE.Vector3[] = this.tubes.map(() => new THREE.Vector3());
    const pts: THREE.Vector3[] = [];
    const tagBelow: boolean[] = this.tubes.map(() => true);
    const r = pig.length ? this.tubes[pig[0]].shape.spec.radius : 0.25;
    const tubeH = pig.length ? Math.max(...pig.map((i) => this.tubes[i].shape.height)) : 2.3;
    const pitch = r * 2 * 1.68 * spread;
    const post = 0.17;
    const rows: number[][] = tiers === 2 ? [pig.slice(0, Math.ceil(pig.length / 2)), pig.slice(Math.ceil(pig.length / 2))] : [pig];
    const per = Math.max(1, ...rows.map((x) => x.length));
    const innerW = per * pitch + (tiers === 2 ? pitch / 2 : 0);
    const x0 = 0, x1 = innerW + post * 2;
    const baseH = 0.13;
    const rise = tiers === 2 ? 0.62 : 0;
    const zFront = 0.36, zBack = tiers === 2 ? -1.02 : -0.36;
    const tierSpecs: RackTier[] = [];
    rows.forEach((row, t) => {
      const z = t === 0 ? 0 : -0.66;
      const floorY = baseH + (t === 0 ? 0 : rise);
      const xs: number[] = [];
      row.forEach((idx, k) => {
        const x = x0 + post + pitch / 2 + k * pitch + (t === 1 ? pitch / 2 : 0);
        xs.push(x);
        // Tubes sit in a shallow recess of the plank.
        pos[idx].set(x, floorY - 0.035, z);
        const h = this.tubes[idx].shape.height;
        pts.push(new THREE.Vector3(x - r, floorY, z), new THREE.Vector3(x + r, floorY + h + 0.32, z));
        tagBelow[idx] = t === 0;
        // Labels: on the front of the base (front tier) or above the tube (rear tier).
        if (t === 1) pts.push(new THREE.Vector3(x, floorY + h + 0.62, z));
      });
      tierSpecs.push({ xs, z, floorY, barY: floorY - 0.035 + tubeH * 0.56 });
    });
    const postTop = Math.max(...tierSpecs.map((t) => t.barY)) + 0.16;
    const rack: RackSpec = { x0, x1, zFront, zBack, tiers: tierSpecs, holeR: r + 0.02, postTop };
    for (const x of [x0, x1]) for (const z of [zFront, zBack]) pts.push(new THREE.Vector3(x, 0, z), new THREE.Vector3(x, postTop, z));
    // (Name labels under the rack and the beaker are DOM: their room is reserved in px by the caller's insets.)
    // The beaker stands on the table in front of the rack's left end.
    beaker.forEach((idx, k) => {
      const R = this.tubes[idx].shape.spec.radius;
      const bx = x0 - R * 0.55 - k * R * 2.2, bz = zFront + R * 0.95;
      pos[idx].set(bx, 0, bz);
      const h = this.tubes[idx].shape.height;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) pts.push(new THREE.Vector3(bx + sx * R * 1.12, 0, bz + sz * R), new THREE.Vector3(bx + sx * R * 1.12, h + 0.1, bz + sz * R));
    });
    return { tiers, pos, pts, rack, tagBelow, pitch };
  }

  /** Camera fit for a set of points: distance, look-at target and projected pixel box. */
  private fitPoints(pts: THREE.Vector3[], w: number, h: number, availW: number, availH: number, cam: THREE.PerspectiveCamera): { dist: number; target: THREE.Vector3; box: { x0: number; y0: number; x1: number; y1: number } } {
    const bb = new THREE.Box3().setFromPoints(pts);
    const target = bb.getCenter(new THREE.Vector3());
    cam.aspect = w / h;
    cam.clearViewOffset();
    cam.updateProjectionMatrix();
    const v = new THREE.Vector3();
    const place = (d: number) => {
      cam.position.set(target.x, target.y + Math.sin(ELEVATION) * d, target.z + Math.cos(ELEVATION) * d);
      cam.lookAt(target);
      cam.updateMatrixWorld();
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of pts) {
        v.copy(p).project(cam);
        const px = (v.x * 0.5 + 0.5) * w, py = (-v.y * 0.5 + 0.5) * h;
        x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
      }
      return { x0, y0, x1, y1 };
    };
    let lo = 1, hi = 400;
    for (let i = 0; i < 26; i++) {
      const mid = (lo + hi) / 2;
      const b = place(mid);
      if (b.x1 - b.x0 <= availW && b.y1 - b.y0 <= availH) hi = mid;
      else lo = mid;
    }
    const box = place(hi);
    return { dist: hi, target, box };
  }

  /** Lay out the station: one or two tiers, whichever gives larger, finger-friendly tubes. */
  layout(): void {
    this.poke();
    const n = this.tubes.length;
    if (!n) return;
    const { w, h } = this.viewSize();
    const availW = Math.max(100, w - this.insets.left - this.insets.right);
    const availH = Math.max(100, h - this.insets.top - this.insets.bottom);
    const pigN = this.tubes.filter((_t, i) => !this.isBeaker(i)).length;
    const score = (p: Plan) => {
      const f = this.fitPoints(p.pts, w, h, availW, availH, this.scratchCam);
      const scale = (f.box.x1 - f.box.x0) / Math.max(0.01, new THREE.Box3().setFromPoints(p.pts).getSize(new THREE.Vector3()).x);
      const pitchPx = scale * p.pitch;
      return { s: scale * Math.min(1, pitchPx / 44) ** 2, f, pitchPx };
    };
    let best = this.makePlan(1, 1);
    let bestScore = score(best);
    // One row reads best (as on a real rack); a second, raised row only when one row
    // would make the tubes narrower than a finger.
    if (pigN >= 4 && bestScore.pitchPx < 46) {
      const two = this.makePlan(2, 1);
      const s2 = score(two);
      // A row narrower than ~30 px per tube is never acceptable on touch screens.
      if (s2.s > bestScore.s * 1.08 || (bestScore.pitchPx < 30 && s2.pitchPx > bestScore.pitchPx)) {
        best = two;
        bestScore = s2;
      }
    }
    // Height-limited: widen the pitch (same tube size, broader touch areas).
    const bw = bestScore.f.box.x1 - bestScore.f.box.x0;
    if (bw < availW * 0.9) {
      this.spread = Math.max(1, Math.min(1.45, (availW * 0.92) / bw));
      best = this.makePlan(best.tiers, this.spread);
    } else this.spread = 1;
    this.plan = best;
    best.pos.forEach((p, i) => {
      const t = this.tubes[i];
      t.setHome(p.x, p.y, p.z);
      t.liftClear = this.isBeaker(i) ? 0 : best.rack.tiers[0].barY + 0.25 - p.y;
      t.shadowShift = this.isBeaker(i) ? -t.shape.spec.radius * 0.3 : 0;
      t.homeOrder = this.isBeaker(i) ? 2 : p.z < -0.1 ? 0 : 1;
      t.setRenderOrder(t.homeOrder);
    });
    this.fitPts = best.pts;
    this.rack.build(best.rack, this.support.top, this.support.front, this.glass.shadow);
    this.rack.group.visible = this.tubeRoot.visible;
    this.fitCamera();
  }

  /**
   * Pixel height the station needs when given `widthPx` of width (portrait phones,
   * where the station is width-limited), with the tier count the layout would pick.
   */
  stationHeightFor(widthPx: number): number {
    if (!this.tubes.length) return 0;
    const pigN = this.tubes.filter((_t, i) => !this.isBeaker(i)).length;
    const H = widthPx * 4;
    const measure = (p: Plan) => {
      const f = this.fitPoints(p.pts, widthPx, H, widthPx, H, this.scratchCam);
      const scale = (f.box.x1 - f.box.x0) / Math.max(0.01, new THREE.Box3().setFromPoints(p.pts).getSize(new THREE.Vector3()).x);
      return { h: f.box.y1 - f.box.y0, pitchPx: scale * p.pitch };
    };
    const one = measure(this.makePlan(1, 1));
    if (pigN >= 4 && one.pitchPx < 46) return measure(this.makePlan(2, 1)).h;
    return one.h;
  }

  /** Screen y (CSS px) of the top of the station as currently framed. */
  stationScreenTop(): number {
    if (!this.fitPts.length) return 0;
    const { w, h } = this.viewSize();
    let top = Infinity;
    const v = new THREE.Vector3();
    for (const p of this.fitPts) {
      v.copy(p).project(this.camera);
      top = Math.min(top, (-v.y * 0.5 + 0.5) * h);
    }
    return w > 0 ? top : 0;
  }

  private viewSize(): { w: number; h: number } {
    return { w: Math.max(1, this.canvas.clientWidth), h: Math.max(1, this.canvas.clientHeight) };
  }

  fitCamera(): void {
    const { w, h } = this.viewSize();
    this.camera.aspect = w / h;
    const availW = Math.max(80, w - this.insets.left - this.insets.right);
    const availH = Math.max(80, h - this.insets.top - this.insets.bottom);
    const pts = this.fitPts.length ? this.fitPts : [new THREE.Vector3(-2, 0, 0), new THREE.Vector3(2, 3, 0)];
    const f = this.fitPoints(pts, w, h, availW, availH, this.camera);
    const bw = f.box.x1 - f.box.x0, bh = f.box.y1 - f.box.y0;
    const cx = (f.box.x0 + f.box.x1) / 2, cy = (f.box.y0 + f.box.y1) / 2;
    const wantX = this.insets.left + availW / 2;
    // Portrait: the width-limited station rests on the bottom of its box (on the table, by the controls).
    const wantY = this.anchorBottom ? h - this.insets.bottom - bh / 2 : this.insets.top + availH / 2;
    void bw;
    this.camera.setViewOffset(w, h, cx - wantX, cy - wantY, w, h);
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
  /**
   * Screen-space rectangle of a container at its home position (generous hit area),
   * plus where its name label goes: on the rack's front edge, or above a rear-tier tube.
   */
  tubeScreenRect(i: number): ScreenRect {
    const t = this.tubes[i];
    const { w, h } = this.viewSize();
    const r = t.shape.spec.radius;
    const z = t.home.z;
    const project = (x: number, y: number, zz = z) => {
      const v = new THREE.Vector3(x, y, zz).project(this.camera);
      return { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h };
    };
    const beaker = this.isBeaker(i);
    const bl = project(t.home.x - r, t.home.y, beaker ? z + r : z);
    const tr = project(t.home.x + r, t.home.y + t.shape.height, beaker ? z - r * 0.4 : z);
    const top = project(t.home.x, t.home.y + t.shape.height);
    const below = this.plan?.tagBelow[i] ?? true;
    // Front-tier labels sit on the front edge of the rack's base, under their tube.
    const bottom = beaker ? project(t.home.x, 0, z + r) : below ? project(t.home.x, 0.02, this.plan?.rack.zFront ?? z) : project(t.home.x, t.home.y + t.shape.height + 0.4);
    const pitch = this.plan?.pitch ?? r * 3;
    const half = beaker ? r : Math.max(r, pitch / 2);
    const padX = Math.max(0, (project(t.home.x + half, t.home.y).x - project(t.home.x + r, t.home.y).x) * 0.92);
    // Touch area reaches a little above the rim (inside the framed box: see makePlan's points).
    const y = beaker ? tr.y - 6 : project(t.home.x, t.home.y + t.shape.height + 0.28).y;
    return { x: bl.x - padX, y, w: tr.x - bl.x + padX * 2, h: Math.max(bl.y, bottom.y) - y + (below ? LABEL_PX : 6), topX: top.x, topY: top.y, bottomY: bottom.y, tagAbove: !below };
  }

  hitTest(clientX: number, clientY: number): number {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left, y = clientY - rect.top;
    let best = -1, bestD = Infinity;
    for (let i = 0; i < this.tubes.length; i++) {
      const r = this.tubeScreenRect(i);
      // Generous touch target: slender tubes on phones still get a finger-sized hit area.
      const px = Math.max(6, (44 - r.w) / 2), py = 14;
      if (x >= r.x - px && x <= r.x + r.w + px && y >= r.y - py && y <= r.y + r.h + py) {
        // The beaker stands in front: inside its outline it always wins.
        if (this.isBeaker(i) && x >= r.x && x <= r.x + r.w) return i;
        const d = Math.abs(x - (r.x + r.w / 2)) + (y < r.topY ? (r.topY - y) * 0.15 : 0);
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
