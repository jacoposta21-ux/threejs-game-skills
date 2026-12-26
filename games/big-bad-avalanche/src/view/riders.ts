import * as THREE from 'three';
import type { RiderId } from '../sim/config';
import { Kit } from './geo';

/*
 * Riders face -Z (downhill). Built as three pieces so arms and head can move:
 * body (with board), head, and one arm mirrored for the other side.
 */
export interface RiderParts { body: THREE.BufferGeometry; head: THREE.BufferGeometry; arm: THREE.BufferGeometry; headY: number; armY: number; armX: number }

interface Look { board: string; stripe: string }
const BOARD: Record<RiderId, Look> = {
  yeti: { board: '#f0372f', stripe: '#ffffff' }, penguin: { board: '#ffc52e', stripe: '#26304a' }, goat: { board: '#3f8fe0', stripe: '#ffffff' }, nonna: { board: '#8a4f2a', stripe: '#ffd9a0' },
  astro: { board: '#ffffff', stripe: '#ff7a1f' }, gnome: { board: '#4aa84a', stripe: '#ffc52e' }, snowman: { board: '#7c4a9c', stripe: '#ffffff' }, imp: { board: '#26203a', stripe: '#ff5a12' }, gold: { board: '#ffffff', stripe: '#ffc52e' },
};

function board(k: Kit, l: Look): void {
  k.box(0.78, 0.12, 2.3, l.board, 0, 0, 0).box(0.72, 0.12, 0.5, l.board, 0, 0.09, -1.3, { r: [0.45, 0, 0] }).box(0.72, 0.12, 0.5, l.board, 0, 0.09, 1.3, { r: [-0.45, 0, 0] });
  k.box(0.2, 0.05, 2.2, l.stripe, 0, 0.11, 0).box(0.8, 0.05, 0.16, l.stripe, 0, 0.11, 0.85).box(0.8, 0.05, 0.16, l.stripe, 0, 0.11, -0.85);
}
function eyes(k: Kit, y: number, z: number, gap: number, r = 0.1): void {
  for (const s of [-1, 1]) k.ico(r * 1.5, 1, '#ffffff', s * gap, y, z).ico(r, 0, '#1d2236', s * gap, y, z - r * 0.95);
}

function furry(fur: string, shade: string, skin: string, horn: string, board1: Look, scarf: string): RiderParts {
  const b = new Kit();
  board(b, board1);
  for (const s of [-1, 1]) b.cyl(0.28, 0.34, 0.6, 7, fur, s * 0.36, 0.14, s * 0.3).ico(0.32, 0, shade, s * 0.36, 0.2, s * 0.3 - 0.08, { s: [1, 0.6, 1.3] });
  b.ico(0.86, 1, fur, 0, 1.3, 0, { s: [1, 1.02, 0.88], lump: 0.12 }).ico(0.56, 1, shade, 0, 1.18, -0.44, { s: [1, 1.05, 0.6] });
  for (let i = 0; i < 9; i += 1) { const a = i * 0.7; b.cone(0.2, 0.4, 4, i % 2 ? fur : shade, Math.cos(a) * 0.7, 0.78 + (i % 3) * 0.28, Math.sin(a) * 0.62, { r: [Math.PI, 0, 0] }); }
  b.torus(0.5, 0.17, 9, scarf, 0, 2.02, 0, { r: [Math.PI / 2, 0, 0] }).box(0.28, 0.95, 0.12, scarf, 0.34, 1.32, 0.72, { r: [0.35, 0, 0.2] }).box(0.26, 0.8, 0.12, scarf, 0.02, 1.45, 0.8, { r: [0.5, 0, -0.15] });
  const h = new Kit();
  h.ico(0.68, 1, fur, 0, 0.42, 0, { lump: 0.1 }).ico(0.5, 1, skin, 0, 0.36, -0.32, { s: [0.95, 0.86, 0.7] });
  h.box(1.02, 0.36, 0.2, '#26304a', 0, 0.42, -0.6).box(0.42, 0.24, 0.1, '#ffb52e', -0.24, 0.48, -0.7, { glow: 0.4 }).box(0.42, 0.24, 0.1, '#ffb52e', 0.24, 0.48, -0.7, { glow: 0.4 }).torus(0.68, 0.08, 12, '#26304a', 0, 0.6, 0, { r: [Math.PI / 2, 0, 0] });
  h.box(0.5, 0.12, 0.1, '#5c1f2a', 0, 0.08, -0.66).box(0.12, 0.14, 0.1, '#ffffff', -0.16, 0.02, -0.7).box(0.12, 0.14, 0.1, '#ffffff', 0.16, 0.02, -0.7);
  for (const s of [-1, 1]) h.cone(0.17, 0.5, 6, horn, s * 0.52, 0.98, 0, { r: [0, 0, -s * 0.65] }).cone(0.11, 0.34, 6, horn, s * 0.7, 1.26, 0, { r: [0, 0, s * 0.2] });
  h.cone(0.2, 0.5, 5, fur, 0, 0.98, 0.1).cone(0.16, 0.42, 5, shade, 0.2, 0.94, 0.16, { r: [0, 0, -0.4] }).cone(0.16, 0.42, 5, shade, -0.2, 0.94, 0.16, { r: [0, 0, 0.4] });
  const a = new Kit();
  a.cyl(0.22, 0.27, 0.95, 7, fur, 0, -0.88, 0).ico(0.32, 0, shade, 0, -0.98, 0).cone(0.18, 0.34, 4, shade, 0.16, -0.5, 0, { r: [0, 0, -2.4] });
  return { body: b.build(0.1), head: h.build(0), arm: a.build(0), headY: 2.05, armY: 1.75, armX: 0.78 };
}

