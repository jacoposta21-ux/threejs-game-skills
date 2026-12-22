/**
 * Offline renderer for the atelier's 2.5D props (not part of the game bundle).
 * Every prop is modelled here in three.js, lit by one warm "window" key light, a
 * soft room fill and a room environment, with shadows caught on invisible wall /
 * table planes, then rendered on a transparent background. The game uses the
 * resulting WebP sprites as static layers, so all of this costs nothing at runtime.
 *
 *   window.renderProp(name) → PNG data URL (driven by tools/atelier/render_props.cjs)
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.VSMShadowMap;
document.body.appendChild(renderer.domElement);
const pmrem = new THREE.PMREMGenerator(renderer);
const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

// ---------------------------------------------------------------- helpers
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const R = (a: number, b: number) => a + (b - a) * rnd();
const col = (h: string) => new THREE.Color(h);

function noise2(): (x: number, y: number) => number {
  const p = new Float32Array(256 * 256).map(() => rnd());
  const at = (x: number, y: number) => p[((y & 255) << 8) | (x & 255)];
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}
const N = noise2();
const fbm = (x: number, y: number) => N(x, y) * 0.5 + N(x * 2.1, y * 2.1) * 0.25 + N(x * 4.3, y * 4.3) * 0.125 + N(x * 8.7, y * 8.7) * 0.0625;

/** Wood grain texture: long fibres along U, growth rings, a few knots, optional plank seams. */
function woodTexture(base: string, planks = 0, w = 1024, h = 256, wide = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  const im = g.createImageData(w, h);
  const b = col(base);
  const knots = Array.from({ length: 3 }, () => [R(0, w), R(0, h), R(18, 36)]);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let yy = y + fbm(x * 0.004, y * 0.02) * 60;
      for (const [kx, ky, kr] of knots) {
        const dx = (x - kx) / (kr * 3), dy = (y - ky) / kr;
        const d = dx * dx + dy * dy;
        yy += (ky - y) * Math.exp(-d) * 0.9;
      }
      const ring = 0.5 + 0.5 * Math.sin(yy * 0.32 + fbm(x * 0.01, y * 0.05) * 6);
      const fibre = fbm(x * 0.012, y * 0.55);
      const streak = fbm(x * 0.003, y * 0.08);
      let k = 0.8 + ring * 0.1 + (fibre - 0.5) * 0.24 + (streak - 0.5) * 0.28;
      if (planks > 0) {
        const py = (y / h) * planks;
        const seam = Math.abs(py - Math.round(py));
        if (seam < 0.01) k *= 0.42;
        else if (seam < 0.022) k *= 0.72;
        k *= 0.94 + 0.12 * N(Math.floor(py) * 9.1, 3.3);
      }
      const i = (y * w + x) * 4;
      im.data[i] = Math.min(255, b.r * 255 * k);
      im.data[i + 1] = Math.min(255, b.g * 255 * k * 0.98);
      im.data[i + 2] = Math.min(255, b.b * 255 * k * 0.95);
      im.data[i + 3] = 255;
    }
  }
  g.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

const WOOD = { oak: '#CFA273', walnut: '#7A4C2C', easel: '#B5835A', pale: '#D2A26C', dark: '#5C3A22' };
const woodCache = new Map<string, THREE.CanvasTexture>();
function wood(tone: keyof typeof WOOD, opts: { along?: 'x' | 'y'; repeat?: [number, number]; planks?: number; rough?: number; wide?: boolean } = {}): THREE.MeshStandardMaterial {
  const key = tone + (opts.planks ?? 0) + (opts.wide ? 'w' : '');
  let t = woodCache.get(key);
  if (!t) woodCache.set(key, (t = opts.wide ? woodTexture(WOOD[tone], opts.planks ?? 0, 2560, 640) : woodTexture(WOOD[tone], opts.planks ?? 0)));
  const tex = t.clone();
  tex.needsUpdate = true;
  tex.repeat.set(...(opts.repeat ?? [1, 1]));
  if (opts.along === 'y') tex.rotation = Math.PI / 2;
  return new THREE.MeshStandardMaterial({ map: tex, roughness: opts.rough ?? 0.62, metalness: 0, envMapIntensity: 0.5 });
}
const std = (color: string, rough = 0.6, metal = 0, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, envMapIntensity: 0.6, ...extra });
const glass = (tint = '#ffffff', opacity = 0.32) =>
  new THREE.MeshPhysicalMaterial({ color: tint, roughness: 0.06, metalness: 0, transmission: 0.9, thickness: 0.06, ior: 1.45, transparent: true, opacity, envMapIntensity: 1.2, clearcoat: 1, clearcoatRoughness: 0.05 });

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
/** Place an object and return it. */
const at = <T extends THREE.Object3D>(o: T, x: number, y: number, z: number): T => { o.position.set(x, y, z); return o; };
const rbox = (w: number, h: number, d: number, r = 0.02, seg = 3) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3));

/** Invisible plane that only shows the shadows falling on it. */
function catcher(w: number, h: number, opacity = 0.32): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.ShadowMaterial({ opacity, color: 0x24170c }));
  m.receiveShadow = true;
  m.userData.helper = true;
  return m;
}

