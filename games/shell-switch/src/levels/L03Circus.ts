import * as THREE from 'three';
import type { LevelDef } from './types';
import { MOODS, V, checker, grass } from './common';
import { Cannon, Door, Postcard } from '../gameplay/Objects';
import { Pickup, Spot } from '../gameplay/Objects2';
import { GeoBuilder } from '../world/GeoBuilder';

/**
 * Level 3 — Big Top Bonanza. The part is stuck on the trapeze platform and
 * Moose the stagehand won't let anyone up the ladder.
 * Route A: possess Noodle the clown and put on a show for Moose.
 * Route B: Bruno the tamer opens the cage; Big Tibbles the lion ROARS at Moose.
 * Secret: the lion turns the cannon toward the lighting rig. Glim rides the cannon.
 */
const CX = 0;
const CZ = 8;
const R = 11;
const LIGHTS = [
  { x: CX, y: 7, z: CZ, color: '#ffd890', intensity: 14, distance: 22 },
  ...[[-6, -14], [6, -14], [-18, -2], [18, -2]].map(([x, z]) => ({ x, y: 3.4, z, color: '#ffd890', intensity: 5, distance: 10 })),
];

export const L03: LevelDef = {
  id: 'L3',
  num: 3,
  name: 'Big Top Bonanza',
  tagline: 'The Fizzwick Circus',
  story: 'A saucer part landed on the trapeze platform. Moose the stagehand guards the only ladder: "No climbing without a circus act!"',
  color: '#f39a3d',
  map: [40, 62],
  music: 'circus',
  amb: 'circus',
  mood: { ...MOODS.dusk, lights: LIGHTS },
  bounds: [-24, 24, -22, 24],
  spawn: [0, -19, 0],
  hosts: ['clown', 'tamer', 'lion'],
  showcase: { pos: [16, 12, -18], look: [0, 3, 4] },
  ground: (x, z) => {
    const r = Math.hypot(x - CX, z - CZ);
    if (r < 4.6) return r > 4.0 ? '#e2473f' : (Math.floor(Math.atan2(z - CZ, x - CX) * 4) & 1) ? '#f2d8a0' : '#ead09a';
    if (r < R) return checker(x, z) ? '#d8b878' : '#d0b070';
    if (Math.abs(x) < 2.4 && z < -2) return checker(x, z) ? '#e8d4a8' : '#dcc89c';
    return grass(x, z);
  },
  build(ctx) {
    const { k, props, col, signs, g } = ctx;
    const w = k.world;

    // ---- perimeter + entrance arch
    props.fence(-24, -22, -4, -22, '#fbf7ee', 1.3);
    props.fence(4, -22, 24, -22, '#fbf7ee', 1.3);
    props.fence(-24, -22, -24, 24, '#fbf7ee', 1.3);
    props.fence(24, -22, 24, 24, '#fbf7ee', 1.3);
    props.fence(-24, 24, 24, 24, '#fbf7ee', 1.3);
    for (const s of [-1, 1]) {
      w.cyl(s * 4.3, 0, -22, 0.35, 0.35, 5, s > 0 ? '#e2473f' : '#ffe27a', 10);
      w.sphere(s * 4.3, 5.2, -22, 0.45, '#ff6fb5', 8, 6);
      col.box(s * 4.3, 0, -22, 0.8, 5, 0.8);
    }
    w.add(new THREE.TorusGeometry(4.3, 0.25, 6, 20, Math.PI), '#e2473f', { x: 0, y: 5, z: -22 });
    signs.add('BIG TOP BONANZA', 0, 6.6, -22.3, 5, Math.PI, { bg: '#e2473f', fg: '#ffe27a', border: '#2a2238', sub: 'Step right up!' });

    // ---- Big Top tent walls (entrance at the south)
    const segs = 28;
    for (let i = 0; i < segs; i += 1) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const am = (a0 + a1) / 2;
      const x = CX + Math.sin(am) * R;
      const z = CZ + Math.cos(am) * R;
      if (Math.abs(Math.atan2(Math.sin(am - Math.PI), Math.cos(am - Math.PI))) < 0.17) continue;
      const len = 2 * R * Math.sin(Math.PI / segs) + 0.05;
      w.add(new THREE.BoxGeometry(len, 5.2, 0.3), i % 2 ? '#e2473f' : '#fbf7ee', { x, y: 2.6, z, ry: am + Math.PI / 2 });
    }
    for (let i = 0; i < 70; i += 1) {
      const a = (i / 70) * Math.PI * 2;
      if (Math.abs(Math.atan2(Math.sin(a - Math.PI), Math.cos(a - Math.PI))) < 0.19) continue;
      col.box(CX + Math.sin(a) * R, 0, CZ + Math.cos(a) * R, 1.2, 5.2, 1.2, 'none', true);
    }
    const roofGeo = new GeoBuilder();
    for (let i = 0; i < 16; i += 1) roofGeo.add(new THREE.ConeGeometry(R + 0.8, 7, 16, 1, true, (i / 16) * Math.PI * 2, Math.PI / 8), i % 2 ? '#e2473f' : '#fbf7ee');
    const roofMat = g.mats.worldSmooth.clone();
    roofMat.side = THREE.DoubleSide;
    const roof = new THREE.Mesh(roofGeo.buildGeometry()!, roofMat);
    roof.position.set(CX, 8.7, CZ);
    g.addToLevel(roof);
    k.metal.cyl(CX, 12, CZ, 0.08, 0.08, 2.5, '#2a2238', 5);
    k.world.add(new THREE.ConeGeometry(0.5, 1.2, 3), '#ffe27a', { x: CX + 0.5, y: 13.9, z: CZ, rz: -Math.PI / 2, sz: 0.2 });
    signs.add('THE GREAT TRAPEZE SHOW', CX, 5.9, CZ - R - 0.3, 4.6, Math.PI, { bg: '#2a2238', fg: '#ffe27a', border: '#ffe27a', sub: 'Tonight! (if we find the trapeze)' });

    // ---- inside: ring, bleachers
    for (let i = 0; i < 24; i += 1) {
      const a = (i / 24) * Math.PI * 2;
      w.add(new THREE.BoxGeometry(1.4, 0.5, 0.5), i % 2 ? '#e2473f' : '#ffe27a', { x: CX + Math.sin(a) * 4.4, y: 0.25, z: CZ + Math.cos(a) * 4.4, ry: a + Math.PI / 2 });
    }
    for (let i = 0; i < 9; i += 1) {
      const a = Math.PI * 1.25 + i * 0.12;
      for (let r = 0; r < 3; r += 1) {
        const x = CX + Math.sin(a) * (7.6 + r * 0.9);
        const z = CZ + Math.cos(a) * (7.6 + r * 0.9);
        w.add(new THREE.BoxGeometry(1.4, 0.5 + r * 0.5, 0.9), r % 2 ? '#4a8fe0' : '#7d4fc9', { x, y: 0.25 + r * 0.25, z, ry: a + Math.PI / 2 });
        col.box(x, 0, z, 1.1, 0.5 + r * 0.5, 1.1);
      }
    }
    ctx.add(new Postcard('pc-L3-bleachers', 'L3', V(CX + Math.sin(Math.PI * 1.25 + 0.5) * 9.4, 1.9, CZ + Math.cos(Math.PI * 1.25 + 0.5) * 9.4), 'Best Seat in the House', '"Top row, centre. The popcorn here is 40% floor. — Glim"', g));

    // ---- trapeze pole + platform + rope ladder (guarded by Moose)
    const pole = { x: 5, z: 12 };
    k.metal.cyl(pole.x, 0, pole.z, 0.14, 0.18, 6.3, '#fbf7ee', 8);
    col.box(pole.x, 0, pole.z, 0.4, 6.25, 0.4);
    w.block(pole.x, 6.25, pole.z, 2.8, 0.25, 2.8, '#7d4fc9');
    col.addStatic({ minX: pole.x - 1.4, maxX: pole.x + 1.4, minY: 6.25, maxY: 6.5, minZ: pole.z - 1.4, maxZ: pole.z + 1.4, enabled: true, pass: 'none' });
    for (const s of [-1, 1]) k.metal.cyl(pole.x + s * 1.3, 6.5, pole.z + 1.3, 0.04, 0.04, 1, '#ffe27a', 5);
    w.add(new THREE.BoxGeometry(1.6, 0.08, 0.08), '#ffe27a', { x: CX, y: 8.6, z: CZ + 2 });
    for (let i = 0; i < 12; i += 1) w.block(pole.x, i * 0.52 + 0.2, pole.z - 0.3, 0.7, 0.05, 0.05, '#b07a48');
    for (const s of [-1, 1]) w.add(new THREE.BoxGeometry(0.04, 6.3, 0.04), '#b07a48', { x: pole.x + s * 0.34, y: 3.15, z: pole.z - 0.3 });
    ctx.add(
      new Spot('ladder', 'L3', V(pole.x, 0, pole.z - 0.9), {
        hosts: 'any',
        verb: 'Climb the rope ladder',
        enabled: (gg) => gg.flag('mooseMoved'),
        disabledInfo: 'Moose won\'t let anyone near the ladder',
        dur: 0.9,
        pose: 'lift',
        flag: 'upTop',
        repeat: true,
        range: 1.8,
        markerY: 2.4,
        use: (gg) => {
          gg.controlled.place(pole.x, 6.5, pole.z + 0.4, Math.PI);
          gg.cam.snap(gg.controlled.pos);
        },
      }, g),
    );
    ctx.add(new Pickup('part', 'L3', V(pole.x, 7.4, pole.z + 0.4), 'part', g));

    // ---- cannon + lighting rig (secret star)
    const rig = { x: -6, z: 15, y: 7.6 };
    w.block(rig.x, rig.y, rig.z, 3.2, 0.2, 2.2, '#2a2238');
    col.addStatic({ minX: rig.x - 1.6, maxX: rig.x + 1.6, minY: rig.y, maxY: rig.y + 0.2, minZ: rig.z - 1.1, maxZ: rig.z + 1.1, enabled: true, pass: 'none' });
    for (const s of [-1, 1]) k.metal.cyl(rig.x + s * 1.5, rig.y + 0.2, rig.z - 1.05, 0.03, 0.03, 0.9, '#ffe27a', 4);
    for (let i = 0; i < 3; i += 1) k.glow.sphere(rig.x - 1 + i, rig.y - 0.2, rig.z + 0.9, 0.18, '#fff4b0', 6, 4);
    k.metal.cyl(rig.x, 0, rig.z + 1.0, 0.1, 0.1, rig.y, '#2a2238', 5);
    col.box(rig.x, 0, rig.z + 1.0, 0.3, rig.y, 0.3);
    ctx.add(new Pickup('star-L3', 'L3', V(rig.x, rig.y + 0.9, rig.z), 'star', g));
    w.add(new THREE.SphereGeometry(1.6, 10, 6), '#e8c860', { x: 7, y: 0.3, z: 3, sy: 0.5 });
    col.box(7, 0, 3, 2.6, 0.8, 2.6);
    ctx.add(new Postcard('pc-L3-hay', 'L3', V(7, 1.4, 3), 'Hay There', '"Landed in the hay. Smells like a lion\'s pillow. — Glim"', g));
    for (let i = 0; i < 4; i += 1) k.metal.cyl(-9 + (i % 2) * 4, 0, 6 + Math.floor(i / 2) * 2.5, 0.06, 0.06, 1.2, '#2a2238', 5);
    w.block(-7, 1.1, 7.25, 4.2, 0.05, 2.6, '#fbf7ee');
    const cpos = { x: -4, z: 2 };
    const aims = [
      { label: 'the hay pile', target: [7, 1.0, 3] as [number, number, number], yaw: Math.atan2(7 - cpos.x, 3 - cpos.z) },
      { label: 'the safety net', target: [-7, 1.2, 7.2] as [number, number, number], yaw: Math.atan2(-7 - cpos.x, 7.2 - cpos.z) },
      { label: 'the lighting rig', target: [rig.x, rig.y + 0.3, rig.z] as [number, number, number], yaw: Math.atan2(rig.x - cpos.x, rig.z - cpos.z) },
    ];
    ctx.add(new Cannon('cannon', 'L3', V(cpos.x, 0, cpos.z), aims, 2, g));
    signs.add('HUMAN CANNONBALL', cpos.x, 2.8, cpos.z - 2.8, 2.2, Math.PI, { bg: '#e2473f', fg: '#ffffff', shape: 'banner' });

    // ---- fairground outside: lion wagon, popcorn, trailer, games
    const lw = { x: -13, z: -11 };
    w.block(lw.x, 0.5, lw.z, 6, 0.3, 3.4, '#c8243a');
    for (const [dx, dz] of [[-2.2, -1.7], [2.2, -1.7], [-2.2, 1.7], [2.2, 1.7]]) w.cyl(lw.x + dx, 0.05, lw.z + dz, 0.55, 0.55, 0.25, '#ffe27a', 10, { rx: Math.PI / 2, y: 0.55 });
    w.block(lw.x, 3.6, lw.z, 6.2, 0.25, 3.6, '#c8243a');
    for (let i = 0; i <= 10; i += 1) {
      const x = lw.x - 3 + i * 0.6;
      if (i !== 0 && i !== 10) k.metal.cyl(x, 0.8, lw.z + 1.7, 0.04, 0.04, 2.8, '#f2c14e', 4);
      k.metal.cyl(x, 0.8, lw.z - 1.7, 0.04, 0.04, 2.8, '#f2c14e', 4);
    }
    for (const s of [-1, 1]) k.metal.cyl(lw.x + s * 3, 0.8, lw.z, 0.04, 0.04, 2.8, '#f2c14e', 4);
    col.box(lw.x, 0, lw.z, 6, 0.8, 3.4);
    col.box(lw.x, 0, lw.z - 1.7, 6.2, 3.8, 0.3);
    col.box(lw.x - 3, 0, lw.z, 0.3, 3.8, 3.6);
    col.box(lw.x + 3, 0, lw.z, 0.3, 3.8, 3.6);
    col.box(lw.x, 0, lw.z + 1.7 + 0.01, 6.2, 0.8, 0.2);
    col.box(lw.x - 2.1, 0, lw.z + 1.7, 2.0, 3.8, 0.3);
    col.box(lw.x + 2.1, 0, lw.z + 1.7, 2.0, 3.8, 0.3);
    ctx.add(new Door('cage', 'L3', V(lw.x, 0.8, lw.z + 1.7), 2.2, 2.8, 'x', { type: 'host', hosts: ['tamer'], verb: 'Open the cage', hint: 'locked · only the lion tamer has the key' }, 'gate', 'Lion cage', g));
    signs.add('BIG TIBBLES · DO NOT FEED', lw.x, 4.3, lw.z + 1.85, 3.4, 0, { bg: '#ffe27a', fg: '#c8243a', border: '#2a2238', shape: 'banner' });
    ctx.add(new Postcard('pc-L3-wagon', 'L3', V(lw.x - 3.8, 0.6, lw.z - 2.2), 'The Lion Sleeps', '"Big Tibbles snores in B flat. — Glim"', g));
    // Popcorn stand.
    w.block(12, 0, -8, 2.6, 1.1, 1.6, '#fbf7ee');
    for (let i = 0; i < 5; i += 1) w.block(10.8 + i * 0.6, 0, -7.18, 0.3, 1.1, 0.05, '#e2473f');
    w.cone(12, 2.4, -8, 2, 1, '#e2473f', 4, { ry: Math.PI / 4 });
    for (const s of [-1, 1]) k.metal.cyl(12 + s * 1.2, 1.1, -7.3, 0.05, 0.05, 1.3, '#2a2238', 5);
    col.box(12, 0, -8, 2.6, 1.2, 1.6);
    signs.add('POPCORN', 12, 2.2, -7.05, 1.4, 0, { bg: '#ffe27a', fg: '#e2473f', shape: 'banner' });
    // Ringmaster's trailer (costume).
    const tr = { x: 15, z: -16 };
    props.wall(tr.x - 3, tr.z - 2, tr.x + 3, tr.z - 2, 2.8, '#7d4fc9', 0.3, '#ffe27a');
    props.wall(tr.x + 3, tr.z - 2, tr.x + 3, tr.z + 2, 2.8, '#7d4fc9', 0.3, '#ffe27a');
    props.wall(tr.x - 3, tr.z - 2, tr.x - 3, tr.z + 2, 2.8, '#7d4fc9', 0.3, '#ffe27a');
    props.wall(tr.x - 3, tr.z + 2, tr.x - 1.1, tr.z + 2, 2.8, '#7d4fc9', 0.3, '#ffe27a');
    props.wall(tr.x + 1.1, tr.z + 2, tr.x + 3, tr.z + 2, 2.8, '#7d4fc9', 0.3, '#ffe27a');
    w.block(tr.x, 2.8, tr.z, 6.4, 0.3, 4.4, '#5a3aa0');
    ctx.add(new Door('trailer', 'L3', V(tr.x, 0, tr.z + 2), 2.2, 2.4, 'x', { type: 'host', hosts: ['tamer'], verb: 'Unlock the trailer', hint: 'locked · the lion tamer keeps the spare key' }, 'slide', 'Ringmaster trailer', g));
    signs.add('RINGMASTER · PRIVATE', tr.x, 2.4, tr.z + 2.2, 2.4, 0, { bg: '#ffe27a', fg: '#5a3aa0', shape: 'rect' });
    ctx.add(new Pickup('costume-L3', 'L3', V(tr.x + 1.2, 0.7, tr.z - 0.6), 'costume', g, { costume: 'ringmaster' }));
    // Strings of lights + flags.
    for (let i = 0; i < 12; i += 1) {
      const t = i / 11;
      k.glow.sphere(-20 + t * 40, 4.2 - Math.sin(t * Math.PI) * 0.8, -20, 0.14, ['#ffe27a', '#ff8fc0', '#9ff0cf'][i % 3], 5, 4);
    }
    for (const [x, z] of [[-20, -16], [20, -6], [-20, 10], [20, 16], [-12, 20], [12, 20]]) props.tree(x, z, 1.1, Math.abs(x) % 3);
    for (const [x, z] of [[-6, -14], [6, -14], [-18, -2], [18, -2]]) {
      props.lamp(x, z, 3.6, '#c8243a');
    }

    // ---- NPCs
    const S = ctx.spawns;
    S.push({ id: 'noodle', type: 'host', host: 'clown', area: 'L3', x: 9, z: -12, yaw: Math.PI, mode: 'wander', radius: 3, personality: 'cheerful' });
    S.push({ id: 'bruno', type: 'host', host: 'tamer', area: 'L3', x: -7, z: -13, yaw: -Math.PI / 2, mode: 'wander', radius: 2.5, personality: 'cheerful' });
    S.push({ id: 'tibbles', type: 'host', host: 'lion', area: 'L3', x: lw.x, y: 0.8, z: lw.z, yaw: 0, mode: 'sleep', personality: 'sleepy', animal: true });
    S.push({
      id: 'moose',
      type: 'named',
      named: 'moose',
      area: 'L3',
      x: pole.x,
      z: pole.z - 2.2,
      yaw: Math.PI,
      mode: 'post',
      personality: 'guard',
      guard: {
        blocker: [pole.x, pole.z - 1.2, 2.6, 1.4],
        weak: ['distract', 'scare'],
        permanent: ['distract', 'scare'],
        info: 'Moose guards the ladder. "No climbing without a proper circus act!"',
        movedFlag: 'mooseMoved',
        moveTo: [-6, 0],
        afterMoveMode: 'sit',
        refuse: { block: 'Ladder\'s closed. Union rules.', intimidate: 'You\'re not my boss.', lure: 'I don\'t dance on the job.' },
      },
    });
    const civ: [string, number, number, 'wander' | 'idle' | 'sit'][] = [
      ['kid', -2, -12, 'wander'], ['fan', 3, -8, 'wander'], ['tourist', 12, -5.6, 'idle'], ['elder', -9.2, 3.2, 'sit'], ['kid', -8.4, 4.6, 'sit'], ['shopper', 2, -16, 'wander'], ['artsy', -16, -4, 'wander'],
    ];
    civ.forEach(([c, x, z, m], i) => S.push({ id: `c${i}`, type: 'civilian', civ: c as 'kid', area: 'L3', x, z, mode: m, radius: 4, personality: i % 2 ? 'cheerful' : 'kid' }));
    for (const [x, y, z] of [[0, 0.8, -16], [0, 0.8, -8], [-8, 0.8, -16], [8, 0.8, -16], [12, 2.0, -8], [CX, 0.8, CZ], [3, 0.8, 8], [-3, 0.8, 11], [pole.x, 6.9, pole.z - 0.6], [-16, 0.8, 4], [16, 0.8, 4], [7, 1.6, 3.4]]) ctx.bit(x, y, z);
  },
  steps: [
    {
      text: 'Get Moose away from the trapeze ladder',
      done: (g) => g.flag('mooseMoved'),
      target: { npc: 'moose' },
      hosts: ['clown', 'lion'],
      hints: [
        'Moose wants a proper circus act... or a reason to run.',
        'Noodle the clown can put on a show (F). Or Bruno the tamer could let Big Tibbles out of his cage, and a lion\'s ROAR scares anyone.',
        'Possess Noodle and press F right next to Moose. Or possess Bruno, open the lion cage (F), hop into the lion (E) and ROAR (F) at Moose.',
      ],
    },
    {
      text: 'Climb the rope ladder',
      done: (g) => g.flag('upTop'),
      target: { obj: 'ladder' },
      hints: ['The ladder is free!', 'Walk to the base of the trapeze pole and press E.', 'Anyone can climb it, even Glim.'],
    },
    {
      text: 'Grab the part on the platform',
      done: (g) => g.flag('part'),
      target: { obj: 'part' },
      hints: ['It\'s right there on the platform!', 'Walk into the sparkling part.', 'Walk into it!'],
    },
  ],
  checkpoints: [
    { step: 0, pos: [0, -19, 0] },
    { step: 1, pos: [3, 4, 0] },
  ],
  solutions: [
    { id: 'clown', name: 'Send in the Clown', flag: 'sol:clown', teaser: 'Moose loves a good pratfall...' },
    { id: 'lion', name: 'King of the Ring', flag: 'sol:lion', teaser: 'A sleepy someone in a cage has a mighty voice...' },
  ],
  secretHint: 'Something glitters up on the lighting rig. Only a cannonball could reach it, and the cannon is very heavy to turn.',
  ready(g) {
    g.setFlag('cannonFuse');
  },
  rules(g) {
    if (g.flag('mooseMoved') && !g.flag('sol:clown') && !g.flag('sol:lion')) g.setFlag(g.hostKind === 'lion' ? 'sol:lion' : 'sol:clown');
  },
  onFlag(g, name) {
    if (name === 'mooseMoved') g.hud.toast('Moose leaves the ladder!', 'mint', 2.5);
    if (name === 'door:cage') g.hud.toast('The cage swings open. Big Tibbles yawns.', 'mint', 2.5);
  },
};
