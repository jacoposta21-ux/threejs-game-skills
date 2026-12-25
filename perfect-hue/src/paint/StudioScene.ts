import * as THREE from 'three';
import linenUrl from '../assets/textures/canvas.webp';
import { paintMaterial } from './PaintMaterial';
import type { RGB } from '../colors/ColorMath';
import { kitUrl, type KitKey } from '../ui/kit';
import { viewport } from '../ui/viewport';
import { PaintSim } from './PaintSim';
import { GRID_H, GRID_W, PAINT, PALETTE_ASPECT, WOOD } from './paletteMask';
import { MOUTH, TOOL, TUBE_L, TUBE_W, clothMaterial, flat, toolMaterial, tubeMaterial } from './Props';
import { Shadow, outline } from './Shadows';

/**
 * The painter's desk, seen from above: the canvas, a big maple palette, metal
 * tubes on a linen cloth, a brush and a palette knife, all pictures of the art
 * kits on a real oak top. One window at the top left: what lies on the table
 * casts its own soft shadow down to the right (see Shadows.ts), and the shadow
 * follows it when it is lifted.
 *
 * World units: the desk is y = 0, x to the right, z towards the viewer. The view
 * never moves while playing: everything is framed once per layout.
 */

export { GRID_W, GRID_H };
export type ToolKind = 'knife' | 'brush';

/** A place on the screen, in CSS pixels. */
export interface Box { x: number; y: number; w: number; h: number }
/** Where the three parts of the table go. What is inside keeps its proportions and is centred. */
export interface Places { art: Box; pal: Box; tubes: Box }

/** Palette size at scale 1. */
const PAL_W = 3.9;
const PAL_D = PAL_W / PALETTE_ASPECT;
const PAL_TOP = 0.09;
const CANVAS_TOP = 0.13;
/** Width of the palette-and-tubes block, and depth of the tube row. */
const BLOCK = 4.1;
const ROW = 1.02;
export const SIZES = { BLOCK, ROW, PAL_W, PAL_D };
/** Window light direction. */
const SUN = new THREE.Vector3(-4.5, 9, -4);

/** The wood under a palette point given as grid cells (y up). The only place where the picture's rows are flipped. */
function cell(mask: Uint8Array, x: number, y: number): boolean {
  const ix = Math.floor(x), iy = GRID_H - 1 - Math.floor(y);
  return ix >= 0 && iy >= 0 && ix < GRID_W && iy < GRID_H && mask[iy * GRID_W + ix] === 1;
}

// ---------------------------------------------------------------- pictures
const PICTURES = { palette: 'paletteOak', brush: 'brush', knife: 'knife', tube: 'tube', wipe: 'cloth', linen: 'linen', impasto: 'impasto', wide: 'deskLandscape', tall: 'deskPortrait' } as const satisfies Record<string, KitKey>;
type PictureKey = keyof typeof PICTURES;
type DeskKey = 'wide' | 'tall';
const pictures = new Map<PictureKey, HTMLImageElement>();
let loading: Promise<void> | null = null;

const coming = new Map<PictureKey, Promise<void>>();
function loadPicture(k: PictureKey): Promise<void> {
  let p = coming.get(k);
  if (!p) {
    const i = new Image();
    i.src = kitUrl(PICTURES[k]);
    coming.set(k, (p = i.decode().then(() => void pictures.set(k, i))));
    p.catch(() => coming.delete(k));
  }
  return p;
}

/** The desk for a window of this shape. */
const deskFor = (w: number, h: number): DeskKey => (h > w ? 'tall' : 'wide');

/** Fetch and decode the table's pictures (of the two desks, the one this window needs); the studio opens once they are here. */
export function loadPictures(): Promise<void> {
  const { w, h } = viewport(), desk = deskFor(w, h);
  loading ??= Promise.all((Object.keys(PICTURES) as PictureKey[]).filter((k) => (k !== 'wide' && k !== 'tall') || k === desk).map(loadPicture)).then(() => undefined);
  loading.catch(() => (loading = null));
  return loading;
}