let blobTex: THREE.CanvasTexture | null = null;
/** Soft ambient-occlusion blob under an object resting on a surface. */
function blob(w: number, d: number, opacity = 0.5): THREE.Mesh {
  if (!blobTex) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(30,18,8,1)');
    gr.addColorStop(0.45, 'rgba(30,18,8,0.55)');
    gr.addColorStop(1, 'rgba(30,18,8,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
    blobTex = new THREE.CanvasTexture(c);
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, opacity, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.userData.helper = true;
  m.renderOrder = -1;
  return m;
}

function lathe(profile: [number, number][], seg = 48): THREE.LatheGeometry {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg);
}

// ---------------------------------------------------------------- scene + framing
interface Shot {
  root: THREE.Object3D;
  /** Camera azimuth (deg, + = from the right) and elevation (deg, + = from above). */
  az?: number;
  el?: number;
  ppu: number; // pixels per world unit
  margin?: [number, number, number, number]; // left, right, top, bottom in world units
  key?: THREE.Vector3; // key light direction (from)
  keyI?: number;
  fill?: number;
  exposure?: number;
  maxPx?: number;
}

function shoot(s: Shot): string {
  const scene = new THREE.Scene();
  scene.environment = envTex;
  scene.environmentIntensity = 0.55;
  scene.add(s.root);
  const hemi = new THREE.HemisphereLight(0xfff1dc, 0x5a4632, s.fill ?? 1.0);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffe0b2, s.keyI ?? 2.6);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.radius = 10;
  key.shadow.blurSamples = 20;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.01;

  // Framing box: the visible (non-helper) meshes.
  s.root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  s.root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && !o.userData.helper && !o.userData.noFit) box.expandByObject(o, true);
  });
  const ctr = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3()).length();
  const kd = (s.key ?? new THREE.Vector3(-0.35, 1.0, 0.9)).clone().normalize();
  key.position.copy(ctr).addScaledVector(kd, size * 2);
  key.target.position.copy(ctr);
  const sc = key.shadow.camera as THREE.OrthographicCamera;
  sc.left = sc.bottom = -size * 1.6;
  sc.right = sc.top = size * 1.6;
  sc.near = 0.01;
  sc.far = size * 5;
  scene.add(key, key.target);

  const az = THREE.MathUtils.degToRad(s.az ?? 0), el = THREE.MathUtils.degToRad(s.el ?? 8);
  const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, size * 10);
  cam.position.copy(ctr).addScaledVector(dir, size * 3);
  cam.lookAt(ctr);
  cam.updateMatrixWorld(true);
  const inv = cam.matrixWorldInverse;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < 8; i++) {
    const p = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(inv);
    x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
  }
  const [ml, mr, mt, mb] = s.margin ?? [0.05, 0.05, 0.05, 0.05];
  cam.left = x0 - ml; cam.right = x1 + mr; cam.top = y1 + mt; cam.bottom = y0 - mb;
  cam.updateProjectionMatrix();
  let w = Math.round((cam.right - cam.left) * s.ppu), h = Math.round((cam.top - cam.bottom) * s.ppu);
  const max = s.maxPx ?? 4096;
  if (Math.max(w, h) > max) { const k = max / Math.max(w, h); w = Math.round(w * k); h = Math.round(h * k); }
  renderer.toneMappingExposure = s.exposure ?? 1.05;
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);
  renderer.render(scene, cam);
  return renderer.domElement.toDataURL('image/png');
}

// ---------------------------------------------------------------- props
const archShape = (w: number, h: number, inset = 0): THREE.Shape => {
  const r = w / 2 - inset, s = new THREE.Shape();
  s.moveTo(-r, inset);
  s.lineTo(-r, h - w / 2);
  s.absarc(0, h - w / 2, r, Math.PI, 0, true);
  s.lineTo(r, inset);
  s.lineTo(-r, inset);
  return s;
};

function exteriorTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 768;
  const g = c.getContext('2d')!;
  const sky = g.createLinearGradient(0, 0, 0, 768);
  sky.addColorStop(0, '#F9DFA6');
  sky.addColorStop(0.45, '#FFF0CC');
  sky.addColorStop(1, '#F3D398');
  g.fillStyle = sky;
  g.fillRect(0, 0, 512, 768);
  const sun = g.createRadialGradient(380, 150, 0, 380, 150, 320);
  sun.addColorStop(0, 'rgba(255,250,232,1)');
  sun.addColorStop(0.35, 'rgba(255,236,190,0.7)');
  sun.addColorStop(1, 'rgba(255,230,180,0)');
  g.fillStyle = sun;
  g.fillRect(0, 0, 512, 768);
  // Distant soft foliage and a garden wall, kept pale (out of focus, bright day).
  g.filter = 'blur(10px)';
  const blobs: [number, number, number, string][] = [];
  for (let i = 0; i < 26; i++) blobs.push([R(-40, 560), R(430, 640), R(50, 120), ['#B9C994', '#A8BC86', '#C8D3A2', '#9DB27C'][i % 4]]);
  for (const [x, y, r, f] of blobs) { g.fillStyle = f; g.globalAlpha = 0.75; g.beginPath(); g.ellipse(x, y, r, r * 0.8, 0, 0, Math.PI * 2); g.fill(); }
  g.globalAlpha = 0.9;
  g.fillStyle = '#D9C4A0';
  g.fillRect(-20, 640, 560, 160);
  for (let i = 0; i < 14; i++) { g.fillStyle = ['#94AE72', '#7E9C62', '#A9BF84'][i % 3]; g.beginPath(); g.ellipse(R(-20, 540), R(600, 700), R(40, 90), R(30, 60), 0, 0, Math.PI * 2); g.fill(); }
  g.filter = 'none';
  g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function buildWindow(): Shot {
  const root = new THREE.Group();
  const W = 2.2, H = 3.6, F = 0.16;
  const frameMat = std('#EFE6D3', 0.55);
  const plaster = std('#B8C1A8', 0.95);
  // Opening reveal (wall thickness) and the exterior view.
  const reveal = new THREE.Shape();
  const outer = archShape(W + 0.5, H + 0.25, 0);
  reveal.curves = outer.curves;
  const hole = archShape(W, H, 0);
  outer.holes.push(new THREE.Path(hole.getPoints(64)));
  const view = mesh(new THREE.ShapeGeometry(archShape(W, H), 48), new THREE.MeshBasicMaterial({ map: exteriorTexture(), toneMapped: false }), 0, 0, -0.55);
  view.castShadow = false;
  (view.material as THREE.MeshBasicMaterial).map!.repeat.set(1 / W, 1 / H);
  (view.material as THREE.MeshBasicMaterial).map!.offset.set(0.5, 0);
  root.add(view);
  // Reveal: extrude the opening outline backwards.
  const revealGeo = new THREE.ExtrudeGeometry(new THREE.Shape(archShape(W + 0.02, H + 0.01).getPoints(64)), { depth: 0.55, bevelEnabled: false, curveSegments: 48 });
  const hidden = new THREE.MeshBasicMaterial({ visible: false });
  const revealMesh = new THREE.Mesh(revealGeo, [hidden, new THREE.MeshStandardMaterial({ color: '#D3D6BE', roughness: 0.95, side: THREE.BackSide })]);
  revealMesh.position.z = -0.55;
  revealMesh.receiveShadow = true;
  root.add(revealMesh);
  // Frame: outer casing ring, sashes and mullions.
  const casing = new THREE.Shape(archShape(W + 0.42, H + 0.2).getPoints(80));
  casing.holes.push(new THREE.Path(archShape(W, H).getPoints(80).reverse()));
  root.add(mesh(new THREE.ExtrudeGeometry(casing, { depth: 0.1, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 3, curveSegments: 64 }), frameMat, 0, -0.1, 0));
  const sashZ = -0.32;
  const bar = (w: number, h: number, x: number, y: number) => root.add(mesh(rbox(w, h, 0.09, 0.02), frameMat, x, y, sashZ));
  bar(F * 0.6, H - 0.05, 0, (H - 0.05) / 2 + 0.02);
  for (const y of [H * 0.28, H * 0.56]) bar(W, F * 0.55, 0, y);
  const archBar = new THREE.Shape(archShape(W - 0.1, H - 0.05).getPoints(64));
  archBar.holes.push(new THREE.Path(archShape(W - 0.24, H - 0.12).getPoints(64).reverse()));
  root.add(mesh(new THREE.ExtrudeGeometry(archBar, { depth: 0.08, bevelEnabled: false, curveSegments: 48 }), frameMat, 0, 0, sashZ - 0.04));
  // Glass sheen.
  const sheen = mesh(new THREE.ShapeGeometry(archShape(W, H), 48), new THREE.MeshPhysicalMaterial({ color: '#ffffff', transparent: true, opacity: 0.05, roughness: 0.02, envMapIntensity: 1.2 }), 0, 0, sashZ - 0.06);
  sheen.castShadow = false;
  root.add(sheen);
  // Sill with a small pot and a bottle on it.
  root.add(mesh(rbox(W + 0.75, 0.13, 0.62, 0.04), std('#E9DFCA', 0.5), 0, -0.07, -0.08));
  const pot = mesh(lathe([[0, 0], [0.14, 0], [0.17, 0.2], [0.19, 0.22], [0.19, 0.26], [0, 0.26]]), std('#C2734B', 0.8), -0.62, 0, 0.02);
  root.add(pot);
  for (let i = 0; i < 9; i++) {
    const l = mesh(new THREE.SphereGeometry(R(0.06, 0.1), 16, 12), std(['#5D8A47', '#6F9C52', '#4E763D'][i % 3], 0.7), -0.62 + R(-0.12, 0.12), 0.32 + R(0, 0.22), 0.02 + R(-0.08, 0.08));
    l.scale.set(1, 1.5, 0.6);
    l.rotation.z = R(-0.6, 0.6);
    root.add(l);
  }
  const bottle = mesh(lathe([[0, 0], [0.1, 0], [0.11, 0.05], [0.11, 0.32], [0.05, 0.42], [0.04, 0.55], [0.05, 0.58], [0, 0.58]]), glass('#CFE3D6', 0.5), 0.7, 0, 0.0);
  root.add(bottle);
  const wallC = catcher(8, 8, 0.28);
  wallC.position.set(0, 1.5, -0.001);
  root.add(wallC);
  void plaster;
  return { root, az: -14, el: 6, ppu: 220, margin: [0.25, 0.4, 0.15, 0.35], key: new THREE.Vector3(0.6, 0.55, 0.8), keyI: 1.8 };
}

