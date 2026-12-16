import * as THREE from 'three';
import type { LevelDef } from './types';
import { MOODS, V, checker, named, person, P } from './common';
import { Door, Postcard } from '../gameplay/Objects';
import { Pickup, Spot } from '../gameplay/Objects2';

/**
 * Level 6 — Lights, Camera, Abduction! Diva Starla Sparkle is using the part as
 * the "Crystal of Zorga" prop and will not let go of it.
 * Route A: possess Vera the director and yell "CUT! Take five!" from her chair.
 * Route B: possess Dash the stuntman and botch the big stunt: the castle set
 *          collapses and Starla drops everything.
 * Secret: Velvet Vox sings the big musical number on the backlot stage.
 */
named({
  starla: {
    name: 'Starla Sparkle',
    voice: 1.3,
    spec: person({
      torso: { bottom: 0.34, mid: 0.26, top: 0.3, h: 0.64, depth: 0.78, color: '#c890ff', color2: '#ffe27a', pattern: 'dots' },
      head: { r: 0.27, skin: P.skinLight },
      legs: { len: 0.48, w: 0.07, color: '#c890ff', shoe: '#ffe27a', shoeSize: 0.85 },
      arms: { len: 0.5, w: 0.07, sleeve: '#c890ff', hand: P.skinLight },
      eyes: { size: 0.075, spacing: 0.36, lashes: true },
      hair: { type: 'beehive', color: '#ffe27a' },
      extras: ['gown', 'sunglasses'],
      extraColor: '#c890ff',
      gait: 'march',
    }),
  },
});

const STAGE = { x0: -11, x1: 11, z0: 2, z1: 22 };
const LIGHTS = [
  { x: 0, y: 6, z: 13, color: '#fff0d0', intensity: 26, distance: 22 },
  { x: -6, y: 5, z: 8, color: '#ffd8a0', intensity: 12, distance: 14 },
  { x: 7, y: 5, z: 10, color: '#d8e8ff', intensity: 12, distance: 14 },
  { x: 0, y: 5, z: 4, color: '#ffe8c8', intensity: 10, distance: 12 },
];
/** Backdrop collapse animation state (driven from rules). */
const SET: { backdrop: THREE.Object3D | null; t: number; prop: THREE.Object3D | null } = { backdrop: null, t: -1, prop: null };
const tmpH = new THREE.Vector3();

