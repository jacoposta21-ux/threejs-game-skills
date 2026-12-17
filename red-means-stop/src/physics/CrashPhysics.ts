import type { CrashPhysics } from '../sim/TrafficSim';
import type { Vehicle } from '../sim/Vehicle';

type RapierModule = typeof import('@dimforge/rapier3d-compat');
type RWorld = import('@dimforge/rapier3d-compat').World;
type RBody = import('@dimforge/rapier3d-compat').RigidBody;
type RCollider = import('@dimforge/rapier3d-compat').Collider;

export interface StaticBox { x: number; z: number; w: number; d: number; ry: number; h: number }

let rapierPromise: Promise<RapierModule | null> | null = null;

/** Loads Rapier (WASM) once, in the background. Resolves to null if it cannot initialize. */
export function loadRapier(): Promise<RapierModule | null> {
  if (!rapierPromise) {
    rapierPromise = import('@dimforge/rapier3d-compat')
      .then(async (mod) => {
        const R = ((mod as unknown as { default?: RapierModule }).default ?? mod) as RapierModule;
        await R.init();
        return R;
      })
      .catch((e) => {
        console.warn('Rapier failed to load, using simple crash physics', e);
        return null;
      });
  }
  return rapierPromise;
}

const yawOf = (qx: number, qy: number, qz: number, qw: number) => {
  // heading convention: forward +z rotated about y; extract yaw from quaternion
  const fx = 2 * (qx * qz + qw * qy);
  const fz = 1 - 2 * (qx * qx + qy * qy);
  return Math.atan2(fx, fz);
};

/**
 * Rigid-body crash physics with Rapier: only crashed vehicles become dynamic bodies. Buildings
 * are static boxes so wrecks can bump into them (property damage in Chaos mode).
 */
export class RapierCrashPhysics implements CrashPhysics {
  private world: RWorld;
  private bodies = new Map<Vehicle, RBody>();
  private buildingHandles = new Set<number>();
  private hitPairs = new Set<string>();
  onPropertyHit: ((x: number, z: number, speed: number) => void) | null = null;
  maxLift = 5.5;

