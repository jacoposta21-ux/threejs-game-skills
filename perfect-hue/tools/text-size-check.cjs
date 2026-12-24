/**
 * CrazyGames rule: text at least 11 px at every listed iframe size (DPR 1).
 * Checks every visible text node on the main screens. Dev server on :5188.
 * Usage: PW_CHROMIUM=/path node tools/text-size-check.cjs → artifacts/text-size.json
 */
const { chromium } = require('playwright');
const fs = require('fs');
const SIZES = [[800, 450], [821, 462], [907, 510], [1077, 606], [1080, 607], [1216, 684], [1280, 720], [1366, 768], [1536, 864], [1920, 1080]];
const STATES = ['menu', 'tutorial', 'active-play', 'museum', 'versions', 'finale', 'settings'];
(async () => {
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const report = [];
  const queue = [...SIZES];
  await Promise.all([0, 1, 2].map(async () => { for (let v = queue.shift(); v; v = queue.shift()) {
    const [w, h] = v;
    const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    await p.goto('http://127.0.0.1:5188/?nosdk&menu');
    await p.waitForFunction(() => window.__THREE_GAME_TEST_HOOKS__);
    for (const st of STATES) {
      await p.evaluate(async (st) => {
        const hk = window.__THREE_GAME_TEST_HOOKS__;
        document.querySelectorAll('.modal').forEach((m) => m.remove());
        if (st === 'settings') { await hk.setState('menu'); document.querySelector('.menu-screen .gear').click(); }
        else await hk.setState(st);
      }, st);
      await p.waitForTimeout(700);
      const small = await p.evaluate(() => {
        const out = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const t = n.textContent.trim();
          if (!t) continue;
          const el = n.parentElement;
          const cs = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0 || r.width === 0 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth || el.closest('#loading,[aria-hidden="true"]')) continue;
          let o = el, hidden = false; while (o) { const c = getComputedStyle(o); if (c.display === 'none' || c.visibility === 'hidden' || +c.opacity === 0) { hidden = true; break; } o = o.parentElement; }
          if (hidden) continue;
          // Effective size including CSS transforms (scale) on ancestors.
          const scale = r.height && el.offsetHeight ? r.height / el.offsetHeight : 1;
          const px = parseFloat(cs.fontSize) * scale;
          if (px < 10.95) out.push({ text: t.slice(0, 30), px: +px.toFixed(1), cls: el.className.toString().slice(0, 40) });
        }
        return out;
      });
      report.push({ size: `${w}x${h}`, state: st, small });
      if (small.length) console.log(`${w}x${h} ${st}:`, JSON.stringify(small.slice(0, 6)));
    }
    await p.close();
  } }));
  fs.writeFileSync('artifacts/text-size.json', JSON.stringify(report, null, 1));
  console.log('cases with text under 11 px:', report.filter((r) => r.small.length).length, 'of', report.length);
  await b.close();
})();
