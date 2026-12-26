import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { PNG } from 'pngjs';
import { artworkById, ARTWORKS, HALLS, recipeUnits } from '../../src/art/ArtworkDB';
import { JAR_CAPACITY, MAX_RECIPE_UNITS } from '../../src/art/ArtworkTypes';
import { unlockedCount } from '../../src/art/Progression';
import { PIGMENT_UNLOCK_ORDER } from '../../src/colors/Pigments';
import { mixPigments } from '../../src/colors/PigmentMixer';
import { accuracy } from '../../src/colors/ColorAccuracy';
import { hexToRgb, rgbToLab } from '../../src/colors/ColorMath';
import { paletteHint } from '../../src/colors/PaletteHint';

const ART = resolve(__dirname, '../../public/art');

/** Width/height from a WebP header (lossy VP8, lossless VP8L or extended VP8X). */
function webpSize(buf: Buffer): [number, number] {
  expect(buf.toString('ascii', 0, 4)).toBe('RIFF');
  expect(buf.toString('ascii', 8, 12)).toBe('WEBP');
  const kind = buf.toString('ascii', 12, 16);
  if (kind === 'VP8X') return [1 + buf.readUIntLE(24, 3), 1 + buf.readUIntLE(27, 3)];
  if (kind === 'VP8L') {
    const b = buf.readUInt32LE(21);
    return [1 + (b & 0x3fff), 1 + ((b >> 14) & 0x3fff)];
  }
  if (kind === 'VP8 ') return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff];
  throw new Error('unknown webp chunk ' + kind);
}

describe('artwork catalogue', () => {
  it('has at least 50 real works with complete, licensed metadata', () => {
    expect(ARTWORKS.length).toBeGreaterThanOrEqual(50);
    const ids = new Set<string>();
    ARTWORKS.forEach((a, i) => {
      expect(a.order).toBe(i);
      expect(ids.has(a.id)).toBe(false);
      ids.add(a.id);
      for (const k of ['title', 'artist', 'year', 'movement', 'technique', 'museum', 'description'] as const) expect(a[k].length, `${a.id}.${k}`).toBeGreaterThan(1);
      expect(HALLS).toContain(a.hall);
      expect(a.credit.source).toBe('Wikimedia Commons');
      expect(a.credit.url).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
      expect(a.credit.license).toBe('Public domain');
      expect(a.credit.licenseTemplates.length).toBeGreaterThan(0);
    });
    for (const h of HALLS) expect(ARTWORKS.some((a) => a.hall === h), h).toBe(true);
  });

  it('starts gently and grows in colour count', () => {
    expect(ARTWORKS[0].id).toBe('sunflowers');
    expect(ARTWORKS[0].groups.length).toBeLessThanOrEqual(5);
    // Large flat areas, dull to paint: kept for the last part of the campaign.
    expect(artworkById('fine-wind')!.order).toBeGreaterThanOrEqual(40);
    const early = ARTWORKS.slice(0, 5).reduce((s, a) => s + a.groups.length, 0) / 5;
    const late = ARTWORKS.slice(-10).reduce((s, a) => s + a.groups.length, 0) / 10;
    expect(late).toBeGreaterThan(early + 4);
  });
});

describe('every target colour is reachable', () => {
  for (const a of ARTWORKS) {
    it(a.id, () => {
      const kit = PIGMENT_UNLOCK_ORDER.slice(0, unlockedCount(a.order));
      for (const p of a.pigments) expect(kit).toContain(p);
      a.groups.forEach((g, gi) => {
        const units = recipeUnits(g.recipe);
        const total = units.reduce((s, x) => s + x, 0);
        expect(total).toBeGreaterThan(0);
        expect(total).toBeLessThanOrEqual(MAX_RECIPE_UNITS);
        expect(total).toBeLessThanOrEqual(JAR_CAPACITY);
        units.forEach((u, p) => {
          expect(Number.isInteger(u)).toBe(true);
          if (u > 0) expect(a.pigments, `${a.id} group ${gi} uses pigment ${p}`).toContain(p);
        });
        // The stored target is exactly the recipe's mix …
        const mix = mixPigments(units);
        // (display hex is 8-bit quantised: allow ΔE < 1, invisible)
        expect(accuracy(mix.lab, rgbToLab(hexToRgb(g.target)))).toBeGreaterThan(99);
        // … close to the painting's own colour, for those who want to match it …
        const original = rgbToLab(hexToRgb(g.original));
        // (whole parts of the work's own pigments: the hardest colours land just under 90%)
        expect(accuracy(mix.lab, original)).toBeGreaterThan(88);
        // … and the hint for an empty palette names exactly that recipe.
        const hint = paletteHint(null, units, original, a.pigments);
        expect(units[hint.pigment!]).toBe(Math.max(...units));
      });
    });
  }
});

describe('masks match their images', () => {
  for (const a of ARTWORKS) {
    it(a.id, () => {
      const dir = resolve(ART, a.id);
      for (const f of ['image.webp', 'thumb.webp', 'labels.png']) expect(existsSync(resolve(dir, f)), f).toBe(true);
      const [iw, ih] = webpSize(readFileSync(resolve(dir, 'image.webp')));
      expect([iw, ih]).toEqual([a.width, a.height]);
      const [tw, th] = webpSize(readFileSync(resolve(dir, 'thumb.webp')));
      expect(Math.abs(tw / th - iw / ih)).toBeLessThan(0.02);
      expect(statSync(resolve(dir, 'image.webp')).size).toBeLessThan(1_200_000);
      const png = PNG.sync.read(readFileSync(resolve(dir, 'labels.png')));
      expect([png.width, png.height]).toEqual([a.width, a.height]);
      const counts = new Array(a.groups.length).fill(0);
      const ch = png.data.length / (png.width * png.height);
      let bad = 0;
      for (let i = 0; i < png.data.length; i += ch) {
        const v = png.data[i];
        const g = v / a.labelScale;
        if (v % a.labelScale !== 0 || g >= a.groups.length) bad++;
        else counts[g]++;
      }
      expect(bad).toBe(0);
      const n = png.width * png.height;
      counts.forEach((c, g) => {
        // Every group exists and no group is microscopic.
        expect(c / n, `group ${g}`).toBeGreaterThan(0.001);
        expect(Math.abs(c / n - a.groups[g].area)).toBeLessThan(0.01);
      });
    });
  }
});
