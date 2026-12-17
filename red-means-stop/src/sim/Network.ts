import {
  OPPOSITE, SIDES, SIDE_DIR, clamp, connectCurve, offsetPolyline, polylineLength, reversePolyline, sampleArc,
  segIntersect, type Side,
} from '../core/math';
import type { SignalController, SignalHead } from './Signals';

export const LANE_W = 3.3;
export const SIDEWALK_W = 3.4;
export const CROSSWALK_W = 3.2;

export type JunctionKind = 'signal' | 'priority' | 'roundabout' | 'edge' | 'crossing';
export type Turn = 'straight' | 'left' | 'right' | 'ring' | 'enter' | 'exit';

export interface JunctionDef {
  id: string;
  x: number;
  z: number;
  kind: JunctionKind;
  name?: string; // destination name for edge junctions
  major?: 'NS' | 'EW'; // priority junctions: which axis has right of way
  crosswalks?: boolean; // default true for signal/roundabout/crossing
  noLeft?: boolean; // e.g. highway ramps
  ringRadius?: number;
  spawnWeight?: number; // edge junctions: relative spawn share
  noSpawn?: boolean;
  pedWeight?: number; // pedestrian hotspot weight
}

export interface RoadDef {
  a: string;
  as: Side; // side of junction a the road leaves from
  b: string;
  bs: Side; // side of junction b the road arrives at
  lanes?: number; // per direction (or total for one-way)
  oneWay?: boolean; // a -> b only
  speed?: number;
  turnLane?: boolean; // inner lane becomes dedicated left-turn lane
  style?: 'street' | 'avenue' | 'highway';
  noSidewalk?: boolean;
}

export interface VehicleRef {
  s: number;
  length: number;
  v: number;
  id: number;
  route: Edge[];
  ri: number;
  waitingAtLine: boolean;
  yieldEmerg: number;
  emergency: boolean;
  go: boolean;
}

export interface Conflict {
  other: Edge;
  sSelf: number;
  sOther: number;
  merge: boolean;
}

export interface CrosswalkCrossing {
  cw: Crosswalk;
  s: number;
}

export class Edge {
  pts: Float64Array;
  cum: Float64Array;
  length: number;
  vehicles: VehicleRef[] = [];
  blockers: { s: number; id: number }[] = [];
  closed = false;
  // lane
  road: Road | null = null;
  from: Junction | null = null;
  to: Junction | null = null;
  laneIndex = 0;
  nLanes = 1;
  left: Edge | null = null;
  right: Edge | null = null;
  out: Edge[] = [];
  inc: Edge[] = [];
  leftOnly = false;
  ring = false;
  // connection
  junction: Junction | null = null;
  fromLane: Edge | null = null;
  toLane: Edge | null = null;
  turn: Turn = 'straight';
  rank = 2;
  head: SignalHead | null = null;
  conflicts: Conflict[] = [];
  crossings: CrosswalkCrossing[] = [];
  /** Recent usage for congestion-aware routing and heat overlays. */
  flow = 0;
  /** Comfortable cornering speed derived from curvature (m/s). */
  curveSpeed = 99;
  /** For permissive turns: arc length at which to wait inside the junction for oncoming traffic. */
  holdS = -1;

