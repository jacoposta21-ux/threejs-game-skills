import type { LevelDef } from './types';
import { MOODS, V, checker } from './common';
import { Postcard, Vent } from '../gameplay/Objects';
import { Pickup, Spot } from '../gameplay/Objects2';

/**
 * Level 8 — Clean-up on Aisle 5. Manager Facet found the part and locked it in
 * the back office "for lost property". He never leaves the STAFF ONLY door.
 * Route A: Clara the cashier calls him to checkout one over the PA.
 * Route B: Pip the brat throws a tantrum and Facet rushes over to calm him.
 * Secret: Pip dives into the ball pit in the kids' corner.
 */
const STAFF = { x: 14, z: 12 };
const LIGHTS = [
  { x: -8, y: 5.4, z: -2, color: '#f4fbff', intensity: 9, distance: 18 },
  { x: 8, y: 5.4, z: -2, color: '#f4fbff', intensity: 9, distance: 18 },
  { x: 0, y: 5.4, z: -14, color: '#fff4e0', intensity: 8, distance: 16 },
  { x: 16, y: 3.6, z: 16, color: '#ffe0a0', intensity: 6, distance: 10 },
  { x: -17, y: 3.6, z: 16, color: '#bfe6ff', intensity: 6, distance: 10 },
];
const PRODUCT = ['#e2473f', '#ffe27a', '#4a8fe0', '#5fe0b8', '#ff8fc0', '#f39a3d', '#fbf7ee', '#7d4fc9'];

