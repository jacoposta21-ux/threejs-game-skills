/** Dev-only contact sheet: every prop in one picture. Open /dev/sheet.html?style=sugar&group=1 */
import * as THREE from 'three';
import { PROPS, PROP_IDS } from '../src/sim/config';
import type { StyleKey } from '../src/sim/config';
import { createPropMaterial } from '../src/view/geo';
import { PALETTES } from '../src/view/palette';
import { buildProp, buildWallPanel } from '../src/view/props';

const q = new URLSearchParams(location.search);
const p = PALETTES[(q.get('style') ?? 'frost') as StyleKey];
const big = q.get('group') === '1';
const r = new THREE.WebGLRenderer({ canvas: document.getElementById('c') as HTMLCanvasElement, antialias: true, preserveDrawingBuffer: true });
r.setSize(innerWidth, innerHeight);
r.shadowMap.enabled = true;
r.toneMapping = THREE.NeutralToneMapping;
const s = new THREE.Scene();
s.background = new THREE.Color(p.sky.mid);
s.add(new THREE.HemisphereLight(p.hemiSky, p.hemiGround, p.hemi));
const sun = new THREE.DirectionalLight(p.sun, p.sunI);
sun.position.set(-30, 60, 40);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 90, bottom: -90, far: 200 });
s.add(sun);
const mat = createPropMaterial();
const cell = big ? 17 : 6;
const ids = PROP_IDS.filter((i) => i !== 'wall' && (PROPS[i].rad > 2.6 || PROPS[i].h > 9) === big);
const cols = big ? 7 : 9;
let tris = 0;
const heavy: string[] = [];
ids.forEach((id, i) => {
  const g = buildProp(id, p);
  const t = g.getAttribute('position').count / 3;
  tris += t;
  if (t > 900) heavy.push(`${id}:${t}`);
  const m = new THREE.Mesh(g, mat);
  m.castShadow = m.receiveShadow = true;
  m.position.set(((i % cols) - (cols - 1) / 2) * cell, 0, (Math.floor(i / cols) - 1.2) * cell * 1.35);
  m.rotation.y = PROPS[id].kind === 'building' ? 0.35 : 0.6;
  s.add(m);
});
if (big) for (let z = 0; z < 6; z += 1) for (let j = 0; j < 2; j += 1) { const m = new THREE.Mesh(buildWallPanel(z, p), mat); m.position.set((z - 2.5) * 18 + j * 6, 0, cell * 3.2); m.castShadow = true; s.add(m); }
const g = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshLambertMaterial({ color: p.ground[0][0] }));
g.rotation.x = -Math.PI / 2; g.receiveShadow = true; s.add(g);
const cam = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 1, 600);
cam.position.set(0, cell * 8.2, cell * 10.5); cam.lookAt(0, big ? 6 : 0, big ? 8 : 2);
r.render(s, cam);
console.log('sheet', ids.length, 'tris', tris, heavy.join(' '));
document.title = 'ready';
