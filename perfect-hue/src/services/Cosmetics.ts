import type { ShapeId } from '../rendering/TubeShape';

export interface Theme {
  id: string;
  name: string;
  cost: number;
  top: string;
  bottom: string;
  glowA: string;
  glowB: string;
  particle: string;
  shelf: string;
  glassTint: string;
  accent: string;
  light: boolean; // light background → dark UI ink
  music: string;
}

export const THEMES: Theme[] = [
  { id: 'midnight', name: 'Midnight Lab', cost: 0, top: '#1d1650', bottom: '#080b24', glowA: '#4a2a92', glowB: '#163c86', particle: '#b9a8ff', shelf: '#2a2470', glassTint: '#cfd8ff', accent: '#9d8cff', light: false, music: 'calm' },
  { id: 'classic', name: 'Classic Laboratory', cost: 6, top: '#16364a', bottom: '#07141d', glowA: '#1f6a7a', glowB: '#2c4a6e', particle: '#a8f0ff', shelf: '#1c4a5c', glassTint: '#d9f6ff', accent: '#5fd8e8', light: false, music: 'calm' },
  { id: 'neon', name: 'Neon Night', cost: 30, top: '#24063a', bottom: '#05010f', glowA: '#a0177a', glowB: '#0d5aa8', particle: '#ff6ad5', shelf: '#3a0e58', glassTint: '#ffd6f6', accent: '#ff5fc8', light: false, music: 'pulse' },
  { id: 'pastel', name: 'Pastel Dream', cost: 60, top: '#f6e9ff', bottom: '#dfe7ff', glowA: '#ffd3e8', glowB: '#c8f1ff', particle: '#ffffff', shelf: '#d7cdf5', glassTint: '#8f88c8', accent: '#8a6cff', light: true, music: 'zen' },
  { id: 'ocean', name: 'Deep Ocean', cost: 95, top: '#0b3a5c', bottom: '#021220', glowA: '#0d6e8e', glowB: '#123a7a', particle: '#8ff4ff', shelf: '#0e4560', glassTint: '#c8f7ff', accent: '#45d2f0', light: false, music: 'ocean' },
  { id: 'space', name: 'Cosmic Space', cost: 135, top: '#120a2e', bottom: '#010006', glowA: '#3a1a7a', glowB: '#7a1a4a', particle: '#ffffff', shelf: '#1e1446', glassTint: '#e6dcff', accent: '#c59bff', light: false, music: 'star' },
  { id: 'minimal', name: 'Minimal White', cost: 180, top: '#ffffff', bottom: '#e9ecf3', glowA: '#ffffff', glowB: '#dfe6f5', particle: '#c6cede', shelf: '#d6dbe7', glassTint: '#7d8aa8', accent: '#4a5bd8', light: true, music: 'zen' },
  { id: 'zen', name: 'Japanese Zen', cost: 230, top: '#f3e8d6', bottom: '#d9c8ab', glowA: '#ffe2c4', glowB: '#e7c9a7', particle: '#ffb7c5', shelf: '#b89a74', glassTint: '#6b5a48', accent: '#c4553f', light: true, music: 'zen' },
];

export interface CosmeticItem {
  id: string;
  name: string;
  cost: number;
}

export const SHAPE_ITEMS: (CosmeticItem & { shape: ShapeId })[] = [
  { id: 'classic', name: 'Classic Tube', cost: 0, shape: 'classic' },
  { id: 'slim', name: 'Slim Vial', cost: 20, shape: 'slim' },
  { id: 'round', name: 'Rounded Vial', cost: 45, shape: 'round' },
  { id: 'beaker', name: 'Lab Beaker', cost: 110, shape: 'beaker' },
];

export const GLASS_ITEMS: (CosmeticItem & { frost: number; iridescence: number; tintMix: number })[] = [
  { id: 'clear', name: 'Clear Glass', cost: 0, frost: 0, iridescence: 0, tintMix: 0 },
  { id: 'frosted', name: 'Frosted Glass', cost: 15, frost: 0.55, iridescence: 0, tintMix: 0 },
  { id: 'amber', name: 'Amber Tint', cost: 40, frost: 0, iridescence: 0, tintMix: 1 },
  { id: 'prism', name: 'Prism Glass', cost: 80, frost: 0, iridescence: 0.9, tintMix: 0 },
];

export const POUR_ITEMS: (CosmeticItem & { sparkle: number })[] = [
  { id: 'smooth', name: 'Silk Stream', cost: 0, sparkle: 0 },
  { id: 'sparkle', name: 'Glitter Stream', cost: 35, sparkle: 1 },
];

export const PARTICLE_ITEMS: CosmeticItem[] = [
  { id: 'confetti', name: 'Confetti', cost: 0 },
  { id: 'petals', name: 'Petals', cost: 25 },
  { id: 'stars', name: 'Stardust', cost: 55 },
];

export const AMBIENT_ITEMS: CosmeticItem[] = [
  { id: 'theme', name: 'Match Theme', cost: 0 },
  { id: 'calm', name: 'Lab Calm', cost: 0 },
  { id: 'ocean', name: 'Ocean Drift', cost: 50 },
  { id: 'star', name: 'Starlight', cost: 120 },
  { id: 'zen', name: 'Zen Garden', cost: 75 },
  { id: 'pulse', name: 'Soft Pulse', cost: 30 },
];

export type CosmeticSlot = 'theme' | 'shape' | 'glass' | 'pour' | 'particles' | 'ambient';

export const SLOT_ITEMS: Record<CosmeticSlot, CosmeticItem[]> = {
  theme: THEMES,
  shape: SHAPE_ITEMS,
  glass: GLASS_ITEMS,
  pour: POUR_ITEMS,
  particles: PARTICLE_ITEMS,
  ambient: AMBIENT_ITEMS,
};

export const SLOT_LABELS: Record<CosmeticSlot, string> = {
  theme: 'Backgrounds', shape: 'Tube Shapes', glass: 'Glass Styles', pour: 'Pouring Effects', particles: 'Completion Effects', ambient: 'Ambient Sound',
};

export function themeById(id: string): Theme {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}
