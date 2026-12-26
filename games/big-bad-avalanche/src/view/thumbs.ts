import * as THREE from 'three';
import type { PropId, RiderId } from '../sim/config';
import { PALETTES } from './palette';
import type { Palette } from './palette';
import { buildProp } from './props';
import { RiderView } from './riders';

const PX = 144;

/** Renders props and riders to small images for the menus, on the game's own renderer. */
export class Thumbs {
  private readonly cache = new Map<string, string>();
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.PerspectiveCamera(24, 1, 0.1, 400);
  private readonly rt = new THREE.WebGLRenderTarget(PX, PX, { samples: 4 });
  private readonly cv = document.createElement('canvas');
  private readonly lut = new Uint8ClampedArray(256);
  private readonly hemi = new THREE.HemisphereLight('#eaf4ff', '#8fa6d0', 1.9);
  private readonly r: THREE.WebGLRenderer;
  private readonly mat: THREE.Material;

  constructor(r: THREE.WebGLRenderer, mat: THREE.Material) {
    this.r = r;
    this.mat = mat;
    this.cv.width = this.cv.height = PX;
    for (let i = 0; i < 256; i += 1) { const v = i / 255; this.lut[i] = 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055); }
    const sun = new THREE.DirectionalLight('#fff2d8', 2);
    sun.position.set(-3, 5, 4);
    this.scene.add(this.hemi, sun);
  }

  prop(id: PropId, p: Palette): string {
    return this.get(`${p.key}:${id}`, () => { const m = new THREE.Mesh(buildProp(id, p), this.mat); m.rotation.y = 0.55; return { o: m, done: () => m.geometry.dispose() }; });
  }

  rider(id: RiderId): string {
    return this.get(`r:${id}`, () => {
      const v = new RiderView(id, this.mat);
      v.update(0, 0.4, 0, false);
      const g = new THREE.Group();
      g.add(v.root);
      v.root.rotation.y = Math.PI - 0.95;
      return { o: g, done: () => v.dispose() };
    });
  }

  private get(key: string, make: () => { o: THREE.Object3D; done: () => void }): string {
    const hit = this.cache.get(key);
    if (hit) return hit;
    const { o, done } = make();
    this.scene.add(o);
    o.updateMatrixWorld(true);
    const s = new THREE.Box3().setFromObject(o).getBoundingSphere(new THREE.Sphere());
    const dist = (s.radius * 0.94) / Math.sin(THREE.MathUtils.degToRad(12));
    this.cam.position.set(s.center.x, s.center.y + dist * 0.3, s.center.z + dist * 0.955);
    this.cam.lookAt(s.center);
    const r = this.r;
    const old = r.getClearAlpha();
    const oldC = r.getClearColor(new THREE.Color());
    r.setRenderTarget(this.rt);
    r.setClearColor(0x000000, 0);
    r.clear();
    r.render(this.scene, this.cam);
    const buf = new Uint8Array(PX * PX * 4);
    r.readRenderTargetPixels(this.rt, 0, 0, PX, PX, buf);
    r.setRenderTarget(null);
    r.setClearColor(oldC, old);
    this.scene.remove(o);
    done();
    const g = this.cv.getContext('2d')!;
    const img = g.createImageData(PX, PX);
    for (let y = 0; y < PX; y += 1) for (let x = 0; x < PX; x += 1) {
      const a = ((PX - 1 - y) * PX + x) * 4;
      const b = (y * PX + x) * 4;
      const al = buf[a + 3];
      // Undo premultiplied edges from multisampling before gamma.
      const k = al > 0 ? 255 / al : 0;
      for (let c = 0; c < 3; c += 1) img.data[b + c] = this.lut[Math.min(255, Math.round(buf[a + c] * k))];
      img.data[b + 3] = al;
    }
    g.putImageData(img, 0, 0);
    const url = this.cv.toDataURL();
    this.cache.set(key, url);
    return url;
  }
}
export const paletteOf = (key: Palette['key']): Palette => PALETTES[key];