  constructor(public readonly id: number, public readonly kind: 'lane' | 'conn', pts: number[], public speed: number) {
    this.pts = Float64Array.from(pts);
    const n = pts.length / 2;
    this.cum = new Float64Array(n);
    for (let i = 1; i < n; i++) {
      this.cum[i] = this.cum[i - 1] + Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1]);
    }
    this.length = Math.max(0.01, this.cum[n - 1]);
  }

  /** Writes position and heading at arc length s into out. */
  sample(s: number, out: { x: number; z: number; h: number }): void {
    const cum = this.cum, pts = this.pts;
    const n = cum.length;
    s = clamp(s, 0, this.length);
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= s) lo = mid; else hi = mid;
    }
    const segLen = cum[hi] - cum[lo] || 1;
    const t = (s - cum[lo]) / segLen;
    const x0 = pts[lo * 2], z0 = pts[lo * 2 + 1], x1 = pts[hi * 2], z1 = pts[hi * 2 + 1];
    out.x = x0 + (x1 - x0) * t;
    out.z = z0 + (z1 - z0) * t;
    out.h = Math.atan2(x1 - x0, z1 - z0);
  }

  get startX() { return this.pts[0]; }
  get startZ() { return this.pts[1]; }
  get endX() { return this.pts[this.pts.length - 2]; }
  get endZ() { return this.pts[this.pts.length - 1]; }

  /** Curvature proxy: heading change over the edge (radians). */
  get headingChange(): number {
    const p = this.pts, n = p.length / 2;
    if (n < 3) return 0;
    const h0 = Math.atan2(p[2] - p[0], p[3] - p[1]);
    const h1 = Math.atan2(p[n * 2 - 2] - p[n * 2 - 4], p[n * 2 - 1] - p[n * 2 - 3]);
    let d = h1 - h0;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return Math.abs(d);
  }
}

export class Road {
  lanesAB: Edge[] = [];
  lanesBA: Edge[] = [];
  center: number[] = [];
  halfWidth = 0;
  constructor(public readonly def: RoadDef, public readonly a: Junction, public readonly b: Junction) {}
}

export interface Crosswalk {
  id: number;
  junction: Junction;
  side: Side;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  cx: number;
  cz: number;
  angle: number; // heading along the crosswalk (a -> b)
  length: number;
  pedCount: number; // pedestrians currently on it (sim-maintained)
  pedPositions: number[]; // flat x,z of pedestrians on it
  signalized: boolean;
}

export class Junction {
  roads = new Map<Side, Road>();
  conns: Edge[] = [];
  crosswalks: Crosswalk[] = [];
  heads: SignalHead[] = [];
  signal: SignalController | null = null;
  R = 3.3; // half size of the junction box
  mouth = 0; // distance from center to lane ends
  ringR = 0;
  ringLanes: Edge[] = [];
  incoming = new Map<Side, Edge[]>();
  outgoing = new Map<Side, Edge[]>();
  constructor(public readonly def: JunctionDef) {}
  get id() { return this.def.id; }
  get x() { return this.def.x; }
  get z() { return this.def.z; }
  get kind() { return this.def.kind; }
  get name() { return this.def.name ?? this.def.id; }
  /** Half width of the road on a side (0 if absent). */
  roadHalf(side: Side): number {
    const r = this.roads.get(side);
    return r ? r.halfWidth : 0;
  }
}

export interface WalkNode {
  id: number;
  x: number;
  z: number;
  links: WalkLink[];
  spawn: boolean;
  weight: number;
}

export interface WalkLink {
  to: WalkNode;
  pts: number[];
  length: number;
  crosswalk: Crosswalk | null;
}

const LEFT_OF: Record<Side, Side> = { N: 'W', W: 'S', S: 'E', E: 'N' };

export class Network {
  junctions = new Map<string, Junction>();
  roads: Road[] = [];
  lanes: Edge[] = [];
  conns: Edge[] = [];
  edges: Edge[] = [];
  entries: Edge[] = [];
  exits: Junction[] = [];
  crosswalks: Crosswalk[] = [];
  walkNodes: WalkNode[] = [];
  bounds = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  private nextEdgeId = 0;
  private nextCwId = 0;

