/**
 * Stylised glass: fresnel-weighted transparency, a procedural studio reflection,
 * crisp vertical highlight streaks, and measurement marks — no transmission pass,
 * no env textures, so it stays cheap on mobile while reading as thick glass.
 */
export const glassVertex = /* glsl */ `
varying vec3 vLocal;
varying vec3 vViewNormal;
varying vec3 vViewPos;
varying vec3 vWorldNormal;
void main() {
  vLocal = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewPos = mv.xyz;
  vViewNormal = normalize(normalMatrix * normal);
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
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
uniform float uFrost;
uniform float uIridescence;
uniform vec3 uGlow;
uniform float uGlowAmt;
uniform float uTopY;
varying vec3 vLocal;
varying vec3 vViewNormal;
varying vec3 vViewPos;
varying vec3 vWorldNormal;

vec3 studio(vec3 r) {
  // Soft overhead softbox + horizon band + dark floor.
  float y = r.y;
  vec3 c = mix(vec3(0.05, 0.05, 0.09), vec3(0.35, 0.36, 0.48), smoothstep(-0.2, 0.6, y));
  c += vec3(1.0) * smoothstep(0.75, 0.95, y) * 0.9;
  c += vec3(0.7, 0.75, 1.0) * smoothstep(0.08, 0.0, abs(y - 0.12)) * 0.25;
  return c;
}

void main() {
  vec3 n = normalize(vViewNormal);
  if (uBack > 0.5) n = -n;
  vec3 v = normalize(-vViewPos);
  float ndv = clamp(abs(dot(n, v)), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 2.4);

  vec3 r = reflect(-v, n);
  vec3 refl = studio(r);
  vec3 col = mix(uTint, refl, 0.55 + 0.4 * fres);
  float alpha = uOpacity * (0.35 + 0.65 * fres) + fres * 0.45;

  // Vertical highlight streaks (front wall only).
  if (uBack < 0.5) {
    float nx = n.x;
    float s1 = smoothstep(0.5, 0.58, -nx) * smoothstep(0.86, 0.72, -nx);
    float s2 = smoothstep(0.30, 0.33, nx) * smoothstep(0.40, 0.35, nx);
    float topFade = smoothstep(uTopY, uTopY - 0.25, vLocal.y) * smoothstep(0.02, 0.35, vLocal.y);
    col += vec3(1.0) * (s1 * 0.85 + s2 * 0.45) * topFade;
    alpha += (s1 * 0.55 + s2 * 0.3) * topFade;

    // Measurement marks on the left-front face of the tube.
    float ang = atan(vLocal.z, vLocal.x);
    float window = smoothstep(2.25, 2.05, abs(ang - 2.3));
    for (int i = 0; i < 16; i++) {
      if (i >= uMarkCount) break;
      float isMajor = mod(float(i + 1), 3.0) < 0.5 ? 1.0 : 0.0;
      float w = mix(0.0075, 0.011, isMajor);
      float len = mix(0.55, 1.0, isMajor);
      float line = 1.0 - smoothstep(w * 0.4, w, abs(vLocal.y - uMarks[i]));
      float span = smoothstep(2.3 - 0.35 * len, 2.3 - 0.33 * len, ang) * smoothstep(2.3 + 0.35 * len, 2.3 + 0.33 * len, ang);
      line *= span * window;
      col = mix(col, vec3(1.0), line * 0.85);
      alpha = max(alpha, line * uMarkAlpha);
    }
  }

  // Frosted / iridescent glass styles.
  col = mix(col, vec3(0.85, 0.88, 0.95), uFrost * 0.35);
  alpha += uFrost * 0.12;
  if (uIridescence > 0.0) {
    vec3 irid = 0.5 + 0.5 * cos(6.2831 * (vec3(0.0, 0.33, 0.67) + fres * 1.4 + vLocal.y * 0.35));
    col = mix(col, irid, uIridescence * fres * 0.8);
  }
  // Selection / completion glow on the rim of the silhouette.
  col += uGlow * uGlowAmt * fres * 1.2;
  alpha += uGlowAmt * fres * 0.45;

  if (uBack > 0.5) alpha *= 0.55;
  gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.95));
  #include <colorspace_fragment>
}
`;

/** Additive outer halo used for selection and completed targets. */
export const haloFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uAmount;
uniform float uTime;
varying vec3 vLocal;
varying vec3 vViewNormal;
varying vec3 vViewPos;
varying vec3 vWorldNormal;
void main() {
  vec3 n = normalize(vViewNormal);
  vec3 v = normalize(-vViewPos);
  float fres = pow(1.0 - clamp(abs(dot(n, v)), 0.0, 1.0), 2.0);
  float pulse = 0.85 + 0.15 * sin(uTime * 4.0);
  float a = fres * uAmount * pulse;
  gl_FragColor = vec4(uColor * a, a);
  #include <colorspace_fragment>
}
`;
