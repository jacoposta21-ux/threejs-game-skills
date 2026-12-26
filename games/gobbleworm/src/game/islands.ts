import { rnd, range, pick } from '../core/rng';
import { PROPS } from './props';

export const HALF = 60;
export interface Placement { type: string; x: number; z: number; rot: number; s: number }
export interface Island {
  id: string; landmark: string; hp: number; val: number;
  ground: string; ground2: string; edge: number; cliff: number; soil: string; soilHex: number; water: number; waterDeep: number; sky: number; sun: number; hemi: number;
  cannons: number; layout: (l: Layout) => void;
}
type Rect = [number, number, number, number]; // cx, cz, w, h

export class Layout {
  items: Placement[] = [];
  private grid = new Map<string, Placement[]>();
  constructor(public g: CanvasRenderingContext2D, private px: number) {}
  // --- painting (world units) ---
  private X(v: number): number { return (v + HALF) * this.px; }
  rect(c: string, [x, z, w, h]: Rect, r = 1): void { const g = this.g; g.fillStyle = c; g.beginPath(); g.roundRect(this.X(x - w / 2), this.X(z - h / 2), w * this.px, h * this.px, r * this.px); g.fill(); }
  blob(c: string, x: number, z: number, r: number): void { const g = this.g; g.fillStyle = c; g.beginPath(); for (let i = 0; i <= 24; i++) { const a = i / 24 * Math.PI * 2, q = r * (0.86 + 0.14 * Math.sin(a * 3 + x) * Math.cos(a * 2 + z)); g.lineTo(this.X(x + Math.cos(a) * q), this.X(z + Math.sin(a) * q)); } g.fill(); }
  stripes(c1: string, c2: string, b: Rect, step = 1.6): void { this.rect(c1, b, 1.2); const [x, z, w, h] = b; for (let i = step / 2; i < h - 0.4; i += step) this.rect(c2, [x, z - h / 2 + i, w - 1, step * 0.45], 0.3); }
  road(x1: number, z1: number, x2: number, z2: number, w = 6, c = '#5b6270', line = '#f3e3a0', side = '#cfc9bb'): void {
    const h = Math.abs(x2 - x1) > Math.abs(z2 - z1), L = Math.hypot(x2 - x1, z2 - z1), cx = (x1 + x2) / 2, cz = (z1 + z2) / 2;
    if (side) this.rect(side, h ? [cx, cz, L + w + 2, w + 2] : [cx, cz, w + 2, L + w + 2], 1);
    this.lanes.push(() => {
      this.rect(c, h ? [cx, cz, L + w, w] : [cx, cz, w, L + w], 0.6);
      if (line) for (let i = 2; i < L; i += 4) this.rect(line, h ? [Math.min(x1, x2) + i, cz, 1.8, 0.28] : [cx, Math.min(z1, z2) + i, 0.28, 1.8], 0.1);
    });
  }
  private lanes: Array<() => void> = [];
  flushRoads(): void { this.lanes.forEach((f) => f()); this.lanes = []; }
  // --- placing ---
  free(x: number, z: number, r: number): boolean {
    if (Math.abs(x) > HALF - 2.5 || Math.abs(z) > HALF - 2.5 || Math.hypot(Math.max(0, Math.abs(x) - 44), Math.max(0, Math.abs(z) - 44)) > 13.5) return false;
    if (Math.hypot(x, z - 40) < 4.5 + r) return false; // spawn clearing
    const gx = Math.floor(x / 8), gz = Math.floor(z / 8);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const p of this.grid.get(`${gx + i},${gz + j}`) ?? []) if (Math.hypot(p.x - x, p.z - z) < (PROPS[p.type].r + r) * 0.86) return false;
    return true;
  }
  put(type: string, x: number, z: number, rot = 0, s = 1): boolean {
    if (!this.free(x, z, PROPS[type].r * s)) return false;
    const p = { type, x, z, rot, s }; this.items.push(p);
    const k = `${Math.floor(x / 8)},${Math.floor(z / 8)}`;
    if (!this.grid.has(k)) this.grid.set(k, []);
    this.grid.get(k)!.push(p); return true;
  }
  scatter(types: string[], n: number, [x, z, w, h]: Rect = [0, 0, 116, 116], avoid = true): void {
    for (let i = 0, t = 0; i < n && t < n * 9; t++) {
      const px = x + range(-w / 2, w / 2), pz = z + range(-h / 2, h / 2);
      if (avoid && this.onRoad(px, pz)) continue;
      if (this.put(pick(types), px, pz, rnd() * 6.28, range(0.88, 1.18))) i++;
    }
  }
  private roadsR: Rect[] = [];
  street(x1: number, z1: number, x2: number, z2: number, w = 6, c?: string, line?: string, side?: string): void {
    this.road(x1, z1, x2, z2, w, c, line, side);
    const h = Math.abs(x2 - x1) > Math.abs(z2 - z1), L = Math.hypot(x2 - x1, z2 - z1) + w;
    this.roadsR.push(h ? [(x1 + x2) / 2, z1, L, w + 1] : [x1, (z1 + z2) / 2, w + 1, L]);
  }
  onRoad(x: number, z: number): boolean { return this.roadsR.some(([a, b, w, h]) => Math.abs(x - a) < w / 2 && Math.abs(z - b) < h / 2); }
  traffic(types: string[], every: number): void {
    for (const [x, z, w, h] of this.roadsR) { const hz = w > h, L = hz ? w : h; for (let i = -L / 2 + 4; i < L / 2 - 2; i += every * range(0.7, 1.4)) { const s = rnd() < 0.5 ? 1 : -1; this.put(pick(types), hz ? x + i : x + 1.5 * s, hz ? z + 1.5 * s : z + i, hz ? (s > 0 ? 0 : Math.PI) : (s > 0 ? Math.PI / 2 : -Math.PI / 2)); } }
  }
  rows(type: string, [x, z, w, h]: Rect, sx: number, sz: number): void { for (let i = -w / 2 + sx / 2; i < w / 2; i += sx) for (let j = -h / 2 + sz / 2; j < h / 2; j += sz) this.put(type, x + i, z + j, range(-0.3, 0.3), range(0.9, 1.15)); }
  ring(type: string, [x, z, w, h]: Rect, step = 2): void { for (let i = -w / 2 + step / 2; i < w / 2; i += step) { this.put(type, x + i, z - h / 2); this.put(type, x + i, z + h / 2); } for (let i = -h / 2 + step / 2; i < h / 2; i += step) { this.put(type, x - w / 2, z + i, Math.PI / 2); this.put(type, x + w / 2, z + i, Math.PI / 2); } }
  mottle(c: string, n: number, r0: number, r1: number): void { for (let i = 0; i < n; i++) this.blob(c, range(-58, 58), range(-58, 58), range(r0, r1)); }
}

