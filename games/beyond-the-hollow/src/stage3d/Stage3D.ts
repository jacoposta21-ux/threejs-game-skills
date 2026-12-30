/**
 * 2.5D stage (prototype): a Three.js scene rendered on its own canvas BEHIND the Phaser canvas.
 *
 * Gameplay, physics, sprites and the front faces of the rock stay in Phaser, on the plane z = 0.
 * Three.js adds what a flat side view cannot show: the rock extruded back into depth (floors,
 * ceilings and walls that recede), a back wall with pipes and beams, slots in that wall that look
 * into a deep foggy hall, light shafts under the lamps, point lights that follow the game's lights
 * and drifting dust at many depths. The camera is a perspective camera placed so that the plane
 * z = 0 matches the Phaser camera's world view pixel for pixel; everything behind it gets real
 * parallax and perspective for free.
 *
 * World units are Phaser pixels: three.x = x, three.y = -y, three.z = depth (negative = farther).
 */
import * as THREE from 'three';
import Phaser from 'phaser';
import { TILE } from '../core/constants';
import { Quality } from '../core/Quality';
import { THEMES } from '../art/themes';
import type { GameScene } from '../scenes/GameScene';




const DEPTH = 320; // how far the rock is extruded back (10 tiles)
const HALL = 1700; // depth of the hall seen through the back-wall slots
const N_LIGHTS = 6;

const col = (hex: string) => new THREE.Color(hex);

function canvasTex(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, repeat = true) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

export class Stage3D {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(50, 1, 10, 6000);
  private lights: THREE.PointLight[] = [];
  private dust!: THREE.Points;
  private dustBase!: Float32Array;
  private shafts: THREE.Mesh[] = [];
  private disposables: { dispose(): void }[] = [];
  private t = 0;
  private onPost = () => this.render();
  private onResize = () => this.resize();

