/**
 * Layout sweep across the target resolutions: screenshots plus measured checks
 * (no page overflow, painting and lab never overlap, controls on screen, touch
 * targets, accessible names). Usage (dev server on :5188):
 *   PW_CHROMIUM=/path/to/chromium node tools/viewport-sweep.cjs artifacts/pass-5/viewports
 */
const { chromium } = require('playwright');
const fs = require('fs');
const VIEWPORTS = [[1920, 1080], [1366, 768], [1024, 768], [844, 390], [390, 844], [360, 640]];
// [label, art id, mode]: 3, 5, 8 pigments; 20 colour groups; 14 pigments (Creative Studio, all unlocked).
const CASES = [['3-pigments', 'fine-wind', 'restore'], ['5-pigments', 'starry-night', 'restore'], ['8-pigments-20-groups', 'moulin-galette', 'restore'], ['14-pigments-studio', 'starry-night', 'studio']];
(async () => {
  const out = process.argv[2] || 'artifacts/pass-5/viewports';
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const report = [];
  for (const [w, h] of VIEWPORTS) {
    const touch = w < 900;
    const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch && w < h, deviceScaleFactor: 1 });
    const p = await ctx.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(String(e)));
    await p.goto('http://127.0.0.1:5188/?nosdk');
    await p.waitForFunction(() => window.__THREE_GAME_TEST_HOOKS__);
    for (const [label, id, mode] of CASES) {
      const r = await p.evaluate(async ([id, mode]) => {
        const h = window.__THREE_GAME_TEST_HOOKS__, app = h.app, db = h.db;
        await h.setState('museum');
        for (const a of db.ARTWORKS) {
          const g = {};
          a.groups.forEach((_x, i) => { if (mode === 'studio' || i % 2 === 0) g[i] = 97; });
          app.save.data.restoration[a.id] = { groups: g, jars: {}, current: 1, started: '', ...(mode === 'studio' ? { completed: '2026-01-01' } : {}) };
        }
        await app.openArtwork(db.artworkById(id), mode);
        await new Promise((r) => setTimeout(r, 900));
        document.querySelectorAll('.toast').forEach((t) => t.remove());
        const box = (sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
        const art = box('.art-panel'), top = box('.lab-top'), act = box('.lab-actions');
        const landscape = innerWidth > innerHeight;
        const tubes = app.ctrl.state.tubes.map((_t, i) => app.scene.tubeScreenRect(i));
        const sp = tubes.length > 1 ? Math.min(...tubes.slice(1).map((t, i) => Math.abs(t.topX - tubes[i].topX) || 999)) : 999;
        const buttons = [...document.querySelectorAll('.restore button')].filter((b) => b.offsetParent !== null);
        const small = buttons.map((b) => b.getBoundingClientRect()).filter((r) => r.width > 0 && (r.width < 30 || r.height < 30)).length;
        const unnamed = buttons.filter((b) => !(b.getAttribute('aria-label') || b.textContent.trim() || b.title)).length;
        const tags = [...document.querySelectorAll('.ptag')].filter((t) => t.style.display !== 'none');
        const tagNamed = tags.filter((t) => !t.classList.contains('jar')).every((t) => t.textContent.trim() && (t.title || t.textContent.length > 3));
        return {
          pigments: tubes.length - 1, groups: app.art.groups.length,
          pageOverflow: document.documentElement.scrollWidth > innerWidth + 1 || document.documentElement.scrollHeight > innerHeight + 1,
          panelsOverlap: landscape ? art.x + art.w > top.x + 1 : art.y + art.h > top.y + 1,
          actionsOnScreen: act.y + act.h <= innerHeight + 1 && act.y >= 0,
          tubesInLab: tubes.every((t) => t.y >= top.y + top.h - 2 && t.y + t.h <= act.y + 2),
          minDispenserSpacingPx: Math.round(sp), smallButtons: small, unnamedButtons: unnamed, pigmentTagsNamed: tagNamed,
          chipsAllVisible: [...document.querySelectorAll('.pchip')].every((c) => { const r = c.getBoundingClientRect(); return r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1; }),
        };
      }, [id, mode]);
      const shot = `${out}/${w}x${h}-${label}.png`;
      await p.screenshot({ path: shot });
      const ok = !r.pageOverflow && !r.panelsOverlap && r.actionsOnScreen && r.tubesInLab && r.unnamedButtons === 0 && r.minDispenserSpacingPx >= 28;
      report.push({ viewport: `${w}x${h}`, case: label, ok, ...r, screenshot: shot });
      console.log(`${w}x${h} ${label.padEnd(22)} ok=${ok} spacing=${r.minDispenserSpacingPx}px small=${r.smallButtons} chips=${r.chipsAllVisible}`);
    }
    for (const st of ['menu', 'museum']) {
      await p.evaluate((s) => window.__THREE_GAME_TEST_HOOKS__.setState(s), st);
      await p.waitForTimeout(500);
      const of = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
      await p.screenshot({ path: `${out}/${w}x${h}-${st}.png` });
      report.push({ viewport: `${w}x${h}`, case: st, ok: !of, pageOverflow: of, screenshot: `${out}/${w}x${h}-${st}.png` });
    }
    report.push({ viewport: `${w}x${h}`, case: 'page-errors', ok: errors.length === 0, errors });
    await ctx.close();
  }
  fs.writeFileSync('artifacts/viewport-sweep.json', JSON.stringify(report, null, 1));
  console.log('failed:', report.filter((r) => !r.ok).map((r) => `${r.viewport} ${r.case}`));
  await b.close();
})();
