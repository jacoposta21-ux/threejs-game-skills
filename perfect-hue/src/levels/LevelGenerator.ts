import { Rng } from './Rng';
import type { LevelDef, Move, TubeDef, TargetDef } from './LevelTypes';
import type { TierConfig } from './Tiers';
import { P, PIGMENT_COUNT } from '../colors/Pigments';
import { compFromUnits, emptyComp, compTotal, UNIT, type Composition } from '../core/Liquid';
import { GameState } from '../core/GameState';
import { mixPigments } from '../colors/PigmentMixer';
import { rgbToHex, deltaE2000, labToLch, type Lab } from '../colors/ColorMath';
import { nameColor } from '../colors/ColorNaming';

/**
 * Constructive, deterministic level generator.
 *
 * 1. pick a pigment inventory and tube layout for the tier
 * 2. plan a legal sequence of pours (direct recipes, intermediate mixtures,
 *    shared mixtures and multi-step chains)
 * 3. size the inventory from the plan (+ tier slack) and build the tubes
 * 4. simulate the full sequence with the real integer liquid engine
 * 5. the resulting target-tube compositions become the target colours
 * 6. the initial state is kept and the sequence is stored as the known solution
 * 7. validate (replay, distinctness, non-triviality, readability)
 */

type Ingredient = { kind: 'pure'; pigment: number } | { kind: 'premix'; slot: number };

interface PlanTube {
  role: 'source' | 'premix' | 'mix' | 'target';
  pigment?: number;
  premixUnits?: number[];
  capacity: number;
  planned: number; // peak planned volume (mix/target)
  level: number; // running planned volume
  used: number; // units drawn (sources/premix)
  target?: number;
}

interface PlanStep {
  from: number;
  to: number;
  count: number;
}

export interface GenerateOptions {
  seed: number;
  /** Target Labs of recently generated levels: new targets must look different. */
  avoid?: Lab[];
  tier: TierConfig;
  index: number;
  id: string;
  title: string;
  maxAttempts?: number;
  /** Difficulty rhythm inside a chapter. */
  variant?: 'intro' | 'easy' | 'medium' | 'hard';
}

function partition(rng: Rng, total: number, parts: number): number[] {
  // Random composition of `total` into `parts` positive integers.
  const out = new Array(parts).fill(1);
  for (let i = parts; i < total; i++) out[rng.int(0, parts - 1)]++;
  return out;
}

function gcdAll(v: number[]): number {
  const g = (a: number, b: number): number => (b ? g(b, a % b) : a);
  return v.reduce((a, b) => g(a, b), 0);
}

export function generateLevel(opts: GenerateOptions): LevelDef {
  const max = opts.maxAttempts ?? 400;
  for (let attempt = 0; attempt < max; attempt++) {
    const rng = new Rng((opts.seed ^ Math.imul(attempt + 1, 0x9e3779b1)) >>> 0);
    const lvl = attemptLevel(rng, opts);
    if (lvl) return lvl;
  }
  throw new Error(`Generator failed for ${opts.id}`);
}

