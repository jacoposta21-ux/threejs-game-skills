import * as THREE from 'three';
import type { ArtworkAssets } from '../art/ArtworkAssets';
import type { ArtworkDef } from '../art/ArtworkTypes';
import { packTints, tintAt, type Zone } from '../art/Zones';
import { hexToRgb, srgbToLinear } from '../colors/ColorMath';

/**
 * The paint on the canvas.
 *
 * The canvas is a set of zones (art/Zones.ts), and its state is simply the colour
 * of each one: that is what is drawn, saved, undone and exported, so the four can
 * never disagree. A touched zone fills from the point of contact outwards; the
 * shader lays the colour over the original with "detail transfer" (the paint
 * carries the original's own light, shade and brushwork, and a zone painted in
 * its original colour gives back the original pixels exactly).
 *
 * All of it lives in a small data texture, one column per zone: no copy of the
 * painting is ever needed on the GPU, undo steps cost a few bytes, and a lost
 * GPU context loses nothing.
 */
const COLS = 256;
const ROWS = 4;
const COARSE = 4;
/** Seconds the fresh paint keeps shining after a fill. */
const DRY = 0.9;

const canvasVert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const quadVert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const canvasFrag = /* glsl */ `
precision highp float;
precision highp int;
uniform sampler2D uImage;
uniform sampler2D uZones;
uniform highp sampler2D uState;
uniform vec2 uSize;
uniform float uAspect;
uniform float uTime;
uniform int uHover;
uniform float uLeft;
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
int zoneAt(ivec2 p) { return int(texelFetch(uZones, clamp(p, ivec2(0), ivec2(uSize) - 1), 0).r * 255.0 + 0.5); }

vec3 grey, lin;
float L;
vec2 Q;
float rim = 0.0, wet = 0.0;

/** This pixel as zone z would show it. */
vec3 toned(int z) {
  vec4 cur = texelFetch(uState, ivec2(z, 0), 0), was = texelFetch(uState, ivec2(z, 1), 0);
  vec4 f = texelFetch(uState, ivec2(z, 2), 0), med = texelFetch(uState, ivec2(z, 3), 0);
  vec4 c = cur;
  float p = min(f.w, 1.0);
  if (p < 1.0) {
    // The paint runs outwards from the brush with a bristly, uneven front.
    vec2 d = Q - vec2(f.x * uAspect, f.y);
    float a = atan(d.y, d.x), r = length(d);
    float uneven = noise(vec2(a * 9.0, r * 5.0 + 3.0)) * 0.5 + noise(Q * 34.0) * 0.5;
    float m = smoothstep(0.0, 0.1, p * 1.36 - (r / max(f.z, 0.001) * 0.95 + uneven * 0.3));
    c = mix(was, cur, m);
    rim = max(rim, m * (1.0 - m) * 4.0 * cur.a);
  }
  wet = max(wet, (p < 1.0 ? 1.0 : max(0.0, 2.0 - f.w)) * cur.a);
  if (c.a <= 0.0) return grey;
  float shade = clamp(L / max(med.w, 0.004), 0.0, 3.0);
  shade = shade < 1.0 ? shade : 1.0 + (shade - 1.0) * 0.55;
  // Painting bare canvas, or going back to it, must not mix the colour with black.
  vec3 rgb = was.a < 0.5 ? cur.rgb : cur.a < 0.5 ? was.rgb : c.rgb;
  // Stray hues of the original stay in full near its own colour and step back as the player's colour moves away.
  vec3 away = rgb - toSrgb(med.rgb);
  float keep = mix(0.3, 1.0, exp(-18.0 * dot(away, away)));
  vec3 painted = toSrgb(max(toLin(rgb) * shade + (lin - med.rgb * shade) * keep, vec3(0.0)));
  return mix(grey, painted, c.a);
}

void main() {
  vec2 t = vec2(vUv.x, 1.0 - vUv.y);
  vec3 orig = texture2D(uImage, t).rgb;
  lin = toLin(orig);
  L = dot(lin, vec3(0.2126, 0.7152, 0.0722));
  vec2 slope = vec2(dFdx(L), dFdy(L));
  // Unpainted: the faded, colourless canvas of a work waiting for paint.
  grey = toSrgb(vec3(mix(L, 0.2, 0.06)) * vec3(1.03, 1.0, 0.93));
  Q = vec2(t.x * uAspect, t.y);

  // Zone edges are blended over the four nearest mask pixels, so they stay smooth on dense screens.
  vec2 px = t * uSize - 0.5, w = fract(px);
  ivec2 b = ivec2(floor(px));
  int z00 = zoneAt(b), z10 = zoneAt(b + ivec2(1, 0)), z01 = zoneAt(b + ivec2(0, 1)), z11 = zoneAt(b + ivec2(1, 1));
  vec3 col;
  if (z00 == z10 && z00 == z01 && z00 == z11) col = toned(z00);
  else col = mix(mix(toned(z00), toned(z10), w.x), mix(toned(z01), toned(z11), w.x), w.y);
  int z = w.y < 0.5 ? (w.x < 0.5 ? z00 : z10) : (w.x < 0.5 ? z01 : z11);

  if (wet > 0.0) {
    // Fresh oil catches the window light on the relief of the original brushwork, then dries.
    vec3 n = normalize(vec3(-slope * 9.0, 1.0));
    float s = pow(max(dot(n, normalize(vec3(-0.5, 0.62, 0.9))), 0.0), 10.0);
    col += vec3(1.0, 0.97, 0.9) * wet * (0.16 * s + 0.16 * rim);
  }
  if (uLeft > 0.0 && texelFetch(uState, ivec2(z, 0), 0).a < 0.5) col = mix(col, vec3(1.0, 0.82, 0.42), 0.55 * uLeft);
  if (uHover >= 0) {
    vec2 o = max(fwidth(t) * 1.7, 1.0 / uSize);
    bool in0 = z == uHover;
    float e = 0.0;
    for (int k = 0; k < 8; k++) {
      float a = float(k) * 0.7853982;
      e += float((zoneAt(ivec2((t + vec2(cos(a), sin(a)) * o) * uSize)) == uHover) != in0);
    }
    if (in0) col = mix(col, vec3(1.0, 0.95, 0.8), 0.07);
    float line = min(1.0, e * 0.34);
    col = mix(col, in0 ? vec3(1.0, 0.97, 0.86) : vec3(0.16, 0.1, 0.05), line * (in0 ? 0.95 : 0.55));
  }
  col = mix(col, orig, uOriginal);
  gl_FragColor = vec4(col, 1.0);
}
`;

