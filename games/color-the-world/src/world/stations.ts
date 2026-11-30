// Paint refill stations, upgrade workshops and drone pads.
import * as THREE from 'three';
import type { WorldCtx } from './kit';
import { DRONE_PADS, STATIONS, type StationDef, type DistrictId } from './layout';
import { box, cone, cyl, disk, M, mul } from './shapes';

export interface StationInfo {
  def: StationDef | { id: string; kind: 'dronepad'; district: DistrictId; pos: { x: number; z: number } };
  pos: THREE.Vector3;
  radius: number;
}

export function buildStations(ctx: WorldCtx): StationInfo[] {
  const out: StationInfo[] = [];
  const b = ctx.b;
  for (const def of STATIONS) {
    const { x, z } = def.pos;
    const y = ctx.h(x, z);
    ctx.forceClaim(x, z, 3);
    if (def.kind === 'refill') {
      const obj = b.object('Paint Refill Station', 'station', def.district, new THREE.Vector3(x, y + 1.5, z));
      const s = b.surface(obj, 'station', { density: 9, complexity: 1.3 });
      const can = b.surface(obj, 'paint tank', { density: 9, complexity: 1.3 });
      b.add(s, cyl(2.2, 2.4, 0.3, 12), M(x, y - 0.1, z), '#e6e0d4', { collide: true });
      b.add(can, cyl(1.0, 1.0, 2.2, 12), M(x, y + 0.2, z), '#ffffff', { collide: true });
      // colour bands on the tank
      const bands = ['#e65f5c', '#f2b134', '#7fc97a', '#5aa9e6', '#b07de8'];
      bands.forEach((c, i) => b.add(can, cyl(1.03, 1.03, 0.3, 12), M(x, y + 0.45 + i * 0.36, z), c, { glow: 0.5 }));
      b.add(can, cyl(1.05, 1.0, 0.25, 12), M(x, y + 2.4, z), '#4a5568');
      b.add(s, cyl(0.08, 0.08, 3.4, 6), M(x + 1.6, y + 0.2, z), '#4a5568');
      b.add(s, box(1.2, 0.5, 0.15), M(x + 1.6, y + 3.4, z), '#ffd166', { glow: 1 });
      b.add(s, cone(0.5, 0.6, 6), M(x, y + 2.65, z), '#e65f5c');
      // hose + nozzle
      b.add(s, box(0.12, 0.12, 1.4), M(x + 0.9, y + 1.3, z + 0.7, 0.6), '#2d3748');
      out.push({ def, pos: new THREE.Vector3(x, y, z), radius: 3.4 });
    } else {
      const ry = Math.atan2(0 - x, 20 - z);
      const L = M(x, y, z, ry);
      const obj = b.object('Upgrade Workshop', 'station', def.district, new THREE.Vector3(x, y + 2, z));
      const s = b.surface(obj, 'workshop', { density: 7, complexity: 1.2 });
      const sign = b.surface(obj, 'sign', { density: 10, complexity: 1.5 });
      b.add(s, box(5.2, 3.6, 4.2), mul(L, M(0, 0, -1.2)), '#d8c09a', { collide: true });
      b.add(s, box(5.8, 0.4, 5.4), mul(L, M(0, 3.6, -0.8)), '#5f6f8f', { collide: true });
      b.add(s, box(3.2, 2.6, 0.1), mul(L, M(0, 0, 0.92)), '#4a5568');
      b.add(s, box(3.6, 0.1, 1.6), mul(L, M(0, 3.0, 1.6)), '#e65f5c');
      b.add(sign, box(3.4, 0.9, 0.12), mul(L, M(0, 4.0, 1.0)), '#ffd166', { glow: 1 });
      // giant brush icon on roof
      b.add(sign, cyl(0.12, 0.12, 2.2, 6), mul(L, M(1.7, 4.0, -1.2, 0, 1, 1, 1, 0, 0.6)), '#9c6b3f');
      b.add(sign, box(0.7, 0.8, 0.3), mul(L, M(2.5, 5.6, -1.2, 0, 1, 1, 1, 0, 0.6)), '#5aa9e6');
      b.add(s, disk(2.4, 10, 0.03), mul(L, M(0, 0, 2.6)), '#c9b8a0');
      const front = new THREE.Vector3(0, 0, 2.6).applyMatrix4(L);
      out.push({ def, pos: front, radius: 3.2 });
    }
  }
  for (const pad of DRONE_PADS) {
    const { x, z } = pad.pos;
    const y = ctx.h(x, z);
    ctx.forceClaim(x, z, 2.5);
    const obj = ctx.b.object('Drone Charging Pad', 'station', pad.district, new THREE.Vector3(x, y, z));
    const s = ctx.b.surface(obj, 'pad', { density: 8, complexity: 1.2 });
    ctx.b.add(s, cyl(2.4, 2.6, 0.35, 10), M(x, y - 0.1, z), '#4a5568', { collide: true });
    ctx.b.add(s, cyl(1.6, 1.6, 0.05, 10), M(x, y + 0.25, z), '#59cd90', { glow: 1 });
    ctx.b.add(s, box(0.2, 2.2, 0.2), M(x + 2.2, y, z), '#9aa5b4');
    ctx.b.add(s, box(0.5, 0.5, 0.5), M(x + 2.2, y + 2.2, z), '#59cd90', { glow: 1 });
    out.push({ def: { id: `pad-${pad.district}`, kind: 'dronepad', district: pad.district, pos: pad.pos }, pos: new THREE.Vector3(x, y + 0.3, z), radius: 2.6 });
  }
  return out;
}