function book(w: number, h: number, d: number, color: string, band = '#D9B46A'): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(rbox(w, h, d, 0.015), std(color, 0.75), 0, h / 2, 0));
  // Page block visible at the top, slightly recessed.
  g.add(mesh(new THREE.BoxGeometry(w * 0.86, 0.012, d * 0.9), std('#EFE5CF', 0.9), 0, h - 0.002, -0.01));
  for (const y of [h * 0.12, h * 0.82]) g.add(mesh(new THREE.BoxGeometry(w * 1.01, 0.014, 0.02), std(band, 0.35, 0.6), 0, y, d / 2 + 0.002));
  g.add(mesh(new THREE.BoxGeometry(w * 0.55, h * 0.14, 0.01), std('#F0E6CF', 0.8), 0, h * 0.5, d / 2 + 0.004));
  return g;
}

function brushGroup(n: number, colors: string[]): THREE.Group {
  const g = new THREE.Group();
  for (let i = 0; i < n; i++) {
    const b = new THREE.Group();
    const len = R(0.9, 1.25);
    b.add(mesh(new THREE.CylinderGeometry(0.018, 0.028, len, 12), std(['#8B4A2B', '#C9A26B', '#2E2A26', '#A33A2A', '#E3D3B2'][i % 5], 0.45), 0, len / 2, 0));
    b.add(mesh(new THREE.CylinderGeometry(0.026, 0.02, 0.12, 12), std('#C8C2B4', 0.28, 1), 0, len + 0.06, 0));
    const tip = mesh(new THREE.ConeGeometry(0.03, 0.16, 12), std(colors[i % colors.length], 0.55), 0, len + 0.2, 0);
    tip.scale.set(1, 1, 0.75);
    b.add(tip);
    b.rotation.z = R(-0.32, 0.32);
    b.rotation.x = R(-0.15, 0.1);
    b.position.set(R(-0.08, 0.08), 0, R(-0.06, 0.06));
    g.add(b);
  }
  return g;
}

function powderJar(color: string, lid = '#8C6A48', h = 0.34): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(lathe([[0, 0], [0.13, 0], [0.14, 0.02], [0.14, h - 0.04], [0.12, h - 0.02], [0.12, h], [0, h]]), glass('#E8F0EA', 0.45)));
  const p = mesh(new THREE.CylinderGeometry(0.125, 0.125, h * 0.55, 32), std(color, 0.9), 0, h * 0.29, 0);
  p.castShadow = false;
  g.add(p);
  g.add(mesh(new THREE.CylinderGeometry(0.135, 0.135, 0.07, 32), std(lid, 0.6), 0, h + 0.03, 0));
  return g;
}

function smallPlant(x: number, y: number, z: number, scale = 1): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(lathe([[0, 0], [0.13, 0], [0.16, 0.2], [0.17, 0.24], [0, 0.24]]), std('#E7DCC6', 0.5)));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const leaf = mesh(new THREE.SphereGeometry(0.07, 14, 10), std(i % 2 ? '#7FA866' : '#5F8C4C', 0.6), Math.cos(a) * 0.07, 0.3 + R(0, 0.12), Math.sin(a) * 0.07);
    leaf.scale.set(0.7, 1.9, 0.55);
    leaf.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
    g.add(leaf);
  }
  g.position.set(x, y, z);
  g.scale.setScalar(scale);
  return g;
}

function buildShelf(): Shot {
  const root = new THREE.Group();
  const L = 3.8, T = 0.12, D = 0.62;
  root.add(mesh(rbox(L, T, D, 0.03), wood('walnut', { repeat: [2, 0.4] }), 0, -T / 2, 0));
  // Wooden corbels.
  const corbel = new THREE.Shape();
  corbel.moveTo(0, 0); corbel.lineTo(0.5, 0); corbel.quadraticCurveTo(0.12, 0.05, 0, -0.55); corbel.lineTo(0, 0);
  for (const x of [-1.35, 1.35]) {
    const m = mesh(new THREE.ExtrudeGeometry(corbel, { depth: 0.1, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2 }), wood('walnut'), x - 0.05, -T, -D / 2);
    m.rotation.y = -Math.PI / 2;
    root.add(m);
  }
  // Books.
  let x = -1.75;
  const books: [number, number, string][] = [[0.15, 0.82, '#7E3B2E'], [0.12, 0.9, '#3F5B4C'], [0.17, 0.74, '#C49A4A'], [0.11, 0.86, '#2F4A63'], [0.14, 0.78, '#E2D4B4'], [0.13, 0.7, '#9A5B3C']];
  for (const [w, h, c] of books) { const b = book(w, h, 0.5, c); b.position.set(x + w / 2, 0, 0); root.add(b); x += w + 0.008; }
  const lean = book(0.13, 0.8, 0.5, '#5B6B7E');
  lean.position.set(x + 0.28, 0, 0);
  lean.rotation.z = 0.36;
  root.add(lean);
  // Lying stack with a plant on top.
  let y = 0;
  for (const [h, c, w] of [[0.11, '#5E4A7A', 0.95], [0.09, '#B5643D', 0.86], [0.1, '#E6D7B5', 0.8]] as [number, string, number][]) {
    root.add(mesh(rbox(w, h, 0.56, 0.015), std(c, 0.75), 0.55, y + h / 2, 0));
    root.add(mesh(new THREE.BoxGeometry(w - 0.06, h * 0.8, 0.012), std('#F1E8D3', 0.9), 0.55, y + h / 2, 0.285));
    y += h;
  }
  root.add(smallPlant(0.55, y, 0, 1.15));
  // Pigment jars and a jug of brushes.
  root.add(at(powderJar('#1E4E9C'), 1.25, 0, 0.08));
  root.add(at(powderJar('#C9442E', '#6A4C34', 0.28), 1.55, 0, 0.1));
  const jug = new THREE.Group();
  jug.add(mesh(lathe([[0, 0], [0.14, 0], [0.17, 0.1], [0.15, 0.36], [0.12, 0.42], [0.14, 0.46], [0, 0.46]]), std('#4D6F78', 0.4)));
  const br = brushGroup(4, ['#E9C46A', '#C44536', '#2A6F97', '#F2EBDD']);
  br.scale.setScalar(0.5);
  br.position.y = 0.1;
  jug.add(br);
  jug.position.set(1.78, 0, -0.05);
  root.add(jug);
  const wallC = catcher(8, 6, 0.22);
  wallC.position.set(0, 0, -D / 2 - 0.001);
  root.add(wallC);
  return { root, az: 0, el: 10, ppu: 200, margin: [0.12, 0.3, 0.08, 0.35], key: new THREE.Vector3(-0.4, 0.9, 1.0) };
}

