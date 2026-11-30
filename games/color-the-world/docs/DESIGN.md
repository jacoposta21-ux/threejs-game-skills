# Color the World — Design Brief, Core Loop, Level Plan

## Design brief

- **Player promise:** "Every stroke brings a dead grey island back to life — and you can watch it happen from the mountain."
- **Target feeling:** calm, tactile satisfaction; the joy of a wet roller on a clean wall; steadily growing power.
- **Primary verb:** paint (hold LMB). **Secondary verbs:** explore, refill, buy, deploy drones, activate towers, collect crystals.
- **5–30 s repetition:** sweep a tool across a surface, watch colour spread with soft wet edges, hear the stroke, see coins pop; finish an object (completion shimmer + bonus).
- **1–5 min change:** a house/district percentage climbs, a new upgrade becomes affordable, the paint tank empties and pulls you to a refill station, a milestone (25/50/75%) brings villagers, flowing fountains, rotating windmills.
- **Lose / learn / restart:** no failure. Friction is paint capacity and surface scale; running dry teaches refilling and capacity upgrades. Reset-position recovers from stuck spots.
- **Rewarded:** only *newly* restored surface area (texel crossings in the mask). Object completion bonuses, district milestones, tower activation, crystals.
- **Risk / pressure:** soft — limited paint tank, travel to refill, and the economic choice of which upgrade/tool to buy next.
- **Better player:** picks the right tool for the surface (roller for walls/roads, launcher for roofs, cannon/beam for skyscrapers), routes between refill stations, assigns drones to big districts, activates towers at 90%.
- **Next decision communicated by:** objective line + tutorial prompts, coin price ticks on the shop button, district % ring, map markers, tower "Ready" beacons.
- **Non-goals:** combat, timers, enemies, fail states, multiplayer, real ads, backend.

## Core loop contract

Player **paints surfaces** (hold LMB with the equipped tool) to **restore districts** while **a finite paint tank and growing surface scale** create pressure; success gives **Color Coins, milestones, and world life**; running dry costs **a trip to a refill station** (no retry needed).

Proof in code:
- verb → `PaintSystem.applyStroke` from `Tools` on pointer input (`Input.paintHeld`).
- objective visible → HUD district ring, island %, objective line, tower beacons.
- pressure inside first minute → starter tank (150 units) empties in ~1.5 min of brushing; refill station 15 m from spawn.
- reward changes state → coins → `Shop` purchases → tool stats / unlocked tools; milestones spawn life.
- failure teaches → "Out of paint — refill at the station (map marker)" prompt + waypoint.

## Level plan — Chromatic Island (400 × 400 m)

- **Spatial format:** single seamless open island, X west→east, Z north→south, origin centre. Irregular super-ellipse coastline with a southeastern harbor bay.
- **Camera:** first person, 1.7 m eye height, FOV 75 (adjustable). Sees ~250 m through atmospheric fog; the mountain summit shows the whole island.
- **Start / first decision / first reward:** spawn 4 m from the village fountain facing the café, bakery and painted-sign houses; the fountain basin and benches are inside brush range; first object completes in ~20 s; refill station + workshop visible across the square.
- **Landmarks:** Clock tower (village), windmill (farm), monument (forest), lighthouse (harbor), skyscraper spire (city), reactor (Ironworks), observatory + prism (Mount Prism). The river and roads tie them together.
- **Escalation:** surface size grows outward — village props → houses → farm fields/barns → forest canopy → harbor boats → industrial tanks → skyscrapers. Tools escalate in reach and area to match.
- **Recovery beats:** refill stations in every district; benches/viewpoints; restored districts become living backdrops.
- **Telegraphs:** grey vs colour is the whole language — unpainted surfaces are the "hazard"; towers glow amber at 90%.
- **Modular pieces:** house/apartment/warehouse/barn generators with parameters (size, storeys, roof type, palette), instanced trees/rocks/props.
