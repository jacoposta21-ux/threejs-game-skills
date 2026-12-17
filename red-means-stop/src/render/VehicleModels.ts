import * as THREE from 'three';
import { VEHICLE_SPECS, type VehicleKind } from '../sim/VehicleTypes';
import { MeshBuilder } from './MeshBuilder';

/**
 * Procedural low-poly vehicle models. Each kind yields:
 *  - body: paint parts (aFlag = 1, tinted per instance) + detail parts (aFlag = 0, baked colors), wheels included
 *  - lamps: aFlag encodes the lamp role (0 head, 1 tail/brake, 2 indicator L, 3 indicator R, 4 beacon red, 5 beacon blue, 6 beacon amber)
 * Model space: forward +z, left +x, ground at y = 0, centered on the vehicle footprint.
 */
export interface VehicleModel {
  body: THREE.BufferGeometry;
  lamps: THREE.BufferGeometry;
}

const GLASS = '#22303d';
const TRIM = '#2a2d31';
const TIRE = '#1b1c1f';
const HUB = '#b9bec4';
const CHROME = '#cfd4d8';

const LAMP = { head: 0, tail: 1, indL: 2, indR: 3, red: 4, blue: 5, amber: 6 } as const;

class VB {
  b = new MeshBuilder();
  l = new MeshBuilder();
  paint(): MeshBuilder { return this.b.setFlag(1).color('#ffffff'); }
  detail(c: string, mul = 1): MeshBuilder { return this.b.setFlag(0).color(c, mul); }
  glass(): MeshBuilder { return this.b.setFlag(2).color(GLASS); }
  lamp(kind: number, x: number, y: number, z: number, w: number, h: number, d: number) {
    this.l.setFlag(kind).color('#ffffff');
    this.l.box(x, y, z, w, h, d, 0, true);
  }
  wheels(zs: number[], halfTrack: number, r: number, w: number) {
    for (const z of zs) for (const s of [-1, 1]) {
      this.detail(TIRE).wheel(s * halfTrack, r, z, r, w, 0, 10);
      this.detail(HUB).wheel(s * (halfTrack + 0.02), r, z, r * 0.52, w * 0.9 + 0.04, 0, 8);
    }
  }
  build(): VehicleModel {
    return { body: this.b.build(true), lamps: this.l.build(true) };
  }
}

interface CarOpts {
  belt: number; // belt line height fraction of H
  rear: number; // cabin rear start (fraction of L from the back)
  front: number; // cabin front end (fraction of L from the front)
  wsSlope: number; // windshield slope (m)
  rearSlope: number;
  wheelR: number;
  hoodDrop?: number;
}

