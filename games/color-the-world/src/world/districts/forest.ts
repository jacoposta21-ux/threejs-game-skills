import * as THREE from 'three';
import { buildHouse, buildStairs, type WorldCtx } from '../kit';
import { LAKE, RIVER_UPPER } from '../layout';
import { box, cone, cyl, M, mul, rock } from '../shapes';
import { smoothPath } from '../../util/math';

export const waterfalls: { pos: THREE.Vector3; height: number; width: number; ry: number; district: 'forest' | 'mountain' }[] = [];

export function buildForest(ctx: WorldCtx): void {
  const b = ctx.b;
  const D = 'forest' as const;
  const C = { x: -105, z: -65 };

  // ---- Landmarks first (so trees avoid them)
  // Forest cabin
  {
    const x = -130, z = -66;
    if (ctx.claim(x, z, 6, 0.5)) {
      const info = buildHouse(ctx, D, x, z, 1.2, { w: 7, d: 6, floors: 1, floorH: 3.2, roof: 'gable', roofH: 3.2, wall: '#a8774c', roofColor: '#4d6b3f', trim: '#e8d6b0', door: '#5a3a24', shutter: '#6b8f4f', name: 'Forest Cabin', kind: 'cabin' });
      ctx.addPoi(D, info.door);
      ctx.place('log', x + 5, z + 3, 0.3, 1, D);
    }
  }
  // Campsite
  {
    const x = -112, z = -50;
    ctx.forceClaim(x, z, 5);
    ctx.place('campfire', x, z, 0, 1, D);
    ctx.place('tent', x - 3.5, z + 2, 0.4, 1, D);
    ctx.place('tent', x + 3.2, z + 2.6, -0.5, 0.9, D, { tint: '#7fbfe8' });
    ctx.place('log', x - 1.5, z - 2.2, Math.PI / 2, 0.7, D);
    ctx.place('log', x + 2.2, z - 1.4, 0.8, 0.7, D);
    ctx.addPoi(D, new THREE.Vector3(x, ctx.h(x, z), z));
  }
  // Hidden cave: rock tunnel with an entrance facing east
  {
    const x = -142, z = -40;
    ctx.forceClaim(x, z, 7);
    const y = ctx.h(x, z) - 0.3;
    const obj = b.object('Hidden Cave', 'cave', D, new THREE.Vector3(x, y + 2, z));
    const rocks = b.surface(obj, 'cave rock', { density: 4, complexity: 1.4 });
    const crystals = b.surface(obj, 'glow crystals', { density: 10, complexity: 2 });
    const L = M(x, y, z, Math.PI / 2);
    b.add(rocks, box(1.6, 4.2, 9), mul(L, M(-2.4, 0, 0)), '#8a8178', { collide: true });
    b.add(rocks, box(1.6, 4.2, 9), mul(L, M(2.4, 0, 0)), '#8a8178', { collide: true });
    b.add(rocks, box(6.4, 1.6, 9.5), mul(L, M(0, 3.8, 0)), '#7b746e', { collide: true });
    b.add(rocks, box(6.4, 4.2, 1.4), mul(L, M(0, 0, -4.6)), '#7b746e', { collide: true });
    for (let i = 0; i < 7; i++) b.add(rocks, rock(100 + i, 2.2 + (i % 3) * 0.6), mul(L, M((i % 2 ? 1 : -1) * 3, 2.5 + (i % 3), -4 + i * 1.3, i)), '#9a8f86', { collide: true });
    for (let i = 0; i < 6; i++) b.add(crystals, cone(0.3, 1.2, 5), mul(L, M((i % 2 ? 1.3 : -1.3), 0, -3.5 + i * 1.1, i, 1, 1, 1, (i % 2 ? -0.3 : 0.3))), ['#8b6bd6', '#5aa9e6', '#e0525a'][i % 3], { glow: 1 });
  }
  // Waterfall cliff on the lake's west shore
  {
    const x = LAKE.x - LAKE.radius - 4, z = LAKE.z - 6;
    ctx.forceClaim(x, z, 6);
    const y = ctx.t.lakeLevel;
    const obj = b.object('Waterfall cliff', 'cliff', D, new THREE.Vector3(x, y + 4, z));
    const rocks = b.surface(obj, 'cliff rock', { density: 4, complexity: 1.3 });
    for (let i = 0; i < 9; i++) {
      const a = (i / 8) * Math.PI - Math.PI / 2;
      b.add(rocks, rock(200 + i, 3 + (i % 3)), M(x - 2 + Math.cos(a) * 1.5, y - 1 + (i % 3) * 2.2, z + Math.sin(a) * 6, i), i % 2 ? '#8a8178' : '#9a8f86', { collide: true });
    }
    b.add(rocks, box(5, 8, 10), M(x - 3.5, y - 1, z), '#857c73', { collide: true });
    waterfalls.push({ pos: new THREE.Vector3(x + 0.4, y, z), height: 7, width: 3.2, ry: Math.PI / 2, district: D });
  }
  // Observation platform with stairs
  {
    const x = -62, z = -110;
    if (ctx.claim(x, z, 5, 0.5)) {
      const y = ctx.h(x, z);
      const obj = b.object('Observation Platform', 'landmark', D, new THREE.Vector3(x, y + 5, z));
      const wood = b.surface(obj, 'timber', { density: 7, complexity: 1.3 });
      const deck = b.surface(obj, 'deck', { density: 6, complexity: 1.2 });
      for (const [lx, lz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) b.add(wood, box(0.35, 8.5, 0.35), M(x + lx, y - 0.5, z + lz), '#8a5f3c', { collide: true });
      b.add(deck, box(5, 0.3, 5), M(x, y + 7.7, z), '#c09060', { collide: true });
      for (const [rx, rz, ry] of [[0, 2.4, 0], [0, -2.4, 0], [2.4, 0, Math.PI / 2]] as const) b.add(wood, box(5, 1.0, 0.12), M(x + rx, y + 8, z + rz, ry), '#a8774c', { collide: true });
      b.add(deck, cone(3.6, 1.6, 4), M(x, y + 11, z, Math.PI / 4), '#4d6b3f');
      for (const [lx, lz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) b.add(wood, box(0.2, 3, 0.2), M(x + lx, y + 8, z + lz), '#8a5f3c');
      // switchback stairs on the west side
      buildStairs(ctx, wood, M(x - 3.2, y - 0.2, z + 3.5, Math.PI), 13, 0.3, 0.55, 1.4, '#a8774c');
      b.add(deck, box(1.6, 0.3, 1.8), M(x - 3.2, y + 3.7, z - 4.2), '#c09060', { collide: true });
      buildStairs(ctx, wood, M(x - 1.4, y + 3.75, z - 4.2, Math.PI / 2), 13, 0.3, 0.3, 1.4, '#a8774c');
      ctx.addPoi(D, new THREE.Vector3(x, y + 8, z));
    }
  }
  // Wooden footbridge across the upper river
  {
    const path = smoothPath(RIVER_UPPER, 2);
    const i = Math.floor(path.length * 0.7);
    const p = path[i], q = path[i + 1];
    const along = Math.atan2(q.x - p.x, q.z - p.z);
    const ry = along + Math.PI / 2;
    const level = ctx.t.rivers[0].heights[i];
    const y = Math.max(level + 1.2, ctx.h(p.x + Math.sin(ry) * 6, p.z + Math.cos(ry) * 6));
    ctx.forceClaim(p.x, p.z, 5);
    const obj = b.object('Wooden footbridge', 'bridge', D, new THREE.Vector3(p.x, y, p.z));
    const s = b.surface(obj, 'planks', { density: 8, complexity: 1.3 });
    b.add(s, box(2.2, 0.25, 13), M(p.x, y - 0.25, p.z, ry), '#a8774c', { collide: true });
    for (const side of [-1, 1]) {
      const ox = Math.cos(ry) * side * 1.05, oz = -Math.sin(ry) * side * 1.05;
      b.add(s, box(0.12, 1.0, 13), M(p.x + ox, y, p.z + oz, ry), '#8a5f3c', { collide: true });
    }
  }

  // ---- Dense forest (instanced, independently restorable trunks & foliage)
  let placed = 0;
  for (let i = 0; i < 4200 && placed < 620; i++) {
    const a = ctx.rand() * Math.PI * 2;
    const r = Math.sqrt(ctx.rand()) * 78;
    const x = C.x + Math.cos(a) * r * 1.05, z = C.z + Math.sin(a) * r * 0.95;
    const h = ctx.h(x, z);
    if (h < 2 || h > 40) continue;
    if (ctx.t.slope(x, z) > 0.9) continue;
    if (!ctx.claim(x, z, 1.3, 1.2)) continue;
    const pine = ctx.rand() < 0.55 + (h > 16 ? 0.3 : 0);
    const s = 0.8 + ctx.rand() * 0.7;
    const ry = ctx.rand() * 6.28;
    if (pine) {
      ctx.place('pineTrunk', x, z, ry, s, D);
      ctx.place('pineCanopy', x, z, ry, s, D, { tint: new THREE.Color().setHSL(0.36 + ctx.rand() * 0.06, 0.45, 0.45 + ctx.rand() * 0.1) });
    } else {
      ctx.place('trunk', x, z, ry, s, D);
      ctx.place('canopy', x, z, ry, s, D, { tint: new THREE.Color().setHSL(0.24 + ctx.rand() * 0.12, 0.55, 0.48 + ctx.rand() * 0.12) });
    }
    placed++;
    if (ctx.rand() < 0.35) {
      const bx = x + (ctx.rand() - 0.5) * 4, bz = z + (ctx.rand() - 0.5) * 4;
      ctx.place(ctx.rand() < 0.3 ? 'flowerBush' : 'bush', bx, bz, ctx.rand() * 6, 0.7 + ctx.rand() * 0.6, D);
    }
    if (ctx.rand() < 0.18) ctx.place('mushroom', x + 1.1, z + 0.6, ctx.rand() * 6, 0.8 + ctx.rand() * 0.8, D);
  }
  for (let i = 0; i < 40; i++) {
    const a = ctx.rand() * Math.PI * 2, r = Math.sqrt(ctx.rand()) * 70;
    const x = C.x + Math.cos(a) * r, z = C.z + Math.sin(a) * r;
    if (!ctx.claim(x, z, 1.4, 1)) continue;
    ctx.place(ctx.rand() < 0.3 ? 'rockBig' : 'rock', x, z, ctx.rand() * 6, 0.6 + ctx.rand() * 0.8, D);
  }
  for (let i = 0; i < 18; i++) {
    const a = ctx.rand() * Math.PI * 2, r = Math.sqrt(ctx.rand()) * 60;
    const x = C.x + Math.cos(a) * r, z = C.z + Math.sin(a) * r;
    if (!ctx.claim(x, z, 2, 1)) continue;
    ctx.place('log', x, z, ctx.rand() * 6, 0.9, D);
  }
  // sign posts along trails
  const signObj = b.object('Trail signs', 'sign', D, new THREE.Vector3(C.x, 12, C.z));
  const signs = b.surface(signObj, 'signs', { density: 10, complexity: 1.5 });
  for (const [x, z] of [[-96, -58], [-126, -86], [-76, -98]]) {
    const y = ctx.h(x + 3, z + 3);
    b.add(signs, box(0.15, 2.2, 0.15), M(x + 3, y - 0.2, z + 3), '#6e4a2c');
    b.add(signs, box(1.4, 0.4, 0.08), M(x + 3, y + 1.6, z + 3, 0.6), '#e8d6b0');
    b.add(signs, cyl(0.06, 0.06, 0.1, 6), M(x + 3, y + 2.0, z + 3), '#e0525a');
  }
}
