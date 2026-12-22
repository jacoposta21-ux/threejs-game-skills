# Perfect Hue — Art Restoration

A calm restoration game built on a real pigment-mixing engine. Famous paintings arrive
faded to grey; you bring them back one colour at a time by mixing named artist pigments in
a small 3D lab. When a mix is close enough, the colour soaks back into the canvas and the
artist's own pixels — brushwork, texture, shadows — return. A finished work is an
authentic reproduction of the original, not a flat recolouring.

Built with Three.js, Vite and TypeScript. 53 public-domain masterpieces from Wikimedia
Commons ship with the game, segmented into colour groups ahead of time.

## Run it

```bash
npm install
npm run dev        # http://127.0.0.1:5188
npm run build      # type-check + production build into dist/
npm run preview    # serve dist/ on http://127.0.0.1:4188
```

## How to play

1. **Museum → choose a painting.** It opens faded; the painting stays on screen the whole
   time you mix (desktop: painting ~60 % left, lab right; phones: painting on top, palette
   below it, lab underneath).
2. **Choose a colour.** Tap a swatch in the palette under the painting, or tap the painting
   itself. The areas that share that colour are outlined and gently breathe. Any order is
   fine, and restored colours can be revisited to improve them.
3. **Mix.** Tap a pigment, then the mixing jar, to pour one part (hold to keep pouring, or
   drag the pigment onto the jar). TARGET COLOR and YOUR MIX sit side by side with a live
   match percentage and a short hint ("too light", "too warm", "not saturated enough"…).
   *Hint* is free and tells a little more on each press: the direction, then the most
   useful pigment to pour, then the exact amounts to add — always computed from what is
   really in the jar, and never a step that makes the mix worse. *Live preview* lays the
   mix on the selected areas with the painting's own light and shade, slightly muted and
   with a fine sheen so it never looks like a confirmed restoration; hold *Original* to
   compare.
4. **Restore.** Available from 90 % match (95 % is *Great*, 99 % *Excellent*). The colour
   spreads organically from inside the largest area, then the original pixels show
   through. No timers, lives or penalties; Undo and Reset are always there.
5. **Finish.** When every colour is back, the lab steps aside, the painting grows, a
   before/after sweep plays, and the work is added to your museum with its average match.
   Admire it, go back to the museum, or start the next painting.

*Paint Reserve* (optional): keep a copy of a mix and later pour it into an empty jar as
the base of another colour. Every painting can be finished without it.

The first painting includes a five-step tutorial woven into play; its colours need only
two pigments each. Pigments are introduced gradually: Titanium White, Ivory Black, Cadmium
Yellow, Ultramarine Blue, Vermilion and Yellow Ochre at the start; Burnt Sienna, Crimson, Prussian Blue, Raw Umber,
Viridian, Cerulean Blue, Emerald Green and Violet as the campaign advances.

**Creative Studio** opens after the first restoration: recolour any group of a restored
painting with any mix (textures preserved), undo, return a group to its original colour,
save versions (kept separately from the faithful restorations) and export full-resolution
PNGs.

## Museum and progression

Eight halls — First Masterpieces, Impressionism, Post-Impressionism, Renaissance, Baroque,
Japanese Art, Romanticism, The Great Masters. Each work is *Locked*, *Available*, *In
progress*, *Restored* or *Mastered* (every colour at 99 %+). The next two works in
campaign order are always open so there is a choice; works in progress stay open and
resume exactly where they were left (restored colours, selected colour and the
half-mixed jar of every colour). Restored works can be viewed full screen without the
lab, with an information card (artist, year, movement, technique, collection,
description, one sourced fact, credit).

The campaign starts with three-colour works and grows to 20–24 colour groups; works were
ordered by a difficulty score (colour count, how many hard mixes, smallest areas) with the
tutorial work first.

## Architecture

