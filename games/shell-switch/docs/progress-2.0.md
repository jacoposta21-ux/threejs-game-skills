# SHELL SWITCH 2.0: progress log

Design: `docs/design-2.0.md` (approved by the user: "fai tutto ciò che ritieni migliore").
Open points resolved by default:
- L5 route B = gardener grows a vine, any possessed passer-by climbs it.
- 6 languages (en, it, es, pt, fr, de).
- Costumes are cosmetic, plus a trail colour and a hop sound.
- No mid-way approval stop: build to the end, preview level 1 to the user as a progress note only.

Platform: CrazyGames only (Playgama backend to be removed at the end).

## Architecture decisions
- One `Game` instance persists (renderer, input, audio, HUD, menus, save).
- Levels are loaded into it: `loadLevel(id)` builds world, characters, NPCs and objects from a `LevelDef`; `unloadLevel()` disposes them.
- `LevelDef` (src/levels/) provides:
  - build(ctx): geometry, spawns, objects;
  - lighting/mood;
  - an objective made of mission steps (`gameplay/Missions` Step shape);
  - solution flags and a secret flag;
  - checkpoints, a costume pickup and 3 postcards.
- Stars: complete; no full alarm; secret solution.
- Getting caught = ejected to the last checkpoint.
- App states: title → map → play/paused → results → map. Chaos mode is a special level with challenges.
- Animals: `AnimalModel` implements the same surface as `CharacterModel` (root, height, radius, pose, emotion, kick, update, topWorld, ...).
- Body-to-body hop: E on a host while possessed.

## Status
- [ ] 1. Level framework (Game refactor, LevelDef, load/unload, map, results, stars, checkpoints)
- [ ] 2. Level 1 Station, polished to the quality bar
- [ ] 3. New hosts and the animal rig
- [ ] 4. Levels 2-10
- [ ] 5. Chaos mode and daily challenge
- [ ] 6. Costumes, collection, trophies, coins
- [ ] 7. i18n (6 languages), auto quality, rotate prompt
- [ ] 8. Bots for every level and solution, captures, covers/trailer, CrazyGames zip

## Log
- 2026-12-16: design approved; started the framework.
