import * as THREE from 'three';
import type { TubeView } from './GlassTube';
import { pourTilt } from './TubeShape';
import { streamVertex, streamFragment } from './shaders/stream';
import type { RGB } from '../colors/ColorMath';
import type { ParticleSystem } from './ParticleSystem';

/**
 * Pour choreography: lift → glide over the destination while tipping → stream
 * (one unit per beat, repeated while the player holds) → return.
 *
 * The logical pour is applied by the controller *before* each beat; this class
 * only animates displayed volumes and colours toward that state. Anything that
 * interrupts it (undo, restart, level change) calls `cancel()` and the scene
 * snaps every tube to the authoritative state, so visuals can never corrupt
 * gameplay state.
 */

export interface PourBeat {
  sourceUnitsAfter: number;
  destUnitsAfter: number;
  sourceColor: RGB; // colour of the poured liquid
  destColorAfter: RGB;
}

type Phase = 'idle' | 'approach' | 'pour' | 'return';

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOutBack = (t: number) => {
  const c1 = 1.4, c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

export interface PourCallbacks {
  /** Called at the end of each beat; return the next beat to keep pouring, or null. */
  nextBeat: () => PourBeat | null;
  onStreamStart?: () => void;
  onImpact?: () => void;
  onBeatEnd?: () => void;
  onFinished: () => void;
}

const _mouth = new THREE.Vector3();
const _rot = new THREE.Vector3();
const _lipD = new THREE.Vector3();
const _zAxis = new THREE.Vector3(0, 0, 1);

export class PouringAnimation {
  readonly stream: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private phase: Phase = 'idle';
  private t = 0;
  private src: TubeView | null = null;
  private dst: TubeView | null = null;
  private cb: PourCallbacks | null = null;
  private beat: PourBeat | null = null;
  private fromPos = new THREE.Vector3();
  private poseBase = new THREE.Vector3();
  private pose = new THREE.Vector3();
  private poseTilt = 0;
  private tiltFrom = 0;
  private srcUnitsStart = 0;
  private dstUnitsStart = 0;
  private impacted = false;
  private streamHead = 0;
  private streamTail = 0;
  private streamOn = false;
  private lip = new THREE.Vector3();
  speed = 1;
  particles: ParticleSystem | null = null;
  /** Fired when a trailing drip lands (for the soft 'plip' sound). */
  onDrip: (() => void) | null = null;
  private flow = 0;
  private dripColor = new THREE.Color();
  private lipW = new THREE.Vector3();

  constructor() {
    const geo = new THREE.CylinderGeometry(1, 1, 1, 12, 16, true);
    geo.translate(0, -0.5, 0);
    this.stream = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        vertexShader: streamVertex,
        fragmentShader: streamFragment,
        uniforms: {
          uColor: { value: new THREE.Color() },
          uTime: { value: 0 },
          uWidth: { value: 0.07 }, // a ribbon of thick paint, not a thread of water
          uHead: { value: 0 },
          uTail: { value: 0 },
          uFlow: { value: 1 },
        },
      }),
    );
    this.stream.visible = false;
    this.stream.frustumCulled = false;
  }

  get busy(): boolean {
    return this.phase !== 'idle';
  }

  get pouringPair(): [number, number] | null {
    return this.src && this.dst ? [this.src.index, this.dst.index] : null;
  }

  private durations() {
    const s = this.speed;
    // A racked tube first rises out of its hole, so approach and return take a little longer.
    const lift = this.src && this.src.liftClear > 0 ? 1 : 0;
    return { approach: (0.3 + 0.2 * lift) * s, beat: 0.34 * s, ret: (0.26 + 0.2 * lift) * s };
  }

  start(src: TubeView, dst: TubeView, first: PourBeat, cb: PourCallbacks): void {
    this.src = src;
    this.dst = dst;
    this.cb = cb;
    this.phase = 'approach';
    this.t = 0;
    this.fromPos.copy(src.group.position);
    this.tiltFrom = src.group.rotation.z;
    this.beat = first;
    this.srcUnitsStart = src.units;
    this.dstUnitsStart = dst.units;
    this.streamHead = 0;
    this.streamTail = 0;
    this.streamOn = false;
    src.setRenderOrder(50);
    this.stream.renderOrder = 12; // after the destination liquid, before its front glass
    this.computePose(this.srcUnitsStart);
  }

  /** Pour pose: the source's down-hill lip hovers just above the destination mouth. */
  private computePose(units: number): void {
    const src = this.src!, dst = this.dst!;
    const dir = dst.home.x >= src.home.x ? 1 : -1; // tip toward the destination
    let tilt = pourTilt(src.shape, Math.max(0.5, units));
    tilt = THREE.MathUtils.clamp(tilt, (58 * Math.PI) / 180, (118 * Math.PI) / 180);
    const phi = -dir * tilt; // rotation.z
    // Called every frame while pouring: scratch vectors only, no allocation.
    const mouth = _mouth.set(dst.home.x, dst.home.y + dst.shape.height, dst.home.z);
    const rotated = _rot.set(dir * src.shape.innerRadius, src.shape.height, 0).applyAxisAngle(_zAxis, phi);
    const desiredLip = _lipD.set(mouth.x - dir * dst.shape.innerRadius * 0.35, mouth.y + 0.18, mouth.z + 0.12);
    this.poseBase.copy(desiredLip).sub(rotated);
    this.pose.copy(this.poseBase);
    this.poseTilt = phi;
    this.lip.copy(desiredLip);
  }

  cancel(): void {
    if (this.src) {
      this.src.group.position.copy(this.src.home);
      this.src.group.rotation.z = 0;
      this.src.setRenderOrder(this.src.homeOrder);
    }
    this.stream.visible = false;
    this.phase = 'idle';
    this.src = this.dst = null;
    this.cb = null;
  }

  update(dt: number, time: number): void {
    const u = this.stream.material.uniforms;
    u.uTime.value = time;
    if (this.phase === 'idle' || !this.src || !this.dst || !this.cb) return;
    const src = this.src, dst = this.dst;
    const D = this.durations();
    this.t += dt;

    if (this.phase === 'approach') {
      const k = Math.min(1, this.t / D.approach);
      const L = src.liftClear;
      const split = L > 0 ? 0.38 : 0;
      if (k < split) {
        // Straight up out of the rack: no tilt until the tube clears the crossbar.
        const e = ease(k / split);
        src.group.position.copy(this.fromPos);
        src.group.position.y += L * e;
        src.group.rotation.z = this.tiltFrom;
      } else {
        const kb = split > 0 ? (k - split) / (1 - split) : k;
        const e = ease(kb);
        const startY = this.fromPos.y + L;
        // Arc: a little extra lift early in the glide, then settle on the pour pose.
        const lift = Math.sin(Math.min(1, kb * 1.4) * Math.PI * 0.5) * (L > 0 ? 0.25 : 0.6);
        src.group.position.lerpVectors(this.fromPos, this.pose, e);
        src.group.position.y = THREE.MathUtils.lerp(startY, this.pose.y, e) + lift * (1 - e) * 0.9;
        src.group.rotation.z = THREE.MathUtils.lerp(this.tiltFrom, this.poseTilt, easeOutBack(Math.max(0, (kb - 0.2) / 0.8)));
      }
      if (k >= 1) {
        this.phase = 'pour';
        this.t = 0;
        this.beginBeat();
      }
    } else if (this.phase === 'pour') {
      const k = Math.min(1, this.t / D.beat);
      const b = this.beat!;
      // Source drains through the beat; destination fills slightly behind (fall time).
      src.units = THREE.MathUtils.lerp(this.srcUnitsStart, b.sourceUnitsAfter, ease(k));
      const kd = Math.max(0, (k - 0.15) / 0.85);
      dst.units = THREE.MathUtils.lerp(this.dstUnitsStart, b.destUnitsAfter, ease(kd));
      if (!this.impacted && k > 0.15) {
        this.impacted = true;
        dst.splash(0.6);
        dst.startBubbles(1.2);
        this.cb.onImpact?.();
      }
      dst.inflow = Math.min(1, dst.inflow + dt * 6);
      // Keep the tilt tracking the draining volume so the lip stays wet.
      this.computePose(src.units);
      src.group.position.lerp(this.pose, Math.min(1, dt * 10));
      src.group.rotation.z = THREE.MathUtils.lerp(src.group.rotation.z, this.poseTilt, Math.min(1, dt * 10));
      this.streamHead = Math.min(1, this.streamHead + dt / (0.07 * this.speed));
      // The stream swells as the lip floods, then thins toward the end of each unit.
      this.flow = THREE.MathUtils.lerp(this.flow, 0.7 + 0.45 * Math.sin(Math.min(1, k * 1.15) * Math.PI) + 0.08 * Math.sin(time * 17), Math.min(1, dt * 12));
      if (k >= 1) {
        this.cb.onBeatEnd?.();
        const next = this.cb.nextBeat();
        if (next) {
          this.beat = next;
          this.t = 0;
          this.beginBeat();
        } else {
          this.phase = 'return';
          this.t = 0;
          this.fromPos.copy(src.group.position);
          this.tiltFrom = src.group.rotation.z;
          this.spawnDrips(src, dst);
        }
      }
    } else if (this.phase === 'return') {
      const k = Math.min(1, this.t / D.ret);
      this.streamTail = Math.min(1, this.streamTail + dt / (0.08 * this.speed));
      this.flow = Math.max(0.35, this.flow - dt * 4);
      const L = src.liftClear;
      const split = L > 0 ? 0.62 : 1;
      if (k < split) {
        // Right the tube while gliding back above its own hole.
        const kb = k / split, e = ease(kb);
        src.group.position.lerpVectors(this.fromPos, src.home, e);
        src.group.position.y = THREE.MathUtils.lerp(this.fromPos.y, src.home.y + L, e) + Math.sin(kb * Math.PI) * (L > 0 ? 0.1 : 0.15);
        src.group.rotation.z = THREE.MathUtils.lerp(this.tiltFrom, 0, ease(Math.min(1, kb * 1.3)));
      } else {
        // ...then lower it back into the rack.
        const e = ease((k - split) / (1 - split));
        src.group.position.copy(src.home);
        src.group.position.y += L * (1 - e);
        src.group.rotation.z = 0;
      }
      if (k >= 1) {
        src.group.position.copy(src.home);
        src.group.rotation.z = 0;
        src.setRenderOrder(src.homeOrder);
        this.phase = 'idle';
        this.stream.visible = false;
        const cb = this.cb;
        this.src = this.dst = null;
        this.cb = null;
        cb.onFinished();
        return;
      }
    }
    this.updateStream(src, dst);
  }

  private beginBeat(): void {
    const src = this.src!, dst = this.dst!, b = this.beat!;
    this.srcUnitsStart = src.units;
    this.dstUnitsStart = dst.units;
    this.impacted = false;
    dst.blendTo(b.destColorAfter, b.sourceColor, 1);
    this.stream.material.uniforms.uColor.value.setRGB(b.sourceColor[0], b.sourceColor[1], b.sourceColor[2], THREE.SRGBColorSpace);
    this.dripColor.copy(this.stream.material.uniforms.uColor.value);
    if (!this.streamOn) {
      this.flow = 0.5;
      this.streamOn = true;
      this.streamHead = 0;
      this.streamTail = 0;
      this.cb?.onStreamStart?.();
    }
  }

  /** Two last drips leave the lip as the tube rights itself. */
  private spawnDrips(src: TubeView, dst: TubeView): void {
    if (!this.particles || this.speed > 1.5) return;
    const dir = dst.home.x >= src.home.x ? 1 : -1;
    src.group.updateMatrixWorld();
    const lip = this.lipW.set(dir * src.shape.innerRadius * 0.95, src.shape.height + 0.02, 0).applyMatrix4(src.group.matrixWorld);
    lip.y -= 0.03;
    const floor = dst.surfaceWorldY();
    const land = () => {
      dst.splash(0.12);
      this.onDrip?.();
    };
    this.particles.drop(lip, floor, this.dripColor, 0.08, land, dst.index);
    if (Math.random() < 0.6) this.particles.drop(lip, floor, this.dripColor, 0.3, land, dst.index);
  }

  private updateStream(src: TubeView, dst: TubeView): void {
    if (!this.streamOn) {
      this.stream.visible = false;
      return;
    }
    // Lip in world space (down-hill side of the tipped tube).
    const dir = dst.home.x >= src.home.x ? 1 : -1;
    src.group.updateMatrixWorld();
    const lip = this.lipW.set(dir * src.shape.innerRadius * 0.95, src.shape.height + 0.02, 0).applyMatrix4(src.group.matrixWorld);
    const bottom = Math.min(lip.y - 0.05, dst.surfaceWorldY());
    const len = Math.max(0.05, lip.y - bottom);
    this.stream.position.set(lip.x, lip.y, lip.z);
    this.stream.scale.set(1, len, 1);
    const u = this.stream.material.uniforms;
    u.uHead.value = this.streamHead;
    u.uTail.value = this.streamTail;
    u.uFlow.value = this.flow;
    this.stream.visible = this.streamTail < 1;
  }
}
