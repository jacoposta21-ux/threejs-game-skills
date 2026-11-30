// Simplified restoration for small/instanced/moving objects: each instance has a 0..1 progress
// that reveals colour bottom-up. Raycast proxies live in a uniform spatial hash.
import * as THREE from 'three';
import type { DistrictId } from '../world/layout';
import { createRestorableMaterial } from './PaintMaterial';

export interface PartSpec {
  geometry: THREE.BufferGeometry;
  matrix?: THREE.Matrix4;
  color: THREE.ColorRepresentation;
}

/** Merge parts into one non-indexed geometry carrying a per-vertex restored colour (aCol). */
export function composeGeometry(parts: PartSpec[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const c = new THREE.Color();
  const v = new THREE.Vector3();
  for (const part of parts) {
    const g = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry;
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    c.set(part.color);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      if (part.matrix) v.applyMatrix4(part.matrix);
      positions.push(v.x, v.y, v.z);
      colors.push(c.r, c.g, c.b);
    }
    if (g !== part.geometry) g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aCol', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

export interface Restorable {
  id: number;
  kind: RestorableKind;
  index: number;
  district: DistrictId;
  area: number; // m² equivalent for rewards/progress
  complexity: number;
  progress: number;
  center: THREE.Vector3;
  radius: number;
  dynamic: boolean;
  /** for dynamic: object that owns transform */
  name: string;
  weight: number;
}

export class RestorableKind {
  readonly mesh: THREE.InstancedMesh;
  readonly restoreAttr: THREE.InstancedBufferAttribute;
  readonly tintAttr: THREE.InstancedBufferAttribute;
  count = 0;
  readonly localRadius: number;
  readonly localCenter: THREE.Vector3;

  constructor(
    readonly name: string,
    geometry: THREE.BufferGeometry,
    readonly capacity: number,
    opts: { wind?: number; castShadow?: boolean; roughness?: number } = {},
  ) {
    geometry.computeBoundingBox();
    const bb = geometry.boundingBox!;
    const mat = createRestorableMaterial(bb.min.y, bb.max.y, { wind: opts.wind, roughness: opts.roughness });
    this.restoreAttr = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
    this.restoreAttr.setUsage(THREE.DynamicDrawUsage);
    this.tintAttr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3).fill(1), 3);
    geometry.setAttribute('aRestore', this.restoreAttr);
    geometry.setAttribute('aTint', this.tintAttr);
    this.mesh = new THREE.InstancedMesh(geometry, mat, capacity);
    this.mesh.count = 0;
    this.mesh.castShadow = opts.castShadow ?? true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = true;
    this.localCenter = bb.getCenter(new THREE.Vector3());
    this.localRadius = bb.getSize(new THREE.Vector3()).length() / 2;
    this.mesh.name = `restorable:${name}`;
  }
}

const CELL = 8;

export class RestorableRegistry {
  readonly kinds: RestorableKind[] = [];
  readonly items: Restorable[] = [];
  private grid = new Map<number, Restorable[]>();
  readonly dynamicItems: Restorable[] = [];
  private dynamicMeshes = new Map<Restorable, THREE.Object3D>();
  private dirtyKinds = new Set<RestorableKind>();

  kind(name: string, geometry: THREE.BufferGeometry, capacity: number, opts?: { wind?: number; castShadow?: boolean; roughness?: number }): RestorableKind {
    const k = new RestorableKind(name, geometry, capacity, opts);
    this.kinds.push(k);
    return k;
  }

  add(
    kind: RestorableKind,
    matrix: THREE.Matrix4,
    district: DistrictId,
    opts: { area?: number; complexity?: number; tint?: THREE.Color; name?: string; weight?: number } = {},
  ): Restorable {
    if (kind.count >= kind.capacity) throw new Error(`Restorable kind ${kind.name} over capacity`);
    const index = kind.count++;
    kind.mesh.setMatrixAt(index, matrix);
    kind.mesh.count = kind.count;
    if (opts.tint) kind.tintAttr.setXYZ(index, opts.tint.r, opts.tint.g, opts.tint.b);
    const scale = new THREE.Vector3().setFromMatrixScale(matrix);
    const center = kind.localCenter.clone().applyMatrix4(matrix);
    const radius = kind.localRadius * Math.max(scale.x, scale.y, scale.z) * 0.8;
    const area = opts.area ?? Math.max(0.5, radius * radius * 3.2);
    const r: Restorable = {
      id: this.items.length,
      kind,
      index,
      district,
      area,
      complexity: opts.complexity ?? 1.2,
      progress: 0,
      center,
      radius,
      dynamic: false,
      name: opts.name ?? kind.name,
      weight: opts.weight ?? 1,
    };
    this.items.push(r);
    this.insertGrid(r);
    return r;
  }

