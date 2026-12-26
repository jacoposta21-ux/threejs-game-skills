import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mockSdk } from './sdk-mock';

const errors: string[] = [];
test.beforeEach(({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chrome' && !info.title.includes('touch'), 'desktop flow');
  errors.length = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
});
test.afterEach(() => { expect(errors).toEqual([]); });

const ready = (page: Page) => page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 3);
const diag = (page: Page) => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__!);
const calls = (page: Page) => page.evaluate(() => window.__calls.slice());
const hook = (page: Page, s: string) => page.evaluate((n) => window.__THREE_GAME_TEST_HOOKS__!.setState(n), s);
interface SaveShape { coins: number; runs: number; levels: Record<string, number> }
const save = (page: Page) => page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.save()) as Promise<SaveShape>;
/** Fast-forward the current run until it ends, through the real simulation. */
const finish = async (page: Page) => {
  await page.evaluate(() => { window.__THREE_GAME_TEST_HOOKS__!.advance(400, 0); });
};
const shop = (page: Page) => expect(page.locator('.shop')).toBeVisible({ timeout: 12_000 });

test('first visit: straight into gameplay, SDK told in the right order', async ({ page }) => {
  await mockSdk(page);
  await page.goto('/');
  await ready(page);
  expect((await diag(page)).state).toBe('run');
  const c = await calls(page);
  expect(c.slice(0, 4)).toEqual(['init', 'loadingStart', 'loadingStop', 'gameplayStart']);
  await expect(page.locator('.tip')).toContainText('Move to steer');
});

test('mouse, keys and surge drive the real avalanche', async ({ page }) => {
  await mockSdk(page);
  await page.goto('/');
  await ready(page);
  await page.mouse.move(980, 400, { steps: 5 });
  await expect.poll(async () => (await diag(page)).player.position.x, { timeout: 9000 }).toBeGreaterThan(4);
  await page.keyboard.down('KeyA');
  await expect.poll(async () => (await diag(page)).player.position.x, { timeout: 9000 }).toBeLessThan(-2);
  await page.keyboard.up('KeyA');
  await hook(page, 'forest');
  await page.evaluate(() => { window.__THREE_GAME_TEST_HOOKS__!.advance(6, 0.9); });
  if ((await diag(page)).surge >= 1) {
    await page.keyboard.press('Space');
    await expect(page.locator('.surge.on')).toBeVisible();
  }
});

test('run ends, pays, sells upgrades, starts again, and the save survives a reload', async ({ page }) => {
  await mockSdk(page);
  await page.goto('/');
  await ready(page);
  await finish(page);
  await shop(page);
  expect(await calls(page)).toContain('gameplayStop');
  const a = await save(page);
  expect(a.coins).toBeGreaterThanOrEqual(65);
  await page.waitForTimeout(400);
  await page.locator('.up:not(.poor)').first().click();
  const b = await save(page);
  expect(b.coins).toBeLessThan(a.coins);
  expect(Object.values(b.levels).reduce((x, y) => x + y, 0)).toBe(1);
  await page.click('#go');
  await expect.poll(async () => (await diag(page)).state).toBe('run');
  expect((await calls(page)).filter((x) => x === 'gameplayStart')).toHaveLength(2);
  await page.reload();
  await ready(page);
  const c = await save(page);
  expect(c.coins).toBe(b.coins);
  expect(c.levels).toEqual(b.levels);
  await shop(page);
});

test('portal mute, pause and hidden tab all silence or stop the game', async ({ page }) => {
  await mockSdk(page, { mute: true });
  await page.goto('/');
  await ready(page);
  const muted = () => diag(page).then((d) => (d.audio as { muted: string[] }).muted);
  await page.mouse.click(600, 300);
  expect(await muted()).toEqual(['portal']);
  await page.evaluate(() => window.__setMute(false));
  await expect.poll(muted).toEqual([]);
  await expect.poll(async () => ((await diag(page)).audio as { ctx: string }).ctx).toBe('running');
  await page.keyboard.press('KeyP');
  await expect(page.locator('.box')).toContainText('Paused');
  const z = (await diag(page)).player.position.z;
  await page.waitForTimeout(400);
  expect((await diag(page)).player.position.z).toBe(z);
  await page.locator('.box .go').click();
  await expect.poll(async () => (await diag(page)).player.position.z).toBeLessThan(z);
  const c = await calls(page);
  expect(c.slice(-2)).toEqual(['gameplayStop', 'gameplayStart']);
});

