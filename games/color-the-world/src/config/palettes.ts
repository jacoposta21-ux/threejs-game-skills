// Restored colour palettes per district (soft, harmonious, not over-saturated).
import type { DistrictId } from '../world/layout';

export interface Palette {
  walls: string[];
  roofs: string[];
  trims: string[];
  doors: string[];
  accents: string[];
  ground: string;
  ground2: string;
}

export const PALETTES: Record<DistrictId, Palette> = {
  village: {
    walls: ['#f4d6a0', '#f2b8a2', '#bfe0c8', '#f7e9c6', '#a9cfe8', '#f5c6d6', '#e9d4f2', '#ffe1a8'],
    roofs: ['#c4553f', '#a8483b', '#7a4a3a', '#d06a45', '#5f6f8f'],
    trims: ['#ffffff', '#f6efe3', '#4a6b8a'],
    doors: ['#3f6e8f', '#8a3f3f', '#3f7a52', '#6b4a8f', '#c8873a'],
    accents: ['#e65f5c', '#f2b134', '#5aa9e6', '#7fc97a', '#d96fb3'],
    ground: '#8cc86a',
    ground2: '#6fb35a',
  },
  farm: {
    walls: ['#f3e3c3', '#c8553f', '#e8d6a8', '#f7f0de'],
    roofs: ['#6b4b3a', '#8d3b2f', '#4f5d6b'],
    trims: ['#ffffff', '#f2e6cf'],
    doors: ['#7a3c2a', '#5b7a3c'],
    accents: ['#e8c547', '#f29e4c', '#8fbf5a'],
    ground: '#a9c95a',
    ground2: '#c8c860',
  },
  forest: {
    walls: ['#a8774c', '#8a5f3c', '#c09060'],
    roofs: ['#4d6b3f', '#6b4a33'],
    trims: ['#e8d6b0'],
    doors: ['#5a3a24'],
    accents: ['#e0525a', '#f2c14e', '#8b6bd6'],
    ground: '#4f9a4f',
    ground2: '#3d8447',
  },
  harbor: {
    walls: ['#ffffff', '#bfe6f2', '#ffd9b3', '#f7f3d0', '#b8e3c8'],
    roofs: ['#2f7fa8', '#e0644f', '#f2b134'],
    trims: ['#ffffff', '#2f5f8a'],
    doors: ['#2f5f8a', '#e0644f'],
    accents: ['#ff6f61', '#3fb7c9', '#ffd166', '#06d6a0'],
    ground: '#e9d8a6',
    ground2: '#9fd08a',
  },
  city: {
    walls: ['#8fa8c8', '#c9b6e4', '#f2c2a0', '#a8d8d0', '#e6e0d4', '#f0a8b8', '#9cc6e8', '#d8c09a'],
    roofs: ['#4a5568', '#6b5b8a', '#3f6e78'],
    trims: ['#f4f4f8', '#2d3748', '#ffd166'],
    doors: ['#2d3748', '#5a67d8'],
    accents: ['#ff5d8f', '#ffd166', '#06d6a0', '#5aa9e6', '#b07de8'],
    ground: '#7fc07a',
    ground2: '#9aa5b4',
  },
  industry: {
    walls: ['#d98b5f', '#8fa3ad', '#e0c070', '#a85c48', '#6f8f9f'],
    roofs: ['#5c6b73', '#7a4f3f', '#3f5f6f'],
    trims: ['#f2c14e', '#e8e8e8', '#2f3e46'],
    doors: ['#2f3e46', '#f2c14e'],
    accents: ['#e46d4f', '#f2c14e', '#3fa7d6', '#59cd90'],
    ground: '#b5a27a',
    ground2: '#9a9a8a',
  },
  mountain: {
    walls: ['#d8cbb5', '#a88f6f', '#eef2f6'],
    roofs: ['#5b6b8a', '#8a4f3f'],
    trims: ['#ffffff', '#8fb4ff'],
    doors: ['#5b6b8a'],
    accents: ['#8fb4ff', '#c38fff', '#ffd166'],
    ground: '#7fae6a',
    ground2: '#9a9488',
  },
};

export const COLORS = {
  cobble: '#c9a27a',
  asphalt: '#5d6470',
  dirt: '#b58b5a',
  path: '#c49a64',
  lane: '#f6f1d0',
  sand: '#ecd9a0',
  rock: '#9a8f86',
  rockDark: '#7b746e',
  snow: '#f4f6fa',
  water: '#3fb2c9',
  waterDeep: '#2a7fb0',
  wood: '#9c6b3f',
  woodDark: '#6e4a2c',
  metal: '#9aa6b2',
  glass: '#7cc4e8',
  windowGlow: '#ffd98a',
  leaf: '#5fae4f',
  leafDark: '#3f8a45',
  pine: '#2f7a4a',
  trunk: '#7a5236',
  flowerRed: '#e85d6a',
  flowerYellow: '#f7c948',
  flowerBlue: '#6aa8f0',
  flowerPink: '#f29ccf',
};
