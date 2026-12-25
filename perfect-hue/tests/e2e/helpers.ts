import { expect, test, type Page } from '@playwright/test';

export type Pt = { x: number; y: number };
export type Rect = { x: number; y: number; w: number; h: number };
export type PaintDebug = {
  mode: string; colour: string | null; pouring: boolean; drag: string | null; coach: number; guide: string; undo: number;
  tints: Record<string, string>; zones: (string | null)[]; left: number; zone: number; pigments: number[]; totals: number[];
  progress: number; complete: boolean; animating: boolean; finale: boolean; fidelity: number;
  target: number; picking: boolean; marks: number; hover: number; painted: number; groups: { done: number; all: number }[];
  tubes: (Pt & { w: number })[]; spots: Pt[]; middle: Pt; hole: Pt; painting: Rect; palette: Rect; brushTip: Pt; knifeTip: Pt;
};
export const D = (page: Page) => page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.paint() as PaintDebug);
export const snap = (page: Page) => page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.snapshot());
export const isTouch = () => !!test.info().project.use.hasTouch;
export const sum = (t: number[]) => t.reduce((a, b) => a + b, 0);

export async function tap(page: Page, p: Pt) {
  if (isTouch()) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(120);
}
/** Press, follow the points, lift: real touch events on phones, the mouse elsewhere. */
export async function drag(page: Page, pts: Pt[], steps = 1) {
  const path = [pts[0]];
  for (let i = 1; i < pts.length; i++) for (let k = 1; k <= steps; k++) path.push({ x: pts[i - 1].x + ((pts[i].x - pts[i - 1].x) * k) / steps, y: pts[i - 1].y + ((pts[i].y - pts[i - 1].y) * k) / steps });
  if (isTouch()) {
    const c = await page.context().newCDPSession(page);
    await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [path[0]] });
    for (const p of path.slice(1)) await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] });
    await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await c.detach();
  } else {
    await page.mouse.move(path[0].x, path[0].y);
    await page.mouse.down();
    for (const p of path.slice(1)) await page.mouse.move(p.x, p.y);
    await page.mouse.up();
  }
  await page.waitForTimeout(120);
}
/** The table is open and nothing is being poured. */
export async function ready(page: Page) {
  await expect.poll(async () => { const d = await D(page); return !!d.tubes && !d.pouring && !d.drag; }, { timeout: 15000 }).toBe(true);
}
export const zoneScreen = (page: Page, z: number): Promise<Pt> => page.evaluate((z) => {
  const H = (window as any).__THREE_GAME_TEST_HOOKS__, r = H.zonePoint(z);
  return H.paintPoint(r.u, r.v);
}, z);
export const btn = (page: Page, k: string) => page.locator(`.t-${k}`);
/** Tap a tube: a whole portion lands on the palette and becomes the colour in use. */
export async function lay(page: Page, tube: number) {
  const d = await D(page);
  await tap(page, d.tubes[tube]);
  await expect.poll(async () => (await D(page)).totals[tube], { timeout: 15000 }).toBeGreaterThan(d.totals[tube] + 2);
  await ready(page);
}
/** Tap every bare zone, as a player does: a tap that lands on a neighbour is simply repeated. */
export async function paintAll(page: Page) {
  const n = (await D(page)).zones.length;
  for (let round = 0; round < 3; round++) for (let z = 0; z < n; z++) if ((await D(page)).zones[z] === null) await tap(page, await zoneScreen(page, z));
}
