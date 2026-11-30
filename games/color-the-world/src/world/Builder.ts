// Collects procedural parts, unwraps each paintable surface into planar charts,
// packs them into the shared paint atlas and emits merged, BVH-accelerated meshes.
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { ATLAS_SIZE, type Chart, type PaintAtlas, type PaintObject, type Surface } from '../paint/PaintAtlas';
import type { DistrictId } from './layout';

export interface SurfaceOpts {
  density?: number; // texels per metre
  complexity?: number; // reward multiplier
  weight?: number; // progress weight multiplier
  planarY?: boolean; // project straight down (terrain, roads, water, fields)
}

interface Part {
  surface: Surface;
  positions: Float32Array; // non-indexed world-space triangles
  r: number; g: number; b: number;
  glow: number;
  layer: 'solid' | 'water';
  vcol?: Float32Array; // optional per-vertex colour
}

export interface BuiltMesh {
  mesh: THREE.Mesh;
  triSurface: Uint32Array;
  district: DistrictId;
}

const CHUNK = 64;
const PAD = 2;
const _v = new THREE.Vector3();
const _color = new THREE.Color();

export class PaintBuilder {
  private parts: Part[] = [];
  private colliders: Float32Array[] = [];
  private surfaceOpts = new Map<Surface, SurfaceOpts>();
  private nextObjectId = 1;

  constructor(readonly atlas: PaintAtlas) {}

  object(name: string, kind: string, district: DistrictId, center: THREE.Vector3): PaintObject {
    const obj: PaintObject = { id: this.nextObjectId++, name, kind, district, surfaces: [], center: center.clone(), complete: false };
    this.atlas.objects.push(obj);
    return obj;
  }

  surface(obj: PaintObject, name: string, opts: SurfaceOpts = {}): Surface {
    const s: Surface = {
      id: this.atlas.surfaces.length,
      objectId: obj.id,
      district: obj.district,
      name,
      charts: [],
      totalTexels: 0,
      paintedTexels: 0,
      texelArea: 0,
      complexity: opts.complexity ?? 1,
      weight: opts.weight ?? 1,
      center: new THREE.Vector3(),
      radius: 0,
      complete: false,
    };
    this.atlas.surfaces.push(s);
    obj.surfaces.push(s);
    this.surfaceOpts.set(s, { density: 6, ...opts });
    return s;
  }

  /** Add a geometry (any) transformed by matrix to a surface with a restored colour. */
  add(
    surface: Surface,
    geometry: THREE.BufferGeometry,
    matrix: THREE.Matrix4 | null,
    color: THREE.ColorRepresentation,
    opts: { glow?: number; collide?: boolean; layer?: 'solid' | 'water' } = {},
  ): void {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const src = g.getAttribute('position') as THREE.BufferAttribute;
    const out = new Float32Array(src.count * 3);
    for (let i = 0; i < src.count; i++) {
      _v.fromBufferAttribute(src, i);
      if (matrix) _v.applyMatrix4(matrix);
      out[i * 3] = _v.x;
      out[i * 3 + 1] = _v.y;
      out[i * 3 + 2] = _v.z;
    }
    if (g !== geometry) g.dispose();
    _color.set(color);
    this.parts.push({ surface, positions: out, r: _color.r, g: _color.g, b: _color.b, glow: opts.glow ?? 0, layer: opts.layer ?? 'solid' });
    if (opts.collide) this.colliders.push(out);
  }

  /** Raw triangle soup (world space) */
  addTriangles(
    surface: Surface,
    positions: Float32Array,
    color: THREE.ColorRepresentation,
    opts: { glow?: number; collide?: boolean; layer?: 'solid' | 'water'; vcol?: Float32Array } = {},
  ): void {
    _color.set(color);
    this.parts.push({ surface, positions, r: _color.r, g: _color.g, b: _color.b, glow: opts.glow ?? 0, layer: opts.layer ?? 'solid', vcol: opts.vcol });
    if (opts.collide) this.colliders.push(positions);
  }

  addCollider(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4 | null): void {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const src = g.getAttribute('position') as THREE.BufferAttribute;
    const out = new Float32Array(src.count * 3);
    for (let i = 0; i < src.count; i++) {
      _v.fromBufferAttribute(src, i);
      if (matrix) _v.applyMatrix4(matrix);
      out[i * 3] = _v.x;
      out[i * 3 + 1] = _v.y;
      out[i * 3 + 2] = _v.z;
    }
    if (g !== geometry) g.dispose();
    this.colliders.push(out);
  }