  constructor(jdefs: JunctionDef[], rdefs: RoadDef[]) {
    for (const d of jdefs) this.junctions.set(d.id, new Junction(d));
    for (const rd of rdefs) {
      const a = this.junctions.get(rd.a), b = this.junctions.get(rd.b);
      if (!a || !b) throw new Error(`Road references missing junction ${rd.a}/${rd.b}`);
      const road = new Road(rd, a, b);
      const n = rd.lanes ?? 1;
      road.halfWidth = rd.oneWay ? (n * LANE_W) / 2 : n * LANE_W;
      if (a.roads.has(rd.as) || b.roads.has(rd.bs)) throw new Error(`Junction side used twice: ${rd.a}.${rd.as} / ${rd.b}.${rd.bs}`);
      a.roads.set(rd.as, road);
      b.roads.set(rd.bs, road);
      this.roads.push(road);
    }
    for (const j of this.junctions.values()) this.layoutJunction(j);
    for (const road of this.roads) this.buildRoadLanes(road);
    for (const j of this.junctions.values()) {
      if (j.kind === 'roundabout') this.buildRoundabout(j);
      else if (j.kind !== 'edge') this.buildJunctionConns(j);
      if (j.kind === 'edge') {
        for (const l of j.outgoing.get(SIDES.find((s) => j.roads.has(s))!) ?? []) if (!j.def.noSpawn) this.entries.push(l);
        if ((j.incoming.size ?? 0) > 0) this.exits.push(j);
      }
    }
    for (const j of this.junctions.values()) this.buildCrosswalks(j);
    for (const j of this.junctions.values()) this.computeConflicts(j);
    this.buildWalkGraph();
    this.computeBounds();
  }

  private newEdge(kind: 'lane' | 'conn', pts: number[], speed: number): Edge {
    const e = new Edge(this.nextEdgeId++, kind, pts, speed);
    this.edges.push(e);
    if (kind === 'lane') this.lanes.push(e); else this.conns.push(e);
    return e;
  }

  private layoutJunction(j: Junction): void {
    let maxHalf = 0;
    for (const r of j.roads.values()) maxHalf = Math.max(maxHalf, r.halfWidth);
    j.R = Math.max(LANE_W, maxHalf);
    const cw = j.def.crosswalks ?? (j.kind === 'signal' || j.kind === 'roundabout' || j.kind === 'crossing');
    if (j.kind === 'edge') j.mouth = 0;
    else if (j.kind === 'roundabout') {
      j.ringR = j.def.ringRadius ?? 11;
      j.R = j.ringR + LANE_W * 0.6;
      j.mouth = j.R + (cw ? CROSSWALK_W + 0.9 : 1.5);
    } else if (j.kind === 'crossing') {
      j.mouth = CROSSWALK_W / 2 + 1.4;
    } else j.mouth = j.R + (cw ? CROSSWALK_W + 0.7 : 0.8);
  }

  private buildRoadLanes(road: Road): void {
    const { a, b, def } = road;
    const [adx, adz] = SIDE_DIR[def.as];
    const [bdx, bdz] = SIDE_DIR[def.bs];
    const sx = a.x + adx * a.mouth, sz = a.z + adz * a.mouth;
    const ex = b.x + bdx * b.mouth, ez = b.z + bdz * b.mouth;
    const center = connectCurve(sx, sz, adx, adz, ex, ez, -bdx, -bdz, 2);
    road.center = center;
    const n = def.lanes ?? 1;
    const speed = def.speed ?? (def.style === 'highway' ? 19 : 13);
    const mk = (pts: number[], from: Junction, to: Junction, fromSide: Side, toSide: Side, list: Edge[], count: number, oneWay: boolean) => {
      for (let k = 0; k < count; k++) {
        const off = oneWay ? (k + 0.5 - count / 2) * LANE_W : (k + 0.5) * LANE_W;
        const lane = this.newEdge('lane', offsetPolyline(pts, off), speed);
        lane.road = road;
        lane.from = from;
        lane.to = to;
        lane.laneIndex = k;
        lane.nLanes = count;
        list.push(lane);
      }
      for (let k = 0; k < count; k++) {
        list[k].left = k > 0 ? list[k - 1] : null;
        list[k].right = k < count - 1 ? list[k + 1] : null;
      }
      if (def.turnLane && count >= 2 && to.kind !== 'edge') list[0].leftOnly = true;
      pushMap(from.outgoing, fromSide, list);
      pushMap(to.incoming, toSide, list);
    };
    mk(center, a, b, def.as, def.bs, road.lanesAB, n, !!def.oneWay);
    if (!def.oneWay) mk(reversePolyline(center), b, a, def.bs, def.as, road.lanesBA, n, false);
  }

