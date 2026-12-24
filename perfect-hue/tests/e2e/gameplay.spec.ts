import { expect, test } from '@playwright/test';
import { D, drag, hold, loadBrush, regionScreen, snap, still, tap, toolBtn, type Pt } from './helpers';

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
  expect(await snap(page)).toMatchObject({ screen: 'paint', art: 'fine-wind' });
  const guide = (page: any) => page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.paint().guide);
  const at = async (): Promise<Pt> => {
    await still(page);
    await expect(page.locator('.ps-hand.show')).toBeAttached();
    return page.evaluate(() => { const r = document.querySelector('.ps-hand')!.getBoundingClientRect(); return { x: r.x, y: r.y }; });
  };
  // Holding the tube the hand points at is enough: no need to pick it up first.
  expect(await guide(page)).toBe('press');
  await hold(page, await at(), 1300);
  expect((await D(page)).coach).toBe(1);
  await hold(page, await at(), 1300);
  expect((await D(page)).totals.filter((x) => x > 0.2).length).toBe(2);
  await tap(page, await at()); // the knife
  const c = await at();
  expect(await guide(page)).toBe('stir');
  await drag(page, [c, { x: c.x + 14, y: c.y }, { x: c.x, y: c.y + 6 }, c]);
  await tap(page, await at()); // the brush
  await tap(page, await at()); // dipped
  await still(page, 'paint');
  expect((await D(page)).brush).not.toBeNull();
  const p = await at();
  expect(await guide(page)).toBe('stroke');
  await drag(page, [p, { x: p.x + 10, y: p.y }]);
  expect((await D(page)).progress).toBeGreaterThan(0);
  await expect(page.locator('.ps-hand.show')).toHaveCount(0);
});

test('the guide can be skipped, and does not come back', async ({ page }) => {
  await page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.setState('tutorial'));
  await page.getByRole('button', { name: 'Skip' }).click();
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
  await loadBrush(page, 0);
  await toolBtn(page, 'fill').click();
  await still(page, 'paint');
  for (let g = 0; g < (await D(page)).settled.length; g++) await tap(page, await regionScreen(page, g));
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

test('paints the first work with real input: squeeze, mix, dip, paint, finish, keep it, next', async ({ page }) => {
  test.setTimeout(120_000);
  await page.getByRole('button', { name: /^Play\b/ }).click();
  await expect.poll(async () => (await snap(page)).screen, { timeout: 15000 }).toBe('paint');
  await still(page);
  let d = await D(page);
  expect((await snap(page)).art).toBe('fine-wind');
  expect(d.coach).toBe(0);
  // Two colours side by side, in amounts chosen by holding.
  const c = d.palette.c, off = (dx: number): Pt => ({ x: c.x + dx, y: c.y });
  const step = Math.abs(d.palette.r.x - d.palette.l.x) * 0.07;
  await tap(page, d.tubes[3]);
  await hold(page, off(-step), 900);
  await still(page);
  d = await D(page);
  expect(d.coach).toBe(1);
  const blue = d.totals[3];
  expect(blue).toBeGreaterThan(0.3);
  await tap(page, d.tubes[0]);
  await hold(page, off(step), 900);
  // Mixing with the knife keeps every bit of paint.
  await toolBtn(page, 'knife').click();
  await still(page);
  d = await D(page);
  const sum = (t: number[]) => t.reduce((a, b) => a + b, 0);
  const laid = sum(d.totals);
  const pts: Pt[] = [];
  for (let k = 0; k <= 36; k++) pts.push({ x: d.palette.c.x + Math.cos(k / 2.2) * step * 1.6, y: d.palette.c.y + Math.sin(k / 2.2) * step * 0.8 });
  await drag(page, pts);
  expect(sum((await D(page)).totals)).toBeCloseTo(laid, 3);
  await expect(page.locator('.ps-sim-val')).toContainText('%');
  // The brush takes the mix: neither of the two tube colours.
  await toolBtn(page, 'brush').click();
  await still(page);
  await hold(page, (await D(page)).palette.c, 150);
  await still(page, 'paint');
  d = await D(page);
  expect(d.brush).not.toBeNull();
  // Free strokes on the canvas, then undo.
  const p0 = await regionScreen(page, 0);
  await drag(page, [p0, { x: p0.x + 12, y: p0.y + 3 }, { x: p0.x + 24, y: p0.y }]);
  expect((await D(page)).progress).toBeGreaterThan(0);
  await toolBtn(page, 'undo').click();
  expect((await D(page)).progress).toBe(0);
  // Fill: one tap for each region.
  await toolBtn(page, 'fill').click();
  for (let g = 0; g < 3; g++) await tap(page, await regionScreen(page, g));
  await expect(page.locator('.paint-finale')).toBeVisible({ timeout: 10000 });
  await expect(page.locator('.paint-finale')).toContainText('100%');
  expect((await snap(page)).status).toBe('completed');
  await page.getByRole('button', { name: 'Save to Museum' }).click();
  expect((await snap(page)).creations).toBe(1);
  await page.getByRole('button', { name: 'Next Painting' }).click();
  await expect.poll(async () => (await snap(page)).art, { timeout: 15000 }).not.toBe('fine-wind');
  expect((await snap(page)).screen).toBe('paint');
  // It hangs in the museum in the player's colours.
  await page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.app.go('museum'));
  await page.evaluate(() => { const h = (window as any).__THREE_GAME_TEST_HOOKS__; h.app.museum.focus(h.db.artworkById('fine-wind')); });
  await expect(page.locator('.version')).toHaveCount(1);
});

