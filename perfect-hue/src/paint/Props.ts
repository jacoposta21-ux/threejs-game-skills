import * as THREE from 'three';
import { PIGMENTS } from '../colors/Pigments';
import { mixCached } from '../colors/PigmentMixer';

/**
 * Tubes, brush, knife and cloth: pictures of the art kits, lying in the plane of
 * the table. Their light is painted in them (window at the top left), so they
 * are drawn as they are; what the shaders add is what changes in play: paint on
 * the bristles and the blade, a tube without its cap, squeezed.
 */
const vert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;

function pictureMaterial(fragmentShader: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  // Everything on the table is flat and sorted by hand: depth has nothing to say.
  const m = new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader, uniforms, transparent: true, depthTest: false, depthWrite: false });
  m.toneMapped = false;
  return m;
}

// ---------------------------------------------------------------- hand tools
/**
 * `v` is the point of the picture that touches the paint: it sits exactly on the
 * pointer. `wet` is how far down the picture paint shows.
 */
export const TOOL = {
  brush: { len: 1.72, ratio: 49 / 640, v: 0.012, wet: 0.115 },
  knife: { len: 1.5, ratio: 120 / 600, v: 0.03, wet: 0.2 },
} as const;

const toolFrag = /* glsl */ `
precision highp float;
uniform sampler2D uMap;
uniform vec3 uPaint;
uniform float uWet;
uniform float uEdge;
uniform float uFade;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(uMap, vUv);
  float a = c.a * uFade;
  if (a < 0.01) discard;
  float v = 1.0 - vUv.y;
  float ragged = sin(vUv.x * 47.0) * 0.008 + sin(vUv.x * 19.0 + 1.0) * 0.012;
  float wet = uWet * smoothstep(uEdge + ragged + 0.01, uEdge + ragged - 0.01, v);
  float l = dot(c.rgb, vec3(0.3, 0.59, 0.11));
  // The loaded colour itself, with only a little of the bristles' own relief and a wet edge of light.
  vec3 paint = uPaint * (0.7 + 0.42 * smoothstep(0.2, 0.75, l)) + 0.2 * smoothstep(0.1, 0.0, abs(vUv.x - 0.36)) * smoothstep(uEdge, 0.02, v);
  gl_FragColor = vec4(mix(c.rgb, paint, wet), a);
}
`;

export function toolMaterial(map: THREE.Texture, wet: number): THREE.ShaderMaterial {
  return pictureMaterial(toolFrag, { uMap: { value: map }, uPaint: { value: new THREE.Vector3(1, 1, 1) }, uWet: { value: 0 }, uEdge: { value: wet }, uFade: { value: 1 } });
}

// ---------------------------------------------------------------- cloth
export function clothMaterial(map: THREE.Texture): THREE.ShaderMaterial {
  return pictureMaterial(/* glsl */ `
precision highp float;
uniform sampler2D uMap;
uniform float uFade;
varying vec2 vUv;
void main() { vec4 c = texture2D(uMap, vUv); gl_FragColor = vec4(c.rgb, c.a * uFade); }
`, { uMap: { value: map }, uFade: { value: 1 } });
}

// ---------------------------------------------------------------- tubes
export const TUBE_L = 0.98;
export const TUBE_W = (TUBE_L * 268) / 486;
/** The mouth of the open tube, measured from its cap end (share of the length). */
export const MOUTH = 0.05;

