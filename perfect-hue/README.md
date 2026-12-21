# Perfect Hue — Color Mixing Puzzle

A relaxing tube-pouring puzzle where liquids really mix. Pour pigments between glass tubes
to recreate target colours at the right volume. Red and yellow make orange, yellow and blue
make green, white tints, black shades — mixed with a spectral paint model, not RGB
averaging.

Built with Three.js, Vite and TypeScript. All art, shaders, illustrations, music and sound
effects are procedural or drawn in code, so the game ships with no binary assets.

**2.0** gives it a quiet studio look (ivory paper, matte shelves, clear glass, pigments as
the only saturated colour), living liquids (pigment filaments that swirl and diffuse,
ripples, drips, inertia), drag-to-pour, a TARGET | YOUR MIX comparison panel, a 12-chapter
campaign, the Color the World mode with 22 illustrations, and a fuller Creative Lab.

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

* Drag a tube onto another to pour one unit, or tap one and then the other. Hold (or keep
  a carried tube over the destination) to keep pouring; let go to stop at once. Valid
  destinations show a small chevron while a tube is held.
* The comparison panel shows TARGET and YOUR MIX side by side, the match to one decimal
  (CIEDE2000), a precision bar with the required mark and, optionally, a hint such as
  "Too dark" or "Not saturated enough" that never reveals the recipe. Fill the flask
  exactly: 95 % ★, 98 % ★★, 99.9 % ★★★.
* Level 1 is the tutorial: a gesture guide shows the first pour.
* Undo is unlimited; restart is free; hints use tokens (earned by clearing levels).
* Keyboard: `1`–`0`, `-`, `=` select tubes · `Z`/`Backspace` undo · `R` restart · `H` hint ·
  `E` extra tube · `Esc` back.

## Modes

| Mode | |
| ---- | --- |
| Campaign | 300 levels in 12 chapters: first colours, proportions, light & saturation, premixed pigments, multiple targets, limited resources, correcting mixes, palette reproduction, gradients, mystery pigments, intermediate mixes, mastery. Each chapter opens with a gentle level, then easy/medium/hard alternate with a calm level every eighth. |
| Color the World | 22 code-drawn illustrations (3–12 colours each). Mix each colour to paint its regions; finished works go to a permanent gallery. |
| Endless | a fresh run of generated puzzles every time, richer as the run goes on |
| Daily Challenge | one date-seeded puzzle for everyone, with streak and calendar |
| Creative Lab | bottomless pigments, four beakers, HEX + RGB, saved named colours, palettes, PNG export, "mix again" from any saved recipe |
| Collection | a swatch book of every colour discovered, with name, HEX, RGB, recipe, category, date and source |
| Studio | environments (each with light and dark palettes), shelf surfaces, containers, glass, mixing effects and ambience; unlocked with stars, purely aesthetic |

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

`perfect-hue.save` in localStorage, versioned (currently v3, with v1 and v2 migrations; retired 1.x looks map onto the new
studio items and all progress, stars, records, colours and settings are kept). Every
field is validated on load; unreadable saves are backed up to `perfect-hue.save.corrupt`
and the game starts fresh instead of crashing. Writes are debounced.

## Accessibility and performance

Reduced motion, high-contrast mode, light/dark/system appearance, numeric accuracy and
unit counts, textual colour hints, pigment symbols (● ▲ ■ ○ ◆) with composition bars,
full keyboard play, separate music/SFX volume.
Adaptive resolution with low/medium/high/auto quality, rendering pauses when the tab is
hidden, WebGL context loss is handled, particles and drops are pooled, safe-area insets
on notched phones, a dedicated one-row HUD for short landscape screens, no page scrolling.

## Deviations from the original brief

* **Mixing model:** a single-constant Kubelka–Munk spectral model instead of Mixbox, whose
  CC BY-NC licence does not allow a commercial release. See
  [docs/PIGMENT_MIXING.md](docs/PIGMENT_MIXING.md).
* **Hints** use tokens (5 to start, +1 per first clear, max 15) with an optional rewarded
  ad, rather than being unlimited.
* **Cosmetics** unlock only with campaign stars; rewarded ads are not used for cosmetics.
* **Art and audio** are entirely procedural (no generated or licensed assets were used);
  2.0 replaced the original navy/purple look with the neutral studio direction requested
  in the 2.0 brief.
* **Liquid motion** is a shader approximation (domain-warped filaments, surface ripples,
  spring-damped sloshing), not a fluid simulation; it never affects the mixing maths.
