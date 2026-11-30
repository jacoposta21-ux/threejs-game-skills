# Development Status — Color the World

Last updated: 2026-11-30. Branch `claude/color-the-world-game-chptrr`.

## Milestones

| # | Milestone | Status |
| --- | --- | --- |
| 1 | Technical foundation — architecture, FPS movement, BVH collision, terrain, localized painting, restoration tracking | ✅ done (unit + e2e tested) |
| 2 | Island construction — terrain, coastline, mountain, river + lake, roads + bridges, 7 districts, landmarks, monochrome world | ✅ done |
| 3 | Core gameplay — 8 tools, economy, workshops, paint resource, district progress, tutorial, HUD, world map | ✅ done |
| 4 | Living world — villagers, animals, birds, fish, butterflies, vehicles, boats, windmill, cranes, train, fountain, lighthouse, streetlights, night windows, 7 towers, milestones, procedural audio | ✅ done |
| 5 | Automation & endgame — drones, drone upgrades, 30 crystals, 17 achievements, final celebration, creative mode, palettes, photo mode, tool finishes | ✅ done (accelerated tests) |
| 6 | Polish & testing — balancing pass, visual review of all districts (grey/restored/night), production build, zip, CrazyGames layer | ✅ first pass done; see open items |

## Feature checklist (spec → implementation)

- **Localized painting**: 4096² mask atlas, per-surface charts, world-space spherical stamps, orientation + line-of-sight,
  soft organic edges, wet-paint band, completion flourish at 93%. Small props/trees use instanced per-instance progress.
- **Persistence of painting** across tools, areas, saves and reloads (e2e verified).
- **Tools**: Paintbrush, Roller (5-stamp band), Spray (cone of jittered rays), Paintball (lobbed projectiles + splash),
  Cannon (large splash, shake), Chromatic Beam (continuous rainbow beam), Drone Controller (focus point), Chromatic Wave
  (expanding sphere, 50 s cooldown, 70 paint). Each has a first-person model, equip animation, recoil, SFX and HUD slot.
- **Economy**: centralized in `src/config/economy.ts`; rewards only for newly restored texels (unit tested).
- **Upgrades**: 13 upgrade lines with current → next stats; workshops in Village, Spectrum City and Ironworks.
- **Paint**: tank, consumption per m² + small drain, 9 refill stations, portable pump upgrade.
- **Drones**: target registry with reservations, cruise-altitude navigation, battery/paint, pads, district assignment,
  recall, status in workshop, far-from-player 5 Hz ticking; they earn coins only for genuine new area.
- **Districts & towers**: weighted progress, milestones 25/50/75/90, unique tower per district, activation cinematic,
  wave fill of the remaining area, rewards.
- **Exploration**: 30 crystals (cosmetic tool finishes at 10/20/30), achievements, landmarks, elevators to city rooftops,
  external stairs, observation platform, cave, viewpoints.
- **UI**: HUD (coins, tool bar, paint tank, island %, district ring, objective, minimap), workshop with tabs, baked
  island map that colours in per district with markers & waypoint, pause/settings/achievements, contextual tutorial,
  cinematic bars, celebration, touch controls.
- **Audio**: fully procedural (SFX, ambience layers that grow with restoration, generative music), 3 volume buses,
  autoplay-safe unlock, suspend on hide.
- **Saving**: versioned state + backup slot (localStorage), deflate-compressed masks (IndexedDB), autosave 30 s / on hide.
- **CrazyGames**: SDK abstraction, gameplayStart/Stop, happytime, loading events, rewarded-ad stub (no ads), relative build.

## Known limitations / honest gaps

1. **Performance not measured on real GPU hardware.** This container has no GPU (SwiftShader). Renderer counts are
   measured (≤180 draw calls, ≤336k triangles in every captured view, 5 textures) but FPS/frame-time numbers from here
   are meaningless. Validate 60 FPS on a desktop GPU and the low tier on weak devices.
2. **Balance is a design estimate beyond the first minutes.** Measured (headless, no cheats): first paint 0.7 s, first
   coins 0.8 s, first object 11.8 s. Unlock times for later tools are computed from measured surface areas, not from a human
   2–4 h playthrough.
3. **No building LOD/impostors**: distant static geometry is merged chunks culled by frustum + far plane; props have
   distance culling. Simplified distant building meshes are a recommended next step.
4. **Drone navigation** uses terrain-sampled cruise altitude (+ city clearance) rather than true pathfinding; it is
   robust but drones occasionally paint a surface from a sub-optimal angle.
5. **Moving restorables** (boats, cars, blades) use whole-object progress, not atlas masks.
6. Water restoration is per river/lake/canal segment; the open ocean tint follows island progress (by design).
7. Creative mode clears to a grey canvas and does not persist creative paint (normal progress is preserved separately).
8. The JS bundle is ~835 KB (233 KB gzip) in one chunk; code-splitting UI/audio would speed first paint slightly.
9. Pointer-lock look in headless Chromium is unreliable, so automated tests inject look deltas as DOM mousemove events;
   keys and mouse buttons are real Playwright input.

## Recommended next steps

- Real-hardware profiling pass (Chrome DevTools on a mid-range laptop + a phone); tune `QUALITY` tiers.
- A recorded human playthrough to validate the 5/15/30/60/85/110-minute unlock targets; adjust `economy.ts`.
- Building LODs for Spectrum City from 150 m; per-district merged-geometry streaming if mobile memory is tight.
- Animated villagers (limb swing) and more NPC variety; seasonal palettes as extra cosmetics.
- CrazyGames SDK script tag + QA tool run when publishing.

## Technical decisions log

- Single R8 atlas vs per-object textures → bounded memory (16 MB GPU + 2 MB validity bitset), one shader for everything.
- Charts by normal/plane clustering → works on arbitrary procedural geometry without authored UVs.
- three-mesh-bvh `indirect` BVHs → fast raycasts on merged geometry while keeping triangle→surface mapping.
- Custom `texSubImage2D` dirty-rect upload (three's `updateRanges` assumes RGBA rows).
- Restorables for small/moving things → thousands of props at one draw call per kind.