const tubeFrag = /* glsl */ `
precision highp float;
uniform sampler2D uMap;
uniform vec3 uPaint;
uniform float uOpen;
uniform float uSqueeze;
varying vec2 vUv;
void main() {
  float v = 1.0 - vUv.y;
  // A squeezed tube gives in the middle of its metal.
  float dent = exp(-pow((v - 0.66) / 0.2, 2.0)) * uSqueeze;
  float x = (vUv.x - 0.5) / (1.0 - dent) + 0.5;
  vec4 c = x < 0.0 || x > 1.0 ? vec4(0.0) : texture2D(uMap, vec2(x, vUv.y));
  c.rgb *= 1.0 - dent * 0.9 * smoothstep(0.0, 0.5, x - 0.35);
  // Cap off: the threaded neck, with the paint in its mouth.
  float d = (x - 0.5) / 0.088, aa = fwidth(d);
  float neck = smoothstep(1.0 + aa, 1.0 - aa, abs(d)) * smoothstep(${MOUTH.toFixed(3)}, ${(MOUTH + 0.006).toFixed(3)}, v) * step(v, 0.16);
  float thread = 0.5 + 0.5 * sin((v - ${MOUTH.toFixed(3)} + d * 0.004) * 330.0);
  vec3 metal = vec3(0.86, 0.85, 0.82) * (0.42 + 0.62 * exp(-pow((d + 0.35) / 0.42, 2.0))) * (0.72 + 0.34 * thread);
  metal = mix(metal, uPaint * (0.86 + 0.24 * exp(-pow((d + 0.3) / 0.4, 2.0))), smoothstep(${(MOUTH + 0.026).toFixed(3)}, ${(MOUTH + 0.016).toFixed(3)}, v));
  float top = smoothstep(0.136, 0.128, v) * uOpen;
  vec4 o = vec4(mix(c.rgb, metal, top), mix(c.a, neck, top));
  if (o.a < 0.01) discard;
  gl_FragColor = o;
}
`;

const drawn = new Map<number, HTMLCanvasElement>();

/** A pigment straight from its tube, 0-1. */
export const pigmentRgb = (id: number): readonly number[] => mixCached(Array.from({ length: PIGMENTS.length }, (_, i) => (i === id ? 1 : 0))).rgb;

/** The kit's tube with its painted parts in the pigment's colour and its name on the label. Drawn once. */
function tubePicture(id: number, kit: HTMLImageElement): HTMLCanvasElement {
  const known = drawn.get(id);
  if (known) return known;
  const w = kit.width / 2, h = kit.height, c = document.createElement('canvas');
  c.width = kit.width;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(kit, 0, 0);
  const im = g.getImageData(0, 0, w, h), d = im.data, mask = g.getImageData(w, 0, w, h).data, rgb = pigmentRgb(id).map((v) => v * 255);
  for (let i = 0; i < d.length; i += 4) {
    const m = mask[i] / 255;
    if (!m) continue;
    // 128 is the plain colour; the relief is kept gentle, and a dark colour still shows its light.
    const k = d[i] / 128, light = Math.max(0, k - 1) * 46, s = 0.45 + 0.55 * k;
    for (let ch = 0; ch < 3; ch++) d[i + ch] = d[i + ch] * (1 - m) + (rgb[ch] * Math.min(s, 1.12) + light) * m;
  }
  c.width = w;
  g.putImageData(im, 0, 0);
  // One short word, read without turning the head.
  const name = PIGMENTS[id].short;
  g.fillStyle = '#33210F';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  let size = 66;
  const font = () => (g.font = `800 ${size}px "Nunito Variable", system-ui, sans-serif`);
  font();
  while (g.measureText(name).width > 172 && --size > 30) font();
  g.fillText(name, w / 2, 238);
  // Drawn again next time if its letters had not arrived yet.
  if (document.fonts?.check?.(g.font) !== false) drawn.set(id, c);
  return c;
}

export function tubeMaterial(id: number, kit: HTMLImageElement): THREE.ShaderMaterial {
  const t = new THREE.CanvasTexture(tubePicture(id, kit));
  t.anisotropy = 4;
  return pictureMaterial(tubeFrag, { uMap: { value: t }, uPaint: { value: new THREE.Vector3(...pigmentRgb(id)) }, uOpen: { value: 0 }, uSqueeze: { value: 0 } });
}

/** A picture lying on the table, its origin on the line `v` (share of its length from the top). */
export function flat(w: number, d: number, v: number): THREE.PlaneGeometry {
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(-Math.PI / 2);
  g.translate(0, 0, d / 2 - v * d);
  return g;
}