const MAKE: Record<RiderId, () => RiderParts> = {
  yeti: () => furry('#f7fbff', '#bcd9f2', '#7fb4e8', '#ffd9a0', BOARD.yeti, '#f0372f'),
  gold: () => furry('#ffc52e', '#ff9d1e', '#fff3b0', '#ffffff', BOARD.gold, '#7c4a9c'),
  penguin: () => {
    const b = new Kit(); board(b, BOARD.penguin);
    for (const s of [-1, 1]) b.box(0.44, 0.16, 0.66, '#ff9d1e', s * 0.3, 0.14, s * 0.2);
    b.ico(0.8, 1, '#26304a', 0, 1.12, 0, { s: [0.96, 1.15, 0.9] }).ico(0.64, 1, '#ffffff', 0, 1.02, -0.28, { s: [0.92, 1.12, 0.8] }).cone(0.3, 0.4, 5, '#26304a', 0, 0.42, 0.7, { r: [1.9, 0, 0] });
    b.torus(0.46, 0.15, 9, '#38c6c0', 0, 1.9, 0, { r: [Math.PI / 2, 0, 0] }).box(0.26, 0.9, 0.12, '#38c6c0', 0.26, 1.22, 0.76, { r: [0.3, 0, 0.2] });
    const h = new Kit(); h.ico(0.62, 1, '#26304a', 0, 0.42, 0).ico(0.44, 1, '#ffffff', -0.18, 0.36, -0.28, { s: [0.7, 0.9, 0.7] }).ico(0.44, 1, '#ffffff', 0.18, 0.36, -0.28, { s: [0.7, 0.9, 0.7] }); eyes(h, 0.48, -0.55, 0.2);
    h.cone(0.2, 0.46, 5, '#ff9d1e', 0, 0.28, -0.78, { r: [-Math.PI / 2, 0, 0] }).cone(0.5, 0.8, 8, '#f0372f', 0.05, 0.74, 0.1, { r: [0.25, 0, 0] }).cyl(0.56, 0.58, 0.2, 9, '#ffffff', 0, 0.7, 0).ico(0.17, 0, '#ffffff', 0.05, 1.22, 0.24);
    const a = new Kit(); a.ico(0.5, 1, '#26304a', 0, -0.42, 0, { s: [0.3, 1.1, 0.62] });
    return { body: b.build(0.1), head: h.build(0), arm: a.build(0), headY: 1.86, armY: 1.62, armX: 0.8 };
  },
  goat: () => {
    const b = new Kit(); board(b, BOARD.goat);
    for (const s of [-1, 1]) b.box(0.26, 0.7, 0.26, '#e8dccb', s * 0.32, 0.12, s * 0.25).box(0.28, 0.16, 0.3, '#5c4a3a', s * 0.32, 0.12, s * 0.25);
    b.ico(0.76, 1, '#f7f0e2', 0, 1.3, 0, { s: [0.95, 1.1, 0.85], lump: 0.16 }).box(1.24, 0.6, 1.06, '#2f6fb0', 0, 1.18, 0).box(0.4, 0.5, 1.12, '#ffc52e', 0, 1.24, 0).ico(0.2, 0, '#ffffff', 0, 0.92, 0.72);
    const h = new Kit(); h.ico(0.5, 1, '#f7f0e2', 0, 0.42, 0).box(0.44, 0.42, 0.66, '#f7f0e2', 0, 0.12, -0.5).box(0.36, 0.2, 0.12, '#e9a6a0', 0, 0.24, -0.84).cone(0.17, 0.5, 5, '#e3d3bd', 0, -0.2, -0.6, { r: [Math.PI, 0, 0] }); eyes(h, 0.56, -0.42, 0.26);
    for (const s of [-1, 1]) for (let i = 0; i < 4; i += 1) h.cyl(0.13 - i * 0.02, 0.15 - i * 0.02, 0.26, 6, '#8b7355', s * (0.28 + i * 0.14), 0.88 + Math.sin(i * 0.8) * 0.26, 0.1 + i * 0.2, { r: [0.7 + i * 0.5, 0, -s * 0.5] });
    for (const s of [-1, 1]) h.box(0.4, 0.14, 0.2, '#e3d3bd', s * 0.6, 0.42, 0.06, { r: [0, 0, -s * 0.4] });
    const a = new Kit(); a.box(0.24, 0.78, 0.26, '#f7f0e2', 0, -0.8, 0).box(0.27, 0.18, 0.3, '#5c4a3a', 0, -0.92, 0);
    return { body: b.build(0.1), head: h.build(0), arm: a.build(0), headY: 1.92, armY: 1.8, armX: 0.7 };
  },
  nonna: () => {
    const b = new Kit(); board(b, BOARD.nonna);
    for (const s of [-1, 1]) b.box(0.24, 0.4, 0.4, '#5a3a4a', s * 0.26, 0.12, s * 0.2);
    b.cone(0.95, 1.6, 9, '#7c4a9c', 0, 0.3, 0).box(0.7, 0.8, 0.12, '#fff6e6', 0, 0.45, -0.66, { r: [0.35, 0, 0] }).ico(0.56, 1, '#7c4a9c', 0, 1.42, 0, { s: [1.05, 0.95, 0.9] }).cone(0.86, 0.72, 5, '#f29c94', 0, 1.38, 0.08, {}).ico(0.1, 0, '#ffc52e', 0, 1.66, -0.54);
    const h = new Kit(); h.ico(0.5, 1, '#ffcfa3', 0, 0.4, 0).ico(0.55, 1, '#d9dce6', 0, 0.54, 0.14, { s: [1, 0.92, 0.9] }).ico(0.3, 1, '#d9dce6', 0, 1.02, 0.26);
    eyes(h, 0.44, -0.44, 0.19, 0.08); for (const s of [-1, 1]) h.torus(0.18, 0.045, 10, '#26304a', s * 0.2, 0.44, -0.54); h.ico(0.1, 0, '#f2a07a', 0, 0.32, -0.54).box(0.26, 0.07, 0.06, '#c0392b', 0, 0.16, -0.48);
    const a = new Kit(); a.cyl(0.17, 0.2, 0.7, 7, '#7c4a9c', 0, -0.68, 0).ico(0.17, 0, '#ffcfa3', 0, -0.76, 0).cyl(0.09, 0.09, 1.1, 7, '#c98a4a', 0, -0.86, -0.2, { r: [Math.PI / 2, 0, 0] });
    return { body: b.build(0.1), head: h.build(0), arm: a.build(0), headY: 1.82, armY: 1.66, armX: 0.62 };
  },
  astro: () => {
    const b = new Kit(); board(b, BOARD.astro);
    for (const s of [-1, 1]) b.cyl(0.25, 0.29, 0.66, 8, '#f3f6fb', s * 0.32, 0.12, s * 0.25).cyl(0.31, 0.31, 0.16, 8, '#ff7a1f', s * 0.32, 0.12, s * 0.25);
    b.ico(0.72, 1, '#f3f6fb', 0, 1.24, 0, { s: [1, 1, 0.86] }).box(0.62, 0.36, 0.14, '#59657d', 0, 1.14, -0.6).box(0.12, 0.12, 0.1, '#f0372f', -0.16, 1.28, -0.68, { glow: 1 }).box(0.12, 0.12, 0.1, '#7dff9a', 0.16, 1.28, -0.68, { glow: 1 });
    b.box(1, 1.1, 0.5, '#c6d0de', 0, 0.8, 0.66).cyl(0.2, 0.26, 0.4, 7, '#59657d', -0.28, 0.5, 0.7).cyl(0.2, 0.26, 0.4, 7, '#59657d', 0.28, 0.5, 0.7).box(0.8, 0.14, 0.54, '#ff7a1f', 0, 1.5, 0.66);
    const h = new Kit(); h.ico(0.68, 2, '#f3f6fb', 0, 0.45, 0).ico(0.54, 1, '#2f4a8f', 0, 0.46, -0.24, { s: [1, 0.84, 0.86], glow: 0.35 }).box(0.24, 0.1, 0.06, '#d8ecff', -0.2, 0.66, -0.66, { r: [0, 0, 0.3], glow: 0.8 }).cyl(0.04, 0.04, 0.46, 5, '#59657d', 0.46, 0.95, 0).ico(0.1, 0, '#f0372f', 0.46, 1.44, 0, { glow: 1 }); for (const s of [-1, 1]) h.cyl(0.2, 0.2, 0.18, 8, '#ff7a1f', s * 0.68, 0.45, 0, { r: [0, 0, Math.PI / 2] });
    const a = new Kit(); a.cyl(0.21, 0.24, 0.8, 8, '#f3f6fb', 0, -0.78, 0).ico(0.26, 0, '#ff7a1f', 0, -0.86, 0).cyl(0.26, 0.26, 0.1, 8, '#59657d', 0, -0.62, 0);
    return { body: b.build(0.1), head: h.build(0), arm: a.build(0), headY: 1.84, armY: 1.68, armX: 0.76 };
  },
  gnome: () => {
    const b = new Kit(); board(b, BOARD.gnome);
    for (const s of [-1, 1]) b.box(0.34, 0.34, 0.6, '#5c3a22', s * 0.3, 0.12, s * 0.2);
    b.ico(0.72, 1, '#2f6fb0', 0, 0.94, 0, { s: [1.05, 0.95, 0.95] }).torus(0.72, 0.09, 10, '#5c3a22', 0, 0.86, 0, { r: [Math.PI / 2, 0, 0] }).box(0.26, 0.22, 0.1, '#ffc52e', 0, 0.76, -0.76, { glow: 0.2 });
    const h = new Kit(); h.ico(0.5, 1, '#ffcfa3', 0, 0.36, 0).ico(0.54, 1, '#ffffff', 0, 0.02, -0.26, { s: [0.95, 1, 0.7], lump: 0.2 }).ico(0.17, 0, '#f2977a', 0, 0.34, -0.54); eyes(h, 0.52, -0.42, 0.2, 0.08);
    h.cone(0.66, 1.6, 8, '#f0372f', 0, 0.6, 0.04).cyl(0.68, 0.7, 0.18, 9, '#ffffff', 0, 0.56, 0.04).ico(0.17, 0, '#ffc52e', 0, 2.2, 0.04, { glow: 0.3 });
    const a = new Kit(); a.cyl(0.18, 0.21, 0.6, 7, '#2f6fb0', 0, -0.58, 0).ico(0.2, 0, '#ffffff', 0, -0.66, 0);
    return { body: b.build(0.1), head: h.build(0), arm: a.build(0), headY: 1.46, armY: 1.24, armX: 0.74 };
  },
  snowman: () => {
    const b = new Kit(); board(b, BOARD.snowman);
    b.ico(0.78, 1, '#ffffff', 0, 0.8, 0, { jitter: 0.02 }).ico(0.58, 1, '#ffffff', 0, 1.66, 0, { jitter: 0.02 }); for (let i = 0; i < 3; i += 1) b.ico(0.08, 0, '#26304a', 0, 1.36 + i * 0.24, -0.56);
    b.cone(0.95, 1.3, 7, '#7c4a9c', 0, 0.75, 0.32, { r: [0.22, 0, 0] }).torus(0.42, 0.13, 9, '#ffc52e', 0, 2.08, 0, { r: [Math.PI / 2, 0, 0] });
    const h = new Kit(); h.ico(0.5, 1, '#ffffff', 0, 0.38, 0, { jitter: 0.02 }).cone(0.12, 0.7, 6, '#ff8a2a', 0, 0.38, -0.72, { r: [-Math.PI / 2, 0, 0] }); eyes(h, 0.52, -0.42, 0.18, 0.07); h.torus(0.18, 0.03, 10, '#ffc52e', 0.2, 0.52, -0.5);
    h.cyl(0.62, 0.62, 0.1, 10, '#26304a', 0, 0.76, 0).cyl(0.4, 0.4, 0.7, 10, '#26304a', 0, 0.82, 0).cyl(0.42, 0.42, 0.14, 10, '#7c4a9c', 0, 0.86, 0);
    const a = new Kit(); a.box(0.09, 0.95, 0.09, '#7a4b2c', 0, -0.95, 0).box(0.07, 0.34, 0.07, '#7a4b2c', 0.12, -1.02, 0, { r: [0, 0, 0.7] }).box(0.07, 0.34, 0.07, '#7a4b2c', -0.12, -1.02, 0, { r: [0, 0, -0.7] });
    return { body: b.build(0.1), head: h.build(0), arm: a.build(0), headY: 2.1, armY: 1.85, armX: 0.58 };
  },
  imp: () => {
    const b = new Kit(); board(b, BOARD.imp); const c = '#ff5a2a';
    for (const s of [-1, 1]) b.cyl(0.22, 0.27, 0.6, 7, c, s * 0.3, 0.12, s * 0.25);
    b.ico(0.66, 1, c, 0, 1.12, 0, { s: [1, 1.05, 0.85], glow: 0.18 }).ico(0.42, 1, '#ffb52e', 0, 1.04, -0.36, { s: [1, 1.05, 0.6], glow: 0.35 });
    for (let i = 0; i < 6; i += 1) b.cyl(0.08, 0.1, 0.36, 6, c, Math.sin(i * 0.7) * 0.3, 0.74 + i * 0.16, 0.7 + i * 0.13, { r: [0.8, 0, 0], glow: 0.18 }); b.cone(0.22, 0.42, 4, '#ffb52e', 0.1, 1.82, 1.5, { r: [0.4, 0, 0], glow: 0.7 });
    for (const s of [-1, 1]) b.box(0.9, 0.62, 0.06, '#a82a2a', s * 0.62, 1.4, 0.5, { r: [0, s * 0.5, s * 0.45] });
    const h = new Kit(); h.ico(0.6, 1, c, 0, 0.4, 0, { s: [1.05, 0.95, 0.95], glow: 0.18 }); eyes(h, 0.48, -0.52, 0.22, 0.12); h.box(0.5, 0.1, 0.08, '#4a1220', 0, 0.12, -0.54); for (const s of [-1, 1]) h.cone(0.08, 0.16, 4, '#ffffff', s * 0.16, 0.06, -0.58, {}).cone(0.16, 0.62, 6, '#3b2440', s * 0.4, 1.02, 0, { r: [0, 0, -s * 0.35] }).cone(0.16, 0.5, 4, c, s * 0.76, 0.5, 0.05, { r: [0, 0, -s * 1.2] });
    for (let i = 0; i < 3; i += 1) h.cone(0.16, 0.6 - i * 0.1, 5, '#ffb52e', (i - 1) * 0.16, 0.82, 0.12, { glow: 0.9 });
    const a = new Kit(); a.cyl(0.15, 0.18, 0.7, 7, c, 0, -0.68, 0, { glow: 0.18 }).ico(0.2, 0, '#ffb52e', 0, -0.76, 0, { glow: 0.5 });
    return { body: b.build(0.1), head: h.build(0), arm: a.build(0), headY: 1.68, armY: 1.5, armX: 0.66 };
  },
};

