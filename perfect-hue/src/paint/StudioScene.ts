import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import woodUrl from '../assets/textures/wood.webp';
import canvasUrl from '../assets/textures/canvas.webp';
import { PIGMENTS } from '../colors/Pigments';
import { mixCached } from '../colors/PigmentMixer';
import type { RGB } from '../colors/ColorMath';
import { PaintSim } from './PaintSim';

/**
 * The painter's table, seen from above with a slight tilt: a big wooden palette
 * (the protagonist while mixing), real paint tubes, a palette knife, a brush and
 * the canvas being painted. Everything is lit by one warm window light with soft
 * shadows and a room environment for the gloss of metal and wet paint.
 *
 * World units: the table is y = 0, x to the right, z towards the viewer.
 */

export type Focus = 'mix' | 'paint';
export type ToolKind = 'tube' | 'knife' | 'brush';

export interface Insets { top: number; right: number; bottom: number; left: number }

/** Palette outline (local x, z; centred on the palette). */
const PAL = { rx: 1.86, rz: 1.24, notch: { x: -1.62, z: 0.62, r: 0.5 }, thumb: { x: -1.02, z: 0.42, r: 0.2 } };
const PAL_TOP = 0.1;
const CANVAS_TOP = 0.13;
/** Palette paint grid. */
export const GRID_W = 192;
export const GRID_H = 128;

function inPaletteShape(x: number, z: number, margin: number): boolean {
  const e = (x / (PAL.rx - margin)) ** 2 + (z / (PAL.rz - margin)) ** 2;
  if (e > 1) return false;
  if (Math.hypot(x - PAL.notch.x, z - PAL.notch.z) < PAL.notch.r + margin) return false;
  if (Math.hypot(x - PAL.thumb.x, z - PAL.thumb.z) < PAL.thumb.r + margin) return false;
  return true;
}

function paletteShape(): THREE.Shape {
  const pts: THREE.Vector2[] = [];
  const N = 160;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    let x = Math.cos(a) * PAL.rx, z = Math.sin(a) * PAL.rz;
    const dx = x - PAL.notch.x, dz = z - PAL.notch.z, d = Math.hypot(dx, dz);
    if (d < PAL.notch.r) {
      x = PAL.notch.x + (dx / d) * PAL.notch.r;
      z = PAL.notch.z + (dz / d) * PAL.notch.r;
    }
    // Shape lives in x / -z (it is rotated to lie on the table).
    pts.push(new THREE.Vector2(x, -z));
  }
  const s = new THREE.Shape(pts);
  const hole = new THREE.Path();
  hole.absarc(PAL.thumb.x, -PAL.thumb.z, PAL.thumb.r, 0, Math.PI * 2, true);
  s.holes.push(hole);
  return s;
}

function labelTexture(id: number): THREE.CanvasTexture {
  const p = PIGMENTS[id];
  const rgb = mixCached(Array.from({ length: 14 }, (_, i) => (i === id ? 1 : 0))).rgb;
  const css = `rgb(${rgb.map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255)).join(',')})`;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d')!;
  // Cream label wrapped round the tube, with a band of the real paint colour.
  g.fillStyle = '#F3EAD6';
  g.fillRect(0, 0, 512, 256);
  g.fillStyle = css;
  g.fillRect(0, 26, 512, 120);
  g.fillStyle = 'rgba(60,40,20,0.5)';
  g.fillRect(0, 22, 512, 4);
  g.fillRect(0, 146, 512, 4);
  g.fillStyle = '#3A2A1C';
  g.font = '600 46px Fraunces, Georgia, serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const x of [128, 384]) {
    g.save();
    g.translate(x, 198);
    g.fillText(p.name.length > 14 ? p.symbol : p.name, 0, 0);
    g.restore();
  }
  g.font = '800 30px Nunito, sans-serif';
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.fillText('PERFECT HUE · OIL', 256, 240);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A paint tube along local +Y: crimped end at y = 0, cap at the top. */
function makeTube(id: number): { group: THREE.Group; body: THREE.Group; tipY: number; cap: THREE.Mesh } {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const r = 0.12, L = 0.92;
  const metal = new THREE.MeshStandardMaterial({ color: 0xd9dbe0, metalness: 0.85, roughness: 0.32 });
  const prof: THREE.Vector2[] = [];
  const shoulder = L * 0.84;
  for (let i = 0; i <= 24; i++) {
    const y = (i / 24) * shoulder;
    prof.push(new THREE.Vector2(r * (0.985 + 0.015 * Math.sin(i)), y));
  }
  prof.push(new THREE.Vector2(r * 0.72, shoulder + 0.05), new THREE.Vector2(r * 0.34, shoulder + 0.085), new THREE.Vector2(r * 0.3, shoulder + 0.13), new THREE.Vector2(0.0, shoulder + 0.13));
  const lathe = new THREE.LatheGeometry(prof, 40);
  // Flatten the back into the crimped seam.
  const pos = lathe.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < 0.24) {
      const t = y / 0.24;
      const k = 0.08 + 0.92 * Math.sqrt(t);
      pos.setZ(i, pos.getZ(i) * k);
      pos.setX(i, pos.getX(i) * (1 + 0.22 * (1 - t)));
    }
  }
  lathe.computeVertexNormals();
  const tube = new THREE.Mesh(lathe, metal);
  tube.castShadow = true;
  body.add(tube);
  const seam = new THREE.Mesh(new THREE.BoxGeometry(r * 2.5, 0.05, 0.03), metal);
  seam.position.y = 0.012;
  seam.castShadow = true;
  body.add(seam);
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.004, r * 1.004, L * 0.5, 40, 1, true), new THREE.MeshStandardMaterial({ map: labelTexture(id), roughness: 0.55, metalness: 0.05 }));
  sleeve.position.y = L * 0.5;
  body.add(sleeve);
  const capMat = new THREE.MeshStandardMaterial({ color: 0x2b2420, roughness: 0.45 });
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.5, r * 0.52, 0.13, 20), capMat);
  cap.position.y = shoulder + 0.13 + 0.06;
  cap.castShadow = true;
  group.add(cap);
  return { group, body, tipY: shoulder + 0.13, cap };
}

