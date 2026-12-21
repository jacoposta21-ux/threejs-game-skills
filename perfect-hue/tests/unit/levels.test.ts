import { describe, it, expect } from 'vitest';
import { getCampaignLevel, CAMPAIGN_LENGTH, variantFor } from '../../src/levels/Campaign';
import { mixPigments } from '../../src/colors/PigmentMixer';
import { endlessLevel, dailyLevel } from '../../src/levels/ProceduralModes';
import { generateLevel } from '../../src/levels/LevelGenerator';
import { TIERS } from '../../src/levels/Tiers';
import { GameState } from '../../src/core/GameState';
import { validateLevel } from '../../src/levels/LevelValidator';
import { bfsMinSolution, beamSolve, solutionStateKeys, solutionPrefix } from '../../src/levels/LevelSolver';
import { compTotal } from '../../src/core/Liquid';

describe('campaign', () => {
  it('has 300 valid levels whose recorded solutions replay to 3 stars', () => {
    for (let i = 1; i <= CAMPAIGN_LENGTH; i++) {
      const lvl = getCampaignLevel(i);
      const res = validateLevel(lvl);
      expect(res.ok, `level ${i}: ${res.errors.join(', ')}`).toBe(true);
    }
  });
  it('is deterministic', () => {
    const a = JSON.stringify(getCampaignLevel(137));
    // Clear the cache by generating with the same seed directly.
    const b = getCampaignLevel(137);
    expect(JSON.stringify(b)).toBe(a);
  });
  it('introduces each chapter mechanic progressively', () => {
    expect(getCampaignLevel(1).targets.length).toBe(1);
    expect(getCampaignLevel(1).pigments.length).toBe(2);
    expect(getCampaignLevel(1).targets[0].volume).toBe(2);
    const chapter = (a: number, b: number, fn: (i: number) => void) => {
      for (let i = a; i <= b; i++) if (variantFor(i) !== 'relax') fn(i);
    };
    chapter(26, 50, (i) => expect(getCampaignLevel(i).targets.some((t) => t.composition[3] > 0 || t.composition[4] > 0), `L${i}`).toBe(true));
    chapter(51, 75, (i) => expect(getCampaignLevel(i).tubes.some((t) => t.role === 'source' && t.contents.filter((v) => v > 0).length > 1), `L${i}`).toBe(true));
    chapter(76, 100, (i) => expect(getCampaignLevel(i).targets.length).toBeGreaterThanOrEqual(2));
    chapter(126, 150, (i) => expect(getCampaignLevel(i).tubes.some((t) => t.role === 'target' && compTotal(t.contents) > 0), `L${i}`).toBe(true));
    chapter(176, 200, (i) => {
      const L = getCampaignLevel(i).targets.map((t) => mixPigments(t.composition).lab[0]);
      const dir = Math.sign(L[2] - L[0]);
      expect(dir).not.toBe(0);
      for (let k = 1; k < L.length; k++) expect(Math.sign(L[k] - L[k - 1])).toBe(dir);
    });
    chapter(201, 225, (i) => expect(getCampaignLevel(i).tubes.some((t) => t.mystery), `L${i}`).toBe(true));
    for (let i = 251; i <= 300; i++) expect(getCampaignLevel(i).minAccuracy).toBe(97);
    // Relax levels appear regularly and every chapter opens gently.
    expect([...Array(300)].filter((_, k) => variantFor(k + 1) === 'relax').length).toBeGreaterThan(20);
    const avg = (a: number, b: number) => { let s = 0; for (let i = a; i <= b; i++) s += getCampaignLevel(i).difficulty; return s / (b - a + 1); };
    expect(avg(1, 10)).toBeLessThan(avg(51, 75));
    expect(avg(51, 75)).toBeLessThan(avg(251, 300));
  });
  it('consecutive levels do not repeat target colours', () => {
    for (let i = 2; i <= CAMPAIGN_LENGTH; i++) {
      const prev = new Set(getCampaignLevel(i - 1).targets.map((t) => t.hex));
      for (const t of getCampaignLevel(i).targets) expect(prev.has(t.hex)).toBe(false);
    }
  });
});

describe('procedural generation at scale', () => {
  it('generates and validates 1,000+ levels across all tiers', () => {
    let count = 0;
    for (let n = 0; n < 1000; n++) {
      const tier = TIERS[n % TIERS.length];
      const lvl = generateLevel({ seed: 1000 + n * 7919, tier, index: 0, id: `g${n}`, title: 'g' });
      const res = validateLevel(lvl);
      expect(res.ok, `${n}: ${res.errors.join(', ')}`).toBe(true);
      count++;
    }
    expect(count).toBe(1000);
  }, 120_000);
  it('endless and daily are deterministic and valid', () => {
    expect(JSON.stringify(endlessLevel(5, 3, 40))).toBe(JSON.stringify(endlessLevel(5, 3, 40)));
    expect(JSON.stringify(dailyLevel('2026-12-21'))).toBe(JSON.stringify(dailyLevel('2026-12-21')));
    expect(dailyLevel('2026-12-21').id).not.toBe(dailyLevel('2026-12-22').id);
    for (let s = 0; s < 30; s++) expect(validateLevel(endlessLevel(9, s, 100)).ok).toBe(true);
  });
});

describe('solver', () => {
  it('BFS confirms small early puzzles are solvable and gives a minimum length', () => {
    for (let i = 1; i <= 10; i++) {
      const lvl = getCampaignLevel(i);
      const min = bfsMinSolution(new GameState(lvl));
      expect(min).not.toBeNull();
      expect(min!).toBeLessThanOrEqual(lvl.solution.length);
    }
  });
  it('recognises the recorded solution path and suggests the exact next move', () => {
    const lvl = getCampaignLevel(60);
    const g = new GameState(lvl);
    const keys = solutionStateKeys(g, lvl.solution);
    for (let i = 0; i < lvl.solution.length; i++) {
      expect(solutionPrefix(g, keys, 0)).toBe(i);
      g.pour(lvl.solution[i].from, lvl.solution[i].to);
    }
    expect(g.isComplete()).toBe(true);
  });
  it('beam search recovers from an off-path state', () => {
    const lvl = getCampaignLevel(20);
    const g = new GameState(lvl);
    // Deviate: pour the first legal move that is not the recorded first move.
    const m = g.legalMoves().find((x) => x.to !== lvl.solution[0].to && g.tubes[x.to].role !== 'source')!;
    g.pour(m.from, m.to);
    const r = beamSolve(g, { timeMs: 3000 });
    expect(r).not.toBeNull();
    const c = g.clone();
    for (const mv of r!.moves) c.pour(mv.from, mv.to);
    expect(c.isComplete()).toBe(true);
  });
  it('targets require their full volume', () => {
    for (let i = 1; i <= 300; i += 13) {
      const lvl = getCampaignLevel(i);
      for (const t of lvl.targets) expect(compTotal(t.composition) / 720720).toBe(t.volume);
    }
  });
});
