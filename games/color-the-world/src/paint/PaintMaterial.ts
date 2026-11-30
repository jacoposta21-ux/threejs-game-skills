// Shader patches that blend between the monochrome and restored look.
import * as THREE from 'three';

export const sharedPaintUniforms = {
  uPaintAtlas: { value: null as THREE.Texture | null },
  uTime: { value: 0 },
  uNight: { value: 0 },
  uPalette: { value: 0 }, // 0 = default, 1..3 alternative palettes (post-game)
  uForceColor: { value: 0 }, // photo/debug: show everything restored
};

const PALETTE_GLSL = /* glsl */ `
vec3 ctwPalette(vec3 c) {
  if (uPalette < 0.5) return c;
  if (uPalette < 1.5) return c.brg * 0.92 + 0.06;              // Candy
  if (uPalette < 2.5) return mix(c, vec3(c.r * 1.08, c.g * 0.85, c.b * 0.65), 0.75); // Sunset
  return mix(vec3(dot(c, vec3(0.3,0.59,0.11))), c, 1.55);       // Vivid
}
vec3 ctwGrey(vec3 c) {
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  return vec3(0.2 + l * 0.56) * vec3(0.955, 0.965, 1.0);
}
float ctwHash(vec3 p) {
  return fract(sin(dot(floor(p), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
}
`;

/** Material for merged static paintable geometry (atlas mask). */
export function createSurfaceMaterial(districtGlow: { value: number }): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.86, metalness: 0.0, flatShading: true });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, sharedPaintUniforms, { uGlow: districtGlow });
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec4 aCol;
attribute vec2 aMask;
varying vec3 vCol;
varying float vGlow;
varying vec2 vMaskUv;
varying vec3 vWPos;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vCol = aCol.rgb;
vGlow = aCol.a;
vMaskUv = aMask;
vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uPaintAtlas;
uniform float uTime;
uniform float uNight;
uniform float uPalette;
uniform float uForceColor;
uniform float uGlow;
varying vec3 vCol;
varying float vGlow;
varying vec2 vMaskUv;
varying vec3 vWPos;
${PALETTE_GLSL}`,
      )
      .replace(
        '#include <color_fragment>',
        `float ctwMask = max(texture2D(uPaintAtlas, vMaskUv).r, uForceColor);
float ctwN = ctwHash(vWPos * 7.0) - 0.5;
float ctwPaint = smoothstep(0.40, 0.62, ctwMask + ctwN * 0.08);
vec3 ctwRestored = ctwPalette(vCol);
float ctwWet = smoothstep(0.30, 0.52, ctwMask) * (1.0 - smoothstep(0.6, 0.95, ctwMask));
vec3 ctwColor = mix(ctwGrey(vCol), ctwRestored, ctwPaint) + ctwRestored * ctwWet * 0.22;
diffuseColor.rgb *= ctwColor;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
totalEmissiveRadiance += ctwRestored * vGlow * uNight * uGlow * ctwPaint * 1.6;`,
      );
  };
  mat.customProgramCacheKey = () => 'ctw-surface';
  return mat;
}

/** Material for instanced simple restorables (trees, props). Progress reveals bottom-up. */
export function createRestorableMaterial(minY: number, maxY: number, opts: { wind?: number; roughness?: number } = {}): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: opts.roughness ?? 0.9, metalness: 0, flatShading: true });
  const wind = opts.wind ?? 0;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, sharedPaintUniforms, {
      uMinY: { value: minY },
      uMaxY: { value: maxY },
      uWind: { value: wind },
    });
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime;
uniform float uMinY;
uniform float uMaxY;
uniform float uWind;
attribute vec3 aCol;
attribute vec3 aTint;
attribute float aRestore;
varying vec3 vCol;
varying float vRestore;
varying float vH;
varying vec3 vWPos;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vH = clamp((position.y - uMinY) / max(0.001, uMaxY - uMinY), 0.0, 1.0);
vCol = aCol * aTint;
vRestore = aRestore;
#ifdef USE_INSTANCING
vec3 ctwBase = instanceMatrix[3].xyz;
#else
vec3 ctwBase = vec3(0.0);
#endif
float ctwSway = uWind * vH * vH * (0.4 + 0.6 * aRestore);
transformed.x += sin(uTime * 1.3 + ctwBase.x * 0.37 + ctwBase.z * 0.21) * ctwSway;
transformed.z += cos(uTime * 1.1 + ctwBase.z * 0.29) * ctwSway * 0.6;
vWPos = ctwBase + transformed;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uPalette;
uniform float uForceColor;
uniform float uTime;
varying vec3 vCol;
varying float vRestore;
varying float vH;
varying vec3 vWPos;
${PALETTE_GLSL}`,
      )
      .replace(
        '#include <color_fragment>',
        `float ctwN = ctwHash(vWPos * 5.0) - 0.5;
float ctwR = max(vRestore, uForceColor);
float ctwLine = ctwR * 1.16 - 0.08 + ctwN * 0.07;
float ctwPaint = ctwR >= 0.999 ? 1.0 : smoothstep(vH - 0.03, vH + 0.03, ctwLine);
vec3 ctwRestored = ctwPalette(vCol);
float ctwWet = (1.0 - smoothstep(0.0, 0.07, abs(vH - ctwLine))) * step(0.01, ctwR) * step(ctwR, 0.99);
vec3 ctwColor = mix(ctwGrey(vCol), ctwRestored, ctwPaint) + ctwRestored * ctwWet * 0.45;
diffuseColor.rgb *= ctwColor;`,
      );
  };
  mat.customProgramCacheKey = () => `ctw-restorable-${wind > 0 ? 'w' : 's'}`;
  return mat;
}