function carBody(v: VB, L: number, W: number, H: number, o: CarOpts) {
  const hl = L / 2, hw = W / 2;
  const y0 = o.wheelR * 0.62;
  const yb = H * o.belt;
  const drop = o.hoodDrop ?? 0.12;
  // lower body (slightly tapered towards the top, hood slopes down to the front)
  v.paint().taper(-hw, hw, -hl, hl, y0, -hw + 0.05, hw - 0.05, -hl + 0.12, hl - 0.22, yb, 0, 0, 0, 0, true, 0.82);
  // drop the very front a touch by adding a nose wedge
  v.paint().taper(-hw + 0.02, hw - 0.02, hl - 0.6, hl, y0, -hw + 0.08, hw - 0.08, hl - 0.6, hl - 0.25, yb - drop, 0, 0, 0, 0, false, 0.82);
  // cabin glass
  const cz0 = -hl + L * o.rear, cz1 = hl - L * o.front;
  const yr = H;
  v.glass().taper(-hw + 0.1, hw - 0.1, cz0, cz1, yb, -hw + 0.24, hw - 0.24, cz0 + o.rearSlope, cz1 - o.wsSlope, yr - 0.04);
  // roof panel + B pillar
  v.paint().taper(-hw + 0.25, hw - 0.25, cz0 + o.rearSlope + 0.02, cz1 - o.wsSlope - 0.02, yr - 0.05, -hw + 0.3, hw - 0.3, cz0 + o.rearSlope + 0.08, cz1 - o.wsSlope - 0.08, yr + 0.02);
  const mid = (cz0 + o.rearSlope * 0.5 + cz1 - o.wsSlope * 0.5) / 2;
  v.paint().taper(-hw + 0.09, hw - 0.09, mid - 0.07, mid + 0.07, yb, -hw + 0.23, hw - 0.23, mid - 0.06, mid + 0.06, yr - 0.03);
  // bumpers, grille, side skirts
  v.detail(TRIM).box(0, y0 + 0.14, hl + 0.02, W - 0.1, 0.26, 0.14, 0, true);
  v.detail(TRIM).box(0, y0 + 0.14, -hl - 0.02, W - 0.1, 0.26, 0.14, 0, true);
  v.detail('#3a3e44').box(0, yb - 0.2, hl - 0.02, W * 0.42, 0.16, 0.06);
  // mirrors
  v.paint().box(hw + 0.08, yb + 0.08, cz1 - 0.2, 0.16, 0.12, 0.18);
  v.paint().box(-hw - 0.08, yb + 0.08, cz1 - 0.2, 0.16, 0.12, 0.18);
  // lamps
  const ly = yb - 0.14;
  v.lamp(LAMP.head, hw - 0.32, ly, hl - 0.2, 0.42, 0.14, 0.32);
  v.lamp(LAMP.head, -hw + 0.32, ly, hl - 0.2, 0.42, 0.14, 0.32);
  v.lamp(LAMP.tail, hw - 0.28, ly, -hl + 0.12, 0.42, 0.16, 0.12);
  v.lamp(LAMP.tail, -hw + 0.28, ly, -hl + 0.12, 0.42, 0.16, 0.12);
  v.lamp(LAMP.indL, hw - 0.06, ly, hl - 0.12, 0.14, 0.1, 0.16);
  v.lamp(LAMP.indR, -hw + 0.06, ly, hl - 0.12, 0.14, 0.1, 0.16);
  v.lamp(LAMP.indL, hw - 0.06, ly, -hl + 0.1, 0.12, 0.1, 0.12);
  v.lamp(LAMP.indR, -hw + 0.06, ly, -hl + 0.1, 0.12, 0.1, 0.12);
  // wheels
  const wz = hl - Math.max(0.75, L * 0.18);
  v.wheels([wz, -wz], hw - 0.14, o.wheelR, 0.26);
  return { yb, yr, cz0, cz1 };
}

/** Box-bodied vehicle (van, ambulance box, bus): tall body with a sloped windshield up front. */
function boxBody(v: VB, L: number, W: number, H: number, opts: { y0: number; ws: number; nose: number; glassBand?: [number, number]; wheelR: number; wheels: number[]; paintBox?: boolean }) {
  const hl = L / 2, hw = W / 2;
  const { y0, ws, nose } = opts;
  // main box
  const boxFront = hl - nose;
  if (opts.paintBox !== false) v.paint(); else v.detail('#ecebe6');
  v.b.taper(-hw, hw, -hl, boxFront, y0, -hw + 0.04, hw - 0.04, -hl + 0.02, boxFront - ws, H, 0, 0, 0, 0, true, 0.82);
  // nose / hood
  if (nose > 0.05) v.paint().taper(-hw + 0.02, hw - 0.02, boxFront - 0.05, hl, y0, -hw + 0.08, hw - 0.08, boxFront - 0.05, hl - 0.15, y0 + (H - y0) * 0.42, 0, 0, 0, 0, true, 0.82);
  // windshield (glass slab on the slope)
  const yA = y0 + (H - y0) * (nose > 0.05 ? 0.45 : 0.38);
  v.glass().taper(-hw + 0.12, hw - 0.12, boxFront - 0.02 - ws * 0.05, boxFront + 0.02, yA, -hw + 0.14, hw - 0.14, boxFront - ws + 0.02, boxFront - ws + 0.06, H - 0.15);
  // side windows band
  if (opts.glassBand) {
    const [za, zb] = opts.glassBand;
    v.glass().box(hw + 0.005, (yA + H - 0.15) / 2 + 0.05, (za + zb) / 2, 0.02, H - 0.2 - yA - 0.1, zb - za);
    v.glass().box(-hw - 0.005, (yA + H - 0.15) / 2 + 0.05, (za + zb) / 2, 0.02, H - 0.2 - yA - 0.1, zb - za);
  }
  v.detail(TRIM).box(0, y0 + 0.14, hl + 0.02, W - 0.1, 0.28, 0.14, 0, true);
  v.detail(TRIM).box(0, y0 + 0.14, -hl - 0.02, W - 0.1, 0.28, 0.14, 0, true);
  const ly = y0 + 0.42;
  v.lamp(LAMP.head, hw - 0.3, ly, hl - 0.05, 0.4, 0.16, 0.14);
  v.lamp(LAMP.head, -hw + 0.3, ly, hl - 0.05, 0.4, 0.16, 0.14);
  v.lamp(LAMP.tail, hw - 0.2, ly + 0.25, -hl + 0.03, 0.22, 0.4, 0.1);
  v.lamp(LAMP.tail, -hw + 0.2, ly + 0.25, -hl + 0.03, 0.22, 0.4, 0.1);
  v.lamp(LAMP.indL, hw - 0.05, ly, hl - 0.08, 0.12, 0.12, 0.14);
  v.lamp(LAMP.indR, -hw + 0.05, ly, hl - 0.08, 0.12, 0.12, 0.14);
  v.lamp(LAMP.indL, hw - 0.05, ly + 0.6, -hl + 0.04, 0.12, 0.12, 0.1);
  v.lamp(LAMP.indR, -hw + 0.05, ly + 0.6, -hl + 0.04, 0.12, 0.12, 0.1);
  v.wheels(opts.wheels, hw - 0.16, opts.wheelR, 0.3);
}

