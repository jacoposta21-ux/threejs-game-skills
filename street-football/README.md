# RUA 10 — Street Football (v1.13.0 — release candidate)

A 3D arcade street-football game for the browser: Three.js rendering, Rapier physics, a loose physically simulated ball, skeletal animation, and a Brazilian street court. It is built for CrazyGames-style distribution: one static bundle that loads fast.

**Phases 1–5 are done:** a full 3v3 match (three outfield players plus a keeper per side) against AI opponents with AI teammates, plus a freestyle trick system with combos. Implemented features and planned features are listed separately below.

## Run it

```bash
cd street-football
npm install
npm run dev        # http://127.0.0.1:5188
```

Production build, local preview and the CrazyGames upload:

```bash
npm run build      # outputs dist/ (relative paths, deploy anywhere)
npm run preview    # http://127.0.0.1:4188
npm run package    # build + checks + release/rua10-crazygames-v1.13.0.zip
```

Single self-contained HTML (double-click to play from disk, works offline; about 7.6 MB, physics WASM and models inlined):

```bash
npm run build:single   # → dist-single/index.html
```

URL switches (work on any build):

| Switch | Effect |
| --- | --- |
| `?fps` (or F8 in game) | Live overlay: fps, frame ms avg/p95, CPU update ms, draw calls, triangles |
| `?bench` | Plays 20 s of AI-vs-AI 3v3 and shows a copyable summary (fps, p95/p99 frame ms, CPU ms, GPU name) |
| `?qa` | Enables the test hooks and diagnostics used by the Playwright and inspector tools (always on in dev) |
| `?sdk=1` / `?nosdk` | Force the CrazyGames SDK on or off |

Requirements: Node 18+ and a WebGL2-capable browser. Nothing else needs downloading; every asset is in the repo (see `docs/ASSETS.md`).

## Controls

Two keyboard zones, no mouse: the left hand moves, the right hand does everything else.

```
 LEFT HAND                 RIGHT HAND
   W                        U tackle   I flair   O switch
 A S D   + Shift sprint     J shoot    K pass    L skill     H gamebreaker
```

| Action | Keyboard | Touch |
| --- | --- | --- |
| Move (camera-relative) | WASD (arrow keys also work) | left stick |
| Sprint | Shift | push the stick to the rim |
| Shoot (hold to charge, release to strike; W/S while shooting aims at a post; ball in the air: volley or bicycle kick) | J | SHOOT (hold) |
| Pass (tap) · lob (hold) · through ball (with Shift) · one-two (press again after your pass) | K | PASS |
| Skill move (see the table below) | L + direction relative to where you face | SKILL + stick |
| Flair move: elastico · sombrero (forward) · drag-back (back) | I + direction | FLAIR + stick |
| Tackle (poke lunge; from behind is risky) · slide tackle (with Shift) | U | TACKLE |
| Switch to the teammate nearest the ball | O | SWITCH |
| Gamebreaker (meter full) | H | GB |
| Pause (in a match) · open / close the menu (free play) | Esc / P / M | ❚❚ / MENU button |

The earlier single-hand keys remain as aliases: Space pass, E skill, R flair, F tackle, Q switch, G gamebreaker. The mouse is not used in play (a click only focuses the game or skips a replay).

Control follows the ball automatically: when a teammate wins it or receives your pass, you take control of them.

## Phase 5 — release preparation

- **Smaller, faster download:** Rapier now loads as a streamed `.wasm` (`@dimforge/rapier3d` + `vite-plugin-wasm`), not base64 inside the JS: −0.43 MB compressed, and it compiles while downloading. Character models are content-hashed for long-term caching. The total is about **2.9 MB** compressed.
- **Error handling:**
  - WebGL 2 check with a clear message;
  - a failed asset download shows TRY AGAIN;
  - the game loop survives a one-off exception and stops cleanly with a message if errors repeat;
  - WebGL context loss and restore.
- **Shipped build is clean:** no test hooks, diagnostics or `window.__RUA10__` unless `?qa`. The packaging script rejects source maps, localhost references and absolute paths.
- **CrazyGames:** the upload zip, iframe keyboard focus, and the SDK lifecycle with a pre-submission checklist (`docs/CRAZYGAMES.md`).
- **Real-hardware measurement** built in (`?fps`, `?bench`). The CPU cost of a 60 Hz frame (all simulation, AI and animation, no rendering) is measured at **0.44 ms average / 0.9 ms p99**.
- **Browser support:** see `docs/RELEASE.md`.

## v1.1 — ball control, skills and replay

