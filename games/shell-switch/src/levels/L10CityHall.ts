import * as THREE from 'three';
import type { LevelDef } from './types';
import { MOODS, V, checker, water } from './common';
import { Door, Postcard, Saucer } from '../gameplay/Objects';
import { Pickup, Spot } from '../gameplay/Objects2';

/**
 * Level 10 — Fizzwick Day (finale). Mayor Bumbleton put the last part in the
 * City Treasury as "the Fizzwick Meteor". Glim's saucer waits in the plaza.
 * Route A: get past Guard Gertie at the festival stage (Velvet's song or
 *          Mopewell's BOO), possess the Mayor and DECREE the front doors open.
 * Route B: Slink sneaks past Guard Waldo's patrol and picks the back door.
 * Then: grab the part and launch the saucer.
 * Secret: the Mayor signs "Glim Appreciation Day" into law at his desk.
 */
const HALL = { x0: -12, x1: 12, z0: 9, z1: 22 };
const STAGE = { x: -15, z: 0 };
const SAUCER: { obj: Saucer | null } = { obj: null };

export const L10: LevelDef = {
  id: 'L10',
  num: 10,
  name: 'Fizzwick Day',
  tagline: 'City Hall · the big festival',
  story: 'The last part is in the City Treasury, labelled "The Fizzwick Meteor". The whole town is at the festival, Glim\'s saucer is parked in the plaza, and it is time to go home.',
  color: '#e2473f',
  map: [80, 20],
  music: 'cityhall',
  amb: 'cityhall',
  mood: MOODS.golden,
  finale: true,
  bounds: [-26, 26, -24, 24],
  spawn: [0, -21, 0],
  hosts: ['mayor', 'thief', 'singer', 'ghost'],
  showcase: { pos: [20, 14, -20], look: [0, 3, 6] },
  ground: (x, z) => {
    if (x > HALL.x0 && x < HALL.x1 && z > HALL.z0 && z < HALL.z1) return checker(x, z) ? '#e8dcc8' : '#d8ccb8';
    if (Math.hypot(x, z + 2) < 5) return (Math.floor(Math.atan2(z + 2, x) * 4) & 1) ? '#c8c0b8' : '#bdb5ad';
    if (x > 13) return checker(x, z) ? '#a8a49c' : '#9c988f';
    return checker(x, z) ? '#e8d4a8' : '#dcc89c';
  },
  build(ctx) {
    const { k, props, col, signs, g } = ctx;
    const w = k.world;
    const stone = '#f4e6c8';
    const hw = (x0: number, z0: number, x1: number, z1: number, h = 6) => props.wall(x0, z0, x1, z1, h, stone, 0.6, '#c8a070');

    // ---- City Hall: front (decree) + back (pick) doors
    hw(HALL.x0, HALL.z0, -1.3, HALL.z0);
    hw(1.3, HALL.z0, HALL.x1, HALL.z0);
    hw(HALL.x0, HALL.z1, HALL.x1, HALL.z1);
    hw(HALL.x0, HALL.z0, HALL.x0, HALL.z1);
    hw(HALL.x1, HALL.z0, HALL.x1, 15.8);
    hw(HALL.x1, 18.2, HALL.x1, HALL.z1);
    w.block(0, 3.2, HALL.z0, 2.6, 2.8, 0.6, stone);
    w.block(HALL.x1, 3.2, 17, 0.6, 2.8, 2.4, stone);
    for (let i = 0; i < 6; i += 1) {
      const x = -10 + i * 4;
      if (Math.abs(x) < 2) continue;
      w.cyl(x, 0, HALL.z0 - 1.2, 0.45, 0.5, 6, '#fbf7ee', 10);
      col.box(x, 0, HALL.z0 - 1.2, 0.9, 6, 0.9);
    }
    w.cyl(-2, 0, HALL.z0 - 1.2, 0.45, 0.5, 6, '#fbf7ee', 10);
    w.cyl(2, 0, HALL.z0 - 1.2, 0.45, 0.5, 6, '#fbf7ee', 10);
    col.box(-2, 0, HALL.z0 - 1.2, 0.9, 6, 0.9);
    col.box(2, 0, HALL.z0 - 1.2, 0.9, 6, 0.9);
    w.block(0, 6, HALL.z0 - 1.2, 25, 0.6, 2.4, stone);
    w.add(new THREE.CylinderGeometry(0, 13, 2.4, 3, 1), stone, { x: 0, y: 7.8, z: HALL.z0 - 0.6, rz: 0, ry: Math.PI / 2, sz: 0.12, sx: 1 });
    // Clock tower.
    w.block(0, 6, 15, 4.4, 6, 4.4, stone);
    w.cone(0, 12, 15, 3.4, 3, '#2d3a6b', 4, { ry: Math.PI / 4 });
    w.cyl(0, 9.4, 12.75, 1.2, 1.2, 0.15, '#fbf7ee', 16, { rx: Math.PI / 2, y: 9.4 });
    w.block(0, 9.3, 12.6, 0.08, 0.9, 0.05, '#2a2238');
    w.block(0.3, 9.35, 12.6, 0.6, 0.08, 0.05, '#2a2238');
    signs.add('CITY HALL', 0, 5.2, HALL.z0 - 2.5, 3.6, Math.PI, { bg: '#2d3a6b', fg: '#ffe27a', border: '#ffe27a', sub: 'Est. whenever' });
    for (let i = 0; i < 3; i += 1) w.block(0, 0, HALL.z0 - 2.6 - i * 0.5, 7 - i, 0.15 * (3 - i), 0.5, '#e8dcc8');
    ctx.add(new Door('front', 'L10', V(0, 0, HALL.z0), 2.4, 3.2, 'x', { type: 'decree', hint: 'CITY HALL · closed for the festival. Only the Mayor can open it' }, 'gate', 'City Hall', g));
    ctx.add(new Door('back', 'L10', V(HALL.x1, 0, 17), 2.2, 3.0, 'z', { type: 'pick', hint: 'SERVICE DOOR · locked. A professional could pick it' }, 'slide', 'Service door', g));
    signs.add('STAFF', HALL.x1 + 0.35, 3.4, 17, 1.0, Math.PI / 2, { bg: '#2a2238', fg: '#fff', shape: 'rect' });

    // ---- inside: treasury, mayor's desk, cloakroom
    w.block(0, 0, 18.5, 4, 0.3, 3, '#c8243a');
    w.cyl(0, 0.3, 18.5, 0.6, 0.7, 0.9, '#ffe27a', 8);
    col.box(0, 0, 18.5, 1.4, 1.2, 1.4);
    for (const s of [-1, 1]) {
      k.metal.cyl(s * 1.6, 0, 17.2, 0.05, 0.05, 1.0, '#ffe27a', 5);
    }
    w.add(new THREE.BoxGeometry(3.2, 0.06, 0.06), '#c8243a', { x: 0, y: 0.95, z: 17.2 });
    ctx.add(new Pickup('part', 'L10', V(0, 1.45, 18.0), 'part', g));
    signs.add('CITY TREASURY · THE FIZZWICK METEOR', 0, 3.2, 20.2, 3.8, Math.PI, { bg: '#ffe27a', fg: '#2a2238', border: '#c8243a', shape: 'banner' });
    const desk = { x: -8, z: 17 };
    w.block(desk.x, 0, desk.z, 3, 0.95, 1.4, '#7a5236');
    w.block(desk.x, 0.95, desk.z + 1.2, 1.2, 1.6, 0.25, '#c8243a');
    col.box(desk.x, 0, desk.z, 3, 1.0, 1.4);
    w.block(desk.x - 0.8, 0.95, desk.z - 0.2, 0.5, 0.05, 0.7, '#fbf7ee');
    w.cyl(desk.x + 0.9, 0.95, desk.z, 0.08, 0.08, 0.35, '#ffe27a', 6);
    ctx.add(
      new Spot('glimday', 'L10', V(desk.x, 0, desk.z - 1.6), {
        hosts: ['mayor'],
        verb: 'Sign "Glim Appreciation Day" into law',
        info: 'The Mayor\'s desk. A blank decree and a VERY official pen',
        dur: 1.4,
        pose: 'proclaim',
        flag: 'glimDay',
        markerY: 2.0,
        use: (gg) => {
          gg.audio.play('chime', { pos: V(desk.x, 1, desk.z) });
          gg.audio.play('cheer', { pos: V(desk.x, 1, desk.z) });
          gg.vfx.burst('confetti', desk.x, 2, desk.z, { count: 40, color: ['#e2473f', '#ffe27a', '#5fe0b8'], speed: 3, up: 4, gravity: 4, life: 2 });
          gg.say(gg.controlled, 'By the power vested in me... GLIM DAY!', true);
        },
      }, g),
    );
    ctx.add(new Pickup('star-L10', 'L10', V(desk.x - 0.6, 1.3, desk.z - 1.3), 'star', g, { until: 'glimDay' }));
    for (let i = 0; i < 4; i += 1) k.metal.cyl(-10.8 + i * 0.6, 0, 21.2, 0.04, 0.04, 1.8, '#8a8fa8', 4);
    ctx.add(new Pickup('costume-L10', 'L10', V(-10.4, 0.7, 20.4), 'costume', g, { costume: 'mayorette' }));
    ctx.add(new Postcard('pc-L10-hall', 'L10', V(8, 0.6, 20.6), 'Hall of Mayors', '"Fourteen portraits. Every single one is Mayor Bumbleton. — Glim"', g));
    for (let i = 0; i < 4; i += 1) w.block(4 + i * 1.8, 2.2, HALL.z1 - 0.4, 1.2, 1.5, 0.08, ['#c8a070', '#7a5236', '#c8a070', '#7a5236'][i]);

    // ---- plaza: fountain, festival stage, stalls, bunting
    water(ctx, new THREE.CylinderGeometry(3.6, 3.6, 0.08, 22), 0, 0.5, -2);
    w.cyl(0, 0, -2, 4.0, 4.2, 0.5, '#c8c0b8', 22);
    w.cyl(0, 0, -2, 0.5, 0.6, 2.4, '#c8c0b8', 10);
    w.sphere(0, 2.6, -2, 0.7, '#5fe0b8', 8, 6);
    col.box(0, 0, -2, 8, 0.6, 8);
    col.box(0, 0, -2, 1.2, 2.6, 1.2);
    ctx.add(new Postcard('pc-L10-fountain', 'L10', V(4.6, 0.6, -5.4), 'Wishing Fountain', '"I wished for a saucer part. A pigeon took my coin. — Glim"', g));
    w.block(STAGE.x, 0, STAGE.z, 7, 0.8, 5, '#2d3a6b');
    col.box(STAGE.x, 0, STAGE.z, 7, 0.8, 5);
    for (let i = 0; i < 3; i += 1) w.block(STAGE.x + 3.8 + i * 0.4, 0, STAGE.z, 0.4, 0.8 - i * 0.26, 2.4, '#3a4a7a');
    for (const s of [-1, 1]) k.metal.cyl(STAGE.x - 3.3, 0.8, STAGE.z + s * 2.3, 0.08, 0.08, 4, '#ffe27a', 6);
    w.block(STAGE.x - 3.3, 4.6, STAGE.z, 0.3, 1.2, 5, '#e2473f');
    signs.add('HAPPY FIZZWICK DAY!', STAGE.x - 3.1, 5.2, STAGE.z, 4.4, Math.PI / 2, { bg: '#e2473f', fg: '#ffe27a', border: '#fbf7ee', shape: 'banner' });
    for (const [x, z, c, label] of [[9, -8, '#ff8fc0', 'CANDY FLOSS'], [9, -14, '#ffe27a', 'LEMONADE'], [-9, -14, '#5fe0b8', 'SPACE JELLY']] as [number, number, string, string][]) {
      w.block(x, 0, z, 3, 1.1, 1.6, '#fbf7ee');
      w.cone(x, 2.4, z, 2.4, 1.1, c, 4, { ry: Math.PI / 4 });
      for (const s of [-1, 1]) k.metal.cyl(x + s * 1.4, 1.1, z - 0.7, 0.05, 0.05, 1.2, '#2a2238', 5);
      col.box(x, 0, z, 3, 1.2, 1.6);
      signs.add(label, x, 2.0, z - 1.0, 1.8, Math.PI, { bg: c, fg: '#2a2238', shape: 'banner' });
    }
    for (let i = 0; i < 16; i += 1) {
      const t = i / 15;
      k.glow.sphere(-14 + t * 28, 5.4 - Math.sin(t * Math.PI) * 1.2, -10, 0.16, ['#e2473f', '#ffe27a', '#5fe0b8', '#ff8fc0'][i % 4], 5, 4);
    }
    // ---- east alley (Waldo patrols the street)
    props.building(19.5, -14, 8, 7, 7, '#c8a070', { face: 'w', awning: '#e2473f', windows: true });
    props.building(19.5, 19, 8, 9, 8, '#9fc8ff', { face: 'w', windows: true, roof: '#2d3a6b' });
    for (let i = 0; i < 3; i += 1) {
      w.block(15 + i * 1.3, 0, 21, 1.1, 1.3, 1.1, '#4f9a5a');
      col.box(15 + i * 1.3, 0, 21, 1.1, 1.3, 1.1);
    }
    signs.add('SERVICE ALLEY', 14, 2.6, 4, 2.0, Math.PI, { bg: '#2a2238', fg: '#ffe27a', shape: 'rect' });
    // ---- outer edge
    props.fence(-26, -24, -3, -24, '#2a2238', 1.2);
    props.fence(3, -24, 26, -24, '#2a2238', 1.2);
    props.fence(-26, -24, -26, 24, '#2a2238', 1.2);
    props.fence(26, -24, 26, 24, '#2a2238', 1.2);
    props.fence(-26, 24, 26, 24, '#2a2238', 1.2);
    for (const [x, z, s, v] of [[-22, -18, 1.2, 0], [-22, 8, 1.1, 1], [-20, 20, 1.2, 2], [22, -22, 1.0, 1], [-16, -22, 1.0, 2]]) props.tree(x, z, s, v);
    for (const [x, z] of [[-6, -18], [6, -18], [-6, 4], [6, 4]]) props.lamp(x, z, 3.8, '#2d3a6b');

    // ---- the saucer, waiting in the plaza
    const saucer = new Saucer(V(0, 0, -15), g, 'L10');
    ctx.add(saucer);
    SAUCER.obj = saucer;
    signs.add('PARKING: SAUCERS ONLY (1)', 3.4, 1.4, -12.4, 2.6, Math.PI, { bg: '#5fe0b8', fg: '#2a2238', shape: 'rect' });

    // ---- NPCs
    const S = ctx.spawns;
    S.push({ id: 'bumbleton', type: 'host', host: 'mayor', area: 'L10', x: STAGE.x, y: 0.8, z: STAGE.z, yaw: Math.PI / 2, mode: 'idle', personality: 'cheerful' });
    S.push({ id: 'velvet', type: 'host', host: 'singer', area: 'L10', x: 6, z: -6, yaw: 0, mode: 'wander', radius: 2.5, personality: 'cheerful' });
    S.push({ id: 'mopewell', type: 'host', host: 'ghost', area: 'L10', x: -6, z: -9, yaw: 0, mode: 'wander', radius: 2.5, personality: 'sleepy' });
    S.push({ id: 'slink', type: 'host', host: 'thief', area: 'L10', x: 12, z: -4, yaw: 0, mode: 'idle', personality: 'nervous' });
    S.push({ id: 'noodle', type: 'host', host: 'clown', area: 'L10', x: -4, z: -14, yaw: 0, mode: 'wander', radius: 3, personality: 'cheerful' });
    S.push({
      id: 'gertie',
      type: 'named',
      named: 'gertie',
      area: 'L10',
      x: STAGE.x + 5.6,
      z: STAGE.z,
      yaw: -Math.PI / 2,
      mode: 'post',
      personality: 'guard',
      guard: {
        blocker: [STAGE.x + 5.0, STAGE.z, 1.2, 3.4],
        weak: ['lure', 'scare'],
        permanent: ['lure', 'scare'],
        info: 'Guard Gertie protects the Mayor\'s stage. "No autographs!"',
        movedFlag: 'gertieMoved',
        moveTo: [-8, -18],
        afterMoveMode: 'sit',
        refuse: { block: 'The Mayor is BUSY being festive.', intimidate: 'I outrank you.', distract: 'I\'ve seen better clowns.' },
      },
    });
    S.push({
      id: 'waldo',
      type: 'named',
      named: 'waldo',
      area: 'L10',
      x: 18,
      z: 0,
      yaw: 0,
      mode: 'patrol',
      path: [[18, 6], [23, 6], [23, -4], [18, -4]],
      personality: 'guard',
      guard: { blocker: [0, 0, 0, 0], weak: ['distract'], strict: true, info: 'Guard Waldo patrols the street by the service alley. Don\'t get caught being shady!' },
    });
    const civ: [string, number, number, 'wander' | 'idle' | 'sit'][] = [
      ['fan', -10, -4, 'idle'], ['kid', -9, 2, 'idle'], ['elder', -10, 5, 'idle'], ['tourist', 4, 2, 'wander'], ['shopper', -4, 4, 'wander'], ['artsy', 8, -11, 'idle'],
      ['commuter', -8, -11, 'idle'], ['kid', 3, -9, 'wander'], ['fan', 0, 6, 'wander'], ['elder', -16, -8, 'sit'], ['tourist', 12, -18, 'wander'], ['shopper', -14, -18, 'wander'],
    ];
    civ.forEach(([c, x, z, m], i) => S.push({ id: `c${i}`, type: 'civilian', civ: c as 'kid', area: 'L10', x, z, mode: m, radius: 3, personality: i % 2 ? 'cheerful' : 'kid' }));
    for (const [x, y, z] of [[0, 0.8, -20], [-6, 0.8, -6], [6, 0.8, -3], [0, 3.4, -2], [-15, 1.6, 0], [15, 0.8, 8], [15, 0.8, 17], [0, 0.8, 13], [-8, 0.8, 13], [8, 0.8, 13], [-20, 0.8, -4], [20, 0.8, -8]]) ctx.bit(x, y, z);
  },
  steps: [
    {
      text: 'Get inside City Hall',
      done: (g) => g.flag('door:front') || g.flag('door:back'),
      target: { obj: 'front' },
      hosts: ['mayor', 'thief'],
      hints: [
        'Only the Mayor can open the front doors. There is also a service door round the side...',
        'Get the Mayor off his stage (Guard Gertie can be lured by a song or scared by a ghost) and DECREE the doors open. Or a pickpocket could pick the service door.',
        'Velvet sings (F) or Mopewell BOOs (F) near Gertie; then possess the Mayor and press F at the front doors. Or possess Slink, avoid Waldo, and pick the service door on the east side (F).',
      ],
    },
    {
      text: 'Take the last part from the City Treasury',
      done: (g) => g.flag('part'),
      target: { obj: 'part' },
      hints: ['The "Fizzwick Meteor" is on the red podium.', 'Walk to the back of the hall.', 'Walk into the part!'],
    },
    {
      text: 'Launch your saucer and go home!',
      done: (g) => g.flag('saucerFixed'),
      target: { pos: [0, 2, -15] },
      hints: ['Back to the plaza!', 'The saucer is parked by the fountain.', 'Press E at the saucer.'],
    },
  ],
  checkpoints: [
    { step: 0, pos: [0, -21, 0] },
    { step: 1, pos: [0, 6, 0] },
    { step: 2, pos: [0, 6, 0] },
  ],
  solutions: [
    { id: 'decree', name: 'By Order of the Mayor', flag: 'sol:decree', teaser: 'Only one person can open the front doors today...' },
    { id: 'lockpick', name: 'Inside Job', flag: 'sol:lockpick', teaser: 'Every building has a back door...' },
  ],
  secretHint: 'The Mayor keeps a blank decree on his desk. What would he sign into law, if someone else held the pen?',
  rules(g, dt) {
    const s = SAUCER.obj;
    if (!s) return;
    s.launchable = g.flag('part');
    if (g.flag('saucerFixed')) {
      s.launching = Math.min(1.6, s.launching + dt * 0.4);
      if (g.controlled === g.glim) g.glim.model.root.visible = false;
      if (g.rng() < dt * 5) {
        const x = (g.rng() - 0.5) * 30;
        const z = (g.rng() - 0.5) * 20 + 4;
        g.vfx.burst('confetti', x, 9 + g.rng() * 5, z, { count: 30, color: [['#e2473f', '#ffe27a'], ['#5fe0b8', '#fff'], ['#ff8fc0', '#c890ff']][Math.floor(g.rng() * 3)], speed: 6, up: 1, gravity: 2, life: 1.8 });
        if (g.rng() < 0.5) g.audio.play('thud', { pos: V(x, 10, z), pitch: 1.6, volume: 0.6 });
      }
    }
  },
  onFlag(g, name) {
    if (name === 'gertieMoved') g.hud.toast('Gertie leaves the stage stairs!', 'mint', 2.5);
    if ((name === 'door:front' || name === 'door:back') && !g.flag('sol:decree') && !g.flag('sol:lockpick')) g.setFlag(name === 'door:front' ? 'sol:decree' : 'sol:lockpick');
    if (name === 'part') g.hud.toast('All ten parts! Run to the saucer!', 'mint', 3);
    if (name === 'saucerFixed') {
      g.audio.play('cheer', { pos: V(0, 2, -15), volume: 1.3 });
      g.shake(0.6);
      for (const n of g.npcs) if (!n.ch.possessed) n.onDecree(g);
      g.endFinale();
    }
  },
};
