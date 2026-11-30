// Centralised economy & balancing. Every price, reward and progression parameter lives here.

export type ToolId = 'brush' | 'roller' | 'spray' | 'paintball' | 'cannon' | 'beam' | 'drones' | 'wave';

export interface ToolDef {
  id: ToolId;
  name: string;
  key: string;
  price: number;
  /** island % required before purchase is allowed (soft gating keeps unlocks paced; 0 = none) */
  requiresIsland: number;
  icon: string;
  blurb: string;
  range: number; // metres
  radius: number; // stamp radius (m)
  rate: number; // mask units per second at centre (continuous tools) / per hit (projectiles)
  paintPerM2: number; // paint units consumed per newly restored m²
  drainPerSec: number; // base drain while firing (continuous)
  shotCost: number; // per projectile / activation
  interval: number; // seconds between shots/stamps
  color: string;
}

export const TOOLS: ToolDef[] = [
  { id: 'brush', name: 'Paintbrush', key: '1', price: 0, requiresIsland: 0, icon: '🖌️', blurb: 'Precise strokes for furniture and details.', range: 4.6, radius: 0.55, rate: 1500, paintPerM2: 0.55, drainPerSec: 0.25, shotCost: 0, interval: 0, color: '#ff7a59' },
  { id: 'roller', name: 'Paint Roller', key: '2', price: 450, requiresIsland: 0, icon: '🧻', blurb: 'Wide band of paint. Unbeatable on walls and roads, up close.', range: 3.0, radius: 0.42, rate: 1400, paintPerM2: 0.42, drainPerSec: 0.3, shotCost: 0, interval: 0, color: '#5aa9e6' },
  { id: 'spray', name: 'Spray Gun', key: '3', price: 2400, requiresIsland: 2, icon: '💨', blurb: 'Soft spray cone at medium range — trees and complex shapes.', range: 11, radius: 0.5, rate: 520, paintPerM2: 0.4, drainPerSec: 0.6, shotCost: 0, interval: 0, color: '#7fc97a' },
  { id: 'paintball', name: 'Paintball Launcher', key: '4', price: 7500, requiresIsland: 6, icon: '🔵', blurb: 'Lobbed paint balls splash distant rooftops.', range: 70, radius: 1.7, rate: 520, paintPerM2: 0.3, drainPerSec: 0, shotCost: 1.2, interval: 0.22, color: '#b07de8' },
  { id: 'cannon', name: 'Paint Cannon', key: '5', price: 19000, requiresIsland: 12, icon: '💥', blurb: 'Huge paint explosions for warehouses and skyscrapers.', range: 90, radius: 4.6, rate: 400, paintPerM2: 0.22, drainPerSec: 0, shotCost: 9, interval: 1.1, color: '#e46d4f' },
  { id: 'beam', name: 'Chromatic Beam', key: '6', price: 42000, requiresIsland: 20, icon: '🌈', blurb: 'Continuous long-range beam. Hungry for paint.', range: 55, radius: 1.25, rate: 1500, paintPerM2: 0.28, drainPerSec: 3.2, shotCost: 0, interval: 0, color: '#ffd166' },
  { id: 'drones', name: 'Drone Controller', key: '7', price: 60000, requiresIsland: 28, icon: '🛸', blurb: 'Deploy autonomous painting drones. Click to set a focus point.', range: 120, radius: 0, rate: 0, paintPerM2: 0, drainPerSec: 0, shotCost: 0, interval: 0.4, color: '#59cd90' },
  { id: 'wave', name: 'Chromatic Wave', key: '8', price: 140000, requiresIsland: 45, icon: '🌊', blurb: 'An expanding ring of colour restores everything nearby.', range: 0, radius: 16, rate: 255, paintPerM2: 0.0, drainPerSec: 0, shotCost: 70, interval: 50, color: '#3fb7c9' },
];

export const TOOL_BY_ID = Object.fromEntries(TOOLS.map((t) => [t.id, t])) as Record<ToolId, ToolDef>;

export type UpgradeId =
  | 'capacity' | 'radius' | 'speed' | 'range' | 'efficiency' | 'splash' | 'move' | 'sprint'
  | 'droneCapacity' | 'droneSpeed' | 'droneBattery' | 'droneCharge' | 'portable';

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  group: 'paint' | 'movement' | 'drones';
  levels: number[]; // value per level (index 0 = base)
  prices: number[]; // price to reach level i+1
  format: (v: number) => string;
  blurb: string;
  needsTool?: ToolId;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