function heartLeaf(len: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, 0.1 * len);
  s.bezierCurveTo(-0.25 * len, -0.06 * len, -0.58 * len, 0.22 * len, -0.44 * len, 0.55 * len);
  s.bezierCurveTo(-0.32 * len, 0.84 * len, -0.08 * len, 0.98 * len, 0, 1.12 * len);
  s.bezierCurveTo(0.08 * len, 0.98 * len, 0.32 * len, 0.84 * len, 0.44 * len, 0.55 * len);
  s.bezierCurveTo(0.58 * len, 0.22 * len, 0.25 * len, -0.06 * len, 0, 0.1 * len);
  const g = new THREE.ShapeGeometry(s, 10);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    p.setZ(i, Math.abs(x) * 0.35 - (y / len) * (y / len) * 0.12 * len);
  }
  g.computeVertexNormals();
  return g;
}

function vine(from: THREE.Vector3, pts: THREE.Vector3[], leafLen: number, root: THREE.Group, greens: string[]): void {
  const curve = new THREE.CatmullRomCurve3([from, ...pts]);
  root.add(mesh(new THREE.TubeGeometry(curve, 64, 0.012, 6), std('#5E7B42', 0.7)));
  const n = Math.floor(curve.getLength() / 0.13);
  for (let i = 1; i <= n; i++) {
    const t = i / (n + 0.5);
    const p = curve.getPointAt(t);
    const side = i % 2 ? 1 : -1;
    const k = leafLen * (1 - t * 0.45) * R(0.8, 1.1);
    const leaf = new THREE.Mesh(heartLeaf(k), new THREE.MeshStandardMaterial({ color: greens[i % greens.length], roughness: 0.55, side: THREE.DoubleSide, envMapIntensity: 0.6 }));
    leaf.castShadow = true;
    leaf.receiveShadow = true;
    leaf.position.copy(p);
    leaf.rotation.set(R(-0.9, -0.3), R(-0.6, 0.6), side * R(1.6, 2.6));
    root.add(leaf);
  }
}

function buildIvy(): Shot {
  const root = new THREE.Group();
  // Rope hanger.
  const top = new THREE.Vector3(0, 1.0, 0);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    const end = new THREE.Vector3(Math.cos(a) * 0.3, 0.02, Math.sin(a) * 0.3);
    const c = new THREE.LineCurve3(top, end);
    root.add(mesh(new THREE.TubeGeometry(c, 1, 0.01, 6), std('#C9B08A', 0.9)));
  }
  root.add(mesh(lathe([[0, -0.36], [0.2, -0.36], [0.3, -0.24], [0.34, -0.04], [0.35, 0.02], [0.33, 0.04], [0, 0.04]]), std('#E6DCC8', 0.35)));
  root.add(mesh(new THREE.TorusGeometry(0.335, 0.025, 10, 40), std('#B8714A', 0.6), 0, -0.06, 0).rotateX(Math.PI / 2));
  const greens = ['#4E7A3A', '#6A9A4C', '#80AE58', '#5C8A42', '#93B865'];
  const vines: THREE.Vector3[][] = [
    [new THREE.Vector3(-0.42, -0.4, 0.15), new THREE.Vector3(-0.5, -1.2, 0.2), new THREE.Vector3(-0.38, -2.0, 0.15), new THREE.Vector3(-0.5, -2.7, 0.2)],
    [new THREE.Vector3(0.38, -0.5, 0.18), new THREE.Vector3(0.5, -1.1, 0.2), new THREE.Vector3(0.42, -1.6, 0.25)],
    [new THREE.Vector3(-0.1, -0.6, 0.32), new THREE.Vector3(-0.15, -1.5, 0.35), new THREE.Vector3(-0.05, -2.2, 0.3)],
    [new THREE.Vector3(0.15, -0.45, -0.1), new THREE.Vector3(0.25, -0.95, -0.05)],
  ];
  const starts = [new THREE.Vector3(-0.3, 0.02, 0.1), new THREE.Vector3(0.3, 0.02, 0.1), new THREE.Vector3(0, 0.03, 0.28), new THREE.Vector3(0.1, 0.03, -0.2)];
  vines.forEach((pts, i) => vine(starts[i], pts, 0.2, root, greens));
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const leaf = new THREE.Mesh(heartLeaf(R(0.18, 0.24)), new THREE.MeshStandardMaterial({ color: greens[i % 5], roughness: 0.55, side: THREE.DoubleSide }));
    leaf.castShadow = true;
    leaf.position.set(Math.cos(a) * 0.22, 0.05, Math.sin(a) * 0.22);
    leaf.rotation.set(-0.4, -a + Math.PI / 2, R(-0.5, 0.5));
    root.add(leaf);
  }
  const wallC = catcher(6, 6, 0.2);
  wallC.position.set(0.2, -1.2, -0.45);
  root.add(wallC);
  return { root, az: 0, el: 4, ppu: 170, margin: [0.15, 0.45, 0.02, 0.35], key: new THREE.Vector3(-0.5, 0.8, 1.1) };
}

