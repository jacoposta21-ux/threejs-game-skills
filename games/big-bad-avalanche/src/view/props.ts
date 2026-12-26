import type * as THREE from 'three';
import type { PropId } from '../sim/config';
import { Kit } from './geo';
import type { Palette } from './palette';

/*
 * Prop conventions: y up, base at y=0. The camera looks downhill (-Z), so +Z is the face players see.
 * Vehicles drive towards +X; skiers face -Z.
 */
type Build = (k: Kit, p: Palette) => void;
const PI = Math.PI;

// --- shared parts -----------------------------------------------------------
function windowGrid(k: Kit, p: Palette, w: number, d: number, y0: number, h: number, cols: number, rows: number, size: [number, number]): void {
  for (let r = 0; r < rows; r += 1) for (let c = 0; c < cols; c += 1) {
    const x = ((c + 0.5) / cols - 0.5) * w * 0.86;
    const y = y0 + (r + 0.5) * (h / rows) - size[1] / 2;
    k.box(size[0], size[1], 0.1, p.window, x, y, d / 2, { glow: p.windowGlow });
    k.box(size[0] + 0.22, 0.12, 0.16, p.trim, x, y - 0.12, d / 2);
  }
}

/** Snow cap on a gable roof, or icing with gumdrops, or bare thatch with embers. */
function capRoof(k: Kit, p: Palette, w: number, h: number, d: number, y: number, color: string): void {
  k.roof(w, h, d, color, 0, y, 0);
  if (p.key === 'magma') {
    for (const s of [-1, 1]) k.box(w * 1.02, 0.22, 0.24, p.woodDark, 0, y - 0.1, s * d * 0.5);
    k.cone(0.24, 0.6, 5, p.accent, w * 0.5, y + h * 0.95, 0, { glow: 0.9 });
    return;
  }
  k.roof(w * 0.94, h * 0.9, d * 0.8, p.cap, 0, y + h * 0.2, 0, { jitter: 0.015 });
  if (p.key === 'sugar') {
    const n = Math.max(3, Math.round(w / 1.5));
    for (let i = 0; i < n; i += 1) k.ico(0.28, 0, [p.accent, p.gold, p.leaf[1]][i % 3], ((i + 0.5) / n - 0.5) * w, y + 0.12, d * 0.49);
  }
}

function person(k: Kit, coat: string, pants: string, hat: string): void {
  k.box(0.2, 0.62, 0.24, pants, -0.17, 0, 0).box(0.2, 0.62, 0.24, pants, 0.17, 0, 0);
  k.box(0.66, 0.66, 0.4, coat, 0, 0.58, 0);
  k.box(0.17, 0.56, 0.2, coat, -0.42, 0.64, -0.12, { r: [-0.5, 0, 0.25] }).box(0.17, 0.56, 0.2, coat, 0.42, 0.64, -0.12, { r: [-0.5, 0, -0.25] });
  k.ico(0.27, 1, '#ffcfa3', 0, 1.48, 0);
  k.cone(0.3, 0.42, 7, hat, 0, 1.56, 0).ico(0.1, 0, '#ffffff', 0, 2, 0);
}

function wheels(k: Kit, xs: number[], w: number, r: number): void {
  for (const x of xs) for (const s of [-1, 1]) {
    k.cyl(r, r, 0.3, 8, '#2b3142', x, r, s * w, { r: [PI / 2, 0, 0] });
    k.cyl(r * 0.5, r * 0.5, 0.34, 6, '#d6dce6', x, r, s * w, { r: [PI / 2, 0, 0] });
  }
}

function pine(k: Kit, p: Palette, h: number, r: number, tiers: number, tint: number): void {
  k.cyl(r * 0.16, r * 0.24, h * 0.24, 6, p.trunk);
  for (let i = 0; i < tiers; i += 1) {
    const t = i / tiers;
    const rr = r * (1 - t * 0.68);
    const hh = (h * 0.78) / tiers * 1.55;
    const y = h * 0.17 + t * h * 0.72;
    k.cone(rr, hh, 7, p.leaf[(i + tint) % 3], 0, y, 0, { r: [0, i * 0.7, 0] as [number, number, number] });
    // Snow only on the windward half of each tier keeps the green readable.
    k.cone(rr * 0.74, hh * 0.62, 7, p.cap, 0.05 * r, y + hh * 0.2, 0.05 * r, { r: [0, i * 0.7 + 0.3, 0], jitter: 0.02 });
  }
}

function palm(k: Kit, p: Palette, h: number, r: number): void {
  for (let i = 0; i < 4; i += 1) k.cyl(r * 0.13, r * 0.17, h * 0.24, 6, i % 2 ? p.trunk : p.woodDark, Math.sin(i * 0.5) * 0.2 * r, i * h * 0.22, 0);
  for (let i = 0; i < 7; i += 1) {
    const a = (i / 7) * PI * 2;
    k.box(r * 1.15, 0.12, r * 0.34, p.leaf[i % 3], Math.cos(a) * r * 0.62, h * 0.87, Math.sin(a) * r * 0.62, { r: [0, -a, -0.42] });
  }
  k.ico(r * 0.17, 0, p.accent, 0.12, h * 0.85, 0.2, { glow: 0.6 }).ico(r * 0.15, 0, p.gold, -0.2, h * 0.84, -0.1, { glow: 0.5 });
}

function lollipop(k: Kit, p: Palette, h: number, r: number, c1: string, c2: string): void {
  k.cyl(0.11 * r, 0.11 * r, h * 0.62, 6, p.trunk);
  k.cyl(r, r, r * 0.42, 14, c1, 0, h * 0.62 + r * 0.55, 0, { r: [PI / 2, 0, 0] });
  k.torus(r * 0.68, r * 0.13, 14, c2, 0, h * 0.62 + r * 0.55, r * 0.2).torus(r * 0.3, r * 0.12, 10, c2, 0, h * 0.62 + r * 0.55, r * 0.22);
}

function candyCane(k: Kit, p: Palette, h: number, r: number): void {
  const n = 7;
  for (let i = 0; i < n; i += 1) k.cyl(r * 0.24, r * 0.24, (h * 0.74) / n, 8, i % 2 ? '#ffffff' : p.accent, 0, (i * h * 0.74) / n, 0);
  for (let i = 0; i <= 6; i += 1) {
    const a = PI - (i / 6) * PI * 1.05;
    k.ico(r * 0.27, 0, i % 2 ? '#ffffff' : p.accent, r * 0.62 + Math.cos(a) * r * 0.62, h * 0.74 + Math.sin(a) * r * 0.75, 0);
  }
}

