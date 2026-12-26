# Big Bad Avalanche

You are the avalanche. Eat the mountain, grow, melt, get paid, upgrade, slide again. Built for CrazyGames with Three.js, TypeScript and Vite.

## Run

```bash
npm install
npm run dev          # http://127.0.0.1:5188
npm run build:basic  # dist/basic: CrazyGames Basic Launch, no ads
npm run build:full   # dist/full: CrazyGames Full Launch, midgame and rewarded ads
```

Add `?ads=1` to the dev URL to try the ad flow locally.

## Layout

| Folder | Contents |
| --- | --- |
| `src/sim` | Game rules with no rendering: terrain, world generation, the run, economy, saves, bot |
| `src/view` | Three.js scene, all art built in code |
| `src/ui` | HUD, shop and menus |
| `src/audio` | Synthesised effects, one music file |
| `src/platform` | CrazyGames SDK v3 wrapper, safe when the SDK is missing |
| `dev` | Contact sheet, scene viewer and cover art scene; not shipped |
| `store` | Covers, preview videos, zips and the submission text |

Balance numbers live in `src/sim/config.ts`. Design notes are in `docs/DESIGN.md`.

## Checks

```bash
npm test               # gameplay, save, SDK, ads and touch (Playwright)
npm run audit:layout   # clipped, off-screen or tiny text at 14 frame sizes (needs the dev server)
npm run balance 0.6 3 90   # simulated careers: skill, players, minutes
npm run check:sfx      # every sound finite, audible, unclipped
```

If Playwright's own browser is not installed, set `PW_CHROMIUM` to a Chromium binary.

## Credits

Music: ["crazy accordions loop" by LagMusics](https://freesound.org/people/LagMusics/sounds/654167/), CC0. Fonts: Titan One and Baloo 2, SIL Open Font License.
