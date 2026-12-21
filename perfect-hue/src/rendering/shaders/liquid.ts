import { NOISE_GLSL } from './noise';

/**
 * Liquid: the tube's inner volume, clipped in the fragment shader by a plane that
 * stays horizontal in world space (passed in tube-local coordinates). Front faces
 * below the plane render the body; back faces seen through the clipped top render
 * as the liquid surface, with a ray–plane intersection giving a meniscus ring and
 * ripples. Colour changes are animated with a swirling noise front that blends
 * the previous mixture into the new one, plus a streak of incoming colour.
 */
export const liquidVertex = /* glsl */ `
varying vec3 vLocal;
varying vec3 vViewNormal;
varying vec3 vViewPos;
void main() {
  vLocal = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewPos = mv.xyz;
  vViewNormal = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mv;
}
`;

export const liquidFragment = /* glsl */ `
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform vec3 uInflowColor;
uniform float uMix;       // 0 = old colour, 1 = new colour fully blended
uniform float uInflow;    // incoming-stream streak strength
uniform float uSwirl;     // swirl motion strength
uniform float uTime;
uniform vec4 uPlane;      // xyz = world-up in local coords, w = plane offset
uniform float uRadius;
uniform vec3 uCamLocal;   // camera position in tube-local space
uniform float uRipple;
uniform float uDetail;    // 0 low quality, 1 high
uniform float uEmpty;
varying vec3 vLocal;
varying vec3 vViewNormal;
varying vec3 vViewPos;
${NOISE_GLSL}

vec3 mixColor(vec3 p) {
  float ang = atan(p.z, p.x);
  float swirl = ph_fbm(vec3(cos(ang) * 1.3 + p.y * 2.2 + uTime * 0.6 * uSwirl, sin(ang) * 1.3 - uTime * 0.35, p.y * 3.0 - uTime * 0.8 * uSwirl));
  // Front of the new colour sweeps down from the surface while noise curls it.
  float depthFromTop = clamp((uPlane.w - dot(p, uPlane.xyz)) / max(0.15, uPlane.w), 0.0, 1.0);
  float front = uMix * 1.6 - depthFromTop * 0.6 - 0.2 + (swirl - 0.5) * 0.9 * (1.0 - uMix);
  float k = smoothstep(-0.05, 0.25, front);
  vec3 c = mix(uColorA, uColorB, k);
  // Incoming streak: a curling ribbon of the poured colour around the entry point.
  float ribbon = smoothstep(0.55, 0.9, ph_fbm(vec3(ang * 1.6 + uTime * 2.2, p.y * 5.0 + uTime * 3.5, 0.5)));
  float nearTop = smoothstep(0.75, 0.0, depthFromTop);
  c = mix(c, uInflowColor, clamp(uInflow * ribbon * (0.35 + 0.65 * nearTop), 0.0, 0.85));
  return c;
}

void main() {
  float wave = (sin(vLocal.x * 14.0 + uTime * 3.1) * 0.5 + sin(vLocal.z * 11.0 - uTime * 2.3) * 0.5) * 0.006 * (0.4 + uRipple);
  float h = dot(vLocal, uPlane.xyz) - uPlane.w;
  if (h > wave || uEmpty > 0.5) discard;

  vec3 n = normalize(vViewNormal);
  vec3 v = normalize(-vViewPos);
  vec3 col;
  if (gl_FrontFacing) {
    col = mixColor(vLocal);
    // Volume shading: thicker centre richer, thin edges lighter and slightly translucent.
    float facing = clamp(abs(dot(n, v)), 0.0, 1.0);
    float edge = 1.0 - facing;
    col *= mix(0.86, 1.04, facing);
    col = mix(col, col * col * 1.15 + vec3(0.02), edge * 0.35);
    // Depth gradient: slightly darker near the bottom.
    float y = clamp(vLocal.y / max(0.2, uPlane.w), 0.0, 1.0);
    col *= mix(0.82, 1.0, smoothstep(0.0, 0.6, y));
    // Gentle internal caustic movement.
    float ca = ph_noise(vec3(vLocal.x * 6.0, vLocal.y * 5.0 - uTime * 0.7, vLocal.z * 6.0 + uTime * 0.3));
    col *= 1.0 + (ca - 0.5) * 0.12 * uDetail;
    // Glossy vertical highlights (stylised reflections of a softbox).
    float nx = n.x;
    float spec = smoothstep(0.62, 0.7, -nx) * smoothstep(0.88, 0.76, -nx);
    float spec2 = smoothstep(0.42, 0.46, nx) * smoothstep(0.52, 0.47, nx);
    col += vec3(1.0) * (spec * 0.28 + spec2 * 0.12);
    // Bright band just under the surface (light transmitted through the meniscus).
    float underSurface = smoothstep(-0.06, 0.0, h);
    col = mix(col, col * 1.25 + 0.05, underSurface * 0.5);
  } else {
    // Surface: intersect the view ray with the fill plane for meniscus + ripples.
    vec3 ro = uCamLocal;
    vec3 rd = normalize(vLocal - uCamLocal);
    float denom = dot(rd, uPlane.xyz);
    float t = abs(denom) > 1e-4 ? (uPlane.w - dot(ro, uPlane.xyz)) / denom : 0.0;
    vec3 s = ro + rd * t;
    // Distance from the tube axis within the plane.
    vec3 axisPoint = vec3(0.0, s.y, 0.0);
    float r = length(s.xz) / max(0.01, uRadius);
    vec3 base = mixColor(s);
    col = mix(base, vec3(1.0), 0.16) * 1.08;
    float men = smoothstep(0.72, 1.0, r);
    col = mix(col, mix(base, vec3(1.0), 0.55), men * 0.7);
    float rip = sin(r * 22.0 - uTime * 7.0) * 0.5 + 0.5;
    col += rip * 0.06 * uRipple * (1.0 - r);
    // Soft specular glint on the surface.
    col += vec3(1.0) * smoothstep(0.35, 0.0, length(s.xz - vec2(-0.35, -0.2) * uRadius) / max(0.01, uRadius)) * 0.25;
  }
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;