  constructor(private gs: GameScene) {
    const parent = gs.game.canvas.parentElement!;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    const el = this.renderer.domElement;
    Object.assign(el.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', zIndex: '0', pointerEvents: 'none' });
    parent.insertBefore(el, parent.firstChild);
    // the Phaser canvas must stack above the 3D canvas
    Object.assign(gs.game.canvas.style, { position: 'relative', zIndex: '1' });

    this.build();
    this.resize();
    gs.scale.on('resize', this.onResize);
    gs.game.events.on(Phaser.Core.Events.POST_RENDER, this.onPost);
  }

  // ------------------------------------------------------------------ world
  private build() {
    const gs = this.gs;
    const th = THEMES[gs.levelDef.theme];
    const L = gs.level;
    const W = L.widthPx, H = L.heightPx;
    const fogColor = col(th.sky[2]).lerp(col(th.fog), 0.25);
    this.scene.background = col(th.sky[0]);
    this.scene.fog = new THREE.Fog(fogColor, 900, 2600);

    this.scene.add(new THREE.HemisphereLight(col(th.fog), col(th.rock[1]), 1.35));
    const key = new THREE.DirectionalLight(col(th.fog), 0.55);
    key.position.set(-0.4, 1, 0.6);
    this.scene.add(key);
    for (let i = 0; i < N_LIGHTS; i++) {
      const p = new THREE.PointLight(th.lamp, 0, 400, 1);
      this.lights.push(p);
      this.scene.add(p);
    }

    // ---------------- textures
    const rockTex = canvasTex(256, (g, s) => {
      g.fillStyle = th.rock[1];
      g.fillRect(0, 0, s, s);
      const r = rng(7);
      for (let i = 0; i < 1400; i++) {
        g.fillStyle = r() < 0.5 ? th.rock[0] : th.rock[2];
        g.globalAlpha = 0.05 + r() * 0.12;
        const w = 4 + r() * 26;
        g.fillRect(r() * s, r() * s, w, w * (0.3 + r() * 0.6));
      }
      g.globalAlpha = 0.35;
      g.strokeStyle = th.rock[0];
      g.lineWidth = 2;
      for (let i = 0; i < 14; i++) {
        g.beginPath();
        let x = r() * s, y = r() * s;
        g.moveTo(x, y);
        for (let k = 0; k < 5; k++) { x += (r() - 0.5) * 60; y += (r() - 0.5) * 60; g.lineTo(x, y); }
        g.stroke();
      }
    });
    const grateTex = canvasTex(128, (g, s) => {
      g.fillStyle = th.top[0];
      g.fillRect(0, 0, s, s);
      g.fillStyle = 'rgba(0,0,0,0.55)';
      for (let x = 6; x < s; x += 16) g.fillRect(x, 0, 6, s);
      g.fillStyle = 'rgba(0,0,0,0.6)';
      g.fillRect(0, 0, s, 5);
      g.fillStyle = th.top[2];
      g.globalAlpha = 0.25;
      for (let x = 0; x < s; x += 16) g.fillRect(x, 0, 2, s);
      g.globalAlpha = 0.3;
      g.fillStyle = '#3a2412';
      const r = rng(3);
      for (let i = 0; i < 40; i++) g.fillRect(r() * s, r() * s, 6 + r() * 20, 3 + r() * 8);
    });
    const panelTex = canvasTex(256, (g, s) => {
      const grd = g.createLinearGradient(0, 0, 0, s);
      grd.addColorStop(0, '#4a5560');
      grd.addColorStop(1, '#303840');
      g.fillStyle = grd;
      g.fillRect(0, 0, s, s);
      g.strokeStyle = 'rgba(0,0,0,0.55)';
      g.lineWidth = 3;
      for (let y = 0; y <= s; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke(); }
      for (let x = 0; x <= s; x += 128) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, s); g.stroke(); }
      g.fillStyle = 'rgba(255,255,255,0.12)';
      for (let y = 8; y < s; y += 64) for (let x = 8; x < s; x += 32) g.fillRect(x, y, 3, 3);
      const r = rng(11);
      for (let i = 0; i < 26; i++) {
        const x = r() * s, y = r() * s, rad = 20 + r() * 70;
        const sg = g.createRadialGradient(x, y, 0, x, y, rad);
        sg.addColorStop(0, `rgba(0,0,0,${0.15 + r() * 0.25})`);
        sg.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = sg;
        g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
      }
      for (let i = 0; i < 30; i++) {
        g.fillStyle = `rgba(${60 + r() * 40},${35 + r() * 20},20,${0.08 + r() * 0.15})`;
        const x = r() * s;
        g.fillRect(x, r() * s, 4 + r() * 10, 30 + r() * 90);
      }
    });
    this.disposables.push(rockTex, grateTex, panelTex);

