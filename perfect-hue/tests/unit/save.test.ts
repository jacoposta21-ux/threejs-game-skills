import { describe, expect, it } from 'vitest';
import { SaveManager, SAVE_KEY, SAVE_VERSION, defaultSave, sanitize, chooseSave, type CatalogInfo } from '../../src/services/SaveManager';
import previous from '../fixtures/save-previous-release.json';
import { ARTWORKS } from '../../src/art/ArtworkDB';
import { canvasTints } from '../../src/art/Progression';
import { CrazyGamesService, type CGSdk } from '../../src/services/CrazyGamesService';

const CAT: CatalogInfo = { groups: { 'starry-night': 6, 'great-wave': 6, ok: 4 }, jarCapacity: 16 };
const stripMeta = (d: ReturnType<typeof defaultSave>) => ({ ...d, meta: undefined });

/** A CrazyGames SDK double whose Data Module is a plain map. */
async function cloudService(store: Map<string, string>) {
  const sdk: CGSdk = {
    environment: 'crazygames',
    init: async () => undefined,
    game: { loadingStart() {}, loadingStop() {}, gameplayStart() {}, gameplayStop() {}, happytime() {} },
    ad: { requestAd() {} },
    data: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) },
  };
  const cg = new CrazyGamesService();
  await cg.attach(sdk);
  return cg;
}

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

  it('a save written by the previous release opens with everything in it', () => {
    const st = new MemStorage();
    st.setItem(SAVE_KEY, JSON.stringify(previous));
    const cat = { groups: Object.fromEntries(ARTWORKS.map((a) => [a.id, a.groups.length])), jarCapacity: 16 };
    const d = new SaveManager(null, st, cat).data as unknown as typeof previous & { settings: { marks: boolean } };
    expect(Object.keys(d.restoration).sort()).toEqual(Object.keys(previous.restoration).sort());
    for (const [id, was] of Object.entries(previous.restoration) as [keyof typeof previous.restoration, { tints: Record<string, string> }][]) {
      expect(d.restoration[id].tints).toEqual(was.tints);
      const a = ARTWORKS.find((x) => x.id === id)!;
      expect(Object.values(canvasTints(a, d.restoration[id] as never)).length).toBeGreaterThan(0);
    }
    expect(d.creations).toEqual(previous.creations);
    expect(d.days).toEqual(previous.days);
    expect(d.lastArt).toBe('starry-night');
    // Old settings are kept, the new one starts switched off.
    expect(d.settings).toMatchObject({ ...previous.settings, marks: false });
  });

  it('survives corrupt JSON and keeps a backup', () => {
    const st = new MemStorage();
    st.setItem(SAVE_KEY, '{"restoration": {"x": 4');
    const m = new SaveManager(null, st);
    expect(m.corrupted).toBe(true);
    expect(stripMeta(m.data)).toEqual(stripMeta(defaultSave()));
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
    expect(d.restoration.ok.groups).toEqual({}); // 140 % is not a real score: dropped, not clamped
    expect(d.restoration.ok.jars['2']).toBeUndefined(); // negative / non-numeric amounts: illegal jar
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
    expect(stripMeta(sanitize(null))).toEqual(stripMeta(defaultSave()));
    expect(stripMeta(sanitize([1, 2]))).toEqual(stripMeta(defaultSave()));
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
    expect(stripMeta(m.data)).toEqual(stripMeta(defaultSave()));
    expect(() => m.save(true)).not.toThrow();
  });

  it('validates against the real catalogue (unknown works, groups and impossible jars)', () => {
    const d = sanitize(
      {
        version: 4,
        restoration: {
          'starry-night': { groups: { '2': 97, '6': 99, '40': 99 }, jars: { '1': [20, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], '3': [8, 0, 9, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], '4': [2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], '9': [1] }, current: 7, completed: '2026-01-01' },
          'removed-painting': { groups: { '0': 99 } },
        },
        lastArt: 'removed-painting',
        creations: [{ art: 'great-wave', tints: { '2': '#112233', '30': '#445566' } }, { art: 'removed-painting', tints: {} }],
      },
      CAT,
    );
    expect(Object.keys(d.restoration)).toEqual(['starry-night']);
    const p = d.restoration['starry-night'];
    expect(p.groups).toEqual({ '2': 97 });
    // 20 parts of one pigment and 8+9 = 17 both exceed the 16-part jar: dropped, never clamped.
    expect(Object.keys(p.jars).sort()).toEqual(['4']);
    expect(p.current).toBe(0);
    expect(p.completed).toBeUndefined(); // not every group restored
    expect(d.lastArt).toBe('');
    expect(d.creations).toHaveLength(1);
    expect(d.creations[0].tints).toEqual({ '2': '#112233' });
  });

  it('rejects pigments outside the painting kit, fractional amounts and broken scores, but keeps any similarity', () => {
    const cat = { ...CAT, pigments: { 'starry-night': [0, 1, 3] } };
    const d = sanitize(
      {
        version: 5,
        restoration: {
          'starry-night': {
            groups: { '0': 4.5, '1': 92, '2': 99.5, '3': -5 },
            jars: { '0': [1, 1, 0, 1], '1': [1, 0, 2], '2': [1.5, 1], '4': [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1] },
            reserve: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3],
          },
        },
      },
      cat,
    );
    const p = d.restoration['starry-night'];
    expect(p.groups).toEqual({ '0': 4.5, '1': 92, '2': 99.5 });
    expect(Object.keys(p.jars)).toEqual(['0']); // '1' uses pigment 2 (not in kit), '2' fractional, '4' too long
    expect(p.reserve).toBeUndefined();
  });

  it('migrates older saves keeping all progress, and keeps the old file aside', () => {
    const st = new MemStorage();
    st.setItem(SAVE_KEY, JSON.stringify({ version: 4, restoration: { ok: { groups: { '0': 95, '1': 99.5 }, jars: { '2': [1, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, current: 2, started: 'x' } }, lastArt: 'ok', creations: [], settings: { music: 0.2 }, stats: { pours: 40, colorsRestored: 2, tutorialSeen: true } }));
    const raw = st.getItem(SAVE_KEY);
    const m = new SaveManager(null, st, CAT);
    m.save(true);
    expect([...st.map.values()].filter((v) => v === raw)).toHaveLength(1);
    expect(m.data.version).toBe(SAVE_VERSION);
    expect(m.data.restoration.ok.groups).toEqual({ '0': 95, '1': 99.5 });
    expect(m.data.restoration.ok.jars['2'].slice(0, 3)).toEqual([1, 0, 3]);
    expect(m.data.stats.pours).toBe(40);
    expect(m.data.stats.tutorialSeen).toBe(true);
    expect(m.data.meta.lineage).toMatch(/^[a-z0-9]{6,40}$/);
  });

  it('keeps the canvas and its version, dropping colours that are not colours', () => {
    const st = new MemStorage();
    const a = new SaveManager(null, st, CAT);
    a.data.restoration.ok = { groups: { '0': 12, '1': 40 }, jars: {}, current: 0, started: '', tints: { '0': '#AA11BB', '1': '#00FF00' }, version: 'c-9' };
    a.data.creations.push({ id: 'c-9', art: 'ok', name: 'Neon', tints: { '0': '#AA11BB' }, date: '2026-12-02T00:00:00.000Z' });
    a.save(true);
    const b = new SaveManager(null, st, CAT);
    expect(b.data.restoration.ok.tints).toEqual({ '0': '#AA11BB', '1': '#00FF00' });
    expect(b.data.restoration.ok.version).toBe('c-9');
    const d = sanitize({ version: 6, restoration: { ok: { groups: {}, jars: {}, tints: { '0': 'red', '1': '#123456', '7': '#123456', x: '#123456' } } } }, CAT);
    expect(d.restoration.ok.tints).toEqual({ '1': '#123456' });
  });

  it('chooses the save: platform authoritative, local only if same lineage and newer', () => {
    const mk = (lineage: string, rev: number, savedAt: number, restored: number) => {
      const d = defaultSave();
      d.meta = { lineage, rev, savedAt };
      for (let i = 0; i < restored; i++) d.restoration['a' + i] = { groups: { '0': 99 }, jars: {}, current: 0, started: '' };
      return d;
    };
    // Same number of colours but the local copy is a newer write of the same save → local.
    expect(chooseSave(mk('line01', 5, 100, 3), mk('line01', 6, 200, 3)).source).toBe('local');
    // A local copy from another lineage never overwrites the platform save, even with more progress.
    expect(chooseSave(mk('line01', 5, 100, 1), mk('other1', 50, 999, 9)).source).toBe('cloud');
    // Older local copy of the same save → cloud.
    expect(chooseSave(mk('line01', 7, 300, 3), mk('line01', 6, 200, 4)).source).toBe('cloud');
    // First run on the platform with an existing local save → migrate it.
    expect(chooseSave(null, mk('line01', 2, 1, 1))).toMatchObject({ source: 'local', migrate: true });
  });

  it('uses the CrazyGames Data Module as source of truth and migrates local progress into it', async () => {
    const st = new MemStorage();
    const store = new Map<string, string>();
    // Standalone progress first.
    const a = new SaveManager(null, st, CAT);
    a.data.restoration.ok = { groups: { '0': 96 }, jars: {}, current: 0, started: '' };
    a.save(true);
    // Then the game runs on CrazyGames for the first time: progress is copied to the Data Module.
    const cg = await cloudService(store);
    const b = new SaveManager(cg, st, CAT);
    expect(b.source).toBe('local');
    expect(JSON.parse(store.get(SAVE_KEY)!).restoration.ok.groups['0']).toBe(96);
    // Another device writes newer progress to the cloud; a stale local copy of another lineage is ignored.
    const cloudSave = JSON.parse(store.get(SAVE_KEY)!);
    cloudSave.restoration.ok.groups['1'] = 98;
    cloudSave.meta.rev += 3;
    store.set(SAVE_KEY, JSON.stringify(cloudSave));
    const stale = defaultSave();
    stale.restoration.ok = { groups: { '0': 50, '1': 50, '2': 50 }, jars: {}, current: 0, started: '' };
    st.setItem(SAVE_KEY, JSON.stringify(stale));
    const c = new SaveManager(cg, st, CAT);
    expect(c.source).toBe('cloud');
    expect(c.data.restoration.ok.groups).toEqual({ '0': 96, '1': 98 });
  });

  it('two devices sharing one Data Module, with a connection drop and refreshes, never lose newer progress', async () => {
    const cloud = new Map<string, string>();
    let online = true;
    const sdk = (): CGSdk => ({
      environment: 'crazygames',
      init: async () => undefined,
      game: { loadingStart() {}, loadingStop() {}, gameplayStart() {}, gameplayStop() {}, happytime() {} },
      ad: { requestAd() {} },
      data: {
        getItem: (k) => (online ? cloud.get(k) ?? null : null),
        setItem: (k, v) => {
          if (!online) throw new Error('offline');
          cloud.set(k, v);
        },
        removeItem: (k) => void cloud.delete(k),
      },
    });
    const attach = async () => {
      const cg = new CrazyGamesService();
      await cg.attach(sdk());
      return cg;
    };
    const devA = new MemStorage(), devB = new MemStorage();
    // Device A plays: every save reaches the Data Module.
    const a1 = new SaveManager(await attach(), devA, CAT);
    a1.data.restoration.ok = { groups: { '0': 96 }, jars: {}, current: 1, started: '' };
    a1.save(true);
    // Device B (no local save) opens the game: the cloud progress is loaded and mirrored locally.
    const b1 = new SaveManager(await attach(), devB, CAT);
    expect(b1.source).toBe('cloud');
    expect(b1.data.restoration.ok.groups).toEqual({ '0': 96 });
    expect(JSON.parse(devB.getItem(SAVE_KEY)!).restoration.ok.groups).toEqual({ '0': 96 });
    // B loses the connection while restoring another colour: the local copy still records it.
    online = false;
    b1.data.restoration.ok.groups['1'] = 97;
    b1.save(true);
    expect(JSON.parse(devB.getItem(SAVE_KEY)!).restoration.ok.groups['1']).toBe(97);
    // Refresh on B once back online: the newer local copy (same lineage) wins and is pushed to the cloud.
    online = true;
    const b2 = new SaveManager(await attach(), devB, CAT);
    expect(b2.source).toBe('local');
    expect(JSON.parse(cloud.get(SAVE_KEY)!).restoration.ok.groups).toEqual({ '0': 96, '1': 97 });
    // Back on device A (stale local copy): the cloud wins, nothing newer is overwritten.
    const a2 = new SaveManager(await attach(), devA, CAT);
    expect(a2.source).toBe('cloud');
    expect(a2.data.restoration.ok.groups).toEqual({ '0': 96, '1': 97 });
    // A refresh while offline falls back to the device's own copy, which now mirrors the cloud.
    online = false;
    const a3 = new SaveManager(await attach(), devA, CAT);
    expect(a3.data.restoration.ok.groups).toEqual({ '0': 96, '1': 97 });
    online = true;
  });

  it('a local save from another lineage never overwrites the platform save and is kept aside', async () => {
    const cloud = new Map<string, string>();
    const st = new MemStorage();
    const first = new SaveManager(await cloudService(cloud), new MemStorage(), CAT);
    first.data.restoration.ok = { groups: { '0': 99, '1': 99 }, jars: {}, current: 0, started: '' };
    first.save(true);
    const other = defaultSave();
    other.meta.rev = 999; // a far higher revision, but from another lineage (e.g. played standalone)
    other.restoration.ok = { groups: { '0': 91 }, jars: {}, current: 0, started: '' };
    st.setItem(SAVE_KEY, JSON.stringify(other));
    const m = new SaveManager(await cloudService(cloud), st, CAT);
    expect(m.source).toBe('cloud');
    expect(m.data.restoration.ok.groups).toEqual({ '0': 99, '1': 99 });
    expect(JSON.parse(cloud.get(SAVE_KEY)!).restoration.ok.groups).toEqual({ '0': 99, '1': 99 });
    expect(JSON.parse(st.getItem(SAVE_KEY + '.before-cloud')!).restoration.ok.groups).toEqual({ '0': 91 });
  });

  it('neutralises anomalous saves: future timestamps, bad dates, duplicate ids, control characters, inconsistent counters', () => {
    const future = Date.now() + 365 * 864e5;
    const d = sanitize({
      version: 5,
      meta: { savedAt: future, rev: 3, lineage: 'abcdef12' },
      restoration: {
        ok: { groups: { 0: 95, 1: 96, 2: 97, 3: 98 }, jars: {}, started: 'yesterday-ish', completed: 'not a date' },
        'starry-night': { groups: { 0: 95 }, jars: {}, completed: '2026-01-01T00:00:00Z' },
      },
      creations: [
        { id: 'x1', art: 'ok', name: 'Mine\u0007\u2028 ', tints: {}, date: '9999-01-01' },
        { id: 'x1', art: 'ok', name: '', tints: {} },
        { id: '<img onerror=1>', art: 'ok', tints: {} },
      ],
      stats: { colorsRestored: 1, paintingsCompleted: 0 },
    }, CAT);
    expect(d.meta.savedAt).toBeLessThanOrEqual(Date.now() + 864e5);
    expect(d.restoration.ok.started).toBe(new Date(0).toISOString());
    expect(d.restoration.ok.completed).toBe(new Date(0).toISOString()); // complete, so it keeps a (neutral) date
    expect(d.restoration['starry-night'].completed).toBeUndefined(); // not complete: no completion date
    expect(new Set(d.creations.map((c) => c.id)).size).toBe(3);
    expect(d.creations.every((c) => /^[A-Za-z0-9_-]+$/.test(c.id))).toBe(true);
    expect(d.creations[0].name).toBe('Mine');
    expect(d.creations[1].name).toBe('Untitled');
    expect(d.creations[0].date).toBe(new Date(0).toISOString());
    expect(d.stats.colorsRestored).toBe(5);
    expect(d.stats.paintingsCompleted).toBe(1);
  });
});
