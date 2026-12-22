import * as THREE from 'three';
import type { ArtworkAssets } from './ArtworkAssets';
import type { ArtworkDef } from './ArtworkTypes';
import { hexToRgb, srgbToLinear, type RGB } from '../colors/ColorMath';

export const MAX_GROUPS = 24;

const vert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

/**
 * The painting shader. The original image is always the source of truth: an
 * unrestored group shows its own luminance (warm-grey "aged" tone), a restored
 * group shows the original pixels untouched. Restoration animates a per-group
 * front that spreads from a seed point with organic noise: first the canvas
 * absorbs a wash of the mixed pigment (texture kept through luminance), then the
 * original brushwork and colour come through behind it.
 */
const frag = /* glsl */ `
precision highp float;
uniform sampler2D uImage;
uniform sampler2D uLabels;
uniform vec2 uTexel;
uniform float uAspect;
uniform float uZoom;
uniform vec2 uCenter;
uniform float uTime;
uniform float uProg[${MAX_GROUPS}];
uniform vec2 uSeed[${MAX_GROUPS}];
uniform float uLum[${MAX_GROUPS}];
uniform vec3 uTarget[${MAX_GROUPS}];
uniform vec4 uTint[${MAX_GROUPS}];
uniform int uSel;
uniform float uSelOn;
uniform int uPrevGroup;
uniform vec3 uPrevColor;
uniform float uPrevOn;
uniform float uOriginal;
uniform float uSplit;
uniform float uPulse;
varying vec2 vUv;

vec3 toLin(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 toSrgb(vec3 c) { c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) { return 0.55 * noise(p) + 0.3 * noise(p * 2.13 + 7.1) + 0.15 * noise(p * 4.7 + 3.3); }
int groupAt(vec2 uv) { return int(floor(texture2D(uLabels, uv).r * 255.0 + 0.5)); }

void main() {
  vec2 uv = uCenter + (vUv - 0.5) / uZoom;
  vec2 tuv = vec2(uv.x, 1.0 - uv.y);
  vec3 orig = texture2D(uImage, tuv).rgb;
  vec3 lin = toLin(orig);
  float L = dot(lin, vec3(0.2126, 0.7152, 0.0722));
  int g = groupAt(tuv);
  // Aged, faded grey: soft contrast and a faint warm patina.
  float Lg = mix(L, 0.2, 0.06);
  vec3 grey = toSrgb(vec3(Lg) * vec3(1.03, 1.0, 0.93));
  float p = uProg[g];
  float gl = max(uLum[g], 0.004);
  // Painted shading of a flat colour: keeps the painting's own light, shade and
  // brush texture. The ratio is compressed so highlights do not blow out.
  float shade = clamp(L / gl, 0.0, 3.0);
  shade = shade < 1.0 ? shade : 1.0 + (shade - 1.0) * 0.55;
  // Soft borders: groups blend over ~1.5 texels instead of a hard label edge.
  vec2 o = uTexel * 1.25;
  float soft = (2.0 * step(1.0, p)
    + step(1.0, uProg[groupAt(tuv + vec2(o.x, 0.0))]) + step(1.0, uProg[groupAt(tuv - vec2(o.x, 0.0))])
    + step(1.0, uProg[groupAt(tuv + vec2(0.0, o.y))]) + step(1.0, uProg[groupAt(tuv - vec2(0.0, o.y))])) / 6.0;
  vec3 col = mix(grey, orig, soft);
  if (uTint[g].a > 0.5) {
    // Creative Studio: the chosen colour, modulated by the painting's own light and shade.
    col = toSrgb(uTint[g].rgb * shade);
  } else if (p > 0.0 && p < 1.0) {
    vec2 q = vec2(uv.x * uAspect, uv.y);
    float d = distance(q, vec2(uSeed[g].x * uAspect, uSeed[g].y)) / max(1.0, uAspect);
    // Brush direction from the blurred luminance gradient: the pigment runs
    // along the strokes (stretched noise) instead of in round blobs.
    vec2 e = uTexel * 6.0;
    float lx = dot(texture2D(uImage, tuv + vec2(e.x, 0.0), 3.0).rgb - texture2D(uImage, tuv - vec2(e.x, 0.0), 3.0).rgb, vec3(0.3, 0.59, 0.11));
    float ly = dot(texture2D(uImage, tuv + vec2(0.0, e.y), 3.0).rgb - texture2D(uImage, tuv - vec2(0.0, e.y), 3.0).rgb, vec3(0.3, 0.59, 0.11));
    vec2 gdir = vec2(lx, ly);
    float gm = length(gdir);
    vec2 along = gm > 0.002 ? vec2(-gdir.y, gdir.x) / gm : vec2(1.0, 0.0);
    vec2 sq = vec2(dot(q, along) * 6.0, dot(q, vec2(-along.y, along.x)) * 28.0);
    float organic = fbm(q * 6.0 + uSeed[g] * 13.0) * 0.6 + noise(sq) * 0.4 * smoothstep(0.0, 0.03, gm);
    float front = clamp(d * 0.72, 0.0, 1.0) * 0.72 + organic * 0.3;
    float t = p * 1.4;
    float wash = smoothstep(0.0, 0.08, t - front);
    float reveal = smoothstep(0.0, 0.14, t - front - 0.14);
    vec3 tinted = toSrgb(uTarget[g] * shade);
    col = mix(grey, tinted, wash);
    col = mix(col, orig, reveal);
    // Wet front: the canvas darkens slightly as it absorbs, with a faint sheen behind.
    float edge = wash * (1.0 - wash) * 4.0;
    float sheen = (wash - reveal) * 0.5;
    col *= 1.0 - 0.12 * edge;
    col += vec3(0.035) * sheen * noise(q * 90.0);
  }
  if (uPrevOn > 0.5 && g == uPrevGroup && p <= 0.0 && uTint[g].a < 0.5) {
    // Live preview: the mix laid on the painting's shading, slightly muted and
    // with a fine diagonal sheen so it never reads as a confirmed restoration.
    vec3 pv = toSrgb(uPrevColor * shade);
    float luma = dot(pv, vec3(0.3, 0.59, 0.11));
    pv = mix(pv, vec3(luma), 0.12) * 0.97;
    float hatch = step(0.5, fract((gl_FragCoord.x + gl_FragCoord.y) / 9.0));
    col = mix(pv, grey, 0.08 + 0.06 * hatch);
  }
  if (uSelOn > 0.5) {
    if (g == uSel) {
      // Selected group: gentle breathing lift and a fine outline so small areas are easy to find.
      col = mix(col, vec3(1.0, 0.98, 0.93), 0.07 * uPulse * (p >= 1.0 ? 0.4 : 1.0));
      float diff = 0.0;
      diff += float(groupAt(tuv + vec2(uTexel.x * 1.5, 0.0)) != g);
      diff += float(groupAt(tuv - vec2(uTexel.x * 1.5, 0.0)) != g);
      diff += float(groupAt(tuv + vec2(0.0, uTexel.y * 1.5)) != g);
      diff += float(groupAt(tuv - vec2(0.0, uTexel.y * 1.5)) != g);
      col = mix(col, vec3(0.96, 0.9, 0.72), min(1.0, diff) * (0.45 + 0.35 * uPulse));
    } else if (p <= 0.0 && uTint[g].a < 0.5) {
      // Only untouched areas dim: a colour still soaking in never flickers.
      col *= 0.9;
    }
  }
  col = mix(col, orig, uOriginal);
  if (uSplit > -0.5) {
    col = uv.x > uSplit ? grey : orig;
    col = mix(col, vec3(0.98, 0.96, 0.9), smoothstep(0.004, 0.0, abs(uv.x - uSplit)) * 0.9);
  }
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) col = vec3(0.12, 0.1, 0.09);
  gl_FragColor = vec4(col, 1.0);
}
`;