export class RiderView {
  readonly root = new THREE.Group();
  private readonly tilt = new THREE.Group();
  private readonly body: THREE.Mesh;
  private readonly head: THREE.Mesh;
  private readonly armL: THREE.Mesh;
  private readonly armR: THREE.Mesh;
  private cheer = 0;
  private hop = 0;
  private wobble = 0;
  private spin = 0;
  private lean = 0;

  constructor(id: RiderId, mat: THREE.Material) {
    const p = MAKE[id]();
    this.body = new THREE.Mesh(p.body, mat);
    this.head = new THREE.Mesh(p.head, mat);
    this.armL = new THREE.Mesh(p.arm, mat);
    this.armR = new THREE.Mesh(p.arm, mat);
    this.head.position.y = p.headY;
    this.armL.position.set(-p.armX, p.armY, 0);
    this.armR.position.set(p.armX, p.armY, 0);
    this.armR.scale.x = -1;
    for (const m of [this.body, this.head, this.armL, this.armR]) { m.castShadow = true; m.receiveShadow = true; this.tilt.add(m); }
    this.root.add(this.tilt);
  }

  celebrate(strength: number): void {
    this.cheer = Math.max(this.cheer, 0.5 + strength * 0.7);
    this.hop = Math.max(this.hop, strength);
    if (strength >= 1) this.spin = 1;
  }
  stumble(): void { this.wobble = 1; this.cheer = 0; }

