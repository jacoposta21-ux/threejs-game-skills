import { describe, expect, it } from 'vitest';
import { ARTWORKS } from '../../src/art/ArtworkDB';
import { dailyFor, dailyMood, dayAfter, dayKey, pickDaily, type Daily } from '../../src/art/Daily';
import { FRAMES, frameLeft, nextFrame, openFrames } from '../../src/art/Frames';
import { MOODS, moodIdea, moodsOf, moodStats } from '../../src/art/Moods';
import { unlockedCount, unlockedPigments, type ArtProgress } from '../../src/art/Progression';
import { PIGMENTS } from '../../src/colors/Pigments';
import { mixPigments } from '../../src/colors/PigmentMixer';
import { rgbToHex } from '../../src/colors/ColorMath';
import { defaultSave, sanitize } from '../../src/services/SaveManager';

const done = (id: string): ArtProgress => {
  const a = ARTWORKS.find((x) => x.id === id)!;
  return { groups: Object.fromEntries(a.groups.map((_g, i) => [i, 50])), jars: {}, current: 0, started: '2026-01-01' };
};
const catalog = { groups: Object.fromEntries(ARTWORKS.map((a) => [a.id, a.groups.length])), jarCapacity: 16 };
/** A colour the player can mix from the first day (white, black, yellow, blue, red, ochre). */
const mix = (parts: Record<string, number>) => rgbToHex(mixPigments(PIGMENTS.map((p) => parts[p.name] ?? 0)).rgb);
const [W, K, Y, B, R] = ['Titanium White', 'Ivory Black', 'Cadmium Yellow', 'Ultramarine Blue', 'Vermilion'];

describe('painting of the day', () => {
  it('is the same all day, changes tomorrow, and tomorrow keeps its promise', () => {
    let d: Daily | null = null, day = '2026-12-30';
    const seen: string[] = [];
    for (let i = 0; i < 30; i++) {
      const promised: string | undefined = d?.next;
      d = dailyFor(d, day, ARTWORKS, {});
      if (promised) expect(d.art).toBe(promised);
      expect(dailyFor(d, day, ARTWORKS, {})).toBe(d);
      expect(d.next).not.toBe(d.art);
      seen.push(d.art);
      day = dayAfter(day);
    }
    expect(day).toBe('2027-01-29');
    expect(new Set(seen).size).toBeGreaterThan(14);
  });

  it('is a few minutes of work, not one already finished, and never runs out', () => {
    const all: Record<string, ArtProgress> = {};
    for (const a of ARTWORKS) {
      const p = pickDaily('2026-05-04', ARTWORKS, all);
      expect(all[p.id]).toBeUndefined();
      if (ARTWORKS.some((x) => !all[x.id] && x.groups.length <= 9)) expect(p.groups.length).toBeLessThanOrEqual(9);
      all[p.id] = done(p.id);
      void a;
    }
    expect(pickDaily('2026-05-04', ARTWORKS, all)).toBeTruthy();
  });

  it('uses the local calendar', () => {
    expect(dayKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(dayAfter('2028-02-28')).toBe('2028-02-29');
    expect(MOODS).toContain(dailyMood('2026-01-05'));
  });

  it('does not hurry the pigments: a late visiting work leaves the museum pace alone', () => {
    const last = ARTWORKS.at(-1)!;
    expect(unlockedPigments(ARTWORKS, { [last.id]: { ...done(last.id), groups: { 0: 50 } } }).length).toBe(unlockedCount(1));
  });
});

describe('moods', () => {
  const a = ARTWORKS[0];
  const all = (hex: string) => Object.fromEntries(a.groups.map((_g, i) => [String(i), hex]));
  it('every one can be reached on every work with the six pigments of the first day', () => {
    const plain: Record<string, string> = {
      sunset: mix({ [Y]: 2, [R]: 1 }), moonlight: mix({ [B]: 2, [W]: 2 }), pastel: mix({ [W]: 12, [R]: 1 }), carnival: mix({ [Y]: 1 }), midnight: mix({ [K]: 4, [B]: 1 }), onehue: mix({ [R]: 1, [W]: 1 }),
    };
    for (const w of ARTWORKS) {
      for (const [id, hex] of Object.entries(plain)) {
        const t = Object.fromEntries(w.groups.map((_g, i) => [String(i), hex]));
        expect(moodsOf(w, t).map((m) => m.id), `${w.id} ${id} ${JSON.stringify(moodStats(w, t))}`).toContain(id);
      }
      expect(moodsOf(w, Object.fromEntries(w.groups.map((g, i) => [String(i), g.target]))).map((m) => m.id), w.id).toContain('faithful');
    }
  });
  it('a grey painting has no colour mood, and that is fine', () => {
    expect(moodsOf(a, all('#808080')).map((m) => m.id)).toEqual([]);
  });
  it('suggests what has not been found yet', () => {
    const found = MOODS.slice(1).map((m) => m.id);
    for (let i = 0; i < 9; i++) expect(moodIdea(i, found).id).toBe(MOODS[0].id);
    expect(moodIdea(3, MOODS.map((m) => m.id))).toBe(MOODS[3]);
  });
});

describe('frames', () => {
  it('open with days, paintings and moods, the nearest one first', () => {
    const none = { days: 0, paintings: 0, moods: 0 };
    expect(openFrames(none).map((f) => f.id)).toEqual(['oak']);
    const first = { days: 1, paintings: 1, moods: 1 };
    expect(nextFrame(first)?.id).toBe('gilded');
    expect(frameLeft(FRAMES[1], first)).toBe('1 more day of painting');
    expect(openFrames({ days: 7, paintings: 53, moods: 7 }).length).toBe(FRAMES.length);
    expect(nextFrame({ days: 7, paintings: 53, moods: 7 })).toBeNull();
  });
});

describe('saves', () => {
  it('keeps the day, the days painted, moods and frame', () => {
    const s = defaultSave();
    s.daily = { day: '2026-03-01', art: ARTWORKS[4].id, next: ARTWORKS[5].id };
    s.days = ['2026-02-27', '2026-03-01'];
    s.moods = [`${ARTWORKS[0].id}:sunset`];
    s.frame = 'gilded';
    const r = sanitize(JSON.parse(JSON.stringify(s)), catalog);
    expect([r.daily, r.days, r.moods, r.frame]).toEqual([s.daily, s.days, s.moods, s.frame]);
  });
  it('drops what makes no sense, and older saves simply start empty', () => {
    const r = sanitize({ ...defaultSave(), daily: { day: 'soon', art: 'x', next: 3 }, days: ['2026-01-01', '2026-01-01', '2099-01-01', 7, 'a'], moods: ['nope:sunset', `${ARTWORKS[0].id}:joy`, `${ARTWORKS[0].id}:pastel:x`, null, `${ARTWORKS[0].id}:pastel`], frame: 'diamond' }, catalog);
    expect(r.daily).toBeNull();
    expect(r.days).toEqual(['2026-01-01']);
    expect(r.moods).toEqual([`${ARTWORKS[0].id}:pastel`]);
    expect(r.frame).toBe('oak');
    const old = sanitize({ version: 6, restoration: {}, settings: {} }, catalog);
    expect([old.daily, old.days, old.moods, old.frame]).toEqual([null, [], [], 'oak']);
  });
});
