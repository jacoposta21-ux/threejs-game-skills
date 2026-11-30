// One shared R8 mask atlas for every large paintable surface on the island.
// Surfaces are unwrapped into planar charts (see Builder) that live in this atlas.
// Stamps are world-space spheres projected into every chart of the hit surface, so
// colour wraps around corners and never leaks into unrelated objects.
import * as THREE from 'three';
import type { DistrictId } from '../world/layout';

export const ATLAS_SIZE = 4096;
/** Mask value at which a texel counts as restored (and pays out). */
export const RESTORED_THRESHOLD = 150;

export interface Chart {
  x: number; // atlas rect including padding
  y: number;
  w: number;
  h: number;
  pad: number;
  density: number; // texels per metre
  planarY: boolean;
  ux: number; uy: number; uz: number;
  vx: number; vy: number; vz: number;
  nx: number; ny: number; nz: number;
  offset: number; // plane offset along n
  minU: number;
  minV: number;
}

export interface Surface {
  id: number;
  objectId: number;
  district: DistrictId;
  name: string;
  charts: Chart[];
  totalTexels: number;
  paintedTexels: number;
  /** m² per texel (1/density²) */
  texelArea: number;
  complexity: number;
  /** progress weight multiplier (terrain counts less than buildings) */
  weight: number;
  center: THREE.Vector3;
  radius: number;
  complete: boolean;
}

export interface PaintObject {
  id: number;
  name: string;
  kind: string;
  district: DistrictId;
  surfaces: Surface[];
  center: THREE.Vector3;
  complete: boolean;
}

export interface StampResult {
  newTexels: number;
  newArea: number;
  touched: boolean;
}

const tmpResult: StampResult = { newTexels: 0, newArea: 0, touched: false };

export class PaintAtlas {
  readonly data = new Uint8Array(ATLAS_SIZE * ATLAS_SIZE);
  readonly valid = new Uint8Array((ATLAS_SIZE * ATLAS_SIZE) >> 3);
  readonly texture: THREE.DataTexture;
  readonly surfaces: Surface[] = [];
  readonly objects: PaintObject[] = [];
  private dirty: { x0: number; y0: number; x1: number; y1: number }[] = [];
  /** called for every texel threshold crossing batch */
  onSurfaceProgress: ((s: Surface, newTexels: number) => void) | null = null;
  usedTexels = 0;

  constructor() {
    this.texture = new THREE.DataTexture(this.data, ATLAS_SIZE, ATLAS_SIZE, THREE.RedFormat, THREE.UnsignedByteType);
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;
    this.texture.unpackAlignment = 1;
    this.texture.needsUpdate = true;
  }

  isValid(x: number, y: number): boolean {
    const i = y * ATLAS_SIZE + x;
    return (this.valid[i >> 3] & (1 << (i & 7))) !== 0;
  }

  setValid(x: number, y: number): void {
    const i = y * ATLAS_SIZE + x;
    this.valid[i >> 3] |= 1 << (i & 7);
  }

  markDirty(x0: number, y0: number, x1: number, y1: number): void {
    // merge with an overlapping rect when possible to keep uploads few
    for (const r of this.dirty) {
      if (x0 <= r.x1 + 8 && x1 >= r.x0 - 8 && y0 <= r.y1 + 8 && y1 >= r.y0 - 8) {
        r.x0 = Math.min(r.x0, x0);
        r.y0 = Math.min(r.y0, y0);
        r.x1 = Math.max(r.x1, x1);
        r.y1 = Math.max(r.y1, y1);
        return;
      }
    }
    this.dirty.push({ x0, y0, x1, y1 });
  }

