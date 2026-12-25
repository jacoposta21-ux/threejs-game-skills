import { expect, test, type Page } from '@playwright/test';
import { btn, D, drag, isTouch, lay, paintAll, ready, sum, tap, zoneScreen, type Pt } from './helpers';

const open = async (page: Page, state = 'paint') => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  (page as any).__errors = errors;
  await page.goto('/?nosdk&menu');
  await page.waitForFunction(() => (window as any).__THREE_GAME_TEST_HOOKS__);
  await expect(page.locator('#loading')).toBeHidden({ timeout: 15000 });
  await page.evaluate((s) => (window as any).__THREE_GAME_TEST_HOOKS__.setState(s), state);
  await ready(page);
};
test.afterEach(({ page }) => expect((page as any).__errors ?? []).toEqual([]));

/** Start a gesture and leave the finger (or button) down. */
const press = async (page: Page, pts: Pt[]) => {
  if (isTouch()) {
    const c = await page.context().newCDPSession(page);
    await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pts[0]] });
    for (const p of pts.slice(1)) await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] });
    return {
      move: async (p: Pt) => void (await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] })),
      up: async () => void (await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })),
    };
  }
  await page.mouse.move(pts[0].x, pts[0].y);
  await page.mouse.down();
  for (const p of pts.slice(1)) await page.mouse.move(p.x, p.y);
  return { move: (p: Pt) => page.mouse.move(p.x, p.y), up: () => page.mouse.up() };
};
/** The zones met along straight lines on the painting (image uv), as the game should find them. */
const crossed = (page: Page, lines: number[][][]) => page.evaluate((lines) => {
  const l = (window as any).__THREE_GAME_TEST_HOOKS__.app.paint.layer, out = new Map<number, number>();
  for (const [a, b] of lines) for (let k = 0; k <= 400; k++) {
    const z = l.zoneAt(a[0] + ((b[0] - a[0]) * k) / 400, a[1] + ((b[1] - a[1]) * k) / 400);
    out.set(z, (out.get(z) ?? 0) + 1);
  }
  return [...out].map(([z, n]) => ({ z, n }));
}, lines);
const at = (page: Page, u: number, v: number) => page.evaluate(([u, v]) => (window as any).__THREE_GAME_TEST_HOOKS__.paintPoint(u, v), [u, v]) as Promise<Pt>;

test('any colour completes the painting, and zones can be repainted', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page);
  // Vermilion: far from the Starry Night blues on purpose.
  await lay(page, 4);
  await paintAll(page);
  await expect(page.locator('.paint-finale')).toBeVisible({ timeout: 10000 });
  let d = await D(page);
  expect(d.progress).toBe(1);
  expect(d.fidelity).toBeLessThan(60);
  // Keep painting: one zone in another colour. Completion stays, fidelity changes.
  const before = d.fidelity;
  await page.getByRole('button', { name: 'Keep Painting' }).click();
  await page.waitForTimeout(400);
  await lay(page, 0);
  await tap(page, await zoneScreen(page, 0));
  d = await D(page);
  expect(Math.abs(d.fidelity - before)).toBeGreaterThan(0.5);
  expect(d.complete).toBe(true);
  await expect(page.locator('.ps-finish')).toBeVisible();
});

test('one tap lays an evident portion, dragging a tube chooses the place', async ({ page }) => {
  await open(page);
  await lay(page, 3);
  let d = await D(page);
  expect(d.totals[3]).toBeCloseTo(2.4, 2);
  // The dollop is as wide as a fingertip, not a dot: over 9% of the palette's width.
  const wide = await page.evaluate(() => {
    const s = (window as any).__THREE_GAME_TEST_HOOKS__.app.paint.scene.sim;
    let x0 = 1e9, x1 = 0;
    for (let i = 0; i < s.total.length; i++) if (s.total[i] > 6e-4) { x0 = Math.min(x0, i % s.W); x1 = Math.max(x1, i % s.W); }
    return (x1 - x0) / s.W;
  });
  expect(wide).toBeGreaterThan(0.09);
  await drag(page, [d.tubes[0], d.middle], 6);
  await ready(page);
  d = await D(page);
  expect(d.totals[0]).toBeGreaterThan(2);
  const there = await page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.app.paint.scene.sim.sample(108, 68, 8));
  expect(there[0]).toBeGreaterThan(0);
  // One gesture, one undo.
  await btn(page, 'undo').click();
  expect((await D(page)).totals[0]).toBe(0);
});