- **Ball control comes from the feet.** Dribble touches are no longer timed: on a footfall, the rear leg swings through (a procedural knee-cock and shin snap layered over the run) and the ball is kicked at the contact frame, about 0.35 m from the boot.
  - The touch sends the ball **where the stick points**, so the control steers it.
  - On a sharp change of direction the player first turns back to the ball.
  - Between touches the ball is free and the player runs it down.
  - Let go of the stick and the player runs onto the ball and stops it with **one sole trap**; the old continuous "shielding" pull is gone.
  - Audit: `node tools/qa/touchcheck.mjs` (possession, misses, foot-to-ball distance at contact, rhythm).
- **Skills always answer the button.**
  - **E + forward** without a defender right in front is now a stepover-and-go (it used to be a "solo nutmeg", which was just a plain knock forward).
  - The move name is called out as it starts.
  - Pressing E without the ball says so.
  - A press during a touch or kick is buffered for 0.35 s.
  - Solo moves earn a small showboat bonus (no combo).
- **Broadcast replay.**
  - The strike is found from the jump in recorded ball speed. Playback ramps from 0.85× through the build-up to 0.25× around the strike.
  - It cuts from a low dolly beside the shooter's run, to a locked-off shot over their shoulder, to the reverse angle from behind the net (slow push-in).
  - On top: a stinger wipe in and out, a white flash on each cut, the scorer's name and number, and a "press any key to skip" hint.
  - Film look: grade, grain and a heavier vignette.
  - The ball trail now draws on the shot.

## v1.13.0 — from free play into matches

The CrazyGames numbers after launch: 82% of visitors start playing and 67% stay a minute, but only 8.5% reach ten minutes (average 4m11s, about one match). Getting from free play to a match took four screens, and nothing pulled a player into a second one. This version works on that.

- **PLAY MATCH in free play.** A yellow button on the free-play bar (and ENTER) starts a Quick Match straight away with the saved team and court. MENU stays for modes, teams and courts.
  - New players are pointed at it after a goal in free play or 20 s: the button pulses and a line says "READY? PRESS ENTER FOR A 3 V 3 MATCH" ("TAP PLAY MATCH" on touch). The pulse stops after the first match.
  - Portrait phones show just MENU and PLAY MATCH; landscape phones drop the key hints.
- **AUTO AI level (new default).** New players start on Easy. A win by two or more counts as one good result (four or more counts double), a loss by two or more as one bad result; two net results either way move the AI one step (Easy ↔ Normal ↔ Hard). The results screen says when it changes. Settings → AI LEVEL gains AUTO; a level picked by hand is kept. The tournament keeps its own levels.
- **NEXT MATCH.** The results screen leads with "NEXT MATCH • NEW YORK": same mode, the next court and its home side, so the cities come one after the other. PLAY AGAIN and MAIN MENU sit beside it. The buttons stay at the bottom of the screen while the stats scroll; landscape phones get one row of buttons and a smaller header.
- **Level bar on the results screen,** with the XP to the next level and what it unlocks ("1,000 XP to level 2 • unlocks GOLD boots").
- **First win of the day: +1,000 XP.** Shown on the results screen and on the menu's daily card, with the time until the next challenge once it is done.

## v1.12.1 — SDK call order

- **First gameplay start after loading.** Free play is ready the moment the game loads, and its `gameplayStart()` was sent while the game was still constructing, before `loadingStop()`. The platform layer now holds a gameplay start asked for during loading and sends it right after `loadingStop()`; a stop during loading with no start sent is dropped. Order on load: `loadingStart → loadingStop → gameplayStart`.

## v1.12.0 — touch buttons

- **Icons instead of words.** Every touch button has its own line-art icon (original SVG):
  - shot: ball with speed lines;
  - pass: curved arrow between two players;
  - skill: a feint zig-zag;
  - flair: a star;
  - tackle: a boot on the ball;
  - slide: a low boot with dust;
  - switch: arrows turning round a player;
  - Gamebreaker: a lightning bolt.

  The names show under the icons for the first three matches only. HOW TO PLAY on a touch screen shows the button legend instead of the keyboard keys.
- **The buttons no longer jump around.** Four fixed slots in the same places in attack and defence. Without the ball each slot changes job and its icon and colour cross-fade:
  - shoot → tackle;
  - pass → switch;
  - skill → slide tackle (new: before, a slide on touch needed the stick at the rim);
  - flair fades out.
- **New look.** Dark glass circles with a coloured rim per action, instead of solid coloured discs, so they cover less of the court.
- **Charge ring.** Holding SHOOT fills a ring round the button, orange at full power. Holding PASS fills it until the pass becomes a lob.
- **Touch feedback.** A pressed button sinks and lights up in its colour, and a ring flashes on release (with the existing short vibration).

## v1.11.0 — presentation

- **Music for every court.** Each city has its own original loop, synthesised in the game:
  - Rio: samba batucada.
  - New York: dusty boom-bap with electric piano.
  - London: UK garage 2-step.
  - Tokyo: night-drive electronica.
  - Barcelona: rumba on nylon guitar with palmas and cajón.

  Loops are rendered in a Web Worker when the court is chosen (no stutter), crossfade on a court change and swell with the crowd. A new **MUSIC** slider in Settings sets the level.
