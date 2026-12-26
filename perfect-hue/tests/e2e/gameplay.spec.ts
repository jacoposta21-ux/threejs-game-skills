import { expect, test } from '@playwright/test';
import { btn, D, drag, lay, paintAll, ready, snap, sum, tap, zoneScreen, type Pt } from './helpers';

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  const external: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!['127.0.0.1', 'localhost'].includes(u.hostname) && !u.protocol.startsWith('data') && !u.protocol.startsWith('blob')) external.push(r.url());
  });
  (page as any).__errors = errors;
  (page as any).__external = external;
  // The menu first; the first visit of a new player has its own test.
  await page.goto('/?nosdk&menu');
  await page.waitForFunction(() => !!(window as any).__THREE_GAME_TEST_HOOKS__);
  await expect(page.locator('#loading')).toBeHidden({ timeout: 15000 });
});

test.afterEach(async ({ page }) => {
  expect((page as any).__errors).toEqual([]);
  // Every image, mask and script is served locally: no third-party requests.
  expect((page as any).__external).toEqual([]);
});

test('a new player lands on the table, and the hand leads to the first painted colour', async ({ page }) => {
  test.setTimeout(90_000);
  await page.evaluate(() => localStorage.clear());
  await page.evaluate(() => ((window as any).__THREE_GAME_TEST_HOOKS__.app.save.save = () => undefined));
  await page.goto('about:blank');
  await page.goto('/?nosdk');
  await page.waitForFunction(() => !!(window as any).__THREE_GAME_TEST_HOOKS__);
  await expect(page.locator('#loading')).toBeHidden({ timeout: 30000 });
  expect(await snap(page)).toMatchObject({ screen: 'paint', art: 'sunflowers' });
  const at = async (): Promise<Pt> => {
    await ready(page);
    await expect(page.locator('.ps-hand.show')).toBeAttached();
    return page.evaluate(() => { const r = document.querySelector('.ps-hand')!.getBoundingClientRect(); return { x: r.x, y: r.y }; });
  };
  // First a colour of the painting, where the hand points: it becomes the target.
  expect((await D(page)).target).toBe(-1);
  await tap(page, await at());
  // It is the pale yellow of the wall, the largest area of the Sunflowers.
  expect((await D(page)).target).toBe(4);
  expect((await D(page)).coach).toBe(1);
  // Then two taps: two colours on the palette.
  await tap(page, await at());
  await ready(page);
  expect((await D(page)).coach).toBe(1);
  await tap(page, await at());
  await expect.poll(async () => (await D(page)).coach, { timeout: 15000 }).toBe(2);
  expect((await D(page)).totals.filter((x) => x > 0.2).length).toBe(2);
  let d = await D(page);
  expect(d.guide).toBe('stir');
  // Mixing is one drag through both.
  await drag(page, [d.spots[0], d.spots[1], d.middle, d.spots[0], d.middle], 3);
  await expect.poll(async () => (await D(page)).coach, { timeout: 15000 }).toBe(3);
  await tap(page, await at());
  d = await D(page);
  expect(d.progress).toBeGreaterThan(0);
  expect(d.zones.filter((c) => c)).toEqual([d.colour]);
  await expect(page.locator('.ps-hand.show')).toHaveCount(0);
});

test('the guide can be skipped, and does not come back', async ({ page }) => {
  await page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.setState('tutorial'));
  // A chosen colour stays chosen when the guide is dismissed.
  await page.locator('.ps-chip').nth(1).click();
  await page.getByRole('button', { name: 'Skip' }).click();
  expect((await D(page)).target).toBe(1);
  await expect(page.locator('.ps-coach.show')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.app.save.data.stats.tutorialSeen)).toBe(true);
});

