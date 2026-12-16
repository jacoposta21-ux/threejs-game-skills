import * as THREE from 'three';
import type { LevelDef } from './types';
import { MOODS, V, grass, named, person, water, P } from './common';
import { Door, Postcard } from '../gameplay/Objects';
import { Pickup, Spot } from '../gameplay/Objects2';

/**
 * Level 2 — The Fiore Wedding. Ms. Prim guards the gazebo where the "ring gem"
 * (Glim's saucer part) sits in the ring box.
 * Route A: possess the bride and toss the bouquet at Prim.
 * Route B: possess Uncle Tano and drag Prim into a conga.
 * Secret: Chef Bun taste-tests the cake and finds a star inside.
 */
named({
  prim: {
    name: 'Ms. Prim',
    voice: 1.25,
    spec: person({
      torso: { bottom: 0.3, mid: 0.3, top: 0.3, h: 0.62, depth: 0.8, color: '#7d4fc9' },
      head: { r: 0.27, skin: P.skinLight },
      legs: { len: 0.46, w: 0.07, color: '#2a2238', shoe: '#1a1426', shoeSize: 0.9 },
      arms: { len: 0.5, w: 0.07, sleeve: '#7d4fc9', hand: P.skinLight },
      hair: { type: 'bun', color: '#3a2418' },
      extras: ['glasses', 'necklace'],
      extraColor: '#ffe27a',
      held: 'clipboard',
      gait: 'march',
    }),
  },
});

const hedge = '#4f9a5a';

