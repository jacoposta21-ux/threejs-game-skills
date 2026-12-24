import { describe, it, expect } from 'vitest';
import { ARTWORKS } from '../../src/art/ArtworkDB';
import { artStatus, canvasFull, canvasTints, completedCount, fidelityOf, isComplete, MAX_TUBES, MAX_TUBES_SMALL, nextArtwork, recordCanvas, restoredPercent, tubesFor, unlockedCount, unlockedPigments, type ArtProgress } from '../../src/art/Progression';
import { PIGMENT_COUNT } from '../../src/colors/Pigments';

const fresh = (): ArtProgress => ({ groups: {}, jars: {}, current: 0, started: '2026-01-01' });
function finish(all: Record<string, ArtProgress>, i: number, acc = 96): void {
  const a = ARTWORKS[i];
  const p = fresh();
  a.groups.forEach((_g, g) => (p.groups[g] = acc));
  all[a.id] = p;
}

describe('museum progression', () => {
  it('introduces pigments gradually and reaches the full palette', () => {
    expect(unlockedCount(0)).toBe(6);
    for (let i = 1; i < ARTWORKS.length; i++) expect(unlockedCount(i)).toBeGreaterThanOrEqual(unlockedCount(i - 1));
    expect(unlockedCount(ARTWORKS.length - 1)).toBe(PIGMENT_COUNT);
  });

  it('opens two works at a time and unlocks more as works are restored', () => {
    const all: Record<string, ArtProgress> = {};
    expect(artStatus(ARTWORKS[0], ARTWORKS, all)).toBe('available');
    expect(artStatus(ARTWORKS[1], ARTWORKS, all)).toBe('available');
    expect(artStatus(ARTWORKS[2], ARTWORKS, all)).toBe('locked');
    finish(all, 0);
    expect(artStatus(ARTWORKS[0], ARTWORKS, all)).toBe('completed');
    expect(artStatus(ARTWORKS[2], ARTWORKS, all)).toBe('available');
    expect(completedCount(ARTWORKS, all)).toBe(1);
    // Fidelity plays no part: a work finished at 3% similarity opens the next one just the same.
    finish(all, 1, 3);
    expect(artStatus(ARTWORKS[1], ARTWORKS, all)).toBe('completed');
    expect(artStatus(ARTWORKS[3], ARTWORKS, all)).toBe('available');
    expect(unlockedPigments(ARTWORKS, all).length).toBe(unlockedCount(3));
  });

  it('reports partial restoration by area and resumes the work in progress', () => {
    const all: Record<string, ArtProgress> = {};
    const a = ARTWORKS[1];
    const p = fresh();
    p.groups[0] = 97;
    all[a.id] = p;
    const pct = restoredPercent(a, p);
    expect(pct).toBeGreaterThan(0);
    expect(pct).toBeLessThan(100);
    expect(isComplete(a, p)).toBe(false);
    expect(artStatus(a, ARTWORKS, all)).toBe('in-progress');
    expect(nextArtwork(ARTWORKS, all, '')?.id).toBe(a.id);
    // A jar left half-mixed also counts as "in progress".
    const b = ARTWORKS[0];
    all[b.id] = { ...fresh(), jars: { '1': [1, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] } };
    expect(artStatus(b, ARTWORKS, all)).toBe('in-progress');
    expect(nextArtwork(ARTWORKS, all, b.id)?.id).toBe(b.id);
    a.groups.forEach((_g, g) => (p.groups[g] = 100));
    expect(restoredPercent(a, p)).toBe(100);
  });
});

describe('the canvas', () => {
  const a = ARTWORKS[0];
  const all = (hex: string) => Object.fromEntries(a.groups.map((_g, i) => [String(i), hex]));

  it('is complete when every region has paint, whatever the colours', () => {
    const p = fresh();
    const tints: Record<string, string> = {};
    a.groups.forEach((_g, i) => {
      expect(isComplete(a, p)).toBe(false);
      tints[String(i)] = '#FF00FF';
      expect(recordCanvas(a, p, tints)).toBe(i === a.groups.length - 1);
    });
    expect(p.completed).toBeTruthy();
    expect(fidelityOf(a, tints).total).toBeLessThan(60);
    // Repainting is not a second completion.
    expect(recordCanvas(a, p, all('#00FF00'))).toBe(false);
  });

  it('follows undo while unfinished, and stays finished once finished', () => {
    const p = fresh();
    recordCanvas(a, p, { '0': '#112233', '1': '#445566' });
    recordCanvas(a, p, { '0': '#112233' });
    expect(Object.keys(p.groups)).toEqual(['0']);
    recordCanvas(a, p, all('#112233'));
    recordCanvas(a, p, { '0': '#112233' }); // a new version is under way
    expect(isComplete(a, p)).toBe(true);
    expect(canvasFull(a, canvasTints(a, p))).toBe(false);
  });

  it('shows work from the earlier version in its original colours', () => {
    const p = fresh();
    p.groups['0'] = 95;
    expect(canvasTints(a, p)).toEqual({ '0': a.groups[0].original });
    expect(fidelityOf(a, Object.fromEntries(a.groups.map((g, i) => [String(i), g.original]))).total).toBeCloseTo(100, 5);
  });

  it('sets out every pigment of the work, and never more tubes than fit', () => {
    const done: Record<string, ArtProgress> = {};
    ARTWORKS.forEach((w, i) => {
      const t = tubesFor(w, ARTWORKS, done);
      expect(t.length).toBeLessThanOrEqual(MAX_TUBES);
      const small = tubesFor(w, ARTWORKS, done, MAX_TUBES_SMALL);
      expect(small.length).toBeLessThanOrEqual(MAX_TUBES_SMALL);
      for (const pg of w.pigments) {
        expect(t, w.id).toContain(pg);
        expect(small, w.id).toContain(pg);
      }
      finish(done, i);
    });
  });
});
