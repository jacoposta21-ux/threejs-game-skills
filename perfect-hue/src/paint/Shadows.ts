import * as THREE from 'three';

/**
 * Soft shadows of the things on the table.
 *
 * Everything lies flat under one window at the top left, so a shadow is the
 * outline of the thing itself, moved down and to the right and blurred: tight
 * and dark where it touches the wood, wide and faint further out, wider still
 * when the thing is lifted. The three blurs are made once, when the table is first
 * laid, and live in the channels of one small texture; a rectangle (the canvas,
 * the linen) needs no texture at all. Each shadow is one quad: no shadow map, no
 * extra pass, nothing to redraw but its position.
 *
 * Lengths are in table units (about 130 pixels each at 1366 × 768), so shadows
 * keep their proportion to the table at every size.
 */

/** Where shadows fall, on the table: x to the right, z towards the viewer. */
const FALL = new THREE.Vector2(0.62, 0.785);
const CONTACT = 0.013;
const DIFFUSE = 0.048;
const LIFTED = 0.075;
/** Room round the outline for the blur and the offset. */
const PAD = 0.34;

const vert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;

const frag = /* glsl */ `
precision highp float;
uniform vec2 uNear;
uniform vec2 uFar;
uniform vec3 uK;
uniform vec2 uRoot;
varying vec2 vUv;
#ifdef BOX
uniform vec2 uSize;
uniform vec2 uHalf;
float side(float d, float s) { return smoothstep(-1.7 * s, 1.7 * s, d); }
float box(vec2 uv, float s) { vec2 p = abs((uv - 0.5) * uSize); return side(uHalf.x - p.x, s) * side(uHalf.y - p.y, s); }
#else
uniform sampler2D uMap;
#endif
void main() {
  // What leans on its tip is near the table there and higher at the other end.
  float r = mix(uRoot.x, uRoot.y, 1.0 - vUv.y);
#ifdef BOX
  float near = box(vUv - uNear, ${CONTACT.toFixed(3)}), far = box(vUv - uFar, ${DIFFUSE.toFixed(3)});
#else
  float near = texture2D(uMap, vUv - uNear * r).r;
  vec4 t = texture2D(uMap, vUv - uFar * r);
  float far = mix(t.g, t.b, uK.z * clamp(r, 0.0, 1.0));
#endif
  float a = 1.0 - (1.0 - near * uK.x) * (1.0 - far * uK.y);
  if (a < 0.004) discard;
  gl_FragColor = vec4(0.07, 0.035, 0.016, a);
}
`;

/** Three box passes: as good as a Gaussian. */
function blur(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const r = Math.max(1, Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2)), n = 2 * r + 1;
  let a = src.slice(), b = new Float32Array(src.length);
  const pass = (count: number, len: number, step: number, line: number) => {
    for (let l = 0; l < count; l++) {
      const o = l * line;
      let sum = 0;
      for (let i = 0; i <= r; i++) sum += i < len ? a[o + i * step] : 0;
      for (let i = 0; i < len; i++) {
        b[o + i * step] = sum / n;
        if (i + r + 1 < len) sum += a[o + (i + r + 1) * step];
        if (i - r >= 0) sum -= a[o + (i - r) * step];
      }
    }
    [a, b] = [b, a];
  };
  for (let k = 0; k < 3; k++) {
    pass(h, w, 1, w);
    pass(w, h, w, 1);
  }
  return a;
}

