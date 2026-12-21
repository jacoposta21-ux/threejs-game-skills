import { describe, expect, it } from 'vitest';
import { SaveManager, SAVE_KEY, SAVE_VERSION, defaultSave, sanitize } from '../../src/services/SaveManager';

class MemStorage implements Storage {
  map = new Map<string, string>();
  get length() { return this.map.size; }
  clear() { this.map.clear(); }
  getItem(k: string) { return this.map.has(k) ? this.map.get(k)! : null; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  removeItem(k: string) { this.map.delete(k); }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
}

describe('save system v4', () => {
  it('round-trips restoration progress, jars, creations and settings', () => {
    const st = new MemStorage();
    const a = new SaveManager(null, st);
    a.data.restoration['starry-night'] = { groups: { '0': 97.5, '3': 99.2 }, jars: { '1': [2, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, current: 1, started: '2026-12-01T00:00:00.000Z' };
    a.data.lastArt = 'starry-night';
    a.data.creations.push({ id: 'c-1', art: 'great-wave', name: 'Sunset wave', tints: { '2': '#C8553D' }, date: '2026-12-02T00:00:00.000Z' });
    a.data.settings.music = 0.1;
    a.data.settings.livePreview = false;
    a.save(true);
    const b = new SaveManager(null, st);
    expect(b.data.version).toBe(SAVE_VERSION);
    expect(b.data.restoration['starry-night']).toEqual(a.data.restoration['starry-night']);
    expect(b.data.lastArt).toBe('starry-night');
    expect(b.data.creations).toEqual(a.data.creations);
    expect(b.data.settings.music).toBe(0.1);
    expect(b.data.settings.livePreview).toBe(false);
  });

  it('survives corrupt JSON and keeps a backup', () => {
    const st = new MemStorage();
    st.setItem(SAVE_KEY, '{"restoration": {"x": 4');
    const m = new SaveManager(null, st);
    expect(m.corrupted).toBe(true);
    expect(m.data).toEqual(defaultSave());
    expect(st.getItem(SAVE_KEY + '.corrupt')).toContain('restoration');
  });

  it('sanitises hostile or partial values', () => {
    const d = sanitize({
      version: 4,
      restoration: { 'bad id!': { groups: { 0: 99 } }, ok: { groups: { '0': 140, x: 3, '1': 'no' }, jars: { '2': [99, -4, 'a'], '3': 'junk' }, current: 1e9 } },
      creations: [{ art: 'NOT VALID' }, { art: 'ok', tints: { '1': '#a1b2c3', '2': 'red' }, name: 7 }],
      settings: { sfx: 'loud', music: 7, quality: 'ultra', reducedMotion: 'yes' },
      lastArt: '../../etc',
    });
    expect(Object.keys(d.restoration)).toEqual(['ok']);
    expect(d.restoration.ok.groups).toEqual({ '0': 100, '1': 0 });
    expect(d.restoration.ok.jars['2'].slice(0, 3)).toEqual([64, 0, 0]);
    expect(d.restoration.ok.jars['3']).toBeUndefined();
    expect(d.restoration.ok.current).toBe(63);
    expect(d.creations).toHaveLength(1);
    expect(d.creations[0].tints).toEqual({ '1': '#A1B2C3' });
    expect(d.creations[0].name).toBe('Untitled');
    expect(d.settings.sfx).toBe(defaultSave().settings.sfx);
    expect(d.settings.music).toBe(1);
    expect(d.settings.quality).toBe('auto');
    expect(d.settings.reducedMotion).toBe(false);
    expect(d.lastArt).toBe('');
    expect(sanitize(null)).toEqual(defaultSave());
    expect(sanitize([1, 2])).toEqual(defaultSave());
  });

  it('loads saves from the earlier colour-puzzle versions without errors, keeping settings', () => {
    for (const version of [1, 2, 3]) {
      const old = {
        version,
        campaign: { unlocked: 140, levels: { '1': { stars: 3, accuracy: 99.95 } } },
        collection: [{ hex: '#3A8F5C' }],
        world: { progress: { lemon: 2 } },
        settings: { sfx: 0.3, music: 0.1, reducedMotion: true, highContrast: true, quality: 'low', appearance: 'dark' },
      };
      const st = new MemStorage();
      st.setItem(SAVE_KEY, JSON.stringify(old));
      const m = new SaveManager(null, st);
      expect(m.corrupted).toBe(false);
      expect(m.data.version).toBe(SAVE_VERSION);
      expect(m.data.restoration).toEqual({});
      expect(m.data.settings.sfx).toBe(0.3);
      expect(m.data.settings.reducedMotion).toBe(true);
      expect(m.data.settings.quality).toBe('low');
      expect(m.data.settings.appearance).toBe('dark');
      expect(m.data.settings.livePreview).toBe(true);
    }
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
    expect(m.data).toEqual(defaultSave());
    expect(() => m.save(true)).not.toThrow();
  });
});
