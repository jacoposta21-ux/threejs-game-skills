# RED MEANS STOP

*Control the traffic. Or unleash the chaos.*

A browser 3D traffic-management game: tap traffic lights in a living low-poly miniature city, deliver vehicles to their destinations, keep drivers' patience up and pedestrians safe, or switch to Chaos mode and cause spectacular pile-ups. Built for desktop and mobile, with optional CrazyGames SDK v3 integration.

## Run

```bash
npm install
npm run dev          # http://127.0.0.1:5188
```

## Production build

```bash
npm run build        # type-checks, then writes dist/ (relative base, zip-ready for portals)
npm run preview      # serves dist/ on http://127.0.0.1:4188
```

The main bundle is ~222 KB gzip. Rapier (crash physics, WASM embedded) is a separate ~1.7 MB gzip chunk, loaded in the background after the menu appears; levels started before it arrives use a simple crash integrator.

## Tests

```bash
npm run test:unit    # 92 headless checks (network sanity, queues, IDM spacing, deadlock-free flow on all 10 levels, chaos crashes/clearing, perf, translation completeness)
npm run verify:visual  # Playwright: menu renders, Play starts level 1, a real click/tap on a red light switches it and advances the tutorial (desktop + mobile)
npm run inspect:canvas -- --manifest artifacts/evidence.json --url http://127.0.0.1:5188 --seed 42
```

Where Chromium is preinstalled at a non-default path, set `PW_CHROMIUM_PATH` (the Playwright config also auto-detects `/opt/pw-browsers/chromium`).

## Controls

| | Desktop | Mobile |
|---|---|---|
| Switch a light | left-click the light or its stop line (hover highlights the lanes it controls) | tap (generous hit areas) |
| Pan | left/middle drag, WASD / arrows | one-finger drag |
| Rotate | right drag, Q / E, ⟲ ⟳ buttons | two-finger twist |
| Zoom | wheel, + / − buttons | pinch |
| Pause | Space (quick pause), Esc (pause menu) | ⏯ / ❚❚ buttons |
| Speed | 1 / 2 / 3 | 1× 2× 3× buttons |
| Inspect a driver | click a vehicle | tap a vehicle |
| Junction mode (Manual / Auto / Smart) | select a junction, press M to cycle (upgrades unlock Auto/Smart) | not available |

## Game content

- **Modes:** Career (10 levels), Chaos (independent lights, combos, pile-up chains, property damage via Rapier contacts, slow-mo crash cam, pedestrian hits *penalized*), Sandbox (density, spawn rate, aggression, pedestrians, crash physics, emergency frequency, weather, time of day, light control mode, and buttons to trigger every event), Emergency (route ambulances, police and fire trucks before their deadlines).
- **Levels:** 1 First Intersection (tutorial) · 2 Morning Rush · 3 School Zone · 4 Downtown · 5 Industrial District (roundabout, highway ramp, timed ambulance) · 6 New York (one-way grid) · 7 Bangkok · 8 Jakarta (3-signal corridor) · 9 Tokyo (night, scramble crossing) · 10 Megacity.
- **Signals:** green → yellow → all-red clearance → green with minimum greens; auto timers, smart (demand-actuated) mode, green-wave offsets, emergency pre-emption, pedestrian walk phases with countdown blink, malfunction (flashing yellow; tap to send a technician).
- **Traffic:** lane graph with IDM car-following, A* routing with congestion awareness, lane changes, turn conflicts, gap acceptance, right-on-red (upgrade), 16 vehicle types, 6 driver personalities with patience, quips, honks and red-light running, emergency vehicles that make others pull over, breakdowns and tow trucks.
- **Events:** rush hour, rain (wet roads, longer braking, umbrellas), malfunction, breakdown, roadworks, emergency call, event ending (directional surge), shift-change surge, duck crossing — major ones are announced 5 s in advance.
- **Efficiency meter:** 0–100 % = 35 % waits + 30 % flow + 20 % safety + 15 % entry backlog, with a one-line explanation of the biggest drag.
- **Economy:** cash per delivery (scaled by trip quality), level bonuses, 8 permanent upgrades. No energy, timers-to-wait or grind gates.
- **Save:** localStorage (or CrazyGames data module when available); validated field-by-field, corrupt saves are backed up and reset, progress reset with confirmation keeps settings.

