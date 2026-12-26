/** All tunable game data lives here. No three.js imports: the balance script runs this in plain Node. */

export type Kind = 'snow' | 'nature' | 'rock' | 'animal' | 'person' | 'vehicle' | 'building' | 'prop' | 'special' | 'wall';

export interface PropDef {
  /** Avalanche size needed to swallow it (mountain 1 scale). */
  req: number;
  rad: number;
  h: number;
  coins: number;
  kind: Kind;
  name: string;
  /** Movement style, if it moves. */
  move?: 'ski' | 'hop' | 'drive' | 'train' | 'flee';
}

const p = (req: number, rad: number, h: number, coins: number, kind: Kind, name: string, move?: PropDef['move']): PropDef => ({ req, rad, h, coins, kind, name, move });

export const PROPS = {
  drift: p(0, 1.5, 1, 0, 'snow', 'Snow Drift'),
  cornice: p(0, 3.4, 2.4, 0, 'snow', 'Big Drift'),
  // Zone 1: summit
  sapling: p(1, 0.6, 1.8, 1, 'nature', 'Sapling'),
  snowman: p(1, 0.8, 2, 2, 'prop', 'Snowman'),
  goat: p(2, 0.8, 1.5, 4, 'animal', 'Goat', 'hop'),
  rock: p(3, 1.2, 1.5, 2, 'rock', 'Rock'),
  igloo: p(4, 2, 2, 9, 'building', 'Igloo'),
  icespike: p(5, 1.3, 4.4, 6, 'rock', 'Ice Spike'),
  boulder: p(6, 2.3, 3.2, 7, 'rock', 'Boulder'),
  // Zone 2: forest
  pineS: p(2, 0.9, 3.4, 3, 'nature', 'Small Pine'),
  pineM: p(4, 1.2, 5.6, 5, 'nature', 'Pine'),
  pineL: p(7, 1.6, 8.6, 10, 'nature', 'Giant Pine'),
  deer: p(3, 0.9, 1.9, 8, 'animal', 'Deer', 'hop'),
  tent: p(3, 1.4, 1.7, 8, 'prop', 'Tent'),
  logs: p(4, 1.6, 1.5, 9, 'prop', 'Log Pile'),
  bear: p(5, 1.1, 1.9, 14, 'animal', 'Bear', 'hop'),
  cabin: p(8, 2.9, 4.6, 26, 'building', 'Log Cabin'),
  // Zone 3: resort
  skier: p(1, 0.6, 1.8, 6, 'person', 'Skier', 'ski'),
  snowmobile: p(4, 1.2, 1.4, 16, 'vehicle', 'Snowmobile', 'ski'),
  cannon: p(5, 1.1, 2.3, 14, 'prop', 'Snow Cannon'),
  kiosk: p(6, 1.7, 3.1, 22, 'building', 'Cocoa Kiosk'),
  snowcat: p(9, 2.3, 3, 36, 'vehicle', 'Snowcat'),
  pylon: p(10, 1.2, 11, 30, 'prop', 'Lift Pylon'),
  chalet: p(11, 3.8, 7, 60, 'building', 'Chalet'),
  station: p(15, 5.2, 8, 120, 'building', 'Gondola Station'),
  // Zone 4: village
  villager: p(1, 0.6, 1.7, 6, 'person', 'Villager', 'flee'),
  cow: p(4, 1.1, 1.6, 16, 'animal', 'Cow'),
  lamp: p(5, 0.5, 4.6, 12, 'prop', 'Street Lamp'),
  car: p(7, 1.8, 1.5, 28, 'vehicle', 'Car', 'drive'),
  houseA: p(13, 3.8, 8, 90, 'building', 'House'),
  xmas: p(14, 2.8, 12, 140, 'prop', 'Festive Tree'),
  barn: p(14, 4.6, 7, 105, 'building', 'Barn'),
  houseB: p(15, 4.6, 10, 120, 'building', 'Townhouse'),
  church: p(19, 4.8, 19, 240, 'building', 'Church'),
  // Zone 5: town
  billboard: p(11, 2.3, 7, 60, 'prop', 'Billboard'),
  truck: p(12, 2.8, 3.3, 80, 'vehicle', 'Truck', 'drive'),
  bus: p(13, 3.2, 3.2, 95, 'vehicle', 'Bus', 'drive'),
  petrol: p(17, 5, 5, 190, 'building', 'Petrol Station'),
  watertower: p(19, 2.9, 15, 220, 'building', 'Water Tower'),
  warehouse: p(20, 6, 8, 270, 'building', 'Warehouse'),
  flats: p(21, 5.6, 17, 300, 'building', 'Apartments'),
  train: p(22, 3, 4, 160, 'vehicle', 'Train', 'train'),
  // Zone 6: city
  parktree: p(6, 1.6, 5, 14, 'nature', 'Park Tree'),
  taxi: p(7, 1.8, 1.6, 36, 'vehicle', 'Taxi', 'drive'),
  statue: p(18, 2.4, 10, 260, 'prop', 'Statue'),
  towerS: p(24, 5.6, 25, 480, 'building', 'Office Block'),
  crane: p(26, 2.8, 29, 520, 'building', 'Tower Crane'),
  towerM: p(28, 6.2, 33, 680, 'building', 'Skyscraper'),
  ferris: p(30, 7.2, 23, 900, 'building', 'Ferris Wheel'),
  towerL: p(33, 6.8, 43, 1000, 'building', 'Mega Tower'),
  // Specials
  freeze: p(0, 1.5, 2.6, 0, 'special', 'Cold Snap'),
  tnt: p(0, 1.4, 1.8, 0, 'special', 'Avalanche Charge'),
  golden: p(0, 0.9, 1.9, 60, 'special', 'Golden Skier', 'ski'),
  // Walls (full-width, one per zone)
  wall: p(5, 1.5, 4, 40, 'wall', 'Avalanche Wall'),
} satisfies Record<string, PropDef>;

