# RED MEANS STOP — Design

*Control the traffic. Or unleash the chaos.*

## Design brief

- **Player promise:** you are the hand that runs a living miniature city's traffic lights.
- **Target feeling:** busy calm. You plate-spin queues, get a little thrill when a phase switch clears a jam, and wince or laugh when someone runs a red.
- **Primary verb:** tap a traffic light to switch its phase.
- **Secondary verbs:** inspect a driver, toggle auto/smart timers, call a tow truck, give way to ambulances, change sim speed, pan/rotate/zoom.
- **Every 5–30 s:** read the queue bubbles (count plus patience ring) on each approach and switch the light that relieves the most pressure without starving the others.
- **Across 1–5 min:** density ramps, events (rush hour, rain, malfunction, breakdown, roadworks, emergency, event surge, ducks) change which approach matters, and the objective bar fills toward stars.
- **Lose / learn / restart:** the timer expires before the delivery goal, or the city gridlocks. The end screen names the worst factor (long waits, accidents, near misses). Retry is one tap.
- **Rewarded:** safe deliveries (money plus a streak multiplier), accident-free periods, emergency clearance. **Risk:** holding a phase too long makes drivers impatient, and impatient or aggressive drivers run reds and cause crashes that block lanes.
- **Better players** switch early on small queues, use the yellow/all-red clearance, pre-clear ambulance routes, and coordinate adjacent junctions.
- **Next decision communicated by** queue bubbles, angry-driver marks, honks, the efficiency explanation line, and event banners.
- **Non-goals:** road building, real geography, gore.

## Core loop contract

Player **taps lights** to **deliver vehicles to their destinations** while **queues, impatient personalities, pedestrians and events** create risk. Success gives **money, score, streak multiplier, stars, unlocks and upgrades**. Failure causes **crashes (blocked lanes, penalties, streak reset), long waits (efficiency loss) and, if the timer runs out, a retry**.

## Level plan (career)

| # | Name | Layout | New concept | Goal (★1) | ★2 | ★3 |
|---|------|--------|-------------|-----------|----|----|
| 1 | First Intersection | 1 four-way, 1 lane | tap to switch, queues | deliver 30 | 0 accidents | avg wait < 18 s |
| 2 | Morning Rush | 2 linked four-ways and a T | coordination, rush-hour event | deliver 50 | ≤ 1 accident | efficiency ≥ 70 % |
| 3 | School Zone | four-way plus a signalized school crossing | pedestrians, school buses | deliver 40 | ≤ 1 close call | efficiency ≥ 70 % |
| 4 | Downtown | 2×2 grid, 2-lane avenue with turn lanes | multi-lane, buses/taxis, breakdowns | deliver 75 | ≤ 2 accidents | avg wait < 22 s |
| 5 | Industrial District | four-way, T, roundabout, highway ramp | trucks, roundabout, ambulance | deliver 60 | ambulance on time | ≤ 2 accidents |
| 6 | New York | 2×2 grid of one-way 2-lane streets | one-way flows, taxis | deliver 85 | ≤ 2 accidents | efficiency ≥ 65 % |
| 7 | Bangkok | four-way, T and roundabout | tuk-tuks, scooters, ducks | deliver 70 | ≤ 3 accidents | ≤ 3 close calls |
| 8 | Jakarta | 3-signal avenue corridor | motorbike swarms, green wave | deliver 100 | ≤ 3 accidents | avg wait < 24 s |
| 9 | Tokyo (night) | 3 signals, scramble crossing | all-way pedestrian phase | deliver 60 | ≤ 1 close call | efficiency ≥ 70 % |
| 10 | Megacity | 5 signals, roundabout, highway | everything at once | deliver 120 | ≤ 3 accidents | efficiency ≥ 60 % |

The first decision comes at 0–3 s: level 1 starts with cars already queued at a red light, and a pointer shows which light to tap. The first threat (an impatient driver) is introduced in level 1 at about 60 s. Escalation: spawn rate ramps every ~30 s, and an event arrives every 35–60 s from level 2 on. Recovery beats come after each event.

## Modes

Career (above) · Chaos (independent lights, conflicting greens allowed, combos, slow-mo crash cam) · Sandbox (sliders, no objectives) · Emergency (route ambulances/police/fire trucks before their timers expire).