```
src/
  art/            ArtworkDB (catalogue + mixing sessions), ArtworkAssets (lazy load + cache),
                  ArtworkRenderer (restoration shader, zoom/pan, before/after, PNG export),
                  Progression (statuses, unlocking, percentages)
  colors/         Pigments (14 named spectral pigments), PigmentMixer (Kubelka–Munk),
                  ColorMath (CIELAB, CIEDE2000), ColorAccuracy, ColorNaming, MixAdvice
  core/           GameState (integer liquid transfers), GameController (pouring, undo),
                  InputManager, Liquid
  rendering/      SceneManager, GlassTube, PouringAnimation, ParticleSystem (3D lab)
  ui/             RestoreScreen, MuseumScreen, StudioScreen, MainMenu, Settings, Modal…
  services/       SaveManager (v4), CrazyGamesService, AudioManager
  data/artworks.json   generated by tools/artworks/fit.ts
public/art/<id>/  image.webp (≤1400 px), thumb.webp (480 px), labels.png (group masks)
tools/artworks/   the asset pipeline (below)
```

Two WebGL canvases: the 3D lab (Three.js scene, always running while visible) and the
painting (a full-screen-quad shader rendered on demand only while something animates).
Mixing maths never depends on animation: pours move integer micro-units between
containers; the colour is a pure function of the jar's composition.

### Mixing and accuracy

Single-constant Kubelka–Munk over 31 spectral bands (see
[docs/PIGMENT_MIXING.md](docs/PIGMENT_MIXING.md)); the pigment reflectance curves are
hand-built to resemble the named paints, not measured data, and no historical-pigment
claims are made. Match % comes from CIEDE2000:
`100·e^(−ΔE/100)` up to ΔE 10, then a steeper fall-off — so ΔE 1 ≈ 99 %, ΔE 5 ≈ 95 %,
ΔE 10 ≈ 90 %.

### Every target is reachable

Painting colours are not taken raw: `fit.ts` searches the closest colour that the
painting's own pigment kit can actually mix (≤ 16 parts — the jar — with parts beyond 12
only where they buy real accuracy; 2 pigments per colour in the first works, up to 4
later) and stores both the reachable target and a known recipe. Paintings whose colours
stay far off get one extra pigment (at most 9 dispensers). The game scores against that target; the final
image shows the artist's original pixels. Unit tests pour every recipe of every painting
through the real game state and check it passes.

## Adding a painting (asset pipeline)

Requirements: Python 3 with numpy, Pillow (WebP), opencv-python-headless and scipy;
Node for the fitter.

1. **Pick a source** on Wikimedia Commons whose file page carries a public-domain template
   (PD-Art, PD-old-…, PD-US…) and add its filename to `tools/artworks/candidates.json`.
2. **Verify the licence**: `python3 tools/artworks/verify.py` reads each file page's
   wikitext and accepts only public-domain / CC0 templates.
3. **Download**: `python3 tools/artworks/download.py` (polite, rate-limited thumbnails).
4. **Describe it** in `tools/artworks/catalog.json`: id, title, artist, year, movement,
   technique, museum, a one-line description, one verifiable fact, hall, target number of
   colours `colors` (K), source file/url/licence templates, optional `crop`.
5. **Segment**: `python3 tools/artworks/segment.py <id>` — clusters in CIELAB after a
   bilateral filter, majority-filters the labels, dissolves islands below a minimum size
   and merges groups closer than ΔE 7, so groups span multiple regions and no group is
   microscopic. Writes `public/art/<id>/{image.webp,thumb.webp,labels.png}` and the group
   palette into `tools/artworks/segments.json`. `review.py` renders side-by-side review
   sheets for manual checking; adjust K or `crop` and re-run to correct a segmentation.
6. **Fit recipes and order the campaign**: `npx tsx tools/artworks/fit.ts` → regenerates
   `src/data/artworks.json` (re-run after any pigment change), then
   `python3 tools/artworks/cleanup_labels.py`, which merges tiny mask fragments into the
   neighbouring group and recomputes the areas, then
   `npx tsx tools/artworks/quick_recipes.ts`, which gives the first five paintings the
   shortest recipes (fewest pours) within ΔE 5 of the fitted colour; their targets become
   the exact mix of those recipes. `npx tsx tools/artworks/early_pours.ts` reports the
   fewest pours needed per painting (`artifacts/early-pours.md`).