  private classify(inSide: Side, outSide: Side): Turn {
    if (outSide === OPPOSITE[inSide]) return 'straight';
    // Travel direction into junction is -dir(inSide); right of travel is (-dz, dx).
    const [dx, dz] = SIDE_DIR[inSide];
    const tx = -dx, tz = -dz;
    const rx = -tz, rz = tx;
    const [ox, oz] = SIDE_DIR[outSide];
    return ox * rx + oz * rz > 0.5 ? 'right' : 'left';
  }

  private addConn(j: Junction, from: Edge, to: Edge, turn: Turn, rank: number, minSeg = 2): Edge {
    const fh = { x: 0, z: 0, h: 0 }, th = { x: 0, z: 0, h: 0 };
    from.sample(from.length, fh);
    to.sample(0, th);
    const pts = connectCurve(fh.x, fh.z, Math.sin(fh.h), Math.cos(fh.h), th.x, th.z, Math.sin(th.h), Math.cos(th.h), minSeg);
    const turnSpeed = turn === 'straight' ? Math.min(from.speed, to.speed) : turn === 'right' ? 6 : turn === 'left' ? 7.5 : 8;
    const c = this.newEdge('conn', pts, turnSpeed);
    c.junction = j;
    c.fromLane = from;
    c.toLane = to;
    c.turn = turn;
    c.rank = rank;
    from.out.push(c);
    to.inc.push(c);
    j.conns.push(c);
    return c;
  }

  private buildJunctionConns(j: Junction): void {
    for (const [inSide, inLanes] of j.incoming) {
      for (const [outSide, outLanes] of j.outgoing) {
        if (outSide === inSide) continue;
        const turn = this.classify(inSide, outSide);
        if (j.kind === 'crossing' && turn !== 'straight') continue;
        if (j.def.noLeft && turn === 'left') continue;
        const nIn = inLanes.length, nOut = outLanes.length;
        const pairs: [number, number][] = [];
        if (nIn === 1) pairs.push([0, turn === 'right' ? nOut - 1 : 0]);
        else if (turn === 'left') pairs.push([0, 0]);
        else if (turn === 'right') pairs.push([nIn - 1, nOut - 1]);
        else for (let k = 0; k < nIn; k++) if (!inLanes[k].leftOnly) pairs.push([k, Math.min(k, nOut - 1)]);
        let rank = 2;
        if (j.kind === 'signal') rank = turn === 'left' ? 1 : 2;
        else if (j.kind === 'priority') {
          const major = j.def.major ?? 'EW';
          const onMajor = major === 'EW' ? inSide === 'E' || inSide === 'W' : inSide === 'N' || inSide === 'S';
          rank = onMajor ? (turn === 'left' ? 1 : 2) : 0;
        }
        for (const [a, b] of pairs) this.addConn(j, inLanes[a], outLanes[b], turn, rank);
      }
    }
  }

  private buildRoundabout(j: Junction): void {
    const r = j.ringR;
    const delta = Math.min(0.5, 5.2 / r);
    // Ring travels E -> N -> W -> S (counter-clockwise on a north-up map, right-hand traffic).
    const order: Side[] = ['E', 'N', 'W', 'S'];
    const ang: Record<Side, number> = { E: 0, N: -Math.PI / 2, W: -Math.PI, S: -Math.PI * 1.5 };
    const arcs: Edge[] = [];
    for (let i = 0; i < 4; i++) {
      const s = order[i];
      const a0 = ang[s] - delta;
      const a1 = ang[s] - Math.PI / 2 + delta;
      const lane = this.newEdge('lane', sampleArc(j.x, j.z, r, a0, a1, 1.2), 9);
      lane.ring = true;
      lane.from = j;
      lane.to = j;
      arcs.push(lane);
    }
    j.ringLanes = arcs;
    for (let i = 0; i < 4; i++) {
      const s = order[i];
      const arcIn = arcs[(i + 3) % 4]; // arrives at side s
      const arcOut = arcs[i]; // leaves from side s
      const cont = this.newEdge('conn', sampleArc(j.x, j.z, r, ang[s] + delta, ang[s] - delta, 1.2), 9);
      cont.junction = j; cont.fromLane = arcIn; cont.toLane = arcOut; cont.turn = 'ring'; cont.rank = 2;
      arcIn.out.push(cont); arcOut.inc.push(cont); j.conns.push(cont);
      for (const inLane of j.incoming.get(s) ?? []) this.addConn(j, inLane, arcOut, 'enter', 0, 6);
      const outs = j.outgoing.get(s) ?? [];
      if (outs.length) this.addConn(j, arcIn, outs[outs.length - 1], 'exit', 2, 6);
    }
  }