function monsteraLeaf(size: number): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const slits = [-2.4, -1.9, -1.4, -0.9, 0.9, 1.4, 1.9, 2.4];
  const M = 260;
  for (let i = 0; i <= M; i++) {
    const a = -Math.PI + (i / M) * Math.PI * 2; // a = 0 at the tip (+y)
    const base = Math.abs(a) > 2.95 ? 0.15 : 1;
    let r = (0.55 + 0.45 * Math.cos(a * 0.5) ** 0.6) * base;
    for (const s of slits) {
      const d = Math.abs(a - s);
      if (d < 0.07) r *= 0.42 + d * 6;
    }
    pts.push(new THREE.Vector2(Math.sin(a) * r * size * 0.62, (Math.cos(a) * 0.5 + 0.5) * r * size * 1.1 + 0.05 * size));
  }
  const s = new THREE.Shape(pts);
  for (const [x, y, rx] of [[-0.14, 0.42, 0.04], [0.15, 0.5, 0.035], [-0.16, 0.7, 0.03], [0.13, 0.78, 0.03]]) {
    const hole = new THREE.Path();
    hole.absellipse(x * size, y * size, rx * size, rx * size * 1.8, 0, Math.PI * 2, true, 0.3);
    s.holes.push(hole);
  }
  const g = new THREE.ShapeGeometry(s, 4);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i) / size;
    p.setZ(i, Math.abs(x) * 0.25 - y * y * 0.35 * size);
  }
  g.computeVertexNormals();
  return g;
}

function buildMonstera(): Shot {
  const root = new THREE.Group();
  root.add(mesh(lathe([[0, 0], [0.36, 0], [0.48, 0.7], [0.52, 0.74], [0.52, 0.84], [0, 0.84]], 56), std('#B86B45', 0.85)));
  root.add(mesh(new THREE.TorusGeometry(0.515, 0.03, 10, 56), std('#A65E3B', 0.8), 0, 0.8, 0).rotateX(Math.PI / 2));
  root.add(mesh(new THREE.CylinderGeometry(0.47, 0.47, 0.02, 40), std('#3A2A1C', 1), 0, 0.79, 0));
  const leaves: [number, number, number, number][] = [
    // angle around, lean, height, size
    [0.3, 0.7, 1.0, 1.35], [2.4, 0.8, 0.9, 1.2], [-2.1, 0.75, 1.0, 1.25], [1.2, 0.4, 1.5, 1.15], [-1.0, 0.45, 1.45, 1.2], [3.0, 0.6, 0.7, 1.0], [-0.2, 0.15, 1.85, 1.05], [1.9, 0.55, 1.25, 1.1], [-2.7, 0.6, 1.3, 1.05],
  ];
  leaves.forEach(([ang, lean, h, size], i) => {
    const base = new THREE.Vector3(Math.cos(ang) * 0.08, 0.8, Math.sin(ang) * 0.08);
    const tip = new THREE.Vector3(Math.cos(ang) * lean * 1.4, 0.8 + h, Math.sin(ang) * lean * 0.9);
    const mid = base.clone().lerp(tip, 0.5).add(new THREE.Vector3(0, 0.25, 0));
    root.add(mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(base, mid, tip), 24, 0.022, 6), std('#5E8A46', 0.6)));
    const leaf = new THREE.Mesh(monsteraLeaf(size), new THREE.MeshStandardMaterial({ color: ['#3F6E36', '#4C7D3E', '#38623A', '#56894A'][i % 4], roughness: 0.45, side: THREE.DoubleSide, envMapIntensity: 0.8 }));
    leaf.castShadow = true;
    leaf.receiveShadow = true;
    leaf.position.copy(tip);
    leaf.rotation.order = 'YXZ';
    leaf.rotation.y = -ang + Math.PI / 2;
    leaf.rotation.x = -0.35 - lean * 0.5;
    leaf.position.z += 0.05 * i;
    leaf.rotation.z = R(-0.2, 0.2);
    root.add(leaf);
  });
  const floor = catcher(8, 8, 0.32);
  floor.rotation.x = -Math.PI / 2;
  root.add(floor);
  const b = blob(1.6, 1.0, 0.45);
  b.position.y = 0.002;
  root.add(b);
  return { root, az: 0, el: 6, ppu: 210, margin: [0.2, 0.45, 0.05, 0.12], key: new THREE.Vector3(-0.25, 1.0, 1.3) };
}

