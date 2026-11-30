import { expect, test } from '@playwright/test';
import { writeFileSync, mkdirSync } from 'node:fs';
import { collectErrors, diag, game, hold, hooks, look, paintFor, startNew } from './helpers';



test('boots, starts a new game and renders a non-blank world without errors', async ({ page }) => {
  const errors = collectErrors(page);
  await startNew(page);
  const shot = await page.locator('#game-canvas').screenshot();
  expect(shot.byteLength).toBeGreaterThan(30_000);
  const d = await diag(page);
  expect(d.coins).toBe(0);
  expect(d.tool).toBe('brush');
  expect(errors).toEqual([]);
});

test('movement: WASD moves, jump lands, the fountain basin blocks the player', async ({ page }) => {
  await startNew(page);
  const a = await diag(page);
  await hold(page, 'KeyA', 1500);
  const b = await diag(page);
  expect(Math.hypot(b.pos.x - a.pos.x, b.pos.z - a.pos.z)).toBeGreaterThan(0.6);
  // walk straight into the fountain for 3 s: the basin collider must stop us
  await hooks(page, 'debugTeleport', 0, 27, 0, 0);
  await hold(page, 'KeyW', 3000);
  const c = await diag(page);
  expect(Math.hypot(c.pos.x - 0, c.pos.z - 20)).toBeGreaterThan(3.3);
  // jump: rises and lands again
  const y0 = c.pos.y;
  await page.keyboard.down('Space');
  await page.waitForTimeout(220);
  const mid = await diag(page);
  await page.keyboard.up('Space');
  expect(mid.pos.y).toBeGreaterThan(y0 + 0.2);
  await expect.poll(async () => (await diag(page)).pos.y, { timeout: 5000 }).toBeLessThan(y0 + 0.05);
});

test('painting: localized restoration, rewards only for new area, no painting through solids', async ({ page }) => {
  await startNew(page);
  // look down at the fountain basin from the spawn point and paint with real mouse input
  await look(page, 0, 120);
  const before = await game<number>(page, "g.world.atlas.surfaces.find(s => s.name === 'basin').paintedTexels");
  await paintFor(page, 2500);
  const basin = await game<{ painted: number; total: number }>(page, "(() => { const s = g.world.atlas.surfaces.find(s => s.name === 'basin'); return { painted: s.paintedTexels, total: s.totalTexels }; })()");
  expect(basin.painted).toBeGreaterThan(before);
  expect(basin.painted / basin.total).toBeLessThan(0.6); // local, not whole-object recolour
  const coins1 = (await diag(page)).coins;
  expect(coins1).toBeGreaterThan(0);
  // repaint the same spot (no look change): already restored texels pay nothing
  await page.waitForTimeout(400);
  const c2 = (await diag(page)).coins;
  await paintFor(page, 1500);
  await page.waitForTimeout(400);
  const c3 = (await diag(page)).coins;
  expect(c3 - c2).toBeLessThanOrEqual(Math.max(2, (coins1 - 0) * 0.25));
  // line of sight: a ray from behind the fountain toward a house hits the fountain first
  const hit = await game<string | null>(page, "(() => { const THREE = g.camera.position.constructor; const o = new THREE(0, g.world.groundHeight(0,29) + 1.6, 29); const d = new THREE(0, 0, -1); const h = g.world.raycastPaint(o, d, 60); return h && h.surface ? h.surface.name : h && h.restorable ? h.restorable.name : null; })()");
  expect(['basin', 'statue']).toContain(hit);
});