interface Anim {
  group: number;
  from: number;
  to: number;
  t: number;
  dur: number;
  resolve: () => void;
}

/**
 * Draws one artwork in its own small WebGL canvas (the lab keeps the main 3D
 * renderer). Renders on demand: only while something animates.
 */
export class ArtworkRenderer {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private mat: THREE.ShaderMaterial;
  private imageTex: THREE.Texture | null = null;
  private labelTex: THREE.DataTexture | null = null;
  art: ArtworkDef | null = null;
  assets: ArtworkAssets | null = null;
  private prog = new Float32Array(MAX_GROUPS);
  private anims: Anim[] = [];
  private idleTimer = 0;
  contextLost = false;
  private raf = 0;
  private last = 0;
  private dirty = true;
  reducedMotion = false;
  zoom = 1;
  center = new THREE.Vector2(0.5, 0.5);
  private splitAnim: { t: number; dur: number; resolve: () => void } | null = null;
  maxPixelRatio = 2;
  paused = false;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'art-canvas';
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, alpha: false, powerPreference: 'low-power', preserveDrawingBuffer: false });
    this.renderer.setClearColor(0x1e1a17, 1);
    const seeds = Array.from({ length: MAX_GROUPS }, () => new THREE.Vector2(0.5, 0.5));
    const v3 = () => Array.from({ length: MAX_GROUPS }, () => new THREE.Vector3());
    const v4 = () => Array.from({ length: MAX_GROUPS }, () => new THREE.Vector4());
    this.mat = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uImage: { value: null },
        uLabels: { value: null },
        uTexel: { value: new THREE.Vector2(1 / 1000, 1 / 1000) },
        uAspect: { value: 1 },
        uZoom: { value: 1 },
        uCenter: { value: this.center },
        uTime: { value: 0 },
        uProg: { value: this.prog },
        uSeed: { value: seeds },
        uLum: { value: new Float32Array(MAX_GROUPS).fill(0.2) },
        uTarget: { value: v3() },
        uTint: { value: v4() },
        uSel: { value: -1 },
        uSelOn: { value: 0 },
        uPrevGroup: { value: -1 },
        uPrevColor: { value: new THREE.Vector3() },
        uPrevOn: { value: 0 },
        uOriginal: { value: 0 },
        uSplit: { value: -1 },
        uPulse: { value: 0 },
      },
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    quad.frustumCulled = false;
    this.scene.add(quad);
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      cancelAnimationFrame(this.raf);
      clearTimeout(this.idleTimer);
      this.raf = 0;
      this.contextLost = true;
      // Nothing can be drawn: finish animations so no caller waits forever.
      this.completeAll();
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      if (this.imageTex) this.imageTex.needsUpdate = true;
      if (this.labelTex) this.labelTex.needsUpdate = true;
      this.invalidate();
    });
  }

  private get u() {
    return this.mat.uniforms;
  }

  /** Show an artwork. `progress[g]` is 1 for restored groups, 0 otherwise. */
  setArtwork(a: ArtworkDef, assets: ArtworkAssets, restored: (g: number) => boolean): void {
    if (this.assets !== assets) {
      this.imageTex?.dispose();
      this.labelTex?.dispose();
      const img = new THREE.Texture(assets.image);
      img.flipY = false;
      img.colorSpace = THREE.NoColorSpace;
      img.minFilter = THREE.LinearMipmapLinearFilter;
      img.magFilter = THREE.LinearFilter;
      img.generateMipmaps = true;
      img.anisotropy = 4;
      img.needsUpdate = true;
      const lab = new THREE.DataTexture(assets.labels, assets.width, assets.height, THREE.RedFormat, THREE.UnsignedByteType);
      lab.unpackAlignment = 1;
      lab.flipY = false;
      lab.minFilter = THREE.NearestFilter;
      lab.magFilter = THREE.NearestFilter;
      lab.generateMipmaps = false;
      lab.needsUpdate = true;
      this.imageTex = img;
      this.labelTex = lab;
      this.u.uImage.value = img;
      this.u.uLabels.value = lab;
      this.u.uTexel.value.set(1 / assets.width, 1 / assets.height);
      this.u.uAspect.value = assets.width / assets.height;
    }
    this.art = a;
    this.assets = assets;
    this.completeAll();
    this.prog.fill(0);
    const lum = this.u.uLum.value as Float32Array;
    a.groups.forEach((g, i) => {
      if (i >= MAX_GROUPS) return;
      this.prog[i] = restored(i) ? 1 : 0;
      (this.u.uSeed.value as THREE.Vector2[])[i].set(g.seed[0], g.seed[1]);
      lum[i] = g.lum;
      const c = hexToRgb(g.target);
      (this.u.uTarget.value as THREE.Vector3[])[i].set(srgbToLinear(c[0]), srgbToLinear(c[1]), srgbToLinear(c[2]));
      (this.u.uTint.value as THREE.Vector4[])[i].set(0, 0, 0, 0);
    });
    this.u.uSel.value = -1;
    this.u.uSelOn.value = 0;
    this.u.uPrevOn.value = 0;
    this.u.uOriginal.value = 0;
    this.u.uSplit.value = -1;
    this.resetView();
  }

  resize(cssW: number, cssH: number): void {
    const dpr = Math.min(this.maxPixelRatio, window.devicePixelRatio || 1);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(Math.max(1, Math.round(cssW)), Math.max(1, Math.round(cssH)), false);
    this.canvas.style.width = `${Math.round(cssW)}px`;
    this.canvas.style.height = `${Math.round(cssH)}px`;
    this.invalidate();
  }

  // ------------------------------------------------------------ state
  setSelected(g: number | null): void {
    this.u.uSel.value = g ?? -1;
    this.u.uSelOn.value = g === null ? 0 : 1;
    this.invalidate();
  }

  setPreview(g: number | null, rgb: RGB | null): void {
    const on = g !== null && rgb !== null;
    this.u.uPrevOn.value = on ? 1 : 0;
    if (on) {
      this.u.uPrevGroup.value = g;
      (this.u.uPrevColor.value as THREE.Vector3).set(srgbToLinear(rgb![0]), srgbToLinear(rgb![1]), srgbToLinear(rgb![2]));
    }
    this.invalidate();
  }

  /** Creative Studio: replace a group's colour (null = original). */
  setTint(g: number, rgb: RGB | null): void {
    const t = (this.u.uTint.value as THREE.Vector4[])[g];
    if (!t) return;
    if (rgb) t.set(srgbToLinear(rgb[0]), srgbToLinear(rgb[1]), srgbToLinear(rgb[2]), 1);
    else t.set(0, 0, 0, 0);
    this.invalidate();
  }

  setAllProgress(v: number): void {
    if (!this.art) return;
    for (let i = 0; i < this.art.groups.length && i < MAX_GROUPS; i++) this.prog[i] = v;
    this.invalidate();
  }

  setGroupProgress(g: number, v: number): void {
    this.prog[g] = v;
    this.invalidate();
  }

  /** Show the untouched original (Compare button). */
  setOriginal(on: boolean): void {
    this.u.uOriginal.value = on ? 1 : 0;
    this.invalidate();
  }

  /** Animate the pigment soaking into a group. */
  restore(g: number, seed?: [number, number]): Promise<void> {
    if (seed) (this.u.uSeed.value as THREE.Vector2[])[g].set(seed[0], seed[1]);
    const from = Math.min(this.prog[g], 0.999);
    const dur = this.reducedMotion ? 0.35 : 1.6;
    return new Promise((resolve) => {
      // A repeated restore of the same group continues from where it is; the
      // earlier caller is released now rather than left waiting.
      for (const a of this.anims) if (a.group === g) a.resolve();
      this.anims = this.anims.filter((a) => a.group !== g);
      if (this.contextLost) {
        this.prog[g] = 1;
        return resolve();
      }
      this.anims.push({ group: g, from: from >= 0.999 ? 0 : from, to: 1, t: 0, dur, resolve });
      this.invalidate();
    });
  }

  /** Jump every running animation to its end and release whoever awaits it. */
  completeAll(): void {
    const anims = this.anims;
    this.anims = [];
    for (const a of anims) {
      this.prog[a.group] = a.to;
      a.resolve();
    }
    if (this.splitAnim) {
      const s = this.splitAnim;
      this.splitAnim = null;
      this.u.uSplit.value = -1;
      s.resolve();
    }
    this.invalidate();
  }

  get animating(): boolean {
    return this.anims.length > 0 || !!this.splitAnim;
  }

  /** Before / After sweep used when a whole painting is complete. */
  /**
   * Verification aid (used by the browser tests): renders the painting as it
   * currently stands and again as the untouched original, and returns how far
   * apart they are per channel (0–255). A fully restored work must be 0.
   */
  diffFromOriginal(): { max: number; mean: number } {
    if (!this.art) return { max: -1, mean: -1 };
    const gl = this.renderer.getContext();
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    const a = new Uint8Array(w * h * 4), b = new Uint8Array(w * h * 4);
    const sel = this.u.uSelOn.value, prev = this.u.uPrevOn.value, orig = this.u.uOriginal.value;
    this.u.uSelOn.value = 0;
    this.u.uPrevOn.value = 0;
    this.u.uOriginal.value = 0;
    this.renderer.render(this.scene, this.camera);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, a);
    this.u.uOriginal.value = 1;
    this.renderer.render(this.scene, this.camera);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b);
    this.u.uSelOn.value = sel;
    this.u.uPrevOn.value = prev;
    this.u.uOriginal.value = orig;
    this.invalidate();
    let max = 0, sum = 0;
    for (let i = 0; i < a.length; i += 4) {
      for (let c = 0; c < 3; c++) {
        const d = Math.abs(a[i + c] - b[i + c]);
        sum += d;
        if (d > max) max = d;
      }
    }
    return { max, mean: sum / ((a.length / 4) * 3) };
  }

  /** Show the whole painting in its aged "before" state (start of the finale). */
  showBefore(): void {
    this.u.uSplit.value = -0.01;
    this.invalidate();
  }

  beforeAfter(): Promise<void> {
    return new Promise((resolve) => {
      if (this.splitAnim) this.splitAnim.resolve();
      if (this.contextLost) {
        this.u.uSplit.value = -1;
        return resolve();
      }
      this.splitAnim = { t: 0, dur: this.reducedMotion ? 0.6 : 2.8, resolve };
      this.invalidate();
    });
  }

  // ------------------------------------------------------------ view (zoom / pan)
  resetView(): void {
    this.zoom = 1;
    this.center.set(0.5, 0.5);
    this.applyView();
  }

  setZoom(z: number, anchorUv?: THREE.Vector2): void {
    const nz = Math.min(6, Math.max(1, z));
    if (anchorUv) {
      // Keep the point under the cursor fixed while zooming.
      const k = this.zoom / nz;
      this.center.set(anchorUv.x + (this.center.x - anchorUv.x) * k, anchorUv.y + (this.center.y - anchorUv.y) * k);
    }
    this.zoom = nz;
    this.applyView();
  }

  pan(dxCss: number, dyCss: number): void {
    const r = this.canvas.getBoundingClientRect();
    this.center.x -= dxCss / r.width / this.zoom;
    this.center.y += dyCss / r.height / this.zoom;
    this.applyView();
  }

  private applyView(): void {
    const half = 0.5 / this.zoom;
    this.center.x = Math.min(1 - half, Math.max(half, this.center.x));
    this.center.y = Math.min(1 - half, Math.max(half, this.center.y));
    this.u.uZoom.value = this.zoom;
    this.invalidate();
  }

  /** Painting uv (0..1, y up) under a client point, or null outside the canvas. */
  uvAt(clientX: number, clientY: number, out = new THREE.Vector2()): THREE.Vector2 | null {
    const r = this.canvas.getBoundingClientRect();
    const x = (clientX - r.left) / r.width, y = 1 - (clientY - r.top) / r.height;
    if (x < 0 || y < 0 || x > 1 || y > 1) return null;
    return out.set(this.center.x + (x - 0.5) / this.zoom, this.center.y + (y - 0.5) / this.zoom);
  }

  /** Colour group under a client point. */
  pick(clientX: number, clientY: number): number | null {
    const uv = this.uvAt(clientX, clientY);
    if (!uv || !this.assets) return null;
    const px = Math.min(this.assets.width - 1, Math.max(0, Math.floor(uv.x * this.assets.width)));
    const py = Math.min(this.assets.height - 1, Math.max(0, Math.floor((1 - uv.y) * this.assets.height)));
    return this.assets.labels[py * this.assets.width + px];
  }

  // ------------------------------------------------------------ loop
  invalidate(): void {
    this.dirty = true;
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = 0;
    }
    if (!this.raf && !this.contextLost) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.frame);
    }
  }

  private get pulsing(): boolean {
    return this.u.uSelOn.value > 0.5 && !this.reducedMotion;
  }

  private frame = (now: number): void => {
    this.raf = 0;
    if (this.paused || document.hidden) {
      // Resume on the next invalidate (visibility change re-invalidates).
      return;
    }
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    for (const a of this.anims) {
      a.t += dt;
      const k = Math.min(1, a.t / a.dur);
      this.prog[a.group] = a.from + (a.to - a.from) * (1 - Math.pow(1 - k, 2.2));
    }
    const done = this.anims.filter((a) => a.t >= a.dur);
    this.anims = this.anims.filter((a) => a.t < a.dur);
    for (const a of done) {
      this.prog[a.group] = a.to;
      a.resolve();
    }
    if (this.splitAnim) {
      const s = this.splitAnim;
      s.t += dt;
      const k = Math.min(1, s.t / s.dur);
      // Sweep left → right: the aged "before" gives way to the restored "after".
      this.u.uSplit.value = k >= 1 ? -1 : -0.01 + 1.02 * (0.5 - 0.5 * Math.cos(Math.PI * k));
      if (k >= 1) {
        this.splitAnim = null;
        s.resolve();
      }
    }
    this.u.uTime.value = now / 1000;
    this.u.uPulse.value = this.reducedMotion ? 0.6 : 0.5 + 0.5 * Math.sin(now / 1000 * 2.4);
    if (this.dirty || this.anims.length || this.splitAnim || this.pulsing) {
      if (this.art) this.renderer.render(this.scene, this.camera);
      this.dirty = false;
    }
    if (this.anims.length || this.splitAnim) this.raf = requestAnimationFrame(this.frame);
    else if (this.pulsing) {
      // The selection pulse is slow: ~15 redraws a second are plenty, and the
      // GPU stays idle in between instead of redrawing at display rate.
      this.idleTimer = setTimeout(() => {
        this.idleTimer = 0;
        if (!this.raf) this.raf = requestAnimationFrame(this.frame);
      }, 66) as unknown as number;
    }
  };

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.imageTex?.dispose();
    this.labelTex?.dispose();
    this.renderer.dispose();
  }
}

