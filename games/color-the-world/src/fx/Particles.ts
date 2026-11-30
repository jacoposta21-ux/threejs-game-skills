// Pooled paint particles (splashes, drips, sparkles) rendered as one InstancedMesh.
import * as THREE from 'three';

interface P {
  alive: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  size: number;
  color: THREE.Color;
  gravity: number;
}

export class Particles {
  readonly mesh: THREE.InstancedMesh;
  private pool: P[] = [];
  private cursor = 0;
  limit: number;
  active = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();

  constructor(capacity = 900) {
    const geo = new THREE.IcosahedronGeometry(1, 0);
    const mat = new THREE.MeshBasicMaterial({ toneMapped: false });
    this.mesh = new THREE.InstancedMesh(geo, mat, capacity);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.limit = capacity;
    for (let i = 0; i < capacity; i++) {
      this.pool.push({ alive: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0, maxLife: 1, size: 0.1, color: new THREE.Color(), gravity: 9 });
    }
  }

  emit(pos: THREE.Vector3, vel: THREE.Vector3, color: THREE.ColorRepresentation, size: number, life: number, gravity = 9): void {
    for (let tries = 0; tries < this.pool.length; tries++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % Math.min(this.limit, this.pool.length);
      const p = this.pool[i];
      if (p.alive && tries < 8) continue;
      p.alive = true;
      p.pos.copy(pos);
      p.vel.copy(vel);
      p.life = life;
      p.maxLife = life;
      p.size = size;
      p.color.set(color);
      p.gravity = gravity;
      return;
    }
  }

  burst(pos: THREE.Vector3, normal: THREE.Vector3, color: THREE.ColorRepresentation, count: number, speed: number, size = 0.08, rand: () => number = Math.random): void {
    const v = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      v.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize().multiplyScalar(speed * (0.4 + rand() * 0.8));
      v.addScaledVector(normal, speed * 0.7);
      this.emit(pos, v, color, size * (0.6 + rand() * 0.8), 0.45 + rand() * 0.5);
    }
  }

  update(dt: number): void {
    let n = 0;
    const max = Math.min(this.limit, this.pool.length);
    for (let i = 0; i < max; i++) {
      const p = this.pool[i];
      if (!p.alive) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.alive = false;
        continue;
      }
      p.vel.y -= p.gravity * dt;
      p.vel.multiplyScalar(1 - dt * 1.2);
      p.pos.addScaledVector(p.vel, dt);
      const k = p.life / p.maxLife;
      const sz = p.size * (k < 0.3 ? k / 0.3 : 1);
      this.s.set(sz, sz, sz);
      this.m.compose(p.pos, this.q, this.s);
      this.mesh.setMatrixAt(n, this.m);
      this.mesh.setColorAt(n, p.color);
      n++;
    }
    this.mesh.count = n;
    this.active = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
