import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import woodUrl from '../assets/textures/wood.webp';
import linenUrl from '../assets/textures/canvas.webp';
import { paintMaterial } from './PaintMaterial';
import { PIGMENTS } from '../colors/Pigments';
import { mixCached } from '../colors/PigmentMixer';
import type { RGB } from '../colors/ColorMath';
import { kitUrl } from '../ui/kit';
import { PaintSim } from './PaintSim';
import { GRID_H, GRID_W, PAINT, PALETTE_ASPECT, WOOD } from './paletteMask';

/**
 * The painter's desk, seen from above: the canvas, a big oak palette (the
 * picture of the art kit), metal tubes on a linen cloth, a brush and a palette
 * knife. One warm window light with soft shadows.
 *
 * World units: the desk is y = 0, x to the right, z towards the viewer. The view
 * never moves while playing: everything is framed once per layout.
 */

export { GRID_W, GRID_H };
export type ToolKind = 'knife' | 'brush';

export interface Insets { top: number; right: number; bottom: number; left: number }

/** Palette size at scale 1. */
const PAL_W = 3.9;
const PAL_D = PAL_W / PALETTE_ASPECT;
const PAL_TOP = 0.09;
const CANVAS_TOP = 0.13;
/** Width of the palette-and-tubes block, and depth of the tube row. */
const BLOCK = 4.1;
const ROW = 1.02;
/** Window light direction. */
const SUN = new THREE.Vector3(-4.5, 9, -4);
const FLOOR = 0;

/** The wood under a palette point given as grid cells (y up). The only place where the picture's rows are flipped. */
function cell(mask: Uint8Array, x: number, y: number): boolean {
  const ix = Math.floor(x), iy = GRID_H - 1 - Math.floor(y);
  return ix >= 0 && iy >= 0 && ix < GRID_W && iy < GRID_H && mask[iy * GRID_W + ix] === 1;
}

// ---------------------------------------------------------------- pictures
const PICTURES = { palette: 'paletteOak', brush: 'paintbrush', knife: 'paletteKnife' } as const;
type PictureKey = keyof typeof PICTURES;
const pictures = new Map<PictureKey, HTMLImageElement>();
let loading: Promise<void> | null = null;