function tower(k: Kit, p: Palette, w: number, d: number, h: number, tint: number): void {
  const glass = p.glass[tint % p.glass.length];
  const frame = p.key === 'magma' ? p.concrete : p.trim;
  k.box(w * 1.08, 2.2, d * 1.08, p.concrete);
  k.box(w * 0.4, 1.6, 0.3, p.window, 0, 0, d * 0.55, { glow: p.windowGlow });
  k.box(w, h - 2.2, d, glass, 0, 2.2, 0, { glow: p.key === 'magma' ? 0.12 : 0.05 });
  const floors = Math.round((h - 2.2) / 2.5);
  for (let i = 0; i <= floors; i += 1) k.box(w * 1.05, 0.42, d * 1.05, frame, 0, 2.2 + (i * (h - 2.4)) / floors, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(0.7, h - 2.2, 0.7, frame, sx * w * 0.5, 2.2, sz * d * 0.5);
  for (const sz of [-1, 1]) k.box(0.4, h - 2.2, 0.3, frame, 0, 2.2, sz * d * 0.5);
  for (const sx of [-1, 1]) k.box(0.3, h - 2.2, 0.4, frame, sx * w * 0.5, 2.2, 0);
  // Lit offices: enough to read as a lived-in building.
  for (let i = 0; i < floors; i += 1) {
    const x = (((i * 37) % 5) / 5 - 0.4) * w * 0.8;
    k.box(w * 0.18, 1.5, 0.12, p.window, x, 2.9 + (i * (h - 2.4)) / floors, d * 0.505, { glow: p.windowGlow });
  }
  k.box(w * 0.8, 0.5, d * 0.8, p.cap, 0, h + 0.2, 0);
}

const B: Record<PropId, Build> = {
  drift: (k, p) => {
    const g = p.key === 'magma' ? 0.75 : 0;
    k.ico(1, 1, p.snow, 0, 0.1, 0, { s: [1.5, 0.72, 1.25], lump: 0.14, jitter: 0.02, glow: g });
    k.ico(0.7, 1, p.snowShade, 0.85, 0.05, 0.35, { s: [1.1, 0.66, 1], lump: 0.14, jitter: 0.02, glow: g });
    k.ico(0.55, 1, p.snow, -0.85, 0.05, 0.4, { s: [1.1, 0.7, 1], lump: 0.14, jitter: 0.02, glow: g });
  },
  cornice: (k, p) => {
    const g = p.key === 'magma' ? 0.75 : 0;
    k.ico(2.6, 1, p.snow, 0, 0.1, 0, { s: [1.2, 0.85, 1], lump: 0.12, jitter: 0.02, glow: g });
    k.ico(1.6, 1, p.snowShade, 2, 0, 0.6, { s: [1, 0.85, 1], lump: 0.14, jitter: 0.02, glow: g }).ico(1.5, 1, p.snow, -2, 0, 0.7, { s: [1, 0.9, 1], lump: 0.14, jitter: 0.02, glow: g });
    // Blue sparkle flags it as the good stuff.
    k.cone(0.34, 1.2, 4, p.ice, 0, 2, 0.2, { glow: 0.5 }).cone(0.26, 0.9, 4, p.ice, 0.7, 1.7, 0.6, { r: [0.2, 0, -0.4], glow: 0.5 }).cone(0.26, 0.9, 4, p.ice, -0.8, 1.7, 0.4, { r: [0.1, 0, 0.4], glow: 0.5 });
  },
  sapling: (k, p) => {
    if (p.key === 'sugar') { k.cyl(0.07, 0.07, 1, 5, p.trunk).ico(0.36, 0, p.leaf[1], 0, 1.15, 0).ico(0.24, 0, p.leaf[1], 0.3, 0.75, 0.1); return; }
    if (p.key === 'magma') { k.cyl(0.05, 0.12, 0.8, 5, p.rockDark).ico(0.4, 0, p.accent, 0, 0.95, 0, { glow: 0.5, lump: 0.3 }).ico(0.24, 0, p.gold, 0.1, 1.25, 0, { glow: 0.8 }); return; }
    pine(k, p, 1.8, 0.62, 2, 0);
  },
  snowman: (k, p) => {
    if (p.key === 'magma') {
      k.box(0.95, 1.9, 0.8, p.wood).box(1.15, 0.35, 0.95, p.woodDark, 0, 1.9, 0).box(0.26, 0.26, 0.1, p.window, -0.24, 1.35, 0.42, { glow: 1 }).box(0.26, 0.26, 0.1, p.window, 0.24, 1.35, 0.42, { glow: 1 });
      k.box(0.7, 0.32, 0.12, p.accent, 0, 0.7, 0.42, { glow: 0.5 }).cone(0.3, 0.7, 5, p.leaf[0], 0, 2.2, 0);
      return;
    }
    k.ico(0.72, 1, p.snow, 0, 0.55, 0, { jitter: 0.02 }).ico(0.52, 1, p.snow, 0, 1.38, 0, { jitter: 0.02 }).ico(0.36, 1, p.snow, 0, 2, 0, { jitter: 0.02 });
    k.cone(0.09, 0.45, 5, '#ff8a2a', 0, 2, 0.5, { r: [PI / 2, 0, 0] }).box(0.09, 0.09, 0.06, '#26304a', -0.13, 2.1, 0.31).box(0.09, 0.09, 0.06, '#26304a', 0.13, 2.1, 0.31);
    k.cyl(0.42, 0.42, 0.18, 8, p.accent, 0, 1.68, 0).box(0.16, 0.5, 0.08, p.accent, 0.2, 1.25, 0.45);
    k.cyl(0.46, 0.46, 0.08, 8, '#26304a', 0, 2.28, 0).cyl(0.3, 0.3, 0.42, 8, '#26304a', 0, 2.34, 0);
    k.box(0.9, 0.07, 0.07, p.trunk, 0.75, 1.45, 0, { r: [0, 0, 0.5] }).box(0.9, 0.07, 0.07, p.trunk, -0.75, 1.45, 0, { r: [0, 0, -0.5] });
  },
  goat: (k, p) => {
    const c = p.key === 'sugar' ? '#ffb3d1' : p.key === 'magma' ? '#d9603a' : '#f4efe4';
    k.box(1.3, 0.72, 0.62, c, 0, 0.6, 0).box(0.46, 0.5, 0.42, c, 0.82, 1.12, 0, { r: [0, 0, -0.2] }).box(0.3, 0.26, 0.3, '#e3d6c2', 1.1, 1.08, 0);
    for (const x of [-0.45, 0.45]) for (const z of [-0.2, 0.2]) k.box(0.16, 0.65, 0.16, '#6b5a4c', x, 0, z);
    k.cone(0.1, 0.62, 5, '#8b7355', 0.68, 1.72, 0.16, { r: [0, 0, 0.7] }).cone(0.1, 0.62, 5, '#8b7355', 0.68, 1.72, -0.16, { r: [0, 0, 0.7] });
    k.cone(0.12, 0.4, 5, c, 1.02, 0.86, 0, { r: [PI, 0, 0] }).ico(0.17, 0, c, -0.72, 1.12, 0);
  },
  rock: (k, p) => {
    k.ico(1.15, 0, p.rock, 0, 0.5, 0, { s: [1.1, 0.95, 0.95], lump: 0.3, jitter: 0.09 }).ico(0.6, 0, p.rockDark, 0.9, 0.2, 0.4, { lump: 0.3, jitter: 0.09 });
    k.ico(0.72, 0, p.cap, -0.05, 1.22, -0.05, { s: [1.05, 0.38, 0.95], lump: 0.2, jitter: 0.02 });
    if (p.key === 'magma') k.box(0.9, 0.14, 0.14, p.accent, 0.05, 0.55, 0.95, { r: [0, 0, 0.5], glow: 1 });
  },
  boulder: (k, p) => {
    k.ico(2.2, 0, p.rock, 0, 1.2, 0, { s: [1.05, 1.02, 0.95], lump: 0.26, jitter: 0.09 }).ico(1.2, 0, p.rockDark, 1.7, 0.5, 0.7, { lump: 0.3, jitter: 0.09 }).ico(0.9, 0, p.rock, -1.7, 0.4, 0.9, { lump: 0.3, jitter: 0.09 });
    k.ico(1.5, 0, p.cap, -0.1, 2.75, -0.1, { s: [1.05, 0.36, 0.95], lump: 0.2, jitter: 0.02 });
    if (p.key === 'magma') k.box(2, 0.2, 0.2, p.accent, 0.1, 1.2, 1.95, { r: [0, 0, 0.6], glow: 1 }).box(1.2, 0.18, 0.2, p.gold, -0.5, 1.7, 1.75, { r: [0, 0, -0.9], glow: 1 });
  },
  icespike: (k, p) => {
    const g = p.key === 'magma' ? 0.35 : 0.22;
    k.cone(0.95, 4.4, 5, p.ice, 0, 0, 0, { glow: g, jitter: 0.12 }).cone(0.6, 2.8, 5, p.ice, 0.95, 1.2, 0.3, { r: [0.1, 0, -0.38], glow: g, jitter: 0.12 }).cone(0.52, 2.3, 5, p.ice, -0.85, 1, 0.35, { r: [0.1, 0.4, 0.42], glow: g, jitter: 0.12 });
    k.ico(1.15, 0, p.snow, 0, 0, 0, { s: [1.2, 0.34, 1.1], lump: 0.2 });
  },
  igloo: (k, p) => {
    const c = p.key === 'magma' ? p.rock : p.snow;
    k.ico(2.05, 1, c, 0, 0, 0, { s: [1, 0.95, 1], jitter: 0.05 });
    for (let i = 0; i < 3; i += 1) k.torus(2.05 * Math.cos(i * 0.42 + 0.12), 0.05, 14, p.snowShade, 0, 2.0 * Math.sin(i * 0.42 + 0.12), 0, { r: [PI / 2, 0, 0], glow: p.key === 'magma' ? 0.8 : 0 });
    k.cyl(0.95, 0.95, 1.5, 9, c, 0, 0.3, 1.9, { r: [PI / 2, 0, 0] }).cyl(0.62, 0.62, 1.56, 9, '#26304a', 0, 0.35, 1.9, { r: [PI / 2, 0, 0] });
    k.box(0.08, 1.4, 0.08, p.woodDark, 0.9, 1.6, 0).box(0.7, 0.4, 0.06, p.accent, 1.28, 2.5, 0);
  },
  pineS: (k, p) => { if (p.key === 'sugar') lollipop(k, p, 3.4, 0.86, p.leaf[0], '#ffffff'); else if (p.key === 'magma') { k.cyl(0.12, 0.2, 1.1, 5, p.trunk); for (let i = 0; i < 4; i += 1) k.ico(0.62 - i * 0.08, 0, p.leaf[i % 3], Math.sin(i * 2.4) * 0.42, 1.2 + i * 0.5, Math.cos(i * 2.4) * 0.42, { lump: 0.25 }); } else pine(k, p, 3.4, 0.95, 3, 0); },
  pineM: (k, p) => { if (p.key === 'sugar') candyCane(k, p, 5.4, 1.25); else if (p.key === 'magma') palm(k, p, 5.6, 1.9); else pine(k, p, 5.6, 1.35, 3, 1); },
  pineL: (k, p) => {
    if (p.key === 'sugar') { k.cyl(0.24, 0.34, 4.4, 7, p.trunk); const c = [p.leaf[0], '#ffb3dd', '#a8e6ff']; for (let i = 0; i < 6; i += 1) k.ico(1.5 - i * 0.14, 1, c[i % 3], Math.sin(i * 2.2) * 0.85, 4.6 + i * 0.68, Math.cos(i * 2.2) * 0.85, { lump: 0.16, jitter: 0.03 }); } else if (p.key === 'magma') palm(k, p, 8.6, 2.7);
    else pine(k, p, 8.6, 1.9, 4, 2);
  },
  deer: (k, p) => {
    const c = p.key === 'sugar' ? '#e89a5c' : '#b06a3a';
    k.box(1.5, 0.66, 0.52, c, 0, 0.85, 0).box(0.32, 0.85, 0.32, c, 0.78, 1.25, 0, { r: [0, 0, -0.35] }).box(0.56, 0.34, 0.32, c, 1.12, 1.95, 0).box(0.14, 0.14, 0.2, '#2b2430', 1.42, 2, 0);
    for (const x of [-0.55, 0.5]) for (const z of [-0.17, 0.17]) k.box(0.13, 0.95, 0.13, '#7d4a28', x, 0, z);
    for (const z of [-1, 1]) k.box(0.07, 0.7, 0.07, '#ead9b8', 0.95, 2.25, z * 0.18, { r: [z * 0.5, 0, 0.2] }).box(0.07, 0.4, 0.07, '#ead9b8', 1.1, 2.55, z * 0.38, { r: [z * 0.2, 0, -0.7] });
    k.ico(0.16, 0, '#ffffff', -0.8, 1.35, 0);
  },
  tent: (k, p) => {
    k.roof(2.6, 1.75, 2.5, p.key === 'sugar' ? p.leaf[1] : '#ff9a2e', 0, 0, 0, { r: [0, PI / 2, 0] }).roof(2.64, 0.5, 0.72, p.cap, 0, 1.3, 0, { r: [0, PI / 2, 0] });
    k.box(0.9, 1.05, 0.08, '#4a2c1c', 0, 0, 1.3).cyl(0.42, 0.5, 0.16, 7, p.rockDark, 1.5, 0, 1.4).cone(0.24, 0.6, 5, p.gold, 1.5, 0.14, 1.4, { glow: 0.9 });
  },
  logs: (k, p) => {
    const cols = p.key === 'sugar' ? ['#e2a662', '#f3c98a'] : [p.wood, p.woodDark];
    const rows: [number, number][] = [[-0.62, 0.32], [0, 0.32], [0.62, 0.32], [-0.31, 0.86], [0.31, 0.86], [0, 1.38]];
    rows.forEach(([z, y], i) => { k.cyl(0.31, 0.31, 3, 7, cols[i % 2], 0, y, z, { r: [0, 0, PI / 2] }); k.cyl(0.2, 0.2, 3.06, 7, '#f0cf98', 0, y, z, { r: [0, 0, PI / 2] }); });
    k.box(2.6, 0.12, 0.5, p.cap, 0, 1.68, 0);
    for (const x of [-1.2, 1.2]) k.box(0.14, 1.5, 0.14, p.woodDark, x, 0, 1.02);
  },
  bear: (k, p) => {
    const c = p.key === 'sugar' ? '#c9763f' : p.key === 'magma' ? '#5a3a4a' : '#6e4a34';
    k.ico(1, 1, c, 0, 1, 0, { s: [1.2, 0.86, 0.8], lump: 0.06 }).ico(0.56, 1, c, 1.15, 1.5, 0).box(0.42, 0.3, 0.36, '#d6a878', 1.58, 1.26, 0).box(0.14, 0.12, 0.18, '#221a1c', 1.8, 1.45, 0);
    for (const x of [-0.62, 0.62]) for (const z of [-0.4, 0.4]) k.cyl(0.24, 0.26, 0.75, 6, c, x, 0, z);
    k.ico(0.18, 0, c, 1.0, 2.02, 0.32).ico(0.18, 0, c, 1.0, 2.02, -0.32).ico(0.16, 0, c, -1.2, 1.3, 0);
  },
  cabin: (k, p) => {
    for (let i = 0; i < 5; i += 1) k.box(4.7, 0.5, 3.9, i % 2 ? p.wood : p.woodDark, 0, i * 0.5, 0);
    capRoof(k, p, 5.6, 2.1, 5.2, 2.45, p.roofs[p.key === 'frost' ? 0 : 1]);
    k.box(1, 1.7, 0.14, p.door, -0.9, 0, 1.98).box(1.1, 0.85, 0.12, p.window, 1, 1, 1.98, { glow: p.windowGlow }).box(1.34, 0.12, 0.2, p.trim, 1, 0.9, 2).box(0.1, 0.85, 0.16, p.trim, 1, 1, 2);
    k.box(0.75, 2.2, 0.75, p.rock, 1.6, 2.7, -0.9).box(0.9, 0.24, 0.9, p.cap, 1.6, 4.85, -0.9);
    k.box(4.4, 0.22, 1.1, p.woodDark, 0, 0, 2.5);
  },
  skier: (k, p) => {
    person(k, ['#ff3d5a', '#ff3d7f', '#38e0ff'][p.key === 'frost' ? 0 : p.key === 'sugar' ? 1 : 2], '#2b3a66', p.gold);
    k.box(0.15, 0.07, 1.9, '#ffd23e', -0.19, 0, -0.1).box(0.15, 0.07, 1.9, '#ffd23e', 0.19, 0, -0.1);
    k.box(0.05, 1.2, 0.05, '#59657d', -0.58, 0.2, 0.2, { r: [0.5, 0, 0] }).box(0.05, 1.2, 0.05, '#59657d', 0.58, 0.2, 0.2, { r: [0.5, 0, 0] });
  },
  snowmobile: (k, p) => {
    k.box(0.9, 0.5, 2, p.accent, 0, 0.38, 0).box(0.8, 0.45, 0.9, p.accent, 0, 0.8, -0.65, { r: [0.3, 0, 0] }).box(0.7, 0.24, 1, '#2b3142', 0, 0.85, 0.45).box(0.7, 0.4, 0.06, '#bfe6ff', 0, 1.2, -0.62, { r: [-0.5, 0, 0] });
    k.box(0.5, 0.36, 1.7, '#2b3142', 0, 0.04, 0.25).box(0.2, 0.08, 1.2, p.gold, -0.55, 0.05, -0.95).box(0.2, 0.08, 1.2, p.gold, 0.55, 0.05, -0.95);
    k.box(0.56, 0.7, 0.4, '#3a6fe0', 0, 1.05, 0.35).ico(0.27, 1, '#ffd23e', 0, 1.98, 0.3);
  },
  cannon: (k, p) => {
    k.box(1.4, 0.24, 1.4, p.metalDark).cyl(0.16, 0.2, 1, 6, p.metalDark, 0, 0.2, 0).cyl(0.62, 0.72, 1.5, 10, p.gold, 0, 1.65, -0.1, { r: [PI / 2 - 0.4, 0, 0] }).cyl(0.5, 0.5, 1.56, 10, '#2b3142', 0, 1.65, -0.1, { r: [PI / 2 - 0.4, 0, 0] });
    k.torus(0.66, 0.08, 10, p.metal, 0, 1.96, -0.82, { r: [-0.4, 0, 0] });
  },
  kiosk: (k, p) => {
    k.box(2.8, 1.1, 2.2, p.walls[2]).box(2.8, 0.18, 2.6, p.trim, 0, 1.1, 0).box(0.18, 1.2, 2, p.wood, -1.3, 1.2, 0).box(0.18, 1.2, 2, p.wood, 1.3, 1.2, 0).box(2.6, 1.1, 0.16, p.window, 0, 1.25, -0.8, { glow: p.windowGlow });
    for (let i = 0; i < 6; i += 1) k.box(0.54, 0.16, 2.9, i % 2 ? '#ffffff' : p.accent, -1.36 + i * 0.545, 2.4, 0.1, { r: [0.18, 0, 0] });
    k.cyl(0.42, 0.32, 0.6, 8, '#ffffff', 0, 2.75, 0).ico(0.36, 0, p.woodDark, 0, 3.32, 0, { s: [1, 0.4, 1] }).box(3, 0.16, 1.2, p.cap, 0, 2.62, -0.8);
  },
  snowcat: (k, p) => {
    k.box(2.6, 1, 3.4, p.accent, 0, 0.8, 0).box(2.2, 1.2, 1.5, '#ffffff', 0, 1.8, -0.5).box(2.0, 0.9, 1.56, '#6fc3f2', 0, 1.95, -0.5, { glow: 0.12 }).box(2.24, 0.2, 1.6, p.accent, 0, 3, -0.5);
    for (const s of [-1, 1]) { k.box(0.8, 0.95, 4, '#2b3142', s * 1.55, 0, 0); for (let i = 0; i < 4; i += 1) k.cyl(0.32, 0.32, 0.86, 7, p.metal, s * 1.55, 0.5, -1.4 + i * 0.94, { r: [0, 0, PI / 2] }); }
    k.box(4.4, 1.1, 0.3, p.gold, 0, 0.1, -2.5, { r: [0.25, 0, 0] }).box(0.3, 0.3, 0.3, p.gold, 0, 3.2, -0.5, { glow: 1 });
  },
  pylon: (k, p) => {
    k.cyl(0.8, 1, 0.7, 8, p.concrete).cyl(0.26, 0.42, 10, 7, p.metalDark, 0, 0.6, 0).box(4.4, 0.34, 0.5, p.gold, 0, 10.2, 0);
    for (const s of [-1, 1]) k.cyl(0.34, 0.34, 0.3, 8, p.metal, s * 1.9, 10.7, 0, { r: [PI / 2, 0, 0] }).box(0.12, 1.6, 0.12, p.metalDark, s * 1.9, 8.5, 0).box(1.5, 0.16, 0.6, p.accent, s * 1.9, 8.1, 0).box(1.5, 0.75, 0.14, p.accent, s * 1.9, 8.2, 0.3);
    for (let i = 0; i < 3; i += 1) k.box(0.9, 0.5, 0.9, i % 2 ? '#ffffff' : p.accent, 0, 1 + i * 0.5, 0);
  },
  chalet: (k, p) => {
    k.box(6.4, 1.5, 5.4, p.rock).box(6.2, 2.4, 5.2, p.wood, 0, 1.5, 0);
    capRoof(k, p, 8, 3.1, 7.4, 3.85, p.roofs[1]);
    k.box(1.2, 1.5, 0.16, p.door, 0, 0, 2.74);
    for (const x of [-2, 0, 2]) k.box(1.1, 1.1, 0.14, p.window, x, 2.2, 2.64, { glow: p.windowGlow }).box(1.3, 0.24, 0.3, p.leaf[0], x, 1.92, 2.72);
    k.box(6.8, 0.18, 1.2, p.woodDark, 0, 1.55, 3.1);
    for (let i = 0; i < 8; i += 1) k.box(0.12, 0.6, 0.12, p.trim, -3.2 + i * 0.91, 1.7, 3.6);
    k.box(6.8, 0.12, 0.16, p.trim, 0, 2.3, 3.6).box(1, 2.6, 1, p.rock, 2.2, 5.1, -1).box(1.2, 0.3, 1.2, p.cap, 2.2, 7.6, -1);
  },
  station: (k, p) => {
    k.box(9, 3.4, 7, p.concrete).box(9.2, 0.3, 7.2, p.trim, 0, 3.4, 0).box(8.6, 1.7, 0.16, p.glass[0], 0, 1.1, 3.52, { glow: 0.25 });
    for (let i = 0; i < 5; i += 1) k.box(0.22, 1.9, 0.24, p.metalDark, -4 + i * 2, 1, 3.54);
    k.box(10, 0.7, 8, p.accent, 0, 3.7, 0, { r: [-0.09, 0, 0] }).box(9.4, 0.4, 7, p.cap, 0, 4.4, -0.3, { r: [-0.09, 0, 0] });
    k.cyl(1.9, 1.9, 0.5, 14, p.gold, 0, 5.4, 0).cyl(0.4, 0.4, 2, 8, p.metalDark, 0, 4.4, 0).torus(1.9, 0.14, 14, p.metalDark, 0, 5.9, 0, { r: [PI / 2, 0, 0] });
    k.box(2, 1.8, 1.8, p.accent, 2.4, 5.4, 2.2).box(1.8, 1, 1.86, '#bfe6ff', 2.4, 5.9, 2.2, { glow: 0.2 });
  },
  villager: (k, p) => person(k, p.key === 'sugar' ? '#46c8b5' : p.key === 'magma' ? '#ffd23e' : '#3f8fe0', '#4b3a5c', p.accent),
  cow: (k, p) => {
    const spot = p.key === 'sugar' ? '#ff8fc0' : '#3b3344';
    k.box(2, 1, 0.95, '#fffaf2', 0, 0.7, 0).box(0.7, 0.5, 0.99, spot, -0.35, 1, 0).box(0.42, 0.42, 0.99, spot, 0.55, 0.78, 0);
    k.box(0.62, 0.62, 0.6, '#fffaf2', 1.25, 1.35, 0).box(0.3, 0.36, 0.5, '#ffb3b8', 1.62, 1.32, 0).box(0.08, 0.26, 0.9, '#e9d9b0', 1.15, 1.95, 0);
    for (const x of [-0.75, 0.75]) for (const z of [-0.3, 0.3]) k.box(0.22, 0.72, 0.22, '#fffaf2', x, 0, z);
    k.box(0.4, 0.24, 0.4, '#ffb3b8', -0.4, 0.5, 0).ico(0.16, 0, p.gold, 1.05, 0.98, 0.1);
  },
  lamp: (k, p) => {
    k.cyl(0.24, 0.34, 0.4, 7, p.metalDark).cyl(0.08, 0.11, 3.8, 6, p.metalDark, 0, 0.3, 0).box(0.1, 0.1, 0.9, p.metalDark, 0, 4.05, 0.4).box(0.42, 0.5, 0.42, p.window, 0, 3.6, 0.75, { glow: 0.9 }).cone(0.42, 0.3, 4, p.metalDark, 0, 4.1, 0.75, {}).box(0.4, 0.1, 0.4, p.cap, 0, 4.4, 0.75);
  },
  car: (k, p) => {
    k.box(3.5, 0.72, 1.7, p.roofs[2], 0, 0.42, 0).box(1.9, 0.66, 1.5, p.roofs[2], -0.2, 1.1, 0).box(1.96, 0.46, 1.36, '#bfe6ff', -0.2, 1.18, 0, { glow: 0.12 }).box(1.7, 0.44, 1.56, '#bfe6ff', -0.2, 1.18, 0, { glow: 0.12 });
    k.box(1.7, 0.16, 1.4, p.cap, -0.2, 1.74, 0).box(0.1, 0.24, 1.3, '#fff3b0', 1.76, 0.7, 0, { glow: 0.8 }).box(0.1, 0.2, 1.3, p.accent, -1.76, 0.75, 0, { glow: 0.6 });
    wheels(k, [-1.1, 1.1], 0.8, 0.4);
  },
  houseA: (k, p) => {
    k.box(6.2, 0.7, 5.2, p.rock).box(6, 4, 5, p.walls[0], 0, 0.7, 0);
    capRoof(k, p, 7.2, 3.2, 6.6, 4.65, p.roofs[0]);
    k.box(1.2, 2, 0.18, p.door, -1.7, 0.7, 2.5).box(1.5, 0.2, 0.7, p.trim, -1.7, 2.75, 2.7);
    for (const [x, y] of [[0.4, 1.4], [2, 1.4], [-1.7, 3.2], [0.4, 3.2], [2, 3.2]]) k.box(0.95, 1, 0.12, p.window, x, y, 2.52, { glow: p.windowGlow }).box(1.15, 0.14, 0.24, p.trim, x, y - 0.14, 2.56).box(0.24, 1, 0.16, p.roofs[2], x - 0.62, y, 2.54).box(0.24, 1, 0.16, p.roofs[2], x + 0.62, y, 2.54);
    k.box(0.9, 2.5, 0.9, p.rock, 2, 5.4, -1).box(1.1, 0.3, 1.1, p.cap, 2, 7.9, -1);
  },
  houseB: (k, p) => {
    k.box(7.4, 0.8, 6, p.rock).box(7.2, 5.8, 5.8, p.walls[1], 0, 0.8, 0).box(7.3, 0.3, 5.9, p.trim, 0, 3.5, 0);
    capRoof(k, p, 8.4, 3.6, 7.4, 6.55, p.roofs[p.key === 'sugar' ? 0 : 2]);
    windowGrid(k, p, 7.2, 5.82, 3.7, 2.8, 4, 1, [0.95, 1.25]);
    k.box(6.4, 1.7, 0.14, p.window, 0, 1.1, 2.94, { glow: p.windowGlow * 0.8 });
    for (let i = 0; i < 9; i += 1) k.box(0.78, 0.16, 1.3, i % 2 ? '#ffffff' : p.accent, -3.12 + i * 0.78, 3, 3.5, { r: [0.35, 0, 0] });
    k.box(1.4, 1.5, 1.2, p.walls[1], -2, 7.4, 2.4).box(0.8, 0.9, 0.1, p.window, -2, 7.6, 3.02, { glow: p.windowGlow }).roof(1.8, 0.9, 1.5, p.roofs[2], -2, 8.8, 2.4, { r: [0, PI / 2, 0] });
  },
  xmas: (k, p) => {
    if (p.key === 'magma') { k.box(2.4, 1, 2.4, p.rock).cyl(0.7, 1.1, 9, 6, p.rockDark, 0, 0.8, 0).cyl(1.5, 0.8, 1, 8, p.gold, 0, 9.6, 0).ico(1.4, 0, p.accent, 0, 11, 0, { glow: 1, lump: 0.3 }).cone(1, 2.4, 6, p.gold, 0, 10.8, 0, { glow: 1 }); return; }
    if (p.key === 'sugar') { for (let i = 0; i < 6; i += 1) { const r = 2.6 - i * 0.42; const n = Math.max(3, Math.round(r * 4)); for (let j = 0; j < n; j += 1) { const a = (j / n) * PI * 2 + i; k.ico(0.72, 0, ['#e8b06a', '#d99a52', '#f4c98a'][j % 3], Math.cos(a) * r, 0.7 + i * 1.7, Math.sin(a) * r); } k.cyl(r * 0.8, r * 0.95, 1.7, 8, '#e8b06a', 0, i * 1.7, 0); } k.ico(0.8, 0, p.accent, 0, 11.2, 0, { glow: 0.5 }); return; }
    pine(k, p, 11.4, 2.9, 5, 0);
    const cols = [p.accent, p.gold, '#5fd0ff', '#ff8ad0'];
    for (let i = 0; i < 26; i += 1) { const t = i / 26; const a = i * 2.4; const r = 2.75 * (1 - t * 0.82); k.ico(0.24, 0, cols[i % 4], Math.cos(a) * r, 2.4 + t * 8, Math.sin(a) * r, { glow: 0.85 }); }
    k.ico(0.62, 0, p.gold, 0, 11.9, 0, { glow: 0.9 });
  },
  barn: (k, p) => {
    const c = p.key === 'frost' ? '#c33a2e' : p.key === 'sugar' ? '#e0964a' : '#8f4a4a';
    k.box(8, 4, 6.4, c); capRoof(k, p, 8.8, 3, 7.8, 3.95, p.metalDark);
    k.box(3, 2.9, 0.16, p.trim, 0, 0, 3.22).box(2.6, 2.6, 0.2, c, 0, 0.05, 3.23).box(3.4, 0.2, 0.26, p.trim, 0, 1.25, 3.25, { r: [0, 0, 0.72] }).box(3.4, 0.2, 0.26, p.trim, 0, 1.25, 3.25, { r: [0, 0, -0.72] });
    for (const s of [-1, 1]) k.box(0.3, 4, 0.2, p.trim, s * 3.85, 0, 3.2);
    k.cyl(1.4, 1.4, 6.5, 10, p.metal, 5, 0, -1).ico(1.42, 1, p.cap, 5, 6.5, -1);
  },
  church: (k, p) => {
    k.box(6.4, 6, 8, p.trim).roof(8.8, 3.6, 7.6, p.roofs[p.key === 'sugar' ? 0 : 3], 0, 6, 0, { r: [0, PI / 2, 0] }).roof(8.2, 3.2, 5.6, p.cap, 0, 6.65, -0.3, { r: [0, PI / 2, 0] });
    k.box(3.2, 11, 3.2, p.trim, 0, 0, 4).box(3.6, 0.4, 3.6, p.walls[1], 0, 7, 4).box(3.6, 0.4, 3.6, p.walls[1], 0, 11, 4);
    k.cone(2.5, 7, 4, p.roofs[p.key === 'sugar' ? 0 : 3], 0, 11.3, 4, {}).cone(1.5, 3.2, 4, p.cap, 0, 15.2, 4, {});
    k.box(0.2, 1.7, 0.2, p.gold, 0, 18.1, 4, { glow: 0.3 }).box(1, 0.2, 0.2, p.gold, 0, 19, 4, { glow: 0.3 });
    k.box(1.6, 2.6, 0.16, p.door, 0, 0, 5.62).cyl(0.9, 0.9, 0.2, 12, '#ffffff', 0, 9.2, 5.62, { r: [PI / 2, 0, 0] }).box(0.12, 0.7, 0.1, '#26304a', 0, 9.2, 5.76).box(0.5, 0.12, 0.1, '#26304a', 0.2, 9.15, 5.76);
    for (const s of [-1, 1]) for (const z of [-2.4, 0.4]) k.box(0.16, 2.6, 1.1, p.window, s * 3.22, 2, z, { glow: p.windowGlow });
    k.box(1.2, 1.6, 0.14, p.window, 0, 4.2, 5.62, { glow: p.windowGlow });
  },
  billboard: (k, p) => {
    for (const s of [-1, 1]) k.box(0.3, 4, 0.3, p.metalDark, s * 1.5, 0, 0);
    k.box(5, 3, 0.3, p.trim, 0, 3.8, 0).box(4.6, 2.6, 0.1, p.roofs[2], 0, 4, 0.18, { glow: 0.2 }).ico(0.85, 1, '#ffffff', -1.1, 5.3, 0.2, { s: [1, 1, 0.12], glow: 0.2 }).box(1.7, 0.5, 0.1, p.gold, 1.1, 5.4, 0.26, { glow: 0.4 }).box(1.7, 0.36, 0.1, '#ffffff', 1.1, 4.7, 0.26, { glow: 0.2 });
    k.box(5.1, 0.24, 0.6, p.cap, 0, 6.8, 0);
  },
  truck: (k, p) => {
    k.box(4.3, 2.5, 2.2, '#ffffff', -0.8, 0.8, 0).box(4.36, 0.5, 2.26, p.accent, -0.8, 1.5, 0).box(1.6, 1.9, 2.1, p.roofs[2], 2.3, 0.6, 0).box(0.9, 0.8, 1.9, '#bfe6ff', 2.72, 1.5, 0, { glow: 0.12 }).box(0.1, 0.26, 1.8, '#fff3b0', 3.12, 0.9, 0, { glow: 0.8 });
    k.box(6, 0.3, 1.8, p.metalDark, 0, 0.5, 0).box(4.2, 0.2, 2.1, p.cap, -0.8, 3.3, 0); wheels(k, [-2.2, -1.1, 2.1], 1, 0.52);
  },
  bus: (k, p) => {
    k.box(6.8, 2.3, 2.3, p.gold, 0, 0.6, 0).box(6.84, 0.24, 2.34, p.metalDark, 0, 1.35, 0).box(6.4, 0.85, 2.36, '#bfe6ff', -0.1, 1.72, 0, { glow: 0.15 }).box(0.1, 1.2, 2.1, '#bfe6ff', 3.4, 1.4, 0, { glow: 0.15 });
    for (let i = 0; i < 6; i += 1) k.box(0.2, 0.9, 2.4, p.gold, -2.9 + i * 1.12, 1.7, 0);
    k.box(6.5, 0.2, 2.1, p.cap, 0, 2.9, 0).box(0.1, 0.26, 1.9, '#fff3b0', 3.42, 0.8, 0, { glow: 0.8 }); wheels(k, [-2.2, 2.2], 1.05, 0.52);
  },
  petrol: (k, p) => {
    k.box(9.4, 0.7, 6, p.accent, 0, 4.1, 1).box(9.5, 0.24, 6.1, '#ffffff', 0, 4.35, 1).box(9, 0.3, 5.6, p.cap, 0, 4.8, 1).box(9.42, 0.2, 6.02, p.gold, 0, 4.12, 1, { glow: 0.7 });
    for (const x of [-3, 3]) { k.cyl(0.26, 0.26, 4.2, 7, p.metal, x, 0, 1.6); k.box(1, 1.7, 0.8, '#ffffff', x, 0.2, 2.6).box(0.7, 0.6, 0.84, '#26304a', x, 1.1, 2.6).box(1.02, 0.3, 0.82, p.accent, x, 1.75, 2.6).box(2.4, 0.2, 1.8, p.pavement, x, 0, 2.6); }
    k.box(5, 3, 2.6, p.walls[3], 0, 0, -2.6).box(4.4, 1.5, 0.12, p.window, 0, 0.8, -1.28, { glow: p.windowGlow }).box(1.6, 1.9, 0.4, p.accent, 5.6, 4.6, 3).box(0.3, 4.8, 0.3, p.metalDark, 5.6, 0, 3).box(1.1, 0.5, 0.44, '#ffffff', 5.6, 5.5, 3, { glow: 0.4 });
  },
  watertower: (k, p) => {
    for (const x of [-1.7, 1.7]) for (const z of [-1.7, 1.7]) k.box(0.32, 8.6, 0.32, p.metalDark, x * 1.05, 0, z * 1.05, { r: [z * 0.03, 0, -x * 0.03] });
    for (const y of [2.8, 5.8]) k.box(3.9, 0.2, 0.2, p.metalDark, 0, y, 1.75).box(3.9, 0.2, 0.2, p.metalDark, 0, y, -1.75).box(0.2, 0.2, 3.7, p.metalDark, 1.75, y, 0).box(0.2, 0.2, 3.7, p.metalDark, -1.75, y, 0);
    k.cyl(2.8, 2.8, 4, 12, p.walls[2], 0, 8.5, 0).cyl(2.86, 2.86, 0.6, 12, p.accent, 0, 10.2, 0).cyl(3.1, 3.1, 0.25, 12, p.metalDark, 0, 8.4, 0).cone(3.1, 2.2, 12, p.roofs[0], 0, 12.5, 0).cone(2, 1.5, 12, p.cap, 0, 13.3, 0).cyl(0.4, 0.4, 8, 6, p.metal, 0, 0.4, 0);
  },
  warehouse: (k, p) => {
    k.box(12, 5.6, 9, p.walls[2]);
    for (let i = 0; i < 9; i += 1) k.box(0.2, 5.5, 9.1, p.trim, -5.6 + i * 1.4, 0, 0);
    for (let i = 0; i < 3; i += 1) k.roof(9.4, 2, 4.1, p.metalDark, -4 + i * 4, 5.6, 0, { r: [0, PI / 2, 0] }).roof(8.6, 1.5, 2.6, p.cap, -4 + i * 4, 6.2, 0, { r: [0, PI / 2, 0] });
    for (const x of [-3.4, 0.4]) { k.box(2.9, 3.4, 0.2, p.gold, x, 0, 4.52); for (let i = 0; i < 4; i += 1) k.box(2.9, 0.1, 0.26, p.metalDark, x, 0.7 + i * 0.8, 4.54); }
    k.box(1.2, 2.2, 0.2, p.door, 4.2, 0, 4.52).cyl(0.6, 0.7, 4, 8, p.concrete, 4.4, 6, -2.4).cyl(0.62, 0.62, 0.8, 8, p.accent, 4.4, 9, -2.4);
  },
  flats: (k, p) => {
    k.box(9.6, 1.2, 8, p.concrete).box(9.2, 15.4, 7.6, p.walls[4], 0, 1.2, 0);
    for (let r = 0; r < 5; r += 1) { k.box(9.5, 0.26, 7.9, p.trim, 0, 1.2 + r * 3.05, 0); for (let c = 0; c < 3; c += 1) { const x = -3 + c * 3; k.box(1.3, 1.6, 0.12, p.window, x, 2 + r * 3.05, 3.82, { glow: (r + c) % 3 ? p.windowGlow : 0.1 }).box(2, 0.2, 1.2, p.concrete, x, 1.7 + r * 3.05, 4.4).box(2, 0.7, 0.12, p.roofs[(r + c) % 3], x, 1.9 + r * 3.05, 4.95); } }
    k.box(1.6, 2.2, 0.2, p.door, 0, 0, 4.05).box(9.8, 0.6, 8.2, p.trim, 0, 16.6, 0).box(9, 0.4, 7.4, p.cap, 0, 17, 0).box(2.4, 1.8, 2.4, p.walls[4], -2, 17.2, -1).box(2.6, 0.3, 2.6, p.cap, -2, 19, -1).cyl(0.06, 0.06, 3, 4, p.metalDark, 3, 17.2, 0);
  },
  train: (k, p) => {
    k.box(7.1, 2.7, 2.7, p.accent, 0, 0.9, 0).box(7.14, 0.4, 2.76, '#ffffff', 0, 1.4, 0).box(6.4, 0.95, 2.8, '#bfe6ff', 0, 2.2, 0, { glow: 0.25 }).box(6.9, 0.5, 2.3, p.metal, 0, 3.6, 0).box(6.7, 0.22, 2, p.cap, 0, 4.05, 0);
    for (let i = 0; i < 6; i += 1) k.box(0.26, 1, 2.84, p.accent, -2.7 + i * 1.08, 2.18, 0);
    wheels(k, [-2.5, -1.5, 1.5, 2.5], 1.1, 0.48); k.box(0.7, 0.3, 0.5, p.metalDark, 3.7, 0.9, 0);
  },
  parktree: (k, p) => {
    if (p.key === 'sugar') { k.cyl(0.2, 0.28, 2.4, 7, p.trunk).ico(1.6, 1, '#bfe9ff', 0, 3.6, 0); for (let i = 0; i < 14; i += 1) { const a = i * 2.4; const y = 1 - (i / 13) * 2; const r = Math.sqrt(1 - y * y); k.ico(0.34, 0, [p.accent, p.gold, p.leaf[1], '#c9a4ff'][i % 4], Math.cos(a) * r * 1.5, 3.6 + y * 1.5, Math.sin(a) * r * 1.5); } return; }
    k.cyl(0.2, 0.32, 2, 6, p.trunk);
    const c = p.key === 'frost' ? ['#58b04c', '#6cc25a', '#469a44'] : p.leaf;
    k.ico(1.5, 1, c[0], 0, 3.1, 0, { lump: 0.2 }).ico(1, 1, c[1], 0.8, 3.9, 0.3, { lump: 0.2 }).ico(0.95, 1, c[2], -0.7, 4, -0.2, { lump: 0.2 });
    if (p.key === 'frost') k.ico(0.9, 0, p.cap, 0, 4.65, 0, { s: [1.1, 0.35, 1], lump: 0.15 });
  },
  taxi: (k, p) => {
    k.box(3.5, 0.72, 1.7, p.gold, 0, 0.42, 0).box(1.9, 0.66, 1.5, p.gold, -0.2, 1.1, 0).box(1.96, 0.46, 1.36, '#bfe6ff', -0.2, 1.18, 0, { glow: 0.12 }).box(1.7, 0.44, 1.56, '#bfe6ff', -0.2, 1.18, 0, { glow: 0.12 });
    for (let i = 0; i < 8; i += 1) k.box(0.4, 0.2, 1.74, i % 2 ? '#26304a' : '#ffffff', -1.4 + i * 0.4, 0.76, 0);
    k.box(0.6, 0.3, 0.7, '#ffffff', -0.2, 1.76, 0, { glow: 0.7 }).box(0.1, 0.24, 1.3, '#fff3b0', 1.76, 0.6, 0, { glow: 0.8 }).box(0.1, 0.2, 1.3, p.accent, -1.76, 0.6, 0, { glow: 0.6 }); wheels(k, [-1.1, 1.1], 0.8, 0.4);
  },
  statue: (k, p) => {
    k.box(4.4, 1, 4.4, p.concrete).box(3.2, 2, 3.2, p.pavement, 0, 1, 0).box(1.8, 0.7, 0.12, p.gold, 0, 1.6, 1.62, { glow: 0.3 });
    const c = '#63b89f';
    k.box(0.6, 2, 0.7, c, -0.45, 3, 0).box(0.6, 2, 0.7, c, 0.45, 3, 0).box(1.7, 2.1, 1, c, 0, 4.9, 0).ico(0.62, 1, c, 0, 7.6, 0).box(0.5, 2.2, 0.5, c, 1.15, 6.4, 0, { r: [0, 0, -0.35] }).box(0.5, 1.9, 0.5, c, -1.1, 5, 0.1, { r: [0, 0, -0.25] });
    k.cone(0.34, 1, 6, p.gold, 1.6, 8.5, 0, { glow: 0.6 }).cone(0.7, 0.7, 6, c, 0, 8, 0, {});
  },
  towerS: (k, p) => { tower(k, p, 8.6, 8, 24, 0); k.box(2.6, 1.8, 2.6, p.metal, 1.6, 24.4, -1).cyl(0.7, 0.7, 1.2, 8, p.metalDark, -2, 24.5, 1); },
  towerM: (k, p) => { tower(k, p, 9.4, 9, 27, 1); k.box(6.6, 5, 6.4, p.glass[1], 0, 27.2, 0, { glow: 0.08 }).box(7, 0.5, 6.8, p.trim, 0, 29.6, 0).box(7, 0.6, 6.8, p.trim, 0, 32, 0).box(6, 0.4, 5.8, p.cap, 0, 32.6, 0).cyl(0.1, 0.2, 5, 5, p.metalDark, 0, 32.8, 0).ico(0.36, 0, p.accent, 0, 37.8, 0, { glow: 1 }); },
  towerL: (k, p) => {
    tower(k, p, 10.6, 10.2, 30, 2); k.box(8, 8.4, 7.8, p.glass[2], 0, 30.2, 0, { glow: 0.08 });
    for (let i = 0; i < 4; i += 1) k.box(8.4, 0.4, 8.2, p.trim, 0, 30.4 + i * 2.6, 0);
    k.box(5, 4, 5, p.glass[3], 0, 38.6, 0, { glow: 0.1 }).box(5.4, 0.5, 5.4, p.trim, 0, 42.4, 0).cone(2.6, 5, 4, p.gold, 0, 42.8, 0, { glow: 0.3 }).cyl(0.1, 0.14, 4, 5, p.metalDark, 0, 47, 0).ico(0.4, 0, p.accent, 0, 51, 0, { glow: 1 });
  },
  crane: (k, p) => {
    const c = p.gold; k.box(4, 0.9, 4, p.concrete);
    for (const x of [-0.8, 0.8]) for (const z of [-0.8, 0.8]) k.box(0.26, 25, 0.26, c, x, 0.9, z);
    for (let i = 0; i < 12; i += 1) k.box(2.3, 0.18, 0.18, c, 0, 2 + i * 2, 0.8, { r: [0, 0, i % 2 ? 0.7 : -0.7] }).box(2.3, 0.18, 0.18, c, 0, 2 + i * 2, -0.8, { r: [0, 0, i % 2 ? -0.7 : 0.7] });
    k.box(2, 1.8, 2, '#ffffff', 1.4, 24.6, 0).box(17, 0.6, 0.8, c, 4.6, 26.4, 0).box(6, 0.6, 0.8, c, -4.6, 26.4, 0).box(2, 1.6, 1.4, p.concrete, -6.6, 25.2, 0).box(0.3, 3.4, 0.3, c, 0, 26.6, 0);
    k.box(8.8, 0.12, 0.12, p.metalDark, 4.4, 28.4, 0, { r: [0, 0, -0.32] }).box(0.1, 9, 0.1, p.metalDark, 10, 17.4, 0).box(2.2, 1.2, 1.2, p.accent, 10, 16.4, 0);
  },
  ferris: (k, p) => {
    const R = 9; const cy = 11.6;
    for (const z of [-1.5, 1.5]) { k.torus(R, 0.24, 20, '#ffffff', 0, cy, z); for (let i = 0; i < 6; i += 1) k.box(R * 2, 0.16, 0.16, p.metal, 0, cy - 0.08, z, { r: [0, 0, (i / 6) * PI] }); for (const s of [-1, 1]) k.box(0.5, 13, 0.5, p.roofs[2], s * 2.8, -0.2, z * 1.3, { r: [0, 0, s * 0.45] }); }
    k.cyl(0.9, 0.9, 4, 10, p.gold, 0, cy, 0, { r: [PI / 2, 0, 0], glow: 0.3 });
    const cols = [p.accent, p.gold, '#4aa3df', '#6cc25a', '#ff8ad0', '#ffffff'];
    for (let i = 0; i < 12; i += 1) { const a = (i / 12) * PI * 2; const x = Math.cos(a) * R; const y = cy + Math.sin(a) * R; k.box(1.7, 1.5, 1.8, cols[i % 6], x, y - 1.7, 0, { glow: 0.12 }).cone(1.2, 0.7, 6, '#ffffff', x, y - 0.2, 0, {}); k.ico(0.26, 0, p.window, x, y, 1.8, { glow: 1 }); }
    k.box(9, 0.7, 5, p.concrete);
  },
  freeze: (k, p) => {
    const c = p.key === 'magma' ? '#ffde4a' : '#54d6ff';
    for (let i = 0; i < 3; i += 1) k.box(2.5, 0.34, 0.34, c, 0, 1.6, 0, { r: [0, 0, (i / 3) * PI], glow: 0.7 });
    for (let i = 0; i < 6; i += 1) { const a = (i / 6) * PI * 2; k.ico(0.28, 0, '#ffffff', Math.cos(a) * 1.35, 1.77 + Math.sin(a) * 1.35, 0, { glow: 0.7 }); }
    k.cyl(0.6, 0.8, 0.2, 8, '#ffffff', 0, 0, 0);
  },
  tnt: (k, p) => {
    for (const [x, z] of [[-0.4, 0], [0.4, 0], [0, 0.55], [0, -0.5]]) k.cyl(0.38, 0.38, 1.5, 8, '#f0372f', x, 0.1, z).cyl(0.3, 0.3, 0.1, 8, '#ffffff', x, 1.6, z);
    k.box(1.7, 0.4, 1.7, '#ffffff', 0, 0.65, 0).box(0.5, 0.42, 1.74, '#26304a', 0, 0.64, 0).cyl(0.05, 0.05, 0.8, 4, '#26304a', 0, 1.6, 0).ico(0.24, 0, p.gold, 0, 2.5, 0, { glow: 1 });
  },
  golden: (k) => {
    person(k, '#ffc52e', '#ff9d1e', '#fff3b0');
    k.box(0.15, 0.07, 1.9, '#ffffff', -0.19, 0, -0.1).box(0.15, 0.07, 1.9, '#ffffff', 0.19, 0, -0.1);
    for (let i = 0; i < 5; i += 1) { const a = i * 1.256; k.ico(0.12, 0, '#fff3b0', Math.cos(a) * 0.9, 1.3 + Math.sin(i * 2) * 0.6, Math.sin(a) * 0.9, { glow: 1 }); }
  },
  wall: (k, p) => k.box(1, 1, 1, p.concrete),
};

/** One wall panel (about 6 m wide) per zone; the wall is a row of these. */
export function buildWallPanel(zone: number, p: Palette): THREE.BufferGeometry {
  const k = new Kit();
  if (zone === 0) {
    for (const x of [-2.4, 0, 2.4]) k.box(0.4, 4, 0.4, p.woodDark, x, -0.6, 0);
    for (let i = 0; i < 4; i += 1) k.box(6.1, 0.55, 0.22, i % 2 ? p.wood : p.accent, 0, 0.3 + i * 0.86, 0.2);
    k.box(6.1, 0.24, 0.5, p.cap, 0, 3.6, 0.1);
  } else if (zone === 1) {
    for (let i = 0; i < 6; i += 1) { const h = 5.4 + (i % 3) * 0.5; k.cyl(0.5, 0.52, h, 7, i % 2 ? p.wood : p.woodDark, -2.55 + i * 1.02, -0.8, 0).cone(0.52, 1, 7, p.cap, -2.55 + i * 1.02, h - 0.8, 0); }
    k.box(6.1, 0.4, 0.3, p.woodDark, 0, 1.4, 0.5).box(6.1, 0.4, 0.3, p.woodDark, 0, 3.4, 0.5);
  } else if (zone === 2) {
    for (let r = 0; r < 5; r += 1) for (let c = 0; c < 3; c += 1) k.box(1.9, 1.3, 1.9, (r + c) % 2 ? p.rock : p.rockDark, -2 + c * 2 + (r % 2 ? 0.3 : -0.3), -0.8 + r * 1.36, 0, { jitter: 0.1 });
    k.box(6.3, 0.6, 2.3, p.concrete, 0, 6, 0).box(6.2, 0.36, 2.2, p.cap, 0, 6.6, 0);
  } else if (zone === 3) {
    k.box(1.7, 9, 3, p.rock, -2.3, -1, 0, { jitter: 0.1 }).box(1.7, 9, 3, p.rock, 2.3, -1, 0, { jitter: 0.1 }).box(6.2, 2, 3.2, p.rockDark, 0, 6.4, 0, { jitter: 0.1 }).box(6.2, 0.5, 3.8, p.concrete, 0, 8.4, 0).box(3, 7.4, 1.4, p.rockDark, 0, -1, -0.4).box(6.2, 0.2, 0.2, p.metalDark, 0, 8.9, 0.7).box(6.2, 0.2, 0.2, p.metalDark, 0, 8.9, -0.7).box(6.2, 0.9, 0.2, p.accent, 0, 8.9, 1.8);
  } else if (zone === 4) {
    k.box(6.2, 12, 3, p.concrete, 0, -1, -0.6).box(6.2, 5, 4.4, p.pavement, 0, -1, 0).box(1, 12.4, 3.6, p.pavement, -2.6, -1, 0).box(6.2, 0.8, 4, p.concrete, 0, 11, -0.4).box(6.2, 0.9, 0.24, p.accent, 0, 11.8, 1.5).box(2.4, 1.2, 0.3, '#2b3142', 0.6, 6, 0.95).box(2, 5.4, 0.4, p.seaFoam, 0.6, 0.6, 1.1, { glow: 0.1 });
  } else {
    k.box(6.2, 14, 4, p.concrete, 0, -1, 0).box(6.2, 1.6, 5, p.pavement, 0, 12.6, 0);
    for (let i = 0; i < 4; i += 1) k.box(1.6, 1.5, 0.3, i % 2 ? '#ffffff' : p.accent, -2.35 + i * 1.57, 10.6, 2.05);
    k.box(1.2, 12, 5.2, p.rock, -2.5, -1, 0).cyl(0.4, 0.4, 1.4, 8, p.gold, 0, 14.2, 0).ico(0.5, 0, p.window, 0, 15.8, 0, { glow: 1 });
  }
  return k.build(0.25, 3);
}

export function buildProp(id: PropId, p: Palette): THREE.BufferGeometry {
  const k = new Kit();
  B[id](k, p);
  return k.build();
}

/** "Bail-out" gag: a pair of legs sticking out of the snow. */
export function buildLegs(p: Palette): THREE.BufferGeometry {
  const k = new Kit();
  k.ico(0.7, 0, p.snow, 0, 0, 0, { s: [1.2, 0.5, 1.1], lump: 0.2 });
  for (const s of [-1, 1]) k.box(0.22, 1, 0.26, '#2b3a66', s * 0.24, 0.2, 0, { r: [0, 0, -s * 0.22] }).box(0.2, 0.1, 1.5, '#ffd23e', s * 0.42, 1.22, 0.1, { r: [0.25 * s, 0, 0] });
  return k.build();
}
