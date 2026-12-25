import { expect, test } from '@playwright/test';
import { btn, D, lay, snap } from './helpers';

/** The painter's table: its two desks, the shadows that follow things, and what never leaves it. */
const H = '__THREE_GAME_TEST_HOOKS__';
const desks: string[] = [];

test.beforeEach(async ({ page }) => {
  desks.length = 0;
  page.on('request', (r) => { const m = /desk-(landscape|portrait)/.exec(r.url()); if (m) desks.push(m[1]); });
  await page.goto('/?nosdk&menu');
  await page.waitForFunction((h) => !!(window as any)[h], H);
  await expect(page.locator('#loading')).toBeHidden({ timeout: 15000 });
  await page.evaluate((h) => (window as any)[h].setState('paint'), H);
});

test('the desk follows the shape of the window, and each picture is fetched once', async ({ page }) => {
  const size = page.viewportSize()!, name = () => page.evaluate((h) => (window as any)[h].app.paint.scene.deskName, H);
  const first = size.width >= size.height ? 'landscape' : 'portrait', other = first === 'landscape' ? 'portrait' : 'landscape';
  await expect.poll(name).toBe(first);
  // Only the one in view.
  expect(desks).toEqual([first]);
  const before = (await snap(page)).progress;
  await page.setViewportSize({ width: size.height, height: size.width });
  await expect.poll(name).toBe(other);
  await page.setViewportSize(size);
  await expect.poll(name).toBe(first);
  await page.setViewportSize({ width: size.height, height: size.width });
  await expect.poll(name).toBe(other);
  expect([...desks].sort()).toEqual(['landscape', 'portrait']);
  // The picture covers the window in its own proportions, centred.
  const k = await page.evaluate((h) => {
    const s = (window as any)[h].app.paint.scene, d = s.desk, i = d.image;
    return { stretch: (i.width * d.repeat.x) / (i.height * d.repeat.y) / (s.w / s.h), x: d.offset.x * 2 + d.repeat.x, y: d.offset.y * 2 + d.repeat.y, min: Math.max(d.repeat.x, d.repeat.y) };
  }, H);
  expect(k.stretch).toBeCloseTo(1, 3);
  expect(k.x).toBeCloseTo(1, 5);
  expect(k.y).toBeCloseTo(1, 5);
  expect(k.min).toBeCloseTo(1, 5);
  expect((await snap(page)).progress).toEqual(before);
});

/** Where a tube, its shadow and the light are: offsets of the shadow on the table, x right, z down. */
const shadowOf = (page: any, i: number) => page.evaluate(([h, i]: [string, number]) => {
  const t = (window as any)[h].app.paint.scene.tubes[i], m = t.shadow.mesh, u = m.material.uniforms, p = m.geometry.parameters, a = m.rotation.y;
  const lx = u.uFar.value.x * p.width * m.scale.x, lz = -u.uFar.value.y * p.height * m.scale.z;
  return {
    apart: Math.hypot(m.position.x - t.mesh.position.x, m.position.z - t.mesh.position.z) + Math.abs(a - t.mesh.rotation.y) + Math.abs(m.scale.x - t.mesh.scale.x),
    x: lx * Math.cos(a) + lz * Math.sin(a), z: -lx * Math.sin(a) + lz * Math.cos(a), wide: u.uK.value.z, near: u.uK.value.x,
  };
}, [H, i]);

test('shadows stay with what throws them, fall away from the window and open when it is lifted', async ({ page }) => {
  const rest = await shadowOf(page, 1);
  expect(rest.apart).toBeLessThan(1e-6);
  expect(rest.x).toBeGreaterThan(0.02);
  expect(rest.z).toBeGreaterThan(0.02);
  expect(rest.wide).toBe(0);
  await page.evaluate((h) => { const s = (window as any)[h].app.paint.scene; s.setTube(1, s.gridToWorld(90, 80), 0.5); }, H);
  await expect.poll(async () => (await shadowOf(page, 1)).wide, { timeout: 10000 }).toBe(1);
  const up = await shadowOf(page, 1);
  expect(up.apart).toBeLessThan(1e-6);
  // The tube has turned in the hand; the light has not.
  expect(up.x / up.z).toBeCloseTo(rest.x / rest.z, 3);
  expect(up.x).toBeGreaterThan(rest.x * 3);
  expect(up.near).toBeLessThan(rest.near / 2);
  // Turning the phone while it is in the air.
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: size.height, height: size.width });
  await page.waitForTimeout(400);
  expect((await shadowOf(page, 1)).apart).toBeLessThan(1e-6);
  await page.evaluate((h) => (window as any)[h].app.paint.scene.setTube(1, null), H);
  await expect.poll(async () => (await shadowOf(page, 1)).wide, { timeout: 10000 }).toBe(0);
});

test('neither shadows nor tools reach the finished picture', async ({ page }) => {
  await page.evaluate((h) => (window as any)[h].setState('painting'), H);
  const same = await page.evaluate((h) => {
    const p = (window as any)[h].app.paint, s = p.scene, shot = () => { const c = p.layer.snapshot(300); return c.getContext('2d').getImageData(0, 0, c.width, c.height).data; };
    s.setActive('brush');
    s.setHand('brush', s.paintingToWorld(0.5, 0.4), true, false);
    s.setTube(0, s.paintingToWorld(0.4, 0.5), 1);
    for (let i = 0; i < 30; i++) s.frame(0.05);
    const a = shot();
    s.setTube(0, null);
    s.setActive(null);
    s.release();
    for (let i = 0; i < 30; i++) s.frame(0.05);
    const b = shot();
    return a.length > 0 && a.every((v: number, i: number) => v === b[i]);
  }, H);
  expect(same).toBe(true);
});

test('the cloth wipes the palette; Undo brings the paint back', async ({ page }) => {
  await lay(page, 1);
  const total = (await D(page)).totals.reduce((a, b) => a + b, 0);
  expect(total).toBeGreaterThan(0.2);
  await btn(page, 'clean').click();
  expect((await D(page)).totals.reduce((a, b) => a + b, 0)).toBe(0);
  // The cloth passes and goes: nothing is left moving, and nothing is left in view.
  await expect.poll(() => page.evaluate((h) => { const s = (window as any)[h].app.paint.scene; return !s.rag.visible && !s.wiping && s.colorTex.image.data.every((v: number, i: number) => i % 4 !== 3 || v === 0); }, H), { timeout: 10000 }).toBe(true);
  await btn(page, 'undo').click();
  expect((await D(page)).totals.reduce((a, b) => a + b, 0)).toBeCloseTo(total, 2);
});