  private buildCrosswalks(j: Junction): void {
    const wants = j.def.crosswalks ?? (j.kind === 'signal' || j.kind === 'roundabout' || j.kind === 'crossing');
    if (!wants || j.kind === 'edge') return;
    for (const [side, road] of j.roads) {
      if (road.def.noSidewalk) continue;
      const [dx, dz] = SIDE_DIR[side];
      const dist = j.kind === 'crossing' ? 0 : j.R + CROSSWALK_W / 2 + 0.1;
      const lat = road.halfWidth + 0.2;
      const cx = j.x + dx * dist, cz = j.z + dz * dist;
      // lateral axis
      const lx = -dz, lz = dx;
      const cw: Crosswalk = {
        id: this.nextCwId++, junction: j, side,
        ax: cx - lx * lat, az: cz - lz * lat, bx: cx + lx * lat, bz: cz + lz * lat, cx, cz,
        angle: Math.atan2(lx, lz), length: lat * 2, pedCount: 0, pedPositions: [], signalized: j.kind === 'signal' || j.kind === 'crossing',
      };
      j.crosswalks.push(cw);
      this.crosswalks.push(cw);
      if (j.kind === 'crossing') break; // one crosswalk spans the road
    }
    // Record where every edge (conns and lanes touching the junction) crosses each crosswalk.
    const cands = [...j.conns];
    for (const l of this.lanes) if (l.to === j || l.from === j) cands.push(l);
    for (const e of cands) {
      for (const cw of j.crosswalks) {
        const p = e.pts;
        for (let i = 0; i + 3 < p.length; i += 2) {
          const hit = segIntersect(p[i], p[i + 1], p[i + 2], p[i + 3], cw.ax, cw.az, cw.bx, cw.bz);
          if (hit) {
            const s = e.cum[i / 2] + hit[0] * (e.cum[i / 2 + 1] - e.cum[i / 2]);
            e.crossings.push({ cw, s });
            break;
          }
        }
      }
    }
  }

  private computeConflicts(j: Junction): void {
    const cs = j.conns;
    for (let i = 0; i < cs.length; i++) {
      for (let k = i + 1; k < cs.length; k++) {
        const a = cs[i], b = cs[k];
        if (a.fromLane === b.fromLane) continue;
        if (a.toLane === b.toLane) {
          a.conflicts.push({ other: b, sSelf: a.length, sOther: b.length, merge: true });
          b.conflicts.push({ other: a, sSelf: b.length, sOther: a.length, merge: true });
          continue;
        }
        const hit = firstCrossing(a, b);
        if (hit) {
          a.conflicts.push({ other: b, sSelf: hit[0], sOther: hit[1], merge: false });
          b.conflicts.push({ other: a, sSelf: hit[1], sOther: hit[0], merge: false });
        }
      }
    }
  }