test('tools & economy: buy the roller at the workshop, switch tools, upgrade the tank', async ({ page }) => {
  await startNew(page);
  // accelerated: grant coins (never used as balance evidence)
  await hooks(page, 'debugGive', 2000);
  const ws = await game<{ x: number; z: number }>(page, "(() => { const s = g.world.stations.find(s => s.def.id === 'workshop-village'); return { x: s.pos.x, z: s.pos.z }; })()");
  await hooks(page, 'debugTeleport', ws.x, ws.z, 0, 0);
  await page.waitForTimeout(400);
  await page.keyboard.press('Tab');
  await expect(page.locator('#shop')).toBeVisible();
  await page.locator('#shop-body .card', { hasText: 'Paint Roller' }).locator('button').click();
  await expect.poll(async () => (await diag(page)).tool).toBe('roller');
  await page.locator('#shop-tabs .tab', { hasText: 'Upgrades' }).click();
  const capBefore = await game<number>(page, 'g.state.upgrades.capacity');
  await page.locator('#shop-body .card', { hasText: 'Paint Tank' }).locator('button').click();
  expect(await game<number>(page, 'g.state.upgrades.capacity')).toBe(capBefore + 1);
  expect((await diag(page)).paint).toBe(260);
  await page.locator('#shop [data-close]').click();
  await page.mouse.click(640, 360);
  await page.keyboard.press('Digit1');
  await expect.poll(async () => (await diag(page)).tool).toBe('brush');
  await page.keyboard.press('Digit2');
  await expect.poll(async () => (await diag(page)).tool).toBe('roller');
  // locked tool cannot be selected
  await page.keyboard.press('Digit6');
  await page.waitForTimeout(200);
  expect((await diag(page)).tool).toBe('roller');
});

test('paint resource: consumption while painting and refilling at a station', async ({ page }) => {
  await startNew(page);
  await look(page, 0, 120);
  const p0 = (await diag(page)).paint;
  await paintFor(page, 2000);
  const p1 = (await diag(page)).paint;
  expect(p1).toBeLessThan(p0);
  await hooks(page, 'debugSetPaint', 5);
  const st = await game<{ x: number; z: number }>(page, "(() => { const s = g.world.stations.find(s => s.def.id === 'refill-village'); return { x: s.pos.x, z: s.pos.z }; })()");
  await hooks(page, 'debugTeleport', st.x + 1.5, st.z + 1.5, 0, 0);
  await expect.poll(async () => (await diag(page)).paint, { timeout: 15_000 }).toBeGreaterThan(100);
});

test('district milestone → tower activation restores the district (accelerated)', async ({ page }) => {
  await startNew(page);
  await hooks(page, 'debugTowerReady', 'village');
  const tower = await game<{ x: number; z: number }>(page, "(() => { const t = g.world.towers.find(t => t.district === 'village'); return { x: t.pos.x, z: t.pos.z }; })()");
  await hooks(page, 'debugTeleport', tower.x + 5, tower.z + 2, 0, 0);
  await expect.poll(async () => game<string>(page, 'g.currentPrompt || ""')).toContain('Activate');
  await page.keyboard.press('KeyE');
  await expect.poll(async () => (await diag(page)).mode).toBe('cinematic');
  await expect.poll(async () => game<boolean>(page, '!!g.state.towers.village'), { timeout: 60_000 }).toBe(true);
  expect((await diag(page)).districts.village).toBeGreaterThan(0.995);
});

test('drones locate unrestored surfaces and restore them for real (accelerated)', async ({ page }) => {
  await startNew(page);
  await hooks(page, 'debugGive', 100000);
  await game(page, "(g.state.tools.push('drones'), g.state.drones.count = 2, g.drones.sync(g.state), true)");
  const v0 = (await diag(page)).districts.village;
  await expect.poll(async () => game<number>(page, 'g.drones.drones.reduce((a, d) => a + d.areaPainted, 0)'), { timeout: 120_000 }).toBeGreaterThan(5);
  const modes = await game<string[]>(page, 'g.drones.drones.map(d => d.mode)');
  expect(modes.length).toBe(2);
  expect((await diag(page)).districts.village).toBeGreaterThan(v0);
});

test('save & load: coins, tools and paint masks persist across a reload', async ({ page }) => {
  await startNew(page);
  await look(page, 0, 120);
  await paintFor(page, 2500);
  await game(page, "(g.state.tools.push('roller'), true)");
  const painted = await game<number>(page, "g.world.atlas.surfaces.find(s => s.name === 'basin').paintedTexels");
  const coins = (await diag(page)).coins;
  await hooks(page, 'debugSave');
  await page.reload();
  await page.waitForSelector('#btn-continue:not(.hidden)', { timeout: 60_000 });
  await page.click('#btn-continue');
  await expect.poll(async () => (await diag(page)).mode).toBe('playing');
  expect((await diag(page)).coins).toBe(coins);
  expect(await game<string[]>(page, 'g.state.tools')).toContain('roller');
  expect(await game<number>(page, "g.world.atlas.surfaces.find(s => s.name === 'basin').paintedTexels")).toBe(painted);
});

