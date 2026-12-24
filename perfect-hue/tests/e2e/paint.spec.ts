import { expect, test, type Page } from '@playwright/test';

// Paint Studio vertical slice: squeeze, mix, load the brush and paint with real input.
type Pt = { x: number; y: number };
type PaintDebug = {
  tool: string | null; focus: string; brush: string | null; fill: boolean;
  completion: number; complete: boolean; moving: boolean; finale: boolean; fidelity: number; settled: unknown[];
  tubes: Pt[]; brushAt: Pt; knife: Pt; palette: { c: Pt; l: Pt; r: Pt; t: Pt; b: Pt };
};
const D = (page: Page) => page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.paint() as PaintDebug);
const isTouch = () => !!test.info().project.use.hasTouch;
async function tap(page: Page, p: Pt) {
  if (isTouch()) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(250);
}
async function hold(page: Page, p: Pt, ms: number) {
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
  await page.waitForTimeout(200);
}
async function regionScreen(page: Page, g: number): Promise<Pt> {
  return page.evaluate((g) => {
    const H = (window as any).__THREE_GAME_TEST_HOOKS__;
    const r = H.regionPoint(g);
    return H.paintPoint(r.u, r.v);
  }, g);
}

test('paint studio: any colour completes the painting, regions can be repainted', async ({ page }) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__THREE_GAME_TEST_HOOKS__);
  await page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.setState('paint'));
  await page.waitForTimeout(1200);

  // Squeeze vermilion: far from the Starry Night blues on purpose.
  let d = await D(page);
  await tap(page, d.tubes[4]);
  expect((await D(page)).tool).toBe('tube');
  await hold(page, d.palette.c, 1400);

  // Load the brush from the dollop.
  d = await D(page);
  await tap(page, d.brushAt);
  await hold(page, d.palette.c, 200);
  await page.waitForTimeout(800);
  d = await D(page);
  expect(d.brush).not.toBeNull();
  expect(d.focus).toBe('paint');

  // Fill every region with one tap each.
  await page.click('button.ps-tool:has-text("Fill")');
  for (let g = 0; g < d.settled.length; g++) {
    await tap(page, await regionScreen(page, g));
    await page.waitForTimeout(450);
  }
  await expect.poll(async () => (await D(page)).finale, { timeout: 8000 }).toBe(true);
  d = await D(page);
  expect(d.completion).toBe(1);
  expect(d.fidelity).toBeLessThan(60);
  await expect(page.locator('.paint-finale')).toContainText('100%');

  // Keep painting: repaint region 0 with a lighter mix; completion stays, fidelity changes.
  const before = d.fidelity;
  await page.locator('.paint-finale button', { hasText: 'Keep Painting' }).click();
  await page.waitForTimeout(500);
  await page.click('button.ps-tool:has-text("View")');
  await expect.poll(async () => { const x = await D(page); return x.focus === 'mix' && !x.moving; }, { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(300);
  d = await D(page);
  await tap(page, d.tubes[0]);
  expect((await D(page)).tool).toBe('tube');
  await hold(page, d.palette.c, 1200);
  d = await D(page);
  await tap(page, d.brushAt);
  await hold(page, d.palette.c, 200);
  await page.waitForTimeout(900);
  if (!(await D(page)).fill) await page.click('button.ps-tool:has-text("Fill")');
  await tap(page, await regionScreen(page, 0));
  await page.waitForTimeout(1500);
  d = await D(page);
  expect(d.completion).toBe(1);
  expect(Math.abs(d.fidelity - before)).toBeGreaterThan(0.5);
  expect(errors).toEqual([]);
});
