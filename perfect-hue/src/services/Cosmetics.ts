import type { ShapeId } from '../rendering/TubeShape';

/**
 * Purely aesthetic unlocks. Nothing here changes rules, capacities or solvability.
 * Every environment ships a light palette and a neutral dark palette; the
 * Appearance setting picks which one is shown.
 */
export interface Palette {
  wall: string; // backdrop, upper
  wallLow: string; // backdrop near the work surface
  surface: string; // UI cards
  surface2: string; // UI wells / inactive
  ink: string;
  inkSoft: string;
  line: string;
  accent: string; // primary actions
  accentInk: string; // text on accent
  shadow: string; // contact shadows in the scene
}

export interface Theme {
  id: string;
  name: string;
  cost: number;
  light: Palette;
  dark: Palette;
  music: string;
}

const P = (wall: string, wallLow: string, surface: string, surface2: string, ink: string, inkSoft: string, line: string, accent: string, accentInk: string, shadow: string): Palette =>
  ({ wall, wallLow, surface, surface2, ink, inkSoft, line, accent, accentInk, shadow });

export const THEMES: Theme[] = [
  {
    id: 'studio', name: 'Studio Ivory', cost: 0, music: 'calm',
    light: P('#F3EEE6', '#E6DDCF', '#FBF8F3', '#EFE9DF', '#2A2622', '#6E665D', '#DDD4C6', '#2A2622', '#FBF8F3', '#5A4A38'),
    dark: P('#26231F', '#1B1916', '#302C27', '#3A352F', '#F1ECE4', '#B3AA9E', '#46403A', '#F1ECE4', '#26231F', '#000000'),
  },
  {
    id: 'linen', name: 'Linen Atelier', cost: 8, music: 'calm',
    light: P('#EEE4D4', '#DDCFB9', '#F8F2E8', '#EAE0CF', '#33291F', '#75675A', '#D6C8B2', '#5B4632', '#F8F2E8', '#5A4430'),
    dark: P('#2A241D', '#1E1A15', '#342D25', '#3F372E', '#F2E9DC', '#B8AB98', '#4A4136', '#E8D9C2', '#2A241D', '#000000'),
  },
  {
    id: 'sage', name: 'Sage Studio', cost: 25, music: 'zen',
    light: P('#E8EAE2', '#D5D9CC', '#F6F7F2', '#E5E8DF', '#252A24', '#626B60', '#CDD3C6', '#3E5240', '#F6F7F2', '#3A4536'),
    dark: P('#212520', '#181B17', '#2A2F29', '#343A33', '#E9EDE5', '#A7B0A4', '#3E463C', '#C9D8C3', '#212520', '#000000'),
  },
  {
    id: 'clay', name: 'Terracotta Room', cost: 50, music: 'ocean',
    light: P('#F0E2D7', '#E2CBBB', '#FAF3EE', '#EFE1D7', '#33231B', '#7A6255', '#E0CBBC', '#A2492B', '#FFF7F2', '#6A3A24'),
    dark: P('#2A201B', '#1E1713', '#342822', '#40322A', '#F4E6DC', '#BFA698', '#4C3B31', '#E08A66', '#2A201B', '#000000'),
  },
  {
    id: 'gallery', name: 'Gallery White', cost: 85, music: 'star',
    light: P('#F5F5F2', '#E4E4DF', '#FFFFFF', '#EEEEEA', '#1F2022', '#64666A', '#DCDCD7', '#1F2022', '#FFFFFF', '#3C3F44'),
    dark: P('#1F2023', '#16171A', '#28292D', '#323338', '#EDEDEA', '#A9AAAD', '#3D3F44', '#EDEDEA', '#1F2023', '#000000'),
  },
  {
    id: 'stone', name: 'Warm Stone', cost: 130, music: 'zen',
    light: P('#E9E4DE', '#D6CEC5', '#F7F4F0', '#E7E1DA', '#2B2725', '#6C645E', '#D3CBC2', '#4A433E', '#F7F4F0', '#4A3E34'),
    dark: P('#252220', '#1A1817', '#2F2B29', '#3A3532', '#EEE9E4', '#AEA59E', '#443E3A', '#E3D9CF', '#252220', '#000000'),
  },
];

export interface CosmeticItem {
  id: string;
  name: string;
  cost: number;
}