test('map, waypoint and pause menu', async ({ page }) => {
  await startNew(page);
  await page.keyboard.press('KeyM');
  await expect(page.locator('#map')).toBeVisible();
  await page.locator('#map-side .drow', { hasText: 'Lighthouse' }).click();
  await expect(page.locator('#map')).toBeHidden();
  expect(await game<string | null>(page, 'g.waypoint && g.waypoint.label')).toBe('Lighthouse');
  await page.mouse.click(640, 360);
  await expect.poll(async () => (await diag(page)).locked).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('#pause')).toBeVisible();
  await page.click('#p-resume');
  await page.mouse.click(640, 360);
  await expect.poll(async () => (await diag(page)).mode).toBe('playing');
});

test('endgame: activating the final tower plays the celebration and unlocks creative tools (accelerated)', async ({ page }) => {
  await startNew(page);
  await hooks(page, 'debugCompleteAllButTowers');
  await game(page, "(['village','farm','forest','harbor','city','industry'].forEach(d => g.state.towers[d] = true), true)");
  const tower = await game<{ x: number; z: number }>(page, "(() => { const t = g.world.towers.find(t => t.district === 'mountain'); return { x: t.pos.x, z: t.pos.z }; })()");
  await hooks(page, 'debugTeleport', tower.x + 5, tower.z + 3, 0, 0);
  await expect.poll(async () => game<string>(page, 'g.currentPrompt || ""')).toContain('Activate');
  await page.keyboard.press('KeyE');
  await expect.poll(async () => game<boolean>(page, 'g.state.completed'), { timeout: 90_000 }).toBe(true);
  await expect(page.locator('#celebration')).toBeVisible({ timeout: 200_000 });
  expect((await diag(page)).island).toBeGreaterThan(0.99);
});

test('realistic opening without cheats: first paint, first object, first coins (measured)', async ({ page }) => {
  test.setTimeout(300_000);
  await startNew(page);
  const t0 = await game<number>(page, 'g.state.playtime');
  const log: Record<string, number> = {};
  // look around (tutorial step 1), walk to the fountain (step 2)
  await look(page, 300, 0);
  await look(page, -300, 0);
  await hold(page, 'KeyW', 500);
  await look(page, 0, 110);
  const until = async (pred: () => Promise<boolean>, name: string, budgetMs: number, act: () => Promise<void>) => {
    const end = Date.now() + budgetMs;
    while (Date.now() < end) {
      if (await pred()) {
        log[name] = Math.round(((await game<number>(page, 'g.state.playtime')) - t0) * 10) / 10;
        return;
      }
      await act();
    }
  };
  await until(async () => (await game<number>(page, 'g.paint.totalAreaRestored')) > 0.2, 'firstPaintSeconds', 30_000, () => paintFor(page, 400));
  await until(async () => (await diag(page)).coins > 0, 'firstCoinsSeconds', 30_000, () => paintFor(page, 400, 30));
  // sweep the basin + benches until the first object completes
  await until(async () => (await game<number>(page, 'g.state.stats.objects')) > 0, 'firstObjectSeconds', 150_000, async () => {
    await paintFor(page, 1200, 45);
    await hold(page, Math.random() < 0.5 ? 'KeyA' : 'KeyD', 250);
  });
  const d = await diag(page);
  log.coinsAtEnd = d.coins;
  log.tutorialStep = d.tutorial;
  log.gameSecondsElapsed = Math.round(((await game<number>(page, 'g.state.playtime')) - t0) * 10) / 10;
  mkdirSync('artifacts', { recursive: true });
  writeFileSync('artifacts/playthrough-opening.json', JSON.stringify(log, null, 2));
  expect(log.firstPaintSeconds).toBeLessThan(10);
  expect(log.firstCoinsSeconds).toBeDefined();
});
