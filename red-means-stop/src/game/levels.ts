import type { JunctionDef, RoadDef } from '../sim/Network';
import type { SimConfig } from '../sim/TrafficSim';

export type ThemeId = 'suburb' | 'commuter' | 'school' | 'downtown' | 'industrial' | 'nyc' | 'bangkok' | 'jakarta' | 'tokyo' | 'mega';
export type EventId = 'rushHour' | 'rain' | 'malfunction' | 'breakdown' | 'roadworks' | 'emergency' | 'eventEnding' | 'surge' | 'ducks';

export type ObjectiveKind = 'deliver' | 'accidentsMax' | 'avgWaitMax' | 'efficiencyMin' | 'closeCallsMax' | 'emergencyOnTime';

export interface Objective {
  kind: ObjectiveKind;
  value: number;
}

export interface LevelDef {
  id: number;
  name: string;
  tagline: string;
  theme: ThemeId;
  junctions: JunctionDef[];
  roads: RoadDef[];
  sim: Partial<SimConfig>;
  /** Spawn rate multiplier gained per minute of play. */
  ramp: number;
  duration: number;
  goal: number; // vehicles to deliver
  stars: [Objective, Objective];
  events: EventId[];
  firstEventAt: number;
  eventEvery: [number, number];
  peds: number; // target pedestrian count
  scramble?: string[];
  tutorial?: boolean;
  /** Seconds into the level when a timed ambulance is dispatched (emergency objective). */
  ambulanceAt?: number;
  hint: string;
  cost: number; // money needed to unlock (in addition to finishing the previous level)
  buildingDensity?: number;
  tall?: number; // building height multiplier
}

const E = (id: string, x: number, z: number, name: string, extra: Partial<JunctionDef> = {}): JunctionDef => ({ id, x, z, kind: 'edge', name, ...extra });