/** Fetch and decode the table's pictures; the studio opens once they are here. */
export function loadPictures(): Promise<void> {
  loading ??= Promise.all((Object.keys(PICTURES) as PictureKey[]).map(async (k) => {
    const i = new Image();
    i.src = kitUrl(PICTURES[k]);
    await i.decode();
    pictures.set(k, i);
  })).then(() => undefined);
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

const css = (rgb: readonly number[]) => `rgb(${rgb.map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255)).join(',')})`;

/** Masstone and white tint of a pigment, as printed on its tube. */
function pigmentCss(id: number): { mass: string; tint: string } {
  const mix = (white: number) => mixCached(Array.from({ length: PIGMENTS.length }, (_, i) => (i === id ? 1 : 0) + (i === 0 ? white : 0))).rgb;
  return { mass: css(mix(0)), tint: css(mix(0.35)) };
}

/** Sleeve wrapped round the tube. The middle of the texture faces up when the tube lies on the desk. */
function labelTexture(id: number): THREE.CanvasTexture {
  const p = PIGMENTS[id];
  const { mass, tint } = pigmentCss(id);
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 416;
  const g = c.getContext('2d')!;
  // The real paint colour in a broad band at the shoulder, its white tint at the foot, as on a colour chart.
  g.fillStyle = tint;
  g.fillRect(0, 0, 512, 416);
  g.fillStyle = mass;
  g.fillRect(0, 0, 512, 84);
  // Cream label with the name along the tube.
  g.fillStyle = '#F6EDD8';
  g.fillRect(0, 84, 512, 314);
  g.fillStyle = 'rgba(70,45,20,0.55)';
  g.fillRect(0, 82, 512, 4);
  g.fillRect(0, 396, 512, 4);
  g.fillStyle = '#2E2018';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.translate(257, 241);
  g.rotate(-Math.PI / 2);
  // The sleeve is 512 round and 416 long on a tube 1.35 round and 0.59 long: letters are drawn wide to look right.
  const words = p.name.split(' '), k = 1.86;
  let size = 36;
  const font = () => (g.font = `800 ${size}px "Nunito Variable", system-ui, sans-serif`);
  g.scale(k, 1);
  font();
  while (Math.max(...words.map((x) => g.measureText(x).width)) * k > 304 && --size > 20) font();
  words.forEach((x, i) => g.fillText(x, 0, (i - (words.length - 1) / 2) * size * 1.02));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.wrapS = THREE.RepeatWrapping;
  // A cylinder's seam is on its front: turn the sleeve half round so the label faces up.
  t.offset.x = 0.5;
  return t;
}

const TUBE_R = 0.215;
const TUBE_L = 0.98;

/** A paint tube along local +Y: crimped end at y = 0, cap at the top. */
function makeTube(id: number): { group: THREE.Group; body: THREE.Group; tipY: number; cap: THREE.Mesh } {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const r = TUBE_R, L = TUBE_L, shoulder = L * 0.82;
  const metal = new THREE.MeshStandardMaterial({ color: 0xe3e5ea, metalness: 0.75, roughness: 0.34 });
  const prof: THREE.Vector2[] = [];
  for (let i = 0; i <= 24; i++) prof.push(new THREE.Vector2(r * (0.985 + 0.015 * Math.sin(i)), (i / 24) * shoulder));
  prof.push(new THREE.Vector2(r * 0.7, shoulder + 0.05), new THREE.Vector2(r * 0.34, shoulder + 0.08), new THREE.Vector2(r * 0.3, shoulder + 0.12), new THREE.Vector2(0, shoulder + 0.12));
  const lathe = new THREE.LatheGeometry(prof, 40);
  // Flatten the back into the crimped seam.
  const pos = lathe.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y >= 0.2) continue;
    const t = y / 0.2;
    pos.setZ(i, pos.getZ(i) * (0.08 + 0.92 * Math.sqrt(t)));
    pos.setX(i, pos.getX(i) * (1 + 0.1 * (1 - t)));
  }
  lathe.computeVertexNormals();
  const tube = new THREE.Mesh(lathe, metal);
  tube.castShadow = true;
  const seam = new THREE.Mesh(new THREE.BoxGeometry(r * 2.24, 0.06, 0.03), metal);
  seam.position.y = 0.012;
  seam.castShadow = true;
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.004, r * 1.004, L * 0.6, 40, 1, true), new THREE.MeshStandardMaterial({ map: labelTexture(id), roughness: 0.55, metalness: 0.05 }));
  sleeve.position.y = L * 0.51;
  body.add(tube, seam, sleeve);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.52, r * 0.58, 0.12, 20), new THREE.MeshStandardMaterial({ color: new THREE.Color(pigmentCss(id).mass), roughness: 0.4 }));
  cap.position.y = shoulder + 0.14;
  cap.castShadow = true;
  group.add(cap);
  return { group, body, tipY: shoulder + 0.12, cap };
}

// ---------------------------------------------------------------- hand tools
/**
 * Brush and knife are the kit's pictures, lying in the plane of the desk. `u, v`
 * is the point of the picture that touches the paint: it sits exactly on the
 * pointer. `wet` is how far down the picture paint shows.
 */
const TOOL = {
  brush: { len: 1.62, ratio: 73 / 490, v: 0.012, wet: 0.095 },
  knife: { len: 1.5, ratio: 97 / 484, v: 0.05, wet: 0.17 },
} as const;

const toolVert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const toolFrag = /* glsl */ `
precision highp float;
uniform sampler2D uMap;
uniform vec3 uPaint;
uniform float uWet;
uniform float uEdge;
uniform float uFade;
uniform float uShadow;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(uMap, vUv);
  float a = c.a * uFade;
  if (uShadow > 0.5) {
    // Soft: a few taps around, no blur pass.
    float s = 0.0;
    for (int i = 0; i < 8; i++) { float k = float(i) * 0.7853982; s += texture2D(uMap, vUv + vec2(cos(k) * 0.1, sin(k) * 0.016)).a; }
    gl_FragColor = vec4(0.1, 0.05, 0.02, (s / 8.0) * 0.34 * uFade);
    return;
  }
  if (a < 0.01) discard;
  float v = 1.0 - vUv.y;
  float ragged = sin(vUv.x * 47.0) * 0.01 + sin(vUv.x * 19.0 + 1.0) * 0.014;
  float wet = uWet * smoothstep(uEdge + ragged + 0.012, uEdge + ragged - 0.012, v);
  float l = dot(c.rgb, vec3(0.3, 0.59, 0.11));
  // The loaded colour itself, with only a little of the bristles' own relief.
  vec3 paint = uPaint * (0.72 + 0.4 * smoothstep(0.25, 0.9, l)) + 0.16 * smoothstep(0.12, 0.0, abs(vUv.x - 0.36)) * smoothstep(uEdge, 0.02, v);
  gl_FragColor = vec4(mix(c.rgb, paint, wet), a);
}
`;