- **City sounds.** Every half minute or so, something from the streets around the court: a siren in New York, a train over the arches in London, the crossing signal in Tokyo, church bells in Barcelona, a moped in Rio.
- **Teams look like themselves.** Each of the six sides has its own faces, skin tones, hair, beards and headbands; before, every team reused the same six players with a new kit. Height and build stay with the role, so the foot-driven skill moves are unchanged. The parted, long and bun hairstyles were missing from the character pack (players with them looked bald); they are now built procedurally like the afro, curly and twist styles.
- **Commentary captions.** A short broadcast line under the scoreboard at the big moments, naming the players and reading the match:
  - goals: opener, lead, equaliser, pulling away, one back, late drama, hat-trick, from distance, volley, bicycle kick, golden goal, own goal;
  - saves and parries;
  - off the post;
  - nutmegs and lifts over a defender, a defender beaten on a combo;
  - slide tackles;
  - the last minute.

  Lines never pile up (a quieter moment waits; a goal takes over), and the goal line follows the GOAL banner instead of covering it.

## v1.10.0 — feel of play

- **All twelve skill moves are foot-driven.** The last four that still played canned clips — heel flick, rainbow flick, sombrero and fake shot — now use the same foot-placement IK as the others:
  - **Heel flick:** the far boot steps over the ball and strikes back through it with the heel.
  - **Rainbow:** the front foot plants just ahead of the ball, the back toe rolls it up and the heel kicks it over.
  - **Sombrero:** the toe slides under the ball and the leg follows it up.
  - **Fake shot:** a full backswing, then the boot checks over the ball and the inside pushes it across.

  The old trick clips are removed.
- **Receiving passes.** A player a pass is played to can now kill a driven ball with the first touch, at up to 14 m/s relative speed (other balls: 7.5). Before, a firm pass had to slow down before anyone could take it. The ball drops within a stride, and the AI receiver meets the pass on its line instead of waiting. A measurement of normal-difficulty AI-vs-AI matches showed that most "loose ball" time is the ball travelling (passes and shots in flight); a dead ball with nobody near was about 1%. Passes in flight went from 16% of play to 11–13%.

## v1.9.1 — shot target

- **Aim marker.** While a shot is charged within 22 m of goal, a target on the goal mouth shows where it will go across the goal (from the sideways stick or W/S) and how high (from the power). It turns orange at full power and works on keyboard and touch.
- **Touch aim assist: tried and dropped.** A version that sent shots without sideways input toward the corner away from the keeper was measured over 30 shots against an active keeper. It scored 13 at best, against 14 for the existing aim, and missed more when aimed closer to the post. The keeper stops about half the shots either way, many with his body. It is not in the game.

## v1.9.0 — first minutes and coming back

- **First-time hints.** Each tip appears once, when it is useful, and disappears as soon as you do it:
  - idle in free play → move;
  - running with the ball → sprint;
  - a defender in front, or a while on the ball → skill;
  - near goal → shoot;
  - after the first skill → flair;
  - pressed → pass;
  - they have it close by → tackle;
  - they have it far away → switch;
  - meter full → Gamebreaker.

  The text adapts to keyboard or touch, and the hints already seen are saved.
- **Daily challenge with a streak.** One challenge a day for everyone, drawn from 16, for example "Score with a volley or a bicycle kick", "Win a match in Tokyo" or "Reach a x4 combo". Some count within a single match, others add up over the day, and some apply only on one court or in one mode. It is shown on the main menu with progress and the streak. When reached mid-match a toast announces it; at full time it pays 2,000 XP and extends the streak. Missing a day resets the streak.
- **Player level.** Every match earns XP equal to its style points, plus 1,000 for a win. Level n needs 3,000 + 1,500 × (n − 1) XP. Levels unlock **boots** for your side (gold, neon, stealth, flamingo, ice) and a **signature celebration** (airplane, knee slide, fist pump, dance, jumps), chosen on the team screen. The results screen shows XP, level-ups, the challenge and new gear.
- Check: `node tools/qa/metacheck.mjs [dir]`.

## v1.8.2 — goal net, touch controls

- **Goal net roof fixed.** The top net was yawed 90° too far, so it lay crossways over the goal mouth instead of covering the goal's depth.
- **Touch controls redesigned:**
  - **Floating stick.** It appears under the thumb wherever it lands on the left half of the screen.
  - **Sprint is automatic** when the stick is pushed to its rim (it turns orange), so the SPRINT button is gone. Through ball and slide tackle work the same way, by passing or tackling at full push.
  - **Buttons follow the play.** In attack, or with the ball loose, a big SHOOT has PASS, SKILL and FLAIR on an arc around it. When the opponents have the ball it becomes a big TACKLE with SWITCH.
  - **GB** appears only when the Gamebreaker meter is full.
  - Larger hit areas, a light vibration on press where supported, and a one-time hint about sprinting.