test("today's painting, the days painted and the frames work together", async ({ page }) => {
  test.setTimeout(90_000);
  await page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.setState('returning'));
  await page.getByRole('button', { name: /^Today's painting/ }).click();
  await expect.poll(async () => (await snap(page)).screen, { timeout: 15000 }).toBe('paint');
  const day = await page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.app.save.data.daily);
  expect((await snap(page)).art).toBe(day.art);
  await lay(page, 0);
  await paintAll(page);
  const end = page.locator('.paint-finale');
  await expect(end).toBeVisible({ timeout: 10000 });
  // The second day of painting opens the gilded frame; tomorrow's painting is announced.
  await expect(end).toContainText('New frame for your museum: Gilded');
  await expect(end).toContainText('Tomorrow: ');
  await end.getByRole('button', { name: 'Save to Museum' }).click();
  await end.getByRole('button', { name: 'See in Museum' }).click();
  await page.getByRole('button', { name: 'Frames and moods' }).click();
  await page.getByRole('button', { name: 'Gilded frame' }).click();
  await expect(page.getByRole('button', { name: 'Gilded frame' })).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--kit-frame'))).toContain('gilded');
  await page.getByRole('button', { name: /^Crimson frame/ }).click({ force: true }); // still closed
  expect(await page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.app.save.data.frame)).toBe('gilded');
});

test('menu fits the viewport and offers the painting loop', async ({ page }) => {
  const dims = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, w: innerWidth, h: innerHeight }));
  expect(dims.sw).toBeLessThanOrEqual(dims.w);
  expect(dims.sh).toBeLessThanOrEqual(dims.h);
  await expect(page.getByRole('button', { name: /^(Play|Continue)\b/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Museum/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /My Versions/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Settings/ })).toBeVisible();
});

test('paints the first work with real input: tubes, mix, paint, finish, keep it, next', async ({ page }) => {
  test.setTimeout(120_000);
  await page.getByRole('button', { name: /^Play\b/ }).click();
  await expect.poll(async () => (await snap(page)).screen, { timeout: 15000 }).toBe('paint');
  await ready(page);
  expect((await snap(page)).art).toBe('sunflowers');
  expect((await D(page)).coach).toBe(0);
  await lay(page, 3);
  await lay(page, 0);
  let d = await D(page);
  const pure = d.colour, laid = sum(d.totals);
  // Mixing with the knife keeps every bit of paint.
  const pts: Pt[] = [d.spots[0], d.middle, d.spots[1]], rx = d.palette.w * 0.1;
  for (let k = 0; k <= 30; k++) pts.push({ x: d.middle.x + Math.cos(k / 2.2) * rx, y: d.middle.y + Math.sin(k / 2.2) * rx * 0.8 });
  await drag(page, pts);
  d = await D(page);
  expect(sum(d.totals)).toBeCloseTo(laid, 3);
  expect(d.undo).toBe(3);
  await expect(page.locator('.ps-sim-val')).toContainText('%');
  // A tap on the mix takes it: neither of the two tube colours.
  await tap(page, d.middle);
  d = await D(page);
  expect(d.colour).not.toBe(pure);
  await expect(btn(page, 'paint')).toHaveAttribute('aria-pressed', 'true');
  await tap(page, await zoneScreen(page, 0));
  expect((await D(page)).zones[0]).toBe(d.colour);
  await btn(page, 'undo').click();
  expect((await D(page)).progress).toBe(0);
  await paintAll(page);
  await expect(page.locator('.paint-finale')).toBeVisible({ timeout: 10000 });
  await expect(page.locator('.paint-finale')).toContainText('100%');
  expect((await snap(page)).status).toBe('completed');
  await page.getByRole('button', { name: 'Save to Museum' }).click();
  expect((await snap(page)).creations).toBe(1);
  await page.getByRole('button', { name: 'Next Painting' }).click();
  await expect.poll(async () => (await snap(page)).art, { timeout: 15000 }).not.toBe('sunflowers');
  expect((await snap(page)).screen).toBe('paint');
  // It hangs in the museum in the player's colours.
  await page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.app.go('museum'));
  await page.evaluate(() => { const h = (window as any).__THREE_GAME_TEST_HOOKS__; h.app.museum.focus(h.db.artworkById('sunflowers')); });
  await expect(page.locator('.version')).toHaveCount(1);
});

test('canvas and version survive a refresh', async ({ page }) => {
  await page.evaluate(async () => (window as any).__THREE_GAME_TEST_HOOKS__.setState('paint'));
  await lay(page, 4);
  await tap(page, await zoneScreen(page, 0));
  await expect.poll(async () => Object.keys((await D(page)).tints).length).toBe(1);
  const tints = (await D(page)).tints;
  await page.waitForTimeout(700);
  await page.reload();
  await page.waitForFunction(() => !!(window as any).__THREE_GAME_TEST_HOOKS__);
  await expect(page.locator('#loading')).toBeHidden({ timeout: 15000 });
  await page.getByRole('button', { name: /^Continue\b/ }).click();
  await expect.poll(async () => (await snap(page)).screen, { timeout: 15000 }).toBe('paint');
  expect((await snap(page)).art).toBe('starry-night');
  expect((await D(page)).tints).toEqual(tints);
  expect((await D(page)).zones.filter((c) => c)).toHaveLength(1);
});

