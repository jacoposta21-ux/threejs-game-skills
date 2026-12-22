/**
 * Initial load, memory and frame cadence of the PRODUCTION build (vite preview on :5190),
 * on a desktop profile and an emulated phone (iPhone 13 viewport/touch, 4× CPU slowdown,
 * "fast 4G"-like network: 9 Mbit/s down, 1.5 up, 60 ms RTT, cache disabled).
 * Memory growth across many paintings uses the dev server (:5188) test hooks.
 * Usage: PW_CHROMIUM=/path node tools/measure-load.cjs  → prints JSON (nothing estimated)
 */
const { chromium, devices } = require('playwright');
const PROFILES = {
  desktop: { ctx: { viewport: { width: 1366, height: 768 } }, cpu: 1, net: null },
  'phone (emulated)': { ctx: { ...devices['iPhone 13'] }, cpu: 4, net: { offline: false, latency: 60, downloadThroughput: (9e6 / 8), uploadThroughput: (1.5e6 / 8) } },
};
const heap = async (cdp) => {
  await cdp.send('HeapProfiler.collectGarbage');
  const m = (await cdp.send('Performance.getMetrics')).metrics;
  const g = (n) => m.find((x) => x.name === n)?.value ?? 0;
  return { jsHeapUsedMB: +(g('JSHeapUsedSize') / 1048576).toFixed(1), domNodes: g('Nodes') };
};
const ticks = (p, ms) => p.evaluate((ms) => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < ms) requestAnimationFrame(f); else res(+(n / ((performance.now() - t0) / 1000)).toFixed(1)); }; requestAnimationFrame(f); }), ms);

(async () => {
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const out = {};
  for (const [name, prof] of Object.entries(PROFILES)) {
    const ctx = await b.newContext({ ...prof.ctx, userAgent: undefined });
    const p = await ctx.newPage();
    const cdp = await ctx.newCDPSession(p);
    await cdp.send('Performance.enable');
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    if (prof.net) await cdp.send('Network.emulateNetworkConditions', prof.net);
    if (prof.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: prof.cpu });
    let bytes = 0;
    cdp.on('Network.loadingFinished', (e) => (bytes += e.encodedDataLength));
    const t0 = Date.now();
    await p.goto('http://127.0.0.1:5190/?nosdk');
    const dcl = Date.now() - t0;
    await p.locator('#loading').waitFor({ state: 'hidden', timeout: 120000 });
    const ready = Date.now() - t0;
    const nav = await p.evaluate(() => { const n = performance.getEntriesByType('navigation')[0]; const fcp = performance.getEntriesByName('first-contentful-paint')[0]; return { fcp: fcp ? Math.round(fcp.startTime) : null, domContentLoaded: Math.round(n.domContentLoadedEventEnd) }; });
    const bootBytes = bytes;
    const menuHeap = await heap(cdp);
    const menuTicks = await ticks(p, 3000);
    // Open the first painting with a real click and wait until it is shown.
    const t1 = Date.now();
    await p.getByRole('button', { name: /Begin Restoration|Continue Restoration/ }).click();
    await p.locator('.restore .art-canvas').waitFor({ state: 'visible' });
    await p.waitForFunction(() => !document.querySelector('.toast'), null, { timeout: 30000 }).catch(() => undefined);
    const openMs = Date.now() - t1;
    await p.waitForTimeout(3500);
    const restTicks = await ticks(p, 3000);
    const restoreHeap = await heap(cdp);
    const gpu = await p.evaluate(() => { const c = document.createElement('canvas').getContext('webgl'); const d = c.getExtension('WEBGL_debug_renderer_info'); return d ? c.getParameter(d.UNMASKED_RENDERER_WEBGL) : c.getParameter(c.RENDERER); });
    out[name] = {
      viewport: `${p.viewportSize().width}x${p.viewportSize().height}`, dpr: await p.evaluate(() => devicePixelRatio), cpuSlowdown: prof.cpu, network: prof.net ? '9 Mbit/s, 60 ms RTT' : 'localhost', gpu,
      firstContentfulPaintMs: nav.fcp, domContentLoadedMs: nav.domContentLoaded, playableMenuMs: ready, transferredAtBootKB: Math.round(bootBytes / 1024),
      openFirstPaintingMs: openMs, transferredAfterFirstPaintingKB: Math.round(bytes / 1024),
      menuRafPerSec: menuTicks, restoreRafPerSecAtRest: restTicks, heapMenu: menuHeap, heapRestoring: restoreHeap,
    };
    console.error(name, JSON.stringify(out[name]));
    await ctx.close();
  }
  // Memory across 12 paintings opened and left in turn (dev server, desktop).
  const ctx = await b.newContext({ viewport: { width: 1366, height: 768 } });
  const p = await ctx.newPage();
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Performance.enable');
  await p.goto('http://127.0.0.1:5188/?nosdk');
  await p.waitForFunction(() => window.__THREE_GAME_TEST_HOOKS__);
  const series = [];
  for (let i = 0; i < 12; i++) {
    await p.evaluate(async (i) => {
      const h = window.__THREE_GAME_TEST_HOOKS__;
      const a = h.db.ARTWORKS[i];
      a && (h.app.save.data.restoration[a.id] ??= { groups: {}, jars: {}, current: 0, started: '' });
      await h.setState('museum');
      await h.app.openArtwork(a, 'restore');
      await new Promise((r) => setTimeout(r, 700));
      await h.setState('museum');
    }, i);
    if (i === 0 || i === 5 || i === 11) series.push({ paintingsOpened: i + 1, ...(await heap(cdp)) });
  }
  out['memory over 12 paintings (dev build)'] = series;
  console.log(JSON.stringify(out, null, 1));
  await b.close();
})();