  /** Pedestrian sidewalk graph: corner nodes per junction, sidewalk polylines along roads, crosswalk links. */
  private buildWalkGraph(): void {
    const nodes: WalkNode[] = this.walkNodes;
    const mkNode = (x: number, z: number, spawn = false, weight = 1): WalkNode => {
      const n: WalkNode = { id: nodes.length, x, z, links: [], spawn, weight };
      nodes.push(n);
      return n;
    };
    const link = (a: WalkNode, b: WalkNode, pts?: number[], cw: Crosswalk | null = null) => {
      const p = pts ?? [a.x, a.z, b.x, b.z];
      const len = polylineLength(p);
      a.links.push({ to: b, pts: p, length: len, crosswalk: cw });
      b.links.push({ to: a, pts: reversePolyline(p), length: len, crosswalk: cw });
    };
    // Side nodes per (junction, side): [leftNode, rightNode] as seen looking out from the junction along the side.
    const sideNodes = new Map<string, [WalkNode, WalkNode]>();
    for (const j of this.junctions.values()) {
      const w = j.def.pedWeight ?? 1;
      if (j.kind === 'edge') {
        const side = SIDES.find((s) => j.roads.has(s));
        if (!side) continue;
        const road = j.roads.get(side)!;
        if (road.def.noSidewalk) continue;
        const [dx, dz] = SIDE_DIR[side];
        const lx = -dz, lz = dx;
        const off = road.halfWidth + SIDEWALK_W / 2;
        const l = mkNode(j.x - lx * off, j.z - lz * off, true, w);
        const r = mkNode(j.x + lx * off, j.z + lz * off, true, w);
        sideNodes.set(`${j.id}:${side}`, [l, r]);
        continue;
      }
      if (j.kind === 'crossing') {
        // Mid-block crossing: one node pair, shared by both sides (mirrored), joined by the crosswalk.
        const sides = [...j.roads.keys()];
        const p = sides[0];
        const road = j.roads.get(p)!;
        const [dx, dz] = SIDE_DIR[p];
        const lx = -dz, lz = dx;
        const off = road.halfWidth + SIDEWALK_W / 2;
        const ln = mkNode(j.x - lx * off, j.z - lz * off, false, w);
        const rn = mkNode(j.x + lx * off, j.z + lz * off, false, w);
        sideNodes.set(`${j.id}:${p}`, [ln, rn]);
        if (sides[1]) sideNodes.set(`${j.id}:${sides[1]}`, [rn, ln]);
        if (j.crosswalks[0]) link(ln, rn, undefined, j.crosswalks[0]);
        continue;
      }
      const ring = j.kind === 'roundabout';
      const reach = j.R + SIDEWALK_W / 2;
      const corners = new Map<string, WalkNode>();
      const cornerAngle = new Map<WalkNode, number>();
      for (const s of SIDES) {
        const t = LEFT_OF[s];
        const [ax, az] = SIDE_DIR[s];
        const [bx, bz] = SIDE_DIR[t];
        const f = ring ? Math.SQRT1_2 : 1;
        const node = mkNode(j.x + (ax + bx) * reach * f, j.z + (az + bz) * reach * f, false, w);
        corners.set(s + t, node);
        cornerAngle.set(node, Math.atan2(az + bz, ax + bx));
      }
      const cornerOf = (s: Side, t: Side) => corners.get(s + t) ?? corners.get(t + s)!;
      const arcLink = (a: WalkNode, b: WalkNode) => {
        if (!ring) return link(a, b);
        const a0 = Math.atan2(a.z - j.z, a.x - j.x);
        let a1 = Math.atan2(b.z - j.z, b.x - j.x);
        while (a1 - a0 > Math.PI) a1 -= Math.PI * 2;
        while (a0 - a1 > Math.PI) a1 += Math.PI * 2;
        const r = Math.hypot(a.x - j.x, a.z - j.z);
        link(a, b, snapEnds(sampleArc(j.x, j.z, r, a0, a1, 2), a, b));
      };
      for (const s of SIDES) {
        const road = j.roads.get(s);
        const [dx, dz] = SIDE_DIR[s];
        const lx = -dz, lz = dx;
        const sideA: Side = lx * SIDE_DIR[LEFT_OF[s]][0] + lz * SIDE_DIR[LEFT_OF[s]][1] > 0 ? LEFT_OF[s] : OPPOSITE[LEFT_OF[s]];
        if (!road || road.def.noSidewalk) {
          arcLink(cornerOf(s, LEFT_OF[s]), cornerOf(s, OPPOSITE[LEFT_OF[s]]));
          continue;
        }
        const dist = j.R + CROSSWALK_W / 2;
        const off = road.halfWidth + SIDEWALK_W / 2;
        const ln = mkNode(j.x + dx * dist - lx * off, j.z + dz * dist - lz * off, false, w);
        const rn = mkNode(j.x + dx * dist + lx * off, j.z + dz * dist + lz * off, false, w);
        sideNodes.set(`${j.id}:${s}`, [ln, rn]);
        const cw = j.crosswalks.find((c) => c.side === s);
        if (cw) link(ln, rn, undefined, cw);
        arcLink(rn, cornerOf(s, sideA));
        arcLink(ln, cornerOf(s, OPPOSITE[sideA]));
      }
      void cornerAngle;
    }
    // Sidewalks along roads.
    for (const road of this.roads) {
      if (road.def.noSidewalk) continue;
      const a = sideNodes.get(`${road.a.id}:${road.def.as}`);
      const b = sideNodes.get(`${road.b.id}:${road.def.bs}`);
      if (!a || !b) continue;
      const off = road.halfWidth + SIDEWALK_W / 2;
      const right = offsetPolyline(road.center, off);
      const left = offsetPolyline(road.center, -off);
      // a[1] is +lateral of side dir = right of travel when leaving a along road.
      link(a[1], b[0], snapEnds(right, a[1], b[0]));
      link(a[0], b[1], snapEnds(left, a[0], b[1]));
    }
  }

