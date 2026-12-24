import * as THREE from 'three';
import type { ArtworkAssets } from '../art/ArtworkAssets';
import type { ArtworkDef } from '../art/ArtworkTypes';
import { hexToRgb, rgbToHex, srgbToLinear, type RGB } from '../colors/ColorMath';

/**
 * The paint on the canvas.
 *
 * Brush strokes are stamped on the GPU into a render target the size of the
 * artwork's label map (premultiplied colour + coverage). In guided mode a stamp
 * only lands on pixels of the colour group where the stroke began, so the
 * original masks keep every edge clean. The canvas shader then lays the paint
 * over the original painting with "detail transfer": the painted colour carries
 * the original's own light, shade and brushwork, and painting a group with its
 * original colour gives back the original pixels exactly.
 *
 * A coarse CPU grid (1/4 resolution) keeps score of which group is covered by
 * which colour, so a region can finish on its own once most of it is painted
 * (nobody has to chase every pixel) and repainting a region with a new colour
 * takes over when the new colour dominates.
 */

/** Colour groups per painting the canvas shader can hold. */
export const MAX_GROUPS = 24;

const COARSE = 4;
/** Share of a region that must be painted before the rest fills in by itself. */
export const AUTO_FINISH = 0.72;
/** Share a new colour must cover on an already painted region to take it over. */
export const TAKE_OVER = 0.72;

interface Fill {
  g: number;
  t: number;
  dur: number;
  under: boolean;
  id: number;
}

export interface Stamp {
  u: number;
  v: number;
  dx: number;
  dy: number;
  r: number;
  a: number;
}

const stampVert = /* glsl */ `
attribute vec2 iCenter;
attribute vec2 iDir;
attribute float iRadius;
attribute float iAlpha;
uniform vec2 uAspect;
varying vec2 vQ;
varying float vA;
void main() {
  vQ = position.xy;
  vA = iAlpha;
  vec2 d = normalize(iDir);
  vec2 n = vec2(-d.y, d.x);
  // Elongated along the stroke: a loaded flat brush.
  vec2 p = iCenter + (d * position.x * 1.15 + n * position.y) * iRadius * uAspect;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

const stampFrag = /* glsl */ `
precision highp float;
uniform sampler2D uLabels;
uniform vec2 uSize;
uniform int uGroup;
uniform vec3 uColor;
uniform float uSeed;
varying vec2 vQ;
varying float vA;
float hash(float n) { return fract(sin(n) * 43758.5453); }
float noise1(float x) { float i = floor(x), f = fract(x); return mix(hash(i), hash(i + 1.0), f * f * (3.0 - 2.0 * f)); }
void main() {
  if (uGroup >= 0) {
    int g = int(floor(texture2D(uLabels, gl_FragCoord.xy / uSize).r * 255.0 + 0.5));
    if (g != uGroup) discard;
  }
  float d = length(vec2(vQ.x * 0.85, vQ.y));
  float shape = smoothstep(1.0, 0.45, d);
  // Bristle streaks: the same across-stroke offset gives the same streak in every
  // stamp of a stroke, so the marks run continuously along the gesture.
  float b = 0.55 + 0.45 * noise1(vQ.y * 7.0 + uSeed) * (0.6 + 0.4 * noise1(vQ.y * 23.0 + uSeed * 1.7));
  float a = clamp(shape * b * vA, 0.0, 1.0);
  if (a < 0.003) discard;
  gl_FragColor = vec4(uColor * a, a);
}
`;

const quadVert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

/** Straight copy of one strokes target into another (undo steps). */
const copyFrag = /* glsl */ `
precision highp float;
uniform sampler2D uSrc;
varying vec2 vUv;
void main() { gl_FragColor = texture2D(uSrc, vUv); }
`;

interface UndoStep {
  rt: THREE.WebGLRenderTarget;
  cells: Uint16Array;
  settled: (number | null)[];
}

/** Bakes a finished fill into the strokes target (only the group's own pixels). */
const bakeFrag = /* glsl */ `
precision highp float;
uniform sampler2D uLabels;
uniform int uGroup;
uniform vec3 uColor;
varying vec2 vUv;
void main() {
  int g = int(floor(texture2D(uLabels, vUv).r * 255.0 + 0.5));
  if (g != uGroup) discard;
  gl_FragColor = vec4(uColor, 1.0);
}
`;

const canvasVert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;

const canvasFrag = /* glsl */ `
precision highp float;
uniform sampler2D uImage;
uniform sampler2D uLabels;
uniform sampler2D uStrokes;
uniform vec2 uTexel;
uniform float uAspect;
uniform float uTime;
uniform vec3 uMed[${MAX_GROUPS}];
uniform float uLum[${MAX_GROUPS}];
uniform vec3 uFillCol[${MAX_GROUPS}];
uniform float uFillProg[${MAX_GROUPS}];
uniform float uFillUnder[${MAX_GROUPS}];
uniform vec2 uFillSeed[${MAX_GROUPS}];
uniform int uHover;
uniform float uHoverOn;
uniform float uOriginal;
varying vec2 vUv;

