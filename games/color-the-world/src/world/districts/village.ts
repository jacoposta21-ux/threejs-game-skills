import * as THREE from 'three';
import { buildHouse, type WorldCtx } from '../kit';
import { PALETTES, COLORS } from '../../config/palettes';
import { box, cone, cyl, disk, hipRoof, M, mul, ring } from '../shapes';

const P = PALETTES.village;

export function buildVillage(ctx: WorldCtx): { fountainWater: THREE.Mesh } {
  const b = ctx.b;
  const cx = 0, cz = 20;
  const gy = ctx.h(cx, cz);

  // ---- Fountain (hero object right in front of the spawn)
  ctx.forceClaim(cx, cz, 5);
  const fObj = b.object('Fountain', 'fountain', 'village', new THREE.Vector3(cx, gy + 1, cz));
  const basin = b.surface(fObj, 'basin', { density: 10, complexity: 1.3 });
  const statue = b.surface(fObj, 'statue', { density: 12, complexity: 1.6 });
  b.add(basin, cyl(3.4, 3.6, 0.8, 16), M(cx, gy - 0.1, cz), '#4f9fd1', { collide: true });
  b.add(basin, ring(2.9, 3.45, 16, 0.71), M(cx, gy, cz), '#f4e6d0');
  b.add(basin, cyl(3.2, 3.2, 0.12, 16), M(cx, gy + 0.68, cz), '#62c6dc');
  b.add(statue, cyl(0.45, 0.6, 1.6, 8), M(cx, gy + 0.7, cz), '#f2b8a2', { collide: true });
  b.add(statue, cyl(1.3, 0.4, 0.4, 10), M(cx, gy + 2.2, cz), '#e65f5c');
  b.add(statue, cyl(0.2, 0.3, 0.9, 8), M(cx, gy + 2.6, cz), '#e8d8c0');
  b.add(statue, cyl(0.7, 0.25, 0.25, 10), M(cx, gy + 3.4, cz), '#a9cfe8');
  b.add(statue, cone(0.25, 0.5, 8), M(cx, gy + 3.65, cz), '#ffd166');
  const fountainWater = new THREE.Mesh(
    new THREE.CylinderGeometry(3.0, 3.0, 0.05, 20),
    new THREE.MeshStandardMaterial({ color: '#7fd0e0', roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.85 }),
  );
  fountainWater.position.set(cx, gy + 0.55, cz);
  fountainWater.visible = false;

  // ---- Houses ring around the plaza
  const ring1 = [-176, -136, -118, -100, -62, -14, 24, 44, 78, 96, 150, 168];
  let idx = 0;
  const specials: Record<number, { name: string; kind: string; sign?: string; awning?: string; floors?: number; w?: number; d?: number; store?: boolean }> = {
    0: { name: 'Bakery', kind: 'shop', sign: '#f2b134', awning: '#e65f5c', store: true },
    3: { name: 'Town Hall', kind: 'hall', floors: 3, w: 12, d: 8 },
    6: { name: 'Café Lumière', kind: 'shop', sign: '#3f6e8f', awning: '#3f7a52', store: true },
    9: { name: 'Grocery', kind: 'shop', sign: '#7fc97a', awning: '#f2b134', store: true },
  };
  const cafes: THREE.Vector3[] = [];
  for (const deg of ring1) {
    const a = (deg * Math.PI) / 180;
    const sp = specials[idx];
    const w = sp?.w ?? 6.5 + ctx.rand() * 2;
    const d = sp?.d ?? 6 + ctx.rand() * 1.5;
    const r = 23 + (sp?.kind === 'hall' ? 3 : ctx.rand() * 2.5);
    const x = cx + Math.cos(a) * r;
    const z = cz + Math.sin(a) * r;
    const ry = Math.atan2(cx - x, cz - z); // face the fountain (+z local towards centre)
    if (!ctx.claim(x, z, Math.max(w, d) * 0.62, 0.6)) {
      idx++;
      continue;
    }
    const info = buildHouse(ctx, 'village', x, z, ry, {
      w, d,
      floors: sp?.floors ?? (ctx.rand() < 0.4 ? 3 : 2),
      roof: sp?.kind === 'hall' ? 'hip' : ctx.rand() < 0.75 ? 'gable' : 'hip',
      wall: sp?.kind === 'hall' ? '#f7e9c6' : P.walls[idx % P.walls.length],
      roofColor: P.roofs[idx % P.roofs.length],
      trim: ctx.pick(P.trims),
      door: P.doors[idx % P.doors.length],
      shutter: sp?.store ? null : P.doors[(idx + 2) % P.doors.length],
      name: sp?.name ?? `House ${idx + 1}`,
      kind: sp?.kind ?? 'house',
      sign: sp?.sign,
      awning: sp?.awning,
      frontStoreWindows: sp?.store,
      balconies: !sp && idx % 3 === 1,
    });
    if (sp?.name === 'Café Lumière') cafes.push(info.door);
    if (sp?.kind === 'hall') {
      // portico columns + flag
      const L = M(x, info.door.y, z, ry);
      const hall = b.object('Town Hall portico', 'hall', 'village', info.door.clone());
      const cols = b.surface(hall, 'columns', { density: 10, complexity: 1.4 });
      for (const ox of [-3, -1.2, 1.2, 3]) b.add(cols, cyl(0.3, 0.35, 4.6, 8), mul(L, M(ox, 0, d / 2 + 1.8)), '#fff7e8', { collide: true });
      b.add(cols, box(8, 0.5, 3), mul(L, M(0, 4.6, d / 2 + 1.2)), '#f6efe3');
      b.add(cols, cyl(0.06, 0.06, 5, 5), mul(L, M(4.5, 9, 0)), '#ddd');
      b.add(cols, box(1.6, 1.0, 0.05), mul(L, M(5.3, 12.5, 0)), '#e65f5c');
    }
    ctx.addPoi('village', info.door);
    idx++;
  }

  // ---- Outer houses along lanes
  const outer = [
    [-34, 2], [-38, 24], [-12, 52], [8, 58], [28, 58], [36, 38], [42, 6], [-8, -8], [26, -10], [-26, -6], [44, 52], [-44, 40],
  ];
  for (const [x, z] of outer) {
    const ry = Math.atan2(cx - x, cz - z) + (ctx.rand() - 0.5) * 0.3;
    const w = 6 + ctx.rand() * 2.5, d = 5.5 + ctx.rand() * 2;
    if (!ctx.claim(x, z, Math.max(w, d) * 0.62, 0.8)) continue;
    const info = buildHouse(ctx, 'village', x, z, ry, {
      w, d, floors: ctx.rand() < 0.5 ? 1 : 2,
      roof: 'gable', wall: ctx.pick(P.walls), roofColor: ctx.pick(P.roofs), trim: ctx.pick(P.trims), door: ctx.pick(P.doors), shutter: ctx.pick(P.doors),
      name: `Cottage ${idx++}`,
    });
    ctx.addPoi('village', info.door);
    // small garden
    for (let i = 0; i < 3; i++) {
      const gx = x + (ctx.rand() - 0.5) * 10, gz = z + (ctx.rand() - 0.5) * 10;
      if (ctx.claim(gx, gz, 0.8, 0.5)) ctx.place(i % 2 ? 'flowerBush' : 'bush', gx, gz, ctx.rand() * 6, 0.8 + ctx.rand() * 0.4, 'village');
    }
  }

  // ---- Clock tower (landmark)
  {
    const x = 22, z = 6;
    ctx.forceClaim(x, z, 3.5);
    const y = ctx.h(x, z) - 0.4;
    const obj = b.object('Clock Tower', 'landmark', 'village', new THREE.Vector3(x, y + 8, z));
    const body = b.surface(obj, 'tower', { density: 6, complexity: 1.2 });
    const face = b.surface(obj, 'clock faces', { density: 12, complexity: 1.8 });
    const top = b.surface(obj, 'spire', { density: 7, complexity: 1.3 });
    b.add(body, box(4.2, 14, 4.2), M(x, y, z), '#e8c9a0', { collide: true });
    b.add(body, box(4.6, 0.4, 4.6), M(x, y + 5, z), '#f6efe3');
    b.add(body, box(4.6, 0.4, 4.6), M(x, y + 9.4, z), '#f6efe3');
    b.add(body, box(5.4, 0.5, 5.4), M(x, y + 9.0, z), '#c4553f', { collide: true }); // balcony
    for (const rot of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const L = mul(M(x, y, z, rot), M(0, 11.2, 2.12));
      b.add(face, cyl(1.2, 1.2, 0.12, 14), mul(L, M(0, 0, 0, 0, 1, 1, 1, Math.PI / 2)), '#fffaf0', { glow: 0.8 });
      b.add(face, box(0.12, 0.9, 0.06), mul(L, M(0, -0.1, 0.14)), '#2d2d2d');
      b.add(face, box(0.7, 0.12, 0.06), mul(L, M(0.3, 0, 0.14)), '#2d2d2d');
    }
    b.add(top, hipRoof(4.2, 4.2, 5, 0.4, 0), M(x, y + 14, z), '#5f6f8f');
    b.add(top, cyl(0.05, 0.05, 1.6, 4), M(x, y + 19, z), '#ffd166');
  }

  // ---- Paint refill + workshop (built by stations module) — plaza furniture
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.3;
    const x = cx + Math.cos(a) * 9.5, z = cz + Math.sin(a) * 9.5;
    if (i % 2 === 0) ctx.place('bench', x, z, -a - Math.PI / 2, 1, 'village');
    else ctx.place('flowerPot', x, z, a, 1.1, 'village');
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.place('lamp', cx + Math.cos(a) * 15, cz + Math.sin(a) * 15, 0, 1, 'village', { name: 'Streetlight' });
  }
  ctx.place('bench', cx + 3.6, cz + 3.1, Math.PI * 0.8, 1, 'village');
  ctx.place('flowerPot', cx - 2.3, cz + 3.8, 0, 1.2, 'village');
  ctx.place('flowerPot', cx - 2.4, cz + 5.2, 0, 1.2, 'village');
  ctx.place('flowerPot', cx + 4.6, cz + 3.4, 0, 1.1, 'village');
  ctx.place('mailbox', cx + 6.5, cz + 8, Math.PI, 1, 'village');
  ctx.place('mailbox', cx - 12, cz - 7, 0.4, 1, 'village');
  ctx.place('bicycle', cx + 7.5, cz + 5.5, 1.2, 1, 'village');
  ctx.place('bicycle', cx - 6, cz + 9.5, -0.6, 1, 'village');
  ctx.place('bicycle', cx + 12, cz - 9, 2.3, 1, 'village');
  for (const p of cafes) {
    for (let i = 0; i < 3; i++) {
      const dir = new THREE.Vector3(cx - p.x, 0, cz - p.z).normalize();
      const side = new THREE.Vector3(-dir.z, 0, dir.x);
      const q = p.clone().addScaledVector(dir, 2.5).addScaledVector(side, (i - 1) * 3.2);
      ctx.place('cafeSet', q.x, q.z, i, 1, 'village', { name: 'Café table' });
    }
  }
  // lane lamps and gardens around village
  for (const road of ctx.t.roads) {
    for (let i = 4; i < road.points.length; i += 9) {
      const p = road.points[i];
      if (Math.hypot(p.x - cx, p.z - cz) > 60) continue;
      const q = road.points[Math.min(road.points.length - 1, i + 1)];
      const dx = q.x - p.x, dz = q.z - p.z;
      const l = Math.hypot(dx, dz) || 1;
      const ox = (-dz / l) * (road.width / 2 + 1.2), oz = (dx / l) * (road.width / 2 + 1.2);
      ctx.place('lamp', p.x + ox, p.z + oz, 0, 1, 'village', { name: 'Streetlight' });
    }
  }
  let trees = 0;
  for (let i = 0; i < 160 && trees < 34; i++) {
    const a = ctx.rand() * Math.PI * 2;
    const r = 30 + ctx.rand() * 30;
    const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    if (!ctx.claim(x, z, 1.6, 1.2)) continue;
    const s = 0.8 + ctx.rand() * 0.45;
    const ry = ctx.rand() * 6;
    ctx.place('trunk', x, z, ry, s, 'village');
    ctx.place('canopy', x, z, ry, s, 'village', { tint: new THREE.Color().setHSL(0.27 + ctx.rand() * 0.08, 0.5, 0.55) });
    trees++;
  }
  // flower beds near the plaza
  const fbObj = b.object('Flower beds', 'garden', 'village', new THREE.Vector3(cx, gy, cz));
  const fb = b.surface(fbObj, 'beds', { density: 8, complexity: 1.3 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.55;
    const x = cx + Math.cos(a) * 6.2, z = cz + Math.sin(a) * 6.2;
    b.add(fb, box(1.8, 0.35, 0.9), M(x, ctx.h(x, z) - 0.05, z, -a), '#b5835a');
    b.add(fb, disk(0.8, 8, 0.36), M(x, ctx.h(x, z) - 0.05, z, -a, 1.1, 1, 0.55), [COLORS.flowerRed, COLORS.flowerYellow, COLORS.flowerPink][i % 3]);
  }
  return { fountainWater };
}
