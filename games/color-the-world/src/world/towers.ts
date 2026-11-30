// Seven unique Chromatic Towers. Grey and dormant until activated at 90% district restoration.
import * as THREE from 'three';
import type { WorldCtx } from './kit';
import { DISTRICTS, type DistrictId } from './layout';
import { composeGeometry, RestorableKind, type PartSpec } from '../paint/Restorables';
import { box, cone, cyl, ico, M } from './shapes';

export interface TowerModel {
  district: DistrictId;
  group: THREE.Group;
  kind: RestorableKind;
  core: THREE.Mesh;
  beacon: THREE.Mesh;
  pos: THREE.Vector3;
  height: number;
  name: string;
}

function design(id: DistrictId): { parts: PartSpec[]; height: number; name: string } {
  const p: PartSpec[] = [];
  const base = (r: number, c: string) => {
    p.push({ geometry: cyl(r, r * 1.15, 0.8, 8), color: '#d8d0c4' });
    p.push({ geometry: cyl(r * 0.9, r, 0.4, 8), matrix: M(0, 0.8, 0), color: c });
  };
  switch (id) {
    case 'village': {
      base(3, '#c4553f');
      p.push({ geometry: box(3.2, 8, 3.2), matrix: M(0, 1.2, 0), color: '#f4d6a0' });
      p.push({ geometry: box(3.8, 0.5, 3.8), matrix: M(0, 9.2, 0), color: '#ffffff' });
      p.push({ geometry: box(2.4, 4, 2.4), matrix: M(0, 9.7, 0), color: '#a9cfe8' });
      for (const r of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) p.push({ geometry: cyl(0.9, 0.9, 0.1, 12), matrix: M(Math.sin(r) * 1.25, 11.6, Math.cos(r) * 1.25, r, 1, 1, 1, Math.PI / 2), color: '#fffaf0' });
      p.push({ geometry: cone(2.0, 3.2, 4), matrix: M(0, 13.7, 0, Math.PI / 4), color: '#c4553f' });
      return { parts: p, height: 19, name: 'Chromatic Clock' };
    }
    case 'farm': {
      base(3, '#e8c547');
      p.push({ geometry: cyl(1.6, 2.6, 10, 8), matrix: M(0, 1.2, 0), color: '#f3e3c3' });
      p.push({ geometry: cone(2.1, 2.5, 8), matrix: M(0, 11.2, 0), color: '#8d3b2f' });
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.4;
        p.push({ geometry: box(0.9, 5.5, 0.12), matrix: M(Math.cos(a) * 0.1, 9.5, 2.0, 0, 1, 1, 1, 0, a), color: i % 2 ? '#ffffff' : '#e8c547' });
      }
      return { parts: p, height: 18, name: 'Harvest Spire' };
    }
    case 'forest': {
      base(4, '#5fb36a');
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        p.push({ geometry: box(1.0, 4 + (i % 2) * 1.5, 0.8), matrix: M(Math.cos(a) * 3.4, 1.2, Math.sin(a) * 3.4, -a), color: '#9a8f86' });
      }
      p.push({ geometry: cyl(0.7, 1.3, 9, 7), matrix: M(0, 1.2, 0), color: '#7a5236' });
      p.push({ geometry: ico(2.6, 0), matrix: M(0, 11, 0, 0, 1, 0.8, 1), color: '#4f9a4f' });
      p.push({ geometry: ico(1.7, 0), matrix: M(1.4, 12.5, 0.6), color: '#6dbb58' });
      return { parts: p, height: 17, name: 'Elder Monument' };
    }
    case 'harbor': {
      base(3, '#3fb7c9');
      for (let i = 0; i < 5; i++) p.push({ geometry: cyl(2.0 - (i + 1) * 0.2, 2.0 - i * 0.2, 2.4, 10), matrix: M(0, 1.2 + i * 2.4, 0), color: i % 2 ? '#e0644f' : '#ffffff' });
      p.push({ geometry: cyl(1.6, 1.6, 0.3, 10), matrix: M(0, 13.2, 0), color: '#2f5f8a' });
      p.push({ geometry: cone(1.3, 1.6, 10), matrix: M(0, 16, 0), color: '#e0644f' });
      return { parts: p, height: 19, name: 'Tide Beacon' };
    }
    case 'city': {
      base(3, '#b07de8');
      p.push({ geometry: box(3, 10, 3), matrix: M(0, 1.2, 0, Math.PI / 4), color: '#8fa8c8' });
      p.push({ geometry: box(2.2, 6, 2.2), matrix: M(0, 11.2, 0, 0), color: '#c9b6e4' });
      p.push({ geometry: cyl(0.1, 0.18, 6, 5), matrix: M(0, 20, 0), color: '#f4f4f8' });
      for (let i = 0; i < 6; i++) p.push({ geometry: box(3.2, 0.25, 3.2), matrix: M(0, 2.5 + i * 1.6, 0, Math.PI / 4), color: '#ffd166' });
      return { parts: p, height: 24, name: 'Neon Spire' };
    }
    case 'industry': {
      base(3.5, '#e46d4f');
      p.push({ geometry: cyl(2.0, 2.4, 8, 10), matrix: M(0, 1.2, 0), color: '#8fa3ad' });
      for (let i = 0; i < 4; i++) p.push({ geometry: cyl(2.6, 2.6, 0.4, 10), matrix: M(0, 2.5 + i * 1.8, 0), color: '#f2c14e' });
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        p.push({ geometry: box(0.3, 7, 1.4), matrix: M(Math.cos(a) * 2.6, 1.2, Math.sin(a) * 2.6, -a), color: '#e46d4f' });
      }
      p.push({ geometry: cyl(1.2, 2.0, 2, 10), matrix: M(0, 9.2, 0), color: '#5c6b73' });
      return { parts: p, height: 16, name: 'Prism Reactor' };
    }
    case 'mountain': {
      base(3.5, '#8fb4ff');
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        p.push({ geometry: box(0.5, 10, 0.5), matrix: M(Math.cos(a) * 2.2, 1.2, Math.sin(a) * 2.2, -a, 1, 1, 1, 0, Math.cos(a) * 0.2), color: '#eef2f6' });
      }
      p.push({ geometry: new THREE.TorusGeometry(3.6, 0.15, 6, 32).toNonIndexed(), matrix: M(0, 12, 0, 0, 1, 1, 1, 1.2), color: '#c38fff' });
      p.push({ geometry: new THREE.TorusGeometry(4.4, 0.12, 6, 32).toNonIndexed(), matrix: M(0, 12, 0, 0.9, 1, 1, 1, 0.5), color: '#ffd166' });
      return { parts: p, height: 20, name: 'Astral Prism' };
    }
  }
}