/** Zones a gesture changed, with the colour each had before (undo). */
export type CanvasStep = Map<number, string | null>;

export class PaintLayer {
  readonly art: ArtworkDef;
  readonly W: number;
  readonly H: number;
  readonly zones: readonly Zone[];
  readonly material: THREE.ShaderMaterial;
  /** Colour of every zone (hex), or null while it is bare. This is the canvas. */
  readonly colors: (string | null)[];
  private renderer: THREE.WebGLRenderer;
  private ids: Uint8Array;
  private state = new Float32Array(COLS * ROWS * 4);
  private stateTex: THREE.DataTexture;
  private imageTex: THREE.Texture;
  private zoneTex: THREE.DataTexture;
  private running = new Map<number, number>();
  private gesture: CanvasStep | null = null;
  private index = new Map<string, number>();
  private time = 0;

  constructor(renderer: THREE.WebGLRenderer, art: ArtworkDef, assets: ArtworkAssets, tints: Record<string, string> = {}) {
    this.renderer = renderer;
    this.art = art;
    this.W = assets.width;
    this.H = assets.height;
    this.ids = assets.zones.ids;
    this.zones = assets.zones.zones;
    this.colors = this.zones.map((z) => tintAt(tints, z.g, z.k)?.toUpperCase() ?? null);
    const img = new THREE.Texture(assets.image);
    img.flipY = false;
    img.colorSpace = THREE.NoColorSpace;
    img.minFilter = THREE.LinearMipmapLinearFilter;
    img.generateMipmaps = true;
    img.anisotropy = 4;
    img.needsUpdate = true;
    this.imageTex = img;
    const lab = new THREE.DataTexture(this.ids, this.W, this.H, THREE.RedFormat, THREE.UnsignedByteType);
    lab.unpackAlignment = 1;
    lab.minFilter = lab.magFilter = THREE.NearestFilter;
    lab.generateMipmaps = false;
    lab.needsUpdate = true;
    this.zoneTex = lab;
    this.zones.forEach((z, i) => {
      this.index.set(`${z.g}.${z.k}`, i);
      const g = art.groups[z.g], c = hexToRgb(g.original);
      this.put(i, 3, srgbToLinear(c[0]), srgbToLinear(c[1]), srgbToLinear(c[2]), g.lum);
      this.put(i, 2, 0.5, 0.5, 1, 2);
      this.setCell(i, 0, this.colors[i]);
      this.setCell(i, 1, this.colors[i]);
    });
    this.stateTex = new THREE.DataTexture(this.state, COLS, ROWS, THREE.RGBAFormat, THREE.FloatType);
    this.stateTex.minFilter = this.stateTex.magFilter = THREE.NearestFilter;
    this.stateTex.generateMipmaps = false;
    this.stateTex.needsUpdate = true;
    this.material = new THREE.ShaderMaterial({
      vertexShader: canvasVert,
      fragmentShader: canvasFrag,
      uniforms: {
        uImage: { value: img },
        uZones: { value: lab },
        uState: { value: this.stateTex },
        uSize: { value: new THREE.Vector2(this.W, this.H) },
        uAspect: { value: this.W / this.H },
        uTime: { value: 0 },
        uHover: { value: -1 },
        uLeft: { value: 0 },
        uOriginal: { value: 0 },
      },
    });
    this.material.toneMapped = false;
  }