export const L02: LevelDef = {
  id: 'L2',
  num: 2,
  name: 'Wedding Crashers',
  tagline: 'The Fiore Wedding',
  story: 'The wedding planner mistook Glim\'s glowing part for a giant ring gem and locked it in the gazebo. Nobody gets past Ms. Prim... normally.',
  color: '#ff8fc0',
  map: [31, 60],
  music: 'hub',
  amb: 'hub',
  mood: { ...MOODS.golden },
  bounds: [-22, 22, -20, 22],
  spawn: [0, -17, 0],
  hosts: ['bride', 'uncle', 'chef'],
  showcase: { pos: [14, 10, -14], look: [0, 1, 6] },
  ground: (x, z) => {
    if (Math.abs(x) < 1.1 && z > -18 && z < 9) return '#fbf7ee';
    if (Math.hypot(x, z - 15) < 4.2) return (Math.floor(x) + Math.floor(z)) & 1 ? '#f4ecd8' : '#e8dcc0';
    if (Math.hypot(x + 10, z - 4) < 4.5) return (Math.floor(x / 1.5) + Math.floor(z / 1.5)) & 1 ? '#ffe2ef' : '#fbf7ee';
    return grass(x, z);
  },
  build(ctx) {
    const { k, props, col, signs, g } = ctx;
    const w = k.world;

    // ---- garden boundary: white picket fence + entrance arch at the south
    props.fence(-22, -20, -2, -20, '#fbf7ee', 1.1);
    props.fence(2, -20, 22, -20, '#fbf7ee', 1.1);
    props.fence(-22, -20, -22, 22, '#fbf7ee', 1.1);
    props.fence(22, -20, 22, 22, '#fbf7ee', 1.1);
    props.fence(-22, 22, 22, 22, '#fbf7ee', 1.1);
    for (const s of [-1, 1]) {
      w.block(s * 2.1, 0, -20, 0.3, 3, 0.3, '#fbf7ee');
      col.box(s * 2.1, 0, -20, 0.4, 3, 0.4);
    }
    w.add(new THREE.TorusGeometry(2.1, 0.12, 6, 16, Math.PI), '#fbf7ee', { x: 0, y: 3, z: -20 });
    signs.add('FIORE WEDDING', 0, 3.6, -20.2, 3.2, Math.PI, { bg: '#ff8fc0', fg: '#ffffff', border: '#fbf7ee', shape: 'banner' });
    signs.add('Rosa & Marco', 0, 3.6, -19.8, 2.6, 0, { bg: '#fbf7ee', fg: '#ff6fb5', shape: 'banner' });

    // ---- ceremony: chair rows, aisle petals, flower arch
    for (let row = 0; row < 5; row += 1) {
      for (const side of [-1, 1]) {
        for (let c = 0; c < 3; c += 1) {
          const x = side * (2 + c * 1.1);
          const z = -9 + row * 2;
          w.block(x, 0, z, 0.6, 0.5, 0.6, '#fbf7ee');
          w.block(x, 0.5, z + 0.27, 0.6, 0.6, 0.08, '#fbf7ee');
          w.block(x, 0.75, z + 0.3, 0.3, 0.18, 0.05, '#ff8fc0');
        }
        col.box(side * 3.1, 0, -9 + row * 2, 3.4, 0.55, 0.65);
      }
    }
    for (let i = 0; i < 26; i += 1) {
      const z = -17 + i * 1;
      w.add(new THREE.CircleGeometry(0.12, 5), i % 2 ? '#ff8fc0' : '#ffffff', { x: (Math.sin(i * 7.1) * 0.6), y: 0.03, z, rx: -Math.PI / 2 });
    }
    // Flower arch.
    for (const s of [-1, 1]) {
      w.block(s * 1.8, 0, 6, 0.25, 3, 0.25, '#fbf7ee');
      col.box(s * 1.8, 0, 6, 0.35, 3, 0.35);
    }
    w.add(new THREE.TorusGeometry(1.8, 0.16, 6, 18, Math.PI), '#fbf7ee', { x: 0, y: 3, z: 6 });
    for (let i = 0; i < 14; i += 1) {
      const a = (i / 13) * Math.PI;
      w.sphere(Math.cos(a) * 1.8, 3 + Math.sin(a) * 1.8, 6, 0.28, ['#ff8fc0', '#ffffff', '#ffe27a'][i % 3], 6, 5);
    }
    ctx.add(new Postcard('pc-L2-arch', 'L2', V(0, 4.9, 6), 'Something Borrowed', '"Wore a veil for exactly four seconds. Everyone cried. — Glim"', g));

    // ---- the gazebo enclosure (hedge square, one entrance guarded by Prim)
    const hx0 = -5;
    const hx1 = 5;
    const hz0 = 10;
    const hz1 = 20;
    const hedgeWall = (x0: number, z0: number, x1: number, z1: number) => {
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      const ww = Math.max(0.9, Math.abs(x1 - x0));
      const dd = Math.max(0.9, Math.abs(z1 - z0));
      w.block(cx, 0, cz, ww, 2.6, dd, hedge);
      for (let i = 0; i < Math.max(ww, dd); i += 1.2) {
        const t = i / Math.max(ww, dd) - 0.5;
        w.sphere(cx + t * (ww > 1 ? ww : 0), 2.6, cz + t * (dd > 1 ? dd : 0), 0.5, i % 2 ? '#5aa652' : '#6bb35c', 6, 4);
      }
      col.box(cx, 0, cz, ww, 2.9, dd);
    };
    hedgeWall(hx0, hz0, -1.3, hz0);
    hedgeWall(1.3, hz0, hx1, hz0);
    hedgeWall(hx0, hz0, hx0, hz1);
    hedgeWall(hx1, hz0, hx1, hz1);
    hedgeWall(hx0, hz1, hx1, hz1);
    // Gazebo.
    w.cyl(0, 0, 15, 3.2, 3.4, 0.4, '#fbf7ee', 8);
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      if (Math.abs(Math.sin(a)) > 0.8 && Math.cos(a) < 0) continue;
      w.cyl(Math.sin(a) * 2.9, 0.4, 15 + Math.cos(a) * 2.9, 0.12, 0.12, 2.8, '#fbf7ee', 6);
    }
    w.cone(0, 3.2, 15, 3.6, 1.6, '#ff8fc0', 8);
    w.sphere(0, 4.9, 15, 0.25, '#ffe27a', 6, 5);
    col.box(0, 0, 15, 6.4, 0.4, 6.4);
    // Ring-box pedestal.
    w.cyl(0, 0.4, 15, 0.4, 0.5, 1.0, '#fbf7ee', 10);
    w.block(0, 1.4, 15, 0.7, 0.35, 0.55, '#c8243a');
    col.box(0, 0.4, 15, 0.9, 1.35, 0.9);
    signs.add('RING BOX · DO NOT TOUCH', 0, 2.4, 10.5, 2.6, Math.PI, { bg: '#fbf7ee', fg: '#7d4fc9', shape: 'rect' });
    ctx.add(new Pickup('part', 'L2', V(0, 2.3, 15), 'part', g));

    // ---- reception: buffet with the 3-tier cake, dance floor, band stage
    w.block(-12, 0, 0, 5, 0.9, 1.3, '#fbf7ee');
    w.block(-12, 0.9, 0, 5.1, 0.05, 1.4, '#ffe2ef');
    col.box(-12, 0, 0, 5, 0.95, 1.3);
    for (let i = 0; i < 3; i += 1) w.cyl(-12, 0.95 + i * 0.42, 0, 0.62 - i * 0.16, 0.62 - i * 0.16, 0.42, i % 2 ? '#ffe2ef' : '#fbf7ee', 14);
    w.sphere(-12, 2.3, 0, 0.12, '#ff6fb5', 6, 5);
    for (const [x, c] of [[-14, '#f39a3d'], [-10, '#4fb06a'], [-13.4, '#ffe27a'], [-10.6, '#ff8fc0']] as [number, string][]) w.cyl(x, 0.95, 0.2, 0.28, 0.22, 0.1, c, 8);
    signs.add('BUFFET', -12, 1.9, -0.7, 1.4, Math.PI, { bg: '#ff8fc0', fg: '#fff', shape: 'banner' });
    ctx.add(
      new Spot('cake', 'L2', V(-12, 0, -0.9), {
        hosts: ['chef'],
        verb: 'Taste-test the cake',
        info: 'A suspicious lump in the cake... only a chef would dare cut it before the toast',
        dur: 1.3,
        pose: 'cook',
        flag: 'cakeCut',
        range: 2.2,
        markerY: 2.6,
        use: (gg) => {
          gg.audio.play('eat');
          gg.say(gg.controlled, 'Hm! Crunchy. Is that... a star?', true);
        },
      }, g),
    );
    ctx.add(new Pickup('star-L2', 'L2', V(-12, 1.55, -1.25), 'star', g, { until: 'cakeCut' }));
    // Dance floor lights.
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      k.glow.sphere(-10 + Math.cos(a) * 4.8, 2.6, 4 + Math.sin(a) * 4.8, 0.14, ['#ffe27a', '#ff8fc0', '#9ff0cf'][i % 3], 6, 4);
      k.metal.cyl(-10 + Math.cos(a) * 4.8, 0, 4 + Math.sin(a) * 4.8, 0.05, 0.05, 2.6, '#2a2238', 5);
    }
    // Band stage.
    w.block(14, 0, 9, 6, 0.7, 4, '#7d5130');
    col.box(14, 0, 9, 6, 0.7, 4);
    for (const [x, c] of [[12.4, '#e2473f'], [14, '#2a2238'], [15.6, '#f2c14e']] as [number, string][]) w.cyl(x, 0.7, 9.6, 0.3, 0.35, 0.6, c, 10);
    w.block(14, 0.7, 10.9, 6, 2.6, 0.2, '#2d3a6b');
    signs.add('THE FIZZWICK FIVE', 14, 3.0, 10.78, 3, Math.PI, { bg: '#2d3a6b', fg: '#ffe27a', shape: 'banner' });
    ctx.add(new Postcard('pc-L2-stage', 'L2', V(14, 0.6, 12), 'Backstage Pass', '"The band only knows one song. They played it eleven times. — Glim"', g));

    // ---- bridal tent (costume box): only the bride may enter
    const tx = 15;
    const tz = -6;
    props.wall(tx - 3, tz - 2.5, tx + 3, tz - 2.5, 2.6, '#fbf7ee', 0.2);
    props.wall(tx + 3, tz - 2.5, tx + 3, tz + 2.5, 2.6, '#fbf7ee', 0.2);
    props.wall(tx - 3, tz + 2.5, tx + 3, tz + 2.5, 2.6, '#fbf7ee', 0.2);
    props.wall(tx - 3, tz - 2.5, tx - 3, tz - 1.1, 2.6, '#fbf7ee', 0.2);
    props.wall(tx - 3, tz + 1.1, tx - 3, tz + 2.5, 2.6, '#fbf7ee', 0.2);
    w.cone(tx, 2.6, tz, 4.2, 1.8, '#ff8fc0', 4, { ry: Math.PI / 4 });
    ctx.add(new Door('bridal', 'L2', V(tx - 3, 0, tz), 2.2, 2.4, 'z', { type: 'host', hosts: ['bride'], verb: 'Enter the bridal tent', hint: 'BRIDE ONLY · strictly no peeking' }, 'gate', 'Bridal tent', g));
    signs.add('BRIDE ONLY', tx - 3.15, 2.2, tz, 1.4, -Math.PI / 2, { bg: '#fbf7ee', fg: '#ff6fb5', shape: 'rect' });
    w.block(tx + 1.8, 0, tz, 0.8, 1.7, 1.6, '#ffe2ef');
    k.glow.box(tx + 1.4, 1.1, tz, 0.04, 0.9, 1.2, '#cfe8ff');
    ctx.add(new Pickup('costume-L2', 'L2', V(tx + 0.6, 0.7, tz + 1.4), 'costume', g, { costume: 'groom' }));

    // ---- kitchen tent (Chef Bun) and the pond
    w.block(-16, 0, -10, 5, 0.1, 4, '#d8c8a8');
    for (const [x, z] of [[-18.4, -12], [-13.6, -12], [-18.4, -8], [-13.6, -8]]) k.metal.cyl(x, 0, z, 0.06, 0.06, 2.6, '#fbf7ee', 5);
    w.block(-16, 2.6, -10, 5.2, 0.12, 4.2, '#fbf7ee');
    w.block(-16, 0, -11.4, 3, 0.95, 0.9, '#c8ccd8');
    col.box(-16, 0, -11.4, 3, 0.95, 0.9);
    signs.add('KITCHEN', -16, 2.3, -7.9, 1.6, 0, { bg: '#fbf7ee', fg: '#e2473f', shape: 'banner' });
    w.cyl(-14, 0, 14, 4.2, 4.2, 0.08, '#4a8fe0', 20);
    water(ctx, new THREE.CircleGeometry(4, 22).rotateX(-Math.PI / 2), -14, 0.1, 14);
    for (const [x, z] of [[-11.2, 12.4], [-12.4, 13.6]]) w.cyl(x, 0, z, 0.55, 0.6, 0.35, '#c8b8a0', 8);
    w.cyl(-14, 0, 14, 1.3, 1.5, 0.5, '#7cc56b', 10);
    col.box(-14, 0, 14, 2.2, 0.5, 2.2);
    ctx.add(new Postcard('pc-L2-pond', 'L2', V(-14, 1.0, 14), 'Duck Pond', '"The ducks did not RSVP but came anyway. Respect. — Glim"', g));

    // ---- decor
    for (const [x, z] of [[-19, -16], [19, -16], [-19, 19], [19, 19], [-8, 19], [8, 19]]) props.tree(x, z, 1.1, Math.abs(x) % 3);
    for (const [x, z] of [[-6, -16], [6, -16], [-18, 4], [18, 2]]) props.flowers(x, z, 2.2, 1, x + z);
    for (const [x, z] of [[-7, 9], [7, 9], [-17, -3], [17, 14]]) props.lamp(x, z, 3.2, '#fbf7ee');
    for (const [x, z] of [[-6, -1], [7, 1]]) props.table(x, z, '#fbf7ee', '#ff8fc0');

    // ---- NPCs
    const S = ctx.spawns;
    S.push({ id: 'rosa', type: 'host', host: 'bride', area: 'L2', x: 0, z: 4.2, yaw: Math.PI, mode: 'idle', personality: 'cheerful', wary: true });
    S.push({ id: 'tano', type: 'host', host: 'uncle', area: 'L2', x: -12, z: -2.6, yaw: Math.PI, mode: 'sleep', personality: 'sleepy' });
    S.push({ id: 'bun', type: 'host', host: 'chef', area: 'L2', x: -16, z: -9.5, yaw: Math.PI, mode: 'wander', radius: 1.8, personality: 'cheerful' });
    S.push({
      id: 'prim',
      type: 'named',
      named: 'prim',
      area: 'L2',
      x: 0,
      z: 9.2,
      yaw: Math.PI,
      mode: 'post',
      personality: 'guard',
      guard: {
        blocker: [0, 10, 2.8, 1.2],
        weak: ['distract', 'lure'],
        permanent: ['distract', 'lure'],
        info: 'Ms. Prim guards the ring box. Only a wedding tradition could drag her away',
        movedFlag: 'primMoved',
        moveTo: [-10, 4],
        afterMoveMode: 'wander',
        refuse: { block: 'Not one step closer to that ring box.', intimidate: 'I have a SCHEDULE.', distract: 'Cute. Not on my schedule.' },
      },
    });
    const civ: [string, number, number, 'sit' | 'wander' | 'idle'][] = [
      ['fan', -3.1, -7, 'sit'], ['elder', 3.1, -5, 'sit'], ['shopper', -4.2, -3, 'sit'], ['tourist', 2, -9, 'sit'], ['kid', 4.2, -1, 'sit'],
      ['artsy', -10, 5, 'wander'], ['commuter', -8, 2, 'wander'], ['shopper', 12, 4, 'idle'], ['fan', 15, 6.5, 'idle'], ['elder', -6, -1.5, 'sit'],
    ];
    civ.forEach(([c, x, z, m], i) =>
      S.push({ id: `g${i}`, type: 'civilian', civ: c as 'fan', area: 'L2', x, z, yaw: m === 'sit' ? Math.PI : 0, mode: m, radius: 3, personality: i % 3 ? 'cheerful' : 'nervous' }),
    );
    for (const [x, y, z] of [[0, 0.8, -14], [0, 0.8, -11], [-7, 0.8, -6], [7, 0.8, -6], [-12, 0.8, 3], [-8, 0.8, 6], [12, 1.5, 8.5], [16, 1.5, 9], [18, 0.8, -12], [-18, 0.8, 8], [0, 3.6, 6], [-14, 0.8, 9]]) ctx.bit(x, y, z);
  },
  steps: [
    {
      text: 'Get past Ms. Prim, the wedding planner',
      done: (g) => g.flag('primMoved'),
      target: { npc: 'prim' },
      hosts: ['bride', 'uncle'],
      hints: [
        'Ms. Prim won\'t budge for anyone... except a wedding tradition. Who here could start one?',
        'Rosa the bride can toss her bouquet (F). Uncle Tano can start a conga (F). Either one would drag Prim away. Rosa notices Glim coming from the front!',
        'Possess Rosa from behind (she is at the arch) and press F facing Prim. Or wake up Uncle Tano by possessing him at the buffet and press F next to Prim.',
      ],
    },
    {
      text: 'Grab the part from the ring box',
      done: (g) => g.flag('part'),
      target: { obj: 'part' },
      hints: ['The path to the gazebo is clear!', 'Walk through the hedge gap and up to the red ring box.', 'Touch the sparkling part on the pedestal.'],
    },
  ],
  checkpoints: [
    { step: 0, pos: [0, -17, 0] },
    { step: 1, pos: [0, 6.5, 0] },
  ],
  solutions: [
    { id: 'bouquet', name: 'Here Comes the Bride', flag: 'sol:bouquet', teaser: 'Tradition says someone must catch it...' },
    { id: 'conga', name: 'Everybody Conga!', flag: 'sol:conga', teaser: 'A sleepy relative has some moves left...' },
  ],
  secretHint: 'Something crunchy is hiding inside the wedding cake. Only a chef would cut it early.',
  rules(g) {
    if (g.flag('primMoved') && !g.flag('sol:bouquet') && !g.flag('sol:conga')) {
      g.setFlag(g.hostKind === 'uncle' ? 'sol:conga' : 'sol:bouquet');
    }
  },
  onFlag(g, name) {
    if (name === 'primMoved') g.hud.toast('Ms. Prim abandons her post!', 'mint', 2.5);
  },
  tips: [
    {
      id: 'hop',
      when: (g) => g.controlled !== g.glim && !!g.currentPrompts.e && /Hop into/.test(g.currentPrompts.e.label),
      done: (_g, t) => t > 6,
      text: () => 'You can jump <b>straight from one body into another</b>: walk up to someone and press <b>E</b>.',
    },
  ],
};
