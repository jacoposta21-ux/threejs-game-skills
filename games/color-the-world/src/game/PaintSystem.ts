// Applies paint to the world, pays rewards for newly restored area only, tracks district progress.
import * as THREE from 'three';
import type { World } from '../world/World';
import type { PaintObject, Surface } from '../paint/PaintAtlas';
import type { Restorable } from '../paint/Restorables';
import { DISTRICTS, type DistrictId } from '../world/layout';
import { ECONOMY } from '../config/economy';

export interface PaintEvents {
  coins: (amount: number, at: THREE.Vector3, source: 'player' | 'drone' | 'tower' | 'wave') => void;
  surfaceComplete: (s: Surface) => void;
  objectComplete: (o: PaintObject, bonus: number) => void;
  restorableComplete: (r: Restorable) => void;
}

export interface DistrictStats {
  total: number; // weighted m²
  painted: number;
}

const CELL = 16;
const _dirTmp = new THREE.Vector3();

export class PaintSystem {
  readonly districts = {} as Record<DistrictId, DistrictStats>;
  private surfaceGrid = new Map<number, Surface[]>();
  private objectById = new Map<number, PaintObject>();
  /** accumulated coin fractions per source, paid out in whole coins */
  private pending = 0;
  private pendingPos = new THREE.Vector3();
  private pendingSource: 'player' | 'drone' | 'tower' | 'wave' = 'player';
  totalAreaRestored = 0;
  totalCoinsEarned = 0;
  creative = false;
  private source: 'player' | 'drone' | 'tower' | 'wave' = 'player';
  private queryOut: Restorable[] = [];

  constructor(private readonly world: World, private readonly events: PaintEvents) {
    for (const d of DISTRICTS) this.districts[d.id] = { total: 0, painted: 0 };
    for (const s of world.atlas.surfaces) {
      this.districts[s.district].total += s.totalTexels * s.texelArea * s.weight;
      const minX = Math.floor((s.center.x - s.radius) / CELL), maxX = Math.floor((s.center.x + s.radius) / CELL);
      const minZ = Math.floor((s.center.z - s.radius) / CELL), maxZ = Math.floor((s.center.z + s.radius) / CELL);
      for (let x = minX; x <= maxX; x++) for (let z = minZ; z <= maxZ; z++) {
        const k = (x + 256) * 512 + (z + 256);
        const list = this.surfaceGrid.get(k) ?? [];
        list.push(s);
        this.surfaceGrid.set(k, list);
      }
    }
    for (const o of world.atlas.objects) this.objectById.set(o.id, o);
    for (const r of world.restorables.items) this.districts[r.district].total += r.area * r.weight;
    world.atlas.onSurfaceProgress = (s, n) => this.onTexels(s, n);
  }

  recomputeProgress(): void {
    for (const d of DISTRICTS) this.districts[d.id].painted = 0;
    for (const s of this.world.atlas.surfaces) {
      this.districts[s.district].painted += s.paintedTexels * s.texelArea * s.weight;
      s.complete = s.paintedTexels >= s.totalTexels * ECONOMY.surfaceCompleteAt;
    }
    for (const o of this.world.atlas.objects) o.complete = o.surfaces.every((s) => s.complete);
    for (const r of this.world.restorables.items) this.districts[r.district].painted += r.progress * r.area * r.weight;
  }

  districtProgress(id: DistrictId): number {
    const d = this.districts[id];
    return d.total > 0 ? Math.min(1, d.painted / d.total) : 0;
  }

  islandProgress(): number {
    let p = 0;
    for (const d of DISTRICTS) p += this.districtProgress(d.id) * d.weight;
    return p;
  }

  private onTexels(s: Surface, n: number): void {
    const area = n * s.texelArea;
    this.districts[s.district].painted += area * s.weight;
    this.totalAreaRestored += area;
    if (!this.creative) this.pay(area * ECONOMY.coinsPerM2 * s.complexity);
    if (!s.complete && s.paintedTexels >= s.totalTexels * ECONOMY.surfaceCompleteAt) {
      s.complete = true;
      // completion flourish: fill the remaining texels (reentrant: fill triggers onTexels again, already complete)
      this.world.atlas.fillSurface(s);
      this.events.surfaceComplete(s);
      const obj = this.objectById.get(s.objectId);
      if (obj && !obj.complete && obj.surfaces.every((q) => q.complete)) {
        obj.complete = true;
        let value = 0;
        for (const q of obj.surfaces) value += q.totalTexels * q.texelArea * q.complexity;
        const bonus = this.creative ? 0 : Math.round(value * ECONOMY.coinsPerM2 * ECONOMY.objectBonusFraction + ECONOMY.objectBonusFlat);
        if (bonus > 0) this.pay(bonus);
        this.events.objectComplete(obj, bonus);
      }
    }
  }