  /** Upload dirty rects with texSubImage2D (three's updateRanges only supports RGBA rows). */
  upload(renderer: THREE.WebGLRenderer): number {
    if (this.dirty.length === 0) return 0;
    const props = renderer.properties.get(this.texture) as { __webglTexture?: WebGLTexture };
    if (!props.__webglTexture) {
      this.dirty.length = 0;
      this.texture.needsUpdate = true;
      return 0;
    }
    const gl = renderer.getContext() as WebGL2RenderingContext;
    renderer.state.activeTexture(gl.TEXTURE0 + 15);
    renderer.state.bindTexture(gl.TEXTURE_2D, props.__webglTexture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, ATLAS_SIZE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    let bytes = 0;
    for (const r of this.dirty) {
      const w = r.x1 - r.x0 + 1;
      const h = r.y1 - r.y0 + 1;
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, r.x0);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, r.y0);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, r.x0, r.y0, w, h, gl.RED, gl.UNSIGNED_BYTE, this.data);
      bytes += w * h;
    }
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    renderer.state.bindTexture(gl.TEXTURE_2D, null as unknown as WebGLTexture);
    this.dirty.length = 0;
    return bytes;
  }

  /**
   * Soft spherical stamp in world space onto one surface.
   * `amount` is mask units added at the centre (0..255). `facing` = paint direction (for orientation test) or null.
   */
  stamp(
    surface: Surface,
    px: number, py: number, pz: number,
    radius: number,
    amount: number,
    dir: THREE.Vector3 | null,
    out: StampResult = tmpResult,
  ): StampResult {
    out.newTexels = 0;
    out.newArea = 0;
    out.touched = false;
    if (surface.complete && surface.paintedTexels >= surface.totalTexels) return out;
    const data = this.data;
    let newTexels = 0;
    for (const c of surface.charts) {
      let rr = radius;
      if (!c.planarY) {
        const d = px * c.nx + py * c.ny + pz * c.nz - c.offset;
        if (d > radius || d < -radius * 0.6) continue;
        // orientation: surfaces facing away from the paint direction are skipped
        if (dir && dir.x * c.nx + dir.y * c.ny + dir.z * c.nz > 0.15) continue;
        rr = Math.sqrt(Math.max(0, radius * radius - d * d));
        if (rr < 0.02) continue;
      }
      const tu = (px * c.ux + py * c.uy + pz * c.uz - c.minU) * c.density + c.pad;
      const tv = (px * c.vx + py * c.vy + pz * c.vz - c.minV) * c.density + c.pad;
      const rt = rr * c.density;
      const x0 = Math.max(0, Math.floor(tu - rt));
      const x1 = Math.min(c.w - 1, Math.ceil(tu + rt));
      const y0 = Math.max(0, Math.floor(tv - rt));
      const y1 = Math.min(c.h - 1, Math.ceil(tv + rt));
      if (x0 > x1 || y0 > y1) continue;
      out.touched = true;
      const inv = 1 / Math.max(rt, 0.5);
      for (let y = y0; y <= y1; y++) {
        const ay = c.y + y;
        const row = ay * ATLAS_SIZE;
        const dy = (y + 0.5 - tv) * inv;
        for (let x = x0; x <= x1; x++) {
          const dx = (x + 0.5 - tu) * inv;
          let dist = dx * dx + dy * dy;
          if (dist >= 1) continue;
          dist = Math.sqrt(dist);
          const ax = c.x + x;
          // organic edge: hash jitter
          const hsh = (((ax * 73856093) ^ (ay * 19349663)) >>> 0) % 1000 / 1000;
          const edge = 1 - dist * (0.85 + hsh * 0.3);
          if (edge <= 0) continue;
          const f = edge > 0.35 ? 1 : edge / 0.35;
          const idx = row + ax;
          const old = data[idx];
          if (old === 255) continue;
          const nv = Math.min(255, old + amount * f);
          data[idx] = nv;
          if (old < RESTORED_THRESHOLD && nv >= RESTORED_THRESHOLD && (this.valid[idx >> 3] & (1 << (idx & 7)))) newTexels++;
        }
      }
      this.markDirty(c.x + x0, c.y + y0, c.x + x1, c.y + y1);
    }
    if (newTexels > 0) {
      surface.paintedTexels += newTexels;
      out.newTexels = newTexels;
      out.newArea = newTexels * surface.texelArea;
      this.onSurfaceProgress?.(surface, newTexels);
    }
    return out;
  }

  /** Fill a fraction of a surface's remaining charts (used for completion flourish / tower waves). */
  fillSurface(surface: Surface): number {
    let newTexels = 0;
    const data = this.data;
    for (const c of surface.charts) {
      for (let y = 0; y < c.h; y++) {
        const row = (c.y + y) * ATLAS_SIZE;
        for (let x = 0; x < c.w; x++) {
          const idx = row + c.x + x;
          const old = data[idx];
          if (old === 255) continue;
          data[idx] = 255;
          if (old < RESTORED_THRESHOLD && (this.valid[idx >> 3] & (1 << (idx & 7)))) newTexels++;
        }
      }
      this.markDirty(c.x, c.y, c.x + c.w - 1, c.y + c.h - 1);
    }
    if (newTexels > 0) {
      surface.paintedTexels += newTexels;
      this.onSurfaceProgress?.(surface, newTexels);
    }
    return newTexels;
  }

  /** Clear everything (new game). */
  clearAll(): void {
    this.data.fill(0);
    for (const s of this.surfaces) {
      s.paintedTexels = 0;
      s.complete = false;
    }
    for (const o of this.objects) o.complete = false;
    this.dirty.length = 0;
    this.texture.needsUpdate = true;
  }

  /** Recount painted texels for every surface after loading a mask. */
  recount(): void {
    const data = this.data;
    for (const s of this.surfaces) {
      let n = 0;
      for (const c of s.charts) {
        for (let y = 0; y < c.h; y++) {
          const row = (c.y + y) * ATLAS_SIZE;
          for (let x = 0; x < c.w; x++) {
            const idx = row + c.x + x;
            if (data[idx] >= RESTORED_THRESHOLD && (this.valid[idx >> 3] & (1 << (idx & 7)))) n++;
          }
        }
      }
      s.paintedTexels = n;
    }
    this.texture.needsUpdate = true;
  }

  /** World position of a random unrestored valid texel on a surface (for drones). */
  findUnpaintedPoint(surface: Surface, rand: () => number, out: THREE.Vector3, normal: THREE.Vector3): boolean {
    for (let attempt = 0; attempt < 24; attempt++) {
      const c = surface.charts[Math.floor(rand() * surface.charts.length)];
      if (!c) return false;
      const x = Math.floor(rand() * c.w);
      const y = Math.floor(rand() * c.h);
      const ax = c.x + x;
      const ay = c.y + y;
      const idx = ay * ATLAS_SIZE + ax;
      if (!(this.valid[idx >> 3] & (1 << (idx & 7)))) continue;
      if (this.data[idx] >= RESTORED_THRESHOLD) continue;
      const u = (x + 0.5 - c.pad) / c.density + c.minU;
      const v = (y + 0.5 - c.pad) / c.density + c.minV;
      if (c.planarY) {
        out.set(u, surface.center.y, v);
        normal.set(0, 1, 0);
      } else {
        out.set(
          c.ux * u + c.vx * v + c.nx * c.offset,
          c.uy * u + c.vy * v + c.ny * c.offset,
          c.uz * u + c.vz * v + c.nz * c.offset,
        );
        normal.set(c.nx, c.ny, c.nz);
      }
      return true;
    }
    return false;
  }

  memoryBytes(): number {
    return this.data.byteLength + this.valid.byteLength;
  }
}
