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
  {
    id: 6,
    name: 'New York',
    tagline: 'One-way avenues, yellow cabs and a wall of horns.',
    theme: 'nyc',
    junctions: [
      { id: 'a', x: -40, z: -36, kind: 'signal' }, { id: 'b', x: 40, z: -36, kind: 'signal' },
      { id: 'c', x: -40, z: 36, kind: 'signal' }, { id: 'd', x: 40, z: 36, kind: 'signal' },
      E('aw', -120, -36, 'Hudson Yards'), E('be', 120, -36, 'East River', { spawnWeight: 0.2, noSpawn: true }),
      E('cw', -120, 36, 'Tribeca', { noSpawn: true }), E('de', 120, 36, 'Queens Bridge', { spawnWeight: 1.3 }),
      E('an', -40, -110, 'Harlem', { noSpawn: true }), E('bn', 40, -110, 'Central Park', { spawnWeight: 1.2 }),
      E('cs', -40, 110, 'Wall Street', { spawnWeight: 1.2 }), E('ds', 40, 110, 'Brooklyn', { noSpawn: true }),
    ],
    roads: [
      // westbound/eastbound one-way streets alternate, avenues alternate north/south
      { a: 'aw', as: 'E', b: 'a', bs: 'W', lanes: 2, oneWay: true, style: 'avenue' },
      { a: 'a', as: 'E', b: 'b', bs: 'W', lanes: 2, oneWay: true, style: 'avenue' },
      { a: 'b', as: 'E', b: 'be', bs: 'W', lanes: 2, oneWay: true, style: 'avenue' },
      { a: 'de', as: 'W', b: 'd', bs: 'E', lanes: 2, oneWay: true, style: 'avenue' },
      { a: 'd', as: 'W', b: 'c', bs: 'E', lanes: 2, oneWay: true, style: 'avenue' },
      { a: 'c', as: 'W', b: 'cw', bs: 'E', lanes: 2, oneWay: true, style: 'avenue' },
      { a: 'cs', as: 'N', b: 'c', bs: 'S', lanes: 2, oneWay: true }, { a: 'c', as: 'N', b: 'a', bs: 'S', lanes: 2, oneWay: true },
      { a: 'a', as: 'N', b: 'an', bs: 'S', lanes: 2, oneWay: true },
      { a: 'bn', as: 'S', b: 'b', bs: 'N', lanes: 2, oneWay: true }, { a: 'b', as: 'S', b: 'd', bs: 'N', lanes: 2, oneWay: true },
      { a: 'd', as: 'S', b: 'ds', bs: 'N', lanes: 2, oneWay: true },
    ],
    sim: {
      spawnRate: 34, ruleBreak: 0.6, maxVehicles: 110,
      mix: { taxi: 5, sedan: 3, suv: 2, van: 2, bus: 1, truck: 0.6, motorcycle: 0.6, compact: 1 },
      personalities: { impatient: 3, aggressive: 2, professional: 3, calm: 2, distracted: 1.5, inexperienced: 0.5 },
      emergencyRate: 0.3,
    },
    ramp: 0.3,
    duration: 240,
    goal: 85,
    stars: [{ kind: 'accidentsMax', value: 2 }, { kind: 'efficiencyMin', value: 65 }],
    events: ['breakdown', 'emergency', 'eventEnding', 'roadworks', 'rushHour'],
    firstEventAt: 40,
    eventEvery: [35, 55],
    peds: 70,
    hint: 'One-way streets have no oncoming traffic: alternate the two flows and keep turns moving.',
    cost: 0,
    tall: 1.7,
  },
  {
    id: 7,
    name: 'Bangkok',
    tagline: 'Tuk-tuks, scooters and a roundabout that never stops.',
    theme: 'bangkok',
    junctions: [
      { id: 'a', x: -46, z: -10, kind: 'signal' },
      { id: 'rb', x: 46, z: -10, kind: 'roundabout', ringRadius: 12 },
      { id: 't', x: -46, z: 64, kind: 'priority', major: 'NS' },
      E('w', -135, -10, 'Chinatown'), E('n', -46, -100, 'Grand Palace'), E('rn', 46, -100, 'Siam Square', { spawnWeight: 1.3 }),
      E('re', 135, -10, 'Sukhumvit', { spawnWeight: 1.3 }), E('rs', 46, 90, 'Lumphini'), E('s', -46, 140, 'River Pier'), E('tw', -135, 64, 'Night Market'),
    ],
    roads: [
      { a: 'w', as: 'E', b: 'a', bs: 'W' }, { a: 'a', as: 'E', b: 'rb', bs: 'W', lanes: 2 },
      { a: 'n', as: 'S', b: 'a', bs: 'N' }, { a: 'a', as: 'S', b: 't', bs: 'N' }, { a: 't', as: 'S', b: 's', bs: 'N' },
      { a: 'tw', as: 'E', b: 't', bs: 'W' },
      { a: 'rn', as: 'S', b: 'rb', bs: 'N' }, { a: 'rb', as: 'E', b: 're', bs: 'W', lanes: 2 }, { a: 'rb', as: 'S', b: 'rs', bs: 'N' },
    ],
    sim: {
      spawnRate: 25, ruleBreak: 0.55, maxVehicles: 100,
      mix: { tuktuk: 4, motorcycle: 5, taxi: 2, compact: 2, sedan: 1.5, van: 1, bus: 0.6, pickup: 1 },
      personalities: { impatient: 2, aggressive: 2, distracted: 2, calm: 2, professional: 2, inexperienced: 1 },
    },
    ramp: 0.3,
    duration: 240,
    goal: 70,
    stars: [{ kind: 'accidentsMax', value: 3 }, { kind: 'closeCallsMax', value: 3 }],
    events: ['rain', 'breakdown', 'ducks', 'surge', 'malfunction'],
    firstEventAt: 40,
    eventEvery: [35, 55],
    peds: 60,
    hint: 'Scooters squeeze through every gap. Give the roundabout feeder long greens so the ring never locks.',
    cost: 0,
  },
  {
    id: 8,
    name: 'Jakarta',
    tagline: 'Motorbike swarms and a three-signal corridor.',
    theme: 'jakarta',
    junctions: [
      { id: 'a', x: -80, z: 0, kind: 'signal' }, { id: 'b', x: 0, z: 0, kind: 'signal' }, { id: 'c', x: 80, z: 0, kind: 'signal' },
      E('w', -165, 0, 'Kota Tua'), E('e', 165, 0, 'Sudirman', { spawnWeight: 1.4 }),
      E('an', -80, -85, 'Menteng'), E('as', -80, 85, 'Glodok'), E('bn', 0, -85, 'Monas', { spawnWeight: 1.2 }),
      E('bs', 0, 85, 'Tanah Abang'), E('cn', 80, -85, 'Kuningan'), E('cs', 80, 85, 'Blok M'),
    ],
    roads: [
      { a: 'w', as: 'E', b: 'a', bs: 'W', lanes: 2, style: 'avenue' }, { a: 'a', as: 'E', b: 'b', bs: 'W', lanes: 2, style: 'avenue' },
      { a: 'b', as: 'E', b: 'c', bs: 'W', lanes: 2, style: 'avenue' }, { a: 'c', as: 'E', b: 'e', bs: 'W', lanes: 2, style: 'avenue' },
      { a: 'an', as: 'S', b: 'a', bs: 'N' }, { a: 'a', as: 'S', b: 'as', bs: 'N' },
      { a: 'bn', as: 'S', b: 'b', bs: 'N' }, { a: 'b', as: 'S', b: 'bs', bs: 'N' },
      { a: 'cn', as: 'S', b: 'c', bs: 'N' }, { a: 'c', as: 'S', b: 'cs', bs: 'N' },
    ],
    sim: {
      spawnRate: 40, ruleBreak: 0.65, maxVehicles: 130,
      mix: { motorcycle: 8, compact: 2, sedan: 2, van: 1.5, bus: 0.8, truck: 0.6, taxi: 1, pickup: 1 },
      personalities: { impatient: 3, aggressive: 2.5, distracted: 2, calm: 1.5, professional: 1.5, inexperienced: 1 },
      emergencyRate: 0.2,
    },
    ramp: 0.35,
    duration: 240,
    goal: 100,
    stars: [{ kind: 'accidentsMax', value: 3 }, { kind: 'avgWaitMax', value: 24 }],
    events: ['rain', 'rushHour', 'breakdown', 'roadworks', 'emergency', 'malfunction'],
    firstEventAt: 35,
    eventEvery: [30, 50],
    peds: 55,
    hint: 'Run a green wave along the corridor — platoons that hit three greens in a row clear fast.',
    cost: 0,
  },
  {
    id: 9,
    name: 'Tokyo',
    tagline: 'Neon nights and the famous scramble crossing.',
    theme: 'tokyo',
    scramble: ['x'],
    junctions: [
      { id: 'x', x: 0, z: 0, kind: 'signal', pedWeight: 4 }, { id: 'y', x: 90, z: 0, kind: 'signal' },
      { id: 'z', x: 0, z: 80, kind: 'signal' },
      E('w', -95, 0, 'Harajuku'), E('n', 0, -90, 'Shinjuku', { spawnWeight: 1.3 }), E('yn', 90, -90, 'Roppongi'),
      E('ye', 175, 0, 'Ginza'), E('ys', 90, 160, 'Ebisu'), E('zw', -95, 80, 'Daikanyama'), E('zs', 0, 160, 'Meguro'),
    ],
    roads: [
      { a: 'w', as: 'E', b: 'x', bs: 'W', lanes: 2 }, { a: 'x', as: 'E', b: 'y', bs: 'W', lanes: 2 }, { a: 'y', as: 'E', b: 'ye', bs: 'W', lanes: 2 },
      { a: 'n', as: 'S', b: 'x', bs: 'N', lanes: 2 }, { a: 'x', as: 'S', b: 'z', bs: 'N' }, { a: 'z', as: 'S', b: 'zs', bs: 'N' },
      { a: 'yn', as: 'S', b: 'y', bs: 'N' }, { a: 'y', as: 'S', b: 'ys', bs: 'N' }, { a: 'zw', as: 'E', b: 'z', bs: 'W' },
    ],
    sim: {
      spawnRate: 20, ruleBreak: 0.2, maxVehicles: 100,
      mix: { compact: 4, taxi: 3, sedan: 2, van: 2, motorcycle: 1, bus: 0.6, truck: 0.4 },
      personalities: { calm: 4, professional: 4, distracted: 1.5, impatient: 1, inexperienced: 1, aggressive: 0.3 },
    },
    ramp: 0.3,
    duration: 240,
    goal: 60,
    stars: [{ kind: 'closeCallsMax', value: 1 }, { kind: 'efficiencyMin', value: 70 }],
    events: ['rain', 'eventEnding', 'malfunction', 'breakdown', 'ducks'],
    firstEventAt: 40,
    eventEvery: [35, 55],
    peds: 90,
    hint: 'The scramble phase stops ALL cars so crowds cross every way. Use it before the sidewalks overflow.',
    cost: 0,
    tall: 1.3,
  },
  {
    id: 10,
    name: 'Megacity',
    tagline: 'Six junctions, a roundabout and a highway. Everything at once.',
    theme: 'mega',
    junctions: [
      { id: 'a', x: -80, z: -45, kind: 'signal' }, { id: 'b', x: 0, z: -45, kind: 'signal' }, { id: 'c', x: 80, z: -45, kind: 'signal' },
      { id: 'd', x: -80, z: 45, kind: 'signal' }, { id: 'r', x: 0, z: 45, kind: 'roundabout', ringRadius: 13 }, { id: 'f', x: 80, z: 45, kind: 'signal' },
      { id: 'h', x: 165, z: 45, kind: 'priority', major: 'NS', noLeft: true, crosswalks: false },
      E('aw', -165, -45, 'Old Port'), E('dw', -165, 45, 'Airport', { spawnWeight: 1.3 }),
      E('an', -80, -125, 'University'), E('bn', 0, -125, 'Stadium'), E('cn', 80, -125, 'Tech Park'),
      E('ds', -80, 130, 'Suburbs'), E('rs', 0, 130, 'Hospital'), E('fs', 80, 130, 'Mall'),
      E('hn', 165, -125, 'Ring Road North', { spawnWeight: 1.5 }), E('hs', 165, 140, 'Ring Road South', { spawnWeight: 1.5 }),
      E('ce', 165, -45, 'Riverside'),
    ],
    roads: [
      { a: 'aw', as: 'E', b: 'a', bs: 'W', lanes: 2, turnLane: true, style: 'avenue' },
      { a: 'a', as: 'E', b: 'b', bs: 'W', lanes: 2, turnLane: true, style: 'avenue' },
      { a: 'b', as: 'E', b: 'c', bs: 'W', lanes: 2, turnLane: true, style: 'avenue' },
      { a: 'c', as: 'E', b: 'ce', bs: 'W', lanes: 2, style: 'avenue' },
      { a: 'dw', as: 'E', b: 'd', bs: 'W' }, { a: 'd', as: 'E', b: 'r', bs: 'W' }, { a: 'r', as: 'E', b: 'f', bs: 'W' },
      { a: 'f', as: 'E', b: 'h', bs: 'W', speed: 15 },
      { a: 'an', as: 'S', b: 'a', bs: 'N' }, { a: 'a', as: 'S', b: 'd', bs: 'N' }, { a: 'd', as: 'S', b: 'ds', bs: 'N' },
      { a: 'bn', as: 'S', b: 'b', bs: 'N' }, { a: 'b', as: 'S', b: 'r', bs: 'N' }, { a: 'r', as: 'S', b: 'rs', bs: 'N' },
      { a: 'cn', as: 'S', b: 'c', bs: 'N' }, { a: 'c', as: 'S', b: 'f', bs: 'N' }, { a: 'f', as: 'S', b: 'fs', bs: 'N' },
      { a: 'hn', as: 'S', b: 'h', bs: 'N', lanes: 2, style: 'highway', speed: 19, noSidewalk: true },
      { a: 'h', as: 'S', b: 'hs', bs: 'N', lanes: 2, style: 'highway', speed: 19, noSidewalk: true },
    ],
    sim: {
      spawnRate: 44, ruleBreak: 0.4, maxVehicles: 170,
      mix: { sedan: 4, compact: 3, suv: 2, taxi: 2, van: 2, truck: 1.2, bus: 1, motorcycle: 1.5, sports: 0.6, pickup: 1 },
      personalities: { calm: 3, professional: 3, impatient: 2, aggressive: 1.5, distracted: 1.5, inexperienced: 1 },
      emergencyRate: 0.35,
    },
    ramp: 0.3,
    duration: 270,
    goal: 120,
    stars: [{ kind: 'accidentsMax', value: 3 }, { kind: 'efficiencyMin', value: 60 }],
    events: ['rushHour', 'rain', 'malfunction', 'breakdown', 'roadworks', 'emergency', 'eventEnding', 'surge', 'ducks'],
    firstEventAt: 35,
    eventEvery: [28, 45],
    peds: 80,
    hint: 'You cannot watch everything. Put quiet junctions on AUTO and fight the fires yourself.',
    cost: 0,
    tall: 1.15,
  },
];

export function levelById(id: number): LevelDef {
  return LEVELS.find((l) => l.id === id) ?? LEVELS[0];
}