test('a tube held first and dragged later still pours where it is taken', async ({ page }) => {
  await open(page);
  const d = await D(page), [from, to] = [d.tubes[0], d.middle];
  const c = isTouch() ? await page.context().newCDPSession(page) : null;
  const touch = (type: string, touchPoints: unknown[]) => c!.send('Input.dispatchTouchEvent', { type, touchPoints } as any);
  if (c) await touch('touchStart', [from]);
  else { await page.mouse.move(from.x, from.y); await page.mouse.down(); }
  await page.waitForFunction(() => (window as any).__THREE_GAME_TEST_HOOKS__.paint().pouring);
  if (c) { await touch('touchMove', [to]); await touch('touchEnd', []); }
  else { await page.mouse.move(to.x, to.y); await page.mouse.up(); }
  await ready(page);
  const there = await page.evaluate(() => (window as any).__THREE_GAME_TEST_HOOKS__.app.paint.scene.sim.sample(108, 68, 8));
  expect(there?.[0] ?? 0).toBeGreaterThan(0);
  await btn(page, 'undo').click();
  expect((await D(page)).totals[0]).toBe(0);
});

test('the colour picked is the colour painted, whatever was on the brush before', async ({ page }) => {
  await open(page);
  await lay(page, 3);
  await tap(page, await zoneScreen(page, 0));
  const blue = (await D(page)).zones[0];
  await lay(page, 2);
  // Pick the blue again from the palette: no yellow comes with it.
  const d = await D(page);
  await tap(page, d.spots[0]);
  expect((await D(page)).colour).toBe(blue);
  await tap(page, await zoneScreen(page, 1));
  const z = (await D(page)).zones;
  expect(z[1]).toBe(blue);
  // The panel shows that same colour.
  const css = await page.locator('.ps-info .ps-sw').nth(1).evaluate((e) => getComputedStyle(e).backgroundColor);
  expect('#' + css.match(/\d+/g)!.map((x) => (+x).toString(16).padStart(2, '0')).join('').toUpperCase()).toBe(blue);
});

test('a fast swipe paints every zone it crosses, once, and one undo takes it back', async ({ page }) => {
  await open(page);
  await lay(page, 4);
  const undo = (await D(page)).undo, line = [[0.03, 0.3], [0.97, 0.75]];
  const a = await at(page, line[0][0], line[0][1]), b = await at(page, line[1][0], line[1][1]);
  // Two events for the whole canvas: the path between them must be filled in.
  await drag(page, [a, b]);
  const d = await D(page), met = await crossed(page, [line]);
  const wide = met.filter((m) => m.n > 16).map((m) => m.z); // clearly crossed, not grazed
  expect(wide.length).toBeGreaterThan(3);
  for (const z of wide) expect(d.zones[z], `zone ${z}`).not.toBeNull();
  d.zones.forEach((c, z) => c && expect(met.some((m) => m.z === z), `zone ${z} was never touched`).toBe(true));
  expect(d.undo).toBe(undo + 1);
  await btn(page, 'undo').click();
  expect((await D(page)).left).toBe(d.zones.length);
});

test('leaving the canvas breaks the stroke; coming back starts a new one', async ({ page }) => {
  await open(page);
  await lay(page, 4);
  const r = (await D(page)).painting, h = 0.02;
  // In at the top left, out through the top, back in at the top right.
  const a = await at(page, 0.02, h), b = await at(page, 0.98, h), up = r.y - 14;
  const g = await press(page, [a]);
  await g.move({ x: a.x, y: up });
  await g.move({ x: b.x, y: up });
  await g.move(b);
  await g.up();
  await page.waitForTimeout(100);
  const d = await D(page), met = (await crossed(page, [[[0.02, h], [0.02, 0]], [[0.98, h], [0.98, 0]]])).map((m) => m.z);
  const between = (await crossed(page, [[[0.02, h], [0.98, h]]])).map((m) => m.z).filter((z) => !met.includes(z));
  expect(d.zones.some((c) => c)).toBe(true);
  for (const z of between) expect(d.zones[z]).toBeNull();
});