export const ECON = { coinBase: 1.25, coinPow: 1.32, wallBase: 4, wallPow: 1.5 };

export type PropId = keyof typeof PROPS;
export const PROP_IDS = Object.keys(PROPS) as PropId[];
export const propDef = (id: PropId): PropDef => PROPS[id];

/** Pay-out follows size on one smooth curve; the table's coin column only marks what pays at all. */
const PAY: Partial<Record<PropId, number>> = { deer: 1.6, goat: 1.5, bear: 1.5, skier: 2.5, villager: 2, snowmobile: 1.6, car: 1.3, taxi: 1.4, train: 1.2, xmas: 1.5, church: 1.4, ferris: 1.6, towerL: 1.3, golden: 1, igloo: 1.4, statue: 1.4 };
for (const id of PROP_IDS) {
  const d = PROPS[id] as PropDef;
  if (d.coins > 0 && id !== 'golden' && id !== 'wall') d.coins = Math.max(1, Math.round(ECON.coinBase * Math.pow(d.req, ECON.coinPow) * (PAY[id] ?? 1) * 10) / 10);
}

/** Things that appear in the Snack Book, in the order the mountain serves them. */
export const SNACKS: PropId[] = PROP_IDS.filter((id) => !['drift', 'cornice', 'freeze', 'tnt', 'wall'].includes(id));

export interface Zone {
  key: 'summit' | 'forest' | 'resort' | 'village' | 'town' | 'city';
  length: number;
  halfWidth: number;
  slope: number;
  /** Shown on the thermometer. */
  temp: number;
  /** Mass lost per second: flat part, and part proportional to current mass. */
  meltFlat: number;
  meltRate: number;
  wallReq: number;
  wallName: string;
  wallCoins: number;
  driftMass: number;
  /** Metres between crossing roads, 0 = none. */
  roadEvery: number;
  /** Average count per 40 m chunk. */
  spawn: Partial<Record<PropId, number>>;
  /** Average drift-line count per chunk. */
  driftLines: number;
}

export const CHUNK = 40;