test('canvas and version survive a refresh', async ({ page }) => {
  await page.evaluate(async () => (window as any).__THREE_GAME_TEST_HOOKS__.setState('paint'));
  await loadBrush(page, 4);
  await toolBtn(page, 'fill').click();
  await tap(page, await regionScreen(page, 0));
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
  await expect(page.locator('.ps-dot.done')).toHaveCount(1);
});

test('hint, tools and settings work from the studio', async ({ page }) => {
  await page.evaluate(async () => (window as any).__THREE_GAME_TEST_HOOKS__.setState('active-play'));
  await page.locator('.ps-hint').click();
  await expect(page.locator('.ps-coach.show')).toContainText(/original/);
  // Brush sizes cycle; wiping the palette can be undone.
  await toolBtn(page, 'brush').click();
  await expect(toolBtn(page, 'brush')).toContainText('Brush M');
  await toolBtn(page, 'brush').click();
  await expect(toolBtn(page, 'brush')).toContainText('Brush L');
  const sum = async () => (await D(page)).totals.reduce((a, b) => a + b, 0);
  const paint = await sum();
  await toolBtn(page, 'clean').click();
  expect(await sum()).toBe(0);
  await toolBtn(page, 'undo').click();
  expect(await sum()).toBeCloseTo(paint, 3);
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
  await m.locator('.art-card[data-id="fine-wind"]').click();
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
  expect(download.suggestedFilename()).toBe('fine-wind-evening-sky.png');
  await page.getByRole('button', { name: 'Delete Evening sky' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.locator('.version')).toHaveCount(0);
  await expect(m.locator('.art-card[data-id="fine-wind"]')).toContainText('Finished');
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
  expect((await D(page)).completion).toBe(0);
});

test('every studio state renders without overlap', async ({ page }) => {
  for (const state of ['tutorial', 'active-play', 'portrait-work']) {
    await page.evaluate(async (st) => (window as any).__THREE_GAME_TEST_HOOKS__.setState(st), state);
    await still(page);
    const vw = page.viewportSize()!;
    const bar = (await page.locator('.ps-bar').boundingBox())!, info = (await page.locator('.ps-info').boundingBox())!, top = (await page.locator('.ps-top').boundingBox())!;
    expect(bar.x).toBeGreaterThanOrEqual(0);
    expect(bar.x + bar.width).toBeLessThanOrEqual(vw.width);
    expect(bar.y + bar.height).toBeLessThanOrEqual(vw.height + 1);
    expect(info.x + info.width).toBeLessThanOrEqual(vw.width);
    // Title and colour panel do not cover each other.
    expect(top.x + top.width <= info.x || top.y + top.height <= info.y).toBe(true);
    const d = await D(page);
    // Every tool and the whole palette stay clear of the HUD and on screen.
    for (const p of [...d.tubes, d.brushAt, d.knife, ...Object.values(d.palette)]) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(vw.width - d.insets.right + 4);
      expect(p.y).toBeGreaterThanOrEqual(d.insets.top - 4);
      expect(p.y).toBeLessThanOrEqual(vw.height - d.insets.bottom + 4);
    }
    // Tubes are far enough apart for a finger.
    for (let i = 1; i < d.tubes.length; i++) expect(Math.abs(d.tubes[i].x - d.tubes[i - 1].x)).toBeGreaterThan(18);
  }
});
