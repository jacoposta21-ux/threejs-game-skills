import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { lerp } from '../core/math';

export type TimeOfDay = 'day' | 'dusk' | 'night';

interface Preset {
  sunColor: number;
  sunIntensity: number;
  sunElev: number;
  sunAz: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  skyTop: string;
  skyBottom: string;
  exposure: number;
  night: number;
  env: number;
}

const PRESETS: Record<TimeOfDay, Preset> = {
  day: { sunColor: 0xfff1dc, sunIntensity: 2.6, sunElev: 0.95, sunAz: -0.75, hemiSky: 0xd4e8ff, hemiGround: 0x8f8466, hemiIntensity: 1.15, skyTop: '#a9d2ee', skyBottom: '#eef4ee', exposure: 1.0, night: 0, env: 0.55 },
  dusk: { sunColor: 0xff8a48, sunIntensity: 1.65, sunElev: 0.3, sunAz: -1.25, hemiSky: 0x7f74b0, hemiGround: 0x3e3340, hemiIntensity: 0.55, skyTop: '#3d3f82', skyBottom: '#f09460', exposure: 0.98, night: 0.55, env: 0.22 },
  // moonlit night: low blue key for form and shadows, dark ambient so windows, lamps and headlights carry the image
  night: { sunColor: 0x7f9cff, sunIntensity: 0.75, sunElev: 0.85, sunAz: 0.6, hemiSky: 0x2c3b66, hemiGround: 0x141320, hemiIntensity: 0.42, skyTop: '#060a1a', skyBottom: '#1b2444', exposure: 1.05, night: 1, env: 0.1 },
};

/** Lighting, soft sun shadows fitted to the view, sky backdrop, time of day and rain. */
export class Environment {
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  night = 0;
  time: TimeOfDay = 'day';
  rain = 0;
  private skyCanvas: HTMLCanvasElement;
  private skyTex: THREE.CanvasTexture;
  private rainMesh: THREE.InstancedMesh;
  private drops: Float32Array;
  private envTex: THREE.Texture;
  private skyColors: [string, string] = ['#a9d2ee', '#eef4ee'];
  private themeSky: [string, string] | null = null;
  private dropCount = 700;
  private _m = new THREE.Matrix4();
  private _q = new THREE.Quaternion();
  private _p = new THREE.Vector3();
  private _s = new THREE.Vector3();

  constructor(private scene: THREE.Scene, private renderer: THREE.WebGLRenderer, shadowSize: number) {
    this.hemi = new THREE.HemisphereLight(0xd4e8ff, 0x8f8466, 1.1);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff1dc, 2.6);
    this.sun.castShadow = shadowSize > 0;
    this.sun.shadow.mapSize.set(Math.max(512, shadowSize), Math.max(512, shadowSize));
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.04;
    this.sun.shadow.radius = 3;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 400;
    scene.add(this.sun, this.sun.target);

    const pmrem = new THREE.PMREMGenerator(renderer);
    this.envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    scene.environment = this.envTex;
    scene.environmentIntensity = 0.55;

    this.skyCanvas = document.createElement('canvas');
    this.skyCanvas.width = 4;
    this.skyCanvas.height = 256;
    this.skyTex = new THREE.CanvasTexture(this.skyCanvas);
    this.skyTex.colorSpace = THREE.SRGBColorSpace;
    scene.background = this.skyTex;