function attemptLevel(rng: Rng, opts: GenerateOptions): LevelDef | null {
  const tier = opts.tier;
  let pigSet = rng.pick(tier.pigmentSets).slice();
  if (tier.id === 1 && opts.index > 0) pigSet = tier.pigmentSets[(opts.index - 1) % tier.pigmentSets.length].slice();
  const variant = opts.variant ?? 'medium';
  const easy = variant === 'intro' || variant === 'easy';
  const nTargets = easy ? tier.targets[0] : variant === 'hard' ? tier.targets[1] : rng.int(tier.targets[0], tier.targets[1]);
  const premixCount = Math.min(variant === 'intro' ? tier.premix[0] || (tier.requirePremix ? 1 : 0) : rng.int(tier.premix[0], tier.premix[1]), 2);
  const vMid = Math.round((tier.targetVolume[0] + tier.targetVolume[1]) / 2);
  const vRange: [number, number] = variant === 'intro' ? [tier.targetVolume[0], tier.targetVolume[0]] : easy ? [tier.targetVolume[0], vMid] : variant === 'hard' ? [vMid, tier.targetVolume[1]] : tier.targetVolume;
  const mixScale = variant === 'intro' ? 0.25 : variant === 'easy' ? 0.6 : variant === 'hard' ? 1.35 : 1;
  const chainChance = variant === 'intro' ? 0 : tier.chainChance * mixScale;
  const mixChance = Math.min(0.95, tier.mixChance * mixScale);
  const sharedChance = variant === 'intro' ? 0 : tier.sharedMixChance;

  const tubes: PlanTube[] = [];
  const pureIndex = new Map<number, number>();
  for (const p of pigSet) {
    pureIndex.set(p, tubes.length);
    tubes.push({ role: 'source', pigment: p, capacity: 0, planned: 0, level: 0, used: 0 });
  }
  const premixSlots: number[] = [];
  for (let i = 0; i < premixCount; i++) {
    const a = rng.pick(pigSet);
    let b = rng.pick(pigSet);
    if (b === a) b = pigSet[(pigSet.indexOf(a) + 1) % pigSet.length];
    const units = new Array(PIGMENT_COUNT).fill(0);
    const total = rng.int(5, 8);
    // Avoid premixes dominated by black (unreadable starting tubes).
    const shareA = rng.int(1, total - 1);
    units[a] += shareA;
    units[b] += total - shareA;
    if (units[P.Black] > 2) { units[P.Black] = 1; units[a === P.Black ? b : a] = total - 1; }
    premixSlots.push(tubes.length);
    tubes.push({ role: 'premix', premixUnits: units, capacity: 0, planned: 0, level: 0, used: 0 });
  }

  const ingredients: Ingredient[] = [
    ...pigSet.map((p) => ({ kind: 'pure', pigment: p }) as Ingredient),
    ...premixSlots.map((s) => ({ kind: 'premix', slot: s }) as Ingredient),
  ];
  const ingTube = (ing: Ingredient) => (ing.kind === 'pure' ? pureIndex.get(ing.pigment)! : ing.slot);

  const steps: PlanStep[] = [];
  const mixTubes: number[] = [];
  const newMix = (minCap: number): number | null => {
    const caps = tier.mixCapacity.filter((c) => c >= minCap);
    if (!caps.length) return null;
    const idx = tubes.length;
    tubes.push({ role: 'mix', capacity: rng.pick(caps), planned: 0, level: 0, used: 0 });
    mixTubes.push(idx);
    return idx;
  };
  const pour = (from: number, to: number, count: number) => {
    if (count <= 0) return;
    steps.push({ from, to, count });
    const t = tubes[to];
    t.level += count;
    t.planned = Math.max(t.planned, t.level);
    const f = tubes[from];
    if (f.role === 'source' || f.role === 'premix') f.used += count;
    else f.level -= count;
  };

  const targetTubes: number[] = [];
  let usedTintShade = false;
  let complexity = 0;
  let sharedLeft: number | null = null; // mix tube index with leftover for sharing
  const isPremix = (i: Ingredient) => i.kind === 'premix';

  if (tier.gradient) {
    // One base mixture, stepped lighter (white) or darker (black) across the targets.
    const chroma = pigSet.filter((p) => p !== P.White && p !== P.Black);
    const shifters = pigSet.filter((p) => p === P.White || p === P.Black);
    if (chroma.length < 2 || !shifters.length) return null;
    const shifter = shifters.includes(P.White) && (shifters.length === 1 || rng.chance(0.7)) ? P.White : P.Black;
    const a = rng.pick(chroma);
    let b = rng.pick(chroma);
    if (b === a) b = chroma[(chroma.indexOf(a) + 1) % chroma.length];
    const vols = Array.from({ length: nTargets }, () => rng.int(vRange[0], vRange[1]));
    // White: 0,1,2… units per step. Black is strong: 0,1,1 with less base in later flasks.
    const shift = vols.map((_, t) => (shifter === P.Black ? Math.min(1, t) : t));
    if (shifter === P.Black) for (let t = 2; t < nTargets; t++) vols[t] = Math.max(2, vols[t] - 1);
    const baseNeed = vols.reduce((acc, v, t) => acc + v - shift[t], 0);
    const m = newMix(Math.min(12, baseNeed));
    if (m === null || baseNeed > tubes[m].capacity) return null;
    const M = Math.min(tubes[m].capacity, baseNeed + rng.int(0, 1));
    const parts = partition(rng, M, 2);
    pour(pureIndex.get(a)!, m, parts[0]);
    pour(pureIndex.get(b)!, m, parts[1]);
    for (let t = 0; t < nTargets; t++) {
      const V = vols[t];
      const tIdx = tubes.length;
      tubes.push({ role: 'target', capacity: V, planned: 0, level: 0, used: 0, target: t });
      targetTubes.push(tIdx);
      pour(m, tIdx, V - shift[t]);
      if (shift[t]) pour(pureIndex.get(shifter)!, tIdx, shift[t]);
      if (tubes[tIdx].level !== V || tubes[m].level < 0) return null;
      complexity += 3;
    }
    usedTintShade = true;
  }

  for (let t = tier.gradient ? nTargets : 0; t < nTargets; t++) {
    let V = rng.int(vRange[0], vRange[1]);
    if (tier.id === 1 && opts.index > 0 && opts.index <= 3) V = 2;
    const tIdx = tubes.length;
    tubes.push({ role: 'target', capacity: V, planned: 0, level: 0, used: 0, target: t });
    targetTubes.push(tIdx);

    let k = Math.min(rng.int(tier.pigmentsPerTarget[0], tier.pigmentsPerTarget[1]), ingredients.length, V);
    k = Math.max(2, k);
    let chosen = rng.shuffle(ingredients.slice()).slice(0, k);
    if (tier.requirePremix && premixSlots.length && !chosen.some(isPremix)) chosen[0] = ingredients.find(isPremix)!;
    if (tier.requireTintShade && !usedTintShade && t === nTargets - 1) {
      const ts = ingredients.find((i) => i.kind === 'pure' && (i.pigment === P.White || i.pigment === P.Black));
      if (ts && !chosen.includes(ts)) chosen[chosen.length - 1] = ts;
    }
    // Black is extremely strong: keep it to a single minor ingredient.
    if (chosen.some((i) => i.kind === 'pure' && (i.pigment === P.White || i.pigment === P.Black))) usedTintShade = true;
    const isBlack = (i: Ingredient) => i.kind === 'pure' && i.pigment === P.Black;

    const shareable = sharedLeft !== null && tubes[sharedLeft].level >= 2 && rng.chance(sharedChance);
    const roll = rng.next();
    if (shareable && sharedLeft !== null) {
      // Reuse an intermediate mixture prepared for an earlier target, then tweak it.
      const m: number = sharedLeft;
      const take = Math.min(tubes[m].level, rng.int(Math.max(1, V - 2), V - 1));
      pour(m, tIdx, take);
      const extra = chosen.filter((i) => !isBlack(i) || V - take <= 1);
      if (!extra.length) return null;
      const parts = partition(rng, V - take, Math.min(extra.length, V - take));
      parts.forEach((c, i) => pour(ingTube(extra[i]), tIdx, c));
      complexity += 3;
      sharedLeft = tubes[m].level >= 2 ? m : null;
    } else if (roll < chainChance && k >= 3) {
      // Two-stage chain: base mixture → refined mixture → target.
      const m1 = newMix(6), m2 = newMix(V + 2);
      if (m1 === null || m2 === null) return null;
      const base = chosen.slice(0, 2);
      const M1 = rng.int(4, Math.min(tubes[m1].capacity, 8));
      partition(rng, M1, 2).forEach((c, i) => pour(ingTube(base[i]), m1, isBlack(base[i]) ? Math.min(c, 1) : c));
      const take = rng.int(2, Math.max(2, Math.min(tubes[m1].level - 1, V)));
      pour(m1, m2, take);
      const rest = chosen.slice(2);
      const restTotal = rng.int(rest.length, Math.max(rest.length, Math.min(tubes[m2].capacity - take, 4)));
      partition(rng, restTotal, rest.length).forEach((c, i) => pour(ingTube(rest[i]), m2, isBlack(rest[i]) ? 1 : c));
      if (tubes[m2].level < V) return null;
      pour(m2, tIdx, V);
      complexity += 6;
      if (tubes[m1].level >= 2) sharedLeft = m1;
    } else if (roll < chainChance + mixChance) {
      // Intermediate mixture: proportions that cannot be poured directly at this volume.
      const extraLeft = tier.sharedMixChance > 0 && t < nTargets - 1 ? rng.int(2, 4) : 0;
      const finishing = k >= 3 && rng.chance(0.35) ? 1 : 0;
      const base = finishing ? chosen.slice(0, k - 1) : chosen;
      const takeFromMix = V - finishing;
      const m = newMix(takeFromMix + 1 + extraLeft);
      if (m === null) return null;
      const M = rng.int(takeFromMix + 1 + extraLeft, Math.min(tubes[m].capacity, takeFromMix + 5 + extraLeft));
      let parts = partition(rng, M, base.length);
      parts = parts.map((c, i) => (isBlack(base[i]) ? 1 : c));
      // Proportions reducible to a divisor of the poured volume would not need the mix.
      const g = gcdAll(parts);
      const sum = parts.reduce((a, b) => a + b, 0);
      if (sum < takeFromMix + 1) return null;
      if (takeFromMix % (sum / g) === 0 && rng.chance(0.85)) return null;
      parts.forEach((c, i) => pour(ingTube(base[i]), m, c));
      pour(m, tIdx, takeFromMix);
      if (finishing) pour(ingTube(chosen[k - 1]), tIdx, 1);
      complexity += 3 + finishing;
      if (tubes[m].level >= 2) sharedLeft = m;
    } else {
      // Direct recipe.
      const black = chosen.findIndex(isBlack);
      let parts = partition(rng, V, chosen.length);
      if (black >= 0 && parts[black] > 1) {
        const extra = parts[black] - 1;
        parts[black] = 1;
        parts[(black + 1) % parts.length] += extra;
      }
      parts.forEach((c, i) => pour(ingTube(chosen[i]), tIdx, c));
      complexity += 1;
    }
    if (tubes[tIdx].level !== V) return null;
  }
  if (tier.requireTintShade && !usedTintShade) return null;
  if (tier.requirePremix && premixSlots.some((sl) => tubes[sl].used === 0)) return null;

  // Correction: part of the first target's recipe is already in its flask — an off-colour start.
  const prefill = new Array(PIGMENT_COUNT).fill(0);
  if (tier.correction) {
    const ti = targetTubes[0];
    const V = tubes[ti].capacity;
    let budget = Math.min(V - 2, rng.int(2, 3));
    const direct = steps.filter((st) => st.to === ti && tubes[st.from].role === 'source');
    if (!direct.length || budget <= 0) return null;
    // Take from the most generous ingredient first so the start is clearly off-balance.
    for (const st of direct.sort((x, y) => y.count - x.count)) {
      if (budget <= 0) break;
      const take = Math.min(st.count, budget, st.count === 1 ? 1 : st.count - 1);
      if (take <= 0) continue;
      st.count -= take;
      tubes[st.from].used -= take;
      prefill[tubes[st.from].pigment!] += take;
      budget -= take;
    }
    if (prefill.reduce((a, b) => a + b, 0) < 1) return null;
    for (let i = steps.length - 1; i >= 0; i--) if (steps[i].count <= 0) steps.splice(i, 1);
    complexity += 2;
  }

  // Spare mixing room for early tiers when the plan needs none.
  if (mixTubes.length === 0 && tier.id >= 2 && tier.id <= 3) newMix(8);
  for (let i = 0; i < tier.spareMixTubes; i++) newMix(6);

  // ---- Size inventory -----------------------------------------------------------
  const tubeDefs: TubeDef[] = [];
  const remap = new Map<number, number>();
  for (let i = 0; i < tubes.length; i++) {
    const t = tubes[i];
    if (t.role === 'source') {
      const decoy = t.used === 0;
      if (decoy && tier.id <= 2) continue; // early levels: only what you need
      const slack = decoy ? rng.int(2, 3) : rng.int(tier.slack[0], tier.slack[1]);
      const amount = t.used + slack;
      if (amount > 12 || amount <= 0) return null;
      const capacity = tier.tightSources ? amount : Math.max(amount, Math.min(12, amount + 3));
      remap.set(i, tubeDefs.length);
      tubeDefs.push({ role: 'source', capacity, contents: compFromUnits(unitsFor(t.pigment!, amount)) });
    } else if (t.role === 'premix') {
      let units = t.premixUnits!;
      let total = units.reduce((a, b) => a + b, 0);
      if (t.used > total) {
        if (t.used > 12) return null;
        // Scale the premix so it covers the plan (proportions preserved).
        const f = Math.ceil(t.used / total);
        units = units.map((u) => u * f);
        total *= f;
        if (total > 12) return null;
      }
      if (t.used === 0) continue;
      remap.set(i, tubeDefs.length);
      tubeDefs.push({ role: 'source', capacity: total, contents: compFromUnits(units), mystery: tier.mystery || undefined });
    } else if (t.role === 'mix') {
      remap.set(i, tubeDefs.length);
      tubeDefs.push({ role: 'mix', capacity: t.capacity, contents: emptyComp() });
    }
  }
  for (const ti of targetTubes) {
    remap.set(ti, tubeDefs.length);
    const pre = tier.correction && ti === targetTubes[0] ? compFromUnits(prefill) : emptyComp();
    tubeDefs.push({ role: 'target', capacity: tubes[ti].capacity, contents: pre, target: tubes[ti].target });
  }
  if (tubeDefs.length > 14) return null;

  const solution: Move[] = [];
  for (const s of steps) {
    const from = remap.get(s.from), to = remap.get(s.to);
    if (from === undefined || to === undefined) return null;
    for (let c = 0; c < s.count; c++) solution.push({ from, to });
  }

  // ---- Simulate --------------------------------------------------------------
  const placeholderTargets: TargetDef[] = targetTubes.map((ti) => ({ composition: emptyComp(), hex: '#000000', volume: tubes[ti].capacity, name: '' }));
  const draft: LevelDef = {
    id: opts.id, seed: opts.seed, index: opts.index, tier: tier.id, title: opts.title,
    tubes: tubeDefs, targets: placeholderTargets, minAccuracy: tier.minAccuracy, solution, difficulty: 0, pigments: pigSet, kind: tier.kind,
  };
  const sim = new GameState(draft);
  for (const m of solution) {
    if (sim.canPour(m.from, m.to)) return null;
    sim.pour(m.from, m.to);
  }

  const targets: TargetDef[] = [];
  const labs: Lab[] = [];
  for (const ti of targetTubes) {
    const tube = sim.tubes[remap.get(ti)!];
    if (compTotal(tube.comp) !== tube.capacity * UNIT) return null;
    const mix = mixPigments(tube.comp);
    labs.push(mix.lab);
    targets.push({ composition: tube.comp.slice(), hex: rgbToHex(mix.rgb), volume: tube.capacity, name: nameColor(mix.lab) });
  }

  // ---- Validate --------------------------------------------------------------
  const startLabs = tubeDefs.filter((t) => compTotal(t.contents) > 0).map((t) => mixPigments(t.contents).lab);
  for (const lab of labs) {
    const [L, C] = labToLch(lab);
    if (L < 22 || L > 96) return null; // keep targets readable
    if (tier.id >= 2 && C < 6 && !tier.muted) return null;
    for (const s of startLabs) if (deltaE2000(lab, s) < 7) return null; // not trivially a starting tube
  }
  for (let a = 0; a < labs.length; a++)
    for (let b = a + 1; b < labs.length; b++) {
      const d = deltaE2000(labs[a], labs[b]);
      if (d < Math.max(2.5, tier.targetSeparation)) return null;
    }
  if (opts.avoid) for (const lab of labs) for (const a of opts.avoid) if (deltaE2000(lab, a) < 5) return null;
  if (tier.gradient) {
    // Lightness must step monotonically and visibly through the targets.
    const L = labs.map((l) => l[0]);
    const dir = Math.sign(L[L.length - 1] - L[0]);
    if (!dir) return null;
    for (let i = 1; i < L.length; i++) if (Math.sign(L[i] - L[i - 1]) !== dir || Math.abs(L[i] - L[i - 1]) < 3 || deltaE2000(labs[i], labs[i - 1]) < 4) return null;
  }
  if (tier.palette) {
    // A coherent palette: related hues, but a clear spread of lightness.
    const ch = labs.map(labToLch).filter((x) => x[1] >= 10);
    if (ch.length >= 2) {
      const hs = ch.map((x) => x[2]).sort((a, b) => a - b);
      let gap = 360 - hs[hs.length - 1] + hs[0];
      for (let i = 1; i < hs.length; i++) gap = Math.max(gap, hs[i] - hs[i - 1]);
      if (360 - gap > 150) return null;
    }
    const Ls = labs.map((l) => l[0]);
    if (Math.max(...Ls) - Math.min(...Ls) < 12) return null;
  }
  if (tier.correction) {
    // The starting flask must look clearly wrong, but be fixable by adding pigment.
    const start = tubeDefs.find((t) => t.role === 'target' && compTotal(t.contents) > 0);
    if (!start || deltaE2000(mixPigments(start.contents).lab, labs[0]) < 8) return null;
  }
  if (tier.muted) {
    const mutedCount = labs.filter((l) => labToLch(l)[1] < 40).length;
    if (mutedCount < Math.ceil(labs.length / 2)) return null;
  }

  const level: LevelDef = { ...draft, targets };
  // Replay the stored solution against the final level: must complete with 3 stars.
  const check = new GameState(level);
  for (const m of solution) check.pour(m.from, m.to);
  const res = check.result();
  if (!check.isComplete() || res.stars !== 3) return null;

  level.difficulty = estimateDifficulty(level, complexity);
  return level;
}

