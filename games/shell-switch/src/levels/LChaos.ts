import * as THREE from 'three';
import type { LevelDef } from './types';
import { MOODS, V, checker, grass, inRect, water } from './common';
import { Crate } from '../gameplay/Objects';
import { HOST_ORDER, type HostKind } from '../characters/Archetypes';
import type { CivilianType } from '../characters/Archetypes';
import type { Personality } from '../gameplay/types';

/** Chaos mode sandbox: Fizzwick Square, where everyone in town hangs out at once. */
export const LCHAOS: LevelDef = {
  id: 'chaos',
  num: 0,
  name: 'Chaos',
  tagline: 'Fizzwick Square',
  story: 'No guards, no rules: possess anyone and cause harmless mayhem.',
  color: '#ff6fb5',
  map: [50, 44],
  music: 'circus',
  amb: 'hub',
  mood: { ...MOODS.golden },
  bounds: [-30, 30, -30, 30],
  spawn: [0, 12, Math.PI],
  hosts: [],
  showcase: { pos: [16, 11, 22], look: [0, 1, 0] },
  ground: (x, z) => {
    const r = Math.hypot(x, z);
    if (r < 10) return Math.floor(r / 2) % 2 ? '#f0e2c6' : '#e2cfaa';
    if (inRect(x, z, -30, 30, -4, 4) || inRect(x, z, -4, 4, -30, 30)) return checker(x, z) ? '#d9cdb8' : '#cfc2aa';
    if (r < 20) return checker(x, z) ? '#d8c8a8' : '#cdbb98';
    return grass(x, z);
  },
  build(ctx) {
    const { k, props, col, signs, g } = ctx;
    const w = k.world;
    // Fountain.
    w.cyl(0, 0, 0, 3.6, 3.8, 0.7, '#d9cdb8', 16);
    w.cyl(0, 0.7, 0, 3.7, 3.7, 0.15, '#f4e6c8', 16);
    w.cyl(0, 0, 0, 0.5, 0.7, 2.6, '#d9cdb8', 10);
    w.cyl(0, 2.2, 0, 1.6, 0.9, 0.35, '#f4e6c8', 14);
    w.cyl(0, 2.55, 0, 0.45, 0.5, 0.6, '#c8a860', 10);
    w.sphere(0, 3.7, 0, 0.42, '#c8a860', 10, 8);
    w.cyl(0, 4.05, 0, 0.32, 0.3, 0.6, '#b89850', 10);
    water(ctx, new THREE.CylinderGeometry(3.4, 3.4, 0.08, 24), 0, 0.6, 0);
    col.box(0, 0, 0, 7, 0.85, 7);
    col.box(0, 0, 0, 1.6, 4.6, 1.6);
    signs.add('FIZZWICK SQUARE', 0, 1.0, 3.82, 2.4, 0, { bg: '#2d3a6b', fg: '#ffe27a', border: '#f2c14e' });
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      props.bench(Math.sin(a) * 7.5, Math.cos(a) * 7.5, a + Math.PI, '#b07a48');
      props.lamp(Math.sin(a + 0.4) * 10.5, Math.cos(a + 0.4) * 10.5);
    }
    for (const [x, z] of [[-12, -12], [12, -12], [-12, 12], [12, 12], [-22, 20], [22, -20], [24, 22], [-24, -22]]) props.tree(x, z, 1.15, Math.abs(x + z) % 3);
    for (const [x, z] of [[-9, -9], [9, 9]]) props.flowers(x, z, 2.4, 1.0, x);
    // Market stalls + a stage for shows.
    w.block(-18, 0, -10, 6, 0.8, 4, '#7d5130');
    w.block(-18, 0.8, -10, 6, 0.12, 4, '#c8955a');
    col.box(-18, 0, -10, 6, 0.92, 4);
    signs.add('STAGE', -18, 1.6, -7.9, 1.6, 0, { bg: '#e2473f', fg: '#fff', shape: 'banner' });
    for (const [x, z, c] of [[16, 8, '#ff8fc0'], [16, -6, '#4a8fe0'], [-16, 9, '#ffe27a']] as [number, number, string][]) {
      w.block(x, 0, z, 3, 1.0, 1.6, '#fbf7ee');
      w.cone(x, 2.2, z, 2.2, 0.8, c, 4);
      for (const s of [-1, 1]) w.cyl(x + s * 1.3, 1.0, z, 0.05, 0.05, 1.2, '#2a2238', 5);
      col.box(x, 0, z, 3, 1.1, 1.6);
    }
    // Surrounding facades.
    const fac: [number, number, number, number, number, string, 'n' | 's' | 'e' | 'w'][] = [
      [-20, -34, 16, 8, 10, '#f39a3d', 's'], [0, -34, 16, 8, 12, '#9fd8ff', 's'], [20, -34, 16, 8, 9, '#b79cf0', 's'],
      [-20, 34, 16, 8, 9, '#ffe27a', 'n'], [0, 34, 16, 8, 11, '#ff7b6b', 'n'], [20, 34, 16, 8, 10, '#9ff0cf', 'n'],
      [-34, -14, 8, 20, 10, '#4a8fe0', 'e'], [-34, 14, 8, 20, 8, '#ff8fc0', 'e'], [34, -14, 8, 20, 9, '#3bb3a8', 'w'], [34, 14, 8, 20, 11, '#c8553d', 'w'],
    ];
    for (const [x, z, bw, bd, h, c, f] of fac) props.building(x, z, bw, bd, h, c, { face: f, windows: true });
    // Throwables.
    const crates: [number, number, 'crate' | 'trunk'][] = [[-6, -14, 'crate'], [6, -14, 'crate'], [-14, 2, 'trunk'], [14, 2, 'crate'], [-6, 15, 'crate'], [6, 15, 'trunk'], [-20, 18, 'crate'], [20, -16, 'crate']];
    crates.forEach(([x, z, kind], i) =>
      ctx.add(new Crate(`ch-crate-${i}`, 'chaos', V(x, 0, z), kind === 'trunk' ? { w: 2.1, h: 1.9, d: 1.0, color: '#7d4fc9', kind: 'trunk', name: 'steamer trunk' } : { w: 1.1, h: 1.1, d: 1.1, color: '#c8955a', kind: 'crate', name: 'heavy crate' }, g)),
    );

    // Everyone in town: one of each host, plus passers-by to scare and entertain.
    const hosts = HOST_ORDER.filter((h) => h !== 'alien') as HostKind[];
    hosts.forEach((h, i) => {
      const a = (i / hosts.length) * Math.PI * 2;
      const r = 13 + (i % 3) * 3;
      ctx.spawns.push({ id: `cx-${h}`, type: 'host', host: h, area: 'chaos', x: Math.sin(a) * r, z: Math.cos(a) * r, yaw: a + Math.PI, mode: 'wander', radius: 4, personality: 'cheerful' });
    });
    const civs: CivilianType[] = ['commuter', 'shopper', 'kid', 'tourist', 'elder', 'fan', 'artsy'];
    const pers: Personality[] = ['nervous', 'cheerful', 'grumpy', 'kid', 'nervous', 'cheerful', 'sleepy'];
    for (let i = 0; i < 16; i += 1) {
      const a = (i / 16) * Math.PI * 2 + 0.2;
      const r = 6 + (i % 4) * 4.5;
      ctx.spawns.push({ id: `cc-${i}`, type: 'civilian', civ: civs[i % civs.length], area: 'chaos', x: Math.sin(a) * r, z: Math.cos(a) * r, mode: 'wander', radius: 6, personality: pers[i % pers.length] });
    }
  },
  steps: [],
  checkpoints: [{ step: 0, pos: [0, 12, Math.PI] }],
  solutions: [],
  secretHint: '',
};
