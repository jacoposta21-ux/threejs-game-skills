import type { StyleKey } from '../sim/config';

export interface Palette {
  key: StyleKey;
  snow: string; snowShade: string; ice: string;
  leaf: string[]; trunk: string;
  rock: string; rockDark: string;
  wood: string; woodDark: string;
  walls: string[]; roofs: string[]; cap: string; trim: string; door: string;
  window: string; windowGlow: number;
  metal: string; metalDark: string; accent: string; gold: string;
  concrete: string; glass: string[];
  /** Ground colour per zone: main, patch. Index 6 is the shore. */
  ground: [string, string][];
  road: string; roadLine: string; pavement: string;
  sky: { top: string; mid: string; low: string; sun: string };
  fog: string;
  far: string[];
  sea: string; seaFoam: string;
  hemiSky: string; hemiGround: string; hemi: number; sun: string; sunI: number;
  /** Avalanche body colours. */
  body: string[]; bodyGlow: number; puff: string[]; trail: string; trailEdge: string;
}

export const PALETTES: Record<StyleKey, Palette> = {
  frost: {
    key: 'frost',
    snow: '#ffffff', snowShade: '#d5e6fa', ice: '#8fd8ff',
    leaf: ['#1f7a5c', '#2a9268', '#176350'], trunk: '#7a4b2c',
    rock: '#7f8ca6', rockDark: '#5c6884',
    wood: '#b8713c', woodDark: '#8a4f2a',
    walls: ['#ffd9a0', '#f7b787', '#9fd0e8', '#f3efe2', '#f29c94'], roofs: ['#d6432f', '#b8352b', '#2f6fb0', '#7c4a9c'], cap: '#ffffff', trim: '#fff6e6', door: '#7c3f22',
    window: '#ffe28a', windowGlow: 0.55,
    metal: '#c6d0de', metalDark: '#59657d', accent: '#f0372f', gold: '#ffc52e',
    concrete: '#c9ced8', glass: ['#4aa3df', '#38c6c0', '#7a8df0', '#f08a5a'],
    ground: [['#f3f8ff', '#dbe9fb'], ['#edf5ff', '#d2e3f7'], ['#f6faff', '#dfecfb'], ['#e9f3f6', '#b5d79a'], ['#a5d182', '#7fbb62'], ['#b7c2cf', '#8fcb7a'], ['#f2dfae', '#e6cd92']],
    road: '#4a5468', roadLine: '#ffe9a8', pavement: '#d3d9e2',
    sky: { top: '#2f8be8', mid: '#8fccfb', low: '#e4f4ff', sun: '#fff3c9' }, fog: '#cfe7fb',
    far: ['#9cc3ea', '#b6d5f2', '#cfe5f8'],
    sea: '#1f9fd6', seaFoam: '#e9fbff',
    hemiSky: '#dcedff', hemiGround: '#93aede', hemi: 1.75, sun: '#fff1d2', sunI: 2.15,
    body: ['#ffffff', '#eef6ff', '#dcebff', '#c6defa'], bodyGlow: 0.06, puff: ['#ffffff', '#f2f8ff', '#dfeeff'], trail: '#c9def6', trailEdge: '#ffffff',
  },
  sugar: {
    key: 'sugar',
    snow: '#fff4fa', snowShade: '#ffd3e6', ice: '#ff8ad0',
    leaf: ['#ff5fa2', '#37c9b8', '#ffb02e'], trunk: '#fff1e0',
    rock: '#7a4630', rockDark: '#59301f',
    wood: '#d9964f', woodDark: '#a8652f',
    walls: ['#c98347', '#f6c98f', '#ffb3cf', '#bfe9d9', '#e2a15e'], roofs: ['#ff6fa8', '#7a4630', '#46c8b5', '#ff9d3c'], cap: '#fff6fb', trim: '#fff2f8', door: '#7a3f27',
    window: '#fff0a0', windowGlow: 0.5,
    metal: '#ffe1ee', metalDark: '#a4577c', accent: '#ff3d7f', gold: '#ffc52e',
    concrete: '#ffd9b8', glass: ['#ff9cc7', '#8fe6d4', '#ffd36b', '#c9a4ff'],
    ground: [['#ffeef6', '#ffd6e8'], ['#ffe9f3', '#d8f5e4'], ['#fff3df', '#ffdcea'], ['#ffeaf2', '#c9f0d6'], ['#fbd9a6', '#f3bd7e'], ['#ffd2e2', '#e9b0f0'], ['#f7e3b0', '#ecd08c']],
    road: '#6b3a2a', roadLine: '#fff0f6', pavement: '#ffc4da',
    sky: { top: '#ff8fc0', mid: '#ffc0c4', low: '#fff0d8', sun: '#fff6d2' }, fog: '#ffdce2',
    far: ['#f0a6cf', '#f8c0d8', '#ffd8e2'],
    sea: '#ff8fb8', seaFoam: '#fff6fb',
    hemiSky: '#fff0f8', hemiGround: '#e79ccb', hemi: 1.75, sun: '#fff0cf', sunI: 2.0,
    body: ['#fff8fc', '#ffe6f1', '#ffd0e4', '#ffffff'], bodyGlow: 0.06, puff: ['#ffffff', '#ffe4f0', '#ffd2e6'], trail: '#ffc2dc', trailEdge: '#fff6fb',
  },
  magma: {
    key: 'magma',
    snow: '#ff8a1f', snowShade: '#ff5a12', ice: '#ff3d2e',
    leaf: ['#2f8f57', '#3fae63', '#237048'], trunk: '#6d4632',
    rock: '#4a4260', rockDark: '#332c49',
    wood: '#b07a45', woodDark: '#7c4f2b',
    walls: ['#c98f56', '#a86a4a', '#d9ae72', '#8d6f8f', '#b9785a'], roofs: ['#d8b25c', '#c79a45', '#8f4a6a', '#5a7f8f'], cap: '#6d6285', trim: '#f0cf8a', door: '#4e2c22',
    window: '#ffc648', windowGlow: 1.0,
    metal: '#8f8bb0', metalDark: '#3d3859', accent: '#ff4a2a', gold: '#ffc52e',
    concrete: '#6a6388', glass: ['#38e0ff', '#ff5fd0', '#ffe05a', '#7dff9a'],
    ground: [['#4f4568', '#3f3757'], ['#554a6b', '#3f6a58'], ['#6a5f7f', '#544a6a'], ['#5c5573', '#4a7f5e'], ['#5a5674', '#47785d'], ['#4d4a6b', '#3d3b5a'], ['#8a7a6a', '#75675a']],
    road: '#2b2742', roadLine: '#ffb648', pavement: '#6d6890',
    sky: { top: '#24184f', mid: '#7a2f6b', low: '#ff8a4a', sun: '#ffd08a' }, fog: '#6d3a63',
    far: ['#4a2a5c', '#5c3163', '#73396a'],
    sea: '#2b3f8f', seaFoam: '#ffb87a',
    hemiSky: '#c9a6e8', hemiGround: '#6a3f6a', hemi: 1.75, sun: '#ffbf8f', sunI: 1.75,
    body: ['#ff8a1f', '#ffb52e', '#54384a', '#ff5a12'], bodyGlow: 0.75, puff: ['#ffb14a', '#ff7a1f', '#5a4560'], trail: '#ff6a18', trailEdge: '#ffc04a',
  },
};
