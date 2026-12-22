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
  // Thick paint ribbon: rounded shading across it (darker flanks), slow folds sliding
  // down it, and a satin highlight from the window on its left side.
  float folds = ph_noise(vec3(vUv.x * 3.0, y * 5.0 - uTime * 5.0, 0.0));
  vec3 col = uColor * mix(0.66, 1.06, vEdge) * (0.94 + folds * 0.12);
  float sheen = smoothstep(0.7, 0.95, vEdge) * smoothstep(0.2, 0.42, vUv.x) * smoothstep(0.62, 0.45, vUv.x);
  col = mix(col, vec3(1.0, 0.97, 0.9), sheen * 0.32);
  // The neck at the lip is a touch lighter (paint stretching as it leaves the jar).
  col = mix(col, col * 1.12 + 0.02, smoothstep(0.12, 0.0, y));
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;
