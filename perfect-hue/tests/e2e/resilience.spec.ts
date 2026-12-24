import { expect, test, type Page } from '@playwright/test';

/**
 * Asynchronous edge cases: nothing from an old painting may act on a newer one,
 * no promise may hang the game, and ads (simulated SDK) never block play.
 */
const snap = (page: Page) => page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.snapshot());

async function boot(page: Page, url = '/?nosdk&menu') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  (page as any).__errors = errors;
  await page.goto(url);
  await page.waitForFunction(() => !!(window as any).__THREE_GAME_TEST_HOOKS__);
  await expect(page.locator('#loading')).toBeHidden({ timeout: 20000 });
}

test.afterEach(async ({ page }) => {
  expect((page as any).__errors ?? []).toEqual([]);
});

test('rapidly switching paintings ends on the last one, with its own regions', async ({ page }) => {
  await boot(page);
  await page.evaluate(async () => {
    const { app, db } = (window as any).__THREE_GAME_TEST_HOOKS__;
    // Three opens without waiting: only the last may win.
    void app.openArtwork(db.artworkById('great-wave'));
    void app.openArtwork(db.artworkById('wheatfield-crows'));
    await app.openArtwork(db.artworkById('fine-wind'));
  });
  await page.waitForTimeout(1500);
  const s = await snap(page);
  expect(s.screen).toBe('paint');
  expect(s.art).toBe('fine-wind');
  expect(await page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.app.paint.layer.art.id)).toBe('fine-wind');
  // Leaving while a painting is still loading: it must not pop up later.
  await page.evaluate(() => {
    const { app, db } = (window as any).__THREE_GAME_TEST_HOOKS__;
    app.go('menu');
    void app.openArtwork(db.artworkById('starry-night'));
    app.go('museum');
  });
  await page.waitForTimeout(1200);
  expect((await snap(page)).screen).toBe('museum');
});

test('leaving right after the last region saves the work and never shows a stale finale', async ({ page }) => {
  await boot(page);
  await page.evaluate(async () => {
    const h = (window as any).__THREE_GAME_TEST_HOOKS__;
    h.put('great-wave', h.db.artworkById('great-wave').groups.length - 1, true);
    await h.app.openArtwork(h.db.artworkById('great-wave'));
    const p = h.app.paint;
    p.startPour(0, p.home(0), false);
    p.finishPour();
    p.layer.colors.forEach((c: string | null, z: number) => c ?? p.paintZone(z));
  });
  await expect.poll(async () => (await snap(page)).status, { timeout: 8000 }).toBe('completed');
  await page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.app.go('menu'));
  await page.waitForTimeout(2000);
  expect((await snap(page)).screen).toBe('menu');
  await expect(page.locator('.paint-finale')).toHaveCount(0);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('perfect-hue.save')!).restoration['great-wave']);
  expect(saved.completed).toBeTruthy();
  expect(new Set(Object.keys(saved.tints).map((k) => k.split('.')[0])).size).toBe(Object.keys(saved.groups).length);
});

test('losing the WebGL context while painting keeps the canvas and the palette', async ({ page }) => {
  await boot(page);
  const r = await page.evaluate(async () => {
    const h = (window as any).__THREE_GAME_TEST_HOOKS__;
    await h.setState('active-play');
    const p = h.app.paint, before = h.paint();
    const centre = () => { const c = p.layer.snapshot(48); return [...c.getContext('2d').getImageData(0, 0, c.width, c.height).data]; };
    const px = centre();
    const ext = document.querySelector('canvas')!.getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
    ext.loseContext();
    await new Promise((x) => setTimeout(x, 400));
    ext.restoreContext();
    await new Promise((x) => setTimeout(x, 900));
    const after = h.paint();
    return { before: [before.tints, before.totals], after: [after.tints, after.totals], px, px2: centre(), lost: document.querySelector('canvas')!.getContext('webgl2')!.isContextLost() };
  });
  expect(r.lost).toBe(false);
  expect(r.after).toEqual(r.before);
  // The whole picture comes back, paint included.
  expect(Math.max(...r.px.map((v: number, i: number) => Math.abs(v - r.px2[i])))).toBeLessThanOrEqual(3);
});

