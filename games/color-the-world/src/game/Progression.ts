// Chromatic Towers, district milestones, Color Crystals and achievements.
import * as THREE from 'three';
import type { World } from '../world/World';
import type { PaintSystem } from './PaintSystem';
import type { TowerModel } from '../world/towers';
import { CRYSTALS, DISTRICTS, DISTRICT_BY_ID, type DistrictId } from '../world/layout';
import { ECONOMY } from '../config/economy';
import type { GameState } from './State';

export interface TowerRun {
  tower: TowerModel;
  t: number;
  duration: number;
  surfaces: { s: import('../paint/PaintAtlas').Surface; d: number }[];
  rests: { r: import('../paint/Restorables').Restorable; d: number }[];
  maxD: number;
  done: boolean;
  ring: THREE.Mesh;
}

export class Towers {
  run: TowerRun | null = null;
  private ringMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false, fog: false });

  constructor(private readonly world: World, private readonly paint: PaintSystem, private readonly scene: THREE.Scene) {}

  ready(state: GameState, id: DistrictId): boolean {
    return !state.towers[id] && this.paint.districtProgress(id) >= ECONOMY.towerUnlockAt;
  }

  /** Visual state: dormant grey, ready beacon, active colour + glowing core. */
  updateVisuals(state: GameState, t: number): void {
    for (const tw of this.world.towers) {
      const active = !!state.towers[tw.district];
      const ready = this.ready(state, tw.district);
      tw.beacon.visible = ready;
      if (ready) (tw.beacon.material as THREE.MeshBasicMaterial).opacity = 0.22 + Math.sin(t * 3) * 0.1;
      const core = tw.core.material as THREE.MeshStandardMaterial;
      tw.core.rotation.y = t * (active ? 1.2 : 0.2);
      tw.core.position.y = tw.height + 1.5 + Math.sin(t * 1.5) * (active ? 0.4 : 0.1);
      if (active) {
        core.color.setHSL((t * 0.08) % 1, 0.7, 0.6);
        core.emissive.copy(core.color);
        core.emissiveIntensity = 0.9;
        if (tw.kind.restoreAttr.getX(0) < 1 && !this.run) {
          tw.kind.restoreAttr.setX(0, 1);
          tw.kind.restoreAttr.needsUpdate = true;
        }
      } else if (!this.run || this.run.tower !== tw) {
        core.color.set(ready ? '#d8c890' : '#9a9a9a');
        core.emissive.set(ready ? '#ffd166' : '#000000');
        core.emissiveIntensity = ready ? 0.4 + Math.sin(t * 4) * 0.3 : 0;
        tw.kind.restoreAttr.setX(0, 0);
        tw.kind.restoreAttr.needsUpdate = true;
      }
    }
  }

  start(state: GameState, id: DistrictId): TowerRun | null {
    if (this.run || !this.ready(state, id)) return null;
    const tower = this.world.towers.find((t) => t.district === id)!;
    const surfaces = this.paint.surfacesOf(id).filter((s) => !s.complete).map((s) => ({ s, d: s.center.distanceTo(tower.pos) }));
    const rests = this.paint.restorablesOf(id).filter((r) => r.progress < 1).map((r) => ({ r, d: r.center.distanceTo(tower.pos) }));
    surfaces.sort((a, b) => a.d - b.d);
    rests.sort((a, b) => a.d - b.d);
    let maxD = 10;
    for (const s of surfaces) maxD = Math.max(maxD, s.d);
    for (const r of rests) maxD = Math.max(maxD, r.d);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.6, 6, 64), this.ringMat.clone());
    ring.rotation.x = Math.PI / 2;
    ring.position.copy(tower.pos).add(new THREE.Vector3(0, 2, 0));
    this.scene.add(ring);
    this.run = { tower, t: 0, duration: 6.5, surfaces, rests, maxD, done: false, ring };
    return this.run;
  }

  /** Advances the activation wave. Returns true on the frame it finishes. */
  update(dt: number, state: GameState): boolean {
    const r = this.run;
    if (!r) return false;
    r.t += dt;
    const wave = Math.max(0, (r.t - 1.5) / (r.duration - 2.5));
    const radius = Math.min(1, wave) * (r.maxD + 5);
    const tw = r.tower;
    tw.kind.restoreAttr.setX(0, Math.min(1, r.t / 1.6));
    tw.kind.restoreAttr.needsUpdate = true;
    const core = tw.core.material as THREE.MeshStandardMaterial;
    core.color.setHSL((r.t * 0.3) % 1, 0.8, 0.6);
    core.emissive.copy(core.color);
    core.emissiveIntensity = 1.5;
    this.paint.setSource('tower', tw.pos);
    let budget = 40; // surfaces per frame keeps the frame time bounded
    while (r.surfaces.length && r.surfaces[0].d <= radius && budget-- > 0) {
      const { s } = r.surfaces.shift()!;
      if (!s.complete) {
        this.world.atlas.fillSurface(s);
      }
    }
    while (r.rests.length && r.rests[0].d <= radius) {
      const { r: item } = r.rests.shift()!;
      this.paint.paintRestorable(item, 99, 255 * 40);
    }
    r.ring.scale.setScalar(Math.max(0.01, radius));
    (r.ring.material as THREE.MeshBasicMaterial).color.setHSL((r.t * 0.25) % 1, 0.8, 0.7);
    (r.ring.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - Math.min(1, wave) * 0.6);
    if (r.t >= r.duration && r.surfaces.length === 0 && r.rests.length === 0) {
      state.towers[tw.district] = true;
      this.scene.remove(r.ring);
      r.ring.geometry.dispose();
      this.run = null;
      return true;
    }
    return false;
  }

  reward(id: DistrictId): number {
    return Math.round(DISTRICT_BY_ID[id].weight * ECONOMY.towerRewardPerWeight);
  }
}

