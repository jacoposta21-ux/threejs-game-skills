import { NOISE_GLSL } from './noise';

/** Full-screen theme gradient with soft light pools and gentle grain. */
export const backgroundVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.9999, 1.0);
}
`;

export const backgroundFragment = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uBottom;
uniform vec3 uGlowA;
uniform vec3 uGlowB;
uniform float uTime;
uniform float uAspect;
uniform float uPattern;
varying vec2 vUv;
${NOISE_GLSL}
void main() {
  vec2 uv = vUv;
  vec3 col = mix(uBottom, uTop, smoothstep(0.0, 1.0, uv.y));
  vec2 p = vec2((uv.x - 0.5) * uAspect, uv.y - 0.5);
  float g1 = exp(-dot(p - vec2(-0.35 * uAspect, 0.25), p - vec2(-0.35 * uAspect, 0.25)) * 3.0);
  float g2 = exp(-dot(p - vec2(0.4 * uAspect, -0.2), p - vec2(0.4 * uAspect, -0.2)) * 2.5);
  col += uGlowA * g1 * (0.85 + 0.15 * sin(uTime * 0.3));
  col += uGlowB * g2 * (0.85 + 0.15 * cos(uTime * 0.23));
  // Soft caustic-like haze.
  float n = ph_fbm(vec3(p * 2.2, uTime * 0.04));
  col += (n - 0.5) * 0.04 * uPattern;
  // Vignette.
  float vig = smoothstep(1.25, 0.35, length(p * vec2(0.8, 1.0)));
  col *= mix(0.72, 1.0, vig);
  // Dither to avoid banding.
  col += (ph_hash(vec3(gl_FragCoord.xy, uTime)) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;
