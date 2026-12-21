import type { LevelDef } from './LevelTypes';
import { GameState } from '../core/GameState';
import { compTotal, UNIT } from '../core/Liquid';

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

/** Structural and solvability checks for any level (campaign, endless, daily, tests). */
export function validateLevel(level: LevelDef): ValidationResult {
  const errors: string[] = [];
  if (!level.targets.length) errors.push('no targets');
  const targetTubes = level.tubes.filter((t) => t.role === 'target');
  if (targetTubes.length !== level.targets.length) errors.push('target tube count mismatch');
  level.tubes.forEach((t, i) => {
    const vol = compTotal(t.contents);
    if (vol % UNIT !== 0) errors.push(`tube ${i} non-integer volume`);
    if (vol > t.capacity * UNIT) errors.push(`tube ${i} over capacity`);
    if (t.contents.some((v) => v < 0 || !Number.isInteger(v))) errors.push(`tube ${i} invalid composition`);
    // Correction levels start with part of a recipe in the flask; it must never be full.
    if (t.role === 'target' && vol >= t.capacity * UNIT) errors.push(`target tube ${i} prefilled to capacity`);
    if (t.role === 'target' && vol !== 0 && level.kind !== 'correct') errors.push(`target tube ${i} not empty`);
  });
  level.targets.forEach((t, i) => {
    if (compTotal(t.composition) !== t.volume * UNIT) errors.push(`target ${i} volume mismatch`);
    const tube = level.tubes.find((x) => x.role === 'target' && x.target === i);
    if (!tube || tube.capacity !== t.volume) errors.push(`target ${i} tube capacity mismatch`);
  });
  // Replay the known solution.
  const g = new GameState(level);
  const before = g.pigmentTotals();
  for (const [k, m] of level.solution.entries()) {
    const err = g.canPour(m.from, m.to);
    if (err) {
      errors.push(`solution step ${k} illegal: ${err}`);
      break;
    }
    g.pour(m.from, m.to);
  }
  if (!errors.length) {
    if (!g.isComplete()) errors.push('solution does not complete the level');
    else if (g.result().stars !== 3) errors.push('solution is not exact');
    if (JSON.stringify(g.pigmentTotals()) !== JSON.stringify(before)) errors.push('pigment not conserved');
  }
  // Must not be already solved at start.
  if (new GameState(level).isComplete()) errors.push('solved at start');
  return { ok: errors.length === 0, errors };
}
