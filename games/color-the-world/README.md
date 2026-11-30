# Color the World — Chromatic Island

A first-person 3D browser game about restoring a grey, abandoned island to full colour. Paint real, local patches of
walls, roofs, roads, fields, trees and boats; earn Color Coins for every newly restored square metre; buy better tools;
activate seven Chromatic Towers; automate with drones — until the whole island is alive again.

Built with Three.js + TypeScript + Vite. All art, audio and music are procedural; no backend and no network access at
runtime. Prepared for CrazyGames (SDK abstraction in `src/platform/Platform.ts`).

## Quick start

```bash
npm install
npm run dev          # http://127.0.0.1:5188
npm run build        # production build → dist/
npm run preview      # serve dist/ on http://127.0.0.1:4188
npm run package      # build + release/color-the-world-web.zip (upload as-is; relative paths)
```

Tests:

```bash
npm run test:unit    # Vitest — paint atlas, unwrapping, no double rewards, orientation, save codec, economy config
npm run test:e2e     # Playwright — real keyboard/mouse gameplay tests (desktop) + touch smoke test (mobile)
npm run inspect:canvas -- --manifest artifacts/evidence.json   # canvas-pixel + renderer budget evidence
```

The Playwright config uses `/opt/pw-browsers/chromium` when it exists; otherwise set `PW_CHROMIUM` or run
`npx playwright install chromium`.

## Controls

| Action | Desktop | Touch |
| --- | --- | --- |
| Move / look | WASD / mouse | left stick / drag right side |
| Paint | hold Left Click | 🖌 button |
| Aim (zoom long-range tools) | Right Click | — |
| Jump / Sprint | Space / Shift | ⤒ |
| Interact (workshop, tower, elevator) | E | E |
| Switch tool | 1–8 / mouse wheel | ⟳ |
| Workshop (upgrades) | Tab | ⚒ |
| Map (set markers) | M | ◎ |
| Pause & settings | Esc | ☰ |
| Photo mode | P (T advances time, wheel zooms) | — |
| Reset position | Pause menu, or Shift+R | Pause menu |
| Performance overlay | F3 (or `?debug`) | — |

Settings: mouse sensitivity, FOV, music/effects/ambience volume, graphics quality (auto/low/medium/high),
reduced camera motion, auto-paint toggle, invert Y.

## Project docs

- [docs/DESIGN.md](docs/DESIGN.md) — design brief, core loop contract, level plan
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — technical architecture (painting pipeline in detail)
- [docs/WORLD_LAYOUT.md](docs/WORLD_LAYOUT.md) — districts, geography, landmarks, crystals
- [docs/ECONOMY.md](docs/ECONOMY.md) — economy & balancing configuration
- [TESTING_REPORT.md](TESTING_REPORT.md) — what was tested and what was observed
- [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md) — completed features, known limitations, next steps
- `artifacts/screenshots/` — gameplay screenshots of every district, grey and restored