function makeKnife(): { group: THREE.Group; blade: THREE.Mesh } {
  const group = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x6e3f22, roughness: 0.45 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xcfd3d8, metalness: 0.95, roughness: 0.22 });
  // Handle along +Z from the blade (blade at origin, lying flat).
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.62, 16), wood);
  handle.rotation.x = Math.PI / 2;
  handle.position.set(0, 0.16, 0.86);
  handle.castShadow = true;
  const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.08, 16), steel);
  ferrule.rotation.x = Math.PI / 2;
  ferrule.position.set(0, 0.16, 0.52);
  // Cranked neck: down from the handle to the blade.
  const neck = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.012, 0.3), steel);
  neck.position.set(0, 0.09, 0.37);
  neck.rotation.x = 0.5;
  // Trowel blade: a long rounded teardrop.
  const s = new THREE.Shape();
  s.moveTo(0, 0.24);
  s.bezierCurveTo(0.16, 0.12, 0.13, -0.32, 0, -0.42);
  s.bezierCurveTo(-0.13, -0.32, -0.16, 0.12, 0, 0.24);
  const bg = new THREE.ExtrudeGeometry(s, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.006, bevelSegments: 2, curveSegments: 24 });
  bg.rotateX(-Math.PI / 2);
  bg.translate(0, 0.006, 0.0);
  const blade = new THREE.Mesh(bg, steel);
  blade.castShadow = true;
  blade.rotation.y = Math.PI;
  group.add(handle, ferrule, neck, blade);
  return { group, blade };
}

function makeBrush(): { group: THREE.Group; tip: THREE.Mesh; tipMat: THREE.MeshStandardMaterial } {
  const group = new THREE.Group();
  const lacquer = new THREE.MeshStandardMaterial({ color: 0x8d2a20, roughness: 0.3, metalness: 0.0 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xc8b98f, metalness: 0.9, roughness: 0.28 });
  // Tip at the origin, handle along +Y.
  const hp: THREE.Vector2[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    hp.push(new THREE.Vector2(0.028 + 0.022 * Math.sin(t * Math.PI * 0.75), 0.36 + t * 1.0));
  }
  hp.push(new THREE.Vector2(0.0, 1.37));
  const handle = new THREE.Mesh(new THREE.LatheGeometry(hp, 18), lacquer);
  handle.castShadow = true;
  const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.03, 0.2, 18), steel);
  ferrule.position.y = 0.27;
  ferrule.castShadow = true;
  const tp: THREE.Vector2[] = [new THREE.Vector2(0.0, 0.0), new THREE.Vector2(0.012, 0.012), new THREE.Vector2(0.03, 0.06), new THREE.Vector2(0.038, 0.12), new THREE.Vector2(0.033, 0.18), new THREE.Vector2(0.0, 0.19)];
  const tipMat = new THREE.MeshStandardMaterial({ color: 0xd9c7a2, roughness: 0.55 });
  const tip = new THREE.Mesh(new THREE.LatheGeometry(tp, 18), tipMat);
  tip.castShadow = true;
  group.add(handle, ferrule, tip);
  return { group, tip, tipMat };
}

interface Rest { pos: THREE.Vector3; rot: THREE.Euler }

