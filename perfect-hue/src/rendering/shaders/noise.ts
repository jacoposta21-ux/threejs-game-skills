/** Cheap value-noise helpers shared by shaders (no textures). */
export const NOISE_GLSL = /* glsl */ `
float ph_hash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float ph_noise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(ph_hash(i + vec3(0,0,0)), ph_hash(i + vec3(1,0,0)), f.x),
                 mix(ph_hash(i + vec3(0,1,0)), ph_hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(ph_hash(i + vec3(0,0,1)), ph_hash(i + vec3(1,0,1)), f.x),
                 mix(ph_hash(i + vec3(0,1,1)), ph_hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float ph_fbm(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) { v += a * ph_noise(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; }
  return v;
}
`;
