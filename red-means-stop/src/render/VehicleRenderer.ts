import * as THREE from 'three';
import { angleLerp, clamp } from '../core/math';
import type { Vehicle } from '../sim/Vehicle';
import { VEHICLE_KINDS, type VehicleKind } from '../sim/VehicleTypes';
import type { CityMaterials } from './Materials';
import { vehicleModel } from './VehicleModels';

interface KindBatch {
  body: THREE.InstancedMesh;
  lamps: THREE.InstancedMesh;
  lampAttr: THREE.InstancedBufferAttribute;
  cap: number;
  count: number;
}

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _s = new THREE.Vector3(1, 1, 1);
const _e = new THREE.Euler();
const _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

interface Motion {
  roll: number;
  pitch: number;
  lastH: number;
  lastV: number;
  seen: number;
}

/**
 * Instanced rendering of every vehicle: one body mesh and one lamp mesh per vehicle kind,
 * plus a single soft contact-shadow mesh. Transforms are interpolated between sim steps.
 */
export class VehicleRenderer {
  group = new THREE.Group();
  private batches = new Map<VehicleKind, KindBatch>();
  private bodyMat: THREE.MeshStandardMaterial;
  private lampMat: THREE.MeshBasicMaterial;
  private shadows: THREE.InstancedMesh;
  private shadowCap = 256;
  private beams: THREE.InstancedMesh;
  private motion = new Map<number, Motion>();
  private frame = 0;
  night = 0;
  highlightId = -1;
  private highlight: THREE.Mesh;