test('an interrupted gesture is recorded once and never goes on by itself', async ({ page }) => {
  await open(page);
  await lay(page, 4);
  const undo = (await D(page)).undo, p = await zoneScreen(page, 0);
  const g = await press(page, [p]);
  await page.locator('#game-canvas').evaluate((c) => {
    const s = (window as any).__THREE_GAME_TEST_HOOKS__.app.paint;
    c.dispatchEvent(new PointerEvent('pointercancel', { pointerId: s.pointer, bubbles: true }));
  });
  let d = await D(page);
  expect(d.drag).toBeNull();
  expect(d.undo).toBe(undo + 1);
  // Moves after the cancel paint nothing.
  const q = await zoneScreen(page, 2);
  await g.move(q);
  await g.up();
  await page.waitForTimeout(100);
  d = await D(page);
  expect(d.zones.filter((c) => c)).toHaveLength(1);
  // The page is hidden in the middle of a stroke: the gesture ends and is already in the save.
  const g2 = await press(page, [q]);
  const saved = await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    return Object.keys(JSON.parse(localStorage.getItem('perfect-hue.save')!).restoration['starry-night'].tints).length;
  });
  expect(saved).toBe(2);
  expect((await D(page)).drag).toBeNull();
  await g2.up();
  expect((await D(page)).undo).toBe(undo + 2);
});

test('resizing or turning the device during a gesture leaves everything aligned', async ({ page }) => {
  await open(page);
  await lay(page, 3);
  await lay(page, 0);
  const size = page.viewportSize()!, total = sum((await D(page)).totals), d0 = await D(page);
  const g = await press(page, [d0.spots[0], d0.middle]);
  await page.setViewportSize({ width: size.height, height: size.width });
  await page.waitForTimeout(400);
  await g.move((await D(page)).middle);
  await g.up();
  await page.waitForTimeout(200);
  // No paint lost, and the pointer still finds paint and zones where they are drawn.
  expect(sum((await D(page)).totals)).toBeCloseTo(total, 2);
  await tap(page, (await D(page)).spots[1]);
  expect((await D(page)).colour).not.toBeNull();
  await tap(page, await zoneScreen(page, 1));
  expect((await D(page)).zones[1]).not.toBeNull();
  await page.setViewportSize(size);
  await page.waitForTimeout(400);
  await tap(page, await zoneScreen(page, 0));
  expect((await D(page)).zones[0]).not.toBeNull();
});

test('no paint in the thumb hole or off the wood; the painting never moves while playing', async ({ page }) => {
  await open(page);
  const d = await D(page), was = d.painting;
  await drag(page, [d.tubes[2], d.hole], 8);
  await page.waitForTimeout(200);
  await lay(page, 3);
  await drag(page, [d.spots[0], d.hole], 10);
  const off = await page.evaluate(() => {
    const s = (window as any).__THREE_GAME_TEST_HOOKS__.app.paint.scene.sim;
    let n = 0;
    for (let i = 0; i < s.total.length; i++) if (s.total[i] > 1e-6 && !s.mask[i]) n++;
    return n;
  });
  expect(off).toBe(0);
  for (const k of ['paint', 'mix']) await btn(page, k).click();
  await tap(page, await zoneScreen(page, 0));
  await page.locator('.ps-hint').click();
  expect((await D(page)).painting).toEqual(was);
});

test('every one of the 53 works opens, shows all its zones and can be finished', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop-chrome', 'data check: one viewport is enough');
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  (page as any).__errors = errors;
  await page.goto('/?nosdk&menu');
  await page.waitForFunction(() => (window as any).__THREE_GAME_TEST_HOOKS__);
  const bad = await page.evaluate(async () => {
    const h = (window as any).__THREE_GAME_TEST_HOOKS__, app = h.app, out: string[] = [];
    app.save.data.settings.reducedMotion = true;
    app.applySettings();
    for (const a of h.db.ARTWORKS) {
      await app.openArtwork(a);
      const p = app.paint, n = p.layer.zones.length;
      if (p.art.id !== a.id) out.push(`${a.id}: not opened`);
      if (a.pigments.some((x: number) => !h.paint().pigments.includes(x))) out.push(`${a.id}: a pigment is missing`);
      if (n !== a.groups.reduce((s: number, g: any) => s + (g.zones?.length ?? 1), 0)) out.push(`${a.id}: zones differ from the catalogue`);
      p.startPour(0, p.home(0), false);
      p.finishPour();
      for (let z = 0; z < n; z++) {
        const at = h.zonePoint(z);
        if (p.layer.zoneAt(at.u, at.v) !== z) out.push(`${a.id}/${z}: point outside its zone`);
        // Screen and image agree: the pointer over that point finds that zone.
        const s = h.paintPoint(at.u, at.v), q = p.scene.pickPainting(s.x, s.y);
        if (!q || Math.hypot(q.u - at.u, q.v - at.v) > 0.002) out.push(`${a.id}/${z}: pointer misses the zone`);
        p.paintZone(z);
      }
      if (!p.layer.complete || !app.save.data.restoration[a.id].completed) out.push(`${a.id}: not finished`);
      app.go('menu');
    }
    return out;
  });
  expect(bad).toEqual([]);
  expect(errors).toEqual([]);
});