export const ZONES: Zone[] = [
  {
    key: 'summit', length: 480, halfWidth: 24, slope: 0.25, temp: -18, meltFlat: 0.57, meltRate: 0.114, wallReq: 5.5, wallName: 'Snow Fence', wallCoins: 50,
    driftMass: 0.66, roadEvery: 0, driftLines: 1.7,
    spawn: { sapling: 4, snowman: 1.6, goat: 1.1, rock: 3.2, igloo: 0.45, icespike: 0.9, boulder: 1.3, cornice: 0.18, freeze: 0.05 },
  },
  {
    key: 'forest', length: 600, halfWidth: 31, slope: 0.22, temp: -11, meltFlat: 0.85, meltRate: 0.132, wallReq: 9, wallName: 'Log Palisade', wallCoins: 160,
    driftMass: 0.98, roadEvery: 0, driftLines: 1.7,
    spawn: { pineS: 7, pineM: 6.5, pineL: 3.2, deer: 1, tent: 0.7, logs: 0.9, bear: 0.5, cabin: 0.75, rock: 1.2, boulder: 0.8, cornice: 0.2, freeze: 0.08, tnt: 0.1, golden: 0.06 },
  },
  {
    key: 'resort', length: 680, halfWidth: 39, slope: 0.19, temp: -4, meltFlat: 1.52, meltRate: 0.15, wallReq: 15, wallName: 'Stone Wall', wallCoins: 420,
    driftMass: 1.45, roadEvery: 0, driftLines: 1.7,
    spawn: { skier: 5, snowmobile: 0.9, cannon: 0.7, kiosk: 0.8, snowcat: 0.7, pylon: 0.8, chalet: 1.35, station: 0.32, pineM: 4, pineL: 3.2, boulder: 0.8, cornice: 0.24, freeze: 0.1, tnt: 0.12, golden: 0.1 },
  },
  {
    key: 'village', length: 760, halfWidth: 47, slope: 0.15, temp: 2, meltFlat: 2.66, meltRate: 0.167, wallReq: 20, wallName: 'Rail Viaduct', wallCoins: 1000,
    driftMass: 2.1, roadEvery: 160, driftLines: 1.6,
    spawn: { villager: 4, cow: 1.6, lamp: 2, car: 1, houseA: 1.9, xmas: 0.25, barn: 0.6, houseB: 1.3, church: 0.28, pineL: 4, pineM: 2, chalet: 0.6, cornice: 0.25, freeze: 0.12, tnt: 0.12, golden: 0.08 },
  },
  {
    key: 'town', length: 840, halfWidth: 55, slope: 0.11, temp: 9, meltFlat: 4.18, meltRate: 0.187, wallReq: 26, wallName: 'Dam', wallCoins: 2300,
    driftMass: 2.9, roadEvery: 120, driftLines: 1.5,
    spawn: { villager: 3, lamp: 2.4, car: 1.6, billboard: 0.6, truck: 0.6, bus: 0.5, petrol: 0.42, watertower: 0.42, warehouse: 0.6, flats: 1.35, houseB: 1.6, houseA: 1.2, parktree: 4.5, cornice: 0.26, freeze: 0.14, tnt: 0.12, golden: 0.08 },
  },
  {
    key: 'city', length: 880, halfWidth: 63, slope: 0.075, temp: 16, meltFlat: 6.08, meltRate: 0.207, wallReq: 32, wallName: 'Sea Wall', wallCoins: 6000,
    driftMass: 3.9, roadEvery: 80, driftLines: 1.35,
    spawn: { villager: 3, lamp: 2.2, taxi: 2.4, bus: 0.6, statue: 0.35, towerS: 1.9, crane: 0.35, towerM: 1.25, ferris: 0.16, towerL: 0.6, flats: 1, parktree: 4.5, cornice: 0.28, freeze: 0.16, tnt: 0.12, golden: 0.08 },
  },
];

for (const z of ZONES) z.wallCoins = Math.round(ECON.wallBase * Math.pow(z.wallReq, ECON.wallPow));

export const ZONE_START: number[] = ZONES.reduce<number[]>((acc, _z, i) => {
  acc.push(i === 0 ? 0 : acc[i - 1] + ZONES[i - 1].length);
  return acc;
}, []);
export const MOUNTAIN_LENGTH = ZONES.reduce((s, z) => s + z.length, 0);
export const SEA_RUNOUT = 90;

export type StyleKey = 'frost' | 'sugar' | 'magma';

export interface Mountain {
  key: StyleKey;
  name: string;
  tagline: string;
  /** Multiplies every size requirement and shown size. */
  scale: number;
  coinMult: number;
  /** Multiplies melting: later mountains are hotter. */
  heat: number;
  zoneNames: string[];
  seaName: string;
}

export const MOUNTAINS: Mountain[] = [
  { key: 'frost', name: 'Frosty Peak', tagline: 'From the summit to the sea', scale: 1, coinMult: 1, heat: 1, zoneNames: ['The Summit', 'Pine Forest', 'Ski Resort', 'Snowy Village', 'Riverside Town', 'Harbour City'], seaName: 'the sea' },
  { key: 'sugar', name: 'Sugar Summit', tagline: 'Everything here is dessert', scale: 2, coinMult: 5, heat: 2.2, zoneNames: ['Icing Top', 'Lollipop Woods', 'Sherbet Slopes', 'Gingerbread Village', 'Caramel Town', 'Cake City'], seaName: 'the milkshake sea' },
  { key: 'magma', name: 'Mount Magma', tagline: 'You are lava now', scale: 3.5, coinMult: 24, heat: 4.6, zoneNames: ['The Crater', 'Ember Woods', 'Ash Slopes', 'Tiki Village', 'Smoky Town', 'Neon City'], seaName: 'the boiling sea' },
];

