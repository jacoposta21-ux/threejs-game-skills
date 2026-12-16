import * as THREE from 'three';
import type { Mood } from './types';
import type { AreaCtx } from '../world/World';
import { NAMED } from '../characters/Archetypes';
import type { CharacterSpec } from '../characters/CharacterModel';
import { PALETTE as P } from '../world/Materials';

export const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export function inRect(x: number, z: number, x0: number, x1: number, z0: number, z1: number): boolean {
  return x >= x0 && x <= x1 && z >= z0 && z <= z1;
}

/** Stable per-tile noise in [0,1). */
export function tileNoise(x: number, z: number): number {
  const cx = Math.floor(x / 2);
  const cz = Math.floor(z / 2);
  const n = Math.sin(cx * 12.9898 + cz * 78.233) * 43758.5453;
  return n - Math.floor(n);
}

export function checker(x: number, z: number): boolean {
  return ((Math.floor(x / 2) + Math.floor(z / 2)) & 1) === 1;
}

export function grass(x: number, z: number): string {
  const n = tileNoise(x, z);
  return n > 0.66 ? '#7cc56b' : n > 0.33 ? '#74bd63' : '#6bb35c';
}

export const MOODS: Record<string, Mood> = {
  morning: {
    sky: ['#5fb4f0', '#bfe6ff', '#ffd9b8'],
    fog: '#cdebff',
    fogNear: 60,
    fogFar: 170,
    hemi: ['#fff4e0', '#7a9a6a', 1.9],
    sun: ['#fff0d0', 2.6],
  },
  golden: {
    sky: ['#6aa0e0', '#ffd8b0', '#ffb27a'],
    fog: '#ffd8b8',
    fogNear: 55,
    fogFar: 160,
    hemi: ['#ffe6c8', '#8a7a5a', 1.8],
    sun: ['#ffc890', 2.7],
    sunDir: [-24, 22, 10],
  },
  dusk: {
    sky: ['#3a3a8a', '#c87ab0', '#ffb07a'],
    fog: '#b88aa8',
    fogNear: 45,
    fogFar: 150,
    hemi: ['#e8c8f0', '#5a4a6a', 1.5],
    sun: ['#ffb080', 2.2],
    sunDir: [-26, 18, 6],
  },
  night: {
    sky: ['#0e1430', '#26305e', '#3a3a6a'],
    fog: '#1e2448',
    fogNear: 30,
    fogFar: 110,
    hemi: ['#8a9ad8', '#2a2440', 1.05],
    sun: ['#a8b8ff', 1.1],
    night: true,
  },
  indoor: {
    sky: ['#9ac8f0', '#dfeefa', '#ffe8d0'],
    fog: '#e8eef6',
    fogNear: 50,
    fogFar: 150,
    hemi: ['#fff8f0', '#8a8098', 2.1],
    sun: ['#fff4e0', 2.2],
    sunDir: [-10, 34, 8],
  },
};

/** Register named (non-possessable) characters for a level. */
export function named(defs: Record<string, { name: string; voice: number; spec: CharacterSpec }>): void {
  Object.assign(NAMED, defs);
}

/** Humanoid spec helper with sensible defaults. */
export function person(o: Partial<CharacterSpec> & Pick<CharacterSpec, 'torso' | 'head' | 'arms'>): CharacterSpec {
  return {
    legs: { len: 0.45, w: 0.08, color: P.navy, shoe: P.ink, shoeSize: 1 },
    eyes: { size: 0.07, spacing: 0.36 },
    brows: { color: P.ink },
    nose: { type: 'button' },
    hair: { type: 'none', color: P.ink },
    hat: { type: 'none', color: P.ink },
    facial: { type: 'none', color: P.ink },
    extras: [],
    held: 'none',
    gait: 'normal',
    ...o,
  };
}

/** A lit lamp post that also adds a point light at night. */
export function lampLight(ctx: AreaCtx, x: number, z: number, lights: Mood['lights'], h = 3.6, color = '#2d3a6b'): void {
  ctx.props.lamp(x, z, h, color);
  lights?.push({ x, y: h - 0.2, z, color: '#ffd890', intensity: 6, distance: 12 });
}

/** Water surface added to the level root. */
export function water(ctx: AreaCtx, geo: THREE.BufferGeometry, x: number, y: number, z: number): void {
  const m = new THREE.Mesh(geo, ctx.mats.water);
  m.position.set(x, y, z);
  ctx.g.addToLevel(m);
}

export { P };
