import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';

type CanvasSample = {
  ok: boolean;
  reason: string;
  variance?: number;
  colorBuckets?: number;
};

async function sampleCanvas(page: import('@playwright/test').Page): Promise<CanvasSample> {
  const canvas = page.locator('#game-canvas');
  const box = await canvas.boundingBox();
  if (!box || box.width < 32 || box.height < 32) {
    return { ok: false, reason: 'canvas-too-small' };
  }

  const buffer = await canvas.screenshot();
  const png = PNG.sync.read(buffer);
  let min = 255;
  let max = 0;
  let alphaPixels = 0;
  const buckets = new Set<string>();
  const stride = Math.max(1, Math.floor((png.width * png.height) / 4096));

  for (let pixel = 0; pixel < png.width * png.height; pixel += stride) {
    const offset = pixel * 4;
    const r = png.data[offset];
    const g = png.data[offset + 1];
    const b = png.data[offset + 2];
    const a = png.data[offset + 3];
    min = Math.min(min, r, g, b);
    max = Math.max(max, r, g, b);
    if (a > 0) alphaPixels += 1;
    buckets.add(`${r >> 4},${g >> 4},${b >> 4},${a >> 6}`);
  }

  const variance = max - min;
  return {
    ok: alphaPixels > 256 && (variance > 8 || buckets.size > 3),
    reason: 'sampled',
    variance,
    colorBuckets: buckets.size,
  };
}

test('menu renders, Play starts a level and tapping a light switches it', async ({ page }, testInfo) => {
  // building a city + software-rendered screenshots can be slow on GPU-less CI machines
  test.setTimeout(120_000);
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.goto('/');
  await expect(page.locator('#game-canvas')).toBeVisible();
  await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.state === 'menu' && (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 10, null, { timeout: 25_000 });

  const sample = await sampleCanvas(page);
  expect(sample, JSON.stringify(sample)).toMatchObject({ ok: true });

  await page.getByRole('button', { name: /Play/ }).first().click();
  await page.waitForFunction(() => window.__THREE_GAME_TEST_HOOKS__?.session()?.state === 'playing');

  // real pointer input on the red light with the longest queue
  const heads = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.heads());
  const target = heads.filter((h) => h.on && h.state === 'red').sort((a, b) => b.queue - a.queue)[0];
  expect(target, 'a red signal head is on screen').toBeTruthy();
  if (testInfo.project.name.includes('mobile')) await page.touchscreen.tap(target.x, target.y);
  else await page.mouse.click(target.x, target.y);

  await expect.poll(async () => page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.session()?.switched ?? 0)).toBeGreaterThan(0);
  await expect.poll(async () => page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.session()?.tutorialStep ?? -1)).toBe(1);

  const screenshot = await page.screenshot({ fullPage: true });
  await testInfo.attach(`${testInfo.project.name}-game`, { body: screenshot, contentType: 'image/png' });

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});
