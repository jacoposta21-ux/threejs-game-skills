import { expect, test, type Page } from '@playwright/test';
import { btn, D, drag, lay, paintAll, ready, snap, tap, zoneScreen } from './helpers';

/** The brief of the clarity pass: the player chooses the target, and always sees what is still bare. */
const H = '__THREE_GAME_TEST_HOOKS__';
const openWork = async (page: Page, id: string) => {
  await page.evaluate(async ([H, id]) => {
    const h = (window as any)[H];
    h.app.save.data.stats.tutorialSeen = true;
    await h.app.openArtwork(h.db.artworkById(id));
  }, [H, id]);
  await ready(page);
};
const chip = (page: Page, g: number) => page.locator(`.ps-chip[data-g="${g}"]`);
const target = async (page: Page) => (await D(page)).target;
/** Average difference (0–255) and share of changed pixels between two shots of the painting on the table. */
const table = (page: Page) => page.evaluate((H) => {
  const p = (window as any)[H].app.paint, s = p.scene, r = s.paintingRect(), k = s.renderer.getPixelRatio();
  s.renderer.render(s.scene, s.camera);
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 120;
  const g = c.getContext('2d')!;
  g.drawImage(s.renderer.domElement, r.x * k, r.y * k, r.w * k, r.h * k, 0, 0, 160, 120);
  return Array.from(g.getImageData(0, 0, 160, 120).data);
}, H);
const picture = (page: Page) => page.evaluate((H) => {
  const c = (window as any)[H].app.paint.layer.snapshot(300) as HTMLCanvasElement;
  return Array.from(c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data);
}, H);
const changed = (a: number[], b: number[]) => {
  let n = 0;
  for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 12) n++;
  return n / (a.length / 4);
};

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  (page as any).__errors = errors;
  await page.goto('/?nosdk&menu');
  await page.waitForFunction((H) => (window as any)[H], H);
  await expect(page.locator('#loading')).toBeHidden({ timeout: 15000 });
});
test.afterEach(({ page }) => expect((page as any).__errors).toEqual([]));

