import * as THREE from 'three';
import type { LevelDef } from './types';
import { MOODS, V, checker } from './common';
import { Door, Plate, Postcard, Vent } from '../gameplay/Objects';
import { Pickup, Spot } from '../gameplay/Objects2';

/**
 * Level 9 — Mad Science. The part is sealed in the Containment Chamber, and the
 * chamber only opens with full power. The lab is in power-saving mode.
 * Route A: Prof. Volta zaps both backup generators.
 * Route B: Pancake the guinea pig runs in the giant wheel AND B0LT the robot
 *          stands on the heavy-load relay plate (two bodies, one plan).
 * Secret: with the power on, Volta zaps the experimental teleporter.
 */
const CH = { x: 0, z: 14 };
const LIGHTS = [
  { x: 0, y: 5, z: 14, color: '#9ff0cf', intensity: 10, distance: 14 },
  { x: -15, y: 4.6, z: 0, color: '#bfe6ff', intensity: 8, distance: 14 },
  { x: 15, y: 4.6, z: -2, color: '#ffe0a0', intensity: 8, distance: 14 },
  { x: 0, y: 5, z: -10, color: '#f4fbff', intensity: 10, distance: 18 },
];

const powerOn = (g: { flag: (f: string) => boolean }) => (g.flag('gen1') && g.flag('gen2')) || (g.flag('wheel') && g.flag('relay'));

