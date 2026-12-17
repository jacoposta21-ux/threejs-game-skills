import * as THREE from 'three';
import type { Crosswalk } from '../sim/Network';
import { LANE_W, SIDEWALK_W } from '../sim/Network';
import type { SignalController, SignalHead } from '../sim/Signals';
import { MeshBuilder } from './MeshBuilder';
import type { CityMaterials } from './Materials';

const Y_WALK = 0.16;
const POLE_H = 6.4;
const HOUSING_H = 2.3;
const LAMP_R = 0.34;

const COL = {
  red: new THREE.Color(3.2, 0.25, 0.18),
  yellow: new THREE.Color(3.2, 1.9, 0.2),
  green: new THREE.Color(0.25, 3.0, 0.9),
  redDim: new THREE.Color(0.22, 0.04, 0.04),
  yellowDim: new THREE.Color(0.24, 0.16, 0.03),
  greenDim: new THREE.Color(0.03, 0.18, 0.08),
  off: new THREE.Color(0.05, 0.05, 0.06),
};

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const _c = new THREE.Color();

export interface HeadAnchor {
  head: SignalHead;
  housing: THREE.Vector3; // world position of the lamp housing
  stopBar: THREE.Vector3; // center of the controlled stop line
  pole: THREE.Vector3;
}

/**
 * Traffic lights: merged static poles/arms/housings, instanced lamps (red/yellow/green), a top cap
 * that shows the active color from steep camera angles, and a glowing stop bar on the road surface
 * so the state of every approach reads at a glance.
 */
export class SignalRenderer {
  group = new THREE.Group();
  anchors: HeadAnchor[] = [];
  private heads: SignalHead[] = [];
  private lamps: THREE.InstancedMesh[] = [];
  private caps: THREE.InstancedMesh;
  private bars: THREE.InstancedMesh;
  private pedLamps: THREE.InstancedMesh | null = null;
  private crosswalkLamps: { cw: Crosswalk; ctrl: SignalController }[] = [];
  private staticMesh: THREE.Mesh;
  private geos: THREE.BufferGeometry[] = [];
  private mats: THREE.Material[] = [];
  hovered: SignalHead | null = null;
  selected: SignalHead | null = null;
  private haloMesh: THREE.InstancedMesh;

  constructor(controllers: SignalController[], mats: CityMaterials) {
    this.group.name = 'signals';
    const P = new MeshBuilder();
    for (const ctrl of controllers) for (const h of ctrl.heads) this.heads.push(h);
    const n = Math.max(1, this.heads.length);
    const lampGeo = new THREE.SphereGeometry(LAMP_R, 12, 8);
    const capGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.12, 12);
    const barGeo = new THREE.PlaneGeometry(1, 1);
    barGeo.rotateX(-Math.PI / 2);
    this.geos.push(lampGeo, capGeo, barGeo);
    const lampMat = new THREE.MeshBasicMaterial({ toneMapped: false });
    const barMat = new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true, opacity: 0.62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    this.mats.push(lampMat, barMat);
    for (let k = 0; k < 3; k++) {
      const im = new THREE.InstancedMesh(lampGeo, lampMat, n);
      im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
      im.frustumCulled = false;
      this.lamps.push(im);
      this.group.add(im);
    }
    this.caps = new THREE.InstancedMesh(capGeo, lampMat, n);
    this.caps.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.caps.frustumCulled = false;
    this.group.add(this.caps);
    this.bars = new THREE.InstancedMesh(barGeo, barMat, n);
    this.bars.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.bars.frustumCulled = false;
    this.bars.renderOrder = 2;
    this.group.add(this.bars);
    // soft halos around lit lamps (subtle, additive)
    const haloGeo = new THREE.PlaneGeometry(1, 1);
    this.geos.push(haloGeo);
    const haloMat = new THREE.MeshBasicMaterial({ map: mats.glow.map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, opacity: 0.55 });
    this.mats.push(haloMat);
    this.haloMesh = new THREE.InstancedMesh(haloGeo, haloMat, n);
    this.haloMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.haloMesh.frustumCulled = false;
    this.haloMesh.renderOrder = 7;
    this.group.add(this.haloMesh);