  /** A single moving restorable object (car, boat, blades). Returns the instanced mesh to animate. */
  addDynamic(
    name: string,
    geometry: THREE.BufferGeometry,
    district: DistrictId,
    opts: { area?: number; complexity?: number; weight?: number } = {},
  ): { item: Restorable; object: THREE.InstancedMesh } {
    const kind = this.kind(name, geometry, 1);
    kind.mesh.setMatrixAt(0, new THREE.Matrix4());
    kind.count = 1;
    kind.mesh.count = 1;
    const r: Restorable = {
      id: this.items.length,
      kind,
      index: 0,
      district,
      area: opts.area ?? Math.max(1, kind.localRadius * kind.localRadius * 3),
      complexity: opts.complexity ?? 1.3,
      progress: 0,
      center: new THREE.Vector3(),
      radius: kind.localRadius * 0.85,
      dynamic: true,
      name,
      weight: opts.weight ?? 1,
    };
    this.items.push(r);
    this.dynamicItems.push(r);
    this.dynamicMeshes.set(r, kind.mesh);
    return { item: r, object: kind.mesh };
  }

  private insertGrid(r: Restorable): void {
    const minX = Math.floor((r.center.x - r.radius) / CELL);
    const maxX = Math.floor((r.center.x + r.radius) / CELL);
    const minZ = Math.floor((r.center.z - r.radius) / CELL);
    const maxZ = Math.floor((r.center.z + r.radius) / CELL);
    for (let x = minX; x <= maxX; x++) {
      for (let z = minZ; z <= maxZ; z++) {
        const key = (x + 512) * 1024 + (z + 512);
        let list = this.grid.get(key);
        if (!list) {
          list = [];
          this.grid.set(key, list);
        }
        list.push(r);
      }
    }
  }

  /** Update proxy centres of moving items from their meshes. */
  syncDynamic(): void {
    for (const r of this.dynamicItems) {
      const obj = this.dynamicMeshes.get(r)!;
      r.center.copy(r.kind.localCenter).applyMatrix4(obj.matrixWorld);
    }
  }

  setProgress(r: Restorable, p: number): void {
    r.progress = p;
    r.kind.restoreAttr.setX(r.index, p);
    this.dirtyKinds.add(r.kind);
  }

  flush(): void {
    for (const k of this.dirtyKinds) k.restoreAttr.needsUpdate = true;
    this.dirtyKinds.clear();
  }

  /** Ray vs sphere proxies using a DDA walk through the hash grid. */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): { item: Restorable; dist: number } | null {
    let best: Restorable | null = null;
    let bestT = maxDist;
    const seen = new Set<number>();
    const test = (r: Restorable) => {
      if (seen.has(r.id)) return;
      seen.add(r.id);
      const ox = origin.x - r.center.x;
      const oy = origin.y - r.center.y;
      const oz = origin.z - r.center.z;
      const bq = ox * dir.x + oy * dir.y + oz * dir.z;
      const cq = ox * ox + oy * oy + oz * oz - r.radius * r.radius;
      const disc = bq * bq - cq;
      if (disc < 0) return;
      const sq = Math.sqrt(disc);
      let t = -bq - sq;
      if (t < 0) t = -bq + sq;
      if (t >= 0 && t < bestT) {
        bestT = t;
        best = r;
      }
    };
    for (const r of this.dynamicItems) test(r);
    // grid walk
    const step = CELL * 0.5;
    const steps = Math.ceil(maxDist / step) + 1;
    let lastKey = -1;
    for (let i = 0; i <= steps; i++) {
      const t = Math.min(maxDist, i * step);
      if (t > bestT + CELL) break;
      const px = origin.x + dir.x * t;
      const pz = origin.z + dir.z * t;
      const cx = Math.floor(px / CELL);
      const cz = Math.floor(pz / CELL);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const key = (cx + ox + 512) * 1024 + (cz + oz + 512);
          if (key === lastKey) continue;
          const list = this.grid.get(key);
          if (list) for (const r of list) test(r);
        }
      }
      lastKey = (cx + 512) * 1024 + (cz + 512);
    }
    return best ? { item: best, dist: bestT } : null;
  }

  /** All items whose proxy intersects a sphere. */
  querySphere(center: THREE.Vector3, radius: number, out: Restorable[]): Restorable[] {
    out.length = 0;
    const seen = new Set<number>();
    const minX = Math.floor((center.x - radius) / CELL);
    const maxX = Math.floor((center.x + radius) / CELL);
    const minZ = Math.floor((center.z - radius) / CELL);
    const maxZ = Math.floor((center.z + radius) / CELL);
    for (let x = minX; x <= maxX; x++) {
      for (let z = minZ; z <= maxZ; z++) {
        const list = this.grid.get((x + 512) * 1024 + (z + 512));
        if (!list) continue;
        for (const r of list) {
          if (seen.has(r.id)) continue;
          seen.add(r.id);
          if (r.center.distanceTo(center) < radius + r.radius) out.push(r);
        }
      }
    }
    for (const r of this.dynamicItems) if (!seen.has(r.id) && r.center.distanceTo(center) < radius + r.radius) out.push(r);
    return out;
  }
}
