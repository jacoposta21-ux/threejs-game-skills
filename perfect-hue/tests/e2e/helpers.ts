import { expect, test, type Page } from '@playwright/test';

export type Pt = { x: number; y: number };
export type PaintDebug = {
  tool: string | null; focus: string; brush: string | null; fill: boolean; coach: number; undo: number;
  completion: number; progress: number; complete: boolean; moving: boolean; finale: boolean; fidelity: number; settled: unknown[];
  tints: Record<string, string>; pigments: number[]; totals: number[]; insets: { top: number; right: number; bottom: number; left: number };
  tubes: Pt[]; brushAt: Pt; knife: Pt; palette: { c: Pt; l: Pt; r: Pt; t: Pt; b: Pt };
};
export const D = (page: Page) => page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.paint() as PaintDebug);
export const snap = (page: Page) => page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.snapshot());
export const isTouch = () => !!test.info().project.use.hasTouch;

export async function tap(page: Page, p: Pt) {
  if (isTouch()) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(150);
}
export async function hold(page: Page, p: Pt, ms: number) {
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
  await page.waitForTimeout(150);
}
export async function drag(page: Page, pts: Pt[]) {
  await page.mouse.move(pts[0].x, pts[0].y);
  await page.mouse.down();
  for (const p of pts) await page.mouse.move(p.x, p.y, { steps: 3 });
  await page.mouse.up();
  await page.waitForTimeout(150);
}
/** The table is ready and the camera at rest. */
export async function still(page: Page, focus?: string) {
  await expect.poll(async () => { const d = await D(page); return !d.moving && !!d.tubes && (!focus || d.focus === focus); }, { timeout: 15000 }).toBe(true);
}
export async function regionScreen(page: Page, g: number): Promise<Pt> {
  return page.evaluate((g) => {
    const H = (window as any).__THREE_GAME_TEST_HOOKS__;
    const r = H.regionPoint(g);
    return H.paintPoint(r.u, r.v);
  }, g);
}
export const toolBtn = (page: Page, k: string) => page.locator(`.ps-tool.t-${k}`);
/** Squeeze a tube, then load the brush from the dollop. */
export async function loadBrush(page: Page, tube: number, ms = 900) {
  const before = (await D(page)).totals[tube];
  if ((await D(page)).focus !== 'mix') await toolBtn(page, 'view').click();
  await still(page, 'mix');
  let d = await D(page);
  await tap(page, d.tubes[tube]);
  await still(page, 'mix');
  d = await D(page);
  await hold(page, d.palette.c, ms);
  await still(page, 'mix');
  expect((await D(page)).totals[tube]).toBeGreaterThan(before + 0.2);
  await toolBtn(page, 'brush').click();
  d = await D(page);
  await hold(page, d.palette.c, 150);
  await still(page, 'paint');
  expect((await D(page)).brush).not.toBeNull();
}
