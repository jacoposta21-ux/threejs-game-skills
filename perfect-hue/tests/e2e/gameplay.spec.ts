import { expect, test, type Page } from '@playwright/test';

type Rect = { x: number; y: number; w: number; h: number; topX: number; topY: number; bottomY: number };
type Progress = { groups: Record<string, number>; jars: Record<string, number[]>; current: number; completed?: string } | null;
type Snap = {
  screen: string;
  art: string | null;
  mode: string;
  group: number | null;
  busy: boolean;
  selected: number | null;
  finale: boolean;
  tubes: { comp: number[]; capacity: number; rect: Rect }[];
  pigments: number[];
  recipe: number[] | null;
  progress: Progress;
  match: number;
  pass: number;
};
const UNIT = 720720;

const snap = (page: Page) => page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.snapshot() as Snap);
const isTouch = () => !!test.info().project.use.hasTouch;

async function tapAt(page: Page, x: number, y: number) {
  if (isTouch()) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

async function tapTube(page: Page, i: number) {
  const r = (await snap(page)).tubes[i].rect;
  await tapAt(page, r.topX, r.topY + (r.bottomY - r.topY) * 0.55);
}

async function waitIdle(page: Page) {
  await expect.poll(async () => (await snap(page)).busy, { timeout: 8000 }).toBe(false);
}

/** Pour one unit of pigment `p` into the jar with real taps (dispenser, then jar). */
async function pourUnit(page: Page, p: number) {
  const s = await snap(page);
  const src = s.pigments.indexOf(p);
  const jar = s.tubes.length - 1;
  const before = s.tubes[jar].comp[p];
  if (s.selected !== src) await tapTube(page, src);
  await expect.poll(async () => (await snap(page)).selected).toBe(src);
  await tapTube(page, jar);
  await waitIdle(page);
  await expect.poll(async () => (await snap(page)).tubes[jar].comp[p]).toBe(before + UNIT);
}

/** Pour the current colour's recipe, one tap at a time, like a player would. */
async function pourRecipe(page: Page) {
  const s = await snap(page);
  expect(s.recipe).not.toBeNull();
  for (let p = 0; p < s.recipe!.length; p++) for (let k = 0; k < s.recipe![p]; k++) await pourUnit(page, p);
}

async function restoreCurrent(page: Page) {
  const before = await snap(page);
  const g = before.group!;
  await pourRecipe(page);
  const s = await snap(page);
  expect(s.match).toBeGreaterThanOrEqual(s.pass);
  const btn = page.locator('.lab-actions .btn.primary');
  await expect(btn).toBeEnabled();
  await btn.click();
  await expect.poll(async () => (await snap(page)).progress?.groups[String(g)] ?? null, { timeout: 8000 }).not.toBeNull();
}

async function chipCount(page: Page) {
  return page.locator('.pchip').count();
}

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
  await page.goto('/?nosdk');
  await page.waitForFunction(() => !!(window as any).__THREE_GAME_TEST_HOOKS__);
  await expect(page.locator('#loading')).toBeHidden({ timeout: 15000 });
});

test.afterEach(async ({ page }) => {
  expect((page as any).__errors).toEqual([]);
  // Every image, mask and script is served locally: no third-party requests.
  expect((page as any).__external).toEqual([]);
});

test('menu fits the viewport and offers the restoration loop', async ({ page }) => {
  const dims = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, w: innerWidth, h: innerHeight }));
  expect(dims.sw).toBeLessThanOrEqual(dims.w);
  expect(dims.sh).toBeLessThanOrEqual(dims.h);
  await expect(page.getByRole('button', { name: /^(Play|Continue)\b/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Museum/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Creative Studio/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Settings/ })).toBeVisible();
});