    for (let i = 0; i < this.heads.length; i++) {
      const h = this.heads[i];
      const j = h.junction;
      const fx = Math.sin(h.facing), fz = Math.cos(h.facing); // outward, toward approaching drivers
      // pole
      P.color('#3d4247');
      P.cylinder(h.x, Y_WALK, h.z, 0.16, 0.13, POLE_H, 8, true);
      P.color('#2d3136');
      P.cylinder(h.x, Y_WALK, h.z, 0.3, 0.26, 0.35, 8, true);
      // mast arm to over the lanes
      const ax = h.armX, az = h.armZ;
      const dx = ax - h.x, dz = az - h.z;
      const len = Math.hypot(dx, dz);
      const ang = Math.atan2(dx, dz);
      P.color('#3d4247');
      P.box((h.x + ax) / 2, Y_WALK + POLE_H - 0.15, (h.z + az) / 2, 0.16, 0.16, len + 0.3, ang);
      P.box(h.x + dx * 0.25, Y_WALK + POLE_H - 0.55, h.z + dz * 0.25, 0.08, 0.08, len * 0.5, ang); // brace
      // housing hanging from the arm end
      const hy = Y_WALK + POLE_H - 0.3 - HOUSING_H / 2;
      P.color('#23262a');
      P.box(ax, hy, az, 0.9, HOUSING_H, 0.55, h.facing);
      // back plate with yellow border (reads well from far away)
      P.color('#f0c43a');
      P.box(ax - fx * 0.3, hy, az - fz * 0.3, 1.36, HOUSING_H + 0.36, 0.05, h.facing);
      P.color('#1b1d20');
      P.box(ax - fx * 0.27, hy, az - fz * 0.27, 1.16, HOUSING_H + 0.16, 0.05, h.facing);
      P.color('#3d4247');
      P.box(ax, Y_WALK + POLE_H - 0.2, az, 0.1, 0.25, 0.1);
      // visors
      for (let k = 0; k < 3; k++) {
        const ly = hy + (1 - k) * 0.72;
        P.color('#1b1d20');
        P.box(ax + fx * 0.42, ly + LAMP_R + 0.02, az + fz * 0.42, 0.78, 0.06, 0.45, h.facing);
      }
      // near-side pedestal head on the pole (visible under the arm)
      P.color('#23262a');
      P.box(h.x + fx * 0.25, Y_WALK + 3.0, h.z + fz * 0.25, 0.45, 1.1, 0.35, h.facing);
      // anchors for picking and UI
      const road = j.roads.get(h.side)!;
      const lanes = h.lanes;
      let sx = 0, sz = 0;
      const p = { x: 0, z: 0, h: 0 };
      for (const l of lanes) { l.sample(l.length, p); sx += p.x; sz += p.z; }
      sx /= lanes.length; sz /= lanes.length;
      this.anchors.push({
        head: h,
        housing: new THREE.Vector3(ax, hy, az),
        stopBar: new THREE.Vector3(sx, 0.1, sz),
        pole: new THREE.Vector3(h.x, Y_WALK, h.z),
      });
      void road;
    }
    // pedestrian signals at signalized crosswalks
    for (const ctrl of controllers) for (const cw of ctrl.junction.crosswalks) {
      if (!cw.signalized) continue;
      this.crosswalkLamps.push({ cw, ctrl });
      for (const end of [0, 1]) {
        const ex = end ? cw.bx : cw.ax, ez = end ? cw.bz : cw.az;
        const ux = Math.sin(cw.angle), uz = Math.cos(cw.angle);
        const sgn = end ? 1 : -1;
        const px = ex + ux * sgn * 0.9, pz = ez + uz * sgn * 0.9;
        P.color('#3d4247');
        P.cylinder(px, Y_WALK, pz, 0.08, 0.07, 2.9, 6, true);
        P.color('#23262a');
        P.box(px, Y_WALK + 2.6, pz, 0.42, 0.55, 0.42);
      }
    }
    if (this.crosswalkLamps.length) {
      const g = new THREE.BoxGeometry(0.46, 0.4, 0.46);
      this.geos.push(g);
      const n2 = this.crosswalkLamps.length * 2;
      this.pedLamps = new THREE.InstancedMesh(g, lampMat, n2);
      this.pedLamps.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n2 * 3), 3);
      this.pedLamps.frustumCulled = false;
      let k = 0;
      for (const { cw } of this.crosswalkLamps) for (const end of [0, 1]) {
        const ex = end ? cw.bx : cw.ax, ez = end ? cw.bz : cw.az;
        const ux = Math.sin(cw.angle), uz = Math.cos(cw.angle);
        const sgn = end ? 1 : -1;
        _m.makeTranslation(ex + ux * sgn * 0.9, Y_WALK + 2.62, ez + uz * sgn * 0.9);
        this.pedLamps.setMatrixAt(k++, _m);
      }
      this.group.add(this.pedLamps);
    }
    const g = P.build();
    this.geos.push(g);
    this.staticMesh = new THREE.Mesh(g, mats.props);
    this.staticMesh.castShadow = true;
    this.staticMesh.receiveShadow = true;
    this.group.add(this.staticMesh);
    // static instance transforms for lamps/caps/bars
    for (let i = 0; i < this.heads.length; i++) {
      const h = this.heads[i];
      const a = this.anchors[i];
      const fx = Math.sin(h.facing), fz = Math.cos(h.facing);
      for (let k = 0; k < 3; k++) {
        _m.makeTranslation(a.housing.x + fx * 0.2, a.housing.y + (1 - k) * 0.72, a.housing.z + fz * 0.2);
        this.lamps[k].setMatrixAt(i, _m);
      }
      _m.makeTranslation(a.housing.x, a.housing.y + HOUSING_H / 2 + 0.07, a.housing.z);
      this.caps.setMatrixAt(i, _m);
      // stop bar covering all controlled lanes
      const road = h.junction.roads.get(h.side)!;
      const nl = h.lanes.length;
      const width = nl * LANE_W - 0.3;
      _e.set(0, h.facing, 0);
      _q.setFromEuler(_e);
      _p.set(a.stopBar.x + fx * 1.4, 0.075, a.stopBar.z + fz * 1.4);
      _s.set(width, 1, 1.5);
      _m.compose(_p, _q, _s);
      this.bars.setMatrixAt(i, _m);
      void road; void SIDEWALK_W;
    }
    for (const im of [...this.lamps, this.caps, this.bars]) im.instanceMatrix.needsUpdate = true;
  }

  update(time: number, camera: THREE.Camera) {
    for (let i = 0; i < this.heads.length; i++) {
      const h = this.heads[i];
      const st = h.state;
      const ctrl = h.junction.signal;
      const mal = ctrl?.malfunction ?? false;
      const flash = mal ? (time * 1.4) % 1 < 0.5 : true;
      this.lamps[0].setColorAt(i, st === 'red' && flash ? COL.red : COL.redDim);
      this.lamps[1].setColorAt(i, (st === 'yellow' || mal) && flash ? COL.yellow : COL.yellowDim);
      this.lamps[2].setColorAt(i, st === 'green' && !mal ? COL.green : COL.greenDim);
      const active = mal ? (flash ? COL.yellow : COL.off) : st === 'red' ? COL.red : st === 'yellow' ? COL.yellow : COL.green;
      this.caps.setColorAt(i, active);
      // stop bar: brighter for hovered/selected, pulse on fresh change
      const fresh = Math.max(0, 1 - h.age * 2.5);
      const emph = h === this.hovered || h === this.selected ? 1.35 : 1;
      _c.copy(active).multiplyScalar((0.32 + fresh * 0.4) * emph);
      this.bars.setColorAt(i, _c);
      // halo billboard at the active lamp
      const a = this.anchors[i];
      const k = st === 'red' ? 0 : st === 'yellow' ? 1 : 2;
      const fx = Math.sin(h.facing), fz = Math.cos(h.facing);
      _p.set(a.housing.x + fx * 0.45, a.housing.y + (1 - (mal ? 1 : k)) * 0.72, a.housing.z + fz * 0.45);
      _q.copy(camera.quaternion);
      const sz = (1.9 + fresh * 1.6) * emph;
      _s.set(sz, sz, sz);
      _m.compose(_p, _q, _s);
      this.haloMesh.setMatrixAt(i, _m);
      _c.copy(active).multiplyScalar(0.28 + fresh * 0.3);
      this.haloMesh.setColorAt(i, _c);
    }
    for (const im of [...this.lamps, this.caps, this.bars, this.haloMesh]) {
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
    this.haloMesh.instanceMatrix.needsUpdate = true;
    if (this.pedLamps) {
      let k = 0;
      for (const { cw, ctrl } of this.crosswalkLamps) {
        const walk = ctrl.walkAllowed(cw);
        const left = ctrl.walkTimeLeft();
        const blink = walk && left < 4 ? (time * 3) % 1 < 0.5 : true;
        _c.setRGB(walk ? (blink ? 2.4 : 0.3) : 2.6, walk ? (blink ? 2.4 : 0.3) : 0.9, walk ? (blink ? 2.4 : 0.3) : 0.15);
        this.pedLamps.setColorAt(k++, _c);
        this.pedLamps.setColorAt(k++, _c);
      }
      if (this.pedLamps.instanceColor) this.pedLamps.instanceColor.needsUpdate = true;
    }
  }

  dispose() {
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    for (const im of [...this.lamps, this.caps, this.bars, this.haloMesh]) im.dispose();
    this.pedLamps?.dispose();
  }
}
