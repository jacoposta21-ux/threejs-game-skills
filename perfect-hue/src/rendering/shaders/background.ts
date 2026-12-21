import { NOISE_GLSL } from './noise';

/**
 * Studio backdrop: a seamless paper sweep lit by a large overhead softbox.
 * Static (no time uniform) so it costs one cheap full-screen pass.
 */
export const backgroundVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.9999, 1.0);
}
`;

export const backgroundFragment = /* glsl */ `
uniform vec3 uWall;
uniform vec3 uWallLow;
uniform float uAspect;
uniform float uDark;
uniform float uHorizon;   // screen-space y of the work surface (0..1)
varying vec2 vUv;
${NOISE_GLSL}
void main() {
  vec2 uv = vUv;
  // Paper sweep: wall colour above, slightly deeper tone where it curves into the table.
  float sweep = smoothstep(uHorizon - 0.18, uHorizon + 0.42, uv.y);
  vec3 col = mix(uWallLow, uWall, sweep);
  // Softbox pool: broad and gentle, a little left of centre.
  vec2 p = vec2((uv.x - 0.44) * uAspect, uv.y - 0.78);
  float pool = exp(-dot(p, p) * 1.15);
  col *= 1.0 + pool * mix(0.06, 0.1, uDark);
  // Very soft vignette (photographic falloff, not a dark frame).
  vec2 q = vec2((uv.x - 0.5) * uAspect * 0.75, uv.y - 0.55);
  col *= mix(mix(0.9, 0.78, uDark), 1.0, smoothstep(1.35, 0.25, length(q)));
  // Fine paper grain + dither against banding.
  float g = ph_hash(vec3(floor(gl_FragCoord.xy * 0.75), 3.0));
  col += (g - 0.5) * mix(0.018, 0.012, uDark);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;