  constructor(mats: CityMaterials) {
    this.group.name = 'vehicles';
    this.bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.05 });
    this.bodyMat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aFlag;\nvarying float vFlag;')
        .replace('#include <color_vertex>', `vColor = vec4(1.0);
#ifdef USE_COLOR
vColor.rgb *= color;
#endif
#ifdef USE_INSTANCING_COLOR
vColor.rgb *= mix(vec3(1.0), instanceColor.rgb, step(0.5, aFlag) * step(aFlag, 1.5));
#endif
vFlag = aFlag;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vFlag;')
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = vFlag > 1.5 ? 0.12 : (vFlag > 0.5 ? 0.34 : roughnessFactor);`)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
metalnessFactor = vFlag > 1.5 ? 0.35 : metalnessFactor;`);
    };
    this.lampMat = new THREE.MeshBasicMaterial({ vertexColors: false, toneMapped: false });
    this.lampMat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
attribute float aFlag;
attribute vec4 iLamp;
varying vec3 vLamp;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  float t = aFlag;
  vec3 col = vec3(0.0);
  float bz = iLamp.z;
  float on = step(0.0, bz);
  float ph = fract(max(bz, 0.0));
  if (t < 0.5) col = mix(vec3(0.95, 0.93, 0.85), vec3(2.2, 2.0, 1.6), iLamp.w);
  else if (t < 1.5) col = mix(vec3(0.38, 0.04, 0.04), vec3(2.6, 0.22, 0.16), clamp(iLamp.x, 0.0, 1.0));
  else if (t < 2.5) col = mix(vec3(0.42, 0.25, 0.05), vec3(2.6, 1.3, 0.15), min(1.0, step(0.5, -iLamp.y) + step(1.5, iLamp.y)));
  else if (t < 3.5) col = mix(vec3(0.42, 0.25, 0.05), vec3(2.6, 1.3, 0.15), step(0.5, iLamp.y));
  else if (t < 4.5) col = mix(vec3(0.35, 0.05, 0.05), vec3(3.0, 0.15, 0.12), on * step(ph, 0.5));
  else if (t < 5.5) col = mix(vec3(0.05, 0.08, 0.35), vec3(0.25, 0.5, 3.2), on * step(0.5, ph));
  else col = mix(vec3(0.4, 0.25, 0.05), vec3(3.0, 1.6, 0.2), on * step(fract(ph * 2.0), 0.5));
  vLamp = col;
}`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vLamp;')
        .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( vLamp, opacity );');
    };
    for (const kind of VEHICLE_KINDS) this.batches.set(kind, this.makeBatch(kind, 16));
    const plane = new THREE.PlaneGeometry(1, 1);
    plane.rotateX(-Math.PI / 2);
    this.shadows = new THREE.InstancedMesh(plane, mats.contactShadow, this.shadowCap);
    this.shadows.count = 0;
    this.shadows.frustumCulled = false;
    this.shadows.renderOrder = 1;
    this.group.add(this.shadows);
    // headlight beams for night
    const beam = new THREE.PlaneGeometry(1, 1);
    beam.rotateX(-Math.PI / 2);
    beam.translate(0, 0, 0.5);
    const beamMat = new THREE.MeshBasicMaterial({ map: mats.glow.map, color: 0xffe2a8, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    this.beams = new THREE.InstancedMesh(beam, beamMat, this.shadowCap);
    this.beams.count = 0;
    this.beams.frustumCulled = false;
    this.beams.renderOrder = 4;
    this.beams.visible = false;
    this.group.add(this.beams);
    // selection ring
    const ring = new THREE.RingGeometry(0.85, 1.0, 40);
    ring.rotateX(-Math.PI / 2);
    this.highlight = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ color: 0xffd34d, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false }));
    this.highlight.visible = false;
    this.highlight.renderOrder = 6;
    this.group.add(this.highlight);
  }

  private makeBatch(kind: VehicleKind, cap: number): KindBatch {
    const model = vehicleModel(kind);
    const body = new THREE.InstancedMesh(model.body, this.bodyMat, cap);
    body.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
    body.castShadow = true;
    body.receiveShadow = true;
    body.frustumCulled = false;
    body.count = 0;
    body.name = `veh-${kind}`;
    const lampGeo = model.lamps.clone();
    const lampAttr = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    lampGeo.setAttribute('iLamp', lampAttr);
    const lamps = new THREE.InstancedMesh(lampGeo, this.lampMat, cap);
    lamps.frustumCulled = false;
    lamps.count = 0;
    this.group.add(body, lamps);
    return { body, lamps, lampAttr, cap, count: 0 };
  }

  private grow(kind: VehicleKind, need: number) {
    const old = this.batches.get(kind)!;
    let cap = old.cap;
    while (cap < need) cap *= 2;
    this.group.remove(old.body, old.lamps);
    old.body.dispose();
    old.lamps.geometry.dispose();
    old.lamps.dispose();
    this.batches.set(kind, this.makeBatch(kind, cap));
  }

  /** Writes all instance transforms; alpha interpolates between the previous and current sim step. */
  update(vehicles: readonly Vehicle[], alpha: number, time: number, simDt: number) {
    this.frame++;
    const counts = new Map<VehicleKind, number>();
    for (const v of vehicles) counts.set(v.kind, (counts.get(v.kind) ?? 0) + 1);
    for (const [k, n] of counts) if (n > this.batches.get(k)!.cap) this.grow(k, n);
    if (vehicles.length > this.shadowCap) {
      let cap = this.shadowCap;
      while (cap < vehicles.length) cap *= 2;
      this.rebuildShadowCap(cap);
    }
    for (const b of this.batches.values()) b.count = 0;
    let sc = 0, bc = 0;
    const night = this.night;
    const blink = (time * 1.6) % 1 < 0.5;
    this.highlight.visible = false;
    for (const v of vehicles) {
      const b = this.batches.get(v.kind)!;
      const i = b.count++;
      const x = v.px + (v.x - v.px) * alpha;
      const z = v.pz + (v.z - v.pz) * alpha;
      const y = v.py + (v.y - v.py) * alpha;
      let mo = this.motion.get(v.id);
      if (!mo) { mo = { roll: 0, pitch: 0, lastH: v.h, lastV: v.v, seen: this.frame }; this.motion.set(v.id, mo); }
      mo.seen = this.frame;
      if (v.state === 'crashed') {
        _q.set(v.pq[0], v.pq[1], v.pq[2], v.pq[3]);
        _q2.set(v.qx, v.qy, v.qz, v.qw);
        _q.slerp(_q2, alpha);
      } else {
        const h = angleLerp(v.ph, v.h, alpha);
        // body roll/pitch from lateral and longitudinal acceleration (a touch of toy-car squash)
        const yawRate = simDt > 0 ? (((v.h - v.ph + Math.PI * 3) % (Math.PI * 2)) - Math.PI) / simDt : 0;
        const targetRoll = clamp(-yawRate * v.v * 0.012, -0.07, 0.07);
        const targetPitch = clamp(v.acc * 0.012, -0.06, 0.04);
        mo.roll += (targetRoll - mo.roll) * 0.15;
        mo.pitch += (targetPitch - mo.pitch) * 0.15;
        _e.set(-mo.pitch, h, mo.roll, 'YXZ');
        _q.setFromEuler(_e);
      }
      const sc0 = v.fade < 1 ? Math.max(0.001, v.fade) : 1;
      _s.set(sc0, sc0, sc0);
      _p.set(x, y, z);
      _m.compose(_p, _q, _s);
      b.body.setMatrixAt(i, _m);
      b.lamps.setMatrixAt(i, _m);
      _c.set(v.paint);
      if (v.state === 'crashed') _c.multiplyScalar(0.55);
      b.body.setColorAt(i, _c);
      const braking = v.state === 'drive' && (v.braking || v.v < 0.3) ? 1 : v.state === 'crashed' ? 0 : night * 0.35;
      const ind = blink ? v.indicator : 0;
      const hazard = v.state === 'crashed' || v.broken > 0;
      const beacon = v.siren || (v.kind === 'tow' && v.tow) ? (time * 1.8 + v.id * 0.37) % 1 : -1;
      const la = b.lampAttr.array as Float32Array;
      la[i * 4] = braking;
      la[i * 4 + 1] = hazard ? (blink ? 2 : 0) : ind;
      la[i * 4 + 2] = beacon;
      la[i * 4 + 3] = night;
      // contact shadow
      if (sc < this.shadowCap && y < 1.2) {
        const hh = v.state === 'crashed' ? 0 : angleLerp(v.ph, v.h, alpha);
        _e.set(0, hh, 0);
        _q2.setFromEuler(_e);
        _p.set(x, 0.05, z);
        _s.set(v.width * 1.55 * sc0, 1, v.length * 1.22 * sc0);
        _m.compose(_p, _q2, _s);
        this.shadows.setMatrixAt(sc++, _m);
      }
      if (night > 0.05 && v.state === 'drive' && bc < this.shadowCap) {
        const hh = angleLerp(v.ph, v.h, alpha);
        _e.set(0, hh, 0);
        _q2.setFromEuler(_e);
        _p.set(x + Math.sin(hh) * v.length * 0.5, 0.06, z + Math.cos(hh) * v.length * 0.5);
        _s.set(v.width * 2.6, 1, 9);
        _m.compose(_p, _q2, _s);
        this.beams.setMatrixAt(bc++, _m);
      }
      if (v.id === this.highlightId) {
        this.highlight.visible = true;
        this.highlight.position.set(x, 0.07, z);
        const r = Math.max(v.length, v.width) * 0.62 + 0.6;
        this.highlight.scale.set(r, 1, r);
        this.highlight.rotation.y = time * 1.5;
      }
    }
    for (const b of this.batches.values()) {
      b.body.count = b.count;
      b.lamps.count = b.count;
      b.body.visible = b.lamps.visible = b.count > 0;
      if (b.count) {
        b.body.instanceMatrix.needsUpdate = true;
        if (b.body.instanceColor) b.body.instanceColor.needsUpdate = true;
        b.lamps.instanceMatrix.needsUpdate = true;
        b.lampAttr.needsUpdate = true;
      }
    }
    this.shadows.count = sc;
    this.shadows.instanceMatrix.needsUpdate = true;
    this.beams.count = bc;
    this.beams.visible = bc > 0;
    this.beams.instanceMatrix.needsUpdate = true;
    if (this.frame % 120 === 0) for (const [id, m] of this.motion) if (this.frame - m.seen > 60) this.motion.delete(id);
  }

  private rebuildShadowCap(cap: number) {
    const mkNew = (old: THREE.InstancedMesh) => {
      const n = new THREE.InstancedMesh(old.geometry, old.material, cap);
      n.count = 0;
      n.frustumCulled = false;
      n.renderOrder = old.renderOrder;
      n.visible = old.visible;
      this.group.remove(old);
      old.dispose();
      this.group.add(n);
      return n;
    };
    this.shadows = mkNew(this.shadows);
    this.beams = mkNew(this.beams);
    this.shadowCap = cap;
  }

  /** Draw-call relevant count for diagnostics. */
  get activeBatches() {
    let n = 0;
    for (const b of this.batches.values()) if (b.count) n += 2;
    return n;
  }

  dispose() {
    for (const b of this.batches.values()) {
      b.body.dispose();
      b.lamps.geometry.dispose();
      b.lamps.dispose();
    }
    this.shadows.geometry.dispose();
    this.shadows.dispose();
    this.beams.geometry.dispose();
    (this.beams.material as THREE.Material).dispose();
    this.beams.dispose();
    this.highlight.geometry.dispose();
    (this.highlight.material as THREE.Material).dispose();
    this.bodyMat.dispose();
    this.lampMat.dispose();
    void UP;
  }
}
