# World Layout — Chromatic Island

Deterministic, hand-authored. Source of truth: `src/world/layout.ts` (positions), `src/world/terrain.ts` (heightfield),
`src/world/districts/*.ts` (contents). X runs west→east, Z north→south, origin at the island centre. The coastline is a
noisy super-ellipse reaching roughly ±185–195 m, with a south-eastern harbour bay and a small west-coast cove.

| District | Centre | Plateau | Weight | Highlights | Chromatic Tower |
| --- | --- | --- | --- | --- | --- |
| Central Village | (0, 20) | 6 m | 10% | cobble plaza, fountain (spawn), 20+ houses incl. Bakery, Café Lumière, Grocery, Town Hall with portico, Clock Tower, workshop, 2 refill stations, gardens, lamps, bikes, mailboxes | Chromatic Clock (14, 40) |
| Golden Fields | (105, −85) | 9 m | 12% | windmill with rotating sails, 3 farmhouses + vegetable gardens, 2 barns with hayloft, 12 field sections with fences & irrigation canals, orchard, greenhouse, water tower, hay bales | Harvest Spire (88, −60) |
| Whispering Forest | (−105, −65) | rolling 12 m | 15% | ~620 instanced trees (trunk & canopy restore separately), cabin, campsite, hidden cave with glowing crystals, observation platform with stairs, wooden footbridge, waterfall cliff on Mirror Lake | Elder Monument (−118, −88) |
| Sunset Harbor | (95, 140) | 2.4 m | 13% | lighthouse on the eastern headland (rotating beam), 4 docks, 7 boats (2 cruise coastal routes), seafood restaurant, beach huts, lifeguard tower, rock pools, corals, palms, umbrellas, promenade | Tide Beacon (70, 128) |
| Spectrum City | (−100, 100) | 5 m | 25% | street grid with zebra crossings, 18 buildings (3 glass towers with setbacks & crowns, apartments with balconies, rooftop gardens), elevators to 3 rooftops, external stairs on Market Hall, basketball court, pocket park, parking, bus stops, traffic lights, billboards, sculptures, 8 cars on loops | Neon Spire (−140, 86) |
| Ironworks | (130, 25) | 4 m | 15% | concrete yard, 3 sawtooth warehouses, brick factory with chimneys, 4 storage tanks, container stacks, gantry crane (moving trolley), tower crane (rotating jib), pipelines, conveyor, railway loop + locomotive, forklifts, trucks, workshop, drone pad | Prism Reactor (148, 6) |
| Mount Prism | (0, −145) | peak ≈ 60 m | 10% | switchback mountain road, hiking trails, observatory with dome & great telescope, antenna, shelter, cliff-edge panoramic viewpoint, spring/waterfall source, alpine pines, boulders, summit cairn | Astral Prism (0, −150) |

## Geography

- **Mount Prism** dominates the north; its slopes fade into cliffs at the north coast. From the summit every district is visible.
- **River**: spring at (14, −116) → down the mountain → Mirror Lake (−58, −42) in the forest → past the village's west
  edge → south coast at (36, 215). Water surface is monotonic; channel and banks are carved into the heightfield.
- **Roads** (smoothed Catmull-Rom, flattened into the terrain): village ↔ every district, plus city↔forest,
  industry↔harbour, farm↔industry and the coastal promenade. Bridges are generated automatically where roads cross water.
- **Trails**: forest loop, forest–mountain, lake trail, mountain trail.
- **Stations**: 9 refill stations (two by the spawn), 3 workshops (Village, Spectrum City, Ironworks), 3 drone pads.
- **30 Color Crystals** (`CRYSTALS` in layout.ts): rooftops, cave, waterfalls, trails, docks, viewpoints, clock tower balcony,
  water tower, container stack, observatory dome, west cove.

## Placement rules

`WorldCtx.claim()` reserves circular footprints and rejects overlaps with roads, water, the sea and earlier claims, so
props and buildings never sit on roads or in rivers. Buildings sit on the highest terrain under their footprint with a
foundation down to the lowest point (no floating, no intersections).