  private put(zone: number, row: number, a: number, b: number, c: number, d: number): void {
    this.state.set([a, b, c, d], (row * COLS + zone) * 4);
  }

  private setCell(zone: number, row: number, hex: string | null): void {
    const c = hex ? hexToRgb(hex) : null;
    this.put(zone, row, c?.[0] ?? 0, c?.[1] ?? 0, c?.[2] ?? 0, c ? 1 : 0);
  }

  /** Zone under an image uv (u right, v down), or -1 outside. */
  zoneAt(u: number, v: number): number {
    if (u < 0 || v < 0 || u >= 1 || v >= 1) return -1;
    return this.ids[Math.floor(v * this.H) * this.W + Math.floor(u * this.W)];
  }

  groupOf(zone: number): number {
    return this.zones[zone]?.g ?? -1;
  }

  /** The nearest zone within `r` (share of the width) that still has no paint, or -1. */
  bareNear(u: number, v: number, r: number): number {
    const R = Math.round(r * this.W), cx = Math.floor(u * this.W), cy = Math.floor(v * this.H), step = Math.max(1, R >> 3);
    let best = -1, bd = R * R + 1;
    for (let y = Math.max(0, cy - R); y <= Math.min(this.H - 1, cy + R); y += step) for (let x = Math.max(0, cx - R); x <= Math.min(this.W - 1, cx + R); x += step) {
      const d = (x - cx) ** 2 + (y - cy) ** 2, z = this.ids[y * this.W + x];
      if (d < bd && this.colors[z] === null) { bd = d; best = z; }
    }
    return best;
  }

  setHover(zone: number): void {
    this.material.uniforms.uHover.value = zone;
  }

  get hover(): number {
    return this.material.uniforms.uHover.value;
  }

  setOriginal(v: number): void {
    this.material.uniforms.uOriginal.value = v;
  }

  /** Light up what is still bare (0–1). */
  setLeft(v: number): void {
    this.material.uniforms.uLeft.value = v;
  }

  // ------------------------------------------------------------ painting
  /** Everything painted until end() is one step: one gesture, one undo. */
  begin(): void {
    this.gesture = new Map();
  }

  /** Close the gesture. Returns what it changed, or null when it changed nothing. */
  end(): CanvasStep | null {
    const s = this.gesture;
    this.gesture = null;
    return s?.size ? s : null;
  }

  /**
   * Give zone z the colour `hex` (null: bare), spreading from (u, v). A zone is
   * painted at most once per gesture. Returns whether the canvas changed.
   */
  paint(z: number, hex: string | null, u: number, v: number, dur: number): boolean {
    if (z < 0 || z >= this.zones.length || this.gesture?.has(z) || this.colors[z] === hex) return false;
    this.gesture?.set(z, this.colors[z]);
    this.setCell(z, 1, this.colors[z]);
    this.setCell(z, 0, hex);
    this.colors[z] = hex;
    const [x0, y0, x1, y1] = this.zones[z].box, asp = this.W / this.H;
    const far = Math.max(...[x0, x1].flatMap((x) => [y0, y1].map((y) => Math.hypot((x / this.W - u) * asp, y / this.H - v))));
    this.put(z, 2, u, v, Math.max(0.02, far), dur > 0 ? 0 : 2);
    if (dur > 0) this.running.set(z, dur);
    else this.running.delete(z);
    this.stateTex.needsUpdate = true;
    return true;
  }

  /** Put back what a gesture changed. */
  undo(step: CanvasStep, dur: number): void {
    for (const [z, hex] of step) {
      const p = this.interiorPoint(z);
      this.paint(z, hex, p.u, p.v, dur);
    }
  }

