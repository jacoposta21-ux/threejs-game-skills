import * as THREE from 'three';
import { buildStairs, buildTower, type WorldCtx } from '../kit';
import { PALETTES, COLORS } from '../../config/palettes';
import { carGeometry } from '../props';
import { box, M, quad, ribbon } from '../shapes';
import { CRYSTALS } from '../layout';

const P = PALETTES.city;

export const cityInfo = { billboards: [] as THREE.Mesh[], elevators: [] as { bottom: THREE.Vector3; top: THREE.Vector3; name: string }[] };

export function buildCity(ctx: WorldCtx): void {
  const b = ctx.b;
  const D = 'city' as const;
  const C = { x: -100, z: 100 };
  const gy = ctx.h(C.x, C.z);

  // ---- Street grid: avenue (E-W) z=100, boulevard (N-S) x=-100, plus side streets
  const streets: { a: [number, number]; b: [number, number] }[] = [
    { a: [-148, 100], b: [-60, 100] },
    { a: [-100, 54], b: [-100, 146] },
    { a: [-140, 72], b: [-62, 72] },
    { a: [-140, 128], b: [-64, 128] },
    { a: [-128, 60], b: [-128, 140] },
    { a: [-72, 66], b: [-72, 134] },
  ];
  const streetObj = b.object('City streets', 'road', D, new THREE.Vector3(C.x, gy, C.z));
  for (const st of streets) {
    const len = Math.hypot(st.b[0] - st.a[0], st.b[1] - st.a[1]);
    const n = Math.ceil(len / 14);
    for (let k = 0; k < n; k++) {
      const t0 = k / n, t1 = (k + 1) / n;
      const pts = [t0, (t0 + t1) / 2, t1].map((t) => {
        const x = st.a[0] + (st.b[0] - st.a[0]) * t, z = st.a[1] + (st.b[1] - st.a[1]) * t;
        return { x, y: ctx.h(x, z) + 0.09, z };
      });
      const s = b.surface(streetObj, 'asphalt', { density: 3, planarY: true, weight: 0.6, complexity: 0.8 });
      b.addTriangles(s, ribbon(pts, 7), COLORS.asphalt);
      b.addTriangles(s, ribbon(pts.map((p) => ({ ...p, y: p.y - 0.03 })), 10.5), '#c8c4bc');
      b.addTriangles(s, ribbon([pts[0], pts[1]].map((p) => ({ ...p, y: p.y + 0.02 })), 0.2), COLORS.lane);
    }
    for (let k = 0; k <= Math.ceil(len / 6); k++) {
      const t = Math.min(1, (k * 6) / len);
      ctx.forceClaim(st.a[0] + (st.b[0] - st.a[0]) * t, st.a[1] + (st.b[1] - st.a[1]) * t, 5.4);
    }
  }
  // crossings (zebra) at the main intersection
  const zebra = b.surface(streetObj, 'crossings', { density: 6, planarY: true, complexity: 1.2 });
  for (const [x, z, rot] of [[-100, 93, 0], [-100, 107, 0], [-93, 100, 1], [-107, 100, 1]] as const) {
    for (let i = -3; i <= 3; i++) {
      const ox = rot ? 0 : i * 1.0, oz = rot ? i * 1.0 : 0;
      b.add(zebra, quad(rot ? 2.4 : 0.55, rot ? 0.55 : 2.4, 0), M(x + ox, ctx.h(x, z) + 0.13, z + oz), '#f4f4f0');
    }
  }

  // ---- Buildings in blocks
  type Spec = { x: number; z: number; w: number; d: number; floors: number; glass?: boolean; tiers?: number; crown?: string; garden?: boolean; name: string; ry?: number };
  const specs: Spec[] = [
    { x: -114, z: 114, w: 14, d: 14, floors: 14, glass: true, tiers: 3, crown: '#b07de8', name: 'Prism Spire' },
    { x: -86, z: 86, w: 12, d: 12, floors: 12, glass: true, tiers: 2, crown: '#ffd166', name: 'Aurora Tower' },
    { x: -114, z: 86, w: 11, d: 13, floors: 10, glass: false, tiers: 2, name: 'Harbour View Apartments', garden: true },
    { x: -86, z: 114, w: 13, d: 11, floors: 7, glass: false, name: 'Lilac Residences', garden: true },
    { x: -140, z: 114, w: 9, d: 12, floors: 5, name: 'Corner Flats' },
    { x: -86, z: 140, w: 12, d: 8, floors: 4, name: 'Market Hall' },
    { x: -114, z: 140, w: 11, d: 9, floors: 6, name: 'Peach Apartments', garden: true },
    { x: -86, z: 60, w: 12, d: 7, floors: 5, glass: true, name: 'Bank of Hues' },
    { x: -114, z: 60, w: 11, d: 8, floors: 8, name: 'Mint Lofts' },
    { x: -60, z: 86, w: 7, d: 11, floors: 4, name: 'Eastside Flats' },
    { x: -60, z: 114, w: 7, d: 11, floors: 6, glass: true, name: 'Studio Tower' },
    { x: -150, z: 140, w: 8, d: 8, floors: 3, name: 'Library' },
    { x: -140, z: 64, w: 8, d: 9, floors: 4, name: 'Clinic' },
    { x: -72, z: 148, w: 9, d: 7, floors: 3, name: 'Cinema' },
    { x: -100, z: 156, w: 14, d: 7, floors: 5, glass: true, name: 'Seafront Hotel' },
    { x: -60, z: 140, w: 7, d: 8, floors: 9, glass: false, tiers: 2, name: 'Rose Tower' },
    { x: -152, z: 100, w: 8, d: 12, floors: 4, name: 'West Apartments' },
    { x: -100, z: 44, w: 12, d: 7, floors: 3, name: 'City Gate Offices' },
  ];
  const tops: { name: string; topY: number; door: THREE.Vector3 }[] = [];
  specs.forEach((sp, i) => {
    const w = Math.max(sp.w, sp.d) * 0.6;
    if (!ctx.claim(sp.x, sp.z, w, 0)) {
      ctx.forceClaim(sp.x, sp.z, w);
    }
    const r = buildTower(ctx, D, sp.x, sp.z, sp.ry ?? 0, {
      w: sp.w, d: sp.d, floors: sp.floors, color: P.walls[i % P.walls.length], accent: P.trims[i % P.trims.length], glass: sp.glass, tiers: sp.tiers, name: sp.name, roofGarden: sp.garden, crown: sp.crown,
    });
    const door = new THREE.Vector3(sp.x, ctx.h(sp.x, sp.z + sp.d / 2 + 2), sp.z + sp.d / 2 + 1.5);
    tops.push({ name: sp.name, topY: r.topY, door });
    ctx.addPoi(D, door);
  });
  // Elevators: interactables on the two tallest + one mid building
  for (const name of ['Prism Spire', 'Aurora Tower', 'Harbour View Apartments']) {
    const t = tops.find((q) => q.name === name);
    if (!t) continue;
    const sp = specs.find((q) => q.name === name)!;
    const topW = sp.tiers && sp.tiers > 1 ? Math.pow(0.72, sp.tiers - 1) : 1;
    const top = new THREE.Vector3(sp.x + (sp.w * topW) * 0.15, t.topY + 0.1, sp.z + (sp.d * topW) * 0.15);
    cityInfo.elevators.push({ bottom: t.door, top, name });
    const eo = b.object(`${name} elevator`, 'elevator', D, t.door.clone());
    const es = b.surface(eo, 'elevator door', { density: 10, complexity: 1.4 });
    b.add(es, box(2, 2.6, 0.3), M(t.door.x, t.door.y, t.door.z - 1.3), '#ffd166', { glow: 1 });
  }
  for (const [hint, name, dx, dz] of [['Skyscraper rooftop', 'Prism Spire', -1.5, -1.5], ['Rooftop garden', 'Lilac Residences', -3, 2]] as const) {
    const t = tops.find((q) => q.name === name);
    const sp = specs.find((q) => q.name === name);
    const cr = CRYSTALS.find((c) => c.hint === hint);
    if (t && sp && cr) Object.assign(cr, { x: sp.x + dx, z: sp.z + dz, y: t.topY + 0.8 - ctx.h(sp.x + dx, sp.z + dz) });
  }
  // Exterior stairs on the Market Hall (accessible rooftop)
  {
    const sp = specs.find((q) => q.name === 'Market Hall')!;
    const base = ctx.h(sp.x - sp.w / 2 - 1, sp.z);
    const stairs = b.object('Market Hall stairs', 'stairs', D, new THREE.Vector3(sp.x - sp.w / 2 - 1.2, base, sp.z));
    const s = b.surface(stairs, 'steps', { density: 7, complexity: 1.2 });
    const totalH = sp.floors * 3.2 + 0.4;
    const flights = Math.ceil(totalH / 4.2);
    let y = base;
    for (let f = 0; f < flights; f++) {
      const steps = Math.min(14, Math.round((Math.min(4.2, base + totalH - y)) / 0.3));
      const dir = f % 2 === 0 ? 1 : -1;
      const z0 = sp.z + (dir > 0 ? -sp.d / 2 + 0.2 : sp.d / 2 - 0.2);
      buildStairs(ctx, s, M(sp.x - sp.w / 2 - 1.0, y, z0, dir > 0 ? 0 : Math.PI), steps, 0.3, 0.38, 1.6, '#e6e0d4');
      y += steps * 0.3;
      b.add(s, box(1.8, 0.3, 1.8), M(sp.x - sp.w / 2 - 1.0, y - 0.3, dir > 0 ? z0 + steps * 0.38 + 0.9 : z0 - steps * 0.38 - 0.9), '#d0c8bc', { collide: true });
    }
  }

  // ---- Basketball court & park
  {
    const x = -132, z = 104;
    const y = ctx.h(x, z);
    const obj = b.object('Basketball court', 'court', D, new THREE.Vector3(x, y, z));
    const s = b.surface(obj, 'court', { density: 4, planarY: true, complexity: 1.1 });
    b.add(s, quad(14, 9, 0), M(x, y + 0.15, z, Math.PI / 2), '#e46d4f');
    b.add(s, quad(12, 7, 0.01), M(x, y + 0.16, z, Math.PI / 2), '#f2a65a');
    const hoops = b.surface(obj, 'hoops', { density: 10, complexity: 1.5 });
    for (const side of [-1, 1]) {
      b.add(hoops, box(0.15, 3, 0.15), M(x, y, z + side * 6.6), '#3a3f47');
      b.add(hoops, box(1.6, 1.1, 0.08), M(x, y + 2.8, z + side * 6.4), '#ffffff');
    }
  }
  {
    const x = -72, z = 124;
    const y = ctx.h(x, z);
    const obj = b.object('Pocket park', 'park', D, new THREE.Vector3(x, y, z));
    const s = b.surface(obj, 'lawn & paths', { density: 3, planarY: true, complexity: 0.9 });
    b.add(s, quad(14, 8, 0), M(x + 1, y + 0.12, z), '#7fc07a');
    b.add(s, quad(2, 8, 0.01), M(x + 1, y + 0.13, z), '#e6e0d4');
    ctx.place('sculpture', -70, 128, 0.4, 1, D, { name: 'Public sculpture' });
    ctx.place('bench', -76, 126, Math.PI / 2, 1, D);
    ctx.place('bench', -66, 126, -Math.PI / 2, 1, D);
    for (let i = 0; i < 4; i++) {
      ctx.place('trunk', -77 + i * 4, 121, i, 0.8, D);
      ctx.place('canopy', -77 + i * 4, 121, i, 0.8, D, { tint: new THREE.Color().setHSL(0.3, 0.5, 0.55) });
    }
  }
  ctx.place('sculpture', -92, 92, 0, 1.1, D, { name: 'Plaza sculpture' });
  // parking lot
  {
    const x = -140, z = 128;
    const y = ctx.h(x, z);
    const obj = b.object('Parking lot', 'parking', D, new THREE.Vector3(x, y, z));
    const s = b.surface(obj, 'tarmac', { density: 3, planarY: true, complexity: 0.8 });
    b.add(s, quad(14, 10, 0), M(x, y + 0.12, z), '#6b7280');
    for (let i = 0; i < 5; i++) b.add(s, quad(0.15, 4, 0.01), M(x - 6 + i * 3, y + 0.13, z - 2.5), '#f4f4f0');
    const cols = ['#e0453c', '#3fa7d6', '#ffd166', '#06d6a0'];
    for (let i = 0; i < 4; i++) ctx.place('carParked', x - 4.5 + i * 3, z - 2.5, 0, 1, D, { tint: cols[i] });
  }

  // ---- Street furniture: traffic lights, bus stops, lamps, billboards
  for (const [x, z, ry] of [[-95, 95, 0], [-105, 105, Math.PI], [-105, 95, Math.PI / 2], [-95, 105, -Math.PI / 2]] as const) ctx.place('trafficLight', x, z, ry, 1, D);
  for (const [x, z, ry] of [[-118, 105, Math.PI], [-80, 95, 0], [-95, 120, -Math.PI / 2]] as const) ctx.place('busStop', x, z, ry, 1, D, { name: 'Bus stop' });
  for (let i = 0; i < 12; i++) {
    const x = -140 + i * 7;
    ctx.place('lamp', x, 95, 0, 1.1, D, { name: 'Streetlight' });
  }
  for (const [x, z, ry, color] of [[-128, 94, 0.0, '#ff5d8f'], [-72, 106, Math.PI, '#06d6a0'], [-108, 72, 0.6, '#5aa9e6']] as const) {
    const y = ctx.h(x, z);
    const obj = b.object('Billboard', 'billboard', D, new THREE.Vector3(x, y + 6, z));
    const s = b.surface(obj, 'billboard', { density: 6, complexity: 1.3 });
    b.add(s, box(0.4, 5, 0.4), M(x, y, z, ry), '#3a3f47', { collide: true });
    b.add(s, box(7, 3.4, 0.3), M(x, y + 5, z, ry), '#2d3239');
    b.add(s, box(6.6, 3.0, 0.1), M(x + Math.sin(ry) * 0.18, y + 5.2, z + Math.cos(ry) * 0.18, ry), color, { glow: 1 });
  }

  // ---- Traffic (moving cars on the avenue loop when restored)
  const loop = [new THREE.Vector3(-146, 0, 98), new THREE.Vector3(-62, 0, 98), new THREE.Vector3(-62, 0, 102), new THREE.Vector3(-146, 0, 102)];
  const loop2 = [new THREE.Vector3(-98, 0, 56), new THREE.Vector3(-98, 0, 144), new THREE.Vector3(-102, 0, 144), new THREE.Vector3(-102, 0, 56)];
  const cols = ['#e0453c', '#3fa7d6', '#ffd166', '#06d6a0', '#b07de8', '#ffffff', '#f29e4c', '#5a67d8'];
  for (let i = 0; i < 8; i++) {
    const { object } = ctx.reg.addDynamic(`Car ${i + 1}`, carGeometry(cols[i]), D, { area: 9, complexity: 1.4 });
    ctx.dynamicRoot.add(object);
    const route = i % 2 ? loop2 : loop;
    let s = i * 47;
    const lens = route.map((p, k) => p.distanceTo(route[(k + 1) % route.length]));
    const total = lens.reduce((a, c) => a + c, 0);
    const place = () => {
      let d = ((s % total) + total) % total;
      let k = 0;
      while (d > lens[k]) {
        d -= lens[k];
        k = (k + 1) % route.length;
      }
      const a = route[k], c2 = route[(k + 1) % route.length];
      const f = d / lens[k];
      const x = a.x + (c2.x - a.x) * f, z = a.z + (c2.z - a.z) * f;
      object.position.set(x, ctx.h(x, z) + 0.1, z);
      object.rotation.y = Math.atan2(c2.x - a.x, c2.z - a.z);
      object.updateMatrixWorld(true);
    };
    place();
    ctx.animated.push({ district: D, update: (dt, _t, act) => { if (act > 0.25 + (i % 4) * 0.08) { s += dt * 9; place(); } } });
  }
  // trees on sidewalks
  for (let i = 0; i < 26; i++) {
    const x = -146 + i * 3.4, z = i % 2 ? 106.5 : 93.5;
    if (Math.abs(x + 100) < 8) continue;
    if (i % 3) continue;
    ctx.place('trunk', x, z, i, 0.65, D);
    ctx.place('canopy', x, z, i, 0.65, D);
  }
}