/** The outline of `img` (its part from x to x + w, in pixels), laid on W × D units, in three blurs. */
function silhouette(img: CanvasImageSource, x: number, w: number, h: number, W: number, D: number): THREE.DataTexture {
  const k = Math.min(150, 300 / (Math.max(W, D) + 2 * PAD)), tw = Math.round((W + 2 * PAD) * k), th = Math.round((D + 2 * PAD) * k);
  const c = document.createElement('canvas');
  c.width = tw;
  c.height = th;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, x, 0, w, h, PAD * k, PAD * k, W * k, D * k);
  const d = g.getImageData(0, 0, tw, th).data, a = new Float32Array(tw * th);
  // Texture rows go up.
  for (let j = 0; j < th; j++) for (let i = 0; i < tw; i++) a[(th - 1 - j) * tw + i] = d[(j * tw + i) * 4 + 3];
  const out = new Uint8Array(tw * th * 4);
  [CONTACT, DIFFUSE, LIFTED].forEach((s, ch) => {
    const b = blur(a, tw, th, s * k);
    let top = 1;
    for (const v of b) top = Math.max(top, v);
    // Blurring a thin thing (a brush) also fades it: brought back, within reason, to the darkness asked for.
    const gain = Math.min(2.2, 255 / top);
    b.forEach((v, i) => (out[i * 4 + ch] = Math.min(255, v * gain)));
  });
  const t = new THREE.DataTexture(out, tw, th, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Outlines are the same on every table: made once, kept. */
const made = new Map<string, THREE.DataTexture>();
export function outline(key: string, img: CanvasImageSource, x: number, w: number, h: number, W: number, D: number): THREE.DataTexture {
  let t = made.get(key);
  if (!t) made.set(key, (t = silhouette(img, x, w, h, W, D)));
  return t;
}

/** How far a shadow falls and how dark it is, at rest and lifted. */
export interface Fall {
  near: number;
  far: number;
  /** Offset of the wide shadow when lifted. */
  high?: number;
  /** Darkness of the contact and of the wide shadow. */
  dark: [number, number];
  /** Share of the darkness left when lifted. */
  faint?: number;
}

export class Shadow {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private w: number;
  private d: number;

  /**
   * @param map an outline(), or null for a plain rectangle
   * @param cz the middle of the thing along its own z (0: its origin is its middle)
   */
  constructor(map: THREE.Texture | null, w: number, d: number, private fall: Fall, cz = 0, order = 0) {
    this.w = w + 2 * PAD;
    this.d = d + 2 * PAD;
    const geo = new THREE.PlaneGeometry(this.w, this.d);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, cz);
    const m = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      defines: map ? {} : { BOX: 1 },
      uniforms: {
        uNear: { value: new THREE.Vector2() }, uFar: { value: new THREE.Vector2() }, uK: { value: new THREE.Vector3() }, uRoot: { value: new THREE.Vector2(1, 1) },
        ...(map ? { uMap: { value: map } } : { uSize: { value: new THREE.Vector2(this.w, this.d) }, uHalf: { value: new THREE.Vector2(w / 2, d / 2) } }),
      },
      transparent: true,
      depthWrite: false,
      // On the table itself, things with a height stand in front of it.
      depthTest: order === 0,
    });
    m.toneMapped = false;
    this.mesh = new THREE.Mesh(geo, m);
    this.mesh.renderOrder = order;
  }

  /** A rectangle of another size. */
  resize(w: number, d: number): void {
    this.w = w + 2 * PAD;
    this.d = d + 2 * PAD;
    this.mesh.geometry.dispose();
    this.mesh.geometry = new THREE.PlaneGeometry(this.w, this.d).rotateX(-Math.PI / 2) as THREE.PlaneGeometry;
    const u = this.mesh.material.uniforms;
    u.uSize.value.set(this.w, this.d);
    u.uHalf.value.set(w / 2, d / 2);
  }

  /**
   * Under a thing at (x, z), turned by `a` and scaled: the light does not turn with it.
   * `root` is how high its far end (tip) and its near end are, 1 = `lift`.
   */
  place(x: number, y: number, z: number, a: number, sx: number, sz: number, lift = 0, fade = 1, root: [number, number] = [1, 1]): void {
    const m = this.mesh, u = m.material.uniforms, f = this.fall;
    m.position.set(x, y, z);
    m.rotation.y = a;
    m.scale.set(sx, 1, sz);
    const put = (v: THREE.Vector2, len: number) => {
      const wx = FALL.x * len, wz = FALL.y * len, c = Math.cos(a), s = Math.sin(a);
      v.set((wx * c - wz * s) / (sx * this.w), -(wx * s + wz * c) / (sz * this.d));
    };
    const far = f.far + ((f.high ?? f.far) - f.far) * lift, k = fade * (1 - (1 - (f.faint ?? 1)) * lift);
    put(u.uNear.value, f.near + (far - f.near) * 0.35 * lift);
    put(u.uFar.value, far);
    u.uK.value.set(f.dark[0] * k * (1 - 0.7 * lift), f.dark[1] * k, lift);
    u.uRoot.value.set(root[0], root[1]);
    m.visible = fade > 0.01;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
