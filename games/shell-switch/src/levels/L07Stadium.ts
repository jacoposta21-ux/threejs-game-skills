import * as THREE from 'three';
import type { LevelDef } from './types';
import { MOODS, V, checker } from './common';
import { Postcard } from '../gameplay/Objects';
import { Pickup, Spot } from '../gameplay/Objects2';

/**
 * Level 7 — Final Whistle. The part landed on the centre spot of the cup final
 * and the ref thinks it's the match ball. Tank the steward guards the tunnel.
 * Route A: possess Rocco the mascot and hype-dance at Tank: he joins the party.
 * Route B: possess Ref Whistlewood and show Tank the red card.
 * Secret: the ref blows the kick-off whistle, then the mascot starts a stadium wave.
 */
const PITCH = { x0: -15, x1: 15, z0: -6, z1: 12 };
const PCX = 0;
const PCZ = 3;

export const L07: LevelDef = {
  id: 'L7',
  num: 7,
  name: 'Final Whistle',
  tagline: 'Fizzwick Stadium · Cup Final',
  story: 'The part landed on the centre spot of the cup final and everyone thinks it\'s the match ball. Tank the steward lets nobody down the tunnel.',
  color: '#4a8fe0',
  map: [70, 40],
  music: 'circus',
  amb: 'circus',
  mood: MOODS.golden,
  bounds: [-24, 24, -23, 22],
  spawn: [0, -20, 0],
  hosts: ['mascot', 'referee'],
  showcase: { pos: [0, 16, -18], look: [0, 0, 4] },
  ground: (x, z) => {
    if (x > PITCH.x0 && x < PITCH.x1 && z > PITCH.z0 && z < PITCH.z1) {
      const r = Math.hypot(x - PCX, z - PCZ);
      if (Math.abs(r - 3) < 0.25 || Math.abs(x) < 0.12) return '#f4f8f0';
      return (Math.floor((x + 15) / 3) & 1) ? '#5aa860' : '#4f9a5a';
    }
    if (z < -11) return checker(x, z) ? '#c8c0b8' : '#bdb5ad';
    return '#8a8fa8';
  },
  build(ctx) {
    const { k, props, col, signs, g } = ctx;
    const w = k.world;

    // ---- pitch markings + goals
    for (const sx of [-1, 1]) {
      const gx = sx * 14.6;
      k.metal.cyl(gx, 0, PCZ - 2.4, 0.08, 0.08, 2.2, '#fbf7ee', 6);
      k.metal.cyl(gx, 0, PCZ + 2.4, 0.08, 0.08, 2.2, '#fbf7ee', 6);
      w.add(new THREE.BoxGeometry(0.16, 0.16, 4.9), '#fbf7ee', { x: gx, y: 2.2, z: PCZ });
      w.block(gx + sx * 0.8, 0, PCZ, 0.05, 2.2, 4.8, '#e8e8e8');
      col.box(gx + sx * 0.4, 0, PCZ, 0.9, 2.3, 5);
      w.block(sx * 12.8, 0.01, PCZ, 0.12, 0.01, 8, '#f4f8f0');
    }
    w.cyl(PCX, 0, PCZ, 0.35, 0.35, 0.02, '#f4f8f0', 10);
    ctx.add(new Pickup('part', 'L7', V(PCX, 0.9, PCZ), 'part', g));

    // ---- barrier + stands
    const barrierC = '#2d3a6b';
    const barrier = (x0: number, z0: number, x1: number, z1: number) => {
      props.wall(x0, z0, x1, z1, 1.1, barrierC, 0.3, '#ffe27a');
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      col.box(cx, 0, cz, Math.max(Math.abs(x1 - x0), 0.4), 3.2, Math.max(Math.abs(z1 - z0), 0.4), 'none');
    };
    barrier(PITCH.x0 - 1, PITCH.z0 - 1, -1.6, PITCH.z0 - 1);
    barrier(1.6, PITCH.z0 - 1, PITCH.x1 + 1, PITCH.z0 - 1);
    barrier(PITCH.x0 - 1, PITCH.z1 + 1, PITCH.x1 + 1, PITCH.z1 + 1);
    barrier(PITCH.x0 - 1, PITCH.z0 - 1, PITCH.x0 - 1, PITCH.z1 + 1);
    barrier(PITCH.x1 + 1, PITCH.z0 - 1, PITCH.x1 + 1, PITCH.z1 + 1);
    const seatC = ['#4a8fe0', '#ffe27a', '#4a8fe0', '#e2473f'];
    // North stand (tall).
    for (let t = 0; t < 4; t += 1) {
      w.block(0, 0, PITCH.z1 + 2 + t * 1.3, 34, 0.9 + t * 0.9, 1.3, seatC[t]);
      col.box(0, 0, PITCH.z1 + 2 + t * 1.3, 34, 0.9 + t * 0.9, 1.3);
    }
    // East / west stands.
    for (const sx of [-1, 1]) {
      for (let t = 0; t < 3; t += 1) {
        w.block(sx * (PITCH.x1 + 2 + t * 1.3), 0, PCZ, 1.3, 0.9 + t * 0.9, 20, seatC[(t + 1) % 4]);
        col.box(sx * (PITCH.x1 + 2 + t * 1.3), 0, PCZ, 1.3, 0.9 + t * 0.9, 20);
      }
    }
    // South stand (low) split by the players' tunnel.
    for (const sx of [-1, 1]) {
      for (let t = 0; t < 2; t += 1) {
        const z = PITCH.z0 - 2 - t * 1.3;
        w.block(sx * 9.3, 0, z, 15.4, 0.7 + t * 0.7, 1.3, seatC[t]);
        col.box(sx * 9.3, 0, z, 15.4, 0.7 + t * 0.7, 1.3);
      }
      props.wall(sx * 1.6, PITCH.z0 - 1, sx * 1.6, -11, 2.6, '#8a8fa8', 0.4, barrierC);
      props.wall(sx * 17, -11, sx * 1.6, -11, 2.0, '#8a8fa8', 0.4, barrierC);
    }
    w.add(new THREE.TorusGeometry(1.8, 0.18, 5, 14, Math.PI), '#2d3a6b', { x: 0, y: 2.6, z: -11 });
    signs.add('PLAYERS\' TUNNEL', 0, 3.3, -11.1, 2.8, Math.PI, { bg: '#2d3a6b', fg: '#ffe27a', border: '#ffe27a', shape: 'banner' });
    // Floodlights + jumbotron.
    for (const [x, z] of [[-19, 16], [19, 16], [-19, -10], [19, -10]]) {
      k.metal.cyl(x, 0, z, 0.2, 0.3, 11, '#8a8fa8', 6);
      w.block(x, 11, z, 2.4, 1.4, 0.5, '#2a2238');
      for (let i = 0; i < 6; i += 1) k.glow.sphere(x - 0.8 + (i % 3) * 0.8, 11.4 + Math.floor(i / 3) * 0.5, z + (z > 0 ? -0.3 : 0.3), 0.18, '#fff8d8', 6, 4);
      col.box(x, 0, z, 0.6, 11, 0.6);
    }
    w.block(0, 6.4, PITCH.z1 + 7.2, 9, 4, 0.5, '#2a2238');
    signs.add('FIZZWICK FC 0 – 0 SHELLBY UTD', 0, 8.6, PITCH.z1 + 6.9, 7.8, Math.PI, { bg: '#1a1426', fg: '#9ff0cf', border: '#4a8fe0', sub: 'CUP FINAL · KICK-OFF DELAYED' });

    // ---- concourse: stalls, officials, team bus (costume)
    const wallC = '#c8c0b8';
    props.wall(-24, -23, -3, -23, 2.6, wallC, 0.5, '#4a8fe0');
    props.wall(3, -23, 24, -23, 2.6, wallC, 0.5, '#4a8fe0');
    props.wall(-24, -23, -24, 22, 2.6, wallC, 0.5, '#4a8fe0');
    props.wall(24, -23, 24, 22, 2.6, wallC, 0.5, '#4a8fe0');
    props.wall(-24, 22, 24, 22, 2.6, wallC, 0.5, '#4a8fe0');
    signs.add('FIZZWICK STADIUM', 0, 4.2, -23.3, 4.6, Math.PI, { bg: '#4a8fe0', fg: '#fff', border: '#ffe27a', sub: 'CUP FINAL TODAY' });
    for (const [x, z, c, label] of [[-8, -15, '#e2473f', 'HOT DOGS'], [8, -15, '#ffe27a', 'NACHOS'], [19, -21, '#ff8fc0', 'SCARVES']] as [number, number, string, string][]) {
      w.block(x, 0, z, 3.2, 1.1, 1.6, '#fbf7ee');
      w.block(x, 2.3, z, 3.6, 0.2, 2, c);
      for (const s of [-1, 1]) k.metal.cyl(x + s * 1.5, 1.1, z - 0.7, 0.05, 0.05, 1.2, '#2a2238', 5);
      col.box(x, 0, z, 3.2, 1.2, 1.6);
      signs.add(label, x, 2.0, z - 1.0, 1.6, Math.PI, { bg: c, fg: '#2a2238', shape: 'banner' });
    }
    props.building(-18, -17, 6, 5, 3.4, '#2d3a6b', { face: 'e', windows: true, roof: '#1a1426' });
    signs.add('OFFICIALS', -15, 2.6, -17, 1.6, Math.PI / 2, { bg: '#1a1426', fg: '#ffe27a', shape: 'rect' });
    // Team bus with an open door (costume inside).
    const bus = { x: 15, z: -14.6 };
    const bw = (x0: number, z0: number, x1: number, z1: number) => props.wall(bus.x + x0, bus.z + z0, bus.x + x1, bus.z + z1, 2.8, '#4a8fe0', 0.25, '#ffe27a');
    bw(-4.5, 2, 4.5, 2);
    bw(-4.5, -2, -4.5, 2);
    bw(4.5, -2, 4.5, 2);
    bw(-4.5, -2, -3, -2);
    bw(-1.5, -2, 4.5, -2);
    w.block(bus.x, 2.8, bus.z, 9.2, 0.25, 4.2, '#2d3a6b');
    for (const dx of [-3, 3]) for (const dz of [-2.1, 2.1]) w.cyl(bus.x + dx, 0, bus.z + dz, 0.5, 0.5, 0.3, '#1a1426', 8, { rx: Math.PI / 2, y: 0.5 });
    signs.add('TEAM BUS', bus.x + 1.5, 2.0, bus.z - 2.15, 1.6, Math.PI, { bg: '#ffe27a', fg: '#2d3a6b', shape: 'rect' });
    ctx.add(new Pickup('costume-L7', 'L7', V(bus.x + 3.2, 0.7, bus.z + 0.8), 'costume', g, { costume: 'superfan' }));
    ctx.add(new Postcard('pc-L7-bus', 'L7', V(bus.x - 3.4, 0.8, bus.z + 1.2), 'Away Days', '"The team bus smells like socks and hope. — Glim"', g));
    ctx.add(new Postcard('pc-L7-dogs', 'L7', V(-8, 1.5, -14.4), 'Stadium Food', '"The hot dog cost more than my saucer. — Glim"', g));
    ctx.add(new Postcard('pc-L7-stand', 'L7', V(-22.6, 0.6, 18), 'Cheap Seats', '"From up here the players look like ants. Fast, angry ants. — Glim"', g));

    // ---- kick-off whistle + wave podium (secret)
    ctx.add(
      new Spot('kickoff', 'L7', V(-3.4, 0, -12.6), {
        hosts: ['referee'],
        verb: 'Blow the kick-off whistle',
        info: 'The official kick-off whistle point. Referees only!',
        dur: 0.9,
        pose: 'whistle',
        flag: 'kickoff',
        markerY: 1.8,
        look: (b) => {
          b.cyl(0, 0, 0, 0.5, 0.6, 0.25, '#1a1426', 8);
          b.block(0, 0.25, 0, 0.12, 1.0, 0.12, '#1a1426');
          b.block(0, 1.25, 0, 0.6, 0.4, 0.1, '#e2473f');
        },
        use: (gg) => {
          gg.audio.play('whistle', { pos: V(-3.4, 1, -12.6), pitch: 1.1, volume: 1.2 });
          gg.audio.play('cheer', { pos: V(0, 2, 6) });
        },
      }, g),
    );
    const pod = { x: 5, z: -12.8 };
    ctx.add(
      new Spot('wave', 'L7', V(pod.x, 0, pod.z), {
        hosts: ['mascot'],
        verb: 'Start a stadium wave!',
        info: 'The mascot podium. Only a mascot can whip up the crowd',
        enabled: (gg) => gg.flag('kickoff'),
        disabledInfo: 'The crowd is waiting for the kick-off whistle...',
        dur: 1.6,
        pose: 'dance',
        flag: 'wave',
        markerY: 2.0,
        look: (b) => {
          b.cyl(0, 0, 0, 0.9, 1.0, 0.5, '#ffe27a', 10);
          b.block(0, 0.5, -0.8, 1.6, 0.8, 0.1, '#e2473f');
        },
        use: (gg) => {
          gg.audio.play('cheer', { pos: V(0, 3, 10), volume: 1.3 });
          gg.shake(0.3);
          for (let i = 0; i < 6; i += 1) gg.vfx.burst('confetti', -14 + i * 5.6, 4, PITCH.z1 + 4, { count: 16, color: ['#4a8fe0', '#ffe27a', '#fff'], speed: 3, up: 5, gravity: 4, life: 2 });
          for (const n of gg.npcs) if (!n.spawn.guard && !n.ch.possessed && n.ch.host?.id !== 'mascot') n.onDecree(gg);
        },
      }, g),
    );
    ctx.add(new Pickup('star-L7', 'L7', V(pod.x, 2.2, pod.z), 'star', g, { until: 'wave' }));
    for (const [x, z] of [[-20, -20], [20, -21], [-12, -21], [12, -21]]) props.tree(x, z, 0.9, Math.abs(x) % 3);
    for (const [x, z] of [[-4, -18], [4, -18]]) props.lamp(x, z, 3.6, '#2d3a6b');

    // ---- NPCs
    const S = ctx.spawns;
    S.push({ id: 'rocco', type: 'host', host: 'mascot', area: 'L7', x: 8, z: -19, yaw: Math.PI, mode: 'wander', radius: 2.5, personality: 'cheerful' });
    S.push({ id: 'ref', type: 'host', host: 'referee', area: 'L7', x: -10, z: -18, yaw: 0, mode: 'wander', radius: 2.5, personality: 'cheerful' });
    S.push({
      id: 'tank',
      type: 'named',
      named: 'tank',
      area: 'L7',
      x: 0,
      z: -8.4,
      yaw: Math.PI,
      mode: 'post',
      personality: 'guard',
      guard: {
        blocker: [0, -8.4, 3.2, 1.0],
        weak: ['distract', 'order'],
        permanent: ['distract', 'order'],
        info: 'Tank guards the players\' tunnel. "Players and officials only. You are neither."',
        movedFlag: 'tankMoved',
        moveTo: [-6, -15],
        afterMoveMode: 'idle',
        refuse: { block: 'Nope.', intimidate: 'Cute whistle.', lure: 'I don\'t dance.', scare: 'I\'ve seen worse at away games.' },
      },
    });
    for (let i = 0; i < 14; i += 1) {
      const north = i < 8;
      const x = north ? -12 + i * 3.4 : (i % 2 ? -1 : 1) * (PITCH.x1 + 2 + 1.3);
      const z = north ? PITCH.z1 + 2 + 1.3 : -2 + (i - 8) * 2.4;
      const y = north ? 1.8 : 1.8;
      S.push({ id: `fan${i}`, type: 'civilian', civ: (['fan', 'kid', 'fan', 'elder', 'fan', 'tourist'] as const)[i % 6], area: 'L7', x, y, z, yaw: north ? Math.PI : (i % 2 ? Math.PI / 2 : -Math.PI / 2), mode: 'sit', radius: 0.5, personality: 'cheerful' });
    }
    const civ: [string, number, number][] = [['fan', -4, -16], ['shopper', 6, -19], ['kid', 9, -13.5], ['commuter', -13, -13]];
    civ.forEach(([c, x, z], i) => S.push({ id: `c${i}`, type: 'civilian', civ: c as 'kid', area: 'L7', x, z, mode: 'wander', radius: 3, personality: 'cheerful' }));
    for (const [x, y, z] of [[0, 0.8, -20], [-6, 0.8, -20], [6, 0.8, -20], [0, 0.8, -13], [0, 0.8, -4], [-6, 0.8, 3], [6, 0.8, 3], [-10, 0.8, 8], [10, 0.8, 8], [15, 0.8, -8], [-20, 0.8, -13], [20, 0.8, -13]]) ctx.bit(x, y, z);
  },
  steps: [
    {
      text: 'Get past Tank into the players\' tunnel',
      done: (g) => g.flag('tankMoved'),
      target: { npc: 'tank' },
      hosts: ['mascot', 'referee'],
      hints: [
        'Tank takes orders from officials... but he also loves a good dance.',
        'Ref Whistlewood can show a red card (F). Rocco the mascot can hype-dance (F).',
        'Possess the ref and press F facing Tank. Or possess Rocco and dance next to Tank.',
      ],
    },
    {
      text: 'Grab the "match ball" on the centre spot',
      done: (g) => g.flag('part'),
      target: { obj: 'part' },
      hints: ['Down the tunnel and onto the pitch!', 'The part is on the centre spot.', 'Run to the middle of the pitch.'],
    },
  ],
  checkpoints: [
    { step: 0, pos: [0, -20, 0] },
    { step: 1, pos: [0, -12, 0] },
  ],
  solutions: [
    { id: 'mascot', name: 'Pitch Invasion', flag: 'sol:mascot', teaser: 'Even the toughest steward can\'t resist a feathery dance...' },
    { id: 'ref', name: 'Sent Off!', flag: 'sol:ref', teaser: 'Rules are rules. Someone carries a red card...' },
  ],
  secretHint: 'The crowd is bored. Blow the kick-off whistle, then give them a reason to do the wave.',
  rules(g) {
    if (g.flag('tankMoved') && !g.flag('sol:mascot') && !g.flag('sol:ref')) g.setFlag(g.hostKind === 'referee' ? 'sol:ref' : 'sol:mascot');
  },
  onFlag(g, name) {
    if (name === 'tankMoved') g.hud.toast('Tank leaves the tunnel!', 'mint', 2.5);
    if (name === 'kickoff') g.hud.toast('KICK-OFF! The crowd roars!', 'mint', 2.5);
    if (name === 'wave') g.hud.toast('The whole stadium does the wave!', 'mint', 2.5);
  },
};
