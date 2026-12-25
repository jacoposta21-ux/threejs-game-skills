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
 * never disagree. This is guided painting, not a free brush: a zone always ends
 * up in one colour. What the player sees on the way there follows the hand: the
 * bristles leave paint exactly where they pass, and when the gesture ends the
 * colour runs from those strokes to the rest of the zone.
 *
 * The shader lays the colour over the original with "detail transfer" (the paint
 * carries the original's own light, shade and brushwork, and a zone painted in
 * its original colour gives back the original pixels exactly).
 *
 * The guides (outline of the chosen colour, marks on what is still bare) are only
 * drawn on the table: snapshot() turns every one of them off.
 *
 * All of it lives in small data textures: no copy of the painting is ever needed
 * on the GPU, undo steps cost a few bytes, and a lost GPU context loses nothing.
 */
const COLS = 256;
const ROWS = 4;
const COARSE = 4;
/** Seconds the fresh paint keeps its wet ridges after a fill. */
const DRY = 1.3;
/** Mask pixels per cell of the brush map and of the guide map. */
const BRUSH = 2;
const GUIDE = 4;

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
/** r: paint left by the bristles, g: when the colour running from it arrives. */
uniform sampler2D uBrush;
/** Softened silhouettes: r the bare parts of the chosen colour, g the zone under the pointer. */
uniform sampler2D uGuide;
uniform vec2 uSize;
uniform float uAspect;
/** 1 on the table, 0 in pictures. */
uniform float uTable;
/** Device pixels per CSS pixel. */
uniform float uPx;
uniform float uLeft;
uniform float uShine;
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
float rim = 0.0, wet = 0.0, bare = 0.0, aim = 0.0;
vec4 brush;

