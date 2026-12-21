# Pigment mixing

Perfect Hue mixes paint the way paint behaves, not the way light behaves. Yellow + red
gives orange, yellow + blue gives green, crimson + blue gives violet, white tints and black
shades. Averaging RGB values would turn yellow + blue into grey,
so the game never averages colours.

## What a tube stores

A tube stores **how much of each pigment it contains**, never a colour:

```
composition = [titaniumWhite, ivoryBlack, cadmiumYellow, vermilion, ultramarine,
               yellowOchre, burntSienna, crimson, prussianBlue, rawUmber, viridian,
               ceruleanBlue, emeraldGreen, violet]          // integer micro-units
```

The fourteen pigments are named after familiar artists' paints, but their reflectance
curves are hand-built approximations chosen to behave plausibly in mixtures; they are not
measured data and make no claim about historical pigment chemistry.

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

## Accuracy

`src/colors/ColorAccuracy.ts`

* Distance is CIEDE2000 (`deltaE2000`) between the target's Lab (computed from its exact
  recipe, not from a rounded hex value) and the jar's Lab. Only proportions matter, not
  the amount in the jar.
* Match % is a smooth falloff: `100·e^(−ΔE/100)` up to ΔE 10, then a steeper tail:
  ΔE 1 ≈ 99 % (*Excellent*), ΔE 5 ≈ 95 % (*Great*), ΔE 10 ≈ 90 % (minimum to restore; the
  first works need 90 %, later ones 91–92 %).

## Reachable targets

A painting's colours are first measured (median colour of each segmented group). The
fitter (`tools/artworks/fit.ts`) then searches integer recipes of at most 12 parts using
only that painting's pigment kit and stores the closest one as the playable target, with
the recipe kept as proof that it can be mixed. Unit tests replay every recipe with real
pours. The finished painting always shows the artist's original pixels, so an approximated
target never changes the final image.