export const UPGRADES: UpgradeDef[] = [
  { id: 'capacity', name: 'Paint Tank', group: 'paint', levels: [150, 260, 420, 650, 950, 1400, 2000], prices: [60, 350, 1500, 5000, 14000, 36000], format: (v) => `${v} units`, blurb: 'Carry more paint between refills.' },
  { id: 'radius', name: 'Wider Strokes', group: 'paint', levels: [1, 1.18, 1.36, 1.55, 1.75], prices: [180, 1100, 6000, 22000], format: pct, blurb: 'Bigger paint radius for every tool.' },
  { id: 'speed', name: 'Faster Flow', group: 'paint', levels: [1, 1.25, 1.5, 1.8, 2.15], prices: [120, 800, 4200, 17000], format: pct, blurb: 'Paint soaks in faster.' },
  { id: 'range', name: 'Long Reach', group: 'paint', levels: [1, 1.2, 1.4, 1.65], prices: [400, 3500, 15000], format: pct, blurb: 'Increases tool range.' },
  { id: 'efficiency', name: 'Pigment Saver', group: 'paint', levels: [1, 0.85, 0.72, 0.6, 0.5], prices: [300, 2200, 9000, 30000], format: (v) => `${Math.round(v * 100)}% use`, blurb: 'Uses less paint per square metre.' },
  { id: 'splash', name: 'Big Splash', group: 'paint', levels: [1, 1.2, 1.42, 1.66], prices: [6000, 16000, 40000], format: pct, blurb: 'Projectile splash radius.', needsTool: 'paintball' },
  { id: 'portable', name: 'Portable Pump', group: 'paint', levels: [0, 2, 5, 10], prices: [9000, 26000, 70000], format: (v) => (v ? `+${v}/s` : 'none'), blurb: 'Slowly refills your tank anywhere.' },
  { id: 'move', name: 'Light Boots', group: 'movement', levels: [5.2, 5.8, 6.4, 7.0], prices: [250, 1800, 8000], format: (v) => `${v.toFixed(1)} m/s`, blurb: 'Walk faster.' },
  { id: 'sprint', name: 'Runner', group: 'movement', levels: [8.2, 9.4, 10.6, 12.0], prices: [500, 3000, 12000], format: (v) => `${v.toFixed(1)} m/s`, blurb: 'Sprint faster (Shift).' },
  { id: 'droneCapacity', name: 'Drone Tanks', group: 'drones', levels: [60, 100, 160, 240], prices: [9000, 22000, 50000], format: (v) => `${v} units`, blurb: 'Paint each drone carries.', needsTool: 'drones' },
  { id: 'droneSpeed', name: 'Drone Nozzles', group: 'drones', levels: [1, 1.35, 1.75, 2.2], prices: [10000, 26000, 60000], format: pct, blurb: 'Drone painting speed.', needsTool: 'drones' },
  { id: 'droneBattery', name: 'Drone Battery', group: 'drones', levels: [70, 110, 160, 230], prices: [8000, 20000, 46000], format: (v) => `${v} s`, blurb: 'Flight time per charge.', needsTool: 'drones' },
  { id: 'droneCharge', name: 'Fast Charging', group: 'drones', levels: [1, 1.6, 2.4, 3.5], prices: [7000, 18000, 42000], format: (v) => `${v.toFixed(1)}×`, blurb: 'Drones recharge faster.', needsTool: 'drones' },
];

export const UPGRADE_BY_ID = Object.fromEntries(UPGRADES.map((u) => [u.id, u])) as Record<UpgradeId, UpgradeDef>;

export const ECONOMY = {
  /** Coins per newly restored m² (before complexity multiplier). */
  coinsPerM2: 2.0,
  /** Bonus when every surface of an object passes the completion threshold (fraction of object value). */
  objectBonusFraction: 0.25,
  objectBonusFlat: 4,
  /** Surfaces auto-complete (flourish fills the rest) at this coverage. */
  surfaceCompleteAt: 0.93,
  /** Restorable (small prop) reward multiplier */
  restorableBonus: 1.0,
  milestoneRewards: { 25: 150, 50: 400, 75: 1200, 100: 0 } as Record<number, number>,
  towerRewardPerWeight: 30000, // tower reward = weight * this
  towerUnlockAt: 0.9,
  crystalReward: 250,
  drone: { basePrice: 15000, priceGrowth: 1.45, maxDrones: 8, paintRate: 650, radius: 0.9, speed: 9, chargeRate: 12 },
  refillRate: 120, // units per second at a station
};

export function dronePrice(owned: number): number {
  return Math.round(ECONOMY.drone.basePrice * Math.pow(ECONOMY.drone.priceGrowth, Math.max(0, owned - 1)));
}
