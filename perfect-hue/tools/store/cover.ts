/**
 * Store covers, drawn from the game's own parts: a painting of the museum recoloured by
 * the game's renderer, one stroke of wet paint across it, a brush, and the title.
 * Opened by tools/store/make_covers.cjs on the dev server (?f=landscape|portrait|square).
 */
import '@fontsource-variable/fraunces/wght.css';
import '@fontsource-variable/fraunces/wght-italic.css';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { artworkById } from '../../src/art/ArtworkDB';
import { loadArtwork } from '../../src/art/ArtworkAssets';
import { renderVersion } from '../../src/art/TintRenderer';

type V = [number, number];
interface Format { w: number; h: number; scale: number; at: V; title: { x: number; y: number; size: number; align: CanvasTextAlign }; band: number; brush: number }
/** at: canvas position of the painting's top-left corner. */
const FORMATS: Record<string, Format> = {
  landscape: { w: 1920, h: 1080, scale: 1.24, at: [712, -140], title: { x: 70, y: 500, size: 256, align: 'left' }, band: 84, brush: 0.95 },
  square: { w: 800, h: 800, scale: 0.76, at: [-20, -112], title: { x: 400, y: 648, size: 160, align: 'center' }, band: 46, brush: 0.62 },
  portrait: { w: 800, h: 1200, scale: 1.02, at: [-130, -20], title: { x: 400, y: 990, size: 196, align: 'center' }, band: 62, brush: 0.78 },
};
const q = new URLSearchParams(location.search);
const F = FORMATS[q.get('f') ?? 'landscape'];
/** Player's colours for the nine regions: teal wall, bold scarf, warm face. */
const TINTS: Record<string, string> = { 0: '#0E8C96', 1: '#B0124F', 2: '#A84A2A', 3: '#EA2F6C', 4: '#CB7A52', 5: '#FF7FA3', 6: '#FFBE96', 7: '#FFC21F', 8: '#FFE6D0' };
/** The stroke, in painting coordinates (0..1), from its start to the brush. */
const PATH: V[] = [[0.3, 1.06], [0.47, 0.9], [0.55, 0.76], [0.66, 0.62], [0.69, 0.45], [0.71, 0.3]];
const PAINT = ['#FFD23F', '#FF8A1F', '#F0386B', '#8E3BD0', '#2C6BFF'];

const hash = (x: number, y: number) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const noise = (x: number, y: number) => {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  return (hash(i, j) * (1 - a) + hash(i + 1, j) * a) * (1 - b) + (hash(i, j + 1) * (1 - a) + hash(i + 1, j + 1) * a) * b;
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

function spline(p: V[], n: number): V[] {
  const out: V[] = [];
  for (let s = 0; s < p.length - 1; s++) for (let k = 0; k < n; k++) {
    const [a, b, c, d] = [p[Math.max(0, s - 1)], p[s], p[s + 1], p[Math.min(p.length - 1, s + 2)]], t = k / n;
    out.push([0, 1].map((i) => 0.5 * (2 * b[i] + (c[i] - a[i]) * t + (2 * a[i] - 5 * b[i] + 4 * c[i] - d[i]) * t * t + (3 * b[i] - a[i] - 3 * c[i] + d[i]) * t * t * t)) as V);
  }
  out.push(p[p.length - 1]);
  return out;
}

function brushSprite(size: number): HTMLCanvasElement {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setSize(size, size, false);
  r.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.03).texture;
  scene.environmentIntensity = 0.6;
  const cam = new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 50);
  cam.position.set(0, 0, 20);
  const sun = new THREE.DirectionalLight(0xfff1d8, 2.2);
  sun.position.set(-4, 5, 8);
  scene.add(sun);
  const g = new THREE.Group();
  const lathe = (pts: V[], m: THREE.Material) => g.add(new THREE.Mesh(new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 96), m));
  lathe([[0.62, 2.5], [0.72, 3], [0.78, 3.8], [0.7, 5], [0.5, 7], [0.36, 9.5], [0.3, 13]], new THREE.MeshPhysicalMaterial({ color: '#C5131F', roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.08 }));
  lathe([[0.7, 0.9], [0.74, 1], [0.7, 1.15], [0.7, 1.4], [0.75, 1.5], [0.7, 1.6], [0.66, 2.4], [0.7, 2.5], [0.62, 2.56]], new THREE.MeshPhysicalMaterial({ color: '#F0C060', metalness: 1, roughness: 0.2 }));
  // Bristles: a belly of fine ridges, loaded with paint towards the tip.
  const b = new THREE.LatheGeometry([[0.02, -2.15], [0.22, -1.75], [0.5, -1.1], [0.72, -0.4], [0.78, 0.2], [0.7, 0.95]].map(([x, y]) => new THREE.Vector2(x, y)), 220);
  const pos = b.attributes.position, col = new Float32Array(pos.count * 3), hair = new THREE.Color('#E9C79A'), paint = new THREE.Color('#0B3DF0');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), a = Math.atan2(z, x), k = 1 + 0.05 * Math.sin(a * 34) + 0.03 * Math.sin(a * 77 + 1);
    pos.setX(i, x * k);
    pos.setZ(i, z * k);
    const c = hair.clone().lerp(paint, smooth(0.95, 0.05, y + 0.25 * Math.sin(a * 5) + 0.12 * Math.sin(a * 13)));
    col.set([c.r, c.g, c.b], i * 3);
  }
  b.setAttribute('color', new THREE.BufferAttribute(col, 3));
  b.computeVertexNormals();
  g.add(new THREE.Mesh(b, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.25 })));
  g.scale.setScalar(0.94);
  // The tip at the lower left corner of the sprite, the handle out of the upper right one.
  g.rotation.z = -0.82;
  g.position.set(-2.9, -2.7, 0);
  scene.add(g);
  r.render(scene, cam);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  c.getContext('2d')!.drawImage(r.domElement, 0, 0);
  return c;
}