test('hint, tools and settings work from the studio', async ({ page }) => {
  await page.evaluate(async () => (window as any).__THREE_GAME_TEST_HOOKS__.setState('active-play'));
  await page.locator('.ps-hint').click();
  await expect(page.locator('.ps-coach.show')).toContainText(/target/);
  // Wiping the palette can be undone.
  const all = async () => sum((await D(page)).totals), paint = await all();
  await btn(page, 'clean').click();
  expect(await all()).toBe(0);
  await btn(page, 'undo').click();
  expect(await all()).toBeCloseTo(paint, 3);
  // The original shows for as long as the button is held.
  const box = (await btn(page, 'compare').boundingBox())!, shown = () => page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.app.paint.layer.material.uniforms.uOriginal.value);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(500);
  expect(await shown()).toBe(1);
  await page.mouse.up();
  expect(await shown()).toBe(0);
  // A press on the progress lights up what is left; the keyboard reaches everything.
  await page.locator('.ps-head').click();
  await expect(page.locator('.ps-coach.show')).toContainText(/left to paint/);
  await page.locator('.ps-head').click();
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('1');
  await ready(page);
  const left = (await D(page)).left;
  await page.keyboard.press('n');
  await page.keyboard.press('Enter');
  expect((await D(page)).left).toBe(left - 1);
  // Similarity is optional.
  await page.locator('.ps-top').getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('switch', { name: /Similarity/ }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.ps-sim-val')).toBeHidden();
});

test('museum walks hall by hall through all 53 works, locked works explain themselves, versions are compared, renamed, exported and deleted', async ({ page }) => {
  test.setTimeout(60_000);
  await page.evaluate(async () => (window as any).__THREE_GAME_TEST_HOOKS__.setState('versions'));
  await page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.app.go('museum'));
  const m = page.locator('.museum:not(.versions-screen)');
  const tabs = m.locator('.hall-tab');
  await expect(tabs).toHaveCount(8);
  let total = 0, lockedHall = -1;
  for (let i = 0; i < 8; i++) {
    await tabs.nth(i).click();
    await expect(m.locator('.hall')).toHaveCount(1);
    total += await m.locator('.art-card').count();
    if (lockedHall < 0 && (await m.locator('.art-card.st-locked').count()) > 0) lockedHall = i;
  }
  expect(total).toBe(53);
  await tabs.nth(lockedHall).click();
  await m.locator('.art-card.st-locked').first().click();
  await expect(page.locator('.modal-card')).toContainText(/unlock/i);
  await page.keyboard.press('Escape');
  await tabs.nth(0).click();
  await m.locator('.art-card[data-id="sunflowers"]').click();
  await expect(page.locator('.modal-card .info-card')).toBeVisible();
  await page.getByRole('button', { name: 'View & compare' }).click();
  await expect(page.locator('.viewer.open .viewer-mine')).toBeVisible();
  const box = (await page.locator('.cmp-range').boundingBox())!;
  await tap(page, { x: box.x + box.width * 0.8, y: box.y + box.height * 0.5 });
  expect(+(await page.locator('.cmp-range').inputValue())).toBeGreaterThan(65);
  await expect(page.locator('.viewer.open')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.viewer.open')).toHaveCount(0);
  await page.getByRole('button', { name: 'Rename My version' }).click();
  await page.locator('.text-input').fill('Evening sky');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.version')).toContainText('Evening sky');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export PNG of Evening sky' }).click()]);
  expect(download.suggestedFilename()).toBe('sunflowers-evening-sky.png');
  await page.getByRole('button', { name: 'Delete Evening sky' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.locator('.version')).toHaveCount(0);
  await expect(m.locator('.art-card[data-id="sunflowers"]')).toContainText('Finished');
});

