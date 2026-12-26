/** Key art for the store covers: the avalanche seen from the people running away from it. ?shape=wide|tall|square&title=0|1 */
import '@fontsource/titan-one/latin.css';
import * as THREE from 'three';
import { UPGRADES } from '../src/sim/config';
import type { PropId, RiderId, UpgradeId } from '../src/sim/config';
import { RunSim } from '../src/sim/run';
import { createRng } from '../src/sim/rng';
import { groundHeight } from '../src/sim/terrain';
import { PALETTES } from '../src/view/palette';
import { buildLegs, buildProp } from '../src/view/props';
import { RiderView } from '../src/view/riders';
import { Stage } from '../src/view/stage';

const q = new URLSearchParams(location.search);
const shape = q.get('shape') ?? 'wide';
const L = {
  wide: { fov: 47, back: 41, up: 3, look: 0.78, lookX: 0, title: { cx: 0.5, y1: 0.765, y2: 0.94, s1: 0.075, s2: 0.118 }, spread: 1 },
  tall: { fov: 57, back: 41, up: 3.6, look: 0.62, lookX: 0, title: { cx: 0.5, y1: 0.79, y2: 0.912, s1: 0.16, s2: 0.142 }, spread: 0.62 },
  square: { fov: 52, back: 41, up: 3.2, look: 0.72, lookX: 0, title: { cx: 0.5, y1: 0.775, y2: 0.925, s1: 0.125, s2: 0.15 }, spread: 0.7 },
}[shape]!;
const W = innerWidth;
const H = innerHeight;
await document.fonts.load('64px "Titan One"');
const stage = new Stage(document.getElementById('c') as HTMLCanvasElement, false);
stage.autoQuality = false;
stage.resize(W, H);
const pal = PALETTES.frost;
const D = 2330;
const R = 11;
const levels = Object.fromEntries(UPGRADES.map((u) => [u.id, 9])) as Record<UpgradeId, number>;
const sim = new RunSim({ mountain: 0, levels, rider: 'yeti', seed: 8, tutorial: false, freshPowder: 0 });
stage.startRun(sim, 0);
sim.d = sim.prevD = D;
sim.x = sim.prevX = 0;
sim.mass = 19 ** 2;
stage.render(1 / 60, 1, sim, 0, false);
/* The parts below reuse the game's own views but pose them by hand. */
const inner = stage as unknown as Record<string, any>;
const { scene, propMat } = stage;
inner.props.root.visible = false;
inner.rider.root.visible = false;
inner.fx.root.visible = false;
inner.wallSign.mesh.visible = false;
const rng = createRng(21);
const gy = groundHeight(0, D);
inner.avalanche.reset();
for (let i = 0; i < 90; i += 1) inner.avalanche.update(1 / 60, { x: 0, d: D - 45 + i * 0.5, r: R, speed: 30, vx: 0, surge: 0.4, cold: false, dead: 0 }, i / 60);
inner.avalanche.update(0.001, { x: 0, d: D, r: R, speed: 1, vx: 0, surge: 0.4, cold: false, dead: 0 }, 1.5);

const prop = (id: PropId, x: number, ahead: number, up: number, k: number, r: [number, number, number]): THREE.Mesh => {
  const m = new THREE.Mesh(buildProp(id, pal), propMat);
  m.position.set(x * L.spread, (up < 0 ? groundHeight(x * L.spread, D + ahead) : gy + up), -(D + ahead));
  m.rotation.set(...r);
  m.scale.setScalar(k);
  m.castShadow = m.receiveShadow = true;
  scene.add(m);
  return m;
};
// Everything already caught in the wave.
prop('chalet', -11.5, 8.5, 7.2, 0.95, [0.5, 2.6, 0.55]);
prop('houseA', 11.8, 8, 6.4, 0.95, [0.4, 3.7, -0.6]);
prop('cow', 5.6, 11, 9.6, 1.9, [0.5, 2.1, 0.7]);
prop('pineM', -5.8, 10.4, 3.6, 1.05, [0.9, 0.4, 1.0]);
prop('car', -6.4, 11.2, 10.4, 1.35, [0.7, 2.2, -0.5]);
prop('pineM', 13.4, 6, 11, 0.95, [0.2, 0, -0.8]);
prop('barn', 17.5, 3, 5.2, 0.9, [0.3, 3.4, -0.35]);
prop('bus', -17.8, 4, 6, 0.95, [0.35, 1.9, 0.5]);
prop('snowman', 1.8, 12.4, 5.6, 1.6, [0.5, 3.3, -0.5]);

