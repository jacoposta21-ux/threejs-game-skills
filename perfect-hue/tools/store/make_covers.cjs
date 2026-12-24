/** Writes store/cover-*.png. Dev server on :5188. PW_CHROMIUM=/path node tools/store/make_covers.cjs */
const { chromium } = require('playwright');
const fs = require('fs');
const SIZES = { landscape: [1920, 1080], portrait: [800, 1200], square: [800, 800] };
(async () => {
  fs.mkdirSync('store', { recursive: true });
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  await Promise.all(Object.entries(SIZES).map(async ([f, [width, height]]) => {
    const p = await b.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    p.on('pageerror', (e) => console.error(f, e.message));
    await p.goto(`http://127.0.0.1:5188/tools/store/cover.html?f=${f}`);
    await p.waitForSelector('body[data-ready]', { timeout: 90000 });
    const url = await p.evaluate(() => document.querySelector('#out').toDataURL('image/png'));
    fs.writeFileSync(`store/cover-${f}-${width}x${height}.png`, Buffer.from(url.split(',')[1], 'base64'));
  }));
  await b.close();
})();
