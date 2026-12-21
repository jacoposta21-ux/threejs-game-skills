# CrazyGames submission kit

Requirements checked against docs.crazygames.com on 2026-12-21: requirements/technical, gameplay, quality, game-covers, ads; sdk/intro, game, video-ads, user, data.

## 1. Build the upload

```bash
npm ci
npm run build:crazygames
# -> release/red-means-stop-crazygames.zip
```

The script builds `dist/`, checks the limits and zips it:

- at most 1500 files;
- at most 250 MB in total;
- only relative paths in `index.html`;
- an initial download of at most 50 MB, or 20 MB for the mobile homepage.

The current build is 4 files and about 4.9 MB, so it qualifies for the mobile homepage.

## 2. Store assets (in `release/store/`, not committed)

| File | Spec required by CrazyGames |
|---|---|
| `cover-landscape-1920x1080.png` | Landscape 16:9 cover, 1920×1080 |
| `cover-portrait-800x1200.png` | Portrait 2:3 cover, 800×1200 |
| `cover-square-800x800.png` | Square 1:1 cover, 800×800 |
| `preview-landscape-1920x1080.mp4` | Landscape 1080p 16:9 preview |
| `preview-portrait-1080x1620.mp4` | Portrait 1080p 2:3 preview |

**Covers:**
- Real game scenes (the Bangkok level at dusk).
- The game title is the only text: no "Play", no "New", no icons, no borders.

**Preview videos:**
- At most 20 s and under 50 MB each.
- No audio track and no black frames.
- Each starts on its static cover, then real play.
- The pointer shown is a tap hint, not the default mouse cursor.

## 3. SDK integration (src/platform/CrazyGames.ts)

| Requirement | Implementation |
|---|---|
| `await SDK.init()` before any call, on the loading screen | Done in `Platform.init()` before `loadingStart` |
| `loadingStart` / `loadingStop` | Called around boot |
| `gameplayStart` / `gameplayStop` | Start on play or resume. Stop on pause, results, menu and ads. Not called on focus changes. |
| Honour `settings.muteAudio` (and its listener) | Applied at boot and on change; overrides the in-game volume |
| Midgame ads only at natural breaks; mute/pause on `adStarted`, resume on `adFinished`/`adError` | Results screen only, after ≥ 90 s of play and a 120 s cooldown |
| Rewarded ads give rewards only on `adFinished` | `rewarded()` resolves true only then (no rewarded placement shipped yet) |
| Players with adblock can still play | Ads are optional; failures resolve silently |
| Data module, 1 MB limit | Saves go through `SDK.data` when available. The save is a few KB. Needs **"Progress Save"** selected in the submission form. |
| English plus the player's language from `SDK.user.systemInfo.locale` | See section 4 |
| No custom fullscreen button | None in the game |
| Text at least 11 px at 800×450 | Smallest CSS font is 11 px; checked with screenshots at 800×450 |
| `user-select: none` | Set on `html, body` |
| Land in gameplay with at most 1 click | Menu → **Play** |
| No external links or cross-promotion | None |

## 4. Languages

The game ships in 9 languages: English, Español, Português, Français, Deutsch, Italiano, Русский, Türkçe and Polski.

The language is picked in this order:
1. The player's choice in **Settings → Language**, which is saved.
2. CrazyGames `SDK.user.systemInfo.locale`.
3. The browser language.
4. English.

Translation keys are the English strings:
- Run `npm run i18n:keys` to export the key list.
- `npm run test:unit` fails if a language is missing a key, drops a `{placeholder}` or keeps a stale key.
- The translations were machine-written. A native-speaker review is recommended before Full Launch.

## 5. Submission form (suggested text)

- **Title:** RED MEANS STOP
- **Short description:** Control the traffic. Or unleash the chaos.
- **Description:** Tap traffic lights to keep a living miniature city moving. Clear queues before drivers lose patience, guide ambulances and fire trucks through rush hour, and keep pedestrians safe across 10 cities from a quiet suburb to Tokyo's scramble crossing. Or switch to Chaos mode, take control of every light and cause spectacular pile-ups for combo points.
- **Controls (desktop):**
  - Click a traffic light to switch it.
  - Drag to pan, right-drag to rotate, and use the wheel to zoom. WASD also pans.
  - Space pauses, 1/2/3 sets the speed and M changes a junction's signal mode.
- **Controls (mobile):** tap a light; drag to pan; pinch to zoom; twist to rotate.
- **Orientation (mobile):** both. The layout adapts to portrait and landscape.
- **Options:** select **Progress Save**.
- **Suggested tags:** traffic, simulation, strategy, casual, city, 3D, management.

## 6. Not verified here

- The CrazyGames developer portal and its QA/preview tool: no account access from this environment.
- Real ads and the `crazygames` environment. Only the standalone path and the SDK wrapper logic were exercised.
- Safari / iOS and a 4 GB Chromebook. Real-GPU frame rates were not measured; rendering here was software-only.