export const L08: LevelDef = {
  id: 'L8',
  num: 8,
  name: 'Clean-up on Aisle 5',
  tagline: 'Fizzwick SuperMart',
  story: 'Manager Facet found the part and locked it in his back office "for lost property". He never, ever leaves the STAFF ONLY door.',
  color: '#ffe27a',
  map: [75, 62],
  music: 'mall',
  amb: 'mall',
  mood: { ...MOODS.indoor, lights: LIGHTS },
  bounds: [-22, 22, -21, 20],
  spawn: [0, -18.5, 0],
  hosts: ['cashier', 'brat'],
  showcase: { pos: [16, 12, -18], look: [0, 1, 2] },
  ground: (x, z) => {
    if (z > 12) return checker(x, z) ? '#8a8fa8' : '#7e8398';
    if (x > 12 && z > -10 && z < -2) return checker(x, z) ? '#ffe27a' : '#5fe0b8';
    return checker(x, z) ? '#f4f0e8' : '#e8e2d8';
  },
  build(ctx) {
    const { k, props, col, signs, g } = ctx;
    const w = k.world;
    const wallC = '#f4e6c8';
    const wall = (x0: number, z0: number, x1: number, z1: number, h = 5) => props.wall(x0, z0, x1, z1, h, wallC, 0.5, '#4a8fe0');

    // ---- shell + entrance doors
    wall(-22, -21, -2.5, -21);
    wall(2.5, -21, 22, -21);
    wall(-22, -21, -22, 20);
    wall(22, -21, 22, 20);
    wall(-22, 20, 22, 20);
    for (const s of [-1, 1]) w.block(s * 1.6, 0, -21.2, 1.4, 2.6, 0.1, '#bfe6ff');
    signs.add('SUPERMART', 0, 4.0, -21.4, 4.2, Math.PI, { bg: '#e2473f', fg: '#ffe27a', border: '#fbf7ee', sub: 'Open 24/7 · Mostly' });

    // ---- back wall split: office (east), cold room (west, vent only)
    wall(-22, 12, -17.55, 12);
    wall(-16.45, 12, STAFF.x - 1.3, 12);
    w.block(-17, 0.75, 12, 1.1, 4.25, 0.5, wallC);
    col.box(-17, 0.75, 12, 1.1, 4.25, 0.5, 'none');
    wall(STAFF.x + 1.3, 12, 22, 12);
    wall(-12, 12, -12, 20);
    w.block(STAFF.x, 2.8, 12, 2.6, 2.2, 0.5, wallC);
    signs.add('STAFF ONLY', STAFF.x, 3.4, 11.7, 1.8, Math.PI, { bg: '#e2473f', fg: '#fff', shape: 'rect' });
    for (const s of [-1, 1]) w.block(STAFF.x + s * 0.62, 0, 12.1, 1.1, 2.6, 0.08, '#c8c0b8');
    // Office: desk + open safe with the part.
    w.block(17, 0, 16.5, 3, 0.9, 1.4, '#7a5236');
    col.box(17, 0, 16.5, 3, 0.95, 1.4);
    w.block(20.4, 0, 17.8, 1.4, 1.6, 1.4, '#4a4a5a');
    w.block(20.4, 0.2, 17.08, 1.0, 1.2, 0.08, '#2a2238', 0.9);
    col.box(20.4, 0, 17.8, 1.4, 1.6, 1.4);
    ctx.add(new Pickup('part', 'L8', V(17, 1.45, 16.2), 'part', g));
    signs.add('LOST PROPERTY · DO NOT TOUCH', 17, 1.25, 15.75, 2.2, Math.PI, { bg: '#fbf7ee', fg: '#2a2238', shape: 'rect' });
    ctx.add(new Postcard('pc-L8-office', 'L8', V(13, 0.6, 18.8), 'Employee of the Month', '"Mr. Facet. Every month. Since 1998. — Glim"', g));
    // Cold room behind the vent (costume).
    ctx.add(new Vent('vent-cold', 'L8', V(-17, 0, 12), 'x', g));
    for (let i = 0; i < 4; i += 1) {
      w.block(-20.6, 0, 13.5 + i * 1.6, 1.2, 2.4, 1.4, '#d8ecff');
      col.box(-20.6, 0, 13.5 + i * 1.6, 1.2, 2.4, 1.4);
    }
    ctx.add(new Pickup('costume-L8', 'L8', V(-15, 0.7, 17.5), 'costume', g, { costume: 'shopper' }));
    signs.add('COLD ROOM', -17, 3.2, 11.7, 1.6, Math.PI, { bg: '#4a8fe0', fg: '#fff', shape: 'rect' });

    // ---- aisles
    const aisleX = [-15, -9, -3, 3, 9];
    const aisleNames = ['FROZEN', 'SNACKS', 'CEREAL', 'AISLE 5', 'PETS'];
    aisleX.forEach((x, ai) => {
      w.block(x, 0, 0, 1.4, 2.3, 15, '#fbf7ee');
      col.box(x, 0, 0, 1.4, 2.3, 15);
      for (let r = 0; r < 3; r += 1) {
        for (let i = 0; i < 12; i += 1) {
          const c = PRODUCT[(i * 3 + r * 5 + ai) % PRODUCT.length];
          for (const s of [-1, 1]) w.block(x + s * 0.62, 0.25 + r * 0.72, -6.6 + i * 1.2, 0.2, 0.5, 0.9, c);
        }
      }
      signs.add(aisleNames[ai], x, 3.3, -7.9, 1.6, Math.PI, { bg: ai === 3 ? '#e2473f' : '#4a8fe0', fg: '#fff', shape: 'banner' });
      k.metal.cyl(x, 2.3, -7.9, 0.03, 0.03, 0.8, '#2a2238', 4);
    });
    // Spill on aisle 5 (flavour).
    w.cyl(6, 0.01, 2, 1.0, 1.0, 0.02, '#ffe27a', 10);
    w.block(6.6, 0, 2.6, 0.3, 0.9, 0.05, '#ffe27a', 0.5);
    ctx.add(new Postcard('pc-L8-aisle5', 'L8', V(6, 0.6, 4.6), 'Aisle 5', '"There has been a clean-up on aisle 5 since 2009. — Glim"', g));

    // ---- checkouts + PA microphone
    for (let i = 0; i < 3; i += 1) {
      const x = -10 + i * 6;
      w.block(x, 0, -13, 1.2, 1.0, 3.4, '#2d3a6b');
      w.block(x, 1.0, -13, 1.2, 0.08, 3.4, '#8a8fa8');
      k.metal.cyl(x + 0.4, 1.0, -14.2, 0.03, 0.03, 1.4, '#2a2238', 4);
      k.glow.sphere(x + 0.4, 2.5, -14.2, 0.2, '#ffe27a', 6, 4);
      signs.add(`${i + 1}`, x + 0.4, 2.5, -14.45, 0.4, Math.PI, { bg: '#ffe27a', fg: '#2a2238', shape: 'round' });
      col.box(x, 0, -13, 1.2, 1.1, 3.4);
    }
    ctx.add(
      new Spot('pa', 'L8', V(-11.1, 0, -14.1), {
        hosts: ['cashier'],
        verb: 'PA: "Mr. Facet to checkout ONE!"',
        info: 'The store PA microphone. Only cashiers are allowed to use it',
        dur: 1.0,
        pose: 'proclaim',
        flag: 'paCall',
        markerY: 1.9,
        look: (b) => {
          b.cyl(0, 1.0, 0, 0.06, 0.08, 0.5, '#2a2238', 6);
          b.sphere(0, 1.55, 0, 0.1, '#4a4a5a', 6, 4);
        },
        use: (gg) => {
          gg.audio.play('chime', { pos: V(0, 4, 0), volume: 1.2 });
          gg.say(gg.controlled, 'Mr. Facet to checkout one. URGENT price check!', true);
          gg.setFlag('facetMoved');
        },
      }, g),
    );

    // ---- kids' corner: ball pit (secret)
    const bp = { x: 17, z: -6 };
    for (const [x0, z0, x1, z1] of [[-2.2, -2.2, 2.2, -2.2], [-2.2, 2.2, 2.2, 2.2], [-2.2, -2.2, -2.2, 2.2], [2.2, -2.2, 2.2, 2.2]]) {
      w.block(bp.x + (x0 + x1) / 2, 0, bp.z + (z0 + z1) / 2, Math.max(Math.abs(x1 - x0), 0.3), 0.7, Math.max(Math.abs(z1 - z0), 0.3), '#e2473f');
    }
    col.box(bp.x, 0, bp.z, 4.6, 0.7, 4.6);
    for (let i = 0; i < 70; i += 1) {
      const a = i * 2.39;
      const r = Math.sqrt(i / 70) * 1.9;
      w.sphere(bp.x + Math.cos(a) * r, 0.5 + (i % 3) * 0.08, bp.z + Math.sin(a) * r, 0.18, PRODUCT[i % 6], 5, 4);
    }
    signs.add('BALL PIT · KIDS ONLY', bp.x, 2.1, bp.z - 2.4, 2.4, Math.PI, { bg: '#5fe0b8', fg: '#2a2238', shape: 'banner' });
    ctx.add(
      new Spot('ballpit', 'L8', V(bp.x - 3.0, 0, bp.z), {
        hosts: ['brat'],
        verb: 'Dive into the ball pit!',
        info: 'BALL PIT · KIDS ONLY (strictly enforced)',
        dur: 1.4,
        pose: 'cheer',
        flag: 'ballPit',
        markerY: 1.4,
        use: (gg) => {
          gg.vfx.burst('confetti', bp.x, 1.2, bp.z, { count: 40, color: PRODUCT.slice(0, 6), speed: 4, up: 5, gravity: 6, life: 1.6, size: 0.5 });
          gg.audio.play('cheer', { pos: V(bp.x, 1, bp.z), pitch: 1.5 });
          gg.say(gg.controlled, 'WHEEEE! ...ooh, shiny!', true);
        },
      }, g),
    );
    ctx.add(new Pickup('star-L8', 'L8', V(bp.x - 2.8, 1.4, bp.z + 0.8), 'star', g, { until: 'ballPit' }));
    ctx.add(new Postcard('pc-L8-pit', 'L8', V(bp.x + 3.6, 0.6, bp.z + 3.2), 'Ball Pit', '"Found: 3 socks, a phone, and a very old fry. — Glim"', g));
    // Produce stands + trolleys near the entrance.
    for (const [x, z, c] of [[-16, -15, '#e2473f'], [-16, -10, '#5aa860'], [16, -15, '#f39a3d']] as [number, number, string][]) {
      w.block(x, 0, z, 3, 0.9, 2, '#b07a48');
      for (let i = 0; i < 10; i += 1) w.sphere(x - 1.1 + (i % 5) * 0.55, 1.05, z - 0.4 + Math.floor(i / 5) * 0.7, 0.24, c, 6, 4);
      col.box(x, 0, z, 3, 1.1, 2);
    }
    for (let i = 0; i < 4; i += 1) {
      const x = 10 + i * 0.5;
      k.metal.cyl(x, 0, -18.6, 0.02, 0.02, 0.9, '#8a8fa8', 4);
      w.block(x, 0.4, -18.6, 0.4, 0.5, 0.8, '#c8ccd8');
    }
    col.box(10.75, 0, -18.6, 2.2, 1, 1);

    // ---- NPCs
    const S = ctx.spawns;
    S.push({ id: 'clara', type: 'host', host: 'cashier', area: 'L8', x: -4.6, z: -12.4, yaw: Math.PI / 2, mode: 'idle', personality: 'cheerful' });
    S.push({ id: 'pip', type: 'host', host: 'brat', area: 'L8', x: -6, z: 2, yaw: 0, mode: 'wander', radius: 3, personality: 'kid' });
    S.push({
      id: 'facet',
      type: 'named',
      named: 'facet',
      area: 'L8',
      x: STAFF.x,
      z: STAFF.z - 1.4,
      yaw: Math.PI,
      mode: 'post',
      personality: 'guard',
      guard: {
        blocker: [STAFF.x, STAFF.z - 0.8, 2.8, 1.0],
        weak: ['lure'],
        permanent: ['lure'],
        info: 'Mr. Facet guards the STAFF ONLY door. "Lost property is MY department."',
        movedFlag: 'facetMoved',
        moveTo: [-9.4, -15],
        afterMoveMode: 'idle',
        refuse: { block: 'Staff only. You are not staff.', distract: 'I don\'t do promotions.', intimidate: 'I AM the manager.', scare: 'I\'ve survived Black Friday.' },
      },
    });
    const civ: [string, number, number, 'wander' | 'idle'][] = [
      ['shopper', -12, -4, 'wander'], ['elder', 0, 6, 'wander'], ['commuter', 6, -4, 'wander'], ['shopper', 12, 3, 'wander'], ['tourist', -18, 2, 'wander'], ['kid', 16, -12, 'wander'], ['shopper', -10, -15.5, 'idle'],
    ];
    civ.forEach(([c, x, z, m], i) => S.push({ id: `c${i}`, type: 'civilian', civ: c as 'kid', area: 'L8', x, z, mode: m, radius: 3, personality: i % 2 ? 'cheerful' : 'sleepy' }));
    for (const [x, y, z] of [[0, 0.8, -17], [-6, 0.8, -6], [0, 0.8, -6], [6, 0.8, -6], [-12, 0.8, 4], [12, 0.8, 4], [-6, 0.8, 9], [6, 0.8, 9], [17, 1.0, -6], [-17, 0.8, 15], [17, 0.8, 14], [-19, 0.8, -6]]) ctx.bit(x, y, z);
  },
  steps: [
    {
      text: 'Get Mr. Facet away from the STAFF ONLY door',
      done: (g) => g.flag('facetMoved'),
      target: { npc: 'facet' },
      hosts: ['cashier', 'brat'],
      hints: [
        'A manager always answers the PA... and always runs to a screaming child.',
        'Clara the cashier can use the PA microphone at checkout 1. Pip the brat can throw a tantrum (F).',
        'Possess Clara and press F at the microphone on checkout 1. Or possess Pip and scream near Mr. Facet.',
      ],
    },
    {
      text: 'Take the part from the back office',
      done: (g) => g.flag('part'),
      target: { obj: 'part' },
      hints: ['The STAFF ONLY door is free!', 'The part is on the manager\'s desk in the back office.', 'Go through the STAFF ONLY door and walk to the desk.'],
    },
  ],
  checkpoints: [
    { step: 0, pos: [0, -18.5, 0] },
    { step: 1, pos: [12, 8, 0] },
  ],
  solutions: [
    { id: 'pa', name: 'Price Check!', flag: 'sol:pa', teaser: 'The manager always answers the store PA...' },
    { id: 'tantrum', name: 'Meltdown', flag: 'sol:tantrum', teaser: 'Nobody can ignore a screaming child...' },
  ],
  secretHint: 'Something shiny is buried in the ball pit. Kids only, though.',
  rules(g) {
    if (g.flag('facetMoved') && !g.flag('sol:pa') && !g.flag('sol:tantrum')) g.setFlag(g.flag('paCall') ? 'sol:pa' : 'sol:tantrum');
  },
  onFlag(g, name) {
    if (name === 'facetMoved') g.hud.toast('Mr. Facet leaves the STAFF ONLY door!', 'mint', 2.5);
    if (name === 'ballPit') g.hud.toast('Pip found something in the ball pit!', 'mint', 2.5);
  },
};