function buildBrushJar(): Shot {
  const root = new THREE.Group();
  root.add(mesh(lathe([[0, 0], [0.22, 0], [0.24, 0.04], [0.24, 0.5], [0.26, 0.52], [0.26, 0.56], [0, 0.56]]), std('#C7BFB0', 0.3, 0.85)));
  root.add(mesh(new THREE.CylinderGeometry(0.245, 0.245, 0.16, 40, 1, true), std('#D9C7A0', 0.8), 0, 0.26, 0));
  const br = brushGroup(7, ['#E9C46A', '#C44536', '#2A6F97', '#F2EBDD', '#3B7D4F', '#1C1C1C', '#E07A3F']);
  br.position.y = 0.12;
  root.add(br);
  const floor = catcher(4, 4, 0.34);
  floor.rotation.x = -Math.PI / 2;
  root.add(floor);
  const b = blob(0.9, 0.6, 0.55);
  b.position.y = 0.002;
  root.add(b);
  return { root, az: 10, el: 10, ppu: 260, margin: [0.15, 0.6, 0.05, 0.12] };
}

function buildPalette(): Shot {
  const root = new THREE.Group();
  const s = new THREE.Shape();
  s.moveTo(-0.9, 0);
  s.bezierCurveTo(-0.95, 0.5, -0.4, 0.75, 0.2, 0.7);
  s.bezierCurveTo(0.8, 0.65, 1.05, 0.25, 0.85, -0.15);
  s.bezierCurveTo(0.7, -0.45, 0.35, -0.5, 0.25, -0.3);
  s.bezierCurveTo(0.15, -0.12, -0.1, -0.35, -0.4, -0.42);
  s.bezierCurveTo(-0.75, -0.5, -0.88, -0.3, -0.9, 0);
  const hole = new THREE.Path();
  hole.absellipse(0.52, -0.12, 0.1, 0.09, 0, Math.PI * 2, true);
  s.holes.push(hole);
  const pal = mesh(new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.02, bevelSegments: 3, curveSegments: 40 }), wood('pale', { repeat: [0.5, 0.5], rough: 0.5 }));
  pal.rotation.x = -Math.PI / 2;
  root.add(pal);
  const dabs: [number, number, string][] = [[-0.6, 0.1, '#F4F1EA'], [-0.45, 0.4, '#E9C24A'], [-0.12, 0.52, '#D2452E'], [0.25, 0.5, '#1F4E9C'], [0.58, 0.33, '#3B7D4F'], [-0.3, -0.12, '#7A4A2C'], [0.0, 0.18, '#6F8FC0']];
  for (const [x, z, c] of dabs) {
    const d = mesh(new THREE.SphereGeometry(0.1, 20, 14), std(c, 0.28, 0, { envMapIntensity: 1 }), x, 0.07, -z);
    d.scale.set(R(0.9, 1.3), 0.32, R(0.8, 1.1));
    root.add(d);
  }
  const brush = brushGroup(1, ['#D2452E']);
  brush.rotation.set(0, 0.3, -Math.PI / 2 + 0.05);
  brush.position.set(-0.55, 0.1, 0.1);
  root.add(brush);
  const floor = catcher(4, 4, 0.34);
  floor.rotation.x = -Math.PI / 2;
  root.add(floor);
  return { root, az: 0, el: 34, ppu: 220, margin: [0.12, 0.2, 0.05, 0.12] };
}

function buildBookStack(): Shot {
  const root = new THREE.Group();
  let y = 0;
  for (const [h, c, w, r] of [[0.16, '#3F5B4C', 1.2, 0.02], [0.12, '#E2D4B4', 1.05, -0.06], [0.14, '#7E3B2E', 0.95, 0.08]] as [number, string, number, number][]) {
    const g = new THREE.Group();
    g.add(mesh(rbox(w, h, 0.8, 0.02), std(c, 0.75), 0, h / 2, 0));
    g.add(mesh(new THREE.BoxGeometry(w - 0.06, h * 0.8, 0.012), std('#F1E8D3', 0.9), 0, h / 2, 0.405));
    g.add(mesh(new THREE.BoxGeometry(0.012, h * 0.8, 0.74), std('#F1E8D3', 0.9), w / 2 + 0.002, h / 2, 0));
    g.position.y = y;
    g.rotation.y = r;
    root.add(g);
    y += h;
  }
  root.add(at(powderJar('#3B7D4F', '#7A5A3A', 0.3), 0.18, y, 0.05));
  const floor = catcher(5, 5, 0.34);
  floor.rotation.x = -Math.PI / 2;
  root.add(floor);
  const b = blob(1.6, 1.1, 0.5);
  b.position.y = 0.002;
  root.add(b);
  return { root, az: -12, el: 16, ppu: 200, margin: [0.12, 0.28, 0.05, 0.12] };
}

