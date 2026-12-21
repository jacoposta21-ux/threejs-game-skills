import { describe, expect, it } from 'vitest';
import { SaveManager, SAVE_KEY, SAVE_VERSION, defaultSave, sanitize } from '../../src/services/SaveManager';
import { ColorCollection, DISCOVERY_RADIUS } from '../../src/colors/ColorCollection';
import { compFromUnits } from '../../src/core/Liquid';
import { deltaE2000 } from '../../src/colors/ColorMath';

class MemStorage implements Storage {
  map = new Map<string, string>();
  get length() { return this.map.size; }
  clear() { this.map.clear(); }
  getItem(k: string) { return this.map.has(k) ? this.map.get(k)! : null; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  removeItem(k: string) { this.map.delete(k); }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
}

describe('save system', () => {
  it('round-trips data through storage', () => {
    const st = new MemStorage();
    const a = new SaveManager(null, st);
    a.data.campaign.unlocked = 17;
    a.data.campaign.levels['3'] = { stars: 2, accuracy: 98.4 };
    a.data.settings.music = 0.1;
    a.save(true);
    const b = new SaveManager(null, st);
    expect(b.data.campaign.unlocked).toBe(17);
    expect(b.data.campaign.levels['3']).toEqual({ stars: 2, accuracy: 98.4 });
    expect(b.data.settings.music).toBe(0.1);
    expect(b.data.version).toBe(SAVE_VERSION);
  });

  it('survives corrupt JSON and keeps a backup', () => {
    const st = new MemStorage();
    st.setItem(SAVE_KEY, '{"campaign": {"unlocked": 4');
    const m = new SaveManager(null, st);
    expect(m.corrupted).toBe(true);
    expect(m.data).toEqual(defaultSave());
    expect(st.getItem(SAVE_KEY + '.corrupt')).toContain('unlocked');
  });

  it('sanitises hostile or partial values', () => {
    const d = sanitize({
      campaign: { unlocked: 1e12, levels: { '1': { stars: 99, accuracy: -5 }, abc: { stars: 3 } } },
      settings: { sfx: 'loud', music: 7, quality: 'ultra', reducedMotion: 'yes' },
      collection: [{ hex: 'nothex', lab: [1, 2, 3] }, { hex: '#a1b2c3', lab: [50, 1, 2], source: 'evil' }],
      hints: -3,
    });
    expect(d.campaign.unlocked).toBe(100000);
    expect(d.campaign.levels['1']).toEqual({ stars: 3, accuracy: 0 });
    expect(d.campaign.levels['abc']).toBeUndefined();
    expect(d.settings.sfx).toBe(defaultSave().settings.sfx);
    expect(d.settings.music).toBe(1);
    expect(d.settings.quality).toBe('auto');
    expect(d.settings.reducedMotion).toBe(false);
    expect(d.collection).toHaveLength(1);
    expect(d.collection[0].hex).toBe('#A1B2C3');
    expect(d.collection[0].source).toBe('campaign');
    expect(d.hints).toBe(0);
    expect(sanitize(null)).toEqual(defaultSave());
    expect(sanitize([1, 2])).toEqual(defaultSave());
  });

  it('migrates version 1 saves', () => {
    const d = sanitize({ version: 1, campaign: { unlocked: 9, stars: { '1': 3, '2': 1 } } });
    expect(d.version).toBe(SAVE_VERSION);
    expect(d.campaign.unlocked).toBe(9);
    expect(d.campaign.levels['1'].stars).toBe(3);
    expect(d.campaign.levels['2'].stars).toBe(1);
  });

  it('keeps playing when storage throws', () => {
    const st = new MemStorage();
    st.setItem = () => {
      throw new Error('QuotaExceeded');
    };
    st.getItem = () => {
      throw new Error('SecurityError');
    };
    const m = new SaveManager(null, st);
    expect(m.data.campaign.unlocked).toBe(1);
    expect(() => m.save(true)).not.toThrow();
  });
});

describe('color collection', () => {
  it('clusters perceptually close colours and categorises new ones', () => {
    const c = new ColorCollection([]);
    const orange = c.discover(compFromUnits([1, 1, 0, 0, 0]), 'lab');
    expect(orange).not.toBeNull();
    expect(orange!.category).toBeTypeOf('string');
    // Same colour at a different volume is the same colour → not new.
    expect(c.discover(compFromUnits([3, 3, 0, 0, 0]), 'lab')).toBeNull();
    // A near-identical shade is clustered with the existing entry.
    const near = c.discover(compFromUnits([20, 21, 0, 0, 0]), 'lab');
    if (near) expect(deltaE2000(near.lab, orange!.lab)).toBeGreaterThanOrEqual(DISCOVERY_RADIUS - 0.1);
    // Clearly different colour is new.
    const green = c.discover(compFromUnits([0, 1, 1, 0, 0]), 'lab');
    expect(green).not.toBeNull();
    expect(green!.hex).toMatch(/^#[0-9A-F]{6}$/);
    expect(green!.recipe.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 2);
    expect(c.all.length).toBeGreaterThanOrEqual(2);
  });
});
