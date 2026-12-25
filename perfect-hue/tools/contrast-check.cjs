/**
 * Contrast of the text on the painting table, measured on the pixels drawn: in each label's own box, the
 * ratio between the middle of its darkest and lightest pixels. Usage (dev server on :5188):
 *   PW_CHROMIUM=/path node tools/contrast-check.cjs   → artifacts/contrast.json
 */
const { chromium } = require('playwright');
const fs = require('fs');
const SEL = '.ps-title b, .ps-title, .ps-left, .ps-cap, .ps-swbox small, .ps-sim small, .ps-sim-val, .ps-pill .lbl, .ps-tool .lbl, .ps-tool, .ps-chip .num';
(async () => {
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}), out = [];
  for (const [w, h] of [[1366, 768], [390, 844], [667, 375]]) {
    const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: w < 1000, isMobile: w < 1000, deviceScaleFactor: 3 }), p = await c.newPage();
    await p.goto('http://127.0.0.1:5188/?nosdk&menu');
    await p.waitForFunction(() => window.__THREE_GAME_TEST_HOOKS__);
    await p.evaluate(() => __THREE_GAME_TEST_HOOKS__.setState('painting'));
    await p.waitForTimeout(1500);
    const shot = (await p.screenshot()).toString('base64');
    out.push(...(await p.evaluate(async ([shot, sel, size]) => {
      const im = new Image(); im.src = 'data:image/png;base64,' + shot; await im.decode();
      const cv = Object.assign(document.createElement('canvas'), { width: im.width, height: im.height }), g = cv.getContext('2d'); g.drawImage(im, 0, 0);
      const k = im.width / innerWidth, lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), seen = new Set(), res = [];
      for (const e of document.querySelectorAll(sel)) {
        for (const n of e.childNodes) {
          if (n.nodeType !== 3 || !n.data.trim()) continue;
          const r = document.createRange(); r.selectNodeContents(n); const q = r.getBoundingClientRect();
          if (q.width < 3 || q.right > innerWidth || q.bottom > innerHeight || seen.has(n) || e.offsetParent === null) continue;
          // Chips scrolled out of the row are not on screen.
          const row = e.closest('.ps-chips')?.getBoundingClientRect(); if (row && (q.left < row.left + 20 || q.right > row.right - 20)) continue;
          seen.add(n);
          const d = g.getImageData(q.x * k, q.y * k, Math.max(1, q.width * k), Math.max(1, q.height * k)).data, l = [];
          for (let i = 0; i < d.length; i += 4) l.push(0.2126 * lin(d[i]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i + 2]));
          l.sort((a, b) => a - b);
          const lo = l[Math.floor(l.length * 0.03)], hi = l[Math.floor(l.length * 0.95)];
          res.push({ size, text: n.data.trim().slice(0, 24), px: +parseFloat(getComputedStyle(e).fontSize).toFixed(1), disabled: !!e.closest('button')?.disabled, ratio: +((hi + 0.05) / (lo + 0.05)).toFixed(1) });
        }
      }
      return res;
    }, [shot, SEL, `${w}x${h}`])));
    await c.close();
  }
  await b.close();
  out.sort((a, b) => a.ratio - b.ratio);
  fs.writeFileSync('artifacts/contrast.json', JSON.stringify(out, null, 1));
  console.log(`${out.length} labels; under 4.5:`, out.filter((r) => r.ratio < 4.5 && !r.disabled), 'lowest:', out.slice(0, 5));
})();