test('saves from the earlier version open with their progress, their mixes on the palette and their versions', async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('seeded')) return;
    localStorage.setItem('seeded', '1');
    localStorage.setItem('perfect-hue.save', JSON.stringify({
      version: 5, meta: { lineage: 'oldsave1', rev: 4, savedAt: 1 }, lastArt: 'starry-night',
      restoration: {
        'fine-wind': { groups: { '0': 95, '1': 97, '2': 99 }, jars: {}, current: 0, started: '2026-01-01T00:00:00.000Z', completed: '2026-01-02T00:00:00.000Z' },
        'starry-night': { groups: { '0': 96 }, jars: { '1': [2, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, current: 1, started: '2026-01-01T00:00:00.000Z' },
      },
      creations: [{ id: 'c-old', art: 'fine-wind', name: 'Evening Fuji', tints: { '1': '#5533AA' }, date: '2026-01-03T00:00:00.000Z' }],
      settings: { music: 0.2 }, stats: { tutorialSeen: true },
    }));
  });
  await boot(page);
  await page.getByRole('button', { name: /^Continue\b/ }).click();
  await expect.poll(async () => (await snap(page)).screen, { timeout: 15000 }).toBe('paint');
  const d = await page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.paint());
  expect(Object.keys(d.tints)).toEqual(['0']);
  expect(d.totals.reduce((a: number, b: number) => a + b, 0)).toBeGreaterThan(0.3);
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: /My Versions/ }).click();
  await page.locator('.versions-screen .art-card').click();
  await expect(page.locator('.version')).toContainText('Evening Fuji');
  await page.getByRole('button', { name: 'Edit Evening Fuji' }).click();
  await expect.poll(async () => (await snap(page)).screen, { timeout: 15000 }).toBe('paint');
  // Regions the old version did not list keep the original colour.
  const s = await snap(page);
  expect(Object.keys(s.progress.tints)).toHaveLength(3);
  expect(s.progress.tints['1']).toBe('#5533AA');
  expect(s.status).toBe('completed');
});

test('a silent ad SDK (no callback ever) does not block leaving a finished painting', async ({ page }) => {
  test.setTimeout(90_000);
  // Simulated CrazyGames SDK: initialises, records events, never answers ad requests.
  await page.addInitScript(() => {
    const events: string[] = [];
    (window as any).__cgEvents = events;
    (window as any).CrazyGames = {
      SDK: {
        environment: 'local',
        init: async () => undefined,
        game: {
          loadingStart: () => events.push('loadingStart'),
          loadingStop: () => events.push('loadingStop'),
          gameplayStart: () => events.push('gameplayStart'),
          gameplayStop: () => events.push('gameplayStop'),
          happytime: () => events.push('happytime'),
          settings: { muteAudio: false },
          addSettingsChangeListener: () => undefined,
        },
        ad: { hasAdblock: async () => false, requestAd: (t: string) => events.push('requestAd:' + t) },
        data: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
      },
    };
  });
  await boot(page, '/?useLocalSdk&menu');
  await page.evaluate(async () => (window as any).__THREE_GAME_TEST_HOOKS__.setState('finale'));
  await page.evaluate(() => ((window as any).__THREE_GAME_TEST_HOOKS__.app.paintingsSinceAd = 1));
  await expect(page.locator('.paint-finale')).toBeVisible({ timeout: 20000 });
  await page.locator('.paint-finale .btn', { hasText: 'Save to Museum' }).click();
  await page.locator('.paint-finale .btn', { hasText: 'See in Museum' }).click();
  // The ad request times out (8 s) and the player arrives in the museum.
  await expect.poll(async () => (await snap(page)).screen, { timeout: 15000 }).toBe('museum');
  const ev: string[] = await page.evaluate(() => (window as any).__cgEvents);
  expect(ev[0]).toBe('loadingStart');
  expect(ev).toContain('loadingStop');
  expect(ev).toContain('requestAd:midgame');
  // No duplicated consecutive gameplay events.
  const gp = ev.filter((e) => e.startsWith('gameplay'));
  for (let i = 1; i < gp.length; i++) expect(gp[i]).not.toBe(gp[i - 1]);
  expect(gp.at(-1)).toBe('gameplayStop');
  // Closing the finale to leave is not a return to the game.
  expect(gp).toEqual(['gameplayStart', 'gameplayStop']);
});