interface ToolObj {
  group: THREE.Group;
  rest: Rest;
  /** 0 resting, 1 in hand. */
  lift: number;
  active: boolean;
  /** Where the business end should be when in hand. */
  hand: THREE.Vector3;
}

export class StudioScene {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(32, 1, 0.1, 80);
  readonly sim: PaintSim;
  readonly pigments: readonly number[];
  private palette = new THREE.Group();
  private paintMesh: THREE.Mesh;
  private colorTex: THREE.DataTexture;
  private normalTex: THREE.DataTexture;
  private heightTex: THREE.DataTexture;
  private canvasGroup = new THREE.Group();
  private canvasSize = new THREE.Vector2(3, 2);
  readonly tubes: (ToolObj & { id: number; body: THREE.Group; tipY: number; squeeze: number; cap: THREE.Mesh })[] = [];
  readonly knife: ToolObj & { blade: THREE.Mesh };
  readonly brush: ToolObj & { tipMat: THREE.MeshStandardMaterial };
  private stream: THREE.Mesh;
  private key: THREE.DirectionalLight;
  private ray = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private w = 1;
  private h = 1;
  insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  focus: Focus = 'mix';
  private camFrom = { target: new THREE.Vector3(), dist: 10, ox: 0, oy: 0 };
  private camTo = { target: new THREE.Vector3(), dist: 10, ox: 0, oy: 0 };
  private camT = 1;
  private camStart = 0;
  private portrait = false;
  private time = 0;
  private dirty = true;
  /** Camera elevation from the table (radians): looking down with a slight tilt. */
  private readonly TILT = 1.12;
  private paletteCenter = new THREE.Vector3();
  private gridX0 = 0;
  private gridZ0 = 0;
  private gridWW = 1;
  private gridDD = 1;

  private maxDpr: number;

