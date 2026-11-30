import * as THREE from 'three';
import { buildFence, buildHouse, type WorldCtx } from '../kit';
import { PALETTES, COLORS } from '../../config/palettes';
import { composeGeometry } from '../../paint/Restorables';
import { box, cone, cyl, gableRoof, M, mul } from '../shapes';

const P = PALETTES.farm;

/** Terrain-following rectangle as triangle soup with optional stripe colours (per-vertex). */
export function groundPatch(
  ctx: WorldCtx, x: number, z: number, w: number, d: number, ry: number, lift: number, colors: string[], stripe = 2,
): { pos: Float32Array; col: Float32Array } {
  const pos: number[] = [];
  const col: number[] = [];
  const c = Math.cos(ry), s = Math.sin(ry);
  const nx = Math.max(1, Math.round(w / 3)), nz = Math.max(1, Math.round(d / stripe));
  const tmp = new THREE.Color();
  const P2 = (u: number, v: number) => {
    const lx = (u - 0.5) * w, lz = (v - 0.5) * d;
    const wx = x + lx * c + lz * s, wz = z - lx * s + lz * c;
    return [wx, ctx.h(wx, wz) + lift, wz];
  };
  for (let j = 0; j < nz; j++) {
    tmp.set(colors[j % colors.length]);
    for (let i = 0; i < nx; i++) {
      const a = P2(i / nx, j / nz), b = P2((i + 1) / nx, j / nz), cc = P2(i / nx, (j + 1) / nz), dd = P2((i + 1) / nx, (j + 1) / nz);
      pos.push(...a, ...cc, ...b, ...b, ...cc, ...dd);
      for (let k = 0; k < 6; k++) col.push(tmp.r, tmp.g, tmp.b);
    }
  }
  return { pos: new Float32Array(pos), col: new Float32Array(col) };
}