function beaconBar(v: VB, z: number, y: number, w: number, colors: 'rb' | 'amber' | 'red') {
  v.detail('#2a2d31').box(0, y + 0.06, z, w, 0.12, 0.34);
  const a = colors === 'amber' ? LAMP.amber : LAMP.red;
  const b = colors === 'amber' ? LAMP.amber : colors === 'red' ? LAMP.red : LAMP.blue;
  v.lamp(a, w / 4, y + 0.2, z, w / 2 - 0.04, 0.18, 0.3);
  v.lamp(b, -w / 4, y + 0.2, z, w / 2 - 0.04, 0.18, 0.3);
}

const builders: Record<VehicleKind, () => VehicleModel> = {
  compact() {
    const s = VEHICLE_SPECS.compact, v = new VB();
    carBody(v, s.length, s.width, s.height, { belt: 0.55, rear: 0.06, front: 0.3, wsSlope: 0.55, rearSlope: 0.18, wheelR: 0.31 });
    return v.build();
  },
  sedan() {
    const s = VEHICLE_SPECS.sedan, v = new VB();
    carBody(v, s.length, s.width, s.height, { belt: 0.53, rear: 0.22, front: 0.32, wsSlope: 0.6, rearSlope: 0.45, wheelR: 0.33 });
    return v.build();
  },
  taxi() {
    const s = VEHICLE_SPECS.taxi, v = new VB();
    const r = carBody(v, s.length, s.width, s.height, { belt: 0.53, rear: 0.22, front: 0.32, wsSlope: 0.6, rearSlope: 0.45, wheelR: 0.33 });
    const mid = (r.cz0 + r.cz1) / 2;
    v.detail('#f4f2ec').taper(-0.32, 0.32, mid - 0.18, mid + 0.18, r.yr, -0.28, 0.28, mid - 0.14, mid + 0.14, r.yr + 0.26);
    v.detail('#1d1d22').box(0, r.yr + 0.13, mid, 0.5, 0.08, 0.37);
    // checker stripe
    for (let k = 0; k < 6; k++) {
      v.detail(k % 2 ? '#1d1d22' : '#f4f2ec').box(s.width / 2 + 0.01, r.yb - 0.25, -0.9 + k * 0.36, 0.02, 0.14, 0.36);
      v.detail(k % 2 ? '#f4f2ec' : '#1d1d22').box(-s.width / 2 - 0.01, r.yb - 0.25, -0.9 + k * 0.36, 0.02, 0.14, 0.36);
    }
    return v.build();
  },
  suv() {
    const s = VEHICLE_SPECS.suv, v = new VB();
    const r = carBody(v, s.length, s.width, s.height, { belt: 0.56, rear: 0.05, front: 0.28, wsSlope: 0.5, rearSlope: 0.12, wheelR: 0.4, hoodDrop: 0.06 });
    v.detail('#3a3e44').box(s.width / 2 - 0.3, r.yr + 0.06, (r.cz0 + r.cz1) / 2, 0.06, 0.06, r.cz1 - r.cz0 - 0.8);
    v.detail('#3a3e44').box(-s.width / 2 + 0.3, r.yr + 0.06, (r.cz0 + r.cz1) / 2, 0.06, 0.06, r.cz1 - r.cz0 - 0.8);
    v.detail(TRIM).box(0, 0.75, -s.length / 2 - 0.05, 0.6, 0.6, 0.12);
    return v.build();
  },
  sports() {
    const s = VEHICLE_SPECS.sports, v = new VB();
    const r = carBody(v, s.length, s.width, s.height, { belt: 0.5, rear: 0.3, front: 0.36, wsSlope: 0.75, rearSlope: 0.6, wheelR: 0.33, hoodDrop: 0.08 });
    // spoiler
    v.paint().box(0, r.yb + 0.22, -s.length / 2 + 0.25, s.width - 0.3, 0.05, 0.32);
    v.detail(TRIM).box(s.width / 2 - 0.4, r.yb + 0.08, -s.length / 2 + 0.3, 0.06, 0.18, 0.06);
    v.detail(TRIM).box(-s.width / 2 + 0.4, r.yb + 0.08, -s.length / 2 + 0.3, 0.06, 0.18, 0.06);
    // racing stripes
    v.detail('#f4f2ec').box(0.18, r.yb + 0.005, s.length / 2 - 0.75, 0.12, 0.02, 1.1);
    v.detail('#f4f2ec').box(-0.18, r.yb + 0.005, s.length / 2 - 0.75, 0.12, 0.02, 1.1);
    return v.build();
  },
  police() {
    const s = VEHICLE_SPECS.police, v = new VB();
    const r = carBody(v, s.length, s.width, s.height, { belt: 0.53, rear: 0.22, front: 0.32, wsSlope: 0.6, rearSlope: 0.42, wheelR: 0.34 });
    // dark doors and hood
    v.detail('#1f2430').box(s.width / 2 + 0.005, (r.yb + 0.3) / 2 + 0.1, 0, 0.02, r.yb - 0.45, 2.0);
    v.detail('#1f2430').box(-s.width / 2 - 0.005, (r.yb + 0.3) / 2 + 0.1, 0, 0.02, r.yb - 0.45, 2.0);
    v.detail('#1f2430').taper(-s.width / 2 + 0.1, s.width / 2 - 0.1, r.cz1 + 0.05, s.length / 2 - 0.35, r.yb - 0.06, -s.width / 2 + 0.12, s.width / 2 - 0.12, r.cz1 + 0.07, s.length / 2 - 0.4, r.yb + 0.005);
    beaconBar(v, (r.cz0 + r.cz1) / 2 + 0.2, r.yr + 0.02, 1.3, 'rb');
    return v.build();
  },
  van() {
    const s = VEHICLE_SPECS.van, v = new VB();
    boxBody(v, s.length, s.width, s.height, { y0: 0.32, ws: 0.7, nose: 0.75, wheelR: 0.36, wheels: [s.length / 2 - 1.0, -s.length / 2 + 0.9], glassBand: [s.length / 2 - 2.0, s.length / 2 - 0.9] });
    v.detail('#3a3e44').box(0, s.height + 0.04, -0.6, s.width - 0.5, 0.08, 2.2);
    v.detail(TRIM).box(0, 1.2, -s.length / 2 - 0.01, 0.04, 1.5, 0.02);
    return v.build();
  },
  pickup() {
    const s = VEHICLE_SPECS.pickup, v = new VB();
    const L = s.length, W = s.width, H = s.height;
    const hl = L / 2, hw = W / 2;
    const y0 = 0.36, yb = H * 0.56;
    v.paint().taper(-hw, hw, -0.1, hl, y0, -hw + 0.05, hw - 0.05, -0.05, hl - 0.25, yb, 0, 0, 0, 0, true, 0.82);
    v.glass().taper(-hw + 0.1, hw - 0.1, -0.1, hl - 1.5, yb, -hw + 0.22, hw - 0.22, -0.05, hl - 2.0, H - 0.04);
    v.paint().taper(-hw + 0.24, hw - 0.24, 0.0, hl - 2.04, H - 0.05, -hw + 0.28, hw - 0.28, 0.04, hl - 2.1, H + 0.02);
    // bed
    v.paint().box(0, y0 + 0.1, -hl / 2 - 0.05, W, 0.2, hl - 0.1, 0, true);
    v.paint().box(hw - 0.07, yb - 0.15, -hl / 2 - 0.05, 0.14, yb - y0 - 0.2, hl - 0.1);
    v.paint().box(-hw + 0.07, yb - 0.15, -hl / 2 - 0.05, 0.14, yb - y0 - 0.2, hl - 0.1);
    v.paint().box(0, yb - 0.15, -hl + 0.05, W, yb - y0 - 0.2, 0.12);
    v.detail('#2e3135').box(0, y0 + 0.22, -hl / 2 - 0.05, W - 0.3, 0.04, hl - 0.4);
    v.detail(TRIM).box(0, y0 + 0.14, hl + 0.02, W - 0.1, 0.26, 0.14, 0, true);
    v.detail(CHROME).box(0, y0 + 0.14, -hl - 0.03, W - 0.1, 0.22, 0.12, 0, true);
    const ly = yb - 0.15;
    v.lamp(LAMP.head, hw - 0.32, ly, hl - 0.18, 0.42, 0.14, 0.3);
    v.lamp(LAMP.head, -hw + 0.32, ly, hl - 0.18, 0.42, 0.14, 0.3);
    v.lamp(LAMP.tail, hw - 0.1, ly - 0.1, -hl + 0.06, 0.16, 0.32, 0.12);
    v.lamp(LAMP.tail, -hw + 0.1, ly - 0.1, -hl + 0.06, 0.16, 0.32, 0.12);
    v.lamp(LAMP.indL, hw - 0.05, ly, hl - 0.1, 0.12, 0.1, 0.14);
    v.lamp(LAMP.indR, -hw + 0.05, ly, hl - 0.1, 0.12, 0.1, 0.14);
    v.lamp(LAMP.indL, hw - 0.05, ly + 0.15, -hl + 0.06, 0.1, 0.1, 0.1);
    v.lamp(LAMP.indR, -hw + 0.05, ly + 0.15, -hl + 0.06, 0.1, 0.1, 0.1);
    v.wheels([hl - 0.95, -hl + 1.05], hw - 0.15, 0.4, 0.3);
    return v.build();
  },
  bus() {
    const s = VEHICLE_SPECS.bus, v = new VB();
    const L = s.length, hw = s.width / 2;
    boxBody(v, L, s.width, s.height, { y0: 0.38, ws: 0.25, nose: 0, wheelR: 0.5, wheels: [L / 2 - 2.2, -L / 2 + 2.6], glassBand: [-L / 2 + 0.6, L / 2 - 0.5] });
    v.detail('#e6e4de').box(0, s.height + 0.02, 0, s.width - 0.2, 0.06, L - 0.4);
    v.detail('#c9cdd1').box(0, s.height + 0.22, -1, 1.5, 0.36, 2.6);
    v.detail('#f4f2ec').box(hw + 0.01, 0.8, 0, 0.02, 0.18, L - 1.2);
    v.detail('#f4f2ec').box(-hw - 0.01, 0.8, 0, 0.02, 0.18, L - 1.2);
    v.lamp(LAMP.amber, 0, s.height - 0.25, L / 2 + 0.01, 1.4, 0.22, 0.04);
    return v.build();
  },
  schoolbus() {
    const s = VEHICLE_SPECS.schoolbus, v = new VB();
    const L = s.length, hw = s.width / 2;
    boxBody(v, L, s.width, s.height, { y0: 0.4, ws: 0.2, nose: 1.4, wheelR: 0.5, wheels: [L / 2 - 1.6, -L / 2 + 2.2], glassBand: [-L / 2 + 0.6, L / 2 - 1.8] });
    for (const y of [0.95, 1.45]) {
      v.detail('#1d1d22').box(hw + 0.01, y, -0.6, 0.02, 0.08, L - 2.2);
      v.detail('#1d1d22').box(-hw - 0.01, y, -0.6, 0.02, 0.08, L - 2.2);
    }
    v.detail('#e6e4de').box(0, s.height + 0.02, -0.6, s.width - 0.2, 0.05, L - 1.8);
    v.lamp(LAMP.red, hw - 0.3, s.height - 0.2, L / 2 - 1.45, 0.24, 0.2, 0.06);
    v.lamp(LAMP.red, -hw + 0.3, s.height - 0.2, L / 2 - 1.45, 0.24, 0.2, 0.06);
    return v.build();
  },
  truck() {
    const s = VEHICLE_SPECS.truck, v = new VB();
    const L = s.length, W = s.width, H = s.height, hl = L / 2, hw = W / 2;
    const cabL = 2.3;
    const cz0 = hl - cabL;
    // chassis
    v.detail('#2e3135').box(0, 0.75, 0, W - 0.6, 0.35, L - 0.2, 0, true);
    // cab
    v.paint().taper(-hw, hw, cz0, hl, 0.6, -hw + 0.06, hw - 0.06, cz0, hl - 0.25, H * 0.82, 0, 0, 0, 0, true, 0.82);
    v.glass().box(0, H * 0.62, hl - 0.15, W - 0.35, 0.7, 0.06);
    v.glass().box(hw + 0.005, H * 0.62, hl - 0.8, 0.02, 0.6, 0.9);
    v.glass().box(-hw - 0.005, H * 0.62, hl - 0.8, 0.02, 0.6, 0.9);
    v.paint().taper(-hw + 0.1, hw - 0.1, cz0 + 0.1, cz0 + 1.2, H * 0.82, -hw + 0.3, hw - 0.3, cz0 + 0.1, cz0 + 0.9, H * 0.98);
    // trailer box
    v.detail('#e9e7e1').box(0, (1.0 + H) / 2, -cabL / 2 - 0.15, W, H - 1.0, L - cabL - 0.4, 0, true, 0.82);
    v.paint().box(hw + 0.01, 1.6, -cabL / 2 - 0.15, 0.02, 0.5, L - cabL - 1.0);
    v.paint().box(-hw - 0.01, 1.6, -cabL / 2 - 0.15, 0.02, 0.5, L - cabL - 1.0);
    v.detail(TRIM).box(0, 0.55, hl + 0.02, W - 0.1, 0.32, 0.14, 0, true);
    v.detail('#6a6f75').box(0, H * 0.4, hl - 0.03, W * 0.6, 0.6, 0.06);
    const ly = 0.95;
    v.lamp(LAMP.head, hw - 0.3, ly, hl - 0.05, 0.4, 0.18, 0.12);
    v.lamp(LAMP.head, -hw + 0.3, ly, hl - 0.05, 0.4, 0.18, 0.12);
    v.lamp(LAMP.tail, hw - 0.25, 1.15, -hl + 0.05, 0.3, 0.2, 0.08);
    v.lamp(LAMP.tail, -hw + 0.25, 1.15, -hl + 0.05, 0.3, 0.2, 0.08);
    v.lamp(LAMP.indL, hw - 0.05, ly, hl - 0.08, 0.1, 0.12, 0.12);
    v.lamp(LAMP.indR, -hw + 0.05, ly, hl - 0.08, 0.1, 0.12, 0.12);
    v.lamp(LAMP.indL, hw - 0.05, 1.15, -hl + 0.05, 0.1, 0.12, 0.08);
    v.lamp(LAMP.indR, -hw + 0.05, 1.15, -hl + 0.05, 0.1, 0.12, 0.08);
    v.lamp(LAMP.amber, 0, H * 0.84, hl - 0.4, 0.8, 0.08, 0.1);
    v.wheels([hl - 1.0, -hl + 2.2, -hl + 1.0], hw - 0.2, 0.5, 0.36);
    return v.build();
  },
  ambulance() {
    const s = VEHICLE_SPECS.ambulance, v = new VB();
    const L = s.length, W = s.width, H = s.height, hw = W / 2;
    boxBody(v, L, W, H, { y0: 0.36, ws: 0.6, nose: 0.9, wheelR: 0.38, wheels: [L / 2 - 1.1, -L / 2 + 1.1], glassBand: [L / 2 - 2.1, L / 2 - 1.0] });
    v.detail('#d62a2a').box(hw + 0.01, 1.25, -0.5, 0.02, 0.28, L - 2.6);
    v.detail('#d62a2a').box(-hw - 0.01, 1.25, -0.5, 0.02, 0.28, L - 2.6);
    // red cross on roof
    v.detail('#d62a2a').box(0, H + 0.01, -0.8, 1.1, 0.02, 0.34);
    v.detail('#d62a2a').box(0, H + 0.01, -0.8, 0.34, 0.02, 1.1);
    beaconBar(v, L / 2 - 1.25, H - 0.02, 1.5, 'rb');
    v.lamp(LAMP.red, hw - 0.15, H - 0.12, -L / 2 + 0.04, 0.2, 0.18, 0.06);
    v.lamp(LAMP.blue, -hw + 0.15, H - 0.12, -L / 2 + 0.04, 0.2, 0.18, 0.06);
    return v.build();
  },
  firetruck() {
    const s = VEHICLE_SPECS.firetruck, v = new VB();
    const L = s.length, W = s.width, H = s.height, hl = L / 2, hw = W / 2;
    boxBody(v, L, W, H - 0.4, { y0: 0.42, ws: 0.3, nose: 0, wheelR: 0.5, wheels: [hl - 1.4, -hl + 2.2, -hl + 1.1], glassBand: [hl - 2.3, hl - 0.4] });
    v.detail('#f4f2ec').box(hw + 0.01, 1.05, 0, 0.02, 0.16, L - 0.6);
    v.detail('#f4f2ec').box(-hw - 0.01, 1.05, 0, 0.02, 0.16, L - 0.6);
    // ladder
    v.detail(CHROME).box(0.45, H - 0.2, -0.6, 0.08, 0.1, L - 2.6);
    v.detail(CHROME).box(-0.45, H - 0.2, -0.6, 0.08, 0.1, L - 2.6);
    for (let k = 0; k < 12; k++) v.detail(CHROME).box(0, H - 0.2, -hl + 1.0 + k * ((L - 2.8) / 11), 0.9, 0.06, 0.06);
    v.detail('#9aa0a6').box(0, H - 0.3, -hl + 1.2, 1.1, 0.2, 1.1);
    // compartment doors
    for (let k = 0; k < 4; k++) {
      v.detail('#b01f1f').box(hw + 0.01, 1.75, -hl + 1.0 + k * 1.3, 0.02, 1.0, 1.1);
      v.detail('#b01f1f').box(-hw - 0.01, 1.75, -hl + 1.0 + k * 1.3, 0.02, 1.0, 1.1);
    }
    beaconBar(v, hl - 0.6, H - 0.42, 1.8, 'red');
    v.lamp(LAMP.blue, 0, H - 0.3, hl - 0.3, 0.3, 0.2, 0.3);
    return v.build();
  },
  tow() {
    const s = VEHICLE_SPECS.tow, v = new VB();
    const L = s.length, W = s.width, H = s.height, hl = L / 2, hw = W / 2;
    v.detail('#2e3135').box(0, 0.65, 0, W - 0.4, 0.3, L - 0.2, 0, true);
    v.paint().taper(-hw, hw, hl - 2.4, hl, 0.5, -hw + 0.06, hw - 0.06, hl - 2.3, hl - 0.6, H * 0.62, 0, 0, 0, 0, true, 0.82);
    v.paint().taper(-hw + 0.04, hw - 0.04, hl - 2.4, hl - 1.0, H * 0.62, -hw + 0.12, hw - 0.12, hl - 2.35, hl - 1.3, H, 0, 0, 0, 0, false);
    v.glass().taper(-hw + 0.1, hw - 0.1, hl - 1.05, hl - 0.95, H * 0.62, -hw + 0.14, hw - 0.14, hl - 1.32, hl - 1.25, H - 0.08);
    v.glass().box(hw + 0.005, H * 0.8, hl - 1.7, 0.02, 0.5, 0.9);
    v.glass().box(-hw - 0.005, H * 0.8, hl - 1.7, 0.02, 0.5, 0.9);
    // flatbed + boom
    v.detail('#4a4f56').box(0, 1.0, -0.9, W, 0.18, L - 2.6, 0, true);
    v.detail('#e0a23a').box(0, 1.55, -hl + 0.6, 0.3, 1.0, 0.3);
    v.detail('#e0a23a').taper(-0.12, 0.12, -hl + 0.45, -hl + 0.75, 2.0, -0.1, 0.1, -hl + 0.1, -hl + 0.3, 2.3);
    v.detail(TRIM).box(0, 0.5, hl + 0.02, W - 0.1, 0.28, 0.14, 0, true);
    beaconBar(v, hl - 1.7, H, 1.2, 'amber');
    const ly = 0.85;
    v.lamp(LAMP.head, hw - 0.3, ly, hl - 0.05, 0.4, 0.16, 0.12);
    v.lamp(LAMP.head, -hw + 0.3, ly, hl - 0.05, 0.4, 0.16, 0.12);
    v.lamp(LAMP.tail, hw - 0.2, 1.0, -hl + 0.05, 0.25, 0.18, 0.08);
    v.lamp(LAMP.tail, -hw + 0.2, 1.0, -hl + 0.05, 0.25, 0.18, 0.08);
    v.lamp(LAMP.indL, hw - 0.05, ly, hl - 0.08, 0.1, 0.12, 0.12);
    v.lamp(LAMP.indR, -hw + 0.05, ly, hl - 0.08, 0.1, 0.12, 0.12);
    v.wheels([hl - 0.95, -hl + 1.1], hw - 0.16, 0.42, 0.32);
    return v.build();
  },
  tuktuk() {
    const s = VEHICLE_SPECS.tuktuk, v = new VB();
    const L = s.length, W = s.width, H = s.height, hl = L / 2, hw = W / 2;
    v.paint().taper(-hw, hw, -hl, hl - 0.8, 0.3, -hw + 0.05, hw - 0.05, -hl + 0.05, hl - 0.9, 0.85, 0, 0, 0, 0, true, 0.82);
    v.paint().taper(-0.3, 0.3, hl - 0.95, hl, 0.3, -0.25, 0.25, hl - 0.9, hl - 0.2, 0.9, 0, 0, 0, 0, true, 0.82);
    v.detail('#3a2e28').box(0, 0.95, -0.4, W - 0.2, 0.2, 1.1);
    v.glass().box(0, 1.25, hl - 0.7, W - 0.2, 0.55, 0.05);
    for (const [x, z] of [[hw - 0.06, hl - 0.75], [-hw + 0.06, hl - 0.75], [hw - 0.06, -hl + 0.1], [-hw + 0.06, -hl + 0.1]]) v.detail('#2a2d31').box(x, 1.25, z, 0.06, 0.8, 0.06);
    v.detail('#1d1d22').taper(-hw - 0.06, hw + 0.06, -hl - 0.05, hl - 0.6, H - 0.15, -hw + 0.02, hw - 0.02, -hl + 0.05, hl - 0.75, H, 0, 0, 0, 0, true);
    v.detail('#c9a27b').box(0, 1.05, hl - 1.0, 0.45, 0.6, 0.4);
    v.detail('#2a2d31').ball(0, 1.5, hl - 1.0, 0.18, 6, 4);
    v.lamp(LAMP.head, 0, 0.75, hl + 0.01, 0.24, 0.18, 0.08);
    v.lamp(LAMP.tail, hw - 0.12, 0.6, -hl - 0.01, 0.16, 0.14, 0.06);
    v.lamp(LAMP.tail, -hw + 0.12, 0.6, -hl - 0.01, 0.16, 0.14, 0.06);
    v.lamp(LAMP.indL, hw - 0.05, 0.75, -hl - 0.01, 0.08, 0.08, 0.06);
    v.lamp(LAMP.indR, -hw + 0.05, 0.75, -hl - 0.01, 0.08, 0.08, 0.06);
    v.detail(TIRE).wheel(0, 0.26, hl - 0.35, 0.26, 0.18);
    v.detail(TIRE).wheel(hw - 0.1, 0.26, -hl + 0.55, 0.26, 0.2);
    v.detail(TIRE).wheel(-hw + 0.1, 0.26, -hl + 0.55, 0.26, 0.2);
    return v.build();
  },
  motorcycle() {
    const s = VEHICLE_SPECS.motorcycle, v = new VB();
    const L = s.length, hl = L / 2;
    v.detail(TIRE).wheel(0, 0.32, hl - 0.38, 0.32, 0.14);
    v.detail(TIRE).wheel(0, 0.32, -hl + 0.38, 0.32, 0.16);
    v.paint().taper(-0.2, 0.2, -0.3, 0.55, 0.45, -0.17, 0.17, -0.2, 0.45, 0.85, 0, 0, 0, 0, true);
    v.paint().box(0, 0.78, -0.6, 0.26, 0.12, 0.6);
    v.detail(CHROME).box(0, 0.7, hl - 0.35, 0.06, 0.55, 0.08);
    v.detail('#2a2d31').box(0, 1.0, hl - 0.4, 0.7, 0.05, 0.06);
    // rider
    v.detail('#2c3e63').box(0, 1.15, -0.2, 0.42, 0.6, 0.34);
    v.detail('#3a3a40').box(0.16, 0.75, 0.05, 0.14, 0.5, 0.5);
    v.detail('#3a3a40').box(-0.16, 0.75, 0.05, 0.14, 0.5, 0.5);
    v.paint().ball(0, 1.62, -0.12, 0.2, 7, 5);
    v.glass().box(0, 1.6, 0.06, 0.26, 0.1, 0.06);
    v.lamp(LAMP.head, 0, 0.95, hl - 0.3, 0.16, 0.14, 0.1);
    v.lamp(LAMP.tail, 0, 0.82, -hl + 0.2, 0.18, 0.08, 0.06);
    v.lamp(LAMP.indL, 0.2, 0.8, -hl + 0.25, 0.06, 0.06, 0.06);
    v.lamp(LAMP.indR, -0.2, 0.8, -hl + 0.25, 0.06, 0.06, 0.06);
    return v.build();
  },
};

const cache = new Map<VehicleKind, VehicleModel>();
export function vehicleModel(kind: VehicleKind): VehicleModel {
  let m = cache.get(kind);
  if (!m) {
    m = builders[kind]();
    cache.set(kind, m);
  }
  return m;
}

export function disposeVehicleModels() {
  for (const m of cache.values()) { m.body.dispose(); m.lamps.dispose(); }
  cache.clear();
}
