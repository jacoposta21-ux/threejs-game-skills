import * as THREE from 'three';
import { buildHouse, type WorldCtx } from '../kit';
import { RIVER_UPPER } from '../layout';
import { box, cone, cyl, M, rock, sphere } from '../shapes';
import { waterfalls } from './forest';
import { COLORS } from '../../config/palettes';

export function buildMountain(ctx: WorldCtx): void {
  const b = ctx.b;
  const D = 'mountain' as const;

  // ---- Observatory (final landmark)
  {
    const x = 12, z = -161;
    ctx.forceClaim(x, z, 8);
    const fp = ctx.footprint(x, z, 10, 10, 0);
    const y = fp.max;
    const obj = b.object('Observatory', 'landmark', D, new THREE.Vector3(x, y + 5, z));
    const walls = b.surface(obj, 'walls', { density: 6, complexity: 1.2 });
    const dome = b.surface(obj, 'dome', { density: 6, complexity: 1.4 });
    b.add(walls, cyl(5.5, 5.8, y - fp.min + 1, 14), M(x, fp.min - 1, z), '#c9c0b0', { collide: true });
    b.add(walls, cyl(5, 5, 5, 14), M(x, y, z), '#eef2f6', { collide: true });
    b.add(walls, box(1.6, 2.4, 0.3), M(x, y, z + 4.95), '#5b6b8a');
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      if (Math.abs(a - Math.PI / 2) < 0.3) continue;
      b.add(walls, box(0.9, 1.0, 0.15), M(x + Math.cos(a) * 5.02, y + 2.4, z + Math.sin(a) * 5.02, Math.PI / 2 - a), COLORS.glass, { glow: 1 });
    }
    const hemi = new THREE.SphereGeometry(5.1, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    b.add(dome, hemi, M(x, y + 5, z), '#8fb4ff', { collide: true });
    b.add(dome, box(1.4, 0.4, 5.4), M(x, y + 8.6, z + 1.5, 0, 1, 1, 1, -0.55), '#5b6b8a');
    // telescope
    const tObj = b.object('Great Telescope', 'telescope', D, new THREE.Vector3(x + 9, y + 2, z + 4));
    const ts = b.surface(tObj, 'telescope', { density: 10, complexity: 1.8 });
    const tx = x + 9, tz = z + 4, ty = ctx.h(tx, tz);
    b.add(ts, cyl(0.8, 1.0, 1.4, 8), M(tx, ty - 0.2, tz), '#5b6b8a', { collide: true });
    b.add(ts, cyl(0.45, 0.55, 4.5, 10), M(tx, ty + 1.4, tz, 0.6, 1, 1, 1, -0.9), '#eef2f6');
    b.add(ts, cyl(0.6, 0.6, 0.5, 10), M(tx + 1.9, ty + 4.0, tz - 1.2, 0.6, 1, 1, 1, -0.9), '#c38fff');
    ctx.addPoi(D, new THREE.Vector3(x, y, z + 6));
  }
  // ---- Communication antenna
  {
    const x = -18, z = -160;
    ctx.forceClaim(x, z, 4);
    const y = ctx.h(x, z) - 0.3;
    const obj = b.object('Antenna', 'antenna', D, new THREE.Vector3(x, y + 10, z));
    const s = b.surface(obj, 'lattice', { density: 8, complexity: 1.5 });
    for (let i = 0; i < 6; i++) {
      const w = 2.4 - i * 0.35;
      for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.add(s, box(0.18, 3.2, 0.18), M(x + lx * w / 2, y + i * 3, z + lz * w / 2), i % 2 ? '#e0453c' : '#ffffff', { collide: i === 0 });
      b.add(s, box(w, 0.12, 0.12), M(x, y + i * 3 + 3, z - w / 2), '#ffffff');
      b.add(s, box(w, 0.12, 0.12), M(x, y + i * 3 + 3, z + w / 2), '#ffffff');
    }
    b.add(s, sphere(0.35, 6, 4), M(x, y + 18.6, z), '#ff4b4b', { glow: 1 });
    ctx.place('antennaDish', x + 2.5, z + 1.5, 0.5, 1.2, D);
  }
  // ---- Mountain shelter
  {
    const x = -22, z = -132;
    if (ctx.claim(x, z, 4.5, 0.5)) {
      const info = buildHouse(ctx, D, x, z, 0.4, { w: 6, d: 5, floors: 1, roof: 'gable', roofH: 3, wall: '#d8cbb5', roofColor: '#8a4f3f', trim: '#ffffff', door: '#5b6b8a', shutter: '#8fb4ff', name: 'Mountain Shelter', kind: 'cabin' });
      ctx.addPoi(D, info.door);
      ctx.place('bench', info.door.x + 2, info.door.z, 0.4, 1, D);
    }
  }
  // ---- Panoramic viewing platform on the cliff edge
  {
    const x = 30, z = -142;
    ctx.forceClaim(x, z, 5);
    const y = ctx.h(x, z) + 0.3;
    const obj = b.object('Panoramic Viewpoint', 'landmark', D, new THREE.Vector3(x, y, z));
    const s = b.surface(obj, 'deck & rail', { density: 7, complexity: 1.3 });
    b.add(s, box(7, 0.35, 6), M(x + 1, y - 0.3, z, 0.2), '#c09060', { collide: true });
    b.add(s, box(0.4, 4, 0.4), M(x + 4, y - 4, z - 2.6, 0.2), '#8a5f3c');
    b.add(s, box(0.4, 4, 0.4), M(x + 4, y - 4, z + 2.6, 0.2), '#8a5f3c');
    b.add(s, box(0.12, 1.1, 6), M(x + 4.4, y, z, 0.2), '#8fb4ff', { collide: true });
    b.add(s, box(7, 1.1, 0.12), M(x + 1, y, z + 3, 0.2), '#8fb4ff', { collide: true });
    b.add(s, box(7, 1.1, 0.12), M(x + 1, y, z - 3, 0.2), '#8fb4ff', { collide: true });
    ctx.place('bench', x - 1, z, -Math.PI / 2 + 0.2, 1, D);
    ctx.addPoi(D, new THREE.Vector3(x, y, z));
  }
  // ---- Waterfall source
  {
    const s = RIVER_UPPER[0];
    const y = ctx.t.rivers[0].heights[0];
    ctx.forceClaim(s.x, s.z, 5);
    const obj = b.object('Spring source', 'cliff', D, new THREE.Vector3(s.x, y + 3, s.z));
    const rocks = b.surface(obj, 'rock', { density: 4, complexity: 1.3 });
    for (let i = 0; i < 6; i++) b.add(rocks, rock(300 + i, 2.5 + (i % 3)), M(s.x + 3 + (i % 3) * 1.5, y - 1 + Math.floor(i / 3) * 2.5, s.z - 3 + i, i), '#9a8f86', { collide: true });
    waterfalls.push({ pos: new THREE.Vector3(s.x + 2.2, y, s.z - 1), height: 5, width: 2.4, ry: -Math.PI / 2 + 0.6, district: D });
  }
  // ---- Alpine vegetation and boulders
  let n = 0;
  for (let i = 0; i < 2600 && n < 260; i++) {
    const a = ctx.rand() * Math.PI * 2, r = Math.sqrt(ctx.rand()) * 70;
    const x = Math.cos(a) * r * 1.1, z = -140 + Math.sin(a) * r * 0.85;
    const h = ctx.h(x, z);
    if (h < 14 || h > 54) continue;
    if (ctx.t.slope(x, z) > 1.0) continue;
    if (!ctx.claim(x, z, 1.4, 1.2)) continue;
    const s = 0.7 + ctx.rand() * 0.6;
    ctx.place('pineTrunk', x, z, a, s, D);
    ctx.place('pineCanopy', x, z, a, s, D, { tint: new THREE.Color().setHSL(0.38 + ctx.rand() * 0.05, 0.4, 0.42 + ctx.rand() * 0.1) });
    n++;
  }
  for (let i = 0; i < 70; i++) {
    const a = ctx.rand() * Math.PI * 2, r = Math.sqrt(ctx.rand()) * 60;
    const x = Math.cos(a) * r, z = -145 + Math.sin(a) * r;
    if (!ctx.claim(x, z, 1.6, 1.2)) continue;
    ctx.place(ctx.rand() < 0.45 ? 'rockBig' : 'rock', x, z, ctx.rand() * 6, 0.6 + ctx.rand(), D);
  }
  for (let i = 0; i < 40; i++) {
    const a = ctx.rand() * Math.PI * 2, r = 20 + ctx.rand() * 50;
    const x = Math.cos(a) * r, z = -140 + Math.sin(a) * r;
    if (!ctx.claim(x, z, 0.8, 1)) continue;
    ctx.place('flowerBush', x, z, a, 0.6, D);
  }
  // summit flag cairn
  const top = b.object('Summit cairn', 'landmark', D, new THREE.Vector3(-6, ctx.h(-6, -152), -152));
  const ts = b.surface(top, 'cairn', { density: 8, complexity: 1.4 });
  const ty = ctx.h(-6, -152);
  b.add(ts, rock(400, 1.2), M(-6, ty - 0.3, -152), '#9a8f86', { collide: true });
  b.add(ts, cyl(0.05, 0.05, 3, 4), M(-6, ty + 0.5, -152), '#dddddd');
  b.add(ts, cone(0.6, 1.2, 3), M(-5.4, ty + 2.9, -152, 0, 1, 1, 1, 0, Math.PI / 2), '#c38fff');
}
