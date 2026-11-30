// Sky dome, animated ocean with shoreline foam, sun/hemisphere lights, clouds, day/night.
import * as THREE from 'three';
import type { Terrain } from './terrain';
import { WORLD_HALF } from './terrain';
import { mulberry32 } from '../util/math';

export class Environment {
  readonly sun = new THREE.DirectionalLight('#fff1dc', 2.6);
  readonly ambient = new THREE.AmbientLight('#ffffff', 0.25);
  readonly hemi = new THREE.HemisphereLight('#cfe6ff', '#d8cbb5', 1.15);
  readonly sky: THREE.Mesh;
  readonly ocean: THREE.Mesh;
  readonly clouds: THREE.InstancedMesh;
  readonly group = new THREE.Group();
  private skyUniforms = {
    uTop: { value: new THREE.Color('#5aa0e0') },
    uHorizon: { value: new THREE.Color('#dcebf5') },
    uSunDir: { value: new THREE.Vector3(0.4, 0.6, 0.2) },
    uSunColor: { value: new THREE.Color('#fff2d0') },
    uStars: { value: 0 },
  };
  readonly oceanUniforms = {
    uTime: { value: 0 },
    uHeight: { value: null as THREE.Texture | null },
    uColorAmt: { value: 0 },
    uNight: { value: 0 },
    uFogColor: { value: new THREE.Color() },
  };
  /** 0..1 day phase: 0.25 sunrise, 0.5 noon, 0.75 sunset */
  dayPhase = 0.36;
  night = 0;
  private cloudData: { x: number; z: number; y: number; s: number; v: number }[] = [];