test('restores the first painting with real input, ends on the original, and it joins the museum', async ({ page }) => {
  test.setTimeout(120_000);
  await page.getByRole('button', { name: /^Play\b/ }).click();
  await expect.poll(async () => (await snap(page)).screen).toBe('restore');
  const first = await snap(page);
  expect(first.art).toBe('fine-wind');
  // The painting stays visible while mixing.
  const frame = await page.locator('.art-canvas').boundingBox();
  expect(frame!.width).toBeGreaterThan(150);
  expect(frame!.height).toBeGreaterThan(100);
  // Before restoring, the painting differs from the original (it is aged/grey).
  const grey = await page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.artDiff());
  expect(grey.mean).toBeGreaterThan(5);

  // Undo and reset work on the jar.
  await pourUnit(page, first.pigments[0]);
  await page.getByRole('button', { name: 'Undo' }).click();
  await waitIdle(page);
  await expect.poll(async () => (await snap(page)).tubes.at(-1)!.comp.reduce((a, b) => a + b, 0)).toBe(0);

  const n = await chipCount(page);
  for (let i = 0; i < n; i++) {
    const s = await snap(page);
    if (s.finale) break;
    // Pick the next colour from the palette (any order is allowed).
    const todo = page.locator('.pchip[data-state="todo"], .pchip[data-state="working"]').first();
    if (await todo.count()) await todo.click();
    await restoreCurrent(page);
  }
  await expect.poll(async () => (await snap(page)).finale, { timeout: 10000 }).toBe(true);
  await expect(page.getByRole('button', { name: /Next painting/ })).toBeVisible({ timeout: 10000 });
  await expect(page.locator('.finale-card')).toContainText('Accuracy');
  // Final image == authentic reproduction (pixel-exact).
  const diff = await page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.artDiff());
  expect(diff.max).toBe(0);
  const s = await snap(page);
  expect(s.progress?.completed).toBeTruthy();

  await page.getByRole('button', { name: /Museum/ }).click();
  await expect.poll(async () => (await snap(page)).screen).toBe('museum');
  await expect(page.locator('.museum:not(.studio-screen) .art-card').first()).toContainText(/Restored|Mastered/);
  // A second painting is now waiting.
  await expect(page.locator('.museum:not(.studio-screen) .ac-badge.b-available').first()).toBeVisible();
});

test('progress, colour choice and the half-mixed jar survive a refresh', async ({ page }) => {
  test.setTimeout(90_000);
  await page.getByRole('button', { name: /^Play\b/ }).click();
  await expect.poll(async () => (await snap(page)).screen).toBe('restore');
  await restoreCurrent(page);
  // Choose another colour and leave a half-mixed jar.
  const todo = page.locator('.pchip[data-state="todo"]').first();
  await todo.click();
  const s = await snap(page);
  const p = s.recipe!.findIndex((u) => u > 0);
  await pourUnit(page, p);
  const jarBefore = (await snap(page)).tubes.at(-1)!.comp;
  const groupBefore = (await snap(page)).group;
  await page.waitForTimeout(800);
  await page.reload();
  await page.waitForFunction(() => !!(window as any).__THREE_GAME_TEST_HOOKS__);
  await expect(page.locator('#loading')).toBeHidden({ timeout: 15000 });
  await page.getByRole('button', { name: /^Continue\b/ }).click();
  await expect.poll(async () => (await snap(page)).screen).toBe('restore');
  const after = await snap(page);
  expect(after.art).toBe(s.art);
  expect(after.group).toBe(groupBefore);
  expect(after.tubes.at(-1)!.comp).toEqual(jarBefore);
  expect(Object.keys(after.progress!.groups).length).toBe(1);
  await expect(page.locator('.pchip[data-state="done"]')).toHaveCount(1);
});

test('tapping the painting selects the colour group under the finger', async ({ page }) => {
  await page.evaluate(async () => (window as any).__THREE_GAME_TEST_HOOKS__.setState('active-play'));
  const box = (await page.locator('.art-canvas').boundingBox())!;
  const seen = new Set<number>();
  for (const [fx, fy] of [[0.15, 0.2], [0.5, 0.5], [0.85, 0.15], [0.3, 0.85], [0.7, 0.7]]) {
    await tapAt(page, box.x + box.width * fx, box.y + box.height * fy);
    await page.waitForTimeout(150);
    seen.add((await snap(page)).group!);
  }
  expect(seen.size).toBeGreaterThan(1);
});

test('museum walks hall by hall through all 53 works, locked works explain themselves, restored works can be viewed', async ({ page }) => {
  await page.evaluate(async () => (window as any).__THREE_GAME_TEST_HOOKS__.setState('studio'));
  await page.evaluate(async () => (window as any).__THREE_GAME_TEST_HOOKS__.app.go('museum'));
  const tabs = page.locator('.museum:not(.studio-screen) .hall-tab');
  await expect(tabs).toHaveCount(8);
  // One hall on the wall at a time; together the halls hold every work.
  let total = 0, lockedHall = -1;
  for (let i = 0; i < 8; i++) {
    await tabs.nth(i).click();
    await expect(page.locator('.museum:not(.studio-screen) .hall')).toHaveCount(1);
    total += await page.locator('.museum:not(.studio-screen) .art-card').count();
    if (lockedHall < 0 && (await page.locator('.museum:not(.studio-screen) .art-card.st-locked').count()) > 0) lockedHall = i;
  }
  expect(total).toBe(53);
  await tabs.nth(lockedHall).click();
  await page.locator('.museum:not(.studio-screen) .art-card.st-locked').first().click();
  await expect(page.locator('.modal-card')).toContainText(/Restore|unlock/i);
  await page.keyboard.press('Escape');
  await tabs.nth(0).click();
  await page.locator('.museum:not(.studio-screen) .art-card.st-restored, .museum:not(.studio-screen) .art-card.st-mastered').first().click();
  await expect(page.locator('.modal-card .info-card')).toBeVisible();
  await page.getByRole('button', { name: 'View', exact: true }).click();
  await expect(page.locator('.viewer.open img')).toBeVisible();
});