  constructor(pigments: readonly number[], quality: 'low' | 'medium' | 'high' = 'high') {
    this.maxDpr = quality === 'low' ? 1 : quality === 'medium' ? 1.5 : 2;
    this.pigments = pigments;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'paint-canvas';
    this.canvas.setAttribute('aria-label', 'Painting table: palette, paint tubes, palette knife, brush and canvas');
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = quality !== 'low';
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.background = new THREE.Color(0x3b2a1d);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    pmrem.dispose();

    // Light: warm window from the upper left, soft sky fill.
    this.scene.add(new THREE.HemisphereLight(0xfff1dc, 0x5a3c24, 0.85));
    this.key = new THREE.DirectionalLight(0xffe6c4, 2.3);
    this.key.position.set(-5, 9, -3.5);
    this.key.castShadow = true;
    this.key.shadow.mapSize.setScalar(quality === 'high' ? 2048 : 1024);
    this.key.shadow.radius = 5;
    this.key.shadow.bias = -0.0006;
    this.key.shadow.normalBias = 0.02;
    const sc = this.key.shadow.camera;
    sc.left = -8; sc.right = 8; sc.top = 8; sc.bottom = -8; sc.near = 1; sc.far = 30;
    this.scene.add(this.key, this.key.target);

    // Table.
    const loader = new THREE.TextureLoader();
    const wood = loader.load(woodUrl, () => this.invalidate());
    wood.colorSpace = THREE.SRGBColorSpace;
    wood.wrapS = wood.wrapT = THREE.RepeatWrapping;
    wood.repeat.set(3, 6);
    wood.rotation = Math.PI / 2;
    wood.anisotropy = 8;
    const table = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ map: wood, color: 0xb8875c, roughness: 0.72 }));
    table.rotation.x = -Math.PI / 2;
    table.receiveShadow = true;
    this.scene.add(table);

    // Palette.
    const pwood = loader.load(woodUrl, () => this.invalidate());
    pwood.colorSpace = THREE.SRGBColorSpace;
    pwood.wrapS = pwood.wrapT = THREE.RepeatWrapping;
    pwood.repeat.set(0.3, 0.3);
    pwood.anisotropy = 8;
    const geo = new THREE.ExtrudeGeometry(paletteShape(), { depth: PAL_TOP - 0.03, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.035, bevelSegments: 3, curveSegments: 48 });
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0.01, 0);
    const pmesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: pwood, color: 0xf2d3a6, roughness: 0.48 }));
    pmesh.castShadow = true;
    pmesh.receiveShadow = true;
    this.palette.add(pmesh);
    this.scene.add(this.palette);

    // Paint on the palette.
    const gw = (PAL.rx - 0.08) * 2, gd = (PAL.rz - 0.06) * 2;
    this.gridWW = gw;
    this.gridDD = gd;
    this.sim = new PaintSim(GRID_W, GRID_H, pigments, (u, v) => inPaletteShape(-gw / 2 + u * gw, gd / 2 - v * gd, 0.13));
    this.sim.cellWorld = gw / GRID_W;
    this.colorTex = new THREE.DataTexture(this.sim.color, GRID_W, GRID_H, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.colorTex.colorSpace = THREE.SRGBColorSpace;
    this.normalTex = new THREE.DataTexture(this.sim.normal, GRID_W, GRID_H, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.heightTex = new THREE.DataTexture(this.sim.height, GRID_W, GRID_H, THREE.RedFormat, THREE.HalfFloatType);
    for (const t of [this.colorTex, this.normalTex, this.heightTex]) {
      t.minFilter = t.magFilter = THREE.LinearFilter;
      t.generateMipmaps = false;
      t.needsUpdate = true;
    }
    // One vertex per cell is enough for the relief; normals from the sim carry the fine detail.
    const seg = quality === 'high' ? 1.5 : 1;
    const pg = new THREE.PlaneGeometry(gw, gd, Math.round(GRID_W * seg), Math.round(GRID_H * seg));
    pg.rotateX(-Math.PI / 2);
    // Wet oil sheen from a low roughness and the room reflections (cheaper than a clearcoat layer).
    const pmat = new THREE.MeshStandardMaterial({
      map: this.colorTex,
      normalMap: this.normalTex,
      normalScale: new THREE.Vector2(1, -1),
      displacementMap: this.heightTex,
      displacementScale: 1,
      roughness: 0.24,
      envMapIntensity: 1.5,
      transparent: false,
      alphaTest: 0.4,
    });
    this.paintMesh = new THREE.Mesh(pg, pmat);
    this.paintMesh.position.y = PAL_TOP + 0.004;
    this.paintMesh.receiveShadow = true;
    this.palette.add(this.paintMesh);

    // Canvas (stretched on its frame).
    this.scene.add(this.canvasGroup);

    // Tubes.
    pigments.forEach((id) => {
      const t = makeTube(id);
      this.scene.add(t.group);
      this.tubes.push({ group: t.group, body: t.body, tipY: t.tipY, cap: t.cap, id, squeeze: 0, rest: { pos: new THREE.Vector3(), rot: new THREE.Euler() }, lift: 0, active: false, hand: new THREE.Vector3() });
      t.group.userData.tool = { kind: 'tube', index: this.tubes.length - 1 };
      t.group.traverse((o) => (o.userData.tool = t.group.userData.tool));
    });
    const k = makeKnife();
    this.scene.add(k.group);
    this.knife = { group: k.group, blade: k.blade, rest: { pos: new THREE.Vector3(), rot: new THREE.Euler() }, lift: 0, active: false, hand: new THREE.Vector3() };
    k.group.traverse((o) => (o.userData.tool = { kind: 'knife' }));
    const b = makeBrush();
    this.scene.add(b.group);
    this.brush = { group: b.group, tipMat: b.tipMat, rest: { pos: new THREE.Vector3(), rot: new THREE.Euler() }, lift: 0, active: false, hand: new THREE.Vector3() };
    b.group.traverse((o) => (o.userData.tool = { kind: 'brush' }));

    // Paint ribbon from a squeezed tube.
    this.stream = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 14, 1, true), new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.3, clearcoat: 0.6 }));
    this.stream.visible = false;
    this.scene.add(this.stream);
  }

  invalidate(): void {
    this.dirty = true;
  }

  // ------------------------------------------------------------ artwork
  setPainting(material: THREE.Material, aspect: number): void {
    this.canvasGroup.clear();
    const long = 3.5;
    const w = aspect >= 1 ? long : long * aspect, d = aspect >= 1 ? long / aspect : long;
    this.canvasSize.set(w, d);
    const sideTex = new THREE.TextureLoader().load(canvasUrl, () => this.invalidate());
    sideTex.colorSpace = THREE.SRGBColorSpace;
    sideTex.wrapS = sideTex.wrapT = THREE.RepeatWrapping;
    sideTex.repeat.set(6, 1);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(w, CANVAS_TOP - 0.004, d), new THREE.MeshStandardMaterial({ map: sideTex, color: 0xe9e0cf, roughness: 0.9 }));
    frame.position.y = (CANVAS_TOP - 0.004) / 2;
    frame.castShadow = true;
    frame.receiveShadow = true;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material);
    face.rotation.x = -Math.PI / 2;
    face.position.y = CANVAS_TOP;
    face.name = 'painting';
    this.canvasGroup.add(frame, face);
    this.layout();
  }

  // ------------------------------------------------------------ layout
  resize(w: number, h: number, insets: Insets): void {
    this.w = Math.max(1, w);
    this.h = Math.max(1, h);
    this.insets = insets;
    const dpr = Math.min(window.devicePixelRatio || 1, Math.min(w, h) < 600 ? 1.75 : 2, this.maxDpr);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.w, this.h, false);
    this.canvas.style.width = `${this.w}px`;
    this.canvas.style.height = `${this.h}px`;
    this.camera.aspect = this.w / this.h;
    this.layout();
  }

  private layout(): void {
    const availW = this.w - this.insets.left - this.insets.right;
    const availH = this.h - this.insets.top - this.insets.bottom;
    this.portrait = availW / Math.max(1, availH) < 1.15;
    const [cw, cd] = [this.canvasSize.x, this.canvasSize.y];
    const n = this.tubes.length;
    if (this.portrait) {
      this.canvasGroup.position.set(0, 0, -1.3 - cd / 2);
      this.paletteCenter.set(0, 0, 1.25);
      const sp = 0.4;
      this.tubes.forEach((t, i) => {
        t.rest.pos.set((i - (n - 1) / 2) * sp, 0.115, 3.25);
        t.rest.rot.set(-Math.PI / 2, 0, 0);
      });
      this.knife.rest.pos.set(-1.9 - 0.05, 0.004, 2.55);
      this.knife.rest.rot.set(0, 0.0, 0);
      this.brush.rest.pos.set(1.95, 0.05, 2.0);
      this.brush.rest.rot.set(Math.PI / 2, 0, 0);
    } else {
      this.canvasGroup.position.set(-0.4 - cw / 2, 0, 0);
      this.paletteCenter.set(2.25, 0, 0.05);
      const sp = 0.38;
      this.tubes.forEach((t, i) => {
        t.rest.pos.set(5.45, 0.115, (i - (n - 1) / 2) * sp);
        t.rest.rot.set(0, 0, Math.PI / 2);
      });
      this.knife.rest.pos.set(0.95, 0.004, 1.78);
      this.knife.rest.rot.set(0, -Math.PI / 2 + 0.1, 0);
      this.brush.rest.pos.set(2.05, 0.05, 1.85);
      this.brush.rest.rot.set(0, 0.06, -Math.PI / 2);
    }
    this.palette.position.copy(this.paletteCenter);
    this.gridX0 = this.paletteCenter.x - this.gridWW / 2;
    this.gridZ0 = this.paletteCenter.z - this.gridDD / 2;
    for (const t of [...this.tubes, this.knife, this.brush]) if (!t.active) this.placeRest(t);
    this.fit(true);
  }

  private placeRest(t: ToolObj): void {
    t.group.position.copy(t.rest.pos);
    t.group.rotation.copy(t.rest.rot);
  }

  /** World points that must be framed for a focus. */
  private framePoints(focus: Focus): THREE.Vector3[] {
    const pts: THREE.Vector3[] = [];
    const box = (cx: number, cz: number, hw: number, hd: number, y = 0.1) => {
      pts.push(new THREE.Vector3(cx - hw, y, cz - hd), new THREE.Vector3(cx + hw, y, cz - hd), new THREE.Vector3(cx - hw, y, cz + hd), new THREE.Vector3(cx + hw, y, cz + hd));
    };
    const c = this.canvasGroup.position, [cw, cd] = [this.canvasSize.x, this.canvasSize.y];
    const p = this.paletteCenter;
    if (focus === 'paint') {
      box(c.x, c.z, cw / 2 + 0.06, cd / 2 + 0.06, CANVAS_TOP);
      // Keep the near part of the palette in view for dipping the brush.
      if (this.portrait) box(p.x, p.z - PAL.rz * 0.55, PAL.rx * 0.8, PAL.rz * 0.45);
      else box(p.x - PAL.rx * 0.45, p.z, PAL.rx * 0.5, PAL.rz * 0.9);
    } else {
      box(c.x, c.z, cw / 2 + 0.06, cd / 2 + 0.06, CANVAS_TOP);
      box(p.x, p.z, PAL.rx + 0.05, PAL.rz + 0.05);
      for (const t of this.tubes) box(t.rest.pos.x + (this.portrait ? 0 : -0.5), t.rest.pos.z + (this.portrait ? -0.5 : 0), this.portrait ? 0.15 : 0.55, this.portrait ? 0.55 : 0.15, 0.2);
      if (this.portrait) box(0, 3.25, 1.95, 0.55, 0.2);
      else box(1.75, 1.82, 1.2, 0.18, 0.1);
    }
    return pts;
  }

  setFocus(f: Focus): void {
    if (f === this.focus) return;
    this.focus = f;
    this.fit(false);
  }

  /** Fit the focus points into the free area between the HUD insets. */
  private fit(instant: boolean): void {
    const pts = this.framePoints(this.focus);
    const availW = Math.max(50, this.w - this.insets.left - this.insets.right);
    const availH = Math.max(50, this.h - this.insets.top - this.insets.bottom);
    const box = new THREE.Box3().setFromPoints(pts);
    const target = box.getCenter(new THREE.Vector3());
    const cam = this.camera.clone();
    cam.clearViewOffset();
    const dir = new THREE.Vector3(0, Math.sin(this.TILT), Math.cos(this.TILT));
    const proj = (d: number) => {
      cam.position.copy(target).addScaledVector(dir, d);
      cam.lookAt(target);
      cam.updateMatrixWorld();
      cam.updateProjectionMatrix();
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of pts) {
        const v = p.clone().project(cam);
        const x = (v.x * 0.5 + 0.5) * this.w, y = (-v.y * 0.5 + 0.5) * this.h;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      return { x0, y0, x1, y1 };
    };
    let lo = 1, hi = 60;
    for (let i = 0; i < 28; i++) {
      const m = (lo + hi) / 2;
      const b = proj(m);
      if (b.x1 - b.x0 <= availW * 0.97 && b.y1 - b.y0 <= availH * 0.97) hi = m;
      else lo = m;
    }
    const b = proj(hi);
    const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    const wantX = this.insets.left + availW / 2, wantY = this.insets.top + availH / 2;
    const to = { target, dist: hi, ox: cx - wantX, oy: cy - wantY };
    if (instant) {
      Object.assign(this.camFrom, { target: to.target.clone(), dist: to.dist, ox: to.ox, oy: to.oy });
      Object.assign(this.camTo, { target: to.target.clone(), dist: to.dist, ox: to.ox, oy: to.oy });
      this.camT = 1;
    } else {
      const cur = this.currentCam();
      Object.assign(this.camFrom, cur);
      Object.assign(this.camTo, to);
      this.camT = 0;
      this.camStart = performance.now();
    }
    this.applyCam();
  }

  private currentCam(): { target: THREE.Vector3; dist: number; ox: number; oy: number } {
    const e = this.camT >= 1 ? 1 : 1 - (1 - this.camT) ** 3;
    return {
      target: this.camFrom.target.clone().lerp(this.camTo.target, e),
      dist: this.camFrom.dist + (this.camTo.dist - this.camFrom.dist) * e,
      ox: this.camFrom.ox + (this.camTo.ox - this.camFrom.ox) * e,
      oy: this.camFrom.oy + (this.camTo.oy - this.camFrom.oy) * e,
    };
  }

  private applyCam(): void {
    const c = this.currentCam();
    const dir = new THREE.Vector3(0, Math.sin(this.TILT), Math.cos(this.TILT));
    this.camera.position.copy(c.target).addScaledVector(dir, c.dist);
    this.camera.lookAt(c.target);
    this.camera.setViewOffset(this.w, this.h, c.ox, c.oy, this.w, this.h);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    this.invalidate();
  }

  get transitioning(): boolean {
    return this.camT < 1;
  }

  // ------------------------------------------------------------ picking
  private setRay(cx: number, cy: number): void {
    const r = this.canvas.getBoundingClientRect();
    this.ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera);
  }

  /** The tool under the pointer (tubes, knife, brush). */
  pickTool(cx: number, cy: number): { kind: ToolKind; index?: number } | null {
    this.setRay(cx, cy);
    // The tool already in hand is never picked: it hovers over the palette, under the pointer.
    const objs = [...this.tubes, this.knife, this.brush].filter((t) => !t.active && t.lift < 0.05).map((t) => t.group);
    const hit = this.ray.intersectObjects(objs, true)[0];
    if (hit) return hit.object.userData.tool ?? null;
    // Generous touch radius: the nearest resting tool within ~26 px.
    let best: { kind: ToolKind; index?: number } | null = null, bd = 26;
    const tools: [ToolObj, { kind: ToolKind; index?: number }][] = [
      ...this.tubes.map((t, i) => [t, { kind: 'tube', index: i }] as [ToolObj, { kind: ToolKind; index?: number }]),
      [this.knife, { kind: 'knife' }],
      [this.brush, { kind: 'brush' }],
    ];
    for (const [t, info] of tools) {
      if (t.active) continue;
      const s = this.toScreen(t.group.position);
      const d = Math.hypot(s.x - cx, s.y - cy);
      if (d < bd) { bd = d; best = info; }
    }
    return best;
  }

  /** Pointer on the palette's paint grid (cell coordinates), or null off the palette. */
  pickPalette(cx: number, cy: number, loose = false): { x: number; y: number; world: THREE.Vector3 } | null {
    this.setRay(cx, cy);
    this.plane.constant = -PAL_TOP;
    const p = new THREE.Vector3();
    if (!this.ray.ray.intersectPlane(this.plane, p)) return null;
    const lx = p.x - this.paletteCenter.x, lz = p.z - this.paletteCenter.z;
    if (!loose && !inPaletteShape(lx, lz, 0)) return null;
    return { x: ((p.x - this.gridX0) / this.gridWW) * GRID_W, y: ((this.gridZ0 + this.gridDD - p.z) / this.gridDD) * GRID_H, world: p };
  }

  /** Pointer on the painting (image uv: u right, v down), or null. */
  pickPainting(cx: number, cy: number): { u: number; v: number; world: THREE.Vector3 } | null {
    this.setRay(cx, cy);
    this.plane.constant = -CANVAS_TOP;
    const p = new THREE.Vector3();
    if (!this.ray.ray.intersectPlane(this.plane, p)) return null;
    const c = this.canvasGroup.position;
    const u = (p.x - c.x) / this.canvasSize.x + 0.5;
    const v = (p.z - c.z) / this.canvasSize.y + 0.5;
    if (u < 0 || v < 0 || u > 1 || v > 1) return null;
    return { u, v, world: p };
  }

  gridToWorld(x: number, y: number, out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(this.gridX0 + (x / GRID_W) * this.gridWW, PAL_TOP + this.sim.heightOf(this.sim.amountAt(x, y)), this.gridZ0 + this.gridDD - (y / GRID_H) * this.gridDD);
  }

  paintingToWorld(u: number, v: number): THREE.Vector3 {
    const c = this.canvasGroup.position;
    return new THREE.Vector3(c.x + (u - 0.5) * this.canvasSize.x, CANVAS_TOP, c.z + (v - 0.5) * this.canvasSize.y);
  }

  toScreen(p: THREE.Vector3): { x: number; y: number } {
    const v = p.clone().project(this.camera);
    const r = this.canvas.getBoundingClientRect();
    return { x: r.left + (v.x * 0.5 + 0.5) * r.width, y: r.top + (-v.y * 0.5 + 0.5) * r.height };
  }

  /** Screen rectangle of the painting (for tests and the HUD). */
  paintingRect(): { x: number; y: number; w: number; h: number } {
    const c = this.canvasGroup.position, [w, d] = [this.canvasSize.x, this.canvasSize.y];
    const ps = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => this.toScreen(new THREE.Vector3(c.x + (a * w) / 2, CANVAS_TOP, c.z + (b * d) / 2)));
    const xs = ps.map((p) => p.x), ys = ps.map((p) => p.y);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }

  /** Screen centre of a palette cell. */
  gridToScreen(x: number, y: number): { x: number; y: number } {
    return this.toScreen(this.gridToWorld(x, y));
  }

  /** Screen point of a resting tool. */
  toolScreen(kind: ToolKind, index = 0): { x: number; y: number } {
    const t = kind === 'tube' ? this.tubes[index] : kind === 'knife' ? this.knife : this.brush;
    return this.toScreen(t.rest.pos);
  }

  // ------------------------------------------------------------ tools
  /** Which tool is in hand (null: all resting). */
  setActive(kind: ToolKind | null, index = 0): void {
    this.tubes.forEach((t, i) => (t.active = kind === 'tube' && i === index));
    this.knife.active = kind === 'knife';
    this.brush.active = kind === 'brush';
    const t = kind === 'tube' ? this.tubes[index] : kind === 'knife' ? this.knife : kind === 'brush' ? this.brush : null;
    if (t) {
      // Start hovering over the near side of the palette until the pointer says where.
      const p = this.paletteCenter;
      if (t.hand.lengthSq() === 0 || !t.lift) t.hand.set(p.x + (this.portrait ? 0.4 : 0.6), PAL_TOP, p.z + (this.portrait ? 0.5 : 0.35));
    }
    this.invalidate();
  }

  setHand(kind: ToolKind, world: THREE.Vector3, index = 0): void {
    const t = kind === 'tube' ? this.tubes[index] : kind === 'knife' ? this.knife : this.brush;
    t.hand.copy(world);
    this.invalidate();
  }

  setSqueeze(index: number, v: number, rgb: RGB | null): void {
    const t = this.tubes[index];
    t.squeeze = v;
    const show = !!rgb && v > 0.02;
    this.stream.visible = show;
    if (show) (this.stream.material as THREE.MeshPhysicalMaterial).color.setRGB(rgb![0], rgb![1], rgb![2], THREE.SRGBColorSpace);
    this.invalidate();
  }

  setBrushColor(rgb: RGB | null): void {
    if (rgb) this.brush.tipMat.color.setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace);
    else this.brush.tipMat.color.set(0xd9c7a2);
    this.brush.tipMat.roughness = rgb ? 0.25 : 0.6;
    this.invalidate();
  }

  // ------------------------------------------------------------ frame
  /** Advance animations and draw. Returns true while something is still moving. */
  frame(dt: number): boolean {
    this.time += dt;
    let moving = false;
    if (this.camT < 1) {
      // Wall-clock time, so the move never drags on slow frames.
      this.camT = Math.min(1, (performance.now() - this.camStart) / 500);
      this.applyCam();
      moving = true;
    }
    if (this.sim.flush()) {
      this.colorTex.needsUpdate = this.normalTex.needsUpdate = this.heightTex.needsUpdate = true;
      this.dirty = true;
    }
    for (const t of this.tubes) moving = this.animateTube(t, dt) || moving;
    moving = this.animateTool(this.knife, dt, 'knife') || moving;
    moving = this.animateTool(this.brush, dt, 'brush') || moving;
    if (moving) this.dirty = true;
    if (this.dirty) {
      this.renderer.render(this.scene, this.camera);
      this.dirty = false;
    }
    return moving;
  }

  forceRender(): void {
    this.renderer.render(this.scene, this.camera);
  }

  private approach(t: ToolObj, dt: number): boolean {
    const target = t.active ? 1 : 0;
    const prev = t.lift;
    t.lift += (target - t.lift) * Math.min(1, dt * 12);
    if (Math.abs(target - t.lift) < 0.002) t.lift = target;
    return t.lift !== prev;
  }

  private animateTube(t: ToolObj & { body: THREE.Group; tipY: number; squeeze: number; id: number; cap: THREE.Mesh }, dt: number): boolean {
    const m = this.approach(t, dt);
    // Cap off while the tube is in hand.
    t.cap.visible = t.lift < 0.5;
    const e = t.lift * t.lift * (3 - 2 * t.lift);
    // In hand: nozzle down over the pointer, body leaning back towards the viewer.
    const tilt = 0.55;
    const hand = t.hand.clone();
    const lift = 0.2 + 0.06 * (1 - t.squeeze);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI - tilt, 0, 0));
    const axis = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    const handPos = hand.clone().add(new THREE.Vector3(0, lift, 0)).addScaledVector(axis, -t.tipY);
    const restQ = new THREE.Quaternion().setFromEuler(t.rest.rot);
    t.group.position.lerpVectors(t.rest.pos, handPos, e);
    t.group.position.y += Math.sin(e * Math.PI) * 0.35;
    t.group.quaternion.slerpQuaternions(restQ, q, e);
    // Squeeze: the body pinches in the middle and shortens a touch.
    const s = t.squeeze;
    t.body.scale.set(1 - 0.16 * s, 1 - 0.04 * s, 1 - 0.3 * s);
    if (t.active && s > 0.02) {
      const tip = handPos.clone().addScaledVector(axis, t.tipY + 0.13);
      const ground = hand.clone();
      ground.y += 0.005;
      const mid = tip.clone().add(ground).multiplyScalar(0.5);
      this.stream.position.copy(mid);
      const len = tip.distanceTo(ground);
      const rad = 0.018 + 0.016 * s;
      this.stream.scale.set(rad, len, rad);
      this.stream.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tip.clone().sub(ground).normalize());
    }
    return m || (t.active && s > 0);
  }

  private animateTool(t: ToolObj, dt: number, kind: 'knife' | 'brush'): boolean {
    const m = this.approach(t, dt);
    const e = t.lift * t.lift * (3 - 2 * t.lift);
    const restQ = new THREE.Quaternion().setFromEuler(t.rest.rot);
    let handQ: THREE.Quaternion;
    const handPos = t.hand.clone();
    if (kind === 'knife') {
      // Blade flat on the paint, edge facing the motion.
      const [ax, ay] = this.sim.bladeAxis;
      const yaw = Math.atan2(ax, -ay);
      handQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.18, yaw, 0, 'YXZ'));
      handPos.y = Math.max(handPos.y, PAL_TOP) + 0.01;
    } else {
      // Brush held like a pen: tip on the point, handle leaning back and to the right.
      handQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.62, 0, -0.38, 'XYZ'));
      handPos.y += 0.01;
    }
    t.group.position.lerpVectors(t.rest.pos, handPos, e);
    t.group.position.y += Math.sin(e * Math.PI) * 0.3;
    t.group.quaternion.slerpQuaternions(restQ, handQ, e);
    return m;
  }

  dispose(): void {
    this.renderer.dispose();
    this.colorTex.dispose();
    this.normalTex.dispose();
    this.heightTex.dispose();
  }
}
