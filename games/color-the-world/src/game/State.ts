// Single source of truth for progression state (serialised by Save).
import { TOOLS, UPGRADES, UPGRADE_BY_ID, type ToolId, type UpgradeId } from '../config/economy';
import { DISTRICTS, SPAWN, type DistrictId } from '../world/layout';

export const SAVE_VERSION = 3;
export const LAYOUT_VERSION = 7;

export interface Settings {
  sensitivity: number;
  fov: number;
  reducedMotion: boolean;
  autoPaint: boolean;
  music: number;
  sfx: number;
  ambience: number;
  quality: 'auto' | 'low' | 'medium' | 'high';
  invertY: boolean;
  showFps: boolean;
}

export interface GameState {
  version: number;
  layoutVersion: number;
  coins: number;
  paint: number;
  tools: ToolId[];
  tool: ToolId;
  upgrades: Record<UpgradeId, number>;
  player: { x: number; y: number; z: number; yaw: number; pitch: number };
  towers: Partial<Record<DistrictId, boolean>>;
  milestones: Partial<Record<DistrictId, number[]>>;
  drones: { count: number; assign: (DistrictId | 'auto')[] };
  crystals: number[];
  achievements: string[];
  playtime: number;
  tutorial: number;
  completed: boolean;
  creative: boolean;
  palette: number;
  skin: number;
  dayPhase: number;
  stats: { coinsEarned: number; areaRestored: number; objects: number; distance: number; shots: number; firstObjectAt: number; firstUpgradeAt: number; toolUnlockTimes: Partial<Record<ToolId, number>> };
  settings: Settings;
}

export function defaultSettings(): Settings {
  return { sensitivity: 1, fov: 75, reducedMotion: false, autoPaint: false, music: 0.5, sfx: 0.8, ambience: 0.7, quality: 'auto', invertY: false, showFps: false };
}

export function newState(settings?: Settings): GameState {
  const upgrades = {} as Record<UpgradeId, number>;
  for (const u of UPGRADES) upgrades[u.id] = 0;
  return {
    version: SAVE_VERSION,
    layoutVersion: LAYOUT_VERSION,
    coins: 0,
    paint: UPGRADE_BY_ID.capacity.levels[0],
    tools: ['brush'],
    tool: 'brush',
    upgrades,
    player: { x: SPAWN.x, y: 0, z: SPAWN.z, yaw: SPAWN.yaw, pitch: -0.05 },
    towers: {},
    milestones: {},
    drones: { count: 0, assign: [] },
    crystals: [],
    achievements: [],
    playtime: 0,
    tutorial: 0,
    completed: false,
    creative: false,
    palette: 0,
    skin: 0,
    dayPhase: 0.36,
    stats: { coinsEarned: 0, areaRestored: 0, objects: 0, distance: 0, shots: 0, firstObjectAt: -1, firstUpgradeAt: -1, toolUnlockTimes: { brush: 0 } },
    settings: settings ?? defaultSettings(),
  };
}

/** Bring older / partial saves up to the current shape. */
export function migrate(raw: Partial<GameState>): GameState {
  const base = newState(raw.settings ? { ...defaultSettings(), ...raw.settings } : undefined);
  const s = { ...base, ...raw } as GameState;
  s.upgrades = { ...base.upgrades, ...(raw.upgrades ?? {}) };
  s.stats = { ...base.stats, ...(raw.stats ?? {}) };
  s.drones = { ...base.drones, ...(raw.drones ?? {}) };
  s.tools = (raw.tools ?? base.tools).filter((t) => TOOLS.some((d) => d.id === t));
  if (!s.tools.includes('brush')) s.tools.unshift('brush');
  if (!s.tools.includes(s.tool)) s.tool = 'brush';
  for (const d of DISTRICTS) s.milestones[d.id] ??= [];
  s.version = SAVE_VERSION;
  return s;
}

export function upgradeValue(state: GameState, id: UpgradeId): number {
  const def = UPGRADE_BY_ID[id];
  return def.levels[Math.min(def.levels.length - 1, state.upgrades[id] ?? 0)];
}
