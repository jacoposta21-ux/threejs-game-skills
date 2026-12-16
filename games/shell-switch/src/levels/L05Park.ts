import * as THREE from 'three';
import type { LevelDef } from './types';
import { MOODS, V, grass, named, person, water, P } from './common';
import { Postcard } from '../gameplay/Objects';
import { Pickup, Spot } from '../gameplay/Objects2';

/**
 * Level 5 — Park Panic. The part crashed into the nest at the top of the Old Oak.
 * Route A: possess Gregory the pigeon and flutter up branch by branch.
 * Route B: Fern the gardener hoses Keeper Hazel off the flowerbed, then waters
 *          the magic seedling: a beanstalk vine grows and anyone can climb it.
 * Secret: Biscotto the dog sniffs out the keeper's buried tin (dig spot).
 */
named({
  hazel: {
    name: 'Keeper Hazel',
    voice: 0.95,
    spec: person({
      torso: { bottom: 0.36, mid: 0.34, top: 0.32, h: 0.6, depth: 0.82, color: '#4f9a5a' },
      head: { r: 0.27, skin: P.skinTan },
      legs: { len: 0.45, w: 0.08, color: '#6a4a2a', shoe: '#3a2418', shoeSize: 1.1 },
      arms: { len: 0.5, w: 0.08, sleeve: '#4f9a5a', hand: P.skinTan },
      hair: { type: 'bob', color: '#a8703a' },
      hat: { type: 'sunhat', color: '#d8b878', color2: '#4f9a5a' },
      extras: ['badge'],
      extraColor: '#ffe27a',
      held: 'clipboard',
      gait: 'march',
    }),
  },
});

const OAK = { x: 0, z: 12 };
/** Branch platforms spiralling up the oak: [x, y, z, w, d]. */
const BRANCHES: [number, number, number, number, number][] = [
  [2.4, 2.7, 10.4, 2.4, 1.8],
  [-2.4, 5.2, 9.9, 2.4, 1.8],
  [-3.1, 7.7, 13.6, 2.0, 2.2],
];
const NEST_Y = 10.2;
const BED = { x: 0, z: 9.2 };
/** Beanstalk growth animation state (driven from rules). */
const VINE: { mesh: THREE.Object3D | null; t: number } = { mesh: null, t: -1 };