test('progress survives a device change, a connection drop and refreshes (shared Data Module)', async ({ browser }, info) => {
  test.setTimeout(120_000);
  // One simulated CrazyGames Data Module shared by two devices (separate browser contexts,
  // separate localStorage). The SDK talks to it with synchronous requests, as the real
  // Data Module API is synchronous; while a device is "offline" every request fails.
  const cloud = new Map<string, string>();
  const offline = new Set<string>();
  const device = async (name: string) => {
    const ctx = await browser.newContext({ ...info.project.use, baseURL: info.project.use.baseURL } as any);
    await ctx.route('**/__cloud/**', async (route) => {
      if (offline.has(name)) return route.abort('internetdisconnected');
      const u = new URL(route.request().url());
      const key = decodeURIComponent(u.pathname.split('/').pop()!);
      if (route.request().method() === 'POST') {
        cloud.set(key, route.request().postData() ?? '');
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({ status: 200, body: cloud.has(key) ? JSON.stringify(cloud.get(key)) : 'null', contentType: 'application/json' });
    });
    await ctx.addInitScript(() => {
      const req = (method: string, key: string, body?: string) => {
        const x = new XMLHttpRequest();
        x.open(method, '/__cloud/' + encodeURIComponent(key), false);
        x.send(body ?? null);
        if (x.status >= 300) throw new Error('data module ' + x.status);
        return x.responseText;
      };
      (window as any).CrazyGames = {
        SDK: {
          environment: 'local',
          init: async () => undefined,
          game: { loadingStart() {}, loadingStop() {}, gameplayStart() {}, gameplayStop() {}, happytime() {}, settings: { muteAudio: false }, addSettingsChangeListener() {} },
          ad: { hasAdblock: async () => false, requestAd() {} },
          data: { getItem: (k: string) => JSON.parse(req('GET', k)), setItem: (k: string, v: string) => void req('POST', k, v), removeItem() {} },
        },
      };
    });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    (page as any).__errors = errors;
    await boot(page, '/?useLocalSdk&menu');
    return { ctx, page, errors };
  };
  const restoreColour = (page: Page, g: number, score: number) =>
    page.evaluate(([g, score]) => {
      const app = (window as any).__THREE_GAME_TEST_HOOKS__.app;
      const a = (window as any).__THREE_GAME_TEST_HOOKS__.db.artworkById('fine-wind');
      app.progressFor(a).groups[g] = score;
      app.save.save(true);
    }, [g, score]);
  const groups = (page: Page) => page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.app.save.data.restoration['fine-wind']?.groups ?? {});
  const cloudGroups = () => JSON.parse(cloud.get('perfect-hue.save') ?? '{"restoration":{}}').restoration['fine-wind']?.groups ?? {};

  // Device A restores the first colour: it reaches the Data Module.
  const A = await device('A');
  await restoreColour(A.page, 0, 96);
  expect(cloudGroups()).toEqual({ '0': 96 });
  // Device B (empty storage) opens the game and finds that progress.
  const B = await device('B');
  expect(await groups(B.page)).toEqual({ '0': 96 });
  // B loses the connection, keeps playing: the progress is kept on the device.
  offline.add('B');
  await restoreColour(B.page, 1, 97);
  expect(cloudGroups()).toEqual({ '0': 96 });
  expect(JSON.parse((await B.page.evaluate(() => localStorage.getItem('perfect-hue.save')))!).restoration['fine-wind'].groups).toEqual({ '0': 96, '1': 97 });
  // Connection back, refresh on B: the newer device copy is pushed to the Data Module.
  offline.delete('B');
  await B.page.reload();
  await B.page.waitForFunction(() => !!(window as any).__THREE_GAME_TEST_HOOKS__?.app?.cg?.active);
  await expect(B.page.locator('#loading')).toBeHidden({ timeout: 20000 });
  expect(await groups(B.page)).toEqual({ '0': 96, '1': 97 });
  expect(cloudGroups()).toEqual({ '0': 96, '1': 97 });
  // Back on device A after a refresh: the newer cloud progress wins over A's stale copy.
  await A.page.reload();
  await expect(A.page.locator('#loading')).toBeHidden({ timeout: 20000 });
  expect(await groups(A.page)).toEqual({ '0': 96, '1': 97 });
  expect([...A.errors, ...B.errors]).toEqual([]);
  await A.ctx.close();
  await B.ctx.close();
});
