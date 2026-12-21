import { GameState } from '../core/GameState';
import type { Move } from './LevelTypes';
import { UNIT, compTotal, fractions } from '../core/Liquid';
import { PIGMENT_COUNT } from '../colors/Pigments';

/**
 * Hint / validation solver.
 *
 * - `solutionPrefix` recognises states on the recorded solution path (exact
 *   integer comparison), giving a guaranteed-correct next move.
 * - `beamSolve` is a bounded best-first beam search over one-unit pours from any
 *   state. The heuristic works in pigment space: for every target it measures the
 *   pigment still missing, the pigment that is already in excess (which can only
 *   be removed by pouring out), whether enough of each pigment still exists outside
 *   the targets, and how well intermediate mixtures match what targets still need.
 * - `bfsMinSolution` is an exhaustive breadth-first search for small puzzles,
 *   used in tests and difficulty validation.
 */

function stateKey(s: GameState): string {
  let k = '';
  for (const t of s.tubes) k += t.comp.join(',') + '|';
  return k;
}

export function solutionStateKeys(initial: GameState, solution: Move[]): Map<string, number> {
  const s = initial.clone();
  const map = new Map<string, number>();
  map.set(stateKey(s), 0);
  solution.forEach((m, i) => {
    s.pour(m.from, m.to);
    map.set(stateKey(s), i + 1);
  });
  return map;
}

/** Index of the next solution step if `state` lies on the recorded solution path. */
export function solutionPrefix(state: GameState, keys: Map<string, number>, extraTubes: number): number | null {
  // Extra (bonus) tubes must be empty to compare against recorded states.
  const base = state.clone();
  for (let i = 0; i < extraTubes; i++) {
    const t = base.tubes.pop();
    if (t && compTotal(t.comp) > 0) return null;
  }
  const k = keys.get(stateKey(base));
  return k === undefined ? null : k;
}

function heuristic(s: GameState): number {
  const level = s.level;
  let h = 0;
  const outside = new Array(PIGMENT_COUNT).fill(0);
  s.tubes.forEach((t) => {
    if (t.role !== 'target') for (let p = 0; p < PIGMENT_COUNT; p++) outside[p] += t.comp[p];
  });
  const needs: number[][] = [];
  for (const t of s.tubes) {
    if (t.role !== 'target' || t.target === undefined) continue;
    const goal = level.targets[t.target].composition;
    const need = new Array(PIGMENT_COUNT).fill(0);
    let excess = 0, missing = 0;
    for (let p = 0; p < PIGMENT_COUNT; p++) {
      const d = goal[p] - t.comp[p];
      if (d < 0) excess += -d;
      else {
        missing += d;
        need[p] = d;
        if (d > outside[p] + 1) h += 40; // not enough pigment left anywhere
      }
    }
    h += (excess / UNIT) * 4 + missing / UNIT;
    needs.push(need);
  }
  // Reward intermediate mixtures whose proportions match a remaining need.
  for (const t of s.tubes) {
    if (t.role !== 'mix' || compTotal(t.comp) === 0) continue;
    const f = fractions(t.comp);
    let best = 1;
    for (const need of needs) {
      const tot = need.reduce((a, b) => a + b, 0);
      if (tot <= 0) continue;
      let dist = 0;
      for (let p = 0; p < PIGMENT_COUNT; p++) dist += Math.abs(f[p] - need[p] / tot);
      best = Math.min(best, dist / 2);
    }
    h += best * 0.8;
  }
  return h;
}

export interface SolveResult {
  moves: Move[];
  accuracy: number;
  stars: number;
}

export function beamSolve(start: GameState, opts: { width?: number; depth?: number; budget?: number; timeMs?: number } = {}): SolveResult | null {
  const width = opts.width ?? 32;
  const depth = opts.depth ?? 48;
  const budget = opts.budget ?? 40000;
  const deadline = performance.now() + (opts.timeMs ?? 400);
  type Node = { s: GameState; path: Move[]; h: number };
  let beam: Node[] = [{ s: start.clone(), path: [], h: heuristic(start) }];
  const seen = new Set<string>([stateKey(start)]);
  let best: SolveResult | null = null;
  let evals = 0;
  if (start.isComplete()) {
    const r = start.result();
    return { moves: [], accuracy: r.accuracy, stars: r.stars };
  }
  for (let d = 0; d < depth && beam.length; d++) {
    const next: Node[] = [];
    for (const node of beam) {
      for (const m of node.s.legalMoves()) {
        // Pouring back into a pure starting tube is almost never useful: prune it.
        if (node.s.tubes[m.to].role === 'source') continue;
        const s = node.s.clone();
        s.pour(m.from, m.to);
        const key = stateKey(s);
        if (seen.has(key)) continue;
        seen.add(key);
        evals++;
        const path = node.path.concat(m);
        if (s.isComplete()) {
          const r = s.result();
          if (!best || r.accuracy > best.accuracy + 1e-9 || (Math.abs(r.accuracy - best.accuracy) < 1e-9 && path.length < best.moves.length)) {
            best = { moves: path, accuracy: r.accuracy, stars: r.stars };
          }
          if (r.stars === 3) return best;
          continue;
        }
        next.push({ s, path, h: heuristic(s) + path.length * 0.02 });
        if (evals > budget) break;
      }
      if (evals > budget || performance.now() > deadline) break;
    }
    next.sort((a, b) => a.h - b.h);
    beam = next.slice(0, width);
    if (evals > budget || performance.now() > deadline) break;
  }
  return best;
}

/** Exhaustive BFS for small puzzles: shortest move count reaching a 3-star completion. */
export function bfsMinSolution(start: GameState, maxNodes = 200000): number | null {
  let frontier: GameState[] = [start.clone()];
  const seen = new Set<string>([stateKey(start)]);
  let depth = 0;
  let nodes = 0;
  while (frontier.length) {
    const next: GameState[] = [];
    for (const s of frontier) {
      if (s.isComplete() && s.result().stars === 3) return depth;
      for (const m of s.legalMoves()) {
        const c = s.clone();
        c.pour(m.from, m.to);
        const k = stateKey(c);
        if (seen.has(k)) continue;
        seen.add(k);
        if (++nodes > maxNodes) return null;
        next.push(c);
      }
    }
    frontier = next;
    depth++;
  }
  return null;
}