export const LEVELS: LevelDef[] = [
  {
    id: 1,
    name: 'First Intersection',
    tagline: 'A quiet suburban crossroads. Learn the lights.',
    theme: 'suburb',
    junctions: [
      { id: 'c', x: 0, z: 0, kind: 'signal' },
      E('w', -75, 0, 'Maple Grove'), E('e', 75, 0, 'Riverside'), E('n', 0, -75, 'Oak Hill'), E('s', 0, 75, 'Town Center'),
    ],
    roads: [
      { a: 'w', as: 'E', b: 'c', bs: 'W' }, { a: 'c', as: 'E', b: 'e', bs: 'W' },
      { a: 'n', as: 'S', b: 'c', bs: 'N' }, { a: 'c', as: 'S', b: 's', bs: 'N' },
    ],
    sim: {
      spawnRate: 14, ruleBreak: 0.15, maxVehicles: 40,
      mix: { sedan: 4, compact: 4, suv: 2, pickup: 1, van: 1 },
      personalities: { calm: 6, professional: 2, inexperienced: 1, distracted: 1, impatient: 1 },
    },
    ramp: 0.2,
    duration: 180,
    goal: 30,
    stars: [{ kind: 'accidentsMax', value: 0 }, { kind: 'avgWaitMax', value: 18 }],
    events: [],
    firstEventAt: 999,
    eventEvery: [999, 999],
    peds: 10,
    tutorial: true,
    hint: 'Tap a light to let the waiting queue go. The other direction stops automatically.',
    cost: 0,
    buildingDensity: 0.7,
  },
  {
    id: 2,
    name: 'Morning Rush',
    tagline: 'Two linked crossroads and a flood of commuters.',
    theme: 'commuter',
    junctions: [
      { id: 'a', x: -32, z: 0, kind: 'signal' }, { id: 'b', x: 32, z: 0, kind: 'signal' },
      E('w', -105, 0, 'Suburbs'), E('e', 105, 0, 'Business Park'),
      E('an', -32, -78, 'Hillside'), E('as', -32, 78, 'Lakeview'), E('bn', 32, -78, 'Station'), E('bs', 32, 78, 'Market'),
    ],
    roads: [
      { a: 'w', as: 'E', b: 'a', bs: 'W', speed: 14 }, { a: 'a', as: 'E', b: 'b', bs: 'W' }, { a: 'b', as: 'E', b: 'e', bs: 'W', speed: 14 },
      { a: 'an', as: 'S', b: 'a', bs: 'N' }, { a: 'a', as: 'S', b: 'as', bs: 'N' },
      { a: 'bn', as: 'S', b: 'b', bs: 'N' }, { a: 'b', as: 'S', b: 'bs', bs: 'N' },
    ],
    sim: {
      spawnRate: 21, ruleBreak: 0.3, maxVehicles: 60,
      mix: { sedan: 4, compact: 3, suv: 2, van: 1, pickup: 1, sports: 0.6, bus: 0.4 },
      personalities: { calm: 4, professional: 2, impatient: 2, aggressive: 1, distracted: 1, inexperienced: 1 },
    },
    ramp: 0.35,
    duration: 210,
    goal: 50,
    stars: [{ kind: 'accidentsMax', value: 1 }, { kind: 'efficiencyMin', value: 70 }],
    events: ['rushHour', 'breakdown'],
    firstEventAt: 55,
    eventEvery: [50, 70],
    peds: 18,
    hint: 'Switch the two crossroads together so the main road flows as a green wave.',
    cost: 0,
  },
  {
    id: 3,
    name: 'School Zone',
    tagline: 'Crossing guards are on strike. You are the crossing guard.',
    theme: 'school',
    junctions: [
      { id: 'c', x: 0, z: 18, kind: 'signal' },
      { id: 'x', x: 0, z: -34, kind: 'crossing', pedWeight: 5 },
      { id: 't', x: 52, z: 18, kind: 'priority', major: 'EW', crosswalks: false },
      E('n', 0, -100, 'Elm Street'), E('s', 0, 90, 'Harbor Road'), E('w', -95, 18, 'Westfield', { pedWeight: 2 }), E('e', 110, 18, 'University'),
      E('ts', 52, 90, 'Sports Park', { spawnWeight: 0.6 }),
    ],
    roads: [
      { a: 'n', as: 'S', b: 'x', bs: 'N' }, { a: 'x', as: 'S', b: 'c', bs: 'N' }, { a: 'c', as: 'S', b: 's', bs: 'N' },
      { a: 'w', as: 'E', b: 'c', bs: 'W' }, { a: 'c', as: 'E', b: 't', bs: 'W' }, { a: 't', as: 'E', b: 'e', bs: 'W' },
      { a: 't', as: 'S', b: 'ts', bs: 'N' },
    ],
    sim: {
      spawnRate: 18, ruleBreak: 0.3, maxVehicles: 60,
      mix: { sedan: 4, compact: 3, suv: 3, schoolbus: 1.2, van: 1, pickup: 1 },
      personalities: { calm: 4, professional: 1, distracted: 2, impatient: 1, aggressive: 1, inexperienced: 2 },
    },
    ramp: 0.3,
    duration: 210,
    goal: 40,
    stars: [{ kind: 'closeCallsMax', value: 1 }, { kind: 'efficiencyMin', value: 70 }],
    events: ['ducks', 'breakdown', 'rain'],
    firstEventAt: 60,
    eventEvery: [50, 75],
    peds: 42,
    hint: 'Children gather at the school crossing. Give them a walk phase before they get restless.',
    cost: 150,
  },
  {
    id: 4,
    name: 'Downtown',
    tagline: 'A grid of avenues, buses and taxis that never sleep.',
    theme: 'downtown',
    junctions: [
      { id: 'a', x: -34, z: -30, kind: 'signal' }, { id: 'b', x: 34, z: -30, kind: 'signal' },
      { id: 'c', x: -34, z: 36, kind: 'signal' }, { id: 'd', x: 34, z: 36, kind: 'signal' },
      E('aw', -115, -30, 'West End'), E('be', 115, -30, 'Financial District', { spawnWeight: 1.4 }),
      E('cw', -115, 36, 'Museum Quarter'), E('de', 115, 36, 'Convention Center'),
      E('an', -34, -100, 'Uptown'), E('bn', 34, -100, 'Central Park'), E('cs', -34, 105, 'Chinatown'), E('ds', 34, 105, 'Harborfront'),
    ],
    roads: [
      { a: 'aw', as: 'E', b: 'a', bs: 'W', lanes: 2, turnLane: true, style: 'avenue' },
      { a: 'a', as: 'E', b: 'b', bs: 'W', lanes: 2, turnLane: true, style: 'avenue' },
      { a: 'b', as: 'E', b: 'be', bs: 'W', lanes: 2, turnLane: true, style: 'avenue' },
      { a: 'cw', as: 'E', b: 'c', bs: 'W' }, { a: 'c', as: 'E', b: 'd', bs: 'W' }, { a: 'd', as: 'E', b: 'de', bs: 'W' },
      { a: 'an', as: 'S', b: 'a', bs: 'N' }, { a: 'a', as: 'S', b: 'c', bs: 'N' }, { a: 'c', as: 'S', b: 'cs', bs: 'N' },
      { a: 'bn', as: 'S', b: 'b', bs: 'N' }, { a: 'b', as: 'S', b: 'd', bs: 'N' }, { a: 'd', as: 'S', b: 'ds', bs: 'N' },
    ],
    sim: {
      spawnRate: 31, ruleBreak: 0.5, maxVehicles: 100,
      mix: { sedan: 4, taxi: 3, compact: 2, suv: 2, van: 2, bus: 1, sports: 0.7, motorcycle: 1, pickup: 0.5 },
      personalities: { calm: 3, professional: 3, impatient: 2, aggressive: 2, distracted: 1, inexperienced: 1 },
      emergencyRate: 0.25,
    },
    ramp: 0.3,
    duration: 240,
    goal: 75,
    stars: [{ kind: 'accidentsMax', value: 2 }, { kind: 'avgWaitMax', value: 22 }],
    events: ['breakdown', 'emergency', 'eventEnding', 'malfunction', 'rain'],
    firstEventAt: 45,
    eventEvery: [40, 60],
    peds: 60,
    hint: 'The avenue carries most traffic. Keep it green, but never starve the side streets.',
    cost: 400,
    tall: 1.6,
  },
  {
    id: 5,
    name: 'Industrial District',
    tagline: 'Heavy trucks, a roundabout and the highway on-ramp.',
    theme: 'industrial',
    junctions: [
      { id: 's1', x: -50, z: -30, kind: 'signal' },
      { id: 'rb', x: 44, z: -30, kind: 'roundabout', ringRadius: 13 },
      { id: 't1', x: -50, z: 52, kind: 'priority', major: 'EW', crosswalks: false },
      { id: 'h', x: 128, z: 52, kind: 'priority', major: 'NS', noLeft: true, crosswalks: false },
      E('ws', -140, -30, 'Old Town'), E('ns', -50, -120, 'Harbor'), E('nr', 40, -120, 'Rail Yard'),
      E('wt', -140, 52, 'Suburbs'), E('gate', 34, 52, 'Steel Mill Gate', { spawnWeight: 1.3 }),
      E('hn', 128, -125, 'Highway North', { spawnWeight: 1.5 }), E('hs', 128, 145, 'Highway South', { spawnWeight: 1.5 }),
    ],
    roads: [
      { a: 'ws', as: 'E', b: 's1', bs: 'W' }, { a: 's1', as: 'E', b: 'rb', bs: 'W' },
      { a: 'ns', as: 'S', b: 's1', bs: 'N' }, { a: 's1', as: 'S', b: 't1', bs: 'N' },
      { a: 'rb', as: 'N', b: 'nr', bs: 'S' },
      { a: 'wt', as: 'E', b: 't1', bs: 'W' }, { a: 't1', as: 'E', b: 'gate', bs: 'W' },
      { a: 'rb', as: 'S', b: 'h', bs: 'W', speed: 15 },
      { a: 'hn', as: 'S', b: 'h', bs: 'N', lanes: 2, style: 'highway', speed: 19, noSidewalk: true },
      { a: 'h', as: 'S', b: 'hs', bs: 'N', lanes: 2, style: 'highway', speed: 19, noSidewalk: true },
    ],
    sim: {
      spawnRate: 26, ruleBreak: 0.5, maxVehicles: 90,
      mix: { truck: 3, van: 2, pickup: 2, sedan: 2, compact: 1, suv: 1, bus: 0.4 },
      personalities: { calm: 3, professional: 4, impatient: 1, aggressive: 1, distracted: 1, inexperienced: 0.5 },
    },
    ramp: 0.3,
    duration: 240,
    goal: 60,
    stars: [{ kind: 'emergencyOnTime', value: 1 }, { kind: 'accidentsMax', value: 2 }],
    events: ['breakdown', 'roadworks', 'surge', 'malfunction'],
    firstEventAt: 50,
    eventEvery: [45, 65],
    peds: 22,
    ambulanceAt: 75,
    hint: 'Trucks are slow to start and slow to stop. Give them long greens and early yellows.',
    cost: 800,
  },
];

export function levelById(id: number): LevelDef {
  return LEVELS.find((l) => l.id === id) ?? LEVELS[0];
}
