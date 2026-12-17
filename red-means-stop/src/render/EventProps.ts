import * as THREE from 'three';
import { MeshBuilder } from './MeshBuilder';

/** Roadwork sites (cones, barrier, worker sign) and the duck family used by dynamic events. */
export class EventProps {
  readonly group = new THREE.Group();
  private siteGeo: THREE.BufferGeometry;
  private duckGeo: THREE.BufferGeometry;
  private mat: THREE.MeshStandardMaterial;
  private sites = new Map<number, THREE.Mesh>();
  private ducks: THREE.InstancedMesh;
  private _m = new THREE.Matrix4();
  private _q = new THREE.Quaternion();
  private _p = new THREE.Vector3();
  private _s = new THREE.Vector3(1, 1, 1);
  private _y = new THREE.Vector3(0, 1, 0);

  constructor() {
    this.group.name = 'event-props';
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0 });
    // roadworks: ring of cones, striped barrier and a yellow sign
    const b = new MeshBuilder();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const x = Math.cos(a) * 2.1, z = Math.sin(a) * 2.1;
      b.color(0xf06a1d);
      b.cylinder(x, 0, z, 0.28, 0.04, 0.85, 8);
      b.color(0xf4f4f0);
      b.cylinder(x, 0.38, z, 0.19, 0.13, 0.16, 8);
      b.color(0x2b2b2b);
      b.box(x, 0.04, z, 0.62, 0.08, 0.62, 0);
    }
    for (let k = 0; k < 4; k++) {
      b.color(k % 2 ? 0xf4f4f0 : 0xe2342b);
      b.box(-0.9 + k * 0.6, 0.95, 0, 0.6, 0.28, 0.12, 0);
    }
    b.color(0x3a3a40);
    b.box(-1.15, 0.45, 0, 0.1, 0.9, 0.1, 0);
    b.box(1.15, 0.45, 0, 0.1, 0.9, 0.1, 0);
    // sign
    b.color(0x3a3a40);
    b.box(0.9, 0.7, 1.0, 0.08, 1.4, 0.08, 0);
    b.color(0xf2c230);
    b.box(0.9, 1.55, 1.0, 0.75, 0.75, 0.06, Math.PI / 4);
    // dirt patch + jackhammer worker silhouette
    b.color(0x6b5a45);
    b.flatRect(0, 0, 2.4, 1.6, 0.025, 0.3);
    b.color(0xf06a1d);
    b.box(-0.5, 0.75, -0.6, 0.42, 0.62, 0.3, 0);
    b.color(0x2c3e63);
    b.box(-0.5, 0.25, -0.6, 0.36, 0.5, 0.26, 0);
    b.color(0xe0b13a);
    b.ball(-0.5, 1.25, -0.6, 0.2, 8);
    this.siteGeo = b.build(false);
    // duck: body, head, beak
    const d = new MeshBuilder();
    d.color(0xf4f0e2);
    d.ball(0, 0.22, 0, 0.24, 8);
    d.ball(0, 0.48, 0.17, 0.14, 8);
    d.color(0xf0a020);
    d.box(0, 0.46, 0.33, 0.1, 0.05, 0.14, 0);
    this.duckGeo = d.build(false);
    this.ducks = new THREE.InstancedMesh(this.duckGeo, this.mat, 5);
    this.ducks.count = 0;
    this.ducks.castShadow = true;
    this.ducks.frustumCulled = false;
    this.group.add(this.ducks);
  }

  roadworks(x: number, z: number, on: boolean, id: number) {
    if (on) {
      const m = new THREE.Mesh(this.siteGeo, this.mat);
      m.position.set(x, 0, z);
      m.rotation.y = (id * 1.7) % Math.PI;
      m.castShadow = true;
      m.receiveShadow = true;
      this.group.add(m);
      this.sites.set(id, m);
    } else {
      const m = this.sites.get(id);
      if (m) { this.group.remove(m); this.sites.delete(id); }
    }
  }

  setDucks(list: { x: number; z: number; h: number }[], time: number) {
    this.ducks.count = list.length;
    list.forEach((d, i) => {
      const sc = i === 0 ? 1.35 : 0.8;
      const bob = Math.abs(Math.sin(time * 9 + i)) * 0.06;
      this._q.setFromAxisAngle(this._y, d.h + Math.sin(time * 6 + i) * 0.15);
      this._p.set(d.x, bob, d.z);
      this._s.setScalar(sc);
      this._m.compose(this._p, this._q, this._s);
      this.ducks.setMatrixAt(i, this._m);
    });
    this.ducks.instanceMatrix.needsUpdate = true;
  }

  clear() {
    for (const m of this.sites.values()) this.group.remove(m);
    this.sites.clear();
    this.ducks.count = 0;
  }

  dispose() {
    this.clear();
    this.siteGeo.dispose();
    this.duckGeo.dispose();
    this.mat.dispose();
  }
}