test('the chosen target stays chosen: hover, pours, mixing, tools, painting and undo leave it alone', async ({ page }) => {
  test.setTimeout(90_000);
  await openWork(page, 'starry-night');
  expect(await target(page)).toBe(0); // offered, not imposed
  await chip(page, 4).scrollIntoViewIfNeeded();
  await chip(page, 4).click();
  const originals = await page.evaluate((H) => (window as any)[H].db.artworkById('starry-night').groups.map((g: any) => g.original), H);
  const panel = () => page.locator('.ps-orig .ps-sw').evaluate((e) => '#' + getComputedStyle(e).backgroundColor.match(/\d+/g)!.map((x) => (+x).toString(16).padStart(2, '0')).join(''));
  const check = async (what: string) => {
    expect(await target(page), what).toBe(4);
    await expect.poll(panel, { message: what }).toBe(originals[4].toLowerCase());
    await expect(chip(page, 4)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.ps-chip[aria-pressed="true"]')).toHaveCount(1);
  };
  await check('chip');
  const other = (await D(page)).zones.map((_, z) => z);
  const foreign = await page.evaluate((H) => (window as any)[H].app.paint.layer.zones.findIndex((z: any) => z.g === 0), H);
  const p = await zoneScreen(page, foreign);
  await page.mouse.move(p.x, p.y, { steps: 4 });
  await page.waitForTimeout(150);
  await check('hover');
  await lay(page, 3);
  await lay(page, 0);
  await check('two pours');
  let d = await D(page);
  await drag(page, [d.spots[0], d.middle, d.spots[1], d.middle], 4);
  await check('mixing');
  for (const t of ['paint', 'mix', 'paint']) await btn(page, t).click();
  await check('tools');
  // Another colour's area, painted with a colour that is not its own: accepted.
  await tap(page, p);
  d = await D(page);
  expect(d.zones[foreign]).toBe(d.colour);
  expect(other.length).toBe(d.zones.length);
  await check('painting elsewhere');
  await btn(page, 'undo').click();
  await check('undo');
});

test('the pipette chooses a colour from the painting and paints nothing', async ({ page }) => {
  await openWork(page, 'starry-night');
  await lay(page, 3);
  await btn(page, 'paint').click();
  const before = await D(page);
  const z = await page.evaluate((H) => { const l = (window as any)[H].app.paint.layer; return l.zones.reduce((b: number, x: any, i: number) => (x.g === 3 && (b < 0 || x.n > l.zones[b].n) ? i : b), -1); }, H);
  await btn(page, 'pick').click();
  await expect(btn(page, 'pick')).toHaveAttribute('aria-pressed', 'true');
  await tap(page, await zoneScreen(page, z));
  const d = await D(page);
  expect(d.target).toBe(3);
  expect(d.picking).toBe(false);
  expect(d.zones).toEqual(before.zones);
  expect(d.colour).toBe(before.colour);
  expect(d.undo).toBe(before.undo);
  expect(d.mode).toBe('paint');
  // The next tap paints again; Escape puts the pipette down without leaving.
  await tap(page, await zoneScreen(page, z));
  expect((await D(page)).zones[z]).toBe(before.colour);
  await page.keyboard.press('i');
  expect((await D(page)).picking).toBe(true);
  await page.keyboard.press('Escape');
  expect((await D(page)).picking).toBe(false);
  expect((await snap(page)).screen).toBe('paint');
});

test('a colour is done when every one of its areas has paint, whatever the paint', async ({ page }) => {
  await openWork(page, 'fine-wind');
  const groups: number[] = await page.evaluate((H) => (window as any)[H].app.paint.layer.zones.map((z: any) => z.g), H);
  const g = groups.find((x) => groups.filter((y) => y === x).length > 1)!, zones = groups.flatMap((x, i) => (x === g ? [i] : []));
  await lay(page, 4);
  await chip(page, g).click();
  await expect(chip(page, g)).toHaveAttribute('aria-label', /not started/);
  for (const [k, z] of zones.entries()) {
    for (let r = 0; r < 3 && !(await D(page)).zones[z]; r++) await tap(page, await zoneScreen(page, z));
    const last = k === zones.length - 1;
    await expect(chip(page, g)).toHaveAttribute('aria-label', last ? /: painted$/ : new RegExp(`${k + 1} of ${zones.length} areas`));
    await expect(chip(page, g)).toHaveClass(last ? /done/ : /part/);
  }
  expect(await target(page)).toBe(g); // finishing it does not move the choice
  await expect(page.locator('.ps-prog-txt')).toHaveText(`${(await D(page)).left} areas left`);
  await btn(page, 'undo').click();
  await expect(chip(page, g)).toHaveClass(/part/);
});

test('Show unpainted marks grey, white, black and dark works alike, and stays until it is turned off', async ({ page }) => {
  test.setTimeout(120_000);
  for (const [work, tube] of [['fine-wind', 0], ['potato-eaters', 1], ['starry-night', 1]] as const) {
    await openWork(page, work);
    await lay(page, tube);
    const zone = await page.evaluate((H) => { const z = (window as any)[H].app.paint.layer.zones; return z.reduce((b: number, x: any, i: number) => (x.n > z[b].n ? i : b), 0); }, H);
    // Grey put there on purpose is paint too.
    if (work === 'potato-eaters') await page.evaluate((H) => (window as any)[H].app.paint.setColour({ rgb: [0.42, 0.42, 0.42], hex: '#6B6B6B', mix: [] }), H);
    await tap(page, await zoneScreen(page, zone));
    await page.waitForTimeout(work === 'fine-wind' ? 2600 : 1800);
    const shares = async () => page.evaluate(([H, z]) => {
      // Share of pixels that change with the marks, in painted and in bare areas.
      const p = (window as any)[H as string].app.paint, s = p.scene, l = p.layer, r = s.paintingRect(), k = s.renderer.getPixelRatio();
      const shot = (v: number) => {
        l.setLeft(v);
        s.renderer.render(s.scene, s.camera);
        const c = document.createElement('canvas');
        c.width = Math.round(r.w);
        c.height = Math.round(r.h);
        const g = c.getContext('2d', { willReadFrequently: true })!;
        g.drawImage(s.renderer.domElement, r.x * k, r.y * k, r.w * k, r.h * k, 0, 0, c.width, c.height);
        return g.getImageData(0, 0, c.width, c.height);
      };
      const a = shot(0), b = shot(1);
      l.setLeft(+p.marks);
      const n = { painted: [0, 0], bare: [0, 0] };
      for (let y = 6; y < a.height - 6; y += 2) for (let x = 6; x < a.width - 6; x += 2) {
        const at = s.pickPainting(r.x + x, r.y + y);
        if (!at) continue;
        const id = l.zoneAt(at.u, at.v), i = (y * a.width + x) * 4, o = id === z ? n.painted : n.bare;
        // Only well inside an area: at the borders the two blend.
        if ([[3, 0], [-3, 0], [0, 3], [0, -3], [6, 0], [-6, 0], [0, 6], [0, -6]].some(([dx, dy]) => { const q = s.pickPainting(r.x + x + dx, r.y + y + dy); return !q || l.zoneAt(q.u, q.v) !== id; })) continue;
        o[1]++;
        if (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]) > 24) o[0]++;
      }
      return { painted: n.painted[0] / Math.max(1, n.painted[1]), bare: n.bare[0] / Math.max(1, n.bare[1]) };
    }, [H, zone] as const);
    const s = await shares();
    expect(s.bare, `${work}: bare areas are marked`).toBeGreaterThan(0.45);
    expect(s.painted, `${work}: painted areas are clean (their blended borders apart)`).toBeLessThan(0.05);
  }
  await btn(page, 'left').click();
  await expect(btn(page, 'left')).toHaveAttribute('aria-pressed', 'true');
  await btn(page, 'mix').click();
  await btn(page, 'paint').click();
  await page.waitForTimeout(5200);
  expect((await D(page)).marks).toBe(1);
  await btn(page, 'undo').click();
  expect((await D(page)).marks).toBe(1);
  // The choice is remembered.
  await page.waitForTimeout(700);
  await page.reload();
  await page.waitForFunction((H) => (window as any)[H], H);
  await openWork(page, 'starry-night');
  expect((await D(page)).marks).toBe(1);
  await expect(btn(page, 'left')).toHaveAttribute('aria-pressed', 'true');
  await btn(page, 'left').click();
  expect((await D(page)).marks).toBe(0);
});