export const ISLANDS: Island[] = [
  { id: 'farm', landmark: 'barn', hp: 1, val: 1, ground: '#8fd14b', ground2: '#7fc441', edge: 0x9bdc55, cliff: 0xb5784a, soil: '#8a5a35', soilHex: 0x8a5a35, water: 0x4fc7e8, waterDeep: 0x2a93d5, sky: 0x9fe0ff, sun: 0xfff1cf, hemi: 0x8fbf6a, cannons: 0,
    layout: (l) => {
      l.mottle('#86ca46', 26, 4, 10); l.mottle('#a2dc5e', 16, 2, 5);
      l.street(-56, 6, 56, 6, 4, '#d9b27a', '', '#e6c691'); l.street(6, 6, 6, -26, 4, '#d9b27a', '', '#e6c691'); l.street(-22, 6, -22, 54, 4, '#d9b27a', '', '#e6c691');
      l.flushRoads();
      l.put('barn', 6, -38);
      // a generous first bite: the first seconds decide whether a new player stays
      l.scatter(['chicken', 'pumpkin', 'flower', 'pumpkin', 'corn'], 60, [0, 30, 26, 16]);
      const f1: Rect = [-40, -22, 26, 24], f2: Rect = [40, 28, 26, 22], f3: Rect = [38, -14, 24, 18], f4: Rect = [-42, 30, 22, 26];
      l.stripes('#b98549', '#a47340', f1); l.rows('corn', f1, 1.5, 1.6);
      l.stripes('#b98549', '#a47340', f3); l.rows('pumpkin', f3, 2.2, 2.2);
      l.rect('#a5dd63', f2, 2); l.ring('fence', f2); l.scatter(['cow', 'cow', 'sheep'], 14, [40, 28, 22, 18]);
      l.rect('#a5dd63', f4, 2); l.ring('fence', f4); l.scatter(['sheep', 'chicken', 'sheep'], 18, [-42, 30, 18, 22]);
      l.put('farmhouse', -8, 20); l.put('farmhouse', 24, -30, 0); l.put('silo', -5, -34); l.put('silo', 17, -36); l.put('windmill', 20, 16); l.put('windmill', -14, -44); l.put('shed', 14, 38, -0.4); l.put('shed', -30, 48, 0.4); l.put('shed', -50, 0 - 4); l.put('shed', 50, 48);
      for (const [x, z] of [[-16, 6], [30, 6], [6, -14], [-22, 26]]) l.put('tractor', x, z, rnd() * 6);
      l.put('scarecrow', -40, -22); l.put('scarecrow', 38, -14);
      l.scatter(['hay'], 26, [0, 14, 60, 60]); l.scatter(['hay'], 10, [6, -44, 40, 20]);
      l.scatter(['chicken'], 26, [-4, 26, 40, 30]); l.scatter(['crate'], 14);
      l.scatter(['tree', 'apple', 'apple'], 44); l.scatter(['bush', 'rock', 'bush'], 24); l.scatter(['flower', 'tuft', 'flower', 'pumpkin'], 330);
    } },
  { id: 'suburb', landmark: 'watertower', hp: 7, val: 3.8, ground: '#7ccf5e', ground2: '#6fc152', edge: 0x8ed96c, cliff: 0xa98a70, soil: '#7d5a3c', soilHex: 0x7d5a3c, water: 0x55c9ea, waterDeep: 0x2f8fd0, sky: 0xa8e2ff, sun: 0xfff3da, hemi: 0x86b877, cannons: 4,
    layout: (l) => {
      l.mottle('#74c556', 26, 4, 10);
      for (const z of [-22, 8, 36]) l.street(-54, z, 54, z); for (const x of [-34, 0, 34]) l.street(x, -22, x, 36);
      l.flushRoads(); l.rect('#cfc9bb', [0, -42, 20, 16], 3); l.put('watertower', 0, -42);
      for (const [x, z] of [[-26, -13], [-17, -13], [-8, -13], [9, -13], [18, -13], [27, -13], [-26, 17], [-17, 17], [9, 17], [27, 17], [-44, -12], [44, -12], [-44, 18], [44, 18], [-26, 46], [-14, 46], [16, 46], [28, 46], [42, 46], [-42, 46], [-46, -32], [46, -32], [-34, -34], [34, -34]]) { l.rect('#93dd74', [x, z, 8, 8], 1); l.put(rnd() < 0.55 ? 'house' : 'house2', x, z, 0); l.put('mailbox', x + 3.4, z + 4.4); if (rnd() < 0.45) l.put('pool', x + range(-2, 2), z - 5); }
      l.put('school', 18, 25); l.rect('#5fae48', [-17, 26, 22, 9], 2); l.scatter(['tree', 'bench', 'flower'], 26, [-17, 27, 24, 9]);
      l.traffic(['car', 'car', 'car', 'bus', 'icecream'], 9);
      for (let x = -50; x <= 50; x += 10) for (const z of [-17.6, 3.6, 31.6]) l.put('lamp', x, z, 1.57);
      l.scatter(['hedge', 'bush'], 50); l.scatter(['bin', 'hydrant', 'bench'], 44); l.scatter(['tree'], 40); l.scatter(['flower', 'tuft', 'flower'], 260);
    } },
  { id: 'beach', landmark: 'ferris', hp: 45, val: 14, ground: '#f6dc98', ground2: '#eccf86', edge: 0xfbe6ad, cliff: 0xd9a766, soil: '#c99a58', soilHex: 0xc99a58, water: 0x4fe0dc, waterDeep: 0x1fa3cf, sky: 0xaeeaff, sun: 0xfff0c4, hemi: 0xd9c48a, cannons: 6,
    layout: (l) => {
      l.mottle('#efd48c', 30, 3, 9); l.mottle('#fbe8b4', 14, 2, 6);
      l.rect('#8fd062', [0, -22, 112, 22], 8); l.street(-54, -8, 54, -8, 6); l.street(-20, -8, -20, 40, 4, '#c89a63', '', '#a87c4b'); l.street(28, -8, 28, 40, 4, '#c89a63', '', '#a87c4b');
      l.flushRoads(); l.rect('#e9d3b0', [0, -40, 30, 22], 4); l.put('ferris', 0, -40);
      l.blob('#5fd8e8', 4, 20, 8.5); l.blob('#8cebf2', 4, 20, 6);
      l.put('lighthouse', 48, -44); l.put('lighthouse', -48, 44);
      for (const [x, z] of [[-34, 8], [-34, 26], [-6, 4], [16, 6], [42, 10], [42, 30], [14, 44], [-10, 44], [-48, 14], [-28, -26], [24, -26], [-44, -24]]) l.put('hut', x, z, range(-0.4, 0.4));
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) l.put('container', 34 + i * 5, -34 + j * 4, 0);
      for (const [x, z] of [[-46, -40], [-36, -46], [-26, -42], [50, 0], [0, 32], [-52, 30], [36, 48]]) l.put('boat', x, z, range(-1, 1));
      for (let x = -52; x < 54; x += 6) for (let z = 4; z < 54; z += 7) { const a = x + range(-1, 1), b = z + range(-1, 1); if (!l.onRoad(a, b) && Math.hypot(a - 4, b - 20) > 10) { l.put('umbrella', a, b); l.put('lounger', a + 1.3, b + 1, -1.57); } }
      l.scatter(['palm'], 60); l.traffic(['car', 'icecream', 'car'], 9); l.scatter(['crab'], 40, [0, 26, 112, 56]); l.scatter(['castle', 'beachball', 'surf', 'beachball'], 80, [0, 26, 112, 56]); l.scatter(['bush', 'flower'], 60, [0, -26, 110, 24]); l.scatter(['rock', 'crate'], 22);
    } },
  { id: 'snow', landmark: 'icecastle', hp: 280, val: 52, ground: '#eef7ff', ground2: '#dcecf9', edge: 0xffffff, cliff: 0x8fb4d4, soil: '#a9c3da', soilHex: 0xb4cde2, water: 0x5fb2e0, waterDeep: 0x2c6fb0, sky: 0xcfe6fa, sun: 0xfff4e2, hemi: 0xa9c4e0, cannons: 8,
    layout: (l) => {
      l.mottle('#e2effb', 30, 4, 10); l.blob('#a7dcf5', 34, 26, 13); l.blob('#c6ebfb', 32, 24, 8);
      l.street(-54, -4, 54, -4, 5, '#cfdbe8', '', '#dfe9f3'); l.street(0, -4, 0, 48, 5, '#cfdbe8', '', '#dfe9f3'); l.flushRoads();
      l.rect('#cfe6f7', [0, -38, 26, 22], 5); l.put('icecastle', 0, -38);
      for (const [x, z] of [[-10, 12], [10, 12], [-12, 26], [-34, 10], [-34, 24], [-48, 16], [14, 46], [-16, 46], [28, -14], [-28, -14], [44, -16], [-44, -16]]) l.put('cabin', x, z, range(-0.2, 0.2));
      for (const [x, z] of [[24, 36], [44, 38], [48, 22], [22, 14], [-46, 44], [-34, 48], [30, -44], [-30, -44]]) l.put('igloo', x, z, range(-0.7, 0.7));
      for (const [x, z] of [[-46, -30], [-36, -32], [36, -30], [46, -34], [-50, 2], [50, 2]]) l.put('lift', x, z);
      for (const [x, z] of [[8, 28], [-22, 34], [-22, 2], [20, 2], [40, 8], [-8, -20], [10, -20]]) l.put('xmas', x, z);
      l.scatter(['penguin'], 46, [34, 26, 34, 34]); l.scatter(['penguin'], 14); l.scatter(['pine'], 105); l.scatter(['snowman', 'sled'], 44); l.scatter(['gift'], 90); l.traffic(['sled', 'tractor'], 9); l.scatter(['rock', 'lamp'], 26);
    } },
  { id: 'city', landmark: 'skyscraper', hp: 1600, val: 190, ground: '#bfc4c9', ground2: '#b3b9bf', edge: 0xd2d6da, cliff: 0x7f8894, soil: '#6b5a4b', soilHex: 0x75624f, water: 0x4bb0de, waterDeep: 0x2473b4, sky: 0xffd9b0, sun: 0xffe0b0, hemi: 0xa89bb0, cannons: 11,
    layout: (l) => {
      for (const v of [-36, -12, 12, 36]) l.street(-54, v, 54, v, 6, '#4b515e'); for (const v of [-36, -12, 12, 36]) l.street(v, -36, v, 36, 6, '#4b515e');
      l.flushRoads(); l.rect('#d9d2c4', [0, -47, 24, 12], 2); l.put('skyscraper', 0, -47);
      for (const bx of [-24, 0, 24]) for (const bz of [-24, 0, 24]) {
        if (bx === 0 && bz === 24 || bx === -24 && bz === 0) { l.rect('#7cc95a', [bx, bz, 15, 15], 2); l.blob('#6fd6ee', bx, bz, 3); l.scatter(['tree', 'bench', 'bush', 'flower', 'pigeon', 'pigeon'], 34, [bx, bz, 14, 14]); continue; }
        for (const dx of [-4, 4]) for (const dz of [-4, 4]) l.put(rnd() < 0.3 ? 'tower' : rnd() < 0.55 ? 'office' : 'shop', bx + dx, bz + dz);
      }
      for (const s of [-1, 1]) for (const z of [-24, 0, 24]) for (const d of [-4, 4]) l.put(pick(['shop', 'office', 'tower']), s * 47, z + d);
      for (const x of [-46, -26, -18, 18, 26, 46]) { l.put(pick(['shop', 'office']), x, 46); l.put(pick(['tower', 'office']), x, -47); }
      l.traffic(['taxi', 'car', 'car', 'bus', 'taxi'], 7);
      for (const x of [-36, -12, 12, 36]) for (const z of [-36, -12, 12, 36]) { l.put('light', x + 4.2, z + 4.2); l.put('light', x - 4.2, z - 4.2, 3.14); }
      l.scatter(['hotdog', 'bench', 'lamp'], 50); l.scatter(['cone', 'bin', 'hydrant', 'mailbox'], 110); l.scatter(['pigeon'], 40); l.scatter(['tree', 'hedge'], 40);
    } },
];