function pictureTexture(k: PictureKey, srgb: boolean): THREE.Texture {
  const t = new THREE.Texture(pictures.get(k));
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------- hand tools
interface Tool {
  kind: ToolKind;
  group: THREE.Group;
  mat: THREE.ShaderMaterial;
  shadow: Shadow;
  rest: { x: number; z: number; a: number; show: boolean };
  /** 0 resting, 1 in hand. */
  lift: number;
  active: boolean;
  press: number;
  pressed: boolean;
  hand: THREE.Vector3;
  /** Handle direction (radians from "towards the viewer", anticlockwise). */
  angle: number;
  lean: number;
  fade: number;
}

function makeTool(kind: ToolKind): Tool {
  const d = TOOL[kind], w = d.len * d.ratio, img = pictures.get(kind)!, mat = toolMaterial(pictureTexture(kind, false), d.wet);
  // The contact point is the local origin.
  const mesh = new THREE.Mesh(flat(w, d.len, d.v), mat);
  mesh.renderOrder = 6;
  const shadow = new Shadow(outline(kind, img, 0, img.width, img.height, w, d.len), w, d.len, { near: 0.032, far: 0.075, high: 0.22, dark: [0.45, 0.36], faint: 0.7 }, d.len / 2 - d.v * d.len, 5);
  const group = new THREE.Group();
  group.add(mesh);
  return { kind, group, mat, shadow, rest: { x: 0, z: 0, a: 0, show: true }, lift: 0, active: false, press: 0, pressed: false, hand: new THREE.Vector3(), angle: 0.6, lean: 0, fade: 1 };
}

/**
 * The palette: the kit's oak, graded to pale maple, a little lighter towards the
 * window, with the edge of the board catching the light on one side and turning
 * away from it on the other (also round the thumb hole).
 */
function boardMaterial(map: THREE.Texture): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ map, transparent: true, alphaTest: 0.35, toneMapped: false });
  m.onBeforeCompile = (p) => {
    p.fragmentShader = p.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))), diffuseColor.rgb, 0.56) * vec3(1.2, 1.3, 1.06);
      vec2 o = vec2(0.0042, -0.006);
      float lit = diffuseColor.a - texture2D(map, vMapUv - o).a, away = diffuseColor.a - texture2D(map, vMapUv + o).a;
      diffuseColor.rgb *= (1.07 - 0.15 * dot(vMapUv, vec2(0.5, -0.5)) - 0.07) * (1.0 + 0.3 * max(lit, 0.0) - 0.42 * max(away, 0.0));`);
  };
  return m;
}

/** A rumpled linen cloth with a frayed edge. */
function clothTexture(): THREE.CanvasTexture {
  const W = 1024, H = 288, M = 22;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const wave = (t: number, p: number) => Math.sin(t * 0.013 + p) * 4 + Math.sin(t * 0.037 + p * 3) * 2;
  g.beginPath();
  for (let x = M; x <= W - M; x += 8) g.lineTo(x, M + wave(x, 1));
  for (let y = M; y <= H - M; y += 8) g.lineTo(W - M + wave(y, 2) * 0.7, y);
  for (let x = W - M; x >= M; x -= 8) g.lineTo(x, H - M + wave(x, 4));
  for (let y = H - M; y >= M; y -= 8) g.lineTo(M + wave(y, 5) * 0.7, y);
  g.closePath();
  g.fillStyle = '#E4D8C1';
  g.fill();
  g.save();
  g.clip();
  // The kit's own linen, mirrored from tile to tile so that no seam shows.
  const pic = pictures.get('linen')!, tw = H * (pic.width / pic.height);
  for (let i = 0; i * tw < W; i++) {
    g.save();
    g.translate(i % 2 ? (i + 1) * tw : i * tw, 0);
    g.scale(i % 2 ? -1 : 1, 1);
    g.drawImage(pic, 0, 0, tw, H);
    g.restore();
  }
  g.restore();
  // Loose threads.
  g.lineWidth = 1.4;
  for (let i = 0; i < 260; i++) {
    const side = rnd() < 0.5, along = M + rnd() * ((side ? H : W) - 2 * M), end = rnd() < 0.5, l = 4 + rnd() * 8;
    g.strokeStyle = `rgba(${215 + rnd() * 25},${200 + rnd() * 25},${170 + rnd() * 25},0.9)`;
    g.beginPath();
    const x = side ? (end ? W - M : M) : along, y = side ? along : end ? H - M : M, d = end ? 1 : -1;
    g.moveTo(x, y);
    g.lineTo(side ? x + d * l : x + (rnd() - 0.5) * 5, side ? y + (rnd() - 0.5) * 5 : y + d * l);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export interface Tube {
  id: number;
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  shadow: Shadow;
  /** Where the crimped end lies on the cloth. */
  rest: THREE.Vector3;
  yaw: number;
  size: number;
  /** 0 on the cloth, 1 over the palette. */
  lift: number;
  active: boolean;
  squeeze: number;
  hand: THREE.Vector3;
  nudge: number;
  /** The little jump when touched. */
  hop: number;
}

const WIPE_S = 0.62;

export class StudioScene {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: THREE.WebGLRenderer;
  /** No glides (Reduced motion). */
  still = false;
  /** 1 = full resolution; lowered by the studio when the device cannot keep up. */
  private resScale = 1;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(26, 1, 0.1, 80);
  readonly sim: PaintSim;
  readonly pigments: readonly number[];
  readonly tubes: Tube[] = [];
  readonly knife: Tool;
  readonly brush: Tool;
  private cloth: THREE.Mesh;
  private palette = new THREE.Group();
  private colorTex: THREE.DataTexture;
  private normalTex: THREE.DataTexture;
  private heightTex: THREE.DataTexture;
  private canvasGroup = new THREE.Group();
  private canvasSize = new THREE.Vector2(3, 2);
  private canvasShadow: Shadow;
  private clothShadow: Shadow;
  private palShadow: Shadow;
  /** The cloth that wipes the palette clean. */
  private rag: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private ragShadow: Shadow;
  private wiping = 0;
  private ray = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private w = 1;
  private h = 1;
  private places: Places | null = null;
  private aspect = 1.5;
  portrait = false;
  /** Camera elevation (radians): almost straight down, so paintings keep their proportions. */
  private readonly TILT = 1.53;
  /** Palette centre and scale. */
  private pal = { x: 0, z: 0, s: 1 };
  private dirty = true;
  /** Whether the last frame() drew. */
  drawn = false;
  private maxDpr: number;

  constructor(renderer: THREE.WebGLRenderer, pigments: readonly number[], quality: 'low' | 'medium' | 'high' = 'high') {
    this.maxDpr = quality === 'low' ? 1 : quality === 'medium' ? 1.5 : 2;
    this.pigments = pigments;
    this.renderer = renderer;
    this.canvas = renderer.domElement;
    // The desk is a picture with its own soft light, cropped to the window like a CSS cover: nothing lights it twice.
    this.showDesk(pictures.has('wide') ? 'wide' : 'tall');

    // Only the canvas's support is lit; everything else brings its own light.
    const key = new THREE.DirectionalLight(0xffe9cc, 2.2);
    key.position.copy(SUN);
    this.scene.add(new THREE.HemisphereLight(0xfff1dc, 0x7a5638, 1.3), key);

    this.canvasShadow = new Shadow(null, 1, 1, { near: 0.026, far: 0.11, dark: [0.42, 0.34] });
    this.clothShadow = new Shadow(null, 1, 1, { near: 0.014, far: 0.036, dark: [0.26, 0.28] });
    const board = pictures.get('palette')!;
    this.palShadow = new Shadow(outline('palette', board, 0, board.width, board.height, PAL_W, PAL_D), PAL_W, PAL_D, { near: 0.032, far: 0.125, dark: [0.42, 0.35] });
    this.scene.add(this.canvasShadow.mesh, this.clothShadow.mesh, this.palShadow.mesh);

    // Linen cloth under the tubes.
    this.cloth = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: clothTexture(), transparent: true, depthWrite: false, toneMapped: false, color: 0xfff6e2 }));
    this.cloth.renderOrder = 1;
    this.scene.add(this.cloth);

    const pg = new THREE.PlaneGeometry(PAL_W, PAL_D);
    pg.rotateX(-Math.PI / 2);
    const wood = new THREE.Mesh(pg, boardMaterial(pictureTexture('palette', true)));
    wood.position.y = PAL_TOP;
    wood.renderOrder = 3;
    this.palette.add(wood);
    this.scene.add(this.palette);

    // Paint on it, on a grid that covers the picture exactly.
    this.sim = new PaintSim(GRID_W, GRID_H, pigments, (u, v) => cell(PAINT, u * GRID_W, v * GRID_H));
    this.sim.cellWorld = PAL_W / GRID_W;
    this.colorTex = new THREE.DataTexture(this.sim.color, GRID_W, GRID_H, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.colorTex.colorSpace = THREE.NoColorSpace;
    this.normalTex = new THREE.DataTexture(this.sim.normal, GRID_W, GRID_H, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.heightTex = new THREE.DataTexture(this.sim.height, GRID_W, GRID_H, THREE.RedFormat, THREE.HalfFloatType);
    this.heightTex.unpackAlignment = 2;
    for (const t of [this.colorTex, this.normalTex, this.heightTex]) {
      t.minFilter = t.magFilter = THREE.LinearFilter;
      t.generateMipmaps = false;
      t.needsUpdate = true;
    }
    // Fewer vertices than cells are enough for the relief; normals from the sim carry the fine detail.
    const seg = quality === 'high' ? 0.7 : 0.45;
    const g = new THREE.PlaneGeometry(PAL_W, PAL_D, Math.round(GRID_W * seg), Math.round(GRID_H * seg));
    g.rotateX(-Math.PI / 2);
    const paint = new THREE.Mesh(g, this.paintMat = paintMaterial(this.colorTex, this.normalTex, this.heightTex, this.impasto = impastoTexture(), GRID_W, GRID_H, SUN));
    paint.frustumCulled = false;
    paint.renderOrder = 4;
    paint.position.y = PAL_TOP + 0.004;
    this.palette.add(paint);

    this.scene.add(this.canvasGroup);

    const tube = pictures.get('tube')!, geo = flat(TUBE_W, TUBE_L, 1), sil = outline('tube', tube, 0, tube.width / 2, tube.height, TUBE_W, TUBE_L);
    pigments.forEach((id) => {
      const mesh = new THREE.Mesh(geo, tubeMaterial(id, tube)), shadow = new Shadow(sil, TUBE_W, TUBE_L, { near: 0.036, far: 0.095, high: 0.31, dark: [0.45, 0.38], faint: 0.95 }, -TUBE_L / 2, 1.5);
      this.scene.add(mesh, shadow.mesh);
      this.tubes.push({ id, mesh, shadow, rest: new THREE.Vector3(), yaw: 0, size: 1, lift: 0, active: false, squeeze: 0, hand: new THREE.Vector3(), nudge: 0, hop: 0 });
    });
    this.knife = makeTool('knife');
    this.brush = makeTool('brush');
    this.scene.add(this.knife.shadow.mesh, this.brush.shadow.mesh, this.knife.group, this.brush.group);

    const cloth = pictures.get('wipe')!;
    const rd = (RAG_W * cloth.height) / cloth.width;
    this.ragShadow = new Shadow(outline('cloth', cloth, 0, cloth.width, cloth.height, RAG_W, rd), RAG_W, rd, { near: 0.02, far: 0.07, dark: [0.3, 0.26] }, 0, 8.5);
    this.ragShadow.mesh.visible = false;
    this.rag = new THREE.Mesh(new THREE.PlaneGeometry(RAG_W, rd).rotateX(-Math.PI / 2) as THREE.PlaneGeometry, clothMaterial(pictureTexture('wipe', false)));
    this.rag.renderOrder = 9;
    this.rag.visible = false;
    this.scene.add(this.ragShadow.mesh, this.rag);
  }

  private desk!: THREE.Texture;
  private deskKey: DeskKey | null = null;
  private desks = new Map<DeskKey, THREE.Texture>();
  private impasto: THREE.Texture;
  private gone = false;

  private showDesk(k: DeskKey): void {
    if (this.deskKey === k) return;
    let t = this.desks.get(k);
    if (!t) this.desks.set(k, (t = pictureTexture(k, true)));
    this.deskKey = k;
    this.desk = this.scene.background = t;
    this.coverDesk();
  }

  /** Cover: the picture keeps its proportions, whatever the window's. */
  private coverDesk(): void {
    const img = this.desk.image as { width: number; height: number }, k = (this.w / this.h) / (img.width / img.height);
    this.desk.repeat.set(Math.min(1, k), Math.min(1, 1 / k));
    this.desk.offset.set((1 - this.desk.repeat.x) / 2, (1 - this.desk.repeat.y) / 2);
    this.invalidate();
  }

  /** Which desk picture is on screen. */
  get deskName(): 'landscape' | 'portrait' {
    return this.deskKey === 'tall' ? 'portrait' : 'landscape';
  }

  private paintMat: THREE.ShaderMaterial;
  private settling = 0;
  private support: THREE.Mesh | null = null;

  invalidate(): void {
    this.dirty = true;
  }

  // ------------------------------------------------------------ artwork
  setPainting(material: THREE.Material, aspect: number): void {
    this.aspect = aspect;
    const side = new THREE.TextureLoader().load(linenUrl, () => this.invalidate());
    side.colorSpace = THREE.SRGBColorSpace;
    side.wrapS = side.wrapT = THREE.RepeatWrapping;
    // The board under the canvas: a narrow cream margin with a bevel (its size is set by the layout).
    const frame = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshLambertMaterial({ map: side, color: 0xfff8ea, emissive: 0xb3a183 }));
    this.support = frame;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
    face.rotation.x = -Math.PI / 2;
    face.position.y = CANVAS_TOP;
    this.scene.add(frame);
    this.canvasGroup.add(face);
  }

  // ------------------------------------------------------------ layout
  resize(w: number, h: number, places: Places, portrait: boolean): void {
    this.w = Math.max(1, w);
    this.h = Math.max(1, h);
    this.places = places;
    this.portrait = portrait;
    this.renderer.setPixelRatio(this.pixelRatio());
    this.renderer.setSize(this.w, this.h, false);
    this.canvas.style.width = `${this.w}px`;
    this.canvas.style.height = `${this.h}px`;
    this.camera.aspect = this.w / this.h;
    this.coverDesk();
    // Turned: the other desk, fetched the first time it is needed; the one in view stays until then.
    const want = deskFor(this.w, this.h);
    if (pictures.has(want)) this.showDesk(want);
    else loadPicture(want).then(() => !this.gone && deskFor(this.w, this.h) === want && this.showDesk(want), () => undefined);
    this.layout();
  }

  private pixelRatio(): number {
    return Math.max(0.75, Math.min(window.devicePixelRatio || 1, Math.min(this.w, this.h) < 600 ? 1.75 : 2, this.maxDpr) * this.resScale);
  }

  /** One step down in resolution. Returns false at the floor. */
  scaleDown(): boolean {
    const before = this.pixelRatio();
    this.resScale *= 0.82;
    const after = this.pixelRatio();
    if (after >= before - 0.01) return false;
    this.renderer.setPixelRatio(after);
    this.renderer.setSize(this.w, this.h, false);
    this.invalidate();
    return true;
  }

  /** The screen places, laid on the desk: the world rectangle in view is the window at `px` pixels a unit. */
  private layout(): void {
    const { art, pal, tubes } = this.places!, px = Math.max(20, Math.max(pal.w / PAL_W, tubes.w / BLOCK)), W = this.w / px, H = this.h / px;
    const at = (b: Box) => ({ x: (b.x + b.w / 2) / px - W / 2, z: (b.y + b.h / 2) / px - H / 2, w: b.w / px, d: b.h / px });
    const a = at(art), p = at(pal), t = at(tubes);
    const cw = Math.min(a.w, a.d * this.aspect), cd = cw / this.aspect;
    this.canvasSize.set(cw, cd);
    this.canvasGroup.position.set(a.x, 0, a.z);
    this.canvasGroup.scale.set(cw, 1, cd);
    const m = Math.max(0.035, Math.min(0.06, 7 / px));
    if (this.support) {
      this.support.geometry.dispose();
      this.support.geometry = boardGeometry(cw, cd, m, CANVAS_TOP - 0.004);
      this.support.position.set(a.x, 0, a.z);
    }
    this.canvasShadow.resize(cw + 2 * m, cd + 2 * m);
    this.canvasShadow.place(a.x, 0.003, a.z, 0, 1, 1);
    this.pal = { x: p.x, z: p.z, s: Math.min(p.w / PAL_W, p.d / PAL_D) };
    this.palette.position.set(p.x, 0, p.z);
    this.palette.scale.set(this.pal.s, 1, this.pal.s);
    this.palShadow.place(p.x, 0.004, p.z, 0, this.pal.s, this.pal.s);
    this.placeTubes(t.x, t.z, t.w, t.d);
    // The tools lie on both sides of the palette, where its outline leaves the desk free.
    const s = this.pal.s;
    this.brush.rest = { x: p.x - 1.93 * s, z: p.z - 0.02, a: -0.1, show: !this.portrait };
    this.knife.rest = { x: p.x + 1.14 * s, z: p.z + 0.02, a: 0.3, show: !this.portrait };
    // Nothing fades out from a place it never had.
    for (const x of [this.brush, this.knife]) if (!x.rest.show && !x.pressed) x.fade = 0;
    this.frameRect(W, H);
  }

  private placeTubes(cx: number, z: number, row: number, depth: number): void {
    const n = this.tubes.length, pitch = Math.min(0.66, (row - 0.1) / n), size = Math.min(1, (pitch * 0.95) / TUBE_W, (depth - 0.02) / TUBE_L);
    this.tubes.forEach((t, i) => {
      t.size = size;
      // A slightly uneven row reads as laid by hand.
      t.rest.set(cx + (i - (n - 1) / 2) * pitch, 0.02, z + TUBE_L * size * 0.5 + (i % 2 ? 0.014 : -0.014));
      t.yaw = (((i * 37) % 7) - 3) * 0.008;
    });
    this.pitch = pitch;
    this.cloth.position.set(cx, 0.007, z + 0.02);
    const cw = Math.min(row + 0.1, n * pitch + 0.3), cd = Math.min(depth, TUBE_L * size) + 0.14;
    this.cloth.scale.set(cw, 1, cd);
    // The picture leaves a margin for its loose threads.
    this.clothShadow.resize(cw * (980 / 1024), cd * (244 / 288));
    this.clothShadow.place(cx, 0.005, z + 0.02, 0, 1, 1);
  }
  private pitch = 0.5;

  /** Put the world rectangle W × H (centred on the origin) exactly in the window. */
  private frameRect(W: number, H: number): void {
    const aw = this.w, ah = this.h;
    const cam = this.camera, dir = new THREE.Vector3(0, Math.sin(this.TILT), Math.cos(this.TILT));
    cam.clearViewOffset();
    const pts = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => new THREE.Vector3((x * W) / 2, 0.1, (z * H) / 2));
    const proj = (d: number) => {
      cam.position.copy(dir).multiplyScalar(d);
      cam.lookAt(0, 0, 0);
      cam.updateMatrixWorld();
      cam.updateProjectionMatrix();
      const s = pts.map((p) => p.clone().project(cam)), xs = s.map((v) => (v.x * 0.5 + 0.5) * this.w), ys = s.map((v) => (-v.y * 0.5 + 0.5) * this.h);
      return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    };
    let lo = 1, hi = 78;
    for (let i = 0; i < 30; i++) {
      const m = (lo + hi) / 2, b = proj(m);
      if (b.x1 - b.x0 <= aw && b.y1 - b.y0 <= ah) hi = m;
      else lo = m;
    }
    const b = proj(hi);
    cam.setViewOffset(this.w, this.h, (b.x0 + b.x1) / 2 - aw / 2, (b.y0 + b.y1) / 2 - ah / 2, this.w, this.h);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    this.invalidate();
  }

  // ------------------------------------------------------------ picking
  private hit(cx: number, cy: number, y: number): THREE.Vector3 | null {
    const r = this.canvas.getBoundingClientRect();
    this.ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera);
    this.plane.constant = -y;
    return this.ray.ray.intersectPlane(this.plane, new THREE.Vector3());
  }

  /** The tube under the pointer (its whole slot on the cloth), or -1. */
  pickTube(cx: number, cy: number): number {
    const p = this.hit(cx, cy, 0.1);
    if (!p) return -1;
    return this.tubes.findIndex((t) => Math.abs(p.x - t.rest.x) <= this.pitch / 2 && p.z < t.rest.z + 0.1 && p.z > t.rest.z - TUBE_L * t.size - 0.12);
  }

  /** A hand tool lying on the desk under the pointer. */
  pickTool(cx: number, cy: number): ToolKind | null {
    const p = this.hit(cx, cy, 0.1);
    if (!p) return null;
    for (const t of [this.knife, this.brush]) {
      if (t.active || t.lift > 0.1 || !t.rest.show) continue;
      const dx = p.x - t.rest.x, dz = p.z - t.rest.z, along = dx * Math.sin(t.rest.a) + dz * Math.cos(t.rest.a), across = dx * Math.cos(t.rest.a) - dz * Math.sin(t.rest.a);
      if (along > -0.1 && along < TOOL[t.kind].len && Math.abs(across) < 0.2) return t.kind;
    }
    return null;
  }

  /** Pointer on the palette's paint grid (cell coordinates, y up). Null off the wood and in the thumb hole, unless `loose`. */
  pickPalette(cx: number, cy: number, loose = false): { x: number; y: number; world: THREE.Vector3 } | null {
    const p = this.hit(cx, cy, PAL_TOP);
    if (!p) return null;
    const x = ((p.x - this.pal.x) / (PAL_W * this.pal.s) + 0.5) * GRID_W, y = (0.5 - (p.z - this.pal.z) / (PAL_D * this.pal.s)) * GRID_H;
    if (!loose && !cell(WOOD, x, y)) return null;
    return { x, y, world: p };
  }

  /** Pointer on the painting (image uv: u right, v down), or null. */
  pickPainting(cx: number, cy: number): { u: number; v: number; world: THREE.Vector3 } | null {
    const p = this.hit(cx, cy, CANVAS_TOP);
    if (!p) return null;
    const c = this.canvasGroup.position;
    const u = (p.x - c.x) / this.canvasSize.x + 0.5, v = (p.z - c.z) / this.canvasSize.y + 0.5;
    return u < 0 || v < 0 || u >= 1 || v >= 1 ? null : { u, v, world: p };
  }

  deskPoint(cx: number, cy: number): THREE.Vector3 | null {
    return this.hit(cx, cy, 0.1);
  }

  gridToWorld(x: number, y: number): THREE.Vector3 {
    return new THREE.Vector3(this.pal.x + (x / GRID_W - 0.5) * PAL_W * this.pal.s, PAL_TOP + this.sim.heightOf(this.sim.amountAt(x, y)), this.pal.z + (0.5 - y / GRID_H) * PAL_D * this.pal.s);
  }

  paintingToWorld(u: number, v: number): THREE.Vector3 {
    const c = this.canvasGroup.position;
    return new THREE.Vector3(c.x + (u - 0.5) * this.canvasSize.x, CANVAS_TOP, c.z + (v - 0.5) * this.canvasSize.y);
  }

  toScreen(p: THREE.Vector3): { x: number; y: number } {
    const v = p.clone().project(this.camera), r = this.canvas.getBoundingClientRect();
    return { x: r.left + (v.x * 0.5 + 0.5) * r.width, y: r.top + (-v.y * 0.5 + 0.5) * r.height };
  }

  private rectOf(x: number, z: number, w: number, d: number, y: number): { x: number; y: number; w: number; h: number } {
    const a = this.toScreen(new THREE.Vector3(x - w / 2, y, z - d / 2)), b = this.toScreen(new THREE.Vector3(x + w / 2, y, z + d / 2));
    return { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y };
  }

  /** Screen rectangles of the painting and of the palette. */
  paintingRect(): { x: number; y: number; w: number; h: number } {
    return this.rectOf(this.canvasGroup.position.x, this.canvasGroup.position.z, this.canvasSize.x, this.canvasSize.y, CANVAS_TOP);
  }
  paletteRect(): { x: number; y: number; w: number; h: number } {
    return this.rectOf(this.pal.x, this.pal.z, PAL_W * this.pal.s, PAL_D * this.pal.s, PAL_TOP);
  }

  gridToScreen(x: number, y: number): { x: number; y: number } {
    return this.toScreen(this.gridToWorld(x, y));
  }

  /** Screen point in the middle of a resting tube, and the width it may be touched in. */
  tubeScreen(i: number): { x: number; y: number; w: number } {
    const t = this.tubes[i], mid = this.toScreen(new THREE.Vector3(t.rest.x, 0.1, t.rest.z - TUBE_L * t.size * 0.5));
    return { ...mid, w: this.toScreen(new THREE.Vector3(t.rest.x + this.pitch, 0.1, t.rest.z)).x - this.toScreen(new THREE.Vector3(t.rest.x, 0.1, t.rest.z)).x };
  }

  // ------------------------------------------------------------ tools
  tool(kind: ToolKind): Tool {
    return kind === 'knife' ? this.knife : this.brush;
  }

  /** Take a tool in hand (null: both lie down). */
  setActive(kind: ToolKind | null): void {
    this.knife.active = kind === 'knife';
    this.brush.active = kind === 'brush';
    this.invalidate();
  }

  /**
   * The tip of the tool is at `world`. With a finger the handle points away from
   * the hand, so the finger never hides the point of contact.
   */
  setHand(kind: ToolKind, world: THREE.Vector3, pressed: boolean, touch: boolean): void {
    const t = this.tool(kind);
    t.lean = Math.max(-0.5, Math.min(0.5, t.lean * 0.8 + (world.x - t.hand.x) * 1.2));
    t.hand.copy(world);
    t.pressed = pressed;
    t.angle = touch ? 2.45 : kind === 'knife' ? 0.72 : 0.6;
    if (t.lift < 0.02) {
      // Coming from nowhere on a phone: it appears where it works.
      if (!t.rest.show) t.fade = 0;
      t.press = 0;
    }
    this.invalidate();
  }

  /** The palette has just been cleared: a cloth passes over it and takes the paint away. */
  wipe(): void {
    if (this.still) return;
    this.wiping = 1e-4;
    this.invalidate();
  }

  release(): void {
    this.knife.pressed = this.brush.pressed = false;
    this.invalidate();
  }

  /** Paint showing on a tool. */
  setToolPaint(kind: ToolKind, rgb: RGB | null): void {
    const u = this.tool(kind).mat.uniforms;
    u.uWet.value = rgb ? 1 : 0;
    if (rgb) u.uPaint.value.set(rgb[0], rgb[1], rgb[2]);
    this.invalidate();
  }

  /** Send a tube over the palette (nozzle on `world`), squeeze it, or let it go home. */
  setTube(i: number, world: THREE.Vector3 | null, squeeze = 0): void {
    this.tubes.forEach((t, k) => {
      if (k !== i) return;
      t.active = !!world;
      t.squeeze = squeeze;
      if (world) t.hand.copy(world);
    });
    this.invalidate();
  }

  hopTube(i: number): void {
    this.tubes[i].hop = 1;
    this.invalidate();
  }

  /** Draw attention to a tube: it slides forward and back. */
  nudge(i: number): void {
    if (this.tubes[i]) this.tubes[i].nudge = 1;
    this.invalidate();
  }

  /** A portion has landed at (x, y) on the palette grid: it gives a little, then rests. */
  settle(x: number, y: number): void {
    if (this.still) return;
    this.settling = 1;
    this.paintMat.uniforms.uSettle.value.set(x, y, 0);
  }

  // ------------------------------------------------------------ frame
  /** Advance animations and draw. Returns true while something is still moving. */
  frame(dt: number): boolean {
    let tubes = false, tools = false;
    const wiping = this.animateWipe(dt);
    // Under the cloth the old paint is still in view until the cloth has passed.
    if (!wiping && this.sim.flush()) {
      this.colorTex.needsUpdate = this.normalTex.needsUpdate = this.heightTex.needsUpdate = true;
      this.dirty = true;
    }
    for (const t of this.tubes) tubes = this.animateTube(t, dt) || tubes;
    tools = this.animateTool(this.knife, dt) || tools;
    tools = this.animateTool(this.brush, dt) || tools;
    let soft = false;
    if (this.settling > 0) {
      this.settling = Math.max(0, this.settling - Math.min(dt, 0.05) / 0.6);
      const t = 1 - this.settling;
      this.paintMat.uniforms.uSettle.value.z = this.settling ? 0.13 * Math.exp(-t * 4.5) * Math.cos(t * 13) : 0;
      soft = this.dirty = true;
    }
    if (tubes || tools || wiping) this.dirty = true;
    this.drawn = this.dirty;
    if (this.dirty) {
      this.renderer.render(this.scene, this.camera);
      this.dirty = false;
    }
    return tubes || tools || soft || wiping;
  }

  private glide(from: number, to: number, dt: number, rate: number): number {
    const v = this.still ? to : from + (to - from) * (1 - Math.exp(-dt * rate));
    return Math.abs(to - v) < 0.004 ? to : v;
  }

  private animateWipe(dt: number): boolean {
    if (!this.wiping) return false;
    this.wiping += Math.min(dt, 0.05) / WIPE_S;
    // Anything the player does next is worth more than the cloth.
    const busy = this.tubes.some((t) => t.active) || this.knife.pressed || this.brush.pressed;
    const t = busy ? 1 : this.wiping, m = this.rag, s = this.pal.s, edge = this.paintMat.uniforms.uWiped;
    m.visible = this.ragShadow.mesh.visible = t < 1;
    if (t >= 1) {
      this.wiping = 0;
      edge.value = -1e3;
      this.dirty = true;
      return false;
    }
    const e = t * t * (3 - 2 * t), x = this.pal.x + (-1.75 + 3.5 * e) * s;
    m.position.set(x, 0.3, this.pal.z + Math.sin(t * Math.PI * 3) * 0.42 * s);
    m.rotation.y = 0.35 - t * 0.7;
    m.scale.setScalar(1.35 * s);
    m.material.uniforms.uFade.value = Math.min(1, t * 9, (1 - t) * 6);
    this.ragShadow.place(x, 0.29, m.position.z, m.rotation.y, m.scale.x, m.scale.z, 0, m.material.uniforms.uFade.value);
    edge.value = x;
    return true;
  }

  private animateTube(t: Tube, dt: number): boolean {
    const u = t.mesh.material.uniforms, was = [t.lift, t.hop, t.nudge, u.uSqueeze.value];
    t.lift = this.glide(t.lift, t.active ? 1 : 0, dt, 22);
    t.hop = this.still ? 0 : Math.max(0, t.hop - dt / 0.28);
    t.nudge = Math.max(0, t.nudge - dt / 1.6);
    u.uSqueeze.value = this.glide(u.uSqueeze.value, 0.2 * t.squeeze * t.lift + 0.1 * Math.sin(t.hop * Math.PI), dt, 26);
    const e = t.lift * t.lift * (3 - 2 * t.lift), hop = Math.sin(t.hop * Math.PI), arc = Math.sin(e * Math.PI);
    // In the air it is nearer the eye, tipped over so that its mouth is low above the paint.
    const s = t.size * (1 + 0.05 * hop + 0.1 * e + 0.05 * arc), sz = s * (1 - 0.1 * e), a = t.yaw * (1 - e) + 0.26 * e, reach = (1 - MOUTH) * TUBE_L * sz + 0.07;
    const hx = t.hand.x + Math.sin(a) * reach, hz = t.hand.z + Math.cos(a) * reach;
    const x = t.rest.x + (hx - t.rest.x) * e;
    const z = t.rest.z + (hz - t.rest.z) * e - hop * 0.07 - Math.abs(Math.sin(t.nudge * Math.PI * 2)) * 0.16 * (1 - e) - arc * 0.12;
    const m = t.mesh;
    m.position.set(x, 0.03 + 0.12 * e, z);
    m.rotation.y = a;
    m.scale.set(s * (1 - 0.35 * u.uSqueeze.value * e), 1, sz);
    u.uOpen.value = t.lift < 0.35 ? 0 : 1;
    const air = Math.min(1, e + 0.35 * hop);
    t.shadow.place(x, 0.025 + 0.12 * e, z, a, m.scale.x, sz, air, 1, [1 - 0.55 * e, 1]);
    m.renderOrder = air > 0.02 ? 8 : 2;
    t.shadow.mesh.renderOrder = air > 0.02 ? 7 : 1.5;
    return was[0] !== t.lift || was[1] !== t.hop || was[2] !== t.nudge || Math.abs(was[3] - u.uSqueeze.value) > 1e-4;
  }

  private animateTool(t: Tool, dt: number): boolean {
    const was = t.lift + t.press * 3 + t.fade * 7 + t.lean * 11;
    t.lift = this.glide(t.lift, t.active ? 1 : 0, dt, 20);
    t.press = this.glide(t.press, t.pressed ? 1 : 0, dt, 24);
    // Upright phones have no room for tools at rest: they fade in and out with the gesture.
    t.fade = this.glide(t.fade, t.rest.show ? 1 : t.pressed ? 1 : 0, dt, t.pressed ? 26 : 5);
    if (!t.pressed) t.lean = this.glide(t.lean, 0, dt, 6);
    const e = t.rest.show ? t.lift * t.lift * (3 - 2 * t.lift) : 1, k = this.portrait ? 0.92 : 1, g = t.group;
    // At rest the tip lies on the desk; in hand it is exactly under the pointer.
    g.position.set(t.rest.x + (t.hand.x - t.rest.x) * e, 0.16 + (t.hand.y + 0.004 - 0.16) * e, t.rest.z + (t.hand.z - t.rest.z) * e);
    g.rotation.y = t.rest.a + (t.angle + t.lean * 0.55 - t.rest.a) * e;
    // Pressing: the bristles splay and shorten, the blade flexes.
    g.scale.set(k * (1 + (t.kind === 'brush' ? 0.28 : 0.03) * t.press), 1, k * (1 - 0.05 * t.press));
    // Held by the handle: the shadow meets the tip on the paint and leaves the tool towards the hand.
    t.shadow.place(g.position.x, g.position.y, g.position.z, g.rotation.y, g.scale.x, g.scale.z, e, t.fade, [1 - (0.6 + 0.4 * t.press) * e, 1 - 0.25 * t.press * e]);
    t.mat.uniforms.uFade.value = t.fade;
    g.visible = t.fade > 0.01;
    return was !== t.lift + t.press * 3 + t.fade * 7 + t.lean * 11;
  }

  /** The GPU context came back: everything three.js cannot restore by itself. */
  contextRestored(): void {
    this.colorTex.needsUpdate = this.normalTex.needsUpdate = this.heightTex.needsUpdate = true;
    this.invalidate();
  }

  /** Free this table's GPU memory (the renderer is shared and stays). */
  dispose(): void {
    this.gone = true;
    for (const t of this.desks.values()) t.dispose();
    this.impasto.dispose();
    const mats = new Set<THREE.Material>();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      for (const x of Array.isArray(m.material) ? m.material : [m.material]) mats.add(x);
    });
    // The outlines of the shadows are kept for the next table.
    for (const m of mats) {
      (m as THREE.MeshBasicMaterial).map?.dispose();
      m.dispose();
    }
    for (const m of [this.knife.mat, this.brush.mat, this.rag.material, ...this.tubes.map((t) => t.mesh.material)]) m.uniforms.uMap.value.dispose();
    this.colorTex.dispose();
    this.normalTex.dispose();
    this.heightTex.dispose();
  }
}

const RAG_W = 1.5;

/** The kit's thick paint as light and shade alone: laid over the paint where it has just landed. */
function impastoTexture(): THREE.Texture {
  const t = pictureTexture('impasto', false);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** A flat board with a bevelled edge: `m` is the margin it leaves round a w × d canvas, `y` its height. */
function boardGeometry(w: number, d: number, m: number, y: number): THREE.BufferGeometry {
  const rings: [number, number, number][] = [[w / 2 + m * 0.55, d / 2 + m * 0.55, y], [w / 2 + m, d / 2 + m, y - m * 0.5], [w / 2 + m, d / 2 + m, 0]];
  const pos: number[] = [], uv: number[] = [];
  const quad = (a: number[], b: number[], c: number[], e: number[]) => {
    for (const p of [a, b, c, a, c, e]) {
      pos.push(p[0], p[1], p[2]);
      uv.push(p[0] * 2.4, p[2] * 2.4 + p[1]);
    }
  };
  const at = ([x, z, h]: [number, number, number]) => [[-x, h, -z], [-x, h, z], [x, h, z], [x, h, -z]];
  const top = at(rings[0]);
  quad(top[0], top[1], top[2], top[3]);
  for (let r = 0; r < 2; r++) {
    const a = at(rings[r]), b = at(rings[r + 1]);
    for (let i = 0; i < 4; i++) quad(a[i], b[i], b[(i + 1) % 4], a[(i + 1) % 4]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

/** The studio's renderer, made once and kept: opening another painting costs no new GPU context. */
export function createRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.NeutralToneMapping;
  r.toneMappingExposure = 1.0;
  return r;
}