export const L05: LevelDef = {
  id: 'L5',
  num: 5,
  name: 'Park Panic',
  tagline: 'Fizzwick Gardens',
  story: 'The part crashed into the nest at the very top of the Old Oak. Only birds go up there... and Keeper Hazel guards the flowerbeds like a hawk.',
  color: '#8fd17a',
  map: [22, 40],
  music: 'hub',
  amb: 'hub',
  mood: MOODS.morning,
  bounds: [-24, 24, -21, 23],
  spawn: [0, -18.5, 0],
  hosts: ['pigeon', 'gardener', 'dog'],
  showcase: { pos: [18, 14, -14], look: [0, 5, 8] },
  ground: (x, z) => {
    if (Math.hypot(x - OAK.x, z - OAK.z) < 4.2) return (Math.floor(x * 2) + Math.floor(z * 2)) & 1 ? '#7a5a3a' : '#6e5034';
    if (Math.abs(x) < 1.8 && z < 7) return (Math.floor(z) & 1) ? '#e8d4a8' : '#dcc89c';
    if (Math.abs(z + 2) < 1.6 && Math.abs(x) < 20) return (Math.floor(x) & 1) ? '#e8d4a8' : '#dcc89c';
    if (x > 9 && z > 4 && x < 21 && z < 20) return (Math.floor(x) + Math.floor(z)) & 1 ? '#a8c870' : '#9cbc66';
    return grass(x, z);
  },
  build(ctx) {
    const { k, props, col, signs, g } = ctx;
    const w = k.world;

    // ---- park railings + gate
    props.fence(-24, -21, -3, -21, '#2a2238', 1.2);
    props.fence(3, -21, 24, -21, '#2a2238', 1.2);
    props.fence(-24, -21, -24, 23, '#2a2238', 1.2);
    props.fence(24, -21, 24, 23, '#2a2238', 1.2);
    props.fence(-24, 23, 24, 23, '#2a2238', 1.2);
    for (const s of [-1, 1]) {
      w.block(s * 3.2, 0, -21, 0.7, 3.2, 0.7, '#8a8fa8');
      w.sphere(s * 3.2, 3.5, -21, 0.42, '#4f9a5a', 8, 6);
      col.box(s * 3.2, 0, -21, 0.7, 3.2, 0.7);
    }
    signs.add('FIZZWICK GARDENS', 0, 3.6, -21.3, 4.4, Math.PI, { bg: '#4f9a5a', fg: '#fbf7ee', border: '#2a2238', sub: 'Please do not feed the oak' });

    // ---- the Old Oak: trunk, branch platforms, nest, canopy
    w.cyl(OAK.x, 0, OAK.z, 1.0, 1.5, NEST_Y, '#7a5236', 9);
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      w.cyl(OAK.x + Math.sin(a) * 1.4, 0, OAK.z + Math.cos(a) * 1.4, 0.15, 0.5, 0.9, '#6a4630', 5, { rz: Math.cos(a) * 0.5, rx: -Math.sin(a) * 0.5 });
    }
    col.box(OAK.x, 0, OAK.z, 2.2, NEST_Y, 2.2);
    for (const [x, y, z, bw, bd] of BRANCHES) {
      const dx = x - OAK.x;
      const dz = z - OAK.z;
      const ry = Math.atan2(dx, dz);
      w.add(new THREE.CylinderGeometry(0.22, 0.36, Math.hypot(dx, dz) + 0.6, 6), '#7a5236', { x: OAK.x + dx * 0.5, y: y - 0.25, z: OAK.z + dz * 0.5, rx: Math.PI / 2, ry, sy: 1 });
      w.block(x, y - 0.3, z, bw, 0.3, bd, '#8a6040');
      w.sphere(x + Math.sign(dx) * 0.6, y + 0.6, z + Math.sign(dz) * 0.4, 0.8, '#5aa860', 7, 5, { sy: 0.6 });
      col.addStatic({ minX: x - bw / 2, maxX: x + bw / 2, minY: y - 0.3, maxY: y, minZ: z - bd / 2, maxZ: z + bd / 2, enabled: true, pass: 'none' });
    }
    w.block(OAK.x, NEST_Y - 0.3, OAK.z, 3.6, 0.3, 3.6, '#8a6040');
    col.addStatic({ minX: OAK.x - 1.8, maxX: OAK.x + 1.8, minY: NEST_Y - 0.3, maxY: NEST_Y, minZ: OAK.z - 1.8, maxZ: OAK.z + 1.8, enabled: true, pass: 'none' });
    w.add(new THREE.TorusGeometry(1.0, 0.35, 5, 12), '#b08850', { x: OAK.x, y: NEST_Y + 0.15, z: OAK.z, rx: Math.PI / 2 });
    for (let i = 0; i < 3; i += 1) w.sphere(OAK.x - 0.4 + i * 0.4, NEST_Y + 0.2, OAK.z + 0.3 - (i % 2) * 0.5, 0.16, '#a8d8f0', 6, 4, { sy: 1.25 });
    for (const [dx, dy, dz, r] of [[0, 13.4, 0, 3.6], [2.6, 12.2, 1.4, 2.6], [-2.6, 12.4, -1.2, 2.8], [1.2, 12, -2.6, 2.4], [-1.6, 11.8, 2.4, 2.4]]) {
      w.sphere(OAK.x + dx, dy, OAK.z + dz, r, dx > 0 ? '#5aa860' : '#4f9a5a', 9, 7, { sy: 0.72 });
    }
    ctx.add(new Pickup('part', 'L5', V(OAK.x + 0.9, NEST_Y + 1.0, OAK.z - 0.9), 'part', g));
    signs.add('THE OLD OAK · 400 YEARS', OAK.x, 1.9, OAK.z - 1.62, 2.4, Math.PI, { bg: '#6a4630', fg: '#ffe27a', shape: 'rect' });

    // ---- the flowerbed + magic seedling + beanstalk vine
    w.block(BED.x, 0, BED.z, 4.4, 0.25, 1.6, '#6e5034');
    props.flowers(BED.x - 1.6, BED.z, 1.0, 1.2, 3);
    props.flowers(BED.x + 1.6, BED.z, 1.0, 1.2, 5);
    w.cyl(BED.x, 0.25, BED.z, 0.05, 0.06, 0.45, '#4f9a5a', 4);
    w.sphere(BED.x - 0.12, 0.7, BED.z, 0.12, '#8fd17a', 5, 4, { sx: 1.6, sy: 0.5 });
    w.sphere(BED.x + 0.12, 0.62, BED.z, 0.1, '#8fd17a', 5, 4, { sx: 1.6, sy: 0.5 });
    signs.add('MAGIC BEAN · DO NOT WATER', BED.x, 0.9, BED.z - 0.85, 1.9, Math.PI, { bg: '#fbf7ee', fg: '#4f9a5a', shape: 'rect' });
    // The vine (hidden until it grows).
    const vineGeo = new THREE.BufferGeometry();
    {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 40; i += 1) {
        const t = i / 40;
        const a = t * Math.PI * 3.2;
        pts.push(new THREE.Vector3(Math.sin(a) * 1.3 * (1 - t * 0.3), t * (NEST_Y + 0.4), -1.2 - Math.cos(a) * 0.3 - (1 - t) * 0.6));
      }
      const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.16, 5);
      vineGeo.copy(tube);
    }
    const vine = new THREE.Group();
    const vineMat = new THREE.MeshStandardMaterial({ color: '#4fb06a', roughness: 0.7, flatShading: true });
    vine.add(new THREE.Mesh(vineGeo, vineMat));
    const leafMat = new THREE.MeshStandardMaterial({ color: '#8fd17a', roughness: 0.6, flatShading: true });
    for (let i = 0; i < 16; i += 1) {
      const t = (i + 0.5) / 16;
      const a = t * Math.PI * 3.2;
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.32, 5, 3), leafMat);
      leaf.scale.set(1.4, 0.3, 0.8);
      leaf.position.set(Math.sin(a) * 1.4, t * NEST_Y, -1.3 - Math.cos(a) * 0.3 - (1 - t) * 0.6);
      leaf.rotation.y = a;
      vine.add(leaf);
    }
    vine.position.set(OAK.x, 0, OAK.z);
    vine.scale.set(1, 0.001, 1);
    vine.visible = false;
    g.addToLevel(vine);
    VINE.mesh = vine;
    VINE.t = -1;
    ctx.add(
      new Spot('seedling', 'L5', V(BED.x, 0, BED.z - 1.3), {
        hosts: ['gardener'],
        verb: 'Water the magic seedling',
        info: 'A magic bean seedling. It looks very, very thirsty',
        enabled: (gg) => gg.flag('hazelMoved'),
        disabledInfo: '"KEEP OFF MY FLOWERBEDS!" Keeper Hazel won\'t let you near',
        dur: 1.2,
        pose: 'point',
        flag: 'vineGrown',
        markerY: 1.2,
        use: (gg) => {
          vine.visible = true;
          VINE.t = 0;
          gg.audio.play('chime', { pos: V(OAK.x, 1, OAK.z), pitch: 0.6 });
          gg.shake(0.35);
          gg.vfx.burst('confetti', BED.x, 1, BED.z, { count: 30, color: ['#8fd17a', '#4fb06a', '#ffe27a'], speed: 3, up: 5, gravity: 4, life: 1.6 });
        },
      }, g),
    );
    ctx.add(
      new Spot('vine', 'L5', V(OAK.x, 0, OAK.z - 2.4), {
        hosts: 'any',
        verb: 'Climb the beanstalk',
        enabled: (gg) => gg.flag('vineGrown'),
        disabledInfo: 'Too high to climb. If only something grew here...',
        dur: 1.1,
        pose: 'lift',
        flag: 'climbedVine',
        repeat: true,
        range: 1.9,
        markerY: 2.2,
        use: (gg) => {
          gg.controlled.place(OAK.x - 0.6, NEST_Y + 0.05, OAK.z - 0.8, 0);
          gg.cam.snap(gg.controlled.pos);
        },
      }, g),
    );

    // ---- pond with ducks, bridge-free stepping stones
    const pond = { x: -13, z: 9 };
    water(ctx, new THREE.CircleGeometry(4.6, 24).rotateX(-Math.PI / 2), pond.x, 0.12, pond.z);
    for (let i = 0; i < 20; i += 1) {
      const a = (i / 20) * Math.PI * 2;
      w.sphere(pond.x + Math.sin(a) * 4.8, 0.1, pond.z + Math.cos(a) * 4.8, 0.45, i % 3 ? '#a8a49c' : '#8a8680', 6, 4, { sy: 0.5 });
    }
    col.box(pond.x, 0, pond.z, 8.4, 0.6, 8.4, 'none');
    for (const [dx, dz, ry] of [[-1.4, 0.6, 0.4], [1.6, -1.2, 2.1], [0.4, 2.2, -1]]) {
      w.block(pond.x + dx, 0.1, pond.z + dz, 0.5, 0.25, 0.35, '#ffe27a', ry);
      w.sphere(pond.x + dx + Math.sin(ry) * 0.22, 0.42, pond.z + dz + Math.cos(ry) * 0.22, 0.14, '#ffe27a', 5, 4);
    }
    ctx.add(new Postcard('pc-L5-pond', 'L5', V(pond.x + 5.6, 0.6, pond.z - 2.8), 'Duck Pond', '"The ducks here judge you. Silently. Constantly. — Glim"', g));

    // ---- bandstand (west) with the secret dig mound behind it
    const bs = { x: -13, z: -8 };
    w.cyl(bs.x, 0, bs.z, 3.4, 3.6, 0.5, '#fbf7ee', 8);
    col.box(bs.x, 0, bs.z, 6.4, 0.5, 6.4);
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      k.metal.cyl(bs.x + Math.sin(a) * 3.0, 0.5, bs.z + Math.cos(a) * 3.0, 0.1, 0.1, 2.8, '#fbf7ee', 6);
      col.box(bs.x + Math.sin(a) * 3.0, 0.5, bs.z + Math.cos(a) * 3.0, 0.3, 2.8, 0.3);
    }
    w.cone(bs.x, 3.3, bs.z, 3.9, 1.8, '#e2473f', 8, { ry: Math.PI / 8 });
    w.sphere(bs.x, 5.2, bs.z, 0.25, '#ffe27a', 6, 4);
    signs.add('BANDSTAND', bs.x, 3.1, bs.z - 3.4, 1.6, Math.PI, { bg: '#e2473f', fg: '#fff', shape: 'banner' });
    const dig = { x: bs.x - 2.4, z: bs.z + 5.4 };
    w.sphere(dig.x, 0, dig.z, 0.9, '#7a5a3a', 7, 4, { sy: 0.35 });
    ctx.add(
      new Spot('dig-tin', 'L5', V(dig.x, 0, dig.z), {
        hosts: ['dog'],
        verb: 'Dig here!',
        info: 'A suspicious mound of earth. Someone buried something.',
        dur: 1.4,
        pose: 'point',
        flag: 'dugTin',
        markerY: 1.0,
        range: 1.6,
        use: (gg) => {
          gg.vfx.burst('puff', dig.x, 0.4, dig.z, { count: 20, color: ['#7a5a3a', '#a8703a'], speed: 3, up: 3, gravity: 6 });
          gg.audio.play('thud', { pos: V(dig.x, 0, dig.z), pitch: 1.3 });
        },
      }, g),
    );
    ctx.add(new Pickup('star-L5', 'L5', V(dig.x, 0.9, dig.z), 'star', g, { until: 'dugTin' }));

    // ---- dog park (east)
    props.fence(10, 5, 21, 5, '#c8a070', 1.0);
    props.fence(10, 19, 21, 19, '#c8a070', 1.0);
    props.fence(21, 5, 21, 19, '#c8a070', 1.0);
    props.fence(10, 5, 10, 10.5, '#c8a070', 1.0);
    props.fence(10, 13.5, 10, 19, '#c8a070', 1.0);
    signs.add('DOG PARK', 10, 1.9, 12, 1.6, -Math.PI / 2, { bg: '#c8a070', fg: '#2a2238', shape: 'rect' });
    for (const [x, z] of [[14, 9], [17, 14], [13, 16]]) {
      w.cyl(x, 0, z, 0.35, 0.4, 0.5, '#e2473f', 8);
      w.sphere(x, 0.75, z, 0.3, '#ffe27a', 6, 4);
    }
    w.add(new THREE.TorusGeometry(0.8, 0.12, 5, 12), '#4a8fe0', { x: 18.5, y: 1.0, z: 8.5 });
    k.metal.cyl(17.7, 0, 8.5, 0.05, 0.05, 1.0, '#8a8fa8', 4);
    k.metal.cyl(19.3, 0, 8.5, 0.05, 0.05, 1.0, '#8a8fa8', 4);
    ctx.add(new Postcard('pc-L5-dogs', 'L5', V(19.5, 0.6, 17.5), 'Good Boys Only', '"Every dog here is a good boy. I checked. — Glim"', g));

    // ---- hedge maze (south-east) hiding the costume
    const mz = { x: 15, z: -12 };
    const hedgeC = '#4f9a5a';
    const hw = (x0: number, z0: number, x1: number, z1: number) => {
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      const lw = Math.max(Math.abs(x1 - x0), 0.9);
      const ld = Math.max(Math.abs(z1 - z0), 0.9);
      w.block(mz.x + cx, 0, mz.z + cz, lw, 1.9, ld, hedgeC);
      col.box(mz.x + cx, 0, mz.z + cz, lw, 1.9, ld);
    };
    hw(-5, -5, 5, -5);
    hw(-5, 5, -1.2, 5);
    hw(1.2, 5, 5, 5);
    hw(-5, -5, -5, 5);
    hw(5, -5, 5, 5);
    hw(-3, 2.6, 3, 2.6);
    hw(-3, -2.6, -3, 2.6);
    hw(3, -2.6, 3, 1.2);
    hw(-1, -2.6, 3, -2.6);
    hw(-1, -2.6, -1, 0.6);
    ctx.add(new Pickup('costume-L5', 'L5', V(mz.x + 1, 0.7, mz.z - 0.6), 'costume', g, { costume: 'sprout' }));
    signs.add('MAZE', mz.x, 2.4, mz.z + 5.5, 1.2, 0, { bg: hedgeC, fg: '#fff', shape: 'banner' });
    ctx.add(new Postcard('pc-L5-maze', 'L5', V(mz.x - 6.2, 0.6, mz.z + 6), 'A-Maze-Ing', '"I got lost in here for 20 minutes. It has 9 walls. — Glim"', g));

    // ---- ice cream kiosk, benches, trees, lamps
    w.block(-6, 0, -14, 2.6, 2.0, 1.8, '#fbf7ee');
    w.block(-6, 2.0, -14, 3.0, 0.2, 2.2, '#ff8fc0');
    for (let i = 0; i < 5; i += 1) w.block(-7.2 + i * 0.6, 1.2, -13.05, 0.3, 0.8, 0.05, i % 2 ? '#ff8fc0' : '#fbf7ee');
    w.sphere(-6, 2.6, -14, 0.5, '#ffd0e0', 7, 5);
    w.cone(-6, 1.95, -14, 0.36, 0.7, '#d8a060', 6, { rx: Math.PI });
    col.box(-6, 0, -14, 2.6, 2.2, 1.8);
    signs.add('GELATO', -6, 1.6, -13.0, 1.2, 0, { bg: '#ff8fc0', fg: '#fff', shape: 'banner' });
    for (const [x, z, ry] of [[-3, -6, Math.PI / 2], [3, -6, -Math.PI / 2], [-3, 2, Math.PI / 2], [3, 2, -Math.PI / 2], [-8, -1, 0], [8, -1, 0]]) props.bench(x, z, ry);
    for (const [x, z, s, v] of [[-20, -16, 1.2, 0], [-20, 0, 1.3, 1], [-20, 18, 1.1, 2], [-8, 19, 1.2, 0], [8, 21, 1.0, 1], [21, 0, 1.2, 2], [20, -18, 1.0, 0], [-16, -18, 1.0, 1], [7, -16, 1.1, 2], [-7, 6, 0.9, 1], [7, 5, 0.9, 0]]) props.tree(x, z, s, v);
    for (const [x, z] of [[-2.4, -12], [2.4, -12], [-2.4, 0], [2.4, 0], [-10, -2.4], [10, -2.4]]) props.lamp(x, z, 3.4, '#2a2238');
    props.flowers(-5, 4, 2, 1, 1);
    props.flowers(5, 4, 2, 1, 2);
    props.flowers(-18, -12, 2, 3, 4);
    ctx.add(new Postcard('pc-L5-oak', 'L5', V(OAK.x - 4.6, 0.6, OAK.z + 3.4), 'Old Oak', '"400 years old and STILL has more leaves than my uncle has hair. — Glim"', g));

    // ---- NPCs
    const S = ctx.spawns;
    S.push({ id: 'gregory', type: 'host', host: 'pigeon', area: 'L5', x: -4, z: -9, yaw: 0, mode: 'wander', radius: 2.5, personality: 'nervous', animal: true });
    S.push({ id: 'fern', type: 'host', host: 'gardener', area: 'L5', x: -16, z: 3, yaw: Math.PI / 2, mode: 'wander', radius: 2.5, personality: 'cheerful' });
    S.push({ id: 'biscotto', type: 'host', host: 'dog', area: 'L5', x: 15, z: 12, yaw: 0, mode: 'wander', radius: 3.5, personality: 'kid', animal: true });
    S.push({
      id: 'hazel',
      type: 'named',
      named: 'hazel',
      area: 'L5',
      x: BED.x - 1.4,
      z: BED.z - 2.2,
      yaw: Math.PI,
      mode: 'post',
      personality: 'guard',
      guard: {
        blocker: [BED.x, BED.z - 1.6, 5.2, 1.2],
        weak: ['scare'],
        permanent: ['scare'],
        info: 'Keeper Hazel guards the flowerbed. "Not one petal out of place!"',
        movedFlag: 'hazelMoved',
        moveTo: [-6, -13],
        afterMoveMode: 'eat',
        refuse: { block: 'KEEP OFF THE FLOWERBEDS!', intimidate: 'I answer to the Oak.', distract: 'Very nice. Now shoo.', lure: 'I\'m not going anywhere.' },
      },
    });
    const civ: [string, number, number, 'wander' | 'idle' | 'sit'][] = [
      ['elder', -3, -6, 'sit'], ['kid', 2, -3, 'wander'], ['tourist', -9, -4, 'wander'], ['artsy', 5, -12, 'wander'], ['fan', -12, 14, 'idle'], ['shopper', 12, 0, 'wander'], ['elder', 3, 2, 'sit'],
    ];
    civ.forEach(([c, x, z, m], i) => S.push({ id: `c${i}`, type: 'civilian', civ: c as 'kid', area: 'L5', x, z, mode: m, radius: 3.5, personality: i % 2 ? 'cheerful' : 'sleepy' }));
    for (const [x, y, z] of [[0, 0.8, -15], [0, 0.8, -9], [0, 0.8, -3], [-8, 0.8, -2], [8, 0.8, -2], [-13, 1.3, -8], [15, 0.8, 12], [-13, 0.8, 3], [...BRANCHES[0].slice(0, 2).map((v, i) => (i === 1 ? v + 0.5 : v)), BRANCHES[0][2]], [BRANCHES[1][0], BRANCHES[1][1] + 0.5, BRANCHES[1][2]], [BRANCHES[2][0], BRANCHES[2][1] + 0.5, BRANCHES[2][2]], [mz.x, 0.8, mz.z]] as [number, number, number][]) ctx.bit(x, y, z);
  },
  steps: [
    {
      text: 'Find a way up the Old Oak',
      done: (g) => g.flag('wayUp'),
      target: { pos: [OAK.x, 1, OAK.z - 2] },
      hosts: ['pigeon', 'gardener'],
      hints: [
        'Birds live up there. And a gardener could make something grow...',
        'Gregory the pigeon can flutter (F in the air). Or Fern the gardener could water the magic seedling, once Keeper Hazel is out of the way.',
        'Possess Gregory and flap from branch to branch. Or possess Fern, hose Keeper Hazel (F), then water the seedling (F).',
      ],
    },
    {
      text: 'Grab the part in the nest',
      done: (g) => g.flag('part'),
      target: { obj: 'part' },
      hints: ['Up, up, up!', 'Hop from branch to branch, or climb the beanstalk (E).', 'The nest is on top of the trunk.'],
    },
  ],
  checkpoints: [
    { step: 0, pos: [0, -18.5, 0] },
    { step: 1, pos: [0, 4, 0] },
  ],
  solutions: [
    { id: 'pigeon', name: 'Bird\'s-Eye View', flag: 'sol:pigeon', teaser: 'Someone with feathers knows the way up...' },
    { id: 'vine', name: 'Jack of All Trades', flag: 'sol:vine', teaser: 'A thirsty seedling dreams of the sky...' },
  ],
  secretHint: 'Keeper Hazel buried her lucky tin somewhere near the bandstand. A good nose could find it.',
  rules(g, dt) {
    if (VINE.mesh && VINE.t >= 0 && VINE.t < 1) {
      VINE.t = Math.min(1, VINE.t + dt / 1.6);
      VINE.mesh.scale.set(1, Math.max(0.001, 1 - Math.pow(1 - VINE.t, 3)), 1);
    }
    if (!g.flag('wayUp') && (g.flag('vineGrown') || (g.hostKind === 'pigeon' && g.controlled.pos.y > 2))) g.setFlag('wayUp');
  },
  onFlag(g, name) {
    if (name === 'hazelMoved') g.hud.toast('Hazel runs off to dry her hat!', 'mint', 2.5);
    if (name === 'vineGrown') g.hud.toast('A beanstalk shoots up the Old Oak!', 'mint', 2.5);
    if (name === 'dugTin') g.hud.toast('Biscotto dug up a rusty tin!', 'mint', 2.5);
    if (name === 'part' && !g.flag('sol:pigeon') && !g.flag('sol:vine')) g.setFlag(g.hostKind === 'pigeon' ? 'sol:pigeon' : 'sol:vine');
  },
};
