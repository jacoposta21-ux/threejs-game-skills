# Level generation

All 300 campaign levels, Endless and the Daily Challenge are produced by one deterministic,
constructive generator (`src/levels/LevelGenerator.ts`). Nothing is random at runtime: a
level is a pure function of its seed string, so every player gets the same level 37 and the
same puzzle on the same day.

## Build the solution first

Instead of generating random tubes and hoping a solution exists, the generator writes the
solution while it builds the puzzle:

1. **Pick targets.** For each target choose 2–4 pigments from the chapter's pigment set and
   integer unit counts (e.g. 3 yellow : 1 red : 1 white). The target colour is mixed from
   that exact recipe. Targets in the same level must be at least `targetSeparation` ΔE apart,
   and campaign levels avoid targets that repeat the previous three levels' colours.
2. **Pick a recipe shape** per target, weighted by the chapter:
   * *direct* – pour every unit straight from pigment tubes into the target flask;
   * *intermediate* – build a scaled mixture in a mixing tube, then pour part of it;
   * *shared* – one mixture feeds two targets;
   * *chain* – a mixture is itself made from another mixture.
3. **Allocate source tubes** with exactly the pigment needed plus `slack` spare units
   (zero slack in the tight chapters), optional **premixed** tubes, decoy pigments and empty
   mixing tubes of the chapter's capacities.
4. **Record every pour** as the reference solution while simulating it on a real
   `GameState`.
5. **Validate** (`LevelValidator.ts`): replay the recorded solution from scratch, require
   every target filled to exact volume with a three-star (exact) result, check integer
   volumes, capacities, empty target flasks sized to their target, that the level is not
   solved at the start, and pigment conservation. The generator caps boards at 14 tubes. A failed attempt re-rolls with the next sub-seed.
6. **Estimate difficulty** from solution length, number of targets, intermediate mixes,
   tight resources, decoys and accuracy requirement.

## Chapters

`src/levels/Tiers.ts` holds one config per chapter:

| Levels  | Chapter | What changes |
| ------- | ------- | ------------ |
| 1–10    | First Colors | two primaries, one target |
| 11–25   | Proportions | three primaries, ratios, first mixing tubes |
| 26–50   | Shades & Tints | white and black required |
| 51–75   | Limited Resources | source tubes hold exactly what is needed |
| 76–100  | Multiple Targets | 2–3 targets, shared mixtures |
| 101–150 | Intermediate Mixtures | premixed tubes, chains |
| 151–200 | Advanced Recipes | 3–4 muted targets, 3-pigment recipes |
| 201–250 | Precision | 98 % minimum accuracy, zero slack |
| 251–300 | Color Mastery | everything combined |

The campaign seeds are `perfect-hue/campaign/v1/<index>` and are generated lazily in order
(all 300 take ~130 ms). Endless walks the tiers with growing difficulty from a per-run seed;
the Daily Challenge seeds from the UTC date.

## Solver and hints

`src/levels/LevelSolver.ts` never has to solve a level from scratch to give a hint:

1. **On the recorded path?** States along the reference solution are stored as exact
   composition keys. If the board matches one, the hint is the next recorded pour.
2. **Beam search** (width 32, ~350 ms budget) from the current board, pruning pours back
   into pigment sources, scored by how far each target's pigment composition is from its
   recipe (missing and excess pigment) plus a small per-move cost.
3. **Undo to the path.** If the player diverged, the hint suggests undoing until the board
   is back on a known-solvable state.
4. Otherwise suggest a **restart**.

For small puzzles a breadth-first search finds the true minimum number of pours; the tests
use it to prove the first ten levels are solvable and that the recorded solution is short.

## Tests

`tests/unit/levels.test.ts` generates all 300 campaign levels plus 1 000 random-seed levels,
validates each, replays every recorded solution to three-star completion, checks determinism,
and exercises the solver's prefix detection and recovery.