/** This pixel as zone z would show it. */
vec3 toned(int z) {
  vec4 cur = texelFetch(uState, ivec2(z, 0), 0), was = texelFetch(uState, ivec2(z, 1), 0);
  vec4 f = texelFetch(uState, ivec2(z, 2), 0), med = texelFetch(uState, ivec2(z, 3), 0);
  vec4 c = cur;
  float p = min(f.w, 1.0);
  if (p < 1.0) {
    // Where the bristles passed, then outwards from there with an uneven front.
    float laid = smoothstep(0.3, 0.62, brush.r + (noise(Q * 210.0) - 0.5) * 0.3);
    float uneven = noise(Q * 34.0) * 0.6 + noise(Q * 90.0) * 0.4;
    float m = max(laid, smoothstep(0.0, 0.1, p * 1.32 - (brush.g + uneven * 0.2)));
    c = mix(was, cur, m);
    rim = max(rim, m * (1.0 - m) * 4.0 * cur.a);
  }
  wet = max(wet, (p < 1.0 ? 1.0 : max(0.0, 2.0 - f.w)) * cur.a);
  bare = 1.0 - c.a;
  aim = f.y * bare;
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
  brush = texture2D(uBrush, t);
  vec2 ridge = vec2(dFdx(brush.r), -dFdy(brush.r));

  // Zone edges are blended over the four nearest mask pixels, so they stay smooth on dense screens.
  vec2 px = t * uSize - 0.5, w = fract(px);
  ivec2 b = ivec2(floor(px));
  int z00 = zoneAt(b), z10 = zoneAt(b + ivec2(1, 0)), z01 = zoneAt(b + ivec2(0, 1)), z11 = zoneAt(b + ivec2(1, 1));
  vec3 col;
  if (z00 == z10 && z00 == z01 && z00 == z11) col = toned(z00);
  else {
    vec4 k = vec4((1.0 - w.x) * (1.0 - w.y), w.x * (1.0 - w.y), (1.0 - w.x) * w.y, w.x * w.y);
    vec4 bs, as;
    col = toned(z00) * k.x; bs.x = bare; as.x = aim;
    col += toned(z10) * k.y; bs.y = bare; as.y = aim;
    col += toned(z01) * k.z; bs.z = bare; as.z = aim;
    col += toned(z11) * k.w; bs.w = bare; as.w = aim;
    bare = dot(bs, k);
    aim = dot(as, k);
  }

  if (wet > 0.0) {
    // Fresh oil catches the window light on the relief of the original brushwork, then dries.
    vec3 n = normalize(vec3(-slope * 9.0 - ridge * 2.4 * uPx * wet, 1.0));
    float s = pow(max(dot(n, normalize(vec3(-0.5, 0.62, 0.9))), 0.0), 10.0);
    col += vec3(1.0, 0.97, 0.9) * wet * (0.16 * s + 0.16 * rim);
  }
  if (uTable > 0.5) {
    // Bare canvas shows its weave: paint of any colour, grey too, covers it.
    vec2 c = gl_FragCoord.xy / uPx;
    float weave = sin(c.x * 2.1) * sin(c.y * 2.1);
    col += bare * weave * 0.022;
    if (uLeft > 0.0) {
      // Marks on what is still bare: a light and a dark line side by side read on white, grey and black alike.
      float d = fract((c.x + c.y) / 11.0) * 11.0, aa = 0.7;
      float light = smoothstep(0.0, aa, d) * smoothstep(2.6 + aa, 2.6, d), dark = smoothstep(2.6, 2.6 + aa, d) * smoothstep(4.0 + aa, 4.0, d);
      col = mix(col, vec3(1.0, 0.86, 0.6), bare * uLeft * (0.1 + 0.62 * light));
      col = mix(col, vec3(0.2, 0.11, 0.04), bare * uLeft * 0.5 * dark);
    }
    // The chosen colour: a soft light on its bare parts and one clean line round the main masses.
    col = mix(col, vec3(1.0, 0.93, 0.74), aim * 0.2);
    // The map holds the distance to the outline in cells of four mask pixels: here it becomes CSS pixels.
    float cell = 4.0 / max(1e-5, length(dFdx(t * uSize))) / uPx;
    vec2 g = texture2D(uGuide, t).rg, e = abs(g * 255.0 - 128.0) / 16.0 * cell, there = step(0.002, g);
    float aa1 = 0.5 / uPx, wide = 1.2 + 0.7 * uLeft;
    col = mix(col, vec3(0.13, 0.07, 0.03), smoothstep(wide + 1.4 + aa1, wide + 1.4 - aa1, e.x) * 0.7 * there.x);
    col = mix(col, vec3(1.0, 0.91, 0.62), smoothstep(wide + aa1, wide - aa1, e.x) * there.x);
    // The zone under the pointer: thinner, white.
    col = mix(col, vec3(0.1, 0.06, 0.03), smoothstep(1.7 + aa1, 1.7 - aa1, e.y) * 0.5 * there.y);
    col = mix(col, vec3(1.0), smoothstep(0.7 + aa1, 0.7 - aa1, e.y) * there.y);
    // Finished: the light of the window runs once over the wet canvas.
    if (uShine > 0.0) {
      float s = (Q.x + t.y * 0.45) / (uAspect + 0.45) - (uShine * 1.5 - 0.25);
      col += vec3(1.0, 0.95, 0.82) * exp(-s * s * 90.0) * (0.16 + 0.35 * L);
    }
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
  /** Zones of the gesture under way: painted, but showing only what the bristles left. */
  private held = new Set<number>();
  /** Brush map (two bytes a cell: paint, arrival), and the zone of each cell. */
  private readonly bw: number;
  private readonly bh: number;
  private brush: Uint8Array;
  private cellZone: Uint8Array;
  private brushTex: THREE.DataTexture;
  private readonly gw: number;
  private readonly gh: number;
  private guide: Uint8Array;
  private guideTex: THREE.DataTexture;
  private aim = { group: -1, all: false };
  hover = -1;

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
    const small = (w: number, h: number, data: Uint8Array) => {
      const t = new THREE.DataTexture(data, w, h, THREE.RGFormat, THREE.UnsignedByteType);
      t.unpackAlignment = 1;
      t.minFilter = t.magFilter = THREE.LinearFilter;
      t.generateMipmaps = false;
      t.needsUpdate = true;
      return t;
    };
    this.bw = Math.ceil(this.W / BRUSH);
    this.bh = Math.ceil(this.H / BRUSH);
    this.brush = new Uint8Array(this.bw * this.bh * 2);
    this.cellZone = this.shrink(BRUSH, this.bw, this.bh);
    this.brushTex = small(this.bw, this.bh, this.brush);
    this.gw = Math.ceil(this.W / GUIDE);
    this.gh = Math.ceil(this.H / GUIDE);
    this.guide = new Uint8Array(this.gw * this.gh * 2);
    this.guideTex = small(this.gw, this.gh, this.guide);
    this.zones.forEach((z, i) => {
      this.index.set(`${z.g}.${z.k}`, i);
      const g = art.groups[z.g], c = hexToRgb(g.original);
      this.put(i, 3, srgbToLinear(c[0]), srgbToLinear(c[1]), srgbToLinear(c[2]), g.lum);
      this.put(i, 2, 0, 0, 0, 2);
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
        uBrush: { value: this.brushTex },
        uGuide: { value: this.guideTex },
        uTable: { value: 1 },
        uPx: { value: 1 },
        uLeft: { value: 0 },
        uShine: { value: 0 },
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

  // ------------------------------------------------------------ guides
  private shrink(k: number, w: number, h: number): Uint8Array {
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = this.ids[Math.min(this.H - 1, y * k + (k >> 1)) * this.W + Math.min(this.W - 1, x * k + (k >> 1))];
    return out;
  }
  private guideZone: Uint8Array | null = null;

  /**
   * A softened silhouette of some zones in channel `ch` of the guide map. Its
   * halfway line is the outline: it follows the main masses and passes over the
   * slivers, where an exact outline would be a tangle of threads.
   */
  private silhouette(ch: 0 | 1, on: (z: number) => boolean): void {
    const { gw, gh } = this, ids = (this.guideZone ??= this.shrink(GUIDE, gw, gh)), n = this.zones.length;
    const flag = new Uint8Array(256);
    let any = false;
    for (let z = 0; z < n; z++) if (on(z)) { flag[z] = 255; any = true; }
    let a = new Uint8Array(gw * gh), b = new Uint8Array(gw * gh);
    if (any) {
      for (let i = 0; i < a.length; i++) a[i] = flag[ids[i]];
      const r = 2, d = 2 * r + 1;
      for (let pass = 0; pass < 2; pass++) for (const across of [true, false]) {
        const lines = across ? gh : gw, len = across ? gw : gh, step = across ? 1 : gw, next = across ? gw : 1;
        for (let l = 0; l < lines; l++) {
          const o = l * next;
          let sum = a[o] * (r + 1);
          for (let k = 1; k <= r; k++) sum += a[o + Math.min(len - 1, k) * step];
          for (let k = 0; k < len; k++) {
            b[o + k * step] = sum / d;
            sum += a[o + Math.min(len - 1, k + r + 1) * step] - a[o + Math.max(0, k - r) * step];
          }
        }
        [a, b] = [b, a];
      }
    }
    this.contour(a, any, ch);
    this.guideTex.needsUpdate = true;
  }

  /**
   * Writes the distance (in cells) from the halfway line of `soft` to the guide
   * map, positive inside: whatever the zoom, the shader can then draw a line of an
   * even width. Specks and pinholes are left out, unless there is nothing else.
   */
  private contour(soft: Uint8Array, any: boolean, ch: 0 | 1): void {
    const { gw, gh, guide } = this, n = gw * gh;
    if (!any) {
      for (let i = 0; i < n; i++) guide[i * 2 + ch] = 0;
      return;
    }
    const on = new Uint8Array(n), part = new Int32Array(n).fill(-1), sizes: number[] = [], stack = new Int32Array(n);
    let top = 0;
    for (let i = 0; i < n; i++) on[i] = soft[i] >= 128 ? 1 : 0;
    for (let i = 0; i < n; i++) {
      if (part[i] >= 0) continue;
      const id = sizes.length;
      let size = 0, sp = 0;
      stack[sp++] = i;
      part[i] = id;
      while (sp) {
        const p = stack[--sp], x = p % gw;
        size++;
        for (const q of [x ? p - 1 : -1, x < gw - 1 ? p + 1 : -1, p - gw, p + gw]) if (q >= 0 && q < n && part[q] < 0 && on[q] === on[i]) { part[q] = id; stack[sp++] = q; }
      }
      sizes.push(size);
      if (on[i]) top = Math.max(top, size);
    }
    const least = Math.min(n * 0.0035, top);
    for (let i = 0; i < n; i++) if (sizes[part[i]] < least) on[i] ^= 1;
    // Two-sweep distance to the other side.
    const D = new Float32Array(n).fill(16), q2 = Math.SQRT2;
    const near = (i: number, j: number, c: number) => { const d = on[i] === on[j] ? D[j] + c : c * 0.5; if (d < D[i]) D[i] = d; };
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const i = y * gw + x;
      if (x) near(i, i - 1, 1);
      if (y) { near(i, i - gw, 1); if (x) near(i, i - gw - 1, q2); if (x < gw - 1) near(i, i - gw + 1, q2); }
    }
    for (let y = gh - 1; y >= 0; y--) for (let x = gw - 1; x >= 0; x--) {
      const i = y * gw + x;
      if (x < gw - 1) near(i, i + 1, 1);
      if (y < gh - 1) { near(i, i + gw, 1); if (x < gw - 1) near(i, i + gw + 1, q2); if (x) near(i, i + gw - 1, q2); }
    }
    for (let i = 0; i < n; i++) D[i] = on[i] ? D[i] : -D[i];
    // A last softening takes the staircase out of the line.
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      let sum = 0, w = 0;
      for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
        const xx = x + k, yy = y + j;
        if (xx < 0 || yy < 0 || xx >= gw || yy >= gh) continue;
        const f = (2 - Math.abs(j)) * (2 - Math.abs(k));
        sum += D[yy * gw + xx] * f;
        w += f;
      }
      guide[(y * gw + x) * 2 + ch] = Math.max(1, Math.min(255, 128 + (sum / w) * 16));
    }
  }

  /** The zone under the pointer (-1: none). */
  setHover(zone: number): void {
    if (zone === this.hover) return;
    this.hover = zone;
    this.silhouette(1, (z) => z === zone);
  }

  /** Show where a colour group is still bare; with `all`, everywhere it belongs. */
  setAim(group: number, all = false): void {
    this.aim = { group, all };
    this.drawAim();
  }

  private drawAim(): void {
    const { group, all } = this.aim, on = (z: number) => this.zones[z].g === group && (all || this.colors[z] === null);
    this.zones.forEach((_z, i) => (this.state[(2 * COLS + i) * 4 + 1] = on(i) ? 1 : 0));
    this.stateTex.needsUpdate = true;
    this.silhouette(0, on);
  }

  setOriginal(v: number): void {
    this.material.uniforms.uOriginal.value = v;
  }

  /** Mark everything that is still bare (0–1). */
  setLeft(v: number): void {
    this.material.uniforms.uLeft.value = v;
  }

  /** Where the light passing over a finished canvas is (0–1; 0: nowhere). */
  setShine(v: number): void {
    this.material.uniforms.uShine.value = v;
  }

  setPixelRatio(v: number): void {
    this.material.uniforms.uPx.value = v;
  }

  // ------------------------------------------------------------ painting
  /** Everything painted until end() is one step: one gesture, one undo. */
  begin(): void {
    this.gesture = new Map();
    this.freshMap();
  }

  /** Forget old strokes, except where their colour is still running. */
  private freshMap(): void {
    const { brush, cellZone, running } = this;
    if (!running.size) {
      for (let i = 0; i < brush.length; i += 2) { brush[i] = 0; brush[i + 1] = 255; }
    } else for (let i = 0; i < cellZone.length; i++) if (!running.has(cellZone[i])) { brush[i * 2] = 0; brush[i * 2 + 1] = 255; }
    this.brushTex.needsUpdate = true;
  }

  /** Close the gesture: the colour runs over the zones it touched. Returns what it changed, or null when it changed nothing. */
  end(dur = 0.3): CanvasStep | null {
    const s = this.gesture;
    this.gesture = null;
    this.flood(dur);
    return s?.size ? s : null;
  }

  /**
   * Give zone z the colour `hex` (null: bare). At most once per gesture. With
   * `slow` only the bristle marks show it until flood(). Returns whether the
   * canvas changed.
   */
  paint(z: number, hex: string | null, slow: boolean): boolean {
    if (z < 0 || z >= this.zones.length || this.gesture?.has(z) || this.colors[z] === hex) return false;
    this.gesture?.set(z, this.colors[z]);
    if (this.running.has(z) || this.held.has(z)) this.wipe(z);
    this.setCell(z, 1, this.colors[z]);
    this.setCell(z, 0, hex);
    this.colors[z] = hex;
    this.running.delete(z);
    if (slow) this.held.add(z);
    else this.held.delete(z);
    this.state[(2 * COLS + z) * 4 + 3] = slow ? 0 : 2;
    this.stateTex.needsUpdate = true;
    if (this.zones[z].g === this.aim.group) this.drawAim();
    return true;
  }

  private wipe(z: number): void {
    const [x0, y0, x1, y1] = this.zones[z].box, { bw, brush, cellZone } = this;
    for (let y = y0 >> 1; y <= y1 >> 1 && y < this.bh; y++) for (let x = x0 >> 1; x <= x1 >> 1 && x < bw; x++) {
      const i = y * bw + x;
      if (cellZone[i] === z) { brush[i * 2] = 0; brush[i * 2 + 1] = 255; }
    }
  }

  /**
   * The bristles pass from one point to another (image uv), `r` wide on each side
   * (share of the width). Each hair carries its own amount and lifts a little
   * later than its neighbour, so the stroke has streaks and ragged ends.
   */
  stamp(u0: number, v0: number, u1: number, v1: number, r: number): void {
    const { bw, bh, brush } = this, x0 = u0 * bw, y0 = v0 * bh, dx = u1 * bw - x0, dy = v1 * bh - y0, len = Math.hypot(dx, dy), R = Math.max(2, r * bw);
    const put = (x: number, y: number, a: number) => {
      const xx = Math.round(x), yy = Math.round(y);
      if (xx < 0 || yy < 0 || xx >= bw || yy >= bh) return;
      const i = (yy * bw + xx) * 2;
      if (brush[i] < a) brush[i] = a;
    };
    const hair = (k: number, s: number) => { const q = Math.sin(k * 12.9898 + s) * 43758.5453; return q - Math.floor(q); };
    if (len < 0.4) {
      // A dab: the brush pressed down flat.
      for (let y = -R; y <= R; y += 0.8) for (let x = -R; x <= R; x += 0.8) {
        const d = Math.hypot(x, y) / R, rag = 0.72 + 0.28 * hair(Math.round((Math.atan2(y, x) + 4) * 5), 2);
        if (d < rag) put(x0 + x, y0 + y, 255 * (0.62 + 0.38 * hair(Math.round(x + R), 5)));
      }
    } else {
      const ex = dx / len, ey = dy / len;
      for (let o = -R; o <= R; o += 0.7) {
        const k = Math.round((o / R) * 24), edge = Math.abs(o) / R, a = hair(k, 1);
        if (edge > 0.78 + 0.22 * a) continue;
        const ink = 255 * (0.34 + 0.66 * hair(k, 3)), lag = R * 0.5 * hair(k, 7);
        for (let l = -lag; l <= len + lag * 0.4; l += 0.8) put(x0 + ex * l - ey * o, y0 + ey * l + ex * o, ink);
      }
    }
    this.brushTex.needsUpdate = true;
  }

  /** Let the colour run from the strokes over every zone held back so far. */
  flood(dur: number): void {
    const { held, bw, bh, brush, cellZone } = this;
    if (!held.size) return;
    if (dur <= 0) {
      for (const z of held) this.state[(2 * COLS + z) * 4 + 3] = 2;
      held.clear();
      this.stateTex.needsUpdate = true;
      return;
    }
    let [X0, Y0, X1, Y1] = [bw, bh, 0, 0];
    for (const z of held) {
      const [a, b, c, d] = this.zones[z].box;
      [X0, Y0, X1, Y1] = [Math.min(X0, a >> 1), Math.min(Y0, b >> 1), Math.max(X1, Math.min(bw - 1, c >> 1)), Math.max(Y1, Math.min(bh - 1, d >> 1))];
    }
    // Distance to the nearest stroke (two sweeps), then each zone on its own scale.
    const w = X1 - X0 + 1, h = Y1 - Y0 + 1, D = new Float32Array(w * h).fill(1e6), on = new Uint8Array(256), far = new Float32Array(256);
    for (const z of held) on[z] = 1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (brush[((y + Y0) * bw + x + X0) * 2] > 90) D[y * w + x] = 0;
    const q = Math.SQRT2;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let d = D[i];
      if (x) d = Math.min(d, D[i - 1] + 1);
      if (y) d = Math.min(d, D[i - w] + 1, x ? D[i - w - 1] + q : 1e6, x < w - 1 ? D[i - w + 1] + q : 1e6);
      D[i] = d;
    }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      let d = D[i];
      if (x < w - 1) d = Math.min(d, D[i + 1] + 1);
      if (y < h - 1) d = Math.min(d, D[i + w] + 1, x < w - 1 ? D[i + w + 1] + q : 1e6, x ? D[i + w - 1] + q : 1e6);
      D[i] = d;
      const z = cellZone[(y + Y0) * bw + x + X0];
      if (on[z] && d > far[z]) far[z] = d;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y + Y0) * bw + x + X0, z = cellZone[i];
      if (on[z]) brush[i * 2 + 1] = Math.min(254, (D[y * w + x] / Math.max(1, far[z])) * 254);
    }
    for (const z of held) this.running.set(z, dur * (0.75 + 0.9 * Math.min(1, far[z] / (bw * 0.45))));
    held.clear();
    this.brushTex.needsUpdate = true;
  }

  /** Put back what a gesture changed. */
  undo(step: CanvasStep, dur: number): void {
    this.freshMap();
    for (const [z, hex] of step) {
      const p = this.interiorPoint(z);
      this.paint(z, hex, dur > 0);
      if (dur > 0) this.stamp(p.u, p.v, p.u, p.v, 0.02);
    }
    this.flood(dur);
  }

  /** Advance the fills. Returns true while anything still moves. */
  update(dt: number): boolean {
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
    for (const z of [...this.running.keys(), ...this.held]) this.state[(2 * COLS + z) * 4 + 3] = 2;
    this.running.clear();
    this.held.clear();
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

  /** Painted and total zones of a colour group: whatever the colours, only paint counts. */
  groupState(g: number): { done: number; all: number } {
    let done = 0, all = 0;
    this.zones.forEach((z, i) => {
      if (z.g !== g) return;
      all++;
      if (this.colors[i] !== null) done++;
    });
    return { done, all };
  }

  /** The canvas as it is saved. */
  tints(): Record<string, string> {
    return packTints(this.art, (g, k) => this.colors[this.index.get(`${g}.${k}`) ?? -1] ?? undefined);
  }

  /** Render exactly what the canvas shows, at full resolution, into a 2D canvas. */
  snapshot(maxW = this.W): HTMLCanvasElement {
    this.settle();
    const U = this.material.uniforms, off = ['uTable', 'uLeft', 'uShine', 'uOriginal'] as const, keep = off.map((k) => U[k].value);
    const w = Math.min(maxW, this.W), h = Math.round((w * this.H) / this.W), px = new Uint8Array(w * h * 4);
    const rt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false });
    const mat = new THREE.ShaderMaterial({ vertexShader: quadVert, fragmentShader: canvasFrag, uniforms: U, depthTest: false, depthWrite: false });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat), prev = this.renderer.getRenderTarget();
    // No guide may ever reach a picture, and none may stay off if drawing one fails.
    try {
      for (const k of off) U[k].value = 0;
      const scene = new THREE.Scene();
      quad.frustumCulled = false;
      scene.add(quad);
      this.renderer.setRenderTarget(rt);
      this.renderer.render(scene, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
      this.renderer.readRenderTargetPixels(rt, 0, 0, w, h, px);
    } finally {
      off.forEach((k, i) => (U[k].value = keep[i]));
      this.renderer.setRenderTarget(prev);
      rt.dispose();
      mat.dispose();
      quad.geometry.dispose();
    }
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
    this.brushTex.dispose();
    this.guideTex.dispose();
    this.material.dispose();
  }
}
