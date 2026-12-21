import type { SaveManager } from './SaveManager';
import { SLOT_ITEMS, type CosmeticSlot } from './Cosmetics';
import { CAMPAIGN_LENGTH } from '../levels/Campaign';
import { todayKey } from '../levels/ProceduralModes';

export const MAX_HINTS = 15;

/** Stars, unlocks, records and hint tokens. Cosmetics unlock by star thresholds (nothing is spent). */
export class Progression {
  constructor(private save: SaveManager) {}

  get stars(): number {
    return this.save.totalStars;
  }

  isUnlocked(slot: CosmeticSlot, id: string): boolean {
    const item = SLOT_ITEMS[slot].find((i) => i.id === id);
    return !!item && this.stars >= item.cost;
  }

  /** Cosmetics that become available between two star totals. */
  newlyUnlocked(before: number, after: number): string[] {
    const out: string[] = [];
    for (const items of Object.values(SLOT_ITEMS)) for (const i of items) if (i.cost > before && i.cost <= after) out.push(i.name);
    return out;
  }

  recordCampaign(index: number, stars: number, accuracy: number): { first: boolean; improved: boolean } {
    const d = this.save.data;
    const prev = d.campaign.levels[index];
    const first = !prev;
    const improved = !prev || stars > prev.stars || accuracy > prev.accuracy + 1e-9;
    d.campaign.levels[index] = { stars: Math.max(prev?.stars ?? 0, stars), accuracy: Math.max(prev?.accuracy ?? 0, accuracy) };
    if (index >= d.campaign.unlocked) d.campaign.unlocked = Math.min(CAMPAIGN_LENGTH + 1, index + 1);
    d.stats.levelsCompleted++;
    if (first) this.addHints(1);
    this.save.save();
    return { first, improved };
  }

  recordDaily(stars: number, accuracy: number, moves: number): void {
    const d = this.save.data.daily;
    const key = todayKey();
    const prev = d.results[key];
    if (!prev) {
      const y = new Date();
      y.setDate(y.getDate() - 1);
      d.streak = d.lastDate === todayKey(y) ? d.streak + 1 : 1;
      d.lastDate = key;
    }
    d.results[key] = { stars: Math.max(prev?.stars ?? 0, stars), accuracy: Math.max(prev?.accuracy ?? 0, accuracy), moves: prev ? Math.min(prev.moves, moves) : moves };
    this.save.save();
  }

  recordEndless(): void {
    const e = this.save.data.endless;
    e.solved++;
    e.step++;
    e.streak++;
    e.bestStreak = Math.max(e.bestStreak, e.streak);
    if (e.streak % 3 === 0) this.addHints(1);
    this.save.save();
  }

  newEndlessRun(): void {
    const e = this.save.data.endless;
    e.runSeed = (Math.floor(Math.random() * 2 ** 30) + 1) >>> 0;
    e.step = 0;
    e.streak = 0;
    this.save.save();
  }

  addHints(n: number): void {
    this.save.data.hints = Math.min(MAX_HINTS, this.save.data.hints + n);
  }

  useHint(): boolean {
    if (this.save.data.hints <= 0) return false;
    this.save.data.hints--;
    this.save.save();
    return true;
  }
}