test('Next unpainted goes through the chosen colour first, then moves the target openly', async ({ page }) => {
  await openWork(page, 'fine-wind');
  await lay(page, 4);
  await chip(page, 1).click();
  const of = (z: number) => page.evaluate(([H, z]) => (window as any)[H as string].app.paint.layer.groupOf(z), [H, z] as const);
  for (let guard = 0; guard < 6 && (await D(page)).groups[1].done < (await D(page)).groups[1].all; guard++) {
    await btn(page, 'next').click();
    const d = await D(page);
    expect(await of(d.zone)).toBe(1);
    expect(d.zones[d.zone]).toBeNull();
    await tap(page, await zoneScreen(page, d.zone));
  }
  expect(await target(page)).toBe(1);
  await btn(page, 'next').click();
  const d = await D(page);
  expect(d.target).not.toBe(1);
  expect(await of(d.zone)).toBe(d.target);
  await expect(page.locator('.ps-pin')).toHaveText(String(d.target + 1));
});

test('guides live on the table only: pictures, versions and the finale never show them', async ({ page }) => {
  test.setTimeout(90_000);
  await openWork(page, 'fine-wind');
  await lay(page, 4);
  await tap(page, await zoneScreen(page, 0));
  await page.waitForTimeout(2200);
  const plainTable = await table(page), plain = await picture(page);
  // Everything on at once: target, outline under the pointer, marks, original, light.
  await chip(page, 2).click();
  await btn(page, 'left').click();
  await page.evaluate((H) => { const l = (window as any)[H].app.paint.layer; l.setHover(1); l.setShine(0.5); }, H);
  expect(changed(plainTable, await table(page))).toBeGreaterThan(0.1);
  expect(await picture(page)).toEqual(plain);
  // A failure while drawing a picture never leaves the table without its guides.
  const kept = await page.evaluate((H) => {
    const l = (window as any)[H].app.paint.layer, r = l.renderer, was = r.readRenderTargetPixels;
    r.readRenderTargetPixels = () => { throw new Error('lost'); };
    try { l.snapshot(100); } catch { /* expected */ }
    r.readRenderTargetPixels = was;
    return [l.material.uniforms.uLeft.value, l.material.uniforms.uTable.value, r.getRenderTarget()];
  }, H);
  expect(kept).toEqual([1, 1, null]);
  // The finished picture in the finale and in the museum is the same with and without the marks.
  await page.evaluate((H) => (window as any)[H].app.paint.layer.setShine(0), H);
  await paintAll(page);
  await expect(page.locator('.paint-finale')).toBeVisible({ timeout: 15000 });
  const [a, b] = await page.evaluate((H) => {
    const p = (window as any)[H].app.paint, shown = document.querySelector('.pf-reveal canvas.pf-img') as HTMLCanvasElement;
    p.layer.setLeft(0);
    p.layer.setAim(-1);
    const clean = p.layer.snapshot(900) as HTMLCanvasElement, px = (c: HTMLCanvasElement) => Array.from(c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data);
    return [px(shown), px(clean)];
  }, H);
  expect(changed(a, b)).toBe(0);
});

