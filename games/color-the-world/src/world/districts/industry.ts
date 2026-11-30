import * as THREE from 'three';
import { type WorldCtx } from '../kit';
import { PALETTES, COLORS } from '../../config/palettes';
import { composeGeometry } from '../../paint/Restorables';
import { carGeometry } from '../props';
import { box, cone, cyl, M, mul, quad, ribbon } from '../shapes';

const P = PALETTES.industry;

export const industryInfo = { factoryLights: [] as THREE.Vector3[] };

export function buildIndustry(ctx: WorldCtx): void {
  const b = ctx.b;
  const D = 'industry' as const;
  const C = { x: 130, z: 25 };
  const gy = ctx.h(C.x, C.z);

  // ---- Concrete yard
  const yard = b.object('Loading yard', 'yard', D, new THREE.Vector3(C.x, gy, C.z));
  const ys = b.surface(yard, 'concrete', { density: 1.6, planarY: true, complexity: 0.7, weight: 0.6 });
  b.add(ys, quad(52, 30, 0), M(C.x + 4, gy + 0.1, C.z + 6), '#a8a49a');
  const marks = b.surface(yard, 'yard markings', { density: 5, planarY: true, complexity: 1.2 });
  for (let i = 0; i < 8; i++) b.add(marks, quad(0.25, 6, 0.01), M(C.x - 14 + i * 5, gy + 0.11, C.z + 14), '#f2c14e');

  // ---- Warehouses with sawtooth roofs
  const warehouses: [number, number, number, number, string][] = [[146, 48, 22, 14, P.walls[0]], [112, 52, 18, 12, P.walls[1]], [150, -16, 20, 14, P.walls[3]]];
  warehouses.forEach(([x, z, w, d, color], i) => {
    ctx.forceClaim(x, z, Math.max(w, d) * 0.6);
    const fp = ctx.footprint(x, z, w, d, 0);
    const y = fp.max + 0.1;
    const L = M(x, y, z);
    const obj = b.object(`Warehouse ${i + 1}`, 'warehouse', D, new THREE.Vector3(x, y + 4, z));
    const walls = b.surface(obj, 'cladding', { density: 4, complexity: 1.0 });
    const roof = b.surface(obj, 'sawtooth roof', { density: 4 });
    const doors = b.surface(obj, 'roller doors', { density: 6, complexity: 1.3 });
    b.add(walls, box(w + 0.4, y - fp.min + 0.5, d + 0.4), mul(L, M(0, -(y - fp.min + 0.5), 0)), '#9a9a8a', { collide: true });
    b.add(walls, box(w, 7, d), L, color, { collide: true });
    for (let k = 0; k < 10; k++) b.add(walls, box(0.25, 7, 0.3), mul(L, M(-w / 2 + (k + 0.5) * (w / 10), 0, d / 2 + 0.1)), P.trims[2]);
    const teeth = Math.floor(w / 4.5);
    for (let k = 0; k < teeth; k++) {
      const tooth = new THREE.BufferGeometry();
      const tw = w / teeth;
      const x0 = -w / 2 + k * tw;
      tooth.setAttribute('position', new THREE.Float32BufferAttribute([
        x0, 0, d / 2, x0 + tw, 0, d / 2, x0 + tw, 2.2, d / 2,
        x0, 0, -d / 2, x0 + tw, 2.2, -d / 2, x0 + tw, 0, -d / 2,
        x0, 0, d / 2, x0 + tw, 2.2, d / 2, x0 + tw, 2.2, -d / 2,
        x0, 0, d / 2, x0 + tw, 2.2, -d / 2, x0, 0, -d / 2,
        x0 + tw, 0, d / 2, x0 + tw, 0, -d / 2, x0 + tw, 2.2, -d / 2,
        x0 + tw, 0, d / 2, x0 + tw, 2.2, -d / 2, x0 + tw, 2.2, d / 2,
      ], 3));
      b.add(roof, tooth, mul(L, M(0, 7, 0)), k % 2 ? '#5c6b73' : '#7a4f3f', { collide: true });
      b.add(roof, box(0.1, 1.6, d - 0.4), mul(L, M(x0 + tw - 0.08, 7.2, 0)), COLORS.glass, { glow: 1 });
    }
    for (let k = 0; k < 2; k++) b.add(doors, box(4, 4.5, 0.2), mul(L, M(-w / 4 + k * (w / 2), 0, d / 2 + 0.12)), k % 2 ? '#f2c14e' : '#3fa7d6');
    industryInfo.factoryLights.push(new THREE.Vector3(x, y + 6, z + d / 2 + 1));
    ctx.addPoi(D, new THREE.Vector3(x, y, z + d / 2 + 3));
  });

  // ---- Factory with chimneys
  {
    const x = 156, z = 26;
    ctx.forceClaim(x, z, 10);
    const fp = ctx.footprint(x, z, 14, 18, 0);
    const y = fp.max;
    const obj = b.object('Factory', 'factory', D, new THREE.Vector3(x, y + 6, z));
    const walls = b.surface(obj, 'brick walls', { density: 4, complexity: 1.1 });
    const stacks = b.surface(obj, 'chimneys', { density: 5, complexity: 1.3 });
    b.add(walls, box(14.4, y - fp.min + 0.5, 18.4), M(x, fp.min - 0.5, z), '#9a9a8a', { collide: true });
    b.add(walls, box(14, 10, 18), M(x, y, z), '#a85c48', { collide: true });
    b.add(walls, box(14.4, 0.5, 18.4), M(x, y + 10, z), '#3f5f6f', { collide: true });
    for (let k = 0; k < 6; k++) for (let f = 0; f < 2; f++) b.add(walls, box(0.1, 1.8, 2), M(x - 7.05, y + 2 + f * 4, z - 7.5 + k * 3), COLORS.glass, { glow: 1 });
    for (let k = 0; k < 3; k++) {
      b.add(stacks, cyl(0.9, 1.2, 14, 10), M(x + 3, y + 10, z - 5 + k * 5), k % 2 ? '#e8e8e8' : '#e46d4f', { collide: true });
      b.add(stacks, cyl(1.0, 1.0, 0.8, 10), M(x + 3, y + 22, z - 5 + k * 5), '#2f3e46');
    }
    industryInfo.factoryLights.push(new THREE.Vector3(x - 8, y + 8, z));
  }

  // ---- Storage tanks
  for (let i = 0; i < 4; i++) {
    const x = 104 + (i % 2) * 11, z = -6 + Math.floor(i / 2) * 11;
    ctx.forceClaim(x, z, 5.2);
    const y = ctx.h(x, z) - 0.2;
    const obj = b.object(`Storage tank ${i + 1}`, 'tank', D, new THREE.Vector3(x, y + 4, z));
    const s = b.surface(obj, 'tank shell', { density: 4, complexity: 1.1 });
    const t = b.surface(obj, 'ladder & rim', { density: 8, complexity: 1.4 });
    b.add(s, cyl(4.5, 4.5, 8, 16), M(x, y, z), ['#e0c070', '#6f8f9f', '#ffffff', '#59cd90'][i], { collide: true });
    b.add(s, cone(4.6, 1.4, 16), M(x, y + 8, z), '#8fa3ad');
    b.add(t, cyl(4.7, 4.7, 0.3, 16), M(x, y + 4, z), '#2f3e46');
    b.add(t, box(0.6, 8.6, 0.12), M(x, y, z + 4.55), '#f2c14e');
  }

  // ---- Shipping containers (each its own object), some stacked
  const cColors = ['#e46d4f', '#3fa7d6', '#59cd90', '#f2c14e', '#b07de8', '#e0644f', '#2f7fa8'];
  let ci = 0;
  for (let row = 0; row < 3; row++) for (let col = 0; col < 4; col++) {
    const x = 140 + col * 3.0, z = 40 + row * 7 + 6;
    const stack = (row + col) % 3 === 0 ? 2 : 1;
    ctx.forceClaim(x, z, 3.2);
    for (let s2 = 0; s2 < stack; s2++) {
      const y = ctx.h(x, z) + s2 * 2.6;
      const obj = b.object(`Container ${++ci}`, 'container', D, new THREE.Vector3(x, y + 1.3, z));
      const s = b.surface(obj, 'steel', { density: 6, complexity: 1.2 });
      const color = cColors[ci % cColors.length];
      b.add(s, box(2.5, 2.6, 6.1), M(x, y, z), color, { collide: true });
      for (let k = 0; k < 6; k++) b.add(s, box(2.56, 2.4, 0.12), M(x, y + 0.1, z - 2.8 + k * 1.12), color);
    }
  }
  // crystal on the container stack
  // ---- Gantry crane over the containers (static frame + moving trolley)
  {
    const x = 144.5, z = 53;
    const y = ctx.h(x, z);
    const obj = b.object('Gantry crane', 'crane', D, new THREE.Vector3(x, y + 10, z));
    const s = b.surface(obj, 'gantry', { density: 5, complexity: 1.4 });
    for (const [lx, lz] of [[-9, -12], [9, -12], [-9, 12], [9, 12]]) b.add(s, box(0.8, 13, 0.8), M(x + lx, y, z + lz), '#f2c14e', { collide: true });
    b.add(s, box(19, 1.2, 1.2), M(x, y + 13, z - 12), '#f2c14e', { collide: true });
    b.add(s, box(19, 1.2, 1.2), M(x, y + 13, z + 12), '#f2c14e', { collide: true });
    b.add(s, box(1.2, 1.2, 25), M(x - 9, y + 13, z), '#e46d4f');
    b.add(s, box(1.2, 1.2, 25), M(x + 9, y + 13, z), '#e46d4f');
    const trolleyGeo = composeGeometry([
      { geometry: box(3, 1.6, 26), color: '#e46d4f' },
      { geometry: box(2.2, 2, 2.2), matrix: M(0, -1.8, 0), color: '#2f3e46' },
      { geometry: box(0.1, 4, 0.1), matrix: M(0, -6, 0), color: '#333' },
      { geometry: box(2.6, 0.3, 6), matrix: M(0, -6.2, 0), color: '#f2c14e' },
    ]);
    const { object } = ctx.reg.addDynamic('Crane trolley', trolleyGeo, D, { area: 40, complexity: 1.5 });
    object.position.set(x, y + 13.2, z);
    object.updateMatrixWorld(true);
    ctx.dynamicRoot.add(object);
    let t0 = 0;
    ctx.animated.push({ district: D, update: (dt, _t, act) => { if (act > 0.25) { t0 += dt; object.position.x = x + Math.sin(t0 * 0.25) * 7; object.updateMatrixWorld(true); } } });
  }
  // ---- Tower crane (rotating jib)
  {
    const x = 120, z = 8;
    ctx.forceClaim(x, z, 2.5);
    const y = ctx.h(x, z);
    const obj = b.object('Tower crane', 'crane', D, new THREE.Vector3(x, y + 12, z));
    const s = b.surface(obj, 'mast', { density: 7, complexity: 1.4 });
    for (let k = 0; k < 8; k++) b.add(s, box(1.4, 3, 1.4), M(x, y + k * 3, z), k % 2 ? '#f2c14e' : '#e8b030', { collide: k === 0 });
    const jib = composeGeometry([
      { geometry: box(1.2, 1.2, 26), matrix: M(0, 0, 7), color: '#f2c14e' },
      { geometry: box(2.4, 2.4, 3), matrix: M(0, 0, -6), color: '#5c6b73' },
      { geometry: box(1.6, 1.8, 1.8), matrix: M(0, -1.6, 0.5), color: '#e46d4f' },
      { geometry: box(0.08, 6, 0.08), matrix: M(0, -6, 16), color: '#333' },
      { geometry: box(1.6, 0.6, 1.6), matrix: M(0, -6.6, 16), color: '#3fa7d6' },
    ]);
    const { object } = ctx.reg.addDynamic('Crane jib', jib, D, { area: 40, complexity: 1.5 });
    object.position.set(x, y + 24.6, z);
    object.updateMatrixWorld(true);
    ctx.dynamicRoot.add(object);
    ctx.animated.push({ district: D, update: (dt, _t, act) => { if (act > 0.25) { object.rotation.y += dt * 0.15; object.updateMatrixWorld(true); } } });
  }

  // ---- Pipes between tanks and factory
  const pipeObj = b.object('Pipelines', 'pipes', D, new THREE.Vector3(130, gy + 3, 8));
  const pipe = b.surface(pipeObj, 'pipes', { density: 6, complexity: 1.3 });
  for (let k = 0; k < 3; k++) {
    const z = 4 + k * 1.2;
    const y = gy + 3.2 + k * 0.4;
    b.add(pipe, cyl(0.35, 0.35, 30, 8), M(134, y, z, 0, 1, 1, 1, 0, Math.PI / 2), ['#f2c14e', '#3fa7d6', '#e46d4f'][k]);
  }
  for (let k = 0; k < 6; k++) b.add(pipe, box(0.3, 4.4, 4), M(121 + k * 5.5, gy, 5.2), '#5c6b73', { collide: true });
  ctx.place('pipeRack', 132, -14, 0, 1, D);
  ctx.place('pipeRack', 166, 4, Math.PI / 2, 1, D);

  // ---- Conveyor belt
  {
    const x = 132, z = 38;
    const y = ctx.h(x, z);
    const obj = b.object('Conveyor belt', 'conveyor', D, new THREE.Vector3(x, y + 1.5, z));
    const s = b.surface(obj, 'conveyor', { density: 7, complexity: 1.3 });
    b.add(s, box(1.8, 0.4, 14), M(x, y + 1.6, z, Math.PI / 2), '#2f3e46', { collide: true });
    for (let k = 0; k < 5; k++) b.add(s, box(0.2, 1.6, 1.6), M(x - 6 + k * 3, y, z), '#5c6b73');
    ctx.place('crate', x - 4, z, 0, 0.6, D, { y: y + 2.0 });
    ctx.place('crate', x + 2, z, 0.3, 0.6, D, { y: y + 2.0 });
  }

  // ---- Railway loop + locomotive
  const railCenter = { x: 112, z: 20 };
  const rail: { x: number; y: number; z: number }[] = [];
  for (let k = 0; k <= 48; k++) {
    const a = (k / 48) * Math.PI * 2;
    const x = railCenter.x + Math.cos(a) * 9, z = railCenter.z + Math.sin(a) * 18;
    rail.push({ x, y: ctx.h(x, z) + 0.12, z });
  }
  const railObj = b.object('Railway', 'rail', D, new THREE.Vector3(railCenter.x, gy, railCenter.z));
  const rs = b.surface(railObj, 'sleepers & rails', { density: 4, planarY: true, complexity: 1.1 });
  b.addTriangles(rs, ribbon(rail, 2.4), '#8a6a4a');
  b.addTriangles(rs, ribbon(rail.map((p) => ({ ...p, y: p.y + 0.06, x: p.x })), 1.6), '#9aa6b2');
  const loco = composeGeometry([
    { geometry: box(2.2, 1.0, 6), matrix: M(0, 0.4, 0), color: '#2f3e46' },
    { geometry: cyl(0.95, 0.95, 4, 10), matrix: M(0, 1.9, 0.6, 0, 1, 1, 1, Math.PI / 2), color: '#e46d4f' },
    { geometry: box(2.2, 2.4, 2), matrix: M(0, 1.4, -2), color: '#3fa7d6' },
    { geometry: box(2.4, 0.2, 2.3), matrix: M(0, 3.8, -2), color: '#2f3e46' },
    { geometry: cyl(0.3, 0.4, 1.2, 8), matrix: M(0, 2.6, 2.0), color: '#2f3e46' },
    { geometry: cone(1.1, 0.8, 4), matrix: M(0, 0.4, 3.4, Math.PI / 4, 1, 1, 1, Math.PI / 2), color: '#f2c14e' },
  ]);
  const { object: locoObj } = ctx.reg.addDynamic('Locomotive', loco, D, { area: 30, complexity: 1.6 });
  ctx.dynamicRoot.add(locoObj);
  let la = 0;
  const placeLoco = () => {
    const x = railCenter.x + Math.cos(la) * 9, z = railCenter.z + Math.sin(la) * 18;
    locoObj.position.set(x, ctx.h(x, z) + 0.3, z);
    locoObj.rotation.y = Math.atan2(-Math.sin(la) * 9, Math.cos(la) * 18);
    locoObj.updateMatrixWorld(true);
  };
  placeLoco();
  ctx.animated.push({ district: D, update: (dt, _t, act) => { if (act > 0.5) { la += dt * 0.18; placeLoco(); } } });

  // ---- Vehicles: forklifts & trucks (drive around the yard when restored)
  const forkGeo = () => composeGeometry([
    { geometry: box(1.2, 1.0, 2), matrix: M(0, 0.3, 0), color: '#f2c14e' },
    { geometry: box(1.1, 1.0, 0.9), matrix: M(0, 1.3, -0.3), color: '#2f3e46' },
    { geometry: box(0.1, 2.4, 0.1), matrix: M(0.4, 0, 1.1), color: '#333' },
    { geometry: box(0.1, 2.4, 0.1), matrix: M(-0.4, 0, 1.1), color: '#333' },
    { geometry: box(1.0, 0.08, 1.2), matrix: M(0, 0.2, 1.7), color: '#333' },
  ]);
  for (let i = 0; i < 3; i++) {
    const { object } = ctx.reg.addDynamic(`Forklift ${i + 1}`, forkGeo(), D, { area: 6, complexity: 1.5 });
    ctx.dynamicRoot.add(object);
    const cx2 = 126 + i * 7, cz2 = 30;
    let t1 = i * 2;
    const place = () => {
      const x = cx2 + Math.sin(t1 * 0.5) * 4, z = cz2 + Math.cos(t1 * 0.35) * 5;
      object.position.set(x, ctx.h(x, z), z);
      object.rotation.y = Math.atan2(Math.cos(t1 * 0.5) * 2, -Math.sin(t1 * 0.35) * 1.75);
      object.updateMatrixWorld(true);
    };
    place();
    ctx.animated.push({ district: D, update: (dt, _t, act) => { if (act > 0.25) { t1 += dt; place(); } } });
  }
  for (let i = 0; i < 2; i++) {
    const g = composeGeometry([
      { geometry: box(2.4, 2.6, 7), matrix: M(0, 1.0, -1.2), color: i ? '#ffffff' : '#3fa7d6' },
      { geometry: box(2.3, 2.2, 2.2), matrix: M(0, 0.6, 3.2), color: i ? '#e46d4f' : '#f2c14e' },
      { geometry: box(2.1, 0.9, 0.1), matrix: M(0, 1.9, 4.31), color: '#a8d8f0' },
      ...[-2.5, 0.5, 3.2].flatMap((zz) => [
        { geometry: cyl(0.5, 0.5, 0.3, 8), matrix: M(1.2, 0.5, zz, 0, 1, 1, 1, 0, Math.PI / 2), color: '#222' },
        { geometry: cyl(0.5, 0.5, 0.3, 8), matrix: M(-1.2, 0.5, zz, 0, 1, 1, 1, 0, Math.PI / 2), color: '#222' },
      ]),
    ]);
    const { object } = ctx.reg.addDynamic(`Truck ${i + 1}`, g, D, { area: 30, complexity: 1.4 });
    ctx.dynamicRoot.add(object);
    const road = ctx.t.roads.find((r) => r.def.id === (i ? 'industry-harbor' : 'village-industry'))!;
    let s = i * 30;
    const place = () => {
      const n = road.points.length;
      const total = (n - 1) * 2;
      let k = Math.floor(s) % total;
      const f = s - Math.floor(s);
      const back = k >= n - 1;
      if (back) k = total - k;
      const a = road.points[k], c2 = road.points[back ? Math.max(0, k - 1) : Math.min(n - 1, k + 1)];
      const x = a.x + (c2.x - a.x) * f, z = a.z + (c2.z - a.z) * f;
      const side = 1.6;
      const dx = c2.x - a.x, dz = c2.z - a.z;
      const l = Math.hypot(dx, dz) || 1;
      object.position.set(x + (dz / l) * side, ctx.h(x, z) + 0.05, z - (dx / l) * side);
      object.rotation.y = Math.atan2(dx, dz);
      object.updateMatrixWorld(true);
    };
    place();
    ctx.animated.push({ district: D, update: (dt, _t, act) => { if (act > 0.5) { s += dt * 3.5; place(); } } });
  }
  ctx.place('carParked', 118, 44, 0.2, 1, D, { tint: '#6f8f9f' });
  for (let i = 0; i < 10; i++) ctx.place(i % 2 ? 'barrel' : 'crate', 124 + (i % 5) * 1.6, 60 + Math.floor(i / 5) * 1.4, i, 0.9, D);
  // perimeter fence + lamps
  for (let i = 0; i < 10; i++) ctx.place('lamp', 110 + i * 6, 34, 0, 1.2, D, { name: 'Floodlight' });
  void carGeometry;
}
