import { NOISE_GLSL } from './noise';

/** Pour stream: a thin cylinder whose top is pinned to the lip and bottom to the surface. */
export const streamVertex = /* glsl */ `
uniform float uTime;
uniform float uWidth;
uniform float uHead;   // 0..1: how far the stream front has travelled
uniform float uTail;   // 0..1: where the detached tail is
uniform float uFlow;   // thickness of the flow (swells mid-pour, thins at the end)
varying vec2 vUv;
varying float vEdge;
void main() {
  vUv = uv;
  vec3 p = position;
  float y = 1.0 - uv.y; // 0 at top (lip), 1 at bottom
  // Stream narrows as it falls and wobbles slightly.
  float width = uWidth * uFlow * mix(1.15, 0.7, y) * (1.0 + 0.1 * sin(uTime * 23.0 + y * 18.0) + 0.06 * sin(uTime * 41.0 - y * 31.0));
  p.xz *= width;
  vEdge = 1.0 - abs(normal.x);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

export const streamFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uHead;
uniform float uTail;
varying vec2 vUv;
varying float vEdge;
${NOISE_GLSL}
void main() {
  float y = 1.0 - vUv.y;
  if (y > uHead || y < uTail) discard;
  float flow = ph_noise(vec3(vUv.x * 6.0, y * 8.0 - uTime * 9.0, 0.0));
  vec3 col = uColor * (0.9 + flow * 0.25);
  // Core highlight running down the stream.
  float core = smoothstep(0.35, 0.5, vUv.x) * smoothstep(0.65, 0.5, vUv.x);
  col += vec3(1.0) * core * 0.18;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;