export const SHAPE_ITEMS: (CosmeticItem & { shape: ShapeId })[] = [
  { id: 'classic', name: 'Test Tube', cost: 0, shape: 'classic' },
  { id: 'slim', name: 'Slim Vial', cost: 20, shape: 'slim' },
  { id: 'round', name: 'Round Vial', cost: 45, shape: 'round' },
  { id: 'beaker', name: 'Lab Beaker', cost: 110, shape: 'beaker' },
];

export const GLASS_ITEMS: (CosmeticItem & { frost: number; smoke: number; tintMix: number })[] = [
  { id: 'clear', name: 'Clear Glass', cost: 0, frost: 0, smoke: 0, tintMix: 0 },
  { id: 'frosted', name: 'Frosted Glass', cost: 15, frost: 0.55, smoke: 0, tintMix: 0 },
  { id: 'amber', name: 'Amber Glass', cost: 40, frost: 0, smoke: 0, tintMix: 1 },
  { id: 'smoked', name: 'Smoked Glass', cost: 80, frost: 0, smoke: 1, tintMix: 0 },
];

export type SupportKind = 'oak' | 'ceramic' | 'walnut' | 'marble' | 'steel';
export const SUPPORT_ITEMS: (CosmeticItem & { kind: SupportKind; top: string; front: string; grain: number })[] = [
  { id: 'oak', name: 'Oak Shelf', cost: 0, kind: 'oak', top: '#C9A57A', front: '#A9845A', grain: 1 },
  { id: 'ceramic', name: 'Glazed Ceramic', cost: 10, kind: 'ceramic', top: '#F4F1EA', front: '#DCD6CB', grain: 0 },
  { id: 'walnut', name: 'Walnut Shelf', cost: 30, kind: 'walnut', top: '#7A5236', front: '#5C3D27', grain: 1 },
  { id: 'marble', name: 'Marble Slab', cost: 60, kind: 'marble', top: '#EDEBE6', front: '#D2CEC6', grain: 2 },
  { id: 'steel', name: 'Brushed Steel', cost: 95, kind: 'steel', top: '#BFC2C4', front: '#9A9EA1', grain: 3 },
];

/** How a new pigment travels through a mixture before it evens out. */
export const MIXING_ITEMS: (CosmeticItem & { style: number; speed: number })[] = [
  { id: 'silk', name: 'Silk Swirl', cost: 0, style: 0, speed: 1 },
  { id: 'marble', name: 'Marbling', cost: 35, style: 1, speed: 0.8 },
  { id: 'bloom', name: 'Ink Bloom', cost: 70, style: 2, speed: 0.7 },
];

export const AMBIENT_ITEMS: CosmeticItem[] = [
  { id: 'theme', name: 'Match Environment', cost: 0 },
  { id: 'calm', name: 'Morning Studio', cost: 0 },
  { id: 'zen', name: 'Slow Garden', cost: 20 },
  { id: 'rain', name: 'Rain on Glass', cost: 40 },
  { id: 'ocean', name: 'Low Tide', cost: 65 },
  { id: 'star', name: 'Night Window', cost: 120 },
];

export type CosmeticSlot = 'theme' | 'support' | 'shape' | 'glass' | 'mixing' | 'ambient';

export const SLOT_ITEMS: Record<CosmeticSlot, CosmeticItem[]> = {
  theme: THEMES,
  support: SUPPORT_ITEMS,
  shape: SHAPE_ITEMS,
  glass: GLASS_ITEMS,
  mixing: MIXING_ITEMS,
  ambient: AMBIENT_ITEMS,
};

export const SLOT_LABELS: Record<CosmeticSlot, string> = {
  theme: 'Environments', support: 'Surfaces', shape: 'Containers', glass: 'Glass', mixing: 'Mixing Effects', ambient: 'Ambience',
};

export const DEFAULT_COSMETICS: Record<CosmeticSlot, string> = { theme: 'studio', support: 'oak', shape: 'classic', glass: 'clear', mixing: 'silk', ambient: 'theme' };

/** Ids from the 1.x cosmetics that map onto the new catalogue. */
export const LEGACY_COSMETIC_IDS: Record<string, Record<string, string>> = {
  theme: { midnight: 'studio', classic: 'linen', neon: 'gallery', pastel: 'sage', ocean: 'clay', space: 'gallery', minimal: 'gallery', zen: 'stone' },
  glass: { prism: 'smoked' },
  ambient: { pulse: 'calm' },
};

export function themeById(id: string): Theme {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}
