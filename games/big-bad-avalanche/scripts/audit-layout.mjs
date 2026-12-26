// Checks every screen at every CrazyGames frame size for clipped text, off-screen parts and tiny type.
// node scripts/audit-layout.mjs [url] [WxH,WxH...]   (dev server must be running)
import { chromium } from '@playwright/test';
const url = process.argv[2] ?? 'http://127.0.0.1:5188/';
const sizes = (process.argv[3] ?? '907x510,1216x684,1077x606,821x462,1366x768,1920x1080,1536x864,1280x720,800x450,1080x607,667x375,844x390,390x844,768x1024').split(',').map((s) => s.split('x').map(Number));
const states = ['start', 'forest', 'shop', 'riders', 'book', 'peaks', 'settings', 'gift', 'revive'];
const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
let bad = 0;
await Promise.all(states.map(async (st) => {
  const p = await b.newPage({ viewport: { width: 800, height: 450 } });
  await p.route('**/sdk.crazygames.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: 'window.__cgSdk="fail"' }));
  await p.goto(url);
  await p.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__);
  await p.evaluate((s) => { window.__THREE_GAME_TEST_HOOKS__.setState(s); }, st);
  await p.waitForTimeout(1100);
  await p.evaluate(() => { window.__THREE_GAME_TEST_HOOKS__.setPausedForScreenshot(true); });
  for (const [w, h] of sizes) {
    await p.setViewportSize({ width: w, height: h });
    await p.waitForTimeout(120);
    const issues = await p.evaluate(({ W, H }) => {
      const out = [];
      const vis = (e) => { for (let n = e; n && n.id !== 'ui'; n = n.parentElement) { const s = getComputedStyle(n); if (s.display === 'none' || s.opacity === '0' || s.visibility === 'hidden') return false; } return true; };
      const modal = document.querySelectorAll('#screens .screen');
      const top = modal[modal.length - 1];
      for (const e of document.querySelectorAll('#ui *')) {
        if (e.closest('svg') || !vis(e)) continue;
        if (top && !top.contains(e)) continue;
        if (e.closest('#pops, .banner, .toast, .edge, .snacks, .todo.away')) continue;
        const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
        const r = e.getBoundingClientRect();
        if (r.width === 0) continue;
        const id = `${e.tagName.toLowerCase()}.${e.className} "${(e.textContent || '').trim().slice(0, 24)}"`;
        if (r.right > W + 2 || r.left < -2 || r.bottom > H + 2 || r.top < -2) out.push(`OFF ${id} [${[r.left, r.top, r.right, r.bottom].map(Math.round)}]`);
        if (own) {
          const range = document.createRange();
          range.selectNodeContents(e);
          const t = range.getBoundingClientRect();
          for (let n = e; n && n !== top; n = n.parentElement) {
            const s = getComputedStyle(n);
            if (s.overflow === 'hidden' && s.textOverflow !== 'ellipsis') { const c = n.getBoundingClientRect(); if (t.right > c.right + 1.5 || t.bottom > c.bottom + 2.5 || t.top < c.top - 2.5) out.push(`CLIP ${id} in .${n.className}`); break; }
          }
          const f = parseFloat(getComputedStyle(e).fontSize);
          if (W >= 800 && H >= 450 && f < 11) out.push(`SMALL ${f.toFixed(1)}px ${id}`);
        }
      }
      return [...new Set(out)];
    }, { W: w, H: h });
    if (issues.length) { bad += issues.length; console.log(`${st} ${w}x${h}\n   ${issues.slice(0, 7).join('\n   ')}${issues.length > 7 ? `\n   … ${issues.length - 7} more` : ''}`); }
    if ([800, 390, 844, 1920, 768].includes(w)) await p.screenshot({ path: `artifacts/layout/${st}-${w}x${h}.png` });
  }
  await p.close();
}));
console.log(bad ? `${bad} issues` : `clean: ${states.length} screens x ${sizes.length} sizes`);
await b.close();
process.exit(bad ? 1 : 0);
