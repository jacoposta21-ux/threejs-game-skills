import * as THREE from 'three';
import { angleLerp } from '../core/math';
import type { PedSim } from '../sim/PedSim';
import { MeshBuilder } from './MeshBuilder';

const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const _c = new THREE.Color();

/** Instanced toy-figure pedestrians: torso, head (+hair), two swinging legs, optional umbrella. */
export class PedRenderer {
  group = new THREE.Group();
  private torso: THREE.InstancedMesh;
  private head: THREE.InstancedMesh;
  private hair: THREE.InstancedMesh;
  private legs: THREE.InstancedMesh;
  private umbrella: THREE.InstancedMesh;
  private cap = 0;
  private mat: THREE.MeshStandardMaterial;
  private geos: THREE.BufferGeometry[] = [];

  constructor() {
    this.group.name = 'peds';
    this.mat = new THREE.MeshStandardMaterial({ roughness: 0.75 });
    const tb = new MeshBuilder();
    tb.color('#ffffff');
    tb.taper(-0.24, 0.24, -0.15, 0.15, 0, -0.27, 0.27, -0.16, 0.16, 0.66, 0, 0, 0, 0, true);
    // arms
    tb.box(0.33, 0.36, 0, 0.12, 0.6, 0.14);
    tb.box(-0.33, 0.36, 0, 0.12, 0.6, 0.14);
    const torsoGeo = tb.build();
    const hb = new MeshBuilder();
    hb.color('#ffffff');
    hb.ball(0, 0, 0, 0.2, 8, 6);
    const headGeo = hb.build();
    const hairB = new MeshBuilder();
    hairB.color('#ffffff');
    hairB.ball(0, 0.04, -0.02, 0.215, 8, 3, 0.85);
    const hairGeo = hairB.build();
    const lb = new MeshBuilder();
    lb.color('#ffffff');
    lb.box(0, -0.4, 0, 0.16, 0.8, 0.18, 0, true);
    lb.color('#3a3030');
    lb.box(0, -0.78, 0.05, 0.17, 0.08, 0.28, 0, true);
    const legGeo = lb.build();
    const ub = new MeshBuilder();
    ub.color('#ffffff');
    ub.cylinder(0, 0, 0, 0.75, 0.0, 0.35, 8, false);
    ub.color('#3a3a40');
    ub.cylinder(0, -0.9, 0, 0.025, 0.025, 0.95, 4, false);
    const umbGeo = ub.build();
    this.geos.push(torsoGeo, headGeo, hairGeo, legGeo, umbGeo);
    const vmat = new THREE.MeshStandardMaterial({ roughness: 0.75, vertexColors: true });
    this.torso = this.mk(torsoGeo, vmat);
    this.head = this.mk(headGeo, vmat);
    this.hair = this.mk(hairGeo, vmat);
    this.legs = this.mk(legGeo, vmat);
    this.umbrella = this.mk(umbGeo, vmat);
    this.torso.castShadow = true;
    this.mat.dispose();
    this.mat = vmat;
    this.ensure(64);
  }

  private mk(g: THREE.BufferGeometry, m: THREE.Material) {
    const im = new THREE.InstancedMesh(g, m, 1);
    im.count = 0;
    im.frustumCulled = false;
    this.group.add(im);
    return im;
  }

  private ensure(n: number) {
    if (n <= this.cap) return;
    let cap = Math.max(64, this.cap);
    while (cap < n) cap *= 2;
    const rebuild = (old: THREE.InstancedMesh, mult: number) => {
      const im = new THREE.InstancedMesh(old.geometry, old.material, cap * mult);
      im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * mult * 3).fill(1), 3);
      im.count = 0;
      im.frustumCulled = false;
      im.castShadow = old.castShadow;
      this.group.remove(old);
      old.dispose();
      this.group.add(im);
      return im;
    };
    this.torso = rebuild(this.torso, 1);
    this.head = rebuild(this.head, 1);
    this.hair = rebuild(this.hair, 1);
    this.legs = rebuild(this.legs, 2);
    this.umbrella = rebuild(this.umbrella, 1);
    this.cap = cap;
  }

  update(sim: PedSim, alpha: number, time: number) {
    this.ensure(sim.peds.length);
    let i = 0, u = 0;
    for (const p of sim.peds) {
      const x = p.px + (p.x - p.px) * alpha;
      const z = p.pz + (p.z - p.pz) * alpha;
      const h = angleLerp(p.ph, p.h, alpha);
      const s = p.scale * 1.12 * Math.max(0.01, p.fade);
      const moving = p.state === 'walk' || p.state === 'cross';
      const swing = moving ? Math.sin(p.phase) * 0.55 : 0;
      const bob = moving ? Math.abs(Math.cos(p.phase)) * 0.05 : 0;
      const fallen = p.state === 'fallen';
      const tilt = fallen ? Math.min(1.35, (2.8 - p.fallT) * 6) * (p.fallT > 0.6 ? 1 : p.fallT / 0.6) : 0;
      // root transform: position, heading, optional fall-over tilt (sideways, cartoon style)
      _e.set(0, h, tilt, 'YXZ');
      _q.setFromEuler(_e);
      _p.set(x, 0.16 + bob, z);
      _s.set(s, s, s);
      _m.compose(_p, _q, _s);
      // torso sits on the hips at 0.82
      _m2.makeTranslation(0, 0.82, 0);
      this.torso.setMatrixAt(i, _m2.premultiply(_m));
      _c.set(p.shirt);
      this.torso.setColorAt(i, _c);
      _m2.makeTranslation(0, 1.7, 0);
      this.head.setMatrixAt(i, _m2.premultiply(_m));
      _c.set(p.skin);
      this.head.setColorAt(i, _c);
      _m2.makeTranslation(0, 1.72, 0);
      this.hair.setMatrixAt(i, _m2.premultiply(_m));
      _c.set(p.hair);
      this.hair.setColorAt(i, _c);
      for (let k = 0; k < 2; k++) {
        const sx = k ? 0.12 : -0.12;
        _m2.makeRotationX(k ? swing : -swing).setPosition(sx, 0.84, 0);
        this.legs.setMatrixAt(i * 2 + k, _m2.premultiply(_m));
        _c.set(p.pants);
        this.legs.setColorAt(i * 2 + k, _c);
      }
      if (p.umbrella && !fallen) {
        _m2.makeTranslation(0.15, 2.35, 0.05);
        this.umbrella.setMatrixAt(u, _m2.premultiply(_m));
        _c.set(p.shirt).offsetHSL(0.1, 0, 0.05);
        this.umbrella.setColorAt(u, _c);
        u++;
      }
      i++;
    }
    for (const [im, n] of [[this.torso, i], [this.head, i], [this.hair, i], [this.legs, i * 2], [this.umbrella, u]] as [THREE.InstancedMesh, number][]) {
      im.count = n;
      im.visible = n > 0;
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
    void time;
  }

  dispose() {
    for (const g of this.geos) g.dispose();
    this.mat.dispose();
    for (const im of [this.torso, this.head, this.hair, this.legs, this.umbrella]) im.dispose();
  }
}
