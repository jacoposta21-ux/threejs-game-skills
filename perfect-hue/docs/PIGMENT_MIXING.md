# Pigment mixing

Perfect Hue mixes paint the way paint behaves, not the way light behaves. Red + yellow
gives orange, yellow + blue gives green, red + blue gives a muted violet, and adding a third
primary pulls a mix toward brown. Averaging RGB values would turn yellow + blue into grey,
so the game never averages colours.

## What a tube stores

A tube stores **how much of each base pigment it contains**, never a colour:

```
composition = [red, yellow, blue, white, black]   // integer micro-units
```

* One visible unit is `UNIT = 720 720` micro-units (divisible by every n ≤ 16, so splitting
  a unit between up to 16 tubes or into thirds, fifths, sevenths… never needs rounding).
* Pouring one unit from a tube moves a slice of each pigment proportional to its share.
  The slice is apportioned with the largest-remainder method so the moved amounts are
  integers that sum to exactly one unit. **Total volume and every pigment total are
  conserved exactly**, forever — there is no floating-point drift to exploit.
* Undo stores the exact integers that moved and puts them back bit-for-bit.

The colour you see is always recomputed from the full composition, so pouring a mix into
another mix gives the same result as mixing the base pigments directly.

## From composition to colour (single-constant Kubelka–Munk)

`src/colors/Spectral.ts`, `Pigments.ts`, `PigmentMixer.ts`

1. Each pigment has a reflectance curve `R(λ)` sampled at 31 bands from 400–700 nm and a
   *tinting strength* (white and blue are strong, red and black are weaker). Curves are
   analytic (sigmoids and Gaussians) tuned so the pure pigments and their common mixes look
   like artist paints.
2. Each curve becomes an absorption/scattering ratio `K/S = (1 − R)² / 2R`.
3. A mixture's `K/S` is the concentration-weighted sum of pigment `K/S` values, where each
   weight is the pigment's volume fraction × its tinting strength.
4. The mixture's reflectance is `R = 1 + K/S − √((K/S)² + 2·K/S)`.
5. Reflectance × D65 illuminant × CIE 1931 colour-matching functions (Wyman analytic fit)
   gives XYZ → linear sRGB → sRGB for display, and CIELAB for scoring.

Results are memoised by composition (`mixCached`).

Reference mixes produced by the current tuning:

| Recipe          | Result        |
| --------------- | ------------- |
| red + yellow    | `#F55C34` orange |
| yellow + blue   | `#00A259` green  |
| red + blue      | `#503B5E` violet |
| red + yellow + blue | `#695D48` muted brown |
| red + white     | pink tint |
| red + black     | dark shade |

### Why not Mixbox?

Mixbox gives excellent results but is licensed CC BY-NC (non-commercial). A CrazyGames
release is commercial, so the game ships its own Kubelka–Munk model instead. The interface
(`mixPigments(fractions) → { rgb, lab }`) is small enough that a licensed Mixbox could be
swapped in without touching gameplay.

## Accuracy and stars

`src/colors/ColorAccuracy.ts`

* Distance is CIEDE2000 (`deltaE2000`) between the target's Lab (computed from its exact
  recipe, not from a rounded hex value) and the tube's Lab.
* Accuracy is a smooth falloff: `100·e^(−ΔE/100)` up to ΔE 10, then a steeper tail. ΔE 1
  (barely visible) ≈ 99 %.
* Stars: ≥ 95 % ★, ≥ 98 % ★★, ≥ 99.9 % ★★★. A level's score is its **weakest** target.
* A target only counts when it holds exactly the required volume **and** reaches the
  level's minimum accuracy (95 %, raised to 97–98 % in the precision chapters).

## Colour collection

`src/colors/ColorCollection.ts`, `ColorNaming.ts`

Every new mixture is compared with the collection; anything closer than ΔE₀₀ 7 to an
existing entry is the same colour, so the collection clusters perceptually instead of
filling with near-duplicates. New entries get a name from an LCh hue/lightness/chroma table
("Dusty Azure", "Dark Sienna"), one of nine categories (primary, secondary, warm, cool,
pastel, earth tones, neutral, dark, rare combinations), the recipe as fractions, hex, date and source mode.
