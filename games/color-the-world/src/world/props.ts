// Prototype geometries for instanced restorable props (trees, furniture, vehicles...).
import * as THREE from 'three';
import { composeGeometry, type PartSpec } from '../paint/Restorables';
import { COLORS } from '../config/palettes';
import { box, cone, cyl, ico, M, rock, sphere } from './shapes';

type Proto = { geometry: THREE.BufferGeometry; wind?: number; area?: number; collider?: { r: number; h: number } };

function C(parts: PartSpec[]): THREE.BufferGeometry {
  return composeGeometry(parts);
}

export function buildPrototypes(): Record<string, Proto> {
  const P: Record<string, Proto> = {};

  P.trunk = { geometry: C([{ geometry: cyl(0.18, 0.32, 3.2, 6), color: COLORS.trunk }, { geometry: cyl(0.08, 0.1, 1.2, 5), matrix: M(0.2, 2.2, 0, 0, 1, 1, 1, 0, -0.7), color: COLORS.trunk }]), area: 3, collider: { r: 0.35, h: 3 } };
  P.canopy = {
    geometry: C([
      { geometry: ico(1.9, 0), matrix: M(0, 4.2, 0, 0, 1, 0.85, 1), color: COLORS.leaf },
      { geometry: ico(1.3, 0), matrix: M(0.9, 4.9, 0.4, 0.5, 1, 0.9, 1), color: '#6dbb58' },
      { geometry: ico(1.2, 0), matrix: M(-0.8, 4.6, -0.5, 1.1, 1, 0.9, 1), color: COLORS.leafDark },
    ]),
    wind: 0.12,
    area: 14,
  };
  P.pineTrunk = { geometry: C([{ geometry: cyl(0.14, 0.26, 2.2, 6), color: COLORS.trunk }]), area: 1.5, collider: { r: 0.3, h: 2 } };
  P.pineCanopy = {
    geometry: C([
      { geometry: cone(1.9, 2.8, 7), matrix: M(0, 1.6, 0), color: COLORS.pine },
      { geometry: cone(1.5, 2.4, 7), matrix: M(0, 3.1, 0, 0.4), color: '#3a8a55' },
      { geometry: cone(1.0, 2.0, 7), matrix: M(0, 4.5, 0, 0.8), color: '#47a060' },
    ]),
    wind: 0.08,
    area: 12,
  };
  P.appleCanopy = {
    geometry: C([
      { geometry: ico(1.5, 0), matrix: M(0, 2.9, 0, 0, 1.1, 0.8, 1.1), color: '#5aa84a' },
      { geometry: ico(1.0, 0), matrix: M(0.6, 3.4, 0.3), color: '#6dbb58' },
      { geometry: ico(0.16, 0), matrix: M(1.1, 2.6, 0.7), color: '#e2453c' },
      { geometry: ico(0.16, 0), matrix: M(-0.9, 2.8, 0.8), color: '#e2453c' },
      { geometry: ico(0.16, 0), matrix: M(0.3, 2.5, -1.2), color: '#e2453c' },
      { geometry: ico(0.16, 0), matrix: M(-1.1, 3.1, -0.4), color: '#f06a3c' },
    ]),
    wind: 0.08,
    area: 8,
  };
  P.appleTrunk = { geometry: C([{ geometry: cyl(0.12, 0.2, 2.2, 6), color: COLORS.trunk }]), area: 1, collider: { r: 0.25, h: 2 } };
  P.palmTrunk = {
    geometry: C([
      { geometry: cyl(0.16, 0.24, 2.4, 6), matrix: M(0, 0, 0, 0, 1, 1, 1, 0, 0.12), color: '#a07a50' },
      { geometry: cyl(0.13, 0.16, 2.4, 6), matrix: M(0.28, 2.3, 0, 0, 1, 1, 1, 0, 0.22), color: '#b08a5a' },
    ]),
    area: 2,
    collider: { r: 0.25, h: 3 },
  };
  const fronds: PartSpec[] = [];
  for (let i = 0; i < 7; i++) {
    fronds.push({ geometry: box(0.5, 0.06, 2.4), matrix: M(0.8 + Math.cos((i / 7) * Math.PI * 2) * 0.9, 4.6, Math.sin((i / 7) * Math.PI * 2) * 0.9, -(i / 7) * Math.PI * 2 + Math.PI / 2, 1, 1, 1, 0.45, 0), color: i % 2 ? '#3f9a4f' : '#58b060' });
  }
  fronds.push({ geometry: ico(0.3, 0), matrix: M(0.8, 4.6, 0), color: '#7a5a3a' });
  P.palmFronds = { geometry: C(fronds), wind: 0.18, area: 6 };
  P.bush = { geometry: C([{ geometry: ico(0.9, 0), matrix: M(0, 0.55, 0, 0, 1.2, 0.8, 1), color: '#4f9e4a' }, { geometry: ico(0.6, 0), matrix: M(0.5, 0.75, 0.2), color: '#64b356' }]), wind: 0.05, area: 2.5 };
  P.flowerBush = {
    geometry: C([
      { geometry: ico(0.7, 0), matrix: M(0, 0.45, 0, 0, 1.3, 0.7, 1), color: '#4f9e4a' },
      { geometry: ico(0.13, 0), matrix: M(0.4, 0.85, 0.2), color: COLORS.flowerPink },
      { geometry: ico(0.13, 0), matrix: M(-0.3, 0.8, 0.3), color: COLORS.flowerYellow },
      { geometry: ico(0.13, 0), matrix: M(0.1, 0.9, -0.35), color: COLORS.flowerRed },
      { geometry: ico(0.13, 0), matrix: M(-0.5, 0.7, -0.2), color: COLORS.flowerBlue },
    ]),
    wind: 0.04,
    area: 2,
  };
  P.rock = { geometry: C([{ geometry: rock(7, 1), color: COLORS.rock }]), area: 3, collider: { r: 0.9, h: 1 } };
  P.rockBig = { geometry: C([{ geometry: rock(13, 2.6), color: '#a39a90' }, { geometry: rock(29, 1.3), matrix: M(1.8, 0, 1.0), color: COLORS.rockDark }]), area: 16, collider: { r: 2.4, h: 2.4 } };
  P.mushroom = { geometry: C([{ geometry: cyl(0.07, 0.09, 0.35, 5), color: '#f4ecd8' }, { geometry: cone(0.26, 0.2, 7), matrix: M(0, 0.32, 0), color: '#d9443c' }]), area: 0.6 };
  P.log = { geometry: C([{ geometry: cyl(0.3, 0.3, 3.4, 7), matrix: M(0, 0.3, 1.7, 0, 1, 1, 1, Math.PI / 2), color: '#7a5236' }]), area: 3.5, collider: { r: 0.4, h: 0.6 } };
  P.bench = {
    geometry: C([
      { geometry: box(1.8, 0.08, 0.5), matrix: M(0, 0.45, 0), color: COLORS.wood },
      { geometry: box(1.8, 0.5, 0.07), matrix: M(0, 0.5, -0.24, 0, 1, 1, 1, -0.15), color: COLORS.wood },
      { geometry: box(0.08, 0.45, 0.45), matrix: M(-0.8, 0, 0), color: '#3c4a45' },
      { geometry: box(0.08, 0.45, 0.45), matrix: M(0.8, 0, 0), color: '#3c4a45' },
    ]),
    area: 2,
  };
  P.lamp = {
    geometry: C([
      { geometry: cyl(0.07, 0.1, 3.6, 6), color: '#2f4f4a' },
      { geometry: cyl(0.16, 0.22, 0.2, 6), color: '#2f4f4a' },
      { geometry: cone(0.32, 0.35, 6), matrix: M(0, 3.85, 0), color: '#2f4f4a' },
      { geometry: cyl(0.18, 0.13, 0.4, 6), matrix: M(0, 3.45, 0), color: '#ffe6a0' },
    ]),
    area: 1.2,
  };
  P.flowerPot = {
    geometry: C([
      { geometry: cyl(0.32, 0.24, 0.45, 7), color: '#c8704a' },
      { geometry: ico(0.33, 0), matrix: M(0, 0.6, 0), color: '#5fae4f' },
      { geometry: ico(0.1, 0), matrix: M(0.15, 0.85, 0.1), color: COLORS.flowerRed },
      { geometry: ico(0.1, 0), matrix: M(-0.15, 0.8, 0.12), color: COLORS.flowerYellow },
      { geometry: ico(0.1, 0), matrix: M(0, 0.88, -0.15), color: COLORS.flowerPink },
    ]),
    area: 0.8,
  };
  P.mailbox = {
    geometry: C([
      { geometry: box(0.08, 1.0, 0.08), color: '#4a4a4a' },
      { geometry: box(0.36, 0.3, 0.5), matrix: M(0, 1.0, 0), color: '#e0453c' },
      { geometry: cyl(0.18, 0.18, 0.5, 8), matrix: M(0, 1.3, 0.25, 0, 1, 1, 1, Math.PI / 2), color: '#e0453c' },
    ]),
    area: 0.8,
  };
  P.bicycle = {
    geometry: C([
      { geometry: cyl(0.33, 0.33, 0.05, 10), matrix: M(-0.5, 0.33, 0, 0, 1, 1, 1, Math.PI / 2, 0), color: '#2d2d2d' },
      { geometry: cyl(0.33, 0.33, 0.05, 10), matrix: M(0.5, 0.33, 0, 0, 1, 1, 1, Math.PI / 2, 0), color: '#2d2d2d' },
      { geometry: box(1.0, 0.05, 0.05), matrix: M(0, 0.6, 0), color: '#3fa7d6' },
      { geometry: box(0.05, 0.4, 0.05), matrix: M(-0.25, 0.4, 0), color: '#3fa7d6' },
      { geometry: box(0.24, 0.05, 0.12), matrix: M(-0.3, 0.82, 0), color: '#4a3a2a' },
      { geometry: box(0.05, 0.3, 0.4), matrix: M(0.45, 0.65, 0), color: '#3fa7d6' },
    ]),
    area: 1,
  };
  P.cafeSet = {
    geometry: C([
      { geometry: cyl(0.04, 0.04, 2.3, 5), color: '#ddd' },
      { geometry: cone(1.4, 0.5, 8), matrix: M(0, 2.1, 0), color: '#e0644f' },
      { geometry: cyl(0.45, 0.45, 0.05, 8), matrix: M(0, 0.72, 0), color: '#f4f4f0' },
      { geometry: cyl(0.05, 0.05, 0.72, 5), color: '#555' },
      { geometry: box(0.4, 0.45, 0.4), matrix: M(0.75, 0, 0), color: '#3f6e8f' },
      { geometry: box(0.4, 0.45, 0.4), matrix: M(-0.75, 0, 0), color: '#3f6e8f' },
      { geometry: box(0.05, 0.4, 0.4), matrix: M(0.95, 0.45, 0), color: '#3f6e8f' },
      { geometry: box(0.05, 0.4, 0.4), matrix: M(-0.95, 0.45, 0), color: '#3f6e8f' },
    ]),
    area: 3,
  };
  P.hayBale = { geometry: C([{ geometry: cyl(0.7, 0.7, 1.2, 10), matrix: M(0, 0.7, -0.6, 0, 1, 1, 1, Math.PI / 2), color: '#e6c25a' }]), area: 3, collider: { r: 0.75, h: 1.4 } };
  P.crate = { geometry: C([{ geometry: box(1, 1, 1), color: '#b07a48' }, { geometry: box(1.04, 0.12, 1.04), matrix: M(0, 0.45, 0), color: '#8a5a32' }]), area: 3, collider: { r: 0.6, h: 1 } };
  P.barrel = { geometry: C([{ geometry: cyl(0.4, 0.4, 1.1, 8), color: '#3f7ab8' }, { geometry: cyl(0.42, 0.42, 0.1, 8), matrix: M(0, 0.85, 0), color: '#2f5a88' }]), area: 1.5 };
  P.wheat = {
    geometry: C([
      { geometry: cone(0.35, 1.1, 5), color: '#e8c547' },
      { geometry: cone(0.3, 1.0, 5), matrix: M(0.45, 0, 0.2), color: '#d9b43c' },
      { geometry: cone(0.3, 0.95, 5), matrix: M(-0.4, 0, -0.25), color: '#f0d060' },
    ]),
    wind: 0.15,
    area: 1.2,
  };
  P.veg = {
    geometry: C([
      { geometry: ico(0.35, 0), matrix: M(0, 0.25, 0, 0, 1, 0.7, 1), color: '#5fae4f' },
      { geometry: ico(0.22, 0), matrix: M(0.25, 0.3, 0.1), color: '#e0663c' },
      { geometry: ico(0.3, 0), matrix: M(-0.3, 0.28, 0), color: '#8fbf5a' },
    ]),
    wind: 0.03,
    area: 0.9,
  };
  P.umbrella = {
    geometry: C([
      { geometry: cyl(0.04, 0.04, 2.4, 5), color: '#eee' },
      { geometry: cone(1.5, 0.6, 8), matrix: M(0, 2.1, 0), color: '#ff6f61' },
      { geometry: box(0.8, 0.12, 1.8), matrix: M(1.1, 0.0, 0), color: '#ffd166' },
    ]),
    area: 3,
  };
  P.surfboard = { geometry: C([{ geometry: box(0.55, 2.1, 0.08), matrix: M(0, 0, 0, 0, 1, 1, 1, -0.15), color: '#3fb7c9' }, { geometry: box(0.1, 2.0, 0.09), matrix: M(0, 0.02, 0, 0, 1, 1, 1, -0.15), color: '#ffd166' }]), area: 1.3 };
  P.coral = {
    geometry: C([
      { geometry: cone(0.3, 1.0, 5), color: '#ff7f7f' },
      { geometry: cone(0.22, 0.8, 5), matrix: M(0.35, 0, 0.1, 0, 1, 1, 1, 0, -0.4), color: '#ff9f6a' },
      { geometry: ico(0.35, 0), matrix: M(-0.4, 0.2, 0.2), color: '#c77dff' },
      { geometry: ico(0.25, 0), matrix: M(0.1, 0.1, -0.45), color: '#ffd166' },
    ]),
    wind: 0.05,
    area: 1.2,
  };
  P.trafficLight = {
    geometry: C([
      { geometry: cyl(0.07, 0.07, 3.2, 6), color: '#3a3f47' },
      { geometry: box(0.35, 0.9, 0.3), matrix: M(0, 3.0, 0), color: '#2d3239' },
      { geometry: sphere(0.1, 6, 4), matrix: M(0, 3.7, 0.16), color: '#ff4b4b' },
      { geometry: sphere(0.1, 6, 4), matrix: M(0, 3.45, 0.16), color: '#ffd166' },
      { geometry: sphere(0.1, 6, 4), matrix: M(0, 3.2, 0.16), color: '#3ddc84' },
    ]),
    area: 1,
  };
  P.busStop = {
    geometry: C([
      { geometry: box(3, 0.08, 1.4), matrix: M(0, 2.4, 0), color: '#5a67d8' },
      { geometry: box(0.08, 2.4, 0.08), matrix: M(-1.4, 0, -0.6), color: '#8892a0' },
      { geometry: box(0.08, 2.4, 0.08), matrix: M(1.4, 0, -0.6), color: '#8892a0' },
      { geometry: box(2.8, 1.8, 0.05), matrix: M(0, 0.4, -0.65), color: '#a8d8f0' },
      { geometry: box(2.2, 0.08, 0.4), matrix: M(0, 0.5, -0.4), color: '#ffd166' },
    ]),
    area: 5,
  };
  P.sculpture = {
    geometry: C([
      { geometry: box(1.6, 0.8, 1.6), color: '#e6e0d4' },
      { geometry: new THREE.TorusKnotGeometry(0.7, 0.22, 48, 6).toNonIndexed(), matrix: M(0, 2.0, 0), color: '#ff5d8f' },
    ]),
    area: 6,
  };
  P.tent = {
    geometry: C([
      { geometry: cone(1.6, 2.0, 4), matrix: M(0, 0, 0, Math.PI / 4), color: '#f29e4c' },
      { geometry: box(0.7, 1.0, 0.05), matrix: M(0, 0, 1.12), color: '#5a3a24' },
    ]),
    area: 6,
  };
  P.campfire = {
    geometry: C([
      { geometry: cyl(0.6, 0.7, 0.2, 8), color: '#7b746e' },
      { geometry: cone(0.35, 0.7, 5), matrix: M(0, 0.15, 0), color: '#ff8a3c' },
      { geometry: box(1.0, 0.15, 0.15), matrix: M(0, 0.2, 0, 0.6), color: '#6e4a2c' },
    ]),
    area: 1,
  };
  P.fencePost = { geometry: C([{ geometry: box(0.12, 1.1, 0.12), color: '#f2e6cf' }, { geometry: box(2.2, 0.1, 0.06), matrix: M(1.1, 0.75, 0), color: '#f2e6cf' }, { geometry: box(2.2, 0.1, 0.06), matrix: M(1.1, 0.35, 0), color: '#f2e6cf' }]), area: 1.2 };
  P.carParked = { geometry: carGeometry('#e0453c'), area: 8, collider: { r: 1.2, h: 1.4 } };
  P.antennaDish = { geometry: C([{ geometry: cyl(0.1, 0.1, 1.4, 5), color: '#ccc' }, { geometry: cone(0.9, 0.4, 10), matrix: M(0, 1.6, 0, 0, 1, 1, 1, Math.PI * 0.7), color: '#eef' }]), area: 2 };
  P.pipeRack = {
    geometry: C([
      { geometry: box(0.2, 3, 0.2), matrix: M(-2, 0, 0), color: '#6f8f9f' },
      { geometry: box(0.2, 3, 0.2), matrix: M(2, 0, 0), color: '#6f8f9f' },
      { geometry: cyl(0.25, 0.25, 4.4, 8), matrix: M(0, 2.6, 0.25, 0, 1, 1, 1, 0, Math.PI / 2), color: '#f2c14e' },
      { geometry: cyl(0.18, 0.18, 4.4, 8), matrix: M(0, 2.6, -0.3, 0, 1, 1, 1, 0, Math.PI / 2), color: '#3fa7d6' },
    ]),
    area: 6,
  };
  P.waterLily = { geometry: C([{ geometry: cyl(0.4, 0.4, 0.03, 7), color: '#5fae4f' }, { geometry: ico(0.1, 0), matrix: M(0.1, 0.06, 0), color: '#f29ccf' }]), area: 0.5 };
  P.reeds = { geometry: C([0, 1, 2, 3, 4].map((i) => ({ geometry: cyl(0.02, 0.04, 1.4 + (i % 2) * 0.4, 4), matrix: M(Math.cos(i * 1.3) * 0.3, 0, Math.sin(i * 1.3) * 0.3), color: i % 2 ? '#7fa84a' : '#9ab85a' }))), wind: 0.12, area: 0.6 };
  return P;
}

