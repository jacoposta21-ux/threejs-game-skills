/**
 * Studio glass: fresnel-weighted transparency, a reflection of the softbox and
 * the room's own walls (so glass reads correctly on ivory as well as charcoal),
 * crisp vertical highlights and printed measurement marks. No transmission pass
 * and no environment textures, so it stays cheap on mobile.
 */
export const glassVertex = /* glsl */ `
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

export const glassFragment = /* glsl */ `
uniform vec3 uTint;
uniform float uOpacity;
uniform float uBack;        // 1 for the far (inner) wall pass
uniform float uMarks[16];
uniform int uMarkCount;
uniform float uMarkAlpha;
uniform vec3 uMarkColor;
uniform float uFrost;
uniform float uSmoke;
uniform vec3 uGlow;
uniform float uGlowAmt;
uniform float uTopY;
uniform vec3 uWall;
uniform vec3 uWallLow;
uniform float uDark;
uniform float uBase;
varying vec3 vLocal;
varying vec3 vViewNormal;
varying vec3 vViewPos;

vec3 studio(vec3 r) {
  // Room behind the camera: table below, wall at the horizon, softbox overhead, window strip at the side.
  vec3 c = mix(uWallLow * 0.72, uWall, smoothstep(-0.35, 0.3, r.y));
  c = mix(c, vec3(1.0), smoothstep(0.62, 0.9, r.y) * 0.85);
  // The arched window (warm daylight) on the left of the room.
  c = mix(c, vec3(1.0, 0.93, 0.78), smoothstep(0.72, 0.95, -r.x) * smoothstep(-0.2, 0.4, r.y) * 0.75);
  return c;
}

void main() {
  vec3 n = normalize(vViewNormal);
  if (uBack > 0.5) n = -n;
  vec3 v = normalize(-vViewPos);
  float ndv = clamp(abs(dot(n, v)), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 2.2);

  vec3 refl = studio(reflect(-v, n));
  // Grazing angles see the darker table and room: this is what outlines clear glass on a light backdrop.
  vec3 edge = mix(uWallLow * mix(0.5, 1.6, uDark), refl, 0.25);
  vec3 col = mix(refl, edge, smoothstep(0.3, 1.0, fres));
  col = mix(col, uTint * col, 0.6);
  float alpha = uOpacity * (0.3 + 0.7 * fres) + fres * mix(0.5, 0.36, uDark);
  // Wall thickness: seen edge-on near the silhouette the glass turns a faint green and denser.
  float wallEdge = smoothstep(0.55, 0.95, fres);
  col = mix(col, vec3(0.78, 0.9, 0.84), wallEdge * 0.35);
  alpha += wallEdge * 0.08;
  // Heavy glass floor: a thick, slightly green slab under the contents.
  float floorGlass = 1.0 - smoothstep(uBase * 0.85, uBase + 0.01, vLocal.y);
  col = mix(col, vec3(0.8, 0.92, 0.86), floorGlass * 0.55);
  alpha += floorGlass * (0.22 + 0.25 * fres);

  if (uBack < 0.5) {
    // Vertical highlight streaks (reflections of tall softboxes).
    float nx = n.x;
    // Soft window reflection on the left shoulder, thin crisp glint on the right.
    float s1 = smoothstep(0.42, 0.6, -nx) * smoothstep(0.9, 0.7, -nx);
    float s2 = smoothstep(0.30, 0.33, nx) * smoothstep(0.40, 0.35, nx);
    float topFade = smoothstep(uTopY, uTopY - 0.22, vLocal.y) * smoothstep(0.02, 0.32, vLocal.y);
    col = mix(col, vec3(1.0, 0.97, 0.9), clamp((s1 * 0.75 + s2 * 0.6) * topFade, 0.0, 1.0));
    alpha += (s1 * 0.38 + s2 * 0.3) * topFade;

    // Printed measurement marks on the left-front face.
    float ang = atan(vLocal.z, vLocal.x);
    float window = smoothstep(2.25, 2.05, abs(ang - 2.3));
    for (int i = 0; i < 16; i++) {
      if (i >= uMarkCount) break;
      float isMajor = mod(float(i + 1), 3.0) < 0.5 ? 1.0 : 0.0;
      float w = mix(0.006, 0.0095, isMajor);
      float len = mix(0.5, 1.0, isMajor);
      float line = 1.0 - smoothstep(w * 0.4, w, abs(vLocal.y - uMarks[i]));
      float span = smoothstep(2.3 - 0.35 * len, 2.3 - 0.33 * len, ang) * smoothstep(2.3 + 0.35 * len, 2.3 + 0.33 * len, ang);
      line *= span * window;
      col = mix(col, uMarkColor, line);
      alpha = max(alpha, line * uMarkAlpha);
    }
  }

  // Frosted / smoked glass.
  col = mix(col, mix(uWall, vec3(1.0), 0.5), uFrost * 0.4);
  alpha += uFrost * 0.14;
  col = mix(col, vec3(0.22, 0.21, 0.2), uSmoke * 0.55);
  alpha += uSmoke * 0.1;
  // Selection / hint tint on the silhouette rim (normal blending, no bloom).
  col = mix(col, uGlow, clamp(uGlowAmt * fres * 1.6, 0.0, 0.85));
  alpha += uGlowAmt * fres * 0.5;

  if (uBack > 0.5) alpha *= 0.5;
  gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.92));
  #include <colorspace_fragment>
}
`;

/** Soft outline used for selection and hints: a thin tinted rim, never additive glow. */
export const haloFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uAmount;
uniform float uTime;
varying vec3 vLocal;
varying vec3 vViewNormal;
varying vec3 vViewPos;
void main() {
  vec3 n = normalize(vViewNormal);
  vec3 v = normalize(-vViewPos);
  float fres = pow(1.0 - clamp(abs(dot(n, v)), 0.0, 1.0), 3.0);
  float pulse = 0.88 + 0.12 * sin(uTime * 3.0);
  float a = fres * uAmount * pulse * 0.55;
  gl_FragColor = vec4(uColor, a);
  #include <colorspace_fragment>
}
`;