export const L06: LevelDef = {
  id: 'L6',
  num: 6,
  name: 'Lights, Camera, Abduction!',
  tagline: 'Fizzwick Film Studios',
  story: 'Diva Starla Sparkle is shooting "Queen Zorga" and her magic crystal prop is Glim\'s saucer part. She will NOT let go of it. Time for some movie magic.',
  color: '#c890ff',
  map: [50, 30],
  music: 'mall',
  amb: 'mall',
  mood: { ...MOODS.golden, lights: LIGHTS },
  bounds: [-24, 24, -22, 24],
  spawn: [0, -19, 0],
  hosts: ['director', 'stuntman', 'singer'],
  showcase: { pos: [18, 12, -16], look: [0, 2, 6] },
  ground: (x, z) => {
    if (x > STAGE.x0 && x < STAGE.x1 && z > STAGE.z0 && z < STAGE.z1) return checker(x, z) ? '#7a6e88' : '#706480';
    if (Math.abs(x) < 3 || Math.abs(z + 8) < 2.5) return checker(x, z) ? '#b8b0a8' : '#aca49c';
    return checker(x, z) ? '#d8cfc4' : '#cec5ba';
  },
  build(ctx) {
    const { k, props, col, signs, g } = ctx;
    const w = k.world;

    // ---- lot wall + gate
    const wall = (x0: number, z0: number, x1: number, z1: number) => props.wall(x0, z0, x1, z1, 3.2, '#e8dcc8', 0.5, '#c890ff');
    wall(-24, -22, -3, -22);
    wall(3, -22, 24, -22);
    wall(-24, -22, -24, 24);
    wall(24, -22, 24, 24);
    wall(-24, 24, 24, 24);
    signs.add('FIZZWICK FILM STUDIOS', 0, 4.6, -22.3, 5.2, Math.PI, { bg: '#2a2238', fg: '#ffe27a', border: '#c890ff', sub: 'Where dreams come to get rewritten' });
    for (const s of [-1, 1]) {
      w.block(s * 3.3, 0, -22, 0.9, 4, 0.9, '#c890ff');
      col.box(s * 3.3, 0, -22, 0.9, 4, 0.9);
    }
    w.block(0, 4, -22, 7.5, 0.4, 0.9, '#c890ff');

    // ---- the sound stage (crew-only door)
    const sw = (x0: number, z0: number, x1: number, z1: number) => props.wall(x0, z0, x1, z1, 7, '#8a8fa8', 0.5, '#2a2238');
    sw(STAGE.x0, STAGE.z0, -1.3, STAGE.z0);
    sw(1.3, STAGE.z0, STAGE.x1, STAGE.z0);
    sw(STAGE.x0, STAGE.z0, STAGE.x0, STAGE.z1);
    sw(STAGE.x1, STAGE.z0, STAGE.x1, STAGE.z1);
    sw(STAGE.x0, STAGE.z1, STAGE.x1, STAGE.z1);
    w.block(0, 3.0, STAGE.z0, 2.6, 4.0, 0.5, '#8a8fa8');
    signs.add('SOUND STAGE 1', 0, 5.6, STAGE.z0 - 0.3, 3.2, Math.PI, { bg: '#2a2238', fg: '#fff', border: '#e2473f' });
    k.glow.sphere(2.2, 4.4, STAGE.z0 - 0.4, 0.28, '#e2473f', 8, 6);
    signs.add('ON AIR', 2.2, 3.7, STAGE.z0 - 0.3, 1.0, Math.PI, { bg: '#e2473f', fg: '#fff', shape: 'rect' });
    ctx.add(new Door('stage', 'L6', V(0, 0, STAGE.z0), 2.4, 3.0, 'x', { type: 'host', hosts: ['director', 'stuntman'], verb: 'Swipe crew badge', hint: 'CREW ONLY · badge required' }, 'slide', 'Stage door', g));

    // ---- inside: the castle set
    w.block(0, 0, 17, 14, 0.6, 5, '#5a4a6a');
    col.box(0, 0, 17, 14, 0.6, 5);
    for (let i = 0; i < 3; i += 1) w.block(0, i * 0.2, 14.3 + i * 0.12, 3, 0.2, 0.4, '#6a5a7a');
    const backdrop = new THREE.Group();
    {
      const bMat = new THREE.MeshStandardMaterial({ color: '#9a8ab8', roughness: 0.9, flatShading: true });
      const dMat = new THREE.MeshStandardMaterial({ color: '#6a5a8a', roughness: 0.9, flatShading: true });
      const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number) => {
        const me = new THREE.Mesh(geo, m);
        me.position.set(x, y, 0);
        me.castShadow = true;
        backdrop.add(me);
      };
      add(new THREE.BoxGeometry(12, 5, 0.2), bMat, 0, 2.5);
      for (let i = -2; i <= 2; i += 1) add(new THREE.BoxGeometry(1.2, 1, 0.2), bMat, i * 2.4, 5.5);
      for (const s of [-1, 1]) {
        add(new THREE.CylinderGeometry(1.1, 1.1, 7, 8), bMat, s * 5.4, 3.5);
        add(new THREE.ConeGeometry(1.4, 2.2, 8), new THREE.MeshStandardMaterial({ color: '#e2473f', flatShading: true }), s * 5.4, 8.1);
      }
      add(new THREE.BoxGeometry(2.2, 3, 0.25), dMat, 0, 1.5);
    }
    backdrop.position.set(0, 0.6, 19.6);
    g.addToLevel(backdrop);
    SET.backdrop = backdrop;
    SET.t = -1;
    col.box(0, 0, 19.6, 12, 7, 0.4);
    // Starla's prop "crystal" follows her hand until dropped.
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), new THREE.MeshBasicMaterial({ color: '#9ff0cf', toneMapped: false }));
    crystal.scale.set(1.8, 2.6, 1.8);
    g.addToLevel(crystal);
    SET.prop = crystal;
    // Prop table where the crystal lands.
    w.block(4.5, 0.6, 15.6, 1.6, 0.9, 0.9, '#7a5236');
    col.box(4.5, 0.6, 15.6, 1.6, 0.9, 0.9);
    ctx.add(new Pickup('part', 'L6', V(4.5, 2.1, 15.6), 'part', g, { until: 'propFree' }));
    // Cameras, lights, director's chair.
    for (const [x, z, ry] of [[-3, 9, 0.3], [3.5, 8.5, -0.2]]) {
      k.metal.cyl(x, 0, z, 0.1, 0.4, 1.4, '#2a2238', 6);
      w.block(x, 1.4, z, 0.7, 0.6, 1.1, '#2a2238', ry);
      w.cyl(x + Math.sin(ry) * 0.6, 1.4, z + Math.cos(ry) * 0.6, 0.22, 0.22, 0.3, '#4a4a5a', 8, { rx: Math.PI / 2, ry, y: 1.7 });
      col.box(x, 0, z, 0.9, 2, 0.9);
    }
    for (const [x, z] of [[-8, 11], [8.5, 9], [-8, 18]]) {
      k.metal.cyl(x, 0, z, 0.06, 0.06, 4.2, '#2a2238', 5);
      k.glow.sphere(x, 4.3, z, 0.4, '#fff4d0', 8, 6);
    }
    const chair = { x: -5, z: 7 };
    w.block(chair.x, 0, chair.z, 0.9, 0.7, 0.8, '#2a2238');
    w.block(chair.x, 0.7, chair.z + 0.38, 0.9, 0.7, 0.08, '#e2473f');
    signs.add('VERA', chair.x, 1.15, chair.z + 0.44, 0.7, 0, { bg: '#e2473f', fg: '#fff', shape: 'rect' });
    w.cone(chair.x + 0.7, 0.8, chair.z, 0.2, 0.5, '#ffe27a', 8, { rz: Math.PI / 2 });
    col.box(chair.x, 0, chair.z, 0.9, 0.8, 0.9);
    ctx.add(
      new Spot('megaphone', 'L6', V(chair.x + 1.1, 0, chair.z - 0.6), {
        hosts: ['director'],
        verb: 'CUT! Take five, everybody!',
        info: 'The director\'s megaphone. Only the director gets to yell "CUT!"',
        enabled: (gg) => !gg.flag('propFree'),
        dur: 1.0,
        pose: 'proclaim',
        flag: 'takeFive',
        markerY: 1.6,
        use: (gg) => {
          gg.audio.play('clap', { pos: V(chair.x, 1, chair.z) });
          gg.audio.play('proclaim', { pos: V(chair.x, 1, chair.z), pitch: 1.2 });
          gg.say(gg.controlled, 'CUT! That\'s lunch! Take FIVE!', true);
          gg.setFlag('propFree');
        },
      }, g),
    );
    // Stunt tower + ramp toward the castle.
    const tw = { x: 8, z: 7 };
    for (const [dx, dz] of [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]]) k.metal.cyl(tw.x + dx, 0, tw.z + dz, 0.06, 0.06, 3.4, '#ffe27a', 5);
    w.block(tw.x, 3.2, tw.z, 2, 0.2, 2, '#2a2238');
    w.block(tw.x - 2.2, 0, tw.z + 4.4, 2.8, 0.5, 3.6, '#4a8fe0');
    signs.add('STUNT CREW ONLY', tw.x, 2.2, tw.z - 1.0, 1.8, Math.PI, { bg: '#ffe27a', fg: '#2a2238', shape: 'banner' });
    col.box(tw.x, 0, tw.z, 2, 3.4, 2);
    ctx.add(
      new Spot('stunt', 'L6', V(tw.x - 0.2, 0, tw.z - 1.6), {
        hosts: ['stuntman'],
        verb: 'Do the big castle stunt!',
        info: 'The stunt tower. Only a professional stunt double would climb that',
        enabled: (gg) => !gg.flag('propFree'),
        dur: 0.9,
        pose: 'cheer',
        flag: 'setCollapsed',
        markerY: 2.0,
        use: (gg) => {
          gg.controlled.place(3.2, 0.6, 16.2, Math.PI);
          gg.cam.snap(gg.controlled.pos);
          gg.say(gg.controlled, 'GERONIMOOO— oh no.', true);
          gg.audio.play('thud', { pos: V(0, 1, 18), pitch: 0.6, volume: 1.2 });
          gg.shake(0.9);
          gg.vfx.burst('puff', 0, 2, 19, { count: 40, color: ['#9a8ab8', '#d8d0e8'], speed: 5, up: 3, life: 1.6 });
          SET.t = 0;
          gg.setFlag('propFree');
        },
      }, g),
    );
    ctx.add(new Postcard('pc-L6-set', 'L6', V(-9.6, 0.6, 20.6), 'Movie Magic', '"The castle is plywood. The dragon is a sock. I am devastated. — Glim"', g));

    // ---- backlot: facades, trailers, catering truck (costume on the roof)
    props.building(-17, -3, 8, 6, 6, '#c8a070', { face: 'e', awning: '#e2473f', windows: true });
    props.building(-17, 8, 8, 6, 7, '#9fc8ff', { face: 'e', windows: true, roof: '#2d3a6b' });
    props.building(17, 14, 8, 8, 6, '#ffd0a0', { face: 'w', awning: '#4f9a5a', windows: true });
    signs.add('WILD WEST (BACK)', -13, 3.6, -3, 2.4, Math.PI / 2, { bg: '#c8a070', fg: '#2a2238', shape: 'rect' });
    for (const [x, z, c] of [[-14, -16, '#fbf7ee'], [-7, -16, '#ffe0f0'], [14, -16, '#fbf7ee']] as [number, number, string][]) {
      w.block(x, 0.4, z, 5, 2.4, 2.6, c);
      w.block(x, 2.8, z, 5.2, 0.2, 2.8, '#c8c0b8');
      for (const s of [-1, 1]) w.cyl(x + s * 1.6, 0, z + 1.35, 0.4, 0.4, 0.3, '#2a2238', 8, { rx: Math.PI / 2, y: 0.4 });
      col.box(x, 0, z, 5, 2.8, 2.6);
    }
    signs.add('★ STARLA ★', -7, 2.2, -14.6, 1.6, 0, { bg: '#c890ff', fg: '#ffe27a', shape: 'rect' });
    const truck = { x: 12, z: -7 };
    w.block(truck.x, 0.5, truck.z, 5.2, 2.1, 2.4, '#ffe27a');
    w.block(truck.x - 3.1, 0.5, truck.z, 1.4, 1.6, 2.4, '#e2473f');
    w.block(truck.x, 1.4, truck.z - 1.25, 3.6, 0.9, 0.05, '#2a2238');
    for (const [dx, dz] of [[-2, -1.25], [2, -1.25], [-2, 1.25], [2, 1.25]]) w.cyl(truck.x + dx, 0, truck.z + dz, 0.45, 0.45, 0.3, '#2a2238', 8, { rx: Math.PI / 2, y: 0.45 });
    col.box(truck.x, 0, truck.z, 5.2, 2.6, 2.4);
    col.box(truck.x - 3.1, 0, truck.z, 1.4, 2.1, 2.4);
    signs.add('CATERING', truck.x, 2.3, truck.z - 1.3, 2, Math.PI, { bg: '#e2473f', fg: '#fff', shape: 'banner' });
    for (const [x, z, h] of [[truck.x + 3.4, truck.z - 0.4, 1.2], [truck.x + 3.4, truck.z + 0.8, 0.6]]) {
      w.block(x, 0, z, 1.1, h, 1.1, '#b07a48');
      col.box(x, 0, z, 1.1, h, 1.1);
    }
    ctx.add(new Pickup('costume-L6', 'L6', V(truck.x + 1.5, 3.3, truck.z), 'costume', g, { costume: 'starlet' }));
    ctx.add(new Postcard('pc-L6-catering', 'L6', V(truck.x - 1, 0.6, truck.z - 2.6), 'Craft Services', '"Free sandwiches! Nobody asked who I was. Showbiz! — Glim"', g));
    for (const [x, z] of [[6, -10], [8, -12], [10, -11.5]]) props.table(x, z, '#fbf7ee', '#e2473f');

    // ---- secret: the musical number stage
    const ms = { x: -15, z: 16 };
    w.cyl(ms.x, 0, ms.z, 3.4, 3.4, 0.45, '#ff8fc0', 12);
    col.box(ms.x, 0, ms.z, 6, 0.45, 6);
    for (let i = 0; i < 10; i += 1) k.glow.sphere(ms.x + Math.sin((i / 10) * Math.PI * 2) * 3.3, 0.55, ms.z + Math.cos((i / 10) * Math.PI * 2) * 3.3, 0.12, '#ffe27a', 5, 4);
    signs.add('MUSICAL NUMBER · TAKE 47', ms.x, 3.2, ms.z + 3.6, 3.0, Math.PI, { bg: '#ff8fc0', fg: '#2a2238', border: '#ffe27a', shape: 'banner' });
    k.metal.cyl(ms.x - 2, 0.45, ms.z + 3, 0.05, 0.05, 2.6, '#2a2238', 5);
    k.metal.cyl(ms.x + 2, 0.45, ms.z + 3, 0.05, 0.05, 2.6, '#2a2238', 5);
    ctx.add(
      new Spot('number', 'L6', V(ms.x, 0.45, ms.z), {
        hosts: ['singer'],
        verb: 'Sing the big musical number!',
        info: 'An empty spotlight. This number needs a REAL singer',
        dur: 2.2,
        pose: 'sing',
        flag: 'bigNumber',
        markerY: 2.2,
        use: (gg) => {
          gg.audio.play('cheer', { pos: V(ms.x, 1, ms.z) });
          gg.vfx.burst('confetti', ms.x, 3, ms.z, { count: 60, color: ['#ff8fc0', '#ffe27a', '#c890ff', '#fff'], speed: 4, up: 4, gravity: 3, life: 2.4 });
          gg.say(gg.controlled, 'Thank you! I\'ll be here all week!', true);
        },
      }, g),
    );
    ctx.add(new Pickup('star-L6', 'L6', V(ms.x, 2.0, ms.z - 1.6), 'star', g, { until: 'bigNumber' }));
    ctx.add(new Postcard('pc-L6-musical', 'L6', V(ms.x + 4.2, 0.6, ms.z - 3.6), 'Take 47', '"They have been filming this song since Tuesday. — Glim"', g));

    for (const [x, z] of [[-20, -10], [20, 0], [-20, 20], [20, 20], [5, -18]]) props.tree(x, z, 1.0, Math.abs(x) % 3);
    for (const [x, z] of [[-4, -12], [4, -12], [-4, -2], [4, -2]]) props.lamp(x, z, 3.6, '#2a2238');

    // ---- NPCs
    const S = ctx.spawns;
    S.push({ id: 'vera', type: 'host', host: 'director', area: 'L6', x: 9, z: -11, yaw: 0, mode: 'wander', radius: 2.5, personality: 'cheerful' });
    S.push({ id: 'dash', type: 'host', host: 'stuntman', area: 'L6', x: -12, z: -12, yaw: Math.PI / 2, mode: 'wander', radius: 2.5, personality: 'cheerful' });
    S.push({ id: 'velvet', type: 'host', host: 'singer', area: 'L6', x: -8, z: 5, yaw: 0, mode: 'wander', radius: 3, personality: 'cheerful' });
    S.push({
      id: 'starla',
      type: 'named',
      named: 'starla',
      area: 'L6',
      x: 0,
      y: 0.6,
      z: 16.6,
      yaw: Math.PI,
      mode: 'post',
      personality: 'guard',
      relocate: { flag: 'propFree', to: [-7, -13.2], mode: 'idle', yaw: 0 },
      guard: {
        blocker: [0, 18.6, 1, 0.4],
        weak: [],
        info: 'Starla clutches the "Crystal of Zorga". "Nobody touches my crystal, darling!"',
        refuse: { block: 'Darling, NO.', distract: 'I only perform for the camera.', lure: 'I do not FOLLOW. I am FOLLOWED.', scare: 'I have seen scarier reviews.' },
      },
    });
    const civ: [string, number, number, 'wander' | 'idle' | 'sit'][] = [
      ['artsy', -2, 11, 'idle'], ['tourist', 6, 12, 'idle'], ['commuter', 2, -6, 'wander'], ['fan', -6, -8, 'wander'], ['shopper', 15, -3, 'wander'], ['artsy', -12, 12, 'idle'], ['kid', 6, -14, 'wander'],
    ];
    civ.forEach(([c, x, z, m], i) => S.push({ id: `c${i}`, type: 'civilian', civ: c as 'kid', area: 'L6', x, z, mode: m, radius: 3, personality: i % 2 ? 'cheerful' : 'kid' }));
    for (const [x, y, z] of [[0, 0.8, -16], [0, 0.8, -10], [0, 0.8, -4], [0, 0.8, 4], [-5, 0.8, 10], [8, 3.8, 7], [12, 3.0, -7], [-15, 1.3, 16], [-17, 0.8, 2], [17, 0.8, 4], [-10, 0.8, -8], [10, 0.8, -3]]) ctx.bit(x, y, z);
  },
  steps: [
    {
      text: 'Get onto the sound stage',
      done: (g) => g.flag('door:stage'),
      target: { obj: 'stage' },
      hosts: ['director', 'stuntman'],
      hints: ['The stage door is crew only.', 'Vera the director and Dash the stuntman both have crew badges.', 'Possess Vera or Dash and press F at the stage door.'],
    },
    {
      text: 'Make Starla let go of the crystal',
      done: (g) => g.flag('propFree'),
      target: { npc: 'starla' },
      hosts: ['director', 'stuntman'],
      hints: [
        'Starla only stops when the director says so... or when disaster strikes.',
        'The director\'s chair has a megaphone. The stunt tower is pointed right at the castle set.',
        'As Vera, press F at the megaphone by her chair. As Dash, press F at the stunt tower.',
      ],
    },
    {
      text: 'Grab the crystal from the prop table',
      done: (g) => g.flag('part'),
      target: { obj: 'part' },
      hints: ['Starla left it on the prop table.', 'It\'s the glowing thing on the table by the stage.', 'Walk into it!'],
    },
  ],
  checkpoints: [
    { step: 0, pos: [0, -19, 0] },
    { step: 1, pos: [0, 4, 0] },
  ],
  solutions: [
    { id: 'cut', name: 'That\'s a Wrap!', flag: 'sol:cut', teaser: 'Only one person on set can say "Cut"...' },
    { id: 'stunt', name: 'Bring the House Down', flag: 'sol:stunt', teaser: 'That castle looks awfully flimsy...' },
  ],
  secretHint: 'The musical number on the backlot has been waiting 47 takes for a real voice.',
  rules(g, dt) {
    if (SET.backdrop && SET.t >= 0 && SET.t < 1) {
      SET.t = Math.min(1, SET.t + dt / 1.1);
      const e = SET.t * SET.t;
      SET.backdrop.rotation.x = e * 1.25;
      SET.backdrop.position.y = 0.6 - e * 0.3;
    }
    if (SET.prop) {
      if (!g.flag('propFree')) {
        const n = g.npcById.get('starla');
        if (n) {
          n.ch.model.handWorld(tmpH);
          SET.prop.position.set(tmpH.x, tmpH.y + 0.25, tmpH.z);
          SET.prop.rotation.y += dt * 2;
        }
      } else SET.prop.visible = false;
    }
  },
  onFlag(g, name) {
    if (name === 'door:stage') g.hud.toast('Quiet on set!', 'mint', 2);
    if (name === 'propFree') {
      const n = g.npcById.get('starla');
      if (n) g.say(n.ch, g.flag('setCollapsed') ? 'MY CASTLE! I need my trailer. NOW!' : 'Finally! Somebody get me a smoothie!');
      g.hud.toast('Starla drops the crystal on the prop table!', 'mint', 2.5);
      if (!g.flag('sol:cut') && !g.flag('sol:stunt')) g.setFlag(g.flag('setCollapsed') ? 'sol:stunt' : 'sol:cut');
    }
  },
};
