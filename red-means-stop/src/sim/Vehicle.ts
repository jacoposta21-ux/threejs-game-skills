import type { Edge, Junction, VehicleRef } from './Network';
import type { Personality } from './Personalities';
import type { LightState } from './Signals';
import type { VehicleSpec } from './VehicleTypes';

export type VehicleState = 'drive' | 'crashed' | 'done';

let nextId = 1;

export class Vehicle implements VehicleRef {
  readonly id = nextId++;
  route: Edge[] = [];
  ri = 0;
  edge!: Edge;
  s = 0;
  v = 0;
  acc = 0;
  /** Distance travelled since spawn (used for perception caches). */
  odo = 0;
  x = 0;
  z = 0;
  h = 0;
  y = 0;
  px = 0;
  pz = 0;
  ph = 0;
  py = 0;
  /** Quaternion for crashed (physics-driven) vehicles. */
  qx = 0;
  qy = 0;
  qz = 0;
  qw = 1;
  pq = [0, 0, 0, 1];
  lat = 0; // decaying lateral offset after lane change
  pull = 0; // pull-over lateral offset for emergency yielding
  length: number;
  width: number;
  state: VehicleState = 'drive';
  paint: string;
  // stats
  spawnTime = 0;
  ideal = 1;
  wait = 0;
  stopT = 0;
  patience = 1;
  // behaviour
  perceiveT = 0;
  zoneOut = 0;
  nextConn: Edge | null = null;
  pState: LightState | null = null;
  pStateAge = 0;
  go = true;
  committed = false;
  decisionFor: Edge | null = null;
  runRed = false;
  ranRed = false;
  hesitate = 0;
  startDelay = 0;
  starting = false;
  probeAt = Infinity; // odometer position of perceived cross-traffic obstacle
  yieldEmerg = 0;
  honkT = 4;
  braking = false;
  indicator = 0; // -1 left, 1 right
  laneChangeWait = 0;
  status = 'Cruising';
  quip = '';
  quipT = 0;
  // special
  emergency: boolean;
  siren = false;
  deadline = 0; // emergency mode: game time by which it must arrive
  broken = 0; // breakdown timer
  tow: { incident: number; phase: 'go' | 'hook' | 'leave'; timer: number } | null = null;
  incident = -1;
  wreckTime = 0;
  dest!: Junction;
  origin!: Junction;
  waitingAtLine = false;
  boxHold = false;
  courtesyFor = 0;
  obstacle = '';
  obstacleRef = 0;
  courtesyUntil = 0;
  stopReason: 'signal' | 'yield' | 'box' | 'hesitate' | null = null;
  fade = 1; // render alpha-ish scale (despawn animations)
  stuckReroutes = 0;
  lastProgressOdo = 0;
  lastProgressT = 0;

  constructor(public readonly spec: VehicleSpec, public readonly pers: Personality, paint: string) {
    this.length = spec.length;
    this.width = spec.width;
    this.emergency = !!spec.emergency;
    this.paint = paint;
  }

  get kind() { return this.spec.kind; }
  nextEdge(): Edge | null { return this.route[this.ri + 1] ?? null; }
  get speedKmh() { return Math.round(this.v * 3.6); }
}