/** Style-specific names. Anything missing falls back to the base name. */
export const STYLE_NAMES: Record<StyleKey, Partial<Record<PropId, string>>> = {
  frost: {},
  sugar: {
    drift: 'Whipped Cream', cornice: 'Cream Mountain', sapling: 'Mint Sprig', snowman: 'Marshmallow Man', rock: 'Choc Chunk', boulder: 'Brownie Boulder', icespike: 'Rock Candy', igloo: 'Bonbon Dome',
    pineS: 'Lollipop', pineM: 'Candy Cane', pineL: 'Candyfloss Tree', parktree: 'Gumball Tree', logs: 'Wafer Rolls', tent: 'Candy Tent', cabin: 'Biscuit Hut', chalet: 'Gingerbread Lodge', houseA: 'Gingerbread House',
    houseB: 'Cupcake House', barn: 'Toffee Barn', church: 'Wedding-Cake Chapel', flats: 'Layer-Cake Flats', towerS: 'Wafer Block', towerM: 'Sundae Tower', towerL: 'Mega Cake', xmas: 'Croquembouche', goat: 'Pink Goat', cow: 'Milkshake Cow',
  },
  magma: {
    drift: 'Lava Pool', cornice: 'Lava Lake', sapling: 'Ember Bush', snowman: 'Tiki Idol', rock: 'Cinder', boulder: 'Basalt Boulder', icespike: 'Obsidian Spike', igloo: 'Fire Dome',
    pineS: 'Scorched Shrub', pineM: 'Palm Tree', pineL: 'Giant Palm', parktree: 'Ash Tree', cabin: 'Tiki Hut', chalet: 'Tiki Lodge', houseA: 'Stilt House', houseB: 'Clay House', church: 'Fire Temple', xmas: 'Torch Tower', goat: 'Fire Goat',
    towerS: 'Neon Block', towerM: 'Neon Tower', towerL: 'Neon Mega Tower', freeze: 'Heat Wave',
  },
};

export const propName = (id: PropId, style: StyleKey): string => STYLE_NAMES[style][id] ?? PROPS[id].name;

// ---------------------------------------------------------------------------
// Avalanche physics
// ---------------------------------------------------------------------------
export const PHYS = {
  baseSize: 2.3,
  minMass: 1,
  radius: (vs: number): number => 1.35 + 0.36 * vs,
  baseSpeed: 15.5,
  speedPerSize: 0.52,
  lateral: 0.95,
  surgeSpeed: 1.65,
  surgeBite: 1.35,
  surgeTime: 1.7,
  comboWindow: 1.25,
  comboStep: 0.025,
  comboMax: 60,
  freezeTime: 5,
  bonkLoss: 0.13,
  /** Share of a swallowed thing that turns into snow. */
  foodMass: 0.018,
};

// ---------------------------------------------------------------------------
// Upgrades
// ---------------------------------------------------------------------------
export type UpgradeId = 'pack' | 'freeze' | 'jaws' | 'fluff' | 'gravity' | 'greed' | 'surge' | 'reach' | 'core';

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  desc: string;
  base: number;
  growth: number;
  max: number;
  /** Human-readable effect at a level. */
  show: (lvl: number) => string;
}

export const UPG = {
  startSize: (l: number): number => PHYS.baseSize + 0.5 * l + 0.012 * l * l,
  melt: (l: number): number => Math.pow(0.962, l),
  bite: (l: number): number => 1 + 0.028 * l,
  drift: (l: number): number => 1 + 0.085 * l,
  speed: (l: number): number => 1 + 0.018 * l,
  coins: (l: number): number => 1 + 0.12 * l,
  surgeCharge: (l: number): number => 1 + 0.07 * l,
  surgeTime: (l: number): number => PHYS.surgeTime + 0.05 * l,
  reach: (l: number): number => 1 + 0.03 * l,
  bonk: (l: number): number => Math.pow(0.95, l),
};

const pct = (v: number): string => `${Math.round(v * 100)}%`;