function unitsFor(pigment: number, amount: number): number[] {
  const u = new Array(PIGMENT_COUNT).fill(0);
  u[pigment] = amount;
  return u;
}

/** Heuristic 0..100 difficulty: solution length, targets, mixing depth, scarcity, precision, similarity. */
export function estimateDifficulty(level: LevelDef, complexity: number): number {
  const len = level.solution.length;
  const nT = level.targets.length;
  const totalUnits = level.tubes.reduce((a, t) => a + compTotal(t.contents) / UNIT, 0);
  const scarcity = len / Math.max(1, totalUnits); // 1 = no waste allowed
  const pigs = level.targets.map((t) => t.composition.filter((v) => v > 0).length);
  const avgPigs = pigs.reduce((a, b) => a + b, 0) / nT;
  let similarity = 0;
  for (let a = 0; a < nT; a++)
    for (let b = a + 1; b < nT; b++) {
      const la = mixPigments(level.targets[a].composition).lab, lb = mixPigments(level.targets[b].composition).lab;
      similarity = Math.max(similarity, Math.max(0, 20 - deltaE2000(la, lb)) / 20);
    }
  const premix = level.tubes.filter((t) => t.role === 'source' && t.contents.filter((v) => v > 0).length > 1).length;
  const raw = len * 1.3 + nT * 6 + avgPigs * 4 + complexity * 2.2 + scarcity * 14 + similarity * 10 + premix * 4 + (level.minAccuracy - 95) * 3;
  return Math.max(1, Math.min(100, Math.round(raw * 0.72)));
}

export function compositionRecipe(c: Composition): number[] {
  return c.map((v) => v / UNIT);
}