  /** Advance the fills. Returns true while anything still moves. */
  update(dt: number): boolean {
    this.time += dt;
    this.material.uniforms.uTime.value = this.time;
    for (const [z, dur] of this.running) {
      const i = (2 * COLS + z) * 4 + 3;
      // 0–1: the colour spreads; 1–2: the fresh paint dries.
      this.state[i] += this.state[i] < 1 ? dt / dur : dt / DRY;
      if (this.state[i] >= 2) {
        this.state[i] = 2;
        this.running.delete(z);
      }
      this.stateTex.needsUpdate = true;
    }
    return this.running.size > 0;
  }

  /** Show every fill finished. */
  settle(): void {
    for (const z of this.running.keys()) this.state[(2 * COLS + z) * 4 + 3] = 2;
    this.running.clear();
    this.stateTex.needsUpdate = true;
  }

  get animating(): boolean {
    return this.running.size > 0;
  }

  private interior: ({ u: number; v: number } | undefined)[] = [];
  /** A point well inside zone z (image uv). */
  interiorPoint(z: number): { u: number; v: number } {
    const hit = this.interior[z];
    if (hit) return hit;
    const { ids, W, H } = this, [x0, y0, x1, y1] = this.zones[z].box;
    let best = -1, bx = (x0 + x1) >> 1, by = (y0 + y1) >> 1;
    const step = Math.max(2, Math.floor(Math.max(x1 - x0, y1 - y0) / 90));
    for (let y = y0; y <= y1; y += step) for (let x = x0; x <= x1; x += step) {
      if (ids[y * W + x] !== z) continue;
      // Distance to the nearest other zone along 8 rays (cheap depth estimate).
      let depth = Infinity;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        let k = 1;
        while (k < 60) {
          const xx = x + dx * k * COARSE, yy = y + dy * k * COARSE;
          if (xx < 0 || yy < 0 || xx >= W || yy >= H || ids[yy * W + xx] !== z) break;
          k++;
        }
        depth = Math.min(depth, k);
        if (depth <= best) break;
      }
      if (depth > best) { best = depth; bx = x; by = y; }
    }
    return (this.interior[z] = { u: (bx + 0.5) / W, v: (by + 0.5) / H });
  }

  /** Painted share of the canvas (0–1). */
  progress(): number {
    let n = 0;
    this.zones.forEach((z, i) => this.colors[i] !== null && (n += z.n));
    return n / (this.W * this.H);
  }

  /** Zones without paint. */
  get left(): number {
    return this.colors.reduce((n, c) => n + (c === null ? 1 : 0), 0);
  }

  get complete(): boolean {
    return this.left === 0;
  }

  /** The canvas as it is saved. */
  tints(): Record<string, string> {
    return packTints(this.art, (g, k) => this.colors[this.index.get(`${g}.${k}`) ?? -1] ?? undefined);
  }

  /** Render exactly what the canvas shows, at full resolution, into a 2D canvas. */
  snapshot(maxW = this.W): HTMLCanvasElement {
    this.settle();
    const U = this.material.uniforms, keep = [U.uHover.value, U.uLeft.value, U.uOriginal.value];
    [U.uHover.value, U.uLeft.value, U.uOriginal.value] = [-1, 0, 0];
    const w = Math.min(maxW, this.W), h = Math.round((w * this.H) / this.W);
    const rt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false });
    const scene = new THREE.Scene();
    const mat = new THREE.ShaderMaterial({ vertexShader: quadVert, fragmentShader: canvasFrag, uniforms: U, depthTest: false, depthWrite: false });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    quad.frustumCulled = false;
    scene.add(quad);
    const prev = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(rt);
    this.renderer.render(scene, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
    const px = new Uint8Array(w * h * 4);
    this.renderer.readRenderTargetPixels(rt, 0, 0, w, h, px);
    this.renderer.setRenderTarget(prev);
    [U.uHover.value, U.uLeft.value, U.uOriginal.value] = keep;
    rt.dispose();
    mat.dispose();
    quad.geometry.dispose();
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    const id = ctx.createImageData(w, h);
    // Read-back rows are bottom-first.
    for (let y = 0; y < h; y++) id.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    ctx.putImageData(id, 0, 0);
    return c;
  }

  dispose(): void {
    this.imageTex.dispose();
    this.zoneTex.dispose();
    this.stateTex.dispose();
    this.material.dispose();
  }
}
