import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PNG } from 'pngjs';
import { ARTWORKS, artworkById } from '../../src/art/ArtworkDB';
import { buildZones, fullTints, packTints, tintAt, zoneCount, zoneProgress } from '../../src/art/Zones';
import { canvasTints, fidelityOf, recordCanvas } from '../../src/art/Progression';
import { sanitize, SAVE_VERSION, type CatalogInfo } from '../../src/services/SaveManager';
import { GRID_H, GRID_W, PAINT, WOOD } from '../../src/paint/paletteMask';

const CAT: CatalogInfo = {
  groups: Object.fromEntries(ARTWORKS.map((a) => [a.id, a.groups.length])),
  jarCapacity: 16,
  zones: Object.fromEntries(ARTWORKS.map((a) => [a.id, a.groups.map((g) => g.zones?.length ?? 1)])),
};

describe('zones of the paintings', () => {
  it.each(ARTWORKS.map((a) => [a.id, a] as const))('%s: connected zones cover the whole mask and match the catalogue', (_id, a) => {
    const p = PNG.sync.read(readFileSync(resolve(__dirname, `../../public/art/${a.id}/labels.png`))), n = p.width * p.height, ch = p.data.length / n;
    const labels = Uint8Array.from({ length: n }, (_x, i) => p.data[i * ch] / a.labelScale);
    const { ids, zones } = buildZones(labels, p.width, p.height, a.groups.length);
    expect(zones.length).toBeLessThanOrEqual(255);
    expect(zones.length).toBe(a.groups.reduce((s, _g, g) => s + zoneCount(a, g), 0));
    // Every pixel is in one zone, and the zone belongs to the pixel's own colour group.
    const count = new Array<number>(zones.length).fill(0);
    let wrong = 0;
    for (let i = 0; i < n; i++) {
      const z = zones[ids[i]];
      if (!z || z.g !== labels[i]) wrong++;
      count[ids[i]]++;
    }
    expect(wrong).toBe(0);
    zones.forEach((z, i) => {
      expect(count[i]).toBe(z.n);
      expect(a.groups[z.g].zones![z.k]).toBeCloseTo(z.n / n, 4);
    });
  });

  const a = artworkById('starry-night')!, g = a.groups.findIndex((_x, i) => zoneCount(a, i) > 1);

  it('a group colour covers its zones, and one zone can differ', () => {
    const t = { [g]: '#112233', [`${g}.1`]: '#445566' };
    expect(tintAt(t, g, 0)).toBe('#112233');
    expect(tintAt(t, g, 1)).toBe('#445566');
    expect(packTints(a, (x, k) => (x === g ? (k === 1 ? '#445566' : '#112233') : undefined))).toEqual(Object.fromEntries([...Array(zoneCount(a, g)).keys()].map((k) => [`${g}.${k}`, k === 1 ? '#445566' : '#112233'])));
    expect(packTints(a, (x) => (x === g ? '#112233' : undefined))).toEqual({ [g]: '#112233' });
  });

  it('a work is complete only when every zone has paint, whatever the colour', () => {
    const all = Object.fromEntries(a.groups.map((_x, i) => [String(i), '#FF00FF'])), some = { ...all };
    delete some[g];
    some[`${g}.0`] = '#FF00FF';
    expect(zoneProgress(a, some).left).toBe(zoneCount(a, g) - 1);
    expect(zoneProgress(a, all)).toMatchObject({ share: 1, left: 0 });
    const p = { groups: {}, jars: {}, current: 0, started: '' };
    recordCanvas(a, p, some);
    expect((p as any).completed).toBeUndefined();
    recordCanvas(a, p, all);
    expect((p as any).completed).toBeTruthy();
    expect(fidelityOf(a, all).total).toBeLessThan(60);
    expect(fidelityOf(a, fullTints(a, {})).total).toBeGreaterThan(99);
  });
});

describe('saves with zones', () => {
  const id = 'starry-night', a = artworkById(id)!, g = a.groups.findIndex((_x, i) => zoneCount(a, i) > 1);
  it('keeps zone colours that exist and drops the others', () => {
    const t = { [`${g}.0`]: '#112233', [`${g}.99`]: '#112233', '0.1.2': '#112233', '99.0': '#112233' };
    const d = sanitize({ version: SAVE_VERSION, restoration: { [id]: { groups: {}, jars: {}, tints: t } } }, CAT);
    expect(d.restoration[id].tints).toEqual({ [`${g}.0`]: '#112233' });
  });
  it('a v4 save migrates the same way every time and loses nothing', () => {
    const old = {
      version: 4, lastArt: id,
      restoration: { [id]: { groups: { '0': 96, '1': 99 }, jars: { '2': [1, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, current: 2, started: '2026-01-01T00:00:00.000Z' }, 'fine-wind': { groups: { '0': 95, '1': 97, '2': 99 }, jars: {}, current: 0, started: '2026-01-01T00:00:00.000Z', completed: '2026-01-02T00:00:00.000Z' } },
      creations: [{ id: 'c-1', art: 'fine-wind', name: 'Mine', tints: { '1': '#5533AA' }, date: '2026-01-03T00:00:00.000Z' }],
      settings: { music: 0.2 }, stats: { tutorialSeen: true },
    };
    // A save older than the lineage marks gets a random one: everything else is fixed.
    const run = (x: unknown) => ({ ...sanitize(structuredClone(x), CAT), meta: undefined });
    const one = run(old), two = run(old);
    expect(two).toEqual(one);
    // Migrating what was already migrated changes nothing.
    expect(run(one)).toEqual(one);
    expect(one.restoration[id].groups).toMatchObject({ '0': 96, '1': 99 });
    expect(one.restoration[id].jars['2']).toEqual(old.restoration[id].jars['2']);
    expect(Object.keys(canvasTints(a, one.restoration[id])).sort()).toEqual(['0', '1']);
    expect(one.restoration['fine-wind'].completed).toBeTruthy();
    expect(one.creations[0]).toMatchObject({ name: 'Mine', art: 'fine-wind' });
    expect(one.settings.music).toBe(0.2);
  });
});

describe('the oak palette', () => {
  it('takes paint on wood only: not in the thumb hole, not on the rim, not outside', () => {
    expect(existsSync(resolve(__dirname, '../../public/atelier/props/palette-oak.webp'))).toBe(true);
    let paint = 0, off = 0;
    for (let i = 0; i < PAINT.length; i++) if (PAINT[i]) { paint++; if (!WOOD[i]) off++; }
    expect(off).toBe(0);
    expect(paint / PAINT.length).toBeGreaterThan(0.55);
    const at = (m: Uint8Array, x: number, y: number) => m[Math.round(y) * GRID_W + Math.round(x)];
    // The hole is at the lower left; rows count from the top.
    expect(at(WOOD, 39.5, GRID_H - 26.5)).toBe(0);
    expect(at(PAINT, 108, GRID_H - 68)).toBe(1);
    for (const [x, y] of [[1, 1], [GRID_W - 2, 1], [1, GRID_H - 2], [GRID_W - 2, GRID_H - 2]]) expect(at(WOOD, x, y)).toBe(0);
  });
});