test('Creative Studio: recolour a group, save a version, export a PNG', async ({ page }) => {
  test.setTimeout(60_000);
  await page.evaluate(async () => (window as any).__THREE_GAME_TEST_HOOKS__.setState('studio-work'));
  const s = await snap(page);
  expect(s.mode).toBe('studio');
  await page.locator('.pchip').nth(1).click();
  await pourUnit(page, s.pigments[2]);
  await page.locator('.lab-actions .btn.primary').click();
  await expect(page.locator('.pchip').nth(1)).toHaveAttribute('data-state', 'done');
  await page.getByRole('button', { name: /Save version/ }).click();
  await page.locator('.modal-card .text-input').fill('Evening sky');
  await page.locator('.modal-card').getByRole('button', { name: 'Save' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Export PNG/ }).click()]);
  expect(download.suggestedFilename()).toMatch(/\.png$/);
  await page.evaluate(async () => (window as any).__THREE_GAME_TEST_HOOKS__.app.go('studio'));
  await expect(page.locator('.creation')).toContainText('Evening sky');
});

test('every restoration screen state renders without overlap', async ({ page }) => {
  for (const state of ['tutorial', 'active-play', 'portrait-work']) {
    await page.evaluate(async (st) => (window as any).__THREE_GAME_TEST_HOOKS__.setState(st), state);
    const art = (await page.locator('.art-panel').boundingBox())!;
    const top = (await page.locator('.lab-top').boundingBox())!;
    const act = (await page.locator('.lab-actions').boundingBox())!;
    const vw = page.viewportSize()!;
    // Painting panel and lab never overlap; controls stay on screen.
    if (vw.width > vw.height) expect(art.x + art.width).toBeLessThanOrEqual(top.x + 1);
    else expect(art.y + art.height).toBeLessThanOrEqual(top.y + 1);
    expect(act.y + act.height).toBeLessThanOrEqual(vw.height + 1);
    expect(top.y + top.height).toBeLessThan(act.y);
    const s = await snap(page);
    for (const t of s.tubes) {
      expect(t.rect.y).toBeGreaterThanOrEqual(top.y + top.height - 2);
      expect(t.rect.y + t.rect.h).toBeLessThanOrEqual(act.y + 2);
    }
  }
});

test('choosing another colour during the closing restoration does not interrupt completion', async ({ page }) => {
  test.setTimeout(90_000);
  // Every colour of the first painting but the last one is already restored.
  await page.evaluate(async () => {
    const h = (window as any).__THREE_GAME_TEST_HOOKS__;
    const a = h.db.artworkById('fine-wind');
    const p = h.app.progressFor(a);
    for (let g = 0; g < a.groups.length - 1; g++) p.groups[g] = 98;
    p.current = a.groups.length - 1;
    h.app.save.save(true);
    await h.app.openArtwork(a, 'restore');
  });
  await expect.poll(async () => (await snap(page)).screen).toBe('restore');
  await expect.poll(async () => (await snap(page)).group).toBe(2);
  await pourRecipe(page);
  await page.locator('.lab-actions .btn.primary').click();
  // While the last colour soaks in: tap another colour chip, then the painting itself.
  await page.waitForTimeout(150);
  await tapAt(page, ...(await page.locator('.pchip').first().boundingBox().then((b) => [b!.x + b!.width / 2, b!.y + b!.height / 2] as [number, number])));
  const art = (await page.locator('.art-canvas').boundingBox())!;
  await tapAt(page, art.x + art.width * 0.3, art.y + art.height * 0.4);
  expect((await snap(page)).group).toBe(2); // selection unchanged during the animation
  await expect.poll(async () => (await snap(page)).finale, { timeout: 10000 }).toBe(true);
  await expect(page.getByRole('button', { name: /Next painting/ })).toBeVisible({ timeout: 10000 });
  const diff = await page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.artDiff());
  expect(diff.max).toBe(0);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('perfect-hue.save')!).restoration['fine-wind']);
  expect(saved.completed).toBeTruthy();
  expect(Object.keys(saved.groups)).toHaveLength(3);
  expect(saved.jars ?? {}).toEqual({}); // no stray jar stored for a restored colour
});
