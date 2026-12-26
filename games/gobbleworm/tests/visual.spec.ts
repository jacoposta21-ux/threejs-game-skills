import { expect, test, type Page } from '@playwright/test';

const diag = (page: Page) => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__!);
function watch(page: Page): string[] { const e: string[] = []; page.on('pageerror', (x) => e.push(x.message)); page.on('console', (m) => { if (m.type() === 'error') e.push(m.text()); }); return e; }
async function boot(page: Page, q = ''): Promise<void> { await page.goto(`/${q}`); await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 5); }
const game = (page: Page, code: string) => page.evaluate((c) => new Function('g', c)(window.__THREE_GAME_TEST_HOOKS__!.game), code);

test('new player lands in gameplay, steers, eats and leaps with real input', async ({ page }, info) => {
  const errors = watch(page); await boot(page);
  const a = await diag(page); expect(a.phase).toBe('play');
  if (info.project.name.includes('mobile')) {
    const cdp = await page.context().newCDPSession(page), at = (x: number, y: number) => [{ x, y, id: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(120, 500) });
    for (let i = 1; i < 7; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(120, 500 - i * 10) });
    await page.waitForTimeout(1500);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect(await page.locator('#stick').isVisible()).toBe(false);
    await page.locator('#leap').tap({ force: true });
  } else { await page.keyboard.down('KeyW'); await page.waitForTimeout(1500); await page.keyboard.up('KeyW'); await page.keyboard.press('Space'); }
  await expect.poll(async () => (await diag(page)).airborne).toBe(true);
  const b = await diag(page); expect(b.player.position.z).toBeLessThan(a.player.position.z - 5); expect(b.eaten).toBeGreaterThan(3);
  expect(errors).toEqual([]);
});

test('hunger ends the run, an upgrade can be bought, progress survives reload, retry works', async ({ page }) => {
  const errors = watch(page); await boot(page);
  await game(page, 'g.gold = 500; g.time = 0.2;');
  await expect(page.locator('#shop')).toBeVisible({ timeout: 15_000 });
  const up = page.locator('#ups button').first(); await up.click(); await expect(up.locator('small')).toHaveText('1');
  await page.reload(); await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 5);
  expect(await game(page, 'return g.save.up[0]')).toBe(1); expect(await game(page, 'return g.save.runs')).toBe(1);
  await game(page, 'g.time = 0.2;'); await expect(page.locator('#shop')).toBeVisible({ timeout: 15_000 });
  await page.locator('#play').click({ force: true }); await expect.poll(async () => (await diag(page)).phase).toBe('play');
  expect(errors).toEqual([]);
});

test('pause freezes the clock; landmark kill unlocks the next island', async ({ page }) => {
  const errors = watch(page); await boot(page);
  await page.locator('#btn-pause').click(); const t0 = (await diag(page)).time; await page.waitForTimeout(500); expect((await diag(page)).time).toBe(t0);
  await page.locator('#resume').click();
  await game(page, 'const l = g.world.landmark; l.hp = 1; g.worm.reset(l.x, l.z + 3);');
  await expect.poll(() => game(page, 'return g.world.landmark.state')).toBeGreaterThan(0);
  await game(page, 'g.time = 0.1;'); await expect(page.locator('#shop')).toBeVisible({ timeout: 15_000 });
  expect(await game(page, 'return [g.save.unlocked, g.save.island]')).toEqual([1, 1]);
  await expect(page.locator('#isles button').nth(1)).toBeEnabled(); await expect(page.locator('#isles button').nth(2)).toBeDisabled();
  expect(errors).toEqual([]);
});

