# CrazyGames integration and submission

## Build the upload

```bash
npm run package        # production build + checks → release/rua10-crazygames-v1.12.1.zip
```

The zip holds `dist/` with `index.html` at the root (33 files, 2.94 MB compressed). The script fails if the build contains source maps, `localhost` references, or absolute asset paths. Every path is relative (`base: './'`), so it runs from any CDN folder.

## SDK wiring (`src/platform/CrazyGames.js`)

The SDK script (`https://sdk.crazygames.com/crazygames-sdk-v3.js`) loads only on a `crazygames.*` host or referrer, or with `?sdk=1`; `?nosdk` disables it. Elsewhere every call is a no-op, and SDK errors are caught so they never break the game.

| Game moment | SDK call |
| --- | --- |
| Boot starts / first frame ready | `SDK.game.loadingStart()` / `SDK.game.loadingStop()` |
| Free play begins (home screen, menu closed; sent only after `loadingStop()`); countdown starts; resume from pause | `SDK.game.gameplayStart()` |
| Menu opened over free play; pause, focus loss, full time | `SDK.game.gameplayStop()` |
| Home goal | `SDK.game.happytime()` |
| PLAY AGAIN after full time (natural break) | `SDK.ad.requestAd('midgame', { adStarted, adFinished, adError })`; the game loop is stopped and audio muted during the ad |
| Platform mute | `SDK.game.settings.muteAudio` + `addSettingsChangeListener` |
| Saves (best score, settings, team / court / mode choice, unlock progress, level and XP, daily challenge and streak, gear, hints seen) | `SDK.data.getItem/setItem`, falling back to `localStorage`, then memory |

External services: the game contacts only the CrazyGames SDK. No own backend, accounts, analytics, third-party ads or fonts from other hosts (fonts and audio ship in the build), so it collects no personal data of its own.

> **Verify against the official docs before submitting.** docs.crazygames.com and sdk.crazygames.com could not be reached from the build environment, in any phase. The method names come from the SDK v3 type definitions in the open-source `@adlad/plugin-crazygames` wrapper. Check them in the CrazyGames QA tool after uploading.

## Pre-submission checklist

| Requirement | Status |
| --- | --- |
| Runs from a zip with relative paths, `index.html` at root | ✓ `npm run package` checks it |
| No external requests at runtime (except the CrazyGames SDK on their host) | ✓ fonts, models and audio are bundled or synthesised |
| Fast first load | ✓ 2.94 MB compressed in total; Rapier WASM streamed and compiled in parallel with the character models; content-hashed, cacheable assets |
| No mouse needed in play | ✓ two keyboard zones (WASD + Shift; J K L / U I O / H); the mouse only clicks menus |
| Keyboard works inside an iframe | ✓ the canvas takes focus on click; arrow keys and Space do not scroll the host page |
| Mobile / touch | ✓ floating stick (sprint at the rim) plus context buttons: SHOOT/PASS/SKILL/FLAIR in attack, TACKLE/SWITCH in defence, GB when ready; MENU button; portrait camera; Low quality by default on handhelds |
| Pause and mute on focus loss; pause and mute during ads | ✓ |
| Loading and gameplay events; happy time; midgame ad at a natural break | ✓ (verify method names in the QA tool) |
| No debug UI or test hooks in the shipped build | ✓ hooks and diagnostics exist only in dev or with `?qa` |
| WebGL context loss | ✓ the overlay restores, or offers a reload |
| Missing WebGL 2 / failed download | ✓ clear message with TRY AGAIN |
| Right-click menu suppressed on the canvas | ✓ |
| Original or CC0 assets, no third-party trademarks | ✓ see `docs/ASSETS.md` |

## Store listing

The Details form takes plain text (no HTML). Paste the blocks below as they are.

**Title:** RUA 10 — Street Football

**Category:** Sports

**Tags (max 5):** Soccer, 3D, Skill, Arcade, Mobile

**Description:**

```
RUA 10 is 3-on-3 street football in a cage: no fouls, walls in play, and the ball never glued to your feet. Every touch is a real kick.

Beat your man with 12 skill moves - stepover, roulette, elastico, rainbow flick, sombrero, nutmeg and more - and chain them into combos for style points. Fill the Gamebreaker meter for ten seconds of unstoppable shots, volley crosses out of the air or go for the bicycle kick.

Play five street courts, each with its own music and sounds: Rio, New York, London, Tokyo and Barcelona. Six teams, each with its own players and looks.

Modes: Quick Match, First to 5, Style Challenge, 1 v 1 and a three-round Tournament where draws go to golden goal. Easy, Normal and Hard AI - on Hard the opponents use the full move set too.

Level up with every match to unlock boots and celebrations, take on a new daily challenge every day and keep your streak going. Second kits unlock as you play.

The game opens in free play, so you can try moves and shots straight away.
```

**Controls:**

```
Keyboard (no mouse needed):
W A S D - move
Shift - sprint
J - shoot (hold to power up, release to shoot; W/S to aim at a post)
K - pass (hold for a lob, with Shift for a through ball, press again for a one-two)
L - skill move (add a direction for different moves)
I - flair move (elastico, sombrero, drag-back)
U - tackle (with Shift: slide tackle)
O - switch player
H - Gamebreaker
Esc or M - menu / pause

Touch: drag anywhere on the left to move, push the stick to the edge to sprint. Four buttons on the right: shoot, pass, skill and flair with the ball; tackle, switch and slide tackle without it.
```

**Which tools did you use?** Three.js (WebGL rendering), Rapier (physics), Vite (build), JavaScript, Web Audio API (synthesised music and sound). Characters and base animations: Quaternius (CC0). Code written with the help of Claude Code (AI coding assistant).

**Screenshots:** `docs/screenshots/store-*.jpg` (free play, two match shots in Brazil, the four other courts, team select).

## Still to do in the CrazyGames portal (needs your account)

1. Upload `release/rua10-crazygames-v1.12.1.zip` and open the QA tool.
2. Check that loading start/stop and gameplay start/stop fire, the midgame ad plays after a match, and audio mutes during it.
3. Paste the listing text above, upload the screenshots and make a cover image (none is included).
4. Play one match at real speed on a desktop with a GPU and on a phone: this was not possible in the build environment.
5. On a mid-range laptop, open the game with `?bench` and keep the result for the submission notes.