export const UPGRADES: UpgradeDef[] = [
  { id: 'pack', name: 'Snowpack', desc: 'Start bigger', base: 29, growth: 1.522, max: 60, show: (l) => `Size ${UPG.startSize(l).toFixed(1)}` },
  { id: 'freeze', name: 'Deep Freeze', desc: 'Melt slower', base: 34, growth: 1.537, max: 45, show: (l) => `-${pct(1 - UPG.melt(l))}` },
  { id: 'fluff', name: 'Fluffy Snow', desc: 'Drifts feed you more', base: 31, growth: 1.508, max: 50, show: (l) => `+${pct(UPG.drift(l) - 1)}` },
  { id: 'greed', name: 'Greed', desc: 'Earn more coins', base: 44, growth: 1.58, max: 60, show: (l) => `+${pct(UPG.coins(l) - 1)}` },
  { id: 'jaws', name: 'Big Bite', desc: 'Swallow bigger things', base: 52, growth: 1.623, max: 40, show: (l) => `+${pct(UPG.bite(l) - 1)}` },
  { id: 'gravity', name: 'Gravity', desc: 'Slide faster', base: 39, growth: 1.609, max: 30, show: (l) => `+${pct(UPG.speed(l) - 1)}` },
  { id: 'surge', name: 'Surge', desc: 'Charges faster, lasts longer', base: 49, growth: 1.609, max: 30, show: (l) => `+${pct(UPG.surgeCharge(l) - 1)}` },
  { id: 'reach', name: 'Wide Load', desc: 'Grab from further away', base: 58, growth: 1.667, max: 25, show: (l) => `+${pct(UPG.reach(l) - 1)}` },
  { id: 'core', name: 'Ice Core', desc: 'Crashes cost less snow', base: 42, growth: 1.58, max: 30, show: (l) => `-${pct(1 - UPG.bonk(l))}` },
];

export const upgradeDef = (id: UpgradeId): UpgradeDef => UPGRADES.find((u) => u.id === id)!;
export function upgradeCost(id: UpgradeId, level: number): number {
  const u = upgradeDef(id);
  const raw = u.base * Math.pow(u.growth, level);
  const step = raw < 100 ? 1 : raw < 1000 ? 5 : raw < 10000 ? 50 : 10 ** (Math.floor(Math.log10(raw)) - 2);
  return Math.round(raw / step) * step;
}

// ---------------------------------------------------------------------------
// Riders
// ---------------------------------------------------------------------------
export type RiderId = 'yeti' | 'penguin' | 'goat' | 'nonna' | 'astro' | 'gnome' | 'snowman' | 'imp' | 'gold';

export interface RiderDef {
  id: RiderId;
  name: string;
  perk: string;
  /** Coin price, or a condition when `need` is set. */
  price: number;
  need?: { type: 'clear'; mountain: number } | { type: 'snacks'; count: number };
}

export const RIDERS: RiderDef[] = [
  { id: 'yeti', name: 'Bigfoot Benny', perk: 'Born for this', price: 0 },
  { id: 'penguin', name: 'Pip', perk: '+12% snow from drifts', price: 350 },
  { id: 'goat', name: 'Sir Baa', perk: 'Crashes cost 20% less', price: 1800 },
  { id: 'nonna', name: 'Nonna Pina', perk: '+15% coins', price: 7500 },
  { id: 'astro', name: 'Captain Cosmo', perk: 'Melts 8% slower', price: 30000 },
  { id: 'gnome', name: 'Gnorbert', perk: 'Surge charges 20% faster', price: 120000 },
  { id: 'snowman', name: 'Lord Carrot', perk: 'Starts 10% bigger', price: 0, need: { type: 'clear', mountain: 0 } },
  { id: 'imp', name: 'Cinder', perk: '+8% bite', price: 0, need: { type: 'clear', mountain: 1 } },
  { id: 'gold', name: 'Golden Benny', perk: '+30% coins', price: 0, need: { type: 'snacks', count: 90 } },
];

export const RIDER_PERK = {
  drift: (r: RiderId): number => (r === 'penguin' ? 1.12 : 1),
  bonk: (r: RiderId): number => (r === 'goat' ? 0.8 : 1),
  coins: (r: RiderId): number => (r === 'nonna' ? 1.15 : r === 'gold' ? 1.3 : 1),
  melt: (r: RiderId): number => (r === 'astro' ? 0.92 : 1),
  surge: (r: RiderId): number => (r === 'gnome' ? 1.2 : 1),
  start: (r: RiderId): number => (r === 'snowman' ? 1.1 : 1),
  bite: (r: RiderId): number => (r === 'imp' ? 1.08 : 1),
};
