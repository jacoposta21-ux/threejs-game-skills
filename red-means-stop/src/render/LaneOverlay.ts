import * as THREE from 'three';
import type { SignalHead } from '../sim/Signals';
import { MeshBuilder } from './MeshBuilder';

/** Highlights the lanes and turning paths a hovered/selected signal head controls. */
export class LaneOverlay {
  mesh: THREE.Mesh;
  private mat: THREE.MeshBasicMaterial;
  private current: SignalHead | null = null;
  private currentState = '';

  constructor() {
    this.mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.mat);
    this.mesh.renderOrder = 3;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
  }

  show(head: SignalHead | null, time: number) {
    if (!head) {
      this.mesh.visible = false;
      this.current = null;
      return;
    }
    const key = head.state;
    if (head !== this.current || key !== this.currentState) {
      this.current = head;
      this.currentState = key;
      this.rebuild(head);
    }
    this.mesh.visible = true;
    this.mat.opacity = 0.42 + Math.sin(time * 5) * 0.12;
  }

  private rebuild(head: SignalHead) {
    const B = new MeshBuilder();
    const col = head.state === 'green' ? '#6dffb0' : head.state === 'yellow' ? '#ffd34d' : '#ff6a5a';
    B.color(col, 1.4);
    for (const lane of head.lanes) {
      const L = lane.length;
      const s0 = Math.max(0, L - 34);
      const pts = slicePts(lane.pts, lane.cum, s0, L);
      B.ribbon(pts, -1.25, 1.25, 0.075);
    }
    B.color('#ffffff', 1.25);
    for (const c of head.conns) {
      const pts = Array.from(c.pts);
      B.ribbon(pts, -0.22, 0.22, 0.08);
      // arrow head at the end
      const n = pts.length / 2;
      const ex = pts[n * 2 - 2], ez = pts[n * 2 - 1];
      const px = pts[n * 2 - 4], pz = pts[n * 2 - 3];
      let dx = ex - px, dz = ez - pz;
      const l = Math.hypot(dx, dz) || 1;
      dx /= l; dz /= l;
      const rx = -dz, rz = dx;
      const tip = [ex + dx * 1.1, 0.08, ez + dz * 1.1];
      const a = [ex + rx * 0.75, 0.08, ez + rz * 0.75], b = [ex - rx * 0.75, 0.08, ez - rz * 0.75];
      B.tri(tip[0], tip[1], tip[2], a[0], a[1], a[2], b[0], b[1], b[2]);
      B.tri(tip[0], tip[1], tip[2], b[0], b[1], b[2], a[0], a[1], a[2]);
    }
    this.mesh.geometry.dispose();
    this.mesh.geometry = B.build();
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}

function slicePts(pts: Float64Array, cum: Float64Array, s0: number, s1: number): number[] {
  const out: number[] = [];
  const n = cum.length;
  for (let i = 0; i < n; i++) {
    if (cum[i] < s0) {
      if (i + 1 < n && cum[i + 1] > s0) {
        const t = (s0 - cum[i]) / (cum[i + 1] - cum[i]);
        out.push(pts[i * 2] + (pts[i * 2 + 2] - pts[i * 2]) * t, pts[i * 2 + 1] + (pts[i * 2 + 3] - pts[i * 2 + 1]) * t);
      }
      continue;
    }
    if (cum[i] > s1) break;
    out.push(pts[i * 2], pts[i * 2 + 1]);
  }
  return out;
}