7. **Credits**: `python3 tools/artworks/manifest.py` → `public/art/manifest.json` and
   `public/art/CREDITS.md`.
8. **Re-check licences** against the live Commons pages and the authors' death years:
   `python3 tools/artworks/recheck_licenses.py` → `artifacts/license-recheck.md`.
9. `npm run test:unit` checks metadata, licences, mask dimensions and validity, and
   recipe reachability for every work.

## Tests

```bash
npm run test:unit  # Vitest
npm run test:e2e   # Playwright: desktop, phone portrait and phone landscape
```

* **Unit (157):** pigments distinct and usable; subtractive behaviour (yellow + blue →
  green, white tints, black shades, proportions shift hue); CIEDE2000 reference pairs and
  thresholds; liquid conservation, illegal pours, exact undo, rounding exploits; catalogue
  metadata and licences; all 575 recipes of all 53 paintings reachable by real pours with
  each painting's own kit and within the jar; masks match image dimensions, contain every
  group and no stray labels; progression and unlocking; saves (v5 round-trip, hostile
  values, v1–v3 and v4 migration, catalogue validation incl. pigments outside the kit,
  illegal amounts and scores under the pass mark, lineage/revision choice, Data Module
  authority and migration, two devices sharing a Data Module with a connection drop,
  throwing storage); CrazyGames wrapper against a
  simulated SDK (ad completes, errors, throws, never calls back, calls back twice, ads
  disabled/adblock, concurrent requests, queued lifecycle events, hanging init, a
  `hasAdblock()` that never settles, domain gate); hints (never a worsening pour, recipe completion).
* **E2E (14 per viewport, 42 runs):** restores the first painting with real taps (pour,
  undo, choose colours, Restore), checks the final render is pixel-identical to the
  original and the work enters the museum; a refresh keeps progress, the selected colour
  and the half-mixed jar; tapping the painting selects groups; museum halls, locked
  explanation, viewer; Creative Studio recolour, save version, PNG export; layout never
  overlaps; rapid painting switches; leaving during the final animation; WebGL context
  loss mid-restoration; choosing another colour during the closing restoration; a
  simulated SDK that never answers an ad; two devices sharing a simulated Data Module
  with a connection drop and refreshes; hints and Paint Reserve; no page errors and no requests to any external host.
* **Tools:** `tools/viewport-sweep.cjs` (1920×1080, 1366×768, 1024×768, 844×390, 390×844,
  360×640 × works with 3/5/8 pigments, 20 colours and 14 pigments),
  `tools/measure-perf.cjs` (frames actually drawn), `tools/measure-load.cjs` (load time,
  transferred bytes, JS heap, desktop and emulated phone), `tools/text-size-check.cjs`
  (≥ 11 px text at the CrazyGames iframe sizes), `tools/real-sdk-session.cjs` (the real
  SDK v3 script in its local environment, logging every call), `tools/package.sh` (both
  release zips).

If Playwright's pinned browser is not installed: `PW_CHROMIUM=/path/to/chromium npm run test:e2e`.

## CrazyGames

`src/services/CrazyGamesService.ts` wraps SDK v3; the game runs identically without it.

* The SDK script is loaded only on CrazyGames domains (hostname or referrer), or with
  `?useLocalSdk`; `?nosdk` disables it anywhere. Elsewhere the SDK would wait ~7 s and
  report `disabled`, so it is not fetched at all.
* Boot waits for `SDK.init()` and `hasAdblock()` (each with a time-out) and for the authoritative save before the
  loading screen disappears, so nothing is interactive before the SDK is ready.
* The game states what it wants (`setGameplay`, `loadingStart/Stop`); the wrapper keeps
  that apart from what the platform has actually been told and sends only real changes,
  including the pending state once the SDK becomes ready — no duplicates, nothing lost.
  `gameplayStart` when restoring, `gameplayStop` when leaving, finishing a painting or
  while a popup (painting info, settings…) is open over the workspace.
