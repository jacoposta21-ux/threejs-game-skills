import * as THREE from 'three';

/**
 * Wet oil paint on the palette.
 *
 * A purpose-made shader instead of a general PBR material, for two reasons. The
 * colour of the paint is gameplay data: where the paint lies flat, the pixel is
 * exactly the colour the engine computed (no tone mapping, no environment tint),
 * and only the relief adds light and shade around it. And it is cheap: one sun,
 * one sky, and the reflection of the studio window, which is what makes thick
 * paint read as wet and creamy.
 *
 * The grid is sampled with a cubic B-spline (four bilinear taps), so ridges and
 * edges stay smooth however large the palette is on screen.
 */
const vert = /* glsl */ `
uniform sampler2D uHeight;
uniform vec2 uGrid;
uniform vec3 uSettle;
varying vec2 vUv;
varying vec3 vWorld;
void main() {
  // Paint that has just landed spreads a little and draws back.
  vec2 off = uv * uGrid - uSettle.xy;
  vUv = uv - off / uGrid * uSettle.z * exp(-dot(off, off) / 420.0);
  vec4 w = modelMatrix * vec4(position, 1.0);
  w.y += texture2D(uHeight, vUv).r * (1.0 - uSettle.z * 2.0 * exp(-dot(off, off) / 420.0));
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const frag = /* glsl */ `
precision highp float;
uniform sampler2D uColor;
uniform sampler2D uNormal;
uniform vec2 uGrid;
uniform vec3 uSun;
uniform sampler2D uImpasto;
uniform float uWiped;
varying vec2 vUv;
varying vec3 vWorld;