  constructor(scene: THREE.Scene, terrain: Terrain, readonly shadowSize: number) {
    // Lights
    this.sun.castShadow = shadowSize > 0;
    if (shadowSize > 0) {
      this.sun.shadow.mapSize.set(shadowSize, shadowSize);
      const cam = this.sun.shadow.camera;
      cam.left = -70;
      cam.right = 70;
      cam.top = 70;
      cam.bottom = -70;
      cam.near = 1;
      cam.far = 400;
      this.sun.shadow.bias = -0.0006;
      this.sun.shadow.normalBias = 0.0;
    }
    this.group.add(this.sun, this.sun.target, this.hemi, this.ambient);

    // Sky
    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          vec4 p = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * p;
          gl_Position.z = gl_Position.w;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uStars;
        varying vec3 vDir;
        float hash(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,45.164)))*43758.5453); }
        void main() {
          float h = clamp(vDir.y, -0.2, 1.0);
          vec3 col = mix(uHorizon, uTop, pow(max(h, 0.0), 0.55));
          float sd = max(dot(normalize(vDir), normalize(uSunDir)), 0.0);
          col += uSunColor * (pow(sd, 900.0) * 3.0 + pow(sd, 12.0) * 0.35);
          if (uStars > 0.01 && h > 0.05) {
            vec3 cell = floor(vDir * 220.0);
            float s = step(0.996, hash(cell));
            col += vec3(s) * uStars * smoothstep(0.05, 0.3, h);
          }
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(900, 24, 12), skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.group.add(this.sky);

    // Ocean: height texture for depth tinting + foam
    const res = 256;
    const hdata = new Uint8Array(res * res);
    for (let z = 0; z < res; z++) {
      for (let x = 0; x < res; x++) {
        const wx = (x / (res - 1)) * WORLD_HALF * 2 - WORLD_HALF;
        const wz = (z / (res - 1)) * WORLD_HALF * 2 - WORLD_HALF;
        hdata[z * res + x] = Math.max(0, Math.min(255, Math.round((terrain.height(wx, wz) + 20) * 4)));
      }
    }
    const htex = new THREE.DataTexture(hdata, res, res, THREE.RedFormat, THREE.UnsignedByteType);
    htex.unpackAlignment = 1;
    htex.magFilter = THREE.LinearFilter;
    htex.minFilter = THREE.LinearFilter;
    htex.needsUpdate = true;
    this.oceanUniforms.uHeight.value = htex;
    const oceanGeo = new THREE.PlaneGeometry(1600, 1600, 160, 160);
    oceanGeo.rotateX(-Math.PI / 2);
    const oceanMat = new THREE.MeshStandardMaterial({ roughness: 0.25, metalness: 0.05, flatShading: true, transparent: false });
    oceanMat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.oceanUniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
uniform float uTime; varying vec3 vOW;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
vec3 wp0 = (modelMatrix * vec4(transformed, 1.0)).xyz;
float far = smoothstep(220.0, 420.0, length(wp0.xz));
transformed.y += (sin(wp0.x * 0.11 + uTime * 0.9) * 0.18 + cos(wp0.z * 0.09 + uTime * 0.7) * 0.18 + sin((wp0.x + wp0.z) * 0.23 + uTime * 1.7) * 0.07) * (1.0 - far * 0.6);
vOW = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
uniform float uTime; uniform sampler2D uHeight; uniform float uColorAmt; uniform float uNight; varying vec3 vOW;`)
        .replace('#include <color_fragment>', `
vec2 huv = (vOW.xz + ${WORLD_HALF.toFixed(1)}) / ${(WORLD_HALF * 2).toFixed(1)};
float th = (huv.x < 0.0 || huv.x > 1.0 || huv.y < 0.0 || huv.y > 1.0) ? -20.0 : texture2D(uHeight, huv).r * 63.75 - 20.0;
float depth = max(0.0, vOW.y - th);
vec3 shallow = vec3(0.32, 0.86, 0.82);
vec3 mid = vec3(0.13, 0.62, 0.78);
vec3 deep = vec3(0.07, 0.33, 0.58);
vec3 c = mix(shallow, mid, smoothstep(0.3, 3.0, depth));
c = mix(c, deep, smoothstep(3.0, 12.0, depth));
c = mix(vec3(0.93, 0.85, 0.62), c, smoothstep(0.0, 0.35, depth));
float l = dot(c, vec3(0.3, 0.59, 0.11));
vec3 grey = vec3(0.3 + l * 0.55) * vec3(0.95, 0.97, 1.0);
c = mix(grey, c, uColorAmt);
float foamLine = 1.0 - smoothstep(0.0, 0.9 + sin(uTime * 1.3 + vOW.x * 0.2) * 0.25, depth);
float foamN = fract(sin(dot(floor(vOW.xz * 1.6), vec2(12.9898, 78.233))) * 43758.5453);
float foam = foamLine * step(0.25, foamN + foamLine * 0.6);
c = mix(c, vec3(0.97, 0.99, 1.0), foam * 0.85);
diffuseColor.rgb = c;`);
    };
    this.ocean = new THREE.Mesh(oceanGeo, oceanMat);
    this.ocean.position.y = -0.15;
    this.ocean.receiveShadow = true;
    this.group.add(this.ocean);

    // Clouds
    const cloudGeo = new THREE.IcosahedronGeometry(1, 0);
    const cloudMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true, emissive: '#ffffff', emissiveIntensity: 0.25 });
    this.clouds = new THREE.InstancedMesh(cloudGeo, cloudMat, 90);
    const rnd = mulberry32(99);
    for (let i = 0; i < 30; i++) {
      const cx = (rnd() - 0.5) * 700, cz = (rnd() - 0.5) * 700, cy = 95 + rnd() * 40;
      const s = 8 + rnd() * 10;
      const v = 1.2 + rnd() * 1.4;
      for (let k = 0; k < 3; k++) {
        this.cloudData.push({ x: cx + (k - 1) * s * 1.1, z: cz + (rnd() - 0.5) * s, y: cy + (k === 1 ? s * 0.3 : 0), s: s * (k === 1 ? 1.2 : 0.85), v });
      }
    }
    this.clouds.frustumCulled = false;
    this.group.add(this.clouds);
    scene.add(this.group);
    scene.fog = new THREE.Fog('#dcebf5', 120, 520);
  }

  update(dt: number, t: number, playerPos: THREE.Vector3, scene: THREE.Scene, islandColor: number, timeScale: number): void {
    this.dayPhase = (this.dayPhase + (dt * timeScale) / 900) % 1; // 15 min day
    const ang = (this.dayPhase - 0.25) * Math.PI * 2; // 0 at sunrise
    const elev = Math.sin(ang);
    const sunDir = new THREE.Vector3(Math.cos(ang) * 0.8, Math.max(-0.4, elev), 0.35).normalize();
    this.night = THREE.MathUtils.smoothstep(-elev, -0.02, 0.22);
    const golden = Math.max(0, 1 - Math.abs(elev) / 0.32) * (1 - this.night);

    // light colours
    const dayCol = new THREE.Color('#fff4e0');
    const goldCol = new THREE.Color('#ffb070');
    const nightCol = new THREE.Color('#7f96d8');
    this.sun.color.copy(dayCol).lerp(goldCol, golden).lerp(nightCol, this.night);
    this.sun.intensity = THREE.MathUtils.lerp(2.3, 0.35, this.night) * (1 - golden * 0.25);
    const lightDir = this.night > 0.5 ? new THREE.Vector3(-sunDir.x, -sunDir.y, sunDir.z).normalize() : sunDir; // moon
    this.sun.position.copy(playerPos).addScaledVector(lightDir, 160);
    this.sun.target.position.copy(playerPos);
    this.hemi.intensity = THREE.MathUtils.lerp(1.05, 0.45, this.night);
    this.hemi.color.set('#cfe6ff').lerp(new THREE.Color('#3a4a7a'), this.night);

    const top = new THREE.Color('#4f98dd').lerp(new THREE.Color('#5a6fb0'), golden * 0.6).lerp(new THREE.Color('#0b1430'), this.night);
    const horizon = new THREE.Color('#d8ebf7').lerp(new THREE.Color('#ffc59a'), golden).lerp(new THREE.Color('#1c2a50'), this.night);
    // monochrome world: desaturate sky until restoration progresses
    const desat = 1 - Math.min(1, 0.35 + islandColor * 0.9);
    const lt = top.r * 0.3 + top.g * 0.59 + top.b * 0.11;
    const lh = horizon.r * 0.3 + horizon.g * 0.59 + horizon.b * 0.11;
    top.lerp(new THREE.Color(lt, lt, lt * 1.05), desat);
    horizon.lerp(new THREE.Color(lh, lh, lh * 1.03), desat);
    this.skyUniforms.uTop.value.copy(top);
    this.skyUniforms.uHorizon.value.copy(horizon);
    this.skyUniforms.uSunDir.value.copy(sunDir);
    this.skyUniforms.uSunColor.value.copy(this.sun.color);
    this.skyUniforms.uStars.value = this.night;
    this.sky.position.copy(playerPos);
    const fog = scene.fog as THREE.Fog;
    fog.color.copy(horizon);
    this.oceanUniforms.uTime.value = t;
    this.oceanUniforms.uColorAmt.value = Math.min(1, 0.2 + islandColor * 1.2);
    this.oceanUniforms.uNight.value = this.night;

    // clouds drift
    const m = new THREE.Matrix4();
    for (let i = 0; i < this.cloudData.length; i++) {
      const c = this.cloudData[i];
      c.x += c.v * dt;
      if (c.x > 420) c.x -= 840;
      m.compose(new THREE.Vector3(c.x, c.y, c.z), new THREE.Quaternion(), new THREE.Vector3(c.s, c.s * 0.45, c.s * 0.8));
      this.clouds.setMatrixAt(i, m);
    }
    this.clouds.count = this.cloudData.length;
    this.clouds.instanceMatrix.needsUpdate = true;
    (this.clouds.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.25 * (1 - this.night);
  }
}
