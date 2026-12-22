import { expect, test, type Page } from '@playwright/test';

/**
 * Asynchronous edge cases: nothing from an old painting may act on a newer one,
 * no promise may hang the game, and ads (simulated SDK) never block play.
 */
const snap = (page: Page) => page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.snapshot());

async function boot(page: Page, url = '/?nosdk') {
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

test('rapidly switching paintings ends on the last one, with its own colours', async ({ page }) => {
  await boot(page);
  await page.evaluate(async () => {
    const h = (window as any).__THREE_GAME_TEST_HOOKS__;
    await h.setState('museum');
    const db = h.db;
    const app = h.app;
    // Three opens without waiting: only the last may win.
    void app.openArtwork(db.artworkById('great-wave'), 'restore');
    void app.openArtwork(db.artworkById('wheatfield-crows'), 'restore');
    await app.openArtwork(db.artworkById('fine-wind'), 'restore');
  });
  await page.waitForTimeout(1500);
  const s = await snap(page);
  expect(s.screen).toBe('restore');
  expect(s.art).toBe('fine-wind');
  await expect(page.locator('.pchip')).toHaveCount(3);
  // Switching straight from one open painting to another also works.
  await page.evaluate(async () => {
    const h = (window as any).__THREE_GAME_TEST_HOOKS__;
    const db = h.db;
    await h.app.openArtwork(db.artworkById('great-wave'), 'restore');
  });
  await expect.poll(async () => (await snap(page)).art).toBe('great-wave');
});

test('leaving during the final restoration saves it and never shows a stale finale', async ({ page }) => {
  await boot(page);
  await page.evaluate(async () => {
    const h = (window as any).__THREE_GAME_TEST_HOOKS__;
    const app = h.app;
    const db = h.db;
    const a = db.artworkById('great-wave');
    await h.setState('museum');
    delete app.save.data.restoration[a.id];
    const p = app.progressFor(a);
    for (let g = 0; g < a.groups.length - 1; g++) p.groups[g] = 98;
    p.current = a.groups.length - 1;
    await app.openArtwork(a, 'restore');
    await new Promise((r) => setTimeout(r, 400));
    // Pour the last colour's recipe and restore it, then leave at once.
    const units = db.recipeUnits(a.groups[a.groups.length - 1].recipe);
    const pigs = app.pigmentsForMode();
    const jar = app.ctrl.state.tubes.length - 1;
    units.forEach((u: number, pg: number) => {
      for (let k = 0; k < u; k++) {
        const full = app.ctrl.state.tubes[pigs.indexOf(pg)].comp.slice();
        app.ctrl.state.pour(pigs.indexOf(pg), jar);
        app.ctrl.state.tubes[pigs.indexOf(pg)].comp = full;
      }
    });
    app.ctrl.syncVisuals();
    app.onMixChanged();
    void app.restoreGroup();
    await new Promise((r) => setTimeout(r, 150));
    app.leaveWorkspace();
  });
  await page.waitForTimeout(4500);
  const s = await snap(page);
  expect(s.screen).not.toBe('restore');
  await expect(page.locator('.finale-card.on')).toHaveCount(0);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('perfect-hue.save')!).restoration['great-wave']);
  expect(Object.keys(saved.groups).length).toBeGreaterThanOrEqual(3);
});

test('losing the WebGL context during a restoration never leaves the game waiting', async ({ page }) => {
  await boot(page);
  const done = await page.evaluate(async () => {
    const h = (window as any).__THREE_GAME_TEST_HOOKS__;
    await h.setState('active-play');
    const r = h.app.restore.renderer;
    const anim = r.restore(h.app.group);
    const ext = r.canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context');
    ext?.loseContext();
    const res = await Promise.race([anim.then(() => 'resolved'), new Promise((x) => setTimeout(() => x('hung'), 3000))]);
    ext?.restoreContext();
    return res;
  });
  expect(done).toBe('resolved');
  await page.waitForTimeout(500);
  expect((await snap(page)).screen).toBe('restore');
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
  await boot(page, '/?useLocalSdk');
  await page.evaluate(async () => (window as any).__THREE_GAME_TEST_HOOKS__.setState('finale'));
  await expect(page.locator('.finale-card.on')).toBeVisible({ timeout: 20000 });
  await page.locator('.finale-card .btn', { hasText: 'Museum' }).click();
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
});

test('free hints and the paint reserve work from the lab', async ({ page }) => {
  await boot(page);
  await page.evaluate(async () => (window as any).__THREE_GAME_TEST_HOOKS__.setState('active-play'));
  const hint = page.locator('.hint-btn');
  await hint.click();
  await expect(page.locator('.hint-line')).not.toBeEmpty();
  await hint.click();
  await hint.click();
  await expect(page.locator('.hint-line')).toContainText(/Add|Recipe|Empty|already/);
  const reserve = page.locator('.reserve-btn');
  await expect(reserve).toBeVisible();
  await reserve.click();
  const kept = await page.evaluate(() => {
    const app = (window as any).__THREE_GAME_TEST_HOOKS__.app;
    return app.progressFor(app.art).reserve;
  });
  expect(kept.some((u: number) => u > 0)).toBe(true);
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
    await boot(page, '/?useLocalSdk');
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
