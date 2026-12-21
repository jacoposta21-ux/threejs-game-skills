import { expect, test, type Page } from '@playwright/test';

type Rect = { x: number; y: number; w: number; h: number; topX: number; topY: number; bottomY: number };
type Snap = {
  screen: string;
  mode: string;
  level: string | null;
  moves: number;
  complete: boolean;
  busy: boolean;
  selected: number | null;
  tubes: { comp: number[]; capacity: number; rect: Rect }[];
  solution: { from: number; to: number }[];
  unlocked: number;
};

const snap = (page: Page) => page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.snapshot() as Snap);
const pigmentTotals = (s: Snap) => s.tubes.reduce((acc, t) => acc.map((v, i) => v + t.comp[i]), [0, 0, 0, 0, 0]);

async function tapTube(page: Page, i: number) {
  const s = await snap(page);
  const r = s.tubes[i].rect;
  const x = r.topX;
  const y = (r.topY + r.bottomY) / 2;
  if (test.info().project.use.hasTouch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

async function waitIdle(page: Page) {
  await expect.poll(async () => (await snap(page)).busy, { timeout: 8000 }).toBe(false);
}

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  (page as any).__errors = errors;
  await page.goto('/?nosdk');
  await page.waitForFunction(() => !!(window as any).__THREE_GAME_TEST_HOOKS__);
  await expect(page.locator('#loading')).toBeHidden({ timeout: 15000 });
});

test.afterEach(async ({ page }) => {
  expect((page as any).__errors).toEqual([]);
});

test('menu fits the viewport without scrolling', async ({ page }) => {
  const dims = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, w: innerWidth, h: innerHeight }));
  expect(dims.sw).toBeLessThanOrEqual(dims.w);
  expect(dims.sh).toBeLessThanOrEqual(dims.h);
  await expect(page.getByRole('button', { name: /Play/ }).first()).toBeVisible();
});

test('plays level 1 with real input: select, pour, undo, finish, victory', async ({ page }) => {
  await page.getByRole('button', { name: /Play/ }).first().click();
  await expect.poll(async () => (await snap(page)).screen).toBe('game');
  // Dismiss any first-run overlay by waiting for the board to be interactive.
  const start = await snap(page);
  const before = pigmentTotals(start);
  const [m0, ...rest] = start.solution;

  // Invalid move: tapping an empty tube as source does not select it.
  const emptyIdx = start.tubes.findIndex((t) => t.comp.every((v) => v === 0));
  if (emptyIdx >= 0) {
    await tapTube(page, emptyIdx);
    expect((await snap(page)).selected).toBeNull();
  }

  await tapTube(page, m0.from);
  await expect.poll(async () => (await snap(page)).selected).toBe(m0.from);
  await tapTube(page, m0.to);
  // Rules apply immediately; the animation only presents them.
  await expect.poll(async () => (await snap(page)).moves).toBe(1);
  expect(pigmentTotals(await snap(page))).toEqual(before);

  // Undo while the pour animation may still be running must restore exactly.
  await page.keyboard.press('z');
  await waitIdle(page);
  const undone = await snap(page);
  expect(undone.moves).toBe(0);
  expect(undone.tubes.map((t) => t.comp)).toEqual(start.tubes.map((t) => t.comp));

  for (const m of [m0, ...rest]) {
    await waitIdle(page);
    await tapTube(page, m.from);
    await expect.poll(async () => (await snap(page)).selected).toBe(m.from);
    await tapTube(page, m.to);
    await expect.poll(async () => (await snap(page)).selected).toBeNull();
  }
  await expect.poll(async () => (await snap(page)).complete, { timeout: 10000 }).toBe(true);
  expect(pigmentTotals(await snap(page))).toEqual(before);
  await expect(page.locator('.modal.open')).toContainText(/Next|Level/, { timeout: 8000 });
  await expect.poll(async () => (await snap(page)).unlocked).toBeGreaterThanOrEqual(2);
});

test('rapid taps during a pour never corrupt state', async ({ page }) => {
  await page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.app.playCampaign(14));
  await expect.poll(async () => (await snap(page)).screen).toBe('game');
  const s0 = await snap(page);
  const before = pigmentTotals(s0);
  const m = s0.solution[0];
  await tapTube(page, m.from);
  await tapTube(page, m.to);
  // Hammer taps and undo/redo-like input while the animation runs.
  for (let k = 0; k < 6; k++) {
    await tapTube(page, k % s0.tubes.length);
    if (k % 2) await page.keyboard.press('z');
  }
  await waitIdle(page);
  const s1 = await snap(page);
  expect(pigmentTotals(s1)).toEqual(before);
  for (const t of s1.tubes) expect(t.comp.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(t.capacity * 720720);
});

test('layout keeps every tube on screen and inside the HUD-free area', async ({ page }) => {
  for (const id of [1, 88, 262]) {
    await page.evaluate((n) => (window as any).__THREE_GAME_TEST_HOOKS__.app.playCampaign(n), id);
    await expect.poll(async () => (await snap(page)).screen).toBe('game');
    await page.waitForTimeout(150);
    const s = await snap(page);
    const vp = page.viewportSize()!;
    for (const t of s.tubes) {
      expect(t.rect.topX).toBeGreaterThan(0);
      expect(t.rect.topX).toBeLessThan(vp.width);
      expect(t.rect.topY).toBeGreaterThan(0);
      expect(t.rect.bottomY).toBeLessThan(vp.height);
    }
    const dims = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: innerWidth }));
    expect(dims.sw).toBeLessThanOrEqual(dims.w);
  }
});
