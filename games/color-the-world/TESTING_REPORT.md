# Testing Report — Color the World

Environment: cloud Linux container, Chromium 1243 headless, **no GPU (SwiftShader software rasterizer)**. Pixel/renderer
evidence from this environment is valid; frame-rate numbers are not and are not reported as performance.

## Automated tests

| Suite | Command | Result |
| --- | --- | --- |
| Type check | `npx tsc --noEmit` | clean |
| Unit (Vitest) | `npm run test:unit` | 13 / 13 passed |
| E2E desktop + mobile (Playwright) | `npm run test:e2e` | 12 / 12 passed (10.3 min headless) — `artifacts/e2e-results.txt` |
| Canvas evidence | `npm run inspect:canvas -- --manifest artifacts/evidence.json` | 17 / 17 PASS, evidence checker OK |
| Production build | `npm run build` / `npm run package` | OK — 835 KB JS (233 KB gzip), zip 231 KB, preview boots |

### E2E coverage

| Requirement | Test | Input |
| --- | --- | --- |
| Boot, new game, non-blank canvas, no console errors | `boots, starts a new game…` | real clicks |
| Player movement, collision, jump/ground | `movement: WASD…` | real keys |
| Painting accuracy & locality, coin generation, duplicate-reward prevention, no painting through solids | `painting: …` | real mouse button, DOM look deltas |
| Tool purchase at workshop, tool switching, locked tool refusal, upgrade effect (tank 150→260) | `tools & economy` | real UI clicks + keys (coins granted by debug hook) |
| Paint consumption & refill | `paint resource` | real input (paint lowered by hook) |
| District milestone → tower activation → district 100% | `district milestone → tower…` | real E key (progress pre-set by hook) |
| Drone behaviour (target, fly, paint, legit progress) | `drones…` | hook unlock, autonomous |
| Saving & loading (coins, tools, masks) | `save & load` | real input + reload + Continue |
| Map navigation, waypoint, pause | `map, waypoint and pause menu` | real keys/clicks |
| Endgame completion & celebration | `endgame…` | real E key (districts pre-set by hook) |
| Realistic playthrough without cheats | `realistic opening…` | real input only |
| Mobile touch controls | `mobile.spec.ts` | pointer events on stick |

Accelerated tests (marked “accelerated”) use debug hooks to grant coins or pre-restore districts. **They verify mechanics
only and are not evidence that normal gameplay is balanced.**

### Measured opening (no cheats, headless)

`artifacts/playthrough-opening.json`: first paint **0.7 s**, first coins **0.8 s**, first restored object **11.8 s**,
tutorial reached step 5 (“Visit the Upgrade Workshop”). Targets were 5 s / 30 s — met. Later unlock times are estimates
(see `docs/ECONOMY.md`).

### Bugs found and fixed during testing

- Closing a modal recursed `resume() → closeModal() → modalOpened(false) → resume()` (hung input after the shop).
- Headless pointer-lock reports ±400 px warp deltas → spike filter added (also protects real Chrome).
- Spawn was out of brush range of anything paintable → spawn moved, brush range 4.6 m, props placed by the spawn.
- First “object” took too long because props didn’t count → restored props now count as objects for the player.
- Tutorial walk threshold too strict; touch tutorial wording; touch button overlap on narrow screens.
- QA hooks installed late → hooks now exist at boot and await world readiness.

## Visual inspection

All seven districts reviewed grey and restored at 1280×720 (`artifacts/screenshots/`), Spectrum City at night (lit
windows, stars, lamp halos), the summit view (restored vs grey districts visible), every tool firing, and a phone-size
viewport with touch controls. Fixed from review: viewmodel scale/clipping, dark undersides (ambient + lighter ground
hemisphere), fountain colours, viewpoints that faced walls.

## Not tested / remaining risk

- Real-GPU frame rate on desktop and phones; long-session memory; Safari/WebKit.
- A full 2–4 h human playthrough for balance.