export function carGeometry(body: string): THREE.BufferGeometry {
  return composeGeometry([
    { geometry: box(1.8, 0.7, 3.8), matrix: M(0, 0.35, 0), color: body },
    { geometry: box(1.6, 0.6, 2.0), matrix: M(0, 1.05, -0.2), color: body },
    { geometry: box(1.62, 0.45, 1.6), matrix: M(0, 1.1, -0.2), color: '#a8d8f0' },
    { geometry: cyl(0.34, 0.34, 0.25, 8), matrix: M(0.9, 0.34, 1.2, 0, 1, 1, 1, 0, Math.PI / 2), color: '#222' },
    { geometry: cyl(0.34, 0.34, 0.25, 8), matrix: M(-0.9, 0.34, 1.2, 0, 1, 1, 1, 0, Math.PI / 2), color: '#222' },
    { geometry: cyl(0.34, 0.34, 0.25, 8), matrix: M(0.9, 0.34, -1.2, 0, 1, 1, 1, 0, Math.PI / 2), color: '#222' },
    { geometry: cyl(0.34, 0.34, 0.25, 8), matrix: M(-0.9, 0.34, -1.2, 0, 1, 1, 1, 0, Math.PI / 2), color: '#222' },
    { geometry: box(0.4, 0.15, 0.05), matrix: M(0.55, 0.5, 1.9), color: '#fff3b0' },
    { geometry: box(0.4, 0.15, 0.05), matrix: M(-0.55, 0.5, 1.9), color: '#fff3b0' },
  ]);
}

