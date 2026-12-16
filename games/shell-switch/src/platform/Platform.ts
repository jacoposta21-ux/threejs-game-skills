import { createCrazyPlatform } from './CrazyGames';

/**
 * Every platform call goes through here so the rest of the game never touches
 * the SDK (or browser storage) directly. SHELL SWITCH 2.0 targets CrazyGames
 * only; without the SDK (dev server, local file) every call degrades to a safe
 * no-op, ads complete instantly and saves fall back to localStorage.
 */
export const STORAGE_KEYS = ['shell-switch-2-save', 'shell-switch-settings-v1'] as const;

export const Platform = createCrazyPlatform(STORAGE_KEYS);
export type PlatformApi = typeof Platform;