test('chips: 3 to 20 colours, all reachable by finger and keyboard, never under another control', async ({ page }) => {
  test.setTimeout(90_000);
  for (const work of ['fine-wind', 'wanderer', 'pearl-earring', 'mona-lisa', 'earthly-delights', 'school-of-athens']) {
    await openWork(page, work);
    const n = await page.locator('.ps-chip').count();
    expect(n).toBe(await page.evaluate(([H, w]) => (window as any)[H].db.artworkById(w).groups.length, [H, work]));
    const vp = page.viewportSize()!;
    for (const i of [n - 1, 0, Math.floor(n / 2)]) {
      await chip(page, i).scrollIntoViewIfNeeded();
      await page.waitForTimeout(60);
      const b = (await chip(page, i).boundingBox())!;
      expect(Math.min(b.width, b.height), work).toBeGreaterThanOrEqual(43.9);
      expect(b.y + b.height).toBeLessThanOrEqual(vp.height);
      await chip(page, i).click();
      expect(await target(page)).toBe(i);
    }
    // Arrows, Home and End walk along the row; Enter chooses.
    await chip(page, 0).focus();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    expect(await target(page)).toBe(n - 1);
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Space');
    expect(await target(page)).toBe(n - 2);
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    // Painting, chips, panel and tools are apart, and nothing scrolls the page.
    const over = await page.evaluate(() => {
      const R = (s: string) => [...document.querySelectorAll(s)].map((e) => ({ s, r: e.getBoundingClientRect() })).filter((x) => x.r.width > 0);
      const all = [...R('.ps-card'), ...R('.ps-look .ps-pill'), ...R('.ps-tool'), ...R('.ps-info'), ...R('.ps-head'), ...R('.ps-top .icon-btn')];
      const p = (window as any).__THREE_GAME_TEST_HOOKS__.paint().painting;
      all.push({ s: 'painting', r: new DOMRect(p.x, p.y, p.w, p.h) });
      const bad: string[] = [];
      all.forEach((a, i) => all.slice(i + 1).forEach((b) => {
        const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (w > 1.5 && h > 1.5) bad.push(`${a.s} / ${b.s}: ${w.toFixed(0)}×${h.toFixed(0)}`);
      }));
      const root = document.documentElement;
      if (root.scrollHeight > innerHeight || root.scrollWidth > innerWidth) bad.push('page scrolls');
      return bad;
    });
    expect(over, work).toEqual([]);
  }
});

test('the paint appears where the brush passes, and the area fills when the gesture ends', async ({ page }) => {
  await openWork(page, 'fine-wind');
  await page.evaluate((H) => { const s = (window as any)[H].app.save.data.settings; s.reducedMotion = false; (window as any)[H].app.applySettings(); }, H);
  // Drive the layer by hand: the look must not depend on how fast this machine is.
  const r = await page.evaluate((H) => {
    const l = (window as any)[H].app.paint.layer, z = l.zoneAt(0.7, 0.62), cell = (u: number, v: number) => (Math.round(v * l.bh) * l.bw + Math.round(u * l.bw)) * 2;
    l.begin();
    l.paint(z, '#C04030', true);
    for (let i = 0; i < 6; i++) l.stamp(0.6 + i * 0.03, 0.62, 0.63 + i * 0.03, 0.62, 0.02);
    const st = () => l.state[(2 * 256 + z) * 4 + 3], during = { state: st(), on: l.brush[cell(0.7, 0.62)], off: l.brush[cell(0.7, 0.75)], held: l.held.size };
    // No gaps along the path, however few the events.
    let gaps = 0;
    for (let u = 0.61; u < 0.77; u += 0.004) if (l.brush[cell(u, 0.62)] < 60 && l.brush[cell(u, 0.625)] < 60) gaps++;
    const step = l.end(0.3), near = l.brush[cell(0.7, 0.65) + 1], far = l.brush[cell(0.7, 0.8) + 1];
    l.update(0.05);
    const later = st();
    for (let i = 0; i < 60; i++) l.update(0.05);
    return { during, gaps, steps: step.size, near, far, later, end: st(), held: l.held.size };
  }, H);
  expect(r.during.state).toBe(0);
  expect(r.during.on).toBeGreaterThan(80);
  expect(r.during.off).toBe(0);
  expect(r.during.held).toBe(1);
  expect(r.gaps).toBe(0);
  expect(r.steps).toBe(1);
  expect(r.far).toBeGreaterThan(r.near); // the colour runs outwards from the stroke
  expect(r.later).toBeGreaterThan(0);
  expect(r.end).toBe(2);
  expect(r.held).toBe(0);
});

test('praise is for close mixes only, not for a pure blue against a greyish one', async ({ page }) => {
  await openWork(page, 'fine-wind');
  await chip(page, 0).click();
  const word = (hex: string) => page.evaluate(async (hex) => {
    const s = (window as any).__THREE_GAME_TEST_HOOKS__.app.paint, n = parseInt(hex.slice(1), 16);
    s.simBox.classList.remove('pop');
    s.near = 0;
    s.setColour({ hex, rgb: [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255], mix: s.pure(0).mix });
    s.praise();
    return s.simBox.classList.contains('pop');
  }, hex);
  expect(await word('#0050C8')).toBe(false);
  expect(await word('#3A5C88')).toBe(true);
});