  private computeBounds(): void {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const j of this.junctions.values()) {
      minX = Math.min(minX, j.x); maxX = Math.max(maxX, j.x);
      minZ = Math.min(minZ, j.z); maxZ = Math.max(maxZ, j.z);
    }
    for (const r of this.roads) {
      for (let i = 0; i < r.center.length; i += 2) {
        minX = Math.min(minX, r.center[i]); maxX = Math.max(maxX, r.center[i]);
        minZ = Math.min(minZ, r.center[i + 1]); maxZ = Math.max(maxZ, r.center[i + 1]);
      }
    }
    this.bounds = { minX, maxX, minZ, maxZ };
  }

  exitLanesOf(j: Junction): Edge[] {
    const out: Edge[] = [];
    for (const list of j.incoming.values()) out.push(...list);
    return out;
  }
}

function pushMap(m: Map<Side, Edge[]>, side: Side, list: Edge[]) {
  m.set(side, list);
}

function snapEnds(pts: number[], a: WalkNode, b: WalkNode): number[] {
  const p = pts.slice();
  p[0] = a.x; p[1] = a.z;
  p[p.length - 2] = b.x; p[p.length - 1] = b.z;
  return p;
}

function firstCrossing(a: Edge, b: Edge): [number, number] | null {
  const pa = a.pts, pb = b.pts;
  let best: [number, number] | null = null;
  for (let i = 0; i + 3 < pa.length; i += 2) {
    for (let k = 0; k + 3 < pb.length; k += 2) {
      const hit = segIntersect(pa[i], pa[i + 1], pa[i + 2], pa[i + 3], pb[k], pb[k + 1], pb[k + 2], pb[k + 3]);
      if (hit) {
        const sa = a.cum[i / 2] + hit[0] * (a.cum[i / 2 + 1] - a.cum[i / 2]);
        const sb = b.cum[k / 2] + hit[1] * (b.cum[k / 2 + 1] - b.cum[k / 2]);
        if (!best || sa < best[0]) best = [sa, sb];
      }
    }
  }
  if (best) return best;
  // Near-miss proximity: paths that pass within a car width also conflict.
  let bestD = 2.8;
  for (let i = 0; i < pa.length; i += 2) {
    for (let k = 0; k < pb.length; k += 2) {
      const d = Math.hypot(pa[i] - pb[k], pa[i + 1] - pb[k + 1]);
      if (d < bestD) { bestD = d; best = [a.cum[i / 2], b.cum[k / 2]]; }
    }
  }
  if (best && (best[0] < 0.5 || best[1] < 0.5)) return null; // shared start region (same approach)
  return best;
}