  constructor(private R: RapierModule, buildings: StaticBox[]) {
    this.world = new R.World({ x: 0, y: -9.81 * 1.6, z: 0 });
    const ground = this.world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));
    this.world.createCollider(R.ColliderDesc.cuboid(2000, 0.5, 2000).setFriction(0.9), ground);
    for (const b of buildings) {
      const body = this.world.createRigidBody(
        R.RigidBodyDesc.fixed().setTranslation(b.x, b.h / 2, b.z).setRotation({ x: 0, y: Math.sin(b.ry / 2), z: 0, w: Math.cos(b.ry / 2) }),
      );
      const c = this.world.createCollider(R.ColliderDesc.cuboid(b.w / 2, b.h / 2, b.d / 2).setFriction(0.6).setRestitution(0.2), body);
      this.buildingHandles.add(c.handle);
    }
  }

  addWreck(v: Vehicle, vx: number, vz: number, spin: number, lift: number): void {
    const R = this.R;
    const hh = v.spec.height / 2;
    const q = { x: 0, y: Math.sin(v.h / 2), z: 0, w: Math.cos(v.h / 2) };
    const ly = Math.min(this.maxLift, lift);
    const desc = R.RigidBodyDesc.dynamic()
      .setTranslation(v.x, hh + 0.02 + v.y, v.z)
      .setRotation(q)
      .setLinvel(vx, ly, vz)
      .setAngvel({ x: ly ? (Math.random() - 0.5) * ly * 0.8 : 0, y: spin, z: ly ? (Math.random() - 0.5) * ly * 0.8 : 0 })
      .setLinearDamping(0.35)
      .setAngularDamping(0.8)
      .setCcdEnabled(true);
    const body = this.world.createRigidBody(desc);
    const vol = v.length * v.width * v.spec.height;
    const col = R.ColliderDesc.cuboid(v.width / 2 * 0.95, hh * 0.9, v.length / 2 * 0.95)
      .setDensity(v.spec.mass / vol)
      .setFriction(0.75)
      .setRestitution(0.15)
      .setActiveEvents(R.ActiveEvents.COLLISION_EVENTS);
    const c: RCollider = this.world.createCollider(col, body);
    (c as unknown as { userVehicle: Vehicle }).userVehicle = v;
    this.bodies.set(v, body);
  }

  removeWreck(v: Vehicle): void {
    const b = this.bodies.get(v);
    if (!b) return;
    this.world.removeRigidBody(b);
    this.bodies.delete(v);
  }

  impulse(v: Vehicle, ix: number, iz: number, spin: number): void {
    const b = this.bodies.get(v);
    if (!b) return;
    const lv = b.linvel();
    b.setLinvel({ x: lv.x + ix, y: lv.y, z: lv.z + iz }, true);
    const av = b.angvel();
    b.setAngvel({ x: av.x, y: av.y + spin, z: av.z }, true);
  }

  step(dt: number): void {
    if (!this.bodies.size) return;
    this.world.timestep = dt;
    this.world.step();
    for (const [v, b] of this.bodies) {
      const t = b.translation();
      const r = b.rotation();
      const hh = v.spec.height / 2;
      // vehicle origin is at the bottom center; offset from body center along body-up
      const ux = 2 * (r.x * r.y - r.w * r.z), uy = 1 - 2 * (r.x * r.x + r.z * r.z), uz = 2 * (r.y * r.z + r.w * r.x);
      v.x = t.x - ux * hh;
      v.y = Math.max(0, t.y - uy * hh);
      v.z = t.z - uz * hh;
      v.qx = r.x; v.qy = r.y; v.qz = r.z; v.qw = r.w;
      v.h = yawOf(r.x, r.y, r.z, r.w);
      if (this.onPropertyHit && this.buildingHandles.size) {
        const lv = b.linvel();
        const sp = Math.hypot(lv.x, lv.z);
        if (sp > 2.2) {
          for (let i = 0; i < b.numColliders(); i++) {
            const c = b.collider(i);
            this.world.contactPairsWith(c, (other) => {
              if (!this.buildingHandles.has(other.handle)) return;
              const key = `${v.id}:${other.handle}`;
              if (this.hitPairs.has(key)) return;
              this.hitPairs.add(key);
              this.onPropertyHit?.(v.x, v.z, sp);
            });
          }
        }
      }
    }
  }

  wreckSpeed(v: Vehicle): number {
    const b = this.bodies.get(v);
    if (!b) return 0;
    const lv = b.linvel();
    return Math.hypot(lv.x, lv.y, lv.z);
  }

  dispose() {
    this.bodies.clear();
    this.world.free();
  }
}

/** Lightweight fallback when WASM is unavailable: wrecks slide and spin to a stop on the ground plane. */
export class SimpleCrashPhysics implements CrashPhysics {
  private wrecks = new Map<Vehicle, { vx: number; vz: number; w: number; vy: number }>();
  addWreck(v: Vehicle, vx: number, vz: number, spin: number, lift: number): void {
    this.wrecks.set(v, { vx, vz, w: spin, vy: Math.min(4, lift) });
  }
  removeWreck(v: Vehicle): void { this.wrecks.delete(v); }
  impulse(v: Vehicle, ix: number, iz: number, spin: number): void {
    const s = this.wrecks.get(v);
    if (s) { s.vx += ix; s.vz += iz; s.w += spin; }
  }
  step(dt: number): void {
    for (const [v, s] of this.wrecks) {
      v.x += s.vx * dt;
      v.z += s.vz * dt;
      v.h += s.w * dt;
      v.y = Math.max(0, v.y + s.vy * dt);
      s.vy = v.y > 0 ? s.vy - 15 * dt : 0;
      const f = Math.exp(-dt * 1.6);
      s.vx *= f; s.vz *= f; s.w *= Math.exp(-dt * 2.2);
      v.qx = 0; v.qy = Math.sin(v.h / 2); v.qz = 0; v.qw = Math.cos(v.h / 2);
    }
  }
  wreckSpeed(v: Vehicle): number {
    const s = this.wrecks.get(v);
    return s ? Math.hypot(s.vx, s.vz) : 0;
  }
  dispose() { this.wrecks.clear(); }
}