  update(dt: number, t: number, steer: number, surging: boolean): void {
    this.lean += (steer - this.lean) * Math.min(1, dt * 9);
    this.cheer = Math.max(0, this.cheer - dt);
    this.hop = Math.max(0, this.hop - dt * 1.9);
    this.wobble = Math.max(0, this.wobble - dt * 1.6);
    this.spin = Math.max(0, this.spin - dt * 1.7);
    const up = surging ? 1 : Math.min(1, this.cheer * 3);
    const bob = Math.sin(t * 9) * 0.05;
    const jump = Math.sin(Math.min(1, this.hop) * Math.PI) * 1.5;
    this.tilt.position.y = bob + jump;
    const wob = Math.sin(t * 26) * this.wobble * 0.32;
    this.tilt.rotation.set((surging ? -0.2 : 0.04) + wob * 0.6, 0.5 + this.lean * -0.35 + this.spin * this.spin * Math.PI * 2, -this.lean * 0.42 + wob);
    this.body.scale.y = 1 + Math.sin(t * 9 + 1) * 0.02 - this.wobble * 0.08;
    // Riders look back at the camera while celebrating.
    this.head.rotation.set(0, -0.35 - this.lean * 0.5 + (this.cheer > 0.25 ? 0.9 : 0), Math.sin(t * 5) * 0.05);
    const flap = Math.sin(t * (surging ? 24 : 11)) * (0.12 + up * 0.3);
    this.armL.rotation.set(0, 0, -(0.75 + up * 1.75) - flap + this.lean * 0.4);
    this.armR.rotation.set(0, 0, 0.75 + up * 1.75 + flap + this.lean * 0.4);
  }

  dispose(): void {
    for (const m of [this.body, this.head, this.armL]) m.geometry.dispose();
  }
}