// The ones still running.
const run = (id: RiderId, x: number, ahead: number, k: number, yaw: number, seed: number, up = -1): void => {
  const v = new RiderView(id, propMat);
  v.celebrate(0.9);
  for (let i = 0; i < 10; i += 1) v.update(1 / 60, seed + i / 60, 0, false);
  v.root.position.set(x * L.spread, up < 0 ? groundHeight(x * L.spread, D + ahead) : gy + up, -(D + ahead));
  v.root.rotation.set(up < 0 ? 0 : 0.5, yaw, up < 0 ? 0 : 0.7);
  v.root.scale.setScalar(k);
  scene.add(v.root);
};
run('penguin', shape === 'wide' ? -11.4 : -9, 21.5, 1.25, -0.5, 2.1);
run('goat', 8.6, 21.5, 1.25, -0.3, 0.6);
run('gnome', shape === 'tall' ? 0.6 : 15.5, shape === 'tall' ? 19 : 9, shape === 'tall' ? 1.05 : 1.5, -0.6, 1.3, shape === 'tall' ? -1 : shape === 'wide' ? 15.4 : 15);
void buildLegs;
const ped = (id: PropId, x: number, ahead: number, k: number, yaw: number): void => { prop(id, x, ahead, -1, k, [-0.12, yaw, 0]); };
ped('skier', shape === 'wide' ? -19.4 : -15.8, 18.5, 1.6, 0.2);
ped('villager', 13.6, 18, 1.6, 0.25);
ped('deer', shape === 'tall' ? -4 : -6, 17, 1.35, 0.5);
if (shape === 'wide') { ped('villager', 19.8, 17, 1.5, -0.3); ped('deer', 24, 15, 1.3, 0.2); ped('goat', -20.5, 17, 1.6, 0.3); }

// The hero.
const hero = new RiderView('yeti', propMat);
hero.celebrate(1);
for (let i = 0; i < 26; i += 1) hero.update(1 / 60, 0.3 + i / 60, 0.1, true);
hero.root.position.set(0, gy + R * 0.74, -D - R * 0.42);
hero.root.rotation.set(-0.16, -0.32, 0.06);
hero.root.scale.setScalar(3.35);
(hero as unknown as { head: THREE.Mesh }).head.rotation.set(-0.12, -0.22, 0.1);
scene.add(hero.root);

// Powder: a towering cloud behind, low billows in front of the flanks.
const puffGeo = new THREE.IcosahedronGeometry(1, 3);
const n = 250;
const cloud = new THREE.InstancedMesh(puffGeo, new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#bcd9f6', emissiveIntensity: 0.4 }), n);
const o = new THREE.Object3D();
for (let i = 0; i < n; i += 1) {
  const front = i < 60;
  const side = rng() < 0.5 ? -1 : 1;
  const a = rng() * Math.PI;
  const x = front ? side * (R * 1.25 + rng() * R * 1.9) : Math.cos(a) * R * (1.5 + rng() * 1.5);
  const y = front ? rng() * rng() * R * 0.8 : Math.sin(a) * R * (0.7 + rng() * 0.62);
  const back = front ? -2 - rng() * 8 : 8 + rng() * 22;
  const s = front ? 1.1 + rng() * 2.5 : 3 + rng() * 4.4;
  o.position.set(x, gy + y - (front ? 0.6 : 0) + (front ? 0 : back * 0.16), -D + back);
  o.rotation.set(rng() * 6, rng() * 6, 0);
  o.scale.setScalar(s);
  o.updateMatrix();
  cloud.setMatrixAt(i, o.matrix);
}
cloud.castShadow = false;
cloud.receiveShadow = true;
scene.add(cloud);
const bits = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ color: '#f4faff', emissive: '#9cc4ea', emissiveIntensity: 0.2 }), 190);
for (let i = 0; i < 190; i += 1) {
  const a = rng() * Math.PI;
  const k = R * (1.0 + rng() * 1.3);
  o.position.set(Math.cos(a) * k * 1.25, gy + Math.sin(a) * k * 0.95 + rng() * 2, -D - 3 - rng() * 17);
  if (Math.abs(o.position.x) < 6.5) o.position.x = o.position.x < 0 ? -8 - rng() * 6 : 8 + rng() * 6; // keep the hero clear
  o.rotation.set(rng() * 6, rng() * 6, rng() * 6);
  o.scale.setScalar(0.12 + rng() * rng() * 0.75);
  o.updateMatrix();
  bits.setMatrixAt(i, o.matrix);
}
bits.castShadow = true;
scene.add(bits);