async function main(): Promise<void> {
  await Promise.all([document.fonts.load('800 100px "Fraunces Variable"', 'Perfect'), document.fonts.load('italic 800 100px "Fraunces Variable"', 'Hue')]);
  const { w: W, h: H } = F;
  const a = artworkById('pearl-earring')!, assets = await loadArtwork(a);
  const out = document.querySelector<HTMLCanvasElement>('#out')!;
  out.width = W;
  out.height = H;
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  const iw = assets.width * F.scale, ih = assets.height * F.scale, [ox, oy] = F.at;
  const layer = (src: HTMLCanvasElement) => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const x = c.getContext('2d')!;
    x.imageSmoothingQuality = 'high';
    x.drawImage(src, ox, oy, iw, ih);
    return x.getImageData(0, 0, W, H).data;
  };
  const colour = layer(renderVersion(a, assets, TINTS)), grey = layer(renderVersion(a, assets, {}, 'grey')), plain = layer(renderVersion(a, assets, {}));
  // Her eyes keep their own colour.
  const EYES: [number, number, number, number][] = [[0.392, 0.386, 0.036, 0.022], [0.488, 0.401, 0.044, 0.026]];
  // Nearest point of the stroke for every pixel.
  const pts = spline(PATH.map(([u, v]) => [ox + u * iw, oy + v * ih] as V), 40);
  const len = [0];
  for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = len[len.length - 1], N = W * H;
  const side = new Float32Array(N), along = new Float32Array(N), height = new Float32Array(N);
  const R = F.band;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let b = 1e12, k = 0;
    for (let i = 0; i < pts.length; i += 4) { const d = (pts[i][0] - x) ** 2 + (pts[i][1] - y) ** 2; if (d < b) { b = d; k = i; } }
    let best = 1e12, s = 0, at = 0;
    for (let i = Math.max(0, k - 5); i < Math.min(pts.length - 1, k + 5); i++) {
      const [px, py] = pts[i], dx = pts[i + 1][0] - px, dy = pts[i + 1][1] - py, l = dx * dx + dy * dy || 1;
      const t = Math.min(1, Math.max(0, ((x - px) * dx + (y - py) * dy) / l)), ex = x - px - dx * t, ey = y - py - dy * t, d = ex * ex + ey * ey;
      if (d < best) { best = d; s = Math.sign(dx * ey - dy * ex) || 1; at = len[i] + (len[i + 1] - len[i]) * t; }
    }
    const i = y * W + x, d = Math.sqrt(best);
    side[i] = d * s;
    along[i] = at;
    // Thick ridges along the stroke, ragged edges, a bead of paint at the rims.
    const q1 = (d * s) / R, rag = 1 + 0.16 * (noise(at / (R * 0.9), s * 3 + 7) - 0.5) + 0.1 * (noise(at / (R * 0.22), s * 9) - 0.5);
    const e = Math.abs(q1) / rag;
    const groove = 0.55 * noise(q1 * 13 + 40, at / (R * 3.2)) + 0.3 * noise(q1 * 31 + 9, at / (R * 2.1)) + 0.15 * noise(q1 * 60, at / R);
    height[i] = e < 1 ? smooth(1, 0.86, e) * (0.55 + 0.55 * groove + 0.32 * smooth(0.6, 0.88, e) + 0.12 * noise(at / (R * 0.7), 3)) : 0;
  }
  const img = ctx.createImageData(W, H), px = img.data, P = PAINT.map(rgb), wall = rgb(TINTS[0]);
  const end = pts[pts.length - 1], pre = pts[pts.length - 12], dl = Math.hypot(end[0] - pre[0], end[1] - pre[1]);
  const dirX = (end[0] - pre[0]) / dl, dirY = (end[1] - pre[1]) / dl;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, j = i * 4;
    // Outside the painting the wall goes on: broad strokes of the same teal.
    const n = 0.86 + 0.24 * noise((x + y * 0.6) / 260, (y - x * 0.25) / 46) + 0.08 * noise((x + y) / 60, (y - x * 0.3) / 7);
    const glow = 1.06 - 0.42 * Math.min(1, Math.hypot((x - ox - iw * 0.4) / (W * 0.75), (y - oy - ih * 0.4) / (H * 0.95)));
    const u = (x - ox) / iw, inside = smooth(0, 0.14, u) * smooth(1, 0.93, u);
    const isGrey = side[i] > 0 && u < 1.0;
    // Past the end of the stroke, where the brush is, colour fades into grey.
    const fade = along[i] >= total - 0.5 ? smooth(-R * 1.1, R * 1.1, dirX * (y - end[1]) - dirY * (x - end[0])) : isGrey ? 1 : 0;
    const v = (y - oy) / ih;
    let eye = 0;
    for (const [ex, ey, rx, ry] of EYES) eye = Math.max(eye, smooth(1, 0.7, Math.hypot((u - ex) / rx, (v - ey) / ry)));
    // Shadow of the thick paint on the canvas.
    const hs = height[Math.max(0, y - Math.round(R * 0.12)) * W + Math.max(0, x - Math.round(R * 0.1))];
    const shade = 1 - 0.5 * Math.min(1, hs * 1.4);
    // Only the dark of the pupil and iris: the lids keep the player's skin tone.
    eye *= smooth(105, 60, plain[j + 1]);
    for (let c = 0; c < 3; c++) {
      const bg = mix(wall[c] * glow, 44 - c * 3, fade) * n;
      px[j + c] = mix(bg, mix(mix(colour[j + c], plain[j + c], eye), grey[j + c] * 1.12, fade), inside) * shade;
    }
    px[j + 3] = 255;
    const h = height[i];
    if (h > 0) {
      const L = height[i - 1] ?? h, U = height[i - W] ?? h, k = R * 0.16;
      const nx = (L - h) * k, ny = (U - h) * k, l = Math.hypot(nx, ny, 1), dif = Math.max(0, (nx * 0.5 + ny * 0.62 + 0.62) / l), spec = Math.max(0, (nx * 0.36 + ny * 0.46 + 0.82) / l) ** 40;
      // Colours run into each other along the stroke, streak by streak.
      const t = Math.min(0.9999, Math.max(0, along[i] / total + 0.1 * (noise((side[i] / R) * 9 + 20, along[i] / (R * 4)) - 0.5) + 0.04 * (noise((side[i] / R) * 30, along[i] / (R * 3)) - 0.5))) * (P.length - 1);
      const p = Math.floor(t), f = smooth(0.2, 0.8, t - p), al = smooth(0.02, 0.2, h);
      for (let c = 0; c < 3; c++) px[j + c] = mix(px[j + c], Math.min(255, mix(P[p][c], P[Math.min(P.length - 1, p + 1)][c], f) * (0.5 + 0.8 * dif) + 235 * spec * 0.6), al);
    }
  }
  ctx.putImageData(img, 0, 0);
  // Brush: its tip rests on the end of the stroke.
  const S = Math.round(1000 * F.brush), sp = brushSprite(S), tip = pts[pts.length - 1];
  ctx.save();
  ctx.shadowColor = 'rgba(8, 4, 20, 0.55)';
  ctx.shadowBlur = 26 * F.brush;
  ctx.shadowOffsetX = 14 * F.brush;
  ctx.shadowOffsetY = 26 * F.brush;
  ctx.drawImage(sp, tip[0] - S * 0.115, tip[1] - S * 0.905);
  ctx.restore();
  // Title: cream letters with a thick dark edge, readable at thumbnail size.
  const { x, y, size, align } = F.title, step = size * 0.86;
  if (align === 'center') {
    const g = ctx.createLinearGradient(0, y - size * 1.5, 0, y - size * 0.2);
    g.addColorStop(0, 'rgba(20, 8, 34, 0)');
    g.addColorStop(1, 'rgba(20, 8, 34, 0.55)');
    ctx.fillStyle = g;
    ctx.fillRect(0, y - size * 1.5, W, H);
  }
  ctx.textAlign = align;
  ctx.lineJoin = 'round';
  for (const [i, word] of ['Perfect', 'Hue'].entries()) {
    ctx.font = i ? `italic 900 ${size * 1.12}px "Fraunces Variable"` : `900 ${size}px "Fraunces Variable"`;
    const yy = y + i * step;
    ctx.save();
    ctx.shadowColor = 'rgba(10, 4, 24, 0.6)';
    ctx.shadowBlur = size * 0.08;
    ctx.shadowOffsetY = size * 0.05;
    ctx.strokeStyle = '#2A0F3D';
    ctx.lineWidth = size * 0.13;
    ctx.strokeText(word, x, yy);
    ctx.restore();
    if (i) {
      const tw = ctx.measureText(word).width, x0 = align === 'center' ? x - tw / 2 : x, g = ctx.createLinearGradient(x0, 0, x0 + tw, 0);
      ['#FFD23F', '#FF8A1F', '#FF4D7D', '#C77DFF'].forEach((c, k) => g.addColorStop(k / 3, c));
      ctx.fillStyle = g;
    } else ctx.fillStyle = '#FFF6E2';
    ctx.fillText(word, x, yy);
  }
  document.body.dataset.ready = '1';
}
void main();
