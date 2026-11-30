import * as THREE from 'three';
import { buildHouse, type WorldCtx } from '../kit';
import { PALETTES, COLORS } from '../../config/palettes';
import { boatGeometry } from '../props';
import { box, cone, cyl, M, rock } from '../shapes';
import { CRYSTALS, LANDMARKS } from '../layout';

const P = PALETTES.harbor;

/** Walk from (x,z) along dir until the terrain drops below `level`. */
function coastPoint(ctx: WorldCtx, x: number, z: number, dx: number, dz: number, level = 0.4): THREE.Vector3 {
  const l = Math.hypot(dx, dz);
  dx /= l;
  dz /= l;
  for (let s = 0; s < 120; s += 0.5) {
    const px = x + dx * s, pz = z + dz * s;
    if (ctx.h(px, pz) < level) return new THREE.Vector3(px, ctx.h(px, pz), pz);
  }
  return new THREE.Vector3(x + dx * 120, 0, z + dz * 120);
}

export const harborInfo = { beam: null as THREE.Mesh | null, beamPos: new THREE.Vector3() };

export function buildHarbor(ctx: WorldCtx): void {
  const b = ctx.b;
  const D = 'harbor' as const;
  const C = { x: 95, z: 140 };

  // ---- Lighthouse on the eastern headland
  {
    const cp = coastPoint(ctx, 120, 120, 1, 0.55, 1.6);
    const x = cp.x - 3, z = cp.z - 1.5;
    ctx.forceClaim(x, z, 5);
    const y = ctx.h(x, z) - 0.3;
    const obj = b.object('Lighthouse', 'landmark', D, new THREE.Vector3(x, y + 9, z));
    const tower = b.surface(obj, 'tower', { density: 6, complexity: 1.3 });
    const top = b.surface(obj, 'lantern', { density: 8, complexity: 1.6 });
    b.add(tower, cyl(3.4, 3.8, 1.2, 12), M(x, y - 0.5, z), '#9a8f86', { collide: true });
    for (let i = 0; i < 6; i++) b.add(tower, cyl(2.4 - (i + 1) * 0.15, 2.4 - i * 0.15, 2.2, 12), M(x, y + 0.7 + i * 2.2, z), i % 2 ? '#e0644f' : '#ffffff', { collide: true });
    b.add(top, cyl(2.4, 2.4, 0.3, 12), M(x, y + 13.9, z), '#2f5f8a', { collide: true });
    b.add(top, cyl(1.3, 1.3, 2.0, 10), M(x, y + 14.2, z), '#ffe6a0', { glow: 1 });
    b.add(top, cone(1.6, 1.6, 10), M(x, y + 16.2, z), '#e0644f');
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      b.add(top, box(0.08, 1.0, 0.08), M(x + Math.cos(a) * 2.3, y + 14.2, z + Math.sin(a) * 2.3), '#ffffff');
    }
    const beam = new THREE.Mesh(
      new THREE.ConeGeometry(3, 30, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: '#fff3c0', transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide, fog: false }),
    );
    beam.geometry.translate(0, -15, 0);
    beam.geometry.rotateZ(Math.PI / 2);
    beam.position.set(x, y + 15.2, z);
    beam.visible = false;
    ctx.dynamicRoot.add(beam);
    harborInfo.beam = beam;
    harborInfo.beamPos.set(x, y, z);
    const lm = LANDMARKS.find((l) => l.id === 'lighthouse');
    if (lm) lm.pos = { x, z };
    const cr = CRYSTALS.find((c) => c.hint === 'Lighthouse gallery');
    if (cr) Object.assign(cr, { x: x + 2.1, z, y: 14.4 });
  }

  // ---- Docks / marina (plank decks on posts, collidable)
  const dockObj = b.object('Marina docks', 'dock', D, new THREE.Vector3(105, 1, 162));
  const docks: { start: THREE.Vector3; dir: THREE.Vector3; len: number }[] = [];
  const dockStarts: [number, number, number, number, number][] = [[92, 148, 0.15, 1, 26], [108, 146, 0.25, 1, 32], [124, 140, 0.45, 1, 30], [72, 156, -0.05, 1, 18]];
  for (const [sx, sz, dxx, dzz, len] of dockStarts) {
    const start = coastPoint(ctx, sx, sz - 12, dxx, dzz, 1.2);
    const dir = new THREE.Vector3(dxx, 0, dzz).normalize();
    const surf = b.surface(dockObj, `dock planks ${docks.length + 1}`, { density: 5, complexity: 1.1 });
    const ry = Math.atan2(dir.x, dir.z);
    const deckY = 1.25;
    for (let s = 0; s < len; s += 4) {
      const px = start.x + dir.x * (s + 2), pz = start.z + dir.z * (s + 2);
      b.add(surf, box(3, 0.25, 4.05), M(px, deckY - 0.25, pz, ry), '#b5875a', { collide: true });
      for (const side of [-1, 1]) b.add(surf, cyl(0.18, 0.18, 4, 6), M(px + Math.cos(ry) * side * 1.4, deckY - 4, pz - Math.sin(ry) * side * 1.4), '#7a5236');
    }
    // ramp from the shore
    b.add(surf, box(3, 0.25, 4), M(start.x - dir.x * 1.5, Math.max(deckY - 0.25, ctx.h(start.x - dir.x * 3, start.z - dir.z * 3) - 0.1), start.z - dir.z * 1.5, ry, 1, 1, 1, 0.05), '#b5875a', { collide: true });
    docks.push({ start, dir, len });
    ctx.place('crate', start.x + dir.x * 6 + 1, start.z + dir.z * 6, 0.3, 0.8, D, { y: deckY });
    ctx.place('barrel', start.x + dir.x * 9 - 1, start.z + dir.z * 9, 0, 1, D, { y: deckY });
    ctx.addPoi(D, start.clone().setY(deckY));
  }
  const longDock = docks[2];
  if (longDock) {
    const end = longDock.start.clone().addScaledVector(longDock.dir, longDock.len);
    const cr = CRYSTALS.find((c) => c.hint === 'Tip of the long dock');
    if (cr) Object.assign(cr, { x: end.x, z: end.z, y: 1.3 - ctx.h(end.x, end.z) });
  }

  // ---- Boats (moving restorables): moored ones bob, others cruise when restored
  const routes: THREE.Vector3[][] = [
    [new THREE.Vector3(100, 0, 190), new THREE.Vector3(150, 0, 175), new THREE.Vector3(175, 0, 120), new THREE.Vector3(150, 0, 168)],
    [new THREE.Vector3(60, 0, 190), new THREE.Vector3(20, 0, 205), new THREE.Vector3(-40, 0, 200), new THREE.Vector3(30, 0, 195)],
  ];
  const hulls = ['#2f7fa8', '#e0644f', '#ffd166', '#06d6a0', '#ffffff', '#ff6f61'];
  docks.forEach((dk, i) => {
    for (let k = 0; k < 2; k++) {
      if (i === 3 && k === 1) continue;
      const geo = boatGeometry(hulls[(i * 2 + k) % hulls.length], (i + k) % 2 === 0);
      const { object } = ctx.reg.addDynamic(`Boat ${i}-${k}`, geo, D, { area: 26, complexity: 1.4 });
      const side = k === 0 ? 1 : -1;
      const base = dk.start.clone().addScaledVector(dk.dir, 8 + k * 9).add(new THREE.Vector3(Math.cos(Math.atan2(dk.dir.x, dk.dir.z)) * side * 3.6, 0, -Math.sin(Math.atan2(dk.dir.x, dk.dir.z)) * side * 3.6));
      base.y = -0.35;
      object.position.copy(base);
      object.rotation.y = Math.atan2(dk.dir.x, dk.dir.z);
      object.updateMatrixWorld(true);
      ctx.dynamicRoot.add(object);
      const route = routes[(i + k) % routes.length];
      const cruise = i === 1 && k === 0 ? route : i === 0 && k === 1 ? routes[1] : null;
      let s = 0;
      const phase = i * 1.7 + k;
      ctx.animated.push({
        district: D,
        update: (dt, t, act) => {
          if (cruise && act > 0.25) {
            s += dt * 4;
            const seg = cruise.length;
            const total = s / 40;
            const i0 = Math.floor(total) % seg;
            const f = total - Math.floor(total);
            const a = cruise[i0], c2 = cruise[(i0 + 1) % seg];
            object.position.set(a.x + (c2.x - a.x) * f, -0.35, a.z + (c2.z - a.z) * f);
            object.rotation.y = Math.atan2(c2.x - a.x, c2.z - a.z);
          }
          object.position.y = -0.35 + Math.sin(t * 1.2 + phase) * 0.12;
          object.rotation.z = Math.sin(t * 0.9 + phase) * 0.04;
          object.updateMatrixWorld(true);
        },
      });
    }
  });

  // ---- Promenade buildings: restaurant, beach huts, lifeguard tower
  {
    const x = 80, z = 132;
    if (ctx.claim(x, z, 6, 0.6)) {
      const info = buildHouse(ctx, D, x, z, 0.1, { w: 10, d: 7, floors: 1, floorH: 3.4, roof: 'flat', wall: '#ffffff', roofColor: '#2f7fa8', trim: '#2f5f8a', door: '#e0644f', shutter: null, name: 'Seafood Restaurant', kind: 'shop', awning: '#3fb7c9', sign: '#ff6f61', frontStoreWindows: true });
      ctx.addPoi(D, info.door);
      for (let i = 0; i < 3; i++) ctx.place('cafeSet', info.door.x + (i - 1) * 3.2, info.door.z + 2.5, i, 1, D, { name: 'Terrace table' });
    }
  }
  const huts: [number, number][] = [[40, 162], [50, 164], [60, 162], [30, 160], [140, 128]];
  huts.forEach(([x, z], i) => {
    if (!ctx.claim(x, z, 2.6, 0.5)) return;
    const info = buildHouse(ctx, D, x, z, Math.PI + 0.1, { w: 3.4, d: 3, floors: 1, floorH: 2.6, roof: 'hip', roofH: 1.4, wall: P.walls[i % P.walls.length], roofColor: P.roofs[i % P.roofs.length], trim: '#ffffff', door: P.doors[i % 2], shutter: null, name: `Beach hut ${i + 1}`, chimney: false, density: 9 });
    ctx.addPoi(D, info.door);
  });
  {
    const x = 70, z = 168;
    ctx.forceClaim(x, z, 2.5);
    const y = ctx.h(x, z);
    const obj = b.object('Lifeguard tower', 'tower', D, new THREE.Vector3(x, y + 3, z));
    const s = b.surface(obj, 'tower', { density: 9, complexity: 1.4 });
    for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.add(s, box(0.2, 3.2, 0.2), M(x + lx, y - 0.2, z + lz), '#ffffff', { collide: true });
    b.add(s, box(2.6, 0.2, 2.6), M(x, y + 3, z), '#ff6f61', { collide: true });
    b.add(s, box(2.4, 1.6, 2.4), M(x, y + 3.2, z), '#ffd166');
    b.add(s, cone(2.2, 1.2, 4), M(x, y + 4.8, z, Math.PI / 4), '#ff6f61');
    b.add(s, box(0.8, 3.6, 0.1), M(x, y - 0.2, z - 1.8, 0, 1, 1, 1, 0.5), '#ffffff', { collide: true });
  }
  // ---- Rock pools + corals in the shallows
  for (let i = 0; i < 10; i++) {
    const x = 56 + (i % 5) * 4, z = 166 + Math.floor(i / 5) * 4;
    ctx.forceClaim(x, z, 1.5);
    const y = ctx.h(x, z) - 0.5;
    const obj = b.object('Rock pool', 'rocks', D, new THREE.Vector3(x, y, z));
    const s = b.surface(obj, 'rocks', { density: 6, complexity: 1.3 });
    b.add(s, rock(500 + i, 1.2 + (i % 3) * 0.4), M(x, y, z, i), '#8a8178', { collide: true });
  }
  for (let i = 0; i < 40; i++) {
    const a = ctx.rand() * Math.PI * 2, r = 8 + ctx.rand() * 28;
    const x = 100 + Math.cos(a) * r, z = 170 + Math.sin(a) * r * 0.6;
    const h = ctx.h(x, z);
    if (h > -0.6 || h < -4) continue;
    ctx.place('coral', x, z, a, 0.8 + ctx.rand() * 0.8, D, { y: h });
  }
  // ---- Beach dressing
  for (let i = 0; i < 26; i++) {
    const x = 10 + i * 5 + (ctx.rand() - 0.5) * 2, z = 164 + (ctx.rand() - 0.5) * 8;
    const h = ctx.h(x, z);
    if (h < 0.4 || h > 2.4) continue;
    if (!ctx.claim(x, z, 1.4, 0.5)) continue;
    if (i % 3 === 0) ctx.place('umbrella', x, z, ctx.rand() * 6, 1, D, { tint: new THREE.Color().setHSL(ctx.rand(), 0.4, 0.8) });
    else if (i % 3 === 1) ctx.place('surfboard', x, z, ctx.rand() * 6, 1, D, { tint: new THREE.Color().setHSL(ctx.rand(), 0.3, 0.85) });
    else ctx.place('umbrella', x, z, ctx.rand() * 6, 0.9, D);
  }
  let palms = 0;
  for (let i = 0; i < 400 && palms < 46; i++) {
    const a = ctx.rand() * Math.PI * 2, r = 10 + ctx.rand() * 60;
    const x = C.x + Math.cos(a) * r - 20, z = C.z + Math.sin(a) * r * 0.5 + 10;
    const h = ctx.h(x, z);
    if (h < 0.7 || h > 6) continue;
    if (!ctx.claim(x, z, 1.4, 1)) continue;
    const s = 0.9 + ctx.rand() * 0.4;
    ctx.place('palmTrunk', x, z, ctx.rand() * 6, s, D);
    ctx.place('palmFronds', x, z, ctx.rand() * 6, s, D);
    palms++;
  }
  // promenade lamps & benches
  const prom = ctx.t.roads.find((r) => r.def.id === 'promenade');
  if (prom) for (let i = 2; i < prom.points.length; i += 6) {
    const p = prom.points[i];
    ctx.place(i % 12 === 2 ? 'lamp' : 'bench', p.x, p.z - 3.6, 0, 1, D, { name: i % 12 === 2 ? 'Streetlight' : undefined });
  }
  void COLORS;
}