## Project structure

```
src/
  main.ts                 entry
  core/                   math/RNG, event emitter
  sim/                    Network (lanes, conns, crosswalks), buildNetwork, Signals, Pathfinder (A*),
                          TrafficSim (IDM, conflicts, crashes, incidents, tows), Vehicle, VehicleTypes,
                          Personalities, PedSim
  physics/CrashPhysics.ts Rapier rigid-body wrecks (+ simple fallback)
  render/                 CityBuilder (procedural city, merged meshes), Materials (facade/road/x-ray shaders),
                          Themes, VehicleModels + VehicleRenderer (instanced), SignalRenderer, PedRenderer,
                          Effects (pooled particles), LaneOverlay, EventProps, Environment (sun/sky/rain),
                          CameraController (ortho iso camera + all pointer/touch/keyboard input)
  game/                   levels (data), Upgrades, World (one loaded level), Session (rules/scoring/events),
                          Game (app state machine, picking, audio/save/platform wiring, test hooks)
  audio/AudioEngine.ts    Web Audio synthesis: ambience, engines, sirens, SFX, generative music
  save/Save.ts            validated persistence
  platform/CrazyGames.ts  guarded SDK v3 wrapper
  ui/UI.ts, styles.css    DOM/CSS menus, HUD, panels, tutorial, results
tests/unit/run.ts         headless sim tests
tests/visual.spec.ts      Playwright end-to-end input test
docs/DESIGN.md            design brief, loop contract, level plan
docs/CRAZYGAMES.md        CrazyGames submission kit: packaging, SDK checklist, store assets, form text
```

## CrazyGames integration

The SDK (`https://sdk.crazygames.com/crazygames-sdk-v3.js`) is loaded only on a CrazyGames host or with `?crazysdk=1`; elsewhere the game runs standalone with no SDK calls. When the SDK reports `crazygames` or `local`: `loadingStart/Stop` around boot, `gameplayStart/Stop` on play/pause/results/menu, `happytime` on 3-star results, the platform mute setting, and the data module for saves. Midgame ads are requested only at natural breaks (Retry / Next / Menu from the results screen), never during the tutorial, after ≥ 90 s of play and a 120 s cooldown; audio and the sim pause only when an ad actually starts. No ad or SDK response is ever simulated.

```bash
npm run build:crazygames   # build + limit checks (files, size, relative paths) -> release/red-means-stop-crazygames.zip
```

See [docs/CRAZYGAMES.md](docs/CRAZYGAMES.md) for the full submission checklist, store covers/preview specs and suggested form text.

## Languages

English, Español, Português, Français, Deutsch, Italiano, Русский, Türkçe, Polski. The language comes from Settings → Language (saved), else the CrazyGames `systemInfo.locale`, else the browser language, else English; switching re-renders the open screens live. English strings are the keys (`src/i18n/`); `npm run i18n:keys` exports the key list and the unit tests fail on any missing key, broken `{placeholder}` or stale entry. Translations are machine-made and should get a native-speaker pass.

## Test hooks

`window.__THREE_GAME_TEST_HOOKS__`: `setState(name)` (menu, playing, tutorial, chaos, sandbox, emergency, night, rain, paused, results, level-select, upgrades, settings, vehicle-panel, level-1…level-10; unknown names throw), `setPausedForScreenshot`, `setReducedMotion`, `hideDebugUi`, `seed`, `heads`, `session`, `bench(n, seconds, levelId)`. `window.__THREE_GAME_DIAGNOSTICS__` reports draw calls, triangles, geometries, textures, fps, frame/sim time, DPR and counts.
