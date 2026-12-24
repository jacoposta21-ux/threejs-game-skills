import { expect, test } from '@playwright/test';
import { D, loadBrush, regionScreen, still, tap, toolBtn } from './helpers';

test('any colour completes the painting, and regions can be repainted', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?nosdk&menu');
  await page.waitForFunction(() => (window as any).__THREE_GAME_TEST_HOOKS__);
  await page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.setState('paint'));
  // Vermilion: far from the Starry Night blues on purpose.
  await loadBrush(page, 4);
  await toolBtn(page, 'fill').click();
  const n = (await D(page)).settled.length;
  for (let g = 0; g < n; g++) await tap(page, await regionScreen(page, g));
  await expect(page.locator('.paint-finale')).toBeVisible({ timeout: 10000 });
  let d = await D(page);
  expect(d.completion).toBe(1);
  expect(d.fidelity).toBeLessThan(60);
  // Keep painting: one region in another colour. Completion stays, fidelity changes.
  const before = d.fidelity;
  await page.getByRole('button', { name: 'Keep Painting' }).click();
  await page.waitForTimeout(400);
  await toolBtn(page, 'clean').click();
  await loadBrush(page, 0);
  if (!(await D(page)).fill) await toolBtn(page, 'fill').click();
  await still(page, 'paint');
  await tap(page, await regionScreen(page, 0));
  await expect.poll(async () => Math.abs((await D(page)).fidelity - before), { timeout: 5000 }).toBeGreaterThan(0.5);
  d = await D(page);
  expect(d.completion).toBe(1);
  await expect(page.locator('.ps-finish')).toBeVisible();
  expect(errors).toEqual([]);
});

test('every one of the 53 works opens, shows all its regions and can be finished', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop-chrome', 'data check: one viewport is enough');
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/?nosdk&menu');
  await page.waitForFunction(() => (window as any).__THREE_GAME_TEST_HOOKS__);
  const bad = await page.evaluate(async () => {
    const h = (window as any).__THREE_GAME_TEST_HOOKS__, app = h.app, out: string[] = [];
    app.save.data.settings.reducedMotion = true;
    app.applySettings();
    for (const a of h.db.ARTWORKS) {
      await app.openArtwork(a);
      const p = app.paint;
      if (p.art.id !== a.id) out.push(`${a.id}: not opened`);
      if (a.pigments.some((x: number) => !h.paint().pigments.includes(x))) out.push(`${a.id}: a pigment is missing`);
      a.groups.forEach((_g: unknown, g: number) => {
        const at = h.regionPoint(g);
        if (p.layer.groupAt(at.u, at.v) !== g) out.push(`${a.id}/${g}: point outside its region`);
        p.brush = { rgb: [(g % 5) / 5, 0.4, 0.7], mix: [], where: '' };
        p.fillRegion(g, at.u, at.v);
      });
      for (let k = 0; k < 40 && !p.layer.complete; k++) await new Promise((r) => setTimeout(r, 50));
      if (!p.layer.complete || !app.save.data.restoration[a.id].completed) out.push(`${a.id}: not finished`);
      app.go('menu');
    }
    return out;
  });
  expect(bad).toEqual([]);
  expect(errors).toEqual([]);
});