interface Tool {
  kind: ToolKind;
  group: THREE.Group;
  mat: THREE.ShaderMaterial;
  shade: THREE.ShaderMaterial;
  shadow: THREE.Mesh;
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

function makeTool(kind: ToolKind, tex: THREE.Texture): Tool {
  const d = TOOL[kind], w = d.len * d.ratio;
  const geo = new THREE.PlaneGeometry(w, d.len);
  geo.rotateX(-Math.PI / 2);
  // The contact point is the local origin.
  geo.translate(0, 0, d.len / 2 - d.v * d.len);
  const mat = (shadow: boolean) => {
    const m = new THREE.ShaderMaterial({
      vertexShader: toolVert,
      fragmentShader: toolFrag,
      uniforms: { uMap: { value: tex }, uPaint: { value: new THREE.Vector3(1, 1, 1) }, uWet: { value: 0 }, uEdge: { value: d.wet }, uFade: { value: 1 }, uShadow: { value: shadow ? 1 : 0 } },
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    m.toneMapped = false;
    return m;
  };
  const m = mat(false), s = mat(true);
  const mesh = new THREE.Mesh(geo, m), shadow = new THREE.Mesh(geo, s);
  mesh.renderOrder = 6;
  shadow.renderOrder = 5;
  const group = new THREE.Group();
  group.add(shadow, mesh);
  return { kind, group, mat: m, shade: s, shadow, rest: { x: 0, z: 0, a: 0, show: true }, lift: 0, active: false, press: 0, pressed: false, hand: new THREE.Vector3(), angle: 0.6, lean: 0, fade: 1 };
}

/**
 * A photograph of wood in another species: `sat` pulls it towards grey, `gain`
 * tints it (the material colour alone can only multiply, which makes orange wood redder).
 */
function wood(map: THREE.Texture, sat: number, gain: [number, number, number], o: THREE.MeshLambertMaterialParameters = {}): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ map, ...o });
  m.onBeforeCompile = (p) => {
    p.fragmentShader = p.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))), diffuseColor.rgb, ${sat.toFixed(3)}) * vec3(${gain.map((g) => g.toFixed(3)).join(', ')});`);
  };
  m.customProgramCacheKey = () => `wood${sat}${gain.join()}`;
  return m;
}

/** A rumpled linen cloth with a frayed edge and its own soft shadow. */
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
  g.shadowColor = 'rgba(25,12,3,0.6)';
  g.shadowBlur = 14;
  g.shadowOffsetX = 5;
  g.shadowOffsetY = 6;
  g.fillStyle = '#E4D8C1';
  g.fill();
  g.shadowColor = 'transparent';
  g.save();
  g.clip();
  // Broad folds, then the weave.
  for (let i = 0; i < 9; i++) {
    const x = rnd() * W, w = 40 + rnd() * 90, k = (rnd() - 0.5) * 160, lg = g.createLinearGradient(x, 0, x + w, w * 0.25);
    lg.addColorStop(0, 'rgba(90,66,40,0)');
    lg.addColorStop(0.42, 'rgba(90,66,40,0.17)');
    lg.addColorStop(0.55, 'rgba(255,250,238,0.4)');
    lg.addColorStop(1, 'rgba(255,250,238,0)');
    g.fillStyle = lg;
    g.beginPath();
    g.moveTo(x, 0); g.lineTo(x + w, 0); g.lineTo(x + w + k, H); g.lineTo(x + k, H);
    g.fill();
  }
  for (let x = 0; x < W; x += 3) {
    g.fillStyle = `rgba(${rnd() < 0.5 ? '96,74,48' : '255,250,240'},${0.05 + rnd() * 0.15})`;
    g.fillRect(x, 0, 1.6, H);
  }
  for (let y = 0; y < H; y += 3) {
    g.fillStyle = `rgba(${rnd() < 0.5 ? '96,74,48' : '255,250,240'},${0.05 + rnd() * 0.15})`;
    g.fillRect(0, y, W, 1.6);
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
  group: THREE.Group;
  body: THREE.Group;
  tipY: number;
  cap: THREE.Mesh;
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
  private key: THREE.DirectionalLight;
  private ray = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private w = 1;
  private h = 1;
  insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  private aspect = 1.5;
  /** Room kept free to the right of the palette, in pixels (tool column on phones). */
  private side = 0;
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
    renderer.shadowMap.enabled = quality !== 'low';
    // Shadows are redrawn only when a tube moves.
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    this.scene.background = new THREE.Color(0x4a2f1c);
    this.scene.environment = roomEnvironment(renderer);
    this.scene.environmentIntensity = 0.6;

    this.scene.add(new THREE.HemisphereLight(0xfff1dc, 0x7a5638, 1.3));
    this.key = new THREE.DirectionalLight(0xffe9cc, 2.2);
    this.key.castShadow = true;
    this.key.shadow.mapSize.setScalar(quality === 'high' ? 2048 : 1024);
    this.key.shadow.radius = 4;
    this.key.shadow.bias = -0.0006;
    this.key.shadow.normalBias = 0.02;
    this.scene.add(this.key, this.key.target);

    // Desk: dark walnut, so that canvas, palette and paint stand out.
    const grain = new THREE.TextureLoader().load(woodUrl, () => this.invalidate());
    grain.colorSpace = THREE.SRGBColorSpace;
    grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
    grain.anisotropy = 4;
    grain.repeat.set(2.6, 5.2);
    grain.rotation = Math.PI / 2;
    const desk = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), wood(grain, 0.8, [0.19, 0.155, 0.17]));
    desk.rotation.x = -Math.PI / 2;
    desk.position.y = FLOOR;
    desk.receiveShadow = true;
    this.scene.add(desk);
    this.sunlight = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: windowTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.sunlight.position.y = 0.004;
    this.scene.add(this.sunlight);

    // Linen cloth under the tubes.
    this.cloth = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: clothTexture(), transparent: true, depthWrite: false }));
    this.cloth.receiveShadow = true;
    this.scene.add(this.cloth);

    // The oak palette: the kit's picture, its own outline casting the shadow.
    const oak = pictureTexture('palette', true);
    const pg = new THREE.PlaneGeometry(PAL_W, PAL_D);
    pg.rotateX(-Math.PI / 2);
    const board = new THREE.Mesh(pg, wood(oak, 0.7, [0.74, 0.86, 0.82], { transparent: true, alphaTest: 0.35 }));
    board.position.y = PAL_TOP;
    board.castShadow = true;
    board.receiveShadow = true;
    this.palette.add(board);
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
    const paint = new THREE.Mesh(g, paintMaterial(this.colorTex, this.normalTex, this.heightTex, GRID_W, GRID_H, SUN));
    paint.frustumCulled = false;
    paint.renderOrder = 2;
    paint.position.y = PAL_TOP + 0.004;
    this.palette.add(paint);

    this.scene.add(this.canvasGroup);

    pigments.forEach((id) => {
      const t = makeTube(id);
      this.scene.add(t.group);
      this.tubes.push({ ...t, id, rest: new THREE.Vector3(), yaw: 0, size: 1, lift: 0, active: false, squeeze: 0, hand: new THREE.Vector3(), nudge: 0, hop: 0 });
    });
    this.knife = makeTool('knife', pictureTexture('knife', false));
    this.brush = makeTool('brush', pictureTexture('brush', false));
    this.scene.add(this.knife.group, this.brush.group);
  }

  private sunlight: THREE.Mesh;

  invalidate(): void {
    this.dirty = true;
  }

  // ------------------------------------------------------------ artwork
  setPainting(material: THREE.Material, aspect: number): void {
    this.aspect = aspect;
    const side = new THREE.TextureLoader().load(linenUrl, () => this.invalidate());
    side.colorSpace = THREE.SRGBColorSpace;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1, CANVAS_TOP - 0.004, 1), new THREE.MeshLambertMaterial({ map: side, color: 0xf0e8d8 }));
    frame.position.y = (CANVAS_TOP - 0.004) / 2;
    frame.scale.set(1.012, 1, 1.012);
    frame.castShadow = true;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
    face.rotation.x = -Math.PI / 2;
    face.position.y = CANVAS_TOP;
    this.canvasGroup.add(frame, face);
  }

  // ------------------------------------------------------------ layout
  /** `side`: pixels kept free at the right of the palette (phones held upright). */
  resize(w: number, h: number, insets: Insets, portrait: boolean, side = 0): void {
    this.w = Math.max(1, w);
    this.h = Math.max(1, h);
    this.insets = insets;
    this.portrait = portrait;
    this.side = side;
    this.renderer.setPixelRatio(this.pixelRatio());
    this.renderer.setSize(this.w, this.h, false);
    this.canvas.style.width = `${this.w}px`;
    this.canvas.style.height = `${this.h}px`;
    this.camera.aspect = this.w / this.h;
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

  /**
   * Everything is placed in a world rectangle with the proportions of the free
   * area: canvas beside (landscape) or above (portrait) the palette, tubes under it.
   */
  private layout(): void {
    const aw = Math.max(50, this.w - this.insets.left - this.insets.right), ah = Math.max(50, this.h - this.insets.top - this.insets.bottom);
    let W: number, H: number, px: number;
    const block = PAL_D + 0.14 + ROW;
    if (this.portrait) {
      px = aw / BLOCK;
      W = BLOCK;
      H = ah / px;
      const room = H - ROW - 0.24;
      // The palette takes the width left by the tool column, but never starves the painting.
      const pw = Math.min(W - this.side / px, (room - Math.min(2.1, W / this.aspect)) * PALETTE_ASPECT, PAL_W + 0.1);
      const pd = pw / PALETTE_ASPECT;
      const maxD = room - pd;
      const cw = Math.min(W - 0.06, maxD * this.aspect), cd = cw / this.aspect;
      const spare = Math.max(0, maxD - cd);
      this.canvasSize.set(cw, cd);
      this.canvasGroup.position.set(0, 0, -H / 2 + spare * 0.4 + cd / 2 + 0.02);
      this.pal = { s: pw / PAL_W, x: this.side ? -W / 2 + pw / 2 : 0, z: -H / 2 + spare * 0.75 + cd + 0.12 + pd / 2 };
      this.placeTubes(0, H / 2 - ROW / 2 - spare * 0.05);
    } else {
      px = Math.min(ah / block, (0.45 * aw) / BLOCK);
      W = aw / px;
      H = ah / px;
      // Many tubes on a small screen: the row grows wider, so each stays large enough for a finger.
      const row = Math.max(BLOCK, Math.min(5, (this.tubes.length * 43) / px + 0.1));
      const gap = 0.42, maxW = W - row - gap;
      const cw = Math.min(maxW, H * this.aspect, 7), cd = cw / this.aspect;
      this.canvasSize.set(cw, cd);
      // A tall painting leaves room: share it, so the two halves sit together.
      const slack = maxW - cw;
      this.canvasGroup.position.set(-W / 2 + slack * 0.5 + cw / 2, 0, 0);
      this.pal = { s: 1, x: W / 2 - slack * 0.18 - row / 2, z: -block / 2 + PAL_D / 2 };
      this.placeTubes(this.pal.x, block / 2 - ROW / 2, row);
    }
    this.canvasGroup.scale.set(this.canvasSize.x, 1, this.canvasSize.y);
    this.palette.position.set(this.pal.x, 0, this.pal.z);
    this.palette.scale.set(this.pal.s, 1, this.pal.s);
    // The tools lie by the palette's upper left edge, where its outline leaves the desk free.
    const p = this.pal;
    this.brush.rest = { x: p.x - 1.98 * p.s, z: p.z + 0.02, a: -0.1, show: !this.portrait };
    this.knife.rest = { x: p.x + 1.14, z: p.z + 0.02, a: 0.3, show: !this.portrait };
    // Nothing fades out from a place it never had.
    for (const t of [this.brush, this.knife]) if (!t.rest.show && !t.pressed) t.fade = 0;
    this.key.target.position.set(0, 0, 0);
    this.key.position.copy(SUN);
    const sc = this.key.shadow.camera, R = Math.hypot(W, H) / 2 + 0.4;
    sc.left = -R; sc.right = R; sc.top = R; sc.bottom = -R; sc.near = 1; sc.far = 24;
    sc.updateProjectionMatrix();
    this.sunlight.scale.set(Math.max(W, H) * 1.5, 1, Math.max(W, H) * 1.5);
    this.renderer.shadowMap.needsUpdate = true;
    this.frameRect(W, H);
  }

  private placeTubes(cx: number, z: number, row = BLOCK): void {
    const n = this.tubes.length, pitch = Math.min(0.62, (row - 0.1) / n), size = Math.min(1, (pitch * 0.93) / (TUBE_R * 2));
    this.tubes.forEach((t, i) => {
      t.size = size;
      // A slightly uneven row reads as laid by hand.
      t.rest.set(cx + (i - (n - 1) / 2) * pitch, TUBE_R * size + 0.012, z + TUBE_L * 0.5 + (i % 2 ? 0.014 : -0.014));
      t.yaw = (((i * 37) % 7) - 3) * 0.008;
    });
    this.pitch = pitch;
    this.cloth.position.set(cx, 0.007, z + 0.02);
    this.cloth.scale.set(Math.min(row + 0.1, n * pitch + 0.3), 1, ROW + 0.1);
  }
  private pitch = 0.5;

  /** Put the world rectangle W × H (centred on the origin) exactly in the free area. */
  private frameRect(W: number, H: number): void {
    const aw = Math.max(50, this.w - this.insets.left - this.insets.right), ah = Math.max(50, this.h - this.insets.top - this.insets.bottom);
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
    cam.setViewOffset(this.w, this.h, (b.x0 + b.x1) / 2 - this.insets.left - aw / 2, (b.y0 + b.y1) / 2 - this.insets.top - ah / 2, this.w, this.h);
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

  // ------------------------------------------------------------ frame
  /** Advance animations and draw. Returns true while something is still moving. */
  frame(dt: number): boolean {
    let tubes = false, tools = false;
    if (this.sim.flush()) {
      this.colorTex.needsUpdate = this.normalTex.needsUpdate = this.heightTex.needsUpdate = true;
      this.dirty = true;
    }
    for (const t of this.tubes) tubes = this.animateTube(t, dt) || tubes;
    tools = this.animateTool(this.knife, dt) || tools;
    tools = this.animateTool(this.brush, dt) || tools;
    if (tubes) this.renderer.shadowMap.needsUpdate = true;
    if (tubes || tools) this.dirty = true;
    this.drawn = this.dirty;
    if (this.dirty) {
      this.renderer.render(this.scene, this.camera);
      this.dirty = false;
    }
    return tubes || tools;
  }

  private glide(from: number, to: number, dt: number, rate: number): number {
    const v = this.still ? to : from + (to - from) * (1 - Math.exp(-dt * rate));
    return Math.abs(to - v) < 0.004 ? to : v;
  }

  private animateTube(t: Tube, dt: number): boolean {
    const was = [t.lift, t.hop, t.nudge, t.body.scale.x];
    t.lift = this.glide(t.lift, t.active ? 1 : 0, dt, 22);
    t.hop = this.still ? 0 : Math.max(0, t.hop - dt / 0.28);
    t.nudge = Math.max(0, t.nudge - dt / 1.6);
    const e = t.lift * t.lift * (3 - 2 * t.lift), S = t.size;
    // Over the palette the tube still points away from the viewer, nozzle low over the paint.
    const tilt = -Math.PI / 2 - 0.42 * e;
    const reach = (t.tipY + 0.05) * S;
    const hx = t.hand.x, hy = t.hand.y + 0.16 + Math.sin(0.42) * reach, hz = t.hand.z + Math.cos(0.42) * reach;
    t.group.position.set(t.rest.x + (hx - t.rest.x) * e, t.rest.y + (hy - t.rest.y) * e + Math.sin(e * Math.PI) * 0.25, t.rest.z + (hz - t.rest.z) * e);
    t.group.position.z -= Math.sin(t.hop * Math.PI) * 0.07 + Math.abs(Math.sin(t.nudge * Math.PI * 2)) * 0.16 * (1 - e);
    t.group.rotation.set(tilt, 0, t.yaw * (1 - e));
    t.group.scale.setScalar(S * (1 + 0.06 * Math.sin(t.hop * Math.PI)));
    t.cap.visible = t.lift < 0.35;
    // Squeeze: the body pinches in the middle and shortens a touch.
    const s = this.glide(1 - t.body.scale.x, 0.2 * t.squeeze + 0.12 * Math.sin(t.hop * Math.PI), dt, 26);
    t.body.scale.set(1 - s, 1 - s * 0.2, 1 - s * 1.6);
    return was[0] !== t.lift || was[1] !== t.hop || was[2] !== t.nudge || Math.abs(was[3] - t.body.scale.x) > 1e-4;
  }

  private animateTool(t: Tool, dt: number): boolean {
    const was = t.lift + t.press * 3 + t.fade * 7 + t.lean * 11;
    t.lift = this.glide(t.lift, t.active ? 1 : 0, dt, 20);
    t.press = this.glide(t.press, t.pressed ? 1 : 0, dt, 24);
    // Upright phones have no room for tools at rest: they fade in and out with the gesture.
    t.fade = this.glide(t.fade, t.rest.show ? 1 : t.pressed ? 1 : 0, dt, t.pressed ? 26 : 5);
    if (!t.pressed) t.lean = this.glide(t.lean, 0, dt, 6);
    const e = t.rest.show ? t.lift * t.lift * (3 - 2 * t.lift) : 1;
    const k = this.portrait ? 0.92 : 1;
    // At rest the tip lies on the desk; in hand it is exactly under the pointer.
    t.group.position.set(t.rest.x + (t.hand.x - t.rest.x) * e, 0.16 + (t.hand.y + 0.004 - 0.16) * e, t.rest.z + (t.hand.z - t.rest.z) * e);
    t.group.rotation.y = t.rest.a + (t.angle + t.lean * 0.55 - t.rest.a) * e;
    // Pressing: the bristles splay and shorten, the blade flexes.
    t.group.scale.set(k * (1 + 0.1 * t.press * (t.kind === 'brush' ? 1 : 0.3)), 1, k * (1 - 0.05 * t.press));
    // The shadow comes closer as the tool goes down on the paint.
    const up = (0.05 + 0.1 * (1 - t.press) * e) / k, a = t.group.rotation.y, sx = up * 0.9, sz = up;
    t.shadow.position.set(sx * Math.cos(a) - sz * Math.sin(a), 0, sx * Math.sin(a) + sz * Math.cos(a));
    t.mat.uniforms.uFade.value = t.shade.uniforms.uFade.value = t.fade;
    t.group.visible = t.fade > 0.01;
    return was !== t.lift + t.press * 3 + t.fade * 7 + t.lean * 11;
  }

  /** The GPU context came back: everything three.js cannot restore by itself. */
  contextRestored(): void {
    this.scene.environment = roomEnvironment(this.renderer, true);
    this.renderer.shadowMap.needsUpdate = true;
    this.colorTex.needsUpdate = this.normalTex.needsUpdate = this.heightTex.needsUpdate = true;
    this.invalidate();
  }

  /** Free this table's GPU memory (the renderer is shared and stays). */
  dispose(): void {
    const mats = new Set<THREE.Material>();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      for (const x of Array.isArray(m.material) ? m.material : [m.material]) mats.add(x);
    });
    for (const m of mats) {
      (m as THREE.MeshStandardMaterial).map?.dispose();
      m.dispose();
    }
    for (const t of [this.knife, this.brush]) t.mat.uniforms.uMap.value.dispose();
    this.key.shadow.map?.dispose();
    this.key.dispose();
    this.colorTex.dispose();
    this.normalTex.dispose();
    this.heightTex.dispose();
  }
}

/** Light falling through a paned window, as a soft pattern on the desk. */
function windowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, 256, 256);
  g.filter = 'blur(5px)';
  g.setTransform(1, 0.16, -0.62, 1, 92, -14);
  const lg = g.createLinearGradient(0, 0, 256, 200);
  lg.addColorStop(0, 'rgba(255,196,120,0.36)');
  lg.addColorStop(1, 'rgba(255,186,110,0.1)');
  g.fillStyle = lg;
  for (let y = 0; y < 5; y++) for (let x = 0; x < 3; x++) g.fillRect(x * 92, y * 58, 80, 50);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Room reflections for the metal of the tubes and tools: built once per renderer. */
const rooms = new WeakMap<THREE.WebGLRenderer, THREE.Texture>();
function roomEnvironment(r: THREE.WebGLRenderer, rebuild = false): THREE.Texture {
  let t = rebuild ? undefined : rooms.get(r);
  if (!t) {
    const pmrem = new THREE.PMREMGenerator(r);
    t = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    rooms.set(r, t);
  }
  return t;
}

/** The studio's renderer, made once and kept: opening another painting costs no new GPU context. */
export function createRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.NeutralToneMapping;
  r.toneMappingExposure = 1.0;
  r.shadowMap.type = THREE.PCFShadowMap;
  return r;
}
