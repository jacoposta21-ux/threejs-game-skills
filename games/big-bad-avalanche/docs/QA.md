# QA report (26 Dec 2026)

## Result

The game is ready to submit to Basic Launch. Every automated check below passes on the final code. It has not yet been played by a person, on a real phone, or on a real graphics card.

## Checks run on the final build

| Check | Result |
| --- | --- |
| Typecheck and both production builds | Pass. 2.3 MB unpacked, 1.8 MB zipped, 10 files |
| Gameplay, save, SDK, ads and touch tests | 15 of 15 pass (13 desktop, 2 phone) |
| Production build with the real CrazyGames SDK script, local mode | Playable in about 2.3 s on localhost; saves and restarts; the demo rewarded ad returns to play |
| Layout audit | 9 screens at 14 frame sizes: nothing clipped or off-screen, no text under 11 px at 800x450 and up |
| Canvas inspector | 16 of 16 captures pass (8 states, desktop and phone) |
| Refresh rate | Same distance within 0.2% at 30, 60, 144 and 165 Hz |
| Renderer load at 1280x720 | 53–71 draw calls, 70K–268K triangles |
| Sound effects | All finite, audible and unclipped when last checked; the synth has not changed since |

## Simulated balance

Scripted players, three careers each, 14 s per shop visit. They show pacing, not fun.

| Skill | First wall | Reaches mountain 2 | Reaches mountain 3 |
| --- | --- | --- | --- |
| 0 (first-timer) | 6 min | about 31 min | not in the 45 min simulated |
| 0.6 (average) | 1 min | about 33 min | about 56 min |
| 0.95 (focused) | 1 min | about 29 min | about 44 min in the one career that got there |

At skill 0.6 the longest run of shop visits with nothing to buy was one.

## Visual scorecard (self-assessed)

| Category | Score | Evidence |
| --- | --- | --- |
| Art direction | 3 | Toy-mountain forms and ski-resort signage carry across world, UI and covers |
| Hero | 3 | Rolling wave with swallowed houses in it, yeti that cheers, spins and stumbles |
| Obstacles | 2 | Red rings and SIZE signs separate food from danger |
| Rewards | 2 | Coins, combo counter, pay-out slip |
| World | 3 | Six zones, 53 props, three restyled mountains |
| Materials | 2 | One vertex-coloured material, no texture detail |
| Lighting | 2 | Tuned sun, shade and fog; no post-processing |
| Effects | 2 | Powder, debris, flying wall panels, splash |
| UI | 3 | Purpose-built HUD and shop, landscape and portrait |
| Performance evidence | 2 | Renderer counts and automatic quality steps; no real-device frame rates |

Average 2.4, no category below 2.

## Not checked

- **Frame rate on real hardware.** The test machine draws in software, so its frame rates mean nothing. The game lowers its own quality when frames run long.
- **Real phones, Safari and Firefox.** Touch was tested in emulated Chromium only.
- **How it sounds.** Playback starts and mutes correctly, but nobody has listened to the mix.
- **Fun and difficulty with real players.** Basic Launch is the first real test.

## Fixed during QA

- Steering drifted away from the pointer because the camera kept re-centring
- First slide could end with no money for an upgrade
- Shop rows ran past the edge of the pay slip; portrait shop did not fit
- Ground showed through the trail of a big avalanche; the sun was drawn as a triangle
- An ad starting late could have covered live play; failed music would have downloaded again on every tap