  private pay(amount: number): void {
    this.pending += amount;
  }

  /** Flush pending coins (call once per frame). */
  flush(): void {
    if (this.pending >= 1) {
      const whole = Math.floor(this.pending);
      this.pending -= whole;
      this.totalCoinsEarned += whole;
      this.events.coins(whole, this.pendingPos, this.pendingSource);
    }
    this.world.restorables.flush();
  }

  setSource(src: 'player' | 'drone' | 'tower' | 'wave', at: THREE.Vector3): void {
    if (this.pending >= 1 && src !== this.pendingSource) this.flush();
    this.source = src;
    this.pendingSource = src;
    this.pendingPos.copy(at);
  }

  /** Paint a restorable prop. Returns newly restored area. */
  paintRestorable(r: Restorable, radius: number, amount: number): number {
    if (r.progress >= 1) return 0;
    const cover = Math.min(1, (Math.PI * radius * radius) / Math.max(0.5, r.area * 0.45));
    const dp = (amount / 255) * cover * 0.85;
    const np = Math.min(1, r.progress + dp);
    const p2 = np > 0.94 ? 1 : np;
    const gained = (p2 - r.progress) * r.area;
    this.world.restorables.setProgress(r, p2);
    this.districts[r.district].painted += gained * r.weight;
    this.totalAreaRestored += gained;
    if (!this.creative) this.pay(gained * ECONOMY.coinsPerM2 * r.complexity * ECONOMY.restorableBonus);
    if (p2 >= 1) this.events.restorableComplete(r);
    return gained;
  }

  /**
   * Stamp paint at a point. If `surface` is given, only that surface is painted (precise tools);
   * otherwise all surfaces/props within radius (splashes, waves).
   */
  stamp(point: THREE.Vector3, radius: number, amount: number, dir: THREE.Vector3 | null, surface: Surface | null, restorable: Restorable | null): number {
    let area = 0;
    const atlas = this.world.atlas;
    if (restorable) return this.paintRestorable(restorable, radius, amount);
    if (surface) {
      area += atlas.stamp(surface, point.x, point.y, point.z, radius, amount, dir).newArea;
      // also bleed onto immediately adjacent surfaces of the same object (corners, trims)
      if (radius > 0.3) {
        const obj = this.objectById.get(surface.objectId);
        if (obj && obj.surfaces.length > 1) {
          for (const s of obj.surfaces) {
            if (s === surface) continue;
            if (s.center.distanceTo(point) > s.radius + radius) continue;
            area += atlas.stamp(s, point.x, point.y, point.z, radius * 0.9, amount * 0.9, dir).newArea;
          }
        }
      }
      return area;
    }
    // area splash
    const minX = Math.floor((point.x - radius) / CELL), maxX = Math.floor((point.x + radius) / CELL);
    const minZ = Math.floor((point.z - radius) / CELL), maxZ = Math.floor((point.z + radius) / CELL);
    const seen = new Set<Surface>();
    for (let x = minX; x <= maxX; x++) for (let z = minZ; z <= maxZ; z++) {
      const list = this.surfaceGrid.get((x + 256) * 512 + (z + 256));
      if (!list) continue;
      for (const s of list) {
        if (seen.has(s)) continue;
        seen.add(s);
        if (s.center.distanceTo(point) > s.radius + radius) continue;
        area += atlas.stamp(s, point.x, point.y, point.z, radius, amount, dir).newArea;
      }
    }
    for (const r of this.world.restorables.querySphere(point, radius, this.queryOut)) {
      const d = r.center.distanceTo(point);
      const f = Math.max(0.2, 1 - d / (radius + r.radius));
      area += this.paintRestorable(r, radius, amount * f * 1.5);
    }
    return area;
  }

  /** Fill everything of a district beyond `fraction` of the sorted distance list (tower wave helper). */
  surfacesOf(id: DistrictId): Surface[] {
    return this.world.atlas.surfaces.filter((s) => s.district === id);
  }

  restorablesOf(id: DistrictId): Restorable[] {
    return this.world.restorables.items.filter((r) => r.district === id);
  }

  direction(from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3 {
    return _dirTmp.subVectors(to, from).normalize();
  }

  get currentSource(): string {
    return this.source;
  }
}
