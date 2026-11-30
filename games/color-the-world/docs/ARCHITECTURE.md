# Technical Architecture

TypeScript + Vite + Three.js r184 + three-mesh-bvh (bundled). No backend, no runtime network access: every
model, texture, sound and piece of music is generated procedurally at load time.

```
src/
  main.ts                  boot
  core/Input.ts            keyboard/mouse (pointer lock) + touch → intents
  config/economy.ts        ALL prices, rewards, tool stats, upgrade tables, drone & refill tuning
  config/palettes.ts       restored colour palettes per district
  world/
    layout.ts              deterministic island layout: districts, roads, river, stations, crystals, landmarks
    terrain.ts             heightfield (coast, hills, Mount Prism, plateaus, flattened roads, carved river + lake)
    Builder.ts             PaintBuilder: unwrap → chart → pack → rasterise validity → merged BVH meshes + colliders
    kit.ts                 WorldCtx (placement, footprint claims) + parametric houses/towers/stairs/fences
    props.ts               prototype geometries for instanced props (trees, benches, cars, boats…)
    ground.ts              terrain chunks, roads, bridges, river and lake surfaces
    districts/*.ts         the seven hand-authored districts
    stations.ts / towers.ts refill stations, workshops, drone pads, seven unique Chromatic Towers
    env.ts                 sky, animated ocean (depth tint + shoreline foam), sun/moon, clouds, day/night
    World.ts               builds everything; paint raycast + line-of-sight queries
  paint/
    PaintAtlas.ts          4096² R8 mask atlas, validity bitset, world-space stamps, dirty-rect texSubImage2D upload
    PaintMaterial.ts       shader patches: grey ↔ restored blend, wet-edge highlight, palettes, night glow
    Restorables.ts         instanced "simple restoration" props with per-instance progress + spatial hash raycast
  game/
    Game.ts                orchestrator & explicit update order, interactions, cinematics, persistence, test hooks
    PaintSystem.ts         applies paint, pays ONLY for newly restored texels, district/island progress
    Tools.ts               8 tools (continuous, cone, projectile, splash, beam, drones, wave) + first-person models
    Drones.ts              autonomous drones (target registry + reservations, altitude-safe nav, battery/paint)
    Life.ts                villagers, animals, birds, fish, butterflies, lamp halos, fountain — gated by progress
    Progression.ts         Chromatic Towers, crystals, achievements
    State.ts               versioned save state + migration
  fx/Particles.ts, fx/Projectiles.ts   pooled instanced particles / paint projectiles
  audio/Audio.ts           Web Audio synthesis: SFX, layered ambience, generative music, 3 volume buses
  save/Save.ts             localStorage JSON (+ backup slot) and IndexedDB deflate-compressed masks
  ui/                      DOM HUD, workshop, map (baked from terrain), menus, touch controls, SVG icons
  platform/Platform.ts     CrazyGames SDK abstraction (no-op without the SDK)
```

## Surface painting (the core feature)

1. **Unwrap.** Every large paintable part is added to a `Surface` (e.g. *House 4 → walls / roof / door / windows & shutters*).
   At finalize, each surface's triangles are clustered by quantised normal + plane offset (or projected straight down for
   terrain, roads, fields and water), then split into connected 2-D clusters. Each cluster becomes a **chart**: an
   orthonormal (u, v, n) basis, plane offset, bounds and a per-surface texel density (2–12 texels/m).
2. **Pack.** All charts (~15k) are shelf-packed into a single 4096×4096 R8 atlas (≈37% used). Charts get 2-texel padding.
3. **Validity.** Triangles are conservatively rasterised into a 2 MB bitset so `totalTexels` counts only real surface area.
4. **Render.** Static geometry is merged per district × 64 m chunk into a few dozen meshes with attributes
   `position`, `aCol` (restored RGB + night-glow flag, uint8) and `aMask` (atlas UV, uint16) — ~20 bytes/vertex, no normals
   (flat shading via derivatives). One shared shader blends `grey(color)` → `palette(color)` using the mask, with hash
   jitter for organic edges and a "wet paint" highlight band.
5. **Stamp.** A paint hit gives a world point + surface. `PaintAtlas.stamp` treats the brush as a **world-space sphere**:
   for every chart of the surface within the sphere it projects the point, clips the circle, and adds paint with a soft
   falloff. Charts facing away from the paint direction are skipped (orientation), corners wrap naturally, nothing leaks
   to other objects. Large splashes/waves query a 16 m surface grid instead.
6. **Reward.** A texel pays out exactly once — when it crosses `RESTORED_THRESHOLD` (150/255) *and* is valid.
   Coins = new m² × `coinsPerM2` × surface complexity. Re-painting restored paint pays nothing.
7. **Upload.** Dirty rectangles are merged and uploaded with `texSubImage2D` + `UNPACK_ROW_LENGTH` (three's
   `updateRanges` only supports RGBA rows).
8. **Complete.** At 93% coverage a surface auto-fills the remainder (completion flourish); when all surfaces of an object
   are complete it pays an object bonus.

Small props (2.7k instances: trees — trunk and foliage separately —, benches, lamps, boats, cars…) use
`Restorables`: per-instance progress revealing colour bottom-up; sphere proxies in a uniform hash grid.

## Raycasting & collision

- Paint hits: `Raycaster.firstHitOnly` over BVH (indirect) merged meshes + DDA walk over the restorable hash grid.
  The nearest wins → **no painting through walls**. Drones and projectiles use the same queries.
- Player: capsule vs BVH collider meshes (shapecast, chunked by bounding box) + analytic heightfield ground,
  slope snap, step-up (0.55 m), wading in rivers, sea boundary, last-safe-position recovery and a reset-position menu item.

## Performance strategy

Merged/shared materials (one program for all surfaces), instancing for every repeated prop, per-kind distance culling
(small props ~110 m, trees ~320 m × quality factor), frustum culling per chunk mesh, pooled particles/projectiles,
far drones tick at 5 Hz, life agents beyond 200 m are not simulated, quality tiers (shadow map 0/1024/2048, DPR cap,
far plane, particle limit) with adaptive downgrade when FPS < 40 for 5 s. A dev overlay (`F3` or `?debug`) shows
FPS, frame time, draw calls, triangles, particles, NPCs, drones and mask memory.

## Persistence

`GameState` (versioned, migrated) → localStorage with a backup slot. The 16 MB mask is deflate-compressed
(CompressionStream) into IndexedDB with a layout version; restorable progress is a uint8 array. Autosave every 30 s,
on tab hide and on page hide. Mask recount on load re-derives all progress.

## CrazyGames readiness

`Platform` wraps `CrazyGames.SDK` (`init`, `loadingStart/Stop`, `gameplayStart/Stop`, `happytime`, rewarded-ad
stub that resolves `false`). The game pauses and mutes on visibility loss, has no external links, logins or purchases,
and builds with a relative base path into a single static folder/zip.
