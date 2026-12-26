/**
 * Layout sweep across the target resolutions: screenshots plus measured checks
 * (no page overflow, palette, tubes and tools clear of the HUD and on screen,
 * finger-sized spacing, accessible names). Usage (dev server on :5188):
 *   PW_CHROMIUM=/path/to/chromium node tools/viewport-sweep.cjs artifacts/pass-N/viewports
 */
const { chromium } = require('playwright');
const fs = require('fs');
const VIEWPORTS = [[1920, 1080], [1366, 768], [1280, 720], [1024, 768], [800, 450], [768, 1024], [844, 390], [667, 375], [390, 844], [375, 667], [360, 640], [907, 510]];
// [label, art id, all works finished]: few pigments and zones; many zones; the tallest work; every pigment unlocked.
const CASES = [['first-work', 'sunflowers', false], ['many-zones', 'moulin-galette', false], ['portrait-work', 'pearl-earring', false], ['tallest', 'mona-lisa', false], ['all-unlocked', 'starry-night', true]];
const out = process.argv[2] || 'artifacts/pass-15/viewports';
async function sweep(b, [w, h]) {
  const report = [], errors = [];
  const touch = w < 1000;
  const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(String(e)));
  await p.goto('http://127.0.0.1:5188/?nosdk&menu');
  await p.waitForFunction(() => window.__THREE_GAME_TEST_HOOKS__);
  for (const [label, id, all] of CASES) {
    const r = await p.evaluate(async ([id, all]) => {
      const H = window.__THREE_GAME_TEST_HOOKS__, app = H.app;
      for (const a of H.db.ARTWORKS) if (all) H.put(a.id, 99); else delete app.save.data.restoration[a.id];
      if (!all) H.put(id, 2);
      app.save.data.stats.tutorialSeen = true;
      await app.openArtwork(H.db.artworkById(id));
      await new Promise((r) => setTimeout(r, 900));
      document.querySelectorAll('.toast').forEach((t) => t.remove());
      const d = H.paint();
      const box = (s) => document.querySelector(s).getBoundingClientRect();
      const top = box('.ps-top'), info = box('.ps-info'), bar = box('.ps-bar');
      const R = (b) => ({ l: b.left ?? b.x, t: b.top ?? b.y, r: b.right ?? b.x + b.w, b: b.bottom ?? b.y + b.h });
      const apart = (a, b, m) => a.r <= b.l + m || b.r <= a.l + m || a.b <= b.t + m || b.b <= a.t + m;
      const w = d.tubes[0].w, table = [R(d.painting), R(d.palette), { l: d.tubes[0].x - w / 2, r: d.tubes.at(-1).x + w / 2, t: d.tubes[0].y - Math.min(w, 96) * 0.75, b: d.tubes[0].y + Math.min(w, 96) * 0.75 }];
      const hud = [top, info, ...[...document.querySelectorAll('.ps-bar button, .ps-card, .ps-look button')].map((x) => x.getBoundingClientRect())].map(R);
      const covered = table.flatMap((t, i) => hud.filter((q) => !apart(t, q, 9)).map(() => ['painting', 'palette', 'tubes'][i]));
      const buttons = [...document.querySelectorAll('.paint-screen button')].filter((x) => x.offsetParent !== null);
      const rects = buttons.map((x) => x.getBoundingClientRect());
      return {
        pigments: d.pigments.length, zones: d.zones.length,
        pageOverflow: document.documentElement.scrollWidth > innerWidth + 1 || document.documentElement.scrollHeight > innerHeight + 1,
        hudOverlap: !(top.right <= info.left + 1 || top.bottom <= info.top + 1) || !(info.bottom <= bar.top + 1 || info.right <= bar.left),
        barOnScreen: bar.left >= 0 && bar.right <= innerWidth && bar.bottom <= innerHeight + 1,
        covered, onScreen: table.every((t) => t.l >= -1 && t.r <= innerWidth + 1 && t.t >= 0 && t.b <= innerHeight + 1), apart: apart(table[0], table[1], 1),
        paletteWidthPx: Math.round(d.palette.w), canvasWidthPx: Math.round(d.painting.w),
        minTubeSpacingPx: Math.round(w),
        smallButtons: rects.filter((q, i) => (q.width < 43.9 || q.height < 43.9) && !buttons[i].matches('.ps-scroll')).length,
        unnamedButtons: buttons.filter((x) => !x.matches('.ps-scroll') && !(x.getAttribute('aria-label') || x.textContent.trim())).length,
        clippedLabels: [...document.querySelectorAll('.ps-bar .lbl, .ps-look .lbl')].filter((l) => l.scrollWidth > l.parentElement.clientWidth + 1).length,
      };
    }, [id, all]);
    const shot = `${out}/${w}x${h}-${label}.png`;
    await p.screenshot({ path: shot });
    const ok = !r.pageOverflow && !r.hudOverlap && r.barOnScreen && !r.covered.length && r.onScreen && r.apart && !r.unnamedButtons && !r.smallButtons && !r.clippedLabels && r.minTubeSpacingPx >= 34;
    report.push({ viewport: `${w}x${h}`, case: label, ok, ...r, screenshot: shot });
  }
  for (const st of ['returning', 'tutorial', 'museum', 'versions', 'painting', 'finale']) {
    await p.evaluate((s) => window.__THREE_GAME_TEST_HOOKS__.setState(s), st);
    await p.waitForTimeout(500);
    const r = await p.evaluate(() => ({
      pageOverflow: document.documentElement.scrollWidth > innerWidth + 1,
      modalOff: [...document.querySelectorAll('.modal.open .modal-card')].some((m) => { const q = m.getBoundingClientRect(); return q.left < 0 || q.right > innerWidth + 1 || q.top < 0 || q.bottom > innerHeight + 1; }),
    }));
    await p.screenshot({ path: `${out}/${w}x${h}-${st}.png` });
    report.push({ viewport: `${w}x${h}`, case: st, ok: !r.pageOverflow && !r.modalOff, ...r, screenshot: `${out}/${w}x${h}-${st}.png` });
  }
  report.push({ viewport: `${w}x${h}`, case: 'page-errors', ok: errors.length === 0, errors });
  await ctx.close();
  return report;
}
// Optional third argument: only viewports containing this text (e.g. 360x).
if (process.argv[3]) VIEWPORTS.splice(0, VIEWPORTS.length, ...VIEWPORTS.filter(([w, h]) => `${w}x${h}`.includes(process.argv[3])));
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const queue = [...VIEWPORTS], done = [];
  await Promise.all([0, 1, 2].map(async () => { for (let v = queue.shift(); v; v = queue.shift()) done.push(...(await sweep(b, v))); }));
  for (const r of done.filter((x) => x.pigments)) console.log(`${r.viewport} ${r.case.padEnd(14)} ok=${r.ok} tubes=${r.pigments} spacing=${r.minTubeSpacingPx}px palette=${r.paletteWidthPx}px canvas=${r.canvasWidthPx}px`);
  fs.writeFileSync('artifacts/viewport-sweep.json', JSON.stringify(done, null, 1));
  console.log('failed:', done.filter((r) => !r.ok), 'of', done.length);
  await b.close();
})();