/** A long stretch of the work table: planked top in perspective and the front apron. */
function buildTable(): Shot {
  const root = new THREE.Group();
  const L = 12, D = 2.4, T = 0.22;
  const top = mesh(rbox(L, T, D, 0.05, 4), wood('oak', { repeat: [1, 1], planks: 5, rough: 0.55, wide: true }), 0, -T / 2, 0);
  root.add(top);
  root.add(mesh(rbox(L - 0.3, 0.5, 0.08, 0.02), wood('walnut', { repeat: [3, 0.2] }), 0, -T - 0.25, D / 2 - 0.25));
  return { root, az: 0, el: 34, ppu: 200, margin: [-0.3, -0.3, 0, 0], key: new THREE.Vector3(-0.8, 0.9, 0.3), keyI: 2.0, maxPx: 2600 };
}

/** Easel parts: a post (used for the mast and the legs), the top clamp and the tray. */
function buildEaselPost(): Shot {
  const root = new THREE.Group();
  root.add(mesh(rbox(0.2, 4, 0.14, 0.035, 4), wood('easel', { along: 'y', repeat: [3, 0.5] }), 0, 0, 0));
  return { root, az: -18, el: 0, ppu: 200, margin: [0, 0, 0, 0], key: new THREE.Vector3(-0.8, 0.4, 0.7), keyI: 3 };
}
function buildEaselTray(): Shot {
  const root = new THREE.Group();
  root.add(mesh(rbox(6, 0.12, 0.42, 0.03, 4), wood('easel', { repeat: [4, 0.3] }), 0, 0, 0));
  root.add(mesh(rbox(6, 0.2, 0.07, 0.025, 4), wood('easel', { repeat: [4, 0.3] }), 0, 0.06, 0.2));
  return { root, az: 0, el: 26, ppu: 200, margin: [0, 0, 0.02, 0.03], key: new THREE.Vector3(-0.5, 0.9, 0.8), keyI: 3, maxPx: 2400 };
}
function buildEaselClamp(): Shot {
  const root = new THREE.Group();
  root.add(mesh(rbox(0.9, 0.22, 0.3, 0.04, 4), wood('easel', { repeat: [1, 0.3] }), 0, 0, 0));
  const knob = mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.12, 24), std('#C8A46A', 0.3, 0.9), 0.32, 0, 0.18);
  knob.rotation.x = Math.PI / 2;
  root.add(knob);
  return { root, az: -10, el: 14, ppu: 220, margin: [0.01, 0.01, 0.01, 0.01] };
}

function starShape(r1: number, r2: number): THREE.Shape {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? r2 : r1;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  s.closePath();
  return s;
}
function buildStar(on: boolean): Shot {
  const root = new THREE.Group();
  const geo = new THREE.ExtrudeGeometry(starShape(1, 0.46), { depth: 0.12, bevelEnabled: true, bevelThickness: 0.2, bevelSize: 0.16, bevelSegments: 6, curveSegments: 4 });
  geo.center();
  const mat = on
    ? new THREE.MeshPhysicalMaterial({ color: '#F2B43C', metalness: 1, roughness: 0.22, envMapIntensity: 1.6, clearcoat: 0.6, clearcoatRoughness: 0.2 })
    : new THREE.MeshStandardMaterial({ color: '#D8C9AB', metalness: 0, roughness: 0.75, envMapIntensity: 0.5 });
  const m = mesh(geo, mat);
  m.castShadow = false;
  root.add(m);
  return { root, az: 0, el: 0, ppu: 200, margin: [0.12, 0.12, 0.12, 0.12], key: new THREE.Vector3(-0.5, 0.8, 0.9), keyI: on ? 2.2 : 1.4, exposure: on ? 1.0 : 1.05 };
}

function buildPictureLight(): Shot {
  const root = new THREE.Group();
  const brass = std('#CDA765', 0.25, 1);
  const tube = mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.5, 40), brass, 0, 0, 0.45);
  tube.rotation.z = Math.PI / 2;
  root.add(tube);
  for (const x of [-0.75, 0.75]) root.add(mesh(new THREE.SphereGeometry(0.115, 24, 16), brass, x, 0, 0.45));
  const lip = mesh(new THREE.BoxGeometry(1.4, 0.03, 0.12), std('#F7E9C0', 0.4, 0, { emissive: '#FFE7AA', emissiveIntensity: 0.8 }), 0, -0.1, 0.47);
  root.add(lip);
  const arm = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.02, 0.42), new THREE.Vector3(0, 0.25, 0.25), new THREE.Vector3(0, 0.3, 0.0)]);
  root.add(mesh(new THREE.TubeGeometry(arm, 20, 0.035, 10), brass));
  root.add(mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.05, 32), brass, 0, 0.3, 0.0).rotateX(Math.PI / 2));
  return { root, az: 0, el: 22, ppu: 160, margin: [0.03, 0.03, 0.03, 0.03] };
}

const PROPS: Record<string, () => Shot> = {
  window: buildWindow,
  shelf: buildShelf,
  ivy: buildIvy,
  monstera: buildMonstera,
  brushes: buildBrushJar,
  palette: buildPalette,
  books: buildBookStack,
  table: buildTable,
  'easel-post': buildEaselPost,
  'easel-tray': buildEaselTray,
  'easel-clamp': buildEaselClamp,
  'star-on': () => buildStar(true),
  'star-off': () => buildStar(false),
  'picture-light': buildPictureLight,
};

(window as unknown as { renderProp: (n: string) => string; propNames: string[] }).renderProp = (name: string) => {
  seed = 7 + name.length * 31;
  return shoot(PROPS[name]());
};
(window as unknown as { propNames: string[] }).propNames = Object.keys(PROPS);
