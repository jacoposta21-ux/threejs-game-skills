# Perfect Hue — Color Mixing Puzzle

A relaxing tube-pouring puzzle where liquids really mix. Pour pigments between glass tubes
to recreate target colours at the right volume. Red and yellow make orange, yellow and blue
make green, white tints, black shades — mixed with a spectral paint model, not RGB
averaging.

Built with Three.js, Vite and TypeScript. All art, shaders, music and sound effects are
procedural, so the game ships with no binary assets (about 190 KB gzipped).

## Run it

```bash
npm install
npm run dev        # http://127.0.0.1:5188
npm run build      # type-check + production build into dist/
npm run preview    # serve dist/ on http://127.0.0.1:4188
```

## Tests

```bash
npm run test:unit  # Vitest: mixing, conservation, undo, saves, generator, solver
npm run test:e2e   # Playwright: real pointer/touch play on desktop, phone portrait and landscape
```

The unit suite covers volume and pigment conservation, partial transfers, exact undo,
rounding exploits, invalid moves, save/load and corrupt-save recovery, colour clustering,
all 300 campaign levels plus 1 000 random seeds (validation, determinism, solution replay
to three stars) and solver hints. The e2e suite plays level 1 by tapping tubes, undoes
during a pour animation, spams input mid-pour, and checks that every layout fits on screen
without scrolling.

If Playwright's pinned browser is not installed, point it at any Chromium build:
`PW_CHROMIUM=/path/to/chromium npm run test:e2e` (the canvas inspector in
`scripts/inspect-threejs-canvas.mjs` honours the same variable).

## How to play

* Tap a tube to pick it up, tap another to pour one unit. Hold the destination to keep
  pouring.
* Each target flask shows the colour and volume it needs. Fill it exactly; the accuracy
  ring shows how close your mix is (CIEDE2000). 95 % ★, 98 % ★★, 99.9 % ★★★.
* Undo is unlimited; restart is free; hints use tokens (earned by clearing levels).
* Keyboard: `1`–`0`, `-`, `=` select tubes · `Z`/`Backspace` undo · `R` restart · `H` hint ·
  `E` extra tube · `Esc` back.

## Modes

| Mode | |
| ---- | --- |
| Campaign | 300 levels in 9 chapters, from first colours to colour mastery |
| Endless | generated puzzles that get harder as your streak grows |
| Daily Challenge | one date-seeded puzzle for everyone, with a streak calendar |
| Creative Lab | unlimited pigments, no goals; name and save colours, build palettes |
| Collection | every colour you discover, grouped into 9 categories with recipe, hex and date |
| Customize | 8 themes, tube shapes, glass styles, pour effects, particles and ambience — unlocked with stars |

## Architecture

```
src/
  colors/     Spectral data, Kubelka–Munk mixer, CIELAB/CIEDE2000, naming, collection
  core/       Liquid (integer micro-units), GameState rules, Undo, Input, GameController
  levels/     Seeded RNG, chapter tiers, constructive generator, validator, solver, modes
  rendering/  SceneManager, glass/liquid/stream/background shaders, tube views,
              pour animation, particles
  services/   Audio (procedural Web Audio), saves, progression, cosmetics, CrazyGames SDK
  ui/         DOM screens: menu, HUD, victory, level select, modes, collection, lab, settings
  App.ts      wires screens, modes, progression and the platform layer
```

Game rules live in `core/` and `levels/` and never depend on rendering: every pour is
applied to `GameState` immediately and the animation only presents it, so taps during an
animation, undo mid-pour, tab switches or resizes cannot corrupt the board.

Further reading: [docs/PIGMENT_MIXING.md](docs/PIGMENT_MIXING.md) and
[docs/LEVEL_GENERATION.md](docs/LEVEL_GENERATION.md).

## CrazyGames

`src/services/CrazyGamesService.ts` wraps SDK v3 and the game runs identically without it.

* The SDK script is skipped on localhost (add `?useLocalSdk` to test it locally); `?nosdk`
  disables it anywhere. Off CrazyGames the SDK reports `disabled` and every call is a no-op. Loading and init have timeouts so a blocked script never stalls boot.
* `loadingStart/Stop` around boot, `gameplayStart/Stop` around active puzzles (stopped on
  menus, the victory screen and around rewarded ads), `happytime` on three-star clears.
* Midgame ads only when moving to the next level, at most every second level and never in
  the first few levels. No ad is ever needed to progress.
* Rewarded ads are optional and only offered from a dialog when hint tokens or the extra
  tube run out; the reward is granted only on `adFinished`. Audio mutes during ads and
  follows the platform's mute setting.
* Progress is mirrored to the SDK data module (cloud save) with localStorage as fallback.
* Relative asset paths (`base: './'`), no text selection, iOS audio unlock in a gesture.

Upload the contents of `dist/` after `npm run build`.

## Saves

`perfect-hue.save` in localStorage, versioned (currently v2, with a v1 migration). Every
field is validated on load; unreadable saves are backed up to `perfect-hue.save.corrupt`
and the game starts fresh instead of crashing. Writes are debounced.

## Accessibility and performance

Reduced motion, high-contrast mode, numeric accuracy and unit counts, pigment symbols
(● ▲ ■ ○ ◆) with composition bars, full keyboard play, separate music/SFX volume.
Adaptive resolution with low/medium/high/auto quality, rendering pauses when the tab is
hidden, safe-area insets on notched phones, no page scrolling.

## Deviations from the original brief

* **Mixing model:** a single-constant Kubelka–Munk spectral model instead of Mixbox, whose
  CC BY-NC licence does not allow a commercial release. See
  [docs/PIGMENT_MIXING.md](docs/PIGMENT_MIXING.md).
* **Hints** use tokens (5 to start, +1 per first clear, max 15) with an optional rewarded
  ad, rather than being unlimited.
* **Cosmetics** unlock only with campaign stars; rewarded ads are not used for cosmetics.
* **Art and audio** are entirely procedural (no generated or licensed assets were used);
  no reference image was provided with the brief, so the visual direction follows the
  written description (deep navy/purple lab, premium glass, glossy liquids).
