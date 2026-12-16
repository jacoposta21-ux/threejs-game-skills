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
- [x] 1. Level framework (Game refactor, LevelDef, load/unload, map, results, stars, checkpoints)
- [x] 2. Level 1 Station, polished to the quality bar
- [x] 3. New hosts and the animal rig
- [x] 4. Levels 2-10 (Wedding, Circus, Museum, Park, Film Studio, Stadium, Supermarket, Lab, City Hall finale)
- [x] 5. Chaos mode and daily challenge
- [x] 6. Costumes, collection, trophies, coins
- [x] 7a. i18n: en/it/es/pt/fr/de (src/i18n, English-keyed dictionaries, auto-detect + Language setting)
- [x] 7b. Auto graphics quality (src/core/AutoQuality.ts: FPS governor over 6 tiers; Settings cycles Auto/High/Low) and portrait-phone rotate prompt (#rotate, skippable, pauses play)
- [x] 8. Bots: every level has a bot covering both solutions + secret (+ costume where tricky).
- [x] 9. Store media from the real game: covers (16:9, 2:3, 1:1) and 30 s trailers (16:9, 2:3) via scripts/media (see its README).

## Log
- 2026-12-16: design approved; started the framework.
- Map rebuilt as a 3D low-poly diorama island (user found the flat SVG map "terribile").
- Levels 4-10 built and verified with bots (scripts/bot/L0X.cjs, L10.cjs). Run: `npx vite build`, `npx vite preview --port 4188`, then `node scripts/bot/L05.cjs [route]`.
- Engine fixes found by bots: "Chat" prompt yields to objects; cannon E prompt beats nearby hosts (`ePrio`); finale levels end on the saucer launch (`LevelDef.finale`, `Game.endFinale`).
- Headless note: swiftshader runs ~3 fps, so bots wait on flags (`until`) rather than fixed delays.
- i18n: `src/i18n/en.txt` lists every English string (line = id); `xx.txt` holds `id|translation`. Keys with `{0}` are patterns. `tr()` is applied at the HUD/signs/menus display sinks; game logic stays English. Bots run in a language with `GAME_LANG=de`, and `MISS_OUT=file` dumps untranslated strings.
