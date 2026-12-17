import type { Edge, Junction, Network } from './Network';

export interface RouteOptions {
  congestion?: boolean;
  /** Seconds of penalty per vehicle on a lane (congestion-aware drivers). */
  congestionWeight?: number;
  /** Lanes to treat as nearly impassable (e.g. blocked by an accident). */
  avoid?: (lane: Edge) => number;
  /** Route to a specific lane instead of an exit junction. */
  targetLane?: Edge;
}

class Heap {
  private ids: number[] = [];
  private pri: number[] = [];
  get size() { return this.ids.length; }
  push(id: number, p: number) {
    const ids = this.ids, pri = this.pri;
    ids.push(id); pri.push(p);
    let i = ids.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (pri[parent] <= pri[i]) break;
      [ids[i], ids[parent]] = [ids[parent], ids[i]];
      [pri[i], pri[parent]] = [pri[parent], pri[i]];
      i = parent;
    }
  }
  pop(): number {
    const ids = this.ids, pri = this.pri;
    const top = ids[0];
    const lastId = ids.pop()!, lastP = pri.pop()!;
    if (ids.length) {
      ids[0] = lastId; pri[0] = lastP;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < ids.length && pri[l] < pri[m]) m = l;
        if (r < ids.length && pri[r] < pri[m]) m = r;
        if (m === i) break;
        [ids[i], ids[m]] = [ids[m], ids[i]];
        [pri[i], pri[m]] = [pri[m], pri[i]];
        i = m;
      }
    }
    return top;
  }
}

const TURN_PENALTY: Record<string, number> = { left: 2.5, right: 1.2, straight: 0, ring: 0.3, enter: 1, exit: 0.2 };

/**
 * A* over the lane graph. Nodes are lanes; transitions are junction connections or a lane
 * change to an adjacent sibling lane. Returns [lane, conn, lane, ...] where two consecutive
 * lanes mean "change lane". Returns null when the destination is unreachable.
 */
export function findRoute(net: Network, start: Edge, dest: Junction | null, opts: RouteOptions = {}): Edge[] | null {
  const n = net.edges.length;
  const g = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const via = new Int32Array(n).fill(-1); // connection id used to reach lane, -2 = lane change
  const closed = new Uint8Array(n);
  const target = opts.targetLane;
  const tx = target ? target.endX : dest!.x, tz = target ? target.endZ : dest!.z;
  const h = (e: Edge) => Math.hypot(e.endX - tx, e.endZ - tz) / 19;
  const cw = opts.congestion ? opts.congestionWeight ?? 1.6 : 0;
  const isGoal = (e: Edge) => (target ? e === target : e.to === dest && e.kind === 'lane' && !e.ring);
  const laneCost = (e: Edge) => e.length / e.speed + cw * e.vehicles.length + (opts.avoid ? opts.avoid(e) : 0) + (e.closed ? 400 : 0);

  const heap = new Heap();
  g[start.id] = 0;
  heap.push(start.id, h(start));
  let found: Edge | null = null;
  let iterations = 0;
  while (heap.size && iterations++ < 20000) {
    const id = heap.pop();
    if (closed[id]) continue;
    closed[id] = 1;
    const lane = net.edges[id];
    if (isGoal(lane)) { found = lane; break; }
    const base = g[id];
    for (const c of lane.out) {
      const to = c.toLane!;
      const cost = base + c.length / c.speed + (TURN_PENALTY[c.turn] ?? 0) + cw * c.vehicles.length * 1.5 + laneCost(to);
      if (cost < g[to.id]) {
        g[to.id] = cost; prev[to.id] = id; via[to.id] = c.id;
        heap.push(to.id, cost + h(to));
      }
    }
    // Lane changes only make sense while there is road left to change on.
    for (const sib of [lane.left, lane.right]) {
      if (!sib || sib.closed) continue;
      const cost = base + 3 + cw * sib.vehicles.length * 0.5 + (opts.avoid ? opts.avoid(sib) : 0);
      if (cost < g[sib.id]) {
        g[sib.id] = cost; prev[sib.id] = id; via[sib.id] = -2;
        heap.push(sib.id, cost + h(sib));
      }
    }
  }
  if (!found) return null;
  const route: Edge[] = [];
  let cur: number = found.id;
  while (cur !== -1) {
    route.push(net.edges[cur]);
    const v = via[cur];
    if (v >= 0) route.push(net.edges[v]);
    cur = prev[cur];
  }
  route.reverse();
  // A route must not change lanes twice in a row back and forth; collapse such oscillations.
  for (let i = 0; i + 2 < route.length; i++) {
    if (route[i].kind === 'lane' && route[i + 1].kind === 'lane' && route[i + 2] === route[i]) {
      route.splice(i + 1, 2);
      i = Math.max(-1, i - 2);
    }
  }
  return route;
}

/** Ideal free-flow travel time along a route (seconds). */
export function routeIdealTime(route: Edge[]): number {
  let t = 0;
  for (let i = 0; i < route.length; i++) {
    const e = route[i];
    if (i > 0 && e.kind === 'lane' && route[i - 1].kind === 'lane') continue; // lane change
    t += e.length / Math.min(e.speed, 13);
  }
  return t;
}
