# Jesus Simulator — store listing draft (CrazyGames)

Draft text for the submission form. Check every field against the live CrazyGames submission form and guidelines before submitting; they could not be read from the development environment.

## Title
Jesus Simulator

## Short description (one line)
A funny, blocky open world in old Galilee: work miracles, help villagers, ride chariots and run from the Romans!

## Description
Welcome to Galilee! In **Jesus Simulator**, the holy open world experience, you play the carpenter's son from Nazareth on a sunny, blocky adventure full of miracles, missions and very grumpy Romans.

**Discover your miracles.** Explore landmarks to unlock six gifts:
- **Divine Push**: send fruit, pots and chickens flying.
- **Multiplication**: drown the market in bread and fish.
- **Water to Wine**: turn the town well red and start a party.
- **Walk on Water**: stride across the Sea of Galilee.
- **Healing Touch**: cure sore knees and twisted ankles.
- **Holy Levitation**: lift villagers into the air while they yell "PUT ME DOWN!"

**Explore an open world.** Roam Nazareth, the farms and Goat Hill, the fishers' hamlet, the Roman fort, the palm oasis, the caravan camp and the desert.

**Ride anything.** Hop on a donkey, a horse, a camel, a cart or a Roman chariot. Then set a lap record at the Little Circus.

**Take on missions.** Play The Wedding Wine, Fishers of Men, The Wandering Donkey, Bread for the Caravan, The Centurion's Servant and more.

**Gather followers.** Recruit followers who walk with you, earn Faith and spend it on Blessings that upgrade your miracles.

**Watch out for the legion!** Cause too much chaos and Roman Attention rises. Outrun patrols, hide from their line of sight, or get arrested and marched to the checkpoint.

Your progress is saved automatically. Every region has its own music.

## Controls
- **WASD**: move
- **Mouse**: look around (click the game to capture the mouse). The arrow keys also turn the camera.
- **Shift**: sprint
- **Space**: jump (hold to jump higher)
- **1–6**: select a miracle
- **Left click or Q**: cast the miracle (hold for Levitation and Multiplication)
- **Right click**: aim view
- **Mouse wheel**: camera distance
- **E**: talk / interact
- **F**: get on or off a ride
- **G**: followers wait / follow
- **M**: map
- **P**: pause menu
- **X**: leave a conversation

On phones and tablets:
- **Left thumb**: joystick (push past the ring to run)
- **Drag**: look around · pinch to zoom
- **Gold button**: use the miracle · **arrow**: jump · **speech**: talk · **horse**: ride
- **Tap the hotbar** to pick a miracle

While riding:
- **W / S**: speed up / slow down and reverse
- **A / D**: steer
- **Shift**: gallop
- **Space**: hop

## Category
- **Primary:** Adventure
- **Alternative:** Casual

## Tags
Open World, 3D, Funny, Sandbox, Adventure, Simulator, Blocky, Physics, Horse, Ragdoll, Exploration, Missions.

Pick whichever of these the form's tag list offers.

## Technical notes for the form
- **Platform:** desktop (keyboard and mouse) and mobile/tablet (touch controls: joystick, drag to look, action buttons). Landscape is recommended on phones; portrait works too.
- **Multiplayer:** no (single-player; the menu shows multiplayer as "coming soon").
- **Engine:** Three.js (WebGL) and Rapier physics, built with Vite.
- **SDK:** the game includes an adapter for the CrazyGames SDK v3. It handles loading events, gameplay start/stop, happytime, mute, data saving, and midgame and rewarded ads, but has not been tested against the live SDK. Test it with `?crazygames=1` and the CrazyGames QA tool before submitting.

## Media
- **Covers:**
  - Landscape 1920×1080
  - Portrait 800×1200 (2:3)
  - Square 800×800 (1:1)
- **Trailers (H.264 MP4, ~22 s, 30 fps, no audio):**
  - Landscape 1920×1080
  - Portrait 1080×1620 (2:3)
- These files are generated outside git, in `artifacts/store/` and the trailer output folder.