export function buildTowers(ctx: WorldCtx): TowerModel[] {
  const out: TowerModel[] = [];
  for (const d of DISTRICTS) {
    const { x, z } = d.tower;
    let y = ctx.h(x, z) - 0.2;
    if (d.id === 'mountain') y = ctx.h(x, z) - 0.2;
    ctx.forceClaim(x, z, 5);
    const spec = design(d.id);
    const geo = composeGeometry(spec.parts);
    const kind = new RestorableKind(`tower-${d.id}`, geo, 1);
    kind.mesh.setMatrixAt(0, new THREE.Matrix4());
    kind.count = 1;
    kind.mesh.count = 1;
    const group = new THREE.Group();
    group.position.set(x, y, z);
    group.add(kind.mesh);
    // floating crystal core
    const coreMat = new THREE.MeshStandardMaterial({ color: '#9a9a9a', emissive: '#000000', roughness: 0.2, metalness: 0.2, flatShading: true });
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(1.5, 0), coreMat);
    core.position.y = spec.height + 1.5;
    core.castShadow = true;
    group.add(core);
    // beacon (shown when activation is available)
    const beaconMat = new THREE.MeshBasicMaterial({ color: '#ffd166', transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 2.4, 120, 12, 1, true), beaconMat);
    beacon.position.y = 60;
    beacon.visible = false;
    group.add(beacon);
    // collider for the plinth/body
    ctx.b.addCollider(cyl(2.6, 2.6, spec.height * 0.6, 8), M(x, y, z));
    ctx.interactables.push({ id: `tower-${d.id}`, pos: new THREE.Vector3(x, y + 1, z), radius: 6, label: spec.name, action: () => {} });
    out.push({ district: d.id, group, kind, core, beacon, pos: new THREE.Vector3(x, y, z), height: spec.height, name: spec.name });
  }
  return out;
}