  /**
   * Unwrap, pack and emit. Returns meshes for rendering/raycasting and collider meshes.
   */
  finalize(materials: Record<DistrictId, THREE.Material>, waterMaterial: THREE.Material): { meshes: BuiltMesh[]; colliders: THREE.Mesh[] } {
    // ---- gather triangles per surface
    const surfTris = new Map<Surface, { part: Part; offset: number }[]>();
    for (const part of this.parts) {
      const list = surfTris.get(part.surface) ?? [];
      const triCount = part.positions.length / 9;
      for (let t = 0; t < triCount; t++) list.push({ part, offset: t * 9 });
      surfTris.set(part.surface, list);
    }

    // ---- build charts
    const triChart = new Map<Part, Int32Array>();
    const allCharts: { chart: Chart; tris: { part: Part; offset: number }[]; surface: Surface }[] = [];
    const n = new THREE.Vector3();
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();

    for (const [surface, tris] of surfTris) {
      const opts = this.surfaceOpts.get(surface)!;
      const density = opts.density ?? 6;
      // bounds for surface centre
      const box = new THREE.Box3();
      for (const { part, offset } of tris) {
        const p = part.positions;
        for (let k = 0; k < 3; k++) box.expandByPoint(a.set(p[offset + k * 3], p[offset + k * 3 + 1], p[offset + k * 3 + 2]));
      }
      box.getCenter(surface.center);
      surface.radius = box.getSize(a).length() / 2;

      const groups = new Map<string, { tris: { part: Part; offset: number }[]; nx: number; ny: number; nz: number; off: number; area: number }>();
      for (const tri of tris) {
        const p = tri.part.positions;
        const o = tri.offset;
        a.set(p[o], p[o + 1], p[o + 2]);
        b.set(p[o + 3], p[o + 4], p[o + 5]);
        c.set(p[o + 6], p[o + 7], p[o + 8]);
        e1.subVectors(b, a);
        e2.subVectors(c, a);
        n.crossVectors(e1, e2);
        const area = n.length() / 2;
        if (area < 1e-6) continue;
        n.normalize();
        let key: string;
        if (opts.planarY) {
          key = 'Y';
        } else {
          const off = n.dot(a);
          key = `${Math.round(n.x * 6)},${Math.round(n.y * 6)},${Math.round(n.z * 6)},${Math.round(off / 0.35)}`;
        }
        let g = groups.get(key);
        if (!g) {
          g = { tris: [], nx: 0, ny: 0, nz: 0, off: 0, area: 0 };
          groups.set(key, g);
        }
        g.tris.push(tri);
        g.nx += n.x * area;
        g.ny += n.y * area;
        g.nz += n.z * area;
        g.off += n.dot(a) * area;
        g.area += area;
      }

      for (const g of groups.values()) {
        const normal = opts.planarY ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(g.nx, g.ny, g.nz).normalize();
        const u = new THREE.Vector3();
        if (opts.planarY) u.set(1, 0, 0);
        else if (Math.abs(normal.y) > 0.9) u.set(1, 0, 0).sub(_v.copy(normal).multiplyScalar(normal.x)).normalize();
        else u.set(0, 1, 0).cross(normal).normalize();
        const v = new THREE.Vector3().crossVectors(normal, u).normalize();
        if (opts.planarY) v.set(0, 0, 1);
        const offset = opts.planarY ? 0 : g.off / g.area;

        // connected components by 2D bbox proximity
        type Item = { tri: { part: Part; offset: number }; minU: number; maxU: number; minV: number; maxV: number };
        const items: Item[] = g.tris.map((tri) => {
          const p = tri.part.positions;
          let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
          for (let k = 0; k < 3; k++) {
            a.set(p[tri.offset + k * 3], p[tri.offset + k * 3 + 1], p[tri.offset + k * 3 + 2]);
            const uu = a.dot(u);
            const vv = a.dot(v);
            minU = Math.min(minU, uu); maxU = Math.max(maxU, uu);
            minV = Math.min(minV, vv); maxV = Math.max(maxV, vv);
          }
          return { tri, minU, maxU, minV, maxV };
        });
        const clusters: { items: Item[]; minU: number; maxU: number; minV: number; maxV: number }[] = [];
        const gap = opts.planarY ? 0.01 : 0.6;
        for (const it of items) {
          let merged: (typeof clusters)[number] | null = null;
          for (let ci = 0; ci < clusters.length; ci++) {
            const cl = clusters[ci];
            if (it.minU <= cl.maxU + gap && it.maxU >= cl.minU - gap && it.minV <= cl.maxV + gap && it.maxV >= cl.minV - gap) {
              if (!merged) {
                merged = cl;
                cl.items.push(it);
                cl.minU = Math.min(cl.minU, it.minU); cl.maxU = Math.max(cl.maxU, it.maxU);
                cl.minV = Math.min(cl.minV, it.minV); cl.maxV = Math.max(cl.maxV, it.maxV);
              } else {
                merged.items.push(...cl.items);
                merged.minU = Math.min(merged.minU, cl.minU); merged.maxU = Math.max(merged.maxU, cl.maxU);
                merged.minV = Math.min(merged.minV, cl.minV); merged.maxV = Math.max(merged.maxV, cl.maxV);
                clusters.splice(ci, 1);
                ci--;
              }
            }
          }
          if (!merged) clusters.push({ items: [it], minU: it.minU, maxU: it.maxU, minV: it.minV, maxV: it.maxV });
        }

        for (const cl of clusters) {
          const w = Math.max(1, Math.ceil((cl.maxU - cl.minU) * density)) + PAD * 2;
          const h = Math.max(1, Math.ceil((cl.maxV - cl.minV) * density)) + PAD * 2;
          const chart: Chart = {
            x: 0, y: 0, w, h, pad: PAD, density, planarY: !!opts.planarY,
            ux: u.x, uy: u.y, uz: u.z, vx: v.x, vy: v.y, vz: v.z, nx: normal.x, ny: normal.y, nz: normal.z,
            offset, minU: cl.minU, minV: cl.minV,
          };
          surface.charts.push(chart);
          allCharts.push({ chart, tris: cl.items.map((i) => i.tri), surface });
        }
      }
      surface.texelArea = 1 / (density * density);
    }

    // ---- pack (shelf) — tallest first
    const order = [...allCharts].sort((p, q) => q.chart.h - p.chart.h || q.chart.w - p.chart.w);
    let x = 0, y = 0, shelf = 0;
    for (const item of order) {
      const ch = item.chart;
      if (ch.w > ATLAS_SIZE) throw new Error(`Chart too wide: ${ch.w}`);
      if (x + ch.w > ATLAS_SIZE) {
        x = 0;
        y += shelf;
        shelf = 0;
      }
      ch.x = x;
      ch.y = y;
      x += ch.w;
      shelf = Math.max(shelf, ch.h);
    }
    const usedRows = y + shelf;
    if (usedRows > ATLAS_SIZE) throw new Error(`Paint atlas overflow: ${usedRows} rows > ${ATLAS_SIZE}`);
    this.atlas.usedTexels = usedRows * ATLAS_SIZE;

    // ---- rasterise validity + compute per-vertex atlas uvs
    const uvByPart = new Map<Part, Float32Array>();
    for (const part of this.parts) uvByPart.set(part, new Float32Array((part.positions.length / 3) * 2));
    const tu = [0, 0, 0];
    const tv = [0, 0, 0];
    for (const { chart: ch, tris, surface } of allCharts) {
      let count = 0;
      for (const { part, offset } of tris) {
        const p = part.positions;
        const uvs = uvByPart.get(part)!;
        for (let k = 0; k < 3; k++) {
          const px = p[offset + k * 3], py = p[offset + k * 3 + 1], pz = p[offset + k * 3 + 2];
          tu[k] = (px * ch.ux + py * ch.uy + pz * ch.uz - ch.minU) * ch.density + ch.pad;
          tv[k] = (px * ch.vx + py * ch.vy + pz * ch.vz - ch.minV) * ch.density + ch.pad;
          const vi = offset / 3 + k;
          uvs[vi * 2] = (ch.x + tu[k]) / ATLAS_SIZE;
          uvs[vi * 2 + 1] = (ch.y + tv[k]) / ATLAS_SIZE;
        }
        count += this.rasterTri(ch, tu, tv);
      }
      surface.totalTexels += count;
    }
    // recount exact totals (overlapping triangles were double-counted)
    for (const s of this.atlas.surfaces) {
      let t = 0;
      for (const ch of s.charts) {
        for (let yy = 0; yy < ch.h; yy++) for (let xx = 0; xx < ch.w; xx++) if (this.atlas.isValid(ch.x + xx, ch.y + yy)) t++;
      }
      s.totalTexels = Math.max(1, t);
    }
    void triChart;

    // ---- emit merged meshes per district/chunk/layer
    const buckets = new Map<string, Part[]>();
    for (const part of this.parts) {
      const s = part.surface;
      const key = `${s.district}|${Math.floor(s.center.x / CHUNK)}|${Math.floor(s.center.z / CHUNK)}|${part.layer}`;
      const list = buckets.get(key) ?? [];
      list.push(part);
      buckets.set(key, list);
    }
    const meshes: BuiltMesh[] = [];
    for (const [key, parts] of buckets) {
      const [district, , , layer] = key.split('|') as [DistrictId, string, string, 'solid' | 'water'];
      let triCount = 0;
      for (const p of parts) triCount += p.positions.length / 9;
      const pos = new Float32Array(triCount * 9);
      const col = new Uint8Array(triCount * 3 * 4);
      const uv = new Uint16Array(triCount * 3 * 2);
      const triSurface = new Uint32Array(triCount);
      let t = 0;
      for (const p of parts) {
        const uvs = uvByPart.get(p)!;
        pos.set(p.positions, t * 9);
        const pc = p.positions.length / 9;
        for (let i = 0; i < pc; i++) {
          triSurface[t + i] = p.surface.id;
          for (let k = 0; k < 3; k++) {
            const vi = (t + i) * 3 + k;
            const sv0 = i * 3 + k;
            if (p.vcol) {
              col[vi * 4] = Math.round(p.vcol[sv0 * 3] * 255);
              col[vi * 4 + 1] = Math.round(p.vcol[sv0 * 3 + 1] * 255);
              col[vi * 4 + 2] = Math.round(p.vcol[sv0 * 3 + 2] * 255);
            } else {
              col[vi * 4] = Math.round(p.r * 255);
              col[vi * 4 + 1] = Math.round(p.g * 255);
              col[vi * 4 + 2] = Math.round(p.b * 255);
            }
            col[vi * 4 + 3] = Math.round(p.glow * 255);
            const sv = i * 3 + k;
            uv[vi * 2] = Math.round(uvs[sv * 2] * 65535);
            uv[vi * 2 + 1] = Math.round(uvs[sv * 2 + 1] * 65535);
          }
        }
        t += pc;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('aCol', new THREE.BufferAttribute(col, 4, true));
      geo.setAttribute('aMask', new THREE.BufferAttribute(uv, 2, true));
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
      geo.boundsTree = new MeshBVH(geo, { indirect: true, targetLeafSize: 12 });
      const mesh = new THREE.Mesh(geo, layer === 'water' ? waterMaterial : materials[district]);
      mesh.name = `paint:${key}`;
      mesh.matrixAutoUpdate = false;
      mesh.castShadow = layer !== 'water';
      mesh.receiveShadow = true;
      meshes.push({ mesh, triSurface, district });
    }

    // ---- colliders per chunk
    const colBuckets = new Map<string, Float32Array[]>();
    for (const arr of this.colliders) {
      const cx = Math.floor(arr[0] / CHUNK);
      const cz = Math.floor(arr[2] / CHUNK);
      const key = `${cx}|${cz}`;
      const list = colBuckets.get(key) ?? [];
      list.push(arr);
      colBuckets.set(key, list);
    }
    const colliders: THREE.Mesh[] = [];
    for (const list of colBuckets.values()) {
      let len = 0;
      for (const arr of list) len += arr.length;
      const pos = new Float32Array(len);
      let o = 0;
      for (const arr of list) {
        pos.set(arr, o);
        o += arr.length;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
      geo.boundsTree = new MeshBVH(geo, { targetLeafSize: 8 });
      const m = new THREE.Mesh(geo);
      m.matrixAutoUpdate = false;
      colliders.push(m);
    }

    this.parts = [];
    this.colliders = [];
    return { meshes, colliders };
  }

  /** Conservative raster of a triangle in chart texel space; marks valid texels, returns count of newly valid. */
  private rasterTri(ch: Chart, tu: number[], tv: number[]): number {
    const minX = Math.max(0, Math.floor(Math.min(tu[0], tu[1], tu[2]) - 1));
    const maxX = Math.min(ch.w - 1, Math.ceil(Math.max(tu[0], tu[1], tu[2]) + 1));
    const minY = Math.max(0, Math.floor(Math.min(tv[0], tv[1], tv[2]) - 1));
    const maxY = Math.min(ch.h - 1, Math.ceil(Math.max(tv[0], tv[1], tv[2]) + 1));
    const area = (tu[1] - tu[0]) * (tv[2] - tv[0]) - (tu[2] - tu[0]) * (tv[1] - tv[0]);
    if (Math.abs(area) < 1e-9) return 0;
    const sign = area > 0 ? 1 : -1;
    const edges = [0, 1, 2].map((i) => {
      const j = (i + 1) % 3;
      const ex = tu[j] - tu[i];
      const ey = tv[j] - tv[i];
      const len = Math.hypot(ex, ey) || 1;
      return { ax: tu[i], ay: tv[i], ex, ey, len };
    });
    let count = 0;
    const tol = 0.71; // half texel diagonal: conservative coverage
    for (let yy = minY; yy <= maxY; yy++) {
      for (let xx = minX; xx <= maxX; xx++) {
        const px = xx + 0.5;
        const py = yy + 0.5;
        let inside = true;
        for (const e of edges) {
          const cross = (e.ex * (py - e.ay) - e.ey * (px - e.ax)) * sign / e.len;
          if (cross < -tol) {
            inside = false;
            break;
          }
        }
        if (!inside) continue;
        const ax = ch.x + xx;
        const ay = ch.y + yy;
        if (!this.atlas.isValid(ax, ay)) {
          this.atlas.setValid(ax, ay);
          count++;
        }
      }
    }
    return count;
  }
}