* Ads: every request settles exactly once whatever the SDK does (throws, rejects, reports
  an error, never calls back, calls back twice); one request at a time; if no ad starts
  within 8 s the game continues; audio/input are muted only on `adStarted` and always
  restored. Disabled ads, ad blockers, `unfilled` and `adCooldown` continue immediately.
  `tests/unit/crazygames.test.ts` runs these cases against a simulated SDK and
  `tests/e2e/resilience.spec.ts` plays a finished painting with an SDK that never answers.
* A midgame ad may play only after a finished painting, when the player chooses the next
  step, at most once every three minutes — never during mixing or an animation. No
  rewarded ads; nothing to buy.

Upload the contents of `dist/` after `npm run build` (relative paths, `base: './'`). The
production build contains no test hooks.

## Saves

`perfect-hue.save`, version 5: restoration progress per painting (best match per colour,
half-mixed jars, current colour, Paint Reserve, completion date), last painting, Creative
Studio versions, settings and stats, plus a save *lineage* id and a revision counter.

* On CrazyGames the Data Module is the source of truth (guests and signed-in players).
  The local copy wins only if it belongs to the same save lineage and is strictly newer
  (e.g. the tab closed inside the platform's write delay); a local save from another
  lineage never overwrites the platform save. A local save found on the first run on the
  platform is migrated into the Data Module. Standalone, localStorage is used.
* Every field is validated against the shipped catalogue on load: unknown paintings,
  colour indices beyond a painting's groups, scores outside the pass mark–100 % range, jars
  with pigments outside the painting's kit, fractional/negative amounts or more than the
  jar can contain are dropped (never clamped into something the player did not make).
  When the platform save wins, the device copy is replaced by it, and a device save of
  another lineage is first kept as `perfect-hue.save.before-cloud`. v4 saves migrate to v5 keeping everything; v1–v3 (the earlier colour
  puzzle) keep only settings. Unreadable saves are backed up to `perfect-hue.save.corrupt`.

## Accessibility and performance

Mouse, touch and keyboard (number keys pick a tube then the jar, `[` `]` change colour,
Enter restores, Z undo, R empties the jar); pigment names under every tube (short symbols on narrow screens) and in the swatch
labels; match shown as number, grade and bar; text hints for what the mix needs;
reduced motion; high contrast; light/dark appearance; separate music and sound volume;
graphics quality (pixel-ratio cap). WebP images, lazy loading with a two-painting cache
(the painting on screen is pinned and never closed) and prefetch of the next work. The
painting renders on demand; its selection pulse redraws at ~15 fps instead of the
display rate. The 3D lab drops to every third frame after 2.5 s without input or pours.
Pigment tags touch the DOM only when they move. Rendering pauses when the tab is hidden;
WebGL context loss is handled on both canvases and never leaves an animation waiting.

Every restoration has a session id: asset loading, the soak-in animation, the finale and
ads check it after each await, so quick switches between paintings, leaving during an
animation or reopening the same work can never act on the wrong painting.

## Known limitations

* Some deep, saturated colours (dark olives, warm blacks) can only be approximated by the
  available pigments: the reachable target differs from the painting's median colour by
  ΔE 2.23 on average (median 1.41); 427 of 575 colours are within ΔE 3, 4 exceed ΔE 10
  (three dark olive greens of *The Arnolfini Portrait*, one of *The Potato Eaters*). The
  restored image always shows the original pixels. See `artifacts/target-fit.md`.
* Segmentation is automatic with tuned parameters per work; very dark paintings (e.g. *The
  Night Watch*, *The Potato Eaters*) end up with fewer groups than their nominal K.
* Frame rate has been measured only on a software renderer (`artifacts/performance.md`),
  not on real phones or GPUs.
* Masks are cleaned automatically; no hand-painted corrections were made for individual
  works.
* Licences: all 53 works pass the copyright checks for life+70 and the US; see
  `artifacts/license-recheck.md` for the works still protected in life+100 countries and
  for the Italian Cultural Heritage Code / Vatican notes.