    const dropGeo = new THREE.PlaneGeometry(0.05, 1.3);
    const dropMat = new THREE.MeshBasicMaterial({ color: 0xcfe2f2, transparent: true, opacity: 0.5, depthWrite: false });
    this.rainMesh = new THREE.InstancedMesh(dropGeo, dropMat, this.dropCount);
    this.rainMesh.frustumCulled = false;
    this.rainMesh.visible = false;
    this.rainMesh.renderOrder = 8;
    scene.add(this.rainMesh);
    this.drops = new Float32Array(this.dropCount * 3);
    for (let i = 0; i < this.dropCount; i++) {
      this.drops[i * 3] = (Math.random() - 0.5) * 120;
      this.drops[i * 3 + 1] = Math.random() * 30;
      this.drops[i * 3 + 2] = (Math.random() - 0.5) * 120;
    }
    this.apply('day');
  }

  setThemeSky(sky: [string, string]) {
    this.themeSky = sky;
    this.apply(this.time);
  }

  apply(t: TimeOfDay) {
    this.time = t;
    const p = PRESETS[t];
    this.sun.color.setHex(p.sunColor);
    this.sun.intensity = p.sunIntensity * (1 - this.rain * 0.45);
    this.hemi.color.setHex(p.hemiSky);
    this.hemi.groundColor.setHex(p.hemiGround);
    this.hemi.intensity = p.hemiIntensity * (1 - this.rain * 0.15);
    this.renderer.toneMappingExposure = p.exposure;
    this.night = p.night;
    this.scene.environmentIntensity = p.env;
    this.sunElev = p.sunElev;
    this.sunAz = p.sunAz;
    const sky: [string, string] = t === 'day' && this.themeSky ? this.themeSky : [p.skyTop, p.skyBottom];
    this.skyColors = sky;
    this.paintSky();
  }

  private sunElev = 0.95;
  private sunAz = -0.75;

  private paintSky() {
    const g = this.skyCanvas.getContext('2d')!;
    const gr = g.createLinearGradient(0, 0, 0, 256);
    const mix = (c: string) => {
      if (this.rain <= 0) return c;
      const a = new THREE.Color(c), b = new THREE.Color('#8f99a3');
      return '#' + a.lerp(b, this.rain * 0.6).getHexString();
    };
    gr.addColorStop(0, mix(this.skyColors[0]));
    gr.addColorStop(1, mix(this.skyColors[1]));
    g.fillStyle = gr;
    g.fillRect(0, 0, 4, 256);
    this.skyTex.needsUpdate = true;
  }

  setRain(r: number) {
    if (Math.abs(r - this.rain) < 0.01) return;
    this.rain = r;
    this.rainMesh.visible = r > 0.02;
    (this.rainMesh.material as THREE.MeshBasicMaterial).opacity = 0.25 + r * 0.35;
    this.apply(this.time);
  }

  /** Fits the sun's shadow frustum to the visible area and animates rain. */
  update(dt: number, cx: number, cz: number, radius: number, camera: THREE.Camera) {
    const r = Math.min(200, radius * 1.05 + 6);
    const sc = this.sun.shadow.camera as THREE.OrthographicCamera;
    // texel snapping to avoid shimmering while panning
    const texel = (r * 2) / this.sun.shadow.mapSize.x;
    const sx = Math.round(cx / texel) * texel, sz = Math.round(cz / texel) * texel;
    sc.left = -r; sc.right = r; sc.top = r; sc.bottom = -r;
    sc.updateProjectionMatrix();
    const el = this.sunElev, az = this.sunAz;
    const d = 160;
    this.sun.position.set(sx + Math.cos(az) * Math.cos(el) * d, Math.sin(el) * d, sz + Math.sin(az) * Math.cos(el) * d);
    this.sun.target.position.set(sx, 0, sz);
    this.sun.target.updateMatrixWorld();

    if (this.rainMesh.visible) {
      const n = Math.round(this.dropCount * Math.min(1, this.rain + 0.2));
      this._q.copy(camera.quaternion);
      // keep drops vertical: use only yaw of the camera
      const e = new THREE.Euler().setFromQuaternion(this._q, 'YXZ');
      e.x = 0; e.z = 0;
      this._q.setFromEuler(e);
      const span = Math.max(60, radius * 1.6);
      for (let i = 0; i < n; i++) {
        let y = this.drops[i * 3 + 1] - dt * 28;
        if (y < 0) y += 30;
        this.drops[i * 3 + 1] = y;
        const x = cx + ((this.drops[i * 3] / 120) * span);
        const z = cz + ((this.drops[i * 3 + 2] / 120) * span);
        this._p.set(x + y * 0.12, y, z);
        this._s.set(1, 1, 1);
        this._m.compose(this._p, this._q, this._s);
        this.rainMesh.setMatrixAt(i, this._m);
      }
      this.rainMesh.count = n;
      this.rainMesh.instanceMatrix.needsUpdate = true;
    }
  }

  blend(a: TimeOfDay, b: TimeOfDay, t: number) {
    const A = PRESETS[a], B = PRESETS[b];
    this.night = lerp(A.night, B.night, t);
  }

  dispose() {
    this.skyTex.dispose();
    this.envTex.dispose();
    this.rainMesh.geometry.dispose();
    (this.rainMesh.material as THREE.Material).dispose();
    this.rainMesh.dispose();
  }
}
