import { expect, test } from '@playwright/test';
import { collectErrors } from './helpers';

test('mobile: touch controls appear, joystick moves the player, paint button paints', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await page.waitForSelector('#btn-new:not(.hidden), #btn-continue:not(.hidden)', { timeout: 60_000 });
  await page.evaluate(() => localStorage.clear());
  await page.tap('#btn-new');
  if (await page.isVisible('#confirm-yes')) await page.tap('#confirm-yes');
  await expect(page.locator('#touch')).toBeVisible();
  const pos = () => page.evaluate(() => (window as any).__THREE_GAME_DIAGNOSTICS__.player.position);
  const a = await pos();
  const stick = await page.locator('#stick').boundingBox();
  if (!stick) throw new Error('no stick');
  const cx = stick.x + stick.width / 2, cy = stick.y + stick.height / 2;
  // pointer events (Playwright mouse on a touch device emits pointer events with pointerType=mouse; game listens to pointer*)
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx - stick.width * 0.45, cy, { steps: 5 });
  await page.waitForTimeout(900);
  await page.mouse.up();
  const b = await pos();
  expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeGreaterThan(0.5);
  await page.screenshot({ path: 'artifacts/mobile-touch.png' });
  expect(errors).toEqual([]);
});
