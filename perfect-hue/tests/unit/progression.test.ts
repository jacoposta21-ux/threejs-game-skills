import { describe, it, expect } from 'vitest';
import { ARTWORKS } from '../../src/art/ArtworkDB';
import { artStatus, averageAccuracy, completedCount, gradeFor, isComplete, isMastered, nextArtwork, restoredPercent, unlockedCount, unlockedPigments, type ArtProgress } from '../../src/art/Progression';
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
    expect(artStatus(ARTWORKS[0], ARTWORKS, all)).toBe('restored');
    expect(artStatus(ARTWORKS[2], ARTWORKS, all)).toBe('available');
    expect(completedCount(ARTWORKS, all)).toBe(1);
    finish(all, 1, 99.5);
    expect(artStatus(ARTWORKS[1], ARTWORKS, all)).toBe('mastered');
    expect(isMastered(ARTWORKS[1], all[ARTWORKS[1].id])).toBe(true);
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
    expect(averageAccuracy(a, p)).toBe(100);
  });

  it('grades with the documented thresholds', () => {
    expect(gradeFor(90)).toBe('Good');
    expect(gradeFor(95)).toBe('Great');
    expect(gradeFor(99)).toBe('Excellent');
  });
});
