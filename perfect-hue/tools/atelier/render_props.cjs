/**
 * Renders the atelier props (tools/atelier/props.ts) in headless Chromium and writes
 * PNG masters to the given folder. Then: python3 tools/atelier/to_webp.py <folder>.
 *   dev server on :5188;  node tools/atelier/render_props.cjs /tmp/props [name ...]
 */
const { chromium } = require('playwright');
const fs = require('fs');
const out = process.argv[2] || '/tmp/props';
const only = process.argv.slice(3);
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ executablePath: process.env.PW_CHROMIUM || undefined, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e)));
  p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.goto('http://127.0.0.1:5188/tools/atelier/props.html');
  await p.waitForFunction(() => window.propNames, null, { timeout: 60000 });
  const names = only.length ? only : await p.evaluate(() => window.propNames);
  for (const n of names) {
    const t = Date.now();
    const url = await p.evaluate((n) => window.renderProp(n), n);
    fs.writeFileSync(`${out}/${n}.png`, Buffer.from(url.split(',')[1], 'base64'));
    console.log(n, ((Date.now() - t) / 1000).toFixed(1) + 's');
  }
  if (errs.length) console.log('errors', errs);
  await b.close();
})();
