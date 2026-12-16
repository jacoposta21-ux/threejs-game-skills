/**
 * Quality tiers and an adaptive governor for the "Auto" graphics setting.
 *
 * Tier 0 is the best look; higher tiers trade resolution, shadow detail and
 * particle density for frame rate. The governor watches real frame intervals
 * during active play and steps one tier at a time, with hysteresis so it does
 * not bounce between two tiers.
 */
import { IS_MOBILE } from './Renderer';

export interface QualityTier {
  dpr: number;
  shadow: number;
  vfx: number;
  /** Cheaper level dressing (fewer lights, shorter draw distance). */
  lowCost: boolean;
}

const DEV_DPR = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;

export const TIERS: QualityTier[] = [
  { dpr: Math.min(DEV_DPR, 2), shadow: 2048, vfx: 1, lowCost: false },
  { dpr: Math.min(DEV_DPR, 1.5), shadow: IS_MOBILE ? 1024 : 2048, vfx: 1, lowCost: false },
  { dpr: Math.min(DEV_DPR, 1.25), shadow: 1024, vfx: 0.8, lowCost: false },
  { dpr: 1, shadow: 1024, vfx: 0.6, lowCost: true },
  { dpr: Math.min(DEV_DPR, 0.85), shadow: 512, vfx: 0.5, lowCost: true },
  { dpr: Math.min(DEV_DPR, 0.7), shadow: 512, vfx: 0.4, lowCost: true },
];

/** Fixed tiers for the manual settings (same look as before Auto existed). */
export const MANUAL_HIGH = IS_MOBILE ? 1 : 0;
export const MANUAL_LOW: QualityTier = { dpr: 1, shadow: 512, vfx: 0.5, lowCost: true };

const WINDOW_S = 1.5;
const DOWN_FPS = 47;
const UP_FPS = 57;
const UP_WINDOWS = 4;

export class AutoQuality {
  tier: number;
  private last = 0;
  private acc = 0;
  private frames = 0;
  private goodWindows = 0;
  private cooldown = 0;
  /** Times each tier was abandoned for being too slow; a tier that failed twice is not retried. */
  private fails = TIERS.map(() => 0);

  constructor(private readonly onChange: (tier: number) => void) {
    this.tier = IS_MOBILE ? 2 : 1;
  }

  /** Forget the timing history (after loading, pausing, tab switches). */
  reset(): void {
    this.last = 0;
    this.acc = 0;
    this.frames = 0;
    this.goodWindows = 0;
  }

  /** Call once per rendered frame while the player is actually playing. */
  sample(): void {
    const now = performance.now();
    if (this.last === 0) {
      this.last = now;
      return;
    }
    const dt = (now - this.last) / 1000;
    this.last = now;
    if (dt > 0.25) return; // hitch, tab switch or load: not representative
    if (this.cooldown > 0) {
      this.cooldown -= dt;
      return;
    }
    this.acc += dt;
    this.frames += 1;
    if (this.acc < WINDOW_S) return;
    const fps = this.frames / this.acc;
    this.acc = 0;
    this.frames = 0;
    if (fps < DOWN_FPS && this.tier < TIERS.length - 1) {
      this.fails[this.tier] += 1;
      this.set(this.tier + 1);
    } else if (fps > UP_FPS && this.tier > 0 && this.fails[this.tier - 1] < 2) {
      this.goodWindows += 1;
      if (this.goodWindows >= UP_WINDOWS) this.set(this.tier - 1);
    } else {
      this.goodWindows = 0;
    }
  }

  private set(t: number): void {
    this.tier = t;
    this.goodWindows = 0;
    this.cooldown = 1; // let the new settings settle (shadow map realloc etc.)
    this.onChange(t);
  }
}
