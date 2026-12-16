import * as THREE from 'three';
import type { LevelDef } from './types';
import { MOODS, V } from './common';
import { Door, Lasers, Lever, Phaseable, Postcard } from '../gameplay/Objects';
import { Pickup } from '../gameplay/Objects2';

/**
 * Level 4 — Night at the Museum (stealth). The part sits in the Space Hall
 * behind a laser grid; Guard Waldo patrols the lobby with a flashlight.
 * Route A: possess Night Watchman Otto, unlock the security room, pull the lever.
 * Route B: Lady Mopewell the ghost phases through the back bars and pulls it.
 * Secret: Slink picks the curator's office lock.
 */
const wallC = '#c8c0d8';
const trim = '#f4f0e8';
const LIGHTS = [
  { x: 0, y: 4, z: -15, color: '#ffe0a0', intensity: 7, distance: 16 },
  { x: 0, y: 4, z: 15, color: '#9fc8ff', intensity: 9, distance: 18 },
  { x: -11, y: 4, z: 0, color: '#c8b0ff', intensity: 6, distance: 14 },
  { x: 12, y: 3, z: 0, color: '#ffe0a0', intensity: 6, distance: 12 },
];

export const L04: LevelDef = {
  id: 'L4',
  num: 4,
  name: 'Night at the Museum',
  tagline: 'Fizzwick Museum · after hours',
  story: 'The museum put Glim\'s part on display as a "meteorite". It\'s night: lasers are on and Guard Waldo is on patrol. Don\'t get spotted!',
  color: '#3bb3a8',
  map: [60, 66],
  music: 'museum',
  amb: 'museum',
  mood: { ...MOODS.night, lights: LIGHTS },
  bounds: [-20, 20, -22, 22],
  spawn: [0, -19.5, 0],
  hosts: ['nightguard', 'ghost', 'thief'],
  showcase: { pos: [14, 12, -18], look: [0, 1, 2] },
  ground: (x, z) => {
    const chk = ((Math.floor(x / 2) + Math.floor(z / 2)) & 1) === 1;
    if (z > 8) return chk ? '#2a2a5a' : '#23234a';
    if (Math.abs(x) < 3 && z > -8) return '#8a2a3a';
    return chk ? '#f4f0e8' : '#3a3348';
  },
  build(ctx) {
    const { k, props, col, signs, g } = ctx;
    const w = k.world;
    const wall = (x0: number, z0: number, x1: number, z1: number, h = 5) => props.wall(x0, z0, x1, z1, h, wallC, 0.5, trim);

    // ---- outer shell
    wall(-20, -22, -2, -22);
    wall(2, -22, 20, -22);
    wall(-20, 22, 20, 22);
    wall(-20, -22, -20, 22);
    wall(20, -22, 20, 22);
    props.fence(-2, -22.6, 2, -22.6, '#2a2238', 1.2);
    // Lobby / wings divider (doorways at x = ±12) and the central corridor.
    wall(-20, -8, -13.2, -8);
    wall(-10.8, -8, -3, -8);
    wall(3, -8, 10.8, -8);
    wall(13.2, -8, 20, -8);
    wall(-3, -8, -3, 8);
    wall(3, -8, 3, 8);
    wall(-20, 8, -3, 8);
    wall(3, 8, 20, 8);
    signs.add('SPACE HALL →', 0, 3.6, -7.7, 2.4, Math.PI, { bg: '#2d3a6b', fg: '#9fd8ff', shape: 'banner' });
    signs.add('DINOSAURS & EGYPT', -12, 3.6, -7.7, 2.6, Math.PI, { bg: '#3bb3a8', fg: '#fff', shape: 'banner' });
    signs.add('STAFF WING', 12, 3.6, -7.7, 2.0, Math.PI, { bg: '#2a2238', fg: '#ffe27a', shape: 'banner' });

    // ---- lasers across the central corridor
    ctx.add(new Lasers('lasers', 'L4', [[-2.7, 5, 2.7, 5]], 'lasersOff', g));
    signs.add('LASER GRID ACTIVE', 0, 2.6, 4.6, 2.2, Math.PI, { bg: '#e2473f', fg: '#fff', shape: 'rect' });

    // ---- Space Hall: the "meteorite"
    w.cyl(0, 0, 16, 1.6, 1.8, 0.5, '#2d3a6b', 12);
    w.cyl(0, 0.5, 16, 0.6, 0.7, 0.9, '#f4f0e8', 10);
    col.box(0, 0, 16, 1.6, 1.4, 1.6);
    ctx.add(new Pickup('part', 'L4', V(0, 2.2, 16), 'part', g));
    signs.add('METEORITE (PROBABLY)', 0, 0.35, 14.15, 2.2, Math.PI, { bg: '#f4f0e8', fg: '#2d3a6b', shape: 'rect' });
    for (let i = 0; i < 9; i += 1) {
      const a = (i / 9) * Math.PI * 2;
      const r = 5 + (i % 3);
      k.glow.sphere(Math.cos(a) * r, 3.2 + (i % 4) * 0.5, 15 + Math.sin(a) * r * 0.6, 0.25 + (i % 3) * 0.12, ['#ffe27a', '#ff8fc0', '#9fd8ff'][i % 3], 8, 6);
    }
    w.sphere(-12, 3.5, 16, 2.2, '#e2a86a', 12, 8);
    w.add(new THREE.TorusGeometry(3.2, 0.15, 4, 28), '#f4e6c8', { x: -12, y: 3.5, z: 16, rx: 1.2 });
    w.sphere(12, 3, 17, 1.5, '#4a8fe0', 12, 8);
    k.metal.cyl(-12, 0, 16, 0.08, 0.08, 1.4, '#2a2238', 5);
    k.metal.cyl(12, 0, 17, 0.08, 0.08, 1.5, '#2a2238', 5);
    ctx.add(new Postcard('pc-L4-space', 'L4', V(15, 0.8, 20), 'Wish You Were Here', '"Found a model of my home planet. They got the colour wrong. — Glim"', g));

    // ---- west wing: dinosaur + Egypt (costume in a ghost-only display case)
    for (let i = 0; i < 9; i += 1) w.add(new THREE.BoxGeometry(0.3, 0.3, 0.9), '#f4ecd8', { x: -14 + i * 0.9, y: 2.6 + Math.sin(i * 0.6) * 0.4, z: 2 });
    for (let i = 0; i < 6; i += 1) w.add(new THREE.TorusGeometry(0.6, 0.08, 4, 10, Math.PI), '#f4ecd8', { x: -12.5 + i * 0.6, y: 2.4, z: 2, ry: Math.PI / 2 });
    w.sphere(-6, 3.0, 2, 0.6, '#f4ecd8', 8, 6);
    for (const [x, z] of [[-12.5, 1.4], [-12.5, 2.6], [-9, 1.4], [-9, 2.6]]) w.block(x, 0, z, 0.2, 2.3, 0.2, '#f4ecd8');
    w.block(-11, 0, 2, 7, 0.3, 2.4, '#5a5578');
    col.box(-11, 0, 2, 7, 2.6, 2.4);
    signs.add('T. REX (MOSTLY)', -11, 0.6, 3.25, 1.8, 0, { bg: '#f4f0e8', fg: '#2a2238', shape: 'rect' });
    w.block(-16, 0, -4, 2.4, 0.9, 1.2, '#c8a860');
    w.block(-16, 0.9, -4, 2.2, 0.35, 1.0, '#e2b84a');
    ctx.add(new Phaseable('case-egypt', 'L4', V(-16, 0, -4), 2.8, 2.6, 1.6, 'case', g));
    ctx.add(new Pickup('costume-L4', 'L4', V(-16, 1.6, -4), 'costume', g, { costume: 'mummy' }));
    signs.add('PHARAOH\'S WARDROBE', -16, 2.9, -3.1, 2.0, 0, { bg: '#e2b84a', fg: '#2a2238', shape: 'banner' });
    ctx.add(new Postcard('pc-L4-dino', 'L4', V(-18.5, 0.7, 6.5), 'Big Bones', '"The T. rex is missing a toe. I checked. Twice. — Glim"', g));

    // ---- east wing: security room (front door = Otto's keys, back bars = ghost)
    wall(8, -4, 16, -4, 3.4);
    wall(8, 4, 16, 4, 3.4);
    wall(8, -4, 8, -1.2, 3.4);
    wall(8, 1.2, 8, 4, 3.4);
    wall(16, -4, 16, -1.3, 3.4);
    wall(16, 1.3, 16, 4, 3.4);
    w.block(12, 3.4, 0, 8.4, 0.2, 8.4, wallC);
    ctx.add(new Door('secdoor', 'L4', V(8, 0, 0), 2.4, 2.8, 'z', { type: 'host', hosts: ['nightguard'], verb: 'Unlock the security room', hint: 'SECURITY · the night watchman has the keys' }, 'slide', 'Security room', g));
    signs.add('SECURITY', 7.7, 3.0, 0, 1.6, -Math.PI / 2, { bg: '#2a2238', fg: '#ffe27a', shape: 'rect' });
    ctx.add(new Phaseable('bars-sec', 'L4', V(16, 0, 0), 0.3, 3.4, 2.6, 'bars', g));
    w.block(13.5, 0, -2.8, 3, 0.9, 1, '#5a5578');
    for (let i = 0; i < 3; i += 1) k.glow.box(12.4 + i * 1.1, 1.5, -3.4, 0.9, 0.7, 0.05, i === 1 ? '#e2473f' : '#9fd8ff');
    col.box(13.5, 0, -2.8, 3, 0.9, 1);
    ctx.add(new Lever('lever-lasers', 'L4', V(12, 0, 2.8), Math.PI, 'lasersOff', 'laser switch', g));
    signs.add('LASERS', 12, 2.3, 3.7, 1.2, Math.PI, { bg: '#e2473f', fg: '#fff', shape: 'rect' });

    // ---- lobby: gift shop, curator office (secret star behind a pickable lock)
    w.block(14, 0, -15, 5, 1.0, 1.0, '#7d5130');
    for (let i = 0; i < 5; i += 1) w.sphere(12.2 + i * 0.9, 1.25, -15, 0.25, ['#4a8fe0', '#e2a86a', '#ff8fc0', '#4fb06a', '#ffe27a'][i], 6, 5);
    col.box(14, 0, -15, 5, 1.0, 1.0);
    signs.add('GIFT SHOP', 14, 2.6, -14.4, 1.8, 0, { bg: '#ff8fc0', fg: '#fff', shape: 'banner' });
    ctx.add(new Postcard('pc-L4-gift', 'L4', V(17.5, 0.7, -20.5), 'Souvenir', '"Bought nothing. Licked a snow globe. — Glim"', g));
    wall(-8, -22, -8, -15, 3.4);
    wall(-20, -15, -15.1, -15, 3.4);
    wall(-12.9, -15, -8, -15, 3.4);
    w.block(-14, 3.4, -18.5, 12.4, 0.2, 7.4, wallC);
    ctx.add(new Door('curator', 'L4', V(-14, 0, -15), 2.2, 2.6, 'x', { type: 'pick', hint: 'CURATOR · locked tight. A professional could pick it' }, 'slide', 'Curator\'s office', g));
    signs.add('CURATOR', -14, 3.0, -14.7, 1.6, 0, { bg: '#3bb3a8', fg: '#fff', shape: 'rect' });
    w.block(-14, 0, -19.5, 3, 0.9, 1.2, '#7d5130');
    col.box(-14, 0, -19.5, 3, 0.9, 1.2);
    ctx.add(new Pickup('star-L4', 'L4', V(-14, 1.6, -19.5), 'star', g));
    // Lobby decor.
    for (const x of [-6, 6]) for (const z of [-18, -11]) props.pillar(x, z, 5, trim, 0.45);
    for (const [x, z, ry] of [[-4, -14, Math.PI / 2], [4, -14, -Math.PI / 2]]) props.bench(x, z, ry, '#5a3aa0');
    signs.add('FIZZWICK MUSEUM', 0, 4.2, -21.7, 4, 0, { bg: '#3bb3a8', fg: '#fff', border: '#f4f0e8', sub: 'Closed for the night' });

    // ---- NPCs
    const S = ctx.spawns;
    S.push({ id: 'otto', type: 'host', host: 'nightguard', area: 'L4', x: 12, z: -6, yaw: 0, mode: 'wander', radius: 2.5, personality: 'sleepy' });
    S.push({ id: 'mopewell', type: 'host', host: 'ghost', area: 'L4', x: -12, z: -2, yaw: 0, mode: 'wander', radius: 3, personality: 'sleepy' });
    S.push({ id: 'slink', type: 'host', host: 'thief', area: 'L4', x: 16, z: -19, yaw: Math.PI, mode: 'idle', personality: 'nervous' });
    S.push({
      id: 'waldo',
      type: 'named',
      named: 'waldo',
      area: 'L4',
      x: -6,
      z: -12,
      yaw: Math.PI / 2,
      mode: 'patrol',
      path: [[-7, -12], [7, -12], [7, -5], [12, -5], [7, -5], [7, -12]],
      personality: 'guard',
      guard: { blocker: [0, 0, 0, 0], weak: [], strict: true, info: 'Guard Waldo patrols the lobby. Stay out of his flashlight!' },
    });
    for (const [x, y, z] of [[0, 0.8, -18], [-10, 0.8, -12], [10, 0.8, -10], [-6, 0.8, -4], [-17, 0.8, 5], [17, 0.8, 0], [12, 0.8, 1], [0, 0.8, 0], [0, 0.8, 10], [-6, 0.8, 18], [6, 0.8, 18], [18, 0.8, 20]]) ctx.bit(x, y, z);
  },
  steps: [
    {
      text: 'Shut down the laser grid',
      done: (g) => g.flag('lasersOff'),
      target: { obj: 'lever-lasers' },
      hosts: ['nightguard', 'ghost'],
      hints: [
        'The laser switch is in the security room in the staff wing (east). Avoid Guard Waldo\'s patrol!',
        'Night Watchman Otto has the security keys. Lady Mopewell, the ghost in the west wing, could slip through the bars at the back of the room.',
        'Possess Otto and press F at the security door, or possess the ghost, press F to phase and float through the back bars. Then pull the lever (E).',
      ],
    },
    {
      text: 'Take the "meteorite" in the Space Hall',
      done: (g) => g.flag('part'),
      target: { obj: 'part' },
      hints: ['The lasers are off: the corridor north is open.', 'Walk up the red carpet to the Space Hall.', 'The part floats over the central pedestal.'],
    },
  ],
  checkpoints: [
    { step: 0, pos: [0, -19.5, 0] },
    { step: 1, pos: [0, -6, 0] },
  ],
  solutions: [
    { id: 'keys', name: 'Keeper of the Keys', flag: 'sol:keys', teaser: 'Someone sleepy carries every key in the building...' },
    { id: 'ghost', name: 'Through the Bars', flag: 'sol:ghost', teaser: 'Walls mean nothing to some residents...' },
  ],
  secretHint: 'The curator keeps something shiny in a locked office off the lobby. A professional could get in.',
  rules(g) {
    if (g.flag('lasersOff') && !g.flag('sol:keys') && !g.flag('sol:ghost')) g.setFlag(g.hostKind === 'ghost' ? 'sol:ghost' : 'sol:keys');
  },
  onFlag(g, name) {
    if (name === 'lasersOff') g.hud.toast('The laser grid powers down.', 'mint', 2.5);
  },
  tips: [
    {
      id: 'stealth',
      when: (g) => g.controlled === g.glim && g.levelT > 2,
      done: (_g, t) => t > 9,
      text: () => 'Guards who spot Glim raise the alarm and send you back to the last checkpoint. <b>Sneak behind Waldo</b>, or hide inside a host!',
    },
  ],
};
