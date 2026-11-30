// Pooled paint projectiles (paintballs, cannon shells) with gravity and swept raycasts.
import * as THREE from 'three';
import type { World, PaintHit } from '../world/World';

export interface Projectile {
  alive: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  radius: number; // splash radius
  amount: number;
  color: THREE.Color;
  size: number;
  kind: 'ball' | 'shell';
}

export class Projectiles {
  readonly mesh: THREE.InstancedMesh;
  private pool: Projectile[] = [];
  onImpact: ((p: Projectile, hit: PaintHit) => void) | null = null;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private dir = new THREE.Vector3();

  constructor(private readonly world: World, capacity = 64) {
    const geo = new THREE.IcosahedronGeometry(1, 1);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.25, metalness: 0.0, emissive: '#222222' });
    this.mesh = new THREE.InstancedMesh(geo, mat, capacity);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.castShadow = true;
    for (let i = 0; i < capacity; i++) {
      this.pool.push({ alive: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), age: 0, radius: 1, amount: 255, color: new THREE.Color(), size: 0.15, kind: 'ball' });
    }
  }

  fire(pos: THREE.Vector3, vel: THREE.Vector3, radius: number, amount: number, color: THREE.ColorRepresentation, kind: 'ball' | 'shell'): boolean {
    const p = this.pool.find((q) => !q.alive);
    if (!p) return false;
    p.alive = true;
    p.pos.copy(pos);
    p.vel.copy(vel);
    p.age = 0;
    p.radius = radius;
    p.amount = amount;
    p.color.set(color);
    p.kind = kind;
    p.size = kind === 'shell' ? 0.45 : 0.16;
    return true;
  }

  get activeCount(): number {
    let n = 0;
    for (const p of this.pool) if (p.alive) n++;
    return n;
  }

  update(dt: number): void {
    let n = 0;
    for (const p of this.pool) {
      if (!p.alive) continue;
      p.age += dt;
      const g = p.kind === 'shell' ? 11 : 7;
      p.vel.y -= g * dt;
      const step = p.vel.length() * dt;
      this.dir.copy(p.vel).normalize();
      const hit = this.world.raycastPaint(p.pos, this.dir, step + 0.05);
      if (hit) {
        p.alive = false;
        this.onImpact?.(p, hit);
        continue;
      }
      p.pos.addScaledVector(p.vel, dt);
      if (p.age > 6 || p.pos.y < -5) {
        p.alive = false;
        continue;
      }
      this.s.setScalar(p.size);
      this.m.compose(p.pos, this.q, this.s);
      this.mesh.setMatrixAt(n, this.m);
      this.mesh.setColorAt(n, p.color);
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
