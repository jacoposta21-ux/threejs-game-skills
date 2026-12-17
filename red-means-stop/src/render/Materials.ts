import * as THREE from 'three';

/** Procedural canvas textures and the shared materials of the miniature city. */

function canvasTex(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, srgb = true, repeat = true): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  draw(g, size);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

function rand(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function noise(g: CanvasRenderingContext2D, s: number, base: number, amp: number, dots: number, seed: number, dotSize = 1.5) {
  const r = rand(seed);
  g.fillStyle = `rgb(${base},${base},${base})`;
  g.fillRect(0, 0, s, s);
  for (let i = 0; i < dots; i++) {
    const v = base + (r() - 0.5) * 2 * amp;
    g.fillStyle = `rgba(${v | 0},${v | 0},${v | 0},${0.35 + r() * 0.5})`;
    const d = dotSize * (0.5 + r());
    g.fillRect(r() * s, r() * s, d, d);
  }
}

export interface CityMaterials {
  ground: THREE.MeshStandardMaterial;
  road: THREE.MeshStandardMaterial;
  marking: THREE.MeshStandardMaterial;
  sidewalk: THREE.MeshStandardMaterial;
  building: THREE.MeshStandardMaterial;
  props: THREE.MeshStandardMaterial;
  glow: THREE.MeshBasicMaterial;
  contactShadow: THREE.MeshBasicMaterial;
  water: THREE.MeshStandardMaterial;
  uniforms: {
    uNight: { value: number }; uWet: { value: number }; uTime: { value: number };
    uMask: { value: THREE.Texture | null }; uMaskRect: { value: THREE.Vector4 }; uViewDir: { value: THREE.Vector3 }; uCut: { value: number };
  };
  textures: THREE.Texture[];
  dispose(): void;
}

export const FACADE_STYLES = 6;

/** Facade atlas: one window bay per column (64 px wide), styles side by side. Alpha marks glass/frames. */
function facadeAtlas(): THREE.CanvasTexture {
  const W = 64, H = 64;
  const c = document.createElement('canvas');
  c.width = W * FACADE_STYLES;
  c.height = H;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, c.width, c.height);
  const glass = (x: number, y: number, w: number, h: number) => {
    const gr = g.createLinearGradient(x, y, x + w, y + h);
    gr.addColorStop(0, '#5f86a6');
    gr.addColorStop(0.45, '#2b4058');
    gr.addColorStop(0.55, '#3c5876');
    gr.addColorStop(1, '#1f2c3d');
    g.fillStyle = gr;
    g.fillRect(x, y, w, h);
  };
  const frame = (x: number, y: number, w: number, h: number, col = '#f4efe6', t = 3) => {
    g.fillStyle = col;
    g.fillRect(x - t, y - t, w + t * 2, t);
    g.fillRect(x - t, y + h, w + t * 2, t + 1);
    g.fillRect(x - t, y, t, h);
    g.fillRect(x + w, y, t, h);
  };
  // 0: residential window with sill and shutters
  {
    const o = 0;
    g.fillStyle = 'rgba(120,80,60,0.95)';
    g.fillRect(o + 10, 18, 7, 32);
    g.fillRect(o + 47, 18, 7, 32);
    glass(o + 19, 18, 26, 32);
    frame(o + 19, 18, 26, 32);
    g.fillStyle = '#f4efe6';
    g.fillRect(o + 31, 18, 2, 32);
    g.fillRect(o + 14, 52, 36, 3);
  }
  // 1: office curtain wall (full-width glass with mullions and spandrel)
  {
    const o = W;
    glass(o, 0, W, 50);
    g.fillStyle = 'rgba(215,222,228,1)';
    g.fillRect(o, 50, W, 14);
    g.fillStyle = 'rgba(180,190,200,1)';
    g.fillRect(o, 0, 3, 64);
    g.fillRect(o + 32, 0, 2, 50);
  }
  // 2: shopfront (ground floor): big glass, door, awning band handled by geometry
  {
    const o = W * 2;
    glass(o + 4, 14, 56, 46);
    frame(o + 4, 14, 56, 46, '#3a3a40', 3);
    g.fillStyle = 'rgba(255,236,190,0.9)';
    g.fillRect(o + 8, 40, 20, 3);
    g.fillRect(o + 36, 30, 18, 3);
  }
  // 3: industrial: small high ribbon windows + panel seams
  {
    const o = W * 3;
    g.fillStyle = 'rgba(0,0,0,0.12)';
    g.fillRect(o, 0, 2, 64);
    glass(o + 6, 8, 52, 12);
    frame(o + 6, 8, 52, 12, '#9aa0a6', 2);
  }
  // 4: tall narrow apartment window pair
  {
    const o = W * 4;
    glass(o + 12, 12, 16, 40);
    glass(o + 36, 12, 16, 40);
    frame(o + 12, 12, 16, 40, '#ece6da', 2);
    frame(o + 36, 12, 16, 40, '#ece6da', 2);
    g.fillStyle = 'rgba(60,60,66,1)';
    g.fillRect(o + 8, 52, 48, 4);
  }
  // 5: tropical/asian shophouse: window with AC unit
  {
    const o = W * 5;
    glass(o + 10, 14, 30, 30);
    frame(o + 10, 14, 30, 30, '#e8e0cf', 3);
    g.fillStyle = 'rgba(236,236,232,1)';
    g.fillRect(o + 44, 30, 14, 12);
    g.fillStyle = 'rgba(120,120,126,1)';
    g.fillRect(o + 46, 32, 10, 1);
    g.fillRect(o + 46, 35, 10, 1);
    g.fillRect(o + 46, 38, 10, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

export function radialTexture(inner = 'rgba(0,0,0,0.55)', outer = 'rgba(0,0,0,0)', size = 64): THREE.CanvasTexture {
  return canvasTex(size, (g, s) => {
    const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, inner);
    gr.addColorStop(0.55, inner.replace(/[\d.]+\)$/, (m) => `${parseFloat(m) * 0.6})`));
    gr.addColorStop(1, outer);
    g.fillStyle = gr;
    g.fillRect(0, 0, s, s);
  }, false, false);
}

export function createCityMaterials(): CityMaterials {
  const uniforms = {
    uNight: { value: 0 }, uWet: { value: 0 }, uTime: { value: 0 },
    uMask: { value: null as THREE.Texture | null }, uMaskRect: { value: new THREE.Vector4(0, 0, 1, 1) }, uViewDir: { value: new THREE.Vector3(0, -1, 0) }, uCut: { value: 0 },
  };
  const asphalt = canvasTex(256, (g, s) => {
    noise(g, s, 128, 40, 9000, 3, 1.4);
    const r = rand(9);
    g.strokeStyle = 'rgba(70,70,70,0.35)';
    g.lineWidth = 1;
    for (let i = 0; i < 6; i++) {
      g.beginPath();
      let x = r() * s, y = r() * s;
      g.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (r() - 0.5) * 30; y += (r() - 0.5) * 30; g.lineTo(x, y); }
      g.stroke();
    }
    g.fillStyle = 'rgba(40,40,40,0.08)';
    for (let i = 0; i < 10; i++) { g.beginPath(); g.ellipse(r() * s, r() * s, 10 + r() * 25, 6 + r() * 14, r() * 3, 0, 7); g.fill(); }
  });
  const paving = canvasTex(256, (g, s) => {
    noise(g, s, 200, 18, 3000, 5, 1.2);
    g.strokeStyle = 'rgba(90,90,90,0.45)';
    g.lineWidth = 2;
    const n = 4;
    for (let i = 0; i <= n; i++) {
      g.beginPath(); g.moveTo(0, (i * s) / n); g.lineTo(s, (i * s) / n); g.stroke();
      g.beginPath(); g.moveTo((i * s) / n, 0); g.lineTo((i * s) / n, s); g.stroke();
    }
  });
  const grass = canvasTex(256, (g, s) => {
    noise(g, s, 190, 50, 14000, 11, 2.2);
    const r = rand(12);
    for (let i = 0; i < 40; i++) {
      g.fillStyle = `rgba(255,255,255,${0.04 + r() * 0.06})`;
      g.beginPath(); g.ellipse(r() * s, r() * s, 8 + r() * 30, 6 + r() * 20, r() * 3, 0, 7); g.fill();
    }
  });
  const facade = facadeAtlas();
  const shadowTex = radialTexture('rgba(0,0,0,0.75)', 'rgba(0,0,0,0)', 64);
  const glowTex = radialTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)', 64);

  const ground = new THREE.MeshStandardMaterial({ vertexColors: true, map: grass, roughness: 0.96, metalness: 0 });
  const road = new THREE.MeshStandardMaterial({ vertexColors: true, map: asphalt, roughness: 0.88, metalness: 0 });
  road.onBeforeCompile = (sh) => {
    sh.uniforms.uWet = uniforms.uWet;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uWet;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.28, uWet);\n')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(1.0, 0.62, uWet);');
  };
  const marking = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.7, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const sidewalk = new THREE.MeshStandardMaterial({ vertexColors: true, map: paving, roughness: 0.9, metalness: 0 });
  const props = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.02 });
  const water = new THREE.MeshStandardMaterial({ color: 0x4f8fb0, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.9 });

  const building = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 });
  building.defines = { USE_UV: '' };
  building.onBeforeCompile = (sh) => {
    sh.uniforms.facadeMap = { value: facade };
    sh.uniforms.uNight = uniforms.uNight;
    sh.uniforms.uMask = uniforms.uMask;
    sh.uniforms.uMaskRect = uniforms.uMaskRect;
    sh.uniforms.uViewDir = uniforms.uViewDir;
    sh.uniforms.uCut = uniforms.uCut;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
varying vec3 vCutWP;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
vCutWP = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
// X-ray cutaway: upper floors that hide a road behind them become screen-door transparent.
if (uCut > 0.0 && vCutWP.y > 3.2) {
  vec3 cutG = vCutWP + uViewDir * (-vCutWP.y / uViewDir.y);
  vec2 cutUv = (cutG.xz - uMaskRect.xy) * uMaskRect.zw;
  float onRoad = texture2D(uMask, cutUv).r * step(0.0, cutUv.x) * step(cutUv.x, 1.0) * step(0.0, cutUv.y) * step(cutUv.y, 1.0);
  float ramp = smoothstep(3.2, 6.0, vCutWP.y);
  vec2 cq = mod(floor(gl_FragCoord.xy), 2.0);
  float pat = cq.x < 0.5 ? (cq.y < 0.5 ? 0.125 : 0.625) : (cq.y < 0.5 ? 0.875 : 0.375);
  if (smoothstep(0.2, 0.8, onRoad) * ramp * uCut * 0.8 > pat) discard;
}`)
      .replace('#include <common>', `#include <common>
varying vec3 vCutWP;
uniform sampler2D uMask;
uniform vec4 uMaskRect;
uniform vec3 uViewDir;
uniform float uCut;
uniform sampler2D facadeMap;
uniform float uNight;
float fhash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float facLit = 0.0;
float facMask = 0.0;
if (vUv.x >= 0.0) {
  float style = floor(vUv.x / 1000.0);
  vec2 local = vec2(vUv.x - style * 1000.0, vUv.y);
  vec2 cell = floor(local);
  vec2 f = fract(local);
  vec2 auv = vec2((style + f.x) / ${FACADE_STYLES.toFixed(1)}, f.y);
  vec2 gx = dFdx(local) / vec2(${FACADE_STYLES.toFixed(1)}, 1.0);
  vec2 gy = dFdy(local) / vec2(${FACADE_STYLES.toFixed(1)}, 1.0);
  vec4 fac = textureGrad(facadeMap, auv, gx, gy);
  diffuseColor.rgb = mix(diffuseColor.rgb, fac.rgb, fac.a);
  facMask = fac.a * smoothstep(0.03, 0.12, fac.b - fac.r);
  facLit = step(0.72, fhash(cell + floor(vUv.x / 1000.0) * 7.0)) * facMask;
}
`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.22, facMask);
`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += vec3(1.0, 0.7, 0.38) * facLit * smoothstep(0.5, 1.0, uNight) * 0.6;
diffuseColor.rgb *= 1.0 - 0.35 * uNight * facMask;
`);
  };

  const glow = new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true, toneMapped: false });
  const contactShadow = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 1, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const textures = [asphalt, paving, grass, facade, shadowTex, glowTex];
  const all = [ground, road, marking, sidewalk, building, props, glow, contactShadow, water];
  return {
    ground, road, marking, sidewalk, building, props, glow, contactShadow, water, uniforms, textures,
    dispose() {
      for (const m of all) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