export const L09: LevelDef = {
  id: 'L9',
  num: 9,
  name: 'Mad Science',
  tagline: 'Quark Laboratories',
  story: 'Prof. Volta sealed the part in the Containment Chamber "for science". The chamber only opens with full power, and the lab is in power-saving mode.',
  color: '#5fe0b8',
  map: [55, 80],
  music: 'museum',
  amb: 'museum',
  mood: { ...MOODS.indoor, lights: LIGHTS },
  bounds: [-22, 22, -20, 20],
  spawn: [0, -18, 0],
  hosts: ['scientist', 'guinea', 'robot'],
  showcase: { pos: [16, 12, -16], look: [0, 1, 6] },
  ground: (x, z) => {
    if (Math.hypot(x - CH.x, z - CH.z) < 4.6) return (Math.floor(Math.atan2(z - CH.z, x - CH.x) * 3) & 1) ? '#2d3a6b' : '#263258';
    if (x > 11 && z > 0 && z < 8) return checker(x, z) ? '#d8c8a8' : '#ccbc9c';
    return checker(x, z) ? '#e8ecf0' : '#dce0e6';
  },
  build(ctx) {
    const { k, props, col, signs, g } = ctx;
    const w = k.world;
    const wallC = '#e8ecf0';
    const wall = (x0: number, z0: number, x1: number, z1: number, h = 5) => props.wall(x0, z0, x1, z1, h, wallC, 0.5, '#5fe0b8');

    // ---- shell
    wall(-22, -20, -2.5, -20);
    wall(2.5, -20, 22, -20);
    wall(-22, -20, -22, 20);
    wall(22, -20, 22, 20);
    wall(-22, 20, 22, 20);
    signs.add('QUARK LABORATORIES', 0, 4.0, -20.3, 4.4, Math.PI, { bg: '#2d3a6b', fg: '#5fe0b8', border: '#5fe0b8', sub: 'Safety third!' });
    const meter = new THREE.Mesh(new THREE.BoxGeometry(6, 0.5, 0.1), new THREE.MeshBasicMaterial({ color: '#e2473f', toneMapped: false }));
    meter.position.set(0, 4.2, 19.7);
    g.addToLevel(meter);
    signs.add('POWER LEVEL', 0, 5.0, 19.7, 2.2, Math.PI, { bg: '#2a2238', fg: '#ffe27a', shape: 'rect' });

    // ---- the Containment Chamber
    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * Math.PI * 2;
      if (Math.abs(Math.atan2(Math.sin(a - Math.PI), Math.cos(a - Math.PI))) < 0.3) continue;
      const x = CH.x + Math.sin(a) * 4;
      const z = CH.z + Math.cos(a) * 4;
      k.metal.cyl(x, 0, z, 0.12, 0.12, 4.2, '#8a8fa8', 6);
      col.box(x, 0, z, 0.5, 4.2, 0.5);
    }
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 4, 24, 1, true, 0.3, Math.PI * 2 - 0.6), new THREE.MeshStandardMaterial({ color: '#bfe6ff', transparent: true, opacity: 0.28, roughness: 0.1, side: THREE.DoubleSide, depthWrite: false }));
    glass.position.set(CH.x, 2, CH.z);
    glass.rotation.y = Math.PI;
    g.addToLevel(glass);
    for (let i = 0; i < 26; i += 1) {
      const a = (i / 26) * Math.PI * 2;
      if (Math.abs(Math.atan2(Math.sin(a - Math.PI), Math.cos(a - Math.PI))) < 0.35) continue;
      col.box(CH.x + Math.sin(a) * 4, 0, CH.z + Math.cos(a) * 4, 1.1, 4.2, 1.1, 'none', true);
    }
    w.cyl(CH.x, 4.2, CH.z, 4.4, 4.4, 0.4, '#8a8fa8', 16);
    w.cyl(CH.x, 0, CH.z, 0.9, 1.1, 0.8, '#2a2238', 10);
    col.box(CH.x, 0, CH.z, 1.6, 0.8, 1.6);
    k.glow.cyl(CH.x, 4.0, CH.z, 0.4, 0.15, 0.3, '#9ff0cf', 10);
    ctx.add(new Pickup('part', 'L9', V(CH.x, 1.25, CH.z - 0.2), 'part', g));
    ctx.add(new Door('chamber', 'L9', V(CH.x, 0, CH.z - 4), 2.2, 3.2, 'x', { type: 'flag', test: (gg) => powerOn(gg), hint: 'SEALED · needs FULL POWER' }, 'slide', 'Containment Chamber', g));
    signs.add('CONTAINMENT · DO NOT OPEN (FOR SCIENCE)', CH.x, 3.7, CH.z - 4.3, 3.6, Math.PI, { bg: '#ffe27a', fg: '#2a2238', border: '#2a2238', shape: 'banner' });

    // ---- route A: two backup generators (west)
    for (const [id, z] of [['gen1', -5], ['gen2', 5]] as [string, number][]) {
      const x = -17;
      w.block(x, 0, z, 2.4, 2.2, 2.4, '#4a4a5a');
      w.cyl(x, 2.2, z, 0.8, 0.8, 0.5, '#8a8fa8', 10);
      for (let i = 0; i < 4; i += 1) w.block(x + 1.25, 0.4 + i * 0.4, z, 0.05, 0.2, 1.8, '#2a2238');
      col.box(x, 0, z, 2.4, 2.7, 2.4);
      signs.add(id === 'gen1' ? 'BACKUP GEN A' : 'BACKUP GEN B', x + 1.25, 2.0, z, 1.6, -Math.PI / 2 + Math.PI, { bg: '#2a2238', fg: '#ffe27a', shape: 'rect' });
      ctx.add(
        new Spot(id, 'L9', V(x + 2.1, 0, z), {
          hosts: ['scientist'],
          verb: 'Zap the generator',
          info: 'A dead backup generator. It needs a jump-start... a big electric one',
          dur: 0.8,
          pose: 'zap',
          flag: id,
          markerY: 2.8,
          use: (gg) => {
            gg.audio.play('zap', { pos: V(x, 1, z) });
            gg.vfx.burst('spark', x, 2.4, z, { count: 30, color: ['#9ff0cf', '#ffffff', '#ffe27a'], speed: 5, up: 3 });
            gg.vfx.arc(gg.controlled.model.handWorld(new THREE.Vector3()), new THREE.Vector3(x, 2.2, z));
          },
        }, g),
      );
    }
    signs.add('GENERATOR ROOM', -17, 3.4, -10.2, 2.4, Math.PI, { bg: '#5fe0b8', fg: '#2a2238', shape: 'banner' });

    // ---- route B: guinea pig pen + tube + wheel room (east), relay plate
    const pen = { x: 15, z: -9 };
    for (const [x0, z0, x1, z1] of [[-3, -2.5, 3, -2.5], [-3, 2.5, -0.6, 2.5], [0.6, 2.5, 3, 2.5], [-3, -2.5, -3, 2.5], [3, -2.5, 3, 2.5]]) {
      props.wall(pen.x + x0, pen.z + z0, pen.x + x1, pen.z + z1, 0.9, '#bfe6ff', 0.15, '#5fe0b8');
    }
    w.block(pen.x, 0.75, pen.z + 2.5, 1.2, 0.15, 0.3, '#bfe6ff');
    col.box(pen.x, 0.75, pen.z + 2.5, 1.2, 0.15, 0.3, 'none');
    ctx.add(new Vent('tube', 'L9', V(pen.x, 0, pen.z + 2.5), 'x', g));
    for (let i = 0; i < 8; i += 1) w.sphere(pen.x - 2 + (i % 4) * 1.2, 0.08, pen.z - 1.6 + Math.floor(i / 4) * 2.2, 0.35, '#f4e6a8', 5, 3, { sy: 0.3 });
    signs.add('PANCAKE\'S HABITAT', pen.x, 1.6, pen.z - 2.7, 2.2, Math.PI, { bg: '#f39a3d', fg: '#fff', shape: 'banner' });
    // The tube runs into the wheel room (only small creatures fit).
    for (let i = 0; i < 4; i += 1) w.cyl(pen.x, 0.35, pen.z + 3 + i * 0.6, 0.45, 0.45, 0.55, '#bfe6ff', 10, { rx: Math.PI / 2, y: 0.35 });
    wall(11, 0, 14.45, 0, 3.2);
    wall(15.55, 0, 22, 0, 3.2);
    wall(11, 0, 11, 8, 3.2);
    wall(11, 8, 22, 8, 3.2);
    signs.add('WHEEL ROOM', 15.5, 2.6, -0.3, 1.8, Math.PI, { bg: '#f39a3d', fg: '#fff', shape: 'rect' });
    // The tube ends in a small-only gap in the wheel-room wall.
    w.block(15, 0.75, 0, 1.1, 2.45, 0.5, wallC);
    col.box(15, 0.75, 0, 1.1, 2.45, 0.5, 'none');
    ctx.add(new Vent('tube-end', 'L9', V(15, 0, 0), 'x', g));
    const wheel = { x: 18, z: 4 };
    const wheelG = new THREE.Group();
    const wm = new THREE.MeshStandardMaterial({ color: '#f39a3d', roughness: 0.5, metalness: 0.3, flatShading: true });
    wheelG.add(new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.12, 6, 20), wm));
    for (let i = 0; i < 8; i += 1) {
      const sp = new THREE.Mesh(new THREE.BoxGeometry(0.06, 3, 0.06), wm);
      sp.rotation.z = (i / 8) * Math.PI;
      wheelG.add(sp);
    }
    wheelG.position.set(wheel.x, 1.7, wheel.z);
    wheelG.rotation.y = Math.PI / 2;
    g.addToLevel(wheelG);
    w.block(wheel.x, 0, wheel.z, 0.4, 0.3, 3.4, '#4a4a5a');
    WHEEL.mesh = wheelG;
    ctx.add(
      new Spot('wheel', 'L9', V(wheel.x - 1.4, 0, wheel.z), {
        hosts: ['guinea'],
        verb: 'Run in the wheel!',
        info: 'A giant exercise wheel wired to the mains. Built for something small and energetic',
        dur: 1.4,
        pose: 'cheer',
        flag: 'wheel',
        markerY: 1.6,
        use: (gg) => {
          gg.audio.play('chime', { pos: V(wheel.x, 1, wheel.z), pitch: 1.4 });
          gg.vfx.burst('spark', wheel.x, 1.7, wheel.z, { count: 20, color: ['#ffe27a', '#9ff0cf'], speed: 4, up: 2 });
        },
      }, g),
    );
    ctx.add(new Pickup('costume-L9', 'L9', V(20.4, 0.7, 6.6), 'costume', g, { costume: 'labrat' }));
    ctx.add(new Postcard('pc-L9-wheel', 'L9', V(12.4, 0.5, 6.8), 'Hamster Power', '"The whole lab runs on one guinea pig. Respect. — Glim"', g));
    ctx.add(new Plate('relay', 'L9', V(6.5, 0, 6), 2.2, 2.2, 'relay', g));
    signs.add('RELAY · HEAVY LOAD ONLY', 6.5, 1.4, 7.4, 2.2, Math.PI, { bg: '#ffe27a', fg: '#2a2238', shape: 'rect' });
    // Robotics bay.
    w.block(8, 0, -14, 5, 0.2, 3.4, '#4a4a5a');
    for (const s of [-1, 1]) k.metal.cyl(8 + s * 2.3, 0, -15.6, 0.08, 0.08, 3, '#ffe27a', 5);
    signs.add('ROBOTICS BAY', 8, 3.1, -15.6, 2.2, 0, { bg: '#2a2238', fg: '#5fe0b8', shape: 'rect' });

    // ---- secret: the teleporter (north-west)
    const tp = { x: -15, z: 14 };
    w.cyl(tp.x, 0, tp.z, 1.6, 1.8, 0.3, '#2a2238', 12);
    k.glow.cyl(tp.x, 0.3, tp.z, 1.3, 1.3, 0.05, '#c890ff', 12);
    for (const s of [-1, 1]) {
      k.metal.cyl(tp.x + s * 1.9, 0, tp.z, 0.12, 0.16, 3.4, '#8a8fa8', 6);
      k.glow.sphere(tp.x + s * 1.9, 3.5, tp.z, 0.24, '#c890ff', 8, 6);
      col.box(tp.x + s * 1.9, 0, tp.z, 0.4, 3.4, 0.4);
    }
    signs.add('TELEPORTER (PROTOTYPE)', tp.x, 4.2, tp.z + 0.4, 2.8, Math.PI, { bg: '#c890ff', fg: '#2a2238', shape: 'banner' });
    ctx.add(
      new Spot('teleporter', 'L9', V(tp.x, 0, tp.z - 2.2), {
        hosts: ['scientist'],
        verb: 'Zap the teleporter',
        info: 'An experimental teleporter. Only its inventor knows how to start it',
        enabled: (gg) => powerOn(gg),
        disabledInfo: 'The teleporter needs FULL POWER first',
        dur: 1.2,
        pose: 'zap',
        flag: 'teleported',
        markerY: 2.2,
        use: (gg) => {
          gg.audio.play('zap', { pos: V(tp.x, 1, tp.z), pitch: 0.7 });
          gg.audio.play('chime', { pos: V(tp.x, 1, tp.z), pitch: 1.6 });
          gg.shake(0.4);
          gg.vfx.burst('ring', tp.x, 1.5, tp.z, { count: 4, color: '#c890ff', speed: 1, up: 0, size: 0.8, grow: 5, life: 0.8 });
          gg.say(gg.controlled, 'Eureka! Something came THROUGH!', true);
        },
      }, g),
    );
    ctx.add(new Pickup('star-L9', 'L9', V(tp.x, 1.2, tp.z), 'star', g, { until: 'teleported' }));
    ctx.add(new Postcard('pc-L9-tp', 'L9', V(tp.x + 3.6, 0.6, tp.z + 4), 'Do Not Step On', '"Last week it teleported a sandwich. Into a cat. — Glim"', g));

    // ---- lab benches, beakers, tesla coil
    for (const [x, z] of [[-8, -10], [-8, -4], [-2, -6], [4, -6]]) {
      w.block(x, 0, z, 3.2, 0.95, 1.3, '#fbf7ee');
      w.block(x, 0.95, z, 3.4, 0.06, 1.5, '#2a2238');
      col.box(x, 0, z, 3.2, 1.0, 1.3);
      for (let i = 0; i < 3; i += 1) k.glow.cyl(x - 1 + i, 1.0, z, 0.12, 0.16, 0.4, ['#5fe0b8', '#ff8fc0', '#ffe27a'][i], 6);
    }
    k.metal.cyl(-10, 0, 9, 0.4, 0.6, 3, '#8a8fa8', 8);
    k.metal.sphere(-10, 3.4, 9, 0.7, '#c8ccd8', 10, 8);
    col.box(-10, 0, 9, 1.2, 3, 1.2);
    ctx.add(new Postcard('pc-L9-coil', 'L9', V(-8.6, 0.6, 10.4), 'Tesla Coil', '"My antennae have been sparking for an hour. — Glim"', g));

    // ---- NPCs
    const S = ctx.spawns;
    S.push({ id: 'volta', type: 'host', host: 'scientist', area: 'L9', x: -4, z: -8, yaw: 0, mode: 'wander', radius: 3, personality: 'cheerful' });
    S.push({ id: 'pancake', type: 'host', host: 'guinea', area: 'L9', x: pen.x, z: pen.z, yaw: 0, mode: 'wander', radius: 1.5, personality: 'nervous', animal: true });
    S.push({ id: 'bolt', type: 'host', host: 'robot', area: 'L9', x: 8, z: -13.8, yaw: Math.PI, mode: 'idle', personality: 'sleepy' });
    const civ: [string, number, number][] = [['artsy', 2, -12], ['commuter', -12, -14], ['elder', 6, 0], ['tourist', -6, 4]];
    civ.forEach(([c, x, z], i) => S.push({ id: `c${i}`, type: 'civilian', civ: c as 'kid', area: 'L9', x, z, mode: 'wander', radius: 3, personality: i % 2 ? 'cheerful' : 'nervous' }));
    for (const [x, y, z] of [[0, 0.8, -16], [0, 0.8, -10], [-12, 0.8, 0], [-17, 3.2, -5], [-17, 3.2, 5], [15, 0.8, -9], [18, 0.8, 2], [6.5, 0.8, 6], [8, 0.8, -12], [-15, 0.8, 10], [-10, 0.8, 12], [10, 0.8, 12]]) ctx.bit(x, y, z);
  },
  steps: [
    {
      text: 'Restore FULL POWER to the lab',
      done: (g) => g.flag('door:chamber'),
      target: { obj: 'chamber' },
      hosts: ['scientist', 'guinea', 'robot'],
      progress: (g) => {
        const a = (g.flag('gen1') ? 1 : 0) + (g.flag('gen2') ? 1 : 0);
        const b = (g.flag('wheel') ? 1 : 0) + (g.flag('relay') ? 1 : 0);
        return a || b ? `Power ${Math.max(a, b)}/2` : null;
      },
      hints: [
        'Two ways to make power: the backup generators, or the wheel + relay.',
        'Prof. Volta can zap both generators. Or Pancake runs in the wheel (through the tube) while B0LT stands on the relay plate.',
        'Possess Volta and press F at Gen A and Gen B. Or possess Pancake, crawl through the tube and run in the wheel (F); then possess B0LT and stand on the yellow relay plate.',
      ],
    },
    {
      text: 'Grab the part from the Containment Chamber',
      done: (g) => g.flag('part'),
      target: { obj: 'part' },
      hints: ['The chamber is open!', 'Walk inside the glass chamber.', 'The part floats on the pedestal.'],
    },
  ],
  checkpoints: [
    { step: 0, pos: [0, -18, 0] },
    { step: 1, pos: [0, 4, 0] },
  ],
  solutions: [
    { id: 'zap', name: 'It\'s ALIVE!', flag: 'sol:zap', teaser: 'Someone here is basically a walking battery...' },
    { id: 'wheel', name: 'Hamster Power', flag: 'sol:wheel', teaser: 'A tiny runner and a heavy robot could share the work...' },
  ],
  secretHint: 'The prototype teleporter is just waiting for power and its inventor.',
  rules(g, dt) {
    if (WHEEL.mesh && g.flag('wheel')) WHEEL.mesh.rotation.x += dt * 6;
    if (g.flag('door:chamber') && !g.flag('sol:zap') && !g.flag('sol:wheel')) g.setFlag(g.flag('gen1') && g.flag('gen2') ? 'sol:zap' : 'sol:wheel');
  },
  onFlag(g, name) {
    if (name === 'gen1' || name === 'gen2') g.hud.toast(g.flag('gen1') && g.flag('gen2') ? 'FULL POWER!' : 'Generator online · power 1/2', 'mint', 2.2);
    if (name === 'wheel') g.hud.toast(g.flag('relay') ? 'FULL POWER!' : 'The wheel spins! Now the relay needs a heavy load.', 'mint', 2.5);
    if (name === 'relay' && g.flag('wheel')) g.hud.toast('FULL POWER!', 'mint', 2.2);
    if (name === 'door:chamber') g.hud.toast('The Containment Chamber hisses open!', 'mint', 2.5);
  },
};
const WHEEL: { mesh: THREE.Object3D | null } = { mesh: null };