test('cannon shell costs time on the ground and misses in the air', async ({ page }) => {
  await boot(page);
  const r = await page.evaluate(() => {
    const h = window.__THREE_GAME_TEST_HOOKS__!; h.seed(3); h.setState('active-play-1'); h.setPausedForScreenshot(true); const g = h.game as any; const out: number[] = [];
    for (const air of [false, true]) { g.phase = 'play'; g.time = 30; g.worm.leapT = -1; g.worm.cool = 0; g.shells.forEach((s: any) => { s.on = false; }); g.world.cannons.forEach((c: any) => { c.cool = 99; }); Object.assign(g.shells[0], { on: true, t: 0.99, dur: 1, r: 4, x: g.worm.x, z: g.worm.z }); if (air) g.worm.leap(); const b = g.time; g.step(1 / 60, 0, 0, false); g.step(1 / 60, 0, 0, false); out.push(b - g.time); }
    return out;
  });
  expect(r[0]).toBeGreaterThan(3); expect(r[1]).toBeLessThan(1);
});

test('CrazyGames SDK: init, gameplay events, cloud save and portal mute', async ({ page }) => {
  const errors = watch(page);
  await page.route('https://sdk.crazygames.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: `
    window.__calls=[];const c=(n)=>(...a)=>{window.__calls.push(n)};const st={};
    window.CrazyGames={SDK:{environment:'local',init:async()=>{c('init')()},game:{gameplayStart:c('start'),gameplayStop:c('stop'),loadingStart:c('loadStart'),loadingStop:c('loadStop'),happytime:c('happy'),settings:{muteAudio:false},addSettingsChangeListener:(l)=>{window.__settings=l}},
    ad:{hasAdblock:async()=>false,requestAd:(k,cb)=>{c('ad:'+k)();cb.adError({code:'adsDisabled'})}},data:{getItem:(k)=>st[k]??null,setItem:(k,v)=>{st[k]=v;c('save')()}},user:{systemInfo:{locale:'it-IT',device:{type:'desktop'}}}}};` }));
  await boot(page, '?useLocalSdk=true');
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('it');
  await page.locator('#btn-pause').click(); await page.locator('#resume').click(); await game(page, 'g.gold = 90; g.time = 0.1;');
  await expect(page.locator('#shop')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#x2')).toBeHidden(); // Basic Launch build must not show dead rewarded buttons
  const calls = await page.evaluate(() => (window as any).__calls as string[]);
  expect(calls.filter((c) => c !== 'save')).toEqual(['init', 'loadStart', 'start', 'loadStop', 'stop', 'start', 'stop']); expect(calls).toContain('save'); expect(calls.some((c) => c.startsWith('ad:'))).toBe(false);
  await page.evaluate(() => (window as any).__settings({ muteAudio: true }));
  expect(errors).toEqual([]);
});

test('HUD and shop stay on screen with 11px+ text at portal sizes', async ({ page }, info) => {
  await boot(page, '?lang=de');
  const sizes = info.project.name.includes('mobile') ? [[390, 664], [360, 640]] : [[800, 450], [821, 462], [907, 510], [1080, 607], [1920, 1080]];
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    for (const state of ['active-play-0', 'shop-1']) {
      await page.evaluate((s) => { window.__THREE_GAME_TEST_HOOKS__!.setState(s); }, state); await page.waitForTimeout(450);
      const bad = await page.evaluate(() => {
        const out: string[] = [], root = document.querySelector('#shop:not([hidden])') ?? document.querySelector('#hud')!;
        root.querySelectorAll<HTMLElement>('button, span, b, small, label, li, h2, i').forEach((e) => {
          if (e.closest('#pops,#arrow,#hp,#hint') || !e.offsetParent || !e.textContent?.trim()) return; const r = e.getBoundingClientRect(); if (!r.width) return;
          if (r.left < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.top < -1) out.push(`off ${e.id || e.textContent} ${r.left | 0},${r.top | 0},${r.right | 0},${r.bottom | 0}`);
          if (parseFloat(getComputedStyle(e).fontSize) < 11) out.push(`tiny ${e.textContent}`); if (e.tagName === 'BUTTON' && e.scrollWidth > e.clientWidth + 1) out.push(`clip ${e.textContent}`);
        });
        return out;
      });
      expect(bad, `${width}x${height} ${state}`).toEqual([]);
    }
  }
});