vec3 toLin(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 toSrgb(vec3 c) { c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
int groupAt(vec2 t) { return int(floor(texture2D(uLabels, t).r * 255.0 + 0.5)); }

void main() {
  vec2 t = vec2(vUv.x, 1.0 - vUv.y);
  vec3 orig = texture2D(uImage, t).rgb;
  vec3 lin = toLin(orig);
  float L = dot(lin, vec3(0.2126, 0.7152, 0.0722));
  int g = groupAt(t);
  // Unpainted: the faded, colourless canvas of a work waiting for paint.
  vec3 grey = toSrgb(vec3(mix(L, 0.2, 0.06)) * vec3(1.03, 1.0, 0.93));

  vec4 s = texture2D(uStrokes, t);
  float A = s.a;
  vec3 C = A > 0.001 ? s.rgb / A : vec3(0.0);
  float fp = uFillProg[g];
  if (fp > 0.0) {
    vec2 q = vec2(t.x * uAspect, t.y);
    float d = distance(q, vec2(uFillSeed[g].x * uAspect, uFillSeed[g].y)) / max(1.0, uAspect);
    float organic = noise(q * 7.0) * 0.6 + noise(q * 23.0) * 0.4;
    float m = smoothstep(0.0, 0.1, fp * 1.5 - (d * 0.9 + organic * 0.3));
    vec3 F = uFillCol[g];
    if (uFillUnder[g] > 0.5) {
      float A2 = A + m * (1.0 - A);
      C = A2 > 0.001 ? (C * A + F * m * (1.0 - A)) / A2 : C;
      A = A2;
    } else {
      float A2 = m + A * (1.0 - m);
      C = A2 > 0.001 ? (F * m + C * A * (1.0 - m)) / A2 : C;
      A = A2;
    }
  }
  vec3 col = grey;
  if (A > 0.001) {
    // Detail transfer: the paint, lit by the painting's own light and shade, plus the
    // original's local colour variation around its group colour.
    float gl = max(uLum[g], 0.004);
    float shade = clamp(L / gl, 0.0, 3.0);
    shade = shade < 1.0 ? shade : 1.0 + (shade - 1.0) * 0.55;
    vec3 painted = max(toLin(C) * shade + (lin - uMed[g] * shade), vec3(0.0));
    col = mix(grey, toSrgb(painted), A);
  }
  if (uHoverOn > 0.5 && g == uHover) {
    float diff = 0.0;
    diff += float(groupAt(t + vec2(uTexel.x * 1.6, 0.0)) != g);
    diff += float(groupAt(t - vec2(uTexel.x * 1.6, 0.0)) != g);
    diff += float(groupAt(t + vec2(0.0, uTexel.y * 1.6)) != g);
    diff += float(groupAt(t - vec2(0.0, uTexel.y * 1.6)) != g);
    float pulse = 0.55 + 0.45 * sin(uTime * 4.0);
    col = mix(col, vec3(1.0, 0.96, 0.82), min(1.0, diff) * (0.5 + 0.4 * pulse));
  }
  col = mix(col, orig, uOriginal);
  gl_FragColor = vec4(col, 1.0);
}
`;

export class PaintLayer {
  readonly art: ArtworkDef;
  readonly W: number;
  readonly H: number;
  readonly material: THREE.ShaderMaterial;
  private renderer: THREE.WebGLRenderer;
  private rt: THREE.WebGLRenderTarget;
  private steps: UndoStep[] = [];
  private spare: UndoStep[] = [];
  private copyMat: THREE.ShaderMaterial;
  /** Undo steps kept (each is one copy of the paint layer). */
  maxSteps = 8;
  private imageTex: THREE.Texture;
  private labelTex: THREE.DataTexture;
  private labels: Uint8Array;
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private stampScene = new THREE.Scene();
  private stampMesh: THREE.Mesh;
  private stampMat: THREE.ShaderMaterial;
  private stampGeo: THREE.InstancedBufferGeometry;
  private bakeScene = new THREE.Scene();
  private bakeOver: THREE.ShaderMaterial;
  private bakeUnder: THREE.ShaderMaterial;
  private bakeMesh: THREE.Mesh;
  private pending: Stamp[] = [];
  private pendingColor: RGB = [1, 1, 1];
  private pendingGroup = -1;
  private seed = 0;
  // Coarse coverage bookkeeping.
  private cw: number;
  private ch: number;
  private coarseLabel: Uint8Array;
  private coarseId: Uint16Array;
  private groupCells: number[];
  private counts: Map<number, number>[];
  /** Colours ever used on this canvas: id - 1 → sRGB. */
  readonly colors: RGB[] = [];
  /** Settled colour id per group (null: not painted yet). */
  readonly settled: (number | null)[];
  private fills: Fill[] = [];
  private dirtyGroups = new Set<number>();
  onSettled: (g: number) => void = () => undefined;
  /** Group of the stroke in progress (guided mode), or -1. */
  private strokeGroup = -1;
  private last: { u: number; v: number } | null = null;
  private stampColor: RGB = [1, 1, 1];
  private stampId = 0;
  private time = 0;

  constructor(renderer: THREE.WebGLRenderer, art: ArtworkDef, assets: ArtworkAssets) {
    this.renderer = renderer;
    this.art = art;
    this.W = assets.width;
    this.H = assets.height;
    this.labels = assets.labels;
    const img = new THREE.Texture(assets.image);
    img.flipY = false;
    img.colorSpace = THREE.NoColorSpace;
    img.minFilter = THREE.LinearMipmapLinearFilter;
    img.generateMipmaps = true;
    img.anisotropy = 4;
    img.needsUpdate = true;
    this.imageTex = img;
    const lab = new THREE.DataTexture(assets.labels, this.W, this.H, THREE.RedFormat, THREE.UnsignedByteType);
    lab.unpackAlignment = 1;
    lab.flipY = false;
    lab.minFilter = lab.magFilter = THREE.NearestFilter;
    lab.generateMipmaps = false;
    lab.needsUpdate = true;
    this.labelTex = lab;
    this.rt = new THREE.WebGLRenderTarget(this.W, this.H, { depthBuffer: false, stencilBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    this.clearTarget();

    const n = Math.min(MAX_GROUPS, art.groups.length);
    const med = Array.from({ length: MAX_GROUPS }, () => new THREE.Vector3());
    const lum = new Float32Array(MAX_GROUPS).fill(0.2);
    art.groups.slice(0, n).forEach((g, i) => {
      const c = hexToRgb(g.original);
      med[i].set(srgbToLinear(c[0]), srgbToLinear(c[1]), srgbToLinear(c[2]));
      lum[i] = g.lum;
    });
    this.material = new THREE.ShaderMaterial({
      vertexShader: canvasVert,
      fragmentShader: canvasFrag,
      uniforms: {
        uImage: { value: img },
        uLabels: { value: lab },
        uStrokes: { value: this.rt.texture },
        uTexel: { value: new THREE.Vector2(1 / this.W, 1 / this.H) },
        uAspect: { value: this.W / this.H },
        uTime: { value: 0 },
        uMed: { value: med },
        uLum: { value: lum },
        uFillCol: { value: Array.from({ length: MAX_GROUPS }, () => new THREE.Vector3()) },
        uFillProg: { value: new Float32Array(MAX_GROUPS) },
        uFillUnder: { value: new Float32Array(MAX_GROUPS) },
        uFillSeed: { value: Array.from({ length: MAX_GROUPS }, () => new THREE.Vector2(0.5, 0.5)) },
        uHover: { value: -1 },
        uHoverOn: { value: 0 },
        uOriginal: { value: 0 },
      },
    });
    this.material.toneMapped = false;

    this.copyMat = new THREE.ShaderMaterial({ vertexShader: quadVert, fragmentShader: copyFrag, uniforms: { uSrc: { value: null } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending });

    // Instanced stamps.
    const base = new THREE.PlaneGeometry(2, 2);
    this.stampGeo = new THREE.InstancedBufferGeometry();
    this.stampGeo.index = base.index;
    this.stampGeo.setAttribute('position', base.getAttribute('position'));
    const MAXI = 256;
    this.stampGeo.setAttribute('iCenter', new THREE.InstancedBufferAttribute(new Float32Array(MAXI * 2), 2));
    this.stampGeo.setAttribute('iDir', new THREE.InstancedBufferAttribute(new Float32Array(MAXI * 2), 2));
    this.stampGeo.setAttribute('iRadius', new THREE.InstancedBufferAttribute(new Float32Array(MAXI), 1));
    this.stampGeo.setAttribute('iAlpha', new THREE.InstancedBufferAttribute(new Float32Array(MAXI), 1));
    this.stampGeo.instanceCount = 0;
    this.stampMat = new THREE.ShaderMaterial({
      vertexShader: stampVert,
      fragmentShader: stampFrag,
      uniforms: {
        uLabels: { value: lab },
        uSize: { value: new THREE.Vector2(this.W, this.H) },
        uGroup: { value: -1 },
        uColor: { value: new THREE.Vector3(1, 1, 1) },
        uSeed: { value: 0 },
        uAspect: { value: new THREE.Vector2(1, this.W / this.H) },
      },
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    this.stampMesh = new THREE.Mesh(this.stampGeo, this.stampMat);
    this.stampMesh.frustumCulled = false;
    this.stampScene.add(this.stampMesh);

    const bakeU = () => ({ uLabels: { value: lab }, uGroup: { value: 0 }, uColor: { value: new THREE.Vector3() } });
    this.bakeOver = new THREE.ShaderMaterial({ vertexShader: quadVert, fragmentShader: bakeFrag, uniforms: bakeU(), depthTest: false, depthWrite: false, blending: THREE.NoBlending });
    this.bakeUnder = new THREE.ShaderMaterial({
      vertexShader: quadVert,
      fragmentShader: bakeFrag,
      uniforms: bakeU(),
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneMinusDstAlphaFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.OneMinusDstAlphaFactor,
      blendDstAlpha: THREE.OneFactor,
    });
    this.bakeMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.bakeOver);
    this.bakeMesh.frustumCulled = false;
    this.bakeScene.add(this.bakeMesh);

    // Coarse grid.
    this.cw = Math.ceil(this.W / COARSE);
    this.ch = Math.ceil(this.H / COARSE);
    this.coarseLabel = new Uint8Array(this.cw * this.ch);
    this.coarseId = new Uint16Array(this.cw * this.ch);
    this.groupCells = new Array(art.groups.length).fill(0);
    for (let y = 0; y < this.ch; y++) for (let x = 0; x < this.cw; x++) {
      const sx = Math.min(this.W - 1, x * COARSE + (COARSE >> 1)), sy = Math.min(this.H - 1, y * COARSE + (COARSE >> 1));
      const g = this.labels[sy * this.W + sx];
      this.coarseLabel[y * this.cw + x] = g;
      this.groupCells[g]++;
    }
    this.counts = art.groups.map(() => new Map());
    this.settled = art.groups.map(() => null);
  }

  get groupCount(): number {
    return this.art.groups.length;
  }

  private clearTarget(): void {
    const prev = this.renderer.getRenderTarget();
    const cc = new THREE.Color();
    this.renderer.getClearColor(cc);
    const ca = this.renderer.getClearAlpha();
    this.renderer.setRenderTarget(this.rt);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear(true, false, false);
    this.renderer.setRenderTarget(prev);
    this.renderer.setClearColor(cc, ca);
  }

  /** Group under an image uv (u right, v down), or -1 outside. */
  groupAt(u: number, v: number): number {
    if (u < 0 || v < 0 || u >= 1 || v >= 1) return -1;
    return this.labels[Math.floor(v * this.H) * this.W + Math.floor(u * this.W)];
  }

  setHover(g: number | null): void {
    this.material.uniforms.uHover.value = g ?? -1;
    this.material.uniforms.uHoverOn.value = g === null ? 0 : 1;
  }

  setOriginal(v: number): void {
    this.material.uniforms.uOriginal.value = v;
  }

  private colorId(rgb: RGB): number {
    const hex = rgbToHex(rgb);
    let i = this.colors.findIndex((c) => rgbToHex(c) === hex);
    if (i < 0) {
      this.colors.push([rgb[0], rgb[1], rgb[2]]);
      i = this.colors.length - 1;
    }
    return i + 1;
  }

  colorOf(id: number): RGB {
    return this.colors[id - 1];
  }

  // ------------------------------------------------------------ strokes
  /**
   * Start a brush stroke at image uv (u, v) with colour `rgb`. `guided`: the
   * stroke stays inside the region it starts in. Returns that region (or -1).
   */
  beginStroke(u: number, v: number, rgb: RGB, guided: boolean, radius: number): number {
    this.flushStamps();
    this.stampColor = rgb;
    this.stampId = this.colorId(rgb);
    this.strokeGroup = guided ? this.groupAt(u, v) : -1;
    this.seed = Math.random() * 100;
    this.pendingColor = rgb;
    this.pendingGroup = this.strokeGroup;
    this.last = { u, v };
    this.stamp(u, v, 1, 0, radius, 0.55);
    return this.groupAt(u, v);
  }

  /** Continue the stroke; stamps are spaced along the path. `load` 0..1 thins a dry brush. */
  strokeTo(u: number, v: number, radius: number, load = 1): void {
    if (!this.last) return;
    const du = u - this.last.u, dv = (v - this.last.v) * (this.H / this.W);
    const len = Math.hypot(du, dv);
    const step = radius * 0.28;
    if (len < step) return;
    const n = Math.min(64, Math.floor(len / step));
    for (let k = 1; k <= n; k++) {
      const f = (k * step) / len;
      this.stamp(this.last.u + (u - this.last.u) * f, this.last.v + (v - this.last.v) * f, du, dv, radius, 0.32 * (0.5 + 0.5 * load));
    }
    const f = (n * step) / len;
    this.last = { u: this.last.u + (u - this.last.u) * f, v: this.last.v + (v - this.last.v) * f };
  }

  endStroke(): void {
    this.flushStamps();
    this.last = null;
    this.strokeGroup = -1;
  }

  private stamp(u: number, v: number, dx: number, dy: number, r: number, a: number): void {
    if (this.pending.length >= 250) this.flushStamps();
    this.pending.push({ u, v, dx, dy, r, a });
    // Coverage: the stamp's solid core marks coarse cells as painted with this colour.
    const rc = (r * 0.8 * this.W) / COARSE;
    const cx = (u * this.W) / COARSE, cy = (v * this.H) / COARSE;
    for (let y = Math.max(0, Math.floor(cy - rc)); y <= Math.min(this.ch - 1, Math.ceil(cy + rc)); y++)
      for (let x = Math.max(0, Math.floor(cx - rc)); x <= Math.min(this.cw - 1, Math.ceil(cx + rc)); x++) {
        if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 > rc * rc) continue;
        const i = y * this.cw + x;
        const g = this.coarseLabel[i];
        if (this.strokeGroup >= 0 && g !== this.strokeGroup) continue;
        this.setCell(i, g, this.stampId);
      }
  }

  private setCell(i: number, g: number, id: number): void {
    const old = this.coarseId[i];
    if (old === id) return;
    const m = this.counts[g];
    if (old) m.set(old, (m.get(old) ?? 1) - 1);
    m.set(id, (m.get(id) ?? 0) + 1);
    this.coarseId[i] = id;
    this.dirtyGroups.add(g);
  }

  /** Draw queued stamps into the strokes target. */
  flushStamps(): void {
    const n = this.pending.length;
    if (!n) return;
    const c = this.stampGeo.getAttribute('iCenter') as THREE.InstancedBufferAttribute;
    const d = this.stampGeo.getAttribute('iDir') as THREE.InstancedBufferAttribute;
    const r = this.stampGeo.getAttribute('iRadius') as THREE.InstancedBufferAttribute;
    const a = this.stampGeo.getAttribute('iAlpha') as THREE.InstancedBufferAttribute;
    this.pending.forEach((s, i) => {
      // Render targets have v up: the target stores image rows bottom-first, which the
      // canvas shader samples with the same image uv, so both agree.
      c.setXY(i, s.u, s.v);
      d.setXY(i, s.dx || 1, s.dy);
      r.setX(i, s.r);
      a.setX(i, s.a);
    });
    c.needsUpdate = d.needsUpdate = r.needsUpdate = a.needsUpdate = true;
    this.stampGeo.instanceCount = n;
    this.stampMat.uniforms.uColor.value.set(this.pendingColor[0], this.pendingColor[1], this.pendingColor[2]);
    this.stampMat.uniforms.uGroup.value = this.pendingGroup;
    this.stampMat.uniforms.uSeed.value = this.seed;
    this.renderInto(this.stampScene);
    this.pending.length = 0;
    this.pendingColor = this.stampColor;
    this.pendingGroup = this.strokeGroup;
  }

  private renderInto(scene: THREE.Scene, target = this.rt): void {
    const prev = this.renderer.getRenderTarget();
    const ac = this.renderer.autoClear;
    this.renderer.autoClear = false;
    this.renderer.setRenderTarget(target);
    this.renderer.render(scene, this.cam);
    this.renderer.setRenderTarget(prev);
    this.renderer.autoClear = ac;
  }

  private copy(from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget): void {
    this.copyMat.uniforms.uSrc.value = from.texture;
    this.bakeMesh.material = this.copyMat;
    this.renderInto(this.bakeScene, to);
    this.copyMat.uniforms.uSrc.value = null;
  }

  // ------------------------------------------------------------ undo
  /** Remember the canvas as it is now; call before a stroke or a fill. */
  mark(): void {
    this.flushStamps();
    for (const f of [...this.fills]) this.finishFill(f);
    const s = this.spare.pop() ?? (this.steps.length >= this.maxSteps ? this.steps.shift()! : {
      rt: new THREE.WebGLRenderTarget(this.W, this.H, { depthBuffer: false, stencilBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false }),
      cells: new Uint16Array(this.coarseId.length),
      settled: [],
    });
    this.copy(this.rt, s.rt);
    s.cells.set(this.coarseId);
    s.settled = this.settled.slice();
    this.steps.push(s);
  }

  get canUndo(): boolean {
    return this.steps.length > 0;
  }

  /** Back to the last remembered canvas. */
  undo(): boolean {
    const s = this.steps.pop();
    if (!s) return false;
    this.pending.length = 0;
    this.last = null;
    this.strokeGroup = -1;
    this.fills = [];
    (this.material.uniforms.uFillProg.value as Float32Array).fill(0);
    this.copy(s.rt, this.rt);
    this.coarseId.set(s.cells);
    s.settled.forEach((v, i) => (this.settled[i] = v));
    this.recount();
    this.spare.push(s);
    return true;
  }

  private recount(): void {
    for (const m of this.counts) m.clear();
    for (let i = 0; i < this.coarseId.length; i++) {
      const id = this.coarseId[i];
      if (!id) continue;
      const m = this.counts[this.coarseLabel[i]];
      m.set(id, (m.get(id) ?? 0) + 1);
    }
    this.dirtyGroups.clear();
  }

  /** After a lost GPU context: lay every finished region again (loose strokes are gone). */
  rebuild(): void {
    for (const s of this.steps.splice(0)) s.rt.dispose();
    for (const s of this.spare.splice(0)) s.rt.dispose();
    this.pending.length = 0;
    this.fills = [];
    this.last = null;
    (this.material.uniforms.uFillProg.value as Float32Array).fill(0);
    this.clearTarget();
    this.settled.forEach((id, g) => {
      if (id === null) return;
      const c = this.colorOf(id);
      const mat = this.bakeOver;
      mat.uniforms.uGroup.value = g;
      mat.uniforms.uColor.value.set(c[0], c[1], c[2]);
      this.bakeMesh.material = mat;
      this.renderInto(this.bakeScene);
    });
    for (let i = 0; i < this.coarseId.length; i++) this.coarseId[i] = this.settled[this.coarseLabel[i]] ?? 0;
    this.recount();
  }

  // ------------------------------------------------------------ fills
  /** Assisted fill: the whole region takes colour `rgb`, spreading from (u, v). */
  fill(g: number, rgb: RGB, u: number, v: number, dur = 0.7): void {
    if (g < 0 || g >= this.groupCount) return;
    this.flushStamps();
    this.startFill(g, this.colorId(rgb), u, v, false, dur);
  }

  private startFill(g: number, id: number, u: number, v: number, under: boolean, dur: number): void {
    // A newer fill of the same region replaces an unfinished one.
    const prev = this.fills.find((f) => f.g === g);
    if (prev) this.finishFill(prev);
    const U = this.material.uniforms;
    const rgb = this.colorOf(id);
    (U.uFillCol.value as THREE.Vector3[])[g].set(rgb[0], rgb[1], rgb[2]);
    (U.uFillSeed.value as THREE.Vector2[])[g].set(u, v);
    (U.uFillUnder.value as Float32Array)[g] = under ? 1 : 0;
    (U.uFillProg.value as Float32Array)[g] = 0.001;
    this.fills.push({ g, t: 0, dur, under, id });
    // The region now belongs to this colour (bookkeeping is immediate, the look follows).
    for (let i = 0; i < this.coarseLabel.length; i++) if (this.coarseLabel[i] === g && (!under || !this.coarseId[i])) this.setCell(i, g, id);
    this.settled[g] = id;
    this.dirtyGroups.delete(g);
    this.onSettled(g);
  }

  private finishFill(f: Fill): void {
    const rgb = this.colorOf(f.id);
    const mat = f.under ? this.bakeUnder : this.bakeOver;
    mat.uniforms.uGroup.value = f.g;
    mat.uniforms.uColor.value.set(rgb[0], rgb[1], rgb[2]);
    this.bakeMesh.material = mat;
    this.renderInto(this.bakeScene);
    (this.material.uniforms.uFillProg.value as Float32Array)[f.g] = 0;
    this.fills = this.fills.filter((x) => x !== f);
  }

  /** Paint a region instantly (restoring saved work). */
  paintNow(g: number, rgb: RGB): void {
    const id = this.colorId(rgb);
    const cb = this.onSettled;
    this.onSettled = () => undefined;
    this.startFill(g, id, 0.5, 0.5, false, 0);
    this.finishFill(this.fills[this.fills.length - 1]);
    this.onSettled = cb;
  }

  /** Share of region g painted, and by which colour most. */
  coverage(g: number): { painted: number; best: number; bestShare: number } {
    const total = Math.max(1, this.groupCells[g]);
    let painted = 0, best = 0, bestN = 0;
    for (const [id, n] of this.counts[g]) {
      if (n <= 0) continue;
      painted += n;
      if (n > bestN) { bestN = n; best = id; }
    }
    return { painted: painted / total, best, bestShare: bestN / total };
  }

  /** Advance fills; finish regions that are (almost) fully painted. Returns true while animating. */
  update(dt: number): boolean {
    this.time += dt;
    this.material.uniforms.uTime.value = this.time;
    for (const f of [...this.fills]) {
      f.t += dt;
      const p = f.dur <= 0 ? 1 : Math.min(1, f.t / f.dur);
      (this.material.uniforms.uFillProg.value as Float32Array)[f.g] = Math.max(0.001, p);
      if (p >= 1) this.finishFill(f);
    }
    if (!this.last) {
      for (const g of this.dirtyGroups) {
        const c = this.coverage(g);
        const cur = this.settled[g];
        if (cur === null && c.painted >= AUTO_FINISH) this.autoFinish(g, c.best, true);
        else if (cur !== null && c.best !== cur && c.bestShare >= TAKE_OVER) this.autoFinish(g, c.best, false);
      }
      this.dirtyGroups.clear();
    }
    return this.fills.length > 0;
  }

  private autoFinish(g: number, id: number, under: boolean): void {
    // Spread from the region's least painted side is overkill: start from its seed.
    const s = this.interiorPoint(g);
    this.startFill(g, id, s.u, s.v, under, 0.5);
  }

  private interior: ({ u: number; v: number } | undefined)[] = [];
  /** A point well inside region g (image uv): the coarse cell deepest inside it. */
  interiorPoint(g: number): { u: number; v: number } {
    const hit = this.interior[g];
    if (hit) return hit;
    let best = -1, bx = 0, by = 0;
    const cw = this.cw, ch = this.ch, L = this.coarseLabel;
    for (let y = 0; y < ch; y += 2) for (let x = 0; x < cw; x += 2) {
      if (L[y * cw + x] !== g) continue;
      // Distance to the nearest other label along 8 rays (cheap depth estimate).
      let depth = Infinity;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        let k = 1;
        while (k < 60) {
          const xx = x + dx * k, yy = y + dy * k;
          if (xx < 0 || yy < 0 || xx >= cw || yy >= ch || L[yy * cw + xx] !== g) break;
          k++;
        }
        depth = Math.min(depth, k);
      }
      if (depth > best) { best = depth; bx = x; by = y; }
    }
    const p = best < 0 ? { u: this.art.groups[g].seed[0], v: this.art.groups[g].seed[1] } : { u: (bx + 0.5) / cw, v: (by + 0.5) / ch };
    this.interior[g] = p;
    return p;
  }

  get animating(): boolean {
    return this.fills.length > 0;
  }

  /** Area-weighted share of the canvas whose region has its colour. */
  completion(): number {
    return this.areaShare((i) => (this.settled[i] !== null ? 1 : 0));
  }

  /** What the player sees painted, strokes in unfinished regions included (0–1). */
  progress(): number {
    return this.areaShare((i) => (this.settled[i] !== null ? 1 : Math.min(1, this.coverage(i).painted)));
  }

  private areaShare(of: (group: number) => number): number {
    let a = 0, t = 0;
    this.art.groups.forEach((g, i) => {
      t += g.area;
      a += g.area * of(i);
    });
    return t > 0 ? a / t : 0;
  }

  get complete(): boolean {
    return this.settled.every((s) => s !== null);
  }

  /** Region colours as saved tints (hex per group index). */
  tints(): Record<string, string> {
    const out: Record<string, string> = {};
    this.settled.forEach((id, g) => {
      if (id !== null) out[String(g)] = rgbToHex(this.colorOf(id));
    });
    return out;
  }

  /** Render exactly what the canvas shows, at full resolution, into a 2D canvas. */
  snapshot(maxW = this.W): HTMLCanvasElement {
    this.flushStamps();
    const w = Math.min(maxW, this.W), h = Math.round((w * this.H) / this.W);
    const rt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false });
    const scene = new THREE.Scene();
    // Same shader and uniforms, drawn as a full-target quad (no hover outline).
    const mat = new THREE.ShaderMaterial({ vertexShader: quadVert, fragmentShader: canvasFrag, uniforms: this.material.uniforms, depthTest: false, depthWrite: false });
    const hover = this.material.uniforms.uHoverOn.value;
    this.material.uniforms.uHoverOn.value = 0;
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    quad.frustumCulled = false;
    scene.add(quad);
    const prev = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(rt);
    this.renderer.render(scene, this.cam);
    const px = new Uint8Array(w * h * 4);
    this.renderer.readRenderTargetPixels(rt, 0, 0, w, h, px);
    this.renderer.setRenderTarget(prev);
    this.material.uniforms.uHoverOn.value = hover;
    rt.dispose();
    mat.dispose();
    quad.geometry.dispose();
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    const id = ctx.createImageData(w, h);
    // Read-back rows are bottom-first; the quad's uv already flips to image rows, so
    // the first row read is the bottom of the picture.
    for (let y = 0; y < h; y++) id.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    ctx.putImageData(id, 0, 0);
    return c;
  }

  dispose(): void {
    this.rt.dispose();
    for (const s of [...this.steps, ...this.spare]) s.rt.dispose();
    this.copyMat.dispose();
    this.imageTex.dispose();
    this.labelTex.dispose();
    this.material.dispose();
    this.stampMat.dispose();
    this.stampGeo.dispose();
    this.bakeOver.dispose();
    this.bakeUnder.dispose();
  }
}