export function boatGeometry(hull: string, sail = false): THREE.BufferGeometry {
  const parts: PartSpec[] = [
    { geometry: box(2.4, 0.9, 6), matrix: M(0, 0, 0), color: hull },
    { geometry: cone(1.2, 1.6, 4), matrix: M(0, 0.45, 3.6, Math.PI / 4, 1, 1, 0.9, Math.PI / 2), color: hull },
    { geometry: box(2.5, 0.12, 6.2), matrix: M(0, 0.9, 0), color: '#ffffff' },
    { geometry: box(2.0, 0.08, 5.4), matrix: M(0, 0.95, 0), color: COLORS.wood },
  ];
  if (sail) {
    parts.push({ geometry: cyl(0.06, 0.08, 6, 5), matrix: M(0, 1, 0.4), color: '#ddd' });
    const s = new THREE.BufferGeometry();
    s.setAttribute('position', new THREE.Float32BufferAttribute([0, 1.4, 0.5, 0, 6.6, 0.5, 0, 1.4, -2.6, 0, 1.4, -2.6, 0, 6.6, 0.5, 0, 1.4, 0.5], 3));
    parts.push({ geometry: s, color: '#fffaf0' });
  } else {
    parts.push({ geometry: box(1.6, 1.2, 1.8), matrix: M(0, 0.95, -1.2), color: '#ffffff' });
    parts.push({ geometry: box(1.7, 0.12, 2.0), matrix: M(0, 2.15, -1.2), color: '#2f5f8a' });
  }
  return composeGeometry(parts);
}
