import * as THREE from 'three';
import type { LevelDef } from './types';
import { MOODS, V, checker, grass, inRect, tileNoise, water } from './common';
import { Breakable, Crate, Door, Plate, Postcard, Saucer, Vent } from '../gameplay/Objects';
import { Pickup } from '../gameplay/Objects2';
import { IS_MOBILE } from '../core/Renderer';

/**
 * Level 1 — Puffington Station. Tutorial: possess, lift, hop out, sneak.
 * Route A: possess Ugo the ticket inspector from behind and open the turnstiles.
 * Route B: Glim squeezes through the ticket-booth vent and opens the staff door from inside.
 * Secret: get Gertie off the newsstand (Officer Pina), stack a crate, climb to the roof.
 */
const brick = '#d8775a';
const trim = '#fbf0dc';

export const L01: LevelDef = {
  id: 'L1',
  num: 1,
  name: 'Crash Landing',
  tagline: 'Puffington Station',
  story: 'Glim\'s saucer crashed into the station and a part bounced out onto the street. Get past the ticket barrier!',
  color: '#e2473f',
  map: [18, 74],
  music: 'station',
  amb: 'station',
  mood: { ...MOODS.morning },
  bounds: [-24, 24, 12, 62],
  spawn: [-6, 50, Math.PI],
  hosts: ['strongman', 'inspector', 'police'],
  showcase: { pos: [10, 9, 40], look: [-4, 1.5, 50] },
  ground: (x, z) => {
    const chk = checker(x, z);
    if (inRect(x, z, -24, 24, 31, 64)) {
      if (z > 56.5) return (Math.floor(x / 2) & 1) ? '#6a5a4a' : '#5a4a3c';
      if (z > 55.6) return '#ffe27a';
      if (z > 46) return chk ? '#c9c2d8' : '#bab2cc';
      return chk ? '#f2e6d0' : '#e5d5ba';
    }
    // Station forecourt: warm paving with a road beyond.
    if (inRect(x, z, -24, 24, 14, 31)) {
      if (z < 17) return tileNoise(x, z) > 0.5 ? '#4a4760' : '#55526c';
      const r = Math.hypot(x, z - 22);
      if (r < 5) return Math.floor(r) % 2 ? '#f0e2c6' : '#e2cfaa';
      return chk ? '#d8c8a8' : '#cdbb98';
    }
    if (z < 14 && z > 8) return (Math.floor(x / 2) & 1) && Math.abs(z - 11) < 0.4 ? '#ffe27a' : '#4a4760';
    return grass(x, z);
  },
  build(ctx) {
    const { k, props, col, signs, g } = ctx;
    const w = k.world;

    // ---- outer walls (gap in the south wall: turnstiles at x=0, staff door at x=-12 inside the booth)
    props.wall(-24, 31, -13, 31, 5, brick, 0.6, trim);
    props.wall(-11, 31, -3.7, 31, 5, brick, 0.6, trim);
    w.block(-12, 2.4, 31, 2, 2.6, 0.6, brick);
    col.box(-12, 2.4, 31, 2, 2.6, 0.6, 'none', true);
    props.wall(3.7, 31, 24, 31, 5, brick, 0.6, trim);
    props.wall(-24, 31, -24, 62, 5, brick, 0.6, trim);
    props.wall(24, 31, 24, 49, 5, brick, 0.6, trim);
    props.wall(24, 53, 24, 62, 5, brick, 0.6, trim);
    props.fence(-24, 62, 24, 62, '#2a2238', 1.4);
    for (let x = -20; x <= 20; x += 8) {
      k.metal.cyl(x, 0, 55.6, 0.12, 0.14, 6.2, '#2d3a6b', 8);
      col.box(x, 0, 55.6, 0.35, 6.2, 0.35);
      k.metal.add(new THREE.BoxGeometry(0.2, 0.2, 8), '#2d3a6b', { x, y: 6.3, z: 52 });
    }
    k.metal.add(new THREE.BoxGeometry(46, 0.15, 0.2), '#2d3a6b', { x: 0, y: 6.3, z: 48 });
    k.metal.add(new THREE.BoxGeometry(46, 0.15, 0.2), '#2d3a6b', { x: 0, y: 6.3, z: 56 });
    // Station facade seen from the street.
    w.block(0, 5, 30.7, 48, 1.6, 0.8, trim);
    w.block(0, 6.6, 30.7, 14, 2.2, 0.8, brick);
    signs.add('PUFFINGTON STATION', 0, 7.2, 30.25, 6.4, Math.PI, { bg: '#e2473f', fg: '#ffffff', border: '#ffe27a', sub: 'Est. 1888' });

    // ---- turnstiles: only Ugo opens them
    ctx.add(new Door('turnstile', 'L1', V(0, 0, 31), 7.4, 2.6, 'x', { type: 'host', hosts: ['inspector'], verb: 'Open the turnstiles', hint: 'locked · only the ticket inspector opens them' }, 'turnstile', 'Turnstiles', g));
    signs.add('TICKETS PLEASE', 0, 4.2, 31.35, 3.4, 0, { bg: '#2d3a6b', fg: '#ffffff', border: '#ffe27a', sub: 'Inspector on duty' });

    // ---- platform / concourse divider with the exit gap (blocked by the trunk)
    props.wall(-24, 46, -1.05, 46, 2.2, '#c9c2d8', 0.5, trim);
    props.wall(1.05, 46, 24, 46, 2.2, '#c9c2d8', 0.5, trim);
    signs.add('EXIT → CONCOURSE', 0, 2.75, 46.3, 2.4, 0, { bg: '#4fb06a', fg: '#ffffff', shape: 'banner' });
    signs.add('PLATFORM 1', -12, 1.6, 46.28, 2.0, 0, { bg: '#2d3a6b', fg: '#ffffff' });
    signs.add('MIND THE GAP', 12, 1.6, 46.28, 2.0, 0, { bg: '#ffe27a', fg: '#2a2238' });
    signs.add('VISIT THE CIRCUS!', 7, 1.4, 45.72, 1.6, Math.PI, { bg: '#f39a3d', fg: '#ffffff', shape: 'poster', sub: 'Human cannonball nightly' });
    signs.add('LOST: ONE SAUCER', -6, 1.4, 45.72, 1.6, Math.PI, { bg: '#fbf7ee', fg: '#2a2238', shape: 'poster', sub: 'If found, do not touch' });
    g.noDropZones.push([-1.6, 1.6, 44.6, 47.4]);
    ctx.add(new Crate('trunk', 'L1', V(0, 0, 46), { w: 2.1, h: 1.9, d: 1.0, color: '#7d4fc9', kind: 'trunk', name: 'steamer trunk' }, g));

    // ---- tracks + parked train
    for (let x = -24; x < 24; x += 1.2) w.block(x, 0, 58.8, 0.5, 0.08, 3.4, '#7d5130');
    w.block(0, 0.08, 57.8, 48, 0.1, 0.15, '#a8acb8');
    w.block(0, 0.08, 59.8, 48, 0.1, 0.15, '#a8acb8');
    const carColors = ['#e2473f', '#ffe27a', '#4a8fe0'];
    for (let i = 0; i < 3; i += 1) {
      const cx = -16 + i * 12.2;
      w.block(cx, 0.5, 58.8, 11.6, 3.6, 3.4, carColors[i]);
      w.block(cx, 4.1, 58.8, 11.8, 0.4, 3.0, '#fbf7ee');
      w.block(cx, 0.3, 58.8, 11, 0.3, 3.2, '#2a2238');
      for (let j = 0; j < 4; j += 1) k.glow.box(cx - 4 + j * 2.7, 2.7, 57.08, 1.6, 1.1, 0.04, '#ffe7a8');
      for (const wx of [-4, -2.6, 2.6, 4]) w.cyl(cx + wx, 0.1, 57.05, 0.45, 0.45, 0.25, '#2a2238', 10, { rx: Math.PI / 2, y: 0.5 });
      col.box(cx, 0, 58.8, 11.6, 4.6, 3.4, 'none', true);
    }
    signs.add('FIZZWICK EXPRESS', -16, 3.4, 57.08, 4, Math.PI, { bg: '#fbf7ee', fg: '#e2473f' });
    w.block(21, 0, 58.8, 1.2, 1.2, 3.4, '#e2473f');
    col.box(21, 0, 58.8, 1.6, 1.4, 3.6);

    // ---- crash site: the battered saucer, scorch trail, debris
    const sx = -12;
    const sz = 51.5;
    ctx.add(new Saucer(V(sx, 0, sz), g));
    for (let i = 0; i < 7; i += 1) {
      const t = i / 6;
      w.add(new THREE.CircleGeometry(0.9 + t * 1.1, 7), '#4a3a4a', { x: -22 + t * 8, y: 0.025 + i * 0.001, z: 54.5 - t * 3, rx: -Math.PI / 2 });
    }
    for (const [x, z, s] of [[-19, 53.5, 0.35], [-16.5, 52, 0.25], [-8, 49, 0.3], [-9, 54, 0.2]]) {
      w.add(new THREE.TetrahedronGeometry(s, 0), '#8a8fa8', { x, y: s * 0.6, z, rx: x, ry: z });
    }
    signs.add('DO NOT TOUCH (pending investigation)', -12, 0.75, 54.6, 2.2, 0, { bg: '#ffe27a', fg: '#2a2238', shape: 'rect' });

    // ---- baggage corner
    const cases = ['#e2473f', '#4a8fe0', '#ffe27a', '#4fb06a', '#ff8fc0', '#7d4fc9'];
    let ci = 0;
    for (const [x, z] of [[15, 54], [17, 54], [19, 54], [15.6, 52.6], [19.4, 52.4]]) {
      for (let s = 0; s < 2; s += 1) props.suitcase(x, s * 0.55, z, cases[ci++ % cases.length], ci * 0.3);
      col.box(x, 0, z, 1.0, 1.1, 0.8);
    }
    ctx.add(new Crate('crate-a', 'L1', V(9, 0, 52), { w: 1.1, h: 1.1, d: 1.1, color: '#c8955a', kind: 'crate', name: 'heavy crate' }, g));
    signs.add('BAGGAGE', 17, 2.2, 55.4, 1.8, Math.PI, { bg: '#2d3a6b', fg: '#ffe27a' });
    w.block(17, 0, 55.6, 2, 2.6, 0.1, '#2d3a6b');
    // Postcard 1: on top of the stacked suitcases (jump from the low stack).
    ctx.add(new Postcard('pc-L1-cases', 'L1', V(17, 1.65, 54), 'Platform Views', '"Arrived with a bump. Everyone here carries way too much luggage. — Glim"', g));

    // ---- secret closet behind the cracked wall (Brick smashes it)
    ctx.add(new Breakable('crack-station', 'L1', V(24, 0, 51), 4, 5, 'z', g));
    props.wall(24, 48.6, 28.5, 48.6, 4, brick, 0.5);
    props.wall(28.5, 48.6, 28.5, 53.4, 4, brick, 0.5);
    props.wall(24, 53.4, 28.5, 53.4, 4, brick, 0.5);
    w.block(26.3, 0, 51, 4, 0.02, 4.4, '#8a6a4a');
    props.crateDecor(27.6, 49.5, 0.8);
    ctx.add(new Postcard('pc-L1-wall', 'L1', V(26.2, 1.0, 51), 'The Strongest Wall', '"Dear Mum, a porter punched through a wall today to find me. Fizzwick is lovely. — Glim"', g));
    ctx.bit(26, 0.8, 49.8);
    ctx.bit(26, 0.8, 52.2);

    // ---- ticket booth: hollow room, vent on the east side, staff door to the street on the south
    props.wall(-15, 31.3, -15, 35.5, 3.2, '#e2473f', 0.4, trim);
    props.wall(-15, 35.5, -9, 35.5, 3.2, '#e2473f', 0.4, trim);
    props.wall(-9, 31.3, -9, 32.8, 3.2, '#e2473f', 0.4, trim);
    props.wall(-9, 33.9, -9, 35.5, 3.2, '#e2473f', 0.4, trim);
    w.block(-9, 0.75, 33.35, 0.4, 2.45, 1.1, '#e2473f');
    col.box(-9, 0.75, 33.35, 0.4, 2.45, 1.1, 'none');
    ctx.add(new Vent('vent-booth', 'L1', V(-9, 0, 33.35), 'z', g));
    w.block(-12, 3.2, 33.4, 6.4, 0.25, 4.6, '#fbf0dc');
    col.box(-12, 3.2, 33.4, 6.4, 0.25, 4.6);
    k.glow.box(-12, 1.9, 35.72, 3, 1, 0.04, '#bfe8ff');
    w.block(-12, 1.15, 35.85, 3.4, 0.12, 0.4, '#fbf0dc');
    signs.add('TICKETS', -12, 2.75, 35.73, 2.0, 0, { bg: '#ffe27a', fg: '#e2473f', border: '#e2473f' });
    signs.add('STAFF ONLY', -12, 2.2, 30.62, 1.4, Math.PI, { bg: '#2a2238', fg: '#ffe27a', shape: 'rect' });
    ctx.add(new Door('staffdoor', 'L1', V(-12, 0, 31), 2, 2.4, 'x', { type: 'flag', test: () => false, hint: 'staff only · it opens from inside the booth' }, 'slide', 'Staff door', g, [-12, 33]));
    ctx.add(new Postcard('pc-L1-booth', 'L1', V(-13.6, 0.7, 34.6), 'Lucky Ticket', '"Found a ticket to everywhere under the counter. One-way, of course. — Glim"', g));
    w.block(-13.5, 0, 34.6, 1.8, 0.4, 0.7, '#7d5130');

    // ---- newsstand with the secret star on the roof (Gertie guards it)
    const ns = { x: 13, z: 37.5 };
    w.block(ns.x, 0, ns.z, 4.4, 2.5, 3, '#4fb06a');
    w.block(ns.x, 2.5, ns.z, 4.8, 0.15, 3.4, '#fbf7ee');
    for (let i = 0; i < 6; i += 1) {
      const mx = ns.x - 1.8 + i * 0.72;
      w.block(mx, 0.6, ns.z + 1.52, 0.55, 0.75, 0.06, cases[i]);
      w.block(mx, 1.45, ns.z + 1.52, 0.55, 0.65, 0.06, cases[(i + 3) % 6]);
    }
    col.box(ns.x, 0, ns.z, 4.4, 2.5, 3, 'none', true);
    signs.add('SAUCER SIGHTED?!', ns.x, 2.95, ns.z + 1.72, 3.2, 0, { bg: '#fbf7ee', fg: '#e2473f', shape: 'rect', sub: 'Gazette Extra — Read All About It' });
    ctx.add(new Pickup('star-L1', 'L1', V(ns.x, 3.3, ns.z), 'star', g));
    const stepPad = ctx.add(new Plate('plate-step', 'L1', V(ns.x, 0, 39.75), 1.6, 1.3, 'stepPlaced', g));
    stepPad.snap = [ns.x, 39.58];

    // ---- costume box: in the lost & found cage, Ugo's key opens it
    w.block(20.5, 0, 42.6, 3, 0.8, 0.2, '#7d5130');
    props.fence(19, 41.2, 22, 41.2, '#8a8fa8', 2.2);
    props.fence(22, 41.2, 22, 44.6, '#8a8fa8', 2.2);
    props.fence(19, 44.6, 22, 44.6, '#8a8fa8', 2.2);
    col.box(20.5, 0, 41.2, 3, 2.2, 0.3);
    col.box(22, 0, 42.9, 0.3, 2.2, 3.4);
    col.box(20.5, 0, 44.6, 3, 2.2, 0.3);
    ctx.add(new Door('lostfound', 'L1', V(19, 0, 42.9), 3.2, 2.2, 'z', { type: 'host', hosts: ['inspector'], verb: 'Unlock the Lost & Found', hint: 'locked · the ticket inspector has the key' }, 'gate', 'Lost & Found cage', g));
    signs.add('LOST & FOUND', 20.5, 2.6, 41.05, 1.6, Math.PI, { bg: '#fbf7ee', fg: '#2a2238', shape: 'poster' });
    ctx.add(new Pickup('costume-L1', 'L1', V(20.8, 0.8, 43.4), 'costume', g, { costume: 'conductor' }));
    props.suitcase(21.3, 0, 42.3, '#ff8fc0', 0.4);

    // ---- concourse dressing
    k.metal.cyl(0, 3.4, 31.35, 0.9, 0.9, 0.2, '#2d3a6b', 18, { rx: Math.PI / 2, y: 0 });
    k.glow.cyl(0, 3.4, 31.48, 0.78, 0.78, 0.02, '#fbf7ee', 18, { rx: Math.PI / 2, y: 0 });
    w.block(-2, 3.4, 45.6, 6, 1.3, 0.3, '#2a2238');
    col.addStatic({ minX: -5, maxX: 1, minY: 3.4, maxY: 4.7, minZ: 45.4, maxZ: 45.8, enabled: true, pass: 'none', camera: true });
    signs.add('MALL 3:15  ·  CIRCUS 3:40', -2, 4.2, 45.43, 5.4, Math.PI, { bg: '#1a1426', fg: '#ffe27a', shape: 'rect' });
    signs.add('ALL TRAINS DELAYED: SAUCER', -2, 3.6, 45.43, 5.4, Math.PI, { bg: '#1a1426', fg: '#ff7b6b', shape: 'rect' });
    for (const [x, z, ry] of [[-5, 41, 0], [6, 33.2, 0], [-19, 38, Math.PI / 2], [19, 34, -Math.PI / 2]]) props.bench(x, z, ry);
    for (const x of [-20, 20]) for (const z of [36, 42]) props.pillar(x, z, 5, '#fbf0dc', 0.4);
    props.planter(-22.5, 32.5);
    props.planter(22.5, 32.5);
    props.bin(-3, 44.5, '#e2473f');
    props.bin(8, 32, '#e2473f');
    w.block(-21.6, 0, 45, 1.2, 2.2, 0.8, '#4a8fe0');
    k.glow.box(-21.6, 1.4, 44.58, 0.9, 1.0, 0.04, '#bfe8ff');
    col.box(-21.6, 0, 45, 1.2, 2.2, 0.8);

    // ---- the street outside: forecourt, fountain, taxi, bus stop
    w.cyl(0, 0, 22, 3.0, 3.2, 0.6, '#d9cdb8', 16);
    w.cyl(0, 0.6, 22, 3.1, 3.1, 0.12, '#f4e6c8', 16);
    w.cyl(0, 0, 22, 0.45, 0.6, 1.1, '#d9cdb8', 10);
    w.cyl(0, 1.0, 22, 1.1, 0.6, 0.32, '#f4e6c8', 12);
    water(ctx, new THREE.CylinderGeometry(2.9, 2.9, 0.08, 22), 0, 0.52, 22);
    col.box(0, 0, 22, 6, 0.7, 6);
    col.box(0, 0, 22, 2.0, 1.32, 2.0);
    // The saucer part, resting on the fountain spout (jump up to grab it).
    ctx.add(new Pickup('part', 'L1', V(0, 2.1, 22), 'part', g));
    for (const [x, z] of [[-14, 20], [14, 20], [-14, 27], [14, 27]]) props.tree(x, z, 1.1, Math.abs(x + z) % 3);
    for (const x of [-8, 8]) {
      props.lamp(x, 18.5);
      props.bench(x, 24.5, Math.PI);
    }
    props.flowers(-6, 28.6, 4, 1.2, 3);
    props.flowers(6, 28.6, 4, 1.2, 7);
    // Taxi.
    w.block(-15, 0.3, 14.6, 4.2, 1.1, 1.9, '#ffe27a');
    w.block(-15.2, 1.4, 14.6, 2.4, 0.8, 1.7, '#ffe27a');
    k.glow.box(-15.2, 1.55, 15.47, 2.2, 0.5, 0.04, '#bfe8ff');
    for (const [wx, wz] of [[-16.4, 13.7], [-13.6, 13.7], [-16.4, 15.5], [-13.6, 15.5]]) w.cyl(wx, 0, wz, 0.38, 0.38, 0.3, '#2a2238', 10, { rx: Math.PI / 2, y: 0.38 });
    col.box(-15, 0, 14.6, 4.2, 2.2, 1.9);
    signs.add('TAXI', -15.2, 2.35, 14.6, 0.9, 0, { bg: '#2a2238', fg: '#ffe27a' });
    // Bus stop.
    w.block(16, 0, 15.6, 4, 0.1, 1.4, '#8a8fa8');
    for (const x of [14.2, 17.8]) k.metal.cyl(x, 0, 15.2, 0.06, 0.06, 2.6, '#2d3a6b', 6);
    w.block(16, 2.6, 15.4, 4.2, 0.12, 1.8, '#4a8fe0');
    k.glow.box(16, 1.3, 14.92, 3.4, 1.7, 0.05, '#cfe8ff');
    signs.add('BUS 7 · CITY CENTRE', 16, 1.5, 14.86, 3, Math.PI, { bg: '#fbf7ee', fg: '#2d3a6b', shape: 'poster', sub: 'Every 15 minutes (roughly)' });
    col.box(16, 0, 15.6, 4, 2.6, 1.4);
    // Low kerb fence at the road.
    props.fence(-24, 13.5, -18, 13.5, '#fbf7ee', 0.8);
    props.fence(-12, 13.5, 12, 13.5, '#fbf7ee', 0.8);
    props.fence(19, 13.5, 24, 13.5, '#fbf7ee', 0.8);
    // Street-side buildings left and right.
    props.building(-30, 22, 10, 18, 9, '#f3dce8', { face: 'e', awning: '#ff8fc0', windows: true });
    props.building(30, 22, 10, 18, 11, '#d0e8f0', { face: 'w', awning: '#4a8fe0', windows: true });

    // ---- NPCs
    const S = ctx.spawns;
    S.push({ id: 'brick', type: 'host', host: 'strongman', area: 'L1', x: 3, z: 49, yaw: -Math.PI / 2, mode: 'idle', personality: 'cheerful' });
    S.push({ id: 'ugo', type: 'host', host: 'inspector', area: 'L1', x: 0, z: 35, yaw: 0, mode: 'wander', radius: 3.2, personality: 'guard', wary: true });
    S.push({ id: 'pina', type: 'host', host: 'police', area: 'L1', x: -5, z: 39, yaw: 0, mode: 'wander', radius: 4, personality: 'guard' });
    S.push({
      id: 'gertie',
      type: 'named',
      named: 'gertie',
      area: 'L1',
      x: 13,
      z: 41.4,
      yaw: 0,
      mode: 'post',
      personality: 'guard',
      talk: 'gertie',
      guard: {
        blocker: [13, 39.75, 2.0, 1.6],
        weak: ['intimidate'],
        info: 'Gertie guards her newsstand. Only a police officer could send her on a break',
        movedFlag: 'gertieBreak',
        moveTo: [-19, 38],
        afterMoveMode: 'sit',
        refuse: { block: 'No climbing on the newsstand. Station rules.', distract: 'I\'ve seen funnier timetables.' },
      },
    });
    S.push({ id: 'c1', type: 'civilian', civ: 'commuter', area: 'L1', x: 5, z: 38, mode: 'wander', radius: 5, personality: 'nervous' });
    S.push({ id: 'c2', type: 'civilian', civ: 'commuter', area: 'L1', x: -7, z: 43, mode: 'wander', radius: 4, personality: 'grumpy' });
    S.push({ id: 'c3', type: 'civilian', civ: 'tourist', area: 'L1', x: 18, z: 50.5, yaw: Math.PI, mode: 'idle', personality: 'cheerful' });
    S.push({ id: 'c4', type: 'civilian', civ: 'elder', area: 'L1', x: 6, z: 33.2, yaw: 0, mode: 'sleep', personality: 'sleepy' });
    S.push({ id: 'c5', type: 'civilian', civ: 'kid', area: 'L1', x: -2, z: 37, mode: 'wander', radius: 4, personality: 'kid' });
    S.push({ id: 'c6', type: 'civilian', civ: 'shopper', area: 'L1', x: 8, z: 24, mode: 'wander', radius: 6, personality: 'cheerful' });
    S.push({ id: 'c7', type: 'civilian', civ: 'tourist', area: 'L1', x: -8, z: 20, mode: 'wander', radius: 5, personality: 'nervous' });

    for (const [x, y, z] of [[-6, 0.8, 48], [-2, 0.8, 51.5], [3, 0.8, 47.4], [-8, 0.8, 38], [0, 0.8, 38.5], [8, 0.8, 43], [20, 0.8, 33], [15, 1.9, 54], [-12, 0.8, 33.6], [0, 0.8, 27], [-6, 0.8, 19], [6, 0.8, 19]]) ctx.bit(x, y, z);
  },
  steps: [
    {
      text: 'Possess Brick the porter',
      done: (g) => g.flag('rodeBrick'),
      target: { npc: 'brick' },
      hosts: ['alien'],
      hints: ['Walk up to the big porter in the striped shirt and press E.', 'Possession works on anyone with a name card. Brick is just south of the saucer.', 'Stand right next to Brick and press E (or tap E on mobile).'],
    },
    {
      text: 'Lift the trunk out of the exit',
      done: (g) => g.flag('trunkMoved'),
      target: { obj: 'trunk' },
      hosts: ['strongman'],
      hints: ['Brick can lift heavy things: press F next to the purple trunk.', 'Carry it anywhere out of the gap and press F again to put it down.', 'Running + F throws it. Any spot away from the doorway works.'],
    },
    {
      text: 'Get past the ticket barrier',
      done: (g) => g.flag('outside'),
      target: { pos: [0, 2.6, 31] },
      hints: [
        'Two ways out: the ticket inspector can open the turnstiles... or something very small could squeeze through the ticket booth.',
        'Ugo the inspector is wary: he bounces Glim off if he sees you coming. Sneak up on him from BEHIND. Or hop out (Q) and find the vent on the booth.',
        'As Ugo, press F at the turnstiles. As Glim, crawl through the booth vent and press E on the staff door from inside.',
      ],
    },
    {
      text: 'Grab the saucer part on the fountain',
      done: (g) => g.flag('part'),
      target: { obj: 'part' },
      hints: ['It\'s sparkling on top of the fountain outside.', 'Jump onto the fountain rim, then jump again to reach the spout.', 'Glim and Brick can both reach it with a running jump.'],
    },
  ],
  checkpoints: [
    { step: 0, pos: [-6, 50, Math.PI] },
    { step: 2, pos: [0, 41, Math.PI] },
    { step: 3, pos: [0, 28.5, Math.PI] },
  ],
  solutions: [
    { id: 'ugo', name: 'Tickets, Please', flag: 'door:turnstile', teaser: 'Someone here holds the key to every gate…' },
    { id: 'vent', name: 'Small Enough', flag: 'door:staffdoor', teaser: 'Some routes are only for the very small…' },
  ],
  secretHint: 'Something shiny sits on the newsstand roof. Gertie won\'t let anyone near... unless the law says so.',
  rules(g) {
    if (g.hostKind === 'strongman' && !g.flag('rodeBrick')) g.setFlag('rodeBrick');
    const trunk = g.objById.get('trunk') as Crate | undefined;
    if (trunk && !g.flag('trunkMoved') && trunk.state === 'rest' && !trunk.isInside(-1.4, 1.4, 45, 47)) g.setFlag('trunkMoved');
    if (!g.flag('outside') && g.controlled.pos.z < 30.2) g.setFlag('outside');
  },
  onFlag(g, name) {
    if (name === 'door:turnstile') g.hud.toast('The turnstiles swing open!', 'mint', 2.5);
    if (name === 'door:staffdoor') g.hud.toast('Staff door open. Nobody saw a thing.', 'mint', 2.5);
    if (name === 'gertieBreak') g.hud.toast('Gertie leaves for her first break since 1997.', 'mint', 3);
  },
  talk: {
    gertie: (g, n) => g.say(n.ch, g.flag('gertieBreak') ? 'My first break since 1997. Bliss.' : 'No climbing on the newsstand. Station rules. Only an officer could give me the afternoon off.'),
  },
  tips: [
    {
      id: 'move',
      when: (g) => g.controlled === g.glim && !g.flag('rodeBrick'),
      done: (g, t) => t > 3 && g.glim.pos.distanceTo(g.tipStart) > 4,
      text: () =>
        IS_MOBILE
          ? 'Drag the <b>left side</b> to walk, drag the <b>right side</b> to look. Tap <b>Jump</b> to hop.'
          : 'Move with <b>WASD</b>. Click the game and move the mouse to look. <b>Shift</b> runs, <b>Space</b> jumps.',
    },
    {
      id: 'possess',
      when: (g) => g.controlled === g.glim && !!g.currentPrompts.e && /Possess/.test(g.currentPrompts.e.label),
      done: (g) => g.controlled !== g.glim,
      text: () => (IS_MOBILE ? 'Tap <b>E</b> to jump inside this person!' : 'Press <b>E</b> to jump inside this person!'),
    },
    {
      id: 'carry',
      when: (g) => !!g.carrying,
      done: (g) => !g.carrying,
      text: () => `Heavy lifting! Walk somewhere and press <b>F</b> again to put it down.${IS_MOBILE ? '' : ' Running + F throws it.'}`,
    },
    {
      id: 'exit',
      when: (g) => g.flag('trunkMoved') && g.controlled !== g.glim,
      done: (g, t) => g.controlled === g.glim || t > 10,
      text: () => `Press <b>${IS_MOBILE ? 'the Q button' : 'Q'}</b> to hop out. Hosts stay where you leave them.`,
    },
    {
      id: 'wary',
      when: (g) => g.controlled === g.glim && g.progress.stat('bounced') > 0,
      done: (_g, t) => t > 8,
      text: () => 'Key characters like <b>Ugo</b> notice Glim coming from the front. Approach from <b>behind</b>, or distract them first.',
    },
  ],
};

void tileNoise;