vec4 cubic(sampler2D t, vec2 uv) {
  vec2 p = uv * uGrid - 0.5;
  vec2 f = fract(p);
  p -= f;
  vec2 f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0;
  vec2 w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  vec2 w3 = f3 / 6.0;
  vec2 w2 = 1.0 - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3;
  vec2 a = (p - 0.5 + w1 / g0) / uGrid;
  vec2 b = (p + 1.5 + w3 / g1) / uGrid;
  return (texture2D(t, vec2(a.x, a.y)) * g0.x + texture2D(t, vec2(b.x, a.y)) * g1.x) * g0.y
       + (texture2D(t, vec2(a.x, b.y)) * g0.x + texture2D(t, vec2(b.x, b.y)) * g1.x) * g1.y;
}
vec3 toLin(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 toSrgb(vec3 c) { c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float box(vec2 p, vec2 c, vec2 h, float s) {
  vec2 d = abs(p - c) - h;
  return smoothstep(s, -s, d.x) * smoothstep(s, -s, d.y);
}

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
/** Paint standing towards the window from here, that is, the shadow it throws on the wood. */
float shade(vec2 off) { return smoothstep(0.25, 1.0, texture2D(uColor, vUv + off / uGrid).a); }
/** Steepness of the grooves the blade leaves at place s along its edge. */
float dgrooves(float s) { return cos(s * 57.0) * 28.0 + cos(s * 101.0 + 1.3) * 34.0 + cos(s * 163.0 + 0.4) * 30.0; }

void main() {
  if (vWorld.x < uWiped) discard;
  // Its own soft shadow down to the right: thick paint stands a little above the wood.
  float fall = 0.24 * shade(vec2(-1.2, 1.5)) + 0.16 * shade(vec2(-2.6, 3.2));
  // Bare wood (most of the palette): the four nearest cells hold no paint, so neither can the smooth edge.
  if (texture2D(uColor, vUv).a <= 0.0) {
    if (fall < 0.01) discard;
    gl_FragColor = vec4(0.16, 0.09, 0.045, fall);
    return;
  }
  vec4 c = cubic(uColor, vUv);
  vec2 g = vUv * uGrid;
  c.a -= (noise(g * 0.55) - 0.5) * 0.34 * (1.0 - smoothstep(0.7, 1.0, c.a));
  float aa = max(fwidth(c.a) * 0.9, 0.06);
  float a = smoothstep(0.3 - aa, 0.3 + aa, c.a);
  if (a < 0.01) {
    if (fall < 0.01) discard;
    gl_FragColor = vec4(0.16, 0.09, 0.045, fall);
    return;
  }
  vec4 m = cubic(uNormal, vUv);
  vec2 nt = m.xy * 2.0 - 1.0;
  vec3 n = vec3(nt.x, sqrt(max(0.05, 1.0 - dot(nt, nt))), nt.y * -1.0);
  // Fine relief, finer than the grid: grooves where the knife passed, folds where paint just landed.
  float comb = m.a * smoothstep(0.35, 0.9, c.a), body = (1.0 - comb) * smoothstep(0.6, 1.0, c.a);
  vec2 slope = vec2(0.0);
  float relief = 0.0;
  if (body > 0.02) {
    // The kit's impasto, turned and moved from place to place so that two dabs never look alike.
    relief = (texture2D(uImpasto, g / 46.0).r + texture2D(uImpasto, vec2(-g.y, g.x) / 29.0 + 0.37).r * 0.5 - 0.75) * body;
  }
  if (comb > 0.02) {
    vec2 e = 1.0 / uGrid;
    vec2 ds = vec2(cubic(uNormal, vUv + vec2(e.x, 0.0)).b - cubic(uNormal, vUv - vec2(e.x, 0.0)).b, cubic(uNormal, vUv + vec2(0.0, e.y)).b - cubic(uNormal, vUv - vec2(0.0, e.y)).b) * 0.5;
    // Where two strokes meet the place jumps: no grooves there.
    slope += ds * dgrooves(m.b) * 0.2 * comb * smoothstep(0.16, 0.08, length(ds));
  }
  slope = clamp(slope, -0.6, 0.6);
  n = normalize(n - vec3(slope.x, 0.0, -slope.y));
  vec3 V = normalize(cameraPosition - vWorld);
  // Light relative to flat paint, so flat paint keeps its exact colour.
  float sun = max(dot(n, uSun), 0.0) / uSun.y;
  float sky = 0.5 + 0.5 * n.y;
  float light = mix(sky, sun, 0.62);
  light = light < 1.0 ? light : 1.0 + (light - 1.0) * 0.55;
  // Mean 1: ridges catch the window, furrows keep the shade, the colour in between is the paint's own.
  light *= 1.0 + relief * (relief < 0.0 ? 1.05 : 0.7);
  // The thin rim of a smear lies a little in its own shade.
  light *= mix(0.86, 1.0, smoothstep(0.3, 0.75, c.a));
  vec3 col = toLin(c.rgb) * light;
  // Window with four panes, reflected by the wet surface.
  vec3 R = reflect(-V, n);
  float fres = 0.05 + 0.95 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
  if (R.y > 0.02) {
    vec2 q = R.xz / R.y;
    float win = box(q, vec2(-0.62, -0.95), vec2(0.17, 0.21), 0.05) + box(q, vec2(-0.2, -0.95), vec2(0.17, 0.21), 0.05)
              + box(q, vec2(-0.62, -1.46), vec2(0.17, 0.21), 0.05) + box(q, vec2(-0.2, -1.46), vec2(0.17, 0.21), 0.05);
    float glow = exp(-dot(q - vec2(-0.41, -1.2), q - vec2(-0.41, -1.2)) * 1.6);
    col += vec3(1.0, 0.96, 0.88) * (win * 0.34 + glow * 0.09) * (0.55 + fres * 3.0);
  }
  // Wet crests.
  col += vec3(1.0, 0.97, 0.9) * smoothstep(0.22, 0.5, relief) * 0.2;
  col += vec3(0.9, 0.93, 1.0) * fres * 0.12 * (1.0 - n.y);
  // Over its own shadow at the soft edge.
  float all = a + fall * (1.0 - a);
  gl_FragColor = vec4(mix(vec3(0.16, 0.09, 0.045), toSrgb(col), a / all), all);
}
`;

export function paintMaterial(color: THREE.Texture, normal: THREE.Texture, height: THREE.Texture, impasto: THREE.Texture, w: number, h: number, sun: THREE.Vector3): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    uniforms: {
      uColor: { value: color },
      uNormal: { value: normal },
      uHeight: { value: height },
      uImpasto: { value: impasto },
      uWiped: { value: -1e3 },
      uGrid: { value: new THREE.Vector2(w, h) },
      uSettle: { value: new THREE.Vector3() },
      uSun: { value: sun.clone().normalize() },
    },
    transparent: true,
    depthWrite: false,
  });
  m.toneMapped = false;
  return m;
}