- Check: `node tools/qa/touchui.mjs <dir>` (phone emulation, portrait and landscape, plus side and top views of the goal net).

## v1.8.1 — bug sweep before release

**Fixed:**
- **Menus cut off on phones held sideways.** A screen taller than the viewport was centred, so its top (logo, titles, first buttons) was pushed off-screen and could not be scrolled to. Screens now start from the top and scroll, and tighten up on short viewports.
- **Overlapping HUD in portrait.** The style score, sprint bar and Gamebreaker bar were drawn on top of each other in a match; they are now stacked.

**Checked and clean** (new tools):
- `node tools/qa/soak.mjs`: eight full AI-driven matches across every mode, court and difficulty, with and without replays, including a three-round tournament. No page errors, no NaN positions, nobody outside the cage, no stalled ball, and no stuck phase, keeper, trick or pose.
- `node tools/qa/monkey.mjs [steps] [seed]`: random real clicks and keys through menus, matches, pause and quit. After every action it checks that the visible screen, the HUD and the game state agree. Two 90-step runs had no problems.

## v1.8 — goalkeeper rebuilt, multiplayer announced

**Goalkeeper.**
- **Saves need contact.** A save now happens only when the ball reaches a glove (within 0.34 m of a hand bone) or the keeper's body. Before, it fired when the ball passed within about 1.15 m of a rough "hands" point, so the ball could be stopped in thin air.
- **Timed to the ball.** The save is planned on the plane where the keeper actually stands, not on the goal line, and the dive lasts exactly as long as the ball takes to arrive (it was a fixed 0.62 s).
- **Geometry.** A stretched keeper is treated as 1.95 m from feet to gloves; body roll, spring and foot travel are solved so the gloves land on the ball's path. Both arms reach for the ball itself.
- **Fluid movement.**
  - Short adjustments are shuffled sideways with the eyes on the ball; longer distances are run.
  - Velocity is eased, with no instant starts or stops.
  - There are no heading snaps.
  - The dive eases in and out, lands flat, and the keeper gets up in one movement.
  - A caught ball stays in the gloves through the dive, then is gathered to the chest.
- Check: `node tools/qa/keepercheck.mjs [dir]` fires 36 shots and reports, for every save, how far the ball was from the glove.

**Multiplayer** appears in the mode list as "coming soon" (not selectable). No online code is included yet.

## v1.7 — foot-driven skill moves, free play as the practice ground

**Skill moves rebuilt.** The eight ground moves (stepover, body feint, ball roll, quick cut, roulette, elastico, drag-back, nutmeg) no longer play hand-keyed body poses. Each is described by where the feet go (`src/skills/Tricks.js`, `ik`) and solved with two-bone leg IK every frame (`src/skills/TrickIK.js`):
- The standing foot is locked to its spot on the ground, so it does not skate while the body moves over it.
- The working foot travels around, over or onto the ball itself.
- While a sole or the side of a boot is on the ball, the ball goes where that foot takes it. Otherwise it rolls free.
- The pelvis sways and sinks to keep both feet in reach, and the trunk leans and twists.
- The arms and head keep the locomotion clips underneath.
- The slow-motion and the exaggeration applied to the old clips are gone.

Heel flick, rainbow, sombrero and fake shot still use authored clips.

**Free play:**
- **Fix:** after a goal the ball is dropped on the pitch side of the player. It used to be dropped in front of him, straight back into the net when he faced it.
- A collapsible controls card (C) lists the moves on screen.
- The tutorial is removed; free play with the card replaces it.

Check: `node tools/qa/trickmotion.mjs <dir> [kinds]` renders side and front frame rows of every move.

## v1.6 — free play home screen

The game opens on an empty court: your player, a ball and no keepers, with the clock and score hidden. Everything works as in a match (dribbling, skills, flair, shooting), and a shot into the empty net is celebrated before the ball comes back to you.

The menu opens over the live court:
- **ESC** or **M**, or the **MENU** button in the bar at the top (which also works on touch screens), opens it.
- **ESC** steps back through the menu screens, and closes the menu from the main one.
- The **FREE PLAY** button at the bottom of the menu returns to practice.

Changing the court or team in the menu restyles the court behind it straight away. Quitting a match comes back here with the menu open.

Check: `node tools/qa/lobbycheck.mjs <dir>`.

## v1.5 — content and presentation

**Courts.** Five playable venues around the same cage; picking one swaps the backdrop, sky and lighting, court paint and centre art, local sponsors on the kickboards, and the ambience (the batucada plays only in Brazil).