export class Crystals {
  readonly mesh: THREE.InstancedMesh;
  private positions: THREE.Vector3[] = [];

  constructor(world: World) {
    const geo = new THREE.OctahedronGeometry(0.45, 0);
    geo.scale(1, 1.6, 1);
    const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#88ccff', emissiveIntensity: 0.9, roughness: 0.1, metalness: 0.3, flatShading: true });
    this.mesh = new THREE.InstancedMesh(geo, mat, CRYSTALS.length);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CRYSTALS.length * 3), 3);
    this.mesh.frustumCulled = false;
    CRYSTALS.forEach((c, i) => {
      const y = world.groundHeight(c.x, c.z) + (c.y ?? 0) + 1.1;
      this.positions.push(new THREE.Vector3(c.x, y, c.z));
      this.mesh.setColorAt(i, new THREE.Color().setHSL(i / CRYSTALS.length, 0.8, 0.65));
    });
  }

  position(i: number): THREE.Vector3 {
    return this.positions[i];
  }

  update(t: number, state: GameState): void {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    for (let i = 0; i < this.positions.length; i++) {
      const got = state.crystals.includes(i);
      const p = this.positions[i];
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t * 1.5 + i);
      m.compose(new THREE.Vector3(p.x, p.y + Math.sin(t * 2 + i) * 0.15, p.z), q, new THREE.Vector3().setScalar(got ? 0 : 1));
      this.mesh.setMatrixAt(i, m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Index of a crystal within pickup range, or -1. */
  check(player: THREE.Vector3, state: GameState): number {
    for (let i = 0; i < this.positions.length; i++) {
      if (state.crystals.includes(i)) continue;
      const p = this.positions[i];
      if (Math.hypot(p.x - player.x, p.z - player.z) < 1.6 && Math.abs(p.y - (player.y + 1)) < 2.2) return i;
    }
    return -1;
  }

  nearest(player: THREE.Vector3, state: GameState): { i: number; d: number } {
    let best = -1, bd = Infinity;
    for (let i = 0; i < this.positions.length; i++) {
      if (state.crystals.includes(i)) continue;
      const d = this.positions[i].distanceTo(player);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return { i: best, d: bd };
  }
}

export interface AchievementDef {
  id: string;
  name: string;
  desc: string;
  test: (s: GameState, p: PaintSystem) => boolean;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first-stroke', name: 'First Stroke', desc: 'Restore your first patch of colour.', test: (_s, p) => p.totalAreaRestored > 0.5 },
  { id: 'first-object', name: 'Good as New', desc: 'Fully restore an object.', test: (s) => s.stats.objects >= 1 },
  { id: 'objects-50', name: 'Restorer', desc: 'Fully restore 50 objects.', test: (s) => s.stats.objects >= 50 },
  { id: 'objects-250', name: 'Master Restorer', desc: 'Fully restore 250 objects.', test: (s) => s.stats.objects >= 250 },
  { id: 'roller', name: 'Rolling Along', desc: 'Buy the Paint Roller.', test: (s) => s.tools.includes('roller') },
  { id: 'arsenal', name: 'Full Palette', desc: 'Own every tool.', test: (s) => s.tools.length >= 8 },
  { id: 'village-50', name: 'Signs of Life', desc: 'Restore half of Central Village.', test: (_s, p) => p.districtProgress('village') >= 0.5 },
  { id: 'tower-1', name: 'Chromatic Spark', desc: 'Activate a Chromatic Tower.', test: (s) => Object.values(s.towers).some(Boolean) },
  { id: 'tower-7', name: 'Prism Keeper', desc: 'Activate all seven towers.', test: (s) => Object.values(s.towers).filter(Boolean).length >= 7 },
  { id: 'crystal-1', name: 'Shiny!', desc: 'Find a Color Crystal.', test: (s) => s.crystals.length >= 1 },
  { id: 'crystal-15', name: 'Crystal Hunter', desc: 'Find 15 Color Crystals.', test: (s) => s.crystals.length >= 15 },
  { id: 'crystal-30', name: 'Every Facet', desc: 'Find all 30 Color Crystals.', test: (s) => s.crystals.length >= 30 },
  { id: 'summit', name: 'On Top of the World', desc: 'Reach the summit of Mount Prism.', test: () => false },
  { id: 'explorer', name: 'Island Explorer', desc: 'Visit all seven districts.', test: () => false },
  { id: 'drone', name: 'Automation', desc: 'Deploy your first drone.', test: (s) => s.drones.count >= 1 },
  { id: 'wealthy', name: 'Colourful Fortune', desc: 'Earn 100,000 Color Coins in total.', test: (s) => s.stats.coinsEarned >= 100000 },
  { id: 'complete', name: 'Chromatic Island', desc: 'Restore the entire island.', test: (s) => s.completed },
];

export function districtNames(): Record<DistrictId, string> {
  return Object.fromEntries(DISTRICTS.map((d) => [d.id, d.name])) as Record<DistrictId, string>;
}