test('Escape closes a popup even before it has the focus, and does not leave the painting', async ({ page }) => {
  await page.evaluate(async () => (window as any).__THREE_GAME_TEST_HOOKS__.setState('active-play'));
  await ready(page);
  const open = await page.evaluate(() => {
    (document.querySelector('.ps-top [aria-label*="ettings"]') as HTMLElement).click();
    const was = document.querySelectorAll('.modal.open').length;
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return [was, document.querySelectorAll('.modal.open').length];
  });
  expect(open).toEqual([1, 0]);
  expect((await snap(page)).screen).toBe('paint');
});

test('a new version starts on a bare canvas and never loses the finished one', async ({ page }) => {
  await page.evaluate(() => {
    const h = (window as any).__THREE_GAME_TEST_HOOKS__;
    h.put('fine-wind', 99, true);
    h.app.go('museum');
    h.app.museum.focus(h.db.artworkById('fine-wind'));
  });
  await page.getByRole('button', { name: 'New version' }).click();
  await expect.poll(async () => (await snap(page)).screen, { timeout: 15000 }).toBe('paint');
  const s = await snap(page);
  expect(s.creations).toBe(1); // the finished canvas was kept first
  expect(s.status).toBe('completed');
  expect((await D(page)).progress).toBe(0);
});

test('no style is lost on the way to the page', async ({ page }) => {
  // The minifier once emptied a declaration: the round buttons came out square, in the packaged game only.
  await page.evaluate(async () => (window as any).__THREE_GAME_TEST_HOOKS__.setState('active-play'));
  const b = await page.locator('.ps-top .icon-btn').first().evaluate((e) => { const c = getComputedStyle(e); return [c.borderImageSource, c.backgroundImage]; });
  expect(b[0]).toBe('none');
  expect(b[1]).toContain('url(');
});

test('every studio state renders without overlap', async ({ page }) => {
  for (const state of ['tutorial', 'active-play', 'portrait-work']) {
    await page.evaluate(async (st) => (window as any).__THREE_GAME_TEST_HOOKS__.setState(st), state);
    await ready(page);
    const vw = page.viewportSize()!;
    const bar = (await page.locator('.ps-bar').boundingBox())!, info = (await page.locator('.ps-info').boundingBox())!, top = (await page.locator('.ps-top').boundingBox())!;
    expect(bar.x).toBeGreaterThanOrEqual(0);
    expect(bar.x + bar.width).toBeLessThanOrEqual(vw.width);
    expect(bar.y + bar.height).toBeLessThanOrEqual(vw.height + 1);
    expect(info.x + info.width).toBeLessThanOrEqual(vw.width);
    // Title and colour panel do not cover each other.
    expect(top.x + top.width <= info.x || top.y + top.height <= info.y).toBe(true);
    const d = await D(page);
    // Painting, palette and tubes are on screen together, clear of the HUD and of each other.
    const R = (b: any) => ({ l: b.x, t: b.y, r: b.x + (b.w ?? b.width), b: b.y + (b.h ?? b.height) });
    const apart = (a: any, b: any, m = 0) => a.r <= b.l + m || b.r <= a.l + m || a.b <= b.t + m || b.b <= a.t + m;
    const pic = R(d.painting), pal = R(d.palette), row = { l: d.tubes[0].x, r: d.tubes.at(-1)!.x, t: d.tubes[0].y - 20, b: d.tubes[0].y + 20 };
    for (const b of [pic, pal, row]) {
      expect(b.l).toBeGreaterThanOrEqual(0);
      expect(b.r).toBeLessThanOrEqual(vw.width);
      expect(b.t).toBeGreaterThanOrEqual(Math.min(info.y + info.height, top.y + top.height) - 2);
      expect(b.b).toBeLessThanOrEqual(vw.height);
      for (const t of await page.locator('.ps-tool, .ps-bar .ps-pill').all()) expect(apart(b, R(await t.boundingBox()), 9), `${state}: a tool covers the table`).toBe(true);
    }
    expect(apart(pic, pal, 1)).toBe(true);
    expect(pic.r - pic.l).toBeGreaterThan(vw.width * (vw.width > vw.height ? 0.2 : 0.42));
    // Every control is large enough for a finger, tubes included.
    for (const t of await page.locator('.ps-tool, .ps-pill, .ps-hint, .ps-top .icon-btn').all()) {
      const b = (await t.boundingBox())!;
      expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(43.9);
    }
    for (const t of d.tubes) expect(t.w).toBeGreaterThan(36);
  }
});
