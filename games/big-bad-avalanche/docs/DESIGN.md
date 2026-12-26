# Big Bad Avalanche — design

## Why this game (CrazyGames data, 26 Dec 2026)

| Signal | Evidence |
| --- | --- |
| Short run → pay-out → upgrade loops are climbing | Ultimate Plane Upgrade: released Oct 2026, ~2.3M plays, 92% likes. Eat Earth 92%, Shred the Evidence 94%, Dig a Hole 94% |
| Downhill works | Snow Rider 3D ~90K votes, Downhill Racer ~61K votes since July 2026 |
| Swallow-and-grow works | hole.io ~63K votes since October 2026, Liquid Swarm 91% |
| Neighbouring disaster niches are crowded and weak | Tornado, kaiju and snow-plow launches of Nov–Dec 2026 sit at roughly 0.15K–2.5K votes |
| The gap | 5,110 catalogue entries checked: none lets you play the avalanche |
| Official genre averages | Action has the best D1 (8.1%), clicker 15 min and simulation 14 min per play, platform D1 average 6.7% |

Basic Launch targets published by CrazyGames: 10+ min average play, 10–15% D1, 80%+ conversion, under 20 MB.

## Design brief

- **Promise:** you *are* the avalanche. Eat the mountain, get huge, get paid, come back bigger.
- **Feeling:** unstoppable, greedy, funny. Never cruel: swallowed people pop out of the wake with their legs waving.
- **Primary verb:** steer. **Secondary verb:** SURGE (spend a full meter to go faster and bite 35% above your size).
- **Every 5–30 s:** pick a line: snow drifts keep you alive, food pays, red-ringed things cost snow.
- **Every 1–5 min:** a zone wall with a SIZE sign, a new zone with new food, a pay-day, upgrades.
- **Lose / learn / restart:** snow runs out → "Melted" with the reason → upgrade → one click back to the summit.
- **Better players** save SURGE for walls and big buildings, chain combos, and follow the drifts.
- **Non-goals:** multiplayer, energy timers, pay-walls, open world.

## Core loop contract

Player **steers a living avalanche** to **eat everything and reach the sea** while **the snow melts faster the lower and warmer it gets, and anything too big knocks snow off**; success gives **coins, size and distance**, failure **ends the run and turns what was eaten into upgrades**.

## Mountain plan

Six zones per mountain. Each ends in a full-width wall with a printed SIZE requirement; hitting it undersized costs snow in proportion to the gap.

| # | Zone | New food | Pressure | Wall |
| --- | --- | --- | --- | --- |
| 1 | Summit | snowmen, saplings, goats, igloos | rocks teach "too big" | snow fence |
| 2 | Pine forest | pines in 3 sizes, deer, cabins | dense trunks | log palisade |
| 3 | Ski resort | skiers, snowmobiles, chalets | lift pylons, snowcats | stone wall |
| 4 | Village | cars, cows, houses, church | roads with traffic | rail viaduct |
| 5 | Town | trucks, petrol station, flats | trains, warm air | dam |
| 6 | City | towers, crane, Ferris wheel | very warm, very big | sea wall → splash |

Mountains 2 (Sugar Summit) and 3 (Mount Magma) restyle every form and scale up sizes and pay-outs, so the game is not only a winter title.

## Retention hooks

Offline snowfall (fresh powder and coins build up while away) · daily gift streak · three rolling missions · nine riders with small perks · Snack Book of everything eaten · best-distance flag planted on the slope.

## Art direction

Chunky low-poly toy mountain, high sun, saturated accents on clean snow, cool blue shade. One vertex-coloured material, geometry built in code, so the first download stays tiny. UI borrows ski-resort signage: enamel boards, snow caps, patrol red, gold. Hero: a tumbling snow wave with what you ate stuck in it, surfed by a yeti.

## Budgets

Initial download under 3 MB; under 150 draw calls and 300k triangles on mobile; fixed 60 Hz simulation with interpolated rendering so 144/165 Hz screens play identically.