export function buildFarm(ctx: WorldCtx): void {
  const b = ctx.b;
  const D = 'farm' as const;

  // ---- Windmill (landmark) with rotating sails
  {
    const x = 120, z = -96;
    ctx.forceClaim(x, z, 5);
    const y = ctx.h(x, z) - 0.3;
    const obj = b.object('Windmill', 'landmark', D, new THREE.Vector3(x, y + 6, z));
    const body = b.surface(obj, 'tower', { density: 6, complexity: 1.2 });
    const cap = b.surface(obj, 'cap', { density: 7, complexity: 1.3 });
    b.add(body, cyl(2.4, 3.6, 11, 8), M(x, y, z), '#f3e3c3', { collide: true });
    b.add(body, box(1.2, 2.2, 0.2), M(x, y, z + 3.45), '#7a3c2a');
    for (let i = 0; i < 3; i++) b.add(body, box(0.8, 1.0, 0.15), M(x, y + 3.5 + i * 2.6, z + 3.2 - i * 0.35), COLORS.glass, { glow: 1 });
    b.add(body, cyl(3.9, 3.9, 0.3, 8), M(x, y + 5.6, z), '#8d3b2f', { collide: true });
    b.add(cap, cone(3.0, 3.4, 8), M(x, y + 11, z), '#8d3b2f');
    const blades = composeGeometry([
      { geometry: cyl(0.5, 0.5, 1.0, 8), matrix: M(0, 0, 0, 0, 1, 1, 1, Math.PI / 2), color: '#5a3a24' },
      ...[0, 1, 2, 3].flatMap((i) => [
        { geometry: box(0.25, 6.2, 0.15), matrix: mul(M(0, 0, 0.55, 0, 1, 1, 1, 0, (i * Math.PI) / 2), M(0, 0.3, 0)), color: '#6e4a2c' },
        { geometry: box(1.4, 5.2, 0.06), matrix: mul(M(0, 0, 0.6, 0, 1, 1, 1, 0, (i * Math.PI) / 2), M(0.75, 1.1, 0)), color: i % 2 ? '#ffffff' : '#e8c547' },
      ]),
    ]);
    const { item, object } = ctx.reg.addDynamic('Windmill sails', blades, D, { area: 30, complexity: 1.5 });
    object.position.set(x, y + 10.2, z + 3.2);
    object.updateMatrixWorld(true);
    ctx.dynamicRoot.add(object);
    let ang = 0;
    ctx.animated.push({
      district: D,
      update: (dt, _t, act) => {
        ang += dt * (act > 0.25 ? 0.6 + act * 0.8 : 0.03);
        object.rotation.z = ang;
        object.updateMatrixWorld(true);
      },
    });
    void item;
  }

  // ---- Farmhouses & barns
  const houses: [number, number, number][] = [[82, -100, 0.4], [128, -60, -2.2], [100, -122, 0.1]];
  houses.forEach(([x, z, ry], i) => {
    if (!ctx.claim(x, z, 6, 1)) return;
    const info = buildHouse(ctx, D, x, z, ry, { w: 9, d: 7, floors: 2, roof: 'gable', wall: P.walls[i % P.walls.length], roofColor: P.roofs[i % P.roofs.length], trim: '#ffffff', door: P.doors[i % 2], shutter: '#5b7a3c', name: `Farmhouse ${i + 1}`, kind: 'house' });
    ctx.addPoi(D, info.door);
    // vegetable garden in front
    const g = new THREE.Vector3(0, 0, 7).applyMatrix4(M(x, 0, z, ry));
    const gObj = b.object(`Vegetable garden ${i + 1}`, 'garden', D, g.clone());
    const gs = b.surface(gObj, 'soil beds', { density: 4, planarY: true, complexity: 1.1 });
    const patch = groundPatch(ctx, g.x, g.z, 8, 6, ry, 0.08, ['#6b4a2c', '#5a3e24'], 1.2);
    b.addTriangles(gs, patch.pos, '#6b4a2c', { vcol: patch.col });
    for (let r = 0; r < 4; r++) for (let k = 0; k < 5; k++) {
      const p = new THREE.Vector3((k - 2) * 1.5, 0, (r - 1.5) * 1.4).applyMatrix4(M(g.x, 0, g.z, ry));
      ctx.place('veg', p.x, p.z, k, 1, D, { y: ctx.h(p.x, p.z) + 0.05 });
    }
  });
  const barns: [number, number, number, string][] = [[106, -66, -0.3, '#c8553f'], [90, -98, 1.2, '#a8483b']];
  barns.forEach(([x, z, ry, color], i) => {
    if (!ctx.claim(x, z, 8, 1)) return;
    const fp = ctx.footprint(x, z, 12, 16, ry);
    const y = fp.max + 0.1;
    const L = M(x, y, z, ry);
    const obj = b.object(`Barn ${i + 1}`, 'barn', D, new THREE.Vector3(x, y + 4, z));
    const walls = b.surface(obj, 'walls', { density: 5 });
    const roof = b.surface(obj, 'roof', { density: 5 });
    const trim = b.surface(obj, 'doors & trim', { density: 8, complexity: 1.4 });
    b.add(walls, box(12.6, y - fp.min + 0.5, 16.6), mul(L, M(0, -(y - fp.min + 0.5), 0)), '#b9a48c', { collide: true });
    b.add(walls, box(12, 6, 16), L, color, { collide: true });
    b.add(roof, gableRoof(16, 12, 5, 0.6), mul(L, M(0, 6, 0, Math.PI / 2)), '#5a3a30', { collide: true });
    // big doors with X braces
    b.add(trim, box(5, 4.6, 0.2), mul(L, M(0, 0, 8.05)), '#f3e3c3');
    b.add(trim, box(0.3, 6.6, 0.25), mul(L, M(0, -0.2, 8.15, 0, 1, 1, 1, 0, 0.82)), '#ffffff');
    b.add(trim, box(0.3, 6.6, 0.25), mul(L, M(0, -0.2, 8.15, 0, 1, 1, 1, 0, -0.82)), '#ffffff');
    b.add(trim, box(2.2, 1.6, 0.2), mul(L, M(0, 7.0, 8.0)), '#f3e3c3');
    b.add(trim, box(12.3, 0.3, 16.3), mul(L, M(0, 5.8, 0)), '#ffffff');
    // hayloft platform (inside upper door)
    b.add(walls, box(4, 0.3, 3), mul(L, M(0, 5.4, 6.2)), '#9c6b3f', { collide: true });
    const door = new THREE.Vector3(0, 0, 10).applyMatrix4(L);
    ctx.addPoi(D, door);
    for (let k = 0; k < 6; k++) {
      const p = new THREE.Vector3(-7 - (k % 2) * 1.6, 0, -4 + Math.floor(k / 2) * 2.2).applyMatrix4(M(x, 0, z, ry));
      ctx.place('hayBale', p.x, p.z, ry + Math.PI / 2, 1, D);
    }
  });

  // ---- Wheat fields (paintable sections) with fences
  const fieldColors = [['#e8c547', '#d9b43c'], ['#9cc95a', '#86b84a'], ['#f0d060', '#e0b94a'], ['#c8a85a', '#b8984a']];
  const fields: [number, number, number, number, number][] = [
    [140, -110, 22, 16, 0.08], [140, -88, 22, 16, 0.08], [112, -134, 20, 14, -0.1], [82, -126, 18, 14, 0.25], [70, -82, 16, 22, 0.5], [134, -132, 16, 12, 0.08],
  ];
  const fenceObj = b.object('Field fences', 'fence', D, new THREE.Vector3(120, 10, -100));
  const fence = b.surface(fenceObj, 'fence rails', { density: 9, complexity: 1.4 });
  fields.forEach(([x, z, w, d, ry], i) => {
    if (!ctx.claim(x, z, Math.min(w, d) * 0.55, 0.5)) return;
    // split each field into 2 paintable sections
    for (let sct = 0; sct < 2; sct++) {
      const sx = x + Math.cos(ry) * (sct - 0.5) * (w / 2);
      const sz = z - Math.sin(ry) * (sct - 0.5) * (w / 2);
      const obj = b.object(`Field ${i + 1}${sct ? 'b' : 'a'}`, 'field', D, new THREE.Vector3(sx, ctx.h(sx, sz), sz));
      const s = b.surface(obj, 'crops', { density: 2.2, planarY: true, complexity: 0.9, weight: 0.9 });
      const patch = groundPatch(ctx, sx, sz, w / 2, d, ry, 0.12, fieldColors[(i + sct) % fieldColors.length], 1.6);
      b.addTriangles(s, patch.pos, '#e8c547', { vcol: patch.col });
    }
    // wheat clumps (restorable)
    for (let k = 0; k < 14; k++) {
      const u = (ctx.rand() - 0.5) * (w - 2), v = (ctx.rand() - 0.5) * (d - 2);
      const px = x + u * Math.cos(ry) + v * Math.sin(ry), pz = z - u * Math.sin(ry) + v * Math.cos(ry);
      ctx.place('wheat', px, pz, ctx.rand() * 6, 0.9 + ctx.rand() * 0.4, D);
    }
    const c = Math.cos(ry), s = Math.sin(ry);
    const corner = (u: number, v: number) => ({ x: x + u * c + v * s, z: z - u * s + v * c });
    buildFence(ctx, fence, [corner(-w / 2 - 1, -d / 2 - 1), corner(w / 2 + 1, -d / 2 - 1), corner(w / 2 + 1, d / 2 + 1), corner(-w / 2 - 1, d / 2 + 1)], '#f2e6cf');
    // irrigation canal along one edge
    const canal = b.object(`Irrigation canal ${i + 1}`, 'water', D, new THREE.Vector3(x, 0, z));
    const cs = b.surface(canal, 'canal water', { density: 3, planarY: true, complexity: 1 });
    const p0 = corner(-w / 2, -d / 2 - 2.2), p1 = corner(w / 2, -d / 2 - 2.2);
    const pts = [];
    for (let k = 0; k <= 6; k++) {
      const px = p0.x + (p1.x - p0.x) * (k / 6), pz = p0.z + (p1.z - p0.z) * (k / 6);
      pts.push({ x: px, y: ctx.h(px, pz) + 0.06, z: pz });
    }
    const rib = ribbonLocal(pts, 0.9);
    b.addTriangles(cs, rib, '#46b8c8', { layer: 'water' });
  });

  // ---- Orchard
  for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) {
    const x = 116 + i * 6 + (j % 2) * 2, z = -148 + j * 6;
    if (!ctx.claim(x, z, 1.4, 0.5)) continue;
    ctx.place('appleTrunk', x, z, i + j, 1, D);
    ctx.place('appleCanopy', x, z, i + j, 1, D);
  }

  // ---- Greenhouse
  {
    const x = 70, z = -106, ry = 0.3;
    if (ctx.claim(x, z, 6, 1)) {
      const y = ctx.footprint(x, z, 10, 6, ry).max;
      const L = M(x, y, z, ry);
      const obj = b.object('Greenhouse', 'greenhouse', D, new THREE.Vector3(x, y + 2, z));
      const frame = b.surface(obj, 'frame', { density: 8, complexity: 1.4 });
      const glass = b.surface(obj, 'glass', { density: 5, complexity: 1.1 });
      b.add(glass, box(10, 2.6, 6), L, '#bfe6e0', { collide: true });
      b.add(glass, gableRoof(10, 6, 1.6, 0.05), mul(L, M(0, 2.6, 0)), '#cfeee8');
      for (let k = -2; k <= 2; k++) b.add(frame, box(0.12, 2.65, 6.1), mul(L, M(k * 2.5, 0, 0)), '#ffffff');
      for (let k = 0; k < 6; k++) {
        const p = new THREE.Vector3(-3.5 + k * 1.4, 0, 0).applyMatrix4(L);
        ctx.place('flowerPot', p.x, p.z, k, 1, D, { y: y + 0.05 });
      }
    }
  }

  // ---- Water tower
  {
    const x = 122, z = -72;
    if (ctx.claim(x, z, 3.5, 1)) {
      const y = ctx.h(x, z);
      const obj = b.object('Water Tower', 'landmark', D, new THREE.Vector3(x, y + 12, z));
      const legs = b.surface(obj, 'legs', { density: 7, complexity: 1.3 });
      const tank = b.surface(obj, 'tank', { density: 6, complexity: 1.2 });
      for (const [lx, lz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) b.add(legs, box(0.3, 14, 0.3), M(x + lx * 0.9, y - 0.5, z + lz * 0.9, 0, 1, 1, 1, lz * 0.03, -lx * 0.03), '#8a5f3c', { collide: true });
      b.add(legs, box(4.2, 0.25, 4.2), M(x, y + 6.5, z), '#8a5f3c');
      b.add(tank, cyl(3, 3, 5, 12), M(x, y + 13, z), '#c8553f', { collide: true });
      b.add(tank, cone(3.3, 2, 12), M(x, y + 18, z), '#6b4b3a');
      b.add(legs, cyl(3.4, 3.4, 0.25, 12), M(x, y + 12.8, z), '#6b4b3a', { collide: true });
      b.add(legs, box(0.6, 13, 0.15), M(x + 3.1, y, z), '#8a5f3c'); // ladder
    }
  }

  // trees around the farm edges
  for (let i = 0; i < 70; i++) {
    const a = ctx.rand() * Math.PI * 2, r = 40 + ctx.rand() * 30;
    const x = 105 + Math.cos(a) * r, z = -85 + Math.sin(a) * r;
    if (!ctx.claim(x, z, 1.8, 1.5)) continue;
    const s = 0.8 + ctx.rand() * 0.5;
    ctx.place('trunk', x, z, a, s, D);
    ctx.place('canopy', x, z, a, s, D, { tint: new THREE.Color().setHSL(0.18 + ctx.rand() * 0.1, 0.6, 0.55) });
  }
}

function ribbonLocal(pts: { x: number; y: number; z: number }[], w: number): Float32Array {
  const out: number[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], c = pts[i + 1];
    const dx = c.x - a.x, dz = c.z - a.z;
    const l = Math.hypot(dx, dz) || 1;
    const ox = (-dz / l) * w / 2, oz = (dx / l) * w / 2;
    out.push(a.x + ox, a.y, a.z + oz, c.x + ox, c.y, c.z + oz, a.x - ox, a.y, a.z - oz);
    out.push(a.x - ox, a.y, a.z - oz, c.x + ox, c.y, c.z + oz, c.x - ox, c.y, c.z - oz);
  }
  return new Float32Array(out);
}