// Light and camera now look uphill.
const sun = inner.sun as THREE.DirectionalLight;
sun.position.set(-32, gy + 58, -D - 62);
sun.target.position.set(0, gy + 4, -D - 8);
Object.assign(sun.shadow.camera, { left: -46, right: 46, top: 46, bottom: -46, near: 1, far: 190 });
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.map?.dispose();
sun.shadow.map = null;
inner.fog.near = 60;
inner.fog.far = 230;
inner.terrain.update(D, 210, 90, 1, 60, 230);
const cam = new THREE.PerspectiveCamera(L.fov, W / H, 0.5, 1400);
const cg = groundHeight(0, D + L.back);
cam.position.set(1.6, cg + L.up, -(D + L.back));
cam.lookAt(L.lookX, gy + R * L.look, -D);
inner.sky.update(cam.position, 1);
stage.renderer.render(scene, cam);

// ---- lettering
const NS = 'http://www.w3.org/2000/svg';
const svg = document.getElementById('t')!;
svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
svg.innerHTML = `<defs><linearGradient id="a" x1="0" y1="0" x2="0" y2="1"><stop offset=".3" stop-color="#fff"/><stop offset=".62" stop-color="#d4eaff"/><stop offset="1" stop-color="#7fbcf5"/></linearGradient><linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset=".25" stop-color="#ffd95a"/><stop offset="1" stop-color="#ff9d1e"/></linearGradient></defs>`;
const measure = document.createElement('canvas').getContext('2d')!;
const word = (text: string, cx: number, cy: number, size: number, fill: string, bend: number, seed: number): void => {
  measure.font = `${size}px "Titan One"`;
  const gap = size * 0.02;
  const ws = [...text].map((c) => (c === ' ' ? size * 0.32 : measure.measureText(c).width + gap));
  const total = ws.reduce((x, y) => x + y, 0);
  const r2 = createRng(seed);
  let x = cx - total / 2;
  const letters = [...text].map((c, i) => {
    const mid = x + ws[i] / 2;
    const u = (mid - cx) / (total / 2);
    x += ws[i];
    return { c, x: mid, y: cy + u * u * bend * size, r: u * bend * 26 + (r2() - 0.5) * 5, k: 1 + (r2() - 0.5) * 0.07 };
  }).filter((l) => l.c !== ' ');
  const layer = (dy: number, attr: string): string => letters.map((l) => `<text transform="translate(${l.x} ${l.y + dy}) rotate(${l.r}) scale(${l.k})" text-anchor="middle" font-family="Titan One" font-size="${size}" stroke-linejoin="round" ${attr}>${l.c}</text>`).join('');
  svg.insertAdjacentHTML('beforeend',
    layer(size * 0.085, `fill="#0d1a33" stroke="#0d1a33" stroke-width="${size * 0.25}"`)
    + layer(0, `fill="#16233f" stroke="#16233f" stroke-width="${size * 0.24}"`)
    + layer(size * 0.035, `fill="#f0372f" stroke="#f0372f" stroke-width="${size * 0.085}"`)
    + layer(0, `fill="${fill}"`));
};
if (q.get('title') !== '0') {
  const T = L.title;
  const base = shape === 'wide' ? H * 1.6 : W;
  word('BIG BAD', W * T.cx, H * T.y1, base * T.s1, 'url(#b)', 0.1, 3);
  word('AVALANCHE', W * T.cx, H * T.y2, base * T.s2, 'url(#a)', 0.12, 7);
}
document.title = 'ready';