test('basic build never shows or requests ads', async ({ page }) => {
  await mockSdk(page);
  await page.goto('/');
  await ready(page);
  await hook(page, 'shop');
  await expect(page.locator('#bonus')).toHaveCount(0);
  await page.waitForTimeout(400);
  await page.click('#go');
  await expect.poll(async () => (await diag(page)).state).toBe('run');
  expect((await calls(page)).filter((x) => x.startsWith('ad'))).toEqual([]);
});

test('full build: double pay-out, then a midgame ad only on the following slide', async ({ page }) => {
  await mockSdk(page);
  await page.goto('/?ads=1');
  await ready(page);
  await hook(page, 'shop');
  const a = await save(page);
  await page.click('#bonus');
  await expect(page.locator('#bonus')).toHaveCount(0);
  await expect.poll(async () => (await save(page)).coins).toBeGreaterThan(a.coins);
  await page.waitForTimeout(400);
  await page.click('#go');
  await expect.poll(async () => (await diag(page)).state).toBe('run');
  expect((await calls(page)).filter((x) => x.startsWith('ad:'))).toEqual(['ad:rewarded']);
  await finish(page);
  await expect(page.locator('.box')).toContainText('Second wind?', { timeout: 12_000 });
  await page.getByRole('button', { name: 'Skip and collect' }).click();
  await shop(page);
  await page.waitForTimeout(400);
  await page.click('#go');
  await expect.poll(async () => (await calls(page)).filter((x) => x.startsWith('ad:')).join()).toBe('ad:rewarded,ad:midgame');
  await expect.poll(async () => (await diag(page)).state).toBe('run');
});

test('full build: a rewarded revive puts you back on the slope once', async ({ page }) => {
  await mockSdk(page);
  await page.goto('/?ads=1');
  await ready(page);
  await hook(page, 'forest');
  await finish(page);
  await page.getByRole('button', { name: 'Watch an ad to continue' }).click({ timeout: 12_000 });
  await expect.poll(async () => { const d = await diag(page); return d.state === 'run' && !d.paused; }).toBe(true);
  await finish(page);
  await shop(page);
  expect((await calls(page)).filter((x) => x === 'ad:rewarded')).toHaveLength(1);
});

for (const o of [{ adblock: true }, { adError: 'unfilled' }, { adError: 'adsDisabled' }]) {
  test(`full build still plays with ${JSON.stringify(o)}`, async ({ page }) => {
    await mockSdk(page, o);
    await page.goto('/?ads=1');
    await ready(page);
    await hook(page, 'shop');
    await expect(page.locator('#bonus')).toHaveCount(o.adblock ? 0 : 1);
    await page.waitForTimeout(400);
    if (!o.adblock) { await page.click('#bonus'); await expect(page.locator('#bonus')).toHaveCount(0); }
    const before = (await save(page)).coins;
    await page.click('#go');
    await expect.poll(async () => (await diag(page)).state).toBe('run');
    expect((await save(page)).coins).toBe(before);
  });
}

test('works with no portal at all', async ({ page }) => {
  await page.route('**/sdk.crazygames.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: 'window.__cgSdk = "fail"' }));
  await page.goto('/');
  await ready(page);
  expect((await diag(page)).sdk).toBe(false);
  await finish(page);
  await shop(page);
  await page.reload();
  await ready(page);
  expect((await save(page)).runs).toBe(1);
});

test('same distance at 30, 60, 144 and 165 Hz', async ({ page }) => {
  await mockSdk(page);
  await page.goto('/');
  await ready(page);
  const r = await page.evaluate(() => [30, 60, 144, 165].map((f) => window.__THREE_GAME_TEST_HOOKS__!.runAt(f, 12)));
  console.log(JSON.stringify(r));
  for (const x of r) expect(Math.abs(x.distance - r[1].distance)).toBeLessThan(r[1].distance * 0.01);
});

test('touch: dragging steers and the surge button is on screen', async ({ page }, info) => {
  test.skip(info.project.name === 'desktop-chrome', 'touch only');
  await mockSdk(page, { device: 'mobile' });
  await page.goto('/');
  await ready(page);
  await expect(page.locator('.tip')).toContainText('Drag to steer');
  const cdp = await page.context().newCDPSession(page);
  const { width, height } = page.viewportSize()!;
  const y = height * 0.6;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: width * 0.4, y }] });
  for (let i = 1; i <= 8; i += 1) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: width * (0.4 + i * 0.06), y }] });
  await expect.poll(async () => (await diag(page)).player.position.x, { timeout: 9000 }).toBeGreaterThan(2);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const b = (await page.locator('.surge').boundingBox())!;
  expect(b.x + b.width).toBeLessThanOrEqual(width);
  expect(Math.min(b.width, b.height)).toBeGreaterThan(44);
});
