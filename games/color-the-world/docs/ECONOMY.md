# Economy & Balancing

Everything tunable lives in `src/config/economy.ts` (`TOOLS`, `UPGRADES`, `ECONOMY`, `dronePrice`).

## Rewards

- **Only newly restored area pays.** A mask texel pays when it first crosses the restored threshold; already-restored
  paint pays nothing (unit-tested). Coins = m² × `coinsPerM2` (2.0) × surface complexity (terrain 0.6, roads 0.8,
  walls 1.0–1.1, windows/doors/trim 1.2–1.5, statues/telescopes up to 2.0).
- Object bonus: 25% of the object's value + 4 when every surface of an object is complete.
- Milestones per district: 25% → 150, 50% → 400, 75% → 1,200, 90% → tower ready.
- Tower activation: district weight × 30,000 (e.g. Spectrum City 7,500) plus coins for the remaining texels it fills.
- Color Crystal: 250 each (30 on the island).

Measured total paintable value (from the live build): ≈211k coin-units of atlas surfaces + ≈24k of props at 1 coin/m²
(×2 with the current rate) — terrain is ~128k m² of that at complexity 0.6 and progress weight 0.22, so districts are
driven by buildings, roads, fields and props rather than grass.

## Tools (price · island % gate · intent)

| Tool | Price | Gate | Target unlock (design) |
| --- | --- | --- | --- |
| Paintbrush | — | — | start |
| Paint Roller | 450 | — | ≈5 min |
| Spray Gun | 2,400 | 2% | 12–20 min |
| Paintball Launcher | 7,500 | 6% | 25–35 min |
| Paint Cannon | 19,000 | 12% | 45–60 min |
| Chromatic Beam | 42,000 | 20% | 70–90 min |
| Drone Controller (+1 drone) | 60,000 | 28% | 90–120 min |
| Chromatic Wave | 140,000 | 45% | late game |

The island-% gates keep a lucky early spend from skipping the curve; prices do the rest. Extra drones: 15,000 × 1.45^(n−1), max 8.

## Upgrades

Paint Tank 150→2,000 · Wider Strokes +75% · Faster Flow ×2.15 · Long Reach +65% · Pigment Saver −50% use ·
Big Splash +66% (projectiles) · Portable Pump +2/5/10 paint/s · Light Boots 5.2→7.0 m/s · Runner 8.2→12 m/s ·
Drone Tanks / Nozzles / Battery / Fast Charging. Every card shows current → next value; prices increase per level.
The first upgrade (Paint Tank, 60) is reachable in well under two minutes.

## Paint

Brush 0.55 paint/m², roller 0.42, spray 0.4, projectiles per shot + per m², beam 3.2/s drain. Stations refill at 120/s;
two stations are within 15 m of the spawn. Painting restored surfaces wastes only the small per-second drain.

## Honesty note on timing

Unlock targets above are **design estimates** derived from measured surface areas and per-tool coverage rates; they have
not been validated by a full human playthrough. The automated opening playthrough (`artifacts/playthrough-opening.json`)
measures only the first minutes in a headless browser running far below 60 FPS; accelerated tests that use debug hooks are
never used as balance evidence. See `TESTING_REPORT.md`.