| Court | Look |
| --- | --- |
| Brazil | The original Vila Esperança street court. |
| New York | A rooftop 40 m up at dusk, with water towers, string lights and towers rising out of the drop. |
| London | A night cage under a brick railway viaduct, with lit arches, a parked train and sodium lamps. |
| Tokyo | A neon night court: vertical signs, vending machines, cables overhead. |
| Barcelona | A sunny plaça with stucco apartment blocks, balconies, laundry lines, palms and orange trees, and a broken-tile mosaic at centre court. |

**Teams.** Six fictional street sides, each with a home court. Every player has pace, shooting and skill ratings (1–5):
- **Pace** changes top speed (±3.5% per point).
- **Shooting** changes shot power and accuracy.
- **Skill** changes trick risk and dribble accuracy.

Each side has a second kit, locked until you meet its condition:

| Kit | Unlock condition |
| --- | --- |
| Canarinhos Night | Win a match |
| Vila Rubra White | 5,000 style in one match |
| Brooklyn Steel | 20 tricks in total |
| Southwark Fog | A bicycle-kick goal |
| Kitsune Neon | Win the tournament |
| Raval Sand | Win a First to 5 match |

The away side switches kits on a clash. Progress is saved.

**Modes** (PLAY → mode → team → KICK OFF):

| Mode | Rules |
| --- | --- |
| Quick Match | 3 v 3 over three minutes. |
| First to 5 | No clock. |
| Style Challenge | 8,000 style points in two minutes. |
| 1 v 1 | The other players leave the pitch. |
| Tournament | Three knockout rounds against three different sides at their home courts, AI easy → normal → hard. A draw goes to a golden goal. |

**Tutorial (removed in v1.7).** A playable, eight-step practice match with the clock stopped: move, dribble and sprint, pass, skill, flair, shoot and score, win the ball back, Gamebreaker. Each step completes on the real event.

**Animations:**
- Five goal celebrations: the airplane run, a knee slide, a fist pump, a dance and jumps. The standing ones turn to the camera.
- A slide-tackle victim goes down on his back and gets up.
- A beaten defender stumbles the way he bit.
- A hard ball taken standing is cushioned.

**Not done:**
- **Real audio samples.** The Freesound connection in this environment answered 403 to every request, so no recordings were downloaded and the audio is still fully synthesised. `docs/ASSETS.md` is unchanged.
- **Local multiplayer.** The two-zone keyboard layout already uses both hands for one player.
- **Different player bodies per team.** Each side reuses the same six character bodies; names, numbers, ratings and kits change.

Checks:
- `node tools/qa/venues.mjs <dir>`
- `node tools/qa/modescheck.mjs`

## v1.4 — hard AI uses the move set, two-zone keyboard

- **Hard difficulty only**, both teams' AI players now also use:
  - flair moves when pressed (elastico, drag-back; nutmeg, sombrero or rainbow when the defender is square in front and close);
  - through balls to a mate already running in behind, and lobs over a shut passing lane;
  - slide tackles on a carrier getting away at pace;
  - first-time volleys and bicycle kicks on a ball dropping within reach inside 11 m of goal.
- Easy and Normal are unchanged.
- **Controls:** the two-zone layout above; mouse shooting and passing are removed.

## v1.3 — the full move set

| Input | Move |
| --- | --- |
| **R** | Flair moves: elastico (standing or sideways) · **R + forward** sombrero over the defender · **R + back** drag-back |
| **J** with the ball in the air | Volley, hit first time. Back to goal, or the ball above chest height: bicycle kick |
| **Space** / right mouse | Tap: ground pass · hold: lob · with **Shift**: through ball into the run · press again right after your pass: one-two (you keep the runner, the receiver lays it back) |
| **Shift + F** | Slide tackle: longer and likelier to win it than the poke, then a long time on the floor |
| **G** | Gamebreaker, once the meter is full |

- **Gamebreaker.** Style points fill the meter (2,500 for a full one). Firing it gives 10 s in which your shots are 20% harder and far more accurate and the keeper's save chance drops by 0.32; a goal in that window adds a 1,500 bonus.
- **Skills work the ball with separate touches.** During a move the ball is no longer steered continuously: it is played to its next spot every 0.11 s and rolls freely in between.
- **Shooting on the run.** The run-up carries the player onto a ball that is a stride ahead, so a shot during the kick-and-catch dribble does not swing at air.
- **Touch:** FLAIR and GB buttons added. Lob (hold PASS) works; through ball and slide need SPRINT held as on keyboard.
- **Not done:** shoulder charge, AI double-teaming, and AI use of the new moves (the AI still uses the original nine tricks, ground passes and the poke tackle).
- Check: `node tools/qa/movescheck.mjs [outDir]`.

## v1.2 — the ball leaves the foot, skills read as moves