/** Full-resolution PNG of the painting with Creative Studio tints applied (CPU, exact). */
export async function exportPng(a: ArtworkDef, assets: ArtworkAssets, tints: Record<string, string>): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = assets.width;
  c.height = assets.height;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(assets.image, 0, 0);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const px = img.data;
  const lin = new Float32Array(256);
  for (let i = 0; i < 256; i++) lin[i] = srgbToLinear(i / 255);
  const enc = (v: number) => {
    const x = Math.min(1, Math.max(0, v));
    return Math.round((x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055) * 255);
  };
  const tint: (number[] | null)[] = a.groups.map((_g, i) => {
    const hex = tints[i];
    if (!hex) return null;
    const c3 = hexToRgb(hex);
    return [srgbToLinear(c3[0]), srgbToLinear(c3[1]), srgbToLinear(c3[2])];
  });
  for (let i = 0, j = 0; i < assets.labels.length; i++, j += 4) {
    const t = tint[assets.labels[i]];
    if (!t) continue;
    const L = 0.2126 * lin[px[j]] + 0.7152 * lin[px[j + 1]] + 0.0722 * lin[px[j + 2]];
    const k = Math.min(3, L / Math.max(0.004, a.groups[assets.labels[i]].lum));
    px[j] = enc(t[0] * k);
    px[j + 1] = enc(t[1] * k);
    px[j + 2] = enc(t[2] * k);
  }
  ctx.putImageData(img, 0, 0);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('PNG export failed'))), 'image/png'));
}