    // ---------------- extruded rock: only faces that border an empty cell
    const isRock = (tx: number, ty: number) => {
      if (tx < 0 || tx >= L.W) return true;
      if (ty < 0) return true;
      if (ty >= L.H) return true;
      const c = L.grid[ty][tx];
      return c === '#' || c === '{' || c === '}';
    };
    const sides = new FaceBuilder(), tops = new FaceBuilder();
    const z0 = 0, z1 = -DEPTH;
    for (let ty = 0; ty < L.H; ty++)
      for (let tx = 0; tx < L.W; tx++) {
        if (!isRock(tx, ty)) continue;
        const x0 = tx * TILE, x1 = x0 + TILE, y0 = -ty * TILE, y1 = y0 - TILE;
        if (!isRock(tx, ty - 1)) tops.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, 1, 0], 'xz');
        if (!isRock(tx, ty + 1)) sides.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, -1, 0], 'xz', 0.6);
        if (!isRock(tx - 1, ty)) sides.quad([x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0], [-1, 0, 0], 'zy');
        if (!isRock(tx + 1, ty)) sides.quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], [1, 0, 0], 'zy');
      }
    const rockMat = new THREE.MeshStandardMaterial({ map: rockTex, vertexColors: true, roughness: 0.92, metalness: 0.05, side: THREE.DoubleSide });
    const topMat = new THREE.MeshStandardMaterial({ map: grateTex, vertexColors: true, roughness: 0.6, metalness: 0.45, side: THREE.DoubleSide });
    this.add(new THREE.Mesh(sides.geometry(), rockMat), rockMat);
    this.add(new THREE.Mesh(tops.geometry(), topMat), topMat);

    // ---------------- back wall, with slots looking into the deep hall
    const r = rng(gs.levelDef.id.length * 131);
    const wallMat = new THREE.MeshStandardMaterial({ map: panelTex, roughness: 0.7, metalness: 0.35 });
    this.disposables.push(wallMat);
    const SEG = 256;
    const slots: number[] = [];
    for (let x = -800, i = 0; x < W + 800; x += SEG, i++) {
      const slot = i % 4 === 2 && x > 200 && x < W - 200;
      if (slot) { slots.push(x); continue; }
      const g = new THREE.PlaneGeometry(SEG, H + 1600);
      const uv = g.attributes.uv as THREE.BufferAttribute;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * (SEG / 256), uv.getY(k) * ((H + 1600) / 256));
      const m = new THREE.Mesh(g, wallMat);
      m.position.set(x + SEG / 2, -H / 2, z1);
      this.add(m, g);
    }
    // slot frames: heavy pillars either side of each slot
    const steel = new THREE.MeshStandardMaterial({ color: 0x4a545d, roughness: 0.5, metalness: 0.7 });
    this.disposables.push(steel);
    const frameGeo = new THREE.BoxGeometry(26, H + 1600, 40);
    this.disposables.push(frameGeo);
    for (const x of slots) for (const fx of [x + 6, x + SEG - 6]) {
      const m = new THREE.Mesh(frameGeo, steel);
      m.position.set(fx, -H / 2, z1 + 10);
      this.scene.add(m);
    }

    // pipes running along the back wall, beams down it
    const pipeMat = new THREE.MeshStandardMaterial({ color: 0x6a5a48, roughness: 0.45, metalness: 0.75 });
    const pipeMat2 = new THREE.MeshStandardMaterial({ color: 0x3e5560, roughness: 0.5, metalness: 0.7 });
    this.disposables.push(pipeMat, pipeMat2);
    for (let y = 80; y < H; y += 150 + Math.floor(r() * 120)) {
      const rad = 7 + r() * 9;
      const g = new THREE.CylinderGeometry(rad, rad, W + 1600, 12, 1);
      g.rotateZ(Math.PI / 2);
      const m = new THREE.Mesh(g, r() < 0.5 ? pipeMat : pipeMat2);
      m.position.set(W / 2, -y, z1 + 16 + rad);
      this.add(m, g);
    }
    const beamGeo = new THREE.BoxGeometry(22, H + 1600, 22);
    this.disposables.push(beamGeo);
    for (let x = 96; x < W; x += 384 + Math.floor(r() * 256)) {
      if (slots.some((s) => x > s - 30 && x < s + SEG + 30)) continue;
      const m = new THREE.Mesh(beamGeo, steel);
      m.position.set(x, -H / 2, z1 + 12);
      this.scene.add(m);
    }

    // ---------------- deep hall behind the slots: columns, walkways, far lamps
    const hallMat = new THREE.MeshStandardMaterial({ color: col(th.far), roughness: 0.85, metalness: 0.2 });
    this.disposables.push(hallMat);
    const colGeo = new THREE.BoxGeometry(70, H + 2400, 70);
    this.disposables.push(colGeo);
    for (let x = -600; x < W + 600; x += 180 + r() * 220) {
      const m = new THREE.Mesh(colGeo, hallMat);
      m.position.set(x, -H / 2, z1 - 250 - r() * (HALL - 400));
      this.scene.add(m);
    }
    const walkGeo = new THREE.BoxGeometry(W + 2400, 14, 60);
    this.disposables.push(walkGeo);
    for (let k = 0; k < 5; k++) {
      const m = new THREE.Mesh(walkGeo, hallMat);
      m.position.set(W / 2, -(H * (0.15 + 0.18 * k)), z1 - 300 - k * 260);
      this.scene.add(m);
    }
    const glowTex = canvasTex(64, (g, s) => {
      const grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      grd.addColorStop(0, 'rgba(255,255,255,1)');
      grd.addColorStop(0.25, 'rgba(255,255,255,0.45)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, s, s);
    }, false);
    this.disposables.push(glowTex);
    const farLampMat = new THREE.SpriteMaterial({ map: glowTex, color: th.lamp, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0.8 });
    this.disposables.push(farLampMat);
    for (let i = 0; i < 70; i++) {
      const s = new THREE.Sprite(farLampMat);
      const z = z1 - 300 - r() * (HALL - 300);
      s.position.set(-400 + r() * (W + 800), -r() * H, z);
      s.scale.setScalar(40 + r() * 60);
      this.scene.add(s);
    }
    const hallLight = new THREE.PointLight(th.lamp, 900, 2600, 1);
    hallLight.position.set(W / 2, -H * 0.3, z1 - 600);
    this.scene.add(hallLight);

    // ---------------- light shafts under the lamps (additive gradient cones)
    const shaftMat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(th.lamp) }, uAlpha: { value: 0.24 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 uColor; uniform float uAlpha; varying vec2 vUv; void main(){ float e = sin(vUv.x*3.14159); float a = uAlpha * pow(vUv.y, 1.6) * e * e; gl_FragColor = vec4(uColor * a, a); }',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.disposables.push(shaftMat);
    for (const lamp of gs.lamps) {
      const Lp = lamp.light();
      // floor below the lamp
      const tx = Math.floor(Lp.x / TILE);
      let ty = Math.floor(Lp.y / TILE) + 1;
      while (ty < L.H && !isRock(tx, ty)) ty++;
      const len = Math.min(ty * TILE - Lp.y, 520);
      const g = new THREE.CylinderGeometry(10, 130, len, 24, 1, true);
      const m = new THREE.Mesh(g, shaftMat);
      m.position.set(Lp.x, -Lp.y - len / 2, -60);
      this.add(m, g);
      this.shafts.push(m);
    }

    // ---------------- dust motes at many depths (strong parallax)
    const N = 650;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = r() * 2600 - 1300;
      pos[i * 3 + 1] = r() * 1600 - 800;
      pos[i * 3 + 2] = -20 - r() * (DEPTH + 700);
    }
    this.dustBase = pos.slice();
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const dm = new THREE.PointsMaterial({ map: glowTex, size: 7, color: col(th.fog).lerp(new THREE.Color(th.lamp), 0.4), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true });
    this.dust = new THREE.Points(dg, dm);
    this.dust.frustumCulled = false;
    this.add(this.dust, dg);
    this.disposables.push(dm);
  }

  private add(o: THREE.Object3D, d: { dispose(): void }) {
    this.scene.add(o);
    this.disposables.push(d);
    const mesh = o as THREE.Mesh;
    if (mesh.geometry && (mesh.geometry as unknown) !== d) this.disposables.push(mesh.geometry);
  }

  // ------------------------------------------------------------------ frame
  private resize() {
    const w = this.gs.scale.width, h = this.gs.scale.height;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private render() {
    const gs = this.gs;
    if (!gs.sys.isActive() && !gs.sys.isPaused()) return;
    const cam = gs.cameras.main;
    const v = cam.worldView;
    if (!v.width) return;
    this.t += gs.game.loop.delta / 1000;
    // Performance mode: render the 3D stage at a lower resolution and drop the dust
    const pr = Quality.low ? 0.75 : Math.min(window.devicePixelRatio || 1, 1.5);
    if (this.renderer.getPixelRatio() !== pr) { this.renderer.setPixelRatio(pr); this.resize(); }
    this.dust.visible = !Quality.low;
    // camera shake is applied by Phaser as a render offset: follow it so the planes stay glued
    const shake = cam.shakeEffect as unknown as { isRunning: boolean; _offsetX: number; _offsetY: number };
    const sx = shake.isRunning ? -shake._offsetX / cam.zoom : 0;
    const sy = shake.isRunning ? -shake._offsetY / cam.zoom : 0;
    const cx = v.centerX + sx, cy = v.centerY + sy;
    const fov = this.camera.fov * (Math.PI / 180);
    const dist = v.height / 2 / Math.tan(fov / 2);
    this.camera.position.set(cx, -cy, dist);
    this.camera.lookAt(cx, -cy, 0);
    this.camera.aspect = v.width / v.height;
    this.camera.updateProjectionMatrix();
    (this.scene.fog as THREE.Fog).near = dist - 60;
    (this.scene.fog as THREE.Fog).far = dist + 1250;

    // point lights follow the game's brightest lights near the view
    const src = gs.lighting.lights
      .filter((l) => l.x > v.x - 300 && l.x < v.right + 300 && l.y > v.y - 300 && l.y < v.bottom + 300)
      .sort((a, b) => b.r * b.i - a.r * a.i)
      .slice(0, N_LIGHTS);
    const th = THEMES[gs.levelDef.theme];
    for (let i = 0; i < N_LIGHTS; i++) {
      const p = this.lights[i];
      const l = src[i];
      if (!l) { p.intensity = 0; continue; }
      p.position.set(l.x, -l.y, -70);
      p.distance = l.r * 3;
      p.intensity = l.i * 520;
      p.color.setHex(l === gs.lighting.lights[0] ? 0x9ff8ea : th.lamp);
    }
    // shafts breathe like the lamps
    for (const [i, s] of this.shafts.entries()) (s.material as THREE.ShaderMaterial).uniforms.uAlpha.value = 0.22 + Math.sin(this.t * 1.3 + i) * 0.03;

    // dust drifts and wraps around the camera
    const a = this.dust.geometry.attributes.position as THREE.BufferAttribute;
    const arr = a.array as Float32Array, b = this.dustBase;
    for (let i = 0; i < arr.length; i += 3) {
      const ox = b[i] + this.t * (6 + (i % 7));
      const oy = b[i + 1] + Math.sin(this.t * 0.4 + i) * 20 + this.t * 3;
      arr[i] = cx + wrap(ox - cx, 1300);
      arr[i + 1] = -cy + wrap(oy + cy, 800);
      arr[i + 2] = b[i + 2];
    }
    a.needsUpdate = true;

    this.renderer.render(this.scene, this.camera);
  }

  destroy() {
    this.gs.game.events.off(Phaser.Core.Events.POST_RENDER, this.onPost);
    this.gs.scale.off('resize', this.onResize);
    for (const d of this.disposables) d.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

/** wrap v into [-h, h) */
function wrap(v: number, h: number) {
  const s = 2 * h;
  return ((((v + h) % s) + s) % s) - h;
}

/** Accumulates world-space quads with planar UVs and a depth-darkening vertex colour (fake AO). */
class FaceBuilder {
  private p: number[] = [];
  private n: number[] = [];
  private uv: number[] = [];
  private c: number[] = [];
  private idx: number[] = [];
  quad(a: number[], b: number[], c: number[], d: number[], nrm: number[], plane: 'xz' | 'zy', bright = 1) {
    const base = this.p.length / 3;
    for (const v of [a, b, c, d]) {
      this.p.push(v[0], v[1], v[2]);
      this.n.push(nrm[0], nrm[1], nrm[2]);
      if (plane === 'xz') this.uv.push(v[0] / 96, v[2] / 96);
      else this.uv.push(v[2] / 96, v[1] / 96);
      // near the gameplay plane = lit, toward the back wall = occluded
      const k = bright * (1 - 0.55 * Math.min(1, -v[2] / DEPTH));
      this.c.push(k, k, k);
    }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.idx);
    return g;
  }
}