- **Kick and catch.** A dribble touch now sends the ball clearly away from the boot (about 2 m/s faster than the runner, 2.9 when sprinting) with a little backspin, so it checks and the runner catches it: the gap opens from about 0.3 m to 1.1–1.4 m and closes again on every touch. The stride that takes the next touch is chosen by predicting where the ball will be at the contact frame. A small dust puff marks each touch.
- **Recovering a loose touch.** If the ball is off the running line (a sharp turn) or getting away, the player bursts to it instead of jogging behind it.
- **Skills play in slight slow motion** (0.6× while your move lasts), with exaggerated leg and body shapes on the stepover, feint, ball roll, cut, roulette and nutmeg, and wider ball movement on the feint and ball roll.
- **Skills protect the ball.** Mid-trick the ball cannot be nicked between touches, and a tackle against a player in a (non-failed) trick succeeds far less often. The trick's own risk roll remains.

## Phase 4 — what changed visually and aurally

- **Real characters.** Quaternius *Universal Base Characters* (CC0) replace the faceless mannequin: male and female bodies with painted faces, eyes, brows and normal-mapped skin. Skin tones are re-tinted per player. Kits are painted over the body by the kit shader, with the muscle normal map softened under the fabric. There are Quaternius rigged hairstyles and beards plus procedural afros, curls and twists. Fans are a mix of men and women.
- **Same animation system on the new skeleton.** All Universal Animation Library clips and every authored football and trick clip play on it.
- **Instant replay** after every goal:
  - the last ~4 s of the play, every player's full pose, in slow motion;
  - letterbox, a low tracking shot beside the ball, then the view from behind the net (reworked in v1.1, see above);
  - any key or tap skips it.
- **Lighting and post:** half-resolution bloom on highlights (sun, lamps, specular on the posts), a goal bloom pulse and a warm vignette. Low quality keeps a direct render.
- **Environment:** bandeirinhas (festa junina flags) strung over the court and swaying in the wind (one instanced draw call), plastic chairs and crates on the sidewalk, and golden dust motes in the sun.
- **Audio:** a synthesised four-bar samba batucada (surdo, caixa, tamborim, agogô, ganzá) that swells with the crowd's excitement.
- **UI motion:** HUD drop-in at kick-off, staggered menu buttons and panels, results rows counting in, a bouncing-ball loader, and a REPLAY tag. Everything respects reduced motion.

## Freestyle tricks (Phase 3)

| Input (relative to facing) | Trick | Points vs a defender |
| --- | --- | --- |
| E | Stepover | 100 |
| E + left/right | Body feint | 100 |
| E + left/right while standing | Ball roll | 150 |
| E + left/right + Shift | Quick cut | 150 |
| E while charging a shot (J held) | Fake shot (a keeper near goal buys it) | 200 |
| E + back | Roulette | 250 |
| E + back + Shift | Heel flick (backheel turn) | 300 |
| E + forward + Shift | Rainbow flick over the defender | 400 (when you get the ball back) |
| E + forward, defender right in front | Nutmeg through the legs | 500 (when you get past with the ball) |

- **Points only against an opponent** within about 3 m in front. Alone, the trick plays and shows its name, but scores nothing.
- **Every trick can fail.** Risk rises with speed above the trick's limit, low stamina, a Hard defence, and repeating the same trick twice in a row. A failed trick knocks the ball loose (FAILED!).
- **Beaten defenders are wrong-footed.** For 0.5–1.3 s they stumble the way they bit, cannot tackle, and cannot touch the ball.
- **Combo:** consecutive successful tricks multiply the points (x2, x3 … x5). The combo ends when you fail a trick or the other team wins the ball; passing between teammates keeps it alive. Scoring with a combo of x2 or more adds STYLE BONUS = 250 × combo (x3 → +750).
- **AI attackers use tricks too** (stepover, feint, cut, roulette) when you press them. If they beat you, your player is wrong-footed for a moment.

## How to test Phase 3

1. Kick off with the ball and walk at a defender. Press **E** (stepover), then **E + a side** (feint). Watch for STEPOVER +100, then BODY FEINT +200 with COMBO x2 and the combo badge by your style score.
2. Stand still with the ball and press **E + side** (ball roll); jog and press **E + back** (roulette, a full spin).
3. Sprint and press **E + forward** (rainbow flick over the defender), then collect the ball behind them.
4. Walk straight at a defender who is right in front and press **E + forward** (nutmeg), then run past them to collect.
5. Near goal, hold **J** and press **E** (fake shot): the keeper shuffles the wrong way.
6. Keep a combo running and score: STYLE BONUS appears with the GOOOL banner.
7. Spam the same trick and watch it start failing; let the AI win the ball and the combo badge disappears.

## How to test Phase 2 (3v3)

