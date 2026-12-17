import type { ThemeId } from '../game/levels';

export type BuildingKind = 'house' | 'apartment' | 'shop' | 'office' | 'tower' | 'warehouse' | 'factory' | 'tanks' | 'school' | 'shophouse' | 'park' | 'parking';

export interface Theme {
  ground: string;
  groundAlt: string;
  lot: string;
  soil: string;
  asphalt: string;
  sidewalk: string;
  curb: string;
  walls: string[];
  roofs: string[];
  accents: string[];
  trees: string[];
  treeStyle: 'round' | 'pine' | 'palm' | 'mixed';
  kinds: Partial<Record<BuildingKind, number>>;
  floors: [number, number];
  treeDensity: number;
  paved: boolean; // lots are paved plazas instead of lawn
  signs: boolean; // shop signs / billboards
  utilityPoles: boolean;
  sky: [string, string];
}

const WARM = ['#f1e4cf', '#e9d3b4', '#f4ead9', '#dcc6a6', '#f0d9c4', '#d9e2e6', '#e8dccb', '#cfd9c9'];

export const THEMES: Record<ThemeId, Theme> = {
  suburb: {
    ground: '#8fbf6a', groundAlt: '#a3c978', lot: '#9fc874', soil: '#7a5a3e', asphalt: '#6a6e74', sidewalk: '#d9d4c8', curb: '#eceae3',
    walls: ['#f3e6cf', '#f6efe4', '#e7d2b5', '#dfe7ea', '#f1dccb', '#e9e2c9', '#d6e3cf'],
    roofs: ['#b45a46', '#8e5a4a', '#5e6b78', '#a86b4c', '#6f7d5c', '#c2774f'],
    accents: ['#3f7fa8', '#d0583d', '#e3b23c', '#5c9a6b'],
    trees: ['#5f9e4a', '#73b052', '#4e8a43', '#89b85a', '#6aa557'], treeStyle: 'round',
    kinds: { house: 8, park: 1, shop: 1 }, floors: [1, 2], treeDensity: 1.2, paved: false, signs: false, utilityPoles: false,
    sky: ['#bfe0f2', '#eaf3f0'],
  },
  commuter: {
    ground: '#93bd6c', groundAlt: '#a2c47a', lot: '#c9c3b5', soil: '#7a5a3e', asphalt: '#64686e', sidewalk: '#d6d1c6', curb: '#ecebe5',
    walls: ['#e9d9c1', '#d8c3a5', '#c96f4f', '#e6e1d6', '#b9c8cf', '#d9b28c', '#efe6d4'],
    roofs: ['#55606b', '#7a4f40', '#4a5560', '#8a6a52'],
    accents: ['#2f7f8f', '#d8463b', '#e0b13a', '#3f8f5a'],
    trees: ['#5f9e4a', '#6aa557', '#4e8a43', '#7fb25a'], treeStyle: 'mixed',
    kinds: { apartment: 4, shop: 4, house: 2, office: 1, parking: 1 }, floors: [2, 4], treeDensity: 0.8, paved: false, signs: true, utilityPoles: false,
    sky: ['#f6d7b0', '#d9ecf2'],
  },
  school: {
    ground: '#8fc06a', groundAlt: '#a6cd7c', lot: '#a6cd7c', soil: '#7a5a3e', asphalt: '#686c72', sidewalk: '#dad5c9', curb: '#efede7',
    walls: ['#f2e2c6', '#e7cfae', '#f6ecdc', '#d3dfe3', '#ead7c0'],
    roofs: ['#b55b45', '#7c5a4c', '#5d6a76', '#b8724e'],
    accents: ['#e0b13a', '#3f7fa8', '#d0583d'],
    trees: ['#5f9e4a', '#73b052', '#89b85a', '#5a9846'], treeStyle: 'round',
    kinds: { house: 6, school: 0, shop: 1, park: 1 }, floors: [1, 2], treeDensity: 1.1, paved: false, signs: false, utilityPoles: false,
    sky: ['#c6e3f3', '#eef5ee'],
  },
  downtown: {
    ground: '#b9b6ad', groundAlt: '#a9a69e', lot: '#c3c0b8', soil: '#6d5a48', asphalt: '#5d6168', sidewalk: '#cfcbc2', curb: '#e6e4de',
    walls: ['#d9d4c9', '#c9b79c', '#9fb2bd', '#b5482f', '#e8e2d6', '#8c9aa6', '#c7a27b', '#6e7f8c'],
    roofs: ['#4a4f56', '#5b6168', '#3f444a'],
    accents: ['#d8463b', '#e0b13a', '#2f7f8f', '#7fb6d8'],
    trees: ['#5a9846', '#6aa557', '#4e8a43'], treeStyle: 'round',
    kinds: { office: 4, tower: 2, apartment: 2, shop: 3, parking: 0.5 }, floors: [3, 8], treeDensity: 0.45, paved: true, signs: true, utilityPoles: false,
    sky: ['#a9cbe6', '#e7eef2'],
  },
  industrial: {
    ground: '#a5a885', groundAlt: '#b3ad8c', lot: '#b9b4a6', soil: '#6d5a48', asphalt: '#5f6268', sidewalk: '#c9c5bb', curb: '#dedcd4',
    walls: ['#c6c9cc', '#a9b4bb', '#d2c6ae', '#8e9aa3', '#b7a58a', '#d9d6cf', '#7d8b77'],
    roofs: ['#6b737a', '#8a5a48', '#5c646b', '#a0a5a9'],
    accents: ['#e0a23a', '#d8463b', '#2f6f8f', '#3f8f5a'],
    trees: ['#6f9a4a', '#5f8a43', '#7f9e55'], treeStyle: 'pine',
    kinds: { warehouse: 5, factory: 3, tanks: 2, parking: 1 }, floors: [1, 3], treeDensity: 0.5, paved: true, signs: false, utilityPoles: true,
    sky: ['#d8d0bd', '#e9e7df'],
  },
  nyc: {
    ground: '#b4b0a7', groundAlt: '#a6a29a', lot: '#c0bcb3', soil: '#6d5a48', asphalt: '#55595f', sidewalk: '#cbc7bd', curb: '#e3e1da',
    walls: ['#a8533b', '#b9674a', '#8e4a36', '#d8cfc0', '#c2b49c', '#7f8d99', '#9a5c45'],
    roofs: ['#3f444a', '#55595f'],
    accents: ['#f2c230', '#d8463b', '#2f6fd8'],
    trees: ['#5a9846', '#4e8a43'], treeStyle: 'round',
    kinds: { apartment: 4, tower: 4, office: 3, shop: 3 }, floors: [5, 16], treeDensity: 0.35, paved: true, signs: true, utilityPoles: false,
    sky: ['#b8c9d9', '#eceae4'],
  },
  bangkok: {
    ground: '#8fbf62', groundAlt: '#9cc86c', lot: '#cfc6b2', soil: '#7a5a3e', asphalt: '#62666b', sidewalk: '#d3c9b7', curb: '#e9e3d6',
    walls: ['#f2d16b', '#e88a6b', '#7fc4b8', '#f3e9d6', '#e7a54f', '#a7d07f', '#f0b6b0', '#d9d2c4'],
    roofs: ['#c24a3a', '#3f6f8f', '#d88f3a', '#5f6b74'],
    accents: ['#d8263b', '#f2c230', '#2f9f6f', '#2f6fd8'],
    trees: ['#3f9e4a', '#2f8a43', '#59b04a'], treeStyle: 'palm',
    kinds: { shophouse: 6, apartment: 2, tower: 1, shop: 2 }, floors: [3, 6], treeDensity: 0.8, paved: true, signs: true, utilityPoles: true,
    sky: ['#f7d9a8', '#f2ead7'],
  },
  jakarta: {
    ground: '#86b85c', groundAlt: '#94c064', lot: '#cbbfa8', soil: '#7a5a3e', asphalt: '#606368', sidewalk: '#cfc5b2', curb: '#e5dfd1',
    walls: ['#f3e9d6', '#e9c46a', '#8ecae6', '#f4a261', '#d8e2dc', '#e76f51', '#b5d99c'],
    roofs: ['#b5482f', '#c0603a', '#8a4a38', '#5f6b74'],
    accents: ['#d8263b', '#f2c230', '#2f9f6f'],
    trees: ['#3f9e4a', '#2f8a43', '#59b04a'], treeStyle: 'palm',
    kinds: { shophouse: 5, house: 3, apartment: 2, tower: 1 }, floors: [2, 5], treeDensity: 0.9, paved: false, signs: true, utilityPoles: true,
    sky: ['#f2e0b8', '#efe9db'],
  },
  tokyo: {
    ground: '#b5b2aa', groundAlt: '#aaa79f', lot: '#c2bfb7', soil: '#6d5a48', asphalt: '#5a5e64', sidewalk: '#cdc9c0', curb: '#e5e3dd',
    walls: ['#ece8df', '#d8d3c8', '#c9cfd4', '#f2efe8', '#b9b3a8', '#a3b1bb', '#e4d9c4'],
    roofs: ['#4a4f56', '#6b6f75', '#3f5a6b'],
    accents: ['#d8263b', '#f2c230', '#2f6fd8', '#f07a2a', '#3fbf7f'],
    trees: ['#5a9846', '#e8a3b5', '#6aa557'], treeStyle: 'round',
    kinds: { apartment: 4, shop: 4, office: 3, tower: 2 }, floors: [3, 10], treeDensity: 0.4, paved: true, signs: true, utilityPoles: true,
    sky: ['#c9d9ea', '#f0ece6'],
  },
  mega: {
    ground: '#aeb1ad', groundAlt: '#a2a5a1', lot: '#babdb8', soil: '#5d5a58', asphalt: '#53575d', sidewalk: '#c9c8c2', curb: '#e1e1dc',
    walls: ['#8fa9bd', '#b9c6cf', '#6f8594', '#d8d8d2', '#a7b8a0', '#c2b49c'],
    roofs: ['#3f444a', '#4a5058'],
    accents: ['#2fd0ff', '#ff4f7a', '#f2c230'],
    trees: ['#4e8a43', '#5a9846'], treeStyle: 'round',
    kinds: { tower: 6, office: 4, apartment: 2, shop: 2 }, floors: [8, 26], treeDensity: 0.3, paved: true, signs: true, utilityPoles: false,
    sky: ['#9fb8d6', '#e2e8ee'],
  },
};

export { WARM };
