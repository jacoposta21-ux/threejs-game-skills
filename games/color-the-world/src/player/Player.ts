// First-person capsule controller: acceleration, gravity, jump, slopes, step-up, BVH collision.
import * as THREE from 'three';
import type { MeshBVH, ExtendedTriangle } from 'three-mesh-bvh';
import type { World } from '../world/World';
import { inlandDistance } from '../world/terrain';

const RADIUS = 0.38;
const HEIGHT = 1.75;
const EYE = 1.62;
const STEP = 0.55;

const _seg = new THREE.Line3();
const _box = new THREE.Box3();
const _triPoint = new THREE.Vector3();
const _capPoint = new THREE.Vector3();
const _dir = new THREE.Vector3();

export class Player {
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  grounded = false;
  walkSpeed = 5.2;
  sprintSpeed = 8.2;
  sprinting = false;
  bob = 0;
  private lastSafe = new THREE.Vector3();
  distanceWalked = 0;

  constructor(private readonly world: World) {}

  spawn(x: number, z: number, yaw: number): void {
    this.position.set(x, this.world.groundHeight(x, z) + 0.05, z);
    this.velocity.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = -0.05;
    this.lastSafe.copy(this.position);
  }

  eye(out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.position.x, this.position.y + EYE, this.position.z);
  }

  forward(out: THREE.Vector3): THREE.Vector3 {
    const cp = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp).normalize();
  }

  update(dt: number, move: { x: number; y: number }, sprint: boolean, jump: boolean): void {
    const speed = sprint ? this.sprintSpeed : this.walkSpeed;
    this.sprinting = sprint && (move.x !== 0 || move.y !== 0);
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    const wantX = (fx * move.y + rx * move.x) * speed;
    const wantZ = (fz * move.y + rz * move.x) * speed;
    const accel = this.grounded ? 14 : 4;
    const k = 1 - Math.exp(-accel * dt);
    this.velocity.x += (wantX - this.velocity.x) * k;
    this.velocity.z += (wantZ - this.velocity.z) * k;
    if (this.grounded && jump) {
      this.velocity.y = 7.2;
      this.grounded = false;
    }
    this.velocity.y -= 22 * dt;
    if (this.velocity.y < -40) this.velocity.y = -40;

    const before = this.position.clone();
    // integrate in substeps for stability
    const steps = Math.max(1, Math.ceil((this.velocity.length() * dt) / 0.3));
    const sdt = dt / steps;
    for (let i = 0; i < steps; i++) this.step(sdt);

    const moved = Math.hypot(this.position.x - before.x, this.position.z - before.z);
    this.distanceWalked += moved;
    if (this.grounded) this.bob += moved * 1.6;

    // keep inside the playable sea margin
    const inland = inlandDistance(this.position.x, this.position.z);
    if (inland < -22) {
      const n = new THREE.Vector3(this.position.x, 0, this.position.z).normalize();
      this.position.x -= n.x * 0.5;
      this.position.z -= n.z * 0.5;
    }
    if (this.grounded && this.world.groundHeight(this.position.x, this.position.z) > -0.5) this.lastSafe.copy(this.position);
    if (this.position.y < -30) this.position.copy(this.lastSafe);
  }

  private step(dt: number): void {
    const prev = this.position.clone();
    this.position.addScaledVector(this.velocity, dt);
    let groundedByMesh = this.resolveCollisions();
    // step-up: blocked horizontally while grounded → try climbing
    const wantH = Math.hypot(this.velocity.x, this.velocity.z) * dt;
    const gotH = Math.hypot(this.position.x - prev.x, this.position.z - prev.z);
    if (this.grounded && wantH > 0.01 && gotH < wantH * 0.4) {
      const save = this.position.clone();
      this.position.copy(prev);
      this.position.y += STEP;
      this.position.x += this.velocity.x * dt;
      this.position.z += this.velocity.z * dt;
      const g2 = this.resolveCollisions();
      const got2 = Math.hypot(this.position.x - prev.x, this.position.z - prev.z);
      if (got2 > gotH + 0.005) {
        groundedByMesh = g2 || groundedByMesh;
        this.velocity.y = Math.max(this.velocity.y, 0);
      } else this.position.copy(save);
    }
    // terrain ground (heightfield) — wade in water
    let ground = this.world.groundHeight(this.position.x, this.position.z);
    const wl = this.waterLevel();
    if (wl > ground + 0.9) ground = wl - 0.9;
    if (ground < -1.2) ground = -1.2;
    if (this.position.y <= ground) {
      this.position.y = ground;
      if (this.velocity.y < 0) this.velocity.y = 0;
      this.grounded = true;
    } else if (groundedByMesh) {
      this.grounded = true;
      if (this.velocity.y < 0) this.velocity.y = 0;
    } else {
      // snap down slopes when walking
      if (this.grounded && this.position.y - ground < 0.35 && this.velocity.y <= 0) {
        this.position.y = ground;
      } else this.grounded = false;
    }
  }

  private waterLevel(): number {
    const t = this.world.terrain;
    const gx = Math.round(this.position.x + 230);
    const gz = Math.round(this.position.z + 230);
    const n = 461;
    if (gx < 0 || gz < 0 || gx >= n || gz >= n) return -100;
    return t.waterLevel[gz * n + gx];
  }

  /** Push the capsule out of BVH colliders; returns true if standing on something. */
  private resolveCollisions(): boolean {
    let grounded = false;
    _seg.start.set(this.position.x, this.position.y + RADIUS, this.position.z);
    _seg.end.set(this.position.x, this.position.y + HEIGHT - RADIUS, this.position.z);
    _box.makeEmpty();
    _box.expandByPoint(_seg.start);
    _box.expandByPoint(_seg.end);
    _box.min.addScalar(-RADIUS);
    _box.max.addScalar(RADIUS);
    for (const col of this.world.colliders) {
      const bb = col.geometry.boundingBox!;
      if (!bb.intersectsBox(_box)) continue;
      (col.geometry.boundsTree as unknown as MeshBVH).shapecast({
        intersectsBounds: (box) => box.intersectsBox(_box),
        intersectsTriangle: (tri: ExtendedTriangle) => {
          const distance = tri.closestPointToSegment(_seg, _triPoint, _capPoint);
          if (distance < RADIUS) {
            const depth = RADIUS - distance;
            _dir.subVectors(_capPoint, _triPoint);
            if (_dir.lengthSq() < 1e-10) _dir.set(0, 1, 0);
            _dir.normalize();
            if (_dir.y > 0.55) grounded = true;
            _seg.start.addScaledVector(_dir, depth);
            _seg.end.addScaledVector(_dir, depth);
          }
          return false;
        },
      });
    }
    const nx = _seg.start.x;
    const ny = _seg.start.y - RADIUS;
    const nz = _seg.start.z;
    const dy = ny - this.position.y;
    this.position.set(nx, ny, nz);
    if (grounded && dy > 0 && this.velocity.y < 0) this.velocity.y = 0;
    if (dy < -0.001 && this.velocity.y > 0) this.velocity.y = 0; // head bump
    return grounded;
  }

  resetTo(p: THREE.Vector3): void {
    this.position.set(p.x, this.world.groundHeight(p.x, p.z) + 0.2, p.z);
    this.velocity.set(0, 0, 0);
  }
}