1. **PLAY** → countdown → you kick off as ZÉ (#10, yellow). Two AI teammates spread wide and ahead; three VILA RUBRA players (red/black stripes) and their keeper defend.
2. **Passing:** move toward a teammate and press Space. The pass is weighted to their run; the yellow ring under your feet moves to the receiver when they control it.
3. **Defending:** lose the ball and the AI attacks — the carrier dribbles at goal, passes when pressed, shoots from range. Press **Q** to jump to the teammate nearest the ball, close in, and press **F** to tackle. Win it from the front: tackles from behind fail more and the victim staggers when you win it cleanly.
4. **Interceptions and blocks:** stand in a passing lane to steal passes; stand in front of a shot and it bounces off you (BLOCKED!).
5. **Scoring:** both teams score; the scorer celebrates, the other team kicks off. 3:00 match, full-time stats (shots for/against, passes, tackles, steals, style).
6. **AI level:** Settings → AI LEVEL Auto / Easy / Normal / Hard (Auto, the default, starts on Easy and follows your results) changes how fast the AI thinks, how often and how well it tackles, how hard it presses, pass accuracy and shooting range, plus keeper reactions.

## How to test Phase 1 features

1. **Menu:** PLAY, SELECT COURT (Brazil playable, four courts marked *coming soon*), HOW TO PLAY and SETTINGS (volumes, mute, graphics Low/Med/High, keeper Easy/Normal/Hard, camera shake) all work.
2. **Countdown:** 3-2-1-JOGA! with beeps and a whistle, then play starts.
3. **Dribbling:** hold D and the player carries the ball with separate touches; the ball is never attached. Each touch is a visible swing of the rear leg on the stride, and the ball goes where the stick points. Jog for close control. Hold Shift and the touches get longer and less accurate. Turn hard while sprinting and the ball runs away. Let go and the player soles it dead.
4. **Ball physics:** pass (Space) into the boards and fence and watch it bounce, rattle and roll to a stop. Lofted balls hit the cage net and come back. Hit the post and you'll hear a clang.
5. **Shooting:** hold J and the power ring fills; release. The kick animation strikes the ball on the contact frame. Hold ↑ or ↓ while shooting to aim at a post. Full power flies but sprays.
6. **Keeper:** the keeper narrows the angle, dives, catches or parries, then rolls the ball back out. Change the keeper difficulty in Settings.
7. **Goal:** the ball fully crossing the goal line triggers slow motion, GOOOL!, confetti, the crowd, an airplane celebration on a close camera, and a scoreboard update, then a kick-off from the centre. Putting it in the far (+X) goal counts as an own goal.
8. **Full time:** after 2:30 you get the long whistle and a results screen with best-score persistence. PLAY AGAIN restarts.
9. **Robustness:** switch tabs and the game pauses. Resize the window and the canvas and HUD adapt. On a phone in portrait you get a behind-the-attacker camera and touch controls.

Automated checks:

```bash
npx playwright test                           # smoke (desktop + mobile), pause/resume, keyboard bot playtest
npm run inspect:canvas -- --manifest artifacts/evidence.json --url http://127.0.0.1:5188
node tools/qa/touchcheck.mjs                  # dribble touches: possession %, misses, foot-to-ball at contact, rhythm (dev server running)
node tools/qa/replaycheck.mjs <dir>           # scripted goal → replay screenshots with segment / speed-ramp log
node tools/qa/motion.mjs <dir> [name]         # close-up animation frame sequences (jog-dribble, shot, tackle, ...)
node tools/qa/aimatch.mjs [easy|normal|hard] [n]  # full AI-vs-AI matches: shots, passes, tackles, steals, goals, possession, AI tricks
node tools/qa/trickcheck.mjs                  # rainbow height, nutmeg through the legs, pending awards, forced fail
node tools/qa/trickmotion.mjs <dir>           # every trick as a close-up frame row
node tools/qa/cpuprofile.mjs                  # CPU ms per 60 Hz frame during an AI-vs-AI match (preview + ?qa)
node tools/qa/bench.mjs [low|medium|high]     # runs the in-game ?bench headless (wall-clock fps is only meaningful on a real GPU)
```

## Architecture

```
src/
  main.js                     boot: platform → physics + character load in parallel → Game
  config.js                   every tuning constant (court, ball, player, dribble, kick, keeper, camera, quality, teams)
  core/        Loop, Renderer (resize, DPR cap), Input (keyboard/mouse/touch → intents), Events, seeded rng
  physics/     PhysicsWorld — Rapier world, fixed 120 Hz step, collision groups, contact events
  ai/          TeamAI — role assignment + per-step steering for outfield players
  skills/      Tricks — trick definitions, input mapping, risk model
  entities/    Ball (independent rigid body: rolling resistance, drag, Magnus spin)
               Footballer (character + kinematic capsule + interpolation)
               PlayerController (momentum movement, touch dribbling, charged shots/passes)
               KeeperAI (finite-state machine: set / dive / down / hold / throw / beaten)
  animation/   CharacterLibrary (load, merge, kit regions, stride measurement)
               AnimationController (phase-synced locomotion blend + overlay + one-shot layers)
               FootballClips (authored skeletal clips), KitMaterial (kit shader), Hair
  world/       Court (surface, boards, cage, goals, colliders), Neighborhood, Crowd, Environment, ProceduralTextures
  systems/     CameraRig, AudioSystem (synthesised SFX + loops + batucada), Vfx, PostFX (bloom), Replay, Indicators
  ui/          Hud, Menus
  platform/    CrazyGames SDK wrapper, Storage
  game/        Game.js orchestration (phases, update order, feedback, test hooks); MatchState (ball owner, pass targets, lane queries)
```

Fixed-step update order: input intents → team AI (roles, intents) → every outfield controller → keepers → body separation → ball forces → Rapier step → contact events → goal check. Rendering interpolates physics poses, so motion is smooth at any refresh rate.

## Implemented (Phase 3)

- **Nine tricks** (`src/skills/Tricks.js`), each with:
  - its own authored skeletal clip in left and right versions, mirrored automatically (`FootballClips.js`);
  - a scripted body path: speed, turn, sideways travel, and a full-body spin for the roulette;
  - a physical ball script: holds the ball on a line, then plays it with an impulse;
  - a duration, a key moment where success or failure is decided, and a risk model.
- **Defender reactions:** beaten players are wrong-footed and cannot tackle or control the ball. A nutmeg or rainbow lets the ball, and the attacker, slip through the victim.
- **Pending awards:** a rainbow or nutmeg only scores once you get past with the ball or win it back.
- **Combo multiplier** up to x5, a combo badge in the HUD, trick, COMBO and STYLE BONUS popups, and a rising combo chime, trick whoosh and fail thud.
- **AI attackers** perform tricks under pressure. A keeper buys a fake shot near goal.
- **Full-time stats:** tricks landed, nutmegs, best combo.

## Implemented (Phase 2)

- **3v3 match**: two teams of three outfield players plus keepers, 3:00 timer, kick-off by the conceding team, scorer celebration, full-time stats.
- **Contested possession**: one ball owner at a time (`MatchState`); opponents can take the ball between dribble touches or by tackling; passes can be intercepted; bodies block shots physically.
- **Passing**: direction-aware teammate selection (alignment, lane openness, space, progress), receiver-led passes weighted by distance, AI receivers attack the ball.
- **Tackling**: authored poke-tackle clip with a contact frame, lunge that tracks the ball, success from reach/angle/difficulty, stagger reaction (`Hit_Chest`) for the victim.
- **Team switching**: Q (nearest to ball), automatic switch on gaining possession or receiving, controlled-player ring and pass-target pulse, HUD name/number.
- **Team AI** (`src/ai/TeamAI.js`, finite-state roles): carry (shoot / pass when pressed / dribble around defenders), support runs, receive, chase loose balls, press goal-side, mark goal-side in the lane, cover; teammate spacing; three difficulty levels.
- **Keepers**: 1-v-1 rush and smother, distribution to the most open teammate.

## Implemented (Phase 1)

- A detailed Brazilian street court: worn painted concrete with cracks and repairs, ad kickboards, a chain-link cage, recessed street goals with nets, floodlights, a street of colourful stacked houses with shops and water tanks, graffiti murals, power lines, palms, a favela hillside, animated spectators and a rooftop crowd, and a warm afternoon sky and lighting.
- Rigged, skinned footballers with per-team kits, numbers, skin tones and hairstyles. Locomotion blends idle/walk/jog/sprint with foot-synchronised, speed-matched playback; authored shot, pass, keeper and celebration clips.
- An independent physical ball: Rapier rigid body with CCD, custom rolling resistance, air drag, Magnus curve, bounces off boards, fence, posts and nets.
- Touch-based dribbling: stride-synced touches from the swinging foot toward the stick direction, speed- and turn-dependent error, possession loss, cushioned first touch and a sole trap.
- Charged shooting and passing timed to the kick contact frame; accuracy depends on power, speed and turning; aim toward the posts.
- A goalkeeper AI with difficulty levels.
- Goal detection; the goal sequence (stop, slow-mo, banner, confetti, crowd, celebration, scoreboard, restart from the centre); match timer, countdown, full time and results.
- Style points with goal bonuses and floating popups.
- An elevated diagonal follow camera (ball framing, attack bias, speed zoom, shot tracking, goal cam, shake, FOV punch, building-safe bounds) and a portrait mobile camera.
- Synthesised audio: kicks, touches, bounces, fence rattle, post clang, net, footsteps, whistle, crowd bed, cheers and ooh, distant traffic, UI. Volume groups, mute, gesture unlock, pause.
- Menus, HUD, pause, settings, results, touch controls, focus-loss pause, WebGL context-loss handling, CrazyGames lifecycle hooks.

## Planned (post-release)

- The New York, London, Tokyo and Barcelona courts.
- Verified CrazyGames submission (QA tool run), and frame timing on low-end devices using `?bench`.
